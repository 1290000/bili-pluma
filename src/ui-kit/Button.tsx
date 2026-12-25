import type { ComponentChildren, JSX } from 'preact';
import type { IconName } from './Icon';
import { Icon } from './Icon';

export type ButtonVariant = 'filled' | 'tonal' | 'outlined' | 'text' | 'danger';

export interface ButtonProps {
  variant?: ButtonVariant | undefined;
  size?: 'sm' | 'md' | 'lg' | undefined;
  pill?: boolean | undefined;
  icon?: IconName | undefined;
  trailingIcon?: IconName | undefined;
  loading?: boolean | undefined;
  disabled?: boolean | undefined;
  fullWidth?: boolean | undefined;
  type?: 'button' | 'submit' | 'reset' | undefined;
  /** 打开时作为焦点陷阱的首选目标（data-autofocus，Dialog/Modal 主按钮用） */
  autoFocus?: boolean | undefined;
  ariaHasPopup?: 'menu' | 'listbox' | 'dialog' | undefined;
  ariaExpanded?: boolean | undefined;
  ariaControls?: string | undefined;
  /** 无可见文字（icon-only）时的可访问名；有文字时不传（可访问名 = 文本） */
  ariaLabel?: string | undefined;
  /** 切换按钮（如收藏 / 稍后再看）的按下态 → 输出 aria-pressed */
  ariaPressed?: boolean | undefined;
  testId?: string | undefined;
  class?: string | undefined;
  onClick?: ((e: JSX.TargetedMouseEvent<HTMLButtonElement>) => void) | undefined;
  children?: ComponentChildren;
}

export function Button(props: ButtonProps): JSX.Element {
  const {
    variant = 'filled',
    size = 'md',
    pill = false,
    icon,
    trailingIcon,
    loading = false,
    disabled = false,
    fullWidth = false,
    type = 'button',
    autoFocus = false,
    ariaHasPopup,
    ariaExpanded,
    ariaControls,
    ariaLabel,
    ariaPressed,
    testId,
    class: className,
    onClick,
    children,
  } = props;

  const hasLabel = children !== undefined && children !== null;
  const classes = ['mx-btn', `mx-btn--${variant}`, `mx-btn--${size}`];
  if (pill) classes.push('mx-btn--pill');
  if (loading) classes.push('mx-btn--loading');
  if (fullWidth) classes.push('mx-btn--full');
  if (!loading && !hasLabel) {
    classes.push('mx-btn--icon-only');
  }
  if (className) classes.push(className);

  const iconSize = size === 'sm' ? 18 : 20;

  return (
    <button
      type={type}
      class={classes.join(' ')}
      disabled={disabled}
      aria-label={ariaLabel}
      aria-busy={loading ? 'true' : undefined}
      aria-haspopup={ariaHasPopup}
      aria-expanded={ariaExpanded === undefined ? undefined : ariaExpanded ? 'true' : 'false'}
      aria-controls={ariaControls}
      aria-pressed={ariaPressed === undefined ? undefined : ariaPressed ? 'true' : 'false'}
      data-autofocus={autoFocus ? 'true' : undefined}
      data-testid={testId}
      onClick={onClick}
    >
      {loading ? (
        <span class="mx-btn__spinner" aria-hidden="true" />
      ) : icon ? (
        <Icon name={icon} size={iconSize} class="mx-btn__icon" />
      ) : null}
      {hasLabel ? <span class="mx-btn__label">{children}</span> : null}
      {!loading && trailingIcon ? (
        <Icon name={trailingIcon} size={iconSize} class="mx-btn__icon" />
      ) : null}
    </button>
  );
}

export interface IconButtonProps {
  icon: IconName;
  label: string;
  size?: 'sm' | 'md' | undefined;
  variant?: 'plain' | 'tonal' | 'filled' | undefined;
  active?: boolean | undefined;
  disabled?: boolean | undefined;
  /** 打开时作为焦点陷阱 / 子面板的首选目标（data-autofocus） */
  autoFocus?: boolean | undefined;
  ariaExpanded?: boolean | undefined;
  ariaControls?: string | undefined;
  ariaHasPopup?: 'menu' | 'dialog' | undefined;
  testId?: string | undefined;
  class?: string | undefined;
  onClick?: ((e: JSX.TargetedMouseEvent<HTMLButtonElement>) => void) | undefined;
}

export function IconButton(props: IconButtonProps): JSX.Element {
  const {
    icon,
    label,
    size = 'md',
    variant = 'plain',
    active,
    disabled = false,
    autoFocus = false,
    ariaExpanded,
    ariaControls,
    ariaHasPopup,
    testId,
    class: className,
    onClick,
  } = props;
  const classes = ['mx-iconbtn', `mx-iconbtn--${variant}`, `mx-iconbtn--${size}`];
  if (className) classes.push(className);

  return (
    <button
      type="button"
      class={classes.join(' ')}
      aria-label={label}
      aria-pressed={active === undefined ? undefined : active}
      aria-expanded={ariaExpanded === undefined ? undefined : ariaExpanded ? 'true' : 'false'}
      aria-controls={ariaControls}
      aria-haspopup={ariaHasPopup}
      disabled={disabled}
      data-autofocus={autoFocus ? 'true' : undefined}
      data-testid={testId}
      onClick={onClick}
    >
      <Icon name={icon} size={size === 'sm' ? 18 : 20} />
    </button>
  );
}

export interface FabProps {
  icon: IconName;
  label: string;
  testId?: string | undefined;
  class?: string | undefined;
  onClick?: ((e: JSX.TargetedMouseEvent<HTMLButtonElement>) => void) | undefined;
}

export function Fab({ icon, label, testId, class: className, onClick }: FabProps): JSX.Element {
  return (
    <button
      type="button"
      class={className ? `mx-fab ${className}` : 'mx-fab'}
      aria-label={label}
      data-testid={testId}
      onClick={onClick}
    >
      <Icon name={icon} size={24} />
    </button>
  );
}
