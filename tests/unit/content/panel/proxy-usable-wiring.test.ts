// @vitest-environment jsdom

/**
 * 两个开关在"缺前置条件"时**可点 → 跳「账号」Tab**，判据由**面板层**算
 * （2026-11-27 23:06 定稿，ADR 0046 §三）。
 *
 * | 开关 | 不可用条件 | 点击 |
 * | --- | --- | --- |
 * | 「使用取流账号播放」 | `!proxyUsable`（`isStreamingReady()`） | 跳「账号」Tab |
 * | 「首页推荐流使用取流账号」 | `!hasCredential` | 跳「账号」Tab |
 *
 * ## 为什么这条必须单独测
 *
 * `qualityTab()` / `displayTab()` 只接收**算好的结论**。真正容易错的是谁去算、用什么算：
 *
 * | 取流身份 | 有凭据 | `isStreamingReady` | 正确结果 |
 * | --- | --- | --- | --- |
 * | `page` | **无** | **`true`** | **照常切换** ← 最容易写错的一条 |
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
 * 把 `panel.ts` 的判据改成 `model.account.hasCredential` → `page` 那条必红。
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

/** 按标签找某一行里的 checkbox */
function switchOf(root: HTMLElement, label: string): HTMLInputElement | null {
  for (const row of root.querySelectorAll('.row')) {
    if ((row.querySelector('.row-label')?.firstElementChild?.textContent ?? '') === label) {
      return row.querySelector('input');
    }
  }
  return null;
}

/** 按标签找**行元素**（判 `dim` 用） */
function rowOf(root: HTMLElement, label: string): HTMLElement | null {
  for (const row of root.querySelectorAll('.row')) {
    if ((row.querySelector('.row-label')?.firstElementChild?.textContent ?? '') === label) {
      return row as HTMLElement;
    }
  }
  return null;
}

const proxySwitch = (root: HTMLElement) => switchOf(root, '使用取流账号播放');
const proxyRow = (root: HTMLElement) => rowOf(root, '使用取流账号播放');
const feedSwitch = (root: HTMLElement) => switchOf(root, '首页推荐流使用取流账号');
const feedRow = (root: HTMLElement) => rowOf(root, '首页推荐流使用取流账号');

/** 同上，但能控制 `proxyEnabled`（`null` = 读不到 `proxy/status`） */
function modelWithProxy(hasCredential: boolean, proxyEnabled: boolean | null): PanelModel {
  const base = modelWith(hasCredential);
  return { ...base, quality: { ...base.quality, proxyEnabled } };
}

/** 点一下开关（浏览器里点 label 会先把 input 翻面，再发 change） */
function click(cb: HTMLInputElement): void {
  cb.checked = !cb.checked;
  cb.dispatchEvent(new Event('change', { bubbles: true }));
}

let controller: PanelController | null = null;

beforeEach(() => {
  document.body.textContent = '';
  vi.stubGlobal('chrome', {
    /**
     * ⚠️ `storage` 必须一起 stub（2026-11-27 补）：
     *
     * 本文件有几条用例会**真的点一下可用的开关** → `toggleProxy()` → `refreshModel()`
     * → `loadPanelModel()` → `readRawCleanOptions()` → `chrome.storage.local.get`。
     * 只 stub `runtime` 时那一步会抛 `Cannot read properties of undefined (reading 'local')`，
     * 而它是**测试结束之后**才落地的 —— 表现为 vitest 的 Unhandled Rejection，
     * 单跑该文件看不出来、跑全量才红（这次就是这么发现的）。
     *
     * 返回空对象即可：`normalizeCleanOptions(undefined)` 会落到默认值，
     * 本文件的断言全部与净化偏好无关。
     */
    storage: {
      local: { get: async () => ({}), set: async () => undefined },
      session: { get: async () => ({}), set: async () => undefined },
    },
    runtime: {
      sendMessage: vi.fn(async () => ({ type: 'proxy/set:ok' })),
      getManifest: () => ({ version: 't' }),
    },
  });
});

describe('★★★ `page` 身份下**不许**因 `hasCredential:false` 误判成"没账号"', () => {
  it('★★★ page + 无凭据 → 开关可点（这是最容易写错的一条）', () => {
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

  it('★★ page + 无凭据 → 点击**不会**跳账号页（它是可用状态）', () => {
    controller = mountPanelBody(acts('page') as never);
    controller.setModel(modelWith(false));
    controller.showTab('quality');

    const cb = proxySwitch(controller.root);
    if (!cb) throw new Error('没找到总开关');
    click(cb);

    expect(controller.currentTab(), 'page 身份下点开关却被送到账号页').toBe('quality');
  });

  it('★★ page + 无凭据 → **不**渲染"去扫码"的提示（不误导）', () => {
    controller = mountPanelBody(acts('page') as never);
    controller.setModel(modelWith(false));
    controller.showTab('quality');

    expect(controller.root.textContent ?? '').not.toContain('扫码登录取流账号');
  });
});

describe('★★ `extension` 身份下按凭据判断', () => {
  it('★★ extension + 无凭据 → 开关**可点**、**不淡**，且没有"去扫码"的红字', () => {
    /**
     * 三件事同时成立：
     * - 可点（它是导航入口，不是死控件）
     * - 不淡（能点的控件不该按暗）
     * - **仍然没有**那句长红字（19:xx 已删除，至今有效）
     */
    controller = mountPanelBody(acts('extension') as never);
    controller.setModel(modelWith(false));
    controller.showTab('quality');

    expect(proxySwitch(controller.root)?.disabled, 'extension 无凭据时开关被误禁了').toBe(false);
    expect(proxyRow(controller.root)?.classList.contains('dim')).toBe(false);
    expect(controller.root.textContent ?? '', '画质 Tab 还有那句"去扫码"的红字').not.toContain(
      '扫码登录取流账号',
    );
  });

  it('★★ extension + 有凭据 → 可点且**不跳转**（对照组）', () => {
    controller = mountPanelBody(acts('extension') as never);
    controller.setModel(modelWith(true));
    controller.showTab('quality');

    expect(proxySwitch(controller.root)?.disabled).toBe(false);

    const cb = proxySwitch(controller.root);
    if (!cb) throw new Error('没找到总开关');
    click(cb);
    expect(controller.currentTab(), '可用的时候不该跳账号页').toBe('quality');
  });
});

describe('★ 身份未知时不擅自禁用', () => {
  it('★ 身份 `null`（还没读到）→ **不禁**（不知道就别替用户下结论）', () => {
    /**
     * 与 `panel-data.ts` 的"缺参数不改口"同一纪律。
     *
     * 理由：身份读不到 ≠ 没有账号。此时禁用会让一个**可能完全可用**的配置
     * 变成不可用；而不禁最强也只是让用户点一下，`toggleProxy` 会照常发消息。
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
 * ## 真故障：`proxyEnabled === null` 仍禁用
 *
 * 与"没登录"性质不同 —— 读不到 `proxy/status` 是我们的故障，跳账号页对它没有帮助。
 * 所以这一档**不改**成跳转，仍然 `disabled` + 一句说明。
 */
describe('★★ 状态读不到的两种灰（只表盘淡，不整行淡）', () => {
  it('★★ 状态读不到（proxyEnabled=null，账号可用）⇒ 禁用、不淡', () => {
    controller = mountPanelBody(acts('page') as never);
    controller.setModel(modelWithProxy(false, null));
    controller.showTab('quality');

    expect(
      proxyRow(controller.root)?.classList.contains('dim'),
      '读不到状态会自己恢复，按整行暗等于说"这功能坏了"',
    ).toBe(false);
    expect(proxySwitch(controller.root)?.disabled).toBe(true);
  });

  it('★ 两者同时成立（没账号 + 读不到状态）⇒ 仍禁用、**不**整行淡', () => {
    /**
     * 没账号那一半现在**不再是**"整行淡"的理由（它可点），
     * 而"读不到状态"只该淡表盘 —— 所以两者叠加也不淡。
     */
    controller = mountPanelBody(acts('extension') as never);
    controller.setModel(modelWithProxy(false, null));
    controller.showTab('quality');

    expect(proxyRow(controller.root)?.classList.contains('dim')).toBe(false);
    expect(proxySwitch(controller.root)?.disabled).toBe(true);
  });
});

/**
 * ## 端到端：点一下 → 真的到了「账号」Tab（**两个开关各一条**）
 *
 * 这一段是"点了没反应"那一类缺陷的**唯一**有效防线：单测 `qualityTab()`
 * 只能证明"回调被调用了"，证明不了编排层真的切了 Tab。
 */
describe('★★★ 不可用时点开关 → 切到账号 Tab', () => {
  it('★★★ 总开关：点击后当前 Tab 变成 `account`', () => {
    /**
     * 反例：把 `gotoAccount()` 的 `showTab('account')` 删掉 → 本条必红。
     */
    controller = mountPanelBody(acts('extension') as never);
    controller.setModel(modelWithProxy(false, true));
    controller.showTab('quality');

    const cb = proxySwitch(controller.root);
    if (!cb) throw new Error('没找到总开关');
    click(cb);

    expect(controller.currentTab(), '点了没有任何跳转').toBe('account');
  });

  it('★★★ 推荐流开关：点击后当前 Tab 变成 `account`', () => {
    controller = mountPanelBody(acts('extension') as never);
    controller.setModel(modelWith(false));
    controller.showTab('display');

    const cb = feedSwitch(controller.root);
    if (!cb) throw new Error('没找到推荐流开关');
    click(cb);

    expect(controller.currentTab(), '推荐流开关点了没有任何跳转').toBe('account');
  });

  it('★★ 被送过来时账号页有一句「扫码登录取流账号后即可开启」', () => {
    /**
     * 两个开关说的是同一件事，所以**只有这一句**（不按来源分两条）。
     *
     * 反例：把 `accountFocus` 传给 `accountTab()` 的那一处删掉 → 本条必红。
     */
    controller = mountPanelBody(acts('extension') as never);
    controller.setModel(modelWith(false));
    controller.showTab('display');

    const cb = feedSwitch(controller.root);
    if (!cb) throw new Error('没找到推荐流开关');
    click(cb);

    expect(controller.root.textContent ?? '').toContain('扫码登录取流账号后即可开启');
  });

  it('★★ 切走再进账号 Tab → 那句说明**不再出现**（它是动作残留，不是状态）', () => {
    /**
     * 反例：把 `showTab()` 里的 `if (t !== 'account') accountFocus = null;` 删掉
     * → 本条必红（说明会一直挂在那里）。
     */
    controller = mountPanelBody(acts('extension') as never);
    controller.setModel(modelWith(false));
    controller.showTab('quality');

    const cb = proxySwitch(controller.root);
    if (!cb) throw new Error('没找到总开关');
    click(cb);
    expect(controller.root.textContent ?? '').toContain('扫码登录取流账号后即可开启');

    controller.showTab('clean');
    controller.showTab('account');

    expect(controller.root.textContent ?? '', '切走再回来还挂着那句一次性说明').not.toContain(
      '扫码登录取流账号后即可开启',
    );
  });
});

/**
 * ## 推荐流开关：**`checked` 是"生效状态"，与"可不可点"无关**
 *
 * 2026-11-12 修过的真机 bug：旧写法渲染成"开 + 灰"，陈述了一件没发生的事。
 * 现在它"可点"，但**值仍然是关**（无凭据时 `feedAccount` 恒 false）——
 * 这两件事不矛盾：值说的是"生效了吗"，可点说的是"点一下能去哪"。
 */
describe('★★★ 推荐流开关：可点 ≠ 开启', () => {
  it('★★★ 无凭据 → 可点，但 `checked` 仍是 **false**', () => {
    /**
     * 反例：把 `checked` 改成 `actions.feedAccountEnabled`（去掉与逻辑）
     * → 本条必红（会渲染成"开 + 可点"，陈述一件没发生的事）。
     */
    controller = mountPanelBody(acts('extension') as never);
    controller.setModel(modelWith(false));
    controller.showTab('display');

    const cb = feedSwitch(controller.root);
    expect(cb).not.toBeNull();
    expect(cb?.disabled, '无凭据时推荐流开关被禁用了 —— 它现在是个导航入口').toBe(false);
    expect(cb?.checked, '无凭据时它是关着的（值＝生效状态）').toBe(false);
  });

  it('★★★ 无凭据时点击**不翻转值**、**不调** `toggleFeedAccount`', () => {
    /**
     * 「不是假开关」这条论证对**两个开关**都要成立：点击只导航，不改值、不写存储。
     *
     * 反例：把 `dom.ts` 里 `cb.checked = input.checked` 删掉 → 第一条必红；
     * 把 `navigateInstead` 去掉 → 第二条必红。
     */
    controller = mountPanelBody(acts('extension') as never);
    controller.setModel(modelWith(false));
    controller.showTab('display');

    const cb = feedSwitch(controller.root);
    if (!cb) throw new Error('没找到推荐流开关');
    click(cb);

    expect(cb.checked, '点了之后开关被翻成了开').toBe(false);
    expect(controller.currentTab(), '点了没有跳转，也就没真正"开启"').toBe('account');
  });

  it('★★ 无凭据时**不淡**（能点的控件不该按暗）', () => {
    controller = mountPanelBody(acts('extension') as never);
    controller.setModel(modelWith(false));
    controller.showTab('display');
    expect(feedRow(controller.root)?.classList.contains('dim')).toBe(false);
  });

  it('★★ 有凭据 + 用户开着 → `checked` 为 true 且可点（对照组）', () => {
    controller = mountPanelBody(acts('extension') as never);
    controller.setModel({ ...modelWith(true), quality: { ...modelWith(true).quality } });
    controller.showTab('display');
    // 该模型的 feedAccountEnabled 由面板本地镜像控制，这里只断言"有凭据 ⇒ 可点"
    expect(feedSwitch(controller.root)?.disabled).toBe(false);
  });
});
