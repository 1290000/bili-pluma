/**
 * Preview 级性能探针：存在生效的 glass 表面时，仅在滚动事件后的 rAF 循环里采样帧间隔；
 * 帧间隔滚动均值 > thresholdMs（默认 28ms，缓冲 30 帧）→ performance 回退（不持久化）。
 * 触发后停止采样；retry() 清样本并进入 5s 冷却（冷却期内不触发）。
 * DOM 可测钩子：探测循环运行期间在 #pv-root 写 data-pv-fx-probe="on"（停止即移除）。
 * 测试阈值钩子：仅当 html[data-fx-debug='true'] 时挂 globalThis.__plumaFxTest（生产无此对象）。
 */
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';

export interface PerfProbeConfig {
  thresholdMs: number;
  frames: number;
  cooldownMs: number;
}

export interface PerfFallbackHandle {
  fallback: boolean;
  probing: boolean;
  retry: () => void;
}

const DEFAULT_CONFIG: PerfProbeConfig = { thresholdMs: 28, frames: 30, cooldownMs: 5000 };
const SAMPLE_CAP = 30;
const SCROLL_IDLE_MS = 250;
const PROBE_ATTR = 'data-pv-fx-probe';
const ROOT_ID = 'pv-root';

let config: PerfProbeConfig = { ...DEFAULT_CONFIG };

interface FxTestHandle {
  setPerfConfig: (partial: Partial<PerfProbeConfig>) => void;
}

let testHookAttached = false;

/** 仅在 html[data-fx-debug='true'] 时暴露调参钩子（QA 用）；生产环境无任何全局对象。 */
function ensureTestHook(): void {
  if (testHookAttached || typeof document === 'undefined') return;
  if (document.documentElement.dataset.fxDebug !== 'true') return;
  testHookAttached = true;
  const handle: FxTestHandle = {
    setPerfConfig: (partial: Partial<PerfProbeConfig>): void => {
      config = { ...config, ...partial };
    },
  };
  (globalThis as unknown as { __plumaFxTest?: FxTestHandle }).__plumaFxTest = handle;
}

ensureTestHook();

export function useFxPerfFallback(active: boolean): PerfFallbackHandle {
  const [fallback, setFallback] = useState(false);
  const [probing, setProbing] = useState(false);
  const fallbackRef = useRef(false);
  const cooldownUntilRef = useRef(0);
  const activeRef = useRef(active);
  activeRef.current = active;
  const rafRef = useRef<number | null>(null);
  const idleTimerRef = useRef<number | null>(null);
  const lastFrameRef = useRef(0);
  const samplesRef = useRef<number[]>([]);

  const stopProbe = useCallback((): void => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
    lastFrameRef.current = 0;
    samplesRef.current = [];
    const root = document.getElementById(ROOT_ID);
    if (root) root.removeAttribute(PROBE_ATTR);
    setProbing(false);
  }, []);

  const retry = useCallback((): void => {
    fallbackRef.current = false;
    setFallback(false);
    samplesRef.current = [];
    cooldownUntilRef.current = performance.now() + config.cooldownMs;
    stopProbe();
  }, [stopProbe]);

  useEffect(() => {
    ensureTestHook();
    if (!active) {
      stopProbe();
      if (fallbackRef.current) {
        fallbackRef.current = false;
        setFallback(false);
      }
      return;
    }

    const onScroll = (): void => {
      if (fallbackRef.current) return;
      if (performance.now() < cooldownUntilRef.current) return;
      if (document.visibilityState !== 'visible') return;
      const root = document.getElementById(ROOT_ID);
      if (!root) return;
      const rect = root.getBoundingClientRect();
      if (rect.bottom <= 0 || rect.top >= window.innerHeight) return;

      if (idleTimerRef.current !== null) window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = window.setTimeout(() => {
        idleTimerRef.current = null;
        stopProbe();
      }, SCROLL_IDLE_MS);

      if (rafRef.current !== null) return;
      lastFrameRef.current = 0;
      samplesRef.current = [];
      root.setAttribute(PROBE_ATTR, 'on');
      setProbing(true);

      const tick = (now: number): void => {
        rafRef.current = null;
        if (!activeRef.current || fallbackRef.current) {
          stopProbe();
          return;
        }
        const last = lastFrameRef.current;
        lastFrameRef.current = now;
        if (last > 0 && now >= cooldownUntilRef.current) {
          const cap = Math.max(1, Math.min(SAMPLE_CAP, Math.floor(config.frames)));
          const samples = samplesRef.current;
          samples.push(now - last);
          while (samples.length > cap) samples.shift();
          if (samples.length >= cap) {
            const total = samples.reduce((sum, value) => sum + value, 0);
            const mean = total / samples.length;
            if (mean > config.thresholdMs) {
              fallbackRef.current = true;
              setFallback(true);
              stopProbe();
              return;
            }
          }
        }
        rafRef.current = window.requestAnimationFrame(tick);
      };
      rafRef.current = window.requestAnimationFrame(tick);
    };

    const scrollOptions: AddEventListenerOptions = { capture: true, passive: true };
    document.addEventListener('scroll', onScroll, scrollOptions);
    return () => {
      document.removeEventListener('scroll', onScroll, scrollOptions);
      stopProbe();
    };
  }, [active, stopProbe]);

  return { fallback, probing, retry };
}
