/**
 * 个人空间页美化 CSS 生成单测（ADR 0060）。
 *
 * 覆盖：
 * - 复用首页规格：作用域 tokens / 根变量 / 网格断点 / 壁纸 + `#app` 表面 / 卡片令牌；
 * - 页面布局：原 mini header + 主题背景隐藏；`#app` 内联 `margin-top:-64px` 必须被 `!important` 压回 0；
 * - 头部英雄卡：banner 圆角 + 玻璃信息条 + 隐藏原深色遮罩 `.header-upinfo-bg-shadow` + 头像环 + 软强调按钮；
 * - 空间导航条：sticky 胶囊 + 真实柔光玻璃（blur）+ 清掉 B站 `.nav-bar` 全宽描边环 + 软强调 tab；
 * - 右侧栏：全部卡片玻璃化（含 `.elec-section` / `.aside-card`）+ 充电 / 关注 / 下载按钮软强调胶囊 + 游戏卡内层；
 * - 卡片 / 动态 / 侧栏筛选 / 收藏 / 追番 / 合集 / 设置 / 分页 / 悬浮「顶部」按钮；
 * - 柔光玻璃克制：页面级只有 sticky 导航胶囊与悬浮「顶部」按钮带 `backdrop-filter`；
 * - 硬约束：无 hex / rgb / hsl 字面量、无 `url(`、无 `:host` / `:root`、`!important` 白名单、motion / hoverFx / 回退。
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { scopeTokensCss } from '../../../../src/content/home-beautify/css';
import { ROOT_ATTR } from '../../../../src/content/home-beautify/selectors';
import { buildSpaceBeautifyCss } from '../../../../src/content/home-beautify/space-css';
import {
  HOME_BEAUTIFY_DEFAULTS,
  type HomeBeautifySettings,
} from '../../../../src/shared/types/home-beautify';

const TOKENS_CSS = readFileSync(join(process.cwd(), 'src/design/tokens.css'), 'utf8');
const SCOPED_TOKENS = scopeTokensCss(TOKENS_CSS);
const SCOPE = `html[${ROOT_ATTR}='on']`;
const SP = `${SCOPE} #app`;

function settings(overrides: Partial<HomeBeautifySettings> = {}): HomeBeautifySettings {
  return { ...HOME_BEAUTIFY_DEFAULTS, ...overrides };
}

function build(overrides: Partial<HomeBeautifySettings> = {}): string {
  return buildSpaceBeautifyCss(settings(overrides), { tokensCss: TOKENS_CSS });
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

describe('空间页美化：作用域 / 结构', () => {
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

  it('隐藏原 mini header 与主题背景层；复用首页壁纸 + #app 表面', () => {
    const rules = buildRules();
    const hide = blockOf(rules, `${SCOPE} #biliMainHeader,\n${SP} .space-theme-bg`);
    expect(hide).toContain('display: none;');
    expect(rules).toContain(`${SCOPE} #app {\n  padding-top: 76px;`);
    expect(rules).toContain('background-image: var(--pluma-home-wallpaper-gradient);');
    // B站 在 #app 上写了 inline margin-top:-64px（给原 64px 顶栏让位）→ 必须 !important 压回
    expect(rules).toContain(`${SP} {\n  margin-top: 0 !important;`);
  });

  it('布局：全宽 gutter + 内容 1360 居中；主页 / 动态 / 投稿 / 收藏 / 追番分栏宽度', () => {
    const rules = buildRules();
    const main = blockOf(rules, `${SP} .space-main`);
    expect(main).toContain('max-width: none;');
    expect(main).toContain('padding: 16px var(--pluma-home-gutter) 48px;');
    expect(rules).toContain(`${SP} .space-main > :not(.space-float) {`);
    expect(blockOf(rules, `${SP} .space-home > .aside`)).toContain('flex: 0 0 280px;');
    expect(blockOf(rules, `${SP} .space-dynamic__left`)).toContain('flex: 0 0 168px;');
    expect(blockOf(rules, `${SP} .space-upload .upload-sidenav`)).toContain('flex: 0 0 180px;');
    expect(blockOf(rules, `${SP} .favlist-aside`)).toContain('flex: 0 0 232px;');
    expect(blockOf(rules, `${SP} .space-subscribe .subscribe-sidebar`)).toContain(
      'flex: 0 0 180px;',
    );
  });
});

describe('空间页美化：头部英雄卡 / 导航条', () => {
  it('头部：玻璃英雄卡 + banner 168 + 隐藏深色遮罩 + 头像压边环 + 软强调操作按钮', () => {
    const rules = buildRules();
    const header = blockOf(rules, `${SP} .space-header`);
    expect(header).toContain('margin: 0 var(--pluma-home-gutter);');
    expect(header).toContain('border-radius: var(--pluma-radius-topbar);');
    expect(header).toContain('overflow: hidden;');
    expect(header).toContain('background: var(--pluma-home-card-bg);');
    expect(header).toContain(
      'box-shadow: var(--pluma-home-card-edge), var(--pluma-elevation-glow);',
    );
    expect(blockOf(rules, `${SP} .space-header .header-upinfo-bg-shadow`)).toContain(
      'display: none;',
    );
    expect(blockOf(rules, `${SP} .space-header .header-toutu`)).toContain('height: 168px;');
    // 头像容器必须是 68px 实体高度 + flex-start（B站 原 1px 高会让头像下半截被 overflow 裁掉）
    const avatarWrap = blockOf(rules, `${SP} .space-header .upinfo-avatar`);
    expect(avatarWrap).toContain('align-self: flex-start;');
    expect(avatarWrap).toContain('height: 68px;');
    expect(avatarWrap).toContain('margin: -34px 18px 0 0;');
    expect(blockOf(rules, `${SP} .space-header .space-avatar`)).toContain(
      'box-shadow: 0 0 0 3px var(--pluma-home-page-surface), 0 0 0 4px var(--pluma-line), var(--pluma-home-hover-shadow);',
    );
    expect(blockOf(rules, `${SP} .space-header .space-follow-btn`)).toContain(
      'background: var(--pluma-home-accent-fill-text);',
    );
    expect(blockOf(rules, `${SP} .space-header .message-btn`)).toContain(
      'background: var(--pluma-home-accent-soft);',
    );
    expect(blockOf(rules, `${SP} .space-header .gender`)).toContain(
      'background: var(--pluma-home-accent-fill) !important;',
    );
  });

  it('导航条：sticky 胶囊（72px）+ 真实柔光玻璃 + 清掉 B站全宽描边环 + 软强调 tab', () => {
    const rules = buildRules();
    const nav = blockOf(rules, `${SP} .space-navbar`);
    expect(nav).toContain('position: sticky;');
    expect(nav).toContain('top: 72px;');
    expect(nav).toContain('background: transparent;');
    expect(nav).toContain('box-shadow: none;');
    const main = blockOf(rules, `${SP} .space-navbar .nav-bar__main`);
    expect(main).toContain('height: 56px;');
    expect(main).toContain('border-radius: var(--pluma-radius-float);');
    expect(main).toContain('background: var(--pluma-home-card-bg);');
    expect(main).toContain('-webkit-backdrop-filter: var(--pluma-home-glass-filter);');
    expect(main).toContain('backdrop-filter: var(--pluma-home-glass-filter);');
    expect(blockOf(rules, `${SP} .space-navbar .nav-tab-cursor`)).toContain('display: none;');
    expect(blockOf(rules, `${SP} .space-navbar .nav-tab__item.active`)).toContain(
      'background: var(--pluma-home-accent-soft);',
    );
    expect(blockOf(rules, `${SP} .space-navbar .nav-tab__item-icon`)).toContain(
      'color: var(--pluma-home-card-meta) !important;',
    );
    expect(blockOf(rules, `${SP} .space-navbar .nav-search-input`)).toContain(
      'border-radius: var(--pluma-radius-pill);',
    );
  });
});

describe('空间页美化：右侧栏 / 卡片 / 各 Tab', () => {
  it('右侧栏全部卡片玻璃化（含充电 .elec-section 与直播间 .aside-card）', () => {
    const rules = buildRules();
    for (const cls of [
      '.auth-section',
      '.upload-section',
      '.elec-section',
      '.ann-section',
      '.aside-card',
      '.info-section',
      '.game-section',
    ]) {
      expect(rules).toContain(`${SP} ${cls}`);
    }
    const group = rules.slice(
      rules.indexOf(`${SP} .auth-section,\n${SP} .upload-section`),
      rules.indexOf('}', rules.indexOf(`${SP} .auth-section,\n${SP} .upload-section`)),
    );
    expect(group).toContain('background: var(--pluma-home-card-bg);');
    expect(group).toContain('border-radius: var(--pluma-home-card-radius);');
    expect(group).toContain(
      'box-shadow: var(--pluma-home-card-edge), var(--pluma-elevation-glow);',
    );
  });

  it('充电 / 直播间 / 游戏下载：软强调胶囊（不再品牌粉 / 天蓝描边）', () => {
    const rules = buildRules();
    const charge = blockOf(rules, `${SP} .charge-btn`);
    expect(charge).toContain('background: var(--pluma-home-accent-soft);');
    expect(charge).toContain('color: var(--pluma-home-accent-soft-text);');
    expect(charge).toContain('border: 0;');
    expect(charge).toContain('border-radius: var(--pluma-radius-pill);');
    expect(charge).toContain('white-space: nowrap;');
    expect(blockOf(rules, `${SP} .charge-btn:hover`)).toContain(
      'background: var(--pluma-home-accent-fill-text);',
    );
    const follow = blockOf(rules, `${SP} .living-section__follow`);
    expect(follow).toContain('background: var(--pluma-home-accent-soft);');
    expect(follow).toContain('border-radius: var(--pluma-radius-pill);');
    const download = blockOf(rules, `${SP} .game-card-info__btn`);
    expect(download).toContain('background: var(--pluma-home-accent-soft);');
    expect(download).toContain('border: 0;');
    expect(download).toContain('border-radius: var(--pluma-radius-pill);');
    const game = blockOf(rules, `${SP} .game-card`);
    expect(game).toContain('border-radius: 14px;');
    expect(game).toContain(
      'background: color-mix(in srgb, var(--pluma-home-card-title) 4%, transparent);',
    );
  });

  it('空间版视频卡 / 追番卡 / 收藏夹卡：玻璃卡 + 封面圆角 + 时长药丸 + 固定两行标题', () => {
    const rules = buildRules();
    const video = blockOf(rules, `${SP} .space-main .bili-video-card:not([data-pluma-ad='1'])`);
    expect(video).toContain('background: var(--pluma-home-card-bg);');
    expect(video).toContain('border-radius: var(--pluma-home-card-radius);');
    expect(video).toContain('padding: 4px;');
    expect(
      blockOf(
        rules,
        `${SP} .space-main .bili-video-card:not([data-pluma-ad='1']) .bili-cover-card__stat:last-child`,
      ),
    ).toContain('background: var(--pluma-home-badge-bg);');
    const title = blockOf(
      rules,
      `${SP} .space-main .bili-video-card:not([data-pluma-ad='1']) .bili-video-card__title`,
    );
    expect(title).toContain('-webkit-line-clamp: 2;');
    expect(title).toContain('height: 2.7em;');
    expect(blockOf(rules, `${SP} .space-main .bili-bangumi-card`)).toContain(
      'border-radius: var(--pluma-home-card-radius);',
    );
    expect(blockOf(rules, `${SP} .space-main .fav-card`)).toContain(
      'background: var(--pluma-home-card-bg);',
    );
    expect(rules).toContain(
      `${SP} .space-main .fav-card .folder-cover-card__back1,\n${SP} .space-main .fav-card .folder-cover-card__back2 {\n  display: none;`,
    );
  });

  it('动态 / 侧栏筛选 / 设置 / 分页 / 悬浮顶部按钮', () => {
    const rules = buildRules();
    expect(blockOf(rules, `${SP} .bili-dyn-item`)).toContain(
      'background: var(--pluma-home-card-bg);',
    );
    expect(blockOf(rules, `${SP} .bili-dyn-item .bili-topic`)).toContain(
      'background: var(--pluma-home-accent-soft);',
    );
    expect(blockOf(rules, `${SP} .bili-dyn-content__orig`)).toContain(
      'background: color-mix(in srgb, var(--pluma-home-card-title) 5%, transparent);',
    );
    expect(blockOf(rules, `${SP} .side-nav .side-nav__item.active`)).toContain(
      'background: var(--pluma-home-accent-soft);',
    );
    expect(
      blockOf(rules, `${SP} .space-settings .vui_switch--switch.is-checked .vui_switch-core`),
    ).toContain('background: var(--pluma-home-accent-fill);');
    expect(blockOf(rules, `${SP} .space-settings .order-main`)).toContain(
      'border-radius: var(--pluma-home-card-radius);',
    );
    expect(blockOf(rules, `${SP} .vui_pagenation .vui_pagenation--btns .vui_button`)).toContain(
      'border-radius: 12px;',
    );
    const float = blockOf(rules, `${SP} .space-float .float-button`);
    expect(float).toContain('width: 40px;');
    expect(float).toContain('height: 40px;');
    expect(float).toContain('backdrop-filter: var(--pluma-home-glass-filter);');
  });

  it('图文投稿页：内容 Tab 软强调胶囊 + .opus-card 玻璃卡（封面满宽贴顶、标题只加左右内边距）', () => {
    const rules = buildRules();
    const tab = blockOf(rules, `${SP} .space-upload .content-tab`);
    expect(tab).toContain('height: 40px;');
    expect(tab).toContain('border-radius: var(--pluma-radius-pill);');
    expect(tab).toContain('color: var(--pluma-home-card-meta);');
    expect(blockOf(rules, `${SP} .space-upload .content-tab.active`)).toContain(
      'background: var(--pluma-home-accent-soft);',
    );
    const card = blockOf(rules, `${SP} .space-upload .opus-card`);
    expect(card).toContain('background: var(--pluma-home-card-bg);');
    expect(card).toContain('border-radius: var(--pluma-home-card-radius);');
    expect(card).toContain('box-shadow: var(--pluma-home-card-edge), var(--pluma-elevation-glow);');
    expect(card).toContain('overflow: hidden;');
    expect(
      blockOf(
        rules,
        `${SP} .space-upload .opus-card .opus-card__cover,\n${SP} .space-upload .opus-card .opus-card__cover .bili-cover-card__thumbnail`,
      ),
    ).toContain('border-radius: 0;');
    const title = blockOf(rules, `${SP} .space-upload .opus-card .opus-card__title`);
    expect(title).toContain('padding: 5px 10px 6px;');
    expect(title).toContain('color: var(--pluma-home-card-title);');
    expect(title).toContain('font-size: 14px;');
    expect(blockOf(rules, `${SP} .space-upload .opus-header__bottom`)).toContain(
      'margin-top: 16px;',
    );
    expect(blockOf(rules, `${SP} .space-upload .opus-body`)).toContain('margin-top: 16px;');
  });

  it('专栏文章卡：玻璃卡 + 封面圆角 + 标题两行 + 日期 meta（空间首页专栏区与投稿专栏共用）', () => {
    const rules = buildRules();
    const card = blockOf(rules, `${SP} .space-main .article-card`);
    expect(card).toContain('background: var(--pluma-home-card-bg);');
    expect(card).toContain('border-radius: var(--pluma-home-card-radius);');
    expect(card).toContain('padding: 4px;');
    expect(card).toContain('box-shadow: var(--pluma-home-card-edge), var(--pluma-elevation-glow);');
    expect(
      blockOf(
        rules,
        `${SP} .space-main .article-card .article-card__cover,\n${SP} .space-main .article-card .article-card__cover .bili-cover-card__thumbnail`,
      ),
    ).toContain('border-radius: var(--pluma-home-cover-radius);');
    const title = blockOf(rules, `${SP} .space-main .article-card .article-card__bottom .title`);
    expect(title).toContain('color: var(--pluma-home-card-title);');
    expect(title).toContain('font-size: 14px;');
    expect(title).toContain('font-weight: 500;');
    expect(
      blockOf(rules, `${SP} .space-main .article-card .article-card__bottom .title .vui_ellipsis`),
    ).toContain('-webkit-line-clamp: 2;');
    expect(
      blockOf(rules, `${SP} .space-main .article-card .article-card__bottom .subtitle`),
    ).toContain('color: var(--pluma-home-card-meta);');
  });

  it('排序 chip：active 填充强调色；通用 .vui_button 玻璃胶囊', () => {
    const rules = buildRules();
    expect(blockOf(rules, `${SP} .radio-filter__item.radio-filter__item--active`)).toContain(
      'background: var(--pluma-home-accent-fill-text);',
    );
    const btn = blockOf(rules, `${SP} .space-main .vui_button`);
    expect(btn).toContain('border-radius: var(--pluma-radius-pill);');
    expect(btn).toContain('background: var(--pluma-home-card-bg);');
    expect(blockOf(rules, `${SP} .space-main .vui_button--active-blue`)).toContain(
      'background: var(--pluma-home-accent-fill-text);',
    );
  });
});

describe('空间页美化：柔光玻璃克制 / 动效 / 回退 / !important', () => {
  it('页面级 backdrop-filter 只有 sticky 导航胶囊与悬浮「顶部」按钮（各 webkit + 标准）', () => {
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

  it('hoverFx 开：卡片 hover 抬升 + 悬浮阴影；关：无 hover 块', () => {
    const on = buildRules({ hoverFx: true });
    const card = `${SP} .space-main .bili-video-card:not([data-pluma-ad='1'])`;
    expect(on).toContain(`${card}:hover,\n`);
    expect(on).toContain('transform: translateY(var(--pluma-home-hover-lift));');
    expect(on).toContain(
      'box-shadow: var(--pluma-home-card-edge), var(--pluma-home-hover-shadow);',
    );
    // 图文卡 / 专栏卡同一套 hover 抬升
    expect(on).toContain(`${SP} .space-main .opus-card:hover`);
    expect(on).toContain(`${SP} .space-main .article-card:hover`);
    const off = buildRules({ hoverFx: false });
    expect(off).not.toContain(`${card}:hover,\n`);
    expect(off).not.toContain('transform: translateY(var(--pluma-home-hover-lift));');
  });

  it('motion 开 / 关：关时多一条 transition-duration: 0s !important；含导航 / 充电 / 游戏按钮', () => {
    const on = buildRules({ motion: true });
    const off = buildRules({ motion: false });
    const count = (s: string): number =>
      s.split('\n').filter((line) => line.trim() === 'transition-duration: 0s !important;').length;
    expect(count(on)).toBe(1);
    expect(count(off)).toBe(2);
    for (const needle of [
      `${SP} .space-navbar .nav-tab__item`,
      `${SP} .charge-btn`,
      `${SP} .living-section__follow`,
      `${SP} .game-card-info__btn`,
      `${SP} .space-main .bili-video-card:not([data-pluma-ad='1'])`,
      `${SP} .space-main .opus-card`,
      `${SP} .space-main .article-card`,
      `${SP} .space-upload .content-tab`,
    ]) {
      expect(off).toContain(needle);
    }
    expect(on).toContain('@media (prefers-reduced-motion: reduce)');
  });

  it('回退：reduced-transparency / 不支持 backdrop-filter → 卡片实色 + 关闭导航与悬浮按钮 blur', () => {
    const rules = buildRules();
    expect(rules).toContain('@media (prefers-reduced-transparency: reduce)');
    expect(rules).toContain(
      '@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px)))',
    );
    expect(rules).toContain('--pluma-home-card-bg: var(--pluma-home-page-surface);');
    expect(rules).toContain(
      `${SP} .space-navbar .nav-bar__main {\n    -webkit-backdrop-filter: none;`,
    );
    expect(rules).toContain(
      `${SP} .space-float .float-button {\n    -webkit-backdrop-filter: none;`,
    );
  });

  it('!important 白名单：仅 #app margin-top / gender / nav 图标颜色 / 图标字号 / motion 归零 / 头像角标几何', () => {
    const allowed = new Set([
      'margin-top: 0 !important;',
      'background: var(--pluma-home-accent-fill) !important;',
      'color: var(--pluma-home-card-meta) !important;',
      'color: var(--pluma-home-accent-soft-text) !important;',
      'font-size: 16px !important;',
      'font-size: 14px !important;',
      'transition-duration: 0s !important;',
      // ADR 0073：空间页头像环与角标（覆盖 B站 头像组件内联尺寸 / 位置）
      'border: 2px solid var(--pluma-home-page-surface) !important;',
      'left: 50% !important;',
      'top: 50% !important;',
      'transform: translate(-50%, -50%) !important;',
      'width: 64px !important;',
      'height: 64px !important;',
      'width: 18px !important;',
      'height: 18px !important;',
      'border-width: 1.5px !important;',
      'width: 24px !important;',
      'height: 24px !important;',
      'left: auto !important;',
      'top: auto !important;',
      'right: 10px !important;',
      'bottom: 9px !important;',
    ]);
    for (const line of buildRules({ motion: false })
      .split('\n')
      .filter((l) => l.includes('!important'))
      .map((l) => l.trim())) {
      expect(allowed.has(line), `白名单外的 !important：${line}`).toBe(true);
    }
  });
});

describe('ADR 0073：空间头像白环与角标（含单小闪电）', () => {
  it('不裁切头像外层；画布 / 圆图按 64px 内容区居中；角标保留 B站 内联定位只缩到 18px', () => {
    const rules = buildRules();
    const header = `${SP} .space-header`;
    const avatar = blockOf(rules, `${header} .space-avatar`);
    expect(avatar).toContain('overflow: visible;');
    expect(avatar).toContain('border: 2px solid var(--pluma-home-page-surface) !important;');
    expect(blockOf(rules, `${header} .space-avatar .b-avatar__layer.center`)).toContain(
      'width: 64px !important;',
    );
    const badges = blockOf(
      rules,
      `${header} .space-avatar .b-avatar__layers > .b-avatar__layer:not(.center)`,
    );
    expect(badges).toContain('width: 18px !important;');
    expect(badges).toContain('height: 18px !important;');
    // 不再写死 left/top（单角标 / 双角标画布尺寸不同，交给 B站 等比内联定位）
    expect(badges).not.toContain('left:');
    expect(badges).not.toContain('top:');
  });
});
