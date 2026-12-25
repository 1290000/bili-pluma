/**
 * 共享 UI kit 令牌（`--mui-*`）的 shadow 作用域重写 —— 纯函数，无 DOM 依赖。
 *
 * 为什么不能复用 `scopeTokensCssForShadow`（`src/content/home-beautify/css.ts`）：
 * `--pluma-*` 的 `src/design/tokens.css` 只有两处 `:host,\n:root {` 形状；
 * `--mui-*` 的选择器是 `:root, [data-theme='light']` / `:root[data-theme='dark'], [data-theme='dark']` /
 * 多个 `:root {`（含 `@media (prefers-reduced-motion: reduce)` 里的缩进版）——
 * 形态不同，必须单独重写。
 *
 * 重写规则（先把注释整段剥掉，避免注释里的 `:root` 被误改 / 残留）：
 * | 原文 | 重写为 |
 * | --- | --- |
 * | `:root,\n[data-theme='light'] {` | `:host, [data-theme='light'] {` |
 * | `:root[data-theme='dark'],\n[data-theme='dark'] {` | `:host([data-theme='dark']), [data-theme='dark'] {` |
 * | `:root {`（含缩进版） | `:host {`（保留缩进） |
 * | `:root[data-motion='off'] {` | `:host([data-motion='off']) {` |
 *
 * 深色块写在浅色块之后且特异性更高（`:host([data-theme='dark'])` (0,2,0) > `:host` (0,1,0)），
 * 与 Showcase 的 `:root[data-theme='dark']` > `:root` 同构。
 */

/** 剥掉 CSS 注释（`/* … *\/`）；非字符串 / 空串 → 空串。 */
export function stripCssComments(css: string): string {
  if (typeof css !== 'string' || css === '') return '';
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

const LIGHT_SELECTOR = /^([ \t]*):root,\r?\n[ \t]*\[data-theme='light'\]\s*\{/gm;
const DARK_SELECTOR = /^([ \t]*):root\[data-theme='dark'\],\r?\n[ \t]*\[data-theme='dark'\]\s*\{/gm;
const MOTION_SELECTOR = /^([ \t]*):root\[data-motion='off'\]\s*\{/gm;
const ROOT_SELECTOR = /^([ \t]*):root\s*\{/gm;

/**
 * 把 `src/ui-kit/tokens.css` 的原文收敛成**可注入 closed shadow root** 的令牌文本。
 *
 * 输出：无注释、无 `:root`（全部换成 `:host` / `:host(...)`）；`@media (prefers-color-scheme…)`
 * 之类媒体查询原样保留（本文件没有，只有 `prefers-reduced-motion`）。
 */
export function scopeKitTokensForShadow(tokensCss: string): string {
  if (typeof tokensCss !== 'string' || tokensCss === '') return '';
  return stripCssComments(tokensCss)
    .replace(LIGHT_SELECTOR, "$1:host, [data-theme='light'] {")
    .replace(DARK_SELECTOR, "$1:host([data-theme='dark']), [data-theme='dark'] {")
    .replace(MOTION_SELECTOR, "$1:host([data-motion='off']) {")
    .replace(ROOT_SELECTOR, '$1:host {')
    .trim();
}
