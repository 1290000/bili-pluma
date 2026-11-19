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
