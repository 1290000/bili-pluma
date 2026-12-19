/**
 * `src/content/comment-tree/core.ts` 全分支单测（纯函数，Node 环境）。
 *
 * 覆盖：id 规范化、`__data` 身份、DFS 多层不封顶、悬空父降级、真实父子边、
 * 「回复@X：」算法存档。
 *
 * R3 核心守卫（真机根因：DOM 时间序 + 父子不相邻）：
 * - `buildReplyTree()` **只认 parent**，`dialog` / `@提及` 都不得当父；
 * - DFS 序 ≠ 时间序，子树在 DFS 序里连续；
 * - `buildConnectorPlan()` 收 `renderedIds`，spine 带 `subtreeLastRowId`，
 *   root 永不建 spine；单子父不建 spine 但 elbow 数据完整（overlay 画短肘线）；
 * - 四种用户树结构（单子 / 多子 / 多级 / 多分支）逐条断言。
 */

import { describe, expect, it } from 'vitest';

import {
  buildConnectorPlan,
  buildReplyTree,
  buildSubReplyThreadRows,
  deriveLayoutAnchors,
  hasThreadReplyPrefix,
  isThreadReplyId,
  mergeReplyLinks,
  normalizeReplyId,
  readReplyIdentity,
  type ReplyTree,
  type SubReplyThreadLink,
} from '../../../src/content/comment-tree/core';

/** 所有 links 都渲染时的 renderedIds（单测便利函数） */
function allIds(links: ReadonlyArray<SubReplyThreadLink>): Set<string> {
  return new Set(links.map((link) => link.replyId));
}

/** 某节点的子树大小（递归，纯函数） */
function countDescendants(tree: ReplyTree, id: string): number {
  const node = tree.nodesById.get(id);
  if (node === undefined) return 0;
  return node.childIds.reduce((sum, childId) => sum + 1 + countDescendants(tree, childId), 0);
}

/**
 * 子树在**渲染序**里是否连续。
 *
 * 这里刻意用 `renderedDfsOrder.indexOf()` 而不是 `dfsIndex`：
 * 把 renderedDfsOrder 改回 DOM 时间序（反例验证）时，本断言必须变红。
 */
function renderedSubtreeContinuous(tree: ReplyTree, id: string): boolean {
  const node = tree.nodesById.get(id);
  if (node === undefined) return false;
  const start = tree.renderedDfsOrder.indexOf(id);
  if (start < 0) return false;
  const size = 1 + countDescendants(tree, id);
  const block = tree.renderedDfsOrder.slice(start, start + size);
  const expected = new Set([id, ...collectDescendants(tree, id)]);
  return block.length === size && block.every((entry) => expected.has(entry));
}

/** 收集全部后代 id（DFS） */
function collectDescendants(tree: ReplyTree, id: string): string[] {
  const node = tree.nodesById.get(id);
  if (node === undefined) return [];
  const result: string[] = [];
  for (const childId of node.childIds) {
    result.push(childId, ...collectDescendants(tree, childId));
  }
  return result;
}

describe('normalizeReplyId —— id 规范化', () => {
  it('number 与 string 收敛成同一个十进制字符串键（避免大整数精度丢失）', () => {
    expect(normalizeReplyId(326024128704)).toBe('326024128704');
    expect(normalizeReplyId('326024128704')).toBe('326024128704');
    expect(normalizeReplyId('  326024128704  ')).toBe('326024128704');
  });

  it('非法形态（负数 / 小数截断 / 非数字串 / 对象）', () => {
    expect(normalizeReplyId(-1)).toBeNull();
    expect(normalizeReplyId(12.9)).toBe('12');
    expect(normalizeReplyId('abc')).toBeNull();
    expect(normalizeReplyId({ rpid: 1 })).toBeNull();
    expect(normalizeReplyId(null)).toBeNull();
  });
});

describe('readReplyIdentity —— 读 __data（只认 parent）', () => {
  it('正常：同时认 rpid/root/parent 与 _str 两套字段', () => {
    expect(readReplyIdentity({ rpid: 1, root: 1, parent: 1, oid: 99, parent_str: '2' })).toEqual({
      replyId: '1',
      rootId: '1',
      parentId: '1',
      oid: '99',
    });
  });

  it('缺 parent → 退化成 rootId；缺 root → 退化成 replyId', () => {
    expect(readReplyIdentity({ rpid: 5 })).toEqual({
      replyId: '5',
      rootId: '5',
      parentId: '5',
      oid: null,
    });
  });

  it('拿不到 rpid → null；非对象 → null', () => {
    expect(readReplyIdentity({ root: 1 })).toBeNull();
    expect(readReplyIdentity(42)).toBeNull();
  });

  it('oid 兼容 aid / _str 变体（祖先读不到 oid 时的兜底来源）', () => {
    expect(readReplyIdentity({ rpid: 1, aid: 88 })?.oid).toBe('88');
    expect(readReplyIdentity({ rpid: 1, oid_str: '99' })?.oid).toBe('99');
    expect(readReplyIdentity({ rpid: 1 })?.oid).toBeNull();
  });

  it('真机反例：dialog 是顶层对话祖先，绝不覆盖 parent', () => {
    const identity = readReplyIdentity({
      rpid: 262721039776,
      root: 210854967136,
      parent: 210983244208,
      dialog: 210881321728,
      content: { message: '回复 @氧化铁的灵动漫境屋 : 是这样的' },
    });
    expect(identity?.parentId).toBe('210983244208');
    expect(identity?.parentId).not.toBe('210881321728');
  });
});

describe('isThreadReplyId', () => {
  it('排除 0 与非数字', () => {
    expect(isThreadReplyId('123')).toBe(true);
    expect(isThreadReplyId('0')).toBe(false);
    expect(isThreadReplyId('abc')).toBe(false);
  });
});

describe('buildSubReplyThreadRows —— DFS 行序 / depth / descendantCount（无封顶）', () => {
  it('全部 parent===root 时是一层平铺（B站 默认 DOM 形态）', () => {
    const links: SubReplyThreadLink[] = [
      { replyId: 'a', parentId: 'root' },
      { replyId: 'b', parentId: 'root' },
      { replyId: 'c', parentId: 'root' },
    ];
    const rows = buildSubReplyThreadRows('root', links);
    expect(rows.map((r) => r.replyId)).toEqual(['a', 'b', 'c']);
    expect(rows.every((r) => r.depth === 1)).toBe(true);
    expect(rows.every((r) => r.descendantCount === 0)).toBe(true);
    expect(rows[0]?.hasNextSibling).toBe(true);
    expect(rows[2]?.hasNextSibling).toBe(false);
  });

  it('parent≠root 多层：DFS 把子回复紧跟父，descendantCount 记子树大小', () => {
    const links: SubReplyThreadLink[] = [
      { replyId: 'A', parentId: 'root' },
      { replyId: 'B', parentId: 'root' },
      { replyId: 'A1', parentId: 'A' },
      { replyId: 'A2', parentId: 'A' },
      { replyId: 'A1a', parentId: 'A1' },
    ];
    const rows = buildSubReplyThreadRows('root', links);
    expect(rows.map((r) => r.replyId)).toEqual(['A', 'A1', 'A1a', 'A2', 'B']);
    expect(rows.map((r) => r.depth)).toEqual([1, 2, 3, 2, 1]);

    const byId = new Map(rows.map((r) => [r.replyId, r]));
    expect(byId.get('A')?.descendantCount).toBe(3);
    expect(byId.get('A1')?.descendantCount).toBe(1);
    expect(byId.get('A2')?.descendantCount).toBe(0);
    expect(byId.get('B')?.descendantCount).toBe(0);
  });

  it('反例守卫：链 R→1→…→7 保留 1..7 层，不压成 depth2 一列', () => {
    const links: SubReplyThreadLink[] = [
      { replyId: '1', parentId: 'R' },
      { replyId: '2', parentId: '1' },
      { replyId: '3', parentId: '2' },
      { replyId: '4', parentId: '3' },
      { replyId: '5', parentId: '4' },
      { replyId: '6', parentId: '5' },
      { replyId: '7', parentId: '6' },
    ];
    const rows = buildSubReplyThreadRows('R', links);
    expect(rows.map((r) => r.depth)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(rows[6]?.replyId).toBe('7');
  });

  it('自环父（parent === 自身）归顶层，不把节点当自己的子节点', () => {
    const links: SubReplyThreadLink[] = [
      { replyId: 'X', parentId: 'X' },
      { replyId: 'Y', parentId: 'root' },
    ];
    const rows = buildSubReplyThreadRows('root', links);
    expect(rows.map((r) => r.replyId)).toEqual(['X', 'Y']);
    expect(rows.every((r) => r.depth === 1)).toBe(true);
    expect(rows.every((r) => r.descendantCount === 0)).toBe(true);
  });

  it('parentUnavailable 降级：悬空父（父不在本批）只缩进、不参与连接计划', () => {
    const links: SubReplyThreadLink[] = [
      { replyId: 'X', parentId: '999' },
      { replyId: 'Y', parentId: 'root' },
    ];
    const rows = buildSubReplyThreadRows('root', links);
    const x = rows.find((r) => r.replyId === 'X');
    expect(x?.depth).toBe(1);
    expect(x?.parentUnavailable).toBe(true);
    const plan = buildConnectorPlan('root', links, allIds(links));
    expect(plan.elbows.some((e) => e.childId === 'X')).toBe(false);
    expect(plan.spines.some((s) => s.childIds.includes('X'))).toBe(false);
    expect(rows.find((r) => r.replyId === 'Y')?.parentUnavailable).toBe(false);
  });
});

describe('buildReplyTree —— 真机父字段重建（时间序 → DFS 树序）', () => {
  /** 真机 10 条：DOM 时间序与时间序不同；DFS 应以父子邻接为准 */
  const REAL_LINKS: SubReplyThreadLink[] = [
    { replyId: '798000', parentId: 'R' },
    { replyId: '321728', parentId: 'R' },
    { replyId: '142784', parentId: '798000' },
    { replyId: '244208', parentId: '321728' },
    { replyId: '039776', parentId: '244208' },
    { replyId: '091185', parentId: 'R' },
    { replyId: '803600', parentId: 'R' },
    { replyId: '528129', parentId: 'R' },
    { replyId: '054529', parentId: '798000' },
    { replyId: '485057', parentId: '142784' },
  ];

  it('DFS 序 ≠ DOM 时间序；父子在渲染序里连续', () => {
    const tree = buildReplyTree('R', REAL_LINKS);
    expect(tree.dfsOrder).toEqual([
      '798000',
      '142784',
      '485057',
      '054529',
      '321728',
      '244208',
      '039776',
      '091185',
      '803600',
      '528129',
    ]);
    expect(tree.dfsOrder).not.toEqual(REAL_LINKS.map((link) => link.replyId));
    expect(tree.renderedDfsOrder).toEqual(tree.dfsOrder);
    for (const id of ['798000', '142784', '321728', '244208']) {
      expect(renderedSubtreeContinuous(tree, id), `subtree ${id}`).toBe(true);
    }
  });

  it('depth / sourceIndex / dfsIndex / childIds 与 parent 字段严格对账', () => {
    const tree = buildReplyTree('R', REAL_LINKS);
    const at = (id: string) => tree.nodesById.get(id);
    expect(at('798000')?.depth).toBe(1);
    expect(at('142784')?.depth).toBe(2);
    expect(at('485057')?.depth).toBe(3);
    expect(at('054529')?.depth).toBe(2);
    expect(at('039776')?.depth).toBe(3);
    expect(at('798000')?.childIds).toEqual(['142784', '054529']);
    expect(at('142784')?.childIds).toEqual(['485057']);
    expect(at('321728')?.childIds).toEqual(['244208']);
    expect(at('244208')?.childIds).toEqual(['039776']);
    // sourceIndex 仍是 DOM 时间序下标（用于 elById 定位）
    expect(at('798000')?.sourceIndex).toBe(0);
    expect(at('054529')?.sourceIndex).toBe(8);
    // dfsIndex 是注入 order 的序号
    expect(at('798000')?.dfsIndex).toBe(0);
    expect(at('485057')?.dfsIndex).toBe(2);
    expect(at('528129')?.dfsIndex).toBe(9);
    tree.dfsOrder.forEach((id, index) => {
      expect(at(id)?.dfsIndex).toBe(index);
    });
  });

  it('renderedIds 决定 hasRenderedOwner / renderedDfsOrder；未渲染的中间父仍保留拓扑', () => {
    const tree = buildReplyTree('R', REAL_LINKS, new Set(['798000', '485057', '091185']));
    expect(tree.nodesById.get('798000')?.hasRenderedOwner).toBe(true);
    expect(tree.nodesById.get('142784')?.hasRenderedOwner).toBe(false);
    expect(tree.nodesById.get('142784')?.childIds).toEqual(['485057']);
    expect(tree.renderedDfsOrder).toEqual(['798000', '485057', '091185']);
    expect(tree.dfsOrder).toHaveLength(REAL_LINKS.length);
  });

  it('反例守卫：dialog / @提及 不当父（真机 262721039776 的 parent=210983244208）', () => {
    const links: SubReplyThreadLink[] = [
      { replyId: 'A', parentId: 'R' },
      { replyId: 'B', parentId: 'A' },
      { replyId: 'C', parentId: 'B' }, // 正文写「回复 @A」，但真父是 B
    ];
    const tree = buildReplyTree('R', links);
    expect(tree.nodesById.get('C')?.parentId).toBe('B');
    expect(tree.nodesById.get('B')?.childIds).toEqual(['C']);
    expect(tree.nodesById.get('A')?.childIds).toEqual(['B']);
    expect(tree.nodesById.get('C')?.depth).toBe(3);
  });

  it('结构① A└B：单子父子关系完整但只有一条边', () => {
    const links: SubReplyThreadLink[] = [
      { replyId: 'A', parentId: 'R' },
      { replyId: 'B', parentId: 'A' },
    ];
    const tree = buildReplyTree('R', links);
    expect(tree.dfsOrder).toEqual(['A', 'B']);
    expect(tree.nodesById.get('A')?.childIds).toEqual(['B']);
    expect(tree.nodesById.get('B')?.parentId).toBe('A');
    expect(renderedSubtreeContinuous(tree, 'A')).toBe(true);
  });

  it('结构② A├B├C└D：同列兄弟同 depth、同一父', () => {
    const links: SubReplyThreadLink[] = [
      { replyId: 'A', parentId: 'R' },
      { replyId: 'B', parentId: 'A' },
      { replyId: 'C', parentId: 'A' },
      { replyId: 'D', parentId: 'A' },
    ];
    const tree = buildReplyTree('R', links);
    expect(tree.nodesById.get('A')?.childIds).toEqual(['B', 'C', 'D']);
    expect(['B', 'C', 'D'].map((id) => tree.nodesById.get(id)?.depth)).toEqual([2, 2, 2]);
    expect(tree.dfsOrder).toEqual(['A', 'B', 'C', 'D']);
  });

  it('结构③ A├B│├D│└E└C：D/E 归 B 不归 C，深一级', () => {
    const links: SubReplyThreadLink[] = [
      { replyId: 'A', parentId: 'R' },
      { replyId: 'C', parentId: 'A' },
      { replyId: 'B', parentId: 'A' },
      { replyId: 'E', parentId: 'B' },
      { replyId: 'D', parentId: 'B' },
    ];
    const tree = buildReplyTree('R', links);
    expect(tree.dfsOrder).toEqual(['A', 'C', 'B', 'E', 'D']);
    expect(tree.nodesById.get('B')?.childIds).toEqual(['E', 'D']);
    expect(tree.nodesById.get('C')?.childIds).toEqual([]);
    expect(tree.nodesById.get('D')?.depth).toBe(3);
    expect(tree.nodesById.get('C')?.depth).toBe(2);
    expect(renderedSubtreeContinuous(tree, 'B')).toBe(true);
  });

  it('结构④ A├B│└D└C└E：多分支各自连续、互不串线', () => {
    const links: SubReplyThreadLink[] = [
      { replyId: 'A', parentId: 'R' },
      { replyId: 'D', parentId: 'B' },
      { replyId: 'C', parentId: 'R' },
      { replyId: 'E', parentId: 'C' },
      { replyId: 'B', parentId: 'A' },
    ];
    const tree = buildReplyTree('R', links);
    expect(tree.dfsOrder).toEqual(['A', 'B', 'D', 'C', 'E']);
    expect(tree.nodesById.get('A')?.childIds).toEqual(['B']);
    expect(tree.nodesById.get('B')?.childIds).toEqual(['D']);
    expect(tree.nodesById.get('C')?.childIds).toEqual(['E']);
    expect(renderedSubtreeContinuous(tree, 'A')).toBe(true);
    expect(renderedSubtreeContinuous(tree, 'C')).toBe(true);
  });
});

describe('buildConnectorPlan —— R3 子树区间 spine / 全量 elbow', () => {
  const links: SubReplyThreadLink[] = [
    { replyId: 'A', parentId: 'R' },
    { replyId: 'B', parentId: 'R' },
    { replyId: 'A1', parentId: 'A' },
    { replyId: 'A2', parentId: 'A' },
    { replyId: 'A1a', parentId: 'A1' },
  ];

  it('签名收 renderedIds；plan 带真实树，所有行恒可见', () => {
    expect(buildConnectorPlan.length).toBe(3);
    const plan = buildConnectorPlan('R', links, allIds(links));
    expect(plan.visibleRows.map((r) => r.replyId)).toEqual(['A', 'A1', 'A1a', 'A2', 'B']);
    expect(plan.tree.dfsOrder).toEqual(plan.visibleRows.map((r) => r.replyId));
    expect(plan.tree.nodesById.size).toBe(5);
  });

  it('反例守卫①：虚拟 root 永不建 spine', () => {
    const plan = buildConnectorPlan('R', links, allIds(links));
    expect(plan.spines.some((s) => s.ownerId === 'R')).toBe(false);
    expect(plan.spines.every((s) => s.ownerDepth > 0)).toBe(true);
  });

  it('反例守卫②：只有分叉父建 spine，且带子树右端栅栏', () => {
    const plan = buildConnectorPlan('R', links, allIds(links));
    expect(plan.spines).toEqual([
      {
        ownerId: 'A',
        ownerDepth: 1,
        childIds: ['A1', 'A2'],
        lastChildId: 'A2',
        subtreeLastRowId: 'A2',
        hasRenderedOwner: true,
      },
    ]);
    expect(plan.spines.some((s) => s.ownerId === 'A1')).toBe(false);
  });

  it('子树栅栏取 DFS 最末后代，而不是最后直接子', () => {
    const nested: SubReplyThreadLink[] = [
      { replyId: 'P', parentId: 'R' },
      { replyId: 'C1', parentId: 'P' },
      { replyId: 'G', parentId: 'C1' },
      { replyId: 'C2', parentId: 'P' },
    ];
    const plan = buildConnectorPlan('R', nested, allIds(nested));
    expect(plan.spines).toHaveLength(1);
    expect(plan.spines[0]?.lastChildId).toBe('C2');
    expect(plan.spines[0]?.subtreeLastRowId).toBe('C2');
  });

  it('elbows 保留全部真实边（含单子 / root），isLastChild 与 spine 终点同源', () => {
    const plan = buildConnectorPlan('R', links, allIds(links));
    expect(plan.elbows).toEqual([
      { parentId: 'R', childId: 'A', childDepth: 1, isLastChild: false },
      { parentId: 'A', childId: 'A1', childDepth: 2, isLastChild: false },
      { parentId: 'A1', childId: 'A1a', childDepth: 3, isLastChild: true },
      { parentId: 'A', childId: 'A2', childDepth: 2, isLastChild: true },
      { parentId: 'R', childId: 'B', childDepth: 1, isLastChild: true },
    ]);
    for (const spine of plan.spines) {
      expect(
        plan.elbows.filter(
          (e) => e.parentId === spine.ownerId && e.isLastChild && e.childId === spine.lastChildId,
        ),
      ).toHaveLength(1);
    }
  });

  it('parent==="0" 归一到 root；拿不到 rootId 时不建虚拟根', () => {
    const zeroLinks: SubReplyThreadLink[] = [
      { replyId: '1', parentId: '0' },
      { replyId: '2', parentId: '1' },
    ];
    const plan = buildConnectorPlan('R', zeroLinks, allIds(zeroLinks));
    expect(plan.spines).toEqual([]);
    expect(plan.elbows.map((e) => e.childId)).toEqual(['1', '2']);
    expect(plan.tree.nodesById.get('1')?.parentId).toBe('R');

    const noRoot = buildConnectorPlan('', zeroLinks, allIds(zeroLinks));
    expect(noRoot.spines).toEqual([]);
    expect(noRoot.elbows.map((e) => e.childId)).toEqual(['2']);
  });

  it('同父 3 子共享一条 spine；renderedIds 缩小后终点 / 栅栏跟着缩', () => {
    const many: SubReplyThreadLink[] = [
      { replyId: 'p', parentId: 'R' },
      { replyId: 'c1', parentId: 'p' },
      { replyId: 'c2', parentId: 'p' },
      { replyId: 'c3', parentId: 'p' },
    ];
    const plan = buildConnectorPlan('R', many, allIds(many));
    expect(plan.spines).toHaveLength(1);
    expect(plan.spines[0]?.childIds).toEqual(['c1', 'c2', 'c3']);
    expect(plan.spines[0]?.lastChildId).toBe('c3');
    expect(plan.spines[0]?.subtreeLastRowId).toBe('c3');

    const partial = buildConnectorPlan('R', many, new Set(['p', 'c1', 'c3']));
    expect(partial.spines[0]?.childIds).toEqual(['c1', 'c3']);
    expect(partial.spines[0]?.lastChildId).toBe('c3');
    expect(partial.tree.renderedDfsOrder).toEqual(['p', 'c1', 'c3']);
  });
});

describe('deriveLayoutAnchors —— 真实父链 / 跨页引用 正交', () => {
  it('跨页父不在本页 → 布局层级与同层普通回复一致，真实 depth 不变', () => {
    const links: SubReplyThreadLink[] = [
      { replyId: 'root-level', parentId: 'R' },
      { replyId: 'mid-parent', parentId: 'R' }, // 也未渲染
      { replyId: 'page1-parent', parentId: 'mid-parent' },
      { replyId: 'cross-child', parentId: 'page1-parent' },
      { replyId: 'grand-child', parentId: 'cross-child' },
    ];
    const renderedIds = new Set(['root-level', 'cross-child', 'grand-child']);
    const anchors = deriveLayoutAnchors('R', links, renderedIds);

    expect(anchors.get('root-level')).toEqual({ layoutDepth: 1, layoutParentId: 'R' });
    expect(anchors.get('cross-child')).toEqual({ layoutDepth: 1, layoutParentId: 'R' });
    expect(anchors.get('grand-child')).toEqual({
      layoutDepth: 2,
      layoutParentId: 'cross-child',
    });

    const rows = buildSubReplyThreadRows('R', links, renderedIds);
    const byId = new Map(rows.map((row) => [row.replyId, row] as const));
    // 真实拓扑深度保留 cross-child=3；布局深度只数当前页可见父链。
    expect(byId.get('cross-child')?.depth).toBe(3);
    expect(byId.get('cross-child')?.layoutDepth).toBe(1);
    expect(byId.get('grand-child')?.depth).toBe(4);
    expect(byId.get('grand-child')?.layoutDepth).toBe(2);
  });

  it('同一评论多个引用不叠加缩进：重复链接只取第一条', () => {
    const links: SubReplyThreadLink[] = [
      { replyId: 'A', parentId: 'R' },
      { replyId: 'B', parentId: 'A' },
      { replyId: 'B', parentId: 'X' }, // 脏数据：同一回复第二个引用
      { replyId: 'C', parentId: 'B' },
      { replyId: 'X', parentId: 'R' },
    ];
    const anchors = deriveLayoutAnchors('R', links, new Set(['A', 'B', 'C', 'X']));
    expect(anchors.get('B')).toEqual({ layoutDepth: 2, layoutParentId: 'A' });
    expect(anchors.get('C')).toEqual({ layoutDepth: 3, layoutParentId: 'B' });
  });

  it('分页切换把父补进 DOM 后，布局父链与缩进重新计算', () => {
    const links: SubReplyThreadLink[] = [
      { replyId: 'P', parentId: 'R' },
      { replyId: 'C', parentId: 'P' },
    ];
    const before = deriveLayoutAnchors('R', links, new Set(['C']));
    expect(before.get('C')).toEqual({ layoutDepth: 1, layoutParentId: 'R' });
    const after = deriveLayoutAnchors('R', links, new Set(['P', 'C']));
    expect(after.get('C')).toEqual({ layoutDepth: 2, layoutParentId: 'P' });
  });
});

describe('buildConnectorPlan —— 可见树连接线覆盖', () => {
  it('多层每级都有边；父 spine 覆盖到最后直接子（含末子后代栅栏）', () => {
    const links: SubReplyThreadLink[] = [
      { replyId: 'A', parentId: 'R' },
      { replyId: 'c1', parentId: 'A' },
      { replyId: 'c2', parentId: 'A' },
      { replyId: 'g', parentId: 'c2' },
    ];
    const plan = buildConnectorPlan('R', links, new Set(['A', 'c1', 'c2', 'g']));
    expect(plan.spines).toHaveLength(1);
    expect(plan.spines[0]?.childIds).toEqual(['c1', 'c2']);
    expect(plan.spines[0]?.lastChildId).toBe('c2');
    // 栅栏可以落到末子的后代，但 spine 终点仍由最后直接子决定。
    expect(plan.spines[0]?.subtreeLastRowId).toBe('g');
    expect(plan.elbows.map((e) => `${e.parentId}→${e.childId}`)).toEqual([
      'R→A',
      'A→c1',
      'A→c2',
      'c2→g',
    ]);
    const c2 = plan.tree.nodesById.get('c2');
    expect(c2?.layoutDepth).toBe(2);
    expect(plan.tree.nodesById.get('g')?.layoutDepth).toBe(3);
  });

  it('跨页父没有 DOM 锚点时不产生跨页 spine；其本页子树照常连线', () => {
    const links: SubReplyThreadLink[] = [
      { replyId: 'P', parentId: 'R' },
      { replyId: 'A', parentId: 'P' },
      { replyId: 'c1', parentId: 'A' },
      { replyId: 'c2', parentId: 'A' },
    ];
    const plan = buildConnectorPlan('R', links, new Set(['A', 'c1', 'c2']));
    expect(plan.spines.some((s) => s.ownerId === 'P')).toBe(false);
    expect(plan.spines.some((s) => s.ownerId === 'R')).toBe(false);
    expect(plan.spines[0]?.ownerId).toBe('A');
    expect(plan.spines[0]?.childIds).toEqual(['c1', 'c2']);
    // root→A 的边仍保留在计划里（overlay 不画），跨页子树内部两条边照常保留。
    expect(plan.elbows.map((e) => e.childId)).toEqual(['A', 'c1', 'c2']);
  });
});

describe('反例守卫 —— 脏 links 不叠加重复连接', () => {
  it('同一评论多个引用：childIds / elbows 各只出现一次，布局父仍取第一条', () => {
    const dirty: SubReplyThreadLink[] = [
      { replyId: 'A', parentId: 'R' },
      { replyId: 'B', parentId: 'A' },
      { replyId: 'B', parentId: 'X' }, // 同一回复第二个引用
      { replyId: 'X', parentId: 'R' },
      { replyId: 'C', parentId: 'B' },
    ];
    const plan = buildConnectorPlan('R', dirty, allIds(dirty));
    expect(plan.tree.nodesById.get('A')?.childIds).toEqual(['B']);
    expect(plan.elbows.filter((edge) => edge.childId === 'B')).toHaveLength(1);
    expect(plan.tree.nodesById.get('B')?.layoutParentId).toBe('A');
    expect(plan.tree.nodesById.get('C')?.layoutDepth).toBe(3);
  });
});

describe('mergeReplyLinks —— GET 首屏链 + 当前页 DOM 身份补齐', () => {
  it('GET 优先，DOM 只补缺失的 replyId，重复引用不叠加', () => {
    const fromGet: SubReplyThreadLink[] = [
      { replyId: '1', parentId: '100' },
      { replyId: '2', parentId: '1' },
    ];
    const fromDom: SubReplyThreadLink[] = [
      { replyId: '2', parentId: '999' }, // 重复：GET 的 parentId 必须保留
      { replyId: '21', parentId: '1' }, // 第 3 页，GET 未覆盖
      { replyId: '0', parentId: '1' }, // 脏 id：跳过
    ];
    expect(mergeReplyLinks(fromGet, fromDom)).toEqual([
      { replyId: '1', parentId: '100' },
      { replyId: '2', parentId: '1' },
      { replyId: '21', parentId: '1' },
    ]);
  });
});

describe('hasThreadReplyPrefix —— 「回复@X：」去重（R3 不启用，仅算法存档）', () => {
  it('识别 回复/回覆 + @名字 + 全角/半角冒号', () => {
    expect(hasThreadReplyPrefix('回复@小明：你好', '小明')).toBe(true);
    expect(hasThreadReplyPrefix('  回覆 @小明: 你好', '小明')).toBe(true);
  });

  it('名字不符 / 无冒号 / 非回复开头 → false', () => {
    expect(hasThreadReplyPrefix('回复@小红：你好', '小明')).toBe(false);
    expect(hasThreadReplyPrefix('回复@小明 你好', '小明')).toBe(false);
    expect(hasThreadReplyPrefix('你好@小明：', '小明')).toBe(false);
  });
});
