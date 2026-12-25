/**
 * Bilibili Preview 模拟数据（只用于 Showcase 的首页模拟区，不连 B 站接口）。
 *
 * 例外声明：本文件是 showcase 中除 design/tokens.css 之外唯一允许出现 hex / rgba 字面量的文件
 * —— 这里保存的是「封面插画 / 舞台壁纸 / 角标」的素材色（图片素材替代物，PRD P0-05 例外），
 * 不是设计令牌；设计令牌一律在 design/tokens.css。
 */
import type { IconName } from '@ui-kit/Icon';
import type { MenuItemDef } from '@ui-kit/Menu';

export interface CoverSpec {
  from: string;
  to: string;
  angle: number;
  motif: 'rings' | 'waves' | 'grid' | 'peaks' | 'orbit' | 'blocks' | 'stripes' | 'dots';
  glyph: string;
}

export type CardLayout = 'grid' | 'wide' | 'compact';

export interface PreviewVideo {
  id: string;
  title: string;
  up: string;
  plays: string;
  danmaku: string;
  duration: string;
  channel: string;
  layout: CardLayout;
  badge?: string;
  /** 详情简介（缺省用模板生成，不连接真实接口） */
  desc?: string | undefined;
  cover: CoverSpec;
}

export interface PreviewChannel {
  id: string;
  name: string;
}

export interface PreviewNavItem {
  id: string;
  label: string;
}

/** 内联 SVG 封面的三条素材色（白系半透明叠色，深浅主题通用）。 */
export const COVER_STROKE = 'rgba(255, 255, 255, 0.55)';
export const COVER_FILL = 'rgba(255, 255, 255, 0.12)';
export const COVER_GLYPH = 'rgba(255, 255, 255, 0.35)';

/** 封面渐变调色板（低饱和、浅色友好、暗色可读）。 */
export const COVER_PALETTE: readonly { from: string; to: string; angle: number }[] = [
  { from: '#6c8ae4', to: '#b8c6f5', angle: 135 },
  { from: '#7cc6b8', to: '#d8efe7', angle: 120 },
  { from: '#e39a7b', to: '#f7d9c4', angle: 140 },
  { from: '#8e7cd8', to: '#d4cbf3', angle: 150 },
  { from: '#5fa8d3', to: '#cbe6f5', angle: 115 },
  { from: '#d98ca6', to: '#f6d3e0', angle: 130 },
  { from: '#7fa86b', to: '#d8eacb', angle: 125 },
  { from: '#c9a25b', to: '#f1e0bc', angle: 145 },
  { from: '#6f8fb0', to: '#d2e1ef', angle: 120 },
];

/** 舞台壁纸：多层柔和渐变（图片素材替代物），浅 / 深各一套。 */
export const WALLPAPER_GRADIENT_LIGHT = [
  'radial-gradient(900px 520px at 12% 8%, #dce9ff 0%, transparent 60%)',
  'radial-gradient(760px 460px at 88% 12%, #ffe7d6 0%, transparent 62%)',
  'radial-gradient(640px 420px at 60% 96%, #dff3e4 0%, transparent 60%)',
  'linear-gradient(160deg, #f7f9fc 0%, #eef2f8 100%)',
].join(', ');

export const WALLPAPER_GRADIENT_DARK = [
  'radial-gradient(900px 520px at 12% 8%, #17263f 0%, transparent 62%)',
  'radial-gradient(760px 460px at 88% 12%, #3a2418 0%, transparent 62%)',
  'radial-gradient(640px 420px at 60% 96%, #142d24 0%, transparent 60%)',
  'linear-gradient(160deg, #0b0d11 0%, #05070a 100%)',
].join(', ');

/** 舞台壁纸 · 纹理：高频 45°/−45° 条纹 + 径向柔光（图片素材替代物；浅 / 深各一套）。 */
export const WALLPAPER_TEXTURE_LIGHT = [
  'repeating-linear-gradient(45deg, rgba(255, 255, 255, 0.55) 0 4px, rgba(255, 255, 255, 0) 4px 8px)',
  'repeating-linear-gradient(-45deg, rgba(0, 0, 0, 0.05) 0 4px, rgba(0, 0, 0, 0) 4px 8px)',
  'radial-gradient(700px 420px at 18% 12%, #e6efff 0%, transparent 62%)',
  'radial-gradient(640px 400px at 84% 88%, #ffe9dd 0%, transparent 60%)',
  'linear-gradient(135deg, #e3e9f2 0%, #f4f6fa 100%)',
].join(', ');

export const WALLPAPER_TEXTURE_DARK = [
  'repeating-linear-gradient(45deg, rgba(255, 255, 255, 0.07) 0 4px, rgba(255, 255, 255, 0) 4px 8px)',
  'repeating-linear-gradient(-45deg, rgba(0, 0, 0, 0.24) 0 4px, rgba(0, 0, 0, 0) 4px 8px)',
  'radial-gradient(720px 440px at 16% 10%, #16263f 0%, transparent 62%)',
  'radial-gradient(680px 420px at 86% 90%, #33201a 0%, transparent 60%)',
  'linear-gradient(150deg, #11151b 0%, #070a0e 100%)',
].join(', ');

/** 站点导航 7 项（R6：第 2 项「分区」为触发按钮，点击打开分区浮层；无番剧导航 / 年报 / 下载客户端）。 */
export const PREVIEW_NAV_ITEMS: readonly PreviewNavItem[] = [
  { id: 'home', label: '首页' },
  { id: 'category', label: '分区' },
  { id: 'live', label: '直播' },
  { id: 'game', label: '游戏中心' },
  { id: 'mall', label: '会员购' },
  { id: 'comic', label: '漫画' },
  { id: 'esports', label: '赛事' },
];

export const PREVIEW_CHANNELS: readonly PreviewChannel[] = [
  { id: 'all', name: '全部' },
  { id: 'animation', name: '动画' },
  { id: 'bangumi', name: '番剧' },
  { id: 'music', name: '音乐' },
  { id: 'dance', name: '舞蹈' },
  { id: 'game', name: '游戏' },
  { id: 'knowledge', name: '知识' },
  { id: 'tech', name: '科技' },
  { id: 'life', name: '生活' },
  { id: 'food', name: '美食' },
  { id: 'film', name: '影视' },
  { id: 'guichu', name: '鬼畜' },
  { id: 'guochuang', name: '国创' },
  { id: 'sports', name: '运动' },
  { id: 'car', name: '汽车' },
  { id: 'animal', name: '动物圈' },
  { id: 'fashion', name: '时尚' },
  { id: 'entertainment', name: '娱乐' },
  { id: 'documentary', name: '纪录片' },
  { id: 'movie', name: '电影' },
  { id: 'tv', name: '电视剧' },
];

/** 快捷入口 6 项（R6：渲染在「分区」浮层的「快捷入口」组；点击仅本地 Toast，无外链）。 */
export interface PreviewQuickLink {
  id: string;
  label: string;
  icon: IconName;
}

export const PREVIEW_QUICK_LINKS: readonly PreviewQuickLink[] = [
  { id: 'column', label: '专栏', icon: 'bookmark' },
  { id: 'activity', label: '活动', icon: 'flag' },
  { id: 'community', label: '社区中心', icon: 'users' },
  { id: 'live', label: '直播', icon: 'tv' },
  { id: 'class', label: '课堂', icon: 'monitor' },
  { id: 'newmusic', label: '新歌热榜', icon: 'music' },
];

/** 搜索建议 · 最近搜索（P1 安全变体：仅 ArrowDown 打开，本地静态）。 */
export const PREVIEW_RECENT_SEARCHES: readonly string[] = ['MIUIX', '浮层', '圆角', '封面'];

export const PREVIEW_USER: { name: string; initial: string } = {
  name: '林间有风',
  initial: 'P',
};

/** 消息 · 本地模拟通知 3 条（回复 / 点赞 / 系统）；无外链，点击只弹 Toast。 */
export interface PreviewNotice {
  id: 'reply' | 'like' | 'system';
  icon: IconName;
  title: string;
  summary: string;
}

export const PREVIEW_NOTICES: readonly PreviewNotice[] = [
  {
    id: 'reply',
    icon: 'message',
    title: '新回复',
    summary: '「木木设计笔记」回复了你的评论',
  },
  { id: 'like', icon: 'heart', title: '收到点赞', summary: '你的评论收到了 12 个赞' },
  { id: 'system', icon: 'bell', title: '系统通知', summary: '周六 20:00 设计系统分享（模拟）' },
];

/** 创作中心菜单项（本地模拟；带第二行说明，不打开真实页面）。 */
export const CREATE_ITEMS: readonly MenuItemDef[] = [
  { id: 'upload', label: '视频投稿', icon: 'upload', description: '本地演示表单' },
  { id: 'works', label: '内容管理', icon: 'folder', description: '草稿与作品' },
  { id: 'stats', label: '创作数据', icon: 'arrow-up', description: '模拟指标' },
];

/** 账号更多菜单项（窄 / 极窄档收纳四个账号入口；tint 菜单）。 */
export const PREVIEW_ACCOUNT_MORE_ITEMS: readonly MenuItemDef[] = [
  { id: 'vip', label: '大会员', icon: 'crown' },
  { id: 'dynamic', label: '动态', icon: 'wind' },
  { id: 'favorites', label: '收藏', icon: 'star' },
  { id: 'history', label: '历史', icon: 'clock' },
];

/** 频道（不含「全部」）：分区浮层网格数据源 / 投稿表单的分区选项 / 草稿分区名（20 项）。 */
export const PREVIEW_CATEGORIES: readonly PreviewChannel[] = PREVIEW_CHANNELS.filter(
  (channel) => channel.id !== 'all',
);

/** 动态 · 模拟关注 UP 主更新 4 条（只存 videoId 引用，标题与详情/卡片同源）。 */
export interface PreviewDynamicItem {
  id: string;
  up: string;
  time: string;
  action: string;
  videoId: string;
}

export const PREVIEW_DYNAMIC: readonly PreviewDynamicItem[] = [
  { id: 'd1', up: '木木设计笔记', time: '2 小时前', action: '发布了', videoId: 'v02' },
  { id: 'd2', up: '动效研究所', time: '5 小时前', action: '发布了', videoId: 'v06' },
  { id: 'd3', up: '蓝屏工坊', time: '昨天 20:14', action: '发布了', videoId: 'v08' },
  { id: 'd4', up: '像素工坊', time: '昨天 09:02', action: '投稿了', videoId: 'v05' },
];

/** 已关注的 UP 主视频 id（由 PREVIEW_DYNAMIC 派生，唯一真相源：v02 / v05 / v06 / v08）。 */
export const PREVIEW_FOLLOWED_IDS: ReadonlySet<string> = new Set(
  PREVIEW_DYNAMIC.map((item) => item.videoId),
);

/** 历史种子（会话初始观看记录；顺序即展示顺序：今天组在前、昨天组在后）。 */
export interface PreviewHistorySeedItem {
  videoId: string;
  day: 'today' | 'yesterday';
  progress: number;
}

export const PREVIEW_HISTORY_SEED: readonly PreviewHistorySeedItem[] = [
  { videoId: 'v02', day: 'today', progress: 42 },
  { videoId: 'v05', day: 'today', progress: 100 },
  { videoId: 'v06', day: 'yesterday', progress: 65 },
  { videoId: 'v09', day: 'yesterday', progress: 100 },
];

/** 收藏种子（会话初始收藏夹；头像计数与收藏面板初值同源）。 */
export const PREVIEW_FAVORITES_SEED: readonly string[] = ['v02', 'v06'];

/** 大会员（本地模拟状态：已开通 / 成长值 120 / 未签到 / 3 条演示权益）。 */
export interface PreviewMemberBenefit {
  id: string;
  icon: IconName;
  label: string;
}

export const PREVIEW_MEMBER: {
  status: 'active';
  growth: number;
  checkedIn: boolean;
  expires: string;
  benefits: readonly PreviewMemberBenefit[];
} = {
  status: 'active',
  growth: 120,
  checkedIn: false,
  expires: '2027-06-30',
  benefits: [
    { id: '1080p', icon: 'play', label: '1080P+ 高码率（演示）' },
    { id: 'dress', icon: 'sparkle', label: '专享装扮（演示）' },
    { id: 'early', icon: 'eye', label: '新番抢先看（演示）' },
  ],
};

/** 内容管理 · 已发布作品（静态模拟；草稿来自会话 drafts）。 */
export interface PreviewWork {
  id: string;
  title: string;
  plays: string;
  danmaku: string;
}

export const PREVIEW_WORKS: readonly PreviewWork[] = [
  { id: 'work-1', title: '用组件库重建一个设置页·上', plays: '1.2 万', danmaku: '86' },
  { id: 'work-2', title: '十个浮层细节：焦点、ESC 与锚定', plays: '8632', danmaku: '41' },
  { id: 'work-3', title: '纯 CSS 封面的八种画法', plays: '4521', danmaku: '27' },
];

/** 创作数据 · 近 7 天模拟指标（不来自真实账号）。 */
export const PREVIEW_STATS: { plays: string; danmaku: string; fans: string } = {
  plays: '12.8 万',
  danmaku: '1,204',
  fans: '3,482',
};

function cover(index: number, spec: Omit<CoverSpec, 'from' | 'to' | 'angle'>): CoverSpec {
  const palette = COVER_PALETTE[index % COVER_PALETTE.length] ?? {
    from: '#6c8ae4',
    to: '#b8c6f5',
    angle: 135,
  };
  return { from: palette.from, to: palette.to, angle: palette.angle, ...spec };
}

/** 9 条模拟视频：1 wide + 6 grid + 2 compact（标题 / UP 主均为虚构）。 */
export const PREVIEW_VIDEOS: readonly PreviewVideo[] = [
  {
    id: 'v01',
    layout: 'wide',
    title: '用组件库重建一个「澎湃 OS」式设置页：从圆角到层级',
    up: '星海实验室',
    plays: '128.4万',
    danmaku: '3421',
    duration: '18:42',
    channel: 'tech',
    badge: '精选',
    cover: cover(0, { motif: 'rings', glyph: 'OS' }),
  },
  {
    id: 'v02',
    layout: 'grid',
    title: '15 分钟看懂 MIUIX 的连续圆角与色调层次',
    up: '木木设计笔记',
    plays: '46.2万',
    danmaku: '812',
    duration: '15:06',
    channel: 'knowledge',
    cover: cover(1, { motif: 'waves', glyph: 'UI' }),
  },
  {
    id: 'v03',
    layout: 'grid',
    title:
      '桌面端浮层的正确打开方式：焦点、ESC、锚定翻转与 focus-visible 的 10 个细节（附 MIUIX 对照）',
    up: '前端小站',
    plays: '23.9万',
    danmaku: '401',
    duration: '09:51',
    channel: 'tech',
    cover: cover(2, { motif: 'grid', glyph: 'FX' }),
  },
  {
    id: 'v04',
    layout: 'grid',
    title: '给旧网页做一次「浅色→深色」全量改造',
    up: '夜航代码',
    plays: '87.1万',
    danmaku: '1508',
    duration: '12:36',
    channel: 'tech',
    cover: cover(3, { motif: 'blocks', glyph: 'DM' }),
  },
  {
    id: 'v05',
    layout: 'grid',
    title: '用纯 CSS 画 8 种封面：不用一张图片',
    up: '像素工坊',
    plays: '65.5万',
    danmaku: '977',
    duration: '08:20',
    channel: 'animation',
    cover: cover(4, { motif: 'peaks', glyph: 'CSS' }),
  },
  {
    id: 'v06',
    layout: 'grid',
    title: '轨道与弹簧：网页动效里的「轻、短、跟手」',
    up: '动效研究所',
    plays: '19.8万',
    danmaku: '266',
    duration: '06:44',
    channel: 'knowledge',
    cover: cover(5, { motif: 'orbit', glyph: '60' }),
  },
  {
    id: 'v07',
    layout: 'grid',
    title: '4K 风景混剪：城市苏醒前的 30 分钟',
    up: '晨雾摄影·城市苏醒观察室与夜行记录组',
    plays: '152.3万',
    danmaku: '2890',
    duration: '21:17',
    channel: 'life',
    badge: '热门',
    cover: cover(6, { motif: 'stripes', glyph: '4K' }),
  },
  {
    id: 'v08',
    layout: 'compact',
    title: '独立游戏开发日志 #12：把 UI 全换成了卡带风',
    up: '蓝屏工坊',
    plays: '33.7万',
    danmaku: '512',
    duration: '10:05',
    channel: 'game',
    cover: cover(7, { motif: 'dots', glyph: 'UI' }),
  },
  {
    id: 'v09',
    layout: 'compact',
    title: '每周音乐现场：雨夜 Lo-Fi 90 分钟',
    up: '深夜电台',
    plays: '58.9万',
    danmaku: '1204',
    duration: '30:12',
    channel: 'music',
    cover: cover(8, { motif: 'waves', glyph: 'FM' }),
  },
];
