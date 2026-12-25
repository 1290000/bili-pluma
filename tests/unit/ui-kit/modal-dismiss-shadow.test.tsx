// @vitest-environment jsdom

/**
 * `useDismiss` / `activeElementOf` 在 closed Shadow DOM 下的语义（`src/ui-kit/root.tsx` + `lib/modal.ts`）。
 *
 * 为什么必须有：closed shadow 下 `document` 上的监听看到的是被重定向后的 `event.target === host`
 * （拿不到内部节点），`document.activeElement` 也只是 host。`KitRootContext` 把 root 换成 ShadowRoot：
 * - shadow root 上的 pointerdown 用**真实 target** 做 ignoreRefs / `.mx-toast-region` 判定；
 * - document 上再挂一条：`event.target === host` → 忽略（交给 shadow 那条），其余 = 外部点击 → dismiss；
 * - 无 Provider 时 `root = document`：原逻辑一字不改。
 *
 * 反向验证：把 document 那条监听的 `event.target === root.host` 判断删掉 → 「shadow 内点击不关闭」必红；
 * 把 shadow root 监听删掉 → 「shadow 内别处点击关闭」必红。
 */
import { render } from 'preact';
import { useRef } from 'preact/hooks';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { activeElementOf, KitRootContext, type KitRoot } from '../../../src/ui-kit/root';
import { useDismiss } from '../../../src/ui-kit/lib/modal';

// Preact 的 useEffect 经 rAF → setTimeout 刷新（preact/hooks afterPaint）：
// 等 setTimeout → rAF → setTimeout(0) 再断言，只等 setTimeout(0) 会早一帧。
const tick = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(() => {
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => setTimeout(resolve, 0));
      } else {
        setTimeout(resolve, 0);
      }
    }, 0);
  });

function DismissHarness(props: {
  onDismiss: () => void;
  ignore: HTMLElement | null;
  enabled?: boolean | undefined;
}): null {
  const ignoreRef = useRef<HTMLElement | null>(props.ignore);
  ignoreRef.current = props.ignore;
  useDismiss({
    enabled: props.enabled ?? true,
    onDismiss: props.onDismiss,
    ignoreRefs: [ignoreRef],
  });
  return null;
}

const cleanups: (() => void)[] = [];

function makeShadow(): { host: HTMLDivElement; shadow: ShadowRoot; mount: HTMLDivElement } {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const shadow = host.attachShadow({ mode: 'closed' });
  const mount = document.createElement('div');
  shadow.appendChild(mount);
  cleanups.push(() => {
    render(null, mount);
    host.remove();
  });
  return { host, shadow, mount };
}

function pointerDown(target: EventTarget): void {
  target.dispatchEvent(new Event('pointerdown', { bubbles: true, composed: true }));
}

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()?.();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('useDismiss：closed shadow 分支', () => {
  it('shadow 内 pointerdown：命中 ignoreRefs 不关闭；shadow 内别处 → 关闭；document 外部 → 关闭', async () => {
    const { host, shadow, mount } = makeShadow();
    const panel = document.createElement('div');
    const inner = document.createElement('button');
    panel.appendChild(inner);
    const other = document.createElement('div');
    shadow.appendChild(panel);
    shadow.appendChild(other);

    const onDismiss = vi.fn();
    const kitRoot: KitRoot = { root: shadow, portalContainer: null };
    render(
      <KitRootContext.Provider value={kitRoot}>
        <DismissHarness onDismiss={onDismiss} ignore={panel} />
      </KitRootContext.Provider>,
      mount,
    );
    await tick();

    pointerDown(inner);
    expect(onDismiss, 'shadow 内面板点击不算外部').not.toHaveBeenCalled();

    pointerDown(panel);
    expect(onDismiss).not.toHaveBeenCalled();

    pointerDown(other);
    expect(onDismiss, 'shadow 内别处点击应关闭').toHaveBeenCalledTimes(1);

    onDismiss.mockClear();
    pointerDown(document.body);
    expect(onDismiss, 'document 上外部点击应关闭').toHaveBeenCalledTimes(1);

    onDismiss.mockClear();
    pointerDown(host);
    expect(
      onDismiss,
      'target === host 由 shadow 那条接管，document 那条不重复触发',
    ).not.toHaveBeenCalled();
  });

  it('shadow 内的 .mx-toast-region 不算外部', async () => {
    const { shadow, mount } = makeShadow();
    const toast = document.createElement('div');
    toast.className = 'mx-toast-region';
    const btn = document.createElement('button');
    toast.appendChild(btn);
    shadow.appendChild(toast);

    const onDismiss = vi.fn();
    render(
      <KitRootContext.Provider value={{ root: shadow, portalContainer: null }}>
        <DismissHarness onDismiss={onDismiss} ignore={null} />
      </KitRootContext.Provider>,
      mount,
    );
    await tick();

    pointerDown(btn);
    expect(onDismiss).not.toHaveBeenCalled();

    pointerDown(shadow);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('Esc（keydown 到 document）关闭', async () => {
    const { shadow, mount } = makeShadow();
    const onDismiss = vi.fn();
    render(
      <KitRootContext.Provider value={{ root: shadow, portalContainer: null }}>
        <DismissHarness onDismiss={onDismiss} ignore={null} />
      </KitRootContext.Provider>,
      mount,
    );
    await tick();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(onDismiss).toHaveBeenCalledTimes(1);

    onDismiss.mockClear();
    pointerDown(document.body);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('无 Provider（Showcase 现状）：root = document，原逻辑不变', async () => {
    const mount = document.createElement('div');
    document.body.appendChild(mount);
    const panel = document.createElement('div');
    const inner = document.createElement('button');
    panel.appendChild(inner);
    document.body.appendChild(panel);
    const other = document.createElement('div');
    document.body.appendChild(other);

    const onDismiss = vi.fn();
    render(<DismissHarness onDismiss={onDismiss} ignore={panel} />, mount);
    await tick();

    pointerDown(inner);
    expect(onDismiss).not.toHaveBeenCalled();
    pointerDown(other);
    expect(onDismiss).toHaveBeenCalledTimes(1);

    render(null, mount);
  });

  it('activeElementOf：shadow 内聚焦元素由 shadow.activeElement 读回（document.activeElement 只是 host）', async () => {
    const { host, shadow, mount } = makeShadow();
    const btn = document.createElement('button');
    shadow.appendChild(btn);
    const onDismiss = vi.fn();
    render(
      <KitRootContext.Provider value={{ root: shadow, portalContainer: null }}>
        <DismissHarness onDismiss={onDismiss} ignore={null} />
      </KitRootContext.Provider>,
      mount,
    );
    await tick();

    btn.focus();
    expect(activeElementOf(shadow)).toBe(btn);
    expect(document.activeElement).toBe(host);
  });
});
