// @vitest-environment jsdom

/**
 * P6：hover 空占位直到超时 → 静态兜底 + warn once（`useHoverIntent` 降级路径）。
 *
 * 为什么单独一个文件：`HOVER_WAIT_MS` 已提到 4000ms，真等会让单测慢 4s；
 * 这里用 `vi.mock` 只把常量缩到 150ms（其余导出保持真实实现），其余行为一字不改。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../src/content/home-beautify/hover-proxy', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../../../../src/content/home-beautify/hover-proxy')>();
  return { ...actual, HOVER_WAIT_MS: 150 };
});

import { createTopbar } from '../../../../src/content/home-beautify/topbar';
import {
  FALLBACK_TOPBAR_DATA,
  type TopbarData,
} from '../../../../src/content/home-beautify/topbar-data';
import { resetHoverCache } from '../../../../src/content/home-beautify/hover-proxy';
import { waitFor } from './helpers/preact';

function makeData(): TopbarData {
  return {
    ...FALLBACK_TOPBAR_DATA,
    nav: { ...FALLBACK_TOPBAR_DATA.nav },
    entries: { ...FALLBACK_TOPBAR_DATA.entries },
    avatar: { ...FALLBACK_TOPBAR_DATA.avatar },
    channels: FALLBACK_TOPBAR_DATA.channels.map((item) => ({ ...item })),
    channelsMore: FALLBACK_TOPBAR_DATA.channelsMore.map((item) => ({ ...item })),
    quickLinks: FALLBACK_TOPBAR_DATA.quickLinks.map((item) => ({ ...item })),
    hot: {
      ...(FALLBACK_TOPBAR_DATA.hot ?? { text: '热门', href: '//www.bilibili.com/v/popular/all' }),
    },
  };
}

/** 动态 feed 条目（fixture 按 hover-extract.test 的真实类名） */
function dynamicItem(i: number): string {
  return (
    `<a href="//www.bilibili.com/video/BV1x${i}" data-mod="top_right_bar_window_dynamic">` +
    '<div class="header-dynamic-list-item">' +
    '<div class="header-dynamic-avatar"><img src="//i2.hdslb.com/bfs/face/a.jpg"></div>' +
    `<div class="user-name"><span>UP${i}</span></div>` +
    `<span class="title-text">动态 ${i}</span><span class="publish-time">2小时前</span>` +
    '</div></a>'
  );
}

afterEach(() => {
  document.getElementById('pluma-home-topbar-host')?.remove();
  document.body.innerHTML = '';
  resetHoverCache();
  vi.restoreAllMocks();
});

describe('P6：空占位直到超时 → fallback + warn once', () => {
  it('空占位 v-popover（无有效内容）→ 超时后静态兜底 linkList + warn 一次', async () => {
    const wrap = document.createElement('div');
    wrap.className = 'v-popover-wrap game-entry-popover-wrap';
    const vp = document.createElement('div');
    vp.className = 'v-popover';
    vp.innerHTML = '<span>加载中…</span>';
    wrap.appendChild(vp);
    document.body.appendChild(wrap);

    const warn = vi.fn();
    const handle = createTopbar({
      doc: document,
      tokensCss: '',
      muiTokensCss: '',
      kitCss: '',
      data: makeData(),
      navigate: vi.fn(),
      warn,
    });
    const trigger = handle.root.querySelector<HTMLElement>('[data-hover="game"]');
    const pop = handle.root.querySelector<HTMLElement>('.pt-hoverpop');
    if (!trigger || !pop) throw new Error('缺 hover 节点');

    trigger.dispatchEvent(new Event('pointerenter'));
    await waitFor(() => pop.hidden === false, 2000);

    expect(pop.dataset.kind).toBe('linkList');
    const links = Array.from(pop.querySelectorAll<HTMLAnchorElement>('.pt-hp-link'));
    expect(links.map((a) => a.textContent)).toEqual(['游戏中心']);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith('[pluma] 首页美化：game hover 浮层降级');
  });
});

describe('P6 修复轮 2：部分内容超时 → 渲染部分（不 warn、不缓存）→ 下次 hover 重新拉取', () => {
  it('动态只有 1 条（<阈值 2）→ 超时渲染部分 feedList；补第 2 条后再 hover → 刷新为 2 条', async () => {
    const wrap = document.createElement('div');
    wrap.className = 'v-popover-wrap dynamic-entry';
    const vp = document.createElement('div');
    vp.className = 'v-popover';
    vp.innerHTML = dynamicItem(1);
    wrap.appendChild(vp);
    document.body.appendChild(wrap);

    const warn = vi.fn();
    const handle = createTopbar({
      doc: document,
      tokensCss: '',
      muiTokensCss: '',
      kitCss: '',
      data: makeData(),
      navigate: vi.fn(),
      warn,
    });
    const trigger = handle.root.querySelector<HTMLElement>('[data-hover="dynamic"]');
    const pop = handle.root.querySelector<HTMLElement>('.pt-hoverpop');
    if (!trigger || !pop) throw new Error('缺 hover 节点');

    trigger.dispatchEvent(new Event('pointerenter'));
    await waitFor(() => pop.hidden === false, 2000);
    expect(pop.dataset.kind).toBe('feedList');
    expect(pop.querySelectorAll('.pt-hp-feed').length).toBe(1);
    expect(warn, '部分内容不 warn').not.toHaveBeenCalled();

    // 离开关闭（150ms）
    trigger.dispatchEvent(new Event('pointerleave'));
    await waitFor(() => pop.hidden === true, 1000);

    // 补第 2 条 → 再 hover：部分结果未缓存 → 重新触发 → 渲染 2 条
    vp.innerHTML = dynamicItem(1) + dynamicItem(2);
    trigger.dispatchEvent(new Event('pointerenter'));
    await waitFor(() => pop.querySelectorAll('.pt-hp-feed').length === 2, 2000);
    expect(pop.hidden).toBe(false);
    expect(warn).not.toHaveBeenCalled();
  });
});
