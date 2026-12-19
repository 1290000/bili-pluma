/**
 * 树状楼中楼 —— **MAIN world 观察器**（在页面主世界运行，读组件 `__data`）。
 *
 * ## 它做什么（一句话）
 *
 * 定向观察 B站 评论区组件链，等每条楼中楼回复渲染完成后读 `__data.rpid/root/parent`，
 * 从 `parent` 重建真实树 → 把 DFS 序写成 `style.order`（**不改 DOM 结构**）→ 幂等注入
 * 行缩进，并把精简后的 spine / elbow 画进单个 SVG 覆盖层 —— 全程静默容错。
 * **不注入任何交互按钮，不 click 任何原生按钮。**
 *
 * ## R3 关键顺序（不能反）
 *
 * 1. `buildConnectorPlan(rootId, links, renderedIds)` 得到真实树 + DFS 序；
 * 2. 对 `#expander-contents` 注入 flex column；对每条已渲染 reply 注入
 *    `order = node.dfsIndex`，`#view-more` = 9999；
 * 3. **之后**才 `overlay.update(plan)` 测量几何并画线。
 * 先画线再重排，量到的还是 B站 时间序旧位置 → 又会画出跨无关行的贯穿线。
 *
 * ## 观察链（复用 comment-ip 的挂法，**定向不盲扫**）
 *
 * ```text
 * document.documentElement ──> bili-comments ──shadow──> bili-comment-thread-renderer
 *   └─shadow──> bili-comment-replies-renderer ──shadow──> bili-comment-reply-renderer（每条回复）
 * ```
 *
 * 每层只认一个已知 tag 的子节点，别的一律忽略（B站 全页可达 shadow host 约 922 个，盲扫会拖垮页面）。
 *
 * ## 重排时机（统一 rAF 合并在 overlay / 微任务合并在本文件）
 *
 * - 新 / 删回复、只读 GET 回来：`scheduleReflow()` → `reflowGroup()` 全量重算树 +
 *   重注入 order + 重画，原生分页补渲染的新节点自动归位；
 * - 用户点 B站 原生 `#view-more`「共N条回复，点击查看」：扩展**不伪造 click**（R2 A 方案）；
 * - `#expander` / `#expander-contents` 尺寸变化、窗口 resize：`scheduleOverlayReflow()`
 *   只重测重画，**不重算树**（order 已注入）；
 * - 滚动：容器内相对坐标不变，**不监听、不重画**。
 *
 * ## 开关镜像（无 postMessage）
 *
 * ISOLATED 侧把用户开关镜像成 `document.documentElement[data-pluma-comment-tree="1|0"]`，
 * 本文件读这个属性决定「建树 / 全摘」。独立属性、独立 registry、独立类名，
 * 与 `data-pluma-comment-ip` 严格分开（B5 隔离）。
 *
 * ## 容错总纲
 *
 * - `__data` 缺失 / 结构漂移 → 静默跳过这一条；
 * - 只读 GET 失败 / 数据异常 → `data.ts` 返回 `null`，本文件用 DOM 已渲染的浅层继续建树；
 * - 每个 `reflowGroup` / 事件回调全程 try/catch，绝不把异常冒到页面控制台。
 */

import {
  buildConnectorPlan,
  isThreadReplyId,
  mergeReplyLinks,
  readReplyIdentity,
  type ConnectorPlan,
  type ReplyIdentity,
  type SubReplyThreadLink,
} from './core';
import { ensureContextCard, highlightReply, showContextHint } from './context-dom';
import { fetchParentPage, fetchThreadLinks } from './data';
import {
  ensureInjectedTree,
  getReplyContents,
  injectOrder,
  removeInjectedTree,
  restoreContainerFlex,
  setContainerFlex,
  setHidden,
} from './inject-dom';
import { OverlayRenderer } from './overlay';
import { readReplyMessage, resolveParentContext, type ParentInfo } from './resolve-parent';

/** 根 host 的自定义元素 tag */
const TAG_ROOT = 'bili-comments';
/** 评论线程 */
const THREAD = 'bili-comment-thread-renderer';
/** 楼中楼容器 */
const REPLIES = 'bili-comment-replies-renderer';
/** 楼中楼单条回复 */
const REPLY = 'bili-comment-reply-renderer';

/** 开关镜像所在的 DOM 属性名（ISOLATED 侧写，本文件读） */
const ENABLED_ATTR = 'data-pluma-comment-tree';

/** 带 Lit 私有成员的组件形状（局部接口，不用 `any`） */
interface CommentComponentLike extends Element {
  readonly __data?: unknown;
  readonly data?: unknown;
}

interface UpdateableLike extends Element {
  readonly updateComplete?: Promise<unknown>;
}

/** 一个 `replies-renderer` 容器的完整状态（一个根楼 = 一组） */
interface GroupState {
  /** 容器元素（它的 shadow 里平铺着所有回复） */
  el: Element;
  /** 本组的所有回复元素（DOM 顺序） */
  replies: Element[];
  /** replyId → 身份 */
  identities: Map<string, ReplyIdentity>;
  /** replyId → DOM 元素（测量 / 注入时定位节点） */
  elById: Map<string, Element>;
  /** 当前连接计划（全部可见行 + 真实树 + 精简 spines + elbows） */
  plan: ConnectorPlan | null;
  /** 本组唯一的 SVG 覆盖层渲染器 */
  overlay: OverlayRenderer | null;
  /** 只读 GET 是否已发过（每组每轮开启只发一次） */
  fetchTried: boolean;
  /**
   * GET 返回的**完整**父子链（含未渲染的中间父）。
   * 只用来算真实 depth / 树序 / spine，不注入未渲染的节点。
   */
  fullLinks: SubReplyThreadLink[] | null;
  /**
   * ADR 0051：父信息缓存（rpid → ParentInfo）。
   * 来源是那次只读 GET 的 member/content，以及「查看原评论」按需取回的单页；
   * 只用于派生展示状态 / 渲染轻量卡片，**绝不写回 parentId 或树**。
   */
  parentCache: Map<string, ParentInfo>;
  /** 已按需取过的父页码（去重；关→开与 fullLinks 同策略重置） */
  parentPageFetched: Set<number>;
  /** 是否有一次全量重画已被排入微任务（合并同帧内多条回复的触发） */
  reflowScheduled: boolean;
  /** 是否有一次覆盖层重测已排入 rAF（resize 用） */
  overlayScheduled: boolean;
  /** resize 监听是否已挂到当前 overlay 上 */
  resizeArmed: boolean;
}

/**
 * 当前开关是否为开。
 *
 * @returns `documentElement` 上 `data-pluma-comment-tree === '1'`
 */
function isEnabled(): boolean {
  return document.documentElement.getAttribute(ENABLED_ATTR) === '1';
}

/**
 * 安装树状楼中楼观察器。
 *
 * @returns `dispose()` —— 断开所有观察器、摘掉所有注入（含 SVG 覆盖层 / order / flex）、
 *   清空内部状态；再调用一次 `installCommentTree()` 可从零重来。
 */
export function installCommentTree(): () => void {
  /** 容器 → 状态（独立 registry，与 comment-ip 完全分开） */
  const groups = new Map<Element, GroupState>();
  /** host 元素 → 它 shadow 上的子观察器 */
  const childObservers = new Map<Element, MutationObserver>();

  let disposed = false;

  /** 摘掉一个组里所有回复的注入与覆盖层（精确还原原始 style） */
  function detachGroup(group: GroupState): void {
    for (const replyEl of group.replies) {
      try {
        removeInjectedTree(replyEl);
        setHidden(replyEl, false);
      } catch {
        /* 节点已脱离文档 / shadow 变了：忽略 */
      }
    }
    try {
      const contents = getReplyContents(group.el);
      if (contents !== null) restoreContainerFlex(contents);
    } catch {
      /* 静默 */
    }
    try {
      group.overlay?.dispose();
    } catch {
      /* 静默 */
    }
    group.overlay = null;
    group.plan = null;
    group.resizeArmed = false;
    group.overlayScheduled = false;
  }

  /** 清理已脱离文档的组 / 观察器（SPA 换视频、翻页后旧节点 `isConnected === false`） */
  function pruneDisconnected(): void {
    for (const [host, mo] of childObservers) {
      if (!host.isConnected) {
        mo.disconnect();
        childObservers.delete(host);
      }
    }
    for (const [el, group] of groups) {
      if (!el.isConnected) {
        detachGroup(group);
        groups.delete(el);
      }
    }
  }

  /** 从 DOM 已渲染的回复身份建父子链（浅层降级） */
  function buildLinksFromIdentities(group: GroupState): SubReplyThreadLink[] {
    const links: SubReplyThreadLink[] = [];
    for (const [replyId, identity] of group.identities) {
      if (isThreadReplyId(replyId)) links.push({ replyId, parentId: identity.parentId });
    }
    return links;
  }

  /** 取一个组里第一个可用的 rootId / oid（同组应一致） */
  function pickIdentityField(group: GroupState, field: 'rootId' | 'oid'): string | null {
    for (const identity of group.identities.values()) {
      const value = identity[field];
      if (value !== null && (field === 'oid' ? value !== '' : isThreadReplyId(value))) return value;
    }
    return null;
  }

  /**
   * 从祖先组件读 `oid`（只读 GET 的被回复对象 id）的兜底路径。
   *
   * 架构师实测的 `__data` 字段清单没有明确列出 oid。若回复自身 `__data` 不带 oid，
   * GET 就永远不会发、功能静默退化成浅层 —— 所以再沿 shadow host 链向上找
   * `bili-comment-thread-renderer` / `bili-comments` 的 `__data.oid/aid`。
   * 全程只读、拿到就停、拿不到返回 `null`（降级用 DOM 浅层）。
   */
  function readOidFromAncestors(el: Element): string | null {
    let node: Node | null = el.getRootNode();
    // 最多向上 4 层 shadow host，防止结构异常时无限遍历
    for (let depth = 0; depth < 4 && node !== null; depth += 1) {
      if (node instanceof ShadowRoot) {
        const host: Element = node.host;
        const data = (host as CommentComponentLike).__data ?? (host as CommentComponentLike).data;
        if (data !== null && typeof data === 'object') {
          const bag = data as Record<string, unknown>;
          const oid = bag.oid ?? bag.aid ?? bag.oid_str ?? bag.aid_str;
          if (typeof oid === 'number' && Number.isFinite(oid) && oid > 0)
            return String(Math.trunc(oid));
          if (typeof oid === 'string' && /^\d+$/.test(oid)) return oid;
        }
        node = host.getRootNode();
      } else {
        break;
      }
    }
    return null;
  }

  /** 取（或懒建）本组唯一的覆盖层渲染器 */
  function overlayOf(group: GroupState): OverlayRenderer | null {
    if (group.overlay !== null) return group.overlay;
    const shadow = group.el.shadowRoot;
    if (shadow === null) return null;
    const overlay = new OverlayRenderer(shadow, (replyId) => group.elById.get(replyId) ?? null);
    group.overlay = overlay;
    return overlay;
  }

  // ── ADR 0051：「查看原评论」定位 ─────────────────────────────────────────────

  /** 从 replies-renderer 沿 shadow host 链取所属 thread（分页按钮在它的 shadow 里） */
  function threadOf(group: GroupState): Element | null {
    const root = group.el.getRootNode();
    return root instanceof ShadowRoot && root.host instanceof Element ? root.host : null;
  }

  /**
   * 在当前 thread 的 `#pagination` 里找目标页码按钮。
   *
   * 真机 `bili-text-button[data-idx]` 从 0 起算（第 1 页 = data-idx="0"）；
   * 设计稿也提到 `page-N` 形态，两种都试。找不到返回 null → 走轻提示兜底。
   */
  function findPageButton(group: GroupState, page: number): Element | null {
    const thread = threadOf(group);
    if (thread === null) return null;
    const scopes: ShadowRoot[] = [];
    if (thread.shadowRoot !== null) scopes.push(thread.shadowRoot);
    const replies = thread.shadowRoot?.querySelector(REPLIES)?.shadowRoot;
    if (replies !== null && replies !== undefined) scopes.push(replies);

    const zeroBased = page - 1;
    for (const scope of scopes) {
      const pagination = scope.querySelector('#pagination') ?? scope;
      for (const idx of [`page-${zeroBased}`, String(zeroBased)]) {
        const el = pagination.querySelector(`bili-text-button[data-idx="${idx}"]`);
        if (el !== null) return el;
      }
    }
    return null;
  }

  /** 切页后等 `elById` 刷新出父节点（最多 6 × 50ms）；失败返回 null */
  async function waitForParent(group: GroupState, parentId: string): Promise<Element | null> {
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const el = group.elById.get(parentId);
      if (el !== undefined && el.isConnected) return el;
      await new Promise<void>((resolve) => setTimeout(resolve, 50));
    }
    return null;
  }

  /**
   * 点击卡片「查看原评论」：按需补缓存 → 点原生分页按钮 → 定位 + 1.5s 高亮。
   *
   * - 按需 GET 是 fire-and-forget（不阻塞切页），失败静默；
   * - 分页按钮不存在 / 切页后找不到父 → 轻提示，不强行跳转、不改展开态；
   * - 全程不写 `parentId`、不伪造 B站 请求、不发非 GET。
   */
  async function jumpToParent(
    group: GroupState,
    parentId: string,
    page: number,
    sourceReplyEl: Element,
  ): Promise<void> {
    const hint = (): void =>
      showContextHint(sourceReplyEl, `原评论位于第 ${page} 页，请在分页中查看`);
    try {
      if (!isEnabled() || disposed) return;

      // 目标页未取过时补一次只读 GET（非阻塞、去重、fail-soft）。
      if (!group.parentPageFetched.has(page)) {
        group.parentPageFetched.add(page);
        const oid = pickIdentityField(group, 'oid') ?? readOidFromAncestors(group.el);
        const rootId = pickIdentityField(group, 'rootId');
        if (oid !== null && rootId !== null) {
          void fetchParentPage(oid, rootId, page)
            .then((parents) => {
              if (parents === null || !isEnabled() || disposed || !groups.has(group.el)) return;
              for (const info of parents) group.parentCache.set(info.replyId, info);
              scheduleReflow(group);
            })
            .catch(() => {
              /* 静默：按需取页失败不影响定位本身 */
            });
        }
      }

      const button = findPageButton(group, page);
      if (button === null) {
        hint();
        return;
      }
      button.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
      // 既有 MutationObserver → reflowGroup 会接管新页节点；这里再兜一次，
      // 防止 B站 复用节点、没有 REPLY 增量的情况。
      scheduleReflow(group);

      const target = await waitForParent(group, parentId);
      if (target === null) {
        hint();
        return;
      }
      if (typeof target.scrollIntoView === 'function') target.scrollIntoView({ block: 'center' });
      highlightReply(target);
    } catch {
      hint();
    }
  }

  /**
   * 只重测重画（不重算树）：图片加载、窗口 resize 都走这里。
   * 所有触发合并到同一帧，避免一条回复触发一次全量重画。
   * order 已由 `reflowGroup()` 注入，这里不需要再碰 DOM 样式。
   */
  function scheduleOverlayReflow(group: GroupState): void {
    if (group.overlayScheduled) return;
    group.overlayScheduled = true;
    const run = (): void => {
      group.overlayScheduled = false;
      if (!isEnabled() || disposed || !group.el.isConnected) return;
      try {
        const overlay = group.overlay;
        const plan = group.plan;
        if (overlay === null || plan === null) return;
        overlay.ensure(group.el);
        overlay.update(plan);
      } catch {
        /* 静默 */
      }
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run);
    else setTimeout(run, 0);
  }

  /**
   * 重算并渲染一个组的树。
   *
   * 步骤：身份 → 父子链（DOM 浅层 or GET 完整层级）→ 真实树 / ConnectorPlan
   * → 容器 flex + 行 order/缩进 → SVG 覆盖层重画（**顺序不可反**）。
   * 全程 try/catch 静默。
   *
   * R2 A 方案：**没有折叠状态**。所有已渲染回复恒可见；整楼展开 / 收起由 B站 原生按钮
   * 自己完成，原生补渲染出的新节点由观察链接管并重排。
   */
  async function reflowGroup(group: GroupState): Promise<void> {
    try {
      if (!isEnabled() || disposed || !group.el.isConnected) return;
      if (group.replies.length === 0) return;

      // 等回复组件渲染完成（非 Lit 元素退化成已就绪）
      await Promise.all(
        group.replies.map((el) => (el as UpdateableLike).updateComplete ?? Promise.resolve()),
      );
      if (!isEnabled() || disposed) return;
      pruneDisconnected();
      if (!groups.has(group.el)) return;

      // 重新读身份（DOM 里可能后来才补上 __data；每次重算都刷新，防御结构漂移）。
      // 自查修复：elById 同时清空，SPA 换视频后旧节点不再留在 map 里被当成新 id 的锚点。
      group.identities.clear();
      group.elById.clear();
      /** 本轮正文快照（只用于 missing 状态取 @用户名；不参与拓扑） */
      const messages = new Map<string, string>();
      for (const replyEl of group.replies) {
        if (!replyEl.isConnected) continue;
        const comp = replyEl as CommentComponentLike;
        const data = comp.__data ?? comp.data;
        const identity = readReplyIdentity(data);
        if (identity !== null) {
          group.identities.set(identity.replyId, identity);
          group.elById.set(identity.replyId, replyEl);
          messages.set(identity.replyId, readReplyMessage(data));
        }
      }

      // 父子链：拿到完整层级后**整组**改用它（含未渲染的中间父），
      // 这样 depth / 树序 / spine 才算得对；未渲染节点在渲染循环里按 elById 缺失跳过。
      // GET 的链优先（权威拓扑），但只覆盖首屏；当前页 DOM 身份必须补齐后面的分页，
      // 否则第 3 页以后根本不进 visibleRows，既没有缩进 / order 也没有连线。
      const domLinks = buildLinksFromIdentities(group);
      let links: SubReplyThreadLink[] =
        group.fullLinks === null ? domLinks : mergeReplyLinks(group.fullLinks, domLinks);
      const rootId = pickIdentityField(group, 'rootId');
      // oid 优先取回复自身的 __data；拿不到再沿祖先组件兜底。
      const oid = pickIdentityField(group, 'oid') ?? readOidFromAncestors(group.el);

      if (!group.fetchTried && oid !== null && rootId !== null) {
        group.fetchTried = true;
        const fetched = await fetchThreadLinks(oid, rootId);
        if (!isEnabled() || disposed || !groups.has(group.el)) return;
        if (fetched !== null) {
          group.fullLinks = fetched.links;
          links = mergeReplyLinks(fetched.links, domLinks);
          // 父信息来自已 await 过的那次 GET：不新增等待、不阻塞首次渲染。
          group.parentCache.clear();
          for (const info of fetched.parents) group.parentCache.set(info.replyId, info);
        }
      }

      // 拓扑层：真实父子边 → 真实树（DFS 序）+ 全部可见行 + 精简 spines / elbows。
      const renderedIds = new Set(group.elById.keys());
      const plan = buildConnectorPlan(rootId ?? '', links, renderedIds);
      group.plan = plan;

      // ① 视觉重排基础设施：容器 flex（order 生效）+ 原生 #view-more 置末尾。
      //    不改 DOM 结构、不移动节点，B站 事件 / 分页 / 原生收起全部不变。
      const contents = getReplyContents(group.el);
      if (contents !== null) setContainerFlex(contents);

      // ② 每条已渲染 reply：缩进 + DFS order。未渲染的中间父只参与拓扑，不落 DOM。
      //    ADR 0051：同一循环里只读派生展示状态并渲染轻量上下文卡片。
      //    判据用「当前页 DOM 节点集合」，不是「树里有没有父节点」——
      //    GET 成功时跨页父在树里但没有 DOM 锚点，正是要展示卡片的那一种。
      const currentPageIds = new Set(group.elById.keys());
      for (const row of plan.visibleRows) {
        const replyEl = group.elById.get(row.replyId);
        if (replyEl === undefined || !replyEl.isConnected) continue;
        // 拓扑 depth 原样保留；缩进只认当前页可见父链 layoutDepth。
        ensureInjectedTree(replyEl, row.depth, row.layoutDepth);
        const node = plan.tree.nodesById.get(row.replyId);
        injectOrder(replyEl, node?.dfsIndex ?? row.sourceIndex);

        const identity = group.identities.get(row.replyId);
        if (identity === undefined) continue;
        const ctx = resolveParentContext({
          identity,
          currentPageIds,
          parentCache: group.parentCache,
          message: messages.get(row.replyId) ?? '',
        });
        // 只把状态挂在行上供 overlay 防御性跳过；parentId / depth / order 一个都不改。
        row.displayState = ctx.state;
        if (node !== undefined) node.displayState = ctx.state;
        ensureContextCard(replyEl, ctx, (page) => {
          void jumpToParent(group, identity.parentId, page, replyEl);
        });
      }

      // A 方案下所有已渲染回复恒可见：把上一轮开关关闭 / 旧版折叠残留的 display:none 清掉。
      for (const replyEl of group.elById.values()) {
        if (!replyEl.isConnected) continue;
        setHidden(replyEl, false);
      }

      // ③ 覆盖层：order 已写，此刻测量才是 DFS 树序 → 线只在自身子树内走。
      const overlay = overlayOf(group);
      if (overlay !== null) {
        overlay.ensure(group.el);
        if (!group.resizeArmed) {
          group.resizeArmed = true;
          overlay.observeResize(() => scheduleOverlayReflow(group));
        }
        overlay.update(plan);
      }
    } catch {
      /* 静默：一条组的异常不影响其它组，更不刷控制台 */
    }
  }

  /** 把同一微任务内的多次触发合并成一次重画（避免 20 条回复各算一遍） */
  function scheduleReflow(group: GroupState): void {
    if (group.reflowScheduled) return;
    group.reflowScheduled = true;
    queueMicrotask(() => {
      group.reflowScheduled = false;
      if (!isEnabled() || disposed) return;
      void reflowGroup(group);
    });
  }

  /** 处理一条回复：登记到组 → 排一次重画 */
  function processReply(replyEl: Element, group: GroupState): void {
    // 最先登记（哪怕当前关闭），这样开关 0→1 时能补建已渲染的回复
    if (!group.replies.includes(replyEl)) group.replies.push(replyEl);
    if (!isEnabled()) return;
    scheduleReflow(group);
  }

  /** 观察一个 host 的 shadowRoot：只认 `accept` 里的 tag */
  function observeShadow(
    host: Element,
    accept: ReadonlySet<string>,
    onChild: (child: Element) => void,
  ): void {
    if (childObservers.has(host) || disposed) return;

    const attach = (shadow: ShadowRoot): MutationObserver => {
      for (const tag of Array.from(accept)) {
        shadow.querySelectorAll(tag).forEach((node) => onChild(node));
      }
      const selector = Array.from(accept).join(',');
      const mo = new MutationObserver((records) => {
        for (const record of records) {
          record.addedNodes.forEach((node) => {
            if (!(node instanceof Element)) return;
            if (accept.has(node.localName)) onChild(node);
            if (selector !== '' && node.childElementCount > 0) {
              node.querySelectorAll(selector).forEach((desc) => {
                if (accept.has(desc.localName)) onChild(desc);
              });
            }
          });
          if (record.removedNodes.length > 0) pruneDisconnected();
        }
      });
      mo.observe(shadow, { childList: true, subtree: true });
      return mo;
    };

    const shadow = host.shadowRoot;
    if (shadow !== null) {
      childObservers.set(host, attach(shadow));
      return;
    }
    // customElements 尚未升级：等定义后再挂（MAIN world 可用）
    if (typeof customElements !== 'undefined' && host.localName.includes('-')) {
      customElements
        .whenDefined(host.localName)
        .then(() => {
          if (disposed || childObservers.has(host)) return;
          const s = host.shadowRoot;
          if (s !== null) childObservers.set(host, attach(s));
        })
        .catch(() => {
          /* 环境不支持：静默跳过 */
        });
    }
  }

  /** 处理楼中楼容器：其 shadow 里只认单条回复 REPLY */
  function handleReplies(repliesEl: Element): void {
    let group = groups.get(repliesEl);
    if (group === undefined) {
      group = {
        el: repliesEl,
        replies: [],
        identities: new Map(),
        elById: new Map(),
        plan: null,
        overlay: null,
        fetchTried: false,
        fullLinks: null,
        parentCache: new Map(),
        parentPageFetched: new Set(),
        reflowScheduled: false,
        overlayScheduled: false,
        resizeArmed: false,
      };
      groups.set(repliesEl, group);
    }
    const target = group;
    observeShadow(repliesEl, new Set([REPLY]), (child) => {
      processReply(child, target);
    });
  }

  /** 处理一个线程：其 shadow 里认楼中楼容器 REPLIES（root spine 已取消） */
  function handleThread(threadEl: Element): void {
    observeShadow(threadEl, new Set([REPLIES]), (child) => {
      handleReplies(child);
    });
  }

  /** 处理根 host：其 shadow 里只认线程 THREAD */
  function handleRoot(rootEl: Element): void {
    observeShadow(rootEl, new Set([THREAD]), (child) => {
      handleThread(child);
    });
  }

  /** 应用当前开关状态：开 → 全部重建；关 → 全部摘除（含覆盖层） */
  function applyEnabledState(on: boolean): void {
    for (const group of Array.from(groups.values())) {
      if (!group.el.isConnected) {
        detachGroup(group);
        groups.delete(group.el);
        continue;
      }
      if (on) {
        // 重置 fetchTried / fullLinks 允许"关→开"后重新取一次（比如上一轮网络失败降级了）。
        group.fetchTried = false;
        group.fullLinks = null;
        group.parentCache.clear();
        group.parentPageFetched.clear();
        void reflowGroup(group);
      } else {
        detachGroup(group);
      }
    }
  }

  // ── 根 MutationObserver：只认新增 / 移除的 bili-comments ──
  const docObserver = new MutationObserver((records) => {
    if (disposed) return;
    for (const record of records) {
      record.addedNodes.forEach((node) => {
        if (!(node instanceof Element)) return;
        if (node.localName === TAG_ROOT) handleRoot(node);
        if (node.childElementCount > 0) {
          node.querySelectorAll(TAG_ROOT).forEach((root) => handleRoot(root));
        }
      });
      if (record.removedNodes.length > 0) pruneDisconnected();
    }
  });
  docObserver.observe(document.documentElement, { childList: true, subtree: true });

  // ── 开关属性观察：值变化时建树 / 全摘 ──
  const attrObserver = new MutationObserver(() => {
    if (disposed) return;
    applyEnabledState(isEnabled());
  });
  attrObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: [ENABLED_ATTR],
  });

  // ── 启动时处理已存在的根 host（页面可能在注入前就渲染完了）──
  document.querySelectorAll(TAG_ROOT).forEach((root) => handleRoot(root));

  return () => {
    if (disposed) return;
    disposed = true;
    docObserver.disconnect();
    attrObserver.disconnect();
    for (const mo of childObservers.values()) mo.disconnect();
    childObservers.clear();
    for (const group of groups.values()) detachGroup(group);
    groups.clear();
  };
}
