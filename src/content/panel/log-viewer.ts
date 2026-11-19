/**
 * 二级「诊断日志」浮层（T04，方案 §3.2）。
 *
 * ## 为什么独立成文件
 *
 * 主界面 T03 只给摘要与入口；过滤 / 分级 / 就地展开都是**日志专用**交互，
 * 塞回 `diagnostics.ts` 会让主界面又长出一大块。本模块只消费已采集的
 * `logs` / `logsMeta`，不取数、不碰存储，也不写 `chrome.*`。
 *
 * ## 双重编码纪律（§4.2）
 *
 * 等级同时用**徽章文字 + 颜色 + 左侧 3px 色条**表达：
 * 色弱用户读文字，黑白打印读徽章与色条位置，不依赖单一颜色通道。
 * 单行渲染复用 T03 导出的 `logRow()`，本文件不复制第二份时间格式。
 */

import type { DiagEntry, LogLevel, LogSource, LogsMeta } from '@shared/types/diagnostics';
import {
  isLogLevel,
  normalizeLogLevel,
  sourceGroupOf,
  severityRank,
} from '@core/diagnostics/log-level';
import { summarizeLogs } from '@core/diagnostics/overview';
import { el } from './dom';
import { logRow } from './diagnostics';

/** 过滤卡的四种用户可见等级（C 归入 E，V 归入 I） */
type LogBucket = 'E' | 'W' | 'I' | 'D';

const BUCKETS: readonly LogBucket[] = ['E', 'W', 'I', 'D'];

const BUCKET_LABEL: Record<LogBucket, string> = {
  E: 'ERROR',
  W: 'WARNING',
  I: 'INFO',
  D: 'DEBUG',
};

const SOURCES: readonly LogSource[] = ['panel', 'background', 'content', 'isolated', 'login'];

/** 传给面板的初始过滤条件（返回时由面板保存，重进浮层恢复现场） */
export interface LogViewerFilters {
  levels: LogLevel[];
  source: LogSource | 'all';
  query: string;
}

export interface LogViewerActions {
  back: () => void;
  refresh: () => void;
  /** 导出当前可见范围；scope 形状与 T02 的 ExportScope 一致（含嵌套 filters） */
  exportLog: (scope: {
    description: string;
    filters: { levels: LogLevel[]; source: LogSource | 'all'; query: string };
    from: number;
    to: number;
    truncated: boolean;
  }) => void;
}

function bucketOfLevel(level: LogLevel): LogBucket {
  if (level === 'E' || level === 'C') return 'E';
  if (level === 'W') return 'W';
  if (level === 'D') return 'D';
  return 'I';
}

/** 与 `core/overview.summarizeLogs` 同一套推断：显式等级优先 */
function levelOf(entry: DiagEntry): LogLevel {
  return isLogLevel(entry.level)
    ? entry.level
    : normalizeLogLevel(String(entry?.step ?? ''), entry?.detail);
}

function sourceOf(entry: DiagEntry): LogSource {
  const raw = entry?.source;
  return typeof raw === 'string' && (SOURCES as readonly string[]).includes(raw)
    ? (raw as LogSource)
    : sourceGroupOf(String(entry?.step ?? ''));
}

/** 长文本按行、再按 200 字分块：一整条大文本节点在排查时无法选中/复制局部 */
function messageChunks(message: string): string[] {
  const out: string[] = [];
  for (const line of message.split('\n')) {
    if (line.length === 0) {
      out.push('');
      continue;
    }
    for (let i = 0; i < line.length; i += 200) out.push(line.slice(i, i + 200));
  }
  return out;
}

function clockText(at: number): string {
  const t = new Date(at);
  if (!Number.isFinite(t.getTime())) return '--:--:--';
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${pad(t.getHours())}:${pad(t.getMinutes())}:${pad(t.getSeconds())}`;
}

/**
 * 渲染二级日志页。所有交互点都 `stopPropagation()`：
 * 面板外侧钉住态用捕获阶段监听点击，浮层里的点击不能冒泡出去。
 */
export function logViewerPane(
  logs: readonly DiagEntry[],
  logsMeta: LogsMeta,
  filters: LogViewerFilters,
  actions: LogViewerActions,
): HTMLElement {
  /**
   * 数据层 `readDiag()` 恒返回**时间正序**（导出 / 分析脚本依赖它），
   * 只在展示层倒序：新的在上、老的在下。绝不改数据层顺序。
   */
  const entries = Array.isArray(logs) ? [...logs].reverse() : [];
  const selected = new Set<LogBucket>(
    filters.levels.length > 0 ? filters.levels.map(bucketOfLevel) : BUCKETS,
  );
  let source: LogSource | 'all' = filters.source;
  let query = filters.query;
  let expanded: DiagEntry | null = null;

  const box = el('div', 'tab-pane');

  const bar = el('div', 'sub-bar');
  const back = el('button', 'sub-back');
  back.type = 'button';
  back.appendChild(el('span', undefined, '返回'));
  back.addEventListener('click', (ev) => {
    ev.stopPropagation();
    ev.preventDefault();
    actions.back();
  });
  bar.appendChild(back);
  bar.appendChild(el('span', 'sub-title', '诊断日志'));
  const refresh = el('button', 'sub-back', '⟳');
  refresh.type = 'button';
  refresh.setAttribute('aria-label', '重新采集');
  refresh.addEventListener('click', (ev) => {
    ev.stopPropagation();
    ev.preventDefault();
    actions.refresh();
  });
  bar.appendChild(refresh);
  box.appendChild(bar);

  // ── 过滤卡：等级芯片 + 来源下拉 + 搜索 ──
  const filter = el('div', 'diag-filter');
  const chipRow = el('div', 'diag-filter-row');
  const totals = summarizeLogs(entries);
  const counts: Record<LogBucket, number> = {
    E: totals.error,
    W: totals.warning,
    I: totals.info,
    D: totals.debug,
  };
  const chipNodes = new Map<LogBucket, HTMLButtonElement>();
  for (const bucket of BUCKETS) {
    const chip = el('button', `diag-level-chip diag-level-chip-${bucket}`);
    chip.type = 'button';
    chip.appendChild(el('span', undefined, BUCKET_LABEL[bucket]));
    chip.appendChild(el('span', 'diag-level-count', String(counts[bucket])));
    chip.addEventListener('click', (ev) => {
      ev.stopPropagation();
      ev.preventDefault();
      if (selected.has(bucket)) selected.delete(bucket);
      else selected.add(bucket);
      renderBody();
    });
    chipNodes.set(bucket, chip);
    chipRow.appendChild(chip);
  }
  filter.appendChild(chipRow);
  /**
   * 日志页的 ERROR/WARNING/INFO/DEBUG 只数**日志等级**，
   * 与诊断主界面概览卡的"正常/需处理/异常/未知"（自检状态）不是同一口径。
   * 写清楚免得用户看到「概览异常 1、日志 ERROR 0」以为是同一个数算错了。
   */
  filter.appendChild(el('p', 'pane-note', '按日志等级计数，自检状态见主界面。'));

  const sourceSelect = el('select', 'diag-source-select') as HTMLSelectElement;
  for (const option of ['all', ...SOURCES]) {
    const o = el('option', undefined, option === 'all' ? '全部来源' : option) as HTMLOptionElement;
    o.value = option;
    sourceSelect.appendChild(o);
  }
  sourceSelect.value = source;
  sourceSelect.addEventListener('change', (ev) => {
    ev.stopPropagation();
    source = sourceSelect.value === 'all' ? 'all' : (sourceSelect.value as LogSource);
    renderBody();
  });
  filter.appendChild(sourceSelect);

  const search = el('input', 'diag-search') as HTMLInputElement;
  search.type = 'search';
  search.placeholder = '搜索 step / 内容 / 等级 / 来源';
  search.value = query;
  search.addEventListener('click', (ev) => ev.stopPropagation());
  search.addEventListener('input', (ev) => {
    ev.stopPropagation();
    query = search.value;
    renderBody();
  });
  filter.appendChild(search);
  box.appendChild(filter);

  const summary = el('div', 'diag-log-summary');
  const list = el('div', 'diag-log-list');
  const empty = el('div', 'diag-log-empty');
  box.appendChild(summary);
  box.appendChild(list);
  box.appendChild(empty);

  const footer = el('div', 'diag-log-footer');
  const exportBtn = el('button', 'sub-entry');
  exportBtn.type = 'button';
  exportBtn.appendChild(el('span', undefined, '导出当前范围日志'));
  exportBtn.appendChild(el('span', 'sub-entry-hint', '导出范围 = 当前可见条目'));
  exportBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    ev.preventDefault();
    const visible = matching();
    const at = visible.map((e) => Number(e.at) || 0);
    actions.exportLog({
      description: scopeDescription(),
      filters: {
        levels: [...selected].flatMap((bucket) => LEVELS_OF_BUCKET[bucket]),
        source,
        query,
      },
      from: at.length > 0 ? Math.min(...at) : 0,
      to: at.length > 0 ? Math.max(...at) : 0,
      truncated: visible.length >= entries.length && entries.length >= logsMeta.limit,
    });
  });
  footer.appendChild(exportBtn);
  box.appendChild(footer);

  /** 芯片桶 → 导出用的真实等级集合（C 跟 E、V 跟 I 同组） */
  const LEVELS_OF_BUCKET: Record<LogBucket, readonly LogLevel[]> = {
    E: ['E', 'C'],
    W: ['W'],
    I: ['I', 'V'],
    D: ['D'],
  };

  function scopeDescription(): string {
    const levelText = selected.size === 0 ? '无等级' : [...selected].join('+');
    const sourceText = source === 'all' ? '全部来源' : source;
    return `日志页当前过滤：${levelText} / ${sourceText} / 搜索=${query || '无'}`;
  }

  function matching(): DiagEntry[] {
    const text = query.trim().toLowerCase();
    return entries.filter((entry) => {
      const level = levelOf(entry);
      if (!selected.has(bucketOfLevel(level))) return false;
      const from = sourceOf(entry);
      if (source !== 'all' && from !== source) return false;
      if (text === '') return true;
      return `${String(entry?.step ?? '')} ${String(entry?.detail ?? '')} ${level} ${from}`
        .toLowerCase()
        .includes(text);
    });
  }

  function detailNode(entry: DiagEntry): HTMLElement {
    const wrap = el('div', 'diag-log-expanded');
    const message = String(entry?.detail ?? '');
    const full = el('div', 'diag-log-full');
    for (const chunk of messageChunks(message))
      full.appendChild(el('span', 'diag-log-chunk', chunk));
    wrap.appendChild(full);

    const level = levelOf(entry);
    wrap.appendChild(
      el(
        'p',
        'diag-log-tech',
        `instance: ${String(entry?.from ?? '')} · source: ${sourceOf(entry)} · level: ${level} · at: ${clockText(Number(entry.at) || 0)} · rank: ${String(severityRank(level))}`,
      ),
    );

    const actionsRow = el('div', 'diag-log-actions');
    const copy = el('button', 'sub-entry', '复制内容');
    copy.type = 'button';
    copy.addEventListener('click', (ev) => {
      ev.stopPropagation();
      ev.preventDefault();
      if (navigator.clipboard?.writeText)
        void navigator.clipboard.writeText(message).catch(() => undefined);
    });
    const onlyStep = el('button', 'sub-entry', '只看此 step');
    onlyStep.type = 'button';
    onlyStep.addEventListener('click', (ev) => {
      ev.stopPropagation();
      ev.preventDefault();
      const step = String(entry?.step ?? '');
      query = step;
      search.value = step;
      renderBody();
    });
    actionsRow.appendChild(copy);
    actionsRow.appendChild(onlyStep);
    wrap.appendChild(actionsRow);
    return wrap;
  }

  function renderBody(): void {
    for (const [bucket, chip] of chipNodes) {
      chip.classList.toggle('active', selected.has(bucket));
      chip.classList.toggle('dim', counts[bucket] === 0);
    }

    const visible = matching();
    const shown = summarizeLogs(visible);
    summary.replaceChildren(
      el('span', 'diag-log-summary-counts', `总数 ${String(entries.length)}`),
      el('span', 'diag-log-summary-counts', `当前显示 ${String(visible.length)}`),
      el('span', 'diag-log-summary-error', `ERROR ${String(shown.error)}`),
      el('span', 'diag-log-summary-warn', `WARNING ${String(shown.warning)}`),
    );

    list.replaceChildren();
    empty.replaceChildren();
    if (!logsMeta.ok) {
      empty.appendChild(el('p', 'pane-note', '诊断日志读取失败。'));
      const btn = el('button', 'sub-entry', '刷新页面后重试');
      btn.type = 'button';
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        ev.preventDefault();
        actions.refresh();
      });
      empty.appendChild(btn);
    } else if (entries.length === 0) {
      empty.appendChild(el('p', 'pane-note', '还没有日志。'));
    } else if (visible.length === 0) {
      empty.appendChild(el('p', 'pane-note', '当前筛选没有匹配的日志。'));
      const btn = el('button', 'sub-entry', '清除筛选');
      btn.type = 'button';
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        ev.preventDefault();
        selected.clear();
        for (const bucket of BUCKETS) selected.add(bucket);
        source = 'all';
        query = '';
        sourceSelect.value = 'all';
        search.value = '';
        renderBody();
      });
      empty.appendChild(btn);
    } else {
      for (const entry of visible) {
        const level = levelOf(entry);
        const row = el('div', `diag-log-entry diag-log-${bucketOfLevel(level)}`);
        const badge = el(
          'span',
          `diag-log-level diag-log-level-${level}`,
          BUCKET_LABEL[bucketOfLevel(level)],
        );
        row.appendChild(badge);
        row.appendChild(el('span', 'diag-log-bar'));
        const main = el('div', 'diag-log-main');
        main.appendChild(logRow(entry));
        row.appendChild(main);
        row.addEventListener('click', (ev) => {
          ev.stopPropagation();
          expanded = expanded === entry ? null : entry;
          renderBody();
        });
        list.appendChild(row);
        if (expanded === entry) list.appendChild(detailNode(entry));
      }
    }
  }

  renderBody();
  return box;
}
