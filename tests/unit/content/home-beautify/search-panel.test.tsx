// @vitest-environment jsdom

/**
 * 顶栏搜索联想面板（v3.1，`SearchPanel.tsx` + `TopbarApp` 搜索状态机 + `search-proxy`）。
 *
 * 守什么：
 * - 聚焦空搜索框 → 读隐藏原站 `.search-panel` 的 历史 / 热搜 → 渲染 `.pt-search-panel`（`--mui-*` 玻璃样式）；
 * - 输入 → 同步隐藏 input（B站 自己的联想请求）→ 防抖 140ms 后渲染联想词（高亮前缀 `.pt-sp-em`）；
 * - 点击联想词 / 键盘 ↓ + Enter → `navigate(search.bilibili.com/all?keyword=…)` 并关闭面板；
 * - Esc 关闭面板；外部 pointerdown 关闭；点「清空」→ 代理点击隐藏 `.clear` 并刷新面板；
 * - 面板类样式齐全（`TOPBAR_CSS`：`.pt-search-panel` / `.pt-sp-*`）。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createTopbar } from '../../../../src/content/home-beautify/topbar';
import { visibleSuggestions } from '../../../../src/content/home-beautify/topbar/SearchPanel';
import { TOPBAR_CSS } from '../../../../src/content/home-beautify/topbar-css';
import { FALLBACK_TOPBAR_DATA } from '../../../../src/content/home-beautify/topbar-data';
import { tick, waitFor } from './helpers/preact';

function setupOriginalSearch(): { input: HTMLInputElement; panel: HTMLElement } {
  document.body.innerHTML =
    '<div class="center-search-container"><input class="nav-search-input" /></div>' +
    '<div class="search-panel nav-search-panel"></div>';
  const input = document.querySelector<HTMLInputElement>('.center-search-container input')!;
  const panel = document.querySelector<HTMLElement>('.search-panel')!;
  input.addEventListener('input', () => {
    const v = input.value.trim();
    if (v !== '') {
      const items = [v, `${v}剧情`, `${v}攻略`];
      panel.innerHTML =
        '<div class="suggestions">' +
        items
          .map(
            (text) =>
              `<div class="suggest-item" tabindex="0"><em class="suggest_high_light">${v}</em>${text.slice(v.length)}</div>`,
          )
          .join('') +
        '</div>';
    } else {
      panel.innerHTML =
        '<div class="history"><div class="header"><div class="title">搜索历史</div><div class="clear">清空</div></div><div class="histories">' +
        '<div class="history-item" tabindex="0"><div class="history-text">旧历史</div><div class="close">x</div></div>' +
        '</div></div>' +
        '<div class="trending"><div class="header"><div class="title">bilibili热搜</div></div>' +
        '<div class="trending-item" tabindex="0"><div class="trendings-rank search-rank-top">1</div><div class="trending-text">热搜第一</div></div>' +
        '</div>';
    }
  });
  return { input, panel };
}

function mountTopbar() {
  const navigate = vi.fn();
  const handle = createTopbar({
    doc: document,
    tokensCss: '',
    muiTokensCss: '',
    kitCss: '',
    data: {
      ...FALLBACK_TOPBAR_DATA,
      nav: { ...FALLBACK_TOPBAR_DATA.nav },
      entries: { ...FALLBACK_TOPBAR_DATA.entries },
      avatar: { ...FALLBACK_TOPBAR_DATA.avatar },
      channels: FALLBACK_TOPBAR_DATA.channels.map((item) => ({ ...item })),
      channelsMore: FALLBACK_TOPBAR_DATA.channelsMore.map((item) => ({ ...item })),
      quickLinks: FALLBACK_TOPBAR_DATA.quickLinks.map((item) => ({ ...item })),
    },
    navigate,
  });
  const root = handle.root;
  const input = root.querySelector<HTMLInputElement>('.pt-search__input');
  const panel = root.querySelector<HTMLElement>('.pt-search-panel');
  if (!input || !panel) throw new Error('缺搜索节点');
  return { handle, navigate, input, panel };
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('搜索联想面板（v3.1）', () => {
  it('聚焦空搜索框 → 显示 搜索历史 + bilibili 热搜（玻璃面板），点热搜跳搜索', async () => {
    setupOriginalSearch();
    const { handle, navigate, input, panel } = mountTopbar();

    input.focus();
    await waitFor(() => panel.hidden === false && panel.textContent?.includes('热搜第一') === true);
    expect(panel.querySelector('.pt-sp-title')?.textContent).toBe('搜索历史');
    expect(panel.textContent).toContain('旧历史');
    const trending = Array.from(panel.querySelectorAll<HTMLButtonElement>('.pt-sp-item'));
    expect(trending.map((el) => el.textContent)).toEqual(['1热搜第一']);

    trending[0]?.click();
    expect(navigate).toHaveBeenCalledWith(
      `https://search.bilibili.com/all?keyword=${encodeURIComponent('热搜第一')}`,
    );
    await tick();
    expect(panel.hidden).toBe(true);
    handle.destroy();
  });

  it('输入 → 防抖后显示联想词（高亮前缀）；点击联想词跳转并关闭', async () => {
    const { input: origInput } = setupOriginalSearch();
    const { handle, navigate, input, panel } = mountTopbar();

    input.focus();
    input.value = '原神';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await waitFor(
      () => panel.hidden === false && panel.textContent?.includes('原神剧情') === true,
      2500,
    );
    expect(origInput.value).toBe('原神');
    const items = Array.from(panel.querySelectorAll<HTMLButtonElement>('.pt-sp-item'));
    expect(items).toHaveLength(3);
    expect(items[1]?.querySelector('.pt-sp-em')?.textContent).toBe('原神');

    items[1]?.click();
    expect(navigate).toHaveBeenCalledWith(
      `https://search.bilibili.com/all?keyword=${encodeURIComponent('原神剧情')}`,
    );
    await tick();
    expect(panel.hidden).toBe(true);
    handle.destroy();
  });

  it('键盘 ↓ 高亮 + Enter 选中；Esc 关闭面板（输入框保持聚焦）', async () => {
    setupOriginalSearch();
    const { handle, navigate, input, panel } = mountTopbar();

    input.focus();
    input.value = '原神';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await waitFor(
      () => panel.hidden === false && panel.textContent?.includes('原神攻略') === true,
      2500,
    );

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    await tick();
    const first = panel.querySelector('.pt-sp-item');
    expect(first?.className).toContain('pt-sp-item--active');
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    await tick();
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(navigate).toHaveBeenCalledWith(
      `https://search.bilibili.com/all?keyword=${encodeURIComponent('原神剧情')}`,
    );
    await tick();
    expect(panel.hidden).toBe(true);

    // 再开一次 → Esc 关面板（不跳转、不清空输入）
    input.value = '原神';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await waitFor(
      () => panel.hidden === false && panel.textContent?.includes('原神剧情') === true,
      2500,
    );
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await tick();
    expect(panel.hidden).toBe(true);
    expect(navigate).toHaveBeenCalledTimes(1);
    handle.destroy();
  });

  it('「清空」代理点击隐藏 .clear 并刷新面板（历史消失）', async () => {
    const { panel: origPanel } = setupOriginalSearch();
    const onClear = vi.fn(() => {
      const hist = origPanel.querySelector('.history');
      hist?.remove();
    });
    origPanel.addEventListener('click', (ev) => {
      const target = ev.target as HTMLElement | null;
      if (target?.classList.contains('clear')) onClear();
    });
    const { handle, input, panel } = mountTopbar();

    input.focus();
    await waitFor(() => panel.hidden === false && panel.textContent?.includes('旧历史') === true);
    panel.querySelector<HTMLButtonElement>('.pt-sp-clear')?.click();
    await waitFor(
      () => panel.textContent?.includes('旧历史') === false && panel.hidden === false,
      1500,
    );
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(panel.textContent).toContain('热搜第一');
    handle.destroy();
  });

  it('外部 pointerdown 关闭面板；打开分区浮层也会关闭面板', async () => {
    setupOriginalSearch();
    const { handle, input, panel } = mountTopbar();

    input.focus();
    await waitFor(() => panel.hidden === false && panel.textContent?.includes('热搜第一') === true);
    document.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    await tick();
    expect(panel.hidden).toBe(true);

    // jsdom 里 input 仍处于聚焦态 → 先 blur 再 focus 才会重新触发 focus 事件
    input.blur();
    input.focus();
    await waitFor(() => panel.hidden === false && panel.textContent?.includes('热搜第一') === true);
    const trigger = handle.root.querySelector<HTMLElement>('#pt-cat-trigger');
    trigger?.click();
    await tick();
    await tick();
    expect(panel.hidden).toBe(true);
    handle.destroy();
  });

  it('TOPBAR_CSS：搜索面板类齐全（玻璃壳 / 联想 / 高亮 / 历史 chips / 热搜序号）', () => {
    for (const cls of [
      '.pt-search-panel',
      '.pt-sp-list',
      '.pt-sp-item',
      '.pt-sp-em',
      '.pt-sp-section',
      '.pt-sp-clear',
      '.pt-sp-chips',
      '.pt-sp-chip',
      '.pt-sp-rank',
      '.pt-sp-rank--top',
    ]) {
      expect(TOPBAR_CSS, `缺搜索面板样式：${cls}`).toContain(cls);
    }
    expect(TOPBAR_CSS).toContain(
      '@media (prefers-reduced-transparency: reduce) {\n  .pt-nav::before,\n  .pt-popover,\n  .pt-hoverpop,\n  .pt-search-panel {',
    );
  });

  it('wheel 只滚搜索弹窗：preventDefault 且手动更新 scrollTop，不带动整页', async () => {
    setupOriginalSearch();
    const { handle } = mountTopbar();
    const input = handle.root.querySelector<HTMLInputElement>('#pt-search-input')!;
    input.focus();
    const panel = handle.root.querySelector<HTMLElement>('.pt-search-panel')!;
    await waitFor(() => panel.hidden === false);

    Object.defineProperty(panel, 'scrollHeight', { value: 800, configurable: true });
    Object.defineProperty(panel, 'clientHeight', { value: 400, configurable: true });
    const ev = new WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true });
    panel.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    expect(panel.scrollTop).toBe(120);

    // 内容不足一屏也吞掉滚轮，避免链式滚动整页
    Object.defineProperty(panel, 'scrollHeight', { value: 400, configurable: true });
    const ev2 = new WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true });
    panel.dispatchEvent(ev2);
    expect(ev2.defaultPrevented).toBe(true);
    handle.destroy();
  });

  it('提交搜索：原站提交按钮可用时只走原站（写历史 + 新标签页），不再 navigate 当前页（ADR 0073）', async () => {
    document.body.innerHTML =
      '<div class="center-search-container"><form id="nav-searchform">' +
      '<input class="nav-search-input" /><div class="nav-search-btn"></div>' +
      '</form></div><div class="search-panel nav-search-panel"></div>';
    const origInput = document.querySelector<HTMLInputElement>('.nav-search-input')!;
    origInput.addEventListener('input', () => {
      const v = origInput.value.trim();
      document.querySelector('.search-panel')!.innerHTML =
        '<div class="suggestions"><div class="suggest-item"><em class="suggest_high_light">' +
        v +
        '</em></div></div>';
    });
    const origBtn = document.querySelector<HTMLElement>('.nav-search-btn')!;
    const onOrigSubmit = vi.fn();
    origBtn.addEventListener('click', onOrigSubmit);
    const { handle, navigate } = mountTopbar();
    const input = handle.root.querySelector<HTMLInputElement>('#pt-search-input')!;
    input.focus();
    input.value = '新搜索词';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await tick();
    const form = handle.root.querySelector<HTMLFormElement>('.pt-search')!;
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

    expect(origBtn).toBeTruthy();
    expect(onOrigSubmit).toHaveBeenCalledTimes(1);
    expect(origInput.value).toBe('新搜索词');
    // 旧实现无条件再 navigate 一次 → 当前页和新标签页都变成搜索结果页
    expect(navigate).not.toHaveBeenCalled();
    handle.destroy();
  });

  it('ADR 0073：旧联想词（wi）在输入 win 时立刻按当前 query 过滤，不保留不匹配的旧词', () => {
    const stale = {
      kind: 'suggestions' as const,
      items: [
        { text: 'WILY', highlight: 'wi' },
        { text: 'Windows', highlight: 'wi' },
        { text: 'winter', highlight: 'wi' },
        { text: 'wiki', highlight: 'wi' },
      ],
    };
    expect(visibleSuggestions(stale, 'win').map((i) => i.text)).toEqual(['Windows', 'winter']);
    // 空 query 不展示联想（等待 B站 切回历史 / 热搜默认面板）
    expect(visibleSuggestions(stale, '')).toEqual([]);
  });
});
