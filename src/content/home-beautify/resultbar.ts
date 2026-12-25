/**
 * resultbar（document DOM）：推荐流计数条 + 右侧「换一换」按钮，插在 `.container.is-version8` 之前。
 *
 * - 结构：`div.pluma-home-resultbar` >
 *   `p.pluma-home-resultbar__count`（`为你推荐 · N 个视频`）+
 *   `button.pluma-home-resultbar__roll`（换一换，位置固定在本行右端 —— 原 B站 换一换所在处，
 *   不是悬浮控件，ADR 0061）；
 * - 换一换点击：转发原站隐藏的 `.roll-btn` 的 click（B站 自己刷新推荐流），按钮短暂旋转；
 * - 计数 = 容器内 `VIDEO_CARD_SELECTOR` 数量（MutationObserver 监听容器 childList，
 *   150ms 防抖后重算）；
 * - `dispose()`：断开 observer、移除 element、清计时器（幂等）。
 */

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
    const source = doc.querySelector<HTMLElement>(
      `.feed-roll-btn ${ROLL_BTN_SELECTOR}, ${ROLL_BTN_SELECTOR}`,
    );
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
    return containerEl.querySelectorAll(VIDEO_CARD_SELECTOR).length;
  }

  function updateCount(): void {
    count.textContent = `为你推荐 · ${countCards()} 个视频`;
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
