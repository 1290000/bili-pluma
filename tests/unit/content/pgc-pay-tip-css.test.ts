// @vitest-environment jsdom

/**
 * 番剧 / 国创页「本片是大会员专享内容」提示条的隐藏（2026-11-28，ADR 0047）。
 *
 * ## 这个文件守三件事
 *
 * 1. **选择器的作用面**：必须 `:has([class*="PromptBar_container"])` 把范围收窄，
 *    **不许**写成裸 `.bpx-player-toast-item` —— 那是通用 toast 容器，
 *    裸选择器会连「已切换清晰度」这类正常提示一起藏掉
 * 2. **注入闸门**：只有 `pgc` 页会被注入；video / home / festival / other 一律 0 个
 * 3. **幂等与可撤销**：重复调用仍只有 1 个 `<style>`；开关关掉要**真的移除**
 *
 * ## 为什么闸门要单独测（而不是只靠读入口代码）
 *
 * 判据写死在 WXT 入口里就只能靠人肉 review。而"视频页被误注入"这种事故
 * 恰好是**静默的**（页面只是少了个 toast，用户不会意识到）。所以把闸门抽成
 * `syncPgcPayTipFor()` 逐页类型断言。
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { beforeEach, describe, expect, it } from 'vitest';

import {
  PGC_PAY_TIP_CSS,
  PGC_PAY_TIP_STYLE_ID,
  ensurePgcPayTipStyle,
  removePgcPayTipStyle,
  syncPgcPayTipFor,
} from '../../../src/content/site-clean/pgc-pay-tip-css';

const styleCount = (): number => document.querySelectorAll(`#${PGC_PAY_TIP_STYLE_ID}`).length;

beforeEach(() => {
  document.head.innerHTML = '';
  document.body.innerHTML = '';
});

describe('★★★ 选择器：必须是"带付费提示条的那个 toast"，不是所有 toast', () => {
  it('★★★ 含前缀通配 `[class*="PromptBar_container"]`', () => {
    expect(PGC_PAY_TIP_CSS).toContain('[class*="PromptBar_container"]');
  });

  it('★★★ **不含**裸 `.bpx-player-toast-item {`（防误伤正常 toast）', () => {
    /**
     * 反例：把选择器换成裸 `.bpx-player-toast-item { display:none }` → 本条必红。
     *
     * 为什么这是硬约束：`.bpx-player-toast-item` 是**通用** toast 容器，
     * B站 也用它弹「已切换清晰度」「网络不佳」。
     */
    expect(PGC_PAY_TIP_CSS).not.toContain('.bpx-player-toast-item {');
  });

  it('★★ 用的是 `:has()` 收窄（而不是给子元素单独写规则）', () => {
    expect(PGC_PAY_TIP_CSS).toContain('.bpx-player-toast-item:has(');
  });

  it('★ 用 `!important`（B站 自己也会给这个容器写 display）', () => {
    expect(PGC_PAY_TIP_CSS).toContain('display: none !important');
  });
});

describe('★★★ 注入闸门：只有 pgc 页', () => {
  it('★★★ pgc + 开关开 → 注入 1 个 `<style>`', () => {
    syncPgcPayTipFor('pgc', true);
    expect(styleCount()).toBe(1);
  });

  it('★★★ pgc + 开关关 → 0 个', () => {
    syncPgcPayTipFor('pgc', false);
    expect(styleCount()).toBe(0);
  });

  it('★★★ video → 0 个（哪怕开关开着）', () => {
    /**
     * 反例：把闸门里的 `kind !== 'pgc'` 去掉（所有页都注入）→ 本条必红。
     * 事故形态是**静默**的：视频页也会少一个正常 toast，没人会发现。
     */
    syncPgcPayTipFor('video', true);
    expect(styleCount()).toBe(0);
  });

  it('★★★ festival（活动页）→ 0 个（用户只报了番剧 / 国创）', () => {
    syncPgcPayTipFor('festival' as never, true);
    expect(styleCount()).toBe(0);
  });

  it('★★ home / other → 0 个', () => {
    syncPgcPayTipFor('home', true);
    syncPgcPayTipFor('other', true);
    expect(styleCount()).toBe(0);
  });
});

describe('★★★ 幂等与可撤销', () => {
  it('★★★ 重复注入仍只有 1 个（不会每次 append）', () => {
    /**
     * 反例：把 `ensurePgcPayTipStyle` 的存在性判断去掉（每次 append）
     * → 本条必红（变成 N 个）。
     */
    syncPgcPayTipFor('pgc', true);
    syncPgcPayTipFor('pgc', true);
    ensurePgcPayTipStyle();
    ensurePgcPayTipStyle();
    expect(styleCount()).toBe(1);
  });

  it('★★★ 开关关掉 → **真的移除**（不是只停注入）', () => {
    /**
     * 用户关掉开关 = 改变主意，页面必须立刻恢复原样，不能等刷新。
     * 这条通路与既有净化开关一致（`content-home` 的 `storage.onChanged`）。
     */
    syncPgcPayTipFor('pgc', true);
    expect(styleCount()).toBe(1);

    syncPgcPayTipFor('pgc', false);
    expect(styleCount()).toBe(0);
  });

  it('★★ 再打开 → 又回来（可反复切换）', () => {
    syncPgcPayTipFor('pgc', false);
    syncPgcPayTipFor('pgc', true);
    syncPgcPayTipFor('pgc', false);
    syncPgcPayTipFor('pgc', true);
    expect(styleCount()).toBe(1);
  });

  it('★ `removePgcPayTipStyle()` 在没注入过时是安全的（不抛）', () => {
    expect(() => {
      removePgcPayTipStyle();
    }).not.toThrow();
    expect(styleCount()).toBe(0);
  });

  it('★ 注入的样式体就是那一条规则（没有塞别的东西）', () => {
    ensurePgcPayTipStyle();
    const el = document.getElementById(PGC_PAY_TIP_STYLE_ID);
    expect(el?.textContent).toBe(PGC_PAY_TIP_CSS);
  });
});

/**
 * ## 入口接线（源码断言）
 *
 * `entrypoints/content-home.content.ts` 是 WXT 入口 —— **import 即有副作用**
 * （会执行 `defineContentScript()` 并依赖 `chrome.*`），所以只能读源码断言。
 * 这组守的是"闸门真的接上了、且在整套净化之前 return"，
 * 纯函数本身的正确性由上面那些行为用例负责。
 */
describe('★★★ 入口接线：闸门接上且早退', () => {
  const SOURCE = readFileSync(
    resolve(process.cwd(), 'entrypoints/content-home.content.ts'),
    'utf8',
  );

  it('★★★ 页面类型判据走 `parsePlayPage()`，不手写 bangumi 正则', () => {
    expect(SOURCE).toContain("parsePlayPage(url)?.kind === 'pgc'");
    // 不许**用代码**手写番剧路径判据（`startsWith('/bangumi…')` 那种形状）。
    // 注释里提到该路径是允许的（文件头讲边界时会写），所以只查代码形状。
    expect(SOURCE).not.toContain("startsWith('/bangumi");
  });

  it('★★★ 调的是闸门 `syncPgcPayTipFor(kind, …)`（不是直接注入）', () => {
    expect(SOURCE).toContain('syncPgcPayTipFor(kind, prefs.options.adEnabled)');
  });

  it("★★★ `kind === 'pgc'` 分支在 `ensureAdStyle()` **之前**，且分支内 return", () => {
    /**
     * ⚠️ 顺序是硬约束：`ensureAdStyle()` / `applyAdClean()` / `installAdObserver()`
     * 三者任何一个在 pgc 上跑，就等于把整套净化搬到了番剧页（ADR 0047 明确不做）。
     */
    const pgcAt = SOURCE.indexOf("if (kind === 'pgc') {");
    const ensureAt = SOURCE.indexOf('ensureAdStyle();');
    const observerAt = SOURCE.indexOf('installAdObserver(document');
    expect(pgcAt).toBeGreaterThan(-1);
    expect(ensureAt).toBeGreaterThan(pgcAt);
    expect(observerAt).toBeGreaterThan(pgcAt);

    // 分支内必须 return（否则会继续往下走整套净化）
    const branch = SOURCE.slice(pgcAt, ensureAt);
    expect(branch).toContain('return;');
  });

  it('★★ 整套净化各只有一处调用（没被复制到 pgc 分支里）', () => {
    const count = (needle: string): number => SOURCE.split(needle).length - 1;
    // 首屏 + 动态页分支（只注入样式，不跑扫描/观察器）；pgc 分支仍为 0
    expect(count('ensureAdStyle();')).toBe(2);
    expect(count('applyAdClean(prefs.options, document);')).toBe(2); // 首屏 + onChanged
    expect(count('installAdObserver(document')).toBe(1);
  });
});
