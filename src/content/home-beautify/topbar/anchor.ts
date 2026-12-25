/**
 * 顶栏弹层（`.pt-hoverpop` / `.pt-popover`）水平锚定（纯几何，不改 DOM）。
 *
 * 口径：弹窗**尽量水平居中于触发按钮**，上下沿 `top: calc(100% + 8px)` 紧贴按钮下方；
 * 仅当弹窗比按钮到视口边缘的距离更宽、居中会溢出时，才 clamp 到 `[8, 视口宽 − 弹窗宽 − 8]`
 * （左右两侧实在放不下的入口）。
 *
 * 坐标换算：宿主为补偿 B站页面缩放设了 `zoom`（实测 1/1.1），`getBoundingClientRect()`
 * 返回缩放后的物理像素，而 `style.left` 是宿主内部逻辑像素 → 用 `offsetWidth / rect.width`
 * 把物理坐标归一到逻辑坐标系，避免右侧入口弹窗偏左 ~9%。
 */
export function computeAnchoredLeft(
  nav: HTMLElement,
  trigger: HTMLElement,
  pop: HTMLElement,
  fallbackWidth = 320,
): number {
  const navRect = nav.getBoundingClientRect();
  if (!(navRect.width > 0)) return 8;
  const scale = nav.offsetWidth > 0 ? nav.offsetWidth / navRect.width : 1;
  const navLeft = navRect.left * scale;
  const trigRect = trigger.getBoundingClientRect();
  const triggerCenter = ((trigRect.left + trigRect.right) / 2) * scale - navLeft;
  const popRect = pop.getBoundingClientRect();
  const popWidth = (popRect.width > 0 ? popRect.width : pop.offsetWidth || fallbackWidth) * scale;
  // 宿主是 `position:fixed; inset:0`，逻辑宽 = 布局视口宽（clientWidth，不含滚动条）× zoom 补偿系数；
  // 不能用 `innerWidth`（含滚动条，会让右侧弹窗超出窗口边缘约 14px）。
  const view = nav.ownerDocument?.defaultView;
  const clientWidth = nav.ownerDocument?.documentElement?.clientWidth || view?.innerWidth || 0;
  const hostWidth = clientWidth > 0 ? clientWidth * scale : navRect.width * scale;
  const desired = triggerCenter - popWidth / 2;
  const max = Math.max(8, hostWidth - navLeft - popWidth - 8);
  return Math.round(Math.min(Math.max(desired, 8), max));
}
