// @vitest-environment jsdom

/**
 * 根治「SPA 换集后诊断页主账号昵称与真实账号对不上」（2026-11-22）。
 *
 * ## 旧 bug 的链条（本文件把它钉成可复现的测试）
 *
 * 1. `main-world.js` 原只在整页加载时补报三次 ssr-playinfo；
 * 2. PGC 点右侧换集 → 主世界拦 `/ogv/player/playview` 换流，发 `pgc-playview-stream`；
 * 3. ISOLATED 侧收到它 → `setPageKey(ep:…)` → 按防串号纪律**清空 `PageState.user`**；
 * 4. `__playinfo__` 在 SPA 切集时不重新赋值 → 没有新的 ssr-playinfo → user 永久 null；
 * 5. `collect.ts:314` 回退 ADR 0025 的 7 天缓存 → 换号 / 缓存过期时短码对不上。
 *
 * 修法：在主世界**同一轮、紧跟 pgc-playview-stream 之后**补一次 `postSsrPlayinfo()`，
 * 让 `applySsr()` 把当前 `__INITIAL_STATE__.user` 写回去。`setPageKey()` 的清空语义不动。
 *
 * ## 反向验证（AGENTS.md §1.5 硬要求）
 *
 * `FIX_LINE` 是源码里那行补报调用。`brokenSource()` 把它注掉后，最后一条用例
 * 必须观察到「没有新 ssr-playinfo → user 仍为 null → 只能回退缓存」。
 * 把源码里那行真的注掉，`SPA 切集后补报…` 那条用例会变红（已实测）。
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';

import { PageState } from '../../../src/content/isolated/page-state';
import type { SsrPayload } from '../../../src/content/isolated/page-state';
import { redactNickname } from '../../../src/platform/diagnostics/collect';

const SOURCE = readFileSync(resolve(process.cwd(), 'src/content/main-world.js'), 'utf8');

/** 源码里被反向验证注掉的那一行（与 main-world.js 的注释保持同步） */
const FIX_LINE = 'postSsrPlayinfo(); // SPA 换集后补报主账号昵称：见上方注释';

const PGC_URL = 'https://www.bilibili.com/bangumi/play/ss34412';
const PLAYVIEW_URL = 'https://api.bilibili.com/ogv/player/playview?ep_id=733318';

const OLD_NAME = '换集前的旧昵称';
const NEW_NAME = '换集后的当前昵称';

function brokenSource(): string {
  const out = SOURCE.replace(FIX_LINE, `/* 反向验证：注掉 ${FIX_LINE} */`);
  if (out === SOURCE) throw new Error('反向验证锚点没找到：main-world.js 的补报行被改名了？');
  return out;
}

/** 截断流：dash duration 120 < 600 → 必然进入换流分支 */
function playviewBody(): string {
  return JSON.stringify({
    code: 0,
    data: {
      arc: { cid: 733318001 },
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

/** 播放账号取到的完整流（4K）→ 换流成功 → 走发出 pgc-playview-stream 的那个出口 */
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

interface Sandbox {
  win: JSDOM['window'];
  sent: Array<Record<string, unknown>>;
  dom: JSDOM;
}

/**
 * 建 PGC 页 + 装 fetch/postMessage 替身 + eval 真源码 + 开 rewriteGate。
 *
 * `postMessage` 用同步包装捕获（与 `main-world-playview.test.ts` 同一手法）：
 * jsdom 的 message 事件是异步排队的，同步包装才能让"同一轮先后顺序"可断言。
 */
function boot(source: string, initialUname: string): Sandbox {
  const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', {
    runScripts: 'outside-only',
    url: PGC_URL,
    pretendToBeVisual: true,
  });
  const win = dom.window as unknown as Record<string, any> & JSDOM['window'];

  win.Response = Response;
  win.Headers = Headers;
  win.Request = Request;

  // __INITIAL_STATE__ 必须在 eval 之前就位：整页那三次补报的第一条在 eval 里同步发
  win.__INITIAL_STATE__ = {
    user: { uname: initialUname, face: '', level_info: { current_level: 6 } },
  };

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
    const payload = String(url).includes('/ogv/player/playview') ? playviewBody() : fullResult();
    return Promise.resolve(
      new Response(payload, { status: 200, headers: { 'content-type': 'application/json' } }),
    );
  }) as typeof win.fetch;

  win.eval(source);
  win.postMessage(
    { __ns: '__PLUMA__', type: 'cfg', token: 'test-token', enabled: true, rewriteGate: true },
    '*',
  );

  return { win, sent, dom };
}

/** 触发一次 PGC SPA 切集换流，等 pgc-playview-stream / 补报都发完 */
async function swapEpisode(sb: Sandbox): Promise<void> {
  await (sb.win.fetch as unknown as (u: string) => Promise<Response>)(PLAYVIEW_URL);
  await new Promise((r) => setTimeout(r, 0));
}

function ssrMessages(sb: Sandbox): Array<Record<string, unknown>> {
  return sb.sent.filter((m) => m.type === 'ssr-playinfo');
}

function lastUser(msg: Record<string, unknown> | undefined): Record<string, unknown> | null {
  if (!msg) return null;
  const u = msg.user;
  return u && typeof u === 'object' ? (u as Record<string, unknown>) : null;
}

/** ISOLATED 侧的时序：整页首报 → SPA 换集清 user → 补报回填 */
function isolatedTransition(first: Record<string, unknown>, repost?: Record<string, unknown>) {
  const state = new PageState(() => 1000);
  state.setPageKey('ep:old', 1);
  state.applySsr(first as unknown as SsrPayload);
  const beforeSwap = state.view()?.primary.user;

  // content.ts:1105 —— pgc-playview-stream 触发的 setPageKey 清空 user
  state.setPageKey('ep:new', 1);
  const afterClear = state.view()?.primary.user;

  if (repost) state.applySsr(repost as unknown as SsrPayload);
  return { beforeSwap, afterClear, after: state.view()?.primary.user };
}

describe('根治：SPA 换集后补报主账号昵称', () => {
  it('★ 补报后 ISOLATED 侧 user 是当前 SSR 昵称，不再是缓存里的旧昵称', async () => {
    const sb = boot(SOURCE, OLD_NAME);
    try {
      await new Promise((r) => setTimeout(r, 10));

      const beforeCount = ssrMessages(sb).length;
      expect(beforeCount).toBeGreaterThan(0);

      // 模拟 SPA 导航后页面 SSR 已更新到当前账号
      sb.win.__INITIAL_STATE__.user.uname = NEW_NAME;
      await swapEpisode(sb);

      expect(sb.sent.some((m) => m.type === 'pgc-playview-stream')).toBe(true);

      const after = ssrMessages(sb);
      expect(after.length, 'SPA 切集必须补一次 ssr-playinfo').toBeGreaterThan(beforeCount);
      const repost = after[after.length - 1];
      expect(lastUser(repost)?.uname).toBe(NEW_NAME);
      expect(lastUser(repost)?.uname).not.toBe(OLD_NAME);

      const first = after[0];
      if (!first) throw new Error('整页首报的 ssr-playinfo 不存在');
      const t = isolatedTransition(first, repost);
      expect(t.beforeSwap?.uname).toBe(OLD_NAME);
      expect(t.afterClear, 'setPageKey 的清空语义不变').toBeNull();
      expect(t.after?.uname, '补报把当前昵称写回来').toBe(NEW_NAME);
      expect(redactNickname(t.after?.uname ?? null)).not.toBe(redactNickname(OLD_NAME));
    } finally {
      sb.dom.window.close();
    }
  });

  it('popstate 导航的 bvid 监听点也补报（festival 快路径，复用现成监听）', () => {
    const festivalSource = SOURCE;
    // 结构性钉住：补报调用必须在既有 bvid watch 的 spaSwaps++ 分支里，不是新造监听
    const watch = festivalSource.slice(
      festivalSource.indexOf('function festivalStartBvidWatch()'),
      festivalSource.indexOf('function festivalMaybeActivate()'),
    );
    expect(watch).toContain('festivalTrace.spaSwaps += 1');
    expect(watch).toContain('postSsrPlayinfo()');
    expect(watch).toContain("window.addEventListener('popstate', check)");
    expect(watch).toContain('setInterval(check, 700)');
  });

  it('★ 反向验证：注掉补报 → SPA 切集后 user 仍为 null，只能回退旧缓存短码', async () => {
    const sb = boot(brokenSource(), OLD_NAME);
    try {
      await new Promise((r) => setTimeout(r, 10));

      const beforeCount = ssrMessages(sb).length;
      sb.win.__INITIAL_STATE__.user.uname = NEW_NAME;
      await swapEpisode(sb);

      // 旧 bug：换集后没有任何新的 ssr-playinfo
      expect(ssrMessages(sb)).toHaveLength(beforeCount);
      expect(sb.sent.some((m) => m.type === 'pgc-playview-stream')).toBe(true);

      const first = ssrMessages(sb)[0];
      if (!first) throw new Error('整页首报的 ssr-playinfo 不存在');
      const t = isolatedTransition(first);
      expect(t.afterClear).toBeNull();
      expect(t.after, '没有补报 → user 仍是 null → collect.ts 回退缓存').toBeNull();

      // 回退的就是 OLD_NAME 那份缓存，短码与当前账号 NEW_NAME 对不上
      expect(redactNickname(OLD_NAME)).not.toBe(redactNickname(NEW_NAME));
    } finally {
      sb.dom.window.close();
    }
  });
});
