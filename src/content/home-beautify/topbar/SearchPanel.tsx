/**
 * 搜索下拉面板（v3.1，MIUIX 柔光玻璃）：联想词 / 搜索历史 / 热搜。
 *
 * - 数据来自 `search-proxy`（读隐藏的原站 `.search-panel`，请求是 B站 自己发的）；
 * - 联想词：高亮前缀（`--mui-color-primary-text`）+ 其余文字；
 * - 默认态（空 query + 聚焦）：搜索历史（胶囊 chips + 单条删除）+ bilibili 热搜（序号 + 标题）；
 * - 键盘：`activeIndex` 由 TopbarApp 维护（↑↓ 移动、Enter 选中），鼠标移入同步高亮；
 * - 点击项 / 按 Enter → 由 TopbarApp 跳 `search.bilibili.com/all?keyword=…`。
 */
import type { JSX } from 'preact';
import { Icon } from '@ui-kit/Icon';
import type { SearchPanelAction, SearchPanelData } from '../search-proxy';

export interface SearchPanelProps {
  data: SearchPanelData | null;
  open: boolean;
  /** 当前输入框内容（用于即时校正旧联想词的高亮 / 过滤，不等 B站 下一轮响应；ADR 0073） */
  query: string;
  /** 当前键盘高亮项（在「扁平列表」里的下标；-1 无） */
  activeIndex: number;
  onSelect(text: string): void;
  onHoverIndex(index: number): void;
  onAction(action: SearchPanelAction): void;
}

/** 去空白 + 小写化，并保留原串下标映射（B站 对「win 11」高亮「win11」） */
function compactWithMap(text: string): { compact: string; map: number[] } {
  let compact = '';
  const map: number[] = [];
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i] ?? '';
    if (/\s/.test(ch)) continue;
    compact += ch.toLowerCase();
    map.push(i);
  }
  return { compact, map };
}

/** 在当前 query 里定位联想词中的匹配区间（忽略空白 / 大小写）；无匹配 → null */
function matchRange(text: string, query: string): { start: number; end: number } | null {
  const q = compactWithMap(query).compact;
  if (q === '') return null;
  const t = compactWithMap(text);
  const pos = t.compact.indexOf(q);
  if (pos < 0) return null;
  const start = t.map[pos];
  const last = t.map[pos + q.length - 1];
  if (start === undefined || last === undefined) return null;
  return { start, end: last + 1 };
}

/** 当前 query 下应展示的联想词（旧结果按当前 query 过滤；过滤为空则保留原列表） */
export function visibleSuggestions(
  data: SearchPanelData | null,
  query: string,
): { text: string; highlight: string }[] {
  if (!data || data.kind !== 'suggestions') return [];
  const q = query.trim();
  if (q === '') return [];
  const matched = data.items.filter((item) => matchRange(item.text, q) !== null);
  return matched.length > 0 ? matched : data.items;
}

/** 扁平列表：联想词 / 历史 + 热搜（与 TopbarApp 的 Enter / ↑↓ 顺序一致） */
export function flattenSearchPanel(data: SearchPanelData | null, query = ''): string[] {
  if (!data) return [];
  if (data.kind === 'suggestions') return visibleSuggestions(data, query).map((item) => item.text);
  return [...data.history.map((item) => item.text), ...data.trending.map((item) => item.text)];
}

export function SearchPanel(props: SearchPanelProps): JSX.Element {
  const { data, open, activeIndex, onSelect, onHoverIndex, onAction } = props;
  const query = props.query.trim();
  const showSuggestions = data?.kind === 'suggestions' && query !== '';
  const showDefault = data?.kind === 'default' && query === '';
  const visible = open && (showSuggestions || showDefault);

  /**
   * 滚轮只作用于弹窗：Shadow DOM 内 wheel 在内容不足一屏 / 滚到边界时会链式滚动整个页面
   * （实测）。手动滚动面板并始终 preventDefault，配合 CSS `overscroll-behavior: contain`。
   */
  function handleWheel(ev: JSX.TargetedWheelEvent<HTMLDivElement>): void {
    ev.preventDefault();
    const el = ev.currentTarget;
    const max = el.scrollHeight - el.clientHeight;
    if (max > 0) {
      el.scrollTop = Math.min(Math.max(el.scrollTop + ev.deltaY, 0), max);
    }
  }

  return (
    <div
      class="pt-search-panel"
      hidden={!visible}
      role="listbox"
      aria-label="搜索建议"
      onWheel={handleWheel}
    >
      {showSuggestions ? (
        <div class="pt-sp-list">
          {visibleSuggestions(data, query).map((item, index) => {
            const range = matchRange(item.text, query);
            const before = range ? item.text.slice(0, range.start) : item.text;
            const hl = range ? item.text.slice(range.start, range.end) : '';
            const after = range ? item.text.slice(range.end) : '';
            const active = index === activeIndex;
            return (
              <button
                key={`${item.text}-${index}`}
                type="button"
                role="option"
                aria-selected={active}
                class={active ? 'pt-sp-item pt-sp-item--active' : 'pt-sp-item'}
                onMouseEnter={() => onHoverIndex(index)}
                onMouseDown={(ev) => ev.preventDefault()}
                onClick={() => onSelect(item.text)}
              >
                <Icon name="search" size={16} class="pt-sp-icon" />
                <span class="pt-sp-text">
                  {before}
                  {hl ? <em class="pt-sp-em">{hl}</em> : null}
                  {after}
                </span>
              </button>
            );
          })}
        </div>
      ) : showDefault ? (
        <div class="pt-sp-default">
          {data.history.length > 0 ? (
            <div class="pt-sp-section">
              <div class="pt-sp-head">
                <span class="pt-sp-title">搜索历史</span>
                <button
                  type="button"
                  class="pt-sp-clear"
                  onClick={() => onAction({ type: 'clearHistory' })}
                >
                  清空
                </button>
              </div>
              <div class="pt-sp-chips">
                {data.history.map((item, index) => {
                  const active = index === activeIndex;
                  return (
                    <span
                      key={`${item.text}-${index}`}
                      class={active ? 'pt-sp-chip pt-sp-chip--active' : 'pt-sp-chip'}
                    >
                      <button
                        type="button"
                        class="pt-sp-chip__main"
                        onMouseEnter={() => onHoverIndex(index)}
                        onMouseDown={(ev) => ev.preventDefault()}
                        onClick={() => onSelect(item.text)}
                      >
                        {item.text}
                      </button>
                      <button
                        type="button"
                        class="pt-sp-chip__x"
                        aria-label={`删除历史：${item.text}`}
                        onMouseDown={(ev) => ev.preventDefault()}
                        onClick={(ev) => {
                          ev.stopPropagation();
                          onAction({ type: 'removeHistory', index: item.index });
                        }}
                      >
                        <Icon name="close" size={12} />
                      </button>
                    </span>
                  );
                })}
              </div>
            </div>
          ) : null}
          {data.trending.length > 0 ? (
            <div class="pt-sp-section">
              <div class="pt-sp-head">
                <span class="pt-sp-title">bilibili 热搜</span>
              </div>
              <div class="pt-sp-list">
                {data.trending.map((item, index) => {
                  const flat = data.history.length + index;
                  const active = flat === activeIndex;
                  return (
                    <button
                      key={`${item.text}-${index}`}
                      type="button"
                      role="option"
                      aria-selected={active}
                      class={active ? 'pt-sp-item pt-sp-item--active' : 'pt-sp-item'}
                      onMouseEnter={() => onHoverIndex(flat)}
                      onMouseDown={(ev) => ev.preventDefault()}
                      onClick={() => onSelect(item.text)}
                    >
                      <span class={item.top ? 'pt-sp-rank pt-sp-rank--top' : 'pt-sp-rank'}>
                        {item.rank || index + 1}
                      </span>
                      <span class="pt-sp-text">{item.text}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
