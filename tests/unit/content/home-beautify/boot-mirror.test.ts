// @vitest-environment jsdom

/**
 * 美化启动镜像（ADR 0071）：`localStorage` 同步镜像的读写、容错与缩放比计算。
 *
 * 守：
 * - 写入 → 同步读出等价状态（settings 归一化）；
 * - 脏数据 / 损坏 JSON / 缺键 → null，不抛错；
 * - localStorage 抛错（隐私模式）→ 读写都静默降级；
 * - 缩放比：同屏幕宽度沿用基准；dpr 变大 → 比值 > 1；换屏幕宽度 / 无镜像 → 1；
 * - `sameHomeBeautifyState` 只比较 enabled 与 4 个视觉参数。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  BOOT_MIRROR_KEY,
  ZOOM_MIRROR_KEY,
  computeZoomFromMirror,
  readBootMirror,
  readZoomMirror,
  sameHomeBeautifyState,
  writeBootMirror,
  writeZoomMirror,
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

describe('boot mirror：缩放基准镜像与缩放比', () => {
  it('写入 → 同步读出基准', () => {
    writeZoomMirror(window, { base: 1, screenW: 1920 });
    expect(readZoomMirror(window)).toEqual({ base: 1, screenW: 1920 });
  });

  it('非法基准 → null', () => {
    window.localStorage.setItem(ZOOM_MIRROR_KEY, JSON.stringify({ base: 0, screenW: 1920 }));
    expect(readZoomMirror(window)).toBeNull();
  });

  it('同屏幕宽度：dpr 1.1 / 基准 1 → 缩放比 1.1；无镜像 → 1', () => {
    const win = {
      devicePixelRatio: 1.1,
      screen: { width: 1920 },
      localStorage: window.localStorage,
    } as unknown as Window;
    writeZoomMirror(win, { base: 1, screenW: 1920 });
    expect(computeZoomFromMirror(win)).toBeCloseTo(1.1, 5);

    window.localStorage.clear();
    expect(computeZoomFromMirror(win)).toBe(1);
  });

  it('屏幕宽度变化 → 基准失效 → 1', () => {
    writeZoomMirror(window, { base: 1, screenW: 1920 });
    const win = {
      devicePixelRatio: 1.25,
      screen: { width: 2560 },
      localStorage: window.localStorage,
    } as unknown as Window;
    expect(computeZoomFromMirror(win)).toBe(1);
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
