// @vitest-environment jsdom

/**
 * 面板启动期偏好批量读取（ADR 0072）：`readPanelBootPrefs()` 一次 `storage.get` 取齐 11 项。
 *
 * 反例：改回 11 次单项 `get` → 「只调用一次 get 且传入 11 个键」必红；
 * 漏掉某个默认值/归一化 → 对应字段断言必红。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  AMBILIGHT_DIFFUSION_KEY,
  AMBILIGHT_ENABLED_KEY,
  HOME_BEAUTIFY_ENABLED_KEY,
  HOME_BEAUTIFY_SETTINGS_KEY,
  readPanelBootPrefs,
} from '../../../src/platform/storage/ui-prefs-store';

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubGet(bag: Record<string, unknown>): ReturnType<typeof vi.fn> {
  const get = vi.fn(async (keys: string | string[]) => {
    const list = Array.isArray(keys) ? keys : [keys];
    const out: Record<string, unknown> = {};
    for (const k of list) out[k] = bag[k];
    return out;
  });
  vi.stubGlobal('chrome', { storage: { local: { get } } });
  return get;
}

describe('readPanelBootPrefs', () => {
  it('一次 storage.get 取齐 11 个键，并按各自口径归一化', async () => {
    const get = stubGet({
      'pluma:panel-entry-enabled': false,
      'pluma:feed-account-enabled': true,
      'pluma:comment-ip-enabled': true,
      'pluma:comment-tree-enabled': true,
      'pluma:live-auto-quality-enabled': true,
      'pluma:live-shortcuts-enabled': false,
      [AMBILIGHT_ENABLED_KEY]: true,
      [AMBILIGHT_DIFFUSION_KEY]: 'poisson',
      [HOME_BEAUTIFY_ENABLED_KEY]: true,
      [HOME_BEAUTIFY_SETTINGS_KEY]: { cardRadius: 12, bgAlpha: 60 },
      'pluma:panel-float-pos': { right: 48, top: 96 },
    });

    const prefs = await readPanelBootPrefs();

    expect(get).toHaveBeenCalledTimes(1);
    const keys = get.mock.calls[0]?.[0] as string[];
    expect(Array.isArray(keys)).toBe(true);
    expect(keys).toHaveLength(11);
    expect(keys).toEqual(
      expect.arrayContaining([
        'pluma:panel-entry-enabled',
        'pluma:feed-account-enabled',
        'pluma:comment-ip-enabled',
        'pluma:comment-tree-enabled',
        'pluma:live-auto-quality-enabled',
        'pluma:live-shortcuts-enabled',
        AMBILIGHT_ENABLED_KEY,
        AMBILIGHT_DIFFUSION_KEY,
        HOME_BEAUTIFY_ENABLED_KEY,
        HOME_BEAUTIFY_SETTINGS_KEY,
        'pluma:panel-float-pos',
      ]),
    );

    expect(prefs).toEqual({
      panelEntryEnabled: false,
      feedAccountEnabled: true,
      commentIpEnabled: true,
      commentTreeEnabled: true,
      liveAutoQualityEnabled: true,
      liveShortcutsEnabled: false,
      ambilightEnabled: true,
      ambilightDiffusion: 'poisson',
      homeBeautifyEnabled: true,
      rawHomeBeautifySettings: { cardRadius: 12, bgAlpha: 60 },
      panelFloatPos: { right: 48, top: 96 },
    });
  });

  it('空存储 / 非法值 → 默认值（面板入口开、取流账号/首页推荐流关、其余显示功能默认开、算法回落 poisson、位置 null）', async () => {
    stubGet({
      [AMBILIGHT_DIFFUSION_KEY]: 'nonsense',
      'pluma:panel-float-pos': { right: 'x', top: 1 },
      'pluma:home-beautify-enabled': 'false',
    });
    const prefs = await readPanelBootPrefs();
    expect(prefs.panelEntryEnabled).toBe(true);
    expect(prefs.feedAccountEnabled).toBe(false);
    expect(prefs.commentIpEnabled).toBe(true);
    expect(prefs.commentTreeEnabled).toBe(true);
    expect(prefs.liveAutoQualityEnabled).toBe(false);
    expect(prefs.liveShortcutsEnabled).toBe(true);
    expect(prefs.ambilightEnabled).toBe(true);
    expect(prefs.ambilightDiffusion).toBe('poisson');
    expect(prefs.homeBeautifyEnabled).toBe(true);
    expect(prefs.rawHomeBeautifySettings).toBeUndefined();
    expect(prefs.panelFloatPos).toBeNull();
  });

  it('storage.get 抛错 → 不抛错，返回与单项读取一致的兜底值', async () => {
    vi.stubGlobal('chrome', {
      storage: { local: { get: vi.fn(async () => Promise.reject(new Error('boom'))) } },
    });
    await expect(readPanelBootPrefs()).resolves.toEqual({
      panelEntryEnabled: true,
      feedAccountEnabled: false,
      commentIpEnabled: true,
      commentTreeEnabled: true,
      liveAutoQualityEnabled: false,
      liveShortcutsEnabled: true,
      ambilightEnabled: true,
      ambilightDiffusion: 'poisson',
      homeBeautifyEnabled: true,
      rawHomeBeautifySettings: undefined,
      panelFloatPos: null,
    });
  });
});
