/**
 * 动态首页美化 CSS 生成单测（ADR 0062）。
 *
 * 覆盖：
 * - 复用首页规格：作用域 tokens / 根变量 / 网格断点 / 壁纸 + `#app` 表面 / 卡片令牌；
 * - 页面隐藏：原 mini 顶栏宿主（`#bili-header-container` / `.bili-header`）与主题背景层（`.bgc` / `.bg`）；
 * - 三栏布局：左 264 + 主栏弹性 + 右 318，最大 1440 居中；
 * - 左栏：我的信息卡 / 正在直播卡（玻璃卡 + 软强调 hover）；
 * - 主栏：发布框（话题胶囊 / 标题 / 正文 / 工具条 / 发布按钮）、关注 UP 主横条、分段胶囊 tabs；
 * - 动态流：玻璃卡 + 正文 / 话题 chip / opus / 图片圆角 / 引用块 / 链接卡 / 视频卡 / 番剧卡 / 操作栏；
 * - 右栏：banner 卡 / 广告卡壳 / 热搜卡（前缀 `!important` 压 inline 品牌色）；
 * - 悬浮「顶部」按钮：40×40 柔光玻璃（页面级唯一 blur）；
 * - 硬约束：无 hex / rgb / hsl 字面量、无 `url(`、无 `:host` / `:root`、`!important` 白名单、motion / hoverFx / 回退。
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { scopeTokensCss } from '../../../../src/content/home-beautify/css';
import { buildDynamicBeautifyCss } from '../../../../src/content/home-beautify/dynamic-css';
import { ROOT_ATTR } from '../../../../src/content/home-beautify/selectors';
import {
  HOME_BEAUTIFY_DEFAULTS,
  type HomeBeautifySettings,
} from '../../../../src/shared/types/home-beautify';

const TOKENS_CSS = readFileSync(join(process.cwd(), 'src/design/tokens.css'), 'utf8');
const SCOPED_TOKENS = scopeTokensCss(TOKENS_CSS);
const SCOPE = `html[${ROOT_ATTR}='on']`;
const DP = `${SCOPE} #app`;
const HOME = `${DP} .bili-dyn-home--member`;

function settings(overrides: Partial<HomeBeautifySettings> = {}): HomeBeautifySettings {
  return { ...HOME_BEAUTIFY_DEFAULTS, ...overrides };
}

function build(overrides: Partial<HomeBeautifySettings> = {}): string {
  return buildDynamicBeautifyCss(settings(overrides), { tokensCss: TOKENS_CSS });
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

describe('动态首页美化：作用域 / 结构', () => {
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

  it('布局：左 264 + 主栏弹性 + 右 318，最大 1440 居中；右栏 sticky 保持 72px', () => {
    const rules = buildRules();
    const home = blockOf(rules, HOME);
    expect(home).toContain('display: flex;');
    expect(home).toContain('gap: 20px;');
    expect(home).toContain('max-width: calc(1440px + var(--pluma-home-gutter) * 2);');
    expect(home).toContain('padding: 0 var(--pluma-home-gutter) 48px;');
    expect(blockOf(rules, `${HOME} > .left`)).toContain('flex: 0 0 264px;');
    expect(blockOf(rules, `${HOME} > main`)).toContain('flex: 1 1 auto;');
    expect(blockOf(rules, `${HOME} > .right`)).toContain('flex: 0 0 318px;');
    expect(blockOf(rules, `${HOME} > .right > section.sticky`)).toContain('top: 72px;');
  });
});

describe('动态首页美化：左栏 / 发布框 / tabs', () => {
  it('我的信息卡 / 正在直播卡：玻璃卡 + 头像圆环 + 统计数字 + 软强调 hover', () => {
    const rules = buildRules();
    const info = blockOf(rules, `${DP} .bili-dyn-my-info`);
    expect(info).toContain('background: var(--pluma-home-card-bg);');
    expect(info).toContain('border-radius: var(--pluma-home-card-radius);');
    expect(info).toContain('box-shadow: var(--pluma-home-card-edge), var(--pluma-elevation-glow);');
    const avatar = blockOf(rules, `${DP} .bili-dyn-my-info .bili-dyn-my-info__header .avatar`);
    expect(avatar).toContain('width: 48px;');
    expect(avatar).toContain('height: 48px;');
    expect(avatar).toContain('border-radius: 50%;');
    expect(blockOf(rules, `${DP} .bili-dyn-my-info .info__name`)).toContain(
      'color: var(--pluma-home-card-title);',
    );
    expect(blockOf(rules, `${DP} .bili-dyn-my-info .item-num`)).toContain(
      'font-variant-numeric: tabular-nums;',
    );
    expect(blockOf(rules, `${DP} .bili-dyn-my-info .bili-dyn-my-info__stat__item:hover`)).toContain(
      'background: var(--pluma-home-accent-soft);',
    );
    const live = blockOf(rules, `${DP} .bili-dyn-live-users`);
    expect(live).toContain('background: var(--pluma-home-card-bg);');
    expect(
      blockOf(rules, `${DP} .bili-dyn-live-users .bili-dyn-live-users__item-container:hover`),
    ).toContain('background: var(--pluma-home-accent-soft);');
  });

  it('发布框：玻璃卡 + 话题软强调胶囊 + 正文透明 + 32 工具按钮 + 发布强调填充胶囊（禁用软强调）', () => {
    const rules = buildRules();
    const pub = blockOf(rules, `${DP} .bili-dyn-publishing`);
    expect(pub).toContain('background: var(--pluma-home-card-bg);');
    expect(pub).toContain('border-radius: var(--pluma-home-card-radius);');
    expect(blockOf(rules, `${DP} .bili-dyn-publishing .bili-topic-search__popover`)).toContain(
      'background: var(--pluma-home-accent-soft);',
    );
    expect(
      blockOf(rules, `${DP} .bili-dyn-publishing .bili-dyn-publishing__title__input`),
    ).toContain('color: var(--pluma-home-card-title);');
    expect(blockOf(rules, `${DP} .bili-dyn-publishing .bili-rich-textarea__inner`)).toContain(
      'background: transparent;',
    );
    const tool = blockOf(rules, `${DP} .bili-dyn-publishing .bili-dyn-publishing__tools__item`);
    expect(tool).toContain('width: 32px;');
    expect(tool).toContain('height: 32px;');
    expect(
      blockOf(rules, `${DP} .bili-dyn-publishing .bili-dyn-publishing__tools__item:hover`),
    ).toContain('background: var(--pluma-home-accent-soft);');
    const action = blockOf(rules, `${DP} .bili-dyn-publishing .bili-dyn-publishing__action`);
    expect(action).toContain('border-radius: var(--pluma-radius-pill);');
    expect(action).toContain('background: var(--pluma-home-accent-fill-text);');
    expect(action).toContain('color: var(--pluma-home-badge-surface);');
    expect(
      blockOf(rules, `${DP} .bili-dyn-publishing .bili-dyn-publishing__action.disabled`),
    ).toContain('background: var(--pluma-home-accent-soft);');
    const up = blockOf(rules, `${DP} .bili-dyn-up-list`);
    expect(up).toContain('background: var(--pluma-home-card-bg);');
    expect(
      blockOf(
        rules,
        `${DP} .bili-dyn-up-list .bili-dyn-up-list__item.active .bili-dyn-up-list__item__name`,
      ),
    ).toContain('color: var(--pluma-home-accent-soft-text);');
  });

  it('分类 tabs：分段胶囊（active 软强调）+ 隐藏 B站 下划线指示条', () => {
    const rules = buildRules();
    const tabs = blockOf(rules, `${DP} .bili-dyn-list-tabs`);
    expect(tabs).toContain('padding: 4px;');
    expect(tabs).toContain('border-radius: var(--pluma-radius-float);');
    expect(tabs).toContain('background: var(--pluma-home-card-bg);');
    const item = blockOf(rules, `${DP} .bili-dyn-list-tabs .bili-dyn-list-tabs__item`);
    expect(item).toContain('height: 40px;');
    expect(item).toContain('border-radius: 12px;');
    expect(blockOf(rules, `${DP} .bili-dyn-list-tabs .bili-dyn-list-tabs__item.active`)).toContain(
      'background: var(--pluma-home-accent-soft);',
    );
    expect(blockOf(rules, `${DP} .bili-dyn-list-tabs .bili-dyn-list-tabs__highlight`)).toContain(
      'display: none;',
    );
  });
});

describe('动态首页美化：动态流 / 右栏 / 悬浮按钮', () => {
  it('动态卡：玻璃卡 + 标题 / 时间 / 更多 + 正文 + 话题 chip + 图片圆角', () => {
    const rules = buildRules();
    const item = blockOf(rules, `${DP} .bili-dyn-item`);
    expect(item).toContain('background: var(--pluma-home-card-bg);');
    expect(item).toContain('border-radius: var(--pluma-home-card-radius);');
    expect(item).toContain('box-shadow: var(--pluma-home-card-edge), var(--pluma-elevation-glow);');
    expect(item).toContain('min-width: 0;');
    expect(blockOf(rules, `${DP} .bili-dyn-item .bili-dyn-title__text`)).toContain(
      'color: var(--pluma-home-card-title);',
    );
    expect(blockOf(rules, `${DP} .bili-dyn-item .bili-dyn-time`)).toContain(
      'color: var(--pluma-home-card-meta);',
    );
    const topic = blockOf(
      rules,
      `${DP} .bili-dyn-item .bili-dyn-content .opus-text-rich-hl.topic,\n${DP} .bili-dyn-item .bili-dyn-content .opus-text-rich-hl.lottery,\n${DP} .bili-dyn-item .bili-dyn-content .bili-rich-text-module.topic`,
    );
    expect(topic).toContain('background: var(--pluma-home-accent-soft);');
    expect(topic).toContain('color: var(--pluma-home-accent-soft-text);');
    expect(
      blockOf(rules, `${DP} .bili-dyn-item .bili-dyn-content .bili-rich-text__content`),
    ).toContain('color: var(--pluma-home-card-title);');
    expect(
      blockOf(
        rules,
        `${DP} .dyn-card-opus .bili-album__preview__picture,\n${DP} .dyn-card-opus .bili-album__preview__picture__img,\n${DP} .dyn-card-opus .bili-album__preview__picture img`,
      ),
    ).toContain('border-radius: var(--pluma-home-cover-radius);');
  });

  it('引用块 / 链接卡 / 内嵌视频卡 / 番剧卡：内层浅底 14 圆角 + 白底徽标 + 时长药丸', () => {
    const rules = buildRules();
    const ref = blockOf(
      rules,
      `${DP} .bili-dyn-item .bili-dyn-content .bili-dyn-content__orig.reference`,
    );
    expect(ref).toContain(
      'background: color-mix(in srgb, var(--pluma-home-card-title) 4%, transparent);',
    );
    expect(ref).toContain('border-radius: 14px;');
    const linkWrap = blockOf(
      rules,
      `${DP} .bili-dyn-item .bili-dyn-content .bili-dyn-card-link-common__wrap`,
    );
    expect(linkWrap).toContain('border-radius: 14px;');
    expect(
      blockOf(
        rules,
        `${DP} .bili-dyn-item .bili-dyn-content .bili-dyn-card-link-common__action button`,
      ),
    ).toContain('border-radius: var(--pluma-radius-pill);');
    const video = blockOf(rules, `${DP} .bili-dyn-card-video`);
    expect(video).toContain(
      'background: color-mix(in srgb, var(--pluma-home-card-title) 4%, transparent);',
    );
    expect(video).toContain('border-radius: 14px;');
    expect(video).toContain('overflow: hidden;');
    expect(blockOf(rules, `${DP} .bili-dyn-card-video .bili-dyn-card-video__title`)).toContain(
      'font-weight: 600;',
    );
    const badge = blockOf(
      rules,
      `${DP} .bili-dyn-card-video .bili-dyn-card-video__badge,\n${DP} .bili-dyn-card-pgc .bili-dyn-card-pgc__tag`,
    );
    expect(badge).toContain('background: var(--pluma-home-badge-surface);');
    expect(badge).toContain('color: var(--pluma-home-badge-surface-fg);');
    const duration = blockOf(rules, `${DP} .bili-dyn-card-video .duration-time`);
    expect(duration).toContain('background: var(--pluma-home-badge-bg);');
    expect(duration).toContain('color: var(--pluma-home-badge-text);');
    expect(duration).toContain('font-variant-numeric: tabular-nums;');
    const pgc = blockOf(rules, `${DP} .bili-dyn-card-pgc`);
    expect(pgc).toContain('border-radius: 14px;');
    expect(pgc).toContain('overflow: hidden;');
  });

  it('其他内嵌卡：专栏 / 直播 / 通用 / 投稿 / 媒体列表 / 投票 / 音乐 / 直播预约统一内层浅底 14 圆角', () => {
    const rules = buildRules();
    const c = `${DP} .bili-dyn-item .bili-dyn-content`;
    for (const card of [
      '.bili-dyn-card-article',
      '.bili-dyn-card-live',
      '.bili-dyn-card-common',
      '.bili-dyn-card-medialist',
      '.bili-dyn-card-vote',
      '.bili-dyn-card-music',
    ]) {
      const block = blockOf(rules, `${c} ${card}`);
      expect(block).toContain(
        'background: color-mix(in srgb, var(--pluma-home-card-title) 4%, transparent);',
      );
      expect(block).toContain('border-radius: 14px;');
    }
    expect(blockOf(rules, `${c} .bili-dyn-card-article__title`)).toContain(
      'color: var(--pluma-home-card-title);',
    );
    expect(blockOf(rules, `${c} .bili-dyn-card-live__tag`)).toContain(
      'background: var(--pluma-home-badge-surface);',
    );
    expect(blockOf(rules, `${c} .bili-dyn-card-ugc__wrap`)).toContain('border-radius: 14px;');
    const reserveCard = blockOf(
      rules,
      `${c} .bili-dyn-card-reserve__card,\n${c} .bili-dyn-card-reserve__card.cover-style`,
    );
    expect(reserveCard).toContain('border-radius: 14px;');
    const reserveBtn = blockOf(rules, `${c} .bili-dyn-card-reserve__action button`);
    expect(reserveBtn).toContain('border-radius: var(--pluma-radius-pill);');
    expect(reserveBtn).toContain('background: var(--pluma-home-accent-soft);');
  });

  it('操作栏：发丝分隔线 + 软强调 hover；展开面板底部留白', () => {
    const rules = buildRules();
    const footer = blockOf(rules, `${DP} .bili-dyn-item .bili-dyn-item__footer`);
    expect(footer).toContain('height: 48px;');
    expect(footer).toContain('box-shadow: inset 0 1px 0 var(--pluma-home-card-border);');
    expect(
      blockOf(
        rules,
        `${DP} .bili-dyn-item .bili-dyn-action:not(.disabled):hover,\n${DP} .bili-dyn-item .bili-dyn-action:not(.disabled).active`,
      ),
    ).toContain('color: var(--pluma-home-accent-soft-text);');
    expect(blockOf(rules, `${DP} .bili-dyn-item .bili-dyn-item__panel`)).toContain(
      'padding: 0 0 12px;',
    );
  });

  it('右栏：banner 卡（16:9 比例封面）/ 广告卡壳 / 热搜卡（前缀压 inline 颜色 + 前 3 强调）', () => {
    const rules = buildRules();
    const banner = blockOf(rules, `${DP} .bili-dyn-banner`);
    expect(banner).toContain('padding: 4px;');
    expect(banner).toContain('background: var(--pluma-home-card-bg);');
    expect(blockOf(rules, `${DP} .bili-dyn-banner .bili-dyn-banner__img`)).toContain(
      'aspect-ratio: 318 / 160;',
    );
    const ads = blockOf(rules, `${DP} .bili-dyn-ads`);
    expect(ads).toContain('border-radius: var(--pluma-home-card-radius);');
    expect(ads).toContain('overflow: hidden;');
    const trend = blockOf(rules, `${DP} .bili-dyn-search-trendings`);
    expect(trend).toContain('background: var(--pluma-home-card-bg);');
    expect(blockOf(rules, `${DP} .bili-dyn-search-trendings .trending .prefix`)).toContain(
      'color: var(--pluma-home-card-meta) !important;',
    );
    expect(
      blockOf(rules, `${DP} .bili-dyn-search-trendings .trending:nth-child(-n + 3) .prefix`),
    ).toContain('color: var(--pluma-home-accent-fill-text) !important;');
    expect(blockOf(rules, `${DP} .bili-dyn-search-trendings .trending:hover`)).toContain(
      'background: var(--pluma-home-accent-soft);',
    );
  });

  it('悬浮「顶部」按钮：40×40 柔光玻璃（唯一页面级 blur）+ 软强调 hover', () => {
    const rules = buildRules();
    const sidebar = blockOf(rules, `${DP} .bili-dyn-sidebar`);
    expect(sidebar).toContain('right: 16px;');
    expect(sidebar).toContain('bottom: 24px;');
    expect(sidebar).toContain('transform: none;');
    const btn = blockOf(rules, `${DP} .bili-dyn-sidebar__btn`);
    expect(btn).toContain('border-radius: var(--pluma-radius-float);');
    expect(btn).toContain('background: var(--pluma-home-card-bg);');
    expect(btn).toContain('-webkit-backdrop-filter: var(--pluma-home-glass-filter);');
    expect(btn).toContain('backdrop-filter: var(--pluma-home-glass-filter);');
    expect(blockOf(rules, `${DP} .bili-dyn-sidebar__btn:hover`)).toContain(
      'background: var(--pluma-home-accent-soft);',
    );
  });
});

describe('动态首页美化：柔光玻璃克制 / 动效 / 回退 / !important', () => {
  it('页面级 backdrop-filter 只有悬浮「顶部」按钮（各 webkit + 标准各 1 处）', () => {
    const rules = buildRules();
    const blur = rules
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.startsWith('backdrop-filter:') && line !== 'backdrop-filter: none;');
    expect(blur).toEqual(['backdrop-filter: var(--pluma-home-glass-filter);']);
    const webkit = rules
      .split('\n')
      .map((line) => line.trim())
      .filter(
        (line) =>
          line.startsWith('-webkit-backdrop-filter:') && line !== '-webkit-backdrop-filter: none;',
      );
    expect(webkit).toEqual(['-webkit-backdrop-filter: var(--pluma-home-glass-filter);']);
  });

  it('hoverFx 开：动态卡 / banner hover 抬升 + 悬浮阴影；关：无 hover 块', () => {
    const on = buildRules({ hoverFx: true });
    expect(on).toContain(`${DP} .bili-dyn-list .bili-dyn-item:hover,\n`);
    expect(on).toContain(`${DP} .bili-dyn-banner:hover`);
    expect(on).toContain('transform: translateY(var(--pluma-home-hover-lift));');
    expect(on).toContain(
      'box-shadow: var(--pluma-home-card-edge), var(--pluma-home-hover-shadow);',
    );
    const off = buildRules({ hoverFx: false });
    expect(off).not.toContain(`${DP} .bili-dyn-list .bili-dyn-item:hover,\n`);
    expect(off).not.toContain('transform: translateY(var(--pluma-home-hover-lift));');
  });

  it('motion 开 / 关：关时多一条 transition-duration: 0s !important；含 tabs / 工具条 / 操作栏 / 悬浮按钮', () => {
    const on = buildRules({ motion: true });
    const off = buildRules({ motion: false });
    const count = (s: string): number =>
      s.split('\n').filter((line) => line.trim() === 'transition-duration: 0s !important;').length;
    expect(count(on)).toBe(1);
    expect(count(off)).toBe(2);
    for (const needle of [
      `${DP} .bili-dyn-publishing .bili-dyn-publishing__tools__item`,
      `${DP} .bili-dyn-list-tabs .bili-dyn-list-tabs__item`,
      `${DP} .bili-dyn-list .bili-dyn-item`,
      `${DP} .bili-dyn-list .bili-dyn-action`,
      `${DP} .bili-dyn-search-trendings .trending`,
      `${DP} .bili-dyn-sidebar__btn`,
    ]) {
      expect(off).toContain(needle);
    }
    expect(on).toContain('@media (prefers-reduced-motion: reduce)');
  });

  it('回退：reduced-transparency / 不支持 backdrop-filter → 卡片实色 + 关闭悬浮按钮 blur', () => {
    const rules = buildRules();
    expect(rules).toContain('@media (prefers-reduced-transparency: reduce)');
    expect(rules).toContain(
      '@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px)))',
    );
    expect(rules).toContain('--pluma-home-card-bg: var(--pluma-home-page-surface);');
    expect(rules).toContain(`${DP} .bili-dyn-sidebar__btn {\n    -webkit-backdrop-filter: none;`);
  });

  it('!important 白名单：仅隐藏原顶栏/背景层 / 热搜前缀颜色 / motion 归零', () => {
    const allowed = new Set([
      'display: none !important;',
      'color: var(--pluma-home-card-meta) !important;',
      'color: var(--pluma-home-accent-fill-text) !important;',
      'transition-duration: 0s !important;',
    ]);
    for (const line of buildRules({ motion: false })
      .split('\n')
      .filter((l) => l.includes('!important'))
      .map((l) => l.trim())) {
      expect(allowed.has(line), `白名单外的 !important：${line}`).toBe(true);
    }
  });

  it('ADR 0067：分类 tabs 用 border-box 与发布框 / 动态卡同宽，不向右突出 8px', () => {
    const rules = buildRules({ motion: false });
    expect(rules).toContain('.bili-dyn-list-tabs {\n  box-sizing: border-box;\n  width: 100%;');
  });
});
