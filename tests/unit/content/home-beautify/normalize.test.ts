/**
 * 首页美化设置归一化（v2，PLAN §6）。
 *
 * 归一化是**唯一**的默认值与边界真相源：存储层只存取、消费方只调用它。
 * 本文件把每条规则钉住：
 * - 非对象 / 数组 / null / 字符串 / 数字 → 全默认；
 * - 越界 clamp、小数 `Math.round`、NaN / Infinity 回落默认；
 * - 缺字段补默认、未知字段丢弃（含旧版 `cardMaterial`）；
 * - 非布尔 `hoverFx` / `motion` 回落 `true`；
 * - 永不抛错（连属性读取抛异常也回落全默认）。
 *
 * 反例验证（改回旧行为必红）：
 * - 删掉 `cardRadius` 的 clamp → 「25 → 24」「-1 → 0」两条必红；
 * - 把 `hoverFx` 的 `typeof === 'boolean'` 改成 truthy → 「`1` → true」之外，
 *   「`'false'` 之类的非布尔 → true」也钉住了非布尔不会被误当 false；
 * - 重新接受 `cardMaterial`（写进结果对象）→ 「旧数据 cardMaterial 被忽略」必红。
 */

import { describe, expect, it } from 'vitest';

import {
  HOME_BEAUTIFY_DEFAULTS,
  HOME_BEAUTIFY_LIMITS,
  normalizeHomeBeautifySettings,
} from '../../../../src/shared/types/home-beautify';

describe('常量（默认值 / 边界）', () => {
  it('默认值与用户 2026-12-26 默认设置一致（圆角 18 / 透明度 0 / 悬浮开 / 动效开）', () => {
    expect(HOME_BEAUTIFY_DEFAULTS).toEqual({
      cardRadius: 18,
      bgAlpha: 0,
      hoverFx: true,
      motion: true,
    });
  });

  it('边界为 cardRadius 0..24 / bgAlpha 0..100', () => {
    expect(HOME_BEAUTIFY_LIMITS.cardRadius).toEqual([0, 24]);
    expect(HOME_BEAUTIFY_LIMITS.bgAlpha).toEqual([0, 100]);
  });

  it('不再导出材质白名单 / 材质字段（v2 glass-only）', async () => {
    const mod = (await import('../../../../src/shared/types/home-beautify')) as Record<
      string,
      unknown
    >;
    expect('HOME_BEAUTIFY_MATERIALS' in mod).toBe(false);
  });
});

describe('非法入参 → 全默认', () => {
  it.each([
    ['undefined', undefined],
    ['null', null],
    ['字符串', 'garbage'],
    ['数字', 42],
    ['布尔', true],
    ['数组', []],
    ['数组（带字段）', [{ cardRadius: 24 }]],
  ])('%s → 全默认', (_label, raw) => {
    expect(normalizeHomeBeautifySettings(raw)).toEqual(HOME_BEAUTIFY_DEFAULTS);
  });

  it('返回的是新对象，不是共享的默认值引用', () => {
    const result = normalizeHomeBeautifySettings(null);
    expect(result).not.toBe(HOME_BEAUTIFY_DEFAULTS);
    expect(result).toEqual(HOME_BEAUTIFY_DEFAULTS);
  });
});

describe('cardRadius：有限数 → round → clamp 0..24，否则 18', () => {
  it.each([
    [-1, 0],
    [-100, 0],
    [0, 0],
    [24, 24],
    [25, 24],
    [999, 24],
    [16.6, 17],
    [15.4, 15],
    [0.4, 0],
  ])('%s → %s', (input, expected) => {
    expect(normalizeHomeBeautifySettings({ cardRadius: input }).cardRadius).toBe(expected);
  });

  it.each([
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
    ['-Infinity', Number.NEGATIVE_INFINITY],
    ['字符串数字', '10'],
    ['null', null],
    ['布尔', true],
  ])('非有限数 / 非数（%s）→ 默认 18', (_label, input) => {
    expect(normalizeHomeBeautifySettings({ cardRadius: input }).cardRadius).toBe(18);
  });
});

describe('bgAlpha：有限数 → round → clamp 0..100，否则 0', () => {
  it.each([
    [-1, 0],
    [-50, 0],
    [0, 0],
    [50.4, 50],
    [50.6, 51],
    [100, 100],
    [101, 100],
    [1000, 100],
  ])('%s → %s', (input, expected) => {
    expect(normalizeHomeBeautifySettings({ bgAlpha: input }).bgAlpha).toBe(expected);
  });

  it.each([
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
    ['字符串数字', '50'],
    ['对象', {}],
  ])('非有限数 / 非数（%s）→ 默认 0', (_label, input) => {
    expect(normalizeHomeBeautifySettings({ bgAlpha: input }).bgAlpha).toBe(0);
  });

  it('缺省 bgAlpha → 0', () => {
    expect(normalizeHomeBeautifySettings({}).bgAlpha).toBe(0);
  });
});

describe('hoverFx / motion：仅 typeof === boolean 才采用，否则 true', () => {
  it('布尔值被原样采用', () => {
    expect(normalizeHomeBeautifySettings({ hoverFx: false, motion: false })).toMatchObject({
      hoverFx: false,
      motion: false,
    });
    expect(normalizeHomeBeautifySettings({ hoverFx: true, motion: true })).toMatchObject({
      hoverFx: true,
      motion: true,
    });
  });

  it.each([
    ['数字 1', 1],
    ['字符串 "true"', 'true'],
    ['字符串 "false"', 'false'],
    ['对象', {}],
    ['null', null],
    ['0', 0],
  ])('非布尔 hoverFx（%s）→ 回落 true', (_label, input) => {
    expect(normalizeHomeBeautifySettings({ hoverFx: input }).hoverFx).toBe(true);
  });

  it.each([
    ['数字 0', 0],
    ['字符串 "false"', 'false'],
    ['数组', []],
    ['undefined', undefined],
  ])('非布尔 motion（%s）→ 回落 true', (_label, input) => {
    expect(normalizeHomeBeautifySettings({ motion: input }).motion).toBe(true);
  });
});

describe('旧数据 cardMaterial / 未知字段：一律忽略，不抛错', () => {
  it.each(['solid', 'tint', 'glass', 'neon', 1, null, {}])(
    'cardMaterial = %o 被忽略，结果不含该字段',
    (material) => {
      const result = normalizeHomeBeautifySettings({ cardMaterial: material });
      expect(result).toEqual(HOME_BEAUTIFY_DEFAULTS);
      expect('cardMaterial' in result).toBe(false);
      expect(Object.keys(result).sort()).toEqual(['bgAlpha', 'cardRadius', 'hoverFx', 'motion']);
    },
  );

  it('旧版 5 字段 JSON（含 cardMaterial）读回后只剩 4 字段', () => {
    const result = normalizeHomeBeautifySettings({
      cardRadius: 12,
      bgAlpha: 80,
      hoverFx: false,
      motion: false,
      cardMaterial: 'tint',
    });
    expect(result).toEqual({
      cardRadius: 12,
      bgAlpha: 80,
      hoverFx: false,
      motion: false,
    });
    expect('cardMaterial' in result).toBe(false);
  });

  it('缺字段补默认 / 未知字段丢弃', () => {
    expect(normalizeHomeBeautifySettings({ cardRadius: 20 })).toEqual({
      ...HOME_BEAUTIFY_DEFAULTS,
      cardRadius: 20,
    });

    const result = normalizeHomeBeautifySettings({
      cardRadius: 12,
      bgAlpha: 80,
      hoverFx: false,
      motion: false,
      unknownField: 'should-be-dropped',
      enabled: true,
    });
    expect(Object.keys(result).sort()).toEqual(['bgAlpha', 'cardRadius', 'hoverFx', 'motion']);
    expect('unknownField' in result).toBe(false);
    expect('enabled' in result).toBe(false);
    expect(result).toEqual({
      cardRadius: 12,
      bgAlpha: 80,
      hoverFx: false,
      motion: false,
    });
  });
});

describe('永不抛错', () => {
  it('属性读取抛异常 → 回落全默认，不抛', () => {
    const raw: Record<string, unknown> = {};
    Object.defineProperty(raw, 'cardRadius', {
      enumerable: true,
      get() {
        throw new Error('boom');
      },
    });
    expect(() => normalizeHomeBeautifySettings(raw)).not.toThrow();
    expect(normalizeHomeBeautifySettings(raw)).toEqual(HOME_BEAUTIFY_DEFAULTS);
  });
});
