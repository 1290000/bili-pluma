/**
 * 树状楼中楼 —— **跨分页父节点解析器**（纯逻辑，零 DOM / 零浏览器 API / 零网络）。
 *
 * ## 它做什么（一句话）
 *
 * 用「真实 `parentId` + 当前页已渲染节点集合 + 父信息缓存 + 正文」派生一条回复的
 * **展示状态**（四态），供轻量上下文卡片读取。**只读派生，永不写回 parentId**。
 *
 * ## 为什么展示状态必须与 parentId 正交（ADR 0051 §二）
 *
 * 真机证明跨页断裂不是"父被提升成根评论"：GET 已拿到全部父子链，`depth=3`、
 * DFS order 都对；缺的是"父没有 DOM 节点 → overlay 拿不到几何 → 深层回复悬空且
 * 无上下文说明"。因此树拓扑（`buildReplyTree` / `buildConnectorPlan` / order /
 * `subtreeLastRowId`）一字不改，只在这里多算一个 `displayState`。
 *
 * ## 四态
 *
 * | 状态 | 判据 | 展示 |
 * | --- | --- | --- |
 * | `root` | `parent===rootId` 或 `parent==='0'` | 原样 |
 * | `normal` | 父在 `currentPageIds` | 原样 |
 * | `external-parent` | 父不在本页但缓存有 `ParentInfo` | 轻量卡片 + 查看原评论 |
 * | `missing-parent` | 其余：有 `回复 @X :` 则 mentionOnly，否则"未知回复对象" | 一行文本，无线 |
 *
 * ⚠️ 正文的 `@` **只用于 missing 状态取用户名**，绝不用来判断真实父子
 * （`parent` 字段权威，`dialog` 是顶层祖先）。分页切换也不改 `parentId`。
 */

import type { ReplyIdentity } from './core';
import { CONTEXT_EXCERPT_MAX, DISPLAY_PAGE_SIZE } from './layout';

/**
 * 展示状态——与真实 `parentId` 正交；默认 `normal`，只挂在行 / 树节点的可选字段上。
 */
export type ReplyDisplayState = 'normal' | 'external-parent' | 'missing-parent' | 'root';

/**
 * 父信息快照（来自那次只读 GET 或按需单页 GET）。
 *
 * 任何字段都可能取不到（`null`）——不伪造内容；`apiIndex` 是父在 GET `replies`
 * 数组里的下标，用来推算它在 B站 UI 的第几页。
 */
export interface ParentInfo {
  /** 父回复 rpid（十进制字符串） */
  replyId: string;
  /** 父作者用户名；取不到为 null */
  uname: string | null;
  /** 父作者头像 URL；取不到为 null */
  avatarUrl: string | null;
  /** 父正文摘要（解析层已截断到 `CONTEXT_EXCERPT_MAX` 字） */
  excerpt: string | null;
  /** 在 GET replies 数组中的下标（时间序 = UI 分页顺序） */
  apiIndex: number;
}

/** 展示状态的来源，诊断 / 单测用；不影响渲染分支 */
export type ParentContextSource = 'live-dom' | 'parent-cache' | 'message-prefix' | 'none';

/** `resolveParentContext()` 的只读输出 */
export interface ParentContext {
  /** 恒等于 `identity.parentId`——任何状态都不改写它 */
  parentId: string;
  state: ReplyDisplayState;
  source: ParentContextSource;
  uname: string | null;
  avatarUrl: string | null;
  excerpt: string | null;
  /** 仅 `external-parent` 有值：父所在的 UI 页码 */
  sourcePage: number | null;
  /** `missing-parent` 且只解析到 `@用户名` 时为 true */
  mentionOnly: boolean;
}

/** `resolveParentContext()` 的只读输入 */
export interface ParentResolutionInput {
  identity: ReplyIdentity;
  /** 当前页已渲染节点集合（`elById` 的 keys） */
  currentPageIds: ReadonlySet<string>;
  /** rpid → 父信息（来自 GET，绝不由展示状态生成） */
  parentCache: ReadonlyMap<string, ParentInfo>;
  /** 本条回复正文（只用于 missing 状态取 @用户名） */
  message: string;
}

/**
 * 摘要截断：单行友好、字符数上限 `maxChars`（含末尾省略号）。
 *
 * 用 `Array.from()` 按 Unicode 码点计数，避免 emoji / 中文被截成半个代理对。
 * 空正文返回 `null`（不伪造摘要）。
 *
 * @param text 原始正文
 * @param maxChars 最大字符数；非法值按默认上限处理
 * @returns 截断后的摘要，或 `null`
 */
export function truncateExcerpt(
  text: string,
  maxChars: number = CONTEXT_EXCERPT_MAX,
): string | null {
  if (typeof text !== 'string') return null;
  const limit =
    Number.isFinite(maxChars) && maxChars > 0 ? Math.trunc(maxChars) : CONTEXT_EXCERPT_MAX;
  const clean = text.trim();
  if (clean === '') return null;
  const chars = Array.from(clean);
  if (chars.length <= limit) return clean;
  if (limit === 1) return '…';
  return `${chars.slice(0, limit - 1).join('')}…`;
}

/**
 * 只解析正文前缀「回复 @X :」里的用户名（兼容「回覆」/ 中英文冒号）。
 *
 * ⚠️ 这不是父子判据：仅用于 C 状态展示「回复 @X」。没有前缀、冒号缺失、
 * 空用户名一律返回 `null`，调用方显示「未知回复对象」。
 *
 * @param message 评论正文
 * @returns @ 后面的用户名；取不到返回 `null`
 */
export function parseMentionName(message: string): string | null {
  if (typeof message !== 'string' || message === '') return null;
  const match = /^(?:回复|回覆)\s*@([^:：]{1,40}?)\s*[:：]/u.exec(message.trimStart());
  if (match === null) return null;
  const name = (match[1] ?? '').trim();
  return name === '' ? null : name;
}

/**
 * 从组件 `__data` 里只读地取正文（Node 单测可直接传普通对象）。
 *
 * B站 的正文在 `content.message`；结构漂移时返回空串，不抛错。
 *
 * @param data 组件实例 `__data`
 * @returns 正文字符串；取不到为 `''`
 */
export function readReplyMessage(data: unknown): string {
  if (data === null || typeof data !== 'object') return '';
  const bag = data as Record<string, unknown>;
  const content = bag.content;
  if (content !== null && typeof content === 'object') {
    const message = (content as Record<string, unknown>).message;
    if (typeof message === 'string') return message;
  }
  // 某些版本把 message 直接挂在顶层，兼容但优先级低于 content.message。
  return typeof bag.message === 'string' ? bag.message : '';
}

/**
 * 由 GET 数组下标推算父所在的 UI 页码。
 *
 * 真机确认：子回复 GET 的 `replies[]` 顺序与 UI 分页顺序一致、每页 10 条，
 * 故 `floor(apiIndex / 10) + 1` 在同一 root 内可靠（跨 root 不在本轮范围）。
 *
 * @param apiIndex GET replies 数组下标
 * @param pageSize UI 每页条数（默认 10）
 * @returns 1 起算的页码；非法输入返回 `null`
 */
export function pageOf(apiIndex: number, pageSize: number = DISPLAY_PAGE_SIZE): number | null {
  if (!Number.isFinite(apiIndex) || !Number.isFinite(pageSize)) return null;
  if (apiIndex < 0 || pageSize <= 0) return null;
  return Math.floor(apiIndex / pageSize) + 1;
}

/**
 * 四态解析器——纯函数、只读派生。
 *
 * 判据按序：root → normal → external-parent → missing-parent(mentionOnly) →
 * missing-parent(未知)。`parentCache` 命中不代表"父已渲染"，只代表"拿得到信息"。
 *
 * @param input 身份 / 当前页节点 / 父缓存 / 正文
 * @returns 展示上下文；`parentId` 恒等于输入身份的 `parentId`
 */
export function resolveParentContext(input: ParentResolutionInput): ParentContext {
  const { identity, currentPageIds, parentCache, message } = input;
  const parentId = identity.parentId;
  const base: ParentContext = {
    parentId,
    state: 'normal',
    source: 'none',
    uname: null,
    avatarUrl: null,
    excerpt: null,
    sourcePage: null,
    mentionOnly: false,
  };

  // A：真正的根下回复 / parent='0' —— 零卡片零新线。
  if (parentId === '0' || parentId === identity.rootId) return { ...base, state: 'root' };

  // A：父子同页（父当前有 DOM 节点）—— overlay 维持现状算法。
  if (currentPageIds.has(parentId)) return { ...base, state: 'normal', source: 'live-dom' };

  // B：父不在本页，但那次只读 GET 已带回父信息。
  const cached = parentCache.get(parentId);
  if (cached !== undefined) {
    return {
      ...base,
      state: 'external-parent',
      source: 'parent-cache',
      uname: cached.uname,
      avatarUrl: cached.avatarUrl,
      excerpt: cached.excerpt,
      sourcePage: pageOf(cached.apiIndex),
    };
  }

  // C：取不到父内容，只能从正文取 @用户名；仍不写 parentId。
  const mention = parseMentionName(message);
  if (mention !== null) {
    return {
      ...base,
      state: 'missing-parent',
      source: 'message-prefix',
      uname: mention,
      mentionOnly: true,
    };
  }

  // C′：连用户名也没有 —— 不伪造、不画线。
  return { ...base, state: 'missing-parent', source: 'none' };
}
