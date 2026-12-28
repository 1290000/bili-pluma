/**
 * 动态详情页美化 CSS 生成（`t.bilibili.com/<id>` 与 `www.bilibili.com/opus/<id>`，ADR 0063）—— 纯函数，无 DOM / 无 chrome 依赖。
 *
 * ## 设计原则：复用首页 / 搜索页 / 视频页 / 空间页 / 动态首页的同一套规格与令牌
 *
 * - 令牌 / 根变量 / 渐变壁纸 / `#app` 表面 / 断点变量：直接复用 `css.ts` 的共享构建器
 *   （`buildRootVars` / `buildGridBreakpointVars` / `buildPageRules` / `buildCommentShadowVars`）；
 * - 顶栏：原 `#bili-header-container`（`.bili-header--mini`）隐藏 → 复用 Shadow DOM Preact 顶栏；
 * - 页面背景：隐藏 B站 动态主题背景层 `.bgc` / `.bg` → 首页渐变壁纸 + `#app` 表面；
 * - 两套详情 DOM 共用一套视觉：
 *   - `t.bilibili.com/<id>`：`.content > .card > .bili-dyn-item + .bili-tabs.dyn-tabs`；
 *   - `www.bilibili.com/opus/<id>`：`.opus-detail > .bili-opus-view（作者 + 正文 + 图片 + 链接卡）+ .bili-tabs.opus-tabs`；
 * - 组件复用：动态卡 / 正文 / 话题 chip / opus 图片 / 链接卡 / 内嵌卡直接复用 `dynamic-css.ts`
 *   的 `buildDynamicFeedRules` / `buildDynamicLinkCommonRules` / `buildDynamicMoreCardsRules`；
 *   评论区 `bili-comments` open shadow 复用视频页的 CSS 变量重映射（零 JS）；分段胶囊 tabs；
 *   右侧悬浮操作栏（点赞 / 收藏 / 转发 / 评论）与底部「顶部」按钮复用 40×40 / 胶囊柔光玻璃规格；
 * - 柔光玻璃口径（宁缺毋滥）：页面级 `backdrop-filter` 只给浮在滚动内容之上的右侧悬浮操作栏
 *   `.side-toolbar__box` 与悬浮「顶部」按钮 `.side-toolbar__btn`；主卡 / 评论区 / tabs / 赞与转发
 *   等静态表面只用 0.82 tint + 发丝边 + 柔光；`reduced-transparency` / 不支持 blur 回退显式关闭。
 *
 * 所有颜色走 `--pluma-*` 令牌；选择器全部挂在 `html[data-pluma-home-beautify='on']` 下。
 */

import type { HomeBeautifySettings } from '@shared/types/home-beautify';
import { normalizeHomeBeautifySettings } from '@shared/types/home-beautify';
import {
  buildCommentShadowVars,
  buildGridBreakpointVars,
  buildPageRules,
  buildRootVars,
  scopeTokensCss,
  type HomeBeautifyCssOptions,
} from './css';
import {
  buildDynamicFeedRules,
  buildDynamicHideRules,
  buildDynamicLinkCommonRules,
  buildDynamicMoreCardsRules,
} from './dynamic-css';
import {
  DYNAMIC_DETAIL_COMMENT_WRAP_SELECTOR,
  DYNAMIC_DETAIL_OPUS_CONTENT_SELECTOR,
  DYNAMIC_DETAIL_REACTION_LIST_SELECTOR,
  DYNAMIC_DETAIL_TABS_SELECTOR,
  DYNAMIC_DETAIL_TOOLBAR_BOX_SELECTOR,
  DYNAMIC_DETAIL_TOOLBAR_BTN_SELECTOR,
  DYNAMIC_DETAIL_TOOLBAR_SELECTOR,
  ROOT_ATTR,
} from './selectors';

const SCOPE = `html[${ROOT_ATTR}='on']`;
/** 详情页所有规则都挂在 `#app` 之下（id 级特异性，压过 B站 单类 / 多类规则） */
const DP = `${SCOPE} #app`;

/** 布局：t 站主列 720 / www 站 opus 主列 760 居中；右侧悬浮操作栏固定在主列右侧 12px */
function buildDetailLayoutRules(): string {
  return [
    `${DP} {`,
    `  min-height: 100vh;`,
    `}`,
    // t 站动态详情（`#app > .content`：B站 宽度 632 / 822，覆写为 720 上限；窄屏留 gutter）
    `${DP} > .content {`,
    `  width: min(720px, calc(100vw - var(--pluma-home-gutter) * 2));`,
    `  margin: 0 auto;`,
    `  padding: 0 0 48px;`,
    `  box-sizing: border-box;`,
    `}`,
    // B站 白底 `.card`（radius 6 6 0 0 + padding-bottom 100）→ 透明化，改由内部玻璃卡承载
    `${DP} > .content > .card {`,
    `  padding-bottom: 0;`,
    `  background: transparent;`,
    `  border-radius: 0;`,
    `}`,
    // www 站 opus 详情（`.opus-detail`：B站 宽度 708 + 白底 + 阴影 → 透明化，改由内部玻璃卡承载）
    `${DP} > .opus-detail {`,
    `  width: min(760px, calc(100vw - var(--pluma-home-gutter) * 2));`,
    `  min-height: 0;`,
    `  margin: 0 auto;`,
    `  padding: 0 0 48px;`,
    `  background: transparent;`,
    `  border-radius: 0;`,
    `  box-shadow: none;`,
    `  box-sizing: border-box;`,
    `}`,
    // www 站侧栏（B站 `position: fixed; margin-left: 720px`）→ 按主列宽度重新贴右 12px
    `${DP} .right-sidebar-wrap {`,
    `  top: 180px;`,
    `  left: calc(50% + min(380px, 50% - var(--pluma-home-gutter)) + 12px);`,
    `  margin-left: 0;`,
    `}`,
    // 窄屏隐藏悬浮操作栏，避免溢出视口
    `@media (max-width: 960px) {`,
    `  ${DP} .sidebar-wrap,`,
    `  ${DP} .right-sidebar-wrap {`,
    `    display: none;`,
    `  }`,
    `}`,
  ].join('\n');
}

/** t 站动态卡在详情页的补丁：无操作栏（操作在右侧悬浮栏）→ 底部补 20px 留白（与右侧 padding 20 对称） */
function buildDetailFeedOverridesRules(): string {
  return [
    `${DP} > .content .bili-dyn-item .bili-dyn-item__main {`,
    `  padding-bottom: 20px;`,
    `}`,
  ].join('\n');
}

/** 评论区 tabs（评论 / 赞与转发）：分段胶囊（复用动态首页 tabs 规格），隐藏 B站 下划线指示条 */
function buildDetailTabsRules(): string {
  const tabs = `${DP} ${DYNAMIC_DETAIL_TABS_SELECTOR}`;
  return [
    `${tabs} {`,
    `  margin-top: 16px;`,
    `  background: var(--pluma-home-card-bg);`,
    `  border-radius: var(--pluma-home-card-radius);`,
    `  box-shadow: var(--pluma-home-card-edge), var(--pluma-elevation-glow);`,
    `  overflow: hidden;`,
    `}`,
    `${tabs} .bili-tabs__header {`,
    `  height: auto;`,
    `  padding: 6px 8px;`,
    `  background: transparent;`,
    `  border-bottom: 0;`,
    `}`,
    `${tabs} .bili-tabs__nav {`,
    `  height: auto;`,
    `}`,
    `${tabs} .bili-tabs__nav__items {`,
    `  gap: 4px;`,
    `  height: auto;`,
    `}`,
    `${tabs} .bili-tabs__nav__item {`,
    `  display: inline-flex;`,
    `  align-items: center;`,
    `  height: 40px;`,
    `  margin: 0;`,
    `  padding: 0 16px;`,
    `  border-radius: 12px;`,
    `  color: var(--pluma-home-card-meta);`,
    `  font-size: 14px;`,
    `  font-weight: 500;`,
    `  line-height: 1;`,
    `  transition: background-color var(--pluma-home-motion-duration) var(--pluma-ease),`,
    `    color var(--pluma-home-motion-duration) var(--pluma-ease);`,
    `}`,
    `${tabs} .bili-tabs__nav__item:hover {`,
    `  background: var(--pluma-home-accent-soft);`,
    `  color: var(--pluma-home-accent-soft-text);`,
    `}`,
    `${tabs} .bili-tabs__nav__item.is-active {`,
    `  background: var(--pluma-home-accent-soft);`,
    `  color: var(--pluma-home-accent-soft-text);`,
    `  font-weight: 600;`,
    `}`,
    `${tabs} .bili-tabs__active-bar {`,
    `  display: none;`,
    `}`,
  ].join('\n');
}

/** 评论区（`bili-comments` open shadow 变量重映射，复用视频页）+ 赞与转发列表 */
function buildDetailCommentRules(): string {
  const wrap = `${DP} ${DYNAMIC_DETAIL_COMMENT_WRAP_SELECTOR}`;
  const reactions = `${DP} ${DYNAMIC_DETAIL_REACTION_LIST_SELECTOR}`;
  return [
    `${wrap} {`,
    `  padding: 4px 16px 12px;`,
    ...buildCommentShadowVars(),
    `}`,
    `${wrap} .bili-comment-container {`,
    `  padding: 0;`,
    `}`,
    `${wrap} bili-comments {`,
    `  display: block;`,
    `  width: 100%;`,
    `}`,
    // 赞与转发
    `${reactions} {`,
    `  padding: 8px 16px 12px;`,
    `}`,
    `${DP} .reaction-item {`,
    `  padding: 12px 4px;`,
    `  transition: background-color var(--pluma-home-motion-duration) var(--pluma-ease);`,
    `}`,
    `${DP} .reaction-item + .reaction-item {`,
    `  box-shadow: inset 0 1px 0 var(--pluma-home-card-border);`,
    `}`,
    `${DP} .reaction-item__face {`,
    `  width: 40px;`,
    `  height: 40px;`,
    `  margin-right: 12px;`,
    `  border-radius: 50%;`,
    `}`,
    `${DP} .reaction-item__name {`,
    `  color: var(--pluma-home-card-title);`,
    `  font-size: 14px;`,
    `  font-weight: 600;`,
    `}`,
    `${DP} .reaction-item__action {`,
    `  margin-left: 6px;`,
    `  color: var(--pluma-home-card-meta);`,
    `  font-size: 13px;`,
    `  font-weight: 400;`,
    `}`,
    `${DP} .reaction-item__desc {`,
    `  color: var(--pluma-home-card-meta);`,
    `  font-size: 12px;`,
    `}`,
    `${DP} .reaction-item__follow {`,
    `  margin-left: 16px;`,
    `}`,
    // 关注按钮（B站 `height: 30px !important` 的白色主按钮 → 软强调胶囊）
    `${DP} .reaction-item__follow .bili-follow-button__action {`,
    `  height: 32px !important;`,
    `  min-width: 72px;`,
    `  padding: 0 16px;`,
    `  border: 0;`,
    `  border-radius: var(--pluma-radius-pill);`,
    `  background: var(--pluma-home-accent-soft);`,
    `  color: var(--pluma-home-accent-soft-text);`,
    `  font-size: 13px;`,
    `  font-weight: 600;`,
    `  transition: background-color var(--pluma-home-motion-duration) var(--pluma-ease),`,
    `    color var(--pluma-home-motion-duration) var(--pluma-ease);`,
    `}`,
    `${DP} .reaction-item__follow .bili-follow-button__action:hover {`,
    `  background: var(--pluma-home-accent-fill-text);`,
    `  color: var(--pluma-home-badge-surface);`,
    `}`,
    `${DP} .reaction-list__loadmore {`,
    `  color: var(--pluma-home-card-meta);`,
    `}`,
  ].join('\n');
}

/** www 站 opus 详情页正文（作者 / 正文 / 图片 / 代码块 / 标题 / 链接卡） */
function buildDetailOpusRules(): string {
  const content = `${DP} ${DYNAMIC_DETAIL_OPUS_CONTENT_SELECTOR}`;
  return [
    // www 站 opus 正文卡：B站 白底 → 玻璃卡（与 t 站 `.bili-dyn-item` / 动态首页卡片同规格）
    `${DP} .bili-opus-view {`,
    `  background: var(--pluma-home-card-bg);`,
    `  border-radius: var(--pluma-home-card-radius);`,
    `  box-shadow: var(--pluma-home-card-edge), var(--pluma-elevation-glow);`,
    `  overflow: hidden;`,
    `}`,
    // 作者区
    `${DP} .opus-module-author {`,
    `  padding: 20px 24px 12px;`,
    `}`,
    `${DP} .opus-module-author__name {`,
    `  color: var(--pluma-home-card-title) !important;`,
    `  font-size: 16px;`,
    `  font-weight: 600;`,
    `}`,
    `${DP} .opus-module-author__pub {`,
    `  color: var(--pluma-home-card-meta);`,
    `  font-size: 12px;`,
    `}`,
    `${DP} .opus-module-author__more .opus-more__btn {`,
    `  display: inline-flex;`,
    `  align-items: center;`,
    `  justify-content: center;`,
    `  width: 28px;`,
    `  height: 28px;`,
    `  border-radius: 8px;`,
    `  color: var(--pluma-home-card-meta);`,
    `  transition: background-color var(--pluma-home-motion-duration) var(--pluma-ease),`,
    `    color var(--pluma-home-motion-duration) var(--pluma-ease);`,
    `}`,
    `${DP} .opus-module-author__more .opus-more__btn:hover {`,
    `  background: var(--pluma-home-accent-soft);`,
    `  color: var(--pluma-home-accent-soft-text);`,
    `}`,
    `${DP} .opus-module-author__more .opus-more__btn svg {`,
    `  fill: currentColor;`,
    `}`,
    // 正文排版
    `${content} {`,
    `  padding: 0 24px 24px;`,
    `  color: var(--pluma-home-card-title);`,
    `  font-size: 16px;`,
    `  line-height: 1.75;`,
    `}`,
    `${content} p,`,
    `${content} .opus-para-line {`,
    `  color: inherit;`,
    `  font-size: inherit;`,
    `  line-height: inherit;`,
    `}`,
    // 话题 / 抽奖 / @（B站 inline `font-size:17px` → `!important` 压回 14px chip）
    `${content} .opus-text-rich-hl.topic,`,
    `${content} .opus-text-rich-hl.lottery {`,
    `  display: inline-block;`,
    `  margin: 0 2px;`,
    `  padding: 1px 8px;`,
    `  border-radius: 8px;`,
    `  background: var(--pluma-home-accent-soft);`,
    `  color: var(--pluma-home-accent-soft-text);`,
    `  font-size: 14px !important;`,
    `  font-weight: 500;`,
    `  line-height: 1.6;`,
    `}`,
    `${content} .opus-text-rich-hl.topic span,`,
    `${content} .opus-text-rich-hl.lottery span {`,
    `  color: inherit;`,
    `}`,
    `${content} .opus-text-rich-hl.at {`,
    `  color: var(--pluma-home-accent-soft-text);`,
    `  font-weight: 500;`,
    `}`,
    // 图片 / 代码块
    `${content} .bili-album__preview__picture,`,
    `${content} .bili-album__preview__picture__img,`,
    `${content} .opus-para-pic img {`,
    `  border-radius: var(--pluma-home-cover-radius);`,
    `}`,
    `${content} .bili-album__preview__picture {`,
    `  overflow: hidden;`,
    `}`,
    `${content} .opus-para-code {`,
    `  padding: 12px 14px;`,
    `  border-radius: 12px;`,
    `  background: color-mix(in srgb, var(--pluma-home-card-title) 4%, transparent);`,
    `  color: var(--pluma-home-card-title);`,
    `  font-size: 13px;`,
    `  line-height: 1.6;`,
    `}`,
    // 文章型 opus 的标题（存在时对齐）
    `${DP} .opus-module-title__text {`,
    `  color: var(--pluma-home-card-title);`,
    `  font-size: 22px;`,
    `  font-weight: 600;`,
    `  line-height: 1.4;`,
    `}`,
    `${DP} .opus-module-title__category {`,
    `  color: var(--pluma-home-accent-soft-text);`,
    `}`,
    // 链接卡（相关游戏 / 直播预约 / 音乐 / 商品等，与动态流共用同一套规则）
    ...buildDynamicLinkCommonRules(content),
    // 链接卡左对齐：B站 把 opus 正文里的链接卡居中限宽 460px → 改回与正文同宽 100% 左对齐
    `${content} .opus-para-link-card :is(.bili-dyn-card-goods, .bili-dyn-card-link-common, .bili-dyn-card-music, .bili-dyn-card-ugc, .link-card-live, .link-card-opus) {`,
    `  width: 100%;`,
    `  margin: 0;`,
    `}`,
  ].join('\n');
}

/** 右侧悬浮操作栏（点赞 / 收藏 / 转发 / 评论）+ 底部「顶部」按钮：悬浮 chrome 柔光玻璃 */
function buildDetailToolbarRules(): string {
  const toolbar = `${DP} ${DYNAMIC_DETAIL_TOOLBAR_SELECTOR}`;
  const box = `${DP} ${DYNAMIC_DETAIL_TOOLBAR_BOX_SELECTOR}`;
  const btn = `${DP} ${DYNAMIC_DETAIL_TOOLBAR_BTN_SELECTOR}`;
  return [
    `${toolbar} {`,
    `  width: 56px;`,
    `}`,
    `${box} {`,
    `  padding: 8px 4px;`,
    `  background: var(--pluma-home-card-bg);`,
    `  border-radius: var(--pluma-radius-float);`,
    `  box-shadow: var(--pluma-home-card-edge), var(--pluma-elevation-glow);`,
    `  -webkit-backdrop-filter: var(--pluma-home-glass-filter);`,
    `  backdrop-filter: var(--pluma-home-glass-filter);`,
    `}`,
    `${toolbar} .side-toolbar__action {`,
    `  width: 48px;`,
    `  padding: 6px 0;`,
    `  border-radius: 12px;`,
    `  color: var(--pluma-home-card-meta);`,
    `  transition: background-color var(--pluma-home-motion-duration) var(--pluma-ease),`,
    `    color var(--pluma-home-motion-duration) var(--pluma-ease);`,
    `}`,
    `${toolbar} .side-toolbar__action + .side-toolbar__action {`,
    `  margin-top: 4px;`,
    `}`,
    `${toolbar} .side-toolbar__action:hover {`,
    `  background: var(--pluma-home-accent-soft);`,
    `  color: var(--pluma-home-accent-soft-text);`,
    `}`,
    `${toolbar} .side-toolbar__action.is-active {`,
    `  color: var(--pluma-home-accent-fill-text);`,
    `}`,
    `${toolbar} .side-toolbar__action svg {`,
    `  width: 22px;`,
    `  height: 22px;`,
    `  color: currentColor;`,
    `}`,
    `${toolbar} .side-toolbar__action__text {`,
    `  color: inherit;`,
    `  font-size: 12px;`,
    `  font-weight: 500;`,
    `  font-variant-numeric: tabular-nums;`,
    `}`,
    // 底部「顶部」按钮：40×40 柔光玻璃（与空间页 / 动态首页同规格）
    `${DP} .side-toolbar__bottom {`,
    `  bottom: 24px;`,
    `  width: 56px;`,
    `  display: flex;`,
    `  justify-content: center;`,
    `}`,
    `${btn} {`,
    `  width: 40px;`,
    `  height: 40px;`,
    `  margin: 0;`,
    `  padding: 0;`,
    `  justify-content: center;`,
    `  border-radius: var(--pluma-radius-float);`,
    `  background: var(--pluma-home-card-bg);`,
    `  -webkit-backdrop-filter: var(--pluma-home-glass-filter);`,
    `  backdrop-filter: var(--pluma-home-glass-filter);`,
    `  color: var(--pluma-home-card-title);`,
    `  box-shadow: var(--pluma-home-card-edge), var(--pluma-elevation-glow);`,
    `  transition: background-color var(--pluma-home-motion-duration) var(--pluma-ease),`,
    `    color var(--pluma-home-motion-duration) var(--pluma-ease);`,
    `}`,
    `${btn}:hover {`,
    `  background: var(--pluma-home-accent-soft);`,
    `  color: var(--pluma-home-accent-soft-text);`,
    `}`,
    `${btn}.backtop span {`,
    `  margin-top: 8px;`,
    `  font-size: 9px;`,
    `  line-height: 1.1;`,
    `}`,
    `${btn}.backtop span .backtop__icon {`,
    `  top: -10px;`,
    `  left: 50%;`,
    `  width: 14px;`,
    `  height: 7px;`,
    `  margin-left: -7px;`,
    `}`,
  ].join('\n');
}

/** hoverFx：t 站详情主卡 + www opus 正文卡悬浮抬升 + 阴影（与首页 / 搜索页 / 视频页 / 动态首页同一套） */
function buildDetailHoverRules(settings: HomeBeautifySettings): string {
  if (!settings.hoverFx) return '';
  return [
    `${DP} > .content .bili-dyn-item:hover,`,
    `${DP} > .content .bili-dyn-item:focus-within,`,
    `${DP} .bili-opus-view:hover,`,
    `${DP} .bili-opus-view:focus-within {`,
    `  transform: translateY(var(--pluma-home-hover-lift));`,
    `  box-shadow: var(--pluma-home-card-edge), var(--pluma-home-hover-shadow);`,
    `}`,
  ].join('\n');
}

/** 参与 motion 归零的选择器（负责颜色 / transform 过渡的元素） */
function detailMotionSelectors(): string[] {
  return [
    `${DP} ${DYNAMIC_DETAIL_TABS_SELECTOR} .bili-tabs__nav__item`,
    `${DP} ${DYNAMIC_DETAIL_TOOLBAR_SELECTOR} .side-toolbar__action`,
    `${DP} ${DYNAMIC_DETAIL_TOOLBAR_BTN_SELECTOR}`,
    `${DP} .reaction-item`,
    `${DP} .reaction-item__follow .bili-follow-button__action`,
    `${DP} > .content .bili-dyn-item`,
    `${DP} .bili-opus-view`,
    `${DP} .bili-dyn-content .bili-dyn-card-link-common__action button`,
    `${DP} .opus-module-content .bili-dyn-card-link-common__action button`,
    `${DP} .opus-module-author__more .opus-more__btn`,
  ];
}

/** motion 关 / prefers-reduced-motion：过渡时长归零（`!important` 压过各组件自己的 transition） */
function buildDetailMotionRules(settings: HomeBeautifySettings): string {
  const selectors = detailMotionSelectors();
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

/** 回退：减少透明 / 不支持 backdrop-filter → 卡片改实色页表面 + 关闭悬浮操作栏与顶部按钮 blur */
function buildDetailFallbackRules(): string {
  const override = [
    `  ${SCOPE} {`,
    `    --pluma-home-card-bg: var(--pluma-home-page-surface);`,
    `  }`,
  ].join('\n');
  const float = [
    `  ${DP} ${DYNAMIC_DETAIL_TOOLBAR_BOX_SELECTOR},`,
    `  ${DP} ${DYNAMIC_DETAIL_TOOLBAR_BTN_SELECTOR} {`,
    `    -webkit-backdrop-filter: none;`,
    `    backdrop-filter: none;`,
    `    background: var(--pluma-home-page-surface);`,
    `  }`,
  ].join('\n');
  return [
    `@media (prefers-reduced-transparency: reduce) {`,
    override,
    float,
    `}`,
    `@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {`,
    override,
    float,
    `}`,
  ].join('\n');
}

/**
 * 生成动态详情页美化完整 CSS：`scopeTokensCss(tokensCss)` + 共享规格 + 详情页组件规则。
 *
 * 入参 `settings` 再归一化一次（防非法值注入 CSS）。
 */
export function buildDynamicDetailBeautifyCss(
  settings: HomeBeautifySettings,
  options: HomeBeautifyCssOptions,
): string {
  const safeSettings = normalizeHomeBeautifySettings(settings);
  const tokensCss = typeof options?.tokensCss === 'string' ? options.tokensCss : '';

  const sections: string[] = [
    scopeTokensCss(tokensCss),
    buildRootVars(safeSettings),
    buildGridBreakpointVars(),
    buildDynamicHideRules(),
    buildPageRules(),
    buildDetailLayoutRules(),
    // t 站动态详情主卡（.bili-dyn-item / opus / 图片 / 链接卡 / 视频 / 番剧）复用动态流规则
    buildDynamicFeedRules(),
    buildDetailFeedOverridesRules(),
    // www 站 opus 详情正文（作者 / 正文 / 图片 / 代码块 / 链接卡）
    buildDetailOpusRules(),
    // 其他内嵌卡（专栏 / 直播 / 通用 / 投稿 / 媒体列表 / 投票 / 音乐 / 直播预约 / 订阅）同时覆盖两种 DOM
    buildDynamicMoreCardsRules(`${DP} :is(.bili-dyn-content, .opus-module-content)`),
    buildDetailTabsRules(),
    buildDetailCommentRules(),
    buildDetailToolbarRules(),
    buildDetailHoverRules(safeSettings),
    buildDetailMotionRules(safeSettings),
    buildDetailFallbackRules(),
  ];

  return sections.filter((section) => section.trim() !== '').join('\n\n');
}
