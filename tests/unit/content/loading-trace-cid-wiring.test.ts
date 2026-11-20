// @vitest-environment jsdom

/**
 * `/video/` 页 SPA 换片的加载观测重置（2026-11-18）。
 *
 * ## 背景
 *
 * B站合集 / 相关视频是 pushState 导航：页面不刷新、采集器不重装、content.ts
 * 也不追踪 `/video/` 的 pageKey。`playurl-tracks` 消息新带的 `cid` 是**唯一**
 * 可观测的换片信号 —— cid 变化就重置加载观测（与 PGC 换集 `:1094` 同一条纪律）。
 *
 * ## 手法
 *
 * 照 `pgc-takeover-wiring.test.ts`：`playurl-tracks` 分支的**真实代码文本**从
 * `content.ts` 里抠出来，用 `new Function` + `with(stubs)` 注入依赖执行 ——
 * 测的是真正会跑的那段代码，不是抄一份的实现。
 *
 * ## 两个时序陷阱（钉死在本文件里）
 *
 * 1. 首次取流（`loadingTraceCid === null`）**不许重置**：首屏重置会把
 *    「页面开始加载 0.00s」清掉（`loading-pane.ts` 写明 reset 后有意不补 nav 事件）。
 * 2. 同 cid 不重置：切画质也发 playurl，时间轴继续累计是正确语义。
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { transpileModule } from 'typescript';
import { describe, expect, it } from 'vitest';

import {
  createTraceState,
  recordExtPatch,
  recordNavStart,
  recordPlayurl,
  recordResource,
  recordVideoStage,
} from '@/src/content/isolated/loading-trace';

const CONTENT_SRC = readFileSync(resolve(process.cwd(), 'entrypoints/content.ts'), 'utf8');

/** 从源码里抠出 `playurl-tracks` 分支并执行（依赖经 stubs 注入；d 的 summary/cid 由调用方给）。 */
function runTracksBranch(
  cid: string | undefined,
  summary: unknown,
  env: {
    loadingTraceCid: string | null;
    /** 2026-11-20 根治：与 cid 配对的页面身份基线 */
    loadingTraceIdentity?: string | null;
    /** 当前 URL；缺省 = BV1，与缺省基线同身份 */
    href?: string;
    resetLoadingTrace: () => void;
    attachLoadingTraceVideo: () => void;
    /** 2026-11-20 归零：reset 之后必须紧接着定原点 */
    markTraceOrigin?: (t: number) => void;
    /** 换集后主动推一次，让面板重取 */
    postMessage?: (message: unknown) => void;
    /** 反向验证用：替换后的源码（注掉身份判据） */
    source?: string;
  },
): { loadingTraceCid: string | null; loadingTraceIdentity: string | null } {
  const source = env.source ?? CONTENT_SRC;
  const at = source.indexOf("if (d.type === 'playurl-tracks')");
  expect(at, '源码里找不到 playurl-tracks 分支').toBeGreaterThan(-1);
  // ⚠️ 分支里有多个 `return;`（`!s` 早退等），不能拿第一个 return 当结束 ——
  // 那会把 cid 重置逻辑（在 `if (!s) return;` 之后）整段切掉。以下一个分支
  // （HDR）的注释为界，截到本分支闭合。
  const nextBranch = source.indexOf('// HDR 状态', at);
  expect(nextBranch, '找不到下一个分支的注释标记').toBeGreaterThan(at);
  const block = source.slice(at, nextBranch).replace(/\s+$/, '');
  // content.ts 是 TS：先剥类型（`as` 断言 / 类型标注）再交给 `new Function`
  const js = transpileModule(block, {
    compilerOptions: { target: 99 /* ESNext */, module: 99 /* ESNext（类型剥离） */ },
  }).outputText;
  const stubs = {
    d: { type: 'playurl-tracks', cid, summary },
    loadingTraceCid: env.loadingTraceCid,
    loadingTraceIdentity: env.loadingTraceIdentity ?? 'video:BV1:p1',
    playPageIdentity: (url: string) =>
      url.includes('BV2') ? 'video:BV2:p1' : url.includes('BV1') ? 'video:BV1:p1' : null,
    location: { href: env.href ?? 'https://www.bilibili.com/video/BV1' },
    resetLoadingTrace: env.resetLoadingTrace,
    attachLoadingTraceVideo: env.attachLoadingTraceVideo,
    // 新增依赖（归零 + 主动推送）：测试必须显式提供，缺了会在源码里 ReferenceError
    markTraceOrigin: env.markTraceOrigin ?? (() => {}),
    NS: '__PLUMA__',
    window: { postMessage: env.postMessage ?? (() => {}) },
    // 真实实现读 `performance.now()`；jsdom 里有，但固定成常量让断言可复现
    performance: { now: () => 1234.5 },
    badgeState: {},
    paintBadge: () => {},
    reportQuality: () => {},
    describeTracks: () => 'tracks',
  };
  new Function('stubs', `with (stubs) { ${js} }`)(stubs);
  // with-stub 上的赋值落在 stubs 对象属性上 —— 读回来即是分支写入的最新值
  return {
    loadingTraceCid: stubs.loadingTraceCid as string | null,
    loadingTraceIdentity: stubs.loadingTraceIdentity as string | null,
  };
}

/** 分支桩里需要的最小 summary（badge 逻辑只看 `dolbyVision`） */
function trackSummary(): unknown {
  return { audio: [], video: [], flac: null, dolby: null, dolbyVision: false };
}

describe('S-T3：/video/ SPA 换片 → cid 变化才重置加载观测', () => {
  it('首次取流（loadingTraceCid=null）→ 不重置，只记 cid', () => {
    let resets = 0;
    const { loadingTraceCid } = runTracksBranch('42141027046', trackSummary(), {
      loadingTraceCid: null,
      resetLoadingTrace: () => {
        resets += 1;
      },
      attachLoadingTraceVideo: () => {},
    });

    expect(resets).toBe(0); // 首屏重置会把「页面开始加载 0.00s」清掉
    expect(loadingTraceCid).toBe('42141027046');
  });

  it('cid 变化 + 页面身份变化 → 重置 + 重挂 video 监听', () => {
    let resets = 0;
    let attaches = 0;
    const { loadingTraceCid } = runTracksBranch('99999999999', trackSummary(), {
      loadingTraceCid: '42141027046',
      href: 'https://www.bilibili.com/video/BV2',
      resetLoadingTrace: () => {
        resets += 1;
      },
      attachLoadingTraceVideo: () => {
        attaches += 1;
      },
    });

    expect(resets).toBe(1);
    expect(attaches).toBe(1); // 播放器可能重建了 <video>
    expect(loadingTraceCid).toBe('99999999999');
  });

  /**
   * ## 2026-11-20：归零 + 主动推送（换片路径上的那一条）
   *
   * 三处 reset 漏任何一处，那种换页方式的时间轴就不归零 —— 而"不归零"的表现
   * 是**看起来正常的**（一个 `267.49s` 的时间轴不报错）。所以这一条不只断言
   * "发生过"，还断言**顺序**：必须在 reset **之后**定原点，否则原点记的是
   * 换片之前那一刻，新集首行会变成负数（被钳成 0，看不出问题但语义是错的）。
   */
  it('★ cid 变化 → reset 之后紧接着 markTraceOrigin + 推 loading-changed', () => {
    const order: string[] = [];
    const posted: unknown[] = [];

    runTracksBranch('99999999999', trackSummary(), {
      loadingTraceCid: '42141027046',
      href: 'https://www.bilibili.com/video/BV2',
      resetLoadingTrace: () => {
        order.push('reset');
      },
      markTraceOrigin: (t) => {
        order.push(`origin:${String(t)}`);
      },
      postMessage: (message) => {
        order.push('post');
        posted.push(message);
      },
      attachLoadingTraceVideo: () => {
        order.push('attach');
      },
    });

    // 顺序：先清空、再定原点、再推、最后补挂 video 监听
    expect(order).toEqual(['reset', 'origin:1234.5', 'post', 'attach']);
    // 推送里**不含任何数据**（安全边界：只发类型名，快照由面板自己来取）
    expect(posted).toEqual([{ __ns: '__PLUMA__', type: 'loading-changed' }]);
  });

  it('同 cid（切画质也发 playurl）→ 不重置，时间轴继续累计', () => {
    let resets = 0;
    const { loadingTraceCid } = runTracksBranch('42141027046', trackSummary(), {
      loadingTraceCid: '42141027046',
      resetLoadingTrace: () => {
        resets += 1;
      },
      attachLoadingTraceVideo: () => {},
    });

    expect(resets).toBe(0);
    expect(loadingTraceCid).toBe('42141027046');
  });

  it('cid 解析不出（空串）→ 不重置也不更新记忆值', () => {
    let resets = 0;
    const { loadingTraceCid } = runTracksBranch(undefined, trackSummary(), {
      loadingTraceCid: '42141027046',
      resetLoadingTrace: () => {
        resets += 1;
      },
      attachLoadingTraceVideo: () => {},
    });

    expect(resets).toBe(0);
    expect(loadingTraceCid).toBe('42141027046');
  });
});

/**
 * ★ 2026-11-20 实机 bug：视频在播、用户没换片，8 条事件突然变 0。
 *
 * 真机日志里 `page/activate` 只有同一 BV 的两次报到（document_start + DOMContentLoaded），
 * 没有换片；根因是 B站在**同一页**又发了一次 cid 不同的 playurl（预加载 / 其它分 P），
 * 旧判据 `cid !== loadingTraceCid` 就 reset 了整个时间轴。
 */
describe('★ 根治：同一页面 cid 变化不许清空已采到的事件', () => {
  const GUARD = 'if (cidChanged && identityChanged) {';

  /** 用真实采集函数造出真机截图里那 8 条事件 */
  function eightEvents() {
    const state = createTraceState();
    recordNavStart(state);
    recordPlayurl(state, {
      name: 'https://api.bilibili.com/x/player/wbi/playurl?avid=1&cid=42141027046',
      startTime: 1701.5,
      responseEnd: 1873.8,
    });
    recordExtPatch(state, 1701.5);
    recordResource(state, {
      name: 'https://cn-cq-gd-bcache-17.bilivideo.com/upgcxcode/a.m4s?os=mcdn',
      startTime: 1893.2,
      responseEnd: 2064.2,
    });
    recordVideoStage(state, 'canplay', 2705.8);
    recordVideoStage(state, 'playing', 2712.5);
    return state;
  }

  it('★ 同一 BV、cid 因预加载而变 → 8 条事件一条不少', () => {
    let state = eightEvents();
    expect(state.events.length).toBe(8);

    runTracksBranch('99999999999', trackSummary(), {
      loadingTraceCid: '42141027046',
      // 当前 URL 仍是 BV1 —— 与基线同身份
      href: 'https://www.bilibili.com/video/BV1',
      resetLoadingTrace: () => {
        state = createTraceState();
      },
      attachLoadingTraceVideo: () => {},
    });

    expect(state.events.length, '没换视频就不许清空时间轴').toBe(8);
  });

  it('★ 反向验证：注掉身份判据 → 同一页 cid 变化又把 8 条清空（旧 bug 复现）', () => {
    expect(CONTENT_SRC).toContain(GUARD);
    const oldSource = CONTENT_SRC.replace(GUARD, 'if (cidChanged) {');
    expect(oldSource).not.toBe(CONTENT_SRC);

    let state = eightEvents();
    expect(state.events.length).toBe(8);

    runTracksBranch('99999999999', trackSummary(), {
      loadingTraceCid: '42141027046',
      href: 'https://www.bilibili.com/video/BV1',
      resetLoadingTrace: () => {
        state = createTraceState();
      },
      attachLoadingTraceVideo: () => {},
      source: oldSource,
    });

    expect(state.events.length, '旧实现在同一页 cid 变化时会把 8 条清空').toBe(0);
  });
});
