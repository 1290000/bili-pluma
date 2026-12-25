/**
 * 首页美化的 content 侧状态读取与 `storage.onChanged` 折叠（纯函数）。
 *
 * 状态形状 `{ enabled, settings }`：
 * - `enabled` 严格 `=== true`（fail-closed，与存储层同语义）；
 * - `settings` 一律过 `normalizeHomeBeautifySettings()`（唯一归一化在 shared/types）。
 */

import {
  normalizeHomeBeautifySettings,
  type HomeBeautifySettings,
} from '@shared/types/home-beautify';
import {
  HOME_BEAUTIFY_ENABLED_KEY,
  HOME_BEAUTIFY_SETTINGS_KEY,
  readHomeBeautifyEnabled,
  readRawHomeBeautifySettings,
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
 * 读一次完整状态：总开关（严格 `=== true`）+ 原始设置（归一化）。
 *
 * 两个读都自带 `.catch`，这里再兜一层：读取失败时回落
 * `{ enabled: false, settings: 默认值 }`，绝不抛错、绝不误开。
 */
export async function readHomeBeautifyState(): Promise<HomeBeautifyState> {
  const [enabled, rawSettings] = await Promise.all([
    readHomeBeautifyEnabled().catch(() => false),
    readRawHomeBeautifySettings().catch(() => undefined),
  ]);
  return {
    enabled: enabled === true,
    settings: normalizeHomeBeautifySettings(rawSettings),
  };
}

/**
 * 把一次 `storage.onChanged` 的 `changes` 折进当前状态（纯函数，不改入参）。
 *
 * - 只认两个美化键；都不在 `changes` 里 → 原样返回 `prev`；
 * - `enabled` 严格 `=== true`（键被删除 / 非布尔都算关）；
 * - `settings` 重新 `normalizeHomeBeautifySettings`（键被删除 → 全默认）。
 */
export function applyHomeBeautifyChange(
  prev: HomeBeautifyState,
  changes: HomeBeautifyStorageChanges,
): HomeBeautifyState {
  const enabledChange = changes[HOME_BEAUTIFY_ENABLED_KEY];
  const settingsChange = changes[HOME_BEAUTIFY_SETTINGS_KEY];
  if (!enabledChange && !settingsChange) return prev;
  const enabled = enabledChange ? enabledChange.newValue === true : prev.enabled;
  const settings = settingsChange
    ? normalizeHomeBeautifySettings(settingsChange.newValue)
    : prev.settings;
  return { enabled, settings };
}
