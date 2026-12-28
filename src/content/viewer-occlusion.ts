/**
 * 原站图片查看器（PhotoSwipe）打开时，把顶栏 / 页内角标临时压到查看器暗幕之下。
 *
 * ## 为什么是降 z-index 而不是自己画遮罩
 *
 * 视频详情页评论区点开图片后，B站 会往 `body` 追加 `.pswp.pswp--open`
 * （`position: fixed; z-index: 100000`，内含 80% 黑底 `.pswp__bg`）盖住整页。
 * 我们的顶栏宿主（`2147483646`）与页内角标宿主（`2147483000`）比它高，
 * 于是它们浮在暗幕上面：既没被压暗，又还能点到。
 *
 * 把宿主临时改成「查看器实际 z-index − 1」，查看器自带的暗幕就会把两者一并压暗，
 * 点击也会落到暗幕上（不可点击）；查看器关闭、`.pswp` 从 DOM 移除后恢复原值。
 *
 * 只监听 `body` 的直接子节点变化（PhotoSwipe 就是挂在 `body` 下）与 `.pswp` 的
 * `class` 变化，不做全树扫描 —— B站 页面 DOM 变动频繁，观察器必须足够轻。
 */

const VIEWER_SELECTOR = '.pswp';
const OPEN_VIEWER_SELECTOR = '.pswp.pswp--open';
/** 查看器取不到有效 z-index 时的兜底值（B站 当前为 100000） */
const FALLBACK_VIEWER_Z_INDEX = 100000;

export interface ViewerOcclusionOptions {
  /** 查看器不可用 / 无有效 z-index 时的回退值（默认 100000） */
  fallbackViewerZIndex?: number;
}

function isElementNode(node: Node): node is Element {
  return node.nodeType === 1;
}

function containsViewer(node: Node): boolean {
  if (!isElementNode(node)) return false;
  try {
    return node.matches(VIEWER_SELECTOR) || node.querySelector(VIEWER_SELECTOR) !== null;
  } catch {
    return false;
  }
}

/**
 * 绑定「查看器打开 → 压到暗幕下」行为。
 *
 * @returns 解除绑定并恢复宿主原 z-index 的函数（幂等）
 */
export function bindViewerOcclusion(
  host: HTMLElement,
  options: ViewerOcclusionOptions = {},
): () => void {
  const doc = host.ownerDocument;
  const baseZIndex = host.style.zIndex;
  const fallbackZ = options.fallbackViewerZIndex ?? FALLBACK_VIEWER_Z_INDEX;
  let disposed = false;
  let occluded = false;
  let bodyObserver: MutationObserver | null = null;
  let rootObserver: MutationObserver | null = null;
  let viewerClassObserver: MutationObserver | null = null;
  let watchedViewers = new Set<Element>();

  function restore(): void {
    if (!occluded) return;
    occluded = false;
    host.style.zIndex = baseZIndex;
    delete host.dataset.plumaViewer;
  }

  function apply(viewer: Element): void {
    let viewerZ = Number.NaN;
    try {
      viewerZ = Number.parseInt(getComputedStyle(viewer).zIndex, 10);
    } catch {
      // jsdom / 受限环境：走兜底值
    }
    const zIndex = Number.isFinite(viewerZ) && viewerZ > 1 ? viewerZ - 1 : fallbackZ - 1;
    occluded = true;
    host.style.zIndex = String(zIndex);
    host.dataset.plumaViewer = 'open';
  }

  function sync(): void {
    if (disposed) return;
    let viewer: Element | null = null;
    try {
      viewer = doc.querySelector(OPEN_VIEWER_SELECTOR);
    } catch {
      viewer = null;
    }
    if (viewer) apply(viewer);
    else restore();
  }

  function watchViewerClasses(): void {
    if (disposed) return;
    let viewers: Element[] = [];
    try {
      viewers = Array.from(doc.querySelectorAll(VIEWER_SELECTOR));
    } catch {
      viewers = [];
    }
    if (
      viewerClassObserver &&
      viewers.length === watchedViewers.size &&
      viewers.every((viewer) => watchedViewers.has(viewer))
    ) {
      return;
    }
    viewerClassObserver?.disconnect();
    viewerClassObserver = null;
    watchedViewers = new Set(viewers);
    if (viewers.length === 0 || typeof MutationObserver === 'undefined') return;
    viewerClassObserver = new MutationObserver(() => {
      sync();
    });
    for (const viewer of viewers) {
      viewerClassObserver.observe(viewer, { attributes: true, attributeFilter: ['class'] });
    }
  }

  function refresh(): void {
    if (disposed) return;
    watchViewerClasses();
    sync();
  }

  const onBodyMutations: MutationCallback = (mutations) => {
    let relevant = false;
    for (const mutation of mutations) {
      for (const node of Array.from(mutation.addedNodes)) {
        if (containsViewer(node)) {
          relevant = true;
          break;
        }
      }
      if (relevant) break;
      for (const node of Array.from(mutation.removedNodes)) {
        if (containsViewer(node)) {
          relevant = true;
          break;
        }
      }
      if (relevant) break;
    }
    if (relevant) refresh();
  };

  function attachBodyObserver(): void {
    if (disposed) return;
    bodyObserver?.disconnect();
    bodyObserver = null;
    const body = doc.body;
    if (!body || typeof MutationObserver === 'undefined') return;
    bodyObserver = new MutationObserver(onBodyMutations);
    bodyObserver.observe(body, { childList: true });
  }

  // body 可能还没解析出来（document_start）：先观察 documentElement，等 body 出现再换绑
  if (doc.body) {
    attachBodyObserver();
  } else if (typeof MutationObserver !== 'undefined') {
    rootObserver = new MutationObserver(() => {
      if (!doc.body) return;
      rootObserver?.disconnect();
      rootObserver = null;
      attachBodyObserver();
      refresh();
    });
    rootObserver.observe(doc.documentElement, { childList: true });
  }
  refresh();

  return () => {
    if (disposed) return;
    disposed = true;
    bodyObserver?.disconnect();
    bodyObserver = null;
    viewerClassObserver?.disconnect();
    viewerClassObserver = null;
    rootObserver?.disconnect();
    rootObserver = null;
    watchedViewers.clear();
    restore();
  };
}
