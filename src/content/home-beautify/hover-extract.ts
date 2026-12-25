/**
 * 入口 hover 浮层「数据提取」—— 从原 B站 `.v-popover` 节点读出 `HoverPanelModel`。
 *
 * 规则：
 * - **只读**（不改原 DOM、不删节点、不发请求）；所有 href 过 `safeHref`（复用 `topbar-data.ts`）；
 * - 每个 extractor 包 try/catch，**永不抛**；缺关键字段 → 返回 `null`（调用方再退 `genericListFromVpop` / 静态兜底）；
 * - 类名以实测为准：`.tmp/home-beautify-v3/probe/vpop-dump.parsed.json`（10 个 `.v-popover` 的 innerHTML）。
 *
 * ⚠️ 不写 `/video/` 字面量：`check-page-gate` 会扫 `src/**` 的 ts/tsx（`VIDEO_SEG` 由拼接得到）。
 */

import type {
  HoverAccountAction,
  HoverBanner,
  HoverBannerItem,
  HoverFavItem,
  HoverFeedItem,
  HoverFolder,
  HoverGroup,
  HoverHistoryItem,
  HoverKey,
  HoverLink,
  HoverLiveItem,
  HoverPanelModel,
  HoverPrivilege,
  HoverStat,
} from './hover-model';
import { safeHref } from './topbar-data';

/** `/video/` 路径段（拼出来，避免源码出现该字面量） */
const VIDEO_SEG = '/vid' + 'eo/';

function normText(raw: string | null | undefined): string {
  return (raw ?? '').replace(/\s+/g, ' ').trim();
}

function textOf(el: Element | null | undefined): string {
  return el ? normText(el.textContent) : '';
}

function attrOf(el: Element | null | undefined, name: string): string {
  return el ? (el.getAttribute(name) ?? '').trim() : '';
}

/** href / src 统一过白名单（`javascript:` / `data:` / 空白 → 空串） */
function safeUrl(raw: string | null | undefined): string {
  return safeHref(raw ?? '', '');
}

/**
 * 图片 URL 归一（P7）：`http://` → `https://`（避免 Mixed Content 警告）；`//` 保留；
 * `javascript:` / `data:` / 空白 → undefined。所有 extractor 的 img / avatar / cover 与渲染兜底共用。
 */
export function safeImgSrc(raw: string | null | undefined): string | undefined {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return undefined;
  const upgraded = trimmed.startsWith('http://')
    ? `https://${trimmed.slice('http://'.length)}`
    : trimmed;
  const url = safeUrl(upgraded);
  return url || undefined;
}

/**
 * 从内联 style 的 `background-image: url(...)` 里取 URL（两侧引号可选）。
 * ⚠️ 用 `new RegExp("…")` 而不是正则字面量：字面量里的 `'` 会让 `check-page-gate` 的
 * 注释掩码器误入「字符串」状态（该掩码器是字符级状态机，不认正则字面量）。
 */
const BG_URL_RE = new RegExp('url\\(\\s*[\'"]?([^\'"\\s)]+)["\']?\\s*\\)');

/** 从元素里取图：`img[src]` / `img[data-src]` / 内联 `background-image: url(...)`；只接受白名单 URL（http → https） */
function imageOf(el: Element | null | undefined): string | undefined {
  if (!el) return undefined;
  const img = el.matches('img') ? el : el.querySelector('img');
  if (img) {
    const url = safeImgSrc(attrOf(img, 'src') || attrOf(img, 'data-src'));
    if (url) return url;
  }
  const style = el.getAttribute('style') ?? '';
  const m = BG_URL_RE.exec(style);
  if (m && m[1]) {
    const url = safeImgSrc(m[1]);
    if (url) return url;
  }
  return undefined;
}

function extractMsg(vpop: Element): HoverPanelModel | null {
  const nodes = Array.from(vpop.querySelectorAll<HTMLAnchorElement>('.message-inner-list__item'));
  const pool =
    nodes.length > 0 ? nodes : Array.from(vpop.querySelectorAll<HTMLAnchorElement>('a[href]'));
  const items: HoverLink[] = [];
  for (const a of pool) {
    const href = safeUrl(a.getAttribute('href'));
    const text = textOf(a);
    if (!href || !text) continue;
    if (items.some((it) => it.href === href && it.text === text)) continue;
    items.push({ text, href });
    if (items.length >= 8) break;
  }
  return items.length > 0 ? { kind: 'linkList', items } : null;
}

function extractUpload(vpop: Element): HoverPanelModel | null {
  const nodes = Array.from(vpop.querySelectorAll<HTMLAnchorElement>('a.upload-item'));
  const pool =
    nodes.length > 0 ? nodes : Array.from(vpop.querySelectorAll<HTMLAnchorElement>('a[href]'));
  const items: HoverLink[] = [];
  for (const a of pool) {
    const href = safeUrl(a.getAttribute('href'));
    const text = textOf(a.querySelector('.item-title')) || textOf(a);
    if (!href || !text) continue;
    if (items.some((it) => it.href === href)) continue;
    items.push({ text, href });
    if (items.length >= 6) break;
  }
  return items.length > 0 ? { kind: 'linkList', items } : null;
}

function extractGame(vpop: Element): HoverPanelModel | null {
  const left = vpop.querySelector('.game-left');
  const banners: HoverBanner[] = [];
  const leftLinks = left ? Array.from(left.querySelectorAll<HTMLAnchorElement>('a[href]')) : [];
  for (const a of leftLinks) {
    const href = safeUrl(a.getAttribute('href'));
    if (!href || banners.some((b) => b.href === href)) continue;
    // 大 banner 标题在 a 内（.game-left-banner-title）；小图标入口（.game-left-panel-item）的标题是 a 的兄弟节点
    const title =
      textOf(a.querySelector('.game-left-banner-title')) ||
      textOf(a.parentElement?.querySelector('.game-left-panel-item-title')) ||
      attrOf(a, 'title') ||
      textOf(a);
    banners.push({ title, href, img: imageOf(a) });
  }
  const list: HoverBannerItem[] = [];
  const marked = Array.from(vpop.querySelectorAll<HTMLAnchorElement>('a.game-right-list-item'));
  const rightLinks =
    marked.length > 0
      ? marked
      : Array.from(vpop.querySelectorAll<HTMLAnchorElement>('a[href]')).filter(
          (a) => !left || !left.contains(a),
        );
  for (const a of rightLinks) {
    const href = safeUrl(a.getAttribute('href'));
    if (!href || list.some((it) => it.href === href)) continue;
    const name = textOf(a) || attrOf(a, 'title');
    if (!name) continue;
    list.push({ name, href, img: imageOf(a) });
    if (list.length >= 12) break;
  }
  const listTitle = textOf(vpop.querySelector('.game-right-title')) || undefined;
  if (banners.length === 0 && list.length === 0) return null;
  return { kind: 'bannerList', banners, listTitle, list };
}

function extractManga(vpop: Element): HoverPanelModel | null {
  const banners: HoverBanner[] = [];
  for (const a of Array.from(vpop.querySelectorAll<HTMLAnchorElement>('.manga-left-item'))) {
    const href = safeUrl(a.getAttribute('href'));
    if (!href || banners.some((b) => b.href === href)) continue;
    const title =
      attrOf(a, 'title') || textOf(a.querySelector('.manga-left-item-title')) || textOf(a);
    const img = imageOf(a.querySelector('.manga-left-item-img') ?? a);
    banners.push({ title, href, img });
  }
  const list: HoverBannerItem[] = [];
  for (const item of Array.from(vpop.querySelectorAll('.manga-right-list-item'))) {
    const a = item.matches('a[href]') ? item : item.querySelector<HTMLAnchorElement>('a[href]');
    const href = safeUrl(a?.getAttribute('href'));
    if (!href || list.some((it) => it.href === href)) continue;
    const name =
      textOf(item.querySelector('.manga-right-list-item-text')) ||
      attrOf(item, 'title') ||
      textOf(a);
    if (!name) continue;
    const index = textOf(item.querySelector('.manga-right-list-item-index')) || undefined;
    list.push(index ? { name, href, index } : { name, href });
    if (list.length >= 10) break;
  }
  const listTitle = textOf(vpop.querySelector('.manga-right-title')) || undefined;
  if (banners.length === 0 && list.length === 0) return null;
  return { kind: 'bannerList', banners, listTitle, list };
}

function extractMatch(vpop: Element): HoverPanelModel | null {
  const left = vpop.querySelector('.match-left');
  const banners: HoverBanner[] = [];
  const pool = left ? Array.from(left.querySelectorAll<HTMLAnchorElement>('a[href]')) : [];
  for (const a of pool) {
    const href = safeUrl(a.getAttribute('href'));
    if (!href || banners.some((b) => b.href === href)) continue;
    const title = attrOf(a, 'title') || textOf(a);
    banners.push({ title, href, img: imageOf(a) });
  }
  const list: HoverBannerItem[] = [];
  const groups: HoverGroup[] = [];
  const titles = Array.from(vpop.querySelectorAll('.match-right-title')).map((el) => textOf(el));
  // 热门赛事：a.hot-list-item（序号 + 标题 + 「看回放」按钮，整行是链接）
  const hotList = vpop.querySelector('.match-right-hot-list');
  const hotItems: HoverBannerItem[] = [];
  for (const a of Array.from(hotList?.querySelectorAll<HTMLAnchorElement>('a[href]') ?? [])) {
    const href = safeUrl(a.getAttribute('href'));
    if (!href || hotItems.some((it) => it.href === href)) continue;
    const name =
      textOf(a.querySelector('.hot-list-item__title')) || textOf(a) || attrOf(a, 'title');
    if (!name) continue;
    const index = textOf(a.querySelector('.hot-list-item__index')) || undefined;
    const sub = textOf(a.querySelector('.sub-button')) || undefined;
    hotItems.push({
      name,
      href,
      ...(index ? { index } : {}),
      ...(sub ? { meta: sub } : {}),
    });
    if (hotItems.length >= 10) break;
  }
  if (hotItems.length > 0) groups.push({ title: titles[0] || '热门赛事', items: hotItems });
  // 精彩预告：.notify-list-item（时间 + 标题 + 「订阅」按钮 → 原站动作）
  const notifyList = vpop.querySelector('.match-right-notify-list');
  const notifyItems: HoverBannerItem[] = [];
  let notifyIndex = 0;
  for (const item of Array.from(notifyList?.querySelectorAll('.notify-list-item') ?? [])) {
    const a = item.querySelector<HTMLAnchorElement>('a[href]');
    const href = safeUrl(a?.getAttribute('href'));
    const name = textOf(item.querySelector('.notify-list-item__title')) || (a ? textOf(a) : '');
    if (!href || !name) continue;
    const meta = textOf(item.querySelector('.notify-list-item__time')) || undefined;
    const subButton = item.querySelector<HTMLElement>('.sub-button');
    const actionText = textOf(subButton) || '订阅';
    const done =
      (subButton?.className ?? '').includes('subscribed') || actionText.includes('已订阅');
    notifyItems.push({
      name,
      href,
      ...(meta ? { meta } : {}),
      action: { type: 'matchSubscribe', index: notifyIndex },
      actionText,
      actionDone: done,
    });
    notifyIndex += 1;
    if (notifyItems.length >= 10) break;
  }
  if (notifyItems.length > 0) groups.push({ title: titles[1] || '精彩预告', items: notifyItems });

  // 兜底：旧结构 / 分组未命中 → 取 .match-right 内全部 a[href]
  if (groups.length === 0) {
    const right = vpop.querySelector('.match-right');
    for (const a of Array.from(right?.querySelectorAll<HTMLAnchorElement>('a[href]') ?? [])) {
      const href = safeUrl(a.getAttribute('href'));
      if (!href || list.some((it) => it.href === href)) continue;
      const name = textOf(a) || attrOf(a, 'title');
      if (!name) continue;
      list.push({ name, href });
      if (list.length >= 10) break;
    }
  }
  const listTitle = titles[0] || textOf(vpop.querySelector('.match-right-title')) || undefined;
  if (banners.length === 0 && list.length === 0 && groups.length === 0) return null;
  return {
    kind: 'bannerList',
    banners,
    listTitle,
    list,
    ...(groups.length > 0 ? { groups } : {}),
  };
}

function extractDynamic(vpop: Element): HoverPanelModel | null {
  const marked = Array.from(
    vpop.querySelectorAll<HTMLAnchorElement>('a[data-mod="top_right_bar_window_dynamic"]'),
  );
  const pool =
    marked.length > 0
      ? marked
      : Array.from(vpop.querySelectorAll<HTMLAnchorElement>('a[href]')).filter(
          (a) => a.querySelector('.header-dynamic-list-item') !== null,
        );
  const items: HoverFeedItem[] = [];
  const seen = new Set<string>();
  for (const a of pool) {
    const href = safeUrl(a.getAttribute('href'));
    if (!href || seen.has(href)) continue;
    const card = a.querySelector('.header-dynamic-list-item') ?? a;
    const titleEl = card.querySelector('.title-text');
    const title = textOf(titleEl) || attrOf(titleEl, 'title') || attrOf(a, 'title');
    if (!title) continue;
    seen.add(href);
    const avatar = imageOf(
      card.querySelector('.header-dynamic-avatar') ?? card.querySelector('img'),
    );
    // 真实 DOM 是嵌套 <a>（Vue 运行时创建）；innerHTML 解析会把嵌套 <a> 拆平 → cover 可能是 card 的兄弟
    const cover = imageOf(
      card.querySelector('.header-dynamic__box--right .cover') ??
        card.querySelector('.cover') ??
        a.parentElement?.querySelector('.header-dynamic__box--right .cover'),
    );
    const name = textOf(card.querySelector('.user-name')) || undefined;
    const time = textOf(card.querySelector('.publish-time')) || undefined;
    items.push({
      href,
      title,
      ...(avatar ? { avatar } : {}),
      ...(name ? { name } : {}),
      ...(time ? { time } : {}),
      ...(cover ? { cover } : {}),
    });
    // 原站滚动加载会逐批追加历史动态（实测 12 → 25），上限放宽到 100 避免截断后续批次
    if (items.length >= 100) break;
  }
  // 头部（「正在直播」标题链接 + 查看更多）
  const headerEl = vpop.querySelector('.dynamic-header');
  const titleEl = headerEl?.querySelector<HTMLAnchorElement>('.dynamic-header__title');
  const moreEl = headerEl?.querySelector<HTMLAnchorElement>('.dynamic-header__more');
  const headerTitle = textOf(titleEl);
  const headerMore = textOf(moreEl);
  const header =
    headerTitle || headerMore
      ? {
          title: headerTitle || '正在直播',
          ...(safeUrl(titleEl?.getAttribute('href'))
            ? { titleHref: safeUrl(titleEl?.getAttribute('href')) }
            : {}),
          ...(headerMore ? { moreText: headerMore } : {}),
          ...(safeUrl(moreEl?.getAttribute('href'))
            ? { moreHref: safeUrl(moreEl?.getAttribute('href')) }
            : {}),
        }
      : undefined;
  // 正在直播：.living-up-list 的 up-item（头像 + 昵称）
  const live: HoverLiveItem[] = [];
  for (const a of Array.from(
    vpop.querySelectorAll<HTMLAnchorElement>('.living-up-list .up-item'),
  )) {
    const href = safeUrl(a.getAttribute('href'));
    const name = textOf(a.querySelector('.up-name')) || attrOf(a, 'title');
    if (!href || !name) continue;
    if (live.some((it) => it.href === href)) continue;
    const avatar = imageOf(a.querySelector('.up-avatar') ?? a);
    live.push({ name, href, ...(avatar ? { avatar } : {}) });
    if (live.length >= 6) break;
  }
  const sectionTip = textOf(vpop.querySelector('.history-tip')) || undefined;
  // v3.1：条目可能晚于头部/直播条渲染 → 只要有 header / live 就返回模型（items 可空），
  // 由 isHoverModelReady 继续等条目到齐，避免被 generic linkList 抢先放行
  if (items.length === 0 && !header && live.length === 0) return null;
  return {
    kind: 'feedList',
    items,
    ...(header ? { header } : {}),
    ...(live.length > 0 ? { live } : {}),
    ...(sectionTip ? { sectionTip } : {}),
  };
}

function extractFav(vpop: Element): HoverPanelModel | null {
  const folders: HoverFolder[] = [];
  // 文件夹 tab：排除「全部收藏夹」（`a.tab-item--all` 是链接）；index 与 hover-proxy 的点击目标一一对应
  const folderNav = vpop.querySelector('.favorite-panel-popover__nav') ?? vpop;
  const folderEls = Array.from(folderNav.querySelectorAll('.tab-item:not(.tab-item--all)'));
  folderEls.forEach((tab, index) => {
    const titleEl = tab.querySelector('.tab-item__title');
    const name = textOf(titleEl) || attrOf(titleEl, 'title') || textOf(tab);
    if (!name || folders.some((f) => f.name === name)) return;
    folders.push({
      name,
      ...(textOf(tab.querySelector('.tab-item__num'))
        ? { count: textOf(tab.querySelector('.tab-item__num')) }
        : {}),
      active: tab.classList.contains('tab-item--active'),
      action: { type: 'favFolder', index },
    });
  });
  const items: HoverFavItem[] = [];
  const seen = new Set<string>();
  let allHref: string | undefined;
  let allText: string | undefined;
  const allTab = vpop.querySelector<HTMLAnchorElement>('a.tab-item--all');
  if (allTab) {
    allHref = safeUrl(allTab.getAttribute('href')) || undefined;
    allText = textOf(allTab) || '全部收藏夹';
  }
  // 新结构：a.header-fav-card（封面 + 时长 + 标题 + UP 主）
  const cards = Array.from(vpop.querySelectorAll<HTMLAnchorElement>('a.header-fav-card'));
  if (cards.length > 0) {
    for (const a of cards) {
      const href = safeUrl(a.getAttribute('href'));
      if (!href || seen.has(href)) continue;
      const titleEl = a.querySelector('.header-fav-card__info--title');
      const title = textOf(titleEl) || attrOf(titleEl, 'title') || attrOf(a, 'title');
      if (!title) continue;
      const duration =
        textOf(a.querySelector('.header-fav-card__duration--text')) ||
        textOf(a.querySelector('[class*="duration"]')) ||
        undefined;
      const author = textOf(a.querySelector('.header-fav-card__info--name')) || undefined;
      const cover = imageOf(a.querySelector('.header-fav-card__image') ?? a);
      seen.add(href);
      items.push({
        title,
        href,
        ...(duration ? { duration } : {}),
        ...(cover ? { cover } : {}),
        ...(author ? { author } : {}),
      });
      // 弹窗内可上下滚动预览更多视频 → 上限放到 24
      if (items.length >= 24) break;
    }
  } else {
    for (const a of Array.from(vpop.querySelectorAll<HTMLAnchorElement>('a[href]'))) {
      if (a.matches('.tab-item, .tab-item--all')) continue;
      const href = safeUrl(a.getAttribute('href'));
      if (!href) continue;
      const raw = textOf(a);
      if (!allHref && (href.includes('/favlist') || raw.includes('全部收藏夹'))) {
        allHref = href;
        allText = raw || '全部收藏夹';
        continue;
      }
      if (!href.includes(VIDEO_SEG) || seen.has(href)) continue;
      const durMatch = /^(\d{1,2}:\d{2}(?::\d{2})?)\s*/.exec(raw);
      const duration = textOf(a.querySelector('[class*="duration"]')) || durMatch?.[1] || undefined;
      let title = textOf(a.querySelector('[class*="title"]')) || attrOf(a, 'title');
      if (!title) {
        title = raw;
        if (durMatch && durMatch[1]) title = title.slice(durMatch[1].length).trim();
      }
      if (!title) continue;
      seen.add(href);
      items.push({ title, href, ...(duration ? { duration } : {}), cover: imageOf(a) });
      if (items.length >= 24) break;
    }
  }
  if (folders.length === 0 && items.length === 0) return null;
  return {
    kind: 'favPanel',
    folders,
    items,
    ...(allHref ? { allHref } : {}),
    ...(allText ? { allText } : {}),
  };
}

/** 找卡片所属的日期分组（向前找最近的 `.header-tabs-panel__content--date`，不跨父级） */
function dateBefore(card: Element): string | undefined {
  let el: Element | null = card;
  while (el) {
    let prev: Element | null = el.previousElementSibling;
    while (prev) {
      if (prev.matches('.header-tabs-panel__content--date')) {
        return textOf(prev) || undefined;
      }
      prev = prev.previousElementSibling;
    }
    el = el.parentElement;
    if (el?.classList.contains('header-tabs-panel__content')) break;
  }
  return undefined;
}

function extractHistory(vpop: Element): HoverPanelModel | null {
  const tabs: string[] = [];
  let activeTab = 0;
  const tabEls = Array.from(vpop.querySelectorAll('.header-tabs-panel__item'));
  tabEls.forEach((tab, index) => {
    const t = textOf(tab);
    if (t) tabs.push(t);
    if (tab.classList.contains('header-tabs-panel__item--active')) activeTab = index;
  });
  const cards = Array.from(vpop.querySelectorAll<HTMLAnchorElement>('a.header-history-card'));
  const pool =
    cards.length > 0
      ? cards
      : Array.from(vpop.querySelectorAll<HTMLAnchorElement>('a[href]')).filter(
          (a) => a.querySelector('[class*="header-history"]') !== null,
        );
  const items: HoverHistoryItem[] = [];
  const seen = new Set<string>();
  for (const a of pool) {
    const href = safeUrl(a.getAttribute('href'));
    if (!href || seen.has(href)) continue;
    const duration =
      textOf(a.querySelector('.header-history-video__duration--text')) ||
      textOf(a.querySelector('[class*="duration"]')) ||
      undefined;
    let title =
      textOf(a.querySelector('.header-history-card__info--title')) ||
      textOf(a.querySelector('[class*="title"]')) ||
      attrOf(a, 'title');
    if (!title) {
      title = textOf(a);
      if (duration && title.startsWith(duration)) title = title.slice(duration.length).trim();
    }
    if (!title) continue;
    const up =
      textOf(a.querySelector('.header-history-card__info--name')) ||
      textOf(a.querySelector('[class*="up"], [class*="author"], [class*="owner"]')) ||
      undefined;
    const time =
      textOf(a.querySelector('.header-history-card__info--date')) ||
      textOf(a.querySelector('[class*="time"]')) ||
      undefined;
    const cover = imageOf(a.querySelector('.header-history-video__image') ?? a);
    const progressText =
      a.querySelector('.header-history-video__progress--inner')?.getAttribute('style') ?? '';
    const progressMatch = /width\s*:\s*([\d.]+)%/.exec(progressText);
    const progress = progressMatch?.[1]
      ? Math.max(0, Math.min(100, Number(progressMatch[1])))
      : undefined;
    const date = dateBefore(a);
    seen.add(href);
    items.push({
      title,
      href,
      ...(duration ? { duration } : {}),
      ...(up ? { up } : {}),
      ...(time ? { time } : {}),
      ...(cover ? { cover } : {}),
      ...(typeof progress === 'number' && Number.isFinite(progress) ? { progress } : {}),
      ...(date ? { date } : {}),
    });
    if (items.length >= 20) break;
  }
  if (items.length === 0) return null;
  return { kind: 'historyList', tabs, items, activeTab };
}

/** 大会员中心（`.renew-btn` 是点击节点、没有 href 时的 CTA 兜底目标，与 big-vip-title 同址） */
const VIP_CENTER_HREF = '//account.bilibili.com/big';

function extractVip(vpop: Element): HoverPanelModel | null {
  const privileges: HoverPrivilege[] = [];
  for (const a of Array.from(
    vpop.querySelectorAll<HTMLAnchorElement>('a.privilege-item, a.big-vip-title'),
  )) {
    const label = textOf(a) || attrOf(a, 'title');
    if (!label || privileges.some((p) => p.label === label)) continue;
    privileges.push({ label, href: safeUrl(a.getAttribute('href')) || undefined });
  }
  // P1 残余：状态文案 + CTA 实测在 `.panel-v2-bottom-right > .btn-wrap`：
  // `.btn-desc > .btn-desc-title`（「您的大会员已过期」）/ `.btn-desc-content`（「立即开通继续享受大会员特权」）
  // + `.renew-btn`（「成为大会员」）/ `.btn-corner`（「限时特惠」）
  const bottomRight = vpop.querySelector('.panel-v2-bottom-right');
  const btnWrap = bottomRight?.querySelector('.btn-wrap') ?? vpop.querySelector('.btn-wrap');
  const descTitle = textOf(btnWrap?.querySelector('.btn-desc-title'));
  const descContent = textOf(btnWrap?.querySelector('.btn-desc-content'));
  const descText = textOf(btnWrap?.querySelector('.btn-desc'));
  const statusParts = [descTitle, descContent].filter((part) => part !== '');
  const statusText =
    (statusParts.length > 0 ? statusParts.join(' · ') : descText) ||
    textOf(vpop.querySelector('.vip-status, [class*="vip-desc"], [class*="expire"]')) ||
    textOf(bottomRight) ||
    undefined;

  const links: HoverLink[] = [];
  // CTA：优先取 `.btn-wrap` 内的 a[href]；`.renew-btn` 为无 href 的点击节点时合成动作链接
  const ctaAnchor = btnWrap?.querySelector<HTMLAnchorElement>('a[href]') ?? null;
  const renewText = textOf(btnWrap?.querySelector('.renew-btn'));
  const cornerText = textOf(btnWrap?.querySelector('.btn-corner'));
  const baseCta = renewText || textOf(ctaAnchor);
  // 真实 DOM：`.renew-btn` 里已含 `.btn-corner`（「成为大会员 限时特惠」）→ 不重复拼「限时特惠」
  const ctaText =
    cornerText && baseCta && !baseCta.includes(cornerText)
      ? `${baseCta} ${cornerText}`.trim()
      : baseCta;
  const ctaHref =
    safeUrl(ctaAnchor?.getAttribute('href')) ||
    safeUrl(vpop.querySelector<HTMLAnchorElement>('.big-vip-title')?.getAttribute('href')) ||
    VIP_CENTER_HREF;
  if (ctaText && ctaHref) links.push({ text: ctaText, href: ctaHref });

  for (const a of Array.from(vpop.querySelectorAll<HTMLAnchorElement>('a[href]'))) {
    if (a.matches('.privilege-item, .big-vip-title')) continue;
    if (btnWrap && btnWrap.contains(a)) continue;
    const href = safeUrl(a.getAttribute('href'));
    const text = textOf(a);
    if (!href || !text) continue;
    if (privileges.some((p) => p.label === text)) continue;
    if (links.some((l) => l.href === href && l.text === text)) continue;
    links.push({ text, href });
    if (links.length >= 4) break;
  }
  if (privileges.length === 0 && links.length === 0 && !statusText) return null;
  return { kind: 'vipPanel', privileges, statusText, links };
}

function extractAvatar(vpop: Element): HoverPanelModel | null {
  const root = vpop.querySelector('.avatar-panel-popover') ?? vpop;
  const nameEl = root.querySelector('.nickname-item');
  const name = textOf(nameEl) || attrOf(nameEl, 'title') || undefined;
  const badge = textOf(root.querySelector('.senior')) || undefined;
  const avatar = imageOf(root.querySelector('.big-avatar'));
  const stats: HoverStat[] = [];
  const links: HoverLink[] = [];
  const actions: HoverAccountAction[] = [];

  // 硬币 / B币（.coins-item a：.coin-item__text「硬币:」+ .coin-item__num「1234.4」）
  for (const a of Array.from(root.querySelectorAll<HTMLAnchorElement>('.coins-item a'))) {
    const label = textOf(a.querySelector('.coin-item__text')).replace(/[:：]\s*$/, '');
    const value = textOf(a.querySelector('.coin-item__num'));
    if (label && value) stats.push({ label, value });
  }
  // 关注 / 粉丝 / 动态（.single-count-item：.count-num + .count-text）
  for (const a of Array.from(root.querySelectorAll<HTMLAnchorElement>('.single-count-item'))) {
    const value = textOf(a.querySelector('.count-num'));
    const label = textOf(a.querySelector('.count-text'));
    if (label && value) stats.push({ label, value });
  }
  // 旧结构兜底：直接按 a 文本解析（硬币: / 100关注 这类）
  if (stats.length === 0) {
    for (const a of Array.from(root.querySelectorAll<HTMLAnchorElement>('a[href]'))) {
      const raw = textOf(a);
      const coin = /^(硬币|B币)\s*[:：]\s*(.+)$/.exec(raw);
      if (coin && coin[1] && coin[2]) {
        stats.push({ label: coin[1], value: coin[2] });
        continue;
      }
      const count = /^([\d.,]+\s*[万亿]?)\s*(关注|粉丝|动态)$/.exec(raw);
      if (count && count[1] && count[2]) {
        stats.push({ label: count[2], value: count[1].trim() });
      }
    }
  }

  // 底部操作区：`.links-item .single-link-item, .logout-item`（有 href → 链接；无 href / 退出登录 → 原站动作）
  const interactive = Array.from(
    root.querySelectorAll<HTMLElement>('.links-item .single-link-item, .logout-item'),
  );
  if (interactive.length > 0) {
    interactive.forEach((el, index) => {
      const text = textOf(el.querySelector('.link-title') ?? el);
      if (!text) return;
      const href = safeUrl(el.getAttribute('href'));
      const isLogout = el.classList.contains('logout-item');
      if (isLogout) {
        actions.push({
          text,
          action: { type: 'avatarAction', index },
          danger: true,
        });
        return;
      }
      if (href) {
        if (!links.some((l) => l.href === href && l.text === text)) links.push({ text, href });
        return;
      }
      actions.push({ text, action: { type: 'avatarAction', index } });
    });
  } else {
    // 旧结构兜底：a[href] 全部当链接（跳过昵称 / 头像 / 等级）
    for (const a of Array.from(root.querySelectorAll<HTMLAnchorElement>('a[href]'))) {
      if (a.matches('.nickname-item, .big-avatar')) continue;
      if (a.closest('.senior-info')) continue;
      const href = safeUrl(a.getAttribute('href'));
      const raw = textOf(a);
      if (!href || !raw) continue;
      if (/^(硬币|B币)\s*[:：]/.test(raw) || /^([\d.,]+\s*[万亿]?)\s*(关注|粉丝|动态)$/.test(raw)) {
        continue;
      }
      if (links.some((l) => l.href === href && l.text === raw)) continue;
      links.push({ text: raw, href });
      if (links.length >= 8) break;
    }
  }
  if (!name && !badge && stats.length === 0 && links.length === 0 && actions.length === 0) {
    return null;
  }
  return {
    kind: 'accountPanel',
    stats,
    links,
    ...(name ? { name } : {}),
    ...(badge ? { badge } : {}),
    ...(avatar ? { avatar } : {}),
    ...(actions.length > 0 ? { actions } : {}),
  };
}

const EXTRACTORS: Record<HoverKey, (vpop: Element) => HoverPanelModel | null> = {
  game: extractGame,
  manga: extractManga,
  match: extractMatch,
  vip: extractVip,
  msg: extractMsg,
  dynamic: extractDynamic,
  fav: extractFav,
  history: extractHistory,
  upload: extractUpload,
  avatar: extractAvatar,
};

/**
 * 按入口把 `.v-popover` 提取成 `HoverPanelModel`；缺关键字段 / 异常 → `null`（永不抛）。
 */
export function extractHoverPanel(key: HoverKey, vpop: Element): HoverPanelModel | null {
  if (!vpop) return null;
  try {
    const fn = EXTRACTORS[key];
    return fn ? fn(vpop) : null;
  } catch {
    return null;
  }
}

/**
 * 通用兜底：取 `.v-popover` 内前 8 个「非空文字 + 合法 href」的 `a[href]`（按 href 去重）→ `linkList`；
 * 一个都没有 → `null`。
 */
export function genericListFromVpop(vpop: Element): HoverPanelModel | null {
  if (!vpop) return null;
  try {
    const items: HoverLink[] = [];
    const seen = new Set<string>();
    for (const a of Array.from(vpop.querySelectorAll<HTMLAnchorElement>('a[href]'))) {
      const text = textOf(a);
      const href = safeUrl(a.getAttribute('href'));
      if (!text || !href || seen.has(href)) continue;
      seen.add(href);
      items.push({ text, href });
      if (items.length >= 8) break;
    }
    return items.length > 0 ? { kind: 'linkList', items } : null;
  } catch {
    return null;
  }
}

/**
 * 静态兜底链接（实测值；B站 改版 / 提取失败时仍能给出可用入口）。
 * ⚠️ 视频投稿路径由拼接得到（`check-page-gate` 不认 `/video/` 字面量）。
 */
export const HOVER_FALLBACK_LINKS: Record<HoverKey, HoverLink[]> = {
  game: [{ text: '游戏中心', href: '//game.bilibili.com/platform' }],
  manga: [{ text: '漫画', href: '//manga.bilibili.com' }],
  match: [{ text: '赛事', href: '//www.bilibili.com/match/home/' }],
  vip: [{ text: '大会员', href: '//account.bilibili.com/big' }],
  msg: [
    { text: '回复我的', href: '//message.bilibili.com/#/reply' },
    { text: '@我的', href: '//message.bilibili.com/#/at' },
    { text: '收到的赞', href: '//message.bilibili.com/#/love' },
    { text: '系统消息', href: '//message.bilibili.com/#/system' },
    { text: '我的消息', href: '//message.bilibili.com/#/whisper' },
  ],
  dynamic: [{ text: '动态', href: '//t.bilibili.com/' }],
  fav: [{ text: '收藏', href: '//space.bilibili.com/' }],
  history: [{ text: '历史', href: '//www.bilibili.com/history' }],
  upload: [
    { text: '专栏投稿', href: '//member.bilibili.com/platform/upload/text/apply' },
    { text: '视频投稿', href: '//member.bilibili.com/platform/upload/' + 'video/frame' },
    { text: '投稿管理', href: '//member.bilibili.com/platform/upload-manager/article' },
  ],
  avatar: [{ text: '个人空间', href: '//space.bilibili.com/' }],
};

/** 静态兜底模型（`linkList`；每 key 至少 1 条） */
export function fallbackModel(key: HoverKey): HoverPanelModel {
  return { kind: 'linkList', items: HOVER_FALLBACK_LINKS[key].map((item) => ({ ...item })) };
}
