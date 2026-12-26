/**
 * 入口 hover 浮层的数据模型（纯类型 + 常量 + 空模型判定；无 DOM、无 preact 依赖）。
 *
 * 数据来自原 B站 header 隐藏的 `.v-popover` 节点（`hover-extract.ts` 读 DOM）——
 * 这里只定义「读出来长什么样」，供 `hover-renderers.tsx` 渲染。
 */

/** 10 个有原站 hover 浮层的入口（实测，见 `.tmp/home-beautify-v3/PLAN.md` §6.1） */
export type HoverKey =
  'game' | 'manga' | 'match' | 'vip' | 'msg' | 'dynamic' | 'fav' | 'history' | 'upload' | 'avatar';

export const HOVER_KEYS: readonly HoverKey[] = [
  'game',
  'manga',
  'match',
  'vip',
  'msg',
  'dynamic',
  'fav',
  'history',
  'upload',
  'avatar',
];

/** 入口中文名（浮层 `aria-label` / 降级日志用） */
export const HOVER_LABELS: Record<HoverKey, string> = {
  game: '游戏中心',
  manga: '漫画',
  match: '赛事',
  vip: '大会员',
  msg: '消息',
  dynamic: '动态',
  fav: '收藏',
  history: '历史',
  upload: '投稿',
  avatar: '个人中心',
};

export interface HoverLink {
  text: string;
  href: string;
}

/**
 * 浮层内的「原站动作」：点击后由 `hover-proxy.triggerHoverAction` 向**隐藏的原站 `.v-popover`**
 * 里对应节点派发 click（复用 B站 自己的逻辑，不新增接口）：
 * - `historyTab`：历史浮层 tab（视频 / 直播 / 专栏）→ 切换内容后重新提取；
 * - `favFolder`：收藏浮层文件夹 tab → 切换文件夹后重新提取；
 * - `matchSubscribe`：赛事「精彩预告」的订阅按钮 → 切换订阅状态；
 * - `avatarAction`：头像浮层无 href 的操作项（推荐服务 / 主题切换 / 退出登录）。
 */
export type HoverAction =
  | { type: 'historyTab'; index: number }
  | { type: 'favFolder'; index: number }
  | { type: 'matchSubscribe'; index: number }
  | { type: 'avatarAction'; index: number };

export interface HoverBanner {
  title: string;
  href: string;
  img?: string | undefined;
}

export interface HoverBannerItem {
  name: string;
  href: string;
  img?: string | undefined;
  /** 榜单序号（漫画人气榜 / 赛事热门序号） */
  index?: string | undefined;
  /** 时间等副文（赛事精彩预告 `12-25 16:00`） */
  meta?: string | undefined;
  /** 可点击的原站动作（赛事「订阅」按钮） */
  action?: HoverAction | undefined;
  actionText?: string | undefined;
  actionDone?: boolean | undefined;
}

export interface HoverGroup {
  title: string;
  items: HoverBannerItem[];
}

export interface HoverFeedItem {
  avatar?: string | undefined;
  name?: string | undefined;
  title: string;
  time?: string | undefined;
  href: string;
  /** 右侧封面缩略图（动态条目实测 `.header-dynamic__box--right .cover img`） */
  cover?: string | undefined;
}

export interface HoverLiveItem {
  name: string;
  href: string;
  avatar?: string | undefined;
}

export interface HoverHistoryItem {
  duration?: string | undefined;
  title: string;
  up?: string | undefined;
  time?: string | undefined;
  href: string;
  cover?: string | undefined;
  /** 播放进度百分比（0–100，来自 `.header-history-video__progress--inner` 的 inline width） */
  progress?: number | undefined;
  /** 日期分组（今天 / 昨天…） */
  date?: string | undefined;
}

export interface HoverFolder {
  name: string;
  count?: string | undefined;
  active?: boolean | undefined;
  /** 点击切到该文件夹的原站动作（index = 在 `.tab-item`（不含「全部收藏夹」）里的序号） */
  action?: HoverAction | undefined;
}

export interface HoverFavItem {
  duration?: string | undefined;
  title: string;
  href: string;
  cover?: string | undefined;
  author?: string | undefined;
}

export interface HoverPrivilege {
  label: string;
  href?: string | undefined;
}

export interface HoverStat {
  label: string;
  value: string;
}

export interface HoverAccountAction {
  text: string;
  action: HoverAction;
  danger?: boolean | undefined;
}

export type HoverPanelModel =
  | { kind: 'linkList'; items: HoverLink[] }
  | {
      kind: 'bannerList';
      banners: HoverBanner[];
      listTitle?: string | undefined;
      list: HoverBannerItem[];
      /** 赛事等右侧多分组（热门赛事 / 精彩预告）；存在时渲染器走分组布局 */
      groups?: HoverGroup[] | undefined;
    }
  | {
      kind: 'feedList';
      tabs?: string[] | undefined;
      items: HoverFeedItem[];
      header?:
        | {
            title: string;
            titleHref?: string | undefined;
            moreText?: string | undefined;
            moreHref?: string | undefined;
          }
        | undefined;
      live?: HoverLiveItem[] | undefined;
      sectionTip?: string | undefined;
    }
  | {
      kind: 'historyList';
      tabs: string[];
      items: HoverHistoryItem[];
      activeTab?: number | undefined;
      /** 切换 tab 后等原站异步内容期间的过渡态（高亮已切、旧条目置灰） */
      loading?: boolean | undefined;
    }
  | {
      kind: 'favPanel';
      folders: HoverFolder[];
      items: HoverFavItem[];
      allHref?: string | undefined;
      allText?: string | undefined;
      /** 切换收藏夹后等原站异步内容期间的过渡态（高亮已切、旧条目置灰 / 有缓存则直接展示） */
      loading?: boolean | undefined;
    }
  | {
      kind: 'vipPanel';
      privileges: HoverPrivilege[];
      statusText?: string | undefined;
      links: HoverLink[];
    }
  | {
      kind: 'accountPanel';
      name?: string | undefined;
      badge?: string | undefined;
      stats: HoverStat[];
      links: HoverLink[];
      actions?: HoverAccountAction[] | undefined;
      avatar?: string | undefined;
    };

export type HoverPanelKind = HoverPanelModel['kind'];

/** 空模型判定：没有任何可渲染内容 → 调用方不打开浮层 */
export function isEmptyHoverModel(model: HoverPanelModel | null | undefined): boolean {
  if (!model) return true;
  switch (model.kind) {
    case 'linkList':
      return model.items.length === 0;
    case 'bannerList':
      return (
        model.banners.length === 0 &&
        model.list.length === 0 &&
        !(model.groups ?? []).some((group) => group.items.length > 0)
      );
    case 'feedList':
      // v3.1：动态浮层先渲染「正在直播」头部 + 直播 UP 列表、随后才填动态条目 →
      // 有 header / live 也算非空（避免在条目未到时被 generic linkList 抢先放行）
      return model.items.length === 0 && !model.header && (model.live ?? []).length === 0;
    case 'historyList':
      return model.items.length === 0;
    case 'favPanel':
      return model.folders.length === 0 && model.items.length === 0;
    case 'vipPanel':
      return model.privileges.length === 0 && model.links.length === 0 && !model.statusText;
    case 'accountPanel':
      return (
        !model.name &&
        !model.badge &&
        model.stats.length === 0 &&
        model.links.length === 0 &&
        (model.actions ?? []).length === 0
      );
    default:
      return true;
  }
}

/**
 * 按入口的「就绪」阈值（P6 修复轮 2）：
 * B站 的 v-popover 是分段渲染的（早期可能只有 1 条动态 / 只有文件夹没有视频），
 * 仅「非空」不足以判定就绪 → 轮询到满足下表才算完整，避免首帧只取到部分内容且模型不刷新。
 *
 * | 入口 | 就绪判据 |
 * | --- | --- |
 * | dynamic | `items.length >= 2` |
 * | fav | `folders.length > 0 && items.length > 0` |
 * | history | `tabs.length > 0 && items.length > 0` |
 * | match / game / manga | `list.length > 0 \|\| banners.length > 0` |
 * | avatar | `stats.length >= 5`（硬币 / B币 / 关注 / 粉丝 / 动态齐全；原站异步填数，过早放行会把 0 缓存住） |
 * | vip | `privileges.length > 0` |
 * | msg | `items.length >= 5` |
 * | upload | `items.length >= 3` |
 *
 * 通用兜底（`linkList`，extract 失败时）另由 `hover-proxy` 要求 ≥ 2 条链接。
 */
export function isHoverModelReady(
  key: HoverKey,
  model: HoverPanelModel | null | undefined,
): boolean {
  if (!model || isEmptyHoverModel(model)) return false;
  switch (key) {
    case 'dynamic':
      return model.kind === 'feedList' && model.items.length >= 2;
    case 'fav':
      return model.kind === 'favPanel' && model.folders.length > 0 && model.items.length > 0;
    case 'history':
      return model.kind === 'historyList' && model.tabs.length > 0 && model.items.length > 0;
    case 'match':
    case 'game':
    case 'manga':
      return (
        model.kind === 'bannerList' &&
        (model.list.length > 0 ||
          model.banners.length > 0 ||
          (model.groups ?? []).some((group) => group.items.length > 0))
      );
    case 'avatar':
      return model.kind === 'accountPanel' && model.stats.length >= 5;
    case 'vip':
      return model.kind === 'vipPanel' && model.privileges.length > 0;
    case 'msg':
      return model.kind === 'linkList' && model.items.length >= 5;
    case 'upload':
      return model.kind === 'linkList' && model.items.length >= 3;
    default:
      return true;
  }
}
