// @vitest-environment jsdom

/**
 * ## 步骤 3：`same-identity` 不许遮蔽其他诊断（`tipFor()` 的优先级）
 *
 * ### 修的是什么 bug
 *
 * 单账号模式（取流号 == 页面身份号）下 `primary.usable` 恒为 `false`。
 * 若那一行照旧带 `ok: false`，`tipFor()` 的**第一个 `return`** 就是
 * 「主账号基线不可用」（`collect.ts` 里 `primaryRow` 排在最前），于是：
 *
 *   - 「代理已关闭，所有请求以主账号身份发出」
 *   - 「代理开了但全局规则没装上」
 *   - 「标签页规则为 0」（正常）
 *
 * ……**全部不可能被用户看到**。而用户此刻最需要看的恰恰是这些。
 *
 * 更严重的是：它把一个**正常状态**报成异常。他的号本来就只有这一个，
 * 什么都不缺，却在诊断台顶部看到红字说基线坏了。
 *
 * ### 修法（采用 `collect.ts` 已有的三态设计，不扩 `DiagRow` 类型）
 *
 * | `ok` | 含义 | `tipFor` 行为 |
 * | --- | --- | --- |
 * | `undefined` | 中性（不需要关注） | **不报警**，往下走到别的行 |
 * | `false` | 确实坏了 | 报警 |
 * | `true` | 正常 | 往下走 |
 *
 * `same-identity` 就是第三态。所以修复是**不给那一行设 `ok`**，
 * 而不是改 `tipFor()` 的排序 —— 改排序要扩公共类型，收益只有一个枚举值。
 *
 * ### 反例（改回去必须变红）
 *
 * 1. 把 `...(neutral ? {} : { ok: primary.usable })` 改回 `ok: primary.usable`
 *    → 「不遮蔽」那几条全红
 * 2. 把 `neutral` 判据写成 `ok: primary.usable || neutral`（标成"正常 ✓"）
 *    → 「中性 ≠ 正常」那条红
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  queryPageState: vi.fn(),
}));

vi.mock('@platform/page/page-state-client', () => ({
  queryPageState: (...a: unknown[]) => mocks.queryPageState(...a),
}));

import { collectFacts, tipFor } from '@platform/diagnostics/collect';
import { computeOverview } from '@core/diagnostics/overview';
import type { Capability, PageTracksView, PrimaryBaselineReason } from '@shared/types/playinfo';

const CAP: Capability = {
  maxHeight: 1080,
  maxFrameRate: 60,
  maxFrameRateAtTopHeight: 60,
  hasHiRes: false,
  hasDolbyAudio: false,
  providesDolbyVision: false,
  topTrack: null,
  videoCount: 3,
  audioCount: 2,
  topQualityIds: [80],
};

function view(
  reason: PrimaryBaselineReason,
  usable: boolean,
  cap: Capability | null,
): PageTracksView {
  return {
    pageKey: 'BV1jt421t7XH',
    p: 1,
    updatedAt: 0,
    // 假 mid：本文件只关心 reason 对 `ok` 三态的影响，mid 值无意义
    primary: { usable, reason, capability: cap, user: null, mid: '12345', loggedIn: 'yes' },
    playback: { capability: CAP },
    diff: {
      heightGain: 0,
      frameRateGain: 0,
      hiResGained: false,
      dolbyAudioGained: false,
      dolbyVisionGained: false,
      improved: false,
    },
  };
}

/** 装一套 chrome：总开关**开着**、规则齐全 —— 这样除基线外没有别的报警源 */
function installChrome(): void {
  vi.stubGlobal('chrome', {
    runtime: {
      sendMessage: async (m: { type?: string }) => {
        if (m.type === 'proxy/status')
          return { type: 'proxy/status:ok', enabled: true, ruleCount: 2 };
        if (m.type === 'diag/facts') {
          return {
            type: 'diag/facts:ok',
            facts: {
              incognitoAllowed: true,
              windows: { total: 1, incognito: 0 },
              cookieStores: ['0'],
              // 全局路径规则有、标签页规则有 = 视频页正在被代理
              dnrRuleIds: { path: [10001], tab: [20001] },
            },
          };
        }
        return { type: 'stats/recent:ok', buckets: [] };
      },
      getManifest: () => ({ version: '0.0.0-test', incognito: 'split' }),
    },
    storage: { local: { get: async () => ({}) } },
  });
}

beforeEach(() => {
  mocks.queryPageState.mockReset();
  mocks.queryPageState.mockResolvedValue({ kind: 'no-tab' });
  installChrome();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

async function rowsFor(v: PageTracksView) {
  return collectFacts({ pageView: v });
}

/**
 * 取基线那一行的形状断言入口。
 *
 * ⚠️ 类型里必须带 `informational`：第五处改动（播放页 `absent` 打纯展示标记）
 * 之后，这条用例的断言就落在这个字段上。只写 `ok` 会让属性断言在类型层面
 * 看不到它 —— 运行时能读到但 tsc 报错，等于测试写不进去。
 *
 * ⚠️ 也必须带 `title`：2026-11-27 起 `baselineTitle` 按 reason 分三档，
 * 用例要断言「是结构，不是解析故障」这句。`DiagRow` 本来就有 `title?`，
 * 这里只是本地收窄类型漏了它（运行时一直存在）。
 */
function baselineRow(
  rows: {
    label: string;
    value: string;
    ok?: boolean;
    informational?: boolean;
    title?: string;
  }[],
) {
  return rows.find((r) => r.label.startsWith('主账号基线'));
}

describe('same-identity：基线那一行是**中性**，不是失败', () => {
  it('不设 ok 字段（三态里的"不需要关注"）', async () => {
    const rows = await rowsFor(view('same-identity', false, null));
    const row = baselineRow(rows);

    expect(row).toBeDefined();
    // 关键断言：既不是 true 也不是 false，是 undefined
    expect(row?.ok).toBeUndefined();
    expect(Object.hasOwn(row ?? {}, 'ok')).toBe(false);
  });

  it('文案是「同一身份，无需基线」，**不带**警示符号', async () => {
    const rows = await rowsFor(view('same-identity', false, null));
    const row = baselineRow(rows);

    expect(row?.value).toContain('同一身份');
    // ⚠️ 不许有 ⚠️ —— 那是异常标记，这里是正常状态
    expect(row?.value).not.toContain('⚠️');
    // 也不许说"不可用"（读起来像故障）
    expect(row?.value).not.toContain('不可用');
  });
});

describe('same-identity：不许遮蔽其他诊断（本步的核心修复）', () => {
  it('tipFor() **不再**先报「主账号基线不可用」', async () => {
    const rows = await rowsFor(view('same-identity', false, null));
    const tip = tipFor(rows);

    expect(tip).not.toContain('主账号基线不可用');
  });

  it('tipFor() 会走到 DNR 那几条，如实报"规则齐全"', async () => {
    const rows = await rowsFor(view('same-identity', false, null));
    const tip = tipFor(rows);

    /**
     * 这是"遮蔽被解开"的直接证据：说明判据顺利穿过了
     * `primaryRow` → `proxyRow` → `pathRow` → `tabRow` 一路走到最后。
     */
    expect(tip).toContain('规则齐全');
  });

  /**
   * ## 反面：真正的失败**仍然**要报警
   *
   * 若为了修遮蔽而把 `primaryRow.ok === false` 整个删掉，
   * 那"主账号未登录 / SSR 缺失"这类**真该报**的场景就会静默。
   * 这条守的就是那个边界。
   */
  it('对照：真的失败（client-written）→ tipFor 仍然先报基线', async () => {
    const rows = await rowsFor(view('client-written', false, null));
    const tip = tipFor(rows);

    expect(tip).toContain('主账号基线不可用');
  });

  it('对照：absent（没有 SSR 数据）也是真失败 → 仍然先报', async () => {
    const rows = await rowsFor(view('absent', false, null));
    expect(tipFor(rows)).toContain('主账号基线不可用');
  });

  it('对照：正常可用基线（ssr）→ ok:true，且不报警', async () => {
    const rows = await rowsFor(view('ssr', true, CAP));
    const row = baselineRow(rows);

    expect(row?.ok).toBe(true);
    expect(tipFor(rows)).not.toContain('主账号基线不可用');
  });
});

/**
 * 活动页（festival）的 `absent` 是 HANDOFF 硬约定 21：
 * 那类页面只有 `window.__INITIAL_STATE__`，主账号基线技术上取不到。
 * 把它当异常会让活动页凭空多一红，还会遮蔽 tipFor 后面真正要看的结论。
 * 判据只能来自 `parsePlayPage()` 的结论（这里以 `playPageKind` 注入），
 * **不能**从 `pageKey` 猜 —— 活动页的 pageKey 也是 bvid。
 */
describe('festival：absent 是未知，不是异常', () => {
  it('★★ 活动页 absent → 不设 ok，文案如实说"本页数据源不含基线"，tipFor 不先报基线', async () => {
    const rows = await collectFacts({
      pageView: view('absent', false, null),
      playPageKind: 'festival',
    });
    const row = baselineRow(rows);
    expect(row).toBeDefined();
    expect(row?.ok).toBeUndefined();
    expect(row?.value).toContain('本页数据源不含基线');
    expect(tipFor(rows)).not.toContain('主账号基线不可用');
  });

  it('★ 对照：普通视频页 absent 仍然是真失败（没有放宽判据）', async () => {
    const rows = await collectFacts({
      pageView: view('absent', false, null),
      playPageKind: 'video',
    });
    expect(baselineRow(rows)?.ok).toBe(false);
    expect(tipFor(rows)).toContain('主账号基线不可用');
  });

  it('★ 调用方没给 playPageKind 时保持旧口径（不猜页面类型）', async () => {
    const rows = await collectFacts({ pageView: view('absent', false, null) });
    expect(baselineRow(rows)?.ok).toBe(false);
  });
});

/**
 * 番剧页（`pgc`）的 `absent` —— 与活动页**结论相同、理由不同**。
 *
 * ADR 0024 :43 原话：主账号能力基线在 PGC 页「**没有，且不做**」。
 * 也就是说技术上有 `fetchPgcPlayurl`、能取，但产品决定不做主账号对比。
 *
 * 2026-11-23 真机日志 `ep:3854817` 实证：`absent` + `pgc` 被判成 `ok: false`
 * → 概览凭空多一个「异常」。那一行本来就不该存在。
 *
 * ⚠️ 文案必须与活动页**分开**，否则就是假话：活动页是"上游压根没有这个字段"，
 * 番剧页是"产品决定不做"。两类混成一句会误导下一个人去找一个不存在的字段。
 */
describe('pgc：absent 是产品决定不做，不是异常', () => {
  it('★★ 番剧页 absent → 不设 ok，文案含「番剧页按 ADR 0024 不做主账号对比」，tipFor 不先报基线', async () => {
    const rows = await collectFacts({
      pageView: view('absent', false, null),
      playPageKind: 'pgc',
    });
    const row = baselineRow(rows);
    expect(row).toBeDefined();
    // 中性：三态里的第三态，「不设 ok」而不是 `ok: true`（中性 ≠ 正常）
    expect(row?.ok).toBeUndefined();
    expect(row?.value).toContain('本页数据源不含基线');
    expect(row?.value).toContain('番剧页按 ADR 0024 不做主账号对比');
    expect(row?.value).not.toContain('活动页');
    expect(tipFor(rows)).not.toContain('主账号基线不可用');
  });

  it('★ 番剧页与活动页的文案必须**不同**（否则「分开说」就是假话）', async () => {
    /**
     * 这条钉住的是"文案按 kind 分档"这件事本身。
     *
     * 反向验证：把 `absentText` 两档合并成一句（或把 `pgc` 分支写成活动页那句）
     * → 本条必红。
     */
    const pgc = baselineRow(
      await collectFacts({ pageView: view('absent', false, null), playPageKind: 'pgc' }),
    );
    const festival = baselineRow(
      await collectFacts({ pageView: view('absent', false, null), playPageKind: 'festival' }),
    );
    expect(pgc?.value).not.toBe(festival?.value);
    expect(pgc?.value).toContain('ADR 0024');
    expect(festival?.value).toContain('活动页');
  });

  it('★ 对照：video 页 absent 仍然 ok:false（既有边界没被放宽）', async () => {
    const rows = await collectFacts({
      pageView: view('absent', false, null),
      playPageKind: 'video',
    });
    expect(baselineRow(rows)?.ok).toBe(false);
    expect(baselineRow(rows)?.value).not.toContain('ADR 0024');
  });

  it('★★ 番剧页 unparsable → informational:true 且不带 ok（2026-11-27 翻面，原「真故障」判断已废）', async () => {
    /**
     * ## 为什么上一轮「unparsable 是真故障，不许借 pgc 中性化」的判断是**错的**
     *
     * 上一轮的前提是「番剧页能取到 dash，解析不出轨道说明解析器坏了」。
     * 真机 `pluma-log-20261127-182334.json`（`ss:28747`）推翻了它：
     *
     * ```
     * factCounts = { good:13, warn:0, bad:1, unknown:0 }
     * {"label":"主账号基线 · ss:28747 P1","value":"有数据但解析不出轨道","ok":false}
     * ```
     *
     * 实测复现（同一份 `__playinfo__` 形状喂给真实解析链）：
     * ```
     * PGC SSR: { result: { video_info: { timelength, durl:[…], quality } } }
     * parsePlayurl  → { dash: null, durlLen: 1 }   ← 解析**成功**
     * capabilityOf  → null                          ← rank.ts:31-32 `if (!dash) return null`
     * reason        → 'unparsable'
     * ```
     *
     * ADR 0024 :82-84 原话：「实测 PGC 的 SSR 是纯 `durl`/`durls`、`type: 3`，
     * **没有 `dash`**，`durl` 里没有 `height`，反推不出档位。」
     *
     * ⇒ `unparsable` 在 PGC 页是**结构性必然**，与 `absent` 同类。
     * 「解析不出轨道」是**事实**（`REASON_TEXT` 照旧这么写，不掩盖观测），
     * 但它**不代表故障** —— 那本书里压根没有那一页。
     *
     * ## 两条断言必须同时成立
     *
     * 只打 `informational` 不设中性 → `ok:false` 仍会进 bad（概览照旧报红）；
     * 只中性化不打 `informational` → 落进 unknown（四格仍不干净）。
     */
    const rows = await collectFacts({
      pageView: view('unparsable', false, null),
      playPageKind: 'pgc',
    });
    const row = baselineRow(rows);
    expect(row).toBeDefined();
    expect(row?.informational, '纯展示行必须显式打 informational').toBe(true);
    expect(row?.ok, '既不带 ok:true 也不带 ok:false').toBeUndefined();
    expect(Object.hasOwn(row ?? {}, 'ok'), '不许写成 ok: undefined').toBe(false);
    // 观测事实不许被掩盖：「有数据但解析不出轨道」仍是正文
    expect(row?.value).toContain('有数据但解析不出轨道');
    // 但必须补一句"这属于正常"，否则用户读到的是故障
    expect(row?.value).toContain('只有 durl、没有 dash，属正常');
    expect(row?.title, 'title 要点明"是结构，不是解析故障"').toContain('结构，不是解析故障');
    expect(row?.title).toContain('ADR 0024');
    expect(tipFor(rows), 'tipFor 不许再先报「主账号基线不可用」').not.toContain('主账号基线不可用');
  });

  it('★★ 对照①：video 页 unparsable **仍 ok:false**（本轮最关键的边界护栏）', async () => {
    /**
     * ## 为什么这条是本轮最关键的护栏
     *
     * 上一轮我就是在「该不该放宽」上判错的（把 PGC 的结构性 unparsable
     * 当成真故障钉住了）。而本轮的方向相反 —— 从"不放宽"改成"放宽"。
     *
     * 两个方向都可能错，所以**必须有一条钉住 video 不受影响**：
     * 普通视频页的 `__playinfo__` **本该有 dash**，解析不出就是真故障
     * （取流被劫持 / 响应被改坏 / 解析器回归）。放宽到它等于把真故障藏起来。
     *
     * 反向验证：把 `'video'` 加进 `baselineNotApplicableOnPlayPage` 的 kind
     * 列表 → 本条必红（`ok` 会变 undefined）。
     */
    const rows = await collectFacts({
      pageView: view('unparsable', false, null),
      playPageKind: 'video',
    });
    const row = baselineRow(rows);
    expect(row?.ok, 'video 页 unparsable 是真故障，不许放宽').toBe(false);
    expect(row?.informational, 'video 页不许打成纯展示').toBeUndefined();
    expect(row?.value).not.toContain('属正常');
    expect(tipFor(rows)).toContain('主账号基线不可用');
  });

  it('★★ 番剧页 client-written → informational:true（ADR 0024 说这是 PGC 常态）', async () => {
    /**
     * ADR 0024 原文（「对既有代码的影响」节）：「PGC 页上 `primary.usable`
     * 仍然是 `false`（`reason` **通常是 `client-written`**），因为那份
     * `__playinfo__` 确实已被换成播放账号的流。」
     *
     * 也就是说 `client-written` 在 PGC 页是**最常见的**那一档 —— 上游给的
     * 就是取流账号身份的数据，不是我们的时序问题。与 `absent` 同性质。
     *
     * ⚠️ 文案必须与 `video` 页的 `client-written` 区分：那边数据源是页面自己写的
     * 就算是坏消息（可能还没写好），这边是设计如此。
     */
    const rows = await collectFacts({
      pageView: view('client-written', false, null),
      playPageKind: 'pgc',
    });
    const row = baselineRow(rows);
    expect(row?.informational).toBe(true);
    expect(row?.ok).toBeUndefined();
    expect(row?.value).toContain('取流账号');
    expect(row?.value).toContain('不做对比');
    expect(tipFor(rows)).not.toContain('主账号基线不可用');
  });

  it('★ 对照②：video 页 client-written 仍 ok:false（边界没被放宽）', async () => {
    const rows = await collectFacts({
      pageView: view('client-written', false, null),
      playPageKind: 'video',
    });
    expect(baselineRow(rows)?.ok).toBe(false);
  });

  it('★ 对照③：festival 页 unparsable 同样 informational（活动页与番剧页同性质）', async () => {
    /**
     * 活动页的 SSR 同样是纯 durl（无 dash）。两类页在 ADR 0024 里是
     * 同一句「没有，且不做」覆盖的，所以判据必须同档 —— 否则又是
     * 「文案说正常、计数仍 warn」那种口径分裂。
     */
    const rows = await collectFacts({
      pageView: view('unparsable', false, null),
      playPageKind: 'festival',
    });
    const row = baselineRow(rows);
    expect(row?.informational).toBe(true);
    expect(row?.ok).toBeUndefined();
  });

  it('★★ 番剧页 ssr → ok:true（排除了 ssr，真拿到基线照常计正常）', async () => {
    /**
     * `baselineNotApplicableOnPlayPage` 的判据是「**不是** `ssr`」。
     * 若把这个排除去掉，真的拿到可用基线（`capabilityOf` 非 null）的番剧页
     * 会被误打成纯展示 —— 那等于把**唯一一次成功**藏起来。
     *
     * 反向验证：注掉 `primary.reason !== 'ssr'` → 本条必红。
     */
    const rows = await collectFacts({
      pageView: view('ssr', true, CAP),
      playPageKind: 'pgc',
    });
    const row = baselineRow(rows);
    expect(row?.ok, 'ssr 是真基线，必须计正常').toBe(true);
    expect(row?.informational, 'ssr 不许打成纯展示').toBeUndefined();
    expect(row?.value).not.toContain('ADR 0024');
  });

  it('★ 番剧页 absent 与 unparsable 的文案必须**不同**（都中性化后仍要说得清）', async () => {
    /**
     * ⚠️ 这条原是「★ 番剧页的『技术上有基线』不变：reason 仍是 absent 时才中性」
     * —— 那个结论 2026-11-27 被真机 `ss:28747` 推翻（见上一条），标题已换。
     *
     * 它现在守的是另一件事：**两种 reason 的文案必须不同**。
     * 两者都中性化之后，若文案合并成一句，用户与排查者就分不清
     * 「页面没有这个数据源」和「有数据但里面没有那一栏」。
     *
     * 反向验证：把 `baselineNote` 的 `unparsable` 分支写成 `absent` 那句 → 本条红。
     */
    const absentRow = baselineRow(
      await collectFacts({ pageView: view('absent', false, null), playPageKind: 'pgc' }),
    );
    const unparsableRow = baselineRow(
      await collectFacts({ pageView: view('unparsable', false, null), playPageKind: 'pgc' }),
    );
    expect(absentRow?.value, '两种 reason 的文案必须不同').not.toBe(unparsableRow?.value);
    expect(absentRow?.value).toContain('本页数据源不含基线');
    expect(unparsableRow?.value).toContain('有数据但解析不出轨道');
  });

  it('★★ 番剧页 absent → 行带 informational:true，且**不带** ok（两条必须同时成立）', async () => {
    /**
     * ## 为什么光「不设 ok」不够
     *
     * 2026-11-23 端到端重放真机 19 行实证：
     *
     * ```
     * 【修复前】 good 13 / warn 0 / bad 1 / unknown 1   ← 用户日志的实际数字
     * 【只做中性化后】 good 13 / warn 0 / bad 0 / unknown 1   ← 异常没了，未知还在！
     * ```
     *
     * 那 1 个 unknown 只是**换了来源**：净化格被排掉，但基线行从 `ok:false`
     * 变成「不设 `ok`」之后，自己落进了 `computeOverview()` 的
     * `else add('unknown')`。三态纪律下这是必然 —— 中性 ≠ 正常。
     *
     * 用户裁决：这行性质与「对比结论 · 无法比较」完全一样（没有好坏之分、
     * 用户也无从行动），标 `informational` 让它不进四档。
     *
     * ## ⚠️ 两条断言必须一起，防"只删一半"
     *
     * 只删 `ok` → 仍落 unknown；只删 `informational` → 落回 unknown。
     * 任意一半单独回退都会让概览重新出现「未知」，所以两条都要钉。
     */
    const rows = await collectFacts({
      pageView: view('absent', false, null),
      playPageKind: 'pgc',
    });
    const row = baselineRow(rows);
    expect(row).toBeDefined();
    expect(row?.informational, '纯展示行必须显式打 informational').toBe(true);
    expect(row?.ok, '既不带 ok:true 也不带 ok:false').toBeUndefined();
    expect(Object.hasOwn(row ?? {}, 'ok'), '不许写成 ok: undefined').toBe(false);
  });

  it('★★ 对照：same-identity 行**不带** informational（两条路必须分开，含 pgc）', async () => {
    /**
     * ## 为什么这条对照是承重的
     *
     * `same-identity`（单账号模式，取流号 == 页面身份号）下这行说的是
     * 「同一身份，无需基线」—— 而「是否需要关注」在那种情形下**仍是有意义的
     * 信息**（用户会想知道自己只有一个号）。它落 `unknown` 是既有决策。
     *
     * 若把 `informational: true` 打成无条件（或误写成 `baselineIsNeutral`
     * 而不是 `baselineNotApplicableOnPlayPage`），same-identity 行会被一起
     * 打成纯展示，概览上连"你只有一个号"这件事都看不到了 —— 本条必红。
     *
     * ## ⚠️ 2026-11-27：`pgc` 必须进这个列表（上一轮漏了，实测抓出来的）
     *
     * 本轮新增了 `<kind> && reason !== 'same-identity'` 这个合取项。我先按
     * 上一轮的 `[undefined, 'video']` 跑反向验证（去掉那个合取项）——
     * **26 条全绿**，一个都没红。
     *
     * 原因：`same-identity` 在 `pgc` 页才会命中共取项（`video` 不在 kind 列表里、
     * `undefined` 也不在），而当时列表里恰好**没有 `pgc`**。
     * 也就是说那个排除条件在测试层面**无人承重** —— 删掉它没有任何东西会红。
     *
     * 补上 `'pgc'` 之后，去掉合取项 → 本条红（实测输出见交付报告）。
     * 这条提醒也适用于以后：**对照用例的 kind 列表必须覆盖被测条件能命中的那一档**，
     * 否则它不是护栏，是装饰。
     */
    for (const kind of [undefined, 'video', 'pgc', 'festival'] as const) {
      const rows = await collectFacts({
        pageView: view('same-identity', false, null),
        ...(kind === undefined ? {} : { playPageKind: kind }),
      });
      const row = baselineRow(rows);
      expect(
        row?.informational,
        `${String(kind)} 页的 same-identity 不许打成纯展示`,
      ).toBeUndefined();
      expect(row?.ok, '它仍走中性档（不设 ok）').toBeUndefined();
      // 文案也不许沾上播放页那几句（same-identity 有自己的一句）
      expect(row?.value).toContain('同一身份');
      expect(row?.value).not.toContain('ADR 0024');
    }
  });
});

/**
 * PGC / UGC 真机日志：两侧都是 2160p、取流号同样拿到 19 条视频轨，
 * "无提升"只是视频源没有更高档，不是故障。旧实现给这行 `ok: false`，
 * 概览凭空多一个异常。`CapabilityDiff` 没有可靠的"更弱"独立字段，
 * 所以统一走中性，既不报红也不谎报正常。
 */
describe('对比结论：无提升不是异常', () => {
  it('★★ improved:false（两侧相同）→ 不设 ok，正文精炼且口径在 title', async () => {
    const rows = await rowsFor(view('ssr', true, CAP));
    const row = rows.find((r) => r.label === '对比结论');
    expect(row).toBeDefined();
    expect(row?.ok).toBeUndefined();
    expect(row?.value).toBe('无提升（画质相同）');
    // "正常结论，不计入异常"是给排查者的口径说明，不占用户正文
    expect(row?.title).toContain('不计入异常');
  });

  it('★ improved:true 仍然 ok:true（真提升照常算正常）', async () => {
    const v = view('ssr', true, CAP);
    v.diff = {
      heightGain: 1080,
      frameRateGain: 0,
      hiResGained: false,
      dolbyAudioGained: false,
      dolbyVisionGained: false,
      improved: true,
    };
    const rows = await rowsFor(v);
    expect(rows.find((r) => r.label === '对比结论')?.ok).toBe(true);
  });
});

describe('same-identity：中性 ≠ 正常', () => {
  /**
   * 一条容易犯的错：为了让 `tipFor` 不报警，把 `ok` 设成 `true`。
   * 那样这行会被渲染成"正常 ✓"，而它其实只是"不适用" ——
   * 用户会以为基线是好的，去看画质对比时才发现没有对比。
   *
   * 所以必须**不设** `ok`，让三态如实表达"不需要关注"。
   */
  it('不许标成 ok:true（那会把"不适用"说成"正常"）', async () => {
    const rows = await rowsFor(view('same-identity', false, null));
    expect(baselineRow(rows)?.ok).not.toBe(true);
  });
});

/**
 * ## ★★ 端到端：真机 19 行 → 概览必须回到 `13 / 0 / 0 / 0`
 *
 * 这是「用户能否看到干净四格」的**唯一直接证据**。前面的用例都只盯单行
 * （基线行有没有 `informational`、净化格有没有计数），但用户看到的是
 * `computeOverview()` 算出来的四个数字。单行都对、合起来仍不对，是完全可能的 ——
 * 第五处改动正是这么被发现的：
 *
 * ```
 * 【修复前】        good 13 / warn 0 / bad 1 / unknown 1   ← 用户日志的实际数字
 * 【只做中性化后】  good 13 / warn 0 / bad 0 / unknown 1   ← 异常没了，未知还在
 * 【本改动后】      good 13 / warn 0 / bad 1? / unknown 0
 * ```
 *
 * 那 1 个 unknown 之所以"换了个来源"，是因为基线行从 `ok:false` 变成
 * 「不设 `ok`」后自己落进 `else add('unknown')`。所以这条用例必须**整个管线**
 * 跑一遍（`collectFacts` → `computeOverview`），不能只测单行。
 *
 * 数据形状照抄真机 `pluma-log-20261121-153921.json` 的 `configuration.facts`
 * （19 行：11 个 ok:true / 1 个基线 / 7 个 informational）+
 * `adClean { candidates: 0, marked: 0, containerMissing: false, verdict: 'dead' }`
 * + `playPageKind: 'pgc'`。
 *
 * 反向验证：
 *   - 注掉 `...(absentOnPlayPage ? { informational: true } : {})` → unknown 变回 1，本条红
 *   - 注掉 `computeOverview()` 的 `adsNotRun` → unknown 变回 1，本条红
 */
describe('★★ 端到端：番剧页真机 19 行 → 概览 13/0/0/0', () => {
  it('★★ 四格必须全部干净（异常与未知都不许剩）', async () => {
    /**
     * ⚠️ 本文件默认的 chrome mock 里 vault 没配，会让「取流账号凭据」落 `ok:false`
     * —— 那是**测试夹具的假警报**，真机日志里那一行是 `已配置 / ok:true`。
     * 所以这里单独补一份带 vault 的 mock，让它与真机逐行一致。
     */
    vi.stubGlobal('chrome', {
      runtime: {
        sendMessage: async (m: { type?: string }) => {
          if (m.type === 'proxy/status')
            return { type: 'proxy/status:ok', enabled: true, ruleCount: 2 };
          if (m.type === 'diag/facts')
            return {
              type: 'diag/facts:ok',
              facts: {
                incognitoAllowed: true,
                windows: { total: 1, incognito: 0 },
                cookieStores: ['0'],
                // 真机是 4 条全局 + 1 条标签页
                dnrRuleIds: { path: [10000, 10001, 10002, 10003], tab: [20001] },
              },
            };
          return { type: 'stats/recent:ok', buckets: [] };
        },
        getManifest: () => ({ version: '0.0.0-test', incognito: 'split' }),
      },
      storage: {
        local: {
          get: async (k: string) =>
            k === 'pluma:vault:blob'
              ? { 'pluma:vault:blob': 'x' }
              : { 'pluma:streaming-identity': 'vault' },
        },
      },
    });

    /** 真机那一集的形状：`absent` 基线 + 2160p/22 轨的取流结果 */
    const real: PageTracksView = {
      ...view('absent', false, null),
      pageKey: 'ep:3854817',
      playback: {
        ...view('absent', false, null).playback,
        capability: { ...CAP, maxHeight: 2160, videoCount: 22 },
      },
    } as PageTracksView;

    const rows = await collectFacts({ pageView: real, playPageKind: 'pgc' });
    const out = computeOverview(
      rows,
      { ok: true, err: null, count: 0, limit: 500, instanceId: 'x', readAt: 0 },
      { kind: 'ok' },
      { candidates: 0, marked: 0, containerMissing: false, verdict: 'dead' },
      'pgc',
    );

    // 先钉行数与形状，避免"mock 少了一行"让数字偶然对上
    expect(rows.length, '真机是 19 行').toBe(19);
    expect(rows.filter((r) => r.ok === true).length, '真机 11 个 ok:true').toBe(11);
    /**
     * 纯展示行 = 8：
     *   - 原有 7 个（对比结论 / 主账号昵称 / 可见窗口数 / 无痕窗口数 /
     *     可见 cookie 分区 / manifest incognito / 代理路径白名单）
     *   - **加** 第五处改动打上来的基线行
     *
     * ⚠️ 真机日志里基线行**没有** `informational`（那是修复前的导出），
     * 所以 7 是"修复前"的数字，8 才是"修复后"。这条断言必须跟着新代码走，
     * 否则它会和下面那个 13/0/0/0 自相矛盾。
     */
    expect(rows.filter((r) => r.informational === true).length, '7 个原有 + 基线行 = 8').toBe(8);
    expect(rows.filter((r) => r.ok === false).length, '真机 0 个异常行').toBe(0);

    // 四格：11(rows) + 1(logsMeta) + 1(loading) = 13 good；其余全 0
    expect(out).toEqual({ good: 13, warn: 0, bad: 0, unknown: 0, severity: 'good' });
  });

  it('★★ 同形状但 reason 是 unparsable（2026-11-27 真机 `ss:28747`）→ 也必须 13/0/0/0', async () => {
    /**
     * ## 为什么这条与上一条必须**分开**
     *
     * 上一条用的是 `absent`；而 11-27 那份真机日志是 **`unparsable`**
     * （`主账号基线 · ss:28747 P1 | 有数据但解析不出轨道 | ok:false`）。
     * 两者走的是同一个中性化分支的不同 `reason` 档 —— 如果只测 `absent`，
     * 「三种 reason 都覆盖」这件事就没有可执行证据。
     *
     * 真机实测形状（见交付报告）：PGC SSR 有 `durl`、无 `dash`，
     * `capabilityOf()` 必然 null ⇒ `unparsable` 是结构，不是故障。
     *
     * 四格口径与上一条**完全一致** —— 中性化 + informational 之后，
     * 这行既不进 bad（不再是异常）也不进 unknown（不再是「未知」）。
     */
    vi.stubGlobal('chrome', {
      runtime: {
        sendMessage: async (m: { type?: string }) => {
          if (m.type === 'proxy/status')
            return { type: 'proxy/status:ok', enabled: true, ruleCount: 4 };
          if (m.type === 'diag/facts')
            return {
              type: 'diag/facts:ok',
              facts: {
                incognitoAllowed: true,
                windows: { total: 1, incognito: 0 },
                cookieStores: ['0'],
                dnrRuleIds: { path: [10000, 10001, 10002, 10003], tab: [20001] },
              },
            };
          return { type: 'stats/recent:ok', buckets: [] };
        },
        getManifest: () => ({ version: '0.0.0-test', incognito: 'split' }),
      },
      storage: {
        local: {
          get: async (k: string) =>
            k === 'pluma:vault:blob'
              ? { 'pluma:vault:blob': 'x' }
              : { 'pluma:streaming-identity': 'vault' },
        },
      },
    });

    /** 真机 `ss:28747`：有数据但解析不出 dash → unparsable；取流账号 2160p / 19 轨 */
    const real: PageTracksView = {
      ...view('unparsable', false, null),
      pageKey: 'ss:28747',
      playback: {
        ...view('unparsable', false, null).playback,
        capability: { ...CAP, maxHeight: 2160, videoCount: 19 },
      },
    } as PageTracksView;

    const rows = await collectFacts({ pageView: real, playPageKind: 'pgc' });
    const out = computeOverview(
      rows,
      { ok: true, err: null, count: 0, limit: 500, instanceId: 'x', readAt: 0 },
      { kind: 'ok' },
      { candidates: 0, marked: 0, containerMissing: false, verdict: 'dead' },
      'pgc',
    );

    expect(rows.length, '真机是 19 行').toBe(19);
    expect(rows.filter((r) => r.ok === false).length, '修复后 0 个异常行').toBe(0);
    const base = rows.find((r) => r.label.startsWith('主账号基线'));
    expect(base?.informational, '基线行是纯展示').toBe(true);
    expect(base?.value, '观测事实仍如实说').toContain('有数据但解析不出轨道');

    // 修复前真机是 {good:13, warn:0, bad:1, unknown:0} —— bad 那 1 个就在这里消失
    expect(out).toEqual({ good: 13, warn: 0, bad: 0, unknown: 0, severity: 'good' });
  });
});
