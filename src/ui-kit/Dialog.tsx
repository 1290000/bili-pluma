import type { ComponentChildren, JSX } from 'preact';
import { useEffect, useId, useRef } from 'preact/hooks';
import { pushModal, useDismiss, useFocusTrap, usePresence } from './lib/modal';
import { IconButton } from './Button';
import { Portal } from './Popover';

/** 浮层统一走 Portal（ui/Popover.tsx 导出），挂到 #overlay-root。 */

/** Dialog / BottomSheet 退出窗口（与 overlay.css 的 transition 时长同值）。 */
const DIALOG_EXIT_MS = 200;
const SHEET_EXIT_MS = 200;

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string | undefined;
  children?: ComponentChildren;
  actions?: ComponentChildren;
  /** sm = 420（Dialog）/ md = 520（Modal 表单） */
  width?: 'sm' | 'md' | undefined;
  /** solid（默认，实色）/ glass（Glass Dialog 示例；r32 不变） */
  surface?: 'solid' | 'glass' | undefined;
  /** 默认 true；false → 输出 data-motion="off" 且立即卸载（Preview 动效开关透传 Portal 浮层） */
  motion?: boolean | undefined;
  testId?: string | undefined;
  class?: string | undefined;
}

/**
 * Dialog / Modal（Modal = width="md" 的用法，不另导出别名）。
 * 生命周期：usePresence(200) transition 化退出窗口（transitionend / 兜底 timer）→ pushModal
 * 锁滚动 + inert → useFocusTrap 焦点陷阱 → useDismiss 仅 ESC（外部点击不关闭，scrim pointerdown 显式关闭）。
 */
export function Dialog(props: DialogProps): JSX.Element | null {
  const {
    open,
    onClose,
    title,
    description,
    children,
    actions,
    width = 'sm',
    surface = 'solid',
    motion = true,
    testId,
    class: className,
  } = props;
  const t = testId ?? 'dialog';
  const presence = usePresence(open, motion ? DIALOG_EXIT_MS : 0);
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descId = useId();

  // 锁滚动 + inert + 关闭时归还焦点
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const unlock = pushModal();
    return () => {
      unlock();
      if (previous && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, [open]);

  useFocusTrap(panelRef, open, { restoreFocus: false });
  useDismiss({ enabled: open, onDismiss: onClose, closeOnEsc: true, closeOnOutside: false });

  if (!presence.mounted) return null;

  const classes = ['mx-dialog'];
  if (className) classes.push(className);
  const maxWidth = width === 'md' ? 'var(--mui-size-modal-max)' : 'var(--mui-size-dialog-max)';
  const motionAttr = motion ? undefined : 'off';

  return (
    <Portal>
      <div
        class="mx-scrim"
        data-state={presence.state}
        data-motion={motionAttr}
        data-testid={`${t}-scrim`}
        aria-hidden="true"
        onPointerDown={onClose}
      />
      <div class="mx-dialog-layer" data-state={presence.state}>
        <div
          ref={panelRef}
          class={classes.join(' ')}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          aria-describedby={description ? descId : undefined}
          tabIndex={-1}
          data-state={presence.state}
          data-surface={surface}
          data-motion={motionAttr}
          data-testid={t}
          style={{ maxWidth }}
          onTransitionEnd={presence.onExitTransitionEnd}
        >
          <header class="mx-dialog__head">
            <h2 class="mx-dialog__title" id={titleId}>
              {title}
            </h2>
            <IconButton
              icon="close"
              label="关闭对话框"
              variant="plain"
              size="md"
              testId={`${t}-close`}
              onClick={onClose}
            />
          </header>
          {description ? (
            <p class="mx-dialog__desc" id={descId}>
              {description}
            </p>
          ) : null}
          {children ? <div class="mx-dialog__body">{children}</div> : null}
          {actions ? <footer class="mx-dialog__actions">{actions}</footer> : null}
        </div>
      </div>
    </Portal>
  );
}

export interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children?: ComponentChildren;
  actions?: ComponentChildren;
  /** 默认 true：拖把手向下拖过阈值或快速甩动即关闭 */
  dragToClose?: boolean | undefined;
  testId?: string | undefined;
}

interface SheetDrag {
  pointerId: number;
  startY: number;
  lastY: number;
  lastT: number;
  velocity: number;
}

const SHEET_CLOSE_DISTANCE = 120;
const SHEET_CLOSE_VELOCITY = 0.6;

/** BottomSheet（桌面化）：底部居中、顶角 r28、把手可拖拽关闭；退出由 transitionend 驱动。 */
export function BottomSheet(props: BottomSheetProps): JSX.Element | null {
  const { open, onClose, title, children, actions, dragToClose = true, testId } = props;
  const t = testId ?? 'bottom-sheet';
  const presence = usePresence(open, SHEET_EXIT_MS);
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const dragRef = useRef<SheetDrag | null>(null);

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const unlock = pushModal();
    return () => {
      unlock();
      if (previous && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, [open]);

  // 关闭时清掉拖拽期间写入的内联样式，让 [data-state='closing'] 的退出过渡生效
  useEffect(() => {
    if (open) return;
    const panel = panelRef.current;
    if (!panel) return;
    panel.style.transition = '';
    panel.style.transform = '';
  }, [open]);

  useFocusTrap(panelRef, open, { restoreFocus: false });
  useDismiss({ enabled: open, onDismiss: onClose, closeOnEsc: true, closeOnOutside: false });

  const onHandlePointerDown = (event: JSX.TargetedPointerEvent<HTMLDivElement>): void => {
    if (!dragToClose) return;
    const panel = panelRef.current;
    if (!panel) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      lastY: event.clientY,
      lastT: performance.now(),
      velocity: 0,
    };
    panel.style.transition = 'none';
    panel.style.transform = 'translate(-50%, 0px)';
  };

  const onHandlePointerMove = (event: JSX.TargetedPointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current;
    const panel = panelRef.current;
    if (!drag || !panel || drag.pointerId !== event.pointerId) return;
    const now = performance.now();
    const dy = Math.max(0, Math.min(400, event.clientY - drag.startY));
    const dt = now - drag.lastT;
    if (dt > 0) drag.velocity = (event.clientY - drag.lastY) / dt;
    drag.lastY = event.clientY;
    drag.lastT = now;
    panel.style.transform = `translate(-50%, ${dy}px)`;
  };

  const onHandlePointerUp = (event: JSX.TargetedPointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current;
    const panel = panelRef.current;
    if (!drag || !panel || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    const dy = Math.max(0, Math.min(400, event.clientY - drag.startY));
    if (dy > SHEET_CLOSE_DISTANCE || drag.velocity > SHEET_CLOSE_VELOCITY) {
      onClose();
      return;
    }
    panel.style.transition =
      'transform var(--mui-dur-slower) var(--mui-ease-sheet), opacity var(--mui-dur-slower) var(--mui-ease-sheet)';
    panel.style.transform = 'translate(-50%, 0px)';
    window.setTimeout(() => {
      if (!panel.isConnected) return;
      panel.style.transition = '';
      panel.style.transform = '';
    }, 400);
  };

  if (!presence.mounted) return null;

  return (
    <Portal>
      <div
        class="mx-scrim"
        data-state={presence.state}
        data-testid={`${t}-scrim`}
        aria-hidden="true"
        onPointerDown={onClose}
      />
      <div
        ref={panelRef}
        class="mx-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-state={presence.state}
        data-testid={t}
        onTransitionEnd={presence.onExitTransitionEnd}
      >
        <div
          class="mx-sheet__handle"
          role="presentation"
          data-testid={`${t}-handle`}
          onPointerDown={onHandlePointerDown}
          onPointerMove={onHandlePointerMove}
          onPointerUp={onHandlePointerUp}
          onPointerCancel={onHandlePointerUp}
        >
          <span class="mx-sheet__grip" aria-hidden="true" />
        </div>
        <header class="mx-sheet__head">
          <h2 class="mx-sheet__title" id={titleId}>
            {title}
          </h2>
          <IconButton
            icon="close"
            label="关闭面板"
            variant="plain"
            size="md"
            testId={`${t}-close`}
            onClick={onClose}
          />
        </header>
        {children ? <div class="mx-sheet__body">{children}</div> : null}
        {actions ? <footer class="mx-sheet__actions">{actions}</footer> : null}
      </div>
    </Portal>
  );
}
