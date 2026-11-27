// @vitest-environment jsdom

/**
 * BV 号 chip 的渲染契约（2026-11-23，第 4 步）。
 *
 * ## 守什么
 *
 * | 场景 | 必须 |
 * | --- | --- |
 * | `ready` | 渲染 `.bv-chip`，文字是 BV 原文，可点（`role` + `tabIndex`） |
 * | `loading` | 「BV 读取中…」，**不可点** |
 * | `absent` | 「本页无 BV」，**不可点** |
 * | `not-play-page` | **整块不渲染** |
 * | 字段缺省 | 同 `not-play-page`（`QualityView.bv` 可选） |
 *
 * ## ⚠️ 三条最容易写成同义反复的断言，这里都避开了
 *
 * 1. **`loading` 与 `absent` 文案必须不同** —— 只断言"两者都有文字"是废话，
 *    合并成一句也会绿。必须**显式**断言两个串不相等（硬约定 22：
 *    "还没到"与"确定没有"不许合并 —— 那是 `loggedIn` 那个 bug 的形状）。
 * 2. **不可点**不是"没有 click 监听"（看不见），而是**三个可观察量都没有**：
 *    `role`、`tabIndex`、且点了不触发 `copyBv`。三条都断言。
 * 3. **键盘激活**必须分别测 Enter 与 Space，且 Space 要断言
 *    `defaultPrevented === true` —— 否则页面向下滚一行，用户会以为点了别的东西。
 */

import { describe, expect, it, vi } from 'vitest';

import { qualityTab } from '../../../../src/content/panel/tabs';
import type { BvState, QualityView } from '../../../../src/content/panel/panel-data';

/** 一颗"什么都对"的画质视图；`bv` 由各用例覆盖 */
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

/** `qualityTab` 的必填 actions —— 本文件只关心 `copyBv`，其余给最小值 */
function acts(copyBv: (chip: HTMLElement, bvid: string) => void) {
  return {
    toggleProxy: () => undefined,
    proxyUsable: true,
    /** 2026-11-27（ADR 0046）：没账号时开关"可点 → 跳账号页"。本文件与它无关 */
    gotoAccount: () => undefined,
    pcdnFilterEnabled: false as boolean | null,
    pcdnFilterReadFailed: false,
    togglePcdnFilter: () => undefined,
    copyBv,
  };
}

/** 渲染一颗画质 Tab，返回它（jsdom 里 `el()` 造的是真元素，可直接查） */
function render(bv: BvState | undefined, copyBv: (c: HTMLElement, b: string) => void) {
  const q = bv === undefined ? quality() : quality({ bv });
  return qualityTab(q, acts(copyBv));
}

describe('★ BV 号 chip 的四态渲染', () => {
  it('★ ready → 渲染 BV 原文，且可点（role + tabIndex + aria-label）', () => {
    const box = render({ kind: 'ready', bvid: 'BV1xx411c7mD' }, () => undefined);

    const chip = box.querySelector('.bv-chip');
    expect(chip, 'ready 必须渲染 chip').not.toBeNull();
    expect(chip?.textContent).toBe('BV1xx411c7mD');

    /**
     * 三条可点语义**都要**：
     * - `role="button"` —— 辅助技术据此说"这是个按钮"
     * - `tabIndex === 0` —— 键盘能 Tab 到它
     * - `aria-label` 含 BV —— 读屏用户听到的是"复制 BV 号 xxx"而不是一串字母
     */
    expect(chip?.getAttribute('role')).toBe('button');
    expect((chip as HTMLElement).tabIndex).toBe(0);
    expect(chip?.getAttribute('aria-label')).toContain('BV1xx411c7mD');
  });

  it('★ loading → 「BV 读取中…」且**不可点**', () => {
    const box = render({ kind: 'loading' }, () => undefined);

    const chip = box.querySelector('.bv-chip');
    expect(chip, 'loading 必须渲染 chip（说"还没到"）').not.toBeNull();
    expect(chip?.textContent).toBe('BV 读取中…');

    /** 不可点的三个可观察量 */
    expect(chip?.getAttribute('role')).toBeNull();
    expect((chip as HTMLElement).tabIndex).toBe(-1);
    expect(chip?.classList.contains('bv-chip-muted'), '必须挂 muted 类').toBe(true);
  });

  it('★ absent → 「本页无 BV」且**不可点**', () => {
    const box = render({ kind: 'absent' }, () => undefined);

    const chip = box.querySelector('.bv-chip');
    expect(chip, 'absent 必须渲染 chip（说"确定没有"）').not.toBeNull();
    expect(chip?.textContent).toBe('本页无 BV');

    expect(chip?.getAttribute('role')).toBeNull();
    expect((chip as HTMLElement).tabIndex).toBe(-1);
    expect(chip?.classList.contains('bv-chip-muted')).toBe(true);
  });

  it('★ loading 与 absent 的文案**必须不同**（硬约定 22：不许合并成一句）', () => {
    const loadingText = render({ kind: 'loading' }, () => undefined).querySelector(
      '.bv-chip',
    )?.textContent;
    const absentText = render({ kind: 'absent' }, () => undefined).querySelector(
      '.bv-chip',
    )?.textContent;

    /**
     * ⚠️ 这一条是本文件的**核心**：如果实现图省事把两态都写成「无 BV」，
     * 每个刚打开的番剧页会先闪一下假结论（"这页没有 BV"），然后才变成真值。
     * 只断言"非空"是抓不到的 —— 必须断言**两个串不相等**。
     */
    expect(loadingText).not.toBe(absentText);
    expect(loadingText, '"还没到"必须能读出"还在读"').toContain('读取');
    expect(absentText, '"确定没有"必须能读出"确定"').toContain('无');
  });

  it('★ not-play-page → 整块不渲染', () => {
    const box = render({ kind: 'not-play-page' }, () => undefined);
    expect(box.querySelector('.bv-chip')).toBeNull();
  });

  it('★ bv 字段缺省 → 同 not-play-page，不渲染 chip', () => {
    /**
     * 守 `QualityView.bv` 的可选缺省语义：既有 16 个测试文件直接构造
     * `QualityView` 时不传 `bv`，那时渲染层不许炸、也不许凭空画一个。
     */
    const box = render(undefined, () => undefined);
    expect(box.querySelector('.bv-chip')).toBeNull();
  });
});

describe('★ 点击与键盘激活', () => {
  it('★ 点 ready chip → copyBv 收到**同一颗元素**与 bvid', () => {
    const spy = vi.fn();
    const box = render({ kind: 'ready', bvid: 'BV1xx411c7mD' }, spy);
    const chip = box.querySelector('.bv-chip') as HTMLElement;

    chip.click();

    expect(spy).toHaveBeenCalledTimes(1);
    /**
     * ⚠️ 断言是**同一颗元素**：`panel.ts` 要拿它就地改视觉态。
     * 如果实现传了个新节点（或 `document.createElement` 一个），
     * 复制反馈会画在另一个不可见的节点上 —— 用户看不到任何反应。
     */
    expect(spy.mock.calls[0]?.[0]).toBe(chip);
    expect(spy.mock.calls[0]?.[1]).toBe('BV1xx411c7mD');
  });

  it('★ Enter 键触发 copyBv', () => {
    const spy = vi.fn();
    const box = render({ kind: 'ready', bvid: 'BV1xx411c7mD' }, spy);
    const chip = box.querySelector('.bv-chip') as HTMLElement;

    const ev = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    chip.dispatchEvent(ev);

    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('★ Space 键触发 copyBv，且 preventDefault（防页面滚动）', () => {
    const spy = vi.fn();
    const box = render({ kind: 'ready', bvid: 'BV1xx411c7mD' }, spy);
    const chip = box.querySelector('.bv-chip') as HTMLElement;

    const ev = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
    chip.dispatchEvent(ev);

    expect(spy).toHaveBeenCalledTimes(1);
    /**
     * ⚠️ 没有 preventDefault 的话，Space 在页面上等于"向下滚一屏"。
     * 用户会看到复制反馈**同时**页面跳走 —— 以为点了别的东西。
     */
    expect(ev.defaultPrevented, 'Space 必须 preventDefault').toBe(true);
  });

  it('★ loading / absent 的 chip 点击 → copyBv **一次都不调**', () => {
    /**
     * 这条守"不可点"的**行为**面：样式上写了 `cursor: default` 不代表真的没有监听。
     * 如果实现偷懒给所有 chip 都绑了 click，这条会红。
     */
    for (const state of [{ kind: 'loading' }, { kind: 'absent' }] as const) {
      const spy = vi.fn();
      const box = render(state, spy);
      const chip = box.querySelector('.bv-chip') as HTMLElement;

      chip.click();

      expect(spy, `${state.kind} 态点了不该复制`).not.toHaveBeenCalled();
    }
  });
});
