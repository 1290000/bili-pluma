/**
 * `page/quality` 写入去重（T04.5 降噪，§5.6.5）。
 *
 * ## 为什么要单独一个纯模块
 *
 * `page/quality` 是**事件驱动**的高频写入源：播放中约 35 处 `reportQuality()`
 * 随换集 / 角标 / 轨道 / 位置恢复反复触发，历史一份导出里单它就 26+ 条。
 * 日志缓冲扩到 500 条后，若不去重，新补的高价值 DNR / 更新 / 取流事件会被
 * 这一路单一来源逐日挤出 —— 等于白补。
 *
 * 去重口径：**同一来源（标签页）连续出现同一条 note 只记第一次**。
 * 它压的是"重复"，不是"限流"：note 一旦变化（进入新画质 / 新的改写结果），
 * 立刻放行。按 `sender.tab.id` 分键，避免 A 页的同名事件抑制 B 页的首次事件。
 *
 * ## 分层
 *
 * 纯逻辑，不碰 `chrome.*` / DOM —— 可以被单测直接 import。
 * 状态是模块级 Map（SW 存活期间稳定），与 `diag-store` 的实例 ID 无关。
 */

/** 每个 key 最多记住一条"上次的 note"，超过就整体清空（防标签页 ID 长期累积） */
const MAX_TRACKED_KEYS = 128;

const lastNoteByKey = new Map<number, string>();

/**
 * 这条 `page/quality` note 是否值得落盘。
 *
 * @param key 来源标签页 ID（没有标签页时调用方传固定值，如 -1）
 * @param note 本次 note（调用方已把 height 拼进去或note 优先时使用 note）
 * @returns `true` = 与上次不同（或首次），应写 diag；`false` = 连续重复，跳过
 */
export function shouldRecordQuality(key: number, note: string): boolean {
  if (lastNoteByKey.get(key) === note) return false;
  if (lastNoteByKey.size >= MAX_TRACKED_KEYS) lastNoteByKey.clear();
  lastNoteByKey.set(key, note);
  return true;
}

/** 仅供单测复位状态，生产路径不调用 */
export function resetQualityDedupe(): void {
  lastNoteByKey.clear();
}
