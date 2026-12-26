// @vitest-environment jsdom

/**
 * 首页美化 content 侧状态：`readHomeBeautifyState()` 与纯函数 `applyHomeBeautifyChange()`。
 *
 * 覆盖（v2：4 参数，无 cardMaterial）：
 * - `readHomeBeautifyState`：enabled 仅显式 `false` 算关 + settings 归一化；读取失败回落
 *   `{ enabled: true, settings: 默认值 }`；旧 JSON 带 `cardMaterial` 被忽略；
 * - `applyHomeBeautifyChange`：只认两个美化键、不改入参；enabled 仅显式 `false` 算关
 *   （`1` / `'true'` / 键被删 → 默认开）；settings 重新 normalize（脏值 / 键被删 → 默认）。
 *
 * 反例验证：把 `applyHomeBeautifyChange` 的 `newValue !== false` 改成 `=== true` →
 * 「`1` / `'true'` → true」两条必红。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  applyHomeBeautifyChange,
  readHomeBeautifyState,
  type HomeBeautifyState,
} from '../../../../src/content/home-beautify/settings';
import { HOME_BEAUTIFY_DEFAULTS } from '../../../../src/shared/types/home-beautify';

function installFakeChrome(initial: Record<string, unknown>): void {
  let bag: Record<string, unknown> = { ...initial };
  vi.stubGlobal('chrome', {
    storage: {
      local: {
        get: vi.fn(async (key: string | string[]) => {
          const keys = Array.isArray(key) ? key : [key];
          const out: Record<string, unknown> = {};
          for (const k of keys) out[k] = bag[k];
          return out;
        }),
        set: vi.fn(async (patch: Record<string, unknown>) => {
          bag = { ...bag, ...patch };
        }),
      },
    },
  });
}

const BASE_STATE: HomeBeautifyState = {
  enabled: true,
  settings: { ...HOME_BEAUTIFY_DEFAULTS, cardRadius: 8, bgAlpha: 40 },
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('readHomeBeautifyState', () => {
  it('enabled=true + 合法设置 → 原样（已归一化）', async () => {
    installFakeChrome({
      'pluma:home-beautify-enabled': true,
      'pluma:home-beautify-settings': {
        cardRadius: 12,
        bgAlpha: 60,
        hoverFx: false,
        motion: false,
      },
    });
    expect(await readHomeBeautifyState()).toEqual({
      enabled: true,
      settings: {
        cardRadius: 12,
        bgAlpha: 60,
        hoverFx: false,
        motion: false,
      },
    });
  });

  it('ADR 0072：总开关与设置一次 storage.get 取回（不拆成两次 IPC）', async () => {
    installFakeChrome({
      'pluma:home-beautify-enabled': true,
      'pluma:home-beautify-settings': { cardRadius: 12, bgAlpha: 60 },
    });
    await readHomeBeautifyState();
    const get = vi.mocked(chrome.storage.local.get);
    expect(get).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledWith([
      'pluma:home-beautify-enabled',
      'pluma:home-beautify-settings',
    ]);
  });

  it('旧 JSON 带 cardMaterial → 读回归一化后无该字段（不报错）', async () => {
    installFakeChrome({
      'pluma:home-beautify-enabled': true,
      'pluma:home-beautify-settings': {
        cardRadius: 12,
        bgAlpha: 60,
        hoverFx: false,
        motion: false,
        cardMaterial: 'glass',
      },
    });
    const state = await readHomeBeautifyState();
    expect(state.enabled).toBe(true);
    expect(state.settings).toEqual({
      cardRadius: 12,
      bgAlpha: 60,
      hoverFx: false,
      motion: false,
    });
    expect('cardMaterial' in state.settings).toBe(false);
  });

  it.each([
    ['数字 1', 1],
    ['字符串 "true"', 'true'],
    ['对象', {}],
  ])('enabled 非 false 脏值（%s）→ 开（仅显式 false 算关）', async (_label, value) => {
    installFakeChrome({ 'pluma:home-beautify-enabled': value });
    const state = await readHomeBeautifyState();
    expect(state.enabled).toBe(true);
    expect(state.settings).toEqual(HOME_BEAUTIFY_DEFAULTS);
  });

  it('settings 脏值 → 归一化后返回（默认 bgAlpha 0）', async () => {
    installFakeChrome({
      'pluma:home-beautify-enabled': true,
      'pluma:home-beautify-settings': { cardRadius: 999, bgAlpha: -5, cardMaterial: 'neon' },
    });
    const state = await readHomeBeautifyState();
    expect(state.enabled).toBe(true);
    expect(state.settings).toEqual({
      ...HOME_BEAUTIFY_DEFAULTS,
      cardRadius: 24,
      bgAlpha: 0,
    });
  });

  it('键都不存在 → 开 + 全默认', async () => {
    installFakeChrome({});
    expect(await readHomeBeautifyState()).toEqual({
      enabled: true,
      settings: HOME_BEAUTIFY_DEFAULTS,
    });
  });

  it('storage 抛错 → 开 + 全默认（不抛）', async () => {
    vi.stubGlobal('chrome', {
      storage: { local: { get: vi.fn(async () => Promise.reject(new Error('boom'))) } },
    });
    expect(await readHomeBeautifyState()).toEqual({
      enabled: true,
      settings: HOME_BEAUTIFY_DEFAULTS,
    });
  });
});

describe('applyHomeBeautifyChange（纯函数）', () => {
  it('changes 里没有美化键 → 原样返回 prev', () => {
    const prev = { ...BASE_STATE };
    expect(applyHomeBeautifyChange(prev, {})).toBe(prev);
    expect(applyHomeBeautifyChange(prev, { 'pluma:clean-options': { newValue: {} } })).toBe(prev);
  });

  it('只改 enabled：settings 保持不变', () => {
    const next = applyHomeBeautifyChange(BASE_STATE, {
      'pluma:home-beautify-enabled': { newValue: false },
    });
    expect(next.enabled).toBe(false);
    expect(next.settings).toEqual(BASE_STATE.settings);
  });

  it('enabled 仅显式 false 算关：1 / "true" / 键被删（undefined）都按默认开', () => {
    for (const value of [1, 'true', {}, null, undefined]) {
      const next = applyHomeBeautifyChange(BASE_STATE, {
        'pluma:home-beautify-enabled': { newValue: value },
      });
      expect(next.enabled, `newValue=${String(value)}`).toBe(true);
    }
    const off = applyHomeBeautifyChange(BASE_STATE, {
      'pluma:home-beautify-enabled': { newValue: false },
    });
    expect(off.enabled).toBe(false);
  });

  it('只改 settings：重新 normalize（越界 / 旧 cardMaterial 收敛）', () => {
    const next = applyHomeBeautifyChange(BASE_STATE, {
      'pluma:home-beautify-settings': {
        newValue: {
          cardRadius: 99,
          bgAlpha: -3,
          hoverFx: 1,
          motion: 'no',
          cardMaterial: 'neon',
        },
      },
    });
    expect(next.enabled).toBe(true);
    expect(next.settings).toEqual({
      cardRadius: 24,
      bgAlpha: 0,
      hoverFx: true,
      motion: true,
    });
    expect('cardMaterial' in next.settings).toBe(false);
  });

  it('settings 键被删（newValue undefined）→ 全默认', () => {
    const next = applyHomeBeautifyChange(BASE_STATE, {
      'pluma:home-beautify-settings': { newValue: undefined },
    });
    expect(next.settings).toEqual(HOME_BEAUTIFY_DEFAULTS);
  });

  it('两个键同一次变化 → 同时折叠', () => {
    const next = applyHomeBeautifyChange(
      { ...BASE_STATE, enabled: false },
      {
        'pluma:home-beautify-enabled': { newValue: true },
        'pluma:home-beautify-settings': { newValue: { cardRadius: 4, cardMaterial: 'glass' } },
      },
    );
    expect(next.enabled).toBe(true);
    expect(next.settings).toEqual({
      ...HOME_BEAUTIFY_DEFAULTS,
      cardRadius: 4,
    });
  });

  it('不改入参（纯函数）', () => {
    const prev: HomeBeautifyState = {
      enabled: true,
      settings: { ...HOME_BEAUTIFY_DEFAULTS },
    };
    const snapshot = JSON.stringify(prev);
    applyHomeBeautifyChange(prev, {
      'pluma:home-beautify-enabled': { newValue: false },
      'pluma:home-beautify-settings': { newValue: { cardRadius: 2 } },
    });
    expect(JSON.stringify(prev)).toBe(snapshot);
  });
});
