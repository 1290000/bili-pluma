// @vitest-environment jsdom

/**
 * 加载期黑色占位光晕单测（2026-12-20 新增需求）。
 *
 * ## 守什么
 *
 * - 加载期（video 未解码出帧）用黑色 canvas 占位，几何复用照搬的 glowGeometry；
 * - 黑色取色源用「加载期视频实际显示的黑色」（用户决定，不用封面图）；
 * - filter 与引擎 applyCanvasStyles 同口径（影院锁死参数）；
 * - 淡出后移除节点、immediate 立即移除、重复挂载复用同一 canvas。
 *
 * ## 反例（AGENTS §1.5）
 *
 * 把黑色改成其它颜色 → 「黑色取色源」断言变红；
 * 把淡出改成不移除 → 「淡出后移除」断言变红。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CINEMA_ENGINE_BASE } from '../../../../src/content/ambilight/constants';
import {
  hasLoadingGlow,
  mountLoadingGlow,
  removeLoadingGlow,
} from '../../../../src/content/ambilight/loading-glow';

const VIDEO_RECT = { left: 40, top: 100, width: 800, height: 450 };

function makeShadow(): ShadowRoot {
  const host = document.createElement('div');
  document.body.appendChild(host);
  return host.attachShadow({ mode: 'open' });
}

/** jsdom 默认不支持 canvas 2d，用假 context 顶替（本测试只验填充色/尺寸，不验真实绘制） */
function fakeContext(): CanvasRenderingContext2D {
  let pixel = new Uint8ClampedArray([0, 0, 0, 255]);
  let fillStyle = '';
  const ctx = {
    get fillStyle() {
      return fillStyle;
    },
    set fillStyle(value: string) {
      fillStyle = value;
    },
    fillRect() {
      // 解析 #rrggbb 的 fillStyle，供 getImageData 读取（反向验证靠这条抓颜色改动）
      const m = /^#([0-9a-f]{6})$/i.exec(fillStyle);
      const hex = m?.[1] ?? '000000';
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      pixel = new Uint8ClampedArray([r, g, b, 255]);
    },
    getImageData() {
      return { data: pixel, width: 1, height: 1 };
    },
  };
  return ctx as unknown as CanvasRenderingContext2D;
}

beforeEach(() => {
  document.body.replaceChildren();
  // 按 canvas 缓存 ctx，模拟真实浏览器「同一 canvas 多次 getContext 返回同一实例」
  const ctxCache = new WeakMap<HTMLCanvasElement, CanvasRenderingContext2D>();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    let ctx = ctxCache.get(this);
    if (!ctx) {
      ctx = fakeContext();
      ctxCache.set(this, ctx);
    }
    return ctx;
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe('★★ 加载期黑色占位光晕', () => {
  it('★★ 挂载后黑色 canvas 存在，尺寸与引擎 SAMPLE 一致', () => {
    const shadow = makeShadow();
    expect(mountLoadingGlow(shadow, VIDEO_RECT, 'normal')).toBe(true);
    expect(hasLoadingGlow(shadow)).toBe(true);

    const canvas = shadow.getElementById('pluma-loading-glow') as HTMLCanvasElement;
    expect(canvas).not.toBeNull();
    expect(canvas.width).toBe(256);
    expect(canvas.height).toBe(144);

    // 取色源必须是黑色（用户决定：用加载期视频实际显示的黑色）
    const ctx = canvas.getContext('2d');
    expect(ctx).not.toBeNull();
    const px = ctx!.getImageData(1, 1, 1, 1).data;
    expect(px[0]).toBeLessThan(30);
    expect(px[1]).toBeLessThan(30);
    expect(px[2]).toBeLessThan(30);
  });

  it('★★★ filter 与引擎同口径（影院锁死 blur/saturate/brightness）', () => {
    const shadow = makeShadow();
    mountLoadingGlow(shadow, VIDEO_RECT, 'normal');
    const canvas = shadow.getElementById('pluma-loading-glow') as HTMLCanvasElement;

    expect(canvas.style.filter).toContain(`blur(${CINEMA_ENGINE_BASE.blur}px)`);
    expect(canvas.style.filter).toContain(`saturate(${CINEMA_ENGINE_BASE.saturation}%)`);
    expect(canvas.style.filter).toContain(
      `brightness(${Math.max(1, CINEMA_ENGINE_BASE.strength / 100)})`,
    );
  });

  it('几何用文档坐标（叠加 scrollX/Y），与外层文档流宿主一致', () => {
    const shadow = makeShadow();
    mountLoadingGlow(shadow, VIDEO_RECT, 'normal');
    const canvas = shadow.getElementById('pluma-loading-glow') as HTMLCanvasElement;
    // 引擎用文档坐标写 canvas 位置：left = geo.left + scrollX（jsdom scrollX=0）
    expect(canvas.style.left).toMatch(/px$/);
    expect(canvas.style.top).toMatch(/px$/);
    expect(parseFloat(canvas.style.width)).toBeGreaterThan(VIDEO_RECT.width);
    expect(parseFloat(canvas.style.height)).toBeGreaterThan(VIDEO_RECT.height);
  });

  it('重复挂载复用同一 canvas，不产生多个节点', () => {
    const shadow = makeShadow();
    mountLoadingGlow(shadow, VIDEO_RECT, 'normal');
    mountLoadingGlow(shadow, VIDEO_RECT, 'normal');
    expect(shadow.querySelectorAll('#pluma-loading-glow')).toHaveLength(1);
  });

  it('★★★ 淡出后移除节点（transitionend 或兜底定时器）', () => {
    vi.useFakeTimers();
    const shadow = makeShadow();
    mountLoadingGlow(shadow, VIDEO_RECT, 'normal');
    const canvas = shadow.getElementById('pluma-loading-glow') as HTMLCanvasElement;

    removeLoadingGlow(shadow, false);
    expect(canvas.style.opacity).toBe('0');
    expect(hasLoadingGlow(shadow), '淡出过程中还在').toBe(true);

    vi.advanceTimersByTime(520);
    expect(hasLoadingGlow(shadow), '淡出到期后必须移除').toBe(false);
  });

  it('immediate 立即移除，不残留', () => {
    const shadow = makeShadow();
    mountLoadingGlow(shadow, VIDEO_RECT, 'normal');
    removeLoadingGlow(shadow, true);
    expect(hasLoadingGlow(shadow)).toBe(false);
  });

  it('未挂载时 remove 是安全空操作', () => {
    expect(() => removeLoadingGlow(null, true)).not.toThrow();
  });
});
