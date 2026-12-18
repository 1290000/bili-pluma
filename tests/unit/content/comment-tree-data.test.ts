/**
 * `src/content/comment-tree/data.ts` 单测（纯函数 + mock fetch，Node 环境）。
 *
 * 覆盖：正常解析（links + parents）、parent≠root 保留、member/content 保留与
 * 摘要截断、畸形响应降级、code≠0 降级、root 不符过滤、fetch 失败 / 非 200
 * 静默返回 null、ps=50 契约与大 ps 被拒时退回 20、按需取父页。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  buildThreadUrl,
  fetchParentPage,
  fetchThreadLinks,
  parseThreadLinks,
} from '../../../src/content/comment-tree/data';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('parseThreadLinks —— 只读 GET 响应解析', () => {
  it('正常形状：rpid / parent / root 提取，links 与 parents 同序', () => {
    const parsed = parseThreadLinks(
      {
        code: 0,
        data: {
          replies: [
            { rpid: 1, parent: 0, root: 1 },
            { rpid: 2, parent: 1, root: 1 },
          ],
        },
      },
      '1',
    );
    // 根楼自身 parent=0（B站 原样）—— data 层保留原始值 '0'，
    // 由 buildSubReplyThreadRows 统一把 parent==='0' 视作挂在 root 下
    expect(parsed?.links).toEqual([
      { replyId: '1', parentId: '0' },
      { replyId: '2', parentId: '1' },
    ]);
    expect(parsed?.parents.map((p) => p.replyId)).toEqual(['1', '2']);
    expect(parsed?.parents.map((p) => p.apiIndex)).toEqual([0, 1]);
  });

  it('parent≠root 多层被保留（架构师实测：例 326024128704 的 parent=322186525553）', () => {
    const parsed = parseThreadLinks(
      {
        code: 0,
        data: {
          replies: [
            { rpid: 322186525553, parent: 322186525553, root: 322186525553 },
            { rpid: 326024128704, parent: 322186525553, root: 322186525553 },
          ],
        },
      },
      '322186525553',
    );
    expect(parsed?.links[1]?.parentId).toBe('322186525553');
  });

  it('ADR 0051：保留 member.uname / avatar / content.message → ParentInfo', () => {
    const parsed = parseThreadLinks(
      {
        code: 0,
        data: {
          replies: [
            {
              rpid: 318559485057,
              parent: 210983142784,
              root: 210854967136,
              member: { uname: '牧泠鸢', avatar: 'http://i0.hdslb.com/a.jpg' },
              content: { message: '网页端支持但是要显示器支持windows也要打开hdr，然后就有了' },
            },
          ],
        },
      },
      '210854967136',
    );
    const parent = parsed?.parents[0];
    expect(parent).toEqual({
      replyId: '318559485057',
      uname: '牧泠鸢',
      avatarUrl: 'http://i0.hdslb.com/a.jpg',
      excerpt: '网页端支持但是要显示器支持windows也要打开hdr，然后就有了',
      apiIndex: 0,
    });
  });

  it('member / content 缺失只写 null，不丢弃这条回复（fail-soft 不伪造内容）', () => {
    const parsed = parseThreadLinks(
      { code: 0, data: { replies: [{ rpid: 7, root: 7, parent: 7, member: {}, content: null }] } },
      '7',
    );
    expect(parsed?.links).toEqual([{ replyId: '7', parentId: '7' }]);
    expect(parsed?.parents[0]).toEqual({
      replyId: '7',
      uname: null,
      avatarUrl: null,
      excerpt: null,
      apiIndex: 0,
    });
  });

  it('摘要在解析层截断到 80 字（含省略号），卡片再做单行 ellipsis', () => {
    const parsed = parseThreadLinks(
      {
        code: 0,
        data: {
          replies: [{ rpid: 7, root: 7, parent: 7, content: { message: '嗯'.repeat(200) } }],
        },
      },
      '7',
    );
    expect(Array.from(parsed?.parents[0]?.excerpt ?? '').length).toBe(80);
    expect(parsed?.parents[0]?.excerpt?.endsWith('…')).toBe(true);
  });

  it('root 不符的条目被过滤（防止混入别的楼）', () => {
    const parsed = parseThreadLinks(
      {
        code: 0,
        data: {
          replies: [
            { rpid: 1, parent: 1, root: 1 },
            { rpid: 2, parent: 2, root: 999 },
          ],
        },
      },
      '1',
    );
    expect(parsed?.links).toEqual([{ replyId: '1', parentId: '1' }]);
    expect(parsed?.parents).toHaveLength(1);
  });

  it('畸形响应一律返回 null', () => {
    expect(parseThreadLinks(null, '1')).toBeNull();
    expect(parseThreadLinks({ code: -404, data: { replies: [] } }, '1')).toBeNull();
    expect(parseThreadLinks({ code: 0, data: {} }, '1')).toBeNull();
    expect(parseThreadLinks({ code: 0, data: { replies: [] } }, '1')).toBeNull();
    expect(parseThreadLinks({ code: 0, data: { replies: [{ bad: 1 }] } }, '1')).toBeNull();
  });
});

describe('buildThreadUrl —— GET 参数反例守卫', () => {
  it('必带 type=1 / pn=1 / ps=50（漏 type 时 B站 code:-400，实测根因 R1）', () => {
    const url = buildThreadUrl('88', '100');
    expect(url).toBe('https://api.bilibili.com/x/v2/reply/reply?oid=88&type=1&root=100&pn=1&ps=50');
    expect(url).toContain('type=1');
    expect(url).toContain('pn=1');
    expect(url).toContain('ps=50');
    // 反例守卫：ADR 0051 明确把 20 提上来覆盖更多跨页父。
    expect(url).not.toContain('ps=20');
  });

  it('oid / root 走 encodeURIComponent，顺序固定不随参数漂移', () => {
    const url = buildThreadUrl('88', '100');
    expect(url.indexOf('oid=')).toBeLessThan(url.indexOf('type='));
    expect(url.indexOf('type=')).toBeLessThan(url.indexOf('root='));
    expect(buildThreadUrl('a&b', '1 2')).toContain('oid=a%26b&type=1&root=1%202');
  });

  it('按需取父页用 pn=N&ps=10（与 UI 每页 10 条一致）', () => {
    expect(buildThreadUrl('88', '100', 3, 10)).toContain('&pn=3&ps=10');
  });
});

describe('fetchThreadLinks —— 只读 GET 容错', () => {
  it('成功时返回 {links, parents}（一次 GET、GET + credentials include）', async () => {
    const spy = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        code: 0,
        data: {
          replies: [{ rpid: 1, parent: 1, root: 1, member: { uname: 'A' } }],
        },
      }),
    });
    vi.stubGlobal('fetch', spy);

    const result = await fetchThreadLinks('99', '1');
    expect(result?.links).toEqual([{ replyId: '1', parentId: '1' }]);
    expect(result?.parents[0]?.uname).toBe('A');
    expect(spy).toHaveBeenCalledTimes(1);
    const url = String(spy.mock.calls[0]?.[0]);
    expect(url).toContain('x/v2/reply/reply?oid=99&type=1&root=1&pn=1&ps=50');
    expect(spy.mock.calls[0]?.[1]?.method).toBe('GET');
    expect(spy.mock.calls[0]?.[1]?.credentials).toBe('include');
  });

  it('服务端静默 clamp（count>返回条数）→ 补一次 ps=20，避免跨页父退化成 C', async () => {
    const replies = Array.from({ length: 10 }, (_, index) => ({
      rpid: index + 1,
      parent: 1,
      root: 1,
    }));
    const spy = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ code: 0, data: { page: { count: 12 }, replies } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          code: 0,
          data: {
            page: { count: 12 },
            replies: [
              ...replies,
              { rpid: 11, parent: 1, root: 1 },
              { rpid: 12, parent: 1, root: 1 },
            ],
          },
        }),
      });
    vi.stubGlobal('fetch', spy);
    const result = await fetchThreadLinks('99', '1');
    expect(result?.links).toHaveLength(12);
    expect(spy).toHaveBeenCalledTimes(2);
    expect(String(spy.mock.calls[0]?.[0])).toContain('ps=50');
    expect(String(spy.mock.calls[1]?.[0])).toContain('ps=20');
  });

  it('服务端拒绝大 ps（code≠0）→ 静默退回 ps=20 契约，不让树降级', async () => {
    const spy = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ code: -400, data: {} }) })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ code: 0, data: { replies: [{ rpid: 1, parent: 1, root: 1 }] } }),
      });
    vi.stubGlobal('fetch', spy);
    const result = await fetchThreadLinks('99', '1');
    expect(result?.links).toEqual([{ replyId: '1', parentId: '1' }]);
    expect(spy).toHaveBeenCalledTimes(2);
    expect(String(spy.mock.calls[0]?.[0])).toContain('ps=50');
    expect(String(spy.mock.calls[1]?.[0])).toContain('ps=20');
  });

  it('fetch 抛错 → 静默返回 null', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    expect(await fetchThreadLinks('99', '1')).toBeNull();
  });

  it('非 200 → 返回 null', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false }));
    expect(await fetchThreadLinks('99', '1')).toBeNull();
  });

  it('json 解析失败 → 返回 null', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => {
          throw new Error('bad json');
        },
      }),
    );
    expect(await fetchThreadLinks('99', '1')).toBeNull();
  });
});

describe('fetchParentPage —— 「查看原评论」按需取页', () => {
  it('成功返回该页 parents；pn 非法时退到 1', async () => {
    const spy = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        code: 0,
        data: { replies: [{ rpid: 318559485057, parent: 1, root: 1 }] },
      }),
    });
    vi.stubGlobal('fetch', spy);
    const parents = await fetchParentPage('88', '1', 2);
    expect(parents?.[0]?.replyId).toBe('318559485057');
    expect(String(spy.mock.calls[0]?.[0])).toContain('&pn=2&ps=10');

    await fetchParentPage('88', '1', Number.NaN);
    expect(String(spy.mock.calls[1]?.[0])).toContain('&pn=1&ps=10');
  });

  it('失败静默返回 null，不刷控制台', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    expect(await fetchParentPage('88', '1', 2)).toBeNull();
  });
});
