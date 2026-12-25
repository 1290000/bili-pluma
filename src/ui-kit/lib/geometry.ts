/**
 * 纯几何工具（无 DOM 依赖，可独立验证）：
 * - clamp：区间夹取（min > max 时返回 min）。
 * - rubberBand：区间内线性、区间外按因子衰减的越界弹性（默认上限 80px、系数 0.35）。
 * - computeAnchoredPosition：锚定浮层定位（主方向 + 自动翻转 + 视口 clamp + maxHeight）；
 *   传入 cursor 时按光标定位（ContextMenu），溢出贴边翻转。
 * - intersectionRatio：锚点矩形与视口的交集比例（出视区关闭策略用）。
 */

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ViewportSize {
  width: number;
  height: number;
}

export type Placement = 'bottom-start' | 'bottom-end' | 'bottom' | 'top-start' | 'top-end' | 'top';

export interface AnchoredResult {
  x: number;
  y: number;
  placement: Placement;
  maxHeight: number;
}

export interface AnchorOptions {
  gap?: number | undefined;
  padding?: number | undefined;
  viewportWidth: number;
  viewportHeight: number;
  /** 默认 true：空间不足时翻到另一侧 */
  flip?: boolean | undefined;
  /** 提供时按光标定位（ContextMenu） */
  cursor?: { x: number; y: number } | undefined;
  /** 首选方位，默认 'bottom-start' */
  placement?: Placement | undefined;
}

export function clamp(value: number, min: number, max: number): number {
  if (min > max) return min;
  return Math.min(Math.max(value, min), max);
}

export function rubberBand(
  value: number,
  min: number,
  max: number,
  overshoot = 80,
  factor = 0.35,
): number {
  if (min > max) return min;
  if (value < min) {
    const excess = Math.min(min - value, overshoot);
    return min - excess * factor;
  }
  if (value > max) {
    const excess = Math.min(value - max, overshoot);
    return max + excess * factor;
  }
  return value;
}

/** 锚点矩形与视口的交集面积占锚点面积的比例（0..1；退化矩形返回 0）。 */
export function intersectionRatio(rect: Rect, viewport: ViewportSize): number {
  if (rect.width <= 0 || rect.height <= 0) return 0;
  const iw = Math.max(0, Math.min(rect.x + rect.width, viewport.width) - Math.max(rect.x, 0));
  const ih = Math.max(0, Math.min(rect.y + rect.height, viewport.height) - Math.max(rect.y, 0));
  return (iw * ih) / (rect.width * rect.height);
}

export function computeAnchoredPosition(
  anchor: Rect,
  floating: { width: number; height: number },
  options: AnchorOptions,
): AnchoredResult {
  const gap = options.gap ?? 8;
  const padding = options.padding ?? 8;
  const vw = options.viewportWidth;
  const vh = options.viewportHeight;
  const w = floating.width;
  const h = floating.height;
  const maxX = Math.max(padding, vw - w - padding);
  const maxY = Math.max(padding, vh - h - padding);

  // 光标模式：从光标右下展开，越界向左上翻
  if (options.cursor) {
    const cursor = options.cursor;
    let x = cursor.x;
    let y = cursor.y + 2;
    if (x + w > vw - padding) x = cursor.x - w;
    if (y + h > vh - padding) y = cursor.y - h - 2;
    x = clamp(x, padding, maxX);
    y = clamp(y, padding, maxY);
    return { x, y, placement: 'bottom-start', maxHeight: Math.max(0, vh - y - padding) };
  }

  const base = options.placement ?? 'bottom-start';
  const wantsTop = base.startsWith('top');
  const align: 'start' | 'end' | 'center' =
    base === 'bottom' || base === 'top' ? 'center' : base.endsWith('end') ? 'end' : 'start';
  const flip = options.flip !== false;

  // 主方向可用空间（不含 padding 的净空间）
  const spaceBelow = vh - padding - (anchor.y + anchor.height + gap);
  const spaceAbove = anchor.y - gap - padding;
  let side: 'top' | 'bottom' = wantsTop ? 'top' : 'bottom';

  if (flip) {
    if (side === 'bottom' && h > spaceBelow && spaceAbove >= h) {
      side = 'top';
    } else if (side === 'top' && h > spaceAbove && spaceBelow >= h) {
      side = 'bottom';
    } else if (h > spaceBelow && h > spaceAbove) {
      // 两侧都放不下：取空间更大的一侧（配合 maxHeight 滚动）
      side = spaceBelow >= spaceAbove ? 'bottom' : 'top';
    }
  }

  let y = side === 'bottom' ? anchor.y + anchor.height + gap : anchor.y - gap - h;
  let x: number;
  if (align === 'start') x = anchor.x;
  else if (align === 'end') x = anchor.x + anchor.width - w;
  else x = anchor.x + (anchor.width - w) / 2;

  x = clamp(x, padding, maxX);
  y = clamp(y, padding, maxY);

  const placement: Placement =
    align === 'center' ? side : (`${side}-${align}` as const satisfies Placement);
  const maxHeight =
    side === 'bottom' ? Math.max(0, vh - y - padding) : Math.max(0, y + h - padding);

  return { x, y, placement, maxHeight };
}
