import type { ComponentChildren, JSX } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { pushModal, useDismiss, usePresence } from '@ui-kit/lib/modal';
import { Icon } from '@ui-kit/Icon';
import { Portal } from '@ui-kit/Popover';

export interface PreviewImmersiveProps {
  open: boolean;
  motion: boolean;
  onClose: () => void;
  /** = <PreviewStage …><PreviewSurface view="immersive" … /></PreviewStage> */
  children: ComponentChildren;
  /** 退出后焦点归还目标（preview-immersive-open 按钮） */
  returnFocusRef: { current: HTMLElement | null };
  /** Pluma 面板展开时挂起沉浸 Esc（第 1 次 Esc 只收面板，第 2 次才退沉浸） */
  escSuspended?: boolean | undefined;
}

const IMMERSIVE_EXIT_MS = 120;

/**
 * 沉浸查看（Portal 到 #overlay-root 的全屏 role=dialog）：
 * pushModal 锁滚动 + #app inert；ESC / 关闭按钮退出（无遮罩，不响应外部点击）；
 * 退出窗口内 children 保留到 transitionend（或 120ms 兜底）；焦点：打开 → 关闭按钮，关闭 → 入口按钮。
 */
export function PreviewImmersive(props: PreviewImmersiveProps): JSX.Element | null {
  const { open, motion, onClose, children, returnFocusRef, escSuspended = false } = props;
  const presence = usePresence(open, motion ? IMMERSIVE_EXIT_MS : 0);
  const rootRef = useRef<HTMLDivElement>(null);
  const wasOpenRef = useRef(false);

  // modal 栈：锁滚动 + #app inert（沉浸层在 #overlay-root，不受 inert 影响）
  useEffect(() => {
    if (!open) return;
    const unlock = pushModal();
    return () => unlock();
  }, [open]);

  // 面板展开（escSuspended）时不注册 Esc 栈：Floating 面板先消费；面板收起后 enabled 翻真重新入栈（栈顶）
  useDismiss({ enabled: open && !escSuspended, onDismiss: onClose, closeOnOutside: false });

  useEffect(() => {
    if (open) {
      wasOpenRef.current = true;
      const raf = window.requestAnimationFrame(() => {
        rootRef.current
          ?.querySelector<HTMLElement>('[data-testid="pv-immersive-close"]')
          ?.focus({ preventScroll: true });
      });
      return () => window.cancelAnimationFrame(raf);
    }
    if (wasOpenRef.current) {
      wasOpenRef.current = false;
      returnFocusRef.current?.focus({ preventScroll: true });
    }
    return undefined;
  }, [open]);

  if (!presence.mounted) return null;

  return (
    <Portal>
      <div
        ref={rootRef}
        class="pv-immersive"
        role="dialog"
        aria-modal="true"
        aria-label="沉浸查看：Bilibili Preview"
        data-view="immersive"
        data-testid="pv-immersive"
        data-state={presence.state}
        data-motion={motion ? 'on' : 'off'}
        onTransitionEnd={presence.onExitTransitionEnd}
      >
        <button
          type="button"
          class="pv-immersive__close"
          aria-label="退出沉浸查看"
          data-testid="pv-immersive-close"
          onClick={onClose}
        >
          <Icon name="close" size={20} />
        </button>
        <div class="pv-immersive__frame">
          <div class="pv-immersive__inner">{children}</div>
        </div>
      </div>
    </Portal>
  );
}
