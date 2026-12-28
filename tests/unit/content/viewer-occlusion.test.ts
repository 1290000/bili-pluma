// @vitest-environment jsdom

/**
 * 图片查看器打开时，顶栏 / 页内角标临时压到查看器暗幕之下（ADR 0079）。
 *
 * 守：
 * - 查看器（`.pswp.pswp--open`）插入 body 后，宿主 z-index 改为「查看器 z-index − 1」；
 * - 查看器移除后恢复宿主原 z-index；
 * - `.pswp` 尚未带 `pswp--open` 时不压暗，加上类后压暗、去掉类后恢复；
 * - 查看器没有有效 z-index → 走兜底值 99999；
 * - dispose 恢复原值并停止监听。
 */
import { afterEach, describe, expect, it } from 'vitest';

import { bindViewerOcclusion } from '../../../src/content/viewer-occlusion';

const BASE_Z = '2147483646';

function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function makeHost(): HTMLElement {
  const host = document.createElement('div');
  host.style.zIndex = BASE_Z;
  document.documentElement.appendChild(host);
  return host;
}

function addViewer(className = 'pswp pswp--open', zIndex = '100000'): HTMLElement {
  const viewer = document.createElement('div');
  viewer.className = className;
  if (zIndex !== '') viewer.style.zIndex = zIndex;
  document.body.appendChild(viewer);
  return viewer;
}

afterEach(() => {
  document.body.innerHTML = '';
  document.querySelectorAll('div').forEach((node) => {
    if (node.parentElement === document.documentElement && !node.id) node.remove();
  });
});

describe('bindViewerOcclusion：查看器打开时把宿主压到暗幕之下', () => {
  it('无查看器 → 不改 z-index；打开后压到查看器之下，关闭后恢复', async () => {
    const host = makeHost();
    const dispose = bindViewerOcclusion(host);
    expect(host.style.zIndex).toBe(BASE_Z);
    expect(host.dataset.plumaViewer).toBeUndefined();

    const viewer = addViewer();
    await flush();
    expect(host.style.zIndex).toBe('99999');
    expect(host.dataset.plumaViewer).toBe('open');

    viewer.remove();
    await flush();
    expect(host.style.zIndex).toBe(BASE_Z);
    expect(host.dataset.plumaViewer).toBeUndefined();
    dispose();
  });

  it('.pswp 尚未带 pswp--open 时不压暗；加上类后压暗，去掉类后恢复', async () => {
    const host = makeHost();
    const dispose = bindViewerOcclusion(host);
    const viewer = addViewer('pswp', '100000');
    await flush();
    expect(host.style.zIndex).toBe(BASE_Z);

    viewer.classList.add('pswp--open');
    await flush();
    expect(host.style.zIndex).toBe('99999');

    viewer.classList.remove('pswp--open');
    await flush();
    expect(host.style.zIndex).toBe(BASE_Z);
    dispose();
  });

  it('按查看器实际 z-index 动态取值；取不到有效值时走兜底 99999', async () => {
    const host = makeHost();
    const dispose = bindViewerOcclusion(host);
    const viewer = addViewer('pswp pswp--open', '120000');
    await flush();
    expect(host.style.zIndex).toBe('119999');

    viewer.style.zIndex = '';
    viewer.classList.remove('pswp--open');
    await flush();
    viewer.classList.add('pswp--open');
    await flush();
    expect(host.style.zIndex).toBe('99999');
    dispose();
  });

  it('dispose 恢复原值并停止监听', async () => {
    const host = makeHost();
    const dispose = bindViewerOcclusion(host);
    const viewer = addViewer();
    await flush();
    expect(host.style.zIndex).toBe('99999');

    dispose();
    expect(host.style.zIndex).toBe(BASE_Z);
    expect(host.dataset.plumaViewer).toBeUndefined();

    viewer.remove();
    addViewer();
    await flush();
    expect(host.style.zIndex).toBe(BASE_Z);
  });
});
