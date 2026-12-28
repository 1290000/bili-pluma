// @vitest-environment jsdom

/**
 * 播放页编排单测（架构 §8.1 / T02 验收 2~5、T05 验收 1）。
 *
 * ## 用什么替身
 *
 * 引擎 / 宿主 / storage / parsePlayPage 全部 mock：本文件测的是**编排**（谁在何时
 * 被调、传了什么），不是渲染算法本身。真实引擎的 canvas 行为在真机 bsk 里验。
 *
 * ## 反例（AGENTS §1.5）
 *
 * - `resolveAmbilightDisplayMode()` 全屏改成返回 `'fullscreen'` → 「全屏→null」必红；
 * - controller 把 `hostParent` 改回 `document.body` → 「hostParent=shadow」必红；
 * - `destroy()` 漏掉 engine.destroy / abort / disconnect → 「彻底释放」必红。
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  AmbilightController,
  canSampleVideoFrame,
  findTargetVideo,
  isAmbilightSupportedUrl,
  isLiveRoomUrl,
  isMiniPlayerActive,
  resolveAmbilightDisplayMode,
} from '../../../../src/content/ambilight/controller';
import { AMBILIGHT_FADE_OUT_MS } from '../../../../src/content/ambilight/constants';
import { AMBILIGHT_CSS } from '../../../../src/content/ambilight/css';
import {
  AMBILIGHT_DIFFUSION_KEY,
  AMBILIGHT_ENABLED_KEY,
} from '../../../../src/platform/storage/ui-prefs-store';
import type { AmbilightEngineOptions } from '../../../../src/content/ambilight/upstream/types';

/** parsePlayPage 替身的最小返回形状（本文件只关心 kind） */
type PlayInfoStub = { kind: string; bvid?: string; p?: number };

/** 假引擎实例上要断言的方法 */
type EngineStub = {
  bindVideo: ReturnType<typeof vi.fn>;
  updateOptions: ReturnType<typeof vi.fn>;
  setDisplayMode: ReturnType<typeof vi.fn>;
  setHidden: ReturnType<typeof vi.fn>;
  setSleeping: ReturnType<typeof vi.fn>;
  invalidate: ReturnType<typeof vi.fn>;
  handleScroll: ReturnType<typeof vi.fn>;
  destroy: ReturnType<typeof vi.fn>;
};

/**
 * vi.mock 工厂会被提升到 import 之前，所以替身对象必须用 vi.hoisted 先建。
 */
const mocks = vi.hoisted(() => ({
  readEnabled: vi.fn(async (): Promise<boolean> => false),
  readDiffusion: vi.fn(async (): Promise<'gaussian' | 'poisson'> => 'gaussian'),
  parsePlayPage: vi.fn((_url: string): PlayInfoStub | null => ({
    kind: 'video',
    bvid: 'BV1xx411c7mD',
    p: 1,
  })),
  ensureHost: vi.fn(
    (_tokensCss: string, _css: string, _options?: unknown): ShadowRoot => ({}) as ShadowRoot,
  ),
  removeHost: vi.fn(),
  mountLoadingGlow: vi.fn((_shadow?: unknown, _rect?: unknown, _mode?: unknown) => true),
  removeLoadingGlow: vi.fn(),
  hasLoadingGlow: vi.fn(() => false),
  engineCtor: vi.fn(),
  instances: [] as EngineStub[],
}));

vi.mock('@shared/utils/video-page', () => ({
  parsePlayPage: (url: string) => mocks.parsePlayPage(url),
}));

vi.mock('@platform/storage/ui-prefs-store', () => ({
  AMBILIGHT_ENABLED_KEY: 'pluma:ambilight-enabled',
  AMBILIGHT_DIFFUSION_KEY: 'pluma:ambilight-diffusion',
  readAmbilightEnabled: () => mocks.readEnabled(),
  readAmbilightDiffusion: () => mocks.readDiffusion(),
}));

vi.mock('../../../../src/content/ambilight/host', () => ({
  ensureAmbilightHost: (tokensCss: string, css: string, options?: unknown) =>
    options === undefined
      ? mocks.ensureHost(tokensCss, css)
      : mocks.ensureHost(tokensCss, css, options),
  removeAmbilightHost: () => mocks.removeHost(),
  isAmbilightHostMounted: () => false,
}));

vi.mock('../../../../src/content/ambilight/loading-glow', () => ({
  mountLoadingGlow: (shadow: unknown, rect: unknown, mode: unknown) =>
    mocks.mountLoadingGlow(shadow, rect, mode),
  removeLoadingGlow: (shadow: unknown, immediate: unknown) =>
    mocks.removeLoadingGlow(shadow, immediate),
  hasLoadingGlow: () => mocks.hasLoadingGlow(),
}));

vi.mock('../../../../src/content/ambilight/upstream/ambilightEngine', () => ({
  AmbilightEngine: class {
    bindVideo = vi.fn();
    unbindVideo = vi.fn();
    updateOptions = vi.fn();
    setDisplayMode = vi.fn();
    setHidden = vi.fn();
    setSleeping = vi.fn();
    invalidate = vi.fn();
    handleScroll = vi.fn();
    destroy = vi.fn();

    constructor(...args: unknown[]) {
      mocks.engineCtor(...args);
      mocks.instances.push(this as unknown as EngineStub);
    }
  },
}));

/** ensureAmbilightHost 替身固定的返回值：断言 hostParent 必须就是它 */
const SHADOW_STUB = { description: 'closed-shadow' } as unknown as ShadowRoot;

/** 一个可定义 readyState / videoWidth 的假视频（jsdom 里这两个是只读 getter） */
function makeVideo(
  options: {
    readyState?: number;
    videoWidth?: number;
    connected?: boolean;
    inPlayer?: boolean;
    width?: number;
  } = {},
): HTMLVideoElement {
  const video = document.createElement('video');
  // jsdom 里 getBoundingClientRect 默认 0 尺寸；占位层需要非零矩形才算挂载成功
  const w = options.width ?? 800;
  video.getBoundingClientRect = () =>
    ({
      left: 40,
      top: 100,
      width: w,
      height: w > 0 ? 450 : 0,
      right: 40 + w,
      bottom: 100 + (w > 0 ? 450 : 0),
      x: 40,
      y: 100,
      toJSON: () => ({}),
    }) as DOMRect;
  Object.defineProperty(video, 'readyState', {
    configurable: true,
    value: options.readyState ?? 4,
  });
  Object.defineProperty(video, 'videoWidth', {
    configurable: true,
    value: options.videoWidth ?? 1920,
  });

  if (options.inPlayer) {
    const container = document.createElement('div');
    container.className = 'bpx-player-container';
    document.body.appendChild(container);
    container.appendChild(video);
  } else if (options.connected !== false) {
    document.body.appendChild(video);
  }
  return video;
}

/** 2D context 替身；throwsOnRead 模拟跨域污染后的 SecurityError */
function fakeContext(throwsOnRead = false): CanvasRenderingContext2D {
  return {
    drawImage: vi.fn(),
    getImageData: vi.fn(() => {
      if (throwsOnRead) throw new DOMException('tainted', 'SecurityError');
      return { data: new Uint8ClampedArray(4), width: 1, height: 1 };
    }),
  } as unknown as CanvasRenderingContext2D;
}

function firstEngine(): EngineStub {
  const engine = mocks.instances[0];
  if (!engine) throw new Error('用例前提：引擎应当已被创建');
  return engine;
}

/** 开启开关 + init，返回 controller */
async function mountEnabled(): Promise<AmbilightController> {
  mocks.readEnabled.mockResolvedValue(true);
  const controller = new AmbilightController(':root{--pluma-token:red;}');
  await controller.init();
  return controller;
}

beforeEach(() => {
  document.body.replaceChildren();
  mocks.instances.length = 0;
  vi.clearAllMocks();
  mocks.readEnabled.mockResolvedValue(false);
  mocks.readDiffusion.mockResolvedValue('gaussian');
  mocks.parsePlayPage.mockReturnValue({ kind: 'video', bvid: 'BV1xx411c7mD', p: 1 });
  mocks.ensureHost.mockReturnValue(SHADOW_STUB);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => fakeContext());
});

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe('★★ resolveAmbilightDisplayMode：纯函数穷举', () => {
  const base = { fullscreen: false, mini: false, screen: null, pgcWide: false };

  it('★★★ 全屏 → null（调用方 teardown；上游 stage 路径永不进入）', () => {
    expect(resolveAmbilightDisplayMode({ ...base, fullscreen: true, screen: 'wide' })).toBeNull();
  });

  it('mini → mini', () => {
    expect(resolveAmbilightDisplayMode({ ...base, mini: true })).toBe('mini');
  });

  it('data-screen=wide → theater', () => {
    expect(resolveAmbilightDisplayMode({ ...base, screen: 'wide' })).toBe('theater');
  });

  it('PGC .home-container.wide → theater', () => {
    expect(resolveAmbilightDisplayMode({ ...base, pgcWide: true })).toBe('theater');
  });

  it('普通播放器 → normal', () => {
    expect(resolveAmbilightDisplayMode(base)).toBe('normal');
  });

  it('★★ 返回值域只有 normal/theater/mini/null，绝无 fullscreen', () => {
    const results = [
      resolveAmbilightDisplayMode(base),
      resolveAmbilightDisplayMode({ ...base, fullscreen: true }),
      resolveAmbilightDisplayMode({ ...base, mini: true }),
      resolveAmbilightDisplayMode({ ...base, screen: 'wide' }),
      resolveAmbilightDisplayMode({ ...base, pgcWide: true }),
    ];
    for (const result of results) {
      expect([null, 'normal', 'theater', 'mini']).toContain(result);
    }
    expect(results).not.toContain('fullscreen');
  });

  it('★★ 源码中不出现 /video/、/bangumi/play/ 字面量，也不调 fullscreen 舞台', () => {
    const source = readFileSync(join(process.cwd(), 'src/content/ambilight/controller.ts'), 'utf8');
    expect(source).not.toMatch(/\/video\//);
    expect(source).not.toMatch(/\/bangumi\/play\//);
    expect(source).not.toContain("setDisplayMode('fullscreen')");
  });
});

describe('★★ canSampleVideoFrame：1×1 能力探测静默降级（R10）', () => {
  it('readyState < 2 → false', () => {
    expect(canSampleVideoFrame(makeVideo({ readyState: 1 }))).toBe(false);
  });

  it('videoWidth = 0 → false', () => {
    expect(canSampleVideoFrame(makeVideo({ videoWidth: 0 }))).toBe(false);
  });

  it('未插入页面的 video → false', () => {
    expect(canSampleVideoFrame(makeVideo({ connected: false }))).toBe(false);
  });

  it('getContext 返回 null → false，不抛', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    expect(() => canSampleVideoFrame(makeVideo())).not.toThrow();
    expect(canSampleVideoFrame(makeVideo())).toBe(false);
  });

  it('★★ getImageData 抛 SecurityError（跨域污染）→ false，不抛异常', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => fakeContext(true));
    expect(() => canSampleVideoFrame(makeVideo())).not.toThrow();
    expect(canSampleVideoFrame(makeVideo())).toBe(false);
  });

  it('已解码出帧的 video → true', () => {
    expect(canSampleVideoFrame(makeVideo())).toBe(true);
  });
});

describe('视频发现与小窗判据（架构 §8.1）', () => {
  it('findTargetVideo 优先播放器容器里的视频，不命中广告视频', () => {
    const playerVideo = makeVideo({ inPlayer: true });
    makeVideo({ connected: true }); // 后插的"广告"视频
    expect(findTargetVideo()).toBe(playerVideo);
  });

  it('没有可采样的 video → findTargetVideo 返回 null', () => {
    expect(findTargetVideo()).toBeNull();
  });

  it('data-screen=mini → isMiniPlayerActive true', () => {
    const container = document.createElement('div');
    container.className = 'bpx-player-container';
    container.setAttribute('data-screen', 'mini');
    document.body.appendChild(container);
    expect(isMiniPlayerActive(container, null)).toBe(true);
  });

  it('无小窗标记 → isMiniPlayerActive false', () => {
    expect(isMiniPlayerActive(null, null)).toBe(false);
  });
});

describe('★★★ AmbilightController：启停 / 热切换 / 彻底释放', () => {
  it('★ 播放页开启 → 建 shadow 宿主 + 引擎；backdropProbe=null，hostParent=shadow', async () => {
    makeVideo({ inPlayer: true });
    const controller = await mountEnabled();

    expect(mocks.ensureHost).toHaveBeenCalledWith(':root{--pluma-token:red;}', AMBILIGHT_CSS);
    expect(mocks.engineCtor).toHaveBeenCalledTimes(1);

    const args = mocks.engineCtor.mock.calls[0];
    expect(args).toBeDefined();
    const options = args?.[0] as AmbilightEngineOptions;
    expect(options.enabled).toBe(true);
    expect(options.fps).toBe(30);
    expect(options.spread).toBe(40);
    expect(args?.[1], 'backdropProbe 本次必须传 null').toBeNull();
    expect(args?.[2], 'hostParent 必须是我们的 shadow，不能是 document.body').toBe(SHADOW_STUB);

    expect(firstEngine().bindVideo).toHaveBeenCalledTimes(1);
    expect(firstEngine().setDisplayMode).toHaveBeenCalledWith('normal');

    controller.destroy();
  });

  it('★★★ 关闭开关（storage 路径）不得调 updateOptions——否则 wakeAfterLayout 清掉淡出（真机根因）', async () => {
    makeVideo({ inPlayer: true });
    const controller = await mountEnabled();
    const engine = firstEngine();

    // 真实用户路径：storage.onChanged enabled:false（不是调试桥 setEnabled）
    controller.onStorageChanged({ [AMBILIGHT_ENABLED_KEY]: { newValue: false } }, 'local');

    /**
     * 🔁 反向验证（2026-12-20 QA 真机根因）：把 controller.ts:168 的
     * `if (this.engine && this.enabled)` 去掉 `&& this.enabled` 改回无条件调用 → 本条必红。
     * 真机证据：updateOptions 末尾 invalidate(true) 在下一帧 wakeAfterLayout() 清掉
     * teardown 刚加的 is-sleeping，opacity 全程 1、is-sleeping 仅 1 帧，520ms 后整层摘宿主。
     */
    expect(
      engine.updateOptions,
      '关开关时 updateOptions 会经 invalidate→wakeAfterLayout 清掉 is-sleeping，抵消淡出',
    ).not.toHaveBeenCalled();
    expect(engine.setSleeping, '淡出仍须触发').toHaveBeenCalledWith(true);

    controller.destroy();
  });

  it('★★ 算法切换走 updateOptions，不重建引擎、不碰其他锁死参数', async () => {
    makeVideo({ inPlayer: true });
    const controller = await mountEnabled();
    const engine = firstEngine();

    controller.onStorageChanged({ [AMBILIGHT_DIFFUSION_KEY]: { newValue: 'poisson' } }, 'local');

    expect(engine.updateOptions).toHaveBeenCalledWith({ diffusion: 'poisson' });
    expect(mocks.engineCtor).toHaveBeenCalledTimes(1);
    expect(firstEngine()).toBe(engine);

    controller.destroy();
  });

  it('★ 非法算法字符串收敛到默认 poisson，不把脏值喂给引擎', async () => {
    makeVideo({ inPlayer: true });
    const controller = await mountEnabled();

    controller.onStorageChanged({ [AMBILIGHT_DIFFUSION_KEY]: { newValue: 'POISSON' } }, 'local');

    expect(firstEngine().updateOptions).toHaveBeenCalledWith({ diffusion: 'poisson' });
    controller.destroy();
  });

  it('★★ 非播放页 / 无视频 → 静默不挂载、不报错', async () => {
    mocks.parsePlayPage.mockReturnValue(null);
    const controller = await mountEnabled();
    expect(mocks.ensureHost).not.toHaveBeenCalled();
    expect(mocks.engineCtor).not.toHaveBeenCalled();
    controller.destroy();
  });

  it('★★★ 加载期（video 存在但未解码出帧）→ 挂黑色占位光晕，不建引擎', async () => {
    // readyState=1：findTargetVideo 要求 >=1 能找到，但 canSampleVideoFrame 要求 >=2 → 不可采样
    makeVideo({ readyState: 1, inPlayer: true });
    const controller = await mountEnabled();

    expect(mocks.mountLoadingGlow, '加载期应挂占位层').toHaveBeenCalled();
    expect(mocks.engineCtor, '加载期不该建引擎').not.toHaveBeenCalled();
    controller.destroy();
  });

  it('★★★ 加载期有 video 元素但 readyState=0 → 仍挂占位（findVideoElement 宽松发现）', async () => {
    makeVideo({ readyState: 0, inPlayer: true });
    const controller = await mountEnabled();
    expect(mocks.mountLoadingGlow).toHaveBeenCalled();
    expect(mocks.engineCtor).not.toHaveBeenCalled();
    controller.destroy();
  });

  it('★★★ 黑框已出现但 video 元素还没创建 → 用黑框几何挂占位（用户核心场景）', async () => {
    // 只放播放器黑框，不放任何 video —— 模拟「黑框出现但视频元素尚未插入」
    const box = document.createElement('div');
    box.className = 'bpx-player-container';
    // jsdom 里 getBoundingClientRect 默认 0 尺寸，桩一个非零矩形让占位层挂上
    box.getBoundingClientRect = () =>
      ({
        left: 40,
        top: 100,
        width: 800,
        height: 450,
        right: 840,
        bottom: 550,
        x: 40,
        y: 100,
        toJSON: () => ({}),
      }) as DOMRect;
    document.body.appendChild(box);

    const controller = await mountEnabled();
    expect(mocks.mountLoadingGlow, '黑框出现就该挂占位层，不等 video').toHaveBeenCalled();
    expect(mocks.engineCtor, '还没有视频时不建引擎').not.toHaveBeenCalled();
    controller.destroy();
  });

  it('★★★ video 存在但尺寸为 0（还没布局）→ 退化用黑框几何挂占位', async () => {
    // video 元素在但尺寸 0，黑框有尺寸 —— 模拟「黑框出现、video 尚未布局」
    makeVideo({ readyState: 0, inPlayer: false, width: 0 });
    const box = document.createElement('div');
    box.className = 'bpx-player-container';
    box.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        width: 900,
        height: 500,
        right: 900,
        bottom: 500,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
    document.body.appendChild(box);

    const controller = await mountEnabled();
    expect(mocks.mountLoadingGlow, '应挂占位').toHaveBeenCalled();
    // 断言用的是黑框的几何（width=900），不是未布局 video 的 width=0
    const rectArg = mocks.mountLoadingGlow.mock.calls[0]?.[1] as { width: number } | undefined;
    expect(rectArg?.width, '应该用黑框几何而非 0 尺寸 video').toBe(900);
    controller.destroy();
  });

  it('★★ 出帧（readyState>=2）→ 淡出占位层并建引擎', async () => {
    const video = makeVideo({ readyState: 1, inPlayer: true });
    const controller = await mountEnabled();
    expect(mocks.mountLoadingGlow).toHaveBeenCalled();
    expect(mocks.engineCtor).not.toHaveBeenCalled();

    // 视频解码出帧
    Object.defineProperty(video, 'readyState', { configurable: true, value: 4 });
    mocks.removeLoadingGlow.mockClear();
    controller.sync();

    expect(mocks.removeLoadingGlow, '出帧后应淡出占位层').toHaveBeenCalled();
    expect(mocks.engineCtor).toHaveBeenCalledTimes(1);
    controller.destroy();
  });

  it('★★★ 总开关关闭 → 先淡出（setSleeping(true)），到期后才 destroy + 摘宿主', async () => {
    vi.useFakeTimers();
    try {
      makeVideo({ inPlayer: true });
      const controller = await mountEnabled();
      expect(mocks.engineCtor).toHaveBeenCalledTimes(1);
      const engine = firstEngine();

      controller.onStorageChanged({ [AMBILIGHT_ENABLED_KEY]: { newValue: false } }, 'local');

      // 阶段 1：只触发淡出，DOM 与引擎都还在（避免瞬间跳变）
      expect(engine.setSleeping, '应先触发 CSS 淡出').toHaveBeenCalledWith(true);
      expect(engine.destroy, '淡出未结束前不能 destroy').not.toHaveBeenCalled();
      expect(mocks.removeHost, '淡出未结束前不能摘宿主').not.toHaveBeenCalled();

      // 阶段 2：淡出时长过后才真正移除
      vi.advanceTimersByTime(AMBILIGHT_FADE_OUT_MS);
      expect(engine.destroy, '淡出到期后必须 destroy').toHaveBeenCalledTimes(1);
      expect(mocks.removeHost, '淡出到期后必须摘宿主').toHaveBeenCalled();

      controller.destroy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('★★ 淡出期间重新开启 → 取消待销毁并唤醒引擎，不重建', async () => {
    vi.useFakeTimers();
    try {
      makeVideo({ inPlayer: true });
      const controller = await mountEnabled();
      const engine = firstEngine();

      controller.onStorageChanged({ [AMBILIGHT_ENABLED_KEY]: { newValue: false } }, 'local');
      expect(engine.setSleeping).toHaveBeenCalledWith(true);

      // 淡出没走完就被重新打开
      controller.onStorageChanged({ [AMBILIGHT_ENABLED_KEY]: { newValue: true } }, 'local');
      expect(engine.setSleeping).toHaveBeenLastCalledWith(false);

      // 再推进时间也不该销毁（定时器已取消）
      vi.advanceTimersByTime(1000);
      expect(engine.destroy).not.toHaveBeenCalled();
      expect(mocks.removeHost).not.toHaveBeenCalled();
      expect(mocks.engineCtor).toHaveBeenCalledTimes(1);

      controller.destroy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('★★★ destroy 后 rAF 停、宿主摘除、abort/disconnect，且不再产生新帧', async () => {
    makeVideo({ inPlayer: true });
    const abortSpy = vi.spyOn(AbortController.prototype, 'abort');
    const disconnectSpy = vi.spyOn(MutationObserver.prototype, 'disconnect');

    const controller = await mountEnabled();
    const engine = firstEngine();
    // 前提：容器存在 ⇒ observePlayerContainer 真的创建了 observer
    expect(document.querySelector('.bpx-player-container')).not.toBeNull();

    controller.destroy();

    expect(engine.destroy, '引擎 destroy 没调 → rAF 仍在跑').toHaveBeenCalledTimes(1);
    expect(mocks.removeHost, '宿主没摘 → 页面残留光晕层').toHaveBeenCalledTimes(1);
    expect(abortSpy, 'AbortController 没有 abort').toHaveBeenCalled();
    expect(disconnectSpy, 'MutationObserver 没有 disconnect').toHaveBeenCalled();

    const ctorCalls = mocks.engineCtor.mock.calls.length;
    const invalidateCalls = engine.invalidate.mock.calls.length;
    controller.sync();
    controller.setEnabled(true);
    controller.setDiffusion('poisson');
    expect(mocks.engineCtor, 'destroy 后不该再建引擎').toHaveBeenCalledTimes(ctorCalls);
    expect(engine.invalidate, 'destroy 后不该再产生新帧').toHaveBeenCalledTimes(invalidateCalls);
  });
});

describe('★★★ 消失路径一律淡出：is-sleeping-immediate 不得 transition:none（真机根因）', () => {
  /** 取 CSS 里 is-sleeping-immediate 规则块（去掉注释后匹配，避免注释里的 transition:none 文字误伤） */
  function immediateRuleBlock(): string {
    const noComments = AMBILIGHT_CSS.replace(/\/\*[\s\S]*?\*\//g, '');
    const match = noComments.match(/\.bewly-ambilight-host\.is-sleeping-immediate\s*\{([^}]*)\}/);
    return match?.[1] ?? '';
  }

  it('★★★ immediate 路径必须保留 opacity 过渡，禁止 transition:none', () => {
    const block = immediateRuleBlock();
    expect(block, 'CSS 必须存在 .is-sleeping-immediate 规则块').not.toBe('');
    /**
     * 🔁 反向验证（2026-12-20 真机根因）：把 css.ts 的 is-sleeping-immediate 改回
     * `transition: none !important` → 本条必红。真机 rAF 采样证据：
     *   - 滚出视口 + 高斯：先淡到 0.8，引擎补上 immediate 后 opacity 瞬间跳 0；
     *   - 滚出视口 + 泊松：opacity 1 直接跳 0，全程 immediate、零淡出（用户报「尤其泊松」）。
     * 两者都是 transition:none 抹掉淡出造成的跳变。
     */
    expect(block, 'immediate 路径不得 transition:none（会瞬间跳 0）').not.toMatch(
      /transition\s*:\s*none/i,
    );
    expect(block, 'immediate 路径必须继续声明 opacity 过渡').toMatch(/transition[^;]*opacity/i);
    expect(block, 'immediate 路径必须继续声明 visibility 过渡').toMatch(
      /transition[^;]*visibility/i,
    );
  });

  it('★★ 基础规则与 immediate 规则的淡出时长一致，且都短于销毁常量', () => {
    // 去掉注释后，所有 `opacity <n>ms` 的出现处都应是同一个时长
    const noComments = AMBILIGHT_CSS.replace(/\/\*[\s\S]*?\*\//g, '');
    const durations = Array.from(noComments.matchAll(/opacity\s+(\d+)ms/g), (m) => Number(m[1]));
    expect(
      durations.length,
      '基础规则 + immediate 规则各声明一次 opacity 淡出',
    ).toBeGreaterThanOrEqual(2);
    expect(new Set(durations).size, '两条淡出时长必须一致，否则 immediate 会突然变速').toBe(1);
    expect(AMBILIGHT_FADE_OUT_MS, '销毁必须晚于淡出结束').toBeGreaterThan(durations[0] ?? 0);
    expect(AMBILIGHT_FADE_OUT_MS - (durations[0] ?? 0), '余量不应过大').toBeLessThanOrEqual(100);
  });

  it('★★ 源码断言：is-pending/is-sleeping 仍隐藏画布，immediate 只改 transition 不碰隐藏语义', () => {
    const noComments = AMBILIGHT_CSS.replace(/\/\*[\s\S]*?\*\//g, '');
    expect(noComments).toMatch(
      /\.bewly-ambilight-host\.is-pending,\s*\.bewly-ambilight-host\.is-sleeping\s*\{[^}]*opacity:\s*0\s*!important/,
    );
    expect(noComments).toMatch(
      /\.bewly-ambilight-host\.is-pending,\s*\.bewly-ambilight-host\.is-sleeping\s*\{[^}]*visibility:\s*hidden\s*!important/,
    );
    // immediate 规则块里不允许出现 opacity/visibility 声明：隐藏语义仍由 is-sleeping 负责
    expect(immediateRuleBlock()).not.toMatch(/opacity\s*:/);
    expect(immediateRuleBlock()).not.toMatch(/visibility\s*:/);
  });
});

/**
 * 直播播放页（live.bilibili.com/<房间号>）环境光适配（2026-12-27）。
 *
 * 判据：
 * - 页面：直播域 + 房间路径（`/<数字>`、`/blanc/<数字>`、`/h5/<数字>`）；直播首页不生效；
 * - 视频 / 容器：`#live-player video`、`.live-player-mounter`、`.player-section`；
 * - 宿主：直播页追加到 body 末尾 + z-index 2（否则被 `.live-room-app` 不透明白底盖住）；
 * - 全屏：网页全屏 `body.player-full-win`、窗口全屏 `body.fullscreen-fix` → teardown；
 * - 小窗：`#live-player-ctnr.minimal` → mini。
 */
describe('★★★ 直播播放页环境光适配', () => {
  const LIVE_URL = 'https://live.bilibili.com/544843';

  afterEach(() => {
    document.body.className = '';
    document.documentElement.className = '';
  });

  function mountLiveEnabled(): Promise<AmbilightController> {
    mocks.parsePlayPage.mockReturnValue(null);
    mocks.readEnabled.mockResolvedValue(true);
    const controller = new AmbilightController(':root{--pluma-token:red;}', () => LIVE_URL);
    return controller.init().then(() => controller);
  }

  function makeLivePlayer(options: { withVideo?: boolean; readyState?: number } = {}) {
    const container = document.createElement('div');
    container.id = 'live-player';
    container.className = 'live-player-mounter';
    container.getBoundingClientRect = () =>
      ({
        left: 40,
        top: 100,
        width: 800,
        height: 450,
        right: 840,
        bottom: 550,
        x: 40,
        y: 100,
        toJSON: () => ({}),
      }) as DOMRect;
    document.body.appendChild(container);
    if (options.withVideo === false) return { container, video: null };
    const video = makeVideo({ readyState: options.readyState ?? 4, connected: false });
    container.appendChild(video);
    return { container, video };
  }

  it('★★ isLiveRoomUrl：直播房间路径 true，首页 / 分区 / 其它域 false', () => {
    expect(isLiveRoomUrl('https://live.bilibili.com/544843')).toBe(true);
    expect(isLiveRoomUrl('https://live.bilibili.com/544843?foo=1')).toBe(true);
    expect(isLiveRoomUrl('https://live.bilibili.com/blanc/544843')).toBe(true);
    expect(isLiveRoomUrl('https://live.bilibili.com/h5/544843')).toBe(true);
    expect(isLiveRoomUrl('https://live.bilibili.com/')).toBe(false);
    expect(isLiveRoomUrl('https://live.bilibili.com/p/eden/area-tags?areaId=1')).toBe(false);
    expect(isLiveRoomUrl('https://www.bilibili.com/544843')).toBe(false);
    expect(isLiveRoomUrl('not a url')).toBe(false);
  });

  it('★★ isAmbilightSupportedUrl：播放页与直播房间页都支持', () => {
    mocks.parsePlayPage.mockImplementation((url: string) =>
      url.includes('/video/') ? { kind: 'video', bvid: 'BV1xx411c7mD', p: 1 } : null,
    );
    expect(isAmbilightSupportedUrl('https://www.bilibili.com/video/BV1xx411c7mD')).toBe(true);
    expect(isAmbilightSupportedUrl(LIVE_URL)).toBe(true);
    expect(isAmbilightSupportedUrl('https://www.bilibili.com/')).toBe(false);
    expect(isAmbilightSupportedUrl('https://live.bilibili.com/')).toBe(false);
  });

  it('★★★ 直播房间页有可采样视频 → 建引擎；宿主追加 body 末尾 + z-index 2', async () => {
    makeLivePlayer();
    const controller = await mountLiveEnabled();

    expect(mocks.ensureHost).toHaveBeenCalledWith(':root{--pluma-token:red;}', AMBILIGHT_CSS, {
      appendToBody: true,
      zIndex: 2,
    });
    expect(mocks.engineCtor).toHaveBeenCalledTimes(1);
    expect(firstEngine().bindVideo).toHaveBeenCalledTimes(1);
    expect(firstEngine().setDisplayMode).toHaveBeenCalledWith('normal');
    controller.destroy();
  });

  it('★★★ 直播房间页黑框已出现但无 video → 用 #live-player 几何挂加载期占位', async () => {
    makeLivePlayer({ withVideo: false });
    const controller = await mountLiveEnabled();

    expect(mocks.mountLoadingGlow).toHaveBeenCalled();
    const rectArg = mocks.mountLoadingGlow.mock.calls[0]?.[1] as { width: number } | undefined;
    expect(rectArg?.width).toBe(800);
    expect(mocks.engineCtor).not.toHaveBeenCalled();
    controller.destroy();
  });

  it('★★★ 直播网页全屏（body.player-full-win）→ 不挂载', async () => {
    makeLivePlayer();
    document.body.classList.add('player-full-win');
    const controller = await mountLiveEnabled();

    expect(mocks.engineCtor).not.toHaveBeenCalled();
    expect(mocks.mountLoadingGlow).not.toHaveBeenCalled();
    controller.destroy();
  });

  it('★★★ 直播窗口全屏（body.fullscreen-fix）→ 不挂载；退出全屏后 sync 恢复', async () => {
    makeLivePlayer();
    document.body.classList.add('fullscreen-fix');
    const controller = await mountLiveEnabled();
    expect(mocks.engineCtor).not.toHaveBeenCalled();

    document.body.classList.remove('fullscreen-fix');
    controller.sync();
    expect(mocks.engineCtor).toHaveBeenCalledTimes(1);
    controller.destroy();
  });

  it('★★ 直播小窗（#live-player-ctnr.minimal）→ 模式 mini', async () => {
    const ctnr = document.createElement('div');
    ctnr.id = 'live-player-ctnr';
    ctnr.className = 'live-player-ctnr minimal';
    document.body.appendChild(ctnr);
    makeLivePlayer();
    const controller = await mountLiveEnabled();

    expect(firstEngine().setDisplayMode).toHaveBeenCalledWith('mini');
    controller.destroy();
  });

  it('★★ 直播页非房间路径（首页）→ 不挂载', async () => {
    mocks.parsePlayPage.mockReturnValue(null);
    mocks.readEnabled.mockResolvedValue(true);
    makeLivePlayer();
    const controller = new AmbilightController(
      ':root{--pluma-token:red;}',
      () => 'https://live.bilibili.com/',
    );
    await controller.init();

    expect(mocks.ensureHost).not.toHaveBeenCalled();
    expect(mocks.engineCtor).not.toHaveBeenCalled();
    controller.destroy();
  });

  it('★★★ 直播网页全屏退出后能恢复：淡出卸载后仍重新挂模式观察器', async () => {
    vi.useFakeTimers();
    try {
      makeLivePlayer();
      const controller = await mountLiveEnabled();
      expect(mocks.engineCtor).toHaveBeenCalledTimes(1);

      const observeSpy = vi.spyOn(MutationObserver.prototype, 'observe');
      observeSpy.mockClear();

      // 进入网页全屏：只改 body class，没有 fullscreenchange
      document.body.classList.add('player-full-win');
      controller.sync();
      expect(firstEngine().setSleeping).toHaveBeenCalledWith(true);

      vi.advanceTimersByTime(AMBILIGHT_FADE_OUT_MS);
      expect(firstEngine().destroy).toHaveBeenCalledTimes(1);
      /**
       * 🔁 反向验证：删掉 `resumeModeObservation()`（或不在 teardown 后重新挂观察器）→
       * 直播页退出网页全屏只改 body class，没有任何事件触发 sync → 环境光永不恢复，本条必红。
       */
      expect(observeSpy, '全屏卸载后必须重新挂观察器').toHaveBeenCalled();

      // 退出网页全屏 → 再 sync 重新建引擎
      document.body.classList.remove('player-full-win');
      controller.sync();
      expect(mocks.engineCtor).toHaveBeenCalledTimes(2);
      controller.destroy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('★★★ 引擎已存在时视频短暂不可采样（直播切清晰度 / 缓冲）→ 不挂黑色占位层、保持唤醒', async () => {
    const { video } = makeLivePlayer();
    const controller = await mountLiveEnabled();
    expect(mocks.engineCtor).toHaveBeenCalledTimes(1);
    expect(mocks.mountLoadingGlow).not.toHaveBeenCalled();
    const engine = firstEngine();
    engine.setSleeping.mockClear();

    // 直播切清晰度 / 缓冲：readyState 掉到 1（findTargetVideo 仍能发现，但 canSampleVideoFrame 为 false）
    Object.defineProperty(video, 'readyState', { configurable: true, value: 1 });
    controller.sync();

    /**
     * 🔁 反向验证：删掉「引擎已存在时不挂占位层」的分支 → 占位 canvas 会盖在引擎画布上，
     * 光晕突然变黑 / 像消失（用户 2026-12-27 反馈「有些时候会失效消失」），本条必红。
     */
    expect(mocks.mountLoadingGlow).not.toHaveBeenCalled();
    expect(engine.setSleeping).toHaveBeenCalledWith(false);
    expect(engine.destroy).not.toHaveBeenCalled();
    controller.destroy();
  });

  it('★★★ 加载期占位后出帧（loadeddata 事件）→ 淡出占位并建引擎接管', async () => {
    vi.useFakeTimers();
    try {
      const { video } = makeLivePlayer({ readyState: 0 });
      const controller = await mountLiveEnabled();
      expect(mocks.mountLoadingGlow).toHaveBeenCalled();
      expect(mocks.engineCtor).not.toHaveBeenCalled();

      // 直播流出帧：readyState 4 + loadeddata（B站 播放器在 play/loadedmetadata 之后才出帧的常见路径）
      Object.defineProperty(video, 'readyState', { configurable: true, value: 4 });
      document.dispatchEvent(new Event('loadeddata'));
      vi.advanceTimersByTime(250);

      expect(mocks.engineCtor).toHaveBeenCalledTimes(1);
      expect(mocks.removeLoadingGlow).toHaveBeenCalled();
      controller.destroy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('★★★ 加载期无事件（init 时已错过 play/loadedmetadata）→ 500ms 兜底探测自动重试并接管', async () => {
    vi.useFakeTimers();
    try {
      const { video } = makeLivePlayer({ readyState: 0 });
      const controller = await mountLiveEnabled();
      expect(mocks.mountLoadingGlow).toHaveBeenCalled();
      expect(mocks.engineCtor).not.toHaveBeenCalled();

      // 没有任何事件派发，只把视频改成可采样；兜底定时器应自行重试 sync
      Object.defineProperty(video, 'readyState', { configurable: true, value: 4 });
      vi.advanceTimersByTime(500);

      /**
       * 🔁 反向验证：删掉 `ensureLoadingProbe()` → 黑色占位层永远不接管、不随画面变化，
       * 用户 2026-12-27 反馈「有些时候进入直播间环境光不跟随画面内容变化」，本条必红。
       */
      expect(mocks.engineCtor).toHaveBeenCalledTimes(1);
      expect(mocks.removeLoadingGlow).toHaveBeenCalled();
      controller.destroy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('★★★ 直播小窗（#live-player-ctnr.minimal）出现 → 立即切 mini，不等 250ms 合并', async () => {
    vi.useFakeTimers();
    try {
      const ctnr = document.createElement('div');
      ctnr.id = 'live-player-ctnr';
      ctnr.className = 'live-player-ctnr';
      document.body.appendChild(ctnr);
      makeLivePlayer();
      const controller = await mountLiveEnabled();
      const engine = firstEngine();
      expect(engine.setDisplayMode).toHaveBeenLastCalledWith('normal');
      engine.setDisplayMode.mockClear();

      ctnr.classList.add('minimal');
      await vi.advanceTimersByTimeAsync(0);

      /**
       * 🔁 反向验证：onModeMutation 走 250ms scheduleSync（没有直播小窗快速通道）→
       * 引擎 scroll rAF 会先按 fixed 祖先做视口锁定、把光晕甩到右下角向下铺开一大片
       * （用户 2026-12-27 反馈「向下滑时环境光突然向下延伸一大段闪一下」），本条必红。
       */
      expect(engine.setDisplayMode).toHaveBeenCalledWith('mini');
      controller.destroy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('★★ 直播小窗退出（移除 minimal）→ 立即恢复 normal', async () => {
    vi.useFakeTimers();
    try {
      const ctnr = document.createElement('div');
      ctnr.id = 'live-player-ctnr';
      ctnr.className = 'live-player-ctnr minimal';
      document.body.appendChild(ctnr);
      makeLivePlayer();
      const controller = await mountLiveEnabled();
      const engine = firstEngine();
      expect(engine.setDisplayMode).toHaveBeenLastCalledWith('mini');
      engine.setDisplayMode.mockClear();

      ctnr.classList.remove('minimal');
      await vi.advanceTimersByTimeAsync(0);
      expect(engine.setDisplayMode).toHaveBeenCalledWith('normal');
      controller.destroy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('★★★ 小窗已出现时滚动兜底：scroll 立即切 mini，不让引擎先 handleScroll（视口锁定）', async () => {
    const ctnr = document.createElement('div');
    ctnr.id = 'live-player-ctnr';
    ctnr.className = 'live-player-ctnr';
    document.body.appendChild(ctnr);
    makeLivePlayer();
    const controller = await mountLiveEnabled();
    const engine = firstEngine();
    engine.setDisplayMode.mockClear();
    engine.handleScroll.mockClear();

    // class 刚加上、观察器 microtask 还没跑时就来了一次 scroll
    ctnr.classList.add('minimal');
    window.dispatchEvent(new Event('scroll'));

    expect(engine.setDisplayMode).toHaveBeenCalledWith('mini');
    expect(engine.handleScroll).not.toHaveBeenCalled();
    controller.destroy();
  });
});
