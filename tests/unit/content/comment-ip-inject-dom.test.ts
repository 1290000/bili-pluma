// @vitest-environment jsdom

/**
 * DOM 注入助手单测（jsdom）。
 *
 * 构造一个 `bili-comment-action-buttons-renderer`（open shadow）内含 `#pubdate` / `#like`，
 * 断言属地插在 pubdate 之后、like 之前；幂等；以及 hasInjected / removeInjected / getPubdate 的边界。
 */

import { describe, expect, it } from 'vitest';

import {
  ensureInjected,
  getPubdate,
  hasInjected,
  removeInjected,
} from '../../../src/content/comment-ip/inject-dom';

/** 造一个操作行：`bili-comment-action-buttons-renderer` + open shadow（pubdate → like → …） */
function makeActionButtons(): {
  ab: Element;
  pubdate: HTMLElement;
  like: HTMLElement;
} {
  const ab = document.createElement('bili-comment-action-buttons-renderer');
  const shadow = ab.attachShadow({ mode: 'open' });

  const pubdate = document.createElement('div');
  pubdate.id = 'pubdate';
  pubdate.textContent = '2026-12-03 21:42';

  const like = document.createElement('div');
  like.id = 'like';
  like.textContent = '3969';

  shadow.appendChild(pubdate);
  shadow.appendChild(like);
  return { ab, pubdate, like };
}

describe('ensureInjected —— 插在 pubdate 后、like 前', () => {
  it('首次注入成功，位置正确', () => {
    const { ab, pubdate, like } = makeActionButtons();
    const inserted = ensureInjected(ab, '四川');
    expect(inserted).toBe(true);

    const span = ab.shadowRoot?.querySelector('.pluma-comment-ip');
    expect(span).not.toBeNull();
    expect(span?.textContent).toBe('四川');

    // 位置：pubdate 的 nextElementSibling 就是属地，属地的 nextElementSibling 是 like
    expect(pubdate.nextElementSibling).toBe(span);
    expect(span?.nextElementSibling).toBe(like);
  });

  it('内联样式含关键项（颜色 / 左边距 / 不换行）', () => {
    const { ab } = makeActionButtons();
    ensureInjected(ab, '四川');
    const span = ab.shadowRoot?.querySelector('.pluma-comment-ip') as HTMLElement;
    expect(span.style.color.toLowerCase()).toMatch(/#9499a0|rgb\(148,\s*153,\s*160\)/);
    expect(span.style.cssText).toContain('margin-left: 8px');
  });

  it('二次调用幂等：不新增、返回 false', () => {
    const { ab } = makeActionButtons();
    expect(ensureInjected(ab, '四川')).toBe(true);
    expect(ensureInjected(ab, '四川')).toBe(false);
    expect(ab.shadowRoot?.querySelectorAll('.pluma-comment-ip').length).toBe(1);
  });

  it('拿不到 #pubdate → 不插、返回 false', () => {
    const ab = document.createElement('bili-comment-action-buttons-renderer');
    const shadow = ab.attachShadow({ mode: 'open' });
    const like = document.createElement('div');
    like.id = 'like';
    shadow.appendChild(like);

    expect(ensureInjected(ab, '四川')).toBe(false);
    expect(ab.shadowRoot?.querySelector('.pluma-comment-ip')).toBeNull();
  });
});

describe('hasInjected / removeInjected / getPubdate', () => {
  it('hasInjected：未注入 false，注入后 true，移除后 false', () => {
    const { ab } = makeActionButtons();
    expect(hasInjected(ab)).toBe(false);
    ensureInjected(ab, '江苏');
    expect(hasInjected(ab)).toBe(true);
    expect(removeInjected(ab)).toBe(true);
    expect(hasInjected(ab)).toBe(false);
  });

  it('removeInjected：没有可移除的返回 false', () => {
    const { ab } = makeActionButtons();
    expect(removeInjected(ab)).toBe(false);
  });

  it('getPubdate：存在时拿到 #pubdate，缺失时 null', () => {
    const { ab, pubdate } = makeActionButtons();
    expect(getPubdate(ab)).toBe(pubdate);

    const empty = document.createElement('bili-comment-action-buttons-renderer');
    empty.attachShadow({ mode: 'open' });
    expect(getPubdate(empty)).toBeNull();
  });
});
