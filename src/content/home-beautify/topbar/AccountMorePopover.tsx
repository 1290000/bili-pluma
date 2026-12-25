/**
 * 「账号更多」浮层（窄档把 4 个入口收进来）：大会员 / 动态 / 收藏 / 历史。
 */
import type { JSX } from 'preact';
import { FALLBACK_TOPBAR_DATA, safeHref, type TopbarData } from '../topbar-data';

const ACCOUNT_MORE_ITEMS: readonly {
  key: 'vip' | 'dynamic' | 'fav' | 'history';
  label: string;
}[] = [
  { key: 'vip', label: '大会员' },
  { key: 'dynamic', label: '动态' },
  { key: 'fav', label: '收藏' },
  { key: 'history', label: '历史' },
];

export interface AccountMorePopoverProps {
  data: TopbarData;
  hidden: boolean;
  left?: number | null | undefined;
}

export function AccountMorePopover(props: AccountMorePopoverProps): JSX.Element {
  const { data, hidden } = props;
  return (
    <div
      class="pt-popover"
      id="pt-account-panel"
      data-popover="accountMore"
      hidden={hidden}
      role="dialog"
      aria-modal="false"
      aria-label="账号更多"
      style={typeof props.left === 'number' ? { left: `${props.left}px` } : undefined}
    >
      <div class="pt-list">
        {ACCOUNT_MORE_ITEMS.map((item) => (
          <a
            key={item.key}
            class="pt-list__item"
            href={safeHref(data.entries[item.key], FALLBACK_TOPBAR_DATA.entries[item.key])}
          >
            {item.label}
          </a>
        ))}
      </div>
    </div>
  );
}
