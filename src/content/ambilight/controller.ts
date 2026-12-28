/**
 * 播放页侧环境光编排（BewlyCat `ambilightControl.ts` 的适配裁剪版）。
 *
 * 从上游保留四项能力：视频发现 / 播放器容器与模式判定 / 1×1 采样能力探测 /
 * 引擎生命周期（AbortController + 250ms 合并同步 + 彻底释放）。
 *
 * 明确**不移植**：文字对比度调色（写 `element.style.color` / `documentElement` 属性）、
 * 深色模式限定、作用域切换、Bewly 宽屏自有事件、全屏舞台适配（写页面 DOM/CSS）。
 * 因此 `backdropProbe` 固定传 `null`，`resolveDisplayMode()` 永不返回 `'fullscreen'`。
 *
 * ⚠️ 页面判据只走 `parsePlayPage()`；本文件不出现任何路径字面量。
 */

import { parsePlayPage } from '@shared/utils/video-page';
import { isLiveRoomPath } from '../live/live-constants';
import {
  AMBILIGHT_DIFFUSION_DEFAULT,
  AMBILIGHT_DIFFUSIONS,
  type AmbilightDiffusion,
} from '@shared/types/ambilight';
import {
  AMBILIGHT_DIFFUSION_KEY,
  AMBILIGHT_ENABLED_KEY,
  readAmbilightDiffusion,
  readAmbilightEnabled,
} from '@platform/storage/ui-prefs-store';
import { AMBILIGHT_FADE_OUT_MS } from './constants';
import { AMBILIGHT_CSS } from './css';
import { ensureAmbilightHost, removeAmbilightHost, syncAmbilightHostHeight } from './host';
import { mountLoadingGlow, removeLoadingGlow } from './loading-glow';
import { buildEngineOptions } from './options';
import { AmbilightEngine } from './upstream/ambilightEngine';
import type { AmbilightDisplayMode } from './upstream/types';

/**
 * 直播间播放页判据：直播域 + 房间路径（`/<数字>`、`/blanc/<数字>`、`/h5/<数字>`）。
 * 路径正则只在 `live-constants.ts` 一处，这里不写字面量。
 */
export function isLiveRoomUrl(href: string): boolean {
  try {
    const url = new URL(href);
    return url.hostname === 'live.bilibili.com' && isLiveRoomPath(url.pathname);
  } catch {
    return false;
  }
}

/** 直播页小窗态：`#live-player-ctnr` 带 `minimal`（B站 内部按该 class 判小窗） */
function isLiveMiniActive(): boolean {
  const ctnr = document.getElementById('live-player-ctnr');
  return Boolean(ctnr && (ctnr.classList.contains('minimal') || ctnr.classList.contains('mini')));
}

/**
 * 播放页 / 直播间判据。
 *
 * 兼容播放页（`parsePlayPage`）与直播房间页（`isLiveRoomUrl`）。
 * 两者都受支持；路径判据字面量不在本文件出现（page-gate 守卫）。
 */
export function isAmbilightSupportedUrl(href: string): boolean {
  return parsePlayPage(href) !== null || isLiveRoomUrl(href);
}

/** storage.onChanged 的入参形状（只关心 newValue，便于单测直接构造） */
export interface AmbilightStorageChanges {
  [key: string]: { newValue?: unknown } | undefined;
}

/** 模式判定的纯输入：不碰 DOM，便于单测穷举 */
export interface AmbilightModeInput {
  fullscreen: boolean;
  mini: boolean;
  screen: string | null;
  pgcWide: boolean;
}

/**
 * 纯模式判定：只返回 `normal | theater | mini | null`。
 *
 * 全屏 / 网页全屏一律 `null`（调用方 teardown）——上游的舞台模式会写页面
 * DOM/CSS，与「不污染宿主页面」冲突，源码保留但调用侧永不进入。
 */
export function resolveAmbilightDisplayMode(
  input: AmbilightModeInput,
): AmbilightDisplayMode | null {
  if (input.fullscreen) return null;
  if (input.mini) return 'mini';
  if (input.screen === 'wide' || input.pgcWide) return 'theater';
  return 'normal';
}

/** 按播放器容器/视频判断小窗态（上游同判据） */
export function isMiniPlayerActive(
  playerContainer: HTMLElement | null,
  video: HTMLVideoElement | null,
): boolean {
  if (
    playerContainer?.getAttribute('data-screen') === 'mini' ||
    playerContainer?.classList.contains('bpx-state-mini') ||
    playerContainer?.classList.contains('mini-player')
  )
    return true;
  if (video?.isConnected && video.closest(MINI_PLAYER_SELECTOR)) return true;
  const bilibiliPlayer = document.getElementById('bilibili-player');
  if (bilibiliPlayer?.classList.contains('mini-player') === true) return true;
  return isLiveMiniActive();
}

const MINI_PLAYER_SELECTOR =
  '.bpx-player-container[data-screen="mini"], .bpx-player-container.bpx-state-mini, #bilibili-player.mini-player, .bilibili-player.mini-player, .mini-player-window, [class*="NanoPlayer_"][class*="Mini"], [class*="NanoPlayer_"][class*="mini"]';

/** 按上游顺序发现目标视频：播放器容器内的优先，避免命中广告视频 */
export function findTargetVideo(): HTMLVideoElement | null {
  const selectors = [
    '.bpx-player-container video',
    '.bpx-player-video-wrap video',
    '#bilibili-player video',
    // 直播页（`#live-player` / `.live-player-mounter` / `.player-section` 内的 video）
    '#live-player video',
    '.live-player-mounter video',
    '.player-section video',
    'video',
  ];
  for (const selector of selectors) {
    for (const candidate of document.querySelectorAll<HTMLVideoElement>(selector)) {
      if (candidate.isConnected && candidate.readyState >= 1) return candidate;
    }
  }
  return null;
}

/**
 * 宽松版视频发现：只要 DOM 里有已连接的 video 就返回，不要求 readyState。
 * 供加载期占位层使用——此时 video 元素存在但还没解码出帧。
 */
export function findVideoElement(): HTMLVideoElement | null {
  const selectors = [
    '.bpx-player-container video',
    '.bpx-player-video-wrap video',
    '#bilibili-player video',
    '#live-player video',
    '.live-player-mounter video',
    '.player-section video',
    'video',
  ];
  for (const selector of selectors) {
    const candidate = document.querySelector<HTMLVideoElement>(selector);
    if (candidate?.isConnected) return candidate;
  }
  return null;
}

/**
 * 1×1 能力探测：只有视频已解码出帧、且画布未被跨域污染才允许挂载。
 * 失败一律静默 `false`（R10），不写 console、不弹提示。
 */
export function canSampleVideoFrame(video: HTMLVideoElement): boolean {
  if (!video.isConnected || video.readyState < 2 || video.videoWidth <= 0) return false;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return false;
    ctx.drawImage(video, 0, 0, 1, 1);
    ctx.getImageData(0, 0, 1, 1);
    return true;
  } catch {
    return false;
  }
}

/** 同步合并延迟（上游同值）：换集 / 全屏切换的碎事件合成一次 */
const SYNC_DEBOUNCE_MS = 250;

export class AmbilightController {
  private engine: AmbilightEngine | null = null;
  private shadow: ShadowRoot | null = null;
  private currentVideo: HTMLVideoElement | null = null;
  private enabled = false;
  private diffusion: AmbilightDiffusion = AMBILIGHT_DIFFUSION_DEFAULT;
  private discoveryLifetime: AbortController | null = null;
  private engineLifetime: AbortController | null = null;
  private syncTimer: ReturnType<typeof setTimeout> | null = null;
  /** 关闭时的淡出定时器：到期后才真正销毁引擎与摘宿主（避免瞬间跳变闪烁） */
  private fadeTimer: ReturnType<typeof setTimeout> | null = null;
  /** 加载期占位层当前是否已挂载（避免重复淡出/重复挂载） */
  private loadingGlowMounted = false;
  /** 加载期兜底探测定时器：出帧后自动重试 sync 接管（防止事件已错过导致黑色占位层常驻） */
  private loadingProbeTimer: ReturnType<typeof setTimeout> | null = null;
  private loadingProbeCount = 0;
  private playerObserver: MutationObserver | null = null;
  private observedModeTargets: Element[] = [];
  /** 最近一次 sync 解析出的显示模式（直播小窗切换要据此立即响应，不等 250ms 合并） */
  private currentMode: AmbilightDisplayMode | null = null;
  private destroyed = false;
  private readonly tokensCss: string;
  private readonly urlProvider: () => string;

  constructor(tokensCss: string, urlProvider?: () => string) {
    this.tokensCss = tokensCss;
    this.urlProvider = urlProvider ?? (() => location.href);
  }

  private currentUrl(): string {
    return this.urlProvider();
  }

  private isLivePage(): boolean {
    return isLiveRoomUrl(this.currentUrl());
  }

  /** 建/取光晕宿主：直播页追加到 body 末尾 + z-index 2，视频页保持首子节点 + 0 */
  private ensureHost(): ShadowRoot | null {
    return this.isLivePage()
      ? ensureAmbilightHost(this.tokensCss, AMBILIGHT_CSS, { appendToBody: true, zIndex: 2 })
      : ensureAmbilightHost(this.tokensCss, AMBILIGHT_CSS);
  }

  /** 读存储初值 + 注册发现监听 + 首次同步 */
  async init(): Promise<void> {
    const [enabled, diffusion] = await Promise.all([
      readAmbilightEnabled().catch(() => true),
      readAmbilightDiffusion().catch(() => AMBILIGHT_DIFFUSION_DEFAULT),
    ]);
    if (this.destroyed) return;
    this.enabled = enabled;
    this.diffusion = diffusion;
    this.attachDiscoveryListeners();
    this.sync();
  }

  /** content.ts 的 storage.onChanged 转发入口 */
  onStorageChanged(changes: AmbilightStorageChanges, area: string): void {
    if (this.destroyed || area !== 'local') return;
    const enabledChange = changes[AMBILIGHT_ENABLED_KEY];
    if (enabledChange && typeof enabledChange.newValue === 'boolean') {
      this.enabled = enabledChange.newValue;
    }
    const diffusionChange = changes[AMBILIGHT_DIFFUSION_KEY];
    if (diffusionChange) {
      const raw = diffusionChange.newValue;
      this.diffusion =
        AMBILIGHT_DIFFUSIONS.find((candidate) => candidate === raw) ?? AMBILIGHT_DIFFUSION_DEFAULT;
    }
    // 算法热切换：引擎存在且仍开启时才 updateOptions，不重建、不碰其他锁死参数。
    // 即使两个键在同一次 storage.set 里一起变化，这里也要先吃到新算法，
    // 不能让后面的 sync() 把它漏掉。
    //
    // ⚠️ 关闭开关（enabled→false）时必须跳过（2026-12-20 QA 真机根因）：
    // updateOptions 末尾 engine:418 invalidate(true) 会在下一帧
    // wakeAfterLayout()（engine:1250）移除 teardown() 刚加的 is-sleeping /
    // is-sleeping-immediate 并把 isSleeping 置 false，淡出被抵消——opacity 全程 1、
    // 520ms 后宿主被整层摘掉，视觉上「亮着然后瞬间消失」。关闭时引擎马上要
    // hardTeardown 销毁，本就不需要热切换算法。
    if (this.engine && this.enabled) this.engine.updateOptions({ diffusion: this.diffusion });
    if (!enabledChange) return;
    this.sync();
  }

  /** 面板直接驱动的开关（可选入口，正常路径走 storage） */
  setEnabled(next: boolean): void {
    if (this.destroyed) return;
    this.enabled = next;
    this.sync();
  }

  /** 面板直接驱动的算法切换（可选入口，正常路径走 storage） */
  setDiffusion(next: AmbilightDiffusion): void {
    if (this.destroyed) return;
    this.diffusion =
      AMBILIGHT_DIFFUSIONS.find((candidate) => candidate === next) ?? AMBILIGHT_DIFFUSION_DEFAULT;
    if (this.engine) {
      this.engine.updateOptions({ diffusion: this.diffusion });
      return;
    }
    this.sync();
  }

  /** 同步一次：判页 → 判模式 → 探视频 → 建/更新引擎；全部失败路径静默 */
  sync(): void {
    if (this.destroyed) return;
    if (!this.enabled || !isAmbilightSupportedUrl(this.currentUrl())) {
      this.teardown();
      return;
    }

    const mode = this.resolveDisplayMode();
    if (!mode) {
      this.currentMode = null;
      this.teardown();
      return;
    }
    this.currentMode = mode;

    const target = findTargetVideo();
    if (!target || !canSampleVideoFrame(target)) {
      // 引擎已存在：视频只是短暂不可采样（直播切清晰度 / 缓冲 / 切后台回来），
      // 保留上一帧真实光晕，**不能**再挂黑色占位层——占位 canvas 后插入 shadow 会盖在引擎画布上，
      // 视觉上光晕突然变黑 / 像「环境光消失」（2026-12-27 用户反馈「有些时候会失效消失」）。
      // 同时取消可能进行中的淡出并唤醒引擎，避免淡出结束后被 hardTeardown 摘掉。
      if (this.engine && this.shadow) {
        this.cancelFade();
        if (mode !== 'mini') this.engine.setSleeping(false);
        this.observePlayerContainer();
        return;
      }
      // 视频还没解码出帧（加载期）：显示黑色占位光晕，避免「加载期空白 → 出帧突然出现」的跳变。
      // 几何优先取 video；video 元素还没创建时退化用播放器黑框（.bpx-player-container 等），
      // 这样「黑框一出现就有环境光」，不必等 video 元素或首帧（用户 2026-12-20 明确要求）。
      const loadingVideo = findVideoElement();
      const box = this.findPlayerContainer();
      // 优先用有实际布局尺寸的 video；video 还没布局（尺寸 0）时退化用黑框容器，
      // 保证「黑框一出现就有环境光」，不被未就绪的 video 卡住。
      const rectEl =
        loadingVideo && loadingVideo.getBoundingClientRect().width > 0 ? loadingVideo : box;
      if (rectEl) {
        this.mountLoadingOverlay(rectEl, mode);
      }
      // 加载期也要观察模式相关节点：直播页网页全屏/窗口全屏只改 body class，没有
      // fullscreenchange 事件；观察器让占位层在全屏切换时及时 teardown。
      this.observePlayerContainer();
      // 兜底：init 时视频已 playing 但还没出帧（loadedmetadata / play 已错过）时，
      // 仅靠事件不会再有 sync → 黑色占位层会一直挂着、不随画面变化（2026-12-27 用户反馈
      // 「有些时候进入直播间环境光不跟随画面内容变化」）。每 500ms 重试一次，最多 40 次。
      this.ensureLoadingProbe();
      return;
    }

    // 视频已可采样：移除加载期占位层（淡出），让真实引擎接管。
    this.stopLoadingProbe();
    this.unmountLoadingOverlay();

    if (!this.shadow || !this.engine) {
      // 已在淡出中但又被重新打开：取消待执行的销毁，复用现有引擎即可，不重建。
      this.cancelFade();
      const shadow = this.ensureHost();
      if (!shadow) return; // body 尚未就绪，下一次事件再试
      this.shadow = shadow;
      this.engine = new AmbilightEngine(
        buildEngineOptions(this.enabled, this.diffusion),
        null,
        shadow,
      );
      this.attachEngineListeners();
    } else {
      // 引擎仍在（淡出期间被重新开启）：取消待销毁并唤醒，避免光晕「消失又突然出现」。
      this.cancelFade();
      if (mode !== 'mini') this.engine.setSleeping(false);
    }

    if (this.currentVideo !== target) {
      this.currentVideo = target;
      this.engine.bindVideo(target);
    }
    this.engine.setDisplayMode(mode);
    if (mode !== 'mini') this.engine.invalidate(true);
    this.observePlayerContainer();
  }

  /**
   * 软关闭：先让引擎走 480ms CSS 淡出（opacity→0、rAF 停止），
   * 等肉眼看不见之后才真正销毁引擎与摘宿主，避免瞬间移除的跳变闪烁。
   *
   * - 引擎不存在（尚未挂载 / 已销毁）：直接硬清理，无光晕可淡出；
   * - 已在淡出中：不重复启动定时器；
   * - 页面卸载走 `destroy()`，跳过淡出立即释放。
   */
  teardown(): void {
    if (this.syncTimer) {
      clearTimeout(this.syncTimer);
      this.syncTimer = null;
    }
    this.currentMode = null;
    if (!this.engine || this.destroyed) {
      this.hardTeardown();
      this.resumeModeObservation();
      return;
    }
    if (this.fadeTimer) return; // 已在淡出中
    this.engine.setSleeping(true); // 触发 .is-sleeping → CSS opacity 480ms 淡出 + 停 rAF
    this.fadeTimer = setTimeout(() => {
      this.fadeTimer = null;
      this.hardTeardown();
      this.resumeModeObservation();
    }, AMBILIGHT_FADE_OUT_MS);
  }

  /**
   * 卸载后仍保持模式观察：直播页退出网页全屏 / 窗口全屏只改 `body` class
   * （不触发 `fullscreenchange`），不重新挂观察器的话环境光在全屏退出后永远不会恢复。
   * 只在开关开启且当前页受支持时挂；关闭开关 / 离开播放页 / destroy 时不挂。
   */
  private resumeModeObservation(): void {
    if (this.destroyed || !this.enabled) return;
    if (!isAmbilightSupportedUrl(this.currentUrl())) return;
    this.observePlayerContainer();
  }

  /** 取消待执行的淡出销毁（重新开启时调用） */
  private cancelFade(): void {
    if (this.fadeTimer) {
      clearTimeout(this.fadeTimer);
      this.fadeTimer = null;
    }
  }

  /**
   * 加载期：确保黑色占位光晕挂载。
   * 宿主还没建好（body 未就绪）时返回，下一次事件重试。
   */
  private mountLoadingOverlay(anchor: HTMLElement, mode: AmbilightDisplayMode | null): void {
    const shadow = this.shadow ?? this.ensureHost();
    if (!shadow) return;
    this.shadow = shadow;
    const r = anchor.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return; // 黑框/vide 尚未布局，等下一次事件
    const rect = { left: r.left, top: r.top, width: r.width, height: r.height };
    if (mountLoadingGlow(shadow, rect, mode ?? 'normal')) {
      this.loadingGlowMounted = true;
    }
  }

  /** 加载期兜底探测：每 500ms 重试一次 sync（最多 40 次 ≈ 20s），出帧建引擎后自动停止 */
  private ensureLoadingProbe(): void {
    if (this.loadingProbeTimer || this.destroyed) return;
    if (this.loadingProbeCount >= 40) return;
    this.loadingProbeTimer = setTimeout(() => {
      this.loadingProbeTimer = null;
      this.loadingProbeCount += 1;
      this.sync();
    }, 500);
  }

  private stopLoadingProbe(): void {
    if (this.loadingProbeTimer) {
      clearTimeout(this.loadingProbeTimer);
      this.loadingProbeTimer = null;
    }
    this.loadingProbeCount = 0;
  }

  /** 视频出帧后：淡出加载期占位层（若已挂载），交棒给真实引擎 */
  private unmountLoadingOverlay(): void {
    if (!this.loadingGlowMounted) return;
    removeLoadingGlow(this.shadow, false);
    this.loadingGlowMounted = false;
  }

  /** 硬销毁：真正释放引擎、rAF、监听器和宿主，不留任何光晕层 */
  private hardTeardown(): void {
    this.cancelFade();
    this.stopLoadingProbe();
    this.engineLifetime?.abort();
    this.engineLifetime = null;
    this.playerObserver?.disconnect();
    this.playerObserver = null;
    this.observedModeTargets = [];
    if (this.engine) {
      this.engine.destroy();
      this.engine = null;
    }
    this.currentVideo = null;
    this.loadingGlowMounted = false;
    this.shadow = null;
    removeAmbilightHost();
  }

  /** 页面卸载 / 扩展失效：跳过淡出，立即彻底释放并摘掉所有发现监听 */
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.hardTeardown();
    this.detachDiscoveryListeners();
  }

  /** 播放器容器发现（上游同顺序；直播页命中 `#live-player` / `.player-section`） */
  private findPlayerContainer(
    video: HTMLVideoElement | null = this.currentVideo,
  ): HTMLElement | null {
    return (
      (video?.isConnected
        ? video.closest<HTMLElement>(
            '.bpx-player-container, #live-player, .live-player-mounter, .player-section',
          )
        : null) ||
      document.querySelector<HTMLElement>('.bpx-player-container') ||
      document.getElementById('playerWrap') ||
      document.getElementById('bilibili-player-wrap') ||
      document.querySelector<HTMLElement>('#live-player') ||
      document.querySelector<HTMLElement>('.live-player-mounter') ||
      document.querySelector<HTMLElement>('.player-section')
    );
  }

  /** 原生 / 网页全屏判定（不写任何页面属性） */
  private isFullscreenOrWebFullscreen(container: HTMLElement | null): boolean {
    const doc = document as Document & { webkitFullscreenElement?: Element | null };
    if (doc.fullscreenElement || doc.webkitFullscreenElement) return true;
    if (document.documentElement.classList.contains('fullscreen-fix')) return true;

    // 直播页全屏（B站 live-room 实现）：网页全屏 body 加 `player-full-win`，
    // 窗口/浏览器全屏 body 加 `fullscreen-fix`（不依赖原生 fullscreenElement）。
    if (this.isLivePage()) {
      if (document.body?.classList.contains('player-full-win')) return true;
      if (document.body?.classList.contains('fullscreen-fix')) return true;
    }

    if (parsePlayPage(this.currentUrl())?.kind === 'pgc') {
      if (document.getElementById('player_module')?.classList.contains('player-fullscreen-fix'))
        return true;
      const wrap = document.getElementById('bilibili-player-wrap');
      if (wrap?.querySelector('[class*="video_playerFullScreen"]')) return true;
      if (
        wrap?.querySelector(
          '.squirtle-video-pagefullscreen.bpx-state-entered, .squirtle-video-fullscreen.bpx-state-entered',
        )
      )
        return true;
    }

    if (container) {
      const screen = container.getAttribute('data-screen');
      if (
        screen === 'full' ||
        screen === 'web' ||
        container.classList.contains('web-fullscreen') ||
        container.classList.contains('fullscreen')
      )
        return true;
    }
    return false;
  }

  /** 模式判定：全屏返回 null，宽屏 theater，小窗 mini，其余 normal */
  private resolveDisplayMode(): AmbilightDisplayMode | null {
    const container = this.findPlayerContainer();
    const video = this.currentVideo ?? findTargetVideo();
    const live = this.isLivePage();
    const playInfo = live ? null : parsePlayPage(this.currentUrl());
    return resolveAmbilightDisplayMode({
      fullscreen: this.isFullscreenOrWebFullscreen(container),
      mini: isMiniPlayerActive(container, video),
      // 直播页没有 data-screen 宽屏态（网页全屏/窗口全屏走 body class，判为 fullscreen）
      screen: live ? null : (container?.getAttribute('data-screen') ?? null),
      pgcWide: playInfo?.kind === 'pgc' && document.querySelector('.home-container.wide') !== null,
    });
  }

  /** 观察模式相关节点（只读，不改页面） */
  private getModeTargets(): Element[] {
    const targets = new Set<Element>();
    const container = this.findPlayerContainer();
    if (container) targets.add(container);
    const bilibiliPlayer = document.getElementById('bilibili-player');
    if (bilibiliPlayer) targets.add(bilibiliPlayer);
    const live = this.isLivePage();
    if (live) {
      // 直播页网页全屏 / 窗口全屏只改 body class（player-full-win / fullscreen-fix），
      // 小窗态改 #live-player-ctnr 的 class（minimal）。
      const liveCtnr = document.getElementById('live-player-ctnr');
      if (liveCtnr) targets.add(liveCtnr);
      if (document.body) targets.add(document.body);
      if (document.documentElement) targets.add(document.documentElement);
    }
    if (!live && parsePlayPage(this.currentUrl())?.kind === 'pgc') {
      const home = document.querySelector('.home-container');
      if (home) targets.add(home);
      const module = document.getElementById('player_module');
      if (module) targets.add(module);
    }
    return Array.from(targets);
  }

  private observePlayerContainer(): void {
    const targets = this.getModeTargets();
    if (
      targets.length === this.observedModeTargets.length &&
      targets.every((target, index) => target === this.observedModeTargets[index])
    )
      return;
    this.playerObserver?.disconnect();
    this.observedModeTargets = targets;
    if (!targets.length) return;
    this.playerObserver = new MutationObserver(this.onModeMutation);
    for (const target of targets) {
      this.playerObserver.observe(target, {
        attributes: true,
        attributeFilter: ['data-screen', 'class'],
      });
    }
  }

  /**
   * 模式节点变化：直播页小窗（`#live-player-ctnr.minimal`）切换必须**立即** sync，不走 250ms 合并。
   *
   * 2026-12-27 用户反馈「向下滑时环境光突然向下延伸一大段闪一下」：直播页向下滚动时 B站 把播放器
   * 切成 fixed 右下角小窗；若等 250ms debounce，引擎的 scroll rAF 会先看到 video 祖先变成 fixed，
   * 误判为吸顶并视口锁定，用原大视频的 glow 尺寸套小窗 rect 把画布甩到右下角向下铺开一大片再淡出。
   * 在 MutationObserver 回调（microtask，早于下一帧 rAF）里立刻切到 mini 模式并休眠即可避免。
   */
  private readonly onModeMutation = (): void => {
    if (this.destroyed) return;
    if (this.isLivePage() && isLiveMiniActive() !== (this.currentMode === 'mini')) {
      this.sync();
      return;
    }
    this.scheduleSync();
  };

  /** 250ms 合并换集 / 模式变化事件 */
  private readonly scheduleSync = (): void => {
    if (this.destroyed || this.syncTimer) return;
    this.syncTimer = setTimeout(() => {
      this.syncTimer = null;
      this.sync();
    }, SYNC_DEBOUNCE_MS);
  };

  private attachDiscoveryListeners(): void {
    if (this.discoveryLifetime) return;
    this.discoveryLifetime = new AbortController();
    const { signal } = this.discoveryLifetime;
    for (const name of ['pushstate', 'replacestate', 'popstate', 'hashchange']) {
      window.addEventListener(name, this.scheduleSync, { signal });
    }
    for (const name of ['loadedmetadata', 'loadeddata', 'canplay', 'playing', 'play']) {
      document.addEventListener(name, this.scheduleSync, { capture: true, signal });
    }
    for (const name of ['fullscreenchange', 'webkitfullscreenchange']) {
      document.addEventListener(name, this.scheduleSync, { signal });
    }
    // 加载期占位层几何跟随窗口变化（引擎还没挂载，engineListeners 里的 resize 不会触发）
    window.addEventListener('resize', this.onViewportResize, { passive: true, signal });
    document.addEventListener('DOMContentLoaded', this.scheduleSync, { once: true, signal });
    // 黑框/video 出现时立即触发 sync（用户要求「黑框一出现就有环境光」）。
    // 加载期引擎未挂载，observePlayerContainer 不会运行，所以需要这个早期 DOM 观察器。
    this.attachEarlyDomObserver(signal);
  }

  /**
   * 加载期早期 DOM 观察：等播放器黑框或 video 元素首次出现时触发 sync。
   * 一观察到目标就断开观察器（后续由引擎的 observePlayerContainer 接管），避免常驻开销。
   */
  private attachEarlyDomObserver(signal: AbortSignal): void {
    const root = document.body ?? document.documentElement;
    if (!root) return;
    const observer = new MutationObserver(() => {
      const hasTarget =
        document.querySelector(
          '.bpx-player-container, #playerWrap, #bilibili-player-wrap, #live-player, .live-player-mounter, .player-section',
        ) || document.querySelector('video');
      if (hasTarget) {
        observer.disconnect();
        // 黑框首次出现立即同步（不走 250ms debounce），让占位光晕与黑框尽量同时出现
        this.sync();
      }
    });
    observer.observe(root, { childList: true, subtree: true });
    signal.addEventListener('abort', () => observer.disconnect(), { once: true });
  }

  /** 视口尺寸变化：占位层挂载时重算几何 */
  private readonly onViewportResize = (): void => {
    if (!this.loadingGlowMounted || !this.shadow) return;
    const video = findVideoElement();
    const anchor =
      video && video.getBoundingClientRect().width > 0 ? video : this.findPlayerContainer();
    if (anchor) this.mountLoadingOverlay(anchor, this.resolveDisplayMode());
  };

  private detachDiscoveryListeners(): void {
    this.discoveryLifetime?.abort();
    this.discoveryLifetime = null;
  }

  private attachEngineListeners(): void {
    if (this.engineLifetime) return;
    this.engineLifetime = new AbortController();
    const { signal } = this.engineLifetime;
    document.addEventListener('visibilitychange', () => this.engine?.setHidden(document.hidden), {
      signal,
    });
    window.addEventListener(
      'resize',
      () => {
        // 文档高度变化（评论加载等）后先同步外层宿主高度，再让引擎重算内层布局，
        // 否则内层 host 底部会被外层 overflow:hidden 裁掉。
        syncAmbilightHostHeight();
        this.engine?.invalidate(true);
      },
      { passive: true, signal },
    );
    window.addEventListener(
      'scroll',
      () => {
        // 兜底：直播小窗（fixed 右下角）出现时若模式观察器还没来得及切 mini，
        // 不能让引擎先把 fixed 祖先当吸顶视口锁定（画布会甩到小窗位置向下铺开一大片再淡出）。
        if (this.isLivePage() && isLiveMiniActive() && this.currentMode !== 'mini') {
          this.sync();
          return;
        }
        this.engine?.handleScroll();
      },
      {
        passive: true,
        signal,
      },
    );
  }
}
