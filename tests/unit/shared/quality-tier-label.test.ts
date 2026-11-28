/**
 * `pageTierLabel()` —— **事实档位**（2026-11-28）。
 *
 * ## 它解决什么问题
 *
 * 真机 `pluma-log-20261128-010600.json`：一个 1920×886 的宽银幕视频
 * （去黑边后高度变了），B站 档位是 `id=80 → 1080P`，但像素高度 886 落在
 * `heightLabel()` 的 720P 区间 —— 未接管画质卡把 1080P 报成了 **720P**。
 *
 * 同一个文件里 `qualityLabels()` 还有第二处错误兜底（"有 id 但都不值得做徽章"
 * 被当成"没 id"，退回像素高度），这次一并修掉。本文件同时钉住两者。
 *
 * ## 判据（与 `summary-view.ts` 的 `anchorText()` **同口径**）
 *
 * 1. `topQualityIds` 里最大的 id 命中 `QUALITY_NAMES` → 用它
 * 2. 否则 `heightLabel(maxHeight)`（此时只能按像素猜）
 */

import { describe, expect, it } from 'vitest';

import { pageTierLabel, qualityLabels } from '@shared/utils/quality';

describe('★★★ pageTierLabel：按 id 报档位', () => {
  it('★★★ 真机现场：ids [80,64,32,16] + maxHeight 886 → 「1080P」（不是 720P）', () => {
    /**
     * 反例：把 `pageTierLabel` 改成恒用 `heightLabel(maxHeight)`
     * → 本条必红（得到 `'720P'`）。
     */
    expect(pageTierLabel({ topQualityIds: [80, 64, 32, 16], maxHeight: 886 })).toBe('1080P');
  });

  it('★★ 4K 档：`[120]` + 2160 → 「4K」', () => {
    expect(pageTierLabel({ topQualityIds: [120], maxHeight: 2160 })).toBe('4K');
  });

  it('★★ 1080P 高码率：`[112]` → 「1080P+」', () => {
    expect(pageTierLabel({ topQualityIds: [112], maxHeight: 1080 })).toBe('1080P+');
  });

  it('★★ 无 id → 退回像素高度（`[] + 2160` → 「4K」）', () => {
    expect(pageTierLabel({ topQualityIds: [], maxHeight: 2160 })).toBe('4K');
  });

  it('★ id 全在表外 → 退回像素高度（此时只能猜像素）', () => {
    expect(pageTierLabel({ topQualityIds: [99999], maxHeight: 1080 })).toBe('1080P');
  });

  it('★ 不信任调用方的顺序：`[64,80]` 也要取到 80（1080P）', () => {
    /**
     * `capabilityOf()` 已按 id 降序，但这里再排一次 ——
     * 与 `anchorText()` 完全一致，两处必须同口径，否则同一个页面会说两个档。
     */
    expect(pageTierLabel({ topQualityIds: [64, 80], maxHeight: 720 })).toBe('1080P');
  });
});

describe('★★ qualityLabels：有 id 就不再退回像素高度', () => {
  it("★★ 同样的真机数据 → `[]`（改前是 `['720P']`）", () => {
    expect(qualityLabels([80, 64, 32, 16], 886)).toEqual([]);
  });

  it("★★ 无 id 仍兜底 → `['720P']`", () => {
    expect(qualityLabels([], 886)).toEqual(['720P']);
  });

  it('★ 值得做徽章的档照常输出（`[125,112]` → HDR + 1080P+）', () => {
    expect(qualityLabels([125, 112], 1080)).toEqual(['HDR', '1080P+']);
  });
});
