// @vitest-environment jsdom

/**
 * **guest 态（未登录扩展账号）必须 bad 0 / unknown 0** —— 用真机日志复刻（2026-11-28）。
 *
 * ## 现场（`pluma-log-20261128-173756.json`）
 *
 * ```
 * summary.factCounts = { good: 7, warn: 0, bad: 2, unknown: 1 }
 * NG | 取流账号凭据 = 未配置
 * OK | 播放代理总开关 = 已开启（0 条路径规则）
 * NG | DNR 全局路径规则 = 0                ← 与上一行相邻，却给出相反判断
 * ·  | DNR 标签页规则 = 0（本页不需要，正常）  ← 文案写着"正常"，却计入 unknown
 * OK | 主账号基线 = SSR，可用 · 最高 1080P
 * OK | 取流账号 = 最高 1080P · 12 条视频轨
 * ·  | 对比结论 = 无提升（画质相同）
 * ```
 *
 * 三条判据的根因都是"把合法形态当故障"：
 *
 * | 行 | 旧判据 | 现在 |
 * | --- | --- | --- |
 * | 取流账号凭据 | 无凭据 ⇒ `ok:false` | **informational**（没登录是合法形态） |
 * | DNR 全局路径规则 | 0 条 ⇒ `ok:false` | 只有「开关开 + 有凭据 + extension」才 bad |
 * | DNR 标签页规则 | 未打 informational ⇒ 落 unknown | **informational** |
 *
 * ## 为什么这条要用"真实数据 + 真 `computeOverview()`"
 *
 * 只断言 `ok` 字段不够 —— 用户看到的是概览卡上的四档数字。而 `informational`
 * 恰好是 `computeOverview()` 里**唯一**能让一行既不进 good 也不进 unknown 的字段
 * （见该函数 `if (row?.informational === true) continue`）。
 * 所以必须**穿过同一个函数**算出来，否则"改了标记但概览没变"这类事故测不到。
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { computeOverview } from '../../../src/core/diagnostics/overview';
import type { DiagRow, LogsMeta } from '../../../src/shared/types/diagnostics';
import { collectFacts } from '../../../src/platform/diagnostics/collect';
import type { PageTracksView } from '../../../src/shared/types/playinfo';

const LOGS_META: LogsMeta = {
  ok: true,
  err: null,
  count: 0,
  limit: 200,
  instanceId: 'test',
  readAt: 0,
};

/** 一份"取流账号拿到 1080P"的页面视图（与日志里那行一致） */
function pageView(): PageTracksView {
  return {
    pageKey: 'BV1jt421t7XH',
    p: 1,
    updatedAt: 0,
    primary: {
      usable: true,
      reason: 'ssr',
      capability: {
        maxHeight: 1080,
        maxFrameRate: 30,
        maxFrameRateAtTopHeight: 30,
        hasHiRes: false,
        hasDolbyAudio: false,
        providesDolbyVision: false,
        topTrack: null,
        videoCount: 6,
        audioCount: 2,
        topQualityIds: [80, 64, 32, 16],
      },
      user: null,
      mid: null,
      loggedIn: 'yes',
    },
    playback: {
      capability: {
        maxHeight: 1080,
        maxFrameRate: 30,
        maxFrameRateAtTopHeight: 30,
        hasHiRes: false,
        hasDolbyAudio: false,
        providesDolbyVision: false,
        topTrack: null,
        videoCount: 12,
        audioCount: 3,
        topQualityIds: [80, 64, 32, 16],
      },
    },
    diff: {
      heightGain: 0,
      frameRateGain: 0,
      hiResGained: false,
      dolbyAudioGained: false,
      dolbyVisionGained: false,
      improved: false,
    },
  };
}

/**
 * 装一套 chrome：**guest 态**（无 vault blob）+ 开关开着 + 两条规则都读到 0。
 *
 * @param vault 有没有取流账号凭据
 * @param enabled 总开关
 */
function installChrome(vault: boolean, enabled: boolean): void {
  vi.stubGlobal('chrome', {
    runtime: {
      sendMessage: async (m: { type?: string }) => {
        if (m.type === 'proxy/status') return { type: 'proxy/status:ok', enabled, ruleCount: 0 };
        if (m.type === 'diag/facts') {
          return {
            type: 'diag/facts:ok',
            facts: {
              incognitoAllowed: true,
              windows: { total: 1, incognito: 0 },
              cookieStores: ['0'],
              dnrRuleIds: { path: [], tab: [] },
            },
          };
        }
        return { type: 'stats/recent:ok', buckets: [] };
      },
      getManifest: () => ({ version: '0.0.0-test', incognito: 'split' }),
    },
    // 显式 extension：本文件复刻的是「扩展账号 guest 态」的判据
    // （默认身份已改为 page，不再靠缺省值模拟 extension）
    storage: {
      local: {
        get: async () =>
          vault
            ? { 'pluma:vault:blob': 'blob', 'pluma:streaming-identity': 'extension' }
            : { 'pluma:streaming-identity': 'extension' },
      },
    },
  });
}

/**
 * ⚠️ `loading` 必须给 `'ok'`（播放页确实有加载快照，真机日志里就是有）——
 * `absent` 本身会让 `computeOverview()` 记一个 unknown（"本页没有这条通道"），
 * 那个 unknown 与本次修的三条判据无关，混进来会让断言测错东西。
 */
function overviewOf(rows: DiagRow[]) {
  return computeOverview(rows, LOGS_META, { kind: 'ok' }, undefined, 'video');
}

beforeEach(() => {
  vi.unstubAllGlobals();
});

describe('★★★ 真机现场：guest 态必须 bad 0 / unknown 0', () => {
  it('★★★ extension + 无凭据 + 开关开 + 两条规则 0 条 → bad 0、unknown 0、severity 不是 bad', async () => {
    installChrome(false, true);
    const rows = await collectFacts({ pageView: pageView(), playPageKind: 'video' });
    const overview = overviewOf(rows);

    expect(overview.bad, `不该有 bad（实际 ${String(overview.bad)}）`).toBe(0);
    expect(overview.unknown, `不该有 unknown（实际 ${String(overview.unknown)}）`).toBe(0);
    expect(overview.severity).not.toBe('bad');
  });

  it('★★★ 那三行确实在、且都不是坏档', async () => {
    installChrome(false, true);
    const rows = await collectFacts({ pageView: pageView(), playPageKind: 'video' });

    const cred = rows.find((r) => r.label === '取流账号凭据');
    const pathRules = rows.find((r) => r.label === 'DNR 全局路径规则');
    const tabRules = rows.find((r) => r.label === 'DNR 标签页规则');

    expect(cred?.value).toBe('未配置'); // 文案不变：它是事实
    expect(cred?.informational, '没登录是合法形态，不该标红').toBe(true);
    expect(pathRules?.ok, '无凭据时 0 条不是故障').toBeUndefined();
    expect(pathRules?.informational).toBe(true);
    expect(tabRules?.informational, '本来就写着"正常"的行不许落 unknown').toBe(true);
  });

  it('★★★ 18:58 真机：未登录 + **开关关着** + 没收到 playurl → bad 0、unknown 0', async () => {
    /**
     * 现场（`pluma-log-20261128-185850.json`）：`factCounts = {good:5, bad:1, unknown:1}`。
     * - `bad 1` = 「播放代理总开关 = 已关闭」（用户自己关的，不是故障）
     * - `unknown 1` = 「取流账号（页面 playurl 响应） = 尚未收到 playurl 响应」
     *   （关着开关本来就不观察，属预期）
     */
    installChrome(false, false);
    /**
     * 这一条要复刻真机的"没收到 playurl"：把夹具的 `playback` 置 null。
     * （夹具默认带一份 playback，那是**已收到**的另一条路径。）
     */
    const rows = await collectFacts({
      pageView: { ...pageView(), playback: null },
      playPageKind: 'video',
    });
    const overview = overviewOf(rows);

    expect(overview.bad, `不该有 bad（实际 ${String(overview.bad)}）`).toBe(0);
    expect(overview.unknown, `不该有 unknown（实际 ${String(overview.unknown)}）`).toBe(0);

    const sw = rows.find((r) => r.label === '播放代理总开关');
    expect(sw?.value).toBe('已关闭'); // 文案照实说，只是不再是红点
    expect(sw?.ok, '「用户关掉开关」不是故障').toBeUndefined();
    expect(sw?.informational).toBe(true);

    const pb = rows.find((r) => r.label === '取流账号（页面 playurl 响应）');
    expect(pb?.value).toBe('尚未收到 playurl 响应');
    expect(pb?.informational, '没观测到数据 ≠ 故障').toBe(true);
  });

  it('★★ informational **不会**被塞进任何一档（含 good）凑数', async () => {
    /**
     * `computeOverview()` 里 `informational` 走的是 `continue` —— 三档都不进。
     *
     * 这条的判法：**把 informational 行整批去掉，四档数字必须一个都不变**。
     * （不能拿"行数"去比：`computeOverview()` 还会为 logsMeta / loading / adClean
     * 各记一档，那些与行数无关 —— 本文件第一版就是这么写错的。）
     *
     * 把 informational 当成 `ok:true` 会让 good 虚高 —— 那是用数字骗人，
     * 比多一个 unknown 更糟。
     */
    installChrome(false, true);
    const rows = await collectFacts({ pageView: pageView(), playPageKind: 'video' });
    const kept = rows.filter((r) => r.informational !== true);

    const withInfo = overviewOf(rows);
    const without = overviewOf(kept);
    expect(withInfo.good).toBe(without.good);
    expect(withInfo.warn).toBe(without.warn);
    expect(withInfo.bad).toBe(without.bad);
    expect(withInfo.unknown).toBe(without.unknown);
  });
});

describe('★★ 对照组：真故障仍然要报', () => {
  it('★★ 有凭据 + 开关开 + 0 条规则 → **bad > 0**（这套判据没有一刀切放过）', async () => {
    installChrome(true, true);
    const rows = await collectFacts({ pageView: pageView(), playPageKind: 'video' });
    const overview = overviewOf(rows);

    expect(overview.bad, '有凭据却没装上规则 —— 这才是真故障').toBeGreaterThan(0);
    expect(overview.severity).toBe('bad');
  });

  it('★★ 开关关着 + 有凭据 + 0 条规则 → 规则行 informational（关着本来就没规则）', async () => {
    installChrome(true, false);
    const rows = await collectFacts({ pageView: pageView(), playPageKind: 'video' });
    expect(rows.find((r) => r.label === 'DNR 全局路径规则')?.informational).toBe(true);
  });
});
