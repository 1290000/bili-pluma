// @vitest-environment jsdom

/**
 * 面板数据层的单测（1.1.0 阶段 2，T1）。
 *
 * ## 这个文件守什么
 *
 * `panel-data.ts` 里的判据全部是**"面板会不会谎报"**那一类：
 *
 * | 场景 | 必须 | 反例（改坏了会怎样） |
 * | --- | --- | --- |
 * | 非播放页 | `unlock === null` | 首页显示「等待取流…」，用户一直等一个不会来的东西 |
 * | 总开关关着 | `unlock === null` | 停用状态却显示画质卡，描述一件不存在的事 |
 * | `proxy/status` 拿不到 | `snapshot === null`，胶囊「未知」 | 编一个「已接管」 |
 * | `account/summary` 拿不到 | `unknown: true` 且**不**说"未配置" | 引导用户去扫一个已经存在的号 |
 * | 只改一个布尔项 | 另外三个原样不变 | 写回时把其余三个重置成缺省值 |
 *
 * 前四条来自 `02-ui-spec.md` §3 与 `summary-view.ts` 里真机踩过的记录。
 * 第五条来自 `ui-prefs-store.ts` 的整块覆盖语义（ADR 0033 决定五）。
 */

import { describe, expect, it } from 'vitest';

import {
  buildPanelModel,
  buildPopupSnapshot,
  buildQualityView,
  describeAdDebugCaveat,
  patchCleanOption,
  toggleHideCategory,
} from '../../../src/content/panel/panel-data';
import {
  DEFAULT_CLEAN_OPTIONS,
  type CleanOptions,
} from '../../../src/content/site-clean/clean-options';
import type { PopupAccount, PopupSnapshot } from '../../../src/core/ui/popup-state';
import type { PrimaryCard } from '../../../src/shared/utils/primary-card';
import type { PlayPageInfo } from '../../../src/shared/utils/video-page';

/** 一个"已接管"的最小快照 */
function snapshot(overrides: Partial<PopupSnapshot> = {}): PopupSnapshot {
  return {
    proxy: { enabled: true, hasCredential: true, ruleCount: 3 },
    configured: true,
    account: {
      uname: '播',
      mid: 2,
      vipLabel: 'annual',
      expireAt: null,
      healthy: true,
      checkedAt: 0,
      reason: null,
    },
    buckets: [],
    page: { kind: 'play' },
    ...overrides,
  };
}

const PRIMARY: PrimaryCard = { uname: '主', level: 6, loggedIn: 'yes', source: 'live' };

/**
 * 一个"当前页确实是个视频页"的 `PlayPageInfo`（2026-11-23，PLAN §3-D）。
 *
 * `buildPanelModel()` 新增了必传的 `playInfo` —— 它是 BV 四态判据的操作数
 * （`buildBvState()` 要从里面现派生 UGC / 活动页的 bvid、比 PGC 的 epId）。
 * 本文件所有 `pageKind: 'play'` 的用例都该配一份它，否则
 * `pageKind: 'play'` + `playInfo: null` 会是一个生产环境不存在、只存在于
 * 测试 fixture 里的组合。
 */
const VIDEO_PAGE: PlayPageInfo = { kind: 'video', bvid: 'BV1xx411c7mD', p: 1 };

/** 一个最小的 `PageTracksView`（只要 `pageKey` 与 `loggedIn` 就能走到 `describeUnlock`） */
function pageView(): Parameters<typeof buildPanelModel>[0]['pageView'] {
  return {
    pageKey: 'BV1xx411c7mD',
    p: 1,
    updatedAt: 0,
    primary: {
      usable: false,
      reason: 'absent',
      capability: null,
      user: null,
      mid: null,
      loggedIn: 'yes',
    },
    playback: null,
    diff: null,
  };
}

describe('buildQualityView：非播放页不许编数据', () => {
  it('★ 非播放页即使传了解锁卡也必须丢弃（unlock === null）', () => {
    /**
     * `describeUnlock()` 在拿到 view 时会返回非 null —— 所以面板必须自己拦一道。
     * 反例：把 `pageKind === 'play' ? unlock : null` 改成 `unlock` → 本条必红。
     */
    const v = buildQualityView({
      view: { pill: '非播放页', tone: 'neutral' },
      unlock: { title: '等待取流…', badges: [], anchor: 'x', improved: false },
      proxyEnabled: true,
      pageKind: 'other',
      pageStateKind: 'ok',
    });
    expect(v.unlock).toBeNull();
    expect(v.pageKind).toBe('other');
  });

  it('非播放页不渲染任何解释文字（line 为 null）', () => {
    /**
     * `02-ui-spec.md` §3 状态 5 的定稿：非视频页**两处都不渲染**。
     * `describePopup()` 对 not-video 已经不返回 line，这里确认面板原样透传、不补文案。
     */
    const v = buildQualityView({
      view: { pill: '非播放页', tone: 'neutral' },
      unlock: null,
      proxyEnabled: true,
      pageKind: 'other',
      pageStateKind: 'ok',
    });
    expect(v.line).toBeNull();
    expect(v.pill).toBe('非播放页');
  });

  it('播放页正常显示解锁卡', () => {
    const unlock = {
      title: '已解锁',
      badges: ['4K'],
      anchor: '主账号最高 1080P',
      improved: true,
    };
    const v = buildQualityView({
      view: { pill: '已接管', tone: 'good' },
      unlock,
      proxyEnabled: true,
      pageKind: 'play',
      pageStateKind: 'ok',
    });
    expect(v.unlock).toEqual(unlock);
  });

  it('拿不到 proxy/status 时胶囊是「未知」，不编一个状态', () => {
    const v = buildQualityView({
      view: null,
      unlock: null,
      proxyEnabled: null,
      pageKind: 'play',
      pageStateKind: 'ok',
    });
    expect(v.pill).toBe('未知');
    expect(v.tone).toBe('neutral');
    expect(v.proxyEnabled).toBeNull();
  });

  /**
   * ## BV 与非播放页的两条"一刀切"（2026-11-23）
   *
   * 这条与上面 `unlock === null` 是**同一个纪律**：非播放页没有"当前这一集"
   * 这回事，所以 `bv` 必须被**强制覆盖**成 `not-play-page`，即使调用方
   * 明确传了 `ready`。
   *
   * ## ⚠️ 这两条曾经是零覆盖（实测）
   *
   * `panel-data.ts:511` 改成 `bv: input.bv ?? { kind: 'not-play-page' }`
   * 的变异跑 `panel-data.test.ts` + `panel/` + `design/` 共 **276 tests 全绿**
   * —— 没有任何测试碰到"非播放页 + 传了 ready"这个组合。
   *
   * 后果：从 PGC 跳到非播放页后，面板的画质 Tab 会继续显示上一页的 BV 号，
   * 用户点它复制，拿到的是一个**不属于当前页**的号。
   */
  it('★ 非播放页即使传了 ready 的 BV 也必须丢弃（一刀切成 not-play-page）', () => {
    const v = buildQualityView({
      view: { pill: '非播放页', tone: 'neutral' },
      unlock: null,
      proxyEnabled: true,
      pageKind: 'other',
      pageStateKind: 'ok',
      /** 故意传一个"看起来有值"的 BV —— 正是要被覆盖掉的那个 */
      bv: { kind: 'ready', bvid: 'BV1xx411c7mD' },
    });

    expect(v.bv, '非播放页不许显示上一页的 BV —— 用户会复制到一个不属于当前页的号').toEqual({
      kind: 'not-play-page',
    });
  });

  it('★ 非播放页的 loading 也一刀切成 absent（与 BV 同一条纪律）', () => {
    /**
     * `loading` 的兄弟分支（`panel-data.ts:506`）。与上面 BV 那条**必须成对存在** ——
     * 只测 BV 不测 loading 的话，将来有人只把 BV 那条修好、loading 那条漏掉，
     * 测试会绿。（这两条共用"非播放页不编数据"这个理由，不该只守一半。）
     *
     * ⚠️ `LoadingOutcome` 没有 `'loading'` 这个 kind —— 它有
     * `ok` / `absent` / `unanswered`（见 `loading-pane.ts:73`）。
     * 这里用 `unanswered` 是因为它是**唯一能让非播放页画出东西**的那一档
     * （`unanswered` 会画一个红环 + "读不到"，`absent` 才什么都不画）。
     * 拿 `absent` 去测"有没有被一刀切"是没有意义的 —— 传进去和切出来一样。
     */
    const v = buildQualityView({
      view: { pill: '非播放页', tone: 'neutral' },
      unlock: null,
      proxyEnabled: true,
      pageKind: 'other',
      pageStateKind: 'ok',
      loading: { kind: 'unanswered' },
    });

    expect(
      v.loading,
      '非播放页没有"读不到线路"这回事 —— 画一个红环等于让用户去查一条不存在的通道',
    ).toEqual({ kind: 'absent' });
  });
});

describe('★ 播放页：区分"等数据"与"通道断了"（2026-11-10 真机教训）', () => {
  /**
   * ## 为什么需要这一组
   *
   * 真机排查**猜了两次都没中**，根因是：`not-ready`（内容脚本在、数据还没到）
   * 与 `no-content-script`（通道断了）在 UI 上**完全同形**（都没有解锁卡）。
   *
   * 现在的规矩：
   * | pageStateKind | 播放页表现 |
   * | --- | --- |
   * | `not-ready` | 显示「等待取流…」占位 —— 用户该等一下 |
   * | `no-content-script` / `timeout` | **不摆占位** —— 摆了就是骗用户继续等 |
   * | `ok` 但 unlock 为 null | 不摆占位（开关关着等，由 describeUnlock 决定） |
   *
   * 非播放页**一律**不摆占位（那里本来就没有取流这回事）。
   */

  it('★ not-ready → 显示「等待取流…」占位', () => {
    const v = buildQualityView({
      view: { pill: '已接管', tone: 'good' },
      unlock: null,
      proxyEnabled: true,
      pageKind: 'play',
      pageStateKind: 'not-ready',
    });
    expect(v.unlock).not.toBeNull();
    expect(v.unlock?.title).toBe('等待取流…');
    expect(v.unlock?.badges).toEqual([]);
  });

  it('★ no-content-script → 不摆占位（通道断了不能说"等待中"）', () => {
    const v = buildQualityView({
      view: { pill: '已接管', tone: 'good' },
      unlock: null,
      proxyEnabled: true,
      pageKind: 'play',
      pageStateKind: 'no-content-script',
    });
    expect(v.unlock).toBeNull();
  });

  it('★ timeout → 不摆占位', () => {
    const v = buildQualityView({
      view: null,
      unlock: null,
      proxyEnabled: null,
      pageKind: 'play',
      pageStateKind: 'timeout',
    });
    expect(v.unlock).toBeNull();
  });

  it('非播放页即使 not-ready 也不摆占位（首页没有取流这回事）', () => {
    const v = buildQualityView({
      view: { pill: '非播放页', tone: 'neutral' },
      unlock: null,
      proxyEnabled: true,
      pageKind: 'other',
      pageStateKind: 'not-ready',
    });
    expect(v.unlock).toBeNull();
  });

  it('有 unlock 时原样用 unlock，不被占位覆盖', () => {
    const real = { title: '已解锁', badges: ['4K'], anchor: '主账号最高 1080P', improved: true };
    const v = buildQualityView({
      view: { pill: '已接管', tone: 'good' },
      unlock: real,
      proxyEnabled: true,
      pageKind: 'play',
      pageStateKind: 'ok',
    });
    expect(v.unlock).toEqual(real);
  });
});

describe('buildPopupSnapshot：缺消息时的降级', () => {
  it('★ 拿不到 proxy/status → snapshot 为 null（而不是编一个默认值）', () => {
    expect(
      buildPopupSnapshot({ proxy: null, account: null, buckets: [], pageKind: 'play' }),
    ).toBeNull();
  });

  it('有凭据就算已配置 —— 即使 account/summary 没回来', () => {
    /**
     * 与 `popup/main.tsx` 同一判据：两个来源任一为真。
     * `hasCredential` 是同步可读的硬证据（密文在不在），不依赖网络探测。
     */
    const s = buildPopupSnapshot({
      proxy: { enabled: true, hasCredential: true, ruleCount: 0 },
      account: null,
      buckets: [],
      pageKind: 'play',
    });
    expect(s?.configured).toBe(true);
  });

  it('没凭据也没 account + 默认身份 page → 已配置（浏览器账号可用）', () => {
    const s = buildPopupSnapshot({
      proxy: { enabled: false, hasCredential: false, ruleCount: 0 },
      account: null,
      buckets: [],
      pageKind: 'other',
    });
    expect(s?.configured).toBe(true);
  });

  it('没凭据也没 account + 显式 extension → 未配置', () => {
    const s = buildPopupSnapshot({
      proxy: { enabled: false, hasCredential: false, ruleCount: 0 },
      account: null,
      buckets: [],
      pageKind: 'other',
      streamingIdentity: 'extension',
    });
    expect(s?.configured).toBe(false);
  });

  it('pageKind 正确映射到 PopupSnapshot.page', () => {
    const play = buildPopupSnapshot({
      proxy: { enabled: true, hasCredential: true, ruleCount: 1 },
      account: null,
      buckets: [],
      pageKind: 'play',
    });
    const other = buildPopupSnapshot({
      proxy: { enabled: true, hasCredential: true, ruleCount: 1 },
      account: null,
      buckets: [],
      pageKind: 'other',
    });
    expect(play?.page.kind).toBe('play');
    expect(other?.page.kind).toBe('other');
  });
});

describe('buildPanelModel：主账号用实时值压过缓存（2026-11-16 真机 bug）', () => {
  /**
   * 现场：在播放页退出取流账号 → `account/remove` 清掉了主账号档案缓存 →
   * 面板的 `readPrimary()` 只读缓存 → A 卡停在「读取中…」，
   * **必须刷新整个页面**（缓存的唯一写入时机）才恢复。
   *
   * 这里守的是模型层的那一步：`pageView.primary.user` 必须真的被用上。
   */
  const READING: PrimaryCard = { uname: null, level: null, loggedIn: 'unknown', source: 'none' };

  function withLiveUser(uname: string, level: number | null) {
    const base = pageView();
    // `pageView()` 的返回类型带 `| null`（buildPanelModel 的入参形状），这里收窄
    if (!base) throw new Error('pageView() 恒为非 null');
    return { ...base, primary: { ...base.primary, user: { uname, face: null, level } } };
  }

  it('★ 缓存空了 + 播放页有实时 user → A 卡拿到昵称，不再停在「读取中…」', () => {
    const model = buildPanelModel({
      snapshot: snapshot(),
      pageView: withLiveUser('主号昵称', 6),
      primary: READING,
      clean: null,
      playInfo: VIDEO_PAGE,
      pageKind: 'play',
      accountKnown: true,
      pageStateKind: 'ok',
    });
    expect(model.account.primary.uname).toBe('主号昵称');
    expect(model.account.primary.level).toBe(6);
    // 反例：把 withLivePrimaryUser 那层去掉 → 这里会是 null（显示占位符）
    expect(model.account.primary.uname).not.toBeNull();
  });

  it('非播放页不吃这条路（那里没有 pageView，缓存空了就是空了）', () => {
    const model = buildPanelModel({
      snapshot: snapshot(),
      pageView: withLiveUser('主号昵称', 6),
      primary: READING,
      clean: null,
      playInfo: null,
      pageKind: 'other',
      accountKnown: true,
      pageStateKind: 'ok',
    });
    expect(model.account.primary.uname).toBeNull();
  });
});

/**
 * ## 总开关关着时：画质卡**照常渲染**，但报的是"本页事实"（2026-11-27，ADR 0046）
 *
 * 旧口径（本组原先守的东西）是「开关关着 → `unlock` 为 `null`，整块不画」。
 * 那条裁决的依据是：关掉开关后卡里仍写「主账号基线未知（本页没有 SSR 数据）」，
 * 而那时根本没在代理 —— 一行描述不存在事物的噪音。
 *
 * **观察对、结论错**：噪音的来源是"拿对比结论去回答一个没有对比的页面"，
 * 修法应该是换掉标题与锚点，而不是把整块删掉。双账号降级之后，
 * 「不登录」是正常用法 —— 整块不画会让用户看不到本页真实画质。
 *
 * 所以本组现在守两件事：
 * 1. 关着时**仍然有**画质卡（`title === '未接管'`，`improved === false`）
 * 2. 状态**读不到**时标题是「状态未知」，**不许**被当成"已接管"
 *    （旧实现传 `snapshot?.proxy.enabled !== false`，把 `null` 当成了 `true`）
 */
describe('buildPanelModel：总开关关着时画质卡报"本页事实"', () => {
  it('★★ 开关关着 → unlock **非 null**，标题「未接管」、improved=false', () => {
    /**
     * 反例：把 `panel-data.ts` 的调用改回 `describeUnlock(pageView, false)`
     * 的老形状（`describeUnlock` 里 `if (!proxyEnabled) return null`）
     * → 本条必红（unlock 变回 null）。
     */
    const model = buildPanelModel({
      snapshot: snapshot({ proxy: { enabled: false, hasCredential: true, ruleCount: 0 } }),
      pageView: pageView(),
      primary: PRIMARY,
      clean: null,
      playInfo: VIDEO_PAGE,
      pageKind: 'play',
      accountKnown: true,
      pageStateKind: 'ok',
      /**
       * ⚠️ 2026-11-28：判据改成"实际是否在替换"之后，**身份是必需输入**
       * （`page` 身份 = 本就不需要代理 → `false`；`extension` + 有凭据 + 开关开 → `true`）。
       * 不给身份 = 读不到 = 「状态未知」，那是另一条用例。
       */
      streamingIdentity: 'extension',
    });
    expect(model.quality.unlock).not.toBeNull();
    expect(model.quality.unlock?.title).toBe('未接管');
    expect(model.quality.unlock?.improved).toBe(false);
    expect(model.quality.proxyEnabled).toBe(false);
    expect(model.quality.pill).toBe('未接管');
  });

  it('★★ 开关状态读不到（`proxy.enabled === null`）→ 标题「状态未知」，不是"已接管"', () => {
    /**
     * 这是旧实现最实实在在的**谎报源**：`snapshot?.proxy.enabled !== false`
     * 把 `null`（读不到）和 `true`（开着）混成一个值，于是"不知道有没有在代理"
     * 会被画成「已解锁 / 等待取流…」—— 一条没有证据的能力声明。
     *
     * 反例：把调用改回 `snapshot?.proxy.enabled !== false` → 本条必红
     * （拿到的是「已解锁」而不是「状态未知」）。
     */
    const model = buildPanelModel({
      snapshot: snapshot({ proxy: { enabled: null as never, hasCredential: true, ruleCount: 0 } }),
      pageView: pageView(),
      primary: PRIMARY,
      clean: null,
      playInfo: VIDEO_PAGE,
      pageKind: 'play',
      accountKnown: true,
      pageStateKind: 'ok',
      /**
       * ⚠️ 身份要给 `extension`：否则 `proxyActive` 会**因为身份读不到**先落 `null`，
       * 本条就变成在测"身份未知"，而不是它想测的"开关状态读不到" ——
       * 两个变量混在一个断言里，正是本文件别处记过的那类事故。
       */
      streamingIdentity: 'extension',
    });
    expect(model.quality.unlock?.title).toBe('状态未知');
    expect(model.quality.unlock?.title).not.toBe('已解锁');
  });

  it('开关开着 + 播放页 → unlock 非 null', () => {
    const model = buildPanelModel({
      snapshot: snapshot(),
      pageView: pageView(),
      primary: PRIMARY,
      clean: null,
      playInfo: VIDEO_PAGE,
      pageKind: 'play',
      accountKnown: true,
      pageStateKind: 'ok',
    });
    expect(model.quality.unlock).not.toBeNull();
  });

  it('★★★ 真机现场（2026-11-28）：开关开 + **无凭据** → 「未接管」，不许说「无提升（源限制）」', () => {
    /**
     * ## 这条是用户当天报的 bug 的回归
     *
     * 真机日志（`pluma-log-20261128-173756.json`）：用户没登录扩展账号，
     * 「播放代理总开关 = 已开启（0 条路径规则）」—— 一条规则都没装，
     * 而画质卡写着「无提升（源限制） · 主账号最高 1080P」。
     *
     * 根因：旧代码把**用户开关**（`proxy.enabled`）当成了"在代理"，于是走
     * `proxyEnabled === true` 分支，拿 SSR 基线和页面自己那次取流做对比，
     * 两侧都是 1080P（id 80）→ 判成「无提升（源限制）」。
     *
     * 反例：把 `proxyActive` 改回 `snapshot.proxy.enabled` → 本条必红
     * （标题会变成「无提升（源限制）」）。
     */
    const cap1080 = {
      maxHeight: 1080,
      maxFrameRate: 30,
      maxFrameRateAtTopHeight: 30,
      hasHiRes: false,
      hasDolbyAudio: false,
      providesDolbyVision: false,
      topTrack: null,
      videoCount: 3,
      audioCount: 1,
      topQualityIds: [80],
    };
    const model = buildPanelModel({
      snapshot: snapshot({ proxy: { enabled: true, hasCredential: false, ruleCount: 0 } }),
      pageView: {
        pageKey: 'BV1xx411c7mD',
        p: 1,
        updatedAt: 0,
        primary: {
          usable: true,
          reason: 'ssr',
          capability: cap1080,
          user: null,
          mid: null,
          loggedIn: 'yes',
        },
        playback: { capability: cap1080 },
        diff: {
          heightGain: 0,
          frameRateGain: 0,
          hiResGained: false,
          dolbyAudioGained: false,
          dolbyVisionGained: false,
          improved: false,
        },
      },
      primary: PRIMARY,
      clean: null,
      playInfo: VIDEO_PAGE,
      pageKind: 'play',
      accountKnown: true,
      pageStateKind: 'ok',
      streamingIdentity: 'extension',
    });

    expect(model.quality.unlock?.title).toBe('未接管');
    expect(model.quality.unlock?.anchor).toBe('浏览器当前账号提供');
    expect(model.quality.unlock?.badges).toEqual(['1080P']);
    // 那句话把"我们没干活"说成了"视频源就到这儿了"—— 一个字都不许出现
    const shown = JSON.stringify(model.quality);
    expect(shown).not.toContain('无提升');
    expect(shown).not.toContain('源限制');
  });

  it('非播放页整体不画解锁卡', () => {
    const model = buildPanelModel({
      snapshot: snapshot({ page: { kind: 'other' } }),
      pageView: null,
      primary: { uname: null, level: null, loggedIn: 'unknown', source: 'none' },
      clean: null,
      playInfo: null,
      pageKind: 'other',
      accountKnown: true,
      pageStateKind: 'ok',
    });
    expect(model.quality.unlock).toBeNull();
    expect(model.quality.pill).toBe('非播放页');
  });

  it('★ account 没读到 → unknown 为 true，且不冒充"未配置"', () => {
    const model = buildPanelModel({
      snapshot: snapshot(),
      pageView: null,
      primary: PRIMARY,
      clean: null,
      playInfo: null,
      pageKind: 'other',
      accountKnown: false,
      pageStateKind: 'ok',
    });
    expect(model.account.unknown).toBe(true);
  });

  it('clean 为 null 时原样透传（UI 据此禁用开关，而不是当成全关）', () => {
    const model = buildPanelModel({
      snapshot: snapshot(),
      pageView: null,
      primary: PRIMARY,
      clean: null,
      playInfo: null,
      pageKind: 'other',
      accountKnown: true,
      pageStateKind: 'ok',
    });
    expect(model.clean).toBeNull();
  });

  it('snapshot 为 null 时账户区 unknown 为 true、hasCredential 为 false', () => {
    const model = buildPanelModel({
      snapshot: null,
      pageView: null,
      primary: PRIMARY,
      clean: null,
      playInfo: VIDEO_PAGE,
      pageKind: 'play',
      accountKnown: false,
      pageStateKind: 'ok',
    });
    expect(model.account.unknown).toBe(true);
    expect(model.account.hasCredential).toBe(false);
    expect(model.quality.proxyEnabled).toBeNull();
  });
});

describe('patchCleanOption：只改一个键（读—改—写的"改"）', () => {
  it('★ 只改 adEnabled，另外三个原样不变', () => {
    /**
     * `writeCleanOptionFlags()` 是**整块覆盖**。这条断言钉住"调用方手里必须是完整集合"。
     * 反例：把 `{...current, [key]: next}` 改成 `{[key]: next}` → 本条必红，
     * 表现为另外三个开关在页面上被静默重置成缺省值。
     */
    const current: CleanOptions = {
      adEnabled: false,
      adPreserveEventBanner: true,
      adDebug: true,
      adPreserveDynamicPromo: true,
      adPreserveLiveBanner: true,
      homeHideSwipe: true,
    };
    const next = patchCleanOption(current, 'adEnabled', true);

    expect(next.adEnabled).toBe(true);
    expect(next.adPreserveEventBanner).toBe(true);
    expect(next.adDebug).toBe(true);
    expect(next.homeHideSwipe).toBe(true);
    // 四个键一个都不能少
    expect(Object.keys(next).sort()).toEqual(Object.keys(DEFAULT_CLEAN_OPTIONS).sort());
  });

  it('不修改传入的旧对象（纯函数）', () => {
    const current: CleanOptions = { ...DEFAULT_CLEAN_OPTIONS };
    const before = { ...current };
    patchCleanOption(current, 'adDebug', true);
    expect(current).toEqual(before);
  });
});

describe('describeAdDebugCaveat', () => {
  it('广告开 + 调试开 → 提示"不会隐藏"', () => {
    expect(
      describeAdDebugCaveat({ ...DEFAULT_CLEAN_OPTIONS, adEnabled: true, adDebug: true }),
    ).toBe('调试模式开着：广告不会被隐藏，只会用红框标出。');
  });

  it('调试开但广告关 → 不需要提示（调试模式没意义，但也不误导）', () => {
    expect(
      describeAdDebugCaveat({ ...DEFAULT_CLEAN_OPTIONS, adEnabled: false, adDebug: true }),
    ).toBeNull();
  });

  it('广告开但调试关 → 不需要提示（正常隐藏）', () => {
    expect(
      describeAdDebugCaveat({ ...DEFAULT_CLEAN_OPTIONS, adEnabled: true, adDebug: false }),
    ).toBeNull();
  });
});

describe('toggleHideCategory', () => {
  it('勾选会加入，取消会移除', () => {
    expect(toggleHideCategory([], '番剧', true)).toEqual(['番剧']);
    expect(toggleHideCategory(['番剧', '电影'], '番剧', false)).toEqual(['电影']);
  });

  it('重复勾选不产生重复项', () => {
    expect(toggleHideCategory(['番剧'], '番剧', true)).toEqual(['番剧']);
  });

  it('不修改传入数组', () => {
    const cur = ['番剧'];
    toggleHideCategory(cur, '电影', true);
    expect(cur).toEqual(['番剧']);
  });
});

describe('PopupAccount 形状自检', () => {
  it('本文件用的 account 字面量与 PopupAccount 对齐（防类型漂移）', () => {
    const a: PopupAccount = {
      uname: '播',
      mid: 2,
      vipLabel: 'annual',
      expireAt: null,
      healthy: true,
      checkedAt: 0,
      reason: null,
    };
    expect(a.vipLabel).toBe('annual');
  });
});
