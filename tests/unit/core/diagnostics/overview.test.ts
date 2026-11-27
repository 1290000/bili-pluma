/** 概览三态 fail-closed 的门禁：未知绝不并入 good */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { transpileModule } from 'typescript';
import { describe, expect, it } from 'vitest';

import { computeOverview, summarizeLogs } from '../../../../src/core/diagnostics/overview';
import type { DiagRow, LogsMeta } from '../../../../src/shared/types/diagnostics';

const OVERVIEW_SRC = readFileSync(
  resolve(process.cwd(), 'src/core/diagnostics/overview.ts'),
  'utf8',
);

const meta = (ok: boolean): LogsMeta => ({
  ok,
  err: ok ? null : 'unknown',
  count: 0,
  limit: 500,
  instanceId: 'test',
  readAt: 0,
});

describe('computeOverview 三态', () => {
  it('ok true/false/undefined 分别落 good/bad/unknown', () => {
    const rows = [
      { label: 'a', value: '1', ok: true },
      { label: 'b', value: '2', ok: false },
      { label: 'c', value: '3' },
    ];
    // good: 行 a + logsMeta.ok；unknown: 行 c + loading.absent；bad: 行 b
    const out = computeOverview(rows, meta(true), { kind: 'absent' });
    expect(out).toEqual({ good: 2, warn: 0, bad: 1, unknown: 2, severity: 'bad' });
  });

  it('★有未知项时 severity 必须是 unknown（绝不报 good）', () => {
    const out = computeOverview([{ label: 'c', value: '3' }], meta(true), { kind: 'ok' });
    expect(out.good).toBe(2); // logsMeta + loading 都是 ok
    expect(out.unknown).toBe(1);
    expect(out.severity).toBe('unknown');
  });

  it('logsMeta.ok === false 是 bad；loading unanswered 是 bad', () => {
    const out = computeOverview([], meta(false), { kind: 'unanswered' });
    expect(out.bad).toBe(2);
    expect(out.severity).toBe('bad');
  });

  it('adClean 缺席不产指标；containerMissing 记 warn', () => {
    const withoutAd = computeOverview([], meta(true), { kind: 'ok' });
    expect(withoutAd).toEqual({ good: 2, warn: 0, bad: 0, unknown: 0, severity: 'good' });

    const withAd = computeOverview(
      [],
      meta(true),
      { kind: 'ok' },
      {
        candidates: 5,
        marked: 5,
        containerMissing: true,
        verdict: 'working',
      },
    );
    expect(withAd.warn).toBe(1);
    expect(withAd.severity).toBe('warn');
  });

  it('★★ dead（整页没有广告位）记 warn，不再算异常', () => {
    /**
     * 2026-11-20 实机 bug：活动页概览报 2 异常，其中一条就是
     * "实际命中并标记 0"。但同段结论句写的是"警告"，`markedRow` 也该是 warn。
     * 页面本来就没有广告位 ≠ 扩展故障；这里把口径钉住。
     */
    const out = computeOverview(
      [],
      meta(true),
      { kind: 'ok' },
      { candidates: 0, marked: 0, containerMissing: false, verdict: 'dead' },
    );
    expect(out.bad).toBe(0);
    expect(out.warn).toBe(1);
    expect(out.severity).toBe('warn');
  });
});

/**
 * 2026-11-20 四份实机导出日志指向同一病根：把"中性/正常/不适用"计成 bad。
 * 这三条按场景钉住概览计数，确保改一处不会漏掉另外两处。
 *
 * 注意：三态纪律下"读到 0 但页面没要求装规则"/"无提升"是**不设 ok**，
 * 落在 unknown 而不是 good —— 不报异常即可，不谎报正常。
 */
describe('★★ 实机四场景：只有真故障才计入 bad', () => {
  const row = (label: string, ok?: boolean) =>
    ok === undefined ? { label, value: 'x' } : { label, value: 'x', ok };

  it('★ 首页（非播放页）：DNR 标签页规则 0 不产 bad', () => {
    const out = computeOverview(
      [
        row('播放代理总开关', true),
        row('DNR 全局路径规则', true),
        row('DNR 标签页规则'), // 0 条但本页不需要它 → 中性
        row('当前页取流数据'),
      ],
      meta(true),
      { kind: 'ok' },
    );
    expect(out).toEqual({ good: 4, warn: 0, bad: 0, unknown: 2, severity: 'unknown' });
  });

  it('★ 活动页：基线 absent 未知 + 无广告位警告，异常为 0', () => {
    const out = computeOverview(
      [
        row('主账号基线 · BV1eoZ7BnEGy P1'), // festival absent → 不设 ok
        row('播放代理总开关', true),
        row('DNR 全局路径规则', true),
        row('DNR 标签页规则', true),
        row('对比结论'),
      ],
      meta(true),
      { kind: 'ok' },
      { candidates: 0, marked: 0, containerMissing: false, verdict: 'dead' },
    );
    expect(out.bad).toBe(0);
    expect(out.warn).toBe(1);
    expect(out.unknown).toBe(2);
  });

  it('★ PGC：两侧 2160p「无提升」+ 无广告位，异常为 0', () => {
    const out = computeOverview(
      [
        row('主账号基线 · ep123 P1', true),
        row('取流账号（页面 playurl 响应）', true),
        row('对比结论'), // improved:false → 不设 ok
      ],
      meta(true),
      { kind: 'ok' },
      { candidates: 0, marked: 0, containerMissing: false, verdict: 'dead' },
    );
    expect(out).toEqual({ good: 4, warn: 1, bad: 0, unknown: 1, severity: 'warn' });
  });

  it('★ UGC：无提升中性 + 广告位 working，异常为 0', () => {
    const out = computeOverview(
      [
        row('主账号基线 · BV1xx P1', true),
        row('取流账号（页面 playurl 响应）', true),
        row('对比结论'),
      ],
      meta(true),
      { kind: 'ok' },
      { candidates: 29, marked: 9, containerMissing: false, verdict: 'working' },
    );
    expect(out).toEqual({ good: 5, warn: 0, bad: 0, unknown: 1, severity: 'unknown' });
  });
});

describe('summarizeLogs', () => {
  it('显式 level 优先，旧日志由 step/detail 推断；C 计入 error', () => {
    const out = summarizeLogs([
      { at: 1, step: 'x', level: 'E' },
      { at: 2, step: 'x', detail: 'fatal', from: 'a' },
      { at: 3, step: 'x', detail: 'warn 警告' },
      { at: 4, step: 'x', level: 'I' },
      { at: 5, step: 'x', level: 'D' },
      { at: 6, step: 'x', detail: 'verbose' },
    ]);
    expect(out).toEqual({ error: 2, warning: 1, info: 1, debug: 2 });
  });
});

/**
 * 2026-11-20 方案 A：纯信息项仍显示在自检列表，但不计入概览四档。
 *
 * 关键纪律：**只看显式 `informational === true`**，绝不用 `ok === undefined` 反推 ——
 * 后者是真未知（读不到 / 判不出），必须照旧落 unknown。
 */
describe('★ 纯信息项不计入概览四档', () => {
  const GUARD = 'if (row?.informational === true) continue;';

  /** 从源码文本加载 computeOverview，便于在测试里注掉守卫复现旧实现 */
  type Compute = (
    rows: readonly DiagRow[],
    logsMeta: LogsMeta,
    loading: { kind: 'ok' | 'absent' | 'unanswered' },
  ) => { good: number; warn: number; bad: number; unknown: number; severity: string };

  function loadOverview(source: string): Compute {
    const js = transpileModule(source, {
      compilerOptions: { target: 99 /* ESNext */, module: 1 /* CommonJS */ },
    }).outputText;
    const module = { exports: {} as Record<string, unknown> };
    new Function('require', 'module', 'exports', js)(
      (name: string) => {
        // computeOverview 不依赖 log-level；summarizeLogs 才用，给个惰性替身即可
        if (name === './log-level')
          return { isLogLevel: () => false, normalizeLogLevel: () => 'I' };
        throw new Error(`意外的 require: ${name}`);
      },
      module,
      module.exports,
    );
    return module.exports.computeOverview as Compute;
  }

  const infoRows: DiagRow[] = [
    { label: '对比结论', value: '无提升（画质相同）', informational: true },
    { label: '主账号昵称', value: 'u_220af459', informational: true },
    { label: '可见窗口数', value: '1', informational: true },
    { label: 'manifest incognito', value: 'split', informational: true },
    { label: '代理路径白名单', value: 'r12', informational: true },
  ];

  it('★ 带 informational 的行完全不计入四档（含 ok:false 的纯信息行）', () => {
    const rows: DiagRow[] = [
      ...infoRows,
      { label: '纯信息但带 ok', value: 'x', ok: false, informational: true },
      { label: '真故障', value: 'x', ok: false },
      { label: '真正常', value: 'x', ok: true },
    ];

    // good: 真正常 + logsMeta + loading；bad: 真故障；pure info 一条都不进
    const out = computeOverview(rows, meta(true), { kind: 'ok' });
    expect(out).toEqual({ good: 3, warn: 0, bad: 1, unknown: 0, severity: 'bad' });
  });

  it('★★ ok===undefined 但非 informational 仍落 unknown（三态纪律没被误伤）', () => {
    const out = computeOverview(
      [
        { label: '线路未识别', value: '未识别' },
        { label: '加载无应答', value: 'unanswered' },
        { label: '纯信息', value: 'x', informational: true },
      ],
      meta(true),
      { kind: 'ok' },
    );
    expect(out.unknown).toBe(2);
    expect(out.good).toBe(2); // logsMeta + loading
    expect(out.severity).toBe('unknown');
  });

  it('★ 反向验证：注掉 informational 守卫 → 7 条纯信息全部挤进 unknown（旧 bug 复现）', () => {
    expect(OVERVIEW_SRC).toContain(GUARD);
    const oldSource = OVERVIEW_SRC.replace(GUARD, '');
    expect(oldSource).not.toBe(OVERVIEW_SRC);

    const fixed = loadOverview(OVERVIEW_SRC)(infoRows, meta(true), { kind: 'ok' });
    const old = loadOverview(oldSource)(infoRows, meta(true), { kind: 'ok' });

    expect(fixed.unknown).toBe(0);
    expect(old.unknown, '旧实现把 5 条纯信息算成未知').toBe(infoRows.length);
  });
});

/**
 * 2026-11-23：净化卡在**播放页**误报「需处理」（用户截图「需处理 1」）。
 *
 * ## 症状与证据
 *
 * 真机日志（`pluma-log-20261121-043952.json`）里：
 *
 * ```
 * configuration.adClean = { candidates:0, marked:0, containerMissing:false, verdict:"dead" }
 * summary.factCounts    = { good:13, warn:1, bad:1, unknown:1 }
 * ```
 *
 * 那个唯一的 `warn` 就是净化卡的 `dead`。而番剧播放页**本来就没有信息流广告位** ——
 * 结构性必然被记成「需处理」，长期效果是教用户忽略这个颜色。
 *
 * 用户裁决（verbatim）：「改成不报警（中性）」。
 *
 * ## 三条纪律
 *
 * | # | 纪律 | 违反的后果 |
 * | --- | --- | --- |
 * | 1 | 只对 `pgc` / `video` 降级，非播放页维持 warn | 判据可能真的挂了的地方（首页信息流）被静默放过 |
 * | 2 | 降成**中性（unknown）**，不是 `ok: true` | 「页面本来没广告位」被说成「净化正常工作」= 谎报，且与"选择器全挂"长得一样 |
 * | 3 | `playPageKind` 只来自 `parsePlayPage()` | 从 pageKey 前缀猜 —— 活动页的 pageKey 也是 bvid，与视频页完全同形（`collect.ts:239` 记过） |
 */
describe('★★ 净化档位：播放页 dead 降为中性（用户裁决 2026-11-23）', () => {
  /** 真机那条观测，逐字段照抄（避免"fixture 与现场不同"的假绿） */
  const DEAD = { candidates: 0, marked: 0, containerMissing: false, verdict: 'dead' } as const;

  it('★★ pgc / festival 页：净化器没启动 → 整格不计数（2026-11-23 用户第三轮裁决）', () => {
    /**
     * ## 为什么这两页**一格都不计**
     *
     * `entrypoints/content-home.content.ts` 的 `detectPage()` 只认 `home` / `video`，
     * 番剧 `/bangumi/play/*` 与活动 `/festival/*` 都返回 `'other'`，而 `main()`
     * 在 `kind === 'other'` 处**直接 return** —— `ensureAdStyle()` / `applyAdClean()` /
     * `installAdObserver()` 一个都没跑。
     *
     * 所以那两页上的 `candidates: 0, marked: 0` 不是「本页没有广告位」，
     * 而是「压根没观测」。上一轮把它们降成 `unknown` 仍然是在替一个没运行的功能
     * 表态 —— 用户裁决：**整格不计数**，与 `adClean === undefined` 同一语义。
     *
     * 三态纪律不变：`unknown` 不是 `good`。这里"不计数"的意思是**不产指标**，
     * 而不是把它算成正常。
     */
    for (const kind of ['pgc', 'festival'] as const) {
      const out = computeOverview([], meta(true), { kind: 'ok' }, DEAD, kind);
      expect(out.warn, `${kind} 页不该挂「需处理」`).toBe(0);
      expect(out.unknown, `${kind} 页整格不计数（净化器没启动 ≠ 判不出）`).toBe(0);
      // 「不计数」≠「正常」：good 里只有 logsMeta + loading，净化一格都没进
      expect(out.good, '「没观测」不许被算成 good').toBe(2);
      expect(out.severity).toBe('good');
    }
  });

  it('★★ video 页：净化器**真启动了** → dead 仍落 unknown（与上面形成对照）', () => {
    /**
     * ## 这条是上面那条的对照组，也是"不要放宽过头"的护栏
     *
     * `/video/*` 是 `detectPage()` 认识的 `kind === 'video'` ——
     * `applyAdClean()` 与 `installAdObserver()` 都真的执行了。
     * 所以它的 `dead` 是**真观测到的结论**（33 个选择器一个都没命中），
     * 只是"本页没有广告位"仍然不算故障 → 落 `unknown`，**照常计数**。
     *
     * 反向验证：把 `adsNotRun` 的 kind 判据里加上 `'video'` → 本条必红。
     */
    const out = computeOverview([], meta(true), { kind: 'ok' }, DEAD, 'video');
    expect(out.warn, 'video 页不该挂「需处理」').toBe(0);
    expect(out.unknown, 'video 页的 dead 仍要计数').toBe(1);
    expect(out.good).toBe(2);
    expect(out.severity).toBe('unknown');
  });

  it('★★ 类型未知（kind 不传 / null）→ 维持 warn（判据可能真挂了）', () => {
    /**
     * 真正该留 warn 的是**非播放页**（首页信息流那种）：`dead` 说明 33 个选择器
     * 一个都没命中，那是"B 站改版了"的强信号。
     *
     * 而 `undefined` / `null` 是**判不出类型**（不传第 5 参的老调用点、
     * 手工构造的测试数据），按 fail-closed 不猜，仍落 warn。
     */
    const cases: Array<[string, null | undefined]> = [
      ['不传 kind（类型未知）', undefined],
      ['kind === null（还没解析出页面类型）', null],
    ];
    for (const [label, kind] of cases) {
      const out = computeOverview([], meta(true), { kind: 'ok' }, DEAD, kind);
      expect(out.warn, `${label} 必须维持 warn`).toBe(1);
      expect(out.unknown).toBe(0);
    }
  });

  it('★ containerMissing 与 kind 无关，任何时候都是 warn', () => {
    /**
     * `containerMissing` 是**时间维度**的证据（15 秒内一个已知内容容器都没出现），
     * 与"这页本来有没有广告位"是两条独立的轴 —— 播放页也该报。
     *
     * 反例：把它一起并进"播放页降级" → 本条必红，而真机上"页面结构不对"
     * 这件事就彻底没人看了。
     */
    for (const kind of ['pgc', 'video', 'festival', null] as const) {
      const out = computeOverview(
        [],
        meta(true),
        { kind: 'ok' },
        { candidates: 0, marked: 0, containerMissing: true, verdict: 'dead' },
        kind,
      );
      expect(out.warn, 'containerMissing 仍要 warn').toBe(1);
    }
  });

  it('★★ pgc 页 containerMissing + dead → warn 仍计 1（不许被「整格不计数」连带吞掉）', () => {
    /**
     * ## 这是 `adsNotRun` 那条排除逻辑的**关键护栏**
     *
     * 净 化器没启动的页（`pgc` / `festival`）要整格不计数 —— 但那只针对
     * `unknown` 档。`containerMissing === true` 在 `adCleanBucket()` 里排在
     * 所有 `dead` 判断**之前**，返回的是 `'warn'`，必须照常计数。
     *
     * 如果排除条件写成"`pgc` / `festival` 一律 `add` 不进去"（不看 bucket），
     * 这条会红 —— 而它被吞掉的正是「页面结构与预期不符」这个真证据。
     *
     * ⚠️ 注意这里 `candidates: 0 / marked: 0` 与上一条完全一样，唯一区别是
     * `containerMissing: true`。两条并存才说明判据是看 `containerMissing`
     * 而不是看命中数。
     *
     * ⚠️ 关于真机可达性：`pgc` 页当前 `kind === 'other'` 早退，`containerMissing`
     * **恒 false**（已实测）。这条用例守的是**判据的层次**（warn 优先级高于
     * unknown 排除），不是守"pgc 页会出现这个信号"。将来若把 observer 装到
     * PGC 页，这条就是现成的护栏。
     */
    for (const kind of ['pgc', 'festival'] as const) {
      const out = computeOverview(
        [],
        meta(true),
        { kind: 'ok' },
        { candidates: 0, marked: 0, containerMissing: true, verdict: 'dead' },
        kind,
      );
      expect(out.warn, `${kind} 页的 containerMissing 不许被吞`).toBe(1);
      expect(out.unknown, '它落在 warn 档，不该再进 unknown').toBe(0);
    }
  });

  it('★ working 仍是 good（真隐藏了广告位是可证据）—— 播放页也一样', () => {
    /**
     * `working` 的判据与 kind 无关：`adCleanBucket()` 里它排在最前（`containerMissing`
     * 之后）。播放页降级的只有 `dead` —— 真藏了 9 处广告位这件事在任何页面都是
     * 可证据，不该因为"这页本来广告少"就被降级。
     */
    for (const kind of ['pgc', 'video', undefined] as const) {
      const out = computeOverview(
        [],
        meta(true),
        { kind: 'ok' },
        { candidates: 29, marked: 9, containerMissing: false, verdict: 'working' },
        kind,
      );
      // logsMeta + loading + adClean 三条 good
      expect(out.good, `${String(kind)} 页的 working 仍是 good`).toBe(3);
      expect(out.warn).toBe(0);
    }
  });

  it('★★ 反向验证：不传 playPageKind 时 dead 仍记 warn（旧口径没被静默改掉）', () => {
    /**
     * 这条钉住的是**向后兼容**：`computeOverview` 的第 5 参是可选的，
     * 老调用点（4 参）必须保持旧行为 —— 否则"忘记传 kind"会静默变成
     * "首页的 dead 也不再报警"，那正好是纪律 1 要防的事。
     *
     * 反向验证：把 `adCleanBucket()` 里 `playPageKind === 'pgc' || 'video'` 的
     * 判据改成"只要 kind 不是 undefined 就降级"→ 本条第二段必红。
     */
    const legacy = computeOverview([], meta(true), { kind: 'ok' }, DEAD);
    expect(legacy.warn, '4 参老调用点的行为一个字节都没变').toBe(1);

    const withKind = computeOverview([], meta(true), { kind: 'ok' }, DEAD, 'pgc');
    expect(withKind.warn).toBe(0);
    expect(legacy.warn).not.toBe(withKind.warn);
  });

  it('★ 判据只有一处：overview.ts 里不许再出现手写的 verdict 比较', () => {
    /**
     * 结构断言。同一个判断曾经散在五处，2026-11-20 因为「三处口径不一致」
     * 让活动页凭空多一个"异常"，本轮是同一类病的第二次发作。
     *
     * 判据收敛到 `adCleanBucket()` 之后，`computeOverview()` 里除了
     * "有没有观测"那一层，**不该**再出现 `verdict ===` 或 `containerMissing ===`。
     */
    const from = OVERVIEW_SRC.indexOf('export function computeOverview(');
    expect(from).toBeGreaterThan(-1);
    const body = OVERVIEW_SRC.slice(from);
    expect(body, 'computeOverview 里又出现了手写的净化判据').not.toMatch(/verdict\s*===/);
    expect(body, 'computeOverview 里又出现了手写的 containerMissing 判据').not.toMatch(
      /containerMissing\s*===/,
    );
    // 正向证据：确实转调了那个唯一判据
    expect(body).toContain('adCleanBucket(');
  });
});
