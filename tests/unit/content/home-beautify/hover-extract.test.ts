// @vitest-environment jsdom

/**
 * `hover-extract`（`src/content/home-beautify/hover-extract.ts`）单测。
 *
 * fixture 按 `.tmp/home-beautify-v3/probe/vpop-dump.parsed.json` 的真实类名裁剪（10 个 `.v-popover`）：
 * 消息 5 链接 / 投稿 3 链接 / 游戏 banner+list / 漫画 / 赛事 / 动态 / 收藏 folders+items / 历史 tabs+items /
 * 大会员 privileges / 头像 stats+links。
 *
 * 守什么：每个入口的模型字段、`safeHref` 拒绝 `javascript:`、空/畸形 DOM → null、`genericListFromVpop` 兜底、
 * `fallbackModel` 每 key 非空。
 *
 * 反向验证：让 extract 对空 DOM 返回非 null（乱返回值）→「空 DOM → null」必红。
 */
import { describe, expect, it } from 'vitest';

import {
  extractHoverPanel,
  fallbackModel,
  genericListFromVpop,
  HOVER_FALLBACK_LINKS,
  safeImgSrc,
} from '../../../../src/content/home-beautify/hover-extract';
import {
  HOVER_KEYS,
  isEmptyHoverModel,
  isHoverModelReady,
} from '../../../../src/content/home-beautify/hover-model';

function vpop(html: string): Element {
  const el = document.createElement('div');
  el.className = 'v-popover';
  el.innerHTML = html;
  return el;
}

describe('消息 / 投稿（linkList）', () => {
  it('消息：5 个 .message-inner-list__item → linkList 5 条（href 保留 // 相对协议）', () => {
    const el = vpop(
      [
        '<div class="message-entry-popover"><div class="message-inner-list">',
        '<a class="message-inner-list__item" href="//message.bilibili.com/#/reply">回复我的</a>',
        '<a class="message-inner-list__item" href="//message.bilibili.com/#/at">@我的</a>',
        '<a class="message-inner-list__item" href="//message.bilibili.com/#/love">收到的赞</a>',
        '<a class="message-inner-list__item" href="//message.bilibili.com/#/system">系统消息</a>',
        '<a class="message-inner-list__item" href="//message.bilibili.com/#/whisper">我的消息</a>',
        '</div></div>',
      ].join(''),
    );
    const model = extractHoverPanel('msg', el);
    expect(model?.kind).toBe('linkList');
    if (model?.kind !== 'linkList') throw new Error('kind');
    expect(model.items).toHaveLength(5);
    expect(model.items[0]).toEqual({ text: '回复我的', href: '//message.bilibili.com/#/reply' });
    expect(model.items[4]?.text).toBe('我的消息');
  });

  it('投稿：3 个 a.upload-item → linkList（文字取 .item-title）', () => {
    const el = vpop(
      [
        '<div class="upload-panel-popover"><div class="upload-item-row">',
        '<a class="upload-item" href="//member.bilibili.com/platform/upload/text/apply"><div class="item-title">专栏投稿</div></a>',
        '<a class="upload-item" href="//member.bilibili.com/platform/upload/video/frame"><div class="item-title">视频投稿</div></a>',
        '<a class="upload-item" href="//member.bilibili.com/platform/upload-manager/article"><div class="item-title">投稿管理</div></a>',
        '</div></div>',
      ].join(''),
    );
    const model = extractHoverPanel('upload', el);
    if (model?.kind !== 'linkList') throw new Error('kind');
    expect(model.items.map((it) => it.text)).toEqual(['专栏投稿', '视频投稿', '投稿管理']);
    expect(model.items[1]?.href).toBe('//member.bilibili.com/platform/upload/video/frame');
  });

  it('javascript: / data: href 被 safeHref 拒 → 整组为空 → null', () => {
    const el = vpop(
      '<div class="message-inner-list"><a class="message-inner-list__item" href="javascript:alert(1)">x</a><a class="message-inner-list__item" href="data:text/html,x">y</a></div>',
    );
    expect(extractHoverPanel('msg', el)).toBeNull();
  });
});

describe('游戏 / 漫画 / 赛事（bannerList）', () => {
  it('游戏：.game-left 的 a → banners（标题 .game-left-banner-title + 图）；其余 a → list；.game-right-title → listTitle', () => {
    const el = vpop(
      [
        '<div class="game">',
        '<div class="game-left">',
        '<a href="https://game.bilibili.com/fgo/"><div class="game-left-banner-img"><img src="//i2.hdslb.com/bfs/game/a.jpg@460w"></div><div class="game-left-banner-title">命运-冠位指定</div></a>',
        '<div class="game-left-panel"><a class="game-left-panel-item" href="https://www.biligame.com/detail/?id=117664"><div class="game-left-panel-item-img"><img src="//i2.hdslb.com/bfs/game/b.png"></div>明日方舟</a></div>',
        '</div>',
        '<div class="game-right-title">新游预告</div>',
        '<a href="https://www.bilibili.com/blackboard/era/x.html">叙世沙</a>',
        '</div>',
      ].join(''),
    );
    const model = extractHoverPanel('game', el);
    if (model?.kind !== 'bannerList') throw new Error('kind');
    expect(model.banners.map((b) => b.title)).toEqual(['命运-冠位指定', '明日方舟']);
    expect(model.banners[0]?.href).toBe('https://game.bilibili.com/fgo/');
    expect(model.banners[0]?.img).toBe('//i2.hdslb.com/bfs/game/a.jpg@460w');
    expect(model.listTitle).toBe('新游预告');
    expect(model.list.map((it) => it.name)).toEqual(['叙世沙']);
  });

  it('漫画：.manga-left-item（title / background-image）→ banners；.manga-right-list-item → list', () => {
    const el = vpop(
      [
        '<div class="manga">',
        '<div class="manga-left">',
        '<a title="天官赐福" href="https://manga.bilibili.com/detail/mc26769" class="manga-left-item">',
        '<div class="manga-left-item-img" style="background-image: url(&quot;https://i0.hdslb.com/bfs/manga-static/a.png@272w&quot;);"></div>',
        '<div class="manga-left-item-title">天官赐福</div></a>',
        '</div>',
        '<div class="manga-right"><div class="manga-right-title">人气漫画</div>',
        '<div class="manga-right-list"><div title="不小心救了江湖公敌" class="manga-right-list-item">',
        '<a href="https://manga.bilibili.com/detail/mc27854"><span class="manga-right-list-item-index">1</span><span class="manga-right-list-item-text">不小心救了江湖公敌</span></a>',
        '</div></div></div>',
        '</div>',
      ].join(''),
    );
    const model = extractHoverPanel('manga', el);
    if (model?.kind !== 'bannerList') throw new Error('kind');
    expect(model.banners).toEqual([
      {
        title: '天官赐福',
        href: 'https://manga.bilibili.com/detail/mc26769',
        img: 'https://i0.hdslb.com/bfs/manga-static/a.png@272w',
      },
    ]);
    expect(model.listTitle).toBe('人气漫画');
    expect(model.list).toEqual([
      { name: '不小心救了江湖公敌', href: 'https://manga.bilibili.com/detail/mc27854', index: '1' },
    ]);
  });

  it('赛事：.match-left 的 a → banners（含图）；.match-right → list', () => {
    const el = vpop(
      [
        '<div class="match">',
        '<div class="match-left"><div class="match-left-top">',
        '<a class="big-banner" href="https://live.bilibili.com/55"><picture class="v-img"><img src="//i2.hdslb.com/bfs/activity-plat/a.jpg"></picture></a>',
        '</div><div class="match-left-bottom">',
        '<a class="small-banner" href="https://live.bilibili.com/6650029"><img src="//i2.hdslb.com/bfs/activity-plat/b.jpg"></a>',
        '</div></div>',
        '<div class="match-right"><a href="https://www.bilibili.com/v/game/match/singledata/38332?tab=2">2026极限之地亚洲公开赛看回放</a></div>',
        '</div>',
      ].join(''),
    );
    const model = extractHoverPanel('match', el);
    if (model?.kind !== 'bannerList') throw new Error('kind');
    expect(model.banners.map((b) => b.href)).toEqual([
      'https://live.bilibili.com/55',
      'https://live.bilibili.com/6650029',
    ]);
    expect(model.banners[0]?.img).toBe('//i2.hdslb.com/bfs/activity-plat/a.jpg');
    expect(model.list[0]?.name).toContain('2026极限之地亚洲公开赛');
  });
});

describe('动态（feedList）', () => {
  it('a[data-mod=top_right_bar_window_dynamic] → items（头像 data-src 兜底 / 用户名 / 标题 / 时间）', () => {
    const el = vpop(
      [
        '<div class="dynamic-panel-popover"><div class="dynamic-all">',
        '<a href="//www.bilibili.com/video/BV1oSUyz4EJN" data-mod="top_right_bar_window_dynamic">',
        '<div class="header-dynamic-list-item">',
        '<div class="header-dynamic-avatar"><div class="bili-avatar"><img data-src="//i2.hdslb.com/bfs/face/a.jpg" src="//i2.hdslb.com/bfs/face/a.jpg"></div></div>',
        '<div class="header-dynamic__box--center">',
        '<div class="user-name"><span>芝士华莱士</span></div>',
        '<div class="dynamic-info-content"><span class="title-text" title="显卡日报12月23日">显卡日报12月23日</span></div>',
        '<span class="publish-time">2小时前</span>',
        '</div></div></a>',
        '</div></div>',
      ].join(''),
    );
    const model = extractHoverPanel('dynamic', el);
    if (model?.kind !== 'feedList') throw new Error('kind');
    expect(model.items).toEqual([
      {
        avatar: '//i2.hdslb.com/bfs/face/a.jpg',
        name: '芝士华莱士',
        title: '显卡日报12月23日',
        time: '2小时前',
        href: '//www.bilibili.com/video/BV1oSUyz4EJN',
      },
    ]);
  });
});

describe('收藏（favPanel） / 历史（historyList）', () => {
  it('收藏：.tab-item → folders（title/num/active）；video 链接 → items（duration/title/cover）；全部收藏夹 → allHref', () => {
    const el = vpop(
      [
        '<div class="favorite-panel-popover">',
        '<div class="favorite-panel-popover__nav">',
        '<div class="tab-item tab-item--active"><span class="tab-item__title" title="默认收藏夹">默认收藏夹</span><span class="tab-item__num">11265</span></div>',
        '<div class="tab-item"><span class="tab-item__title" title="稍后再看">稍后再看</span><span class="tab-item__num">975</span></div>',
        '</div>',
        '<a href="//space.bilibili.com/411257962/favlist">全部收藏夹</a>', // secrets-ok: public page snapshot fixture, not a credential
        '<a href="//www.bilibili.com/video/BV18utM6jE2w/">',
        '<img src="//i2.hdslb.com/bfs/archive/a.jpg">',
        '<span class="duration">03:25</span><span class="title">Blender之MMD眼部追踪教程</span>',
        '</a>',
        '</div>',
      ].join(''),
    );
    const model = extractHoverPanel('fav', el);
    if (model?.kind !== 'favPanel') throw new Error('kind');
    expect(model.folders).toEqual([
      { name: '默认收藏夹', count: '11265', active: true, action: { type: 'favFolder', index: 0 } },
      { name: '稍后再看', count: '975', active: false, action: { type: 'favFolder', index: 1 } },
    ]);
    expect(model.items).toEqual([
      {
        title: 'Blender之MMD眼部追踪教程',
        href: '//www.bilibili.com/video/BV18utM6jE2w/',
        duration: '03:25',
        cover: '//i2.hdslb.com/bfs/archive/a.jpg',
      },
    ]);
    expect(model.allHref).toBe('//space.bilibili.com/411257962/favlist'); // secrets-ok: public page snapshot fixture, not a credential
    expect(model.allText).toBe('全部收藏夹');
  });

  it('历史：.header-tabs-panel__item → tabs；a.header-history-card → items（duration / title / up）', () => {
    const el = vpop(
      [
        '<div class="history-panel-popover">',
        '<div class="header-tabs-panel">',
        '<div class="header-tabs-panel__item header-tabs-panel__item--active">视频</div>',
        '<div class="header-tabs-panel__item">直播</div>',
        '<div class="header-tabs-panel__item">专栏</div>',
        '</div>',
        '<a href="//www.bilibili.com/video/BV1qdyczfEPu/?" class="header-history-card header-history-video">',
        '<div class="header-history-video__image"><img src="//i2.hdslb.com/bfs/archive/a.jpg"></div>',
        '<div class="header-history-video__duration">00:42/01:50</div>',
        '<div class="header-history-video__title">酒酒酒酒酒酒酒</div>',
        '<div class="header-history-video__up">某UP主</div>',
        '</a>',
        '</div>',
      ].join(''),
    );
    const model = extractHoverPanel('history', el);
    if (model?.kind !== 'historyList') throw new Error('kind');
    expect(model.tabs).toEqual(['视频', '直播', '专栏']);
    expect(model.activeTab).toBe(0);
    expect(model.items[0]).toEqual({
      title: '酒酒酒酒酒酒酒',
      href: '//www.bilibili.com/video/BV1qdyczfEPu/?',
      duration: '00:42/01:50',
      up: '某UP主',
      time: undefined,
      cover: '//i2.hdslb.com/bfs/archive/a.jpg',
    });
  });
});

describe('大会员（vipPanel） / 头像（accountPanel）', () => {
  it('大会员：a.big-vip-title + a.privilege-item → privileges；状态文本；其余链接 → links', () => {
    const el = vpop(
      [
        '<div class="vip-panel-popover"><div class="panel-v2"><div class="panel-v2-bottom">',
        '<a class="big-vip-title" href="//account.bilibili.com/big">大会员特权</a>',
        '<div class="privilege-list">',
        '<a class="privilege-item" href="//account.bilibili.com/big">热剧抢先看</a>',
        '<a class="privilege-item" href="//account.bilibili.com/big">4K超清画质</a>',
        '</div>',
        '<div class="panel-v2-bottom-right">您的大会员已过期</div>',
        '<a href="//account.bilibili.com/big">立即开通</a>',
        '</div></div></div>',
      ].join(''),
    );
    const model = extractHoverPanel('vip', el);
    if (model?.kind !== 'vipPanel') throw new Error('kind');
    expect(model.privileges.map((p) => p.label)).toEqual([
      '大会员特权',
      '热剧抢先看',
      '4K超清画质',
    ]);
    expect(model.statusText).toBe('您的大会员已过期');
    expect(model.links).toEqual([{ text: '立即开通', href: '//account.bilibili.com/big' }]);
  });

  it('大会员（P1 残余）：.btn-wrap > .btn-desc 状态文案 + .renew-btn/.btn-corner CTA 链接', () => {
    const el = vpop(
      [
        '<div class="vip-panel-popover"><div class="panel-v2"><div class="panel-v2-bottom">',
        '<div class="panel-v2-bottom-left">',
        '<a class="big-vip-title" href="//account.bilibili.com/big">大会员特权</a>',
        '<div class="privilege-list">',
        '<a class="privilege-item" href="//account.bilibili.com/big">热剧抢先看</a>',
        '<a class="privilege-item" href="//account.bilibili.com/big">4K超清画质</a>',
        '</div></div>',
        '<div class="panel-v2-bottom-right">',
        '<div class="pay-qrcode-wrap"><div class="qrcode-wrap"><div class="qrcode"></div></div><div class="pay-methods"></div></div>',
        '<div class="btn-wrap">',
        '<div class="btn-desc"><div class="btn-desc-title">您的大会员已过期</div><div class="btn-desc-content">立即开通继续享受大会员特权</div></div>',
        '<div class="renew-btn">成为大会员</div><div class="btn-corner">限时特惠</div>',
        '</div></div></div></div></div>',
      ].join(''),
    );
    const model = extractHoverPanel('vip', el);
    if (model?.kind !== 'vipPanel') throw new Error('kind');
    expect(model.privileges.map((p) => p.label)).toEqual([
      '大会员特权',
      '热剧抢先看',
      '4K超清画质',
    ]);
    expect(model.statusText).toBe('您的大会员已过期 · 立即开通继续享受大会员特权');
    expect(model.links).toEqual([
      { text: '成为大会员 限时特惠', href: '//account.bilibili.com/big' },
    ]);
  });

  it('大会员：.btn-wrap 内是 a[href] 时 CTA 取其 href（不合成）', () => {
    const el = vpop(
      [
        '<div class="vip-panel-popover"><div class="panel-v2"><div class="panel-v2-bottom">',
        '<a class="big-vip-title" href="//account.bilibili.com/big">大会员特权</a>',
        '<div class="panel-v2-bottom-right"><div class="btn-wrap">',
        '<div class="btn-desc"><div class="btn-desc-title">您的大会员已过期</div></div>',
        '<a class="renew-btn" href="//account.bilibili.com/big?from=popover">成为大会员</a>',
        '<div class="btn-corner">限时特惠</div>',
        '</div></div></div></div></div>',
      ].join(''),
    );
    const model = extractHoverPanel('vip', el);
    if (model?.kind !== 'vipPanel') throw new Error('kind');
    expect(model.statusText).toBe('您的大会员已过期');
    expect(model.links).toEqual([
      { text: '成为大会员 限时特惠', href: '//account.bilibili.com/big?from=popover' },
    ]);
  });

  it('头像：nickname / senior / big-avatar img / 统计（硬币 / 关注 / 粉丝 / 动态）与入口链接', () => {
    const el = vpop(
      [
        '<div class="avatar-popover"><div class="avatar-panel-popover">',
        '<a class="big-avatar"><img src="//i0.hdslb.com/bfs/face/a.jpg"></a>',
        '<a class="nickname-item" href="//space.bilibili.com/411257962">1290000</a>', // secrets-ok: public page snapshot fixture, not a credential
        '<span class="senior">硬核会员</span>',
        '<a href="//account.bilibili.com/site/coin">硬币:1234.4</a>',
        '<a href="//pay.bilibili.com/pay-v2-web/bcoin_index">B币:0.79</a>',
        '<a href="//space.bilibili.com/411257962/fans/follow">100关注</a>', // secrets-ok: public page snapshot fixture, not a credential
        '<a href="//space.bilibili.com/411257962/fans/fans">174粉丝</a>', // secrets-ok: public page snapshot fixture, not a credential
        '<a href="//space.bilibili.com/411257962/dynamic">46动态</a>', // secrets-ok: public page snapshot fixture, not a credential
        '<a href="https://account.bilibili.com/account/home">个人中心</a>',
        '<a href="https://member.bilibili.com/platform/upload-manager/article">投稿管理</a>',
        '</div></div>',
      ].join(''),
    );
    const model = extractHoverPanel('avatar', el);
    if (model?.kind !== 'accountPanel') throw new Error('kind');
    expect(model.name).toBe('1290000'); // secrets-ok: public page snapshot fixture, not a credential
    expect(model.badge).toBe('硬核会员');
    expect(model.avatar).toBe('//i0.hdslb.com/bfs/face/a.jpg');
    expect(model.stats).toEqual([
      { label: '硬币', value: '1234.4' },
      { label: 'B币', value: '0.79' },
      { label: '关注', value: '100' },
      { label: '粉丝', value: '174' },
      { label: '动态', value: '46' },
    ]);
    expect(model.links.map((l) => l.text)).toEqual(['个人中心', '投稿管理']);
  });
});

describe('畸形 DOM / 兜底', () => {
  it('空 / 畸形 v-popover → null（每个入口）', () => {
    const empty = vpop('<div>什么都没有</div>');
    for (const key of HOVER_KEYS) {
      expect(extractHoverPanel(key, empty), key).toBeNull();
    }
    expect(extractHoverPanel('game', null as unknown as Element)).toBeNull();
  });

  it('genericListFromVpop：取前 8 个非空文字 a[href]（按 href 去重）；无链接 → null', () => {
    const links = Array.from(
      { length: 10 },
      (_, i) => `<a href="//example.com/${i}">链接${i}</a>`,
    ).join('');
    const el = vpop(
      `<div>${links}<a href="//example.com/0">重复</a><a href="//example.com/empty"></a></div>`,
    );
    const model = genericListFromVpop(el);
    if (model?.kind !== 'linkList') throw new Error('kind');
    expect(model.items).toHaveLength(8);
    expect(model.items[0]).toEqual({ text: '链接0', href: '//example.com/0' });
    expect(genericListFromVpop(vpop('<div>no links</div>'))).toBeNull();
  });

  it('fallbackModel：10 个入口都有静态兜底（linkList / 非空 / 合法 href）', () => {
    for (const key of HOVER_KEYS) {
      const model = fallbackModel(key);
      expect(model.kind, key).toBe('linkList');
      if (model.kind !== 'linkList') continue;
      expect(model.items.length, key).toBeGreaterThan(0);
      for (const item of model.items) {
        expect(item.text.length, key).toBeGreaterThan(0);
        expect(item.href.startsWith('//'), `${key} ${item.href}`).toBe(true);
      }
      expect(isEmptyHoverModel(model), key).toBe(false);
    }
    expect(HOVER_FALLBACK_LINKS.msg.map((l) => l.text)).toEqual([
      '回复我的',
      '@我的',
      '收到的赞',
      '系统消息',
      '我的消息',
    ]);
    expect(HOVER_FALLBACK_LINKS.upload).toHaveLength(3);
  });

  it('isEmptyHoverModel：空模型判定', () => {
    expect(isEmptyHoverModel(null)).toBe(true);
    expect(isEmptyHoverModel({ kind: 'linkList', items: [] })).toBe(true);
    expect(isEmptyHoverModel({ kind: 'linkList', items: [{ text: 'a', href: '//a' }] })).toBe(
      false,
    );
    expect(isEmptyHoverModel({ kind: 'bannerList', banners: [], list: [] })).toBe(true);
    expect(isEmptyHoverModel({ kind: 'favPanel', folders: [], items: [] })).toBe(true);
    expect(isEmptyHoverModel({ kind: 'vipPanel', privileges: [], links: [] })).toBe(true);
    expect(isEmptyHoverModel({ kind: 'accountPanel', stats: [], links: [] })).toBe(true);
    // v3.1：动态浮层只有 header / live（条目未到时）也算非空 → 不被 generic linkList 抢先放行
    expect(
      isEmptyHoverModel({
        kind: 'feedList',
        items: [],
        header: { title: '正在直播', titleHref: 'https://t.bilibili.com' },
      }),
    ).toBe(false);
    expect(
      isEmptyHoverModel({
        kind: 'feedList',
        items: [],
        live: [{ name: 'UP', href: 'https://live.bilibili.com/1' }],
      }),
    ).toBe(false);
    expect(isEmptyHoverModel({ kind: 'feedList', items: [] })).toBe(true);
  });
});

describe('P7 safeImgSrc：图片 URL 归一（http → https / 拒 javascript: / data:）', () => {
  it('safeImgSrc：http:// → https://；// 保留；javascript: / data: / 空 → undefined', () => {
    expect(safeImgSrc('http://i0.hdslb.com/bfs/archive/a.jpg')).toBe(
      'https://i0.hdslb.com/bfs/archive/a.jpg',
    );
    expect(safeImgSrc('https://i0.hdslb.com/bfs/archive/a.jpg')).toBe(
      'https://i0.hdslb.com/bfs/archive/a.jpg',
    );
    expect(safeImgSrc('//i2.hdslb.com/bfs/face/a.jpg')).toBe('//i2.hdslb.com/bfs/face/a.jpg');
    expect(safeImgSrc('javascript:alert(1)')).toBeUndefined();
    expect(safeImgSrc('data:image/png;base64,AAAA')).toBeUndefined();
    expect(safeImgSrc('')).toBeUndefined();
    expect(safeImgSrc(null)).toBeUndefined();
  });

  it('extractor 的封面 / 头像字段都过 safeImgSrc：漫画 http:// 封面 → https://', () => {
    const el = vpop(
      [
        '<div class="manga-popover">',
        '<a class="manga-left-item" title="天官赐福" href="//manga.bilibili.com/detail/mc1">',
        '<div class="manga-left-item-img" style="background-image:url(\'http://i0.hdslb.com/bfs/manga/a.jpg\')"></div>',
        '</a>',
        '</div>',
      ].join(''),
    );
    const model = extractHoverPanel('manga', el);
    if (model?.kind !== 'bannerList') throw new Error('kind');
    expect(model.banners[0]?.img).toBe('https://i0.hdslb.com/bfs/manga/a.jpg');

    // 头像 img 同样归一
    const avatar = vpop(
      [
        '<div class="avatar-panel-popover">',
        '<a class="big-avatar"><img src="http://i0.hdslb.com/bfs/face/a.jpg"></a>',
        '<span class="nickname-item">昵称</span>',
        '</div>',
      ].join(''),
    );
    const am = extractHoverPanel('avatar', avatar);
    if (am?.kind !== 'accountPanel') throw new Error('kind');
    expect(am.avatar).toBe('https://i0.hdslb.com/bfs/face/a.jpg');

    // 非法 src 不产生图片字段
    const bad = vpop(
      [
        '<div class="manga-popover">',
        '<a class="manga-left-item" title="x" href="//manga.bilibili.com/detail/mc2">',
        '<div class="manga-left-item-img" style="background-image:url(javascript:alert(1))"></div>',
        '</a>',
        '</div>',
      ].join(''),
    );
    const bm = extractHoverPanel('manga', bad);
    if (bm?.kind !== 'bannerList') throw new Error('kind');
    expect(bm.banners[0]?.img).toBeUndefined();
  });
});

describe('isHoverModelReady：按入口就绪阈值（P6 修复轮 2）', () => {
  const link = { text: 'a', href: '//a' };
  const links = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ text: `l${i}`, href: `//${i}` }));
  const banner = { title: 'b', href: '//b' };
  const feed = { title: 't', href: '//t' };

  it('空 / null 一律不就绪', () => {
    expect(isHoverModelReady('dynamic', null)).toBe(false);
    expect(isHoverModelReady('msg', { kind: 'linkList', items: [] })).toBe(false);
    expect(isHoverModelReady('fav', { kind: 'favPanel', folders: [], items: [] })).toBe(false);
  });

  it('dynamic：1 条不算就绪，≥2 条才就绪', () => {
    expect(isHoverModelReady('dynamic', { kind: 'feedList', items: [feed] })).toBe(false);
    expect(isHoverModelReady('dynamic', { kind: 'feedList', items: [feed, feed] })).toBe(true);
  });

  it('fav：仅文件夹不算就绪；folders>0 && items>0 才就绪', () => {
    const folder = { name: '默认收藏夹' };
    expect(isHoverModelReady('fav', { kind: 'favPanel', folders: [folder], items: [] })).toBe(
      false,
    );
    expect(isHoverModelReady('fav', { kind: 'favPanel', folders: [], items: [{ ...feed }] })).toBe(
      false,
    );
    expect(
      isHoverModelReady('fav', {
        kind: 'favPanel',
        folders: [folder],
        items: [{ title: 'v', href: '//v' }],
      }),
    ).toBe(true);
  });

  it('history：tabs>0 && items>0', () => {
    expect(isHoverModelReady('history', { kind: 'historyList', tabs: ['视频'], items: [] })).toBe(
      false,
    );
    expect(
      isHoverModelReady('history', {
        kind: 'historyList',
        tabs: [],
        items: [{ title: 'v', href: '//v' }],
      }),
    ).toBe(false);
    expect(
      isHoverModelReady('history', {
        kind: 'historyList',
        tabs: ['视频'],
        items: [{ title: 'v', href: '//v' }],
      }),
    ).toBe(true);
  });

  it('match / game / manga：banners 或 list 非空', () => {
    for (const key of ['match', 'game', 'manga'] as const) {
      expect(isHoverModelReady(key, { kind: 'bannerList', banners: [], list: [] }), key).toBe(
        false,
      );
      expect(isHoverModelReady(key, { kind: 'bannerList', banners: [banner], list: [] }), key).toBe(
        true,
      );
      expect(
        isHoverModelReady(key, {
          kind: 'bannerList',
          banners: [],
          list: [{ ...banner, name: 'n' }],
        }),
        key,
      ).toBe(true);
    }
  });

  it('avatar：stats >= 5（硬币/B币/关注/粉丝/动态齐全，避免把异步 0 缓存住）', () => {
    expect(
      isHoverModelReady('avatar', {
        kind: 'accountPanel',
        stats: [
          { label: '硬币', value: '1236.6' },
          { label: 'B币', value: '0.79' },
          { label: '关注', value: '1' },
          { label: '粉丝', value: '2' },
        ],
        links: [],
      }),
    ).toBe(false);
    expect(
      isHoverModelReady('avatar', {
        kind: 'accountPanel',
        stats: [
          { label: '硬币', value: '1236.6' },
          { label: 'B币', value: '0.79' },
          { label: '关注', value: '100' },
          { label: '粉丝', value: '174' },
          { label: '动态', value: '45' },
        ],
        links: [],
      }),
    ).toBe(true);
  });

  it('vip：privileges > 0（只有 statusText/links 不算）', () => {
    expect(isHoverModelReady('vip', { kind: 'vipPanel', privileges: [], links: [link] })).toBe(
      false,
    );
    expect(
      isHoverModelReady('vip', {
        kind: 'vipPanel',
        privileges: [{ label: '大会员特权' }],
        links: [],
      }),
    ).toBe(true);
  });

  it('msg：items >= 5；upload：items >= 3', () => {
    expect(isHoverModelReady('msg', { kind: 'linkList', items: links(4) })).toBe(false);
    expect(isHoverModelReady('msg', { kind: 'linkList', items: links(5) })).toBe(true);
    expect(isHoverModelReady('upload', { kind: 'linkList', items: links(2) })).toBe(false);
    expect(isHoverModelReady('upload', { kind: 'linkList', items: links(3) })).toBe(true);
  });

  it('模型 kind 与入口不匹配 → 不就绪', () => {
    expect(isHoverModelReady('dynamic', { kind: 'linkList', items: links(9) })).toBe(false);
    expect(isHoverModelReady('fav', { kind: 'linkList', items: links(9) })).toBe(false);
    expect(isHoverModelReady('vip', { kind: 'bannerList', banners: [banner], list: [] })).toBe(
      false,
    );
  });
});

describe('v3.1 功能对齐原站：真实类名与动作', () => {
  it('赛事：热门赛事（序号/看回放）+ 精彩预告（时间/订阅动作）→ groups 两组', () => {
    const el = vpop(
      [
        '<div class="match">',
        '<div class="match-left"><a class="big-banner" href="https://live.bilibili.com/55"><img src="//i2.hdslb.com/a.jpg"></a></div>',
        '<div class="match-right">',
        '<div class="match-right-title">热门赛事</div>',
        '<div class="match-right-hot-list">',
        '<a class="hot-list-item" href="https://www.bilibili.com/v/game/match/singledata/1">',
        '<div class="hot-list-item__index">1</div><span class="hot-list-item__title">TYLOO vs GOSH</span>',
        '<button class="sub-button" style="display:none">看回放</button></a>',
        '</div>',
        '<div class="match-right-title">精彩预告</div>',
        '<div class="match-right-notify-list">',
        '<div class="notify-list-item"><a href="https://www.bilibili.com/v/game/match/singledata/2">',
        '<span class="notify-list-item__time">12-25 16:00</span><span class="notify-list-item__title">师徒杯 S4</span></a>',
        '<button class="sub-button sub-button--spin">订阅</button></div>',
        '<div class="notify-list-item"><a href="https://www.bilibili.com/v/game/match/singledata/3">',
        '<span class="notify-list-item__time">12-25 18:30</span><span class="notify-list-item__title">师徒杯 S5</span></a>',
        '<button class="sub-button sub-button--spin">订阅</button></div>',
        '</div></div></div>',
      ].join(''),
    );
    const model = extractHoverPanel('match', el);
    if (model?.kind !== 'bannerList') throw new Error('kind');
    expect(model.banners.map((b) => b.href)).toEqual(['https://live.bilibili.com/55']);
    expect(model.groups?.map((g) => g.title)).toEqual(['热门赛事', '精彩预告']);
    expect(model.groups?.[0]?.items[0]).toMatchObject({
      name: 'TYLOO vs GOSH',
      index: '1',
      meta: '看回放',
    });
    expect(model.groups?.[1]?.items[0]).toMatchObject({
      name: '师徒杯 S4',
      meta: '12-25 16:00',
      action: { type: 'matchSubscribe', index: 0 },
      actionText: '订阅',
      actionDone: false,
    });
    expect(model.groups?.[1]?.items[1]?.action).toEqual({ type: 'matchSubscribe', index: 1 });
  });

  it('动态：头部（正在直播 / 查看更多）+ 直播 UP 列表 + 历史动态 tip + 封面', () => {
    const el = vpop(
      [
        '<div class="dynamic-panel-popover">',
        '<div class="dynamic-header"><a class="dynamic-header__title" href="https://t.bilibili.com">正在直播</a>',
        '<a class="dynamic-header__more" href="https://t.bilibili.com">查看更多</a></div>',
        '<div class="living-up-list"><a class="up-item" href="https://live.bilibili.com/1">',
        '<div class="up-avatar"><img src="//i2.hdslb.com/u.jpg"></div><div class="up-name">我是谁</div></a></div>',
        '<div class="split-line"><div class="history-tip">历史动态</div></div>',
        '<a href="//www.bilibili.com/video/BV1x" data-mod="top_right_bar_window_dynamic">',
        '<div class="header-dynamic-list-item">',
        '<div class="header-dynamic-avatar"><img src="//i2.hdslb.com/face.jpg"></div>',
        '<div class="user-name">UP</div><span class="title-text">标题</span><span class="publish-time">2小时前</span>',
        '<a class="header-dynamic__box--right" href="//www.bilibili.com/video/BV1x"><div class="cover"><img src="//i2.hdslb.com/cover.jpg"></div></a>',
        '</div></a></div>',
      ].join(''),
    );
    const model = extractHoverPanel('dynamic', el);
    if (model?.kind !== 'feedList') throw new Error('kind');
    expect(model.header).toEqual({
      title: '正在直播',
      titleHref: 'https://t.bilibili.com',
      moreText: '查看更多',
      moreHref: 'https://t.bilibili.com',
    });
    expect(model.live).toEqual([
      { name: '我是谁', href: 'https://live.bilibili.com/1', avatar: '//i2.hdslb.com/u.jpg' },
    ]);
    expect(model.sectionTip).toBe('历史动态');
    expect(model.items[0]?.cover).toBe('//i2.hdslb.com/cover.jpg');
  });

  it('收藏（真实结构）：文件夹动作 + 排除「全部收藏夹」+ header-fav-card 作者/封面/时长', () => {
    const el = vpop(
      [
        '<div class="favorite-panel-popover">',
        '<div class="favorite-panel-popover__nav">',
        '<div class="tab-item tab-item--active"><span class="tab-item__title">默认收藏夹</span><span class="tab-item__num">3</span></div>',
        '<div class="tab-item"><span class="tab-item__title">歌</span><span class="tab-item__num">2</span></div>',
        '<a class="tab-item tab-item--all" href="//space.bilibili.com/1/favlist"><span class="tab-item__title">全部收藏夹</span></a>',
        '</div>',
        '<div class="favorite-panel-popover__content"><div class="content-scroll">',
        '<a class="header-fav-card" href="//www.bilibili.com/video/BV18">',
        '<div class="header-fav-card__image"><img src="//i2.hdslb.com/a.jpg"><div class="header-fav-card__duration"><span class="header-fav-card__duration--text">03:25</span></div></div>',
        '<div class="header-fav-card__info"><div class="header-fav-card__info--title" title="视频一">视频一</div>',
        '<span class="header-fav-card__info--name" title="UP主"><span>UP主</span></span></div></a>',
        '</div></div></div>',
      ].join(''),
    );
    const model = extractHoverPanel('fav', el);
    if (model?.kind !== 'favPanel') throw new Error('kind');
    expect(model.folders.map((f) => f.name)).toEqual(['默认收藏夹', '歌']);
    expect(model.folders[1]?.action).toEqual({ type: 'favFolder', index: 1 });
    expect(model.allHref).toBe('//space.bilibili.com/1/favlist');
    expect(model.items[0]).toEqual({
      title: '视频一',
      href: '//www.bilibili.com/video/BV18',
      duration: '03:25',
      cover: '//i2.hdslb.com/a.jpg',
      author: 'UP主',
    });
  });

  it('历史（真实结构）：activeTab / 封面 / 作者 / 时间 / 进度 / 日期分组', () => {
    const el = vpop(
      [
        '<div class="history-panel-popover">',
        '<div class="header-tabs-panel">',
        '<div class="header-tabs-panel__item">视频</div>',
        '<div class="header-tabs-panel__item header-tabs-panel__item--active">直播</div>',
        '</div>',
        '<div class="header-tabs-panel__content"><div>',
        '<p class="header-tabs-panel__content--date">今天</p>',
        '<a class="header-history-card header-history-video" href="//www.bilibili.com/video/BV1q/">',
        '<div class="header-history-video__image"><img src="//i2.hdslb.com/h.jpg">',
        '<div class="header-history-video__duration"><span class="header-history-video__duration--text">00:42/01:50</span></div>',
        '<div class="header-history-video__progress"><div class="header-history-video__progress--inner" style="width: 42.5%; border-radius: 0px;"></div></div></div>',
        '<div class="header-history-card__info">',
        '<div class="header-history-card__info--title" title="标题">标题</div>',
        '<div class="header-history-card__info--date"><span>今天22:07</span></div>',
        '<div class="header-history-card__info--name" title="UP"><span>UP</span></div>',
        '</div></a></div></div></div>',
      ].join(''),
    );
    const model = extractHoverPanel('history', el);
    if (model?.kind !== 'historyList') throw new Error('kind');
    expect(model.activeTab).toBe(1);
    expect(model.items[0]).toMatchObject({
      title: '标题',
      duration: '00:42/01:50',
      up: 'UP',
      time: '今天22:07',
      cover: '//i2.hdslb.com/h.jpg',
      progress: 42.5,
      date: '今天',
    });
  });

  it('头像（真实结构）：硬币/计数 + 链接（个人中心/投稿管理）+ 动作（推荐服务/主题/退出登录）', () => {
    const el = vpop(
      [
        '<div class="avatar-panel-popover">',
        '<a class="nickname-item" href="//space.bilibili.com/1">1290000</a>', // secrets-ok: public page snapshot fixture, not a credential
        '<span class="senior">硬核会员</span>',
        '<div class="coins-item">',
        '<a href="//account.bilibili.com/site/coin"><span class="coin-item__text">硬币:</span><span class="coin-item__num">1234.4</span></a>',
        '<a href="//pay.bilibili.com/pay-v2-web/bcoin_index"><span class="coin-item__text">B币:</span><span class="coin-item__num">0.79</span></a>',
        '</div>',
        '<div class="counts-item">',
        '<a class="single-count-item" href="//space.bilibili.com/1/fans/follow"><div class="count-num">100</div><div class="count-text">关注</div></a>',
        '<a class="single-count-item" href="//space.bilibili.com/1/fans/fans"><div class="count-num">174</div><div class="count-text">粉丝</div></a>',
        '</div>',
        '<div class="links-item">',
        '<a class="single-link-item" href="https://account.bilibili.com/account/home"><div class="link-title"><span>个人中心</span></div></a>',
        '<a class="single-link-item" href="https://member.bilibili.com/platform/upload-manager/article"><div class="link-title"><span>投稿管理</span></div></a>',
        '<div class="v-popover-wrap"><a class="single-link-item"><div class="link-title"><span>推荐服务</span></div></a></div>',
        '</div>',
        '<div class="links-item"><div class="v-popover-wrap"><a class="single-link-item"><div class="link-title"><span>主题: 浅色</span></div></a></div></div>',
        '<div class="logout-item"><span>退出登录</span></div>',
        '</div>',
      ].join(''),
    );
    const model = extractHoverPanel('avatar', el);
    if (model?.kind !== 'accountPanel') throw new Error('kind');
    expect(model.stats).toEqual([
      { label: '硬币', value: '1234.4' },
      { label: 'B币', value: '0.79' },
      { label: '关注', value: '100' },
      { label: '粉丝', value: '174' },
    ]);
    expect(model.links).toEqual([
      { text: '个人中心', href: 'https://account.bilibili.com/account/home' },
      { text: '投稿管理', href: 'https://member.bilibili.com/platform/upload-manager/article' },
    ]);
    expect(model.actions).toEqual([
      { text: '推荐服务', action: { type: 'avatarAction', index: 2 } },
      { text: '主题: 浅色', action: { type: 'avatarAction', index: 3 } },
      { text: '退出登录', action: { type: 'avatarAction', index: 4 }, danger: true },
    ]);
  });

  it('大会员：.renew-btn 内已含 .btn-corner 时不重复拼「限时特惠」', () => {
    const el = vpop(
      [
        '<div class="vip-panel-popover"><div class="panel-v2"><div class="panel-v2-bottom">',
        '<a class="big-vip-title" href="//account.bilibili.com/big">大会员特权</a>',
        '<div class="panel-v2-bottom-right"><div class="btn-wrap">',
        '<div class="btn-desc"><div class="btn-desc-title">您的大会员已过期</div><div class="btn-desc-content">立即开通继续享受大会员特权</div></div>',
        '<div class="renew-btn">成为大会员 <span class="btn-corner">限时特惠</span></div>',
        '</div></div></div></div></div>',
      ].join(''),
    );
    const model = extractHoverPanel('vip', el);
    if (model?.kind !== 'vipPanel') throw new Error('kind');
    expect(model.links).toEqual([
      { text: '成为大会员 限时特惠', href: '//account.bilibili.com/big' },
    ]);
  });

  it('收藏 / 历史：提取上限放宽（弹窗内可滚动预览更多视频：收藏 24 / 历史 20）', () => {
    const favCards = Array.from(
      { length: 12 },
      (_, i) =>
        `<a class="header-fav-card" href="//www.bilibili.com/video/BV${i}/"><div class="header-fav-card__info--title">视频${i}</div></a>`,
    ).join('');
    const fav = extractHoverPanel(
      'fav',
      vpop(
        `<div class="favorite-panel-popover"><div class="favorite-panel-popover__nav"><div class="tab-item tab-item--active"><span class="tab-item__title">默认</span></div></div><div class="favorite-panel-popover__content"><div class="content-scroll">${favCards}</div></div></div>`,
      ),
    );
    if (fav?.kind !== 'favPanel') throw new Error('kind');
    expect(fav.items).toHaveLength(12);

    const histCards = Array.from(
      { length: 14 },
      (_, i) =>
        `<a class="header-history-card" href="//www.bilibili.com/video/BV${i}/"><div class="header-history-card__info"><div class="header-history-card__info--title">历史${i}</div></div></a>`,
    ).join('');
    const hist = extractHoverPanel(
      'history',
      vpop(
        `<div class="history-panel-popover"><div class="header-tabs-panel"><div class="header-tabs-panel__item header-tabs-panel__item--active">视频</div></div><div class="header-tabs-panel__content"><div>${histCards}</div></div></div>`,
      ),
    );
    if (hist?.kind !== 'historyList') throw new Error('kind');
    expect(hist.items).toHaveLength(14);
  });
});
