/**
 * 树状楼中楼 —— **跨分页父节点的内联上下文提示**（跑在 reply 的 open shadow 内）。
 *
 * ## 它做什么（一句话）
 *
 * 在 `bili-comment-reply-renderer` 的 shadow 里、`div#body` **之前**放一行低对比文本，
 * 说明"这条回复的真实父不在本页"；父信息取不到时只渲染一行纯文本。
 * 它不是 `#expander-contents` 的 flex item，不会被当成真实评论节点，随
 * `style.order` / `margin-left` 一起走，随 `removeInjectedTree()` 精确摘除。
 *
 * R4 去卡片化：没有背景盒、边框、阴影、头像、摘要块或按钮外观；整行可点仅用于
 * 保留「点击定位原评论」能力（见 ADR 0051 §八）。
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
 * 内联提示样式文本（本 shadow 内生效）。
 *
 * R4 去卡片化：不再有背景盒、边框、圆角、阴影、头像、摘要块，也不再用伪元素
 * 画短引导线。它只是 `div#body` 上方一行低对比辅助文字，与 B站原生「回复 @X」
 * 的语感一致；摘要哪天真要展示也只是同一行的省略文本，不占独立一行。
 *
 * 线色仍来自 `resolveLineColor()` 唯一入口（浅 `#5C5F66` / 深 `rgba(...,.20)`），
 * 通过 `--pluma-ctx-line` 同源取色、用 `opacity` 降对比；不新增任何颜色常量。
 */
function buildContextCss(color: string): string {
  const c = CONTEXT_CLASS;
  return [
    `:host { --pluma-ctx-line: ${color}; }`,
    `.${c} {`,
    '  box-sizing:border-box; display:flex; flex-wrap:nowrap; align-items:baseline;',
    '  gap:0 4px; margin:2px 0 0; padding:0;',
    '  border:0; background:transparent; box-shadow:none;',
    '  font-size:12px; line-height:1.45; letter-spacing:0;',
    '  color:var(--pluma-ctx-line); opacity:.62;',
    '  white-space:nowrap;',
    '}',
    `.${c}-jump {`,
    '  appearance:none; border:0; background:transparent; padding:0; margin:0;',
    '  font:inherit; color:inherit; text-decoration:none; cursor:pointer;',
    '  flex:0 0 auto; white-space:nowrap;',
    '}',
    `.${c}-jump:hover { text-decoration:underline; opacity:.85; }`,
    `.${c}-hint { flex:1 1 auto; min-width:0; opacity:.72;`,
    '  white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }',
    /* missing-parent：只一行纯文本，无按钮 / 头像 / 摘要 / 伪元素 */
    `.${c}[${CONTEXT_STATE_ATTR}="missing-parent"] { display:block; opacity:.5; }`,
    `:host(.${CONTEXT_HIGHLIGHT_CLASS}) #body {`,
    '  background:rgba(255, 214, 64, .10); transition:background .18s ease-out;',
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
 * 内联提示的唯一 click 委托：整行可点，但只有 `external-parent` 且页码有效才定位。
 *
 * R4 保留「点击上下文定位原评论」能力，同时去掉按钮外观：用户点任意一段辅助文字
 * 都能跳，不必再寻找一个视觉上很重的按钮。页码从行属性读（不是闭包），确保
 * reflow 重建内容后回调仍是同一个监听器。
 */
function onCardClick(event: Event): void {
  const card = event.currentTarget;
  if (!(card instanceof HTMLElement)) return;
  if (card.getAttribute(CONTEXT_STATE_ATTR) !== 'external-parent') return;
  const page = Number(card.getAttribute(CONTEXT_PAGE_ATTR));
  if (!Number.isFinite(page) || page <= 0) return;
  jumpCallbacks.get(card)?.(Math.trunc(page));
}

/**
 * 构造正文上方的单行内联提示。
 *
 * `external-parent`：只显示 `回复 @X · 来自第 N 页`，整行可点；
 * **不显示摘要**——正文本身已带「回复 @X：」前缀，再重复父摘要会抢占主体。
 * `missing-parent`：只有 `回复 @X` 或 `未知回复对象`，无按钮、头像、摘要。
 */
function buildCardChildren(ctx: ParentContext, doc: Document): HTMLElement[] {
  if (ctx.state === 'missing-parent') {
    const line = doc.createElement('div');
    line.className = `${CONTEXT_CLASS}-missing`;
    line.textContent =
      ctx.mentionOnly && ctx.uname !== null ? `回复 @${ctx.uname}` : '未知回复对象';
    return [line];
  }

  const jump = doc.createElement('button');
  jump.className = `${CONTEXT_CLASS}-jump`;
  jump.setAttribute('type', 'button');
  const parts = [ctx.uname !== null ? `回复 @${ctx.uname}` : '回复原评论'];
  if (ctx.sourcePage !== null) parts.push(`来自第 ${ctx.sourcePage} 页`);
  jump.textContent = parts.join(' · ');
  return [jump];
}

/** 内容签名：状态 / 父 / 页 / 名字相同才算幂等（摘要/头像不渲染，不参与签名） */
function signatureOf(ctx: ParentContext): string {
  return [
    ctx.state,
    ctx.parentId,
    ctx.sourcePage === null ? '' : String(ctx.sourcePage),
    ctx.uname ?? '',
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
