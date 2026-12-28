/**
 * 视频环境光的独立 closed shadow 宿主。
 *
 * 与面板 `#pluma-panel-host` 完全分开（架构 C3）：光晕宿主只承载引擎创建的
 * `.bewly-ambilight-host` 与两张样式表，不复用面板根节点。
 *
 * ## 为什么缓存 ShadowRoot
 *
 * `attachShadow({ mode: 'closed' })` 之后 `host.shadowRoot` 恒为 `null`，
 * 外部无法再次从宿主元素取回 shadow root。所以在模块内保存一次引用，
 * 由 controller 持有；重复调用 `ensureAmbilightHost()` 时返回同一份，
 * 不会二次注入样式、也不会换根。
 *
 * ## 为什么外层宿主是文档坐标 absolute，不是 fixed（2026-12-20 真机根因）
 *
 * 照搬的引擎把内层 `.bewly-ambilight-host` 建成 `position:absolute` 并撑满整个文档，
 * canvas 用**文档坐标**定位（`documentContentTop - marginY - hostDocumentTop`），
 * 靠浏览器原生滚动让光晕跟随视频——这是 BewlyCat 的原始行为。
 *
 * 上一轮把外层宿主设为 `position:fixed; inset:0` 修可见性，却让宿主钉在视口：
 * 滚动时视频上移而光晕留在视口原位，与视频分离（用户报「光晕跟着页面滑动」）。
 * 真机实测（`.tmp/scroll-probe/`：scrollY=0→500，video.top 168→-332，host.top 恒 0）。
 * 修复：外层改回文档流 absolute + 撑满文档高度，让引擎的文档坐标假设成立；
 * z-index 仍保持 0（真机实测 -1 会被 B站 `.app-v1`/body/html 不透明白底吞掉）。
 * 外层不设 transform/filter/will-change，避免改变定位包含块。
 *
 * ## 为什么高度要持续跟随文档（2026-12-20 泊松扩散分界线真机根因）
 *
 * 宿主只在挂载时按 `max(scrollHeight, innerHeight)` 写死一次高度，而加载期骨架
 * 挂载时文档高度往往只有视口高（实测 innerHeight=1108、挂载后 docScrollHeight=6085），
 * 之后评论/推荐等懒加载把文档撑高，宿主却停在旧高度；`overflow:hidden` 便把
 * 泊松扩散的 canvas 底部（spread=100 → marginY=max(100, vh-视频高) → glow 底=
 * 视频顶+vh≈1276 > 1108）硬切成一条横贯全宽的分界线。真机实测：scrollY=150 时
 * 分界线在文档 y=1108（= 宿主 bottom），dispatch 一次 window resize 让宿主高度
 * 变成 6085 后分界线立即消失（内层 `.bewly-ambilight-host` 没变 → 裁切者就是外层宿主）。
 * 修复：ResizeObserver 盯 `document.documentElement`（文档内容盒高度随文档增长），
 * 文档高度变化时重测并同步；同步时先收起自身高度再量，文档变短也能回缩；
 * 内层 host 同样可能停在上一次首布局时的高度，一并按同一高度兜底（见 syncInnerHostHeight）。
 */

import { AMBILIGHT_HOST_ID } from './constants';

/** 照搬引擎创建的内层宿主类名（只用于高度兜底，不碰其它样式/行为） */
const INNER_HOST_SELECTOR = '.bewly-ambilight-host';
/** 引擎在 sticky/fixed 视口锁定态会把这个类挂在宿主上（此时 height 由引擎设为 100%） */
const VIEWPORT_LOCKED_CLASS = 'is-viewport-locked';

let hostElement: HTMLDivElement | null = null;
let shadowRoot: ShadowRoot | null = null;
let heightObserver: ResizeObserver | null = null;
/** 宿主当前 z-index（直播页需要 2 才能压过 `#room-background-vm`，默认 0 与视频页一致） */
let hostZIndex = 0;

/** 文档高度口径：滚动高度与视口高度的较大值，与引擎 `resizeHostToDocument()` 一致 */
function measureDocumentHeight(): number {
  return Math.max(document.documentElement.scrollHeight, window.innerHeight);
}

/**
 * 外层宿主的定位样式：文档流 absolute + 撑满当前文档高度 + z-index（默认 0）。
 */
function hostPositionStyle(height: number, zIndex = 0): string {
  return `position:absolute;left:0;top:0;width:100%;height:${height}px;z-index:${zIndex};pointer-events:none;overflow:hidden;`;
}

/**
 * 内层 `.bewly-ambilight-host` 高度兜底：引擎只在首布局与布局签名变化时
 * （`resizeHostToDocument`，250ms 合并调度）重测文档高度；若首布局发生在文档
 * 还很矮的时刻，内层 host 也会停在旧高度并裁掉 canvas 底部。这里在文档高度
 * 变化时把它对齐到同一高度（引擎的下一次测量会写回同样的值，不冲突）。
 * 视口锁定态（`is-viewport-locked`，position:fixed; height:100%）跳过。
 */
function syncInnerHostHeight(height: number): void {
  const inner = shadowRoot?.querySelector<HTMLElement>(INNER_HOST_SELECTOR);
  if (!inner || inner.classList.contains(VIEWPORT_LOCKED_CLASS)) return;
  inner.style.height = `${height}px`;
}

/**
 * 文档高度变化（评论加载 / 展开长文）后同步外层宿主高度。
 * 宿主自身高度会计入 `scrollHeight`：先收起再量，文档变短时才能回缩。
 * 宿主未挂载时是安全的空操作。
 */
export function syncAmbilightHostHeight(): void {
  const host = hostElement;
  if (!host?.isConnected) return;
  host.style.height = '0px';
  const height = measureDocumentHeight();
  host.style.cssText = hostPositionStyle(height, hostZIndex);
  syncInnerHostHeight(height);
}

/**
 * 监听文档高度变化：RO 观察 `documentElement` 的 content box，文档内容增长/回缩
 * 都会触发回调（真机实测：追加/收缩/移除内容各触发一次，仅 HTML 一个 target）。
 * 回调内同步写回与当前文档等高的宿主高度，下一帧布局前完成，不会闪出裁切线。
 */
function startHostHeightObserver(): void {
  if (heightObserver || typeof ResizeObserver === 'undefined') return;
  const target = document.documentElement;
  if (!target) return;
  heightObserver = new ResizeObserver(() => syncAmbilightHostHeight());
  heightObserver.observe(target);
}

export interface AmbilightHostOptions {
  /**
   * 追加到 `body` 末尾（而不是首子节点）。直播页专用：
   * `.live-room-app` 是 `position: relative` 且默认不透明白底，宿主作为首子节点
   * （z-index 0）会被它整层盖住；追加到末尾后宿主绘制在它之上，
   * 同时仍低于 `.app-body`（z-index 5）等正层级内容。
   */
  appendToBody?: boolean;
  /** 宿主 z-index；默认 0（与视频页一致） */
  zIndex?: number;
}

/**
 * 确保光晕宿主已挂载，返回其 **closed** shadow root。
 *
 * @param tokensCss `tokens.css?raw` 原文；空串直接抛错（构建/注入配置回归要早暴露）
 * @param css `AMBILIGHT_CSS` 光晕样式
 * @param options 宿主插入位置与层级（默认 body 首子节点 + z-index 0）
 * @returns shadow root；`document.body` 还不存在时返回 `null`（调用方稍后重试）
 */
export function ensureAmbilightHost(
  tokensCss: string,
  css: string,
  options?: AmbilightHostOptions,
): ShadowRoot | null {
  if (!tokensCss) {
    throw new Error('[Pluma] 环境光缺少 tokens.css 原文，无法注入 shadow root');
  }
  if (hostElement?.isConnected && shadowRoot) {
    startHostHeightObserver();
    return shadowRoot;
  }

  const body = document.body;
  if (!body) return null;

  const host = document.createElement('div');
  host.id = AMBILIGHT_HOST_ID;
  host.setAttribute('aria-hidden', 'true');
  /**
   * 外层文档流 absolute、首子节点、**z-index:0**。
   *
   * ## 为什么是文档坐标 absolute，不是 fixed（2026-12-20 滚动跟随真机根因）
   *
   * 照搬的引擎把内层 `.bewly-ambilight-host` 建成 `position:absolute`、撑满整个文档，
   * canvas 用**文档坐标**定位（`documentContentTop - marginY - hostDocumentTop`），
   * 靠浏览器原生滚动让光晕跟随视频——这是 BewlyCat 的原始行为。
   * 上一轮把外层设为 `position:fixed; inset:0` 修可见性时，宿主钉在视口不动：
   * 滚动时视频上移（实测 scrollY 0→500，video.top 168→-332，host.top 恒 0），
   * 光晕却留在视口原位、与视频分离（用户报「光晕跟着页面滑动」）。
   * 改为文档流 absolute + 撑满文档高度后，引擎的文档坐标假设成立，光晕重新跟随视频。
   * 外层不设 transform/filter/will-change，避免改变定位包含块。
   *
   * ## 为什么不是架构 §8.3 主方案里的 `z-index:-1`（2026-12-20 真机实测）
   *
   * 上游 `ambilight.scss` 靠 `html[data-bewly-ambilight] body { isolation:isolate }`
   * + 一系列页面背景透明化，把负层级光晕夹在「body 背景之上、视频内容之下」。
   * 我们为满足 C3/C7（不写页面 CSS / 不锁深色）一条页面规则都不取，于是 B站
   * 的 `.app-v1` / `body` / `html` 三层不透明白底会把负层级宿主**整层盖住**。
   *
   * 真机逐项实测（视频页 BV1jt421t7XH，开关 ON）：
   *   - 引擎确实画了：内层 host 已去掉 `is-pending`、canvas 256×144、
   *     381/381 采样点 alpha>0、平均 RGB(147,154,138)、opacity 0.8；
   *   - 但 `z-index:-1` 时截图里视频四周是纯白，光晕完全不可见；
   *   - 临时置 `isolation:isolate` / `body` 背景透明均无效（`.app-v1` 仍是不透明白底）；
   *   - 置 `z-index:0` 后光晕可见；暂停视频做 A/B 像素对比，视频区域几乎不变
   *     （`.left-container` 是 `position:sticky; z-index:1`，仍在光晕之上），
   *     只有视频四周与页面文字区出现半透明彩色辉光。
   *
   * 权衡：z-index:0 会让光晕以半透明方式叠在周边文字上，对比度略降；
   * 这是不写页面背景 / 不启用上游文字调色（C7 浅色硬约束）的必然代价，
   * 文字仍可读、视频与弹幕完全不被遮挡。若将来允许改页面 CSS，
   * 正确解法是恢复上游的 body isolation + 背景透明化，再换回 -1。
   *
   * 不写 transform / filter / will-change，避免改变 position:fixed 的 containing block。
   */
  hostZIndex = options?.zIndex ?? 0;
  host.style.cssText = hostPositionStyle(measureDocumentHeight(), hostZIndex);

  const shadow = host.attachShadow({ mode: 'closed' });

  const tokensStyle = document.createElement('style');
  tokensStyle.textContent = tokensCss;
  shadow.appendChild(tokensStyle);

  const ambilightStyle = document.createElement('style');
  ambilightStyle.textContent = css;
  shadow.appendChild(ambilightStyle);

  if (options?.appendToBody) body.appendChild(host);
  else body.insertBefore(host, body.firstChild);
  hostElement = host;
  shadowRoot = shadow;
  startHostHeightObserver();
  return shadow;
}

/** 光晕宿主当前是否仍在页面里 */
export function isAmbilightHostMounted(): boolean {
  return hostElement !== null && hostElement.isConnected;
}

/** 摘除光晕宿主；重复调用安全 */
export function removeAmbilightHost(): void {
  heightObserver?.disconnect();
  heightObserver = null;
  hostElement?.remove();
  hostElement = null;
  shadowRoot = null;
  hostZIndex = 0;
}
