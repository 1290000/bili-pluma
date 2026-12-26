// @vitest-environment jsdom

/**
 * resultbar 单测（`mountResultbar`）。
 *
 * 覆盖：
 * - 插在 `.container.is-version8` 之前（前一个兄弟）；
 * - 计数文本 `为你推荐 · N 个视频`（N = 容器内 `.bili-video-card.is-rcmd` 数量）；
 * - 右端「换一换」按钮（ADR 0061）：固定在本行右端（文档流内，非悬浮），点击转发 `.roll-btn.click()`
 *   并带短暂旋转态；取流账号隐藏生效时改点 `.flexible-roll-btn-inner`（ADR 0077），
 *   计数排除隐藏的 `.feed-card` 批；dispose 清计时器 / 摘监听；
 * - 追加卡后（MutationObserver + 150ms 防抖）计数更新；
 * - 找不到容器返回 null；dispose 移除 element、断开 observer、幂等。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';

import { mountResultbar } from '../../../../src/content/home-beautify/resultbar';

function setupDom(cardCount: number): HTMLElement {
  const cards = Array.from({ length: cardCount })
    .map(
      () =>
        '<div class="bili-feed-card"><div class="bili-video-card is-rcmd"><a class="bili-video-card__image--link"></a></div></div>',
    )
    .join('');
  document.body.innerHTML = [
    '<main><div class="feed2"><div class="recommended-container_floor-aside">',
    `<div class="container is-version8">${cards}</div>`,
    '</div></div></main>',
  ].join('');
  const container = document.querySelector<HTMLElement>('.container.is-version8');
  if (!container) throw new Error('fixture 缺容器');
  return container;
}

function appendCard(container: HTMLElement): void {
  const card = document.createElement('div');
  card.className = 'bili-feed-card';
  const inner = document.createElement('div');
  inner.className = 'bili-video-card is-rcmd';
  card.appendChild(inner);
  container.appendChild(card);
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

afterEach(() => {
  document.body.innerHTML = '';
  document.getElementById('pluma-feed-hide')?.remove();
  vi.restoreAllMocks();
});

describe('mountResultbar：挂载 / 计数 / 换一换 / 清理（ADR 0061）', () => {
  it('插在容器之前；计数 + 右端「换一换」按钮（图标 + 文本）', () => {
    const container = setupDom(3);
    const handle = mountResultbar(document);
    if (!handle) throw new Error('应挂载成功');

    expect(handle.element.previousElementSibling).toBeNull();
    expect(handle.element.nextElementSibling).toBe(container);
    expect(handle.element.classList.contains('pluma-home-resultbar')).toBe(true);
    expect(handle.element.parentElement).toBe(container.parentElement);

    const count = handle.element.querySelector('.pluma-home-resultbar__count');
    expect(count?.textContent).toBe('为你推荐 · 3 个视频');
    expect(handle.element.querySelector('.pluma-home-resultbar__shuffle')).toBeNull();
    const roll = handle.element.querySelector<HTMLButtonElement>('.pluma-home-resultbar__roll');
    expect(roll).not.toBeNull();
    expect(roll?.getAttribute('aria-label')).toBe('换一换');
    expect(roll?.textContent).toContain('换一换');
    expect(roll?.querySelector('svg')).not.toBeNull();

    handle.dispose();
  });

  it('点击换一换：转发原站 .roll-btn.click()，按钮带旋转态；dispose 后不再触发', async () => {
    setupDom(2);
    document.body.insertAdjacentHTML(
      'beforeend',
      '<button class="roll-btn" type="button">换一换</button>',
    );
    const original = document.querySelector<HTMLButtonElement>('.roll-btn');
    const onClick = vi.fn();
    original?.addEventListener('click', onClick);
    const handle = mountResultbar(document);
    if (!handle) throw new Error('应挂载成功');
    const roll = handle.element.querySelector<HTMLButtonElement>('.pluma-home-resultbar__roll');
    roll?.click();
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(roll?.dataset.rolling).toBe('true');

    await wait(650);
    expect(roll?.hasAttribute('data-rolling')).toBe(false);

    handle.dispose();
    roll?.click();
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('追加卡片后（MutationObserver + 150ms 防抖）计数更新', async () => {
    const container = setupDom(2);
    const handle = mountResultbar(document);
    if (!handle) throw new Error('应挂载成功');
    const count = handle.element.querySelector('.pluma-home-resultbar__count');
    expect(count?.textContent).toBe('为你推荐 · 2 个视频');

    appendCard(container);
    await wait(220);
    expect(count?.textContent).toBe('为你推荐 · 3 个视频');

    handle.dispose();
  });

  it('取流账号隐藏生效：换一换改点 .flexible-roll-btn-inner（ADR 0077）', () => {
    setupDom(2);
    document.head.insertAdjacentHTML('beforeend', '<style id="pluma-feed-hide"></style>');
    document.body.insertAdjacentHTML(
      'beforeend',
      '<button class="roll-btn" type="button">换一换</button>' +
        '<div class="flexible-roll-btn"><div class="flexible-roll-btn-inner">刷新内容</div></div>',
    );
    const originalRoll = vi.fn();
    document.querySelector('.roll-btn')?.addEventListener('click', originalRoll);
    const inner = document.querySelector<HTMLElement>('.flexible-roll-btn-inner');
    const innerClick = vi.fn();
    inner?.addEventListener('click', innerClick);

    const handle = mountResultbar(document);
    if (!handle) throw new Error('应挂载成功');
    const roll = handle.element.querySelector<HTMLButtonElement>('.pluma-home-resultbar__roll');
    roll?.click();

    expect(innerClick, '取流账号开启时应刷新可见的 rcmd 批').toHaveBeenCalledTimes(1);
    expect(
      originalRoll,
      '原 .roll-btn 只刷新被隐藏的 .feed-card 批，不应再点',
    ).not.toHaveBeenCalled();
    handle.dispose();
  });

  it('取流账号隐藏生效时计数排除 .feed-card 子树；隐藏样式增删后计数更新', async () => {
    const container = setupDom(2);
    container.insertAdjacentHTML(
      'beforeend',
      '<div class="feed-card"><div class="bili-feed-card"><div class="bili-video-card is-rcmd"></div></div></div>',
    );
    const style = document.createElement('style');
    style.id = 'pluma-feed-hide';
    document.head.appendChild(style);

    const handle = mountResultbar(document);
    if (!handle) throw new Error('应挂载成功');
    const count = handle.element.querySelector('.pluma-home-resultbar__count');
    expect(count?.textContent).toBe('为你推荐 · 2 个视频');

    // 关掉取流账号：隐藏样式被移除（head 变更）→ 隐藏批恢复显示并计入
    style.remove();
    await wait(220);
    expect(count?.textContent).toBe('为你推荐 · 3 个视频');

    handle.dispose();
  });

  it('找不到容器 → null（不抛）', () => {
    document.body.innerHTML = '<div class="bili-feed4"></div>';
    expect(mountResultbar(document)).toBeNull();
  });

  it('dispose：移除 element、断开 observer（再追加卡不报错）、幂等', async () => {
    const container = setupDom(1);
    const handle = mountResultbar(document);
    if (!handle) throw new Error('应挂载成功');
    const count = handle.element.querySelector('.pluma-home-resultbar__count');
    handle.dispose();
    expect(handle.element.isConnected).toBe(false);
    expect(document.querySelector('.pluma-home-resultbar')).toBeNull();
    expect(() => handle.dispose()).not.toThrow();

    expect(() => {
      appendCard(container);
    }).not.toThrow();
    await wait(220);
    expect(count?.textContent).toBe('为你推荐 · 1 个视频');
  });
});
