/** 概览三态 fail-closed 的门禁：未知绝不并入 good */

import { describe, expect, it } from 'vitest';

import { computeOverview, summarizeLogs } from '../../../../src/core/diagnostics/overview';
import type { LogsMeta } from '../../../../src/shared/types/diagnostics';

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
