/**
 * 主题 store：light / dark / system。
 * - 应用点：html[data-theme] + html.style.colorScheme（组件不写任何 [data-theme] 分支）。
 * - 快照带 revision：System 模式下 OS 切主题时 mode 不变，靠新对象触发订阅者重渲染。
 * - 首屏无 FOUC 由 index.html 内联脚本保证，initTheme() 只做对齐 + 挂监听。
 */
import { useEffect, useState } from 'preact/hooks';
import { readString, writeString } from '@ui-kit/lib/storage';

export type ThemeMode = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';

export interface ThemeSnapshot {
  mode: ThemeMode;
  resolved: ResolvedTheme;
  revision: number;
}

export interface ThemeHandle {
  mode: ThemeMode;
  resolved: ResolvedTheme;
  setMode: (next: ThemeMode) => void;
}

const STORAGE_KEY = 'pluma.showcase.theme';
const DARK_QUERY = '(prefers-color-scheme: dark)';

function isThemeMode(value: string | null): value is ThemeMode {
  return value === 'light' || value === 'dark' || value === 'system';
}

function systemPrefersDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia(DARK_QUERY).matches;
}

function resolveMode(next: ThemeMode): ResolvedTheme {
  if (next === 'system') return systemPrefersDark() ? 'dark' : 'light';
  return next;
}

let mode: ThemeMode = 'system';
let resolved: ResolvedTheme = resolveMode('system');
let revision = 0;
let snapshot: ThemeSnapshot = { mode, resolved, revision };
let initialized = false;
const listeners = new Set<(snap: ThemeSnapshot) => void>();

function apply(): void {
  resolved = resolveMode(mode);
  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    root.dataset.theme = resolved;
    root.style.colorScheme = resolved;
  }
  revision += 1;
  snapshot = { mode, resolved, revision };
  listeners.forEach((listener) => listener(snapshot));
}

/** 对齐 index.html 内联脚本的初始结果，并注册一次系统主题变化监听。幂等。 */
export function initTheme(): void {
  if (initialized) return;
  initialized = true;
  const saved = readString(STORAGE_KEY);
  if (isThemeMode(saved)) mode = saved;
  apply();
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    const query = window.matchMedia(DARK_QUERY);
    query.addEventListener('change', () => {
      if (mode === 'system') apply();
    });
  }
}

export function getThemeMode(): ThemeMode {
  return mode;
}

export function setThemeMode(next: ThemeMode): void {
  mode = next;
  writeString(STORAGE_KEY, next);
  apply();
}

export function subscribeTheme(listener: (snap: ThemeSnapshot) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useThemeMode(): ThemeHandle {
  const [snap, setSnap] = useState<ThemeSnapshot>(snapshot);
  useEffect(() => {
    setSnap(snapshot);
    return subscribeTheme(setSnap);
  }, []);
  return { mode: snap.mode, resolved: snap.resolved, setMode: setThemeMode };
}

/**
 * 读取指定主题下的 CSS 变量计算值：隐藏探针元素 + getComputedStyle，零漂移。
 * 不传 theme 时读当前 html[data-theme] 下的值。
 */
export function readCssVar(name: string, theme?: ResolvedTheme): string {
  if (typeof document === 'undefined' || !document.body) return '';
  const probe = document.createElement('div');
  probe.setAttribute('aria-hidden', 'true');
  probe.style.position = 'absolute';
  probe.style.visibility = 'hidden';
  probe.style.pointerEvents = 'none';
  probe.style.width = '0';
  probe.style.height = '0';
  if (theme) probe.dataset.theme = theme;
  document.body.appendChild(probe);
  const value = getComputedStyle(probe).getPropertyValue(name).trim();
  probe.remove();
  return value;
}

/**
 * 展示辅助（非接口契约）：把 getComputedStyle 返回的 `rgb()/rgba()` 格式化为
 * `#RRGGBB`（alpha<1 时追加 ` · α0.8`）。仅用于 Token 数值展示，不参与任何逻辑。
 */
export function formatColorValue(value: string): string {
  const trimmed = value.trim();
  const match = /^rgba?\(([^)]+)\)$/.exec(trimmed);
  if (!match) return trimmed;
  const parts = (match[1] ?? '').split(/[,\s/]+/).filter((part) => part.length > 0);
  const r = Number(parts[0]);
  const g = Number(parts[1]);
  const b = Number(parts[2]);
  const a = parts.length > 3 ? Number(parts[3]) : 1;
  if (![r, g, b].every((n) => Number.isFinite(n))) return trimmed;
  const toHex = (n: number): string =>
    Math.round(Math.max(0, Math.min(255, n)))
      .toString(16)
      .padStart(2, '0')
      .toUpperCase();
  const hex = `#${toHex(r)}${toHex(g)}${toHex(b)}`;
  if (Number.isFinite(a) && a < 0.999) return `${hex} · α${Number(a.toFixed(3))}`;
  return hex;
}
