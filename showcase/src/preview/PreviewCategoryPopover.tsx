import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Icon } from '@ui-kit/Icon';
import { Popover } from '@ui-kit/Popover';
import { PREVIEW_CATEGORIES, PREVIEW_QUICK_LINKS } from './mock-data';
import type { PreviewHomeDefault, PreviewSessionState } from './preview-session';

/** 分区浮层面板 id（trigger 的 aria-controls 与本浮层共用；ENTRY_PANEL_IDS.category 引用此常量）。 */
export const CATEGORY_PANEL_ID = 'pv-category-popup';

export interface PreviewCategoryPopoverProps {
  open: boolean;
  anchor: HTMLElement | null;
  /** 容器档位键（`${tier}:${tight}`）：变化 → 重锚定（跨档 resize 不关闭浮层） */
  layoutKey: string;
  /** Preview 级回退（manual / performance）→ 追加 mx-force-solid（实底无 blur） */
  solid: boolean;
  /** 沉浸模式 → zIndex 抬升到 902（不被 .pv-immersive 盖住） */
  elevated: boolean;
  /** 会话态（只读 activeChannel / homeDefault 驱动选中态） */
  session: PreviewSessionState;
  /** 唯一控制「快捷入口」整组是否渲染 */
  showQuickLinks: boolean;
  onClose(): void;
  /** 分区项 → BilibiliPreview.handleChannel（保留搜索词、seed 归 0、320ms loading） */
  onChannel(id: string): void;
  /** 默认组（热门 / 全部）→ BilibiliPreview.handleSelectHome（清搜索、seed 归 0） */
  onSelectHome(kind: PreviewHomeDefault): void;
  /** 快捷入口 → 上层 Toast「模拟：打开「label」（本地演示，不跳转）」 */
  onQuickLink(label: string): void;
}

const HOT_ID = 'preview-channel-hot';
const ALL_ID = 'preview-channel-all';

/**
 * R6 分区浮层（锚定「分区」触发按钮的玻璃 Popover）：
 * 三组（DOM / 视觉 / 键盘顺序一致）：默认（热门 / 全部）→ 分区（20 项网格）→ 快捷入口（6 项；仅 showQuickLinks 控制整组）。
 * - 选中态真值表：热门 = activeChannel==='all' && homeDefault==='hot'；全部 = all + 'all'；
 *   分区 = activeChannel===id（20 项互斥）；恒有且仅有 1 个 aria-pressed=true + data-active=true。
 * - 键盘：roving tabindex（唯一 tabIndex=0，随方向键移动）；←→↑↓ 线性循环、Home 首项、End 末项；
 *   Enter / Space 走 button 原生 click；Tab / Shift+Tab → preventDefault 并关闭（焦点回 trigger）；
 *   Esc / 外点由 Popover 的 useDismiss 处理并归还焦点。
 * - 点击任一项：先回调（onSelectHome / onChannel / onQuickLink）再 onClose()。
 * - gap 10（R6 主理人裁决）：trigger 高 32 垂直居中于 52 高 nav → trigger.bottom + 10 = nav.bottom（浮层贴 nav 底缘，与 nav 矩形零重叠）。
 * - 玻璃 / 回退由 mx-glass-surface（+ mx-force-solid）提供，本组件不写模糊滤镜、无 hex/rgba。
 */
export function PreviewCategoryPopover(props: PreviewCategoryPopoverProps): JSX.Element {
  const {
    open,
    anchor,
    layoutKey,
    solid,
    elevated,
    session,
    showQuickLinks,
    onClose,
    onChannel,
    onSelectHome,
    onQuickLink,
  } = props;
  const catRef = useRef<HTMLDivElement>(null);

  const hotSelected = session.activeChannel === 'all' && session.homeDefault === 'hot';
  const allSelected = session.activeChannel === 'all' && session.homeDefault === 'all';
  const pressedId = hotSelected
    ? HOT_ID
    : allSelected
      ? ALL_ID
      : `preview-channel-${session.activeChannel}`;

  const [rovingId, setRovingId] = useState<string>(pressedId);

  // 每次打开（或选中项变化）→ roving 复位到当前选中项
  useEffect(() => {
    if (open) setRovingId(pressedId);
  }, [open, pressedId]);

  const handleKeyDown = (event: KeyboardEvent): void => {
    const cat = catRef.current;
    if (!cat) return;
    const items = Array.from(cat.querySelectorAll<HTMLButtonElement>('.pv-cat__item'));
    const len = items.length;
    if (len === 0) return;
    if (event.key === 'Tab') {
      // Tab / Shift+Tab 直接关闭（不困住焦点；Popover 关闭 effect 把焦点还给 anchor = trigger）
      event.preventDefault();
      onClose();
      return;
    }
    const current = items.findIndex((el) => el === document.activeElement);
    let nextIndex: number;
    switch (event.key) {
      case 'Home':
        nextIndex = 0;
        break;
      case 'End':
        nextIndex = len - 1;
        break;
      case 'ArrowRight':
      case 'ArrowDown':
        nextIndex = current < 0 ? 0 : (current + 1) % len;
        break;
      case 'ArrowLeft':
      case 'ArrowUp':
        nextIndex = current <= 0 ? len - 1 : current - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    const target = items[nextIndex];
    if (!target) return;
    const id = target.getAttribute('data-testid');
    if (id !== null) setRovingId(id);
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: 'nearest' });
  };

  const tabIndexFor = (testId: string): number => (rovingId === testId ? 0 : -1);

  const pickHome = (kind: PreviewHomeDefault): void => {
    onSelectHome(kind);
    onClose();
  };

  const pickChannel = (id: string): void => {
    onChannel(id);
    onClose();
  };

  const pickQuickLink = (label: string): void => {
    onQuickLink(label);
    onClose();
  };

  return (
    <Popover
      id={CATEGORY_PANEL_ID}
      open={open}
      anchor={anchor}
      onClose={onClose}
      placement="bottom-start"
      gap={10}
      padding={12}
      maxHeight={420}
      elevated={elevated}
      repositionKey={layoutKey}
      role="dialog"
      ariaLabel="分区与快捷入口"
      testId="preview-category-popup"
      initialFocus
      initialFocusSelector='[data-active="true"]'
      onKeyDown={handleKeyDown}
      class={solid ? 'mx-glass-surface pv-cat-pop mx-force-solid' : 'mx-glass-surface pv-cat-pop'}
    >
      <div class="pv-cat" ref={catRef}>
        <div
          class="pv-cat__group"
          role="group"
          aria-labelledby="pv-cat-title-default"
          data-testid="preview-category-group-default"
        >
          <h3 class="pv-cat__title" id="pv-cat-title-default">
            默认
          </h3>
          <div class="pv-cat__defaults">
            <button
              type="button"
              class="pv-cat__item pv-cat__item--pill"
              data-testid={HOT_ID}
              aria-pressed={hotSelected}
              data-active={hotSelected ? 'true' : undefined}
              tabIndex={tabIndexFor(HOT_ID)}
              onClick={() => pickHome('hot')}
            >
              热门
            </button>
            <button
              type="button"
              class="pv-cat__item pv-cat__item--pill"
              data-testid={ALL_ID}
              aria-pressed={allSelected}
              data-active={allSelected ? 'true' : undefined}
              tabIndex={tabIndexFor(ALL_ID)}
              onClick={() => pickHome('all')}
            >
              全部
            </button>
          </div>
        </div>

        <div
          class="pv-cat__group"
          role="group"
          aria-labelledby="pv-cat-title-channels"
          data-testid="preview-category-group-channels"
        >
          <h3 class="pv-cat__title" id="pv-cat-title-channels">
            分区
          </h3>
          <div class="pv-cat__grid">
            {PREVIEW_CATEGORIES.map((channel) => {
              const testId = `preview-channel-${channel.id}`;
              const selected = session.activeChannel === channel.id;
              return (
                <button
                  key={channel.id}
                  type="button"
                  class="pv-cat__item"
                  data-testid={testId}
                  aria-pressed={selected}
                  data-active={selected ? 'true' : undefined}
                  tabIndex={tabIndexFor(testId)}
                  onClick={() => pickChannel(channel.id)}
                >
                  {channel.name}
                </button>
              );
            })}
          </div>
        </div>

        {showQuickLinks ? (
          <div
            class="pv-cat__group"
            role="group"
            aria-labelledby="pv-cat-title-quicklinks"
            data-testid="preview-category-group-quicklinks"
          >
            <h3 class="pv-cat__title" id="pv-cat-title-quicklinks">
              快捷入口
            </h3>
            <div class="pv-cat__quick">
              {PREVIEW_QUICK_LINKS.map((link) => {
                const testId = `preview-quick-link-${link.id}`;
                return (
                  <button
                    key={link.id}
                    type="button"
                    class="pv-cat__item pv-cat__item--quick"
                    data-testid={testId}
                    tabIndex={tabIndexFor(testId)}
                    onClick={() => pickQuickLink(link.label)}
                  >
                    <Icon name={link.icon} size={14} />
                    <span>{link.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
      </div>
    </Popover>
  );
}
