// @vitest-environment jsdom

/**
 * 顶栏未读红点长期跟随（2026-12-27 用户反馈：消息 / 动态红点看完消息后不消失）。
 *
 * ## 测什么
 *
 * - 原 header 内未读角标（`.red-num` / `.num`）增删 / 文本 / class 变化 → 120ms 合并后触发 onRefresh；
 * - 页面重新可见 / 窗口聚焦 / 路由切换 → 立即触发；
 * - 原 header 被整块替换 → 重挂观察器后仍能触发；
 * - dispose 后彻底静默。
 *
 * ## 反例
 *
 * - 删掉 `observer.observe(header, …)` → 用例 1 必红（角标变化不再触发）；
 * - 去掉 `header !== attachedHeader` 重挂 → 用例 4 必红；
 * - dispose 漏掉 disconnect / abort → 用例 5 必红。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { installTopbarUnreadWatch } from '../../../../src/content/home-beautify/topbar-unread-watch';

const HEADER_SELECTOR = '#biliMainHeader';

function makeHeader(): HTMLElement {
  const header = document.createElement('div');
  header.id = 'biliMainHeader';
  header.innerHTML =
    '<div class="right-entry"><div class="right-entry__item"><a href="//message.bilibili.com">消息</a></div></div>';
  document.body.appendChild(header);
  return header;
}

function addBadge(header: HTMLElement, text = '1'): HTMLElement {
  const item = header.querySelector('.right-entry__item');
  if (!item) throw new Error('用例前提：header 内有消息入口');
  const badge = document.createElement('span');
  badge.className = 'red-num';
  badge.textContent = text;
  item.appendChild(badge);
  return badge;
}

describe('顶栏未读红点长期跟随', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '';
  });

  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it('★★★ 原 header 未读角标增删 / 改文本 → 120ms 合并后触发 onRefresh', async () => {
    const header = makeHeader();
    const onRefresh = vi.fn();
    const dispose = installTopbarUnreadWatch({
      doc: document,
      headerSelector: HEADER_SELECTOR,
      onRefresh,
    });

    const badge = addBadge(header, '2');
    await vi.advanceTimersByTimeAsync(120);
    expect(onRefresh).toHaveBeenCalledTimes(1);

    // 看完消息：文本清零 / 节点移除 → 也要刷新（红点才会消失）
    badge.remove();
    await vi.advanceTimersByTimeAsync(120);
    expect(onRefresh).toHaveBeenCalledTimes(2);

    addBadge(header, '1');
    await vi.advanceTimersByTimeAsync(120);
    expect(onRefresh).toHaveBeenCalledTimes(3);

    dispose();
  });

  it('★★ 同一批连续 mutation 合并成一次刷新（删旧 + 插新不重读两次）', async () => {
    const header = makeHeader();
    const onRefresh = vi.fn();
    const dispose = installTopbarUnreadWatch({
      doc: document,
      headerSelector: HEADER_SELECTOR,
      onRefresh,
    });

    const badge = addBadge(header, '1');
    badge.textContent = '2';
    badge.className = 'red-num red-num--new';
    await vi.advanceTimersByTimeAsync(119);
    expect(onRefresh).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(onRefresh).toHaveBeenCalledTimes(1);

    dispose();
  });

  it('★★ 切回标签页（visibilitychange 且可见）/ 窗口聚焦 / 路由变化 → 立即刷新', () => {
    makeHeader();
    const onRefresh = vi.fn();
    const dispose = installTopbarUnreadWatch({
      doc: document,
      headerSelector: HEADER_SELECTOR,
      onRefresh,
    });

    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(onRefresh).not.toHaveBeenCalled(); // 隐藏时不刷新

    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(onRefresh).toHaveBeenCalledTimes(1);

    window.dispatchEvent(new Event('focus'));
    expect(onRefresh).toHaveBeenCalledTimes(2);

    window.dispatchEvent(new Event('hashchange'));
    expect(onRefresh).toHaveBeenCalledTimes(3);

    window.dispatchEvent(new Event('popstate'));
    expect(onRefresh).toHaveBeenCalledTimes(4);

    dispose();
  });

  it('★★ 原 header 被整块替换 → 下一次刷新重挂观察器，新 header 的角标变化仍触发', async () => {
    const header = makeHeader();
    const onRefresh = vi.fn();
    const dispose = installTopbarUnreadWatch({
      doc: document,
      headerSelector: HEADER_SELECTOR,
      onRefresh,
    });

    // 替换 header（旧节点移除，新节点挂上）
    header.remove();
    const next = makeHeader();
    // 触发一次刷新（例如可见性变化），让观察器重挂到新 header
    window.dispatchEvent(new Event('focus'));
    expect(onRefresh).toHaveBeenCalledTimes(1);

    // 旧 header 上的变化不再触发（已断开）
    addBadge(header, '9');
    await vi.advanceTimersByTimeAsync(200);
    expect(onRefresh).toHaveBeenCalledTimes(1);

    // 新 header 上的角标变化触发
    addBadge(next, '1');
    await vi.advanceTimersByTimeAsync(120);
    expect(onRefresh).toHaveBeenCalledTimes(2);

    dispose();
  });

  it('★★★ 安装时原 header 还没出现（document_start / CSR 页）→ header 出现后自动挂上观察器并补读一次', async () => {
    const onRefresh = vi.fn();
    const dispose = installTopbarUnreadWatch({
      doc: document,
      headerSelector: HEADER_SELECTOR,
      onRefresh,
    });
    expect(onRefresh).not.toHaveBeenCalled();

    const header = makeHeader();
    await vi.advanceTimersByTimeAsync(500); // 身份检查发现 header → 挂观察器 + 合并刷新
    await vi.advanceTimersByTimeAsync(120);
    expect(onRefresh).toHaveBeenCalledTimes(1);

    // 之后原 header 上的角标变化仍能跟随
    addBadge(header, '1');
    await vi.advanceTimersByTimeAsync(120);
    expect(onRefresh).toHaveBeenCalledTimes(2);

    dispose();
  });

  it('★★ 原 header 被整块替换（没有任何页面事件）→ 低频检查自动重挂到新 header', async () => {
    const header = makeHeader();
    const onRefresh = vi.fn();
    const dispose = installTopbarUnreadWatch({
      doc: document,
      headerSelector: HEADER_SELECTOR,
      onRefresh,
    });

    header.remove();
    const next = makeHeader();
    await vi.advanceTimersByTimeAsync(500);
    await vi.advanceTimersByTimeAsync(120);
    expect(onRefresh).toHaveBeenCalledTimes(1);

    addBadge(next, '1');
    await vi.advanceTimersByTimeAsync(120);
    expect(onRefresh).toHaveBeenCalledTimes(2);

    dispose();
  });

  it('★★ dispose 后角标变化 / 页面事件都不再触发', async () => {
    const header = makeHeader();
    const onRefresh = vi.fn();
    const dispose = installTopbarUnreadWatch({
      doc: document,
      headerSelector: HEADER_SELECTOR,
      onRefresh,
    });

    dispose();
    addBadge(header, '1');
    await vi.advanceTimersByTimeAsync(200);
    window.dispatchEvent(new Event('focus'));
    document.dispatchEvent(new Event('visibilitychange'));
    expect(onRefresh).not.toHaveBeenCalled();
  });
});
