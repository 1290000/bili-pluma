// @vitest-environment node

/**
 * 角标「未接管」态的**视觉**判据（2026-11-27，ADR 0046 §四）。
 *
 * ## 为什么这个文件只能读源码，不能渲染
 *
 * `badge.ts` 的宿主是 `attachShadow({ mode: 'closed' })` —— **外部拿不到
 * `shadowRoot`**（这正是它防页面脚本篡改的手段）。于是：
 *
 * | 想断言的东西 | 能不能测 |
 * | --- | --- |
 * | `buildBadge()` 给的 `idle` 值 | ✅ 纯函数，`badge-content.test.ts` 覆盖 |
 * | `.badge` 上那个类**加没加** | ❌ 闭模式 shadow 里，取不到 |
 * | `.badge.idle .dot` 的**颜色** | ❌ 同上（`getComputedStyle` 也拿不到） |
 *
 * 第一版没写这个文件，做反例验证时才发现：**把 `.dot` 的中性色整段删掉，
 * 全仓 3310 条测试一条都不红**（测试文件 177 个全绿）。
 * 也就是说那条判据当时**零承重** —— 删了它没人管。
 *
 * ## 判据为什么是"读源码文本"
 *
 * 与 `tests/unit/design/panel-css-source.test.ts` 同一手法：**不 import 被守卫的文件**，
 * 用 `readFileSync` 读文本。好处是它不依赖 DOM、不依赖 shadow 模式，
 * 只要 CSS 还在就在守；坏处是它只查"写了什么"，查不了"渲染出来什么样"。
 *
 * 对一个"闭模式 shadow 里的一行颜色"来说，这是**唯一**能做到的守卫。
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

const SOURCE = readFileSync(join(process.cwd(), 'src/content/isolated/badge.ts'), 'utf8');

/** `BADGE_CSS` 模板的正文（含开头反引号） */
function badgeCss(): string {
  const start = SOURCE.indexOf('const BADGE_CSS = `');
  expect(start, '找不到 BADGE_CSS —— 它被改名或删掉了？').toBeGreaterThan(-1);
  const end = SOURCE.indexOf('`;', start);
  expect(end).toBeGreaterThan(start);
  return SOURCE.slice(start, end);
}

/**
 * 去掉 CSS 注释。
 *
 * ## ⚠️ 不做这一步，这个守卫就是假的（2026-11-27 反例验证当场踩到）
 *
 * 第一次做反例时我用的是"把规则注释掉"（`/* .badge.idle .dot { … } *\/`）——
 * 字符串里仍然含 `.badge.idle .dot`、仍含 `{ }` 与 `var(--pluma-`，
 * 于是**三条断言全绿**。
 *
 * 这与 `ui-class-contract.test.ts` 记过的那次事故同一个形状：
 * 注释里的示例代码被当成了真实定义。所以判据必须只看**剥掉注释后的 CSS**。
 */
function stripCssComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, ' ');
}

describe('★★ 未接管态的中性圆点', () => {
  it('★★★ `BADGE_CSS` 里有 `.badge.idle .dot` 这条规则（不含注释里的）', () => {
    /**
     * 反例（实测过）：把这条规则整段注掉 → **本条必红**，
     * 而在此之前没有任何测试会红（这就是本文件存在的理由）。
     */
    expect(stripCssComments(badgeCss())).toContain('.badge.idle .dot');
  });

  it('★★★ 颜色取 tokens 变量，不许写死十六进制', () => {
    /**
     * `AGENTS.md` §5.3 的另一面：颜色是**令牌**，不是字面量。
     * 写死 `#8a8f99` 会让深色主题下那个圆点变成一块亮斑。
     *
     * 判据：这条规则的声明体里必须出现 `var(--pluma-`，且**不许**出现 `#`.
     */
    const css = stripCssComments(badgeCss());
    const start = css.indexOf('.badge.idle .dot');
    expect(start, '规则不存在').toBeGreaterThan(-1);
    const open = css.indexOf('{', start);
    const close = css.indexOf('}', open);
    expect(open).toBeGreaterThan(start);
    expect(close).toBeGreaterThan(open);

    const body = css.slice(open + 1, close);
    expect(body).toContain('var(--pluma-');
    expect(body, `中性色写成了字面量：${body.trim()}`).not.toContain('#');
  });

  it('★★ `paintBadgeDom()` 每次绘制都同步 `.idle` 类（不是只在创建时设一次）', () => {
    /**
     * 接管/未接管会随总开关实时切换，而 `paintBadgeDom()` 是所有绘制的**唯一出口**
     * （点击展开、鼠标移开、每次 `renderBadge()` 都走它）。
     *
     * 反例：把 `classList.toggle('idle', content.idle)` 挪进"创建宿主"那段
     * → 后续切换不再更新类名，而**没有任何一条测试会红**（闭模式 shadow）。
     */
    expect(SOURCE).toContain(`classList.toggle('idle', content.idle)`);
  });
});
