/**
 * 面板内 Preact 子树的挂载 / 卸载（B-lite T03「美化 Tab 试点」，ADR 0056 §6.2）。
 *
 * 为什么单独一个文件：面板其余部分仍是原生 DOM（6 Tab 分期迁移，见 ADR 0056 §6.3），
 * 试点子树需要清晰的挂载点与卸载出口：
 * - `mountPreactTab(container, vnode)`：`render(vnode, container)`；同一容器重复调用 =
 *   Preact 复用实例、原地 diff（滑块拖动 / 开关切换不重建 DOM）；
 * - `unmountPreactTab(container)`：`render(null, container)` —— **幂等**，卸载后容器
 *   `childElementCount === 0`（切 Tab 往返不泄漏）。
 */

import { render } from 'preact';
import type { ComponentChildren } from 'preact';

/** 把 Preact 子树挂载 / 重渲染到容器（同一容器重复调用 = 原地 diff） */
export function mountPreactTab(container: Element, vnode: ComponentChildren): void {
  render(vnode, container);
}

/** 卸载容器内的 Preact 子树（`render(null)`；对未挂载容器调用无害，幂等） */
export function unmountPreactTab(container: Element): void {
  render(null, container);
}
