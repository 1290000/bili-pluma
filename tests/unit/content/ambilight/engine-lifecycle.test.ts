// @vitest-environment jsdom

/**
 * 照搬引擎的生命周期适配单测（第 5 处适配，2026-12-20 用户授权放宽约束）。
 *
 * ## 守什么
 *
 * `setSleeping(true)` 必须调用 `cancelLayoutRefresh()`——否则 invalidate 排队的
 * layout rAF 在下一帧 `updateLayout()→wakeAfterLayout()` 会清掉刚加的 is-sleeping，
 * 把 480ms CSS 淡出抵消成「亮着然后瞬间消失」。controller 的 mock 测试测不到引擎内部，
 * 这里直接测真实引擎实例。
 *
 * ## 反例（AGENTS §1.5）
 *
 * 把 ambilightEngine.ts 的 setSleeping sleeping 分支里那行 `this.cancelLayoutRefresh()`
 * 删掉 → 「setSleeping(true) 必须取消 layout rAF」必红，恢复后全绿。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CINEMA_ENGINE_BASE } from '../../../../src/content/ambilight/constants';
import { AmbilightEngine } from '../../../../src/content/ambilight/upstream/ambilightEngine';

function makeEngine(): AmbilightEngine {
  // 构造无 DOM 副作用；手动挂 hostElem 让 setSleeping 进入 sleeping 分支
  const engine = new AmbilightEngine({ ...CINEMA_ENGINE_BASE });
  const host = document.createElement('div');
  (engine as unknown as { hostElem: HTMLDivElement }).hostElem = host;
  return engine;
}

beforeEach(() => {
  document.body.replaceChildren();
});

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe('★★★ 引擎 setSleeping：生命周期取消必须完整（关开关淡出根因）', () => {
  it('★★★ setSleeping(true) 必须调用 cancelLayoutRefresh，抵消已排队的 layout rAF', () => {
    const engine = makeEngine();
    /**
     * 🔁 反向验证（2026-12-20 真机根因）：把 ambilightEngine.ts setSleeping 的
     * `this.cancelLayoutRefresh()` 删掉 → 本条必红。QA MutationObserver 证据：
     * 修复前 is-sleeping 仅存活 43ms（t=1418 加→t=1461 移除）、opacity 恒 1；
     * 根因就是残留 layout rAF 下一帧 wakeAfterLayout 清掉 is-sleeping。
     */
    const cancelLayoutSpy = vi.spyOn(
      engine as unknown as { cancelLayoutRefresh: () => void },
      'cancelLayoutRefresh',
    );

    engine.setSleeping(true);

    expect(
      cancelLayoutSpy,
      'sleeping 时必须取消 layout rAF，否则淡出被 wake 抵消',
    ).toHaveBeenCalledTimes(1);
  });

  it('★ setSleeping(true) 同时保留上游既有的 cancelScrollRefresh / stopLoop', () => {
    const engine = makeEngine();
    const cancelScrollSpy = vi.spyOn(
      engine as unknown as { cancelScrollRefresh: () => void },
      'cancelScrollRefresh',
    );
    const stopLoopSpy = vi.spyOn(engine as unknown as { stopLoop: () => void }, 'stopLoop');

    engine.setSleeping(true);

    expect(cancelScrollSpy).toHaveBeenCalledTimes(1);
    expect(stopLoopSpy).toHaveBeenCalledTimes(1);
  });

  it('★ 重复 setSleeping(true) 不再重复取消（上游 isSleeping 幂等语义）', () => {
    const engine = makeEngine();
    const cancelLayoutSpy = vi.spyOn(
      engine as unknown as { cancelLayoutRefresh: () => void },
      'cancelLayoutRefresh',
    );

    engine.setSleeping(true);
    engine.setSleeping(true);

    // 第二次因 isSleeping 已 true 提前 return，不再取消
    expect(cancelLayoutSpy).toHaveBeenCalledTimes(1);
  });
});
