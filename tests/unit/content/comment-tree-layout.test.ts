/**
 * `src/content/comment-tree/layout.ts` 单测（纯函数，Node 环境）。
 *
 * R3 树序修订参数：24px/级、视觉封顶 72px、肘线阈值 6px、不再按 depth 禁画；
 * spine 仍只给真实分叉父画，且新增 `subtreeSpan >= childCount` 的区间约束。
 *
 * 反例守卫：
 * - R2 的 16/48/12 参数与「单子父 / root 画 spine」必须判错；
 * - R1 的 120px 封顶必须判错（正文不能被无限收窄）；
 * - 把肘线阈值改回 12（本文件与 overlay 测试）必红。
 */

import { describe, expect, it } from 'vitest';

import {
  AVATAR_GAP,
  BEND_OFFSET,
  BEND_RADIUS,
  BODY_GUTTER_PAD,
  DARK_LINE_COLOR,
  ELBOW_MIN_RUN,
  ELBOW_TAIL_MIN,
  INDENT_STEP,
  indentForDepth,
  LIGHT_LINE_COLOR,
  OVERLAY_Z_INDEX,
  clampElbowRadius,
  shouldDrawElbow,
  shouldDrawSpine,
  SPINE_START_GAP,
  STROKE_WIDTH,
  THREAD_PAGE_SIZE,
  LEGACY_THREAD_PAGE_SIZE,
  PARENT_PAGE_SIZE,
  DISPLAY_PAGE_SIZE,
  CONTEXT_EXCERPT_MAX,
  CONTEXT_HIGHLIGHT_MS,
  VIEW_MORE_ORDER,
  VISUAL_INDENT_CAP,
} from '../../../src/content/comment-tree/layout';

describe('R3 常量单一源', () => {
  it('缩进 / 连线 / 线色参数与施工图一致', () => {
    expect(INDENT_STEP).toBe(24);
    expect(VISUAL_INDENT_CAP).toBe(72);
    expect(BODY_GUTTER_PAD).toBe(8);
    expect(ELBOW_MIN_RUN).toBe(6);
    expect(AVATAR_GAP).toBe(1);
    expect(SPINE_START_GAP).toBe(2);
    expect(BEND_OFFSET).toBe(0); // R4：落在子头像中心轴，不再是中心上方 9px
    expect(BEND_RADIUS).toBe(9);
    expect(ELBOW_TAIL_MIN).toBe(3); // R4：圆角后必须留可见水平尾段
    expect(STROKE_WIDTH).toBe(1);
    expect(OVERLAY_Z_INDEX).toBe(0);
    expect(VIEW_MORE_ORDER).toBe(9999);
    expect(LIGHT_LINE_COLOR).toBe('#5C5F66');
    expect(DARK_LINE_COLOR).toBe('rgba(255,255,255,0.20)');
  });

  it('反例守卫：R2 的 16/48/12 与 R1 的 120 不得复活', () => {
    expect(INDENT_STEP).not.toBe(16);
    expect(VISUAL_INDENT_CAP).not.toBe(48);
    expect(VISUAL_INDENT_CAP).not.toBe(120);
    expect(ELBOW_MIN_RUN).not.toBe(12);
    expect(ELBOW_MIN_RUN).not.toBe(8);
    expect(STROKE_WIDTH).not.toBe(1.5);
  });

  it('ADR 0051 分页 / 卡片常量：ps 已提高，仍一次 GET、不扫多页', () => {
    expect(THREAD_PAGE_SIZE).toBe(50);
    expect(THREAD_PAGE_SIZE).toBeGreaterThan(LEGACY_THREAD_PAGE_SIZE);
    expect(LEGACY_THREAD_PAGE_SIZE).toBe(20);
    expect(PARENT_PAGE_SIZE).toBe(10);
    expect(DISPLAY_PAGE_SIZE).toBe(10);
    expect(CONTEXT_EXCERPT_MAX).toBe(80);
    expect(CONTEXT_HIGHLIGHT_MS).toBe(1500);
    // 反例守卫：退回 ps=20 会重新把多页楼的跨页父压成 C 状态。
    expect(THREAD_PAGE_SIZE).not.toBe(20);
  });
});

describe('indentForDepth —— 24px/级 + 72px 封顶', () => {
  it('主评论与非正数 depth 不缩进', () => {
    expect(indentForDepth(0)).toBe(0);
    expect(indentForDepth(-3)).toBe(0);
  });

  it('1→24、2→48、3→72、depth≥4 恒定 72px（反例：R2 是 16/32/48）', () => {
    expect([1, 2, 3, 4].map(indentForDepth)).toEqual([24, 48, 72, 72]);
    expect(indentForDepth(3)).toBe(72);
    expect(indentForDepth(3)).not.toBe(48);
  });

  it('深层不挤压正文：72px ≪ R1 的 120px', () => {
    for (const depth of [5, 6, 7, 12, 30, 1000]) {
      expect(indentForDepth(depth)).toBe(VISUAL_INDENT_CAP);
      expect(indentForDepth(depth)).toBeLessThan(120);
    }
  });

  it('非法数值静默降级为 0，绝不产出 NaN / Infinity 宽度', () => {
    expect(indentForDepth(Number.NaN)).toBe(0);
    expect(indentForDepth(Number.POSITIVE_INFINITY)).toBe(0);
    expect(indentForDepth(3.9)).toBe(72);
  });
});

describe('shouldDrawSpine —— 分叉父 + 子树区间约束', () => {
  it('真实分叉父（≥2 可见子且子树区间覆盖得住）才画', () => {
    expect(shouldDrawSpine(2, 1, 2)).toBe(true);
    expect(shouldDrawSpine(3, 2, 4)).toBe(true);
    expect(shouldDrawSpine(6, 4, 6)).toBe(true);
  });

  it('反例守卫：root / 单子父 / 无子 / 子树越界一律不画', () => {
    expect(shouldDrawSpine(0, 1, 0)).toBe(false);
    expect(shouldDrawSpine(1, 1, 1)).toBe(false);
    expect(shouldDrawSpine(3, 0, 3)).toBe(false); // 虚拟 root
    expect(shouldDrawSpine(3, -1, 3)).toBe(false);
    expect(shouldDrawSpine(3, 1, 2)).toBe(false); // 子树行数 < 可见子数
  });

  it('省略 subtreeSpan 时按 childCount 处理；非法数值不画线', () => {
    expect(shouldDrawSpine(2, 1)).toBe(true);
    expect(shouldDrawSpine(1, 2)).toBe(false);
    expect(shouldDrawSpine(Number.NaN, 1, 2)).toBe(false);
    expect(shouldDrawSpine(2, Number.NaN, 2)).toBe(false);
    expect(shouldDrawSpine(2, 1, Number.NaN)).toBe(false);
  });
});

describe('clampElbowRadius —— 圆角不得吃掉全部水平段（R4）', () => {
  it('8px 横向段只给 5px 圆角，至少留 3px 水平尾段', () => {
    expect(clampElbowRadius(8, 100)).toBe(5);
    expect(8 - clampElbowRadius(8, 100)).toBeGreaterThanOrEqual(ELBOW_TAIL_MIN);
  });

  it('大空间封顶 BEND_RADIUS，纵向空间不足时按纵向收窄', () => {
    expect(clampElbowRadius(96, 96)).toBe(9);
    expect(clampElbowRadius(96, 4)).toBe(4);
    expect(clampElbowRadius(6, 100)).toBe(3);
  });

  it('横向/纵向不足或非法数值返回 0，绝不产出负半径 / NaN', () => {
    expect(clampElbowRadius(3, 100)).toBe(0);
    expect(clampElbowRadius(8, 0)).toBe(0);
    expect(clampElbowRadius(Number.NaN, 10)).toBe(0);
    expect(clampElbowRadius(10, Number.POSITIVE_INFINITY)).toBe(0);
  });
});

describe('shouldDrawElbow —— 6px 阈值 + 不再按 depth 禁画', () => {
  it('横向段 <6px 不画，≥6px 放行（真机 8px 肘线可见）', () => {
    expect(shouldDrawElbow(2, 0)).toBe(false);
    expect(shouldDrawElbow(2, 5.99)).toBe(false);
    expect(shouldDrawElbow(2, 6)).toBe(true);
    expect(shouldDrawElbow(2, 8)).toBe(true);
    expect(shouldDrawElbow(2, 96)).toBe(true);
  });

  it('反例守卫：R2 的 12px 阈值会砍掉 8px 肘线；d3 不再被硬禁', () => {
    expect(shouldDrawElbow(2, 8)).not.toBe(false);
    expect(shouldDrawElbow(3, 8)).toBe(true);
    expect(shouldDrawElbow(4, 8)).toBe(true);
    expect(shouldDrawElbow(7, 8)).toBe(true);
  });

  it('非法数值不画线', () => {
    expect(shouldDrawElbow(Number.NaN, 20)).toBe(false);
    expect(shouldDrawElbow(2, Number.NaN)).toBe(false);
    expect(shouldDrawElbow(0, 20)).toBe(false);
  });
});
