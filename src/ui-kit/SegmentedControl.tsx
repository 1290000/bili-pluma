import type { JSX } from 'preact';
import { useRef } from 'preact/hooks';
import type { IconName } from './Icon';
import { Icon } from './Icon';

export interface SegmentedItem<T extends string> {
  value: T;
  label: string;
  icon?: IconName | undefined;
  ariaLabel?: string | undefined;
}

export interface SegmentedControlProps<T extends string> {
  items: readonly SegmentedItem<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  size?: 'sm' | 'md' | undefined;
  disabled?: boolean | undefined;
  testId?: string | undefined;
  class?: string | undefined;
}

/**
 * SegmentedControl：radiogroup + 滑动指示器（transform 位移，--mui-dur-base）。
 * testid 约定：容器 = testId；子项 = `${testId}-${value}`。方向键循环、Home/End。
 */
export function SegmentedControl<T extends string>(props: SegmentedControlProps<T>): JSX.Element {
  const {
    items,
    value,
    onChange,
    ariaLabel,
    size = 'md',
    disabled = false,
    testId,
    class: className,
  } = props;
  const rootRef = useRef<HTMLDivElement>(null);
  const foundIndex = items.findIndex((item) => item.value === value);
  const activeIndex = foundIndex < 0 ? 0 : foundIndex;

  const classes = ['mx-seg', `mx-seg--${size}`];
  if (className) classes.push(className);

  const moveTo = (index: number): void => {
    if (disabled) return;
    const item = items[index];
    if (!item) return;
    if (item.value !== value) onChange(item.value);
    const root = rootRef.current;
    if (root) {
      const buttons = root.querySelectorAll<HTMLButtonElement>('[role="radio"]');
      buttons[index]?.focus();
    }
  };

  const onKeyDown = (event: JSX.TargetedKeyboardEvent<HTMLDivElement>): void => {
    if (disabled) return;
    const count = items.length;
    if (count === 0) return;
    let next = activeIndex;
    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowUp':
        next = (activeIndex - 1 + count) % count;
        break;
      case 'ArrowRight':
      case 'ArrowDown':
        next = (activeIndex + 1) % count;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = count - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    moveTo(next);
  };

  return (
    <div
      ref={rootRef}
      class={classes.join(' ')}
      role="radiogroup"
      aria-label={ariaLabel}
      aria-disabled={disabled ? 'true' : undefined}
      data-disabled={disabled ? 'true' : undefined}
      data-testid={testId}
      style={{ '--mx-seg-count': items.length, '--mx-seg-index': activeIndex }}
      onKeyDown={onKeyDown}
    >
      <span class="mx-seg__indicator" aria-hidden="true" />
      {items.map((item) => {
        const checked = item.value === value;
        return (
          <button
            key={item.value}
            type="button"
            role="radio"
            aria-checked={checked}
            aria-label={item.ariaLabel}
            disabled={disabled}
            tabIndex={disabled ? -1 : checked ? 0 : -1}
            class="mx-seg__item"
            data-testid={testId ? `${testId}-${item.value}` : undefined}
            data-active={checked ? 'true' : undefined}
            onClick={() => {
              if (!checked && !disabled) onChange(item.value);
            }}
          >
            {item.icon ? <Icon name={item.icon} size={16} /> : null}
            <span>{item.label}</span>
          </button>
        );
      })}
    </div>
  );
}
