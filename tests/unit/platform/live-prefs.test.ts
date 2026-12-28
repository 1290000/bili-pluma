// @vitest-environment jsdom

/**
 * 直播间两个偏好（2026-12-26）：自动最高画质默认关（`=== true`）、
 * 快捷键默认开（`!== false`）；`readLivePrefs()` 一次 `storage.get` 取两个键。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  LIVE_AUTO_QUALITY_ENABLED_KEY,
  LIVE_SHORTCUTS_ENABLED_KEY,
  readLiveAutoQualityEnabled,
  readLiveBootPrefs,
  readLivePrefs,
  readLiveShortcutsEnabled,
  writeLiveAutoQualityEnabled,
  writeLiveShortcutsEnabled,
} from '../../../src/platform/storage/ui-prefs-store';

function installFakeChrome(initial: Record<string, unknown> = {}): Record<string, unknown> {
  const store: Record<string, unknown> = { ...initial };
  vi.stubGlobal('chrome', {
    storage: {
      local: {
        get: vi.fn(async (keys: string | string[]) => {
          const list = Array.isArray(keys) ? keys : [keys];
          const out: Record<string, unknown> = {};
          for (const key of list) out[key] = store[key];
          return out;
        }),
        set: vi.fn(async (patch: Record<string, unknown>) => {
          Object.assign(store, patch);
        }),
      },
    },
  });
  return store;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('直播间偏好：默认值与读写', () => {
  it('自动最高画质默认关：只有显式 true 才算开，脏值 / 缺失都是关', async () => {
    installFakeChrome();
    expect(await readLiveAutoQualityEnabled()).toBe(false);
    for (const value of [1, 'true', {}, [], null, false]) {
      installFakeChrome({ [LIVE_AUTO_QUALITY_ENABLED_KEY]: value });
      expect(await readLiveAutoQualityEnabled(), String(value)).toBe(false);
    }
    installFakeChrome({ [LIVE_AUTO_QUALITY_ENABLED_KEY]: true });
    expect(await readLiveAutoQualityEnabled()).toBe(true);
  });

  it('快捷键默认开：只有显式 false 才算关，脏值 / 缺失都是开', async () => {
    installFakeChrome();
    expect(await readLiveShortcutsEnabled()).toBe(true);
    for (const value of [0, 'false', {}, [], null, '']) {
      installFakeChrome({ [LIVE_SHORTCUTS_ENABLED_KEY]: value });
      expect(await readLiveShortcutsEnabled(), String(value)).toBe(true);
    }
    installFakeChrome({ [LIVE_SHORTCUTS_ENABLED_KEY]: false });
    expect(await readLiveShortcutsEnabled()).toBe(false);
  });

  it('write 写回对应键，readLivePrefs 一次 get 取回两个值', async () => {
    const store = installFakeChrome();
    await writeLiveAutoQualityEnabled(true);
    await writeLiveShortcutsEnabled(false);
    expect(store[LIVE_AUTO_QUALITY_ENABLED_KEY]).toBe(true);
    expect(store[LIVE_SHORTCUTS_ENABLED_KEY]).toBe(false);

    const get = (
      globalThis as unknown as { chrome: { storage: { local: { get: ReturnType<typeof vi.fn> } } } }
    ).chrome.storage.local.get;
    expect(await readLivePrefs()).toEqual({ autoQuality: true, shortcuts: false });
    expect(get).toHaveBeenCalledTimes(1);
    expect(get.mock.calls[0]?.[0]).toEqual([
      LIVE_AUTO_QUALITY_ENABLED_KEY,
      LIVE_SHORTCUTS_ENABLED_KEY,
    ]);
  });

  it('storage 读失败时 readLivePrefs 回落默认（自动关、快捷键开）', async () => {
    vi.stubGlobal('chrome', {
      storage: { local: { get: vi.fn(async () => Promise.reject(new Error('boom'))) } },
    });
    await expect(readLivePrefs()).resolves.toEqual({ autoQuality: false, shortcuts: true });
  });

  it('readLiveBootPrefs 一次 get 取回两个直播开关 + 净化原始值（供 body 类名消费）', async () => {
    const cleanRaw = {
      options: { adEnabled: true, adPreserveLiveBanner: true },
      hideCategories: [],
    };
    const store = installFakeChrome({
      [LIVE_AUTO_QUALITY_ENABLED_KEY]: true,
      [LIVE_SHORTCUTS_ENABLED_KEY]: false,
      'pluma:clean-options': cleanRaw,
    });
    const get = (
      globalThis as unknown as { chrome: { storage: { local: { get: ReturnType<typeof vi.fn> } } } }
    ).chrome.storage.local.get;
    const prefs = await readLiveBootPrefs();
    expect(prefs).toEqual({ autoQuality: true, shortcuts: false, rawCleanOptions: cleanRaw });
    expect(get).toHaveBeenCalledTimes(1);
    expect(get.mock.calls[0]?.[0]).toHaveLength(3);
    expect(store['pluma:clean-options']).toBe(cleanRaw);
  });

  it('readLiveBootPrefs 读失败回落默认（自动关 / 快捷键开 / 净化 undefined）', async () => {
    vi.stubGlobal('chrome', {
      storage: { local: { get: vi.fn(async () => Promise.reject(new Error('boom'))) } },
    });
    await expect(readLiveBootPrefs()).resolves.toEqual({
      autoQuality: false,
      shortcuts: true,
      rawCleanOptions: undefined,
    });
  });
});
