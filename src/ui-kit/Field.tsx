import type { JSX } from 'preact';
import { useId, useRef } from 'preact/hooks';
import type { IconName } from './Icon';
import { Icon } from './Icon';

export interface TextFieldProps {
  value: string;
  onChange: (value: string) => void;
  label?: string | undefined;
  placeholder?: string | undefined;
  helper?: string | undefined;
  error?: string | undefined;
  disabled?: boolean | undefined;
  multiline?: boolean | undefined;
  rows?: number | undefined;
  leadingIcon?: IconName | undefined;
  trailingIcon?: IconName | undefined;
  clearable?: boolean | undefined;
  type?: 'text' | 'password' | 'url' | 'email' | undefined;
  id?: string | undefined;
  name?: string | undefined;
  maxLength?: number | undefined;
  /** 落在 <input>/<textarea> 上；清除按钮 = `${testId}-clear` */
  testId?: string | undefined;
  /** 打开时作为焦点陷阱的首选目标（data-autofocus，Dialog/Modal 用） */
  autoFocus?: boolean | undefined;
  class?: string | undefined;
}

/**
 * TextField：48px 底（secondary-container）、浮动标签、聚焦 2px primary 内描边、
 * 错误/helper、清除按钮、多行模式（min-height 96）。
 */
export function TextField(props: TextFieldProps): JSX.Element {
  const {
    value,
    onChange,
    label,
    placeholder,
    helper,
    error,
    disabled = false,
    multiline = false,
    rows = 4,
    leadingIcon,
    trailingIcon,
    clearable = false,
    type = 'text',
    id,
    name,
    maxLength,
    testId,
    autoFocus = false,
    class: className,
  } = props;
  const autoId = useId();
  const inputId = id ?? autoId;
  const helperId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const areaRef = useRef<HTMLTextAreaElement>(null);

  const hasValue = value.length > 0;
  const describedBy = helper || error ? helperId : undefined;

  const focusInput = (): void => {
    if (multiline) areaRef.current?.focus({ preventScroll: true });
    else inputRef.current?.focus({ preventScroll: true });
  };

  const handleClear = (): void => {
    onChange('');
    focusInput();
  };

  const classes = ['mx-field'];
  if (className) classes.push(className);

  return (
    <div
      class={classes.join(' ')}
      data-filled={hasValue ? 'true' : 'false'}
      data-labeled={label ? 'true' : 'false'}
      data-multiline={multiline ? 'true' : 'false'}
      data-invalid={error ? 'true' : undefined}
      data-disabled={disabled ? 'true' : undefined}
    >
      <div class="mx-field__box">
        {leadingIcon ? <Icon name={leadingIcon} size={20} class="mx-field__icon" /> : null}
        <div class="mx-field__control">
          {label ? (
            <label class="mx-field__label" for={inputId}>
              {label}
            </label>
          ) : null}
          {multiline ? (
            <textarea
              ref={areaRef}
              id={inputId}
              name={name}
              class="mx-field__input mx-field__input--multiline"
              value={value}
              rows={rows}
              placeholder={label ? undefined : placeholder}
              disabled={disabled}
              maxLength={maxLength}
              aria-invalid={error ? true : undefined}
              aria-describedby={describedBy}
              aria-label={label ? undefined : placeholder || '多行文本'}
              data-testid={testId}
              data-autofocus={autoFocus ? 'true' : undefined}
              onInput={(event) => onChange(event.currentTarget.value)}
            />
          ) : (
            <input
              ref={inputRef}
              id={inputId}
              name={name}
              type={type}
              class="mx-field__input"
              value={value}
              placeholder={label ? undefined : placeholder}
              disabled={disabled}
              maxLength={maxLength}
              aria-invalid={error ? true : undefined}
              aria-describedby={describedBy}
              aria-label={label ? undefined : placeholder || '文本输入'}
              data-testid={testId}
              data-autofocus={autoFocus ? 'true' : undefined}
              onInput={(event) => onChange(event.currentTarget.value)}
            />
          )}
        </div>
        {clearable && hasValue && !disabled ? (
          <button
            type="button"
            class="mx-field__clear"
            aria-label="清除输入"
            data-testid={testId ? `${testId}-clear` : undefined}
            onClick={handleClear}
          >
            <Icon name="close" size={18} />
          </button>
        ) : null}
        {trailingIcon ? <Icon name={trailingIcon} size={20} class="mx-field__icon" /> : null}
      </div>
      {error || helper ? (
        <p
          class="mx-field__helper"
          id={helperId}
          role={error ? 'alert' : undefined}
          data-error={error ? 'true' : undefined}
        >
          {error ?? helper}
        </p>
      ) : null}
    </div>
  );
}

export interface SearchBarProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string | undefined;
  disabled?: boolean | undefined;
  testId?: string | undefined;
  ariaLabel?: string | undefined;
}

/** SearchBar：45px 胶囊（保留 SearchBar.kt 源码高），focus-within 2px primary 内描边。 */
export function SearchBar(props: SearchBarProps): JSX.Element {
  const {
    value,
    onChange,
    placeholder = '搜索',
    disabled = false,
    testId,
    ariaLabel = '搜索',
  } = props;
  const inputRef = useRef<HTMLInputElement>(null);
  const hasValue = value.length > 0;

  const handleClear = (): void => {
    onChange('');
    inputRef.current?.focus({ preventScroll: true });
  };

  return (
    <div class="mx-searchbar" data-disabled={disabled ? 'true' : undefined}>
      <Icon name="search" size={20} class="mx-searchbar__icon" />
      <input
        ref={inputRef}
        type="search"
        class="mx-searchbar__input"
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        aria-label={ariaLabel}
        data-testid={testId}
        onInput={(event) => onChange(event.currentTarget.value)}
      />
      {hasValue && !disabled ? (
        <button
          type="button"
          class="mx-searchbar__clear"
          aria-label="清除搜索"
          data-testid={testId ? `${testId}-clear` : undefined}
          onClick={handleClear}
        >
          <Icon name="close" size={16} />
        </button>
      ) : null}
    </div>
  );
}
