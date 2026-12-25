import type { JSX } from 'preact';
import { useEffect } from 'preact/hooks';
import { GlassPopup } from '@ui-kit/GlassPopup';
import { MenuList } from '@ui-kit/Menu';
import { Popover } from '@ui-kit/Popover';
import {
  CREATE_ITEMS,
  PREVIEW_ACCOUNT_MORE_ITEMS,
  PREVIEW_NOTICES,
  PREVIEW_USER,
} from './mock-data';
import type { PreviewNavItem, PreviewVideo } from './mock-data';
import { CreateStatsView, CreateWorksView } from './PreviewCreateFlows';
import { CATEGORY_PANEL_ID, PreviewCategoryPopover } from './PreviewCategoryPopover';
import { DynamicPanel, FavoritesPanel, HistoryPanel, VipPanel } from './PreviewEntryPanels';
import type { PreviewCreateView, PreviewEntryId } from './PreviewTopNav';
import type { PreviewHomeDefault, PreviewSessionState } from './preview-session';

/** 入口级 Popover 的 id 常量（TopNav 的 aria-controls 与弹层共用；单开协调器的唯一面板 id 来源；10 槽位）。 */
export const ENTRY_PANEL_IDS = {
  vip: 'pv-vip-popup',
  msg: 'pv-msg-popup',
  dynamic: 'pv-dynamic-popup',
  favorites: 'pv-favorites-popup',
  history: 'pv-history-popup',
  create: 'pv-create-popup',
  avatar: 'pv-avatar-popup',
  navMore: 'pv-nav-more-menu',
  accountMore: 'pv-account-more-menu',
  category: CATEGORY_PANEL_ID, // 'pv-category-popup'（从 PreviewCategoryPopover 导入，避免循环依赖）
} as const;

export interface PreviewEntryPopupsProps {
  /** 单开协调器唯一开着的入口（null = 全部收起） */
  openEntry: PreviewEntryId | null;
  /** 当前入口的锚点（= PreviewSurface.resolveAnchor(openEntry)；narrow/tiny 下四个账号入口 → 账号更多按钮） */
  anchor: HTMLElement | null;
  /** 创作中心视图：menu（tint 菜单）/ works（内容管理）/ stats（创作数据）—— 同一 Popover 换内容 */
  createView: PreviewCreateView;
  /** 容器档位键（`${tier}:${tight}`）：变化 → 所有已开入口弹层在提交后的 layout 阶段同步重锚定（跨档 resize 不错位 / 不误关） */
  layoutKey: string;
  session: PreviewSessionState;
  /** 站点导航被「更多」收纳的项（narrow / tiny） */
  navOverflow: readonly PreviewNavItem[];
  /** 分区浮层：是否渲染「快捷入口」整组（preview-store showQuickLinks） */
  showQuickLinks: boolean;
  /** Preview 级回退（manual / performance）→ 所有弹层追加 mx-force-solid */
  solid: boolean;
  /** 沉浸模式 → 所有弹层 zIndex 抬升到 902 */
  elevated: boolean;
  onCloseEntry(id: PreviewEntryId): void;
  /** 站点更多选中：调 onNav + navLive + 关闭 */
  onNavSelect(id: string): void;
  /** 账号更多菜单选中（vip / dynamic / favorites / history → 对应面板） */
  onSelectAccountMore(id: string): void;
  /** 分区浮层分区项 → BilibiliPreview.handleChannel */
  onChannel(id: string): void;
  /** 分区浮层默认组（热门 / 全部）→ BilibiliPreview.handleSelectHome */
  onSelectHome(kind: PreviewHomeDefault): void;
  /** 创作菜单 → 子面板（works / stats）或返回菜单（menu）；Popover 保持 open */
  onCreateView(view: PreviewCreateView): void;
  /** 视频投稿入口（菜单 upload 项 / 内容管理空草稿「视频投稿」）→ 关面板 + 开 Dialog */
  onUploadOpen(): void;
  onOpenDetailFromPanel(video: PreviewVideo): void;
  onToggleFavorite(video: PreviewVideo): void;
  onRemoveHistory(videoId: string): void;
  onClearHistory(): void;
  onCheckIn(): void;
  onMarkAllRead(): void;
  onNoticeToast(message: string): void;
  onShowAll(): void;
}

/**
 * 顶栏入口弹层（受控；单开协调器保证同一时刻只有 openEntry 指向的面板处于 open；10 槽位含 category）：
 * - 消息：GlassPopup（柔光玻璃，3 条通知 + 全部标为已读）· id pv-msg-popup
 * - 头像：玻璃 Popover（本地模拟账号 / 稍后再看 / 收藏计数 / 会话说明）· id pv-avatar-popup
 * - 站点更多 / 账号更多 / 创作中心：tint 菜单（无 blur）
 * - 大会员 / 收藏 / 动态 / 历史：glass 面板（340 / 280）
 * - 分区：玻璃 Popover（三组：默认 / 分区 / 快捷入口）· id pv-category-popup（见 PreviewCategoryPopover）
 */
export function PreviewEntryPopups(props: PreviewEntryPopupsProps): JSX.Element {
  const {
    openEntry,
    anchor,
    createView,
    layoutKey,
    session,
    navOverflow,
    showQuickLinks,
    solid,
    elevated,
    onCloseEntry,
    onNavSelect,
    onSelectAccountMore,
    onChannel,
    onSelectHome,
    onCreateView,
    onUploadOpen,
    onOpenDetailFromPanel,
    onToggleFavorite,
    onRemoveHistory,
    onClearHistory,
    onCheckIn,
    onMarkAllRead,
    onNoticeToast,
    onShowAll,
  } = props;
  const forceSolid = (base: string): string => (solid ? `${base} mx-force-solid` : base);
  const createIsMenu = createView === 'menu';

  // 创作子面板（works / stats）换内容后：焦点落新内容里的 [data-autofocus]（返回按钮）；
  // 返回菜单由 MenuList autoFocus 接管（重挂后聚焦首项）。
  useEffect(() => {
    if (openEntry !== 'create' || createView === 'menu') return undefined;
    const raf = window.requestAnimationFrame(() => {
      const panel = document.getElementById('pv-create-popup');
      const target =
        panel?.querySelector<HTMLElement>('[data-autofocus]') ??
        panel?.querySelector<HTMLElement>('button:not([disabled])');
      target?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [openEntry, createView]);

  const handleCreateSelect = (id: string): void => {
    if (id === 'upload') {
      onUploadOpen();
      return;
    }
    if (id === 'works') {
      onCreateView('works');
      return;
    }
    if (id === 'stats') onCreateView('stats');
  };

  return (
    <>
      <GlassPopup
        id={ENTRY_PANEL_IDS.msg}
        open={openEntry === 'msg'}
        anchor={anchor}
        onClose={() => onCloseEntry('msg')}
        ariaLabel="消息通知"
        items={PREVIEW_NOTICES}
        onItemSelect={() => onNoticeToast('模拟：查看通知（不打开真实页面）')}
        footerLabel="全部标为已读"
        footerTestId="preview-msg-readall"
        onFooterAction={onMarkAllRead}
        testId="preview-msg-popup"
        itemTestIdPrefix="preview-msg-item"
        solid={solid}
        elevated={elevated}
        repositionKey={layoutKey}
      />

      <Popover
        id={ENTRY_PANEL_IDS.avatar}
        open={openEntry === 'avatar'}
        anchor={anchor}
        onClose={() => onCloseEntry('avatar')}
        placement="bottom-end"
        gap={6}
        padding={12}
        elevated={elevated}
        repositionKey={layoutKey}
        role="dialog"
        ariaLabel="账号面板"
        testId="preview-avatar-popup"
        initialFocus
        class={forceSolid('mx-glass-surface pv-avatar-pop')}
      >
        <div class="pv-avatar-pop__body">
          <div class="pv-avatar-pop__head">
            <span class="pv-avatar-pop__avatar" aria-hidden="true">
              {PREVIEW_USER.initial}
            </span>
            <div class="pv-avatar-pop__id">
              <span class="pv-avatar-pop__name">{PREVIEW_USER.name}</span>
              <span class="pv-avatar-pop__note">本地模拟账号，不连接 Bilibili</span>
            </div>
          </div>
          <ul class="pv-avatar-pop__stats">
            <li class="pv-avatar-pop__row">
              <span>稍后再看</span>
              <span class="pv-avatar-pop__count" data-testid="preview-avatar-count-watchlater">
                {session.watchLater.size}
              </span>
            </li>
            <li class="pv-avatar-pop__row">
              <span>收藏</span>
              <span class="pv-avatar-pop__count" data-testid="preview-avatar-count-favorites">
                {session.favorites.size}
              </span>
            </li>
          </ul>
          <p class="pv-avatar-pop__foot">数据仅保存在当前会话，刷新即清</p>
        </div>
      </Popover>

      {/* 站点更多（narrow / tiny）：tint 菜单，无 blur（预算 +0） */}
      <Popover
        id={ENTRY_PANEL_IDS.navMore}
        open={openEntry === 'navMore'}
        anchor={anchor}
        onClose={() => onCloseEntry('navMore')}
        placement="bottom-start"
        gap={6}
        padding={12}
        elevated={elevated}
        repositionKey={layoutKey}
        role="presentation"
        testId="preview-more-menu"
        initialFocus
        class={forceSolid('mx-tint-surface pv-more-pop')}
      >
        <MenuList
          items={navOverflow.map((item) => ({
            id: item.id,
            label: item.label,
            current: item.id === session.activeNav,
          }))}
          testIdPrefix="preview-more"
          autoFocus
          ariaLabel="更多站点导航"
          onSelect={onNavSelect}
          onClose={() => onCloseEntry('navMore')}
        />
      </Popover>

      {/* 账号更多（narrow / tiny）：tint 菜单，4 项（大会员 / 动态 / 收藏 / 历史） */}
      <Popover
        id={ENTRY_PANEL_IDS.accountMore}
        open={openEntry === 'accountMore'}
        anchor={anchor}
        onClose={() => onCloseEntry('accountMore')}
        placement="bottom-end"
        gap={6}
        padding={12}
        elevated={elevated}
        repositionKey={layoutKey}
        role="presentation"
        testId="preview-account-more-menu"
        initialFocus
        class={forceSolid('mx-tint-surface pv-account-more-pop')}
      >
        <MenuList
          items={PREVIEW_ACCOUNT_MORE_ITEMS}
          testIdPrefix="preview-account-more"
          autoFocus
          ariaLabel="更多账号功能"
          onSelect={onSelectAccountMore}
          onClose={() => onCloseEntry('accountMore')}
        />
      </Popover>

      {/* 大会员：glass 280（预算 +1） */}
      <Popover
        id={ENTRY_PANEL_IDS.vip}
        open={openEntry === 'vip'}
        anchor={anchor}
        onClose={() => onCloseEntry('vip')}
        placement="bottom-end"
        gap={6}
        padding={12}
        elevated={elevated}
        repositionKey={layoutKey}
        role="dialog"
        ariaLabel="大会员（本地模拟）"
        testId="preview-vip-panel"
        initialFocus
        class={forceSolid('mx-glass-surface pv-panel-pop pv-panel-pop--vip')}
      >
        <VipPanel
          membership={session.membership}
          onCheckIn={onCheckIn}
          onNoticeToast={onNoticeToast}
        />
      </Popover>

      {/* 收藏：glass 340 限高面板（预算 +1） */}
      <Popover
        id={ENTRY_PANEL_IDS.favorites}
        open={openEntry === 'favorites'}
        anchor={anchor}
        onClose={() => onCloseEntry('favorites')}
        placement="bottom-end"
        gap={6}
        padding={12}
        maxHeight={416}
        elevated={elevated}
        repositionKey={layoutKey}
        role="dialog"
        ariaLabel="收藏夹（本地模拟）"
        testId="preview-favorites-panel"
        initialFocus
        class={forceSolid('mx-glass-surface pv-panel-pop pv-panel-pop--list')}
      >
        <FavoritesPanel
          favorites={session.favorites}
          onOpenDetail={onOpenDetailFromPanel}
          onToggleFavorite={onToggleFavorite}
          onShowAll={onShowAll}
          onClose={() => onCloseEntry('favorites')}
        />
      </Popover>

      {/* 动态：glass 340 限高面板（预算 +1）；4 条引用 PREVIEW_VIDEOS，行点击 → 详情（含历史 upsert） */}
      <Popover
        id={ENTRY_PANEL_IDS.dynamic}
        open={openEntry === 'dynamic'}
        anchor={anchor}
        onClose={() => onCloseEntry('dynamic')}
        placement="bottom-end"
        gap={6}
        padding={12}
        maxHeight={416}
        elevated={elevated}
        repositionKey={layoutKey}
        role="dialog"
        ariaLabel="动态（本地模拟）"
        testId="preview-dynamic-panel"
        initialFocus
        class={forceSolid('mx-glass-surface pv-panel-pop pv-panel-pop--list')}
      >
        <DynamicPanel onOpenDetail={onOpenDetailFromPanel} />
      </Popover>

      {/* 历史：glass 340 限高面板（预算 +1）；今天 / 昨天分组 + 进度条 + 删除 / 清空（6s 撤销） */}
      <Popover
        id={ENTRY_PANEL_IDS.history}
        open={openEntry === 'history'}
        anchor={anchor}
        onClose={() => onCloseEntry('history')}
        placement="bottom-end"
        gap={6}
        padding={12}
        maxHeight={416}
        elevated={elevated}
        repositionKey={layoutKey}
        role="dialog"
        ariaLabel="观看历史（本地模拟）"
        testId="preview-history-panel"
        initialFocus
        class={forceSolid('mx-glass-surface pv-panel-pop pv-panel-pop--list')}
      >
        <HistoryPanel
          history={session.history}
          onOpenDetail={onOpenDetailFromPanel}
          onRemoveHistory={onRemoveHistory}
          onClearHistory={onClearHistory}
          onShowAll={onShowAll}
          onClose={() => onCloseEntry('history')}
        />
      </Popover>

      {/* 创作中心：同一 Popover 换内容 —— menu = tint 248 菜单；works = glass 360 内容管理；stats = glass 360 创作数据 */}
      <Popover
        id={ENTRY_PANEL_IDS.create}
        open={openEntry === 'create'}
        anchor={anchor}
        onClose={() => onCloseEntry('create')}
        placement="bottom-end"
        gap={createIsMenu ? 4 : 6}
        padding={12}
        maxHeight={createIsMenu ? undefined : 416}
        elevated={elevated}
        repositionKey={layoutKey}
        role={createIsMenu ? 'presentation' : 'dialog'}
        ariaLabel={
          createIsMenu
            ? undefined
            : createView === 'works'
              ? '内容管理（本地模拟）'
              : '创作数据（本地模拟）'
        }
        testId={
          createIsMenu
            ? 'preview-create-menu'
            : createView === 'works'
              ? 'preview-create-works'
              : 'preview-create-stats'
        }
        initialFocus
        class={forceSolid(
          createIsMenu
            ? 'mx-tint-surface pv-create-pop'
            : createView === 'works'
              ? 'mx-glass-surface pv-panel-pop pv-panel-pop--works'
              : 'mx-glass-surface pv-panel-pop pv-panel-pop--stats',
        )}
      >
        {createIsMenu ? (
          <MenuList
            items={CREATE_ITEMS}
            testIdPrefix="preview-create"
            autoFocus
            ariaLabel="创作中心"
            onSelect={handleCreateSelect}
            onClose={() => onCloseEntry('create')}
          />
        ) : createView === 'works' ? (
          <CreateWorksView
            drafts={session.drafts}
            onUploadOpen={onUploadOpen}
            onBack={() => onCreateView('menu')}
          />
        ) : (
          <CreateStatsView draftCount={session.drafts.length} onBack={() => onCreateView('menu')} />
        )}
      </Popover>

      {/* 分区：glass Popover（三组：默认 / 分区 / 快捷入口）· id pv-category-popup；焦点初始落 [data-active=true] */}
      <PreviewCategoryPopover
        open={openEntry === 'category'}
        anchor={anchor}
        layoutKey={layoutKey}
        solid={solid}
        elevated={elevated}
        session={session}
        showQuickLinks={showQuickLinks}
        onClose={() => onCloseEntry('category')}
        onChannel={onChannel}
        onSelectHome={onSelectHome}
        onQuickLink={(label) => onNoticeToast(`模拟：打开「${label}」（本地演示，不跳转）`)}
      />
    </>
  );
}
