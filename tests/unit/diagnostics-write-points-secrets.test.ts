// @vitest-environment jsdom

/**
 * T04.5 写入侧凭据/PII 防线扫描（独立于 export 测试文件，避免与 T02 并行写冲突）。
 *
 * ## 守的两条线
 *
 * 1. **红线 1（PII 明文）**：`page.handler.ts` 不得把 `dedeUserId=` / `primaryMid=`
 *    后接明文账号 ID 写进 diag；只许写比较结果。
 * 2. **红线 3（应答原文）**：`collect.ts:338` 的 `reply:` trace 里，签名 URL /
 *    `upsig` / `uparams` 必须先过 `redactForExport()` 再落盘。这里用真函数
 *    喂带凭据的应答，断言 diag detail 干净（不是只扫源码字符串）。
 *
 * 额外把新写入点文件做一遍源码级扫描：不允许出现
 * `diag(... SESSDATA=...)` 这类把凭据字面拼进 detail 的写法。
 *
 * ## 自担保
 *
 * 把 `redactForExport` 换成恒等函数 → `reply:` 用例必红；
 * 把 page.handler 的 `mid 比对=` 改回明文模板 → PII 用例必红。
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  diagCalls: [] as unknown[][],
  sendMessage: vi.fn(),
}));

vi.mock('@platform/storage/diag-store', () => ({
  diag: (...args: unknown[]) => {
    mocks.diagCalls.push(args);
    return Promise.resolve();
  },
  readDiag: async () => [],
}));

vi.mock('@platform/page/page-state-client', () => ({
  queryPageState: async () => ({ kind: 'no-tab' }),
}));

import { redactForExport } from '@core/diagnostics/export-model';
import { collectFacts } from '@platform/diagnostics/collect';

const ROOT = join(__dirname, '..', '..');
function source(rel: string): string {
  return readFileSync(join(ROOT, rel), 'utf8');
}

function installChrome(): void {
  vi.stubGlobal('chrome', {
    runtime: {
      sendMessage: mocks.sendMessage,
      getManifest: () => ({ version: '0.0.0-test', incognito: 'split' }),
    },
    storage: { local: { get: async () => ({}) } },
  });
}

beforeEach(() => {
  vi.unstubAllGlobals();
  mocks.diagCalls.length = 0;
  mocks.sendMessage.mockReset();
  installChrome();
});

describe('★ 红线 1：page.handler 不写明文账号 ID', () => {
  it('源码里"取流账号 mid=${...}"这类明文模板已消失', () => {
    const src = source('src/background/handlers/page.handler.ts');
    expect(src).not.toMatch(/取流账号\s*mid=\$\{/);
    expect(src).not.toMatch(/页面\s*mid=\$\{String\(payload\.primaryMid\)\}/);
    expect(src).toContain('mid 比对=');
  });

  it('mid 比对只落"相同/不同 + 存在/缺失"，账号数字不出现', () => {
    const src = source('src/background/handlers/page.handler.ts');
    const m = src.match(/`mid 比对=[^`]*`/);
    expect(m, '找不到 mid 比对 diag 模板').not.toBeNull();
    const template = m?.[0] ?? '';
    expect(template).toContain('相同');
    expect(template).toContain('不同');
    expect(template).not.toContain('${credential.dedeUserId}');
    expect(template).not.toContain('${payload.primaryMid}');
  });
});

describe('★ 红线 3：collect.ts 的 reply trace 过 redactForExport', () => {
  it('★ 应答里的签名 URL / upsig / uparams 不落 diag', async () => {
    mocks.sendMessage.mockImplementation(async (m: { type?: string }) => {
      if (m.type === 'diag/facts') {
        return {
          type: 'diag/facts:ok',
          // 模拟一条被污染的应答：若原样写 detail，这些就会泄进导出
          echo: 'https://upos.bilivideo.com/x?upsig=deadbeef&uparams=uid,ctime',
          facts: { incognitoAllowed: true },
        };
      }
      if (m.type === 'proxy/status')
        return { type: 'proxy/status:ok', enabled: true, ruleCount: 0 };
      return { type: 'stats/recent:ok', buckets: [] };
    });

    await collectFacts({ pageView: null });

    const reply = mocks.diagCalls
      .filter((c) => c[0] === 'diag/facts')
      .map((c) => String(c[1] ?? ''))
      .find((l) => l.startsWith('reply:'));
    expect(reply, '必须仍有 reply: 这行（保留排查价值）').toBeDefined();
    const detail = reply ?? '';
    expect(detail).toContain('diag/facts:ok');
    expect(detail).not.toContain('upsig=deadbeef');
    expect(detail).not.toContain('uparams=uid');
    expect(detail).not.toMatch(/https?:\/\/[^\s]+/);
  });

  it('★ redactForExport 自身能剥 token/sign/完整 URL（自担保）', () => {
    const text = 'GET /x/player/playurl?upsig=SECRET&token=ABC https://api.bilibili.com/x?sign=ZZZ';
    const out = redactForExport(text);
    expect(out).not.toContain('SECRET');
    expect(out).not.toContain('ABC');
    expect(out).not.toContain('ZZZ');
    expect(out).not.toContain('https://');
  });
});

describe('★ 新增写入点源码扫描：detail 全部是 count/枚举/比较结果', () => {
  it('P0/P1/P2 文件里没有把凭据字段字面拼进 diag detail', () => {
    const files = [
      'src/platform/http/dnr.ts',
      'src/background/handlers/update.handler.ts',
      'src/background/handlers/account.handler.ts',
      'src/background/handlers/account-remove.handler.ts',
      'src/background/login-handshake.ts',
      'src/background/handlers/stats.handler.ts',
      'src/background/handlers/tabs.handler.ts',
      'entrypoints/background.ts',
      'entrypoints/content.ts',
    ];
    for (const f of files) {
      const src = source(f);
      // 这些是"拼进字符串"的危险形态；读凭据本身（credential.sessdata 等）是业务需要，不算
      expect(src, `${f} 不得把 SESSDATA= 拼进日志`).not.toMatch(/diag\([^)]*SESSDATA=\$\{/s);
      expect(src, `${f} 不得把 dedeUserId= 拼进日志`).not.toMatch(/diag\([^)]*dedeUserId=\$\{/s);
      expect(src, `${f} 不得把完整 URL 拼进日志`).not.toMatch(/diag\([^)]*https?:\/\/[^`'"]*\$\{/s);
    }
  });
});
