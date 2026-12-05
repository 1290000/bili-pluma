/**
 * 评论 IP 属地 —— **DOM 注入助手**（纯 DOM，可在 jsdom 单测）。
 *
 * ## 为什么单独拆出来
 *
 * 注入要做三件容易写错的事，而它们全是 DOM 操作、都能在 jsdom 里精确断言：
 *   1. **进 open shadowRoot** 找 `bili-comment-action-buttons-renderer`（评论操作行）；
 *   2. 在它的 shadow 里找 `#pubdate`（时间），把属地插在**时间之后、点赞之前**；
 *   3. **幂等**（同一操作行只插一次）与**可移除**（开关关掉要能摘干净）。
 *
 * 拆分后 `observe.ts` 只管「什么时候对哪个元素调用」，注入细节留在这里。
 *
 * ## 只用 `textContent`
 *
 * 项目硬纪律：页内注入只用 `textContent`，**绝不用 `innerHTML`**（见 `dom.ts` 文件头）。
 * 这里 `span.textContent = text` 是唯一写入方式，属地是纯文本，不含任何标记。
 */

/** 注入节点的类名（也是「是否已注入」的判据） */
const IP_CLASS = 'pluma-comment-ip';

/**
 * 取评论元素 shadow 里的操作行渲染器。
 *
 * @param commentEl `bili-comment-renderer` / `bili-comment-reply-renderer` 元素
 * @returns 操作行元素；shadow 未就绪或结构变化时为 `null`
 */
export function getActionButtons(commentEl: Element): Element | null {
  return commentEl.shadowRoot?.querySelector('bili-comment-action-buttons-renderer') ?? null;
}

/**
 * 取操作行 shadow 里的时间节点 `#pubdate`（插入锚点）。
 *
 * @returns `#pubdate` 元素；拿不到时 `null`（调用方据此静默不插）
 */
export function getPubdate(ab: Element): HTMLElement | null {
  const node = ab.shadowRoot?.querySelector('#pubdate') ?? null;
  return node instanceof HTMLElement ? node : null;
}

/**
 * 这条评论的操作行里**是否已经注入过**属地。
 *
 * @returns 已有 `.pluma-comment-ip` 时为 `true`
 */
export function hasInjected(ab: Element): boolean {
  return ab.shadowRoot?.querySelector(`.${IP_CLASS}`) != null;
}

/**
 * 幂等地把属地插到「时间之后、点赞之前」。
 *
 * - **已注入 → 返回 `false`**（不重复插）；
 * - **拿不到 `#pubdate` → 返回 `false`**（不抛错、不插到错误位置）；
 * - 成功插入 → 返回 `true`。
 *
 * 内联样式对齐 `#pubdate` 实测值（`font-size:13px;color:#9499A0;line-height:19.5px`），
 * 但 `font-size` / `line-height` 用 `inherit` —— 让属地跟随时间节点的实际字号/行高，
 * 比写死 13px 更能适应 B站 以后调整（颜色仍写死 `#9499A0`，与实测一致）。
 *
 * @param ab   操作行元素（`bili-comment-action-buttons-renderer`）
 * @param text 要显示的属地文本（已由 `core.ts` 清洗）
 * @returns 是否真的插入了
 */
export function ensureInjected(ab: Element, text: string): boolean {
  if (hasInjected(ab)) return false;

  const pubdate = getPubdate(ab);
  if (pubdate === null) return false;

  const span = document.createElement('span');
  span.className = IP_CLASS;
  span.textContent = text;
  span.style.cssText =
    'font-size:inherit;color:#9499A0;line-height:inherit;' +
    'margin-left:8px;white-space:nowrap;user-select:none;';

  // 插在 `#pubdate` 之后（`insertAdjacentElement` 要求 pubdate 有父节点 —— shadow 内必然有）
  pubdate.insertAdjacentElement('afterend', span);
  return true;
}

/**
 * 移除该操作行里注入的属地节点（开关关掉时用）。
 *
 * @returns 是否真的移除了一个节点
 */
export function removeInjected(ab: Element): boolean {
  const span = ab.shadowRoot?.querySelector(`.${IP_CLASS}`) ?? null;
  if (span === null) return false;
  span.remove();
  return true;
}
