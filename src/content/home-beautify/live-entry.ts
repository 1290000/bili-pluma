/**
 * 直播播放页的页内 Pluma 入口（ADR 0065）。
 *
 * ## 为什么不是 Shadow 顶栏的 `.pt-pluma`
 *
 * 直播播放页的顶栏是 B站 直播站自己的组件（`.link-navbar`：10 项导航 + 搜索 +
 * 关注 / 购买电池 / 下载客户端 / 我要开播），与主站 `TopbarData` 结构不同，也不该被
 * 主站顶栏替换（会丢掉直播专属入口）。所以这一页**就地改造原顶栏**为玻璃胶囊，
 * 再由本模块在顶栏右侧（头像左边）挂一个 36×36 的 Pluma 圆钮：
 * - 外观由 `live-css.ts` 的 `.pluma-live-entry` 规则负责（与 Shadow 顶栏同一套令牌）；
 * - 点按派发 `PANEL_TOGGLE_EVENT` → `content-panel` 开合面板；
 * - `documentElement[data-pluma-panel-ready/open/update]` → 显隐 / 激活态 / 新版本圆点；
 * - 挂载期间在 `documentElement` 上置 `PANEL_INLINE_ENTRY_ATTR` → 面板隐藏自己的悬浮胶囊；
 *   卸载（关闭美化 / 扩展失效）时移除属性 → 胶囊恢复（与顶栏宿主存在等价）。
 *
 * 纯 DOM（无 Preact）：体量小、与页面 CSS 同源、单测可在 jsdom 直接驱动。
 */

import {
  PANEL_CLOSED_EVENT,
  PANEL_INLINE_ENTRY_ATTR,
  PANEL_OPEN_ATTR,
  PANEL_READY_ATTR,
  PANEL_TOGGLE_EVENT,
  PANEL_UPDATE_ATTR,
} from '@shared/constants/panel-bridge';
import { LIVE_ENTRY_ID, LIVE_HEADER_RIGHT_SELECTOR } from './selectors';

export interface LiveEntryHandle {
  /** 注入的入口按钮（测试 / 调试用） */
  button: HTMLButtonElement;
  /** 摘监听 / 断开观察器 / 移除按钮 / 清 inline-entry 属性（幂等） */
  dispose(): void;
}

/** 与 `@ui-kit/Icon` 的 `sparkle` 同一路径（20 网格 / 1.75 描边 / currentColor） */
const SPARKLE_SVG =
  '<svg width="20" height="20" viewBox="0 0 22 22" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
  '<path d="M11 3.5 12.7 8.8 18 10.5l-5.3 1.7L11 17.5l-1.7-5.3L4 10.5l5.3-1.7L11 3.5Z"/>' +
  '<path d="M18.5 15.5 19.2 17.6 21.3 18.3 19.2 19 18.5 21.1 17.8 19 15.7 18.3 17.8 17.6 18.5 15.5Z"/>' +
  '</svg>';

/**
 * 在直播顶栏右侧挂 Pluma 入口（插在 `.right-part` 首位，即头像左侧）。
 *
 * 返回 `null` 表示当前 DOM 没有 `.link-navbar .right-part`（B站 改版 / 未渲染）。
 */
export function mountLiveEntry(doc: Document): LiveEntryHandle | null {
  try {
    const right = doc.querySelector<HTMLElement>(LIVE_HEADER_RIGHT_SELECTOR);
    const root = doc.documentElement;
    if (!right || !root) return null;

    // 幂等：清掉上一次可能残留的同 id 节点（扩展热重载 / 异常退出）
    doc.getElementById(LIVE_ENTRY_ID)?.remove();

    const button = doc.createElement('button');
    button.id = LIVE_ENTRY_ID;
    button.className = 'pluma-live-entry';
    button.type = 'button';
    button.setAttribute('aria-controls', 'pluma-panel-sheet');
    button.innerHTML = `${SPARKLE_SVG}<span class="pluma-live-entry__dot" aria-hidden="true"></span>`;

    const sync = (): void => {
      const ready = root.hasAttribute(PANEL_READY_ATTR);
      const open = root.getAttribute(PANEL_OPEN_ATTR) === 'true';
      const update = root.hasAttribute(PANEL_UPDATE_ATTR);
      button.hidden = !ready;
      button.dataset.panelOpen = open ? 'true' : 'false';
      button.dataset.panelUpdate = update && !open ? 'true' : 'false';
      button.setAttribute('aria-expanded', open ? 'true' : 'false');
      button.setAttribute(
        'aria-label',
        open ? '收起 Pluma 面板' : update ? '打开 Pluma 面板（有新版本）' : '打开 Pluma 面板',
      );
    };

    const onClick = (ev: Event): void => {
      ev.stopPropagation();
      ev.preventDefault();
      doc.dispatchEvent(new CustomEvent(PANEL_TOGGLE_EVENT));
    };
    const onClosed = (): void => {
      try {
        button.focus({ preventScroll: true });
      } catch {
        // jsdom / 不可聚焦：忽略
      }
    };

    button.addEventListener('click', onClick);
    doc.addEventListener(PANEL_CLOSED_EVENT, onClosed);
    right.insertBefore(button, right.firstElementChild);
    root.setAttribute(PANEL_INLINE_ENTRY_ATTR, '');
    sync();

    let observer: MutationObserver | null = null;
    if (typeof MutationObserver !== 'undefined') {
      observer = new MutationObserver(sync);
      observer.observe(root, {
        attributes: true,
        attributeFilter: [PANEL_READY_ATTR, PANEL_OPEN_ATTR, PANEL_UPDATE_ATTR],
      });
    }

    let disposed = false;
    const dispose = (): void => {
      if (disposed) return;
      disposed = true;
      button.removeEventListener('click', onClick);
      doc.removeEventListener(PANEL_CLOSED_EVENT, onClosed);
      observer?.disconnect();
      observer = null;
      button.remove();
      root.removeAttribute(PANEL_INLINE_ENTRY_ATTR);
    };

    return { button, dispose };
  } catch {
    return null;
  }
}
