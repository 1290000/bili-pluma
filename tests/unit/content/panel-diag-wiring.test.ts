// @vitest-environment jsdom

/**
 * 诊断浮层的**接线**测试（阶段 3）。
 *
 * ## 为什么需要这个文件
 *
 * `panel-diagnostics-export.test.ts` 测的是导出**内容**的安全性，
 * 但没有验证"进得去、拉得到、画得出来"这条链路。
 * 阶段 3 新增了一整条二级浮层路径（`openDiag` → `ensureDiag` → `diagnosticsPane`），
 * 任何一环断了都表现为"点了没反应"。
 *
 * ## 守什么
 *
 * | 场景 | 必须 |
 * | --- | --- |
 * | 点「诊断」 | 压栈、进入浮层 |
 * | 进入后 | **懒加载** `collectFacts()` 且**传 `pageView: null`**（不能传 undefined） |
 * | 数据到了 | 画出自检行与日志 |
 * | 点返回 | 弹栈回净化 Tab |
 * | 角标开关 | 懒读 + 写入 |
 *
 * ## ⚠️ 2026-11-21 入口重排（C-2）后，"点「诊断」"这一步怎么走
 *
 * 诊断入口原来在「显示」Tab 里（一个 `.sub-entry` 按钮），所以旧用例都是
 * `c.showTab('display')` 之后在 `c.root` 里找 `.sub-entry`。
 *
 * 现在它是 `sheet-head` 上的**全局图标按钮**（`sidebar.ts` 的 `.diag-open`），
 * 那颗按钮**不在 `c.root` 里** —— 它在 sidebar 的壳上。
 *
 * 所以分两种走法：
 *
 * | 用例关心什么 | 怎么进 |
 * | --- | --- |
 * | 诊断页的取数 / 渲染 / 弹栈（绝大多数） | `c.openDiagnostics()` —— 就是那颗按钮的接线终点 |
 * | "点按钮之后面板还在不在"（钉住态） | 必须**真的点那颗按钮**，见那个 describe |
 *
 * ⚠️ 为什么前者可以用 `openDiagnostics()`：那颗按钮的 `click` 回调**只做一件事**
 * —— 调 `onOpenDiagnostics()`，而它接的就是 `controller.openDiagnostics()`。
 * 按钮本身的接线由 `ui-class-contract.test.ts`（类名）+ 下面那个端到端用例守着。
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
  /** 第八轮：echo 回显走模块级变量，不经 storage */
  readLastDiagEcho: () => null,
}));

vi.mock('@platform/storage/diag-store', () => ({
  readDiag: (...a: unknown[]) => mocks.readDiag(...a),
  /** 第七轮新增的定位追踪通道 */
  readDiagTrace: async () => null,
  /**
   * 2026-11-12（task-26）：`logsMeta` 需要这两个。
   *
   * ⚠️ **mock 里少导出会让 `panel.ts` 的探针直接抛** →
   * `logsMeta.ok = false` → 诊断页画"日志读取失败"而**不画 facts**。
   * 这批用例当时就是这么红的（5 条），表现是 `expected '正在采集…' to contain
   * 'InPrivate 权限'` —— 看现象像渲染坏了，实际是 mock 少了一个常量。
   */
  DIAG_LIMIT: 500,
  /** T02：导出动作自己记一条 diag；mock 里必须提供，否则点击导出会抛 */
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
  /**
   * 面板渲染诊断页时会问一次广告命中数（`inspectAdClean`）。这几个用例测的是
   * 诊断**接线**（取数/弹栈/日志三态），与广告无关 —— 桩成"这页没广告位"
   * 即可，它只是让 `adCleanSection()` 画出一段安静的内容。
   * ⚠️ 不桩会直接抛 "No inspectAdClean export is defined on the mock"，
   * 那是 mock 不全，不是被测代码的问题。
   */
  inspectAdClean: () => ({
    candidates: 0,
    marked: 0,
    containerMissing: false,
    verdict: 'dead' as const,
  }),
}));
vi.mock('../../../src/content/site-clean/home-clean', () => ({ applyHomeClean: () => undefined }));

import { PANEL_TABS, mountPanelBody } from '../../../src/content/panel/panel';
import { diagnosticsPane } from '../../../src/content/panel/diagnostics';
import { mountSidebar } from '../../../src/content/panel/sidebar';
import type { PanelModel } from '../../../src/content/panel/panel-data';

/**
 * 面板动作的公共默认值。
 *
 * `streamingIdentity: null` = **这些用例不关心取流身份胶囊**（它们测诊断接线）。
 * 显式传 `null` 而不是省略 —— 字段必填，"省略"与"明确没有"必须能区分。
 */
const ACTS = {
  login: () => undefined,
  logout: async () => ({ ok: true }),
  streamingIdentity: null,
  toggleStreamingIdentity: () => undefined,
  feedAccountEnabled: false,
  toggleFeedAccount: () => undefined,
  /** 本用例不关心重取时的身份来源（`undefined` = 还没读到，走既有判据） */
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

async function flush(): Promise<void> {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
}

/** 只推微任务（模拟"点了但请求还没回来"的瞬间） */
async function flash(): Promise<void> {
  for (let i = 0; i < 4; i += 1) await Promise.resolve();
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.collectFacts.mockResolvedValue([{ label: 'InPrivate 权限', value: '已允许', ok: true }]);
  mocks.readDiag.mockResolvedValue([{ at: 1, step: 'panel/page-state', detail: 'kind=ok' }]);
  mocks.tipFor.mockReturnValue('规则齐全。');
  mocks.readBadgeEnabled.mockResolvedValue(true);
  /**
   * 屏蔽 PCDN 开关也走懒读，**必须给它一个 resolved Promise**。
   *
   * 漏了这条：`vi.fn()` 默认返回 `undefined`，`ensurePcdnFilterRead()` 里
   * `void readPcdnFilterEnabled().then(...)` 会抛 `Cannot read properties of
   * undefined (reading 'then')` —— 而这 14 条用例**全部**会因为进入「显示」Tab
   * 那一步连带红掉，看起来像是诊断接线坏了（实际是我们少给了一个 mock）。
   */
  mocks.readPcdnFilterEnabled.mockResolvedValue(false);
  mocks.readRawCleanOptions.mockResolvedValue({});
  vi.stubGlobal('chrome', {
    runtime: { getManifest: () => ({ version: '0.0.0-test' }), sendMessage: async () => null },
    /**
     * task-26 的存活探针（`probeLogsReadability()`）会调 `storage.local.get(null)`。
     * 这里必须提供 —— 缺了它就抛 → `logsMeta.ok=false` → 诊断页转去画失败态，
     * 这 11 条接线用例会集体变红（而且看起来像是渲染路径坏了）。
     */
    storage: { local: { get: async () => ({}) } },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.textContent = '';
});

/**
 * 进诊断浮层。
 *
 * ⚠️ 2026-11-21（入口重排 C-2）后**不再**从 `c.root` 里找 `.sub-entry` ——
 * 诊断入口搬到了 `sheet-head` 的全局图标按钮，它不在 `c.root` 里（在 sidebar 的壳上）。
 *
 * `c.openDiagnostics()` 就是那颗按钮 `click` 回调的**唯一一件事**
 * （`onOpenDiagnostics()` → `controller.openDiagnostics()`）。
 * "点按钮之后面板还在不在"转移到了下面那个端到端 describe —— 那里必须真的点按钮。
 */
function enterDiag(c: ReturnType<typeof mountPanelBody>): void {
  c.openDiagnostics();
}

describe('★ 诊断浮层接线', () => {
  it('★ 进诊断浮层后压栈，并懒加载 collectFacts', async () => {
    const c = mountPanelBody(ACTS);
    c.setModel(model());
    c.showTab('display');

    // 进入前**不应**拉数据（懒加载）
    expect(mocks.collectFacts).not.toHaveBeenCalled();

    enterDiag(c);

    expect(c.depth()).toBe(1);
    await flush();
    expect(mocks.collectFacts).toHaveBeenCalledTimes(1);
  });

  it('★★ collectFacts 收到的是 pageView: null，不是 undefined', async () => {
    /**
     * 这是本阶段最容易写错的一条：不传参数（`undefined`）会让 `collectFacts`
     * 用 `chrome.tabs.query` 去找**别的**视频标签页，诊断页就显示别人的数据。
     *
     * 反例：把 `{ pageView: model?.pageView ?? null }` 改成 `collectFacts()` → 本条必红。
     */
    const c = mountPanelBody(ACTS);
    c.setModel(model());
    c.showTab('display');
    enterDiag(c);
    await flush();

    expect(mocks.collectFacts).toHaveBeenCalledTimes(1);
    const arg = mocks.collectFacts.mock.calls[0]?.[0] as { pageView?: unknown } | undefined;
    expect(arg, 'collectFacts 调用缺少参数对象').toBeDefined();
    expect('pageView' in (arg ?? {})).toBe(true);
    // ★ 必须是显式 null，不能是 undefined
    expect(arg?.pageView).toBeNull();
  });

  it('数据到了之后画出自检行与日志', async () => {
    const c = mountPanelBody(ACTS);
    c.setModel(model());
    c.showTab('display');
    enterDiag(c);
    await flush();

    expect(c.root.textContent).toContain('InPrivate 权限');
    expect(c.root.textContent).toContain('已允许');
    // 用户明确要求删掉那句"先看日志里的取流通道结局"引导文案；日志本身照常写
    expect(c.root.textContent).not.toContain('取流通道');
    expect(c.root.querySelector('[title*="panel/page-state"]')).toBeNull();
  });

  it('★ 点返回弹栈，回到原 Tab', async () => {
    const c = mountPanelBody(ACTS);
    c.setModel(model());
    c.showTab('display');
    enterDiag(c);
    await flush();
    expect(c.depth()).toBe(1);

    c.root.querySelector('.sub-back')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await flush();
    expect(c.depth()).toBe(0);
  });

  it('ok===true 的行带 ok class（绿），ok===false 带 bad（红）', async () => {
    mocks.collectFacts.mockResolvedValue([
      { label: '好', value: 'a', ok: true },
      { label: '坏', value: 'b', ok: false },
      { label: '中性', value: 'c' },
    ]);
    const c = mountPanelBody(ACTS);
    c.setModel(model());
    c.showTab('display');
    enterDiag(c);
    await flush();

    /**
     * ⚠️ 断言必须**限定在 `.diag-facts`（自检信息那块）**里。
     *
     * 2026-11-17（T7）：诊断浮层在自检信息**之前**新增了「本次加载」区块，
     * 它也由 `factRow()` 拼出来（因此也是 `.diag-row`）。原来这三条按
     * `c.root.querySelectorAll('.diag-row')` 数全屏，于是把新块的那些行
     * 一起数了进去（中性行从 1 变 2）。
     *
     * 本用例的本意是"自检项的三种 ok 值各画成什么样"，**主语是自检信息**，
     * 所以收窄到 `.diag-facts` 不是放宽判据，是把它写准确 —— 顺带让以后
     * 再往这个浮层加行时不会误伤。
     */
    const facts = c.root.querySelector('.diag-facts');
    expect(facts).not.toBeNull();

    expect(facts?.querySelector('.diag-row.ok')).not.toBeNull();
    expect(facts?.querySelector('.diag-row.bad')).not.toBeNull();
    // 中性行既不是 ok 也不是 bad
    const rows = [...(facts?.querySelectorAll('.diag-row') ?? [])];
    expect(
      rows.filter((r) => !r.classList.contains('ok') && !r.classList.contains('bad')).length,
    ).toBe(1);
  });

  /**
   * ## 每次进入都要重取（2026-11-10 第七轮）
   *
   * smoke 实测：第二次进诊断浮层（隔 6 秒）**没有任何新增的 `diag/facts` 日志**
   * ——说明原实现 `if (diagData !== null) return` 只在首次拉过一次。
   *
   * 后果：**一次失败后永远显示旧结果**。诊断工具最要紧的就是"现在这一刻"。
   */
  it('★★ 第二次进入诊断浮层会**重新**取数（不是只拉一次）', async () => {
    const c = mountPanelBody(ACTS);
    c.setModel(model());
    c.showTab('display');

    enterDiag(c);
    await flush();
    expect(mocks.collectFacts).toHaveBeenCalledTimes(1);

    // 返回，再进一次
    c.root.querySelector('.sub-back')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await flush();
    enterDiag(c);
    await flush();

    // ★ 必须第二次也拉了
    expect(mocks.collectFacts).toHaveBeenCalledTimes(2);
  });

  it('★ 点「⟳」刷新按钮会重新取数', async () => {
    const c = mountPanelBody(ACTS);
    c.setModel(model());
    c.showTab('display');
    enterDiag(c);
    await flush();
    expect(mocks.collectFacts).toHaveBeenCalledTimes(1);

    // 找刷新按钮（aria-label="重新采集"）
    const refresh = c.root.querySelector('[aria-label="重新采集"]');
    expect(refresh, '没找到刷新按钮').not.toBeNull();
    refresh?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await flush();

    expect(mocks.collectFacts).toHaveBeenCalledTimes(2);
  });

  it('多次刷新不会并发堆积（in-flight 去重）', async () => {
    /**
     * `loadDiag` 里有 `if (diagLoading) return`。
     * 连点刷新不应该同时发出多个请求。
     */
    /** 显式标注类型，否则 TS 会把闭包里的赋值收窄成 never */
    let release: (() => void) | undefined;
    mocks.collectFacts.mockImplementation(
      () =>
        new Promise((r) => {
          release = () => {
            r([{ label: 'x', value: 'y', ok: true }]);
          };
        }),
    );
    const c = mountPanelBody(ACTS);
    c.setModel(model());
    c.showTab('display');
    enterDiag(c);
    await flush();
    expect(mocks.collectFacts).toHaveBeenCalledTimes(1);

    // 在第一次还没回来时，连点刷新
    for (let i = 0; i < 3; i += 1) {
      c.root
        .querySelector('[aria-label="重新采集"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flash();
    }
    // 仍只有第一次那次（in-flight 去重）
    expect(mocks.collectFacts).toHaveBeenCalledTimes(1);

    release?.();
    await flush();
    // 能走到这里说明没有并发堆积
    expect(true).toBe(true);
  }, 10_000);
});

describe('★ 端到端：点「诊断」后不会收起（2026-11-10 真机 bug 修复）', () => {
  /**
   * ## 用户报的原话
   *
   * > 「点击诊断、账号等按钮时面板会直接消失，而不会直接跳转到对应的界面，
   * > 需要再次唤起面板才能显示」
   *
   * ## 这条测什么
   *
   * `panel.ts` 的 `openDiagnostics()` 只负责压栈 + 重取，**它不管"面板是否还开着"**；
   * 开合由 `sidebar.ts` 的钉住态决定。两者分属不同文件，所以需要一条
   * **把它们接起来**的测试 —— 单测各自绿、真机不可用，正是上一轮的教训。
   *
   * ## ⚠️ 2026-11-21（入口重排 C-2）后这条更重要了
   *
   * 诊断入口从「显示」Tab 的 `.sub-entry` 搬到了 `sheet-head` 的 `.diag-open` 图标。
   * 新按钮**自己也要 `stopPropagation()`**（否则点击冒泡到 B站 页面），
   * 而它**不能**因为拦冒泡而让面板在鼠标离开时收起 —— 钉住靠 `panel` 上的
   * 捕获阶段监听，早于按钮自己的冒泡拦截，所以这条必须**真的点那颗按钮**才测得出来。
   * 用 `controller.openDiagnostics()` 绕过按钮的用例覆盖不到这一点。
   */
  it('★★ 点头部诊断图标后：进入二级浮层，且面板保持打开（不因鼠标离开收起）', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const shadow = host.attachShadow({ mode: 'open' });

    const controller = mountPanelBody({
      ...ACTS,
    });
    controller.setModel(model());
    /**
     * ⚠️ 接线必须与 `entrypoints/content-panel.content.ts` 一致：
     * `onOpenDiagnostics: () => controller.openDiagnostics()`。
     * 少了这一项，`sidebar.ts` 压根不渲染 `.diag-open`（不传就不画），
     * 下面那句 find 会拿到 undefined —— 那时报的是"没有诊断入口"，而不是"按钮坏了"。
     */
    const sidebar = mountSidebar(shadow, {
      body: controller.root,
      onOpenDiagnostics: () => {
        controller.openDiagnostics();
      },
    });
    controller.showTab('display');

    const panel = shadow.querySelector('.panel') as HTMLElement;
    // 点胶囊展开（ADR 0053：不再有 hover 开合）
    const capsule = shadow.querySelector('.capsule');
    expect(capsule, '找不到悬浮胶囊').not.toBeNull();
    capsule?.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
    expect(sidebar.isOpen()).toBe(true);

    // 点 `sheet-head` 里的诊断图标
    const diagBtn = shadow.querySelector('.diag-open');
    expect(diagBtn, 'sheet-head 里没有诊断图标按钮').not.toBeNull();
    diagBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    // 进入了二级浮层
    expect(controller.depth()).toBe(1);
    // ★ 面板保持打开 —— 鼠标离开恒不收起（旧钉住态已整体删除）
    expect(sidebar.isOpen()).toBe(true);

    panel.dispatchEvent(new MouseEvent('mouseleave'));
    expect(sidebar.isOpen(), '点完诊断，鼠标一离开面板就消失了 —— 正是用户报的 bug').toBe(true);

    sidebar.dispose();
  });

  it('★ 任何 Tab 都能进诊断（不只「显示」）', () => {
    /**
     * C-2 的全部意义就在这一条：诊断入口是**全局**的。
     *
     * 旧位置（「显示」Tab 里的 `.sub-entry`）要求用户先切 Tab 才能排查 ——
     * 用户在「画质」页发现画质不对，得先切到「显示」才找得到入口。
     *
     * 反例：把 `.diag-open` 的渲染条件改回"只在 display Tab 时画" → 本条红。
     */
    const host = document.createElement('div');
    document.body.appendChild(host);
    const shadow = host.attachShadow({ mode: 'open' });
    const controller = mountPanelBody({ ...ACTS });
    controller.setModel(model());
    const sidebar = mountSidebar(shadow, {
      body: controller.root,
      onOpenDiagnostics: () => {
        controller.openDiagnostics();
      },
    });

    for (const tab of PANEL_TABS) {
      controller.showTab(tab);
      expect(
        shadow.querySelector('.diag-open'),
        `在「${tab}」Tab 上找不到诊断图标入口`,
      ).not.toBeNull();
    }

    sidebar.dispose();
  });

  it('★ 不传 `onOpenDiagnostics` 时**不渲染**按钮（不许有死控件）', () => {
    /**
     * handoff §2.3 第 9 条：渲染一个点了没反应的图标比没有更糟。
     * 单测与"面板还没接上"的路径都不传这一项，那时头部只该有标题与 ×。
     */
    const host = document.createElement('div');
    document.body.appendChild(host);
    const shadow = host.attachShadow({ mode: 'open' });
    const sidebar = mountSidebar(shadow);
    expect(shadow.querySelector('.diag-open')).toBeNull();
    expect(shadow.querySelector('.close'), '× 必须还在').not.toBeNull();
    sidebar.dispose();
  });
});

describe('★ 角标开关接线', () => {
  it('★ 进净化 Tab 才懒读角标开关', async () => {
    const c = mountPanelBody(ACTS);
    c.setModel(model());
    // 默认在画质 Tab：不应读
    await flush();
    expect(mocks.readBadgeEnabled).not.toHaveBeenCalled();

    c.showTab('display');
    await flush();
    expect(mocks.readBadgeEnabled).toHaveBeenCalledTimes(1);
  });

  it('★ 拨开关会写入 storage', async () => {
    const c = mountPanelBody(ACTS);
    c.setModel(model());
    c.showTab('display');
    await flush();

    // 找「页内角标」那一行的 checkbox
    let target: HTMLInputElement | null = null;
    for (const row of c.root.querySelectorAll('.row')) {
      if (row.querySelector('.row-label')?.firstElementChild?.textContent === '页内角标') {
        target = row.querySelector('input');
      }
    }
    expect(target, '没找到页内角标开关').not.toBeNull();

    if (!target) return;
    target.checked = false;
    target.dispatchEvent(new Event('change', { bubbles: true }));
    await flush();

    expect(mocks.writeBadgeEnabled).toHaveBeenCalledWith(false);
  });
});

/**
 * ## ★★ 日志读失败必须**看得见**，而且不能长得像"没有日志"（2026-11-12，task-26）
 *
 * 用户在孤儿态（`Extension context invalidated`）下导出诊断，拿到 `"logs": []`
 * —— 和"这台机器真的一条日志都没记"**完全一样**。界面上也是同一个问题：
 * 旧实现只判 `logs.length === 0`，于是「读取失败」和「真的没有」都渲染成
 * 「还没有日志。」。
 *
 * 这两条守的是**用户最容易看到的那一眼**：
 * - 读失败 → 必须说"读取失败" + 给用户可执行的下一步（刷新页面）
 * - 真没有 → 才可以显示"还没有日志。"
 *
 * ⚠️ 判据是 `logsMeta.ok`，**不是** `logs.length`。若实现改成用 length 推，
 * 第一条必红（因为读失败时 logs 也是空数组）。
 */
describe('★★ 日志读失败 vs 真的没有日志（task-26）', () => {
  /** 进诊断浮层并等数据回来 */
  async function enterDiagAndFlush(c: ReturnType<typeof mountPanelBody>): Promise<void> {
    /**
     * ⚠️ 2026-11-21（入口重排 C-2）：原来这里在「显示」Tab 里找 `.sub-entry`。
     * 诊断入口现在是 `sheet-head` 的全局图标按钮（不在 `c.root` 里），
     * 所以改用 `c.openDiagnostics()` —— 那就是那颗按钮 `click` 回调的全部内容。
     * 这是本文件第三处同类改动（另两处在文件头部与「诊断浮层接线」那个 describe）。
     */
    c.openDiagnostics();
    await flush();
  }

  it('★★ 孤儿态：读不到时显示读取失败，不显示「还没有日志。」', async () => {
    /**
     * 模拟孤儿态：`chrome.storage` 整个不可用（真实表现就是抛这个固定串）。
     */
    vi.stubGlobal('chrome', {
      runtime: { getManifest: () => ({ version: '0.0.0-test' }), sendMessage: async () => null },
      storage: {
        local: {
          get: async () => {
            throw new Error('Extension context invalidated.');
          },
        },
      },
    });
    mocks.readDiag.mockResolvedValue([]);

    const c = mountPanelBody(ACTS);
    c.setModel(model());
    c.showTab('display');
    await enterDiagAndFlush(c);

    const text = c.root.textContent ?? '';
    expect(text, '读失败被渲染成了"还没有日志。"——这正是用户误判的成因').not.toContain(
      '还没有日志',
    );
    expect(text).toContain('诊断日志读取失败');
    // 必须给出用户能做的动作
    expect(text).toContain('刷新');
    // 自检事实仍然要画（失败的是日志通道，不是整页）
    expect(text).toContain('InPrivate 权限');
  });

  it('★ 真的没有日志时才显示「还没有日志。」', async () => {
    mocks.readDiag.mockResolvedValue([]);
    const c = mountPanelBody(ACTS);
    c.setModel(model());
    c.showTab('display');
    await enterDiagAndFlush(c);

    const text = c.root.textContent ?? '';
    expect(text).toContain('还没有日志');
    expect(text).not.toContain('诊断日志读取失败');
  });

  it('★★ 导出 JSON 里 `logsMeta.ok` 是**真信号**，不是由 length 推出来的', async () => {
    /**
     * 这是本卡的核心理由：只加 `count` 修不了缺陷 —— 孤儿态下 count 同样是 0。
     * 所以导出包里必须有一个**独立于 logs.length** 的 ok。
     */
    vi.stubGlobal('chrome', {
      runtime: { getManifest: () => ({ version: '0.0.0-test' }), sendMessage: async () => null },
      storage: {
        local: {
          get: async () => {
            throw new Error('Extension context invalidated.');
          },
        },
      },
    });
    mocks.readDiag.mockResolvedValue([]);

    const c = mountPanelBody(ACTS);
    c.setModel(model());
    c.showTab('display');
    await enterDiagAndFlush(c);

    c.root.querySelector('.sub-entry')?.parentElement?.querySelector('.sub-entry');
    /** 找「导出诊断 JSON」并点它（downloadJson 在 jsdom 里会走 Blob/URL） */
    let exported: string | null = null;
    const origCreate = URL.createObjectURL;
    /**
     * ⚠️ `revokeObjectURL` 也必须 stub —— jsdom 没有它，而 `downloadJson()`
     * 里有一个 `setTimeout(…, 0)` 会在**用例结束之后**调它 → vitest 报
     * Unhandled Error。那种错误不会让用例变红，但会**掩盖**真正的失败。
     *
     * ⚠️ 而且**不能在这里还原**：那个 `setTimeout` 是排在用例之后跑的，
     * 一还原就又是 `undefined`。所以留在全局（本文件所有用例共用，
     * 只有这一条会触发导出，不会互相干扰）。
     */
    URL.createObjectURL = ((blob: Blob) => {
      void blob.text().then((t) => {
        exported = t;
      });
      return 'blob:fake';
    }) as typeof URL.createObjectURL;
    URL.revokeObjectURL = (() => undefined) as typeof URL.revokeObjectURL;
    try {
      const btn = [...c.root.querySelectorAll('.sub-entry')].find((e) =>
        e.textContent?.includes('导出'),
      );
      expect(btn, '没找到导出按钮').toBeDefined();
      btn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      for (let i = 0; i < 20; i += 1) await Promise.resolve();
    } finally {
      URL.createObjectURL = origCreate;
    }

    expect(exported, '没有捕获到导出内容').not.toBeNull();
    const obj = JSON.parse(exported ?? '{}') as {
      logs: unknown[];
      /** T02：v1 的 logsMeta 收敛进 v2 的 readIntegrity（同一语义，字段白名单化） */
      readIntegrity?: { ok: boolean; err: string | null; count: number; limit: number };
    };
    expect(obj.logs).toEqual([]);
    expect(obj.readIntegrity, '导出里没有读取完整性信息，孤儿态依旧伪装成"没有日志"').toBeDefined();
    expect(obj.readIntegrity?.ok, 'logs 是空数组但 ok 却是 true —— 假正常').toBe(false);
    expect(obj.readIntegrity?.err).toBe('Extension context invalidated.');
    expect(obj.readIntegrity?.count).toBe(0);
    /** 上限从 diag-store 导入，不许写死（T01 已从 30 升到 500） */
    expect(obj.readIntegrity?.limit).toBe(500);
    /** T02 可观测闭环：导出动作自己留一行 schema/count 日志 */
    expect(mocks.diag).toHaveBeenCalledWith('panel/log-export', 'schema=2 count=0');
  });

  /**
   * ## 为什么选导出侧兜底**函数**的单元测试，而不是端到端
   *
   * verifier 的 RV3 把导出兜底改成 `ok:true` / `err:null`，20 + 14 条**一条不红**。
   * 我按它说的去补端到端，结果撞出一个更基本的事实：
   *
   * **`diagData === null` 时导出按钮根本不存在。** `render()` 在
   * `panel.ts:1028` 就 `if (diagData === null) { 画「正在采集诊断信息…」; return; }`，
   * 二级浮层（连同里面的「导出诊断 JSON」）压根没画出来。而 `openDiag` 是
   * **先 `diagData = null` 再 `loadDiag()`** —— 进得去的那一刻永远是 null。
   *
   * ⇒ **那条路径在界面上点不到**（除非采集永远不回来，而那种情况下也没有按钮）。
   * 端到端用例写出来的只会是"等采集回来再导出"，走的**不是** null 分支 ——
   * 我第一版就是这样，导出的 `count` 是 1，`ok` 是 `true`，测了个寂寞。
   *
   * ## 那这段兜底还要不要守？要，但守的位置不同
   *
   * 它是**真实存在的防御**（`?.` 已经保证运行期不炸），只是**不可达**所以没有行为级
   * 断言能覆盖它 —— verifier 的 RV3 零红正是这个原因，不是"忘了测"。
   *
   * 所以改为**源码级守两点**（剥注释后断言）：
   * 1. 导出侧兜底**必须调用** `describeLogsMetaFallback()` —— 这一条直接杀 RV3：
   *    变异把它写成 `ok:true, err:null` 字面量，就不再调用那个函数了。
   * 2. 兜底**不许**自己写 `ok:` 字面量 —— 否则两处又会长出各自的判断。
   */
  it('★★★ 导出侧兜底必须复用 `describeLogsMetaFallback()`，不许自己写 ok/err 字面量', async () => {
    const { readFile } = await import('node:fs/promises');
    const src = await readFile('src/content/panel/panel.ts', 'utf8');
    /**
     * T04：导出组装从 `exportJson` 内联搬到了 `writeLogExport()`（二级日志页要传 scope），
     * 守卫跟着移到那个唯一出口，判据不变：兜底必须复用 fallback 函数。
     */
    const start = src.indexOf('const writeLogExport =');
    expect(start, '找不到 writeLogExport 导出出口').toBeGreaterThan(-1);
    /** 截到 diagnostics case 的闭合为止（花括号配平，避免切到别的回调） */
    let depth = 0;
    let i = src.indexOf('{', start);
    const open = i;
    for (; i < src.length; i += 1) {
      if (src[i] === '{') depth += 1;
      else if (src[i] === '}') {
        depth -= 1;
        if (depth === 0) break;
      }
    }
    const block = src.slice(open, i + 1);
    expect(block.length, '切片为空，配平坏了').toBeGreaterThan(50);
    const codeOnly = block.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

    expect(codeOnly, '导出侧兜底没有复用 describeLogsMetaFallback()').toMatch(
      /logsMeta:\s*diagData\?\.logsMeta\s*\?\?\s*\{[^}]*\.\.\.describeLogsMetaFallback\(\)/,
    );
    expect(codeOnly, '导出侧兜底自己写了 ok/err 字面量 —— 两侧又开始各写一份').not.toMatch(
      /\b(?:ok|err)\s*:/,
    );
  });
});

/**
 * ## ★★ 概览卡四指标点击必须"真的跳过去"（2026-11-20 实机 bug）
 *
 * 用户原话：「点击正常、需处理、异常、未知这四个小卡片之后不会正确的
 * 调整到对应的出现正常、需处理、异常、未知的位置」。
 *
 * 旧实现把四档绑死到四个 id（异常 → 日志摘要），但真正的红行往往在
 * 「环境自检」；且 `scrollIntoView({block:'nearest'})` 在目标只露一角时不滚。
 * 现在按当前数据找含该档的分组，用 `block:'start'` + 焦点 + 可见提示。
 */
describe('★★ 概览卡四指标跳转', () => {
  const actions = {
    back: () => undefined,
    exportJson: () => undefined,
    refresh: () => undefined,
  };

  function paneWith(): HTMLElement {
    const pane = diagnosticsPane(
      {
        rows: [
          { label: '正常行', value: 'a', ok: true },
          { label: '异常行', value: 'b', ok: false },
          { label: '未知行', value: 'c' },
        ],
        logs: [],
        version: 'test',
        logsMeta: { ok: true, err: null, count: 0, limit: 500, instanceId: 'x', readAt: 0 },
        loading: { kind: 'absent' },
        adClean: { candidates: 0, marked: 0, containerMissing: false, verdict: 'dead' },
      },
      actions,
    );
    document.body.appendChild(pane);
    return pane;
  }

  it('★★ 四个指标都能点到真实存在的目标分组（focus 可断言）', () => {
    const pane = paneWith();
    const expected = [
      'diag-group-facts',
      'diag-group-adclean',
      'diag-group-facts', // 异常行在环境自检，不是日志摘要
      'diag-group-facts',
    ];
    const buttons = [...pane.querySelectorAll<HTMLButtonElement>('.diag-overview-metric')];
    expect(buttons).toHaveLength(4);

    buttons.forEach((button, index) => {
      // 先确认目标 id 真在渲染出的 DOM 里（不是 querySelector 返回 null 后静默 return）
      expect(
        pane.querySelector(`#${expected[index]}`),
        `目标 ${expected[index]} 不存在`,
      ).not.toBeNull();
      button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      expect(
        (document.activeElement as HTMLElement | null)?.id,
        `第 ${index + 1} 张卡没跳到 ${expected[index]}`,
      ).toBe(expected[index]);
    });
    pane.remove();
  });

  it('★★ 计数为 0 的档位：不跳转、不高亮、只就地反馈（用户实测修正）', () => {
    const pane = diagnosticsPane(
      {
        rows: [{ label: '正常行', value: 'a', ok: true }],
        logs: [],
        version: 'test',
        logsMeta: { ok: true, err: null, count: 0, limit: 500, instanceId: 'x', readAt: 0 },
        loading: { kind: 'absent' },
        // 不传 adClean ⇒ 「需处理」计数为 0
      },
      actions,
    );
    document.body.appendChild(pane);

    const warnButton = pane.querySelector<HTMLButtonElement>('.diag-overview-warn');
    expect(warnButton).not.toBeNull();
    expect(warnButton?.textContent).toContain('0');
    expect(warnButton?.classList.contains('diag-overview-empty')).toBe(true);
    expect(warnButton?.getAttribute('aria-disabled')).toBe('true');
    expect(warnButton?.title).toContain('当前没有需处理项');

    // 没有可跳目标：聚焦、滚动、高亮一个都不许发生
    const scrollSpy = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: scrollSpy,
    });
    warnButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(scrollSpy).not.toHaveBeenCalled();
    expect(pane.querySelector('.diag-group-focus')).toBeNull();
    expect((document.activeElement as HTMLElement | null)?.id).not.toBe('diag-group-adclean');

    const feedback = pane.querySelector<HTMLElement>('[role="status"]');
    expect(feedback, '没有可见反馈元素').not.toBeNull();
    expect(feedback?.hidden).toBe(false);
    expect(feedback?.textContent).toContain('当前没有需处理项');
    expect(feedback?.getAttribute('aria-live')).toBe('polite');
    Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
    pane.remove();
  });

  it('★★ 跳转函数的兜底路径也不许"跳到最近位置"', async () => {
    /**
     * 0 档在 `overviewCard` 就被挡住了；这是第二道闸：即使计数 > 0、但目标分组
     * 不在 DOM（动态移除），`jumpTo()` 也只给就地反馈，不 focus / 高亮 / 滚动。
     */
    const { readFile } = await import('node:fs/promises');
    const source = await readFile('src/content/panel/diagnostics.ts', 'utf8');
    expect(source).not.toContain('已跳到最近的信息位置');

    const pane = diagnosticsPane(
      {
        rows: [{ label: '坏行', value: 'x', ok: false }],
        logs: [],
        version: 'test',
        logsMeta: { ok: true, err: null, count: 0, limit: 500, instanceId: 'x', readAt: 0 },
        loading: { kind: 'absent' },
      },
      actions,
    );
    document.body.appendChild(pane);
    // 坏行走 diag-group-facts；把它从 DOM 里摘掉，逼出 !target 兜底
    pane.querySelector('#diag-group-facts')?.remove();

    const scrollSpy = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: scrollSpy,
    });
    pane
      .querySelector<HTMLButtonElement>('.diag-overview-bad')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(scrollSpy).not.toHaveBeenCalled();
    expect(pane.querySelector('.diag-group-focus')).toBeNull();
    expect(pane.querySelector('[role="status"]')?.textContent).toBe('当前没有异常项。');
    Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
    pane.remove();
  });

  it('★★ informational 行不进任何一档的跳转候选（否则「未知」会跳到空组）', () => {
    /**
     * ## 2026-11-23 真机：点「未知」跳到「环境自检」，那里一个未知项都没有
     *
     * `computeOverview()` 早就 `if (row?.informational === true) continue;`，
     * 但 `bucketOfRow()` 没跳过 —— 于是纯展示行（「对比结论」「主账号昵称」
     * 「可见窗口数」「manifest incognito」「代理路径白名单」…）被算成
     * `unknown` 候选，`OVERVIEW_TARGET_ORDER.unknown` 首位是 `diag-group-facts`
     * → 第一个命中就是它 → **一次空跳转**。
     *
     * 这条用例的数据里**没有任何真 unknown 行**，只有一个 informational 行
     * 和一条 `adClean` 的 unknown（净化格）。所以：
     *   - 修复后「未知」目标只能是 `diag-group-adclean`（净化那一格）
     *   - 未修复时会跳到 `diag-group-facts` ← 就是把 informational 算进去了
     *
     * 反向验证：把 `bucketOfRow()` 的 `if (row?.informational === true) return null;`
     * 注掉 → 本条必红（跳到 facts）。
     */
    const pane = diagnosticsPane(
      {
        rows: [
          { label: '正常行', value: 'a', ok: true },
          // 纯展示行：无 ok、显式 informational —— 概览不计它，跳转也不许算它
          { label: '对比结论', value: '无提升（画质相同）', informational: true },
          { label: '主账号昵称', value: 'u_220af459', informational: true },
        ],
        logs: [],
        version: 'test',
        logsMeta: { ok: true, err: null, count: 0, limit: 500, instanceId: 'x', readAt: 0 },
        // ⚠️ 用 'unanswered' 而不是 'ok'/'absent'：'absent' 会自己贡献一个 unknown，
        // 让「未知」变成 2，本条就分不清多出来那个是 informational 还是 loading；
        // 'ok' 要带完整 snapshot；'unanswered' 只落 bad 一档，**不污染 unknown**。
        loading: { kind: 'unanswered' },
        // 唯一的 unknown 来源：非播放页的 suspect → unknown。
        // 这样「未知」有且只有一个真实目标，且它不在 facts 组。
        adClean: { candidates: 3, marked: 0, containerMissing: false, verdict: 'suspect' },
      },
      actions,
    );
    document.body.appendChild(pane);

    const unknownButton = pane.querySelector<HTMLButtonElement>('.diag-overview-unknown');
    expect(unknownButton, '未知指标卡不存在').not.toBeNull();
    expect(unknownButton?.textContent).toContain('1');

    unknownButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const landed = (document.activeElement as HTMLElement | null)?.id;
    expect(
      landed,
      'informational 行被算成了 unknown 候选 → 跳到没有未知项的环境自检（空跳转）',
    ).toBe('diag-group-adclean');
    pane.remove();
  });

  it('★★ pgc 页净化格不进跳转候选：「未知」必须落到真有未知项的分组', () => {
    /**
     * ## 净化器在 pgc / festival 页没启动 → 计数和跳转**都要**排除
     *
     * `computeOverview()` 里 `adsNotRun` 已把那一格排除出计数；
     * 若 `bucketsByGroup` 不跟着排除，就会出现「概览说有 1 个未知、
     * 点下去跳到净化组、但净化组里一个未知项都没有」—— 与上一条同源的另一种空跳转。
     *
     * ## ⚠️ 为什么这条 fixture 必须让「未知」> 0
     *
     * 计数为 0 的档位在 `overviewCard` 那层就被挡住了（`diag-overview-empty`
     * + `aria-disabled`），点击**根本走不到** `jumpTo()`。
     * 用 `unknown === 0` 去测 `bucketsByGroup`，等于什么都没测 —— 这条用例
     * 的第一版就是这么写的，注掉 `adCleanNotRun` 之后**照样全绿**。
     *
     * 所以这里让 `loading: absent` 自己贡献 1 个 unknown（它是真未知，
     * 该计数），于是按钮可点、`jumpTo()` 一定会执行；区别只在于查到哪个分组：
     *   - 正确：`diag-group-facts` 没有 unknown → `diag-group-adclean` 被排除 → 落到 **playback**
     *   - 有 bug：`diag-group-adclean` 挂着 'unknown' → 落到 **adclean**
     *
     * 反向验证：把 ④ 的 `adCleanNotRun` 从条件里去掉 → 本条必红。
     */
    const pane = diagnosticsPane(
      {
        rows: [{ label: '正常行', value: 'a', ok: true }],
        logs: [],
        version: 'test',
        logsMeta: { ok: true, err: null, count: 0, limit: 500, instanceId: 'x', readAt: 0 },
        // absent → 贡献 1 个 unknown（真未知，必须计数；同时让按钮可点）
        loading: { kind: 'absent' },
        // pgc 页 + dead → adCleanBucket 返回 unknown，但净化器没启动 → 计数与跳转都不许算
        adClean: { candidates: 0, marked: 0, containerMissing: false, verdict: 'dead' },
        playPageKind: 'pgc',
      },
      actions,
    );
    document.body.appendChild(pane);

    // 概览里「未知」= 1，且**只**来自 loading（净化格没启动，不计数）
    const unknownButton = pane.querySelector<HTMLButtonElement>('.diag-overview-unknown');
    expect(unknownButton?.textContent, '未知只剩 loading 那 1 个').toContain('1');
    expect(unknownButton?.classList.contains('diag-overview-empty'), '按钮必须可点').toBe(false);

    unknownButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    const landed = (document.activeElement as HTMLElement | null)?.id;
    expect(landed, '净化器没启动的页，那一格不许成为跳转目标').toBe('diag-group-playback');
    expect(landed).not.toBe('diag-group-adclean');
    pane.remove();
  });
});

/**
 * ## ★★ 两个"异常"必须一眼可分（2026-11-20 用户提问）
 *
 * 概览卡数的是自检状态 bad；日志摘要数的是日志等级 E/C。
 * 旧文案两处都只写「异常」，用户看到「概览 1 / 日志 0」以为算错了。
 * 数字各自如实，靠文案消歧，不强行对齐。
 */
describe('★★ 自检异常 vs 日志异常：文案口径分离', () => {
  it('★★ 同一屏里概览说"自检状态异常"，日志说"日志异常"', () => {
    const pane = diagnosticsPane(
      {
        rows: [{ label: '坏自检', value: 'x', ok: false }],
        logs: [{ at: 1, step: 'probe', detail: 'info', level: 'I', from: 'x' }],
        version: 'test',
        logsMeta: { ok: true, err: null, count: 1, limit: 500, instanceId: 'x', readAt: 0 },
        loading: { kind: 'absent' },
      },
      { back: () => undefined, exportJson: () => undefined, refresh: () => undefined },
    );

    const badMetric = pane.querySelector<HTMLButtonElement>('.diag-overview-bad');
    expect(badMetric?.getAttribute('aria-label')).toContain('自检状态异常');
    const summary = pane.querySelector('.diag-log-summary')?.textContent ?? '';
    expect(summary).toContain('日志异常 0');
    expect(summary).toContain('日志信息 1');
    expect(summary).toContain('按日志等级计数，不同于上方自检状态');
  });
});

/**
 * ★★ 净化卡在**播放页**的误报（2026-11-23，用户截图「需处理 1」）。
 *
 * ## 症状
 *
 * 番剧播放页恒挂 1 个「需处理」：`adClean = {candidates:0, verdict:'dead'}` ——
 * 而番剧页**本来就没有信息流广告位**。用户裁决：「改成不报警（中性）」。
 *
 * ## 这个 describe 守什么（三条都必须同时成立）
 *
 * | # | 断言 | 反例 |
 * | --- | --- | --- |
 * | 1 | 传 `playPageKind:'pgc'` → 概览「需处理」= 0 | 只改了 `overview.ts`、忘了 `diagnostics.ts` 传参 |
 * | 2 | 传 `playPageKind:'pgc'` → 卡片上**两处**都没有 `warn` 类 | 只改了结论句、忘了计数行（同一段里有两个 `classList.add('warn')`） |
 * | 3 | 不传 `playPageKind` → 仍然 warn（既有行为一个字节都没变） | 把降级写成"只要 dead 就中性" → 首页信息流的真失效被静默放过 |
 *
 * 反向验证：把 `diagnosticsPane()` 里 `computeOverview(...)` 的第 5 参
 * `data.playPageKind` 删掉 → 第 1、2 条必红（概览会回到 1，卡片重新带 warn）。
 */
describe('★★ 净化档位：播放页 dead 不再报「需处理」', () => {
  const actions = {
    back: () => undefined,
    exportJson: () => undefined,
    refresh: () => undefined,
  };

  /** 真机那条观测，逐字段照抄（`pluma-log-20261121-043952.json`） */
  const DEAD = { candidates: 0, marked: 0, containerMissing: false, verdict: 'dead' } as const;

  /**
   * 最小可用数据；每个用例只覆盖自己关心的那一两个字段（避免 fixture 漂移）。
   *
   * ## ⚠️ 2026-11-23 第五轮：`loading` 从 `absent` 换成 `unanswered`
   *
   * 原先用 `absent`（本页没有这条通道）。它在 `computeOverview()` 里落
   * `unknown` —— 那是一个**真未知**，必须计数。于是本组用例的「未知」计数
   * 恒等于「`absent` 那 1 个 +（若净化格没被排除）净化那 1 个」，只能写成
   * `toContain('1')` + `not.toContain('2')` 这种**间接**表达，
   * 而「净化格整格不计数」这件事从来没有被直接断言成 `0`。
   *
   * 换成 `unanswered`（取流请求没应答）之后：它落 **bad**（`bad=1`），
   * **不污染 unknown**。于是「未知」的期望值天然就是 `0` ——
   * 只要净化格被正确排除。这样断言 `'0'` 是可直接承重的：
   * 注掉 `overview.ts` 的 `adsNotRun` → 未知立刻变 1 → 本条红。
   *
   * `absent → unknown` 那条口径**没有被丢掉**：
   * 下一个 describe 的「pgc 页净化格不进跳转候选」用的就是 `absent`
   * （它需要「未知」> 0 才能让按钮可点），那里钉着。
   *
   * ⚠️ 不用 `ok`：`ok` 分支要读 `outcome.snapshot.actual`，得配一份十几字段的快照。
   */
  function paneData(kind?: 'pgc' | 'video' | 'festival'): Parameters<typeof diagnosticsPane>[0] {
    return {
      rows: [
        { label: '正常行', value: 'a', ok: true },
        /**
         * ## 第五处改动的面板侧证据：中性基线行必须**不进四档**
         *
         * `collect.ts` 给 `pgc` / `festival` 的 `absent` 基线行打了
         * `informational: true`（而不是只"不设 ok"）。本行逐字复刻那个形状：
         * 无 `ok`、有 `informational`。
         *
         * 它在 `computeOverview()` 与 `bucketOfRow()` 两处都该被跳过 ——
         * 若只在其中一处跳过，就会出现「概览说未知 0、点下去却跳到自检」，
         * 或「概览说未知 1、跳转却说没有」这种分裂。
         *
         * 反向验证：把 `collect.ts` 的
         * `...(absentOnPlayPage ? { informational: true } : {})` 注掉
         * （即本行变成 `{ label, value }` 无 ok）→ 本组三条用例的未知全部变 1 → 红。
         */
        {
          label: '主账号基线 · ep:3854817 P1',
          value: '不适用（番剧页不做对比）',
          informational: true,
        },
      ],
      logs: [],
      version: 'test',
      logsMeta: { ok: true, err: null, count: 0, limit: 500, instanceId: 'x', readAt: 0 },
      // unanswered → bad=1；unknown 一格都不贡献，净化格是否计数因此可直读
      loading: { kind: 'unanswered' },
      adClean: DEAD,
      ...(kind === undefined ? {} : { playPageKind: kind }),
    };
  }

  it('★★ pgc 页：概览「需处理」计数为 0，两处纹理都不带 warn', () => {
    const box = diagnosticsPane(paneData('pgc'), actions);
    document.body.appendChild(box);

    const warnButton = box.querySelector<HTMLButtonElement>('.diag-overview-warn');
    expect(warnButton?.textContent, '播放页的 dead 必须降为中性').toContain('0');
    /**
     * ## 2026-11-23 用户第三轮裁决：净化器没启动的页**整格不计数**
     *
     * `pgc` 页的净化器**根本没启动**（`content-home.content.ts:93`
     * `kind === 'other'` 早退，`applyAdClean()` / `installAdObserver()` 都没跑），
     * 那一格不是"判不出"，是"没观测"—— 不产指标。
     *
     * ## 第五轮（2026-11-23）：断言从 `1` 收紧到 `0`
     *
     * 第五处改动给**中性基线行**打了 `informational`，那是另一个不再落
     * `unknown` 的来源。本 fixture 的 `rows` 里没有基线行、`loading` 也换成了
     * `unanswered`（不落 unknown），所以 fixture 里**已经没有任何 unknown 来源** ——
     * 未知必须是 `0`。写成 `1` 会变成"替一个已经不存在的来源背书"。
     *
     * 「不计数」≠「正常」：净化一格没进 good，good 仍是 2（logsMeta + rows），
     * bad 是 1（`loading:unanswered`）。
     */
    const unknownButton = box.querySelector<HTMLButtonElement>('.diag-overview-unknown');
    expect(unknownButton?.textContent, '净化器没启动的页整格不计数，且无其它未知来源').toContain(
      '0',
    );
    expect(unknownButton?.textContent).not.toContain('1');
    expect(unknownButton?.classList.contains('diag-overview-empty'), '0 档必须不可点').toBe(true);
    const goodButton = box.querySelector<HTMLButtonElement>('.diag-overview-good');
    expect(goodButton?.textContent, '「没观测」不许被算成正常').toContain('2');

    const verdict = box.querySelector('#diag-group-adclean .diag-ad-verdict');
    const facts = box.querySelector('#diag-group-adclean .diag-ad-facts');
    expect(verdict, '净化段必须还在（不是整段不画）').not.toBeNull();
    expect(verdict?.textContent, '文案仍是既有的那一句，不许新造第二套说法').toBe(
      '本页没有广告位（正常）。',
    );
    expect(verdict?.classList.contains('warn'), '结论句的 warn 色调必须撤掉').toBe(false);
    /** 计数行是同一段里的**第二处** warn —— 漏改这一处就是"三处口径不一致"的老病 */
    const markedRow = [...(facts?.querySelectorAll('.diag-row') ?? [])].find((r) =>
      r.textContent?.includes('实际命中并标记'),
    );
    expect(markedRow?.classList.contains('warn'), '计数行的 warn 色调必须撤掉').toBe(false);

    box.remove();
  });

  it('★★ 不传 playPageKind → 仍然 warn（既有行为一个字节都没变）', () => {
    /**
     * 这条守的是**向后兼容 + 纪律 1**：`playPageKind` 是可选参数，
     * 不传时必须保留旧口径 —— 否则"类型未知"（首页 / 手工构造的数据）
     * 会跟着一起降级，而那恰恰是判据真失效时唯一会报警的地方。
     */
    const box = diagnosticsPane(paneData(), actions);
    document.body.appendChild(box);

    const warnButton = box.querySelector<HTMLButtonElement>('.diag-overview-warn');
    expect(warnButton?.textContent).toContain('1');
    const verdict = box.querySelector('#diag-group-adclean .diag-ad-verdict');
    expect(verdict?.classList.contains('warn'), '类型未知时维持旧警告口径').toBe(true);

    box.remove();
  });

  it('★★ festival 页：与 pgc / video 同口径 —— 计数为 0、两处纹理都不带 warn', () => {
    /**
     * ⚠️ 2026-11-23 第三轮：这条原先钉的是「活动页维持 warn」（已知口径差），
     * 用户补充裁决后**翻面**。
     *
     * 为什么当时会有口径差：正文侧 `adCleanVerdictText()` 早就把活动页算进
     * 「播放页」（`playPageKind !== null && verdict !== 'working'` → 「本页没有广告位
     * （正常）。」），而 `adCleanBucket()` 当时只降 `pgc` / `video` ——
     * 于是活动页「文案说正常、计数仍 warn」。
     * 活动页与番剧 / 普通视频播放页一样**本来就没有信息流广告位**，
     * 那里的 `dead` 是结构性必然，不是证据。裁决：一并降级。
     *
     * 反例：把 `|| playPageKind === 'festival'` 从 `adCleanBucket()` 删掉 → 本条必红。
     */
    const box = diagnosticsPane(paneData('festival'), actions);
    document.body.appendChild(box);

    const warnButton = box.querySelector<HTMLButtonElement>('.diag-overview-warn');
    expect(warnButton?.textContent, '活动页的 dead 也必须降为中性').toContain('0');

    /**
     * 与 pgc 那一组**同数**（`loading:unanswered` 不落 unknown，净化格被排除
     * → 未知 = 0）。这正是"两侧同口径"的可执行表达；上一轮这里比的是 1。
     */
    const unknownButton = box.querySelector<HTMLButtonElement>('.diag-overview-unknown');
    expect(unknownButton?.textContent, '与 pgc 页同口径（未知 = 0）').toContain('0');
    expect(unknownButton?.textContent).not.toContain('1');

    const verdict = box.querySelector('#diag-group-adclean .diag-ad-verdict');
    expect(verdict?.textContent, '文案与 pgc 页完全一致').toBe('本页没有广告位（正常）。');
    expect(verdict?.classList.contains('warn'), '结论句的 warn 色调必须撤掉').toBe(false);

    const facts = box.querySelector('#diag-group-adclean .diag-ad-facts');
    const markedRow = [...(facts?.querySelectorAll('.diag-row') ?? [])].find((r) =>
      r.textContent?.includes('实际命中并标记'),
    );
    expect(markedRow?.classList.contains('warn'), '计数行的 warn 色调必须撤掉').toBe(false);

    box.remove();
  });
});
