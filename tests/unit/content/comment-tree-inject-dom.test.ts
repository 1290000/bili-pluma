// @vitest-environment jsdom

/**
 * `src/content/comment-tree/inject-dom.ts` 单测（jsdom）。
 *
 * R3 A+ 方案：本模块做 host 缩进 + **DFS order** + 容器 flex + `#view-more` 末尾，
 * 不画线、不建任何按钮、不移动任何 B站 DOM 节点。断言：
 * - 缩进用 `margin-left`（flex item 下推挤布局不越界），24/48/72 封顶，
 *   `position:relative` 仅作覆盖层定位基准、`left` 恒为空，`#body padding-right` 恒为 8px；
 * - `injectOrder()` 写 DFS 序号，`setContainerFlex()` 让 order 生效；
 * - **DOM 节点不移动 / 不替换**（children 顺序与引用不变）；
 * - 反例守卫：绝不出现 chevron / `<button>` / legacy 线节点；
 * - 幂等 / 自愈 / 摘除**精确还原原始 inline style 字符串**（含 order/display/padding）；
 * - 线色低对比度单一入口，主题只读、不锁深色。
 */

import { afterEach, describe, expect, it } from 'vitest';

import { ensureContextCard, highlightReply } from '../../../src/content/comment-tree/context-dom';
import {
  BODY_GUTTER_PAD,
  CONTEXT_CLASS,
  CONTEXT_HIGHLIGHT_CLASS,
  CONTEXT_STYLE_ATTR,
  DARK_LINE_COLOR,
  LIGHT_LINE_COLOR,
  VIEW_MORE_ORDER,
} from '../../../src/content/comment-tree/layout';
import {
  ensureInjectedTree,
  getReplyAvatar,
  getReplyBody,
  getReplyContents,
  hasInjectedTree,
  injectOrder,
  isNightTheme,
  PREV_CONTENTS_STYLE_ATTR,
  PREV_FOOTER_ORDER_ATTR,
  PREV_VIEW_MORE_STYLE_ATTR,
  removeInjectedTree,
  resolveLineColor,
  restoreContainerFlex,
  setContainerFlex,
  setHidden,
  TREE_CLASS,
  TREE_MARK_ATTR,
} from '../../../src/content/comment-tree/inject-dom';

/** 造一条楼中楼回复；open shadow 模拟 B站 组件 */
function makeReply(): { reply: HTMLElement; body: HTMLElement; footer: HTMLElement } {
  const reply = document.createElement('bili-comment-reply-renderer');
  const shadow = reply.attachShadow({ mode: 'open' });

  const body = document.createElement('div');
  body.id = 'body';
  const main = document.createElement('div');
  main.id = 'main';
  const avatarLink = document.createElement('a');
  avatarLink.id = 'user-avatar';
  const avatarImg = document.createElement('img');
  avatarLink.appendChild(avatarImg);
  main.appendChild(avatarLink);
  body.appendChild(main);

  const footer = document.createElement('div');
  footer.id = 'footer';
  const originalButton = document.createElement('bili-comment-action-buttons-renderer');
  footer.appendChild(originalButton);

  shadow.appendChild(body);
  shadow.appendChild(footer);
  document.body.appendChild(reply);
  return { reply, body, footer };
}

/**
 * 造 `#expander-contents` + 3 条 reply + 原生 `#expander-footer`（内含 #view-more）。
 * 真机形态：footer 才是 flex 直接子元素，#view-more 只是它的后代。
 */
function makeContents(): {
  repliesHost: HTMLElement;
  contents: HTMLElement;
  replies: HTMLElement[];
  footer: HTMLElement;
  viewMore: HTMLElement;
} {
  const repliesHost = document.createElement('bili-comment-replies-renderer');
  const shadow = repliesHost.attachShadow({ mode: 'open' });
  const expander = document.createElement('div');
  expander.id = 'expander';
  const contents = document.createElement('div');
  contents.id = 'expander-contents';
  const replies = [0, 1, 2].map(() => {
    const reply = document.createElement('bili-comment-reply-renderer');
    const replyShadow = reply.attachShadow({ mode: 'open' });
    const body = document.createElement('div');
    body.id = 'body';
    replyShadow.appendChild(body);
    contents.appendChild(reply);
    return reply;
  });
  const footer = document.createElement('div');
  footer.id = 'expander-footer';
  const viewMore = document.createElement('div');
  viewMore.id = 'view-more';
  footer.appendChild(viewMore);
  contents.appendChild(footer);
  expander.appendChild(contents);
  shadow.appendChild(expander);
  document.body.appendChild(repliesHost);
  return { repliesHost, contents, replies, footer, viewMore };
}

/** 注入一个旧版 line 节点，验证升级时会被清掉 */
function addLegacyLine(body: HTMLElement): HTMLElement {
  const line = document.createElement('div');
  line.className = `${TREE_CLASS}-rail`;
  body.appendChild(line);
  return line;
}

afterEach(() => {
  document.body.replaceChildren();
  document.documentElement.className = '';
  document.body.className = '';
  document.documentElement.removeAttribute('data-theme');
  document.body.removeAttribute('data-theme');
  document.cookie = 'theme_style=; path=/; max-age=0';
  localStorage.clear();
});

describe('get* 取节点', () => {
  it('能取到 body / avatar / contents（不改 B站 的 footer / 原生按钮）', () => {
    const { reply, body, footer } = makeReply();
    expect(getReplyBody(reply)).toBe(body);
    expect(getReplyAvatar(reply)?.tagName).toBe('IMG');
    expect(footer.children).toHaveLength(1);

    const { repliesHost, contents } = makeContents();
    expect(getReplyContents(repliesHost)).toBe(contents);
  });
});

describe('ensureInjectedTree —— 缩进 + 自愈，不注入任何按钮', () => {
  it('首次注入：只有标记与 host 样式，footer / body 不新增节点', () => {
    const { reply, footer, body } = makeReply();
    const original = footer.firstElementChild;
    const bodyChildren = body.children.length;
    expect(ensureInjectedTree(reply, 1)).toBe(true);
    expect(hasInjectedTree(reply)).toBe(true);
    expect(reply.getAttribute(TREE_MARK_ATTR)).toBe('1');

    expect(footer.firstElementChild).toBe(original);
    expect(body.children).toHaveLength(bodyChildren);
    expect(reply.shadowRoot?.querySelectorAll('button')).toHaveLength(0);
    expect(reply.shadowRoot?.querySelector(`.${TREE_CLASS}-chevron`)).toBeNull();
  });

  it('缩进走 margin-left 按 indentForDepth 24/48/72 封顶（left 恒空），#body padding-right 恒为 8px', () => {
    const cases: Array<[number, string]> = [
      [1, '24px'],
      [2, '48px'],
      [3, '72px'],
      [4, '72px'],
      [5, '72px'],
      [6, '72px'],
      [9, '72px'],
    ];
    for (const [depth, expected] of cases) {
      const { reply, body } = makeReply();
      ensureInjectedTree(reply, depth);
      expect(reply.style.marginLeft, `depth=${depth}`).toBe(expected);
      // 反例守卫：缩进不再用 left（纯视觉位移会让文字越过容器右边界）。
      expect(reply.style.left, `depth=${depth}`).toBe('');
      // 反例守卫：旧实现把 indent 同时写进 padding-right，正文被双重收窄。
      expect(body.style.paddingRight, `depth=${depth}`).toBe(`${BODY_GUTTER_PAD}px`);
      expect(body.style.paddingRight, `depth=${depth}`).not.toBe(expected);
      expect(reply.style.position).toBe('relative');
      expect(reply.style.getPropertyValue('--pluma-tree-depth')).toBe(String(depth));
      expect(reply.style.getPropertyValue('--pluma-tree-indent')).toBe(expected);
    }
  });

  it('跨页父只算引用：完整 depth=3 但 layoutDepth=1 时缩进 24px', () => {
    const { reply } = makeReply();
    ensureInjectedTree(reply, 3, 1);
    expect(reply.style.marginLeft).toBe('24px');
    expect(reply.style.getPropertyValue('--pluma-tree-depth')).toBe('1');
    expect(reply.style.getPropertyValue('--pluma-tree-source-depth')).toBe('3');
    expect(reply.style.getPropertyValue('--pluma-tree-indent')).toBe('24px');
  });

  it('反例守卫：不生成任何逐行 rail / elbow / continue / root connector', () => {
    const { reply, body } = makeReply();
    addLegacyLine(body);
    ensureInjectedTree(reply, 1);
    const shadow = reply.shadowRoot;
    expect(shadow?.querySelector(`.${TREE_CLASS}-rail`)).toBeNull();
    expect(shadow?.querySelector(`.${TREE_CLASS}-elbow`)).toBeNull();
    expect(shadow?.querySelector(`.${TREE_CLASS}-continue`)).toBeNull();
    expect(shadow?.querySelector(`.${TREE_CLASS}-root-connector`)).toBeNull();
  });

  it('二次 ensure 幂等：返回 false，只更新缩进', () => {
    const { reply } = makeReply();
    expect(ensureInjectedTree(reply, 1)).toBe(true);
    expect(ensureInjectedTree(reply, 3)).toBe(false);
    expect(reply.shadowRoot?.querySelectorAll('button')).toHaveLength(0);
    expect(reply.style.marginLeft).toBe('72px');
    expect(reply.style.left).toBe('');
  });

  it('B站 重渲染冲掉注入节点时自愈，且不覆盖原始 style 备份', () => {
    const { reply } = makeReply();
    reply.style.color = 'red';
    expect(ensureInjectedTree(reply, 3)).toBe(true);
    const prev = reply.getAttribute('data-pluma-comment-tree-prev-style');
    reply.removeAttribute('style');

    expect(ensureInjectedTree(reply, 3)).toBe(false);
    expect(reply.getAttribute('data-pluma-comment-tree-prev-style')).toBe(prev);
    expect(reply.style.marginLeft).toBe('72px');
    expect(reply.style.left).toBe('');

    removeInjectedTree(reply);
    expect(reply.style.color).toBe('red');
    expect(reply.style.marginLeft).toBe('');
  });

  it('关开关后 marginLeft 精确还原：原有值恢复原值，原空则清除', () => {
    // 有原始 margin-left：必须逐字还原，不是粗暴清空。
    const withOriginal = makeReply();
    withOriginal.reply.setAttribute('style', 'color:red;margin-left:12px;');
    expect(ensureInjectedTree(withOriginal.reply, 1)).toBe(true);
    expect(withOriginal.reply.style.marginLeft).toBe('24px');
    expect(withOriginal.reply.style.left).toBe('');
    expect(removeInjectedTree(withOriginal.reply)).toBe(true);
    expect(withOriginal.reply.getAttribute('style')).toBe('color:red;margin-left:12px;');
    expect(withOriginal.reply.style.marginLeft).toBe('12px');

    // 原本无 margin-left：关开关后必须清除注入值，不能留 24px 残留。
    const withoutOriginal = makeReply();
    withoutOriginal.reply.setAttribute('style', 'color:blue;');
    expect(ensureInjectedTree(withoutOriginal.reply, 1)).toBe(true);
    expect(withoutOriginal.reply.style.marginLeft).toBe('24px');
    expect(removeInjectedTree(withoutOriginal.reply)).toBe(true);
    expect(withoutOriginal.reply.getAttribute('style')).toBe('color:blue;');
    expect(withoutOriginal.reply.style.marginLeft).toBe('');
  });
});

describe('R3 视觉 DFS 重排 —— order + flex，不动 DOM', () => {
  it('injectOrder 写 DFS 序号；removeInjectedTree 精确还原含 order 的原始 style', () => {
    const { reply } = makeReply();
    reply.setAttribute('style', 'color:red;opacity:0.8;');
    ensureInjectedTree(reply, 1);
    injectOrder(reply, 7);
    expect(reply.style.order).toBe('7');
    expect(reply.style.marginLeft).toBe('24px');
    expect(reply.style.left).toBe('');

    expect(removeInjectedTree(reply)).toBe(true);
    expect(reply.getAttribute('style')).toBe('color:red;opacity:0.8;');
    expect(reply.style.order).toBe('');
  });

  it('反例守卫：删掉 order 注入（style.order 必须存在）', () => {
    const { reply } = makeReply();
    ensureInjectedTree(reply, 2);
    injectOrder(reply, 3);
    expect(reply.style.order).toBe('3');
    expect(reply.style.order).not.toBe('');
  });

  it('setContainerFlex 注入纵向 flex + 原生 #expander-footer 置末尾，DOM 节点不动', () => {
    const { repliesHost, contents, replies, footer, viewMore } = makeContents();
    contents.style.display = 'block';
    viewMore.style.marginTop = '2px';
    const before = Array.from(contents.children);

    expect(getReplyContents(repliesHost)).toBe(contents);
    expect(setContainerFlex(contents)).toBe(true);
    expect(contents.style.display).toBe('flex');
    expect(contents.style.flexDirection).toBe('column');
    expect(contents.style.alignItems).toBe('stretch');
    // 反例守卫：只给后代 #view-more 写 order 不生效；flex 直接子元素 footer 必须置末尾。
    expect(footer.style.order).toBe(String(VIEW_MORE_ORDER));
    expect(getComputedStyle(footer).order).toBe(String(VIEW_MORE_ORDER));
    expect(viewMore.style.order).toBe(String(VIEW_MORE_ORDER));
    expect(contents.lastElementChild).toBe(footer);
    for (const reply of replies) expect(Number(reply.style.order || 0)).toBeLessThan(9999);

    // DOM 顺序 / 引用完全不变：只改样式，不移动 / 替换节点。
    expect(Array.from(contents.children)).toEqual(before);
    expect(contents.children[0]).toBe(replies[0]);
    expect(contents.children[3]).toBe(footer);
    expect(repliesHost.shadowRoot?.querySelectorAll('button')).toHaveLength(0);
  });

  it('setContainerFlex 幂等；restoreContainerFlex 精确还原 display / footer order / view-more style', () => {
    const { contents, footer, viewMore } = makeContents();
    contents.setAttribute('style', 'display:block;gap:3px;');
    footer.style.order = '2';
    viewMore.setAttribute('style', 'color:blue;');

    expect(setContainerFlex(contents)).toBe(true);
    expect(setContainerFlex(contents)).toBe(false);
    expect(contents.hasAttribute(PREV_CONTENTS_STYLE_ATTR)).toBe(true);
    expect(footer.hasAttribute(PREV_FOOTER_ORDER_ATTR)).toBe(true);
    expect(viewMore.hasAttribute(PREV_VIEW_MORE_STYLE_ATTR)).toBe(true);

    expect(restoreContainerFlex(contents)).toBe(true);
    expect(contents.getAttribute('style')).toBe('display:block;gap:3px;');
    expect(footer.style.order).toBe('2');
    expect(footer.hasAttribute(PREV_FOOTER_ORDER_ATTR)).toBe(false);
    expect(viewMore.getAttribute('style')).toBe('color:blue;');
    expect(contents.hasAttribute(PREV_CONTENTS_STYLE_ATTR)).toBe(false);
    expect(viewMore.hasAttribute(PREV_VIEW_MORE_STYLE_ATTR)).toBe(false);
    expect(restoreContainerFlex(contents)).toBe(false);
  });

  it('展开态无 #view-more（footer 被 pagination 替换）：footer 仍置末尾且可精确还原', () => {
    const { contents, footer } = makeContents();
    footer.replaceChildren(); // 模拟展开后 B站 把 #view-more 换成「共2页 1 2 下一页 收起」
    expect(contents.querySelector('#view-more')).toBeNull();

    expect(setContainerFlex(contents)).toBe(true);
    expect(getComputedStyle(footer).order).toBe(String(VIEW_MORE_ORDER));
    expect(contents.lastElementChild).toBe(footer);

    expect(restoreContainerFlex(contents)).toBe(true);
    expect(footer.style.order).toBe('');
    // 无 inline order 时浏览器 computed 默认值为 0（恢复原生，无 9999）。
    expect(getComputedStyle(footer).order).toBe('0');
  });

  it('未注入过时 removeInjectedTree 返回 false；setHidden 仍用 display:none 保留节点', () => {
    const { reply } = makeReply();
    expect(removeInjectedTree(reply)).toBe(false);
    setHidden(reply, true);
    expect(reply.style.display).toBe('none');
    expect(reply.isConnected).toBe(true);
    setHidden(reply, false);
    expect(reply.style.display).toBe('');
  });
});

describe('ADR 0051：removeInjectedTree 连带摘除上下文卡片', () => {
  it('关开关时卡片 / 样式 / 高亮一并精确摘除；未注入时仍幂等', () => {
    const { reply } = makeReply();
    const ctx = {
      parentId: '318559485057',
      state: 'external-parent' as const,
      source: 'parent-cache' as const,
      uname: '牧泠鸢',
      avatarUrl: 'http://i0.hdslb.com/a.jpg',
      excerpt: '摘要',
      sourcePage: 1,
      mentionOnly: false,
    };
    ensureInjectedTree(reply, 3);
    ensureContextCard(reply, ctx, () => {});
    highlightReply(reply);
    const shadow = reply.shadowRoot;
    expect(shadow?.querySelector(`.${CONTEXT_CLASS}`)).not.toBeNull();
    expect(shadow?.querySelector(`style[${CONTEXT_STYLE_ATTR}]`)).not.toBeNull();
    expect(reply.classList.contains(CONTEXT_HIGHLIGHT_CLASS)).toBe(true);

    expect(removeInjectedTree(reply)).toBe(true);
    expect(shadow?.querySelector(`.${CONTEXT_CLASS}`)).toBeNull();
    expect(shadow?.querySelector(`style[${CONTEXT_STYLE_ATTR}]`)).toBeNull();
    expect(reply.classList.contains(CONTEXT_HIGHLIGHT_CLASS)).toBe(false);
    expect(reply.style.marginLeft).toBe('');
    expect(removeInjectedTree(reply)).toBe(false);
  });
});

describe('主题自适应（线色唯一入口，只读不锁深色）', () => {
  it('浅色 #5C5F66 / 夜间 rgba(255,255,255,0.20)，显式 light skin 优先', () => {
    expect(isNightTheme()).toBe(false);
    // 字面量断言：常量被改回旧值时必须红，不能只和导入的常量自证。
    expect(resolveLineColor()).toBe('#5C5F66');
    expect(resolveLineColor()).toBe(LIGHT_LINE_COLOR);

    document.documentElement.classList.add('night-mode');
    expect(isNightTheme()).toBe(true);
    expect(resolveLineColor()).toBe(DARK_LINE_COLOR);
    document.documentElement.classList.remove('night-mode');

    document.body.setAttribute('data-theme', 'dark');
    expect(isNightTheme()).toBe(true);
    expect(resolveLineColor()).toBe(DARK_LINE_COLOR);
    document.body.removeAttribute('data-theme');

    document.cookie = 'theme_style=dark; path=/';
    localStorage.setItem('margin:skin', 'light');
    expect(isNightTheme()).toBe(false);
    expect(resolveLineColor()).toBe(LIGHT_LINE_COLOR);
    // 本模块只读主题：不写 class / cookie / storage。
    expect(document.documentElement.className).toBe('');
    expect(localStorage.getItem('margin:skin')).toBe('light');
  });

  it('反例守卫：旧高对比线色与过淡线色不得复活', () => {
    expect(resolveLineColor()).not.toBe('#D0D4DC');
    expect(resolveLineColor()).not.toBe('#C9CCD1');
  });
});
