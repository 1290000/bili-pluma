// @vitest-environment jsdom

/**
 * 首页美化控制器单测（v2，PLAN §3.3 / §8.1）。
 *
 * 覆盖：
 * - 开：唯一 `<style>` 在 head（head 为 null 时挂 documentElement）、根属性、CSS 文本正确、
 *   Shadow 顶栏宿主（`#pluma-home-topbar-host`）、resultbar（`.pluma-home-resultbar` 在容器前）；
 * - 关：style + 根属性 + 宿主 + resultbar 全移除、零残留；
 * - 重复 apply 只有一个 style / 一个宿主 / 一个 resultbar，文本与 host data-motion 随设置更新；
 * - dispose 清理（幂等）；revoke 后可重新开启（重新挂载）；
 * - ADR 0071：`apply()` 当场提前注入（不等 DCL / 锚点），锚点只做校验；缺失 → warn 每页一次 + 撤回注入（零残留）；
 * - 卡片组为空 → 不 warn，照常注入；
 * - `document_start`（readyState=loading）→ 立即注入、不 warn；DCL / load 再校验锚点；
 * - revoke 摘掉 DOMContentLoaded / load 监听；
 * - 无 banner 壁纸逻辑（生成 CSS 无 url(）；换一换转发 `.roll-btn.click()`。
 *
 * 反例验证（改回旧行为必红）：
 * - 删 header 缺失的 abort（照常注入）→ 「header 缺失 → 不注入 style / 属性 / 宿主」必红；
 * - 删 `revoke()` 的 style 移除 →「关 → 零残留」「dispose 清理」必红；
 * - `revoke()` 不调 `topbar.destroy()` → 「宿主移除」必红；
 * - `revoke()` 不调 `resultbar.dispose()` → 「resultbar 移除」必红。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  createHomeBeautifyController,
  detectBeautifyPage,
} from '../../../../src/content/home-beautify/controller';
import {
  HOME_BEAUTIFY_DEFAULTS,
  type HomeBeautifySettings,
} from '../../../../src/shared/types/home-beautify';

/** 最小 tokens 文本：含两处 :host, :root 与 color-scheme（供 scopeTokensCss / ForShadow 重写） */
const TOKENS_CSS = [
  ':host,',
  ':root {',
  '  color-scheme: light dark;',
  '  --pluma-home-page-surface: #ffffff;',
  '  --pluma-home-glass-card-bg: rgba(255, 255, 255, 0.82);',
  '}',
  '',
  '@media (prefers-color-scheme: dark) {',
  '  :host,',
  '  :root {',
  '    --pluma-home-page-surface: #18191c;',
  '  }',
  '}',
  '',
].join('\n');

// 顶栏未读主动轮询会调用 fetch；单测不发真实网络请求（失败 → 回退 DOM 读取，不影响断言）
vi.stubGlobal(
  'fetch',
  vi.fn(async () => ({ ok: false, json: async () => ({}) })),
);

const STYLE_ID = 'pluma-home-beautify-style';
const TOPBAR_HOST_ID = 'pluma-home-topbar-host';

function makeState(
  overrides: Partial<HomeBeautifySettings> = {},
  enabled = true,
): { enabled: boolean; settings: HomeBeautifySettings } {
  return { enabled, settings: { ...HOME_BEAUTIFY_DEFAULTS, ...overrides } };
}

interface HomeDomOptions {
  /** 是否放 `.bili-header`（默认 true） */
  header?: boolean;
  /** 是否放 `.bili-feed4`（默认 true） */
  feedRoot?: boolean;
  /** 是否放卡片（默认 true；false = 空推荐流） */
  cards?: boolean;
}

/** 搭一个最小「B站首页」DOM（v2 锚点：`.bili-header` + `.bili-feed4`） */
function setupHomeDom(options: HomeDomOptions = {}): void {
  const header = options.header ?? true;
  const feedRoot = options.feedRoot ?? true;
  const cards = options.cards ?? true;

  const parts: string[] = [];
  if (header) {
    parts.push(
      [
        '<div class="bili-header">',
        '<div class="bili-header__bar"><div class="left-entry"><a href="//www.bilibili.com">首页</a></div></div>',
        '<div class="bili-header__channel"></div>',
        '</div>',
      ].join(''),
    );
  }
  if (feedRoot) {
    parts.push('<div class="bili-feed4"><main><div class="container is-version8">');
    if (cards) {
      parts.push('<div class="bili-feed-card"><div class="bili-video-card is-rcmd"></div></div>');
    }
    parts.push('</div><button class="roll-btn" type="button">换一换</button></main></div>');
  }
  document.body.innerHTML = parts.join('');
}

function cleanup(): void {
  document.body.innerHTML = '';
  document.documentElement.removeAttribute('data-pluma-home-beautify');
  document.documentElement.removeAttribute('data-pluma-panel-inline-entry');
  document.querySelectorAll(`#${STYLE_ID}`).forEach((node) => node.remove());
  document.getElementById(TOPBAR_HOST_ID)?.remove();
  document.querySelectorAll('.pluma-home-resultbar').forEach((node) => node.remove());
}

function styleText(): string {
  return document.getElementById(STYLE_ID)?.textContent ?? '';
}

function topbarHost(): HTMLElement | null {
  return document.getElementById(TOPBAR_HOST_ID);
}

function resultbar(): HTMLElement | null {
  return document.querySelector<HTMLElement>('.pluma-home-resultbar');
}

/** 临时改写 document.readyState（jsdom 默认为 complete） */
function setReadyState(value: 'loading' | 'interactive' | 'complete'): void {
  Object.defineProperty(document, 'readyState', {
    configurable: true,
    get: () => value,
  });
}

function restoreReadyState(): void {
  delete (document as unknown as { readyState?: string }).readyState;
}

afterEach(() => {
  cleanup();
  restoreReadyState();
  vi.restoreAllMocks();
});

describe('apply(enabled:true)：注入 style / 根属性 / Shadow 顶栏 / resultbar', () => {
  it('style 在 head、根属性 on、CSS 文本正确、宿主与 resultbar 就位、无旧 topbar 属性', () => {
    setupHomeDom();
    const warn = vi.fn();
    const controller = createHomeBeautifyController({ doc: document, tokensCss: TOKENS_CSS, warn });

    controller.apply(makeState({ cardRadius: 20, bgAlpha: 60 }));

    const style = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
    expect(style).not.toBeNull();
    expect(style?.parentElement).toBe(document.head);
    expect(style?.textContent).toContain("html[data-pluma-home-beautify='on'] {");
    expect(style?.textContent).toContain('--pluma-home-card-radius: 20px;');
    expect(style?.textContent).toContain('--pluma-home-bg-alpha: 60;');
    // scopeTokensCss 生效：无 :root、无 color-scheme 声明
    expect(style?.textContent).not.toContain(':root');
    expect(style?.textContent).not.toMatch(/^\s*color-scheme\s*:/m);
    // v2 无 banner 壁纸：不产生任何 url(
    expect(style?.textContent).not.toContain('url(');

    expect(document.documentElement.getAttribute('data-pluma-home-beautify')).toBe('on');
    expect(document.documentElement.hasAttribute('data-pluma-home-topbar')).toBe(false);

    // Shadow 顶栏宿主
    const host = topbarHost();
    expect(host).not.toBeNull();
    expect(host?.parentElement).toBe(document.documentElement);
    expect(host?.style.position).toBe('fixed');
    expect(host?.style.zIndex).toBe('2147483646');

    // resultbar 在 .container.is-version8 之前
    const container = document.querySelector('.container.is-version8');
    const bar = resultbar();
    expect(bar).not.toBeNull();
    expect(bar?.nextElementSibling).toBe(container);
    expect(bar?.querySelector('.pluma-home-resultbar__count')?.textContent).toBe(
      '为你推荐 · 1 个视频',
    );

    expect(warn).not.toHaveBeenCalled();

    controller.dispose();
  });

  it('图片查看器打开时顶栏宿主压到查看器暗幕之下，关闭后恢复（ADR 0079）', async () => {
    setupHomeDom();
    const controller = createHomeBeautifyController({
      doc: document,
      tokensCss: TOKENS_CSS,
      warn: vi.fn(),
    });
    controller.apply(makeState());
    const host = topbarHost();
    expect(host?.style.zIndex).toBe('2147483646');

    const viewer = document.createElement('div');
    viewer.className = 'pswp pswp--open';
    viewer.style.zIndex = '100000';
    document.body.appendChild(viewer);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(host?.style.zIndex).toBe('99999');
    expect(host?.dataset.plumaViewer).toBe('open');

    viewer.remove();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(host?.style.zIndex).toBe('2147483646');
    expect(host?.dataset.plumaViewer).toBeUndefined();
    controller.dispose();
  });

  it('head 为 null 时 style 挂 documentElement', () => {
    const doc = document.implementation.createHTMLDocument('headless');
    doc.head?.remove();
    expect(doc.head).toBeNull();
    doc.body.innerHTML =
      '<div class="bili-header"></div><div class="bili-feed4"><div class="container is-version8"></div></div>';

    const controller = createHomeBeautifyController({
      doc,
      tokensCss: TOKENS_CSS,
      warn: vi.fn(),
    });
    controller.apply(makeState());

    const style = doc.getElementById(STYLE_ID);
    expect(style).not.toBeNull();
    expect(style?.parentElement).toBe(doc.documentElement);
    expect(doc.documentElement.getAttribute('data-pluma-home-beautify')).toBe('on');
    expect(doc.getElementById(TOPBAR_HOST_ID)).not.toBeNull();

    controller.dispose();
    expect(doc.getElementById(STYLE_ID)).toBeNull();
    expect(doc.documentElement.hasAttribute('data-pluma-home-beautify')).toBe(false);
    expect(doc.getElementById(TOPBAR_HOST_ID)).toBeNull();
  });

  it('重复 apply 只有一个 style / 一个宿主 / 一个 resultbar，文本与 host data-motion 随设置更新', () => {
    setupHomeDom();
    const controller = createHomeBeautifyController({
      doc: document,
      tokensCss: TOKENS_CSS,
      warn: vi.fn(),
    });

    controller.apply(makeState({ cardRadius: 4, motion: true }));
    controller.apply(makeState({ cardRadius: 18, motion: false, hoverFx: false }));

    expect(document.querySelectorAll(`#${STYLE_ID}`).length).toBe(1);
    expect(document.querySelectorAll(`#${TOPBAR_HOST_ID}`).length).toBe(1);
    expect(document.querySelectorAll('.pluma-home-resultbar').length).toBe(1);
    expect(styleText()).toContain('--pluma-home-card-radius: 18px;');
    expect(styleText()).not.toContain('--pluma-home-card-radius: 4px;');
    expect(styleText()).toContain('--pluma-home-motion-duration: 0s;');
    const host = topbarHost();
    expect(host?.dataset.motion).toBe('off');
    expect(host?.dataset.hoverFx).toBe('off');

    controller.dispose();
  });

  it('enabled:false 时不注入任何 style / 属性 / 宿主 / resultbar', () => {
    setupHomeDom();
    const controller = createHomeBeautifyController({
      doc: document,
      tokensCss: TOKENS_CSS,
      warn: vi.fn(),
    });

    controller.apply(makeState({}, false));

    expect(document.getElementById(STYLE_ID)).toBeNull();
    expect(document.documentElement.hasAttribute('data-pluma-home-beautify')).toBe(false);
    expect(document.documentElement.hasAttribute('data-pluma-home-topbar')).toBe(false);
    expect(topbarHost()).toBeNull();
    expect(resultbar()).toBeNull();
  });

  it('resultbar 渲染计数 + 右端「换一换」按钮（转发 .roll-btn.click()，ADR 0061）', () => {
    setupHomeDom();
    const controller = createHomeBeautifyController({
      doc: document,
      tokensCss: TOKENS_CSS,
      warn: vi.fn(),
    });
    controller.apply(makeState());

    const bar = resultbar();
    expect(bar).not.toBeNull();
    expect(bar?.querySelector('.pluma-home-resultbar__count')?.textContent).toContain('为你推荐');
    expect(bar?.querySelector('.pluma-home-resultbar__shuffle')).toBeNull();
    const roll = bar?.querySelector<HTMLButtonElement>('.pluma-home-resultbar__roll');
    expect(roll).not.toBeNull();
    expect(roll?.getAttribute('aria-label')).toBe('换一换');
    const original = document.querySelector<HTMLButtonElement>('.roll-btn');
    const onClick = vi.fn();
    original?.addEventListener('click', onClick);
    roll?.click();
    expect(onClick).toHaveBeenCalledTimes(1);

    controller.dispose();
  });
});

describe('revoke / dispose：零残留', () => {
  it('apply({enabled:false}) 等价 revoke：style + 根属性 + 宿主 + resultbar 移除', () => {
    setupHomeDom();
    const controller = createHomeBeautifyController({
      doc: document,
      tokensCss: TOKENS_CSS,
      warn: vi.fn(),
    });
    controller.apply(makeState());
    expect(document.getElementById(STYLE_ID)).not.toBeNull();
    expect(topbarHost()).not.toBeNull();
    expect(resultbar()).not.toBeNull();

    controller.apply(makeState({}, false));

    expect(document.getElementById(STYLE_ID)).toBeNull();
    expect(document.documentElement.hasAttribute('data-pluma-home-beautify')).toBe(false);
    expect(document.querySelectorAll(`#${STYLE_ID}`).length).toBe(0);
    expect(topbarHost()).toBeNull();
    expect(resultbar()).toBeNull();
  });

  it('dispose 清理全部残留，且幂等', () => {
    setupHomeDom();
    const controller = createHomeBeautifyController({
      doc: document,
      tokensCss: TOKENS_CSS,
      warn: vi.fn(),
    });
    controller.apply(makeState());

    controller.dispose();

    expect(document.getElementById(STYLE_ID)).toBeNull();
    expect(document.documentElement.hasAttribute('data-pluma-home-beautify')).toBe(false);
    expect(topbarHost()).toBeNull();
    expect(resultbar()).toBeNull();
    expect(() => controller.dispose()).not.toThrow();
  });

  it('revoke 后再 apply 可重新开启（style / 宿主 / resultbar 都重新挂载）', () => {
    setupHomeDom();
    const controller = createHomeBeautifyController({
      doc: document,
      tokensCss: TOKENS_CSS,
      warn: vi.fn(),
    });
    controller.apply(makeState());
    controller.revoke();
    expect(topbarHost()).toBeNull();
    expect(resultbar()).toBeNull();
    controller.apply(makeState({ cardRadius: 6 }));

    expect(document.getElementById(STYLE_ID)).not.toBeNull();
    expect(styleText()).toContain('--pluma-home-card-radius: 6px;');
    expect(document.documentElement.getAttribute('data-pluma-home-beautify')).toBe('on');
    expect(topbarHost()).not.toBeNull();
    expect(resultbar()).not.toBeNull();

    controller.dispose();
  });
});

describe('锚点校验：header / feed root 必在（fail-closed），卡片组可空', () => {
  it('锚点齐全 → 不 warn，style + 根属性 + 宿主注入', () => {
    setupHomeDom();
    const warn = vi.fn();
    const controller = createHomeBeautifyController({ doc: document, tokensCss: TOKENS_CSS, warn });

    controller.apply(makeState());

    expect(warn).not.toHaveBeenCalled();
    expect(document.documentElement.getAttribute('data-pluma-home-beautify')).toBe('on');
    expect(document.getElementById(STYLE_ID)).not.toBeNull();
    expect(topbarHost()).not.toBeNull();

    controller.dispose();
  });

  it('★ header 缺失 → warn 一次 + abort（无 style / 无根属性 / 无宿主 / 无 resultbar）', () => {
    setupHomeDom({ header: false });
    const warn = vi.fn();
    const controller = createHomeBeautifyController({ doc: document, tokensCss: TOKENS_CSS, warn });

    expect(() => controller.apply(makeState())).not.toThrow();

    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain('.bili-header');
    expect(document.getElementById(STYLE_ID)).toBeNull();
    expect(document.documentElement.hasAttribute('data-pluma-home-beautify')).toBe(false);
    expect(topbarHost()).toBeNull();
    expect(resultbar()).toBeNull();

    // 重复 apply 不再警告（每页一次），仍不注入
    controller.apply(makeState({ cardRadius: 8 }));
    expect(warn).toHaveBeenCalledTimes(1);
    expect(document.getElementById(STYLE_ID)).toBeNull();
    expect(document.documentElement.hasAttribute('data-pluma-home-beautify')).toBe(false);
    expect(topbarHost()).toBeNull();

    controller.dispose();
  });

  it('★ feed root 缺失 → warn 一次 + abort（无宿主）', () => {
    setupHomeDom({ feedRoot: false });
    const warn = vi.fn();
    const controller = createHomeBeautifyController({ doc: document, tokensCss: TOKENS_CSS, warn });

    controller.apply(makeState());

    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain('.bili-feed4');
    expect(document.getElementById(STYLE_ID)).toBeNull();
    expect(document.documentElement.hasAttribute('data-pluma-home-beautify')).toBe(false);
    expect(topbarHost()).toBeNull();

    controller.dispose();
  });

  it('header 与 feed root 同时缺失 → 一条 warn 列出两者，只 warn 一次', () => {
    document.body.innerHTML = '<div class="bili-video-card is-rcmd"></div>';
    const warn = vi.fn();
    const controller = createHomeBeautifyController({ doc: document, tokensCss: TOKENS_CSS, warn });

    controller.apply(makeState());

    expect(warn).toHaveBeenCalledTimes(1);
    const message = String(warn.mock.calls[0]?.[0]);
    expect(message).toContain('.bili-header');
    expect(message).toContain('.bili-feed4');
    expect(document.getElementById(STYLE_ID)).toBeNull();
    expect(topbarHost()).toBeNull();

    controller.dispose();
  });

  it('卡片组为空（锚点齐全）→ 不 warn，照常注入（resultbar 计数 0）', () => {
    setupHomeDom({ cards: false });
    const warn = vi.fn();
    const controller = createHomeBeautifyController({ doc: document, tokensCss: TOKENS_CSS, warn });

    controller.apply(makeState());

    expect(warn).not.toHaveBeenCalled();
    expect(document.getElementById(STYLE_ID)).not.toBeNull();
    expect(document.documentElement.getAttribute('data-pluma-home-beautify')).toBe('on');
    expect(topbarHost()).not.toBeNull();
    expect(resultbar()?.querySelector('.pluma-home-resultbar__count')?.textContent).toBe(
      '为你推荐 · 0 个视频',
    );

    controller.dispose();
  });
});

describe('document_start（readyState=loading）', () => {
  it('loading 时立即提前注入（不等 DCL）且不 warn；DOMContentLoaded 后校验锚点保持注入', () => {
    setupHomeDom();
    const warn = vi.fn();
    setReadyState('loading');
    const controller = createHomeBeautifyController({
      doc: document,
      tokensCss: TOKENS_CSS,
      warn,
    });
    controller.apply(makeState());

    // ADR 0071：首帧前就挂上样式与顶栏（不等 DOMContentLoaded / 锚点），暂不校验不 warn
    expect(warn).not.toHaveBeenCalled();
    expect(document.getElementById(STYLE_ID)).not.toBeNull();
    expect(document.documentElement.getAttribute('data-pluma-home-beautify')).toBe('on');
    expect(topbarHost()).not.toBeNull();

    setReadyState('complete');
    document.dispatchEvent(new Event('DOMContentLoaded'));

    expect(warn).not.toHaveBeenCalled();
    expect(document.getElementById(STYLE_ID)).not.toBeNull();
    expect(document.documentElement.getAttribute('data-pluma-home-beautify')).toBe('on');
    expect(topbarHost()).not.toBeNull();

    controller.dispose();
  });

  it('DOMContentLoaded 时（interactive）锚点仍缺 → 不 warn，window load 后再报一次并撤回注入', () => {
    setupHomeDom({ header: false });
    const warn = vi.fn();
    setReadyState('loading');
    const controller = createHomeBeautifyController({
      doc: document,
      tokensCss: TOKENS_CSS,
      warn,
    });
    controller.apply(makeState());
    // ADR 0071：提前注入，但锚点缺失时暂不 warn（等 DCL / load 兜底）
    expect(warn).not.toHaveBeenCalled();
    expect(document.getElementById(STYLE_ID)).not.toBeNull();

    setReadyState('interactive');
    document.dispatchEvent(new Event('DOMContentLoaded'));
    expect(warn, '文档未 complete → 先挂 load 兜底，不 warn').not.toHaveBeenCalled();
    expect(document.getElementById(STYLE_ID)).not.toBeNull();

    setReadyState('complete');
    document.defaultView?.dispatchEvent(new Event('load'));
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain('.bili-header');
    // 撤回全部注入（fail-closed 零残留）
    expect(document.getElementById(STYLE_ID)).toBeNull();
    expect(document.documentElement.hasAttribute('data-pluma-home-beautify')).toBe(false);
    expect(topbarHost()).toBeNull();

    controller.dispose();
  });

  it('revoke 后 DOMContentLoaded / load 不再触发注入或校验', () => {
    setupHomeDom();
    const warn = vi.fn();
    setReadyState('loading');
    const controller = createHomeBeautifyController({
      doc: document,
      tokensCss: TOKENS_CSS,
      warn,
    });
    controller.apply(makeState());

    controller.revoke();
    setReadyState('complete');
    document.dispatchEvent(new Event('DOMContentLoaded'));
    document.defaultView?.dispatchEvent(new Event('load'));

    expect(warn).not.toHaveBeenCalled();
    expect(document.getElementById(STYLE_ID)).toBeNull();
    expect(document.documentElement.hasAttribute('data-pluma-home-beautify')).toBe(false);
    expect(topbarHost()).toBeNull();
  });

  it('interactive 缺锚点时挂 load 监听，revoke 后 load 不再 warn', () => {
    setupHomeDom({ header: false });
    const warn = vi.fn();
    setReadyState('interactive');
    const controller = createHomeBeautifyController({
      doc: document,
      tokensCss: TOKENS_CSS,
      warn,
    });
    controller.apply(makeState());
    expect(warn).not.toHaveBeenCalled();

    controller.revoke();
    setReadyState('complete');
    document.defaultView?.dispatchEvent(new Event('load'));
    expect(warn).not.toHaveBeenCalled();
    expect(document.getElementById(STYLE_ID)).toBeNull();
    expect(topbarHost()).toBeNull();
  });
});

describe('B-lite T02：主题（matchMedia）与 muiTokensCss / kitCss 入参', () => {
  it('data-theme：按 matchMedia 写 light/dark，change 事件切换，revoke 摘监听', () => {
    setupHomeDom();
    const listeners = new Set<() => void>();
    const mql = {
      matches: false,
      media: '(prefers-color-scheme: dark)',
      addEventListener: vi.fn((_type: string, cb: () => void) => {
        listeners.add(cb);
      }),
      removeEventListener: vi.fn((_type: string, cb: () => void) => {
        listeners.delete(cb);
      }),
    };
    const original = window.matchMedia;
    window.matchMedia = (() => mql) as unknown as typeof window.matchMedia;
    try {
      const controller = createHomeBeautifyController({
        doc: document,
        tokensCss: TOKENS_CSS,
        muiTokensCss: ":root, [data-theme='light'] { --mui-color-primary: #3482ff; }",
        kitCss: '.mx-btn { color: var(--mui-color-primary); }',
        warn: vi.fn(),
      });
      controller.apply(makeState());

      const host = topbarHost();
      expect(host?.dataset.theme).toBe('light');
      expect(host?.style.colorScheme).toBe('light');
      expect(mql.addEventListener).toHaveBeenCalledTimes(1);

      mql.matches = true;
      for (const cb of [...listeners]) cb();
      expect(host?.dataset.theme).toBe('dark');
      expect(host?.style.colorScheme).toBe('dark');

      controller.revoke();
      expect(mql.removeEventListener).toHaveBeenCalledTimes(1);
      expect(listeners.size).toBe(0);
      expect(topbarHost()).toBeNull();
    } finally {
      window.matchMedia = original;
    }
  });

  it('revoke：宿主移除、无 .pt-hoverpop 残留、document 监听摘除（再派发事件不抛）', () => {
    setupHomeDom();
    const controller = createHomeBeautifyController({
      doc: document,
      tokensCss: TOKENS_CSS,
      muiTokensCss: '',
      kitCss: '',
      warn: vi.fn(),
    });
    controller.apply(makeState());
    expect(topbarHost()).not.toBeNull();

    controller.revoke();
    expect(topbarHost()).toBeNull();
    expect(document.querySelector('.pt-hoverpop')).toBeNull();
    expect(() => {
      document.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    }).not.toThrow();
  });
});

/** 搭一个最小搜索结果页 DOM（ADR 0058 锚点：`.bili-header` + `.search-layout`） */
function setupSearchDom(options: { header?: boolean; layout?: boolean } = {}): void {
  const header = options.header ?? true;
  const layout = options.layout ?? true;
  const parts: string[] = [];
  if (header) {
    parts.push(
      [
        '<div class="bili-header bili-header--mini">',
        '<div class="bili-header__bar"><div class="left-entry"><a class="left-entry__item-trigger" href="//www.bilibili.com">首页</a></div>',
        '<div class="right-entry"><a class="header-entry-avatar" href="//space.bilibili.com/1"><img data-src="//i0.hdslb.com/face.jpg"></a></div>',
        '</div></div>',
      ].join(''),
    );
  }
  if (layout) {
    parts.push(
      [
        '<div id="app"><div class="search-layout">',
        '<div class="search-header"><div class="search-input"><input class="search-input-el" value="美食"></div>',
        '<div class="search-tabs"></div><div class="search-conditions"></div></div>',
        '<div class="search-content"><div class="video-list"><div><div class="bili-video-card"></div></div></div></div>',
        '</div></div>',
      ].join(''),
    );
  }
  document.body.innerHTML = parts.join('');
}

describe('搜索结果页（ADR 0058）：page:search', () => {
  it('锚点齐全 → 注入搜索页 CSS（.search-tabs / .search-layout）+ 顶栏宿主；不挂 resultbar', () => {
    setupSearchDom();
    const warn = vi.fn();
    const controller = createHomeBeautifyController({
      doc: document,
      page: 'search',
      tokensCss: TOKENS_CSS,
      warn,
    });
    controller.apply(makeState());

    expect(warn).not.toHaveBeenCalled();
    expect(document.documentElement.getAttribute('data-pluma-home-beautify')).toBe('on');
    expect(styleText()).toContain('.search-tabs');
    expect(styleText()).toContain('.search-layout');
    expect(styleText()).toContain('.b-user-info-card');
    expect(topbarHost()).not.toBeNull();
    expect(resultbar()).toBeNull();
    controller.dispose();
  });

  it('缺 .search-layout → warn 一次（点名 .search-layout）+ abort 零残留', () => {
    setupSearchDom({ layout: false });
    const warn = vi.fn();
    const controller = createHomeBeautifyController({
      doc: document,
      page: 'search',
      tokensCss: TOKENS_CSS,
      warn,
    });
    controller.apply(makeState());

    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain('.search-layout');
    expect(document.getElementById(STYLE_ID)).toBeNull();
    expect(document.documentElement.hasAttribute('data-pluma-home-beautify')).toBe(false);
    expect(topbarHost()).toBeNull();
    controller.dispose();
  });

  it('revoke → style / 根属性 / 宿主全部移除', () => {
    setupSearchDom();
    const controller = createHomeBeautifyController({
      doc: document,
      page: 'search',
      tokensCss: TOKENS_CSS,
      warn: vi.fn(),
    });
    controller.apply(makeState());
    expect(topbarHost()).not.toBeNull();
    controller.revoke();
    expect(document.getElementById(STYLE_ID)).toBeNull();
    expect(document.documentElement.hasAttribute('data-pluma-home-beautify')).toBe(false);
    expect(topbarHost()).toBeNull();
  });
});

function setupVideoDom(options: { header?: boolean; root?: boolean } = {}): void {
  const header = options.header ?? true;
  const root = options.root ?? true;
  const parts: string[] = [];
  if (header) {
    parts.push(
      [
        '<div id="biliMainHeader"><div class="bili-header bili-header--mini">',
        '<div class="bili-header__bar"><div class="left-entry"><a class="left-entry__item-trigger" href="//www.bilibili.com">首页</a></div>',
        '<div class="right-entry"><a class="header-entry-avatar" href="//space.bilibili.com/1"><img data-src="//i0.hdslb.com/face.jpg"></a></div>',
        '</div></div></div>',
      ].join(''),
    );
  }
  if (root) {
    parts.push(
      [
        '<div id="app"><div id="mirror-vdcon" class="video-container-v1">',
        '<div class="left-container"><div id="viewbox_report"><h1 class="video-title">标题</h1></div>',
        '<div id="playerWrap"><div id="bilibili-player"></div></div>',
        '<div id="v_desc"></div><div id="commentapp"></div></div>',
        '<div class="right-container"><div class="right-container-inner">',
        '<div class="up-panel-container"></div><div class="rcmd-tab"><div class="recommend-list-v1"></div></div>',
        '</div></div></div></div>',
      ].join(''),
    );
  }
  document.body.innerHTML = parts.join('');
}

describe('视频详情页（ADR 0059）：page:video', () => {
  it('锚点齐全 → 注入视频页 CSS（#mirror-vdcon / .video-page-card-small / .fixed-sidenav-storage）+ 顶栏宿主；不挂 resultbar', () => {
    setupVideoDom();
    const warn = vi.fn();
    const controller = createHomeBeautifyController({
      doc: document,
      page: 'video',
      tokensCss: TOKENS_CSS,
      warn,
    });
    controller.apply(makeState());

    expect(warn).not.toHaveBeenCalled();
    expect(document.documentElement.getAttribute('data-pluma-home-beautify')).toBe('on');
    expect(styleText()).toContain('#mirror-vdcon');
    expect(styleText()).toContain('.video-page-card-small');
    expect(styleText()).toContain('.fixed-sidenav-storage');
    expect(styleText()).not.toContain('.bili-feed4');
    expect(topbarHost()).not.toBeNull();
    expect(resultbar()).toBeNull();
    controller.dispose();
  });

  it('缺 #mirror-vdcon → warn 一次（含锚点名）+ 不注入 style / 属性 / 宿主', () => {
    setupVideoDom({ root: false });
    const warn = vi.fn();
    const controller = createHomeBeautifyController({
      doc: document,
      page: 'video',
      tokensCss: TOKENS_CSS,
      warn,
    });
    controller.apply(makeState());

    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain('#mirror-vdcon');
    expect(document.getElementById(STYLE_ID)).toBeNull();
    expect(document.documentElement.hasAttribute('data-pluma-home-beautify')).toBe(false);
    expect(topbarHost()).toBeNull();
    controller.dispose();
  });

  it('revoke → style / 根属性 / 宿主全部移除', () => {
    setupVideoDom();
    const controller = createHomeBeautifyController({
      doc: document,
      page: 'video',
      tokensCss: TOKENS_CSS,
      warn: vi.fn(),
    });
    controller.apply(makeState());
    expect(topbarHost()).not.toBeNull();
    controller.revoke();
    expect(document.getElementById(STYLE_ID)).toBeNull();
    expect(document.documentElement.hasAttribute('data-pluma-home-beautify')).toBe(false);
    expect(topbarHost()).toBeNull();
  });
});

function setupSpaceDom(options: { header?: boolean; root?: boolean } = {}): void {
  const header = options.header ?? true;
  const root = options.root ?? true;
  const parts: string[] = [];
  if (header) {
    parts.push(
      [
        '<header id="biliMainHeader" class="bili-header">',
        '<div class="bili-header__bar"><div class="left-entry"><a href="//www.bilibili.com">首页</a></div>',
        '<div class="right-entry"><a class="header-entry-avatar" href="//space.bilibili.com/1"><img data-src="//i0.hdslb.com/face.jpg"></a></div>',
        '</div></header>',
      ].join(''),
    );
  }
  parts.push(
    [
      '<div id="app"><div class="header space-header"></div><div class="nav-bar space-navbar"></div>',
      root ? '<main class="space-main route_home"><div class="space-home"></div></main>' : '',
      '</div>',
    ].join(''),
  );
  document.body.innerHTML = parts.join('');
}

describe('个人空间页（ADR 0060）：page:space', () => {
  it('detectBeautifyPage：space / search 子域与视频路径识别', () => {
    expect(
      detectBeautifyPage({
        location: {
          hostname: 'space.bilibili.com',
          pathname: '/2',
          href: 'https://space.bilibili.com/2',
        },
      } as unknown as Document),
    ).toBe('space');
    expect(
      detectBeautifyPage({
        location: {
          hostname: 'search.bilibili.com',
          pathname: '/all',
          href: 'https://search.bilibili.com/all',
        },
      } as unknown as Document),
    ).toBe('search');
    expect(
      detectBeautifyPage({
        location: {
          hostname: 'www.bilibili.com',
          pathname: '/video/BV1xx',
          href: 'https://www.bilibili.com/video/BV1xx',
        },
      } as unknown as Document),
    ).toBe('video');
  });

  it('锚点齐全（#biliMainHeader + .space-main）→ 注入空间页 CSS + 顶栏宿主；不挂 resultbar', () => {
    setupSpaceDom();
    const warn = vi.fn();
    const controller = createHomeBeautifyController({
      doc: document,
      page: 'space',
      tokensCss: TOKENS_CSS,
      warn,
    });
    controller.apply(makeState());

    expect(warn).not.toHaveBeenCalled();
    expect(document.documentElement.getAttribute('data-pluma-home-beautify')).toBe('on');
    expect(styleText()).toContain('.space-header');
    expect(styleText()).toContain('.space-navbar');
    expect(styleText()).toContain('.space-main');
    expect(styleText()).toContain('#biliMainHeader');
    expect(styleText()).not.toContain('.bili-feed4');
    expect(topbarHost()).not.toBeNull();
    expect(resultbar()).toBeNull();
    controller.dispose();
  });

  it('缺 #biliMainHeader → 有界等待（10s）后 warn 一次并放弃（fail-closed 零残留）', () => {
    vi.useFakeTimers();
    try {
      setupSpaceDom({ header: false });
      const warn = vi.fn();
      const controller = createHomeBeautifyController({
        doc: document,
        page: 'space',
        tokensCss: TOKENS_CSS,
        warn,
      });
      controller.apply(makeState());
      // 空间页是 CSR：不立即 warn，先挂有界观察器
      expect(warn).not.toHaveBeenCalled();
      // ADR 0071：CSS / 顶栏提前注入（不等锚点）；10s 内锚点仍缺才 warn + 撤回
      expect(document.getElementById(STYLE_ID)).not.toBeNull();
      vi.advanceTimersByTime(10_000);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0]?.[0])).toContain('#biliMainHeader');
      expect(document.getElementById(STYLE_ID)).toBeNull();
      expect(document.documentElement.hasAttribute('data-pluma-home-beautify')).toBe(false);
      expect(topbarHost()).toBeNull();
      controller.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('.space-main 晚于 load 渲染 → 观察器等到锚点齐全后自动注入', async () => {
    setupSpaceDom({ root: false });
    const warn = vi.fn();
    const controller = createHomeBeautifyController({
      doc: document,
      page: 'space',
      tokensCss: TOKENS_CSS,
      warn,
    });
    controller.apply(makeState());
    // ADR 0071：不再等锚点才注入 —— 样式/顶栏在 apply 当场就已就位
    expect(document.getElementById(STYLE_ID)).not.toBeNull();

    const main = document.createElement('main');
    main.className = 'space-main';
    document.getElementById('app')?.appendChild(main);
    await new Promise((r) => setTimeout(r, 0));

    expect(warn).not.toHaveBeenCalled();
    expect(document.documentElement.getAttribute('data-pluma-home-beautify')).toBe('on');
    expect(styleText()).toContain('.space-main');
    expect(topbarHost()).not.toBeNull();
    controller.dispose();
  });
});

function setupDynamicDom(options: { header?: boolean; root?: boolean } = {}): void {
  const header = options.header ?? true;
  const root = options.root ?? true;
  const parts: string[] = [];
  if (header) {
    parts.push(
      [
        '<div id="bili-header-container" class="z-top-container">',
        '<div class="bili-header bili-header--mini bili-header--fixed">',
        '<div class="bili-header__bar"><div class="left-entry"><a href="//www.bilibili.com">首页</a></div>',
        '<div class="right-entry"><a class="header-entry-mini" href="//space.bilibili.com/1"><img src="//i0.hdslb.com/face.jpg"></a></div>',
        '</div></div></div>',
      ].join(''),
    );
  }
  parts.push(
    [
      '<div id="app">',
      '<div class="bgc"></div><div class="bg"></div>',
      root
        ? '<div class="bili-dyn-home--member"><aside class="left"></aside><main></main><aside class="right"></aside></div>'
        : '',
      '</div>',
    ].join(''),
  );
  document.body.innerHTML = parts.join('');
}

describe('动态首页（ADR 0062）：page:dynamic', () => {
  it('detectBeautifyPage：t.bilibili.com → dynamic', () => {
    expect(
      detectBeautifyPage({
        location: {
          hostname: 't.bilibili.com',
          pathname: '/',
          href: 'https://t.bilibili.com/',
        },
      } as unknown as Document),
    ).toBe('dynamic');
  });

  it('锚点齐全（.bili-header + .bili-dyn-home--member）→ 注入动态页 CSS + 顶栏宿主；不挂 resultbar', () => {
    setupDynamicDom();
    const warn = vi.fn();
    const controller = createHomeBeautifyController({
      doc: document,
      page: 'dynamic',
      tokensCss: TOKENS_CSS,
      warn,
    });
    controller.apply(makeState());

    expect(warn).not.toHaveBeenCalled();
    expect(document.documentElement.getAttribute('data-pluma-home-beautify')).toBe('on');
    expect(styleText()).toContain('.bili-dyn-home--member');
    expect(styleText()).toContain('.bili-dyn-publishing');
    expect(styleText()).toContain('.bili-dyn-item');
    expect(styleText()).toContain('#bili-header-container');
    expect(styleText()).not.toContain('.bili-feed4');
    expect(topbarHost()).not.toBeNull();
    expect(resultbar()).toBeNull();
    controller.dispose();
  });

  it('缺 .bili-dyn-home--member → 有界等待（10s）后 warn 一次并放弃（fail-closed 零残留）', () => {
    vi.useFakeTimers();
    try {
      setupDynamicDom({ root: false });
      const warn = vi.fn();
      const controller = createHomeBeautifyController({
        doc: document,
        page: 'dynamic',
        tokensCss: TOKENS_CSS,
        warn,
      });
      controller.apply(makeState());
      // 动态首页是 CSR：不立即 warn，先挂有界观察器
      expect(warn).not.toHaveBeenCalled();
      // ADR 0071：CSS / 顶栏提前注入（不等锚点）；10s 内锚点仍缺才 warn + 撤回
      expect(document.getElementById(STYLE_ID)).not.toBeNull();
      vi.advanceTimersByTime(10_000);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0]?.[0])).toContain('.bili-dyn-home--member');
      expect(document.getElementById(STYLE_ID)).toBeNull();
      expect(document.documentElement.hasAttribute('data-pluma-home-beautify')).toBe(false);
      expect(topbarHost()).toBeNull();
      controller.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('.bili-dyn-home--member 晚于 load 渲染 → 观察器等到锚点齐全后自动注入', async () => {
    setupDynamicDom({ root: false });
    const warn = vi.fn();
    const controller = createHomeBeautifyController({
      doc: document,
      page: 'dynamic',
      tokensCss: TOKENS_CSS,
      warn,
    });
    controller.apply(makeState());
    // ADR 0071：不再等锚点才注入 —— 样式/顶栏在 apply 当场就已就位
    expect(document.getElementById(STYLE_ID)).not.toBeNull();

    const home = document.createElement('div');
    home.className = 'bili-dyn-home--member';
    document.getElementById('app')?.appendChild(home);
    await new Promise((r) => setTimeout(r, 0));

    expect(warn).not.toHaveBeenCalled();
    expect(document.documentElement.getAttribute('data-pluma-home-beautify')).toBe('on');
    expect(styleText()).toContain('.bili-dyn-home--member');
    expect(topbarHost()).not.toBeNull();
    controller.dispose();
  });
});

function setupDynamicDetailDom(
  options: { header?: boolean; root?: 'content' | 'opus' | 'none' } = {},
): void {
  const header = options.header ?? true;
  const root = options.root ?? 'content';
  const parts: string[] = [];
  if (header) {
    parts.push(
      [
        '<div id="bili-header-container">',
        '<div class="bili-header bili-header--mini bili-header--fixed">',
        '<div class="bili-header__bar"><div class="left-entry"><a href="//www.bilibili.com">首页</a></div>',
        '<div class="right-entry"><a class="header-entry-mini" href="//space.bilibili.com/1"><img src="//i0.hdslb.com/face.jpg"></a></div>',
        '</div></div></div>',
      ].join(''),
    );
  }
  const appParts: string[] = ['<div class="bgc"></div><div class="bg"></div>'];
  if (root === 'content') {
    appParts.push(
      [
        '<div class="content"><div class="card">',
        '<div class="bili-dyn-item"><div class="bili-dyn-item__main"></div></div>',
        '<div class="bili-tabs dyn-tabs"><div class="bili-tabs__header"></div></div>',
        '</div><div class="sidebar-wrap"><div class="side-toolbar"></div></div></div>',
      ].join(''),
    );
  } else if (root === 'opus') {
    appParts.push(
      [
        '<div class="opus-detail"><div class="bili-opus-view">',
        '<div class="opus-module-author"></div><div class="opus-module-content"></div>',
        '</div><div class="bili-tabs opus-tabs"><div class="bili-tabs__header"></div></div>',
        '<div class="right-sidebar-wrap"><div class="side-toolbar"></div></div></div>',
      ].join(''),
    );
  }
  parts.push(`<div id="app">${appParts.join('')}</div>`);
  document.body.innerHTML = parts.join('');
}

describe('动态详情页（ADR 0063）：page:dynamic-detail', () => {
  it('detectBeautifyPage：t 站详情 / www opus → dynamic-detail；t 站首页 → dynamic', () => {
    expect(
      detectBeautifyPage({
        location: {
          hostname: 't.bilibili.com',
          pathname: '/1285439082745299012',
          href: 'https://t.bilibili.com/1285439082745299012',
        },
      } as unknown as Document),
    ).toBe('dynamic-detail');
    expect(
      detectBeautifyPage({
        location: {
          hostname: 'www.bilibili.com',
          pathname: '/opus/1285439082745299012',
          href: 'https://www.bilibili.com/opus/1285439082745299012',
        },
      } as unknown as Document),
    ).toBe('dynamic-detail');
    expect(
      detectBeautifyPage({
        location: { hostname: 't.bilibili.com', pathname: '/', href: 'https://t.bilibili.com/' },
      } as unknown as Document),
    ).toBe('dynamic');
    expect(
      detectBeautifyPage({
        location: {
          hostname: 'www.bilibili.com',
          pathname: '/',
          href: 'https://www.bilibili.com/',
        },
      } as unknown as Document),
    ).toBe('home');
  });

  it('t 站锚点齐全（.bili-header + #app > .content）→ 注入详情页 CSS + 顶栏宿主；不挂 resultbar', () => {
    setupDynamicDetailDom({ root: 'content' });
    const warn = vi.fn();
    const controller = createHomeBeautifyController({
      doc: document,
      page: 'dynamic-detail',
      tokensCss: TOKENS_CSS,
      warn,
    });
    controller.apply(makeState());

    expect(warn).not.toHaveBeenCalled();
    expect(document.documentElement.getAttribute('data-pluma-home-beautify')).toBe('on');
    expect(styleText()).toContain('.bili-tabs');
    expect(styleText()).toContain('.side-toolbar__box');
    expect(styleText()).toContain('.comment-wrap');
    expect(styleText()).toContain('.bili-dyn-item');
    expect(styleText()).toContain('#bili-header-container');
    expect(topbarHost()).not.toBeNull();
    expect(resultbar()).toBeNull();
    controller.dispose();
  });

  it('www 站 opus 锚点齐全（.bili-header + #app > .opus-detail）→ 注入详情页 CSS + 顶栏宿主', () => {
    setupDynamicDetailDom({ root: 'opus' });
    const warn = vi.fn();
    const controller = createHomeBeautifyController({
      doc: document,
      page: 'dynamic-detail',
      tokensCss: TOKENS_CSS,
      warn,
    });
    controller.apply(makeState());

    expect(warn).not.toHaveBeenCalled();
    expect(document.documentElement.getAttribute('data-pluma-home-beautify')).toBe('on');
    expect(styleText()).toContain('.opus-detail');
    expect(styleText()).toContain('.opus-module-content');
    expect(styleText()).toContain('.side-toolbar__box');
    expect(topbarHost()).not.toBeNull();
    expect(resultbar()).toBeNull();
    controller.dispose();
  });

  it('缺详情页根 → 有界等待（10s）后 warn 一次并放弃（fail-closed 零残留）', () => {
    vi.useFakeTimers();
    try {
      setupDynamicDetailDom({ root: 'none' });
      const warn = vi.fn();
      const controller = createHomeBeautifyController({
        doc: document,
        page: 'dynamic-detail',
        tokensCss: TOKENS_CSS,
        warn,
      });
      controller.apply(makeState());
      expect(warn).not.toHaveBeenCalled();
      // ADR 0071：CSS / 顶栏提前注入（不等锚点）；10s 内锚点仍缺才 warn + 撤回
      expect(document.getElementById(STYLE_ID)).not.toBeNull();
      vi.advanceTimersByTime(10_000);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0]?.[0])).toContain('.opus-detail');
      expect(document.getElementById(STYLE_ID)).toBeNull();
      expect(document.documentElement.hasAttribute('data-pluma-home-beautify')).toBe(false);
      expect(topbarHost()).toBeNull();
      controller.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('详情页根晚于 load 渲染 → 观察器等到锚点齐全后自动注入', async () => {
    setupDynamicDetailDom({ root: 'none' });
    const warn = vi.fn();
    const controller = createHomeBeautifyController({
      doc: document,
      page: 'dynamic-detail',
      tokensCss: TOKENS_CSS,
      warn,
    });
    controller.apply(makeState());
    // ADR 0071：不再等锚点才注入 —— 样式/顶栏在 apply 当场就已就位
    expect(document.getElementById(STYLE_ID)).not.toBeNull();

    const content = document.createElement('div');
    content.className = 'content';
    document.getElementById('app')?.appendChild(content);
    await new Promise((r) => setTimeout(r, 0));

    expect(warn).not.toHaveBeenCalled();
    expect(document.documentElement.getAttribute('data-pluma-home-beautify')).toBe('on');
    expect(styleText()).toContain('.side-toolbar__box');
    expect(topbarHost()).not.toBeNull();
    controller.dispose();
  });
});

function setupHistoryDom(options: { header?: boolean; root?: boolean } = {}): void {
  const header = options.header ?? true;
  const root = options.root ?? true;
  const parts: string[] = [];
  if (header) {
    parts.push(
      [
        '<header id="biliMainHeader" class="bili-header bili-header--mini">',
        '<div class="bili-header__bar"><div class="left-entry"><a href="//www.bilibili.com">首页</a></div>',
        '<div class="right-entry"><a class="header-entry-mini" href="//space.bilibili.com/1"><img data-src="//i0.hdslb.com/face.jpg"></a></div>',
        '</div></header>',
      ].join(''),
    );
  }
  parts.push(
    [
      '<div id="app">',
      root
        ? [
            '<main class="history-record">',
            '<div class="main-head"><h1 class="main-title">历史记录</h1></div>',
            '<div class="main-breadcrumbs"><div class="breadcrumbs"></div></div>',
            '<div class="main-content"><div class="history-list"></div></div>',
            '</main>',
          ].join('')
        : '',
      '</div>',
    ].join(''),
  );
  document.body.innerHTML = parts.join('');
}

describe('历史记录页（ADR 0064）：page:history', () => {
  it('detectBeautifyPage：/history、/history/、/account/history → history；根路径仍是 home', () => {
    const pageOf = (pathname: string): string =>
      detectBeautifyPage({
        location: {
          hostname: 'www.bilibili.com',
          pathname,
          href: `https://www.bilibili.com${pathname}`,
        },
      } as unknown as Document);
    expect(pageOf('/history')).toBe('history');
    expect(pageOf('/history/')).toBe('history');
    expect(pageOf('/account/history')).toBe('history');
    expect(pageOf('/account/history/')).toBe('history');
    expect(pageOf('/')).toBe('home');
  });

  it('锚点齐全（#biliMainHeader + main.history-record）→ 注入历史页 CSS + 顶栏宿主；不挂 resultbar', () => {
    setupHistoryDom();
    const warn = vi.fn();
    const controller = createHomeBeautifyController({
      doc: document,
      page: 'history',
      tokensCss: TOKENS_CSS,
      warn,
    });
    controller.apply(makeState());

    expect(warn).not.toHaveBeenCalled();
    expect(document.documentElement.getAttribute('data-pluma-home-beautify')).toBe('on');
    expect(styleText()).toContain('#biliMainHeader');
    expect(styleText()).toContain('.main-breadcrumbs');
    expect(styleText()).toContain('.history-list');
    expect(styleText()).toContain('.section-cards.list-mode');
    expect(styleText()).toContain('#biliMainFooter');
    expect(topbarHost()).not.toBeNull();
    expect(resultbar()).toBeNull();
    controller.dispose();
  });

  it('缺历史页根（main.history-record）→ 有界等待（10s）后 warn 一次并放弃（fail-closed 零残留）', () => {
    vi.useFakeTimers();
    try {
      setupHistoryDom({ root: false });
      const warn = vi.fn();
      const controller = createHomeBeautifyController({
        doc: document,
        page: 'history',
        tokensCss: TOKENS_CSS,
        warn,
      });
      controller.apply(makeState());
      // 历史页是 CSR：不立即 warn，先挂有界观察器
      expect(warn).not.toHaveBeenCalled();
      // ADR 0071：CSS / 顶栏提前注入（不等锚点）；10s 内锚点仍缺才 warn + 撤回
      expect(document.getElementById(STYLE_ID)).not.toBeNull();
      expect(document.documentElement.getAttribute('data-pluma-home-beautify')).toBe('on');
      vi.advanceTimersByTime(10_000);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0]?.[0])).toContain('main.history-record');
      expect(document.getElementById(STYLE_ID)).toBeNull();
      expect(topbarHost()).toBeNull();
      controller.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('main.history-record 晚于 load 渲染 → 观察器等到锚点齐全后自动注入', async () => {
    setupHistoryDom({ root: false });
    const warn = vi.fn();
    const controller = createHomeBeautifyController({
      doc: document,
      page: 'history',
      tokensCss: TOKENS_CSS,
      warn,
    });
    controller.apply(makeState());
    // ADR 0071：不再等锚点才注入 —— 样式/顶栏在 apply 当场就已就位
    expect(document.getElementById(STYLE_ID)).not.toBeNull();

    const main = document.createElement('main');
    main.className = 'history-record';
    document.getElementById('app')?.appendChild(main);
    await new Promise((r) => setTimeout(r, 0));

    expect(warn).not.toHaveBeenCalled();
    expect(document.documentElement.getAttribute('data-pluma-home-beautify')).toBe('on');
    expect(styleText()).toContain('.main-breadcrumbs');
    expect(topbarHost()).not.toBeNull();
    controller.dispose();
  });
});

function setupLiveDom(options: { header?: boolean; root?: boolean } = {}): void {
  const header = options.header ?? true;
  const root = options.root ?? true;
  const nav = header
    ? [
        '<div class="link-navbar-ctnr">',
        '<nav class="link-navbar">',
        '<div id="main-ctnr" class="main-ctnr"></div>',
        '<div class="search-block"></div>',
        '<div class="right-part"><div class="user-panel"></div></div>',
        '</nav>',
        '</div>',
      ].join('')
    : '';
  document.body.innerHTML = root
    ? `<div class="live-room-app"><main class="app-content">${nav}<div class="app-body"></div></main></div>`
    : `<div id="app">${nav}</div>`;
}

describe('直播播放页（ADR 0065）：page:live', () => {
  it('detectBeautifyPage：live.bilibili.com/<房间号> 与 /blanc/<房间号> → live；直播首页 → home', () => {
    const pageOf = (pathname: string): string =>
      detectBeautifyPage({
        location: {
          hostname: 'live.bilibili.com',
          pathname,
          href: `https://live.bilibili.com${pathname}`,
        },
      } as unknown as Document);
    expect(pageOf('/6')).toBe('live');
    expect(pageOf('/6/')).toBe('live');
    expect(pageOf('/blanc/1931165170')).toBe('live');
    expect(pageOf('/')).toBe('home');
    expect(pageOf('/p/eden/area-tags')).toBe('home');
    expect(pageOf('/6/abc')).toBe('home');
  });

  it('锚点齐全（.link-navbar + .live-room-app）→ 注入直播页 CSS + 内联 Pluma 入口；不挂 Shadow 顶栏 / resultbar', () => {
    setupLiveDom();
    const warn = vi.fn();
    const controller = createHomeBeautifyController({
      doc: document,
      page: 'live',
      tokensCss: TOKENS_CSS,
      warn,
    });
    controller.apply(makeState());

    expect(warn).not.toHaveBeenCalled();
    expect(document.documentElement.getAttribute('data-pluma-home-beautify')).toBe('on');
    expect(styleText()).toContain('.live-room-app .link-navbar');
    expect(styleText()).toContain('#head-info-vm');
    expect(styleText()).toContain('#aside-area-vm .chat-item.has-bubble');
    expect(styleText()).toContain('.room-feed .new-tabs');
    expect(styleText()).toContain('#pluma-live-entry');
    // 直播页不替换 Shadow 顶栏、不挂 resultbar；改挂内联 Pluma 入口并置 inline-entry 属性（面板隐藏胶囊）
    expect(topbarHost()).toBeNull();
    expect(resultbar()).toBeNull();
    const entry = document.getElementById('pluma-live-entry');
    expect(entry).not.toBeNull();
    expect(entry?.parentElement?.classList.contains('right-part')).toBe(true);
    expect(document.documentElement.hasAttribute('data-pluma-panel-inline-entry')).toBe(true);

    // 关闭 → 零残留（入口 / 属性 / 样式 / 根属性全清）
    controller.revoke();
    expect(document.getElementById('pluma-live-entry')).toBeNull();
    expect(document.documentElement.hasAttribute('data-pluma-panel-inline-entry')).toBe(false);
    expect(document.getElementById(STYLE_ID)).toBeNull();
    expect(document.documentElement.hasAttribute('data-pluma-home-beautify')).toBe(false);
    controller.dispose();
  });

  it('缺直播页根（.live-room-app）→ 有界等待（10s）后 warn 一次并放弃（fail-closed 零残留）', () => {
    vi.useFakeTimers();
    try {
      setupLiveDom({ root: false });
      const warn = vi.fn();
      const controller = createHomeBeautifyController({
        doc: document,
        page: 'live',
        tokensCss: TOKENS_CSS,
        warn,
      });
      controller.apply(makeState());
      expect(warn).not.toHaveBeenCalled();
      // ADR 0071：CSS 提前注入；入口按钮等页面根出现后才插（避免被框架水合覆盖）
      expect(document.getElementById(STYLE_ID)).not.toBeNull();
      expect(document.getElementById('pluma-live-entry')).toBeNull();
      vi.advanceTimersByTime(10_000);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0]?.[0])).toContain('.live-room-app');
      expect(document.getElementById(STYLE_ID)).toBeNull();
      expect(document.getElementById('pluma-live-entry')).toBeNull();
      controller.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('.live-room-app 晚于 load 渲染 → 观察器等到锚点齐全后自动注入并挂入口', async () => {
    setupLiveDom({ root: false });
    const warn = vi.fn();
    const controller = createHomeBeautifyController({
      doc: document,
      page: 'live',
      tokensCss: TOKENS_CSS,
      warn,
    });
    controller.apply(makeState());
    // ADR 0071：不再等锚点才注入 —— 样式/顶栏在 apply 当场就已就位
    expect(document.getElementById(STYLE_ID)).not.toBeNull();

    const root = document.createElement('div');
    root.className = 'live-room-app';
    root.innerHTML =
      '<nav class="link-navbar"><div class="right-part"><div class="user-panel"></div></div></nav>';
    document.body.appendChild(root);
    await new Promise((r) => setTimeout(r, 0));

    expect(warn).not.toHaveBeenCalled();
    expect(document.documentElement.getAttribute('data-pluma-home-beautify')).toBe('on');
    expect(styleText()).toContain('.live-room-app .link-navbar');
    expect(document.getElementById('pluma-live-entry')).not.toBeNull();
    expect(document.documentElement.hasAttribute('data-pluma-panel-inline-entry')).toBe(true);
    controller.dispose();
  });
});

describe('消息中心页（ADR 0070）：page:message', () => {
  function setupMessageDom() {
    document.body.innerHTML = [
      '<header id="message-pc-header"><div class="bili-header bili-header--mini"></div></header>',
      '<div id="app">',
      '<div class="message-bgc"></div><div class="message-bg"></div>',
      '<div class="message-layout"><aside class="message-aside"></aside><main class="message-main"></main></div>',
      '</div>',
    ].join('');
  }

  it('detectBeautifyPage：message.bilibili.com 任意哈希路由 → message', () => {
    const pageOf = (href: string): string =>
      detectBeautifyPage({
        location: {
          hostname: 'message.bilibili.com',
          pathname: '/',
          href,
        },
      } as unknown as Document);
    expect(pageOf('https://message.bilibili.com/#/whisper')).toBe('message');
    expect(pageOf('https://message.bilibili.com/#/reply')).toBe('message');
    expect(pageOf('https://message.bilibili.com/#/config')).toBe('message');
  });

  it('锚点齐全（#message-pc-header + .message-layout）→ 注入消息页 CSS + Shadow 顶栏，隐藏原 header', () => {
    setupMessageDom();
    const warn = vi.fn();
    const controller = createHomeBeautifyController({
      doc: document,
      page: 'message',
      tokensCss: TOKENS_CSS,
      warn,
    });
    controller.apply(makeState());
    expect(warn).not.toHaveBeenCalled();
    expect(document.documentElement.getAttribute('data-pluma-home-beautify')).toBe('on');
    expect(styleText()).toContain('#message-pc-header');
    expect(styleText()).toContain('.message-layout');
    expect(document.getElementById('pluma-home-topbar-host')).not.toBeNull();
    controller.dispose();
    expect(document.getElementById('pluma-home-topbar-host')).toBeNull();
    expect(document.documentElement.hasAttribute('data-pluma-home-beautify')).toBe(false);
  });
});

describe('ADR 0071：提前注入与启动期细节', () => {
  it('header 尚未解析（loading）→ apply 当场就挂样式 / 根属性 / 顶栏，且不 warn', () => {
    document.body.innerHTML = '<div class="bili-feed4"></div>';
    setReadyState('loading');
    const warn = vi.fn();
    const controller = createHomeBeautifyController({ doc: document, tokensCss: TOKENS_CSS, warn });
    controller.apply(makeState());

    expect(warn).not.toHaveBeenCalled();
    expect(document.documentElement.getAttribute('data-pluma-home-beautify')).toBe('on');
    expect(document.getElementById(STYLE_ID)).not.toBeNull();
    expect(topbarHost()).not.toBeNull();

    controller.dispose();
  });

  it('解析期 head 追加 B站 link 后，美化 style 被挪回 head 末尾（保持级联顺序）', async () => {
    setupHomeDom();
    setReadyState('loading');
    const controller = createHomeBeautifyController({
      doc: document,
      tokensCss: TOKENS_CSS,
      warn: vi.fn(),
    });
    controller.apply(makeState());
    const style = document.getElementById(STYLE_ID);
    expect(style).not.toBeNull();

    const link = document.createElement('link');
    link.rel = 'stylesheet';
    document.head.appendChild(link);
    await new Promise((r) => setTimeout(r, 0));

    expect(document.head.lastElementChild).toBe(style);
    controller.dispose();
  });

  it('ADR 0072：重复 apply 相同设置不重写 style 文本；设置变化才重建', () => {
    setupHomeDom();
    const controller = createHomeBeautifyController({
      doc: document,
      tokensCss: TOKENS_CSS,
      warn: vi.fn(),
    });
    controller.apply(makeState({ cardRadius: 12 }));
    const style = document.getElementById(STYLE_ID);
    expect(style).not.toBeNull();
    if (!style) return;

    style.textContent = 'sentinel';
    controller.apply(makeState({ cardRadius: 12 }));
    expect(style.textContent).toBe('sentinel');

    controller.apply(makeState({ cardRadius: 20 }));
    expect(style.textContent).not.toBe('sentinel');
    expect(style.textContent).toContain('--pluma-home-card-radius: 20px;');
    controller.dispose();
  });
});
