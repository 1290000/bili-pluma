/**
 * 健康概览与日志摘要（纯函数，不碰 chrome / DOM）。
 *
 * ## fail-closed 是硬纪律
 *
 * 三态必须用正向白名单：`ok === true` → good，`ok === false` → bad，
 * `ok === undefined`（以及任何未知值）→ unknown。
 * 绝不能写 `!ok` 或 `ok !== false` —— 那会把「没读到」算成正常，
 * 与 `collect.ts` 的 `tipFor()` 三态口径直接冲突。
 *
 * ## 2026-11-20 全量复核：`ok: false` 只允许表达真故障
 *
 * 本函数**不自己判故障**，只忠实计数上游给的三态。上游 `collect.ts` 里
 * 保留 `ok: false` 的只有：InPrivate 未允许、基线真的坏（client-written /
 * unparsable / 普通视频页 absent）、凭据未配置、总开关关闭、全局规则 0、
 * "页面说装了标签页规则却读到 0"；"无提升 / 活动页 absent / 标签页规则 0
 * （页面没要求装）/ adClean dead"都已改成中性或警告，不再进 bad。
 */

import type {
  AdCleanView,
  DiagEntry,
  DiagRow,
  HealthCounts,
  HealthOverview,
  HealthSeverity,
  LogCounts,
  LogsMeta,
} from '@shared/types/diagnostics';

import { isLogLevel, normalizeLogLevel } from './log-level';

/**
 * 加载结局的最小结构。真实 `LoadingOutcome` 带 `snapshot` 等字段，
 * 结构化类型下可原样传入；core 不能反向 import content 的类型。
 */
export interface LoadingOutcomeLite {
  kind: 'ok' | 'absent' | 'unanswered';
}

/** 由四档计数推严重度：bad > warn > unknown > good */
export function severityOf(counts: HealthCounts): HealthSeverity {
  if (counts.bad > 0) return 'bad';
  if (counts.warn > 0) return 'warn';
  if (counts.unknown > 0) return 'unknown';
  return 'good';
}

/**
 * 算四档指标：自检行 + 读日志结局 + 加载结局 + 页内净化观测。
 *
 * `adClean` 缺席时不计数（没观测就不产指标），与既有界面「缺数据就整段不画」一致。
 */
export function computeOverview(
  rows: readonly DiagRow[],
  logsMeta: LogsMeta,
  loading: LoadingOutcomeLite,
  adClean?: AdCleanView,
): HealthOverview {
  const counts: HealthCounts = { good: 0, warn: 0, bad: 0, unknown: 0 };
  const add = (bucket: keyof HealthCounts): void => {
    counts[bucket] += 1;
  };

  for (const row of rows ?? []) {
    /**
     * 纯展示信息（对比结论 / 昵称短码 / 窗口数 / manifest incognito / 白名单版本…）
     * 没有好坏之分，不计入任何一档；仍照常显示在自检列表里。
     *
     * ⚠️ 必须在三态判断**之前**跳过，而且只看显式 `informational === true`：
     * `ok === undefined` 的真未知（读不到 / 判不出）仍要落 unknown，不能被吞掉。
     */
    if (row?.informational === true) continue;
    if (row?.ok === true) add('good');
    else if (row?.ok === false) add('bad');
    else add('unknown');
  }

  if (logsMeta?.ok === false) add('bad');
  else if (logsMeta?.ok === true) add('good');
  else add('unknown');

  if (loading?.kind === 'ok') add('good');
  else if (loading?.kind === 'unanswered') add('bad');
  else add('unknown'); // absent 是「本页没有这条通道」，中性/未知，不是失败

  if (adClean !== undefined && adClean !== null) {
    /**
     * `dead` = "整页连广告位容器都没有" —— 它说的是**判据可能失效**，
     * 不是扩展做错了事。UI 文案（`adCleanVerdictText`）与 `markedRow` 的色调
     * 都把 dead 当警告；这里必须同口径，否则活动页会多一个假"异常"。
     */
    if (adClean.containerMissing === true || adClean.verdict === 'dead') add('warn');
    else if (adClean.verdict === 'working') add('good');
    else add('unknown'); // suspect：预筛宽于判据是设计，不报警也不报正常
  }

  return { ...counts, severity: severityOf(counts) };
}

/** 日志摘要计数；显式 level 优先，否则按 step/detail 推断 */
export function summarizeLogs(logs: readonly DiagEntry[]): LogCounts {
  const out: LogCounts = { error: 0, warning: 0, info: 0, debug: 0 };
  for (const entry of logs ?? []) {
    const level = isLogLevel(entry?.level)
      ? entry.level
      : normalizeLogLevel(String(entry?.step ?? ''), entry?.detail);
    if (level === 'E' || level === 'C') out.error += 1;
    else if (level === 'W') out.warning += 1;
    else if (level === 'I') out.info += 1;
    else out.debug += 1;
  }
  return out;
}
