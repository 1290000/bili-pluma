/**
 * 首页美化的 content 侧状态读取与 `storage.onChanged` 折叠（纯函数）。
 *
 * 状态形状 `{ enabled, settings }`：
 * - `enabled` 仅显式 `false` 才算关（用户 2026-12-26 调整：美化默认开）；
 * - `settings` 一律过 `normalizeHomeBeautifySettings()`（唯一归一化在 shared/types）。
 */

import {
  normalizeHomeBeautifySettings,
  type HomeBeautifySettings,
} from '@shared/types/home-beautify';
import {
  HOME_BEAUTIFY_ENABLED_KEY,
  HOME_BEAUTIFY_SETTINGS_KEY,
  readRawHomeBeautifyPair,
} from '@platform/storage/ui-prefs-store';

/** 首页美化的完整状态（总开关 + 5 个视觉参数） */
export interface HomeBeautifyState {
  enabled: boolean;
  settings: HomeBeautifySettings;
}

/** `storage.onChanged` 的入参形状（只关心 newValue，便于单测直接构造） */
export interface HomeBeautifyStorageChanges {
  [key: string]: { newValue?: unknown } | undefined;
}

/**
 * 读一次完整状态：总开关（仅显式 `false` 算关）+ 原始设置（归一化）。
 *
 * 两个键**一次 `storage.get` 取回**（ADR 0072；`readRawHomeBeautifyPair` 内部已 catch），
 * 读取失败时回落 `{ enabled: true, settings: 默认值 }`（默认开，不因瞬时读失败误关）。
 */
export async function readHomeBeautifyState(): Promise<HomeBeautifyState> {
  const raw = await readRawHomeBeautifyPair().catch(() => ({
    enabled: undefined,
    settings: undefined,
  }));
  return {
    enabled: raw.enabled !== false,
    settings: normalizeHomeBeautifySettings(raw.settings),
  };
}

/**
 * 把一次 `storage.onChanged` 的 `changes` 折进当前状态（纯函数，不改入参）。
 *
 * - 只认两个美化键；都不在 `changes` 里 → 原样返回 `prev`；
 * - `enabled` 仅显式 `false` 算关（键被删除 / 非布尔都按默认开）；
 * - `settings` 重新 `normalizeHomeBeautifySettings`（键被删除 → 全默认）。
 */
export function applyHomeBeautifyChange(
  prev: HomeBeautifyState,
  changes: HomeBeautifyStorageChanges,
): HomeBeautifyState {
  const enabledChange = changes[HOME_BEAUTIFY_ENABLED_KEY];
  const settingsChange = changes[HOME_BEAUTIFY_SETTINGS_KEY];
  if (!enabledChange && !settingsChange) return prev;
  const enabled = enabledChange ? enabledChange.newValue !== false : prev.enabled;
  const settings = settingsChange
    ? normalizeHomeBeautifySettings(settingsChange.newValue)
    : prev.settings;
  return { enabled, settings };
}
