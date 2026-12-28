/**
 * 搜索结果页美化 CSS 生成单测（ADR 0058）。
 *
 * 覆盖：
 * - 复用首页规格：作用域 tokens / 根变量 / 网格断点 / 页面壁纸 + `#app` 表面 / 视频卡 / 骨架屏；
 * - 搜索页专属：隐藏原 mini header + 原搜索框行；玻璃胶囊 tabs；玻璃 chip 排序 / 筛选；
 *   `.video-list` 重排为全宽网格；分页玻璃按钮；`more-conditions` 收起态不残留；
 * - 用户反馈：UP 主卡（综合 `.b-user-video-card` + 用户 Tab `.b-user-info-card` + 直播主播卡）；
 *   番剧 / 影视 `.media-card`；专栏 `.b-article-card`；直播 `.bili-live-card`；
 * - 封面 wrap 收进 4px 内边距（width/height auto）；UP 主名字不被裁切；关键词高亮走强调色；
 * - 无 hex / rgb / hsl 字面量、无 `url(`、无 `:root` / `:host`、全部规则挂在 SCOPE 下；
 * - motion 关 / hoverFx 关 / reduced-transparency 回退。
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { scopeTokensCss } from '../../../../src/content/home-beautify/css';
import { buildSearchBeautifyCss } from '../../../../src/content/home-beautify/search-css';
import { ROOT_ATTR } from '../../../../src/content/home-beautify/selectors';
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
  return buildSearchBeautifyCss(settings(overrides), { tokensCss: TOKENS_CSS });
}

function rulesOf(css: string): string {
  return css.slice(SCOPED_TOKENS.length);
}

function buildRules(overrides: Partial<HomeBeautifySettings> = {}): string {
  return rulesOf(build(overrides));
}

function blockOf(rules: string, selector: string): string {
  const start = rules.indexOf(`${selector} {`);
  if (start === -1) return '';
  const end = rules.indexOf('}', start);
  return rules.slice(start, end === -1 ? undefined : end);
}

describe('搜索页美化：作用域 / 结构', () => {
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

  it('隐藏原 mini header / 原搜索框行 / 下划线滑块；#app 顶部 76 + 壁纸复用首页', () => {
    const rules = buildRules();
    const hide = blockOf(
      rules,
      `${SCOPE} #bili-header-container,\n${SCOPE} .bili-header,\n${SCOPE} .search-input,\n${SCOPE} .search-line`,
    );
    expect(hide).toContain('display: none !important;');
    expect(rules).toContain(`${SCOPE} .search-tabs .vui_tabs--nav-slider {\n  display: none;`);
    expect(rules).toContain(`${SCOPE} #app {\n  padding-top: 76px;`);
    expect(rules).toContain('background-image: var(--pluma-home-wallpaper-gradient);');
  });

  it('布局：search-layout 用 --pluma-home-gutter；tabs / 筛选 / 内容全宽去内边距', () => {
    const rules = buildRules();
    const layout = blockOf(rules, `${SCOPE} .search-layout`);
    expect(layout).toContain('padding: 12px var(--pluma-home-gutter) 0;');
    expect(blockOf(rules, `${SCOPE} .i_wrapper`)).toContain('max-width: none;');
    expect(blockOf(rules, `${SCOPE} .search-header`)).toContain('padding: 0;');
    expect(blockOf(rules, `${SCOPE} .search-conditions`)).toContain('padding-inline: 0;');
  });
});

describe('搜索页美化：组件（MIUIX OS4）', () => {
  it('tabs：玻璃分段胶囊 + 激活软强调色 + 计数 pill；B站 !important padding 被压过', () => {
    const rules = buildRules();
    const tabs = `${SCOPE} .search-layout .search-header .search-tabs`;
    const bar = blockOf(rules, `${tabs} .vui_tabs`);
    expect(bar).toContain('background: var(--pluma-home-card-bg);');
    expect(bar).toContain('border-radius: var(--pluma-radius-float);');
    expect(bar).toContain('box-shadow: var(--pluma-home-card-edge), var(--pluma-elevation-glow);');
    const nav = `${tabs} .vui_tabs--navbar .vui_tabs--nav.vui_tabs--nav-pl0`;
    const link = blockOf(rules, `${nav} .vui_tabs--nav-item .vui_tabs--nav-link`);
    expect(link).toContain('padding: 0 14px !important;');
    expect(link).toContain('border-radius: 12px;');
    expect(blockOf(rules, `${nav} .vui_tabs--nav-item-active .vui_tabs--nav-link`)).toContain(
      'background: var(--pluma-home-accent-soft);',
    );
    expect(blockOf(rules, `${nav} .vui_tabs--nav-item-active .vui_tabs--nav-text`)).toContain(
      'color: var(--pluma-home-accent-soft-text) !important;',
    );
    expect(blockOf(rules, `${nav} .vui_tabs--nav-item-active .vui_tabs--nav-num`)).toContain(
      'background: var(--pluma-home-accent-fill-text);',
    );
  });

  it('排序 / 筛选：玻璃 chip（兼容 .search-condition-row 与 .condition-row）+ active 填充强调色 + margin !important', () => {
    const rules = buildRules();
    const cond = `${SCOPE} .search-conditions`;
    const btn = blockOf(
      rules,
      `${cond} .conditions-order :is(.search-condition-row, .condition-row) .vui_button`,
    );
    expect(btn).toContain('margin: 0 !important;');
    expect(btn).toContain('border-radius: var(--pluma-radius-pill);');
    expect(btn).toContain('background: var(--pluma-home-card-bg);');
    const active = blockOf(
      rules,
      `${cond} .conditions-order :is(.search-condition-row, .condition-row) .vui_button.vui_button--active`,
    );
    expect(active).toContain('background: var(--pluma-home-accent-fill-text);');
    expect(active).toContain('color: var(--pluma-home-badge-surface);');
    const more = blockOf(rules, `${cond} .conditions-order .vui_button.i_button_more`);
    expect(more).toContain('padding: 0 12px !important;');
    expect(more).toContain('font-size: 13px !important;');
    // 收起态：B站 只加 .ov_hidden + 内联 height:0 → 必须排除，否则残留空白长条
    expect(rules).toContain(`${cond} .more-conditions:not(.hide):not(.ov_hidden) {`);
  });

  it('结果流：.video-list 重排为全宽自适应网格（--pluma-home-cols / gap 16）；子项去 col 宽度与内边距', () => {
    const rules = buildRules();
    const list = blockOf(rules, `${SCOPE} .video-list`);
    expect(list).toContain('display: grid;');
    expect(list).toContain(
      'grid-template-columns: repeat(var(--pluma-home-cols), minmax(0, 1fr));',
    );
    expect(list).toContain('gap: 16px;');
    expect(list).toContain('padding: 0;');
    const item = blockOf(rules, `${SCOPE} .video-list > div`);
    expect(item).toContain('max-width: none;');
    expect(item).toContain('padding: 0;');
    expect(item).toContain('margin: 0;');
  });

  it('视频卡复用首页规则：wrap 收进 4px + width/height auto；info block + margin-top 8；标题固定两行', () => {
    const rules = buildRules();
    const card = `${SCOPE} .bili-video-card:not([data-pluma-ad='1'])`;
    const wrap = blockOf(rules, `${card} .bili-video-card__wrap`);
    expect(wrap).toContain('top: 4px;');
    expect(wrap).toContain('width: auto;');
    expect(wrap).toContain('height: auto;');
    expect(wrap).toContain('background: transparent;');
    const info = blockOf(rules, `${card} .bili-video-card__info`);
    expect(info).toContain('display: block;');
    expect(info).toContain('margin-top: 8px;');
    expect(info).toContain('padding: 2px 6px 6px;');
    const title = blockOf(rules, `${card} .bili-video-card__info--tit`);
    expect(title).toContain('height: 2.7em;');
    expect(title).toContain('-webkit-line-clamp: 2;');
    // 封面圆角三层 + mask
    expect(blockOf(rules, `${card} .bili-video-card__cover`)).toContain('overflow: hidden;');
    expect(blockOf(rules, `${card} .bili-video-card__mask`)).toContain(
      'border-radius: var(--pluma-home-cover-radius);',
    );
    // 骨架 info 对齐真实内容高度（否则 wrap 底部被挤出卡片）
    expect(blockOf(rules, `${card} .bili-video-card__skeleton--info`)).toContain('height: 69.9px;');
  });

  it('UP 主卡（综合 / 用户 Tab / 直播主播卡）：玻璃卡 + 头像 !important 尺寸 + 名字不裁切 + 关注按钮 pill', () => {
    const rules = buildRules();
    const userList = `${SCOPE} .user-list`;
    expect(blockOf(rules, `${userList} .b-user-video-card`)).toContain('background: transparent;');
    const head = blockOf(rules, `${userList} .b-user-video-card .user-info`);
    expect(head).toContain('background: var(--pluma-home-card-bg);');
    expect(head).toContain('border-radius: var(--pluma-radius-float);');
    const name = blockOf(rules, `${userList} .b-user-video-card .user-name`);
    expect(name).toContain('display: inline-flex;');
    expect(name).toContain('height: auto;');
    expect(name).toContain('overflow: visible;');
    expect(name).toContain('line-height: 1.35;');
    expect(blockOf(rules, `${userList} .b-user-video-card .search-user-avatar`)).toContain(
      'width: 64px !important;',
    );
    // 查看全部稿件 pill
    expect(blockOf(rules, `${userList} .watch-more .vui_button`)).toContain(
      'border-radius: var(--pluma-radius-pill);',
    );
    // 用户 Tab
    const upPage = `${SCOPE} .search-page-upuser`;
    expect(blockOf(rules, `${upPage} .media-list`)).toContain(
      'grid-template-columns: repeat(2, minmax(0, 1fr));',
    );
    const upCard = blockOf(rules, `${upPage} .b-user-info-card`);
    expect(upCard).toContain('height: 100%;');
    expect(upCard).toContain('background: var(--pluma-home-card-bg);');
    // 关注按钮
    expect(blockOf(rules, `${upPage} .user-actions .vui_button`)).toContain(
      'background: var(--pluma-home-accent-fill-text);',
    );
    // 直播主播卡
    const live = `${SCOPE} .search-page-live`;
    expect(blockOf(rules, `${live} .b-user-live-card`)).toContain('margin: 0 !important;');
    expect(blockOf(rules, `${live} .b-user-live-card .search-user-avatar .live-tab`)).toContain(
      'background: var(--pluma-home-brand-pink) !important;',
    );
  });

  it('番剧 / 影视 media-card、专栏 article-card、直播 room 网格 + 复用 .bili-live-card 规则', () => {
    const rules = buildRules();
    const media = `${SCOPE} :is(.search-page-bangumi, .search-page-pgc)`;
    expect(blockOf(rules, `${media} .media-card`)).toContain('height: 100%;');
    expect(blockOf(rules, `${media} .media-card .media-card-image`)).toContain('overflow: hidden;');
    expect(blockOf(rules, `${media} .media-card .media-card-content-footer-btns`)).toContain(
      'height: auto;',
    );
    expect(blockOf(rules, `${media} .media-card .media-footer-badge`)).toContain(
      'background: var(--pluma-home-accent-fill-text) !important;',
    );
    const art = `${SCOPE} .search-page-article`;
    expect(blockOf(rules, `${art} .media-list`)).toContain(
      'grid-template-columns: repeat(2, minmax(0, 1fr));',
    );
    expect(blockOf(rules, `${art} .b-article-card`)).toContain('height: 100%;');
    expect(blockOf(rules, `${art} .b-article-card .article-banner`)).toContain('overflow: hidden;');
    const live = `${SCOPE} .search-page-live`;
    expect(blockOf(rules, `${live} .live-room-cards`)).toContain(
      'grid-template-columns: repeat(var(--pluma-home-cols), minmax(0, 1fr));',
    );
    expect(blockOf(rules, `${live} .live-room-cards > div`)).toContain('margin: 0 !important;');
    expect(rules).toContain(`${SCOPE} .bili-live-card {`);
    expect(rules).toContain(`${live} .bili-live-card__skeleton--info {\n  margin-top: 8px;`);
  });

  it('分页器：玻璃圆角按钮 + active 填充强调色 + disabled 降透明', () => {
    const rules = buildRules();
    const pg = `${SCOPE} .vui_pagenation`;
    expect(blockOf(rules, `${pg} .vui_pagenation--btns .vui_pagenation--btn`)).toContain(
      'border-radius: 12px;',
    );
    expect(
      blockOf(rules, `${pg} .vui_pagenation--btns .vui_pagenation--btn.vui_button--active-blue`),
    ).toContain('background: var(--pluma-home-accent-fill-text);');
    expect(
      blockOf(rules, `${pg} .vui_pagenation--btns .vui_pagenation--btn.vui_button--disabled`),
    ).toContain('opacity: 0.45;');
  });

  it('关键词高亮走强调色（不是 B站 粉色）', () => {
    const rules = buildRules();
    const kw = blockOf(rules, `${SCOPE} .search-content .keyword`);
    expect(kw).toContain('color: var(--pluma-home-accent-soft-text);');
    expect(kw).toContain('font-style: normal;');
  });
});

describe('搜索页美化：动效 / hover / 回退', () => {
  it('hoverFx 开：视频卡 / 直播卡 / 用户卡 / media / article / 直播主播卡 抬升 + hover 阴影', () => {
    const rules = buildRules();
    expect(rules).toContain(`${SCOPE} .bili-video-card:not([data-pluma-ad='1']):hover,`);
    expect(rules).toContain('transform: translateY(var(--pluma-home-hover-lift));');
    expect(rules).toContain(
      'box-shadow: var(--pluma-home-card-edge), var(--pluma-home-hover-shadow);',
    );
  });

  it('hoverFx 关：不生成 hover 抬升规则', () => {
    const rules = buildRules({ hoverFx: false });
    expect(rules).not.toContain('translateY(var(--pluma-home-hover-lift))');
  });

  it('motion 关：受影响选择器 transition-duration: 0s !important；仍有 reduced-motion 块', () => {
    const rules = buildRules({ motion: false });
    expect(rules).toContain('transition-duration: 0s !important;');
    expect(rules).toContain('@media (prefers-reduced-motion: reduce)');
    expect(rules).toContain('--pluma-home-motion-duration: 0s;');
  });

  it('reduced-transparency / 不支持 backdrop-filter 回退实色', () => {
    const rules = buildRules();
    expect(rules).toContain('@media (prefers-reduced-transparency: reduce)');
    expect(rules).toContain('--pluma-home-card-bg: var(--pluma-home-page-surface);');
  });
});

describe('搜索页视觉审查（ADR 0058 修订，2026-12-24）：柔光玻璃只给浮层 + 组件对齐 MIUIX', () => {
  it('柔光玻璃克制：页面级非 none 的 backdrop-filter 只有日期弹层（浮层，webkit + 标准两条）', () => {
    const rules = buildRules();
    const declarations = Array.from(
      rules.matchAll(/(?:-webkit-)?backdrop-filter\s*:\s*([^;{}]+);/g),
      (match) => (match[1] ?? '').trim(),
    );
    const nonNone = declarations.filter((value) => value !== 'none');
    // 只有两个浮层：日期选择弹层 + 页脚二维码 hover 弹层（各 webkit + 标准两条）
    expect(nonNone).toEqual([
      'var(--pluma-home-glass-filter)',
      'var(--pluma-home-glass-filter)',
      'var(--pluma-home-glass-filter)',
      'var(--pluma-home-glass-filter)',
    ]);
    // 回退块里显式关闭浮层 blur
    expect(rules).toContain(
      `${SCOPE} .search-date-picker .search-date-picker__menu,\n  ${SCOPE} .v-popover-content:has(> .footer-qrcode-popover),`,
    );
    expect(rules).toContain('backdrop-filter: none;');
    // 静态内容表面（卡片 / tabs / 页脚 / 更多筛选面板）不铺 blur
    for (const sel of [
      `${SCOPE} .search-layout .search-header .search-tabs .vui_tabs`,
      `${SCOPE} .search-conditions .more-conditions:not(.hide):not(.ov_hidden)`,
      `${SCOPE} .biliMainFooterWrapper .bili-footer`,
      `${SCOPE} .bili-video-card:not([data-pluma-ad='1'])`,
    ]) {
      expect(blockOf(rules, sel), `静态表面不该有 blur：${sel}`).not.toMatch(
        /backdrop-filter\s*:\s*var\(/,
      );
    }
  });

  it('更多筛选：面板内按钮与顶部 chip 同规格（pill + active 强调色）；提示行 meta；日期触发器玻璃输入框', () => {
    const rules = buildRules();
    const cond = `${SCOPE} .search-conditions`;
    const panelBtn = blockOf(rules, `${cond} .more-conditions .search-condition-row .vui_button`);
    expect(panelBtn).toContain('margin: 0 !important;');
    expect(panelBtn).toContain('border-radius: var(--pluma-radius-pill);');
    expect(panelBtn).toContain('background: var(--pluma-home-page-surface);');
    expect(panelBtn).toContain('height: 34px;');
    expect(
      blockOf(
        rules,
        `${cond} .more-conditions .search-condition-row .vui_button.vui_button--active`,
      ),
    ).toContain('background: var(--pluma-home-accent-fill-text);');
    expect(blockOf(rules, `${cond} .more-conditions .search-channel-item`)).toContain(
      'color: var(--pluma-home-card-meta) !important;',
    );
    // 面板高度过渡用动效令牌（B站 内联 0.2s）
    const panel = blockOf(rules, `${cond} .more-conditions:not(.hide):not(.ov_hidden)`);
    expect(panel).toContain('transition-duration: var(--pluma-home-motion-duration) !important;');
    expect(panel).toContain('transition-timing-function: var(--pluma-ease) !important;');
    const trigger = blockOf(rules, `${cond} .search-date-picker__trigger .date-trigger`);
    expect(trigger).toContain('border: 0;');
    expect(trigger).toContain('border-radius: 12px;');
    expect(trigger).toContain('background: var(--pluma-home-page-surface);');
    expect(trigger).toContain('inset 0 0 0 1px var(--pluma-line)');
    const hoverIdx = rules.indexOf(`${cond} .search-date-picker__trigger .date-trigger:hover,`);
    expect(hoverIdx).toBeGreaterThan(-1);
    expect(rules.slice(hoverIdx, hoverIdx + 500)).toContain(
      'background: var(--pluma-home-accent-soft);',
    );
    expect(blockOf(rules, `${cond} .search-date-picker__trigger .date-trigger.selected`)).toContain(
      'background: var(--pluma-home-accent-soft);',
    );
    expect(blockOf(rules, `${cond} .search-date-picker__trigger .separator`)).toContain(
      'color: var(--pluma-home-card-meta);',
    );
  });

  it('日期选择弹层（浮层）：真实柔光玻璃 + 圆角 16 + 浮层阴影；日历格 / today / active 走令牌', () => {
    const rules = buildRules();
    const menu = `${SCOPE} .search-date-picker .search-date-picker__menu`;
    const box = blockOf(rules, menu);
    expect(box).toContain('background: var(--pluma-home-card-bg);');
    expect(box).toContain('backdrop-filter: var(--pluma-home-glass-filter);');
    expect(box).toContain('-webkit-backdrop-filter: var(--pluma-home-glass-filter);');
    expect(box).toContain('border: 0;');
    expect(box).toContain('border-radius: var(--pluma-radius-float);');
    expect(box).toContain(
      'box-shadow: var(--pluma-home-card-edge), var(--pluma-home-glass-topbar-shadow);',
    );
    expect(blockOf(rules, `${menu} .dp__arrow_top`)).toContain('display: none;');
    const cell = blockOf(rules, `${menu} .dp__cell_inner.search-date-picker__calendar-cell`);
    expect(cell).toContain('border-radius: 12px;');
    expect(cell).toContain('color: var(--pluma-home-card-title);');
    expect(
      blockOf(rules, `${menu} .dp__cell_inner.search-date-picker__calendar-cell:hover`),
    ).toContain('background: var(--pluma-home-accent-soft);');
    expect(blockOf(rules, `${menu} .dp__today`)).toContain(
      'border: 1px solid var(--pluma-home-accent-soft-text) !important;',
    );
    expect(blockOf(rules, `${menu} .dp__active_date`)).toContain(
      'background: var(--pluma-home-accent-fill-text) !important;',
    );
  });

  it('媒体卡（番剧 / 影视）：封面角标白底深字 pill（inline 覆盖）；tag 去描边；评分 / 会员角标 / 按钮 hover', () => {
    const rules = buildRules();
    const media = `${SCOPE} :is(.search-page-bangumi, .search-page-pgc)`;
    const card = `${media} .media-card`;
    const imageTag = blockOf(rules, `${card} .media-card-image-tag`);
    expect(imageTag).toContain('top: 8px;');
    expect(imageTag).toContain('right: 8px;');
    expect(imageTag).toContain('height: 20px;');
    expect(imageTag).toContain('border-radius: var(--pluma-radius-pill);');
    expect(imageTag).toContain('background: var(--pluma-home-badge-surface) !important;');
    expect(imageTag).toContain('color: var(--pluma-home-badge-surface-fg) !important;');
    expect(imageTag).toContain('border: 0 !important;');
    const tag = blockOf(rules, `${card} .tag`);
    expect(tag).toContain('border: 0;');
    expect(tag).toContain('background: var(--pluma-home-accent-soft);');
    expect(blockOf(rules, `${card} .score-value`)).toContain(
      'color: var(--pluma-home-accent-soft-text);',
    );
    expect(blockOf(rules, `${card} .score-text`)).toContain('color: var(--pluma-home-card-meta);');
    const badge = blockOf(rules, `${card} .media-footer-badge`);
    expect(badge).toContain('transform: translateX(-50%) !important;');
    expect(badge).toContain('top: -10px !important;');
    expect(badge).toContain('height: 16px !important;');
    expect(badge).toContain('background: var(--pluma-home-accent-fill-text) !important;');
    expect(badge).not.toContain('scale(.5)');
    expect(blockOf(rules, `${card} .media-footer-btn:hover`)).toContain(
      'background: var(--pluma-home-accent-soft);',
    );
    expect(blockOf(rules, `${card} .vui_button--blue:hover`)).toContain(
      'background: var(--pluma-home-accent-fill);',
    );
  });

  it('专栏卡：封面 `!important` 圆角（压过 .bd_radius）+ 去 margin-right；标题链接 / 描述 / 作者压回令牌', () => {
    const rules = buildRules();
    const art = `${SCOPE} .search-page-article`;
    const banner = blockOf(rules, `${art} .b-article-card .article-banner`);
    expect(banner).toContain('border-radius: var(--pluma-home-cover-radius) !important;');
    expect(banner).toContain('margin-right: 0;');
    const titleA = blockOf(rules, `${art} .b-article-card .i_card_title a`);
    expect(titleA).toContain('color: var(--pluma-home-card-title) !important;');
    expect(titleA).toContain('font-size: 15px;');
    expect(blockOf(rules, `${art} .b-article-card .atc-desc`)).toContain(
      'color: var(--pluma-home-card-meta) !important;',
    );
    expect(blockOf(rules, `${art} .b-article-card .atc-info a`)).toContain(
      'color: var(--pluma-home-card-meta);',
    );
    const author = blockOf(
      rules,
      `${art} .b-article-card .atc-author a,\n${art} .b-article-card .atc-author .text3`,
    );
    expect(author).toContain('color: var(--pluma-home-card-meta) !important;');
  });

  it('用户 Tab：名字链接 `.text1` 压回 16px 标题色；简介 `.text2` 压回 meta', () => {
    const rules = buildRules();
    const upPage = `${SCOPE} .search-page-upuser`;
    const nameA = blockOf(rules, `${upPage} .b-user-info-card .i_card_title a`);
    expect(nameA).toContain('color: var(--pluma-home-card-title) !important;');
    expect(nameA).toContain('font-size: 16px;');
    expect(blockOf(rules, `${upPage} .b-user-info-card .b_text.text2`)).toContain(
      'color: var(--pluma-home-card-meta) !important;',
    );
    expect(blockOf(rules, `${upPage} .b-user-info-card .b_text.text2 span`)).toContain(
      'color: inherit !important;',
    );
  });

  it('直播页：区块标题 600 + 计数 meta；直播间排序强选择器（active 强调色）；简介 / 标签 / 标签去描边', () => {
    const rules = buildRules();
    const live = `${SCOPE} .search-page-live`;
    const order = blockOf(rules, `${live} .live-room .room-header .live-type-btn`);
    expect(order).toContain('border-radius: var(--pluma-radius-pill);');
    expect(order).toContain('background: var(--pluma-home-card-bg);');
    expect(
      blockOf(rules, `${live} .live-room .room-header .live-type-btn.vui_button--active`),
    ).toContain('background: var(--pluma-home-accent-fill-text);');
    expect(blockOf(rules, `${live} .live-room .room-header .text3`)).toContain(
      'color: var(--pluma-home-card-meta) !important;',
    );
    const desc = blockOf(rules, `${live} .b-user-live-card .live-desc`);
    expect(desc).toContain('color: var(--pluma-home-card-meta) !important;');
    expect(desc).toContain('flex-wrap: wrap;');
    const tags = blockOf(rules, `${live} .b-user-live-card .live-desc .live-tags`);
    expect(tags).toContain('flex: 1 1 100%;');
    expect(tags).toContain('max-width: none !important;');
    expect(blockOf(rules, `${live} .b-user-live-card .tag`)).toContain('border: 0;');
    expect(blockOf(rules, `${live} .b-user-live-card .vui_button:hover`)).toContain(
      'background: var(--pluma-home-accent-fill);',
    );
  });

  it('搜索页视频卡：rcmd-label（点赞 / 课堂）强调色 soft chip；橙色强调文字走强调色；过渡改走动效令牌', () => {
    const rules = buildRules();
    const card = `${SCOPE} .bili-video-card:not([data-pluma-ad='1'])`;
    const label = blockOf(rules, `${card} .bili-video-card__info--rcmd-label`);
    expect(label).toContain('border: 0 !important;');
    expect(label).toContain('background: var(--pluma-home-accent-soft) !important;');
    expect(label).toContain('color: var(--pluma-home-accent-soft-text) !important;');
    expect(label).toContain('border-radius: var(--pluma-radius-pill);');
    expect(label).toContain('height: 18px;');
    expect(label).toContain('font-size: var(--pluma-font-caption);');
    expect(label).toContain('font-weight: 600;');
    const meta = blockOf(
      rules,
      `${card} .bili-video-card__info--icon-text,\n${card} .bili-video-card__info--rcmd-text`,
    );
    expect(meta).toContain('color: var(--pluma-home-accent-soft-text);');
    // 过渡规则与共享构建器的同名选择器合并（后者在前，含 transition 的补充块在后）→ 全文断言
    expect(rules).toContain(
      'transition: opacity var(--pluma-home-motion-duration) var(--pluma-ease);',
    );
    const titIdx = rules.lastIndexOf(`${card} .bili-video-card__info--tit {`);
    expect(titIdx).toBeGreaterThan(-1);
    expect(rules.slice(titIdx, titIdx + 260)).toContain(
      'transition: color var(--pluma-home-motion-duration) var(--pluma-ease);',
    );
    const ownerIdx = rules.lastIndexOf(
      `${card} .bili-video-card__info--owner,\n${card} .bili-video-card__info--bottom {`,
    );
    expect(ownerIdx).toBeGreaterThan(-1);
    expect(rules.slice(ownerIdx, ownerIdx + 320)).toContain(
      'transition: color var(--pluma-home-motion-duration) var(--pluma-ease);',
    );
  });

  it('搜索页直播卡标题：`<a>` 继承标题色 + 过渡走令牌', () => {
    const rules = buildRules();
    const live = `${SCOPE} .search-page-live`;
    const titleA = blockOf(rules, `${live} .bili-live-card__info--tit a`);
    expect(titleA).toContain('color: inherit;');
    expect(titleA).toContain('text-decoration: none;');
    expect(blockOf(rules, `${live} .bili-live-card__info--tit`)).toContain(
      'transition: color var(--pluma-home-motion-duration) var(--pluma-ease);',
    );
  });

  it('页脚：玻璃卡（tint 无 blur）+ 中性链接 + 强调色软底圆形图标（hover 反色）+ 隐藏合作机构图', () => {
    const rules = buildRules();
    const footer = `${SCOPE} .biliMainFooterWrapper`;
    expect(blockOf(rules, footer)).toContain('margin: 32px var(--pluma-home-gutter) 24px;');
    const bar = blockOf(rules, `${footer} .bili-footer`);
    // B站 是 `background-color: var(--graph_bg_thin) !important` → 只能 !important 压过
    expect(bar).toContain('background: var(--pluma-home-card-bg) !important;');
    expect(bar).toContain('border-radius: var(--pluma-radius-float);');
    expect(bar).toContain('box-shadow: var(--pluma-home-card-edge), var(--pluma-elevation-glow);');
    expect(blockOf(rules, `${footer} .b-footer-wrap`)).toContain('margin: 0;');
    // B站 页脚选择器是 `.bili-footer .link-box .link-item .link-item__panel > a`（5 类）→ 同层级压过
    const link = blockOf(
      rules,
      `${footer} .bili-footer .link-box .link-item .link-item__panel > a`,
    );
    expect(link).toContain('color: var(--pluma-home-card-meta);');
    expect(link).toContain('font-size: 13px;');
    expect(
      blockOf(rules, `${footer} .bili-footer .link-box .link-item .link-item__panel > a:hover`),
    ).toContain('color: var(--pluma-home-accent-soft-text);');
    const icon = blockOf(rules, `${footer} .bili-footer .qrcode-wrapper .icon`);
    expect(icon).toContain('background: var(--pluma-home-accent-soft) !important;');
    expect(icon).toContain('color: var(--pluma-home-accent-soft-text) !important;');
    expect(blockOf(rules, `${footer} .bili-footer .qrcode-wrapper:hover .icon`)).toContain(
      'background: var(--pluma-home-accent-fill-text) !important;',
    );
    expect(blockOf(rules, `${footer} .bili-footer .qrcode-wrapper .icon svg`)).toContain(
      'fill: currentColor !important;',
    );
    expect(
      blockOf(rules, `${footer} .bili-footer .qrcode-wrapper_gongyi .icon svg circle`),
    ).toContain('fill: var(--pluma-home-accent-soft) !important;');
    expect(
      blockOf(rules, `${footer} .bili-footer .qrcode-wrapper_gongyi .icon svg path`),
    ).toContain('stroke: currentColor !important;');
    expect(blockOf(rules, `${footer} .bili-footer .other-link`)).toContain(
      'color: var(--pluma-home-card-meta);',
    );
    expect(blockOf(rules, `${footer} .bili-footer .footer-icons`)).toContain('display: none;');
    // 页脚图标 hover 弹层（挂在 body 的 .win 里）：浮层 → 柔光玻璃 + 浮层阴影 + 白底发丝线二维码框
    const qrIdx = rules.indexOf(`${SCOPE} .v-popover-content:has(> .footer-qrcode-popover),`);
    expect(qrIdx).toBeGreaterThan(-1);
    const qrBlock = rules.slice(qrIdx, qrIdx + 1400);
    expect(qrBlock).toContain('background: var(--pluma-home-card-bg);');
    expect(qrBlock).toContain('backdrop-filter: var(--pluma-home-glass-filter);');
    expect(qrBlock).toContain('border-radius: var(--pluma-radius-float);');
    expect(qrBlock).toContain(
      'box-shadow: var(--pluma-home-card-edge), var(--pluma-home-glass-topbar-shadow);',
    );
    expect(qrBlock).toContain('border: 0;');
    expect(qrBlock).toContain('inset 0 0 0 1px var(--pluma-line)');
  });
});

describe('ADR 0073：搜索头像缩放 / 角标修复', () => {
  it('综合用户卡头像：min-width:0 去掉 B站 86 撑宽 + 取消 .avatar-wrap scale(.8) + 角标 18px 挂右下外侧（同空间页）', () => {
    const rules = buildRules();
    const prefix = `${SCOPE} .user-list .b-user-video-card .search-user-avatar`;
    expect(blockOf(rules, prefix)).toContain('min-width: 0 !important;');
    expect(blockOf(rules, `${prefix} .avatar-wrap`)).toContain('transform: none !important;');
    expect(blockOf(rules, `${prefix} .bili-avatar`)).toContain('overflow: visible !important;');
    const badges = blockOf(
      rules,
      `${prefix} .bili-avatar-right-icon,\n${prefix} .bili-avatar-nft-icon`,
    );
    expect(badges).toContain('width: 18px !important;');
    expect(badges).toContain('height: 18px !important;');
    expect(badges).toContain('right: -6px !important;');
    expect(badges).toContain('bottom: -6px !important;');
    expect(badges).toContain('left: auto !important;');
    expect(badges).toContain('top: auto !important;');
    const legacy = blockOf(rules, `${prefix} .b-avatar__layers > .b-avatar__layer:not(.center)`);
    expect(legacy).toContain('width: 18px !important;');
    expect(legacy).not.toContain('left:');
  });

  it('用户 Tab 卡片头像 72px：角标 20px 挂右下外侧；min-width 清零', () => {
    const rules = buildRules();
    const prefix = `${SCOPE} .search-page-upuser .b-user-info-card .search-user-avatar`;
    expect(blockOf(rules, prefix)).toContain('min-width: 0 !important;');
    const badges = blockOf(
      rules,
      `${prefix} .bili-avatar-right-icon,\n${prefix} .bili-avatar-nft-icon`,
    );
    expect(badges).toContain('width: 20px !important;');
    expect(badges).toContain('right: -7px !important;');
    expect(badges).toContain('bottom: -7px !important;');
  });

  it('头像直播中角标：B站 86px 粉块改为头像底部居中胶囊，装饰环缩到头像尺寸', () => {
    const rules = buildRules();
    const prefix = `${SCOPE} .user-list .b-user-video-card .search-user-avatar`;
    const live = blockOf(rules, `${prefix} .live-tab`);
    expect(live).toContain('left: 50% !important;');
    expect(live).toContain('bottom: -6px !important;');
    expect(live).toContain('width: auto !important;');
    expect(live).toContain('height: 18px !important;');
    expect(live).toContain('border-radius: var(--pluma-radius-pill) !important;');
    expect(live).toContain('background: var(--pluma-home-brand-pink) !important;');
    expect(live).toContain('color: var(--pluma-home-badge-surface) !important;');
    expect(live).toContain('transform: translateX(-50%) !important;');
    expect(blockOf(rules, `${prefix} .live-tab .live-gif`)).toContain('width: 12px !important;');
    const ring = blockOf(rules, `${prefix} .a-cycle`);
    expect(ring).toContain('width: 64px !important;');
    expect(ring).toContain('height: 64px !important;');
  });
});

describe('ADR 0076：UP 主头像数字资产 / 小闪电角标 + 综合 UP 主卡片布局', () => {
  it('数字资产（NFT）与小闪电同时存在时左右相邻（数字资产左移）；只有小闪电时仍挂右下', () => {
    const rules = buildRules();
    const prefix = `${SCOPE} .user-list .b-user-video-card .search-user-avatar`;
    // 数字资产角标在有小闪电时左移（18 - 6 = 12），紧贴右侧 18px 小闪电（同空间页 34/52 定位）
    expect(
      blockOf(rules, `${prefix} .bili-avatar:has(.bili-avatar-right-icon) .bili-avatar-nft-icon`),
    ).toContain('right: 12px !important;');
    const up = `${SCOPE} .search-page-upuser .b-user-info-card .search-user-avatar`;
    expect(
      blockOf(rules, `${up} .bili-avatar:has(.bili-avatar-right-icon) .bili-avatar-nft-icon`),
    ).toContain('right: 13px !important;');
  });

  it('综合 UP 主卡片：高度 auto 不再裁内容；信息区撑满；标题行不换行（+关注 与名字同行）', () => {
    const rules = buildRules();
    const card = `${SCOPE} .user-list .b-user-video-card`;
    const info = blockOf(rules, `${card} .user-info`);
    expect(info).toContain('height: auto;');
    expect(info).toContain('min-height: 68px;');
    expect(blockOf(rules, `${card} .info-card`)).toContain('flex: 1 1 auto;');
    const content = blockOf(rules, `${card} .user-content`);
    expect(content).toContain('flex: 1 1 auto;');
    const title = blockOf(rules, `${card} .i_card_title`);
    expect(title).toContain('flex-wrap: nowrap;');
    expect(title).not.toContain('flex-wrap: wrap;');
    expect(blockOf(rules, `${card} .user-name`)).toContain('flex: 0 1 auto;');
    expect(blockOf(rules, `${card} .user-actions`)).toContain('flex: 0 0 auto;');
  });
});
