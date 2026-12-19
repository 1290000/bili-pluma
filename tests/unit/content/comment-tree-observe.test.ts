// @vitest-environment jsdom

/**
 * 观察器端到端单测（jsdom，手工 stub 几何）。
 *
 * 构造 `bili-comments → thread → bili-comment-replies-renderer → N 条 reply` 的 open shadow 树：
 * replies shadow 里是 `div#expander > div#expander-contents > reply* / #view-more`。
 *
 * R3 A+ 方案覆盖：
 * 1. 默认关不注入；开 → 容器 flex + 行 order/缩进 + 单个 SVG 覆盖层；关 / dispose →
 *    全摘并**精确还原** order / flex / position；再开 → 恢复；
 * 2. **DOM 顺序不变、视觉序变 DFS 树序**（style.order），父子子树在视觉上连续；
 * 3. 只读 GET 的完整层级 → depth3 视觉缩进 72px、`#body` 固定 8px；
 * 4. root 无 spine、单子父靠短肘线、分叉父 spine 只在自身子树内；
 * 5. **扩展注入按钮数 = 0**，扩展绝不 click 原生 `#view-more`；
 * 6. window.resize + ResizeObserver → rAF 合并重测重画（相对坐标，不监听 scroll）；
 * 7. 新增 reply → 观察器接管并重算 DFS order / 连线。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';

import { TREE_CLASS, TREE_MARK_ATTR } from '../../../src/content/comment-tree/inject-dom';
import { installCommentTree } from '../../../src/content/comment-tree/observe';
import { OVERLAY_CLASS, OVERLAY_CONTAINER_ATTR } from '../../../src/content/comment-tree/overlay';

const ATTR = 'data-pluma-comment-tree';

/** 让 MutationObserver 微任务 + reflowGroup 的 await 全部落地 */
async function flush(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function rect(left: number, top: number, width: number, height: number): DOMRect {
  return {
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
    toJSON: () => ({}),
  } as DOMRect;
}

/** rpid → 相对 #expander 的头像左上角 */
const AVATAR_POSITIONS = new Map<number, [number, number]>([
  [1, [100, 100]],
  [2, [160, 280]],
  [3, [220, 460]],
  [4, [280, 640]],
]);

interface Built {
  root: Element;
  thread: HTMLElement;
  repliesRenderer: HTMLElement;
  expander: HTMLElement;
  contents: HTMLElement;
  replies: HTMLElement[];
  byId: Map<number, HTMLElement>;
  offsets: Map<number, number>;
  mainAvatar: HTMLElement;
  /** B站 原生分页/收起栏：flex 的直接子元素，真正参与 order 排序 */
  footer: HTMLElement;
  viewMore: HTMLElement;
  /** B站 原生分页按钮（ADR 0051「查看原评论」点击目标） */
  pagination: HTMLElement;
}

/** 造一棵完整 DOM 链；reply 的 `__data` 默认 parent===root（浅层） */
function buildTree(rpids: number[] = [1, 2], parents?: ReadonlyMap<number, number>): Built {
  const root = document.createElement('bili-comments');
  const rootShadow = root.attachShadow({ mode: 'open' });
  const thread = document.createElement('bili-comment-thread-renderer');
  const threadShadow = thread.attachShadow({ mode: 'open' });

  const main = document.createElement('bili-comment-renderer');
  const mainShadow = main.attachShadow({ mode: 'open' });
  const mainLink = document.createElement('a');
  mainLink.id = 'user-avatar';
  const mainAvatar = document.createElement('img');
  mainLink.appendChild(mainAvatar);
  mainShadow.appendChild(mainLink);
  // 主评论头像在 expander 之上；R3 仍不画 root 边，留着当反例探针。
  mainAvatar.getBoundingClientRect = () => rect(40, -100, 40, 40);

  const repliesRenderer = document.createElement('bili-comment-replies-renderer');
  const repliesShadow = repliesRenderer.attachShadow({ mode: 'open' });
  const expander = document.createElement('div');
  expander.id = 'expander';
  const contents = document.createElement('div');
  contents.id = 'expander-contents';
  expander.appendChild(contents);
  repliesShadow.appendChild(expander);
  expander.getBoundingClientRect = () => rect(0, 0, 800, 1200);

  const footer = document.createElement('div');
  footer.id = 'expander-footer';
  const viewMore = document.createElement('div');
  viewMore.id = 'view-more';
  footer.appendChild(viewMore);
  contents.appendChild(footer);

  const offsets = new Map<number, number>();
  const byId = new Map<number, HTMLElement>();
  const replies = rpids.map((rpid) => {
    const reply = document.createElement('bili-comment-reply-renderer');
    const shadow = reply.attachShadow({ mode: 'open' });
    const body = document.createElement('div');
    body.id = 'body';
    const replyFooter = document.createElement('div');
    replyFooter.id = 'footer';
    const avatarLink = document.createElement('a');
    avatarLink.id = 'user-avatar';
    const avatar = document.createElement('img');
    avatarLink.appendChild(avatar);
    body.appendChild(avatarLink);
    shadow.appendChild(body);
    shadow.appendChild(replyFooter);
    (reply as unknown as { __data: unknown }).__data = {
      rpid,
      root: 100,
      parent: parents?.get(rpid) ?? 100,
    };
    const pos = AVATAR_POSITIONS.get(rpid) ?? [100, 100];
    avatar.getBoundingClientRect = () => rect(pos[0], pos[1] + (offsets.get(rpid) ?? 0), 40, 40);
    byId.set(rpid, reply);
    // 插到 #expander-footer 之前，模拟 B站 时间序平铺。
    contents.insertBefore(reply, footer);
    return reply;
  });

  const pagination = document.createElement('div');
  pagination.id = 'pagination';
  for (const idx of [0, 1]) {
    const button = document.createElement('bili-text-button');
    button.setAttribute('data-idx', String(idx));
    pagination.appendChild(button);
  }

  threadShadow.appendChild(main);
  threadShadow.appendChild(repliesRenderer);
  threadShadow.appendChild(pagination);
  rootShadow.appendChild(thread);
  document.body.appendChild(root);

  return {
    root,
    thread,
    repliesRenderer,
    expander,
    contents,
    replies,
    byId,
    offsets,
    mainAvatar,
    footer,
    viewMore,
    pagination,
  };
}

/** 造一个额外 reply 并挂进容器（动态补渲染模拟） */
function appendReply(built: Built, rpid: number, parent: number): HTMLElement {
  const reply = document.createElement('bili-comment-reply-renderer');
  const shadow = reply.attachShadow({ mode: 'open' });
  const body = document.createElement('div');
  body.id = 'body';
  const footer = document.createElement('div');
  footer.id = 'footer';
  const link = document.createElement('a');
  link.id = 'user-avatar';
  const img = document.createElement('img');
  link.appendChild(img);
  body.appendChild(link);
  shadow.appendChild(body);
  shadow.appendChild(footer);
  (reply as unknown as { __data: unknown }).__data = { rpid, root: 100, parent };
  const pos = AVATAR_POSITIONS.get(rpid) ?? [100, 100];
  img.getBoundingClientRect = () => rect(pos[0], pos[1], 40, 40);
  built.contents.insertBefore(reply, built.footer);
  built.replies.push(reply);
  built.byId.set(rpid, reply);
  return reply;
}

function injectedCount(replies: HTMLElement[]): number {
  return replies.filter((el) => el.getAttribute(TREE_MARK_ATTR) === '1').length;
}

/**
 * 扩展注入的**旧版**交互按钮（A 方案恒为 0；B站 原生按钮是自定义元素，不算）。
 *
 * ADR 0051 新增的「查看原评论」按钮属独立类族，单列计数，不混进这条
 * 不回退断言——否则跨页场景会把旧版"零按钮"守卫冲掉。
 */
function injectedButtonCount(replies: HTMLElement[]): number {
  return replies.reduce((sum, reply) => {
    const shadow = reply.shadowRoot;
    if (shadow === null) return sum;
    return (
      sum +
      Array.from(shadow.querySelectorAll('button')).filter(
        (el) => !el.classList.contains('pluma-comment-tree-context-jump'),
      ).length +
      shadow.querySelectorAll(`.${TREE_CLASS}-chevron`).length
    );
  }, 0);
}

/** 本轮所有上下文卡片（含 missing 单行） */
function contextCards(built: Built): HTMLElement[] {
  return built.replies
    .flatMap((reply) =>
      Array.from(reply.shadowRoot?.querySelectorAll('.pluma-comment-tree-context') ?? []),
    )
    .filter((el): el is HTMLElement => el instanceof HTMLElement);
}

function svgOf(built: Built): SVGSVGElement | null {
  const node = built.expander.querySelector(`svg.${OVERLAY_CLASS}`);
  return node instanceof SVGSVGElement ? node : null;
}

/** 覆盖层里的 spine / elbow path（按 class 精确取） */
/** 解析 path 里沿同一 x 的竖直线段（Q 的终点不算竖线），用于几何断言 */
function verticalAxisSegments(d: string): Array<{ x: number; y0: number; y1: number }> {
  const token =
    /([MLQ])\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)(?:\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?))?/g;
  let currentX = 0;
  let currentY = 0;
  const spans: Array<{ x: number; y0: number; y1: number }> = [];
  let match: RegExpExecArray | null;
  while ((match = token.exec(d)) !== null) {
    const command = match[1];
    const x = Number(match[2] ?? '0');
    const y = Number(match[3] ?? '0');
    if (command === 'M') {
      currentX = x;
      currentY = y;
    } else if (command === 'L') {
      if (currentX === x) {
        spans.push({ x: currentX, y0: Math.min(currentY, y), y1: Math.max(currentY, y) });
      }
      currentX = x;
      currentY = y;
    } else {
      currentX = Number(match[4] ?? '0');
      currentY = Number(match[5] ?? '0');
    }
  }
  return spans;
}

function spineDs(built: Built): string[] {
  return Array.from(built.expander.querySelectorAll(`.${OVERLAY_CLASS}-spine`)).map(
    (el) => el.getAttribute('d') ?? '',
  );
}

function elbowDs(built: Built): string[] {
  return Array.from(built.expander.querySelectorAll(`.${OVERLAY_CLASS}-elbow`)).map(
    (el) => el.getAttribute('d') ?? '',
  );
}

/** 造一个 stub GET：返回给定父子链 */
function stubGet(links: Array<[number, number]>, rootId = 100): ReturnType<typeof vi.fn> {
  const spy = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({
      code: 0,
      data: {
        replies: links.map(([rpid, parent]) => ({ rpid, root: rootId, parent })),
      },
    }),
  });
  vi.stubGlobal('fetch', spy);
  return spy;
}

/**
 * 带 member/content 的 GET stub（ADR 0051：父信息来自同一次只读 GET）。
 * 每条：[rpid, parent, uname|null, message|null]
 */
function stubGetDetailed(
  rows: Array<[number, number, string | null, string | null]>,
  rootId = 100,
): ReturnType<typeof vi.fn> {
  const spy = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({
      code: 0,
      data: {
        replies: rows.map(([rpid, parent, uname, message]) => ({
          rpid,
          root: rootId,
          parent,
          member: uname === null ? {} : { uname, avatar: 'http://i0.hdslb.com/bfs/face/a.jpg' },
          content: message === null ? {} : { message },
        })),
      },
    }),
  });
  vi.stubGlobal('fetch', spy);
  return spy;
}

/** 常见分叉层级：root → 1 → [2,3]，另有 root → 4 */
const FORK_LINKS: Array<[number, number]> = [
  [1, 100],
  [2, 1],
  [3, 1],
  [4, 100],
];

afterEach(() => {
  document.documentElement.removeAttribute(ATTR);
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('installCommentTree —— 开关镜像驱动建树 / 摘除', () => {
  it('默认关：不注入、不建覆盖层、无扩展按钮', async () => {
    document.documentElement.setAttribute(ATTR, '0');
    const built = buildTree();
    const dispose = installCommentTree();
    await flush();
    expect(injectedCount(built.replies)).toBe(0);
    expect(injectedButtonCount(built.replies)).toBe(0);
    expect(built.replies.every((r) => r.style.order === '')).toBe(true);
    expect(built.contents.style.display).toBe('');
    expect(built.footer.style.order).toBe('');
    expect(svgOf(built)).toBeNull();
    dispose();
  });

  it('开 → DFS order + 容器 flex + 缩进 + 单个覆盖层；关 → 全摘还原；再开 → 恢复', async () => {
    document.documentElement.setAttribute(ATTR, '1');
    const built = buildTree();
    built.expander.style.position = 'static';
    built.contents.style.display = 'block';
    built.viewMore.style.marginTop = '3px';
    const domOrder = Array.from(built.contents.children);
    const dispose = installCommentTree();
    await flush();

    expect(injectedCount(built.replies)).toBe(2);
    expect(injectedButtonCount(built.replies)).toBe(0);
    expect(built.byId.get(1)?.style.order).toBe('0');
    expect(built.byId.get(2)?.style.order).toBe('1');
    expect(built.contents.style.display).toBe('flex');
    expect(built.contents.style.flexDirection).toBe('column');
    // 真机回归守卫：footer（不是它的后代 #view-more）才是 flex 直接子元素，必须排末尾。
    expect(built.footer.style.order).toBe('9999');
    expect(getComputedStyle(built.footer).order).toBe('9999');
    expect(built.contents.lastElementChild).toBe(built.footer);
    expect(built.viewMore.style.order).toBe('9999');
    // CSS order 只改视觉序：DOM 节点顺序 / 引用一个都没变。
    expect(Array.from(built.contents.children)).toEqual(domOrder);

    const svg = svgOf(built);
    expect(svg).not.toBeNull();
    expect(built.expander.querySelectorAll(`svg.${OVERLAY_CLASS}`)).toHaveLength(1);
    expect(built.expander.firstElementChild).toBe(svg);
    expect(built.expander.getAttribute(OVERLAY_CONTAINER_ATTR)).toBe('1');
    expect(built.expander.style.position).toBe('relative');
    // 反例守卫：浅层链接全部挂在 root 下 → root spine / root 肘线一律不画。
    expect(spineDs(built)).toEqual([]);
    expect(elbowDs(built)).toEqual([]);

    document.documentElement.setAttribute(ATTR, '0');
    await flush();
    expect(injectedCount(built.replies)).toBe(0);
    expect(built.byId.get(1)?.style.order).toBe('');
    expect(built.byId.get(2)?.style.order).toBe('');
    expect(built.contents.getAttribute('style')).toBe('display: block;');
    expect(built.contents.style.display).toBe('block');
    expect(built.footer.style.order).toBe('');
    expect(built.viewMore.getAttribute('style')).toBe('margin-top: 3px;');
    expect(svgOf(built)).toBeNull();
    expect(built.expander.style.position).toBe('static');
    expect(built.expander.hasAttribute(OVERLAY_CONTAINER_ATTR)).toBe(false);

    document.documentElement.setAttribute(ATTR, '1');
    await flush();
    expect(injectedCount(built.replies)).toBe(2);
    expect(built.byId.get(1)?.style.order).toBe('0');
    expect(built.contents.style.display).toBe('flex');
    expect(built.footer.style.order).toBe('9999');
    expect(spineDs(built)).toEqual([]);
    dispose();
  });

  it('dispose 后摘干净，再拨开也不复活', async () => {
    document.documentElement.setAttribute(ATTR, '1');
    const built = buildTree();
    const dispose = installCommentTree();
    await flush();
    expect(svgOf(built)).not.toBeNull();

    dispose();
    await flush();
    expect(injectedCount(built.replies)).toBe(0);
    expect(built.byId.get(1)?.style.order).toBe('');
    expect(built.contents.style.display).toBe('');
    expect(built.footer.style.order).toBe('');
    expect(svgOf(built)).toBeNull();

    document.documentElement.setAttribute(ATTR, '1');
    await flush();
    expect(injectedCount(built.replies)).toBe(0);
    expect(svgOf(built)).toBeNull();
  });

  it('只读 GET 一次：depth3 视觉缩进 72px、#body 固定 8px；单子链靠短肘线', async () => {
    const fetchSpy = stubGet([
      [1, 100],
      [2, 1],
      [3, 2],
    ]);
    document.documentElement.setAttribute(ATTR, '1');
    const built = buildTree([1, 2, 3]);
    (built.root as unknown as { __data: unknown }).__data = { oid: 888 };
    const dispose = installCommentTree();
    await flush();

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(String(fetchSpy.mock.calls[0]?.[0])).toContain('oid=888&type=1&root=100&pn=1&ps=50');
    // 反例守卫：R2 封顶 48px；R3 是 24/48/72，走 margin-left（left 恒空）。
    expect(built.byId.get(1)?.style.marginLeft).toBe('24px');
    expect(built.byId.get(2)?.style.marginLeft).toBe('48px');
    expect(built.byId.get(3)?.style.marginLeft).toBe('72px');
    for (const rpid of [1, 2, 3]) expect(built.byId.get(rpid)?.style.left).toBe('');
    for (const rpid of [1, 2, 3]) {
      const body = built.byId.get(rpid)?.shadowRoot?.querySelector('#body');
      expect(body instanceof HTMLElement ? body.style.paddingRight : '').toBe('8px');
    }
    // 1→2→3 全是单子链：没有分叉父 → 0 spine，但有 2 条短肘线。
    expect(spineDs(built)).toEqual([]);
    expect(elbowDs(built)).toHaveLength(2);
    expect(elbowDs(built)[0]).toContain('L 156 300');
    expect(elbowDs(built)[1]).toContain('L 216 480');
    expect(injectedButtonCount(built.replies)).toBe(0);
    dispose();
  });
});

describe('installCommentTree —— 树序 / 减线渲染 / 原生交互 / 动态重排', () => {
  it('视觉序 = DFS 树序，DOM 顺序不变（时间序 → 树序的核心断言）', async () => {
    document.documentElement.setAttribute(ATTR, '1');
    // DOM 时间序：1,4,2,3；真实树：1→2→3，4 是另一支 → DFS：1,2,3,4。
    const built = buildTree(
      [1, 4, 2, 3],
      new Map([
        [2, 1],
        [3, 2],
      ]),
    );
    const domOrder = Array.from(built.contents.children);
    const dispose = installCommentTree();
    await flush();

    expect(built.byId.get(1)?.style.order).toBe('0');
    expect(built.byId.get(2)?.style.order).toBe('1');
    expect(built.byId.get(3)?.style.order).toBe('2');
    expect(built.byId.get(4)?.style.order).toBe('3');
    expect(Array.from(built.contents.children)).toEqual(domOrder);
    // 单子链靠短肘线表达；分支 4 不接任何线（root 边不画）。
    expect(spineDs(built)).toEqual([]);
    expect(elbowDs(built)).toHaveLength(2);
    expect(injectedButtonCount(built.replies)).toBe(0);
    dispose();
  });

  it('只有分叉父画 spine；root 与单子父不建 spine，按钮数恒为 0', async () => {
    stubGet(FORK_LINKS);
    document.documentElement.setAttribute(ATTR, '1');
    const built = buildTree([1, 2, 3, 4]);
    (built.root as unknown as { __data: unknown }).__data = { oid: 777 };
    const dispose = installCommentTree();
    await flush();

    // 1 号是唯一分叉父：cx=120, y0=140+2；末子 3 号头像中心=460+20=480（R4 BEND_OFFSET=0）。
    expect(spineDs(built)).toEqual(['M 120 142 L 120 471']);
    // 反例守卫：旧 root spine 从主评论 -58 起、到 rpid4 的 651 止。
    expect(spineDs(built).some((d) => d.includes('-'))).toBe(false);
    expect(elbowDs(built)).toHaveLength(2); // 1→2、1→3；root→1/root→4 不画
    expect(injectedButtonCount(built.replies)).toBe(0);
    dispose();
  });

  it('所有已渲染回复恒可见：旧折叠残留的 display:none 会被清掉', async () => {
    stubGet(FORK_LINKS);
    document.documentElement.setAttribute(ATTR, '1');
    const built = buildTree([1, 2, 3, 4]);
    (built.root as unknown as { __data: unknown }).__data = { oid: 777 };
    built.byId.get(2)?.style.setProperty('display', 'none');
    const dispose = installCommentTree();
    await flush();
    for (const reply of built.replies) expect(reply.style.display).toBe('');
    expect(spineDs(built)).toEqual(['M 120 142 L 120 471']);
    dispose();
  });

  it('扩展绝不 click 原生 #view-more；用户自己点也不会长出扩展按钮', async () => {
    document.documentElement.setAttribute(ATTR, '1');
    const built = buildTree();
    const textButton = document.createElement('bili-text-button');
    built.viewMore.appendChild(textButton);
    const onClick = vi.fn();
    textButton.addEventListener('click', onClick);

    const dispose = installCommentTree();
    await flush();
    // 反例守卫：旧实现在展开分支时会伪造 click，这里必须为 0。
    expect(onClick).toHaveBeenCalledTimes(0);
    expect(built.footer.style.order).toBe('9999');
    expect(built.viewMore.style.order).toBe('9999');

    textButton.click(); // 用户操作，扩展不拦
    await flush();
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(injectedButtonCount(built.replies)).toBe(0);
    dispose();
  });

  it('窗口 resize / ResizeObserver → rAF 合并后重测重画（不监听 scroll）', async () => {
    const observe = vi.fn();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe = observe;
        disconnect = vi.fn();
      },
    );
    const raf = vi.fn((cb: FrameRequestCallback) => {
      cb(0);
      return 1;
    });
    vi.stubGlobal('requestAnimationFrame', raf);

    stubGet(FORK_LINKS);
    document.documentElement.setAttribute(ATTR, '1');
    const built = buildTree([1, 2, 3, 4]);
    (built.root as unknown as { __data: unknown }).__data = { oid: 777 };
    const dispose = installCommentTree();
    await flush();
    // R4：除 #expander + #expander-contents 外，每条 #body 也纳入 ResizeObserver，
    // 图片 / 表情导致单行高度变化时同样触发重测。
    expect(observe).toHaveBeenCalledTimes(6);
    expect(spineDs(built)).toEqual(['M 120 142 L 120 471']);

    // rpid3 头像整体下移 60px → 末子中心轴 540。
    built.offsets.set(3, 60);
    window.dispatchEvent(new Event('resize'));
    await flush();
    expect(raf).toHaveBeenCalled();
    expect(spineDs(built)).toEqual(['M 120 142 L 120 531']);
    // 相对坐标方案：滚动不改变几何，既不监听也不需要重画。
    expect(raf).toHaveBeenCalledTimes(1);
    dispose();
  });

  it('新增 reply 由观察器接管：重算 DFS order，补到两个子后立即出现 spine', async () => {
    document.documentElement.setAttribute(ATTR, '1');
    const built = buildTree([1, 2], new Map([[2, 1]]));
    const dispose = installCommentTree();
    await flush();
    expect(spineDs(built)).toEqual([]); // 只有 1 个子 → 不画 spine
    expect(built.byId.get(2)?.style.order).toBe('1');

    appendReply(built, 3, 1);
    await flush();
    expect(injectedCount(built.replies)).toBe(3);
    expect(built.byId.get(3)?.style.order).toBe('2');
    expect(spineDs(built)).toEqual(['M 120 142 L 120 471']);
    expect(injectedButtonCount(built.replies)).toBe(0);
    dispose();
  });

  it('GET 只覆盖首屏：第 3 页已渲染 reply 由 DOM 身份补齐，不漏缩进 / order / 连线', async () => {
    const fetchSpy = stubGet([
      [1, 100],
      [2, 1],
    ]);
    document.documentElement.setAttribute(ATTR, '1');
    const built = buildTree(
      [1, 2, 3, 4],
      new Map([
        [2, 1],
        [3, 2],
        [4, 2],
      ]),
    );
    (built.root as unknown as { __data: unknown }).__data = { oid: 777 };
    const dispose = installCommentTree();
    await flush();

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    // 3/4 不在 GET 的 2 条里，但当前页 DOM 已渲染 → 必须照常注入。
    expect(injectedCount(built.replies)).toBe(4);
    expect(built.byId.get(3)?.style.marginLeft).toBe('72px');
    expect(built.byId.get(3)?.style.order).toBe('2');
    expect(built.byId.get(4)?.style.order).toBe('3');
    expect(spineDs(built)).toEqual(['M 180 322 L 180 651']);
    expect(elbowDs(built)).toHaveLength(3);
    // 第 3 页补齐的分支：spine 一条连续竖线覆盖中间分叉 cy=480，只在末子收笔于
    // cy_last-r_last=660-9=651，不穿末子圆角；全程无回程 Q 括号。
    const d = spineDs(built)[0] ?? '';
    const spans = verticalAxisSegments(d);
    expect(spans).toEqual([{ x: 180, y0: 322, y1: 651 }]);
    // 中间分叉 cy=480 的窗口 [471,480] 被连续 spine 正常穿过（"中间的可以"）。
    expect(spans.some((s) => s.x === 180 && s.y0 <= 471 && s.y1 >= 480)).toBe(true);
    // 末子 cy=660 的窗口 [651,660] 内没有竖线（"末尾不能穿角"）。
    expect(spans.some((s) => s.x === 180 && s.y0 < 660 && s.y1 > 651)).toBe(false);
    expect(d).not.toMatch(/[QCA]/);
    dispose();
  });
});

describe('ADR 0051 —— 跨分页父节点上下文', () => {
  const PARENT = 318559485057;
  const CHILD = 318579086193;

  /** 第 2 页只有子，父在第 1 页（GET 已带回父信息） */
  function crossPageTree(): Built {
    const built = buildTree([1, CHILD], new Map([[CHILD, PARENT]]));
    (built.root as unknown as { __data: unknown }).__data = { oid: 888 };
    return built;
  }

  function crossPageGet(): ReturnType<typeof vi.fn> {
    return stubGetDetailed([
      [1, 100, null, null],
      [210983142784, 100, null, null],
      [PARENT, 210983142784, '牧泠鸢', '网页端支持但是要显示器支持windows也要打开hdr，然后就有了'],
      [CHILD, PARENT, null, '回复 @牧泠鸢 :确实，现在新电脑支持HDR[笑哭]'],
    ]);
  }

  it('父不在本页 → 轻量卡片 external-parent；parentId / depth / 树不变、无跨页 elbow', async () => {
    const fetchSpy = crossPageGet();
    document.documentElement.setAttribute(ATTR, '1');
    const built = crossPageTree();
    const dispose = installCommentTree();
    await flush();

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const cards = contextCards(built);
    expect(cards).toHaveLength(1);
    expect(cards[0]?.getAttribute('data-pluma-ctx-state')).toBe('external-parent');
    expect(cards[0]?.getAttribute('data-pluma-ctx-parent')).toBe(String(PARENT));
    expect(cards[0]?.getAttribute('data-pluma-ctx-page')).toBe('1');
    expect(cards[0]?.textContent).toContain('@牧泠鸢');
    expect(cards[0]?.textContent).toContain('来自第 1 页');
    expect(cards[0]?.querySelector('.pluma-comment-tree-context-jump')?.textContent).toContain(
      '回复 @牧泠鸢',
    );
    expect(cards[0]?.querySelector('.pluma-comment-tree-context-jump')).not.toBeNull();
    // 卡片不是 #expander-contents 的 flex item；卡片节点与 #body 同属 reply shadow。
    expect(built.contents.querySelector('.pluma-comment-tree-context')).toBeNull();
    expect(built.byId.get(CHILD)?.shadowRoot?.querySelector('#body')?.previousElementSibling).toBe(
      cards[0],
    );

    // 不回退：真实 parentId / depth 原样；但跨页父不参与缩进，layoutDepth=1 → 24px。
    expect((built.byId.get(CHILD) as unknown as { __data: { parent: number } }).__data.parent).toBe(
      PARENT,
    );
    expect(built.byId.get(CHILD)?.style.marginLeft).toBe('24px');
    expect(built.byId.get(CHILD)?.style.getPropertyValue('--pluma-tree-depth')).toBe('1');
    expect(built.byId.get(CHILD)?.style.getPropertyValue('--pluma-tree-source-depth')).toBe('3');
    // 父无 DOM 节点 → overlay 拿不到 rect → 不画跨页肘线；也没有全局竖线。
    expect(elbowDs(built)).toEqual([]);
    expect(spineDs(built)).toEqual([]);
    expect(injectedButtonCount(built.replies)).toBe(0); // 旧版零按钮守卫不回退
    dispose();
  });

  it('GET 失败 / 无父信息 + 正文有 @ → missing-parent 单行，无按钮无线', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    document.documentElement.setAttribute(ATTR, '1');
    const built = crossPageTree();
    const dispose = installCommentTree();
    await flush();

    const cards = contextCards(built);
    expect(cards).toHaveLength(1);
    expect(cards[0]?.getAttribute('data-pluma-ctx-state')).toBe('missing-parent');
    expect(cards[0]?.textContent).toBe('未知回复对象');
    expect(cards[0]?.querySelector('button')).toBeNull();
    expect(elbowDs(built)).toEqual([]);
    expect(spineDs(built)).toEqual([]);
    // GET 失败后仍按 DOM 浅层建树，评论正常渲染。
    expect(injectedCount(built.replies)).toBe(2);
    dispose();
  });

  it('「查看原评论」点原生分页 → 父节点出现后 scrollIntoView + 1.5s 高亮', async () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    crossPageGet();
    document.documentElement.setAttribute(ATTR, '1');
    const built = crossPageTree();
    const dispose = installCommentTree();
    await flush();

    const jump = contextCards(built)[0]?.querySelector('.pluma-comment-tree-context-jump');
    expect(jump).not.toBeNull();
    const page0 = built.pagination.querySelector('bili-text-button[data-idx="0"]');
    expect(page0).not.toBeNull();
    const onPageClick = vi.fn();
    page0?.addEventListener('click', () => {
      onPageClick();
      // 模拟 B站 切页后父节点补渲染。
      appendReply(built, PARENT, 210983142784);
    });

    (jump as HTMLElement).dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
    await flush();
    await new Promise<void>((resolve) => setTimeout(resolve, 80));

    expect(onPageClick).toHaveBeenCalledTimes(1);
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'center' });
    const parentEl = built.byId.get(PARENT);
    expect(parentEl?.classList.contains('pluma-comment-tree-highlight')).toBe(true);
    // 分页切换不改 parentId。
    expect((built.byId.get(CHILD) as unknown as { __data: { parent: number } }).__data.parent).toBe(
      PARENT,
    );
    dispose();
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  });

  it('找不到页码按钮 → 轻提示且不强行跳转、不改展开态', async () => {
    crossPageGet();
    document.documentElement.setAttribute(ATTR, '1');
    const built = crossPageTree();
    built.pagination.remove(); // 模拟没有分页控件 / 页码按钮
    const dispose = installCommentTree();
    await flush();

    const card = contextCards(built)[0] as HTMLElement;
    const before = built.byId.get(CHILD)?.style.display;
    card
      .querySelector('.pluma-comment-tree-context-jump')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
    await flush();
    expect(card.textContent).toContain('原评论位于第 1 页，请在分页中查看');
    expect(built.byId.get(CHILD)?.style.display).toBe(before);
    expect(contextCards(built)).toHaveLength(1);
    dispose();
  });

  it('跨页父不在本页：跨页节点与同层回复同缩进；其本页两个子共享 spine', async () => {
    stubGetDetailed([
      [1, 100, null, null],
      [PARENT, 100, '苳香Wizard', '第 1 页的父'],
      [2, 1, null, '回复 @苳香Wizard :A'],
      [3, 1, null, '回复 @苳香Wizard :B'],
    ]);
    document.documentElement.setAttribute(ATTR, '1');
    // 本页只有 1（父跨页）/ 2 / 3（1 的两个直接子）。
    const built = buildTree(
      [1, 2, 3],
      new Map([
        [1, PARENT],
        [2, 1],
        [3, 1],
      ]),
    );
    const dispose = installCommentTree();
    await flush();

    expect(built.byId.get(1)?.style.marginLeft).toBe('24px');
    expect(built.byId.get(2)?.style.marginLeft).toBe('48px');
    expect(built.byId.get(3)?.style.marginLeft).toBe('48px');
    expect(elbowDs(built)).toHaveLength(2);
    expect(elbowDs(built)[0]).toContain('L 156 300');
    expect(elbowDs(built)[1]).toContain('L 216 480');
    expect(spineDs(built)).toEqual(['M 120 142 L 120 471']);
    // 跨页父没有 DOM 锚点 → context 行保留，但不画到 PARENT 的线。
    expect(contextCards(built)).toHaveLength(1);
    expect(elbowDs(built).some((d) => d.endsWith('L 96 120'))).toBe(false);
    dispose();
  });

  it('分页切出父节点后重算：子回复缩进 24→48px，context 行消失并补上肘线', async () => {
    crossPageGet();
    document.documentElement.setAttribute(ATTR, '1');
    const built = crossPageTree();
    const dispose = installCommentTree();
    await flush();
    expect(built.byId.get(CHILD)?.style.marginLeft).toBe('24px');
    expect(contextCards(built)).toHaveLength(1);

    // 模拟 B站原生分页切到第 1 页：父节点补渲染进同一 replies 容器。
    const parentEl = appendReply(built, PARENT, 210983142784);
    const parentAvatar = parentEl.shadowRoot?.querySelector('a#user-avatar > img');
    const childAvatar = built.byId.get(CHILD)?.shadowRoot?.querySelector('a#user-avatar > img');
    if (parentAvatar instanceof HTMLElement) {
      parentAvatar.getBoundingClientRect = () => rect(40, 100, 40, 40);
    }
    if (childAvatar instanceof HTMLElement) {
      childAvatar.getBoundingClientRect = () => rect(100, 300, 40, 40);
    }
    await flush();

    expect(built.byId.get(CHILD)?.style.marginLeft).toBe('48px');
    expect(built.byId.get(CHILD)?.style.getPropertyValue('--pluma-tree-depth')).toBe('2');
    // 子回复自己的 context 行消失；父自己跨页的 context 行另算，不计在这里。
    expect(
      built.byId.get(CHILD)?.shadowRoot?.querySelector('.pluma-comment-tree-context'),
    ).toBeNull();
    expect(contextCards(built)).toHaveLength(1);
    expect(elbowDs(built)).toHaveLength(1);
    expect(elbowDs(built)[0]).toContain('L 96 320');
    // 真实 parentId 一字不改。
    expect((built.byId.get(CHILD) as unknown as { __data: { parent: number } }).__data.parent).toBe(
      PARENT,
    );
    dispose();
  });

  it('关→开重置父缓存并重建卡片；关时精确摘除（可整段回滚）', async () => {
    const fetchSpy = crossPageGet();
    document.documentElement.setAttribute(ATTR, '1');
    const built = crossPageTree();
    const dispose = installCommentTree();
    await flush();
    expect(contextCards(built)).toHaveLength(1);

    document.documentElement.setAttribute(ATTR, '0');
    await flush();
    expect(contextCards(built)).toHaveLength(0);
    expect(built.byId.get(CHILD)?.style.order).toBe('');

    document.documentElement.setAttribute(ATTR, '1');
    await flush();
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(contextCards(built)).toHaveLength(1);
    dispose();
  });
});
