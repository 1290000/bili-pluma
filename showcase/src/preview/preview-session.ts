/**
 * Preview 会话态（不持久化；刷新 / 换区即清）与纯函数派生。
 * 状态提升到 BilibiliPreview 的 useState；本文件无 store 单例。
 * R6：删除旧内容模式与头图关闭会话态；新增 homeDefault（默认组选中态，纯选择态、不参与过滤）。
 */
import type { PreviewVideo } from './mock-data';
import { PREVIEW_FAVORITES_SEED, PREVIEW_HISTORY_SEED, PREVIEW_MEMBER } from './mock-data';

export type DemoState = 'ready' | 'loading' | 'empty' | 'error';
export type WallpaperKind = 'gradient' | 'texture';
export type ContentState = 'ready' | 'loading' | 'empty' | 'error';
/** 默认组选中态（R6）：'hot' 热门 / 'all' 全部 —— 纯选择态，不参与过滤（不持久化）。 */
export type PreviewHomeDefault = 'hot' | 'all';

/** 观看历史一条（progress 0–100；day 决定「今天 / 昨天」分组，数组序即组内展示序）。 */
export interface PreviewHistoryItem {
  videoId: string;
  day: 'today' | 'yesterday';
  progress: number;
}

/** 大会员模拟状态（成长值 + 今日签到）。 */
export interface PreviewMembershipState {
  growth: number;
  checkedIn: boolean;
}

/** 本地模拟草稿（视频投稿表单提交后生成；不读写真实文件）。 */
export interface PreviewDraft {
  id: string;
  title: string;
  desc: string;
  category: string;
  createdAt: number;
  status: 'draft';
}

export interface PreviewSessionState {
  query: string;
  activeChannel: string;
  activeNav: string;
  /** R6：默认组选择态（仅驱动分区浮层的「热门 / 全部」选中态；不参与过滤） */
  homeDefault: PreviewHomeDefault;
  /** 换一换轮换种子（0 = 原序；仅重排 grid / compact 渲染序，不改 count / testid） */
  shuffleSeed: number;
  watchLater: ReadonlySet<string>;
  favorites: ReadonlySet<string>;
  history: readonly PreviewHistoryItem[];
  membership: PreviewMembershipState;
  drafts: readonly PreviewDraft[];
  /** 演示条选择 */
  demoState: DemoState;
  /** 频道切换 320ms 过渡 */
  channelLoading: boolean;
  wallpaper: WallpaperKind;
  detailId: string | null;
  immersive: boolean;
}

export const PREVIEW_CHANNEL_LOADING_MS = 320;

export function createPreviewSession(): PreviewSessionState {
  return {
    query: '',
    activeChannel: 'all',
    activeNav: 'home',
    homeDefault: 'hot',
    shuffleSeed: 0,
    watchLater: new Set<string>(),
    favorites: new Set<string>(PREVIEW_FAVORITES_SEED),
    history: PREVIEW_HISTORY_SEED.map((item) => ({ ...item })),
    membership: { growth: PREVIEW_MEMBER.growth, checkedIn: PREVIEW_MEMBER.checkedIn },
    drafts: [],
    demoState: 'ready',
    channelLoading: false,
    wallpaper: 'gradient',
    detailId: null,
    immersive: false,
  };
}

/**
 * 打开详情时写入观看历史：已有 → 保留进度并移到「今天」首位；没有 → 新插入今天首位、progress 0。
 */
export function upsertHistory(
  history: readonly PreviewHistoryItem[],
  videoId: string,
): PreviewHistoryItem[] {
  const existing = history.find((item) => item.videoId === videoId);
  const rest = history.filter((item) => item.videoId !== videoId);
  return [{ videoId, day: 'today', progress: existing ? existing.progress : 0 }, ...rest];
}

export interface HistoryGroups {
  today: PreviewHistoryItem[];
  yesterday: PreviewHistoryItem[];
}

/** 只做 filter（不改序）：today / yesterday 组内保持数组序。 */
export function groupHistory(history: readonly PreviewHistoryItem[]): HistoryGroups {
  return {
    today: history.filter((item) => item.day === 'today'),
    yesterday: history.filter((item) => item.day === 'yesterday'),
  };
}

/** 进度文案：>=100「已看完」；1–99「看到 n%」；0「刚开始看」。 */
export function historyProgressLabel(progress: number): string {
  if (progress >= 100) return '已看完';
  if (progress > 0) return `看到 ${Math.round(progress)}%`;
  return '刚开始看';
}

/**
 * 标题 / UP 主子串匹配（大小写不敏感）AND 频道过滤；保持 mock 顺序。
 * R6：无 dynamic 模式过滤（「动态」内容模式已删除；账号动态面板仍保留）。
 */
export function filterVideos(
  videos: readonly PreviewVideo[],
  query: string,
  channelId: string,
): PreviewVideo[] {
  const q = query.trim().toLowerCase();
  return videos.filter((video) => {
    if (channelId !== 'all' && video.channel !== channelId) return false;
    if (q === '') return true;
    return video.title.toLowerCase().includes(q) || video.up.toLowerCase().includes(q);
  });
}

/** 优先级：error（demo=error）> loading（demo=loading || channelLoading）> empty > ready。 */
export function resolveContentState(
  session: PreviewSessionState,
  resultCount: number,
): ContentState {
  if (session.demoState === 'error') return 'error';
  if (session.demoState === 'loading' || session.channelLoading) return 'loading';
  if (session.demoState === 'empty' || resultCount === 0) return 'empty';
  return 'ready';
}

/**
 * 「共 N 条 [· 频道「X」] [· 搜索「q」」」（「全部」频道不追加频道段；空白搜索不追加搜索段）。
 * R6：不再追加动态段（动态内容模式已删除）。
 */
export function formatCountText(n: number, channelName: string | null, query: string): string {
  const parts = [`共 ${n} 条`];
  if (channelName !== null && channelName !== '全部') parts.push(`频道「${channelName}」`);
  const trimmed = query.trim();
  if (trimmed !== '') parts.push(`搜索「${trimmed}」`);
  return parts.join(' · ');
}

/**
 * 换一换：按 seed 循环左移（seed=0 原序）。
 * len ≤ 1 直接返回副本；负数 seed 也落在 [0, len) 内。
 */
export function rotateVideos<T>(list: readonly T[], seed: number): T[] {
  const len = list.length;
  if (len <= 1) return [...list];
  const k = ((seed % len) + len) % len;
  return list.map((_, index) => list[(index + k) % len] as T);
}
