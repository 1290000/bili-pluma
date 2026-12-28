// @vitest-environment jsdom

/**
 * 独立光晕宿主单测（PRD R8；架构 C3 / §8.3 / T02 验收 1）。
 *
 * ## 守什么
 *
 * - `attachShadow({ mode: 'closed' })`：外部拿不到 `host.shadowRoot`（这是
 *   closed 的可观测事实），但 `ensureAmbilightHost()` 必须把同一份 shadow 交回调用方；
 * - tokens.css 与 AMBILIGHT_CSS 两张样式都注入 shadow root（CSS 变量不穿透 shadow）；
 * - outer host 插在 `body` 首子节点 + 文档流 absolute / **z-index:0** / 不接指针事件
 *   （-1 主方案被 B站白底吞掉；fixed 又会让光晕钉在视口与视频分离，见下方用例注释）；
 * - 空 tokensCss 早抛错（构建配置回归要早暴露）；
 * - 摘除彻底、重复调用安全（关闭后页面查不到宿主）。
 *
 * ## 反例（AGENTS §1.5）
 *
 * 把 `attachShadow({ mode: 'closed' })` 改成 `'open'` →
 * 「closed 模式」那条必红（jsdom 里 open shadow 的 `host.shadowRoot` 不再为 null）。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AMBILIGHT_HOST_ID } from '../../../../src/content/ambilight/constants';
import { AMBILIGHT_CSS } from '../../../../src/content/ambilight/css';
import {
  ensureAmbilightHost,
  isAmbilightHostMounted,
  removeAmbilightHost,
  syncAmbilightHostHeight,
} from '../../../../src/content/ambilight/host';

const TOKENS_CSS = ':root{--pluma-token:red;}';

beforeEach(() => {
  removeAmbilightHost();
  document.body.replaceChildren();
});

afterEach(() => {
  removeAmbilightHost();
  document.body.replaceChildren();
});

describe('★★ ensureAmbilightHost：closed shadow + 双样式注入', () => {
  it('★★★ attachShadow 必须是 closed（外部拿不到 shadowRoot，但返回值可用）', () => {
    const shadow = ensureAmbilightHost(TOKENS_CSS, AMBILIGHT_CSS);
    expect(shadow).not.toBeNull();
    expect(shadow).toBeInstanceOf(ShadowRoot);

    const host = document.getElementById(AMBILIGHT_HOST_ID);
    expect(host, '宿主 id 不对').not.toBeNull();
    /**
     * 🔁 反向验证：把 mode 改成 'open' → `host.shadowRoot` 变成非 null → 本条红。
     */
    expect(host?.shadowRoot, 'shadow 不是 closed：外部能直接摸到 shadowRoot').toBeNull();
  });

  it('★★ tokens.css 与 AMBILIGHT_CSS 都作为 <style> 注入 shadow root', () => {
    const shadow = ensureAmbilightHost(TOKENS_CSS, AMBILIGHT_CSS);
    const styles = shadow?.querySelectorAll('style') ?? [];
    expect(styles).toHaveLength(2);
    expect(styles[0]?.textContent).toBe(TOKENS_CSS);
    expect(styles[1]?.textContent).toBe(AMBILIGHT_CSS);
    // 宿主页面本身不许出现这两张样式表（必须在 shadow 里面）
    expect(document.head.querySelector('style')?.textContent ?? '').not.toContain(TOKENS_CSS);
  });

  it('★★★ outer host 是 body 首子节点，文档流 absolute / z-index:0 / 不接指针事件', () => {
    // 先放一个页面节点，证明宿主是插到最前面而不是追加到末尾
    document.body.appendChild(document.createElement('div'));

    ensureAmbilightHost(TOKENS_CSS, AMBILIGHT_CSS);

    expect(document.body.firstElementChild?.id).toBe(AMBILIGHT_HOST_ID);
    // jsdom 会把 cssText 规整成 `position: absolute; ...`，去空格后再断言书写形态
    const style = (document.body.firstElementChild?.getAttribute('style') ?? '').replace(/\s/g, '');
    /**
     * 🔁 反向验证（2026-12-20 滚动跟随真机根因）：把 host.ts 改回 `position:fixed`，
     * 本条必红。真机证据：scrollY 0→500 时 video.top 168→-332，但 fixed 宿主 top 恒 0，
     * 光晕钉在视口与视频分离；文档流 absolute + 撑满文档高度才与照搬引擎的文档坐标吻合，
     * 光晕重新跟随视频（BewlyCat 原始行为）。
     */
    expect(style, 'fixed 会让光晕钉在视口、与视频分离').toContain('position:absolute');
    expect(style, '必须撑满文档高度，否则内层宿主底部被裁').toContain('height:');
    expect(style).not.toContain('inset:0');
    /**
     * 🔁 反向验证（可见性根因）：把这里改回 `z-index:-1`，本条必红。
     * 真机：-1 被 B站 `.app-v1`/body/html 不透明白底整层盖住，截图无光晕；
     * 0 则光晕可见，且 `.left-container` 的 z-index:1 仍把视频压在光晕之上。
     */
    expect(style, '退回 -1 会被页面白底吞掉，真机光晕不可见').toContain('z-index:0');
    expect(style, '不能挡住视频点击').toContain('pointer-events:none');
    expect(style).not.toContain('transform');
  });

  it('宿主只读：aria-hidden=true，不写页面主题属性', () => {
    ensureAmbilightHost(TOKENS_CSS, AMBILIGHT_CSS);
    const host = document.getElementById(AMBILIGHT_HOST_ID);
    expect(host?.getAttribute('aria-hidden')).toBe('true');
    expect(document.documentElement.className).toBe('');
    expect(document.documentElement.hasAttribute('data-bewly-ambilight-ink')).toBe(false);
  });

  it('★★★ 空 tokensCss 直接抛错（不静默降级）', () => {
    expect(() => ensureAmbilightHost('', AMBILIGHT_CSS)).toThrow(/tokens\.css/);
    expect(document.getElementById(AMBILIGHT_HOST_ID)).toBeNull();
  });

  it('重复调用复用同一 shadow，不二次插入样式或宿主', () => {
    const first = ensureAmbilightHost(TOKENS_CSS, AMBILIGHT_CSS);
    const second = ensureAmbilightHost(TOKENS_CSS, AMBILIGHT_CSS);
    expect(second).toBe(first);
    expect(document.querySelectorAll(`#${AMBILIGHT_HOST_ID}`)).toHaveLength(1);
    expect(first?.querySelectorAll('style')).toHaveLength(2);
  });

  it('★★ syncAmbilightHostHeight 更新宿主高度，未挂载时是安全空操作', () => {
    // 未挂载时调用不抛错
    expect(() => syncAmbilightHostHeight()).not.toThrow();

    ensureAmbilightHost(TOKENS_CSS, AMBILIGHT_CSS);
    const host = document.getElementById(AMBILIGHT_HOST_ID);
    expect(host).not.toBeNull();
    // jsdom 的 scrollHeight 默认 0，高度取 innerHeight；这里只断言「高度仍被维护」
    syncAmbilightHostHeight();
    const style = (host?.getAttribute('style') ?? '').replace(/\s/g, '');
    expect(style).toContain('position:absolute');
    expect(style).toContain('height:');
  });

  it('★★ removeAmbilightHost 后页面无残留、挂载标记变 false，重复摘除安全', () => {
    ensureAmbilightHost(TOKENS_CSS, AMBILIGHT_CSS);
    expect(isAmbilightHostMounted()).toBe(true);

    removeAmbilightHost();
    expect(document.getElementById(AMBILIGHT_HOST_ID)).toBeNull();
    expect(document.querySelector('.bewly-ambilight-host')).toBeNull();
    expect(isAmbilightHostMounted()).toBe(false);
    expect(() => removeAmbilightHost()).not.toThrow();
  });

  it('★★ 直播页选项 appendToBody + zIndex：追加到 body 末尾、z-index 生效且高度同步不回退', () => {
    const app = document.createElement('main');
    app.id = 'live-room-app';
    document.body.appendChild(app);

    ensureAmbilightHost(TOKENS_CSS, AMBILIGHT_CSS, { appendToBody: true, zIndex: 2 });

    const host = document.body.lastElementChild;
    expect(host?.id).toBe(AMBILIGHT_HOST_ID);
    const style = (host?.getAttribute('style') ?? '').replace(/\s/g, '');
    expect(style).toContain('z-index:2');
    // 🔁 反向验证：syncAmbilightHostHeight 若写死 z-index:0 → 高度同步后宿主掉回白底之下，本条必红
    syncAmbilightHostHeight();
    const after = (host?.getAttribute('style') ?? '').replace(/\s/g, '');
    expect(after).toContain('z-index:2');

    // 摘除后状态复位：下一次默认挂载回到 z-index:0
    removeAmbilightHost();
    ensureAmbilightHost(TOKENS_CSS, AMBILIGHT_CSS);
    const resetStyle = (document.body.firstElementChild?.getAttribute('style') ?? '').replace(
      /\s/g,
      '',
    );
    expect(resetStyle).toContain('z-index:0');
  });
});

/**
 * 2026-12-20 真机根因：泊松扩散出现横贯全宽的分界线。
 *
 * 外层宿主只在挂载时按 `max(scrollHeight, innerHeight)` 写死高度（真机：挂载时
 * 文档还只有视口高 → 1108px，之后评论/推荐懒加载把文档撑到 6085）；之后没有
 * 任何东西再同步它，`overflow:hidden` 便把泊松 canvas 底部（文档 y≈视频顶+innerHeight
 * ≈1276）裁成一条 1px 硬切线。修复：RO 盯 documentElement，文档高度变化即同步；
 * 同步时先收起自身高度再量（可回缩）；内层 `.bewly-ambilight-host` 一并兜底。
 */
class FakeResizeObserver {
  static instances: FakeResizeObserver[] = [];
  readonly observed: Element[] = [];
  disconnected = false;

  constructor(private readonly callback: ResizeObserverCallback) {
    FakeResizeObserver.instances.push(this);
  }

  observe(target: Element): void {
    this.observed.push(target);
  }

  unobserve(): void {}

  disconnect(): void {
    this.disconnected = true;
  }

  /** 模拟浏览器在文档尺寸变化后派发回调 */
  trigger(): void {
    this.callback([], this as unknown as ResizeObserver);
  }
}

describe('★★ 宿主高度跟随文档变化（泊松扩散分界线防回归）', () => {
  let docHeight = 400;

  beforeEach(() => {
    FakeResizeObserver.instances = [];
    vi.stubGlobal('ResizeObserver', FakeResizeObserver);
    /**
     * jsdom 没有布局：用可控的 scrollHeight 模拟真实文档高度。
     * 关键：宿主自身高度会计入 scrollHeight（真机行为）——若 sync 不先收起自身再量，
     * 文档变短后 host 高度会把自己「撑住」永不回缩。
     */
    Object.defineProperty(document.documentElement, 'scrollHeight', {
      configurable: true,
      get: () => {
        const host = document.getElementById(AMBILIGHT_HOST_ID);
        const hostHeight = host ? Number.parseFloat(host.style.height) || 0 : 0;
        return Math.max(docHeight, hostHeight);
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    Reflect.deleteProperty(document.documentElement, 'scrollHeight');
  });

  it('★★★ 挂载即注册 ResizeObserver（只盯 documentElement）；文档变高 → 宿主高度跟着更新', () => {
    ensureAmbilightHost(TOKENS_CSS, AMBILIGHT_CSS);
    expect(FakeResizeObserver.instances).toHaveLength(1);
    const observer = FakeResizeObserver.instances[0]!;
    expect(observer.observed).toEqual([document.documentElement]);

    const host = document.getElementById(AMBILIGHT_HOST_ID)!;
    // 挂载时文档矮 → 高度取 jsdom 的 innerHeight(768)
    expect(host.style.height).toBe('768px');

    /**
     * 🔁 反向验证：删掉 RO 注册（或退回「只在 window resize 时 sync」的旧行为）→
     * 文档变高后没有任何自动同步 → 下面的 4000px 断言变红。
     */
    docHeight = 4000;
    observer.trigger();
    expect(host.style.height).toBe('4000px');
  });

  it('★★★ 文档变短可回缩（先收起自身高度再测量，免疫「宿主自己把 scrollHeight 撑住」）', () => {
    docHeight = 5000;
    ensureAmbilightHost(TOKENS_CSS, AMBILIGHT_CSS);
    const host = document.getElementById(AMBILIGHT_HOST_ID)!;
    expect(host.style.height).toBe('5000px');

    /**
     * 🔁 反向验证：把 sync 里 `host.style.height = '0px'` 那行删掉（直接读 scrollHeight）→
     * scrollHeight 被旧 host 高度(5000)撑住 → 这里仍是 5000px → 变红。
     */
    docHeight = 2000;
    syncAmbilightHostHeight();
    expect(host.style.height).toBe('2000px');
  });

  it('★★ 重复 ensure 不重复建 RO；remove 断开并置空，重新挂载才新建', () => {
    ensureAmbilightHost(TOKENS_CSS, AMBILIGHT_CSS);
    ensureAmbilightHost(TOKENS_CSS, AMBILIGHT_CSS);
    expect(FakeResizeObserver.instances).toHaveLength(1);
    const observer = FakeResizeObserver.instances[0]!;

    removeAmbilightHost();
    expect(observer.disconnected).toBe(true);
    // 摘除后即使回调被派发也是安全空操作
    expect(() => observer.trigger()).not.toThrow();

    ensureAmbilightHost(TOKENS_CSS, AMBILIGHT_CSS);
    expect(FakeResizeObserver.instances).toHaveLength(2);
  });

  it('★★ 内层 .bewly-ambilight-host 高度一并兜底；is-viewport-locked 时不写', () => {
    const shadow = ensureAmbilightHost(TOKENS_CSS, AMBILIGHT_CSS)!;
    const inner = document.createElement('div');
    inner.className = 'bewly-ambilight-host';
    shadow.appendChild(inner);

    docHeight = 4000;
    syncAmbilightHostHeight();
    expect(inner.style.height).toBe('4000px');

    // 视口锁定态（引擎写 position:fixed; height:100%）不能覆盖
    inner.className = 'bewly-ambilight-host is-viewport-locked';
    inner.style.height = '100%';
    docHeight = 6000;
    syncAmbilightHostHeight();
    expect(inner.style.height).toBe('100%');
  });
});
