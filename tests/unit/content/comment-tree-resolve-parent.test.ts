/**
 * `src/content/comment-tree/resolve-parent.ts` 单测（纯函数，Node 环境）。
 *
 * 覆盖四态状态机穷举、@前缀解析、页码推算、摘要截断与正文读取。
 * 重点反例守卫：**展示状态永远不改写 parentId**，@提及不参与父子判定，
 * 父在缓存里但同页时仍判 normal（不画卡片）。
 */

import { describe, expect, it } from 'vitest';

import type { ReplyIdentity } from '../../../src/content/comment-tree/core';
import {
  pageOf,
  parseMentionName,
  readReplyMessage,
  resolveParentContext,
  truncateExcerpt,
  type ParentInfo,
} from '../../../src/content/comment-tree/resolve-parent';

function identity(parentId: string): ReplyIdentity {
  return { replyId: '318579086193', parentId, rootId: '210854967136', oid: '1801290672' };
}

const CACHED_PARENT: ParentInfo = {
  replyId: '318559485057',
  uname: '牧泠鸢',
  avatarUrl: 'http://i0.hdslb.com/bfs/face/a.jpg',
  excerpt: '网页端支持但是要显示器支持windows也要打开hdr，然后就有了',
  apiIndex: 4,
};

/** 构造只读输入（默认：父不在本页、无缓存、正文带 @） */
function input(
  parentId: string,
  overrides: {
    currentPageIds?: string[];
    parentCache?: ParentInfo[];
    message?: string;
  } = {},
) {
  const currentPageIds = new Set(overrides.currentPageIds ?? ['318579086193']);
  const parentCache = new Map((overrides.parentCache ?? []).map((info) => [info.replyId, info]));
  return {
    identity: identity(parentId),
    currentPageIds,
    parentCache,
    message: overrides.message ?? '回复 @牧泠鸢 :确实，现在新电脑支持HDR[笑哭]',
  };
}

describe('resolveParentContext —— 四态穷举', () => {
  it('A：parent === root → root，零卡片零新线，parentId 不变', () => {
    const ctx = resolveParentContext(input('210854967136'));
    expect(ctx.state).toBe('root');
    expect(ctx.source).toBe('none');
    expect(ctx.parentId).toBe('210854967136');
    expect(ctx.sourcePage).toBeNull();
    expect(ctx.uname).toBeNull();
  });

  it("A：parent === '0' → root（B站 根楼原样值）", () => {
    const ctx = resolveParentContext(input('0'));
    expect(ctx.state).toBe('root');
    expect(ctx.parentId).toBe('0');
  });

  it('A：父子同页 → normal / live-dom，即使缓存里有同一父也不出卡片', () => {
    const ctx = resolveParentContext(
      input('318559485057', {
        currentPageIds: ['318579086193', '318559485057'],
        parentCache: [CACHED_PARENT],
      }),
    );
    expect(ctx.state).toBe('normal');
    expect(ctx.source).toBe('live-dom');
    expect(ctx.uname).toBeNull();
    expect(ctx.sourcePage).toBeNull();
  });

  it('B：父不在本页但缓存命中 → external-parent，信息来自缓存，parentId 原样', () => {
    const ctx = resolveParentContext(input('318559485057', { parentCache: [CACHED_PARENT] }));
    expect(ctx.state).toBe('external-parent');
    expect(ctx.source).toBe('parent-cache');
    expect(ctx.parentId).toBe('318559485057');
    expect(ctx.uname).toBe('牧泠鸢');
    expect(ctx.avatarUrl).toBe(CACHED_PARENT.avatarUrl);
    expect(ctx.excerpt).toBe(CACHED_PARENT.excerpt);
    expect(ctx.sourcePage).toBe(1); // apiIndex=4 → floor(4/10)+1
    expect(ctx.mentionOnly).toBe(false);
  });

  it('B：apiIndex=19/20 的页码分别是 2/3（分页边界）', () => {
    const cases: Array<[number, number]> = [
      [9, 1],
      [10, 2],
      [19, 2],
      [20, 3],
    ];
    for (const [index, page] of cases) {
      const ctx = resolveParentContext(
        input('318559485057', { parentCache: [{ ...CACHED_PARENT, apiIndex: index }] }),
      );
      expect(ctx.sourcePage, `apiIndex=${index}`).toBe(page);
    }
  });

  it('C：缓存未命中但正文有「回复 @X :」→ missing-parent / mentionOnly，parentId 仍是数值父 id', () => {
    const ctx = resolveParentContext(input('318559485057'));
    expect(ctx.state).toBe('missing-parent');
    expect(ctx.source).toBe('message-prefix');
    expect(ctx.uname).toBe('牧泠鸢');
    expect(ctx.mentionOnly).toBe(true);
    expect(ctx.parentId).toBe('318559485057');
    expect(ctx.parentId).not.toBe('牧泠鸢'); // 反例守卫：绝不把 @用户名 写成 parentId
    expect(ctx.sourcePage).toBeNull();
    expect(ctx.avatarUrl).toBeNull();
    expect(ctx.excerpt).toBeNull();
  });

  it('C′：连用户名也取不到 → 「未知回复对象」形态，无线无页码', () => {
    const ctx = resolveParentContext(input('318559485057', { message: '一个普通评论' }));
    expect(ctx.state).toBe('missing-parent');
    expect(ctx.source).toBe('none');
    expect(ctx.uname).toBeNull();
    expect(ctx.mentionOnly).toBe(false);
    expect(ctx.parentId).toBe('318559485057');
  });

  it('反例守卫：正文 @ 不参与父子判定——@对象与 parentId 不同也不改 parentId', () => {
    const ctx = resolveParentContext(input('999', { message: '回复 @另一个人 :补充一句' }));
    expect(ctx.parentId).toBe('999');
    expect(ctx.uname).toBe('另一个人');
    expect(ctx.state).toBe('missing-parent');
  });
});

describe('parseMentionName —— 只取用户名，不判父子', () => {
  it('真机形态「回复 @牧泠鸢 :确实…」', () => {
    expect(parseMentionName('回复 @牧泠鸢 :确实，现在新电脑支持HDR')).toBe('牧泠鸢');
  });

  it('兼容回覆 / 无空格 / 全角冒号 / 用户名带空格', () => {
    expect(parseMentionName('回复@小明:你好')).toBe('小明');
    expect(parseMentionName('回覆 @张三 ：收到')).toBe('张三');
    expect(parseMentionName('回复 @A B :x')).toBe('A B');
  });

  it('无前缀 / 无冒号 / 空名字 / 非字符串 → null', () => {
    expect(parseMentionName('今天天气不错 @某人')).toBeNull();
    expect(parseMentionName('回复 @某人 没有冒号')).toBeNull();
    expect(parseMentionName('回复 @ :空')).toBeNull();
    expect(parseMentionName('')).toBeNull();
    expect(parseMentionName(null as unknown as string)).toBeNull();
  });
});

describe('pageOf / truncateExcerpt / readReplyMessage', () => {
  it('pageOf：1 起算、非法输入返回 null', () => {
    expect(pageOf(0)).toBe(1);
    expect(pageOf(9)).toBe(1);
    expect(pageOf(10)).toBe(2);
    expect(pageOf(124)).toBe(13);
    expect(pageOf(9, 5)).toBe(2);
    expect(pageOf(-1)).toBeNull();
    expect(pageOf(Number.NaN)).toBeNull();
    expect(pageOf(1, 0)).toBeNull();
  });

  it('truncateExcerpt：≤80 字，超长截断且保留省略号，emoji 不被截半个', () => {
    expect(truncateExcerpt('')).toBeNull();
    expect(truncateExcerpt('   ')).toBeNull();
    expect(truncateExcerpt('短文本')).toBe('短文本');
    const long = '嗯'.repeat(200);
    const cut = truncateExcerpt(long);
    expect(cut).not.toBeNull();
    expect(Array.from(cut ?? '').length).toBe(80);
    expect((cut ?? '').endsWith('…')).toBe(true);
    expect(Array.from(truncateExcerpt('😀'.repeat(100)) ?? '').length).toBe(80);
  });

  it('readReplyMessage：content.message 优先，结构漂移返回空串', () => {
    expect(readReplyMessage({ content: { message: '回复 @A :x' } })).toBe('回复 @A :x');
    expect(readReplyMessage({ message: '顶层兜底' })).toBe('顶层兜底');
    expect(readReplyMessage({ content: { message: 123 } })).toBe('');
    expect(readReplyMessage(null)).toBe('');
    expect(readReplyMessage('oops')).toBe('');
  });
});
