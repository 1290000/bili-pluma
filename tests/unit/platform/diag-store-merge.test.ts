/**
 * 按实例分 key 的日志合并（T01 §5.5 专项门禁）。
 *
 * ## 这道测试为什么必须在旧实现上红
 *
 * 旧实现 `diag()` 所有实例共写 `pluma:diag`，"读整数组 → push → 写回"，
 * `readDiag()` 只读那一个 key 且上限 30。下面第一个用例让两个实例各写 40 条：
 * 旧实现最多读到 30 条（且来自同一实例），新实现必须读到全部 80 条。
 *
 * 其余用例分别守复合键去重（同毫秒不同 step 不能误删）、500 截断、
 * 旧 key 只读兼容、detail 600 截断与 `catch → []` 语义不变。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Store = Record<string, unknown>;

/** storage.local 的内存替身；跨 `vi.resetModules()` 存活，模拟两个 SW 共享 storage */
const env = vi.hoisted(() => {
  const store: Store = {};
  const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

  const get = async (keys: string | null | string[]): Promise<Store> => {
    if (keys === null) return clone(store);
    const list = Array.isArray(keys) ? keys : [keys];
    const out: Store = {};
    for (const key of list) {
      if (Object.prototype.hasOwnProperty.call(store, key)) out[key] = clone(store[key]);
    }
    return out;
  };

  const set = async (patch: Store): Promise<void> => {
    for (const [key, value] of Object.entries(patch)) store[key] = clone(value);
  };

  return { store, get, set };
});

type StoreModule = typeof import('../../../src/platform/storage/diag-store');

/** 重新加载模块以拿到不同的 `INSTANCE_ID`，但 storage 仍共享 */
async function loadInstance(randomValue: number): Promise<StoreModule> {
  vi.resetModules();
  const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(randomValue);
  try {
    return await import('../../../src/platform/storage/diag-store');
  } finally {
    randomSpy.mockRestore();
  }
}

beforeEach(() => {
  for (const key of Object.keys(env.store)) delete env.store[key];
  vi.stubGlobal('chrome', { storage: { local: { get: env.get, set: env.set } } });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('按实例分 key 的日志保留', () => {
  it('★两个实例各写 40 条，readDiag() 返回全部 80 条（旧实现只留 30）', async () => {
    const a = await loadInstance(0.11);
    const b = await loadInstance(0.22);
    expect(a.instanceId()).not.toBe(b.instanceId());

    for (let i = 0; i < 40; i += 1) {
      await a.diag(`a/step-${String(i)}`, `a-detail-${String(i)}`);
      await b.diag(`b/step-${String(i)}`, `b-detail-${String(i)}`);
    }

    const rows = await a.readDiag();
    expect(rows).toHaveLength(80);
    expect(new Set(rows.map((r) => r.from))).toEqual(new Set([a.instanceId(), b.instanceId()]));
    expect(rows.filter((r) => r.from === a.instanceId())).toHaveLength(40);
    expect(rows.filter((r) => r.from === b.instanceId())).toHaveLength(40);
    expect(rows.map((r) => r.step)).toContain('a/step-0');
    expect(rows.map((r) => r.step)).toContain('b/step-39');
  });

  it('★按 at 不降序排列；同毫秒不同 step 不被复合键去重误删', async () => {
    const mod = await loadInstance(0.33);
    const at = 1_700_000_000_000;
    vi.spyOn(Date, 'now').mockReturnValue(at);

    await mod.diag('step/alpha', 'a');
    await mod.diag('step/beta', 'b');

    // 同一复合键的重复项（另一个 key 里的列举重复读）必须被去掉
    env.store['pluma:diag:duplicate'] = [
      { at, step: 'step/alpha', detail: 'a', from: mod.instanceId() },
    ];

    const rows = await mod.readDiag();
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.step)).toEqual(['step/alpha', 'step/beta']);
    for (let i = 1; i < rows.length; i += 1) {
      expect(rows[i]?.at ?? 0).toBeGreaterThanOrEqual(rows[i - 1]?.at ?? 0);
    }
  });

  it('★跨实例合并后总数截断到最近 500 条', async () => {
    const mod = await loadInstance(0.44);
    env.store['pluma:diag:instance-a'] = Array.from({ length: 600 }, (_, i) => ({
      at: 1000 + i,
      step: `s/${String(i).padStart(3, '0')}`,
      from: 'instance-a',
    }));

    const rows = await mod.readDiag();
    expect(rows).toHaveLength(500);
    expect(rows[0]?.step).toBe('s/100');
    expect(rows[499]?.step).toBe('s/599');
  });

  it('★写入侧本实例 key 也截到 500 条', async () => {
    const mod = await loadInstance(0.55);
    const key = mod.diagKey(mod.instanceId());
    env.store[key] = Array.from({ length: 499 }, (_, i) => ({
      at: 1000 + i,
      step: `old/${String(i)}`,
      from: mod.instanceId(),
    }));

    await mod.diag('new/one');
    const stored = env.store[key] as unknown[];
    expect(stored).toHaveLength(500);
    expect((stored[499] as { step: string }).step).toBe('new/one');
  });

  it('★旧 pluma:diag key 的历史日志仍被并入', async () => {
    const mod = await loadInstance(0.66);
    env.store['pluma:diag'] = [
      { at: 1000, step: 'legacy/one', detail: 'old', from: 'legacy' },
      { at: 2000, step: 'legacy/two', detail: 'old', from: 'legacy' },
    ];

    await mod.diag('new/one');
    const rows = await mod.readDiag();
    const steps = rows.map((r) => r.step);
    expect(steps).toContain('legacy/one');
    expect(steps).toContain('legacy/two');
    expect(steps[steps.length - 1]).toBe('new/one');
  });

  it('★detail 超 600 字符在写入时被截断', async () => {
    const mod = await loadInstance(0.77);
    await mod.diag('long/detail', 'x'.repeat(800));

    const key = mod.diagKey(mod.instanceId());
    const stored = env.store[key] as { detail: string }[];
    expect(stored[0]?.detail?.length).toBe(600);

    const rows = await mod.readDiag();
    expect(rows[0]?.detail?.length).toBe(600);
  });

  it('读失败仍返回空数组（catch → [] 语义不变）', async () => {
    const mod = await loadInstance(0.88);
    vi.stubGlobal('chrome', {
      storage: {
        local: {
          get: async () => {
            throw new Error('boom');
          },
        },
      },
    });
    await expect(mod.readDiag()).resolves.toEqual([]);
  });
});
