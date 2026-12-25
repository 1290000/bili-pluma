/**
 * 环境光「锁死参数」单测（PRD R3/R4/R5；架构 §3.4 / T01 验收 2、3）。
 *
 * ## 这个文件守的是什么
 *
 * 用户能改的只有两个字段：`enabled`（总开关）与 `diffusion`（算法二选一）。
 * 其余 10 个字段是影院预设，任何用户输入都无法改写。
 *
 * ## 反例（AGENTS §1.5）
 *
 * - `constants.ts` 的 `AMBILIGHT_FPS` 改成 24 → 「字面量锁定」那条必红
 *   （所以这里写死 30，不能写 `AMBILIGHT_FPS`，否则两边一起变就是恒真断言）；
 * - `buildEngineOptions()` 改成接受外部覆盖 → 「额外传参污染无效」那条必红。
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  AMBILIGHT_FPS,
  AMBILIGHT_HOST_ID,
  CINEMA_ENGINE_BASE,
} from '../../../../src/content/ambilight/constants';
import { buildEngineOptions } from '../../../../src/content/ambilight/options';
import { AMBILIGHT_DIFFUSION_DEFAULT } from '../../../../src/shared/types/ambilight';
import {
  AMBILIGHT_DIFFUSION_KEY,
  AMBILIGHT_ENABLED_KEY,
  readAmbilightDiffusion,
  readAmbilightEnabled,
  writeAmbilightDiffusion,
  writeAmbilightEnabled,
} from '../../../../src/platform/storage/ui-prefs-store';

/** 除 enabled / diffusion 外，引擎侧全部字段（架构 §3.4 的 12 - 2 = 10） */
const LOCKED_FIELDS = [
  'strength',
  'spread',
  'smoothing',
  'blur',
  'saturation',
  'fps',
  'diffusionQuality',
  'diffusionDecay',
  'diffusionIterations',
  'diffusionFeather',
] as const;

/** 与 PRD §3 逐项对应的字面量（**故意不引用常量**，见文件头反例说明） */
const CINEMA_LITERALS = {
  strength: 80,
  spread: 40,
  smoothing: 65,
  blur: 72,
  saturation: 130,
  fps: 30,
  diffusionQuality: 'medium',
  diffusionDecay: 60,
  diffusionIterations: 12,
  diffusionFeather: 2,
} as const;

describe('★ 影院预设常量：唯一真相源', () => {
  it('★ 12 个字段逐项等于 PRD 字面量（含 fps=30、spread=40）', () => {
    for (const key of LOCKED_FIELDS) {
      expect(CINEMA_ENGINE_BASE[key], `${key} 与影院预设不符`).toBe(CINEMA_LITERALS[key]);
    }
    expect(CINEMA_ENGINE_BASE.enabled).toBe(true);
    expect(CINEMA_ENGINE_BASE.diffusion).toBe('gaussian');
  });

  it('★ fps 常量本身就是 30（上游默认 24，本次锁死 30）', () => {
    expect(AMBILIGHT_FPS).toBe(30);
    expect(AMBILIGHT_FPS).not.toBe(24);
    expect(AMBILIGHT_HOST_ID).toBe('pluma-ambilight-host');
  });

  it('常量对象被冻结，运行时改不动', () => {
    expect(Object.isFrozen(CINEMA_ENGINE_BASE)).toBe(true);
  });

  it('默认算法与存储白名单的默认值同源', () => {
    expect(AMBILIGHT_DIFFUSION_DEFAULT).toBe('gaussian');
  });
});

describe('★★ buildEngineOptions：用户只能改开关与算法', () => {
  const combos = [
    { enabled: true, diffusion: 'gaussian' as const },
    { enabled: false, diffusion: 'poisson' as const },
  ];

  it('★★ 两种组合下，10 个锁死字段恒等于 CINEMA_ENGINE_BASE', () => {
    for (const { enabled, diffusion } of combos) {
      const options = buildEngineOptions(enabled, diffusion);
      for (const key of LOCKED_FIELDS) {
        expect(options[key], `${enabled}/${diffusion} 下 ${key} 被改写了`).toBe(
          CINEMA_ENGINE_BASE[key],
        );
      }
    }
  });

  it('★★ 字面量锁定：fps=30 / spread=40 / strength=80 / saturation=130', () => {
    /**
     * 这条与上一条**故意重复且写死数字**：若有人把 `CINEMA_ENGINE_BASE.fps`
     * 与 `AMBILIGHT_FPS` 一起改成 24，上一条仍会通过（两边相等），本条必红。
     */
    for (const { enabled, diffusion } of combos) {
      const options = buildEngineOptions(enabled, diffusion);
      for (const key of LOCKED_FIELDS) {
        expect(options[key], `${key} 跑偏了影院预设`).toBe(CINEMA_LITERALS[key]);
      }
      expect(options.fps).toBe(30);
      expect(options.spread).toBe(40);
    }
  });

  it('★★ enabled / diffusion 来自调用方，且只有这两个字段跟随调用方', () => {
    for (const { enabled, diffusion } of combos) {
      const options = buildEngineOptions(enabled, diffusion);
      expect(options.enabled).toBe(enabled);
      expect(options.diffusion).toBe(diffusion);
    }
  });

  it('★★★ 额外传参不能污染锁死字段（反向：改成「接受用户覆盖」→ 本条必红）', () => {
    /**
     * PRD R3「运行时不可被用户改写」的行为断言：即使调用方硬塞一个
     * 带锁死字段的对象进来，构造结果也必须仍是影院预设。
     *
     * 签名当前只接受两个参数，这里用宽松类型模拟「外部多传了一个覆盖对象」。
     */
    type LooseBuild = (
      enabled: boolean,
      diffusion: 'gaussian' | 'poisson',
      overrides?: Record<string, unknown>,
    ) => Record<string, unknown>;
    const looseBuild = buildEngineOptions as unknown as LooseBuild;
    const poisoned = {
      strength: 999,
      spread: 999,
      smoothing: 999,
      blur: 999,
      saturation: 999,
      fps: 240,
      diffusionQuality: 'ultra-high',
      diffusionDecay: 999,
      diffusionIterations: 999,
      diffusionFeather: 999,
    };

    const options = looseBuild(true, 'gaussian', poisoned);
    for (const key of LOCKED_FIELDS) {
      expect(options[key], `${key} 被外部传参污染了`).toBe(CINEMA_LITERALS[key]);
    }
  });

  it('两种算法都能构造出完整 options（字段齐全，无 undefined）', () => {
    for (const diffusion of ['gaussian', 'poisson'] as const) {
      const options = buildEngineOptions(true, diffusion);
      for (const key of [...LOCKED_FIELDS, 'enabled', 'diffusion'] as const) {
        expect(options[key], `${diffusion} 下 ${key} 缺失`).toBeDefined();
      }
    }
  });

  it('构造结果是新对象，不是常量本体（引擎 constructor 会再拷贝一层）', () => {
    const options = buildEngineOptions(true, 'gaussian');
    expect(options).not.toBe(CINEMA_ENGINE_BASE);
    expect(options).toEqual({ ...CINEMA_LITERALS, enabled: true, diffusion: 'gaussian' });
  });
});

describe('★ 存储键：默认关 + 算法白名单收敛（T01 验收 4）', () => {
  /** 最小 chrome.storage.local 替身：读写同一份内存对象 */
  const store: Record<string, unknown> = {};
  vi.stubGlobal('chrome', {
    storage: {
      local: {
        get: async (key: string) => ({ [key]: store[key] }),
        set: async (bag: Record<string, unknown>) => {
          Object.assign(store, bag);
        },
      },
    },
  });

  beforeEach(() => {
    for (const key of Object.keys(store)) delete store[key];
  });

  it('★ 两个键名与既有显示偏好同构，不手写新通道', () => {
    expect(AMBILIGHT_ENABLED_KEY).toBe('pluma:ambilight-enabled');
    expect(AMBILIGHT_DIFFUSION_KEY).toBe('pluma:ambilight-diffusion');
  });

  it('★★ 总开关默认 false，只有 === true 才算开', async () => {
    expect(await readAmbilightEnabled()).toBe(false);
    store[AMBILIGHT_ENABLED_KEY] = 'true';
    expect(await readAmbilightEnabled()).toBe(false);
    store[AMBILIGHT_ENABLED_KEY] = 1;
    expect(await readAmbilightEnabled()).toBe(false);
    store[AMBILIGHT_ENABLED_KEY] = true;
    expect(await readAmbilightEnabled()).toBe(true);
    await writeAmbilightEnabled(false);
    expect(await readAmbilightEnabled()).toBe(false);
  });

  it('★★ 算法默认 gaussian，非法字符串收敛，poisson 保留', async () => {
    expect(await readAmbilightDiffusion()).toBe('gaussian');
    store[AMBILIGHT_DIFFUSION_KEY] = 'POISSON';
    expect(await readAmbilightDiffusion()).toBe('gaussian');
    store[AMBILIGHT_DIFFUSION_KEY] = 'poisson';
    expect(await readAmbilightDiffusion()).toBe('poisson');
    await writeAmbilightDiffusion('poisson');
    expect(await readAmbilightDiffusion()).toBe('poisson');
  });
});
