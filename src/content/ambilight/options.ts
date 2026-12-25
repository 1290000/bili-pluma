/**
 * 把「固定影院预设」与「用户唯一可选的开关/算法」拼成引擎 options。
 *
 * 除 `enabled` / `diffusion` 外，任何字段都不允许被外部输入改写，
 * 保证界面上永远只暴露 1 个总开关 + 1 个算法二选一（架构 §3.4）。
 */

import type { AmbilightDiffusionMode, AmbilightEngineOptions } from './upstream/types';
import { CINEMA_ENGINE_BASE } from './constants';
import { AMBILIGHT_DIFFUSION_DEFAULT, type AmbilightDiffusion } from '../../shared/types/ambilight';

/** 编译期断言：shared 侧算法类型与照搬引擎的算法类型取值域一致 */
const _compatibleDiffusion: AmbilightDiffusionMode = AMBILIGHT_DIFFUSION_DEFAULT;
void _compatibleDiffusion;

/**
 * 构造引擎选项。
 *
 * @param enabled 总开关（用户唯一可写的布尔字段）
 * @param diffusion 扩散算法（用户唯一可写的枚举字段）
 */
export function buildEngineOptions(
  enabled: boolean,
  diffusion: AmbilightDiffusion,
): AmbilightEngineOptions {
  return { ...CINEMA_ENGINE_BASE, enabled, diffusion };
}
