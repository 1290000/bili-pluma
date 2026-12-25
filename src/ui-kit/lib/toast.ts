/**
 * Toast / Snackbar 队列 store（模块级，最多同时 4 条）。
 * 自动消失计时器放在 ToastHost 单条组件的 useEffect 中（见 ui/ToastHost.tsx）。
 */
import { useEffect, useState } from 'preact/hooks';
import { motionDuration } from './modal';

export type ToastKind = 'info' | 'success' | 'warning' | 'error';

export interface ToastOptions {
  message: string;
  kind?: ToastKind | undefined;
  actionLabel?: string | undefined;
  onAction?: (() => void) | undefined;
  durationMs?: number | undefined;
}

export interface ToastItem {
  id: string;
  message: string;
  kind: ToastKind;
  actionLabel?: string | undefined;
  onAction?: (() => void) | undefined;
  durationMs: number;
  leaving: boolean;
}

const MAX_TOASTS = 4;
/** 退出动画窗口，与 --mui-dur-base 同值（JS 定时器例外，见架构 §1.8.13）。 */
const EXIT_MS = 200;

let items: ToastItem[] = [];
let seq = 0;
const listeners = new Set<(list: readonly ToastItem[]) => void>();

function emit(): void {
  const snapshot = items.slice();
  listeners.forEach((listener) => listener(snapshot));
}

function removeToast(id: string): void {
  const next = items.filter((item) => item.id !== id);
  if (next.length === items.length) return;
  items = next;
  emit();
}

export function showToast(options: ToastOptions): string {
  seq += 1;
  const id = `toast-${seq}`;
  const item: ToastItem = {
    id,
    message: options.message,
    kind: options.kind ?? 'info',
    durationMs: options.durationMs ?? 4000,
    leaving: false,
    ...(options.actionLabel !== undefined ? { actionLabel: options.actionLabel } : {}),
    ...(options.onAction !== undefined ? { onAction: options.onAction } : {}),
  };
  const active = items.filter((entry) => !entry.leaving);
  if (active.length >= MAX_TOASTS) {
    const oldest = active[0];
    if (oldest) closeToast(oldest.id);
  }
  items = [...items, item];
  emit();
  return id;
}

export function closeToast(id: string): void {
  const target = items.find((item) => item.id === id);
  if (!target || target.leaving) return;
  items = items.map((item) => (item.id === id ? { ...item, leaving: true } : item));
  emit();
  window.setTimeout(() => removeToast(id), motionDuration(EXIT_MS));
}

export function subscribeToast(listener: (list: readonly ToastItem[]) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useToasts(): readonly ToastItem[] {
  const [list, setList] = useState<readonly ToastItem[]>(items.slice());
  useEffect(() => {
    setList(items.slice());
    return subscribeToast(setList);
  }, []);
  return list;
}
