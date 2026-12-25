/**
 * 顶栏右侧：账号更多（窄档才显示）+ 5 入口 + 创作中心（kit Button tonal 样式）+ 投稿 + 头像。
 *
 * - 10 个有原站 hover 浮层的入口带 `data-hover`：vip / msg / dynamic / fav / history / upload / avatar
 *   （另有 game / manga / match 在 NavLinks）；
 * - 无 hover 的入口（会员购 / 直播 / 创作中心）**不加** `data-hover`；
 * - 创作中心用 `<a class="mx-btn mx-btn--tonal mx-btn--sm pt-create">`（kit button.css 的样式类，
 *   保留真链接跳转与 `data-entry="create"` / `.pt-create__label` 契约）。
 */
import type { JSX } from 'preact';
import { Icon, type IconName } from '@ui-kit/Icon';
import { FALLBACK_TOPBAR_DATA, safeHref, type TopbarData } from '../topbar-data';
import type { HoverKey } from '../hover-model';
import type { HoverHandlers, TopbarPopoverId } from './types';

interface EntryDef {
  id: 'vip' | 'msg' | 'dynamic' | 'fav' | 'history';
  label: string;
  icon: IconName;
  key: 'vip' | 'msg' | 'dynamic' | 'fav' | 'history';
  hover: HoverKey;
  hasDot: boolean;
}

const ENTRY_DEFS: readonly EntryDef[] = [
  { id: 'vip', label: '大会员', icon: 'crown', key: 'vip', hover: 'vip', hasDot: false },
  { id: 'msg', label: '消息', icon: 'mail', key: 'msg', hover: 'msg', hasDot: true },
  { id: 'dynamic', label: '动态', icon: 'wind', key: 'dynamic', hover: 'dynamic', hasDot: true },
  { id: 'fav', label: '收藏', icon: 'star', key: 'fav', hover: 'fav', hasDot: false },
  { id: 'history', label: '历史', icon: 'clock', key: 'history', hover: 'history', hasDot: false },
];

/** 无头像图时的剪影（24 网格 / 1.75 描边 / currentColor；与 kit 图标同规格） */
function Silhouette(): JSX.Element {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.75"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="12" cy="8.5" r="3.5" />
      <path d="M4.5 20a7.5 7.5 0 0 1 15 0" />
    </svg>
  );
}

export interface EntriesProps extends HoverHandlers {
  data: TopbarData;
  openPopover: TopbarPopoverId | null;
  onTogglePopover(id: TopbarPopoverId, trigger: HTMLElement): void;
  /** 点击时读隐藏原站锚点的实时 href（收藏 / 头像等依赖登录态 uid，首读可能还是兜底根地址） */
  resolveHref?: ((key: string) => string | null) | undefined;
  navigate?: ((url: string) => void) | undefined;
  /** 面板已挂载可用（ADR 0061）：false 时不渲染 Pluma 按钮（避免点了没反应的死控件） */
  panelReady?: boolean | undefined;
  /** 面板当前是否展开（驱动 aria-expanded 与软强调激活态） */
  panelOpen?: boolean | undefined;
  /** 面板有新版本未读（按钮右上角小圆点） */
  panelUpdate?: boolean | undefined;
  /** 点击 Pluma 按钮 → 切换面板开合 */
  onTogglePanel?: (() => void) | undefined;
}

export function Entries(props: EntriesProps): JSX.Element {
  const {
    data,
    openPopover,
    onTogglePopover,
    hoverEnter,
    hoverLeave,
    resolveHref,
    navigate,
    panelReady,
    panelOpen,
    panelUpdate,
    onTogglePanel,
  } = props;

  /** 实时 href 与渲染时不同 → 阻止默认跳转改走实时地址（相同则走原生 <a> 跳转） */
  const handleLiveClick =
    (key: string, href: string) => (ev: JSX.TargetedMouseEvent<HTMLAnchorElement>) => {
      const live = resolveHref?.(key);
      if (live && live !== href) {
        ev.preventDefault();
        navigate?.(live);
      }
    };

  const hoverProps = (
    key: HoverKey,
  ): {
    'data-hover': HoverKey;
    onPointerEnter: (ev: JSX.TargetedPointerEvent<HTMLElement>) => void;
    onPointerLeave: () => void;
  } => ({
    'data-hover': key,
    onPointerEnter: (ev) => hoverEnter(key, ev.currentTarget),
    onPointerLeave: () => hoverLeave(key),
  });

  return (
    <div class="pt-actions">
      {panelReady ? (
        <button
          class="pt-entry pt-pluma"
          type="button"
          data-entry="pluma"
          aria-label={
            panelOpen
              ? '收起 Pluma 面板'
              : panelUpdate
                ? '打开 Pluma 面板（有新版本）'
                : '打开 Pluma 面板'
          }
          aria-expanded={panelOpen ? 'true' : 'false'}
          aria-controls="pluma-panel-sheet"
          onClick={(ev) => {
            ev.stopPropagation();
            onTogglePanel?.();
          }}
        >
          <Icon name="sparkle" size={20} />
          <span class="pt-entry__label">Pluma</span>
          {panelUpdate && !panelOpen ? (
            <span class="pt-dot pt-dot--primary" aria-label="有新版本" />
          ) : null}
        </button>
      ) : null}
      <button
        class="pt-entry pt-account-more"
        type="button"
        data-popover="accountMore"
        aria-label="更多账号功能"
        aria-haspopup="dialog"
        aria-expanded={openPopover === 'accountMore' ? 'true' : 'false'}
        aria-controls="pt-account-panel"
        onClick={(ev) => onTogglePopover('accountMore', ev.currentTarget)}
      >
        <Icon name="more" size={20} />
      </button>

      {ENTRY_DEFS.map((def) => {
        const showDot =
          (def.id === 'msg' && data.msgUnread === true) ||
          (def.id === 'dynamic' && data.dynamicUnread === true);
        const href = safeHref(data.entries[def.key], FALLBACK_TOPBAR_DATA.entries[def.key]);
        return (
          <a
            key={def.id}
            class="pt-entry"
            data-entry={def.id}
            href={href}
            aria-label={def.label}
            onClick={handleLiveClick(def.id, href)}
            {...hoverProps(def.hover)}
          >
            <Icon name={def.icon} size={20} />
            <span class="pt-entry__label">{def.label}</span>
            {showDot ? (
              <span
                class={def.id === 'dynamic' ? 'pt-dot pt-dot--primary' : 'pt-dot'}
                aria-label="未读"
              />
            ) : null}
          </a>
        );
      })}

      <a
        class="mx-btn mx-btn--tonal mx-btn--sm pt-create"
        data-entry="create"
        href={safeHref(data.entries.create, FALLBACK_TOPBAR_DATA.entries.create)}
        aria-label="创作中心"
      >
        <Icon name="edit" size={16} class="mx-btn__icon" />
        <span class="mx-btn__label pt-create__label">创作中心</span>
      </a>

      <a
        class="pt-submit"
        data-entry="submit"
        href={safeHref(data.entries.submit, FALLBACK_TOPBAR_DATA.entries.submit)}
        aria-label="投稿"
        {...hoverProps('upload')}
      >
        <Icon name="upload" size={16} />
        <span class="pt-submit__label">投稿</span>
      </a>

      <a
        class="pt-avatar"
        data-entry="avatar"
        href={safeHref(data.avatar.href, FALLBACK_TOPBAR_DATA.avatar.href)}
        aria-label="个人空间"
        onClick={handleLiveClick(
          'avatar',
          safeHref(data.avatar.href, FALLBACK_TOPBAR_DATA.avatar.href),
        )}
        {...hoverProps('avatar')}
      >
        {data.avatar.src ? <img src={data.avatar.src} alt="" /> : <Silhouette />}
      </a>
    </div>
  );
}
