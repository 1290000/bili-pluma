/**
 * 首页美化 CSS 生成单测（v3，PLAN §2.4–2.6 / §3.6 / §5）。
 *
 * 覆盖：
 * - `scopeTokensCss`（页面）与 `scopeTokensCssForShadow`（Shadow，T03 用）；
 * - 生成规则无 hex / rgb() / rgba() / hsl() 字面量，全文无 `url(`；
 * - 全部规则挂在根属性作用域下；
 * - 隐藏原 header / 频道栏；`#app` color-mix + clear 76；`body` 壁纸仅 gradient（无 texture）；
 * - v3 全宽网格（main / feed2 / aside 覆写 + gutter / 列数断点变量 + gap 16）；
 * - 宽卡玻璃（唯一非 none 的 backdrop-filter）+ 方案 E 高度链 / `calc(100% - 79px)` / cover；
 * - glass-only：无 solid / tint，普通卡片 / floor 卡 / 骨架 / 工具不铺 blur；
 * - v3 floor 统一（card padding 4 / inner 透明无内缩 / cover 16:9 / info 2 6 6 / 标题 15·1.35 /
 *   副文 12·1.45 muted / badge 绝对定位叠加）；
 * - v3.1 修 2：视频卡 / floor 卡 / 直播卡标题**固定两行整高**（`height: 2.7em`，单行标题也占满两行）；
 * - v3.1 修 3：floor badge `z-index: 4`（压过封面 picture 的 z 3）；floor 标题里的「直播中」pill
 *   （`.living`）绝对定位叠到封面右上；直播卡 `.bili-live-card` 与视频卡同一套卡面 / 尺寸；
 * - v3.1 修 4：封面各层圆角（wrap relative + `__image` / `__cover` / `__cover img` / `__mask` 统一
 *   `--pluma-home-cover-radius`；轮播 `.recommended-swipe-body` 改卡片圆角）；分类徽标白底深字
 *   （`--pluma-home-badge-surface*`，不覆盖 SVG 图标 fill）；live 卡 pill top 用 `--info-margin-top` 抵消；
 * - resultbar 类；`.roll-btn` 视觉隐藏；hoverFx 开 / 关；motion 开 / 关；
 * - `prefers-reduced-transparency` 与 `@supports not (…)` 回退块；
 * - `!important` 白名单与计数；入参再归一化。
 *
 * 反例验证（改回旧行为必红）：
 * - 加回 `--pluma-home-wallpaper-texture` / body 纹理层 → 壁纸 / 令牌组必红；
 * - `.pt-nav` 恢复 `max-width: 1120px` → topbar 组必红；
 * - 搜索恢复 `height: 36px` / `max-width: 280px` → topbar 组必红；
 * - 网格恢复 `minmax(220px, 1fr)` → 网格组必红；
 * - 默认 bgAlpha 改回 90 → 本文件 + normalize / panel 必红；
 * - floor info padding 恢复 `0 12 16` 或 badge 改回静态流 → floor 组必红；
 * - 标题改回 `height: auto; max-height: 2.7em`（单行标题不再占两行）→ 视频卡 / floor / 直播卡标题组必红；
 * - floor badge 改回 `z-index: 2`（被封面 picture 盖住）→ badge 组必红；
 * - 删封面各层圆角 / wrap 的 `position: relative` / 轮播 body 圆角 → 封面组必红；
 * - 分类徽标改回蓝底（`--pluma-home-accent-fill-text`）→ badge 组必红；
 * - 删 `.bili-live-card` 规则 / 把「直播中」pill 改回流内 → 直播卡组必红；
 * - 删轮播高度链 / `calc(100% - 79px)` / `object-fit: cover` → 方案 E 组必红；
 * - 删 `scopeTokensCss` 的 `:root` / `color-scheme` 处理 → 第一组断言必红；
 * - 删隐藏 `.bili-header` 的 `display: none` 规则 → 隐藏组必红；
 * - 视频卡规则加 `backdrop-filter: var(--pluma-home-glass-filter)` → glass-only 组必红；
 * - 任意规则加 `url(` → 全文 `url(` 断言必红；
 * - 删 `prefers-reduced-transparency` 回退块 → 回退组必红；
 * - 删 motion 关的 `0s !important` 块 → motion 组必红。
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  buildHomeBeautifyCss,
  scopeTokensCss,
  scopeTokensCssForShadow,
} from '../../../../src/content/home-beautify/css';
import {
  CHANNEL_ICONS_SELECTOR,
  CONTAINER_SELECTOR,
  FEED_ROOT_SELECTOR,
  FIXED_CHANNEL_SELECTOR,
  HEADER_CHANNEL_SELECTOR,
  HEADER_SELECTOR,
  ORIG_CHANNEL_ICON,
  ORIG_CHANNEL_LINK,
  ORIG_CHANNEL_LINK_RIGHT,
  ORIG_LEFT_LINK,
  ORIG_RIGHT_LINK,
  ORIG_SEARCH_INPUT,
  PALETTE_SELECTOR,
  RESULTBAR_CLASS,
  RESULTBAR_COUNT_CLASS,
  RIGHT_CHANNEL_SELECTOR,
  ROLL_BTN_SELECTOR,
  ROOT_ATTR,
  STYLE_ID,
  VIDEO_CARD_SELECTOR,
} from '../../../../src/content/home-beautify/selectors';
import {
  FEED_CONTAINER_SELECTOR as HOME_FEED_CONTAINER_SELECTOR,
  FLOOR_CARD_SELECTOR as HOME_FLOOR_CARD_SELECTOR,
  SWIPE_SELECTOR as HOME_SWIPE_SELECTOR,
} from '../../../../src/content/home-beautify/selectors';
import {
  FLOOR_CARD_SELECTOR,
  FEED_CONTAINER_SELECTOR,
  SWIPE_SELECTOR,
} from '../../../../src/content/site-clean/home-selectors';
import {
  HOME_BEAUTIFY_DEFAULTS,
  type HomeBeautifySettings,
} from '../../../../src/shared/types/home-beautify';

const TOKENS_CSS = readFileSync(join(process.cwd(), 'src/design/tokens.css'), 'utf8');
const SCOPED_TOKENS = scopeTokensCss(TOKENS_CSS);
const SCOPE = `html[${ROOT_ATTR}='on']`;

function settings(overrides: Partial<HomeBeautifySettings> = {}): HomeBeautifySettings {
  return { ...HOME_BEAUTIFY_DEFAULTS, ...overrides };
}

function build(overrides: Partial<HomeBeautifySettings> = {}): string {
  return buildHomeBeautifyCss(settings(overrides), { tokensCss: TOKENS_CSS });
}

/** 生成 CSS 去掉开头的「作用域化 tokens」部分，只剩规则部分 */
function rulesOf(css: string): string {
  return css.slice(SCOPED_TOKENS.length);
}

function buildRules(overrides: Partial<HomeBeautifySettings> = {}): string {
  return rulesOf(build(overrides));
}

/** 取以 `selector {` 开头的那一段声明块（到第一个 `}`） */
function blockOf(rules: string, selector: string): string {
  const start = rules.indexOf(`${selector} {`);
  if (start === -1) return '';
  const end = rules.indexOf('}', start);
  return rules.slice(start, end === -1 ? undefined : end);
}

describe('scopeTokensCss：tokens.css 作用域化', () => {
  it('恰好替换两处 :host, :root（缩进保留）', () => {
    const matches = SCOPED_TOKENS.match(/html\[data-pluma-home-beautify='on'\] \{/g) ?? [];
    expect(matches.length).toBe(2);
    expect(SCOPED_TOKENS).toContain(`  ${SCOPE} {`);
  });

  it('结果里无 :host、无 :root（注释一并剥离）', () => {
    expect(SCOPED_TOKENS).not.toContain(':host');
    expect(SCOPED_TOKENS).not.toContain(':root');
  });

  it('删除 color-scheme 声明，但保留 prefers-color-scheme 深色媒体查询', () => {
    expect(SCOPED_TOKENS).not.toMatch(/^\s*color-scheme\s*:/m);
    expect(SCOPED_TOKENS).not.toContain('light dark');
    expect(SCOPED_TOKENS).toContain('@media (prefers-color-scheme: dark)');
  });

  it('深色块仍在：--pluma-home-* 的浅 / 深两套值都在', () => {
    expect(SCOPED_TOKENS.match(/--pluma-home-page-surface:/g)?.length).toBe(2);
    expect(SCOPED_TOKENS).toContain('--pluma-home-glass-topbar-bg: rgba(36, 36, 36, 0.66)');
    expect(SCOPED_TOKENS).toContain('--pluma-home-glass-topbar-bg: rgba(255, 255, 255, 0.62)');
  });

  it('v2 新令牌全部有定义，solid / tint 六个令牌与 wallpaper-texture 已删除', () => {
    for (const token of [
      '--pluma-radius-float',
      '--pluma-radius-topbar',
      '--pluma-home-page-surface',
      '--pluma-home-wallpaper-gradient',
      '--pluma-home-glass-card-bg',
      '--pluma-home-card-border',
      '--pluma-home-card-edge',
      '--pluma-home-glass-topbar-bg',
      '--pluma-home-glass-filter',
      '--pluma-home-glass-filter-surface',
      '--pluma-home-glass-topbar-shadow',
      '--pluma-home-badge-bg',
      '--pluma-home-badge-text',
      '--pluma-home-hover-lift',
      '--pluma-home-hover-shadow',
      '--pluma-home-duration',
      // B-lite T02 令牌桥（ADR 0056 §3.3）
      '--pluma-home-card-title',
      '--pluma-home-card-meta',
      '--pluma-home-accent-fill',
      '--pluma-home-accent-fill-text',
      '--pluma-home-accent-soft',
      '--pluma-home-accent-soft-text',
      // v3.1 修 4：白底分类徽标（封面左上角 直播/番剧/国创…）
      '--pluma-home-badge-surface',
      '--pluma-home-badge-surface-fg',
    ]) {
      expect(SCOPED_TOKENS, `缺少令牌定义：${token}`).toContain(`${token}:`);
    }
    for (const removed of [
      '--pluma-home-solid-card-bg',
      '--pluma-home-tint-card-bg',
      '--pluma-home-solid-topbar-bg',
      '--pluma-home-tint-topbar-bg',
      '--pluma-home-solid-topbar-shadow',
      '--pluma-home-tint-topbar-shadow',
      '--pluma-home-wallpaper-texture',
    ]) {
      expect(SCOPED_TOKENS, `不应再有：${removed}`).not.toContain(removed);
    }
    expect(SCOPED_TOKENS).not.toContain('repeating-linear-gradient');
  });

  it('壁纸渐变值逐字照搬 Preview mock-data（浅 / 深；仅 gradient 一层）', () => {
    // Prettier 会把长渐变拆行（并在括号内侧留空格），比较前折叠空白
    const flat = SCOPED_TOKENS.replace(/\s+/g, ' ').replace(/\(\s+/g, '(').replace(/\s+\)/g, ')');
    expect(flat).toContain('radial-gradient(900px 520px at 12% 8%, #dce9ff 0%, transparent 60%)');
    expect(flat).toContain('radial-gradient(900px 520px at 12% 8%, #17263f 0%, transparent 62%)');
    expect(flat).toContain('linear-gradient(160deg, #f7f9fc 0%, #eef2f8 100%)');
    expect(flat).toContain('linear-gradient(160deg, #0b0d11 0%, #05070a 100%)');
    // v3：纹理层（repeating-linear-gradient）已删
    expect(flat).not.toContain('repeating-linear-gradient');
    expect(SCOPED_TOKENS.match(/--pluma-home-wallpaper-gradient:/g)?.length).toBe(2);
    expect(SCOPED_TOKENS).not.toContain('--pluma-home-wallpaper-texture');
  });

  it('修改后的令牌值对齐 Preview（card-border / topbar-shadow / glass-filter / card-bg / badge）', () => {
    expect(SCOPED_TOKENS).toContain('--pluma-home-card-border: rgba(255, 255, 255, 0.45);');
    expect(SCOPED_TOKENS).toContain('--pluma-home-card-border: rgba(255, 255, 255, 0.1);');
    expect(SCOPED_TOKENS).toContain(
      '--pluma-home-glass-topbar-shadow: 0 2px 24px rgba(0, 0, 0, 0.06), 0 1px 2px rgba(0, 0, 0, 0.04);',
    );
    expect(SCOPED_TOKENS).toContain(
      '--pluma-home-glass-topbar-shadow: 0 4px 24px rgba(0, 0, 0, 0.45);',
    );
    expect(SCOPED_TOKENS).toContain('--pluma-home-glass-filter: blur(20px) saturate(180%);');
    expect(SCOPED_TOKENS).toContain('--pluma-home-glass-filter: blur(20px) saturate(160%);');
    expect(SCOPED_TOKENS).toContain('--pluma-home-glass-card-bg: rgba(255, 255, 255, 0.82);');
    expect(SCOPED_TOKENS).toContain('--pluma-home-glass-card-bg: rgba(36, 36, 36, 0.8);');
    expect(SCOPED_TOKENS).toContain('--pluma-home-badge-bg: rgba(0, 0, 0, 0.62);');
    expect(SCOPED_TOKENS).toContain('--pluma-home-badge-text: #ffffff;');
    expect(SCOPED_TOKENS).toContain(
      '--pluma-home-card-edge: inset 0 0 0 1px var(--pluma-home-card-border);',
    );
  });

  it('空串 / 非字符串 → 空串（不抛）', () => {
    expect(scopeTokensCss('')).toBe('');
    expect(scopeTokensCss(undefined as unknown as string)).toBe('');
  });
});

describe('scopeTokensCssForShadow：Shadow 令牌（T03 用）', () => {
  const shadow = scopeTokensCssForShadow(TOKENS_CSS);

  it('两处 :host, :root 重写为 :host，无 :root 残留', () => {
    expect((shadow.match(/^[ \t]*:host \{/gm) ?? []).length).toBe(2);
    expect(shadow).not.toContain(':root');
    expect(shadow).not.toContain(':host,');
  });

  it('保留深色 @media 与 color-scheme 声明（Shadow 内原生控件）', () => {
    expect(shadow).toContain('@media (prefers-color-scheme: dark)');
    expect(shadow).toMatch(/^\s*color-scheme\s*:/m);
    expect(shadow).toContain('light dark');
  });

  it('剥掉注释（无 :host 注释残留）', () => {
    expect(shadow).not.toContain('/*');
    expect(shadow).not.toContain('*/');
  });

  it('空串 / 非字符串 → 空串（不抛）', () => {
    expect(scopeTokensCssForShadow('')).toBe('');
    expect(scopeTokensCssForShadow(undefined as unknown as string)).toBe('');
  });
});

describe('buildHomeBeautifyCss：结构与作用域', () => {
  it('以作用域化 tokens 开头', () => {
    expect(build().startsWith(SCOPED_TOKENS)).toBe(true);
  });

  it('全部规则都挂在根属性作用域下（无裸 .bili-* / #app 选择器）', () => {
    const unscopedLines = buildRules()
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => /^[.#]/.test(line));
    expect(unscopedLines).toEqual([]);
  });

  it('生成规则无 hex / rgb() / rgba() / hsl() 字面量；全文无 url( / :host / :root / color-scheme 声明', () => {
    const rules = buildRules();
    const css = build();
    expect(rules).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(rules).not.toMatch(/\brgba?\s*\(/);
    expect(rules).not.toMatch(/\bhsla?\s*\(/);
    expect(css).not.toContain('url(');
    expect(css).not.toContain(':host');
    expect(css).not.toContain(':root');
    expect(css).not.toMatch(/^\s*color-scheme\s*:/m);
    expect(css).not.toContain('light dark');
  });

  it('selectors：re-export 与 site-clean/home-selectors 一致（单一真相源）+ v2 常量值', () => {
    expect(HOME_FEED_CONTAINER_SELECTOR).toBe(FEED_CONTAINER_SELECTOR);
    expect(HOME_FLOOR_CARD_SELECTOR).toBe(FLOOR_CARD_SELECTOR);
    expect(HOME_SWIPE_SELECTOR).toBe(SWIPE_SELECTOR);
    expect(STYLE_ID).toBe('pluma-home-beautify-style');
    expect(ROOT_ATTR).toBe('data-pluma-home-beautify');
    expect(HEADER_SELECTOR).toBe('.bili-header');
    expect(FIXED_CHANNEL_SELECTOR).toBe('.header-channel');
    expect(HEADER_CHANNEL_SELECTOR).toBe('.bili-header__channel');
    expect(CHANNEL_ICONS_SELECTOR).toBe('.channel-icons');
    expect(RIGHT_CHANNEL_SELECTOR).toBe('.right-channel-container');
    expect(FEED_ROOT_SELECTOR).toBe('.bili-feed4');
    expect(CONTAINER_SELECTOR).toBe('.container.is-version8');
    expect(VIDEO_CARD_SELECTOR).toBe(".bili-video-card.is-rcmd:not([data-pluma-ad='1'])");
    expect(ROLL_BTN_SELECTOR).toBe('.roll-btn');
    expect(PALETTE_SELECTOR).toBe('.palette-button-wrap, .palette-button-outer');
    expect(RESULTBAR_CLASS).toBe('pluma-home-resultbar');
    expect(RESULTBAR_COUNT_CLASS).toBe('pluma-home-resultbar__count');
    expect(ORIG_LEFT_LINK).toBe('.left-entry a[href]');
    expect(ORIG_RIGHT_LINK).toBe('.right-entry a[href]');
    expect(ORIG_CHANNEL_LINK).toBe('.channel-items__left .channel-link');
    expect(ORIG_CHANNEL_LINK_RIGHT).toBe('.channel-items__right .channel-link__right');
    expect(ORIG_CHANNEL_ICON).toBe('.channel-icons__item');
    expect(ORIG_SEARCH_INPUT).toBe('.center-search-container input');
  });
});

describe('根变量：cardRadius / bgAlpha / motion / card-bg', () => {
  it('cardRadius → --pluma-home-card-radius；封面用表达式派生（无频道圆角）', () => {
    expect(buildRules({ cardRadius: 0 })).toContain('--pluma-home-card-radius: 0px;');
    expect(buildRules({ cardRadius: 24 })).toContain('--pluma-home-card-radius: 24px;');
    expect(buildRules({ cardRadius: 16 })).toContain('--pluma-home-card-radius: 16px;');
    const rules = buildRules();
    expect(rules).toContain(
      '--pluma-home-cover-radius: max(0px, calc(var(--pluma-home-card-radius) - 4px));',
    );
    expect(rules).not.toContain('--pluma-home-channel-radius');
  });

  it('bgAlpha → --pluma-home-bg-alpha（数字），默认 100', () => {
    expect(buildRules({ bgAlpha: 0 })).toContain('--pluma-home-bg-alpha: 0;');
    expect(buildRules({ bgAlpha: 55 })).toContain('--pluma-home-bg-alpha: 55;');
    expect(buildRules({ bgAlpha: 100 })).toContain('--pluma-home-bg-alpha: 100;');
    expect(buildRules()).toContain('--pluma-home-bg-alpha: 100;');
  });

  it('网格几何根变量：--pluma-home-gutter 默认 16 / --pluma-home-cols 默认 2', () => {
    const rules = buildRules();
    expect(rules).toContain('--pluma-home-gutter: 16px;');
    expect(rules).toContain('--pluma-home-cols: 2;');
  });

  it('motion → --pluma-home-motion-duration（150ms / 0s）；card-bg 指向 glass 令牌', () => {
    expect(buildRules({ motion: true })).toContain('--pluma-home-motion-duration: 150ms;');
    expect(buildRules({ motion: false })).toContain('--pluma-home-motion-duration: 0s;');
    expect(buildRules()).toContain('--pluma-home-card-bg: var(--pluma-home-glass-card-bg);');
  });
});

describe('隐藏原顶栏 / 频道栏 + clear + 壁纸两层', () => {
  it('隐藏五类节点（display: none !important）', () => {
    const rules = buildRules();
    expect(rules).toContain(
      [
        `${SCOPE} .bili-header,`,
        `${SCOPE} .header-channel,`,
        `${SCOPE} .bili-header__channel,`,
        `${SCOPE} .channel-icons,`,
        `${SCOPE} .right-channel-container {`,
        `  display: none !important;`,
        `}`,
      ].join('\n'),
    );
  });

  it('#app：padding-top 76px + color-mix（bgAlpha 驱动）', () => {
    const rules = buildRules();
    const appBlock = blockOf(rules, `${SCOPE} #app`);
    expect(appBlock).toContain('padding-top: 76px;');
    expect(appBlock).toContain(
      'background: color-mix(in srgb, var(--pluma-home-page-surface) calc(var(--pluma-home-bg-alpha, 100) * 1%), transparent);',
    );
  });

  it('壁纸仅 gradient 一层：body 清空背景，body::before 固定层（fixed + cover + center，无 texture）', () => {
    const rules = buildRules();
    const bodyBlock = blockOf(rules, `${SCOPE} body`);
    expect(bodyBlock).toContain('background-image: none;');
    // v3.1 性能：不再用 background-attachment: fixed（整页重绘）
    expect(rules).not.toContain('background-attachment: fixed;');
    const layer = blockOf(rules, `${SCOPE} body::before`);
    expect(layer).toContain('position: fixed;');
    expect(layer).toContain('inset: 0;');
    expect(layer).toContain('z-index: -1;');
    expect(layer).toContain('pointer-events: none;');
    expect(layer).toContain('background-image: var(--pluma-home-wallpaper-gradient);');
    expect(layer).toContain('background-size: cover;');
    expect(layer).toContain('background-position: center;');
    // v3：纹理层已删
    expect(layer).not.toContain('--pluma-home-wallpaper-texture');
    expect(rules).not.toContain('wallpaper-texture');
  });

  it('旧 banner 壁纸逻辑已删除（无 #app::before / wallpaper-image / blur 48px）', () => {
    const rules = buildRules();
    expect(rules).not.toContain('#app::before');
    expect(rules).not.toContain('--pluma-home-wallpaper-image');
    expect(rules).not.toContain('filter: blur(48px)');
  });
});

describe('v3 全宽网格 + 宽卡玻璃 + 方案 E', () => {
  it('网格断点变量：<768 2 列 / 768 3+gutter24 / 1024 4+gutter32 / 1280 5+gutter40 / 1440 gutter48 / 1920 gutter64', () => {
    const rules = buildRules();
    expect(rules).toContain(
      [
        `@media (min-width: 768px) {`,
        `  ${SCOPE} {`,
        `    --pluma-home-cols: 3;`,
        `    --pluma-home-gutter: 24px;`,
        `  }`,
        `}`,
      ].join('\n'),
    );
    expect(rules).toContain(
      [
        `@media (min-width: 1024px) {`,
        `  ${SCOPE} {`,
        `    --pluma-home-cols: 4;`,
        `    --pluma-home-gutter: 32px;`,
        `  }`,
        `}`,
      ].join('\n'),
    );
    expect(rules).toContain(
      [
        `@media (min-width: 1280px) {`,
        `  ${SCOPE} {`,
        `    --pluma-home-cols: 5;`,
        `    --pluma-home-gutter: 40px;`,
        `  }`,
        `}`,
      ].join('\n'),
    );
    expect(rules).toContain(
      [
        `@media (min-width: 1440px) {`,
        `  ${SCOPE} {`,
        `    --pluma-home-gutter: 48px;`,
        `  }`,
        `}`,
      ].join('\n'),
    );
    expect(rules).toContain(
      [
        `@media (min-width: 1920px) {`,
        `  ${SCOPE} {`,
        `    --pluma-home-gutter: 64px;`,
        `  }`,
        `}`,
      ].join('\n'),
    );
  });

  it('main / feed2 / aside 覆写为全宽（gutter 由 main 的 padding-inline 提供）', () => {
    const rules = buildRules();
    const main = blockOf(rules, `${SCOPE} main.bili-feed4-layout`);
    expect(main).toContain('max-width: none;');
    expect(main).toContain('width: 100%;');
    expect(main).toContain('padding-inline: var(--pluma-home-gutter);');

    const feed = blockOf(rules, `${SCOPE} .feed2,\n${SCOPE} .recommended-container_floor-aside`);
    expect(feed).toContain('width: 100%;');
    expect(feed).toContain('max-width: none;');
    expect(feed).toContain('padding-inline: 0;');
  });

  it('.container.is-version8：repeat(var(--pluma-home-cols), minmax(0, 1fr)) / gap 16 / 全宽', () => {
    const rules = buildRules();
    const grid = blockOf(rules, `${SCOPE} .container.is-version8`);
    expect(grid).toContain('display: grid;');
    expect(grid).toContain(
      'grid-template-columns: repeat(var(--pluma-home-cols), minmax(0, 1fr));',
    );
    expect(grid).toContain('gap: 16px;');
    expect(grid).toContain('width: 100%;');
    expect(grid).toContain('max-width: none;');
    expect(grid).toContain('margin: 0;');
    expect(rules).toContain(`${SCOPE} .bili-feed-card {\n  min-width: 0;\n}`);
    // 旧网格写法不得再出现
    expect(rules).not.toContain('minmax(220px, 1fr)');
    expect(rules).not.toContain('min(100% - 32px, 1360px)');
    expect(rules).not.toContain('margin-inline: auto');
  });

  it('.recommended-swipe：span 2 + 半透卡面（v3.1 去掉 backdrop-filter 以消除滚动卡顿）', () => {
    const rules = buildRules();
    const swipe = blockOf(rules, `${SCOPE} .recommended-swipe`);
    expect(swipe).toContain('grid-column: span 2;');
    expect(swipe).toContain('width: auto;');
    expect(swipe).toContain('max-width: none;');
    expect(swipe).toContain('overflow: hidden;');
    expect(swipe).toContain('background: var(--pluma-home-card-bg);');
    expect(swipe).not.toContain('backdrop-filter');
    expect(swipe).toContain('border-radius: var(--pluma-home-card-radius);');
    expect(swipe).toContain(
      'box-shadow: var(--pluma-home-card-edge), var(--pluma-elevation-glow);',
    );
    expect(swipe).toContain(
      'transition: transform var(--pluma-home-motion-duration) var(--pluma-ease),',
    );
    expect(swipe).toContain('box-shadow var(--pluma-home-motion-duration) var(--pluma-ease);');

    // B站 `.recommended-swipe-body` 写死 border-radius:6px + overflow:hidden → 会把轮播内容裁成 6px 圆角，
    // 必须覆盖成卡片圆角（与 `.recommended-swipe` 外框 16~24px 一致）
    const body = blockOf(rules, `${SCOPE} .recommended-swipe-body`);
    expect(body).toContain('border-radius: var(--pluma-home-card-radius);');
  });

  it('轮播方案 E：9 个高度链选择器 100% + 图片区 calc(100% - 79px) + img cover', () => {
    const rules = buildRules();
    const chain = [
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
    ].join('\n');
    expect(rules).toContain(chain);

    const area = blockOf(rules, `${SCOPE} .recommended-swipe .carousel-area`);
    expect(area).toContain('height: calc(100% - 79px);');

    const areaImg = blockOf(rules, `${SCOPE} .recommended-swipe .carousel-area-img`);
    expect(areaImg).toContain('height: 100%;');

    const img = blockOf(rules, `${SCOPE} .recommended-swipe .carousel-area-img img`);
    expect(img).toContain('width: 100%;');
    expect(img).toContain('height: 100%;');
    expect(img).toContain('object-fit: cover;');
  });
});

describe('glass-only：无 solid / tint；仅宽卡铺 blur', () => {
  it('规则里没有任何 solid / tint 令牌引用', () => {
    const rules = buildRules();
    for (const removed of [
      '--pluma-home-solid-card-bg',
      '--pluma-home-tint-card-bg',
      '--pluma-home-solid-topbar-bg',
      '--pluma-home-tint-topbar-bg',
      '--pluma-home-solid-topbar-shadow',
      '--pluma-home-tint-topbar-shadow',
    ]) {
      expect(rules).not.toContain(removed);
    }
    expect(rules).not.toMatch(/--pluma-home-(?:solid|tint)-/);
  });

  it('非 none 的 backdrop-filter 只在右侧三个按钮（v3.1：柔光玻璃；卡片/轮播不铺 blur）', () => {
    const rules = buildRules();
    const declarations = Array.from(
      rules.matchAll(/(?:-webkit-)?backdrop-filter\s*:\s*([^;{}]+);/g),
      (match) => (match[1] ?? '').trim(),
    );
    const nonNone = declarations.filter((value) => value !== 'none');
    expect(nonNone).toEqual(['var(--pluma-home-glass-filter)', 'var(--pluma-home-glass-filter)']);
    expect(declarations.filter((value) => value === 'none').length).toBeGreaterThanOrEqual(1);
    // 卡片 / floor / 轮播宽卡仍然不铺 blur
    expect(blockOf(rules, `${SCOPE} ${VIDEO_CARD_SELECTOR}`)).not.toMatch(
      /backdrop-filter\s*:\s*var\(/,
    );
    expect(blockOf(rules, `${SCOPE} .recommended-swipe`)).not.toContain('backdrop-filter');
  });

  it('视频卡规则：卡面 / 圆角 / padding 4 / 细边 + glow / 过渡，且没有非 none 的 backdrop-filter', () => {
    const rules = buildRules();
    const card = blockOf(rules, `${SCOPE} ${VIDEO_CARD_SELECTOR}`);
    expect(card).toContain('background: var(--pluma-home-card-bg);');
    expect(card).toContain('border-radius: var(--pluma-home-card-radius);');
    expect(card).toContain('padding: 4px;');
    expect(card).toContain('box-shadow: var(--pluma-home-card-edge), var(--pluma-elevation-glow);');
    expect(card).toContain('backdrop-filter: none;');
    expect(card).not.toMatch(/backdrop-filter\s*:\s*var\(/);
    expect(card).toContain(
      'transition: transform var(--pluma-home-motion-duration) var(--pluma-ease),',
    );
  });

  it('封面：__image--wrap relative + 圆角 + overflow hidden；__image / __cover(picture) / mask 统一封面圆角', () => {
    const rules = buildRules();
    const base = `${SCOPE} ${VIDEO_CARD_SELECTOR}`;
    const wrap = blockOf(rules, `${base} .bili-video-card__image--wrap`);
    // B站 picture.__cover 是 absolute（包含块在外层 __image）→ wrap 必须 relative 才能裁到它
    expect(wrap).toContain('position: relative;');
    expect(wrap).toContain('border-radius: var(--pluma-home-cover-radius);');
    expect(wrap).toContain('overflow: hidden;');

    // B站 给 __image 与 __cover 写死 border-radius:6px（__cover 还带 overflow:hidden）→ 必须直接覆盖成封面圆角
    const coverLayer = blockOf(
      rules,
      `${base} .bili-video-card__image,\n${base} .bili-video-card__cover,\n${base} .bili-video-card__cover img`,
    );
    expect(coverLayer).toContain('border-radius: var(--pluma-home-cover-radius);');
    const cover = blockOf(rules, `${base} .bili-video-card__cover`);
    expect(cover).toContain('overflow: hidden;');
    const mask = blockOf(rules, `${base} .bili-video-card__mask`);
    expect(mask).toContain('border-radius: var(--pluma-home-cover-radius);');
    expect(mask).toContain('overflow: hidden;');
  });

  it('__stats 底角同步；时长角标用 badge 令牌 + tabular-nums；标题两行截断；元数据 muted 12px', () => {
    const rules = buildRules();
    const stats = blockOf(rules, `${SCOPE} ${VIDEO_CARD_SELECTOR} .bili-video-card__stats`);
    expect(stats).toContain(
      'border-radius: 0 0 var(--pluma-home-cover-radius) var(--pluma-home-cover-radius);',
    );
    expect(stats).toContain('font-variant-numeric: tabular-nums;');

    const duration = blockOf(
      rules,
      `${SCOPE} ${VIDEO_CARD_SELECTOR} .bili-video-card__stats__duration`,
    );
    expect(duration).toContain('background: var(--pluma-home-badge-bg);');
    expect(duration).toContain('color: var(--pluma-home-badge-text);');
    expect(duration).toContain('font-variant-numeric: tabular-nums;');

    const title = blockOf(rules, `${SCOPE} ${VIDEO_CARD_SELECTOR} .bili-video-card__info--tit`);
    expect(title).toContain('-webkit-line-clamp: 2;');
    expect(title).toContain('overflow: hidden;');
    expect(title).toContain('font-size: var(--pluma-font-title);');
    expect(title).toContain('line-height: 1.35;');
    expect(title).toContain('color: var(--pluma-home-card-title);');
    // v3.1 修 2：固定两行整高（2 × 1.35em = 2.7em）—— 既挡住 B站 44px 多出来的第三行露边，
    // 又让**单行标题也占满两行** → UP 主 / 日期永远落在第二行标题下方（不再随标题行数上移）
    expect(title).toContain('height: 2.7em;');
    expect(title).not.toContain('height: auto;');
    expect(title).not.toContain('max-height');

    const ownerBlock = [
      `${SCOPE} ${VIDEO_CARD_SELECTOR} .bili-video-card__info--owner,`,
      `${SCOPE} ${VIDEO_CARD_SELECTOR} .bili-video-card__info--bottom {`,
      `  color: var(--pluma-home-card-meta);`,
      `  font-size: 12px;`,
      `  line-height: 1.45;`,
      `}`,
    ].join('\n');
    expect(rules).toContain(ownerBlock);
  });

  it('floor 卡 v3：与普通卡统一（padding 4 / inner 透明无内缩 / cover 16:9 / info 2 6 6 / 标题 15·1.35 / 副文 muted），不铺 blur', () => {
    const rules = buildRules();
    const floor = `${SCOPE} ${FLOOR_CARD_SELECTOR}`;
    // 旧低特异性选择器不许再出现（被 B站 规则压回 r6 / 白底 / 灰 layer）
    expect(rules).not.toContain(`${floor} .floor-card-inner {`);
    expect(rules).not.toContain(`${floor} .layer {`);

    const floorRoot = blockOf(rules, floor);
    expect(floorRoot).toContain(
      'transition: transform var(--pluma-home-motion-duration) var(--pluma-ease),',
    );

    const surface = blockOf(rules, `${floor} .floor-card.single-card`);
    expect(surface).toContain('padding: 4px;');
    expect(surface).toContain('border: 0;');
    expect(surface).toContain('background: var(--pluma-home-card-bg);');
    expect(surface).toContain('border-radius: var(--pluma-home-card-radius);');
    expect(surface).toContain(
      'box-shadow: var(--pluma-home-card-edge), var(--pluma-elevation-glow);',
    );
    expect(surface).toContain(
      'transition: transform var(--pluma-home-motion-duration) var(--pluma-ease),',
    );

    const inner = blockOf(rules, `${floor} .floor-card.single-card .floor-card-inner`);
    expect(inner).toContain('background: transparent;');
    expect(inner).toContain('border: 0;');
    expect(inner).toContain('border-radius: 0;');
    expect(inner).toContain('box-shadow: none;');
    expect(inner).toContain('padding: 0;');
    expect(inner).toContain('height: auto;');

    const cover = blockOf(rules, `${floor} .floor-card .cover-container`);
    expect(cover).toContain('position: relative;');
    expect(cover).toContain('width: 100%;');
    expect(cover).toContain('height: auto;');
    expect(cover).toContain('aspect-ratio: 16 / 9;');
    expect(cover).toContain('border-radius: var(--pluma-home-cover-radius);');
    expect(cover).toContain('overflow: hidden;');

    const info = blockOf(rules, `${floor} .floor-card .info-container`);
    expect(info).toContain('padding: 2px 6px 6px;');
    expect(info).toContain('background: transparent;');
    expect(info).toContain('border-radius: 0;');
    expect(info).toContain('height: auto;');
    // 旧 floor info padding（0 12 16）不得再出现
    expect(rules).not.toContain('padding: 0 12px 16px');
    expect(rules).not.toContain('padding: 0 12 16');

    const title = blockOf(rules, `${floor} .floor-card .info-container .title`);
    expect(title).toContain('display: -webkit-box;');
    expect(title).toContain('-webkit-line-clamp: 2;');
    expect(title).toContain('-webkit-box-orient: vertical;');
    expect(title).toContain('overflow: hidden;');
    // v3.1 修 2：与视频卡同款「固定两行整高」→ 单行标题的番剧 / 国创 / 直播卡不再矮一截
    expect(title).toContain('height: 2.7em;');
    expect(title).not.toContain('height: auto;');
    expect(title).not.toContain('max-height');
    expect(title).toContain('margin: 0;');
    expect(title).toContain('color: var(--pluma-home-card-title);');
    expect(title).toContain('font-size: var(--pluma-font-title);');
    expect(title).toContain('font-weight: 500;');
    expect(title).toContain('line-height: 1.35;');

    // P5：副文提到 surface + inner 层级（压过 B站 13px/18.85 的高优先级规则）
    // 修复轮 2：补 margin-top 4px（对齐视频卡 __info--bottom 的 4px，高差 ≤1）
    const sub = blockOf(rules, `${floor} .floor-card.single-card .floor-card-inner .sub-title`);
    expect(sub).toContain('color: var(--pluma-home-card-meta);');
    expect(sub).toContain('font-size: 12px;');
    expect(sub).toContain('line-height: 1.45;');
    expect(sub).toContain('margin-top: 4px;');

    const layer = blockOf(rules, `${floor} .floor-card.single-card .layer`);
    expect(layer).toContain('background: transparent;');
    expect(rules).not.toMatch(/floor-single-card[^}]*backdrop-filter/s);
  });

  it('floor 卡 badge 叠加：绝对定位小 pill（top/left 8、height 20、白底 + 深色字、图标保留原色）', () => {
    const rules = buildRules();
    const floor = `${SCOPE} ${FLOOR_CARD_SELECTOR}`;
    const badge = blockOf(rules, `${floor} .floor-card .badge`);
    expect(badge).toContain('position: absolute;');
    expect(badge).toContain('top: 8px;');
    expect(badge).toContain('left: 8px;');
    // 实测封面 `<picture class="v-img cover">` 是 position:absolute + z-index:3 → badge 必须 z-index 4 才不被盖住
    expect(badge).toContain('z-index: 4;');
    expect(badge).not.toContain('z-index: 2;');
    expect(badge).toContain('display: inline-flex;');
    expect(badge).toContain('align-items: center;');
    expect(badge).toContain('height: 20px;');
    expect(badge).toContain('padding: 0 6px;');
    expect(badge).toContain('border-radius: var(--pluma-radius-pill);');
    // 用户反馈：直播卡片左上角「直播」标识底色改为白色（不是改图标颜色）→ 白底令牌 + 深色字；
    // 徽标内 SVG 图标的 fill 由 B站 自带（#23ADE5 等），这里不覆盖任何 svg fill/color
    expect(badge).toContain('background: var(--pluma-home-badge-surface);');
    expect(badge).toContain('color: var(--pluma-home-badge-surface-fg);');
    expect(badge).not.toContain('background: var(--pluma-home-accent-fill-text);');
    expect(badge).toContain('font-size: 11px;');
    expect(badge).toContain('font-weight: 600;');
    expect(badge).toContain('line-height: 1;');
    // 不是静态流（反向：改回 static / relative 必红）
    expect(badge).not.toContain('position: static;');
    expect(badge).not.toContain('position: relative;');
    // 不覆盖图标 fill
    expect(rules).not.toMatch(/\.floor-card \.badge\s+(?:svg|path|\.icon-title)/);
  });

  it('floor 卡「直播中」pill（.living）：绝对定位叠在封面右上（不再挤占标题首行），badge 令牌 + pill 圆角', () => {
    const rules = buildRules();
    const floor = `${SCOPE} ${FLOOR_CARD_SELECTOR}`;
    const living = blockOf(rules, `${floor} .floor-card .info-container .title .living`);
    expect(living).toContain('position: absolute;');
    expect(living).toContain('top: 12px;'); // 卡面 padding 4 + 封面内缩 8
    expect(living).toContain('right: 12px;');
    expect(living).toContain('z-index: 4;'); // 压过封面 picture 的 z-index:3
    expect(living).toContain('display: inline-flex;');
    expect(living).toContain('align-items: center;');
    expect(living).toContain('height: 20px;');
    expect(living).toContain('margin: 0;');
    expect(living).toContain('padding: 0 6px;');
    expect(living).toContain('border: 0;');
    expect(living).toContain('border-radius: var(--pluma-radius-pill);');
    expect(living).toContain('background: var(--pluma-home-badge-bg);');
    expect(living).toContain('color: var(--pluma-home-badge-text);');
    expect(living).toContain('font-size: var(--pluma-font-caption);');
    expect(living).toContain('font-weight: 600;');
    expect(living).toContain('line-height: 1;');
    expect(living).toContain('transform: none;');
    // 反向：B站 的 inline-flex 流内形态（挤标题）不许留下
    expect(living).not.toContain('position: static;');
    expect(living).not.toContain('position: relative;');

    const gif = blockOf(rules, `${floor} .floor-card .info-container .title .living .gif`);
    expect(gif).toContain('margin-left: 0;');
    expect(gif).toContain('margin-right: 3px;');
  });

  it('直播卡 .bili-live-card：与视频卡同一套卡面 / 封面 16:9 / info 2 6 6 / 标题固定两行 / UP 名 muted 12px', () => {
    const rules = buildRules();
    const live = `${SCOPE} .bili-live-card`;

    const root = blockOf(rules, live);
    expect(root).toContain('background: var(--pluma-home-card-bg);');
    expect(root).toContain('border-radius: var(--pluma-home-card-radius);');
    expect(root).toContain('padding: 4px;');
    expect(root).toContain('box-shadow: var(--pluma-home-card-edge), var(--pluma-elevation-glow);');
    expect(root).toContain('backdrop-filter: none;');
    // cqw 容器：直播中 pill 用 100cqw 反推封面高度（= 0.5625 × 卡内容宽）锚到封面右上
    expect(root).toContain('container-type: inline-size;');
    expect(root).toContain(
      'transition: transform var(--pluma-home-motion-duration) var(--pluma-ease),',
    );

    // B站 用常驻骨架（visibility:hidden）撑卡片高度 → 对齐视频卡（封面 16:9 + info 69.5）
    const skCover = blockOf(rules, `${live} .bili-live-card__skeleton--cover`);
    expect(skCover).toContain('border-radius: var(--pluma-home-cover-radius);');
    const skInfo = blockOf(rules, `${live} .bili-live-card__skeleton--info`);
    expect(skInfo).toContain('height: 69.5px;');
    // B站 wrap 绝对定位贴卡片边框 → 卡面加 4px padding 后改贴内容盒
    const wrap = blockOf(rules, `${live} .bili-live-card__wrap`);
    expect(wrap).toContain('top: 4px;');
    expect(wrap).toContain('left: 4px;');
    expect(wrap).toContain('width: calc(100% - 8px);');

    const cover = blockOf(rules, `${live} .bili-live-card__image`);
    expect(cover).toContain('border-radius: var(--pluma-home-cover-radius);');
    expect(cover).toContain('overflow: hidden;');
    const stats = blockOf(rules, `${live} .bili-live-card__stats`);
    expect(stats).toContain(
      'border-radius: 0 0 var(--pluma-home-cover-radius) var(--pluma-home-cover-radius);',
    );
    expect(stats).toContain('font-variant-numeric: tabular-nums;');

    const info = blockOf(rules, `${live} .bili-live-card__info`);
    expect(info).toContain('padding: 2px 6px 6px;');
    expect(info).toContain('height: auto;');
    expect(info).toContain('min-width: 0;');

    const title = blockOf(rules, `${live} .bili-live-card__info--tit`);
    expect(title).toContain('display: -webkit-box;');
    expect(title).toContain('-webkit-line-clamp: 2;');
    expect(title).toContain('-webkit-box-orient: vertical;');
    expect(title).toContain('overflow: hidden;');
    expect(title).toContain('height: 2.7em;');
    expect(title).toContain('color: var(--pluma-home-card-title);');
    expect(title).toContain('font-size: var(--pluma-font-title);');
    expect(title).toContain('font-weight: 500;');
    expect(title).toContain('line-height: 1.35;');

    const uname = blockOf(rules, `${live} .bili-live-card__info--uname`);
    expect(uname).toContain('display: flex;');
    expect(uname).toContain('color: var(--pluma-home-card-meta);');
    expect(uname).toContain('font-size: 12px;');
    expect(uname).toContain('line-height: 1.45;');
    const author = blockOf(
      rules,
      `${live} .bili-live-card__info--uname .bili-live-card__info--author`,
    );
    expect(author).toContain('line-height: 1.45;');

    // 「直播中」pill：B站 是标题里的 inline-flex → 绝对定位到封面右上（top 用 100cqw 反推封面高）
    const living = blockOf(rules, `${live} .bili-live-card__info--living`);
    expect(living).toContain('position: absolute;');
    // 用 B站 --info-margin-top（基础 8 / 1367–1700 → 10 / ≥2200 → 12）动态抵消，避免宽视口 pill 漂移
    expect(living).toContain('top: calc(-0.5625 * 100cqw - var(--info-margin-top, 8px) + 6px);');
    expect(living).toContain('right: 2px;');
    expect(living).toContain('z-index: 2;');
    expect(living).toContain('height: 20px;');
    expect(living).toContain('margin: 0;');
    expect(living).toContain('padding: 0 6px;');
    expect(living).toContain('border: 0;');
    expect(living).toContain('border-radius: var(--pluma-radius-pill);');
    expect(living).toContain('background: var(--pluma-home-badge-bg);');
    expect(living).toContain('color: var(--pluma-home-badge-text);');
    expect(living).toContain('font-size: var(--pluma-font-caption);');
    expect(living).toContain('transform: none;');
    expect(living).not.toContain('position: static;');
    const livingImg = blockOf(rules, `${live} .bili-live-card__info--living img`);
    expect(livingImg).toContain('margin: 0 3px 0 0;');
    expect(livingImg).toContain('width: 12px;');
    expect(livingImg).toContain('height: 12px;');

    // 不铺 blur（glass-only）
    expect(rules).not.toMatch(/bili-live-card[^}]*backdrop-filter\s*:\s*var\(/s);
  });

  it('骨架：圆角 / 底色对齐卡片；封面圆角', () => {
    const rules = buildRules();
    const skeleton = blockOf(rules, `${SCOPE} .bili-video-card__skeleton`);
    expect(skeleton).toContain('background: var(--pluma-home-card-bg);');
    expect(skeleton).toContain('border-radius: var(--pluma-home-card-radius);');
    const skeletonCover = blockOf(rules, `${SCOPE} .bili-video-card__skeleton--cover`);
    expect(skeletonCover).toContain('border-radius: var(--pluma-home-cover-radius);');
  });

  it('右侧悬浮栏：只留三个按钮（圆角 16 / 柔光玻璃 / 细边 + 阴影），隐藏广告卡与反馈客服块，图标 18 对齐', () => {
    const rules = buildRules();
    const wrap = blockOf(rules, `${SCOPE} .palette-button-wrap`);
    expect(wrap).toContain('display: flex;');
    expect(wrap).toContain('flex-direction: column;');
    expect(wrap).toContain('gap: 8px;');
    expect(wrap).toContain('left: auto !important;');
    expect(wrap).toContain('right: 16px;');
    expect(wrap).toContain('transform: none;');
    const hide = blockOf(
      rules,
      `${SCOPE} .palette-button-wrap .fixed-card,\n${SCOPE} .palette-button-wrap .storage-box`,
    );
    expect(hide).toContain('display: none !important;');
    const keep = [
      `${SCOPE} .palette-button-wrap .watchlater-pip-button`,
      `${SCOPE} .palette-button-wrap .flexible-roll-btn`,
      `${SCOPE} .palette-button-wrap .to-top-btn`,
    ].join(',\n');
    const palette = blockOf(rules, keep);
    expect(palette).toContain('width: 40px;');
    expect(palette).toContain('height: 40px;');
    expect(palette).toContain('border-radius: var(--pluma-radius-float);');
    expect(palette).toContain('background: var(--pluma-home-card-bg);');
    expect(palette).toContain('-webkit-backdrop-filter: var(--pluma-home-glass-filter);');
    expect(palette).toContain('backdrop-filter: var(--pluma-home-glass-filter);');
    expect(palette).toContain('color: var(--pluma-home-card-title);');
    expect(palette).toContain(
      'box-shadow: var(--pluma-home-card-edge), var(--pluma-elevation-glow);',
    );
    // 内部容器用强特异性选择器清掉 B站 的实色底 / 圆角 / 内边距（否则被 B站 [data-v] 规则压回白底）
    const strong = `${SCOPE} :is(.palette-button-outer .palette-button-inner, body) .palette-button-wrap`;
    const inner = blockOf(
      rules,
      [
        `${strong} .watchlater-pip-button-inner-wrap`,
        `${strong} .watchlater-pip-button-inner`,
        `${strong} .flexible-roll-btn-inner`,
        `${strong} .to-top-btn .float-button`,
      ].join(',\n'),
    );
    expect(inner).toContain('background: transparent;');
    expect(inner).toContain('border-radius: inherit;');
    expect(inner).toContain('width: 100%;');
    expect(inner).toContain('height: 100%;');
    expect(inner).toContain('flex-direction: column;');
    // 图标统一 18×18 居中（顶部箭头原 12px / 稍后再看 24px → 对齐）
    const icons = blockOf(
      rules,
      [
        `${strong} .watchlater-pip-button .btn-icon,`,
        `${strong} .flexible-roll-btn .btn-icon,`,
        `${strong} .to-top-btn .float-button__icon`,
      ].join('\n'),
    );
    expect(icons).toContain('width: 18px;');
    expect(icons).toContain('height: 18px;');
    // 稍后再看 / 刷新内容：不要文字提示（图标居中）；回到顶部保留 9px「顶部」小字
    const hideText = blockOf(
      rules,
      [
        `${strong} .flexible-roll-btn .btn-text,`,
        `${strong} .watchlater-pip-button-inner::after`,
      ].join('\n'),
    );
    expect(hideText).toContain('display: none;');
    expect(hideText).toContain('content: none;');
    expect(rules).not.toContain("content: '稍后再看'");
    expect(blockOf(rules, `${strong} .float-button__text`)).toContain('font-size: 9px;');
    // 显隐过渡：.hidden 用 opacity / transform / visibility 延迟平滑淡出
    const hidden = blockOf(
      rules,
      [
        `${SCOPE} .palette-button-wrap .flexible-roll-btn.hidden,`,
        `${SCOPE} .palette-button-wrap .to-top-btn.hidden`,
      ].join('\n'),
    );
    expect(hidden).toContain('opacity: 0;');
    expect(hidden).toContain('visibility: hidden;');
    expect(hidden).toContain('transform: translateY(6px) scale(0.96);');
    expect(hidden).toContain('visibility 0s linear var(--pluma-home-motion-duration);');
    // 旧 .float-button 通用玻璃规则不再生成
    expect(rules).not.toContain(`${SCOPE} .palette-button-outer .float-button {`);
  });

  it('.feed-roll-btn 隐藏（P3 横向溢出）；.roll-btn 仍只 opacity / pointer-events，不 display:none', () => {
    const rules = buildRules();
    const feedRoll = blockOf(rules, `${SCOPE} .feed-roll-btn`);
    expect(feedRoll).toContain('display: none !important;');
    const roll = blockOf(rules, `${SCOPE} .roll-btn`);
    expect(roll).toContain('opacity: 0 !important;');
    expect(roll).toContain('pointer-events: none !important;');
    expect(roll).not.toContain('display: none');
  });

  it('resultbar：计数 + 右端「换一换」按钮（文档流内、非悬浮；ADR 0061）', () => {
    const rules = buildRules();
    const bar = blockOf(rules, `${SCOPE} .pluma-home-resultbar`);
    expect(bar).toContain('display: flex;');
    expect(bar).toContain('align-items: center;');
    expect(bar).toContain('justify-content: space-between;');
    expect(bar).toContain('gap: 12px;');
    expect(bar).toContain('min-height: 32px;');
    expect(bar).toContain('width: 100%;');
    expect(bar).toContain('margin: 0 auto 12px;');

    const count = blockOf(rules, `${SCOPE} .pluma-home-resultbar__count`);
    expect(count).toContain('font-size: 13px;');
    expect(count).toContain('color: var(--pluma-home-card-meta);');
    expect(count).toContain('font-variant-numeric: tabular-nums;');

    const roll = blockOf(rules, `${SCOPE} .pluma-home-resultbar__roll`);
    expect(roll).toContain('display: inline-flex;');
    expect(roll).toContain('height: 32px;');
    expect(roll).toContain('padding: 0 12px;');
    expect(roll).toContain('margin-left: auto;');
    expect(roll).toContain('border-radius: var(--pluma-radius-pill);');
    expect(roll).toContain('background: var(--pluma-home-card-bg);');
    expect(roll).toContain('box-shadow: var(--pluma-home-card-edge);');
    // 不是悬浮控件：没有 position: fixed / absolute
    expect(roll).not.toContain('position:');
    expect(blockOf(rules, `${SCOPE} .pluma-home-resultbar__roll:hover`)).toContain(
      'background: var(--pluma-home-accent-soft);',
    );
    expect(rules).not.toContain('pluma-home-resultbar__shuffle');
  });
});

describe('hoverFx：开则生成 hover / focus-within，关则整段不生成', () => {
  it('开：卡片 / floor 卡 hover 抬升 + 阴影；右侧按钮 hover 底色', () => {
    const rules = buildRules({ hoverFx: true });
    expect(rules).toContain(`${SCOPE} ${VIDEO_CARD_SELECTOR}:hover,`);
    expect(rules).toContain(`${SCOPE} ${VIDEO_CARD_SELECTOR}:focus-within,`);
    expect(rules).toContain(`${SCOPE} .bili-live-card:hover,`);
    expect(rules).toContain(`${SCOPE} .bili-live-card:focus-within,`);
    expect(rules).toContain(`${SCOPE} ${FLOOR_CARD_SELECTOR}:hover,`);
    expect(rules).toContain(`${SCOPE} ${FLOOR_CARD_SELECTOR}:focus-within {`);
    expect(rules).toContain('transform: translateY(var(--pluma-home-hover-lift));');
    expect(rules).toContain(
      'box-shadow: var(--pluma-home-card-edge), var(--pluma-home-hover-shadow);',
    );
    const paletteHoverAt = rules.indexOf(
      `${SCOPE} .palette-button-wrap .watchlater-pip-button:hover,`,
    );
    expect(paletteHoverAt).toBeGreaterThan(-1);
    expect(rules.slice(paletteHoverAt, paletteHoverAt + 600)).toContain(
      'background: var(--pluma-home-accent-soft);',
    );
  });

  it('关：不生成任何 hover / focus-within / 抬升 / hover 阴影', () => {
    const rules = buildRules({ hoverFx: false });
    expect(rules).not.toContain(':hover');
    expect(rules).not.toContain(':focus-within');
    expect(rules).not.toContain('translateY(var(--pluma-home-hover-lift))');
    expect(rules).not.toContain(
      'box-shadow: var(--pluma-home-card-edge), var(--pluma-home-hover-shadow)',
    );
  });
});

describe('motion：关 → transition-duration: 0s !important；另有 prefers-reduced-motion 强制块', () => {
  it('开：根变量 150ms；0s 只出现在 reduced-motion 块（1 处）', () => {
    const rules = buildRules({ motion: true });
    expect(rules).toContain('--pluma-home-motion-duration: 150ms;');
    expect((rules.match(/transition-duration: 0s(?: !important)?;/g) ?? []).length).toBe(1);
    expect(rules).toContain('transition-duration: 0s !important;');
    expect(rules).toContain('@media (prefers-reduced-motion: reduce)');
  });

  it('关：根变量 0s + 受影响选择器显式 0s !important（共 2 处，另加 reduced-motion）', () => {
    const rules = buildRules({ motion: false });
    expect(rules).toContain('--pluma-home-motion-duration: 0s;');
    expect((rules.match(/transition-duration: 0s !important;/g) ?? []).length).toBe(2);
    expect(rules).toContain('@media (prefers-reduced-motion: reduce)');
  });

  it('受影响选择器覆盖视频卡 / 直播卡 / floor 卡 / swipe / 封面 / palette 按钮', () => {
    const rules = buildRules({ motion: false });
    const motionBlockStart = rules.indexOf(`${SCOPE} ${VIDEO_CARD_SELECTOR},\n`);
    expect(motionBlockStart).toBeGreaterThan(-1);
    const motionBlock = rules.slice(
      motionBlockStart,
      rules.indexOf('transition-duration: 0s !important;', motionBlockStart),
    );
    for (const selector of [
      `${SCOPE} ${VIDEO_CARD_SELECTOR}`,
      `${SCOPE} .bili-live-card`,
      `${SCOPE} ${FLOOR_CARD_SELECTOR}`,
      `${SCOPE} ${FLOOR_CARD_SELECTOR} .floor-card.single-card`,
      `${SCOPE} ${FLOOR_CARD_SELECTOR} .floor-card.single-card .floor-card-inner`,
      `${SCOPE} ${SWIPE_SELECTOR}`,
      `${SCOPE} .bili-video-card__image--wrap`,
      `${SCOPE} .palette-button-wrap .watchlater-pip-button`,
      `${SCOPE} .palette-button-wrap .flexible-roll-btn`,
      `${SCOPE} .palette-button-wrap .to-top-btn`,
    ]) {
      expect(motionBlock, `motion 受影响选择器缺 ${selector}`).toContain(selector);
    }
  });

  it('reduced-motion 块内也带 !important', () => {
    const rules = buildRules({ motion: true });
    const idx = rules.indexOf('@media (prefers-reduced-motion: reduce) {');
    expect(idx).toBeGreaterThan(-1);
    expect(rules.slice(idx)).toContain('transition-duration: 0s !important;');
  });
});

describe('!important 白名单与计数', () => {
  function importantLines(overrides: Partial<HomeBeautifySettings> = {}): string[] {
    return buildRules(overrides)
      .split('\n')
      .filter((line) => line.includes('!important'))
      .map((line) => line.trim())
      .sort();
  }

  it('motion 开：7 处（隐藏 3 + 右侧栏 left 重置 1 + roll-btn 2 + reduced-motion 1）', () => {
    const lines = importantLines({ motion: true });
    expect(lines).toEqual([
      'display: none !important;',
      'display: none !important;',
      'display: none !important;',
      'left: auto !important;',
      'opacity: 0 !important;',
      'pointer-events: none !important;',
      'transition-duration: 0s !important;',
    ]);
  });

  it('motion 关：8 处（多出 motion 关的 transition-duration）', () => {
    const lines = importantLines({ motion: false });
    expect(lines.length).toBe(8);
    expect(lines.filter((line) => line === 'transition-duration: 0s !important;').length).toBe(2);
  });

  it('所有 !important 行都落在白名单四类里', () => {
    const allowed = new Set([
      'display: none !important;',
      'left: auto !important;',
      'opacity: 0 !important;',
      'pointer-events: none !important;',
      'transition-duration: 0s !important;',
    ]);
    for (const line of importantLines({ motion: false })) {
      expect(allowed.has(line), `白名单外的 !important：${line}`).toBe(true);
    }
  });
});

describe('回退块：prefers-reduced-transparency / 不支持 backdrop-filter', () => {
  it('两块都存在，且都覆盖 card-bg 实色 / swipe 实色 / 右侧三个按钮实色 + 关闭 blur', () => {
    const rules = buildRules();
    for (const header of [
      '@media (prefers-reduced-transparency: reduce) {',
      '@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {',
    ]) {
      const idx = rules.indexOf(header);
      expect(idx, `缺回退块：${header}`).toBeGreaterThan(-1);
      const block = rules.slice(idx, idx + 1100);
      expect(block).toContain('--pluma-home-card-bg: var(--pluma-home-page-surface);');
      expect(block).toContain(`${SCOPE} .recommended-swipe {`);
      expect(block).toContain('background: var(--pluma-home-page-surface);');
      expect(block).toContain(`${SCOPE} .palette-button-wrap .watchlater-pip-button,`);
      expect(block).toContain('-webkit-backdrop-filter: none;');
      expect(block).toContain('backdrop-filter: none;');
    }
  });

  it('回退块写在主规则之后（后写顺序压过 .recommended-swipe 主规则）', () => {
    const rules = buildRules();
    const mainSwipe = rules.indexOf(`${SCOPE} .recommended-swipe {`);
    const reduced = rules.indexOf('@media (prefers-reduced-transparency: reduce) {');
    const supports = rules.indexOf('@supports not ((backdrop-filter: blur(1px))');
    expect(mainSwipe).toBeGreaterThan(-1);
    expect(reduced).toBeGreaterThan(mainSwipe);
    expect(supports).toBeGreaterThan(reduced);
  });

  it('无论设置如何都生成（motion 关 + hoverFx 关也在）', () => {
    const rules = buildRules({ motion: false, hoverFx: false });
    expect(rules).toContain('@media (prefers-reduced-transparency: reduce) {');
    expect(rules).toContain(
      '@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {',
    );
  });
});

describe('组合与再归一化', () => {
  it('{ r:0, alpha:0, hoverFx:false, motion:false } 同时生效', () => {
    const rules = buildRules({
      cardRadius: 0,
      bgAlpha: 0,
      hoverFx: false,
      motion: false,
    });
    expect(rules).toContain('--pluma-home-card-radius: 0px;');
    expect(rules).toContain('--pluma-home-bg-alpha: 0;');
    expect(rules).not.toContain(':hover');
    expect(rules).toContain('--pluma-home-motion-duration: 0s;');
    expect((rules.match(/transition-duration: 0s !important;/g) ?? []).length).toBe(2);
  });

  it('入参再归一化：越界 / NaN / 旧 cardMaterial 不会注入 CSS', () => {
    const rules = rulesOf(
      buildHomeBeautifyCss(
        {
          ...HOME_BEAUTIFY_DEFAULTS,
          cardRadius: 999,
          bgAlpha: Number.NaN,
          cardMaterial: 'glass',
        } as unknown as HomeBeautifySettings,
        { tokensCss: TOKENS_CSS },
      ),
    );
    expect(rules).toContain('--pluma-home-card-radius: 24px;');
    expect(rules).toContain('--pluma-home-bg-alpha: 100;');
    expect(rules).not.toContain('cardMaterial');
  });

  it('tokensCss 为空串也能生成（不抛）', () => {
    const css = buildHomeBeautifyCss(settings(), { tokensCss: '' });
    expect(css).toContain(`${SCOPE} {`);
    expect(css).toContain('--pluma-home-card-radius: 16px;');
  });
});

/** 从 tokens.css 取某个自定义属性第 n 次出现的值（0 = 浅色块，1 = 深色块） */
function tokenValue(css: string, name: string, occurrence = 0): string {
  const matches = Array.from(css.matchAll(new RegExp(`${name}\\s*:\\s*([^;]+);`, 'g')), (m) =>
    (m[1] ?? '').trim(),
  );
  return matches[occurrence] ?? '';
}

/** WCAG 相对亮度对比度（两个 hex 颜色） */
function contrast(a: string, b: string): number {
  const lum = (hex: string): number => {
    const n = Number.parseInt(hex.slice(1), 16);
    const channels = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    const [r = 0, g = 0, bl = 0] = channels;
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = lum(a) > lum(b) ? [lum(a), lum(b)] : [lum(b), lum(a)];
  return (hi + 0.05) / (lo + 0.05);
}

describe('令牌桥对账（B-lite T02：--pluma-home-* ↔ --mui-*，ADR 0056 §3.3）', () => {
  const PLUMA_TOKENS = readFileSync(join(process.cwd(), 'src/design/tokens.css'), 'utf8');
  const KIT_TOKENS = readFileSync(join(process.cwd(), 'src/ui-kit/tokens.css'), 'utf8');

  it('浅色：6 个新令牌 + 3 个既有令牌的字符串值 === 对应 --mui-*（防漂移）', () => {
    const pairs: [string, string][] = [
      ['--pluma-home-card-title', '--mui-color-on-surface'],
      ['--pluma-home-card-meta', '--mui-mat-tint-fg-muted'],
      ['--pluma-home-accent-fill', '--mui-color-primary'],
      ['--pluma-home-accent-fill-text', '--mui-color-primary-text'],
      ['--pluma-home-accent-soft', '--mui-color-primary-soft'],
      ['--pluma-home-accent-soft-text', '--mui-color-primary-soft-text'],
      ['--pluma-home-glass-card-bg', '--mui-mat-tint-bg'],
      ['--pluma-home-card-border', '--mui-mat-tint-border'],
      ['--pluma-home-glass-topbar-bg', '--mui-mat-glass-bg'],
    ];
    for (const [pluma, mui] of pairs) {
      expect(tokenValue(PLUMA_TOKENS, pluma, 0), pluma).toBe(tokenValue(KIT_TOKENS, mui, 0));
    }
  });

  it('深色：6 个新令牌 === 深色 --mui-*', () => {
    const pairs: [string, string][] = [
      ['--pluma-home-card-title', '--mui-color-on-surface'],
      ['--pluma-home-card-meta', '--mui-mat-tint-fg-muted'],
      ['--pluma-home-accent-fill', '--mui-color-primary'],
      ['--pluma-home-accent-fill-text', '--mui-color-primary-text'],
      ['--pluma-home-accent-soft', '--mui-color-primary-soft'],
      ['--pluma-home-accent-soft-text', '--mui-color-primary-soft-text'],
    ];
    for (const [pluma, mui] of pairs) {
      expect(tokenValue(PLUMA_TOKENS, pluma, 1), pluma).toBe(tokenValue(KIT_TOKENS, mui, 1));
    }
  });

  it('有意偏离：glass-filter-surface 仍是 blur(20) saturate(160%)；badge-bg = rgba(0,0,0,0.62)', () => {
    expect(tokenValue(PLUMA_TOKENS, '--pluma-home-glass-filter-surface', 0)).toBe(
      'blur(20px) saturate(160%)',
    );
    expect(tokenValue(PLUMA_TOKENS, '--pluma-home-badge-bg', 0)).toBe('rgba(0, 0, 0, 0.62)');
    expect(PLUMA_TOKENS).not.toContain('--pluma-home-badge-bg: rgba(0, 0, 0, 0.55)');
  });

  it('分类徽标对比度（AA ≥ 4.5:1）：白底 #fff + 深字 #0b0d11（深浅主题同值）', () => {
    // 用户要求：直播卡片左上角「直播」标识底色改为白色（图标保留原色）→ 白底 + 深字 = 18:1
    const lightBg = tokenValue(PLUMA_TOKENS, '--pluma-home-badge-surface', 0);
    const lightFg = tokenValue(PLUMA_TOKENS, '--pluma-home-badge-surface-fg', 0);
    expect(lightBg).toBe('#ffffff');
    expect(lightFg).toBe('#0b0d11');
    expect(contrast(lightBg, lightFg)).toBeGreaterThanOrEqual(4.5);
    // 深色同值：只在 :root 定义一次（深色块不覆盖 → 继承白底），避免深色下白底白字
    expect(PLUMA_TOKENS.match(/--pluma-home-badge-surface:/g)?.length).toBe(1);
    expect(PLUMA_TOKENS.match(/--pluma-home-badge-surface-fg:/g)?.length).toBe(1);
    expect(PLUMA_TOKENS).not.toContain('--pluma-home-badge-fg');
  });

  it('页面规则引用新令牌：标题 / 元数据 / 徽标 / resultbar', () => {
    const rules = buildRules();
    expect(rules).toContain('color: var(--pluma-home-card-title);');
    expect(rules).toContain('color: var(--pluma-home-card-meta);');
    expect(rules).toContain('background: var(--pluma-home-badge-surface);');
    expect(rules).toContain('color: var(--pluma-home-badge-surface-fg);');
    expect(rules).toContain('color: var(--pluma-home-accent-fill-text);');
    expect(rules).toContain('outline: 2px solid var(--pluma-home-accent-fill);');
    expect(rules).toContain('background: var(--pluma-home-accent-soft);');
  });
});
