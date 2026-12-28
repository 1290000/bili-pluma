/**
 * 页内角标 —— 原生 DOM + Shadow DOM，**不用 Preact**。
 *
 * ## 为什么不用框架
 *
 * 角标只有二十来行 DOM。上框架的收益为零，代价是多一个渲染器和 B站页面
 * 抢同一个 DOM 的可能性。规范（docs/02-ui-spec.md §5）明确要求：
 * 播放器右下角一个 12px 半透明小标记，**不改变原有布局**。
 *
 * ## 为什么必须 Shadow DOM
 *
 * B站的全局样式很激进（`*` 选择器、`!important`、`body` 规则）。
 * 不做隔离的话：我们的样式会漏到页面上，页面的样式也会把角标冲烂。
 *
 * `mode: 'closed'` 是刻意的——页面脚本拿不到 `host.shadowRoot`，
 * 无法篡改我们的角标。代价是我们自己也要持有引用（见 `shadowRef`）。
 *
 * ## CSS 变量不穿透 shadow 边界
 *
 * `tokens.css` 必须**把文本塞进 shadow root 的 `<style>`**，不能靠外部链接。
 * 这也是为什么 `tokens.css` 的根选择器写的是 `:host, :root` 两个。
 */

import { buildBadge, type BadgeContent, type BadgeInput } from './badge-content';
import { bindViewerOcclusion } from '../viewer-occlusion';

/** 角标宿主元素的 id，用于幂等注入与查找 */
const HOST_ID = 'pluma-badge-host';

/** 角标与右侧栏 / 视口边缘的间距（px） */
const BADGE_RIGHT = 16;
const BADGE_GAP = 8;
/** 没有任何避让目标时的默认底距（沿用历史位置） */
const BADGE_DEFAULT_BOTTOM = 96;

/**
 * 下滑后需要避让的右下角浮层（ADR 0075）：
 * - 小窗播放器（B站 下滑后把 `.bpx-player-container` 切到 `data-screen="mini"`，fixed 在右下）；
 * - 右侧悬浮按钮列（`.fixed-sidenav-storage` / 旧版 `.palette-button-wrap`）。
 * 只认 `position: fixed` 且确实有尺寸的节点，避免把普通容器误当障碍物。
 */
const MINI_PLAYER_SELECTOR = [
  '.bpx-player-container[data-screen="mini"]',
  '.bpx-player-container.bpx-state-mini',
  '#bilibili-player.mini-player',
  '.bilibili-player.mini-player',
  '[class*="NanoPlayer_"][class*="Mini"]',
  '[class*="NanoPlayer_"][class*="mini"]',
].join(', ');

const RIGHT_DOCK_SELECTOR = '.fixed-sidenav-storage, .palette-button-wrap, .palette-button-outer';

interface FixedBox {
  top: number;
  left: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

function fixedBoxOf(el: Element | null, viewportW: number, viewportH: number): FixedBox | null {
  if (!el) return null;
  try {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0)
      return null;
    if (cs.position !== 'fixed') return null;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return null;
    if (r.bottom <= 0 || r.top >= viewportH || r.right <= 0 || r.left >= viewportW) return null;
    return r;
  } catch {
    return null;
  }
}

function findMiniPlayerBox(viewportW: number, viewportH: number): FixedBox | null {
  try {
    for (const el of Array.from(document.querySelectorAll(MINI_PLAYER_SELECTOR))) {
      const box = fixedBoxOf(el, viewportW, viewportH);
      if (box && box.width >= 120 && box.height >= 60) return box;
    }
  } catch {
    // 受限环境：忽略
  }
  return null;
}

function findRightDockBox(viewportW: number, viewportH: number): FixedBox | null {
  let topMost: FixedBox | null = null;
  try {
    for (const el of Array.from(document.querySelectorAll(RIGHT_DOCK_SELECTOR))) {
      const box = fixedBoxOf(el, viewportW, viewportH);
      if (!box || box.width < 24 || box.height < 24) continue;
      // 只看右半侧的固定栏（避免误避让左侧固定元素）
      if (box.left < viewportW * 0.5) continue;
      if (!topMost || box.top < topMost.top) topMost = box;
    }
  } catch {
    // 受限环境：忽略
  }
  return topMost;
}

/**
 * 重新计算角标位置（ADR 0075）：
 * - 有右下角浮层（小窗 / 右侧按钮列）时，贴在它们**上方** 8px，绝不重叠；
 * - 小窗可见时角标右缘与小窗右缘对齐，否则对齐页面右侧 16px（与按钮列同右缘）；
 * - 全部不可见时回退历史默认位置 `right:16 / bottom:96`；
 * - 展开详情变高时自动上移，并 clamp 在视口内（顶部留 8px）。
 */
export function updateBadgePosition(): void {
  const host = document.getElementById(HOST_ID);
  if (!host) return;
  const viewportW = document.documentElement.clientWidth || window.innerWidth || 0;
  const viewportH = window.innerHeight || document.documentElement.clientHeight || 0;
  if (viewportW <= 0 || viewportH <= 0) return;

  const badgeHeight = host.getBoundingClientRect().height || 28;
  const mini = findMiniPlayerBox(viewportW, viewportH);
  const dock = findRightDockBox(viewportW, viewportH);
  let topLimit = Number.POSITIVE_INFINITY;
  if (mini) topLimit = Math.min(topLimit, mini.top);
  if (dock) topLimit = Math.min(topLimit, dock.top);

  const right = mini ? Math.max(BADGE_RIGHT, Math.round(viewportW - mini.right)) : BADGE_RIGHT;
  let bottom = BADGE_DEFAULT_BOTTOM;
  if (Number.isFinite(topLimit)) {
    bottom = Math.round(viewportH - topLimit + BADGE_GAP);
    const maxBottom = Math.max(BADGE_GAP, Math.round(viewportH - badgeHeight - BADGE_GAP));
    bottom = Math.min(bottom, maxBottom);
  }
  const anchor = mini ? 'mini' : dock ? 'dock' : 'default';
  const rightCss = `${right}px`;
  const bottomCss = `${bottom}px`;
  // 滚动时多数帧位置不变：只在真的变化时写样式 / 属性，避免无谓的样式失效
  if (host.style.right !== rightCss) host.style.right = rightCss;
  if (host.style.bottom !== bottomCss) host.style.bottom = bottomCss;
  if (host.dataset.anchor !== anchor) host.dataset.anchor = anchor;
}

/** 停止定位监听（移除角标 / 关闭角标 / 测试重置时调用） */
let stopPositionWatch: (() => void) | null = null;
/** 图片查看器打开时把角标压到暗幕之下（移除角标时解除） */
let stopViewerOcclusion: (() => void) | null = null;

/**
 * 监听滚动 / 视口变化 / 点击 / 全屏切换与障碍物尺寸变化（ADR 0075）。
 * 滚动与 resize 用 rAF 合并；小窗开关、导航项显隐通过 ResizeObserver + 点击后延迟补算兜底。
 */
function startPositionWatch(): void {
  if (stopPositionWatch) return;
  const win = window;
  let rafId = 0;
  let delayedTimer: ReturnType<typeof setTimeout> | null = null;
  let resizeObserver: ResizeObserver | null = null;
  const observed = new WeakSet<Element>();

  const observeLayoutTargets = (): void => {
    if (typeof ResizeObserver === 'undefined') return;
    if (!resizeObserver) {
      try {
        resizeObserver = new ResizeObserver(() => schedule());
      } catch {
        resizeObserver = null;
        return;
      }
    }
    const targets: Element[] = [];
    try {
      const mini = document.querySelector(MINI_PLAYER_SELECTOR);
      if (mini) targets.push(mini);
      for (const el of Array.from(document.querySelectorAll(RIGHT_DOCK_SELECTOR))) targets.push(el);
    } catch {
      // 忽略
    }
    for (const el of targets) {
      if (observed.has(el)) continue;
      observed.add(el);
      try {
        resizeObserver.observe(el);
      } catch {
        // 忽略
      }
    }
  };

  const run = (): void => {
    rafId = 0;
    observeLayoutTargets();
    updateBadgePosition();
  };
  const schedule = (): void => {
    if (rafId) return;
    if (typeof win.requestAnimationFrame === 'function') {
      rafId = win.requestAnimationFrame(run);
    } else {
      rafId = win.setTimeout(run, 16) as unknown as number;
    }
  };
  const scheduleDelayed = (): void => {
    schedule();
    if (delayedTimer !== null) clearTimeout(delayedTimer);
    delayedTimer = setTimeout(() => {
      delayedTimer = null;
      schedule();
    }, 140);
  };

  win.addEventListener('scroll', schedule, { passive: true, capture: true });
  win.addEventListener('resize', schedule, { passive: true });
  document.addEventListener('click', scheduleDelayed, true);
  document.addEventListener('fullscreenchange', schedule);

  stopPositionWatch = () => {
    win.removeEventListener('scroll', schedule, true);
    win.removeEventListener('resize', schedule);
    document.removeEventListener('click', scheduleDelayed, true);
    document.removeEventListener('fullscreenchange', schedule);
    if (resizeObserver) {
      try {
        resizeObserver.disconnect();
      } catch {
        // 忽略
      }
      resizeObserver = null;
    }
    if (rafId) {
      if (typeof win.cancelAnimationFrame === 'function') win.cancelAnimationFrame(rafId);
      else clearTimeout(rafId);
      rafId = 0;
    }
    if (delayedTimer !== null) {
      clearTimeout(delayedTimer);
      delayedTimer = null;
    }
  };

  observeLayoutTargets();
  schedule();
}
/**
 * 把当前内容画进 DOM。
 *
 * ## 为什么放在模块级
 *
 * 事件监听器只绑定一次，若 `paint` 是 `renderBadge` 内的闭包，
 * 它捕获的 `content` 会永远停在第一次渲染时的值 —— 用户点开详情
 * 看到的就是"已接管 / 等待加载"这种开场快照。
 *
 * 放在模块级 + 读 `currentContent`，每次点击都拿最新数据。
 *
 * 用 `textContent` 而不是 `innerHTML`，杜绝注入面。
 */
function paintBadgeDom(rootEl: HTMLElement): void {
  // 内容还没准备好就什么都不画，避免读到 null
  if (!currentContent) return;

  const content = currentContent;

  rootEl.textContent = '';
  rootEl.classList.toggle('expanded', expanded);
  /**
   * 未接管态 → 中性圆点（2026-11-27，[ADR 0046](../../../docs/decisions/0046-guest-mode-quality-card-and-badge.md)）。
   *
   * ⚠️ **必须每次绘制都同步**（不是只在创建时设一次）：接管与未接管会随
   * 总开关 / 账号切换实时变化，而这个函数是所有绘制的唯一出口。
   */
  rootEl.classList.toggle('idle', content.idle);

  const dot = document.createElement('span');
  dot.className = 'dot';
  rootEl.appendChild(dot);

  const label = document.createElement('span');
  label.className = 'label';
  label.textContent = content.label;
  rootEl.appendChild(label);

  for (const chip of content.chips) {
    const chipEl = document.createElement('span');
    chipEl.className = 'chip';
    chipEl.textContent = chip;
    rootEl.appendChild(chipEl);
  }

  if (expanded) {
    const detail = document.createElement('div');
    detail.className = 'detail';
    detail.textContent = content.detail;
    rootEl.appendChild(detail);
  }
}

/**
 * 当前要显示的内容。
 *
 * ## 为什么必须是模块级状态
 *
 * 踩过的严重 bug：点是角标后，详情里总是显示「已接管 / 等待播放器加载」，
 * 而视频其实早就在播了。
 *
 * 原因：事件监听器**只在第一次创建 host 时绑定一次**，
 * 里面调用的 `paint()` 是那次 `renderBadge` 调用产生的闭包，
 * 捕获的是**当时的 `content`**。之后每次 `renderBadge` 都换了新内容，
 * 但点击时执行的还是最早的闭包 → 画出来的永远是页面刚打开时的快照。
 *
 * 修法：`content` 提到模块级，`paint()` 每次读最新值。
 * 这样闭包引用的是变量本身，不是某一时刻的值。
 */
let currentContent: BadgeContent | null = null;

/** 我们自己持有的 shadow 引用（closed 模式下外部拿不到） */
let shadowRef: ShadowRoot | null = null;

/** 是否展开详情（hover / 点击） */
let expanded = false;

/**
 * ## Hi-Res 徽章为什么**不做迟滞**
 *
 * 这里曾经有一段 `stabilize()` 迟滞：同一个值连续出现 2 次才翻转。
 * 现在**整段删掉**了，理由有两条，缺一不可。
 *
 * ### 一、数据源已经是稳定判据，不需要界面层再兜底
 *
 * 迟滞原本是给主世界那个**坏判据**擦屁股的：
 * 旧实现用「3 秒内有没有写入」推断哪条音轨在播，
 * 而缓冲填满后停止写入是**正常状态**（实测停顿 4 秒、9 秒），
 * 于是 `audioFamily` 在 `FLAC` 和 `unknown` 之间反复横跳。
 *
 * 现在主世界改成按 **SourceBuffer 创建顺序**判断（`pickActive`）：
 * 编码在创建时就固定，与「多久没写入」无关，输出不再抖动。
 * 在稳定的数据源上再加一层迟滞，只是让 UI 比事实更慢。
 *
 * ### 二、上报是**事件驱动**的，按次数计数的迟滞会变成按秒计数
 *
 * 主世界只在 **6s / 15s / 30s 和分辨率变化**时上报（见 `reportHdrAfter`）。
 * 所以「连续 2 次确认」不是「连续两次刷新」，而是：
 *
 *   - 第 6 秒收到 FLAC → streak = 1，不亮
 *   - 第 15 秒收到 FLAC → streak = 2，才亮
 *
 * **用户要等 9 秒才看到 Hi-Res**。而 30 秒后没有定时上报，
 * 中途一旦丢一次，就得等下一次切画质才可能恢复——
 * 正好复现用户报的「直接不再出现」。
 *
 * ### 结论
 *
 * 该修的地方是**判据**，不是阈值。数据层改对之后，
 * 徽章直接跟随数据即可：有 FLAC 就显示，没有就不显示。
 */

/**
 * 上一次成功观测到的播放高度。
 *
 * ## 为什么要记
 *
 * 切画质 / 切换分辨率时 `<video>.videoHeight` 会**短暂变成 0**。
 * 如果这次读到 0 就把角标重置成「已接管」，用户会看到角标"闪一下变空"，
 * 过几秒才恢复——这是用户实际报过的 bug。
 *
 * 所以宁可显示"上次的值"，也不要闪回空状态。
 * 只有当**从未**拿到过高度（0）时才说「已接管」。
 */
let lastPaintedHeight = 0;

/**
 * 把缓存同步到 `sessionStorage`，跨 content script 重载存活。
 *
 * ## 为什么必须持久化
 *
 * 踩了**三轮**才找到的根因：
 *
 * B站是 SPA，切 P / 点推荐视频时**不整页刷新**，但评论区、播放器、路由会重建，
 * 主世界的 content script 在某些情况下会**重新执行**。
 * 一旦重载，模块级变量 `lastPaintedHeight` 和 `hasEverActivated` 全部归零。
 *
 * 而重载瞬间 `hdr` 消息可能先于 `video.metadata` 到达（`h` 还是 0），
 * 于是 `playingHeight=0 && lastPaintedHeight=0` → **闪回「已接管」**。
 *
 * 用户看到的"角标在已接管和正常画质之间乱跳"，就是在每次 SPA 导航时发生的。
 *
 * 用 sessionStorage（随标签页生命周期，不跨标签页）保存高度与接管标记，
 * 重载后立刻恢复，不再闪。
 */
const SS_KEY = 'pluma.badge.height';

function loadCachedHeight(): number {
  try {
    const v = Number(sessionStorage.getItem(SS_KEY) ?? '0');
    return Number.isFinite(v) && v > 0 ? v : 0;
  } catch {
    return 0;
  }
}

function saveCachedHeight(h: number): void {
  try {
    sessionStorage.setItem(SS_KEY, String(h));
  } catch {
    // sessionStorage 不可用（极少数沙箱场景）时静默降级，不影响功能
  }
}

// 模块加载时立刻恢复上次的高度
lastPaintedHeight = loadCachedHeight();

/**
 * 注入或更新角标。
 *
 * 幂等：重复调用只更新内容，不会插入第二个角标。
 * content script 在 `document_start` 和 `DOMContentLoaded` 都会调，
 * 不幂等就会出现两个角标叠在一起。
 *
 * @param tokensCss `tokens.css` 的原始文本。**必须传入**——
 *   shadow root 内部拿不到外部样式表，CSS 变量不会穿透。
 * @param input 当前观测到的真实状态
 */
export function renderBadge(tokensCss: string, input: BadgeInput): void {
  /**
   * 直接把观测值交给纯函数渲染，**不做迟滞**。
   *
   * 原因见文件上方「Hi-Res 徽章为什么不做迟滞」：
   * 抖动来自主世界那个坏判据，现在已在数据层修掉（按创建顺序选轨）。
   * 在这一层再压一遍，只会让徽章比事实更慢——而上报是事件驱动的，
   * 「连续 2 次」实际等于「等 9 秒」。
   */
  const content = buildBadge({
    ...input,
    lastKnownHeight: lastPaintedHeight,
  });

  // 只有读到有效高度时才更新缓存，读到 0 时保留上一次的值
  if (input.playingHeight > 0 && input.playingHeight !== lastPaintedHeight) {
    lastPaintedHeight = input.playingHeight;
    saveCachedHeight(lastPaintedHeight);
  }

  // 更新模块级内容：点击时 paintBadgeDom 读的就是这里的最新值
  currentContent = content;

  let host = document.getElementById(HOST_ID);

  // 不显示时移除已有角标（比如用户关掉了总开关）
  if (!content.visible) {
    host?.remove();
    shadowRef = null;
    stopPositionWatch?.();
    stopPositionWatch = null;
    stopViewerOcclusion?.();
    stopViewerOcclusion = null;
    return;
  }

  if (!host) {
    /**
     * ## ⚠️ `document.body` 可能是 `null`（2026-10-31 修）
     *
     * content script 是 `runAt: 'document_start'` —— 它在 `<body>` 被解析出来**之前**
     * 就执行了。而角标是**事件驱动**绘制的（收到 `tracks` / `hdr` 消息就画），
     * 那几条消息可能在 body 就绪前到达。
     *
     * 真机现场（1.0.1，ep341217）：
     * ```
     * Uncaught (in promise) TypeError: Cannot read properties of null (reading 'appendChild')
     *   at content.js (y):1:2817
     * ```
     * 后果：那一次绘制整个失败（角标不出现），而 `renderBadge` 是幂等的，
     * **后续消息到了仍会重画**，所以用户看到的只是「角标晚一点出现」——
     * 但它是个**未捕获的 TypeError**，会污染控制台，也让排查者以为出了大事。
     *
     * 修法：body 还没有就挂到 `documentElement`（`<html>`，`document_start` 时**一定存在**）。
     * `position: fixed` 挂在 `<html>` 上效果相同（fixed 相对视口定位，与父元素无关），
     * 所以**视觉无差异**，只是不再抛错。
     *
     * 为什么不"等 DOMContentLoaded 再画"：那会把角标推迟到页面加载完，
     * 与「尽早告知用户已接管」的目标相反；而且要多存一份待绘状态，增加复杂度。
     */
    const mount = document.body ?? document.documentElement;
    host = document.createElement('div');
    host.id = HOST_ID;
    // 宿主本身不参与布局影响：fixed 定位，不占文档流
    host.style.cssText = `position:fixed;right:${BADGE_RIGHT}px;bottom:${BADGE_DEFAULT_BOTTOM}px;z-index:2147483000;pointer-events:auto;`;
    mount.appendChild(host);

    const shadow = host.attachShadow({ mode: 'closed' });
    shadowRef = shadow;

    // ⚠️ tokens 必须在最前面：后面的角标样式依赖它定义的变量
    const tokenStyle = document.createElement('style');
    tokenStyle.textContent = tokensCss;
    shadow.appendChild(tokenStyle);

    const badgeStyle = document.createElement('style');
    badgeStyle.textContent = BADGE_CSS;
    shadow.appendChild(badgeStyle);

    const root = document.createElement('div');
    root.className = 'badge';
    shadow.appendChild(root);

    /**
     * 事件只绑定一次，所以这里**不能**捕获任何一次性的局部变量。
     * 读模块级的 `currentContent` 和实时的 DOM 引用。
     */
    const el = root;
    el.addEventListener('click', (ev) => {
      // 阻止冒泡：否则点击会穿透到 B站页面，触发播放器自己的点击处理
      ev.stopPropagation();
      expanded = !expanded;
      paintBadgeDom(el);
      updateBadgePosition();
    });
    el.addEventListener('mouseleave', () => {
      expanded = false;
      paintBadgeDom(el);
      updateBadgePosition();
    });
    startPositionWatch();
  }

  if (!stopPositionWatch) startPositionWatch();
  if (!stopViewerOcclusion) stopViewerOcclusion = bindViewerOcclusion(host);
  if (!shadowRef) return;

  const rootEl = shadowRef.querySelector<HTMLElement>('.badge');
  if (!rootEl) return;

  // 每次 renderBadge 都重绘：内容已更新到 currentContent
  paintBadgeDom(rootEl);
  updateBadgePosition();
}

/** 移除角标（离开视频页 / 用户关闭时） */
export function removeBadge(): void {
  document.getElementById(HOST_ID)?.remove();
  shadowRef = null;
  expanded = false;
  stopPositionWatch?.();
  stopPositionWatch = null;
  stopViewerOcclusion?.();
  stopViewerOcclusion = null;
  /**
   * ⚠️ 这里**不清 `lastPaintedHeight`**。
   *
   * 踩过的 bug：`page/activate` 在 SPA 路由变化（切 P、点推荐视频）时会重复触发，
   * 任何一次都走 `removeBadge()`。如果这里把缓存归零，下一次绘制时高度恰好是 0，
   * 角标就闪回「已接管」——用户看到的是"角标在乱跳"。
   *
   * 缓存只在**真正离开视频页**（路由变成非视频页）时清，
   * 由 `content.ts` 显式调用 `resetBadgeCache()`。
   */
}

/**
 * 彻底重置角标缓存。
 *
 * 只在**确认离开视频页**时调用（比如路由从 `/video/` 变成首页）。
 * 日常的"暂时不显示"不要调 —— 那会让角标闪回「已接管」。
 */
export function resetBadgeCache(): void {
  lastPaintedHeight = 0;
  expanded = false;
  currentContent = null;
  stopPositionWatch?.();
  stopPositionWatch = null;
  stopViewerOcclusion?.();
  stopViewerOcclusion = null;
  try {
    sessionStorage.removeItem(SS_KEY);
  } catch {
    // ignore
  }
}

/**
 * 角标样式（ADR 0075：按 Showcase / MIUIX OS4 重设计）。
 *
 * 全部用 `tokens.css` 的变量 —— **不许硬编码颜色**。
 * 主文案 12px（规范要求），胶囊 28px 高：柔光玻璃底（与顶栏 / 弹层同一套
 * `--pluma-home-glass-topbar-bg` 与发丝边 / 柔光阴影）+ 带光环的状态圆点 +
 * 软强调色小胶囊 chips；展开态改 16px 圆角详情卡。
 */
const BADGE_CSS = `
.badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 28px;
  padding: 0 10px;
  border: 0;
  border-radius: var(--pluma-radius-pill, 999px);
  background: var(--pluma-home-glass-topbar-bg);
  color: var(--pluma-text);
  font-family: var(--pluma-font-sans);
  font-size: 12px;
  font-weight: var(--pluma-font-weight-strong, 600);
  line-height: 1;
  letter-spacing: 0.01em;
  cursor: pointer;
  user-select: none;
  -webkit-backdrop-filter: blur(16px) saturate(160%);
  backdrop-filter: blur(16px) saturate(160%);
  box-shadow: var(--pluma-elevation-stroke), var(--pluma-home-glass-topbar-shadow);
  transition:
    background-color var(--pluma-duration, 120ms) var(--pluma-ease, ease-out),
    box-shadow var(--pluma-duration, 120ms) var(--pluma-ease, ease-out);
}

.badge:hover {
  background: color-mix(in srgb, var(--pluma-surface) 88%, transparent);
}

.badge.expanded {
  border-radius: var(--pluma-radius-float, 16px);
  flex-wrap: wrap;
  max-width: 280px;
  padding: 10px 12px;
  row-gap: 8px;
}

.dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--pluma-accent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--pluma-accent) 16%, transparent);
  flex: 0 0 auto;
}

/* ── 未接管态：圆点换中性色（2026-11-27，ADR 0046）──
   未接管时角标报的仍然是**本页真实画质**，只是这个数字不是扩展换来的。
   用强调色会让用户以为"扩展正在给你更高画质" —— 那是旧的"接管标记"语义。
   中性色（--pluma-text-muted）在明暗两套主题下都成立，且不写成十六进制值：
   颜色一律走 tokens.css（AGENTS §5.3 的另一面：颜色是令牌，不是字面量）。

   ⚠️ 只换圆点，**不动文字颜色与字号** —— 主文案是事实陈述，
   未接管不代表它不可信（见 badge-content.ts 的 BadgeContent.idle）。 */
.badge.idle .dot {
  background: var(--pluma-text-muted);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--pluma-text-muted) 16%, transparent);
}

.label {
  font-weight: inherit;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.chip {
  display: inline-flex;
  align-items: center;
  height: 18px;
  padding: 0 6px;
  border-radius: var(--pluma-radius-pill, 999px);
  background: var(--pluma-home-accent-soft);
  color: var(--pluma-home-accent-soft-text);
  font-size: 10.5px;
  font-weight: var(--pluma-font-weight-strong, 600);
  line-height: 1;
  letter-spacing: 0;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.detail {
  flex-basis: 100%;
  margin-top: 0;
  padding-top: 8px;
  border-top: 0.5px solid var(--pluma-line);
  color: var(--pluma-text-muted);
  font-size: 11px;
  font-weight: 400;
  line-height: 1.5;
  letter-spacing: 0;
  white-space: normal;
}

/* 柔光玻璃回退：用户要求减少透明 / 浏览器不支持 backdrop-filter 时改实色页表面 */
@media (prefers-reduced-transparency: reduce) {
  .badge {
    background: var(--pluma-surface);
    -webkit-backdrop-filter: none;
    backdrop-filter: none;
  }
}

@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
  .badge {
    background: var(--pluma-surface);
    -webkit-backdrop-filter: none;
    backdrop-filter: none;
  }
}

/* 系统级「减少动态效果」—— 角标自己挂在播放器上，不在面板的 shadow root 里，
   所以 panel 那条 PANEL_CSS 的兜底管不到它（UI 规范 §6.3 是全局规则，
   不是"面板规则"）。
   ⚠️ 只归零 transition / animation，不动布局与颜色：用户关的是"动"，不是"样式"。
   ⚠️ 本段在 CSS 模板字符串内部，注释里**不许出现反引号**（会提前终止模板，
   整份 CSS 变成非法 TS）—— 这是本项目已经踩过四次的老坑。 */
@media (prefers-reduced-motion: reduce) {
  *,
  *::before,
  *::after {
    transition: none !important;
    animation: none !important;
  }
}
`;
