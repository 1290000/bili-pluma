// @vitest-environment jsdom

/**
 * 三句**常驻红字**在全仓渲染结果里不再出现（2026-11-27，ADR 0046 §三）。
 *
 * ## 为什么要单独一个文件
 *
 * 三句话分别属于三个不同的渲染函数（`qualityTab` / `displayTab` / `accountTab`），
 * 而它们被删掉的理由**是同一条**：都在用"没登录扩展账号"解释一件事，
 * 而新裁决是**不登录也是正常用法**（`docs/decisions/0034-dual-account-demoted-from-headline.md`）。
 *
 * 分散在三个文件里断言，下一次改动只会修其中一个 —— 那正是"三处同一句话"的典型漏改。
 * 所以这里**把所有状态铺开**，一次查三句（外加第四句同类红字）。
 *
 * ## 断言口径
 *
 * 不查"某个元素不存在"（那会漏掉"换个元素又加回来"），
 * 直接查 `textContent` —— 用户能看到的全部文字。
 *
 * ⚠️ 上面这段说明里**故意不写原句**，避免"在测试里把要删的话再写一遍"
 * 那种反向效果。原句见 ADR 0046 §三 的第一张表。
 */

import { describe, expect, it } from 'vitest';

import { accountTab, displayTab, qualityTab } from '../../../../src/content/panel/tabs';
import type { AccountView, QualityView } from '../../../../src/content/panel/panel-data';
import type { StreamingIdentity } from '../../../../src/shared/constants/streaming-identity';

/**
 * 三句被删除的常驻红字的**特征片段**（不是整句 —— 整句一改就漏）。
 *
 * 用片段而不是整句的理由：即便有人改动标点或破折号把它们"改回来"，
 * 只要还是那句话，片段就命中。
 */
const BANNED = [
  /** ① 画质 Tab：总开关禁用时那句 */
  '还没有可用的取流账号',
  /** ② 显示 Tab：角标开关禁用时那句 */
  '角标才会出现',
  /** ③ 账号 Tab：未配置时那句 */
  '还没有配置取流账号',
  /**
   * ④ 同类：显示 Tab 的另一句（`page` 身份时）。**不在任务卡列的三句里**，
   * 但它与 ② 是同一条判据的两个分支，一起删的，所以一起守。
   */
  '角标只在扩展接管生效时出现',
] as const;

function quality(overrides: Partial<QualityView> = {}): QualityView {
  return {
    pill: '已接管',
    tone: 'good',
    line: null,
    unlock: null,
    proxyEnabled: true,
    pageKind: 'play',
    ...overrides,
  };
}

function qualityActs(overrides: Record<string, unknown> = {}) {
  return {
    toggleProxy: () => undefined,
    proxyUsable: true,
    /** 2026-11-27 23:06：没账号时开关"可点 → 跳账号页"。本文件只查文案 */
    gotoAccount: () => undefined,
    pcdnFilterEnabled: false as boolean | null,
    pcdnFilterReadFailed: false,
    togglePcdnFilter: () => undefined,
    copyBv: () => undefined,
    ...overrides,
  };
}

function displayActs(overrides: Record<string, unknown> = {}) {
  return {
    toggleBadge: () => undefined,
    feedAccountEnabled: false,
    toggleFeedAccount: () => undefined,
    hasCredential: false,
    /** 2026-11-27 23:06：无凭据时推荐流开关"可点 → 跳账号页". 本文件只查文案 */
    gotoAccount: () => undefined,
    badgeReadFailed: false,
    /** 评论 IP 属地开关（ADR 0049）：与本文件断言无关，给"关着" */
    commentIpEnabled: false,
    toggleCommentIp: () => undefined,
    ambilightEnabled: false,
    toggleAmbilight: () => undefined,
    ambilightDiffusion: 'gaussian' as const,
    setAmbilightDiffusion: () => undefined,
    ...overrides,
  };
}

function account(overrides: Partial<AccountView> = {}): AccountView {
  return {
    primary: { uname: '主账号', level: 6, loggedIn: 'yes', source: 'live' },
    playback: null,
    unknown: false,
    hasCredential: false,
    needsLogin: true,
    proxyEnabled: true,
    ...overrides,
  };
}

function accountActs(identity: StreamingIdentity | null) {
  return {
    login: () => undefined,
    logout: async () => ({ ok: true }),
    streamingIdentity: identity,
    toggleStreamingIdentity: () => undefined,
    notifyResult: () => undefined,
  };
}

function textOf(el: HTMLElement): string {
  return el.textContent ?? '';
}

describe('★★★ 画质 Tab：任何状态都不出现那两句', () => {
  it('★★★ proxyUsable=false + 各种 proxyEnabled → 一句都没有', () => {
    for (const proxyEnabled of [true, false, null] as const) {
      const box = qualityTab(quality({ proxyEnabled }), qualityActs({ proxyUsable: false }));
      for (const phrase of BANNED) {
        expect(
          textOf(box),
          `proxyEnabled=${String(proxyEnabled)} 出现了「${phrase}」`,
        ).not.toContain(phrase);
      }
    }
  });

  it('★★ proxyUsable=true → 同样一句都没有（对照组）', () => {
    const box = qualityTab(quality(), qualityActs({ proxyUsable: true }));
    for (const phrase of BANNED) {
      expect(textOf(box)).not.toContain(phrase);
    }
  });
});

describe('★★★ 显示 Tab：任何状态都不出现那两句', () => {
  it('★★★ 所有 badgeEnabled × badgeReadFailed × hasCredential 组合', () => {
    /**
     * 组合铺开是有意的：被删的两句分别挂在
     * 「`page` 身份」与「没凭据」两个分支上。只测一种组合会让另一个分支无人承重
     * （ADR 0045 §3.3 记过同类事故：对照组没覆盖被测条件能命中的那一维）。
     */
    for (const badgeEnabled of [true, false, null] as const) {
      for (const readFailed of [true, false]) {
        for (const hasCredential of [true, false]) {
          const box = displayTab(
            badgeEnabled,
            displayActs({ badgeReadFailed: readFailed, hasCredential }),
          );
          for (const phrase of BANNED) {
            expect(
              textOf(box),
              `badge=${String(badgeEnabled)} readFailed=${String(readFailed)} hasCred=${String(hasCredential)} 出现了「${phrase}」`,
            ).not.toContain(phrase);
          }
        }
      }
    }
  });
});

describe('★★★ 账号 Tab：任何状态都不出现那两句', () => {
  const views: [string, AccountView][] = [
    ['未登录', account()],
    ['读失败', { ...account(), unknown: true }],
    ['有凭据无资料', { ...account(), hasCredential: true, needsLogin: false }],
    [
      '已配置',
      {
        ...account(),
        hasCredential: true,
        needsLogin: false,
        playback: {
          uname: '取流昵称',
          mid: 1,
          vipLabel: 'annual',
          expireAt: null,
          healthy: true,
          checkedAt: 0,
          reason: null,
        },
      },
    ],
  ];

  it('★★★ 四种账号形态 × 三种身份 → 一句都没有', () => {
    /**
     * ⚠️ 2026-11-27 22:42：`accountTab()` 的 `focus` 参数已随"可点跳转"机制一起拆除，
     * 所以这里少了一层循环。**状态维度不能跟着缩** —— 身份三态 × 账号四态是本文件的
     * 承重面（被删的句子分别挂在"没凭据"与 `page` 身份两个分支上）。
     */
    for (const [name, view] of views) {
      for (const identity of ['extension', 'page', null] as const) {
        const box = accountTab(view, Date.now(), 'play', accountActs(identity));
        for (const phrase of BANNED) {
          expect(
            textOf(box),
            `${name} / identity=${String(identity)} 出现了「${phrase}」`,
          ).not.toContain(phrase);
        }
      }
    }
  });
});

/**
 * ## 反向守卫：仍然必须保留的**真故障**文案
 *
 * 「删红字」删的是**用"没登录"解释一件事**的那一类。
 * 真故障（读不到设置 / 状态）必须继续说话 —— 否则就成了"只灰不说"，
 * 而那才是 ADR 0046 §三 明确说不许违反的东西。
 */
describe('★★ 真故障的文案**不许**跟着被删掉', () => {
  it('★★ proxyEnabled=null → 「状态读取失败，暂时无法切换」还在', () => {
    const box = qualityTab(quality({ proxyEnabled: null }), qualityActs());
    expect(textOf(box)).toContain('状态读取失败，暂时无法切换');
  });

  it('★★ badgeReadFailed → 「读不到角标开关的当前设置」还在', () => {
    const box = displayTab(null, displayActs({ badgeReadFailed: true }));
    expect(textOf(box)).toContain('读不到角标开关的当前设置');
  });

  it('★★ unknown → 「账号信息读取失败，稍后重试」还在', () => {
    const box = accountTab(
      account({ unknown: true }),
      Date.now(),
      'play',
      accountActs('extension'),
    );
    expect(textOf(box)).toContain('账号信息读取失败，稍后重试');
  });
});
