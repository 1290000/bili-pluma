// @vitest-environment jsdom

/**
 * 个人空间页 SPA 切换 Tab 回顶（ADR 0068）。
 * 守：站内换页点击 immediate 回顶 + 补一次；同路径 / 外链 / 锚点不触发；popstate 回顶；dispose 清监听。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { mountSpaceScroll } from '../../../../src/content/home-beautify/space-scroll';

describe('个人空间页切换 Tab 重置滚动', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/123456789');
  });

  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('点击站内不同路径链接 → 立即 scrollTo(0,0)，且 dispose 后不再响应', () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    document.body.innerHTML =
      '<a id="dyn" href="/123456789/dynamic">动态</a>' +
      '<a id="same" href="/123456789">主页</a>' +
      '<a id="ext" href="https://example.com/x">外链</a>' +
      '<a id="hash" href="#top">锚点</a>';
    const handle = mountSpaceScroll(document, window);

    document.querySelector('#same')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(scrollTo).not.toHaveBeenCalled();
    document.querySelector('#ext')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(scrollTo).not.toHaveBeenCalled();
    document.querySelector('#hash')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(scrollTo).not.toHaveBeenCalled();

    document.querySelector('#dyn')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(scrollTo).toHaveBeenCalled();
    expect(scrollTo.mock.calls[0]?.[0]).toMatchObject({ top: 0, left: 0 });

    handle.dispose();
    scrollTo.mockClear();
    document.querySelector('#dyn')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('popstate（前进 / 后退）也会回顶', () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    const handle = mountSpaceScroll(document, window);
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, left: 0, behavior: 'instant' });
    handle.dispose();
  });
});
