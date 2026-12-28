// @vitest-environment jsdom

/**
 * 顶栏数据读取（`readTopbarData` / `safeHref` / 档位常量）单测。
 *
 * 覆盖：
 * - 实测 DOM 片段 → 6 导航 href、7 入口 href（含消息子项干扰）、头像、placeholder、
 *   21+18 分区、6 快捷、热门、未读点；
 * - 空文档 → 全部兜底（21+18+6 常量）；
 * - 非法 href（`javascript:` / `data:` / 空白）被拒回落；
 * - `resolveNavTier` 四档边界与 `NAV_VISIBLE`。
 */

import { describe, expect, it } from 'vitest';

import {
  FALLBACK_TOPBAR_DATA,
  NAV_VISIBLE,
  readTopbarData,
  resolveNavTier,
  safeHref,
} from '../../../../src/content/home-beautify/topbar-data';

const LEFT_ITEMS: readonly [string, string][] = [
  ['首页', '//www.bilibili.com'],
  ['番剧', '//www.bilibili.com/anime/'],
  ['直播', '//live.bilibili.com'],
  ['游戏中心', '//game.bilibili.com/platform'],
  ['会员购', '//show.bilibili.com/platform/home.html?msource=pc_web'],
  ['漫画', '//manga.bilibili.com?from=bill_top_mnav'],
  ['赛事', '//www.bilibili.com/match/home/'],
  ['三国志', 'https://b23.tv/wEaZAnQ'],
  ['看跨晚看跨晚', 'https://www.bilibili.com/blackboard/era/hCrjxEha0DXuimUb.html'],
  ['下载客户端', '//app.bilibili.com/'],
];

const RIGHT_ITEMS: readonly [string, string][] = [
  ['大会员', '//account.bilibili.com/big'],
  ['消息', '//message.bilibili.com'],
  ['回复我的', '//message.bilibili.com/#/reply'],
  ['@我的', '//message.bilibili.com/#/at'],
  ['收到的赞', '//message.bilibili.com/#/love'],
  ['系统消息', '//message.bilibili.com/#/system'],
  ['我的消息', '//message.bilibili.com/#/whisper'],
  ['动态', '//t.bilibili.com/'],
  ['收藏', '//space.bilibili.com/411257962/favlist'], // secrets-ok: public page snapshot fixture, not a credential
  ['历史', '//www.bilibili.com/history'],
  ['创作中心', '//member.bilibili.com/platform/home'],
  ['投稿', '//member.bilibili.com/platform/upload/video/frame'],
];

const QUICK_ITEMS: readonly [string, string][] = [
  ['专栏', '//www.bilibili.com/read/home/'],
  ['直播', '//live.bilibili.com'],
  ['活动', '//www.bilibili.com/blackboard/era/reward-activity-list-page.html#/list'],
  ['课堂', '//www.bilibili.com/cheese/?csource=common_hp_channelclass_icon'],
  ['社区中心', '//www.bilibili.com/blackboard/activity-5zJxM3spoS.html'],
  ['新歌热榜', '//music.bilibili.com/pc/music-center/'],
];

/** 构造实测形状的 header DOM（可见性用 data-visible 注入，绕开 jsdom 无布局） */
function setupFixtureDom(): void {
  const visibleChannels = FALLBACK_TOPBAR_DATA.channels.map((item, i) => ({
    text: item.text,
    href: i === 0 ? '//www.bilibili.com/anime/?dom=1' : item.href,
  }));
  const hiddenChannels = FALLBACK_TOPBAR_DATA.channelsMore;

  const leftHtml = LEFT_ITEMS.map(
    ([text, href]) => `<a href="${href}"><span>${text}</span></a>`,
  ).join('');

  const rightHtml = [
    '<a class="header-entry-avatar" href="//space.bilibili.com/411257962"><img src="//i0.hdslb.com/bfs/face.jpg"></a>', // secrets-ok: public page snapshot fixture, not a credential
    `<div class="right-entry__item"><a href="//account.bilibili.com/big">大会员</a></div>`,
    `<div class="right-entry__item"><a href="//message.bilibili.com">消息</a><span class="num">3</span></div>`,
    '<a href="//message.bilibili.com/#/reply">回复我的</a>',
    '<a href="//message.bilibili.com/#/at">@我的</a>',
    '<div class="right-entry__item"><a href="//t.bilibili.com/">动态</a><span class="red-num"> </span></div>',
    `<a href="//space.bilibili.com/411257962/favlist">收藏</a>`, // secrets-ok: public page snapshot fixture, not a credential
    `<a href="//www.bilibili.com/history">历史</a>`,
    `<a href="//member.bilibili.com/platform/home">创作中心</a>`,
    `<a href="//member.bilibili.com/platform/upload/video/frame">投稿</a>`,
  ].join('');
  // 其余右入口（去重后补齐）——保留 RIGHT_ITEMS 中未手写的项
  const extraRight = RIGHT_ITEMS.filter(
    ([text]) =>
      !['大会员', '消息', '动态', '收藏', '历史', '创作中心', '投稿'].includes(text) &&
      !text.startsWith('@'),
  )
    .slice(0, 1)
    .map(([text, href]) => `<a href="${href}">${text}</a>`)
    .join('');

  const channelHtml = [
    ...visibleChannels.map(
      (c) => `<a class="channel-link" data-visible="1" href="${c.href}">${c.text}</a>`,
    ),
    ...hiddenChannels.map(
      (c) => `<a class="channel-link" data-visible="0" href="${c.href}">${c.text}</a>`,
    ),
    '<a class="channel-link" data-visible="1">更多</a>',
  ].join('');

  const quickHtml = QUICK_ITEMS.map(
    ([text, href], i) =>
      `<a class="channel-link__right" href="${i === 0 ? '//www.bilibili.com/read/home/?dom=1' : href}">${text}</a>`,
  ).join('');

  document.body.innerHTML = [
    '<div class="bili-header">',
    `<div class="left-entry">${leftHtml}</div>`,
    `<div class="right-entry">${rightHtml}${extraRight}</div>`,
    '<div class="center-search-container"><input placeholder="利维坦mY"></div>',
    '<div class="bili-header__channel">',
    `<div class="channel-items__left">${channelHtml}</div>`,
    `<div class="channel-items__right">${quickHtml}</div>`,
    '<div class="channel-icons">',
    '<a class="channel-icons__item" href="//t.bilibili.com">动态</a>',
    '<a class="channel-icons__item" href="//www.bilibili.com/v/popular/all?dom=1">热门</a>',
    '</div>',
    '</div>',
    '</div>',
  ].join('');
}

const isVisibleByAttr = (el: Element): boolean => el.getAttribute('data-visible') === '1';

describe('readTopbarData：从原 header DOM 读取', () => {
  it('导航 / 入口 / 头像 / placeholder / 分区 / 快捷 / 热门 / 未读', () => {
    setupFixtureDom();
    const data = readTopbarData(document, { isVisible: isVisibleByAttr });

    expect(data.nav).toEqual({
      home: '//www.bilibili.com',
      live: '//live.bilibili.com',
      game: '//game.bilibili.com/platform',
      mall: '//show.bilibili.com/platform/home.html?msource=pc_web',
      comic: '//manga.bilibili.com?from=bill_top_mnav',
      esports: '//www.bilibili.com/match/home/',
    });
    expect(data.entries).toEqual({
      vip: '//account.bilibili.com/big',
      msg: '//message.bilibili.com',
      dynamic: '//t.bilibili.com/',
      fav: '//space.bilibili.com/411257962/favlist', // secrets-ok: public page snapshot fixture, not a credential
      history: '//www.bilibili.com/history',
      create: '//member.bilibili.com/platform/home',
      submit: '//member.bilibili.com/platform/upload/video/frame',
    });
    expect(data.avatar).toEqual({
      href: '//space.bilibili.com/411257962', // secrets-ok: public page snapshot fixture, not a credential
      src: '//i0.hdslb.com/bfs/face.jpg',
    });
    expect(data.searchPlaceholder).toBe('利维坦mY');

    expect(data.channels.length).toBe(21);
    expect(data.channels[0]).toEqual({
      text: '番剧',
      href: '//www.bilibili.com/anime/?dom=1',
    });
    expect(data.channels[20]?.text).toBe('体育运动');
    expect(data.channelsMore.length).toBe(18);
    expect(data.channelsMore[0]?.text).toBe('动物');
    expect(data.channelsMore[17]?.text).toBe('视频播客');

    expect(data.quickLinks.length).toBe(6);
    expect(data.quickLinks[0]).toEqual({
      text: '专栏',
      href: '//www.bilibili.com/read/home/?dom=1',
    });
    expect(data.quickLinks[5]?.text).toBe('新歌热榜');

    expect(data.hot).toEqual({ text: '热门', href: '//www.bilibili.com/v/popular/all?dom=1' });
    expect(data.msgUnread).toBe(true);
    expect(data.dynamicUnread).toBe(false);
  });

  it('消息 / 动态未读点：非空 .num / .red-num → true', () => {
    document.body.innerHTML = [
      '<div class="right-entry">',
      '<div class="right-entry__item"><a href="//message.bilibili.com">消息</a><span class="red-num">1</span></div>',
      '<div class="right-entry__item"><a href="//t.bilibili.com/">动态</a><span class="num">2</span></div>',
      '</div>',
    ].join('');
    const data = readTopbarData(document);
    expect(data.msgUnread).toBe(true);
    expect(data.dynamicUnread).toBe(true);
  });

  it('消息 / 动态未读点：.red-point（纯红点、无文本，B站 红点模式 / 动态 firstTime）也算未读', () => {
    document.body.innerHTML = [
      '<div class="right-entry">',
      '<div class="right-entry__item"><a href="//message.bilibili.com">消息</a><div class="red-point"></div></div>',
      '<div class="right-entry__item"><a href="//t.bilibili.com/">动态</a><div class="red-point"></div></div>',
      '</div>',
    ].join('');
    const data = readTopbarData(document);
    expect(data.msgUnread).toBe(true);
    expect(data.dynamicUnread).toBe(true);
  });

  it('精确文本匹配：不会把「番剧 / 三国志 / 跨晚 / 下载客户端」当导航，也不会把消息子项当入口', () => {
    setupFixtureDom();
    const data = readTopbarData(document, { isVisible: isVisibleByAttr });
    // 番剧不在 nav 六项里；赛事只匹配「赛事」而非「看跨晚看跨晚」
    expect(data.nav.esports).toBe('//www.bilibili.com/match/home/');
    // 收藏命中精确「收藏」而不是消息子项
    expect(data.entries.fav).toBe('//space.bilibili.com/411257962/favlist'); // secrets-ok: public page snapshot fixture, not a credential
    // 头像候选不是 favlist 链接
    expect(data.avatar.href).toBe('//space.bilibili.com/411257962'); // secrets-ok: public page snapshot fixture, not a credential
  });

  it('悬停浮层（.v-popover）里的同名链接 / 头像链接不顶掉入口与头像 href（ADR 0076）', () => {
    document.body.innerHTML = [
      '<div class="right-entry">',
      '<div class="v-popover">',
      '<a href="//space.bilibili.com/999/dynamic">动态</a>',
      '<a href="//space.bilibili.com/999"><img src="//i0.hdslb.com/popover-face.jpg"></a>',
      '</div>',
      '<a class="header-entry-avatar" href="//space.bilibili.com/123"><img src="//i0.hdslb.com/face.jpg"></a>',
      '<a href="//t.bilibili.com/">动态</a>',
      '<a href="//space.bilibili.com/123/favlist">收藏</a>',
      '</div>',
    ].join('');
    const data = readTopbarData(document);
    expect(data.entries.dynamic).toBe('//t.bilibili.com/');
    expect(data.avatar.href).toBe('//space.bilibili.com/123');
    expect(data.avatar.src).toBe('//i0.hdslb.com/face.jpg');
  });
});

describe('readTopbarData：缺失时全部兜底', () => {
  it('空文档 → 与 FALLBACK_TOPBAR_DATA 一致（21 + 18 + 6）', () => {
    document.body.innerHTML = '';
    const data = readTopbarData(document);
    expect(data).toEqual(FALLBACK_TOPBAR_DATA);
    expect(data.channels.length).toBe(21);
    expect(data.channelsMore.length).toBe(18);
    expect(data.quickLinks.length).toBe(6);
    expect(data.avatar).toEqual({ href: '//space.bilibili.com/', src: null });
    expect(data.searchPlaceholder).toBe('搜索视频、番剧、UP主');
    expect(data.hot).toEqual({ text: '热门', href: '//www.bilibili.com/v/popular/all' });
    expect(data.msgUnread).toBe(false);
    expect(data.dynamicUnread).toBe(false);
  });

  it('分区全部不可见（rect 0）→ 回落 21+18 静态兜底表', () => {
    document.body.innerHTML = [
      '<div class="channel-items__left">',
      '<a class="channel-link" data-visible="0" href="//www.bilibili.com/anime/">番剧</a>',
      '<a class="channel-link" data-visible="0" href="//www.bilibili.com/c/animal/">动物</a>',
      '</div>',
    ].join('');
    const data = readTopbarData(document, { isVisible: isVisibleByAttr });
    expect(data.channels.length).toBe(21);
    expect(data.channelsMore.length).toBe(18);
  });
});

describe('safeHref：白名单与非法 href 回落', () => {
  it('接受 https / http / // / /', () => {
    expect(safeHref('https://example.com/a', '//fb')).toBe('https://example.com/a');
    expect(safeHref('http://example.com/a', '//fb')).toBe('http://example.com/a');
    expect(safeHref('//www.bilibili.com/anime/', '//fb')).toBe('//www.bilibili.com/anime/');
    expect(safeHref('/match/home/', '//fb')).toBe('/match/home/');
  });

  it.each([
    ['javascript:', 'javascript:alert(1)'],
    ['data:', 'data:text/html,<script>1</script>'],
    ['vbscript:', 'vbscript:msgbox(1)'],
    ['相对路径（无前导斜杠）', 'anime/'],
    ['空白', '   '],
    ['含空格', '//a b.com'],
    ['含换行', '//a.com\nfoo'],
    ['非字符串', 42],
    ['null', null],
    ['undefined', undefined],
  ])('拒绝 %s → 回落 fallback', (_label, href) => {
    expect(safeHref(href, '//fallback')).toBe('//fallback');
  });

  it('DOM 里的 javascript: href 全部被拒并回落', () => {
    document.body.innerHTML = [
      '<div class="left-entry"><a href="javascript:alert(1)">首页</a></div>',
      '<div class="right-entry">',
      '<a class="header-entry-avatar" href="javascript:alert(1)"><img src="javascript:alert(2)"></a>',
      '<a href="data:text/html,x">收藏</a>',
      '</div>',
      '<div class="channel-items__left">',
      '<a class="channel-link" data-visible="1" href="javascript:void(0)">番剧</a>',
      '</div>',
      '<div class="channel-items__right">',
      '<a class="channel-link__right" href="javascript:void(0)">专栏</a>',
      '</div>',
      '<div class="channel-icons">',
      '<a class="channel-icons__item" href="javascript:void(0)">热门</a>',
      '</div>',
    ].join('');
    const data = readTopbarData(document, { isVisible: isVisibleByAttr });
    expect(data.nav.home).toBe('//www.bilibili.com');
    expect(data.entries.fav).toBe('//space.bilibili.com/');
    expect(data.avatar.href).toBe('//space.bilibili.com/');
    expect(data.avatar.src).toBeNull();
    expect(data.channels[0]?.href).toBe('//www.bilibili.com');
    expect(data.quickLinks[0]?.href).toBe('//www.bilibili.com');
    expect(data.hot?.href).toBe('//www.bilibili.com/v/popular/all');
  });
});

describe('readTopbarData：头像懒加载 data-src（首页偶发占位图标修复）', () => {
  it('头像 img 只有 data-src（src 为空）→ 仍能读到真实头像', () => {
    document.body.innerHTML =
      '<div class="right-entry">' +
      '<a class="header-entry-avatar" href="//space.bilibili.com/411257962">' + // secrets-ok: public page snapshot fixture, not a credential
      '<img class="bili-avatar-img bili-avatar-face" data-src="//i0.hdslb.com/face@240w.webp">' +
      '<img class="bili-avatar-img" data-src="//i0.hdslb.com/pendant.png">' +
      '</a></div>';
    const data = readTopbarData(document);
    expect(data.avatar.href).toBe('//space.bilibili.com/411257962'); // secrets-ok: public page snapshot fixture, not a credential
    expect(data.avatar.src).toBe('//i0.hdslb.com/face@240w.webp');
  });
});

describe('readTopbarData：动态首页 mini 顶栏（t.bilibili.com，ADR 0062）', () => {
  it('从 `.bili-header--mini` 读取导航 / 入口 / 头像 / 搜索占位；分区回落静态兜底表', () => {
    document.body.innerHTML =
      '<div id="bili-header-container"><div class="bili-header bili-header--mini bili-header--fixed">' +
      '<div class="bili-header__bar">' +
      '<div class="left-entry"><div class="left-entry-main">' +
      '<a href="//www.bilibili.com">首页</a>' +
      '<a href="//www.bilibili.com/anime/">番剧</a>' +
      '<a href="//live.bilibili.com">直播</a>' +
      '<a href="//game.bilibili.com/platform">游戏中心</a>' +
      '<a href="//show.bilibili.com/platform/home.html?msource=pc_web">会员购</a>' +
      '<a href="//manga.bilibili.com?from=bill_top_mnav">漫画</a>' +
      '<a href="//www.bilibili.com/match/home/">赛事</a>' +
      '<a href="//app.bilibili.com/">下载客户端</a>' +
      '</div></div>' +
      '<div class="center-search-container"><div class="center-search__bar"><form>' +
      '<input class="nav-search-input" placeholder="A子如是说">' +
      '</form></div></div>' +
      '<div class="right-entry"><div class="right-entry__main">' +
      '<a href="//account.bilibili.com/big">大会员</a>' +
      '<a href="//message.bilibili.com"><span class="num">2</span>消息</a>' +
      '<a href="//t.bilibili.com/">动态</a>' +
      '<a href="//space.bilibili.com/411257962/favlist">收藏</a>' + // secrets-ok: public page snapshot fixture, not a credential
      '<a href="//www.bilibili.com/history">历史</a>' +
      '<a href="//member.bilibili.com/platform/home">创作中心</a>' +
      '<a href="//member.bilibili.com/platform/upload/video/frame">投稿</a>' +
      '<div class="header-avatar-wrap"><a class="header-entry-mini" href="//space.bilibili.com/411257962">' + // secrets-ok: public page snapshot fixture, not a credential
      '<picture><img src="//i0.hdslb.com/face@120w.jpg"></picture>' +
      '</a></div>' +
      '</div></div>' +
      '</div></div></div>';
    const data = readTopbarData(document);
    expect(data.nav.home).toBe('//www.bilibili.com');
    expect(data.nav.live).toBe('//live.bilibili.com');
    expect(data.nav.game).toBe('//game.bilibili.com/platform');
    expect(data.nav.mall).toBe('//show.bilibili.com/platform/home.html?msource=pc_web');
    expect(data.nav.comic).toBe('//manga.bilibili.com?from=bill_top_mnav');
    expect(data.nav.esports).toBe('//www.bilibili.com/match/home/');
    expect(data.entries.vip).toBe('//account.bilibili.com/big');
    expect(data.entries.msg).toBe('//message.bilibili.com');
    expect(data.entries.dynamic).toBe('//t.bilibili.com/');
    expect(data.entries.fav).toBe('//space.bilibili.com/411257962/favlist'); // secrets-ok: public page snapshot fixture, not a credential
    expect(data.entries.history).toBe('//www.bilibili.com/history');
    expect(data.entries.create).toBe('//member.bilibili.com/platform/home');
    expect(data.entries.submit).toBe('//member.bilibili.com/platform/upload/video/frame');
    expect(data.msgUnread).toBe(true);
    expect(data.avatar.href).toBe('//space.bilibili.com/411257962'); // secrets-ok: public page snapshot fixture, not a credential
    expect(data.avatar.src).toBe('//i0.hdslb.com/face@120w.jpg');
    expect(data.searchPlaceholder).toBe('A子如是说');
    // mini 顶栏没有频道栏 → 分区回落静态兜底表（21 + 18）
    expect(data.channels.length).toBe(21);
    expect(data.channelsMore.length).toBe(18);
  });
});

describe('档位常量：resolveNavTier / NAV_VISIBLE', () => {
  it.each([
    [1920, 'wide'],
    [1116, 'wide'],
    [1115, 'compact'],
    [956, 'compact'],
    [955, 'narrow'],
    [672, 'narrow'],
    [671, 'tiny'],
    [0, 'tiny'],
    [Number.NaN, 'tiny'],
  ] as const)('%s → %s', (width, tier) => {
    expect(resolveNavTier(width)).toBe(tier);
  });

  it('NAV_VISIBLE：wide 6 / compact 2 / narrow 2 / tiny 1（仅分区）；「直播」不在任何档位的顶栏链接里', () => {
    expect(NAV_VISIBLE.wide).toEqual(['home', 'category', 'game', 'mall', 'comic', 'esports']);
    expect(NAV_VISIBLE.compact).toEqual(['home', 'category']);
    expect(NAV_VISIBLE.narrow).toEqual(['home', 'category']);
    expect(NAV_VISIBLE.tiny).toEqual(['category']);
    for (const tier of ['wide', 'compact', 'narrow', 'tiny'] as const) {
      expect(NAV_VISIBLE[tier]).not.toContain('live');
    }
  });
});

describe('默认可见性（ADR 0071）：按计算样式判定，header 被隐藏也能区分分区', () => {
  it('祖先 display:none 时，子分区按自身 display 区分可见 / 隐藏（不再退回全兜底）', () => {
    document.body.innerHTML =
      '<div class="bili-header" style="display:none">' +
      '<div class="channel-items__left">' +
      '<a class="channel-link" href="//www.bilibili.com/anime/">番剧</a>' +
      '<a class="channel-link" href="//www.bilibili.com/c/car" style="display:none">汽车</a>' +
      '</div></div>';

    const data = readTopbarData(document);
    expect(data.channels.map((c) => c.text)).toEqual(['番剧']);
    expect(data.channelsMore.map((c) => c.text)).toEqual(['汽车']);
  });
});
