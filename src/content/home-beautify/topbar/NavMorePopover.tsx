/**
 * 「更多」浮层：按 `resolveNavTier(hostWidth)` 列出被收起的导航项（0 项时由 TopbarApp 不打开）。
 */
import type { JSX } from 'preact';
import type { NavMoreItem } from './types';

export interface NavMorePopoverProps {
  hidden: boolean;
  left?: number | null | undefined;
  items: readonly NavMoreItem[];
}

export function NavMorePopover(props: NavMorePopoverProps): JSX.Element {
  return (
    <div
      class="pt-popover"
      id="pt-more-panel"
      data-popover="navMore"
      hidden={props.hidden}
      role="dialog"
      aria-modal="false"
      aria-label="更多"
      style={typeof props.left === 'number' ? { left: `${props.left}px` } : undefined}
    >
      <div class="pt-list">
        {props.items.map((item) => (
          <a key={item.id} class="pt-list__item" href={item.href}>
            {item.label}
          </a>
        ))}
      </div>
    </div>
  );
}
