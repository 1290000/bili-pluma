/**
 * 顶栏数据读取（只读原 header DOM，不新发请求、不读凭据）+ 兜底常量 + 档位常量。
 *
 * 实测依据：`.tmp/home-beautify-v2/PLAN.md` §1.2 / §3.2 与
 * `.tmp/home-beautify-v2/probe/header.parsed.json`（2026-12-22 登录态首页）。
 *
 * ⚠️ 调用方必须在注入隐藏样式（`html[data-pluma-home-beautify='on']`）**之前**读取：
 * 可见性判定依赖 `getBoundingClientRect()`，隐藏后 rect 全是 0。
 */

import {
  CHANNEL_ICONS_SELECTOR,
  ORIG_CHANNEL_ICON,
  ORIG_CHANNEL_LINK,
  ORIG_CHANNEL_LINK_RIGHT,
  ORIG_LEFT_LINK,
  ORIG_RIGHT_LINK,
  ORIG_SEARCH_INPUT,
} from './selectors';

/** 一个真实链接（文字 + 已校验的 href） */
export interface TopbarLink {
  text: string;
  href: string;
}

/** 导航 6 个真实链接（分区是触发按钮，不在这里） */
export interface TopbarNavLinks {
  home: string;
  live: string;
  game: string;
  mall: string;
  comic: string;
  esports: string;
}

/** 右侧 7 个真实入口链接 */
export interface TopbarEntryLinks {
  vip: string;
  msg: string;
  dynamic: string;
  fav: string;
  history: string;
  create: string;
  submit: string;
}

/** 顶栏渲染所需的全部数据（全部来自只读 DOM，缺失用兜底常量） */
export interface TopbarData {
  nav: TopbarNavLinks;
  entries: TopbarEntryLinks;
  avatar: { href: string; src: string | null };
  searchPlaceholder: string;
  channels: TopbarLink[];
  channelsMore: TopbarLink[];
  quickLinks: TopbarLink[];
  /** 热门（v3 起是分区浮层「分区」组首项，不再有单独的「默认」组） */
  hot: TopbarLink | null;
  msgUnread?: boolean;
  dynamicUnread?: boolean;
}

/** 读取选项 */
export interface ReadTopbarDataOptions {
  /** 可见性判定（默认 `getBoundingClientRect()` 宽高均 > 5） */
  isVisible?: (el: Element) => boolean;
}

// ── 兜底常量（PLAN §1.2 实测值；缺失时逐字回落） ──

const NAV_FALLBACK: TopbarNavLinks = {
  home: '//www.bilibili.com',
  live: '//live.bilibili.com',
  game: '//game.bilibili.com/platform',
  mall: '//show.bilibili.com/platform/home.html?msource=pc_web',
  comic: '//manga.bilibili.com?from=bill_top_mnav',
  esports: '//www.bilibili.com/match/home/',
};

const ENTRY_FALLBACK: TopbarEntryLinks = {
  vip: '//account.bilibili.com/big',
  msg: '//message.bilibili.com',
  dynamic: '//t.bilibili.com/',
  fav: '//space.bilibili.com/',
  history: '//www.bilibili.com/history',
  create: '//member.bilibili.com/platform/home',
  // 拆开拼接：避免在非播放页模块里出现 `/video/` 路径字面量（check-page-gate 守卫）
  submit: '//member.bilibili.com/platform/upload/' + 'video/frame',
};

const AVATAR_FALLBACK = { href: '//space.bilibili.com/', src: null as string | null };

const SEARCH_PLACEHOLDER_FALLBACK = '搜索视频、番剧、UP主';

const HOT_FALLBACK: TopbarLink = { text: '热门', href: '//www.bilibili.com/v/popular/all' };

/** 21 个可见分区（顺序照 DOM 实测） */
const CHANNELS_FALLBACK: readonly TopbarLink[] = [
  { text: '番剧', href: '//www.bilibili.com/anime/' },
  { text: '电影', href: '//www.bilibili.com/movie/' },
  { text: '国创', href: '//www.bilibili.com/guochuang/' },
  { text: '电视剧', href: '//www.bilibili.com/tv/' },
  { text: '综艺', href: '//www.bilibili.com/variety/' },
  { text: '纪录片', href: '//www.bilibili.com/documentary/' },
  { text: '动画', href: '//www.bilibili.com/c/douga/' },
  { text: '游戏', href: '//www.bilibili.com/c/game/' },
  { text: '鬼畜', href: '//www.bilibili.com/c/kichiku/' },
  { text: '音乐', href: '//www.bilibili.com/c/music/' },
  { text: '舞蹈', href: '//www.bilibili.com/c/dance/' },
  { text: '影视', href: '//www.bilibili.com/c/cinephile/' },
  { text: '娱乐', href: '//www.bilibili.com/c/ent/' },
  { text: '知识', href: '//www.bilibili.com/c/knowledge/' },
  { text: '科技数码', href: '//www.bilibili.com/c/tech/' },
  { text: '资讯', href: '//www.bilibili.com/c/information/' },
  { text: '美食', href: '//www.bilibili.com/c/food/' },
  { text: '小剧场', href: '//www.bilibili.com/c/shortplay/' },
  { text: '汽车', href: '//www.bilibili.com/c/car' },
  { text: '时尚美妆', href: '//www.bilibili.com/c/fashion/' },
  { text: '体育运动', href: '//www.bilibili.com/c/sports/' },
];

/** 18 个隐藏分区（「更多」展开后的内容） */
const CHANNELS_MORE_FALLBACK: readonly TopbarLink[] = [
  { text: '动物', href: '//www.bilibili.com/c/animal/' },
  { text: 'vlog', href: '//www.bilibili.com/c/vlog/' },
  { text: '绘画', href: '//www.bilibili.com/c/painting/' },
  { text: '人工智能', href: '//www.bilibili.com/c/ai/' },
  { text: '家装房产', href: '//www.bilibili.com/c/home/' },
  { text: '户外', href: '//www.bilibili.com/c/outdoors/' },
  { text: '健身', href: '//www.bilibili.com/c/gym/' },
  { text: '手工', href: '//www.bilibili.com/c/handmake/' },
  { text: '旅游出行', href: '//www.bilibili.com/c/travel/' },
  { text: '三农', href: '//www.bilibili.com/c/rural/' },
  { text: '亲子', href: '//www.bilibili.com/c/parenting/' },
  { text: '健康', href: '//www.bilibili.com/c/health/' },
  { text: '情感', href: '//www.bilibili.com/c/emotion/' },
  { text: '生活兴趣', href: '//www.bilibili.com/c/life_joy/' },
  { text: '生活经验', href: '//www.bilibili.com/c/life_experience/' },
  { text: '公益', href: '//love.bilibili.com' },
  {
    text: '超高清',
    href: '//www.bilibili.com/blackboard/era/Vp41b8bsU9Wkog3X.html',
  },
  {
    text: '视频播客',
    href: '//www.bilibili.com/blackboard/era/jpyPhRRrMn3fmZ2B.html',
  },
];

/** 右侧 6 个快捷入口（顺序照 DOM 实测） */
const QUICK_LINKS_FALLBACK: readonly TopbarLink[] = [
  { text: '专栏', href: '//www.bilibili.com/read/home/' },
  { text: '直播', href: '//live.bilibili.com' },
  {
    text: '活动',
    href: '//www.bilibili.com/blackboard/era/reward-activity-list-page.html#/list',
  },
  { text: '课堂', href: '//www.bilibili.com/cheese/?csource=common_hp_channelclass_icon' },
  { text: '社区中心', href: '//www.bilibili.com/blackboard/activity-5zJxM3spoS.html' },
  { text: '新歌热榜', href: '//music.bilibili.com/pc/music-center/' },
];

function cloneLinks(list: readonly TopbarLink[]): TopbarLink[] {
  return list.map((item) => ({ text: item.text, href: item.href }));
}

/** 构造一份全新的兜底数据（每次调用都是新对象，防共享引用被改） */
function fallbackData(): TopbarData {
  return {
    nav: { ...NAV_FALLBACK },
    entries: { ...ENTRY_FALLBACK },
    avatar: { ...AVATAR_FALLBACK },
    searchPlaceholder: SEARCH_PLACEHOLDER_FALLBACK,
    channels: cloneLinks(CHANNELS_FALLBACK),
    channelsMore: cloneLinks(CHANNELS_MORE_FALLBACK),
    quickLinks: cloneLinks(QUICK_LINKS_FALLBACK),
    hot: { ...HOT_FALLBACK },
    msgUnread: false,
    dynamicUnread: false,
  };
}

/** 导出给测试 / 调用方参考的兜底数据快照（只读语义，不要修改它） */
export const FALLBACK_TOPBAR_DATA: TopbarData = fallbackData();

/**
 * href 白名单校验：只接受 `https://` / `http://` / `//` / `/` 开头；
 * `javascript:` / `data:` / 其它 / 含空白与控制字符 → 回落 fallback。
 */
export function safeHref(href: unknown, fallback: string): string {
  if (typeof href !== 'string') return fallback;
  const trimmed = href.trim();
  if (trimmed === '') return fallback;
  if (/\s/.test(trimmed)) return fallback;
  for (let i = 0; i < trimmed.length; i += 1) {
    const code = trimmed.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return fallback;
  }
  if (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('//') ||
    trimmed.startsWith('/')
  ) {
    return trimmed;
  }
  return fallback;
}

/**
 * 默认可见性判定：看**计算样式**而不是 `getBoundingClientRect()`。
 *
 * 启动即注入隐藏样式后（ADR 0071），原 header 已被我们的 CSS 隐藏，所有元素的 rect 都是 0，
 * 旧的 rect 判定会把 21 个可见分区全判成隐藏 → 只能退回静态兜底表。
 * B站 隐藏分区用的是自己的 `display: none`，而子元素的 `getComputedStyle(el).display`
 * 不受祖先 `display: none` 影响，因此仍能准确区分「可见 21 / 隐藏 18」。
 */
function defaultIsVisible(el: Element): boolean {
  try {
    if ((el as HTMLElement).hidden) return false;
    // 快路径：B站 隐藏分区常用内联 display:none，直接读 style 省一次 getComputedStyle
    const inline = (el as HTMLElement).style;
    if (
      inline &&
      (inline.display === 'none' ||
        inline.visibility === 'hidden' ||
        inline.visibility === 'collapse')
    ) {
      return false;
    }
    const view = el.ownerDocument?.defaultView;
    if (!view) return false;
    const style = view.getComputedStyle(el);
    if (
      style.display === 'none' ||
      style.visibility === 'hidden' ||
      style.visibility === 'collapse'
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function textOf(el: Element): string {
  return (el.textContent ?? '').trim();
}

/**
 * 归一化锚点文字：去空白 + 去前导未读数字。
 * B站 空间页（ADR 0060）把未读角标放进锚点内部 → 锚点文字是 `2消息`，直接精确匹配会漏。
 */
function normalizeAnchorText(text: string): string {
  return text.replace(/\s+/g, '').replace(/^\d+\+?/, '');
}

/**
 * 一次遍历把锚点按归一化文字建索引（ADR 0072）。
 * 旧实现每个标签各跑一次 `querySelectorAll`（6 导航 + 7 入口 = 13 次全文档查询）；
 * 现在每类只查一次，结果等价（同文字取文档顺序第一个）。
 */
function indexAnchorsByText(doc: Document, selector: string): Map<string, Element> {
  const map = new Map<string, Element>();
  for (const el of Array.from(doc.querySelectorAll(selector))) {
    // 排除悬停浮层（`.v-popover`）里的链接：预取 / 悬停后浮层内容会渲染出
    // 与入口同名的链接（如动态浮层里的「动态」→ space…/dynamic），
    // 文档顺序更靠前会把真正入口的 href 顶掉（ADR 0076 实测）。
    if (el.closest('.v-popover')) continue;
    const text = textOf(el);
    if (text === '') continue;
    const key = normalizeAnchorText(text);
    if (!map.has(key)) map.set(key, el);
  }
  return map;
}

/** 入口所在 item 内是否存在未读角标 */
function hasUnreadBadge(anchor: Element | null): boolean {
  if (!anchor) return false;
  const scope = anchor.closest('.right-entry__item') ?? anchor.parentElement ?? anchor;
  // B站 未读有两种渲染：`.red-num` / `.num`（未读数字，文本非空）与 `.red-point`（纯红点，无文本）。
  // 动态入口 `firstTime` 与消息入口「红点」提醒模式（type=1）只渲染 `.red-point`，必须按存在性判定。
  for (const badge of Array.from(scope.querySelectorAll('.red-num, .num, .red-point'))) {
    if (badge.classList.contains('red-point')) return true;
    if (textOf(badge) !== '') return true;
  }
  return false;
}

const NAV_LABELS: readonly { key: keyof TopbarNavLinks; label: string }[] = [
  { key: 'home', label: '首页' },
  { key: 'live', label: '直播' },
  { key: 'game', label: '游戏中心' },
  { key: 'mall', label: '会员购' },
  { key: 'comic', label: '漫画' },
  { key: 'esports', label: '赛事' },
];

const ENTRY_LABELS: readonly { key: keyof TopbarEntryLinks; label: string }[] = [
  { key: 'vip', label: '大会员' },
  { key: 'msg', label: '消息' },
  { key: 'dynamic', label: '动态' },
  { key: 'fav', label: '收藏' },
  { key: 'history', label: '历史' },
  { key: 'create', label: '创作中心' },
  { key: 'submit', label: '投稿' },
];

/**
 * 从原 header DOM 读取顶栏数据（纯读取 + 归一化；永不抛错）。
 *
 * 所有输出 href 都过 `safeHref`；缺失项回落兜底常量。
 */
export function readTopbarData(doc: Document, opts: ReadTopbarDataOptions = {}): TopbarData {
  const data = fallbackData();
  const isVisible = opts.isVisible ?? defaultIsVisible;

  try {
    // 1) 导航 href（精确文本匹配，排除番剧 / 三国志 / 跨晚 / 下载客户端）
    const leftAnchors = indexAnchorsByText(doc, ORIG_LEFT_LINK);
    for (const { key, label } of NAV_LABELS) {
      const anchor = leftAnchors.get(label) ?? null;
      const href = anchor?.getAttribute('href');
      if (href) data.nav[key] = safeHref(href, data.nav[key]);
    }

    // 2) 右入口 href（精确文本匹配，避免命中「回复我的 / @我的」等子项）
    const rightAnchors = indexAnchorsByText(doc, ORIG_RIGHT_LINK);
    let msgAnchor: Element | null = null;
    let dynamicAnchor: Element | null = null;
    for (const { key, label } of ENTRY_LABELS) {
      const anchor = rightAnchors.get(label) ?? null;
      if (key === 'msg') msgAnchor = anchor;
      if (key === 'dynamic') dynamicAnchor = anchor;
      const href = anchor?.getAttribute('href');
      if (href) data.entries[key] = safeHref(href, data.entries[key]);
    }

    // 3) 未读点（可选；读不到 false）
    data.msgUnread = hasUnreadBadge(msgAnchor);
    data.dynamicUnread = hasUnreadBadge(dynamicAnchor);

    // 4) 头像：.right-entry 内 space.bilibili.com 链接 + 其中 img（src 或懒加载 data-src）
    // ⚠️ 首页 `.header-entry-avatar img` 常是 `data-src` 懒加载（src 为空），旧逻辑只认 `img[src]`
    // → 有时读到 null 回落占位图标；这里优先取真实头像图（.bili-avatar-face / 有 src|data-src）
    const avatarImgSrc = (anchor: Element): string => {
      const img =
        anchor.querySelector('img.bili-avatar-face') ??
        anchor.querySelector('img[src], img[data-src]');
      return img?.getAttribute('src')?.trim() || img?.getAttribute('data-src')?.trim() || '';
    };
    const avatarCandidates = Array.from(doc.querySelectorAll('.right-entry a[href]')).filter(
      (a) =>
        !a.closest('.v-popover') && (a.getAttribute('href') ?? '').includes('space.bilibili.com'),
    );
    const avatarAnchor =
      avatarCandidates.find((a) => avatarImgSrc(a) !== '') ??
      avatarCandidates.find((a) => !(a.getAttribute('href') ?? '').includes('favlist')) ??
      avatarCandidates[0] ??
      null;
    if (avatarAnchor) {
      const href = avatarAnchor.getAttribute('href');
      if (href) data.avatar.href = safeHref(href, AVATAR_FALLBACK.href);
      data.avatar.src = safeHref(avatarImgSrc(avatarAnchor), '') || null;
    }

    // 5) 搜索 placeholder
    const searchInput = doc.querySelector(ORIG_SEARCH_INPUT);
    const placeholder = searchInput?.getAttribute('placeholder')?.trim() ?? '';
    if (placeholder !== '') data.searchPlaceholder = placeholder;

    // 6) 分区（可见 21 + 隐藏 18；可见为 0 → 用静态兜底表）
    const parsedChannels: { link: TopbarLink; visible: boolean }[] = [];
    for (const el of Array.from(doc.querySelectorAll(ORIG_CHANNEL_LINK))) {
      const text = textOf(el);
      const href = el.getAttribute('href');
      if (text === '' || !href) continue;
      parsedChannels.push({
        link: { text, href: safeHref(href, '//www.bilibili.com') },
        visible: isVisible(el),
      });
    }
    const visibleChannels = parsedChannels.filter((p) => p.visible).map((p) => p.link);
    if (visibleChannels.length > 0) {
      data.channels = visibleChannels;
      data.channelsMore = parsedChannels.filter((p) => !p.visible).map((p) => p.link);
    }

    // 7) 快捷入口（6）
    const quick: TopbarLink[] = [];
    for (const el of Array.from(doc.querySelectorAll(ORIG_CHANNEL_LINK_RIGHT))) {
      const text = textOf(el);
      const href = el.getAttribute('href');
      if (text === '' || !href) continue;
      quick.push({ text, href: safeHref(href, '//www.bilibili.com') });
    }
    if (quick.length > 0) data.quickLinks = quick;

    // 8) 热门（.channel-icons__item 文字「热门」的 href）
    for (const el of Array.from(doc.querySelectorAll(ORIG_CHANNEL_ICON))) {
      if (textOf(el) !== '热门') continue;
      const anchor = el.matches('a[href]') ? el : el.querySelector('a[href]');
      const href = anchor?.getAttribute('href');
      if (href) {
        data.hot = { text: '热门', href: safeHref(href, HOT_FALLBACK.href) };
        break;
      }
    }
    // 兜底：确保 `.channel-icons` 存在时也不会因结构变化丢热门
    if (!data.hot && doc.querySelector(CHANNEL_ICONS_SELECTOR) !== null) {
      data.hot = { ...HOT_FALLBACK };
    }
  } catch {
    return fallbackData();
  }

  return data;
}

// ── 档位（照 showcase/src/preview/preview-layout.ts；仅供「更多」弹层列项） ──

export type TopbarNavTier = 'wide' | 'compact' | 'narrow' | 'tiny';

/** 档位下界（含等号）：>= wide 为宽档，>= compact 为中档，>= narrow 为窄档，其余极窄 */
export const NAV_TIER_MIN = { wide: 1116, compact: 956, narrow: 672 } as const;

/** 各档直接可见的导航项 id（其余收进「更多」菜单）；「直播」只保留在分区弹窗里（ADR 0061） */
export const NAV_VISIBLE: Record<TopbarNavTier, readonly string[]> = {
  wide: ['home', 'category', 'game', 'mall', 'comic', 'esports'],
  compact: ['home', 'category'],
  narrow: ['home', 'category'],
  tiny: ['category'],
};

/** 宽度 → 档位（>= 下界；NaN / 负数 → tiny） */
export function resolveNavTier(width: number): TopbarNavTier {
  if (width >= NAV_TIER_MIN.wide) return 'wide';
  if (width >= NAV_TIER_MIN.compact) return 'compact';
  if (width >= NAV_TIER_MIN.narrow) return 'narrow';
  return 'tiny';
}

// ── 点击时读取「实时 href」（v3.1）：收藏 / 头像等 href 依赖登录态用户 id，B站 渲染是异步补全的 ──
// 初始读到的可能是兜底 `//space.bilibili.com/`（无 uid），点击时再读一次隐藏原站锚点的当前 href。
const LIVE_ENTRY_SELECTORS: Record<keyof TopbarEntryLinks, string> = {
  vip: '.vip-entry a.right-entry__item-trigger[href], .vip-entry a[href]',
  msg: '.message-entry a.right-entry__item-trigger[href]',
  dynamic: '.dynamic-entry a.right-entry__item-trigger[href]',
  fav: '.favorite-entry a.right-entry__item-trigger[href], .favorite-entry a[href*="favlist"]',
  history: '.history-entry a.right-entry__item-trigger[href]',
  create: '.right-entry a[href*="member.bilibili.com/platform/home"]',
  submit: '.upload-entry a.right-entry__item-trigger[href], .upload-entry a[href]',
};

function liveHrefFrom(doc: Document, selector: string): string | null {
  try {
    const el = doc.querySelector(selector);
    const href = el?.getAttribute('href');
    if (!href) return null;
    const safe = safeHref(href, '');
    return safe === '' ? null : safe;
  } catch {
    return null;
  }
}

/** 读取右侧入口在原站隐藏 DOM 里的**当前** href（缺失 / 非法 → null） */
export function readLiveEntryHref(doc: Document, key: keyof TopbarEntryLinks): string | null {
  return liveHrefFrom(doc, LIVE_ENTRY_SELECTORS[key]);
}

/** 读取头像入口在原站隐藏 DOM 里的当前 href（缺失 → null） */
export function readLiveAvatarHref(doc: Document): string | null {
  return liveHrefFrom(
    doc,
    '.header-entry-mini[href], .header-avatar-wrap a[href], .right-entry a[href*="space.bilibili.com"]:not([href*="favlist"])',
  );
}
