// @vitest-environment jsdom

/**
 * 美化 Tab 的 Preact 试点（B-lite T03，ADR 0056 §6.2）。
 *
 * 守什么：
 * - `mountPreactTab` / `unmountPreactTab`：挂载渲染 5 控件 + 恢复默认；卸载后容器
 *   `childElementCount === 0`（幂等）；`tabs.ts#beautifyTab`（旧导出）也走 Preact —— 卸载能清空它；
 * - 回调：总开关 / 滑块（`input` 只改文本不写存储、`change` 才回调）/ 开关 / 恢复默认；
 * - 总开关关着：4 子控件 disabled + dim 值保留，总开关可点，恢复默认 disabled；
 * - 面板级（`mountPanelBody`）：美化 Tab 挂到**跨 render 复用的持久容器**；切 Tab 往返 10 次
 *   —— 切走 `unmountPreactTab`（容器清空、脱离文档）、切回恢复、无重复 `.tab-pane`；
 * - 事件 `stopPropagation`：点击不冒泡到 `document`（面板浮在 B站 页面之上）。
 *
 * 反向验证：
 * - 删 `unmountPreactTab` 的 `render(null, …)` → 「卸载后 childElementCount === 0」必红；
 * - 美化 Tab 改回旧纯 DOM（不调 `mountPreactTab`）→「`unmountPreactTab` 能清空 `beautifyTab()` 的容器」必红。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { h } from 'preact';

import { BeautifyTab } from '../../../../src/content/panel/preact/BeautifyTab';
import { mountPreactTab, unmountPreactTab } from '../../../../src/content/panel/preact/mount';
import { beautifyTab } from '../../../../src/content/panel/tabs';
import { mountPanelBody } from '../../../../src/content/panel/panel';
import type { PanelModel } from '../../../../src/content/panel/panel-data';
import { DEFAULT_CLEAN_OPTIONS } from '../../../../src/content/site-clean/clean-options';
import {
  HOME_BEAUTIFY_DEFAULTS,
  type HomeBeautifySettings,
} from '../../../../src/shared/types/home-beautify';
import { tick } from '../home-beautify/helpers/preact';

vi.mock('@platform/storage/ui-prefs-store', () => ({
  readRawCleanOptions: async () => undefined,
  writeCleanOptionFlags: async () => undefined,
  writeCleanHideCategories: async () => undefined,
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

function mountInto(overrides: { enabled?: boolean; settings?: HomeBeautifySettings } = {}) {
  const container = document.createElement('div');
  container.className = 'tab-pane';
  document.body.appendChild(container);
  const actions = {
    onToggleEnabled: vi.fn(),
    onPatch: vi.fn(),
    onReset: vi.fn(),
  };
  mountPreactTab(
    container,
    h(BeautifyTab, {
      enabled: overrides.enabled ?? true,
      settings: overrides.settings ?? settings(),
      ...actions,
    }),
  );
  return { container, actions };
}

beforeEach(() => {
  document.body.textContent = '';
});

describe('mountPreactTab / unmountPreactTab', () => {
  it('渲染 5 控件 + 恢复默认（DOM 契约：row / switch / slider-box / acct-btn ghost）', () => {
    const { container } = mountInto();
    const labels = Array.from(container.querySelectorAll('.row')).map(
      (row) => row.querySelector('.row-label')?.firstElementChild?.textContent,
    );
    expect(labels).toEqual(['美化', '卡片圆角', '背景透明度', '悬浮效果', '动效']);

    const radius = rowFor(container, '卡片圆角');
    expect(radius.className).toBe('row slider-row');
    expect(radius.querySelector('.slider-box .slider-input')?.getAttribute('type')).toBe('range');
    expect(radius.querySelector('.slider-value')?.textContent).toBe('16px');

    const master = rowFor(container, '美化');
    expect(master.querySelector('.switch .knob')).not.toBeNull();
    expect(inputOf(master).checked).toBe(true);

    const buttons = Array.from(container.querySelectorAll('button'));
    expect(buttons.length).toBe(1);
    expect(buttons[0]?.textContent).toBe('恢复默认');
    expect(buttons[0]?.className).toBe('acct-btn ghost');
    expect(buttons[0]?.type).toBe('button');
  });

  it('回调：总开关 / 滑块（input 只改文本不回调、change 才回调）/ 开关 / 恢复默认', async () => {
    const { container, actions } = mountInto();

    const master = inputOf(rowFor(container, '美化'));
    master.checked = false;
    master.dispatchEvent(new Event('change', { bubbles: true }));
    expect(actions.onToggleEnabled).toHaveBeenCalledWith(false);

    const radiusRow = rowFor(container, '卡片圆角');
    const range = radiusRow.querySelector<HTMLInputElement>('.slider-input');
    if (!range) throw new Error('缺 range');
    range.value = '20';
    range.dispatchEvent(new Event('input', { bubbles: true }));
    await tick();
    expect(radiusRow.querySelector('.slider-value')?.textContent).toBe('20px');
    expect(actions.onPatch, 'input 事件不许写存储').not.toHaveBeenCalled();
    range.dispatchEvent(new Event('change', { bubbles: true }));
    expect(actions.onPatch).toHaveBeenCalledTimes(1);
    expect(actions.onPatch).toHaveBeenCalledWith({ cardRadius: 20 });

    const hover = inputOf(rowFor(container, '悬浮效果'));
    hover.checked = false;
    hover.dispatchEvent(new Event('change', { bubbles: true }));
    expect(actions.onPatch).toHaveBeenCalledWith({ hoverFx: false });

    const reset = container.querySelector<HTMLButtonElement>('button');
    reset?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(actions.onReset).toHaveBeenCalledTimes(1);
  });

  it('恢复默认（props 变 16）后滑块 output 同步刷新（P4：state 渲染而非 ref 直改）', async () => {
    const { container, actions } = mountInto();
    const range = rowFor(container, '卡片圆角').querySelector<HTMLInputElement>('.slider-input');
    if (!range) throw new Error('缺 range');
    range.value = '8';
    range.dispatchEvent(new Event('input', { bubbles: true }));
    await tick();
    expect(rowFor(container, '卡片圆角').querySelector('.slider-value')?.textContent).toBe('8px');
    expect(actions.onPatch, '拖动中不写存储').not.toHaveBeenCalled();

    // 模拟 change 落库：props 16 → 8（与真实 onPatch 一致）
    mountPreactTab(
      container,
      h(BeautifyTab, { enabled: true, settings: settings({ cardRadius: 8 }), ...actions }),
    );
    await tick();
    expect(rowFor(container, '卡片圆角').querySelector('.slider-value')?.textContent).toBe('8px');

    // 模拟「恢复默认」：props 8 → 16 → output 必须跟着回到 16px
    mountPreactTab(
      container,
      h(BeautifyTab, { enabled: true, settings: settings({ cardRadius: 16 }), ...actions }),
    );
    await tick();
    expect(rowFor(container, '卡片圆角').querySelector('.slider-value')?.textContent).toBe('16px');
    expect(
      rowFor(container, '卡片圆角').querySelector<HTMLInputElement>('.slider-input')?.value,
    ).toBe('16');
  });

  it('总开关关：4 子控件 disabled + dim 值保留，总开关可点，恢复默认 disabled', () => {
    const { container } = mountInto({
      enabled: false,
      settings: settings({ cardRadius: 12, bgAlpha: 40, hoverFx: true, motion: false }),
    });
    const master = rowFor(container, '美化');
    expect(inputOf(master).disabled).toBe(false);
    expect(master.classList.contains('dim')).toBe(false);

    for (const label of ['卡片圆角', '背景透明度', '悬浮效果', '动效']) {
      const row = rowFor(container, label);
      expect(row.classList.contains('dim'), `${label} 行应含 dim`).toBe(true);
      const inputs = Array.from(row.querySelectorAll<HTMLInputElement>('input'));
      expect(inputs.length).toBeGreaterThan(0);
      expect(
        inputs.every((i) => i.disabled),
        `${label} 的控件应全部 disabled`,
      ).toBe(true);
    }
    expect(
      rowFor(container, '卡片圆角').querySelector<HTMLInputElement>('.slider-input')?.value,
    ).toBe('12');
    expect(rowFor(container, '背景透明度').querySelector('.slider-value')?.textContent).toBe('40%');
    expect(container.querySelector<HTMLButtonElement>('button')?.disabled).toBe(true);
  });

  it('unmountPreactTab：容器 childElementCount === 0（幂等）', () => {
    const { container } = mountInto();
    expect(container.childElementCount).toBe(6);

    unmountPreactTab(container);
    expect(container.childElementCount).toBe(0);
    expect(() => unmountPreactTab(container)).not.toThrow();
    expect(container.childElementCount).toBe(0);
  });

  it('tabs.ts 的 beautifyTab() 旧导出也走 Preact：unmountPreactTab 能清空它', () => {
    const actions = { toggleEnabled: vi.fn(), setSetting: vi.fn(), reset: vi.fn() };
    const box = beautifyTab({ enabled: true, settings: settings() }, actions);
    expect(box.className).toBe('tab-pane');
    expect(box.querySelectorAll('.row').length).toBe(5);

    // 只有 Preact 挂载的容器才会被 render(null) 清空 —— 旧纯 DOM 实现这里仍是 6 个子节点
    unmountPreactTab(box);
    expect(box.childElementCount).toBe(0);
  });

  it('点击控件不冒泡到 document（stopPropagation）', () => {
    const { container } = mountInto();
    const docClick = vi.fn();
    document.addEventListener('click', docClick, false);
    try {
      const targets = [
        rowFor(container, '卡片圆角').querySelector('.slider-input'),
        rowFor(container, '美化').querySelector('input'),
        rowFor(container, '悬浮效果').querySelector('input'),
        container.querySelector('button'),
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

describe('面板级：美化 Tab 挂到持久容器，切 Tab 往返不泄漏', () => {
  it('mountPanelBody → showTab(beautify) 渲染 Preact 子树；切走卸载（容器清空且脱离文档）、切回恢复；10 次往返无残留', () => {
    const c = mountPanelBody(ACTS);
    c.setModel(model());
    // isConnected 需要根节点在文档里（mountPanelBody 的 root 默认是游离的）
    document.body.appendChild(c.root);
    c.showTab('beautify');

    const content = c.root.querySelector<HTMLElement>('.panel-content');
    const pane = content?.querySelector<HTMLElement>('.tab-pane');
    expect(pane).not.toBeNull();
    expect(pane?.querySelectorAll('.row').length).toBe(5);

    for (let i = 0; i < 10; i += 1) {
      c.showTab('quality');
      expect(pane?.childElementCount, `round ${i} 切走应卸载`).toBe(0);
      expect(pane?.isConnected, `round ${i} 切走后容器不应留在 content 里`).toBe(false);
      expect(c.root.querySelectorAll('.panel-content .tab-pane').length).toBe(1);

      c.showTab('beautify');
      expect(pane?.isConnected, `round ${i} 切回应重新挂上`).toBe(true);
      expect(pane?.querySelectorAll('.row').length).toBe(5);
      expect(c.root.querySelectorAll('.panel-content .tab-pane').length).toBe(1);
    }

    c.dispose();
    // dispose 也卸载：容器被清空
    expect(pane?.childElementCount).toBe(0);
    c.root.remove();
  });
});
