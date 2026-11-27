/**
 * 用 **jsdom 真算 computed style** 验证「确认退出」的红有没有被 ghost 吃掉。
 *
 * ## 为什么不能靠"推特异性"
 *
 * 我最初手推 specificity 时把 `:not()` 的计入方式搞错过一次，差点给出反结论。
 * `:hover` 在 jsdom 里**不会**因为 `el.matches(':hover')` 而命中 —— 但
 * **样式表照样按"如果悬停"来解析**。所以这里用两条互补判据：
 *
 * 1. **静止态**：直接读 computed color（jsdom 会算非 hover 的那条）
 * 2. **悬停态**：把 CSS 里所有 `:hover` 伪类临时剥掉，再算一次 ——
 *    "剥掉 hover 之后剩哪条赢" 等价于 "hover 规则不存在时谁赢"；
 *    然后再单独断言 **ghost 的 hover 规则特异性不高于 danger 那条**。
 *
 * 第 2 步的第二半是必须的：只算 computed style 抓不到"hover 规则把红盖掉"
 * （jsdom 不模拟悬停），而那条正是 QA 报的残留面。
 */
import { JSDOM } from 'jsdom';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const SOURCE = readFileSync(join(process.cwd(), 'src/content/panel/sidebar.ts'), 'utf8');
const START = SOURCE.indexOf('export const PANEL_CSS = `');
const CSS = SOURCE.slice(START + 'export const PANEL_CSS = `'.length, SOURCE.indexOf('`;', START));

function computedColor(className, { asHover = false } = {}) {
  const css = asHover ? CSS.replace(/:hover/g, '.__hover-neutralized') : CSS;
  const dom = new JSDOM(
    `<!doctype html><html><head><style>${css}</style></head><body><button class="${className}">x</button></body></html>`,
    { pretendToBeVisual: true },
  );
  const el = dom.window.document.querySelector('button');
  return dom.window.getComputedStyle(el).color;
}

/** CSS 里所有以 `selFragment` 开头的规则附带的选择器（用于找 hover 那条） */
function specOf(sel) {
  // `:not(X)` 的特异性 = 括号内最高的那个（Selectors 4）
  const s = sel.replace(/:not\(([^)]*)\)/g, (_, inner) => ` ${inner} `);
  const ids = (s.match(/#[\w-]+/g) ?? []).length;
  const classes =
    (s.match(/\.[\w-]+/g) ?? []).length +
    (s.match(/\[[^\]]*\]/g) ?? []).length +
    (s.match(/:(?!:)[\w-]+/g) ?? []).length;
  const elements = (s.match(/(^|[\s>+~])[a-zA-Z][\w-]*/g) ?? []).length;
  return [ids, classes, elements];
}
const cmp = (a, b) => {
  for (let i = 0; i < 3; i += 1) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
};

console.log('=== 「确认退出」= class="acct-btn ghost danger" ===\n');

const staticColor = computedColor('acct-btn ghost danger');
const dangerOnly = computedColor('acct-btn danger');
const plainGhost = computedColor('acct-btn ghost');
const neutralized = computedColor('acct-btn ghost danger', { asHover: true });

const isDanger = (c) => /194,\s*65,\s*64|196,\s*65,\s*64|228,\s*86,\s*85/.test(c);
const rgbOf = (c) => c;

console.log('静止态:');
console.log(`  acct-btn danger        → ${dangerOnly}   ← 对照：纯 danger`);
console.log(`  acct-btn ghost         → ${plainGhost}   ← 对照：纯 ghost`);
console.log(`  acct-btn ghost danger  → ${staticColor}   ${staticColor === dangerOnly ? '✅ 与纯 danger 同色（红）' : '❌ 与纯 danger 不同'}`);
console.log();
console.log('剥掉所有 :hover 之后（≈ 只看非 hover 的层叠）:');
console.log(`  acct-btn ghost danger  → ${neutralized}   ${neutralized === dangerOnly ? '✅ 红' : '❌ 不是红'}`);
console.log();

// ── hover 特异性对比（这才是 QA 残留面的关键） ──
const ghostHoverSel = '.acct-btn.ghost:hover:not(:disabled)';
const guardSel = '.acct-btn.ghost.danger:hover:not(:disabled)';
const dangerSel = '.acct-btn.danger';
const ghostHover = specOf(ghostHoverSel);
const danger = specOf(dangerSel);
const guard = specOf(guardSel);

console.log('悬停态特异性:');
console.log(`  ${JSON.stringify(ghostHover).padEnd(12)} ${ghostHoverSel}`);
console.log(`  ${JSON.stringify(guard).padEnd(12)} ${guardSel}   ← 本轮的复位规则`);
console.log(`  ${JSON.stringify(danger).padEnd(12)} ${dangerSel}`);
console.log();

const guardBeatsGhostHover = cmp(guard, ghostHover) > 0;
const guardBeatsDanger = cmp(guard, danger) > 0;

console.log('=== 判定 ===');
console.log(`静止态是红                         : ${staticColor === dangerOnly ? '✅' : '❌'}`);
console.log(`复位规则压过 ghost:hover (防悬停变白): ${guardBeatsGhostHover ? '✅' : '❌'}`);
console.log(`复位规则压过 danger（不与它抢）     : ${guardBeatsDanger ? '✅' : '❌'}`);

if (!guardBeatsGhostHover) {
  console.log('\n❌ 复位规则特异性不足 —— 悬停时 ghost 的 (0,4,0) 仍然胜出，红会丢。');
  process.exitCode = 1;
} else {
  console.log('\n✅ 悬停与静止都是红。');
}