import type { JSX } from 'preact';
import { useId, useRef } from 'preact/hooks';
import { clamp } from './lib/geometry';

export interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean | undefined;
  label?: string | undefined;
  ariaLabel?: string | undefined;
  testId?: string | undefined;
  id?: string | undefined;
}

/** Switch：49×28 轨道，20px 拇指位移 21px（r full，aria-checked 同步）。 */
export function Switch(props: SwitchProps): JSX.Element {
  const { checked, onChange, disabled = false, label, ariaLabel, testId, id } = props;
  const autoId = useId();
  const btnId = id ?? autoId;

  const button = (
    <button
      type="button"
      id={btnId}
      class="mx-switch"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel ?? (label ? undefined : '开关')}
      disabled={disabled}
      data-testid={testId}
      onClick={() => onChange(!checked)}
    >
      <span class="mx-switch__thumb" aria-hidden="true" />
    </button>
  );

  if (!label) return button;
  return (
    <div class="mx-choice">
      {button}
      <label class="mx-choice__label" for={btnId}>
        {label}
      </label>
    </div>
  );
}

export interface CheckboxProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: string | undefined;
  disabled?: boolean | undefined;
  testId?: string | undefined;
  id?: string | undefined;
}

/** Checkbox：26×26 r8；选中 primary 底 + 白色对勾（stroke-dashoffset 描出）。 */
export function Checkbox(props: CheckboxProps): JSX.Element {
  const { checked, onChange, label, disabled = false, testId, id } = props;
  const autoId = useId();
  const btnId = id ?? autoId;

  const button = (
    <button
      type="button"
      id={btnId}
      class="mx-checkbox"
      role="checkbox"
      aria-checked={checked}
      aria-label={label ? undefined : '复选框'}
      disabled={disabled}
      data-testid={testId}
      onClick={() => onChange(!checked)}
    >
      <svg class="mx-checkbox__mark" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
        <path
          class="mx-checkbox__path"
          d="m5 12.5 4.5 4.5L19 7"
          fill="none"
          stroke="currentColor"
          stroke-width="2.4"
          stroke-linecap="round"
          stroke-linejoin="round"
          pathLength={1}
        />
      </svg>
    </button>
  );

  if (!label) return button;
  return (
    <div class="mx-choice">
      {button}
      <label class="mx-choice__label" for={btnId}>
        {label}
      </label>
    </div>
  );
}

export interface RadioProps {
  name: string;
  value: string;
  checked: boolean;
  onChange: (value: string) => void;
  label?: string | undefined;
  disabled?: boolean | undefined;
  testId?: string | undefined;
  id?: string | undefined;
}

/** Radio：26×26；选中 border 8px primary + 白心（形成 primary 环 + 白心）。 */
export function Radio(props: RadioProps): JSX.Element {
  const { value, checked, onChange, label, disabled = false, testId, id } = props;
  const autoId = useId();
  const btnId = id ?? autoId;

  const button = (
    <button
      type="button"
      id={btnId}
      class="mx-radio"
      role="radio"
      aria-checked={checked}
      aria-label={label ? undefined : '单选'}
      disabled={disabled}
      data-testid={testId}
      onClick={() => onChange(value)}
    />
  );

  if (!label) return button;
  return (
    <div class="mx-choice">
      {button}
      <label class="mx-choice__label" for={btnId}>
        {label}
      </label>
    </div>
  );
}

export interface SliderProps {
  value: number;
  min?: number | undefined;
  max?: number | undefined;
  step?: number | undefined;
  onChange: (value: number) => void;
  disabled?: boolean | undefined;
  label?: string | undefined;
  ariaLabel?: string | undefined;
  showValue?: boolean | undefined;
  formatValue?: ((v: number) => string) | undefined;
  testId?: string | undefined;
  id?: string | undefined;
  class?: string | undefined;
}

/** Slider：role=slider + tabIndex；pointer capture 连续拖动；←→/↑↓/Home/End/PageUp/Down。 */
export function Slider(props: SliderProps): JSX.Element {
  const {
    value,
    min = 0,
    max = 100,
    step = 1,
    onChange,
    disabled = false,
    label,
    ariaLabel,
    showValue = false,
    formatValue,
    testId,
    id,
    class: className,
  } = props;
  const rootRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<number | null>(null);

  const range = max - min;
  const ratio = range <= 0 ? 0 : clamp((value - min) / range, 0, 1);
  const stepDigits = step.toString().split('.')[1]?.length ?? 0;

  const quantize = (raw: number): number => {
    const stepped = Math.round((raw - min) / step) * step + min;
    const limited = clamp(stepped, min, max);
    return Number(limited.toFixed(Math.min(6, stepDigits)));
  };

  const applyFromClientX = (clientX: number): void => {
    const root = rootRef.current;
    if (!root) return;
    const rect = root.getBoundingClientRect();
    if (rect.width <= 0) return;
    const nextRatio = clamp((clientX - rect.left) / rect.width, 0, 1);
    onChange(quantize(min + nextRatio * range));
  };

  const onPointerDown = (event: JSX.TargetedPointerEvent<HTMLDivElement>): void => {
    if (disabled) return;
    event.preventDefault();
    dragRef.current = event.pointerId;
    event.currentTarget.setPointerCapture(event.pointerId);
    event.currentTarget.focus({ preventScroll: true });
    applyFromClientX(event.clientX);
  };

  const onPointerMove = (event: JSX.TargetedPointerEvent<HTMLDivElement>): void => {
    if (disabled || dragRef.current !== event.pointerId) return;
    applyFromClientX(event.clientX);
  };

  const releasePointer = (event: JSX.TargetedPointerEvent<HTMLDivElement>): void => {
    if (dragRef.current !== event.pointerId) return;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const onKeyDown = (event: JSX.TargetedKeyboardEvent<HTMLDivElement>): void => {
    if (disabled) return;
    let next: number;
    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowDown':
        next = value - step;
        break;
      case 'ArrowRight':
      case 'ArrowUp':
        next = value + step;
        break;
      case 'PageDown':
        next = value - step * 10;
        break;
      case 'PageUp':
        next = value + step * 10;
        break;
      case 'Home':
        next = min;
        break;
      case 'End':
        next = max;
        break;
      default:
        return;
    }
    event.preventDefault();
    const quantized = quantize(next);
    if (quantized !== value) onChange(quantized);
  };

  const text = formatValue ? formatValue(value) : String(value);
  const classes = ['mx-slider'];
  if (className) classes.push(className);

  return (
    <div class="mx-slider-field">
      {label || showValue ? (
        <div class="mx-slider-field__head">
          {label ? <span class="mx-slider-field__label">{label}</span> : <span />}
          {showValue ? (
            <span class="mx-slider__value" data-testid={testId ? `${testId}-value` : undefined}>
              {text}
            </span>
          ) : null}
        </div>
      ) : null}
      <div
        ref={rootRef}
        id={id}
        class={classes.join(' ')}
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={text}
        aria-label={ariaLabel ?? label ?? '滑块'}
        aria-disabled={disabled ? 'true' : undefined}
        data-disabled={disabled ? 'true' : undefined}
        data-testid={testId}
        style={{ '--mx-slider-ratio': ratio }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={releasePointer}
        onPointerCancel={releasePointer}
        onKeyDown={onKeyDown}
      >
        <span class="mx-slider__rail" aria-hidden="true">
          <span class="mx-slider__fill" />
        </span>
        <span class="mx-slider__thumb" aria-hidden="true" />
      </div>
    </div>
  );
}
