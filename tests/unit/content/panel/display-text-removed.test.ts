// @vitest-environment jsdom

/**
 * 删除推荐流开关的副说明文字（2026-11-12，task-11）。
 *
 * ## 用户原话（一字不改，唯一需求）
 *
 * > 「另外把首页推荐流使用取流账号这个开关的"打开后首页推荐完成取流账号的"
 * > 这些详细描述删掉，**标题已经能够完美解释这个开关的含义了**」
 * >
 * > 「"先扫码登录取流账号，才能用它来换首页推荐流"、
 * > "诊断里有 InPrivate权限、DNR规则与诊断日志 -- 出问题 时先看那里。"
 * > 这些字都可以删掉」
 *
 * ## 删的是**三处**
 *
 * | # | 位置 | 内容 |
 * | --- | --- | --- |
 * | 1 | `displayTab()` 推荐流开关 | `hint: '打开后，首页推荐换成取流账号的'` |
 * | 2 | `displayTab()` 底部 | `'先扫码登录取流账号，才能用它来换首页推荐流'` |
 * | 3 | `displayTab()` 诊断入口下方 | `'诊断里有 InPrivate 权限、DNR 规则与诊断日志 —— 出问题时先看那里。'` |
 *
 * > ⚠️ 2026-11-21（入口重排 C-2）：第 3 处所在的**诊断分区整个搬出了本 Tab**
 * > （诊断入口提到 `sheet-head` 的全局图标按钮）。所以 `displayTab()` 里
 * > 已经没有那段文字可能出现的位置 —— 相关断言见文件末尾那个 describe。
 * > 第 1、2 处的断言**一条没动**：它们是本文件的主语，与搬家无关。
 *
 * ## ⚠️ 不许自己造替代文案
 *
 * 用户要的是**删除**，不是"换句更短的"。删完那里就是空的。
 *
 * ## ⚠️ 已知副作用（用户已明确接受）
 *
 * 删掉 #2 后，推荐流开关在**无凭据时是灰的却没有原因说明**。
 */

import { describe, expect, it } from 'vitest';

import { displayTab } from '../../../../src/content/panel/tabs';

function acts(overrides: Record<string, unknown> = {}) {
  return {
    toggleBadge: () => undefined,
    feedAccountEnabled: false,
    toggleFeedAccount: () => undefined,
    hasCredential: false,
    /** 2026-11-27 23:06：无凭据时推荐流开关"可点 → 跳账号页"。本组只查文案 */
    gotoAccount: () => undefined,
    badgeReadFailed: false,
    /** 评论 IP 属地开关（ADR 0049）：与本组断言无关，给"关着" */
    commentIpEnabled: false,
    toggleCommentIp: () => undefined,
    ambilightEnabled: false,
    toggleAmbilight: () => undefined,
    ambilightDiffusion: 'gaussian' as const,
    setAmbilightDiffusion: () => undefined,
    ...overrides,
  };
}

/** 找到推荐流开关那一行的 `label` 容器 */
function feedRow(root: HTMLElement): HTMLElement | null {
  for (const row of root.querySelectorAll('.row')) {
    if (
      (row.querySelector('.row-label')?.firstElementChild?.textContent ?? '') ===
      '首页推荐流使用取流账号'
    ) {
      return row as HTMLElement;
    }
  }
  return null;
}

const DELETED = [
  '打开后，首页推荐换成取流账号的',
  '先扫码登录取流账号，才能用它来换首页推荐流',
  '诊断里有 InPrivate 权限',
  '出问题时先看那里',
];

describe('★★★ 三处说明文字全部删除（task-11 唯一需求）', () => {
  for (const text of DELETED) {
    it(`★★★ 「${text}」不出现在任何渲染结果里（无凭据）`, () => {
      /**
       * 无凭据态是最容易漏的：那里原本同时有 #1（hint）和 #2（引导语）。
       *
       * 🔁 反向验证：把任意一句加回 `displayTab()` → 对应本条红。
       */
      const box = displayTab(null, acts({ hasCredential: false }));
      expect(box.textContent ?? '', `「${text}」还在`).not.toContain(text);
    });

    it(`★★ 「${text}」不出现在任何渲染结果里（有凭据）`, () => {
      const box = displayTab(null, acts({ hasCredential: true }));
      expect(box.textContent ?? '').not.toContain(text);
    });
  }
});

describe('★★ 推荐流开关：有 label、**有 hint**（2026-12-04 用户要求加回描述）', () => {
  it('★★★ 开关的 label 还在（删的是说明，不是开关）', () => {
    const row = feedRow(displayTab(null, acts()));
    expect(row, '推荐流开关整块不见了').not.toBeNull();
    expect(row?.textContent ?? '').toContain('首页推荐流使用取流账号');
  });

  it('★★★ 开关有 `row-hint` 且文案为「将首页推荐流的卡片替换为取流账号拉取」', () => {
    const row = feedRow(displayTab(null, acts()));
    const hint = row?.querySelector('.row-hint')?.textContent ?? '';
    expect(hint, 'hint 节点不在（或文案被换掉）').toBe('将首页推荐流的卡片替换为取流账号拉取');
  });

  it('★★ 其它开关的 hint **不受影响**（只删推荐流那一处）', () => {
    /**
     * 防"删过头"：页内角标的 hint 是它的解释，用户没说要删。
     */
    const box = displayTab(null, acts());
    const all = [...box.querySelectorAll('.row-hint')].map((n) => n.textContent ?? '');
    expect(
      all.some((t) => t.includes('播放器右下角')),
      '角标开关的 hint 被误删了',
    ).toBe(true);
  });
});

/**
 * ## ⚠️ 2026-11-21（入口重排 C-2）：这里原来守的是
 * 「诊断入口**必须仍然存在**」两条断言：
 *
 * ```ts
 * const diag = [...box.querySelectorAll('.sub-entry')]
 *   .find((b) => b.textContent?.startsWith('诊断') === true);
 * expect(diag, '诊断入口被一起删掉了').toBeDefined();
 * expect(box.textContent ?? '').toContain('自检信息');
 * ```
 *
 * 它们**必然失效**：诊断入口已经不在 `displayTab()` 里了 —— 它提到了
 * `sheet-head` 的全局图标按钮（`.diag-open`，「自检信息 · 日志 · 导出」
 * 这句副标题也随之不再存在，图标按钮没有副标题）。
 *
 * ## 为什么要删而不是改写成"断言图标在"
 *
 * 本文件测的是 `displayTab()` 的**文案**（用 `displayTab` 拿一个 detached 的 box）。
 * `sheet-head` 是 `sidebar.ts` 的产物，在这个文件里根本拿不到 ——
 * 硬写就得 `mountSidebar()` 起一整个 shadow root，那已经不属于本文件的职责。
 *
 * 而"诊断入口还在"这件事必须继续被守住（它是排查 InPrivate 权限的唯一入口）。
 * 所以断言**搬到了**：
 *
 * - `panel-diag-wiring.test.ts`「任何 Tab 都能进诊断」—— 五个 Tab 逐个检查 `.diag-open` 存在
 * - `panel-diag-wiring.test.ts`「点头部诊断图标后…面板仍在钉住态」—— 端到端接线
 * - `ui-class-contract.test.ts` 的 `CONTRACT.浮层壳` 里的 `.diag-open` / `.sheet-actions`
 *
 * ⚠️ 删掉的只是**这个文件里的**两条断言，入口本身仍有三处在守 —— 不是"防删过头"失守。
 */
describe('★ 诊断入口**已搬走**（2026-11-21 入口重排 C-2）', () => {
  it('★ `displayTab()` 里**不再**有诊断入口（它去了 sheet-head）', () => {
    /**
     * 这是一条**否定**断言 —— 它守的是"搬家搬干净了"，不是"入口没了"。
     *
     * 为什么值得写：搬家的常见败笔是**复制**而不是移动（旧位置也留一份），
     * 那样同一个功能有两个入口，用户在不同位置看到不同状态时会以为其中一个坏了。
     *
     * 🔁 反向验证：把 `displayTab()` 里那个 `.sub-entry` 诊断按钮加回来 → 本条红。
     */
    const box = displayTab(null, acts());
    const diag = [...box.querySelectorAll('.sub-entry')].find(
      (b) => b.textContent?.startsWith('诊断') === true,
    );
    expect(diag, '显示 Tab 里还留着一个诊断入口 —— 搬家变成了复制').toBeUndefined();
  });

  it('★ 那句被删的引导文案也**不会**回来（现在整个诊断分区都不在本 Tab 里）', () => {
    const box = displayTab(null, acts());
    expect(box.textContent ?? '').not.toContain('自检信息');
  });
});

describe('★★ task-5 的判据**一个字都没回退**', () => {
  /**
   * ⚠️ 2026-11-27 23:06：无凭据时这个开关**不再灰掉**，改成"可点 → 跳「账号」Tab"
   * （ADR 0046 §三）。判据（`!hasCredential`）没变，变的是"做不了的时候给什么"。
   *
   * 本文件的主语是"删掉的文案"，这条顺手守住"可点"这件事 ——
   * 它**不是**在说文案，所以只断言 `disabled === false`。
   * 跳转行为的端到端用例在 `panel/proxy-usable-wiring.test.ts`。
   */
  it('★★ 无凭据 → 开关**可点**（不是灰掉，点了去账号页）', () => {
    const row = feedRow(displayTab(null, acts({ hasCredential: false })));
    expect(row?.querySelector('input')?.disabled).toBe(false);
  });

  it('★★★ 无凭据 + 开关原为开 → 仍然渲染成**关**（task-5 的生效状态逻辑）', () => {
    const row = feedRow(displayTab(null, acts({ hasCredential: false, feedAccountEnabled: true })));
    expect(row?.querySelector('input')?.checked, 'task-5 的"报告生效状态"被回退了').toBe(false);
  });

  it('★★ 有凭据 + 开 → 仍然渲染成开、可点', () => {
    const row = feedRow(displayTab(null, acts({ hasCredential: true, feedAccountEnabled: true })));
    const cb = row?.querySelector('input') as HTMLInputElement;
    expect(cb.checked).toBe(true);
    expect(cb.disabled).toBe(false);
  });
});
