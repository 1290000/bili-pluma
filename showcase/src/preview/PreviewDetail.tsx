import type { JSX } from 'preact';
import { Button } from '@ui-kit/Button';
import { Dialog } from '@ui-kit/Dialog';
import { CoverArt } from './CoverArt';
import type { PreviewVideo } from './mock-data';
import { PREVIEW_CHANNELS } from './mock-data';

export interface PreviewDetailProps {
  open: boolean;
  /** 关闭动画期间由父组件保留最后一条视频（内容不提前清空） */
  video: PreviewVideo | null;
  /** Preview 动效开关 → Dialog data-motion + 立即卸载 */
  motion: boolean;
  watchLater: boolean;
  favorite: boolean;
  onClose: () => void;
  onToggleWatchLater: () => void;
  onToggleFavorite: () => void;
}

function channelNameOf(channelId: string): string {
  return PREVIEW_CHANNELS.find((channel) => channel.id === channelId)?.name ?? channelId;
}

function defaultDesc(video: PreviewVideo): string {
  return `这是一条本地模拟视频：围绕「${video.title}」展开的简介，用于验证详情面板的排版与元数据，不连接任何真实接口。`;
}

/**
 * 视频详情（实色 Dialog，width="md"=520；r32 / 内距 24 保持）。
 * 标题全量不截断；元数据按 BasicComponent 节奏（行 minH 44、label 12–13 / value 14–16）；
 * 「稍后再看 / 收藏」两 toggle 带 aria-pressed，撤销由父组件的 Toast 负责。
 */
export function PreviewDetail(props: PreviewDetailProps): JSX.Element {
  const {
    open,
    video,
    motion,
    watchLater,
    favorite,
    onClose,
    onToggleWatchLater,
    onToggleFavorite,
  } = props;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={video ? video.title : '视频详情'}
      width="md"
      testId="preview-detail"
      class="pv-detail"
      motion={motion}
    >
      {video ? (
        <>
          <div class="pv-detail__cover" data-testid="preview-detail-cover">
            <CoverArt video={video} layout="detail" />
          </div>
          <div class="pv-detail__info" data-testid="preview-detail-info">
            <div class="pv-detail__row">
              <span class="pv-detail__k">UP 主</span>
              <span class="pv-detail__v">{video.up}</span>
            </div>
            <div class="pv-detail__row">
              <span class="pv-detail__k">播放</span>
              <span class="pv-detail__v">{video.plays}</span>
            </div>
            <div class="pv-detail__row">
              <span class="pv-detail__k">弹幕</span>
              <span class="pv-detail__v">{video.danmaku}</span>
            </div>
            <div class="pv-detail__row">
              <span class="pv-detail__k">时长</span>
              <span class="pv-detail__v">{video.duration}</span>
            </div>
            <div class="pv-detail__row">
              <span class="pv-detail__k">频道</span>
              <span class="pv-detail__v">{channelNameOf(video.channel)}</span>
            </div>
          </div>
          <p class="pv-detail__desc" data-testid="preview-detail-desc">
            {video.desc ?? defaultDesc(video)}
          </p>
          <div class="pv-detail__actions">
            <Button
              variant={watchLater ? 'tonal' : 'outlined'}
              icon="clock"
              ariaPressed={watchLater}
              testId="pv-detail-watchlater"
              onClick={onToggleWatchLater}
            >
              {watchLater ? '已加入稍后再看' : '稍后再看'}
            </Button>
            <Button
              variant={favorite ? 'tonal' : 'outlined'}
              icon="star"
              ariaPressed={favorite}
              testId="pv-detail-favorite"
              onClick={onToggleFavorite}
            >
              {favorite ? '已收藏' : '收藏'}
            </Button>
          </div>
        </>
      ) : null}
    </Dialog>
  );
}
