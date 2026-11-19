/**
 * 日志等级归一化与来源分组（纯函数，不碰 chrome / DOM）。
 *
 * 旧日志没有 `level` / `source` 字段，所以展示与导出时统一从这里推断：
 * 显式字段优先，缺字段才按 step 前缀 + detail 关键词兜底。
 * 判据一律是**正向白名单**：认不出来的落 `I` / `background`，不猜成异常。
 */

import type { LogLevel, LogSource } from '@shared/types/diagnostics';

/** 严重度排序：V 最轻，C 最重 */
const LEVEL_RANK: Readonly<Record<LogLevel, number>> = {
  V: 0,
  D: 1,
  I: 2,
  W: 3,
  E: 4,
  C: 5,
};

const KNOWN_LEVELS: readonly LogLevel[] = ['V', 'D', 'I', 'W', 'E', 'C'];

/** 运行时收窄：storage 里的老数据可能带任意字符串，只认白名单里的等级 */
export function isLogLevel(value: unknown): value is LogLevel {
  return typeof value === 'string' && (KNOWN_LEVELS as readonly string[]).includes(value);
}

/** 数字越大越严重；未知输入按 `I` 处理（fail-closed，不夸大成异常） */
export function severityRank(level: LogLevel): number {
  return LEVEL_RANK[level] ?? LEVEL_RANK.I;
}

/**
 * 按 step 前缀 + detail 关键词推断等级（兼容旧日志无 level）。
 *
 * 先判严重档再判轻档：`windows.create THREW` 这类文本同时含 `throw` 与普通词，
 * 若先判 `err` 就会把崩溃压成 E。
 */
export function normalizeLogLevel(step: string, detail?: string): LogLevel {
  const text = `${String(step ?? '')} ${String(detail ?? '')}`.toLowerCase();

  if (/\bcrash\b|\bfatal\b|\bthrow\b|\bthrew\b|uncaught|崩溃|异常终止/.test(text)) return 'C';
  if (/\berror\b|\berr\b|failed|failure|\bexception\b|失败|错误/.test(text)) return 'E';
  if (/\bwarn(ing)?\b|警告|告警/.test(text)) return 'W';
  if (/\bdebug\b|调试/.test(text)) return 'D';
  if (/\bverbose\b|追踪/.test(text)) return 'V';
  return 'I';
}

/** step 前缀到来源分组的白名单 */
const SOURCE_PREFIXES: readonly (readonly [string, LogSource])[] = [
  ['panel/', 'panel'],
  ['login/', 'login'],
  ['isolated/', 'isolated'],
  ['background/', 'background'],
  ['content/', 'content'],
];

/**
 * 按 step 前缀归类来源；冒号写法（`panel:`）同样认。
 *
 * 无前缀的 step（如 `page/quality` / `diag/facts`）绝大多数由后台 `diag()` 写入，
 * 所以兜底是 `background`，而不是凭空造一个 `unknown` 枚举值。
 */
export function sourceGroupOf(step: string): LogSource {
  const raw = String(step ?? '');
  for (const [prefix, source] of SOURCE_PREFIXES) {
    if (raw.startsWith(prefix) || raw.startsWith(`${prefix.slice(0, -1)}:`)) return source;
  }
  return 'background';
}
