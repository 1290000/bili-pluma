import type { ComponentChildren, JSX } from 'preact';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { clamp, rubberBand } from './lib/geometry';
import { useDismiss, usePresence } from './lib/modal';
import { readJson, writeJson } from './lib/storage';
import { IconButton } from './Button';
import type { IconName } from './Icon';
import { Icon } from './Icon';

export interface FloatingToolbarProps {
  children: ComponentChildren;
  ariaLabel: string;
  testId?: string | undefined;
}

/** 胶囊悬浮工具条：柔光玻璃（blur 20px / saturate 1.8，CSS 近似）+ elevation，z = --mui-z-float。 */
export function FloatingToolbar(props: FloatingToolbarProps): JSX.Element {
  return (
    <div class="mx-floatbar" role="toolbar" aria-label={props.ariaLabel} data-testid={props.testId}>
      {props.children}
    </div>
  );
}

export type FloatingPlacement = 'top-right' | 'top-left' | 'bottom-right' | 'bottom-left';

export interface FloatingPanelProps {
  title: string;
  icon?: IconName | undefined;
  stageRef: { current: HTMLElement | null };
  width?: number | undefined;
  defaultOpen?: boolean | undefined;
  defaultPlacement?: FloatingPlacement | undefined;
  /** 顶部锚角（top-left / top-right）时锚点距舞台上沿的距离；默认 PLACEMENT_INSET=16 */
  dockTopOffset?: number | undefined;
  dismissOnOutsideClick?: boolean | undefined;
  /** 展开面板材质：solid（默认）/ glass（控制中心） */
  surface?: 'solid' | 'glass' | undefined;
  persistKey?: string | undefined;
  /** 胶囊 aria-label（默认 = title） */
  collapsedLabel?: string | undefined;
  /** root section aria-label（默认 = title） */
  panelLabel?: string | undefined;
  /** 传入即在 header 渲染「重置面板位置」按钮（${t}-reset-pos） */
  onResetPosition?: (() => void) | undefined;
  testId?: string | undefined;
  /** 面板语义标记（如 "pluma"）→ root data-panel-kind；未传不输出该属性 */
  panelKind?: string | undefined;
  onOpenChange?: ((open: boolean) => void) | undefined;
  children: ComponentChildren;
}

interface FloatState {
  x: number;
  y: number;
  open: boolean;
}

interface StageSize {
  w: number;
  h: number;
}

interface DragState {
  pointerId: number;
  startX: number;
  startY: number;
  originX: number;
  originY: number;
  w: number;
  h: number;
}

function validateFloatState(value: unknown): FloatState | null {
  if (typeof value !== 'object' || value === null) return null;
  const record = value as Record<string, unknown>;
  const x = record['x'];
  const y = record['y'];
  const open = record['open'];
  if (typeof x !== 'number' || !Number.isFinite(x)) return null;
  if (typeof y !== 'number' || !Number.isFinite(y)) return null;
  if (typeof open !== 'boolean') return null;
  return { x, y, open };
}

const EDGE = 8;
const PLACEMENT_INSET = 16;
const RUBBER_OVERSHOOT = 80;
const RUBBER_FACTOR = 0.35;
/** 回弹过渡窗口：与 --mui-dur-base 同值（JS 定时器例外，见架构 §1.8.13）。 */
const SNAP_MS = 250;
/** 面板退出窗口：与 --mui-dur-base 同值（transitionend 触发卸载 + 50ms 兜底 timer）。 */
const PANEL_EXIT_MS = 200;

const ORIGIN: Record<FloatingPlacement, string> = {
  'top-left': 'top left',
  'top-right': 'top right',
  'bottom-left': 'bottom left',
  'bottom-right': 'bottom right',
};

/**
 * 舞台内悬浮面板：胶囊 ⇄ 展开、header 拖拽（弹性越界 + 松手 clamp 回弹）、resize 重新 clamp、
 * ESC 恒可收起（dismissOnOutsideClick 只控制外部点击）、位置与开合持久化。
 * 几何为「锚角（anchor-corner）模型」：pos = 锚角点在舞台坐标系里的坐标，展开面板从锚角长出
 * （bottom-right 时 translate3d(x−100%, y−100%)），与旧三种 placement 的 rect 逐像素等价。
 */
export function FloatingPanel(props: FloatingPanelProps): JSX.Element {
  const {
    title,
    icon,
    stageRef,
    width = 320,
    defaultOpen = true,
    defaultPlacement = 'top-right',
    dockTopOffset,
    dismissOnOutsideClick = false,
    surface = 'solid',
    persistKey,
    collapsedLabel,
    panelLabel,
    onResetPosition,
    testId,
    panelKind,
    onOpenChange,
    children,
  } = props;
  const t = testId ? testId : 'floating-panel';
  const panelId = useId();
  const rootRef = useRef<HTMLElement>(null);
  const pillRef = useRef<HTMLButtonElement>(null);
  const [stageSize, setStageSize] = useState<StageSize>({ w: 0, h: 0 });
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [open, setOpen] = useState<boolean>(defaultOpen);
  const [dragging, setDragging] = useState(false);
  const [snapping, setSnapping] = useState(false);
  const initializedRef = useRef(false);
  const dragRef = useRef<DragState | null>(null);
  const snapTimerRef = useRef<number | null>(null);
  const pendingPillFocusRef = useRef(false);
  const posRef = useRef(pos);
  posRef.current = pos;

  const anchorRight = defaultPlacement === 'top-right' || defaultPlacement === 'bottom-right';
  const anchorBottom = defaultPlacement === 'bottom-left' || defaultPlacement === 'bottom-right';
  /** 顶部锚角的 dock y（默认 16；控制中心传 72 → 导航下方 8px 间隙） */
  const dockTop = dockTopOffset ?? PLACEMENT_INSET;
  const presence = usePresence(open, PANEL_EXIT_MS);

  const effectiveWidth =
    stageSize.w > 0 ? Math.min(width, Math.max(200, stageSize.w - PLACEMENT_INSET * 2)) : width;

  /** 默认 dock：锚角固定在舞台四角（top 锚角用 dockTop，默认 16）处（与面板 / 胶囊尺寸无关）。 */
  const dockPoint = (size: StageSize): { x: number; y: number } => ({
    x: anchorRight ? size.w - PLACEMENT_INSET : PLACEMENT_INSET,
    y: anchorBottom ? size.h - PLACEMENT_INSET : dockTop,
  });

  /** 顶部锚角的 maxHeight：默认 dock 保持旧值 stageH−32（Floating 区零变化）；自定义 dockTop → stageH−dockTop−8 */
  const topMaxHeight = (): number =>
    dockTop === PLACEMENT_INSET ? stageSize.h - PLACEMENT_INSET * 2 : stageSize.h - dockTop - EDGE;

  /** 锚角可移动范围：等价于旧「左上角 [8, stageW−w−8]」约束（换算后逐像素一致）。 */
  const anchorBounds = (
    w: number,
    h: number,
  ): { minX: number; minY: number; maxX: number; maxY: number } => ({
    minX: anchorRight ? EDGE + w : EDGE,
    maxX: anchorRight
      ? Math.max(EDGE + w, stageSize.w - EDGE)
      : Math.max(EDGE, stageSize.w - w - EDGE),
    minY: anchorBottom ? EDGE + h : EDGE,
    maxY: anchorBottom
      ? Math.max(EDGE + h, stageSize.h - EDGE)
      : Math.max(EDGE, stageSize.h - h - EDGE),
  });

  // 观察舞台尺寸（resize → 重新 clamp）
  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const measure = (): void => {
      const w = stage.clientWidth;
      const h = stage.clientHeight;
      setStageSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    return () => observer.disconnect();
  }, [stageRef]);

  // 首次拿到舞台尺寸：读持久化 / 放置默认 dock（锚角）
  useLayoutEffect(() => {
    if (initializedRef.current || stageSize.w <= 0) return;
    initializedRef.current = true;
    const stored = persistKey ? readJson(persistKey, validateFloatState) : null;
    const nextOpen = stored ? stored.open : defaultOpen;
    setOpen(nextOpen);
    onOpenChange?.(nextOpen);
    if (stored) {
      // 锚角先限制在舞台内（±EDGE）；展开态尺寸可用后由下方 effect 按实际宽高精夹
      setPos({
        x: clamp(stored.x, EDGE, Math.max(EDGE, stageSize.w - EDGE)),
        y: clamp(stored.y, EDGE, Math.max(EDGE, stageSize.h - EDGE)),
      });
    } else {
      setPos(dockPoint(stageSize));
    }
    // 仅在舞台尺寸首次可用时初始化一次
  }, [stageSize.w, stageSize.h]);

  // 开合 / 舞台尺寸变化后重新 clamp（收起态按胶囊实际宽高 clamp → 缩放窗口后胶囊仍在舞台内）
  useLayoutEffect(() => {
    if (!initializedRef.current || stageSize.w <= 0) return;
    const root = rootRef.current;
    if (!root) return;
    const w = root.offsetWidth;
    const h = root.offsetHeight;
    if (w <= 0 || h <= 0) return;
    const b = anchorBounds(w, h);
    setPos((prev) => {
      if (!prev) return prev;
      const next = { x: clamp(prev.x, b.minX, b.maxX), y: clamp(prev.y, b.minY, b.maxY) };
      if (next.x === prev.x && next.y === prev.y) return prev;
      return next;
    });
    // bounds 读取当前渲染的 stageSize / 实际盒尺寸；依赖已覆盖
  }, [open, presence.mounted, stageSize.w, stageSize.h, effectiveWidth]);

  // 收起完成（inner 卸载）后把焦点归还胶囊：
  // 仅当焦点丢失（落在 body / 卸载后的原节点）或仍在面板内时才归还；
  // 若外部点击把焦点交给了别的控件 / 弹层（如点了菜单触发器并打开 Popover），不抢焦点。
  useEffect(() => {
    if (open || presence.mounted) return;
    if (!pendingPillFocusRef.current) return;
    pendingPillFocusRef.current = false;
    const active = document.activeElement;
    const root = rootRef.current;
    const lost = active === null || active === document.body || active === document.documentElement;
    const inside = root !== null && active !== null && root.contains(active);
    if (lost || inside) pillRef.current?.focus({ preventScroll: true });
  }, [open, presence.mounted]);

  useEffect(
    () => () => {
      if (snapTimerRef.current !== null) window.clearTimeout(snapTimerRef.current);
    },
    [],
  );

  const persist = (nextPos: { x: number; y: number } | null, nextOpen: boolean): void => {
    if (!persistKey || !nextPos) return;
    writeJson(persistKey, { x: nextPos.x, y: nextPos.y, open: nextOpen });
  };

  const expand = (): void => {
    pendingPillFocusRef.current = false;
    setOpen(true);
    onOpenChange?.(true);
    persist(posRef.current, true);
    window.requestAnimationFrame(() => {
      const root = rootRef.current;
      if (!root) return;
      const target = root.querySelector<HTMLElement>(
        '.mx-float__body button:not([disabled]), .mx-float__body [role="slider"], .mx-float__body [role="combobox"], .mx-float__body input:not([disabled]), .mx-float__body [tabindex="0"]',
      );
      target?.focus({ preventScroll: true });
    });
  };

  const collapse = (): void => {
    setOpen(false);
    onOpenChange?.(false);
    persist(posRef.current, false);
    pendingPillFocusRef.current = true;
  };

  const resetPosition = (): void => {
    if (stageSize.w <= 0) return;
    const dock = dockPoint(stageSize);
    setPos(dock);
    persist(dock, open);
    setSnapping(true);
    if (snapTimerRef.current !== null) window.clearTimeout(snapTimerRef.current);
    snapTimerRef.current = window.setTimeout(() => {
      snapTimerRef.current = null;
      setSnapping(false);
    }, SNAP_MS);
    onResetPosition?.();
  };

  useDismiss({
    enabled: open,
    onDismiss: collapse,
    ignoreRefs: [rootRef],
    closeOnOutside: dismissOnOutsideClick === true,
  });

  const onHeaderPointerDown = (event: JSX.TargetedPointerEvent<HTMLElement>): void => {
    if (event.button !== 0) return;
    const target = event.target;
    if (
      target instanceof Element &&
      target.closest('button, input, [role="slider"], [data-no-drag]')
    ) {
      return;
    }
    const current = posRef.current;
    const root = rootRef.current;
    if (!current || !root || stageSize.w <= 0) return;
    event.preventDefault();
    const header = event.currentTarget;
    header.setPointerCapture(event.pointerId);
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: current.x,
      originY: current.y,
      w: root.offsetWidth,
      h: root.offsetHeight,
    };
    if (snapTimerRef.current !== null) {
      window.clearTimeout(snapTimerRef.current);
      snapTimerRef.current = null;
    }
    setSnapping(false);
    setDragging(true);
  };

  const onHeaderPointerMove = (event: JSX.TargetedPointerEvent<HTMLElement>): void => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const b = anchorBounds(drag.w, drag.h);
    const rawX = drag.originX + (event.clientX - drag.startX);
    const rawY = drag.originY + (event.clientY - drag.startY);
    setPos({
      x: rubberBand(rawX, b.minX, b.maxX, RUBBER_OVERSHOOT, RUBBER_FACTOR),
      y: rubberBand(rawY, b.minY, b.maxY, RUBBER_OVERSHOOT, RUBBER_FACTOR),
    });
  };

  const onHeaderPointerUp = (event: JSX.TargetedPointerEvent<HTMLElement>): void => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    const header = event.currentTarget;
    if (header.hasPointerCapture(event.pointerId)) header.releasePointerCapture(event.pointerId);
    const b = anchorBounds(drag.w, drag.h);
    const rawX = drag.originX + (event.clientX - drag.startX);
    const rawY = drag.originY + (event.clientY - drag.startY);
    const next = { x: clamp(rawX, b.minX, b.maxX), y: clamp(rawY, b.minY, b.maxY) };
    setPos(next);
    setDragging(false);
    setSnapping(true);
    snapTimerRef.current = window.setTimeout(() => {
      snapTimerRef.current = null;
      setSnapping(false);
    }, SNAP_MS);
    persist(next, open);
  };

  const placed = pos !== null;
  const point = pos ?? { x: 0, y: 0 };
  const translateX = anchorRight ? `calc(${point.x}px - 100%)` : `${point.x}px`;
  const translateY = anchorBottom ? `calc(${point.y}px - 100%)` : `${point.y}px`;

  return (
    <section
      ref={rootRef}
      id={panelId}
      class="mx-float"
      aria-label={panelLabel ?? title}
      data-testid={t}
      data-panel-kind={panelKind}
      data-open={open ? 'true' : 'false'}
      data-anchor={defaultPlacement}
      data-surface={surface}
      data-dragging={dragging ? 'true' : undefined}
      data-snapping={snapping ? 'true' : undefined}
      style={{
        transform: `translate3d(${translateX}, ${translateY}, 0)`,
        width: presence.mounted ? `${effectiveWidth}px` : 'auto',
        visibility: placed ? 'visible' : 'hidden',
      }}
    >
      {presence.mounted ? (
        <div
          class="mx-float__inner"
          data-state={presence.state}
          style={{
            maxHeight:
              stageSize.h > 0
                ? Math.max(160, anchorBottom ? stageSize.h - PLACEMENT_INSET * 2 : topMaxHeight())
                : undefined,
            transformOrigin: ORIGIN[defaultPlacement],
          }}
        >
          <header
            class="mx-float__header"
            data-testid={`${t}-header`}
            onPointerDown={onHeaderPointerDown}
            onPointerMove={onHeaderPointerMove}
            onPointerUp={onHeaderPointerUp}
            onPointerCancel={onHeaderPointerUp}
          >
            {icon ? <Icon name={icon} size={18} class="mx-float__icon" /> : null}
            <span class="mx-float__title">{title}</span>
            {onResetPosition ? (
              <IconButton
                icon="float"
                label="重置面板位置"
                variant="plain"
                size="sm"
                testId={`${t}-reset-pos`}
                onClick={resetPosition}
              />
            ) : null}
            <IconButton
              icon="chevron-up"
              label="收起面板"
              variant="plain"
              size="sm"
              testId={`${t}-toggle`}
              ariaExpanded={open}
              ariaControls={panelId}
              onClick={() => (open ? collapse() : expand())}
            />
          </header>
          <div class="mx-float__body">{children}</div>
        </div>
      ) : (
        <button
          ref={pillRef}
          type="button"
          class="mx-float__pill"
          aria-expanded="false"
          aria-controls={panelId}
          aria-label={collapsedLabel ?? title}
          data-testid={`${t}-toggle`}
          onClick={expand}
        >
          {icon ? <Icon name={icon} size={18} /> : null}
          <span>{title}</span>
        </button>
      )}
    </section>
  );
}
