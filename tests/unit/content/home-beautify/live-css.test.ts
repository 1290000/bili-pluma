/**
 * 直播播放页美化 CSS 生成单测（ADR 0065）。
 *
 * 覆盖：
 * - 复用首页规格：作用域 tokens / 根变量 / 断点 / 壁纸 + `.live-room-app` 表面；隐藏主题背景层；
 * - 顶栏胶囊：52px + 真实柔光玻璃 + 顶部 12px；左组高度压 52（logo / 小电视 / 导航与胶囊中心线对齐）；
 *   logo `::before` 改回文档流、小电视 `top: 0`；搜索框去 B站 浅灰底/边框，`search-bar-ctnr` 钉 100% 宽、
 *   输入框 / 清除 / 搜索钮位置；我要开播强调填充；Pluma 内联入口圆钮与状态；
 * - 播放器卡：圆角 / 白底用 ID + `!important` 压回 B站 皮肤规则；标题条 15/600 / 状态标签软强调 / 更多按钮；
 *   另一版标题条（`.live-profile`：主播名 / 关注按钮 / 快捷键提示）；视频渐隐层清掉；礼物栏玻璃底；
 * - 右侧栏：玻璃卡 + 三段透明（ID + `!important`）；旧版 / 新版（`.new` tabs + 榜单）房间观众条；
 *   弹幕文字令牌化 + 粉丝团气泡改软强调底 + 昵称 inline 颜色压回；输入框玻璃 pill；
 * - 「TA的动态」：标题条分段胶囊 + 复用 `buildDynamicFeedRules(FEED)` / 内嵌卡规则；
 * - 主播信息卡 / 右侧悬浮浮钮 / 页脚；
 * - 柔光玻璃克制：页面级只有顶栏胶囊与右侧悬浮浮钮 2 处 `backdrop-filter`；
 * - 硬约束：无 hex / rgb / hsl 字面量、无 `url(`、无 `:host` / `:root`、motion / hoverFx / 回退。
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { scopeTokensCss } from '../../../../src/content/home-beautify/css';
import { buildLiveBeautifyCss } from '../../../../src/content/home-beautify/live-css';
import { ROOT_ATTR } from '../../../../src/content/home-beautify/selectors';
import {
  HOME_BEAUTIFY_DEFAULTS,
  type HomeBeautifySettings,
} from '../../../../src/shared/types/home-beautify';

const TOKENS_CSS = readFileSync(join(process.cwd(), 'src/design/tokens.css'), 'utf8');
const SCOPED_TOKENS = scopeTokensCss(TOKENS_CSS);
const SCOPE = `html[${ROOT_ATTR}='on']`;
const L = `${SCOPE} .live-room-app`;
const HDR = `${L} .link-navbar`;
const FEED = `${L} .room-feed`;

function settings(overrides: Partial<HomeBeautifySettings> = {}): HomeBeautifySettings {
  return { ...HOME_BEAUTIFY_DEFAULTS, ...overrides };
}

function build(overrides: Partial<HomeBeautifySettings> = {}): string {
  return buildLiveBeautifyCss(settings(overrides), { tokensCss: TOKENS_CSS });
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

describe('直播播放页美化：作用域 / 结构', () => {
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

  it('壁纸 + .live-room-app 表面 + 隐藏主题背景层；原顶栏容器去白底阴影', () => {
    const rules = buildRules();
    expect(rules).toContain(`${SCOPE} body::before {`);
    expect(rules).toContain('background-image: var(--pluma-home-wallpaper-gradient);');
    expect(blockOf(rules, `${SCOPE} .link-navbar-ctnr`)).toContain(
      'background: transparent !important;',
    );
    expect(rules).toContain(`${L} #room-background-vm,\n${L} .room-bg {`);
    expect(blockOf(rules, `${L} .room-bg`)).toContain('display: none;');
  });
});

describe('直播播放页美化：顶栏胶囊', () => {
  it('胶囊：fixed top 12 / 52 高 / 圆角 float / 真实柔光玻璃；左组高度压到 52 对齐中心线', () => {
    const rules = buildRules();
    const nav = blockOf(rules, HDR);
    expect(nav).toContain('position: fixed;');
    expect(nav).toContain('top: 12px;');
    expect(nav).toContain('height: 52px;');
    expect(nav).toContain('display: flex;');
    expect(nav).toContain('align-items: center;');
    expect(nav).toContain('border-radius: var(--pluma-radius-float);');
    expect(nav).toContain('background: var(--pluma-home-card-bg);');
    expect(nav).toContain('-webkit-backdrop-filter: var(--pluma-home-glass-filter);');
    expect(nav).toContain(
      'box-shadow: var(--pluma-home-card-edge), var(--pluma-home-elevation-glow);',
    );
    expect(blockOf(rules, `${HDR} .flex-block,\n${HDR} .nav-items-ctnr`)).toContain(
      'height: 52px;',
    );
    // B站 给 `.link-navbar` 写了 min-width: 1100px → 窄窗口会横向溢出胶囊；压回 0
    expect(nav).toContain('min-width: 0;');
  });

  it('logo 与小电视对齐：logo ::before 改回文档流 + flex 居中；entry_logo top 0；tv-logo top 0', () => {
    const rules = buildRules();
    const logo = blockOf(rules, `${HDR} .live-logo::before`);
    expect(logo).toContain('position: static;');
    expect(logo).toContain('top: auto;');
    expect(logo).toContain('height: 26px;');
    expect(logo).toContain('height: 26px;');
    const entryLogo = blockOf(rules, `${HDR} .entry_logo`);
    expect(entryLogo).toContain('top: 0;');
    expect(entryLogo).toContain('height: 52px;');
    const title = blockOf(rules, `${HDR} .entry-title`);
    expect(title).toContain('display: inline-flex;');
    expect(title).toContain('align-items: center;');
    expect(blockOf(rules, `${HDR} .tv-logo`)).toContain('top: 0;');
    expect(blockOf(rules, `${HDR} .nav-logo span`)).toContain('font-size: 13px;');
  });

  it('导航项：表格布局改 flex 居中 / 32 高 / 圆角 8 hover 软强调 / 间距 12；左组 padding-left 16', () => {
    const rules = buildRules();
    expect(blockOf(rules, `${HDR} #main-ctnr`)).toContain('padding-left: 16px;');
    const table = blockOf(
      rules,
      `${HDR} .nav-items-ctnr .dp-table,\n${HDR} .nav-items-ctnr .dp-table-cell`,
    );
    expect(table).toContain('display: flex;');
    expect(table).toContain('align-items: center;');
    const item = blockOf(rules, `${HDR} .nav-item`);
    expect(item).toContain('height: 32px;');
    expect(item).toContain('margin: 0;');
    expect(item).toContain('border-radius: 8px;');
    // 间距加在 `<a>` 包裹层上（`.nav-item` 是 `<a>` 的唯一子节点，`:last-child` 会命中全部 → 不能挂在它上面）
    expect(blockOf(rules, `${HDR} .nav-items-ctnr .dp-table-cell > a`)).toContain(
      'margin: 0 12px 0 0;',
    );
    expect(rules).not.toContain('.nav-item:last-child');
    expect(blockOf(rules, `${HDR} .nav-item .label`)).toContain(
      'color: var(--pluma-home-card-meta);',
    );
    expect(blockOf(rules, `${HDR} .nav-item:hover`)).toContain(
      'background: var(--pluma-home-accent-soft);',
    );
    // 「更多」是 `.flex-block` 的兄弟节点：同样 52 居中 + 令牌化
    expect(blockOf(rules, `${HDR} .showmore-link`)).toContain('height: 52px;');
    expect(blockOf(rules, `${HDR} .showmore-link .more-label-text`)).toContain('font-size: 13px;');
    // 回归：HDR 已含 `.link-navbar`，导航项 / 快捷项选择器不得再带前缀（否则永不命中）
    expect(rules).not.toContain('.link-navbar .link-navbar');
  });

  it('搜索框：block 100% 宽（不溢出）；清掉 B站 浅灰底/灰边；pill 34 高 + 发丝线 + focus 强调环', () => {
    const rules = buildRules();
    const search = `${L} .link-navbar .search-block`;
    expect(blockOf(rules, search)).toContain('top: 0;');
    const ctnr = blockOf(rules, `${search} .search-bar-ctnr`);
    expect(ctnr).toContain('display: block;');
    expect(ctnr).toContain('width: 100%;');
    expect(ctnr).toContain('min-width: 0;');
    const form = blockOf(rules, `${SCOPE} #nav-searchform`);
    expect(form).toContain('background: transparent;');
    expect(form).toContain('border: 0;');
    expect(form).toContain('width: 100%;');
    const bar = blockOf(rules, `${search} .search-bar`);
    expect(bar).toContain('width: 100%;');
    expect(bar).toContain('height: 34px;');
    expect(bar).toContain('border: 0;');
    expect(bar).toContain('border-radius: var(--pluma-radius-pill);');
    expect(bar).toContain('padding: 0 50px 0 12px;');
    expect(bar).toContain('box-shadow: inset 0 0 0 1px var(--pluma-line);');
    expect(blockOf(rules, `${search} .search-bar:focus-within`)).toContain(
      '0 0 0 2px var(--pluma-home-accent-fill);',
    );
    expect(blockOf(rules, `${search} .nav-search-content`)).toContain('flex: 1 1 0%;');
    expect(rules).toContain(
      `${search} .nav-search-clean {\n  top: 50%;\n  right: 34px;\n  transform: translateY(-50%);\n}`,
    );
    expect(blockOf(rules, `${search} .search-btn`)).toContain('border-radius: 50%;');
  });

  it('右侧：快捷项令牌化 / 我要开播强调胶囊 / Pluma 内联入口圆钮（开合 / 新版本 / hidden）', () => {
    const rules = buildRules();
    expect(blockOf(rules, `${HDR} .shortcut-item .text-label`)).toContain(
      'color: var(--pluma-home-card-meta);',
    );
    const start = blockOf(rules, `${HDR} .startlive-btn`);
    expect(start).toContain('border-radius: var(--pluma-radius-pill);');
    expect(start).toContain('background: var(--pluma-home-accent-fill) !important;');
    expect(start).toContain('color: var(--pluma-home-badge-surface) !important;');

    const entry = blockOf(rules, `${HDR} #pluma-live-entry`);
    expect(entry).toContain('width: 36px;');
    expect(entry).toContain('height: 36px;');
    expect(entry).toContain('border-radius: 50%;');
    expect(entry).toContain('background: var(--pluma-home-accent-soft);');
    expect(blockOf(rules, `${HDR} #pluma-live-entry:hover`)).toContain(
      'background: var(--pluma-home-accent-fill-text);',
    );
    expect(blockOf(rules, `${HDR} #pluma-live-entry[data-panel-open='true']`)).toContain(
      'color: var(--pluma-home-badge-surface);',
    );
    expect(
      blockOf(rules, `${HDR} #pluma-live-entry[data-panel-update='true'] .pluma-live-entry__dot`),
    ).toContain('display: block;');
    expect(blockOf(rules, `${HDR} #pluma-live-entry[hidden]`)).toContain(
      'display: none !important;',
    );
  });
});

describe('直播播放页美化：播放器卡 / 礼物栏 / 标题条', () => {
  it('播放器整卡与标题条：ID + !important 压回 B站 皮肤白底与圆角', () => {
    const rules = buildRules();
    const player = blockOf(rules, `${L} .player-ctnr,\n${SCOPE} #player-ctnr`);
    expect(player).toContain('border-radius: var(--pluma-home-card-radius) !important;');
    expect(player).toContain('background: var(--pluma-home-card-bg);');
    expect(player).toContain(
      'box-shadow: var(--pluma-home-card-edge), var(--pluma-home-elevation-glow);',
    );

    const info = blockOf(rules, `${SCOPE} #head-info-vm`);
    expect(info).toContain('background: var(--pluma-home-card-bg) !important;');
    expect(info).toContain(
      'border-radius: var(--pluma-home-card-radius) var(--pluma-home-card-radius) 0 0 !important;',
    );
    expect(blockOf(rules, `${SCOPE} #head-info-vm .title-text`)).toContain('font-weight: 600;');
    expect(blockOf(rules, `${SCOPE} #head-info-vm .status-tag`)).toContain(
      'background: var(--pluma-home-accent-soft);',
    );
    expect(blockOf(rules, `${SCOPE} #head-info-vm .more-entry`)).toContain(
      'color: var(--pluma-home-accent-soft-text) !important;',
    );
  });

  it('另一版标题条（主播资料）：主播名压回标题色；关注按钮强调填充胶囊；快捷键提示半透明', () => {
    const rules = buildRules();
    expect(blockOf(rules, `${SCOPE} #head-info-vm .live-profile .anchor-username`)).toContain(
      'color: var(--pluma-home-card-title) !important;',
    );
    const follow = blockOf(rules, `${SCOPE} #head-info-vm .not-yet-follow`);
    expect(follow).toContain('background: var(--pluma-home-accent-fill) !important;');
    expect(follow).toContain('color: var(--pluma-home-badge-surface) !important;');
    expect(follow).toContain('border-radius: var(--pluma-radius-pill);');
    const key = blockOf(rules, `${SCOPE} #head-info-vm .follow-key-prompt`);
    expect(key).toContain('color: var(--pluma-home-badge-surface);');
  });

  it('视频壳清掉白色渐隐层；礼物栏玻璃底 + 圆角压回；礼物文字令牌化', () => {
    const rules = buildRules();
    expect(
      blockOf(rules, `${L} .fullscreen-container-paddingbox,\n${L} .has-first-frame-bg`),
    ).toContain('background-image: none !important;');
    const gift = blockOf(rules, `${SCOPE} #gift-control-vm`);
    expect(gift).toContain('background: var(--pluma-home-card-bg) !important;');
    expect(gift).toContain(
      'border-radius: 0 0 var(--pluma-home-card-radius) var(--pluma-home-card-radius) !important;',
    );
    expect(blockOf(rules, `${SCOPE} #gift-control-vm .gift-label`)).toContain(
      'color: var(--pluma-home-card-title);',
    );
  });
});

describe('直播播放页美化：右侧栏（弹幕）', () => {
  it('侧栏合成玻璃卡 + 三段白底透明（ID + !important）', () => {
    const rules = buildRules();
    const aside = blockOf(rules, `${L} .aside-area,\n${SCOPE} #aside-area-vm`);
    expect(aside).toContain('border-radius: var(--pluma-home-card-radius);');
    expect(aside).toContain('background: var(--pluma-home-card-bg);');
    expect(aside).toContain(
      'box-shadow: var(--pluma-home-card-edge), var(--pluma-home-elevation-glow);',
    );
    expect(rules).toContain(
      `${SCOPE} #rank-list-vm,\n${SCOPE} #rank-list-ctnr-box,\n${SCOPE} #aside-area-vm .chat-history-panel,\n${SCOPE} #chat-history-list,\n${SCOPE} #chat-control-panel-vm,\n${SCOPE} #chat-control-panel-vm .control-panel-ctnr {\n  background: transparent !important;\n}`,
    );
  });

  it('房间观众条：旧版 31px 单胶囊 + 新版 `.new` 左对齐分段胶囊 + 三列榜单（名次 chip / 昵称 meta / 大航海令牌化）', () => {
    const rules = buildRules();
    const old = blockOf(rules, `${SCOPE} #rank-list-vm:not(.new) #rank-list-ctnr-box`);
    expect(old).toContain('height: 31px !important;');
    expect(old).toContain('align-items: center;');
    expect(old).toContain('justify-content: flex-start;');
    expect(blockOf(rules, `${SCOPE} #rank-list-vm:not(.new) .tab`)).toContain(
      'background: var(--pluma-home-accent-soft);',
    );

    // tabs：左对齐（B站 默认居中）+ 36 行高 + 26 pill
    const tabList = blockOf(rules, `${SCOPE} #rank-list-vm.new .tab-list`);
    expect(tabList).toContain('justify-content: flex-start;');
    expect(tabList).toContain('height: 36px;');
    expect(tabList).toContain('gap: 6px;');
    expect(blockOf(rules, `${SCOPE} #rank-list-vm.new .tab-item`)).toContain('height: 26px;');
    expect(blockOf(rules, `${SCOPE} #rank-list-vm.new .tab-item`)).toContain(
      'color: var(--pluma-home-card-meta) !important;',
    );
    expect(blockOf(rules, `${SCOPE} #rank-list-vm.new .tab-item.active`)).toContain(
      'background: var(--pluma-home-accent-soft);',
    );
    // 内容区 60 高（B站 min-height: 85px → 必须压 min-height，与 36 tabs 合计 96，去掉下方 21px 空白）
    const tabContent = blockOf(rules, `${SCOPE} #rank-list-vm.new .tab-content`);
    expect(tabContent).toContain('height: 60px;');
    expect(tabContent).toContain('min-height: 0;');
    // 榜单：三列等宽 / 头像 26 圆 / 名次位图换软强调数字 chip / 昵称截断
    expect(blockOf(rules, `${SCOPE} #rank-list-vm.new .top3`)).toContain('width: 100%;');
    expect(blockOf(rules, `${SCOPE} #rank-list-vm.new .top3-item`)).toContain('flex: 1 1 0;');
    expect(blockOf(rules, `${SCOPE} #rank-list-vm.new .top3-item`)).toContain('overflow: hidden;');
    expect(blockOf(rules, `${SCOPE} #rank-list-vm.new .top3-face`)).toContain('width: 26px;');
    expect(blockOf(rules, `${SCOPE} #rank-list-vm.new .top3-face`)).toContain(
      'border-radius: 50%;',
    );
    const chip = blockOf(rules, `${SCOPE} #rank-list-vm.new .top3-rank-icon`);
    expect(chip).toContain('background-image: none !important;');
    expect(chip).toContain('background-color: var(--pluma-home-accent-soft);');
    expect(
      blockOf(rules, `${SCOPE} #rank-list-vm.new .top3-item:nth-child(1) .top3-rank-icon::before`),
    ).toContain("content: '1';");
    expect(blockOf(rules, `${SCOPE} #rank-list-vm.new .top3-name`)).toContain(
      'color: var(--pluma-home-card-meta) !important;',
    );
    expect(blockOf(rules, `${SCOPE} #rank-list-vm.new .top3-name`)).toContain('max-width: 62px;');
    // 大航海 tab：白字昵称压回 meta + 名次位图换软强调数字 chip（::before 写 1/2/3）+ 三列等宽
    expect(blockOf(rules, `${SCOPE} #rank-list-vm.new .guard-rank-cntr .uname a`)).toContain(
      'color: var(--pluma-home-card-meta) !important;',
    );
    const guardRank = blockOf(rules, `${SCOPE} #rank-list-vm.new .guard-rank-cntr .rank`);
    expect(guardRank).toContain('background-image: none !important;');
    expect(guardRank).toContain('background-color: var(--pluma-home-accent-soft);');
    expect(blockOf(rules, `${SCOPE} #rank-list-vm.new .guard-rank-cntr .rank-1::before`)).toContain(
      "content: '1';",
    );
    expect(blockOf(rules, `${SCOPE} #rank-list-vm.new .guard-rank-cntr .item`)).toContain(
      'flex: 1 1 0;',
    );
  });

  it('弹幕：文字 / 昵称令牌化；粉丝团气泡改软强调底 + 10 圆角（去位图描边）', () => {
    const rules = buildRules();
    expect(blockOf(rules, `${SCOPE} #aside-area-vm .chat-item`)).toContain('font-size: 13px;');
    expect(blockOf(rules, `${SCOPE} #aside-area-vm .chat-item .user-name`)).toContain(
      'color: var(--pluma-home-card-meta) !important;',
    );
    expect(rules).toContain(
      `${SCOPE} #aside-area-vm .chat-item .danmaku-item-right,\n${SCOPE} #aside-area-vm .chat-item .open-menu {\n  color: var(--pluma-home-card-title) !important;`,
    );
    const bubble = blockOf(rules, `${SCOPE} #aside-area-vm .chat-item.has-bubble`);
    expect(bubble).toContain('border-image: none !important;');
    expect(bubble).toContain('border-radius: 10px;');
    expect(bubble).toContain(
      'background-color: color-mix(in srgb, var(--pluma-home-accent-fill) 10%, transparent) !important;',
    );
    expect(blockOf(rules, `${SCOPE} #aside-area-vm .room-entry-card`)).toContain(
      'background: color-mix(in srgb, var(--pluma-home-card-title) 4%, transparent);',
    );
  });

  it('弹幕输入面板：页表面 12 圆角 + 发丝线；输入文字标题色', () => {
    const rules = buildRules();
    expect(blockOf(rules, `${SCOPE} #chat-control-panel-vm .chat-input-ctnr`)).toContain(
      'background: var(--pluma-home-page-surface);',
    );
    expect(blockOf(rules, `${SCOPE} #chat-control-panel-vm .chat-input-ctnr`)).toContain(
      'border-radius: 12px;',
    );
    expect(blockOf(rules, `${SCOPE} #chat-control-panel-vm .chat-input`)).toContain(
      'color: var(--pluma-home-card-title);',
    );
  });
});

describe('直播播放页美化：TA的动态 / 主播信息卡 / 悬浮钮 / 页脚', () => {
  it('TA的动态：外层透明；标题条 48 胶囊 + 分段胶囊；复用动态首页动态流规则', () => {
    const rules = buildRules();
    const feed = blockOf(rules, FEED);
    expect(feed).toContain('background: transparent;');
    expect(feed).toContain('box-shadow: none;');
    const tabs = blockOf(rules, `${FEED} .new-tabs`);
    expect(tabs).toContain('height: 48px;');
    expect(tabs).toContain('border-radius: var(--pluma-radius-float);');
    expect(tabs).toContain('background: var(--pluma-home-card-bg);');
    expect(rules).toContain(
      `${FEED} .new-tabs .item.active,\n${FEED} .new-tabs .item:hover {\n  background: var(--pluma-home-accent-soft);`,
    );
    expect(blockOf(rules, `${FEED} .new-tabs .item span::after`)).toContain('display: none;');
    expect(blockOf(rules, `${FEED} .room-feed-content`)).toContain('margin-top: 60px;');
    // 动态流复用（scope = FEED）：玻璃卡 + 正文令牌化
    expect(blockOf(rules, `${FEED} .bili-dyn-item`)).toContain(
      'background: var(--pluma-home-card-bg);',
    );
    expect(blockOf(rules, `${FEED} .bili-dyn-item .bili-dyn-title__text`)).toContain(
      'color: var(--pluma-home-card-title);',
    );
  });

  it('主播信息卡：玻璃卡 + tabs 分段胶囊（隐藏粉色下划线）+ 空态提示', () => {
    const rules = buildRules();
    const detail = `${L} .room-detail-box`;
    expect(blockOf(rules, `${detail} .room-info-cntr`)).toContain(
      'box-shadow: var(--pluma-home-card-edge), var(--pluma-home-elevation-glow);',
    );
    expect(blockOf(rules, `${detail} .tabs-ctnr`)).toContain('display: flex;');
    expect(blockOf(rules, `${detail} .tabs-ctnr .tab-candidate`)).toContain('height: 30px;');
    expect(blockOf(rules, `${detail} .tabs-ctnr .tab-candidate.active`)).toContain(
      'background: var(--pluma-home-accent-soft);',
    );
    expect(blockOf(rules, `${detail} .tabs-ctnr .tab-candidate span::after`)).toContain(
      'display: none;',
    );
    expect(blockOf(rules, `${detail} .room-announce-empty .txt`)).toContain(
      'color: var(--pluma-home-card-meta);',
    );
  });

  it('右侧悬浮钮：44×48 柔光玻璃 + inline 文字色压回；页脚透明 + 内容 1301 居中', () => {
    const rules = buildRules();
    const side = `${L} .side-bar-cntr`;
    expect(blockOf(rules, side)).toContain('background: transparent;');
    const btn = blockOf(rules, `${side} .side-bar-btn`);
    expect(btn).toContain('width: 44px;');
    expect(btn).toContain('height: 48px;');
    expect(btn).toContain('border-radius: var(--pluma-radius-float);');
    expect(btn).toContain('-webkit-backdrop-filter: var(--pluma-home-glass-filter);');
    expect(blockOf(rules, `${side} .side-bar-btn .size-bar-text`)).toContain(
      'color: var(--pluma-home-card-meta) !important;',
    );

    const footer = `${SCOPE} .live-room-app .link-footer`;
    expect(blockOf(rules, footer)).toContain('background: transparent !important;');
    expect(blockOf(rules, `${footer} .footer-content`)).toContain('max-width: 1301px;');
  });
});

describe('直播播放页美化：柔光玻璃克制 / 动效 / 回退', () => {
  it('页面级 backdrop-filter 只给顶栏胶囊与右侧悬浮浮钮 2 处', () => {
    const rules = buildRules();
    const uses = rules.match(/-webkit-backdrop-filter: var\(--pluma-home-glass-filter\);/g);
    expect(uses).toHaveLength(2);
    expect(blockOf(rules, HDR)).toContain(
      '-webkit-backdrop-filter: var(--pluma-home-glass-filter);',
    );
    expect(blockOf(rules, `${L} .side-bar-cntr .side-bar-btn`)).toContain(
      '-webkit-backdrop-filter: var(--pluma-home-glass-filter);',
    );
    // 静态卡片 / 侧栏 / 主播卡 / 动态卡不铺 blur
    expect(blockOf(rules, `${L} .aside-area,\n${SCOPE} #aside-area-vm`)).not.toContain(
      'backdrop-filter',
    );
    expect(blockOf(rules, `${L} .player-ctnr,\n${SCOPE} #player-ctnr`)).not.toContain(
      'backdrop-filter',
    );
    expect(blockOf(rules, `${FEED} .bili-dyn-item`)).not.toContain('backdrop-filter');
  });

  it('hoverFx：动态卡悬浮抬升；关闭后不生成 hover 阴影', () => {
    const on = buildRules();
    const hover = `${FEED} .bili-dyn-item:hover`;
    expect(on).toContain(hover);
    const start = on.indexOf(hover);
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
    expect(off).toContain(`${HDR} #pluma-live-entry`);
    expect(off).toContain('transition-duration: 0s !important;');
    expect(off).toContain('@media (prefers-reduced-motion: reduce)');
    const on = buildRules();
    expect(on).toContain('--pluma-home-motion-duration: 0s;');
  });

  it('回退：reduced-transparency / 不支持 blur → 卡片改实色页表面 + 关闭胶囊与浮钮 blur', () => {
    const rules = buildRules();
    expect(rules).toContain('@media (prefers-reduced-transparency: reduce)');
    expect(rules).toContain(
      '@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px)))',
    );
    expect(rules).toContain('--pluma-home-card-bg: var(--pluma-home-page-surface);');
    expect(rules).toContain('-webkit-backdrop-filter: none;');
    expect(rules).toContain('backdrop-filter: none;');
  });
});
