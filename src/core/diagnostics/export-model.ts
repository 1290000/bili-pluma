/**
 * 日志导出 v2 的纯逻辑（schema: 2）。
 *
 * ## 凭据防线
 *
 * `redactForExport()` 是写入侧文案与导出侧的**同一份脱敏纯逻辑**：
 * 剥 query、凭据词形、完整 URL（只留 hostname）、明文账号 ID。
 * 这里是纯字符串处理，不依赖浏览器全局对象或网络 API。
 *
 * ## 组装纪律（§5.4）
 *
 * `buildLogExport()` 对每个字段逐个挑，**禁止 `{...e}` 展开**；所有自由文本
 * 过 `redactForExport()`；等级/来源/notes 只可能是编译期常量或枚举值。
 * 时间线由 `buildTimeline()` 合并日志 + 加载事件 + trace + echo 并按 `at` 升序。
 */

import type {
  AdCleanView,
  DiagEntry,
  DiagRow,
  DiagTraceView,
  ExportLogV2,
  ExportScope,
  ExportSummary,
  HealthOverview,
  LogCounts,
  LogEntryView,
  LogLevel,
  LogSource,
  LogsMeta,
  TimelineEvent,
} from '@shared/types/diagnostics';
import type { PlayPageInfo } from '@shared/utils/video-page';

import { isLogLevel, normalizeLogLevel, sourceGroupOf } from './log-level';
import { computeOverview, summarizeLogs } from './overview';

/** 完整 URL → 只留 hostname（外层方括号便于在日志里看出被替换过） */
const URL_RE = /\bhttps?:\/\/[^\s<>"']+/gi;
const HOST_RE = /^https?:\/\/([^/?#\s]+)/i;

/**
 * 凭据词形整体替换（连键名一起去掉）：`SESSDATA=`/`token:`/JSON 引号写法都认。
 * ⚠️ 不保留键名是刻意的——`SESSDATA=` 本身也在凭据扫描词表里。
 */
const CREDENTIAL_RE =
  /"?\b(token|sign|upsig|uparams|w_rid|SESSDATA|bili_jct)\b"?\s*[=:]\s*"?[^"'\s}&;]+/gi;

/** `Cookie: …` 整段替换，避免只剥 SESSDATA 后残留 cookie 头字样 */
const COOKIE_RE = /\bcookie\s*[:=]\s*[^;\s]+/gi;

/** 已知明文账号 ID 词形（PII，不落盘） */
const USER_ID_RE = /"?\b(dedeUserId|primaryMid)\b"?\s*[=:]\s*\d+/gi;

/** 导出里可能出现的全部等级 / 来源（正向白名单） */
const LOG_LEVELS: readonly LogLevel[] = ['V', 'D', 'I', 'W', 'E', 'C'];
const LOG_SOURCES: readonly LogSource[] = ['panel', 'background', 'content', 'isolated', 'login'];

/** 三条口径声明（编译期常量，任何运行时文本都进不来） */
const EXPORT_NOTES: readonly string[] = [
  '只记录本次有观测的项；未知项以 unknown 呈现，不猜测',
  '零异常不代表全正常；日志为 500 条上限的合并缓冲（按实例分 key），更早的记录可能已被挤出',
  '本文件已脱敏，不含任何凭据、完整 URL query 或账号值',
];

/** 完整导出范围（默认"全部日志"，主界面导出用；二级页面可传过滤条件） */
const DEFAULT_SCOPE_DESCRIPTION = '全部诊断日志（最近 500 条合并缓冲）';

/**
 * 导出/写入共用的脱敏函数。
 *
 * 顺序有讲究：先收 URL（否则 URL 里的 token 会被拆成两段），
 * 再收凭据词形、cookie 头与账号 ID，最后整串剥 `?` 之后的 query。
 */
export function redactForExport(text: string): string {
  let out = String(text ?? '');
  out = out.replace(URL_RE, (match: string): string => {
    const host = HOST_RE.exec(match);
    return host ? `[url:${host[1]}]` : '[url]';
  });
  out = out.replace(CREDENTIAL_RE, '[redacted]');
  out = out.replace(COOKIE_RE, '[redacted]');
  out = out.replace(USER_ID_RE, '[redacted]');
  return out.split('?')[0] ?? '';
}

/**
 * 导出文件名：`pluma-log-<YYYYMMDD-HHMMSS>.json`。
 *
 * 沿用既有 `exportFileName()` 的**本地时间**口径（不带 `Z`），
 * 测试用固定本地时间断言；非法输入回退到 epoch，避免生成 `NaN` 文件名。
 */
export function buildLogFileName(now: number | Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  const date = now instanceof Date ? now : new Date(now);
  const safe = Number.isFinite(date.getTime()) ? date : new Date(0);
  const stamp =
    `${String(safe.getFullYear())}${pad(safe.getMonth() + 1)}${pad(safe.getDate())}` +
    `-${pad(safe.getHours())}${pad(safe.getMinutes())}${pad(safe.getSeconds())}`;
  return `pluma-log-${stamp}.json`;
}

/** 非有限数一律当 0（JSON 装不下 NaN，null 会被读成"没有这个字段"） */
function finite(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

/** 任何字段的字符串出口都经过这里：先归一成字符串，再脱敏 */
function safeText(value: unknown): string {
  if (typeof value === 'string') return redactForExport(value);
  if (value === null || value === undefined) return '';
  return redactForExport(String(value));
}

/**
 * 实例 ID 不是自由文本：只允许 6 位随机 ID 这类安全形状。
 * 即使 redactForExport 认不出某个注入串，这里也不会让它混进 instance 字段。
 */
function safeInstance(value: unknown): string {
  const raw = String(value ?? '');
  return /^[A-Za-z0-9_-]{1,32}$/.test(raw) ? raw : '[redacted]';
}

function pickLevel(value: unknown): LogLevel {
  return isLogLevel(value) ? value : 'I';
}

function pickSource(value: unknown): LogSource {
  return typeof value === 'string' && (LOG_SOURCES as readonly string[]).includes(value)
    ? (value as LogSource)
    : 'background';
}

/** 导出范围里的来源过滤允许 `'all'`（它不是日志来源枚举的一员） */
function pickScopeSource(value: unknown): LogSource | 'all' {
  return value === 'all' ? 'all' : pickSource(value);
}

function pickVerdict(value: unknown): AdCleanView['verdict'] {
  return value === 'working' || value === 'suspect' || value === 'dead' ? value : 'suspect';
}

/** 一条加载事件在导出里需要的形状（由 content 的 `buildLoadingExport` 提供） */
export interface LoadingEventLite {
  t: number;
  stage: string;
  host?: string;
  kind?: string;
  code?: number;
}

/** 加载子树的最小结构；core 不反向 import content 的 `LoadingExport` 类型 */
export interface LoadingExportLite {
  status: 'ok' | 'absent' | 'unanswered';
  events: readonly LoadingEventLite[];
}

/** `buildTimeline()` 的输入（全部来自白名单上游） */
export interface TimelineSource {
  logs: readonly DiagEntry[];
  loading: LoadingExportLite;
  trace: DiagTraceView | null;
  echo: string | null;
  readAt: number;
  instanceId: string;
}

/** `buildLogExport()` 的输入；`adClean` 缺席表示本页没有这项观测 */
export interface LogExportInput {
  rows: readonly DiagRow[];
  logs: readonly DiagEntry[];
  logsMeta: LogsMeta;
  version: string;
  now: number | Date;
  loading: LoadingExportLite;
  adClean?: AdCleanView | null;
  /**
   * 当前播放页类型（**只**来自 `parsePlayPage()`）。
   *
   * ⚠️ 必须与面板侧同源传参（`panel.ts` 的 `writeLogExport`）：净化档位
   * （`adCleanBucket()`）在 `pgc` / `video` 页会把 `dead` 降成中性，
   * 不传这个参数就会出现「面板概览说 0 个需处理、导出 summary 说 1 个」的漂移 ——
   * 而导出文件是排查时**唯一能带走**的证据，它比面板更该准。
   */
  playPageKind?: PlayPageInfo['kind'] | null;
  trace: DiagTraceView | null;
  echo: string | null;
  /** 覆盖默认导出范围（二级日志页用；当前 v1 只导出全量） */
  scope?: Partial<ExportScope>;
}

/** 单条日志 → 展示模型：每个字段逐个挑，绝展开原始 entry */
export function toLogEntryView(entry: DiagEntry): LogEntryView {
  const rawStep = String(entry?.step ?? '');
  const rawDetail = typeof entry?.detail === 'string' ? entry.detail : '';
  return {
    at: finite(entry?.at),
    level: pickLevel(entry?.level ?? normalizeLogLevel(rawStep, rawDetail)),
    source: pickSource(entry?.source ?? sourceGroupOf(rawStep)),
    step: safeText(rawStep),
    message: safeText(rawDetail),
    instance: safeInstance(entry?.from ?? ''),
  };
}

/**
 * 合并时间线：日志 + 加载事件 + trace + echo，按 `at` 升序。
 *
 * 加载事件的 `t` 是相对页面的毫秒数，这里把它锚定到本次读取时刻 `readAt`
 * （最后一条加载事件对齐 readAt），避免把相对值谎写成绝对时刻。
 * E / C 级附 `contextBefore` / `contextAfter`（相邻条数，最多 1）。
 */
export function buildTimeline(src: TimelineSource): TimelineEvent[] {
  const items: LogEntryView[] = [];
  for (const entry of src.logs ?? []) items.push(toLogEntryView(entry));

  const events = Array.isArray(src.loading?.events) ? src.loading.events : [];
  let maxT = 0;
  for (const event of events) maxT = Math.max(maxT, finite(event?.t));
  const readAt = finite(src.readAt);
  const base = readAt - maxT;

  for (const event of events) {
    const stage = safeText(event?.stage);
    const parts: string[] = [stage];
    if (typeof event?.host === 'string' && event.host.length > 0) parts.push(safeText(event.host));
    if (typeof event?.kind === 'string' && event.kind.length > 0) parts.push(safeText(event.kind));
    if (typeof event?.code === 'number') parts.push(`code=${String(finite(event.code))}`);
    items.push({
      at: base + finite(event?.t),
      level: stage === 'error' ? 'E' : 'I',
      source: 'panel',
      step: `loading/${stage}`,
      message: parts.join(' '),
      instance: safeInstance(src.instanceId),
    });
  }

  if (src.trace) {
    items.push({
      at: finite(src.trace.at),
      level: 'I',
      source: pickSource(sourceGroupOf(String(src.trace.step ?? ''))),
      step: safeText(src.trace.step),
      message: safeText(src.trace.detail),
      instance: safeInstance(src.trace.from),
    });
  }

  if (typeof src.echo === 'string' && src.echo.length > 0) {
    items.push({
      at: readAt,
      level: 'I',
      source: 'panel',
      step: 'diag/facts/echo',
      message: safeText(src.echo),
      instance: safeInstance(src.instanceId),
    });
  }

  items.sort((a, b) => {
    if (a.at !== b.at) return a.at - b.at;
    if (a.step !== b.step) return a.step < b.step ? -1 : 1;
    return a.message < b.message ? -1 : a.message > b.message ? 1 : 0;
  });

  const last = items.length - 1;
  return items.map((item, index) => {
    if (item.level !== 'E' && item.level !== 'C') return item;
    const before = index > 0 ? 1 : 0;
    const after = index < last ? 1 : 0;
    return {
      at: item.at,
      level: item.level,
      source: item.source,
      step: item.step,
      message: item.message,
      instance: item.instance,
      contextBefore: before,
      contextAfter: after,
    };
  });
}

/** 组装导出 JSON 对象（调用方负责 JSON.stringify） */
export function buildLogExport(src: LogExportInput): ExportLogV2 {
  const entries = Array.isArray(src.logs) ? src.logs : [];
  const logs = entries.map(toLogEntryView);
  const loadingStatus =
    src.loading?.status === 'ok' || src.loading?.status === 'unanswered'
      ? src.loading.status
      : 'absent';
  const adClean = src.adClean ?? null;

  const overview: HealthOverview = computeOverview(
    src.rows ?? [],
    src.logsMeta,
    { kind: loadingStatus },
    adClean === null ? undefined : adClean,
    /**
     * ⚠️ 必须同源传：不传的话播放页的 `dead` 会按旧口径记 warn，
     * 于是「面板说 0 个需处理、导出说 1 个」—— 导出文件是排查时唯一能带走的证据。
     */
    src.playPageKind ?? null,
  );
  const counts: LogCounts = summarizeLogs(entries);
  const summary: ExportSummary = {
    severity: overview.severity,
    counts,
    factCounts: {
      good: overview.good,
      warn: overview.warn,
      bad: overview.bad,
      unknown: overview.unknown,
    },
  };

  const timeline = buildTimeline({
    logs: entries,
    loading: { status: loadingStatus, events: src.loading?.events ?? [] },
    trace: src.trace,
    echo: src.echo,
    readAt: src.logsMeta?.readAt,
    instanceId: src.logsMeta?.instanceId,
  });

  const readAt = finite(src.logsMeta?.readAt);
  const from = timeline[0]?.at ?? 0;
  const to = timeline[timeline.length - 1]?.at ?? 0;
  const limit = finite(src.logsMeta?.limit);
  const defaultScope: ExportScope = {
    description: DEFAULT_SCOPE_DESCRIPTION,
    filters: { levels: [...LOG_LEVELS], source: 'all', query: '' },
    from,
    to,
    truncated: limit > 0 && entries.length >= limit,
  };
  const requested = src.scope ?? {};
  const scope: ExportScope = {
    description: safeText(requested.description ?? defaultScope.description),
    filters: {
      levels: Array.isArray(requested.filters?.levels)
        ? requested.filters.levels.filter(isLogLevel)
        : [...LOG_LEVELS],
      source: pickScopeSource(requested.filters?.source ?? 'all'),
      query: safeText(requested.filters?.query ?? ''),
    },
    from: requested.from === undefined ? from : finite(requested.from),
    to: requested.to === undefined ? to : finite(requested.to),
    truncated:
      typeof requested.truncated === 'boolean' ? requested.truncated : defaultScope.truncated,
  };

  const date = src.now instanceof Date ? src.now : new Date(src.now);
  const exportedAt = (Number.isFinite(date.getTime()) ? date : new Date(0)).toISOString();

  return {
    schema: 2,
    kind: 'pluma-log-export',
    exportedAt,
    version: safeText(src.version),
    readIntegrity: {
      ok: src.logsMeta?.ok === true,
      err:
        src.logsMeta?.err === null || src.logsMeta?.err === undefined
          ? null
          : safeText(src.logsMeta.err),
      count: finite(src.logsMeta?.count),
      limit,
      instanceCount: new Set(entries.map((e) => String(e?.from ?? ''))).size,
      instanceId: safeInstance(src.logsMeta?.instanceId),
      readAt,
    },
    summary,
    exportScope: scope,
    configuration: {
      facts: (src.rows ?? []).map((row) => ({
        label: safeText(row?.label),
        value: safeText(row?.value),
        ...(row?.ok === undefined ? {} : { ok: row.ok === true }),
      })),
      adClean:
        adClean === null
          ? null
          : {
              candidates: finite(adClean.candidates),
              marked: finite(adClean.marked),
              containerMissing: adClean.containerMissing === true,
              verdict: pickVerdict(adClean.verdict),
            },
      loadingStatus,
    },
    timeline,
    logs,
    diagnostics: {
      echo: src.echo === null || src.echo === undefined ? null : safeText(src.echo),
      trace: src.trace
        ? {
            at: finite(src.trace.at),
            step: safeText(src.trace.step),
            detail: safeText(src.trace.detail),
            from: safeInstance(src.trace.from),
          }
        : null,
      /** 来自 content 的 `buildLoadingExport()`：已经逐字段白名单化 */
      loading: src.loading as unknown as Record<string, unknown>,
    },
    notes: [...EXPORT_NOTES],
  };
}

/** 供 T02 组装时显式引用的模型类型（编译期契约，不产生运行时依赖） */
export type ExportModelTypes = {
  log: ExportLogV2;
  scope: ExportScope;
  summary: ExportSummary;
  entry: LogEntryView;
  event: TimelineEvent;
};
