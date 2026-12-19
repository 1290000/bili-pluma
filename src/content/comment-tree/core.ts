/**
 * 树状楼中楼 —— **纯逻辑**（零 DOM / 零 `chrome.*` / 零网络）。
 *
 * ## 它做什么（一句话）
 *
 * 把「一组兄弟回复的 `(rpid, parent)` 链接表」在内存里**重建真实树**（R3），
 * 按 DFS 摊平成行（**不封顶层级**），再由真实父子边生成 `ConnectorPlan`：
 * 每行一条可见性、每个**分叉父且子树连续**一条 spine、每条真实 `(parent→child)`
 * 边保留一条 elbow —— 交给 `overlay.ts` 按实测几何画进 SVG。
 *
 * ⚠️ `depth` 是 GET 完整链的**引用深度**（拓扑语义，不随分页变化）；
 * 跨页父没有本页 DOM 锚点，绝不参与缩进 / 连线。每行另带 `layoutDepth` /
 * `layoutParentId`，由 `deriveLayoutAnchors()` 只读派生，表示**当前页可见父链**，
 * 供 `inject-dom.ts` / `overlay.ts` 使用；两者永不互相写回。
 *
 * ## R3 树序修订（A+ 方案）
 *
 * 真机根因：B站 DOM 是**时间序**，父子节点不相邻（父 DOM[0]、子 DOM[2]/DOM[8]），
 * R2 只按 depth 加 `left` 而没有改变视觉顺序，任何父→子线必然跨过无关行 = Timeline。
 * 因此本层新增 `buildReplyTree()`：只认 `parent` 字段（`dialog` 是顶层对话祖先，
 * 「回复 @X」是正文文本，两者都**不是**父，真机都有反例），产出 DFS 序；
 * `inject-dom.ts` 再把 DFS 序写成 `style.order`，视觉子树连续后线只在子树内走。
 *
 * ## 与 R2 的关系
 *
 * - 折叠集合整条链路仍下线：所有已渲染回复恒可见，展开/收起复用 B站 原生；
 * - 虚拟 root（主评论）**不建 spine**：它没有容器内的头像，画了就是贯穿线；
 * - R3 恢复单子父短肘线 / d3 肘线（由 `overlay.ts` 依据树节点画出）；
 * - `descendantCount` 仍在 DFS 弹栈时回填，R3 额外用它算 `subtreeLastRowId`。
 *
 * ⚠️ 本文件属 `content` 层，但刻意不碰任何浏览器 API —— 只处理 `unknown` / 基本类型。
 */

import { shouldDrawSpine } from './layout';
import type { ReplyDisplayState } from './resolve-parent';

/** 父链的一个节点：`rpid → parent`（都用**字符串** id，避免大整数精度问题） */
export interface SubReplyThreadLink {
  replyId: string;
  parentId: string;
}

/**
 * DFS 摊平后的一行。字段与 BiliPai `SubReplyThreadRow` 对齐（已去掉位掩码）。
 */
export interface SubReplyThreadRow {
  /** 本行回复 id */
  replyId: string;
  /** 在原始 `links` 里的下标（渲染层据此找到对应 DOM 节点） */
  sourceIndex: number;
  /** 缩进层级：主评论占 0，第一层子回复为 1；**不封顶** */
  depth: number;
  /** 本行之后是否还有同层兄弟（层级诊断语义保留） */
  hasNextSibling: boolean;
  /** 父回复不可见（在别的页 / 被过滤）—— 只缩进，不画悬空 elbow */
  parentUnavailable: boolean;
  /** 父行在 `rows` 里的下标（渲染层可据此定位父头像） */
  parentSourceIndex: number | null;
  /**
   * 当前页可见父链推导出的**布局层级**（主评论层为 1）。
   *
   * 与 `depth` 正交：`depth` 仍是 GET 完整链的拓扑深度（不封顶、不随分页变化），
   * `layoutDepth` 只数**本页已渲染**的祖先；跨页父不计入，故不会多缩进 24px。
   * 渲染层只允许用它算 CSS 缩进 / 肘线判据，绝不写回 `parentId` / `depth`。
   */
  layoutDepth: number;
  /** 当前页可见的直接父（最近已渲染祖先）；跨页父一律退到 rootId */
  layoutParentId: string;
  /** 以本行为根的子树大小（**不含自身**；见 `buildSubReplyThreadRows` 注释） */
  descendantCount: number;
  /**
   * 展示状态（ADR 0051，**与拓扑正交**；默认 `normal`）。
   *
   * 由 `resolve-parent.ts` 只读派生后赋值；本文件的树 / DFS / order / 栅栏算法
   * 一律不读它，任何情况下都不据此改写 `parentId`。
   */
  displayState?: ReplyDisplayState;
}

/**
 * 从 `parent` 链接表重建的完整树节点（**内存对象，不落 DOM**）。
 */
export interface ReplyTreeNode {
  /** rpid（字符串） */
  replyId: string;
  /** 直接父（`parent==='0'` 时归一为 rootId） */
  parentId: string;
  rootId: string;
  /** 真实层级：root 下第一层 = 1；不封顶 */
  depth: number;
  /** 当前页可见父链层级（跨页父跳过）；只供缩进 / 连线使用 */
  layoutDepth: number;
  /** 当前页可见的直接父；跨页父跳过，退到最近的已渲染祖先或 rootId */
  layoutParentId: string;
  /** 原始 links / DOM 下标（时间序，用于 elById 定位） */
  sourceIndex: number;
  /** DFS 摊平序号 —— 注入为 `style.order` */
  dfsIndex: number;
  /** 直接子 id（按 DFS 序） */
  childIds: string[];
  /** 该节点是否在 DOM 里有对应元素 */
  hasRenderedOwner: boolean;
  /** 父在别页 / 被过滤 / 自环 → 归顶层，不画悬空线 */
  parentUnavailable: boolean;
  /** 展示状态（ADR 0051，与 parentId 正交；拓扑算法不读它） */
  displayState?: ReplyDisplayState;
}

/** 重建后的树（一个 root = 一棵树） */
export interface ReplyTree {
  rootId: string;
  nodesById: Map<string, ReplyTreeNode>;
  /** DFS 全部 replyId（含未渲染的，depth 用） */
  dfsOrder: string[];
  /** 仅已渲染节点的 DFS 序（用于 order 注入 / 几何测量） */
  renderedDfsOrder: string[];
}

/**
 * 一条竖线：属于一个**真实分叉父**，只覆盖其自身子树区间。
 *
 * `subtreeLastRowId` 是 R3 新增的「右端栅栏」：overlay 用它 clamp spine / elbow
 * 的终点，保证线不会越过该父子树、碰到无关节点。
 */
export interface TreeSpine {
  /** 父节点 id；`ownerDepth===0` 表示虚拟根（主评论），不会有它的 spine */
  ownerId: string;
  /** 父节点深度；主评论为 0 */
  ownerDepth: number;
  /** 已渲染的直接子节点 id（DFS 顺序） */
  childIds: string[];
  /** 最后一个已渲染直接子节点 —— spine 的终点锚 */
  lastChildId: string;
  /** 该父子树里 DFS 序最末的已渲染行 —— spine 不得越过它 */
  subtreeLastRowId: string;
  /** 父节点是否真实渲染；false 时 overlay 跳过该 spine */
  hasRenderedOwner: boolean;
}

/** 一条转角：对应真实 `(parentId → childId)` 边（是否实际画出由 overlay 判据决定） */
export interface TreeElbow {
  parentId: string;
  childId: string;
  childDepth: number;
  /** 是否为该父的最后一个可见直接子（QA 用它对账 spine 终点） */
  isLastChild: boolean;
}

/** 连接计划：全部行 + 真实树 + 精简 spines + elbows（纯数据，不落 DOM） */
export interface ConnectorPlan {
  visibleRows: SubReplyThreadRow[];
  tree: ReplyTree;
  spines: TreeSpine[];
  elbows: TreeElbow[];
}

/** 迭代式 DFS 的一层栈帧（内部实现细节，不导出） */
interface SubReplyThreadLevel {
  parentIndex: number;
  /** 该层的子节点在 links 里的下标 */
  indices: number[];
  /** 下一个要取的元素的游标（`cursor < indices.length` 等价 Kotlin 的 `hasNext()`） */
  cursor: number;
  depth: number;
}

/**
 * 把 B站 `__data` 里形如 `rpid` / `parent` / `root` 的字段收敛成规范化字符串 id。
 *
 * `__data` 是页面私有字段，id 时而 number、时而 string（B站 自己也并存 `rpid_str`）。
 * 大整数用 number 会在 `Map` 键上丢精度 → 父子对不上 → 树散架。
 * 统一成十进制字符串后，两种来源指向同一个键。
 *
 * @param raw 原始值
 * @returns 纯十进制字符串 id；非法形态（负数 / 非数字 / 对象）返回 `null`
 */
export function normalizeReplyId(raw: unknown): string | null {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 0) return null;
    return String(Math.trunc(raw));
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    return /^\d+$/.test(trimmed) ? trimmed : null;
  }
  return null;
}

/**
 * 一条回复的身份（从组件 `__data` 读出）。
 *
 * `parentId` / `rootId` 缺字段时分别退化成 `rootId` / `replyId` ——
 * 这对应 B站 根楼回复的常见形态（`parent` 缺省即挂在 root 下）。
 * `oid` 取不到时为 `null`：此时**不发起只读 GET**，只按 DOM 浅层渲染。
 *
 * ⚠️ `dialog` 字段刻意**不读**：真机证明它是「顶层对话祖先」，不是直接父。
 */
export interface ReplyIdentity {
  replyId: string;
  parentId: string;
  rootId: string;
  oid: string | null;
}

/**
 * 从未知的 `__data` 里读出回复身份。
 *
 * 兼容 `rpid` / `rpid_str`、`parent` / `parent_str`、`root` / `root_str` 两套字段
 * （架构师真机实测：`__data` 同时暴露这两组）。
 *
 * @param data 组件实例上的 `__data`
 * @returns 身份；拿不到合法 `rpid` 时返回 `null`（调用方静默跳过）
 */
export function readReplyIdentity(data: unknown): ReplyIdentity | null {
  if (data === null || typeof data !== 'object') return null;
  const bag = data as Record<string, unknown>;
  const replyId = normalizeReplyId(bag.rpid ?? bag.rpid_str);
  if (replyId === null) return null;
  const rootId = normalizeReplyId(bag.root ?? bag.root_str) ?? replyId;
  const parentId = normalizeReplyId(bag.parent ?? bag.parent_str) ?? rootId;
  // B站 reply item 通常带 `oid`（被回复对象 id，视频页=aid）；兼容 `aid` 与 _str 变体。
  // 拿不到不是错误 —— 观察器会退到祖先组件读，再拿不到就只用 DOM 浅层。
  const oid = normalizeReplyId(bag.oid ?? bag.oid_str ?? bag.aid ?? bag.aid_str);
  return { replyId, parentId, rootId, oid };
}

/**
 * id 是否是可用于建树的「真回复 id」（非空、非 `'0'`）。
 *
 * BiliPai 用 `replyId <= 0L` 判无效；字符串 id 下的等价判据就是这一条。
 */
export function isThreadReplyId(replyId: string): boolean {
  return /^\d+$/.test(replyId) && replyId !== '0';
}

/**
 * 合并两份父子链：primary 优先，secondary 只补齐缺失的 `replyId`。
 *
 * 只读 GET 只覆盖首屏（`ps=50` 常被服务端 clamp 到 20），但当前页 DOM 可能已经
 * 渲染到第 3 页以后。若直接用 GET 结果替换，后面的回复就不会进入 `visibleRows`，
 * 于是没有缩进 / order / 连线。此函数让 GET 负责权威拓扑，当前页 DOM 身份负责
 * 补齐它没覆盖到的回复；重复 id 只保留第一条，不叠加缩进。
 *
 * @param primary  GET 返回的完整链（优先）
 * @param secondary 当前页 DOM `__data` 推出来的链（补齐）
 * @returns 按 primary → secondary 顺序去重的链
 */
export function mergeReplyLinks(
  primary: ReadonlyArray<SubReplyThreadLink>,
  secondary: ReadonlyArray<SubReplyThreadLink>,
): SubReplyThreadLink[] {
  const seen = new Set<string>();
  const merged: SubReplyThreadLink[] = [];
  for (const link of [...primary, ...secondary]) {
    if (link.replyId === '' || link.replyId === '0' || seen.has(link.replyId)) continue;
    seen.add(link.replyId);
    merged.push({ replyId: link.replyId, parentId: link.parentId });
  }
  return merged;
}

/** 一条回复的「当前页可见布局锚点」——与真实 `parentId` / `depth` 分离 */
export interface LayoutAnchor {
  /** 当前页可见父链层级（主评论层为 1） */
  layoutDepth: number;
  /** 最近的已渲染祖先；没有时退到 rootId */
  layoutParentId: string;
}

/**
 * 推导每条回复在**当前页**的布局锚点。
 *
 * 真实父子链来自只读 GET，可能包含本页没有 DOM 的中间父（跨分页）。
 * `depth` 必须保留这条完整链（拓扑/诊断语义不变），但 CSS 缩进与连接线
 * 只能按用户眼前看得见的父链计算，否则跨页父会凭空多缩进 24px/级。
 *
 * 算法：沿 `parentId` 单链向上走，遇到**未渲染**节点就跳过（不累加深度），
 * 遇到已渲染祖先就记一次可见层级；root / `'0'` / 自环 / 脏 id 一律终止。
 * 同一 `replyId` 的重复链接只取第一条，避免「同一评论多个引用」叠加缩进。
 *
 * @param rootId      主评论 rpid；空串表示拿不到，按顶层处理
 * @param links       完整父子链（GET 的或 DOM 浅层的），本函数不修改它
 * @param renderedIds 当前页 DOM 里真实存在的 replyId
 * @returns replyId → 布局锚点；链异常时退到 `layoutDepth=1, layoutParentId=rootId`
 */
export function deriveLayoutAnchors(
  rootId: string,
  links: ReadonlyArray<SubReplyThreadLink>,
  renderedIds: ReadonlySet<string>,
): Map<string, LayoutAnchor> {
  /** 去重后的链：脏 replyId 不参与布局，重复引用只认第一条 */
  const byId = new Map<string, SubReplyThreadLink>();
  for (const link of links) {
    // 单测/诊断会用字母 id；生产数据是十进制字符串。这里只排空 id 与 '0'。
    if (link.replyId !== '' && link.replyId !== '0' && !byId.has(link.replyId)) {
      byId.set(link.replyId, link);
    }
  }

  const ancestors = new Map<string, number>();
  const parents = new Map<string, string>();
  const visitingAncestors = new Set<string>();
  const visitingParents = new Set<string>();

  /** 规范化后的直接父；root / '0' / 自环 / 缺链都归一到 rootId */
  const parentOf = (replyId: string): string => {
    const link = byId.get(replyId);
    if (link === undefined) return rootId;
    const parentId = link.parentId === '0' ? rootId : link.parentId;
    if (parentId === '' || parentId === replyId) return rootId;
    return parentId;
  };

  /** 已渲染祖先的个数（不含本节点）；未渲染的中间父不计数 */
  const visibleAncestorCount = (replyId: string): number => {
    const cached = ancestors.get(replyId);
    if (cached !== undefined) return cached;
    if (visitingAncestors.has(replyId)) return 0;
    visitingAncestors.add(replyId);
    const parentId = parentOf(replyId);
    let count = 0;
    if (parentId !== rootId && byId.has(parentId)) {
      const above = visibleAncestorCount(parentId);
      count = renderedIds.has(parentId) ? above + 1 : above;
    }
    visitingAncestors.delete(replyId);
    ancestors.set(replyId, count);
    return count;
  };

  /** 最近的已渲染祖先；跨页父继续向上找，找不到就是 rootId */
  const nearestRenderedParent = (replyId: string): string => {
    const cached = parents.get(replyId);
    if (cached !== undefined) return cached;
    if (visitingParents.has(replyId)) return rootId;
    visitingParents.add(replyId);
    const parentId = parentOf(replyId);
    let result = rootId;
    if (parentId !== rootId && byId.has(parentId)) {
      result = renderedIds.has(parentId) ? parentId : nearestRenderedParent(parentId);
    }
    visitingParents.delete(replyId);
    parents.set(replyId, result);
    return result;
  };

  const anchors = new Map<string, LayoutAnchor>();
  for (const replyId of byId.keys()) {
    anchors.set(replyId, {
      layoutDepth: visibleAncestorCount(replyId) + 1,
      layoutParentId: nearestRenderedParent(replyId),
    });
  }
  return anchors;
}

/**
 * 把 `(rpid, parent)` 链接表按 DFS 顺序摊平成行。
 *
 * ## 关键语义（与 BiliPai 逐字对齐）
 *
 * - 根回复（`parent === rootId` 或 `parent === '0'`）以及**父不在本批数据里**的悬空回复
 *   都归到顶层（`children[null]`），从 `depth = 1` 开始；
 * - `depth === 1 && parent !== rootId && parent !== '0'` → `parentUnavailable = true`
 *   （父在别的页 / 被过滤），渲染层只缩进、**不画悬空 elbow**；
 * - `descendantCount` 在某一层 DFS 结束、弹栈时回填：
 *   `rows.lastIndex - parentIndex`，即父行**之后**连续属于它子树的行数（不含自身）。
 *
 * ⚠️ **层级不封顶**：第 5/6/7 层保留真实 depth；缩进像素由 `layout.ts` 的
 * `indentForDepth()` 决定（24px/级 + 72px 视觉封顶）。
 *
 * `layoutDepth` / `layoutParentId` 由 `deriveLayoutAnchors()` 只读派生：
 * `depth` 仍按完整链不封顶，`layoutDepth` 只数当前页已渲染祖先，两者互不写回。
 *
 * @param rootId      根评论 rpid（主评论）
 * @param links       本批回复的父子链（顺序 = DOM 原顺序）
 * @param renderedIds 当前页已渲染的 replyId；省略时按 links 全集处理
 * @returns DFS 行序（长度 === links.length）
 */
export function buildSubReplyThreadRows(
  rootId: string,
  links: ReadonlyArray<SubReplyThreadLink>,
  renderedIds: ReadonlySet<string> = new Set(links.map((link) => link.replyId)),
): SubReplyThreadRow[] {
  const loadedIds = new Set<string>(links.map((link) => link.replyId));
  const layoutAnchors = deriveLayoutAnchors(rootId, links, renderedIds);
  /** 父 id → 直接子节点在 links 里的下标；`null` 桶 = 顶层（根下 / 悬空父） */
  const children = new Map<string | null, number[]>();
  links.forEach((link, index) => {
    // 与 BiliPai `SubReplyThreadRows.kt` 对齐：自环父（parent === 自身）必须
    // 归到顶层，否则 DFS 会把节点当自己的子节点无限入栈（页面数据偶发脏值）。
    const parentKey =
      link.parentId !== rootId &&
      link.parentId !== '0' &&
      link.parentId !== link.replyId &&
      loadedIds.has(link.parentId)
        ? link.parentId
        : null;
    const bucket = children.get(parentKey);
    if (bucket === undefined) children.set(parentKey, [index]);
    else bucket.push(index);
  });

  const rows: SubReplyThreadRow[] = [];
  const levels: SubReplyThreadLevel[] = [];
  const topLevelIndices = children.get(null) ?? [];
  /** 顶层里最后一个「真·根下回复」的下标：悬空回复之后不该再画 root 竖线 */
  let lastRootChildIndex = -1;
  for (const index of topLevelIndices) {
    const parentId = links[index]?.parentId;
    if (parentId === rootId || parentId === '0') lastRootChildIndex = index;
  }

  // 主评论渲染在列表之上、占 depth 0；这里第一层子回复从 depth 1 开始。
  levels.push({
    parentIndex: -1,
    indices: topLevelIndices,
    cursor: 0,
    depth: 1,
  });

  while (levels.length > 0) {
    const level = levels[levels.length - 1];
    if (level === undefined) break;

    if (level.cursor >= level.indices.length) {
      levels.pop();
      if (level.parentIndex >= 0) {
        const parent = rows[level.parentIndex];
        if (parent !== undefined) {
          // DFS 弹栈时，父的最后一个后代就是当前 rows 的末行。
          rows[level.parentIndex] = {
            ...parent,
            descendantCount: rows.length - 1 - level.parentIndex,
          };
        }
      }
      continue;
    }

    const index = level.indices[level.cursor] as number;
    level.cursor += 1;
    const link = links[index];
    if (link === undefined) continue;
    const replyId = link.replyId;
    const depth = level.depth;
    const parentId = link.parentId;
    const parentUnavailable = depth === 1 && parentId !== rootId && parentId !== '0';
    const hasNextSibling =
      depth === 1 ? index < lastRootChildIndex : level.cursor < level.indices.length;
    const anchor = layoutAnchors.get(replyId);

    rows.push({
      replyId,
      sourceIndex: index,
      depth,
      hasNextSibling,
      parentUnavailable,
      parentSourceIndex: rows[level.parentIndex]?.sourceIndex ?? null,
      layoutDepth: anchor?.layoutDepth ?? depth,
      layoutParentId: anchor?.layoutParentId ?? rootId,
      descendantCount: 0,
    });

    const directReplies = children.get(replyId);
    if (directReplies === undefined || directReplies.length === 0) continue;
    levels.push({
      parentIndex: rows.length - 1,
      indices: directReplies,
      cursor: 0,
      depth: depth + 1,
    });
  }

  return rows;
}

/**
 * 从扁平 `(rpid, parent, root)` 链**重建完整树**（R3 核心）。
 *
 * 只用 `parent` 字段；`dialog` 是顶层对话祖先、「回复 @X」是正文文本，
 * 两者都不能当父（真机反例见 R3-DESIGN §2.2/2.3）。`links` 本身不被修改。
 *
 * self-loop / 悬空父归顶层，不画悬空线；逻辑 depth 不封顶。
 *
 * @param rootId      根评论 rpid（主评论）
 * @param links       本批回复的父子链（顺序 = DOM 原时间序）
 * @param renderedIds 已在 DOM 渲染的 replyId；省略时按 links 全集处理
 */
export function buildReplyTree(
  rootId: string,
  links: ReadonlyArray<SubReplyThreadLink>,
  renderedIds: ReadonlySet<string> = new Set(links.map((link) => link.replyId)),
): ReplyTree {
  const rows = buildSubReplyThreadRows(rootId, links, renderedIds);
  const nodesById = new Map<string, ReplyTreeNode>();
  const dfsOrder: string[] = [];

  rows.forEach((row, dfsIndex) => {
    const link = links[row.sourceIndex];
    if (link === undefined) return;
    const parentId = link.parentId === '0' ? rootId : link.parentId;
    dfsOrder.push(row.replyId);
    nodesById.set(row.replyId, {
      replyId: row.replyId,
      parentId,
      rootId,
      depth: row.depth,
      layoutDepth: row.layoutDepth,
      layoutParentId: row.layoutParentId,
      sourceIndex: row.sourceIndex,
      dfsIndex,
      childIds: [],
      hasRenderedOwner: renderedIds.has(row.replyId),
      parentUnavailable: row.parentUnavailable,
    });
  });

  // 一次线性扫描回填 childIds：rows 已是 DFS 序，故 childIds 天然按 DFS 排列。
  for (const row of rows) {
    if (row.parentUnavailable) continue;
    const link = links[row.sourceIndex];
    if (link === undefined) continue;
    const parentId = link.parentId === '0' ? rootId : link.parentId;
    if (parentId === '' || parentId === row.replyId) continue;
    const parent = nodesById.get(parentId);
    if (parent === undefined) continue;
    // 脏 links 里同一 replyId 可能出现两次：拓扑只认第一条，避免重复边 / 重复线头。
    if (!parent.childIds.includes(row.replyId)) parent.childIds.push(row.replyId);
  }

  return {
    rootId,
    nodesById,
    dfsOrder,
    renderedDfsOrder: dfsOrder.filter((id) => renderedIds.has(id)),
  };
}

/**
 * 由真实父子链构建**连接计划**（拓扑层，完全不涉及像素 / DOM / 浏览器）。
 *
 * ## R3 算法
 *
 * 1. 用 `buildReplyTree()` 从 `parent` 重建真实树，DFS 摊平全部节点；
 * 2. `renderedIds` 决定哪些节点能注入 order / 参与几何测量；
 * 3. 只给「真实分叉父（depth>0 且 ≥2 个已渲染直接子）且子树区间覆盖得住」建 spine，
 *    并记下 `subtreeLastRowId` 作为绘图右端栅栏；root 永不建；
 * 4. 每条真实父子边仍保留一个 elbow（含 root→一级子，画不画由 overlay 决定）；
 * 5. `visibleRows` 保持 R2 语义（全部行恒可见）供兼容 / 诊断。
 *
 * @param rootId      主评论 rpid；空串表示拿不到（此时不建虚拟根）
 * @param links       完整父子链（GET 回来的或 DOM 浅层的）
 * @param renderedIds 当前 DOM 里有对应节点的 replyId（由 observe 从 elById 传入）
 */
export function buildConnectorPlan(
  rootId: string,
  links: ReadonlyArray<SubReplyThreadLink>,
  renderedIds: ReadonlySet<string>,
): ConnectorPlan {
  const tree = buildReplyTree(rootId, links, renderedIds);
  // 与树用同一 renderedIds：visibleRows 的 layoutDepth 必须反映当前页可见父链。
  const visibleRows = buildSubReplyThreadRows(rootId, links, renderedIds);
  const rowByReplyId = new Map(visibleRows.map((row) => [row.replyId, row] as const));
  const rootOwnerId: string | null = rootId === '' ? null : rootId;

  /** ownerId → 已渲染的直接子 id（DFS 序） */
  const childrenByOwner = new Map<string, string[]>();
  /** owner 的首次出现顺序：保证输出稳定，便于测试与增量对比 */
  const ownerOrder: string[] = [];
  /** childId → ownerId（防止脏 links 里同一 child 重复建边） */
  const ownerByChild = new Map<string, string>();

  for (const replyId of tree.dfsOrder) {
    const node = tree.nodesById.get(replyId);
    if (node === undefined || node.parentUnavailable || !renderedIds.has(replyId)) continue;
    // 连线只认**当前页可见父**：跨页父没有 DOM 锚点，不能成为 spine owner。
    // 拓扑字段 parentId / depth 一字不改，仅此处取派生锚点画边。
    const ownerId = node.layoutParentId === rootId ? rootOwnerId : node.layoutParentId;
    if (ownerId === null || ownerId === replyId) continue;
    if (ownerId !== rootOwnerId && !renderedIds.has(ownerId)) continue;
    if (ownerByChild.has(replyId)) continue;

    ownerByChild.set(replyId, ownerId);
    const bucket = childrenByOwner.get(ownerId);
    if (bucket === undefined) {
      childrenByOwner.set(ownerId, [replyId]);
      ownerOrder.push(ownerId);
    } else {
      bucket.push(replyId);
    }
  }

  /** 该 owner 子树内已渲染的后代数 + DFS 最末行（不含自身） */
  function subtreeBounds(ownerId: string, childIds: string[]): { span: number; lastRowId: string } {
    const owner = tree.nodesById.get(ownerId);
    if (owner === undefined) {
      return { span: childIds.length, lastRowId: childIds[childIds.length - 1] ?? ownerId };
    }
    const end = owner.dfsIndex + (rowByReplyId.get(ownerId)?.descendantCount ?? 0);
    let span = 0;
    let lastRowId = ownerId;
    for (const id of tree.renderedDfsOrder) {
      const node = tree.nodesById.get(id);
      if (node === undefined) continue;
      if (node.dfsIndex > owner.dfsIndex && node.dfsIndex <= end) {
        span += 1;
        lastRowId = id;
      }
    }
    return { span, lastRowId };
  }

  const spines: TreeSpine[] = [];
  for (const ownerId of ownerOrder) {
    const childIds = childrenByOwner.get(ownerId) ?? [];
    const owner = tree.nodesById.get(ownerId);
    const ownerDepth = owner?.depth ?? 0;
    const bounds = subtreeBounds(ownerId, childIds);
    if (!shouldDrawSpine(childIds.length, ownerDepth, bounds.span)) continue;
    spines.push({
      ownerId,
      ownerDepth,
      childIds: [...childIds],
      lastChildId: childIds[childIds.length - 1] ?? '',
      subtreeLastRowId: bounds.lastRowId,
      hasRenderedOwner: renderedIds.has(ownerId),
    });
  }

  const elbows: TreeElbow[] = [];
  /** 脏 links 里同一 replyId 重复出现时，一条真实边只保留一次 */
  const elbowChildIds = new Set<string>();
  for (const replyId of tree.dfsOrder) {
    const ownerId = ownerByChild.get(replyId);
    const node = tree.nodesById.get(replyId);
    if (ownerId === undefined || node === undefined) continue;
    if (elbowChildIds.has(replyId)) continue;
    elbowChildIds.add(replyId);
    const childIds = childrenByOwner.get(ownerId) ?? [];
    elbows.push({
      parentId: ownerId,
      childId: replyId,
      childDepth: node.depth,
      isLastChild: replyId === childIds[childIds.length - 1],
    });
  }

  return { visibleRows, tree, spines, elbows };
}

/**
 * 识别「回复@X：」前缀（移植 BiliPai `hasThreadReplyPrefix`，P1 去重候选）。
 *
 * ⚠️ R3 明确**不启用**这个去重：对象关系只认 `parent` 数值字段，正文文本不可信。
 * 保留此纯函数只作算法存档与单测，渲染链路没有任何调用点。
 *
 * @param message    评论正文
 * @param parentName 父评论用户名
 * @returns 是否是冗余的「回复@父：」前缀
 */
export function hasThreadReplyPrefix(message: string, parentName: string): boolean {
  const text = message.trimStart();
  if (!text.startsWith('回复') && !text.startsWith('回覆')) return false;
  if (parentName === '') return false;
  const mention = text.slice(2).trimStart();
  if (!mention.startsWith(`@${parentName}`)) return false;
  const separator = mention
    .slice(parentName.length + 1)
    .trimStart()
    .charAt(0);
  return separator === ':' || separator === '：';
}
