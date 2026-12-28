/**
 * 顶栏未读的主动轮询（2026-12-27 二次修复）：把 `topbar-unread-source.ts` 的接口查询
 * 接到页面生命周期上。
 *
 * 触发时机（全部只在页面可见时发请求）：
 * - 顶栏创建后延迟 1.5s 首次查询（避免与页面自己的首屏请求抢带宽）；
 * - 页面可见期间每 30s 轮询一次（原站自己 60s，且只更新它自己的 DOM）；
 * - `visibilitychange` 变为可见 / `focus` / `pageshow` / `hashchange` / `popstate` 时查询
 *   （切回标签页、消息页内切路由、浏览器前进后退）；
 * - 调用方在**原 header 角标变化**时调用 `trigger()`（DOM 清零后立即向接口确认，不等 30s）；
 * - 3s 内重复触发只发一次；请求在途不重发。
 *
 * 所有定时器 / 监听在 `dispose()` 里清理；请求在途时 dispose 会丢弃结果。
 */

import { fetchUnreadCounts, type UnreadCounts } from './topbar-unread-source';

/** 可见期间轮询间隔 */
export const UNREAD_POLL_INTERVAL_MS = 30_000;
/** 事件触发的节流间隔（3s 内只发一次） */
export const UNREAD_MIN_TRIGGER_GAP_MS = 3_000;
/** 顶栏创建后的首次延迟 */
export const UNREAD_INITIAL_DELAY_MS = 1_500;

export interface TopbarUnreadPollerOptions {
  doc: Document;
  /** 结果回调（字段为 null 表示未知 → 调用方回退 DOM 读取值） */
  onCounts: (counts: UnreadCounts) => void;
  /** 测试注入；默认 `fetchUnreadCounts` */
  fetchCounts?: () => Promise<UnreadCounts>;
}

export interface TopbarUnreadPollerHandle {
  /** 停止轮询与监听（幂等） */
  dispose(): void;
  /** 立即查询一次（受 3s 节流 / 页面可见性 / 在途状态约束） */
  trigger(): void;
}

export function installTopbarUnreadPoller(
  options: TopbarUnreadPollerOptions,
): TopbarUnreadPollerHandle {
  const { doc, onCounts } = options;
  const fetchCounts = options.fetchCounts ?? (() => fetchUnreadCounts({ doc }));
  let disposed = false;
  let inFlight = false;
  let lastStartedAt = 0;
  let initialTimer: ReturnType<typeof setTimeout> | null = null;
  let interval: ReturnType<typeof setInterval> | null = null;
  const lifetime = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const signal = lifetime?.signal ?? undefined;

  const run = (force: boolean): void => {
    if (disposed || inFlight || doc.hidden) return;
    const now = Date.now();
    if (!force && now - lastStartedAt < UNREAD_MIN_TRIGGER_GAP_MS) return;
    inFlight = true;
    lastStartedAt = now;
    Promise.resolve()
      .then(() => fetchCounts())
      .then((counts) => {
        if (disposed) return;
        onCounts(counts);
      })
      .catch(() => {
        if (disposed) return;
        onCounts({ msgUnread: null, dynamicUnread: null });
      })
      .finally(() => {
        inFlight = false;
      });
  };

  initialTimer = setTimeout(() => {
    initialTimer = null;
    run(true);
  }, UNREAD_INITIAL_DELAY_MS);
  interval = setInterval(() => run(false), UNREAD_POLL_INTERVAL_MS);

  const onVisibility = (): void => {
    if (!doc.hidden) run(false);
  };
  doc.addEventListener('visibilitychange', onVisibility, signal ? { signal } : undefined);
  const onEvent = (): void => run(false);
  const win = doc.defaultView;
  if (win) {
    for (const name of ['focus', 'pageshow', 'hashchange', 'popstate']) {
      win.addEventListener(name, onEvent, signal ? { signal } : undefined);
    }
  }

  return {
    dispose(): void {
      if (disposed) return;
      disposed = true;
      if (initialTimer !== null) {
        clearTimeout(initialTimer);
        initialTimer = null;
      }
      if (interval !== null) {
        clearInterval(interval);
        interval = null;
      }
      lifetime?.abort();
    },
    trigger(): void {
      run(false);
    },
  };
}
