// @vitest-environment jsdom
/**
 * `main-world.js` 跨 world 消息脱敏 / festival 埋点的针对性测试（2026-11-21）。
 *
 * ## 为什么单开这个文件
 *
 * `main-world.js` 是裸 JS IIFE、零 export，8 个测试文件靠 `eval` 真源码驱动。
 * 这两项改动都属于**跨 world 契约**：
 *   1. `sanitizeForCapability()` 决定"同页脚本能从 postMessage 听到什么"；
 *   2. `festivalPost()` 决定"活动页取流事件能不能进诊断日志"。
 *
 * 单测里直接拼出 IIFE 内的纯函数（测试侧 splice，改 0 行被测代码），
 * 再走一遍真实的 festival 回调链捕获 `window.postMessage` 的载荷，
 * 最后用 ISOLATED 侧真正用的 `capabilityOf(parsePlayurl(...))` 核对能力没算偏。
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { JSDOM } from 'jsdom';
import { afterEach, describe, expect, it } from 'vitest';

import { capabilityOf } from '@core/playinfo/rank';
import { parsePlayurl } from '@core/playinfo/parse';

import { assertTestExports, spliceTestExports } from './helpers/main-world-exports';

const SOURCE = readFileSync(resolve(process.cwd(), 'src/content/main-world.js'), 'utf8');
const SPLICED = spliceTestExports(SOURCE, ['sanitizeForCapability']);

const FESTIVAL_URL = 'https://www.bilibili.com/festival/COLMO2026?bvid=BV1ydeX65Edn';
const CID = 42141027046;

const openDoms: JSDOM[] = [];
afterEach(() => {
  for (const dom of openDoms) dom.window.close();
  openDoms.length = 0;
});

function flush(): Promise<void> {
  return new Promise((r) => setTimeout(r, 0));
}

/** 带签名的强样本：视频/音频/flac/dolby/durl 五种形态都塞了 URL。 */
function signedPlayurl(): Record<string, unknown> {
  return {
    code: 0,
    message: 'ok',
    data: {
      quality: 120,
      accept_quality: [120, 116, 80],
      accept_description: ['4K', '1080P+', '1080P'],
      last_play_time: 0,
      last_play_cid: 0,
      dash: {
        duration: 300,
        video: [
          {
            id: 120,
            height: 2160,
            width: 3840,
            frame_rate: '60.000',
            bandwidth: 50000000,
            codecid: 7,
            mime_type: 'video/mp4',
            base_url: 'https://upos.example.com/v.m4s?upsig=VIDEO_SIGN&uparams=abcd',
            backup_url: ['https://upos2.example.com/v.m4s?upsig=BACKUP_SIGN'],
          },
          {
            id: 116,
            height: 1080,
            width: 1920,
            frameRate: '30.000',
            band_width: 10000000,
            codecid: 7,
            mimeType: 'video/mp4',
            baseUrl: 'https://upos.example.com/v2.m4s?upsig=CAMEL_SIGN',
            backupUrl: ['https://upos2.example.com/v2.m4s?upsig=CAMEL_BACKUP'],
          },
        ],
        audio: [
          {
            id: 30280,
            bandwidth: 128000,
            codecid: 0,
            base_url: 'https://upos.example.com/a.m4s?upsig=AUDIO_SIGN',
          },
        ],
        flac: {
          display: true,
          audio: {
            id: 30250,
            bandwidth: 900000,
            base_url: 'https://upos.example.com/f.m4s?upsig=FLAC_SIGN',
          },
        },
        dolby: {
          type: 1,
          vision: true,
          audio: [
            {
              id: 30270,
              bandwidth: 256000,
              base_url: 'https://upos.example.com/d.m4s?upsig=DOLBY_SIGN',
            },
          ],
        },
      },
      durl: [
        {
          id: 1,
          url: 'https://upos.example.com/durl1.mp4?upsig=DURL_SIGN',
          backup_url: ['https://upos.example.com/durl1b.mp4?upsig=DURL_BACKUP'],
          size: 12345,
          length: 300,
        },
      ],
    },
  };
}

describe('sanitizeForCapability（直接驱动 IIFE 内纯函数）', () => {
  let sanitize: (json: unknown) => any;

  it('拼接出口自检：函数真的挂上了（拼接失效必须红，不许假绿）', () => {
    const dom = new JSDOM('<!doctype html><html><body></body></html>', {
      runScripts: 'outside-only',
      url: FESTIVAL_URL,
      pretendToBeVisual: true,
    });
    openDoms.push(dom);
    const win = dom.window as unknown as Record<string, unknown> & {
      eval: (s: string) => void;
    };
    win.eval(SPLICED);
    assertTestExports(win, ['sanitizeForCapability']);
    const bag = win.__PLUMA_TEST__ as Record<string, unknown>;
    sanitize = bag.sanitizeForCapability as (json: unknown) => any;
    expect(typeof sanitize).toBe('function');
  });

  it('剥掉所有形态的直链，但保留 {code,data} 外层与能力字段', () => {
    const raw = signedPlayurl();
    // 上面的自检用例必然先跑；这里防御性再取一次，避免 it 顺序被改后假绿。
    if (!sanitize) throw new Error('sanitize 出口未初始化（自检用例必须排在前面）');
    const out = sanitize(raw);

    expect(out.code).toBe(0);
    expect(out.data.dash.video).toHaveLength(2);
    expect(out.data.dash.video[0].height).toBe(2160);
    expect(out.data.dash.video[0].frame_rate).toBe('60.000');
    expect(out.data.dash.video[1].band_width).toBe(10000000); // camel 数字字段保留
    expect(out.data.dash.flac.audio.id).toBe(30250);
    expect(out.data.dash.dolby.audio).toHaveLength(1);
    expect(out.data.dash.dolby.vision).toBe(true);
    expect(out.data.durl).toHaveLength(1); // durl 形状保留，让 pickData 认得
    expect(out.data.durl[0].size).toBe(12345);

    const dump = JSON.stringify(out);
    expect(dump).not.toMatch(/https?:\/\//);
    expect(dump).not.toContain('upsig');
    expect(dump).not.toContain('uparams');
    for (const key of ['base_url', 'baseUrl', 'backup_url', 'backupUrl', 'url', 'backupUrls']) {
      expect(dump, `${key} 必须被剥掉`).not.toContain(`"${key}"`);
    }
  });

  it('不改入参：页面自己拿到的原始响应仍带签名 URL', () => {
    if (!sanitize) throw new Error('sanitize 出口未初始化');
    const raw = signedPlayurl();
    const before = JSON.stringify(raw);
    sanitize(raw);
    expect(JSON.stringify(raw)).toBe(before);
    expect((raw.data as any).dash.video[0].base_url).toContain('upsig=');
  });

  it('{code:0,result:{...}} 形状不塌（PGC 的 pickData 判据）', () => {
    if (!sanitize) throw new Error('sanitize 出口未初始化');
    const raw = { code: 0, result: signedPlayurl().data as any };
    const out = sanitize(raw);
    expect(out.code).toBe(0);
    expect(out.result.dash.video[0].height).toBe(2160);
    expect(JSON.stringify(out)).not.toMatch(/https?:\/\//);
    expect(parsePlayurl(out)).not.toBeNull();
  });
});

/** 走真实 festival 回调链，捕获 postMessage 载荷（不改被测代码）。 */
function bootFestival(fetchImpl: (url: string) => Promise<any>): {
  win: any;
  sent: Array<Record<string, unknown>>;
} {
  const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', {
    runScripts: 'outside-only',
    url: FESTIVAL_URL,
    pretendToBeVisual: true,
  });
  openDoms.push(dom);
  const win = dom.window as any;

  win.fetch = (u: string) => fetchImpl(u);
  const sent: Array<Record<string, unknown>> = [];
  win.addEventListener('message', (ev: MessageEvent) => {
    const d = ev.data as Record<string, unknown> | null;
    if (d && d.__ns === '__PLUMA__') sent.push(d);
  });

  win.eval(SOURCE);
  return { win, sent };
}

async function driveOneTake(win: any): Promise<void> {
  await flush();
  await flush();
  win.postMessage(
    { __ns: '__PLUMA__', type: 'cfg', token: 'test-token', enabled: true, rewriteGate: true },
    '*',
  );
  await flush();

  const config: any = { cid: CID, bvid: 'BV1ydeX65Edn' };
  win.nano = {
    createPlayer() {
      return { updateRequestConfig() {} };
    },
  };
  win.nano.createPlayer(config);
  await flush();

  const cb = config.requestConfig?.reqHttpPlayUrlInfo as
    ((p: any, c?: any) => Promise<any>) | undefined;
  if (typeof cb !== 'function') throw new Error('门控代理没挂上，测试前提不成立');
  await cb({ avid: 1, cid: CID, qn: 120 }, config);
  await flush();
}

describe('真实 postMessage 载荷：无签名直链 + 能力仍正确', () => {
  it('playurl-raw 不含任何 http(s)://，且 capabilityOf 仍算出 2160P / 60fps / HiRes / Dolby', async () => {
    const { win, sent } = bootFestival((url) => {
      if (url.includes('/x/player/wbi/v2')) {
        return Promise.resolve({ code: 0, data: { last_play_time: 0, last_play_cid: CID } });
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve(signedPlayurl()),
        text: () => Promise.resolve(JSON.stringify(signedPlayurl())),
      });
    });

    await driveOneTake(win);

    const rawPosts = sent.filter((m) => m.type === 'playurl-raw') as Array<Record<string, any>>;
    expect(rawPosts).toHaveLength(1);
    const dump = JSON.stringify(rawPosts[0]!);
    expect(dump).not.toMatch(/https?:\/\//);
    expect(dump).not.toContain('upsig');
    expect(dump).not.toContain('uparams');

    // 用 ISOLATED 侧真正那条链核对：能力不能因为脱敏而算偏
    const cap = capabilityOf(parsePlayurl(rawPosts[0]!.json));
    expect(cap).not.toBeNull();
    expect(cap!.maxHeight).toBe(2160);
    expect(cap!.maxFrameRate).toBe(60);
    expect(cap!.maxFrameRateAtTopHeight).toBe(60);
    expect(cap!.hasHiRes).toBe(true);
    expect(cap!.hasDolbyAudio).toBe(true);
    expect(cap!.providesDolbyVision).toBe(true);
    expect(cap!.videoCount).toBe(2);
    expect(cap!.audioCount).toBe(1);
    expect(cap!.topQualityIds).toEqual([120, 116]);
    expect(cap!.topTrack?.baseUrl).toBe(''); // baseUrl 被剥，但轨本身保留
  });

  it('festival 埋点确实进了 postMessage（响应码 / 首波来源 / 门控计数）', async () => {
    const { win, sent } = bootFestival((url) => {
      if (url.includes('/x/player/wbi/v2')) {
        return Promise.resolve({ code: 0, data: { last_play_time: 0, last_play_cid: CID } });
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ code: 0, data: { dash: { video: [], audio: [] } } }),
        text: () =>
          Promise.resolve(JSON.stringify({ code: 0, data: { dash: { video: [], audio: [] } } })),
      });
    });

    await driveOneTake(win);

    const fests = sent.filter((m) => m.type === 'festival') as Array<Record<string, unknown>>;
    expect(fests.length).toBeGreaterThanOrEqual(2);
    expect(fests).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ stage: 'resp', detail: 'code=0' }),
        expect.objectContaining({ stage: 'firstWave', detail: 'ours' }),
      ]),
    );
    // detail 只放枚举 / 数字 / 短字符串：绝不回显 URL 或 message
    for (const m of fests) {
      expect(typeof m.detail).toBe('string');
      expect((m.detail as string).length).toBeLessThan(40);
      expect(JSON.stringify(m)).not.toMatch(/https?:\/\//);
    }
  });
});
