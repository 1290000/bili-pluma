/**
 * 原入口 hover 浮层「代理触发」—— 向隐藏的原 B站 header 入口派发 `mouseenter` / `mouseover`，
 * 让 B站 自己的 hover 逻辑渲染 `.v-popover`（内容与请求都是 B站 自己的；我们不新增任何接口）。
 *
 * ## 请求边界（PLAN v3 §3.2）
 * - 只在用户 hover 停留 ≥ `HOVER_OPEN_DELAY` 后由 `useHoverIntent` 调 `triggerHover`；
 * - **每页每入口只派发一次**：成功后把 `.v-popover` 节点缓存进 `cache`（B站 自己也缓存 DOM）；
 *   失败（超时 / 无 wrapper）**不缓存**，下次可重试；
 * - 不派发 `mouseleave`（保留 B站 的 DOM 缓存）；不发任何网络请求；无持久监听（天然可清理）。
 *
 * ## 实测事实（`.tmp/home-beautify-v3/probe/hidden-hover-test.js`）
 * 原 header `display:none` 时向隐藏的 `.v-popover-wrap` 派发 `mouseenter`(bubbles:false) +
 * `mouseover`(bubbles:true) 仍会触发 B站 自己的 handler 并渲染 `.v-popover`。
 */

import { extractHoverPanel, genericListFromVpop } from './hover-extract';
import {
  isEmptyHoverModel,
  isHoverModelReady,
  type HoverAction,
  type HoverKey,
  type HoverPanelModel,
} from './hover-model';

/** hover 停留多久才触发原站逻辑（ms） */
export const HOVER_OPEN_DELAY = 250;
/** 离开触发 / 浮层后多久关闭（ms） */
export const HOVER_CLOSE_DELAY = 150;
/** 等 `.v-popover` 就绪的上限（ms；P6：2500 → 4000，原站异步占位态冷启动更稳） */
export const HOVER_WAIT_MS = 4000;
/** 轮询间隔（ms） */
const HOVER_POLL_MS = 20;
/** generic 兜底（extract 失败时）至少要有 2 条链接才算就绪（1 条「动态」这类壳不算） */
const GENERIC_READY_MIN = 2;

/**
 * 各入口在原 header 里的选择器（实测：`.tmp/home-beautify-v3/probe/orig-entries.parsed.json`）。
 * 命中后经 `resolveOriginalWrapper` 归一成 `.v-popover-wrap`（或等价入口节点）。
 * ⚠️ vip：`.v-popover-wrap` 是 `.vip-entry` 的**子节点**（不是祖先）→ 选择器直接指到内层，
 * 避免回退到公共祖先 `.right-entry__main` 后取到第一个 `.v-popover`（消息的）。
 */
export const ORIG_HOVER_WRAPPERS: Record<HoverKey, string> = {
  game: '.game-entry-popover-wrap',
  manga: '.left-entry a[href*="manga.bilibili.com"]',
  match: '.left-entry a[href*="/match/home"]',
  vip: '.vip-entry .v-popover-wrap',
  msg: '.message-entry',
  dynamic: '.dynamic-entry',
  fav: '.favorite-entry',
  history: '.history-entry',
  upload: '.upload-entry',
  avatar: '.header-entry-mini',
};

/**
 * 派发目标选择器（相对 wrapper）：只有实测「B站 handler 绑在内层节点、向 wrapper 派发不触发」的入口才配：
 * - `vip`：wrapper 退到 `.vip-entry` 时，真正接 hover 的是内部 `.v-popover-wrap`（wrapper 本身是 wrap 时 `querySelector` 为 null → 仍派发给 wrapper）；
 * - `history`：handler 绑在内层 `a.right-entry__item-trigger`（向 `.history-entry` 派发不触发）。
 * ⚠️ **不对其它入口做 wrapper + anchor 双派发**（可能重复触发 B站 请求）。
 */
export const DISPATCH_SELECTORS: Partial<Record<HoverKey, string>> = {
  vip: '.v-popover-wrap',
  history: 'a.right-entry__item-trigger, a[href]',
};

/** 成功触发过的 `.v-popover` 缓存（每页每入口只派发一次） */
const cache = new Map<HoverKey, Element>();
/** 进行中的触发（并发去重：同 key 第二次 hover 不再重复派发） */
const pending = new Map<HoverKey, Promise<Element | null>>();
/**
 * 头像浮层数字稳定性（原站关注 / 粉丝 / 动态是异步接口回填，首帧可能全是 0）：
 * 只有连续 `AVATAR_STABLE_MS` 内 stats 签名不变才算就绪，避免把 0 缓存住。
 */
const avatarStable = new WeakMap<Element, { sig: string; since: number }>();
const AVATAR_STABLE_MS = 350;

/** 清空缓存（测试 / revoke 时用；不派发任何事件） */
export function resetHoverCache(): void {
  cache.clear();
  pending.clear();
}

/**
 * 读取某入口隐藏原站 `.v-popover` 的**最新**模型（不派发事件、不缓存）。
 * 头像统计（关注 / 粉丝 / 动态）由 B站 多个异步接口回填，首次渲染后仍可能继续变化，
 * 浮层打开期间由 `useHoverIntent` 定时调用本函数同步最新数字。
 */
export function readHoverModel(doc: Document, key: HoverKey): HoverPanelModel | null {
  try {
    const cached = cache.get(key);
    const vpop =
      (cached && cached.isConnected ? cached : null) ??
      resolveOriginalWrapper(doc, key)?.querySelector('.v-popover') ??
      null;
    if (!vpop) return null;
    normalizeVpopProtocols(vpop);
    const extracted = extractHoverPanel(key, vpop);
    if (extracted && !isEmptyHoverModel(extracted)) return extracted;
    const generic = genericListFromVpop(vpop);
    return generic && !isEmptyHoverModel(generic) ? generic : null;
  } catch {
    return null;
  }
}

/**
 * P7 残余：原站**隐藏** `.v-popover` 子树偶尔带 `http://` 图片（漫画 `.manga-left-item-img` 内联
 * `background-image` 等，B站 接口偶发）—— 我们派发 mouseenter 让原站渲染它时浏览器会记 Mixed Content。
 * 只在**该隐藏 vpop 子树内**把 `http://` 归一成 `https://`（style 属性 / `img[src]` / `source[srcset]`）：
 * 一次性、幂等、不触碰其它 B站 节点（可见 UI 的图片另由 `safeImgSrc` 处理）。
 */
export function normalizeVpopProtocols(vpop: Element): void {
  try {
    for (const el of Array.from(vpop.querySelectorAll<HTMLElement>('[style*="http://"]'))) {
      const style = el.getAttribute('style');
      if (style && style.includes('http://')) {
        el.setAttribute('style', style.replace(/http:\/\//g, 'https://'));
      }
    }
    for (const img of Array.from(vpop.querySelectorAll<HTMLImageElement>('img[src^="http://"]'))) {
      const src = img.getAttribute('src');
      if (src && src.startsWith('http://')) {
        img.setAttribute('src', `https://${src.slice('http://'.length)}`);
      }
    }
    for (const source of Array.from(
      vpop.querySelectorAll<HTMLSourceElement>('source[srcset*="http://"]'),
    )) {
      const srcset = source.getAttribute('srcset');
      if (srcset && srcset.includes('http://')) {
        source.setAttribute('srcset', srcset.replace(/http:\/\//g, 'https://'));
      }
    }
  } catch {
    // 受限环境：忽略
  }
}

/**
 * 把原入口选择器归一成「包含 `.v-popover` 的 wrapper」：
 * 直接命中 `.v-popover-wrap` → 它自己；否则 `closest('.v-popover-wrap')`；
 * 再退：`avatar` 用 `.header-avatar-wrap`，其余**只留在入口节点自身**（不回退公共祖先，
 * 否则 `querySelector('.v-popover')` 会取到其它入口的浮层）；vip 主选择器未命中时退 `.vip-entry`。
 * 缺元素返回 null。
 */
export function resolveOriginalWrapper(doc: Document, key: HoverKey): Element | null {
  try {
    let el = doc.querySelector(ORIG_HOVER_WRAPPERS[key]);
    if (!el && key === 'vip') el = doc.querySelector('.vip-entry');
    if (!el) return null;
    if (el.matches('.v-popover-wrap')) return el;
    const closest = el.closest('.v-popover-wrap');
    if (closest) return closest;
    if (key === 'avatar') {
      return doc.querySelector('.header-avatar-wrap') ?? el;
    }
    return el;
  } catch {
    return null;
  }
}

/**
 * wrapper 里已有「就绪」的 `.v-popover` → 返回它。
 * 就绪 = extract 结果满足 `isHoverModelReady(key, model)`（按入口阈值）；extract 返回空/失败时，
 * generic 链接列表需 ≥ `GENERIC_READY_MIN` 条。拿到 `.v-popover` 先做一次协议归一（P7 残余）。
 */
function findReadyVpop(wrapper: Element, key: HoverKey): Element | null {
  const vpop = wrapper.querySelector('.v-popover');
  if (!vpop) return null;
  normalizeVpopProtocols(vpop);
  try {
    const extracted = extractHoverPanel(key, vpop);
    if (extracted && !isEmptyHoverModel(extracted)) {
      // 有部分模型但不满足入口阈值（如动态 1 条 / 收藏仅文件夹）→ 继续轮询，不拿 generic 提前放行
      if (!isHoverModelReady(key, extracted)) return null;
      if (key === 'avatar') {
        const sig =
          extracted.kind === 'accountPanel'
            ? extracted.stats.map((s) => `${s.label}=${s.value}`).join('|')
            : '';
        const prev = avatarStable.get(vpop);
        if (!prev || prev.sig !== sig) {
          avatarStable.set(vpop, { sig, since: Date.now() });
          return null;
        }
        if (Date.now() - prev.since < AVATAR_STABLE_MS) return null;
      }
      return vpop;
    }
    const generic = genericListFromVpop(vpop);
    if (generic && generic.kind === 'linkList' && generic.items.length >= GENERIC_READY_MIN) {
      return vpop;
    }
  } catch {
    // 忽略：继续等 / 超时
  }
  return null;
}

/**
 * 超时时用：`.v-popover` 已有**部分非空**内容 → 返回节点（渲染部分内容，不缓存、下次 hover 重试）；
 * 完全无内容 / 无节点 → null（调用方走 fallback + warn）。
 */
function findPartialVpop(wrapper: Element, key: HoverKey): Element | null {
  const vpop = wrapper.querySelector('.v-popover');
  if (!vpop) return null;
  normalizeVpopProtocols(vpop);
  try {
    const extracted = extractHoverPanel(key, vpop);
    if (extracted && !isEmptyHoverModel(extracted)) return vpop;
    const generic = genericListFromVpop(vpop);
    if (generic && !isEmptyHoverModel(generic)) return vpop;
  } catch {
    // 忽略
  }
  return null;
}

/** 向该入口的派发目标（`DISPATCH_SELECTORS` 命中内层节点时派发给内层）派发 mouseenter + mouseover */
function dispatchHover(wrapper: Element, key: HoverKey): void {
  try {
    const selector = DISPATCH_SELECTORS[key];
    const target = (selector ? wrapper.querySelector(selector) : null) ?? wrapper;
    target.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
    target.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
  } catch {
    // 受限环境（事件构造失败）：静默；调用方会超时返回 null
  }
}

/**
 * 触发某入口的原站 hover 逻辑并等 `.v-popover` 就绪。
 *
 * - 已缓存（且仍 connected）→ 直接返回（**只缓存就绪完整的结果**；部分/兜底不缓存，下次可重试）；
 * - 缺 wrapper → 返回 null（不缓存，可重试）；
 * - 派发 mouseenter / mouseover → 立即检查一次 → 每 20ms 轮询，直到
 *   `wrapper.querySelector('.v-popover')` 存在且模型满足 `isHoverModelReady(key, model)`（或 generic ≥2 条链接），
 *   或超时（默认 4000ms）→ 超时：有部分非空模型返回该节点（不缓存）；完全无内容 → null。
 */
export function triggerHover(
  doc: Document,
  key: HoverKey,
  opts: { timeoutMs?: number | undefined } = {},
): Promise<Element | null> {
  const cached = cache.get(key);
  if (cached && cached.isConnected) return Promise.resolve(cached);

  const inflight = pending.get(key);
  if (inflight) return inflight;

  const wrapper = resolveOriginalWrapper(doc, key);
  if (!wrapper) return Promise.resolve(null);

  const immediate = findReadyVpop(wrapper, key);
  if (immediate) {
    cache.set(key, immediate);
    return Promise.resolve(immediate);
  }

  dispatchHover(wrapper, key);
  // 原站可能在派发后同步渲染出隐藏 vpop → 立刻做一次协议归一（轮询里也会再做，幂等）
  const rendered = wrapper.querySelector('.v-popover');
  if (rendered) normalizeVpopProtocols(rendered);

  const timeoutMs =
    typeof opts.timeoutMs === 'number' && Number.isFinite(opts.timeoutMs) && opts.timeoutMs > 0
      ? opts.timeoutMs
      : HOVER_WAIT_MS;

  const task = new Promise<Element | null>((resolve) => {
    const started = Date.now();
    const poll = (): void => {
      const ready = findReadyVpop(wrapper, key);
      if (ready) {
        cache.set(key, ready);
        resolve(ready);
        return;
      }
      if (Date.now() - started >= timeoutMs) {
        // 部分内容（未达阈值）→ 返回节点渲染部分、不缓存、不 warn；完全无内容 → null
        resolve(findPartialVpop(wrapper, key));
        return;
      }
      setTimeout(poll, HOVER_POLL_MS);
    };
    poll();
  }).finally(() => {
    pending.delete(key);
  });

  pending.set(key, task);
  return task;
}

/** 原站动作等待上限（ms；切换 tab / 文件夹后等内容刷新，B站 收藏夹切换是异步接口） */
const ACTION_WAIT_MS = 2500;
/** 订阅 / 头像操作等无明确内容变化的动作：固定等一小段让原站处理完 */
const ACTION_SETTLE_MS = 450;
/** 切换后内容为空（空收藏夹 / 空 tab）时，连续空这么久才认为确实为空 */
const ACTION_EMPTY_STABLE_MS = 400;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * 视频列表内容签名（收藏 / 历史卡片的**标题**序列）。
 * ⚠️ 不用 href：实测 B站 切换收藏夹时会**立刻**把旧卡片的 href / data-mod 改写成目标文件夹的
 * （如 歌 → 稍后再看 时先出现 `list/watchlater?oid=undefined&bvid=旧BV`），但标题/封面/作者要等
 * 接口返回（~400ms）后才换 → 只看 href 会过早判定「已切换」，把旧视频配到新文件夹下。
 */
function contentSignature(vpop: Element): string {
  try {
    const cards = Array.from(
      vpop.querySelectorAll('a.header-fav-card, a.header-history-card'),
    ).slice(0, 6);
    const titles = cards.map((a) => {
      const titleEl = a.querySelector(
        '.header-fav-card__info--title, .header-history-card__info--title, [class*="title"]',
      );
      return (titleEl?.textContent ?? '').replace(/\s+/g, ' ').trim();
    });
    if (titles.some((t) => t !== '')) return titles.join('|');
    return cards.map((a) => a.getAttribute('href') ?? '').join('|');
  } catch {
    return '';
  }
}

/**
 * 动作 → 隐藏原站 `.v-popover` 里的点击目标。
 * ⚠️ 序号与 `hover-extract.ts` 的提取顺序严格一致（同一组 querySelectorAll）。
 */
function actionTarget(vpop: Element, action: HoverAction): HTMLElement | null {
  try {
    switch (action.type) {
      case 'historyTab':
        return vpop.querySelectorAll<HTMLElement>('.header-tabs-panel__item')[action.index] ?? null;
      case 'favFolder': {
        const nav = vpop.querySelector('.favorite-panel-popover__nav') ?? vpop;
        return (
          nav.querySelectorAll<HTMLElement>('.tab-item:not(.tab-item--all)')[action.index] ?? null
        );
      }
      case 'matchSubscribe':
        return (
          vpop.querySelectorAll<HTMLElement>('.match-right-notify-list .sub-button')[
            action.index
          ] ?? null
        );
      case 'avatarAction':
        return (
          vpop.querySelectorAll<HTMLElement>('.links-item .single-link-item, .logout-item')[
            action.index
          ] ?? null
        );
      default:
        return null;
    }
  } catch {
    return null;
  }
}

interface ActionWaitState {
  emptySince: number;
  lastSig: string;
}

/** 收藏夹 tab 名 → 该文件夹卡片应有的 `data-mod`（B站 收藏夹接口乱序返回时用来校验内容归属） */
function expectedFavDataMod(folderName: string): string | null {
  if (folderName.includes('稍后再看')) return 'top_right_bar_window_view_later';
  if (folderName.includes('默认收藏夹')) return 'top_right_bar_window_default_collection';
  return 'top_right_bar_window_custom_collection';
}

/** 切换类动作是否已生效（高亮已切 + 内容确实换成新列表 + 归属正确 + 连续两次签名一致 / 稳定为空） */
function actionSettled(
  key: HoverKey,
  vpop: Element,
  action: HoverAction,
  beforeSig: string,
  state: ActionWaitState,
): boolean {
  try {
    const extracted = extractHoverPanel(key, vpop);
    if (!extracted) return false;
    let activeOk = false;
    let itemCount = 0;
    if (action.type === 'historyTab') {
      activeOk = extracted.kind === 'historyList' && extracted.activeTab === action.index;
      if (extracted.kind === 'historyList') itemCount = extracted.items.length;
    } else if (action.type === 'favFolder') {
      activeOk = extracted.kind === 'favPanel' && extracted.folders[action.index]?.active === true;
      if (extracted.kind === 'favPanel') {
        itemCount = extracted.items.length;
        // ⚠️ B站 收藏夹接口可能乱序返回（点稍后再看后再点别的文件夹，旧请求后到把内容覆盖成别的文件夹）→
        // 用卡片 `data-mod` 校验归属：view_later / default_collection / custom_collection
        const folderName = extracted.folders[action.index]?.name ?? '';
        const expected = expectedFavDataMod(folderName);
        const card = vpop.querySelector('a.header-fav-card');
        const mod = card?.getAttribute('data-mod') ?? '';
        if (expected && mod && mod !== expected) {
          state.emptySince = 0;
          state.lastSig = '';
          return false;
        }
      }
    }
    if (!activeOk) {
      state.emptySince = 0;
      state.lastSig = '';
      return false;
    }
    // ⚠️ 关键：B站 点文件夹后「高亮」立即切换、视频列表是异步拉取的 → 必须等内容签名变化
    // （否则会拿旧文件夹的视频配新文件夹标题 → 看起来「跳错收藏夹」）
    const sig = contentSignature(vpop);
    const changed = sig !== beforeSig;
    if (!changed) {
      state.emptySince = 0;
      state.lastSig = sig;
      return false;
    }
    if (itemCount === 0) {
      if (state.emptySince === 0) state.emptySince = Date.now();
      state.lastSig = sig;
      return Date.now() - state.emptySince >= ACTION_EMPTY_STABLE_MS;
    }
    state.emptySince = 0;
    // 连续两次轮询签名一致才算稳定（防止异步列表分两批渲染时拿到半截内容）
    const stable = sig === state.lastSig;
    state.lastSig = sig;
    return stable;
  } catch {
    return false;
  }
}

/**
 * 在**隐藏的原站 `.v-popover`** 上执行一个动作（派发 click，复用 B站 自己的处理逻辑）：
 * - `historyTab` / `favFolder`：点击后轮询直到高亮切换 **且视频内容签名变化 + 归属正确 + 稳定**（上限 2500ms）
 *   → 调用方重新 extract；
 * - `matchSubscribe` / `avatarAction`：点击后固定等 450ms 让原站处理完 → 调用方重新 extract。
 * 找不到 vpop / 目标节点 → 返回 null（调用方保持旧模型，不报错）。
 */
export async function triggerHoverAction(
  doc: Document,
  key: HoverKey,
  action: HoverAction,
): Promise<Element | null> {
  try {
    const wrapper = resolveOriginalWrapper(doc, key);
    const cached = cache.get(key);
    const vpop =
      (cached && cached.isConnected ? cached : null) ??
      wrapper?.querySelector('.v-popover') ??
      null;
    if (!vpop) return null;
    const target = actionTarget(vpop, action);
    if (!target) return null;
    const beforeSig = contentSignature(vpop);
    target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    if (action.type === 'historyTab' || action.type === 'favFolder') {
      const started = Date.now();
      const state: ActionWaitState = { emptySince: 0, lastSig: beforeSig };
      while (Date.now() - started < ACTION_WAIT_MS) {
        await sleep(60);
        if (actionSettled(key, vpop, action, beforeSig, state)) break;
      }
    } else {
      await sleep(ACTION_SETTLE_MS);
    }
    const latest = wrapper?.querySelector('.v-popover') ?? null;
    return latest ?? vpop;
  } catch {
    return null;
  }
}

/** 动态浮层原站滚动容器（B站 自身监听 scroll 追加下一批历史动态） */
export const DYNAMIC_SCROLL_CONTAINER_ID = 'biliHeaderDynScrollCon';

/**
 * 动态浮层「下滑加载更多」：向隐藏原站 `#biliHeaderDynScrollCon` 派发 `scroll`，
 * 复用 B站 自己的懒加载逻辑（不新增接口），等条目数超过 `currentCount` 后返回 vpop 供重新提取。
 * 已到底（只剩「查看全部动态」）→ 条目数不再增长，超时返回 null，调用方保持现有列表。
 */
export async function requestMoreDynamic(
  doc: Document,
  currentCount: number,
  timeoutMs = 1800,
): Promise<Element | null> {
  try {
    const scroll = doc.querySelector<HTMLElement>(`#${DYNAMIC_SCROLL_CONTAINER_ID}`);
    const vpop = resolveOriginalWrapper(doc, 'dynamic')?.querySelector('.v-popover') ?? null;
    if (!scroll || !vpop) return null;
    scroll.dispatchEvent(new Event('scroll', { bubbles: true }));
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      const extracted = extractHoverPanel('dynamic', vpop);
      if (extracted?.kind === 'feedList' && extracted.items.length > currentCount) return vpop;
      await sleep(60);
    }
    return null;
  } catch {
    return null;
  }
}
