/**
 * 浮层生命周期基建：
 * - usePresence：state 驱动 transition 的挂载/退出窗口（transitionend 触发卸载 + 兜底 timer）。
 * - motionDuration：html[data-motion='off'] / prefers-reduced-motion 下返回 0（立即卸载）。
 * - pushModal：引用计数，0→1 时 html[data-modal-open] + #app.inert；归零时解除。
 * - useFocusTrap：初始焦点顺序 + Tab 循环 + 停用时归还焦点。
 * - useDismiss：outside pointerdown（capture）+ ESC（模块级栈，仅栈顶响应）。
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { activeElementOf, isShadowRoot, useKitRoot } from '../root';

export interface Presence {
  mounted: boolean;
  state: 'open' | 'closing';
  /** 挂到执行退出的元素上：transitionend（opacity/transform 且 target===currentTarget）时立刻卸载 */
  onExitTransitionEnd: (event: TransitionEvent) => void;
}

/**
 * 读取动效时长：html[data-motion='off'] 或 prefers-reduced-motion 时返回 0。
 * 0 表示「无动画窗口」→ usePresence 立即卸载、调用方直接走终态。
 */
export function motionDuration(ms: number): number {
  if (!Number.isFinite(ms) || ms <= 0) return 0;
  if (typeof window === 'undefined' || typeof document === 'undefined') return 0;
  if (document.documentElement.dataset.motion === 'off') return 0;
  if (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    return 0;
  }
  return ms;
}

/**
 * 挂载窗口：open=true 立即挂载；open→false 进入 closing（内容保留，由 transitionend 或
 * motionDuration(exitMs)+50ms 兜底 timer 卸载）；eff<=0 时立即卸载（不经过 closing）。
 * 反向（closing → open）：清 timer，state 回 'open'，交回 CSS 同属性列表自然过渡。
 */
export function usePresence(open: boolean, exitMs: number): Presence {
  const [mounted, setMounted] = useState(open);
  const [pendingExit, setPendingExit] = useState(false);
  const timerRef = useRef<number | null>(null);
  const openRef = useRef(open);
  openRef.current = open;
  const mountedRef = useRef(mounted);
  mountedRef.current = mounted;

  useEffect(() => {
    if (open) {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      setPendingExit(false);
      setMounted(true);
      return;
    }
    if (!mounted || pendingExit) return;
    const eff = motionDuration(exitMs);
    if (eff <= 0) {
      setMounted(false);
      return;
    }
    setPendingExit(true);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setPendingExit(false);
      setMounted(false);
    }, eff + 50);
  }, [open, exitMs, mounted, pendingExit]);

  useEffect(
    () => () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    },
    [],
  );

  const onExitTransitionEnd = (event: TransitionEvent): void => {
    if (openRef.current || !mountedRef.current) return;
    if (event.target !== event.currentTarget) return;
    const property = event.propertyName;
    if (property !== 'opacity' && property !== 'transform') return;
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setPendingExit(false);
    setMounted(false);
  };

  return { mounted: open || mounted, state: open ? 'open' : 'closing', onExitTransitionEnd };
}

let modalCount = 0;

/** 打开 modal 时调用；返回的 unlock 可安全地多次调用。 */
export function pushModal(): () => void {
  modalCount += 1;
  const root = document.documentElement;
  root.setAttribute('data-modal-open', 'true');
  const app = document.getElementById('app');
  if (app) app.setAttribute('inert', '');
  let released = false;
  return () => {
    if (released) return;
    released = true;
    modalCount = Math.max(0, modalCount - 1);
    if (modalCount === 0) {
      root.removeAttribute('data-modal-open');
      const currentApp = document.getElementById('app');
      if (currentApp) currentApp.removeAttribute('inert');
    }
  };
}

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

function getFocusable(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => el.tabIndex >= 0 && !el.hasAttribute('disabled'),
  );
}

export interface FocusTrapOptions {
  initialFocusRef?: { current: HTMLElement | null } | undefined;
  restoreFocus?: boolean | undefined;
}

export function useFocusTrap(
  containerRef: { current: HTMLElement | null },
  active: boolean,
  options?: FocusTrapOptions,
): void {
  const optionsRef = useRef<FocusTrapOptions>(options ?? {});
  optionsRef.current = options ?? {};
  const { root } = useKitRoot();

  useEffect(() => {
    if (!active) return;
    const container = containerRef.current;
    if (!container) return;
    const activeAtOpen = activeElementOf(root);
    const previous = activeAtOpen instanceof HTMLElement ? activeAtOpen : null;

    const raf = window.requestAnimationFrame(() => {
      const opts = optionsRef.current;
      const preferred =
        opts.initialFocusRef?.current ??
        container.querySelector<HTMLElement>('[data-autofocus]') ??
        getFocusable(container)[0] ??
        container;
      preferred.focus({ preventScroll: true });
    });

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Tab') return;
      const items = getFocusable(container);
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) {
        event.preventDefault();
        container.focus({ preventScroll: true });
        return;
      }
      const activeEl = activeElementOf(root);
      const inside = activeEl instanceof Node && container.contains(activeEl);
      if (event.shiftKey) {
        if (!inside || activeEl === first) {
          event.preventDefault();
          last.focus({ preventScroll: true });
        }
      } else if (!inside || activeEl === last) {
        event.preventDefault();
        first.focus({ preventScroll: true });
      }
    };

    document.addEventListener('keydown', onKeyDown, true);

    return () => {
      window.cancelAnimationFrame(raf);
      document.removeEventListener('keydown', onKeyDown, true);
      if (optionsRef.current.restoreFocus !== false && previous && previous.isConnected) {
        previous.focus({ preventScroll: true });
      }
    };
  }, [active, containerRef]);
}

export interface DismissOptions {
  enabled: boolean;
  onDismiss: () => void;
  ignoreRefs?: ReadonlyArray<{ current: HTMLElement | null }> | undefined;
  closeOnEsc?: boolean | undefined;
  closeOnOutside?: boolean | undefined;
}

const dismissStack: symbol[] = [];

export function useDismiss(options: DismissOptions): void {
  const latest = useRef<DismissOptions>(options);
  latest.current = options;
  const { root } = useKitRoot();

  useEffect(() => {
    if (!options.enabled) return;
    const token = Symbol('dismiss');
    dismissStack.push(token);

    const handleOutside = (event: Event): void => {
      const opts = latest.current;
      if (opts.closeOnOutside === false) return;
      const target = event.target;
      if (!(target instanceof Node)) return;
      // Toast 反馈层（撤销 / 关闭）不是「外部」：点「撤销」不应关闭正在操作的面板（收藏 6s 撤销）
      if (target instanceof Element && target.closest('.mx-toast-region')) return;
      for (const ref of opts.ignoreRefs ?? []) {
        if (ref.current && ref.current.contains(target)) return;
      }
      opts.onDismiss();
    };

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      const opts = latest.current;
      if (opts.closeOnEsc === false) return;
      if (dismissStack[dismissStack.length - 1] !== token) return;
      event.stopPropagation();
      opts.onDismiss();
    };

    /**
     * closed shadow 分支：
     * - shadow root 上的 pointerdown（capture）拿到的是**真实 target**（不会被重定向成 host），
     *   用它做 ignoreRefs / toast 判定，与 document 分支逐字同款；
     * - document 上再挂一条：`event.target === root.host` = 点在 shadow 内 → 交给上一条；
     *   其余 = 外部点击 → dismiss。
     */
    const isShadow = isShadowRoot(root);
    const shadowHost = isShadowRoot(root) ? root.host : null;
    const onShadowPointerDown = (event: Event): void => {
      handleOutside(event);
    };
    const onDocumentPointerDownForShadow = (event: Event): void => {
      if (shadowHost !== null && event.target === shadowHost) return;
      handleOutside(event);
    };

    if (isShadow) {
      root.addEventListener('pointerdown', onShadowPointerDown, true);
      document.addEventListener('pointerdown', onDocumentPointerDownForShadow, true);
    } else {
      document.addEventListener('pointerdown', handleOutside, true);
    }
    document.addEventListener('keydown', onKeyDown, true);

    return () => {
      if (isShadow) {
        root.removeEventListener('pointerdown', onShadowPointerDown, true);
        document.removeEventListener('pointerdown', onDocumentPointerDownForShadow, true);
      } else {
        document.removeEventListener('pointerdown', handleOutside, true);
      }
      document.removeEventListener('keydown', onKeyDown, true);
      const index = dismissStack.indexOf(token);
      if (index >= 0) dismissStack.splice(index, 1);
    };
  }, [options.enabled, root]);
}
