/**
 * 搜索联想 / 搜索历史 / 热搜 —— 原站代理读取（v3.1）。
 *
 * 顶栏搜索框在 closed Shadow 内，B站 的原搜索逻辑在隐藏的 `.bili-header` 里。做法与 `hover-proxy` 一致：
 * 1. 把输入值同步到原站隐藏 input（native setter）并派发 `input`（需要时再派发 `focus`）→
 *    **B站 自己**去请求联想接口并渲染隐藏的 `.search-panel`（与未美化前完全同一请求，我们不新增接口）；
 * 2. 只读隐藏 `.search-panel` 的结构化数据（联想词 / 历史 / 热搜），由 `SearchPanel.tsx` 在 Shadow 内
 *    自绘 MIUIX 柔光玻璃风格的下拉面板；
 * 3. 「清空历史 / 删除单条历史」也是向隐藏 `.search-panel` 对应节点派发 click（复用 B站 自己的逻辑）。
 *
 * 不修改原 DOM 结构、不删除原节点、不监听原节点事件。
 */
import { ORIG_SEARCH_INPUT } from './selectors';

export interface SearchSuggestionItem {
  text: string;
  /** 高亮前缀（`.suggest_high_light` 的文本；可能为空） */
  highlight: string;
}

export interface SearchHistoryItem {
  text: string;
  /** 在隐藏 `.history-item` 列表里的序号（删除动作按它定位） */
  index: number;
}

export interface SearchTrendingItem {
  text: string;
  rank: string;
  /** 前 3 名（`.search-rank-top`） */
  top: boolean;
}

export type SearchPanelData =
  | { kind: 'suggestions'; items: SearchSuggestionItem[] }
  | { kind: 'default'; history: SearchHistoryItem[]; trending: SearchTrendingItem[] };

export type SearchPanelAction = { type: 'clearHistory' } | { type: 'removeHistory'; index: number };

/** 等原站联想结果的上限（ms；B站 自己的 suggest 接口通常 100-300ms 返回） */
export const SEARCH_PANEL_WAIT_MS = 1200;
/** 轮询间隔（ms） */
const SEARCH_POLL_MS = 40;
/** 清空 / 删除历史后等原站 DOM 刷新的时间（ms） */
const SEARCH_ACTION_SETTLE_MS = 220;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normText(raw: string | null | undefined): string {
  return (raw ?? '').replace(/\s+/g, ' ').trim();
}

/** 查询 / 高亮比较用的归一化键（忽略大小写与空白；B站 对「win 11」高亮为「win11」） */
function queryKey(raw: string): string {
  return raw.replace(/\s+/g, '').toLowerCase();
}

/**
 * 联想结果是否**确实对应当前 query**（ADR 0073）。
 *
 * 旧判据 `item.text.includes(query)` 在连续输入时会把上一轮旧结果误判为新鲜：
 * 输入 `wi` 后追加 `n` → 旧结果里的 `winter / windows` 文本都包含 `win`，于是立刻返回
 * 旧面板（高亮仍是 `wi`）→ 联想框滞后于输入框。
 * B站 对当前 query 的联想会把 `.suggest_high_light` 更新为完整 query（忽略空白 / 大小写），
 * 因此这里以「高亮归一化后等于当前 query」作为新鲜判据；没有高亮节点的改版才退回文本包含。
 */
function suggestionsMatchQuery(
  data: Extract<SearchPanelData, { kind: 'suggestions' }>,
  trimmed: string,
): boolean {
  const key = queryKey(trimmed);
  if (key === '') return false;
  const highlights = data.items
    .map((item) => queryKey(item.highlight))
    .filter((highlight) => highlight !== '');
  if (highlights.some((highlight) => highlight === key)) return true;
  if (highlights.length === 0) {
    return data.items.some((item) => queryKey(item.text).includes(key));
  }
  return false;
}

/**
 * 原站搜索框：
 * - 搜索结果页（ADR 0058）：`.search-input-el`（页面搜索框的 input；优先！搜索页的 mini header 里
 *   还藏着一个 `.center-search-container input.nav-search-input`，它连的是空的 `nav-search-panel`，
 *   若先命中它就会出现「联想框一直停在首页/初始关键词」的 bug）；
 * - 首页：`.center-search-container input`（兜底 `.nav-search-input`）。
 */
export function findOriginalSearchInput(doc: Document): HTMLInputElement | null {
  try {
    return (
      doc.querySelector<HTMLInputElement>('.search-input-el') ??
      doc.querySelector<HTMLInputElement>(ORIG_SEARCH_INPUT) ??
      doc.querySelector<HTMLInputElement>('.nav-search-input')
    );
  } catch {
    return null;
  }
}

/**
 * 原站隐藏搜索面板：
 * - 搜索结果页有**两个** `.search-panel`（mini header 的 `nav-search-panel` 是空壳 +
 *   页面搜索框的 `search-panel-popover` 才是真数据）→ 优先 `search-panel-popover`；
 * - 首页只有 `.search-panel`。
 */
function findOriginalSearchPanel(doc: Document): HTMLElement | null {
  try {
    return (
      doc.querySelector<HTMLElement>('.search-panel.search-panel-popover') ??
      doc.querySelector<HTMLElement>('.search-panel')
    );
  } catch {
    return null;
  }
}

/**
 * 把输入值写进原站隐藏 input 并派发 `input`（+ 可选 `focus`）→ 触发 B站 自己的联想 / 历史 / 热搜渲染。
 * 用 `HTMLInputElement.prototype.value` 的 native setter：Vue 的 v-model 监听依赖 input 事件。
 */
export function syncOriginalSearchInput(
  doc: Document,
  value: string,
  options: { focus?: boolean | undefined } = {},
): boolean {
  const input = findOriginalSearchInput(doc);
  if (!input) return false;
  try {
    const setter = Object.getOwnPropertyDescriptor(
      doc.defaultView?.HTMLInputElement?.prototype ?? HTMLInputElement.prototype,
      'value',
    )?.set;
    if (setter) setter.call(input, value);
    else input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    if (options.focus === true) input.dispatchEvent(new Event('focus', { bubbles: true }));
    return true;
  } catch {
    return false;
  }
}

/**
 * 读取隐藏 `.search-panel`：
 * - 有 `.suggestions .suggest-item` → `{ kind: 'suggestions' }`（联想词 + 高亮前缀）；
 * - 否则读 `.history .history-item` 与 `.trending .trending-item` → `{ kind: 'default' }`；
 * - 两者都没有 → `null`。
 */
export function readOriginalSearchPanel(doc: Document): SearchPanelData | null {
  const panel = findOriginalSearchPanel(doc);
  if (!panel) return null;
  try {
    const suggestions: SearchSuggestionItem[] = [];
    for (const el of Array.from(panel.querySelectorAll('.suggestions .suggest-item'))) {
      const text = normText(el.textContent);
      if (!text) continue;
      const highlight = normText(el.querySelector('.suggest_high_light')?.textContent);
      if (suggestions.some((item) => item.text === text)) continue;
      suggestions.push({ text, highlight });
      if (suggestions.length >= 10) break;
    }
    if (suggestions.length > 0) return { kind: 'suggestions', items: suggestions };

    const history: SearchHistoryItem[] = [];
    Array.from(panel.querySelectorAll('.history .history-item')).forEach((el, index) => {
      const text =
        normText(el.querySelector('.history-text')?.textContent) || normText(el.textContent);
      if (!text) return;
      if (history.some((item) => item.text === text)) return;
      history.push({ text, index });
    });
    const trending: SearchTrendingItem[] = [];
    for (const el of Array.from(panel.querySelectorAll('.trending .trending-item'))) {
      const text = normText(el.querySelector('.trending-text')?.textContent);
      if (!text) continue;
      const rankEl = el.querySelector('.trendings-rank');
      trending.push({
        text,
        rank: normText(rankEl?.textContent),
        top: rankEl?.classList.contains('search-rank-top') === true,
      });
      if (trending.length >= 10) break;
    }
    if (history.length === 0 && trending.length === 0) return null;
    return { kind: 'default', history, trending };
  } catch {
    return null;
  }
}

/**
 * 请求某个 query 的搜索面板数据（先同步隐藏 input，再轮询等 B站 自己的结果到位）：
 * - 非空 query：等到 `.suggestions` 的高亮已切换为当前 query（避免读到上一轮旧结果 / 旧高亮）；
 * - 空 query：等到历史 / 热搜出现（聚焦态默认面板）。
 * 超时仍无匹配内容 → 返回 null（不把旧 query 的结果配给新输入）。
 */
export async function requestSearchPanel(
  doc: Document,
  query: string,
  options: { timeoutMs?: number | undefined } = {},
): Promise<SearchPanelData | null> {
  const value = query;
  const trimmed = value.trim();
  const focused = syncOriginalSearchInput(doc, value, { focus: true });
  if (!focused) return null;
  const timeoutMs =
    typeof options.timeoutMs === 'number' &&
    Number.isFinite(options.timeoutMs) &&
    options.timeoutMs > 0
      ? options.timeoutMs
      : SEARCH_PANEL_WAIT_MS;
  const started = Date.now();
  let last: SearchPanelData | null = null;
  let historyOnlySince: number | null = null;
  while (Date.now() - started <= timeoutMs) {
    const data = readOriginalSearchPanel(doc);
    if (data) last = data;
    if (data) {
      if (data.kind === 'suggestions') {
        // 空 query 时不应显示联想；非空 query 时必须确认高亮已是当前 query（不是上一轮旧结果）
        if (trimmed !== '') {
          if (suggestionsMatchQuery(data, trimmed)) return data;
        } else {
          // 空 query 却读到 suggestions：B站 还没切回历史/热搜 → 继续等
        }
      } else if (trimmed === '') {
        // 空 query 默认面板：B站 先渲染历史、稍后才补热搜 → 有历史无热搜时最多再等 400ms
        if (data.trending.length > 0 || data.history.length === 0) return data;
        if (historyOnlySince === null) historyOnlySince = Date.now();
        else if (Date.now() - historyOnlySince >= 400) return data;
      }
    }
    await sleep(SEARCH_POLL_MS);
  }
  if (!last) return null;
  if (trimmed === '') return last.kind === 'default' ? last : null;
  // 超时仍只有旧 query 的联想（高亮不匹配）→ 宁可不显示，也不把旧高亮配给新输入
  return last.kind === 'suggestions' && suggestionsMatchQuery(last, trimmed) ? last : null;
}

/**
 * 提交搜索：复用原站**同一个搜索框所在容器**里的提交按钮（首页 `#nav-searchform .nav-search-btn`，
 * 搜索页 `.search-input-wrap .search-button` 等），让 B站 自己把关键词写入搜索历史并处理跳转。
 * 直接 `location.assign` 会绕过原站提交 handler，导致历史不新增（实测）。
 *
 * ## ⚠️ 不能全局兜底到 `#nav-searchform .nav-search-btn`（ADR 0076）
 *
 * 搜索结果页有两个搜索框：页面搜索框 `.search-input-el`（旁边是 `.search-button`，不在 `<form>` 里）
 * 与 mini header 的隐藏 `#nav-searchform .nav-search-input`。旧实现只找 `input.closest('form')`，
 * 对 `.search-input-el` 得到 `null`，于是兜底点了 `#nav-searchform .nav-search-btn` ——
 * 那个按钮提交的是**另一个 input** 的值（空 / 占位热搜 / 上一轮搜索词），结果选了联想词
 * 「极客湾Geekerwan」却跳去「沃玛」的搜索结果页。现在只在输入框所属容器内找按钮。
 * 返回是否找到原站提交出口；调用方仍可 `navigate` 兜底。
 */
export function submitOriginalSearch(doc: Document, query: string): boolean {
  const input = findOriginalSearchInput(doc);
  if (!input) return false;
  try {
    const setter = Object.getOwnPropertyDescriptor(
      doc.defaultView?.HTMLInputElement?.prototype ?? HTMLInputElement.prototype,
      'value',
    )?.set;
    if (setter) setter.call(input, query);
    else input.value = query;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('focus', { bubbles: true }));
    const form = input.closest('form');
    const container =
      form ??
      input.closest('.search-input-wrap, .search-input, .search-input-container') ??
      input.parentElement;
    const btnSelector = '.search-button, .nav-search-btn, [class*="search-btn"], [type="submit"]';
    const btn =
      container?.querySelector<HTMLElement>(btnSelector) ??
      form?.querySelector<HTMLElement>(btnSelector);
    if (btn) {
      btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      return true;
    }
    if (form) {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

/**
 * 在隐藏 `.search-panel` 上执行动作（清空历史 / 删除单条历史），等原站刷新后返回最新面板数据。
 * 找不到面板或目标节点 → 返回 null（调用方保持旧面板或关闭）。
 */
export async function clickOriginalSearchAction(
  doc: Document,
  action: SearchPanelAction,
): Promise<SearchPanelData | null> {
  const panel = findOriginalSearchPanel(doc);
  if (!panel) return null;
  try {
    let target: HTMLElement | null = null;
    if (action.type === 'clearHistory') {
      target = panel.querySelector<HTMLElement>('.history .clear');
    } else {
      const items = panel.querySelectorAll<HTMLElement>('.history .history-item');
      const item = items[action.index] ?? null;
      target = item?.querySelector<HTMLElement>('.close') ?? item;
    }
    if (!target) return null;
    target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    await sleep(SEARCH_ACTION_SETTLE_MS);
    return readOriginalSearchPanel(doc);
  } catch {
    return null;
  }
}
