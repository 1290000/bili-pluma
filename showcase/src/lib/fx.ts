/**
 * 全局降级探测（唯一全局副作用入口）：
 * - backdrop-filter 不受支持 → html[data-fx-fallback='unsupported']
 * - 系统「减少透明效果」→ html[data-fx-fallback='reduced-transparency']
 * - 两者同时命中时 unsupported 优先；否则移除属性。
 * 只写 html 属性（tokens.css 回退块据此重绑材质 token），不写 localStorage、不写 console、不轮询。
 * `initFx()` 在 main.tsx 的 bootstrap() 中、render 之前调用（幂等）→ 首帧即正确。
 * 调试逃生舱 `html[data-fx='solid']` 为纯 CSS，不由此模块设置。
 * 兼容面：不支持 prefers-reduced-transparency 的浏览器 query 恒 false 且无事件（自然跳过），
 * 由 @supports（unsupported）+ 手动 #8 + 性能探针兜底。
 */
import { useEffect, useState } from 'preact/hooks';

export type FxFallbackReason = 'unsupported' | 'reduced-transparency';

export interface FxState {
  fallback: FxFallbackReason | null;
  backdropSupported: boolean;
}

const REDUCED_TRANSPARENCY_QUERY = '(prefers-reduced-transparency: reduce)';

function detectBackdropSupport(): boolean {
  if (typeof CSS === 'undefined' || typeof CSS.supports !== 'function') return false;
  return (
    CSS.supports('backdrop-filter', 'blur(1px)') ||
    CSS.supports('-webkit-backdrop-filter', 'blur(1px)')
  );
}

function resolveFallback(
  backdropSupported: boolean,
  reducedTransparency: boolean,
): FxFallbackReason | null {
  if (!backdropSupported) return 'unsupported';
  if (reducedTransparency) return 'reduced-transparency';
  return null;
}

let state: FxState = { fallback: null, backdropSupported: true };
let reducedTransparency = false;
let initialized = false;
const listeners = new Set<(next: FxState) => void>();

function writeAttribute(fallback: FxFallbackReason | null): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (fallback) root.setAttribute('data-fx-fallback', fallback);
  else root.removeAttribute('data-fx-fallback');
}

function update(): void {
  const fallback = resolveFallback(state.backdropSupported, reducedTransparency);
  if (fallback === state.fallback) return;
  state = { fallback, backdropSupported: state.backdropSupported };
  writeAttribute(fallback);
  listeners.forEach((listener) => listener(state));
}

/** 启动时探测一次并挂 reduced-transparency 监听；幂等。 */
export function initFx(): void {
  if (initialized) return;
  initialized = true;
  const backdropSupported = detectBackdropSupport();
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    const query = window.matchMedia(REDUCED_TRANSPARENCY_QUERY);
    reducedTransparency = query.matches;
    const onChange = (event: MediaQueryListEvent): void => {
      reducedTransparency = event.matches;
      update();
    };
    if (typeof query.addEventListener === 'function') {
      query.addEventListener('change', onChange);
    } else if (typeof query.addListener === 'function') {
      query.addListener(onChange);
    }
  }
  state = { fallback: null, backdropSupported };
  const fallback = resolveFallback(backdropSupported, reducedTransparency);
  state = { fallback, backdropSupported };
  writeAttribute(fallback);
}

export function getFxState(): FxState {
  return state;
}

export function subscribeFx(listener: (next: FxState) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useFxState(): FxState {
  const [snapshot, setSnapshot] = useState<FxState>(state);
  useEffect(() => {
    setSnapshot(state);
    return subscribeFx(setSnapshot);
  }, []);
  return snapshot;
}
