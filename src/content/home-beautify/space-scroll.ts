/**
 * 个人空间页 SPA 切换 Tab 后重置滚动到顶部（ADR 0068）。
 *
 * B站空间页是 Vue SPA：点「主页 / 动态 / 投稿 / 收藏…」只做 `history.pushState` +
 * 局部替换 `<main>`，浏览器不会自动回顶，于是下滑一段距离后切 Tab 会停在旧 scrollY，
 * 且旧内容先以该位置闪一下再换成新页面内容。
 *
 * 做法（纯 DOM 监听，不拦截路由、不改 B站 历史）：
 * - 捕获阶段监听站内链接点击：在 Vue 路由处理前立即 `scrollTo(0, 0)`，再于 rAF / 短延时
 *   补一次以覆盖路由提交后的布局变化；
 * - 监听 `popstate` / `hashchange`（前进 / 后退）同样回顶；
 * - 卸载（美化关闭 / 页面失效）时清理全部监听与定时器，零残留。
 */

export interface SpaceScrollHandle {
  dispose(): void;
}

/** 立即回顶（避开 smooth 滚动继承，确保瞬时归零不产生二次闪动） */
function scrollTop(win: Window): void {
  try {
    win.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  } catch {
    // 旧环境不支持 behavior:'instant' → 退回两参数形式
    win.scrollTo(0, 0);
  }
}

export function mountSpaceScroll(
  doc: Document,
  win: Window | null = doc.defaultView,
): SpaceScrollHandle {
  const view = win ?? doc.defaultView;
  if (!view) return { dispose: () => {} };

  const timers = new Set<ReturnType<typeof setTimeout>>();
  const frames = new Set<number>();

  const schedule = (): void => {
    scrollTop(view);
    // 路由提交 / 新页首帧渲染后再补一次，防止异步内容把 scrollY 顶回去
    const raf =
      typeof view.requestAnimationFrame === 'function'
        ? view.requestAnimationFrame(() => {
            frames.delete(raf);
            scrollTop(view);
          })
        : 0;
    if (raf) frames.add(raf);
    const t = setTimeout(() => {
      timers.delete(t);
      if (view.scrollY > 0) scrollTop(view);
    }, 120);
    timers.add(t);
  };

  const onClick = (ev: Event): void => {
    const target = ev.target as Element | null;
    if (!target || typeof target.closest !== 'function') return;
    const link = target.closest('a[href]');
    if (!link) return;
    const href = link.getAttribute('href');
    if (!href || href.startsWith('#')) return;
    try {
      const base = doc.location?.href ?? '';
      const url = new URL(href, base);
      const current = new URL(base);
      if (url.origin !== current.origin || url.pathname === current.pathname) return;
    } catch {
      return;
    }
    schedule();
  };

  const onPop = (): void => {
    schedule();
  };

  doc.addEventListener('click', onClick, true);
  view.addEventListener('popstate', onPop);
  view.addEventListener('hashchange', onPop);

  return {
    dispose: () => {
      doc.removeEventListener('click', onClick, true);
      view.removeEventListener('popstate', onPop);
      view.removeEventListener('hashchange', onPop);
      for (const t of timers) clearTimeout(t);
      timers.clear();
      for (const f of frames) {
        if (typeof view.cancelAnimationFrame === 'function') view.cancelAnimationFrame(f);
      }
      frames.clear();
    },
  };
}
