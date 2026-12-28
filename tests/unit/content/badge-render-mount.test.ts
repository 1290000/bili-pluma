// @vitest-environment jsdom

/**
 * `renderBadge()` 的挂载点健壮性（2026-10-31）
 *
 * ## 为什么需要这个文件
 *
 * 真机报错（1.0.1，ep341217）：
 *
 * ```
 * Uncaught (in promise) TypeError: Cannot read properties of null (reading 'appendChild')
 *   at extensions://…/content-scripts/content.js (y):1:2817
 * ```
 *
 * 根因：content script 是 `runAt: 'document_start'`，而角标是**事件驱动**绘制的
 * （收到 `tracks` / `hdr` 消息就画）。那几条消息可能在 `<body>` 解析出来**之前**到达，
 * 此时 `document.body === null` → `appendChild` 抛错。
 *
 * ## 这个文件守什么
 *
 * | 场景 | 期望 |
 * | --- | --- |
 * | body 存在 | 挂到 body（常规路径，视觉与原来一致） |
 * | **body 为 null** | **不抛错**，改挂 `documentElement` |
 * | 重复调用 | 幂等，不出现第二个角标 |
 *
 * ⚠️ **反例验证**：把 `document.body ?? document.documentElement`
 * 改回 `document.body`，第 2 条必红。
 *
 * ⚠️ 这个文件之前**不存在** —— `badge.ts` 的 DOM 渲染路径一直没有单测，
 * 所以那个 TypeError 是"真机才发现"的。这次补上。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  removeBadge,
  renderBadge,
  resetBadgeCache,
  updateBadgePosition,
} from '../../../src/content/isolated/badge';

/** 最小可用输入：只要 `visible` 为 true 就会走 render 路径 */
function input(overrides: Record<string, unknown> = {}) {
  return {
    proxying: true,
    playingHeight: 1080,
    videoFamily: '',
    audioFamily: '',
    frameRate: 60,
    ...overrides,
  } as Parameters<typeof renderBadge>[1];
}

const TOKENS = ':root { --pluma-fg: #fff; }';

/**
 * 角标宿主的 id（与 badge.ts 的 HOST_ID 一致）
 */
const HOST_ID = 'pluma-badge-host';

/**
 * ⚠️ `badge.ts` 有**模块级缓存** `lastPaintedHeight`，而 `removeBadge()` **故意不清它**
 * （见该函数注释：清了会让角标在 SPA 切换时闪回「已接管」）。
 *
 * 后果：同一个文件里连续跑多个用例时，前一个用例留下的高度会影响后一个 ——
 * 这正是我第一版测试 3 条全红的原因（不是被测代码的缺陷，是测试没隔离状态）。
 *
 * 所以每个用例开始前都要**显式重置**：`resetBadgeCache()` 是唯一会清它的公开函数
 * （它语义上是"彻底离开视频页时才调"，在这里借用来做测试隔离是恰当的）。
 */
beforeEach(() => {
  resetBadgeCache();
  document.getElementById(HOST_ID)?.remove();
  expect(document.body).not.toBeNull();
});

/**
 * 在"没有 body"的状态下执行一段代码（模拟 `document_start`）。
 *
 * ## ⚠️ 还原必须删**实例上的自有属性**（2026-10-31 踩过）
 *
 * 第一版在 `document` 实例上 `defineProperty('body', …)`，还原时却去恢复
 * `Document.prototype` 的描述符 —— 实例自有属性优先级更高，**原型恢复对它无效**，
 * 于是 `document.body` 一直是 `null`，污染了同文件后续所有用例（3 条无辜变红）。
 *
 * 正确做法：`delete (document as any).body`，让原型上的 getter 重新生效。
 */
function withoutBody(fn: () => void): void {
  const ownDescriptor = Object.getOwnPropertyDescriptor(document, 'body');

  Object.defineProperty(document, 'body', {
    configurable: true,
    get: () => null,
  });

  try {
    expect(document.body).toBeNull();
    fn();
  } finally {
    // 删掉实例自有属性，原型上的原始 getter 自然恢复
    Reflect.deleteProperty(document as unknown as Record<string, unknown>, 'body');
    // 万一原本实例上就有 body 自有属性（理论上不会），恢复它
    if (ownDescriptor) Object.defineProperty(document, 'body', ownDescriptor);
  }
}

describe('renderBadge 挂载点', () => {
  it('body 存在时挂到 body', () => {
    renderBadge(TOKENS, input());
    const host = document.getElementById(HOST_ID);
    expect(host).not.toBeNull();
    expect(host?.parentElement).toBe(document.body);
  });

  it('★ body 为 null 时不抛错，改挂 documentElement', () => {
    /**
     * 模拟 `document_start`：真实浏览器里那时 `<html>` 已有、`<body>` 未解析，
     * 所以 `document.body === null`，而 `document.body.appendChild` 会抛 TypeError。
     *
     * 反例：把 badge.ts 的 `document.body ?? document.documentElement` 改回
     * `document.body` → 本条必红。
     */
    withoutBody(() => {
      expect(() => {
        renderBadge(TOKENS, input());
      }).not.toThrow();

      const host = document.getElementById(HOST_ID);
      expect(host).not.toBeNull();
      expect(host?.parentElement).toBe(document.documentElement);
    });

    // 还原确认：后续用例必须能正常拿到 body
    expect(document.body).not.toBeNull();
  });

  it('重复调用是幂等的，不出现第二个角标', () => {
    renderBadge(TOKENS, input());
    renderBadge(TOKENS, input({ playingHeight: 2160 }));
    expect(document.querySelectorAll(`#${HOST_ID}`).length).toBe(1);
  });

  /**
   * ## ⚠️ 本条的口径反转了（2026-11-27，ADR 0046 §四）
   *
   * 旧断言：「`proxying: false` + 高度 0 → 移除已有角标」。
   *
   * 现在角标是「本页画质指示器」：未接管时**只要确实观测到高度就照常显示**
   * （只是圆点转中性色）。所以"不显示"的唯一成因变成
   * **从未观测到任何高度** —— 那才是真正没东西可说的一态。
   */
  it('未接管 + 从未观测到高度 → 不创建角标', () => {
    // `beforeEach` 已经 `resetBadgeCache()`，所以 lastPaintedHeight 是 0
    renderBadge(TOKENS, input({ proxying: false, playingHeight: 0 }));
    expect(document.getElementById(HOST_ID)).toBeNull();
  });

  it('★★ 接管中 → 关掉总开关后角标**仍在**（改成未接管态，不整块消失）', () => {
    /**
     * 真机场景：视频在播（1080p）时把总开关关掉。旧实现会整块摘掉角标 ——
     * 而用户此刻仍然在看 1080P，那正是他打开角标想知道的事。
     *
     * 第二种 `renderBadge` 传 `playingHeight: 0` 是模拟"切画质瞬间读到 0"，
     * 此时靠 `lastPaintedHeight` 保住已知事实（与原来那条"不闪回"的纪律同源）。
     */
    renderBadge(TOKENS, input());
    expect(document.getElementById(HOST_ID)).not.toBeNull();

    renderBadge(TOKENS, input({ proxying: false, playingHeight: 0 }));
    expect(
      document.getElementById(HOST_ID),
      '未接管时角标整块消失了 —— 它现在报的是本页画质，不该跟着开关走',
    ).not.toBeNull();
  });

  it('removeBadge 能摘掉挂在 documentElement 上的角标', () => {
    /**
     * 为什么单独测：`removeBadge()` 用 `getElementById`，与挂载点无关 ——
     * 但如果哪天有人把移除逻辑改成 `document.body.removeChild(...)`，
     * "body 为 null 时挂到 html"这条路径就摘不掉了（角标永久残留）。
     * 这条断言把那个可能性锁死。
     */
    withoutBody(() => {
      renderBadge(TOKENS, input());
    });

    expect(document.getElementById(HOST_ID)).not.toBeNull();
    removeBadge();
    expect(document.getElementById(HOST_ID)).toBeNull();
  });

  it('图片查看器打开时角标降到查看器暗幕之下，关闭后恢复（ADR 0079）', async () => {
    renderBadge(TOKENS, input());
    const host = document.getElementById(HOST_ID);
    expect(host?.style.zIndex).toBe('2147483000');

    const viewer = document.createElement('div');
    viewer.className = 'pswp pswp--open';
    viewer.style.zIndex = '100000';
    document.body.appendChild(viewer);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(host?.style.zIndex).toBe('99999');
    expect(host?.dataset.plumaViewer).toBe('open');

    viewer.remove();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(host?.style.zIndex).toBe('2147483000');
    expect(host?.dataset.plumaViewer).toBeUndefined();
  });
});

describe('ADR 0075：角标避让右下角小窗与按钮列', () => {
  interface BoxSpec {
    left: number;
    top: number;
    width: number;
    height: number;
  }

  function fixedBox(
    cls: string,
    spec: BoxSpec,
    attrs: Record<string, string> = {},
    style: Record<string, string> = {},
  ): HTMLElement {
    const el = document.createElement('div');
    el.className = cls;
    el.style.position = 'fixed';
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    for (const [k, v] of Object.entries(style)) el.style.setProperty(k, v);
    el.getBoundingClientRect = () =>
      ({
        x: spec.left,
        y: spec.top,
        left: spec.left,
        top: spec.top,
        width: spec.width,
        height: spec.height,
        right: spec.left + spec.width,
        bottom: spec.top + spec.height,
        toJSON: () => ({}),
      }) as DOMRect;
    document.body.appendChild(el);
    return el;
  }

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('无小窗 / 无按钮列：保持历史默认 right 16 / bottom 96', () => {
    renderBadge(TOKENS, input());
    const host = document.getElementById(HOST_ID);
    expect(host?.style.right).toBe('16px');
    expect(host?.style.bottom).toBe('96px');
    expect(host?.dataset.anchor).toBe('default');
  });

  it('仅右侧按钮列：角标贴在按钮列上方 8px（768 高视口 / 按钮列 top 600 → bottom 176）', () => {
    fixedBox('fixed-sidenav-storage', { left: 960, top: 600, width: 40, height: 140 });
    renderBadge(TOKENS, input());
    const host = document.getElementById(HOST_ID);
    expect(host?.style.right).toBe('16px');
    expect(host?.style.bottom).toBe('176px');
    expect(host?.dataset.anchor).toBe('dock');
  });

  it('小窗 + 按钮列：角标贴在最上方障碍物（小窗）上方 8px，右缘与小窗右缘对齐', () => {
    fixedBox(
      'bpx-player-container',
      { left: 500, top: 480, width: 320, height: 180 },
      { 'data-screen': 'mini' },
    );
    fixedBox('fixed-sidenav-storage', { left: 960, top: 560, width: 40, height: 180 });
    renderBadge(TOKENS, input());
    const host = document.getElementById(HOST_ID);
    // 1024 视口：小窗右缘 820 → right = 204；小窗 top 480 → bottom = 768 − 480 + 8 = 296
    expect(host?.style.right).toBe('204px');
    expect(host?.style.bottom).toBe('296px');
    expect(host?.dataset.anchor).toBe('mini');
  });

  it('小窗隐藏（display:none）时回退避让按钮列', () => {
    fixedBox(
      'bpx-player-container',
      { left: 500, top: 480, width: 320, height: 180 },
      { 'data-screen': 'mini' },
      { display: 'none' },
    );
    fixedBox('fixed-sidenav-storage', { left: 960, top: 560, width: 40, height: 160 });
    renderBadge(TOKENS, input());
    const host = document.getElementById(HOST_ID);
    expect(host?.style.right).toBe('16px');
    expect(host?.style.bottom).toBe('216px');
    expect(host?.dataset.anchor).toBe('dock');
  });

  it('滚动 / 尺寸变化后重新计算（resize 事件 → rAF 合并 → 位置更新）', async () => {
    let dockTop = 600;
    const dock = document.createElement('div');
    dock.className = 'fixed-sidenav-storage';
    dock.style.position = 'fixed';
    dock.getBoundingClientRect = () =>
      ({
        x: 960,
        y: dockTop,
        left: 960,
        top: dockTop,
        width: 40,
        height: 140,
        right: 1000,
        bottom: dockTop + 140,
        toJSON: () => ({}),
      }) as DOMRect;
    document.body.appendChild(dock);

    renderBadge(TOKENS, input());
    expect(document.getElementById(HOST_ID)?.style.bottom).toBe('176px');

    dockTop = 500;
    updateBadgePosition();
    expect(document.getElementById(HOST_ID)?.style.bottom).toBe('276px');

    dockTop = 420;
    window.dispatchEvent(new Event('resize'));
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(document.getElementById(HOST_ID)?.style.bottom).toBe('356px');
  });
});
