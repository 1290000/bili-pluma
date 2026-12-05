// @vitest-environment jsdom

/**
 * 没有可用取流账号时，画质总开关**可点 → 跳「账号」Tab**（不真的开关）。
 *
 * ## ⚠️ 本文件的口径在 2026-11-27 这一天里变过**三次**，全部记在这里
 *
 * | 时间 | 行为 | 依据 |
 * | --- | --- | --- |
 * | 2026-11-12（task-10） | 灰掉 + 一句常驻红字说明原因 | 用户原话「这个开关即便是开着也是没有用了，所以整个开关应变为灰色不可点击」 |
 * | 2026-11-27 19:xx | 可点 → 不翻转值 → 跳「账号」Tab | 点不动的控件被读成"坏了"、红字没人读 |
 * | 2026-11-27 21:xx | 改回灰掉（`disabled` + `dim`） | 用户复看后："一眼看出这个开关现在没用" |
 * | **2026-11-27 23:06（定稿）** | **再次改回可点跳转**，且**推荐流开关同样处理** | 两个开关要一致；"能点 → 去登录"比"灰着 + 不解释"更能让人往下走 |
 *
 * 三条配套结论（容易混，别搞混）：
 * - 「**能不能点**」→ **可点**（它是导航入口，不是死控件）
 * - 「**点了会不会真的开启**」→ **不会**：不翻转值、不写存储
 * - 「**要不要常驻解释**」→ 仍然**不解释**（那三句红字 19:xx 已删除，至今不回来）。
 *   `hint`（"使用取流账号的大会员权益(如有)让视频以更高画质播放，收藏/点赞/历史仍记在主账号上"）保留 ——
 *   它说明**功能是什么**，不是催登录
 *
 * ## 三种可用性必须区分（判据只许有一处实现）
 *
 * | 取流身份 | 有凭据 | `isStreamingReady` | 开关 |
 * | --- | --- | --- | --- |
 * | `page` | 无 | `true` | **照常切换**（本就不需要扩展参与） |
 * | `extension` | 有 | `true` | 照常切换 |
 * | `extension` | 无 | `false` | **可点 → 跳「账号」Tab** |
 *
 * ⚠️ **`page` 身份下 `hasCredential` 恒为 `false`** —— 只看 `hasCredential`
 * 会把一个**完全可用**的配置误判成"没账号"（判据在 `panel.ts` 走 `isStreamingReady()`）。
 * 那条判据的接线测试在 `proxy-usable-wiring.test.ts`。
 *
 * ## 仍然成立的纪律
 *
 * - 控件**不许消失** —— 消失了用户以为功能没做
 * - 开关**值不许改** —— 用户设的是"开"，就画"开"（功能暂不生效，但那是另一句话）
 * - **`proxyEnabled === null`（读不到状态）仍然禁用**：那是真故障，跳过去没有任何帮助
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
      (row.querySelector('.row-label')?.firstElementChild?.textContent ?? '') === '使用取流账号播放'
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
      (row.querySelector('.row-label')?.firstElementChild?.textContent ?? '') === '使用取流账号播放'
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

describe('★★★ 没有可用账号 → 可点、点了跳账号页（2026-11-27 23:06 定稿）', () => {
  it('★★★ `proxyUsable: false` → 开关**不禁用**、**不淡**', () => {
    /**
     * 反例（本文件第一条承重断言）：把 `disabled` 改回
     * `q.proxyEnabled === null || !actions.proxyUsable` → 第一种必红。
     *
     * `dim` 同理：它表达"本质不可用"，而这里**能用**（点了会导航）——
     * 给一个能点的控件按暗，比不禁用更让人困惑。
     */
    const box = qualityTab(quality(), acts({ proxyUsable: false }));
    expect(proxySwitch(box)?.disabled, '没有账号时开关被禁用了 —— 它现在是个导航入口').toBe(false);
    expect(proxyRow(box)?.classList.contains('dim'), '能点的控件不该整行淡').toBe(false);
  });

  it('★★★ 点击调用 `gotoAccount()`，**不**调 `toggleProxy`（不真的开启）', () => {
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

    expect(gotoAccount).toHaveBeenCalledTimes(1);
    expect(toggleProxy, '没有账号时不该真的去切开关').not.toHaveBeenCalled();
  });

  it('★★★ 点击后**值不翻转**（用户设的是"开"，就还是"开"）', () => {
    /**
     * 这是「不是假开关」那条论证的落地：**不翻转值、不写存储**。
     *
     * 反例：把 `dom.ts` 里 `cb.checked = input.checked` 那行删掉 →
     * change 事件里原生已经翻成 `false`，本条必红。
     */
    const box = qualityTab(quality({ proxyEnabled: true }), acts({ proxyUsable: false }));
    const cb = proxySwitch(box);
    if (!cb) throw new Error('没找到总开关');
    clickSwitch(cb);
    expect(cb.checked, '点了之后开关被翻成了关').toBe(true);
  });

  it('★★ 控件**仍然渲染**、标签与 hint 都在（控件消失是隐形 bug）', () => {
    const box = qualityTab(quality(), acts({ proxyUsable: false }));
    expect(proxySwitch(box)).not.toBeNull();
    expect(box.textContent ?? '').toContain('使用取流账号播放');
    /** hint 保留：它说明**功能是什么**，不是催登录 */
    expect(box.textContent ?? '').toContain('使用取流账号的大会员权益');
  });

  it('★★ 那句长红字**仍然不回来**（删它的裁决没有被撤销）', () => {
    /**
     * ⚠️ 别把"可点跳转"与"常驻解释"混为一谈：
     *   - 前者是 23:06 的定稿
     *   - 后者在 19:xx 已被用户要求删除，**至今有效**
     *
     * 反例：把那句 `el('p','pane-note', …)` 加回来 → 本条必红。
     */
    const box = qualityTab(quality(), acts({ proxyUsable: false }));
    const text = box.textContent ?? '';
    expect(text).not.toContain('还没有可用的取流账号');
    expect(text).not.toContain('扫码登录');
    expect(text).not.toContain('就能打开');
  });

  it('★★ `proxyUsable: true` → **照常切换**（不误判成"跳转"，对照组）', () => {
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

  it('★★ 状态读不到时**不整行淡**（它会自己恢复，按暗等于说"坏了"）', () => {
    const box = qualityTab(quality({ proxyEnabled: null }), acts({ proxyUsable: true }));
    expect(proxyRow(box)?.classList.contains('dim')).toBe(false);
  });

  it('★★ 状态读不到时**不会**跳账号页（那条路对它没有帮助）', () => {
    /**
     * 判据是 `q.proxyEnabled === null || actions.proxyUsable ? undefined : …` ——
     * 两件事都把它挡在门外：`disabled` 让真实用户点不到；`navigateInstead`
     * 也根本没挂。这里直接派发 change 是为了证明**第二道**也成立。
     */
    const gotoAccount = vi.fn();
    const box = qualityTab(
      quality({ proxyEnabled: null }),
      acts({ proxyUsable: false, gotoAccount }),
    );

    const cb = proxySwitch(box);
    if (!cb) throw new Error('没找到总开关');
    clickSwitch(cb);
    expect(gotoAccount, '状态读不到时跳账号页是错的动作').not.toHaveBeenCalled();
  });
});

describe('★★★ 开关的 checked **保留用户原本的状态**（用户裁决里始终成立的一半）', () => {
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
