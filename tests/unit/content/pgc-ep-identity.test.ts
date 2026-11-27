// @vitest-environment jsdom

/**
 * `pgc-ep-identity` 的**全链路**（2026-11-23，PLAN §3-C / §3-D）。
 *
 * ## 为什么要一条全链路测试（而不是三个小单元测试）
 *
 * 这条消息**不在 `messages.ts` 里**，所以 `check-messages.mjs` 管不到它
 * —— 那个脚本只对账 background ↔ content 的 `page/` 直连字面量。
 * MAIN → ISOLATED 这条通道是裸 `window.postMessage`，**没有任何机械检查兜底**：
 * 忘了加接收分支、或者接收分支写错一个字段名，结果都是**静默失效**。
 * 所以必须用真代码把整条链路连起来跑一遍。
 *
 * 链路：
 *
 * ```
 * 真 src/content/main-world.js（eval 进 jsdom）
 *   → 拦 window.fetch 的 /ogv/player/playview 响应
 *   → 读 data.arc.bvid → safePost({type:'pgc-ep-identity', cid, bvid})
 *   → 捕获 postMessage 载荷
 * 真 entrypoints/content.ts 的接收分支（从源码切片 + 剥类型 + new Function）
 *   → parseEpIdentity（真实现）→ setPageKey / setBvid
 * 真 src/content/isolated/page-state.ts
 *   → view() 里 pageKey 与 bvid 都是新集的
 * ```
 *
 * ## 本文件守的四条断言
 *
 * | 断言 | 反例（改坏了会怎样） |
 * | --- | --- |
 * | ★ **换流失败 / 早退时** `pgc-ep-identity` 仍然发出 | 把发消息放进 `pgcSwapPlayviewBody` 的成功出口 → 换集后 BV 永远上一集 |
 * | ★ **连 `video_info` 都没有**时 `pgc-playview-stream` 不发（BV 与"能不能拿到流"解耦） | 把 ep-identity 挂到那条流消息上 → 这种响应的 BV 直接丢失 |
 * | 非法 bvid 不发（`av123` / 带引号注入串） | 垃圾串被复制进剪贴板 |
 * | ISOLATED 侧写进去之后 `view()` 里 key 与 bvid 都是新值 | `setBvid` 排在 `setPageKey` 之前 → 被清掉 |
 *
 * ## ⚠️ 2026-11-23 第二轮：`pgc-playview-stream` 的发送条件放宽了
 *
 * 主缺陷「换集后画质卡停在「等待取流…」」的修法是在 `pgcSwapPlayviewBody()` 的
 * **早退出口**也补发本集真实响应（`postPlayviewStream()`）。于是原先那两条
 * 「换流失败 / 早退 ⇒ 没有 playview-stream」的断言**已经过期**，改成
 * 「**仍然发了**，而且发的是原始 `vi`（没换过的）」。三态纪律不变：
 * 拿不到 `video_info` 时依旧一条都不发。
 *
 * ## 反向验证（AGENTS.md §1.5）
 *
 * 注释掉 `main-world.js` 里那个 `if (/^BV[0-9A-Za-z]+$/.test(epBvid))` 整块 →
 * 前两条 ★ 必红（`FIX_ANCHOR` 就是给这种操作指路的）。
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { JSDOM } from 'jsdom';
import { transpileModule } from 'typescript';
import { describe, expect, it } from 'vitest';

import { parseEpIdentity } from '../../../src/content/isolated/ep-identity';
import { PageState } from '../../../src/content/isolated/page-state';

const MAIN_WORLD_SRC = readFileSync(resolve(process.cwd(), 'src/content/main-world.js'), 'utf8');
const CONTENT_SRC = readFileSync(resolve(process.cwd(), 'entrypoints/content.ts'), 'utf8');

/**
 * 源码里发这条消息的锚点（`main-world.js` 的 fetch hook 内）。
 *
 * 用来做结构断言：证明它**在** `pgcSwapPlayviewBody(...)` 之前 ——
 * 那条顺序要求（"换流失败也已经发出去了"）没法只靠行为断言说清，
 * 因为换流失败时函数会 return，两段代码都"执行过"。
 */
/**
 * 源码里读 `arc` 的那一行 —— 它是本文件"只读不写"结构断言的**起点**。
 *
 * ⚠️ 起点必须在这里，不能从 `type: 'pgc-ep-identity'` 开始：后者在
 * `arc.bvid` **之后**，那样切出来的片段里根本读不到 `arc`，
 * 而"确实读了 arc.bvid"正是"只读"这条纪律的正向证据。
 */
const READ_ANCHOR = 'var arc = body && body.data && body.data.arc;';
const SEND_ANCHOR = "type: 'pgc-ep-identity'";
const SWAP_ANCHOR = 'return pgcSwapPlayviewBody(body, origFetch)';

const PGC_URL = 'https://www.bilibili.com/bangumi/play/ss34412';
const PLAYVIEW_URL = 'https://api.bilibili.com/ogv/player/playview?ep_id=733318';

/** 换集响应里的新集身份 —— 与真机取证同形（EVIDENCE §A-3-a） */
const NEW_CID = 268138564;
const NEW_BVID = 'BV1Lv41147sE';

/**
 * 一份"截断"的 playview 响应（dash duration 120 < 600 → 会去换流）。
 *
 * ⚠️ 与 `main-world-spa-nickname.test.ts` 的 `playviewBody()` **不同点只有一处**：
 * 这里的 `arc` 带 `bvid`。那一份只带 `cid`（它测的是昵称，与 BV 无关）。
 *
 * @param arcBvid 传 `'none'` 表示**整个 `bvid` 键都不出现**（测"缺字段"）。
 *   ⚠️ 不能用 `playviewBody(undefined)` —— 那会命中 JS 的**默认参数**，
 *   悄悄用回 `NEW_BVID`，于是"缺字段"这条用例测的其实是有字段（本条踩过）。
 */
function playviewBody(arcBvid: string | 'none' = NEW_BVID): string {
  return JSON.stringify({
    code: 0,
    data: {
      arc: arcBvid === 'none' ? { cid: NEW_CID } : { cid: NEW_CID, bvid: arcBvid },
      video_info: {
        quality: 80,
        timelength: 1_000_000,
        accept_quality: [125, 120, 80, 64],
        dash: {
          duration: 120,
          video: [{ id: 80, height: 1080, base_url: 'https://api.example/old.m4s' }],
          audio: [],
        },
      },
    },
  });
}

/**
 * 一份**没有 `video_info`** 的 playview 响应 —— 本文件新的"解耦对照组"。
 *
 * ## 为什么需要它（2026-11-23 第二轮）
 *
 * 修好「换集后画质卡停在「等待取流…」」之后，`pgc-playview-stream` 在大多数
 * 早退出口**都会发**（发的是原始 `vi`）。于是原先用「换流失败 ⇒ 没有
 * playview-stream」来证明「BV 与换流成败解耦」的那两条断言失去证明力 ——
 * 它们会变成"实际上总有流可发，只是碰巧那次失败"。
 *
 * 真正能证明解耦的形状是：**有 `arc.bvid`、但没有 `video_info`**。
 * 这种响应下 `pgcSwapPlayviewBody()` 停在第三个出口（`early-no-video-info`）——
 * 那一条**绝对不许**发流（发了就是伪造能力，违三态纪律）——
 * 而 `pgc-ep-identity` 必须照发。
 */
function playviewBodyNoVideoInfo(): string {
  return JSON.stringify({
    code: 0,
    data: { arc: { cid: NEW_CID, bvid: NEW_BVID } },
  });
}

/** 播放账号取到的完整流（4K，dash 1000s）→ 换流成功 */
function fullResult(): string {
  return JSON.stringify({
    code: 0,
    result: {
      quality: 125,
      timelength: 1_000_000,
      format: 'hdflv2',
      type: 'DASH',
      accept_quality: [125, 120, 80, 64],
      dash: {
        duration: 1000,
        video: [{ id: 125, height: 2160, base_url: 'https://api.example/new.m4s' }],
        audio: [],
      },
    },
  });
}

/**
 * 取流结果的"**dash 太短**"版本 —— 命中 `pgcSwapPlayviewBody` 的早退：
 * `dashDur < 600` → `return null`（响应原文原样交给播放器）。
 *
 * 这是本文件最重要的一条反例场景：真机上老番 / 权益不足的集数会落在这条路上，
 * 而那恰恰是"扩展动过手但肉眼看不出来"的情形 —— BV 必须照样更新。
 *
 * ⚠️ 2026-11-23 第二轮：这条早退现在**会**发 `pgc-playview-stream`
 * （发的是原始 `vi`，因为那才是播放器真正拿到的）。所以下面那条用例改成断言
 * 「发了，且 `result` 是原始 `vi`（1080p），不是取回来的 2160p」——
 * 既守住"早退也报流"，又守住"报的必须是播放器真正拿到的那份，不是我们没换成的"。
 */
function shortDashResult(): string {
  return JSON.stringify({
    code: 0,
    result: {
      quality: 80,
      timelength: 400_000,
      format: 'hdflv2',
      type: 'DASH',
      accept_quality: [80, 64],
      dash: {
        duration: 120,
        video: [{ id: 80, height: 1080, base_url: 'https://api.example/short.m4s' }],
        audio: [],
      },
    },
  });
}

interface Sandbox {
  dom: JSDOM;
  win: JSDOM['window'];
  /** 主世界发出去的消息（`__ns === '__PLUMA__'`） */
  sent: Array<Record<string, unknown>>;
  /** 页面 fetch（已是主世界的包装版） */
  pageFetch: (url: string, init?: unknown) => Promise<Response>;
}

/**
 * 建 PGC 页 + 装 fetch / postMessage 替身 + eval 真源码 + 开 rewriteGate。
 *
 * `postMessage` 用**同步包装**捕获（与 `main-world-playview.test.ts` 同一手法）：
 * jsdom 的 message 事件是异步排队的，同步包装才能让"同一轮先后顺序"可断言。
 *
 * @param swapResult `pgcSwapPlayviewBody` 那次取流返回什么；`null` = 让它 reject
 */
function boot(input: { body: string; swapResult: string | null }): Promise<Sandbox> {
  const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', {
    runScripts: 'outside-only',
    url: PGC_URL,
    pretendToBeVisual: true,
  });
  const win = dom.window as unknown as Record<string, any> & JSDOM['window'];

  win.Response = Response;
  win.Headers = Headers;
  win.Request = Request;

  /** `postSsrPlayinfo()` 会读它；不给的话那条补报自己会吞掉异常，但给了更接近真机 */
  win.__INITIAL_STATE__ = { user: { uname: '主账号', face: '' } };

  const sent: Array<Record<string, unknown>> = [];
  const nativePost = win.postMessage.bind(win);
  win.postMessage = ((message: unknown, targetOrigin: string) => {
    if (message !== null && typeof message === 'object') {
      const payload = message as Record<string, unknown>;
      if (payload.__ns === '__PLUMA__') sent.push(payload);
    }
    nativePost(message, targetOrigin);
  }) as typeof win.postMessage;

  win.fetch = ((url: string) => {
    if (String(url).includes('/ogv/player/playview')) {
      return Promise.resolve(
        new Response(input.body, {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      );
    }
    if (input.swapResult === null) return Promise.reject(new Error('取流失败'));
    return Promise.resolve(
      new Response(input.swapResult, {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
  }) as typeof win.fetch;

  win.eval(MAIN_WORLD_SRC);
  win.postMessage(
    // ⚠️ `rewriteGate` 必带：`isPgcPlayview = rewriteGate && IS_PGC && …`，缺它整条路不进
    { __ns: '__PLUMA__', type: 'cfg', token: 'test-token', enabled: true, rewriteGate: true },
    '*',
  );

  /**
   * ⚠️ **必须等一拍**再把 sandbox 交出去。
   *
   * jsdom 的 `message` 事件是**异步排队**的（`window.postMessage` 同步返回、
   * 事件稍后派发），所以上面那条 `cfg` 里的 `rewriteGate = true` 要等一拍才生效。
   * 不等的话 `isPgcPlayview = rewriteGate && …` 恒为 `false`，整条 playview 分支
   * 根本不进 —— 表现是"什么都没发"，与真实缺陷长得一模一样，很难区分。
   *
   * `main-world-playview.test.ts` 也是这么做的（那里 `await setTimeout(10)`）。
   */
  return new Promise((resolveSandbox) => {
    setTimeout(() => {
      resolveSandbox({
        dom,
        win,
        sent,
        pageFetch: (win as unknown as { fetch: Sandbox['pageFetch'] }).fetch,
      });
    }, 10);
  });
}

/** 触发一次 PGC 换集，等消息都发完 */
async function swapEpisode(sb: Sandbox): Promise<void> {
  await sb.pageFetch(PLAYVIEW_URL, { credentials: 'include' });
  await new Promise((r) => setTimeout(r, 0));
}

function epIdentities(sb: Sandbox): Array<Record<string, unknown>> {
  return sb.sent.filter((m) => m.type === 'pgc-ep-identity');
}

/**
 * 把 `entrypoints/content.ts` 里 `pgc-ep-identity` 的分派分支抠出来执行。
 *
 * 手法与 `pgc-takeover-wiring.test.ts` 的 `runDispatch()` 同源：
 * `content.ts` 是 WXT 入口（import 了运行时依赖，不能整文件 eval），
 * 所以切片 → `transpileModule` 剥类型 → `new Function` + `with(stubs)` 注入依赖。
 *
 * **测的是真正会跑的那段代码**，不是抄一份的实现。
 */
function runContentBranch(payload: Record<string, unknown>, stubs: Record<string, unknown>): void {
  const at = CONTENT_SRC.indexOf("if (d.type === 'pgc-ep-identity')");
  expect(at, 'content.ts 里找不到 pgc-ep-identity 的分派分支').toBeGreaterThan(-1);

  const returnAt = CONTENT_SRC.indexOf('return;', at);
  expect(returnAt, '分支里没有 return（会落到后面的基线解析，污染 PageState）').toBeGreaterThan(at);
  const closeAt = CONTENT_SRC.indexOf('}', returnAt);
  const ts = CONTENT_SRC.slice(at, closeAt + 1);

  const js = transpileModule(ts, {
    compilerOptions: {
      target: 99 /* ESNext */,
      module: 99 /* ESNext（类型剥离，不再转换） */,
    },
  }).outputText;

  new Function('stubs', `with (stubs) { ${js} }`)({ d: payload, ...stubs });
}

describe('pgc-ep-identity：主世界发出（换流成败解耦）', () => {
  it('★ 换流成功：ep-identity 与 playview-stream 都发，bvid / cid 正确', async () => {
    const sb = await boot({ body: playviewBody(), swapResult: fullResult() });
    try {
      await swapEpisode(sb);

      const ids = epIdentities(sb);
      expect(ids, '换集必须发 pgc-ep-identity').toHaveLength(1);
      expect(ids[0]?.bvid).toBe(NEW_BVID);
      expect(ids[0]?.cid).toBe(String(NEW_CID));

      /**
       * 对照组：换流也成功了 → 那条老消息照旧发（本步没有改它的行为）。
       */
      expect(sb.sent.some((m) => m.type === 'pgc-playview-stream')).toBe(true);
    } finally {
      sb.dom.window.close();
    }
  });

  it('★★ 换流**失败**（取流 reject）→ ep-identity 与原始流的 playview-stream 都发', async () => {
    /**
     * 这是本步最核心的设计决定（PLAN §3-C）：BV 与换流成败**解耦**。
     *
     * 反例：把发消息的代码挪进 `pgcSwapPlayviewBody` 的成功出口 →
     * 这里 `ids` 会变空数组 → 必红。
     *
     * ⚠️ 2026-11-23 第二轮改动：`error-fetch` 出口也发 `pgc-playview-stream` 了
     * （本轮主缺陷：早退不发流 → 画质卡停在「等待取流…」）。
     * 所以这里断言的是「**发了，而且是原始 `vi`**」—— 不是"没有"。
     * 三态纪律未被放宽：`result` 里那条 1080p 轨是页面**真给的**，
     * 不是拿取流失败的那份伪造出来的。
     */
    const sb = await boot({ body: playviewBody(), swapResult: null });
    try {
      await swapEpisode(sb);

      const ids = epIdentities(sb);
      expect(ids, '换流失败也必须把新集的 BV 报上去').toHaveLength(1);
      expect(ids[0]?.bvid).toBe(NEW_BVID);

      const streams = sb.sent.filter((m) => m.type === 'pgc-playview-stream');
      expect(streams, '取流失败时播放器拿到的是原始流，必须报上去').toHaveLength(1);
      expect(streams[0]?.cid).toBe(String(NEW_CID));
      const result = streams[0]?.result as { dash?: { video?: Array<{ height?: number }> } };
      expect(result.dash?.video?.[0]?.height, '报的必须是原始流（1080p），不是伪造的 4K').toBe(
        1080,
      );
    } finally {
      sb.dom.window.close();
    }
  });

  it('★★ 换流**早退**（dash 太短）→ ep-identity 发出，playview-stream 报的是原始流', async () => {
    /**
     * 对应 `pgcSwapPlayviewBody` 的 `dashDur < 600 → return null`（真机老番 / 权益不足）。
     * 真机日志里 8 次切集全部停在这类早退上。
     *
     * ⚠️ 2026-11-23 第二轮：这条早退现在**也发**流 —— 因为播放器拿到的确实是
     * 原始 `vi`。断言的重点从"没有这条消息"变成"这条消息带的是原始流"：
     * 换成取回来的那份（`shortDashResult()` 里的 1080p/120s）会被这里抓住吗？
     * 不会 —— 两者都是 1080p。所以下面同时钉 `timelength`：原始 `vi` 是
     * `1_000_000`，取回来的那份是 `400_000`，能区分。
     */
    const sb = await boot({ body: playviewBody(), swapResult: shortDashResult() });
    try {
      await swapEpisode(sb);

      const ids = epIdentities(sb);
      expect(ids, '早退也必须把新集的 BV 报上去').toHaveLength(1);
      expect(ids[0]?.bvid).toBe(NEW_BVID);

      const streams = sb.sent.filter((m) => m.type === 'pgc-playview-stream');
      expect(streams, '早退时播放器拿到的是原始流，必须报上去').toHaveLength(1);
      const result = streams[0]?.result as { timelength?: number };
      expect(result.timelength, '报的是原始 vi（1_000_000），不是被拒的短流（400_000）').toBe(
        1_000_000,
      );
    } finally {
      sb.dom.window.close();
    }
  });

  it('★★ 连 video_info 都没有 → ep-identity 照发，playview-stream **一条不发**', async () => {
    /**
     * 这条守住的是**三态纪律**：`early-no-video-info` 拿不到任何流，
     * 发 `pgc-playview-stream` 就是伪造能力（"没读到"被说成"读到了"）。
     *
     * 同时它是「BV 与流解耦」的**新证明**：上一轮那两条（换流失败 / 早退 ⇒
     * 没有流消息）在本轮失效了，因为那些出口现在都要发流。
     * 唯一还"有 BV 但没流"的形状就是这一条 —— 如果没有它，
     * "解耦"这件事就再没有可执行断言守着了。
     */
    const sb = await boot({ body: playviewBodyNoVideoInfo(), swapResult: fullResult() });
    try {
      await swapEpisode(sb);

      expect(epIdentities(sb), 'BV 只依赖 arc.bvid，与 video_info 无关').toHaveLength(1);
      expect(
        sb.sent.filter((m) => m.type === 'pgc-playview-stream'),
        '拿不到流时发流 = 伪造能力（三态纪律）',
      ).toHaveLength(0);
    } finally {
      sb.dom.window.close();
    }
  });

  it('响应里没有 arc.bvid → 不发（缺字段 ≠ 空串）', async () => {
    const sb = await boot({ body: playviewBody('none'), swapResult: fullResult() });
    try {
      await swapEpisode(sb);
      expect(epIdentities(sb)).toHaveLength(0);
    } finally {
      sb.dom.window.close();
    }
  });

  it.each([
    ['av 号', 'av12345'],
    ['空串', ''],
    ['前缀像但尾巴非法（注入串）', "BV1xx'><script>"],
    ['小写前缀', 'bv1Lv41147sE'],
  ])('非法 bvid（%s）→ 不发', async (_label, bad) => {
    /**
     * 返回值会被**复制进剪贴板**（PLAN 1.3）。主世界这一侧校验是"不发垃圾"，
     * 边界那一侧（`parseEpIdentity`）才是真正的安全闸 —— 两处都要有。
     */
    const sb = await boot({ body: playviewBody(bad), swapResult: fullResult() });
    try {
      await swapEpisode(sb);
      expect(epIdentities(sb)).toHaveLength(0);
    } finally {
      sb.dom.window.close();
    }
  });

  it('响应不是合法 JSON → 不发，且页面拿到原文（不碰 body）', async () => {
    const sb = await boot({ body: 'not-a-json', swapResult: fullResult() });
    try {
      const resp = await sb.pageFetch(PLAYVIEW_URL, { credentials: 'include' });
      expect(await resp.text()).toBe('not-a-json');
      expect(epIdentities(sb)).toHaveLength(0);
    } finally {
      sb.dom.window.close();
    }
  });
});

describe('pgc-ep-identity：源码结构（只读不写 / 顺序）', () => {
  it('★ 发消息的代码在 pgcSwapPlayviewBody 之前（换流失败也已经发出去了）', () => {
    /**
     * 行为断言无法区分"之前"与"之后"（换流失败时两段都执行过、都会 return）。
     * 但顺序有真实后果：放在 `pgcSwapPlayviewBody(...)` **之后**就要求它先返回，
     * 而它的 8 处早退与内部 catch 都会让"之后"那段永远轮不到。
     *
     * 所以这条用源码下标钉住。
     */
    const sendAt = MAIN_WORLD_SRC.indexOf(SEND_ANCHOR);
    const swapAt = MAIN_WORLD_SRC.indexOf(SWAP_ANCHOR);
    expect(sendAt, '需要核对 main-world.js 里发 pgc-ep-identity 的位置').toBeGreaterThan(-1);
    expect(swapAt, '需要核对 pgcSwapPlayviewBody 的调用位置').toBeGreaterThan(-1);
    expect(sendAt).toBeLessThan(swapAt);
  });

  it('★ 只读不写：发消息那一段不出现对 body / data / arc 的赋值', () => {
    /**
     * `main-world.js:4794-4804` 记过一次灰屏事故，根因是"动过响应"。
     * 那一段的纪律是**只读** `body.data.arc` —— 绝不 `return` 新对象、
     * 绝不改 `body`。这条把纪律变成可执行断言（照着代码形状判，不是看注释）。
     */
    const from = MAIN_WORLD_SRC.indexOf(READ_ANCHOR);
    expect(from, '需要核对 main-world.js 里读 arc 的那一行').toBeGreaterThan(-1);
    const to = MAIN_WORLD_SRC.indexOf(SWAP_ANCHOR, from);
    const block = MAIN_WORLD_SRC.slice(from, to);

    expect(block, '不许给 body 重新赋值').not.toMatch(/\bbody\s*=[^=]/);
    expect(block, '不许 delete 响应字段').not.toMatch(/delete\s+(body|data|arc)/);
    expect(block, '只读不写：不许给 data / arc 的字段赋值').not.toMatch(
      /\b(data|arc)\s*\.\s*\w+\s*=[^=]/,
    );
    // 只读的正向证据：确实读了 arc.bvid
    expect(block).toContain('arc.bvid');
  });

  it('★ content.ts 的分支在写序上是「先 setPageKey 后 setBvid」', () => {
    /**
     * 反了会出现"新 pageKey + 旧 bvid"或"新 bvid 被清掉"两种瞬时组合，
     * 被 `view()` 读到就是一次谎报 / 一次永久的「读取中」。
     * 对照组见 `page-state-bvid.test.ts` 的写序反例。
     */
    const at = CONTENT_SRC.indexOf("if (d.type === 'pgc-ep-identity')");
    const keyAt = CONTENT_SRC.indexOf('setPageKey(', at);
    const bvidAt = CONTENT_SRC.indexOf('setBvid(', at);
    expect(keyAt).toBeGreaterThan(at);
    expect(bvidAt).toBeGreaterThan(at);
    expect(keyAt, 'setBvid 排在 setPageKey 之前 —— 新值会被清掉').toBeLessThan(bvidAt);
  });

  it('★ 分支必须 return（否则会落到后面的基线解析，污染 PageState）', () => {
    const at = CONTENT_SRC.indexOf("if (d.type === 'pgc-ep-identity')");
    const returnAt = CONTENT_SRC.indexOf('return;', at);
    const nextBranch = CONTENT_SRC.indexOf("if (d.type === 'pgc-playview-stream')", at);
    expect(returnAt).toBeGreaterThan(at);
    expect(returnAt).toBeLessThan(nextBranch);
  });
});

describe('pgc-ep-identity：ISOLATED 侧写入（真分支 + 真 PageState）', () => {
  /** 一组真依赖：`content.ts` 分支里用到的那几个标识符由这里提供 */
  function stubs(notes: string[]) {
    return {
      parseEpIdentity,
      /**
       * 真实现的替代（真版要读 sessionStorage 的 `pluma:pgc-ep:` 映射）。
       * 换集时 URL 已经是 `ep…` 形态，所以真版也走"直接用 URL 的 epId"那条，
       * 这里等价地给出同一个结果 —— 本文件测的是**写序**与**校验**，不是映射。
       */
      pgcPageKeyForCid: (cid: string) => `ep:${cid}`,
      reportQuality: (arg: { note?: string }) => notes.push(arg.note ?? ''),
    };
  }

  it('★ 全链路：主世界发出 → content.ts 分支 → PageState.view() 里 key 与 bvid 都是新集', async () => {
    const sb = await boot({ body: playviewBody(), swapResult: null });
    try {
      await swapEpisode(sb);
      const payload = epIdentities(sb)[0];
      if (!payload) throw new Error('主世界没发 pgc-ep-identity（上一组用例已单独覆盖）');

      const state = new PageState(() => 1000);
      // 换集前：上一集
      state.setPageKey('ep:341218', 1);
      state.setBvid('BV1Xy4y1v7Mj');
      expect(state.view()?.bvid).toBe('BV1Xy4y1v7Mj');

      const notes: string[] = [];
      runContentBranch(payload, { ...stubs(notes), pageState: state });

      const v = state.view();
      expect(v?.pageKey, 'cid 有效时必须把 pageKey 换到新集').toBe(`ep:${NEW_CID}`);
      expect(v?.bvid, 'ISOLATED 侧必须写进新集的 BV').toBe(NEW_BVID);
      expect(v?.bvid).not.toBe('BV1Xy4y1v7Mj');
      expect(
        notes.some((n) => n.includes(NEW_BVID)),
        '要留一句诊断（换集后 BV 变了）',
      ).toBe(true);
    } finally {
      sb.dom.window.close();
    }
  });

  it('★ 伪造的 bvid 被边界挡住（页面脚本可发任意 postMessage）', () => {
    /**
     * 主世界 → ISOLATED **不验 token**。同页任何脚本都能发这条消息，
     * 而 `bvid` 会被复制进剪贴板 —— 边界必须自己判一次。
     */
    const state = new PageState(() => 1000);
    state.setPageKey('ep:341219', 1);
    state.setBvid('BV1Lv41147sE');

    runContentBranch(
      { __ns: '__PLUMA__', type: 'pgc-ep-identity', cid: '999', bvid: "BV1xx'><script>" },
      { ...stubs([]), pageState: state },
    );

    const v = state.view();
    expect(v?.pageKey, '伪造消息不许换 key').toBe('ep:341219');
    expect(v?.bvid, '伪造消息不许覆盖 bvid').toBe('BV1Lv41147sE');
  });

  it('伪造的非字符串 bvid / 缺字段 → 整条丢弃', () => {
    const state = new PageState(() => 1000);
    state.setPageKey('ep:341219', 1);
    state.setBvid('BV1Lv41147sE');

    for (const bad of [{ bvid: 123 }, { bvid: null }, {}]) {
      runContentBranch(
        { __ns: '__PLUMA__', type: 'pgc-ep-identity', cid: '999', ...bad },
        { ...stubs([]), pageState: state },
      );
      expect(state.view()?.bvid).toBe('BV1Lv41147sE');
      expect(state.view()?.pageKey).toBe('ep:341219');
    }
  });

  it('cid 缺失（主世界发的是空串）→ 只写 bvid，不换 key', () => {
    /**
     * 主世界那边是 `arc.cid ? String(arc.cid) : ''`。缺 cid 说明响应形状异常，
     * 那时换 key 无从谈起（`pgcPageKeyForCid('')` 会得到一个对不上的 key），
     * 但 bvid 依然可信 —— 必须照写。
     */
    const state = new PageState(() => 1000);
    state.setPageKey('ep:341219', 1);

    runContentBranch(
      { __ns: '__PLUMA__', type: 'pgc-ep-identity', cid: '', bvid: NEW_BVID },
      { ...stubs([]), pageState: state },
    );

    const v = state.view();
    expect(v?.pageKey, 'cid 为空时不许换 key').toBe('ep:341219');
    expect(v?.bvid).toBe(NEW_BVID);
  });

  it('同一集重复上报（cid 相同）→ bvid 仍然更新（setPageKey 早退不挡 setBvid）', () => {
    /**
     * 真机：换画质 / 播放器重发 playview 会再发一条。`setPageKey()` 早退，
     * 但 `setBvid()` 是独立方法，必须照旧生效 —— 否则界面永远停在第一次的值。
     */
    const state = new PageState(() => 1000);
    runContentBranch(
      { __ns: '__PLUMA__', type: 'pgc-ep-identity', cid: String(NEW_CID), bvid: NEW_BVID },
      { ...stubs([]), pageState: state },
    );
    expect(state.view()?.bvid).toBe(NEW_BVID);

    // 第二次：同 cid，bvid 换了一份（例如服务端给了修正值）
    runContentBranch(
      { __ns: '__PLUMA__', type: 'pgc-ep-identity', cid: String(NEW_CID), bvid: 'BV1DxYP62EF3' },
      { ...stubs([]), pageState: state },
    );
    expect(state.view()?.bvid).toBe('BV1DxYP62EF3');
    expect(state.view()?.pageKey).toBe(`ep:${NEW_CID}`);
  });
});
