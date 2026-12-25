import type { JSX } from 'preact';
import { Button } from '@ui-kit/Button';
import { Icon } from '@ui-kit/Icon';
import type { IconName } from '@ui-kit/Icon';
import { Tooltip } from '@ui-kit/Popover';
import { PREVIEW_NAV_ITEMS, PREVIEW_USER } from './mock-data';
import {
  accountDirect,
  isSearchCompressed,
  showCreateLabel,
  showEntryLabel,
  showSubmitLabel,
  splitNavItems,
} from './preview-layout';
import type { PreviewNavTier } from './preview-layout';
import type { PreviewSessionState } from './preview-session';
import { ENTRY_PANEL_IDS } from './PreviewEntryPopups';

/** 顶部入口槽位（单开协调器 openEntry 的 10 个取值；R6 新增 'category' = 分区浮层）。 */
export type PreviewEntryId =
  | 'vip'
  | 'msg'
  | 'dynamic'
  | 'favorites'
  | 'history'
  | 'create'
  | 'avatar'
  | 'navMore'
  | 'accountMore'
  | 'category';

/** 创作中心同一个 Popover 内切换的视图（menu = 操作菜单；works / stats 为子面板）。 */
export type PreviewCreateView = 'menu' | 'works' | 'stats';

/** 槽位 id = 入口 id + 投稿（submit 不入协调器，只占第 11 个焦点锚点槽）。 */
export type PreviewSlotId = PreviewEntryId | 'submit';

export interface PreviewTopNavProps {
  session: PreviewSessionState;
  tier: PreviewNavTier;
  /** 宽度 ≤ 780（创作中心文字折叠用；R4 语义） */
  tight: boolean;
  unread: boolean;
  /** 动态未读点（本地会话态；打开动态面板即清） */
  dynamicUnread: boolean;
  openEntry: PreviewEntryId | null;
  createView: PreviewCreateView;
  searchExpanded: boolean;
  navLive: string;
  /** 沉浸模式（view === 'immersive'）→ Tooltip 抬升到 z 902（不被 .pv-immersive 盖住） */
  elevated: boolean;
  /** 投稿 Dialog 开且来源为 submit → 投稿按钮 aria-expanded */
  uploadActive: boolean;
  searchInputRef: { current: HTMLInputElement | null };
  searchToggleRef: { current: HTMLButtonElement | null };
  /** 稳定 ref 回调（内部缓存，防每次 render detach / attach） */
  slotRef: (id: PreviewSlotId) => (el: HTMLSpanElement | null) => void;
  onQuery(query: string): void;
  onNav(id: string, label: string): void;
  onToggleEntry(id: PreviewEntryId): void;
  /** 点击「投稿」→ 打开既有投稿 Dialog（origin=submit；不入单开协调器） */
  onSubmit(): void;
  onOpenSearch(): void;
  onSearchFocusOut(event: JSX.TargetedFocusEvent<HTMLFormElement>): void;
  onClearSearchInput(): void;
}

interface EntryDef {
  id: 'vip' | 'dynamic' | 'favorites' | 'history';
  label: string;
  icon: IconName;
  testId: string;
  vip?: boolean;
  /** 动态入口追加未读点（primary 6×6，几何同消息 dot） */
  dynamicDot?: boolean;
}

/**
 * 四个带文字账号入口（canonical 顺序：大会员 → 动态 → 收藏 → 历史；消息插在大会员与动态之间）。
 * 竖向入口（icon 20 在上 / label 11px 在下，gap 1）：wide 44×44 带文字；
 * 仅图标档（compact 起）同一 button + .pv-entry--icon（40×44）+ aria-label + Tooltip。
 */
const VIP_ENTRY: EntryDef = {
  id: 'vip',
  label: '大会员',
  icon: 'crown',
  testId: 'preview-vip-button',
  vip: true,
};
const DYNAMIC_ENTRY: EntryDef = {
  id: 'dynamic',
  label: '动态',
  icon: 'wind',
  testId: 'preview-dynamic-button',
  dynamicDot: true,
};
const FAVORITES_ENTRY: EntryDef = {
  id: 'favorites',
  label: '收藏',
  icon: 'star',
  testId: 'preview-favorites-button',
};
const HISTORY_ENTRY: EntryDef = {
  id: 'history',
  label: '历史',
  icon: 'clock',
  testId: 'preview-history-button',
};

const ACCOUNT_SUB_IDS: readonly PreviewEntryId[] = ['vip', 'dynamic', 'favorites', 'history'];

/**
 * 悬浮顶部导航（三区：左 logo + 站点导航 / 中可伸缩搜索 / 右竖向入口组 + 投稿 + 头像）。
 * 子项顺序保持 R3：logo → nav → sr-only live → search → actions；
 * actions 顺序：`[账号更多?] → 大会员 → 消息 → 动态 → 收藏 → 历史 → 创作中心 → 投稿 → 头像`
 * （DOM = 视觉 = Tab）。纯受控：openEntry 单值由 PreviewSurface 协调器持有；弹层全部由 PreviewEntryPopups 渲染。
 */
export function PreviewTopNav(props: PreviewTopNavProps): JSX.Element {
  const {
    session,
    tier,
    tight,
    unread,
    dynamicUnread,
    openEntry,
    createView,
    searchExpanded,
    navLive,
    elevated,
    uploadActive,
    searchInputRef,
    searchToggleRef,
    slotRef,
    onQuery,
    onNav,
    onToggleEntry,
    onSubmit,
    onOpenSearch,
    onSearchFocusOut,
    onClearSearchInput,
  } = props;

  const { visible: visibleNav, overflow: overflowNav } = splitNavItems(tier, PREVIEW_NAV_ITEMS);
  const activeHidden = overflowNav.find((item) => item.id === session.activeNav) ?? null;
  const entryLabels = showEntryLabel(tier);
  const direct = accountDirect(tier);
  const submitLabel = showSubmitLabel(tier);
  const createLabel = showCreateLabel(tier, tight);
  const searchCompressed = isSearchCompressed(tier);
  const accountMoreExpanded =
    openEntry !== null && (openEntry === 'accountMore' || ACCOUNT_SUB_IDS.includes(openEntry));
  const accountControls =
    openEntry === 'accountMore'
      ? ENTRY_PANEL_IDS.accountMore
      : openEntry !== null && ACCOUNT_SUB_IDS.includes(openEntry)
        ? ENTRY_PANEL_IDS[openEntry]
        : undefined;
  const createHaspopup: 'menu' | 'dialog' =
    openEntry === 'create' && createView !== 'menu' ? 'dialog' : 'menu';

  const renderEntry = (def: EntryDef): JSX.Element => {
    const expanded = openEntry === def.id;
    const classes = ['pv-entry'];
    if (def.vip) classes.push('pv-entry--vip');
    if (!entryLabels) classes.push('pv-entry--icon');
    return (
      <span class="pv-slot" key={def.id} ref={slotRef(def.id)}>
        <Tooltip label={def.label} disabled={entryLabels} elevated={elevated}>
          <button
            type="button"
            class={classes.join(' ')}
            data-testid={def.testId}
            aria-label={entryLabels ? undefined : def.label}
            aria-haspopup="dialog"
            aria-expanded={expanded}
            aria-controls={expanded ? ENTRY_PANEL_IDS[def.id] : undefined}
            onClick={() => onToggleEntry(def.id)}
          >
            <Icon name={def.icon} size={20} class="pv-entry__icon" />
            {entryLabels ? <span class="pv-entry__label">{def.label}</span> : null}
          </button>
        </Tooltip>
        {def.dynamicDot && dynamicUnread ? (
          <span
            class="pv-msg__dot pv-msg__dot--primary"
            data-testid="preview-dynamic-dot"
            aria-hidden="true"
          />
        ) : null}
      </span>
    );
  };

  return (
    <header
      class="pv-topnav"
      data-testid="preview-topnav"
      data-search-open={searchExpanded ? 'true' : undefined}
    >
      <span class="pv-logo">
        <svg
          class="pv-logo__tv"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.75"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <rect x="3" y="6.5" width="18" height="12.5" rx="3" />
          <path d="m8 3 4 3.2L16 3" />
          <path d="M8.5 11.5h.01M15.5 11.5h.01" />
        </svg>
        <span class="pv-logo__name">bilibili</span>
      </span>

      <nav class="pv-nav" aria-label="站点导航">
        {visibleNav.map((item) =>
          item.id === 'category' ? (
            <span class="pv-slot" key={item.id} ref={slotRef('category')}>
              <button
                type="button"
                class="pv-nav__item pv-nav__trigger"
                data-testid="preview-category-trigger"
                data-active={session.activeChannel !== 'all' ? 'true' : undefined}
                aria-haspopup="dialog"
                aria-expanded={openEntry === 'category'}
                aria-controls={openEntry === 'category' ? ENTRY_PANEL_IDS.category : undefined}
                onClick={() => onToggleEntry('category')}
              >
                分区
                <Icon name="chevron-down" size={14} class="pv-nav__chevron" />
              </button>
            </span>
          ) : (
            <a
              key={item.id}
              class="pv-nav__item"
              href="#/preview"
              aria-current={item.id === session.activeNav ? 'page' : undefined}
              onClick={(event) => {
                event.preventDefault();
                onNav(item.id, item.label);
              }}
            >
              {item.label}
            </a>
          ),
        )}
        {overflowNav.length > 0 ? (
          <span class="pv-slot" ref={slotRef('navMore')}>
            <button
              type="button"
              class="pv-nav__item pv-nav__more"
              data-testid="preview-nav-more"
              data-active={activeHidden ? 'true' : undefined}
              aria-haspopup="menu"
              aria-expanded={openEntry === 'navMore'}
              aria-controls={openEntry === 'navMore' ? ENTRY_PANEL_IDS.navMore : undefined}
              aria-label={activeHidden ? `更多（当前：${activeHidden.label}）` : '更多'}
              onClick={() => onToggleEntry('navMore')}
            >
              更多
              <Icon name="chevron-down" size={14} />
            </button>
          </span>
        ) : null}
      </nav>

      <span class="mx-sr-only" role="status" aria-live="polite" data-testid="preview-nav-live">
        {navLive}
      </span>

      <form
        class="pv-search"
        role="search"
        aria-label="搜索"
        data-testid="preview-search"
        data-compact={searchCompressed ? 'true' : 'false'}
        data-open={searchExpanded ? 'true' : 'false'}
        onSubmit={(event) => event.preventDefault()}
        onFocusOut={onSearchFocusOut}
      >
        {searchCompressed ? (
          <button
            ref={searchToggleRef}
            type="button"
            class="pv-search__toggle"
            aria-label="搜索"
            aria-expanded={searchExpanded}
            aria-controls="pv-search-input"
            data-testid="preview-search-toggle"
            onClick={onOpenSearch}
          >
            <Icon name="search" size={16} />
          </button>
        ) : null}
        <Icon name="search" size={16} class="pv-search__icon" />
        <input
          ref={searchInputRef}
          id="pv-search-input"
          class="pv-search__input"
          type="search"
          inputMode="search"
          autocomplete="off"
          placeholder={tier === 'wide' ? '搜索视频、UP主' : '搜索视频/UP'}
          aria-label="搜索视频或 UP 主"
          data-testid="preview-search-input"
          value={session.query}
          onInput={(event) => onQuery(event.currentTarget.value)}
        />
        {session.query !== '' ? (
          <button
            type="button"
            class="pv-search__clear"
            aria-label="清除搜索"
            data-testid="preview-search-clear"
            onClick={onClearSearchInput}
          >
            <Icon name="close" size={14} />
          </button>
        ) : null}
      </form>

      <div class="pv-topnav__actions">
        {!direct ? (
          <span class="pv-slot" ref={slotRef('accountMore')}>
            <Tooltip label="更多" elevated={elevated}>
              <button
                type="button"
                class="pv-entry pv-entry--icon pv-entry--account-more"
                data-testid="preview-account-more"
                aria-label="更多账号功能"
                aria-haspopup="menu"
                aria-expanded={accountMoreExpanded}
                aria-controls={accountControls}
                onClick={() => onToggleEntry('accountMore')}
              >
                <Icon name="more" size={20} class="pv-entry__icon" />
              </button>
            </Tooltip>
          </span>
        ) : null}

        {direct ? renderEntry(VIP_ENTRY) : null}

        <span class="pv-slot pv-msg" ref={slotRef('msg')}>
          <Tooltip label="消息" disabled={entryLabels} elevated={elevated}>
            <button
              type="button"
              class={entryLabels ? 'pv-entry' : 'pv-entry pv-entry--icon'}
              data-testid="preview-msg-button"
              aria-label={entryLabels ? undefined : '消息'}
              aria-haspopup="menu"
              aria-expanded={openEntry === 'msg'}
              aria-controls={openEntry === 'msg' ? ENTRY_PANEL_IDS.msg : undefined}
              onClick={() => onToggleEntry('msg')}
            >
              <Icon name="message" size={20} class="pv-entry__icon" />
              {entryLabels ? <span class="pv-entry__label">消息</span> : null}
            </button>
          </Tooltip>
          {unread ? <span class="pv-msg__dot" aria-hidden="true" /> : null}
        </span>

        {direct ? renderEntry(DYNAMIC_ENTRY) : null}
        {direct ? renderEntry(FAVORITES_ENTRY) : null}
        {direct ? renderEntry(HISTORY_ENTRY) : null}

        <span class="pv-slot pv-create" ref={slotRef('create')}>
          <Tooltip label="创作中心" disabled={createLabel} elevated={elevated}>
            <Button
              variant="tonal"
              size="sm"
              icon="upload"
              ariaLabel="创作中心"
              ariaHasPopup={createHaspopup}
              ariaExpanded={openEntry === 'create'}
              ariaControls={openEntry === 'create' ? ENTRY_PANEL_IDS.create : undefined}
              testId="preview-create-button"
              onClick={() => onToggleEntry('create')}
            >
              {createLabel ? '创作中心' : undefined}
            </Button>
          </Tooltip>
        </span>

        <span class="pv-slot" ref={slotRef('submit')}>
          <Tooltip label="投稿" disabled={submitLabel} elevated={elevated}>
            <button
              type="button"
              class={submitLabel ? 'pv-submit' : 'pv-submit pv-submit--icon'}
              data-testid="preview-submit-button"
              aria-label={submitLabel ? undefined : '投稿'}
              aria-haspopup="dialog"
              aria-expanded={uploadActive}
              onClick={onSubmit}
            >
              <Icon name="upload" size={submitLabel ? 16 : 20} />
              {submitLabel ? '投稿' : null}
            </button>
          </Tooltip>
        </span>

        <span class="pv-slot" ref={slotRef('avatar')}>
          <button
            type="button"
            class="pv-avatar"
            data-testid="preview-avatar-button"
            aria-haspopup="dialog"
            aria-expanded={openEntry === 'avatar'}
            aria-controls={openEntry === 'avatar' ? ENTRY_PANEL_IDS.avatar : undefined}
            aria-label={`账号：${PREVIEW_USER.name}`}
            onClick={() => onToggleEntry('avatar')}
          >
            {PREVIEW_USER.initial}
          </button>
        </span>
      </div>
    </header>
  );
}
