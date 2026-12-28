/**
 * 动态详情页美化 CSS 生成单测（ADR 0063）。
 *
 * 覆盖：
 * - 复用首页规格：作用域 tokens / 根变量 / 网格断点 / 壁纸 + `#app` 表面 / 卡片令牌；
 * - 两套详情 DOM：t 站 `#app > .content > .card`（复用动态流 `.bili-dyn-item` 规则）与
 *   www 站 `#app > .opus-detail`（`.bili-opus-view` / 作者 / 正文 / 图片 / 代码块 / 链接卡）；
 * - 布局：t 站主列 720 / opus 主列 760；右侧悬浮操作栏定位（t 站 `.sidebar-wrap` 自动跟随 /
 *   www 站 `.right-sidebar-wrap` 按主列宽度重算 left）；窄屏隐藏操作栏；
 * - 评论区 tabs 分段胶囊 + 隐藏下划线；评论区变量重映射（复用 `buildCommentShadowVars`）+
 *   赞与转发列表 + 关注按钮软强调胶囊；
 * - 右侧悬浮操作栏 / 底部「顶部」按钮：柔光玻璃（页面级唯二 blur）；
 * - 硬约束：无 hex / rgb / hsl 字面量、无 `url(`、无 `:host` / `:root`、`!important` 白名单、
 *   hoverFx / motion / 回退。
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { scopeTokensCss } from '../../../../src/content/home-beautify/css';
import { buildDynamicDetailBeautifyCss } from '../../../../src/content/home-beautify/dynamic-detail-css';
import { ROOT_ATTR } from '../../../../src/content/home-beautify/selectors';
import {
  HOME_BEAUTIFY_DEFAULTS,
  type HomeBeautifySettings,
} from '../../../../src/shared/types/home-beautify';

const TOKENS_CSS = readFileSync(join(process.cwd(), 'src/design/tokens.css'), 'utf8');
const SCOPED_TOKENS = scopeTokensCss(TOKENS_CSS);
const SCOPE = `html[${ROOT_ATTR}='on']`;
const DP = `${SCOPE} #app`;

function settings(overrides: Partial<HomeBeautifySettings> = {}): HomeBeautifySettings {
  return { ...HOME_BEAUTIFY_DEFAULTS, ...overrides };
}

function build(overrides: Partial<HomeBeautifySettings> = {}): string {
  return buildDynamicDetailBeautifyCss(settings(overrides), { tokensCss: TOKENS_CSS });
}

function buildRules(overrides: Partial<HomeBeautifySettings> = {}): string {
  return build(overrides).slice(SCOPED_TOKENS.length);
}

function blockOf(rules: string, selector: string): string {
  const start = rules.indexOf(`${selector} {`);
  if (start === -1) return '';
  const end = rules.indexOf('}', start);
  return rules.slice(start, end === -1 ? undefined : end);
}

describe('动态详情页美化：作用域 / 结构', () => {
  it('以作用域 tokens 开头；全部规则挂在根属性下；无 hex / rgb / hsl / url( / :root / :host', () => {
    const css = build();
    const rules = buildRules();
    expect(css.startsWith(SCOPED_TOKENS)).toBe(true);
    expect(rules).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(rules).not.toMatch(/\brgba?\s*\(/);
    expect(rules).not.toMatch(/\bhsla?\s*\(/);
    expect(css).not.toContain('url(');
    expect(css).not.toContain(':host');
    expect(css).not.toContain(':root');
    const unscoped = rules
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => /^[.#]/.test(line));
    expect(unscoped).toEqual([]);
  });

  it('隐藏原 mini 顶栏宿主与主题背景层；复用首页壁纸 + #app 表面', () => {
    const rules = buildRules();
    const hide = blockOf(
      rules,
      `${SCOPE} #bili-header-container,\n${SCOPE} .bili-header,\n${DP} > .bgc,\n${DP} > .bg`,
    );
    expect(hide).toContain('display: none !important;');
    expect(rules).toContain(`${SCOPE} #app {\n  padding-top: 76px;`);
    expect(rules).toContain('background-image: var(--pluma-home-wallpaper-gradient);');
  });

  it('布局：t 站主列 720 / opus 主列 760；白底卡透明化；右侧操作栏定位与窄屏隐藏', () => {
    const rules = buildRules();
    const content = blockOf(rules, `${DP} > .content`);
    expect(content).toContain('width: min(720px, calc(100vw - var(--pluma-home-gutter) * 2));');
    expect(content).toContain('margin: 0 auto;');
    const card = blockOf(rules, `${DP} > .content > .card`);
    expect(card).toContain('background: transparent;');
    expect(card).toContain('border-radius: 0;');
    // 详情页无操作栏 → 主卡底部补 20px（与右侧 padding 20 对称；选择器高于动态流规则）
    const main = blockOf(rules, `${DP} > .content .bili-dyn-item .bili-dyn-item__main`);
    expect(main).toContain('padding-bottom: 20px;');
    const opus = blockOf(rules, `${DP} > .opus-detail`);
    expect(opus).toContain('width: min(760px, calc(100vw - var(--pluma-home-gutter) * 2));');
    expect(opus).toContain('background: transparent;');
    expect(opus).toContain('box-shadow: none;');
    const sidebar = blockOf(rules, `${DP} .right-sidebar-wrap`);
    expect(sidebar).toContain(
      'left: calc(50% + min(380px, 50% - var(--pluma-home-gutter)) + 12px);',
    );
    expect(sidebar).toContain('margin-left: 0;');
    expect(rules).toContain('@media (max-width: 960px) {');
  });
});

describe('动态详情页美化：t 站动态卡（复用动态流）/ opus 正文', () => {
  it('t 站详情卡复用动态流规则：玻璃卡 / 标题压回 / 话题 chip / 图片圆角 / 链接卡 / 内嵌视频卡', () => {
    const rules = buildRules();
    const item = blockOf(rules, `${DP} .bili-dyn-item`);
    expect(item).toContain('background: var(--pluma-home-card-bg);');
    expect(item).toContain('border-radius: var(--pluma-home-card-radius);');
    expect(blockOf(rules, `${DP} .bili-dyn-item .bili-dyn-title__text`)).toContain(
      'color: var(--pluma-home-card-title);',
    );
    expect(
      blockOf(rules, `${DP} .bili-dyn-item .bili-dyn-content .bili-rich-text__content`),
    ).toContain('color: var(--pluma-home-card-title);');
    const linkWrap = blockOf(
      rules,
      `${DP} .bili-dyn-item .bili-dyn-content .bili-dyn-card-link-common__wrap`,
    );
    expect(linkWrap).toContain('border-radius: 14px;');
    expect(linkWrap).toContain(
      'background: color-mix(in srgb, var(--pluma-home-card-title) 5%, transparent);',
    );
    // 发丝描边：左缘与正文左对齐线清晰可辨
    expect(linkWrap).toContain(
      'box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--pluma-home-card-title) 5%, transparent);',
    );
    // 与上方内容的间距 16px / 标签与卡片间距 8px
    expect(
      blockOf(rules, `${DP} .bili-dyn-item .bili-dyn-content .bili-dyn-content__orig__additional`),
    ).toContain('margin-top: 16px;');
    expect(
      blockOf(rules, `${DP} .bili-dyn-item .bili-dyn-content .bili-dyn-card-link-common__mark`),
    ).toContain('margin-bottom: 8px;');
    const video = blockOf(rules, `${DP} .bili-dyn-card-video`);
    expect(video).toContain('border-radius: 14px;');
    expect(video).toContain('overflow: hidden;');
  });

  it('其他内嵌卡同时覆盖 `.bili-dyn-content` 与 `.opus-module-content`', () => {
    const rules = buildRules();
    const scope = `${DP} :is(.bili-dyn-content, .opus-module-content)`;
    const reserve = blockOf(
      rules,
      `${scope} .bili-dyn-card-reserve__card,\n${scope} .bili-dyn-card-reserve__card.cover-style`,
    );
    expect(reserve).toContain('border-radius: 14px;');
    expect(blockOf(rules, `${scope} .bili-dyn-card-live`)).toContain('border-radius: 14px;');
  });

  it('www 站 opus 正文：正文玻璃卡 + 作者名压回标题色 + 正文排版 + 话题 chip 14px + 图片圆角 + 代码块 + 链接卡', () => {
    const rules = buildRules();
    const view = blockOf(rules, `${DP} .bili-opus-view`);
    expect(view).toContain('background: var(--pluma-home-card-bg);');
    expect(view).toContain('border-radius: var(--pluma-home-card-radius);');
    expect(view).toContain('box-shadow: var(--pluma-home-card-edge), var(--pluma-elevation-glow);');
    const authorName = blockOf(rules, `${DP} .opus-module-author__name`);
    expect(authorName).toContain('color: var(--pluma-home-card-title) !important;');
    expect(authorName).toContain('font-size: 16px;');
    expect(blockOf(rules, `${DP} .opus-module-author__pub`)).toContain(
      'color: var(--pluma-home-card-meta);',
    );
    const content = blockOf(rules, `${DP} .opus-module-content`);
    expect(content).toContain('padding: 0 24px 24px;');
    expect(content).toContain('font-size: 16px;');
    expect(content).toContain('line-height: 1.75;');
    const chip = blockOf(
      rules,
      `${DP} .opus-module-content .opus-text-rich-hl.topic,\n${DP} .opus-module-content .opus-text-rich-hl.lottery`,
    );
    expect(chip).toContain('background: var(--pluma-home-accent-soft);');
    expect(chip).toContain('font-size: 14px !important;');
    expect(
      blockOf(
        rules,
        `${DP} .opus-module-content .bili-album__preview__picture,\n${DP} .opus-module-content .bili-album__preview__picture__img,\n${DP} .opus-module-content .opus-para-pic img`,
      ),
    ).toContain('border-radius: var(--pluma-home-cover-radius);');
    expect(blockOf(rules, `${DP} .opus-module-content .opus-para-code`)).toContain(
      'border-radius: 12px;',
    );
    expect(blockOf(rules, `${DP} .opus-module-content .bili-dyn-card-link-common__wrap`)).toContain(
      'border-radius: 14px;',
    );
    // 链接卡左对齐：B站 把 opus 正文链接卡居中限宽 460px → 改回与正文同宽 100% 左对齐
    const aligned = blockOf(
      rules,
      `${DP} .opus-module-content .opus-para-link-card :is(.bili-dyn-card-goods, .bili-dyn-card-link-common, .bili-dyn-card-music, .bili-dyn-card-ugc, .link-card-live, .link-card-opus)`,
    );
    expect(aligned).toContain('width: 100%;');
    expect(aligned).toContain('margin: 0;');
  });
});

describe('动态详情页美化：tabs / 评论区 / 赞与转发 / 悬浮操作栏', () => {
  it('评论区 tabs：玻璃卡 + 分段胶囊（active 软强调）+ 隐藏下划线指示条', () => {
    const rules = buildRules();
    const tabs = blockOf(rules, `${DP} .bili-tabs`);
    expect(tabs).toContain('margin-top: 16px;');
    expect(tabs).toContain('background: var(--pluma-home-card-bg);');
    expect(tabs).toContain('border-radius: var(--pluma-home-card-radius);');
    expect(tabs).toContain('overflow: hidden;');
    const header = blockOf(rules, `${DP} .bili-tabs .bili-tabs__header`);
    expect(header).toContain('background: transparent;');
    expect(header).toContain('border-bottom: 0;');
    const item = blockOf(rules, `${DP} .bili-tabs .bili-tabs__nav__item`);
    expect(item).toContain('height: 40px;');
    expect(item).toContain('border-radius: 12px;');
    expect(item).toContain('margin: 0;');
    expect(blockOf(rules, `${DP} .bili-tabs .bili-tabs__nav__item.is-active`)).toContain(
      'background: var(--pluma-home-accent-soft);',
    );
    expect(blockOf(rules, `${DP} .bili-tabs .bili-tabs__active-bar`)).toContain('display: none;');
  });

  it('评论区：变量重映射（复用视频页）+ 容器去内边距 + 赞与转发 + 关注按钮软强调胶囊', () => {
    const rules = buildRules();
    const wrap = blockOf(rules, `${DP} .comment-wrap`);
    expect(wrap).toContain('padding: 4px 16px 12px;');
    expect(wrap).toContain('--text1: var(--pluma-home-card-title);');
    expect(wrap).toContain('--brand_blue: var(--pluma-home-accent-fill-text);');
    expect(wrap).toContain('--brand_pink: var(--pluma-home-accent-soft-text);');
    expect(wrap).toContain('--bili-comments-font-size-content: 15px;');
    expect(wrap).toContain('--bili-comment-picutres-border-radius: 12px;');
    expect(blockOf(rules, `${DP} .comment-wrap .bili-comment-container`)).toContain('padding: 0;');
    expect(blockOf(rules, `${DP} .comment-wrap bili-comments`)).toContain('display: block;');
    expect(blockOf(rules, `${DP} .reaction-list`)).toContain('padding: 8px 16px 12px;');
    expect(blockOf(rules, `${DP} .reaction-item__name`)).toContain(
      'color: var(--pluma-home-card-title);',
    );
    expect(blockOf(rules, `${DP} .reaction-item__action`)).toContain(
      'color: var(--pluma-home-card-meta);',
    );
    const follow = blockOf(rules, `${DP} .reaction-item__follow .bili-follow-button__action`);
    expect(follow).toContain('height: 32px !important;');
    expect(follow).toContain('border-radius: var(--pluma-radius-pill);');
    expect(follow).toContain('background: var(--pluma-home-accent-soft);');
    expect(follow).toContain('color: var(--pluma-home-accent-soft-text);');
    expect(
      blockOf(rules, `${DP} .reaction-item__follow .bili-follow-button__action:hover`),
    ).toContain('background: var(--pluma-home-accent-fill-text);');
  });

  it('右侧悬浮操作栏 / 底部「顶部」按钮：柔光玻璃 + 软强调 hover + 激活强调色', () => {
    const rules = buildRules();
    const toolbar = blockOf(rules, `${DP} .side-toolbar`);
    expect(toolbar).toContain('width: 56px;');
    const box = blockOf(rules, `${DP} .side-toolbar__box`);
    expect(box).toContain('background: var(--pluma-home-card-bg);');
    expect(box).toContain('border-radius: var(--pluma-radius-float);');
    expect(box).toContain('-webkit-backdrop-filter: var(--pluma-home-glass-filter);');
    expect(box).toContain('backdrop-filter: var(--pluma-home-glass-filter);');
    const action = blockOf(rules, `${DP} .side-toolbar .side-toolbar__action`);
    expect(action).toContain('width: 48px;');
    expect(action).toContain('border-radius: 12px;');
    expect(blockOf(rules, `${DP} .side-toolbar .side-toolbar__action:hover`)).toContain(
      'background: var(--pluma-home-accent-soft);',
    );
    expect(blockOf(rules, `${DP} .side-toolbar .side-toolbar__action.is-active`)).toContain(
      'color: var(--pluma-home-accent-fill-text);',
    );
    expect(blockOf(rules, `${DP} .side-toolbar .side-toolbar__action__text`)).toContain(
      'font-variant-numeric: tabular-nums;',
    );
    expect(blockOf(rules, `${DP} .side-toolbar__bottom`)).toContain('justify-content: center;');
    const btn = blockOf(rules, `${DP} .side-toolbar__btn`);
    expect(btn).toContain('width: 40px;');
    expect(btn).toContain('height: 40px;');
    expect(btn).toContain('border-radius: var(--pluma-radius-float);');
    expect(btn).toContain('backdrop-filter: var(--pluma-home-glass-filter);');
    expect(blockOf(rules, `${DP} .side-toolbar__btn:hover`)).toContain(
      'background: var(--pluma-home-accent-soft);',
    );
    expect(blockOf(rules, `${DP} .side-toolbar__btn.backtop span`)).toContain('font-size: 9px;');
  });
});

describe('动态详情页美化：柔光玻璃克制 / 动效 / 回退 / !important', () => {
  it('页面级 backdrop-filter 只有右侧悬浮操作栏与「顶部」按钮（各 webkit + 标准各 2 处）', () => {
    const rules = buildRules();
    const blur = rules
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.startsWith('backdrop-filter:') && line !== 'backdrop-filter: none;');
    expect(blur).toEqual([
      'backdrop-filter: var(--pluma-home-glass-filter);',
      'backdrop-filter: var(--pluma-home-glass-filter);',
    ]);
    const webkit = rules
      .split('\n')
      .map((line) => line.trim())
      .filter(
        (line) =>
          line.startsWith('-webkit-backdrop-filter:') && line !== '-webkit-backdrop-filter: none;',
      );
    expect(webkit).toEqual([
      '-webkit-backdrop-filter: var(--pluma-home-glass-filter);',
      '-webkit-backdrop-filter: var(--pluma-home-glass-filter);',
    ]);
  });

  it('hoverFx 开：t 站详情主卡 hover 抬升 + 悬浮阴影；关：无 hover 块', () => {
    const on = buildRules({ hoverFx: true });
    expect(on).toContain(`${DP} > .content .bili-dyn-item:hover,`);
    expect(on).toContain(`${DP} > .content .bili-dyn-item:focus-within,`);
    expect(on).toContain('transform: translateY(var(--pluma-home-hover-lift));');
    expect(on).toContain(
      'box-shadow: var(--pluma-home-card-edge), var(--pluma-home-hover-shadow);',
    );
    const off = buildRules({ hoverFx: false });
    expect(off).not.toContain(`${DP} > .content .bili-dyn-item:hover,`);
    expect(off).not.toContain('transform: translateY(var(--pluma-home-hover-lift));');
  });

  it('motion 开 / 关：关时多一条 transition-duration: 0s !important；含 tabs / 操作栏 / 关注按钮 / 详情卡', () => {
    const on = buildRules({ motion: true });
    const off = buildRules({ motion: false });
    const count = (s: string): number =>
      s.split('\n').filter((line) => line.trim() === 'transition-duration: 0s !important;').length;
    expect(count(on)).toBe(1);
    expect(count(off)).toBe(2);
    for (const needle of [
      `${DP} .bili-tabs .bili-tabs__nav__item`,
      `${DP} .side-toolbar .side-toolbar__action`,
      `${DP} .side-toolbar__btn`,
      `${DP} .reaction-item`,
      `${DP} .reaction-item__follow .bili-follow-button__action`,
      `${DP} > .content .bili-dyn-item`,
      `${DP} .opus-module-author__more .opus-more__btn`,
    ]) {
      expect(off).toContain(needle);
    }
    expect(on).toContain('@media (prefers-reduced-motion: reduce)');
  });

  it('回退：reduced-transparency / 不支持 backdrop-filter → 卡片实色 + 关闭操作栏与顶部按钮 blur', () => {
    const rules = buildRules();
    expect(rules).toContain('@media (prefers-reduced-transparency: reduce)');
    expect(rules).toContain(
      '@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px)))',
    );
    expect(rules).toContain('--pluma-home-card-bg: var(--pluma-home-page-surface);');
    expect(rules).toContain(
      `${DP} .side-toolbar__box,\n  ${DP} .side-toolbar__btn {\n    -webkit-backdrop-filter: none;`,
    );
  });

  it('!important 白名单：隐藏顶栏 / 背景层、作者名 inline 粉色、opus chip inline 字号、关注按钮高度、motion 归零', () => {
    const allowed = new Set([
      'display: none !important;',
      'color: var(--pluma-home-card-title) !important;',
      'font-size: 14px !important;',
      'height: 32px !important;',
      'transition-duration: 0s !important;',
    ]);
    for (const line of buildRules({ motion: false })
      .split('\n')
      .filter((l) => l.includes('!important'))
      .map((l) => l.trim())) {
      expect(allowed.has(line), `白名单外的 !important：${line}`).toBe(true);
    }
  });
});

describe('动态详情页美化：hoverFx 覆盖（2026-12-27 审查补齐）', () => {
  it('www 站 opus 正文卡（.bili-opus-view）也参与 hoverFx 抬升；关闭时不生成', () => {
    const on = buildRules({ hoverFx: true });
    expect(on).toContain(
      `${DP} .bili-opus-view:hover,\n${DP} .bili-opus-view:focus-within {\n  transform: translateY(var(--pluma-home-hover-lift));`,
    );
    const off = buildRules({ hoverFx: false });
    expect(off).not.toContain(`${DP} .bili-opus-view:hover,`);
  });
});
