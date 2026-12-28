/**
 * 消息中心页美化 CSS 生成单测（ADR 0070）。
 *
 * 覆盖：
 * - 复用首页规格：作用域 tokens / 根变量 / 网格断点 / 壁纸 + `#app` 表面；
 * - 隐藏原顶栏宿主与背景层；
 * - 布局：1120 居中弹性两栏 + 176 导航；
 * - 侧栏 / 标题条 / 内容壳玻璃卡；
 * - 回复 / @ / 赞 `.interaction-item` 行；系统通知独立卡；设置页单选与屏蔽词；
 * - 私信页 CSS Modules 哈希类（属性前缀匹配）；
 * - 柔光玻璃克制：本页无任何 `backdrop-filter`；
 * - 硬约束：无 hex / rgb / hsl 字面量、无 `url(`、motion 关 / prefers-reduced-motion / 回退。
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { scopeTokensCss } from '../../../../src/content/home-beautify/css';
import { buildMessageBeautifyCss } from '../../../../src/content/home-beautify/message-css';
import { ROOT_ATTR } from '../../../../src/content/home-beautify/selectors';
import {
  HOME_BEAUTIFY_DEFAULTS,
  type HomeBeautifySettings,
} from '../../../../src/shared/types/home-beautify';

const TOKENS_CSS = readFileSync(join(process.cwd(), 'src/design/tokens.css'), 'utf8');
const SCOPED_TOKENS = scopeTokensCss(TOKENS_CSS);
const SCOPE = `html[${ROOT_ATTR}='on']`;
const APP = `${SCOPE} #app`;

function settings(overrides: Partial<HomeBeautifySettings> = {}): HomeBeautifySettings {
  return { ...HOME_BEAUTIFY_DEFAULTS, ...overrides };
}

function build(overrides: Partial<HomeBeautifySettings> = {}): string {
  return buildMessageBeautifyCss(settings(overrides), { tokensCss: TOKENS_CSS });
}

function buildRules(overrides: Partial<HomeBeautifySettings> = {}): string {
  return build(overrides).slice(SCOPED_TOKENS.length);
}

describe('消息中心页美化：作用域 / 结构', () => {
  it('以作用域 tokens 开头；无 hex / rgb / hsl / url( / :root / :host', () => {
    const css = build();
    const rules = buildRules();
    expect(css.startsWith(SCOPED_TOKENS)).toBe(true);
    expect(rules).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(rules).not.toMatch(/\brgba?\(/);
    expect(rules).not.toMatch(/\bhsla?\(/);
    expect(rules).not.toContain('url(');
    expect(rules).not.toContain(':root');
    expect(rules).not.toContain(':host');
  });

  it('隐藏原顶栏宿主与背景层；body 透明；复用共享壁纸与 #app 表面', () => {
    const rules = buildRules();
    expect(rules).toContain(`${SCOPE} #message-pc-header {\n  display: none;\n}`);
    expect(rules).toContain(`${SCOPE} .message-bgc,\n${SCOPE} .message-bg {\n  display: none;\n}`);
    expect(rules).toContain(`${SCOPE} #app {\n  padding-top: 76px;`);
    expect(rules).toContain('background-image: var(--pluma-home-wallpaper-gradient);');
  });

  it('柔光玻璃克制：本页不出现任何 backdrop-filter 声明（静态卡只 tint + 发丝边 + 柔光）', () => {
    const rules = buildRules();
    expect(rules).not.toMatch(/^\s*-?(webkit-)?backdrop-filter:/m);
  });
});

describe('消息中心页美化：布局 / 侧栏 / 标题条', () => {
  it('布局壳 1120 居中 + 20 gap + 176 侧栏', () => {
    const rules = buildRules();
    expect(rules).toContain(
      `${APP} .message-layout {\n  display: flex;\n  align-items: flex-start;\n  gap: 20px;\n  width: min(1120px, calc(100vw - 48px));`,
    );
    expect(rules).toContain('flex: 0 0 176px;');
    expect(rules).toContain(`${APP} .message-layout .message-main {`);
  });

  it('左侧导航：sticky 玻璃卡 + 40px 胶囊项 + 软强调选中态', () => {
    const rules = buildRules();
    expect(rules).toContain('position: sticky;\n  top: 84px;');
    expect(rules).toContain('background: var(--pluma-home-card-bg);');
    expect(rules).toContain(
      'box-shadow: var(--pluma-home-card-edge), var(--pluma-elevation-glow);',
    );
    expect(rules).toContain(
      `${APP} .message-layout .message-aside .message-sidebar .message-sidebar__item {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  height: 40px;`,
    );
    expect(rules).toContain('.is-active {\n  background: var(--pluma-home-accent-soft);');
  });

  it('主区标题条：52px 玻璃卡 + 18/600 标题', () => {
    const rules = buildRules();
    expect(rules).toContain(
      `${APP} .message-layout .message-main .message-header {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 12px;\n  width: 100%;\n  height: 52px;`,
    );
    expect(rules).toContain(
      '.message-header__title {\n  color: var(--pluma-home-card-title);\n  font-size: 18px;\n  font-weight: 600;',
    );
  });
});

describe('消息中心页美化：列表 / 系统通知 / 设置', () => {
  it('回复 / @ / 赞：交互行 16×20、hover 软强调、发丝分隔、强调色 UP 名、112×63 封面', () => {
    const rules = buildRules();
    expect(rules).toContain(
      `${APP} .message-layout .message-main .interaction-item {\n  display: flex;\n  align-items: flex-start;\n  gap: 14px;\n  margin: 0;\n  padding: 16px 20px;`,
    );
    expect(rules).toContain('border-bottom: 1px solid var(--pluma-line);');
    expect(rules).toContain(
      '.interaction-item:hover {\n  background: var(--pluma-home-accent-soft);',
    );
    expect(rules).toContain(
      '.interaction-item__uname {\n  color: var(--pluma-home-accent-soft-text);\n  font-size: 14px;\n  font-weight: 600;',
    );
    expect(rules).toContain(
      '.interaction-item__cover {\n  flex: 0 0 112px;\n  width: 112px;\n  height: 63px;',
    );
  });

  it('系统通知：每条独立玻璃卡 + 15/600 标题 + 12 时间', () => {
    const rules = buildRules();
    expect(rules).toContain(
      `${APP} .message-layout .message-main .system .notify-item {\n  margin: 0;\n  padding: 16px 20px;\n  border-radius: var(--pluma-radius-float);`,
    );
    expect(rules).toContain(
      '.notify-item__title {\n  color: var(--pluma-home-card-title);\n  font-size: 15px;\n  font-weight: 600;',
    );
    expect(rules).toContain(
      '.notify-item__time {\n  flex: 0 0 auto;\n  color: var(--pluma-home-card-meta);\n  font-size: 12px;',
    );
  });

  it('消息设置：独立卡 + 18px 令牌化单选 + 屏蔽词胶囊', () => {
    const rules = buildRules();
    expect(rules).toContain(
      `${APP} .message-layout .message-main .config .message-section {\n  margin: 0;\n  padding: 18px 20px;`,
    );
    expect(rules).toContain(
      '.m-radio__inner {\n  display: block;\n  width: 18px;\n  height: 18px;\n  border: 1.5px solid var(--pluma-line-strong);',
    );
    expect(rules).toContain(
      '.m-radio.checked .m-radio__inner {\n  border-color: var(--pluma-home-accent-fill);\n  background: radial-gradient(circle, var(--pluma-home-page-surface) 0 3.5px, var(--pluma-home-accent-fill) 4px 100%);',
    );
    expect(rules).toContain(
      '.message-section:not(:has(.config-section, .block-words, .block-words-add)) {',
    );
    expect(rules).toContain(
      '.block-words-add-entry {\n  display: inline-flex;\n  align-items: center;\n  gap: 4px;\n  height: 32px;',
    );
  });
});

describe('消息中心页美化：私信页（CSS Modules 哈希类）', () => {
  it('会话列表卡 + 聊天窗卡：属性前缀选择器 + 68px 会话行 + 气泡 + 发送胶囊', () => {
    const rules = buildRules();
    expect(rules).toContain('[class*="_IM_"] {');
    expect(rules).toContain('height: calc(100vh - 172px);');
    expect(rules).toContain('[class*="_Sidebar_"] {\n  flex: 0 0 260px;');
    expect(rules).toContain('[data-id^="contact_"] {');
    expect(rules).toContain('height: 68px;');
    expect(rules).toContain('[class*="_ChatContent_"] {');
    expect(rules).toContain('[class*="_MsgText__Content_"] {');
    expect(rules).toContain('[class*="_MessageSendBox__SendBtn_"] {');
    expect(rules).toContain('background: var(--pluma-home-accent-fill);');
  });

  it('聊天区使用 color-mix 浅强调底区分气泡', () => {
    const rules = buildRules();
    expect(rules).toContain(
      'background: color-mix(in srgb, var(--pluma-home-accent-soft) 42%, var(--pluma-home-page-surface));',
    );
  });

  it('修复：侧栏卡不溢出、图标不绝对定位；消息按列堆叠（时间居中）、头像小闪电标不被裁切', () => {
    const rules = buildRules();
    // 侧栏盒模型与图标复位（含清掉 B站 残留 translateY(-50%) 居中）
    expect(rules).toContain('box-sizing: border-box;\n  width: 100%;\n  position: sticky;');
    expect(rules).toContain(
      '.message-sidebar__item-icon {\n  position: static;\n  left: auto;\n  top: auto;\n  transform: none;',
    );
    expect(rules).toContain('[class*="_Msg__Avatar_"] .b-img,');
    // 消息列布局 + 时间居中 + 自己的消息右对齐
    expect(rules).toContain(
      '[class^="_Msg_"]:not([class*="_Msg__"]) {\n  display: flex;\n  flex-direction: column;',
    );
    expect(rules).toContain(
      '[class*="_MsgIsMe_"] [class*="_Msg__Wrap_"] {\n  flex-direction: row-reverse;',
    );
    expect(rules).toContain('[class*="_Msg__Time_"] {\n  width: 100%;\n  height: auto;');
    // 头像：仅主头像层圆角裁切，外层 overflow visible 保留小闪电标
    expect(rules).toContain('overflow: visible;');
    expect(rules).toContain(
      '.bili-avatar__layer.center {\n  border-radius: var(--pluma-radius-pill);\n  overflow: hidden;',
    );
    expect(rules).toContain('--bg1: var(--pluma-home-page-surface);');
  });
});

describe('消息中心页美化：动效 / 回退', () => {
  it('motion 关：过渡时长归零（!important）；prefers-reduced-motion 同', () => {
    const rules = buildRules({ motion: false });
    expect(rules).toContain('transition-duration: 0s !important;');
    expect(rules).toContain('@media (prefers-reduced-motion: reduce) {');
  });

  it('回退：减少透明 / 不支持 blur → 卡片改实色页表面', () => {
    const rules = buildRules();
    expect(rules).toContain('@media (prefers-reduced-transparency: reduce) {');
    expect(rules).toContain(
      '@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {',
    );
    expect(rules).toContain('--pluma-home-card-bg: var(--pluma-home-page-surface);');
  });
});

describe('消息中心页美化：hoverFx 覆盖（2026-12-27 审查补齐）', () => {
  it('系统通知独立卡 hover 抬升 + 阴影；hoverFx 关闭时整段不生成', () => {
    const on = buildRules({ hoverFx: true });
    expect(on).toContain(
      `${SCOPE} .notify-item:hover,\n${SCOPE} .notify-item:focus-within {\n  transform: translateY(var(--pluma-home-hover-lift));\n  box-shadow: var(--pluma-home-card-edge), var(--pluma-home-hover-shadow);`,
    );
    const off = buildRules({ hoverFx: false });
    expect(off).not.toContain(`${SCOPE} .notify-item:hover,`);
  });
});
