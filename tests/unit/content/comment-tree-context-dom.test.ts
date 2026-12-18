// @vitest-environment jsdom

/**
 * `src/content/comment-tree/context-dom.ts` 单测（jsdom）。
 *
 * 覆盖：卡片挂在 `#body` 之前且不进 `#expander-contents`、四态渲染差异、
 * 幂等 / 内容更新 / 精确摘除、跳转按钮事件、1.5s 高亮、失败轻提示、
 * 以及「只用 createElement + textContent，绝不 innerHTML」和反例守卫
 * （missing-parent 无按钮 / 无头像 / 无引导线）。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  CONTEXT_PAGE_ATTR,
  CONTEXT_PARENT_ATTR,
  CONTEXT_STATE_ATTR,
  ensureContextCard,
  highlightReply,
  removeContextCard,
  showContextHint,
} from '../../../src/content/comment-tree/context-dom';
import {
  CONTEXT_CLASS,
  CONTEXT_HIGHLIGHT_CLASS,
  CONTEXT_STYLE_ATTR,
  LIGHT_LINE_COLOR,
} from '../../../src/content/comment-tree/layout';
import type { ParentContext } from '../../../src/content/comment-tree/resolve-parent';

function makeReply(): { reply: HTMLElement; body: HTMLElement; shadow: ShadowRoot } {
  const reply = document.createElement('bili-comment-reply-renderer');
  const shadow = reply.attachShadow({ mode: 'open' });
  const body = document.createElement('div');
  body.id = 'body';
  shadow.appendChild(body);
  document.body.appendChild(reply);
  return { reply, body, shadow };
}

function ctx(overrides: Partial<ParentContext> = {}): ParentContext {
  return {
    parentId: '318559485057',
    state: 'external-parent',
    source: 'parent-cache',
    uname: '牧泠鸢',
    avatarUrl: 'http://i0.hdslb.com/bfs/face/a.jpg',
    excerpt: '网页端支持但是要显示器支持windows也要打开hdr，然后就有了',
    sourcePage: 1,
    mentionOnly: false,
    ...overrides,
  };
}

afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('ensureContextCard —— 挂载点与四态渲染', () => {
  it('external-parent：卡片在 shadow 内 #body 之前，字段齐全，不是 expander 的 flex item', () => {
    const { reply, body, shadow } = makeReply();
    expect(ensureContextCard(reply, ctx(), () => {})).toBe(true);

    const card = shadow.querySelector(`.${CONTEXT_CLASS}`);
    expect(card).not.toBeNull();
    // shadow 子节点顺序：<style>（本 shadow 专属）→ 卡片 → #body。
    expect(card?.previousElementSibling?.tagName).toBe('STYLE');
    expect(card?.nextElementSibling).toBe(body);
    // 卡片在 reply 自己的 shadow 里，绝不成为 #expander-contents 的子节点。
    expect(reply.parentElement?.querySelector(`.${CONTEXT_CLASS}`)).toBeNull();
    expect(card?.getAttribute(CONTEXT_STATE_ATTR)).toBe('external-parent');
    expect(card?.getAttribute(CONTEXT_PARENT_ATTR)).toBe('318559485057');
    expect(card?.getAttribute(CONTEXT_PAGE_ATTR)).toBe('1');

    const el = card as HTMLElement;
    expect(el.querySelector(`.${CONTEXT_CLASS}-avatar`)?.getAttribute('src')).toBe(
      'http://i0.hdslb.com/bfs/face/a.jpg',
    );
    expect(el.querySelector(`.${CONTEXT_CLASS}-name`)?.textContent).toBe('@牧泠鸢');
    expect(el.querySelector(`.${CONTEXT_CLASS}-page`)?.textContent).toBe('来自第 1 页');
    expect(el.querySelector(`.${CONTEXT_CLASS}-excerpt`)?.textContent).toContain('网页端支持');
    expect(el.querySelector(`.${CONTEXT_CLASS}-jump`)?.textContent).toBe('查看原评论');
    expect(el.querySelector('button')?.getAttribute('type')).toBe('button');
  });

  it('normal / root：不建卡片，已有卡片会精确摘除（零卡片零新线）', () => {
    const { reply, shadow } = makeReply();
    ensureContextCard(reply, ctx(), () => {});
    expect(ensureContextCard(reply, ctx({ state: 'normal' }), () => {})).toBe(false);
    expect(shadow.querySelector(`.${CONTEXT_CLASS}`)).toBeNull();
    expect(shadow.querySelector(`style[${CONTEXT_STYLE_ATTR}]`)).toBeNull();
    ensureContextCard(reply, ctx(), () => {});
    ensureContextCard(reply, ctx({ state: 'root' }), () => {});
    expect(shadow.querySelector(`.${CONTEXT_CLASS}`)).toBeNull();
  });

  it('missing-parent + @用户名：只一行文本，无按钮 / 头像 / 摘要 / 引导线', () => {
    const { reply, shadow } = makeReply();
    ensureContextCard(
      reply,
      ctx({
        state: 'missing-parent',
        source: 'message-prefix',
        uname: '牧泠鸢',
        avatarUrl: null,
        excerpt: null,
        sourcePage: null,
        mentionOnly: true,
      }),
      () => {},
    );
    const card = shadow.querySelector(`.${CONTEXT_CLASS}`) as HTMLElement;
    expect(card.getAttribute(CONTEXT_STATE_ATTR)).toBe('missing-parent');
    expect(card.textContent).toBe('回复 @牧泠鸢');
    expect(card.querySelector('button')).toBeNull();
    expect(card.querySelector('img')).toBeNull();
    expect(card.querySelector(`.${CONTEXT_CLASS}-excerpt`)).toBeNull();
    expect(card.hasAttribute(CONTEXT_PAGE_ATTR)).toBe(false);
    // CSS 伪元素引导线在 missing-parent 下必须关掉。
    const css = shadow.querySelector(`style[${CONTEXT_STYLE_ATTR}]`)?.textContent ?? '';
    expect(css).toContain('missing-parent');
    expect(css).toContain('display:none');
  });

  it('C′：取不到用户名 → 「未知回复对象」，仍不画线不放按钮', () => {
    const { reply, shadow } = makeReply();
    ensureContextCard(
      reply,
      ctx({
        state: 'missing-parent',
        uname: null,
        avatarUrl: null,
        excerpt: null,
        sourcePage: null,
      }),
      () => {},
    );
    const card = shadow.querySelector(`.${CONTEXT_CLASS}`) as HTMLElement;
    expect(card.textContent).toBe('未知回复对象');
    expect(card.querySelector('button')).toBeNull();
  });

  it('头像 / 摘要 / 页码缺失时省略对应节点，不伪造内容', () => {
    const { reply, shadow } = makeReply();
    ensureContextCard(reply, ctx({ avatarUrl: null, excerpt: null, sourcePage: null }), () => {});
    const card = shadow.querySelector(`.${CONTEXT_CLASS}`) as HTMLElement;
    expect(card.querySelector('img')).toBeNull();
    expect(card.querySelector(`.${CONTEXT_CLASS}-excerpt`)).toBeNull();
    expect(card.querySelector(`.${CONTEXT_CLASS}-page`)).toBeNull();
    expect(card.querySelector('button')).not.toBeNull();
  });
});

describe('幂等 / 摘除 / 主题样式', () => {
  it('同内容二次 ensure 不重建 DOM；内容变化原地更新不重复', () => {
    const { reply, shadow } = makeReply();
    expect(ensureContextCard(reply, ctx(), () => {})).toBe(true);
    const first = shadow.querySelector(`.${CONTEXT_CLASS}`);
    expect(ensureContextCard(reply, ctx(), () => {})).toBe(false);
    expect(shadow.querySelector(`.${CONTEXT_CLASS}`)).toBe(first);
    expect(shadow.querySelectorAll(`.${CONTEXT_CLASS}`)).toHaveLength(1);

    ensureContextCard(reply, ctx({ excerpt: '新的摘要内容' }), () => {});
    expect(shadow.querySelectorAll(`.${CONTEXT_CLASS}`)).toHaveLength(1);
    expect((first as HTMLElement).querySelector(`.${CONTEXT_CLASS}-excerpt`)?.textContent).toBe(
      '新的摘要内容',
    );
  });

  it('removeContextCard 精确摘除卡片 + 样式 + 高亮，重复调用幂等', () => {
    const { reply, shadow } = makeReply();
    ensureContextCard(reply, ctx(), () => {});
    highlightReply(reply);
    expect(reply.classList.contains(CONTEXT_HIGHLIGHT_CLASS)).toBe(true);
    expect(removeContextCard(reply)).toBe(true);
    expect(shadow.querySelector(`.${CONTEXT_CLASS}`)).toBeNull();
    expect(shadow.querySelector(`style[${CONTEXT_STYLE_ATTR}]`)).toBeNull();
    expect(reply.classList.contains(CONTEXT_HIGHLIGHT_CLASS)).toBe(false);
    expect(removeContextCard(reply)).toBe(false);
  });

  it('样式只用浅色线色常量（主题只读：不写 cookie / class / storage）', () => {
    const { reply, shadow } = makeReply();
    ensureContextCard(reply, ctx(), () => {});
    const css = shadow.querySelector(`style[${CONTEXT_STYLE_ATTR}]`)?.textContent ?? '';
    expect(css).toContain(LIGHT_LINE_COLOR);
    expect(document.documentElement.className).toBe('');
    expect(document.cookie).toBe('');
  });

  it('反例守卫：绝不调用 innerHTML（只 createElement + textContent）', () => {
    const descriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'innerHTML');
    const setter = vi.fn(function (this: HTMLElement, value: string): void {
      descriptor?.set?.call(this, value);
    });
    Object.defineProperty(HTMLElement.prototype, 'innerHTML', {
      configurable: true,
      enumerable: descriptor?.enumerable ?? false,
      get: descriptor?.get ?? (() => ''),
      set: setter,
    });
    try {
      const { reply } = makeReply();
      ensureContextCard(reply, ctx(), () => {});
      expect(setter).not.toHaveBeenCalled();
    } finally {
      if (descriptor !== undefined) {
        Object.defineProperty(HTMLElement.prototype, 'innerHTML', descriptor);
      }
    }
  });
});

describe('交互：跳转 / 高亮 / 轻提示', () => {
  it('只有点「查看原评论」才回调页码，点其他区域不触发', () => {
    const { reply, shadow } = makeReply();
    const onJump = vi.fn();
    ensureContextCard(reply, ctx({ sourcePage: 3 }), onJump);
    const card = shadow.querySelector(`.${CONTEXT_CLASS}`) as HTMLElement;

    card.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
    expect(onJump).not.toHaveBeenCalled();
    const label = card.querySelector(`.${CONTEXT_CLASS}-name`) as HTMLElement;
    label.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
    expect(onJump).not.toHaveBeenCalled();

    const button = card.querySelector(`.${CONTEXT_CLASS}-jump`) as HTMLElement;
    button.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
    expect(onJump).toHaveBeenCalledTimes(1);
    expect(onJump).toHaveBeenCalledWith(3);
  });

  it('高亮 1.5s 后自动移除 class', () => {
    vi.useFakeTimers();
    const { reply, shadow } = makeReply();
    highlightReply(reply);
    expect(reply.classList.contains(CONTEXT_HIGHLIGHT_CLASS)).toBe(true);
    expect(shadow.querySelector(`style[${CONTEXT_STYLE_ATTR}]`)).not.toBeNull();
    vi.advanceTimersByTime(1500);
    expect(reply.classList.contains(CONTEXT_HIGHLIGHT_CLASS)).toBe(false);
  });

  it('失败轻提示写在卡片里，到时自动消失', () => {
    vi.useFakeTimers();
    const { reply, shadow } = makeReply();
    ensureContextCard(reply, ctx(), () => {});
    const card = shadow.querySelector(`.${CONTEXT_CLASS}`) as HTMLElement;
    showContextHint(reply, '原评论位于第 1 页，请在分页中查看');
    expect(card.querySelector(`.${CONTEXT_CLASS}-hint`)?.textContent).toBe(
      '原评论位于第 1 页，请在分页中查看',
    );
    vi.advanceTimersByTime(2400);
    expect(card.querySelector(`.${CONTEXT_CLASS}-hint`)).toBeNull();
  });

  it('无卡片时轻提示静默（不抛错、不造节点）', () => {
    const { reply, shadow } = makeReply();
    expect(() => showContextHint(reply, '提示')).not.toThrow();
    expect(shadow.childElementCount).toBe(1); // 只有 #body
  });
});
