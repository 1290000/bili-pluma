// @vitest-environment jsdom

/**
 * Shadow 顶栏单测（B-lite T02：Preact 版 `createTopbar` / `TOPBAR_CSS`）。
 *
 * 与旧纯 DOM 版同一份 DOM 契约：宿主 8 个 inline style、closed shadow、`.pt-shell > .pt-nav`、
 * logo（TV SVG 22 + `bilibili`）、7 导航 + 更多、搜索（40 高 / 14px / 260–420 / 图标 18）、
 * 5 入口 + 账号更多 + 创作中心（kit Button tonal）+ 投稿 + 头像、三分区弹层（两组 / 热门首位 / 更多 18）、
 * 账号更多 4 项、更多按档位溢出、Esc / 外点 / 搜索 submit / 清除 / tiny toggle / setState / setData / destroy。
 *
 * T02 新增：10 入口 `data-hover`（其余无）、hover 浮层（250ms 开）冒烟、destroy 后 shadow 无 `.pt-*` 残留；
 * `TOPBAR_CSS` 全部 `--mui-*`（无 `--pluma-*`）、`.pt-hoverpop` 玻璃 + `[data-kind]` 宽度、`!important` 仍 4 行。
 *
 * ⚠️ Preact 的状态更新是异步的（microtask）→ 点击后 `await tick()` 再断言；focus 断言用 `root.activeElement`。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createTopbar } from '../../../../src/content/home-beautify/topbar';
import {
  PANEL_CLOSED_EVENT,
  PANEL_OPEN_ATTR,
  PANEL_READY_ATTR,
  PANEL_TOGGLE_EVENT,
  PANEL_UPDATE_ATTR,
} from '../../../../src/shared/constants/panel-bridge';
import { TOPBAR_CSS } from '../../../../src/content/home-beautify/topbar-css';
import {
  FALLBACK_TOPBAR_DATA,
  type TopbarData,
} from '../../../../src/content/home-beautify/topbar-data';
import { sleep, tick, waitFor } from './helpers/preact';

/** 最小 pluma tokens（`--pluma-*`）：T04 起 shadow 不再注入，仅验证入参兼容（不报错、不落 style） */
const TOKENS_CSS = [
  ':host,',
  ':root {',
  '  color-scheme: light dark;',
  '  --pluma-accent: #206ebb;',
  '  --pluma-text: #1f2226;',
  '}',
  '',
  '@media (prefers-color-scheme: dark) {',
  '  :host,',
  '  :root {',
  '    --pluma-accent: #85b7eb;',
  '  }',
  '}',
  '',
].join('\n');

/** 最小 kit tokens（`--mui-*`）：`:root` 形态与 `--pluma-*` 不同 → 走 `scopeKitTokensForShadow` */
const MUI_TOKENS_CSS = [
  ':root,',
  "[data-theme='light'] {",
  '  --mui-color-primary: #3482ff;',
  '}',
  '',
  ":root[data-theme='dark'],",
  "[data-theme='dark'] {",
  '  --mui-color-primary: #277af7;',
  '}',
  '',
  ":root[data-motion='off'] {",
  '  --mui-dur-fast: 0ms;',
  '}',
  '',
].join('\n');

function makeData(overrides: Partial<TopbarData> = {}): TopbarData {
  return {
    nav: {
      home: '//www.bilibili.com',
      live: '//live.bilibili.com',
      game: '//game.bilibili.com/platform',
      mall: '//show.bilibili.com/platform/home.html?msource=pc_web',
      comic: '//manga.bilibili.com?from=bill_top_mnav',
      esports: '//www.bilibili.com/match/home/',
    },
    entries: {
      vip: '//account.bilibili.com/big',
      msg: '//message.bilibili.com',
      dynamic: '//t.bilibili.com/',
      fav: '//space.bilibili.com/411257962/favlist', // secrets-ok: public page snapshot fixture, not a credential
      history: '//www.bilibili.com/history',
      create: '//member.bilibili.com/platform/home',
      submit: '//member.bilibili.com/platform/upload/video/frame',
    },
    avatar: { href: '//space.bilibili.com/411257962', src: '//i0.hdslb.com/bfs/face.jpg' }, // secrets-ok: public page snapshot fixture, not a credential
    searchPlaceholder: '利维坦mY',
    channels: FALLBACK_TOPBAR_DATA.channels.map((item) => ({ ...item })),
    channelsMore: FALLBACK_TOPBAR_DATA.channelsMore.map((item) => ({ ...item })),
    quickLinks: FALLBACK_TOPBAR_DATA.quickLinks.map((item) => ({ ...item })),
    hot: { text: '热门', href: '//www.bilibili.com/v/popular/all' },
    msgUnread: true,
    dynamicUnread: false,
    ...overrides,
  };
}

function mount(overrides: Partial<TopbarData> = {}, warn?: (message: string) => void) {
  const navigate = vi.fn();
  const handle = createTopbar({
    doc: document,
    tokensCss: TOKENS_CSS,
    muiTokensCss: MUI_TOKENS_CSS,
    kitCss: '.mx-btn { color: var(--mui-color-primary); }',
    data: makeData(overrides),
    navigate,
    warn,
  });
  return { handle, navigate };
}

/**
 * 原 header 的 hover 夹具：模拟 B站 行为 —— 初始**没有** `.v-popover`，
 * 收到 `mouseenter` 才把 `.v-popover` 插进来（B站 自己的 hover handler 就是这么做的）。
 * 只造 game 一个 wrapper；其余入口走静态兜底。
 */
function setupHoverFixture(): void {
  const header = document.createElement('div');
  header.className = 'bili-header';
  const wrap = document.createElement('div');
  wrap.className = 'v-popover-wrap game-entry-popover-wrap';
  wrap.addEventListener('mouseenter', () => {
    if (wrap.querySelector('.v-popover')) return;
    const vp = document.createElement('div');
    vp.className = 'v-popover';
    vp.innerHTML = [
      '<div class="game">',
      '<div class="game-left">',
      '<a href="https://game.bilibili.com/fgo/"><div class="game-left-banner-title">命运-冠位指定</div></a>',
      '</div>',
      '<div class="game-right-title">新游预告</div>',
      '<a href="https://www.biligame.com/detail/?id=1">明日方舟</a>',
      '</div>',
    ].join('');
    wrap.appendChild(vp);
  });
  header.appendChild(wrap);
  document.body.appendChild(header);
}

afterEach(() => {
  document.getElementById('pluma-home-topbar-host')?.remove();
  document.body.innerHTML = '';
  for (const attr of [PANEL_READY_ATTR, PANEL_OPEN_ATTR, PANEL_UPDATE_ATTR]) {
    document.documentElement.removeAttribute(attr);
  }
  vi.restoreAllMocks();
});

describe('宿主与样式', () => {
  it('宿主挂 documentElement：fixed / inset 0 / pointer-events none / z-index 2147483646 / closed shadow', () => {
    const { handle } = mount();
    const host = document.getElementById('pluma-home-topbar-host');
    expect(host).toBe(handle.host);
    expect(host?.parentElement).toBe(document.documentElement);
    expect(host?.style.position).toBe('fixed');
    expect(host?.style.pointerEvents).toBe('none');
    expect(host?.style.zIndex).toBe('2147483646');
    const styleAttr = host?.getAttribute('style') ?? '';
    expect(styleAttr).toContain('inset: 0');
    expect(host?.shadowRoot, 'closed shadow').toBeNull();
    expect(handle.root).toBeTruthy();
  });

  it('shadow style = kit tokens（:host([data-theme=dark]) / motion）+ kitCss + TOPBAR_CSS，不含 --pluma-*', () => {
    const { handle } = mount();
    const styleText = handle.root.querySelector('style')?.textContent ?? '';
    // T04：shadow 内不再注入 pluma tokens（scopeTokensCssForShadow）
    expect(styleText).not.toContain('--pluma-accent');
    expect(styleText).not.toContain('color-scheme');
    // kit tokens（scopeKitTokensForShadow）
    expect(styleText).toContain(":host, [data-theme='light'] {");
    expect(styleText).toContain(":host([data-theme='dark']), [data-theme='dark'] {");
    expect(styleText).toContain(":host([data-motion='off']) {");
    expect(styleText).toContain('--mui-color-primary: #3482ff;');
    expect(styleText).not.toContain(':root');
    // kitCss + TOPBAR_CSS
    expect(styleText).toContain('.mx-btn { color: var(--mui-color-primary); }');
    expect(styleText).toContain('.pt-nav');
    expect(styleText).toContain('container-type: inline-size');
  });

  it('host.dataset.theme 随 prefers-color-scheme 写（默认 light；dark 时写 dark）', () => {
    const { handle } = mount();
    expect(handle.host.dataset.theme).toBe('light');
    handle.destroy();

    const original = window.matchMedia;
    window.matchMedia = ((query: string) =>
      ({
        matches: query.includes('dark'),
        media: query,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }) as unknown as MediaQueryList) as typeof window.matchMedia;
    try {
      const dark = mount();
      expect(dark.handle.host.dataset.theme).toBe('dark');
    } finally {
      window.matchMedia = original;
    }
  });
});

describe('DOM：logo / 导航 / 搜索 / 入口 / 头像 / 弹层', () => {
  it('渲染 6 个导航链接（href 来自 data）+ 分区触发 + 更多；logo 为 TV SVG 22 + bilibili', () => {
    const data = makeData();
    const { handle } = mount();
    const root = handle.root;
    expect(root.querySelector('.pt-shell > .pt-nav')).not.toBeNull();

    const logo = root.querySelector<HTMLAnchorElement>('.pt-logo');
    expect(logo?.getAttribute('href')).toBe('//www.bilibili.com');
    expect(logo?.getAttribute('aria-label')).toBe('bilibili 首页');
    expect(logo?.querySelector('.pt-logo__name')?.textContent).toBe('bilibili');
    const logoSvg = logo?.querySelector('svg');
    expect(logoSvg?.getAttribute('width')).toBe('22');
    expect(logoSvg?.getAttribute('height')).toBe('22');
    expect(logoSvg?.getAttribute('viewBox')).toBe('0 0 24 24');
    const rect = logoSvg?.querySelector('rect');
    expect(rect?.getAttribute('x')).toBe('3');
    expect(rect?.getAttribute('y')).toBe('6.5');
    expect(rect?.getAttribute('width')).toBe('18');
    expect(rect?.getAttribute('height')).toBe('12.5');
    expect(rect?.getAttribute('rx')).toBe('3');
    expect(logoSvg?.querySelectorAll('path').length).toBe(2);
    expect(logo?.textContent).not.toContain('哔哩哔哩');

    const links = Array.from(
      root.querySelectorAll<HTMLAnchorElement>('.pt-links a.pt-link[data-nav]'),
    );
    expect(links.map((a) => a.dataset.nav)).toEqual(['home', 'game', 'mall', 'comic', 'esports']);
    expect(links.map((a) => a.textContent)).toEqual(['首页', '游戏中心', '会员购', '漫画', '赛事']);
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      data.nav.home,
      data.nav.game,
      data.nav.mall,
      data.nav.comic,
      data.nav.esports,
    ]);
    // ADR 0061：「直播」从顶栏导航移除，只保留在分区弹窗的快捷入口里
    expect(root.querySelector('.pt-link[data-nav="live"]')).toBeNull();
    const catQuick = Array.from(
      root.querySelectorAll<HTMLAnchorElement>(
        '#pt-cat-panel .pt-cat__group:last-child .pt-cat__item',
      ),
    );
    expect(catQuick.some((a) => a.textContent === '直播')).toBe(true);

    const cat = root.querySelector<HTMLButtonElement>('#pt-cat-trigger');
    expect(cat?.textContent).toContain('分区');
    expect(cat?.dataset.nav).toBe('category');
    expect(cat?.dataset.popover).toBe('category');
    expect(cat?.getAttribute('aria-haspopup')).toBe('dialog');
    expect(cat?.getAttribute('aria-expanded')).toBe('false');
    expect(cat?.getAttribute('aria-controls')).toBe('pt-cat-panel');

    const more = root.querySelector<HTMLButtonElement>('.pt-more');
    expect(more?.dataset.popover).toBe('navMore');
    expect(more?.getAttribute('aria-haspopup')).toBe('dialog');
    expect(more?.getAttribute('aria-expanded')).toBe('false');
    expect(more?.getAttribute('aria-controls')).toBe('pt-more-panel');
  });

  it('10 个入口带 data-hover；会员购 / 直播 / 创作中心不带', () => {
    const { handle } = mount();
    const root = handle.root;
    const hoverKeys = Array.from(root.querySelectorAll<HTMLElement>('[data-hover]')).map(
      (el) => el.dataset.hover,
    );
    expect(hoverKeys).toEqual([
      'game',
      'manga',
      'match',
      'vip',
      'msg',
      'dynamic',
      'fav',
      'history',
      'upload',
      'avatar',
    ]);
    expect(root.querySelector('[data-nav="mall"]')?.hasAttribute('data-hover')).toBe(false);
    expect(root.querySelector('[data-nav="live"]')).toBeNull();
    expect(root.querySelector('[data-nav="home"]')?.hasAttribute('data-hover')).toBe(false);
    expect(root.querySelector('.pt-create')?.hasAttribute('data-hover')).toBe(false);
    expect(root.querySelector('[data-hover="game"]')?.getAttribute('data-nav')).toBe('game');
    expect(root.querySelector('[data-hover="manga"]')?.getAttribute('data-nav')).toBe('comic');
    expect(root.querySelector('[data-hover="match"]')?.getAttribute('data-nav')).toBe('esports');
  });

  it('搜索框 placeholder 来自 data；空值时无清除按钮；提交按钮齐全；图标 18', () => {
    const { handle } = mount();
    const root = handle.root;
    const form = root.querySelector<HTMLFormElement>('.pt-search');
    expect(form?.getAttribute('role')).toBe('search');
    const input = root.querySelector<HTMLInputElement>('.pt-search__input');
    expect(input?.type).toBe('text');
    expect(input?.placeholder).toBe('利维坦mY');
    expect(input?.getAttribute('aria-label')).toBe('搜索');
    expect(root.querySelector('.pt-search__clear')).toBeNull();
    expect(root.querySelector('.pt-search__submit')?.getAttribute('type')).toBe('submit');
    expect(root.querySelector('.pt-search-toggle')?.getAttribute('aria-expanded')).toBe('false');
    const leadingIcon = form?.querySelector('svg');
    expect(leadingIcon?.getAttribute('width')).toBe('18');
    expect(leadingIcon?.getAttribute('height')).toBe('18');
  });

  it('5 入口 + 账号更多 + 创作中心（kit Button tonal）+ 投稿 + 头像（href / 未读点）', () => {
    const data = makeData();
    const { handle } = mount();
    const root = handle.root;

    const entries = Array.from(root.querySelectorAll<HTMLAnchorElement>('.pt-entry[data-entry]'));
    expect(entries.map((e) => e.dataset.entry)).toEqual([
      'vip',
      'msg',
      'dynamic',
      'fav',
      'history',
    ]);
    expect(entries.map((e) => e.getAttribute('href'))).toEqual([
      data.entries.vip,
      data.entries.msg,
      data.entries.dynamic,
      data.entries.fav,
      data.entries.history,
    ]);
    expect(entries.map((e) => e.querySelector('.pt-entry__label')?.textContent)).toEqual([
      '大会员',
      '消息',
      '动态',
      '收藏',
      '历史',
    ]);
    expect(entries[1]?.querySelector('.pt-dot')?.getAttribute('aria-label')).toBe('未读');
    expect(entries[1]?.querySelector('.pt-dot')?.className).toBe('pt-dot');
    expect(entries[2]?.querySelector('.pt-dot')).toBeNull();

    const accountMore = root.querySelector<HTMLButtonElement>('.pt-account-more');
    expect(accountMore?.dataset.popover).toBe('accountMore');
    expect(accountMore?.getAttribute('aria-haspopup')).toBe('dialog');
    expect(accountMore?.getAttribute('aria-expanded')).toBe('false');
    expect(accountMore?.getAttribute('aria-controls')).toBe('pt-account-panel');

    const create = root.querySelector<HTMLAnchorElement>('.pt-create');
    expect(create?.tagName.toLowerCase()).toBe('a');
    expect(create?.getAttribute('href')).toBe(data.entries.create);
    expect(create?.className).toContain('mx-btn');
    expect(create?.className).toContain('mx-btn--tonal');
    expect(create?.querySelector('.pt-create__label')?.textContent).toBe('创作中心');
    expect(create?.querySelector('svg.mx-icon')).not.toBeNull();

    const submit = root.querySelector<HTMLAnchorElement>('.pt-submit');
    expect(submit?.getAttribute('href')).toBe(data.entries.submit);
    expect(submit?.querySelector('.pt-submit__label')?.textContent).toBe('投稿');

    const avatar = root.querySelector<HTMLAnchorElement>('.pt-avatar');
    expect(avatar?.getAttribute('href')).toBe(data.avatar.href);
    expect(avatar?.getAttribute('aria-label')).toBe('个人空间');
    expect(avatar?.querySelector('img')?.getAttribute('src')).toBe(data.avatar.src);

    const panels = Array.from(root.querySelectorAll<HTMLElement>('.pt-popover'));
    expect(panels.map((p) => p.id)).toEqual(['pt-cat-panel', 'pt-more-panel', 'pt-account-panel']);
    expect(panels.every((p) => p.hidden)).toBe(true);
    expect(panels.every((p) => p.getAttribute('role') === 'dialog')).toBe(true);
    expect(panels.every((p) => p.getAttribute('aria-modal') === 'false')).toBe(true);
    const hoverpop = root.querySelector<HTMLElement>('.pt-hoverpop');
    expect(hoverpop?.hidden).toBe(true);
    expect(hoverpop?.getAttribute('role')).toBe('dialog');
  });
});

describe('分区弹层：两组（分区 / 快捷入口）+ 更多频道展开 / 收起 + 焦点', () => {
  it('点分区触发 → aria-expanded=true、弹层可见、两组标题 / 条目 / href / 焦点进弹层', async () => {
    const { handle } = mount();
    const root = handle.root;
    const trigger = root.querySelector<HTMLButtonElement>('#pt-cat-trigger');
    const panel = root.querySelector<HTMLElement>('#pt-cat-panel');
    if (!trigger || !panel) throw new Error('缺分区触发 / 弹层');
    const firstItem = panel.querySelector<HTMLAnchorElement>('.pt-cat__item');
    if (!firstItem) throw new Error('缺分区首项');
    const focusSpy = vi.spyOn(firstItem, 'focus');

    trigger.click();
    await tick();

    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(panel.hidden).toBe(false);
    expect(panel.getAttribute('aria-label')).toBe('分区');
    expect(focusSpy).toHaveBeenCalled();
    expect(root.activeElement).toBe(firstItem);

    const titles = Array.from(panel.querySelectorAll('.pt-cat__title')).map((t) => t.textContent);
    expect(titles).toEqual(['分区', '快捷入口']);
    expect(panel.textContent).not.toContain('默认');
    expect(panel.textContent).not.toContain('全部');
    expect(panel.querySelector('.pt-cat__defaults')).toBeNull();
    expect(panel.querySelector('[aria-current]')).toBeNull();
    expect(panel.querySelector('[aria-pressed]')).toBeNull();

    const groups = Array.from(panel.querySelectorAll<HTMLElement>('.pt-cat__group'));
    expect(groups.length).toBe(2);
    expect(groups[0]?.getAttribute('role')).toBe('group');
    expect(groups[0]?.getAttribute('aria-labelledby')).toBe('pt-cat-channel-title');

    const channelGrid = groups[0]?.querySelector<HTMLElement>('.pt-cat__grid');
    const channelItems = Array.from(
      channelGrid?.querySelectorAll<HTMLAnchorElement>('a.pt-cat__item') ?? [],
    );
    expect(channelItems.length).toBe(1 + 21);
    expect(channelItems[0]?.textContent).toBe('热门');
    expect(channelItems[0]?.getAttribute('href')).toBe('//www.bilibili.com/v/popular/all');
    expect(channelItems[0]?.getAttribute('aria-current')).toBeNull();
    expect(channelItems[0]?.getAttribute('aria-pressed')).toBeNull();
    expect(channelItems[1]?.textContent).toBe('番剧');
    expect(channelItems[1]?.getAttribute('href')).toBe('//www.bilibili.com/anime/');
    const moreBtn = channelGrid?.querySelector<HTMLButtonElement>('[data-action="more-channels"]');
    expect(moreBtn?.textContent).toBe('更多');
    expect(moreBtn?.getAttribute('aria-expanded')).toBe('false');

    const quickGrid = groups[1]?.querySelector<HTMLElement>('.pt-cat__grid');
    expect(quickGrid?.querySelectorAll('a.pt-cat__item').length).toBe(6);
    expect(quickGrid?.querySelector('a.pt-cat__item')?.textContent).toBe('专栏');
  });

  it('热门在分区组首位：href 来自 data.hot；hot 为 null 回落 /v/popular/all', async () => {
    const custom = mount({
      hot: { text: '热门', href: '//www.bilibili.com/v/popular/all?dom=1' },
    });
    custom.handle.root.querySelector<HTMLButtonElement>('#pt-cat-trigger')?.click();
    await tick();
    const first = custom.handle.root.querySelector<HTMLAnchorElement>(
      '#pt-cat-panel .pt-cat__group .pt-cat__grid a.pt-cat__item',
    );
    expect(first?.textContent).toBe('热门');
    expect(first?.getAttribute('href')).toBe('//www.bilibili.com/v/popular/all?dom=1');
    custom.handle.destroy();

    const fallback = mount({ hot: null });
    fallback.handle.root.querySelector<HTMLButtonElement>('#pt-cat-trigger')?.click();
    await tick();
    const firstFallback = fallback.handle.root.querySelector<HTMLAnchorElement>(
      '#pt-cat-panel .pt-cat__group .pt-cat__grid a.pt-cat__item',
    );
    expect(firstFallback?.textContent).toBe('热门');
    expect(firstFallback?.getAttribute('href')).toBe('//www.bilibili.com/v/popular/all');
  });

  it('点「更多」→ 追加 18 项并 aria-expanded=true；再点收起回 22 项（热门 + 21）', async () => {
    const { handle } = mount();
    const root = handle.root;
    root.querySelector<HTMLButtonElement>('#pt-cat-trigger')?.click();
    await tick();
    const panel = root.querySelector<HTMLElement>('#pt-cat-panel');
    const groups = Array.from(panel?.querySelectorAll<HTMLElement>('.pt-cat__group') ?? []);
    const channelGrid = groups[0]?.querySelector<HTMLElement>('.pt-cat__grid');
    const moreBtn = channelGrid?.querySelector<HTMLButtonElement>('[data-action="more-channels"]');
    if (!channelGrid || !moreBtn) throw new Error('缺更多按钮');

    moreBtn.click();
    await tick();
    expect(channelGrid.querySelectorAll('a.pt-cat__item').length).toBe(22 + 18);
    expect(moreBtn.getAttribute('aria-expanded')).toBe('true');
    expect(moreBtn.textContent).toBe('收起');
    const extra = channelGrid.querySelectorAll('a.pt-cat__item')[22];
    expect(extra?.textContent).toBe('动物');
    expect(extra?.getAttribute('href')).toBe('//www.bilibili.com/c/animal/');

    moreBtn.click();
    await tick();
    expect(channelGrid.querySelectorAll('a.pt-cat__item').length).toBe(22);
    expect(moreBtn.getAttribute('aria-expanded')).toBe('false');
    expect(moreBtn.textContent).toBe('更多');
  });
});

describe('弹层互斥 / 账号更多 / 导航更多（档位）', () => {
  it('开一个关另一个：分区 → 账号更多 → 更多', async () => {
    const data = makeData();
    const { handle } = mount();
    const root = handle.root;
    const catTrigger = root.querySelector<HTMLButtonElement>('#pt-cat-trigger');
    const accountMore = root.querySelector<HTMLButtonElement>('.pt-account-more');
    const moreTrigger = root.querySelector<HTMLButtonElement>('.pt-more');
    if (!catTrigger || !accountMore || !moreTrigger) throw new Error('缺触发按钮');

    catTrigger.click();
    await tick();
    const catPanel = root.querySelector<HTMLElement>('#pt-cat-panel');
    const accountPanel = root.querySelector<HTMLElement>('#pt-account-panel');
    const morePanel = root.querySelector<HTMLElement>('#pt-more-panel');
    if (!catPanel || !accountPanel || !morePanel) throw new Error('缺弹层');
    expect(catPanel.hidden).toBe(false);

    accountMore.click();
    await tick();
    expect(catPanel.hidden).toBe(true);
    expect(catTrigger.getAttribute('aria-expanded')).toBe('false');
    expect(accountPanel.hidden).toBe(false);
    expect(accountMore.getAttribute('aria-expanded')).toBe('true');

    const accountItems = Array.from(
      accountPanel.querySelectorAll<HTMLAnchorElement>('.pt-list__item'),
    );
    expect(accountItems.map((a) => a.textContent)).toEqual(['大会员', '动态', '收藏', '历史']);
    expect(accountItems.map((a) => a.getAttribute('href'))).toEqual([
      data.entries.vip,
      data.entries.dynamic,
      data.entries.fav,
      data.entries.history,
    ]);

    // 宿主宽默认 0 → 回退 documentElement.clientWidth(0) → innerWidth 1024 → compact（溢出 4 项）
    moreTrigger.click();
    await tick();
    expect(accountPanel.hidden).toBe(true);
    expect(accountMore.getAttribute('aria-expanded')).toBe('false');
    expect(morePanel.hidden).toBe(false);
    expect(moreTrigger.getAttribute('aria-expanded')).toBe('true');

    const moreItems = Array.from(morePanel.querySelectorAll<HTMLAnchorElement>('.pt-list__item'));
    expect(moreItems.map((a) => a.textContent)).toEqual(['游戏中心', '会员购', '漫画', '赛事']);
    expect(moreItems[0]?.getAttribute('href')).toBe(data.nav.game);
  });

  it('宿主宽 ≥1116（wide）→ 溢出 0：点「更多」不打开空弹层', async () => {
    const { handle } = mount();
    Object.defineProperty(handle.host, 'clientWidth', { configurable: true, value: 1366 });
    const trigger = handle.root.querySelector<HTMLButtonElement>('.pt-more');
    trigger?.click();
    await tick();
    const morePanel = handle.root.querySelector<HTMLElement>('#pt-more-panel');
    expect(morePanel?.hidden).toBe(true);
    expect(trigger?.getAttribute('aria-expanded')).toBe('false');
  });

  it('宿主宽 1010 / 786 / 586 → compact 4 / narrow 4 / tiny 5 项（直播已不在导航，不会出现在更多）', async () => {
    const cases: [number, string[]][] = [
      [1010, ['游戏中心', '会员购', '漫画', '赛事']],
      [786, ['游戏中心', '会员购', '漫画', '赛事']],
      [586, ['首页', '游戏中心', '会员购', '漫画', '赛事']],
    ];
    for (const [width, expected] of cases) {
      const { handle } = mount();
      Object.defineProperty(handle.host, 'clientWidth', { configurable: true, value: width });
      const trigger = handle.root.querySelector<HTMLButtonElement>('.pt-more');
      trigger?.click();
      await tick();
      const panel = handle.root.querySelector<HTMLElement>('#pt-more-panel');
      expect(panel?.hidden, `width ${width} 应打开`).toBe(false);
      expect(trigger?.getAttribute('aria-expanded'), `width ${width}`).toBe('true');
      const items = Array.from(panel?.querySelectorAll<HTMLAnchorElement>('.pt-list__item') ?? []);
      expect(
        items.map((a) => a.textContent),
        `width ${width}`,
      ).toEqual(expected);
      handle.destroy();
    }
  });
});

describe('关闭：Esc / 外部点击 / 内部点击不关 / 焦点归还', () => {
  it('Esc 关闭弹层、aria-expanded 复位、焦点回触发按钮', async () => {
    const { handle } = mount();
    const root = handle.root;
    const trigger = root.querySelector<HTMLButtonElement>('#pt-cat-trigger');
    const panel = root.querySelector<HTMLElement>('#pt-cat-panel');
    if (!trigger || !panel) throw new Error('缺触发 / 弹层');
    trigger.click();
    await tick();
    expect(panel.hidden).toBe(false);

    const focusSpy = vi.spyOn(trigger, 'focus');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(focusSpy).toHaveBeenCalled();
    await tick();
    expect(panel.hidden).toBe(true);
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  });

  it('外部 pointerdown 关闭；弹层内部 pointerdown（composedPath 含 host）不关闭', async () => {
    const { handle } = mount();
    const root = handle.root;
    const trigger = root.querySelector<HTMLButtonElement>('#pt-cat-trigger');
    const panel = root.querySelector<HTMLElement>('#pt-cat-panel');
    if (!trigger || !panel) throw new Error('缺触发 / 弹层');
    trigger.click();
    await tick();
    expect(panel.hidden).toBe(false);

    const inside = panel.querySelector<HTMLElement>('.pt-cat__item');
    inside?.dispatchEvent(new Event('pointerdown', { bubbles: true, composed: true }));
    await tick();
    expect(panel.hidden, '弹层内部点击不应关闭').toBe(false);

    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true, composed: true }));
    await tick();
    expect(panel.hidden).toBe(true);
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  });
});

describe('搜索：提交 / 空串 / 清除 / tiny toggle + Esc', () => {
  it('空串只聚焦不跳转；非空调 navigate（编码）；preventDefault', async () => {
    const { handle, navigate } = mount();
    const root = handle.root;
    const form = root.querySelector<HTMLFormElement>('.pt-search');
    const input = root.querySelector<HTMLInputElement>('.pt-search__input');
    if (!form || !input) throw new Error('缺搜索表单');
    const focusSpy = vi.spyOn(input, 'focus');

    input.value = '   ';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await tick();
    const emptyEvent = new Event('submit', { bubbles: true, cancelable: true });
    form.dispatchEvent(emptyEvent);
    expect(emptyEvent.defaultPrevented).toBe(true);
    expect(navigate).not.toHaveBeenCalled();
    expect(focusSpy).toHaveBeenCalled();

    input.value = ' 测试 ';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await tick();
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith(
      `https://search.bilibili.com/all?keyword=${encodeURIComponent('测试')}`,
    );
    handle.destroy();
  });

  it('搜索框有内容时出现「×」清除按钮（v3.2 恢复），点击清空并保持焦点', async () => {
    const { handle } = mount();
    const root = handle.root;
    const input = root.querySelector<HTMLInputElement>('.pt-search__input');
    const form = root.querySelector<HTMLFormElement>('.pt-search');
    if (!input || !form) throw new Error('缺搜索框');
    expect(input.type).toBe('text');
    // 空值不渲染清除按钮
    expect(form.querySelector('.pt-search__clear')).toBeNull();

    input.value = '猫';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await tick();
    const clear = form.querySelector<HTMLButtonElement>('.pt-search__clear');
    expect(clear).not.toBeNull();
    expect(clear?.getAttribute('type')).toBe('button');
    expect(clear?.getAttribute('aria-label')).toBe('清除搜索');

    const focusSpy = vi.spyOn(input, 'focus');
    clear?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    await tick();
    expect(input.value).toBe('');
    expect(form.querySelector('.pt-search__clear')).toBeNull();
    expect(focusSpy).toHaveBeenCalled();
    handle.destroy();
  });

  it('原站提交出口可用时只走原站（写历史 + 新标签页），不再 navigate 当前页', async () => {
    // 造一个最小原站搜索表单：submitOriginalSearch 会点 .nav-search-btn 让 B站 自己处理
    const orig = document.createElement('form');
    orig.id = 'nav-searchform';
    const origInput = document.createElement('input');
    origInput.className = 'nav-search-input';
    const origBtn = document.createElement('button');
    origBtn.type = 'button';
    origBtn.className = 'nav-search-btn';
    const origClicked = vi.fn();
    origBtn.addEventListener('click', origClicked);
    orig.append(origInput, origBtn);
    document.body.appendChild(orig);
    try {
      const { handle, navigate } = mount();
      const root = handle.root;
      const form = root.querySelector<HTMLFormElement>('.pt-search');
      const input = root.querySelector<HTMLInputElement>('.pt-search__input');
      if (!form || !input) throw new Error('缺搜索框');
      input.value = '猫';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await tick();
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      expect(origClicked).toHaveBeenCalledTimes(1);
      expect(navigate).not.toHaveBeenCalled();
      handle.destroy();
    } finally {
      orig.remove();
    }
  });

  it('tiny 搜索 toggle：data-open / aria-expanded；Esc 收起并把焦点还给 toggle', async () => {
    const { handle } = mount();
    const root = handle.root;
    const form = root.querySelector<HTMLFormElement>('.pt-search');
    const toggle = root.querySelector<HTMLButtonElement>('.pt-search-toggle');
    if (!form || !toggle) throw new Error('缺搜索 toggle');

    toggle.click();
    await tick();
    expect(form.dataset.open).toBe('true');
    expect(toggle.getAttribute('aria-expanded')).toBe('true');

    const focusSpy = vi.spyOn(toggle, 'focus');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(focusSpy).toHaveBeenCalled();
    await tick();
    expect(form.dataset.open).toBe('false');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
  });
});

describe('setState / setData / destroy / hover 冒烟', () => {
  it('setState 写 host.dataset.motion / hoverFx', () => {
    const { handle } = mount();
    handle.setState({ motion: false, hoverFx: false });
    expect(handle.host.dataset.motion).toBe('off');
    expect(handle.host.dataset.hoverFx).toBe('off');
    handle.setState({ motion: true, hoverFx: true });
    expect(handle.host.dataset.motion).toBe('on');
    expect(handle.host.dataset.hoverFx).toBe('on');
  });

  it('setData 更新头像 / placeholder / href，保留单 style 单壳，弹层关闭', async () => {
    const { handle } = mount();
    const root = handle.root;
    root.querySelector<HTMLButtonElement>('#pt-cat-trigger')?.click();
    await tick();
    expect(root.querySelector<HTMLElement>('#pt-cat-panel')?.hidden).toBe(false);

    const next = makeData({
      avatar: { href: '//space.bilibili.com/999', src: null },
      searchPlaceholder: '新占位',
      nav: { ...makeData().nav, game: '//game.bilibili.com/?v=2' },
    });
    handle.setData(next);
    await tick();

    expect(root.querySelectorAll('style').length).toBe(1);
    expect(root.querySelectorAll('.pt-shell').length).toBe(1);
    expect(root.querySelector<HTMLInputElement>('.pt-search__input')?.placeholder).toBe('新占位');
    expect(
      root.querySelector<HTMLAnchorElement>('.pt-link[data-nav="game"]')?.getAttribute('href'),
    ).toBe('//game.bilibili.com/?v=2');
    expect(root.querySelector('.pt-link[data-nav="live"]')).toBeNull();
    const avatar = root.querySelector<HTMLAnchorElement>('.pt-avatar');
    expect(avatar?.getAttribute('href')).toBe('//space.bilibili.com/999');
    expect(avatar?.querySelector('img')).toBeNull();
    expect(avatar?.querySelector('svg')).not.toBeNull();
    expect(root.querySelector<HTMLElement>('#pt-cat-panel')?.hidden).toBe(true);
    expect(
      root.querySelector<HTMLButtonElement>('#pt-cat-trigger')?.getAttribute('aria-expanded'),
    ).toBe('false');
  });

  it('hover：pointerenter 立即预取原站事件（不立即展示）；intent delay 后打开 .pt-hoverpop；destroy 后无 .pt-* 残留', async () => {
    setupHoverFixture();
    const { handle } = mount();
    const root = handle.root;
    const trigger = root.querySelector<HTMLElement>('[data-hover="game"]');
    const pop = root.querySelector<HTMLElement>('.pt-hoverpop');
    const wrapper = document.querySelector('.game-entry-popover-wrap');
    if (!trigger || !pop || !wrapper) throw new Error('缺 hover 夹具');
    let dispatched = 0;
    wrapper.addEventListener('mouseenter', () => {
      dispatched += 1;
    });

    trigger.dispatchEvent(new Event('pointerenter'));
    await sleep(40);
    // 预取与 intent delay 并行：原站事件立即派发，但浮层不在 delay 内闪出
    expect(dispatched, '进入即预取原站 hover 事件').toBe(1);
    expect(pop.hidden, 'intent delay 内不展示浮层').toBe(true);

    await waitFor(() => pop.hidden === false);
    expect(dispatched).toBe(1);
    expect(pop.dataset.kind).toBe('bannerList');
    expect(pop.getAttribute('aria-label')).toBe('游戏中心');
    expect(pop.textContent).toContain('命运-冠位指定');
    expect(pop.querySelector('.pt-hp-banner')?.getAttribute('target')).toBe('_blank');
    expect(pop.querySelector('.pt-hp-banner')?.getAttribute('rel')).toBe('noopener noreferrer');

    handle.destroy();
    expect(handle.host.isConnected).toBe(false);
    expect(handle.root.querySelector('.pt-shell')).toBeNull();
    expect(handle.root.querySelector('.pt-hoverpop')).toBeNull();
    expect(handle.root.querySelectorAll('.pt-nav').length).toBe(0);
    expect(() => {
      document.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    }).not.toThrow();
    expect(() => handle.destroy()).not.toThrow();
    expect(() => handle.setData(makeData())).not.toThrow();
  });
});

/** 取 `TOPBAR_CSS` 中以 `selector {` 开头的那段声明块（到第一个 `}`） */
function topbarBlock(selector: string): string {
  const start = TOPBAR_CSS.indexOf(`${selector} {`);
  if (start === -1) return '';
  const end = TOPBAR_CSS.indexOf('}', start);
  return TOPBAR_CSS.slice(start, end === -1 ? undefined : end);
}

describe('TOPBAR_CSS 卫生（T02：全部 --mui-*）', () => {
  it('无 hex / rgb() / rgba() / hsl() 字面量，无 url(，无 --pluma-* 扩展令牌', () => {
    expect(TOPBAR_CSS).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(TOPBAR_CSS).not.toMatch(/\brgba?\s*\(/);
    expect(TOPBAR_CSS).not.toMatch(/\bhsla?\s*\(/);
    expect(TOPBAR_CSS).not.toContain('url(');
    expect(TOPBAR_CSS).not.toContain('--pluma-');
  });

  it('容器查询阈值按宿主宽 1115 / 955 / 780 / 671 / 560 / 464 / 420 齐全（无 672）', () => {
    for (const width of [1115, 955, 780, 671, 560, 464, 420]) {
      expect(TOPBAR_CSS).toContain(`@container (max-width: ${width}px)`);
    }
    expect(TOPBAR_CSS).not.toContain('@container (max-width: 672px)');
  });

  it('只有 :host 声明 container-type（.pt-nav 块内没有）', () => {
    expect((TOPBAR_CSS.match(/container-type\s*:\s*inline-size/g) ?? []).length).toBe(1);
    const nav = topbarBlock('.pt-nav');
    expect(nav).not.toContain('container-type');
  });

  it('!important 只在 motion 关 / reduced-motion 的 transition-duration / animation-duration（共 4 处）', () => {
    const lines = TOPBAR_CSS.split('\n')
      .filter((line) => line.includes('!important'))
      .map((line) => line.trim());
    expect(lines.length).toBe(4);
    expect(
      lines.every(
        (line) =>
          line === 'transition-duration: 0s !important;' ||
          line === 'animation-duration: 0s !important;',
      ),
    ).toBe(true);
  });

  it('回退块存在：prefers-reduced-transparency 与 @supports not（含 .pt-hoverpop，实色 --mui-color-surface）', () => {
    expect(TOPBAR_CSS).toContain('@media (prefers-reduced-transparency: reduce)');
    expect(TOPBAR_CSS).toContain(
      '@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px)))',
    );
    expect(TOPBAR_CSS).toContain('scrollbar-width: thin');
    const fallbackAt = TOPBAR_CSS.indexOf('@media (prefers-reduced-transparency: reduce)');
    const fallback = TOPBAR_CSS.slice(fallbackAt);
    expect(fallback).toContain('.pt-hoverpop');
    expect(fallback).toContain('background: var(--mui-color-surface);');
  });

  it('motion 块覆盖 .pt-nav / .pt-popover / .pt-hoverpop 子元素', () => {
    expect(TOPBAR_CSS).toContain(":host([data-motion='off']) .pt-nav *,");
    expect(TOPBAR_CSS).toContain(":host([data-motion='off']) .pt-hoverpop * {");
    const reducedAt = TOPBAR_CSS.indexOf('@media (prefers-reduced-motion: reduce)');
    const reduced = TOPBAR_CSS.slice(reducedAt, reducedAt + 200);
    expect(reduced).toContain('.pt-hoverpop *');
  });
});

describe('B-lite T02 视觉对齐：--mui-* 令牌映射（TOPBAR_CSS）', () => {
  it('.pt-nav：颜色/圆角/font-sans；玻璃三件套在 ::before（避免 backdrop root 让弹层失焦），滚动也保持柔光玻璃', () => {
    const nav = topbarBlock('.pt-nav');
    expect(nav).toContain('border-radius: var(--mui-radius-l);');
    expect(nav).toContain('color: var(--mui-mat-glass-fg);');
    expect(nav).toContain('font-family: var(--mui-font-sans);');
    // 玻璃背景 / blur / 阴影必须在伪元素上（.pt-nav 自身不能有 backdrop-filter）
    expect(nav).not.toContain('backdrop-filter');
    expect(nav).not.toContain('background: var(--mui-mat-glass-bg);');
    const glass = topbarBlock('.pt-nav::before');
    expect(glass).toContain('position: absolute;');
    expect(glass).toContain('z-index: -1;');
    expect(glass).toContain('background: var(--mui-mat-glass-bg);');
    expect(glass).toContain('-webkit-backdrop-filter: var(--mui-mat-glass-filter-toolbar);');
    expect(glass).toContain('backdrop-filter: var(--mui-mat-glass-filter-toolbar);');
    expect(glass).toContain('box-shadow: var(--mui-mat-glass-edge), var(--mui-mat-glass-shadow);');
    // 滚动中不改材质（用户裁决）：不存在 data-scrolling / tint 降级规则
    expect(TOPBAR_CSS).not.toContain('data-scrolling');
  });

  it('logo：primary 图标 + on-surface 文字；无 hover 样式', () => {
    const logo = topbarBlock('.pt-logo');
    expect(logo).toContain('color: var(--mui-color-primary);');
    expect(TOPBAR_CSS).not.toContain('.pt-logo:hover');
    const name = topbarBlock('.pt-logo__name');
    expect(name).toContain('color: var(--mui-color-on-surface);');
    expect(name).toContain('font-size: 18px;');
    expect(name).toContain('font-weight: 700;');
  });

  it('.pt-link：12px / 500 / 32 高 / --mui-radius-s；hover overlay-hover；展开 primary-soft + primary-text', () => {
    const link = topbarBlock('.pt-link');
    expect(link).toContain('height: 32px;');
    expect(link).toContain('font-size: 12px;');
    expect(link).toContain('font-weight: 500;');
    expect(link).toContain('border-radius: var(--mui-radius-s);');
    expect(link).toContain('color: var(--mui-mat-glass-fg-muted);');
    expect(TOPBAR_CSS).toContain(
      [
        '.pt-link:hover {',
        '  background: var(--mui-color-overlay-hover);',
        '  color: var(--mui-mat-glass-fg);',
        '}',
      ].join('\n'),
    );
    expect(TOPBAR_CSS).toContain(
      [
        ".pt-link[aria-expanded='true'] {",
        '  background: var(--mui-color-primary-soft);',
        '  color: var(--mui-color-primary-text);',
        '}',
      ].join('\n'),
    );
  });

  it('搜索放大（v3.1：可收缩防溢出）：40 高 / 14px / 160–420 / padding / gap / tint 底 / 2px primary 环', () => {
    const search = topbarBlock('.pt-search');
    expect(search).toContain('flex: 1 1 220px;');
    expect(search).toContain('min-width: 160px;');
    expect(search).toContain('max-width: 420px;');
    expect(search).toContain('height: 40px;');
    expect(search).toContain('padding: 0 8px 0 16px;');
    expect(search).toContain('gap: 8px;');
    expect(search).toContain('font-size: 14px;');
    expect(search).toContain('background: var(--mui-mat-tint-bg);');
    expect(search).toContain('box-shadow: inset 0 0 0 1px var(--mui-color-border-subtle);');
    expect(TOPBAR_CSS).toContain(
      [
        '.pt-search:hover,',
        '.pt-search:focus-within {',
        '  box-shadow: inset 0 0 0 2px var(--mui-color-primary);',
        '}',
      ].join('\n'),
    );
    expect(topbarBlock('.pt-search__input')).toContain('color: var(--mui-mat-tint-fg);');
    const submit = topbarBlock('.pt-search__submit');
    expect(submit).toContain('flex: 0 0 32px;');
    expect(submit).toContain('width: 32px;');
    expect(submit).toContain('height: 32px;');
    // v3.2：有内容时显示「×」清除按钮（24px 圆形透明钮，hover 软底）
    const clear = topbarBlock('.pt-search__clear');
    expect(clear).toContain('flex: 0 0 24px;');
    expect(clear).toContain('width: 24px;');
    expect(clear).toContain('height: 24px;');
    expect(clear).toContain('border-radius: var(--mui-radius-full);');
  });

  it('搜索响应式：1115 → 180/160/340；955 → 160/160/280 + 36 高 13px；780 不压 220；tiny min-width 0', () => {
    expect(TOPBAR_CSS).toContain(['  .pt-nav {', '    gap: 8px;', '  }'].join('\n'));
    expect(TOPBAR_CSS).toContain(
      [
        '  .pt-search {',
        '    flex-basis: 180px;',
        '    min-width: 160px;',
        '    max-width: 340px;',
        '  }',
      ].join('\n'),
    );
    expect(TOPBAR_CSS).toContain(
      [
        '  .pt-search {',
        '    flex-basis: 160px;',
        '    min-width: 160px;',
        '    max-width: 280px;',
        '    height: 36px;',
        '    padding: 0 6px 0 12px;',
        '    font-size: 13px;',
        '  }',
      ].join('\n'),
    );
    expect(TOPBAR_CSS).not.toContain('max-width: 220px');
    expect(TOPBAR_CSS).toContain(
      [
        "  .pt-search[data-open='true'] {",
        '    display: flex;',
        '    position: absolute;',
        '    left: 8px;',
        '    right: 8px;',
        '    top: 6px;',
        '    height: 40px;',
        '    min-width: 0;',
        '    max-width: none;',
      ].join('\n'),
    );
  });

  it('入口 / 投稿 / 头像 / 未读点：entry fg-muted + radius-s；vip 图标 warning；submit primary/on-primary；avatar primary 渐变；dot error+ring', () => {
    const entry = topbarBlock('.pt-entry');
    expect(entry).toContain('border-radius: var(--mui-radius-s);');
    expect(entry).toContain('color: var(--mui-mat-glass-fg-muted);');
    expect(TOPBAR_CSS).toContain(
      ".pt-entry[data-entry='vip'] svg {\n  color: var(--mui-color-warning);\n}",
    );
    const submit = topbarBlock('.pt-submit');
    expect(submit).toContain('background: var(--mui-color-primary);');
    expect(submit).toContain('color: var(--mui-color-on-primary);');
    expect(submit).toContain('border-radius: var(--mui-radius-full);');
    expect(submit).toContain('font-size: 13px;');
    expect(submit).toContain('font-weight: 600;');
    expect(TOPBAR_CSS).toContain('.pt-submit:hover {\n  box-shadow: var(--mui-elevation-1);\n}');
    const avatar = topbarBlock('.pt-avatar');
    expect(avatar).toContain(
      'background: linear-gradient(135deg, var(--mui-color-primary), var(--mui-color-primary-container));',
    );
    expect(avatar).toContain('color: var(--mui-color-on-primary);');
    const dot = topbarBlock('.pt-dot');
    expect(dot).toContain('background: var(--mui-color-error);');
    expect(dot).toContain('box-shadow: 0 0 0 2px var(--mui-color-surface);');
    expect(TOPBAR_CSS).toContain('.pt-dot--primary {\n  background: var(--mui-color-primary);\n}');
  });

  it('弹层 / 分区：.pt-popover glass 三件套 + 宽度保持；.pt-cat__grid auto-fill 72 + gap 6；cat item primary-soft 选中', () => {
    const popover = topbarBlock('.pt-popover');
    expect(popover).toContain('background: var(--mui-mat-glass-bg);');
    expect(popover).toContain('-webkit-backdrop-filter: var(--mui-mat-glass-filter-surface);');
    expect(popover).toContain('backdrop-filter: var(--mui-mat-glass-filter-surface);');
    expect(popover).toContain(
      'box-shadow: var(--mui-mat-glass-edge), var(--mui-mat-glass-shadow);',
    );
    expect(popover).toContain('color: var(--mui-mat-glass-fg);');
    expect(popover).toContain('border-radius: var(--mui-radius-l);');
    expect(popover).toContain('padding: 12px;');
    expect(popover).toContain('width: min(440px, calc(100vw - 24px));');
    expect(TOPBAR_CSS).toContain('width: min(240px, calc(100vw - 24px));');
    expect(TOPBAR_CSS).not.toContain('--pluma-menu-fill');
    expect(TOPBAR_CSS).not.toContain('--pluma-menu-blur');
    expect(TOPBAR_CSS).not.toContain('--pluma-elevation-prominent');
    expect(TOPBAR_CSS).not.toContain('.pt-cat__defaults');
    const grid = topbarBlock('.pt-cat__grid');
    expect(grid).toContain('grid-template-columns: repeat(auto-fill, minmax(72px, 1fr));');
    expect(grid).toContain('gap: 6px;');
    const catItem = topbarBlock('.pt-cat__item');
    expect(catItem).toContain('border-radius: var(--mui-radius-s);');
    expect(catItem).toContain('color: var(--mui-mat-glass-fg-muted);');
    expect(TOPBAR_CSS).toContain(
      [
        ".pt-cat__item[aria-current='page'],",
        ".pt-cat__item[aria-pressed='true'] {",
        '  background: var(--mui-color-primary-soft);',
        '  color: var(--mui-color-primary-text);',
        '  font-weight: 600;',
        '}',
      ].join('\n'),
    );
    expect(TOPBAR_CSS).toContain(
      [
        '.pt-cat__title {',
        '  margin: 0;',
        '  font-size: 11px;',
        '  font-weight: 600;',
        '  line-height: 1.4;',
        '  letter-spacing: 0.02em;',
        '  color: var(--mui-mat-glass-fg-muted);',
        '}',
      ].join('\n'),
    );
    expect(topbarBlock('.pt-list__item')).toContain('border-radius: var(--mui-radius-s);');
  });

  it('.pt-hoverpop：玻璃壳 + absolute 定位 + [data-kind] 7 档宽度 + .pt-hp-* 类', () => {
    const pop = topbarBlock('.pt-hoverpop');
    expect(pop).toContain('position: absolute;');
    expect(pop).toContain('top: calc(100% + 8px);');
    expect(pop).toContain('z-index: 11;');
    expect(pop).toContain('max-height: min(620px, 78vh);');
    expect(pop).toContain('overflow: auto;');
    expect(pop).toContain('overscroll-behavior: contain;');
    expect(pop).toContain('border-radius: var(--mui-radius-l);');
    expect(pop).toContain('padding: 12px;');
    expect(pop).toContain('background: var(--mui-mat-glass-bg);');
    expect(pop).toContain('backdrop-filter: var(--mui-mat-glass-filter-surface);');
    expect(pop).toContain('box-shadow: var(--mui-mat-glass-edge), var(--mui-mat-glass-shadow);');
    expect(TOPBAR_CSS).toContain('.pt-hoverpop[hidden] {\n  display: none;\n}');
    const widths: [string, number][] = [
      ['linkList', 288],
      ['bannerList', 452],
      ['feedList', 440],
      ['historyList', 480],
      ['favPanel', 660],
      ['vipPanel', 360],
      ['accountPanel', 300],
    ];
    for (const [kind, width] of widths) {
      expect(TOPBAR_CSS).toContain(
        `.pt-hoverpop[data-kind='${kind}'] {\n  width: min(${width}px, calc(100vw - 24px));\n}`,
      );
    }
    for (const cls of [
      '.pt-hp-list',
      '.pt-hp-link',
      '.pt-hp-banner-wrap',
      '.pt-hp-banners',
      '.pt-hp-side',
      '.pt-hp-row',
      '.pt-hp-tabs',
      '.pt-hp-feed',
      '.pt-hp-duration',
      '.pt-hp-history',
      '.pt-hp-fav',
      '.pt-hp-favlayout',
      '.pt-hp-favfolders',
      '.pt-hp-favvideos',
      '.pt-hp-fav__thumb',
      '.pt-hp-fav__dur',
      '.pt-hp-favall',
      '.pt-hp-empty',
      '.pt-hp-chips',
      '.pt-hp-status',
      '.pt-hp-actions',
      '.pt-hp-account',
      '.pt-hp-stats',
      '.pt-hp-stat',
    ]) {
      expect(TOPBAR_CSS, `缺 hoverpop 样式：${cls}`).toContain(cls);
    }
  });

  it('ADR 0069：收藏浮层视频卡片与收藏夹选项一并放大（128×72 / 14px / 文件夹 40 高 14px）', () => {
    expect(topbarBlock('.pt-hp-folder')).toContain('height: 40px;');
    expect(topbarBlock('.pt-hp-folder')).toContain('font-size: 14px;');
    expect(topbarBlock('.pt-hp-folder__count')).toContain('font-size: 12px;');
    expect(topbarBlock('.pt-hp-favfolders')).toContain('flex: 0 0 184px;');
    const thumb = topbarBlock('.pt-hp-fav__thumb');
    expect(thumb).toContain('flex: 0 0 128px;');
    expect(thumb).toContain('height: 72px;');
    const title = topbarBlock('.pt-hp-fav__title');
    expect(title).toContain('font-size: 14px;');
    expect(title).toContain('line-height: 1.45;');
    expect(topbarBlock('.pt-hp-fav__author')).toContain('font-size: 12px;');
    expect(topbarBlock('.pt-hp-fav')).toContain('padding: 8px;');
    expect(topbarBlock('.pt-hp-favvideos')).toContain('max-height: 420px;');
  });

  it('ADR 0074：收藏夹切换过渡态与防跳高（min-height 420 / loading 进度条 + 置灰 / 条目淡入）', () => {
    expect(TOPBAR_CSS).toContain(
      '.pt-hp-favlayout:not(.pt-hp-favlayout--single) .pt-hp-favvideos {\n  min-height: 420px;\n}',
    );
    const loading = topbarBlock('.pt-hp-favvideos--loading');
    expect(loading).toContain('pointer-events: none;');
    expect(loading).toContain(
      'background-image: linear-gradient(90deg, transparent, var(--mui-color-primary), transparent);',
    );
    expect(loading).toContain('animation: pt-hp-indeterminate');
    expect(topbarBlock('.pt-hp-favvideos--loading > *')).toContain('opacity: 0.42;');
    expect(topbarBlock('.pt-hp-historylist--loading .pt-hp-history')).toContain('opacity: 0.42;');
    expect(topbarBlock('.pt-hp-fav')).toContain('animation: pt-hp-item-in');
    expect(TOPBAR_CSS).toContain('@keyframes pt-hp-indeterminate');
    expect(TOPBAR_CSS).toContain('@keyframes pt-hp-item-in');
  });

  it('顶栏自适应几何保留：.pt-nav 无 1120 上限 / 高 52·48·44；.pt-shell gutter 16/24/32/40/48/64/8', () => {
    const nav = topbarBlock('.pt-nav');
    expect(nav).toContain('width: 100%;');
    expect(nav).not.toContain('max-width');
    expect(nav).toContain('height: 52px;');
    expect(TOPBAR_CSS).not.toContain('max-width: 1120px');
    expect(TOPBAR_CSS).toContain(
      [
        '@media (max-width: 1023px) {',
        '  .pt-nav {',
        '    height: 48px;',
        '    border-radius: 22px;',
        '  }',
        '}',
      ].join('\n'),
    );
    expect(TOPBAR_CSS).toContain(
      [
        '@media (max-width: 767px) {',
        '  .pt-nav {',
        '    height: 44px;',
        '    border-radius: 20px;',
        '  }',
        '}',
      ].join('\n'),
    );
    expect(topbarBlock('.pt-shell')).toContain('padding: 12px 16px 0;');
    for (const [width, gutter] of [
      [768, 24],
      [1024, 32],
      [1200, 40],
      [1440, 48],
      [1920, 64],
    ] as const) {
      expect(TOPBAR_CSS).toContain(
        [
          `@media (min-width: ${width}px) {`,
          '  .pt-shell {',
          `    padding-inline: ${gutter}px;`,
          '  }',
          '}',
        ].join('\n'),
      );
    }
    expect(TOPBAR_CSS).toContain(
      ['@media (max-width: 559px) {', '  .pt-shell {', '    padding: 8px 8px 0;', '  }', '}'].join(
        '\n',
      ),
    );
  });
});

describe('v3.1：弹层锚定 / 滚动暂停 blur / 视觉细节', () => {
  function mockRect(el: Element, left: number, top: number, width: number, height: number): void {
    el.getBoundingClientRect = () =>
      ({
        x: left,
        y: top,
        left,
        top,
        right: left + width,
        bottom: top + height,
        width,
        height,
        toJSON: () => ({}),
      }) as DOMRect;
  }

  it('分区弹层：尽量居中于「分区」按钮，居左溢出时 clamp 到 8', async () => {
    const { handle } = mount();
    const root = handle.root;
    const nav = root.querySelector<HTMLElement>('.pt-nav');
    const trigger = root.querySelector<HTMLElement>('#pt-cat-trigger');
    const panel = root.querySelector<HTMLElement>('#pt-cat-panel');
    if (!nav || !trigger || !panel) throw new Error('缺节点');
    mockRect(nav, 100, 12, 800, 52);
    mockRect(trigger, 180, 22, 40, 32);
    mockRect(panel, 0, 0, 440, 300);

    trigger.click();
    await tick();
    await tick();
    expect(panel.hidden).toBe(false);
    // desired = (180 + 20 − 100) − 220 = −120 → clamp 8
    expect(panel.style.left).toBe('8px');
  });

  it('更多弹层：尽量居中于触发按钮（视口宽足够时不贴边）', async () => {
    const { handle } = mount();
    const root = handle.root;
    const nav = root.querySelector<HTMLElement>('.pt-nav');
    const more = root.querySelector<HTMLElement>('.pt-more');
    const panel = root.querySelector<HTMLElement>('#pt-more-panel');
    if (!nav || !more || !panel) throw new Error('缺节点');
    mockRect(nav, 100, 12, 800, 52);
    mockRect(more, 760, 22, 40, 32);
    mockRect(panel, 0, 0, 240, 120);

    // 默认 jsdom 宿主宽 1024 → compact（4 项溢出）→ 打开成功
    more.click();
    await tick();
    await tick();
    expect(panel.hidden).toBe(false);
    // desired = (760 + 20 − 100) − 120 = 560；max = 1024 − 100 − 240 − 8 = 676 → 560（居中）
    expect(panel.style.left).toBe('560px');
  });

  it('滚动时不改顶栏材质：无 scroll 监听、host 无 data-scrolling 属性', async () => {
    const { handle } = mount();
    expect(handle.host.dataset.scrolling).toBeUndefined();
    window.dispatchEvent(new Event('scroll'));
    expect(handle.host.dataset.scrolling).toBeUndefined();
    await sleep(160);
    expect(handle.host.dataset.scrolling).toBeUndefined();
  });

  it('创作中心链接无下划线（.pt-create text-decoration: none）；回退块覆盖 .pt-nav::before', () => {
    expect(topbarBlock('.pt-create')).toContain('text-decoration: none;');
    expect(TOPBAR_CSS).toContain(
      '@media (prefers-reduced-transparency: reduce) {\n  .pt-nav::before,',
    );
    expect(TOPBAR_CSS).toContain(
      '@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {\n  .pt-nav::before,',
    );
  });

  it('新 hover 浮层样式类齐全（分组 / 订阅 / 直播条 / 缩略图 / 作者）', () => {
    for (const cls of [
      '.pt-hp-header',
      '.pt-hp-live',
      '.pt-hp-tip',
      '.pt-hp-section',
      '.pt-hp-match-item',
      '.pt-hp-sub',
      '.pt-hp-history__thumb',
      '.pt-hp-fav__author',
      '.pt-hp-feed__cover',
    ]) {
      expect(TOPBAR_CSS, `缺样式：${cls}`).toContain(cls);
    }
  });

  it('滚动条：Showcase 同款（透明轨道 + 8px 圆角 thumb outline 色，hover text-tertiary）', () => {
    for (const target of [
      '.pt-popover',
      '.pt-hoverpop',
      '.pt-search-panel',
      '.pt-hp-favfolders',
      '.pt-hp-favvideos',
    ]) {
      expect(TOPBAR_CSS).toContain(`${target}::-webkit-scrollbar`);
      expect(TOPBAR_CSS).toContain(`${target}::-webkit-scrollbar-thumb`);
      expect(TOPBAR_CSS).toContain(`${target}::-webkit-scrollbar-track`);
    }
    expect(TOPBAR_CSS).toContain('scrollbar-color: var(--mui-color-outline) transparent;');
    expect(TOPBAR_CSS).toContain('width: 8px;\n  height: 8px;');
    expect(TOPBAR_CSS).toContain(
      'background: var(--mui-color-outline);\n  border-radius: var(--mui-radius-full);',
    );
    expect(TOPBAR_CSS).toContain('background: var(--mui-color-text-tertiary);');
  });

  it('分区弹窗：快捷入口缺「直播」时用 data.nav.live 补在首位（顶栏已无直播链接，ADR 0061）', () => {
    const { handle } = mount({
      quickLinks: FALLBACK_TOPBAR_DATA.quickLinks.filter((item) => item.text !== '直播'),
    });
    const quick = Array.from(
      handle.root.querySelectorAll<HTMLAnchorElement>(
        '#pt-cat-panel .pt-cat__group:last-child .pt-cat__item',
      ),
    );
    expect(quick[0]?.textContent).toBe('直播');
    expect(quick[0]?.getAttribute('href')).toBe('//live.bilibili.com');
    handle.destroy();
  });

  it('Pluma 面板入口：面板未就绪不渲染；就绪后渲染并随 open/update 属性切激活态与小圆点', async () => {
    const { handle } = mount();
    const root = handle.root;
    expect(root.querySelector('.pt-pluma')).toBeNull();

    document.documentElement.setAttribute(PANEL_READY_ATTR, 'true');
    await tick();
    const button = root.querySelector<HTMLButtonElement>('.pt-pluma');
    expect(button).not.toBeNull();
    expect(button?.getAttribute('aria-label')).toBe('打开 Pluma 面板');
    expect(button?.getAttribute('aria-expanded')).toBe('false');
    expect(button?.querySelector('.pt-dot')).toBeNull();

    document.documentElement.setAttribute(PANEL_UPDATE_ATTR, '');
    await tick();
    expect(root.querySelector('.pt-pluma')?.getAttribute('aria-label')).toBe(
      '打开 Pluma 面板（有新版本）',
    );
    expect(root.querySelector('.pt-pluma .pt-dot')).not.toBeNull();

    document.documentElement.setAttribute(PANEL_OPEN_ATTR, 'true');
    await tick();
    expect(root.querySelector('.pt-pluma')?.getAttribute('aria-expanded')).toBe('true');
    expect(root.querySelector('.pt-pluma')?.getAttribute('aria-label')).toBe('收起 Pluma 面板');
    expect(root.querySelector('.pt-pluma .pt-dot')).toBeNull();
    handle.destroy();
  });

  it('Pluma 按钮点击派发 panel-toggle 事件；收到 panel-closed 后把焦点还给按钮', async () => {
    document.documentElement.setAttribute(PANEL_READY_ATTR, 'true');
    const { handle } = mount();
    const root = handle.root;
    const toggles: number[] = [];
    const onToggle = (): void => {
      toggles.push(1);
    };
    document.addEventListener(PANEL_TOGGLE_EVENT, onToggle);
    try {
      const button = root.querySelector<HTMLButtonElement>('.pt-pluma');
      button?.click();
      expect(toggles.length).toBe(1);
      button?.focus();
      document.dispatchEvent(new CustomEvent(PANEL_CLOSED_EVENT));
      expect(root.activeElement).toBe(button);
    } finally {
      document.removeEventListener(PANEL_TOGGLE_EVENT, onToggle);
      handle.destroy();
    }
  });

  it('收藏 / 头像点击走隐藏原站锚点的实时 href（首读兜底根地址也能跳到正确页面）', () => {
    document.body.innerHTML =
      '<div class="right-entry">' +
      '<div class="favorite-entry"><a class="right-entry__item-trigger" href="//space.bilibili.com/411257962/favlist">收藏</a></div>' + // secrets-ok: public page snapshot fixture, not a credential
      '<a class="header-entry-mini" href="//space.bilibili.com/411257962">avatar</a>' + // secrets-ok: public page snapshot fixture, not a credential
      '</div>';
    const { handle, navigate } = mount({
      entries: { ...FALLBACK_TOPBAR_DATA.entries, fav: '//space.bilibili.com/' },
      avatar: { href: '//space.bilibili.com/', src: null },
    });
    const fav = handle.root.querySelector<HTMLAnchorElement>('[data-entry="fav"]');
    const avatar = handle.root.querySelector<HTMLAnchorElement>('[data-entry="avatar"]');
    if (!fav || !avatar) throw new Error('缺入口');

    const favClick = new MouseEvent('click', { bubbles: true, cancelable: true });
    fav.dispatchEvent(favClick);
    expect(favClick.defaultPrevented).toBe(true);
    expect(navigate).toHaveBeenCalledWith('//space.bilibili.com/411257962/favlist'); // secrets-ok: public page snapshot fixture, not a credential

    const avatarClick = new MouseEvent('click', { bubbles: true, cancelable: true });
    avatar.dispatchEvent(avatarClick);
    expect(avatarClick.defaultPrevented).toBe(true);
    expect(navigate).toHaveBeenCalledWith('//space.bilibili.com/411257962'); // secrets-ok: public page snapshot fixture, not a credential
    handle.destroy();
  });
});

describe('ADR 0076：搜索框预填与 setData 不清空输入', () => {
  it('initialSearch 预填搜索框；setData（header 数据补读）不清空已预填 / 正在输入的内容', async () => {
    const handle = createTopbar({
      doc: document,
      tokensCss: TOKENS_CSS,
      muiTokensCss: MUI_TOKENS_CSS,
      kitCss: '',
      data: makeData(),
      navigate: vi.fn(),
      initialSearch: '极客湾Geekerwan',
    });
    const input = handle.root.querySelector<HTMLInputElement>('.pt-search__input');
    expect(input?.value).toBe('极客湾Geekerwan');

    // header 数据异步补读（setData）不应把搜索框内容清空（旧实现清空 searchQuery）
    handle.setData(makeData({ searchPlaceholder: '新占位' }));
    await tick();
    expect(handle.root.querySelector<HTMLInputElement>('.pt-search__input')?.value).toBe(
      '极客湾Geekerwan',
    );

    // 用户正在输入时 setData 同样不清空
    const input2 = handle.root.querySelector<HTMLInputElement>('.pt-search__input')!;
    input2.value = 'win';
    input2.dispatchEvent(new Event('input', { bubbles: true }));
    await tick();
    handle.setData(makeData({ searchPlaceholder: '再换占位' }));
    await tick();
    expect(handle.root.querySelector<HTMLInputElement>('.pt-search__input')?.value).toBe('win');
    handle.destroy();
  });
});
