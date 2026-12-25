// @vitest-environment node

/**
 * `.acct-btn.ghost.danger` 的**层叠冲突**守卫 —— 两个状态类同时挂在同一个按钮上。
 *
 * ## 为什么需要独立文件
 *
 * `tabs.ts` 的「退出取流账号」按钮是这样变红的（`removeBtn`）：
 *
 * ```ts
 * const removeBtn = el('button', 'acct-btn ghost', '退出取流账号');
 * removeBtn.classList.add('danger');   // 点第一下确认时
 * ```
 *
 * 于是元素同时有 `ghost`（次要按钮：灰字、无边框）与 `danger`（危险操作：红字）——
 * 两个类各自都是 (0,2,0)，**同一个元素上打架**。
 *
 * 2026-11-20 QA 验收报了 P0：`.acct-btn.ghost` 排在 `.acct-btn.danger` 之后，
 * 静止态就变灰。那一处改成"ghost 在前"就解决了。但**留了一个没人查的面**：
 *
 * `.acct-btn.ghost:hover:not(:disabled)` 是 **(0,4,0)** —— `:not()` 里那个
 * `:disabled` 也算特异性。它比 `.acct-btn.danger` 的 (0,2,0) 高两档，
 * **顺序救不了特异性差距**：用户把鼠标停在「确认退出」上时，红字照样被 ghost 的
 * hover 盖成 `--pluma-text`。而"用户正把鼠标移到按钮上"恰恰是他**读这句话**、
 * 决定要不要点下去的时刻。
 *
 * ## 判据（两条都必须成立）
 *
 * 1. **静止态**：`acct-btn ghost danger` 的 computed color 必须等于纯 `acct-btn danger`
 * 2. **悬停态**：必须存在一条**同时命中 `.ghost.danger` 与 `:hover`** 的规则，
 *    且其特异性**高于** `.acct-btn.ghost:hover:not(:disabled)`
 *
 * 第 2 条不能用 computed style 判 —— jsdom 不模拟悬停，`:hover` 规则永远不生效。
 * 所以只能比特异性。这不是"退而求其次"：**层叠胜负就是由特异性+顺序决定的**，
 * 直接算它比"假装能模拟悬停"更诚实。
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';

const SOURCE = readFileSync(join(process.cwd(), 'src/content/panel/sidebar.ts'), 'utf8');
const START = SOURCE.indexOf('export const PANEL_CSS = `');
/** PANEL_CSS 正文（不含开头那个反引号） */
const CSS = SOURCE.slice(START + 'export const PANEL_CSS = `'.length, SOURCE.indexOf('`;', START));

/** 剥掉 CSS 注释（等长空格，保持偏移） —— 与 ui-class-contract 同一套判据 */
function blankCssComments(src: string): string {
  const out = src.split('');
  const n = src.length;
  let i = 0;
  while (i < n) {
    if (src[i] === '/' && src[i + 1] === '*') {
      let j = i + 2;
      while (j < n && !(src[j] === '*' && src[j + 1] === '/')) {
        if (src[j] !== '\n') out[j] = ' ';
        j += 1;
      }
      out[i] = ' ';
      out[i + 1] = ' ';
      if (j < n) {
        out[j] = ' ';
        out[j + 1] = ' ';
        j += 2;
      }
      i = j;
      continue;
    }
    i += 1;
  }
  return out.join('');
}

/** 抽出所有选择器（每段按顶层逗号拆开），跳过 at-rule 头 */
function selectorsOf(css: string): string[] {
  const clean = blankCssComments(css);
  const out: string[] = [];
  let depth = 0;
  let buf = '';
  for (const ch of clean) {
    if (ch === '{') {
      const sel = buf.trim();
      if (sel && !sel.startsWith('@')) {
        for (const part of sel.split(',')) {
          const t = part.trim();
          if (t) out.push(t);
        }
      }
      buf = '';
      depth += 1;
      continue;
    }
    if (ch === '}') {
      depth = Math.max(0, depth - 1);
      buf = '';
      continue;
    }
    if (depth === 0) buf += ch;
  }
  return out;
}

/**
 * 特异性三元组。`:not(X)` 按 Selectors 4 取 `X` 的特异性（这是本条的关键 ——
 * `:not(:disabled)` 贡献了整整一个类档，正因如此 ghost 的 hover 才 (0,4,0)）。
 */
function specificity(sel: string): [number, number, number] {
  const s = sel.replace(/:not\(([^)]*)\)/g, (_, inner: string) => ` ${inner} `);
  const ids = (s.match(/#[\w-]+/g) ?? []).length;
  const classes =
    (s.match(/\.[\w-]+/g) ?? []).length +
    (s.match(/\[[^\]]*\]/g) ?? []).length +
    (s.match(/:(?!:)[\w-]+/g) ?? []).length;
  const elements = (s.match(/(^|[\s>+~])[a-zA-Z][\w-]*/g) ?? []).length;
  return [ids, classes, elements];
}

/**
 * a 是否严格高于 b（字典序比较）。
 *
 * ⚠️ 用 `?? 0` 兜住 `noUncheckedIndexedAccess`：元组是定长 3，`i < 3` 保证不越界，
 * 但该编译选项不知道这条元组的长度，下标访问的类型仍是 `number | undefined`。
 */
function beats(a: [number, number, number], b: [number, number, number]): boolean {
  for (let i = 0; i < 3; i += 1) {
    const av = a[i] ?? 0;
    const bv = b[i] ?? 0;
    if (av !== bv) return av > bv;
  }
  return false;
}

const SELECTORS = selectorsOf(CSS);

/**
 * 抽出**某个选择器对应规则的声明体**（已剥注释）。
 *
 * ## 为什么需要这个（2026-11-21 实测的缺口）
 *
 * 上面两条用例只钉了 `color`：
 * - 用例 1 比 `color` 的 computed 值
 * - 用例 2 比选择器的**特异性**
 *
 * 但复位规则还写了 `border-color`，且**它绝不能写 `background`** ——
 * `.acct-btn.ghost:hover:not(:disabled)` 给悬停态铺了 `--pluma-accent-soft` 底，
 * 复位规则只该在它上面改字色。若谁"顺手"给复位规则补一句
 * `background: var(--pluma-danger)`，**红底红字 = 文字消失**，
 * 而 `color` 的 computed 值与特异性**都不会变** —— 两条用例全绿。
 *
 * 变异实测（`mutate-class-contract.mjs` 的 M6，2026-11-21）：
 * 往复位规则里插 `background: var(--pluma-danger);` → 上述两条用例
 * 🟢 **仍然全绿**，是一条真实的覆盖缺口。本用例就是它的守卫。
 *
 * ## 为什么按"选择器分组"取值而不是全文 grep
 *
 * `.acct-btn` 家族里 `.acct-btn:hover:not(:disabled)` 也写了 `background`，
 * `.panel-notice.danger` 也有 —— 全文 `grep background` 会把正常用法一起算进来。
 * 必须精确到"**这条规则的**声明体"。
 */
function declarationBodyOf(selector: string): string {
  const clean = blankCssComments(CSS);
  /**
   * 逐字符走一遍，找出 `selector {…}` 里那个 selector 对应的块。
   * 用同样的括号深度法而不是正则 —— 正则处理不了嵌套 at-rule，且
   * `[^}]*` 会在第一个 `}` 就停（而选择器列表里的逗号容易让人误判边界）。
   */
  let depth = 0;
  let head = '';
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (ch === '{') {
      if (depth === 0) {
        /** 到这里 head 是一整段选择器列表（可能含顶层逗号） */
        const parts = head
          .split(',')
          .map((t) => t.trim())
          .filter((t) => t.length > 0);
        if (parts.includes(selector)) {
          /** 从 `{` 之后到配对的 `}` 之前就是声明体 */
          let j = i + 1;
          let d = 1;
          while (j < clean.length && d > 0) {
            if (clean[j] === '{') d += 1;
            else if (clean[j] === '}') d -= 1;
            j += 1;
          }
          return clean.slice(i + 1, j - 1);
        }
      }
      depth += 1;
      head = '';
      continue;
    }
    if (ch === '}') {
      depth = Math.max(0, depth - 1);
      head = '';
      continue;
    }
    if (depth === 0) head += ch;
  }
  return '';
}

describe('「确认退出」的红不许被 .ghost 吃掉（.acct-btn.ghost.danger 层叠冲突）', () => {
  it('静止态：ghost + danger 同挂时必须是红（不是 ghost 的灰）', () => {
    const dom = new JSDOM(
      `<!doctype html><html><head><style>${CSS}</style></head><body><button class="acct-btn ghost danger">确认退出</button></body></html>`,
      { pretendToBeVisual: true },
    );
    const el = dom.window.document.querySelector('button');
    expect(el).not.toBeNull();

    const mixed = dom.window.getComputedStyle(el as Element).color;

    // 对照：单独 danger 的样子。两者必须一致 —— 否则就是某个 ghost 规则盖住了它
    const domOnly = new JSDOM(
      `<!doctype html><html><head><style>${CSS}</style></head><body><button class="acct-btn danger">确认退出</button></body></html>`,
      { pretendToBeVisual: true },
    );
    const onlyEl = domOnly.window.document.querySelector('button');
    const dangerOnly = domOnly.window.getComputedStyle(onlyEl as Element).color;

    expect(mixed, 'ghost+danger 的颜色与纯 danger 不同 —— 说明 ghost 的规则盖住了危险色').toBe(
      dangerOnly,
    );
  });

  it('★ 悬停态：必须有一条 .ghost.danger:hover 规则，且特异性高于 .ghost:hover', () => {
    /**
     * 反例（本测试要抓的就是它）：删掉 `sidebar.ts` 那条
     * `.acct-btn.ghost.danger:hover:not(:disabled) { … }` →
     * 悬停时 `.acct-btn.ghost:hover:not(:disabled)` (0,4,0) 胜出，红丢。
     */
    const ghostHoverSel = SELECTORS.find((s) => s === '.acct-btn.ghost:hover:not(:disabled)');
    expect(
      ghostHoverSel,
      '前提：ghost 的 hover 规则应该还在（改了就要一起改这条判据）',
    ).toBeDefined();

    /** 找所有"同时含 ghost、danger、hover"的规则 */
    const guards = SELECTORS.filter(
      (s) =>
        /\.acct-btn(?![-\w])/.test(s) &&
        /\.ghost(?![-\w])/.test(s) &&
        /\.danger(?![-\w])/.test(s) &&
        s.includes(':hover'),
    );

    expect(
      guards,
      '没有一条 .acct-btn.ghost.danger:hover 的规则 —— 悬停时红会被 ghost 的 hover 盖成灰',
    ).not.toHaveLength(0);

    const best = guards
      .map((s) => specificity(s))
      .reduce((acc, cur) => (beats(cur, acc) ? cur : acc));

    const ghostHoverSpec = specificity(ghostHoverSel as string);
    expect(
      beats(best, ghostHoverSpec),
      `防护规则特异性 ${JSON.stringify(best)} 必须高于 .ghost:hover 的 ${JSON.stringify(ghostHoverSpec)}`,
    ).toBe(true);
  });

  /**
   * 上面两条用例都**看不见** `background` —— 红底红字时 `color` 与特异性不变。
   * 这条把那个盲区补上。
   */
  it('★ 复位规则不许设 background（红底红字 = 文字消失）', () => {
    const body = declarationBodyOf('.acct-btn.ghost.danger');
    expect(body, '复位规则的声明体抽不到 —— 前提不成立，先看基线选择器是否改名').not.toBe('');

    /**
     * 为什么"不许"而不是"必须是某个值"：复位规则的职责只有**改字色/边框**
     * 去压过 ghost，底色交给 ghost 的 hover 自己决定（`--pluma-accent-soft`）。
     * 一旦它开始设底色，就等于把 `.acct-btn.ghost:hover` 的 hover 反馈也一并覆盖，
     * 而这层覆盖会**在所有 ghost+danger 场景下生效**（不止退出取流账号）。
     */
    expect(body, '复位规则里出现了 background —— 悬停时会变成红底红字（文字不可见）').not.toMatch(
      /background/i,
    );

    /** 正反面都要钉：它确实在做那两件事，否则"没有 background"可能是整条规则没生效 */
    expect(body, '复位规则必须设 border-color: var(--pluma-danger)').toMatch(
      /border-color:\s*var\(--mui-color-error-text\)/,
    );
    /**
     * ⚠️ **必须有左边界 `(?<![\w-])`**（2026-11-23，QA 独立发现）。
     *
     * 无左边界的 `color:\s*var\(--pluma-danger\)` **会匹配进 `border-color:` 里面**
     * —— 因为 `border-color: var(--pluma-danger)` 的后半段**就是** `color: var(--pluma-danger)`。
     *
     * 后果：上面那条 `border-color` 断言能把这句**一起喂饱**。于是有人删掉
     * `color:` 那一行时，两条断言都还绿 —— 而实际悬停文字会退回 ghost 的
     * `rgb(31,34,38)`，与未确认态完全同色 = **红字被吃掉**。
     *
     * 实测（删掉 color 行）：修前 4/4 全绿（漏抓）；修后第 3 条红。
     */
    expect(body, '复位规则必须设 color: var(--pluma-danger)').toMatch(
      /(?<![\w-])color:\s*var\(--mui-color-error-text\)/,
    );
  });

  it('★ 悬停态的那条复位规则也不许设 background', () => {
    /**
     * 复位规则是**一条规则、两个选择器**（基态 + `:hover:not(:disabled)`），
     * 共享同一个声明体。所以上一条已经覆盖了这个位置 —— 这条存在的意义是
     * **在将来有人把两个选择器拆成两条规则时**，仍然各自都被钉住。
     */
    const body = declarationBodyOf('.acct-btn.ghost.danger:hover:not(:disabled)');
    expect(body, '悬停态复位规则的声明体抽不到').not.toBe('');
    expect(body, '悬停态复位规则里出现了 background —— 红底红字').not.toMatch(/background/i);
  });
});
