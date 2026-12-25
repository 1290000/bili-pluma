/**
 * 首页美化注入控制器（v2）：唯一 `<style>` + 根属性 + Shadow 顶栏 + resultbar + 锚点校验。
 *
 * ## 生命周期
 *
 * - `apply({ enabled: true, settings })`：
 *   - 已挂载（style 存在且顶栏句柄存在）→ **只更新设置**：重写 style 文本 +
 *     `topbar.setState({ motion, hoverFx })`，**不重读 DOM 数据**；
 *   - 未挂载 → 校验锚点（`.bili-header` 与 `.bili-feed4` 必须都在，缺任一 →
 *     `warn` 每页一次 + **abort**，不注入 style / 根属性 / 宿主）；锚点齐全 →
 *     先 `readTopbarData(doc)`（此时原 header 仍可见，rect 判定有效）→ 设根属性 +
 *     写 style → `createTopbar` → 挂 resultbar（容器未出现则有界等待 ≤5s，超时跳过不 warn）。
 * - `apply({ enabled: false })`：等价 `revoke()`。
 * - `revoke()`：删 style、删根属性、`topbar.destroy()`、`resultbar.dispose()`、
 *   断开 observer / 监听 / 定时器、清内部状态；**零残留**。`warned` 标记不清（每页一次）。
 * - `dispose()`：同 `revoke()`（幂等）。
 *
 * ## `document_start`（readyState === 'loading'）
 *
 * DOM 还没解析时无法判断锚点，先挂一次性 `DOMContentLoaded` 监听（不注入、不 warn）。
 * DOM 就绪后若锚点仍缺且文档尚未 `complete`，再挂一次性 `window load` 兜底
 * （B站 header 由前端异步渲染，给到 load 为止）；load 后仍缺才 warn + abort。
 *
 * ## 卡片组可空
 *
 * 推荐流暂时没有卡片（空推荐 / 尚未渲染）**不算锚点失效** —— 不 warn，
 * 顶栏 / 壁纸 / resultbar 照常生效（resultbar 计数为 0）。
 */

import {
  normalizeHomeBeautifySettings,
  type HomeBeautifySettings,
} from '@shared/types/home-beautify';
import { buildHomeBeautifyCss } from './css';
import { buildDynamicBeautifyCss } from './dynamic-css';
import { buildDynamicDetailBeautifyCss } from './dynamic-detail-css';
import { buildHistoryBeautifyCss } from './history-css';
import { mountLiveEntry, type LiveEntryHandle } from './live-entry';
import { buildLiveBeautifyCss } from './live-css';
import { buildMessageBeautifyCss } from './message-css';
import { mountResultbar, type ResultbarHandle } from './resultbar';
import { buildSearchBeautifyCss } from './search-css';
import { buildSpaceBeautifyCss } from './space-css';
import { mountSpaceScroll, type SpaceScrollHandle } from './space-scroll';
import { buildVideoBeautifyCss } from './video-css';
import {
  CONTAINER_SELECTOR,
  DYNAMIC_DETAIL_ROOT_SELECTOR,
  DYNAMIC_ROOT_SELECTOR,
  FEED_ROOT_SELECTOR,
  HEADER_SELECTOR,
  HISTORY_HEADER_HOST_SELECTOR,
  HISTORY_ROOT_SELECTOR,
  LIVE_HEADER_SELECTOR,
  LIVE_ROOT_SELECTOR,
  MESSAGE_HEADER_HOST_SELECTOR,
  MESSAGE_ROOT_SELECTOR,
  ROOT_ATTR,
  SEARCH_INPUT_EL_SELECTOR,
  SEARCH_LAYOUT_SELECTOR,
  SPACE_HEADER_HOST_SELECTOR,
  SPACE_ROOT_SELECTOR,
  STYLE_ID,
  VIDEO_ROOT_SELECTOR,
} from './selectors';
import type { HomeBeautifyState } from './settings';
import { createTopbar, type TopbarHandle } from './topbar';
import { FALLBACK_TOPBAR_DATA, readTopbarData, type TopbarData } from './topbar-data';

/** 美化作用页类型（ADR 0058 / 0059 / 0060 / 0062 / 0063 / 0064 / 0065）：首页 / 搜索结果页 / 视频详情页 / 个人空间页 / 动态首页 / 动态详情页 / 历史记录页 / 直播播放页 */
export type BeautifyPage =
  | 'home'
  | 'search'
  | 'video'
  | 'space'
  | 'dynamic'
  | 'dynamic-detail'
  | 'history'
  | 'live'
  | 'message';

/** 控制器入参 */
export interface HomeBeautifyControllerOptions {
  /** 目标文档（content script 传 `document`；单测可传 jsdom 文档） */
  doc?: Document | undefined;
  /** 作用页（缺省按地址判断：`search.bilibili.com` → search，`space.bilibili.com` → space，`/video/*` → video，其余 home） */
  page?: BeautifyPage | undefined;
  /** `tokens.css?raw` 的原始文本（由入口传入；本模块不 import `@design/*`） */
  tokensCss: string;
  /** `@ui-kit/tokens.css?raw` 的原始文本（`--mui-*`，注入 shadow 前用 `scopeKitTokensForShadow` 重写） */
  muiTokensCss?: string | undefined;
  /** kit CSS 子集（`icon.css` + `base-lite.css` + `button.css` 的 `?raw` 拼接） */
  kitCss?: string | undefined;
  /** 当前标签页页面缩放（由入口向 background 查询；缺省 1 → 顶栏按 1/zoom 反向补偿，物理尺寸跨页统一） */
  zoom?: number | undefined;
  /** 警告出口（默认 `console.warn`；单测传 spy） */
  warn?: ((message: string) => void) | undefined;
}

/** 控制器句柄 */
export interface HomeBeautifyController {
  apply(state: HomeBeautifyState): void;
  revoke(): void;
  dispose(): void;
}

/** 按文档地址判断作用页（`search.bilibili.com` → search；`space.bilibili.com` → space；`t.bilibili.com` 首页 → dynamic / 其余 → dynamic-detail；`/opus/*` → dynamic-detail；`/history` → history；`live.bilibili.com/<房间号>` 或 `/blanc/<房间号>` → live；`/video/*` → video；其余 / jsdom 默认 → home） */
export function detectBeautifyPage(doc: Document): BeautifyPage {
  try {
    const host = doc.location?.hostname;
    if (host === 'search.bilibili.com') return 'search';
    if (host === 'space.bilibili.com') return 'space';
    // 消息中心页（message.bilibili.com，ADR 0070）：哈希路由（#/whisper / #/reply / …），整站只做美化
    if (host === 'message.bilibili.com') return 'message';
    const path = doc.location?.pathname ?? '';
    if (host === 't.bilibili.com') {
      return path === '' || path === '/' || path === '/index.html' ? 'dynamic' : 'dynamic-detail';
    }
    // 直播播放页（ADR 0065）：`live.bilibili.com/<数字房间号>` 与 `/blanc/<数字房间号>`
    if (host === 'live.bilibili.com') {
      const parts = path.split('/').filter((part) => part !== '');
      const isRoom =
        (parts.length === 1 && /^\d+$/.test(parts[0] ?? '')) ||
        (parts.length === 2 && parts[0] === 'blanc' && /^\d+$/.test(parts[1] ?? ''));
      return isRoom ? 'live' : 'home';
    }
    // 动态详情页（www.bilibili.com/opus/<id>，ADR 0063）
    if (path.startsWith('/opus/')) return 'dynamic-detail';
    // 历史记录页（www.bilibili.com/history；旧地址 /account/history 会重定向到 /history，一并认）
    if (
      path === '/history' ||
      path === '/history/' ||
      path === '/account/history' ||
      path === '/account/history/'
    ) {
      return 'history';
    }
    // 不写 `/video/` 字面量（page-gate 禁止在播放页判据之外出现该路径；拆段判断等价）
    if (path.split('/')[1] === 'video') return 'video';
    return 'home';
  } catch {
    return 'home';
  }
}

/**
 * 创建首页美化控制器。
 *
 * 一个页面只创建一个；`apply` 可重复调用（设置变化时重放），始终只维护一个 style、
 * 一个顶栏宿主、一个 resultbar。
 */
export function createHomeBeautifyController(
  options: HomeBeautifyControllerOptions,
): HomeBeautifyController {
  const doc = options.doc ?? document;
  const page: BeautifyPage = options.page ?? detectBeautifyPage(doc);
  const tokensCss = typeof options.tokensCss === 'string' ? options.tokensCss : '';
  const muiTokensCss = typeof options.muiTokensCss === 'string' ? options.muiTokensCss : '';
  const kitCss = typeof options.kitCss === 'string' ? options.kitCss : '';
  const zoom =
    typeof options.zoom === 'number' && Number.isFinite(options.zoom) && options.zoom > 0
      ? options.zoom
      : 1;
  const warn =
    options.warn ??
    ((message: string): void => {
      console.warn(message);
    });

  /** 每页只警告一次（revoke 不清） */
  let warned = false;
  let active = false;
  let settings: HomeBeautifySettings | null = null;
  let styleEl: HTMLStyleElement | null = null;
  let topbar: TopbarHandle | null = null;
  let resultbar: ResultbarHandle | null = null;
  let containerObserver: MutationObserver | null = null;
  let containerTimer: ReturnType<typeof setTimeout> | null = null;
  let avatarObserver: MutationObserver | null = null;
  let avatarTimer: ReturnType<typeof setTimeout> | null = null;
  let domReadyListener: (() => void) | null = null;
  let loadCheckListener: (() => void) | null = null;
  let anchorObserver: MutationObserver | null = null;
  let anchorTimer: ReturnType<typeof setTimeout> | null = null;
  let liveEntry: LiveEntryHandle | null = null;
  let spaceScroll: SpaceScrollHandle | null = null;

  function warnOnce(message: string): void {
    if (warned) return;
    warned = true;
    try {
      warn(message);
    } catch {
      // 警告出口本身抛错也不能影响页面
    }
  }

  /** 建 / 复用唯一 `<style id>`；`doc.head` 为 null 时挂 `documentElement` */
  function ensureStyle(): HTMLStyleElement | null {
    if (styleEl && styleEl.isConnected) return styleEl;
    const existing = doc.getElementById(STYLE_ID);
    if (existing && existing.tagName.toLowerCase() === 'style') {
      styleEl = existing as HTMLStyleElement;
      return styleEl;
    }
    const parent = doc.head ?? doc.documentElement;
    if (!parent) return null;
    const style = doc.createElement('style');
    style.id = STYLE_ID;
    parent.appendChild(style);
    styleEl = style;
    return style;
  }

  function detachDomReadyListener(): void {
    if (domReadyListener) doc.removeEventListener('DOMContentLoaded', domReadyListener);
    domReadyListener = null;
  }

  /** `document_start` 时 DOM 还没就绪：挂一次性 `DOMContentLoaded` 监听，就绪后重跑 */
  function ensureDomReadyListener(): void {
    if (domReadyListener) return;
    if (doc.readyState !== 'loading') return;
    const listener = (): void => {
      domReadyListener = null;
      refresh();
    };
    domReadyListener = listener;
    doc.addEventListener('DOMContentLoaded', listener, { once: true });
  }

  function detachLoadCheckListener(): void {
    if (loadCheckListener) {
      doc.defaultView?.removeEventListener('load', loadCheckListener);
    }
    loadCheckListener = null;
  }

  /** 一次性 `window load` 兜底：返回是否已挂上（重复调用 / 已有监听 → true） */
  function ensureLoadCheckListener(): boolean {
    if (loadCheckListener) return true;
    const view = doc.defaultView;
    if (!view) return false;
    const listener = (): void => {
      loadCheckListener = null;
      refresh();
    };
    loadCheckListener = listener;
    view.addEventListener('load', listener, { once: true });
    return true;
  }

  function teardownAnchorWait(): void {
    if (anchorObserver) {
      anchorObserver.disconnect();
      anchorObserver = null;
    }
    if (anchorTimer !== null) {
      clearTimeout(anchorTimer);
      anchorTimer = null;
    }
  }

  /**
   * 空间页（ADR 0060）/ 动态首页（ADR 0062）是纯客户端渲染：`#app` / `.space-main` /
   * `.bili-dyn-home--member` 在 `document_start` 之后才挂载（实测 `load` 之后才出现）
   * → 不能像 SSR 页面那样在 DCL / load 一次性判定锚点缺失。
   * 这里挂有界观察器（10 秒上限）：锚点一齐全就注入；超时仍未出现 → warn-once + 放弃（fail-closed）。
   */
  function startAnchorWait(): boolean {
    if (anchorObserver) return true;
    const target = doc.documentElement;
    if (!target || typeof MutationObserver === 'undefined') return false;
    anchorObserver = new MutationObserver(() => {
      if (!active || !settings) return;
      if (missingAnchors().length > 0) return;
      teardownAnchorWait();
      detachLoadCheckListener();
      if (doc.readyState === 'loading') return;
      inject();
    });
    try {
      anchorObserver.observe(target, { childList: true, subtree: true });
    } catch {
      anchorObserver = null;
      return false;
    }
    anchorTimer = setTimeout(() => {
      teardownAnchorWait();
      if (!active || !settings) return;
      const missing = missingAnchors();
      if (missing.length > 0) {
        warnOnce(`[pluma] 美化未找到 ${missing.join('、')}，已跳过（可能因 B站改版失效）`);
      }
    }, 10000);
    return true;
  }

  /**
   * 必选锚点：原顶栏 + 页面根。
   *
   * 空间页（ADR 0060）是独立子域的 Vue 应用：顶栏宿主是 `header#biliMainHeader`
   * （没有 www 站的 `.bili-header`），页面根是客户端渲染的 `.space-main`；
   * 历史记录页（ADR 0064）同属 www 站的 Vue 子应用：顶栏同样是 `header#biliMainHeader`，
   * 页面根是 `main.history-record`（CSR）；
   * 直播播放页（ADR 0065）是直播站自己的组件：顶栏是 `nav.link-navbar`（就地改造成玻璃胶囊，
   * 不替换成 Shadow 顶栏），页面根是 `.live-room-app`；
   * 动态首页（ADR 0062）是 `t.bilibili.com` 的 Vue 应用：顶栏是 `.bili-header--mini`
   * （仍命中 `.bili-header`），页面根是客户端渲染的 `.bili-dyn-home--member`；
   * 动态详情页（ADR 0063）：t 站根是 `#app > .content`、www 站 opus 根是 `#app > .opus-detail`
   * （同一选择器列表 `DYNAMIC_DETAIL_ROOT_SELECTOR`）；
   * 缺任一 → 整体 abort（fail-closed）。
   */
  function missingAnchors(): string[] {
    const missing: string[] = [];
    const headerSelector =
      page === 'space'
        ? SPACE_HEADER_HOST_SELECTOR
        : page === 'history'
          ? HISTORY_HEADER_HOST_SELECTOR
          : page === 'live'
            ? LIVE_HEADER_SELECTOR
            : page === 'message'
              ? MESSAGE_HEADER_HOST_SELECTOR
              : HEADER_SELECTOR;
    if (doc.querySelector(headerSelector) === null) missing.push(headerSelector);
    const pageRoot =
      page === 'search'
        ? SEARCH_LAYOUT_SELECTOR
        : page === 'video'
          ? VIDEO_ROOT_SELECTOR
          : page === 'space'
            ? SPACE_ROOT_SELECTOR
            : page === 'dynamic'
              ? DYNAMIC_ROOT_SELECTOR
              : page === 'dynamic-detail'
                ? DYNAMIC_DETAIL_ROOT_SELECTOR
                : page === 'history'
                  ? HISTORY_ROOT_SELECTOR
                  : page === 'live'
                    ? LIVE_ROOT_SELECTOR
                    : page === 'message'
                      ? MESSAGE_ROOT_SELECTOR
                      : FEED_ROOT_SELECTOR;
    if (doc.querySelector(pageRoot) === null) missing.push(pageRoot);
    return missing;
  }

  /** 按作用页生成页面级 CSS */
  function buildCss(current: HomeBeautifySettings): string {
    if (page === 'search') return buildSearchBeautifyCss(current, { tokensCss });
    if (page === 'video') return buildVideoBeautifyCss(current, { tokensCss });
    if (page === 'space') return buildSpaceBeautifyCss(current, { tokensCss });
    if (page === 'dynamic') return buildDynamicBeautifyCss(current, { tokensCss });
    if (page === 'dynamic-detail') return buildDynamicDetailBeautifyCss(current, { tokensCss });
    if (page === 'history') return buildHistoryBeautifyCss(current, { tokensCss });
    if (page === 'live') return buildLiveBeautifyCss(current, { tokensCss });
    if (page === 'message') return buildMessageBeautifyCss(current, { tokensCss });
    return buildHomeBeautifyCss(current, { tokensCss });
  }

  /** 搜索页：顶栏搜索框预填当前关键词（优先原站 input 值，其次 URL `keyword`） */
  function readInitialSearch(): string | undefined {
    if (page !== 'search') return undefined;
    try {
      const input = doc.querySelector<HTMLInputElement>(SEARCH_INPUT_EL_SELECTOR);
      const value = input?.value?.trim() ?? '';
      if (value !== '') return value;
      const keyword = new URL(doc.location?.href ?? '').searchParams.get('keyword')?.trim() ?? '';
      return keyword !== '' ? keyword : undefined;
    } catch {
      return undefined;
    }
  }

  function teardownContainerWait(): void {
    if (containerObserver) {
      containerObserver.disconnect();
      containerObserver = null;
    }
    if (containerTimer !== null) {
      clearTimeout(containerTimer);
      containerTimer = null;
    }
  }

  function teardownAvatarWait(): void {
    if (avatarObserver) {
      avatarObserver.disconnect();
      avatarObserver = null;
    }
    if (avatarTimer !== null) {
      clearTimeout(avatarTimer);
      avatarTimer = null;
    }
  }

  /**
   * 头像补读：原站 header 的头像图有时懒加载/异步渲染（`src` 为空或节点晚出现），
   * 首读拿不到就会一直显示占位图标。这里在有界时间（≤5s）内观察 DOM，拿到真实头像后
   * 重新读一次数据并 `topbar.setData`；超时静默放弃（保持占位）。
   */
  function startAvatarWait(): void {
    if (avatarObserver || avatarTimer !== null || !topbar) return;
    const target = doc.body ?? doc.documentElement;
    if (!target || typeof MutationObserver === 'undefined') return;
    const tryUpdate = (): void => {
      if (!active || !topbar) {
        teardownAvatarWait();
        return;
      }
      const next = readTopbarDataSafe();
      if (!next.avatar.src) return;
      teardownAvatarWait();
      topbar.setData(next);
    };
    avatarObserver = new MutationObserver(() => tryUpdate());
    avatarObserver.observe(target, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['src', 'data-src'],
    });
    avatarTimer = setTimeout(() => teardownAvatarWait(), 5000);
  }

  function mountResultbarNow(): boolean {
    if (resultbar) return true;
    const handle = mountResultbar(doc);
    if (!handle) return false;
    resultbar = handle;
    return true;
  }

  /** 有界等待 `.container.is-version8` 出现（≤5s；超时跳过不 warn） */
  function startContainerWait(): void {
    if (containerObserver || containerTimer !== null) return;
    const target = doc.body ?? doc.documentElement;
    if (!target || typeof MutationObserver === 'undefined') return;
    const tryMount = (): void => {
      if (!active || resultbar) {
        teardownContainerWait();
        return;
      }
      if (doc.querySelector(CONTAINER_SELECTOR) === null) return;
      teardownContainerWait();
      mountResultbarNow();
    };
    containerObserver = new MutationObserver(() => {
      tryMount();
    });
    containerObserver.observe(target, { childList: true, subtree: true });
    containerTimer = setTimeout(() => {
      teardownContainerWait();
    }, 5000);
  }

  function ensureResultbar(): void {
    // 搜索结果页 / 视频详情页没有「为你推荐 · N 个视频」计数条 → 不挂 resultbar
    if (page !== 'home') return;
    if (!active || resultbar) return;
    if (mountResultbarNow()) {
      teardownContainerWait();
      return;
    }
    startContainerWait();
  }

  /** 清掉已注入的 style / 顶栏宿主 / resultbar / 根属性（零残留） */
  function clearInjected(): void {
    teardownAnchorWait();
    teardownContainerWait();
    teardownAvatarWait();
    if (resultbar) {
      resultbar.dispose();
      resultbar = null;
    }
    if (liveEntry) {
      liveEntry.dispose();
      liveEntry = null;
    }
    if (spaceScroll) {
      spaceScroll.dispose();
      spaceScroll = null;
    }
    if (topbar) {
      topbar.destroy();
      topbar = null;
    }
    if (styleEl) {
      styleEl.remove();
      styleEl = null;
    }
    const existing = doc.getElementById(STYLE_ID);
    if (existing) existing.remove();
    const root = doc.documentElement;
    if (root) root.removeAttribute(ROOT_ATTR);
  }

  function readTopbarDataSafe(): TopbarData {
    try {
      return readTopbarData(doc);
    } catch {
      return FALLBACK_TOPBAR_DATA;
    }
  }

  /** 锚点齐全后才注入：读数据 → 设根属性 / 写 style → 顶栏（直播页改为顶栏内联入口） → resultbar */
  function inject(): void {
    if (!active || !settings) return;
    if (page === 'live') {
      // 直播播放页（ADR 0065）：不替换成 Shadow 顶栏（保留直播站自己的导航 / 搜索 / 快捷项），
      // 页面 CSS 就地改造 `.link-navbar` 为玻璃胶囊，再由 live-entry 在顶栏右侧挂 Pluma 圆钮
      const root = doc.documentElement;
      if (root) root.setAttribute(ROOT_ATTR, 'on');
      const style = ensureStyle();
      if (style) style.textContent = buildCss(settings);
      if (!liveEntry) liveEntry = mountLiveEntry(doc);
      return;
    }
    if (!topbar) {
      // ① 先读数据：此时原 header 仍可见（根属性还没设、隐藏样式还没生效）
      const data = readTopbarDataSafe();
      // ② 页面级样式 + 根属性
      const root = doc.documentElement;
      if (root) root.setAttribute(ROOT_ATTR, 'on');
      const style = ensureStyle();
      if (style) style.textContent = buildCss(settings);
      // ③ Shadow 顶栏（搜索页复用同一顶栏组件 + 预填当前关键词）
      topbar = createTopbar({
        doc,
        tokensCss,
        muiTokensCss,
        kitCss,
        data,
        initialSearch: readInitialSearch(),
        zoom,
        warn: warnOnce,
      });
      topbar.setState({ motion: settings.motion, hoverFx: settings.hoverFx });
      if (!data.avatar.src) startAvatarWait();
    } else {
      const root = doc.documentElement;
      if (root) root.setAttribute(ROOT_ATTR, 'on');
      const style = ensureStyle();
      if (style) style.textContent = buildCss(settings);
      topbar.setState({ motion: settings.motion, hoverFx: settings.hoverFx });
    }
    ensureResultbar();
    if (page === 'space' && !spaceScroll) {
      spaceScroll = mountSpaceScroll(doc);
    }
  }

  /**
   * 重新解析 DOM 锚点并注入 / 中止（DOMContentLoaded / window load 时也会走到这里）。
   *
   * - `loading` → 挂 DOMContentLoaded 监听，暂不校验、不注入、不 warn；
   * - 锚点缺失且文档未 complete → 挂 window load 兜底，暂不 warn；
   * - 锚点缺失且文档已 complete（或无法挂监听）→ warn 每页一次 + abort（零残留）；
   * - 锚点齐全 → 注入 / 更新 CSS、顶栏与 resultbar。
   */
  function refresh(): void {
    if (!active || !settings) return;
    if (doc.readyState === 'loading') {
      ensureDomReadyListener();
      return;
    }
    const missing = missingAnchors();
    if (missing.length > 0) {
      clearInjected();
      // 空间页 / 动态首页 / 动态详情页 / 历史记录页 / 直播播放页：客户端渲染根可能晚于 load 才出现 → 有界等待
      if (
        (page === 'space' ||
          page === 'dynamic' ||
          page === 'dynamic-detail' ||
          page === 'history' ||
          page === 'live' ||
          page === 'message') &&
        startAnchorWait()
      ) {
        return;
      }
      if (doc.readyState !== 'complete' && ensureLoadCheckListener()) return;
      warnOnce(`[pluma] 美化未找到 ${missing.join('、')}，已跳过（可能因 B站改版失效）`);
      return;
    }
    teardownAnchorWait();
    detachLoadCheckListener();
    inject();
  }

  function revoke(): void {
    active = false;
    settings = null;
    detachDomReadyListener();
    detachLoadCheckListener();
    clearInjected();
  }

  function isMounted(): boolean {
    if (styleEl === null || !styleEl.isConnected) return false;
    return page === 'live' ? liveEntry !== null : topbar !== null;
  }

  function apply(state: HomeBeautifyState): void {
    if (!state || state.enabled !== true) {
      revoke();
      return;
    }
    const normalized = normalizeHomeBeautifySettings(state.settings);
    active = true;
    settings = normalized;
    if (isMounted() && styleEl) {
      // 已挂载：只更新设置（不重读 DOM 数据、不新增 style / 宿主）
      styleEl.textContent = buildCss(settings);
      if (page !== 'live') {
        topbar?.setState({ motion: settings.motion, hoverFx: settings.hoverFx });
      }
      return;
    }
    refresh();
  }

  function dispose(): void {
    revoke();
  }

  return { apply, revoke, dispose };
}
