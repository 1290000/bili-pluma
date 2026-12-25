// @vitest-environment jsdom

/**
 * 首页美化 / 悬浮控件位置的存储层（T01，02-architecture §2.6）。
 *
 * 本文件只测「读到什么就返回什么、缺省怎么算」这一层：
 * - `readHomeBeautifyEnabled` 严格 `=== true`（`1` / `'true'` / `{}` 全关）；
 * - `readRawHomeBeautifySettings` 原样返回（不归一化）；
 * - `writeHomeBeautifySettings` 写前归一化（脏值 / 旧 `cardMaterial` 永不落盘）；
 * - `readPanelFloatPos` 非法形状 → `null`；`writePanelFloatPos` 写前 `Math.round`。
 *
 * 反例验证：把 `readHomeBeautifyEnabled` 的 `=== true` 改成 truthy（`!!v`）→
 * 「`1` / `'true'` / `{}` → false」三条必红。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';

import { normalizeHomeBeautifySettings } from '../../../../src/shared/types/home-beautify';

/**
 * 内存版 `chrome.storage.local`。
 *
 * `ui-prefs-store.ts` 只用 `chrome.storage.local.get/set` 两个方法，
 * 所以这里只需要实现这两个（照 `tests/unit/platform/panel-entry-store.test.ts`）。
 */
function installFakeChrome(initial: Record<string, unknown>): void {
  let bag: Record<string, unknown> = { ...initial };

  const fake = {
    storage: {
      local: {
        get: vi.fn(async (key: string) => ({ [key]: bag[key] })),
        set: vi.fn(async (patch: Record<string, unknown>) => {
          bag = { ...bag, ...patch };
        }),
      },
    },
  };

  vi.stubGlobal('chrome', fake);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('键名常量', () => {
  it('三个键与架构 §2.6 的字面量一致', async () => {
    const store = await import('@platform/storage/ui-prefs-store');
    expect(store.HOME_BEAUTIFY_ENABLED_KEY).toBe('pluma:home-beautify-enabled');
    expect(store.HOME_BEAUTIFY_SETTINGS_KEY).toBe('pluma:home-beautify-settings');
    expect(store.PANEL_FLOAT_POS_KEY).toBe('pluma:panel-float-pos');
  });
});

describe('readHomeBeautifyEnabled：严格 === true', () => {
  it('键不存在 → false', async () => {
    installFakeChrome({});
    const { readHomeBeautifyEnabled } = await import('@platform/storage/ui-prefs-store');
    expect(await readHomeBeautifyEnabled()).toBe(false);
  });

  it('显式 true → true', async () => {
    installFakeChrome({ 'pluma:home-beautify-enabled': true });
    const { readHomeBeautifyEnabled } = await import('@platform/storage/ui-prefs-store');
    expect(await readHomeBeautifyEnabled()).toBe(true);
  });

  it('显式 false → false', async () => {
    installFakeChrome({ 'pluma:home-beautify-enabled': false });
    const { readHomeBeautifyEnabled } = await import('@platform/storage/ui-prefs-store');
    expect(await readHomeBeautifyEnabled()).toBe(false);
  });

  it.each([
    ['数字 1', 1],
    ['字符串 "true"', 'true'],
    ['对象', {}],
    ['数组', []],
    ['null', null],
  ])('非布尔脏值（%s）→ false（不是 truthy 就开）', async (_label, value) => {
    installFakeChrome({ 'pluma:home-beautify-enabled': value });
    const { readHomeBeautifyEnabled } = await import('@platform/storage/ui-prefs-store');
    expect(await readHomeBeautifyEnabled()).toBe(false);
  });

  it('storage 抛错 → 静默回落 false（fail-closed）', async () => {
    vi.stubGlobal('chrome', {
      storage: { local: { get: vi.fn(async () => Promise.reject(new Error('boom'))) } },
    });
    const { readHomeBeautifyEnabled } = await import('@platform/storage/ui-prefs-store');
    expect(await readHomeBeautifyEnabled()).toBe(false);
  });
});

describe('writeHomeBeautifyEnabled', () => {
  it('写进去的值能被原样读回，且落在自己的键上', async () => {
    installFakeChrome({});
    const store = await import('@platform/storage/ui-prefs-store');

    await store.writeHomeBeautifyEnabled(true);
    expect(await store.readHomeBeautifyEnabled()).toBe(true);
    expect(chrome.storage.local.set).toHaveBeenCalledWith({ 'pluma:home-beautify-enabled': true });

    await store.writeHomeBeautifyEnabled(false);
    expect(await store.readHomeBeautifyEnabled()).toBe(false);
  });
});

describe('readRawHomeBeautifySettings：原样返回，不归一化', () => {
  it('脏值 / 越界值 / 旧 cardMaterial 原样返回，归一化交给消费方', async () => {
    const raw = { cardRadius: 999, bgAlpha: -5, cardMaterial: 'neon' };
    installFakeChrome({ 'pluma:home-beautify-settings': raw });
    const { readRawHomeBeautifySettings } = await import('@platform/storage/ui-prefs-store');
    expect(await readRawHomeBeautifySettings()).toEqual(raw);
  });

  it('键不存在 → undefined', async () => {
    installFakeChrome({});
    const { readRawHomeBeautifySettings } = await import('@platform/storage/ui-prefs-store');
    expect(await readRawHomeBeautifySettings()).toBeUndefined();
  });
});

describe('writeHomeBeautifySettings：写前归一化', () => {
  it('越界 / 非数 / 非布尔 / 旧 cardMaterial 都在落盘前收敛（未知字段被丢弃）', async () => {
    installFakeChrome({});
    const store = await import('@platform/storage/ui-prefs-store');

    await store.writeHomeBeautifySettings({
      cardRadius: 99,
      bgAlpha: -5,
      hoverFx: 1 as unknown as boolean,
      motion: 'no' as unknown as boolean,
      cardMaterial: 'neon',
    } as unknown as Parameters<typeof store.writeHomeBeautifySettings>[0]);

    const stored = await store.readRawHomeBeautifySettings();
    expect(stored).toEqual({
      cardRadius: 24,
      bgAlpha: 0,
      hoverFx: true,
      motion: true,
    });
    expect('cardMaterial' in (stored as Record<string, unknown>)).toBe(false);
  });

  it('旧 JSON 带 cardMaterial 读回后经归一化不再有该字段', async () => {
    installFakeChrome({
      'pluma:home-beautify-settings': {
        cardRadius: 10,
        bgAlpha: 70,
        hoverFx: false,
        motion: true,
        cardMaterial: 'tint',
      },
    });
    const store = await import('@platform/storage/ui-prefs-store');
    const raw = await store.readRawHomeBeautifySettings();
    const normalized = normalizeHomeBeautifySettings(raw);
    expect(normalized).toEqual({
      cardRadius: 10,
      bgAlpha: 70,
      hoverFx: false,
      motion: true,
    });
    expect('cardMaterial' in normalized).toBe(false);
  });

  it('合法值原样落盘', async () => {
    installFakeChrome({});
    const store = await import('@platform/storage/ui-prefs-store');
    const settings = {
      cardRadius: 12,
      bgAlpha: 60,
      hoverFx: false,
      motion: false,
    };

    await store.writeHomeBeautifySettings(settings);
    expect(await store.readRawHomeBeautifySettings()).toEqual(settings);
  });
});

describe('readPanelFloatPos：非法形状 → null', () => {
  it('合法形状原样返回', async () => {
    installFakeChrome({ 'pluma:panel-float-pos': { right: 16, top: 132 } });
    const { readPanelFloatPos } = await import('@platform/storage/ui-prefs-store');
    expect(await readPanelFloatPos()).toEqual({ right: 16, top: 132 });
  });

  it.each([
    ['键不存在', undefined],
    ['null', null],
    ['字符串', 'x'],
    ['数字', 42],
    ['数组', [16, 132]],
    ['缺 top', { right: 16 }],
    ['缺 right', { top: 132 }],
    ['right 是字符串', { right: '16', top: 132 }],
    ['right 是 NaN', { right: Number.NaN, top: 132 }],
    ['top 是 Infinity', { right: 16, top: Number.POSITIVE_INFINITY }],
    ['两个都是 null', { right: null, top: null }],
  ])('%s → null', async (_label, value) => {
    installFakeChrome({ 'pluma:panel-float-pos': value });
    const { readPanelFloatPos } = await import('@platform/storage/ui-prefs-store');
    expect(await readPanelFloatPos()).toBeNull();
  });

  it('storage 抛错 → null（不抛）', async () => {
    vi.stubGlobal('chrome', {
      storage: { local: { get: vi.fn(async () => Promise.reject(new Error('boom'))) } },
    });
    const { readPanelFloatPos } = await import('@platform/storage/ui-prefs-store');
    expect(await readPanelFloatPos()).toBeNull();
  });
});

describe('writePanelFloatPos：写前 round', () => {
  it('小数四舍五入后落盘，读回一致', async () => {
    installFakeChrome({});
    const store = await import('@platform/storage/ui-prefs-store');

    await store.writePanelFloatPos({ right: 16.6, top: 131.4 });
    expect(chrome.storage.local.set).toHaveBeenCalledWith({
      'pluma:panel-float-pos': { right: 17, top: 131 },
    });
    expect(await store.readPanelFloatPos()).toEqual({ right: 17, top: 131 });
  });
});
