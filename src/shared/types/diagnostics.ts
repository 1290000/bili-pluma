/**
 * 诊断页重构的规范类型（T01）。
 *
 * ## 为什么下沉到 `shared/`
 *
 * `core/diagnostics/*` 要消费日志/概览/导出模型，但依赖方向只能是
 * `entrypoints → background/content → core → shared`。原来 `DiagRow` 在
 * `platform/diagnostics/collect.ts`、`DiagEntry` 在 `platform/storage/diag-store.ts`，
 * core 反向依赖 platform 会破坏分层，所以类型统一放这里，
 * 两个 platform 模块用 `export type` 保持旧 import 路径兼容。
 *
 * ## 三态纪律
 *
 * `ok === true` / `ok === false` / `ok === undefined` 是三种不同的事实：
 * 未知项永远落 `unknown`，**绝不并入 good**（fail-closed，正向白名单）。
 * 新加的 `level` / `source` 只作为 `DiagEntry` 的可选字段追加，老日志零改动可用。
 */

/** 日志等级（6 档，借鉴 HyperCeiler / Halcyon；旧日志由 step/detail 推断） */
export type LogLevel = 'V' | 'D' | 'I' | 'W' | 'E' | 'C';

/** 日志来源分组（按 step 前缀归类） */
export type LogSource = 'panel' | 'background' | 'content' | 'isolated' | 'login';

/** 自检事实的一行。`ok` 省略 = 中性/未知，不是失败 */
export interface DiagRow {
  label: string;
  value: string;
  ok?: boolean;
  /**
   * 纯展示信息 —— 例如「对比结论」「可见窗口数」「manifest incognito」。
   *
   * 这类行没有好坏之分，**不计入健康概览的四档计数**（good/bad/unknown/warn），
   * 但仍照常显示在自检列表里。
   *
   * ⚠️ 与 `ok === undefined` 的「未判定」是两回事：后者是真未知（读不到 / 判不出），
   * 必须落 unknown 档；本标记只由采集侧**显式**打在纯信息行上，
   * 绝不能用 `ok === undefined` 反推 —— 那会把真未知一起剔除，破坏 fail-closed 三态纪律。
   */
  informational?: boolean;
  /**
   * 只给排查者看的补充信息（DOM `title`，鼠标悬停可见）。
   *
   * ⚠️ **不进导出 JSON**：技术细节（数据字段名、口径说明）不该占正文，
   * 也不该跟着用户分享的日志一起发出去。`export-model.ts` 只挑 label/value/ok。
   */
  title?: string;
}

/** 一条诊断日志（时间正序存储） */
export interface DiagEntry {
  at: number;
  step: string;
  detail?: string;
  /** 哪个实例写的：`split` 模式下普通/无痕是两个独立 SW */
  from?: string;
  /** 新增可选字段：显式等级（没有则由 `normalizeLogLevel` 推断） */
  level?: LogLevel;
  /** 新增可选字段：显式来源（没有则由 `sourceGroupOf` 推断） */
  source?: LogSource;
}

/** 本次「读日志」是否成功。`ok === false` 是读取失败，不等于「没有日志」 */
export interface LogsMeta {
  ok: boolean;
  err: string | null;
  count: number;
  limit: number;
  instanceId: string;
  readAt: number;
}

/** 健康概览的四档之一 */
export type HealthSeverity = 'good' | 'warn' | 'bad' | 'unknown';

/** 概览四个指标的计数（不含 severity，便于导出里复用 `factCounts`） */
export interface HealthCounts {
  good: number;
  warn: number;
  bad: number;
  unknown: number;
}

/** `computeOverview()` 的返回值 */
export interface HealthOverview extends HealthCounts {
  severity: HealthSeverity;
}

/** `summarizeLogs()` 的返回值 */
export interface LogCounts {
  error: number;
  warning: number;
  info: number;
  debug: number;
}

/** 加载时间轴的通道结局（与 `LoadingOutcome` 的 `kind` 同形） */
export type LoadingStatus = 'ok' | 'absent' | 'unanswered';

/** 页内净化的观测结论（与 `inspectAdClean()` 同形） */
export interface AdCleanView {
  candidates: number;
  marked: number;
  containerMissing: boolean;
  verdict: 'working' | 'suspect' | 'dead';
}

/** `pluma:diag-trace` 的最近一条记录 */
export interface DiagTraceView {
  at: number;
  step: string;
  detail: string;
  from: string;
}

/** 日志页/导出里的一条展示记录（统一字段：message 而不是 detail） */
export interface LogEntryView {
  at: number;
  level: LogLevel;
  source: LogSource;
  step: string;
  message: string;
  instance: string;
  /** E/C 错误上下文：前 N 条 */
  contextBefore?: number;
  /** E/C 错误上下文：后 N 条 */
  contextAfter?: number;
}

/** 统一时间线的一件事；结构先与展示日志对齐，T02 可再补事件专有字段 */
export type TimelineEvent = LogEntryView;

/** 导出范围（所见即所得：过滤条件与时间窗口写进文件） */
export interface ExportScope {
  description: string;
  filters: {
    levels: LogLevel[];
    source: LogSource | 'all';
    query: string;
  };
  from: number;
  to: number;
  truncated: boolean;
}

/** 导出摘要：不看任何一条日志就能判断严重度 */
export interface ExportSummary {
  severity: HealthSeverity;
  counts: LogCounts;
  factCounts: HealthCounts;
}

/** 日志导出 v2（`schema: 2`，字段白名单装配） */
export interface ExportLogV2 {
  schema: 2;
  kind: 'pluma-log-export';
  exportedAt: string;
  version: string;
  readIntegrity: {
    ok: boolean;
    err: string | null;
    count: number;
    limit: number;
    instanceCount: number;
    instanceId: string;
    readAt: number;
  };
  summary: ExportSummary;
  exportScope: ExportScope;
  configuration: {
    facts: DiagRow[];
    adClean: AdCleanView | null;
    loadingStatus: LoadingStatus;
  };
  timeline: TimelineEvent[];
  logs: LogEntryView[];
  diagnostics: {
    echo: string | null;
    trace: DiagTraceView | null;
    loading: Record<string, unknown>;
  };
  notes: string[];
}
