/**
 * 首页美化 CSS 生成（v2，纯函数，无 DOM / 无 chrome 依赖）。
 *
 * 输入：`tokens.css` 原始文本 + `HomeBeautifySettings`。
 * 输出：一段可直接塞进 `<style id="pluma-home-beautify-style">` 的 CSS 文本。
 *
 * ## 硬约束（PLAN §3.6 / §5）
 *
 * 1. **所有规则挂在 `html[data-pluma-home-beautify='on']` 下**；关闭美化时整个
 *    `<style>` 被移除，变量零残留（`scopeTokensCss` 把 tokens.css 的两处
 *    `:host, :root` 重写成作用域根，并删掉 `color-scheme` 声明）。
 * 2. **生成规则里不出现 hex / rgb() / rgba() / hsl() 字面量，也不出现 `url(`** ——
 *    颜色只引用 `var(--pluma-*)` / `var(--pluma-home-*)`；壁纸只有 tokens 里的
 *    渐变一层（v3 删纹理层；不再读任何图片 URL）。
 * 3. **glass-only（v3.1 性能修订）**：页面级样式不再常驻任何 `backdrop-filter`
 *    （轮播宽卡改用半透卡面 `--pluma-home-card-bg`）；柔光玻璃（`backdrop-filter`）只保留在
 *    Shadow 内的顶栏（`.pt-nav::before`）与弹层（`.pt-popover` / `.pt-hoverpop`）。
 * 4. **`!important` 白名单只有四处**：① 隐藏原顶栏 / 频道栏的 `display: none`；
 *    ② motion 关 / `prefers-reduced-motion` 的 `transition-duration: 0s`；
 *    ③ 原 `.roll-btn` 的 `opacity` / `pointer-events`；④ 隐藏右侧悬浮栏的广告卡 / 反馈客服块
 *    （`.fixed-card` / `.storage-box` 的 `display: none`）。
 *    v3 的全宽网格 / floor 统一 / 轮播方案 E **不加** `!important`（先靠特异性，
 *    真机被 B站 规则压过再加并记录）。
 */

import {
  normalizeHomeBeautifySettings,
  type HomeBeautifySettings,
} from '@shared/types/home-beautify';
import {
  CHANNEL_ICONS_SELECTOR,
  CONTAINER_SELECTOR,
  FEED2_SELECTOR,
  FEED_ASIDE_SELECTOR,
  FEED_CARD_SELECTOR,
  FEED_MAIN_SELECTOR,
  FIXED_CHANNEL_SELECTOR,
  FLOOR_CARD_BADGE_SELECTOR,
  FLOOR_CARD_COVER_SELECTOR,
  FLOOR_CARD_INFO_SELECTOR,
  FLOOR_CARD_INNER_SELECTOR,
  FLOOR_CARD_LAYER_SELECTOR,
  FLOOR_CARD_LIVING_SELECTOR,
  FLOOR_CARD_SELECTOR,
  FLOOR_CARD_SURFACE_SELECTOR,
  FLOOR_CARD_TITLE_SELECTOR,
  HEADER_CHANNEL_SELECTOR,
  HEADER_SELECTOR,
  LIVE_CARD_COVER_SELECTOR,
  LIVE_CARD_INFO_SELECTOR,
  LIVE_CARD_LIVING_SELECTOR,
  LIVE_CARD_SELECTOR,
  LIVE_CARD_SKELETON_COVER_SELECTOR,
  LIVE_CARD_SKELETON_INFO_SELECTOR,
  LIVE_CARD_STATS_SELECTOR,
  LIVE_CARD_TITLE_SELECTOR,
  LIVE_CARD_UNAME_SELECTOR,
  LIVE_CARD_WRAP_SELECTOR,
  PALETTE_HIDE_SELECTOR,
  PALETTE_KEEP_SELECTORS,
  PALETTE_WRAP_SELECTOR,
  RESULTBAR_CLASS,
  RESULTBAR_COUNT_CLASS,
  RESULTBAR_ROLL_CLASS,
  RIGHT_CHANNEL_SELECTOR,
  ROLL_BTN_SELECTOR,
  ROOT_ATTR,
  SWIPE_SELECTOR,
  VIDEO_CARD_BOTTOM_SELECTOR,
  VIDEO_CARD_COVER_PICTURE_SELECTOR,
  VIDEO_CARD_COVER_SELECTOR,
  VIDEO_CARD_COVER_WRAP_SELECTOR,
  VIDEO_CARD_DURATION_SELECTOR,
  VIDEO_CARD_INFO_SELECTOR,
  VIDEO_CARD_MASK_SELECTOR,
  VIDEO_CARD_OWNER_SELECTOR,
  VIDEO_CARD_SELECTOR,
  VIDEO_CARD_SKELETON_COVER_SELECTOR,
  VIDEO_CARD_SKELETON_SELECTOR,
  VIDEO_CARD_STATS_SELECTOR,
  VIDEO_CARD_TITLE_SELECTOR,
} from './selectors';

/** 生成 CSS 的入参（`tokensCss` 由入口以 `?raw` 传入；content 子模块不 import `@design/*`） */
export interface HomeBeautifyCssOptions {
  tokensCss: string;
}

/** 作用域根（与 `scopeTokensCss` 重写出来的选择器一致） */
const SCOPE = `html[${ROOT_ATTR}='on']`;

/** 与 `tokens.css` 一致的两处 `:host, :root {`（缩进保留；`gm` 多行） */
const ROOT_SELECTOR_PATTERN = /^([ \t]*):host,\r?\n[ \t]*:root\s*\{/gm;

/** `color-scheme: light dark;` 声明行（只匹配行首声明，不会碰 `@media (prefers-color-scheme: dark)`） */
const COLOR_SCHEME_DECLARATION_PATTERN = /^[ \t]*color-scheme\s*:[^;\n]*;[ \t]*\r?\n?/gm;

/**
 * 把 `tokens.css` 的原始文本收敛成**只作用于首页美化根属性**的令牌块。
 *
 * 做三件事：
 * 1. 删掉全部 CSS 注释（注释里提到 `:host` / `:root`，不删的话「结果里无 `:host`、无 `:root`」不成立）；
 * 2. 精确重写两处 `:host,\n:root {` → `html[data-pluma-home-beautify='on'] {`（缩进保留）；
 * 3. 删掉 `color-scheme: light dark;` 声明行 —— 否则会把 B站 `html` 的
 *    `color-scheme: normal` 改掉，影响原生控件 / 滚动条。
 *
 * 深色 `@media (prefers-color-scheme: dark) { … }` 块原样保留。
 */
export function scopeTokensCss(tokensCss: string): string {
  if (typeof tokensCss !== 'string' || tokensCss === '') return '';
  const withoutComments = tokensCss.replace(/\/\*[\s\S]*?\*\//g, '');
  const scoped = withoutComments.replace(ROOT_SELECTOR_PATTERN, `$1html[${ROOT_ATTR}='on'] {`);
  return scoped.replace(COLOR_SCHEME_DECLARATION_PATTERN, '').trim();
}

/**
 * 为 Shadow DOM（顶栏宿主，T03 使用）收敛令牌文本：
 * 剥注释 → 两处 `:host,\n:root {` 重写为 `:host {` → **保留** `color-scheme` 声明
 * （只影响 Shadow 内原生控件，与页面级 `scopeTokensCss` 不同）。
 *
 * 结果里没有 `:root` 残留；深色 `@media (prefers-color-scheme: dark)` 块保留。
 */
export function scopeTokensCssForShadow(tokensCss: string): string {
  if (typeof tokensCss !== 'string' || tokensCss === '') return '';
  const withoutComments = tokensCss.replace(/\/\*[\s\S]*?\*\//g, '');
  return withoutComments.replace(ROOT_SELECTOR_PATTERN, '$1:host {').trim();
}

/** 右侧悬浮栏保留的三个按钮（稍后再看 / 刷新内容 / 回到顶部）→ 各自完整选择器 */
function paletteKeepSelectors(): string[] {
  return PALETTE_KEEP_SELECTORS.map((selector) => `${SCOPE} ${PALETTE_WRAP_SELECTOR} ${selector}`);
}

/**
 * 强特异性基（压过 B站 带 `[data-v]` 的多类名规则；实测 B站 对 `.watchlater-pip-button-inner` 等
 * 内层元素的 background / padding / justify-content 声明比 `html[attr] .palette-button-wrap .x` 更高）：
 * `:is(.palette-button-outer .palette-button-inner, body)` 优先走 outer 链（特异性 +2 类），
 * 若某版本没有 outer 包装则退到 `body`（至少仍能命中）。
 */
function paletteStrongBase(): string {
  return `${SCOPE} :is(.palette-button-outer .palette-button-inner, body) ${PALETTE_WRAP_SELECTOR}`;
}

/** 右侧悬浮栏保留按钮的内部容器（清掉 B站 的实色底/圆角/内边距，统一走外层玻璃壳） */
function paletteInnerSelectors(): string[] {
  const base = paletteStrongBase();
  return [
    `${base} .watchlater-pip-button-inner-wrap`,
    `${base} .watchlater-pip-button-inner`,
    `${base} .flexible-roll-btn-inner`,
    `${base} .to-top-btn .float-button`,
  ];
}

/**
 * 根变量块：圆角 / 封面圆角 / 背景透明度 / 动效时长 / 卡片底色 +
 * v3 网格几何（`--pluma-home-gutter` 默认 16、`--pluma-home-cols` 默认 2）。
 */
export function buildRootVars(settings: HomeBeautifySettings): string {
  return [
    `${SCOPE} {`,
    `  --pluma-home-card-radius: ${settings.cardRadius}px;`,
    `  --pluma-home-cover-radius: max(0px, calc(var(--pluma-home-card-radius) - 4px));`,
    `  --pluma-home-bg-alpha: ${settings.bgAlpha};`,
    `  --pluma-home-motion-duration: ${settings.motion ? '150ms' : '0s'};`,
    `  --pluma-home-card-bg: var(--pluma-home-glass-card-bg);`,
    `  --pluma-home-gutter: 16px;`,
    `  --pluma-home-cols: 2;`,
    `}`,
  ].join('\n');
}

/**
 * v3 网格断点（纯数字变量，不含颜色）：
 * <768 2 列 / 768–1023 3 列 / 1024–1279 4 列 / ≥1280 5 列。
 * gutter（与顶栏 `.pt-shell` 同值，v3.1 加大以拉开卡片与窗口边界的距离）：
 * 16 / 24（≥768）/ 32（≥1024）/ 40（≥1280）/ 48（≥1440）/ 64（≥1920）。
 */
export function buildGridBreakpointVars(): string {
  return [
    `@media (min-width: 768px) {`,
    `  ${SCOPE} {`,
    `    --pluma-home-cols: 3;`,
    `    --pluma-home-gutter: 24px;`,
    `  }`,
    `}`,
    `@media (min-width: 1024px) {`,
    `  ${SCOPE} {`,
    `    --pluma-home-cols: 4;`,
    `    --pluma-home-gutter: 32px;`,
    `  }`,
    `}`,
    `@media (min-width: 1280px) {`,
    `  ${SCOPE} {`,
    `    --pluma-home-cols: 5;`,
    `    --pluma-home-gutter: 40px;`,
    `  }`,
    `}`,
    `@media (min-width: 1440px) {`,
    `  ${SCOPE} {`,
    `    --pluma-home-gutter: 48px;`,
    `  }`,
    `}`,
    `@media (min-width: 1920px) {`,
    `  ${SCOPE} {`,
    `    --pluma-home-gutter: 64px;`,
    `  }`,
    `}`,
  ].join('\n');
}

/** 隐藏原顶栏 / 频道栏（整块消失；内容从 y=76 开始） */
function buildHideRules(): string {
  return [
    `${SCOPE} ${HEADER_SELECTOR},`,
    `${SCOPE} ${FIXED_CHANNEL_SELECTOR},`,
    `${SCOPE} ${HEADER_CHANNEL_SELECTOR},`,
    `${SCOPE} ${CHANNEL_ICONS_SELECTOR},`,
    `${SCOPE} ${RIGHT_CHANNEL_SELECTOR} {`,
    `  display: none !important;`,
    `}`,
  ].join('\n');
}

/**
 * 壁纸（仅渐变一层，v3 删纹理）+ `#app` 表面 `color-mix` 与 clear 76px。
 *
 * ⚠️ v3.1 性能：壁纸不再用 `body { background-attachment: fixed }`（滚动时整页重绘 → 卡顿），
 * 改为 `body::before` 的 `position: fixed` 独立合成层（滚动不重绘）；`body` 自身背景图清空。
 * `body::before` 用 `z-index: -1`：宿主/根 stacking context 里画在 `#app` 半透明表面之下、
 * 画布之上（`#app` 不建 stacking context，负 z-index 子层不会盖住它的背景）。
 */
export function buildPageRules(): string {
  const pageSurface =
    'color-mix(in srgb, var(--pluma-home-page-surface) calc(var(--pluma-home-bg-alpha, 100) * 1%), transparent)';
  return [
    `${SCOPE} body {`,
    `  background-image: none;`,
    `}`,
    `${SCOPE} body::before {`,
    `  content: '';`,
    `  position: fixed;`,
    `  inset: 0;`,
    `  z-index: -1;`,
    `  pointer-events: none;`,
    `  background-image: var(--pluma-home-wallpaper-gradient);`,
    `  background-size: cover;`,
    `  background-position: center;`,
    `}`,
    `${SCOPE} #app {`,
    `  padding-top: 76px;`,
    `  background: ${pageSurface};`,
    `}`,
  ].join('\n');
}

/**
 * 评论区宿主（`bili-comments` open shadow）CSS 变量重映射声明（视频详情页 / 动态详情页共用）。
 *
 * 评论树 / IP 属地 / 楼中楼都跑在 `bili-comments` 的 open shadow 里（Pluma 现有功能），
 * 页面 CSS 进不去 shadow；但 CSS 变量会继承穿透 shadow 边界 —— 在宿主上改写
 * `--text1/2/3`、`--bg1/3`、`--brand_blue*`、`--graph_bg_*`、`--line_regular`、`--Ga1`、
 * `--bili-comments-font-size-*`、`--bili-comment-picutres-border-radius` 即可把评论组件
 * 的配色 / 字号 / 图片圆角对齐到 MIUIX，且零 JS 注入、零结构改动。
 *
 * 返回带 2 空格缩进的声明行（供各页 CSS 直接 spread 进宿主规则块）。
 */
export function buildCommentShadowVars(): string[] {
  return [
    `  --text1: var(--pluma-home-card-title);`,
    `  --text2: var(--pluma-home-card-meta);`,
    `  --text3: var(--pluma-home-card-meta);`,
    `  --text4: color-mix(in srgb, var(--pluma-home-card-meta) 55%, transparent);`,
    `  --bg1: var(--pluma-home-page-surface);`,
    `  --bg1_float: var(--pluma-home-page-surface);`,
    `  --bg2: var(--pluma-home-accent-soft);`,
    `  --bg3: var(--pluma-home-accent-soft);`,
    `  --brand_blue: var(--pluma-home-accent-fill-text);`,
    `  --brand_blue_rgb: var(--pluma-home-accent-fill-rgb);`,
    `  --brand_blue_thin: var(--pluma-home-accent-soft);`,
    // B站 评论区的品牌粉（UP 主名 / 置顶 / 高亮）→ 强调色（评论树 / IP 属地只消费文本色，不受影响）
    `  --brand_pink: var(--pluma-home-accent-soft-text);`,
    `  --brand_pink_thin: var(--pluma-home-accent-soft);`,
    `  --graph_bg_regular: var(--pluma-home-accent-soft);`,
    `  --graph_bg_thick: var(--pluma-line);`,
    `  --graph_weak: var(--pluma-line);`,
    `  --line_regular: var(--pluma-line);`,
    `  --line_light: var(--pluma-line);`,
    `  --text_link: var(--pluma-home-accent-soft-text);`,
    `  --Ga1: var(--pluma-line);`,
    `  --Or1: var(--pluma-home-accent-soft);`,
    `  --Or5: var(--pluma-home-accent-soft-text);`,
    `  --bili-comments-font-size-title: 18px;`,
    `  --bili-comments-font-size-count: 13px;`,
    `  --bili-comments-font-size-sort: 13px;`,
    `  --bili-comments-font-size-name: 13px;`,
    `  --bili-comments-font-size-content: 15px;`,
    `  --bili-comment-picutres-border-radius: 12px;`,
  ];
}

/**
 * v3 全宽网格：覆写 B站 的 1180 限宽（main / feed2 / aside）→ 内容区 = 视口 − 2×gutter；
 * 列数按断点变量 `--pluma-home-cols`（上限 5），gap 16。
 */
function buildGridRules(): string {
  return [
    `${SCOPE} ${FEED_MAIN_SELECTOR} {`,
    `  max-width: none;`,
    `  width: 100%;`,
    `  padding-inline: var(--pluma-home-gutter);`,
    `}`,
    `${SCOPE} ${FEED2_SELECTOR},`,
    `${SCOPE} ${FEED_ASIDE_SELECTOR} {`,
    `  width: 100%;`,
    `  max-width: none;`,
    `  padding-inline: 0;`,
    `}`,
    `${SCOPE} ${CONTAINER_SELECTOR} {`,
    `  display: grid;`,
    `  grid-template-columns: repeat(var(--pluma-home-cols), minmax(0, 1fr));`,
    `  gap: 16px;`,
    `  width: 100%;`,
    `  max-width: none;`,
    `  margin: 0;`,
    `}`,
    `${SCOPE} ${FEED_CARD_SELECTOR} {`,
    `  min-width: 0;`,
    `}`,
  ].join('\n');
}

/**
 * 轮播宽卡 + v3 方案 E：内部高度链 100% 填满 2×2 槽位。
 *
 * 79px = 实测页脚高 79.2px（`title bottom 42 + 25`、`dots bottom 20 + 16`；
 * 证据 `.tmp/home-beautify-v3/probe/swipe-fix-test2.png`）→ 图片区 `calc(100% - 79px)`，
 * 页脚（B站 绝对定位贴底）不被遮挡。先不加 `!important`（真机被 B站 压过再加）。
 *
 * ⚠️ v3.1 性能：去掉 `.recommended-swipe` 的 `backdrop-filter`（~500×470 大面积模糊在滚动时
 * 每帧重算，是「上下滑动很卡」的主因之一）→ 改用半透卡面 `--pluma-home-card-bg`（0.82）+ 细边 + 阴影，
 * 与普通卡片同一套玻璃观感（不模糊）。柔光玻璃（backdrop-filter）只保留在 Shadow 内的顶栏与弹层。
 */
function buildSwipeRules(): string {
  return [
    `${SCOPE} ${SWIPE_SELECTOR} {`,
    `  grid-column: span 2;`,
    `  width: auto;`,
    `  max-width: none;`,
    `  overflow: hidden;`,
    `  background: var(--pluma-home-card-bg);`,
    `  border-radius: var(--pluma-home-card-radius);`,
    `  box-shadow: var(--pluma-home-card-edge), var(--pluma-elevation-glow);`,
    `  transition: transform var(--pluma-home-motion-duration) var(--pluma-ease),`,
    `    box-shadow var(--pluma-home-motion-duration) var(--pluma-ease);`,
    `}`,
    `${SCOPE} .recommended-swipe-core,`,
    `${SCOPE} .recommended-swipe-shim,`,
    `${SCOPE} .recommended-swipe-body,`,
    `${SCOPE} .recommended-swipe-body-normal,`,
    `${SCOPE} .recommended-swipe-body-normal .carousel,`,
    `${SCOPE} .recommended-swipe-body-normal .carousel-container,`,
    `${SCOPE} .recommended-swipe-body-normal .vui_carousel,`,
    `${SCOPE} .recommended-swipe-body-normal .vui_carousel__slides,`,
    `${SCOPE} .recommended-swipe-body-normal .vui_carousel__slide {`,
    `  height: 100%;`,
    `}`,
    `${SCOPE} .recommended-swipe-body {`,
    `  border-radius: var(--pluma-home-card-radius);`,
    `}`,
    `${SCOPE} .recommended-swipe .carousel-area {`,
    `  height: calc(100% - 79px);`,
    `}`,
    `${SCOPE} .recommended-swipe .carousel-area-img {`,
    `  height: 100%;`,
    `}`,
    `${SCOPE} .recommended-swipe .carousel-area-img img {`,
    `  width: 100%;`,
    `  height: 100%;`,
    `  object-fit: cover;`,
    `}`,
  ].join('\n');
}

/** 普通视频卡：半透卡面 + 圆角 + padding 4 + 封面圆角 + 标题/元数据/角标层级（首页 / 搜索页共用） */
export function buildVideoCardRules(cardSelector: string = VIDEO_CARD_SELECTOR): string {
  const card = `${SCOPE} ${cardSelector}`;
  return [
    `${card} {`,
    `  background: var(--pluma-home-card-bg);`,
    `  border-radius: var(--pluma-home-card-radius);`,
    `  padding: 4px;`,
    `  box-shadow: var(--pluma-home-card-edge), var(--pluma-elevation-glow);`,
    `  backdrop-filter: none;`,
    `  transition: transform var(--pluma-home-motion-duration) var(--pluma-ease),`,
    `    box-shadow var(--pluma-home-motion-duration) var(--pluma-ease);`,
    `}`,
    `${card} ${VIDEO_CARD_COVER_WRAP_SELECTOR} {`,
    // 实测：B站 封面 `<picture class="v-img bili-video-card__cover">` 是 position:absolute，
    // 包含块原本在更外层的 `__image`（wrap 是 static）→ 只给 wrap 加圆角/overflow 裁不到封面图。
    // 这里把 wrap 设为 relative 让 overflow 生效，同时把圆角直接下放到封面各层（见下）。
    `  position: relative;`,
    `  border-radius: var(--pluma-home-cover-radius);`,
    `  overflow: hidden;`,
    `}`,
    // 封面三层（外层 __image / wrap / picture.__cover）统一圆角：B站 给 `__image` 与 `__cover`
    // 写死 6px（且 __cover 自带 overflow:hidden）→ 不覆盖的话封面视觉圆角只有 6px，与卡片 16~24px 不匹配
    `${card} ${VIDEO_CARD_COVER_SELECTOR},`,
    `${card} ${VIDEO_CARD_COVER_PICTURE_SELECTOR},`,
    `${card} ${VIDEO_CARD_COVER_PICTURE_SELECTOR} img {`,
    `  border-radius: var(--pluma-home-cover-radius);`,
    `}`,
    `${card} ${VIDEO_CARD_COVER_PICTURE_SELECTOR} {`,
    `  overflow: hidden;`,
    `}`,
    // 遮罩层（含 stats 渐变）同样裁成封面圆角，避免底部两角露出直角
    `${card} ${VIDEO_CARD_MASK_SELECTOR} {`,
    `  border-radius: var(--pluma-home-cover-radius);`,
    `  overflow: hidden;`,
    `}`,
    `${card} ${VIDEO_CARD_STATS_SELECTOR} {`,
    `  border-radius: 0 0 var(--pluma-home-cover-radius) var(--pluma-home-cover-radius);`,
    `  font-variant-numeric: tabular-nums;`,
    `}`,
    `${card} ${VIDEO_CARD_DURATION_SELECTOR} {`,
    `  padding: 1px 6px;`,
    `  border-radius: var(--pluma-radius-control);`,
    `  background: var(--pluma-home-badge-bg);`,
    `  color: var(--pluma-home-badge-text);`,
    `  font-size: var(--pluma-font-caption);`,
    `  line-height: 1.4;`,
    `  font-variant-numeric: tabular-nums;`,
    `}`,
    `${card} ${VIDEO_CARD_INFO_SELECTOR} {`,
    // 搜索页卡片 `__info` 默认是 flex + margin-top 10 → 统一成首页规格（block + 8px，与首页实测一致）
    `  display: block;`,
    `  margin-top: 8px;`,
    `  padding: 2px 6px 6px;`,
    `  min-width: 0;`,
    `}`,
    `${card} ${VIDEO_CARD_TITLE_SELECTOR} {`,
    `  display: -webkit-box;`,
    `  -webkit-line-clamp: 2;`,
    `  -webkit-box-orient: vertical;`,
    `  overflow: hidden;`,
    // v3.1：B站 给标题留了 44px 高（2 行 40.5px + 3.5px）→ 第三行顶部会露出「一点点字」；
    // 固定两行整高（2 × 1.35em = 2.7em）：既挡住第三行，又让**单行标题也占满两行** →
    // UP 主 / 日期（`__info--bottom`，margin-top 4）永远落在第二行标题下方（v3.1 修 2）
    `  height: 2.7em;`,
    `  color: var(--pluma-home-card-title);`,
    `  font-size: var(--pluma-font-title);`,
    `  font-weight: 500;`,
    `  line-height: 1.35;`,
    `}`,
    `${card} ${VIDEO_CARD_OWNER_SELECTOR},`,
    `${card} ${VIDEO_CARD_BOTTOM_SELECTOR} {`,
    `  color: var(--pluma-home-card-meta);`,
    `  font-size: 12px;`,
    `  line-height: 1.45;`,
    `}`,
  ].join('\n');
}

/**
 * floor 卡（赛事 / 直播 / 广告）：v3 与普通 `.bili-video-card.is-rcmd` 完全统一 ——
 * 卡面 padding 4 + 圆角 + 细边 + glow；inner 去掉 1px 内缩 / 独立底色；
 * 封面宽 100% + 16:9（212×119.25 @220 卡宽）；info padding `2px 6px 6px`；
 * 标题 15px/1.35/500 **固定两行**（`height: 2.7em`，单行也占满两行）；副文 12px/1.45 muted；
 * badge 绝对定位小 pill 叠加（z-index 4，压过封面 picture 的 3）；标题里的「直播中」`.living`
 * 绝对定位叠封面右上（不挤标题行）。`.layer` 置透明；不铺 blur。
 *
 * ⚠️ `.floor-card-inner` / `.layer` / `.badge` 必须带 `.floor-card.single-card` 层级
 * （`html[on] .floor-single-card .floor-card.single-card …`）：QA 实测 B站 自身规则
 * 特异性 > (0,3,1)，漏掉这一层会被压回 r6 / 白底 / 灰 layer。
 */
function buildFloorCardRules(): string {
  const floor = `${SCOPE} ${FLOOR_CARD_SELECTOR}`;
  const surface = `${floor} ${FLOOR_CARD_SURFACE_SELECTOR}`;
  const transition = [
    `  transition: transform var(--pluma-home-motion-duration) var(--pluma-ease),`,
    `    box-shadow var(--pluma-home-motion-duration) var(--pluma-ease);`,
  ];
  return [
    // hover 位移在根 `.floor-single-card`、shadow 在 surface → 两处都声明 transition
    `${floor} {`,
    ...transition,
    `}`,
    `${surface} {`,
    `  padding: 4px;`,
    // P5：B站 `.floor-card.single-card` 带 0.909px border（吃宽 1.82 → cover 241.08 vs 视频卡 242.9）
    `  border: 0;`,
    `  background: var(--pluma-home-card-bg);`,
    `  border-radius: var(--pluma-home-card-radius);`,
    `  box-shadow: var(--pluma-home-card-edge), var(--pluma-elevation-glow);`,
    ...transition,
    `}`,
    // 去掉 inner 的 1px 内缩 / 独立底色（B站 默认 r6 白底）
    `${surface} ${FLOOR_CARD_INNER_SELECTOR} {`,
    `  background: transparent;`,
    `  border: 0;`,
    `  border-radius: 0;`,
    `  box-shadow: none;`,
    `  padding: 0;`,
    `  height: auto;`,
    `}`,
    `${floor} ${FLOOR_CARD_COVER_SELECTOR} {`,
    `  position: relative;`,
    `  width: 100%;`,
    `  height: auto;`,
    `  aspect-ratio: 16 / 9;`,
    `  border-radius: var(--pluma-home-cover-radius);`,
    `  overflow: hidden;`,
    `}`,
    `${floor} ${FLOOR_CARD_INFO_SELECTOR} {`,
    `  padding: 2px 6px 6px;`,
    `  background: transparent;`,
    `  border-radius: 0;`,
    `  height: auto;`,
    `}`,
    `${floor} ${FLOOR_CARD_TITLE_SELECTOR} {`,
    `  display: -webkit-box;`,
    `  -webkit-line-clamp: 2;`,
    `  -webkit-box-orient: vertical;`,
    `  overflow: hidden;`,
    // 固定两行整高（同视频卡 `__info--tit`）→ 单行标题也占满两行，副文（UP 主）与视频卡同基线
    `  height: 2.7em;`,
    `  margin: 0;`,
    `  color: var(--pluma-home-card-title);`,
    `  font-size: var(--pluma-font-title);`,
    `  font-weight: 500;`,
    `  line-height: 1.35;`,
    `}`,
    // P5：`.info-container .sub-title` 被 B站 更高优先级规则压成 13px/18.85 → 提到 surface + inner 层级
    // 修复轮 2：视频卡 `__info--bottom` 有 4px margin-top，floor 副文补同距 → 高差 223.98 → 227.98（vs 227.57，+0.41）
    `${floor} ${FLOOR_CARD_SURFACE_SELECTOR} ${FLOOR_CARD_INNER_SELECTOR} .sub-title {`,
    `  color: var(--pluma-home-card-meta);`,
    `  font-size: 12px;`,
    `  line-height: 1.45;`,
    `  margin-top: 4px;`,
    `}`,
    // badge 叠加（左上，不占布局、不遮标题）。
    // z-index 4：实测封面 `<picture class="v-img cover">` 是 `position:absolute; z-index:3`，
    // 之前的 z-index 2 被它整个盖住 → 徽标根本看不见（v3.1 修 3）
    // 白底分类徽标：底色白 + 深色文字（保证可读）；内部 SVG 图标保留 B站 自带 fill，不改图标颜色
    `${floor} ${FLOOR_CARD_BADGE_SELECTOR} {`,
    `  position: absolute;`,
    `  top: 8px;`,
    `  left: 8px;`,
    `  z-index: 4;`,
    `  display: inline-flex;`,
    `  align-items: center;`,
    `  width: auto;`,
    `  height: 20px;`,
    `  padding: 0 6px;`,
    `  border-radius: var(--pluma-radius-pill);`,
    `  background: var(--pluma-home-badge-surface);`,
    `  color: var(--pluma-home-badge-surface-fg);`,
    `  font-size: 11px;`,
    `  font-weight: 600;`,
    `  line-height: 1;`,
    `}`,
    // 直播卡标题里的「直播中」pill（gif + 文字）→ 绝对定位叠到封面**右上**，不挤占标题行
    // （B站 是 inline-flex 跟在标题首行，把「休闲打打」这类短标题挤到第二行）。
    // 包含块 = `.floor-card.single-card`（B站 position:relative）；卡面 padding 4 → top/right 12 = 封面内缩 8；
    // z-index 4 压过封面 picture 的 z 3。
    `${floor} ${FLOOR_CARD_LIVING_SELECTOR} {`,
    `  position: absolute;`,
    `  top: 12px;`,
    `  right: 12px;`,
    `  z-index: 4;`,
    `  display: inline-flex;`,
    `  align-items: center;`,
    `  height: 20px;`,
    `  margin: 0;`,
    `  padding: 0 6px;`,
    `  border: 0;`,
    `  border-radius: var(--pluma-radius-pill);`,
    `  background: var(--pluma-home-badge-bg);`,
    `  color: var(--pluma-home-badge-text);`,
    `  font-size: var(--pluma-font-caption);`,
    `  font-weight: 600;`,
    `  line-height: 1;`,
    `  transform: none;`,
    `}`,
    // 内层 gif 图标（B站 `.living .gif` 带 margin-left 4 / margin-right 3 → 贴边收紧）
    `${floor} ${FLOOR_CARD_LIVING_SELECTOR} .gif {`,
    `  margin-left: 0;`,
    `  margin-right: 3px;`,
    `}`,
    `${surface} ${FLOOR_CARD_LAYER_SELECTOR} {`,
    `  background: transparent;`,
    `}`,
  ].join('\n');
}

/**
 * 直播卡 `.bili-live-card` —— 推荐流里 `goto === live` 的**第二种直播卡**（与 floor 卡并存）。
 *
 * 实测（2026-12-24，B站 首页 bundle `BiliLiveCard` 组件 + `.bili-live-card*` 规则）：
 * 这类卡片（带「直播中」pill 的那种）之前**一条规则都没有** → 无卡面 / 无 4px 内边距 / 封面无圆角。
 *
 * B站 自带样式的三个关键点（决定了这里怎么覆盖）：
 * 1. `.bili-live-card__wrap` 是**绝对定位**（`top:0; left:0; width:100%; z-index:1`）→ 卡片高度由
 *    **常驻**的 `.bili-live-card__skeleton`（`visibility:hidden` 占位，不是 `display:none`）撑出；
 * 2. `.bili-live-card__image` 用 `padding-top: var(--cover-radio)`（56.25%）做 16:9 封面；
 * 3. `.bili-live-card__info` 固定高 `calc(22 + 16 + 4) = 42px`；标题 44px（2×22）/ 15px / 行高 22；
 *    UP 名 13px/16；「直播中」pill 是标题里的 `inline-flex`。
 *
 * 这里把它拉齐到 `.bili-video-card.is-rcmd`：卡面 padding 4 + 圆角 + 半透底 + 细边 + glow；
 * 封面 `--pluma-home-cover-radius`；info `padding: 2px 6px 6px`；标题 15px/1.35/500 **固定两行**
 * （`height: 2.7em`）；UP 名 12px/1.45 muted；骨架 info 高 69.5px = 视频卡 `__info` 实测高
 * （卡片总高 239.6 = 视频卡，实测对齐）。
 */
export function buildLiveCardRules(): string {
  const live = `${SCOPE} ${LIVE_CARD_SELECTOR}`;
  return [
    `${live} {`,
    `  background: var(--pluma-home-card-bg);`,
    `  border-radius: var(--pluma-home-card-radius);`,
    `  padding: 4px;`,
    `  box-shadow: var(--pluma-home-card-edge), var(--pluma-elevation-glow);`,
    `  backdrop-filter: none;`,
    // container-type: inline-size → 「直播中」pill 用 cqw 把位置锚到封面右上（见下方 living 规则）
    `  container-type: inline-size;`,
    `  transition: transform var(--pluma-home-motion-duration) var(--pluma-ease),`,
    `    box-shadow var(--pluma-home-motion-duration) var(--pluma-ease);`,
    `}`,
    // 骨架常驻占位撑出卡片高度 → 对齐视频卡：封面 16:9（154.1）+ info 69.5（视频卡 __info 实测 69.46）
    `${live} ${LIVE_CARD_SKELETON_COVER_SELECTOR} {`,
    `  border-radius: var(--pluma-home-cover-radius);`,
    `}`,
    `${live} ${LIVE_CARD_SKELETON_INFO_SELECTOR} {`,
    `  height: 69.5px;`,
    `}`,
    // B站 wrap 绝对定位贴卡片边框（top:0; left:0; width:100%）→ 卡面加了 4px padding，改贴内容盒
    `${live} ${LIVE_CARD_WRAP_SELECTOR} {`,
    `  top: 4px;`,
    `  left: 4px;`,
    `  width: calc(100% - 8px);`,
    `}`,
    `${live} ${LIVE_CARD_COVER_SELECTOR} {`,
    `  border-radius: var(--pluma-home-cover-radius);`,
    `  overflow: hidden;`,
    `}`,
    `${live} ${LIVE_CARD_STATS_SELECTOR} {`,
    `  border-radius: 0 0 var(--pluma-home-cover-radius) var(--pluma-home-cover-radius);`,
    `  font-variant-numeric: tabular-nums;`,
    `}`,
    // B站 给 info 写死 height: 42px → 改成 auto（内容撑开 = 2 + 40.5 + 4 + 17.4 + 6 = 69.9）
    `${live} ${LIVE_CARD_INFO_SELECTOR} {`,
    `  padding: 2px 6px 6px;`,
    `  height: auto;`,
    `  min-width: 0;`,
    `}`,
    `${live} ${LIVE_CARD_TITLE_SELECTOR} {`,
    `  display: -webkit-box;`,
    `  -webkit-line-clamp: 2;`,
    `  -webkit-box-orient: vertical;`,
    `  overflow: hidden;`,
    `  height: 2.7em;`,
    `  color: var(--pluma-home-card-title);`,
    `  font-size: var(--pluma-font-title);`,
    `  font-weight: 500;`,
    `  line-height: 1.35;`,
    `}`,
    `${live} ${LIVE_CARD_UNAME_SELECTOR} {`,
    `  display: flex;`,
    `  align-items: center;`,
    `  color: var(--pluma-home-card-meta);`,
    `  font-size: 12px;`,
    `  line-height: 1.45;`,
    `}`,
    // B站 给作者名单独写了 line-height: 16px（`--subtitle-line-height`）→ 统一成 1.45 与视频卡元数据同高
    `${live} ${LIVE_CARD_UNAME_SELECTOR} .bili-live-card__info--author {`,
    `  line-height: 1.45;`,
    `}`,
    // 「直播中」pill：B站 是 inline-flex 跟在标题首行（把短标题挤到第二行）→ 绝对定位叠到封面**右上**。
    // 包含块 = `.bili-live-card__info--text`（B站 position:relative），它的 top = 封面底 + `--info-margin-top` + 2
    // （info padding-top 2）；用卡片自己的 inline-size 容器单位算封面高：
    // 封面 = `--cover-radio` 56.25% × 卡内容宽 = 0.5625 × 100cqw → top = -(0.5625cqw + margin - 6) = 封面顶 + 8。
    // 用 B站 的 `--info-margin-top` 变量（基础 8 / 1367–1700 → 10 / ≥2200 → 12）而不是写死 8，
    // 避免宽视口下 pill 相对封面漂移 2~4px。right 2 = 封面右 - 8（info 左右 padding 6、卡面 padding 4）；
    // z-index 2 压过封面图（z 1）。
    `${live} ${LIVE_CARD_LIVING_SELECTOR} {`,
    `  position: absolute;`,
    `  top: calc(-0.5625 * 100cqw - var(--info-margin-top, 8px) + 6px);`,
    `  right: 2px;`,
    `  z-index: 2;`,
    `  display: inline-flex;`,
    `  align-items: center;`,
    `  height: 20px;`,
    `  margin: 0;`,
    `  padding: 0 6px;`,
    `  border: 0;`,
    `  border-radius: var(--pluma-radius-pill);`,
    `  background: var(--pluma-home-badge-bg);`,
    `  color: var(--pluma-home-badge-text);`,
    `  font-size: var(--pluma-font-caption);`,
    `  font-weight: 600;`,
    `  line-height: 1;`,
    `  transform: none;`,
    `}`,
    // 内层 12×12 live.gif（B站 带 margin-left 4 / margin-right 3）
    `${live} ${LIVE_CARD_LIVING_SELECTOR} img {`,
    `  margin: 0 3px 0 0;`,
    `  width: 12px;`,
    `  height: 12px;`,
    `}`,
  ].join('\n');
}

/** 骨架：圆角 / 底色对齐卡片 */
export function buildSkeletonRules(): string {
  return [
    `${SCOPE} ${VIDEO_CARD_SKELETON_SELECTOR} {`,
    `  background: var(--pluma-home-card-bg);`,
    `  border-radius: var(--pluma-home-card-radius);`,
    `  box-shadow: var(--pluma-home-card-edge);`,
    `}`,
    `${SCOPE} ${VIDEO_CARD_SKELETON_COVER_SELECTOR} {`,
    `  border-radius: var(--pluma-home-cover-radius);`,
    `}`,
  ].join('\n');
}

/**
 * 右侧悬浮栏（v3.1 重设计，MIUIX OS4 风格）：
 * - 只保留三个按钮：稍后再看（`.watchlater-pip-button`）/ 刷新内容（`.flexible-roll-btn`）/
 *   回到顶部（`.to-top-btn`）；隐藏广告卡 `.fixed-card`（查看详情）与 `.storage-box`（新版反馈/客服/更多）；
 * - 按钮统一为 40×40 圆角 16（`--pluma-radius-float`）的**柔光玻璃**块：半透底 + `backdrop-filter`
 *   （`--pluma-home-glass-filter`）+ 细边 + 阴影；内部容器清掉 B站 的实色底/圆角/内边距；
 * - 图标统一 18×18 居中、标签 9px（稍后再看用 `::after` 补标签，因为原 DOM 没有文字）；
 * - hover 换底色/文字色 + 抬升 + 阴影在 `buildHoverRules`（随 hoverFx 开关）。
 */
function buildPaletteRules(): string {
  const base = `${SCOPE} ${PALETTE_WRAP_SELECTOR}`;
  const strong = paletteStrongBase();
  const keep = paletteKeepSelectors();
  const hide = PALETTE_HIDE_SELECTOR.split(',')
    .map((part) => `${base} ${part.trim()}`)
    .join(',\n');
  return [
    `${base} {`,
    `  display: flex;`,
    `  flex-direction: column;`,
    `  align-items: center;`,
    `  gap: 8px;`,
    `  height: auto;`,
    // B站 用 inline left + translateX(10px) 定位，在带滚动条的窗口会溢出右边界 → 改为固定右侧 16px
    `  left: auto !important;`,
    `  right: 16px;`,
    `  transform: none;`,
    `}`,
    `${hide} {`,
    `  display: none !important;`,
    `}`,
    `${keep.join(',\n')} {`,
    `  display: flex;`,
    `  align-items: center;`,
    `  justify-content: center;`,
    `  width: 40px;`,
    `  height: 40px;`,
    `  margin: 0;`,
    `  padding: 0;`,
    `  border: 0;`,
    `  border-radius: var(--pluma-radius-float);`,
    `  background: var(--pluma-home-card-bg);`,
    `  -webkit-backdrop-filter: var(--pluma-home-glass-filter);`,
    `  backdrop-filter: var(--pluma-home-glass-filter);`,
    `  color: var(--pluma-home-card-title);`,
    `  box-shadow: var(--pluma-home-card-edge), var(--pluma-elevation-glow);`,
    `  overflow: hidden;`,
    `  opacity: 1;`,
    `  transform: none;`,
    `  visibility: visible;`,
    `  transition: background-color var(--pluma-home-motion-duration) var(--pluma-ease),`,
    `    color var(--pluma-home-motion-duration) var(--pluma-ease),`,
    `    opacity var(--pluma-home-motion-duration) var(--pluma-ease),`,
    `    transform var(--pluma-home-motion-duration) var(--pluma-ease),`,
    `    box-shadow var(--pluma-home-motion-duration) var(--pluma-ease),`,
    `    visibility 0s linear 0s;`,
    `}`,
    // 刷新内容 / 回到顶部：B站 用 `.hidden`（visibility:hidden）显隐 → 加淡入淡出 + 轻位移过渡，不突兀
    `${base} .flexible-roll-btn.hidden,`,
    `${base} .to-top-btn.hidden {`,
    `  opacity: 0;`,
    `  visibility: hidden;`,
    `  pointer-events: none;`,
    `  transform: translateY(6px) scale(0.96);`,
    `  transition:`,
    `    opacity var(--pluma-home-motion-duration) var(--pluma-ease),`,
    `    transform var(--pluma-home-motion-duration) var(--pluma-ease),`,
    `    visibility 0s linear var(--pluma-home-motion-duration);`,
    `}`,
    `${paletteInnerSelectors().join(',\n')} {`,
    `  display: flex;`,
    `  flex-direction: column;`,
    `  align-items: center;`,
    `  justify-content: center;`,
    `  gap: 2px;`,
    `  width: 100%;`,
    `  height: 100%;`,
    `  padding: 0;`,
    `  border-radius: inherit;`,
    `  background: transparent;`,
    `  color: inherit;`,
    `}`,
    // 图标统一 18×18 居中（B站 顶部箭头仅 12、稍后再看 24 → 对齐）
    `${strong} .watchlater-pip-button .btn-icon,`,
    `${strong} .flexible-roll-btn .btn-icon,`,
    `${strong} .to-top-btn .float-button__icon {`,
    `  display: flex;`,
    `  align-items: center;`,
    `  justify-content: center;`,
    `  flex: 0 0 18px;`,
    `  width: 18px;`,
    `  height: 18px;`,
    `}`,
    `${strong} .watchlater-pip-button .btn-icon svg,`,
    `${strong} .flexible-roll-btn .btn-icon,`,
    `${strong} .to-top-btn .float-button__icon svg {`,
    `  display: block;`,
    `  width: 18px;`,
    `  height: 18px;`,
    `}`,
    `${strong} .watchlater-pip-button .btn-tips {`,
    `  display: none;`,
    `}`,
    // 稍后再看 / 刷新内容：只要图标居中，不显示文字提示
    `${strong} .flexible-roll-btn .btn-text,`,
    `${strong} .watchlater-pip-button-inner::after {`,
    `  display: none;`,
    `  content: none;`,
    `}`,
    // 回到顶部保留「顶部」小字标签（B站 原样，9px 居中）
    `${strong} .float-button__text {`,
    `  color: inherit;`,
    `  font-size: 9px;`,
    `  line-height: 1.1;`,
    `  white-space: nowrap;`,
    `}`,
    `${keep.map((selector) => `${selector}:focus-visible`).join(',\n')} {`,
    `  outline: 2px solid var(--pluma-home-accent-fill);`,
    `  outline-offset: 2px;`,
    `}`,
  ].join('\n');
}

/** 原 `.roll-btn` 视觉隐藏（保留节点以便 `.click()` 转发）；外层 `.feed-roll-btn`（B站 `right:-40px` 绝对定位）会撑出横向溢出 → 直接隐藏 */
function buildRollBtnRules(): string {
  return [
    `${SCOPE} .feed-roll-btn {`,
    `  display: none !important;`,
    `}`,
    `${SCOPE} ${ROLL_BTN_SELECTOR} {`,
    `  opacity: 0 !important;`,
    `  pointer-events: none !important;`,
    `}`,
  ].join('\n');
}

/**
 * resultbar（document DOM）：推荐流计数 + 右端「换一换」按钮（ADR 0061）。
 *
 * 按钮**在文档流里**（结果条行内右端，与左侧计数同一基线、与下方卡片 12px 间距），
 * 不是 fixed 悬浮控件 —— 位置固定在原 B站 换一换所在处（计数条右端 / 内容区右 gutter）。
 */
function buildResultbarRules(): string {
  return [
    `${SCOPE} .${RESULTBAR_CLASS} {`,
    `  display: flex;`,
    `  align-items: center;`,
    `  justify-content: space-between;`,
    `  gap: 12px;`,
    `  min-height: 32px;`,
    `  width: 100%;`,
    `  margin: 0 auto 12px;`,
    `}`,
    `${SCOPE} .${RESULTBAR_COUNT_CLASS} {`,
    `  color: var(--pluma-home-card-meta);`,
    `  font-size: 13px;`,
    `  font-variant-numeric: tabular-nums;`,
    `}`,
    `${SCOPE} .${RESULTBAR_ROLL_CLASS} {`,
    `  display: inline-flex;`,
    `  align-items: center;`,
    `  justify-content: center;`,
    `  gap: 6px;`,
    `  flex: 0 0 auto;`,
    `  height: 32px;`,
    `  padding: 0 12px;`,
    `  margin-left: auto;`,
    `  border: 0;`,
    `  border-radius: var(--pluma-radius-pill);`,
    `  background: var(--pluma-home-card-bg);`,
    `  color: var(--pluma-home-card-meta);`,
    `  box-shadow: var(--pluma-home-card-edge);`,
    `  font-family: inherit;`,
    `  font-size: 13px;`,
    `  font-weight: 500;`,
    `  line-height: 1;`,
    `  white-space: nowrap;`,
    `  cursor: pointer;`,
    `  transition: background-color var(--pluma-home-motion-duration) var(--pluma-ease),`,
    `    color var(--pluma-home-motion-duration) var(--pluma-ease),`,
    `    box-shadow var(--pluma-home-motion-duration) var(--pluma-ease);`,
    `}`,
    `${SCOPE} .${RESULTBAR_ROLL_CLASS}:focus-visible {`,
    `  outline: 2px solid var(--pluma-home-accent-fill);`,
    `  outline-offset: 2px;`,
    `}`,
    `${SCOPE} .${RESULTBAR_ROLL_CLASS} svg {`,
    `  flex: 0 0 auto;`,
    `  color: inherit;`,
    `}`,
    `${SCOPE} .${RESULTBAR_ROLL_CLASS}[data-rolling='true'] svg {`,
    `  animation: pluma-roll-spin 600ms linear;`,
    `}`,
    `@keyframes pluma-roll-spin {`,
    `  to {`,
    `    transform: rotate(360deg);`,
    `  }`,
    `}`,
  ].join('\n');
}

/** hoverFx：关 → 整段不生成；开 → hover / focus-within 抬升 + 阴影 */
function buildHoverRules(settings: HomeBeautifySettings): string {
  if (!settings.hoverFx) return '';
  const card = `${SCOPE} ${VIDEO_CARD_SELECTOR}`;
  const floor = `${SCOPE} ${FLOOR_CARD_SELECTOR}`;
  const live = `${SCOPE} ${LIVE_CARD_SELECTOR}`;
  return [
    `${card}:hover,`,
    `${card}:focus-within,`,
    `${live}:hover,`,
    `${live}:focus-within,`,
    `${floor}:hover,`,
    `${floor}:focus-within {`,
    `  transform: translateY(var(--pluma-home-hover-lift));`,
    `  box-shadow: var(--pluma-home-card-edge), var(--pluma-home-hover-shadow);`,
    `}`,
    `${floor}:hover ${FLOOR_CARD_SURFACE_SELECTOR},`,
    `${floor}:focus-within ${FLOOR_CARD_SURFACE_SELECTOR} {`,
    `  box-shadow: var(--pluma-home-card-edge), var(--pluma-home-hover-shadow);`,
    `}`,
    `${SCOPE} .${RESULTBAR_ROLL_CLASS}:hover {`,
    `  background: var(--pluma-home-accent-soft);`,
    `  color: var(--pluma-home-accent-soft-text);`,
    `  box-shadow: var(--pluma-home-card-edge), var(--pluma-elevation-glow);`,
    `}`,
    `${paletteKeepSelectors()
      .map((selector) => `${selector}:hover`)
      .join(',\n')} {`,
    `  background: var(--pluma-home-accent-soft);`,
    `  color: var(--pluma-home-accent-fill-text);`,
    `  transform: translateY(-1px);`,
    `  box-shadow: var(--pluma-home-card-edge), var(--pluma-home-hover-shadow);`,
    `}`,
  ].join('\n');
}

/** 动效受影响的选择器（motion 关 / prefers-reduced-motion 时 `transition-duration: 0s !important`） */
function motionSensitiveSelectors(): string[] {
  return [
    `${SCOPE} ${VIDEO_CARD_SELECTOR}`,
    `${SCOPE} ${LIVE_CARD_SELECTOR}`,
    `${SCOPE} ${FLOOR_CARD_SELECTOR}`,
    `${SCOPE} ${FLOOR_CARD_SELECTOR} ${FLOOR_CARD_SURFACE_SELECTOR}`,
    `${SCOPE} ${FLOOR_CARD_SELECTOR} ${FLOOR_CARD_SURFACE_SELECTOR} ${FLOOR_CARD_INNER_SELECTOR}`,
    `${SCOPE} ${SWIPE_SELECTOR}`,
    `${SCOPE} ${VIDEO_CARD_COVER_WRAP_SELECTOR}`,
    `${SCOPE} ${FLOOR_CARD_COVER_SELECTOR}`,
    `${SCOPE} .${RESULTBAR_ROLL_CLASS}`,
    ...paletteKeepSelectors(),
  ];
}

/**
 * 动效：
 * - `motion: false` → 受影响选择器显式 `transition-duration: 0s !important`（根变量也已经是 `0s`）；
 * - 无论开关，`@media (prefers-reduced-motion: reduce)` 一律 `0s !important`。
 */
function buildMotionRules(settings: HomeBeautifySettings): string {
  const selectors = motionSensitiveSelectors();
  const blocks: string[] = [];
  if (!settings.motion) {
    blocks.push(
      [`${selectors.join(',\n')} {`, `  transition-duration: 0s !important;`, `}`].join('\n'),
    );
  }
  const reducedSelectors = selectors.map((selector) => `  ${selector}`).join(',\n');
  blocks.push(
    [
      `@media (prefers-reduced-motion: reduce) {`,
      `  ${SCOPE} {`,
      `    --pluma-home-motion-duration: 0s;`,
      `  }`,
      `${reducedSelectors} {`,
      `    transition-duration: 0s !important;`,
      `  }`,
      `}`,
    ].join('\n'),
  );
  return blocks.join('\n\n');
}

/**
 * 回退：`prefers-reduced-transparency: reduce` 与不支持 `backdrop-filter` 时，
 * 卡片 / 轮播宽卡 / 右侧悬浮按钮底色改实色（后写顺序压过前面的规则）。
 */
function buildFallbackRules(): string {
  const override = [
    `  ${SCOPE} {`,
    `    --pluma-home-card-bg: var(--pluma-home-page-surface);`,
    `  }`,
    `  ${SCOPE} ${SWIPE_SELECTOR} {`,
    `    background: var(--pluma-home-page-surface);`,
    `  }`,
    `  ${paletteKeepSelectors().join(',\n')} {`,
    `    background: var(--pluma-home-page-surface);`,
    `    -webkit-backdrop-filter: none;`,
    `    backdrop-filter: none;`,
    `  }`,
  ].join('\n');
  return [
    `@media (prefers-reduced-transparency: reduce) {`,
    override,
    `}`,
    `@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {`,
    override,
    `}`,
  ].join('\n');
}

/**
 * 生成首页美化完整 CSS：`scopeTokensCss(tokensCss)` + 全部规则。
 *
 * 入参 `settings` 再归一化一次（防调用方绕过 `normalizeHomeBeautifySettings`
 * 传入非法值 —— 例如字符串半径会变成 CSS 注入）。
 */
export function buildHomeBeautifyCss(
  settings: HomeBeautifySettings,
  options: HomeBeautifyCssOptions,
): string {
  const safeSettings = normalizeHomeBeautifySettings(settings);
  const tokensCss = typeof options?.tokensCss === 'string' ? options.tokensCss : '';

  const sections: string[] = [
    scopeTokensCss(tokensCss),
    buildRootVars(safeSettings),
    buildGridBreakpointVars(),
    buildHideRules(),
    buildPageRules(),
    buildGridRules(),
    buildSwipeRules(),
    buildVideoCardRules(),
    buildFloorCardRules(),
    buildLiveCardRules(),
    buildSkeletonRules(),
    buildPaletteRules(),
    buildRollBtnRules(),
    buildResultbarRules(),
    buildHoverRules(safeSettings),
    buildMotionRules(safeSettings),
    buildFallbackRules(),
  ];

  return sections.filter((section) => section.trim() !== '').join('\n\n');
}
