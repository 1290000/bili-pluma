// @vitest-environment jsdom

/**
 * 观察器端到端单测（jsdom，尽力而为）。
 *
 * 构造伪 `bili-comments → bili-comment-thread-renderer → bili-comment-renderer →
 * bili-comment-action-buttons-renderer` 的 open shadow 树，评论元素上挂
 * `__data = { rpid, reply_control: { location: 'IP属地：四川' } }`：
 *   1. `data-pluma-comment-ip = '1'` → 安装后应注入属地；
 *   2. 置 `'0'` → 应移除；
 *   3. 重新置 `'1'` → 应恢复；
 *   4. `dispose()` → 摘干净，之后即使置 `'1'` 也不再注入。
 *
 * ⚠️ jsdom 不定义这些自定义元素，但 `createElement('bili-comments')` + `attachShadow`
 * 足以模拟组件树；`__data` 是普通属性，直接赋值即可。
 */

import { afterEach, describe, expect, it } from 'vitest';

import { installCommentIp } from '../../../src/content/comment-ip/observe';

const ATTR = 'data-pluma-comment-ip';

/** 让 MutationObserver（微任务）+ processComment 里的多个 await 全部落地 */
async function flush(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
}

interface BuiltTree {
  root: Element;
  comment: Element;
  ab: Element;
}

/** 造整棵评论组件树并挂到 document.body */
function buildCommentTree(location = 'IP属地：四川'): BuiltTree {
  const root = document.createElement('bili-comments');
  const rootShadow = root.attachShadow({ mode: 'open' });

  const thread = document.createElement('bili-comment-thread-renderer');
  const threadShadow = thread.attachShadow({ mode: 'open' });

  const comment = document.createElement('bili-comment-renderer');
  const commentShadow = comment.attachShadow({ mode: 'open' });
  // 评论实例上的完整 reply 对象（含 rpid 与 reply_control.location）
  (comment as unknown as { __data: unknown }).__data = {
    rpid: 322089390065,
    reply_control: { location },
  };

  const ab = document.createElement('bili-comment-action-buttons-renderer');
  const abShadow = ab.attachShadow({ mode: 'open' });
  const pubdate = document.createElement('div');
  pubdate.id = 'pubdate';
  pubdate.textContent = '2026-12-03 21:42';
  const like = document.createElement('div');
  like.id = 'like';
  abShadow.appendChild(pubdate);
  abShadow.appendChild(like);

  commentShadow.appendChild(ab);
  threadShadow.appendChild(comment);
  rootShadow.appendChild(thread);
  document.body.appendChild(root);

  return { root, comment, ab };
}

afterEach(() => {
  document.body.textContent = '';
  document.documentElement.removeAttribute(ATTR);
});

describe('installCommentIp —— 观察 + 注入 + 开关 + dispose', () => {
  it('开关=1 时安装后自动注入属地', async () => {
    const { ab } = buildCommentTree();
    document.documentElement.setAttribute(ATTR, '1');

    const dispose = installCommentIp();
    await flush();

    const span = ab.shadowRoot?.querySelector('.pluma-comment-ip');
    expect(span).not.toBeNull();
    expect(span?.textContent).toBe('四川');

    dispose();
  });

  it('置 0 → 移除；再置 1 → 恢复', async () => {
    const { ab } = buildCommentTree();
    document.documentElement.setAttribute(ATTR, '1');

    const dispose = installCommentIp();
    await flush();
    expect(ab.shadowRoot?.querySelector('.pluma-comment-ip')).not.toBeNull();

    // 关闭 → 移除
    document.documentElement.setAttribute(ATTR, '0');
    await flush();
    expect(ab.shadowRoot?.querySelector('.pluma-comment-ip')).toBeNull();

    // 重新打开 → 恢复（registry 保留，重新注入）
    document.documentElement.setAttribute(ATTR, '1');
    await flush();
    expect(ab.shadowRoot?.querySelector('.pluma-comment-ip')).not.toBeNull();

    dispose();
  });

  it('dispose 摘干净：之后即使置 1 也不再注入', async () => {
    const { ab } = buildCommentTree();
    document.documentElement.setAttribute(ATTR, '1');

    const dispose = installCommentIp();
    await flush();
    expect(ab.shadowRoot?.querySelector('.pluma-comment-ip')).not.toBeNull();

    dispose();
    expect(ab.shadowRoot?.querySelector('.pluma-comment-ip')).toBeNull();

    // 断开观察器后再抖动开关，不应有反应
    document.documentElement.setAttribute(ATTR, '0');
    await flush();
    document.documentElement.setAttribute(ATTR, '1');
    await flush();
    expect(ab.shadowRoot?.querySelector('.pluma-comment-ip')).toBeNull();
  });

  it('开关=0 时安装：不注入', async () => {
    const { ab } = buildCommentTree();
    document.documentElement.setAttribute(ATTR, '0');

    const dispose = installCommentIp();
    await flush();
    expect(ab.shadowRoot?.querySelector('.pluma-comment-ip')).toBeNull();

    dispose();
  });

  /**
   * ## QA 复核补的回归（2026-12-04）
   *
   * 开关**默认关**，用户唯一开启路径就是在已加载的评论页拨开它。
   * 旧实现只把"成功注入"的元素放进 registry，关闭态下 `processComment` 直接
   * return、元素不入册 → 开关 0→1 时 `applyEnabledState(true)` 遍历空的 registry、
   * **无处补插**。这条守住"已渲染完的评论在开启瞬间要补插"。
   */
  it('★★★ 关→开：已渲染完的评论要补插（QA 复核的功能缺口）', async () => {
    const { ab } = buildCommentTree();
    document.documentElement.setAttribute(ATTR, '0');

    const dispose = installCommentIp();
    await flush();
    // 关闭态：不插
    expect(ab.shadowRoot?.querySelector('.pluma-comment-ip')).toBeNull();

    // 拨开开关 → 必须补插（旧实现这里仍是 null）
    document.documentElement.setAttribute(ATTR, '1');
    await flush();
    const span = ab.shadowRoot?.querySelector('.pluma-comment-ip');
    expect(span, '关→开后没有补插 —— 用户开启后看不到任何变化').not.toBeNull();
    expect(span?.textContent).toBe('四川');

    dispose();
  });

  /**
   * ## 关闭瞬间的竞态残留（2026-12-04 QA 复核）
   *
   * `processComment` 里 `await updateComplete` 会让出事件循环，用户可能正好
   * 在这段 await 里把开关关掉。旧实现 await 之后不再判开关 → 会把 span 插上，
   * 又因为不在 registry 里而无人摘除。现在 await 后复查 `isEnabled()`。
   */
  it('★★★ 开启瞬间关掉：不留下不该显示的属地（竞态残留）', async () => {
    const { ab } = buildCommentTree();
    document.documentElement.setAttribute(ATTR, '1');

    const dispose = installCommentIp();
    // 同步立刻关掉（发生在 processComment 的 await 让出之后、注入之前）
    document.documentElement.setAttribute(ATTR, '0');
    await flush();

    expect(
      ab.shadowRoot?.querySelector('.pluma-comment-ip'),
      '开启瞬间关掉仍残留了属地 —— await 后没有复查开关',
    ).toBeNull();

    dispose();
  });

  it('缺 __data（拿不到 location）→ 静默不插、不抛错', async () => {
    const { comment, ab } = buildCommentTree();
    // 把 __data 换成一个不含 reply_control 的对象（模拟结构漂移 / 缺失）
    (comment as unknown as { __data: unknown }).__data = {};
    document.documentElement.setAttribute(ATTR, '1');

    const dispose = installCommentIp();
    await flush();
    expect(ab.shadowRoot?.querySelector('.pluma-comment-ip')).toBeNull();

    dispose();
  });

  /**
   * 楼中楼（`bili-comment-replies-renderer → bili-comment-reply-renderer`）也要注入。
   * 这两层各由一层定向观察器覆盖（thread 认 REPLIES、replies 认 REPLY）。
   */
  it('★ 楼中楼（replies→reply）也注入属地', async () => {
    const root = document.createElement('bili-comments');
    const rootShadow = root.attachShadow({ mode: 'open' });
    const thread = document.createElement('bili-comment-thread-renderer');
    const threadShadow = thread.attachShadow({ mode: 'open' });

    const ab = document.createElement('bili-comment-action-buttons-renderer');
    const abShadow = ab.attachShadow({ mode: 'open' });
    const pubdate = document.createElement('div');
    pubdate.id = 'pubdate';
    const like = document.createElement('div');
    like.id = 'like';
    abShadow.appendChild(pubdate);
    abShadow.appendChild(like);

    const reply = document.createElement('bili-comment-reply-renderer');
    const replyShadow = reply.attachShadow({ mode: 'open' });
    (reply as unknown as { __data: unknown }).__data = {
      rpid: 2,
      reply_control: { location: 'IP属地：江苏' },
    };
    replyShadow.appendChild(ab);

    const replies = document.createElement('bili-comment-replies-renderer');
    const repliesShadow = replies.attachShadow({ mode: 'open' });
    repliesShadow.appendChild(reply);
    threadShadow.appendChild(replies);
    rootShadow.appendChild(thread);
    document.body.appendChild(root);
    document.documentElement.setAttribute(ATTR, '1');

    const dispose = installCommentIp();
    await flush();
    expect(
      ab.shadowRoot?.querySelector('.pluma-comment-ip')?.textContent,
      '楼中楼的属地没有注入',
    ).toBe('江苏');

    dispose();
  });

  /**
   * SPA 换视频 / 换集：旧 `bili-comments` 移除、新根重建后，新评论区仍要生效。
   */
  it('★ SPA 换根：新评论区仍生效', async () => {
    const first = buildCommentTree('IP属地：四川');
    document.documentElement.setAttribute(ATTR, '1');

    const dispose = installCommentIp();
    await flush();
    expect(first.ab.shadowRoot?.querySelector('.pluma-comment-ip')?.textContent).toBe('四川');

    // 模拟换视频：旧根脱离文档、新根重建
    first.root.remove();
    const second = buildCommentTree('IP属地：广东');
    await flush();
    expect(
      second.ab.shadowRoot?.querySelector('.pluma-comment-ip')?.textContent,
      'SPA 换根后新评论区没有注入',
    ).toBe('广东');

    dispose();
  });
});
