/**
 * Pluma 扩展面板设置 store：{ qualityDemo, cleanDuration, cleanFollow }（默认均 false）。
 * 持久化 key：pluma.showcase.pluma-panel（与 pluma.showcase.preview 独立：显示域 vs 画质/净化域）。
 * 读取失败 / 越界 / 缺失字段容错回落默认值；旧键（R5 的推广位净化键）被忽略、不做值迁移。
 * 不触碰账号凭据与网络。
 */
import { useEffect, useState } from 'preact/hooks';
import { readJson, writeJson } from '@ui-kit/lib/storage';

export interface PlumaPanelSettings {
  /** 画质 Tab：开启后宽卡显示「1080P+（演示）」徽标（纯本地） */
  qualityDemo: boolean;
  /** 净化 Tab：隐藏卡片封面时长角标（root data-pv-clean-duration；R6 起替代原推广位净化开关） */
  cleanDuration: boolean;
  /** 净化 Tab：隐藏卡片「已关注」徽标（root data-pv-clean-follow） */
  cleanFollow: boolean;
}

export const PLUMA_PANEL_DEFAULTS: PlumaPanelSettings = {
  qualityDemo: false,
  cleanDuration: false,
  cleanFollow: false,
};

export const PLUMA_PANEL_KEY = 'pluma.showcase.pluma-panel';

function toBool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

/** 把任意输入校验为合法 PlumaPanelSettings（永不抛错；缺失字段回落默认；旧推广位净化键忽略）。 */
export function validatePlumaPanel(value: unknown): PlumaPanelSettings {
  if (typeof value !== 'object' || value === null) return { ...PLUMA_PANEL_DEFAULTS };
  const record = value as Record<string, unknown>;
  return {
    qualityDemo: toBool(record['qualityDemo'], PLUMA_PANEL_DEFAULTS.qualityDemo),
    cleanDuration: toBool(record['cleanDuration'], PLUMA_PANEL_DEFAULTS.cleanDuration),
    cleanFollow: toBool(record['cleanFollow'], PLUMA_PANEL_DEFAULTS.cleanFollow),
  };
}

function readStored(): PlumaPanelSettings {
  const stored = readJson(PLUMA_PANEL_KEY, (value) => validatePlumaPanel(value));
  return stored ?? { ...PLUMA_PANEL_DEFAULTS };
}

let state: PlumaPanelSettings = readStored();
const listeners = new Set<(settings: PlumaPanelSettings) => void>();

function emit(): void {
  const snapshot = state;
  listeners.forEach((listener) => listener(snapshot));
}

export function loadPlumaPanelSettings(): PlumaPanelSettings {
  return { ...state };
}

/** 校验 → 写 storage → 通知订阅者。 */
export function savePlumaPanelSettings(next: PlumaPanelSettings): void {
  state = validatePlumaPanel(next);
  writeJson(PLUMA_PANEL_KEY, state);
  emit();
}

export function resetPlumaPanelSettings(): void {
  state = { ...PLUMA_PANEL_DEFAULTS };
  writeJson(PLUMA_PANEL_KEY, state);
  emit();
}

export function subscribePlumaPanel(listener: (settings: PlumaPanelSettings) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function usePlumaPanelSettings(): PlumaPanelSettings {
  const [settings, setSettings] = useState<PlumaPanelSettings>(state);
  useEffect(() => {
    setSettings(state);
    return subscribePlumaPanel(setSettings);
  }, []);
  return settings;
}
