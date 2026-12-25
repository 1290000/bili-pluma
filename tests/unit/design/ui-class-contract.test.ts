// @vitest-environment node

/**
 * 面板的**类名契约** + 令牌纯度（UI 改版 Stage 0 的交付物 ②）。
 *
 * ## 为什么需要这个文件
 *
 * 现在有 135 个测试文件，其中至少 9 个用 `querySelector('.row')`、`.acct-btn`、
 * `.sub-entry`、`.acct-row.playback .acct-sub` 这类**类名**定位元素。
 * 也就是说：**类名不是样式细节，是测试接口**。
 *
 * UI 改版（`docs/plans/2026-11-16-ui-redesign-plan.md`）会大改 `PANEL_CSS`，
 * 最容易发生的事故是"重命名一个类，DOM 与 CSS 一起改、看着没问题，
 * 但某个测试文件的 querySelector 悄悄匹配不到了"——
 * 那种失败往往表现为"断言 0 个元素"而不是报错，非常难看出来。
 *
 * 这个文件把契约收在一处：**改名必须来这里改，且改的时候必须给理由**。
 *
 * ## 为什么查 CSS 文本而不是查 DOM
 *
 * `panel-mount.test.ts` 的头注释写得很清楚：jsdom 没有布局，
 * **不测视觉**。而这里要守的恰恰不是视觉，是"这个名字还在不在"。
 * 直接读 `PANEL_CSS` 的文本，比构造一个完整 `PanelModel` 更稳、更快，
 * 也不会因为模型字段变化而连带失败。
 *
 * ⚠️ **它守不住的东西**：登记了但 DOM 里其实没人用（删了组件忘删条目）。
 * 那个方向靠"删条目要写理由"约束，机器判不出意图。
 *
 * ## 2026-11-20 补上的另一半：反方向
 *
 * 上面的契约只查「**名单里的名字还在不在 CSS 里**」。2026-11-20 的 UI 审计
 * 证明了它有一个致命盲区 —— **DOM 用了、CSS 从没定义过** 的类名完全漏网：
 * `.ghost`（4 处按钮）、`.acct-health`、`.diag-log-chunk` 三条就这样躺了很久，
 * 症状是"样式静默少一块"，`tsc` / `vitest` / `verify` 全部不报。
 *
 * 所以本文件现在还查反方向：扫面板 DOM 的产地，把每个写进 DOM 的类名
 * 拿去 `PANEL_CSS` 里核对定义。判据与 `poc/probe/bv-and-ui-audit/classaudit.mjs`
 * 同源（等长空格剥注释 + 合法类名正则），区别是**这里的定义集只认 `PANEL_CSS`**，
 * 而脚本扫全树 —— 后者会把别的 shadow root 的类名算进来，掩盖真缺口。
 *
 * ## 不在本契约内的
 *
 * - 独立窗口（popup / 更新 / 登录 / 无痕页）：它们的类名**没有任何测试引用**，
 *   改版时可按视觉需要自由调整。
 * - `data-testid`：属于另一套契约，由现有测试直接断言，不在此重复。
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { PANEL_CSS } from '../../../src/content/panel/sidebar';

/**
 * 🔒 类名契约 —— 与 `docs/plans/2026-11-16-ui-redesign-plan.md` §4 的 🔒 表一致。
 *
 * 按组件分组，方便"改哪块看哪段"。**删条目要给出理由**（写进 commit message）。
 */
const CONTRACT: Record<string, readonly string[]> = {
  浮层壳: [
    'panel',
    /**
     * 2026-12-22（ADR 0053）：左侧贴边条 `.strip` / `.strip-dot` 整体删除，
     * 换成 Preview 式 Pluma 悬浮控件：
     * - `capsule` —— 收起态胶囊按钮（36px 高、pill 圆角、材质在 `::before`）；
     * - `capsule-icon` / `capsule-label` / `capsule-dot` —— 图标、文案、有新版本的圆点；
     * - `float-reset` —— `sheet-head` 里重置面板位置的 24×24 图标按钮。
     * ⚠️ `.capsule.has-update` **不登记进 COMPOUND**（它只有 `::before` / 后代规则，
     * 没有无伪类的基规则；行为由 about-dismiss-wiring + panel-float 测试守）。
     */
    'capsule',
    'capsule-icon',
    'capsule-label',
    'capsule-dot',
    'float-reset',
    'sheet',
    'sheet-head',
    'sheet-title',
    'close',
    /**
     * 2026-11-21（入口重排 C-2）：诊断提到 `sheet-head` 的全局图标按钮。
     *
     * - `.sheet-actions` —— 标题右侧那组（诊断 + 重置位置 + 收起）。**必须有**：
     *   没有它，按钮会插进 `sheet-head` 的均分布局里，图标飘到面板正中。
     * - `.diag-open` —— 诊断图标按钮本体（24×24 命中区，与 `.close` 同一套尺寸口径）。
     *
     * 两者都是**当时新加的类名**，登记在这里是为了让"改 CSS 时漏掉 DOM"或
     * "改 DOM 时漏掉 CSS"都在 CI 里当场报出来。
     */
    'sheet-actions',
    'diag-open',
    'panel-body',
    'panel-content',
  ],
  导航: ['tabs', 'tab', 'tab-dot', 'tab-pane', 'sub-bar', 'sub-back', 'sub-title'],
  二级入口: ['sub-entry', 'sub-entry-hint', 'sub-entry-chevron'],
  状态: [
    'pill',
    'pill-neutral',
    'pill-good',
    'pill-warn',
    'pill-bad',
    'pane-head',
    'pane-line',
    /**
     * 2026-11-23（第 4 步）：BV 号 chip。
     *
     * - `bv-chip` —— 静止态只有等宽文字；可点
     * - `bv-chip-muted` —— 读取中 / 本页无 BV，**不可点**（无 cursor: pointer）
     * - `bv-copied` / `bv-failed` —— 复制结局的两个瞬态（由 `panel.ts` 定时摘除）
     *
     * 四个都是当轮新加的，登记在此让"改 DOM 漏 CSS"或"改 CSS 漏 DOM"在 CI 当场红。
     */
    'bv-chip',
    'bv-chip-muted',
    'bv-copied',
    'bv-failed',
  ],
  画质卡: ['unlock-card', 'unlock-head', 'unlock-title', 'unlock-anchor', 'badges', 'badge-chip'],
  开关行: ['row', 'row-label', 'row-hint', 'switch', 'knob'],
  /**
   * 美化 Tab（2026-12-22，ADR 0052；v2 删材质）。
   *
   * 控件行由 `dom.ts` 的 `sliderRow()` 产出：
   * - `slider-row` / `slider-box` / `slider-input` / `slider-value` —— 滑块行。
   *
   * ⚠️ v2 起材质只留 glass，材质分段控件（`segmented-row` / `seg-*`）与
   * `dom.ts` 的 `segmentedRow()` 已删除，条目同步移除。
   */
  美化: ['slider-row', 'slider-box', 'slider-input', 'slider-value'],
  账号卡: [
    'acct-row',
    'acct-avatar',
    'acct-main',
    'acct-pill-row',
    'acct-identity-btn',
    'acct-name',
    'acct-sub',
    'acct-tag',
    /**
     * 2026-11-20（UI 审计）：凭据健康行。
     *
     * `tabs.ts` 一直在写 `acct-sub acct-health`，但 CSS 里从来没有它 ——
     * 于是「凭据异常：…」与「仅取流 · 6 个月后到期」同色同级，
     * 而按 §2.4，前者影响可用性、必须更醒目。现在有了定义，登记在此。
     */
    'acct-health',
    'acct-actions',
    'acct-btn',
    'acct-result',
    /**
     * 2026-11-27 23:10：切换取流账号那行现在**有文字**（不再是一个孤儿图标），
     * 文字用独立的 `span.acct-identity-text` 包着 —— 它与图标分开排版、
     * hover 时整体变色。登记在此让"改 DOM 漏 CSS"当场红。
     */
    'acct-identity-text',
    /**
     * ⚠️ `acct-intro` / `acct-intro-title` / `acct-intro-text` **已随引导卡删除**
     * （2026-11-27 23:14，用户要求整块删掉）。不要为了"以后可能要用"再加回来：
     * 这三个类名现在在 DOM 与 CSS 里都不存在，加回来会立刻被反向断言抓住。
     */
  ],
  关于: [
    'about-meta',
    'about-meta-head',
    'about-divider',
    'about-credit',
    'contributors',
    'contributor',
    'contributor-avatar',
    'contributor-name',
    'btn-link',
  ],
  诊断: [
    'diag-section',
    'diag-facts',
    'diag-logs',
    'diag-row',
    'diag-label',
    'diag-value',
    'diag-log',
    'diag-time',
    'diag-step',
    'diag-detail',
    /**
     * T03 新增：概览卡 + 分组卡 + 日志摘要条。
     * 新类全部登记在这里，改名必须同步 DOM 与 CSS 两处（见文件头）。
     */
    'diag-overview',
    'diag-overview-metric',
    'diag-overview-num',
    'diag-overview-label',
    'diag-overview-good',
    'diag-overview-warn',
    'diag-overview-bad',
    'diag-overview-unknown',
    'diag-group',
    'diag-group-title',
    /** 概览卡跳转落点的可见反馈（2026-11-20 实机 bug 修复） */
    'diag-group-focus',
    'diag-log-summary',
    'diag-log-summary-title',
    'diag-log-summary-counts',
    'diag-log-summary-error',
    'diag-log-summary-warn',
    'diag-log-summary-info',
    /** 净化状态卡：结论主信息 + 两行紧凑计数（保留独立的 .diag-ad-facts） */
    'diag-ad-clean',
    'diag-ad-card',
    'diag-ad-verdict',
    'diag-ad-facts',
    /** 概览 0 档的弱化样式 */
    'diag-overview-empty',
  ],
  日志页: [
    'diag-filter',
    'diag-filter-row',
    'diag-level-chip',
    'diag-level-count',
    'diag-source-select',
    'diag-search',
    'diag-log-list',
    'diag-log-entry',
    'diag-log-bar',
    'diag-log-level',
    'diag-log-main',
    'diag-log-expanded',
    'diag-log-full',
    /**
     * 2026-11-20（UI 审计）：`messageChunks()` 的每一段。
     *
     * 它一直在被写进 DOM，但 CSS 里没有 —— `.diag-log-full` 本身是
     * `display:flex; flex-direction:column`，所以"分段"其实已经生效，
     * 缺的是**空 chunk 塌成 0 高度**（原文的空行丢失）与独立可选中。
     */
    'diag-log-chunk',
    'diag-log-tech',
    'diag-log-actions',
    'diag-log-empty',
    'diag-log-footer',
  ],
  提示: ['pane-note', 'panel-notice'],
  /**
   * 加载时间轴（T5，2026-11-17）。速览行 + 二级浮层「本次加载」。
   *
   * 这一组的类名**全是新增**，没有一个是给旧组件改名的结果 ——
   * 所以旧那九组一个字都没动。`ld-` 前缀是为了在 DevTools 里能一眼认出
   * "这是加载详情那块"（`.diag-*` 已经是诊断浮层的，两者会同时出现在 DOM 里）。
   *
   * ⚠️ `ld-tone-*` 五个也要登记：它们是**语义色唯一的入口**，
   * 改名的后果不是变丑，是所有圆点与结论大字一起掉回继承色（看起来"没有颜色"），
   * 而那五个名字正是 `sidebar.ts` 末尾那一段的全部消费者。
   */
  加载详情: [
    'ld-quick',
    'ld-quick-head',
    'ld-quick-label',
    'ld-quick-more',
    'ld-quick-main',
    'ld-quick-dot',
    'ld-quick-title',
    'ld-quick-sub',
    'ld-conclusion',
    'ld-conclusion-icon',
    'ld-conclusion-body',
    'ld-conclusion-kicker',
    'ld-conclusion-title',
    'ld-conclusion-tag',
    'ld-conclusion-counts',
    /** 2026-11-17（裁决 ②）：结论与时间轴自洽的那句解释（只在有 P2P 时出现） */
    'ld-conclusion-note',
    'ld-count',
    'ld-timeline',
    'ld-row',
    'ld-node-wrap',
    'ld-node',
    /** 2026-11-17（裁决 ④）：里程碑的短竖线，与线路的圆/菱形/三角是两套形状 */
    'ld-tick',
    'ld-conn',
    /**
     * 2026-11-17（T11）：空档分隔行。**它不是事件** —— 一条细横线（`::before`）
     * 加一句话，没有圆点也没有竖线。改名的后果是那条线与文字一起失去样式，
     * 时间轴里凭空多出一行没有形状的裸文字（看起来像渲染坏了）。
     * ⚠️ 它挂在 `.ld-row` 上（`.ld-row.ld-gap`），所以不能拿 `.ld-row` 顶替。
     */
    'ld-gap',
    'ld-body',
    'ld-title-row',
    'ld-title',
    'ld-delta',
    'ld-detail',
    'ld-legend',
    'ld-legend-item',
    'ld-legend-text',
    'ld-tone-ok',
    'ld-tone-warn',
    'ld-tone-bad',
    'ld-tone-muted',
    'ld-tone-accent',
  ],
};

/**
 * 复合选择器：靠"两个类同时命中"才有意义的那些。
 *
 * 这类最容易在重构里被拆散（例如把 `.acct-btn.accent` 改成 `.btn-primary`），
 * 而单看类名清单发现不了 —— 所以按**完整片段**断言。
 */
const COMPOUND = [
  '.tab.active',
  '.switch.on',
  '.switch.busy',
  '.row.dim',
  '.acct-btn.accent',
  /**
   * ⚠️ `.acct-btn.primary` **已删除**（2026-11-27 23:14）—— 引导卡删掉后它没有任何
   * 使用者，收敛回只剩 `.accent`。不要加回来：一个没人用的主按钮名会让
   * 下一次改版以为它还在某处生效。
   */
  '.acct-btn.danger',
  /**
   * 2026-11-20（UI 审计）：次要按钮的视觉降级。
   *
   * `tabs.ts` 有四处 `el('button', 'acct-btn ghost', …)`（重新登录 / 取消 /
   * 退出取流账号 / 检查更新），而 `.ghost` 从来没定义过 —— 它们全都退回
   * `.acct-btn` 的样子。于是「立即更新」(`.accent` 实心蓝) 与「检查更新」
   * (`ghost`) 并排出现时**长得一模一样**，用户分不出哪个是主操作。
   */
  '.acct-btn.ghost',
  '.acct-row.primary',
  '.acct-row.playback',
  '.pane-note.warn',
  '.unlock-title.good',
  '.unlock-title.muted',
  /**
   * 2026-11-17（T7）三枚。它们都**不是新类名**，而是既有类的第三个状态 ——
   * 所以登记在这里而不是上面的分组里。三个的共同点是"少一条就静默失效"：
   *
   * - `.diag-row.warn` → 观测到 PCDN 时那两行不变黄，"这一块唯一想让人看见的事"没了颜色
   * - `.diag-logs[hidden]` → **折叠是一个属性、界面照旧铺开**（作者样式的 display:flex
   *   会盖掉 UA 的 `[hidden]{display:none}`），原始事件表默认就占满一整屏
   * - `.sub-entry-chevron.open` → 展开后箭头不转向，用户无从判断当前是开还是关
   */
  '.diag-row.warn',
  '.diag-logs[hidden]',
  /** T04：芯片的选中/淡化两态缺一不可（0 条时淡化是判据的一部分） */
  '.diag-level-chip.active',
  '.diag-level-chip.dim',
  '.sub-entry-chevron.open',
  /**
   * 2026-11-20（QA 验收 P0 补登）：凭据健康行的异常态。
   *
   * 之前**没登记**，于是把 `.acct-health.bad` 改名成 `.acct-health.bbad`
   * 时一条断言都不红 —— QA 的 M2a 变异全绿就是这么来的。
   * 这条是「凭据失效」唯一的红色入口，漏了就等于"异常和正常长得一样"。
   */
  '.acct-health.bad',
] as const;

/**
 * 从 `PANEL_CSS` 里抽出每条规则的**完整选择器串**（逗号分隔的每一段）。
 *
 * ## 为什么不用 `hasClass()` 那种子串匹配（2026-11-20 QA 验收的 P0）
 *
 * 旧判据是 `new RegExp('\.ghost(?![\w-])').test(css)` —— 它只保证"不是更长的类名前缀"，
 * **不保证存在一条以 `.ghost` 为主的选择器规则**。于是：
 *
 *   删掉 `.acct-btn.ghost { … }` 整个声明块、只留 `.acct-btn.ghost:hover:not(:disabled)`
 *   → `hasClass('ghost')` 仍然返回 true（被兄弟规则满足）→ **契约测试全绿**。
 *
 * 这正是"把这一轮修的 bug 原样塞回去，测试发现不了"的形状。QA 用 8 个变异实测过：
 * M4（只改 `.acct-btn.ghost {` 名）与 M5（删整个声明块）**都是 19 passed**。
 *
 * 现在的判据：**必须有一条第选择器串里恰好含这个类名作为独立 token 的规则**。
 * `.acct-btn.ghost:hover:not(:disabled)` 对 `ghost` 仍然算（它确实定义了 ghost 的样式），
 * 但对 `.acct-btn.ghost` 这个复合选择器**不算** —— 复合条目要单独查（见 `COMPOUND`）。
 */
function selectorsOf(css: string): string[] {
  const clean = blankComments(css);
  /** 去掉 at-rule 的头部（`@media (...)`），它的花括号里还是选择器 */
  const out: string[] = [];
  let depth = 0;
  let buf = '';
  for (let i = 0; i < clean.length; i += 1) {
    const c = clean[i];
    if (c === '{') {
      /**
       * at-rule（`@media` / `@supports`）本身不是选择器，但它**包着**选择器。
       * 判据：这一层 buf 以 `@` 开头 → 不登记，只进下一层继续收集。
       */
      const head = buf.trim();
      if (head && !head.startsWith('@')) out.push(head);
      buf = '';
      depth += 1;
      continue;
    }
    if (c === '}') {
      buf = '';
      depth = Math.max(0, depth - 1);
      continue;
    }
    if (c === ';' && depth === 0) {
      buf = '';
      continue;
    }
    buf += c;
  }
  /**
   * 一条规则的选择器串可能含逗号（`.row:hover, .switch:hover`），拆成独立项。
   * ⚠️ 不能简单 `split(',')` —— `:not(.a, .b)` 里也有逗号。这里只按顶层逗号拆。
   */
  const flat: string[] = [];
  for (const sel of out) {
    let nested = 0;
    let cur = '';
    for (const ch of sel) {
      if (ch === '(') nested += 1;
      if (ch === ')') nested = Math.max(0, nested - 1);
      if (ch === ',' && nested === 0) {
        if (cur.trim()) flat.push(cur.trim());
        cur = '';
        continue;
      }
      cur += ch;
    }
    if (cur.trim()) flat.push(cur.trim());
  }
  return flat;
}

/** 该 CSS 里是否有一条规则的选择器**恰好**含这个类名（`.row` 不能命中 `.row-label`） */
function hasClass(css: string, name: string): boolean {
  return new RegExp(`\\.${name}(?![\\w-])`).test(css);
}

/**
 * 更严的判据：存在一条规则，其选择器串里含这个类名作为**独立 token**。
 *
 * 与 `hasClass` 的区别不是正则，而是**只看选择器位置、不看声明体**。
 * `hasClass` 在 `PANEL_CSS` 全文里搜（会命中注释残留、属性值里的 `.ghost`），
 * 这个函数只看 `selectorsOf()` 抽出来的选择器段。
 */
function definesClass(selectors: readonly string[], name: string): boolean {
  return selectors.some((sel) => new RegExp(`\\.${name}(?![\\w-])`).test(sel));
}

describe('面板类名契约', () => {
  /**
   * 用**严格判据**（只看选择器段），不用 `hasClass` 的全文子串匹配。
   * 理由见 `selectorsOf()` 的注释 —— 这是 2026-11-20 QA 验收的 P0：
   * 子串匹配会让"删掉整个声明块、只留一条 `:hover`"这种情况静默通过。
   */
  const selectors = selectorsOf(PANEL_CSS);

  for (const [group, names] of Object.entries(CONTRACT)) {
    it(`${group}：${String(names.length)} 个类名都还在`, () => {
      const missing = names.filter((n) => !definesClass(selectors, n));
      expect(missing).toEqual([]);
    });
  }

  /**
   * ## `CONTRACT` 里的名字必须有**独立成段**的规则（2026-11-20 QA 验收 P0）
   *
   * 上一条（`definesClass`）只要求"某条选择器里含这个类名"。于是
   * 只保留 `.acct-health.bad { … }`、把 `.acct-health { … }` 改名 → **照样绿**，
   * 而 `.acct-health` 的**静止态**就此失去样式（QA 的 M2b 变异实测 21 passed）。
   *
   * 判据：必须存在一条选择器，这个类名在里面**后面不紧跟另一个类** ——
   * 即它是"这一段选择器的最后一个类"或"只有它自己"。
   *
   * | 选择器 | `acct-health` 独立成段？ | 理由 |
   * | --- | --- | --- |
   * | `.acct-health` | ✅ | 就是它自己 |
   * | `.acct-health[hidden]` | ✅ | 属性限定不改类语义 |
   * | `.acct-sub.acct-health` | ✅ | 它在这段的末尾，基态样式归它 |
   * | `.acct-health.bad` | ❌ | 它被 `.bad` 修饰 —— 只有异常态，没有静止态 |
   * | `.acct-row .acct-health` | ✅ | 后代选择器，末尾仍是它 |
   *
   * 这条能抓的就是「把基态改名、只留修饰态」这种最隐蔽的退化。
   */
  const notBase = Object.entries(CONTRACT).flatMap(([group, names]) =>
    names
      .filter((n) => {
        if (!BASE_MUST_STAND_ALONE.has(n)) return false;
        return !selectors.some((sel) => {
          const re = new RegExp(`\\.${n}(?![\\w-])`);
          const m = re.exec(sel);
          if (m === null) return false;
          const rest = sel.slice(m.index + m[0].length);
          // 后面紧跟 `.xxx` → 被修饰了，不算独立；其余（伪类/属性/后代/组合）都算
          return !/^\.[_a-zA-Z]/.test(rest);
        });
      })
      .map((n) => `${group}/${n}`),
  );

  it('这些基态类名不许只靠修饰态（`.x.bad`）撑门面', () => {
    expect(notBase).toEqual([]);
  });

  it('复合选择器没被拆散（必须是**一条真实规则**，不能只是全文里出现过）', () => {
    /**
     * 旧判据是 `PANEL_CSS.includes(sel)` —— 全文子串。
     *
     * ⚠️ QA 实测：把 `.acct-health.bad {` 改名成 `.acct-health.bbad {`，
     * 这条**照样绿**。修法是把判据从"全文出现过"改成"**某条规则的选择器里含它**"。
     *
     * ⚠️ **不能用 `startsWith`**：有三条是后代选择器或属性选择器，
     * 它们不在选择器开头：
     *   - `.diag-row.warn`  实际是 `.diag-row.warn .diag-value { … }`
     *   - `.diag-logs[hidden]` 实际是 `.diag-logs[hidden] { … }`（这条在开头）
     *
     * 所以判据是"选择器串里**含**这个复合片段"，且**不要**再加 `:hover` 之类的后缀限制 ——
     * `.acct-btn.ghost:hover` 里含 `.acct-btn.ghost`，那正是我们要认的
     * （它证明了 ghost 这个档位存在样式）。
     */
    const missing = COMPOUND.filter((sel) => !selectors.some((s) => s.includes(sel)));
    expect(missing).toEqual([]);
  });

  it('每个复合条目里的**每个类名**都单独存在（不许靠兄弟规则蒙混）', () => {
    /**
     * 独立断言，把"改修饰类名"这类变异直接钉死。
     *
     * 做法：把 `.acct-btn.ghost` 拆成 `['acct-btn', 'ghost']`，要求**每一个**
     * 都能在某条选择器里找到。
     *
     * ## 为什么这比上一条更狠
     *
     * 上一条查的是"整个片段出现过" —— `.acct-btn.ghost` 只要有一条
     * `.acct-btn.ghost:hover` 就满足，即使**声明块被删光**。
     * 这一条查的是"每个类名都有独立定义"：删掉 `.acct-btn.ghost { … }` 之后，
     * `ghost` 仍会被 `:hover` 那条满足 —— 所以**仍然不够**。
     *
     * 真正能抓"删掉声明块"的是 `definesClass` + 「必须有一条**非 `:hover`/`:focus`**
     * 的规则以它为主选择器」这条（见下一条断言）。这里先保证类名存在。
     */
    const weak = COMPOUND.filter((sel) => {
      const names = sel.match(/\.([_a-zA-Z][_a-zA-Z0-9-]*)/g) ?? [];
      if (names.length === 0) return true;
      return names.some((n) => {
        const bare = n.slice(1);
        return !selectors.some((s) => new RegExp(`\\.${bare}(?![\\w-])`).test(s));
      });
    });
    expect(weak, '这些复合条里有类名在任何选择器里都不存在').toEqual([]);
  });

  /**
   * ## 本轮最关键的断言（QA 验收 P0 的核心）
   *
   * 前三组断言都**抓不住**「把 `.acct-btn.ghost { … }` 整个声明块删掉、只留
   * `.acct-btn.ghost:hover:not(:disabled)`」—— 因为类名 `ghost` 依然出现在某条
   * 选择器里。而那个形态**正是本轮要修的 bug 原样塞回去**（QA 的 M5 变异：
   * 19 passed 全绿）。
   *
   * 判据：`COMPOUND` 里每个条目，必须存在一条**以它为主选择器、且不带伪类**
   * 的规则 —— 也就是真的有一段声明体挂在那个状态上。
   *
   * 为什么这条能抓：`:hover` 是**附加**在基类上的，没有基类时
   * `.acct-btn.ghost:hover` 仍然合法、仍然是"定义了 ghost"，但它只描述
   * "hover 时什么样"，**静止态是完全没定义的** —— 那正是 `.ghost` 原本的 bug
   * （静止态与主按钮无差别）。要求"不带伪类的那条存在"，才能保证静止态被定义。
   *
   * ⚠️ 三个例外（写进 `BASE_EXEMPT` 并给出理由）：属性选择器不是类修饰，
   * 它们的"基类"就是属性本身，没有伪类可谈。
   */
  const BASE_EXEMPT: readonly string[] = [
    /**
     * `.diag-logs[hidden]`：属性选择器不是类修饰，"基类"就是属性本身，
     * 它那条规则（`sidebar.ts` 的 `.diag-logs[hidden] { display: none }`）
     * 已经是独立声明块，但没有伪类可谈。
     */
    '.diag-logs[hidden]',
    /**
     * `.diag-row.warn`：**它本来就不该有独立声明块**。
     *
     * 实际写法是 `.diag-row.warn .diag-value { color: … }` —— 一个**后代选择器**：
     * "观测到 PCDN 时，那一行里的**值**变黄"，而不是"整行变黄"。
     * 整行上色会把标签也染黄，那不是设计意图（原始注释写明"那两行不变黄，
     * 这一块唯一想让人看见的事就没了颜色"指的是**值**）。
     *
     * 所以这个条目要守的只是"这条后代规则别被拆散"，不是"有个声明块"。
     */
    '.diag-row.warn',
  ];

  it('每个复合条都必须有**不带伪类的**基规则（否则删掉声明块测试会漏）', () => {
    const noBase = COMPOUND.filter((sel) => {
      if (BASE_EXEMPT.includes(sel)) return false;
      /** 以 `sel` 开头，且紧跟的字符不是伪类/属性/后代组合 —— 即"就是这条选择器本身" */
      return !selectors.some((s) => {
        if (!s.startsWith(sel)) return false;
        const rest = s.slice(sel.length);
        // 允许后面接 `[attr]`（属性限定），但不允许 `:hover` / ` .descendant` / `.more`
        return rest === '' || rest.startsWith('[');
      });
    });
    expect(noBase, '这些复合条只有伪类变体、没有独立声明块').toEqual([]);
  });
});

/**
 * 反方向：**DOM 里写了的类名，`PANEL_CSS` 必须有定义**。
 *
 * 判据与 `poc/probe/bv-and-ui-audit/classaudit.mjs` 同源，但定义集只认 `PANEL_CSS`。
 * 脚本扫全树（`src/` + `entrypoints/`），会把 `orphan-hint.ts` 自己那段内联
 * `<style>` 里的 `.box/.txt/.btn` 也算成"有定义"—— 那三个类**不在面板 shadow root 里**，
 * 用这个测试的角度看依然是缺口，只是不归面板管（它属于另一个 `<style>`）。
 * 所以这里用更严的口径：面板 DOM 只可能落在面板的 CSS 里。
 */
function blankComments(src: string): string {
  const out = src.split('');
  const n = src.length;
  let i = 0;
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
    // 字符串字面量里的 `//` 不是注释，整串跳过（含转义）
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
      /**
       * ## 模板字符串要**额外处理**：它内部的 `/* *\/` 是 CSS 注释，不是 JS 注释
       *
       * 2026-11-20 QA 验收证明了这个缺口：`sidebar.ts` 的 `PANEL_CSS` 是一个巨型
       * 模板字符串，里面的注释写着举例代码（`el('span', 'acct-sub acct-health', …)`）。
       * 旧实现把整串跳过后，**这些注释正文仍然存活**，被 `collectDomClasses()`
       * 采成"DOM 用法"，于是报出 `sidebar.ts:1479` 这类**误报** ——
       * 真实来源是 `log-viewer.ts:275`。
       *
       * 修法：模板字符串内部**再跑一遍注释剥离**（递归调用自身）。
       * `PANEL_CSS` 里已确证没有 `//` 形式的注释（CSS 不支持那种），
       * 所以只用处理 `/* *\/`，递归调用天然只做这件事。
       */
      if (c === '`') {
        const inner = src.slice(i + 1, j);
        const cleaned = blankComments(inner);
        for (let k = 0; k < cleaned.length; k += 1) {
          /**
           * ⚠️ 用 `charAt()` 而不是 `cleaned[k]`：本仓库开了
           * `noUncheckedIndexedAccess`，下标访问的类型是 `string | undefined`，
           * 不能直接赋给 `out[n]`。`charAt` 对越界下标返回 `''`，
           * 而循环条件已保证 `k < cleaned.length`，所以两者在这里等价。
           */
          const ch = cleaned.charAt(k);
          if (ch !== inner.charAt(k)) out[i + 1 + k] = ch;
        }
      }
      i = j + 1;
      continue;
    }
    i += 1;
  }
  return out.join('');
}

/**
 * ⚠️ 等长覆盖是关键：注释里每个非换行字符换成空格、换行保留，
 * 于是 `blankComments(x).length === x.length`，报错行号才是真的。
 * （`classaudit.mjs` v2 就是在这上面翻了车 —— 用 `replace()` 剥注释导致偏移错位，
 * 把 `el('div', \`a ${x}\`)` 里的模板插值碎片当成类名，误报 28 条。）
 */
const CLASS_NAME = /^-?[_a-zA-Z][_a-zA-Z0-9-]*$/;

/**
 * 哪些 `CONTRACT` 名字**必须自己站得住**（不能被 `.x.bad` 这种修饰态替代）。
 *
 * ## 为什么只有这几个（不是全部）
 *
 * 大多数类名在 `PANEL_CSS` 里本来就以复合/后代形态出现，那是**正常写法** ——
 * 例如 `.acct-row.primary`、`.row:hover .row-hint`、`.pill-neutral`（它本身就是
 * `.pill` 的变体）。要求它们全都有独立声明块，会逼出一堆无意义的空规则。
 *
 * 这里只挑**必须同时有"静止态"与"异常态"两种形态**的那几个 —— 它们的共同点是
 * 「正常时是一种样子，出问题时是另一种」，而**静止态丢了不会报错**：
 *
 * - `acct-health`：正常 muted / 异常 danger（本轮修的就是它）
 * - `acct-btn`：主按钮与次要按钮的底色差
 * - `switch`：开/关/忙三态的底座
 * - `row` / `pill`：其余所有状态类的承载者
 */
const BASE_MUST_STAND_ALONE: ReadonlySet<string> = new Set([
  'acct-health',
  'acct-btn',
  'switch',
  'row',
  'pill',
  'acct-sub',
  'diag-log-chunk',
]);

/** 面板 DOM 的唯一产地。`orphan-hint.ts` 不在内：它是另一个 shadow root。 */
const DOM_SOURCES = [
  'diagnostics.ts',
  'log-viewer.ts',
  'panel.ts',
  'sidebar.ts',
  /**
   * ⚠️ `sidebar.ts` **必须保留**（2026-11-20 QA 验收时我一度想删掉它，
   * 但实测它有 14 处真实 DOM 类名赋值：`className = 'panel'` / `'strip'` /
   * `'sheet-head'` / `classList.add('pinned')` 等 —— 面板壳全是它建的）。
   *
   * 曾经的误报来自**另一个原因**：它里面的 `el('span', 'acct-sub acct-health', …)`
   * 这类字面量只出现在 CSS 注释里（3 处，全是举例），而 `blankComments()` 把
   * 整个 `PANEL_CSS` 模板字符串当字符串跳过 → 模板里的块注释没被剥 → 注释正文
   * 被当成 DOM 用法采集。修法在 `blankComments()` 里，不在这个列表里。
   */
  'tabs.ts',
  'loading-pane.ts',
] as const;

/** 从 `el(tag, 'a b c')` / `el(tag, \`a b\`)` 里抠类名，返回 类名 → 行号 */
function collectDomClasses(src: string): Map<string, number[]> {
  const clean = blankComments(src);
  const out = new Map<string, number[]>();
  const patterns = [/\bel\(\s*'[a-z]+'\s*,\s*'([^']*)'/g, /\bel\(\s*'[a-z]+'\s*,\s*`([^`]*)`/g];
  for (const re of patterns) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(clean)) !== null) {
      // 两个 pattern 都只有一个捕获组；`noUncheckedIndexedAccess` 下它是 `string | undefined`
      const captured = m[1];
      if (captured === undefined) continue;
      const line = clean.slice(0, m.index).split('\n').length;
      for (const cls of captured.split(/\s+/)) {
        // 含 `${…}` / 引号 / 空串的碎片一律丢弃：那不是类名
        if (!CLASS_NAME.test(cls)) continue;
        const lines = out.get(cls) ?? [];
        lines.push(line);
        out.set(cls, lines);
      }
    }
  }
  return out;
}

describe('面板 DOM 不许用未定义的类名', () => {
  const css = blankComments(PANEL_CSS);

  it('每个写进 DOM 的类名都能在 PANEL_CSS 找到', () => {
    const gaps: string[] = [];
    for (const file of DOM_SOURCES) {
      const src = readFileSync(join(process.cwd(), 'src/content/panel', file), 'utf8');
      for (const [cls, lines] of collectDomClasses(src)) {
        if (!hasClass(css, cls)) {
          gaps.push(`.${cls}  →  ${file}:${[...new Set(lines)].sort((a, b) => a - b).join(',')}`);
        }
      }
    }
    /**
     * 失败怎么修，按下面顺序选（**不要**为了让它绿而随便加一条空规则）：
     *
     * 1. 类名拼错了 → 改 DOM（最常见，比如把 `acct-subtle` 写成 `acct-sub`）
     * 2. 这个类是有意不带样式的**语义钩子**（只给测试 `querySelector` 用）→
     *    登记进文件头的 `CONTRACT`，并在注释里写明"它只是钩子，不需要样式"
     * 3. 本来该有样式但忘了写 → 补 CSS（`.ghost` / `.acct-health` / `.diag-log-chunk`
     *    三条就是这个原因，2026-11-20 由人工审计发现）
     */
    expect(gaps).toEqual([]);
  });

  it('剥注释不会动长度（否则上面那条的行号全是错的）', () => {
    const sample = "el('span', 'a b'); /* c */ el('i', 'd'); // e";
    expect(blankComments(sample)).toHaveLength(sample.length);
    expect(blankComments(sample)).toContain("el('span', 'a b')");
  });
});

describe('面板样式不许硬编码颜色', () => {
  /**
   * `var(--pluma-x, #hex)` 里的回退值是**允许的**（宿主页面可能整体丢变量时的兜底），
   * 但它必须是某个令牌的回退。这里先把这种写法剥掉，再看剩下的裸 hex。
   */
  const stripped = PANEL_CSS.replace(/var\(\s*--[\w-]+\s*,\s*#[0-9a-fA-F]{3,8}\s*\)/g, 'var(--x)');

  it('除了令牌回退，一个裸色值都不许有', () => {
    const bare = stripped.match(/#[0-9a-fA-F]{3,8}/g) ?? [];
    expect(bare).toEqual([]);
  });

  it('所有颜色都走 var(--pluma-*)', () => {
    // 反向验证：上面那条如果因为正则写错而永远为空，这条会兜住
    expect(stripped).not.toMatch(/rgb\(|hsl\(/);
  });
});

describe('v2 令牌（Stage 0）', () => {
  const tokens = readFileSync(join(process.cwd(), 'src/design/tokens.css'), 'utf8');

  /** Stage 0 必须已声明的 v2 名字。加名字可以，删要连同方案一起改 */
  const V2 = [
    '--pluma-canvas',
    '--pluma-menu-fill',
    '--pluma-menu-blur',
    '--pluma-card',
    '--pluma-sunken',
    '--pluma-line',
    '--pluma-line-strong',
    '--pluma-ok',
    '--pluma-ok-dot',
    '--pluma-accent-soft',
    '--pluma-elevation-stroke-color',
    '--pluma-elevation-stroke',
    '--pluma-elevation-panel',
    '--pluma-elevation-prominent',
    '--pluma-radius-chip',
    '--pluma-radius-pill',
    '--pluma-h-control',
    '--pluma-h-row',
    '--pluma-h-tab',
    '--pluma-h-list-row',
    '--pluma-font-weight-strong',
    '--pluma-duration',
    '--pluma-ease',
  ];

  it('浅色与深色都声明齐了', () => {
    const missing = V2.filter((n) => !new RegExp(`${n}\\s*:`).test(tokens));
    expect(missing).toEqual([]);
  });

  it('深色块不是漏的（深色必须覆盖材质与线）', () => {
    const dark = tokens.slice(tokens.indexOf('prefers-color-scheme: dark'));
    const mustOverride = ['--pluma-menu-fill', '--pluma-line', '--pluma-ok', '--pluma-accent-soft'];
    const missing = mustOverride.filter((n) => !new RegExp(`${n}\\s*:`).test(dark));
    expect(missing).toEqual([]);
  });
});
