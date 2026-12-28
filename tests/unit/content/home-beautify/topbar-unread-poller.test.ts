// @vitest-environment jsdom

/**
 * 顶栏未读主动轮询（2026-12-27 二次修复）：触发时机 / 节流 / 隐藏页不发请求 / dispose。
 *
 * ## 反例
 *
 * - 去掉 `doc.hidden` 判断 → 「隐藏页不发请求」用例必红；
 * - 去掉 `UNREAD_MIN_TRIGGER_GAP_MS` 节流 → 「3s 内重复事件只查一次」必红；
 * - dispose 漏清 interval / abort → 「dispose 后静默」必红。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  UNREAD_INITIAL_DELAY_MS,
  UNREAD_POLL_INTERVAL_MS,
  installTopbarUnreadPoller,
} from '../../../../src/content/home-beautify/topbar-unread-poller';
import type { UnreadCounts } from '../../../../src/content/home-beautify/topbar-unread-source';

const EMPTY_COUNTS: UnreadCounts = { msgUnread: false, dynamicUnread: false };

function setHidden(hidden: boolean): void {
  Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
}

describe('顶栏未读主动轮询', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    setHidden(false);
  });

  afterEach(() => {
    vi.useRealTimers();
    setHidden(false);
  });

  it('★★ 顶栏创建后延迟首次查询，之后按间隔轮询', async () => {
    const fetchCounts = vi.fn(async () => EMPTY_COUNTS);
    const onCounts = vi.fn();
    const poller = installTopbarUnreadPoller({ doc: document, fetchCounts, onCounts });

    await vi.advanceTimersByTimeAsync(UNREAD_INITIAL_DELAY_MS - 1);
    expect(fetchCounts).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchCounts).toHaveBeenCalledTimes(1);
    expect(onCounts).toHaveBeenCalledWith(EMPTY_COUNTS);

    await vi.advanceTimersByTimeAsync(UNREAD_POLL_INTERVAL_MS);
    expect(fetchCounts).toHaveBeenCalledTimes(2);
    poller.dispose();
  });

  it('★★ 回到前台（visibilitychange 可见）/ 聚焦 / 路由变化 → 立即查询；3s 内只查一次', async () => {
    const fetchCounts = vi.fn(async () => EMPTY_COUNTS);
    const onCounts = vi.fn();
    const poller = installTopbarUnreadPoller({ doc: document, fetchCounts, onCounts });
    await vi.advanceTimersByTimeAsync(UNREAD_INITIAL_DELAY_MS);
    expect(fetchCounts).toHaveBeenCalledTimes(1);
    onCounts.mockClear();

    // 距首次 3s 内：事件触发被节流
    window.dispatchEvent(new Event('focus'));
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchCounts).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(3_000);
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchCounts).toHaveBeenCalledTimes(2);
    expect(onCounts).toHaveBeenCalledWith(EMPTY_COUNTS);

    // 3s 内再触发不重复
    window.dispatchEvent(new Event('hashchange'));
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchCounts).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(3_000);
    window.dispatchEvent(new Event('hashchange'));
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchCounts).toHaveBeenCalledTimes(3);

    poller.dispose();
  });

  it('★★ trigger()：原站角标变化时立即查询（受 3s 节流）；隐藏页不查', async () => {
    const fetchCounts = vi.fn(async () => EMPTY_COUNTS);
    const poller = installTopbarUnreadPoller({
      doc: document,
      fetchCounts,
      onCounts: vi.fn(),
    });
    await vi.advanceTimersByTimeAsync(UNREAD_INITIAL_DELAY_MS);
    expect(fetchCounts).toHaveBeenCalledTimes(1);

    // 距首次 3s 内：trigger 被节流
    poller.trigger();
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchCounts).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(3_000);
    poller.trigger();
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchCounts).toHaveBeenCalledTimes(2);

    // 隐藏时 trigger 不查
    setHidden(true);
    await vi.advanceTimersByTimeAsync(3_000);
    poller.trigger();
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchCounts).toHaveBeenCalledTimes(2);
    poller.dispose();
  });

  it('★★ 页面隐藏时不发请求（轮询 / 事件都跳过）；变为可见后恢复', async () => {
    const fetchCounts = vi.fn(async () => EMPTY_COUNTS);
    const poller = installTopbarUnreadPoller({
      doc: document,
      fetchCounts,
      onCounts: vi.fn(),
    });
    setHidden(true);
    await vi.advanceTimersByTimeAsync(UNREAD_INITIAL_DELAY_MS + UNREAD_POLL_INTERVAL_MS);
    expect(fetchCounts).not.toHaveBeenCalled();
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('focus'));
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchCounts).not.toHaveBeenCalled();

    setHidden(false);
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchCounts).toHaveBeenCalledTimes(1);
    poller.dispose();
  });

  it('★★ fetchCounts 抛错 → 回调 null 字段（回退 DOM），不产生未处理拒绝', async () => {
    const onCounts = vi.fn();
    const poller = installTopbarUnreadPoller({
      doc: document,
      fetchCounts: () => Promise.reject(new Error('boom')),
      onCounts,
    });
    await vi.advanceTimersByTimeAsync(UNREAD_INITIAL_DELAY_MS);
    expect(onCounts).toHaveBeenCalledWith({ msgUnread: null, dynamicUnread: null });
    poller.dispose();
  });

  it('★★ dispose 后定时器 / 事件 / trigger 都不再触发；在途结果被丢弃', async () => {
    const pending: { resolve: ((value: UnreadCounts) => void) | null } = { resolve: null };
    const fetchCounts = vi.fn(
      () =>
        new Promise<UnreadCounts>((resolve) => {
          pending.resolve = resolve;
        }),
    );
    const onCounts = vi.fn();
    const poller = installTopbarUnreadPoller({ doc: document, fetchCounts, onCounts });
    await vi.advanceTimersByTimeAsync(UNREAD_INITIAL_DELAY_MS);
    expect(fetchCounts).toHaveBeenCalledTimes(1);

    poller.dispose();
    pending.resolve?.(EMPTY_COUNTS);
    await vi.advanceTimersByTimeAsync(0);
    expect(onCounts).not.toHaveBeenCalled();

    window.dispatchEvent(new Event('focus'));
    document.dispatchEvent(new Event('visibilitychange'));
    poller.trigger();
    await vi.advanceTimersByTimeAsync(UNREAD_POLL_INTERVAL_MS * 2);
    expect(fetchCounts).toHaveBeenCalledTimes(1);
  });
});
