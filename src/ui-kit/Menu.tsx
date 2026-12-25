import type { JSX } from 'preact';
import { Fragment } from 'preact';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { computeAnchoredPosition } from './lib/geometry';
import { useDismiss, usePresence } from './lib/modal';
import type { ButtonVariant } from './Button';
import { Button } from './Button';
import type { IconName } from './Icon';
import { Icon } from './Icon';
import { Popover } from './Popover';
import { activeElementOf, useKitRoot } from './root';

export interface MenuItemDef {
  id: string;
  label: string;
  icon?: IconName | undefined;
  /** 第二行说明文字（有 description 时输出两行结构 + data-has-desc） */
  description?: string | undefined;
  danger?: boolean | undefined;
  shortcut?: string | undefined;
  disabled?: boolean | undefined;
  dividerBefore?: boolean | undefined;
  /** 当前项（如「更多」菜单里的当前导航）→ aria-current="page" */
  current?: boolean | undefined;
}

export interface MenuListProps {
  items: readonly MenuItemDef[];
  onSelect: (id: string) => void;
  onClose: () => void;
  testIdPrefix?: string | undefined;
  autoFocus?: boolean | undefined;
  /** 菜单根节点的可访问名（role=menu 时输出 aria-label） */
  ariaLabel?: string | undefined;
  /** 外层（如 ContextMenu 容器）已声明 role="menu" 时传 false，避免嵌套 menu 角色 */
  withRole?: boolean | undefined;
}

/** 菜单列表：role=menu + menuitem；↑↓ 循环 / Home / End / Tab 关闭；Escape 由 Popover 栈处理。 */
export function MenuList(props: MenuListProps): JSX.Element {
  const {
    items,
    onSelect,
    onClose,
    testIdPrefix,
    autoFocus = false,
    ariaLabel,
    withRole = true,
  } = props;
  const rootRef = useRef<HTMLDivElement>(null);
  const { root: kitRoot } = useKitRoot();

  const getEnabledItems = (): HTMLButtonElement[] => {
    const root = rootRef.current;
    if (!root) return [];
    return Array.from(
      root.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not([disabled])'),
    );
  };

  useEffect(() => {
    if (!autoFocus) return;
    const raf = window.requestAnimationFrame(() => {
      const enabled = getEnabledItems();
      enabled[0]?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [autoFocus]);

  const focusAt = (index: number): void => {
    const enabled = getEnabledItems();
    if (enabled.length === 0) return;
    const next = ((index % enabled.length) + enabled.length) % enabled.length;
    enabled[next]?.focus({ preventScroll: true });
  };

  const onKeyDown = (event: JSX.TargetedKeyboardEvent<HTMLDivElement>): void => {
    const enabled = getEnabledItems();
    const currentIndex = enabled.findIndex((el) => el === activeElementOf(kitRoot));
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        focusAt(currentIndex + 1);
        break;
      case 'ArrowUp':
        event.preventDefault();
        focusAt(currentIndex < 0 ? enabled.length - 1 : currentIndex - 1);
        break;
      case 'Home':
        event.preventDefault();
        focusAt(0);
        break;
      case 'End':
        event.preventDefault();
        focusAt(enabled.length - 1);
        break;
      case 'Escape':
        event.preventDefault();
        onClose();
        break;
      case 'Tab':
        onClose();
        break;
      default:
        break;
    }
  };

  return (
    <div
      ref={rootRef}
      class="mx-menu"
      role={withRole ? 'menu' : undefined}
      aria-label={withRole ? ariaLabel : undefined}
      onKeyDown={onKeyDown}
    >
      {items.map((item) => (
        <Fragment key={item.id}>
          {item.dividerBefore ? <hr role="separator" class="mx-menu__divider" /> : null}
          <button
            type="button"
            role="menuitem"
            class="mx-menu__item"
            disabled={item.disabled === true}
            aria-disabled={item.disabled ? 'true' : undefined}
            aria-current={item.current ? 'page' : undefined}
            data-danger={item.danger ? 'true' : undefined}
            data-has-desc={item.description ? 'true' : undefined}
            data-testid={testIdPrefix ? `${testIdPrefix}-item-${item.id}` : undefined}
            onClick={() => {
              if (!item.disabled) onSelect(item.id);
            }}
          >
            {item.icon ? <Icon name={item.icon} size={18} class="mx-menu__icon" /> : null}
            {item.description ? (
              <span class="mx-menu__text">
                <span class="mx-menu__label">{item.label}</span>
                <span class="mx-menu__desc">{item.description}</span>
              </span>
            ) : (
              <span class="mx-menu__label">{item.label}</span>
            )}
            {item.shortcut ? <span class="mx-menu__shortcut">{item.shortcut}</span> : null}
          </button>
        </Fragment>
      ))}
    </div>
  );
}

export interface DropdownMenuProps {
  label: string;
  items: readonly MenuItemDef[];
  onSelect: (id: string) => void;
  variant?: ButtonVariant | undefined;
  size?: 'sm' | 'md' | undefined;
  icon?: IconName | undefined;
  triggerTestId?: string | undefined;
  menuTestId?: string | undefined;
  placement?: 'bottom-start' | 'bottom-end' | undefined;
}

/** 下拉菜单：Button 触发器（aria-haspopup=menu / aria-expanded）+ Popover + MenuList。 */
export function DropdownMenu(props: DropdownMenuProps): JSX.Element {
  const {
    label,
    items,
    onSelect,
    variant = 'tonal',
    size = 'sm',
    icon,
    triggerTestId,
    menuTestId,
    placement = 'bottom-start',
  } = props;
  const [open, setOpen] = useState(false);
  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);
  const anchorHostRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    setAnchorEl(anchorHostRef.current);
  }, []);

  const close = (): void => setOpen(false);
  // `dropdown-menu` → 列表项前缀 `dropdown` → `dropdown-item-<id>`（testid 契约）
  const itemPrefix =
    menuTestId && menuTestId.endsWith('-menu') ? menuTestId.slice(0, -'-menu'.length) : menuTestId;

  return (
    <>
      <span ref={anchorHostRef} class="mx-anchor">
        <Button
          variant={variant}
          size={size}
          icon={icon}
          trailingIcon="chevron-down"
          testId={triggerTestId}
          ariaHasPopup="menu"
          ariaExpanded={open}
          onClick={() => setOpen((prev) => !prev)}
        >
          {label}
        </Button>
      </span>
      <Popover
        open={open}
        anchor={anchorEl}
        onClose={close}
        placement={placement}
        gap={4}
        role="presentation"
        testId={menuTestId}
        initialFocus
      >
        <MenuList
          items={items}
          testIdPrefix={itemPrefix}
          autoFocus
          onSelect={(id) => {
            close();
            onSelect(id);
          }}
          onClose={close}
        />
      </Popover>
    </>
  );
}

export interface ContextMenuProps {
  point: { x: number; y: number } | null;
  items: readonly MenuItemDef[];
  onSelect: (id: string) => void;
  onClose: () => void;
  testId?: string | undefined;
}

interface ContextPosition {
  x: number;
  y: number;
  maxHeight: number;
}

/** 右键菜单：光标处定位（贴边翻转 + clamp），outside/ESC 关闭，进出 120ms。 */
export function ContextMenu(props: ContextMenuProps): JSX.Element | null {
  const { point, items, onSelect, onClose, testId } = props;
  const open = point !== null;
  const presence = usePresence(open, 120);
  const panelRef = useRef<HTMLDivElement>(null);
  const lastPointRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  if (point) lastPointRef.current = point;
  const [pos, setPos] = useState<ContextPosition | null>(null);

  useLayoutEffect(() => {
    if (!open || !presence.mounted) return;
    const panel = panelRef.current;
    if (!panel) return;
    const p = lastPointRef.current;
    const result = computeAnchoredPosition(
      { x: p.x, y: p.y, width: 0, height: 0 },
      { width: panel.offsetWidth, height: panel.offsetHeight },
      {
        cursor: { x: p.x, y: p.y },
        padding: 8,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
      },
    );
    setPos((prev) => {
      if (
        prev &&
        prev.x === result.x &&
        prev.y === result.y &&
        prev.maxHeight === result.maxHeight
      ) {
        return prev;
      }
      return { x: result.x, y: result.y, maxHeight: result.maxHeight };
    });
  }, [open, presence.mounted, point]);

  useDismiss({ enabled: open, onDismiss: onClose, ignoreRefs: [panelRef] });

  if (!presence.mounted) return null;

  const style: JSX.CSSProperties = pos
    ? { top: pos.y, left: pos.x, maxHeight: pos.maxHeight }
    : { top: -9999, left: -9999, visibility: 'hidden' };

  return (
    <div
      ref={panelRef}
      class="mx-menu mx-menu--context"
      role="presentation"
      data-state={presence.state}
      data-testid={testId ?? 'context-menu'}
      style={style}
      onContextMenu={(event) => event.preventDefault()}
      onTransitionEnd={presence.onExitTransitionEnd}
    >
      <MenuList
        items={items}
        testIdPrefix="context"
        withRole={false}
        autoFocus
        onSelect={(id) => {
          onClose();
          onSelect(id);
        }}
        onClose={onClose}
      />
    </div>
  );
}

export interface SelectOptionDef {
  value: string;
  label: string;
  icon?: IconName | undefined;
  disabled?: boolean | undefined;
}

export interface SelectProps {
  value: string;
  options: readonly SelectOptionDef[];
  onChange: (value: string) => void;
  label?: string | undefined;
  ariaLabel?: string | undefined;
  disabled?: boolean | undefined;
  /** 校验错误：trigger aria-invalid / aria-describedby + 根内 `<p class="mx-select__error" role="alert">` */
  error?: string | undefined;
  /** 下拉浮层抬升层级（Dialog 内使用，z 902） */
  elevated?: boolean | undefined;
  id?: string | undefined;
  testId?: string | undefined;
  class?: string | undefined;
}

/** Select：combobox 触发器 + 锚定 Popover(listbox, matchWidth)；↑↓/Home/End 移动、Enter 选中。 */
export function Select(props: SelectProps): JSX.Element {
  const {
    value,
    options,
    onChange,
    label,
    ariaLabel,
    disabled = false,
    error,
    elevated = false,
    id,
    testId,
    class: className,
  } = props;
  const t = testId ?? 'select-trigger';
  // select-trigger / select-popover / select-option-<value>（架构 §8.4 testid 契约）
  const base = t.endsWith('-trigger') ? t.slice(0, -'-trigger'.length) : t;
  const [open, setOpen] = useState(false);
  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const labelId = useId();
  const errorId = useId();

  const selected = options.find((option) => option.value === value);
  const { root: kitRoot } = useKitRoot();

  useEffect(() => {
    setAnchorEl(triggerRef.current);
  }, []);

  const selectValue = (next: string): void => {
    onChange(next);
    setOpen(false);
  };

  const onListKeyDown = (event: KeyboardEvent): void => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    const panel = target.closest<HTMLElement>('.mx-popover');
    if (!panel) return;
    const optionEls = Array.from(
      panel.querySelectorAll<HTMLButtonElement>('[role="option"]:not([disabled])'),
    );
    if (optionEls.length === 0) return;
    const currentIndex = optionEls.findIndex((el) => el === activeElementOf(kitRoot));
    const focusAt = (index: number): void => {
      const next = ((index % optionEls.length) + optionEls.length) % optionEls.length;
      optionEls[next]?.focus({ preventScroll: true });
    };
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        focusAt(currentIndex + 1);
        break;
      case 'ArrowUp':
        event.preventDefault();
        focusAt(currentIndex < 0 ? optionEls.length - 1 : currentIndex - 1);
        break;
      case 'Home':
        event.preventDefault();
        focusAt(0);
        break;
      case 'End':
        event.preventDefault();
        focusAt(optionEls.length - 1);
        break;
      default:
        break;
    }
  };

  const triggerClasses = ['mx-select__trigger'];
  const rootClasses = ['mx-select'];
  if (className) rootClasses.push(className);

  return (
    <div class={rootClasses.join(' ')} data-open={open ? 'true' : 'false'}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        class={triggerClasses.join(' ')}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={ariaLabel}
        aria-labelledby={!ariaLabel && label ? labelId : undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        disabled={disabled}
        data-testid={t}
        onClick={() => setOpen((prev) => !prev)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
            if (!open) {
              event.preventDefault();
              setOpen(true);
            }
          }
        }}
      >
        <span class="mx-select__text">
          {label ? (
            <span class="mx-select__label" id={labelId}>
              {label}
            </span>
          ) : null}
          <span class="mx-select__value">{selected ? selected.label : '请选择'}</span>
        </span>
        <Icon name="chevron-down" size={20} class="mx-select__chevron" />
      </button>
      {error ? (
        <p class="mx-select__error" id={errorId} role="alert" data-testid={`${base}-error`}>
          {error}
        </p>
      ) : null}
      <Popover
        open={open}
        anchor={anchorEl}
        onClose={() => setOpen(false)}
        placement="bottom-start"
        gap={4}
        elevated={elevated}
        matchWidth
        role="listbox"
        ariaLabel={ariaLabel ?? label ?? '选项列表'}
        testId={`${base}-popover`}
        initialFocus
        onKeyDown={onListKeyDown}
      >
        <div class="mx-select__list" id={listId}>
          {options.map((option) => {
            const isSelected = option.value === value;
            return (
              <button
                key={option.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                class="mx-select__option"
                disabled={option.disabled === true}
                tabIndex={-1}
                data-testid={`${base}-option-${option.value}`}
                onClick={() => selectValue(option.value)}
              >
                <span class="mx-select__check" aria-hidden="true">
                  {isSelected ? <Icon name="check" size={18} /> : null}
                </span>
                {option.icon ? <Icon name={option.icon} size={18} /> : null}
                <span class="mx-select__option-label">{option.label}</span>
              </button>
            );
          })}
        </div>
      </Popover>
    </div>
  );
}
