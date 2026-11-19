/**
 * 日志导出 v2 的纯逻辑（T01 先落类型 + 共用工具，T02 补组装实现）。
 *
 * ## 凭据防线
 *
 * `redactForExport()` 是写入侧文案与导出侧的**同一份脱敏纯逻辑**：
 * 剥 query、凭据词形、完整 URL（只留 hostname）、明文账号 ID。
 * 这里是纯字符串处理，不依赖浏览器全局对象或网络 API。
 *
 * TODO(T02): 在此补 `buildLogExport(src)` 与 `buildTimeline(...)` 的完整实现；
 * 其类型 `ExportLogV2` / `ExportScope` / `ExportSummary` / `TimelineEvent` 已落 shared。
 */

import type { ExportLogV2, ExportScope, ExportSummary, LogEntryView, TimelineEvent } from '@shared/types/diagnostics';

/** 完整 URL → 只留 hostname（外层方括号便于在日志里看出被替换过） */
const URL_RE = /\bhttps?:\/\/[^\s<>"']+/gi;
const HOST_RE = /^https?:\/\/([^/?#\s]+)/i;

/** `token|sign|upsig|uparams|w_rid|SESSDATA` 的 `=`/`:` 词形，含 JSON 引号写法 */
const CREDENTIAL_RE = /("?\b(token|sign|upsig|uparams|w_rid|SESSDATA)\b"?\s*[=:]\s*"?)([^"'\s,}&;]+)/gi;

/** 已知明文账号 ID 词形（PII，不落盘） */
const USER_ID_RE = /("?\b(dedeUserId|primaryMid)\b"?\s*[=:]\s*)(\d+)/gi;

/**
 * 导出/写入共用的脱敏函数。
 *
 * 顺序有讲究：先收 URL（否则 URL 里的 token 会被拆成两段），
 * 再收凭据词形与账号 ID，最后整串剥 `?` 之后的 query。
 */
export function redactForExport(text: string): string {
  let out = String(text ?? '');
  out = out.replace(URL_RE, (match: string): string => {
    const host = HOST_RE.exec(match);
    return host ? `[url:${host[1]}]` : '[url]';
  });
  out = out.replace(CREDENTIAL_RE, (_match: string, prefix: string): string => `${prefix}[redacted]`);
  out = out.replace(USER_ID_RE, (_match: string, prefix: string): string => `${prefix}[redacted]`);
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

/** 供 T02 组装时显式引用的模型类型（编译期契约，不产生运行时依赖） */
export type ExportModelTypes = {
  log: ExportLogV2;
  scope: ExportScope;
  summary: ExportSummary;
  entry: LogEntryView;
  event: TimelineEvent;
};
