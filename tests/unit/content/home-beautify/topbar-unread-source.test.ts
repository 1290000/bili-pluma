// @vitest-environment jsdom

/**
 * 顶栏未读主动来源（2026-12-27 二次修复）：直接查询页面自己用的未读接口，只解析计数。
 *
 * ## 测什么
 *
 * - 全部为 0 → `{ msgUnread: false, dynamicUnread: false }`；
 * - 消息（回复 / @ / 赞 / 系统消息）与私信任一有未读 → `msgUnread: true`；
 * - 动态未读 `update_info.item.count > 0` → `dynamicUnread: true`；
 * - 通知方式「不提醒」（`msg_notify === 3`）→ `msgUnread: false`；
 * - 未登录（code ≠ 0）/ 网络异常 / 非 200 → 对应字段 `null`（调用方回退 DOM 读取值）；
 * - 只发 GET + `credentials: 'include'`（跨子域带页面 cookie）。
 *
 * ## 反例
 *
 * - 把 `msg_notify` 判断删掉 → 「不提醒」用例必红；
 * - 失败时返回 `false` 而不是 `null` → 未登录 / 失败用例必红（会把 DOM 读取值覆盖成 false）。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  DYNAMIC_ENTRANCE_URL,
  buildDynamicEntranceUrl,
  LINK_SETTING_URL,
  MSGFEED_UNREAD_URL,
  SINGLE_UNREAD_URL,
  fetchUnreadCounts,
} from '../../../../src/content/home-beautify/topbar-unread-source';

function jsonResponse(body: unknown, ok = true): Response {
  return { ok, json: async () => body } as unknown as Response;
}

type RouteMap = Partial<Record<string, unknown>>;

function makeFetch(map: RouteMap): {
  fetchImpl: typeof fetch;
  calls: { url: string; init: RequestInit | undefined }[];
} {
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    if (!(url in map)) return jsonResponse({ code: -404 }, false);
    const value = map[url];
    if (value instanceof Error) throw value;
    return jsonResponse(value);
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}

const DYNAMIC_URL = buildDynamicEntranceUrl();

const EMPTY = {
  [MSGFEED_UNREAD_URL]: { code: 0, data: { at: 0, reply: 0, like: 0, sys_msg: 0 } },
  [SINGLE_UNREAD_URL]: {
    code: 0,
    data: {
      follow_unread: 0,
      unfollow_unread: 0,
      biz_msg_follow_unread: 0,
      biz_msg_unfollow_unread: 0,
    },
  },
  [LINK_SETTING_URL]: { code: 0, data: { msg_notify: 1, show_unfollowed_msg: 0 } },
  [DYNAMIC_URL]: { code: 0, data: { update_info: { item: { count: 0 } } } },
};

describe('顶栏未读主动来源（fetchUnreadCounts）', () => {
  it('★★ 全部为 0 → 两个字段都是 false；请求均带 credentials include', async () => {
    const { fetchImpl, calls } = makeFetch(EMPTY);
    const counts = await fetchUnreadCounts({ fetchImpl });
    expect(counts).toEqual({ msgUnread: false, dynamicUnread: false });
    expect(calls).toHaveLength(4);
    for (const call of calls) {
      expect(call.init?.method).toBe('GET');
      expect(call.init?.credentials).toBe('include');
    }
  });

  it('★★ 消息四项（回复 / @ / 赞 / 系统消息）任一 > 0 → msgUnread true', async () => {
    for (const key of ['at', 'reply', 'like', 'sys_msg']) {
      const { fetchImpl } = makeFetch({
        ...EMPTY,
        [MSGFEED_UNREAD_URL]: { code: 0, data: { at: 0, reply: 0, like: 0, sys_msg: 0, [key]: 1 } },
      });
      const counts = await fetchUnreadCounts({ fetchImpl });
      expect(counts.msgUnread, key).toBe(true);
    }
  });

  it('★★ 私信未读（含未关注 / 业务号）任一 > 0 → msgUnread true', async () => {
    for (const key of [
      'follow_unread',
      'unfollow_unread',
      'biz_msg_follow_unread',
      'biz_msg_unfollow_unread',
    ]) {
      const { fetchImpl } = makeFetch({
        ...EMPTY,
        [SINGLE_UNREAD_URL]: {
          code: 0,
          data: {
            follow_unread: 0,
            unfollow_unread: 0,
            biz_msg_follow_unread: 0,
            biz_msg_unfollow_unread: 0,
            [key]: 3,
          },
        },
      });
      const counts = await fetchUnreadCounts({ fetchImpl });
      expect(counts.msgUnread, key).toBe(true);
    }
  });

  it('★★ 动态未读 count > 0 → dynamicUnread true；消息仍按自身接口判定', async () => {
    const { fetchImpl } = makeFetch({
      ...EMPTY,
      [DYNAMIC_URL]: { code: 0, data: { update_info: { item: { count: 4 } } } },
    });
    const counts = await fetchUnreadCounts({ fetchImpl });
    expect(counts).toEqual({ msgUnread: false, dynamicUnread: true });
  });

  it('★★ 通知方式「不提醒」（msg_notify === 3）→ 有未读也不显示消息红点', async () => {
    const { fetchImpl } = makeFetch({
      ...EMPTY,
      [MSGFEED_UNREAD_URL]: { code: 0, data: { at: 0, reply: 2, like: 0, sys_msg: 0 } },
      [LINK_SETTING_URL]: { code: 0, data: { msg_notify: 3, show_unfollowed_msg: 0 } },
    });
    const counts = await fetchUnreadCounts({ fetchImpl });
    expect(counts.msgUnread).toBe(false);
  });

  it('★★ 未登录（code ≠ 0）→ 两个字段都是 null（调用方回退 DOM）', async () => {
    const { fetchImpl } = makeFetch({
      [MSGFEED_UNREAD_URL]: { code: -101, message: '账号未登录' },
      [SINGLE_UNREAD_URL]: { code: -101, message: '账号未登录' },
      [LINK_SETTING_URL]: { code: -101, message: '账号未登录' },
      [DYNAMIC_URL]: { code: -101, message: '账号未登录' },
    });
    const counts = await fetchUnreadCounts({ fetchImpl });
    expect(counts).toEqual({ msgUnread: null, dynamicUnread: null });
  });

  it('★★ 网络异常 / 非 200 → 对应字段 null，不抛错', async () => {
    const { fetchImpl } = makeFetch({
      [MSGFEED_UNREAD_URL]: new Error('network down'),
      [SINGLE_UNREAD_URL]: new Error('network down'),
      [LINK_SETTING_URL]: new Error('network down'),
      [DYNAMIC_URL]: new Error('network down'),
    });
    await expect(fetchUnreadCounts({ fetchImpl })).resolves.toEqual({
      msgUnread: null,
      dynamicUnread: null,
    });
  });

  it('★★ 部分失败：消息侧成功、动态失败 → msgUnread 有效、dynamicUnread 为 null', async () => {
    const { fetchImpl } = makeFetch({
      ...EMPTY,
      [DYNAMIC_URL]: new Error('boom'),
    });
    const counts = await fetchUnreadCounts({ fetchImpl });
    expect(counts).toEqual({ msgUnread: false, dynamicUnread: null });
  });
});

describe('buildDynamicEntranceUrl（动态未读必须带 cookie offset，2026-12-28 实测）', () => {
  afterEach(() => {
    for (const name of [
      'DedeUserID',
      'bp_t_offset_123456789',
      'bp_video_offset_123456789',
      'bp_article_offset_123456789',
    ]) {
      document.cookie = `${name}=; Max-Age=0; path=/`;
    }
  });

  it('★★ 从 cookie 读 uid 与三个 offset 拼进 URL；缺省 offset 为 0', () => {
    document.cookie = 'DedeUserID=123456789; path=/';
    document.cookie = 'bp_t_offset_123456789=1286567366301319168; path=/';
    document.cookie = 'bp_video_offset_123456789=111; path=/';
    expect(buildDynamicEntranceUrl(document)).toBe(
      `${DYNAMIC_ENTRANCE_URL}?alltype_offset=1286567366301319168&video_offset=111&article_offset=0`,
    );
  });

  it('★★ 未登录 / 无 cookie → 三个 offset 全为 0（不抛错）', () => {
    expect(buildDynamicEntranceUrl(document)).toBe(
      `${DYNAMIC_ENTRANCE_URL}?alltype_offset=0&video_offset=0&article_offset=0`,
    );
  });

  it('★★ fetchUnreadCounts 会把带 offset 的 URL 传给动态接口', async () => {
    document.cookie = 'DedeUserID=123456789; path=/';
    document.cookie = 'bp_t_offset_123456789=1286567366301319168; path=/';
    const { fetchImpl, calls } = makeFetch({
      ...EMPTY,
      [buildDynamicEntranceUrl(document)]: {
        code: 0,
        data: { update_info: { item: { count: 3 } } },
      },
    });
    const counts = await fetchUnreadCounts({ doc: document, fetchImpl });
    expect(counts.dynamicUnread).toBe(true);
    expect(calls.some((c) => c.url.includes('alltype_offset=1286567366301319168'))).toBe(true);
  });
});
