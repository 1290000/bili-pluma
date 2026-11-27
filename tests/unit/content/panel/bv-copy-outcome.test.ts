// @vitest-environment jsdom

/**
 * BV 号复制的**三种结局**与**定时器清点**（2026-11-23，第 4 步）。
 *
 * ## 为什么这三条必须在编排层（`panel.ts`）测，而不是渲染层
 *
 * `tabs.ts` 只负责把"用户点了 + 是哪颗元素"抛出来，**它不知道复制成没成** ——
 * 那要 `navigator.clipboard`，而 `tabs.ts` 的纪律是"不取数、不写存储"。
 * 所以三条结局（成功 / reject / 没有 API）与两个时长都在这里，定时器的
 * 清点也在 `dispose()`（`tabs.ts` 没有 dispose 通道）。
 *
 * ## ⚠️ 这是替身，真实剪贴板不在此验证
 *
 * `navigator.clipboard.writeText` 在 jsdom 里不存在，这里用 `Object.defineProperty`
 * 装一个假的。**它只证明"三种分支各自画对了什么"**，不证明真实浏览器里
 * 剪贴板真的收到了那个串 —— 后者只能真机验（且权限/非安全上下文的行为
 * 根本没法在 jsdom 里复现）。
 *
 * ## 为什么用 fake timers
 *
 * 两个时长（1.2s / 2.5s）是**契约的一部分**：失败比成功久一倍是因为
 * 失败要读、往往还要重试。用真实时间测会让这个文件跑 4 秒以上，
 * 而 fake timers 还能精确断言"到点**之前**类还在、到点**之后**摘掉了"。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { mountPanelBody } from '../../../../src/content/panel/panel';
import type { PanelModel } from '../../../../src/content/panel/panel-data';
import { DEFAULT_CLEAN_OPTIONS } from '../../../../src/content/site-clean/clean-options';

const ACTS = {
  login: () => undefined,
  logout: async () => ({ ok: true }),
  streamingIdentity: null,
  toggleStreamingIdentity: () => undefined,
  feedAccountEnabled: false,
  toggleFeedAccount: () => undefined,
  currentStreamingIdentity: () => undefined,
} as const;

const mocks = vi.hoisted(() => ({
  sendMessage: vi.fn(async (_m: unknown) => ({ type: 'proxy/set:ok' }) as unknown),
}));

vi.mock('@platform/storage/ui-prefs-store', () => ({
  readRawCleanOptions: async () => undefined,
  writeCleanOptionFlags: async () => undefined,
  writeCleanHideCategories: async () => undefined,
  readBadgeEnabled: async () => true,
  writeBadgeEnabled: async () => undefined,
  readPcdnFilterEnabled: async () => false,
  writePcdnFilterEnabled: async () => undefined,
}));

vi.mock('@platform/storage/diag-store', () => ({
  readDiag: async () => [],
  readDiagTrace: async () => null,
  DIAG_LIMIT: 500,
  diag: async () => undefined,
  instanceId: () => 'test01',
}));

vi.mock('@platform/diagnostics/collect', () => ({
  collectFacts: async () => [],
  tipFor: () => null,
  readLastDiagEcho: () => null,
}));

vi.mock('../../../../src/content/site-clean/ads', () => ({
  applyAdClean: () => undefined,
}));

vi.mock('../../../../src/content/site-clean/home-clean', () => ({
  applyHomeClean: () => undefined,
}));

/** 一个**播放页 + BV ready** 的模型 —— 让画质 Tab 里真渲染出 `.bv-chip` */
function model(): PanelModel {
  return {
    quality: {
      pill: '已接管',
      tone: 'good',
      line: null,
      unlock: null,
      proxyEnabled: true,
      pageKind: 'play',
      bv: { kind: 'ready', bvid: 'BV1xx411c7mD' },
    },
    clean: { options: { ...DEFAULT_CLEAN_OPTIONS }, hideCategories: [] },
    account: {
      primary: { uname: null, level: null, loggedIn: 'unknown', source: 'none' },
      playback: null,
      unknown: false,
      hasCredential: true,
      needsLogin: false,
      proxyEnabled: true,
    },
    pageKind: 'play',
    pageStateKind: 'ok',
    pageView: null,
    bv: { kind: 'ready', bvid: 'BV1xx411c7mD' },
  };
}

/** 装一个假的 clipboard；`impl` 决定这次是 resolve 还是 reject */
function installClipboard(impl: (s: string) => Promise<void>): void {
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: impl },
  });
}

/** 挂面板并进画质 Tab，返回 controller 与那颗 chip */
function mountWithChip() {
  const c = mountPanelBody(ACTS);
  c.setModel(model());
  c.showTab('quality');
  const chip = c.root.querySelector('.bv-chip') as HTMLElement | null;
  return { c, chip };
}

/** 让 promise 的 then 跑完（fake timers 下不能用 setTimeout 等） */
async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 8; i += 1) await Promise.resolve();
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  (globalThis as unknown as { chrome: unknown }).chrome = {
    runtime: { sendMessage: mocks.sendMessage },
    storage: { onChanged: { addListener: () => undefined, removeListener: () => undefined } },
  };
});

afterEach(() => {
  vi.useRealTimers();
  /** 卸载假 clipboard，避免污染后续文件 */
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
});

describe('★ BV 复制：三种结局', () => {
  it('★ 成功 → 「已复制 ✓」+ bv-copied，1.2s 后还原成 BV 原文', async () => {
    const writeText = vi.fn(async () => undefined);
    installClipboard(writeText);
    const { c, chip } = mountWithChip();
    expect(chip, '用例前提：画质 Tab 里必须有 chip').not.toBeNull();

    chip?.click();
    await flushMicrotasks();

    expect(writeText).toHaveBeenCalledWith('BV1xx411c7mD');
    expect(chip?.textContent).toBe('已复制 ✓');
    expect(chip?.classList.contains('bv-copied')).toBe(true);

    /** 到点**之前**：还在反馈态 */
    vi.advanceTimersByTime(1199);
    expect(chip?.classList.contains('bv-copied'), '1.2s 之前不该摘').toBe(true);

    /** 到点**之后**：摘类 + 还原文字（靠 dataset，不靠 textContent） */
    vi.advanceTimersByTime(1);
    expect(chip?.classList.contains('bv-copied')).toBe(false);
    expect(chip?.textContent).toBe('BV1xx411c7mD');

    c.dispose();
  });

  it('★ writeText reject → 「复制失败」+ bv-failed，**2.5s** 后还原', async () => {
    installClipboard(() => Promise.reject(new Error('denied')));
    const { c, chip } = mountWithChip();

    chip?.click();
    await flushMicrotasks();

    expect(chip?.textContent).toBe('复制失败');
    expect(chip?.classList.contains('bv-failed')).toBe(true);

    /**
     * ⚠️ 这一条测的是**失败比成功久一倍**。
     * 改成 1200 的话，`advanceTimersByTime(1200)` 就会把它摘掉 → 红。
     */
    vi.advanceTimersByTime(1200);
    expect(chip?.classList.contains('bv-failed'), '失败必须撑到 2.5s').toBe(true);

    vi.advanceTimersByTime(1300);
    expect(chip?.classList.contains('bv-failed')).toBe(false);
    expect(chip?.textContent).toBe('BV1xx411c7mD');

    c.dispose();
  });

  it('★ navigator.clipboard 压根没有 → 走同一个失败视觉（不静默、不炸）', () => {
    /** 非安全上下文（http）与部分企业策略下就是这个形状 */
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    const { c, chip } = mountWithChip();

    /**
     * ⚠️ 这条守的是"不许静默"。如果实现写 `navigator.clipboard?.writeText?.(...)`
     * 然后什么都不做，用户点了**没有任何反应** —— 他会以为控件坏了。
     */
    expect(() => {
      chip?.click();
    }).not.toThrow();

    expect(chip?.textContent).toBe('复制失败');
    expect(chip?.classList.contains('bv-failed')).toBe(true);

    c.dispose();
  });
});

describe('★ BV 复制：定时器清点', () => {
  it('★ 连点两颗不同的 chip → 先那颗立刻还原，不留下永远「已复制 ✓」的残骸', async () => {
    /**
     * ## 这条守的是"重入"
     *
     * `bvCopyChip` 只记一颗。用户点 A（1.2s 计时）再点 B ——
     * B 进来时必须**先把 A 还原**，否则 A 的那颗定时器被覆盖，
     * A 会永远停在「已复制 ✓」。
     *
     * 现象：用户复制了第一个 BV，第二个也复制成功了，但列表里有一个
     * 永远显示"已复制"的假状态，点它还以为复制过了。
     */
    installClipboard(async () => undefined);
    const { c, chip } = mountWithChip();

    /**
     * 需要第二颗 chip。画质 Tab 里只有一颗，所以**手动重渲染**换一个 bv ——
     * `setModel` 会 `replaceChildren`，新节点就是第二颗。
     */
    chip?.click();
    await flushMicrotasks();
    expect(chip?.classList.contains('bv-copied')).toBe(true);

    const nextModel = model();
    nextModel.quality.bv = { kind: 'ready', bvid: 'BV1yy411c7mE' };
    nextModel.bv = { kind: 'ready', bvid: 'BV1yy411c7mE' };
    c.setModel(nextModel);
    const second = c.root.querySelector('.bv-chip') as HTMLElement;

    /** 第二颗点下去 → 第一颗（已脱离文档）必须被复位 */
    second.click();
    await flushMicrotasks();

    expect(
      chip?.classList.contains('bv-copied'),
      '第一颗的 bv-copied 必须被第二颗的点击摘掉，否则它永远停在"已复制"',
    ).toBe(false);
    expect(second.classList.contains('bv-copied')).toBe(true);

    c.dispose();
  });

  it('★ dispose() 清掉反馈定时器 —— 之后推进时间不许再改动那个已脱离的节点', async () => {
    /**
     * 不 clean 的后果：面板销毁后定时器还会跑 1.2s，改的是一个已经
     * 被 `remove()` 掉的节点，且 `bvCopyChip` 持着它（不可回收）。
     *
     * ⚠️ 断言用"textContent 没被改回"——因为 `dispose()` 里 `resetBvCopyChip()`
     * **会**立刻还原一次。所以正确行为是：dispose 那一刻已经还原，之后
     * 定时器不再存在（推进时间什么都不发生，尤其是**不会再变回去**）。
     */
    installClipboard(async () => undefined);
    const { c, chip } = mountWithChip();

    chip?.click();
    await flushMicrotasks();
    expect(chip?.classList.contains('bv-copied')).toBe(true);

    c.dispose();

    /** dispose 里已经还原了 */
    expect(chip?.classList.contains('bv-copied'), 'dispose 必须立刻摘掉反馈态').toBe(false);

    /** 再推进 2s：不该有任何事情发生（定时器已清，不会再重复还原/变更） */
    chip!.textContent = '哨兵';
    vi.advanceTimersByTime(2000);
    expect(chip?.textContent, 'dispose 后定时器必须已经清掉，不许再改这个节点').toBe('哨兵');
  });
});

/**
 * ★★ 并发重入（2026-11-23 P1）
 *
 * ## 为什么上面那组「连点两颗」测不出这个缺陷
 *
 * 它的写法是 `click() → await flushMicrotasks() → 第二颗.click()` ——
 * **两个 promise 一前一后完全串行**。入口处的 `resetBvCopyChip()` 在那种时序下
 * 恰好来得及清掉上一颗，所以它一直是绿的。
 *
 * 真实用户双击的时序是**两个 promise 同时在飞**：
 *
 * ```
 * click A → writeText(A) 飞出去（还没 resolve，没有任何定时器）
 * click B → writeText(B) 飞出去
 * A resolve → 挂 A 的定时器，bvCopyTimer 记它
 * B resolve → 挂 B 的定时器，bvCopyTimer 被覆盖 → A 那颗成孤儿
 * ```
 *
 * 孤儿定时器 `dispose()` 清不掉（它只 `clearTimeout(bvCopyTimer)` 记着的那一颗），
 * 面板销毁后还会跑，到点去改一颗已经脱离文档的 DOM —— 这正是全项目
 * "不许常驻定时器"那条硬纪律要防的形状（曾因此挂过后台白屏）。
 *
 * ## 所以这三条的写法有一条硬规则
 *
 * **两次 `click()` 之间不 await**，让两个 promise 同时在飞；
 * 统一等**全部** resolve 之后再断言。`await` 一个 `click()` 就会把这个文件
 * 重新退化成"测不到并发"的形状，也就是说它自己会失去意义。
 *
 * ## 反向验证（改完必须跑，否则不认）
 *
 * | 变异 | 必须红 |
 * | --- | --- |
 * | 把 `resetBvCopyChip()` 挪回 `copyBvToClipboard` 入口 | 第 1、2 条 |
 * | 删掉 `chip.classList.remove('bv-copied','bv-failed')` 那行 | 第 3 条 |
 */
describe('★★ BV 复制：并发重入（双击不让定时器成孤儿）', () => {
  it('★ 并发双击只留 1 颗定时器（旧那颗必须被清掉，不许成孤儿）', async () => {
    installClipboard(async () => undefined);
    const { c, chip } = mountWithChip();

    /** ⚠️ 两次 click 之间**不 await** —— 这就是本组测试的全部意义 */
    chip?.click();
    chip?.click();

    /** 等两个 promise 都 resolve（12 次足够跑完两层 then 链，且不推进定时器） */
    await flushMicrotasks();

    expect(
      vi.getTimerCount(),
      '并发双击后应该只剩 1 颗定时器；2 颗说明第一颗失去了句柄（dispose 清不掉它）',
    ).toBe(1);

    c.dispose();
  });

  it('★ 并发双击后 dispose() → 定时器归零（孤儿定时器 = 销毁后仍在跑的定时器）', async () => {
    installClipboard(async () => undefined);
    const { c, chip } = mountWithChip();

    chip?.click();
    chip?.click();
    await flushMicrotasks();

    c.dispose();

    expect(
      vi.getTimerCount(),
      'dispose 之后必须一颗都不剩；非零说明有一颗孤儿定时器活到了面板销毁之后',
    ).toBe(0);
  });

  it('★ 同一颗 chip 不许 bv-copied 与 bv-failed 并存（先摘类再挂类）', async () => {
    /**
     * 第一次成功、第二次失败，两次都不 await → 两次 `showResult` 紧挨着进来。
     * 只 `add` 不 `remove` 会让两类同时挂在同一颗 chip 上，叠出的中间态
     * 既不是成功也不是失败（文字与底色错配）。
     */
    let call = 0;
    installClipboard(async () => {
      call += 1;
      if (call === 1) return;
      throw new Error('第二次失败');
    });

    const { c, chip } = mountWithChip();
    chip?.click();
    chip?.click();
    await flushMicrotasks();

    const cls = chip?.className ?? '';
    expect(
      cls.includes('bv-copied') && cls.includes('bv-failed'),
      '两类反馈态不许同时挂在同一颗 chip 上 —— 那会叠出文字与底色错配的中间态',
    ).toBe(false);

    /** 而且要落在"后到的那次"的结果上：第二次失败 → bv-failed */
    expect(cls).toContain('bv-failed');

    c.dispose();
  });
});
