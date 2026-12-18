/**
 * 树状楼中楼 —— **行样式注入 + 视觉 DFS 重排**（跑在 MAIN world 的 B站 open shadow 里）。
 *
 * ## 它做什么（**不画线、不建任何按钮**）
 *
 * 1. 每条 `bili-comment-reply-renderer`：host 设 `position:relative; margin-left:<indent>`
 *    + 层级 CSS 变量，`#body` 的 `padding-right` 固定 8px。
 *    ⚠️ 缩进走 `margin-left` 而非 `left`：`#expander-contents` 是 flex column，
 *    reply host 作为 flex item 会被块级化，`margin-left` 参与布局、内容盒自动收缩
 *    （宽度 = 容器宽 − indent），右边缘仍对齐容器；`left` 只是视觉位移、不改变
 *    布局盒宽度，会把整行文字右推 indent 从而越过容器右边界、被推荐卡片盖住。
 *    `position:relative` 保留，仅作为 overlay 连线坐标的定位基准；
 * 2. **R3 新增**：host 设 `style.order = dfsIndex`，把视觉序重排成 DFS 树序；
 *    `div#expander-contents` 设 `display:flex; flex-direction:column; align-items:stretch`，
 *    原生 `#view-more` 设 `order:9999` 保持末尾；
 * 3. **DOM 节点一个都不移动 / 不替换 / 不改结构**：只用 CSS order 改视觉顺序，
 *    B站 原生事件 / 分页 / 收起全部不受影响；
 * 4. 清掉上一版遗留的逐行连线节点（兜底自愈）。
 *
 * R2 拍板（A 方案）保持：**扩展注入的交互按钮数 = 0**。整楼展开/收起一律复用
 * B站 原生 `#view-more` /「收起」；不做 `回复@X：` 去重。
 *
 * ## 纪律
 *
 * - 只用 `textContent` / DOM API + inline style，**绝不 innerHTML**（§5.3 / ADR 0049）；
 * - 幂等 + 自愈：B站 重渲染冲掉注入节点时按标记重建；
 * - 可摘除：`removeInjectedTree()` / `restoreContainerFlex()` **精确还原原始 inline style
 *   字符串**（含 order / display / 原始 padding），不是粗暴清空；
 * - 独立属性 `data-pluma-comment-tree*` + 类名族 `pluma-comment-tree-*`，
 *   与 IP 属地 `data-pluma-comment-ip` 严格隔离；
 * - CSS 变量设 host、本 shadow 内引用，不穿透 shadow 边界；
 * - 连接线只在 `overlay.ts` 的单个 SVG 里；本文件不生成任何 legacy 线节点。
 */

import {
  BODY_GUTTER_PAD,
  CONTEXT_CLASS,
  CONTEXT_HIGHLIGHT_CLASS,
  CONTEXT_STYLE_ATTR,
  DARK_LINE_COLOR,
  indentForDepth,
  LIGHT_LINE_COLOR,
  VIEW_MORE_ORDER,
} from './layout';

/** 注入标记：host 上的属性（幂等判据 + 可观测） */
export const TREE_MARK_ATTR = 'data-pluma-comment-tree';
/** 注入标记值 */
export const TREE_MARK_VALUE = '1';
/** 注入节点的统一前缀类名 */
export const TREE_CLASS = 'pluma-comment-tree';
/** host 原始 style 字符串的备份属性（含 order 的精确还原） */
const PREV_STYLE_ATTR = 'data-pluma-comment-tree-prev-style';
/** `#body` 原始 padding-right 的备份属性 */
const PREV_BODY_PADDING_ATTR = 'data-pluma-comment-tree-prev-body-padding';
/** `#expander-contents` 原始 inline style 字符串的备份属性 */
export const PREV_CONTENTS_STYLE_ATTR = 'data-pluma-comment-tree-prev-contents-style';
/** B站 原生 `#view-more` 原始 inline style 字符串的备份属性 */
export const PREV_VIEW_MORE_STYLE_ATTR = 'data-pluma-comment-tree-prev-view-more-style';
/**
 * B站 原生 `#expander-footer` 原始 inline `order` 值的备份属性。
 *
 * 真机 A/B 证据：footer 才是 `#expander-contents` 的 flex 直接子元素，
 * `#view-more` 只是它的后代；给后代写 order 不生效，分页/收起栏会被挤进子树中间。
 * 只备份 order 一个属性（不是整个 style 字符串），避免覆盖 B站 运行中写入的其它内联样式。
 */
export const PREV_FOOTER_ORDER_ATTR = 'data-pluma-comment-tree-prev-footer-order';
/** 上一版遗留属性（升级时一并清掉，避免关开关后有残留） */
const LEGACY_BODY_POSITION_ATTR = 'data-pluma-comment-tree-prev-position';
/** B站 夜间模式 class（宿主真机可能落在 html 或 body 上） */
const NIGHT_MODE_CLASS = 'night-mode';

/**
 * 当前页面是否处于夜间主题。
 *
 * B站 真机标记不唯一：实测浅色页 `html.className=''`、
 * `body.className='pluma-clean-mode-hide win'`，主题落在 cookie `theme_style=light`
 * 与 localStorage `margin:skin=light`；夜间切换脚本写 `theme_style=dark` + `margin:skin=dark`
 * 后根元素会带 `night-mode`（不同版本也可能落在 body / data-theme）。
 * 按「DOM class → data-theme → cookie / storage」顺序判定，任一命中即视为夜间。
 *
 * ⚠️ 本函数**只读**：绝不写 cookie / storage / class，绝不锁深色主题。
 *
 * @returns 夜间主题 true；浅色 / 拿不到标记 false
 */
export function isNightTheme(): boolean {
  const html = document.documentElement;
  const body = document.body;
  if (html.classList.contains(NIGHT_MODE_CLASS) || body?.classList.contains(NIGHT_MODE_CLASS)) {
    return true;
  }
  const attrTheme = [html.getAttribute('data-theme'), body?.getAttribute('data-theme')]
    .filter((value): value is string => typeof value === 'string' && value.length > 0)
    .some((value) => /^(dark|night)$/i.test(value.trim()));
  if (attrTheme) return true;
  try {
    // 真机切主题可能留下多个 theme_style（浅/深并存），显式 light skin 优先：
    // 否则浅色页被陈旧 dark cookie 误判为夜间，线色又变成"看不见"。
    const skin = localStorage.getItem('margin:skin');
    if (skin === 'light') return false;
    if (skin === 'dark') return true;
    const darkCookie = document.cookie
      .split(';')
      .some((part) => /^\s*theme_style\s*=\s*(dark|night)\s*$/i.test(part));
    return darkCookie;
  } catch {
    // 隐私模式 / 无 cookie 权限：退到 DOM 判据，不抛到页面
    return false;
  }
}

/**
 * 当前主题下的连接线色（**唯一入口**，overlay 直接调用它）。
 *
 * 每次 reflow / 每次重画调用一次：切换主题后的下一轮重画自动换色。
 * R3 保持 R2 低对比度背景纹理，不新增第二套「操作色」。
 */
export function resolveLineColor(): string {
  return isNightTheme() ? DARK_LINE_COLOR : LIGHT_LINE_COLOR;
}

/** 取回复的 shadow root（B站 用 open shadow） */
export function getReplyShadow(replyEl: Element): ShadowRoot | null {
  return replyEl.shadowRoot ?? null;
}

/**
 * 取 `bili-comment-replies-renderer` shadow 里的 `div#expander-contents`
 * （所有回复平铺在这里，R3 给它注入 flex column + order 视觉重排）。
 */
export function getReplyContents(repliesEl: Element): HTMLElement | null {
  const node = repliesEl.shadowRoot?.querySelector('#expander-contents') ?? null;
  return node instanceof HTMLElement ? node : null;
}

/** 取 reply shadow 里的 `div#body`（正文容器， padding-right 在这里生效） */
export function getReplyBody(replyEl: Element): HTMLElement | null {
  const node = replyEl.shadowRoot?.querySelector('div#body') ?? null;
  return node instanceof HTMLElement ? node : null;
}

/**
 * 在一个 shadow 里找头像的**可量几何**锚点。
 *
 * B站 真机楼中楼 `bili-comment-reply-renderer`：`a#user-avatar > img`（img 直接在 a 下）。
 * 按「直接 img → bili-avatar 元素 → a 链接」三级退化；拿不到返回 null。
 *
 * @param scope 组件 shadowRoot（只在本 shadow 里找，不误取后代回复的头像）
 * @returns 可量几何的元素；拿不到返回 `null`
 */
function avatarAnchorIn(scope: ShadowRoot | null): HTMLElement | null {
  const link = scope?.querySelector('a#user-avatar') ?? null;
  if (link === null) return null;
  const directImg = link.querySelector('img');
  if (directImg instanceof HTMLElement) return directImg;
  const biliAvatar = link.querySelector('bili-avatar');
  if (biliAvatar instanceof HTMLElement) return biliAvatar;
  return link instanceof HTMLElement ? link : null;
}

/** 取楼中楼头像的可量锚点（overlay 测量肘线终点用） */
export function getReplyAvatar(replyEl: Element): HTMLElement | null {
  return avatarAnchorIn(getReplyShadow(replyEl));
}

/** 清掉上一版遗留的逐行连线节点（升级 / 重渲染自愈时调用） */
function clearLegacyLines(body: HTMLElement): void {
  body
    .querySelectorAll(
      `.${TREE_CLASS}-rail, .${TREE_CLASS}-elbow, .${TREE_CLASS}-continue, ` +
        `.${TREE_CLASS}-root-connector`,
    )
    .forEach((node) => node.remove());
}

/** 备份 inline style 字符串（幂等：已有备份时不覆盖，防 B站 重渲染冲掉原始值） */
function backupStyle(el: Element, attr: string): void {
  if (!el.hasAttribute(attr)) el.setAttribute(attr, el.getAttribute('style') ?? '');
}

/** 精确还原 inline style 字符串并清掉备份属性 */
function restoreStyle(el: Element, attr: string): boolean {
  if (!el.hasAttribute(attr)) return false;
  const previous = el.getAttribute(attr) ?? '';
  if (previous === '') el.removeAttribute('style');
  else el.setAttribute('style', previous);
  el.removeAttribute(attr);
  return true;
}

/** 备份单个 inline `order` 值（幂等：已有备份时不覆盖，真机可能重渲染） */
function backupOrder(el: Element, attr: string): void {
  if (!el.hasAttribute(attr)) el.setAttribute(attr, (el as HTMLElement).style.order);
}

/** 精确还原单个 inline `order` 值；原本没有则清空该属性 */
function restoreOrder(el: Element, attr: string): boolean {
  if (!el.hasAttribute(attr)) return false;
  (el as HTMLElement).style.order = el.getAttribute(attr) ?? '';
  el.removeAttribute(attr);
  return true;
}

/**
 * 幂等地注入 / 更新一行的**缩进样式**。
 *
 * - 首次：保存原始 inline style 字符串与 `#body` 原 padding，设 marker；
 * - 每次调用都重算 host `margin-left`：只读 GET 返回后层级会变（浅层 → 完整层级），
 *   必须能原地更新；`#body` padding 恒为固定 8px，不参与层级计算；
 * - B站 重渲染冲掉节点但 marker 还在时：只补样式，**不覆盖原始备份**。
 *
 * `style.order` 由 `injectOrder()` 单独注入，调用方须在本函数之后调用它
 * （这样原始 style 备份里不会混入 order）。
 *
 * @param replyEl     `bili-comment-reply-renderer` 元素
 * @param depth       core 算出的**完整链** depth（主评论 0、一级子 1；仅供诊断）
 * @param layoutDepth 当前页可见父链层级；**缩进只认它**，缺省时退化为 `depth`
 * @returns 是否**新**注入（false = 之前已有，本次只更新）
 */
export function ensureInjectedTree(
  replyEl: Element,
  depth: number,
  layoutDepth: number = depth,
): boolean {
  const body = getReplyBody(replyEl);
  if (body === null) return false;
  if (getReplyShadow(replyEl) === null) return false;

  const isNew = !hasInjectedTree(replyEl);
  backupStyle(replyEl, PREV_STYLE_ATTR);
  if (!body.hasAttribute(PREV_BODY_PADDING_ATTR)) {
    body.setAttribute(PREV_BODY_PADDING_ATTR, body.style.paddingRight);
  }

  // 缩进：flex item 下用 margin-left 推挤布局，内容盒自动收缩 indent，右边缘不越界；
  // position:relative 保留，仅为 overlay 连线提供坐标基准（不是位移手段）。
  // CSS 变量设在 host 上，只在本 shadow 内引用，不试图穿透 shadow 边界。
  // #body 只留一个固定 8px 防压线 —— 绝不再把 indent 写进 padding-right 二次收窄正文。
  // 跨页父只是一条引用，不是本页可见父：缩进必须用 layoutDepth，否则会多出 24px/级。
  // depth 仍写入诊断变量，便于 QA 区分「完整链深度」与「可见布局深度」。
  const visibleDepth =
    Number.isFinite(layoutDepth) && layoutDepth > 0 ? Math.trunc(layoutDepth) : 0;
  const indent = indentForDepth(visibleDepth);
  const hostStyle = (replyEl as HTMLElement).style;
  hostStyle.position = 'relative';
  hostStyle.marginLeft = `${indent}px`;
  hostStyle.setProperty('--pluma-tree-depth', String(visibleDepth));
  hostStyle.setProperty('--pluma-tree-source-depth', String(depth));
  hostStyle.setProperty('--pluma-tree-indent', `${indent}px`);
  body.style.paddingRight = `${BODY_GUTTER_PAD}px`;

  // 上一版遗留的逐行线：清掉，不让它和新覆盖层叠加。
  clearLegacyLines(body);

  if (isNew) replyEl.setAttribute(TREE_MARK_ATTR, TREE_MARK_VALUE);
  return isNew;
}

/**
 * R3 视觉重排：把 DFS 序号写进 host 的 `style.order`（**只改视觉序，不动 DOM**）。
 *
 * 非法序号静默退化为 0；不会抛到页面。原始 style 仍由 `PREV_STYLE_ATTR` 备份，
 * 关开关时 `removeInjectedTree()` 连同 order 一起精确还原。
 *
 * @param replyEl 一条回复 host
 * @param dfsIndex `ReplyTreeNode.dfsIndex`
 */
export function injectOrder(replyEl: Element, dfsIndex: number): void {
  backupStyle(replyEl, PREV_STYLE_ATTR);
  const order = Number.isFinite(dfsIndex) && dfsIndex >= 0 ? Math.trunc(dfsIndex) : 0;
  (replyEl as HTMLElement).style.order = String(order);
}

/**
 * R3 视觉重排：让 `div#expander-contents` 成为纵向 flex 容器，使 `order` 生效；
 * 原生分页/收起栏 `#expander-footer` 保持末尾。
 *
 * flex column + align-items:stretch 与 B站 原 `display:block` 视觉等价；
 * 不移动 / 不替换任何 reply 节点，不改 B站 事件 / 分页 / 原生收起。
 *
 * ⚠️ QA A/B 实证：`#view-more` 是 `#expander-footer` 的后代（展开后还可能被替换成
 * pagination 而消失），给后代写 order 不生效；真正参与 flex 排序的是 footer 本身。
 * 这里两者都设：footer 为准，#view-more 保留兼容（收起态存在时一并置末尾）。
 *
 * @param contents `div#expander-contents`
 * @returns 是否首次注入（已有备份时只刷新样式，返回 false）
 */
export function setContainerFlex(contents: Element): boolean {
  const isNew = !contents.hasAttribute(PREV_CONTENTS_STYLE_ATTR);
  backupStyle(contents, PREV_CONTENTS_STYLE_ATTR);
  const style = (contents as HTMLElement).style;
  style.display = 'flex';
  style.flexDirection = 'column';
  style.alignItems = 'stretch';

  // 真正的 flex 直接子元素：分页 /「共N条回复，点击查看」/ 收起 所在栏。
  const footer = contents.querySelector('#expander-footer');
  if (footer !== null) {
    backupOrder(footer, PREV_FOOTER_ORDER_ATTR);
    (footer as HTMLElement).style.order = String(VIEW_MORE_ORDER);
  }

  const viewMore = contents.querySelector('#view-more');
  if (viewMore !== null) {
    backupStyle(viewMore, PREV_VIEW_MORE_STYLE_ATTR);
    (viewMore as HTMLElement).style.order = String(VIEW_MORE_ORDER);
  }
  return isNew;
}

/**
 * 关开关 / dispose 时精确还原容器、`#expander-footer` 与 `#view-more` 的原始样式。
 *
 * @returns 是否真的还原了容器样式（未注入过时 false，幂等无副作用）
 */
export function restoreContainerFlex(contents: Element): boolean {
  const footer = contents.querySelector('#expander-footer');
  if (footer !== null) restoreOrder(footer, PREV_FOOTER_ORDER_ATTR);
  const viewMore = contents.querySelector('#view-more');
  if (viewMore !== null) restoreStyle(viewMore, PREV_VIEW_MORE_STYLE_ATTR);
  return restoreStyle(contents, PREV_CONTENTS_STYLE_ATTR);
}

/** 折叠时隐藏一行（A 方案下扩展不再调用，保留给「关开关」时恢复 B站 原样） */
export function setHidden(replyEl: Element, hidden: boolean): void {
  (replyEl as HTMLElement).style.display = hidden ? 'none' : '';
}

/** 本行是否已注入过树样式 */
export function hasInjectedTree(replyEl: Element): boolean {
  return replyEl.getAttribute(TREE_MARK_ATTR) === TREE_MARK_VALUE;
}

/**
 * 摘除本行的所有注入，还原原样（开关关掉 / dispose 时调用）。
 *
 * 原始 inline style 字符串里包含 B站 自己的值和 R3 注入的 `order`，
 * 这里一次性还原，而不是"把注入过的属性清空"（那会误删 B站 自己的值）。
 *
 * @returns 是否真的摘掉了一个注入（未注入过时返回 false，幂等无副作用）
 */
export function removeInjectedTree(replyEl: Element): boolean {
  if (!hasInjectedTree(replyEl)) return false;

  const shadow = getReplyShadow(replyEl);
  if (shadow !== null) {
    shadow
      .querySelectorAll(
        `.${TREE_CLASS}-rail, .${TREE_CLASS}-elbow, ` +
          `.${TREE_CLASS}-continue, .${TREE_CLASS}-root-connector`,
      )
      .forEach((node) => node.remove());
    // ADR 0051：上下文卡片是本 reply 的内部装饰，关开关 / dispose 时随树一起精确摘除。
    // 这里按类族直接摘节点（不 import context-dom，避免模块间反向依赖）。
    shadow.querySelectorAll(`.${CONTEXT_CLASS}, style[${CONTEXT_STYLE_ATTR}]`).forEach((node) => {
      node.remove();
    });
    replyEl.classList.remove(CONTEXT_HIGHLIGHT_CLASS);
  }

  const body = getReplyBody(replyEl);
  if (body !== null) {
    if (body.hasAttribute(PREV_BODY_PADDING_ATTR)) {
      body.style.paddingRight = body.getAttribute(PREV_BODY_PADDING_ATTR) ?? '';
      body.removeAttribute(PREV_BODY_PADDING_ATTR);
    }
    body.removeAttribute(LEGACY_BODY_POSITION_ATTR);
  }

  restoreStyle(replyEl, PREV_STYLE_ATTR);
  replyEl.removeAttribute(TREE_MARK_ATTR);
  return true;
}
