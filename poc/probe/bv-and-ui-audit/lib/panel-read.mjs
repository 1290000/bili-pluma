/**
 * 「面板里读到的 BV 文本」—— 唯一能穿透 `closed` shadow 的读法。
 *
 * ## 🔴 为什么不用 `document.querySelector('.bv-chip')`
 *
 * **面板挂在 `mode: 'closed'` 的 shadow root 里。**
 *
 * 实测确认（2026-11-20 + 2026-11-23 两轮）：
 *
 * ```js
 * const h = document.getElementById('pluma-panel-host');
 * h.shadowRoot            // → null
 * ```
 *
 * 页面主世界的 JS **拿不到**那个 shadow root。`EVIDENCE.md` §E 记过：
 * 「面板是 `mode:'closed'` 的 shadow，`document.querySelector` 进不去
 *  —— 本轮未能展开面板截图，这是取证缺口」。
 *
 * 同理 `buVID` 存在 `pageState` 里（ISOLATED world），主世界读不到。
 *
 * ## ✅ 那读什么
 *
 * **无障碍树（Accessibility Tree）。** 浏览器内部会把 shadow 内容的可访问
 * 语义**合并到宿主元素的位置**上，CDP 的 `Accessibility.getFullAXTree`
 * 拿到的就是合并后的结果。`bsk snapshot` 正好读这棵树。
 *
 * 所以路径是：
 *
 *   1. `bsk snapshot` → 拿 aria 树（含 `@eNNN` ref）
 *   2. 从文本里定位面板段（`Pluma` 标题之后、下一个大段之前）
 *   3. 在其中找 BV chip 的文本
 *
 * **这不需要任何 JS。** 本文件因此返回的是"给 capture.mjs 用的选择判据"，
 * 不是一个页面内可执行的表达式 —— 名字叫 `.js` 只是为了和 `lib/facts.js`
 * 放在一起，内容是**规则描述 + 正则**，由 `capture.mjs` import。
 *
 * ## ⚠️ 三态纪律：`null` 与 `''` 必须分开
 *
 * - `not-play-page` → 面板里**不该有** BV 那一行 → 记为 `null`（不存在）
 * - `loading` → chip 文本是「BV 读取中…」→ 记为 `''`（存在但无值）
 * - `absent` → chip 文本是「本页无 BV」→ 记为 `''`
 * - `ready` → chip 文本是 `BV…` → 记为 `BV…`
 *
 * 合并成「没读到 BV」会让"第 4 步功能没上线"与"这一页本来没有 BV"
 * 看起来一模一样 —— 而那正是第 6 步验收最需要区分的两件事。
 */

/**
 * BV chip 在 aria 树里的三种可能文本。
 *
 * 来源（逐字取自 `src/content/panel/tabs.ts` 的 `bvChip()`）：
 *   - `ready`   → `el('span', 'bv-chip', bv.bvid)`，并有 `aria-label="复制 BV 号 <bvid>"`
 *   - `loading` → 文本 `'BV 读取中…'`
 *   - `absent`  → 文本 `'本页无 BV'`
 *
 * `not-play-page` → 返回 `null`，**整行不渲染**。
 */
export const BV_CHIP_TEXT = {
  /** `ready` 态的文本形如 `BV1Xy4y1v7Mj`；也接受 `aria-label` 的完整形 `复制 BV 号 BV…` */
  readyPattern: /(?:复制 BV 号\s*)?(BV[0-9A-Za-z]{8,})/,
  loading: 'BV 读取中…',
  absent: '本页无 BV',
};

/** 面板在 aria 树里的起始锚（`sheet-title` 的文本，见 `sidebar.ts`） */
export const PANEL_ANCHOR = 'Pluma';

/**
 * 面板在 aria 树里的结束判据。
 *
 * 面板是 shadow DOM，`bsk snapshot` 会把它的内容**插在宿主位置**上。
 * 面板之后的节点就回到页面自己的内容了，所以用「遇到这些就认为面板段结束」。
 *
 * ⚠️ 这比"一直读到文件末尾"可靠：否则页面右侧的推荐视频标题里若出现
 * `BV…` 字样会被误算成"面板里读到的 BV"——**那正是一次假阳性**。
 */
export const PANEL_END_PATTERNS = [
  /^\s{0,4}RootWebArea/,
  /^\s{0,4}@e\d+ button "展开"/,
  /^\s{0,4}@e\d+ link "(?:首页|番剧|直播)/,
  /** 快照尾部由 bsk 自己追加的告警行（零缩进）—— 不属于任何页面节点 */
  /^[^\s]/,
];

/**
 * 从 `bsk snapshot` 的纯文本里切出面板段。
 *
 * @param {string} snapshotText `bsk snapshot` 的 stdout
 * @returns {{ found: boolean, lines: string[] }} `found: false` = 面板**没展开**
 */
export function extractPanelLines(snapshotText) {
  const lines = String(snapshotText || '').split('\n');
  /**
   * 取**最后**一处 `"Pluma"`，不是第一处。
   *
   * 理由：面板宿主是 `appendChild(document.body)` 的，无障碍树里它落在页面
   * 内容的**末尾**。而 `"Pluma"` 这个词在页面别处也可能出现（评论区、推荐位
   * 的视频标题里都可能有），取第一处会从那里开始切一段**页面内容**，
   * 然后把它当成"面板里读到的 BV" —— 一次假阳性。
   */
  let startAt = -1;
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    if (lines[i].includes(`"${PANEL_ANCHOR}"`)) {
      startAt = i;
      break;
    }
  }
  if (startAt === -1) return { found: false, lines: [] };

  const out = [];
  for (let i = startAt; i < lines.length; i += 1) {
    const line = lines[i];
    if (i > startAt && PANEL_END_PATTERNS.some((re) => re.test(line))) break;
    out.push(line);
  }
  return { found: true, lines: out };
}

/**
 * 从面板段里读出 BV 的三态。
 *
 * @param {string[]} panelLines `extractPanelLines()` 的结果
 * @returns {null | '' | string}
 *   - `null` —— 面板里**没有** BV 那一行（`not-play-page`，或 chip 还没上线）
 *   - `''`   —— 有那一行，但文本是「读取中」/「本页无 BV」
 *   - `'BV…'` —— 读到了具体 BV
 *
 * ⚠️ **`null` 和 `''` 不能合并**，理由见文件头。
 */
export function readBvFromPanel(panelLines) {
  for (const line of panelLines) {
    const ready = line.match(BV_CHIP_TEXT.readyPattern);
    if (ready) return ready[1];
  }
  for (const line of panelLines) {
    if (line.includes(BV_CHIP_TEXT.loading)) return '';
    if (line.includes(BV_CHIP_TEXT.absent)) return '';
  }
  return null;
}

/**
 * 面板是否处于展开态。
 *
 * 判据用 `收起面板` 这颗按钮（`sidebar.ts` 的 `sheet-head`，只在展开时存在）。
 * **不能**用 `打开 Pluma 面板`（那是收起态的 strip，两者互斥）。
 *
 * @param {string} snapshotText `bsk snapshot` 的 stdout
 */
export function isPanelExpanded(snapshotText) {
  return String(snapshotText || '').includes('收起面板');
}