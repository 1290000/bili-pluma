/**
 * 类名 ↔ CSS 交叉审计（v3，2026-11-20）。
 *
 * ## 为什么需要它
 *
 * 面板 CSS 是**一个巨大的模板字符串**（`src/content/panel/sidebar.ts` 的 `PANEL_CSS`），
 * 类名散落在 `tabs.ts` / `panel.ts` / `log-viewer.ts` / `diagnostics.ts`。
 * 写错类名，`tsc` 不报、`vitest` 不报、`verify` 不报 —— 界面静默少一块样式。
 *
 * 2026-11-20 的 BV/UI 审计于是抓到三条真缺口：
 *   - `.ghost`        次要按钮与主按钮视觉无差别（4 处调用）
 *   - `.acct-health`  凭据健康行与到期副标题同级（1 处）
 *   - `.diag-log-chunk` `messageChunks()` 的切分完全没生效（1 处）
 *
 * ## 前两版为什么错（都被真机/源码核实过）
 *
 * | 版本 | 缺陷 | 表现 |
 * | --- | --- | --- |
 * | v1 | 只看 `sidebar.ts` 一份 CSS，且不剥注释 | 误报 7 条：`orphan-hint.ts` 的 `.box/.txt/.btn` 定义在自己的 `<style>` 里；`acct-divider` 只在注释里 |
 * | v2 | 用 `replace()` 剥注释，**长度变了** → 偏移错位 | 误报 28 条：把 `el('div', \`a ${x}\`)` 里的片段当成类名 |
 *
 * v3 的两条修正：
 *   1. **剥注释时用等长空格覆盖**，偏移与行号完全不变（不需要任何"回推"）；
 *   2. 捕获到的候选必须**整串**匹配 `^-?[_a-zA-Z][_a-zA-Z0-9-]*$`，
 *      含 `$ { } ' " ` ` 的一律丢弃（那是模板插值的碎片）。
 *
 * ## 判据方向
 *
 * 只查「**用了、但没定义**」。反向（定义了但没用）是正常的：伪类、组合选择器、
 * 状态类、`:host` 之后的内容都会命中，查了全是噪音。
 *
 * 定义处扫**整个 `src/` + `entrypoints/`**（含内联 style 字符串），因为多个
 * shadow root 各有自己的 CSS；使用处只扫 `src/content/panel/*.ts`（面板 DOM 的唯一产地）。
 *
 * 用法：
 *   node poc/probe/bv-and-ui-audit/classaudit.mjs
 *
 * 退出码：发现疑似缺口 → 1；否则 0。
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const PANEL_DIR = 'src/content/panel';
const DEFINITION_ROOTS = ['src', 'entrypoints'];
const EXT = ['.ts', '.tsx', '.css'];

/** 合法类名（Tailwind 风格的 `-mt-2` 也放行） */
const VALID_CLASS = /^-?[_a-zA-Z][_a-zA-Z0-9-]*$/;

/**
 * 剥注释，**等长覆盖**：注释里的每个非换行字符替换成空格，换行保留。
 * 于是 `stripped.length === original.length`，所有偏移与行号都通用。
 */
function blankComments(src) {
  const out = src.split('');
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    const d = src[i + 1];
    if (c === '/' && d === '*') {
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
    if (c === '/' && d === '/') {
      let j = i;
      while (j < n && src[j] !== '\n') {
        out[j] = ' ';
        j += 1;
      }
      i = j;
      continue;
    }
    // 字符串字面量里的 `//` 不是注释 —— 跳过整串（含引号）
    if (c === "'" || c === '"' || c === '`') {
      let j = i + 1;
      while (j < n) {
        if (src[j] === '\\') {
          j += 2;
          continue;
        }
        if (src[j] === c) break;
        j += 1;
      }
      i = j + 1;
      continue;
    }
    i += 1;
  }
  return out.join('');
}

function walk(dir, out) {
  let names;
  try {
    names = readdirSync(dir);
  } catch {
    return out;
  }
  for (const name of names) {
    if (name === 'node_modules' || name.startsWith('.')) continue;
    const p = join(dir, name);
    let st;
    try {
      st = statSync(p);
    } catch {
      continue;
    }
    if (st.isDirectory()) walk(p, out);
    else if (EXT.some((e) => name.endsWith(e))) out.push(p);
  }
  return out;
}

function addDefined(text, into) {
  const re = /\.(-?[_a-zA-Z][_a-zA-Z0-9-]*)/g;
  let m;
  while ((m = re.exec(text)) !== null) into.add(m[1]);
}

function collectUsed(ts) {
  const clean = blankComments(ts);
  const out = new Map();
  const patterns = [
    /\bel\(\s*'[a-z]+'\s*,\s*'([^']*)'/g,
    /\bel\(\s*'[a-z]+'\s*,\s*`([^`]*)`/g,
    /\bclassName\s*=\s*'([^']*)'/g,
    /\bclassName\s*=\s*`([^`]*)`/g,
  ];
  for (const re of patterns) {
    let m;
    while ((m = re.exec(clean)) !== null) {
      const line = clean.slice(0, m.index).split('\n').length;
      for (const cls of m[1].split(/\s+/)) {
        if (!VALID_CLASS.test(cls)) continue; // 丢掉模板插值碎片
        if (!out.has(cls)) out.set(cls, new Set());
        out.get(cls).add(line);
      }
    }
  }
  return out;
}

// ── 定义 ──
const defined = new Set();
for (const root of DEFINITION_ROOTS) {
  for (const f of walk(root, [])) addDefined(blankComments(readFileSync(f, 'utf8')), defined);
}

// ── 使用 ──
const gaps = [];
for (const name of readdirSync(PANEL_DIR).filter((x) => x.endsWith('.ts'))) {
  const p = join(PANEL_DIR, name);
  if (!statSync(p).isFile()) continue;
  for (const [cls, lines] of collectUsed(readFileSync(p, 'utf8'))) {
    if (!defined.has(cls)) {
      gaps.push({ file: p, cls, lines: [...lines].sort((a, b) => a - b).join(',') });
    }
  }
}

if (gaps.length === 0) {
  console.log('✅ 没有发现「用了但没定义」的类名');
  process.exit(0);
}

gaps.sort((a, b) => a.cls.localeCompare(b.cls));
console.log(`⚠️  发现 ${String(gaps.length)} 处「用了、但全源码树里没有定义」的类名：\n`);
for (const g of gaps) console.log(`  .${g.cls.padEnd(20)} ${g.file}:${g.lines}`);
console.log('\n请人工判断：修饰类可能是有意无样式的占位（脚本判不出意图）。');
process.exit(1);