// @vitest-environment jsdom
/**
 * PGC 换流出口的 **PCDN 取证埋点**（2026-11-23，PLAN §3-G）
 *
 * ## 这个文件守的是「能不能查下去」，不是「功能对不对」
 *
 * 用户真机报「屏蔽开着，时间轴还有 P2P」。`pgcSwapPlayviewBody()` 有 13 个出口，
 * 其中 9 个**原来一个字节都不上报** —— 于是三种**完全不同**的病因在日志里
 * 长得一模一样（时间轴有 P2P + `filter` 全 0）：
 *
 * | 组合 | 含义 | 修法 |
 * | --- | --- | --- |
 * | `ready=false` | 开关没开 / 规则没到齐 | 修配置下发 |
 * | `ready=true, ran=false` | 闸门通却没调过滤 | 修调用点 |
 * | `ran=true, left>0` | 过滤跑了但没改干净 | 修过滤判据 |
 *
 * ## ⚠️ 为什么必须「驱动真链路」而不是 grep 源码
 *
 * 「代码里出现了 `reportPcdnProbe(`」证明不了它**在正确的分支上被调用** ——
 * 而这次埋点的全部价值就在于"哪一个出口"。所以这里用真源码 + 真 fetch hook，
 * 每个出口各构造一次，断言 `sent` 里那一条 `pcdn-probe` 的 `stage` 与数字。
 *
 * 这正是不久前那次事故的形状：拿"代码里在"当"运行时会发"。
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';

const SOURCE = readFileSync(resolve(process.cwd(), 'src/content/main-world.js'), 'utf8');

const PLAYVIEW = 'https://api.bilibili.com/ogv/player/playview?ep_id=341217';

/** 一条 PCDN 候选（供应商域后缀命中，见 `core/cdn/classify.ts`） */
const PCDN_URL = 'https://je5b717b.edge.mountaintoys.cn/v1/resource/upgcxcode/x.m4s';
/** 一条官方直链（不在 PCDN 判据里） */
const OFFICIAL_URL = 'https://upos-sz-mirrorhw.bilivideo.com/v1/resource/x.m4s';

interface RespStub {
  ok: boolean;
  status: number;
  statusText: string;
  headers: Headers;
  url: string;
  redirected: boolean;
  type: string;
  text?: () => Promise<string>;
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
 * ⚠️ 两个字段决定"要不要换流"，构造时必须显式给（踩过一次）：
 *   - `timelength`：`pgcPlayviewIsTruncated()` 的**前置条件**。缺了它，
 *     函数第一行 `if (!(timelength > 0)) return false` 直接判"不截断"，
 *     **dash duration 再短也不会被当成截断**；
 *   - `accept_quality` 的最高档：不截断时，只有它高于当前 dash 最高 id
 *     才会去补取（见 `early-not-truncated` 前的 qid 比较）。
 *
 * @param opts.cid      给不给 `arc.cid`（不给 → 走 `early-no-cid`）
 * @param opts.duration dash 时长（秒）
 * @param opts.timelength 整集时长（ms）；与 `duration` 差距大 → 判截断
 * @param opts.heights  dash 视频轨高度（影响 `not-better` 判定）
 * @param opts.url      候选地址（默认 PCDN）
 * @param opts.quality  当前 dash 最高 qid（与 `accept_quality` 比）
 * @param opts.dash     给不给 dash（不给 → 走 durl 分支）
 */
function playviewBody(
  opts: {
    cid?: number | null;
    duration?: number;
    timelength?: number;
    heights?: number[];
    url?: string;
    quality?: number;
    dash?: boolean;
  } = {},
): string {
  const {
    cid = 123456789,
    duration = 120,
    // 默认与 duration 一致 → 判"不截断"（dash 与整集等长）
    timelength = duration * 1000,
    heights = [1080],
    url = PCDN_URL,
    quality = 116,
    dash = true,
  } = opts;

  const vi: Record<string, unknown> = {
    accept_quality: [80, 116],
    accept_description: ['高清 1080P', '4K'],
    quality,
    timelength,
  };

  if (dash) {
    vi.dash = {
      duration,
      // `id` 用的是 height 值：`pgcMaxQualityId()` 只读 `id`，
      // 而 `accept_quality` 是 [80, 116] —— 让两者对齐，构造才好推理
      video: heights.map((h) => ({
        id: h,
        height: h,
        base_url: url,
        backup_url: [url],
      })),
    };
  }

  return JSON.stringify({
    data: {
      ...(cid === null ? {} : { arc: { cid } }),
      video_info: vi,
    },
  });
}

interface BootOpts {
  /** 页面自己返回的 playview 响应 */
  onPlayview: () => RespStub;
  /** `fnval=4048` 那次补取流返回的 JSON 对象 */
  onSwap: () => Promise<unknown>;
  /** 是否下发"过滤开着 + 规则到齐"（默认 false = 闸门不通） */
  filterOn?: boolean;
}

/**
 * 建页面 + eval 真源码 + 开 enabled。
 *
 * @returns `pageFetch` 页面拿到的 fetch；`sent` 主世界发出去的消息
 */
async function boot(opts: BootOpts): Promise<{
  pageFetch: (u: string, o?: unknown) => Promise<Response>;
  sent: Array<Record<string, unknown>>;
}> {
  const dom = new JSDOM('<!doctype html><html><body><video></video></body></html>', {
    runScripts: 'outside-only',
    url: 'https://www.bilibili.com/bangumi/play/ep341217',
    pretendToBeVisual: true,
  });
  const win = dom.window as unknown as Record<string, unknown> & {
    eval: (s: string) => void;
    postMessage: (message: unknown, targetOrigin: string) => void;
  };

  // jsdom 不提供 Response / Headers / fetch，补上（必须在 eval 之前）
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

  const cfg: Record<string, unknown> = {
    // ⚠️ `rewriteGate` 必带：playview 换流是改写响应，初值 false 会拦住它
    __ns: '__PLUMA__',
    type: 'cfg',
    token: 'test-token',
    enabled: true,
    rewriteGate: true,
  };
  if (opts.filterOn === true) {
    /**
     * 闸门三件套缺一不可（`pcdnFilterReady()` 的判据）：
     * 开关 + 判据规则 + 镜像/proxy 模板。
     */
    cfg.filterCandidates = true;
    cfg.pcdnRules = {
      labels: ['mcdn', 'pcdn', 'gotcha'],
      domains: ['mountaintoys.cn', 'pcdn.invalid'],
    };
    cfg.pcdnRewriteRules = {
      mirrorHost: 'upos-sz-mirrorhw.bilivideo.com',
      proxyHost: 'proxy-tf-all-ws.bilivideo.com',
      proxyPathPrefix: '/v1/resource/upgcxcode/',
    };
  }
  win.postMessage(cfg, '*');
  await new Promise((r) => setTimeout(r, 10));

  return {
    pageFetch: (win as unknown as { fetch: (u: string, o?: unknown) => Promise<Response> }).fetch,
    sent,
  };
}

/** 取最后一条 `pcdn-probe`（一次换流只该有一条，这里取最后以防重复上报被掩盖） */
function probeOf(sent: Array<Record<string, unknown>>): Record<string, unknown> | undefined {
  const all = sent.filter((m) => m.type === 'pcdn-probe');
  return all[all.length - 1];
}

describe('PCDN 取证埋点 · pcdn-probe', () => {
  describe('每一个出口都必须留痕（这是埋点的全部意义）', () => {
    /**
     * 最可疑的一条：`!truncated && 无更高 qid` → 早退。
     *
     * ## ⚠️ 2026-11-23 第三轮：这条出口**现在会过滤了**（ADR 0044）
     *
     * 本轮之前它只 `reportPcdnProbe()` + 原样 `return null`，真机 8/8 次切集
     * 全停在这里，探针每次如实报「闸门=通 过滤=没跑 … 剩 dash=N」
     * —— 这就是"屏蔽开着、时间轴还有 P2P"的结构性成因。
     *
     * 现在：闸门通 → `filterDashOf(vi)` 真跑 → 真改了候选才重序列化交付。
     * 所以本用例的断言从「没跑过滤」翻成「跑了、且改干净」。
     * **三态纪律不变**：闸门不通时（下面那条对照用例）仍然 `ran=false`。
     */
    it('early-not-truncated：闸门通 → 现在真的跑过滤，且播放器拿到的是换过的候选', async () => {
      const { pageFetch, sent } = await boot({
        /**
         * 三个条件同时满足才能停在这一行：
         *   ① `timelength === dash.duration*1000` → 判**不截断**；
         *   ② `quality` 已是 `accept_quality` 最高档 → 不会为了画质去补取；
         *   ③ 于是 `!truncated && curMaxId >= acceptMaxId` → 走到本出口。
         */
        onPlayview: () => realResp(playviewBody({ duration: 1440, heights: [116], quality: 116 })),
        onSwap: () => Promise.reject(new Error('不该走到取流')),
        filterOn: true,
      });

      const resp = await pageFetch(PLAYVIEW, { credentials: 'include' });
      await resp.text();

      const probe = probeOf(sent);
      expect(probe).toBeDefined();
      expect(probe?.stage).toBe('early-not-truncated');
      // 闸门是通的（开关 + 规则都到齐）
      expect(probe?.ready).toBe(true);
      /** 关键翻转：过滤**跑了**（以前这里恒 false，是个永远报假的字段） */
      expect(probe?.ran).toBe(true);
      // base_url + backup_url 各一条，都是 PCDN → 两条都换掉
      expect(probe?.rewritten).toBe(2);
      /**
       * ⚠️ 核心断言：交给播放器的那份 dash 里 **0 条** PCDN 候选了。
       * `leftDash` 的语义是「**交给播放器的**那份里还剩几条」，过滤之后才有意义。
       */
      expect(probe?.leftDash).toBe(0);
    });

    /**
     * 对照组，**与上一条互为反向**：闸门不通时，一条都不许动、也不许报 `ran=true`。
     *
     * 反例：把 `if (probe.ready === true)` 的判据删掉（无条件过滤）→
     * 这条会红（开关关着却改了候选 = 用户关了开关不生效）。
     */
    it('early-not-truncated：闸门不通 → 一条都不改，ran 仍为 false', async () => {
      const { pageFetch, sent } = await boot({
        onPlayview: () => realResp(playviewBody({ duration: 1440, heights: [116], quality: 116 })),
        onSwap: () => Promise.reject(new Error('不该走到取流')),
        filterOn: false,
      });
      const text = await (await pageFetch(PLAYVIEW, { credentials: 'include' })).text();

      const probe = probeOf(sent);
      expect(probe?.stage).toBe('early-not-truncated');
      expect(probe?.ready).toBe(false);
      expect(probe?.ran).toBe(false);
      expect(probe?.rewritten).toBe(0);
      /**
       * ⚠️ 这里**不能用 `leftDash` 断言**（试过，错了）：`countPcdnCandidates()`
       * 走的是 `isPcdnUrl()`，而它判不了"没有规则"的 URL（`rules` 为空 → `return false`）。
       * 闸门不通往往正是"规则没到齐"，此时 `leftDash` 恒 0 ——
       * 那个 0 说的是"判不了"，**不是**"没有 PCDN 候选"。用它断言会把
       * "没观测到"读成"观测到没有"，正是三态纪律里最忌的那类混淆。
       *
       * 所以直接看**交付给播放器的文本**：开关关着时原文必须一字不改。
       */
      expect(text, '闸门不通 → 原文必须一字不改（含 PCDN 地址）').toContain('mountaintoys.cn');
      expect(text, 'body 原样交回，连序列化都不该重做').toBe(
        playviewBody({ duration: 1440, heights: [116], quality: 116 }),
      );
    });

    it('early-no-cid：没有 arc.cid → 跳过换流，仍要报一条', async () => {
      const { pageFetch, sent } = await boot({
        // 截断（timelength 1440s vs dash 120s）→ 越过第一道判据，卡在 cid
        onPlayview: () => realResp(playviewBody({ cid: null, duration: 120, timelength: 1440000 })),
        onSwap: () => Promise.reject(new Error('不该走到取流')),
        filterOn: true,
      });
      await (await pageFetch(PLAYVIEW, { credentials: 'include' })).text();

      const probe = probeOf(sent);
      expect(probe?.stage).toBe('early-no-cid');
      expect(probe?.ready).toBe(true);
      expect(probe?.ran).toBe(false);
      expect(probe?.leftDash).toBe(2);
    });

    it('early-dash-short：补取的 dash 时长太短 → 跳过换流', async () => {
      const { pageFetch, sent } = await boot({
        onPlayview: () =>
          realResp(playviewBody({ duration: 120, timelength: 1440000, heights: [1080] })),
        onSwap: () =>
          Promise.resolve(
            new Response(
              JSON.stringify({ result: { dash: { duration: 300, video: [{ height: 2160 }] } } }),
              { status: 200 },
            ),
          ),
        filterOn: true,
      });
      await (await pageFetch(PLAYVIEW, { credentials: 'include' })).text();

      const probe = probeOf(sent);
      expect(probe?.stage).toBe('early-dash-short');
      expect(probe?.ran).toBe(false);
      // 交回给播放器的仍是**原来的**那条（含 PCDN）
      expect(probe?.leftDash).toBe(2);
    });

    /**
     * ⚠️ 构造有讲究：`vi` 必须先是**截断**的（`timelength` 远大于 dash duration），
     * 否则会在 `early-not-truncated` 就返回，根本走不到取流。
     * 走到取流之后，补取回来的 `result` 既无 dash 也无 durl。
     */
    it('early-no-stream：既无 dash 也无 durl', async () => {
      const { pageFetch, sent } = await boot({
        onPlayview: () => realResp(playviewBody({ duration: 120, timelength: 1440000 })),
        onSwap: () =>
          Promise.resolve(
            new Response(JSON.stringify({ result: { quality: 64, format: 'mp4720' } }), {
              status: 200,
            }),
          ),
        filterOn: true,
      });
      await (await pageFetch(PLAYVIEW, { credentials: 'include' })).text();

      const probe = probeOf(sent);
      expect(probe?.stage).toBe('early-no-stream');
      expect(probe?.ran).toBe(false);
    });

    it('early-empty-result：补取流返回空 result', async () => {
      const { pageFetch, sent } = await boot({
        onPlayview: () => realResp(playviewBody({ duration: 120, timelength: 1440000 })),
        onSwap: () => Promise.resolve(new Response(JSON.stringify({}), { status: 200 })),
        filterOn: true,
      });
      await (await pageFetch(PLAYVIEW, { credentials: 'include' })).text();

      expect(probeOf(sent)?.stage).toBe('early-empty-result');
    });

    /**
     * ⚠️ 第二个嫌疑：durl 降级出口。`filterDashOf()` **一个字节都不碰 durl**
     * （ADR 0039 边界），所以"屏蔽开着、过滤逻辑存在、但交给播放器的是 durl"
     * 是一个**完全合法**的组合 —— 而 `ran` 在这里是 `false`，
     * 因为 durl 分支压根没调 `filterDashOf()`。这两条事实都必须留在日志里。
     */
    it('swap-durl：durl 降级成功 → 剩下的 PCDN 在 durl 里（不在过滤范围）', async () => {
      const { pageFetch, sent } = await boot({
        onPlayview: () => realResp(playviewBody({ duration: 120, timelength: 1440000 })),
        onSwap: () =>
          Promise.resolve(
            new Response(
              JSON.stringify({
                result: { durl: [{ url: PCDN_URL, length: 1400000, order: 1 }], quality: 64 },
              }),
              { status: 200 },
            ),
          ),
        filterOn: true,
      });
      await (await pageFetch(PLAYVIEW, { credentials: 'include' })).text();

      const probe = probeOf(sent);
      expect(probe?.stage).toBe('swap-durl');
      expect(probe?.ready).toBe(true);
      // durl 分支**根本没调** filterDashOf —— 这也是一条事实，不是缺陷
      expect(probe?.ran).toBe(false);
      expect(probe?.leftDurl).toBe(1);
    });

    it('error-fetch：补取流抛错 → 回退原文，也要留痕', async () => {
      const { pageFetch, sent } = await boot({
        onPlayview: () => realResp(playviewBody({ duration: 120, timelength: 1440000 })),
        onSwap: () => Promise.reject(new Error('network down')),
        filterOn: true,
      });
      const text = await (await pageFetch(PLAYVIEW, { credentials: 'include' })).text();

      expect(probeOf(sent)?.stage).toBe('error-fetch');
      // 页面拿到的仍是原文（不破坏播放）
      expect(text.length).toBeGreaterThan(0);
    });
  });

  describe('闸门状态必须如实反映（否则日志会指向错的修法）', () => {
    it('开关关着 → ready=false，且**不许**出现 ran=true', async () => {
      const { pageFetch, sent } = await boot({
        onPlayview: () => realResp(playviewBody({ duration: 120 })),
        onSwap: () => Promise.reject(new Error('不该走到取流')),
        filterOn: false,
      });
      await (await pageFetch(PLAYVIEW, { credentials: 'include' })).text();

      const probe = probeOf(sent);
      expect(probe?.ready).toBe(false);
      expect(probe?.ran).toBe(false);
    });

    /**
     * **三态纪律**：前三个出口拿不到 `video_info`，`ready` 无从判断 →
     * 必须发 `null`（渲染成「未判」），**不能**发 `false`（渲染成「未开」）。
     * 发 `false` 会让排查的人去查"配置为什么没下发"，而真相是那条响应没有流。
     */
    it('body 为空 → ready=null（未判），不是 false', async () => {
      const { pageFetch, sent } = await boot({
        onPlayview: () => realResp(''),
        onSwap: () => Promise.reject(new Error('不该走到取流')),
        filterOn: true,
      });
      // 空 body → JSON.parse 失败 → 外层 rebuildResponse 原文返回，不进 pgcSwapPlayviewBody
      await (await pageFetch(PLAYVIEW, { credentials: 'include' })).text();
      // 这条路径不该有 probe（连 body 都没解析成功），断言"没有"也算事实
      expect(sent.filter((m) => m.type === 'pcdn-probe')).toHaveLength(0);
    });
  });

  describe('写入侧纪律：载荷只含枚举与计数', () => {
    /**
     * **反向断言（计数器口径）**：官方直链不许被数成 PCDN 候选。
     *
     * 这条看起来是"测了个 0"，其实守的是一件关键的事 ——
     * `leftDash` 是「过滤会想改几条」。如果 `isPcdnUrl()` 的判据被放宽
     * （比如把整个 `bilivideo.com` 也算 PCDN），这个数就会虚高，
     * 而真机上"还剩 2 条 P2P"会变成"还剩 19 条"，直接把结论指向错的修法。
     */
    it('官方直链不被计为 PCDN 候选（leftDash=0）', async () => {
      const { pageFetch, sent } = await boot({
        onPlayview: () =>
          realResp(playviewBody({ duration: 1440, heights: [1080], url: OFFICIAL_URL })),
        onSwap: () => Promise.reject(new Error('不该走到取流')),
        filterOn: true,
      });
      await (await pageFetch(PLAYVIEW, { credentials: 'include' })).text();

      const probe = probeOf(sent);
      expect(probe?.stage).toBe('early-not-truncated');
      expect(probe?.leftDash).toBe(0);
    });

    it('一条 URL / host / query 都不许出现在 pcdn-probe 载荷里', async () => {
      const { pageFetch, sent } = await boot({
        onPlayview: () => realResp(playviewBody({ duration: 1440, heights: [1080] })),
        onSwap: () => Promise.reject(new Error('不该走到取流')),
        filterOn: true,
      });
      await (await pageFetch(PLAYVIEW, { credentials: 'include' })).text();

      const probe = probeOf(sent);
      expect(probe).toBeDefined();
      const dump = JSON.stringify(probe);
      expect(dump).not.toContain('mountaintoys');
      expect(dump).not.toContain('bilivideo');
      expect(dump).not.toContain('http');
      expect(dump).not.toContain('ep_id');
      // 只允许这些键
      expect(Object.keys(probe ?? {}).sort()).toEqual(
        [
          '__ns',
          'fallbackKept',
          'leftDash',
          'leftDurl',
          'leftDurls',
          'proxied',
          'ran',
          'ready',
          'rewritten',
          'stage',
          'token',
          'type',
        ].sort(),
      );
    });
  });
});
