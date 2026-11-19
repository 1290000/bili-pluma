// @vitest-environment jsdom

/**
 * 活动页 nano 接流的**结构性**测试（方案 B 第 3 步）。
 *
 * ## ⚠️ 这组测试证明不了什么
 *
 * `src/content/main-world.js` 是 MAIN world 裸 JS，由 `win.eval(SOURCE)` 直接跑真源码；
 * `check-page-gate.mjs` 只扫 .ts、`check-patch-scope.mjs` 只看写集——**main-world 是静态守卫
 * 盲区**。jsdom 里也没有真的 B站播放器、没有 DNR 换 Cookie、没有登录态 4K。
 *
 * 所以这里只钉住**结构性事实**：判据命中、setter 装上、createPlayer 被包、
 * config.requestConfig 被新建并挂上回调、返回体带 data 层、失败有降级出口。
 * "真的吃下 dash 流 / 4K 登录态 / SPA 换片不串场 / 无黑屏"只能真机验收，
 * 埋点字段见 `window.__PLUMA_FESTIVAL__`（报告里逐项列出）。
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { JSDOM } from 'jsdom';
import { afterEach, describe, expect, it, vi } from 'vitest';

const SOURCE = readFileSync(resolve(process.cwd(), 'src/content/main-world.js'), 'utf8');

const FESTIVAL_URL = 'https://www.bilibili.com/festival/COLMO2026?bvid=BV1ydeX65Edn';
const VIDEO_URL = 'https://www.bilibili.com/video/BV1xx411c7mD';
const PGC_URL = 'https://www.bilibili.com/bangumi/play/ss34412';

interface FetchCall {
  url: string;
  init: { credentials?: string } | undefined;
}

interface Sandbox {
  win: JSDOM['window'];
  page: Record<string, any>;
  sent: Array<Record<string, unknown>>;
  fetchCalls: FetchCall[];
  /** stubXhr=true 时，降级 XHR 的 open() 收到的 URL（验证降级路径的序列化） */
  xhrUrls: string[];
}

const openDoms: JSDOM[] = [];

afterEach(() => {
  for (const dom of openDoms) dom.window.close();
  openDoms.length = 0;
});

function okResponse(json: unknown, status = 200) {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(json),
    // 活动页回调现在用 r.text() 读正文（进度还原基于文本），替身两个都要给
    text: () => Promise.resolve(JSON.stringify(json)),
  });
}

/**
 * 必须在 `win.eval(SOURCE)` **之前**替换 fetch：主世界在脚本开头就把
 * `window.fetch` 存进 `nativeFetch`，晚一步我们的回调就会拿着被 hook 的版本。
 */
function bootAt(
  url: string,
  fetchImpl: (url: string, init?: { credentials?: string }) => Promise<any> = () =>
    okResponse({ code: 0, data: { dash: { video: [], audio: [] } } }),
  stubXhr = false,
): Sandbox {
  const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', {
    runScripts: 'outside-only',
    url,
    pretendToBeVisual: true,
  });
  openDoms.push(dom);
  const win = dom.window;
  const fetchCalls: FetchCall[] = [];
  const xhrUrls: string[] = [];

  (win as any).fetch = (u: string, init?: { credentials?: string }) => {
    fetchCalls.push({ url: u, init });
    return fetchImpl(u, init);
  };

  if (stubXhr) {
    // 只给"无原始回调时的兜底"那条用例用：先把原生 XHR 的 open/send 换成
    // 可控假实现，主世界随后仍会正常 hook 原型，但降级路径走的是它**之前**备份的
    // 那两份方法（见 main-world.js 的 nativeXhrOpen/nativeXhrSend）。
    const proto = (win as any).XMLHttpRequest.prototype;
    proto.open = function (method: string, url: string) {
      xhrUrls.push(url);
      this.__url = url;
      this.__method = method;
    };
    proto.send = function () {
      // jsdom 的 responseText / status 是只读 getter，直接赋值在严格模式下会丢
      Object.defineProperty(this, 'responseText', {
        value: JSON.stringify({ code: 0, data: { dash: { video: [] } } }),
        configurable: true,
      });
      Object.defineProperty(this, 'status', { value: 200, configurable: true });
      if (typeof this.onload === 'function') this.onload();
    };
  }

  const sent: Array<Record<string, unknown>> = [];
  win.addEventListener('message', (ev: MessageEvent) => {
    const d = ev.data as Record<string, unknown> | null;
    if (d && d.__ns === '__PLUMA__') sent.push(d);
  });

  win.eval(SOURCE);
  return { win, sent, fetchCalls, xhrUrls, page: win as unknown as Record<string, any> };
}

function flush(): Promise<void> {
  return new Promise((r) => setTimeout(r, 0));
}

async function ready(_sb: Sandbox): Promise<void> {
  await flush();
  await flush();
}

function sendCfg(
  sb: Sandbox,
  opts: {
    enabled?: boolean;
    rewriteGate?: boolean;
    filterCandidates?: boolean;
    pcdnRules?: { labels: string[]; domains: string[] };
    pcdnRewriteRules?: { mirrorHost: string; proxyHost: string; proxyPathPrefix: string };
  } = {},
): void {
  const enabled = opts.enabled ?? true;
  sb.win.postMessage(
    {
      __ns: '__PLUMA__',
      type: 'cfg',
      token: 'test-token',
      enabled,
      rewriteGate: opts.rewriteGate ?? enabled,
      filterCandidates: opts.filterCandidates ?? false,
      ...(opts.pcdnRules ? { pcdnRules: opts.pcdnRules } : {}),
      ...(opts.pcdnRewriteRules ? { pcdnRewriteRules: opts.pcdnRewriteRules } : {}),
    },
    '*',
  );
}

function traceOf(sb: Sandbox): Record<string, any> {
  return sb.page.__PLUMA_FESTIVAL__ as Record<string, any>;
}

/**
 * 取**取流请求**的唯一记录。
 *
 * 活动页回调现在会并行预取 `/x/player/wbi/v2`（主账号进度），所以 `fetchCalls`
 * 里可能同时有 v2 与 playurl 两条；这里只看 playurl。
 */
function onlyFetch(sb: Sandbox): FetchCall {
  const playurl = sb.fetchCalls.filter((c) => c.url.includes('/x/player/wbi/playurl'));
  expect(playurl).toHaveLength(1);
  return playurl[0]!;
}

interface FakeNano {
  createPlayer: ((config: any) => any) & { __plumaProbed?: boolean };
}

/** 模拟页面在 document_start 之后给 `window.nano` 赋值；返回装好的 nano。 */
function installNano(sb: Sandbox, player: any): FakeNano {
  const nano: FakeNano = {
    createPlayer() {
      return player;
    },
  };
  sb.page.nano = nano;
  return nano;
}

describe('IS_FESTIVAL 判据：只在活动页装钩子', () => {
  it('活动页有独立埋点；/video 与 /bangumi/play 都没有', () => {
    const festival = bootAt(FESTIVAL_URL);
    const video = bootAt(VIDEO_URL);
    const pgc = bootAt(PGC_URL);

    expect(traceOf(festival).isFestival).toBe(true);
    expect(video.page.__PLUMA_FESTIVAL__).toBeUndefined();
    expect(pgc.page.__PLUMA_FESTIVAL__).toBeUndefined();
    // 标准页的既有链路不能被这次改动打断
    expect(video.page.__PLUMA_MAIN__).toBe(true);
    expect(pgc.page.__PLUMA_PGC__).toBeDefined();
  });

  it('活动页不依赖 SSR __playinfo__：没有它 hook 也照装', async () => {
    const sb = bootAt(FESTIVAL_URL);
    await ready(sb);
    sendCfg(sb);
    await flush();

    expect(sb.page.__playinfo__).toBeUndefined();
    const nano = installNano(sb, { updateRequestConfig() {} });
    expect(nano.createPlayer.__plumaProbed).toBe(true);
  });
});

describe('nano setter：包住 createPlayer 并新建 requestConfig', () => {
  it('门控齐了 → createPlayer 被包、config.requestConfig 被新建并挂回调', async () => {
    const sb = bootAt(FESTIVAL_URL);
    await ready(sb);
    sendCfg(sb);
    await flush();

    const config: any = {
      // 探针 Q2 的 15 键里挑几个代表：没有 prefetch / requestConfig
      aid: 1,
      cid: 42141027046,
      bvid: 'BV1ydeX65Edn',
      element: {},
      auxiliary: {},
    };
    const player = { updateRequestConfig() {} };
    const nano = installNano(sb, player);

    const ret = nano.createPlayer(config);

    expect(ret).toBe(player); // 返回值透传，不影响播放器拿实例
    expect(config.requestConfig).toBeDefined();
    expect(typeof config.requestConfig.reqHttpPlayUrlInfo).toBe('function');
    const t = traceOf(sb);
    expect(t.nanoSets).toBe(1);
    expect(t.createCalls).toBe(1);
    expect(t.hookInstalled).toBe(true);
    expect(t.lastStage).toBe('hooked');
  });

  it('门控未知/关着也同步装代理（不再早退），且不碰页面自己的预取字段', async () => {
    const sb = bootAt(FESTIVAL_URL);
    await ready(sb);
    sendCfg(sb, { enabled: true, rewriteGate: false });
    await flush();

    const config: any = {
      cid: 42141027046,
      prefetch: { playUrl: 'native' },
      playUrl: 'native',
    };
    const nano = installNano(sb, { updateRequestConfig() {} });
    nano.createPlayer(config);

    // 门控没开也必须同步挂上代理：首波取流在 createPlayer 里就排好队
    expect(typeof config.requestConfig.reqHttpPlayUrlInfo).toBe('function');
    // fail-closed 在代理内部：等待期间不发请求；预取字段一个键都不动
    expect(config.prefetch).toEqual({ playUrl: 'native' });
    expect(config.playUrl).toBe('native');
    expect(traceOf(sb).hookInstalled).toBe(true);
    expect(traceOf(sb).lastStage).toBe('hooked');
  });

  it('门控齐了才清预取字段（防站点改版引入 prefetch 短路）', async () => {
    const sb = bootAt(FESTIVAL_URL);
    await ready(sb);
    sendCfg(sb);
    await flush();

    const config: any = {
      cid: 42141027046,
      prefetch: { playUrl: 'native' },
      playUrl: 'native',
    };
    installNano(sb, { updateRequestConfig() {} }).createPlayer(config);

    expect(config.prefetch).toBeUndefined();
    expect(config.playUrl).toBeUndefined();
    expect(typeof config.requestConfig.reqHttpPlayUrlInfo).toBe('function');
  });

  it('PGC 页的 createPlayer 观测仍是纯透传（没被活动页分支污染）', async () => {
    const sb = bootAt(PGC_URL);
    await ready(sb);
    const config = { marker: 42 };
    const nano = installNano(sb, 'fake-player');

    const ret = nano.createPlayer(config);

    expect(ret).toBe('fake-player');
    expect(config).toEqual({ marker: 42 }); // 参数一个字节都没动
    expect(sb.page.__PLUMA_PGC__.createPlayerCalls).toBe(1);
    expect((config as any).requestConfig).toBeUndefined();
  });
});

/** 装好 nano、过一遍 createPlayer，把挂上的回调交出来。 */
async function hookedCallback(
  sb: Sandbox,
  config: any,
  player: any = { updateRequestConfig() {} },
): Promise<{ cb: (params: any, config?: any) => Promise<any>; nano: FakeNano }> {
  const nano = installNano(sb, player);
  nano.createPlayer(config);
  const cb = config.requestConfig.reqHttpPlayUrlInfo as (params: any, config?: any) => Promise<any>;
  return { cb, nano };
}

describe('回调返回体：必须带 data 层（探针 Q4 的形状约束）', () => {
  it('用播放器给的含签 params 取流，返回 {data, headers, status}', async () => {
    const payload = {
      code: 0,
      data: {
        quality: 120,
        dash: { video: [{ id: 120, height: 2160, base_url: 'https://upos.example/v.m4s' }] },
      },
    };
    const sb = bootAt(FESTIVAL_URL, () => okResponse(payload));
    await ready(sb);
    sendCfg(sb);
    await flush();

    const config: any = { cid: 42141027046, bvid: 'BV1ydeX65Edn' };
    const { cb } = await hookedCallback(sb, config);
    const params = {
      avid: 1,
      bvid: 'BV1ydeX65Edn',
      cid: 42141027046,
      qn: 120,
      w_rid: 'signed',
      wts: '123456',
    };
    const out = await cb(params, config);

    expect(out).toEqual({ data: payload, headers: {}, status: 200 });
    const call = onlyFetch(sb);
    expect(call.url).toContain('/x/player/wbi/playurl?');
    expect(call.url).toContain('w_rid=signed');
    expect(call.init).toEqual({ credentials: 'include' });
    expect(traceOf(sb).cbHits).toBe(1);
    expect(traceOf(sb).lastCid).toBe('42141027046');
    expect(traceOf(sb).lastStatus).toBe(200);
  });

  it('SSR cid 滞后时只记 mismatch，不拿它覆盖播放器 params（防串场）', async () => {
    const sb = bootAt(FESTIVAL_URL, () => okResponse({ code: 0, data: { dash: { video: [] } } }));
    await ready(sb);
    sb.page.__INITIAL_STATE__ = { videoInfo: { bvid: 'BV1ydeX65Edn', cid: 111 } };
    sendCfg(sb);
    await flush();

    const config: any = { cid: 111 };
    const { cb } = await hookedCallback(sb, config);
    await cb({ cid: 999, bvid: 'BV1eoZ7BnEGy', qn: 120 }, config);

    expect(onlyFetch(sb).url).toContain('cid=999');
    expect(traceOf(sb).cidMismatch).toBe(1);
    expect(traceOf(sb).lastCid).toBe('999');
  });

  it('回调里接了 ADR 0039 的候选改写（只换 authority）', async () => {
    const payload = {
      code: 0,
      data: {
        dash: {
          video: [
            {
              id: 120,
              height: 2160,
              base_url: 'https://xy116.mcdn.example.com/edge/v.m4s',
              backup_url: [],
            },
          ],
        },
      },
    };
    const sb = bootAt(FESTIVAL_URL, () => okResponse(payload));
    await ready(sb);
    sendCfg(sb, {
      filterCandidates: true,
      pcdnRules: { labels: ['mcdn'], domains: [] },
      pcdnRewriteRules: {
        mirrorHost: 'mirror.example',
        proxyHost: 'proxy.example',
        proxyPathPrefix: '/proxy/',
      },
    });
    await flush();

    const config: any = { cid: 42141027046 };
    const { cb } = await hookedCallback(sb, config);
    const out = await cb({ cid: 42141027046, qn: 120 }, config);
    await flush(); // safePost 也是 postMessage，jsdom 里异步派发

    expect(out.data.data.dash.video).toHaveLength(1); // 不增删候选
    expect(out.data.data.dash.video[0].base_url).toContain('mirror.example');
    expect(out.data.data.dash.video[0].base_url).toContain('/edge/v.m4s');
    expect(traceOf(sb).rewritten).toBe(1);
    expect(sb.sent.some((m) => m.type === 'pcdn-filter-stats' && m.where === 'festival')).toBe(
      true,
    );
  });

  it('响应格式不对 → 交给原始回调，不让流断在没有出口的地方', async () => {
    const sb = bootAt(FESTIVAL_URL, () => okResponse({ code: -1, message: 'bad' }));
    await ready(sb);
    sendCfg(sb);
    await flush();

    const original = () => Promise.resolve('from-page-callback');
    const config: any = {
      cid: 42141027046,
      requestConfig: { reqHttpPlayUrlInfo: original },
    };
    const { cb } = await hookedCallback(sb, config);

    await expect(cb({ cid: 42141027046 }, config)).resolves.toBe('from-page-callback');
    expect(traceOf(sb).fallbacks).toBe(1);
    expect(traceOf(sb).errors).toBeGreaterThanOrEqual(1);
  });

  it('没有原始回调时 fetch 失败 → 原生 XHR 兜底，仍返回带 data 层', async () => {
    const sb = bootAt(FESTIVAL_URL, () => Promise.reject(new Error('offline')), true);
    await ready(sb);
    sendCfg(sb);
    await flush();

    const config: any = { cid: 42141027046 };
    const { cb } = await hookedCallback(sb, config);
    const out = await cb({ cid: 42141027046, qn: 120 }, config);

    expect(out).toEqual({
      data: { code: 0, data: { dash: { video: [] } } },
      headers: {},
      status: 200,
    });
    expect(traceOf(sb).fallbacks).toBe(1);
  });

  it('门控在回调时刻已关闭 → 不再发新请求，走降级', async () => {
    const sb = bootAt(FESTIVAL_URL, () => okResponse({ code: 0, data: {} }));
    await ready(sb);
    sendCfg(sb);
    await flush();

    const config: any = {
      cid: 42141027046,
      requestConfig: { reqHttpPlayUrlInfo: () => Promise.resolve('orig') },
    };
    const { cb } = await hookedCallback(sb, config);
    sendCfg(sb, { enabled: false, rewriteGate: false });
    await flush();

    await expect(cb({ cid: 42141027046 }, config)).resolves.toBe('orig');
    expect(traceOf(sb).lastStage).toBe('skip-gate-at-cb');
    // 前面那次注入时的 fetch 不算；热关闭后 cb 没有再发请求
    expect(sb.fetchCalls).toHaveLength(0);
  });
});

describe('SPA 换片：createPlayer 不再调，靠 updateRequestConfig 重挂', () => {
  it('bvid 变化 → 重挂一枚新回调，params.cid 原样透传', async () => {
    const sb = bootAt(FESTIVAL_URL, () => okResponse({ code: 0, data: { dash: { video: [] } } }));
    await ready(sb);
    sendCfg(sb);
    await flush();

    const config: any = { cid: 42141027046, bvid: 'BV1ydeX65Edn' };
    const remounts: any[] = [];
    const player = {
      updateRequestConfig(patch: any) {
        remounts.push(patch);
      },
    };
    const { cb: firstCb } = await hookedCallback(sb, config, player);

    // 活动页 SPA 只换 query，不发 popstate 也可能；这里用 popstate 走快路径
    sb.win.history.replaceState({}, '', '/festival/COLMO2026?bvid=BV1eoZ7BnEGy');
    sb.win.dispatchEvent(new sb.win.PopStateEvent('popstate'));
    await flush();

    expect(remounts).toHaveLength(1);
    const newCb = remounts[0].reqHttpPlayUrlInfo as (p: any, c?: any) => Promise<any>;
    expect(typeof newCb).toBe('function');
    expect(newCb).not.toBe(firstCb); // 新函数身份：真机靠它区分新旧回调
    // 同步写回 config 是刻意的：configStore 与 updateRequestConfig 两路都指向同一枚新回调
    expect(config.requestConfig.reqHttpPlayUrlInfo).toBe(newCb);
    await newCb({ cid: 36059286363, bvid: 'BV1eoZ7BnEGy', qn: 120 }, config);

    expect(onlyFetch(sb).url).toContain('cid=36059286363');
    expect(traceOf(sb).spaSwaps).toBe(1);
    expect(traceOf(sb).remounts).toBe(1);
    expect(traceOf(sb).lastCid).toBe('36059286363');
  });

  it('重挂抛错（原生未注入页面）被吞掉，不打断播放', async () => {
    const sb = bootAt(FESTIVAL_URL);
    await ready(sb);
    sendCfg(sb);
    await flush();

    const config: any = { cid: 42141027046 };
    const player = {
      updateRequestConfig() {
        throw new TypeError('Cannot convert undefined or null to object');
      },
    };
    await hookedCallback(sb, config, player);

    sb.win.history.replaceState({}, '', '/festival/COLMO2026?bvid=BV1eoZ7BnEGy');
    expect(() => sb.win.dispatchEvent(new sb.win.PopStateEvent('popstate'))).not.toThrow();
    expect(traceOf(sb).spaSwaps).toBe(1);
    expect(traceOf(sb).remounts).toBe(0);
    expect(traceOf(sb).lastSkip).toContain('updateRequestConfig');
  });
});

/**
 * 首波接管：`createPlayer` 返回前同步注入门控等待代理（REPORT-gate-window.md）。
 *
 * 旧判断"补挂回调能抢首波"已被真机推翻——首波取流在 `createPlayer` 里就排好队，
 * 晚到的 `updateRequestConfig` 只影响后续 reload。这里钉住结构性事实：代理同步装上、
 * 门控未知时等待有上限、确定关闭立刻交还原生、绝不 reload、取流原文回传 ISOLATED。
 * "首波 initiator 是否 fetch / 起播耗时 / 进度"仍只能真机验。
 */
describe('首波接管：createPlayer 同步代理 + 门控等待', () => {
  interface LateSetup {
    config: any;
    reloads: number[];
    patches: Array<{ reqHttpPlayUrlInfo?: unknown }>;
  }

  /** 门控**未开**就 createPlayer；可选给一个"页面原生回调"用于验证降级交还。 */
  function lateCreatePlayer(sb: Sandbox, orig?: () => Promise<any>): LateSetup {
    const config: any = { cid: 42141027046, bvid: 'BV1ydeX65Edn' };
    if (orig) config.requestConfig = { reqHttpPlayUrlInfo: orig };
    const reloads: number[] = [];
    const patches: Array<{ reqHttpPlayUrlInfo?: unknown }> = [];
    const player = {
      updateRequestConfig(patch: { reqHttpPlayUrlInfo?: unknown }) {
        patches.push(patch);
      },
      reload() {
        reloads.push(1); // 只要被调用就记下来：本组用例断言它永不发生
      },
    };
    installNano(sb, player).createPlayer(config); // 此时还没 sendCfg
    return { config, reloads, patches };
  }

  function rawPosts(sb: Sandbox): Array<Record<string, any>> {
    return sb.sent.filter((m) => m.type === 'playurl-raw');
  }

  it('门控未开就 createPlayer → 代理已同步挂上（不是空 requestConfig）', async () => {
    const sb = bootAt(FESTIVAL_URL);
    await ready(sb);
    const s = lateCreatePlayer(sb);

    // 关键：还没收到任何 cfg，requestConfig 里就已经是我们的函数
    expect(typeof s.config.requestConfig.reqHttpPlayUrlInfo).toBe('function');
    const t = traceOf(sb);
    expect(t.hookInstalled).toBe(true);
    expect(t.createCalls).toBe(1);
    expect(typeof t.tCreate).toBe('number');
    expect(t.tCreate).toBeGreaterThanOrEqual(0);
  });

  it('门控随后打开 → 代理等到后走 fetch，firstWave=ours，不 reload', async () => {
    const sb = bootAt(FESTIVAL_URL, () =>
      okResponse({ code: 0, data: { dash: { video: [], audio: [] } } }),
    );
    await ready(sb);
    const s = lateCreatePlayer(sb);
    const cb = s.config.requestConfig.reqHttpPlayUrlInfo as (p: any, c?: any) => Promise<any>;

    // 播放器在门控前调用代理：它只能等，不能发请求（fail-closed）
    const pending = cb({ avid: 1, cid: 42141027046, qn: 120 }, s.config);
    expect(sb.fetchCalls).toHaveLength(0);

    sendCfg(sb); // cfg + page/activate 回包到齐 → 放行等待者
    const out = await pending;
    await flush();

    expect(out.data.code).toBe(0);
    expect(s.reloads).toHaveLength(0);
    const t = traceOf(sb);
    expect(t.firstWave).toBe('ours');
    expect(t.firstWaveSkipped).toBe(0);
    expect(t.gateTimeouts).toBe(0);
    expect(t.tFirstCb).toBeGreaterThanOrEqual(0);
    expect(t.tGate).toBeGreaterThanOrEqual(0);
    expect(t.gateWaitedMs).toBeGreaterThanOrEqual(0);
    expect(t.remounts).toBe(0); // 代理就是首波，不需要补挂
    expect(s.patches).toHaveLength(0);
  });

  it('重复 cfg / SPA 换片 → 不重复等待、不 reload', async () => {
    const sb = bootAt(FESTIVAL_URL);
    await ready(sb);
    const s = lateCreatePlayer(sb);
    sendCfg(sb);
    await flush();

    sendCfg(sb); // 再来一条 cfg
    await flush();
    sb.win.history.replaceState({}, '', '/festival/COLMO2026?bvid=BV1eoZ7BnEGy');
    sb.win.dispatchEvent(new sb.win.PopStateEvent('popstate'));
    await flush();

    expect(s.reloads).toHaveLength(0);
    expect(traceOf(sb).gateTimeouts).toBe(0);
    expect(traceOf(sb).firstWaveSkipped).toBe(0);
    expect(traceOf(sb).spaSwaps).toBe(1);
    expect(traceOf(sb).remounts).toBe(1); // 只有 SPA 那次重挂
  });

  it('首波已被我们接管 → 后续 cfg 不误伤，不 reload', async () => {
    const sb = bootAt(FESTIVAL_URL, () =>
      okResponse({ code: 0, data: { dash: { video: [], audio: [] } } }),
    );
    await ready(sb);
    sendCfg(sb); // 门控先到
    await flush();

    const config: any = { cid: 42141027046, bvid: 'BV1ydeX65Edn' };
    const reloads: number[] = [];
    const player = {
      updateRequestConfig() {},
      reload() {
        reloads.push(1);
      },
    };
    installNano(sb, player).createPlayer(config); // 代理同步装上
    const cb = config.requestConfig.reqHttpPlayUrlInfo as (p: any, c?: any) => Promise<any>;
    await cb({ cid: 42141027046, qn: 120 }, config); // 首波 fetch
    expect(traceOf(sb).firstWave).toBe('ours');

    sendCfg(sb); // 后到的 cfg 不该误伤首波 A
    await flush();

    expect(reloads).toHaveLength(0);
    expect(traceOf(sb).firstWaveSkipped).toBe(0);
    expect(traceOf(sb).remounts).toBe(0);
    expect(traceOf(sb).firstWave).toBe('ours');
  });

  it('cfgEnabled === false（确定关着）→ 立即交还原生，不进等待', async () => {
    const sb = bootAt(FESTIVAL_URL);
    await ready(sb);
    const s = lateCreatePlayer(sb, () => Promise.resolve('orig'));
    sendCfg(sb, { enabled: false, rewriteGate: false });
    await flush();

    vi.useFakeTimers();
    try {
      const cb = s.config.requestConfig.reqHttpPlayUrlInfo as (p: any, c?: any) => Promise<any>;
      const pending = cb({ cid: 42141027046 }, s.config);
      // 2026-11-21 起确定性关闭也会 festivalPost('firstWave','native')：
      // jsdom 的 postMessage 在 fake timers 下占 1 个 0-delay 任务，门控等待（300ms）任务没有。
      // gateWaitedMs===0 + promise 未推进 timer 就 resolve 才是"没进等待"的真判据。
      expect(vi.getTimerCount()).toBeLessThanOrEqual(1);
      await expect(pending).resolves.toBe('orig');

      const t = traceOf(sb);
      expect(t.gateTimeouts).toBe(0);
      expect(t.gateWaitedMs).toBe(0);
      expect(t.firstWaveSkipped).toBe(1);
      expect(t.firstWave).toBe('native');
      expect(t.lastStage).toBe('skip-gate-at-cb');
      expect(s.reloads).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('门控一直不开（超时）→ 交还原生，gateTimeouts / firstWaveSkipped 各 +1', async () => {
    const sb = bootAt(FESTIVAL_URL);
    await ready(sb);
    const s = lateCreatePlayer(sb, () => Promise.resolve('orig'));

    vi.useFakeTimers();
    try {
      const cb = s.config.requestConfig.reqHttpPlayUrlInfo as (p: any, c?: any) => Promise<any>;
      const pending = cb({ cid: 42141027046 }, s.config);
      expect(vi.getTimerCount()).toBe(1); // 确实在等门控
      await vi.advanceTimersByTimeAsync(300);
      await expect(pending).resolves.toBe('orig');

      const t = traceOf(sb);
      expect(t.gateTimeouts).toBe(1);
      expect(t.gateWaitedMs).toBeGreaterThanOrEqual(0);
      expect(t.firstWaveSkipped).toBe(1);
      expect(t.firstWave).toBe('native');
      expect(t.lastStage).toBe('gate-timeout');
      expect(s.reloads).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('成功取流 → 上报未改写的 playurl-raw（必须在 filterDashOf 之前）', async () => {
    const payload = {
      code: 0,
      data: {
        dash: {
          video: [
            {
              id: 120,
              height: 2160,
              base_url: 'https://xy116.mcdn.example.com/edge/v.m4s',
              backup_url: [],
            },
          ],
        },
      },
    };
    const sb = bootAt(FESTIVAL_URL, () => okResponse(payload));
    await ready(sb);
    const s = lateCreatePlayer(sb);
    sendCfg(sb, {
      filterCandidates: true,
      pcdnRules: { labels: ['mcdn'], domains: [] },
      pcdnRewriteRules: {
        mirrorHost: 'mirror.example',
        proxyHost: 'proxy.example',
        proxyPathPrefix: '/proxy/',
      },
    });
    await flush();
    expect(s.reloads).toHaveLength(0);

    const cb = s.config.requestConfig.reqHttpPlayUrlInfo as (p: any, c?: any) => Promise<any>;
    const out = await cb({ avid: 1, cid: 42141027046, qn: 120 }, s.config);
    await flush();

    // 播放器拿到的是换过 authority 的版本
    expect(out.data.data.dash.video[0].base_url).toContain('mirror.example');
    // ISOLATED 侧拿到的是脱敏视图：签名直链一个都不广播，但能力字段原样保留
    //（2026-11-21；旧断言检查 posted base_url 含 mcdn，那是被修复的既有暴露面）。
    const posts = rawPosts(sb);
    expect(posts).toHaveLength(1);
    expect(JSON.stringify(posts[0]!.json)).not.toMatch(/https?:\/\//);
    expect(posts[0]!.json.data.dash.video[0].base_url).toBeUndefined();
    expect(posts[0]!.json.data.dash.video[0].height).toBe(2160);
    expect(posts[0]!.json.data.dash.video[0].id).toBe(120);
    expect(posts[0]!.token).toBe('test-token');
    expect(traceOf(sb).firstWave).toBe('ours');
  });

  it('SPA 换片后 playurl-raw 必须再发一次（按 cid 放行，不用布尔）', async () => {
    const sb = bootAt(FESTIVAL_URL, () =>
      okResponse({ code: 0, data: { dash: { video: [], audio: [] } } }),
    );
    await ready(sb);
    const s = lateCreatePlayer(sb);
    sendCfg(sb);
    await flush();

    const cb1 = s.config.requestConfig.reqHttpPlayUrlInfo as (p: any, c?: any) => Promise<any>;
    await cb1({ avid: 1, cid: 42141027046, qn: 120 }, s.config);
    await flush();
    expect(rawPosts(sb)).toHaveLength(1);

    // 同一 cid 的重试不重复上报
    await cb1({ avid: 1, cid: 42141027046, qn: 120 }, s.config);
    await flush();
    expect(rawPosts(sb)).toHaveLength(1);

    // SPA 换片 → cid 变 → 必须再发一次，否则画质卡停在上一片
    sb.win.history.replaceState({}, '', '/festival/COLMO2026?bvid=BV1eoZ7BnEGy');
    sb.win.dispatchEvent(new sb.win.PopStateEvent('popstate'));
    await flush();
    const cb2 = s.config.requestConfig.reqHttpPlayUrlInfo as (p: any, c?: any) => Promise<any>;
    expect(cb2).not.toBe(cb1);
    await cb2({ avid: 1, cid: 36059286363, qn: 120 }, s.config);
    await flush();

    expect(rawPosts(sb)).toHaveLength(2);
    expect(rawPosts(sb)[1]!.json.data.dash).toBeDefined();
  });
});

/**
 * 34a8286 真机回归：开关一开就 -400 黑屏，关掉则播放器原生 XHR 正常出流。
 *
 * 这一组钉住的是**序列化契约**（不是播放结果，那只能真机验）：
 * 播放器交给回调的 params 里混着对象/数组（B站 的 `dm_img_list` / `dm_img_inter`
 * 设备指纹），旧 `new URLSearchParams(params).toString()` 会把它们变成
 * `[object Object]` / 空串。这里确认输出与播放器原生一致，且埋点不泄密。
 */
describe('playurl query 序列化与 -400 埋点（34a8286 回归修复）', () => {
  const SESSION = '0123456789abcdef0123456789abcdef';
  const W_RID = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
  const IMG_STR = 'SECRET_DM_IMG_STR_BASE64';
  const COVER_STR = 'SECRET_DM_COVER_IMG_STR_BASE64';
  const WTS = '1732000000';

  /** 覆盖真机 Network 抓到的全部复杂类型：数组、嵌套对象、布尔、数字、null、undefined。 */
  function richParams(): Record<string, any> {
    return {
      avid: 1,
      bvid: 'BV1ydeX65Edn',
      cid: 42141027046,
      qn: 120,
      fnval: 4048,
      fourk: 1,
      session: SESSION,
      w_rid: W_RID,
      wts: WTS,
      dm_img_list: [],
      dm_img_str: IMG_STR,
      dm_cover_img_str: COVER_STR,
      dm_img_inter: {
        ds: [{ t: 0, c: 'abc' }],
        wh: [307, 614, 307],
        of: [307, 614, 307],
      },
      is_main_page: true,
      nil: null,
      undef: undefined,
    };
  }

  function expectedKeys(): string[] {
    const p = richParams();
    return Object.keys(p).filter((k) => p[k] !== null && p[k] !== undefined);
  }

  it('对象/数组 → JSON 串，无 [object Object]；签名参数与顺序原样透传', async () => {
    const sb = bootAt(FESTIVAL_URL, () =>
      okResponse({ code: 0, message: 'ok', data: { dash: { video: [] } } }),
    );
    await ready(sb);
    sendCfg(sb);
    await flush();

    const config: any = { cid: 42141027046, bvid: 'BV1ydeX65Edn' };
    const { cb } = await hookedCallback(sb, config);
    await cb(richParams(), config);

    const call = onlyFetch(sb);
    const sp = new URL(call.url).searchParams;
    expect(sp.get('dm_img_list')).toBe('[]');
    expect(sp.get('dm_img_inter')).toBe(JSON.stringify(richParams().dm_img_inter));
    expect(sp.get('w_rid')).toBe(W_RID);
    expect(sp.get('wts')).toBe(WTS);
    expect(sp.get('session')).toBe(SESSION);
    expect(sp.get('fourk')).toBe('1');
    expect(sp.get('is_main_page')).toBe('true');
    // null / undefined 与探针一致：跳过，不留 `nil=null`
    expect(sp.has('nil')).toBe(false);
    expect(sp.has('undef')).toBe(false);
    // 顺序不能被重排（签名是按参数算的）
    expect([...sp.keys()]).toEqual(expectedKeys());
    expect(call.url).not.toContain('[object Object]');
    expect(call.url).not.toContain('%5Bobject%20Object%5D');
  });

  it('埋点 paramTypes / lastQuery 脱敏正确（不含真实 session / w_rid 值）', async () => {
    const sb = bootAt(FESTIVAL_URL, () =>
      okResponse({ code: 0, message: 'ok', data: { dash: { video: [] } } }),
    );
    await ready(sb);
    sendCfg(sb);
    await flush();

    const config: any = { cid: 42141027046 };
    const { cb } = await hookedCallback(sb, config);
    await cb(richParams(), config);

    const t = traceOf(sb);
    expect(t.paramTypes).toMatchObject({
      cid: 'number',
      bvid: 'string',
      session: 'string',
      w_rid: 'string',
      dm_img_list: 'array',
      dm_img_inter: 'object',
      is_main_page: 'boolean',
    });
    expect(t.paramTypes.nil).toBeUndefined();
    expect(t.paramTypes.undef).toBeUndefined();

    // 只留键与长度；四个敏感键的值一个字节都不能出现在埋点里
    expect(t.lastQuery).toContain(`w_rid=<redacted:${W_RID.length}>`);
    expect(t.lastQuery).toContain(`session=<redacted:${SESSION.length}>`);
    expect(t.lastQuery).toContain(`dm_img_str=<redacted:${IMG_STR.length}>`);
    expect(t.lastQuery).toContain(`dm_cover_img_str=<redacted:${COVER_STR.length}>`);
    // 非敏感值保留原文，才能肉眼看出有没有 [object Object]
    expect(t.lastQuery).toContain('dm_img_list=[]');
    expect(t.lastQuery).toContain('dm_img_inter={"ds":');
    expect(t.lastQuery).not.toContain(SESSION);
    expect(t.lastQuery).not.toContain(W_RID);
    expect(t.lastQuery).not.toContain(IMG_STR);
    expect(t.lastQuery).not.toContain(COVER_STR);
    expect(t.lastQuery).not.toContain('[object Object]');

    expect(t.lastRespCode).toBe(0);
    expect(t.lastRespMsg).toBe('ok');
  });

  it('响应 code=-400 时埋点记下业务码与 message', async () => {
    const sb = bootAt(FESTIVAL_URL, () =>
      okResponse({ code: -400, message: 'risk control reject', traceId: 'tid-123' }),
    );
    await ready(sb);
    sendCfg(sb);
    await flush();

    const config: any = {
      cid: 42141027046,
      requestConfig: { reqHttpPlayUrlInfo: () => Promise.resolve('orig') },
    };
    const { cb } = await hookedCallback(sb, config);
    await expect(cb({ cid: 42141027046 }, config)).resolves.toBe('orig');

    expect(traceOf(sb).lastRespCode).toBe(-400);
    expect(traceOf(sb).lastRespMsg).toBe('risk control reject');
    expect(traceOf(sb).fallbacks).toBe(1);
  });

  it('降级 XHR 路径共用同一套序列化（不保留第二份 String(v) 拼串）', async () => {
    const sb = bootAt(FESTIVAL_URL, () => Promise.reject(new Error('offline')), true);
    await ready(sb);
    sendCfg(sb);
    await flush();

    const config: any = { cid: 42141027046 };
    const { cb } = await hookedCallback(sb, config);
    await cb(richParams(), config);

    expect(sb.xhrUrls).toHaveLength(1);
    const fallbackUrl = sb.xhrUrls[0]!;
    const sp = new URL(fallbackUrl).searchParams;
    expect(sp.get('dm_img_list')).toBe('[]');
    expect(sp.get('dm_img_inter')).toBe(JSON.stringify(richParams().dm_img_inter));
    expect(sp.get('w_rid')).toBe(W_RID);
    expect(fallbackUrl).not.toContain('[object Object]');
  });
});

/**
 * 活动页的观看进度还原（ADR 0017）。
 *
 * 活动页没有 XHR 观察钩子，`patchPlayurlXhrProgress()` 这条还原在这里不存在，
 * 所以回调必须自己补：playurl 走 DNR 换 Cookie，返回的是**播放账号**的
 * `last_play_time=0`；主账号进度要从 `/x/player/wbi/v2` 并行取回并写进响应。
 */
describe('活动页进度还原（ADR 0017）', () => {
  const CID = 42141027046;

  function playurlBody() {
    return {
      code: 0,
      data: {
        last_play_time: 0,
        last_play_cid: 0,
        dash: { video: [], audio: [] },
      },
    };
  }

  /** v2 返回主账号进度，playurl 返回播放账号的 body。 */
  function progressAwareFetch(primary: unknown) {
    return (url: string) => {
      if (url.includes('/x/player/wbi/v2')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve(primary),
          text: () => Promise.resolve(JSON.stringify(primary)),
        });
      }
      return okResponse(playurlBody());
    };
  }

  async function bootHooked(sb: Sandbox) {
    sendCfg(sb); // 门控先到，代理直接取流
    await flush();
    const config: any = { cid: CID, bvid: 'BV1ydeX65Edn' };
    installNano(sb, { updateRequestConfig() {} }).createPlayer(config);
    const cb = config.requestConfig.reqHttpPlayUrlInfo as (p: any, c?: any) => Promise<any>;
    return { config, cb };
  }

  it('播放账号 0 / 主账号 15000 → 播放器拿到 15000，progressRestored=1', async () => {
    const primary = { code: 0, data: { last_play_time: 15000, last_play_cid: CID } };
    const sb = bootAt(FESTIVAL_URL, progressAwareFetch(primary));
    await ready(sb);
    const { config, cb } = await bootHooked(sb);

    const out = await cb({ avid: 1, cid: CID, qn: 120 }, config);

    expect(out.data.data.last_play_time).toBe(15000);
    expect(out.data.data.last_play_cid).toBe(CID);
    const t = traceOf(sb);
    expect(t.progressRestored).toBe(1);
    expect(t.progressMisses).toBe(0);
    expect(t.progressWaitedMs).toBeGreaterThanOrEqual(0);

    await flush(); // playurl-raw 是 postMessage，jsdom 里异步派发
    // playurl-raw 仍然是**进度还原前**的播放账号原文
    const raw = sb.sent.filter((m) => m.type === 'playurl-raw') as Array<Record<string, any>>;
    expect(raw).toHaveLength(1);
    expect(raw[0]!.json.data.last_play_time).toBe(0);
  });

  it('同一 cid 第二次取流（切画质）→ 不再还原，不把旧进度拽回来', async () => {
    const primary = { code: 0, data: { last_play_time: 15000, last_play_cid: CID } };
    const sb = bootAt(FESTIVAL_URL, progressAwareFetch(primary));
    await ready(sb);
    const { config, cb } = await bootHooked(sb);

    const first = await cb({ avid: 1, cid: CID, qn: 120 }, config);
    expect(first.data.data.last_play_time).toBe(15000);

    // 模拟切画质：服务端仍是播放账号的 0；这次**不许**再写回 15000
    const second = await cb({ avid: 1, cid: CID, qn: 80 }, config);
    expect(second.data.data.last_play_time).toBe(0);
    expect(second.data.data.last_play_time).not.toBe(15000);

    const t = traceOf(sb);
    expect(t.progressRestored).toBe(1); // 只还原一次
    expect(t.progressMisses).toBe(1); // 第二次因"已用掉"跳过
  });

  it('主账号进度取不到 → 原样返回，取流不失败，progressMisses=1', async () => {
    const sb = bootAt(FESTIVAL_URL, (url) => {
      if (url.includes('/x/player/wbi/v2')) return Promise.reject(new Error('offline'));
      return okResponse(playurlBody());
    });
    await ready(sb);
    const { config, cb } = await bootHooked(sb);

    const out = await cb({ avid: 1, cid: CID, qn: 120 }, config);

    expect(out.data.code).toBe(0); // 取流本身没有失败
    expect(out.data.data.last_play_time).toBe(0); // 原样
    const t = traceOf(sb);
    expect(t.progressRestored).toBe(0);
    expect(t.progressMisses).toBe(1);
    expect(t.errors).toBe(0); // 进度失败不是取流错误
  });

  it('主账号进度超时 → 原样返回，取流不失败', async () => {
    const sb = bootAt(FESTIVAL_URL, (url) => {
      if (url.includes('/x/player/wbi/v2')) return new Promise(() => {}); // 永不作答
      return okResponse(playurlBody());
    });
    await ready(sb);
    const { config, cb } = await bootHooked(sb);

    vi.useFakeTimers();
    try {
      const pending = cb({ avid: 1, cid: CID, qn: 120 }, config);
      await vi.advanceTimersByTimeAsync(500); // FESTIVAL_PROGRESS_WAIT_MS
      const out = await pending;

      expect(out.data.code).toBe(0); // 超时不影响取流
      expect(out.data.data.last_play_time).toBe(0);
      expect(traceOf(sb).progressRestored).toBe(0);
      expect(traceOf(sb).progressMisses).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

/**
 * 活动页的「扩展介入」上报（2026-11-19 补，`reportExtPatch()` 的第 4 条路径）。
 *
 * ## 为什么这条必须有
 *
 * `reportExtPatch()` 的调用点清单此前只覆盖 ① XHR 改写 playurl、
 * ② `pgcPatchPlayinfo()` 注入、③ `playview` 换流。活动页走的是 nano 回调里
 * 自己的 `nativeFetch` —— ① 那条路在活动页**不存在**（活动页没有 XHR 观察钩子），
 * 所以时间轴上「扩展介入」在活动页永远是空的：扩展明明接管了整份取流，
 * 界面却说它没动手。这与 PGC 换集（③ 补之前）是同一个漏洞形态。
 *
 * ## 为什么不能靠 ISOLATED 侧的 `recordPlayurl()` 兜
 *
 * 它在 `streamingProxied` 为真时也会补一条，但 ① 它要求 `page/activate` 回包
 *（~400ms）已经置真，首波取流常在窗内；② 它取的是 `startTime`（请求发出那一刻），
 * 而"我们真的改过响应"发生在**响应回来之后**。主世界是唯一知道答案的一方。
 */
describe('活动页上报「扩展介入」（reportExtPatch 第 4 条路径）', () => {
  const CID = 42141027046;

  function playurlBody() {
    return {
      code: 0,
      data: { last_play_time: 0, last_play_cid: 0, dash: { video: [], audio: [] } },
    };
  }

  /** v2 返回主账号进度，playurl 返回播放账号的 body（独立造一份，不复用上面的 describe） */
  function fetchWith(primary: unknown) {
    return (url: string) => {
      if (url.includes('/x/player/wbi/v2')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve(primary),
          text: () => Promise.resolve(JSON.stringify(primary)),
        });
      }
      return okResponse(playurlBody());
    };
  }

  async function bootHooked(sb: Sandbox) {
    sendCfg(sb);
    await flush();
    const config: any = { cid: CID, bvid: 'BV1ydeX65Edn' };
    installNano(sb, { updateRequestConfig() {} }).createPlayer(config);
    const cb = config.requestConfig.reqHttpPlayUrlInfo as (p: any, c?: any) => Promise<any>;
    return { config, cb };
  }

  /** `__PLUMA_EXT_PATCH__` 消息条数（`at` 必须是有限数，否则 ISOLATED 侧会丢弃） */
  function extPatchCount(sb: Sandbox): number {
    return sb.sent.filter((m) => m.__PLUMA_EXT_PATCH__ === true).length;
  }

  it('★★ 进度真的还原了 → 报一条「扩展介入」', async () => {
    const primary = { code: 0, data: { last_play_time: 15000, last_play_cid: CID } };
    const sb = bootAt(FESTIVAL_URL, fetchWith(primary));
    await ready(sb);
    const { config, cb } = await bootHooked(sb);

    const out = await cb({ avid: 1, cid: CID, qn: 120 }, config);
    expect(out.data.data.last_play_time).toBe(15000); // 前置条件：真的写进去了
    await flush();

    expect(traceOf(sb).progressRestored).toBe(1);
    expect(extPatchCount(sb)).toBe(1);
    // 时间戳必须是有限数 —— 否则 ISOLATED 侧那条判据会直接丢弃，等于没报
    const msg = sb.sent.find((m) => m.__PLUMA_EXT_PATCH__ === true)!;
    expect(Number.isFinite(msg.at)).toBe(true);
  });

  it('⛔ 什么都没改（无进度可还原、也没换候选）→ **不许**报（假事件）', async () => {
    /**
     * 这是本组最关键的反例。`reportExtPatch()` 函数头的纪律是
     * "只在真的改了字段时调用"—— 走到 `progressP.then` 尾部只说明**跑过了**，
     * 不说明改了什么。没有这一条，把 `reportExtPatch()` 无条件放在分支入口
     * 也能让上一条通过。
     */
    const sb = bootAt(FESTIVAL_URL, () => okResponse(playurlBody()));
    await ready(sb);
    const { config, cb } = await bootHooked(sb);

    // 不带 avid → 拿不到 progressIds → 进度预取根本不发，也没有候选过滤
    const out = await cb({ cid: CID, qn: 120 }, config);
    await flush();

    expect(out.data.data.last_play_time).toBe(0); // 原样返回
    const t = traceOf(sb);
    expect(t.progressRestored).toBe(0);
    expect(extPatchCount(sb)).toBe(0);
  });

  it('★ 进度取不到（v2 失败）→ 取流不失败，也不报「介入」', async () => {
    const sb = bootAt(FESTIVAL_URL, (url: string) => {
      if (url.includes('/x/player/wbi/v2')) return Promise.reject(new Error('offline'));
      return okResponse(playurlBody());
    });
    await ready(sb);
    const { config, cb } = await bootHooked(sb);

    const out = await cb({ avid: 1, cid: CID, qn: 120 }, config);
    await flush();

    expect(out.data.code).toBe(0); // 取流照常成功
    expect(traceOf(sb).progressRestored).toBe(0);
    // 我们确实跑过这段、但一个字节都没改 —— 不许报
    expect(extPatchCount(sb)).toBe(0);
  });

  it('★★ 只在候选过滤真的换了 authority 时也报（这一路径不碰进度）', async () => {
    /**
     * 活动页的第二个"真改了"来源：PCDN 候选被换掉。这里构造一个含 PCDN
     * 候选的 dash，`filterCandidates` 打开 → 期望 `stats.changed` 为真，
     * 于是即使进度那条不成立，也要报「介入」。
     */
    const pcdnDash = {
      code: 0,
      data: {
        last_play_time: 0,
        last_play_cid: 0,
        dash: {
          video: [
            {
              id: 80,
              baseUrl: 'https://xy1x2x3x4xy.mcdn.bilivideo.cn/video.m4s',
              backupUrl: [],
            },
          ],
          audio: [],
        },
      },
    };

    const sb = bootAt(FESTIVAL_URL, () => okResponse(pcdnDash));
    await ready(sb);
    sendCfg(sb, {
      filterCandidates: true,
      pcdnRules: { labels: ['mcdn'], domains: ['mcdn.bilivideo.cn'] },
      pcdnRewriteRules: {
        mirrorHost: 'upos-sz-mirrorhw.bilivideo.com',
        proxyHost: 'proxy-tf-all-ws.bilivideo.com',
        proxyPathPrefix: '/v1/',
      },
    });
    await flush();

    const config: any = { cid: CID, bvid: 'BV1ydeX65Edn' };
    installNano(sb, { updateRequestConfig() {} }).createPlayer(config);
    const cb = config.requestConfig.reqHttpPlayUrlInfo as (p: any, c?: any) => Promise<any>;
    const out = await cb({ avid: 1, cid: CID, qn: 120 }, config);
    await flush();

    // 前置条件：候选真的被换成官方镜像了（否则这条用例什么都没测到）
    const url = out.data.data.dash.video[0].baseUrl as string;
    expect(url).not.toContain('mcdn.bilivideo.cn');
    expect(traceOf(sb).progressRestored).toBe(0); // 进度没动，报的是过滤那条
    expect(extPatchCount(sb)).toBeGreaterThanOrEqual(1);
  });
});

/**
 * 活动页的 `fallbackKept` 也要上报（2026-11-19 补齐第 6 个调用点）。
 *
 * ## 为什么这条必须单独测
 *
 * `reportPcdnFilter()` 有六处调用点，其中五处写的是
 * `changed || fallbackKept > 0`，**只有 festival 那处原先只写 `changed`**。
 * 这半边的后果很具体：候选全被删光、只留了一条 fallback 时 `changed` 为假，
 * 于是活动页**一条统计都不发** —— 而结论卡 A 那两句失败判据正是读
 * `fallbackKept` / `rewritten`（`describeFilterFailure()`）。
 * 也就是说：活动页的屏蔽失败在诊断页上会完全不可见，恰好是 A 要治的病。
 *
 * ## 怎么造出"只有 fallbackKept、changed 为假"
 *
 * 用一个**能过 `isPcdnUrl()`、但改写时抛错**的 `mirrorHost`（`main-world.js:354`
 * 会执行 `new URL('https://' + rules.mirrorHost + '/')`）。
 * 不能靠"规则缺项"——那样 `pcdnFilterReady()` 会先判 `rulesMissing`
 * 并走 `where: 'none'` 那条完全不同的分支（实测抓到的就是这个）。
 */
describe('活动页的 fallbackKept 上报（与另外五处对齐）', () => {
  const CID = 42141027046;

  /** 造一个判据认得出、但改写会抛错的场景 → 纯 fallbackKept */
  function fallbackOnlyFetch() {
    const body = {
      code: 0,
      data: {
        last_play_time: 0,
        last_play_cid: 0,
        dash: {
          video: [
            { id: 80, baseUrl: 'https://xy1x2x3x4xy.mcdn.bilivideo.cn/video.m4s', backupUrl: [] },
          ],
          audio: [],
        },
      },
    };
    return () => okResponse(body);
  }

  it('★★ 改写抛错 → changed 假但 fallbackKept>0，仍必须上报', async () => {
    const sb = bootAt(FESTIVAL_URL, fallbackOnlyFetch());
    await ready(sb);
    sendCfg(sb, {
      filterCandidates: true,
      pcdnRules: { labels: ['mcdn'], domains: ['mcdn.bilivideo.cn'] },
      /**
       * `mirrorHost` 里带一个非法字符（空格），`new URL()` 会抛 →
       * 走 `main-world.js:360` 的 `fallbackKept += 1` 分支。
       * ⚠️ 不能用空串 —— 那会让 `pcdnFilterReady()` 判成"规则没下发"。
       */
      pcdnRewriteRules: {
        mirrorHost: 'bad host',
        proxyHost: 'proxy-tf-all-ws.bilivideo.com',
        proxyPathPrefix: '/v1/',
      },
    });
    await flush();

    const config: any = { cid: CID, bvid: 'BV1ydeX65Edn' };
    installNano(sb, { updateRequestConfig() {} }).createPlayer(config);
    const cb = config.requestConfig.reqHttpPlayUrlInfo as (p: any, c?: any) => Promise<any>;
    const out = await cb({ avid: 1, cid: CID, qn: 120 }, config);
    await flush();

    // 前置条件：一个字符都没换（否则这不是 fallbackKept 那一档）
    expect(out.data.data.dash.video[0].baseUrl).toContain('mcdn.bilivideo.cn');

    const stats = sb.sent.filter((m) => m.type === 'pcdn-filter-stats');
    expect(stats).toHaveLength(1);
    expect(stats[0]!).toMatchObject({
      where: 'festival',
      applied: false, // changed 为假
      fallbackKept: 1, // 但确实判得了、换不了 —— 这一档必须让界面看得到
      rewritten: 0,
    });
  });

  it('★ 与 `statically` 一致：`applied` 只认 changed，不认 fallbackKept', async () => {
    /**
     * 守住载荷语义：`fallbackKept > 0` 时 `applied` 必须是 **false**。
     * 若有人把 `applied` 改成 `changed || fallbackKept > 0`，
     * `recordPcdnFilter()` 会把它当成功、把 `reason` 清掉，
     * 于是"换不了"的真相被一次成功的假象盖掉（A 修的正是这个）。
     */
    const body = {
      code: 0,
      data: {
        last_play_time: 0,
        last_play_cid: 0,
        dash: {
          video: [{ id: 80, baseUrl: 'https://aa.mcdn.bilivideo.cn/v.m4s', backupUrl: [] }],
          audio: [],
        },
      },
    };
    const sb = bootAt(FESTIVAL_URL, () => okResponse(body));
    await ready(sb);
    sendCfg(sb, {
      filterCandidates: true,
      pcdnRules: { labels: ['mcdn'], domains: ['mcdn.bilivideo.cn'] },
      pcdnRewriteRules: { mirrorHost: 'm.bilivideo.com', proxyHost: '', proxyPathPrefix: '/v1/' },
    });
    await flush();

    const config: any = { cid: CID, bvid: 'BV1ydeX65Edn' };
    installNano(sb, { updateRequestConfig() {} }).createPlayer(config);
    const cb = config.requestConfig.reqHttpPlayUrlInfo as (p: any, c?: any) => Promise<any>;
    await cb({ avid: 1, cid: CID, qn: 120 }, config);
    await flush();

    const stats = sb.sent.filter((m) => m.type === 'pcdn-filter-stats');
    expect(stats).toHaveLength(1);
    expect(stats[0]!.applied).toBe(false);
  });
});
