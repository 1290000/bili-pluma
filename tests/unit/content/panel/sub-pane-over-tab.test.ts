// @vitest-environment jsdom

/**
 * 二级浮层不得被一级 Tab 早退吃掉（2026-12-09，关于页诊断入口 bug）。
 *
 * ## 真机证据
 *
 * 用户导出的 `pluma-log-20261209-180214.json` 里，同一面板实例 mzux2k 在
 * 17:52:49–18:02:11 有 42 条 `diag/facts`（21 组 reply+branch，echo 均含
 * "entered"）——用户口述界面未切；日志只证明采集被反复触发。与
 * `panel.ts` 的 `render()` 把 `about` / `!model` 两个早退排在 `stack` 检查之前一致。
 *
 * ## 守什么
 *
 * | # | 场景 | 必须 |
 * | --- | --- | --- |
 * | 1 | 关于 Tab 真点 `.diag-open` | 内容区变成诊断浮层；返回回关于 Tab |
 * | 2 | 六个一级 Tab + `model === null` | 都能进诊断，不被 about / `!model` 早退吞掉 |
 * | 3 | 异步 `render()` 重入（`setModel` / `applyUpdateStatus`） | 浮层不被一级页重画覆盖 |
 * | 4 | homeClean / loadingDetail / logViewer | 同样受"栈优先"保护 |
 *
 * 反例验证：删掉 about 早退的 `!subOpen &&`，或把 `!model` 早退搬回栈顶分支之前
 * （恢复旧顺序的行为），第 1、2、3 组用例立刻变红；临时副本里做，不动本仓工作区。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  collectFacts: vi.fn(),
  readDiag: vi.fn(),
  tipFor: vi.fn(),
  readBadgeEnabled: vi.fn(),
  readPcdnFilterEnabled: vi.fn(),
  readRawCleanOptions: vi.fn(),
}));

vi.mock('@platform/diagnostics/collect', () => ({
  collectFacts: (...a: unknown[]) => mocks.collectFacts(...a),
  tipFor: (...a: unknown[]) => mocks.tipFor(...a),
  readLastDiagEcho: () => null,
}));

vi.mock('@platform/storage/diag-store', () => ({
  readDiag: (...a: unknown[]) => mocks.readDiag(...a),
  readDiagTrace: async () => null,
  DIAG_LIMIT: 500,
  diag: async () => undefined,
  instanceId: () => 'test01',
}));

vi.mock('@platform/storage/ui-prefs-store', () => ({
  readRawCleanOptions: (...a: unknown[]) => mocks.readRawCleanOptions(...a),
  writeCleanOptionFlags: async () => undefined,
  writeCleanHideCategories: async () => undefined,
  readBadgeEnabled: (...a: unknown[]) => mocks.readBadgeEnabled(...a),
  writeBadgeEnabled: async () => undefined,
  readPcdnFilterEnabled: (...a: unknown[]) => mocks.readPcdnFilterEnabled(...a),
  writePcdnFilterEnabled: async () => undefined,
}));

vi.mock('@/src/content/site-clean/ads', () => ({
  applyAdClean: () => undefined,
  inspectAdClean: () => ({
    candidates: 0,
    marked: 0,
    containerMissing: false,
    verdict: 'dead' as const,
  }),
}));

vi.mock('@/src/content/site-clean/home-clean', () => ({
  applyHomeClean: () => undefined,
}));

import { mountPanelBody, PANEL_TABS } from '@/src/content/panel/panel';
import { mountSidebar } from '@/src/content/panel/sidebar';
import type { PanelModel } from '@/src/content/panel/panel-data';
import type { UpdateStatusView } from '@shared/types/update';
import type { LoadingSnapshotLite } from '../../../../src/content/isolated/loading-trace';

const ACTS = {
  login: () => undefined,
  logout: async () => ({ ok: true }),
  streamingIdentity: null,
  toggleStreamingIdentity: () => undefined,
  feedAccountEnabled: false,
  toggleFeedAccount: () => undefined,
  currentStreamingIdentity: () => undefined,
} as const;

function model(): PanelModel {
  return {
    quality: {
      pill: '非播放页',
      tone: 'neutral',
      line: null,
      unlock: null,
      proxyEnabled: true,
      pageKind: 'other',
    },
    clean: {
      options: {
        adEnabled: false,
        adPreserveEventBanner: false,
        adDebug: false,
        adPreserveDynamicPromo: false,
        adPreserveLiveBanner: false,
        homeHideSwipe: false,
      },
      hideCategories: [],
    },
    account: {
      primary: { uname: null, level: null, loggedIn: 'unknown', source: 'none' },
      playback: null,
      unknown: false,
      hasCredential: true,
      needsLogin: false,
      proxyEnabled: true,
    },
    pageKind: 'other',
    pageStateKind: 'ok',
    pageView: null,
    bv: { kind: 'not-play-page' },
  };
}

function status(): UpdateStatusView {
  return {
    currentVersion: '1.6.0',
    latestVersion: null,
    latestSizeBytes: null,
    latestZipUrl: null,
    phase: 'idle',
    autoCheckEnabled: true,
    intervalDays: 1,
    lastCheckAt: null,
    lastAppliedVersion: null,
    lastFailedVersion: null,
  };
}

/** 让 `loadDiag()` / 更新读取的 Promise 全部落地 */
async function flush(): Promise<void> {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.collectFacts.mockResolvedValue([{ label: 'InPrivate 权限', value: '已允许', ok: true }]);
  mocks.readDiag.mockResolvedValue([{ at: 1, step: 'panel/page-state', detail: 'kind=ok' }]);
  mocks.tipFor.mockReturnValue('规则齐全。');
  mocks.readBadgeEnabled.mockResolvedValue(true);
  mocks.readPcdnFilterEnabled.mockResolvedValue(false);
  mocks.readRawCleanOptions.mockResolvedValue({});
  vi.stubGlobal('chrome', {
    runtime: {
      getManifest: () => ({ version: '1.6.0-test' }),
      sendMessage: async (msg: { type?: string }) => {
        if (msg.type === 'proxy/status') {
          return { type: 'proxy/status:ok', enabled: true, hasCredential: true, ruleCount: 0 };
        }
        /**
         * 「关于」Tab 有状态才能画出开关与 Releases 链接；若这里回 null，
         * `updateReadFailed` 会把整页换成「读不到更新状态」，那条断言测的就不是返回了。
         */
        if (msg.type === 'update/status') return { type: 'update/status:ok', status: status() };
        if (msg.type === 'update/dismiss') {
          return { type: 'update/dismiss:ok', status: { ...status(), phase: 'dismissed' } };
        }
        return null;
      },
    },
    storage: { local: { get: async () => ({}) } },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.textContent = '';
});

/** 内容区现在画的是诊断浮层（且不是关于页） */
function expectDiagShown(c: ReturnType<typeof mountPanelBody>, depth = 1): void {
  expect(c.depth(), '没有压栈').toBe(depth);
  expect(c.root.textContent).toContain('InPrivate 权限');
  expect(c.root.textContent, '诊断页上还留着关于页的内容 —— 被 about 早退吃掉了').not.toContain(
    '自动检查更新',
  );
}

function back(c: ReturnType<typeof mountPanelBody>): void {
  const btn = c.root.querySelector('.sub-back');
  expect(btn, '浮层里没有返回按钮').not.toBeNull();
  btn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
}

describe('★ 关于 Tab 的全局诊断入口（用户报的 bug）', () => {
  it('★★★ 真点 .diag-open ⇒ 内容区进入诊断浮层；返回后回到关于 Tab', async () => {
    /**
     * 必须**真的点那颗按钮**，不能只调 `controller.openDiagnostics()` ——
     * 用户点的是 sidebar 壳上的 `.diag-open`，而那颗按钮不在 `c.root` 里。
     */
    const host = document.createElement('div');
    document.body.appendChild(host);
    const shadow = host.attachShadow({ mode: 'open' });
    const controller = mountPanelBody(ACTS);
    controller.setModel(model());
    controller.showTab('about');
    const sidebar = mountSidebar(shadow, {
      body: controller.root,
      onOpenDiagnostics: () => controller.openDiagnostics(),
    });

    const diagBtn = shadow.querySelector('.diag-open');
    expect(diagBtn, '关于 Tab 上找不到全局诊断入口').not.toBeNull();
    diagBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    // 压栈那一刻 `diagData === null`，先画"正在采集…"（不能再画关于页）
    expect(controller.depth()).toBe(1);
    expect(controller.root.textContent).toContain('正在采集诊断信息…');
    expect(controller.root.textContent).not.toContain('GitHub Releases ↗');

    await flush();
    expectDiagShown(controller);

    back(controller);
    expect(controller.depth()).toBe(0);
    expect(controller.currentTab()).toBe('about');
    expect(controller.root.textContent).toContain('自动检查更新');
    expect(controller.root.textContent).toContain('GitHub Releases ↗');

    sidebar.dispose();
  });

  it('★★ 等待采集期间有异步 render 重入（setModel / applyUpdateStatus）也不许退回关于页', async () => {
    const c = mountPanelBody(ACTS);
    c.setModel(model());
    c.showTab('about');
    c.openDiagnostics();
    expect(c.root.textContent).toContain('正在采集诊断信息…');

    // 两条真实的"外部重画"通道：模型更新 + 跨 Tab 推来的更新状态
    c.setModel(model());
    c.applyUpdateStatus(status());
    expect(c.depth(), '异步重入把栈清掉了').toBe(1);
    expect(c.root.textContent, '异步重入后又画回关于页').toContain('正在采集诊断信息…');

    await flush();
    expectDiagShown(c);
    c.dispose();
  });
});

describe('★ 六个一级 Tab / model=null：诊断入口都不能被早退吃掉', () => {
  it('★★ 每个一级 Tab 都能进诊断，返回后仍在原 Tab', async () => {
    for (const tab of PANEL_TABS) {
      const c = mountPanelBody(ACTS);
      c.setModel(model());
      c.showTab(tab);
      c.openDiagnostics();
      await flush();

      expectDiagShown(c);
      back(c);
      expect(c.currentTab()).toBe(tab);
      c.dispose();
    }
  });

  it('★★ model === null 时（首屏未取到）也能进诊断：about 与 quality 各一条', async () => {
    // quality 在前：它先撞 `!model` 早退；about 在后：它撞 `tab === 'about'` 早退。
    for (const tab of ['quality', 'about'] as const) {
      const c = mountPanelBody(ACTS);
      // 刻意不 setModel —— 面板里没有模型
      c.showTab(tab);
      c.openDiagnostics();
      await flush();

      expectDiagShown(c);
      const arg = mocks.collectFacts.mock.calls.at(-1)?.[0] as { pageView?: unknown } | undefined;
      expect(arg?.pageView).toBeNull();

      back(c);
      expect(c.currentTab()).toBe(tab);
      expect(c.depth()).toBe(0);
      c.dispose();
    }
  });
});

describe('★ 其余二级浮层同样受"栈优先"保护', () => {
  it('★★ homeClean 浮层在异步 render 重入后仍在栈顶', () => {
    const c = mountPanelBody(ACTS);
    c.setModel(model());
    c.showTab('clean');
    const entry = c.root.querySelector('.sub-entry');
    expect(entry, '净化 Tab 里没有首页净化入口').not.toBeNull();
    entry?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(c.depth()).toBe(1);
    expect(c.root.querySelector('.sub-back')).not.toBeNull();
    c.setModel(model()); // 异步重入
    expect(c.depth()).toBe(1);
    expect(c.root.querySelector('.sub-back'), '被一级 Tab 重画覆盖了').not.toBeNull();
    back(c);
    expect(c.depth()).toBe(0);
    c.dispose();
  });

  it('★★ loadingDetail 浮层在异步 render 重入后仍在栈顶，且能继续压栈进诊断', async () => {
    const snapshot = {
      present: true,
      confidence: 'measured',
      actual: { host: 'a.bilivideo.com', cls: 'official', flavor: 'self-built' },
      hosts: [
        {
          host: 'a.bilivideo.com',
          cls: 'official',
          flavor: 'self-built',
          hostCls: 'official',
          count: 3,
        },
      ],
      events: [
        { t: 0, stage: 'seg-req', host: 'a.bilivideo.com', kind: 'official' },
        { t: 465, stage: 'canplay' },
      ],
      truncated: false,
      video: { readyState: 4, durationSec: 100, height: 1080, errorCode: 0 },
      originT: 0,
    } as LoadingSnapshotLite;

    const c = mountPanelBody(ACTS);
    const loaded = { kind: 'ok', snapshot } as const;
    /**
     * 速览行读的是 `model.quality.loading`，浮层读的是 `model.loading`
     * —— 两处必须同源，测试 fixture 也要两处都给（这正是 panel.ts 的纪律）。
     */
    const withLoading: PanelModel = {
      ...model(),
      quality: { ...model().quality, loading: loaded },
      loading: loaded,
    };
    c.setModel(withLoading);
    c.showTab('quality');
    const quick = c.root.querySelector('button.ld-quick');
    expect(quick, '画质 Tab 里没有加载详情入口').not.toBeNull();
    quick?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(c.depth()).toBe(1);
    expect(c.root.querySelector('.sub-back')).not.toBeNull();
    c.setModel(withLoading); // 异步重入
    expect(c.depth()).toBe(1);
    expect(c.root.querySelector('.sub-back')).not.toBeNull();

    // loadingDetail → diagnostics 是两层栈，返回必须先回 loadingDetail
    c.openDiagnostics();
    await flush();
    expectDiagShown(c, 2);
    back(c);
    expect(c.depth()).toBe(1);
    expect(c.root.querySelector('.sub-back')).not.toBeNull();
    c.dispose();
  });

  it('★★ logViewer 浮层在异步 render 重入后仍在栈顶', async () => {
    const c = mountPanelBody(ACTS);
    c.setModel(model());
    c.openDiagnostics();
    await flush();

    const openLog = [...c.root.querySelectorAll('.sub-entry')].find((e) =>
      e.textContent?.includes('日志'),
    );
    expect(openLog, '诊断页里没有日志入口').not.toBeNull();
    openLog?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(c.depth()).toBe(2);
    c.setModel(model()); // 异步重入
    expect(c.depth()).toBe(2);
    expect(c.root.querySelector('.sub-back'), '日志页被重画覆盖了').not.toBeNull();
    back(c);
    expect(c.depth()).toBe(1);
    c.dispose();
  });
});
