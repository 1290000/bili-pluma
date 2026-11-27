// @vitest-environment jsdom

/**
 * `early-not-truncated` 出口的**条件重建**（2026-11-23 第三轮，ADR 0044）。
 *
 * ## 这个文件守的是「过滤真的到达播放器了没有」
 *
 * 上一轮真机 8/8 次切集停在 `early-not-truncated`，探针如实报
 * `闸门=通 过滤=没跑 … 剩 dash=N` —— 闸门通、过滤压根没跑。
 *
 * 但**只补一行 `filterDashOf(vi)` 是死代码**，这是本项目实测出来的，不是推演：
 * 调用方是 `rebuildResponse(resp, swapped !== null ? swapped : t)`，
 * 返回 `null` 就用**原始文本 `t`**，而 `vi` 是 `JSON.parse(t)` 的**副本**。
 * 实测过：出口补 `filterDashOf(vi)` 后探针 `leftDash` 从 1 变 0，
 * 但交给播放器的文本与原始响应**逐字节相同**、PCDN host 仍在。
 *
 * 所以本出口必须**连交付形态一起改**：真改了候选才重序列化。
 *
 * ## 两向断言（缺一条就有一半是假的）
 *
 * | 方向 | 条件 | 期望 | 反例（改坏了会怎样） |
 * | --- | --- | --- | --- |
 * | (a) | 有 PCDN 候选 + 不截断 | 交付文本**变了**，且 PCDN host 已换成镜像 | 只加过滤不加重建 → 文本不变，过滤白跑 |
 * | (b) | **无** PCDN 候选 + 不截断 | 交付文本与原始响应**逐字节相同**（零重建） | 无条件重序列化 → 真机那 8 次（leftDash=0）也重建，纯风险零收益 |
 *
 * (b) 是更重要的那一条：它保证真机最常见的形状**行为与本轮改动前完全一致**。
 *
 * ## 反向验证（AGENTS.md §1.5）
 *
 * 把 `return earlyFilterStats !== null && earlyFilterStats.changed === true ? … : …`
 * 那一行的 `changed === true` 改成恒真 → (b) 必红（无候选也重建）。
 * 把整个 `if (probe.ready === true) { … }` 块注掉 → (a) 必红（文本不变）。
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';

const SOURCE = readFileSync(resolve(process.cwd(), 'src/content/main-world.js'), 'utf8');

const PLAYVIEW = 'https://api.bilibili.com/ogv/player/playview?ep_id=341217';
const PGC_URL = 'https://www.bilibili.com/bangumi/play/ep341217';
const CID = 253153139;

/** PCDN 候选：域名后缀命中 `pcdnRules.domains`，且 path 不含 proxy 前缀 → 走「换 host」 */
const PCDN_URL = 'https://je5b717b.edge.mountaintoys.cn/v1/resource/x.m4s?upsig=SECRET_SIG';
/** 官方直链：不在 PCDN 判据里，过滤应当一眼都不看它 */
const OFFICIAL_URL = 'https://upos-sz-mirrorhw.bilivideo.com/v1/resource/x.m4s?upsig=SECRET_SIG';
/** `cfg` 下发的镜像 host（ADR 0039 边界 6：不许在主世界写死，只从这里读） */
const MIRROR_HOST = 'upos-sz-mirrorhw.bilivideo.com';

/**
 * 一份命中 `early-not-truncated` 的 playview 响应。
 *
 * 命中这条出口需要三件事同时成立：
 *   ① `timelength == duration * 1000` → `pgcPlayviewIsTruncated()` 判**不截断**；
 *   ② `quality` 已是 `accept_quality` 最高档 → 不值得为画质去补取；
 *   ③ 于是 `!truncated && curMaxId >= acceptMaxId` → 走到本出口。
 *
 * @param opts.url 候选地址（默认 PCDN）；传官方地址就是 (b) 那个方向
 * @param opts.pretty `true` → 带缩进与换行
 */
function playviewBody(opts: { url?: string; pretty?: boolean } = {}): string {
  const { url = PCDN_URL, pretty = false } = opts;
  const obj = {
    code: 0,
    data: {
      arc: { cid: CID },
      video_info: {
        quality: 116,
        timelength: 1_440_000,
        accept_quality: [80, 116],
        dash: {
          duration: 1440,
          video: [{ id: 116, height: 1080, base_url: url, backup_url: [url] }],
          audio: [],
        },
      },
    },
  };
  return JSON.stringify(obj, null, pretty ? 2 : 0);
}

interface BootOpts {
  /** 页面自己返回的 playview 响应原文 */
  pageBody: string;
  /** 是否下发「过滤开着 + 规则到齐」 */
  filterOn: boolean;
}

async function boot(opts: BootOpts): Promise<{
  /** 页面拿到的响应（可读文本） */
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
    if (String(url).includes('/ogv/player/playview')) {
      return Promise.resolve(
        new Response(opts.pageBody, {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      );
    }
    // 命中 `early-not-truncated` 时**不该**走到取流
    return Promise.reject(new Error('不该走到取流'));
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
    __ns: '__PLUMA__',
    type: 'cfg',
    token: 'test-token',
    enabled: true,
    // ⚠️ playview 换流是「改写响应」，初值 false 会拦住整条路
    rewriteGate: true,
  };
  if (opts.filterOn) {
    /**
     * 闸门三件套缺一不可（`pcdnFilterReady()` 的判据）：
     * 开关 + 判据规则 + 镜像/proxy 模板。
     */
    cfg.filterCandidates = true;
    cfg.pcdnRules = { labels: ['mcdn', 'pcdn', 'gotcha'], domains: ['mountaintoys.cn'] };
    cfg.pcdnRewriteRules = {
      mirrorHost: MIRROR_HOST,
      proxyHost: 'proxy-tf-all-ws.bilivideo.com',
      proxyPathPrefix: '/v1/resource/upgcxcode/',
    };
  }
  win.postMessage(cfg, '*');
  // jsdom 的 message 事件是异步排队的，`cfg` 要等一拍才生效
  await new Promise((r) => setTimeout(r, 10));

  return {
    pageFetch: (win as unknown as { fetch: (u: string, o?: unknown) => Promise<Response> }).fetch,
    sent,
  };
}

function probeOf(sent: Array<Record<string, unknown>>): Record<string, unknown> | undefined {
  const all = sent.filter((m) => m.type === 'pcdn-probe');
  return all[all.length - 1];
}

describe('early-not-truncated：条件重建（ADR 0044）', () => {
  it('★★ (a) 有 PCDN 候选 → 交付文本必须真的变了（过滤到达播放器）', async () => {
    /**
     * 这是「补一行 `filterDashOf(vi)` 是死代码」那条实测的可执行版本。
     *
     * 反例：把 `if (probe.ready === true) { … }` 整块注掉，或把返回语句改回
     * 无条件的 `return Promise.resolve(null)` → 交付文本会是原文，
     * 下面 `toBe(original)` 之外的三条断言全部变红。
     */
    const original = playviewBody({ url: PCDN_URL });
    const sb = await boot({ pageBody: original, filterOn: true });

    const text = await (await sb.pageFetch(PLAYVIEW, { credentials: 'include' })).text();

    // ① 确实重建了（否则过滤白跑）
    expect(text, '有候选被换掉时必须重序列化交付').not.toBe(original);
    // ② PCDN host 已不在（这才是"屏蔽生效"的字面证据）
    expect(text, '播放器拿到的文本里不该再有 PCDN host').not.toContain('mountaintoys');
    // ③ 换成了 `cfg` 下发的镜像
    expect(text, '候选 authority 应换成镜像 host').toContain(MIRROR_HOST);
    // ④ 探针同步（否则下一个人会以为过滤没跑）
    const probe = probeOf(sb.sent);
    expect(probe?.stage).toBe('early-not-truncated');
    expect(probe?.ready).toBe(true);
    expect(probe?.ran, 'probe.ran 必须同步置位').toBe(true);
    expect(probe?.rewritten).toBe(2); // base_url + backup_url
    expect(probe?.leftDash).toBe(0);
    // ⑤ 上报的流仍然照发（与过滤无关，不能被顺手删掉）
    expect(sb.sent.filter((m) => m.type === 'pgc-playview-stream')).toHaveLength(1);
  });

  it('★★ (b) 无 PCDN 候选 → 交付文本与原文**逐字节相同**（零重建）', async () => {
    /**
     * 这条最重要：真机那 8 次切集就是"本集压根没分配 PCDN"（`leftDash=0`），
     * 走的就是 `return null` 这条零重建老路。它保证本轮改动对**最常见的形状**
     * 是零行为变更 —— 一个字节都不重序列化、不碰 `rebuildResponse()`。
     *
     * 反例：把返回判据的 `earlyFilterStats.changed === true` 改成恒真
     * （即无条件 `JSON.stringify(body)`）→ 本条必红。
     *
     * ⚠️ **原文故意带缩进/换行**（`pretty: true`）。理由是本条第一版写成
     * 紧凑 JSON，结果"无条件重建"那个变异**照样全绿** —— 因为
     * `JSON.stringify(JSON.parse(x)) === x` 对紧凑输出恒成立，
     * `toBe(original)` 根本分不出一件事做没做。带格式的原文一旦被
     * 重新序列化就**必然改变字节**，这条断言才承重。
     * （这就是 AGENTS §1.5 说的"反向验证不红 = 等于没测"。）
     */
    const original = playviewBody({ url: OFFICIAL_URL, pretty: true });
    const sb = await boot({ pageBody: original, filterOn: true });

    const text = await (await sb.pageFetch(PLAYVIEW, { credentials: 'include' })).text();

    expect(text, '没有候选被改 → 必须原样交回原文，零重建').toBe(original);
    const probe = probeOf(sb.sent);
    expect(probe?.stage).toBe('early-not-truncated');
    // 闸门通、过滤跑了，只是一条都没改 —— 三件事实同时成立才叫"真看过"
    expect(probe?.ready).toBe(true);
    expect(probe?.ran, '跑了就是跑了，哪怕 0 条改动').toBe(true);
    expect(probe?.rewritten).toBe(0);
    // 上报的流照旧
    expect(sb.sent.filter((m) => m.type === 'pgc-playview-stream')).toHaveLength(1);
  });

  it('★ 闸门不通 → 原文一字不改（关开关必须真的不生效）', async () => {
    /**
     * 反例：把 `if (probe.ready === true)` 的判据拆掉（无条件过滤）→
     * 用户关了开关，候选照样被换 = 关开关不生效（ADR 0038 配套动作里
     * "开→关要清缓存"那条纪律存在的理由）。
     */
    const original = playviewBody({ url: PCDN_URL });
    const sb = await boot({ pageBody: original, filterOn: false });

    const text = await (await sb.pageFetch(PLAYVIEW, { credentials: 'include' })).text();

    expect(text, '闸门不通 → 原文一字不改').toBe(original);
    expect(text).toContain('mountaintoys');
    const probe = probeOf(sb.sent);
    expect(probe?.ready).toBe(false);
    expect(probe?.ran).toBe(false);
  });

  it('★ 上报的流里不含任何签名直链（凭据边界不变）', async () => {
    /**
     * 过滤改了 `vi`，而 `postPlayviewStream()` 就在它后面 —— 这条守的是
     * 「改了 vi 之后照样只报能力、不报地址」。`sanitizeForCapability()`
     * 是白名单脱敏，`base_url` 不在名单里，所以它必被剥掉。
     */
    const sb = await boot({ pageBody: playviewBody({ url: PCDN_URL }), filterOn: true });
    await (await sb.pageFetch(PLAYVIEW, { credentials: 'include' })).text();

    const stream = sb.sent.filter((m) => m.type === 'pgc-playview-stream')[0];
    const dump = JSON.stringify(stream);
    expect(dump).not.toContain('upsig');
    expect(dump).not.toContain('SECRET_SIG');
    expect(dump).not.toContain('mountaintoys');
    expect(dump).not.toContain(MIRROR_HOST);
    // 但能力字段必须在（否则这条上报就没用了）
    expect(dump).toContain('"height":1080');
  });
});
