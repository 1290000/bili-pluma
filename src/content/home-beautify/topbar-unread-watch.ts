/**
 * 顶栏未读红点的长期跟随（2026-12-27 用户反馈：消息 / 动态红点看完消息后不消失）。
 *
 * 顶栏未读状态来自隐藏的原站 header DOM（`.red-num` / `.num` 角标）。早期 `startDataWait()`
 * 的观察器是**有界退出**的（头像就绪后 900ms 收手），之后原站角标变化（看完消息清零、新消息到来、
 * 消息中心内路由切换）不会再重读 → 红点残留或滞后。本模块在 header 上挂长期观察器，并在页面重新
 * 可见 / 聚焦 / 路由变化时触发一次重读，保证红点与原站角标同步。
 *
 * 不碰原站 DOM（只读 + 观察）；所有监听在返回的 dispose 里清理。
 */
export interface TopbarUnreadWatchOptions {
  doc: Document;
  /** 当前页原 header 选择器（`headerSelectorForPage(page)`） */
  headerSelector: string;
  /** 角标变化 / 页面回到前台 / 路由变化时调用（调用方负责重读数据 + 比较 + 刷新顶栏） */
  onRefresh: () => void;
}

/** 变化合并延迟：原站角标更新常是「删旧节点 + 插新节点」两次 mutation，合并成一次重读 */
const REFRESH_DEBOUNCE_MS = 120;

/**
 * 原 header 身份检查间隔（一次 `querySelector`）。
 *
 * 本模块在 `document_start` / CSR 页安装时原 header 往往还没渲染，只挂一次初始观察器会落空
 * → 之后角标变化再也捕获不到（用户反馈「有些时候红点不消失」）。这里低频检查 header 是否
 * 出现 / 被整块替换，出现即挂上观察器。
 */
const HEADER_FIND_INTERVAL_MS = 500;

export function installTopbarUnreadWatch(options: TopbarUnreadWatchOptions): () => void {
  const { doc, headerSelector, onRefresh } = options;
  let disposed = false;
  let attachedHeader: Element | null = null;
  let observer: MutationObserver | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let findTimer: ReturnType<typeof setInterval> | null = null;
  const lifetime = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const signal = lifetime?.signal ?? undefined;

  const refresh = (): void => {
    if (disposed) return;
    const header = doc.querySelector(headerSelector);
    // 原 header 被整块替换（SPA / 延迟水合）：重挂到新节点上
    if (header && header !== attachedHeader) attach(header);
    onRefresh();
  };

  const scheduleRefresh = (): void => {
    if (disposed || timer !== null) return;
    timer = setTimeout(() => {
      timer = null;
      refresh();
    }, REFRESH_DEBOUNCE_MS);
  };

  const attach = (header: Element): void => {
    attachedHeader = header;
    observer?.disconnect();
    observer = null;
    if (typeof MutationObserver === 'undefined') return;
    observer = new MutationObserver(scheduleRefresh);
    try {
      observer.observe(header, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        // 原站角标可能通过 class（如隐藏态）/ style（display）切换显隐
        attributeFilter: ['class', 'style'],
      });
    } catch {
      // 忽略：无法观察时退回 visibility / focus 刷新
    }
  };

  const initial = doc.querySelector(headerSelector);
  if (initial) attach(initial);

  // 原 header 晚于本模块安装才出现（document_start / CSR 页）或被整块替换：低频检查身份，
  // 出现 / 替换后挂上观察器并补读一次（角标可能已带未读）。
  if (typeof setInterval === 'function') {
    findTimer = setInterval(() => {
      if (disposed) return;
      const header = doc.querySelector(headerSelector);
      if (!header || header === attachedHeader) return;
      attach(header);
      scheduleRefresh();
    }, HEADER_FIND_INTERVAL_MS);
  }

  // 切回标签页 / 窗口聚焦 / 浏览器前进后退 / 消息中心 hash 路由切换 → 立即重读一次
  const onVisibility = (): void => {
    if (!doc.hidden) refresh();
  };
  doc.addEventListener('visibilitychange', onVisibility, signal ? { signal } : undefined);
  const onEvent = (): void => refresh();
  const win = doc.defaultView;
  if (win) {
    for (const name of [
      'focus',
      'pageshow',
      'popstate',
      'hashchange',
      'pushstate',
      'replacestate',
    ]) {
      win.addEventListener(name, onEvent, signal ? { signal } : undefined);
    }
  }

  return () => {
    if (disposed) return;
    disposed = true;
    observer?.disconnect();
    observer = null;
    attachedHeader = null;
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    if (findTimer !== null) {
      clearInterval(findTimer);
      findTimer = null;
    }
    lifetime?.abort();
  };
}
