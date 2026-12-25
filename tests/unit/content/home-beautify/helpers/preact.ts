/**
 * Preact 测试小工具（顶栏 / hover 浮层共用）。
 */

/**
 * 等 Preact 把 effect 刷完：Preact hooks 的 afterPaint 走 `rAF → setTimeout`，
 * 只等 `setTimeout(0)` 会早一帧（T01 实测）。
 */
export function tick(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(() => {
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => setTimeout(resolve, 0));
      } else {
        setTimeout(resolve, 0);
      }
    }, 0);
  });
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 轮询直到 predicate 为真（真实定时器；默认 1.5s 超时） */
export async function waitFor(predicate: () => boolean, timeoutMs = 1500): Promise<void> {
  const started = Date.now();
  for (;;) {
    if (predicate()) return;
    if (Date.now() - started > timeoutMs) throw new Error('waitFor 超时');
    await sleep(10);
  }
}
