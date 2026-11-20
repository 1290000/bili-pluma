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
