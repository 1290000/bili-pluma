/**
 * 大航海榜单条目的 Shadow DOM 样式注入（2026-12-27）。
 *
 * 展开态「大航海」榜单每一条是一个 `webcomponent-userinfo` 自定义元素（open shadow root），
 * 内部结构与 B站 皮肤样式都在 shadow 里 —— 页面级 CSS 进不去，所以这里把
 * `LIVE_GUARD_SHADOW_CSS` 追加进每个条目的 shadow root，并给前三名的名次元素补
 * `data-pluma-rank`（B站 前三名是位图、元素无文本，CSS 用 `::before` 画数字 chip）。
 *
 * 触发时机：直播页美化启用时由 `controller.ts` 挂上。`#rank-list-vm` 与条目都是异步创建、
 * 且 B站 可能重渲染整个侧栏（旧容器被替换），所以**不绑定某个容器节点**，而是观察
 * `documentElement` 的子树新增：新增节点是 `webcomponent-userinfo` 或其子树含条目时才处理。
 * 每个已处理的 shadow root 也挂一个轻量观察器，B站 重渲染后补回样式。
 * 关闭美化 / 卸载时全部断开并移除注入的样式，零残留。
 */

/** 注入到条目 shadow root 的样式节点 id */
export const LIVE_GUARD_SHADOW_STYLE_ID = 'pluma-live-rank-shadow';

/** 大航海条目（`webcomponent-userinfo`）shadow root 内的 MIUIX OS4 重绘样式 */
export const LIVE_GUARD_SHADOW_CSS = `
.userinfo_wb {
  display: flex !important;
  align-items: center;
  height: 44px;
  padding: 0 6px;
  box-sizing: border-box;
  border-radius: 12px;
  color: var(--pluma-home-card-title);
  transition: background-color var(--pluma-home-motion-duration, 160ms) var(--pluma-ease, ease-out);
}
.userinfo_wb:hover {
  background: color-mix(in srgb, var(--pluma-home-card-title) 4%, transparent);
}
.userinfo_wb .rank {
  flex: 0 0 22px;
  width: 22px !important;
  height: 22px !important;
  margin: 0 6px 0 0 !important;
  border-radius: 7px;
  background-image: none !important;
  background-color: transparent !important;
  color: var(--pluma-home-card-meta) !important;
  font-size: 12px !important;
  font-weight: 600 !important;
  line-height: 22px !important;
  text-align: center;
  font-style: normal;
}
.userinfo_wb .rank.top3-ranknum {
  background-color: var(--pluma-home-accent-soft) !important;
  color: var(--pluma-home-accent-soft-text) !important;
  font-weight: 700 !important;
}
.userinfo_wb .rank.top3-ranknum::before {
  content: attr(data-pluma-rank);
}
.userinfo_wb .faceBox {
  flex: 0 0 30px;
  width: 30px !important;
  height: 30px !important;
  margin: 0 8px 0 0 !important;
}
.userinfo_wb .face {
  width: 30px !important;
  height: 30px !important;
  border-radius: 50%;
  background-size: cover !important;
  background-position: center !important;
  box-shadow: 0 0 0 2px var(--pluma-home-page-surface), var(--pluma-home-card-edge);
}
.userinfo_wb .guard-border {
  display: none !important;
}
.userinfo_wb .nameBox {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 3px;
  margin: 0 !important;
}
.userinfo_wb .uname {
  max-width: 100%;
}
.userinfo_wb .uname a {
  color: var(--pluma-home-card-title) !important;
  font-size: 13px !important;
  font-weight: 500 !important;
}
.userinfo_wb .fans-medal-item {
  transform: scale(0.94);
  transform-origin: left center;
}
`;

export interface LiveRankShadowHandle {
  /** 断开观察器并移除已注入的样式（幂等） */
  dispose(): void;
}

interface TimerHost {
  setTimeout: (handler: () => void, timeout: number) => number;
  clearTimeout: (handle: number) => void;
}

const HOST_SELECTOR = 'webcomponent-userinfo';
const SHADOW_RETRY_MS = 60;
const SHADOW_MAX_RETRIES = 20;

function readRank(host: Element): number | null {
  try {
    const raw = host.getAttribute('userinfo');
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { rank?: unknown };
    const rank = Number(parsed?.rank);
    return Number.isFinite(rank) && rank > 0 ? rank : null;
  } catch {
    return null;
  }
}

/**
 * 在直播页安装大航海条目 shadow 样式注入；返回解除函数（页面生命周期内不调用）。
 */
export function installLiveRankShadow(doc: Document = document): LiveRankShadowHandle {
  const win = (doc.defaultView ?? (globalThis as unknown as Window)) as unknown as TimerHost;
  let disposed = false;
  let rootObserver: MutationObserver | null = null;
  const shadowObservers = new Map<Element, MutationObserver>();
  const styledRoots = new Set<ShadowRoot>();
  const pendingTimers = new Set<number>();

  function clearTimers(): void {
    for (const handle of pendingTimers) win.clearTimeout(handle);
    pendingTimers.clear();
  }

  function ensureStyle(shadow: ShadowRoot): void {
    if (disposed) return;
    const existing = shadow.querySelector<HTMLElement>(`#${LIVE_GUARD_SHADOW_STYLE_ID}`);
    if (!existing) {
      const style = doc.createElement('style');
      style.id = LIVE_GUARD_SHADOW_STYLE_ID;
      style.textContent = LIVE_GUARD_SHADOW_CSS;
      shadow.appendChild(style);
      styledRoots.add(shadow);
    }
  }

  function syncRank(host: Element, shadow: ShadowRoot): void {
    const rank = readRank(host);
    if (rank === null || rank > 3) return;
    const rankEl = shadow.querySelector('.rank.top3-ranknum');
    if (rankEl && rankEl.getAttribute('data-pluma-rank') !== String(rank)) {
      rankEl.setAttribute('data-pluma-rank', String(rank));
    }
  }

  function ensureHost(host: Element, attempts = SHADOW_MAX_RETRIES): void {
    if (disposed) return;
    const shadow = (host as HTMLElement).shadowRoot;
    if (!shadow) {
      // 自定义元素可能还没 upgrade / attachShadow：短暂重试（有界）
      if (attempts <= 0) return;
      const timer = win.setTimeout(() => {
        pendingTimers.delete(timer);
        ensureHost(host, attempts - 1);
      }, SHADOW_RETRY_MS);
      pendingTimers.add(timer);
      return;
    }
    ensureStyle(shadow);
    syncRank(host, shadow);
    if (!shadowObservers.has(host)) {
      const observer = new MutationObserver(() => {
        if (disposed) return;
        if (!shadow.querySelector(`#${LIVE_GUARD_SHADOW_STYLE_ID}`)) ensureStyle(shadow);
        // 条目内容常晚于宿主插入才渲染（名次元素那时才出现）→ 每次内容变化都补一次名次标记
        syncRank(host, shadow);
      });
      try {
        observer.observe(shadow, { childList: true, subtree: true });
      } catch {
        return;
      }
      shadowObservers.set(host, observer);
    }
  }

  function scan(root: ParentNode): void {
    if (disposed) return;
    for (const host of root.querySelectorAll(HOST_SELECTOR)) ensureHost(host);
  }

  function handleAdded(node: Node): void {
    if (disposed || node.nodeType !== 1) return;
    const el = node as Element;
    if (el.matches?.(HOST_SELECTOR)) {
      ensureHost(el);
      return;
    }
    if (typeof el.querySelector === 'function' && el.querySelector(HOST_SELECTOR)) {
      scan(el);
    }
  }

  // 初始扫描（document_start 时通常还没有条目）
  scan(doc);

  const root = doc.documentElement ?? doc;
  if (typeof MutationObserver !== 'undefined') {
    rootObserver = new MutationObserver((mutations) => {
      if (disposed) return;
      for (const mutation of mutations) {
        for (const node of mutation.addedNodes) handleAdded(node);
      }
    });
    try {
      rootObserver.observe(root, { childList: true, subtree: true });
    } catch {
      rootObserver = null;
    }
  }

  return {
    dispose(): void {
      if (disposed) return;
      disposed = true;
      clearTimers();
      rootObserver?.disconnect();
      rootObserver = null;
      for (const observer of shadowObservers.values()) observer.disconnect();
      shadowObservers.clear();
      for (const shadow of styledRoots) {
        shadow.querySelector(`#${LIVE_GUARD_SHADOW_STYLE_ID}`)?.remove();
      }
      styledRoots.clear();
    },
  };
}
