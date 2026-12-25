import type { JSX } from 'preact';
import { useRef } from 'preact/hooks';
import type { IconName } from './Icon';
import { Icon } from './Icon';
import { Popover } from './Popover';
import { activeElementOf, useKitRoot } from './root';

export interface GlassPopupItem {
  id: string;
  icon?: IconName | undefined;
  title: string;
  summary: string;
}

export interface GlassPopupProps {
  open: boolean;
  anchor: HTMLElement | null;
  onClose: () => void;
  /** 面板 id（供触发器 aria-controls 引用） */
  id?: string | undefined;
  ariaLabel: string;
  items: readonly GlassPopupItem[];
  onItemSelect: (id: string) => void;
  footerLabel?: string | undefined;
  footerTestId?: string | undefined;
  onFooterAction?: (() => void) | undefined;
  testId: string;
  itemTestIdPrefix: string;
  /** Preview 级回退（manual / performance）：加 mx-force-solid（Portal 不继承 #pv-root 的 token 重绑） */
  solid?: boolean | undefined;
  /** 抬升层级（沉浸模式内 902） */
  elevated?: boolean | undefined;
  /** 额外重定位键（值变化 → 提交后 layout 阶段同步重算位置；见 Popover.repositionKey） */
  repositionKey?: string | number | undefined;
}

/**
 * 消息 · GlassPopup（柔光玻璃近似）：直接包 Popover（role=menu、bottom-end、padding 12、maxHeight 416）。
 * 键盘：↑↓ / Home / End 在 [role=menuitem] 间循环；Tab 关闭；Enter / Space 原生点击；
 * Esc 由 Popover 的 useDismiss 栈顶处理；外部点击关闭 + 焦点归还由 Popover 负责。
 * 点击 item → onItemSelect(id) 后关闭；点击 footer → onFooterAction?.() 后关闭。
 */
export function GlassPopup(props: GlassPopupProps): JSX.Element | null {
  const {
    open,
    anchor,
    onClose,
    id,
    ariaLabel,
    items,
    onItemSelect,
    footerLabel,
    footerTestId,
    onFooterAction,
    testId,
    itemTestIdPrefix,
    solid = false,
    elevated = false,
    repositionKey,
  } = props;
  const bodyRef = useRef<HTMLDivElement>(null);
  const { root: kitRoot } = useKitRoot();

  const getMenuItems = (): HTMLButtonElement[] => {
    const root = bodyRef.current;
    if (!root) return [];
    return Array.from(
      root.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not([disabled])'),
    );
  };

  const focusAt = (index: number): void => {
    const list = getMenuItems();
    if (list.length === 0) return;
    const next = ((index % list.length) + list.length) % list.length;
    list[next]?.focus({ preventScroll: true });
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    const list = getMenuItems();
    const currentIndex = list.findIndex((el) => el === activeElementOf(kitRoot));
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        focusAt(currentIndex + 1);
        break;
      case 'ArrowUp':
        event.preventDefault();
        focusAt(currentIndex < 0 ? list.length - 1 : currentIndex - 1);
        break;
      case 'Home':
        event.preventDefault();
        focusAt(0);
        break;
      case 'End':
        event.preventDefault();
        focusAt(list.length - 1);
        break;
      case 'Tab':
        onClose();
        break;
      default:
        break;
    }
  };

  const panelClass = solid
    ? 'mx-glass-surface mx-glasspop mx-force-solid'
    : 'mx-glass-surface mx-glasspop';

  return (
    <Popover
      open={open}
      anchor={anchor}
      onClose={onClose}
      id={id}
      elevated={elevated}
      repositionKey={repositionKey}
      placement="bottom-end"
      gap={6}
      padding={12}
      maxHeight={416}
      role="menu"
      ariaLabel={ariaLabel}
      testId={testId}
      initialFocus
      class={panelClass}
      onKeyDown={onKeyDown}
    >
      <div ref={bodyRef} class="mx-glasspop__body">
        <div class="mx-glasspop__list">
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              class="mx-glasspop__item"
              data-testid={`${itemTestIdPrefix}-${item.id}`}
              onClick={() => {
                onItemSelect(item.id);
                onClose();
              }}
            >
              {item.icon ? <Icon name={item.icon} size={24} class="mx-glasspop__icon" /> : null}
              <span class="mx-glasspop__text">
                <span class="mx-glasspop__title">{item.title}</span>
                <span class="mx-glasspop__summary">{item.summary}</span>
              </span>
            </button>
          ))}
        </div>
        {footerLabel ? (
          <>
            <hr class="mx-glasspop__divider" />
            <button
              type="button"
              role="menuitem"
              class="mx-glasspop__item mx-glasspop__item--action"
              data-testid={footerTestId}
              onClick={() => {
                onFooterAction?.();
                onClose();
              }}
            >
              <span class="mx-glasspop__text">
                <span class="mx-glasspop__title">{footerLabel}</span>
              </span>
            </button>
          </>
        ) : null}
      </div>
    </Popover>
  );
}
