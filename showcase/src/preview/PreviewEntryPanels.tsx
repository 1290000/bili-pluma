import type { ComponentChildren, JSX } from 'preact';
import { Button } from '@ui-kit/Button';
import { Icon } from '@ui-kit/Icon';
import type { IconName } from '@ui-kit/Icon';
import { CoverArt } from './CoverArt';
import type { PreviewVideo } from './mock-data';
import { PREVIEW_DYNAMIC, PREVIEW_MEMBER, PREVIEW_VIDEOS } from './mock-data';
import type { PreviewHistoryItem, PreviewMembershipState } from './preview-session';
import { groupHistory, historyProgressLabel } from './preview-session';

/** 统一面板头部（标题行 + 副行；副行可带 testid / aria-live 子节点）。 */
export interface PanelHeadProps {
  title: string;
  /** 标题左侧图标（如大会员 crown） */
  icon?: IconName | undefined;
  /** 图标附加类（如 pv-panel__crown → warning 色） */
  iconClass?: string | undefined;
  /** 标题右侧小徽标（如「模拟」/「模拟数据」） */
  badge?: string | undefined;
  /** 副行内容 */
  sub: ComponentChildren;
  subTestId?: string | undefined;
}

export function PanelHead(props: PanelHeadProps): JSX.Element {
  const { title, icon, iconClass, badge, sub, subTestId } = props;
  return (
    <div class="pv-panel__head">
      <div class="pv-panel__heading">
        <h2 class="pv-panel__title">
          {icon ? <Icon name={icon} size={18} class={iconClass} /> : null}
          <span>{title}</span>
          {badge ? <span class="pv-panel__badge">{badge}</span> : null}
        </h2>
        <p class="pv-panel__sub" data-testid={subTestId}>
          {sub}
        </p>
      </div>
    </div>
  );
}

/** 统一空态（图标 28 + 标题 + 说明 + 按钮行）。 */
export interface PanelEmptyProps {
  testId: string;
  icon: IconName;
  title: string;
  description: string;
  children?: ComponentChildren;
}

export function PanelEmpty(props: PanelEmptyProps): JSX.Element {
  const { testId, icon, title, description, children } = props;
  return (
    <div class="pv-panel__empty" data-testid={testId}>
      <Icon name={icon} size={28} class="pv-panel__empty-icon" />
      <p class="pv-panel__empty-title">{title}</p>
      <p class="pv-panel__empty-desc">{description}</p>
      {children ? <div class="pv-panel__empty-actions">{children}</div> : null}
    </div>
  );
}

export interface VipPanelProps {
  membership: PreviewMembershipState;
  onCheckIn(): void;
  onNoticeToast(message: string): void;
}

/**
 * 大会员面板（紧凑 Popover · glass 280）：模拟状态 + 成长值 + 3 条演示权益 +
 * 每日签到（一次性 +5 成长值）/ 续费（仅演示 Toast，不触发支付）。
 */
export function VipPanel(props: VipPanelProps): JSX.Element {
  const { membership, onCheckIn, onNoticeToast } = props;
  return (
    <div class="pv-panel">
      <PanelHead
        title="大会员"
        icon="crown"
        iconClass="pv-panel__crown"
        badge="模拟"
        sub={`已开通（模拟）· 有效期至 ${PREVIEW_MEMBER.expires}（模拟数据）`}
        subTestId="preview-vip-status"
      />
      <div class="pv-panel__body">
        <div class="pv-vip__growth">
          <span class="pv-vip__growth-label">成长值</span>
          <span class="pv-vip__growth-value" data-testid="preview-vip-growth">
            {membership.growth}
          </span>
        </div>
        {PREVIEW_MEMBER.benefits.map((benefit) => (
          <div
            class="pv-vip__benefit"
            key={benefit.id}
            data-testid={`preview-vip-benefit-${benefit.id}`}
          >
            <Icon name={benefit.icon} size={16} />
            <span>{benefit.label}</span>
          </div>
        ))}
        <div class="pv-vip__actions">
          <Button
            variant="tonal"
            size="sm"
            fullWidth
            testId="preview-vip-checkin"
            disabled={membership.checkedIn}
            onClick={onCheckIn}
          >
            {membership.checkedIn ? '今日已签到' : '每日签到 +5 成长值'}
          </Button>
          <Button
            variant="text"
            size="sm"
            fullWidth
            testId="preview-vip-renew"
            onClick={() => onNoticeToast('模拟：续费入口（不触发真实支付）')}
          >
            续费（演示）
          </Button>
        </div>
      </div>
      <p class="pv-panel__foot">本地演示 · 模拟状态，不连接 Bilibili、不触发支付</p>
    </div>
  );
}

export interface FavoritesPanelProps {
  /** 当前会话收藏集（单源：与详情 aria-pressed / 头像计数同源） */
  favorites: ReadonlySet<string>;
  onOpenDetail(video: PreviewVideo): void;
  onToggleFavorite(video: PreviewVideo): void;
  onShowAll(): void;
  onClose(): void;
}

/**
 * 收藏面板（限高 Popover · glass 340）：按 Set 迭代序渲染收藏视频行；
 * 行点击 → 详情（先还焦点给入口按钮再关面板）；行尾「取消收藏」→ 同一 toggleFavorite（6s 撤销 Toast）；
 * 取消后焦点迁移到下一行主按钮 / 空态主按钮（rAF）；清空 → 空态（去首页看看 / 关闭）。
 */
export function FavoritesPanel(props: FavoritesPanelProps): JSX.Element {
  const { favorites, onOpenDetail, onToggleFavorite, onShowAll, onClose } = props;
  const videos: PreviewVideo[] = [];
  for (const id of favorites) {
    const video = PREVIEW_VIDEOS.find((item) => item.id === id);
    if (video) videos.push(video);
  }

  const handleUnfav = (video: PreviewVideo, index: number): void => {
    onToggleFavorite(video);
    // 删除后焦点转移：下一行主按钮 → 上一行 → 空态主按钮（等状态提交渲染后的下一帧）
    window.requestAnimationFrame(() => {
      const root = document.querySelector('[data-testid="preview-favorites-panel"]');
      if (!root) return;
      const mains = Array.from(
        root.querySelectorAll<HTMLElement>('[data-testid^="preview-favorites-item-"]'),
      );
      const target =
        mains[Math.min(index, mains.length - 1)] ??
        root.querySelector<HTMLElement>('[data-testid="preview-favorites-empty-go"]');
      target?.focus({ preventScroll: true });
    });
  };

  return (
    <div class="pv-panel">
      <PanelHead
        title="收藏夹"
        sub={
          <>
            默认收藏夹 ·{' '}
            <span data-testid="preview-fav-count" aria-live="polite">
              {favorites.size}
            </span>
          </>
        }
      />
      {videos.length === 0 ? (
        <PanelEmpty
          testId="preview-favorites-empty"
          icon="star"
          title="还没有收藏视频"
          description="在视频详情点「收藏」即可加入（本地模拟）"
        >
          <Button
            variant="tonal"
            size="sm"
            testId="preview-favorites-empty-go"
            onClick={() => {
              onShowAll();
              onClose();
            }}
          >
            去首页看看
          </Button>
          <Button variant="text" size="sm" testId="preview-favorites-empty-close" onClick={onClose}>
            关闭
          </Button>
        </PanelEmpty>
      ) : (
        <div class="pv-panel__body">
          <ul class="pv-panel__list" aria-label="收藏列表">
            {videos.map((video, index) => (
              <li class="pv-panel__row" key={video.id}>
                <button
                  type="button"
                  class="pv-panel__main"
                  data-testid={`preview-favorites-item-${video.id}`}
                  onClick={() => onOpenDetail(video)}
                >
                  <CoverArt video={video} layout="thumb" />
                  <span class="pv-panel__text">
                    <span class="pv-panel__row-title">{video.title}</span>
                    <span class="pv-panel__meta">
                      {video.up} · {video.duration}
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  class="pv-panel__row-action"
                  aria-label={`取消收藏：${video.title}`}
                  data-testid={`preview-favorites-unfav-${video.id}`}
                  onClick={() => handleUnfav(video, index)}
                >
                  <Icon name="close" size={18} />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p class="pv-panel__foot">本地演示 · 模拟数据，不连接 Bilibili</p>
    </div>
  );
}

export interface DynamicPanelProps {
  onOpenDetail(video: PreviewVideo): void;
}

/**
 * 动态面板（限高 Popover · glass 340）：模拟关注 UP 主更新 4 条（`PREVIEW_DYNAMIC`）。
 * 标题不重复存：渲染时引用 `PREVIEW_VIDEOS` 拼 `{action}《{title}》`，与详情/卡片同源；无删除、无空态。
 * 行点击 → 详情（由父级 openDetailFromPanel 负责两层定序与焦点）。
 */
export function DynamicPanel(props: DynamicPanelProps): JSX.Element {
  const { onOpenDetail } = props;
  return (
    <div class="pv-panel">
      <PanelHead title="动态" sub="关注的 UP 主更新 · 模拟数据" />
      <div class="pv-panel__body">
        <ul class="pv-panel__list" aria-label="动态列表">
          {PREVIEW_DYNAMIC.map((item) => {
            const video = PREVIEW_VIDEOS.find((entry) => entry.id === item.videoId);
            if (!video) return null;
            return (
              <li class="pv-panel__row" key={item.id}>
                <button
                  type="button"
                  class="pv-panel__main"
                  data-testid={`preview-dynamic-item-${item.id}`}
                  onClick={() => onOpenDetail(video)}
                >
                  <span class="pv-panel__avatar" aria-hidden="true">
                    {item.up.slice(0, 1)}
                  </span>
                  <span class="pv-panel__text">
                    <span class="pv-panel__meta">
                      {item.up} · {item.time}
                    </span>
                    <span class="pv-panel__row-title">
                      {item.action}《{video.title}》
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
      <p class="pv-panel__foot">本地演示 · 模拟数据，不连接 Bilibili</p>
    </div>
  );
}

export interface HistoryPanelProps {
  /** 会话观看历史（数组序 = 展示序：今天在前、昨天在后） */
  history: readonly PreviewHistoryItem[];
  onOpenDetail(video: PreviewVideo): void;
  onRemoveHistory(videoId: string): void;
  onClearHistory(): void;
  onShowAll(): void;
  onClose(): void;
}

/**
 * 历史面板（限高 Popover · glass 340）：「今天 / 昨天」分组（空组不渲染）+ 进度条（4px）+ 进度文案
 * （刚开始看 / 看到 n% / 已看完）；行主按钮 → 详情；行尾删除 → 面板保持打开 + 焦点迁移到下一行主按钮 /
 * 上一行 / 空态主按钮（rAF）；非空时列表后有「清空（演示）」；两组合计 0 → 空态（去首页看看 / 关闭）。
 */
export function HistoryPanel(props: HistoryPanelProps): JSX.Element {
  const { history, onOpenDetail, onRemoveHistory, onClearHistory, onShowAll, onClose } = props;
  const groups = groupHistory(history);
  const flatItems: PreviewHistoryItem[] = [...groups.today, ...groups.yesterday];
  const total = flatItems.length;

  const handleDelete = (videoId: string, flatIndex: number): void => {
    onRemoveHistory(videoId);
    // 删除后焦点转移（rAF）：原位置的下一行主按钮 → 上一行 → 空态「去首页看看」
    window.requestAnimationFrame(() => {
      const root = document.querySelector('[data-testid="preview-history-panel"]');
      if (!root) return;
      const mains = Array.from(
        root.querySelectorAll<HTMLElement>('[data-testid^="preview-history-open-"]'),
      );
      const target =
        mains[Math.min(flatIndex, mains.length - 1)] ??
        root.querySelector<HTMLElement>('[data-testid="preview-history-empty-go"]');
      target?.focus({ preventScroll: true });
    });
  };

  const handleClear = (): void => {
    onClearHistory();
    // 清空后列表卸载（按钮随之消失）→ 焦点交给空态主按钮
    window.requestAnimationFrame(() => {
      document
        .querySelector<HTMLElement>('[data-testid="preview-history-empty-go"]')
        ?.focus({ preventScroll: true });
    });
  };

  const renderRow = (item: PreviewHistoryItem): JSX.Element | null => {
    const video = PREVIEW_VIDEOS.find((entry) => entry.id === item.videoId);
    if (!video) return null;
    const flatIndex = flatItems.indexOf(item);
    const clamped = Math.max(0, Math.min(100, item.progress));
    return (
      <li
        class="pv-panel__row"
        key={item.videoId}
        data-testid={`preview-history-item-${item.videoId}`}
      >
        <button
          type="button"
          class="pv-panel__main"
          data-testid={`preview-history-open-${item.videoId}`}
          onClick={() => onOpenDetail(video)}
        >
          <CoverArt video={video} layout="thumb" />
          <span class="pv-panel__text">
            <span class="pv-panel__row-title">{video.title}</span>
            <span class="pv-panel__meta">
              {video.up} · {historyProgressLabel(item.progress)}
            </span>
            <span
              class="pv-progress"
              data-testid={`preview-history-progress-${item.videoId}`}
              aria-hidden="true"
            >
              <span class="pv-progress__fill" style={{ width: `${clamped}%` }} />
            </span>
          </span>
        </button>
        <button
          type="button"
          class="pv-panel__row-action"
          aria-label={`从历史中删除：${video.title}`}
          data-testid={`preview-history-delete-${item.videoId}`}
          onClick={() => handleDelete(item.videoId, flatIndex)}
        >
          <Icon name="trash" size={18} />
        </button>
      </li>
    );
  };

  return (
    <div class="pv-panel">
      <PanelHead title="历史" sub="今天 / 昨天 · 模拟观看记录" />
      {total === 0 ? (
        <PanelEmpty
          testId="preview-history-empty"
          icon="clock"
          title="暂无观看历史"
          description="打开任意视频详情后，会记录在这里（本地模拟）"
        >
          <Button
            variant="tonal"
            size="sm"
            testId="preview-history-empty-go"
            onClick={() => {
              onShowAll();
              onClose();
            }}
          >
            去首页看看
          </Button>
          <Button variant="text" size="sm" testId="preview-history-empty-close" onClick={onClose}>
            关闭
          </Button>
        </PanelEmpty>
      ) : (
        <div class="pv-panel__body">
          {groups.today.length > 0 ? (
            <section
              class="pv-history__group"
              data-testid="preview-history-group-today"
              role="group"
              aria-label="今天"
            >
              <h3 class="pv-history__group-title">今天</h3>
              <ul class="pv-panel__list" aria-label="今天">
                {groups.today.map(renderRow)}
              </ul>
            </section>
          ) : null}
          {groups.yesterday.length > 0 ? (
            <section
              class="pv-history__group"
              data-testid="preview-history-group-yesterday"
              role="group"
              aria-label="昨天"
            >
              <h3 class="pv-history__group-title">昨天</h3>
              <ul class="pv-panel__list" aria-label="昨天">
                {groups.yesterday.map(renderRow)}
              </ul>
            </section>
          ) : null}
          <div class="pv-panel__actions">
            <Button variant="text" size="sm" testId="preview-history-clear" onClick={handleClear}>
              清空（演示）
            </Button>
          </div>
        </div>
      )}
      <p class="pv-panel__foot">本地演示 · 模拟数据，不连接 Bilibili</p>
    </div>
  );
}
