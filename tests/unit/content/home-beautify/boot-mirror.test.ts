// @vitest-environment jsdom

/**
 * 美化启动镜像（ADR 0071）：`localStorage` 同步镜像的读写与容错。
 *
 * 守：
 * - 写入 → 同步读出等价状态（settings 归一化）；
 * - 脏数据 / 损坏 JSON / 缺键 → null，不抛错；
 * - localStorage 抛错（隐私模式）→ 读写都静默降级；
 * - `sameHomeBeautifyState` 只比较 enabled 与 4 个视觉参数。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  BOOT_MIRROR_KEY,
  readBootMirror,
  sameHomeBeautifyState,
  writeBootMirror,
} from '../../../../src/content/home-beautify/boot-mirror';
import { HOME_BEAUTIFY_DEFAULTS } from '../../../../src/shared/types/home-beautify';

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('boot mirror：美化状态同步镜像', () => {
  it('写入 → 同步读出（enabled 严格布尔 + settings 归一化）', () => {
    writeBootMirror(window, {
      enabled: true,
      settings: { cardRadius: 10, bgAlpha: 70, hoverFx: false, motion: true },
    });
    expect(readBootMirror(window)).toEqual({
      enabled: true,
      settings: { cardRadius: 10, bgAlpha: 70, hoverFx: false, motion: true },
    });
  });

  it('内容不变时不重复写 localStorage', () => {
    const state = { enabled: true, settings: { ...HOME_BEAUTIFY_DEFAULTS } };
    writeBootMirror(window, state);
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    writeBootMirror(window, state);
    expect(setItem).not.toHaveBeenCalled();
  });

  it('脏 settings 写入时归一化；读出也归一化', () => {
    window.localStorage.setItem(
      BOOT_MIRROR_KEY,
      JSON.stringify({ enabled: 'yes', settings: { cardRadius: 999, bgAlpha: -1 } }),
    );
    expect(readBootMirror(window)).toEqual({
      enabled: true,
      settings: { ...HOME_BEAUTIFY_DEFAULTS, cardRadius: 24, bgAlpha: 0 },
    });
  });

  it.each([
    ['缺键', null],
    ['损坏 JSON', '{oops'],
    ['数组', '[]'],
    ['null', 'null'],
  ])('非法镜像（%s）→ null', (_label, raw) => {
    if (raw !== null) window.localStorage.setItem(BOOT_MIRROR_KEY, raw);
    expect(readBootMirror(window)).toBeNull();
  });

  it('localStorage 抛错（隐私模式）→ 读写静默降级不抛', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(() =>
      writeBootMirror(window, { enabled: true, settings: { ...HOME_BEAUTIFY_DEFAULTS } }),
    ).not.toThrow();
    expect(readBootMirror(window)).toBeNull();
  });
});

describe('sameHomeBeautifyState', () => {
  it('enabled 或任一视觉参数不同 → false；全相同 → true', () => {
    const base = { enabled: true, settings: { ...HOME_BEAUTIFY_DEFAULTS } };
    expect(
      sameHomeBeautifyState(base, { enabled: true, settings: { ...HOME_BEAUTIFY_DEFAULTS } }),
    ).toBe(true);
    expect(sameHomeBeautifyState(base, { ...base, enabled: false })).toBe(false);
    expect(
      sameHomeBeautifyState(base, { enabled: true, settings: { ...base.settings, cardRadius: 8 } }),
    ).toBe(false);
    expect(
      sameHomeBeautifyState(base, { enabled: true, settings: { ...base.settings, motion: false } }),
    ).toBe(false);
  });
});
