// @vitest-environment jsdom

/**
 * `Icon`（`src/ui-kit/Icon.tsx`）最小冒烟。
 *
 * 守什么：24 网格 / 1.75 描边 / currentColor / aria-hidden 的 kit 图标契约；
 * 同时验证 vitest 的 `.tsx` + Preact JSX（esbuild `jsxImportSource: preact`）能跑。
 */
import { render, type ComponentChild } from 'preact';
import { afterEach, describe, expect, it } from 'vitest';

import { Icon } from '../../../src/ui-kit/Icon';

let host: HTMLDivElement | null = null;

function mount(vnode: ComponentChild): HTMLDivElement {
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

describe('Icon', () => {
  it('默认 20×20：svg.mx-icon / viewBox 0 0 24 24 / 1.75 描边 / aria-hidden', () => {
    const root = mount(<Icon name="search" />);
    const svg = root.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute('class')).toBe('mx-icon');
    expect(svg?.getAttribute('width')).toBe('20');
    expect(svg?.getAttribute('height')).toBe('20');
    expect(svg?.getAttribute('viewBox')).toBe('0 0 24 24');
    expect(svg?.getAttribute('fill')).toBe('none');
    expect(svg?.getAttribute('stroke')).toBe('currentColor');
    expect(svg?.getAttribute('stroke-width')).toBe('1.75');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.childElementCount).toBeGreaterThan(0);
  });

  it('size 与 class 可覆盖（mx-icon 前缀保留）', () => {
    const root = mount(<Icon name="close" size={18} class="extra" />);
    const svg = root.querySelector('svg');
    expect(svg?.getAttribute('width')).toBe('18');
    expect(svg?.getAttribute('height')).toBe('18');
    expect(svg?.getAttribute('class')).toBe('mx-icon extra');
  });

  it('B-lite T02 新增 mail / edit（顶栏消息 / 创作中心用）', () => {
    const mailRoot = mount(<Icon name="mail" />);
    const mail = mailRoot.querySelector('svg');
    expect(mail?.querySelector('rect')?.getAttribute('rx')).toBe('3');
    expect(mail?.querySelector('path')?.getAttribute('d')).toBe('m4.5 7.5 7.5 5.5 7.5-5.5');
    render(null, mailRoot);

    const editRoot = mount(<Icon name="edit" />);
    const edit = editRoot.querySelector('svg');
    expect(edit?.querySelectorAll('path').length).toBe(2);
    // 与 pencil 同形（不删 pencil，Showcase 在用）
    const pencilRoot = document.createElement('div');
    document.body.appendChild(pencilRoot);
    render(<Icon name="pencil" />, pencilRoot);
    expect(edit?.innerHTML).toBe(pencilRoot.querySelector('svg')?.innerHTML);
    render(null, pencilRoot);
    pencilRoot.remove();
  });
});
