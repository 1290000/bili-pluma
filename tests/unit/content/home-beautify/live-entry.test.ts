// @vitest-environment jsdom

/**
 * 直播播放页内联 Pluma 入口（`mountLiveEntry`，ADR 0065）单测。
 *
 * 覆盖：
 * - 没有 `.link-navbar .right-part` → 返回 null；
 * - 插入 `.right-part` 首位（头像左侧）；置 `documentElement[data-pluma-panel-inline-entry]`（面板据此隐藏悬浮胶囊）；
 * - 面板未就绪 → 按钮 hidden；就绪 / 开合 / 新版本属性变化 → 同步 hidden / aria / data 状态；
 * - 点击 → 派发 `pluma:panel-toggle`；`pluma:panel-closed` → 焦点回到按钮；
 * - dispose：移除按钮 / 清属性 / 摘监听（点击不再派发事件）/ 幂等。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';

import { mountLiveEntry } from '../../../../src/content/home-beautify/live-entry';
import {
  PANEL_CLOSED_EVENT,
  PANEL_INLINE_ENTRY_ATTR,
  PANEL_OPEN_ATTR,
  PANEL_READY_ATTR,
  PANEL_TOGGLE_EVENT,
  PANEL_UPDATE_ATTR,
} from '../../../../src/shared/constants/panel-bridge';

function setupDom(): void {
  document.body.innerHTML =
    '<nav class="link-navbar"><div id="main-ctnr"></div><div class="search-block"></div>' +
    '<div class="right-part"><div class="user-panel"></div><div class="shortcuts-ctnr"></div></div></nav>';
}

afterEach(() => {
  document.body.innerHTML = '';
  const root = document.documentElement;
  root.removeAttribute(PANEL_READY_ATTR);
  root.removeAttribute(PANEL_OPEN_ATTR);
  root.removeAttribute(PANEL_UPDATE_ATTR);
  root.removeAttribute(PANEL_INLINE_ENTRY_ATTR);
  vi.restoreAllMocks();
});

describe('mountLiveEntry：挂载 / 状态同步 / 清理', () => {
  it('缺 .link-navbar .right-part → null（不改根属性）', () => {
    document.body.innerHTML = '<nav class="link-navbar"></nav>';
    expect(mountLiveEntry(document)).toBeNull();
    expect(document.documentElement.hasAttribute(PANEL_INLINE_ENTRY_ATTR)).toBe(false);
  });

  it('插在 .right-part 首位；置 inline-entry 属性；未就绪时 hidden', () => {
    setupDom();
    const handle = mountLiveEntry(document);
    if (!handle) throw new Error('应挂载成功');
    const right = document.querySelector('.right-part') as HTMLElement;

    expect(right.firstElementChild).toBe(handle.button);
    expect(handle.button.id).toBe('pluma-live-entry');
    expect(handle.button.classList.contains('pluma-live-entry')).toBe(true);
    expect(handle.button.getAttribute('aria-controls')).toBe('pluma-panel-sheet');
    expect(handle.button.hidden).toBe(true);
    expect(handle.button.getAttribute('aria-expanded')).toBe('false');
    expect(handle.button.getAttribute('aria-label')).toBe('打开 Pluma 面板');
    expect(handle.button.querySelector('svg')).not.toBeNull();
    expect(document.documentElement.getAttribute(PANEL_INLINE_ENTRY_ATTR)).toBe('');
    handle.dispose();
  });

  it('ready / open / update 属性变化 → 同步 hidden / 激活态 / 圆点 / aria-label', async () => {
    setupDom();
    const handle = mountLiveEntry(document);
    if (!handle) throw new Error('应挂载成功');
    const root = document.documentElement;
    const { button } = handle;

    root.setAttribute(PANEL_READY_ATTR, 'true');
    await new Promise((r) => setTimeout(r, 0));
    expect(button.hidden).toBe(false);
    expect(button.dataset.panelOpen).toBe('false');
    expect(button.dataset.panelUpdate).toBe('false');

    root.setAttribute(PANEL_OPEN_ATTR, 'true');
    await new Promise((r) => setTimeout(r, 0));
    expect(button.dataset.panelOpen).toBe('true');
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(button.getAttribute('aria-label')).toBe('收起 Pluma 面板');

    root.setAttribute(PANEL_OPEN_ATTR, 'false');
    root.setAttribute(PANEL_UPDATE_ATTR, '');
    await new Promise((r) => setTimeout(r, 0));
    expect(button.dataset.panelOpen).toBe('false');
    expect(button.dataset.panelUpdate).toBe('true');
    expect(button.getAttribute('aria-label')).toBe('打开 Pluma 面板（有新版本）');

    // 面板展开时不再提示新版本圆点
    root.setAttribute(PANEL_OPEN_ATTR, 'true');
    await new Promise((r) => setTimeout(r, 0));
    expect(button.dataset.panelUpdate).toBe('false');

    handle.dispose();
  });

  it('点击派发 pluma:panel-toggle；面板收起事件把焦点还给按钮', () => {
    setupDom();
    const handle = mountLiveEntry(document);
    if (!handle) throw new Error('应挂载成功');
    const toggle = vi.fn();
    document.addEventListener(PANEL_TOGGLE_EVENT, toggle);

    handle.button.click();
    expect(toggle).toHaveBeenCalledTimes(1);

    const focusSpy = vi.spyOn(handle.button, 'focus');
    document.dispatchEvent(new CustomEvent(PANEL_CLOSED_EVENT));
    expect(focusSpy).toHaveBeenCalled();

    document.removeEventListener(PANEL_TOGGLE_EVENT, toggle);
    handle.dispose();
  });

  it('dispose：移除按钮 / 摘监听 / 清 inline-entry 属性；幂等', () => {
    setupDom();
    const handle = mountLiveEntry(document);
    if (!handle) throw new Error('应挂载成功');
    const toggle = vi.fn();
    document.addEventListener(PANEL_TOGGLE_EVENT, toggle);

    handle.dispose();
    expect(document.getElementById('pluma-live-entry')).toBeNull();
    expect(document.documentElement.hasAttribute(PANEL_INLINE_ENTRY_ATTR)).toBe(false);

    handle.button.click();
    expect(toggle).not.toHaveBeenCalled();
    expect(() => handle.dispose()).not.toThrow();

    document.removeEventListener(PANEL_TOGGLE_EVENT, toggle);
  });

  it('幂等挂载：残留同 id 节点先清掉，新入口仍插在首位', () => {
    setupDom();
    const stale = document.createElement('button');
    stale.id = 'pluma-live-entry';
    document.querySelector('.right-part')?.appendChild(stale);

    const handle = mountLiveEntry(document);
    if (!handle) throw new Error('应挂载成功');
    expect(document.querySelectorAll('#pluma-live-entry')).toHaveLength(1);
    expect(document.querySelector('.right-part')?.firstElementChild).toBe(handle.button);
    handle.dispose();
  });
});
