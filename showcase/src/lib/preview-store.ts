/**
 * Preview 设置 store：{ beautify, cardRadius, bgAlpha, hoverFx, motion, cardMaterial, fxFallback,
 * showQuickLinks }（「显示」域 8 字段）。
 * 持久化 key：pluma.showcase.preview（JSON）；读取失败 / 越界 / 旧 5–8 字段数据（含已退役的头图开关）均容错补默认值。
 * 背景透明度（bgAlpha）只影响舞台背景与壁纸透出，不改变卡片材质（材质由 cardMaterial 独立选择）。
 */
import { useEffect, useState } from 'preact/hooks';
import { readJson, writeJson } from '@ui-kit/lib/storage';

export type CardMaterial = 'solid' | 'tint' | 'glass';

export interface PreviewSettings {
  beautify: boolean;
  cardRadius: number;
  bgAlpha: number;
  hoverFx: boolean;
  motion: boolean;
  cardMaterial: CardMaterial;
  fxFallback: boolean;
  /** 分区浮层：是否渲染「快捷入口」组（6 项；仅控制整组是否出现） */
  showQuickLinks: boolean;
}

export const PREVIEW_DEFAULTS: PreviewSettings = {
  beautify: true,
  cardRadius: 16,
  bgAlpha: 100,
  hoverFx: true,
  motion: true,
  cardMaterial: 'solid',
  fxFallback: false,
  showQuickLinks: true,
};

const STORAGE_KEY = 'pluma.showcase.preview';

function toBool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function toNumber(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

function toMaterial(value: unknown): CardMaterial {
  return value === 'tint' || value === 'glass' || value === 'solid' ? value : 'solid';
}

/**
 * 把任意输入校验/夹取为合法 PreviewSettings（永不抛错；旧数据自动补默认）。
 * 显式按 8 个键取值：旧 JSON 里残留的已退役未知键（如头图开关）被忽略（不崩、不写回）。
 */
export function validatePreview(value: unknown): PreviewSettings {
  if (typeof value !== 'object' || value === null) return { ...PREVIEW_DEFAULTS };
  const record = value as Record<string, unknown>;
  return {
    beautify: toBool(record['beautify'], PREVIEW_DEFAULTS.beautify),
    cardRadius: toNumber(record['cardRadius'], 0, 24, PREVIEW_DEFAULTS.cardRadius),
    bgAlpha: toNumber(record['bgAlpha'], 0, 100, PREVIEW_DEFAULTS.bgAlpha),
    hoverFx: toBool(record['hoverFx'], PREVIEW_DEFAULTS.hoverFx),
    motion: toBool(record['motion'], PREVIEW_DEFAULTS.motion),
    cardMaterial: toMaterial(record['cardMaterial']),
    fxFallback: toBool(record['fxFallback'], PREVIEW_DEFAULTS.fxFallback),
    showQuickLinks: toBool(record['showQuickLinks'], PREVIEW_DEFAULTS.showQuickLinks),
  };
}

function readStored(): PreviewSettings {
  const stored = readJson(STORAGE_KEY, (value) => validatePreview(value));
  return stored ?? { ...PREVIEW_DEFAULTS };
}

let state: PreviewSettings = readStored();
const listeners = new Set<(settings: PreviewSettings) => void>();

function emit(): void {
  const snapshot = state;
  listeners.forEach((listener) => listener(snapshot));
}

export function loadPreview(): PreviewSettings {
  return { ...state };
}

/** 校验 → 写 storage → 通知订阅者（同时作为更新入口使用）。 */
export function savePreview(next: PreviewSettings): void {
  state = validatePreview(next);
  writeJson(STORAGE_KEY, state);
  emit();
}

export function resetPreview(): void {
  state = { ...PREVIEW_DEFAULTS };
  writeJson(STORAGE_KEY, state);
  emit();
}

export function subscribePreview(listener: (settings: PreviewSettings) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function usePreviewSettings(): PreviewSettings {
  const [settings, setSettings] = useState<PreviewSettings>(state);
  useEffect(() => {
    setSettings(state);
    return subscribePreview(setSettings);
  }, []);
  return settings;
}
