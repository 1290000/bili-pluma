/**
 * Shadow 顶栏静态样式（`TOPBAR_CSS`）—— B-lite T02：全部改引 `--mui-*`（kit tokens）。
 *
 * 硬约束：
 * - **无 hex / rgb() / rgba() / hsl() 字面量**：颜色 / 阴影 / 动效只引用 `var(--mui-*)`
 *   （`--mui-*` 由 `scopeKitTokensForShadow` 注入 shadow；不再引用扩展令牌 `--pluma-*`）；
 * - 无 `url(`；px 几何可写字面量；
 * - `!important` 只用于 motion 关 / `prefers-reduced-motion` 的 `transition-duration` / `animation-duration`；
 * - 容器查询阈值按宿主宽（= 布局视口宽，与 JS 同源）：1115 / 955 / 780 / 671 / 560 / 464 / 420；
 *   另有**媒体查询**（顶栏与内容区同宽同 gutter）：`.pt-shell` padding-inline 16 / 24（≥1280）/
 *   32（≥1920）、<560 → 8；`.pt-nav` 高 52 / 48（≤1023）/ 44（≤767）。
 *
 * ⚠️ **只有 `:host` 是容器**（`container-type: inline-size`）：
 *    `:host` 是 `position:fixed; inset:0` 的宿主，内容盒宽 = 布局视口宽（`host.clientWidth`，
 *    不含滚动条），所有 `@container` 规则（含 `.pt-nav` / `.pt-shell` 自身）都查它；
 *    `.pt-nav` **不声明** `container-type`（否则量到的是含 padding 的内容盒，永远 ≤1115 → wide 不可达）。
 *    阈值与 `resolveNavTier`（wide ≥1116 / compact ≥956 / narrow ≥672）一一对齐：
 *    1115 ↔ 1116、955 ↔ 956、671 ↔ 672。
 *
 * 令牌映射（BLITE-ARCH §3.4 表 A）：
 * - `.pt-nav` → `--mui-mat-glass-bg` / `-fg` / `-filter-toolbar` / `-edge` / `-shadow`；
 * - `.pt-link` 12px / 500 / 32 高 / `--mui-radius-s` / `--mui-mat-glass-fg-muted`；
 * - `.pt-search` 几何保留 v3（40 高 / 14px / 260–420），颜色 → `--mui-mat-tint-*` + 焦点环 `--mui-color-primary`；
 * - `.pt-entry` → `--mui-mat-glass-fg-muted` + `--mui-radius-s`；大会员图标 `--mui-color-warning`；
 * - `.pt-dot` → `--mui-color-error`（动态 `--mui-color-primary`）+ 2px surface ring；
 * - `.pt-create` = kit `Button tonal`（`.mx-btn` 类，CSS 来自 kit button.css）；`.pt-submit` → `--mui-color-primary`；
 * - `.pt-popover` / `.pt-hoverpop` = `.mx-glass-surface` 同配方（`--mui-mat-glass-*`）。
 */

export const TOPBAR_CSS = `
:host {
  display: block;
  container-type: inline-size;
}

.pt-shell {
  display: flex;
  justify-content: center;
  padding: 12px 16px 0;
  pointer-events: none;
}

.pt-nav {
  position: relative;
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  height: 52px;
  padding: 0 12px;
  border-radius: var(--mui-radius-l);
  color: var(--mui-mat-glass-fg);
  pointer-events: auto;
  font-family: var(--mui-font-sans);
  box-sizing: border-box;
}

/* 柔光玻璃背景放在 ::before 伪元素上（而不是 .pt-nav 自身）：
 * 1) backdrop-filter 元素会形成 backdrop root —— 若挂在 .pt-nav 上，子级 .pt-popover /
 *    .pt-hoverpop 的 backdrop-filter 只能采样 .pt-nav 内部（看不到页面），弹层就只剩半透明没有模糊；
 * 2) 挂在独立伪元素上，弹层可正常模糊页面背景；z-index:-1 位于 host stacking context 最底层、
 *    .pt-nav 内容之下。 */
.pt-nav::before {
  content: '';
  position: absolute;
  inset: 0;
  z-index: -1;
  border-radius: inherit;
  background: var(--mui-mat-glass-bg);
  -webkit-backdrop-filter: var(--mui-mat-glass-filter-toolbar);
  backdrop-filter: var(--mui-mat-glass-filter-toolbar);
  box-shadow: var(--mui-mat-glass-edge), var(--mui-mat-glass-shadow);
  pointer-events: none;
}

.pt-nav *,
.pt-nav *::before,
.pt-nav *::after {
  box-sizing: border-box;
}

.pt-logo {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: 0 0 auto;
  color: var(--mui-color-primary);
  text-decoration: none;
  border-radius: var(--mui-radius-s);
}

.pt-logo:focus-visible {
  outline: 2px solid var(--mui-color-primary);
  outline-offset: 2px;
}

.pt-logo svg {
  flex: 0 0 auto;
  width: 22px;
  height: 22px;
}

.pt-logo__name {
  color: var(--mui-color-on-surface);
  font-size: 18px;
  font-weight: 700;
  letter-spacing: -0.01em;
  line-height: 1;
  white-space: nowrap;
}

.pt-links {
  display: flex;
  align-items: center;
  gap: 0;
  flex: 0 0 auto;
  min-width: 0;
}

.pt-link {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  flex: 0 0 auto;
  height: 32px;
  padding: 0 6px;
  border: 0;
  border-radius: var(--mui-radius-s);
  background: transparent;
  color: var(--mui-mat-glass-fg-muted);
  font-family: inherit;
  font-size: 12px;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
  text-decoration: none;
  cursor: pointer;
  transition:
    background-color var(--mui-dur-fast) var(--mui-ease-out),
    color var(--mui-dur-fast) var(--mui-ease-out);
}

.pt-link:hover {
  background: var(--mui-color-overlay-hover);
  color: var(--mui-mat-glass-fg);
}

.pt-link[aria-expanded='true'] {
  background: var(--mui-color-primary-soft);
  color: var(--mui-color-primary-text);
}

.pt-link:focus-visible {
  outline: 2px solid var(--mui-color-primary);
  outline-offset: 2px;
}

.pt-link svg {
  flex: 0 0 auto;
}

.pt-more {
  display: none;
}

.pt-search {
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1 1 220px;
  min-width: 160px;
  max-width: 420px;
  height: 40px;
  padding: 0 8px 0 16px;
  border: 0;
  border-radius: var(--mui-radius-full);
  background: var(--mui-mat-tint-bg);
  box-shadow: inset 0 0 0 1px var(--mui-color-border-subtle);
  color: var(--mui-mat-tint-fg-muted);
  font-size: 14px;
  transition:
    background-color var(--mui-dur-fast) var(--mui-ease-out),
    box-shadow var(--mui-dur-fast) var(--mui-ease-out);
}

.pt-search:hover,
.pt-search:focus-within {
  box-shadow: inset 0 0 0 2px var(--mui-color-primary);
}

.pt-search svg {
  flex: 0 0 auto;
}

.pt-search__input {
  flex: 1 1 auto;
  min-width: 0;
  padding: 0;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--mui-mat-tint-fg);
  font-family: inherit;
  font-size: 14px;
}

.pt-search__input::placeholder {
  color: var(--mui-mat-tint-fg-muted);
}

.pt-search__input::-webkit-search-cancel-button,
.pt-search__input::-webkit-search-decoration {
  -webkit-appearance: none;
  appearance: none;
}

.pt-search__submit {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 32px;
  width: 32px;
  height: 32px;
  padding: 0;
  border: 0;
  border-radius: var(--mui-radius-full);
  background: transparent;
  color: var(--mui-mat-tint-fg-muted);
  cursor: pointer;
  transition:
    background-color var(--mui-dur-fast) var(--mui-ease-out),
    color var(--mui-dur-fast) var(--mui-ease-out);
}

/* 清除按钮（v3.2 恢复，对齐 B站 未美化前「×」）：仅输入框有内容时渲染 */
.pt-search__clear {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 24px;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 0;
  border-radius: var(--mui-radius-full);
  background: transparent;
  color: var(--mui-mat-tint-fg-muted);
  cursor: pointer;
  transition:
    background-color var(--mui-dur-fast) var(--mui-ease-out),
    color var(--mui-dur-fast) var(--mui-ease-out);
}

.pt-search__clear:hover {
  background: var(--mui-color-overlay-hover);
  color: var(--mui-color-on-surface);
}

.pt-search__clear:focus-visible {
  outline: 2px solid var(--mui-color-primary);
  outline-offset: 2px;
}

.pt-search__submit:hover {
  background: var(--mui-color-overlay-hover);
  color: var(--mui-color-on-surface);
}

.pt-search__submit:focus-visible {
  outline: 2px solid var(--mui-color-primary);
  outline-offset: 2px;
}

.pt-search-toggle {
  display: none;
  align-items: center;
  justify-content: center;
  flex: 0 0 40px;
  width: 40px;
  height: 40px;
  padding: 0;
  border: 0;
  border-radius: var(--mui-radius-full);
  background: transparent;
  color: inherit;
  cursor: pointer;
  transition: background-color var(--mui-dur-fast) var(--mui-ease-out);
}

.pt-search-toggle:hover {
  background: var(--mui-color-overlay-hover);
}

.pt-search-toggle:focus-visible {
  outline: 2px solid var(--mui-color-primary);
  outline-offset: 2px;
}

.pt-actions {
  display: flex;
  align-items: center;
  gap: 2px;
  flex: 0 0 auto;
  margin-left: auto;
}

.pt-entry {
  position: relative;
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 1px;
  flex: 0 0 auto;
  width: 44px;
  height: 44px;
  padding: 0;
  border: 0;
  border-radius: var(--mui-radius-s);
  background: transparent;
  color: var(--mui-mat-glass-fg-muted);
  font-family: inherit;
  font-size: 11px;
  font-weight: 500;
  line-height: 1.2;
  text-decoration: none;
  white-space: nowrap;
  cursor: pointer;
  transition:
    background-color var(--mui-dur-fast) var(--mui-ease-out),
    color var(--mui-dur-fast) var(--mui-ease-out);
}

.pt-entry:hover {
  background: var(--mui-color-overlay-hover);
  color: var(--mui-mat-glass-fg);
}

.pt-entry[aria-expanded='true'] {
  background: var(--mui-color-primary-soft);
  color: var(--mui-color-primary-text);
}

.pt-entry[aria-expanded='true'] svg {
  color: currentColor;
}

.pt-entry:focus-visible {
  outline: 2px solid var(--mui-color-primary);
  outline-offset: 2px;
}

.pt-entry svg {
  flex: 0 0 auto;
}

.pt-entry[data-entry='vip'] svg {
  color: var(--mui-color-warning);
}

/* Pluma 面板入口（ADR 0061）：图标用主色，与站点入口区分；展开态沿用 [aria-expanded='true'] 软强调 */
.pt-pluma svg {
  color: var(--mui-color-primary);
}

.pt-entry__label {
  font-size: 11px;
  line-height: 1.2;
}

.pt-dot {
  position: absolute;
  top: 4px;
  right: 8px;
  width: 6px;
  height: 6px;
  border-radius: var(--mui-radius-full);
  background: var(--mui-color-error);
  box-shadow: 0 0 0 2px var(--mui-color-surface);
  pointer-events: none;
}

.pt-dot--primary {
  background: var(--mui-color-primary);
}

.pt-account-more {
  display: none;
}

.pt-create {
  flex: 0 0 auto;
  /* 它是 <a>：kit .mx-btn 只给 <button> 用没写 text-decoration → 这里清掉下划线 */
  text-decoration: none;
}

.pt-submit {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  flex: 0 0 auto;
  height: 36px;
  padding: 0 14px;
  border: 0;
  border-radius: var(--mui-radius-full);
  background: var(--mui-color-primary);
  color: var(--mui-color-on-primary);
  font-family: inherit;
  font-size: 13px;
  font-weight: 600;
  line-height: 1;
  white-space: nowrap;
  text-decoration: none;
  cursor: pointer;
  transition:
    box-shadow var(--mui-dur-fast) var(--mui-ease-out),
    opacity var(--mui-dur-fast) var(--mui-ease-out);
}

.pt-submit:hover {
  box-shadow: var(--mui-elevation-1);
}

.pt-submit:focus-visible {
  outline: 2px solid var(--mui-color-primary);
  outline-offset: 2px;
}

.pt-submit svg {
  flex: 0 0 auto;
}

.pt-avatar {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 32px;
  width: 32px;
  height: 32px;
  margin-left: 2px;
  border-radius: var(--mui-radius-full);
  overflow: hidden;
  background: linear-gradient(135deg, var(--mui-color-primary), var(--mui-color-primary-container));
  color: var(--mui-color-on-primary);
  text-decoration: none;
  transition: opacity var(--mui-dur-fast) var(--mui-ease-out);
}

.pt-avatar:hover {
  opacity: 0.88;
}

.pt-avatar:focus-visible {
  outline: 2px solid var(--mui-color-primary);
  outline-offset: 2px;
}

.pt-avatar img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.pt-avatar svg {
  flex: 0 0 auto;
}

/* 弹层默认靠左（8px）；实际 left 由 TopbarApp 按触发按钮 rect 计算后写 inline style
 * （分区：与「分区」按钮左缘对齐；更多 / 账号更多：右缘对齐触发按钮；均 clamp 在 nav 内 8px）。 */
.pt-popover {
  position: absolute;
  top: calc(100% + 8px);
  left: 8px;
  z-index: 10;
  width: min(440px, calc(100vw - 24px));
  max-height: 420px;
  overflow: auto;
  padding: 12px;
  border-radius: var(--mui-radius-l);
  background: var(--mui-mat-glass-bg);
  -webkit-backdrop-filter: var(--mui-mat-glass-filter-surface);
  backdrop-filter: var(--mui-mat-glass-filter-surface);
  box-shadow: var(--mui-mat-glass-edge), var(--mui-mat-glass-shadow);
  color: var(--mui-mat-glass-fg);
  font-size: 13px;
  scrollbar-width: thin;
  box-sizing: border-box;
  transition: background-color var(--mui-dur-fast) var(--mui-ease-out);
}

.pt-popover[hidden] {
  display: none;
}

.pt-popover[data-popover='accountMore'],
.pt-popover[data-popover='navMore'] {
  width: min(240px, calc(100vw - 24px));
}

.pt-cat {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
}

.pt-cat__group {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

.pt-cat__title {
  margin: 0;
  font-size: 11px;
  font-weight: 600;
  line-height: 1.4;
  letter-spacing: 0.02em;
  color: var(--mui-mat-glass-fg-muted);
}

.pt-cat__grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(72px, 1fr));
  gap: 6px;
}

.pt-cat__item {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 0;
  height: 32px;
  padding: 0 8px;
  border: 0;
  border-radius: var(--mui-radius-s);
  background: transparent;
  color: var(--mui-mat-glass-fg-muted);
  font-family: inherit;
  font-size: 13px;
  font-weight: 500;
  white-space: nowrap;
  text-decoration: none;
  cursor: pointer;
  transition:
    background-color var(--mui-dur-fast) var(--mui-ease-out),
    color var(--mui-dur-fast) var(--mui-ease-out);
}

.pt-cat__item:hover {
  background: var(--mui-color-overlay-hover);
  color: var(--mui-mat-glass-fg);
}

.pt-cat__item[aria-current='page'],
.pt-cat__item[aria-pressed='true'] {
  background: var(--mui-color-primary-soft);
  color: var(--mui-color-primary-text);
  font-weight: 600;
}

.pt-cat__item:focus-visible {
  outline: 2px solid var(--mui-color-primary);
  outline-offset: -2px;
}

.pt-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.pt-list__item {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 36px;
  padding: 0 8px;
  border-radius: var(--mui-radius-s);
  color: var(--mui-mat-glass-fg-muted);
  font-size: 13px;
  font-weight: 500;
  text-decoration: none;
  transition:
    background-color var(--mui-dur-fast) var(--mui-ease-out),
    color var(--mui-dur-fast) var(--mui-ease-out);
}

.pt-list__item:hover {
  background: var(--mui-color-overlay-hover);
  color: var(--mui-mat-glass-fg);
}

.pt-list__item:focus-visible {
  outline: 2px solid var(--mui-color-primary);
  outline-offset: -2px;
}

/* ── 入口 hover 浮层（B-lite T02）：与 .pt-popover 同一玻璃壳；宽度按 [data-kind] ── */
.pt-hoverpop {
  position: absolute;
  top: calc(100% + 8px);
  left: 8px;
  z-index: 11;
  width: min(360px, calc(100vw - 24px));
  max-height: min(620px, 78vh);
  overflow: auto;
  overscroll-behavior: contain;
  padding: 12px;
  border-radius: var(--mui-radius-l);
  background: var(--mui-mat-glass-bg);
  color: var(--mui-mat-glass-fg);
  -webkit-backdrop-filter: var(--mui-mat-glass-filter-surface);
  backdrop-filter: var(--mui-mat-glass-filter-surface);
  box-shadow: var(--mui-mat-glass-edge), var(--mui-mat-glass-shadow);
  font-family: var(--mui-font-sans);
  font-size: 13px;
  scrollbar-width: thin;
  transition:
    opacity var(--mui-dur-fast) var(--mui-ease-out),
    transform var(--mui-dur-fast) var(--mui-ease-out);
}

.pt-hoverpop[hidden] {
  display: none;
}

.pt-hoverpop[data-kind='linkList'] {
  width: min(288px, calc(100vw - 24px));
}

.pt-hoverpop[data-kind='bannerList'] {
  width: min(452px, calc(100vw - 24px));
}

.pt-hoverpop[data-kind='feedList'] {
  width: min(440px, calc(100vw - 24px));
}

.pt-hoverpop[data-kind='historyList'] {
  width: min(480px, calc(100vw - 24px));
}

.pt-hoverpop[data-kind='favPanel'] {
  width: min(660px, calc(100vw - 24px));
}

.pt-hoverpop[data-kind='vipPanel'] {
  width: min(360px, calc(100vw - 24px));
}

.pt-hoverpop[data-kind='accountPanel'] {
  width: min(300px, calc(100vw - 24px));
}

.pt-hp-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.pt-hp-link {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 40px;
  padding: 0 10px;
  border-radius: var(--mui-radius-s);
  color: var(--mui-mat-glass-fg-muted);
  font-size: 14px;
  text-decoration: none;
  transition:
    background-color var(--mui-dur-fast) var(--mui-ease-out),
    color var(--mui-dur-fast) var(--mui-ease-out);
}

.pt-hp-link:hover {
  background: var(--mui-color-overlay-hover);
  color: var(--mui-mat-glass-fg);
}

.pt-hp-link:focus-visible,
.pt-hp-row:focus-visible,
.pt-hp-feed:focus-visible,
.pt-hp-fav:focus-visible,
.pt-hp-banner:focus-visible,
.pt-hp-chip:focus-visible,
.pt-hp-action:focus-visible,
.pt-hp-folder:focus-visible {
  outline: 2px solid var(--mui-color-primary);
  outline-offset: -2px;
}

.pt-hp-banner-wrap {
  display: flex;
  gap: 12px;
  align-items: flex-start;
}

.pt-hp-banners {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  flex: 1 1 auto;
  min-width: 0;
}

.pt-hp-banner {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  border-radius: var(--mui-radius-s);
  overflow: hidden;
  color: var(--mui-mat-glass-fg-muted);
  text-decoration: none;
  transition: color var(--mui-dur-fast) var(--mui-ease-out);
}

.pt-hp-banner:hover {
  color: var(--mui-mat-glass-fg);
}

.pt-hp-banner:first-child {
  grid-column: span 2;
}

.pt-hp-banner img {
  display: block;
  width: 100%;
  aspect-ratio: 16 / 9;
  object-fit: cover;
  border-radius: var(--mui-radius-s);
}

.pt-hp-banner__title {
  font-size: 12px;
  line-height: 1.35;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pt-hp-side {
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex: 0 0 132px;
  min-width: 0;
}

.pt-hp-side__title {
  color: var(--mui-mat-glass-fg-muted);
  font-size: 11px;
  font-weight: 600;
  line-height: 1.4;
}

.pt-hp-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  height: 32px;
  padding: 0 6px;
  border-radius: var(--mui-radius-s);
  color: var(--mui-mat-glass-fg-muted);
  font-size: 12px;
  text-decoration: none;
  transition:
    background-color var(--mui-dur-fast) var(--mui-ease-out),
    color var(--mui-dur-fast) var(--mui-ease-out);
}

.pt-hp-row:hover {
  background: var(--mui-color-overlay-hover);
  color: var(--mui-mat-glass-fg);
}

.pt-hp-row__icon {
  flex: 0 0 20px;
  width: 20px;
  height: 20px;
  border-radius: var(--mui-radius-xs);
  object-fit: cover;
}

.pt-hp-row__text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pt-hp-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-bottom: 8px;
}

.pt-hp-tab {
  display: inline-flex;
  align-items: center;
  height: 26px;
  padding: 0 8px;
  border: 0;
  border-radius: var(--mui-radius-full);
  background: transparent;
  color: var(--mui-mat-glass-fg-muted);
  font-family: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition:
    background-color var(--mui-dur-fast) var(--mui-ease-out),
    color var(--mui-dur-fast) var(--mui-ease-out);
}

.pt-hp-tab:hover {
  background: var(--mui-color-overlay-hover);
  color: var(--mui-mat-glass-fg);
}

.pt-hp-tab--active {
  background: var(--mui-color-primary-soft);
  color: var(--mui-color-primary-text);
}

.pt-hp-tab--active:hover {
  background: var(--mui-color-primary-soft);
  color: var(--mui-color-primary-text);
}

.pt-hp-feed {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 8px;
  border-radius: var(--mui-radius-s);
  color: inherit;
  text-decoration: none;
  transition: background-color var(--mui-dur-fast) var(--mui-ease-out);
}

.pt-hp-feed:hover {
  background: var(--mui-color-overlay-hover);
}

.pt-hp-feed__avatar {
  flex: 0 0 36px;
  width: 36px;
  height: 36px;
  border-radius: var(--mui-radius-full);
  object-fit: cover;
}

.pt-hp-feed__body {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.pt-hp-feed__name {
  color: var(--mui-mat-glass-fg-muted);
  font-size: 12px;
  line-height: 1.35;
}

.pt-hp-feed__title {
  color: var(--mui-mat-glass-fg);
  font-size: 14px;
  line-height: 1.45;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.pt-hp-feed__time {
  color: var(--mui-mat-glass-fg-muted);
  font-size: 11px;
  line-height: 1.35;
}

.pt-hp-history {
  height: auto;
  min-height: 32px;
  gap: 10px;
  padding: 8px;
  align-items: center;
  transition: opacity var(--mui-dur-fast) var(--mui-ease-out);
  animation: pt-hp-item-in 140ms var(--mui-ease-out);
}

/* 切换历史 tab 的过渡态：旧条目置灰不可点（新内容到达后平滑恢复） */
.pt-hp-historylist--loading .pt-hp-history {
  opacity: 0.42;
  pointer-events: none;
}

.pt-hp-duration {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  height: 20px;
  padding: 0 6px;
  border-radius: var(--mui-radius-xs);
  background: var(--mui-color-overlay-press);
  color: var(--mui-color-on-surface);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  line-height: 1;
}

.pt-hp-history__body {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.pt-hp-history__title {
  color: var(--mui-mat-glass-fg);
  font-size: 14px;
  line-height: 1.45;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.pt-hp-history__meta {
  color: var(--mui-mat-glass-fg-muted);
  font-size: 12px;
  line-height: 1.35;
}

/* ── 收藏浮层（v3.1 重设计）：左收藏夹栏（可滚动）+ 右视频列表（可滚动）+ 底部「全部收藏夹」 ── */
.pt-hp-favlayout {
  display: flex;
  align-items: stretch;
  gap: 12px;
  min-width: 0;
}

.pt-hp-favlayout--single {
  display: block;
}

.pt-hp-favfolders {
  flex: 0 0 184px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  max-height: 420px;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding-right: 8px;
  border-right: 1px solid var(--mui-color-divider);
  scrollbar-width: thin;
}

.pt-hp-favvideos {
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
  max-height: 420px;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding-right: 2px;
  scrollbar-width: thin;
}

/* 多收藏夹布局：视频区最小高度 = 上限，切换收藏夹（视频数不同）时浮层高度不跳（ADR 0074） */
.pt-hp-favlayout:not(.pt-hp-favlayout--single) .pt-hp-favvideos {
  min-height: 420px;
}

/* 切换收藏夹的过渡态（未命中缓存）：旧列表置灰不可点 + 顶部 2px 不确定进度条 */
.pt-hp-favvideos--loading {
  pointer-events: none;
  background-image: linear-gradient(90deg, transparent, var(--mui-color-primary), transparent);
  background-repeat: no-repeat;
  background-size: 38% 2px;
  background-position: 50% 0;
  animation: pt-hp-indeterminate 1.05s ease-in-out infinite;
}

.pt-hp-favvideos--loading > * {
  opacity: 0.42;
}

.pt-hp-fav {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  min-width: 0;
  padding: 8px;
  border-radius: var(--mui-radius-s);
  color: var(--mui-mat-glass-fg);
  font-size: 14px;
  text-decoration: none;
  transition:
    background-color var(--mui-dur-fast) var(--mui-ease-out),
    opacity var(--mui-dur-fast) var(--mui-ease-out);
  animation: pt-hp-item-in 140ms var(--mui-ease-out);
}

.pt-hp-fav:hover {
  background: var(--mui-color-overlay-hover);
}

.pt-hp-fav__thumb {
  position: relative;
  flex: 0 0 128px;
  width: 128px;
  height: 72px;
  border-radius: var(--mui-radius-xs);
  overflow: hidden;
  background: var(--mui-color-overlay-hover);
}

.pt-hp-fav__thumb img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.pt-hp-fav__dur {
  position: absolute;
  right: 4px;
  bottom: 4px;
  display: inline-flex;
  align-items: center;
  height: 18px;
  padding: 0 5px;
  border-radius: var(--mui-radius-xs);
  background: var(--mui-color-surface-inverse);
  color: var(--mui-color-on-surface-inverse);
  font-size: 11px;
  font-weight: 600;
  line-height: 1;
  font-variant-numeric: tabular-nums;
}

.pt-hp-fav__body {
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex: 1 1 auto;
  min-width: 0;
}

.pt-hp-fav__title {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  color: var(--mui-mat-glass-fg);
  font-size: 14px;
  line-height: 1.45;
}

.pt-hp-fav__author {
  color: var(--mui-mat-glass-fg-muted);
  font-size: 12px;
  line-height: 1.4;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pt-hp-favfoot {
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px solid var(--mui-color-divider);
}

.pt-hp-favall {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 36px;
  border-radius: var(--mui-radius-s);
  color: var(--mui-color-primary-text);
  font-size: 13px;
  font-weight: 600;
  text-decoration: none;
  transition: background-color var(--mui-dur-fast) var(--mui-ease-out);
}

.pt-hp-favall:hover {
  background: var(--mui-color-primary-soft);
}

.pt-hp-favall:focus-visible {
  outline: 2px solid var(--mui-color-primary);
  outline-offset: -2px;
}

.pt-hp-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 96px;
  color: var(--mui-mat-glass-fg-muted);
  font-size: 12px;
}

.pt-hp-folder {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex: 0 0 auto;
  width: 100%;
  height: 40px;
  padding: 0 10px;
  border: 0;
  border-radius: var(--mui-radius-s);
  background: transparent;
  color: var(--mui-mat-glass-fg-muted);
  font-family: inherit;
  font-size: 14px;
  text-align: left;
  cursor: pointer;
  transition:
    background-color var(--mui-dur-fast) var(--mui-ease-out),
    color var(--mui-dur-fast) var(--mui-ease-out);
}

.pt-hp-folder:hover {
  background: var(--mui-color-overlay-hover);
  color: var(--mui-mat-glass-fg);
}

.pt-hp-folder--active {
  background: var(--mui-color-primary-soft);
  color: var(--mui-color-primary-text);
  font-weight: 600;
}

.pt-hp-folder--active:hover {
  background: var(--mui-color-primary-soft);
  color: var(--mui-color-primary-text);
}

.pt-hp-folder__name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pt-hp-folder__count {
  flex: 0 0 auto;
  color: var(--mui-mat-glass-fg-muted);
  font-size: 12px;
  font-weight: 400;
  font-variant-numeric: tabular-nums;
}

.pt-hp-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 8px;
}

.pt-hp-chip {
  display: inline-flex;
  align-items: center;
  height: 28px;
  padding: 0 10px;
  border-radius: var(--mui-radius-full);
  background: var(--mui-color-primary-soft);
  color: var(--mui-color-primary-text);
  font-size: 12px;
  font-weight: 600;
  text-decoration: none;
}

.pt-hp-status {
  color: var(--mui-mat-glass-fg-muted);
  font-size: 12px;
  line-height: 1.45;
  margin: 0 0 8px;
}

.pt-hp-actions {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.pt-hp-action {
  display: flex;
  align-items: center;
  width: 100%;
  height: 36px;
  padding: 0 8px;
  border: 0;
  border-radius: var(--mui-radius-s);
  background: transparent;
  color: var(--mui-mat-glass-fg-muted);
  font-family: inherit;
  font-size: 13px;
  text-align: left;
  text-decoration: none;
  cursor: pointer;
  transition:
    background-color var(--mui-dur-fast) var(--mui-ease-out),
    color var(--mui-dur-fast) var(--mui-ease-out);
}

.pt-hp-action:hover {
  background: var(--mui-color-overlay-hover);
  color: var(--mui-mat-glass-fg);
}

.pt-hp-account {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 8px;
}

.pt-hp-account__avatar {
  flex: 0 0 40px;
  width: 40px;
  height: 40px;
  border-radius: var(--mui-radius-full);
  object-fit: cover;
  background: var(--mui-color-primary-soft);
}

.pt-hp-account__name {
  color: var(--mui-color-on-surface);
  font-size: 14px;
  font-weight: 600;
  line-height: 1.35;
}

.pt-hp-account__badge {
  display: inline-flex;
  align-items: center;
  height: 20px;
  padding: 0 6px;
  border-radius: var(--mui-radius-full);
  background: var(--mui-color-primary-soft);
  color: var(--mui-color-primary-text);
  font-size: 11px;
  font-weight: 600;
  line-height: 1;
}

.pt-hp-stats {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 4px;
  margin-bottom: 8px;
}

.pt-hp-stat {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 6px 4px;
  border-radius: var(--mui-radius-s);
  background: var(--mui-color-overlay-hover);
}

.pt-hp-stat__value {
  color: var(--mui-color-on-surface);
  font-size: 13px;
  font-weight: 600;
  line-height: 1.2;
  font-variant-numeric: tabular-nums;
}

.pt-hp-stat__label {
  color: var(--mui-mat-glass-fg-muted);
  font-size: 11px;
  line-height: 1.2;
}

/* ── hover 浮层 v3.1：动态头部 / 直播条 / 分组 / 订阅按钮 / 封面 / 历史缩略图 ── */
.pt-hp-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 8px;
}

.pt-hp-header__title {
  color: var(--mui-color-on-surface);
  font-size: 14px;
  font-weight: 600;
  line-height: 1.35;
  text-decoration: none;
}

.pt-hp-header__title:hover {
  color: var(--mui-color-primary-text);
}

.pt-hp-header__more {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  color: var(--mui-mat-glass-fg-muted);
  font-size: 12px;
  text-decoration: none;
}

.pt-hp-header__more:hover {
  color: var(--mui-color-primary-text);
}

.pt-hp-live {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 8px;
}

.pt-hp-live__item {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  width: 56px;
  min-width: 0;
  padding: 4px 0;
  border-radius: var(--mui-radius-s);
  color: var(--mui-mat-glass-fg-muted);
  font-size: 11px;
  text-decoration: none;
  transition: background-color var(--mui-dur-fast) var(--mui-ease-out);
}

.pt-hp-live__item:hover {
  background: var(--mui-color-overlay-hover);
  color: var(--mui-mat-glass-fg);
}

.pt-hp-live__avatar {
  width: 36px;
  height: 36px;
  border-radius: var(--mui-radius-full);
  object-fit: cover;
  background: var(--mui-color-primary-soft);
}

.pt-hp-live__name {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pt-hp-tip {
  margin: 8px 0 4px;
  color: var(--mui-mat-glass-fg-muted);
  font-size: 11px;
  font-weight: 600;
  line-height: 1.4;
}

.pt-hp-section {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-top: 8px;
  min-width: 0;
}

.pt-hp-section:first-child {
  margin-top: 0;
}

.pt-hp-section__title {
  color: var(--mui-mat-glass-fg-muted);
  font-size: 11px;
  font-weight: 600;
  line-height: 1.4;
}

.pt-hp-match-banners {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  margin-bottom: 8px;
}

.pt-hp-match-banner {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  border-radius: var(--mui-radius-s);
  overflow: hidden;
  color: var(--mui-mat-glass-fg-muted);
  font-size: 12px;
  text-decoration: none;
}

.pt-hp-match-banner img {
  display: block;
  width: 100%;
  aspect-ratio: 16 / 9;
  object-fit: cover;
  border-radius: var(--mui-radius-s);
}

.pt-hp-match-banner__title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pt-hp-match-item {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  padding: 6px;
  border-radius: var(--mui-radius-s);
  transition: background-color var(--mui-dur-fast) var(--mui-ease-out);
}

.pt-hp-match-item:hover {
  background: var(--mui-color-overlay-hover);
}

.pt-hp-match-item__link {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1 1 auto;
  min-width: 0;
  color: inherit;
  text-decoration: none;
}

.pt-hp-match-item__index {
  flex: 0 0 20px;
  width: 20px;
  height: 20px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--mui-radius-xs);
  background: var(--mui-color-primary-soft);
  color: var(--mui-color-primary-text);
  font-size: 11px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.pt-hp-match-item__body {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.pt-hp-match-item__title {
  color: var(--mui-mat-glass-fg);
  font-size: 12px;
  line-height: 1.4;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pt-hp-match-item__meta {
  color: var(--mui-mat-glass-fg-muted);
  font-size: 11px;
  line-height: 1.3;
  font-variant-numeric: tabular-nums;
}

.pt-hp-sub {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 24px;
  padding: 0 10px;
  border: 0;
  border-radius: var(--mui-radius-full);
  background: var(--mui-color-primary-soft);
  color: var(--mui-color-primary-text);
  font-family: inherit;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  transition: background-color var(--mui-dur-fast) var(--mui-ease-out);
}

.pt-hp-sub:hover {
  background: var(--mui-color-overlay-press);
}

.pt-hp-sub--done {
  background: var(--mui-color-overlay-hover);
  color: var(--mui-mat-glass-fg-muted);
}

.pt-hp-feed__body {
  flex: 1 1 auto;
}

.pt-hp-feed__cover {
  flex: 0 0 112px;
  width: 112px;
  height: 63px;
  border-radius: var(--mui-radius-xs);
  object-fit: cover;
}

.pt-hp-history__thumb {
  position: relative;
  flex: 0 0 136px;
  width: 136px;
  height: 76px;
  border-radius: var(--mui-radius-xs);
  overflow: hidden;
  background: var(--mui-color-overlay-hover);
}

.pt-hp-history__thumb img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.pt-hp-history__thumb .pt-hp-duration {
  position: absolute;
  right: 4px;
  bottom: 4px;
  height: 18px;
  padding: 0 5px;
  font-size: 11px;
}

.pt-hp-history__body {
  flex: 1 1 auto;
}

.pt-hp-account__body {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  min-width: 0;
}

.pt-hp-action--danger {
  color: var(--mui-color-error-text);
}

.pt-hp-action--danger:hover {
  background: var(--mui-color-overlay-hover);
  color: var(--mui-color-error-text);
}

/* ── 搜索联想 / 历史 / 热搜 下拉面板（v3.1，MIUIX 柔光玻璃） ── */
.pt-search-panel {
  position: absolute;
  top: calc(100% + 8px);
  left: 0;
  z-index: 12;
  width: min(max(100%, 340px), calc(100vw - 24px));
  max-height: 420px;
  overflow: auto;
  overscroll-behavior: contain;
  padding: 8px;
  border-radius: var(--mui-radius-l);
  background: var(--mui-mat-glass-bg);
  -webkit-backdrop-filter: var(--mui-mat-glass-filter-surface);
  backdrop-filter: var(--mui-mat-glass-filter-surface);
  box-shadow: var(--mui-mat-glass-edge), var(--mui-mat-glass-shadow);
  color: var(--mui-mat-glass-fg);
  font-family: var(--mui-font-sans);
  font-size: 13px;
  text-align: left;
  scrollbar-width: thin;
  box-sizing: border-box;
}

.pt-search-panel[hidden] {
  display: none;
}

.pt-sp-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.pt-sp-item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 36px;
  padding: 6px 10px;
  border: 0;
  border-radius: var(--mui-radius-s);
  background: transparent;
  color: var(--mui-mat-glass-fg-muted);
  font-family: inherit;
  font-size: 13px;
  line-height: 1.4;
  text-align: left;
  cursor: pointer;
  transition:
    background-color var(--mui-dur-fast) var(--mui-ease-out),
    color var(--mui-dur-fast) var(--mui-ease-out);
}

.pt-sp-item:hover,
.pt-sp-item--active {
  background: var(--mui-color-overlay-hover);
  color: var(--mui-mat-glass-fg);
}

.pt-sp-item:focus-visible {
  outline: 2px solid var(--mui-color-primary);
  outline-offset: -2px;
}

.pt-sp-icon {
  color: var(--mui-mat-glass-fg-muted);
}

.pt-sp-text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pt-sp-em {
  color: var(--mui-color-primary-text);
  font-style: normal;
  font-weight: 600;
}

.pt-sp-section + .pt-sp-section {
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--mui-color-divider);
}

.pt-sp-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 2px 6px 6px;
}

.pt-sp-title {
  color: var(--mui-mat-glass-fg-muted);
  font-size: 11px;
  font-weight: 600;
  line-height: 1.4;
  letter-spacing: 0.02em;
}

.pt-sp-clear {
  padding: 2px 6px;
  border: 0;
  border-radius: var(--mui-radius-xs);
  background: transparent;
  color: var(--mui-mat-glass-fg-muted);
  font-family: inherit;
  font-size: 11px;
  cursor: pointer;
  transition:
    background-color var(--mui-dur-fast) var(--mui-ease-out),
    color var(--mui-dur-fast) var(--mui-ease-out);
}

.pt-sp-clear:hover {
  background: var(--mui-color-overlay-hover);
  color: var(--mui-mat-glass-fg);
}

.pt-sp-clear:focus-visible,
.pt-sp-chip__x:focus-visible {
  outline: 2px solid var(--mui-color-primary);
  outline-offset: 1px;
}

.pt-sp-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 0 4px 4px;
}

.pt-sp-chip {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  max-width: 100%;
  height: 28px;
  padding: 0 4px 0 10px;
  border-radius: var(--mui-radius-full);
  background: var(--mui-color-overlay-hover);
  color: var(--mui-mat-glass-fg-muted);
  transition: background-color var(--mui-dur-fast) var(--mui-ease-out);
}

.pt-sp-chip:hover,
.pt-sp-chip--active {
  background: var(--mui-color-primary-soft);
  color: var(--mui-color-primary-text);
}

.pt-sp-chip__main {
  max-width: 160px;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  font-family: inherit;
  font-size: 12px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: pointer;
}

.pt-sp-chip__x {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  padding: 0;
  border: 0;
  border-radius: var(--mui-radius-full);
  background: transparent;
  color: inherit;
  cursor: pointer;
}

.pt-sp-chip__x:hover {
  background: var(--mui-color-overlay-press);
}

.pt-sp-rank {
  flex: 0 0 20px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  border-radius: var(--mui-radius-xs);
  background: var(--mui-color-overlay-hover);
  color: var(--mui-mat-glass-fg-muted);
  font-size: 11px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.pt-sp-rank--top {
  background: var(--mui-color-primary-soft);
  color: var(--mui-color-primary-text);
}

/* ── 滚动条（v3.1，Showcase base.css 同款）：透明轨道 + 8px 圆角 thumb（outline 色，hover 变深） ── */
.pt-popover,
.pt-hoverpop,
.pt-search-panel,
.pt-hp-favfolders,
.pt-hp-favvideos {
  scrollbar-width: thin;
  scrollbar-color: var(--mui-color-outline) transparent;
}

.pt-popover::-webkit-scrollbar,
.pt-hoverpop::-webkit-scrollbar,
.pt-search-panel::-webkit-scrollbar,
.pt-hp-favfolders::-webkit-scrollbar,
.pt-hp-favvideos::-webkit-scrollbar {
  width: 8px;
  height: 8px;
}

.pt-popover::-webkit-scrollbar-track,
.pt-hoverpop::-webkit-scrollbar-track,
.pt-search-panel::-webkit-scrollbar-track,
.pt-hp-favfolders::-webkit-scrollbar-track,
.pt-hp-favvideos::-webkit-scrollbar-track {
  background: transparent;
}

.pt-popover::-webkit-scrollbar-thumb,
.pt-hoverpop::-webkit-scrollbar-thumb,
.pt-search-panel::-webkit-scrollbar-thumb,
.pt-hp-favfolders::-webkit-scrollbar-thumb,
.pt-hp-favvideos::-webkit-scrollbar-thumb {
  background: var(--mui-color-outline);
  border-radius: var(--mui-radius-full);
}

.pt-popover::-webkit-scrollbar-thumb:hover,
.pt-hoverpop::-webkit-scrollbar-thumb:hover,
.pt-search-panel::-webkit-scrollbar-thumb:hover,
.pt-hp-favfolders::-webkit-scrollbar-thumb:hover,
.pt-hp-favvideos::-webkit-scrollbar-thumb:hover {
  background: var(--mui-color-text-tertiary);
}

@container (max-width: 1200px) {
  .pt-nav {
    gap: 8px;
  }

  .pt-entry {
    width: 40px;
  }
}

@container (max-width: 1115px) {
  .pt-links [data-nav='game'],
  .pt-links [data-nav='mall'],
  .pt-links [data-nav='comic'],
  .pt-links [data-nav='esports'] {
    display: none;
  }

  .pt-more {
    display: inline-flex;
  }

  .pt-nav {
    gap: 8px;
  }

  .pt-search {
    flex-basis: 180px;
    min-width: 160px;
    max-width: 340px;
  }

  .pt-entry__label {
    display: none;
  }

  .pt-entry {
    width: 40px;
  }
}

@container (max-width: 955px) {
  .pt-entry[data-entry='vip'],
  .pt-entry[data-entry='dynamic'],
  .pt-entry[data-entry='fav'],
  .pt-entry[data-entry='history'] {
    display: none;
  }

  .pt-account-more {
    display: inline-flex;
  }

  .pt-submit__label {
    display: none;
  }

  .pt-submit {
    width: 40px;
    height: 40px;
    padding: 0;
    border-radius: var(--mui-radius-full);
  }

  .pt-search {
    flex-basis: 160px;
    min-width: 160px;
    max-width: 280px;
    height: 36px;
    padding: 0 6px 0 12px;
    font-size: 13px;
  }

  .pt-search__input {
    font-size: 13px;
  }
}

@container (max-width: 780px) {
  .pt-create__label {
    display: none;
  }

  .pt-create {
    width: 32px;
    padding: 0;
  }

  .pt-nav {
    gap: 6px;
  }
}

@container (max-width: 671px) {
  .pt-links [data-nav='home'] {
    display: none;
  }

  .pt-search {
    display: none;
  }

  .pt-search[data-open='true'] {
    display: flex;
    position: absolute;
    left: 8px;
    right: 8px;
    top: 6px;
    height: 40px;
    min-width: 0;
    max-width: none;
    z-index: 5;
    background: var(--mui-color-surface);
  }

  .pt-search-toggle {
    display: inline-flex;
  }

  .pt-logo__name {
    display: none;
  }
}

@container (max-width: 560px) {
  .pt-shell {
    padding: 8px 8px 0;
  }

  .pt-nav {
    padding: 0 8px;
    gap: 6px;
  }
}

@container (max-width: 464px) {
  .pt-avatar {
    flex-basis: 28px;
    width: 28px;
    height: 28px;
  }

  .pt-entry {
    width: 36px;
  }
}

@container (max-width: 420px) {
  .pt-account-more {
    width: 36px;
  }

  .pt-logo__name {
    display: none;
  }
}

@media (max-width: 1023px) {
  .pt-nav {
    height: 48px;
    border-radius: 22px;
  }
}

@media (max-width: 767px) {
  .pt-nav {
    height: 44px;
    border-radius: 20px;
  }
}

@media (min-width: 768px) {
  .pt-shell {
    padding-inline: 24px;
  }
}

@media (min-width: 1024px) {
  .pt-shell {
    padding-inline: 32px;
  }
}

@media (min-width: 1200px) {
  .pt-shell {
    padding-inline: 40px;
  }
}

@media (min-width: 1440px) {
  .pt-shell {
    padding-inline: 48px;
  }
}

@media (min-width: 1920px) {
  .pt-shell {
    padding-inline: 64px;
  }
}

@media (max-width: 559px) {
  .pt-shell {
    padding: 8px 8px 0;
  }
}

@keyframes pt-hp-item-in {
  from {
    opacity: 0;
    transform: translateY(2px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}

@keyframes pt-hp-indeterminate {
  0% {
    background-position: -40% 0;
  }
  100% {
    background-position: 165% 0;
  }
}

:host([data-motion='off']) .pt-nav *,
:host([data-motion='off']) .pt-popover *,
:host([data-motion='off']) .pt-hoverpop * {
  transition-duration: 0s !important;
  animation-duration: 0s !important;
}

@media (prefers-reduced-motion: reduce) {
  .pt-nav *,
  .pt-popover *,
  .pt-hoverpop * {
    transition-duration: 0s !important;
    animation-duration: 0s !important;
  }
}

@media (prefers-reduced-transparency: reduce) {
  .pt-nav::before,
  .pt-popover,
  .pt-hoverpop,
  .pt-search-panel {
    background: var(--mui-color-surface);
    -webkit-backdrop-filter: none;
    backdrop-filter: none;
  }
}

@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
  .pt-nav::before,
  .pt-popover,
  .pt-hoverpop,
  .pt-search-panel {
    background: var(--mui-color-surface);
    -webkit-backdrop-filter: none;
    backdrop-filter: none;
  }
}
`;
