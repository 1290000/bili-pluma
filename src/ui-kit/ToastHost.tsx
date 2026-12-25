import type { JSX } from 'preact';
import { useEffect } from 'preact/hooks';
import type { ToastItem, ToastKind } from './lib/toast';
import { closeToast, useToasts } from './lib/toast';
import type { IconName } from './Icon';
import { Icon } from './Icon';
import { Portal } from './Popover';

const KIND_ICON: Record<ToastKind, IconName> = {
  info: 'info',
  success: 'check',
  warning: 'alert',
  error: 'alert',
};

function ToastRow({ item }: { item: ToastItem }): JSX.Element {
  const { id, message, kind, actionLabel, onAction, durationMs, leaving } = item;

  // 自动消失：durationMs=0 表示不自动消失；离开状态由 closeToast 的 leaving 驱动退出动画
  useEffect(() => {
    if (durationMs <= 0) return;
    const timer = window.setTimeout(() => closeToast(id), durationMs);
    return () => window.clearTimeout(timer);
  }, [id, durationMs]);

  const handleAction = (): void => {
    if (onAction) onAction();
    closeToast(id);
  };

  return (
    <div
      class="mx-toast"
      role={kind === 'error' ? 'alert' : 'status'}
      aria-live={kind === 'error' ? 'assertive' : 'polite'}
      data-kind={kind}
      data-leaving={leaving ? 'true' : undefined}
      data-testid="toast"
    >
      <Icon name={KIND_ICON[kind]} size={20} class="mx-toast__icon" />
      <span class="mx-toast__msg">{message}</span>
      {actionLabel ? (
        <button
          type="button"
          class="mx-toast__action"
          data-testid="toast-action"
          onClick={handleAction}
        >
          {actionLabel}
        </button>
      ) : null}
      <button
        type="button"
        class="mx-toast__close"
        aria-label="关闭通知"
        data-testid="toast-dismiss"
        onClick={() => closeToast(id)}
      >
        <Icon name="close" size={16} />
      </button>
    </div>
  );
}

/** 全局 Toast/Snackbar 宿主：Portal 到 #overlay-root，新 toast 在底部（column-reverse）。 */
export function ToastHost(): JSX.Element | null {
  const items = useToasts();
  return (
    <Portal>
      <div class="mx-toast-region" role="region" aria-label="通知" data-testid="toast-region">
        {items.map((item) => (
          <ToastRow key={item.id} item={item} />
        ))}
      </div>
    </Portal>
  );
}
