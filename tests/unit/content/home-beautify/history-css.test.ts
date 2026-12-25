/**
 * 历史记录页美化 CSS 生成单测（ADR 0064）。
 *
 * 覆盖：
 * - 复用首页规格：作用域 tokens / 根变量 / 网格断点 / 壁纸 + `#app` 表面；
 * - 页面容器：隐藏原 mini header；内容 1440 居中 + gutter；空态提示；
 * - 页头：图标强调色方片 + 标题 24/700 + inline 覆盖的开关（`!important`）+ 视图切换方钮；
 * - sticky 筛选胶囊：72px + 真实柔光玻璃；tabs 分段胶囊（隐藏下划线光标）；更多筛选 / 搜索框 / 工具栏按钮；
 * - 更多筛选面板：chip（active 强调填充）+ 日期触发器 + 日期弹层（复用搜索页规则）；
 * - 时间线：轨道 / 圆点 / 日期标签令牌化 + 固定标签避开胶囊 + 卡片网格自适应列；
 * - 卡片：复用空间页视频卡规则 + 直播角标白底徽标 + 观看进度条 + 删除钮 + 批量勾选框；
 * - 列表视图（`.section-cards.list-mode`）：单列玻璃行卡；
 * - 右侧悬浮栏：40×40 柔光玻璃浮钮对齐内容右缘；
 * - 页脚：空态露出 `#biliMainFooter` → 复用搜索页页脚玻璃卡 + 外层透明；
 * - 柔光玻璃克制：页面级只有筛选胶囊 / 悬浮浮钮 / 日期弹层带 `backdrop-filter`；
 * - 硬约束：无 hex / rgb / hsl 字面量、无 `url(`、无 `:host` / `:root`、motion / hoverFx / 回退。
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { scopeTokensCss } from '../../../../src/content/home-beautify/css';
import { buildHistoryBeautifyCss } from '../../../../src/content/home-beautify/history-css';
import { ROOT_ATTR } from '../../../../src/content/home-beautify/selectors';
import {
  HOME_BEAUTIFY_DEFAULTS,
  type HomeBeautifySettings,
} from '../../../../src/shared/types/home-beautify';

const TOKENS_CSS = readFileSync(join(process.cwd(), 'src/design/tokens.css'), 'utf8');
const SCOPED_TOKENS = scopeTokensCss(TOKENS_CSS);
const SCOPE = `html[${ROOT_ATTR}='on']`;
const H = `${SCOPE} #app`;

function settings(overrides: Partial<HomeBeautifySettings> = {}): HomeBeautifySettings {
  return { ...HOME_BEAUTIFY_DEFAULTS, ...overrides };
}

function build(overrides: Partial<HomeBeautifySettings> = {}): string {
  return buildHistoryBeautifyCss(settings(overrides), { tokensCss: TOKENS_CSS });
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

describe('历史记录页美化：作用域 / 结构', () => {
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

  it('隐藏原 mini header；复用首页壁纸 + #app 表面 + 76px padding', () => {
    const rules = buildRules();
    expect(blockOf(rules, `${SCOPE} #biliMainHeader`)).toContain('display: none;');
    expect(rules).toContain(`${SCOPE} #app {\n  padding-top: 76px;`);
    expect(rules).toContain('background-image: var(--pluma-home-wallpaper-gradient);');
  });

  it('页面容器：1440 居中 + gutter；历史页主区透明；空态提示令牌色', () => {
    const rules = buildRules();
    const container = blockOf(rules, `${H} .main-head,\n${H} .main-content`);
    expect(container).toContain('max-width: 1440px;');
    expect(container).toContain('margin-inline: auto;');
    expect(container).toContain('padding-inline: var(--pluma-home-gutter);');
    expect(container).toContain('box-sizing: border-box;');

    const main = blockOf(rules, `${H} main.history-record`);
    expect(main).toContain('background: transparent;');
    expect(main).toContain('padding-bottom: 56px;');

    expect(blockOf(rules, `${H} .main-content .empty .tips`)).toContain(
      'color: var(--pluma-home-card-meta);',
    );
  });
});

describe('历史记录页美化：页头 / 筛选胶囊', () => {
  it('页头：图标强调色方片 + 标题 24/700 + inline 开关压回 + 视图切换玻璃方钮', () => {
    const rules = buildRules();
    const title = blockOf(rules, `${H} .main-head .main-title`);
    expect(title).toContain('color: var(--pluma-home-card-title);');
    expect(title).toContain('font-size: 24px;');
    expect(title).toContain('font-weight: 700;');

    const icon = blockOf(rules, `${H} .main-head .main-title__icon`);
    expect(icon).toContain('width: 40px;');
    expect(icon).toContain('height: 40px;');
    expect(icon).toContain('background: var(--pluma-home-accent-soft);');
    expect(icon).toContain('font-size: 24px !important;');

    const sw = `${H} .main-head .record-switcher .vui_switch--switch`;
    expect(blockOf(rules, `${sw} .vui_switch-core`)).toContain(
      'background: var(--pluma-line-strong) !important;',
    );
    expect(blockOf(rules, `${sw}.is-checked .vui_switch-core`)).toContain(
      'background: var(--pluma-home-accent-fill) !important;',
    );

    const viewBtn = blockOf(rules, `${H} .main-head .lists-view-mode__action`);
    expect(viewBtn).toContain('width: 34px;');
    expect(viewBtn).toContain('height: 34px;');
    expect(viewBtn).toContain('background: var(--pluma-home-card-bg);');
    expect(blockOf(rules, `${H} .main-head .lists-view-mode__action i`)).toContain(
      'font-size: 18px !important;',
    );
  });

  it('筛选栏：sticky 72px + 真实柔光玻璃胶囊 + 清掉下划线光标', () => {
    const rules = buildRules();
    const crumbs = `${H} .main-breadcrumbs`;
    const bar = blockOf(rules, crumbs);
    expect(bar).toContain('position: sticky;');
    expect(bar).toContain('top: 72px;');
    expect(bar).toContain('z-index: 90;');
    expect(bar).toContain('background: transparent;');

    const capsule = blockOf(rules, `${crumbs} .breadcrumbs`);
    expect(capsule).toContain('padding: 6px 10px;');
    expect(capsule).toContain('border-radius: var(--pluma-radius-float);');
    expect(capsule).toContain('background: var(--pluma-home-card-bg);');
    expect(capsule).toContain('-webkit-backdrop-filter: var(--pluma-home-glass-filter);');
    expect(capsule).toContain('backdrop-filter: var(--pluma-home-glass-filter);');

    const tabs = `${crumbs} .radio-tabs`;
    expect(blockOf(rules, tabs)).toContain('border-radius: 14px;');
    expect(blockOf(rules, `${tabs} .radio-tabs__item`)).toContain('height: 36px;');
    expect(blockOf(rules, `${tabs} .radio-tabs__item--active`)).toContain(
      'background: var(--pluma-home-accent-soft);',
    );
    expect(blockOf(rules, `${tabs} .radio-tabs__cursor`)).toContain('display: none;');
  });

  it('工具栏：更多筛选 / 搜索框 / 清空历史 / 批量管理 / 删除 / 全选', () => {
    const rules = buildRules();
    const crumbs = `${H} .main-breadcrumbs`;

    const filterBtn = blockOf(rules, `${crumbs} .filter-switcher`);
    expect(filterBtn).toContain('height: 34px;');
    expect(filterBtn).toContain('border-radius: var(--pluma-radius-pill);');
    expect(filterBtn).toContain('background: var(--pluma-home-page-surface);');
    expect(blockOf(rules, `${crumbs} .filter-switcher-icon`)).toContain(
      'font-size: 12px !important;',
    );

    const search = blockOf(rules, `${crumbs} .search-bar`);
    expect(search).toContain('width: 200px;');
    expect(search).toContain('border-radius: var(--pluma-radius-pill);');
    expect(blockOf(rules, `${crumbs} .search-bar:focus-within`)).toContain(
      '0 0 0 2px var(--pluma-home-accent-fill);',
    );
    expect(blockOf(rules, `${crumbs} .search-bar .search-bar-input`)).toContain(
      'background: transparent;',
    );

    const action = `${crumbs} .action-btn`;
    expect(blockOf(rules, action)).toContain('border-radius: var(--pluma-radius-pill);');
    expect(blockOf(rules, `${crumbs} .action-btn.batch-manage-btn`)).toContain(
      'background: var(--pluma-home-accent-soft);',
    );
    expect(blockOf(rules, `${crumbs} .action-btn.delete-btn`)).toContain(
      'color: var(--pluma-danger);',
    );
    expect(blockOf(rules, `${crumbs} .select-all .vui_checkbox--input-box`)).toContain(
      'border-radius: 5px;',
    );
    expect(blockOf(rules, `${crumbs} .selected-tips`)).toContain(
      'color: var(--pluma-home-card-meta);',
    );
  });

  it('更多筛选面板：chip active 强调填充 + 日期触发器 + 日期弹层复用玻璃规则', () => {
    const rules = buildRules();
    const filters = `${H} .breadcrumbs__bottom .filters`;
    const panel = blockOf(rules, filters);
    expect(panel).toContain('flex-direction: column;');
    expect(panel).toContain('border-top: 1px solid var(--pluma-line);');
    expect(blockOf(rules, `${filters} .radio-filter__item`)).toContain('height: 32px;');
    expect(blockOf(rules, `${filters} .radio-filter__item.radio-filter__item--active`)).toContain(
      'background: var(--pluma-home-accent-fill-text);',
    );
    expect(blockOf(rules, `${filters} .search-date-picker__trigger .date-trigger`)).toContain(
      'width: 132px;',
    );
    // 日期弹层（共享规则）：真实柔光玻璃
    const menu = blockOf(rules, `${SCOPE} .search-date-picker .search-date-picker__menu`);
    expect(menu).toContain('background: var(--pluma-home-card-bg);');
    expect(menu).toContain('-webkit-backdrop-filter: var(--pluma-home-glass-filter);');
    expect(menu).toContain('border-radius: var(--pluma-radius-float);');
  });
});

describe('历史记录页美化：时间线 / 卡片', () => {
  it('时间线：标签 / 轨道 / 圆点令牌化 + 固定标签避开胶囊 + 自适应网格', () => {
    const rules = buildRules();
    const timeline = `${H} .history-timeline`;
    const item = `${timeline} .history-timeline-item`;
    expect(blockOf(rules, timeline)).toContain('padding-left: 36px;');
    expect(blockOf(rules, `${item} .anchor-track`)).toContain(
      'background: var(--pluma-line-strong);',
    );
    expect(blockOf(rules, `${item} .section-title`)).toContain(
      'color: var(--pluma-home-card-title);',
    );
    expect(blockOf(rules, `${item} .section-anchor-icon .inner`)).toContain(
      'border: 2px solid var(--pluma-home-accent-fill);',
    );
    // 滚动后 B站 钉在顶部的日期标签不能压到 72px 胶囊上
    expect(blockOf(rules, `${item} .section-label.fixed`)).toContain('z-index: 80;');
    expect(blockOf(rules, `${item} .section-label.fixed[style*="bottom: unset"]`)).toContain(
      'transform: translateY(44px);',
    );

    const cards = blockOf(rules, `${H} .section-cards`);
    expect(cards).toContain('display: grid;');
    expect(cards).toContain('grid-template-columns: repeat(auto-fill, minmax(224px, 1fr));');
    expect(cards).toContain('gap: 32px 16px;');
    expect(cards).toContain('padding: 0 0 48px;');
  });

  it('卡片：复用空间页视频卡玻璃卡 + 白底直播角标 + 进度条 + 删除钮 + 勾选框', () => {
    const rules = buildRules();
    const card = `${H} .history-card`;
    const gridCard = `${card}.grid-mode .bili-video-card`;
    const glass = blockOf(rules, gridCard);
    expect(glass).toContain('background: var(--pluma-home-card-bg);');
    expect(glass).toContain('border-radius: var(--pluma-home-card-radius);');
    expect(glass).toContain('padding: 4px;');
    expect(glass).toContain(
      'box-shadow: var(--pluma-home-card-edge), var(--pluma-elevation-glow);',
    );

    const tag = blockOf(rules, `${card} .bili-cover-card__tag`);
    expect(tag).toContain('background: var(--pluma-home-badge-surface);');
    expect(tag).toContain('color: var(--pluma-home-badge-surface-fg);');
    expect(tag).toContain('border-radius: var(--pluma-radius-chip);');

    const progress = blockOf(rules, `${card} .bili-cover-card__progress`);
    expect(progress).toContain('height: 3px;');
    expect(progress).toContain(
      'border-radius: 0 0 var(--pluma-home-cover-radius) var(--pluma-home-cover-radius);',
    );
    expect(blockOf(rules, `${card} .bili-cover-card__progress::after`)).toContain(
      'background: var(--pluma-home-accent-fill);',
    );

    const aside = blockOf(rules, `${card} .bili-card-aside-action`);
    expect(aside).toContain('width: 24px;');
    expect(aside).toContain('height: 24px;');
    expect(aside).toContain('border-radius: 8px;');

    const checkbox = blockOf(rules, `${card} .bili-card-checkbox`);
    expect(checkbox).toContain('border-radius: 8px;');
    expect(checkbox).toContain('background: var(--pluma-home-badge-surface);');
    expect(blockOf(rules, `${card} .bili-card-checkbox--checked`)).toContain(
      'background: var(--pluma-home-accent-fill);',
    );
  });

  it('列表视图：`.section-cards.list-mode` 单列玻璃行卡（左封面 + 右标题 / 元信息）', () => {
    const rules = buildRules();
    const list = `${H} .section-cards.list-mode`;
    const row = blockOf(rules, list);
    expect(row).toContain('grid-template-columns: minmax(0, 1fr);');
    expect(row).toContain('max-width: 920px;');
    expect(row).toContain('margin-inline: auto;');

    const card = blockOf(rules, `${list} .history-card.list-mode`);
    expect(card).toContain('display: flex;');
    expect(card).toContain('padding: 8px;');
    expect(card).toContain('background: var(--pluma-home-card-bg);');
    expect(card).toContain('border-radius: var(--pluma-home-card-radius);');
    expect(blockOf(rules, `${list} .history-card.list-mode .history-card__left`)).toContain(
      'flex: 0 0 176px;',
    );
    expect(blockOf(rules, `${list} .history-card.list-mode .info__top .title`)).toContain(
      '-webkit-line-clamp: 2;',
    );
    expect(blockOf(rules, `${list} .history-card.list-mode .info__bottom .meta`)).toContain(
      'font-size: 12px;',
    );
  });

  it('右侧悬浮栏：40×40 柔光玻璃浮钮，底部对齐内容右缘', () => {
    const rules = buildRules();
    const side = `${H} .fixed-side-menu .right-side`;
    const actions = blockOf(rules, side);
    expect(actions).toContain('top: auto;');
    expect(actions).toContain('bottom: 24px;');
    expect(actions).toContain('right: 0;');
    expect(actions).toContain('width: 40px;');
    const btn = blockOf(rules, `${side} .feedback,\n${side} .to-top`);
    expect(btn).toContain('width: 40px;');
    expect(btn).toContain('border-radius: var(--pluma-radius-float);');
    expect(btn).toContain('-webkit-backdrop-filter: var(--pluma-home-glass-filter);');
  });

  it('页脚：复用搜索页玻璃页脚规则 + 外层透明', () => {
    const rules = buildRules();
    expect(rules).toContain(`${SCOPE} #biliMainFooter {\n  background: transparent;\n}`);
    const inner = blockOf(rules, `${SCOPE} #biliMainFooter .bili-footer`);
    expect(inner).toContain('background: var(--pluma-home-card-bg) !important;');
    expect(inner).toContain('border-radius: var(--pluma-radius-float);');
  });
});

describe('历史记录页美化：柔光玻璃克制 / 动效 / 回退', () => {
  it('页面级 backdrop-filter 只给筛选胶囊 / 悬浮浮钮 / 日期弹层 / 页脚图标弹层 4 处', () => {
    const rules = buildRules();
    const uses = rules.match(/-webkit-backdrop-filter: var\(--pluma-home-glass-filter\);/g);
    // 筛选胶囊 + 右侧悬浮浮钮 + 日期选择弹层 + 页脚二维码 / 微信图标弹层（后两者为瞬态浮层）
    expect(uses).toHaveLength(4);
    expect(blockOf(rules, `${H} .main-breadcrumbs .breadcrumbs`)).toContain(
      '-webkit-backdrop-filter: var(--pluma-home-glass-filter);',
    );
    expect(rules).toContain(`${H} .fixed-side-menu .right-side .feedback,`);
    // 静态卡片 / 筛选面板 / 页头一律不带 blur
    expect(blockOf(rules, `${H} .history-card.grid-mode .bili-video-card`)).not.toContain(
      'backdrop-filter',
    );
    expect(blockOf(rules, `${H} .breadcrumbs__bottom .filters`)).not.toContain('backdrop-filter');
    expect(blockOf(rules, `${H} .main-head .lists-view-mode__action`)).not.toContain(
      'backdrop-filter',
    );
  });

  it('hoverFx：卡片悬浮抬升；关闭后不生成 hover 阴影', () => {
    const on = buildRules();
    const card = `${H} .history-card.grid-mode .bili-video-card:hover`;
    expect(on).toContain(card);
    const start = on.indexOf(card);
    const hoverBlock = on.slice(start, on.indexOf('}', start));
    expect(hoverBlock).toContain('transform: translateY(var(--pluma-home-hover-lift));');
    expect(hoverBlock).toContain(
      'box-shadow: var(--pluma-home-card-edge), var(--pluma-home-hover-shadow);',
    );
    const off = buildRules({ hoverFx: false });
    expect(off).not.toContain('--pluma-home-hover-shadow');
  });

  it('motion：关闭时选择器 transition-duration: 0s !important；始终有 reduced-motion 回退', () => {
    const off = buildRules({ motion: false });
    expect(off).toContain(`${H} .main-breadcrumbs .radio-tabs .radio-tabs__item`);
    expect(off).toContain('transition-duration: 0s !important;');
    expect(off).toContain('@media (prefers-reduced-motion: reduce)');
    const on = buildRules();
    expect(on).toContain('@media (prefers-reduced-motion: reduce)');
    expect(on).toContain('--pluma-home-motion-duration: 0s;');
  });

  it('回退：reduced-transparency / 不支持 blur → 卡片改实色页表面 + 关闭 blur', () => {
    const rules = buildRules();
    expect(rules).toContain('@media (prefers-reduced-transparency: reduce)');
    expect(rules).toContain(
      '@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px)))',
    );
    expect(rules).toContain('--pluma-home-card-bg: var(--pluma-home-page-surface);');
    expect(rules).toContain('-webkit-backdrop-filter: none;');
    expect(rules).toContain('backdrop-filter: none;');
  });

  it('ADR 0067：滚动条槽位稳定 + 隐藏时间线引导线 + 筛选胶囊去掉 16px 大扩散柔光', () => {
    const rules = buildRules();
    expect(rules).toContain('scrollbar-gutter: stable;');
    expect(rules).toContain('.timeline-start-track {\n  display: none;\n}');
    const bar = rules.slice(rules.indexOf('.main-breadcrumbs .breadcrumbs {'));
    const firstBlock = bar.slice(0, bar.indexOf('}\n'));
    expect(firstBlock).toContain('box-shadow: var(--pluma-home-card-edge);');
    expect(firstBlock).not.toContain('var(--pluma-elevation-glow)');
    // 外层全宽 .main-breadcrumbs 滚动时的阴影必须压掉（否则胶囊两端露出横线）
    const crumbsBlock = rules.slice(rules.indexOf('.main-breadcrumbs {'));
    expect(crumbsBlock.slice(0, crumbsBlock.indexOf('}\n'))).toContain(
      'box-shadow: none !important;',
    );
  });
});
