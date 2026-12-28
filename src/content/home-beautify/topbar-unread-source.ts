/**
 * 顶栏未读红点的**主动来源**（2026-12-27 二次修复）。
 *
 * 只读原 header DOM 不够：原站角标自己就更新得很慢 / 不可靠 ——
 * - 动态入口的未读只在页面加载时拉一次（`x/web-interface/dynamic/entrance`），看完动态回来
 *   原 DOM 的红点不会消失（只有悬停面板关闭或刷新页面才清）；
 * - 消息入口靠 iframe localStorage 握手 + 60s 定时器，且 `window.onmessage` 被其它脚本覆盖 /
 *   消息页上走推送分支时都可能不刷新。
 * 所以这里直接查询页面自己用的那组未读接口（只取计数，不读也不存任何用户信息、不写存储），
 * 结果优先于 DOM 读取；接口失败 / 未登录时返回 `null`，调用方回退 DOM 值。
 */

/** 一次未读查询结果；`null` 表示该字段未知（未登录 / 请求失败），调用方保留 DOM 读取值 */
export interface UnreadCounts {
  msgUnread: boolean | null;
  dynamicUnread: boolean | null;
}

/** 请求超时：未读接口实测 < 500ms，6s 足够容错 */
export const UNREAD_FETCH_TIMEOUT_MS = 6_000;

/** 消息通知未读（回复我的 / @我的 / 收到的赞 / 系统消息） */
export const MSGFEED_UNREAD_URL =
  'https://api.vc.bilibili.com/x/im/web/msgfeed/unread?build=0&mobi_app=web';
/** 私信未读 */
export const SINGLE_UNREAD_URL =
  'https://api.vc.bilibili.com/session_svr/v1/session_svr/single_unread?build=0&mobi_app=web&unread_type=0';
/** 通知提醒方式（`msg_notify`: 1=显示数字 2=红点 3=不提醒） */
export const LINK_SETTING_URL =
  'https://api.vc.bilibili.com/link_setting/v1/link_setting/get?build=0&mobi_app=web&msg_notify=1&show_unfollowed_msg=1';
/** 动态未读（`data.update_info.item.count`）；请求 URL 由 `buildDynamicEntranceUrl()` 拼参数 */
export const DYNAMIC_ENTRANCE_URL = 'https://api.bilibili.com/x/web-interface/dynamic/entrance';

/** B站 通知提醒方式枚举：不提醒 */
const MSG_NOTIFY_NO_REMINDER = 3;

type JsonRecord = Record<string, unknown>;

function asRecord(value: unknown): JsonRecord | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as JsonRecord)
    : null;
}

/** 非负有限数字 → 数字，其余一律 0 */
function count(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.trunc(value) : 0;
}

/** 读一个 cookie（decode + 去引号）；读不到返回空串 */
function readCookie(doc: Document | undefined, name: string): string {
  try {
    const raw = doc?.cookie ?? '';
    if (!raw) return '';
    for (const part of raw.split(';')) {
      const eq = part.indexOf('=');
      if (eq < 0) continue;
      if (part.slice(0, eq).trim() !== name) continue;
      let value = part.slice(eq + 1).trim();
      try {
        value = decodeURIComponent(value);
      } catch {
        /* 保留原值 */
      }
      return value.replace(/^"|"$/g, '');
    }
  } catch {
    /* 忽略：读不到按缺省处理 */
  }
  return '';
}

/** 当前登录 uid：`DedeUserID` cookie 优先，其次原 header 头像链接 `space.bilibili.com/<uid>` */
function readUid(doc: Document | undefined): string {
  const fromCookie = readCookie(doc, 'DedeUserID');
  if (/^\d+$/.test(fromCookie)) return fromCookie;
  try {
    const anchor = doc?.querySelector('.bili-header a[href*="space.bilibili.com/"]');
    const href = anchor?.getAttribute('href') ?? '';
    const match = /space\.bilibili\.com\/(\d+)/.exec(href);
    if (match?.[1]) return match[1];
  } catch {
    /* 忽略 */
  }
  return '';
}

/**
 * 动态未读接口 URL：**必须带** `alltype_offset / video_offset / article_offset`（原站从 cookie
 * `bp_t_offset_<uid>` / `bp_video_offset_<uid>` / `bp_article_offset_<uid>` 读，缺省 0）。
 *
 * 2026-12-28 实测：原站首页加载时带 offset 请求 `dynamic/entrance` 返回未读数 5，而不带参数的
 * 请求返回 0 —— 缺参数会把真实未读红点误判为「无未读」覆盖掉。
 */
export function buildDynamicEntranceUrl(doc?: Document): string {
  const uid = readUid(doc);
  const offset = (prefix: string): string =>
    (uid ? readCookie(doc, `${prefix}_${uid}`) : '') || '0';
  return (
    `${DYNAMIC_ENTRANCE_URL}?alltype_offset=${encodeURIComponent(offset('bp_t_offset'))}` +
    `&video_offset=${encodeURIComponent(offset('bp_video_offset'))}` +
    `&article_offset=${encodeURIComponent(offset('bp_article_offset'))}`
  );
}

/** 发一次只读 GET，成功（HTTP 200 且 `code === 0`）返回 `data` 对象；任何异常返回 null */
async function getData(url: string, fetchImpl: typeof fetch): Promise<JsonRecord | null> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = setTimeout(() => controller?.abort(), UNREAD_FETCH_TIMEOUT_MS);
  try {
    const response = await fetchImpl(url, {
      method: 'GET',
      // 跨子域：include 才会带页面 cookie（同 comment-tree/data.ts 的约定）
      credentials: 'include',
      signal: controller ? controller.signal : null,
    });
    if (!response.ok) return null;
    const payload: unknown = await response.json();
    const top = asRecord(payload);
    if (!top || top.code !== 0) return null;
    return asRecord(top.data);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** `fetchUnreadCounts` 入参 */
export interface UnreadFetchOptions {
  /** 用于读 cookie（uid / 动态已读 offset）；不传时动态接口按 offset=0 请求 */
  doc?: Document;
  /** 测试注入；默认全局 fetch */
  fetchImpl?: typeof fetch;
}

/**
 * 查询当前未读数（并发 4 个只读 GET，只解析计数）。
 *
 * - 消息：`msgfeed/unread` 四项之和 + `single_unread` 四项之和 > 0；若通知方式为「不提醒」→ false；
 * - 动态：`dynamic/entrance`（带 cookie offset）的 `update_info.item.count > 0`；
 * - 对应接口全部失败 / 未登录 → 该字段 `null`（回退 DOM 读取）。
 */
export async function fetchUnreadCounts(options: UnreadFetchOptions = {}): Promise<UnreadCounts> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const empty: UnreadCounts = { msgUnread: null, dynamicUnread: null };
  if (typeof fetchImpl !== 'function') return empty;

  const [feed, single, setting, dynamic] = await Promise.all([
    getData(MSGFEED_UNREAD_URL, fetchImpl),
    getData(SINGLE_UNREAD_URL, fetchImpl),
    getData(LINK_SETTING_URL, fetchImpl),
    getData(buildDynamicEntranceUrl(options.doc), fetchImpl),
  ]);

  let msgUnread: boolean | null = null;
  if (feed || single) {
    const feedData = feed;
    const singleData = single;
    const total =
      count(feedData?.at) +
      count(feedData?.reply) +
      count(feedData?.like) +
      count(feedData?.sys_msg) +
      count(singleData?.follow_unread) +
      count(singleData?.unfollow_unread) +
      count(singleData?.biz_msg_follow_unread) +
      count(singleData?.biz_msg_unfollow_unread);
    msgUnread = total > 0;
    if (count(setting?.msg_notify) === MSG_NOTIFY_NO_REMINDER) msgUnread = false;
  }

  let dynamicUnread: boolean | null = null;
  if (dynamic) {
    const updateInfo = asRecord(dynamic.update_info);
    const item = asRecord(updateInfo?.item);
    dynamicUnread = count(item?.count) > 0;
  }

  return { msgUnread, dynamicUnread };
}
