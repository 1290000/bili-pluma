// @vitest-environment jsdom

/**
 * 二级日志页（T04）的行为与接线门禁。
 *
 * 分两层守：
 * 1. 组件级：过滤芯片计数 / 0 淡化 / 三态空态 / 就地展开 / scope 生成
 * 2. 接线级：`home → diagnostics → logViewer` 三级栈逐层 pop、scope 真的进了导出包
 *
 * 反向验证：把 any 一个过滤条件忽略、或把 scope 写死成全量，对应用例必红。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  collectFacts: vi.fn(),
  readDiag: vi.fn(),
  tipFor: vi.fn(),
  readBadgeEnabled: vi.fn(),
  writeBadgeEnabled: vi.fn(),
  readPcdnFilterEnabled: vi.fn(),
  writePcdnFilterEnabled: vi.fn(),
  readRawCleanOptions: vi.fn(),
  diag: vi.fn(),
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
  diag: async (...a: unknown[]) => {
    mocks.diag(...a);
  },
  instanceId: () => 'test01',
}));

vi.mock('@platform/storage/ui-prefs-store', () => ({
  readRawCleanOptions: (...a: unknown[]) => mocks.readRawCleanOptions(...a),
  writeCleanOptionFlags: async () => undefined,
  writeCleanHideCategories: async () => undefined,
  readBadgeEnabled: (...a: unknown[]) => mocks.readBadgeEnabled(...a),
  writeBadgeEnabled: (...a: unknown[]) => mocks.writeBadgeEnabled(...a),
  readPcdnFilterEnabled: (...a: unknown[]) => mocks.readPcdnFilterEnabled(...a),
  writePcdnFilterEnabled: (...a: unknown[]) => mocks.writePcdnFilterEnabled(...a),
}));

vi.mock('../../../src/content/site-clean/ads', () => ({
  applyAdClean: () => undefined,
  inspectAdClean: () => ({
    candidates: 0,
    marked: 0,
    containerMissing: false,
    verdict: 'dead' as const,
  }),
}));
vi.mock('../../../src/content/site-clean/home-clean', () => ({ applyHomeClean: () => undefined }));

import { logViewerPane } from '../../../src/content/panel/log-viewer';
import type { LogViewerFilters } from '../../../src/content/panel/log-viewer';
import { mountPanelBody } from '../../../src/content/panel/panel';
import type { PanelModel } from '../../../src/content/panel/panel-data';
import type { DiagEntry, ExportScope, LogsMeta } from '../../../src/shared/types/diagnostics';

const META: LogsMeta = {
  ok: true,
  err: null,
  count: 5,
  limit: 500,
  instanceId: 'ab12cd',
  readAt: 1_700_000_000_000,
};

const LOGS: DiagEntry[] = [
  { at: 1000, step: 'panel/a', detail: 'fatal crash', from: 'ab12cd' },
  { at: 2000, step: 'background/b', detail: '写入失败', level: 'E', from: 'bg0001' },
  { at: 3000, step: 'content/c', detail: 'warning 警告', from: 'co0001' },
  { at: 4000, step: 'isolated/d', detail: 'verbose', level: 'D', from: 'is0001' },
  { at: 5000, step: 'login/e', detail: '普通', level: 'I', from: 'lo0001' },
];

const FILTERS: LogViewerFilters = { levels: ['E', 'W', 'I', 'D'], source: 'all', query: '' };

function render(
  logs: readonly DiagEntry[] = LOGS,
  meta: LogsMeta = META,
  actions: Partial<Parameters<typeof logViewerPane>[3]> = {},
): HTMLElement {
  return logViewerPane(logs, meta, FILTERS, {
    back: () => undefined,
    refresh: () => undefined,
    exportLog: () => undefined,
    ...actions,
  });
}

function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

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

beforeEach(() => {
  vi.clearAllMocks();
  mocks.collectFacts.mockResolvedValue([{ label: 'InPrivate 权限', value: '已允许', ok: true }]);
  mocks.readDiag.mockResolvedValue(LOGS);
  mocks.tipFor.mockReturnValue('规则齐全。');
  mocks.readBadgeEnabled.mockResolvedValue(true);
  mocks.readPcdnFilterEnabled.mockResolvedValue(false);
  mocks.readRawCleanOptions.mockResolvedValue({});
  vi.stubGlobal('chrome', {
    runtime: { getManifest: () => ({ version: '0.0.0-test' }), sendMessage: async () => null },
    storage: { local: { get: async () => ({}) } },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.textContent = '';
});

describe('★ 二级日志页：新的在上、老的在下', () => {
  it('★★ 展示层按 at 降序，第一条最新、最后一条最旧', () => {
    const box = render();
    const rows = [...box.querySelectorAll<HTMLElement>('.diag-log-entry')];
    expect(rows).toHaveLength(LOGS.length);
    expect(rows[0]?.textContent).toContain('login/e'); // at=5000
    expect(rows[rows.length - 1]?.textContent).toContain('panel/a'); // at=1000
    // 中间也必须是严格降序，不能只把首尾调换
    const steps = rows.map((r) => r.textContent ?? '');
    expect(steps.findIndex((s) => s.includes('isolated/d'))).toBeLessThan(
      steps.findIndex((s) => s.includes('content/c')),
    );
  });

  it('★★ 展示层倒序不得改动传入数组（数据层正序是铁律）', () => {
    const input = [...LOGS];
    render(input);
    expect(input.map((e) => e.at)).toEqual([1000, 2000, 3000, 4000, 5000]);
  });

  it('★★ 数据层 diag-store 仍是时间正序（守卫：别为了显示去改数据层）', async () => {
    const { readFile } = await import('node:fs/promises');
    const source = await readFile('src/platform/storage/diag-store.ts', 'utf8');
    // compareEntries 的 da - db 就是"旧在前"；改成 db - da 会让导出 timeline 倒过来
    expect(source).toContain('if (da !== db) return da - db;');
  });
});

describe('★ 日志页组件：过滤与计数', () => {
  it('★ 等级芯片四档带计数，C 计入 ERROR', () => {
    const box = render();
    const chips = [...box.querySelectorAll<HTMLButtonElement>('.diag-level-chip')];
    expect(chips).toHaveLength(4);
    expect(chips.map((c) => c.textContent)).toEqual(['ERROR2', 'WARNING1', 'INFO1', 'DEBUG1']);
    expect(chips.every((c) => c.classList.contains('active'))).toBe(true);
  });

  it('★ 点芯片切换过滤；数量为 0 的芯片淡化', () => {
    const box = render();
    const chips = [...box.querySelectorAll<HTMLButtonElement>('.diag-level-chip')];
    chips[0]?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(box.querySelectorAll('.diag-log-entry')).toHaveLength(3);
    expect(chips[0]?.classList.contains('active')).toBe(false);

    const noWarn = render(LOGS.filter((e) => e.step !== 'content/c'));
    const warnChip = [...noWarn.querySelectorAll<HTMLButtonElement>('.diag-level-chip')][1];
    expect(warnChip?.classList.contains('dim')).toBe(true);
  });

  it('★ 来源下拉与搜索共同生效', () => {
    const box = render();
    const select = box.querySelector('select') as HTMLSelectElement;
    select.value = 'panel';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    expect(box.querySelectorAll('.diag-log-entry')).toHaveLength(1);

    const search = box.querySelector('input') as HTMLInputElement;
    select.value = 'all';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    search.value = 'WARN';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    expect(box.querySelectorAll('.diag-log-entry')).toHaveLength(1);
    expect(box.textContent).toContain('content/c');
  });

  it('★ 摘要卡给总数 / 当前显示 / ERROR / WARNING，并说明与概览口径不同', () => {
    const box = render();
    const text = box.querySelector('.diag-log-summary')?.textContent ?? '';
    for (const piece of ['总数 5', '当前显示 5', 'ERROR 2', 'WARNING 1']) {
      expect(text).toContain(piece);
    }
    // 用户实机把"概览异常 1"和"日志 ERROR 0"当成同一个数 —— 文案必须拆开
    expect(box.textContent).toContain('按日志等级计数，自检状态见主界面');
  });
});

describe('★ 日志页组件：空态三选一与就地展开', () => {
  it('★ 读取失败 / 真没日志 / 筛选无结果，三种文案与动作都分开', () => {
    const refresh = vi.fn();
    const failed = render([], { ...META, ok: false, err: 'unknown' }, { refresh });
    expect(failed.textContent).toContain('诊断日志读取失败');
    expect(failed.textContent).not.toContain('还没有日志');

    const empty = render([]);
    expect(empty.textContent).toContain('还没有日志。');

    const noMatch = render();
    const search = noMatch.querySelector('input') as HTMLInputElement;
    search.value = 'NO_SUCH_STEP';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    expect(noMatch.textContent).toContain('当前筛选没有匹配的日志。');
    const clear = [...noMatch.querySelectorAll<HTMLButtonElement>('.sub-entry')].find((b) =>
      b.textContent?.includes('清除筛选'),
    );
    clear?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(noMatch.querySelectorAll('.diag-log-entry')).toHaveLength(5);
  });

  it('★ 点条目就地展开完整内容与实例字段，再点收起', () => {
    const box = render();
    // 最新在上：最旧那条（panel/a）现在是最后一行
    const rows = box.querySelectorAll<HTMLElement>('.diag-log-entry');
    const row = rows[rows.length - 1]!;
    row.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const expanded = box.querySelector('.diag-log-expanded');
    expect(expanded).not.toBeNull();
    expect(expanded?.textContent).toContain('fatal crash');
    expect(expanded?.textContent).toContain('instance: ab12cd');
    row.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(box.querySelector('.diag-log-expanded')).toBeNull();
  });

  it('★ 只看此 step 会写回搜索框并过滤', () => {
    const box = render();
    const rows = box.querySelectorAll<HTMLElement>('.diag-log-entry');
    // 取最旧那条（panel/a），现在排在最后
    rows[rows.length - 1]!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const only = [...box.querySelectorAll<HTMLButtonElement>('.diag-log-actions .sub-entry')].find(
      (b) => b.textContent?.includes('只看此 step'),
    );
    only?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect((box.querySelector('input') as HTMLInputElement).value).toBe('panel/a');
    expect(box.querySelectorAll('.diag-log-entry')).toHaveLength(1);
  });

  it('★ 底部导出把当前过滤写进 scope（所见即所得）', () => {
    let captured: Partial<ExportScope> | null = null;
    const box = render(LOGS, META, {
      exportLog: (scope) => {
        captured = scope;
      },
    });
    const search = box.querySelector('input') as HTMLInputElement;
    search.value = 'playurl';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    const btn = [...box.querySelectorAll<HTMLButtonElement>('.sub-entry')].find((b) =>
      b.textContent?.includes('导出当前范围'),
    );
    btn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(captured).not.toBeNull();
    const scope: Partial<ExportScope> = captured ?? {};
    expect(scope.filters?.query).toBe('playurl');
    expect(scope.filters?.source).toBe('all');
    expect(scope.description).toContain('日志页当前过滤');
  });
});

describe('★ 返回栈与 scope 透传（接线）', () => {
  /**
   * ⚠️ 2026-11-21（入口重排 C-2）：第一步原来是在「显示」Tab 里找 `.sub-entry` 诊断入口。
   *
   * 诊断入口现在在 `sheet-head` 的全局图标按钮上（**不在 `controller.root` 里**），
   * 所以这里改用 `c.openDiagnostics()` —— 那就是那颗按钮 `click` 回调的全部内容。
   * 第二步（「查看完整日志」）不变：它仍在诊断浮层内部。
   */
  async function enterLogViewer(c: ReturnType<typeof mountPanelBody>): Promise<void> {
    c.openDiagnostics();
    await flush();
    [...c.root.querySelectorAll('button')]
      .find((e) => e.textContent?.includes('查看完整日志'))
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await flush();
  }

  it('★ home → diagnostics → logViewer 三级栈逐层返回', async () => {
    const c = mountPanelBody(ACTS);
    c.setModel(model());
    c.showTab('display');
    await enterLogViewer(c);

    expect(c.depth()).toBe(2);
    expect(c.root.querySelector('.diag-filter')).not.toBeNull();
    expect(c.root.textContent).toContain('诊断日志');

    [...c.root.querySelectorAll('.sub-back')][0]?.dispatchEvent(
      new MouseEvent('click', { bubbles: true }),
    );
    await flush();
    expect(c.depth()).toBe(1);
    expect(c.root.querySelector('.diag-overview')).not.toBeNull();

    c.root.querySelector('.sub-back')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await flush();
    expect(c.depth()).toBe(0);
  });

  it('★ 切 Tab 清栈：从日志页直接切走不会留下二级浮层', async () => {
    const c = mountPanelBody(ACTS);
    c.setModel(model());
    c.showTab('display');
    await enterLogViewer(c);
    expect(c.depth()).toBe(2);

    c.showTab('quality');
    await flush();
    expect(c.depth()).toBe(0);
  });

  it('★★ 二级页导出的 scope 真的进了 v2 JSON', async () => {
    let exported: string | null = null;
    const origCreate = URL.createObjectURL;
    URL.createObjectURL = ((blob: Blob) => {
      void blob.text().then((t) => {
        exported = t;
      });
      return 'blob:fake';
    }) as typeof URL.createObjectURL;
    URL.revokeObjectURL = (() => undefined) as typeof URL.revokeObjectURL;

    try {
      const c = mountPanelBody(ACTS);
      c.setModel(model());
      c.showTab('display');
      await enterLogViewer(c);

      const search = c.root.querySelector('input') as HTMLInputElement;
      search.value = 'playurl';
      search.dispatchEvent(new Event('input', { bubbles: true }));
      [...c.root.querySelectorAll<HTMLButtonElement>('.sub-entry')]
        .find((b) => b.textContent?.includes('导出当前范围'))
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      for (let i = 0; i < 20; i += 1) await Promise.resolve();

      expect(exported, '没有捕获到导出内容').not.toBeNull();
      const obj = JSON.parse(exported ?? '{}') as { exportScope?: ExportScope };
      expect(obj.exportScope?.filters.query).toBe('playurl');
      expect(obj.exportScope?.description).toContain('日志页当前过滤');
      expect(mocks.diag).toHaveBeenCalledWith(
        'panel/log-export',
        expect.stringContaining('schema=2'),
      );
    } finally {
      URL.createObjectURL = origCreate;
    }
  });
});
