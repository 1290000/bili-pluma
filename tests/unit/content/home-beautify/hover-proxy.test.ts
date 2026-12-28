// @vitest-environment jsdom

/**
 * `hover-proxy`（`src/content/home-beautify/hover-proxy.ts`）单测。
 *
 * 守什么：
 * - 常量 250 / 150 / **4000**（P6）；`ORIG_HOVER_WRAPPERS` 10 个入口的选择器（vip 精确到 `.vip-entry .v-popover-wrap`）；
 * - `resolveOriginalWrapper`：直接命中 / closest / avatar 兜底 / **不回退公共祖先**（vip 退 `.vip-entry`）/ 缺元素 null；
 * - `triggerHover`：派发 `mouseenter`(bubbles:false) + `mouseover`(bubbles:true) → 轮询到 `.v-popover` 就绪；
 *   **同 key 第二次不重复派发（缓存）**；失败（超时）返回 null 且**可重试**；`resetHoverCache` 后重新触发；
 * - `.v-popover` 存在但 extract / generic 得到空模型 → 不算就绪（继续等 → 超时 null；P6）；
 * - P1：vip 只在自身 wrapper 内找 `.v-popover`（公共祖先里先有消息 vpop 也不串）；
 * - P2：history 派发到内层 `a.right-entry__item-trigger`（handler 绑在 anchor 上）；其它入口不双派发。
 *
 * 反向验证：把缓存删掉（每次重新派发）→「第二次不再派发」必红；
 * 把 `findReadyVpop` 的 extract 判据删掉（只查节点存在）→「空 v-popover 不算就绪」必红；
 * vip 选择器改回 `.vip-entry` + 回退 parentElement →「vip 只在自身 wrapper 内取 vpop」必红；
 * 删 `DISPATCH_SELECTORS.history` →「history 派发到内层 anchor」必红。
 */
import { afterEach, describe, expect, it } from 'vitest';

import { extractHoverPanel } from '../../../../src/content/home-beautify/hover-extract';
import {
  DISPATCH_SELECTORS,
  HOVER_CLOSE_DELAY,
  HOVER_OPEN_DELAY,
  HOVER_PREWARM_KEYS,
  HOVER_WAIT_MS,
  ORIG_HOVER_WRAPPERS,
  closeTriggeredHovers,
  normalizeVpopProtocols,
  readFavFolderCache,
  readHoverModel,
  requestMoreDynamic,
  resetHoverCache,
  resolveOriginalWrapper,
  scheduleHoverPrewarm,
  triggerHover,
  triggerHoverAction,
  writeFavFolderCache,
} from '../../../../src/content/home-beautify/hover-proxy';

const GAME_VPOP_HTML = [
  '<div class="game">',
  '<div class="game-left"><a href="https://game.bilibili.com/fgo/"><div class="game-left-banner-title">命运-冠位指定</div></a></div>',
  '<div class="game-right-title">新游预告</div>',
  '<a href="https://www.biligame.com/detail/?id=1">明日方舟</a>',
  '</div>',
].join('');

/** 造一个「初始无 .v-popover、mouseenter 时 B站 才插入」的 wrapper（照 hidden-hover-test 的实测行为） */
function makeLazyWrapper(className: string, onEnter?: () => void): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = `v-popover-wrap ${className}`;
  wrap.addEventListener('mouseenter', () => {
    onEnter?.();
    if (wrap.querySelector('.v-popover')) return;
    const vp = document.createElement('div');
    vp.className = 'v-popover';
    vp.innerHTML = GAME_VPOP_HTML;
    wrap.appendChild(vp);
  });
  document.body.appendChild(wrap);
  return wrap;
}

afterEach(() => {
  document.body.innerHTML = '';
  resetHoverCache();
});

describe('常量与选择器', () => {
  it('延迟常量：开 120 / 关 150 / 等待 4000', () => {
    expect(HOVER_OPEN_DELAY).toBe(120);
    expect(HOVER_CLOSE_DELAY).toBe(150);
    expect(HOVER_WAIT_MS).toBe(4000);
  });

  it('ORIG_HOVER_WRAPPERS：10 个入口齐全（vip 精确到 .vip-entry 内的 .v-popover-wrap）', () => {
    expect(Object.keys(ORIG_HOVER_WRAPPERS).sort()).toEqual(
      [
        'avatar',
        'dynamic',
        'fav',
        'game',
        'history',
        'manga',
        'match',
        'msg',
        'upload',
        'vip',
      ].sort(),
    );
    expect(ORIG_HOVER_WRAPPERS.game).toBe('.game-entry-popover-wrap');
    expect(ORIG_HOVER_WRAPPERS.manga).toBe('.left-entry a[href*="manga.bilibili.com"]');
    expect(ORIG_HOVER_WRAPPERS.match).toBe('.left-entry a[href*="/match/home"]');
    expect(ORIG_HOVER_WRAPPERS.vip).toBe('.vip-entry .v-popover-wrap');
    expect(ORIG_HOVER_WRAPPERS.msg).toBe('.message-entry');
    expect(ORIG_HOVER_WRAPPERS.dynamic).toBe('.dynamic-entry');
    expect(ORIG_HOVER_WRAPPERS.fav).toBe('.favorite-entry');
    expect(ORIG_HOVER_WRAPPERS.history).toBe('.history-entry');
    expect(ORIG_HOVER_WRAPPERS.upload).toBe('.upload-entry');
    expect(ORIG_HOVER_WRAPPERS.avatar).toBe('.header-entry-mini');
  });

  it('DISPATCH_SELECTORS：只有 vip（内层 wrap）与 history（内层 anchor）配派发选择器', () => {
    expect(DISPATCH_SELECTORS.vip).toBe('.v-popover-wrap');
    expect(DISPATCH_SELECTORS.history).toContain('a.right-entry__item-trigger');
    expect(DISPATCH_SELECTORS.game).toBeUndefined();
    expect(DISPATCH_SELECTORS.msg).toBeUndefined();
    expect(DISPATCH_SELECTORS.dynamic).toBeUndefined();
    expect(DISPATCH_SELECTORS.fav).toBeUndefined();
    expect(DISPATCH_SELECTORS.upload).toBeUndefined();
    expect(DISPATCH_SELECTORS.avatar).toBeUndefined();
    expect(DISPATCH_SELECTORS.manga).toBeUndefined();
    expect(DISPATCH_SELECTORS.match).toBeUndefined();
  });
});

describe('resolveOriginalWrapper', () => {
  it('缺元素 → null', () => {
    expect(resolveOriginalWrapper(document, 'game')).toBeNull();
    expect(resolveOriginalWrapper(document, 'avatar')).toBeNull();
  });

  it('game 直接命中 .v-popover-wrap；manga 从 anchor closest 到 wrapper', () => {
    const game = makeLazyWrapper('game-entry-popover-wrap');
    expect(resolveOriginalWrapper(document, 'game')).toBe(game);

    const left = document.createElement('div');
    left.className = 'left-entry';
    const wrap = document.createElement('div');
    wrap.className = 'v-popover-wrap';
    const a = document.createElement('a');
    a.href = '//manga.bilibili.com/detail/mc1';
    wrap.appendChild(a);
    left.appendChild(wrap);
    document.body.appendChild(left);
    expect(resolveOriginalWrapper(document, 'manga')).toBe(wrap);
  });

  it('vip：命中 .vip-entry 内的 .v-popover-wrap；无 wrap 时退 .vip-entry 本身（不回退公共祖先）', () => {
    const main = document.createElement('div');
    main.className = 'right-entry__main';
    const vip = document.createElement('div');
    vip.className = 'vip-entry';
    const wrap = document.createElement('div');
    wrap.className = 'v-popover-wrap';
    vip.appendChild(wrap);
    main.appendChild(vip);
    document.body.appendChild(main);
    expect(resolveOriginalWrapper(document, 'vip')).toBe(wrap);

    wrap.remove();
    expect(resolveOriginalWrapper(document, 'vip')).toBe(vip);
    expect(resolveOriginalWrapper(document, 'vip')).not.toBe(main);
  });

  it('avatar：closest 不到时退 .header-avatar-wrap（不落到父元素）', () => {
    const mini = document.createElement('div');
    mini.className = 'header-entry-mini';
    document.body.appendChild(mini);
    const avatarWrap = document.createElement('div');
    avatarWrap.className = 'header-avatar-wrap';
    document.body.appendChild(avatarWrap);
    expect(resolveOriginalWrapper(document, 'avatar')).toBe(avatarWrap);
  });
});

describe('P1 vip：只在自身 wrapper 内取 .v-popover', () => {
  it('公共祖先先有消息 vpop + vip 的 wrap 是 .vip-entry 子节点 → 必须取到 vip 的 vpop', async () => {
    const main = document.createElement('div');
    main.className = 'right-entry__main';
    const msg = document.createElement('div');
    msg.className = 'message-entry v-popover-wrap';
    const msgVp = document.createElement('div');
    msgVp.className = 'v-popover';
    msgVp.innerHTML = '<a href="//message.bilibili.com/#/reply">回复我的</a>';
    msg.appendChild(msgVp);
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
      vp.innerHTML = '<a class="privilege-item" href="//account.bilibili.com/big">大会员特权</a>';
      vipWrap.appendChild(vp);
    });
    vip.appendChild(vipWrap);
    main.appendChild(msg);
    main.appendChild(vip);
    document.body.appendChild(main);

    expect(resolveOriginalWrapper(document, 'vip')).toBe(vipWrap);
    const vpop = await triggerHover(document, 'vip', { timeoutMs: 300 });
    expect(vpop).not.toBeNull();
    expect(vpop?.textContent).toContain('大会员特权');
    expect(vpop?.textContent).not.toContain('回复我的');
    expect(msgVp.isConnected, '消息 vpop 不受影响').toBe(true);
  });
});

describe('关闭美化时收起原站浮层（closeTriggeredHovers）', () => {
  it('向已派发 mouseenter 的目标补发 mouseleave + mouseout', async () => {
    const wrap = makeLazyWrapper('game-entry-popover-wrap');
    let leave = 0;
    let out = 0;
    wrap.addEventListener('mouseleave', () => {
      leave += 1;
    });
    wrap.addEventListener('mouseout', () => {
      out += 1;
    });
    const vpop = await triggerHover(document, 'game', { timeoutMs: 300 });
    expect(vpop).not.toBeNull();
    closeTriggeredHovers();
    expect(leave).toBe(1);
    expect(out).toBe(1);
    expect((vpop as HTMLElement).style.display).toBe('none');
    // 再调一次不重复派发（集合已清空）
    closeTriggeredHovers();
    expect(leave).toBe(1);
  });
});

describe('P2 history：派发到内层 anchor', () => {
  it('handler 绑在 a.right-entry__item-trigger 上 → 向 wrapper 派发不触发，向 anchor 派发才生成 vpop', async () => {
    const wrap = document.createElement('div');
    wrap.className = 'v-popover-wrap history-entry';
    const anchor = document.createElement('a');
    anchor.className = 'right-entry__item-trigger';
    anchor.href = '//www.bilibili.com/history';
    anchor.textContent = '历史';
    wrap.appendChild(anchor);
    let anchorEnters = 0;
    let wrapperEnters = 0;
    wrap.addEventListener('mouseenter', () => {
      wrapperEnters += 1;
    });
    anchor.addEventListener('mouseenter', () => {
      anchorEnters += 1;
      if (wrap.querySelector('.v-popover')) return;
      const vp = document.createElement('div');
      vp.className = 'v-popover';
      vp.innerHTML =
        '<div class="header-tabs-panel__item">视频</div>' +
        '<a class="header-history-card" href="//www.bilibili.com/history/h1">历史视频</a>';
      wrap.appendChild(vp);
    });
    document.body.appendChild(wrap);

    const vpop = await triggerHover(document, 'history', { timeoutMs: 300 });
    expect(vpop).not.toBeNull();
    expect(anchorEnters).toBe(1);
    expect(wrapperEnters, 'mouseover 冒泡到 wrapper 正常，但 mouseenter 只派发给 anchor').toBe(0);
    expect(vpop?.textContent).toContain('历史视频');
  });
});

describe('P6 就绪判据：非空 model 才返回（空占位继续轮询）', () => {
  it('空占位 v-popover（无有效内容）→ 不算就绪 → 超时 null', async () => {
    const wrap = document.createElement('div');
    wrap.className = 'v-popover-wrap game-entry-popover-wrap';
    const vp = document.createElement('div');
    vp.className = 'v-popover';
    vp.innerHTML = '<span>加载中…</span>';
    wrap.appendChild(vp);
    document.body.appendChild(wrap);

    const result = await triggerHover(document, 'game', { timeoutMs: 120 });
    expect(result).toBeNull();
  });

  it('先出现空占位 v-popover、之后填充 → 轮询到非空模型才返回', async () => {
    const wrap = document.createElement('div');
    wrap.className = 'v-popover-wrap game-entry-popover-wrap';
    const vp = document.createElement('div');
    vp.className = 'v-popover';
    vp.innerHTML = '<span>加载中…</span>';
    wrap.appendChild(vp);
    wrap.addEventListener('mouseenter', () => {
      setTimeout(() => {
        vp.innerHTML = GAME_VPOP_HTML;
      }, 250);
    });
    document.body.appendChild(wrap);

    const result = await triggerHover(document, 'game', { timeoutMs: 1200 });
    expect(result).toBe(vp);
    expect(result?.textContent).toContain('命运-冠位指定');
  });
});

describe('triggerHover：派发 / 就绪 / 缓存 / 超时 / 重试', () => {
  it('派发 mouseenter（不冒泡）+ mouseover（冒泡）；.v-popover 就绪后返回节点', async () => {
    const seen: string[] = [];
    const wrap = document.createElement('div');
    wrap.className = 'v-popover-wrap game-entry-popover-wrap';
    wrap.addEventListener('mouseenter', (ev) => {
      seen.push(`mouseenter:${ev.bubbles}`);
      if (wrap.querySelector('.v-popover')) return;
      const vp = document.createElement('div');
      vp.className = 'v-popover';
      vp.innerHTML = GAME_VPOP_HTML;
      wrap.appendChild(vp);
    });
    wrap.addEventListener('mouseover', (ev) => {
      seen.push(`mouseover:${ev.bubbles}`);
    });
    document.body.appendChild(wrap);

    const vpop = await triggerHover(document, 'game', { timeoutMs: 500 });
    expect(vpop).not.toBeNull();
    expect(vpop?.classList.contains('v-popover')).toBe(true);
    expect(seen).toEqual(['mouseenter:false', 'mouseover:true']);
  });

  it('同一 key 第二次：命中缓存，不再派发（也不重复请求）', async () => {
    let enters = 0;
    const wrap = makeLazyWrapper('game-entry-popover-wrap', () => {
      enters += 1;
    });
    const first = await triggerHover(document, 'game', { timeoutMs: 500 });
    expect(first).not.toBeNull();
    expect(enters).toBe(1);

    const second = await triggerHover(document, 'game', { timeoutMs: 500 });
    expect(second).toBe(first);
    expect(enters, '缓存命中后不得再次派发 mouseenter').toBe(1);
    expect(wrap.querySelectorAll('.v-popover').length).toBe(1);
  });

  it('resetHoverCache 后可再次触发（缓存清空 → 重新派发）', async () => {
    let enters = 0;
    const wrap = makeLazyWrapper('game-entry-popover-wrap', () => {
      enters += 1;
    });
    await triggerHover(document, 'game', { timeoutMs: 500 });
    expect(enters).toBe(1);

    resetHoverCache();
    // 删掉旧 .v-popover，模拟「缓存节点失效」→ 必须重新派发才能再拿到
    wrap.querySelector('.v-popover')?.remove();
    const again = await triggerHover(document, 'game', { timeoutMs: 500 });
    expect(again).not.toBeNull();
    expect(enters).toBe(2);
  });

  it('超时（无 .v-popover）→ 返回 null；失败不缓存，下次可重试', async () => {
    let enters = 0;
    const wrap = document.createElement('div');
    wrap.className = 'v-popover-wrap game-entry-popover-wrap';
    wrap.addEventListener('mouseenter', () => {
      enters += 1;
    });
    document.body.appendChild(wrap);

    const first = await triggerHover(document, 'game', { timeoutMs: 60 });
    expect(first).toBeNull();
    expect(enters).toBe(1);

    const second = await triggerHover(document, 'game', { timeoutMs: 60 });
    expect(second).toBeNull();
    expect(enters, '失败不缓存 → 第二次会重新派发').toBe(2);
  });

  it('缺 wrapper → 立即 null（不抛、不派发）', async () => {
    const result = await triggerHover(document, 'msg', { timeoutMs: 50 });
    expect(result).toBeNull();
  });

  it('.v-popover 存在但 extract 返回 null（空壳）→ 不算就绪 → 超时 null', async () => {
    const wrap = document.createElement('div');
    wrap.className = 'v-popover-wrap game-entry-popover-wrap';
    const vp = document.createElement('div');
    vp.className = 'v-popover';
    vp.innerHTML = '<span>空壳</span>';
    wrap.appendChild(vp);
    document.body.appendChild(wrap);

    const result = await triggerHover(document, 'game', { timeoutMs: 60 });
    expect(result).toBeNull();
  });
});

describe('P6 修复轮 2：按入口就绪阈值 + 部分结果不缓存', () => {
  const dynamicItem = (i: number): string =>
    `<a href="//www.bilibili.com/video/BV1x${i}" data-mod="top_right_bar_window_dynamic">` +
    '<div class="header-dynamic-list-item">' +
    '<div class="header-dynamic-avatar"><img src="//i2.hdslb.com/bfs/face/a.jpg"></div>' +
    `<div class="user-name"><span>UP${i}</span></div>` +
    `<span class="title-text">动态 ${i}</span><span class="publish-time">2小时前</span>` +
    '</div></a>';

  it('动态：1 条（早期）不算就绪；250ms 后补到 2 条 → 就绪返回', async () => {
    const wrap = document.createElement('div');
    wrap.className = 'v-popover-wrap dynamic-entry';
    const vp = document.createElement('div');
    vp.className = 'v-popover';
    vp.innerHTML = dynamicItem(1);
    wrap.appendChild(vp);
    wrap.addEventListener('mouseenter', () => {
      setTimeout(() => {
        vp.innerHTML = dynamicItem(1) + dynamicItem(2);
      }, 250);
    });
    document.body.appendChild(wrap);

    const vpop = await triggerHover(document, 'dynamic', { timeoutMs: 1200 });
    expect(vpop).toBe(vp);
    const model = extractHoverPanel('dynamic', vp);
    expect(model?.kind).toBe('feedList');
    if (model?.kind === 'feedList') expect(model.items.length).toBe(2);
  });

  it('收藏：只有文件夹 → 不够就绪 → 超时返回部分节点（不缓存）→ 补视频后就绪并缓存', async () => {
    let enters = 0;
    const wrap = document.createElement('div');
    wrap.className = 'v-popover-wrap favorite-entry';
    const vp = document.createElement('div');
    vp.className = 'v-popover';
    vp.innerHTML =
      '<div class="tab-item tab-item--active"><span class="tab-item__title">默认收藏夹</span><span class="tab-item__num">11265</span></div>';
    wrap.appendChild(vp);
    wrap.addEventListener('mouseenter', () => {
      enters += 1;
    });
    document.body.appendChild(wrap);

    const first = await triggerHover(document, 'fav', { timeoutMs: 80 });
    expect(first, '部分内容 → 返回节点（不 fallback）').toBe(vp);
    expect(enters).toBe(1);

    const second = await triggerHover(document, 'fav', { timeoutMs: 80 });
    expect(second).toBe(vp);
    expect(enters, '部分结果不缓存 → 再次派发').toBe(2);

    vp.innerHTML +=
      '<a href="//www.bilibili.com/video/BV18utM6jE2w/"><span class="duration">03:25</span><span class="title">视频一</span></a>';
    const third = await triggerHover(document, 'fav', { timeoutMs: 80 });
    expect(third).toBe(vp);
    expect(enters, '就绪后立即命中（不再派发）').toBe(2);
    const fourth = await triggerHover(document, 'fav', { timeoutMs: 80 });
    expect(fourth).toBe(vp);
    expect(enters, '就绪结果已缓存').toBe(2);
  });

  it('generic 兜底：1 条链接不算就绪（不缓存）；≥2 条才就绪并缓存', async () => {
    let enters = 0;
    const wrap = document.createElement('div');
    wrap.className = 'v-popover-wrap history-entry';
    const triggerA = document.createElement('a');
    triggerA.className = 'right-entry__item-trigger';
    triggerA.href = '//www.bilibili.com/history';
    triggerA.textContent = '历史';
    wrap.appendChild(triggerA);
    const vp = document.createElement('div');
    vp.className = 'v-popover';
    vp.innerHTML = '<a href="//example.com/1">链接一</a>';
    wrap.appendChild(vp);
    triggerA.addEventListener('mouseenter', () => {
      enters += 1;
    });
    document.body.appendChild(wrap);

    const first = await triggerHover(document, 'history', { timeoutMs: 80 });
    expect(first).toBe(vp);
    expect(enters).toBe(1);
    const second = await triggerHover(document, 'history', { timeoutMs: 80 });
    expect(second).toBe(vp);
    expect(enters, 'generic 1 条不算就绪 → 不缓存 → 再次派发').toBe(2);

    vp.innerHTML = '<a href="//example.com/1">链接一</a><a href="//example.com/2">链接二</a>';
    const third = await triggerHover(document, 'history', { timeoutMs: 80 });
    expect(third).toBe(vp);
    expect(enters, 'generic ≥2 条就绪（立即命中，不派发）').toBe(2);
    const fourth = await triggerHover(document, 'history', { timeoutMs: 80 });
    expect(fourth).toBe(vp);
    expect(enters, '就绪结果已缓存').toBe(2);
  });
});

describe('P7 残余：normalizeVpopProtocols 只归一隐藏 vpop 子树', () => {
  it('http:// style / img[src] / source[srcset] → https://；https 与 // 不动；幂等；子树外不动', () => {
    const wrap = document.createElement('div');
    wrap.className = 'v-popover-wrap game-entry-popover-wrap';
    const vp = document.createElement('div');
    vp.className = 'v-popover';
    vp.innerHTML = [
      '<div class="manga-left-item-img" style="background-image:url(\'http://i0.hdslb.com/bfs/manga/a.jpg\')"></div>',
      '<img src="http://i0.hdslb.com/bfs/face/a.jpg">',
      '<img src="https://i0.hdslb.com/bfs/face/b.jpg">',
      '<img src="//i0.hdslb.com/bfs/face/c.jpg">',
      '<picture><source srcset="http://i0.hdslb.com/bfs/archive/a.jpg 1x, //i0.hdslb.com/bfs/archive/b.jpg 2x"></picture>',
    ].join('');
    wrap.appendChild(vp);
    const outside = document.createElement('div');
    outside.innerHTML = '<div style="background-image:url(http://i0.hdslb.com/outside.jpg)"></div>';
    document.body.appendChild(outside);
    document.body.appendChild(wrap);

    normalizeVpopProtocols(vp);
    expect(vp.querySelector('.manga-left-item-img')?.getAttribute('style')).toContain(
      'https://i0.hdslb.com/bfs/manga/a.jpg',
    );
    const imgs = Array.from(vp.querySelectorAll('img'));
    expect(imgs[0]?.getAttribute('src')).toBe('https://i0.hdslb.com/bfs/face/a.jpg');
    expect(imgs[1]?.getAttribute('src')).toBe('https://i0.hdslb.com/bfs/face/b.jpg');
    expect(imgs[2]?.getAttribute('src')).toBe('//i0.hdslb.com/bfs/face/c.jpg');
    expect(vp.querySelector('source')?.getAttribute('srcset')).toBe(
      'https://i0.hdslb.com/bfs/archive/a.jpg 1x, //i0.hdslb.com/bfs/archive/b.jpg 2x',
    );

    // 幂等
    normalizeVpopProtocols(vp);
    expect(imgs[0]?.getAttribute('src')).toBe('https://i0.hdslb.com/bfs/face/a.jpg');

    // 子树外不动
    expect(outside.firstElementChild?.getAttribute('style')).toContain(
      'http://i0.hdslb.com/outside.jpg',
    );
  });

  it('triggerHover 拿到 vpop 后自动归一（漫画 http 内联背景 → https）', async () => {
    const left = document.createElement('div');
    left.className = 'left-entry';
    const wrap = document.createElement('div');
    wrap.className = 'v-popover-wrap';
    const anchor = document.createElement('a');
    anchor.href = '//manga.bilibili.com/detail/mc1';
    anchor.textContent = '漫画';
    wrap.appendChild(anchor);
    wrap.addEventListener('mouseenter', () => {
      if (wrap.querySelector('.v-popover')) return;
      const vp = document.createElement('div');
      vp.className = 'v-popover';
      vp.innerHTML =
        '<a class="manga-left-item" title="天官赐福" href="//manga.bilibili.com/detail/mc1">' +
        '<div class="manga-left-item-img" style="background-image:url(\'http://i0.hdslb.com/bfs/manga/a.jpg\')"></div>' +
        '</a>';
      wrap.appendChild(vp);
    });
    left.appendChild(wrap);
    document.body.appendChild(left);

    const vpop = await triggerHover(document, 'manga', { timeoutMs: 300 });
    expect(vpop).not.toBeNull();
    expect(vpop?.querySelector('.manga-left-item-img')?.getAttribute('style')).toContain(
      'https://i0.hdslb.com/bfs/manga/a.jpg',
    );
  });
});

describe('v3.1 原站动作代理（triggerHoverAction）', () => {
  function wrapperWithVpop(cls: string, html: string): { wrap: HTMLElement; vp: HTMLElement } {
    const wrap = document.createElement('div');
    wrap.className = `v-popover-wrap ${cls}`;
    const vp = document.createElement('div');
    vp.className = 'v-popover';
    vp.innerHTML = html;
    wrap.appendChild(vp);
    document.body.appendChild(wrap);
    return { wrap, vp };
  }

  it('历史 tab：点击隐藏 vpop 的第 2 个 tab → 原站高亮切换 + 内容替换 → 动作返回后 extract 看到 activeTab=1 与新条目', async () => {
    const { vp } = wrapperWithVpop(
      'history-entry',
      [
        '<div class="history-panel-popover"><div class="header-tabs-panel">',
        '<div class="header-tabs-panel__item header-tabs-panel__item--active">视频</div>',
        '<div class="header-tabs-panel__item">直播</div>',
        '</div><div class="header-tabs-panel__content"><a class="header-history-card" href="//www.bilibili.com/video/BV1a/">',
        '<div class="header-history-card__info--title">视频条目</div></a></div></div>',
      ].join(''),
    );
    const tabs = vp.querySelectorAll<HTMLElement>('.header-tabs-panel__item');
    tabs[1]?.addEventListener('click', () => {
      tabs[0]?.classList.remove('header-tabs-panel__item--active');
      tabs[1]?.classList.add('header-tabs-panel__item--active');
      const content = vp.querySelector('.header-tabs-panel__content');
      if (content) {
        content.innerHTML =
          '<a class="header-history-card" href="//www.bilibili.com/video/BV1b/"><div class="header-history-card__info--title">直播条目</div></a>';
      }
    });

    const latest = await triggerHoverAction(document, 'history', { type: 'historyTab', index: 1 });
    expect(latest).not.toBeNull();
    const model = extractHoverPanel('history', latest as Element);
    if (model?.kind !== 'historyList') throw new Error('kind');
    expect(model.activeTab).toBe(1);
    expect(model.items[0]?.title).toBe('直播条目');
  });

  it('收藏文件夹：点击第 2 个文件夹 → active 切换 + 新视频；「全部收藏夹」不被当文件夹', async () => {
    const { vp } = wrapperWithVpop(
      'favorite-entry',
      [
        '<div class="favorite-panel-popover"><div class="favorite-panel-popover__nav">',
        '<div class="tab-item tab-item--active"><span class="tab-item__title">默认收藏夹</span></div>',
        '<div class="tab-item"><span class="tab-item__title">稍后再看</span></div>',
        '<a class="tab-item tab-item--all" href="//space.bilibili.com/1/favlist"><span class="tab-item__title">全部收藏夹</span></a>',
        '</div><div class="favorite-panel-popover__content"><div class="content-scroll">',
        '<a class="header-fav-card" href="//www.bilibili.com/video/BV1a/"><div class="header-fav-card__info--title">默认视频</div></a>',
        '</div></div></div>',
      ].join(''),
    );
    const nav = vp.querySelector('.favorite-panel-popover__nav') as HTMLElement;
    const folders = nav.querySelectorAll<HTMLElement>('.tab-item:not(.tab-item--all)');
    folders[1]?.addEventListener('click', () => {
      folders[0]?.classList.remove('tab-item--active');
      folders[1]?.classList.add('tab-item--active');
      const scroll = vp.querySelector('.content-scroll');
      if (scroll) {
        scroll.innerHTML =
          '<a class="header-fav-card" href="//www.bilibili.com/video/BV1b/"><div class="header-fav-card__info--title">稍后视频</div></a>';
      }
    });

    const latest = await triggerHoverAction(document, 'fav', { type: 'favFolder', index: 1 });
    const model = extractHoverPanel('fav', latest as Element);
    if (model?.kind !== 'favPanel') throw new Error('kind');
    expect(model.folders.map((f) => f.active)).toEqual([false, true]);
    expect(model.items[0]?.title).toBe('稍后视频');
  });

  it('赛事订阅：点击隐藏 vpop 的订阅按钮 → 原站文本变化 → 重新 extract 为 actionDone', async () => {
    const anchor = document.createElement('a');
    anchor.setAttribute('href', 'https://www.bilibili.com/match/home/');
    const wrap = document.createElement('div');
    wrap.className = 'left-entry v-popover-wrap';
    const vp = document.createElement('div');
    vp.className = 'v-popover';
    vp.innerHTML =
      '<div class="match-right"><div class="match-right-notify-list"><div class="notify-list-item">' +
      '<a href="https://www.bilibili.com/v/game/match/singledata/1"><span class="notify-list-item__time">12-25 16:00</span><span class="notify-list-item__title">师徒杯</span></a>' +
      '<button class="sub-button sub-button--spin">订阅</button></div></div></div>';
    wrap.appendChild(anchor);
    wrap.appendChild(vp);
    document.body.appendChild(wrap);
    const btn = vp.querySelector<HTMLButtonElement>('.sub-button');
    btn?.addEventListener('click', () => {
      if (btn) {
        btn.textContent = '已订阅';
        btn.classList.add('sub-button--subscribed');
      }
    });

    const latest = await triggerHoverAction(document, 'match', {
      type: 'matchSubscribe',
      index: 0,
    });
    const model = extractHoverPanel('match', latest as Element);
    if (model?.kind !== 'bannerList') throw new Error('kind');
    expect(model.groups?.[0]?.items[0]).toMatchObject({
      actionText: '已订阅',
      actionDone: true,
    });
  });

  it('头像动作：无 href 的「推荐服务 / 主题 / 退出登录」按序号点中对应原站节点', async () => {
    const { vp } = wrapperWithVpop(
      'header-entry-mini',
      [
        '<div class="avatar-panel-popover">',
        '<div class="links-item">',
        '<a class="single-link-item" href="https://account.bilibili.com/account/home"><div class="link-title"><span>个人中心</span></div></a>',
        '<a class="single-link-item" href="https://member.bilibili.com/platform/upload-manager/article"><div class="link-title"><span>投稿管理</span></div></a>',
        '<a class="single-link-item"><div class="link-title"><span>推荐服务</span></div></a>',
        '</div>',
        '<div class="links-item"><a class="single-link-item"><div class="link-title"><span>主题: 浅色</span></div></a></div>',
        '<div class="logout-item"><span>退出登录</span></div>',
        '</div>',
      ].join(''),
    );
    const clicked: string[] = [];
    const nodes = vp.querySelectorAll<HTMLElement>('.links-item .single-link-item, .logout-item');
    nodes.forEach((el, i) => {
      el.addEventListener('click', () => clicked.push(`${i}:${(el.textContent ?? '').trim()}`));
    });

    await triggerHoverAction(document, 'avatar', { type: 'avatarAction', index: 2 });
    await triggerHoverAction(document, 'avatar', { type: 'avatarAction', index: 3 });
    await triggerHoverAction(document, 'avatar', { type: 'avatarAction', index: 4 });
    expect(clicked).toEqual(['2:推荐服务', '3:主题: 浅色', '4:退出登录']);
  });

  it('收藏夹切换（异步内容）：高亮先切、视频列表 150ms 后才换 → 必须等内容签名变化再返回（不拿旧视频配新文件夹）', async () => {
    const wrap = document.createElement('div');
    wrap.className = 'v-popover-wrap favorite-entry';
    const vp = document.createElement('div');
    vp.className = 'v-popover';
    vp.innerHTML = [
      '<div class="favorite-panel-popover"><div class="favorite-panel-popover__nav">',
      '<div class="tab-item tab-item--active"><span class="tab-item__title">默认收藏夹</span></div>',
      '<div class="tab-item"><span class="tab-item__title">歌</span></div>',
      '</div><div class="favorite-panel-popover__content"><div class="content-scroll">',
      '<a class="header-fav-card" href="//www.bilibili.com/video/BV1old/"><div class="header-fav-card__info--title">旧视频</div></a>',
      '</div></div></div>',
    ].join('');
    wrap.appendChild(vp);
    document.body.appendChild(wrap);

    const folders = vp.querySelectorAll<HTMLElement>('.tab-item');
    folders[1]?.addEventListener('click', () => {
      // B站 真实行为：高亮立即切换，视频列表异步拉取（150ms 后才替换）
      folders[0]?.classList.remove('tab-item--active');
      folders[1]?.classList.add('tab-item--active');
      setTimeout(() => {
        const scroll = vp.querySelector('.content-scroll');
        if (scroll) {
          scroll.innerHTML =
            '<a class="header-fav-card" href="//www.bilibili.com/video/BV1new/"><div class="header-fav-card__info--title">新视频</div></a>';
        }
      }, 150);
    });

    const started = Date.now();
    const latest = await triggerHoverAction(document, 'fav', { type: 'favFolder', index: 1 });
    expect(Date.now() - started).toBeGreaterThanOrEqual(150);
    const model = extractHoverPanel('fav', latest as Element);
    if (model?.kind !== 'favPanel') throw new Error('kind');
    expect(model.folders[1]?.active).toBe(true);
    expect(model.items.map((it) => it.title)).toEqual(['新视频']);
  });

  it('收藏夹接口乱序返回：切到「歌」后旧的「稍后再看」结果晚到（data-mod 不符）→ 必须继续等到 custom 内容', async () => {
    const wrap = document.createElement('div');
    wrap.className = 'v-popover-wrap favorite-entry';
    const vp = document.createElement('div');
    vp.className = 'v-popover';
    vp.innerHTML = [
      '<div class="favorite-panel-popover"><div class="favorite-panel-popover__nav">',
      '<div class="tab-item tab-item--active"><span class="tab-item__title">默认收藏夹</span></div>',
      '<div class="tab-item"><span class="tab-item__title">稍后再看</span></div>',
      '<div class="tab-item"><span class="tab-item__title">歌</span></div>',
      '</div><div class="favorite-panel-popover__content"><div class="content-scroll">',
      '<a class="header-fav-card" data-mod="top_right_bar_window_default_collection" href="//www.bilibili.com/video/BV1old/"><div class="header-fav-card__info--title">旧视频</div></a>',
      '</div></div></div>',
    ].join('');
    wrap.appendChild(vp);
    document.body.appendChild(wrap);

    const folders = vp.querySelectorAll<HTMLElement>('.tab-item');
    folders[2]?.addEventListener('click', () => {
      folders[0]?.classList.remove('tab-item--active');
      folders[2]?.classList.add('tab-item--active');
      const scroll = vp.querySelector('.content-scroll');
      // 120ms：稍后再看的旧请求晚到（data-mod = view_later，不属于「歌」）
      setTimeout(() => {
        if (scroll) {
          scroll.innerHTML =
            '<a class="header-fav-card" data-mod="top_right_bar_window_view_later" href="//www.bilibili.com/list/watchlater?oid=1"><div class="header-fav-card__info--title">稍后视频</div></a>';
        }
      }, 120);
      // 350ms：歌 的正确结果到达（data-mod = custom_collection）
      setTimeout(() => {
        if (scroll) {
          scroll.innerHTML =
            '<a class="header-fav-card" data-mod="top_right_bar_window_custom_collection" href="//www.bilibili.com/video/BV1ge/"><div class="header-fav-card__info--title">歌视频</div></a>';
        }
      }, 350);
    });

    const started = Date.now();
    const latest = await triggerHoverAction(document, 'fav', { type: 'favFolder', index: 2 });
    expect(Date.now() - started).toBeGreaterThanOrEqual(350);
    const model = extractHoverPanel('fav', latest as Element);
    if (model?.kind !== 'favPanel') throw new Error('kind');
    expect(model.folders[2]?.active).toBe(true);
    expect(model.items.map((it) => it.title)).toEqual(['歌视频']);
  });

  it('收藏夹切到稍后再看：B站 立刻改写旧卡片的 href/data-mod（标题仍旧）→ 必须等标题换成新列表才返回', async () => {
    const wrap = document.createElement('div');
    wrap.className = 'v-popover-wrap favorite-entry';
    const vp = document.createElement('div');
    vp.className = 'v-popover';
    vp.innerHTML = [
      '<div class="favorite-panel-popover"><div class="favorite-panel-popover__nav">',
      '<div class="tab-item"><span class="tab-item__title">默认收藏夹</span></div>',
      '<div class="tab-item tab-item--active"><span class="tab-item__title">歌</span></div>',
      '<div class="tab-item"><span class="tab-item__title">稍后再看</span></div>',
      '</div><div class="favorite-panel-popover__content"><div class="content-scroll">',
      '<a class="header-fav-card" data-mod="top_right_bar_window_custom_collection" href="//www.bilibili.com/video/BV1ge/"><div class="header-fav-card__info--title">歌里的视频</div></a>',
      '</div></div></div>',
    ].join('');
    wrap.appendChild(vp);
    document.body.appendChild(wrap);

    const folders = vp.querySelectorAll<HTMLElement>('.tab-item');
    folders[2]?.addEventListener('click', () => {
      folders[1]?.classList.remove('tab-item--active');
      folders[2]?.classList.add('tab-item--active');
      const card = vp.querySelector('a.header-fav-card');
      // 80ms：B站 立刻把旧卡片 href/data-mod 改写成稍后再看格式（标题还是旧的）
      setTimeout(() => {
        card?.setAttribute('data-mod', 'top_right_bar_window_view_later');
        card?.setAttribute('href', '//www.bilibili.com/list/watchlater?oid=undefined&bvid=BV1ge');
      }, 80);
      // 350ms：接口返回，标题/内容真正换成稍后再看的视频
      setTimeout(() => {
        const scroll = vp.querySelector('.content-scroll');
        if (scroll) {
          scroll.innerHTML =
            '<a class="header-fav-card" data-mod="top_right_bar_window_view_later" href="//www.bilibili.com/list/watchlater?oid=1"><div class="header-fav-card__info--title">稍后再看的视频</div></a>';
        }
      }, 350);
    });

    const started = Date.now();
    const latest = await triggerHoverAction(document, 'fav', { type: 'favFolder', index: 2 });
    expect(Date.now() - started).toBeGreaterThanOrEqual(350);
    const model = extractHoverPanel('fav', latest as Element);
    if (model?.kind !== 'favPanel') throw new Error('kind');
    expect(model.folders[2]?.active).toBe(true);
    expect(model.items.map((it) => it.title)).toEqual(['稍后再看的视频']);
  });
});

describe('动态浮层下滑加载更多 + 头像数字稳定等待', () => {
  const dynCard = (title: string, id: string) =>
    `<a data-mod="top_right_bar_window_dynamic" href="//www.bilibili.com/video/${id}"><div class="header-dynamic-list-item"><div class="title-text">${title}</div></div></a>`;

  it('requestMoreDynamic：向 #biliHeaderDynScrollCon 派发 scroll，等原站追加条目后返回 vpop', async () => {
    document.body.innerHTML =
      '<div class="dynamic-entry"><div class="v-popover-wrap"><div class="v-popover">' +
      dynCard('动态一', 'BV1') +
      dynCard('动态二', 'BV2') +
      '</div></div></div>' +
      '<div id="biliHeaderDynScrollCon"></div>';
    const scroll = document.querySelector<HTMLElement>('#biliHeaderDynScrollCon')!;
    const vp = document.querySelector<HTMLElement>('.v-popover')!;
    let loaded = false;
    scroll.addEventListener('scroll', () => {
      loaded = true;
      vp.insertAdjacentHTML('beforeend', dynCard('动态三', 'BV3') + dynCard('动态四', 'BV4'));
    });

    const result = await requestMoreDynamic(document, 2, 400);
    expect(loaded).toBe(true);
    expect(result).toBe(vp);
    const model = extractHoverPanel('dynamic', vp);
    if (model?.kind !== 'feedList') throw new Error('kind');
    expect(model.items.map((it) => it.title)).toEqual(['动态一', '动态二', '动态三', '动态四']);

    // 已到底（scroll 不再追加）→ 超时返回 null
    expect(await requestMoreDynamic(document, 4, 100)).toBeNull();
  });

  it('avatar：关注数从 0 异步回填为真值后才就绪，不缓存 0', async () => {
    document.body.innerHTML =
      '<div class="header-avatar-wrap"><a class="header-entry-mini"></a><div class="v-popover-wrap"><div class="v-popover">' +
      '<div class="avatar-panel-popover">' +
      '<div class="coins-item"><a><span class="coin-item__text">硬币:</span><span class="coin-item__num">12</span></a></div>' +
      '<div class="coins-item"><a><span class="coin-item__text">B币:</span><span class="coin-item__num">0.5</span></a></div>' +
      '<div class="single-count-item"><div class="count-num">0</div><div class="count-text">关注</div></div>' +
      '<div class="single-count-item"><div class="count-num">0</div><div class="count-text">粉丝</div></div>' +
      '<div class="single-count-item"><div class="count-num">0</div><div class="count-text">动态</div></div>' +
      '</div></div></div></div>';
    const wrap = document.querySelector('.v-popover-wrap')!;
    setTimeout(() => {
      wrap.querySelector('.single-count-item .count-num')!.textContent = '100';
    }, 100);

    const vpop = await triggerHover(document, 'avatar', { timeoutMs: 2500 });
    expect(vpop).not.toBeNull();
    const model = extractHoverPanel('avatar', vpop!);
    if (model?.kind !== 'accountPanel') throw new Error('kind');
    expect(model.stats.find((s) => s.label === '关注')?.value).toBe('100');
  });

  it('readHoverModel：浮层打开期间可读到隐藏 vpop 异步回填后的最新统计（ADR 0068）', () => {
    document.body.innerHTML =
      '<div class="header-entry-mini"><div class="v-popover-wrap"><div class="v-popover">' +
      '<div class="avatar-panel-popover">' +
      '<div class="coins-item"><a><span class="coin-item__text">硬币:</span><span class="coin-item__num">12</span></a></div>' +
      '<div class="coins-item"><a><span class="coin-item__text">B币:</span><span class="coin-item__num">0.5</span></a></div>' +
      '<div class="single-count-item"><div class="count-num">0</div><div class="count-text">关注</div></div>' +
      '<div class="single-count-item"><div class="count-num">0</div><div class="count-text">粉丝</div></div>' +
      '<div class="single-count-item"><div class="count-num">0</div><div class="count-text">动态</div></div>' +
      '</div></div></div></div>';
    const first = readHoverModel(document, 'avatar');
    if (first?.kind !== 'accountPanel') throw new Error('kind');
    expect(first.stats.find((s) => s.label === '关注')?.value).toBe('0');

    document.querySelector('.single-count-item .count-num')!.textContent = '100';
    const second = readHoverModel(document, 'avatar');
    if (second?.kind !== 'accountPanel') throw new Error('kind');
    expect(second.stats.find((s) => s.label === '关注')?.value).toBe('100');
  });
});

describe('ADR 0074：收藏夹切换提速（缓存 / 已激活直返 / 可取消）', () => {
  function favWrapper(): { vp: HTMLElement; folders: HTMLElement[] } {
    const wrap = document.createElement('div');
    wrap.className = 'v-popover-wrap favorite-entry';
    const vp = document.createElement('div');
    vp.className = 'v-popover';
    vp.innerHTML = [
      '<div class="favorite-panel-popover"><div class="favorite-panel-popover__nav">',
      '<div class="tab-item tab-item--active"><span class="tab-item__title">默认收藏夹</span></div>',
      '<div class="tab-item"><span class="tab-item__title">歌</span></div>',
      '</div><div class="favorite-panel-popover__content"><div class="content-scroll">',
      '<a class="header-fav-card" data-mod="top_right_bar_window_default_collection" href="//www.bilibili.com/video/BV1old/"><div class="header-fav-card__info--title">旧视频</div></a>',
      '</div></div></div>',
    ].join('');
    wrap.appendChild(vp);
    document.body.appendChild(wrap);
    return { vp, folders: Array.from(vp.querySelectorAll<HTMLElement>('.tab-item')) };
  }

  it('收藏夹内容缓存：读写、空列表区分、LRU 上限 24、resetHoverCache 清空', () => {
    writeFavFolderCache('歌', [{ title: 'A', href: 'https://www.bilibili.com/video/BV1a/' }]);
    expect(readFavFolderCache('歌')?.[0]?.title).toBe('A');
    expect(readFavFolderCache('未访问')).toBeNull();
    writeFavFolderCache('空收藏夹', []);
    expect(readFavFolderCache('空收藏夹')).toEqual([]);
    for (let i = 0; i < 30; i++) {
      writeFavFolderCache(`f${i}`, [
        { title: `T${i}`, href: `https://www.bilibili.com/video/BV1x${i}/` },
      ]);
    }
    expect(readFavFolderCache('歌')).toBeNull();
    expect(readFavFolderCache('f29')?.[0]?.title).toBe('T29');
    expect(readFavFolderCache('f5')).toBeNull();
    resetHoverCache();
    expect(readFavFolderCache('f29')).toBeNull();
  });

  it('点当前已激活的收藏夹：不派发 click、不等待（旧实现会空等 2.5s 内容签名变化）', async () => {
    const { vp, folders } = favWrapper();
    let clicked = 0;
    folders[0]?.addEventListener('click', () => {
      clicked += 1;
    });
    const started = Date.now();
    const latest = await triggerHoverAction(document, 'fav', { type: 'favFolder', index: 0 });
    expect(latest).toBe(vp);
    expect(clicked).toBe(0);
    expect(Date.now() - started).toBeLessThan(80);
  });

  it('AbortSignal：连续点击时取消旧等待，立刻返回 null 并回调 onSettled(false)', async () => {
    const { vp, folders } = favWrapper();
    folders[1]?.addEventListener('click', () => {
      folders[0]?.classList.remove('tab-item--active');
      folders[1]?.classList.add('tab-item--active');
      setTimeout(() => {
        const scroll = vp.querySelector('.content-scroll');
        if (scroll) {
          scroll.innerHTML =
            '<a class="header-fav-card" data-mod="top_right_bar_window_custom_collection" href="//www.bilibili.com/video/BV1new/"><div class="header-fav-card__info--title">新视频</div></a>';
        }
      }, 400);
    });
    const controller = new AbortController();
    const settled: boolean[] = [];
    const started = Date.now();
    const pending = triggerHoverAction(
      document,
      'fav',
      { type: 'favFolder', index: 1 },
      { signal: controller.signal, onSettled: (v) => settled.push(v) },
    );
    setTimeout(() => controller.abort(), 30);
    const latest = await pending;
    expect(latest).toBeNull();
    expect(settled).toEqual([false]);
    expect(Date.now() - started).toBeLessThan(220);
  });
});

describe('ADR 0076：悬停浮层空闲预取（首次悬停提速）', () => {
  it('空闲回调后按顺序预取：动态隐藏 vpop 在首次悬停前就绪并进缓存，首次悬停不再派发 mouseenter', async () => {
    const wrap = makeLazyWrapper('dynamic-entry');
    let enters = 0;
    wrap.addEventListener('mouseenter', () => {
      enters += 1;
    });
    const win = window as unknown as Record<string, unknown>;
    const origRic = win.requestIdleCallback;
    const origCancel = win.cancelIdleCallback;
    win.requestIdleCallback = (cb: () => void) => {
      cb();
      return 1;
    };
    win.cancelIdleCallback = () => undefined;
    try {
      const stop = scheduleHoverPrewarm(document);
      await new Promise((r) => setTimeout(r, 40));
      expect(enters).toBe(1);
      expect(readHoverModel(document, 'dynamic')).not.toBeNull();
      // 用户首次悬停：直接命中缓存，不再等接口 / 不再派发
      const vpop = await triggerHover(document, 'dynamic', { timeoutMs: 200 });
      expect(vpop).not.toBeNull();
      expect(enters).toBe(1);
      stop();
    } finally {
      win.requestIdleCallback = origRic;
      win.cancelIdleCallback = origCancel;
    }
  });

  it('取消后不再继续预取后续入口', async () => {
    const dynamic = makeLazyWrapper('dynamic-entry');
    const fav = makeLazyWrapper('favorite-entry');
    let favEnters = 0;
    fav.addEventListener('mouseenter', () => {
      favEnters += 1;
    });
    const win = window as unknown as Record<string, unknown>;
    const origRic = win.requestIdleCallback;
    const origCancel = win.cancelIdleCallback;
    const holder: { cb: (() => void) | null } = { cb: null };
    win.requestIdleCallback = (cb: () => void) => {
      holder.cb = cb;
      return 1;
    };
    win.cancelIdleCallback = () => undefined;
    try {
      const stop = scheduleHoverPrewarm(document);
      expect(holder.cb).not.toBeNull();
      stop();
      holder.cb?.();
      await new Promise((r) => setTimeout(r, 40));
      expect(dynamic.querySelector('.v-popover')).toBeNull();
      expect(favEnters).toBe(0);
    } finally {
      win.requestIdleCallback = origRic;
      win.cancelIdleCallback = origCancel;
    }
  });

  it('预取顺序：动态 / 收藏 / 历史 / 消息 / 头像优先，覆盖全部 10 个入口', () => {
    expect(HOVER_PREWARM_KEYS.slice(0, 5)).toEqual(['dynamic', 'fav', 'history', 'msg', 'avatar']);
    expect([...HOVER_PREWARM_KEYS].sort()).toEqual(Object.keys(ORIG_HOVER_WRAPPERS).sort());
  });

  it('无 requestIdleCallback 环境（jsdom 默认）→ 不预取、返回可调用取消函数', () => {
    const wrap = makeLazyWrapper('dynamic-entry');
    let enters = 0;
    wrap.addEventListener('mouseenter', () => {
      enters += 1;
    });
    const stop = scheduleHoverPrewarm(document);
    stop();
    expect(enters).toBe(0);
  });
});
