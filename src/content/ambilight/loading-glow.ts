/**
 * 加载期环境光占位层（2026-12-20 新增需求）。
 *
 * ## 为什么需要
 *
 * 照搬的引擎只在 `video.readyState >= 2 && videoWidth > 0`（已解码出帧）时才画光晕，
 * 因为光晕靠 `drawImage(video)` 取画面颜色。B站从首页点进视频详情页时有一段加载期：
 * 播放器是黑色的、还没有帧，此时引擎不挂载、四周没有任何环境光；
 * 视频一旦出帧，光晕突然出现——用户希望加载期就有环境光，避免这个跳变。
 *
 * ## 方案（不改照搬引擎算法）
 *
 * 加载期在**同一个 closed shadow root** 里放一个独立的占位 canvas：
 * - 取色源 = 加载期视频实际显示的黑色（用户明确决定，不用封面图）；
 * - 几何复用照搬的 `glowGeometry()` 纯函数（与真实引擎同口径，非算法自研）；
 * - filter / opacity 与引擎 `applyCanvasStyles()` 完全一致（影院锁死参数）；
 * - 视频出帧后占位层淡出、真实引擎层淡入，两者平滑衔接。
 *
 * 本模块只画静态黑色 + CSS，不引入任何新算法、新依赖、新权限。
 */

import { CINEMA_ENGINE_BASE } from './constants';
import { glowGeometry, type Rect } from './upstream/geometry';
import type { AmbilightDisplayMode } from './upstream/types';

/** 视口尺寸（geometry.Size 是照搬层内部接口，不导出，这里同形状声明） */
interface Size {
  width: number;
  height: number;
}

/** 占位 canvas 的 id（在 closed shadow 内，用于查找/移除） */
const LOADING_GLOW_ID = 'pluma-loading-glow';

/** 与引擎 SAMPLE_WIDTH/HEIGHT 一致（引擎 `:34-35`） */
const SAMPLE_WIDTH = 256;
const SAMPLE_HEIGHT = 144;

/** 滤镜与引擎 `applyCanvasStyles()`（`:549-551`）同口径，用影院锁死参数 */
function applyFilter(canvas: HTMLCanvasElement): void {
  const { blur, saturation, strength } = CINEMA_ENGINE_BASE;
  const blurFilter = `blur(${Math.max(10, blur)}px) `;
  canvas.style.filter = `${blurFilter}saturate(${saturation}%) brightness(${Math.max(1, strength / 100)})`;
  canvas.style.opacity = `${Math.min(1, Math.max(0, strength / 100))}`;
}

/**
 * 在给定 shadow root 挂载加载期黑色占位光晕。
 *
 * @param shadow 环境光的 closed shadow root（与真实引擎共用）
 * @param videoRect 视频元素的视口矩形（DOMRect 形状）
 * @param mode 显示模式（normal/theater），用于复用 glowGeometry 的沉浸式分支
 * @returns 是否成功挂载
 */
export function mountLoadingGlow(
  shadow: ShadowRoot,
  videoRect: Rect,
  mode: AmbilightDisplayMode | null,
): boolean {
  // 已存在则只更新几何（加载期视频尺寸/窗口可能变化）
  let canvas = shadow.getElementById(LOADING_GLOW_ID) as HTMLCanvasElement | null;
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.id = LOADING_GLOW_ID;
    canvas.width = SAMPLE_WIDTH;
    canvas.height = SAMPLE_HEIGHT;
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.cssText =
      'position:absolute;left:0;top:0;pointer-events:none;transition:opacity 480ms ease-out;';
    const ctx = canvas.getContext('2d');
    if (!ctx) return false;
    // 加载期视频实际显示的黑色（略带播放器底色的深黑，避免纯黑在白底上完全消失）
    ctx.fillStyle = '#0d0d0d';
    ctx.fillRect(0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);
    applyFilter(canvas);
    shadow.appendChild(canvas);
  }

  const viewport: Size = { width: window.innerWidth, height: window.innerHeight };
  const geo = glowGeometry(
    videoRect,
    viewport,
    CINEMA_ENGINE_BASE.spread,
    CINEMA_ENGINE_BASE.blur,
    mode ?? 'normal',
  );
  // 引擎在文档坐标里写 canvas 位置（外层宿主是文档流 absolute，top 随滚动变化）。
  canvas.style.left = `${geo.left + window.scrollX}px`;
  canvas.style.top = `${geo.top + window.scrollY}px`;
  canvas.style.width = `${geo.width}px`;
  canvas.style.height = `${geo.height}px`;
  return true;
}

/**
 * 淡出并移除加载期占位光晕。
 * 先置 opacity 0 触发 CSS 淡出，transition 结束后移除节点（避免残留）。
 * 若无需动画（页面卸载 / 立即清理），传 immediate=true 直接移除。
 */
export function removeLoadingGlow(shadow: ShadowRoot | null, immediate = false): void {
  const canvas = shadow?.getElementById(LOADING_GLOW_ID);
  if (!canvas) return;
  if (immediate) {
    canvas.remove();
    return;
  }
  canvas.style.opacity = '0';
  const el = canvas as HTMLCanvasElement;
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    el.removeEventListener('transitionend', finish);
    el.remove();
  };
  el.addEventListener('transitionend', finish);
  // jsdom / 无 transition 兜底：与 CSS 480ms 对齐 + 余量
  setTimeout(finish, 520);
}

/** 占位层是否挂载（供 controller 判断是否需要等淡出） */
export function hasLoadingGlow(shadow: ShadowRoot | null): boolean {
  return Boolean(shadow?.getElementById(LOADING_GLOW_ID));
}
