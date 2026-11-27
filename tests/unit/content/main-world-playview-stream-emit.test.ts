// @vitest-environment jsdom

/**
 * `pgc-playview-stream` 的**发送范围**（2026-11-23 第二轮 · 本轮主缺陷的修复守卫）。
 *
 * ## 缺陷现场（真机日志 `pluma-log-20261121-043952.json`）
 *
 * 8 次换集**全部**命中 `pgcSwapPlayviewBody()` 的 `early-not-truncated` 早退：
 *
 * ```
 * [PCDN探针] early-not-truncated 闸门=通 过滤=没跑 改=0 代理=0 保底=0 剩 dash=0 durl=0 durls=0
 * ```
 *
 * 而早退是 `return Promise.resolve(null)` —— **一条流都不发**。于是：
 *
 * ```
 * pageState.playback 恒 null
 *   → summary-view.ts 的 if (!playback) → { title: '等待取流…' }
 *   → 画质卡永远停在「等待取流…」，而画面其实已经是 2160p（video.height=2160）
 * ```
 *
 * ISOLATED 侧喂 `pageState.playback` 只有两条路，另一条（`orchestratePgc` →
 * `prepareFullStream`）只在**整页加载**时跑，SPA 切集根本到不了。
 *
 * ## 这个文件守的五条
 *
 * | # | 断言 | 反例（改坏了会怎样） |
 * | --- | --- | --- |
 * | 1 | 早退出口**发**本集真实响应（`early-not-truncated` 为最要紧的一条） | 回到本轮缺陷：画质卡停在「等待取流…」 |
 * | 2 | 三个**拿不到流**的出口一条都不发 | 伪造能力（三态纪律：未知 ≠ 正常） |
 * | 3 | `early-no-cid` 不发 | ISOLATED 侧无法换 pageKey → 新集 4K 记到上一集头上 |
 * | 4 | 两个**成功**出口各只发**一条**（不重复） | 同一次切集两条流消息 → pageState 被写两次 |
 * | 5 | 载荷过 `sanitizeForCapability`（不含任何签名直链） | 把带 `upsig` 的地址广播给同页任何脚本 |
 *
 * ## 为什么必须驱动真链路
 *
 * 「代码里有 `postPlayviewStream(`」证明不了它**在正确的出口上**被调用 ——
 * 而这次修复的全部内容就是"哪个出口发、哪个出口不发"。
 * 所以这里 eval 真源码、真 fetch hook，逐个出口构造。
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';

const SOURCE = readFileSync(resolve(process.cwd(), 'src/content/main-world.js'), 'utf8');

const PGC_URL = 'https://www.bilibili.com/bangumi/play/ep341217';
const PLAYVIEW = 'https://api.bilibili.com/ogv/player/playview?ep_id=341217';

const CID = 253153139;
/** 一条带签名的直链 —— 断言它绝不出现在广播载荷里 */
const SIGNED_URL = 'https://upos-sz-mirrorhw.bilivideo.com/v1/resource/x.m4s?upsig=SECRET_SIG';

interface RespStub {
  ok: boolean;
  status: number;
  statusText: string;
  headers: Headers;
  url: string;
  redirected: boolean;
  type: string;
  text: () => Promise<string>;
}

function realResp(body: string): RespStub {
  return new Response(body, {
    status: 200,
    statusText: 'OK',
    headers: { 'content-type': 'application/json' },
  }) as unknown as RespStub;
}

/**
 * 一份 playview 响应。
 *
 * @param opts.cid       给不给 `arc.cid`（`null` → 走 `early-no-cid`）
 * @param opts.videoInfo 给不给 `data.video_info`（`false` → 走 `early-no-video-info`）
 * @param opts.duration  dash 时长（秒）
 * @param opts.timelength 整集时长（ms）；与 `duration` 一致 → 判「不截断」
 * @param opts.height    dash 视频轨高度
 * @param opts.quality   当前 dash 最高 qid（与 `accept_quality` 比）
 */
function playviewBody(
  opts: {
    cid?: number | null;
    videoInfo?: boolean;
    duration?: number;
    timelength?: number;
    height?: number;
    quality?: number;
    qualityId?: number;
  } = {},
): string {
  const {
    cid = CID,
    videoInfo = true,
    duration = 1440,
    timelength = duration * 1000,
    height = 2160,
    qualityId = 120,
  } = opts;

  const data: Record<string, unknown> = {
    ...(cid === null ? {} : { arc: { cid } }),
  };
  if (videoInfo) {
    data.video_info = {
      quality: qualityId,
      timelength,
      // 最高档与当前同 id → 不会为了"画质可能更高"去补取
      accept_quality: [qualityId, 80],
      dash: {
        duration,
        video: [{ id: qualityId, height, base_url: SIGNED_URL, backup_url: [SIGNED_URL] }],
        audio: [],
      },
    };
  }
  return JSON.stringify({ code: 0, data });
}

interface BootOpts {
  onPlayview: () => RespStub | Promise<RespStub>;
  /** `fnval=4048` 那次补取流返回什么；`null` = reject（模拟取流失败） */
  onSwap: () => Promise<unknown>;
}

async function boot(opts: BootOpts): Promise<{
  pageFetch: (u: string, o?: unknown) => Promise<Response>;
  sent: Array<Record<string, unknown>>;
}> {
  const dom = new JSDOM('<!doctype html><html><body><video></video></body></html>', {
    runScripts: 'outside-only',
    url: PGC_URL,
    pretendToBeVisual: true,
  });
  const win = dom.window as unknown as Record<string, unknown> & {
    eval: (s: string) => void;
    postMessage: (message: unknown, targetOrigin: string) => void;
  };

  win.Response = Response;
  win.Headers = Headers;
  win.Request = Request;

  const sent: Array<Record<string, unknown>> = [];
  const postToWindow = win.postMessage.bind(win);

  win.fetch = (url: string) => {
    if (String(url).includes('/ogv/player/playview')) return Promise.resolve(opts.onPlayview());
    return opts.onSwap();
  };

  win.postMessage = (message: unknown, targetOrigin: string): void => {
    if (message !== null && typeof message === 'object') {
      const payload = message as Record<string, unknown>;
      if (payload.__ns === '__PLUMA__') sent.push(payload);
    }
    postToWindow(message, targetOrigin);
  };

  win.eval(SOURCE);
  win.postMessage(
    // ⚠️ `rewriteGate` 必带：playview 换流是**改写响应**，初值 false 会拦住整条路
    { __ns: '__PLUMA__', type: 'cfg', token: 'test-token', enabled: true, rewriteGate: true },
    '*',
  );
  await new Promise((r) => setTimeout(r, 10));

  return {
    pageFetch: (win as unknown as { fetch: (u: string, o?: unknown) => Promise<Response> }).fetch,
    sent,
  };
}

function streams(sent: Array<Record<string, unknown>>): Array<Record<string, unknown>> {
  return sent.filter((m) => m.type === 'pgc-playview-stream');
}

/** 触发一次换流，等所有消息发完 */
async function run(booted: {
  pageFetch: (u: string, o?: unknown) => Promise<Response>;
}): Promise<void> {
  const resp = await booted.pageFetch(PLAYVIEW, { credentials: 'include' });
  await resp.text();
  await new Promise((r) => setTimeout(r, 0));
}

/** 不会走到取流的替身（用来把某个出口单独隔出来） */
const neverFetch = (): Promise<unknown> => Promise.reject(new Error('不该走到取流'));

describe('早退出口必须报「本集真实响应」（本轮主缺陷）', () => {
  it('★★ early-not-truncated：这是真机 8/8 次命中的出口，必须发', async () => {
    /**
     * 命中条件（真机日志逐条吻合）：`timelength === dash.duration*1000` → 判不截断；
     * 且 `accept_quality` 最高档与 dash 最高 id 相等 → 不值得为画质去补取。
     * 于是 `curMaxId >= acceptMaxId` → 早退。
     *
     * 反例：把 `postPlayviewStream(cid, vi)` 从这一行删掉 →
     * 画质卡回到「等待取流…」，而画面仍是 2160p（最典型的那类静默缺陷）。
     */
    const sb = await boot({
      onPlayview: () => realResp(playviewBody({ duration: 1440, height: 2160 })),
      onSwap: neverFetch,
    });
    await run(sb);

    const list = streams(sb.sent);
    expect(list, 'early-not-truncated 必须把本集流报上去').toHaveLength(1);
    expect(list[0]?.cid).toBe(String(CID));

    const result = list[0]?.result as {
      dash?: { video?: Array<{ height?: number }>; duration?: number };
    };
    expect(result.dash?.duration, '报的是页面给的那份完整流（1440s）').toBe(1440);
    expect(result.dash?.video?.[0]?.height, '2160p 必须如实报上去').toBe(2160);
  });

  it('★ early-dash-short：报的是**原始** vi，不是被拒的短流', async () => {
    /**
     * 真机老番 / 权益不足的集数落在这条路上。播放器拿到的确实是原始流，
     * 所以必须报；但报的**绝不是**那份被判定"太短"的取流结果。
     */
    const sb = await boot({
      // 截断（timelength 1440s vs dash 120s）→ 越过第一道判据，去补取
      onPlayview: () => realResp(playviewBody({ duration: 120, timelength: 1_440_000 })),
      onSwap: () =>
        Promise.resolve(
          new Response(
            JSON.stringify({
              result: { dash: { duration: 300, video: [{ height: 720 }] }, timelength: 300_000 },
            }),
            { status: 200 },
          ),
        ),
    });
    await run(sb);

    const list = streams(sb.sent);
    expect(list, 'early-dash-short 必须把本集流报上去').toHaveLength(1);
    const result = list[0]?.result as {
      timelength?: number;
      dash?: { duration?: number; video?: Array<{ height?: number }> };
    };
    expect(result.timelength, '原始 vi 的 timelength（1_440_000），不是短流的 300_000').toBe(
      1_440_000,
    );
    expect(result.dash?.duration).toBe(120);
  });

  it('★ error-fetch：取流失败也要报（播放器拿到的仍是原始流）', async () => {
    const sb = await boot({
      onPlayview: () => realResp(playviewBody({ duration: 120, timelength: 1_440_000 })),
      onSwap: () => Promise.reject(new Error('network down')),
    });
    await run(sb);

    const list = streams(sb.sent);
    expect(list, 'error-fetch 必须把本集流报上去').toHaveLength(1);
    expect(list[0]?.cid).toBe(String(CID));
  });

  it('★ early-empty-result / early-no-stream / early-durl-short 也发', async () => {
    const cases: Array<[string, () => Promise<unknown>]> = [
      ['空 result', () => Promise.resolve(new Response(JSON.stringify({}), { status: 200 }))],
      [
        '既无 dash 也无 durl',
        () =>
          Promise.resolve(
            new Response(JSON.stringify({ result: { quality: 64, format: 'mp4720' } }), {
              status: 200,
            }),
          ),
      ],
      [
        'durl 太短',
        () =>
          Promise.resolve(
            new Response(
              JSON.stringify({ result: { durl: [{ length: 60_000, url: SIGNED_URL }] } }),
              { status: 200 },
            ),
          ),
      ],
    ];

    for (const [label, onSwap] of cases) {
      const sb = await boot({
        onPlayview: () => realResp(playviewBody({ duration: 120, timelength: 1_440_000 })),
        onSwap,
      });
      await run(sb);
      expect(streams(sb.sent), `${label} 这条早退也必须报流`).toHaveLength(1);
    }
  });
});

describe('拿不到流的出口绝不发（三态纪律：未知 ≠ 正常）', () => {
  it.each([
    ['early-no-body（空 body → JSON 解析失败，根本进不了这个函数）', () => realResp('')],
    ['early-no-data（没有 data）', () => realResp(JSON.stringify({ code: 0 }))],
    [
      'early-no-video-info（有 arc 但没有 video_info）',
      () => realResp(JSON.stringify({ code: 0, data: { arc: { cid: CID } } })),
    ],
  ])('★★ %s → 一条 pgc-playview-stream 都不许有', async (_label, onPlayview) => {
    /**
     * 这三条**没有任何流**可报。发了就是**伪造能力**：ISOLATED 侧会
     * `applyPlayback({code:0, result: <空或残缺>})`，把 `sawPlayback` 置 true，
     * 于是界面从「等待取流…」变成「没有可用轨道」—— 一个凭空造出来的结论。
     *
     * 反例：把 `postPlayviewStream(cid, vi)` 提到 `if (!vi ...)` 校验**之前** →
     * 本组第一条必红（那时 `vi` 是 `undefined`）。
     */
    const sb = await boot({ onPlayview, onSwap: neverFetch });
    await run(sb);
    expect(streams(sb.sent)).toHaveLength(0);
  });
});

describe('early-no-cid 不发（pageKey 归属风险）', () => {
  it('★★ 没有 arc.cid → 不发：否则新集能力会被记到上一集头上', async () => {
    /**
     * `content.ts` 的 `pgc-playview-stream` 分支写成 `if (cid && s.result)`，
     * 没有 cid 就**跳过 `setPageKey()`** —— 而 `applyPlayback()` 把能力记在
     * "当前这一页"名下（那里 1175-1179 行有专门的长注释）。
     *
     * 于是"无 cid 却发流"会让新集的 4K 挂到**上一集**：
     * 之后切回去显示一个错的画质，不报错、不崩溃 —— 属于最难查的那类。
     *
     * 取舍：宁可这一条路上画质卡继续显示「等待取流…」（可通过 re-fetch 自愈），
     * 也不要往页面状态里写一条归属错的能力。
     *
     * 反例：把 `early-no-cid` 也加上 `postPlayviewStream(_cid, vi)` → 本条必红。
     */
    const sb = await boot({
      // 截断（越过第一道判据），但没有 arc.cid
      onPlayview: () => realResp(playviewBody({ cid: null, duration: 120, timelength: 1_440_000 })),
      onSwap: neverFetch,
    });
    await run(sb);

    expect(streams(sb.sent), '没有 cid 时不许发流（会把新集能力记到上一集头上）').toHaveLength(0);
    // 而埋点必须照旧报 —— 那条是只读取证，与"发不发流"无关
    const probe = sb.sent.filter((m) => m.type === 'pcdn-probe').pop();
    expect(probe?.stage).toBe('early-no-cid');
  });
});

describe('成功出口只发一条（不许因为本轮改动变成两次）', () => {
  it('★★ dash 换流成功 → 恰好一条 pgc-playview-stream，且是换进去的 4K', async () => {
    const sb = await boot({
      onPlayview: () =>
        realResp(playviewBody({ duration: 120, timelength: 1_440_000, height: 1080 })),
      onSwap: () =>
        Promise.resolve(
          new Response(
            JSON.stringify({
              result: {
                quality: 125,
                timelength: 1_440_000,
                format: 'hdflv2',
                type: 'DASH',
                accept_quality: [125, 80],
                dash: {
                  duration: 1440,
                  video: [{ id: 125, height: 2160, base_url: SIGNED_URL, backup_url: [] }],
                  audio: [],
                },
              },
            }),
            { status: 200 },
          ),
        ),
    });
    await run(sb);

    const list = streams(sb.sent);
    expect(list, '成功出口原本就发，本轮改动不许让它变成两条').toHaveLength(1);
    const result = list[0]?.result as { dash?: { duration?: number } };
    expect(result.dash?.duration, '发的是换进去的完整流').toBe(1440);
  });

  it('★★ swap-durl（durl 降级成功）也必须发一条 —— 老番 / 限免集换集后画质卡靠它', async () => {
    /**
     * ## 这条曾经断言的是「不发」（2026-11-23 第二轮），现在翻成「发」
     *
     * ### 上一轮为什么钉的是"不发"
     *
     * team-lead 当时给的任务书写「成功出口（`swap-dash` / `swap-durl`）原本就发」，
     * 但**实测源码并非如此**：durl 降级出口
     * （`reportPcdnProbe('swap-durl', …)` 之后那个 `return JSON.stringify(body)`）
     * `safePost({ type: 'pgc-playview-stream' })` 一条都没有。
     * `src/content/isolated/ep-identity.ts` 文件头第 3 条也独立记过同一件事。
     * 纪律要求「与给的证据冲突时停下来报告，不许自行绕过」，所以上一轮只把它
     * 钉成"当前实际行为"，并在交付里回报口径差异与一行修法。
     *
     * ### 本轮怎么裁决的
     *
     * team-lead 复核后确认口径差异成立，裁决**补上这一行**。
     * 于是本用例翻面 —— 不是"改测试让它过"，而是**行为按裁决变了**，
     * 断言必须跟着变（否则钉的就是一条已经不存在的"现状"）。
     *
     * ### 不发的后果（这条守的东西）
     *
     * 老番 / 限免集（ADR 0023 那批只拿得到 durl 的集数）换集后
     * `pageState.playback` 同样恒 `null` → 画质卡同样停在「等待取流…」，
     * 而画面其实已经换好了。与本轮主缺陷**同一个形状**：静默错、不报错。
     */
    const sb = await boot({
      onPlayview: () => realResp(playviewBody({ duration: 120, timelength: 1_440_000 })),
      onSwap: () =>
        Promise.resolve(
          new Response(
            JSON.stringify({
              result: {
                durl: [{ url: SIGNED_URL, length: 1_440_000, order: 1 }],
                quality: 64,
                type: 3,
                format: 'mp4720',
                timelength: 1_440_000,
              },
            }),
            { status: 200 },
          ),
        ),
    });
    await run(sb);

    // 先确认这一趟**真的换了流**（durl 装上、dash 被删），否则下面的断言没有意义
    const probe = sb.sent.filter((m) => m.type === 'pcdn-probe').pop();
    expect(probe?.stage, '必须真的走到 durl 降级出口').toBe('swap-durl');

    const list = streams(sb.sent);
    expect(list, 'durl 降级成功也必须把本集流报上去').toHaveLength(1);
    expect(list[0]?.cid).toBe(String(CID));

    /**
     * ⚠️ 报的必须是**换好的那一份**：`vi.durl = full.durl` / `delete vi.dash`
     * 已经落地，所以 `result` 里应当有 `durl` 而**没有** `dash`。
     * 这同时证明"报的是播放器真正拿到的东西"（与 dash 出口口径一致）。
     */
    const result = list[0]?.result as { durl?: unknown[]; dash?: unknown };
    expect(Array.isArray(result.durl), '报的应该是换进去的 durl 形态').toBe(true);
    expect(result.dash, 'dash 已被 delete，不该出现在上报里').toBeUndefined();
  });
});

describe('载荷过 sanitizeForCapability（凭据边界）', () => {
  it('★★ early-not-truncated 发出去的流里不含任何签名直链', async () => {
    /**
     * `safePost` 是 `window.postMessage(payload, '*')` —— 同页**任何脚本**都能挂
     * `message` 监听器拿到载荷。原始响应里 `base_url` / `backup_url` 带
     * `upsig` / `uparams`，漏出去等于把签名直链免费送人（ADR 0043 已登记）。
     *
     * ISOLATED 侧唯一要的是**能力**（height / id / bandwidth / codecid…），
     * 所以只发脱敏视图。
     */
    const sb = await boot({
      onPlayview: () => realResp(playviewBody({ duration: 1440 })),
      onSwap: neverFetch,
    });
    await run(sb);

    const list = streams(sb.sent);
    expect(list).toHaveLength(1);
    const dump = JSON.stringify(list[0]?.result ?? {});
    expect(dump).not.toContain('upsig');
    expect(dump).not.toContain('SECRET_SIG');
    expect(dump).not.toContain('bilivideo.com');
    expect(dump).not.toContain('base_url');
    expect(dump).not.toContain('backup_url');
    // 能力字段必须还在 —— 否则这次上报等于什么都没说
    expect(dump).toContain('"height":2160');
  });

  it('载荷键白名单：只有 __ns / type / token / cid / result', async () => {
    const sb = await boot({
      onPlayview: () => realResp(playviewBody({ duration: 1440 })),
      onSwap: neverFetch,
    });
    await run(sb);

    expect(Object.keys(streams(sb.sent)[0] ?? {}).sort()).toEqual([
      '__ns',
      'cid',
      'result',
      'token',
      'type',
    ]);
  });
});
