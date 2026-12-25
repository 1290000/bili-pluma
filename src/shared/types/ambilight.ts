/**
 * 视频环境光的存储类型与默认值。
 *
 * 本文件是纯类型 + 常量模块：不 import 任何东西，不依赖 chrome / DOM，
 * 以便 `platform/storage` 与 `content/panel` 共用而不破坏依赖方向。
 */

/** 扩散算法二选一，与上游 `AmbilightDiffusionMode` 取值域一致 */
export type AmbilightDiffusion = 'gaussian' | 'poisson';

/** 默认算法（对齐上游 `ambilightDiffusion: 'gaussian'`） */
export const AMBILIGHT_DIFFUSION_DEFAULT: AmbilightDiffusion = 'gaussian';

/** 存储白名单；非法字符串一律收敛到默认值 */
export const AMBILIGHT_DIFFUSIONS: readonly AmbilightDiffusion[] = ['gaussian', 'poisson'];
