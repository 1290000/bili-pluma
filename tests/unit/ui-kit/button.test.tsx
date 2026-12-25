// @vitest-environment jsdom

/**
 * `Button` / `IconButton`（`src/ui-kit/Button.tsx`）最小冒烟。
 *
 * 守什么：variant/size class、onClick、disabled、icon 前缀（`.mx-icon`）、aria-label。
 */
import { render } from 'preact';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Button, IconButton } from '../../../src/ui-kit/Button';

let host: HTMLDivElement | null = null;

function mount(vnode: preact.ComponentChild): HTMLDivElement {
  host = document.createElement('div');
  document.body.appendChild(host);
  render(vnode, host);
  return host;
}

afterEach(() => {
  if (host) render(null, host);
  host?.remove();
  host = null;
  document.body.innerHTML = '';
});

describe('Button', () => {
  it('默认 filled / md：class、文案、onClick', () => {
    const onClick = vi.fn();
    const root = mount(<Button onClick={onClick}>确定</Button>);
    const btn = root.querySelector('button');
    expect(btn).not.toBeNull();
    expect(btn?.className).toBe('mx-btn mx-btn--filled mx-btn--md');
    expect(btn?.type).toBe('button');
    expect(btn?.textContent).toBe('确定');
    btn?.click();
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('variant=tonal + icon：带 mx-btn--tonal 与 .mx-icon；disabled 不触发 onClick', () => {
    const onClick = vi.fn();
    const root = mount(
      <Button variant="tonal" icon="pencil" disabled onClick={onClick}>
        创作中心
      </Button>,
    );
    const btn = root.querySelector('button');
    expect(btn?.className).toContain('mx-btn--tonal');
    expect(btn?.querySelector('svg.mx-icon')).not.toBeNull();
    expect(btn?.disabled).toBe(true);
    btn?.click();
    expect(onClick).not.toHaveBeenCalled();
  });

  it('aria-label 透传（icon-only 的可访问名）', () => {
    const root = mount(<Button ariaLabel="关闭" icon="close" />);
    expect(root.querySelector('button')?.getAttribute('aria-label')).toBe('关闭');
  });
});

describe('IconButton', () => {
  it('渲染 mx-iconbtn + 图标 + aria-label（label → aria-label）', () => {
    const root = mount(<IconButton icon="more" label="更多" onClick={() => undefined} />);
    const btn = root.querySelector('button');
    expect(btn?.className).toContain('mx-iconbtn');
    expect(btn?.getAttribute('aria-label')).toBe('更多');
    expect(btn?.querySelector('svg.mx-icon')).not.toBeNull();
  });
});
