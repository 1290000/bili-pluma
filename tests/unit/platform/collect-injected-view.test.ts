// @vitest-environment jsdom

/**
 * `collectFacts(opts)` 的**注入 pageView** 语义（阶段 3，2026-11-10）。
 *
 * ## 这个文件守什么
 *
 * `collectFacts()` 原来无条件 `queryPageState()`，那会用 `chrome.tabs.query`
 * 去找一个**视频标签页**。对 options 页是对的（它不在视频页里），
 * 但对**页内面板**是错的：面板自己就在当前页面里，再查标签页会
 *
 *   - 在首页 / 直播页拿到 `no-tab` → 显示"打开任意视频页后可见"（错：面板说的是当前页）
 *   - 在视频页可能拿到**另一个**标签页的数据（更错）
 *
 * ## ⚠️ 核心判据：`undefined` 与 `null` 不能合并
 *
 * | 传值 | 期望 |
 * | --- | --- |
 * | 不传 | **调** `queryPageState()`（options 行为不变） |
 * | `null` | **不调**，报"本页没有取流数据" |
 * | 有 view | **不调**，用传递进来的那份 |
 *
 * 反例：把 `injected !== undefined` 改成 `injected`（真值判断），
 * "显式传 null 不查标签页"那条必红。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  queryPageState: vi.fn(),
  readPrimaryProfile: vi.fn(),
}));

vi.mock('@platform/page/page-state-client', () => ({
  queryPageState: (...a: unknown[]) => mocks.queryPageState(...a),
}));

vi.mock('@platform/storage/primary-profile-store', () => ({
  readPrimaryProfile: (...a: unknown[]) => mocks.readPrimaryProfile(...a),
}));

import { collectFacts, redactNickname, tipFor } from '@platform/diagnostics/collect';
import type { PageTracksView } from '@shared/types/playinfo';

/** 一份最小可用的 view：主账号基线可用、播放账号有 1080P */
function view(overrides: Partial<PageTracksView> = {}): PageTracksView {
  return {
    pageKey: 'BV1jt421t7XH',
    p: 1,
    updatedAt: 0,
    primary: {
      usable: true,
      reason: 'ssr',
      capability: {
        maxHeight: 1080,
        maxFrameRate: 60,
        maxFrameRateAtTopHeight: 60,
        hasHiRes: false,
        hasDolbyAudio: false,
        providesDolbyVision: false,
        topTrack: null,
        videoCount: 3,
        audioCount: 2,
        topQualityIds: [80],
      },
      user: null,
      mid: null,
      loggedIn: 'yes',
    },
    playback: { capability: null },
    diff: null,
    ...overrides,
  };
}

/** 装一套最小的 chrome，让 `collectFacts` 其余各项都能跑通 */
function installChrome(overrides: Record<string, unknown> = {}): void {
  vi.stubGlobal('chrome', {
    runtime: {
      sendMessage: async (m: { type?: string }) => {
        if (m.type === 'proxy/status')
          return { type: 'proxy/status:ok', enabled: true, ruleCount: 2 };
        if (m.type === 'diag/facts') {
          return {
            type: 'diag/facts:ok',
            facts: {
              incognitoAllowed: true,
              windows: { total: 1, incognito: 0 },
              cookieStores: ['0'],
              dnrRuleIds: { path: [10001], tab: [20001] },
            },
          };
        }
        return { type: 'stats/recent:ok', buckets: [] };
      },
      getManifest: () => ({ version: '0.0.0-test', incognito: 'split' }),
    },
    storage: { local: { get: async () => ({}) } },
    ...overrides,
  });
}

beforeEach(() => {
  mocks.queryPageState.mockReset();
  mocks.queryPageState.mockResolvedValue({ kind: 'no-tab' });
  mocks.readPrimaryProfile.mockReset();
  mocks.readPrimaryProfile.mockResolvedValue(null);
  installChrome();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** 找「当前页取流数据」相关的行 */
function pageRows(rows: { label: string; value: string }[]): { label: string; value: string }[] {
  return rows.filter((r) => r.label.includes('当前页') || r.label.startsWith('主账号基线'));
}

describe('★ 不传 pageView：保持 options 的现行行为', () => {
  it('★ 会调 queryPageState()', async () => {
    mocks.queryPageState.mockResolvedValue({ kind: 'no-tab' });
    await collectFacts();
    expect(mocks.queryPageState).toHaveBeenCalledTimes(1);
  });

  it('no-tab 时给出 options 原本那句话', async () => {
    mocks.queryPageState.mockResolvedValue({ kind: 'no-tab' });
    const rows = await collectFacts();
    const pageRow = rows.find((r) => r.label === '当前页取流数据');
    expect(pageRow?.value).toContain('没有打开的 B站视频页');
  });
});

describe('★ 显式传 null：不查标签页（面板在首页 / 直播页）', () => {
  it('★ 不调 queryPageState() —— 这是本参数存在的理由', async () => {
    /**
     * 反例：把 `injected !== undefined` 改成 `injected` 真值判断，
     * `null` 会被当成"没传" → 又去查标签页 → 本条红。
     */
    await collectFacts({ pageView: null });
    expect(mocks.queryPageState).not.toHaveBeenCalled();
  });

  it('报的是"本页没有"，不是"打开任意视频页后可见"', async () => {
    /**
     * 后者是 options 的口径（它在别的标签页里，让用户去开视频页是对的）。
     * 面板**就在当前页**，说"本页没有"才准确。
     */
    const rows = await collectFacts({ pageView: null });
    const pageRow = rows.find((r) => r.label === '当前页取流数据');
    expect(pageRow?.value).toContain('本页没有取流数据');
    expect(pageRow?.value).not.toContain('打开任意视频页');
  });
});

describe('★ 传 view：用传递进来的那份，不查标签页', () => {
  it('★ 不调 queryPageState()', async () => {
    await collectFacts({ pageView: view() });
    expect(mocks.queryPageState).not.toHaveBeenCalled();
  });

  it('★ 渲染出主账号基线那一行，标的是传入的 pageKey', async () => {
    const rows = await collectFacts({ pageView: view() });
    const baseline = rows.find((r) => r.label.startsWith('主账号基线'));
    expect(baseline).toBeDefined();
    expect(baseline?.label).toContain('BV1jt421t7XH');
    expect(baseline?.ok).toBe(true);
  });

  it('传入的是哪份 view，就渲染哪份（不会串成别的标签页）', async () => {
    /**
     * 这条直接钉住"面板显示的是当前页"这个语义：
     * 即便 `queryPageState()` 会返回别的数据，注入时也完全不用它。
     */
    mocks.queryPageState.mockResolvedValue({
      kind: 'ok',
      view: view({ pageKey: 'BV_OTHER_TAB', p: 9 }),
      tabId: 1,
      title: 'other',
    });

    const rows = await collectFacts({ pageView: view({ pageKey: 'BV_MINE', p: 2 }) });
    const baseline = rows.find((r) => r.label.startsWith('主账号基线'));
    expect(baseline?.label).toContain('BV_MINE');
    expect(baseline?.label).not.toContain('BV_OTHER_TAB');
  });

  it('播放账号为 null 时如实说"尚未收到 playurl"', async () => {
    /**
     * ⚠️ `playback === null` 与 `playback.capability === null` 是**两种不同情况**
     * （前者=没收到响应，后者=收到但解析不出轨道），`collect.ts` 原本就分开处理。
     * 这里传前者，验证注入路径没有把这两支搞混。
     */
    const rows = await collectFacts({ pageView: view({ playback: null }) });
    const pb = rows.find((r) => r.label === '取流账号（页面 playurl 响应）');
    expect(pb?.value).toContain('尚未收到');
  });

  it('★★★ 886p 裁切视频：事实行说「1080P」并附注画面高度', async () => {
    /**
     * 现场（`pluma-log-20261128-010600.json`）：`id=80`(1080P) + 画面 1920x886。
     *
     * 旧实现印的是「最高 886p」—— 看日志的人会以为是解析错误。
     * 现在印「最高 1080P（画面高度 886p，裁切/非 16:9）」，一眼看出是裁切。
     *
     * 反例：把 `tierWithHeightNote()` 换回 `String(cap.maxHeight) + 'p'`
     * → 第一条断言必红（value 里没有 1080P）。
     */
    const rows = await collectFacts({
      pageView: view({
        playback: {
          capability: {
            maxHeight: 886,
            maxFrameRate: 25,
            maxFrameRateAtTopHeight: 25,
            hasHiRes: false,
            hasDolbyAudio: false,
            providesDolbyVision: false,
            topTrack: null,
            videoCount: 12,
            audioCount: 3,
            topQualityIds: [80, 64, 32, 16],
          },
        },
      }),
    });
    const pb = rows.find((r) => r.label === '取流账号（页面 playurl 响应）');
    expect(pb?.value).toContain('1080P');
    expect(pb?.value).toContain('886p');
    expect(pb?.value).toContain('12 条视频轨');
    // 附注只在这种情况下出现：档位名 != 像素高度名
    expect(pb?.value).toContain('裁切');
  });

  it('playback 有对象但 capability 为 null → "收到但解析不出轨道"', async () => {
    const rows = await collectFacts({ pageView: view({ playback: { capability: null } }) });
    const pb = rows.find((r) => r.label === '取流账号（页面 playurl 响应）');
    expect(pb?.value).toContain('解析不出轨道');
  });
});

describe('★ diag/facts 失败 / 部分失败时的降级（2026-11-09 真机验收）', () => {
  /**
   * ## 背景
   *
   * 真机上这 4 项全部读失败，产出了 4 行红字：
   * ```
   * InPrivate 权限   ❌ chrome.extension.isAllowedIncognitoAccess is not a function
   * 窗口列表         ❌ Cannot read properties of undefined (reading 'getAll')
   * cookie 分区      ❌ [...]
   * DNR 规则         ❌ [...]
   * ```
   * 根因是 content script 里那些命名空间**不存在**。现在改走 `diag/facts`。
   *
   * ## 本组守什么
   *
   * | 情况 | 期望 |
   * | --- | --- |
   * | 消息整条失败 | 不崩；那几项产出**中性行**（无 `ok`），**绝不 `ok:false`** |
   * | 部分字段 `null` | 只那一项降级，其余照常 |
   * | DNR 读不到 | **不产出行**（`tipFor()` 靠"行不存在"走中性分支） |
   */

  /** 用自定义的 diag/facts 应答装 chrome */
  function installWithDiagReply(reply: unknown): void {
    installChrome({
      runtime: {
        sendMessage: async (m: { type?: string }) => {
          if (m.type === 'proxy/status')
            return { type: 'proxy/status:ok', enabled: true, ruleCount: 2 };
          if (m.type === 'diag/facts') {
            if (reply instanceof Error) throw reply;
            return reply;
          }
          return { type: 'stats/recent:ok', buckets: [] };
        },
        getManifest: () => ({ version: '0.0.0-test', incognito: 'split' }),
      },
    });
  }

  it('★ 消息抛错 → 不崩，且相关项**不是 ok:false**（未知不是失败）', async () => {
    installWithDiagReply(new Error('Receiving end does not exist'));
    const rows = await collectFacts({ pageView: null });

    const inPrivate = rows.find((r) => r.label === 'InPrivate 权限');
    expect(inPrivate).toBeDefined();
    // ★ 关键：`ok` 必须是 undefined（中性），不能是 false（失败）
    expect(inPrivate?.ok).toBeUndefined();
    expect(inPrivate?.value).toContain('读取失败');
  });

  it('★ 四项全失败时不产出 DNR 那两行（让 tipFor 走中性分支）', async () => {
    installWithDiagReply({ type: 'diag/facts:err', detail: '均读取失败' });
    const rows = await collectFacts({ pageView: null });
    expect(rows.find((r) => r.label === 'DNR 全局路径规则')).toBeUndefined();
    expect(rows.find((r) => r.label === 'DNR 标签页规则')).toBeUndefined();
  });

  it('★ 部分字段 null → 只有那一项降级', async () => {
    installWithDiagReply({
      type: 'diag/facts:ok',
      facts: {
        incognitoAllowed: true,
        windows: { total: 2, incognito: 1 },
        cookieStores: null, // 只有这项失败
        dnrRuleIds: { path: [10001], tab: [] },
      },
    });
    const rows = await collectFacts({ pageView: null });

    expect(rows.find((r) => r.label === 'InPrivate 权限')?.ok).toBe(true);
    expect(rows.find((r) => r.label === '可见窗口数')?.value).toBe('2');
    expect(rows.find((r) => r.label === 'cookie 分区')?.value).toContain('读取失败');
    // DNR 读到了（path 有 1 条）
    expect(rows.find((r) => r.label === 'DNR 全局路径规则')?.ok).toBe(true);
  });

  /**
   * ## `DNR 全局路径规则 = 0` 的**三态**（2026-11-28 改判据）
   *
   * 旧判据是"读到 0 条就 `ok:false`"。于是 guest 态（没登录、压根没有装规则的
   * 理由）也被标红 —— 而同一份日志里「播放代理总开关 = 已开启（0 条路径规则）」
   * 却是 OK，两行相邻却对同一件事给出相反判断。
   *
   * 现在：**只有「本可装却没装」才算故障**（开关开 + 有凭据 + 用扩展身份）。
   */
  it('★★ 读到 0 条 + 开关开 + 有凭据 + extension → **仍然 ok:false**（真故障不许放过）', async () => {
    installChrome({
      runtime: {
        sendMessage: async (m: { type?: string }) => {
          if (m.type === 'proxy/status')
            return { type: 'proxy/status:ok', enabled: true, ruleCount: 0 };
          if (m.type === 'diag/facts') {
            return {
              type: 'diag/facts:ok',
              facts: {
                incognitoAllowed: true,
                windows: null,
                cookieStores: null,
                dnrRuleIds: { path: [], tab: [] },
              },
            };
          }
          return { type: 'stats/recent:ok', buckets: [] };
        },
        getManifest: () => ({ version: '0.0.0-test', incognito: 'split' }),
      },
      // 有凭据 + 显式身份 extension ⇒ 本该装上规则
      storage: {
        local: {
          get: async () => ({
            'pluma:vault:blob': 'blob',
            'pluma:streaming-identity': 'extension',
          }),
        },
      },
    });

    const rows = await collectFacts({ pageView: null });
    const pathRow = rows.find((r) => r.label === 'DNR 全局路径规则');
    expect(pathRow).toBeDefined();
    expect(pathRow?.ok, '本可装却没装 —— 必须报警').toBe(false);
    expect(pathRow?.informational).not.toBe(true);
  });

  it('★★★ 读到 0 条 + 无凭据（guest）→ informational（不是故障）', async () => {
    installWithDiagReply({
      type: 'diag/facts:ok',
      facts: {
        incognitoAllowed: true,
        windows: null,
        cookieStores: null,
        dnrRuleIds: { path: [], tab: [] },
      },
    });
    // 默认 storage 里没有 vault blob ⇒ hasCredential = false
    const rows = await collectFacts({ pageView: null });
    const pathRow = rows.find((r) => r.label === 'DNR 全局路径规则');
    expect(pathRow?.informational, '没登录时 0 条是正常').toBe(true);
    expect(pathRow?.ok).toBeUndefined();
  });

  it('★★ 读到 0 条 + 总开关关着 → informational', async () => {
    installChrome({
      runtime: {
        sendMessage: async (m: { type?: string }) => {
          if (m.type === 'proxy/status')
            return { type: 'proxy/status:ok', enabled: false, ruleCount: 0 };
          if (m.type === 'diag/facts') {
            return {
              type: 'diag/facts:ok',
              facts: {
                incognitoAllowed: true,
                windows: null,
                cookieStores: null,
                dnrRuleIds: { path: [], tab: [] },
              },
            };
          }
          return { type: 'stats/recent:ok', buckets: [] };
        },
        getManifest: () => ({ version: '0.0.0-test', incognito: 'split' }),
      },
      storage: { local: { get: async () => ({ 'pluma:vault:blob': 'blob' }) } },
    });

    const rows = await collectFacts({ pageView: null });
    expect(rows.find((r) => r.label === 'DNR 全局路径规则')?.informational).toBe(true);
  });

  it('★★ 标签页规则 0 + 非播放页 → 中性（不再把首页误报成异常）', async () => {
    /**
     * 实机 bug：首页上概览卡报 1 异常，红点就落在这一行，
     * 而 tipFor 却说「标签页规则为 0 表示当前没有打开视频页（正常）」。
     * 现在读到 0 但页面没要求装规则 → **不设 ok**，概览算 unknown，
     * 文案也不再说"异常"。`ok === undefined` 绝不并进 good。
     */
    installWithDiagReply({
      type: 'diag/facts:ok',
      facts: {
        incognitoAllowed: true,
        windows: null,
        cookieStores: null,
        dnrRuleIds: { path: [10001], tab: [] },
      },
    });
    const rows = await collectFacts({ pageView: null, playPageKind: null });
    const tabRow = rows.find((r) => r.label === 'DNR 标签页规则');
    expect(tabRow).toBeDefined();
    expect(tabRow?.ok).toBeUndefined();
    expect(tabRow?.value).toContain('正常');
    expect(tipFor(rows)).toContain('正常');
    expect(tipFor(rows)).not.toContain('不一致');
  });

  it('★★ 播放页已确认装规则、却读到 0 条 → ok:false（真矛盾才报警）', async () => {
    installWithDiagReply({
      type: 'diag/facts:ok',
      facts: {
        incognitoAllowed: true,
        windows: null,
        cookieStores: null,
        dnrRuleIds: { path: [10001], tab: [] },
      },
    });
    const rows = await collectFacts({
      // page/activate 说装上了，诊断却读到 0 —— 这才是该报的异常
      pageView: view({ proxyIdentity: 'ok' }),
      playPageKind: 'video',
    });
    const tabRow = rows.find((r) => r.label === 'DNR 标签页规则');
    expect(tabRow?.ok).toBe(false);
    expect(tipFor(rows)).toContain('不一致');
  });

  it('★ 播放页但 page/activate 没说 ok（单账号 / 开关关）→ 0 条不报警', async () => {
    installWithDiagReply({
      type: 'diag/facts:ok',
      facts: {
        incognitoAllowed: true,
        windows: null,
        cookieStores: null,
        dnrRuleIds: { path: [10001], tab: [] },
      },
    });
    const rows = await collectFacts({
      pageView: view({ proxyIdentity: 'self' }),
      playPageKind: 'video',
    });
    expect(rows.find((r) => r.label === 'DNR 标签页规则')?.ok).toBeUndefined();
  });

  it('★ InPrivate = false 时是 ok:false（读到了"未允许"）', async () => {
    installWithDiagReply({
      type: 'diag/facts:ok',
      facts: {
        incognitoAllowed: false,
        windows: null,
        cookieStores: null,
        dnrRuleIds: null,
      },
    });
    const rows = await collectFacts({ pageView: null });
    const row = rows.find((r) => r.label === 'InPrivate 权限');
    expect(row?.ok).toBe(false);
    expect(row?.value).toBe('未允许');
  });

  it('★ 应答形状坏掉（facts 缺失）→ 全按未知处理，不崩', async () => {
    installWithDiagReply({ type: 'diag/facts:ok' });
    await expect(collectFacts({ pageView: null })).resolves.toBeDefined();
  });
});

describe('其余各项不受参数影响（改动范围守卫）', () => {
  it('★ 仍产出 InPrivate / 窗口 / 凭据 / 总开关 / DNR / 白名单版本等行', async () => {
    const rows = await collectFacts({ pageView: null });
    const labels = rows.map((r) => r.label);
    for (const k of [
      'InPrivate 权限',
      '取流账号凭据',
      '播放代理总开关',
      'DNR 全局路径规则',
      '代理路径白名单',
    ]) {
      expect(labels, `缺少 ${k}`).toContain(k);
    }
  });

  it('传不传 pageView，非取流行完全一致', async () => {
    const a = (await collectFacts()).filter((r) => !pageRows([r]).length);
    const b = (await collectFacts({ pageView: null })).filter((r) => !pageRows([r]).length);
    expect(a.map((r) => r.label)).toEqual(b.map((r) => r.label));
  });
});

/**
 * ★ PII 红线（2026-11-20 用户实机反馈）：诊断 facts 会**整包导出成 JSON**，
 * 用户把它发给别人排查时，主账号昵称原文等于把身份交出去。
 *
 * 反向验证：把 `pageTracksRowsFrom()` 里那行改回 `primary.user?.uname || …`，
 * 本组前两条必红（导出行里出现原文昵称）。
 */
describe('★ PII：主账号昵称只以稳定短码进诊断 facts', () => {
  const RAW_NAME = 'TestUser_很长很长';
  /** 绝不写真实 mid（scanner 会抓到）；用一个固定的假值当"账号标识"守卫 */
  const RAW_MID = '1234567890123456';

  /** 造一份带指定昵称的 pageView；mid 也塞一个真实形状的值作守卫 */
  function withUser(uname: string | null) {
    const base = view();
    return view({
      primary: {
        ...base.primary,
        user: uname === null ? null : { uname, face: null, level: 6 },
        mid: RAW_MID,
      },
    });
  }

  async function nicknameValue(uname: string | null): Promise<string | undefined> {
    const rows = await collectFacts({ pageView: withUser(uname) });
    return rows.find((r) => r.label === '主账号昵称')?.value;
  }

  it('★ 原文昵称与真实 mid 都不进 facts（导出安全）', async () => {
    const rows = await collectFacts({ pageView: withUser(RAW_NAME) });
    const serialized = JSON.stringify(rows);
    expect(serialized).not.toContain(RAW_NAME);
    expect(serialized).not.toContain(RAW_MID);
  });

  it('★ 脱敏后仍留下短码：格式是 u_ + 8 位十六进制', async () => {
    expect(await nicknameValue(RAW_NAME)).toMatch(/^u_[0-9a-f]{8}$/);
  });

  it('★ 同账号稳定、换账号不同（保留「是不是同一个号」的排查价值）', async () => {
    const first = await nicknameValue(RAW_NAME);
    const second = await nicknameValue(RAW_NAME);
    const other = await nicknameValue('另一个账号名');
    expect(first).toBe(second);
    expect(first).not.toBe(other);
  });

  it('★ 没读到与「读到了但脱敏」一眼可分（不丢三态）', async () => {
    expect(await nicknameValue(null)).toBe('未读到昵称（不代表未登录）');
    expect(await nicknameValue('')).toBe('未读到昵称（不代表未登录）');
    expect(await nicknameValue(RAW_NAME)).not.toContain('未读到');
  });

  it('中文 / emoji 昵称同样整体脱敏，不留首尾字符', () => {
    const code = redactNickname('张伟😀小明');
    expect(code).toMatch(/^u_[0-9a-f]{8}$/);
    for (const ch of ['张', '伟', '😀', '小', '明']) expect(code).not.toContain(ch);
  });
});

/**
 * ★ 问题 C（2026-11-20）：SSR 链路**确实有**昵称字段，但 `setPageKey()` 在 SPA
 * 换片时会把 `PageState.user` 清空，而主世界只在整页加载时补报三次 ——
 * 于是"基线读得到、昵称永远未读到"。ADR 0025 的缓存来自同一个 SSR 字段，
 * 是可靠第二来源。反向验证：删掉 `cachedName` 的回退，前两条必红。
 */
describe('★ 问题 C：live 没读到时回退 ADR 0025 缓存', () => {
  const NAME = 'TestUser_很长很长';

  it('live 有昵称时不读缓存（实时优先，不拿旧数据冒充）', async () => {
    const rows = await collectFacts({ pageView: withLive(NAME) });
    expect(rows.find((r) => r.label === '主账号昵称')?.value).toBe(redactNickname(NAME));
    expect(mocks.readPrimaryProfile).not.toHaveBeenCalled();
  });

  it('★ live 为空 + 缓存有同一昵称 → 仍给出同一个短码（排查价值不丢）', async () => {
    mocks.readPrimaryProfile.mockResolvedValue({ uname: NAME, level: 6, savedAt: Date.now() });
    const rows = await collectFacts({ pageView: withLive(null) });
    const row = rows.find((r) => r.label === '主账号昵称');
    expect(row?.value).toBe(redactNickname(NAME));
    expect(row?.value).not.toContain(NAME);
    expect(row?.title).toContain('缓存');
  });

  it('两处都没有时说"未读到"，且不再暗示未登录', async () => {
    const rows = await collectFacts({ pageView: withLive(null) });
    const row = rows.find((r) => r.label === '主账号昵称');
    expect(row?.value).toBe('未读到昵称（不代表未登录）');
    expect(row?.value).not.toContain('未登录或页面还没就绪');
  });

  function withLive(uname: string | null) {
    const base = view();
    return view({
      primary: { ...base.primary, user: uname ? { uname, face: null, level: 6 } : null },
    });
  }
});

/** 方案 A（2026-11-20）：7 个纯信息行显式标记，读取失败行不标 */
describe('★ 纯信息行的 informational 标记', () => {
  const INFO_LABELS = [
    '对比结论',
    '主账号昵称',
    '可见窗口数',
    '无痕窗口数（当前分区可见）',
    '可见 cookie 分区',
    'manifest incognito',
    '代理路径白名单',
  ];

  const withName = () => {
    const base = view();
    return view({
      primary: { ...base.primary, user: { uname: '某个昵称', face: null, level: 6 } },
    });
  };

  it('★★ 7 个纯信息行全部带 informational:true', async () => {
    const rows = await collectFacts({ pageView: withName() });
    for (const label of INFO_LABELS) {
      const row = rows.find((r) => r.label === label);
      expect(row, `缺少行 ${label}`).toBeDefined();
      expect(row?.informational, `${label} 必须标记为纯信息`).toBe(true);
    }

    /**
     * 反例哨兵：**真判断行**不许被标成纯信息。
     *
     * ⚠️ 2026-11-28 换过哨兵：原来用「取流账号凭据」，但它在 guest 态
     * **已经改成 informational 了**（没登录是合法形态）。用一行"会随状态改变
     * 档位"的行当哨兵，等于让这条断言在某些 fixture 下自相矛盾。
     * 改用「播放代理总开关」—— 它是**永远参与判断**的行（enabled 就是判据本身）。
     */
    const proxyRow = rows.find((r) => r.label === '播放代理总开关');
    expect(proxyRow?.informational).not.toBe(true);
  });

  it('★ manifest 读取失败那条不标（那是真 failure，不是纯信息）', async () => {
    installChrome({
      runtime: {
        sendMessage: async (m: { type?: string }) => {
          if (m.type === 'proxy/status')
            return { type: 'proxy/status:ok', enabled: true, ruleCount: 2 };
          if (m.type === 'diag/facts') {
            return {
              type: 'diag/facts:ok',
              facts: {
                incognitoAllowed: true,
                windows: { total: 1, incognito: 0 },
                cookieStores: ['0'],
                dnrRuleIds: { path: [10001], tab: [20001] },
              },
            };
          }
          return { type: 'stats/recent:ok', buckets: [] };
        },
        getManifest: () => {
          throw new Error('boom');
        },
      },
    });
    const rows = await collectFacts({ pageView: withName() });
    const failRow = rows.find((r) => r.label === 'manifest incognito');
    expect(failRow?.value).toBe('读取失败');
    expect(failRow?.informational).not.toBe(true);
  });
});
