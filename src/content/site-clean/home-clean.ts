/**
 * 首页净化 —— 按实测重做（ADR 0031）。
 *
 * ## 与广告清理的分工
 *
 * | 模块 | 管什么 | 判据 |
 * | --- | --- | --- |
 * | `ads.ts` | **广告**（链接指向 `cm.bilibili.com`） | 商业推广 |
 * | **本文件** | **专题推荐位**（`.floor-single-card` 的 `.badge` 分类） | 内容推荐，不是广告 |
 *
 * 两者都作用于首页，但语义不同：广告是"不该出现的内容"，
 * 分类推荐是"用户可能不想要的内容"。用户 2026-12-26 调整默认设置：
 * 默认隐藏全部 9 个实测专题分类（直播 / 番剧 / 国创 / 综艺 / 课堂 / 电影 / 电视剧 / 纪录片 / 漫画）。
 *
 * ## 为什么 JS + CSS 两层
 *
 * 分类只能靠 `.badge` 的**文本**判断（B站 的卡片本身不带分类标识），
 * CSS 无法按文本选中元素。所以：
 *   - **JS**：读 badge 文本 → 打 `data-pluma-cat="番剧"` 标记
 *   - **CSS**：按 `hideCategories` 生成 `[data-pluma-cat="番剧"] { display:none }`
 *
 * 隐藏用 `display:none` 而非删节点：不干扰 B站 自己的分页计数。
 *
 * ## 分类清单的来源
 *
 * 见 `home-selectors.ts` 文件头：**实测**（滚动 80 步、448 张卡片、两个独立 session）。
 * **不要**改回上游那份 37 项清单。
 */

import type { CleanPreferences } from './clean-options';
import {
  CATEGORY_MARK_ATTR,
  FEED_CONTAINER_SELECTOR,
  FLOOR_CARD_SELECTOR,
  HOME_CLEAN_STYLE_ID,
  isObservedCategory,
  SWIPE_SELECTOR,
} from './home-selectors';

function markCard(card: HTMLElement): boolean {
  const badge = card.querySelector('.badge')?.textContent?.trim();
  if (!isObservedCategory(badge)) return false;
  if (card.getAttribute(CATEGORY_MARK_ATTR) === badge) return false;
  card.setAttribute(CATEGORY_MARK_ATTR, badge);
  return true;
}

/**
 * 给专题推荐位打上分类标记。
 *
 * 只读 `.badge` 文本、只写 `data-pluma-cat`，**不删除任何节点**。
 *
 * 传 `roots`（增量扫描，ADR 0072）：只在这些新增子树里找 `.floor-single-card` ——
 * 首页无限滚动时每个 mutation 批次不再整页 `querySelectorAll('.floor-single-card')`。
 * 不传时仍是整页全量扫描（首屏 / 用户勾选隐藏分类时补标已有卡片）。
 *
 * @returns 本次新标记的卡片数
 */
export function markCategoryCards(doc: Document = document, roots?: readonly Node[]): number {
  let marked = 0;
  if (roots && roots.length > 0) {
    const seen = new Set<Element>();
    for (const node of roots) {
      if (!node || node.nodeType !== 1) continue;
      const el = node as Element;
      if (el.isConnected === false) continue;
      try {
        if (el.matches(FLOOR_CARD_SELECTOR) && !seen.has(el)) {
          seen.add(el);
          if (markCard(el as HTMLElement)) marked += 1;
        }
        if (typeof el.querySelectorAll === 'function') {
          for (const card of Array.from(el.querySelectorAll<HTMLElement>(FLOOR_CARD_SELECTOR))) {
            if (seen.has(card)) continue;
            seen.add(card);
            if (markCard(card)) marked += 1;
          }
        }
      } catch {
        // 极端节点：跳过
      }
    }
    return marked;
  }
  for (const card of Array.from(doc.querySelectorAll<HTMLElement>(FLOOR_CARD_SELECTOR))) {
    if (markCard(card)) marked += 1;
  }
  return marked;
}

/**
 * 生成首页净化样式。
 *
 * ## 分类值只从白名单出，不再拼用户输入
 *
 * `hideCategories` 已经过 `normalizeCleanPreferences` 的白名单过滤，
 * 但本函数**再过滤一次** —— 因为它是导出函数，可能被其它调用方直接调用。
 * 双重过滤的代价是一次 `includes`，换来"绝不把任意字符串拼进选择器"。
 */
export function buildHomeCleanCss(prefs: CleanPreferences): string {
  const rules: string[] = [];

  if (prefs.options.homeHideSwipe) {
    rules.push(`${SWIPE_SELECTOR} { display: none !important; }`);
  }

  for (const cat of prefs.hideCategories) {
    if (!isObservedCategory(cat)) continue;
    rules.push(`[${CATEGORY_MARK_ATTR}="${cat}"] { display: none !important; }`);
  }

  return rules.join('\n');
}

/** 应用/更新首页净化样式（幂等） */
export function applyHomeClean(prefs: CleanPreferences, doc: Document = document): void {
  let style = doc.getElementById(HOME_CLEAN_STYLE_ID) as HTMLStyleElement | null;
  if (!style) {
    style = doc.createElement('style');
    style.id = HOME_CLEAN_STYLE_ID;
    (doc.head ?? doc.documentElement)?.appendChild(style);
  }
  style.textContent = buildHomeCleanCss(prefs);
  // 有隐藏分类时顺手补齐已有卡片的 `data-pluma-cat` 标记（幂等）：
  // 面板的净化开关只调 `applyCleanNow()`（内部是 applyAdClean + applyHomeClean），
  // 不经过首页入口 `onChanged` 里的补标分支 —— 若页面加载时 hideCategories 为空
  // （观察器默认零标记），用户在面板首次勾选某个分类时 CSS 规则会空转，看起来「开关失败」。
  // 放在这里让「应用首页净化」成为自洽操作：样式与标记一起就位（ADR 0076）。
  if (prefs.hideCategories.length > 0) markCategoryCards(doc);
}

/**
 * 安装动态监听 —— 推荐流无限滚动，卡片持续插入。
 *
 * ## ⚠️ 必须等容器出现（2026-10-31 实测踩到）
 *
 * 入口是 `document_start`，那时 `.container` **必然还不存在**。
 * 首版只查一次就放弃，结果**一张卡都没标记**，且只在控制台留一行警告。
 * 现在改成：查不到就挂 document 级 observer 等它出现。
 *
 * ## 运行时开销收敛（ADR 0072）
 *
 * - **显式清空隐藏分类时零标记工作**：`hideCategories` 为空时标记分类对视觉毫无影响；
 *   旧实现每个 mutation 批次仍整页 `querySelectorAll('.floor-single-card')`（首页无限滚动时
 *   每次插入卡片都全量扫一遍）。现在回调先看 `getPrefs().hideCategories.length`，为空直接跳过；
 *   用户勾选隐藏分类时由入口 `markCategoryCards(document)` 补标一次已有卡片。
 * - **只扫新增子树 + rAF 合并**：新增节点收集成批（只收元素节点），下一帧再在批内查
 *   `.floor-single-card`，不再每批次全页查询。
 * - **容器出现后切到容器范围**：容器未出现时暂挂根节点观察器，容器一出现（或 15s 兜底超时）
 *   就断开根观察器、只观察 `.container` —— 不再监听整页 body 的所有 DOM 变化。
 *
 * @param getPrefs 读取当前偏好（供重扫时判断，避免无谓工作）
 * @param onGiveUp 15 秒仍未见容器时回调（ADR 0031：失效不许静默）
 */
export function installCleanObserver(
  getPrefs: () => CleanPreferences,
  doc: Document = document,
  onGiveUp?: () => void,
): { stop: () => void } {
  const observers: MutationObserver[] = [];
  const win = doc.defaultView ?? window;
  let pendingRoots: Node[] = [];
  let scheduled = false;
  let stopped = false;
  let containerAttached = false;
  let rootObserver: MutationObserver | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastSwitchCheck = Number.NEGATIVE_INFINITY;

  const attachTo = (root: Element): MutationObserver => {
    const ob = new MutationObserver(onMutations);
    ob.observe(root, { childList: true, subtree: true });
    observers.push(ob);
    return ob;
  };

  const tryAttachContainer = (): boolean => {
    if (containerAttached) return true;
    const now = Date.now();
    if (now - lastSwitchCheck < 250) return false;
    lastSwitchCheck = now;
    const container = doc.querySelector(FEED_CONTAINER_SELECTOR);
    if (!container) return false;
    containerAttached = true;
    if (rootObserver) {
      rootObserver.disconnect();
      const idx = observers.indexOf(rootObserver);
      if (idx >= 0) observers.splice(idx, 1);
      rootObserver = null;
    }
    attachTo(container);
    return true;
  };

  const flush = (): void => {
    scheduled = false;
    if (stopped) return;
    if (!containerAttached) tryAttachContainer();
    const batch = pendingRoots;
    pendingRoots = [];
    if (batch.length === 0) return;
    if (getPrefs().hideCategories.length === 0) return;
    markCategoryCards(doc, batch);
  };

  const schedule = (): void => {
    if (scheduled || stopped) return;
    scheduled = true;
    const raf = win.requestAnimationFrame;
    if (typeof raf === 'function') {
      try {
        raf.call(win, flush);
        return;
      } catch {
        // 继续走定时兜底
      }
    }
    setTimeout(flush, 16);
  };

  function onMutations(records: MutationRecord[]): void {
    if (stopped) return;
    for (const rec of records) {
      const added = rec.addedNodes;
      for (let i = 0; i < added.length; i += 1) {
        const node = added[i];
        if (node && node.nodeType === 1) pendingRoots.push(node);
      }
    }
    if (pendingRoots.length > 0) schedule();
  }

  const stop = (): void => {
    stopped = true;
    for (const ob of observers) ob.disconnect();
    observers.length = 0;
    rootObserver = null;
    pendingRoots = [];
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  // 初扫（容器可能已经在，也可能没有）；没勾选任何隐藏分类时跳过
  if (getPrefs().hideCategories.length > 0) markCategoryCards(doc);

  const container = doc.querySelector(FEED_CONTAINER_SELECTOR);
  if (container) {
    containerAttached = true;
    attachTo(container);
    return { stop };
  }

  /**
   * 容器未就绪：在 body（或 documentElement）上等它出现。
   * 一旦容器出现就切到容器范围（`flush` 里的 `tryAttachContainer`）。
   */
  const root = doc.body ?? doc.documentElement;
  if (root) rootObserver = attachTo(root);

  timer = setTimeout(() => {
    timer = null;
    if (stopped) return;
    if (!doc.querySelector(FEED_CONTAINER_SELECTOR)) {
      onGiveUp?.();
    }
  }, 15000);

  return { stop };
}

/** 供调试：当前已标记的卡片数（在页面控制台手动调用，无生产调用方） */
export function countMarkedCategories(doc: Document = document): number {
  return doc.querySelectorAll(`[${CATEGORY_MARK_ATTR}]`).length;
}

/**
 * ## 已删除：`listPresentCategories()`（2026-10-31）
 *
 * 它曾返回"当前页面上实际存在的分类"，注释写着"供设置页展示用"。
 * 但那个注释是**假的** —— 全项目零调用，经 `git grep` 确认（verifier 指出）。
 *
 * 而且**正确的做法恰恰不是它**：
 *
 * | 做法 | 后果 |
 * | --- | --- |
 * | 只列当前页存在的分类 | 首页默认只出现 7 类，**用户永远勾不到纪录片 / 漫画** —— 它们要滚很久才出现 |
 * | **列全量 `OBSERVED_CATEGORIES`（现做法）** | 9 项都在，勾了之后滚到时生效 |
 *
 * 所以设置页直接用 `OBSERVED_CATEGORIES`（`home-selectors.ts`），
 * 不依赖"此刻页面上有什么"。**别再把它加回来。**
 */
