/**
 * 树状楼中楼 —— **跨分页父节点上下文卡片**（跑在 reply 的 open shadow 内）。
 *
 * ## 它做什么（一句话）
 *
 * 在 `bili-comment-reply-renderer` 的 shadow 里、`div#body` **之前**放一个轻量装饰块，
 * 说明"这条回复的真实父不在本页"；父信息取不到时只渲染一行文本。
 * 它不是 `#expander-contents` 的 flex item，不会被当成真实评论节点，随
 * `style.order` / `margin-left` 一起走，随 `removeInjectedTree()` 精确摘除。
 *
 * ## 纪律（ADR 0051 §三 / §5.3）
 *
 * - 独立类族 `pluma-comment-tree-context-*`，**无完整卡片边框 / 背景 / 操作栏**；
 *   `missing-parent` 无按钮、无头像、无引导线；
 * - 只用 `createElement` + `textContent` / `setAttribute`，**绝不 innerHTML**；
 * - CSS `<style>` 注入本 reply shadow（CSS 变量不穿透 shadow），主题判定只读且
 *   复用 `resolveLineColor()` —— 绝不写 cookie / storage / class，绝不锁深色；
 * - 幂等：同状态同内容不重建；`removeContextCard()` 可反复调用；
 * - 一切 DOM 操作 try/catch 由调用方兜底，本模块自身不抛错。
 */

import { getReplyBody, getReplyShadow, resolveLineColor } from './inject-dom';
import {
  CONTEXT_CLASS,
  CONTEXT_HIGHLIGHT_CLASS,
  CONTEXT_HIGHLIGHT_MS,
  CONTEXT_HINT_MS,
  CONTEXT_STYLE_ATTR,
} from './layout';
import type { ParentContext } from './resolve-parent';

/** 卡片状态标记（QA 探针：data-pluma-ctx-state） */
export const CONTEXT_STATE_ATTR = 'data-pluma-ctx-state';
/** 卡片父 id 标记（诊断 / 反例验证用；不回写拓扑） */
export const CONTEXT_PARENT_ATTR = 'data-pluma-ctx-parent';
/** 卡片来源页标记（同时供跳转按钮读取，避免闭包里塞状态） */
export const CONTEXT_PAGE_ATTR = 'data-pluma-ctx-page';
/** 卡片内容签名：同状态同内容不重建 DOM */
const SIGNATURE_ATTR = 'data-pluma-ctx-signature';
/** 卡片幂等标记 */
const CARD_MARK_ATTR = 'data-pluma-ctx-card';

/** 卡片内点击回调（按 card 元素存，避免重复绑定监听器） */
const jumpCallbacks = new WeakMap<HTMLElement, (page: number) => void>();
/** 高亮定时器（按 reply host 存） */
const highlightTimers = new WeakMap<Element, ReturnType<typeof setTimeout>>();
/** 轻提示定时器（按 card 存） */
const hintTimers = new WeakMap<HTMLElement, ReturnType<typeof setTimeout>>();

/**
 * 卡片样式文本（本 shadow 内生效，含到下方 `#body` 的单段短竖线伪元素）。
 *
 * 线色来自 `resolveLineColor()` 唯一入口（浅 `#5C5F66` / 深 `rgba(...,.20)`），
 * 每次确保卡片时重算一次 → 切主题后下一轮 reflow 自动换色；本函数只读主题。
 */
function buildContextCss(color: string): string {
  const c = CONTEXT_CLASS;
  return [
    `:host { --pluma-ctx-line: ${color}; }`,
    `.${c} {`,
    '  position:relative; box-sizing:border-box;',
    '  display:flex; flex-wrap:wrap; align-items:center; gap:2px 8px;',
    '  margin:4px 0 0; padding:2px 0 2px 4px;',
    '  border-left:1px solid var(--pluma-ctx-line);',
    '  font-size:12px; line-height:1.5; letter-spacing:0;',
    '  color:var(--pluma-ctx-line); opacity:.86;',
    '}',
    `.${c}::before {`,
    "  content:''; position:absolute; left:-1px; bottom:-8px;",
    '  width:1px; height:8px; background:var(--pluma-ctx-line);',
    '}',
    `.${c}-avatar { width:18px; height:18px; border-radius:50%; object-fit:cover; flex:0 0 auto; }`,
    `.${c}-label { opacity:.72; }`,
    `.${c}-name { font-weight:500; }`,
    `.${c}-page { opacity:.62; }`,
    `.${c}-excerpt {`,
    '  flex:1 1 100%; min-width:0;',
    '  white-space:nowrap; overflow:hidden; text-overflow:ellipsis;',
    '  opacity:.72;',
    '}',
    `.${c}-jump {`,
    '  appearance:none; border:0; background:transparent; padding:0;',
    '  font:inherit; color:inherit; text-decoration:underline; cursor:pointer;',
    '}',
    `.${c}-jump:hover { opacity:.7; }`,
    `.${c}-hint { flex:1 1 100%; opacity:.72; }`,
    /* missing-parent：只一行文本，无按钮 / 头像 / 引导线 / 伪元素 */
    `.${c}[${CONTEXT_STATE_ATTR}="missing-parent"] { border-left:0; padding-left:0; display:block; }`,
    `.${c}[${CONTEXT_STATE_ATTR}="missing-parent"]::before { display:none; }`,
    `:host(.${CONTEXT_HIGHLIGHT_CLASS}) #body {`,
    '  background:rgba(255, 214, 64, .18);',
    '  box-shadow:inset 0 0 0 1px var(--pluma-ctx-line);',
    '  border-radius:2px; transition:background .18s ease-out;',
    '}',
  ].join('\n');
}

/**
 * 确保本 shadow 内有一份卡片样式（一份，不重复注入）。
 *
 * 只在需要卡片 / 高亮时调用：normal 状态的回复不会多出一个 `<style>` 节点。
 *
 * @param replyEl reply host
 * @returns `<style>` 元素；拿不到 shadow 时返回 null
 */
function ensureContextStyle(replyEl: Element): HTMLStyleElement | null {
  const shadow = getReplyShadow(replyEl);
  if (shadow === null) return null;
  let style = shadow.querySelector<HTMLStyleElement>(`style[${CONTEXT_STYLE_ATTR}]`);
  if (!(style instanceof HTMLStyleElement)) {
    style = replyEl.ownerDocument.createElement('style');
    style.setAttribute(CONTEXT_STYLE_ATTR, '1');
    shadow.insertBefore(style, shadow.firstChild);
  }
  const css = buildContextCss(resolveLineColor());
  if (style.textContent !== css) style.textContent = css;
  return style;
}

/**
 * 卡片内唯一的 click 委托：只认本卡片的「查看原评论」按钮。
 *
 * 页码从卡片属性读（不是闭包），确保 reflow 重建内容后回调仍是同一个监听器。
 */
function onCardClick(event: Event): void {
  const card = event.currentTarget;
  if (!(card instanceof HTMLElement)) return;
  const target = event.target;
  if (!(target instanceof Element)) return;
  const button = target.closest(`.${CONTEXT_CLASS}-jump`);
  if (button === null || !card.contains(button)) return;
  const page = Number(card.getAttribute(CONTEXT_PAGE_ATTR));
  if (!Number.isFinite(page) || page <= 0) return;
  jumpCallbacks.get(card)?.(Math.trunc(page));
}

/** 造一个 span（textContent，绝不 innerHTML） */
function textSpan(doc: Document, className: string, text: string): HTMLSpanElement {
  const el = doc.createElement('span');
  el.className = className;
  el.textContent = text;
  return el;
}

/**
 * 按上下文构造卡片子节点。
 *
 * `external-parent`：头像（可取时）/ `回复` / `@用户名` / `来自第N页` / 摘要 / 查看原评论；
 * `missing-parent`：只有一行 `回复 @X` 或 `未知回复对象`。
 */
function buildCardChildren(ctx: ParentContext, doc: Document): HTMLElement[] {
  if (ctx.state === 'missing-parent') {
    const line = doc.createElement('div');
    line.className = `${CONTEXT_CLASS}-missing`;
    line.textContent =
      ctx.mentionOnly && ctx.uname !== null ? `回复 @${ctx.uname}` : '未知回复对象';
    return [line];
  }

  const nodes: HTMLElement[] = [];
  if (ctx.avatarUrl !== null) {
    const img = doc.createElement('img');
    img.className = `${CONTEXT_CLASS}-avatar`;
    img.setAttribute('alt', '');
    img.setAttribute('src', ctx.avatarUrl);
    nodes.push(img);
  }
  const main = doc.createElement('div');
  main.className = `${CONTEXT_CLASS}-main`;
  main.appendChild(textSpan(doc, `${CONTEXT_CLASS}-label`, '回复'));
  if (ctx.uname !== null) main.appendChild(textSpan(doc, `${CONTEXT_CLASS}-name`, `@${ctx.uname}`));
  if (ctx.sourcePage !== null) {
    main.appendChild(textSpan(doc, `${CONTEXT_CLASS}-page`, `来自第 ${ctx.sourcePage} 页`));
  }
  nodes.push(main);

  if (ctx.excerpt !== null && ctx.excerpt !== '') {
    const excerpt = doc.createElement('div');
    excerpt.className = `${CONTEXT_CLASS}-excerpt`;
    excerpt.textContent = ctx.excerpt;
    nodes.push(excerpt);
  }

  const jump = doc.createElement('button');
  jump.className = `${CONTEXT_CLASS}-jump`;
  jump.setAttribute('type', 'button');
  jump.textContent = '查看原评论';
  nodes.push(jump);
  return nodes;
}

/** 卡片内容签名：状态 / 父 / 页 / 名字 / 摘要 / 头像全相同才算幂等 */
function signatureOf(ctx: ParentContext): string {
  return [
    ctx.state,
    ctx.parentId,
    ctx.sourcePage === null ? '' : String(ctx.sourcePage),
    ctx.uname ?? '',
    ctx.avatarUrl ?? '',
    ctx.excerpt ?? '',
    ctx.mentionOnly ? '1' : '0',
  ].join('|');
}

/**
 * 幂等确保一条回复的上下文卡片与展示状态一致。
 *
 * - `normal` / `root`：精确摘掉已有卡片（零卡片零新线）；
 * - `external-parent` / `missing-parent`：插在 `div#body` 之前，作为 reply 内部装饰；
 * - 内容签名不变时不重建 DOM（避免每次 reflow 都换 `<img src>` 造成闪烁）。
 *
 * @param replyEl reply host
 * @param ctx `resolveParentContext()` 的只读输出
 * @param onJump 点击「查看原评论」时回调，参数是目标页码（1 起算）
 * @returns 是否**新建**了卡片节点
 */
export function ensureContextCard(
  replyEl: Element,
  ctx: ParentContext,
  onJump: (page: number) => void,
): boolean {
  if (ctx.state === 'normal' || ctx.state === 'root') {
    removeContextCard(replyEl);
    return false;
  }
  const shadow = getReplyShadow(replyEl);
  const body = getReplyBody(replyEl);
  if (shadow === null || body === null) return false;
  ensureContextStyle(replyEl);

  let card = shadow.querySelector(`.${CONTEXT_CLASS}`);
  const isNew = !(card instanceof HTMLElement);
  if (isNew) {
    card = replyEl.ownerDocument.createElement('div');
    card.className = CONTEXT_CLASS;
    card.setAttribute(CARD_MARK_ATTR, '1');
    card.addEventListener('click', onCardClick);
    shadow.insertBefore(card, body);
  }
  const el = card as HTMLElement;

  el.setAttribute(CONTEXT_STATE_ATTR, ctx.state);
  el.setAttribute(CONTEXT_PARENT_ATTR, ctx.parentId);
  if (ctx.sourcePage !== null) el.setAttribute(CONTEXT_PAGE_ATTR, String(ctx.sourcePage));
  else el.removeAttribute(CONTEXT_PAGE_ATTR);
  jumpCallbacks.set(el, onJump);

  const signature = signatureOf(ctx);
  if (el.getAttribute(SIGNATURE_ATTR) !== signature) {
    el.replaceChildren(...buildCardChildren(ctx, replyEl.ownerDocument));
    el.setAttribute(SIGNATURE_ATTR, signature);
  }
  return isNew;
}

/**
 * 摘掉一条回复的卡片、样式、提示与高亮（关开关 / dispose 时随 `removeInjectedTree` 调用）。
 *
 * @returns 是否真的摘掉了一个卡片节点（幂等）
 */
export function removeContextCard(replyEl: Element): boolean {
  const shadow = getReplyShadow(replyEl);
  if (shadow === null) return false;
  let removed = false;
  shadow.querySelectorAll(`.${CONTEXT_CLASS}`).forEach((node) => {
    const timer = hintTimers.get(node as HTMLElement);
    if (timer !== undefined) clearTimeout(timer);
    hintTimers.delete(node as HTMLElement);
    jumpCallbacks.delete(node as HTMLElement);
    node.remove();
    removed = true;
  });
  shadow.querySelectorAll(`style[${CONTEXT_STYLE_ATTR}]`).forEach((node) => node.remove());

  const timer = highlightTimers.get(replyEl);
  if (timer !== undefined) clearTimeout(timer);
  highlightTimers.delete(replyEl);
  replyEl.classList.remove(CONTEXT_HIGHLIGHT_CLASS);
  return removed;
}

/**
 * 定位成功后高亮目标回复 1.5s（class + shadow 内 CSS，不改 B站 任何主题状态）。
 *
 * 即便目标回复没有上下文卡片（`normal` 状态），也会按需注入一份样式，
 * 保证高亮可见；到期自动移除 class。
 */
export function highlightReply(replyEl: Element): void {
  ensureContextStyle(replyEl);
  replyEl.classList.add(CONTEXT_HIGHLIGHT_CLASS);
  const previous = highlightTimers.get(replyEl);
  if (previous !== undefined) clearTimeout(previous);
  const timer = setTimeout(() => {
    replyEl.classList.remove(CONTEXT_HIGHLIGHT_CLASS);
    highlightTimers.delete(replyEl);
  }, CONTEXT_HIGHLIGHT_MS);
  highlightTimers.set(replyEl, timer);
}

/**
 * 定位失败时的轻提示：写在卡片内一行文本，到时自动消失。
 *
 * 不弹全局 toast、不改展开态、不强行跳转；没有卡片时静默返回。
 */
export function showContextHint(replyEl: Element, message: string): void {
  const shadow = getReplyShadow(replyEl);
  const card = shadow?.querySelector(`.${CONTEXT_CLASS}`);
  if (!(card instanceof HTMLElement)) return;
  let hint = card.querySelector(`.${CONTEXT_CLASS}-hint`);
  if (!(hint instanceof HTMLElement)) {
    hint = replyEl.ownerDocument.createElement('div');
    hint.className = `${CONTEXT_CLASS}-hint`;
    card.appendChild(hint);
  }
  hint.textContent = message;
  const previous = hintTimers.get(card);
  if (previous !== undefined) clearTimeout(previous);
  hintTimers.set(
    card,
    setTimeout(() => {
      hint?.remove();
      hintTimers.delete(card);
    }, CONTEXT_HINT_MS),
  );
}
