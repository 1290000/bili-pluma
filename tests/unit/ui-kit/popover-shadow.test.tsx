// @vitest-environment jsdom

/**
 * `Portal` / `Popover` 在 closed Shadow DOM 下的语义（`src/ui-kit/Popover.tsx` + `root.tsx`）。
 *
 * 守什么：
 * - `Portal` 读 `KitRootContext.portalContainer`：有 Provider → 挂进 shadow 内节点；
 *   无 Provider（Showcase）→ `#overlay-root` 缺失返回 null（现状）；
 * - shadow 内 pointerdown 命中面板 / anchor 不关闭；shadow 内别处 → 关闭；document 外部 → 关闭；Esc → 关闭；
 * - 无 Provider 时行为不变。
 *
 * 反向验证：
 * - 删 `root.tsx` 里「无 Provider 时 `portalContainer = document.getElementById('overlay-root')`」
 *   的默认分支（改成恒 null）→「无 Provider 但有 #overlay-root → 挂进 #overlay-root」必红；
 * - 删 useDismiss 的 shadow 分支 →「shadow 内点击面板不关闭」/「shadow 内别处关闭」必红。
 */
import { render, type ComponentChild } from 'preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { KitRootContext, type KitRoot } from '../../../src/ui-kit/root';
import { Popover, Portal } from '../../../src/ui-kit/Popover';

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

/** jsdom 无布局：给 anchor 一个视口内的非零矩形（否则 Popover 的「交集 <50% → 自动关闭」会立刻触发） */
function stubRect(el: HTMLElement): void {
  el.getBoundingClientRect = () =>
    ({
      x: 100,
      y: 100,
      width: 60,
      height: 32,
      top: 100,
      left: 100,
      right: 160,
      bottom: 132,
      toJSON: () => ({}),
    }) as DOMRect;
}

const cleanups: (() => void)[] = [];

function makeShadow(): {
  host: HTMLDivElement;
  shadow: ShadowRoot;
  mount: HTMLDivElement;
  portal: HTMLDivElement;
} {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const shadow = host.attachShadow({ mode: 'closed' });
  const portal = document.createElement('div');
  const mount = document.createElement('div');
  shadow.appendChild(mount);
  shadow.appendChild(portal);
  cleanups.push(() => {
    render(null, mount);
    host.remove();
  });
  return { host, shadow, mount, portal };
}

function PopoverHarness(props: {
  anchor: HTMLElement | null;
  onClose: () => void;
}): ComponentChild {
  return (
    <Popover
      open
      anchor={props.anchor}
      onClose={props.onClose}
      testId="kit-popover"
      role="dialog"
      ariaLabel="测试浮层"
    >
      <button type="button" class="inside-btn">
        inside
      </button>
    </Popover>
  );
}

beforeEach(() => {
  // motion 关：关闭后立即卸载（不经过 150ms 的 closing 窗口）
  document.documentElement.dataset.motion = 'off';
});

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()?.();
  document.body.innerHTML = '';
  delete document.documentElement.dataset.motion;
  vi.restoreAllMocks();
});

describe('Portal：KitRootContext.portalContainer', () => {
  it('有 Provider → 渲染进 portalContainer（closed shadow 内节点）', async () => {
    const { shadow, mount, portal } = makeShadow();
    render(
      <KitRootContext.Provider value={{ root: shadow, portalContainer: portal }}>
        <Portal>
          <span class="portal-kid">kid</span>
        </Portal>
      </KitRootContext.Provider>,
      mount,
    );
    await tick();
    expect(portal.querySelector('.portal-kid')?.textContent).toBe('kid');
    expect(mount.querySelector('.portal-kid')).toBeNull();
  });

  it('无 Provider 且无 #overlay-root → 返回 null（现状不变）', async () => {
    const mount = document.createElement('div');
    document.body.appendChild(mount);
    render(
      <Portal>
        <span class="portal-kid">kid</span>
      </Portal>,
      mount,
    );
    await tick();
    expect(document.querySelector('.portal-kid')).toBeNull();
    render(null, mount);
  });

  it('无 Provider 但有 #overlay-root → 挂进 #overlay-root（Showcase 默认分支）', async () => {
    const overlay = document.createElement('div');
    overlay.id = 'overlay-root';
    document.body.appendChild(overlay);
    const mount = document.createElement('div');
    document.body.appendChild(mount);
    render(
      <Portal>
        <span class="portal-kid">kid</span>
      </Portal>,
      mount,
    );
    await tick();
    expect(overlay.querySelector('.portal-kid')?.textContent).toBe('kid');
    render(null, mount);
    overlay.remove();
  });
});

describe('Popover（closed shadow + KitRootContext）', () => {
  it('渲染进 shadow 的 portalContainer；shadow 内点面板 / anchor 不关闭，shadow 内别处关闭', async () => {
    const { shadow, mount, portal } = makeShadow();
    const anchor = document.createElement('button');
    stubRect(anchor);
    const other = document.createElement('div');
    shadow.appendChild(anchor);
    shadow.appendChild(other);

    const onClose = vi.fn();
    const kitRoot: KitRoot = { root: shadow, portalContainer: portal };
    render(
      <KitRootContext.Provider value={kitRoot}>
        <PopoverHarness anchor={anchor} onClose={onClose} />
      </KitRootContext.Provider>,
      mount,
    );
    await tick();

    const panel = portal.querySelector<HTMLElement>('.mx-popover');
    expect(panel).not.toBeNull();
    expect(panel?.getAttribute('data-testid')).toBe('kit-popover');
    expect(panel?.getAttribute('role')).toBe('dialog');

    const inside = panel?.querySelector<HTMLButtonElement>('.inside-btn');
    inside?.dispatchEvent(new Event('pointerdown', { bubbles: true, composed: true }));
    expect(onClose, 'shadow 内点面板内部不算外部').not.toHaveBeenCalled();

    anchor.dispatchEvent(new Event('pointerdown', { bubbles: true, composed: true }));
    expect(onClose, '点 anchor 不算外部（ignoreRefs）').not.toHaveBeenCalled();

    other.dispatchEvent(new Event('pointerdown', { bubbles: true, composed: true }));
    expect(onClose, 'shadow 内别处点击应关闭').toHaveBeenCalledTimes(1);
  });

  it('document 外部 pointerdown 关闭；Esc 关闭', async () => {
    const { shadow, mount, portal } = makeShadow();
    const anchor = document.createElement('button');
    stubRect(anchor);
    shadow.appendChild(anchor);

    const onClose = vi.fn();
    render(
      <KitRootContext.Provider value={{ root: shadow, portalContainer: portal }}>
        <PopoverHarness anchor={anchor} onClose={onClose} />
      </KitRootContext.Provider>,
      mount,
    );
    await tick();

    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true, composed: true }));
    expect(onClose).toHaveBeenCalledTimes(1);

    onClose.mockClear();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('无 Provider：Portal 读 #overlay-root（缺失 → 不渲染，不抛错）', async () => {
    const mount = document.createElement('div');
    document.body.appendChild(mount);
    const anchor = document.createElement('button');
    stubRect(anchor);
    document.body.appendChild(anchor);
    const onClose = vi.fn();

    render(<PopoverHarness anchor={anchor} onClose={onClose} />, mount);
    await tick();
    expect(document.querySelector('.mx-popover')).toBeNull();

    const overlay = document.createElement('div');
    overlay.id = 'overlay-root';
    document.body.appendChild(overlay);
    render(null, mount);
    render(<PopoverHarness anchor={anchor} onClose={onClose} />, mount);
    await tick();
    expect(overlay.querySelector('.mx-popover')).not.toBeNull();

    // 外部点击（document 分支）：关闭
    const other = document.createElement('div');
    document.body.appendChild(other);
    other.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(onClose).toHaveBeenCalledTimes(1);

    render(null, mount);
  });
});
