/**
 * 顶栏导航区：首页 / 分区触发 / 游戏中心 / 会员购 / 漫画 / 赛事 + 「更多」。
 *
 * - 「直播」入口已移除（ADR 0061）：只保留在「分区」弹窗的快捷入口里；
 * - 显隐由 CSS `@container` 控制（[data-nav] 选择器），组件不判断档位；
 * - 3 个导航项有原站 hover 浮层：游戏中心 → `game`、漫画 → `manga`、赛事 → `match`（`data-hover`）；
 *   首页 / 会员购 无浮层（实测：会员购 hover 无 `.v-popover`）。
 */
import type { JSX } from 'preact';
import { Icon } from '@ui-kit/Icon';
import { FALLBACK_TOPBAR_DATA, safeHref, type TopbarData } from '../topbar-data';
import type { HoverKey } from '../hover-model';
import { NAV_ITEMS, type HoverHandlers, type TopbarPopoverId } from './types';

export interface NavLinksProps extends HoverHandlers {
  data: TopbarData;
  openPopover: TopbarPopoverId | null;
  onTogglePopover(id: TopbarPopoverId, trigger: HTMLElement): void;
}

/** 导航项 id → 原站 hover 浮层 key（无浮层的返回 null） */
export function navHoverKey(id: (typeof NAV_ITEMS)[number]['id']): HoverKey | null {
  if (id === 'game') return 'game';
  if (id === 'comic') return 'manga';
  if (id === 'esports') return 'match';
  return null;
}

export function NavLinks(props: NavLinksProps): JSX.Element {
  const { data, openPopover, onTogglePopover, hoverEnter, hoverLeave } = props;
  const linkFor = (id: (typeof NAV_ITEMS)[number]['id']): JSX.Element => {
    const item = NAV_ITEMS.find((it) => it.id === id);
    const label = item?.label ?? id;
    const hoverKey = navHoverKey(id);
    const hoverProps = hoverKey
      ? {
          'data-hover': hoverKey,
          onPointerEnter: (ev: JSX.TargetedPointerEvent<HTMLAnchorElement>) => {
            hoverEnter(hoverKey, ev.currentTarget);
          },
          onPointerLeave: () => {
            hoverLeave(hoverKey);
          },
        }
      : {};
    return (
      <a
        class="pt-link"
        data-nav={id}
        href={safeHref(data.nav[id], FALLBACK_TOPBAR_DATA.nav[id])}
        {...hoverProps}
      >
        {label}
      </a>
    );
  };

  return (
    <nav class="pt-links" aria-label="站点导航">
      {linkFor('home')}
      <button
        class="pt-link pt-trigger"
        type="button"
        id="pt-cat-trigger"
        data-nav="category"
        data-popover="category"
        aria-haspopup="dialog"
        aria-expanded={openPopover === 'category' ? 'true' : 'false'}
        aria-controls="pt-cat-panel"
        onClick={(ev) => onTogglePopover('category', ev.currentTarget)}
      >
        分区
        <Icon name="chevron-down" size={14} />
      </button>
      {linkFor('game')}
      {linkFor('mall')}
      {linkFor('comic')}
      {linkFor('esports')}
      <button
        class="pt-link pt-more"
        type="button"
        data-popover="navMore"
        aria-haspopup="dialog"
        aria-expanded={openPopover === 'navMore' ? 'true' : 'false'}
        aria-controls="pt-more-panel"
        aria-label="更多"
        onClick={(ev) => onTogglePopover('navMore', ev.currentTarget)}
      >
        <Icon name="more" size={16} />
        <Icon name="chevron-down" size={14} />
      </button>
    </nav>
  );
}
