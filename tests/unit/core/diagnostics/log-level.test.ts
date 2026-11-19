/** 日志分级 / 来源分组的最小门禁（旧日志无 level 也要能分档） */

import { describe, expect, it } from 'vitest';

import {
  normalizeLogLevel,
  severityRank,
  sourceGroupOf,
} from '../../../../src/core/diagnostics/log-level';

describe('normalizeLogLevel', () => {
  it('按关键词分到 C / E / W，普通日志落 I', () => {
    expect(normalizeLogLevel('windows.create THREW', 'fatal error')).toBe('C');
    expect(normalizeLogLevel('proxy/set', '写入失败')).toBe('E');
    expect(normalizeLogLevel('loading/stall', 'warning: 120ms')).toBe('W');
    expect(normalizeLogLevel('page/quality', '页面实际播放 1080p')).toBe('I');
  });

  it('debug / verbose 归到低档，且 detail 也参与判断', () => {
    expect(normalizeLogLevel('panel/trace', 'debug 输出')).toBe('D');
    expect(normalizeLogLevel('panel/trace', 'verbose 输出')).toBe('V');
  });
});

describe('sourceGroupOf / severityRank', () => {
  it('按 step 前缀归类来源，未知前缀落 background', () => {
    expect(sourceGroupOf('panel/page-state')).toBe('panel');
    expect(sourceGroupOf('login/open')).toBe('login');
    expect(sourceGroupOf('isolated/timing')).toBe('isolated');
    expect(sourceGroupOf('background/facts')).toBe('background');
    expect(sourceGroupOf('content/main-world')).toBe('content');
    expect(sourceGroupOf('page/quality')).toBe('background');
  });

  it('严重度单调：V < D < I < W < E < C', () => {
    const ranks = ['V', 'D', 'I', 'W', 'E', 'C'].map((level) =>
      severityRank(level as Parameters<typeof severityRank>[0]),
    );
    for (let i = 1; i < ranks.length; i += 1) {
      expect(ranks[i] ?? 0).toBeGreaterThan(ranks[i - 1] ?? 0);
    }
  });
});
