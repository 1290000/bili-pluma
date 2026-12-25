/**
 * 「分区」浮层（两组：分区 = 热门首位 + 21 可见 + 更多展开 18；快捷入口 6）。
 *
 * v3 起**没有「默认」组 / 没有「全部」/ 没有 `aria-current="page"`**（ADR 0055）；
 * 「更多」按钮展开 / 收起 `channelsMore`（18 项）。
 */
import type { JSX } from 'preact';
import { safeHref, type TopbarData } from '../topbar-data';

const HOT_FALLBACK = { text: '热门', href: '//www.bilibili.com/v/popular/all' };
const LIVE_FALLBACK = { text: '直播', href: '//live.bilibili.com' };

export interface CategoryPopoverProps {
  data: TopbarData;
  hidden: boolean;
  /** 由 TopbarApp 按「分区」按钮 rect 计算的锚定 left（px）；null/undefined → 走 CSS 默认 8px */
  left?: number | null | undefined;
  expanded: boolean;
  onToggleMore(): void;
}

export function CategoryPopover(props: CategoryPopoverProps): JSX.Element {
  const { data, hidden, left, expanded, onToggleMore } = props;
  const hot = data.hot ?? HOT_FALLBACK;
  const channels = expanded ? [...data.channels, ...data.channelsMore] : data.channels;
  // 顶栏导航的「直播」已移除（ADR 0061）→ 分区弹窗必须保证有直播入口：
  // 原站快捷入口通常自带「直播」；缺失时用 data.nav.live 兜底补在首位。
  const quickLinks = data.quickLinks.some((link) => link.text === '直播')
    ? data.quickLinks
    : [
        { text: LIVE_FALLBACK.text, href: safeHref(data.nav.live, LIVE_FALLBACK.href) },
        ...data.quickLinks,
      ];

  return (
    <div
      class="pt-popover"
      id="pt-cat-panel"
      data-popover="category"
      hidden={hidden}
      role="dialog"
      aria-modal="false"
      aria-label="分区"
      style={typeof left === 'number' ? { left: `${left}px` } : undefined}
    >
      <div class="pt-cat">
        <div class="pt-cat__group" role="group" aria-labelledby="pt-cat-channel-title">
          <h3 class="pt-cat__title" id="pt-cat-channel-title">
            分区
          </h3>
          <div class="pt-cat__grid">
            <a class="pt-cat__item" href={safeHref(hot.href, HOT_FALLBACK.href)}>
              {hot.text}
            </a>
            {channels.map((link, index) => (
              <a
                key={`${link.text}-${index}`}
                class="pt-cat__item"
                href={safeHref(link.href, '//www.bilibili.com')}
              >
                {link.text}
              </a>
            ))}
            <button
              class="pt-cat__item"
              type="button"
              data-action="more-channels"
              aria-expanded={expanded ? 'true' : 'false'}
              onClick={onToggleMore}
            >
              {expanded ? '收起' : '更多'}
            </button>
          </div>
        </div>
        <div class="pt-cat__group" role="group" aria-labelledby="pt-cat-quick-title">
          <h3 class="pt-cat__title" id="pt-cat-quick-title">
            快捷入口
          </h3>
          <div class="pt-cat__grid">
            {quickLinks.map((link, index) => (
              <a
                key={`${link.text}-${index}`}
                class="pt-cat__item"
                href={safeHref(link.href, '//www.bilibili.com')}
              >
                {link.text}
              </a>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
