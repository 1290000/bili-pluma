// @vitest-environment jsdom

/**
 * 没有可用取流账号时，画质总开关**不再灰掉**，而是"可点 → 跳账号页"。
 *
 * ## ⚠️ 本文件的口径**整篇反转了**（2026-11-27，ADR 0046 §三）
 *
 * 旧口径（2026-11-12，task-10）来自用户当时的原话：
 *
 * > 「可以保留这个开关原本的状态，但是因为退出了扩展账号所以这个开关
 * > 即便是开着也是没有用了，所以整个开关应变为灰色不可点击」
 *
 * 现在只剩**前半句**（保留状态）成立。后半句被后面的实测反馈推翻：
 * 用户面对的是一个**点不动的开关** + 一句**没人读的红字**，只会以为它坏了。
 * 而"去扫码"本来就是他唯一能做的一步 —— 让控件直接把他送过去。
 *
 * | 状态 | 旧 | 新 |
 * | --- | --- | --- |
 * | `!proxyUsable`（没账号） | 禁用 + `proxyDisabledReason` 一句红字 | **可点**、值不翻转、点击跳「账号」Tab |
 * | `proxyEnabled === null`（读不到状态） | 禁用 + 「读取失败」 | **不变**（真故障，跳转修不好它） |
 *
 * ## 三种可用性必须区分（判据只许有一处实现）
 *
 * | 取流身份 | 有凭据 | `isStreamingReady` | 开关 |
 * | --- | --- | --- | --- |
 * | `page` | 无 | `true` | 可点（本就不需要扩展参与） |
 * | `extension` | 有 | `true` | 可点 |
 * | `extension` | 无 | `false` | 可点 → **跳账号页** |
 *
 * ⚠️ **`page` 身份下 `hasCredential` 恒为 `false`** —— 只看 `hasCredential`
 * 会把一个**完全可用**的配置误判成"没账号"（判据在 `panel.ts` 走 `isStreamingReady()`）。
 *
 * ## 仍然成立的纪律
 *
 * - 控件**不许消失** —— 消失了用户以为功能没做
 * - 开关**值不许改** —— 用户设的是"开"，就画"开"（功能暂不生效，但那是另一句话）
 */

import { describe, expect, it, vi } from 'vitest';

import { qualityTab } from '../../../../src/content/panel/tabs';
import type { QualityView } from '../../../../src/content/panel/panel-data';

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

function acts(overrides: Record<string, unknown> = {}) {
  return {
    toggleProxy: () => undefined,
    proxyUsable: true,
    /** 没账号时"点了跳账号页"的出口。判据在 `panel.ts`，本文件只验接线 */
    gotoAccount: () => undefined,
    /**
     * 屏蔽 PCDN（2026-11-21 从「显示」Tab 迁到「画质」Tab，入口重排 C-1）。
     *
     * 本文件测的是**总开关**的可点性，与 PCDN 无关 —— 所以给"已读到、关着"，
     * 让那个开关渲染成一个可点控件（「还没读到」态有专门的用例，在
     * `panel-tabs.test.ts` 的画质 Tab 那一组）。
     *
     * ⚠️ 这三个字段是 `qualityTab` 的**必填**参数（不是可选）：漏了就是 TS 报错，
     * 这正是我们要的 —— 加参数时所有调用点都必须被编译器点一遍。
     */
    pcdnFilterEnabled: false as boolean | null,
    pcdnFilterReadFailed: false,
    togglePcdnFilter: () => undefined,
    /** 第 4 步（2026-11-23）：`copyBv` 必填，本组测总开关可点性，与复制无关 */
    copyBv: () => undefined,
    ...overrides,
  };
}

/** 找到总开关那一行的 checkbox */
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

/** 找到总开关那一行的 `label.row`（判 dim 用） */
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

/** 模拟用户点一下开关（浏览器里点 label 会先把 input 翻面，再发 change） */
function clickSwitch(cb: HTMLInputElement): void {
  cb.checked = !cb.checked;
  cb.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('★★★ 没有可用账号 → 开关可点、点击跳账号页（ADR 0046 §三）', () => {
  it('★★★ `proxyUsable: false` → 开关**不禁用**（旧口径下这条必红）', () => {
    /**
     * 反例：把 `disabled` 改回 `q.proxyEnabled === null || !actions.proxyUsable`
     * → 本条必红（开关又变成点不动）。
     */
    const box = qualityTab(quality(), acts({ proxyUsable: false }));
    expect(proxySwitch(box)?.disabled, '没有账号时开关又变回禁用了').toBe(false);
  });

  it('★★★ `proxyUsable: false` → 点击调用 `gotoAccount("proxy")`，**不**调 `toggleProxy`', () => {
    /**
     * 两件事必须同时成立：
     *   - 送到了账号页（否则用户点了没反应）
     *   - **没有**真去切开关（否则点一下就把一个不生效的设置改了）
     *
     * 反例：把 `navigateInstead` 删掉（直接 `onToggle: actions.toggleProxy`）
     * → 第二条断言必红。
     */
    const gotoAccount = vi.fn();
    const toggleProxy = vi.fn();
    const box = qualityTab(quality(), acts({ proxyUsable: false, gotoAccount, toggleProxy }));

    const cb = proxySwitch(box);
    if (!cb) throw new Error('没找到总开关');
    clickSwitch(cb);

    expect(gotoAccount).toHaveBeenCalledWith('proxy');
    expect(toggleProxy, '没有账号时不该真的去切开关').not.toHaveBeenCalled();
  });

  it('★★★ 点击后**值不翻转**（用户设的是"开"，就还是"开"）', () => {
    /**
     * 这是「保留这个开关原本的状态」这半句裁决在**点击路径**上的落地。
     *
     * 反例：把 `cb.checked = input.checked` 那行删掉 → change 事件里原生已经翻成
     * `false`，本条必红（虽然随后 `render()` 会整块换掉，但那一帧用户看得见）。
     */
    const box = qualityTab(quality({ proxyEnabled: true }), acts({ proxyUsable: false }));
    const cb = proxySwitch(box);
    if (!cb) throw new Error('没找到总开关');
    clickSwitch(cb);
    expect(cb.checked, '点了之后开关被翻成了关').toBe(true);
  });

  it('★★ 没账号时**不整行淡**（能点的控件不该按暗）', () => {
    const box = qualityTab(quality(), acts({ proxyUsable: false }));
    expect(proxyRow(box)?.classList.contains('dim')).toBe(false);
  });

  it('★★ 控件**仍然渲染**、标签仍在（控件消失是隐形 bug）', () => {
    const box = qualityTab(quality(), acts({ proxyUsable: false }));
    expect(proxySwitch(box)).not.toBeNull();
    expect(box.textContent ?? '').toContain('自动接管取流');
  });

  it('★★★ 旧那句常驻红字**不再出现**（不许只灰不说 → 现在是"能点就走"）', () => {
    /**
     * 「还没有可用的取流账号 —— 到「账号」Tab 扫码登录取流账号后就能打开」
     * 整句删除。它说的那件事已经由开关本身完成。
     *
     * 反例：把那句 `el('p','pane-note', …)` 加回来 → 本条必红。
     */
    const box = qualityTab(quality(), acts({ proxyUsable: false }));
    const text = box.textContent ?? '';
    expect(text).not.toContain('还没有可用的取流账号');
    expect(text).not.toContain('扫码登录');
    expect(text).not.toContain('就能打开');
  });

  it('★★ `proxyUsable: true` → **照常切换**（不误判成"跳转"）', () => {
    const gotoAccount = vi.fn();
    const toggleProxy = vi.fn();
    const box = qualityTab(quality({ proxyEnabled: false }), acts({ gotoAccount, toggleProxy }));

    const cb = proxySwitch(box);
    if (!cb) throw new Error('没找到总开关');
    clickSwitch(cb);

    expect(toggleProxy).toHaveBeenCalledWith(true);
    expect(gotoAccount, '可用的时候不该跳账号页').not.toHaveBeenCalled();
    // 可用时值**照常**翻转（这条是"不翻转"那个断言的对照组）
    expect(cb.checked).toBe(true);
  });
});

describe('★★ 真故障仍然禁用（与"没登录"性质不同）', () => {
  it('★★ 状态读不到（`proxyEnabled: null`）→ 禁用 + 「状态读取失败」', () => {
    const box = qualityTab(quality({ proxyEnabled: null }), acts({ proxyUsable: true }));

    expect(proxySwitch(box)?.disabled).toBe(true);
    expect(box.textContent ?? '').toContain('状态读取失败');
  });

  it('★★ 两者同时成立 → 仍然禁用（读不到状态是更基础的问题）', () => {
    /**
     * 此时**不能**跳账号页：账号页里没有任何东西能修好"读不到 `proxy/status`"。
     * 反例：把 `disabled: proxyReadFailed` 改成 `disabled: false`
     * → 第一条断言必红。
     */
    const gotoAccount = vi.fn();
    const box = qualityTab(
      quality({ proxyEnabled: null }),
      acts({ proxyUsable: false, gotoAccount }),
    );

    const cb = proxySwitch(box);
    if (!cb) throw new Error('没找到总开关');
    expect(cb.disabled).toBe(true);

    clickSwitch(cb);
    // jsdom 里 disabled 的 input 不会派发 change；即便派发了，这里也不该跳
    expect(gotoAccount, '状态读不到时跳账号页是错的动作').not.toHaveBeenCalled();
  });

  it('★★ 状态读不到时**不**整行淡（它会自己恢复，按暗等于说"坏了"）', () => {
    const box = qualityTab(quality({ proxyEnabled: null }), acts({ proxyUsable: true }));
    expect(proxyRow(box)?.classList.contains('dim')).toBe(false);
  });
});

describe('★★★ 开关的 checked **保留用户原本的状态**（用户裁决里仍然成立的那一半）', () => {
  it('★★★ 无账号但开关原本是 true → 仍然显示"开"', () => {
    /**
     * 用户原话：「**可以保留这个开关原本的状态**」。
     *
     * 不许为了"看起来一致"把它画成关 —— 那是另一个陈述错误事实的方向
     * （用户会以为自己关的）。
     */
    const box = qualityTab(quality({ proxyEnabled: true }), acts({ proxyUsable: false }));
    expect(proxySwitch(box)?.checked, '开关原本是开，被画成了关').toBe(true);
  });

  it('★★ 无账号且开关原本是 false → 显示关', () => {
    const box = qualityTab(quality({ proxyEnabled: false }), acts({ proxyUsable: false }));
    expect(proxySwitch(box)?.checked).toBe(false);
  });
});
