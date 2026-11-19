/**
 * T04.5 写入点扩充的行为断言（P0 DNR + 降噪）。
 *
 * ## 为什么重点测 dnr.ts
 *
 * `dnr.ts` 是项目风险最高的文件，无法用真实 DNR 在 Vitest 里跑；
 * 但"我们交给浏览器的规则表"和"我们写的 diag 文本"都是**纯映射**，
 * 用一份内存版 `chrome.declarativeNetRequest` + diag 捕获器就能验证。
 * 真正的浏览器行为由两个 `poc/verify/` 脚本另测（AGENTS.md §4.3）。
 *
 * ## 反向验证
 *
 * 把任一 `void diag(...)` 删掉 → 对应断言必红（"记了什么"被钉住）。
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

/** 所有捕获到的 diag 调用：[step, detail?, opts?] */
const mocks = vi.hoisted(() => ({
  diagCalls: [] as unknown[][],
  credential: null as null | { sessdata: string; biliJct: string; dedeUserId: string },
  identity: 'extension' as 'extension' | 'page',
  feedEnabled: false,
}));

vi.mock('@platform/storage/diag-store', () => ({
  diag: (...args: unknown[]) => {
    mocks.diagCalls.push(args);
    return Promise.resolve();
  },
}));

vi.mock('@platform/storage/credential-store', () => ({
  readPersistedCredential: () => Promise.resolve(mocks.credential),
  hasPersistedCredential: () => Promise.resolve(mocks.credential !== null),
  persistCredential: () => Promise.resolve(),
  removeCredential: () => Promise.resolve(),
}));

vi.mock('@platform/storage/streaming-identity-store', () => ({
  readStreamingIdentity: () => Promise.resolve(mocks.identity),
  writeStreamingIdentity: () => Promise.resolve(),
}));

vi.mock('@platform/storage/ui-prefs-store', () => ({
  readFeedAccountEnabled: () => Promise.resolve(mocks.feedEnabled),
}));

/** 内存版 sessionRules */
let sessionRules: chrome.declarativeNetRequest.Rule[] = [];

const chromeMock = {
  declarativeNetRequest: {
    getSessionRules: () => Promise.resolve(sessionRules.map((r) => ({ ...r }))),
    updateSessionRules: (opts: {
      removeRuleIds?: number[];
      addRules?: chrome.declarativeNetRequest.Rule[];
    }) => {
      const removing = new Set(opts.removeRuleIds ?? []);
      const kept = sessionRules.filter((r) => !removing.has(r.id));
      const addRules = opts.addRules ?? [];
      const addedIds = new Set(addRules.map((r) => r.id));
      sessionRules = [
        ...kept.filter((r) => !addedIds.has(r.id)),
        ...addRules.map((r) => ({ ...r })),
      ];
      return Promise.resolve();
    },
  },
  storage: { local: { get: () => Promise.resolve({}), set: () => Promise.resolve() } },
  tabs: { query: () => Promise.resolve([]) },
};

(globalThis as unknown as { chrome: typeof chromeMock }).chrome = chromeMock;

import { applyRulePlan, installTabRule } from '@platform/http/dnr';
import { resetQualityDedupe, shouldRecordQuality } from '@platform/diagnostics/quality-dedupe';

function diagOf(step: string): string[] {
  return mocks.diagCalls.filter((c) => c[0] === step).map((c) => String(c[1] ?? ''));
}

beforeEach(() => {
  mocks.diagCalls.length = 0;
  mocks.credential = null;
  mocks.identity = 'extension';
  mocks.feedEnabled = false;
  sessionRules = [];
  resetQualityDedupe();
});

describe('★ P0 applyRulePlan：一次 diag 记全三输入/plan/清空数/实装数/feedApplied', () => {
  it('无凭据：hasCredential=false，两个槽都不装，绝不记凭据值', async () => {
    await applyRulePlan();

    const lines = diagOf('dnr/plan');
    expect(lines, 'applyRulePlan 必须写一条 dnr/plan').toHaveLength(1);
    const line = lines[0] ?? '';
    expect(line).toContain('identity=extension');
    expect(line).toContain('feedAccountEnabled=false');
    expect(line).toContain('hasCredential=false');
    expect(line).toContain('plan.streaming=false');
    expect(line).toContain('plan.feedAccount=false');
    expect(line).toContain('installed.streaming=0');
    expect(line).toContain('feedApplied=false');
    expect(line).not.toMatch(/SESSDATA|biliJct|DedeUserID|https?:\/\//);
  });

  it('有凭据 + 双开：记 plan 决策与计数，零凭据外泄', async () => {
    mocks.credential = {
      sessdata: 'SENSITIVE_SESSDATA_VALUE', // secrets-ok: 测试桩假值，断言"更长假值也不泄进 diag"，非真实凭据
      biliJct: 'SENSITIVE_CSRF_VALUE',
      dedeUserId: '123456789',
    };
    mocks.identity = 'extension';
    mocks.feedEnabled = true;

    await applyRulePlan();

    const line = diagOf('dnr/plan')[0] ?? '';
    expect(line).toContain('hasCredential=true');
    expect(line).toContain('plan.streaming=true');
    expect(line).toContain('plan.feedAccount=true');
    expect(line).toMatch(/installed\.streaming=\d+/);
    expect(line).toContain('feedApplied=true');
    // 红线：无论凭据是什么，都不许出现在 detail 里
    expect(line).not.toContain('SENSITIVE_SESSDATA_VALUE');
    expect(line).not.toContain('SENSITIVE_CSRF_VALUE');
    expect(line).not.toContain('123456789');
    expect(line).not.toMatch(/SESSDATA=|biliJct=|DedeUserID=/);
  });

  it('取流身份=page 但推荐流开：plan 两槽独立（回归 rule-plan 判据）', async () => {
    mocks.credential = {
      sessdata: 's',
      biliJct: 'b',
      dedeUserId: '42',
    };
    mocks.identity = 'page';
    mocks.feedEnabled = true;

    await applyRulePlan();

    const line = diagOf('dnr/plan')[0] ?? '';
    expect(line).toContain('plan.streaming=false');
    expect(line).toContain('plan.feedAccount=true');
  });
});

describe('★ P0 installTabRule：三分支各留一行', () => {
  const COOKIE = 'SESSDATA=fake; bili_jct=fake';

  it('新建 / 幂等跳过 / 合并多 tab 三个分支各记一次', async () => {
    await installTabRule(101, COOKIE, 'video');
    expect(diagOf('dnr/tab-rule').some((l) => l.includes('branch=create'))).toBe(true);

    mocks.diagCalls.length = 0;
    await installTabRule(101, COOKIE, 'video');
    expect(diagOf('dnr/tab-rule').some((l) => l.includes('branch=idempotent-skip'))).toBe(true);

    mocks.diagCalls.length = 0;
    await installTabRule(202, COOKIE, 'video');
    const merged = diagOf('dnr/tab-rule').some(
      (l) => l.includes('branch=merge') && l.includes('tabsBefore=1') && l.includes('tabsAfter=2'),
    );
    expect(merged).toBe(true);
  });

  it('branch 行只含 kind/id/tab 计数，不含 cookie 值', async () => {
    await installTabRule(101, COOKIE, 'pgc');
    const line = diagOf('dnr/tab-rule')[0] ?? '';
    expect(line).toContain('kind=pgc');
    expect(line).not.toContain('SESSDATA');
    expect(line).not.toContain('bili_jct');
  });
});

describe('★ 降噪：page/quality 只记变化值', () => {
  it('同一 key 连续相同 note 只放行第一次，note 变化立即放行', () => {
    expect(shouldRecordQuality(7, '页面实际播放 1080p')).toBe(true);
    expect(shouldRecordQuality(7, '页面实际播放 1080p')).toBe(false);
    expect(shouldRecordQuality(7, '页面实际播放 2160p')).toBe(true);
  });

  it('不同标签页的相同 note 互不抑制', () => {
    expect(shouldRecordQuality(1, 'HDR on')).toBe(true);
    expect(shouldRecordQuality(2, 'HDR on')).toBe(true);
  });

  it('reset 后重新计数（单测隔离）', () => {
    expect(shouldRecordQuality(-1, 'x')).toBe(true);
    expect(shouldRecordQuality(-1, 'x')).toBe(false);
    resetQualityDedupe();
    expect(shouldRecordQuality(-1, 'x')).toBe(true);
  });
});
