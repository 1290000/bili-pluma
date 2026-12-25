/**
 * 视频环境光的唯一参数真相源。
 *
 * PRD《BewlyCat 视频环境光功能移植》§3 R3/R4/R5：只移植影院预设，
 * 强度 / 扩散范围 / 平滑 / 饱和度 / 柔化 / 扩散质量 / 衰减 / 迭代 / 帧率
 * 全部锁死，运行时不接受任何用户传参（面板只有总开关 + 算法二选一）。
 *
 * ⚠️ `spread` 是上游引擎字段名，对应 PRD 文案里的 `range=40`（见架构 §7.3）。
 */

import type { AmbilightEngineOptions } from './upstream/types';

/** PRD R5：渲染帧率上限固定 30fps（上游默认 24，本次锁死 30） */
export const AMBILIGHT_FPS = 30;

/** 独立光晕宿主 id；不使用面板的 `#pluma-panel-host` */
export const AMBILIGHT_HOST_ID = 'pluma-ambilight-host';

/**
 * 关闭环境光时的淡出时长（ms）：与 `css.ts` 里 `.bewly-ambilight-host` 的
 * `opacity 480ms` transition 对齐，留 40ms 余量确保 opacity 真正到 0 后再移除 DOM。
 * 用户要求「完全看不见环境光之后，效果才会消失，避免跳变闪烁」——
 * 即先让引擎 `setSleeping(true)`（CSS 淡出），到期后才 destroy + 摘宿主。
 */
export const AMBILIGHT_FADE_OUT_MS = 520;

/** 影院预设 + 上游扩散默认值；只允许 `buildEngineOptions` 覆盖两个开关字段 */
export const CINEMA_ENGINE_BASE: Readonly<AmbilightEngineOptions> = Object.freeze({
  enabled: true,
  strength: 80,
  spread: 40,
  smoothing: 65,
  blur: 72,
  saturation: 130,
  fps: AMBILIGHT_FPS,
  diffusion: 'gaussian',
  diffusionQuality: 'medium',
  diffusionDecay: 60,
  diffusionIterations: 12,
  diffusionFeather: 2,
});
