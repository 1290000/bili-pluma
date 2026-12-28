// @vitest-environment jsdom

/**
 * 面板「显示」Tab 的视频环境光控件（PRD §4.2 / T03 验收 1~4）。
 *
 * ## 两层分开测
 *
 * | 层 | 测什么 |
 * | --- | --- |
 * | `tabs.ts`（渲染） | 总开关 + 算法二选一、互斥、关闭置灰保留值、**没有任何调参控件/数值** |
 * | `panel.ts`（编排） | 乐观更新失败回滚 + `showNotice`（写失败不能静默、不能谎报成功） |
 *
 * ## 反例（AGENTS §1.5）
 *
 * - 把 `radioGroupRow` 的 `disabled` 判据删掉 → 「关闭置灰」必红；
 * - 把 `toggleAmbilight` / `setAmbilightDiffusion` 的 catch 回滚删掉 → 「失败回滚」必红；
 * - 在 `displayTab()` 里塞一个 slider / number input → 「无调参控件」必红。
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { displayTab } from '../../../../src/content/panel/tabs';
import { mountPanelBody } from '../../../../src/content/panel/panel';
import type { PanelModel } from '../../../../src/content/panel/panel-data';
import { DEFAULT_CLEAN_OPTIONS } from '../../../../src/content/site-clean/clean-options';
import type { AmbilightDiffusion } from '../../../../src/shared/types/ambilight';

/** 渲染层 actions 桩（displayTab 的这四个字段是必填） */
function acts(overrides: Record<string, unknown> = {}) {
  return {
    toggleBadge: () => undefined,
    feedAccountEnabled: false,
    toggleFeedAccount: () => undefined,
    hasCredential: true,
    gotoAccount: () => undefined,
    badgeReadFailed: false,
    commentIpEnabled: false,
    toggleCommentIp: () => undefined,
    ambilightEnabled: true,
    toggleAmbilight: () => undefined,
    ambilightDiffusion: 'gaussian' as const,
    setAmbilightDiffusion: () => undefined,
    ...overrides,
  };
}

function rowByLabel(root: HTMLElement, label: string): HTMLElement | null {
  for (const row of root.querySelectorAll('.row')) {
    if ((row.querySelector('.row-label')?.firstElementChild?.textContent ?? '') === label) {
      return row as HTMLElement;
    }
  }
  return null;
}

function ambilightSwitch(root: HTMLElement): HTMLInputElement | null {
  return rowByLabel(root, '视频环境光')?.querySelector('input') ?? null;
}

function diffusionGroup(root: HTMLElement): HTMLElement | null {
  for (const row of root.querySelectorAll('.radio-row')) {
    if ((row.querySelector('.row-label')?.firstElementChild?.textContent ?? '') === '扩散算法') {
      return row as HTMLElement;
    }
  }
  return null;
}

function diffusionRadios(root: HTMLElement): HTMLInputElement[] {
  return [
    ...(diffusionGroup(root)?.querySelectorAll<HTMLInputElement>('input[type="radio"]') ?? []),
  ];
}

function checkedDiffusion(root: HTMLElement): string | null {
  return diffusionRadios(root).find((radio) => radio.checked)?.value ?? null;
}

describe('★★ 显示 Tab：一个总开关 + 一个算法二选一', () => {
  it('★★ 两个控件都在「显示」Tab，hint 只陈述"当前是什么"', () => {
    const box = displayTab(null, acts());
    expect(ambilightSwitch(box)).not.toBeNull();
    expect(diffusionGroup(box)).not.toBeNull();

    const hint = rowByLabel(box, '视频环境光')?.querySelector('.row-hint')?.textContent ?? '';
    expect(hint).toBe('影院预设 · 高斯柔化 / 泊松扩散 · 30fps 固定');
  });

  it('★★ 两种算法互斥、同名、值为 gaussian / poisson，默认高斯', () => {
    const box = displayTab(null, acts());
    const radios = diffusionRadios(box);
    expect(radios).toHaveLength(2);
    expect(radios[0]?.name).toBe(radios[1]?.name);
    expect(radios.map((r) => r.value)).toEqual(['gaussian', 'poisson']);
    expect(radios.map((r) => (r.parentElement?.textContent ?? '').trim())).toEqual([
      '高斯柔化',
      '泊松扩散',
    ]);
    expect(checkedDiffusion(box)).toBe('gaussian');
  });

  it('★★ 选泊松 → 互斥生效（高斯自动取消）+ onSelect 收到 poisson', () => {
    const spy = vi.fn();
    const box = displayTab(null, acts({ setAmbilightDiffusion: spy }));
    const poisson = diffusionRadios(box).find((r) => r.value === 'poisson');
    if (!poisson) throw new Error('用例前提：必须有泊松选项');
    // jsdom 下 detached 元素的 .click() 不发 change，按仓库既有用例手动派发
    poisson.checked = true;
    poisson.dispatchEvent(new Event('change', { bubbles: true }));

    expect(checkedDiffusion(box)).toBe('poisson');
    expect(diffusionRadios(box).filter((r) => r.checked)).toHaveLength(1);
    expect(spy).toHaveBeenCalledWith('poisson');
  });

  it('★★ 总开关关闭 → 算法组置灰但保留当前值（不谎报成高斯）', () => {
    const box = displayTab(null, acts({ ambilightEnabled: false, ambilightDiffusion: 'poisson' }));
    expect(ambilightSwitch(box)?.checked).toBe(false);
    expect(ambilightSwitch(box)?.disabled).toBe(false); // 总开关本身仍可点
    for (const radio of diffusionRadios(box)) {
      expect(radio.disabled, `${radio.value} 应置灰`).toBe(true);
    }
    expect(checkedDiffusion(box)).toBe('poisson');
  });

  it('★★ 任何页面都能开关：总开关与算法组不因页面置灰（用户 2026-12-27）', () => {
    // 🔁 反向验证：把 tabs.ts 的 `disabled: actions.ambilightDisabled === true` 改回来
    //（panel.ts 曾传 `model?.pageKind !== 'play'`）→ 非播放页总开关被置灰，本条必红。
    const box = displayTab(null, acts({ ambilightEnabled: true, ambilightDiffusion: 'poisson' }));
    expect(ambilightSwitch(box)?.disabled).toBe(false);
    expect(ambilightSwitch(box)?.checked).toBe(true);
    expect(diffusionRadios(box).every((r) => r.disabled)).toBe(false);
    expect(checkedDiffusion(box)).toBe('poisson');
  });

  it('★★★ 界面无 slider / select / number input，也不出现工程参数数值', () => {
    const box = displayTab(null, acts());
    expect(box.querySelectorAll('input[type="range"]')).toHaveLength(0);
    expect(box.querySelectorAll('input[type="number"]')).toHaveLength(0);
    expect(box.querySelectorAll('select')).toHaveLength(0);

    const text = box.textContent ?? '';
    // hint 里那句「30fps 固定」是静态说明，不是可调参数；其余数值一个都不许出现
    for (const forbidden of ['80', '40', '65', '72', '130', '强度', '平滑', '饱和度', '扩散范围']) {
      expect(text, `出现了工程参数「${forbidden}」`).not.toContain(forbidden);
    }
    expect(text).toContain('30fps 固定');
  });
});

// ───────────────────────────── 编排层：乐观更新 / 失败回滚 ─────────────────────────────

const orchestrationMocks = vi.hoisted(() => ({
  toggleAmbilight: vi.fn(async (_next: boolean): Promise<void> => undefined),
  setAmbilightDiffusion: vi.fn(async (_next: AmbilightDiffusion): Promise<void> => undefined),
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
  inspectAdClean: () => ({
    candidates: 0,
    marked: 0,
    containerMissing: false,
    verdict: 'dead' as const,
  }),
}));

vi.mock('../../../../src/content/site-clean/home-clean', () => ({
  applyHomeClean: () => undefined,
}));

/** 面板模型：默认播放页；可传 'other' 模拟非播放页（环境光开关在所有页面都可点） */
function playModel(pageKind: 'play' | 'other' = 'play'): PanelModel {
  return {
    quality: {
      pill: '已接管',
      tone: 'good',
      line: null,
      unlock: null,
      proxyEnabled: true,
      pageKind,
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
    pageKind,
    pageStateKind: 'ok',
    pageView: null,
    bv: { kind: 'ready', bvid: 'BV1xx411c7mD' },
  };
}

type Panel = ReturnType<typeof mountPanelBody>;

function mountDisplay(pageKind: 'play' | 'other' = 'play'): Panel {
  const controller = mountPanelBody({
    login: () => undefined,
    logout: async () => ({ ok: true }),
    streamingIdentity: null,
    toggleStreamingIdentity: () => undefined,
    feedAccountEnabled: false,
    toggleFeedAccount: () => undefined,
    currentStreamingIdentity: () => undefined,
    ambilightEnabled: true,
    ambilightDiffusion: 'gaussian' as const,
    // 必须把 Promise 交回编排层：它靠 await 这个 Promise 触发失败回滚
    toggleAmbilight: (next: boolean) => orchestrationMocks.toggleAmbilight(next),
    setAmbilightDiffusion: (next: AmbilightDiffusion) =>
      orchestrationMocks.setAmbilightDiffusion(next),
  });
  controller.setModel(playModel(pageKind));
  controller.showTab('display');
  return controller;
}

/** 让 async action 的 then / catch 跑完（不引入真实定时器） */
async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 8; i += 1) await Promise.resolve();
}

function noticeText(panel: Panel): string {
  return panel.root.querySelector('.panel-notice')?.textContent ?? '';
}

beforeEach(() => {
  vi.clearAllMocks();
  (globalThis as unknown as { chrome: unknown }).chrome = {
    runtime: { sendMessage: vi.fn(async () => ({ type: 'ok' }) as unknown) },
    storage: { onChanged: { addListener: () => undefined, removeListener: () => undefined } },
  };
});

describe('★★★ 乐观更新失败：回滚 + 提示（不是静默）', () => {
  it('★★ 总开关写入 reject → 立即乐观翻转，失败后回滚并 showNotice', async () => {
    orchestrationMocks.toggleAmbilight.mockRejectedValueOnce(new Error('storage down'));
    const panel = mountDisplay();
    await flushMicrotasks();

    expect(ambilightSwitch(panel.root)?.checked).toBe(true);
    const sw = ambilightSwitch(panel.root);
    if (!sw) throw new Error('用例前提：必须有环境光总开关');
    sw.checked = false;
    sw.dispatchEvent(new Event('change', { bubbles: true }));

    // 乐观：点击当帧就是关
    expect(ambilightSwitch(panel.root)?.checked).toBe(false);
    expect(orchestrationMocks.toggleAmbilight).toHaveBeenCalledWith(false);

    await flushMicrotasks();

    // 回滚：写失败后用户看到的一定还是原来的开
    expect(ambilightSwitch(panel.root)?.checked).toBe(true);
    expect(noticeText(panel)).toContain('视频环境光开关没保存成功');
    panel.dispose();
  });

  it('★★ 算法写入 reject → 回滚到原算法并 showNotice', async () => {
    orchestrationMocks.setAmbilightDiffusion.mockRejectedValueOnce(new Error('storage down'));
    const panel = mountDisplay();
    await flushMicrotasks();

    expect(checkedDiffusion(panel.root)).toBe('gaussian');
    const poisson = diffusionRadios(panel.root).find((r) => r.value === 'poisson');
    if (!poisson) throw new Error('用例前提：必须有泊松选项');
    poisson.checked = true;
    poisson.dispatchEvent(new Event('change', { bubbles: true }));

    expect(checkedDiffusion(panel.root)).toBe('poisson');
    expect(orchestrationMocks.setAmbilightDiffusion).toHaveBeenCalledWith('poisson');

    await flushMicrotasks();

    expect(checkedDiffusion(panel.root)).toBe('gaussian');
    expect(noticeText(panel)).toContain('扩散算法没保存成功');
    panel.dispose();
  });

  it('写入成功 → 保持新值、不弹失败提示', async () => {
    const panel = mountDisplay();
    await flushMicrotasks();

    const poisson = diffusionRadios(panel.root).find((r) => r.value === 'poisson');
    if (!poisson) throw new Error('用例前提：必须有泊松选项');
    poisson.checked = true;
    poisson.dispatchEvent(new Event('change', { bubbles: true }));
    await flushMicrotasks();

    expect(checkedDiffusion(panel.root)).toBe('poisson');
    expect(noticeText(panel)).not.toContain('没保存成功');
    panel.dispose();
  });

  it('★★ 非播放页（pageKind=other）：总开关仍可点，点击照常写入并翻转', async () => {
    // 🔁 反向验证：panel.ts 把 `ambilightDisabled: model?.pageKind !== 'play'` 加回来 → 必红。
    const panel = mountDisplay('other');
    await flushMicrotasks();

    const sw = ambilightSwitch(panel.root);
    if (!sw) throw new Error('用例前提：必须有环境光总开关');
    expect(sw.disabled, '非播放页也不应置灰').toBe(false);
    expect(sw.checked).toBe(true);

    sw.checked = false;
    sw.dispatchEvent(new Event('change', { bubbles: true }));
    expect(orchestrationMocks.toggleAmbilight).toHaveBeenCalledWith(false);
    expect(ambilightSwitch(panel.root)?.checked).toBe(false);
    panel.dispose();
  });
});
