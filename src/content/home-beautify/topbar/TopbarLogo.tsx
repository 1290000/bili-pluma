/**
 * 顶栏 logo（Preview `.pv-logo` 同款）：TV 描边 SVG 22×22 + `bilibili` 18px/700。
 *
 * 图标色由 `.pt-logo` 的 `color: var(--mui-color-primary)` 继承（stroke=currentColor）；
 * 文字色 `--mui-color-on-surface`（见 `topbar-css.ts`）。
 * TV 路径是**品牌标记**（带双眼），与 kit `Icon` 的 `tv`（Showcase 在用）不同 —— 按 ADR 0056 §2.6 留在扩展侧。
 */
import type { JSX } from 'preact';

export function TopbarLogo(): JSX.Element {
  return (
    <a class="pt-logo" href="//www.bilibili.com" aria-label="bilibili 首页">
      <svg
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
        focusable="false"
      >
        <rect x="3" y="6.5" width="18" height="12.5" rx="3" />
        <path d="m8 3 4 3.2L16 3" />
        <path d="M8.5 11.5h.01M15.5 11.5h.01" />
      </svg>
      <span class="pt-logo__name">bilibili</span>
    </a>
  );
}
