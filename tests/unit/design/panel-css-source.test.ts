// @vitest-environment node

/**
 * `PANEL_CSS` 的**源码卫生** —— 只读文本，**不 import `sidebar.ts`**。
 *
 * ## 为什么这个文件必须独立存在
 *
 * `PANEL_CSS` 是一个模板字符串。在它的注释里写一个 Markdown 反引号，
 * 字符串就被提前截断：后面的 CSS 变成 JS 表达式，模块**加载失败**。
 *
 * 2026-11-16 的 UI 改版里，同一个坑踩了**三次**。而前两次的守卫写在
 * `ui-class-contract.test.ts` 里 —— 那个文件 `import { PANEL_CSS }`，
 * 于是断掉时它自己也是"0 test"，报错信息指向 `pane is not defined`
 * 而不是"你这儿多了一个反引号"。
 *
 * **守卫不能与被守卫的东西同生共死。** 所以这里只做一件事：
 * 用 `readFileSync` 读文本，不解析、不导入。文件坏成什么样它都能跑。
 *
 * ## 2026-11-21：从「只守 sidebar.ts」扩成**扫全部 CSS 模板**
 *
 * 第四次踩同一个坑时（`src/content/isolated/badge.ts` 的 `BADGE_CSS`），
 * 我才意识到这不是"PANEL_CSS 的坑"，而是**「TS 文件里写 CSS 模板」这个形状的坑** ——
 * 只要有人往任何一份 CSS 模板的注释里写一个 Markdown 反引号，就会重演。
 *
 * 所以判据从"硬编码 sidebar.ts"改成**按形状发现**：扫 `src/` 下所有 `.ts`，
 * 找出每一个 `<标识符> = \`` 开头的模板，逐个检查区间内的反引号数量。
 * 新增一份 CSS 模板自动被覆盖，不需要记得来这个文件登记。
 */

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

const SOURCE = readFileSync(join(process.cwd(), 'src/content/panel/sidebar.ts'), 'utf8');

/**
 * 已知的 CSS 模板所在文件 —— **只为给出更好的失败信息**，不是判据的一部分。
 *
 * ⚠️ 判据（下面 `discoverCssTemplates`）是**动态发现**的：新增文件不用来这里登记。
 * 这张表只用来在报告里把"哪个文件"说得更准，以及断言"至少覆盖到这两个已知的"。
 */
const KNOWN_CSS_TEMPLATE_FILES = [
  'src/content/panel/sidebar.ts', // PANEL_CSS
  'src/content/isolated/badge.ts', // BADGE_CSS
] as const;

/** 取 PANEL_CSS 模板字符串的正文（含开头的那个反引号） */
function panelCssBody(): string {
  const start = SOURCE.indexOf('export const PANEL_CSS = `');
  expect(start).toBeGreaterThan(-1);
  const end = SOURCE.indexOf('`;', start);
  expect(end).toBeGreaterThan(start);
  return SOURCE.slice(start, end);
}

/**
 * 扫一个 TS 文件里所有 `X = \`` 形式的模板字符串，返回它们的反引号计数与行号。
 *
 * ## 为什么不用正则配平
 *
 * 模板字符串可以嵌套 `${...}`，里面还能再套模板 —— 正则做不了这件事。
 * 但**CSS 模板的特征极强**：整个字符串里除了开头和结尾，一个反引号都不该有。
 * 所以我们不需要真正解析，只需要"从头数到结尾，看总数是不是 2"。
 *
 * 结尾的判据用 `\`;`（反引号加分号）而不是"下一个反引号" —— 因为一旦中间
 * 混进了一个游离反引号，"下一个反引号"正是**那个错的**，拿它当结尾会把
 * 错误藏起来（还会把计数凑成 2）。这是这个检测能有效的前提。
 */
function scanTemplates(file: string): Array<{ startLine: number; ticks: number; closed: boolean }> {
  const text = readFileSync(join(process.cwd(), file), 'utf8');
  const lines = text.split('\n');
  const out: Array<{ startLine: number; ticks: number; closed: boolean }> = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    // 模板开头：`const X = \`` / `export const X = \`` / `let X = \``
    if (!/(?:const|let|var)\s+[A-Za-z_$][\w$]*\s*=\s*`\s*$/.test(line)) continue;

    /**
     * ⚠️ `startLine` 必须在**这里**就存下来，不能放到循环末尾用 `i + 1`。
     *
     * 下面命中闭合行时会把 `i` 改写成 `k`（跳过整个模板，免得把内容当成新模板），
     * 于是循环末尾的 `i + 1` 是**闭合行的行号**。2026-11-21 QA 抓到过这个 bug：
     * 失败信息指向 `badge.ts` 的第 419 行（`\`;` 那一行），而真正的模板从 347 行开始
     * —— 报错指着一个空行，不指向人多看的那段注释，等于把最有用的信息丢掉了。
     */
    const startLine = i + 1;
    let ticks = 1; // 开头那一个
    let closed = false;
    for (let k = i + 1; k < lines.length; k += 1) {
      const body = lines[k] ?? '';
      if (/^`;?\s*$/.test(body)) {
        ticks += 1;
        closed = true;
        i = k; // 跳过整个模板，避免把内容里的东西当成新模板
        break;
      }
      ticks += (body.match(/`/g) ?? []).length;
    }
    out.push({ startLine, ticks, closed });
  }
  return out;
}

describe('PANEL_CSS 源码卫生', () => {
  it('模板里除了开头那一个反引号，不许再出现第二个', () => {
    const body = panelCssBody();
    const ticks = body.match(/`/g) ?? [];
    // 只有开头那个定界符。多一个 → 字符串被提前截断
    expect(ticks).toHaveLength(1);
  });

  /**
   * ★ 游离反引号：**逐行**找，并在失败时点名是第几行（2026-11-17，Lead 要求）。
   *
   * ## 为什么上面那条不够
   *
   * 上面那条只能回答"多了几个"，回答不了"在哪一行"。而 `tsc` 报的是
   * `TS1127 Invalid character`，位置指向**被截断之后**的语句 ——
   * 与真正写错的那行注释隔了几百行，实测踩了五次都是靠肉眼扫回来的。
   *
   * 这一条把判据换成**合法的结尾长什么样**：模板里只允许两种反引号 ——
   * 开头那个（在 `export const PANEL_CSS = ` 这一行），和**独占一行**的 `` `; ``。
   * 其余任何一行出现反引号，就是注释里写了 Markdown 记号。
   */
  it('★ 反引号只许出现在开头与行首的结尾（失败时点名行号）', () => {
    const lines = SOURCE.split('\n');
    const startLine = lines.findIndex((l) => l.startsWith('export const PANEL_CSS = `'));
    expect(startLine).toBeGreaterThan(-1);

    const offenders: string[] = [];
    let closed = false;
    for (let i = startLine + 1; i < lines.length; i += 1) {
      const line = lines[i] ?? '';
      // 合法的结尾：整行只有一个反引号加分号
      if (line === '`;') {
        closed = true;
        break;
      }
      if (line.includes('`')) offenders.push(`第 ${String(i + 1)} 行：${line.trim()}`);
    }

    expect(closed, '没找到行首的结尾 `;，模板字符串可能被截断了').toBe(true);
    expect(offenders, '模板字符串内部出现了游离反引号（注释里写了 Markdown 记号）').toEqual([]);
  });

  it('花括号是配平的（截断的另一半常表现为少一个 }）', () => {
    const body = panelCssBody();
    const open = (body.match(/{/g) ?? []).length;
    const close = (body.match(/}/g) ?? []).length;
    expect(open).toBe(close);
  });
});

/**
 * 把某个模板区间里**含游离反引号的行号**列出来，拼在失败信息后面。
 *
 * @param startLine 模板起始行（1-based，与编辑器一致）
 *
 * ## 为什么值得单独写一个函数
 *
 * 失败信息是给人看的。`反引号 6 个（应为 2）` 只说了"多了四个"，
 * 而真正要改的那行注释在哪，得另扫一遍才知道。这个函数就做那"另扫一遍"。
 *
 * ⚠️ 这里刻意**不做语法解析**：只要看到区间内某行有反引号，且该行不是
 * 行首的 `\`;` 结尾，就报出来。宁可多报一行（比如 `${...}` 里合法嵌套的
 * 情况会误报），也比漏报强 —— 因为一旦真出问题，多报的那一行是人一眼能排除的。
 */
function describeStrayTicks(file: string, startLine: number): string {
  const lines = readFileSync(join(process.cwd(), file), 'utf8').split('\n');
  const hits: string[] = [];
  // startLine 是 1-based；它自己那行是合法的开头，从下一行开始看
  for (let i = startLine; i < lines.length; i += 1) {
    const body = lines[i] ?? '';
    if (/^`;?\s*$/.test(body)) break; // 走到合法结尾，停
    if (body.includes('`')) hits.push(`  第 ${String(i + 1)} 行：${body.trim()}`);
  }
  return hits.length > 0 ? `\n${hits.join('\n')}` : '';
}

/**
 * ★ **全部** CSS 模板的反引号卫生（2026-11-21，第四次踩坑后扩的）
 * ## 为什么必须扩
 *
 * 上面那三条只认 `sidebar.ts` 的 `PANEL_CSS`（硬编码文件名）。第四次踩坑
 * 发生在 `src/content/isolated/badge.ts` 的 `BADGE_CSS` —— 一个**完全不同的文件**，
 * 上面三条全绿，`tsc` 却报了 8 条 `TS1005`。
 *
 * 根因不是"某个文件危险"，而是**「TS 里写 CSS 模板」这个形状危险**：
 * 只要有人往任何一份 CSS 模板的注释里写一个 Markdown 反引号，就会重演。
 *
 * 所以判据改成**按形状发现**（`scanTemplates`）：扫描到几个模板就检查几个，
 * 新增一份 CSS 模板自动被覆盖 —— 不需要有人记得来这里登记。
 */
describe('★ 全部 CSS 模板的反引号卫生（按形状发现，新增文件自动覆盖）', () => {
  it('至少扫到两个已知的 CSS 模板（防发现逻辑自己失效）', () => {
    /**
     * ⚠️ 这条断言守的是**检测器本身**。
     *
     * `scanTemplates` 靠 `const X = \`` 这个形状找模板。如果哪天有人把
     * `const PANEL_CSS = \`` 改成别的写法（比如先声后赋值），发现逻辑会
     * **静默返回空数组**，下面的循环一条都不跑 —— 全绿，但一个都没守住。
     *
     * 这正是本项目反复强调的「守卫失效时必须是红的」。所以这里显式断言
     * "至少发现了这两个已知的模板"。
     */
    for (const file of KNOWN_CSS_TEMPLATE_FILES) {
      const found = scanTemplates(file).filter((t) => t.ticks >= 2);
      expect(found.length, `${file} 里没扫到任何 CSS 模板 —— 发现逻辑失效了`).toBeGreaterThan(0);
    }
  });

  it('src/ 下每一个 CSS 模板内部都不许有游离反引号', () => {
    /**
     * 扫 `src/` 下所有 `.ts`。用 `readdirSync` 递归而不是硬编码列表 ——
     * 这样新加一个 `xxx-css.ts` 也自动进网。
     */
    const files: string[] = [];
    const walk = (dir: string): void => {
      for (const entry of readdirSync(join(process.cwd(), dir), { withFileTypes: true })) {
        const rel = `${dir}/${entry.name}`;
        if (entry.isDirectory()) walk(rel);
        else if (entry.name.endsWith('.ts')) files.push(rel);
      }
    };
    walk('src');

    const offenders: string[] = [];
    let templateCount = 0;
    for (const file of files) {
      for (const t of scanTemplates(file)) {
        templateCount += 1;
        /**
         * 合法的 CSS 模板恰有 **2** 个反引号：开头 + 行首结尾 `\`;`。
         * 多一个 = 注释里写了 Markdown 记号 → 字符串被提前截断。
         *
         * ## 为什么失败信息要同时给"多余几个"和"精确到行"
         *
         * 只给总数（`反引号 6 个`）等于把人扔回"肉眼扫 500 行" —— 那正是
         * `panel-css-source.test.ts` 第 108-113 行注释里记了五次的痛苦。
         * 所以这里再扫一遍区间，把**含游离反引号的具体行号**列出来。
         * 这一步不能省：`tsc` 报的 `TS1005` 指向被截断之后的语句，
         * 与真正写错的那行隔几百行，没有行号就只能靠猜。
         */
        if (t.ticks !== 2 || !t.closed) {
          offenders.push(
            `${file}:${String(t.startLine)} 起的模板有 ${String(t.ticks)} 个反引号（应为 2）` +
              describeStrayTicks(file, t.startLine),
          );
        }
      }
    }

    expect(templateCount, '整个 src/ 里一个模板都没扫到 —— 判据失效了').toBeGreaterThan(0);
    expect(offenders, 'CSS 模板内部出现了游离反引号（注释里写了 Markdown 记号）').toEqual([]);
  });
});
