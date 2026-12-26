// @vitest-environment jsdom

/**
 * 面板第 6 个一级 Tab「美化」（2026-12-22，T04 / ADR 0052；v2 删材质）。
 *
 * ## 测什么
 *
 * | 组 | 守什么 |
 * | --- | --- |
 * | 渲染 | 5 个控件按固定顺序出现；当前值 / 单位（`16px` / `100%`）；不加分组标题；无材质分段 |
 * | 回调 | 总开关、滑块（`input` **不写存储** / `change` 才写）、悬浮 / 动效开关、恢复默认 |
 * | 关总开关 | 4 个子控件 `disabled` + 行 `dim`（值保留），总开关仍可点 |
 * | 冒泡 | 所有控件 click 不冒泡到 `document`（B站 页面在 body 层监听） |
 * | ARIA / roving | tablist / tab / tabpanel 的 id 与 aria-* 指向存在元素；方向键切 Tab + 焦点跟随 |
 * | 乐观写 | 失败回滚 + `.panel-notice` 危险提示（toggle / set / reset） |
 *
 * ## 反向验证（改坏→红→改回→绿）
 *
 * - 把 `sliderRow` 的 `onChange` 接到 `input` 事件 → 「input 不调 setSetting」必红；
 * - 删「总开关关时子控件 disabled」→ 关闭态用例必红；
 * - 删 `toggleHomeBeautify` 的 catch 回滚 → 「失败回滚」必红；
 * - 恢复默认把 enabled 也重置 → 「恢复默认成功：4 参数回默认、总开关保持 true」必红；
 * - 删 roving 的 ArrowRight 处理 → 「ArrowRight → clean」必红；
 * - 删 `aria-controls` / `aria-labelledby` → ARIA 用例必红。
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { maskCommentsAndStrings } from '../../../scripts/lib/mask-source';

const mocks = vi.hoisted(() => ({
  writeFlags: vi.fn(async (_o: Record<string, boolean>) => undefined),
  writeCats: vi.fn(async (_c: string[]) => undefined),
  applyAdClean: vi.fn(),
  applyHomeClean: vi.fn(),
  sendMessage: vi.fn(async (_m: unknown) => ({ type: 'proxy/set:ok' }) as unknown),
  store: { current: {} as Record<string, unknown> },
}));

vi.mock('@platform/storage/ui-prefs-store', () => ({
  readRawCleanOptions: async () => mocks.store.current['pluma:clean-options'],
  writeCleanOptionFlags: mocks.writeFlags,
  writeCleanHideCategories: mocks.writeCats,
  readBadgeEnabled: async () => true,
  writeBadgeEnabled: async () => undefined,
  readPcdnFilterEnabled: async () => false,
  writePcdnFilterEnabled: async () => undefined,
}));

vi.mock('@platform/diagnostics/collect', () => ({
  collectFacts: async () => [],
  readLastDiagEcho: () => null,
  tipFor: () => '',
}));

vi.mock('@platform/storage/diag-store', () => ({
  readDiag: async () => [],
  readDiagTrace: async () => null,
  DIAG_LIMIT: 500,
  diag: async () => undefined,
  instanceId: () => 'test01',
}));

vi.mock('../../../src/content/site-clean/ads', () => ({
  applyAdClean: (...a: unknown[]) => mocks.applyAdClean(...a),
  inspectAdClean: () => ({
    candidates: 0,
    marked: 0,
    containerMissing: false,
    verdict: 'dead' as const,
  }),
}));

vi.mock('../../../src/content/site-clean/home-clean', () => ({
  applyHomeClean: (...a: unknown[]) => mocks.applyHomeClean(...a),
}));

import { mountPanelBody, type PanelActions } from '../../../src/content/panel/panel';
import type { PanelModel } from '../../../src/content/panel/panel-data';
import { beautifyTab } from '../../../src/content/panel/tabs';
import { tick } from './home-beautify/helpers/preact';
import { DEFAULT_CLEAN_OPTIONS } from '../../../src/content/site-clean/clean-options';
import {
  HOME_BEAUTIFY_DEFAULTS,
  type HomeBeautifySettings,
} from '../../../src/shared/types/home-beautify';

/** 面板动作的公共默认值（不含美化字段 —— 那正是"桩不补也能渲染"要验的） */
const ACTS = {
  login: () => undefined,
  logout: async () => ({ ok: true }),
  streamingIdentity: null,
  toggleStreamingIdentity: () => undefined,
  feedAccountEnabled: false,
  toggleFeedAccount: () => undefined,
  currentStreamingIdentity: () => undefined,
} as const;

function model(): PanelModel {
  return {
    quality: {
      pill: '非播放页',
      tone: 'neutral',
      line: null,
      unlock: null,
      proxyEnabled: true,
      pageKind: 'other',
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
    pageKind: 'other',
    pageStateKind: 'ok',
    pageView: null,
    bv: { kind: 'not-play-page' },
  };
}

function settings(overrides: Partial<HomeBeautifySettings> = {}): HomeBeautifySettings {
  return { ...HOME_BEAUTIFY_DEFAULTS, ...overrides };
}

function renderTab(enabled: boolean, s: Partial<HomeBeautifySettings> = {}) {
  const actions = {
    toggleEnabled: vi.fn(),
    setSetting: vi.fn(),
    reset: vi.fn(),
  };
  const box = beautifyTab({ enabled, settings: settings(s) }, actions);
  return { box, actions };
}

/** 按可见 label 找一行（`.row` 的第一段文本） */
function rowFor(root: HTMLElement, label: string): HTMLElement {
  for (const row of root.querySelectorAll<HTMLElement>('.row')) {
    const text = row.querySelector('.row-label')?.firstElementChild?.textContent ?? '';
    if (text === label) return row;
  }
  throw new Error(`找不到行：${label}`);
}

function inputOf(row: HTMLElement): HTMLInputElement {
  const input = row.querySelector<HTMLInputElement>('input');
  if (!input) throw new Error('该行没有 input');
  return input;
}

async function flush(): Promise<void> {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.store.current = {};
  document.body.textContent = '';
  (globalThis as unknown as { chrome: unknown }).chrome = {
    runtime: { sendMessage: mocks.sendMessage },
    storage: { onChanged: { addListener: () => undefined, removeListener: () => undefined } },
  };
});

describe('★★ 渲染：5 个控件 + 固定顺序 + 当前值/单位（无材质）', () => {
  it('顺序固定（首页美化 / 卡片圆角 / 背景透明度 / 悬浮效果 / 动效），不加分组标题', () => {
    const { box } = renderTab(true, {
      cardRadius: 20,
      bgAlpha: 60,
      hoverFx: false,
      motion: false,
    });
    expect(box.classList.contains('tab-pane')).toBe(true);
    expect(box.querySelector('.diag-section'), '美化 Tab 不加分组标题').toBeNull();

    const labels = Array.from(box.querySelectorAll('.row')).map(
      (row) => row.querySelector('.row-label')?.firstElementChild?.textContent,
    );
    expect(labels).toEqual(['美化', '卡片圆角', '背景透明度', '悬浮效果', '动效']);
    // v2 删材质：没有分段控件
    expect(box.querySelector('.segmented-row')).toBeNull();
    expect(box.querySelector('.seg-group')).toBeNull();

    const buttons = Array.from(box.querySelectorAll('button'));
    expect(buttons.length).toBe(1);
    expect(buttons[0]?.textContent).toBe('恢复默认');
    expect(buttons[0]?.className).toBe('acct-btn ghost');
    expect(buttons[0]?.type).toBe('button');
  });

  it('滑块：range 的 min/max/step/value、aria-label 与 output 文本（18px / 0%）', () => {
    const { box } = renderTab(true);
    const radiusRow = rowFor(box, '卡片圆角');
    const range = radiusRow.querySelector<HTMLInputElement>('.slider-input');
    expect(range?.type).toBe('range');
    expect(range?.min).toBe('0');
    expect(range?.max).toBe('24');
    expect(range?.step).toBe('1');
    expect(range?.value).toBe('18');
    expect(range?.getAttribute('aria-label')).toBe('卡片圆角');
    expect(radiusRow.querySelector('.slider-value')?.textContent).toBe('18px');
    expect(radiusRow.querySelector('.row-hint')?.textContent).toBe(
      '圆角 0–24px · 封面 = 卡片 −4px',
    );

    const alphaRow = rowFor(box, '背景透明度');
    const alphaRange = alphaRow.querySelector<HTMLInputElement>('.slider-input');
    expect(alphaRange?.min).toBe('0');
    expect(alphaRange?.max).toBe('100');
    expect(alphaRange?.value).toBe('0');
    expect(alphaRange?.getAttribute('aria-label')).toBe('背景透明度');
    expect(alphaRow.querySelector('.slider-value')?.textContent).toBe('0%');
    expect(alphaRow.querySelector('.row-hint')?.textContent).toBe('100 不透出壁纸，越低壁纸越明显');
  });

  it('开关：首页美化 / 悬浮效果 / 动效 的 checked 与 hint', () => {
    const { box } = renderTab(true, { hoverFx: false, motion: true });
    const master = rowFor(box, '美化');
    expect(inputOf(master).checked).toBe(true);
    expect(master.querySelector('.row-hint')?.textContent).toBe(
      '在 B站首页、搜索结果页、视频播放页、个人空间、动态（首页 / 详情）、历史记录、直播播放页与消息中心生效',
    );

    const hover = rowFor(box, '悬浮效果');
    expect(inputOf(hover).checked).toBe(false);
    expect(hover.querySelector('.row-hint')?.textContent).toBe('卡片悬停抬升与阴影');

    const motion = rowFor(box, '动效');
    expect(inputOf(motion).checked).toBe(true);
    expect(motion.querySelector('.row-hint')?.textContent).toBe('关闭后过渡立即停止');
  });
});

describe('★★ 回调：开关 / 滑块 input vs change / 恢复默认', () => {
  it('总开关切换 → toggleEnabled(next)', () => {
    const { box, actions } = renderTab(false);
    const cb = inputOf(rowFor(box, '美化'));
    cb.checked = true;
    cb.dispatchEvent(new Event('change', { bubbles: true }));
    expect(actions.toggleEnabled).toHaveBeenCalledWith(true);
    expect(actions.setSetting).not.toHaveBeenCalled();
  });

  it('滑块 input：只改数值文本、**不调 setSetting**；change：setSetting({cardRadius: 20})', async () => {
    const { box, actions } = renderTab(true);
    const row = rowFor(box, '卡片圆角');
    const range = row.querySelector<HTMLInputElement>('.slider-input');
    const value = row.querySelector('.slider-value');
    if (!range) throw new Error('缺 range');

    range.value = '20';
    range.dispatchEvent(new Event('input', { bubbles: true }));
    await tick();
    expect(value?.textContent).toBe('20px');
    expect(actions.setSetting, 'input 事件不许写存储').not.toHaveBeenCalled();

    range.dispatchEvent(new Event('change', { bubbles: true }));
    expect(actions.setSetting).toHaveBeenCalledTimes(1);
    expect(actions.setSetting).toHaveBeenCalledWith({ cardRadius: 20 });
  });

  it('背景透明度：input 更新为 `0%`，change 调 setSetting({bgAlpha: 0})', async () => {
    const { box, actions } = renderTab(true);
    const row = rowFor(box, '背景透明度');
    const range = row.querySelector<HTMLInputElement>('.slider-input');
    if (!range) throw new Error('缺 range');

    range.value = '0';
    range.dispatchEvent(new Event('input', { bubbles: true }));
    await tick();
    expect(row.querySelector('.slider-value')?.textContent).toBe('0%');
    expect(actions.setSetting).not.toHaveBeenCalled();

    range.dispatchEvent(new Event('change', { bubbles: true }));
    expect(actions.setSetting).toHaveBeenCalledWith({ bgAlpha: 0 });
  });

  it('悬浮效果 / 动效开关 → setSetting({hoverFx:false}) / {motion:false}', () => {
    const { box, actions } = renderTab(true);
    const hover = inputOf(rowFor(box, '悬浮效果'));
    hover.checked = false;
    hover.dispatchEvent(new Event('change', { bubbles: true }));
    expect(actions.setSetting).toHaveBeenCalledWith({ hoverFx: false });

    const motion = inputOf(rowFor(box, '动效'));
    motion.checked = false;
    motion.dispatchEvent(new Event('change', { bubbles: true }));
    expect(actions.setSetting).toHaveBeenCalledWith({ motion: false });
  });

  it('恢复默认按钮 → reset()', () => {
    const { box, actions } = renderTab(true);
    const btn = box.querySelector<HTMLButtonElement>('button');
    if (!btn) throw new Error('缺恢复默认按钮');
    btn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(actions.reset).toHaveBeenCalledTimes(1);
  });
});

describe('★★ 总开关关着：4 个子控件 disabled + dim（值保留），总开关仍可点', () => {
  it('关闭态：子控件 disabled / 行含 dim / 值保留；恢复默认 disabled；总开关可点', () => {
    const { box } = renderTab(false, {
      cardRadius: 12,
      bgAlpha: 40,
      hoverFx: true,
      motion: false,
    });

    const master = rowFor(box, '美化');
    expect(inputOf(master).disabled).toBe(false);
    expect(master.classList.contains('dim')).toBe(false);

    for (const label of ['卡片圆角', '背景透明度', '悬浮效果', '动效']) {
      const row = rowFor(box, label);
      expect(row.classList.contains('dim'), `${label} 行应含 dim`).toBe(true);
      const inputs = Array.from(row.querySelectorAll<HTMLInputElement>('input'));
      expect(inputs.length).toBeGreaterThan(0);
      expect(
        inputs.every((i) => i.disabled),
        `${label} 的控件应全部 disabled`,
      ).toBe(true);
    }

    // 值保留（关掉总开关不等于丢参数）
    expect(rowFor(box, '卡片圆角').querySelector<HTMLInputElement>('.slider-input')?.value).toBe(
      '12',
    );
    expect(rowFor(box, '卡片圆角').querySelector('.slider-value')?.textContent).toBe('12px');
    expect(rowFor(box, '背景透明度').querySelector<HTMLInputElement>('.slider-input')?.value).toBe(
      '40',
    );
    expect(rowFor(box, '背景透明度').querySelector('.slider-value')?.textContent).toBe('40%');
    expect(box.querySelector<HTMLButtonElement>('button')?.disabled).toBe(true);
  });

  it('关闭态下总开关仍可点 → toggleEnabled(true)', () => {
    const { box, actions } = renderTab(false);
    const cb = inputOf(rowFor(box, '美化'));
    cb.checked = true;
    cb.dispatchEvent(new Event('change', { bubbles: true }));
    expect(actions.toggleEnabled).toHaveBeenCalledWith(true);
  });
});

describe('★★ 所有控件 click 不冒泡到 document', () => {
  it('滑块行 / 开关行 / 恢复默认 的 click 都不冒泡', () => {
    const { box } = renderTab(true);
    document.body.appendChild(box);
    const docClick = vi.fn();
    document.addEventListener('click', docClick, false);
    try {
      const targets = [
        rowFor(box, '卡片圆角').querySelector('.slider-input'),
        rowFor(box, '美化').querySelector('input'),
        rowFor(box, '悬浮效果').querySelector('input'),
        box.querySelector('button'),
      ];
      for (const target of targets) {
        target?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      }
    } finally {
      document.removeEventListener('click', docClick, false);
    }
    expect(docClick).not.toHaveBeenCalled();
  });
});

describe('★★ ARIA 与 roving tabindex（mountPanelBody）', () => {
  it('tablist / tab / tabpanel 的 id 与 aria-* 指向存在元素；6 个 Tab 文案正确', () => {
    const c = mountPanelBody(ACTS);
    c.setModel(model());

    const nav = c.root.querySelector('.tabs');
    expect(nav?.getAttribute('role')).toBe('tablist');
    expect(nav?.getAttribute('aria-label')).toBe('Pluma 面板分区');

    const tabs = Array.from(c.root.querySelectorAll<HTMLButtonElement>('.tab'));
    expect(tabs.length).toBe(6);
    expect(tabs.map((t) => t.textContent)).toEqual([
      '画质',
      '净化',
      '美化',
      '显示',
      '账号',
      '关于',
    ]);
    const keys = ['quality', 'clean', 'beautify', 'display', 'account', 'about'];
    tabs.forEach((t, i) => {
      expect(t.type).toBe('button');
      expect(t.getAttribute('role')).toBe('tab');
      expect(t.id).toBe(`pluma-tab-${keys[i] ?? ''}`);
      expect(t.getAttribute('aria-controls')).toBe('pluma-tabpanel');
    });

    const panel = c.root.querySelector<HTMLElement>('.panel-content');
    expect(panel?.id).toBe('pluma-tabpanel');
    expect(panel?.getAttribute('role')).toBe('tabpanel');
    expect(panel?.getAttribute('aria-labelledby')).toBe('pluma-tab-quality');
    // aria-controls / aria-labelledby 都指向**存在**的元素
    expect(c.root.querySelector('#pluma-tabpanel')).toBe(panel);
    expect(c.root.querySelector('#pluma-tab-quality')).toBe(tabs[0]);

    // 当前 Tab：aria-selected=true + tabIndex=0；其余 -1
    expect(tabs[0]?.getAttribute('aria-selected')).toBe('true');
    expect(tabs[0]?.tabIndex).toBe(0);
    expect(tabs.slice(1).every((t) => t.tabIndex === -1)).toBe(true);
    c.dispose();
  });

  it('roving：ArrowRight 从 quality → clean；End → about；ArrowRight 从 about 循环回 quality；焦点跟随', () => {
    const c = mountPanelBody(ACTS);
    c.setModel(model());
    document.body.appendChild(c.root);

    const nav = c.root.querySelector<HTMLElement>('.tabs');
    if (!nav) throw new Error('缺 nav');
    const tabs = Array.from(c.root.querySelectorAll<HTMLButtonElement>('.tab'));

    nav.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }),
    );
    expect(c.currentTab()).toBe('clean');
    expect(tabs[1]?.getAttribute('aria-selected')).toBe('true');
    expect(tabs[1]?.tabIndex).toBe(0);
    expect(tabs[0]?.tabIndex).toBe(-1);
    expect(document.activeElement).toBe(tabs[1]);
    expect(c.root.querySelector('.panel-content')?.getAttribute('aria-labelledby')).toBe(
      'pluma-tab-clean',
    );

    nav.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }),
    );
    expect(c.currentTab()).toBe('about');
    expect(tabs[5]?.tabIndex).toBe(0);
    expect(tabs[5]?.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(tabs[5]);

    // 循环：about 再按 ArrowRight → quality
    nav.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }),
    );
    expect(c.currentTab()).toBe('quality');
    expect(tabs[0]?.tabIndex).toBe(0);
    expect(document.activeElement).toBe(tabs[0]);

    // ArrowLeft 从 quality 循环到 about；Home 回到 quality
    nav.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }),
    );
    expect(c.currentTab()).toBe('about');
    nav.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }),
    );
    expect(c.currentTab()).toBe('quality');
    c.dispose();
  });
});

describe('★★ mountPanelBody：美化 Tab 的乐观写与回滚', () => {
  it('桩里没有美化 actions → 默认值兜底（开 + 默认设置），case beautify 不抛', () => {
    const c = mountPanelBody(ACTS);
    c.setModel(model());
    expect(() => c.showTab('beautify')).not.toThrow();
    expect(inputOf(rowFor(c.root, '美化')).checked).toBe(true);
    expect(rowFor(c.root, '卡片圆角').querySelector('.slider-value')?.textContent).toBe('18px');
    expect(rowFor(c.root, '背景透明度').querySelector('.slider-value')?.textContent).toBe('0%');
    c.dispose();
  });

  it('actions.homeBeautifySettings 脏值 → 渲染前已归一化', () => {
    const c = mountPanelBody({
      ...ACTS,
      homeBeautifyEnabled: true,
      homeBeautifySettings: {
        cardRadius: 999,
        bgAlpha: -5,
        hoverFx: 1 as unknown as boolean,
        motion: 'no' as unknown as boolean,
      },
    });
    c.setModel(model());
    c.showTab('beautify');
    expect(rowFor(c.root, '卡片圆角').querySelector<HTMLInputElement>('.slider-input')?.value).toBe(
      '24',
    );
    expect(
      rowFor(c.root, '背景透明度').querySelector<HTMLInputElement>('.slider-input')?.value,
    ).toBe('0');
    expect(inputOf(rowFor(c.root, '悬浮效果')).checked).toBe(true);
    expect(inputOf(rowFor(c.root, '动效')).checked).toBe(true);
    c.dispose();
  });

  it('toggleHomeBeautify 失败 → 开关回滚到原值 + 危险提示', async () => {
    const toggleHomeBeautify = vi.fn(async (_next: boolean) => {
      throw new Error('boom');
    });
    const c = mountPanelBody({
      ...ACTS,
      homeBeautifyEnabled: false,
      homeBeautifySettings: settings(),
      toggleHomeBeautify,
    });
    c.setModel(model());
    c.showTab('beautify');

    expect(inputOf(rowFor(c.root, '美化')).checked).toBe(false);
    const cb = inputOf(rowFor(c.root, '美化'));
    cb.checked = true;
    cb.dispatchEvent(new Event('change', { bubbles: true }));
    await flush();

    expect(toggleHomeBeautify).toHaveBeenCalledWith(true);
    expect(inputOf(rowFor(c.root, '美化')).checked, '失败后必须回滚到关').toBe(false);
    const notice = c.root.querySelector('.panel-notice');
    expect(notice?.textContent).toBe('美化开关没保存成功 —— 稍后再试一次');
    expect(notice?.classList.contains('danger')).toBe(true);
    c.dispose();
  });

  it('setHomeBeautify 失败 → 滑块值回滚 + 危险提示', async () => {
    const setHomeBeautify = vi.fn(async (_patch: Partial<HomeBeautifySettings>) => {
      throw new Error('boom');
    });
    const c = mountPanelBody({
      ...ACTS,
      homeBeautifyEnabled: true,
      homeBeautifySettings: settings(),
      setHomeBeautify,
    });
    c.setModel(model());
    c.showTab('beautify');

    const range = rowFor(c.root, '卡片圆角').querySelector<HTMLInputElement>('.slider-input');
    if (!range) throw new Error('缺 range');
    range.value = '20';
    range.dispatchEvent(new Event('change', { bubbles: true }));
    await flush();

    expect(setHomeBeautify).toHaveBeenCalledWith({ cardRadius: 20 });
    const after = rowFor(c.root, '卡片圆角').querySelector<HTMLInputElement>('.slider-input');
    expect(after?.value, '失败后回滚到 18').toBe('18');
    expect(rowFor(c.root, '卡片圆角').querySelector('.slider-value')?.textContent).toBe('18px');
    expect(c.root.querySelector('.panel-notice')?.textContent).toBe(
      '美化设置没保存成功 —— 稍后再试一次',
    );
    c.dispose();
  });

  it('恢复默认成功：4 参数回默认（18 / 0 / true / true）、总开关保持 true', async () => {
    const resetHomeBeautify = vi.fn(async () => undefined);
    const c = mountPanelBody({
      ...ACTS,
      homeBeautifyEnabled: true,
      homeBeautifySettings: settings({
        cardRadius: 4,
        bgAlpha: 30,
        hoverFx: false,
        motion: false,
      }),
      resetHomeBeautify,
    });
    c.setModel(model());
    c.showTab('beautify');

    const btn = c.root.querySelector<HTMLButtonElement>('.panel-content .acct-btn.ghost');
    if (!btn) throw new Error('缺恢复默认按钮');
    btn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await flush();

    expect(resetHomeBeautify).toHaveBeenCalledTimes(1);
    expect(inputOf(rowFor(c.root, '美化')).checked, '恢复默认不改总开关').toBe(true);
    expect(rowFor(c.root, '卡片圆角').querySelector<HTMLInputElement>('.slider-input')?.value).toBe(
      '18',
    );
    expect(
      rowFor(c.root, '背景透明度').querySelector<HTMLInputElement>('.slider-input')?.value,
    ).toBe('0');
    expect(inputOf(rowFor(c.root, '悬浮效果')).checked).toBe(true);
    expect(inputOf(rowFor(c.root, '动效')).checked).toBe(true);
    c.dispose();
  });

  it('resetHomeBeautify 失败 → 参数回滚 + 危险提示', async () => {
    const resetHomeBeautify = vi.fn(async () => {
      throw new Error('boom');
    });
    const c = mountPanelBody({
      ...ACTS,
      homeBeautifyEnabled: true,
      homeBeautifySettings: settings({ cardRadius: 4, bgAlpha: 30 }),
      resetHomeBeautify,
    });
    c.setModel(model());
    c.showTab('beautify');

    const btn = c.root.querySelector<HTMLButtonElement>('.panel-content .acct-btn.ghost');
    if (!btn) throw new Error('缺恢复默认按钮');
    btn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await flush();

    expect(rowFor(c.root, '卡片圆角').querySelector<HTMLInputElement>('.slider-input')?.value).toBe(
      '4',
    );
    expect(
      rowFor(c.root, '背景透明度').querySelector<HTMLInputElement>('.slider-input')?.value,
    ).toBe('30');
    expect(c.root.querySelector('.panel-notice')?.textContent).toBe(
      '美化设置没保存成功 —— 稍后再试一次',
    );
    c.dispose();
  });

  it('成功路径：toggle / set 的调用参数正确且乐观更新生效', async () => {
    const toggleHomeBeautify = vi.fn(async (_next: boolean) => undefined);
    const setHomeBeautify = vi.fn(async (_patch: Partial<HomeBeautifySettings>) => undefined);
    const c: ReturnType<typeof mountPanelBody> = mountPanelBody({
      ...ACTS,
      homeBeautifyEnabled: false,
      homeBeautifySettings: settings(),
      toggleHomeBeautify,
      setHomeBeautify,
    } satisfies PanelActions);
    c.setModel(model());
    c.showTab('beautify');

    const master = inputOf(rowFor(c.root, '美化'));
    master.checked = true;
    master.dispatchEvent(new Event('change', { bubbles: true }));
    await flush();
    expect(toggleHomeBeautify).toHaveBeenCalledWith(true);
    expect(inputOf(rowFor(c.root, '美化')).checked).toBe(true);

    const hover = inputOf(rowFor(c.root, '悬浮效果'));
    hover.checked = false;
    hover.dispatchEvent(new Event('change', { bubbles: true }));
    await flush();
    expect(setHomeBeautify).toHaveBeenCalledWith({ hoverFx: false });
    expect(inputOf(rowFor(c.root, '悬浮效果')).checked).toBe(false);
    c.dispose();
  });
});

/**
 * ## 入口缓存：`homeBeautifyEnabled` 严格 `=== true`
 *
 * `entrypoints/content-panel.content.ts` 是 WXT 入口（import 即有副作用），
 * 所以与 `entry-panel-update-sync.test.ts` 同做法：读源码、剥注释/字符串后断言
 * 「那行代码真的会被执行」。行为侧另有一条：面板镜像拿到 `'true'`（字符串）仍为关。
 *
 * 反向验证：把批量读/应用里的严格判断改回 truthy（`Boolean(...)`）→ 相关用例必红。
 */
describe('★★ 入口缓存：enabled 默认开，仅显式 false 算关（源码断言）', () => {
  const ENTRY = maskCommentsAndStrings(
    readFileSync(resolve(process.cwd(), 'entrypoints/content-panel.content.ts'), 'utf8'),
  );

  it('applyBootPrefs：美化开关与设置从批量读结果落到缓存并归一化（ADR 0072）', () => {
    // 默认开的判据在 `readPanelBootPrefs()` 里（见 panel-boot-prefs.test.ts），
    // 入口只消费归一化后的布尔值与原始设置（再过一次 normalize）。
    expect(ENTRY).toContain('homeBeautifyEnabledCache = prefs.homeBeautifyEnabled;');
    expect(ENTRY).toContain('homeBeautifySettingsCache = normalizeHomeBeautifySettings(');
    expect(ENTRY).toContain('prefs.rawHomeBeautifySettings');
  });

  it('onChanged：仅显式 false 算关，settings 重新 normalize', () => {
    expect(ENTRY).toContain(
      'homeBeautifyEnabledCache = homeBeautifyEnabledChange.newValue !== false;',
    );
    expect(ENTRY).toContain('normalizeHomeBeautifySettings(');
  });

  it('面板镜像同样仅显式 false 算关：脏值 "true" 字符串按默认开渲染', () => {
    const c = mountPanelBody({
      ...ACTS,
      homeBeautifyEnabled: 'true' as unknown as boolean,
      homeBeautifySettings: settings(),
    });
    c.setModel(model());
    c.showTab('beautify');
    expect(inputOf(rowFor(c.root, '美化')).checked, '非 false 值按默认开').toBe(true);
    c.dispose();
  });
});
