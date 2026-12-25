/**
 * Preview 容器档位（JS 轨道）：按 #pv-root 宽度输出 wide / compact / narrow / tiny。
 * 仅承担结构性切换（站点项收纳 / 入口文字 / 账号更多 / 搜索压缩 / 创作文字）；
 * 纯样式降级由 preview.css 的 @container pv（1115 / 955 / 780 / 560 / 464 / 420）负责。
 * 阈值（>= 判定）：wide ≥ 1116｜compact ≥ 956｜narrow ≥ 672｜tiny < 672；
 * tight = 宽度 ≤ 780（与 @container 同值；用于 layoutKey 与 780 密度带语义）。
 * 站点可见（7 项，第 2 项「分区」为浮层触发）：wide 7 全显（无更多）；compact 3+更多 4；
 * narrow 2+更多 5；tiny 仅「分区」+ 更多 6（首页进「更多」，保证小屏「分区」永不被收起 / 不重叠）。
 * 预算实测见 `.tmp/showcase-r6/arch/results.json`。
 */
import { useLayoutEffect, useState } from 'preact/hooks';
import type { PreviewNavItem } from './mock-data';

export type PreviewNavTier = 'wide' | 'compact' | 'narrow' | 'tiny';

/** 档位下界（含等号）：>= wide 为宽档，>= compact 为中档，>= narrow 为窄档，其余极窄。 */
export const NAV_TIER_MIN = { wide: 1116, compact: 956, narrow: 672 } as const;

/** 密度压缩带上界（= CSS @container pv (max-width: 780px)）：gap 6 / 搜索 170–220。 */
export const NAV_TIGHT_MAX = 780;

/**
 * 各档直接可见的导航项 id（其余收进「更多」菜单；保持 PREVIEW_NAV_ITEMS 原顺序）。
 * 7 项：wide 全部可见（无更多）；compact 3+4；narrow 2+5；tiny 1+6（仅「分区」；首页在「更多」）。
 */
export const NAV_VISIBLE: Record<PreviewNavTier, readonly string[]> = {
  wide: ['home', 'category', 'live', 'game', 'mall', 'comic', 'esports'],
  compact: ['home', 'category', 'live'],
  narrow: ['home', 'category'],
  tiny: ['category'],
};

/** 宽度 → 档位（>= 下界；默认宽舞台）。 */
export function resolveNavTier(width: number): PreviewNavTier {
  if (width >= NAV_TIER_MIN.wide) return 'wide';
  if (width >= NAV_TIER_MIN.compact) return 'compact';
  if (width >= NAV_TIER_MIN.narrow) return 'narrow';
  return 'tiny';
}

/** 搜索是否压缩为图标按钮 + 内联展开（仅 tiny）。 */
export function isSearchCompressed(tier: PreviewNavTier): boolean {
  return tier === 'tiny';
}

/** 顶部账号入口（大会员 / 消息 / 动态 / 收藏 / 历史）是否显示文字（仅 wide；其余为 40×44 仅图标 + Tooltip）。 */
export function showEntryLabel(tier: PreviewNavTier): boolean {
  return tier === 'wide';
}

/** 投稿按钮是否带「投稿」文字（wide / compact：62×36 实心 pill）；narrow / tiny 为 40×44 仅图标。 */
export function showSubmitLabel(tier: PreviewNavTier): boolean {
  return tier === 'wide' || tier === 'compact';
}

/** 四个账号入口（大会员 / 动态 / 收藏 / 历史）是否直接可见（wide / compact）；narrow / tiny 收进「账号更多」菜单。 */
export function accountDirect(tier: PreviewNavTier): boolean {
  return tier === 'wide' || tier === 'compact';
}

/** 创作中心是否显示「创作中心」文字（R4 口径：wide / compact / narrow 且非 tight ≤780）；否则同一 Button 输出 icon-only 32×32。 */
export function showCreateLabel(tier: PreviewNavTier, tight: boolean): boolean {
  return tier === 'wide' || tier === 'compact' || (tier === 'narrow' && !tight);
}

export interface NavSplit {
  visible: PreviewNavItem[];
  overflow: PreviewNavItem[];
}

/** 拆分为「直接可见」与「更多」两组（两组都保持传入顺序）。 */
export function splitNavItems(tier: PreviewNavTier, items: readonly PreviewNavItem[]): NavSplit {
  const visibleIds = new Set(NAV_VISIBLE[tier]);
  const visible: PreviewNavItem[] = [];
  const overflow: PreviewNavItem[] = [];
  for (const item of items) {
    if (visibleIds.has(item.id)) visible.push(item);
    else overflow.push(item);
  }
  return { visible, overflow };
}

export interface NavLayout {
  tier: PreviewNavTier;
  /** 容器宽 ≤ 780：密度压缩带（与 CSS @container 同阈值；用于 layoutKey 重锚定）。 */
  tight: boolean;
}

export function resolveNavLayout(width: number): NavLayout {
  return { tier: resolveNavTier(width), tight: width <= NAV_TIGHT_MAX };
}

/**
 * 观察 #pv-root 宽度（ResizeObserver）→ { tier, tight }；默认 { wide, false }。
 * ResizeObserver 不可用时退回 window resize（与 FloatingPanel 同策略）。
 */
export function useNavLayout(rootRef: { current: HTMLElement | null }): NavLayout {
  const [layout, setLayout] = useState<NavLayout>({ tier: 'wide', tight: false });

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const measure = (): void => {
      const next = resolveNavLayout(root.clientWidth);
      setLayout((prev) => (prev.tier === next.tier && prev.tight === next.tight ? prev : next));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    return () => observer.disconnect();
  }, [rootRef]);

  return layout;
}

/** 只取档位（内部复用 useNavLayout 的同一 ResizeObserver）。 */
export function useNavTier(rootRef: { current: HTMLElement | null }): PreviewNavTier {
  return useNavLayout(rootRef).tier;
}
