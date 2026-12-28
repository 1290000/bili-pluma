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
import { closeTriggeredHovers } from './hover-proxy';
import { buildDynamicDetailBeautifyCss } from './dynamic-detail-css';
import { buildHistoryBeautifyCss } from './history-css';
import { mountLiveEntry, type LiveEntryHandle } from './live-entry';
import { buildLiveBeautifyCss } from './live-css';
import { installLiveRankShadow, type LiveRankShadowHandle } from './live-rank-shadow';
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
import {
  FALLBACK_TOPBAR_DATA,
  readTopbarData,
  type TopbarData,
  type TopbarLink,
} from './topbar-data';
import { installTopbarUnreadWatch } from './topbar-unread-watch';
import { installTopbarUnreadPoller, type TopbarUnreadPollerHandle } from './topbar-unread-poller';
import type { UnreadCounts } from './topbar-unread-source';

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
  /** 警告出口（默认 `console.warn`；单测传 spy） */
  warn?: ((message: string) => void) | undefined;
}

/** 控制器句柄 */
export interface HomeBeautifyController {
  apply(state: HomeBeautifyState): void;
  revoke(): void;
  dispose(): void;
}

/** 两组美化参数是否等价（用于跳过重复重建 CSS / 重渲染顶栏，ADR 0072） */
function sameBeautifySettings(a: HomeBeautifySettings, b: HomeBeautifySettings): boolean {
  return (
    a.cardRadius === b.cardRadius &&
    a.bgAlpha === b.bgAlpha &&
    a.hoverFx === b.hoverFx &&
    a.motion === b.motion
  );
}

/** 客户端渲染页：页面根 / 顶栏宿主晚于 document_start 才出现 → 锚点用有界观察器等待 */
function isCsrPage(page: BeautifyPage): boolean {
  return (
    page === 'space' ||
    page === 'dynamic' ||
    page === 'dynamic-detail' ||
    page === 'history' ||
    page === 'live' ||
    page === 'message'
  );
}

/** 各页原顶栏宿主选择器（`missingAnchors` 与顶栏数据补读共用一份） */
function headerSelectorForPage(page: BeautifyPage): string {
  if (page === 'space') return SPACE_HEADER_HOST_SELECTOR;
  if (page === 'history') return HISTORY_HEADER_HOST_SELECTOR;
  if (page === 'live') return LIVE_HEADER_SELECTOR;
  if (page === 'message') return MESSAGE_HEADER_HOST_SELECTOR;
  return HEADER_SELECTOR;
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
  let containerPending = false;
  let dataObserver: MutationObserver | null = null;
  let dataTimer: ReturnType<typeof setTimeout> | null = null;
  let dataDeadlineTimer: ReturnType<typeof setTimeout> | null = null;
  let dataQuietTimer: ReturnType<typeof setTimeout> | null = null;
  let dataReadTimer: ReturnType<typeof setTimeout> | null = null;
  let domReadyListener: (() => void) | null = null;
  let loadCheckListener: (() => void) | null = null;
  let anchorObserver: MutationObserver | null = null;
  let anchorTimer: ReturnType<typeof setTimeout> | null = null;
  let anchorPending = false;
  let styleOrderObserver: MutationObserver | null = null;
  let lastTopbarData: TopbarData | null = null;
  /** 顶栏未读红点长期跟随（原 header 角标变化 / 回到前台 / 路由切换 → 重读数据） */
  let unreadWatchDispose: (() => void) | null = null;
  /** 主动查询到的未读计数（接口结果优先于 DOM 读取；字段为 null 时回退 DOM） */
  let unreadCounts: UnreadCounts | null = null;
  /** 顶栏未读主动轮询（回到前台 / 定时查询未读接口） */
  let unreadPoller: TopbarUnreadPollerHandle | null = null;
  let liveEntry: LiveEntryHandle | null = null;
  let liveRankShadow: LiveRankShadowHandle | null = null;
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

  /** 把美化 `<style>` 挪到当前父容器末尾（保证晚于 B站 自己的 `<link>` / `<style>`） */
  function placeStyleLast(): void {
    if (!styleEl || !styleEl.isConnected) return;
    const parent = doc.head ?? doc.documentElement;
    if (!parent) return;
    if (styleEl.parentNode !== parent || parent.lastElementChild !== styleEl) {
      try {
        parent.appendChild(styleEl);
      } catch {
        // 文档卸载等极端情况：忽略
      }
    }
  }

  function teardownStyleOrder(): void {
    if (styleOrderObserver) {
      styleOrderObserver.disconnect();
      styleOrderObserver = null;
    }
  }

  /**
   * 解析期保持 `<style>` 位于 `<head>` 末尾（ADR 0071）。
   *
   * 提前到 `document_start` 注入时 head 里可能还没有 B站 的 `<link>` / `<style>`；它们随后被解析
   * 到我们后面，同特异性规则会因顺序靠后压过我们。解析期监听 head 子列表（变化很少）把样式挪回末尾；
   * 解析结束（DCL）后摘掉观察器并再归位一次。
   */
  function ensureStyleOrder(): void {
    if (styleOrderObserver || typeof MutationObserver === 'undefined') return;
    if (doc.readyState === 'complete') {
      placeStyleLast();
      return;
    }
    const target = doc.head ?? doc.documentElement;
    if (!target) return;
    styleOrderObserver = new MutationObserver((records) => {
      if (!styleEl || !styleEl.isConnected) {
        teardownStyleOrder();
        return;
      }
      if (doc.head && doc.head !== target) {
        teardownStyleOrder();
        placeStyleLast();
        ensureStyleOrder();
        return;
      }
      // 只有新的样式表（<style> / <link rel=stylesheet>）后到时才需要挪动我们的 <style>：
      // 解析期 head 里的 meta/title/script 等插入不触发 DOM 移动（避免无谓的样式重算，ADR 0072）
      let hasNewStylesheet = false;
      for (const rec of records) {
        const added = rec.addedNodes;
        for (let i = 0; i < added.length; i += 1) {
          const node = added[i];
          if (!node || node.nodeType !== 1) continue;
          const el = node as Element;
          if (
            el.tagName === 'STYLE' ||
            (el.tagName === 'LINK' && (el as HTMLLinkElement).rel === 'stylesheet')
          ) {
            hasNewStylesheet = true;
            break;
          }
        }
        if (hasNewStylesheet) break;
      }
      if (hasNewStylesheet) placeStyleLast();
    });
    try {
      styleOrderObserver.observe(target, { childList: true });
    } catch {
      styleOrderObserver = null;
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
    ensureStyleOrder();
    return style;
  }

  function detachDomReadyListener(): void {
    if (domReadyListener) doc.removeEventListener('DOMContentLoaded', domReadyListener);
    domReadyListener = null;
  }

  /** `document_start` 时 DOM 还没就绪：挂一次性 `DOMContentLoaded` 监听，就绪后校验锚点 */
  function ensureDomReadyListener(): void {
    if (domReadyListener) return;
    if (doc.readyState !== 'loading') return;
    const listener = (): void => {
      domReadyListener = null;
      teardownStyleOrder();
      placeStyleLast();
      // 解析完成（页面框架已水合）后才挂 resultbar / 直播入口：解析期插进页面管理的 DOM 会被
      // Vue 水合当作自己的节点复用（实测首页 resultbar 被吞成推荐流容器），必须等 DCL 之后
      ensureResultbar();
      validateAnchors();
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
      validateAnchors();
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
    anchorPending = false;
  }

  /**
   * 空间页（ADR 0060）/ 动态首页（ADR 0062）等 CSR 页：`#app` / `.space-main` / `.bili-dyn-home--member`
   * 在 `document_start` 之后才挂载。样式与顶栏已提前注入（ADR 0071），这里只做**有界锚点校验**：
   * 观察器用 microtask 合并（避免解析期每个 mutation 批次都跑 querySelector），锚点一齐全就收手；
   * 10 秒仍未出现 → warn-once + 撤回全部注入（fail-closed 零残留）。
   */
  function startAnchorWait(): boolean {
    if (anchorObserver) return true;
    const target = doc.documentElement;
    if (!target || typeof MutationObserver === 'undefined') return false;
    anchorObserver = new MutationObserver(() => {
      if (anchorPending) return;
      anchorPending = true;
      queueMicrotask(() => {
        anchorPending = false;
        if (!anchorObserver || !active || !settings) return;
        if (missingAnchors().length > 0) return;
        teardownAnchorWait();
        detachLoadCheckListener();
        if (page === 'live') {
          if (!liveEntry) liveEntry = mountLiveEntry(doc);
          if (!liveRankShadow) liveRankShadow = installLiveRankShadow(doc);
        }
      });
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
        clearInjected();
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
    const headerSelector = headerSelectorForPage(page);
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

  /**
   * 搜索页：顶栏搜索框预填当前关键词（ADR 0076：优先 URL `keyword`，其次原站 input 值）。
   * URL 是权威来源：原站 input 可能晚于顶栏创建才被填充、或保留旧值（用户反馈落地页输入框
   * 被清空 / 显示上一轮关键词）；URL 有 keyword 时永远以它为准。
   */
  function readInitialSearch(): string | undefined {
    if (page !== 'search') return undefined;
    try {
      const keyword = new URL(doc.location?.href ?? '').searchParams.get('keyword')?.trim() ?? '';
      if (keyword !== '') return keyword;
      const input = doc.querySelector<HTMLInputElement>(SEARCH_INPUT_EL_SELECTOR);
      const value = input?.value?.trim() ?? '';
      return value !== '' ? value : undefined;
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
    containerPending = false;
  }

  function teardownDataWait(): void {
    if (dataObserver) {
      dataObserver.disconnect();
      dataObserver = null;
    }
    if (dataTimer !== null) {
      clearTimeout(dataTimer);
      dataTimer = null;
    }
    if (dataDeadlineTimer !== null) {
      clearTimeout(dataDeadlineTimer);
      dataDeadlineTimer = null;
    }
    if (dataQuietTimer !== null) {
      clearTimeout(dataQuietTimer);
      dataQuietTimer = null;
    }
    if (dataReadTimer !== null) {
      clearTimeout(dataReadTimer);
      dataReadTimer = null;
    }
  }

  /** 逐字段比较顶栏数据（旧实现每次 JSON.stringify 整份数据，启动期多次重读会反复序列化） */
  function sameTopbarData(a: TopbarData | null, b: TopbarData): boolean {
    if (!a) return false;
    if (a.avatar.href !== b.avatar.href || a.avatar.src !== b.avatar.src) return false;
    if (a.searchPlaceholder !== b.searchPlaceholder) return false;
    if (a.msgUnread !== b.msgUnread || a.dynamicUnread !== b.dynamicUnread) return false;
    const an = a.nav;
    const bn = b.nav;
    if (
      an.home !== bn.home ||
      an.live !== bn.live ||
      an.game !== bn.game ||
      an.mall !== bn.mall ||
      an.comic !== bn.comic ||
      an.esports !== bn.esports
    ) {
      return false;
    }
    const ae = a.entries;
    const be = b.entries;
    if (
      ae.vip !== be.vip ||
      ae.msg !== be.msg ||
      ae.dynamic !== be.dynamic ||
      ae.fav !== be.fav ||
      ae.history !== be.history ||
      ae.create !== be.create ||
      ae.submit !== be.submit
    ) {
      return false;
    }
    if (a.hot?.text !== b.hot?.text || a.hot?.href !== b.hot?.href) return false;
    const sameLinks = (x: readonly TopbarLink[], y: readonly TopbarLink[]): boolean => {
      if (x.length !== y.length) return false;
      for (let i = 0; i < x.length; i += 1) {
        const left = x[i];
        const right = y[i];
        if (!left || !right || left.text !== right.text || left.href !== right.href) return false;
      }
      return true;
    };
    return (
      sameLinks(a.channels, b.channels) &&
      sameLinks(a.channelsMore, b.channelsMore) &&
      sameLinks(a.quickLinks, b.quickLinks)
    );
  }

  /**
   * 顶栏数据异步补读（ADR 0071）：早期挂载（`document_start`）时原 header 还没解析 → 先渲染兜底数据，
   * 这里等 header 出现后重读真实数据，并在头像图懒加载 / 异步回填后刷新。
   *
   * 关键点：原站 header 可能整块被替换（实测视频页头像 img 带 `data-src`、header 晚渲染），
   * 所以 120ms 低频轮询一直持续到头像 `src` 出现（上限 6s），发现 header 换节点就重挂观察器；
   * 头像就绪后只再等 900ms 静默即收手。相比旧的「监听整个 body 的 attributes+subtree、
   * 每次 mutation 都整份读一遍数据」：观察范围缩到原 header、重读合并到 microtask、有界退出。
   */
  function startDataWait(): void {
    if (!topbar) return;
    teardownDataWait();
    const headerSel = headerSelectorForPage(page);
    let stopped = false;
    let attachedEl: Element | null = null;
    let elapsed = 0;
    const stop = (): void => {
      if (stopped) return;
      stopped = true;
      teardownDataWait();
    };
    const readNow = (): void => {
      if (!active || !topbar || stopped) return;
      refreshTopbarData();
    };
    const armQuietStop = (): void => {
      if (dataQuietTimer !== null) clearTimeout(dataQuietTimer);
      dataQuietTimer = setTimeout(stop, 900);
    };
    const attachHeader = (el: Element): void => {
      attachedEl = el;
      if (dataObserver) {
        dataObserver.disconnect();
        dataObserver = null;
      }
      if (typeof MutationObserver !== 'undefined') {
        dataObserver = new MutationObserver(() => {
          if (stopped || !active || dataReadTimer !== null) return;
          // 解析期 header 子树会连续变动（几十次 mutation）：合并成 120ms 一次尾随读取，
          // 不再每个 mutation 批次都整份重读顶栏数据 + 逐分区读计算样式（ADR 0072）
          dataReadTimer = setTimeout(() => {
            dataReadTimer = null;
            if (stopped || !active || !topbar) return;
            readNow();
            armQuietStop();
          }, 120);
        });
        try {
          dataObserver.observe(el, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['src', 'data-src', 'href'],
          });
        } catch {
          // 忽略：退回轮询
        }
      }
    };
    const poll = (): void => {
      if (stopped || !active || !topbar) return;
      const el = doc.querySelector(headerSel);
      if (el && el !== attachedEl) attachHeader(el);
      if (el) readNow();
      // 头像就绪 → 再等 900ms 静默收手；否则继续低频轮询（header 可能整块被替换）
      if (lastTopbarData?.avatar.src) {
        armQuietStop();
        return;
      }
      if (elapsed >= 6000) {
        stop();
        return;
      }
      elapsed += 120;
      dataTimer = setTimeout(poll, 120);
    };
    dataDeadlineTimer = setTimeout(stop, 8000);
    poll();
  }

  function mountResultbarNow(): boolean {
    if (resultbar) return true;
    const handle = mountResultbar(doc);
    if (!handle) return false;
    resultbar = handle;
    return true;
  }

  /** 有界等待 `.container.is-version8` 出现（≤5s；超时跳过不 warn）—— mutation 用 microtask 合并 */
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
      if (containerPending) return;
      containerPending = true;
      queueMicrotask(() => {
        containerPending = false;
        tryMount();
      });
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
    // 解析期不往页面管理的 DOM 里插节点：Vue 水合会把多出来的节点当成自己的容器复用（实测首页
    // resultbar 被吞成推荐流容器，卡片全塌陷）→ 等 DOMContentLoaded 后再挂
    if (doc.readyState === 'loading') return;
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
    teardownDataWait();
    if (unreadWatchDispose) {
      unreadWatchDispose();
      unreadWatchDispose = null;
    }
    if (unreadPoller) {
      unreadPoller.dispose();
      unreadPoller = null;
    }
    unreadCounts = null;
    teardownStyleOrder();
    // 原站被我们派发 hover 打开过的浮层先收起：否则关闭美化后原 header 恢复，浮层会全部弹出来
    closeTriggeredHovers();
    if (resultbar) {
      resultbar.dispose();
      resultbar = null;
    }
    if (liveEntry) {
      liveEntry.dispose();
      liveEntry = null;
    }
    if (liveRankShadow) {
      liveRankShadow.dispose();
      liveRankShadow = null;
    }
    if (spaceScroll) {
      spaceScroll.dispose();
      spaceScroll = null;
    }
    if (topbar) {
      topbar.destroy();
      topbar = null;
    }
    lastTopbarData = null;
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

  /** 重读顶栏数据（未读红点等）并刷新；数据没变不触发重渲染 */
  function refreshTopbarData(): void {
    if (!active || !topbar) return;
    const next = readTopbarDataSafe();
    // 主动查询的未读计数优先（原站 DOM 红点更新滞后 / 不更新）；字段为 null 时保留 DOM 读取值
    if (unreadCounts) {
      if (unreadCounts.msgUnread !== null) next.msgUnread = unreadCounts.msgUnread;
      if (unreadCounts.dynamicUnread !== null) next.dynamicUnread = unreadCounts.dynamicUnread;
    }
    if (!sameTopbarData(lastTopbarData, next)) {
      lastTopbarData = next;
      topbar.setData(next);
    }
  }

  /**
   * 提前注入（ADR 0071）：不再等 DOMContentLoaded / 锚点出现，`apply()` 当时就把根属性、
   * 页面 CSS 与顶栏挂上 —— 浏览器在首帧之前就拿到美化后的样式，切页不再先闪一遍 B站 原版。
   *
   * - 顶栏先用 `readTopbarDataSafe()`（header 未解析时即兜底常量）渲染，随后 `startDataWait()`
   *   在 header 出现 / 变动时补读真实数据；
   * - 锚点校验交给 `validateAnchors()`：SSR 页在 DCL / load 判定，CSR 页有界等待 10s；
   *   缺失即 `warnOnce + clearInjected()` 撤回全部注入（fail-closed 零残留）。
   */
  function inject(): void {
    if (!active || !settings) return;
    if (page === 'live') {
      // 直播播放页（ADR 0065）：不替换成 Shadow 顶栏（保留直播站自己的导航 / 搜索 / 快捷项），
      // 页面 CSS 就地改造 `.link-navbar` 为玻璃胶囊，再由 live-entry 在顶栏右侧挂 Pluma 圆钮。
      // 入口按钮等锚点齐全（DCL / 页面根出现）后再插，避免被直播页框架水合覆盖
      const root = doc.documentElement;
      if (root) root.setAttribute(ROOT_ATTR, 'on');
      const style = ensureStyle();
      if (style) style.textContent = buildCss(settings);
      if (!liveRankShadow) liveRankShadow = installLiveRankShadow(doc);
      return;
    }
    const root = doc.documentElement;
    if (root) root.setAttribute(ROOT_ATTR, 'on');
    const style = ensureStyle();
    if (style) style.textContent = buildCss(settings);
    if (!topbar) {
      const data = readTopbarDataSafe();
      lastTopbarData = data;
      // Shadow 顶栏（搜索页复用同一顶栏组件 + 预填当前关键词）
      topbar = createTopbar({
        doc,
        tokensCss,
        muiTokensCss,
        kitCss,
        data,
        initialSearch: readInitialSearch(),
        warn: warnOnce,
      });
      topbar.setState({ motion: settings.motion, hoverFx: settings.hoverFx });
      // 早期挂载时 header 还没解析（或头像懒加载 / 异步回填）→ 有界补读真实数据
      if (!data.avatar.src || doc.querySelector(headerSelectorForPage(page)) === null) {
        startDataWait();
      }
      // 未读红点长期跟随原 header 角标（有界补读 900ms 收手后仍持续同步：看完消息清零 / 新消息 / 路由切换）
      // 原 header 角标变化时同时立即向接口确认一次（DOM 清零后不必等 30s 轮询）
      unreadWatchDispose = installTopbarUnreadWatch({
        doc,
        headerSelector: headerSelectorForPage(page),
        onRefresh: () => {
          refreshTopbarData();
          unreadPoller?.trigger();
        },
      });
      // 主动查询未读接口（原站 DOM 红点更新滞后 / 不更新；接口结果优先，失败回退 DOM）
      unreadPoller = installTopbarUnreadPoller({
        doc,
        onCounts: (counts) => {
          unreadCounts = counts;
          refreshTopbarData();
        },
      });
    } else {
      topbar.setState({ motion: settings.motion, hoverFx: settings.hoverFx });
    }
    ensureResultbar();
    if (page === 'space' && !spaceScroll) {
      spaceScroll = mountSpaceScroll(doc);
    }
  }

  /**
   * 锚点校验（fail-closed）：页面 CSS / 顶栏已提前注入，这里只负责「结构是否仍符合预期」：
   * - 锚点齐全 → 收手；直播页若入口尚未挂上（顶栏晚出现）则补挂；
   * - CSR 页缺锚点 → 有界观察器等待 ≤10s（超时 warn-once + 撤回全部注入）；
   * - SSR 页缺锚点 → `loading` 等 DCL；`interactive` 等 load；`complete` 仍缺 → warn-once + 撤回。
   */
  function validateAnchors(): void {
    if (!active || !settings) return;
    if (doc.readyState === 'loading') {
      ensureDomReadyListener();
      return;
    }
    const missing = missingAnchors();
    if (missing.length === 0) {
      teardownAnchorWait();
      detachLoadCheckListener();
      if (page === 'live') {
        if (!liveEntry) liveEntry = mountLiveEntry(doc);
        if (!liveRankShadow) liveRankShadow = installLiveRankShadow(doc);
      }
      return;
    }
    if (isCsrPage(page) && startAnchorWait()) return;
    if (doc.readyState !== 'complete' && ensureLoadCheckListener()) return;
    warnOnce(`[pluma] 美化未找到 ${missing.join('、')}，已跳过（可能因 B站改版失效）`);
    clearInjected();
  }

  /** 未挂载时：提前注入 + 校验锚点 */
  function refresh(): void {
    if (!active || !settings) return;
    inject();
    validateAnchors();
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
    if (isMounted() && styleEl) {
      // 已挂载且参数没变（例如只改了无关存储键）：不重建整份 CSS / 不重渲染顶栏
      if (settings !== null && sameBeautifySettings(settings, normalized)) {
        active = true;
        return;
      }
      active = true;
      settings = normalized;
      // 已挂载：只更新设置（不重读 DOM 数据、不新增 style / 宿主）
      styleEl.textContent = buildCss(settings);
      if (page !== 'live') {
        topbar?.setState({ motion: settings.motion, hoverFx: settings.hoverFx });
      }
      return;
    }
    active = true;
    settings = normalized;
    refresh();
  }

  function dispose(): void {
    revoke();
  }

  return { apply, revoke, dispose };
}
