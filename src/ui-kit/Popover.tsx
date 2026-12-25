import type { ComponentChildren, JSX } from 'preact';
import { createPortal } from 'preact/compat';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { Placement } from './lib/geometry';
import { computeAnchoredPosition, intersectionRatio } from './lib/geometry';
import { useDismiss, usePresence } from './lib/modal';
import { activeElementOf, useKitRoot } from './root';

/**
 * 所有浮层统一挂到 Portal 容器（缺失时返回 null，不抛错）。
 *
 * 容器来自 `KitRootContext.portalContainer`：无 Provider（Showcase）时 = 现状
 * `document.getElementById('overlay-root')`；closed shadow 内由 Provider 指定 shadow 内节点。
 */
export function Portal(props: { children: ComponentChildren }): JSX.Element | null {
  const { portalContainer } = useKitRoot();
  if (!portalContainer) return null;
  return createPortal(props.children, portalContainer);
}

export interface PopoverProps {
  open: boolean;
  anchor: HTMLElement | null;
  onClose: () => void;
  /** 面板 id（供触发器 aria-controls 引用） */
  id?: string | undefined;
  /** 抬升层级：zIndex = calc(var(--mui-z-overlay) + 2)（902；沉浸内弹层 / Dialog 内 Select） */
  elevated?: boolean | undefined;
  /**
   * 额外重定位键：值变化（如容器档位 data-pv-w 切换）→ 提交后的 layout 阶段同步 place()。
   * 用于「anchor 元素引用不变、但位置/宽度随档位变化」的场景（跨档 resize 提交后重锚定）。
   */
  repositionKey?: string | number | undefined;
  placement?: Placement | undefined;
  gap?: number | undefined;
  padding?: number | undefined;
  /** Select 用：宽度 = 锚点宽（且 ≥ 锚点宽） */
  matchWidth?: boolean | undefined;
  role?: 'menu' | 'listbox' | 'dialog' | 'presentation' | undefined;
  ariaLabel?: string | undefined;
  testId?: string | undefined;
  /** 打开时聚焦首个可聚焦项（优先 [aria-selected='true']，或 initialFocusSelector 指定的选择器）；关闭时若焦点在浮层内 → anchor.focus() */
  initialFocus?: boolean | undefined;
  /**
   * 打开时优先聚焦的选择器（追加 :not([disabled])）；缺省 '[aria-selected="true"]'（旧行为不变）。
   * 例：分区浮层传 '[data-active="true"]' 聚焦当前选中项。
   */
  initialFocusSelector?: string | undefined;
  ignoreOutside?: ReadonlyArray<HTMLElement | null> | undefined;
  onKeyDown?: ((e: KeyboardEvent) => void) | undefined;
  /** 可选：最大高度封顶（与视口可用空间取小；GlassPopup 等用 416） */
  maxHeight?: number | undefined;
  boundary?: { width: number; height: number } | undefined;
  class?: string | undefined;
  children: ComponentChildren;
}

interface PopoverPosition {
  x: number;
  y: number;
  placement: Placement;
  maxHeight: number;
  minWidth: number;
}

/** 锚定浮层：fixed 定位 + 自动翻转 + 视口 clamp + maxHeight 滚动；outside/ESC 关闭。 */
export function Popover(props: PopoverProps): JSX.Element | null {
  const {
    open,
    anchor,
    onClose,
    id,
    elevated = false,
    repositionKey,
    placement = 'bottom-start',
    gap = 8,
    padding = 8,
    matchWidth = false,
    role = 'presentation',
    ariaLabel,
    testId,
    initialFocus = false,
    initialFocusSelector,
    ignoreOutside,
    onKeyDown,
    maxHeight,
    boundary,
    class: className,
    children,
  } = props;
  const presence = usePresence(open, 150);
  const { root } = useKitRoot();
  const panelRef = useRef<HTMLDivElement>(null);
  const anchorRef = useRef<HTMLElement | null>(anchor);
  anchorRef.current = anchor;
  const lastAnchorRef = useRef<HTMLElement | null>(anchor);
  if (anchor) lastAnchorRef.current = anchor;
  const wasOpenRef = useRef(false);
  const [pos, setPos] = useState<PopoverPosition | null>(null);
  // 供 rAF / 事件回调读取最新值，避免旧闭包重复关闭或漏关
  const openRef = useRef(open);
  openRef.current = open;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // 测量 + 定位：打开、锚点/方位/宽度策略变化、窗口 resize、任意滚动时重算。
  // scroll / resize 经 rAF 合并（每帧最多 1 次 place）；锚点丢失或与视口交集 <50% → onClose。
  useLayoutEffect(() => {
    if (!presence.mounted) return;
    const panel = panelRef.current;
    if (!panel) return;

    const closeIfOpen = (): void => {
      if (openRef.current) onCloseRef.current();
    };

    const place = (): void => {
      const vw = boundary?.width ?? window.innerWidth;
      const vh = boundary?.height ?? window.innerHeight;
      const anchorEl = anchorRef.current;
      if (!anchorEl || !anchorEl.isConnected) {
        closeIfOpen();
        return;
      }
      const r = anchorEl.getBoundingClientRect();
      const rect = { x: r.x, y: r.y, width: r.width, height: r.height };
      if (intersectionRatio(rect, { width: vw, height: vh }) < 0.5) {
        closeIfOpen();
        return;
      }
      // 不受上一帧 inline maxHeight 截断影响的高度：翻转/落点决策与渲染结果解耦，避免截断↔翻转抖动
      const width = panel.offsetWidth;
      const desiredH = Math.max(panel.offsetHeight, panel.scrollHeight);
      const capH = maxHeight !== undefined ? Math.min(desiredH, maxHeight) : desiredH;
      const result = computeAnchoredPosition(
        rect,
        { width, height: capH },
        {
          placement,
          gap,
          padding,
          viewportWidth: vw,
          viewportHeight: vh,
        },
      );
      const minWidth = matchWidth ? Math.round(rect.width) : 0;
      const cappedMaxHeight =
        maxHeight !== undefined ? Math.min(result.maxHeight, maxHeight) : result.maxHeight;
      setPos((prev) => {
        if (
          prev &&
          prev.x === result.x &&
          prev.y === result.y &&
          prev.placement === result.placement &&
          prev.maxHeight === cappedMaxHeight &&
          prev.minWidth === minWidth
        ) {
          return prev;
        }
        return {
          x: result.x,
          y: result.y,
          placement: result.placement,
          maxHeight: cappedMaxHeight,
          minWidth,
        };
      });
    };

    let rafId: number | null = null;
    const schedule = (): void => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        place();
      });
    };
    // resize 走「双 rAF」：同一渲染帧里 resize 事件先于 ResizeObserver 回调触发 → 首帧 place()
    // 会拿「新视口 + 旧档位 DOM」的过渡态 anchor rect（位置错位，交集 <50% 时还会误关）。
    // 等下一帧（ResizeObserver → 状态提交 / DOM 更新已落地）再重算。scroll 保持单 rAF。
    const scheduleAfterCommit = (): void => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = window.requestAnimationFrame(() => {
          rafId = null;
          place();
        });
      });
    };

    place(); // 首帧同步（layout 阶段，绘制前）
    window.addEventListener('resize', scheduleAfterCommit);
    window.addEventListener('scroll', schedule, true);
    return () => {
      window.removeEventListener('resize', scheduleAfterCommit);
      window.removeEventListener('scroll', schedule, true);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [
    presence.mounted,
    anchor,
    placement,
    gap,
    padding,
    matchWidth,
    maxHeight,
    repositionKey,
    boundary?.width,
    boundary?.height,
  ]);

  useDismiss({
    enabled: open,
    onDismiss: onClose,
    ignoreRefs: [
      panelRef,
      anchorRef,
      ...(ignoreOutside ?? []).map((element) => ({ current: element })),
    ],
  });

  // 打开时聚焦：优先 initialFocusSelector（缺省 [aria-selected='true']），其次首个可聚焦元素
  useEffect(() => {
    if (!open || !initialFocus) return;
    const raf = window.requestAnimationFrame(() => {
      const panel = panelRef.current;
      if (!panel) return;
      const preferred = initialFocusSelector ?? '[aria-selected="true"]';
      const target =
        panel.querySelector<HTMLElement>(`${preferred}:not([disabled])`) ??
        panel.querySelector<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), [role="menuitem"]:not([disabled]), [role="option"]:not([disabled]), [tabindex]:not([tabindex="-1"])',
        );
      target?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [open, initialFocus, initialFocusSelector]);

  // 关闭后焦点归还：仅当焦点还在浮层内或已落回 body 时（不抢外部点击目标）
  useEffect(() => {
    if (open) {
      wasOpenRef.current = true;
      return;
    }
    if (!wasOpenRef.current) return;
    wasOpenRef.current = false;
    const activeEl = activeElementOf(root);
    const anchorEl = lastAnchorRef.current;
    const panel = panelRef.current;
    const inside = panel !== null && activeEl instanceof Node && panel.contains(activeEl);
    if (
      anchorEl &&
      anchorEl.isConnected &&
      (inside || activeEl === null || activeEl === document.body)
    ) {
      anchorEl.focus({ preventScroll: true });
    }
  }, [open]);

  if (!presence.mounted) return null;

  const effectivePlacement = pos?.placement ?? placement;
  const zIndex = elevated ? 'calc(var(--mui-z-overlay) + 2)' : 'var(--mui-z-popover)';
  const style: JSX.CSSProperties = pos
    ? {
        position: 'fixed',
        top: pos.y,
        left: pos.x,
        zIndex,
        maxHeight: pos.maxHeight,
        ...(pos.minWidth > 0 ? { minWidth: pos.minWidth } : {}),
      }
    : {
        position: 'fixed',
        top: -9999,
        left: -9999,
        zIndex,
        visibility: 'hidden',
      };

  return (
    <Portal>
      <div
        ref={panelRef}
        id={id}
        class={className ? `mx-popover ${className}` : 'mx-popover'}
        role={role}
        aria-label={ariaLabel}
        data-state={presence.state}
        data-placement={effectivePlacement}
        data-testid={testId}
        tabIndex={-1}
        style={style}
        onKeyDown={onKeyDown}
        onTransitionEnd={presence.onExitTransitionEnd}
      >
        {children}
      </div>
    </Portal>
  );
}

export interface TooltipProps {
  label: string;
  children: ComponentChildren;
  placement?: 'top' | 'bottom' | undefined;
  delayMs?: number | undefined;
  testId?: string | undefined;
  /** 触发器已有可见文字时禁用（保持稳定 DOM：仍包一层 wrapper，不挂事件） */
  disabled?: boolean | undefined;
  /** 抬升层级：zIndex = calc(var(--mui-z-overlay) + 2)（沉浸模式内 Tooltip 不被 .pv-immersive 盖住） */
  elevated?: boolean | undefined;
}

interface TipPosition {
  x: number;
  y: number;
  placement: Placement;
}

/** Tooltip：悬停/聚焦 400ms 后出现、离开 150ms 后消失；role=tooltip，不抢焦点。 */
export function Tooltip(props: TooltipProps): JSX.Element {
  const {
    label,
    children,
    placement = 'top',
    delayMs = 400,
    testId,
    disabled = false,
    elevated = false,
  } = props;
  const [open, setOpen] = useState(false);
  const presence = usePresence(open, 150);
  const anchorRef = useRef<HTMLSpanElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<number | null>(null);
  const tipId = useId();
  const [pos, setPos] = useState<TipPosition | null>(null);

  const clearTimer = (): void => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const scheduleOpen = (): void => {
    if (disabled || timerRef.current !== null) return;
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setOpen(true);
    }, delayMs);
  };

  const close = (): void => {
    clearTimer();
    setOpen(false);
  };

  useEffect(() => () => clearTimer(), []);

  // disabled 切换为 true 时立即收起（含进行中的延迟计时器）
  useEffect(() => {
    if (!disabled) return;
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setOpen(false);
  }, [disabled]);

  useLayoutEffect(() => {
    if (!presence.mounted) return;
    const anchor = anchorRef.current;
    const tip = tipRef.current;
    if (!anchor || !tip) return;
    const rect = anchor.getBoundingClientRect();
    const result = computeAnchoredPosition(
      { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
      { width: tip.offsetWidth, height: tip.offsetHeight },
      {
        placement,
        gap: 8,
        padding: 8,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
      },
    );
    const nextPlacement: Placement =
      result.placement === 'top' ? 'top' : result.placement === 'bottom' ? 'bottom' : placement;
    setPos((prev) => {
      if (prev && prev.x === result.x && prev.y === result.y && prev.placement === nextPlacement) {
        return prev;
      }
      return { x: result.x, y: result.y, placement: nextPlacement };
    });
  }, [presence.mounted, placement, label]);

  return (
    <>
      <span
        ref={anchorRef}
        class="mx-tooltip-anchor"
        aria-describedby={open ? tipId : undefined}
        onPointerEnter={scheduleOpen}
        onPointerLeave={close}
        onFocusIn={scheduleOpen}
        onFocusOut={close}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && open) {
            event.stopPropagation();
            close();
          }
        }}
      >
        {children}
      </span>
      {presence.mounted ? (
        <Portal>
          <div
            ref={tipRef}
            id={tipId}
            role="tooltip"
            class="mx-tooltip"
            data-state={presence.state}
            data-placement={pos?.placement ?? placement}
            data-testid={testId}
            style={
              pos
                ? {
                    top: pos.y,
                    left: pos.x,
                    zIndex: elevated ? 'calc(var(--mui-z-overlay) + 2)' : 'var(--mui-z-tooltip)',
                  }
                : {
                    top: -9999,
                    left: -9999,
                    visibility: 'hidden',
                    zIndex: elevated ? 'calc(var(--mui-z-overlay) + 2)' : 'var(--mui-z-tooltip)',
                  }
            }
            onTransitionEnd={presence.onExitTransitionEnd}
          >
            {label}
          </div>
        </Portal>
      ) : null}
    </>
  );
}
