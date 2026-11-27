/**
 * BV 号四态渲染模型的判据（2026-11-23，PLAN §3-B / §2）。
 *
 * ## 这个文件守什么
 *
 * `buildBvState()` 是**唯一**的 stale 判据（`page-state.ts` 的 `setPageKey()`
 * 里刻意没写那条判据 —— 它在 PGC 换集时根本不会被调用，写进去就是死代码）。
 * 所以这里每一个分支都必须钉住，否则界面会**谎报 BV**：
 *
 * | 写错了会怎样 | 用户看到 |
 * | --- | --- |
 * | `epId` 与 `pageKey` 不等时仍返回 `ready` | 换集后**上一集的 BV**（而且可点、能复制进剪贴板） |
 * | `bvid === undefined` 时返回 `absent` | 每个刚打开的番剧页**先闪一下「没有 BV 号」** |
 * | UGC 读 `pageView` 而不是 `playInfo` | SPA 换片后**上一片的 BV**（`report()` 一生只跑两次） |
 * | `ss` 形态也去比 `epId` | 首屏永远「读取中…」（没有操作数） |
 *
 * ## 反向验证（AGENTS.md §1.5）
 *
 * 把 `buildBvState()` 里 `if (pageView.pageKey !== expectedKey) return {kind:'loading'};`
 * 那一行删掉 → 「换集后必须 loading」那条必红。
 */

import { describe, expect, it } from 'vitest';

import { buildBvState, type BvState } from '../../../src/content/panel/panel-data';
import type { PageTracksView } from '../../../src/shared/types/playinfo';
import type { PlayPageInfo } from '../../../src/shared/utils/video-page';

/**
 * 一份最小的 `PageTracksView`。
 *
 * 只填本函数读的字段（`pageKey` / `bvid`）—— 其余用 `as` 断言绕开，
 * 因为那些字段（`primary` / `playback` / `diff`）与 BV 判据**毫无关系**，
 * 在这里造它们只会让"改坏了什么"变得难读。
 */
function view(pageKey: string, bvid?: string): PageTracksView {
  return {
    pageKey,
    p: 1,
    updatedAt: 0,
    primary: {
      usable: false,
      reason: 'absent',
      capability: null,
      user: null,
      mid: null,
      loggedIn: 'unknown',
    },
    playback: null,
    diff: null,
    /**
     * ⚠️ 用条件展开而不是 `bvid`。
     *
     * `tsconfig` 开了 `exactOptionalPropertyTypes`，`bvid?: string` 不接受显式
     * `undefined`。而这里**必须**能造出"字段缺席"那个形状 —— 它与 `''`
     * 的语义差别正是本文件要守的东西（硬约定 22）。
     */
    ...(bvid !== undefined ? { bvid } : {}),
  };
}

const VIDEO_PAGE: PlayPageInfo = { kind: 'video', bvid: 'BV1jt421t7XH', p: 1 };
const FESTIVAL_PAGE: PlayPageInfo = {
  kind: 'festival',
  pageKey: 'COLMO2026',
  bvid: 'BV1ydeX65Edn',
  p: 1,
};

describe('buildBvState：非播放页', () => {
  it('pageKind === other → not-play-page（整块不渲染）', () => {
    const bv = buildBvState({ pageKind: 'other', playInfo: null, pageView: null });
    expect(bv).toEqual({ kind: 'not-play-page' });
  });

  it('pageKind 说 play 但 playInfo 是 null → 也归 not-play-page（不猜）', () => {
    /**
     * 这个组合在生产环境里不该出现（两者同源），但一旦出现，往下走会落到
     * `playInfo.kind` 的 `default` —— 那是个不存在的状态。
     * 宁可当成"非播放页不渲染"，也不要猜一个 BV。
     */
    const bv = buildBvState({ pageKind: 'play', playInfo: null, pageView: null });
    expect(bv).toEqual({ kind: 'not-play-page' });
  });
});

describe('buildBvState：UGC / 活动页（BV 从 URL 现派生）', () => {
  it('★ 普通视频页 → ready，bvid 来自 playInfo（不读 pageView）', () => {
    const bv = buildBvState({ pageKind: 'play', playInfo: VIDEO_PAGE, pageView: null });
    expect(bv).toEqual({ kind: 'ready', bvid: 'BV1jt421t7XH' });
  });

  it('★ UGC 换片后 pageView 里是旧值 → 仍然用 playInfo 的新值', () => {
    /**
     * 真机链条（PLAN §3-A）：`report()` 一次页面生命周期只跑两次，
     * SPA 换片后**不重跑** → `pageState.pageKey` 停在上一片。
     * 若这里读 `pageView.pageKey` 当 BV，界面就会把**上一片**显示成当前值。
     *
     * 反例：把 `playInfo.bvid` 换成 `pageView.pageKey` → 本条必红。
     */
    const staleView = view('BV1OLDoldold', 'BV1OLDoldold');
    const bv = buildBvState({
      pageKind: 'play',
      playInfo: VIDEO_PAGE,
      pageView: staleView,
    });
    expect(bv).toEqual({ kind: 'ready', bvid: 'BV1jt421t7XH' });
    expect(bv).not.toEqual({ kind: 'ready', bvid: 'BV1OLDoldold' });
  });

  it('活动页 → ready，bvid 来自 query（parseFestivalPage 已做全串校验）', () => {
    const bv = buildBvState({ pageKind: 'play', playInfo: FESTIVAL_PAGE, pageView: null });
    expect(bv).toEqual({ kind: 'ready', bvid: 'BV1ydeX65Edn' });
  });
});

describe('★ buildBvState：PGC 的 stale 判据（本文件最重要的一组）', () => {
  const EP_PAGE: PlayPageInfo = { kind: 'pgc', epId: '341219', seasonId: null };

  it('★ epId 与 pageKey 不等 → loading（**不是** ready，也**不是** absent）', () => {
    /**
     * 现场：用户点了 ep341218 → ep341219，URL 立刻变了，
     * 而 `pageState` 里还是上一集的 key 与上一集的 BV。
     * 这时显示 `ready + BV1Xy4y1v7Mj`（上一集的）就是**谎报**。
     *
     * 反例：删掉 `buildBvState()` 里那条 `pageKey !== expectedKey` 判断 →
     * 本条会拿到 `{kind:'ready', bvid:'BV1Xy4y1v7Mj'}` → 必红。
     */
    const staleView = view('ep:341218', 'BV1Xy4y1v7Mj');
    const bv = buildBvState({ pageKind: 'play', playInfo: EP_PAGE, pageView: staleView });
    expect(bv).toEqual({ kind: 'loading' });
    expect(bv.kind, 'stale 不许画成 ready').not.toBe('ready');
    expect(bv.kind, 'stale 不等于"确定没有"').not.toBe('absent');
  });

  it('epId 与 pageKey 相等 + 有合法 BV → ready', () => {
    const bv = buildBvState({
      pageKind: 'play',
      playInfo: EP_PAGE,
      pageView: view('ep:341219', 'BV1Lv41147sE'),
    });
    expect(bv).toEqual({ kind: 'ready', bvid: 'BV1Lv41147sE' });
  });

  it('epId 相等但 pageView 是 null → loading（还没报到，不许说"没有"）', () => {
    const bv = buildBvState({ pageKind: 'play', playInfo: EP_PAGE, pageView: null });
    expect(bv).toEqual({ kind: 'loading' });
  });

  it('★ epId 相等但 bvid === undefined → loading，**不是** absent', () => {
    /**
     * 硬约定 22：`undefined` = 还没读到。画成 `absent`（「这个页面没有 BV 号」）
     * 会让每个刚打开的番剧页先闪一下错误的结论。
     *
     * 反例：把 `if (bvid === '') return {kind:'absent'}` 改成
     * `if (!bvid) return {kind:'absent'}` → 本条必红。
     */
    const bv = buildBvState({
      pageKind: 'play',
      playInfo: EP_PAGE,
      pageView: view('ep:341219'),
    });
    expect(bv).toEqual({ kind: 'loading' });
    expect(bv.kind).not.toBe('absent');
  });

  it("epId 相等且 bvid === '' → absent（读到了，确定是空）", () => {
    const bv = buildBvState({
      pageKind: 'play',
      playInfo: EP_PAGE,
      pageView: view('ep:341219', ''),
    });
    expect(bv).toEqual({ kind: 'absent' });
  });

  it('bvid 是非法串（被绕开边界伪造进来）→ loading，不显示假值', () => {
    /**
     * 边界校验（`parseEpIdentity` / `readBvidFromSsr`）已经挡住这类值。
     * 走到这里说明有人绕过了边界 —— 那时"显示读取中"比"显示一个假 BV"
     * 诚实（而且那个值会被复制进剪贴板）。
     */
    const bv = buildBvState({
      pageKind: 'play',
      playInfo: EP_PAGE,
      pageView: view('ep:341219', 'av12345'),
    });
    expect(bv).toEqual({ kind: 'loading' });
  });
});

describe('★ buildBvState：ss 形态（没有 epId 可比）', () => {
  /**
   * 实测事实（EVIDENCE §A-3-b ①③）：
   *   - `ss28747` **不会**被 redirect 成 `ep`
   *   - 首屏 `arc.bvid` 有值且与官方 season 接口逐字一致
   *   - **点选集后 URL 立刻变成 `ep` 形态** → 真要判 stale 时操作数必然存在
   *
   * 所以 `ss` 首屏不判 stale 是**对的**，不是漏判。
   */
  const SS_PAGE: PlayPageInfo = { kind: 'pgc', epId: null, seasonId: '28747' };

  it('★ ss 形态 + 有 bvid → ready（依据是"此刻尚未换集"）', () => {
    const bv = buildBvState({
      pageKind: 'play',
      playInfo: SS_PAGE,
      pageView: view('ss:28747', 'BV1DxYP62EF3'),
    });
    expect(bv).toEqual({ kind: 'ready', bvid: 'BV1DxYP62EF3' });
  });

  it('ss 形态 + 没有 bvid → loading（不是 absent）', () => {
    const bv = buildBvState({
      pageKind: 'play',
      playInfo: SS_PAGE,
      pageView: view('ss:28747'),
    });
    expect(bv).toEqual({ kind: 'loading' });
  });

  it('★ ss 首屏的 BV 每次从 pageView 现读（同一个 URL 可能是不同集）', () => {
    /**
     * 实测：同一个 `ss28747` 两次打开给出**不同的 BV**
     * （`BV17BaA6dERY` → `BV1DxYP62EF3`，页面按续播进度自动选集）。
     * 所以任何"URL → bvid"缓存都是错的 —— 这里两次调用必须各自取到
     * 传进来的那一份，不许记住上一次的结果。
     */
    const first = buildBvState({
      pageKind: 'play',
      playInfo: SS_PAGE,
      pageView: view('ss:28747', 'BV17BaA6dERY'),
    });
    const second = buildBvState({
      pageKind: 'play',
      playInfo: SS_PAGE,
      pageView: view('ss:28747', 'BV1DxYP62EF3'),
    });
    expect(first).toEqual({ kind: 'ready', bvid: 'BV17BaA6dERY' });
    expect(second).toEqual({ kind: 'ready', bvid: 'BV1DxYP62EF3' });
  });
});

describe('BvState 的形状（钉住"不许加 source"）', () => {
  it('★ ready 态只有一个额外字段 bvid —— 没有 source', () => {
    /**
     * 架构评审 Q3：`source: 'url'|'ssr'|'playview'` 没有 UI 消费，留着会被
     * 下一个人拿去做判断依据，长出**第二个判据源**。
     *
     * 这条断言钉住形状：真有人加了 `source`，`toEqual` 会红。
     */
    const bv: BvState = buildBvState({
      pageKind: 'play',
      playInfo: VIDEO_PAGE,
      pageView: null,
    });
    expect(bv).toEqual({ kind: 'ready', bvid: 'BV1jt421t7XH' });
    expect(Object.keys(bv).sort()).toEqual(['bvid', 'kind']);
  });
});
