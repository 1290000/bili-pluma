/**
 * resultbar（document DOM）：推荐流计数条 + 右侧「换一换」按钮，插在 `.container.is-version8` 之前。
 *
 * - 结构：`div.pluma-home-resultbar` >
 *   `p.pluma-home-resultbar__count`（`为你推荐 · N 个视频`）+
 *   `button.pluma-home-resultbar__roll`（换一换，位置固定在本行右端 —— 原 B站 换一换所在处，
 *   不是悬浮控件，ADR 0061）；
 * - 换一换点击：
 *   - 默认转发原站隐藏的 `.feed-roll-btn .roll-btn` 的 click（B站 自己刷新推荐流）；
 *   - 「首页推荐流使用取流账号」开启时（`#pluma-feed-hide` 存在），首屏 SSR `.feed-card`
 *     批被隐藏、可见的是原站 rcmd 批（`.bili-feed-card`），原 `.roll-btn` 只刷新被隐藏的
 *     `.feed-card` 批 —— 改点右侧悬浮栏「刷新内容」内层 `.flexible-roll-btn-inner`
 *     （重新拉取 rcmd 批并回到顶部，ADR 0077）；按钮短暂旋转；
 * - 计数 = 容器内 `VIDEO_CARD_SELECTOR` 数量（取流账号隐藏生效时排除 `.feed-card` 子树，
 *   MutationObserver 监听容器 childList 与 head 里隐藏样式增删，150ms 防抖后重算）；
 * - `dispose()`：断开 observer、移除 element、清计时器（幂等）。
 */

import { FEED_CARD_SELECTOR, HIDE_STYLE_ID } from '@core/feed-identity/feed-hide';
import { CONTAINER_SELECTOR, ROLL_BTN_SELECTOR, VIDEO_CARD_SELECTOR } from './selectors';

export interface ResultbarHandle {
  element: HTMLElement;
  dispose(): void;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

/** 刷新图标（与 `@ui-kit/Icon` 的 refresh 同路径；纯 DOM，不引 Preact） */
function createRefreshIcon(doc: Document): SVGSVGElement {
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', '14');
  svg.setAttribute('height', '14');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const p1 = doc.createElementNS(SVG_NS, 'path');
  p1.setAttribute('d', 'M20 12a8 8 0 1 1-2.3-5.6');
  const p2 = doc.createElementNS(SVG_NS, 'path');
  p2.setAttribute('d', 'M20 4v5h-5');
  svg.appendChild(p1);
  svg.appendChild(p2);
  return svg;
}

/** 首页推荐流使用取流账号（首屏 `.feed-card` 批被隐藏）是否生效 */
function isFeedAccountHideActive(doc: Document): boolean {
  return doc.getElementById(HIDE_STYLE_ID) !== null;
}

/**
 * 找「换一换」要转发的原站控件（ADR 0077）。
 *
 * - 取流账号隐藏生效：可见流是原站 rcmd 批（`.bili-feed-card`），原 `.roll-btn` 只刷新被隐藏的
 *   `.feed-card` 批（点完只有轮播变、视频卡不动）→ 改点右侧悬浮栏「刷新内容」内层
 *   `.flexible-roll-btn-inner`：重新拉取 rcmd 批并回到顶部，与「换一换」语义一致；
 * - 否则：原 `.feed-roll-btn .roll-btn`（无则 `.roll-btn`）。
 *
 * 找不到 `.flexible-roll-btn-inner` 时回退 `.roll-btn`，至少不让点击完全无反应。
 */
function findRollSource(doc: Document): HTMLElement | null {
  if (isFeedAccountHideActive(doc)) {
    const inner = doc.querySelector<HTMLElement>(
      '.flexible-roll-btn .flexible-roll-btn-inner, .flexible-roll-btn-inner',
    );
    if (inner) return inner;
  }
  return doc.querySelector<HTMLElement>(
    `.feed-roll-btn ${ROLL_BTN_SELECTOR}, ${ROLL_BTN_SELECTOR}`,
  );
}

/** 挂载 resultbar；找不到 `.container.is-version8`（或没有父节点）→ 返回 null */
export function mountResultbar(doc: Document): ResultbarHandle | null {
  const container = doc.querySelector<HTMLElement>(CONTAINER_SELECTOR);
  const parent = container?.parentElement ?? null;
  if (!container || !parent) return null;
  const containerEl: HTMLElement = container;
  const parentEl: HTMLElement = parent;

  const element = doc.createElement('div');
  element.className = 'pluma-home-resultbar';

  const count = doc.createElement('p');
  count.className = 'pluma-home-resultbar__count';
  element.appendChild(count);

  const roll = doc.createElement('button');
  roll.type = 'button';
  roll.className = 'pluma-home-resultbar__roll';
  roll.setAttribute('aria-label', '换一换');
  const label = doc.createElement('span');
  label.textContent = '换一换';
  roll.appendChild(createRefreshIcon(doc));
  roll.appendChild(label);
  element.appendChild(roll);

  let rollTimer: ReturnType<typeof setTimeout> | null = null;
  const onRollClick = (ev: MouseEvent): void => {
    ev.stopPropagation();
    ev.preventDefault();
    const source = findRollSource(doc);
    if (!source) return;
    try {
      source.click();
    } catch {
      return;
    }
    roll.dataset.rolling = 'true';
    if (rollTimer !== null) clearTimeout(rollTimer);
    rollTimer = setTimeout(() => {
      rollTimer = null;
      roll.removeAttribute('data-rolling');
    }, 600);
  };
  roll.addEventListener('click', onRollClick);

  function countCards(): number {
    const cards = containerEl.querySelectorAll(VIDEO_CARD_SELECTOR);
    if (!isFeedAccountHideActive(doc)) return cards.length;
    // 取流账号隐藏生效：`.feed-card`（含其内嵌的 `.bili-feed-card`）是隐藏的首屏 SSR 批，不计数
    let visible = 0;
    for (const card of cards) {
      if (!card.closest(FEED_CARD_SELECTOR)) visible += 1;
    }
    return visible;
  }

  function updateCount(): void {
    const next = `为你推荐 · ${countCards()} 个视频`;
    // 数量没变不重写文本节点（无限滚动期间推荐流容器持续有 childList 变动，ADR 0072）
    if (count.textContent !== next) count.textContent = next;
  }

  updateCount();
  parentEl.insertBefore(element, containerEl);

  let debounce: ReturnType<typeof setTimeout> | null = null;
  const observer = new MutationObserver(() => {
    if (debounce !== null) clearTimeout(debounce);
    debounce = setTimeout(() => {
      debounce = null;
      updateCount();
    }, 150);
  });
  observer.observe(containerEl, { childList: true });
  // 取流账号开关切换会增删 `<head>` 里的隐藏样式（不碰推荐流容器）→ 计数口径跟着变
  const head = doc.head ?? doc.documentElement;
  if (head) observer.observe(head, { childList: true });

  let disposed = false;
  return {
    element,
    dispose(): void {
      if (disposed) return;
      disposed = true;
      observer.disconnect();
      roll.removeEventListener('click', onRollClick);
      if (debounce !== null) {
        clearTimeout(debounce);
        debounce = null;
      }
      if (rollTimer !== null) {
        clearTimeout(rollTimer);
        rollTimer = null;
      }
      element.remove();
    },
  };
}
