// @vitest-environment jsdom

/**
 * 入口 hover 浮层行为（`topbar/HoverPopover.tsx` + `useHoverIntent.ts` + `hover-renderers.tsx`）。
 *
 * 守什么（PLAN v3 §6 / BLITE-ARCH §5.4）：
 * - 250ms 才触发原站 hover（topbar.test 已守门）→ 就绪后打开 `.pt-hoverpop`，`[data-kind]` 宽度档；
 * - 离开 150ms 后关闭；**期间进入浮层取消关闭**；Esc 关闭；外部 pointerdown 关闭；
 * - 与 `.pt-popover` 互斥（hover 开 → 分区关；分区开 → hover 关）；
 * - proxy 失败 → 静态兜底 linkList + `warn('[pluma] 首页美化：<key> hover 浮层降级')`；
 * - extract 失败但 genericList 可用 → 用 genericList（不 warn）；
 * - 定位 clamp（nav 800 / trigger 600 / pop 300 → left 492；jsdom 全 0 → left 8）；
 * - destroy 清 timer（250ms 内销毁不报错、不留浮层）。
 *
 * 反向验证：
 * - 删 150ms 关闭延时（立即关）→「150ms 内仍开」必红；
 * - 删「进入浮层取消关闭」→「进入浮层后 220ms 仍开」必红；
 * - 删 Esc / 外点关闭 → 对应必红；
 * - 删互斥（打开分区前不 `hover.close()` / hover 开前不 `closePopover(false)`）→ 互斥必红；
 * - 删降级（triggerHover 失败不 fallback）→ 降级必红。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createTopbar } from '../../../../src/content/home-beautify/topbar';
import {
  FALLBACK_TOPBAR_DATA,
  type TopbarData,
} from '../../../../src/content/home-beautify/topbar-data';
import { resetHoverCache } from '../../../../src/content/home-beautify/hover-proxy';
import { sleep, tick, waitFor } from './helpers/preact';

const GAME_VPOP_HTML = [
  '<div class="game">',
  '<div class="game-left">',
  '<a href="https://game.bilibili.com/fgo/"><div class="game-left-banner-title">命运-冠位指定</div></a>',
  '</div>',
  '<div class="game-right-title">新游预告</div>',
  '<a href="https://www.biligame.com/detail/?id=1">明日方舟</a>',
  '</div>',
].join('');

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

const FAV_FOLDERS_HTML =
  '<div class="tab-item tab-item--active"><span class="tab-item__title">默认收藏夹</span><span class="tab-item__num">11265</span></div>';

const FAV_VIDEO_HTML =
  '<a href="//www.bilibili.com/video/BV18utM6jE2w/"><span class="duration">03:25</span><span class="title">视频一</span></a>';

/** 大会员 vpop（真实结构：状态/CTA 在 .panel-v2-bottom-right > .btn-wrap） */
const VIP_VPOP_HTML = [
  '<div class="vip-panel-popover"><div class="panel-v2"><div class="panel-v2-bottom">',
  '<a class="big-vip-title" href="//account.bilibili.com/big">大会员特权</a>',
  '<div class="privilege-list">',
  '<a class="privilege-item" href="//account.bilibili.com/big">热剧抢先看</a>',
  '<a class="privilege-item" href="//account.bilibili.com/big">4K超清画质</a>',
  '</div>',
  '<div class="panel-v2-bottom-right"><div class="btn-wrap">',
  '<div class="btn-desc"><div class="btn-desc-title">您的大会员已过期</div><div class="btn-desc-content">立即开通继续享受大会员特权</div></div>',
  '<div class="renew-btn">成为大会员</div><div class="btn-corner">限时特惠</div>',
  '</div></div></div></div></div>',
].join('');

function makeData(overrides: Partial<TopbarData> = {}): TopbarData {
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
    ...overrides,
  };
}

function mount(warn?: (message: string) => void) {
  const handle = createTopbar({
    doc: document,
    tokensCss: '',
    muiTokensCss: '',
    kitCss: '',
    data: makeData(),
    navigate: vi.fn(),
    warn,
  });
  return { handle };
}

/** 惰性 wrapper：初始无 `.v-popover`，mouseenter 时才插入（照 B站 行为） */
function makeLazyWrapper(className: string, vpopHtml: string): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = `v-popover-wrap ${className}`;
  wrap.addEventListener('mouseenter', () => {
    if (wrap.querySelector('.v-popover')) return;
    const vp = document.createElement('div');
    vp.className = 'v-popover';
    vp.innerHTML = vpopHtml;
    wrap.appendChild(vp);
  });
  document.body.appendChild(wrap);
  return wrap;
}

function rect(x: number, y: number, width: number, height: number): DOMRect {
  return {
    x,
    y,
    width,
    height,
    top: y,
    left: x,
    right: x + width,
    bottom: y + height,
    toJSON: () => ({}),
  } as DOMRect;
}

afterEach(() => {
  document.getElementById('pluma-home-topbar-host')?.remove();
  document.body.innerHTML = '';
  resetHoverCache();
  vi.restoreAllMocks();
});

describe('hover 浮层：开 / 关 / 进浮层取消关闭', () => {
  it('离开 150ms 后关闭；期间进入浮层取消关闭；再离开浮层 → 关闭', async () => {
    makeLazyWrapper('game-entry-popover-wrap', GAME_VPOP_HTML);
    const { handle } = mount();
    const trigger = handle.root.querySelector<HTMLElement>('[data-hover="game"]');
    const pop = handle.root.querySelector<HTMLElement>('.pt-hoverpop');
    if (!trigger || !pop) throw new Error('缺 hover 节点');

    trigger.dispatchEvent(new Event('pointerenter'));
    await waitFor(() => pop.hidden === false);

    trigger.dispatchEvent(new Event('pointerleave'));
    await sleep(60);
    expect(pop.hidden, '150ms 内不应立即关闭').toBe(false);
    pop.dispatchEvent(new Event('pointerenter'));
    await sleep(220);
    expect(pop.hidden, '进入浮层后应取消关闭').toBe(false);

    pop.dispatchEvent(new Event('pointerleave'));
    await sleep(60);
    expect(pop.hidden, '离开浮层后 150ms 内仍开').toBe(false);
    await waitFor(() => pop.hidden === true);
  });

  it('Esc 关闭 hover 浮层', async () => {
    makeLazyWrapper('game-entry-popover-wrap', GAME_VPOP_HTML);
    const { handle } = mount();
    const trigger = handle.root.querySelector<HTMLElement>('[data-hover="game"]');
    const pop = handle.root.querySelector<HTMLElement>('.pt-hoverpop');
    if (!trigger || !pop) throw new Error('缺 hover 节点');

    trigger.dispatchEvent(new Event('pointerenter'));
    await waitFor(() => pop.hidden === false);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await tick();
    expect(pop.hidden).toBe(true);
  });

  it('外部 pointerdown 关闭 hover 浮层；浮层内部 pointerdown 不关闭', async () => {
    makeLazyWrapper('game-entry-popover-wrap', GAME_VPOP_HTML);
    const { handle } = mount();
    const trigger = handle.root.querySelector<HTMLElement>('[data-hover="game"]');
    const pop = handle.root.querySelector<HTMLElement>('.pt-hoverpop');
    if (!trigger || !pop) throw new Error('缺 hover 节点');

    trigger.dispatchEvent(new Event('pointerenter'));
    await waitFor(() => pop.hidden === false);

    pop
      .querySelector('.pt-hp-banner')
      ?.dispatchEvent(new Event('pointerdown', { bubbles: true, composed: true }));
    await tick();
    expect(pop.hidden, '浮层内部点击不关闭').toBe(false);

    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true, composed: true }));
    await tick();
    expect(pop.hidden).toBe(true);
  });
});

describe('互斥：hover 浮层 ↔ .pt-popover', () => {
  it('打开分区浮层 → hover 浮层关；hover 打开 → 分区浮层关', async () => {
    makeLazyWrapper('game-entry-popover-wrap', GAME_VPOP_HTML);
    const { handle } = mount();
    const root = handle.root;
    const catTrigger = root.querySelector<HTMLButtonElement>('#pt-cat-trigger');
    const panel = root.querySelector<HTMLElement>('#pt-cat-panel');
    const hoverTrigger = root.querySelector<HTMLElement>('[data-hover="game"]');
    const pop = root.querySelector<HTMLElement>('.pt-hoverpop');
    if (!catTrigger || !panel || !hoverTrigger || !pop) throw new Error('缺节点');

    // hover 开 → 分区关
    catTrigger.click();
    await tick();
    expect(panel.hidden).toBe(false);

    hoverTrigger.dispatchEvent(new Event('pointerenter'));
    await waitFor(() => pop.hidden === false);
    expect(panel.hidden, 'hover 打开前应关闭分区浮层').toBe(true);
    expect(catTrigger.getAttribute('aria-expanded')).toBe('false');

    // 分区开 → hover 关
    catTrigger.click();
    await tick();
    expect(panel.hidden).toBe(false);
    expect(pop.hidden, '打开分区浮层应关闭 hover 浮层').toBe(true);
  });
});

describe('降级：proxy 失败 / extract 失败', () => {
  it('无 wrapper（proxy 失败）→ 静态兜底 linkList + warn 一次（含 key 与降级文案）', async () => {
    const warn = vi.fn();
    const { handle } = mount(warn);
    const trigger = handle.root.querySelector<HTMLElement>('[data-hover="msg"]');
    const pop = handle.root.querySelector<HTMLElement>('.pt-hoverpop');
    if (!trigger || !pop) throw new Error('缺节点');

    trigger.dispatchEvent(new Event('pointerenter'));
    await waitFor(() => pop.hidden === false);

    expect(pop.dataset.kind).toBe('linkList');
    const links = Array.from(pop.querySelectorAll<HTMLAnchorElement>('.pt-hp-link'));
    expect(links.map((a) => a.textContent)).toEqual([
      '回复我的',
      '@我的',
      '收到的赞',
      '系统消息',
      '我的消息',
    ]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith('[pluma] 首页美化：msg hover 浮层降级');
  });

  it('空占位 v-popover 后填充（300ms）→ 用真实 model 且不 warn（P6 非空判据）', async () => {
    const wrap = document.createElement('div');
    wrap.className = 'v-popover-wrap game-entry-popover-wrap';
    const vp = document.createElement('div');
    vp.className = 'v-popover';
    vp.innerHTML = '<span>加载中…</span>';
    wrap.appendChild(vp);
    wrap.addEventListener('mouseenter', () => {
      setTimeout(() => {
        vp.innerHTML = GAME_VPOP_HTML;
      }, 300);
    });
    document.body.appendChild(wrap);

    const warn = vi.fn();
    const { handle } = mount(warn);
    const trigger = handle.root.querySelector<HTMLElement>('[data-hover="game"]');
    const pop = handle.root.querySelector<HTMLElement>('.pt-hoverpop');
    if (!trigger || !pop) throw new Error('缺 hover 节点');

    trigger.dispatchEvent(new Event('pointerenter'));
    await waitFor(() => pop.hidden === false);
    expect(pop.dataset.kind).toBe('bannerList');
    expect(pop.textContent).toContain('命运-冠位指定');
    expect(warn).not.toHaveBeenCalled();
  });

  it('动态：首帧 1 条（未达阈值 ≥2）→ 300ms 后补全 → 渲染完整 feedList 且不 warn（P6 修复轮 2）', async () => {
    const wrap = document.createElement('div');
    wrap.className = 'v-popover-wrap dynamic-entry';
    const vp = document.createElement('div');
    vp.className = 'v-popover';
    vp.innerHTML = dynamicItem(1);
    wrap.appendChild(vp);
    wrap.addEventListener('mouseenter', () => {
      setTimeout(() => {
        vp.innerHTML = dynamicItem(1) + dynamicItem(2) + dynamicItem(3);
      }, 300);
    });
    document.body.appendChild(wrap);

    const warn = vi.fn();
    const { handle } = mount(warn);
    const trigger = handle.root.querySelector<HTMLElement>('[data-hover="dynamic"]');
    const pop = handle.root.querySelector<HTMLElement>('.pt-hoverpop');
    if (!trigger || !pop) throw new Error('缺 hover 节点');

    trigger.dispatchEvent(new Event('pointerenter'));
    await waitFor(() => pop.hidden === false);
    expect(pop.dataset.kind).toBe('feedList');
    expect(pop.querySelectorAll('.pt-hp-feed').length).toBe(3);
    expect(warn).not.toHaveBeenCalled();
  });

  it('收藏：首帧只有文件夹（0 视频）→ 300ms 后补视频 → 渲染完整 favPanel 且不 warn（P6 修复轮 2）', async () => {
    const wrap = document.createElement('div');
    wrap.className = 'v-popover-wrap favorite-entry';
    const vp = document.createElement('div');
    vp.className = 'v-popover';
    vp.innerHTML = FAV_FOLDERS_HTML;
    wrap.appendChild(vp);
    wrap.addEventListener('mouseenter', () => {
      setTimeout(() => {
        vp.innerHTML = FAV_FOLDERS_HTML + FAV_VIDEO_HTML;
      }, 300);
    });
    document.body.appendChild(wrap);

    const warn = vi.fn();
    const { handle } = mount(warn);
    const trigger = handle.root.querySelector<HTMLElement>('[data-hover="fav"]');
    const pop = handle.root.querySelector<HTMLElement>('.pt-hoverpop');
    if (!trigger || !pop) throw new Error('缺 hover 节点');

    trigger.dispatchEvent(new Event('pointerenter'));
    await waitFor(() => pop.hidden === false);
    expect(pop.dataset.kind).toBe('favPanel');
    expect(pop.querySelectorAll('.pt-hp-fav').length).toBe(1);
    expect(pop.querySelector('.pt-hp-folder')?.textContent).toContain('默认收藏夹');
    // v3.1 重设计：左收藏夹栏 + 右视频列（缩略图/时长/标题/作者）+ 底部全部收藏夹
    expect(pop.querySelector('.pt-hp-favfolders .pt-hp-folder__name')?.textContent).toBe(
      '默认收藏夹',
    );
    expect(pop.querySelector('.pt-hp-favvideos .pt-hp-fav__thumb')).not.toBeNull();
    expect(pop.querySelector('.pt-hp-favvideos .pt-hp-fav__title')?.textContent).toBe('视频一');
    expect(warn).not.toHaveBeenCalled();
  });

  it('extract 失败但 genericList 可用 → 用 genericList（不 warn）', async () => {
    // manga wrapper 的 .v-popover 只有通用链接（没有 .manga-left-item / .manga-right-list-item）
    const left = document.createElement('div');
    left.className = 'left-entry';
    const wrap = document.createElement('div');
    wrap.className = 'v-popover-wrap';
    const anchor = document.createElement('a');
    anchor.href = '//manga.bilibili.com/detail/mc1';
    anchor.textContent = '漫画';
    const vp = document.createElement('div');
    vp.className = 'v-popover';
    vp.innerHTML =
      '<a href="//example.com/1">通用链接一</a><a href="//example.com/2">通用链接二</a>';
    wrap.appendChild(anchor);
    wrap.appendChild(vp);
    left.appendChild(wrap);
    document.body.appendChild(left);

    const warn = vi.fn();
    const { handle } = mount(warn);
    const trigger = handle.root.querySelector<HTMLElement>('[data-hover="manga"]');
    const pop = handle.root.querySelector<HTMLElement>('.pt-hoverpop');
    if (!trigger || !pop) throw new Error('缺节点');

    trigger.dispatchEvent(new Event('pointerenter'));
    await waitFor(() => pop.hidden === false);

    expect(pop.dataset.kind).toBe('linkList');
    const links = Array.from(pop.querySelectorAll<HTMLAnchorElement>('.pt-hp-link'));
    expect(links.map((a) => a.textContent)).toEqual(['通用链接一', '通用链接二']);
    expect(links[0]?.getAttribute('href')).toBe('//example.com/1');
    expect(links[0]?.getAttribute('target')).toBe('_blank');
    expect(links[0]?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('P1 残余：大会员浮层渲染状态文案 + CTA 动作链接', () => {
  it('vipPanel：.pt-hp-status = 过期/开通文案；.pt-hp-action = 成为大会员 限时特惠 → 大会员中心', async () => {
    const main = document.createElement('div');
    main.className = 'right-entry__main';
    const vip = document.createElement('div');
    vip.className = 'vip-entry';
    const vipWrap = document.createElement('div');
    vipWrap.className = 'v-popover-wrap';
    vipWrap.innerHTML =
      '<a class="right-entry__item-trigger" href="//account.bilibili.com/big">大会员</a>';
    vipWrap.addEventListener('mouseenter', () => {
      if (vipWrap.querySelector('.v-popover')) return;
      const vp = document.createElement('div');
      vp.className = 'v-popover';
      vp.innerHTML = VIP_VPOP_HTML;
      vipWrap.appendChild(vp);
    });
    vip.appendChild(vipWrap);
    main.appendChild(vip);
    document.body.appendChild(main);

    const warn = vi.fn();
    const { handle } = mount(warn);
    const trigger = handle.root.querySelector<HTMLElement>('[data-hover="vip"]');
    const pop = handle.root.querySelector<HTMLElement>('.pt-hoverpop');
    if (!trigger || !pop) throw new Error('缺 hover 节点');

    trigger.dispatchEvent(new Event('pointerenter'));
    await waitFor(() => pop.hidden === false);

    expect(pop.dataset.kind).toBe('vipPanel');
    expect(pop.querySelector('.pt-hp-status')?.textContent).toBe(
      '您的大会员已过期 · 立即开通继续享受大会员特权',
    );
    const actions = Array.from(pop.querySelectorAll<HTMLAnchorElement>('.pt-hp-action'));
    expect(actions.map((a) => a.textContent)).toEqual(['成为大会员 限时特惠']);
    expect(actions[0]?.getAttribute('href')).toBe('//account.bilibili.com/big');
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('定位 clamp 与 destroy 清理', () => {
  it('left = clamp(trigger 中心对齐, [8, navW − popW − 8])：800 / 600 / 300 → 492；全 0 → 8', async () => {
    makeLazyWrapper('game-entry-popover-wrap', GAME_VPOP_HTML);
    const { handle } = mount();
    const root = handle.root;
    const nav = root.querySelector<HTMLElement>('.pt-nav');
    const trigger = root.querySelector<HTMLElement>('[data-hover="game"]');
    const pop = root.querySelector<HTMLElement>('.pt-hoverpop');
    if (!nav || !trigger || !pop) throw new Error('缺节点');

    // 1) jsdom 全 0 → left 8
    trigger.dispatchEvent(new Event('pointerenter'));
    await waitFor(() => pop.hidden === false);
    expect(pop.style.left).toBe('8px');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await tick();

    // 2) 右缘触发 → desired = 780 − 128 = 652 > 上限 → clamp 到 navW − popW − 8 = 800 − 300 − 8 = 492
    nav.getBoundingClientRect = () => rect(0, 0, 800, 52);
    trigger.getBoundingClientRect = () => rect(780, 10, 44, 44);
    pop.getBoundingClientRect = () => rect(0, 0, 300, 200);
    trigger.dispatchEvent(new Event('pointerenter'));
    await waitFor(() => pop.hidden === false);
    expect(pop.style.left).toBe('492px');
  });

  it('destroy：250ms 计时器期间销毁不报错、无残留浮层', async () => {
    makeLazyWrapper('game-entry-popover-wrap', GAME_VPOP_HTML);
    const { handle } = mount();
    const trigger = handle.root.querySelector<HTMLElement>('[data-hover="game"]');
    if (!trigger) throw new Error('缺节点');

    trigger.dispatchEvent(new Event('pointerenter'));
    handle.destroy();
    await sleep(320);
    expect(document.getElementById('pluma-home-topbar-host')).toBeNull();
    expect(handle.root.querySelector('.pt-hoverpop')).toBeNull();
    expect(() => {
      document.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    }).not.toThrow();
  });
});

describe('v3.1：hover 浮层内原站动作（历史 tab 切换）', () => {
  it('点浮层里的「直播」tab → 代理点击隐藏 vpop → 重新提取并刷新浮层（active 切换 + 新条目），浮层保持打开', async () => {
    const HISTORY_HTML = [
      '<div class="history-panel-popover"><div class="header-tabs-panel">',
      '<div class="header-tabs-panel__item header-tabs-panel__item--active">视频</div>',
      '<div class="header-tabs-panel__item">直播</div>',
      '</div><div class="header-tabs-panel__content"><div>',
      '<a class="header-history-card" href="//www.bilibili.com/video/BV1a/">',
      '<div class="header-history-card__info"><div class="header-history-card__info--title">视频条目</div></div></a>',
      '</div></div></div>',
    ].join('');
    const wrap = makeLazyWrapper('history-entry', HISTORY_HTML);
    wrap.addEventListener('click', (ev) => {
      const target = ev.target as HTMLElement | null;
      const tab = target?.closest<HTMLElement>('.header-tabs-panel__item');
      if (!tab || !tab.textContent?.includes('直播')) return;
      const tabs = wrap.querySelectorAll<HTMLElement>('.header-tabs-panel__item');
      tabs[0]?.classList.remove('header-tabs-panel__item--active');
      tabs[1]?.classList.add('header-tabs-panel__item--active');
      const content = wrap.querySelector('.header-tabs-panel__content');
      if (content) {
        content.innerHTML =
          '<a class="header-history-card" href="//www.bilibili.com/video/BV1b/"><div class="header-history-card__info"><div class="header-history-card__info--title">直播条目</div></div></a>';
      }
    });

    const { handle } = mount();
    const trigger = handle.root.querySelector<HTMLElement>('[data-hover="history"]');
    if (!trigger) throw new Error('缺节点');
    trigger.dispatchEvent(new Event('pointerenter'));

    const pop = handle.root.querySelector<HTMLElement>('.pt-hoverpop');
    if (!pop) throw new Error('缺浮层');
    await waitFor(() => pop.hidden === false && pop.querySelectorAll('.pt-hp-tab').length === 2);
    expect(pop.textContent).toContain('视频条目');

    const tabs = pop.querySelectorAll<HTMLButtonElement>('.pt-hp-tab');
    tabs[1]?.click();
    await waitFor(() => pop.textContent?.includes('直播条目') === true);
    expect(pop.hidden).toBe(false);
    const after = pop.querySelectorAll<HTMLButtonElement>('.pt-hp-tab');
    expect(after[1]?.className).toContain('pt-hp-tab--active');
    expect(after[0]?.className).not.toContain('pt-hp-tab--active');
  });
});
