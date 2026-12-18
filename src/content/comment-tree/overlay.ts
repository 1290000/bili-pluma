/**
 * 树状楼中楼 —— **SVG 连接线覆盖层**（跑在 MAIN world 的 B站 open shadow 里）。
 *
 * ## 它做什么（一句话）
 *
 * 把 `core.ts` 生成的 `ConnectorPlan`（真实父子边）按**实测几何**画进
 * **一个** `svg.pluma-comment-tree-overlay`；R3 线退为低对比度背景纹理，正文是主体。
 *
 * ## R3 连线判据（QA 会量）
 *
 * R4 仅修几何：肘线落点回到子头像中心（`BEND_OFFSET=0`）、圆角保留 ≥3px
 * 水平尾段、分叉肘线从 spine 分支点起笔不重复竖线；线色/线宽/spine x 一律不变。
 *
 * 1. **调用方必须先写 `style.order`**：本文件只测量与画线，视觉序已是 DFS 树序，
 *    同一子树连续 → 线只走自身子树，天然没有全局贯穿线；
 * 2. **root 无 spine**：主评论头像在容器外，画了就是贯穿线；root→一级子的边不画；
 * 3. **分叉父 spine 带右端栅栏**：终点取「最后直接子转角」与「子树末行转角」的较小值，
 *    不越过该父子树，不碰无关节点；
 * 4. **单子父短肘线**：无 spine 的真实父，从自身头像底中心画一条短肘线到子的左缘；
 * 5. **肘线横向段 ≥6px 才画**（24px 缩进 − 头像半径 12 − GAP 4 = 8px），
 *    d≥4 因视觉缩进封顶 run=0 自然不画，不再按 depth 硬禁；
 * 6. 所有端点来自实测，不是公式反推；颜色 1px 低对比度。
 *
 * ## 坐标与插入位置
 *
 * 覆盖层插在 `bili-comment-replies-renderer` shadow 的 `div#expander` 内、
 * `div#expander-contents` 之前（画在内容下层），以 `#expander` 为坐标原点。
 * 所有坐标是**容器内相对坐标** → 滚动不改变几何，不需要重画。
 *
 * ## 纪律
 *
 * - 只用 `createElementNS` + `setAttribute` + inline style，**绝不 innerHTML**；
 * - `pointer-events:none`，`aria-hidden="true"`；
 * - 幂等 + 自愈：`ensure()` 发现标记在但节点被 B站 重渲染冲掉即重建；
 * - `clear()/dispose()` 删除覆盖层并还原 `#expander` 的原始 `style.position` 字符串。
 */

import type { ConnectorPlan } from './core';
import { getReplyAvatar, getReplyBody, resolveLineColor } from './inject-dom';
import {
  AVATAR_GAP,
  BEND_OFFSET,
  OVERLAY_Z_INDEX,
  shouldDrawElbow,
  SPINE_START_GAP,
  STROKE_WIDTH,
  clampElbowRadius,
} from './layout';

/** 覆盖层 class（QA 探针按它定位） */
export const OVERLAY_CLASS = 'pluma-comment-tree-overlay';
/** spine path 的 class（写成字面量，便于构建产物关键词核对 / QA 探针） */
export const SPINE_CLASS = 'pluma-comment-tree-overlay-spine';
/** elbow path 的 class（同上） */
export const ELBOW_CLASS = 'pluma-comment-tree-overlay-elbow';
/** 覆盖层自身的幂等标记 */
export const OVERLAY_MARK_ATTR = 'data-pluma-comment-tree-overlay';
/** `#expander` 的注入标记（自愈用：标记在但节点没了 → 重建） */
export const OVERLAY_CONTAINER_ATTR = 'data-pluma-comment-tree-overlay-container';
/** `#expander` 原始 position 的备份属性（摘除时精确还原） */
const PREV_POSITION_ATTR = 'data-pluma-comment-tree-overlay-prev-position';
/** SVG 命名空间 */
const SVG_NS = 'http://www.w3.org/2000/svg';

/** 头像相对覆盖层容器的实测几何（CSS px，两位小数） */
export interface AvatarRect {
  /** 水平中心 */
  cx: number;
  /** 垂直中心 */
  cy: number;
  /** 左缘 */
  left: number;
  /** 底缘 */
  bottom: number;
}

/**
 * ADR 0051 防御性收口：这条边的**子端**是否处于跨页展示状态。
 *
 * `external-parent` 的父在本页没有 DOM 锚点 → 即使脏 rect 混进来也不画线；
 * `missing-parent` 永远不画线。本判断只作用于 elbow 的子端：
 * 跨页节点自己作为父、且在**本页**渲染了子节点时，那些子边的 spine/elbow 照常画，
 * 不回退已满意的树连线。
 */
function isCrossPageChild(plan: ConnectorPlan, replyId: string): boolean {
  const row = plan.visibleRows.find((candidate) => candidate.replyId === replyId);
  return row?.displayState === 'external-parent' || row?.displayState === 'missing-parent';
}

/** 保留两位小数，避免 `-69.89999999999986px` 这类浮点尾数写进 path */
function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/** 把数字写成 path 里的字符串（同一取整口径，便于差分对比） */
function fmt(value: number): string {
  return String(round2(value));
}

/**
 * 生成一条 spine 的 path（一条连续竖线，天然穿过自身子树的所有行，无接缝）。
 *
 * @param x  竖线 x（父头像实测中心）
 * @param y0 起点 Y（父头像底 + SPINE_START_GAP）
 * @param y1 终点 Y（最后直接子 / 子树末行的转角，取较小值）
 */
export function buildSpinePath(x: number, y0: number, y1: number): string {
  return `M ${fmt(x)} ${fmt(y0)} L ${fmt(x)} ${fmt(y1)}`;
}

/**
 * 生成一条 elbow 的 path：从同一 spine 的 x 起笔，圆角右拐，精确落到子头像左缘外 4px。
 * 单子父短肘线复用同一函数，只是 x/y0 取父头像底中心而不是 spine origin。
 *
 * @param px 起点 x（spine 的 x，与 spine 同源）
 * @param y0 起点 Y（spine 的起点 Y）
 * @param cy 转角 Y（子头像中心 − BEND_OFFSET）
 * @param ax 终点 x（子头像左缘 − AVATAR_GAP）
 * @param r  圆角半径（由调用方按可用空间 clamp）
 */
export function buildElbowPath(px: number, y0: number, cy: number, ax: number, r: number): string {
  const radius = Math.max(0, round2(r));
  return (
    `M ${fmt(px)} ${fmt(y0)} L ${fmt(px)} ${fmt(cy - radius)} ` +
    `Q ${fmt(px)} ${fmt(cy)} ${fmt(px + radius)} ${fmt(cy)} L ${fmt(ax)} ${fmt(cy)}`
  );
}

/**
 * R4 分叉子肘线：直接从 spine 上的转角起笔，**不重复画 spine 已有竖段**。
 *
 * 旧实现每个子分支都从 spine origin 起笔，路径里重复覆盖同一段竖线；多分支时
 * 路径冗余、转角处叠加成毛刺。现在只画 `Q + 水平尾段`，视觉连续性由共享 spine 提供。
 */
export function buildBranchElbowPath(px: number, cy: number, ax: number, r: number): string {
  const radius = Math.max(0, round2(r));
  return (
    `M ${fmt(px)} ${fmt(cy - radius)} ` +
    `Q ${fmt(px)} ${fmt(cy)} ${fmt(px + radius)} ${fmt(cy)} L ${fmt(ax)} ${fmt(cy)}`
  );
}

/** spine 的起笔信息，供同一 owner 的所有 elbow 复用（保证同源） */
interface SpineOrigin {
  x: number;
  y0: number;
}

/**
 * 单个 SVG 覆盖层的渲染器（一组 `replies-renderer` 一个实例）。
 *
 * 构造器接收 `getReplyElement` 回调而不是直接持有 DOM map：观察器每轮刷新 map，
 * 渲染器始终按**当前**可见元素测量，避免 SPA 换视频后量到已脱离文档的老节点。
 */
export class OverlayRenderer {
  /** 当前 svg 节点（被重渲染冲掉时为 null） */
  private svg: SVGSVGElement | null = null;
  /** 当前坐标容器（`div#expander`） */
  private container: HTMLElement | null = null;
  /** 本轮实测头像几何：replyId → rect */
  private measured = new Map<string, AvatarRect>();
  /** resize 回调（容器变更时需重新挂 ResizeObserver） */
  private resizeCallback: (() => void) | null = null;
  /** resize 监听的摘除函数 */
  private resizeStop: (() => void) | null = null;
  /** 当前 ResizeObserver 实例（行高变化也要触发重测） */
  private resizeObserver: ResizeObserver | null = null;
  /** 当前已挂监听的元素集合（用于增量增删，避免每帧重复 observe） */
  private resizeTargets = new Set<Element>();

  constructor(
    private readonly scope: ShadowRoot,
    private readonly getReplyElement: (replyId: string) => Element | null,
  ) {}

  /**
   * 幂等确保覆盖层存在；被 B站 重渲染冲掉时自愈重建。
   *
   * @param repliesEl `bili-comment-replies-renderer`
   * @returns 本轮是否**新建**了 svg（已有并复用时 false）
   */
  ensure(repliesEl: Element): boolean {
    const shadow = repliesEl.shadowRoot ?? this.scope;
    const contents = shadow.querySelector('#expander-contents');
    const expander =
      shadow.querySelector<HTMLElement>('#expander') ??
      (contents?.parentElement instanceof HTMLElement ? contents.parentElement : null);
    if (expander === null || expander === undefined) return false;

    const existing = shadow.querySelector(`svg[${OVERLAY_MARK_ATTR}]`);
    if (
      this.svg !== null &&
      existing === this.svg &&
      this.svg.parentElement === this.container &&
      this.container === expander
    ) {
      return false;
    }

    // 标记在但节点被冲掉 / 容器换了：清残留后重建（不残留老 svg）。
    if (this.container !== null && this.container !== expander) this.restoreContainer();
    shadow.querySelectorAll(`svg[${OVERLAY_MARK_ATTR}]`).forEach((node) => node.remove());
    this.svg = null;
    this.container = expander;

    if (!expander.hasAttribute(PREV_POSITION_ATTR)) {
      expander.setAttribute(PREV_POSITION_ATTR, expander.style.position);
    }
    expander.setAttribute(OVERLAY_CONTAINER_ATTR, '1');
    if (expander.style.position !== 'relative' && expander.style.position !== 'absolute') {
      expander.style.position = 'relative';
    }

    const doc = this.scope.ownerDocument;
    const svg = doc.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', OVERLAY_CLASS);
    svg.setAttribute(OVERLAY_MARK_ATTR, '1');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('xmlns', SVG_NS);
    svg.style.cssText =
      `position:absolute;left:0;top:0;width:100%;height:100%;` +
      `overflow:visible;pointer-events:none;z-index:${OVERLAY_Z_INDEX};`;
    const inExpander = contents?.parentElement === expander ? contents : null;
    if (inExpander !== null && inExpander !== undefined) expander.insertBefore(svg, inExpander);
    else expander.appendChild(svg);
    this.svg = svg;

    // 容器被替换时，ResizeObserver 必须跟到新容器上。
    if (this.resizeCallback !== null) this.observeResize(this.resizeCallback);
    return true;
  }

  /** 量一个元素相对容器的几何；布局未稳 / jsdom 量不到时返回 null */
  private measureRect(el: Element): AvatarRect | null {
    const container = this.container;
    if (container === null) return null;
    const base = container.getBoundingClientRect();
    const rect = el.getBoundingClientRect();
    if (base.width <= 0 || rect.width <= 0 || rect.height <= 0) return null;
    return {
      cx: round2(rect.left + rect.width / 2 - base.left),
      cy: round2(rect.top + rect.height / 2 - base.top),
      left: round2(rect.left - base.left),
      bottom: round2(rect.bottom - base.top),
    };
  }

  /** 造一条 path（全部属性用 setAttribute，绝不 innerHTML） */
  private makePath(className: string, d: string, color: string): SVGPathElement {
    const path = this.scope.ownerDocument.createElementNS(SVG_NS, 'path');
    path.setAttribute('class', className);
    path.setAttribute('aria-hidden', 'true');
    path.setAttribute('d', d);
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', color);
    path.setAttribute('stroke-width', String(STROKE_WIDTH));
    path.setAttribute('stroke-linecap', 'round');
    path.setAttribute('stroke-linejoin', 'round');
    return path;
  }

  /**
   * 按计划重测并重画全部边。
   *
   * ⚠️ 调用方（`observe.ts`）必须在 `style.order` 注入**之后**调用本方法；
   * 否则量到的是 B站 时间序旧位置，线又会跨无关节点。
   *
   * @param plan 由 `core.buildConnectorPlan()` 生成的拓扑计划
   */
  update(plan: ConnectorPlan): void {
    // 自愈兜底：调用方忘记 ensure / 节点被冲掉时，这里也能重建。
    if (this.svg === null || this.container === null) {
      const host = this.scope.host;
      if (!(host instanceof Element)) return;
      this.ensure(host);
      if (this.svg === null || this.container === null) return;
    }

    // 每次重画只解析一次主题色（切主题后下一轮 reflow 自动换色）。
    const color = resolveLineColor();

    this.measured.clear();
    for (const row of plan.visibleRows) {
      const replyEl = this.getReplyElement(row.replyId);
      if (replyEl === null) continue;
      const avatar = getReplyAvatar(replyEl);
      if (avatar === null) continue;
      const rect = this.measureRect(avatar);
      if (rect !== null) this.measured.set(row.replyId, rect);
    }

    const renderedIds = new Set(plan.tree.renderedDfsOrder);
    const paths: SVGPathElement[] = [];
    const origins = new Map<string, SpineOrigin>();
    /** ownerId → spine 的 clamp Y（子树右端栅栏） */
    const boundaries = new Map<string, number>();

    // ① 每条 spine（只有分叉父才有）：主人真实 + 终点=最后直接子/子树末行的较小转角。
    for (const spine of plan.spines) {
      if (!spine.hasRenderedOwner) continue;
      const ownerRect = this.measured.get(spine.ownerId);
      const lastRect = this.measured.get(spine.lastChildId);
      if (ownerRect === undefined || lastRect === undefined) continue;

      const x = ownerRect.cx;
      const y0 = round2(ownerRect.bottom + SPINE_START_GAP);
      const lastBend = round2(lastRect.cy - BEND_OFFSET);
      const subtreeRect = this.measured.get(spine.subtreeLastRowId);
      const subtreeBend = round2((subtreeRect ?? lastRect).cy - BEND_OFFSET);
      const y1 = round2(Math.min(lastBend, subtreeBend));
      if (y1 <= y0) continue;

      origins.set(spine.ownerId, { x, y0 });
      boundaries.set(spine.ownerId, y1);
      paths.push(this.makePath(SPINE_CLASS, buildSpinePath(x, y0, y1), color));
    }

    // ② 分叉父子边的肘线：从 spine 上的分支点起笔，终点=实测子头像中心轴左缘−GAP。
    //    R4：不再从 spine origin 重复画一段竖线（多分支时会叠成毛刺）。
    for (const elbow of plan.elbows) {
      if (isCrossPageChild(plan, elbow.childId)) continue;
      const origin = origins.get(elbow.parentId);
      const childRect = this.measured.get(elbow.childId);
      if (origin === undefined || childRect === undefined) continue;

      const naturalCy = round2(childRect.cy - BEND_OFFSET);
      const cy = round2(Math.min(naturalCy, boundaries.get(elbow.parentId) ?? naturalCy));
      const ax = round2(childRect.left - AVATAR_GAP);
      const run = ax - origin.x;
      // 纵向错位：子头像中心高过 spine 起点时，分支线会浮在 spine 之外。
      if (cy < origin.y0) continue;
      // 肘线判据用当前页可见层级，跨页父带来的完整链深度不再影响线型。
      const childLayoutDepth =
        plan.tree.nodesById.get(elbow.childId)?.layoutDepth ?? elbow.childDepth;
      if (!shouldDrawElbow(childLayoutDepth, run)) continue;
      const radius = clampElbowRadius(run, cy - origin.y0);
      paths.push(this.makePath(ELBOW_CLASS, buildBranchElbowPath(origin.x, cy, ax, radius), color));
    }

    // ③ 单子父短肘线：R2 曾因「无 spine → 无同源线」把这类父子边全砍掉。
    //    R3 从父头像底中心直接起笔，不建长 spine；root 不在 nodesById 里，永不画。
    for (const node of plan.tree.nodesById.values()) {
      if (origins.has(node.replyId)) continue;
      if (!node.hasRenderedOwner || node.parentUnavailable || node.childIds.length === 0) continue;
      const renderedChildren = node.childIds.filter((id) => renderedIds.has(id));
      if (renderedChildren.length !== 1) continue;
      const childId = renderedChildren[0];
      if (childId === undefined || isCrossPageChild(plan, childId)) continue;

      const ownerRect = this.measured.get(node.replyId);
      const childRect = this.measured.get(childId);
      const childNode = plan.tree.nodesById.get(childId);
      if (ownerRect === undefined || childRect === undefined || childNode === undefined) continue;

      const px = ownerRect.cx;
      const y0 = round2(ownerRect.bottom + SPINE_START_GAP);
      const cy = round2(childRect.cy - BEND_OFFSET);
      const ax = round2(childRect.left - AVATAR_GAP);
      const run = ax - px;
      if (cy < y0) continue;
      if (!shouldDrawElbow(childNode.layoutDepth, run)) continue;
      const radius = clampElbowRadius(run, cy - y0);
      paths.push(this.makePath(ELBOW_CLASS, buildElbowPath(px, y0, cy, ax, radius), color));
    }

    // 用 replaceChildren 一次性替换：无残线、无半更新状态。
    this.svg.replaceChildren(...paths);
    this.syncResizeTargets(plan);
  }

  /** 清空本组所有边；可在开关关闭 / dispose 后再次 update 时重建 */
  clear(): void {
    this.resetResize();
    if (this.svg !== null) {
      this.svg.remove();
      this.svg = null;
    }
    this.restoreContainer();
    this.measured.clear();
  }

  /** `clear()` 的别名（dispose 语义） */
  dispose(): void {
    this.clear();
  }

  /**
   * 监听 `#expander` / `#expander-contents` / 每条 `#body` 的尺寸变化和窗口 resize。
   *
   * rAF 合并在调用方（observe.ts）完成，这里只负责把「几何变了」事件递上去。
   * 图片加载 / 表情替换会改变单行高度，即使容器总高未变也要重测，所以把每条
   * reply 的 `#body` 一并纳入。滚动不改变容器内相对坐标，**不监听 scroll、不重画**。
   */
  observeResize(onResize: () => void): void {
    this.resizeCallback = onResize;
    this.resetResize();
    if (this.container === null) return;

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => onResize());
    }
    const onWindowResize = (): void => onResize();
    if (typeof window !== 'undefined') window.addEventListener('resize', onWindowResize);

    this.resizeStop = () => {
      this.resizeObserver?.disconnect();
      this.resizeObserver = null;
      this.resizeTargets.clear();
      if (typeof window !== 'undefined') window.removeEventListener('resize', onWindowResize);
    };
    this.syncResizeTargets();
  }

  /**
   * 增量同步 ResizeObserver 目标：容器 + 内容列 + 当前每条回复的 `#body`。
   *
   * 在每次 `update()` 末尾调用：分页补渲染的新行会被纳入，脱离文档的行会被摘掉；
   * 同一元素不重复 observe，避免每帧重挂造成抖动。
   */
  private syncResizeTargets(plan?: ConnectorPlan): void {
    const observer = this.resizeObserver;
    if (observer === null || this.container === null) return;

    const desired = new Set<Element>([this.container]);
    const contents = this.container.querySelector('#expander-contents');
    if (contents !== null && contents !== this.container) desired.add(contents);
    if (plan !== undefined) {
      for (const row of plan.visibleRows) {
        const replyEl = this.getReplyElement(row.replyId);
        if (replyEl === null) continue;
        const body = getReplyBody(replyEl);
        if (body !== null) desired.add(body);
      }
    }

    for (const target of Array.from(this.resizeTargets)) {
      if (!desired.has(target)) {
        observer.unobserve(target);
        this.resizeTargets.delete(target);
      }
    }
    for (const target of desired) {
      if (this.resizeTargets.has(target)) continue;
      observer.observe(target);
      this.resizeTargets.add(target);
    }
  }

  /** 还原容器原始 style.position，并清掉注入属性 */
  private restoreContainer(): void {
    const container = this.container;
    if (container === null) return;
    if (container.hasAttribute(PREV_POSITION_ATTR)) {
      container.style.position = container.getAttribute(PREV_POSITION_ATTR) ?? '';
      container.removeAttribute(PREV_POSITION_ATTR);
    }
    container.removeAttribute(OVERLAY_CONTAINER_ATTR);
    this.container = null;
  }

  /** 摘掉 resize 监听（不碰 svg / 容器） */
  private resetResize(): void {
    this.resizeStop?.();
    this.resizeStop = null;
  }
}
