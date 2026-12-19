// @vitest-environment jsdom

/**
 * `src/content/comment-tree/overlay.ts` 单测（jsdom + 手工 stub 几何）。
 *
 * 覆盖：
 * - path 生成纯函数（spine 一条连续线；elbow 终点=头像左缘−4）；
 * - R3 反例守卫：**root 边不画**、**分叉父 spine 不越子树**、**单子父短肘线**、
 *   **d3 肘线恢复**、横向段 <6px 不画、低对比度 1px；
 * - ensure 幂等 / 自愈 / 插在 `#expander-contents` 之前 / `pointer-events:none`；
 * - clear/dispose 还原 `#expander` 原始 position；ResizeObserver + window.resize 挂摘。
 *
 * jsdom 不布局：所有 `getBoundingClientRect()` 都手工 stub，几何是可复算的数字。
 * 约定：调用方 `observe.ts` 已先注入 `style.order`，这里的坐标即 DFS 树序的几何。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  buildConnectorPlan,
  type ConnectorPlan,
  type SubReplyThreadLink,
} from '../../../src/content/comment-tree/core';
import { resolveLineColor } from '../../../src/content/comment-tree/inject-dom';
import {
  AVATAR_GAP,
  DARK_LINE_COLOR,
  ELBOW_TAIL_MIN,
  LIGHT_LINE_COLOR,
} from '../../../src/content/comment-tree/layout';
import {
  buildBranchElbowPath,
  buildCollinearPath,
  buildElbowPath,
  buildSpinePath,
  COLLINEAR_CLASS,
  ELBOW_CLASS,
  OVERLAY_CLASS,
  OVERLAY_CONTAINER_ATTR,
  OVERLAY_MARK_ATTR,
  OverlayRenderer,
} from '../../../src/content/comment-tree/overlay';

/** 造一个 DOMRect（jsdom 里没有真实布局） */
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

interface Position {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface Fixture {
  replies: HTMLElement;
  expander: HTMLElement;
  contents: HTMLElement;
  renderer: OverlayRenderer;
  plan: ConnectorPlan;
  positions: Map<string, Position>;
}

/**
 * 造一个 replies shadow：#expander > #expander-contents > reply*。
 *
 * @param specs 每项 `[rpid, left, top, parentId]`，父 id 用 '900' 表示虚拟 root
 */
function makeFixture(
  specs: Array<[string, number, number, string]>,
  extraLinks: SubReplyThreadLink[] = [],
  avatarSize = 40,
): Fixture {
  const replies = document.createElement('bili-comment-replies-renderer');
  const shadow = replies.attachShadow({ mode: 'open' });
  const expander = document.createElement('div');
  expander.id = 'expander';
  const contents = document.createElement('div');
  contents.id = 'expander-contents';
  expander.appendChild(contents);
  shadow.appendChild(expander);
  document.body.appendChild(replies);
  expander.getBoundingClientRect = () => rect(0, 0, 800, 1000);

  const positions = new Map<string, Position>();
  const byId = new Map<string, Element>();
  const links: SubReplyThreadLink[] = [];
  for (const [id, left, top, parentId] of specs) {
    const reply = document.createElement('bili-comment-reply-renderer');
    const replyShadow = reply.attachShadow({ mode: 'open' });
    const link = document.createElement('a');
    link.id = 'user-avatar';
    const img = document.createElement('img');
    link.appendChild(img);
    replyShadow.appendChild(link);
    positions.set(id, { left, top, width: avatarSize, height: avatarSize });
    img.getBoundingClientRect = () => {
      const pos = positions.get(id) ?? { left: 0, top: 0, width: 40, height: 40 };
      return rect(pos.left, pos.top, pos.width, pos.height);
    };
    contents.appendChild(reply);
    byId.set(id, reply);
    links.push({ replyId: id, parentId });
  }
  links.push(...extraLinks);

  const plan = buildConnectorPlan('900', links, new Set(specs.map((spec) => spec[0])));
  const renderer = new OverlayRenderer(shadow, (id) => byId.get(id) ?? null);
  return { replies, expander, contents, renderer, plan, positions };
}

/**
 * 分叉夹具：900 → 101 → [102, 103]。
 * 101 头像 left=100/top=100 → cx=120, bottom=140；
 * 102 left=160/top=300 → ax=159, cy=320（R4 BEND_OFFSET=0）；
 * 103 left=220/top=500 → ax=219, cy=520。
 * 预期 spine 1 条：`M 120 142 L 120 520`；fork 肘线 2 条从分支点起笔。
 */
function forkFixture(): Fixture {
  return makeFixture([
    ['101', 100, 100, '900'],
    ['102', 160, 300, '101'],
    ['103', 220, 500, '101'],
  ]);
}

/** 深层夹具：101 → [102,103]；102 → [104,105]（d3 的肘线在 R3 必须画） */
function deepFixture(): Fixture {
  return makeFixture([
    ['101', 100, 100, '900'],
    ['102', 160, 300, '101'],
    ['103', 220, 500, '101'],
    ['104', 280, 700, '102'],
    ['105', 340, 900, '102'],
  ]);
}

/** 单子夹具：101 → 102 → 103（分叉父 0 个，靠短肘线表达父子） */
function singleFixture(): Fixture {
  return makeFixture([
    ['101', 100, 100, '900'],
    ['102', 160, 300, '101'],
    ['103', 220, 500, '102'],
  ]);
}

/** 末子有子：101 → [102, 103]，103 → [104, 105]，且 103 的正文更长 */
function lastChildNestedFixture(): Fixture {
  return makeFixture(
    [
      ['101', 100, 100, '900'],
      ['102', 124, 200, '101'],
      ['103', 124, 500, '101'],
      ['104', 148, 620, '103'],
      ['105', 148, 760, '103'],
    ],
    [],
    24,
  );
}

/** 两个分叉父：101 → [102, 103]，104 → [105, 106]，各自子树连续 */
function multiBranchFixture(): Fixture {
  return makeFixture(
    [
      ['101', 100, 100, '900'],
      ['102', 124, 220, '101'],
      ['103', 124, 360, '101'],
      ['104', 100, 500, '900'],
      ['105', 124, 620, '104'],
      ['106', 124, 760, '104'],
    ],
    [],
    24,
  );
}

/** 视觉缩进封顶后的长单链：d1..d3 有肘线，d4..d6 同列靠 continuation */
function collinearChainFixture(): Fixture {
  return makeFixture(
    [
      ['d1', 100, 100, '900'],
      ['d2', 124, 180, 'd1'],
      ['d3', 148, 300, 'd2'],
      ['d4', 172, 420, 'd3'],
      ['d5', 172, 560, 'd4'],
      ['d6', 172, 700, 'd5'],
    ],
    [],
    24,
  );
}

/** 中间父未渲染（跨页）+ 唯一可见孙：plan 里是 a→c 的真实可见边 */
function hiddenParentSingleFixture(): Fixture {
  return makeFixture(
    [
      ['a', 100, 100, '900'],
      ['c', 124, 260, 'm'],
    ],
    [
      { replyId: 'm', parentId: 'a' },
      { replyId: 'hidden-sibling', parentId: 'a' },
    ],
    24,
  );
}

function spineDs(f: Fixture): string[] {
  return Array.from(f.expander.querySelectorAll(`.${OVERLAY_CLASS}-spine`)).map(
    (el) => el.getAttribute('d') ?? '',
  );
}

function elbowDs(f: Fixture): string[] {
  return Array.from(f.expander.querySelectorAll(`.${OVERLAY_CLASS}-elbow`)).map(
    (el) => el.getAttribute('d') ?? '',
  );
}

function collinearDs(f: Fixture): string[] {
  return Array.from(f.expander.querySelectorAll(`.${COLLINEAR_CLASS}`)).map(
    (el) => el.getAttribute('d') ?? '',
  );
}

afterEach(() => {
  document.body.replaceChildren();
  document.documentElement.className = '';
  document.body.className = '';
  document.documentElement.removeAttribute('data-theme');
  document.body.removeAttribute('data-theme');
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe('纯 path 生成', () => {
  it('spine 是一条连续竖线 M x y0 L x y1', () => {
    expect(buildSpinePath(120, 142, 520)).toBe('M 120 142 L 120 520');
  });

  it('单子肘线从父头像下方起笔，圆角后精确落在子头像左缘−4', () => {
    expect(buildElbowPath(40, -58, 120, 99, 9)).toBe('M 40 -58 L 40 111 Q 40 120 49 120 L 99 120');
    expect(99).toBe(100 - AVATAR_GAP);
  });

  it('同列 continuation 是一条从父头像底中心到子头像中心轴的竖线', () => {
    expect(buildCollinearPath(184, 446, 572)).toBe('M 184 446 L 184 572');
  });

  it('R4 分叉肘线从 spine 分支点起笔，不再重复画竖段，且保留水平尾段', () => {
    // run=8 时半径最多 5（8−ELBOW_TAIL_MIN），出弯点 45 → 终点 96，尾段 51px。
    const d = buildBranchElbowPath(40, 120, 96, 5);
    expect(d).toBe('M 40 115 Q 40 120 45 120 L 96 120');
    expect(d).not.toContain('L 40 -58');
    expect(96 - (40 + 5)).toBeGreaterThanOrEqual(ELBOW_TAIL_MIN);
  });
});

describe('ensure —— 幂等 / 自愈 / 位置 / 层级', () => {
  it('首次创建 svg 并插在 #expander-contents 之前；二次调用幂等', () => {
    const f = forkFixture();
    expect(f.renderer.ensure(f.replies)).toBe(true);
    expect(f.renderer.ensure(f.replies)).toBe(false);
    const svgs = f.expander.querySelectorAll(`svg[${OVERLAY_MARK_ATTR}]`);
    expect(svgs).toHaveLength(1);
    expect(svgs[0]?.classList.contains(OVERLAY_CLASS)).toBe(true);
    expect(f.expander.firstElementChild).toBe(svgs[0]);
    expect(svgs[0]?.nextElementSibling).toBe(f.contents);
    expect((svgs[0] as SVGElement).style.pointerEvents).toBe('none');
    expect(f.expander.style.position).toBe('relative');
    expect(f.expander.getAttribute(OVERLAY_CONTAINER_ATTR)).toBe('1');
  });

  it('B站 重渲染冲掉 svg 但标记还在时自愈重建（不留双份）', () => {
    const f = forkFixture();
    f.renderer.ensure(f.replies);
    f.expander.querySelector('svg')?.remove();
    expect(f.renderer.ensure(f.replies)).toBe(true);
    expect(f.expander.querySelectorAll(`svg[${OVERLAY_MARK_ATTR}]`)).toHaveLength(1);
  });

  it('clear/dispose 还原 #expander 原始 position 字符串（不是粗暴清空）', () => {
    const f = forkFixture();
    f.expander.style.position = 'static';
    f.renderer.ensure(f.replies);
    expect(f.expander.style.position).toBe('relative');
    f.renderer.clear();
    expect(f.expander.style.position).toBe('static');
    expect(f.expander.querySelector('svg')).toBeNull();
    expect(f.expander.hasAttribute(OVERLAY_CONTAINER_ATTR)).toBe(false);
    expect(f.renderer.clear()).toBeUndefined(); // 幂等
  });
});

describe('update —— R3 树序连线渲染', () => {
  it('分叉父画 spine；root 边不画；fork 肘线从分支点起笔且同源', () => {
    const f = forkFixture();
    f.renderer.ensure(f.replies);
    f.renderer.update(f.plan);

    expect(spineDs(f)).toEqual(['M 120 142 L 120 520']);
    expect(elbowDs(f)).toEqual([
      'M 120 311 Q 120 320 129 320 L 159 320',
      'M 120 511 Q 120 520 129 520 L 219 520',
    ]);
    // 反例守卫①：root spine 从主评论头像负 y 贯穿（旧值 M 40 -58 …）不得出现。
    expect(spineDs(f).some((d) => d.includes('-'))).toBe(false);
    // 反例守卫②：root→101 肘线（ax=96, cy=120）不画。
    expect(elbowDs(f)).toHaveLength(2);
    expect(elbowDs(f).some((d) => d.endsWith('L 96 120'))).toBe(false);
    // 反例守卫③：fork 肘线不再从 spine origin 重复画竖段。
    for (const d of elbowDs(f)) expect(d).not.toContain('M 120 142');
  });

  it('反例守卫④：spine 不越过子树末行栅栏（子树区间外没有无关线）', () => {
    const f = forkFixture();
    f.renderer.ensure(f.replies);
    // 人为把栅栏移到 102（末子 103 之前），spine 必须被 clamp 到 102 的中心轴。
    const first = f.plan.spines[0];
    if (first === undefined) throw new Error('spine missing');
    f.plan.spines[0] = { ...first, subtreeLastRowId: '102', lastChildId: '102' };
    f.renderer.update(f.plan);
    expect(spineDs(f)).toEqual(['M 120 142 L 120 320']);
    expect(elbowDs(f)[1]).toContain('Q 120 320'); // 末子的肘线也被同一栅栏 clamp
  });

  it('反例守卫⑤：单子父短肘线仍自带竖段（R2 会把 3 条边全砍掉）', () => {
    const f = singleFixture();
    f.renderer.ensure(f.replies);
    f.renderer.update(f.plan);
    expect(spineDs(f)).toEqual([]); // 全单子链，无分叉 → 无 spine
    expect(elbowDs(f)).toEqual([
      'M 120 142 L 120 311 Q 120 320 129 320 L 159 320',
      'M 180 342 L 180 511 Q 180 520 189 520 L 219 520',
    ]);
  });

  it('ADR 0051 反例守卫：子端为跨页展示状态时，即使混入 rect 也绝不画肘线', () => {
    const f = makeFixture([
      ['101', 100, 100, '900'],
      ['102', 160, 300, '101'],
    ]);
    f.renderer.ensure(f.replies);
    f.renderer.update(f.plan);
    // 基线：正常状态下 101→102 的单子 short elbow 必须画（不回退已满意的树）。
    expect(elbowDs(f)).toHaveLength(1);

    const child = f.plan.visibleRows.find((row) => row.replyId === '102');
    if (child === undefined) throw new Error('child row missing');
    for (const state of ['external-parent', 'missing-parent'] as const) {
      child.displayState = state;
      f.renderer.update(f.plan);
      expect(elbowDs(f)).toEqual([]);
      expect(spineDs(f)).toEqual([]);
    }
  });

  it('跨页父无 DOM 锚点：跨页节点在本页的子树每级照常连线，不画跨页线', () => {
    const f = makeFixture(
      [
        ['A', 100, 100, 'P'], // P 在第 1 页，本页没有 DOM 节点
        ['c1', 160, 300, 'A'],
        ['c2', 220, 500, 'A'],
      ],
      [{ replyId: 'P', parentId: '900' }],
    );
    f.renderer.ensure(f.replies);
    f.renderer.update(f.plan);

    expect(spineDs(f)).toEqual(['M 120 142 L 120 520']);
    expect(elbowDs(f)).toHaveLength(2);
    expect(elbowDs(f)[0]).toContain('L 159 320');
    expect(elbowDs(f)[1]).toContain('L 219 520');
    // 反例：P 没有头像可量，任何指向它的悬空 elbow / spine 都不允许出现。
    expect(elbowDs(f).some((d) => d.endsWith('L 96 120'))).toBe(false);
    expect(spineDs(f).some((d) => d.includes('M '))).toBe(true);
  });

  it('反例守卫：子头像中心高于父 spine 起点时不画悬空分支线', () => {
    const f = makeFixture([
      ['101', 100, 100, '900'],
      ['102', 160, 80, '101'], // 横向段足够，但子反而更靠上：cy=100 < y0=142
    ]);
    f.renderer.ensure(f.replies);
    f.renderer.update(f.plan);
    expect(elbowDs(f)).toEqual([]);
  });

  it('反例守卫⑦：真机 24px 缩进 → 8px 肘线必须画（R2 阈值 12 会砍掉）', () => {
    const f = singleFixture();
    // 真机头像直径约 24px：24(step) − 12(radius) − 4(GAP) = 8px 横向段。
    const a = f.positions.get('101');
    const b = f.positions.get('102');
    const c = f.positions.get('103');
    if (a === undefined || b === undefined || c === undefined) throw new Error('position missing');
    a.width = b.width = c.width = 24;
    a.left = 100;
    b.left = 121;
    c.left = 145;

    f.renderer.ensure(f.replies);
    f.renderer.update(f.plan);
    expect(spineDs(f)).toEqual([]);
    expect(elbowDs(f)).toHaveLength(2);
    // 8px 横向段只给 5px 圆角，落点与尾段都按实测值。
    expect(elbowDs(f)[0]).toContain('L 120 320');
    expect(elbowDs(f)[0]).toContain('Q 112 320 117 320');
  });

  it('反例守卫⑥：d3 肘线恢复且分叉线不再重复 spine 竖段（R2 的 DEEP_NO_ELBOW_DEPTH=3 会砍掉）', () => {
    const f = deepFixture();
    f.renderer.ensure(f.replies);
    f.renderer.update(f.plan);

    expect(spineDs(f)).toEqual(['M 120 142 L 120 520', 'M 180 342 L 180 920']);
    expect(elbowDs(f)).toHaveLength(4); // 101→102/103 + 102→104/105
    expect(elbowDs(f).some((d) => d.endsWith('L 279 720'))).toBe(true);
    expect(elbowDs(f).some((d) => d.endsWith('L 339 920'))).toBe(true);
    expect(elbowDs(f).every((d) => !d.includes('M 120 142') && !d.includes('M 180 342'))).toBe(
      true,
    );
  });

  it('反例守卫⑥：横向段 <6px 的退化肘线不画；恢复后重画回来', () => {
    const f = forkFixture();
    f.renderer.ensure(f.replies);
    f.renderer.update(f.plan);
    expect(elbowDs(f)).toHaveLength(2);

    // 102 头像左缘移到 124 → ax=123，run=3 < 6，退化肘线不画。
    const pos = f.positions.get('102');
    if (pos === undefined) throw new Error('position missing');
    pos.left = 124;
    f.renderer.update(f.plan);
    expect(elbowDs(f)).toHaveLength(1);
    expect(elbowDs(f)[0]).toContain('L 219 520');

    pos.left = 160;
    f.renderer.update(f.plan);
    expect(elbowDs(f)).toHaveLength(2);
  });

  it('线色低对比度、线宽 1px（切主题下一轮重画换色）', () => {
    const f = forkFixture();
    f.renderer.ensure(f.replies);
    f.renderer.update(f.plan);
    const paths = f.expander.querySelectorAll(`svg.${OVERLAY_CLASS} path`);
    expect(paths).toHaveLength(3);
    for (const path of paths) {
      expect(path.getAttribute('stroke')).toBe(LIGHT_LINE_COLOR);
      expect(path.getAttribute('stroke')).toBe(resolveLineColor());
      expect(path.getAttribute('stroke-width')).toBe('1');
      // R7：肘线起点用平接头，避免圆线帽在 spine 拐点突出；spine 仍圆头。
      const isElbow = path.classList.contains(ELBOW_CLASS);
      expect(path.getAttribute('stroke-linecap')).toBe(isElbow ? 'butt' : 'round');
    }

    document.documentElement.classList.add('night-mode');
    f.renderer.update(f.plan);
    for (const path of f.expander.querySelectorAll(`svg.${OVERLAY_CLASS} path`)) {
      expect(path.getAttribute('stroke')).toBe(DARK_LINE_COLOR);
    }
  });

  it('量不到头像几何时不画悬空线（静默降级）', () => {
    const f = forkFixture();
    f.renderer.ensure(f.replies);
    const pos = f.positions.get('102');
    if (pos === undefined) throw new Error('position missing');
    pos.width = 0; // 模拟布局未稳：measureRect 的 guard 必须跳过这条头像
    f.renderer.update(f.plan);
    // spine 的末子 103 仍可量 → 竖线保留；102 的肘线跳过，103 的肘线照画。
    expect(spineDs(f)).toEqual(['M 120 142 L 120 520']);
    expect(elbowDs(f)).toHaveLength(1);
    expect(elbowDs(f)[0]).toContain('L 219 520');

    pos.width = 40;
    f.renderer.update(f.plan);
    expect(elbowDs(f)).toHaveLength(2);
  });

  it('未 ensure 时 update 自愈重建 svg 并正常画线', () => {
    const f = forkFixture();
    f.renderer.update(f.plan);
    expect(f.expander.querySelectorAll(`svg[${OVERLAY_MARK_ATTR}]`)).toHaveLength(1);
    expect(spineDs(f)).toHaveLength(1);
    expect(elbowDs(f)).toHaveLength(2);
  });
});

describe('R6 —— 连接计划与实测几何同源', () => {
  it('末子有子：父 spine 到末子中心轴止，末子自己的 spine 从其头像底继续', () => {
    const f = lastChildNestedFixture();
    f.renderer.ensure(f.replies);
    f.renderer.update(f.plan);

    expect(spineDs(f)).toEqual(['M 112 126 L 112 512', 'M 136 526 L 136 772']);
    expect(elbowDs(f)).toHaveLength(4);
    // 末端两级的肘线仍落在子头像中心轴，不因末子有后代而提前截断或越界。
    expect(elbowDs(f)[3]).toContain('L 147 772');
    expect(collinearDs(f)).toEqual([]);
  });

  it('多分支多子：两条独立 spine 只覆盖各自子树，无跨分支串线', () => {
    const f = multiBranchFixture();
    f.renderer.ensure(f.replies);
    f.renderer.update(f.plan);

    expect(spineDs(f)).toEqual(['M 112 126 L 112 372', 'M 112 526 L 112 772']);
    expect(elbowDs(f)).toHaveLength(4);
    expect(elbowDs(f).some((d) => d.includes('L 123 372'))).toBe(true);
    expect(elbowDs(f).some((d) => d.includes('L 123 772'))).toBe(true);
    // 反例守卫：任何线都不许从第一支跨到第二支（旧 root / 全局 spine 会红）。
    expect(spineDs(f).some((d) => d.includes('772') && d.includes('126'))).toBe(false);
  });

  it('反例守卫⑧：跨页中间父只剩一个可见孙时，短肘线必须画出来', () => {
    const f = hiddenParentSingleFixture();
    f.renderer.ensure(f.replies);
    f.renderer.update(f.plan);

    // 旧实现读 topology 的 node.childIds（= [m, hidden-sibling]），可见渲染子为 0 → 断线。
    expect(elbowDs(f)).toEqual(['M 112 126 L 112 264 Q 112 272 120 272 L 123 272']);
    expect(spineDs(f)).toEqual([]);
    expect(collinearDs(f)).toEqual([]);
  });

  it('反例守卫⑨：末子处于跨页展示态时，spine 收到最后一条画得出来的子边，不留悬空线头', () => {
    const f = makeFixture([
      ['101', 100, 100, '900'],
      ['102', 160, 300, '101'],
      ['103', 160, 500, '101'],
    ]);
    const last = f.plan.visibleRows.find((row) => row.replyId === '103');
    if (last === undefined) throw new Error('last child missing');
    last.displayState = 'external-parent';

    f.renderer.ensure(f.replies);
    f.renderer.update(f.plan);

    // 旧实现按 plan.spines.lastChildId=103 画到 520，但 103 的肘线被跳过 → 悬空。
    expect(spineDs(f)).toEqual(['M 120 142 L 120 320']);
    expect(elbowDs(f)).toEqual(['M 120 311 Q 120 320 129 320 L 159 320']);
  });

  it('反例守卫⑩：视觉缩进封顶后的同列父子用 continuation 保持树连续，不靠加缩进', () => {
    const f = collinearChainFixture();
    f.renderer.ensure(f.replies);
    f.renderer.update(f.plan);

    expect(spineDs(f)).toEqual([]);
    expect(elbowDs(f)).toHaveLength(3);
    // 若删掉同列降级，d4→d5 / d5→d6 两条真实边会整段消失。
    expect(collinearDs(f)).toEqual(['M 184 446 L 184 572', 'M 184 586 L 184 712']);
    // 同列降级不是新缩进：所有头像左缘仍按 24/48/72/72/72/72 排布。
    expect(f.positions.get('d5')?.left).toBe(172);
    expect(f.positions.get('d6')?.left).toBe(172);
  });

  it('内容高度变化 / 图片加载后按实测重画，滚动不改变容器内坐标', () => {
    const f = forkFixture();
    f.renderer.ensure(f.replies);
    f.renderer.update(f.plan);
    expect(spineDs(f)).toEqual(['M 120 142 L 120 520']);

    const pos = f.positions.get('103');
    if (pos === undefined) throw new Error('position missing');
    pos.top = 700; // 末子正文变高，头像整体下移
    f.renderer.update(f.plan);
    expect(spineDs(f)).toEqual(['M 120 142 L 120 720']);
    expect(elbowDs(f)[1]).toContain('L 219 720');

    // 滚动只改视口映射，不改相对 #expander 的坐标：不重画也应保持同一条 path。
    const afterResize = spineDs(f);
    window.dispatchEvent(new Event('scroll'));
    expect(spineDs(f)).toEqual(afterResize);
    pos.top = 500;
    f.renderer.update(f.plan);
    expect(spineDs(f)).toEqual(['M 120 142 L 120 520']);
  });

  it('无子但有后续兄弟：叶子不发出任何线，兄弟只共享父 spine', () => {
    const f = makeFixture(
      [
        ['a', 100, 100, '900'],
        ['leaf1', 124, 220, 'a'],
        ['leaf2', 124, 360, 'a'],
      ],
      [],
      24,
    );
    f.renderer.ensure(f.replies);
    f.renderer.update(f.plan);

    expect(spineDs(f)).toEqual(['M 112 126 L 112 372']);
    expect(elbowDs(f)).toHaveLength(2);
    expect(elbowDs(f).every((d) => d.startsWith('M 112 '))).toBe(true);
    expect(collinearDs(f)).toEqual([]);
  });
});

describe('observeResize —— rAF 由调用方合并，这里只挂监听', () => {
  it('挂 ResizeObserver 到 #expander 与 #expander-contents + window.resize；dispose 摘除', () => {
    const observe = vi.fn();
    const disconnect = vi.fn();
    class FakeResizeObserver {
      observe = observe;
      disconnect = disconnect;
    }
    vi.stubGlobal('ResizeObserver', FakeResizeObserver);

    const f = forkFixture();
    f.renderer.ensure(f.replies);
    const onResize = vi.fn();
    f.renderer.observeResize(onResize);
    expect(observe).toHaveBeenCalledTimes(2);
    expect(observe.mock.calls[0]?.[0]).toBe(f.expander);
    expect(observe.mock.calls[1]?.[0]).toBe(f.contents);

    window.dispatchEvent(new Event('resize'));
    expect(onResize).toHaveBeenCalledTimes(1);

    f.renderer.dispose();
    expect(disconnect).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new Event('resize'));
    expect(onResize).toHaveBeenCalledTimes(1); // 摘除后不再响应
  });
});
