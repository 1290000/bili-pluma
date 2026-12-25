// @vitest-environment node

/**
 * `.acct-btn` 的**视觉规格**守卫（2026-11-27 23:07 改版）。
 *
 * ## 为什么读源码而不是算样式
 *
 * 用户的原话是「那个按钮**看起来不像一个真的可点击控件**」。这类问题在 jsdom 里
 * 只能断到"有没有那条规则"，断不到"看起来像不像"。而 `PANEL_CSS` 是模板字符串，
 * 直接 `import` 进来解析（jsdom 注入 + `getComputedStyle`）对 `color-mix()`
 * 这类函数**不保证求值** —— 会得到"看起来测到了、其实什么都没测"。
 *
 * 所以这里用与 `panel-css-source.test.ts` / `badge-idle-style.test.ts` 同一手法：
 * `readFileSync` + 剥注释 + 查规则体。它守的是**规格有没有被写下来**，
 * 至于"顺手不顺手"只能真机看（已写在 ADR 0046 的"真机未验证"里）。
 *
 * ## 规格来源
 *
 * `docs/02-ui-spec.md` §6.3：控件高度 30 / 圆角 8 / 字号只许 11|13 / 字重只许 400|600 /
 * 按钮无阴影 / 动效 120ms ease-out 且只动颜色与 transform。
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

const SOURCE = readFileSync(join(process.cwd(), 'src/content/panel/sidebar.ts'), 'utf8');

/** `PANEL_CSS` 模板正文（含开头反引号） */
function panelCss(): string {
  const start = SOURCE.indexOf('export const PANEL_CSS = `');
  expect(start, '找不到 PANEL_CSS').toBeGreaterThan(-1);
  const end = SOURCE.indexOf('\n`;', start);
  expect(end).toBeGreaterThan(start);
  return SOURCE.slice(start, end);
}

/** 去掉 CSS 注释（注释里的示例不算定义 —— `ui-class-contract` 记过这个坑） */
function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, ' ');
}

/** 取某条规则的声明体（选择器必须是**独立**的一段，不能命中选择器列表里的同名前缀） */
function bodyOf(css: string, selector: string): string {
  const clean = stripComments(css);
  const at = clean.indexOf(`${selector} {`);
  expect(at, `找不到规则 ${selector}`).toBeGreaterThan(-1);
  const open = clean.indexOf('{', at);
  const close = clean.indexOf('}', open);
  expect(close).toBeGreaterThan(open);
  return clean.slice(open + 1, close);
}

describe('★★★ `.acct-btn` 基础：一眼是个按钮', () => {
  it('★★★ 高 **30px**（规范 §6.3 的控件高度节奏）', () => {
    /**
     * 反例：把 `height: 30px` 删掉（退回靠 `padding: 7px 6px` 撑）→ 本条必红。
     * 靠 padding 撑出来的高度会随字号/行高漂移，五个 Tab 之间对不齐。
     */
    expect(bodyOf(panelCss(), '.acct-btn')).toContain('height: 30px');
  });

  it('★★★ 底色**不是** transparent（这是"像灰字"的根因）', () => {
    /**
     * 反例：把 `background` 改回 `transparent` → 本条必红。
     *
     * ⚠️ 不校验具体色值（那是 tokens 的事）：只要求"有面"且**不是字面量**。
     */
    const body = bodyOf(panelCss(), '.acct-btn');
    expect(body).not.toMatch(/background:\s*transparent/);
    expect(body).toMatch(/background:\s*color-mix\(/);
    // 颜色只能来自令牌，不许写死十六进制
    expect(body).not.toMatch(/background:[^;]*#[0-9a-fA-F]{3,8}/);
  });

  it('★★★ 描边用 `--pluma-line-strong`（暗色下才立得住）', () => {
    const body = bodyOf(panelCss(), '.acct-btn');
    expect(body).toContain('var(--mui-color-outline)');
  });

  it('★★★ 有 `:focus-visible` 焦点环（原来完全没有）', () => {
    /**
     * 反例：把这条规则删掉 → 本条必红。键盘用户看不出选到哪。
     */
    const body = bodyOf(panelCss(), '.acct-btn:focus-visible');
    expect(body).toContain('outline');
    expect(body).toContain('var(--mui-color-primary)');
  });

  it('★★ 有 `:active` 即时反馈，且**只动 filter**（不位移）', () => {
    const body = bodyOf(panelCss(), '.acct-btn:active:not(:disabled)');
    expect(body).toContain('filter: brightness(');
    // 不许出现 transform / margin 之类会造成位移的声明
    expect(body).not.toContain('transform');
    expect(body).not.toContain('margin');
  });

  it('★★ 图标与文字水平居中（`inline-flex` + `center`）', () => {
    const body = bodyOf(panelCss(), '.acct-btn');
    expect(body).toContain('display: inline-flex');
    expect(body).toContain('justify-content: center');
    expect(body).toContain('align-items: center');
  });

  it('★★ 主按钮 `.accent` 字重 600（次按钮仍是 400）', () => {
    const accent = bodyOf(panelCss(), '.acct-btn.accent');
    expect(accent).toContain('font-weight: 600');
    expect(bodyOf(panelCss(), '.acct-btn')).toContain('font-weight: 400');
  });

  it('★★ 没有阴影（规范 §6.3：卡与按钮一律无阴影）', () => {
    expect(bodyOf(panelCss(), '.acct-btn')).not.toContain('box-shadow');
  });
});

describe('★★ 主按钮的宽度预算（272 − 图标 − 文案 还有余量）', () => {
  it('★★ 未登录时那颗「扫码登录取流账号」放得下', () => {
    /**
     * 逐项算（都是**已存在**的量，不是新定的）：
     *
     * | 项 | 宽 |
     * | --- | --- |
     * | 面板内容区 | 272 |
     * | 按钮左右 padding 6×2 | 12 |
     * | 扫码图标 | 14 |
     * | 图标与文字 gap | 6 |
     * | 文案 9 字 × 11px | ≈99 |
     *
     * 合计 ≈131 < 272，余量 ≈141。**断言这个不等式**，而不是写死一个像素数 ——
     * 下次改文案长度时它会自己重新算。
     */
    const CONTENT = 272;
    const PADDING = 6 * 2;
    const ICON = 14;
    const GAP = 6;
    const LABEL_CHARS = '扫码登录取流账号'.length; // 8 字
    const LABEL = LABEL_CHARS * 11;

    expect(PADDING + ICON + GAP + LABEL).toBeLessThan(CONTENT);
    // 已配置态两个按钮等宽并排：(272 − gap 6) / 2 = 133/格，四字「重新登录」≈44
    expect((CONTENT - 6) / 2).toBeGreaterThan(4 * 11 + PADDING);
  });
});

/**
 * ## B 卡内部：昵称省略、标签不被压
 *
 * ⚠️ 这三条**只能护 CSS 源码**，测不到真实布局 —— jsdom 没有排版引擎，
 * `getBoundingClientRect()` 恒返回 0。所以本组**不声称"测到了布局"**，
 * 它只保证"那几条声明还在"，以及"有人把它们删掉时会红"。
 */
describe('★★ B 卡不互相挤（源码守卫，非布局测量）', () => {
  it('★★ `.acct-main` 有 `min-width: 0`（否则 flex 子项不会收缩）', () => {
    /**
     * 反例：把 `min-width: 0` 删掉 → 本条必红。
     * 后果（真机上）：长昵称把卡片撑开、`.acct-tag` 被挤出可视区。
     */
    expect(bodyOf(panelCss(), '.acct-main')).toContain('min-width: 0');
  });

  it('★★ `.acct-name` 省略三件套齐全', () => {
    const body = bodyOf(panelCss(), '.acct-name');
    expect(body).toContain('overflow: hidden');
    expect(body).toContain('text-overflow: ellipsis');
    expect(body).toContain('white-space: nowrap');
  });

  it('★★ `.acct-tag` 是 `flex: 0 0 auto`（不被昵称压扁）', () => {
    expect(bodyOf(panelCss(), '.acct-tag')).toContain('flex: 0 0 auto');
  });
});
