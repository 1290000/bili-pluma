// @vitest-environment jsdom

/**
 * 总开关的"这一次点了会发生什么"由**面板层**算，判据走 `isStreamingReady()`。
 *
 * ## ⚠️ 2026-11-27 口径变更（ADR 0046 §三）
 *
 * `qualityTab()` 只接收**算好的结论**（`proxyUsable`）。它现在的含义从
 * "能不能点"变成"点了是**切换**还是**跳账号页**"：
 *
 * | 取流身份 | 有凭据 | `isStreamingReady` | 正确结果 |
 * | --- | --- | --- | --- |
 * | `page` | **无** | **`true`** | 照常切换 ← 最容易写错的一条 |
 * | `extension` | 有 | `true` | 照常切换 |
 * | `extension` | 无 | `false` | **可点 → 跳「账号」Tab** |
 *
 * ⚠️ **`page` 身份下 `hasCredential` 恒为 `false`**。若判据写成 `hasCredential`，
 * 一个**完全可用**的配置会被判成"没账号"，用户每次点开关都被送到账号页 ——
 * 这是 `isStreamingReady()` 被抽出来的原因
 * （`streaming-identity.ts`：「这是一条判据，只许有一处实现」）。
 *
 * ## 反向验证
 *
 * 把 `panel.ts` 的判据改成 `model.account.hasCredential` → `page` 那条必红
 * （它会被当成"没账号"，点击后跳到账号页而不是切换）。
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { mountPanelBody } from '../../../../src/content/panel/panel';
import type { PanelController } from '../../../../src/content/panel/panel';
import type { PanelModel } from '../../../../src/content/panel/panel-data';
import type { StreamingIdentity } from '../../../../src/shared/constants/streaming-identity';

function modelWith(hasCredential: boolean): PanelModel {
  return {
    quality: {
      pill: '已接管',
      tone: 'good',
      line: null,
      unlock: null,
      proxyEnabled: true,
      pageKind: 'play',
    },
    clean: null,
    account: {
      primary: { uname: '主账号', level: 6, loggedIn: 'yes', source: 'live' },
      playback: null,
      unknown: false,
      hasCredential,
      needsLogin: !hasCredential,
      proxyEnabled: true,
    },
    pageKind: 'play',
    pageStateKind: 'ok',
    pageView: null,
    bv: { kind: 'not-play-page' },
  };
}

function acts(identity: StreamingIdentity | null) {
  return {
    login: () => undefined,
    logout: async () => ({ ok: true }),
    streamingIdentity: identity,
    toggleStreamingIdentity: () => undefined,
    feedAccountEnabled: false,
    toggleFeedAccount: () => undefined,
    currentStreamingIdentity: () => identity,
  };
}

function proxySwitch(root: HTMLElement): HTMLInputElement | null {
  for (const row of root.querySelectorAll('.row')) {
    if (
      (row.querySelector('.row-label')?.firstElementChild?.textContent ?? '') === '自动接管取流'
    ) {
      return row.querySelector('input');
    }
  }
  return null;
}

/** 同上，但能控制 `proxyEnabled`（`null` = 读不到 `proxy/status`） */
function modelWithProxy(hasCredential: boolean, proxyEnabled: boolean | null): PanelModel {
  const base = modelWith(hasCredential);
  return { ...base, quality: { ...base.quality, proxyEnabled } };
}

/** 取「自动接管取流」那一行的**行元素**（不是开关） */
function proxyRow(root: HTMLElement): HTMLElement | null {
  for (const row of root.querySelectorAll('.row')) {
    if (
      (row.querySelector('.row-label')?.firstElementChild?.textContent ?? '') === '自动接管取流'
    ) {
      return row as HTMLElement;
    }
  }
  return null;
}

let controller: PanelController | null = null;

beforeEach(() => {
  document.body.textContent = '';
  vi.stubGlobal('chrome', {
    runtime: {
      sendMessage: vi.fn(async () => ({ type: 'proxy/set:ok' })),
      getManifest: () => ({ version: 't' }),
    },
  });
});

describe('★★★ `page` 身份下**不许**因 `hasCredential:false` 误禁总开关', () => {
  it('★★★ page + 无凭据 → 开关**可点**（这是最容易写错的一条）', () => {
    /**
     * `page` 身份 = 用浏览器当前登录态取流，**本就不需要**扩展存凭据。
     * 此时 `hasCredential` 恒为 `false`，但功能完全可用。
     *
     * 反例：把 `panel.ts` 的判据改成 `model.account.hasCredential`
     * → 本条必红（开关被误禁）。
     */
    controller = mountPanelBody(acts('page') as never);
    controller.setModel(modelWith(false));
    controller.showTab('quality');

    expect(proxySwitch(controller.root)?.disabled, 'page 身份本该完全可用，开关却被误禁了').toBe(
      false,
    );
  });

  it('★★ page + 无凭据 → **不**渲染"去扫码"的提示（不误导）', () => {
    controller = mountPanelBody(acts('page') as never);
    controller.setModel(modelWith(false));
    controller.showTab('quality');

    expect(controller.root.textContent ?? '').not.toContain('扫码登录取流账号');
  });
});

describe('★★ `extension` 身份下按凭据判断', () => {
  it('★★ extension + 无凭据 → 开关**可点**，且不渲染任何"去扫码"的红字', () => {
    /**
     * 旧口径是"灰 + 说明原因"。新口径是"可点 → 跳过去"，那两句红字整条删除
     * （ADR 0046 §三）。断言里保留 `扫码登录取流账号` 的**反向**检查：
     * 它在引导卡里仍然会出现，但**不该**出现在画质 Tab。
     */
    controller = mountPanelBody(acts('extension') as never);
    controller.setModel(modelWith(false));
    controller.showTab('quality');

    expect(proxySwitch(controller.root)?.disabled, 'extension 无凭据时开关被误禁了').toBe(false);
    expect(controller.root.textContent ?? '', '画质 Tab 还有那句"去扫码"的红字').not.toContain(
      '扫码登录取流账号',
    );
  });

  it('★★ extension + 有凭据 → 可点', () => {
    controller = mountPanelBody(acts('extension') as never);
    controller.setModel(modelWith(true));
    controller.showTab('quality');

    expect(proxySwitch(controller.root)?.disabled).toBe(false);
  });
});

describe('★ 身份未知时不擅自禁用', () => {
  it('★ 身份 `null`（还没读到）→ **不禁**（不知道就别替用户下结论）', () => {
    /**
     * 与 `panel-data.ts` 的"缺参数不改口"同一纪律。
     *
     * 理由：身份读不到 ≠ 没有账号。此时禁用会让一个**可能完全可用**的配置
     * 变成不可用；而不禁最强也只是让用户点一下，`toggleProxy` 照常发消息。
     *
     * 反例：把 `known === null ||` 删掉（当成 `extension` 处理）→ 本条可能红。
     */
    controller = mountPanelBody(acts(null) as never);
    controller.setModel(modelWith(false));
    controller.showTab('quality');

    expect(proxySwitch(controller.root)?.disabled, '身份未知就擅自禁用了').toBe(false);
  });
});

/**
 * 「灰法」：**两种灰不是一回事**（2026-11-17）。
 *
 * `switchRow` 的 `disabled` 只表盘淡（**此刻**不可操作，会自己恢复），
 * `dim` 整行淡（**本质**不可用，得先去满足依赖）。
 *
 * ## ⚠️ 2026-11-27：`dim` 在这个开关上**整条去掉**（ADR 0046 §三）
 *
 * 旧口径把「没有可用账号」判成"本质不可用 ⇒ 整行淡"。可那一类现在**可点**
 * （点了跳账号页）—— 把一个能点的控件按暗，比不禁用更让人困惑。
 *
 * 剩下唯一会禁用的形态是「状态读不到」，而它属于"此刻不可操作"（会自己恢复），
 * 本来就只该淡表盘。所以现在**任何情况都不整行淡** —— 这条断言很便宜，
 * 却能挡住"顺手把 dim 加回来"。
 */
describe('★★ 总开关**任何情况都不整行淡**', () => {
  it('★★ extension + 无凭据（proxyUsable=false）⇒ 不淡、**不禁用**', () => {
    controller = mountPanelBody(acts('extension') as never);
    controller.setModel(modelWithProxy(false, true));
    controller.showTab('quality');

    expect(proxyRow(controller.root)?.classList.contains('dim'), '能点的控件不该按暗').toBe(false);
    expect(proxySwitch(controller.root)?.disabled).toBe(false);
  });

  it('★★ 状态读不到（proxyEnabled=null，账号可用）⇒ 不淡，但**禁用**', () => {
    // `page` 身份 ⇒ isStreamingReady 为 true ⇒ proxyUsable=true
    controller = mountPanelBody(acts('page') as never);
    controller.setModel(modelWithProxy(false, null));
    controller.showTab('quality');

    expect(
      proxyRow(controller.root)?.classList.contains('dim'),
      '读不到状态会自己恢复，按整行暗等于说"这功能坏了"',
    ).toBe(false);
    // 但它此刻确实不可操作 ⇒ 仍然禁用（表盘淡）
    expect(proxySwitch(controller.root)?.disabled).toBe(true);
  });

  it('★ 两者同时成立（没账号 + 读不到状态）⇒ 不淡，且仍禁用（读不到是真故障）', () => {
    controller = mountPanelBody(acts('extension') as never);
    controller.setModel(modelWithProxy(false, null));
    controller.showTab('quality');

    expect(proxyRow(controller.root)?.classList.contains('dim')).toBe(false);
    expect(proxySwitch(controller.root)?.disabled).toBe(true);
  });

  it('★ 有凭据且状态正常 ⇒ 不淡、可点', () => {
    controller = mountPanelBody(acts('extension') as never);
    controller.setModel(modelWithProxy(true, true));
    controller.showTab('quality');

    expect(proxyRow(controller.root)?.classList.contains('dim')).toBe(false);
    expect(proxySwitch(controller.root)?.disabled).toBe(false);
  });
});

/**
 * ## 端到端：点一下 → 真的到了「账号」Tab，并且扫码入口被高亮（ADR 0046 §三 / §五）
 *
 * 这一段是"点了没反应"那一类缺陷的**唯一**有效防线：单测 `qualityTab()` 只能证明
 * 回调被调用了，证明不了编排层真的切了 Tab、账号页真的收到了那个一次性焦点。
 */
describe('★★★ 没账号时点总开关 → 切到账号 Tab 并高亮扫码入口', () => {
  it('★★★ 点击后当前 Tab 变成 `account`，且渲染出 `.acct-intro`', () => {
    /**
     * 反例：把 `gotoAccount` 的 `showTab('account')` 删掉（只置焦点不切 Tab）
     * → 第一条断言必红。
     */
    controller = mountPanelBody(acts('extension') as never);
    controller.setModel(modelWithProxy(false, true));
    controller.showTab('quality');

    const cb = proxySwitch(controller.root);
    if (!cb) throw new Error('没找到总开关');
    cb.checked = !cb.checked;
    cb.dispatchEvent(new Event('change', { bubbles: true }));

    expect(controller.currentTab(), '点了没有任何跳转').toBe('account');
    expect(controller.root.querySelector('.acct-intro'), '账号页没给出引导卡').not.toBeNull();
  });

  it('★★★ 账号页收到一次性说明「扫码登录后即可开启自动接管取流」', () => {
    /**
     * 用户是被"传送"过来的，必须知道**为什么到了这里**。
     *
     * 反例：把 `accountFocus` 传给 `accountTab()` 的那一处删掉 → 本条必红。
     */
    controller = mountPanelBody(acts('extension') as never);
    controller.setModel(modelWithProxy(false, true));
    controller.showTab('quality');

    const cb = proxySwitch(controller.root);
    if (!cb) throw new Error('没找到总开关');
    cb.checked = !cb.checked;
    cb.dispatchEvent(new Event('change', { bubbles: true }));

    expect(controller.root.textContent ?? '').toContain('扫码登录后即可开启自动接管取流');
  });

  it('★★ 切走再进账号 Tab → 一次性说明**不再出现**（它是动作残留，不是状态）', () => {
    /**
     * 反例：把 `showTab()` 里的 `if (t !== 'account') accountFocus = null;` 删掉
     * → 本条必红（说明会一直挂在那里）。
     */
    controller = mountPanelBody(acts('extension') as never);
    controller.setModel(modelWithProxy(false, true));
    controller.showTab('quality');

    const cb = proxySwitch(controller.root);
    if (!cb) throw new Error('没找到总开关');
    cb.checked = !cb.checked;
    cb.dispatchEvent(new Event('change', { bubbles: true }));
    expect(controller.root.textContent ?? '').toContain('扫码登录后即可开启自动接管取流');

    controller.showTab('clean');
    controller.showTab('account');

    expect(controller.root.textContent ?? '', '切走再回来还挂着那句一次性说明').not.toContain(
      '扫码登录后即可开启自动接管取流',
    );
  });
});
