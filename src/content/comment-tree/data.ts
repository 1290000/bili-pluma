/**
 * 树状楼中楼 —— **只读层级数据**（MAIN world，`document_start` 注入的入口里调用）。
 *
 * ## 它做什么（一句话）
 *
 * 开关打开时，对每个根楼发**一次**只读 GET
 * `https://api.bilibili.com/x/v2/reply/reply?oid=...&type=1&root=<rpid>&pn=1&ps=50`，
 * 用**当前页面登录态**（MAIN world 的 `fetch` 天然带页面 cookie）拿完整父子层级
 * **以及每条回复的 member/content**（ADR 0051：父上下文卡片的来源）。
 *
 * ⚠️ `type=1` 是**必填**：缺它 B站 返回 HTTP 200 但 `code:-400`（架构师实测），
 * `parseThreadLinks` 会按 fail-soft 返回 `null` → 永远只能浅层。
 * `ps` 从 20 提到 50（覆盖更多跨页父，仍一次 GET）；若服务端拒绝大 ps，
 * 或静默 clamp 到比实际总数还少的条数，`fetchThreadLinks()` 静默退回 20 条契约，
 * 不把评论区降级成浅层（仍不扫多页）。
 *
 * 「查看原评论」点击时另可在**未缓存的目标页**发一次 `pn=N&ps=10` 只读 GET
 * (`fetchParentPage`)，拿到同一 root 内的父信息补缓存；仍不自动扫多页。
 *
 * ## 绝对不做的事（不可翻案决策）
 *
 * - **不进 DNR、不改响应体、不碰 `dnr.ts`** —— 本文件只发普通只读 GET，
 *   读的是 B站 本来就返回的 JSON，不在网络层做任何改写；
 * - 不读 / 不碰凭据，不把任何数据发给 background 或扩展页；
 * - 失败时**静默降级**：返回 `null`，观察器据此只用 DOM 已渲染的浅层继续工作，
 *   不报错、不刷控制台（异常全部吞掉）。
 *
 * ## 为什么用 MAIN world 的 fetch
 *
 * B站 这个接口需要 `Referer` / 登录 cookie 才回完整层级。ISOLATED world 的
 * `fetch` 走扩展上下文、没有页面的 cookie 语义；MAIN world 的 `fetch` 用的是
 * 页面当前登录态，正是架构师实测（登录 Edge）能拿到 `parent≠root` 多层的那条路径。
 *
 * ⚠️ 本文件属 `content` 层，`fetch` 是允许的（boundary check 只扫 `src/core` / `src/shared`）。
 * 但它必须保持「零副作用、零控制台输出」：任何异常都返回 `null`。
 */

import type { SubReplyThreadLink } from './core';
import { normalizeReplyId } from './core';
import { LEGACY_THREAD_PAGE_SIZE, PARENT_PAGE_SIZE, THREAD_PAGE_SIZE } from './layout';
import { truncateExcerpt, type ParentInfo } from './resolve-parent';

/** 只读 GET 的超时（毫秒）。超时后按失败降级，不阻塞评论区渲染。 */
const FETCH_TIMEOUT_MS = 4000;

/** 单次响应的合理上限：异常大的数据多半是结构漂移，按失败降级。 */
const MAX_REPLIES = 500;

/**
 * 一次只读 GET 的完整产物。
 *
 * - `links`：父子链（拓扑层唯一输入，形状与旧版一致）；
 * - `parents`：每条回复的父信息快照（ADR 0051 的卡片缓存来源）。
 *
 * 两个数组同序，`parents[i].replyId === links[i].replyId`；被过滤的脏条目两边都不出现。
 */
export interface ThreadLinksResult {
  links: SubReplyThreadLink[];
  parents: ParentInfo[];
}

/** 从未知对象里读一个非空字符串字段；取不到返回 null */
function readString(bag: Record<string, unknown>, key: string): string | null {
  const value = bag[key];
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

/**
 * 从一次只读 GET 的原始回复里抽出父子链 + 父信息快照。
 *
 * 只认 B站 的实际形状：`{ code: 0, data: { replies: [...] } }`。
 * 每条回复取 `rpid` / `parent` / `root`（拓扑），以及
 * `member.uname` / `member.avatar` / `content.message`（卡片展示）。
 * 任何一层缺失 / 形状异常 → 整次返回 `null`。
 *
 * ⚠️ 字段缺失**不是**整条丢弃的理由：`uname` / `avatar` / `message` 任一取不到
 * 只写入 `null`，让展示层降级为"未知回复对象"，绝不伪造内容。
 *
 * 导出是为了能在 Node 单测里穷举各种畸形响应，无须真的发网络请求。
 *
 * @param payload `response.json()` 的结果（未知形状）
 * @param expectedRoot 期望的根 rpid；回复里 `root` 与它不符的条目会被忽略，
 *   防止把「另一个楼的回复」混进来
 * @returns `{links, parents}`；无有效数据返回 `null`
 */
export function parseThreadLinks(payload: unknown, expectedRoot: string): ThreadLinksResult | null {
  if (payload === null || typeof payload !== 'object') return null;
  const top = payload as Record<string, unknown>;
  if (top.code !== 0) return null;
  const data = top.data;
  if (data === null || typeof data !== 'object') return null;
  const replies = (data as Record<string, unknown>).replies;
  if (!Array.isArray(replies) || replies.length === 0) return null;

  const links: SubReplyThreadLink[] = [];
  const parents: ParentInfo[] = [];
  for (let index = 0; index < replies.length; index += 1) {
    const raw = replies[index];
    if (raw === null || typeof raw !== 'object') continue;
    const bag = raw as Record<string, unknown>;
    const replyId = normalizeReplyId(bag.rpid ?? bag.rpid_str);
    if (replyId === null) continue;
    const rootId = normalizeReplyId(bag.root ?? bag.root_str);
    // 回复里没带 root（某些版本）时按 expectedRoot 处理，不算异常。
    if (rootId !== null && rootId !== expectedRoot) continue;
    const parentId = normalizeReplyId(bag.parent ?? bag.parent_str) ?? expectedRoot;

    const member = bag.member !== null && typeof bag.member === 'object' ? bag.member : null;
    const content = bag.content !== null && typeof bag.content === 'object' ? bag.content : null;
    const uname = member === null ? null : readString(member as Record<string, unknown>, 'uname');
    const avatarUrl =
      member === null ? null : readString(member as Record<string, unknown>, 'avatar');
    const rawMessage =
      content === null ? null : readString(content as Record<string, unknown>, 'message');

    links.push({ replyId, parentId });
    parents.push({
      replyId,
      uname,
      avatarUrl,
      excerpt: rawMessage === null ? null : truncateExcerpt(rawMessage),
      // apiIndex 用原始 replies 下标：真机确认它等于 UI 时间序，可推 UI 页码。
      apiIndex: index,
    });
    if (links.length >= MAX_REPLIES) break;
  }
  return links.length > 0 ? { links, parents } : null;
}

/**
 * 构造只读 GET 的 URL（纯函数，导出供单测穷举）。
 *
 * ## 为什么必须带 `type=1`
 *
 * B站 `x/v2/reply/reply` 漏传 `type` 时**仍返回 HTTP 200**，但 body 是
 * `{"code":-400,"message":"type can not be empty"}` —— 只看 `response.ok`
 * 会误判成功。架构师登录态实测：
 * - `?oid=&root=`        → `code:-400`，0 条；
 * - `?oid=&type=1&root=` → `code:0`，10 条（6 条 `parent≠root`）；
 * - 再加 `&pn=1&ps=20`   → 20 条（14 条多层）；
 * - ADR 0051 把 `ps` 提到 50 以覆盖更多跨页父（服务端若收紧由调用方退回 20）。
 *
 * 参数顺序固定为 `oid → type → root → pn → ps`，避免单测依赖对象枚举顺序。
 *
 * @param oid  被回复对象 id（视频 aid / 动态 id 等）
 * @param root 根评论 rpid
 * @param pn   页码（1 起算；按需取父页时传 N）
 * @param ps   单页条数
 * @returns 带完整参数的 GET URL
 */
export function buildThreadUrl(
  oid: string,
  root: string,
  pn: number = 1,
  ps: number = THREAD_PAGE_SIZE,
): string {
  return (
    `https://api.bilibili.com/x/v2/reply/reply?oid=${encodeURIComponent(oid)}` +
    `&type=1&root=${encodeURIComponent(root)}&pn=${pn}&ps=${ps}`
  );
}

/** 一次 GET 的内部产物：解析结果 + `data.page.count`（用于识别服务端静默 clamp） */
interface RawPage {
  result: ThreadLinksResult;
  totalCount: number | null;
}

/** 只读地取 `data.page.count`；结构漂移返回 null，不影响主解析 */
function readPageCount(payload: unknown): number | null {
  if (payload === null || typeof payload !== 'object') return null;
  const top = payload as Record<string, unknown>;
  const data = top.data;
  if (data === null || typeof data !== 'object') return null;
  const page = (data as Record<string, unknown>).page;
  if (page === null || typeof page !== 'object') return null;
  const count = (page as Record<string, unknown>).count;
  return typeof count === 'number' && Number.isFinite(count) && count >= 0
    ? Math.trunc(count)
    : null;
}

/**
 * 发一次只读 GET 并解析（内部实现，两个公开入口共用）。
 *
 * 任何一步抛错都返回 `null`，不刷控制台。
 */
async function fetchThreadPage(
  oid: string,
  root: string,
  pn: number,
  ps: number,
): Promise<RawPage | null> {
  const url = buildThreadUrl(oid, root, pn, ps);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: 'GET',
      // api.bilibili.com 与页面（www / space / t）**跨源**：必须用 include 才带页面 cookie。
      credentials: 'include',
      signal: controller.signal,
    });
    if (!response.ok) return null;
    const payload: unknown = await response.json();
    const result = parseThreadLinks(payload, root);
    return result === null ? null : { result, totalCount: readPageCount(payload) };
  } catch {
    /* 静默：网络 / 超时 / 解析异常一律降级 */
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 发**一次**只读 GET 拿某根楼的完整层级与父信息。
 *
 * 先用 `ps=50`；下面两种情况才补一次 `ps=20`（已实测契约）：
 * 1. 服务端显式拒绝（HTTP 非 200 / `code≠0` / 解析失败）；
 * 2. 服务端**静默 clamp**：`data.page.count` 说还有更多条，但返回条数已少于请求 ps
 *    （否则 ps 提升反而会让跨页父从 B 退化成 C）。
 * 正常路径恒为一次 GET；兜底路径仍不扫多页、不发非 GET。
 *
 * @param oid  被回复对象 id（读不到时调用方直接不发请求）
 * @param root 根评论 rpid
 * @returns `{links, parents}`；任何异常都返回 `null`
 */
export async function fetchThreadLinks(
  oid: string,
  root: string,
): Promise<ThreadLinksResult | null> {
  const primary = await fetchThreadPage(oid, root, 1, THREAD_PAGE_SIZE);
  if (primary === null) {
    const fallback = await fetchThreadPage(oid, root, 1, LEGACY_THREAD_PAGE_SIZE);
    return fallback === null ? null : fallback.result;
  }
  const received = primary.result.parents.length;
  const silentlyClamped =
    primary.totalCount !== null && primary.totalCount > received && received < THREAD_PAGE_SIZE;
  if (!silentlyClamped) return primary.result;
  const fallback = await fetchThreadPage(oid, root, 1, LEGACY_THREAD_PAGE_SIZE);
  return fallback === null ? primary.result : fallback.result;
}

/**
 * 按需取一页父信息（仅「查看原评论」点击、目标页未缓存时调用）。
 *
 * `pn=N&ps=10` 与 UI 每页 10 条一致，所以本页的 `apiIndex` 仍可直接推 UI 页码。
 * 不发后台请求、不写缓存（由 observe 的 `parentCache` 统一持有）、fail-soft。
 *
 * @param oid  被回复对象 id
 * @param root 根评论 rpid（只取同一 root 内的回复）
 * @param pn   目标 UI 页码（1 起算）
 * @returns 该页的父信息数组；任何异常 / 无数据返回 `null`
 */
export async function fetchParentPage(
  oid: string,
  root: string,
  pn: number,
): Promise<ParentInfo[] | null> {
  const page = Number.isFinite(pn) && pn >= 1 ? Math.trunc(pn) : 1;
  const result = await fetchThreadPage(oid, root, page, PARENT_PAGE_SIZE);
  return result === null ? null : result.result.parents;
}
