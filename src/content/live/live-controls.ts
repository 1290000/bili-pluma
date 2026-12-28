/**
 * 直播间播放页控制 —— 自动最高画质 + F / D / ↑↓ 快捷键（MAIN world）。
 *
 * ## 为什么在 MAIN world
 *
 * B站 直播播放器实例挂在页面 `window.livePlayer` 上（ISOLATED world 看不到），
 * 切画质 / 全屏 / 弹幕 / 音量都得调它的 API：
 *
 * | 动作 | API |
 * | --- | --- |
 * | 切画质 | `switchQualityAsync(qn)`（失败可重试；`switchQuality(qn)` 是旧版兜底） |
 * | 全屏 / 退出全屏 | `setFullscreenStatus(2)` / `setFullscreenStatus(0)`（1 = 网页全屏） |
 * | 开关弹幕 | `updateDMSetting({ display })`（`setDanmaku` 在 3.11.13 里是空函数） |
 * | 音量 | `volume(0..100)`（内部除以 100；`getPlayerInfo().volume.value` 同单位） |
 *
 * ## 开关怎么同步（不走 postMessage）
 *
 * ISOLATED 侧 `entrypoints/content-live.content.ts` 把两个偏好镜像成
 * `documentElement[data-pluma-live-auto-quality]` / `[data-pluma-live-shortcuts]`，
 * 本文件观察这两个属性。与评论 IP 属地 / 树状楼中楼同一种桥。
 *
 * ## 自动最高画质
 *
 * - 只在直播房间路径生效；读取 `qualityCandidates`，选 `qn` 数值最大且 > 0 的一档
 *   （排除 `-1` 自动）；
 * - 等播放器就绪且 `playingStatus === true` 再切（未开播时切画质不会生效）；
 *   用有界 `setTimeout` 轮询（400ms × 最多 50 次 = 20s），成功或超时即停 —— 无常驻定时器；
 * - 每进入一个房间只切一次（用户之后手动切低画质不再抢回来）；切换房间 / 重新开启开关
 *   会重置已应用标记。
 *
 * ## 快捷键（对齐视频详情页原生键位）
 *
 * - `F`：全屏 / 取消全屏（浏览器全屏；若当前在网页全屏则切到浏览器全屏）；
 * - `D`：开关弹幕；
 * - `↑` / `↓`：音量 ±10%（0–100 钳制；静音时先解除静音）；
 * - 输入框 / 可编辑区域 / 扩展自己的面板与顶栏内不触发；带 Ctrl / Meta / Alt 不触发；
 *   F / D 长按不连发；↑↓ 允许长按连续调节。
 */

import { isLiveRoomPath, LIVE_AUTO_QUALITY_ATTR, LIVE_SHORTCUTS_ATTR } from './live-constants';

/** 自动画质等待播放器就绪的轮询间隔（ms） */
export const LIVE_QUALITY_WAIT_INTERVAL_MS = 400;
/** 自动画质最多等待次数（400ms × 50 = 20s） */
export const LIVE_QUALITY_WAIT_MAX_ATTEMPTS = 50;
/** 音量步进（与视频详情页原生 ↑↓ 一致：每次 10%） */
export const LIVE_VOLUME_STEP = 10;

export interface LiveQualityCandidate {
  qn?: unknown;
}

export interface LivePlayerInfo {
  quality?: unknown;
  qualityCandidates?: readonly LiveQualityCandidate[] | null;
  playingStatus?: boolean;
  liveStatus?: number;
  playerStatus?: number;
  volume?: { value?: number; disabled?: boolean } | null;
  danmaku?: { display?: boolean } | null;
}

export interface LivePlayerLike {
  getPlayerInfo?: () => LivePlayerInfo | null | undefined;
  switchQualityAsync?: (qn: string) => unknown;
  switchQuality?: (qn: string) => unknown;
  setFullscreenStatus?: (status: number) => unknown;
  updateDMSetting?: (patch: { display: boolean }, persist?: boolean) => unknown;
  volume?: (value: number) => unknown;
  mute?: (muted: boolean, persist?: boolean) => unknown;
  toast?: (text: string) => unknown;
}

/** 从画质候选里挑最高一档：`qn` 数值最大且 > 0（排除 `-1` 自动） */
export function pickHighestQuality(
  candidates: readonly LiveQualityCandidate[] | null | undefined,
): string | null {
  if (!Array.isArray(candidates)) return null;
  let bestQn: string | null = null;
  let bestValue = Number.NEGATIVE_INFINITY;
  for (const candidate of candidates) {
    const raw = candidate?.qn;
    if (raw === null || raw === undefined) continue;
    const qn = String(raw).trim();
    if (!qn) continue;
    const value = Number(qn);
    if (!Number.isFinite(value) || value <= 0) continue;
    if (value > bestValue) {
      bestValue = value;
      bestQn = qn;
    }
  }
  return bestQn;
}

/** 音量步进：0–100 钳制 */
export function nextVolume(current: number, direction: 1 | -1, step = LIVE_VOLUME_STEP): number {
  const base = Number.isFinite(current) ? current : 100;
  const next = Math.round(base + direction * step);
  return Math.min(100, Math.max(0, next));
}

interface NavigationLike {
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
}

function getLivePlayer(win: Window): LivePlayerLike | null {
  const candidate = (win as unknown as { livePlayer?: unknown }).livePlayer;
  if (!candidate || typeof candidate !== 'object') return null;
  const player = candidate as LivePlayerLike;
  return typeof player.getPlayerInfo === 'function' ? player : null;
}

function safePlayerInfo(player: LivePlayerLike): LivePlayerInfo | null {
  try {
    const info = player.getPlayerInfo?.();
    return info && typeof info === 'object' ? info : null;
  } catch {
    return null;
  }
}

function isOurUiNode(node: Node): boolean {
  if (node.nodeType !== 1) return false;
  const id = (node as Element).id;
  return id === 'pluma-panel-host' || id === 'pluma-home-topbar-host';
}

function isEditableElement(el: Element): boolean {
  const tag = el.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    const type = (el.getAttribute('type') ?? 'text').toLowerCase();
    return ![
      'button',
      'checkbox',
      'radio',
      'submit',
      'reset',
      'range',
      'file',
      'image',
      'color',
      'hidden',
    ].includes(type);
  }
  if ((el as HTMLElement).isContentEditable === true) return true;
  const editable = el.getAttribute('contenteditable');
  if (editable !== null && editable !== 'false') return true;
  return el.getAttribute('role') === 'textbox';
}

function isEditableFocus(ev: KeyboardEvent, doc: Document): boolean {
  const path = typeof ev.composedPath === 'function' ? ev.composedPath() : [];
  for (const node of path) {
    if (!node || typeof (node as Node).nodeType !== 'number') continue;
    const n = node as Node;
    if (n.nodeType !== 1) continue;
    if (isOurUiNode(n) || isEditableElement(n as Element)) return true;
  }
  let active: Element | null = doc.activeElement;
  let depth = 0;
  while (active && depth < 10) {
    if (isOurUiNode(active) || isEditableElement(active)) return true;
    const shadow = (active as HTMLElement).shadowRoot;
    active = shadow?.activeElement ?? null;
    depth += 1;
  }
  return false;
}

function toggleFullscreen(player: LivePlayerLike, doc: Document): boolean {
  if (typeof player.setFullscreenStatus !== 'function') return false;
  const info = safePlayerInfo(player);
  const status = typeof info?.playerStatus === 'number' ? info.playerStatus : 0;
  const isFullscreen = Boolean(doc.fullscreenElement) || status === 2;
  try {
    player.setFullscreenStatus(isFullscreen ? 0 : 2);
    return true;
  } catch {
    return false;
  }
}

function toggleDanmaku(player: LivePlayerLike): boolean {
  if (typeof player.updateDMSetting !== 'function') return false;
  const info = safePlayerInfo(player);
  if (!info) return false;
  const display = info.danmaku?.display !== false;
  try {
    player.updateDMSetting({ display: !display });
    return true;
  } catch {
    return false;
  }
}

function adjustVolume(player: LivePlayerLike, direction: 1 | -1): boolean {
  if (typeof player.volume !== 'function') return false;
  const info = safePlayerInfo(player);
  if (!info) return false;
  const raw = Number(info.volume?.value);
  const next = nextVolume(Number.isFinite(raw) ? raw : 100, direction);
  try {
    if (info.volume?.disabled === true && typeof player.mute === 'function') {
      player.mute(false);
    }
    player.volume(next);
    if (typeof player.toast === 'function') player.toast(`音量 ${next}%`);
    return true;
  } catch {
    return false;
  }
}

export interface InstallLiveControlsOptions {
  doc?: Document;
  win?: Window;
}

/**
 * 安装直播控制逻辑；返回解除函数（测试用；页面生命周期内不调用）。
 */
export function installLiveControls(options: InstallLiveControlsOptions = {}): () => void {
  const win = options.win ?? window;
  const doc = options.doc ?? win.document;
  const root = doc.documentElement;
  let disposed = false;
  let autoEnabled = false;
  let shortcutsEnabled = false;
  let keydownAttached = false;
  let appliedRoom: string | null = null;
  let applySeq = 0;
  let applyTimer: number | null = null;

  const roomKey = (): string => win.location.pathname;

  function cancelApply(): void {
    applySeq += 1;
    if (applyTimer !== null) {
      win.clearTimeout(applyTimer);
      applyTimer = null;
    }
  }

  function markApplied(key: string, seq: number): void {
    if (seq !== applySeq) return;
    appliedRoom = key;
    if (applyTimer !== null) {
      win.clearTimeout(applyTimer);
      applyTimer = null;
    }
  }

  function startApply(): void {
    cancelApply();
    if (!autoEnabled || !isLiveRoomPath(win.location.pathname)) return;
    const key = roomKey();
    if (appliedRoom === key) return;
    const seq = applySeq;
    let attempts = 0;

    const tick = (): void => {
      if (seq !== applySeq || disposed) return;
      if (!autoEnabled || !isLiveRoomPath(win.location.pathname)) return;
      const player = getLivePlayer(win);
      const info = player ? safePlayerInfo(player) : null;
      const candidates = info?.qualityCandidates;
      if (
        player &&
        info &&
        info.playingStatus === true &&
        Array.isArray(candidates) &&
        candidates.length > 0
      ) {
        const highest = pickHighestQuality(candidates);
        if (!highest) {
          markApplied(key, seq);
          return;
        }
        if (String(info.quality ?? '') === highest) {
          markApplied(key, seq);
          return;
        }
        const retry = (): void => {
          if (seq !== applySeq || disposed) return;
          attempts += 1;
          if (attempts >= LIVE_QUALITY_WAIT_MAX_ATTEMPTS) return;
          applyTimer = win.setTimeout(tick, LIVE_QUALITY_WAIT_INTERVAL_MS);
        };
        try {
          if (typeof player.switchQualityAsync === 'function') {
            const result = player.switchQualityAsync(highest);
            if (result && typeof (result as PromiseLike<unknown>).then === 'function') {
              (result as PromiseLike<unknown>).then(
                (reply) => {
                  if (seq !== applySeq || disposed) return;
                  const code =
                    reply && typeof reply === 'object'
                      ? (reply as { code?: unknown }).code
                      : undefined;
                  if (code === undefined || code === 0) markApplied(key, seq);
                  else retry();
                },
                () => retry(),
              );
              return;
            }
            markApplied(key, seq);
            return;
          }
          if (typeof player.switchQuality === 'function') {
            player.switchQuality(highest);
            markApplied(key, seq);
            return;
          }
          retry();
        } catch {
          retry();
        }
        return;
      }
      attempts += 1;
      if (attempts >= LIVE_QUALITY_WAIT_MAX_ATTEMPTS) return;
      applyTimer = win.setTimeout(tick, LIVE_QUALITY_WAIT_INTERVAL_MS);
    };
    tick();
  }

  function syncAutoQuality(): void {
    if (!autoEnabled || !isLiveRoomPath(win.location.pathname)) {
      cancelApply();
      appliedRoom = null;
      return;
    }
    startApply();
  }

  function consume(ev: KeyboardEvent): void {
    ev.preventDefault();
    ev.stopPropagation();
  }

  function onKeyDown(ev: KeyboardEvent): void {
    if (!shortcutsEnabled || disposed) return;
    if (!isLiveRoomPath(win.location.pathname)) return;
    if (ev.defaultPrevented || ev.isComposing) return;
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
    if (isEditableFocus(ev, doc)) return;
    const player = getLivePlayer(win);
    if (!player) return;
    const key = ev.key;
    if (key === 'f' || key === 'F') {
      if (ev.repeat) return;
      if (toggleFullscreen(player, doc)) consume(ev);
      return;
    }
    if (key === 'd' || key === 'D') {
      if (ev.repeat) return;
      if (toggleDanmaku(player)) consume(ev);
      return;
    }
    if (key === 'ArrowUp' || key === 'ArrowDown') {
      if (adjustVolume(player, key === 'ArrowUp' ? 1 : -1)) consume(ev);
    }
  }

  function attachKeydown(): void {
    if (keydownAttached || disposed) return;
    win.addEventListener('keydown', onKeyDown, true);
    keydownAttached = true;
  }

  function detachKeydown(): void {
    if (!keydownAttached) return;
    win.removeEventListener('keydown', onKeyDown, true);
    keydownAttached = false;
  }

  function syncShortcuts(): void {
    if (shortcutsEnabled && isLiveRoomPath(win.location.pathname)) attachKeydown();
    else detachKeydown();
  }

  function readFlags(): void {
    autoEnabled = root.getAttribute(LIVE_AUTO_QUALITY_ATTR) === '1';
    shortcutsEnabled = root.getAttribute(LIVE_SHORTCUTS_ATTR) === '1';
  }

  function onLocationChange(): void {
    if (disposed) return;
    const previousRoom = appliedRoom;
    appliedRoom = null;
    if (!isLiveRoomPath(win.location.pathname)) {
      cancelApply();
      detachKeydown();
      return;
    }
    if (previousRoom === null || previousRoom !== roomKey()) cancelApply();
    syncShortcuts();
    syncAutoQuality();
  }

  const onAttributes: MutationCallback = (mutations) => {
    let autoChanged = false;
    let shortcutsChanged = false;
    for (const mutation of mutations) {
      if (mutation.attributeName === LIVE_AUTO_QUALITY_ATTR) autoChanged = true;
      if (mutation.attributeName === LIVE_SHORTCUTS_ATTR) shortcutsChanged = true;
    }
    readFlags();
    if (shortcutsChanged) syncShortcuts();
    if (autoChanged) {
      if (!autoEnabled) appliedRoom = null;
      syncAutoQuality();
    }
  };

  const attrObserver = new MutationObserver(onAttributes);
  attrObserver.observe(root, {
    attributes: true,
    attributeFilter: [LIVE_AUTO_QUALITY_ATTR, LIVE_SHORTCUTS_ATTR],
  });

  const navigation = (win as unknown as { navigation?: NavigationLike }).navigation;
  const navListener = (): void => onLocationChange();
  let removeNav: () => void;
  if (navigation && typeof navigation.addEventListener === 'function') {
    navigation.addEventListener('navigate', navListener);
    removeNav = () => navigation.removeEventListener?.('navigate', navListener);
  } else {
    removeNav = () => undefined;
  }
  win.addEventListener('popstate', navListener);
  win.addEventListener('hashchange', navListener);

  readFlags();
  syncShortcuts();
  syncAutoQuality();

  return () => {
    if (disposed) return;
    disposed = true;
    attrObserver.disconnect();
    cancelApply();
    detachKeydown();
    removeNav();
    win.removeEventListener('popstate', navListener);
    win.removeEventListener('hashchange', navListener);
  };
}
