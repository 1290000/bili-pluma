/** 导出脱敏、文件名与 v2 组装的门禁（写入侧与导出侧共用同一份纯逻辑） */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { transpileModule } from 'typescript';
import { describe, expect, it } from 'vitest';

import {
  buildLogExport,
  buildLogFileName,
  buildTimeline,
  redactForExport,
} from '../../../../src/core/diagnostics/export-model';
import {
  isLogLevel,
  normalizeLogLevel,
  sourceGroupOf,
} from '../../../../src/core/diagnostics/log-level';
import { computeOverview, summarizeLogs } from '../../../../src/core/diagnostics/overview';
import type { LogsMeta } from '../../../../src/shared/types/diagnostics';

const META: LogsMeta = {
  ok: true,
  err: null,
  count: 3,
  limit: 500,
  instanceId: 'ab12cd',
  readAt: 1_700_000_010_000,
};

describe('redactForExport', () => {
  it('剥掉 ? 之后的 query', () => {
    expect(redactForExport('/x/player/wbi/playurl?foo=1&bar=2')).toBe('/x/player/wbi/playurl');
  });

  it('★凭据词形连键名一起脱敏（token / sign / upsig / uparams / w_rid / SESSDATA）', () => {
    const input =
      'token=abc123 sign=dead upsig=beef uparams=1 w_rid=cafe SESSDATA=xyz ' +
      '"upsig":"secret-value"';
    const out = redactForExport(input);
    for (const secret of ['abc123', 'dead', 'beef', 'cafe', 'xyz', 'secret-value']) {
      expect(out).not.toContain(secret);
    }
    expect(out).not.toContain('SESSDATA=');
    expect(out).not.toContain('token=');
    expect(out).toContain('[redacted]');
  });

  it('完整 URL 只留 hostname，cookie 头与账号 ID 不留明文', () => {
    const out = redactForExport(
      'https://api.example.com/x/playurl?upsig=secret Cookie: SESSDATA=abc dedeUserId=123456 primaryMid=654321',
    );
    expect(out).toContain('[url:api.example.com]');
    expect(out).not.toContain('upsig');
    expect(out.toLowerCase()).not.toContain('cookie');
    expect(out).not.toContain('123456');
    expect(out).not.toContain('654321');
  });
});

describe('buildLogFileName', () => {
  it('本地时间 YYYYMMDD-HHMMSS，且改了前缀', () => {
    const name = buildLogFileName(new Date(2026, 0, 2, 3, 4, 5));
    expect(name).toBe('pluma-log-20260102-030405.json');
    expect(buildLogFileName(Date.UTC(2026, 0, 2, 3, 4, 5))).toMatch(
      /^pluma-log-\d{8}-\d{6}\.json$/,
    );
  });
});

describe('★ buildLogExport v2', () => {
  function build() {
    return buildLogExport({
      rows: [{ label: 'InPrivate 权限', value: '已允许', ok: true }],
      logs: [
        { at: 1_700_000_000_000, step: 'panel/one', detail: 'kind=ok', from: 'ab12cd' },
        { at: 1_700_000_005_000, step: 'background/two', detail: '失败', from: 'ef34gh' },
      ],
      logsMeta: META,
      version: '1.4.0',
      now: new Date('2026-11-20T08:12:33.000Z'),
      loading: {
        status: 'ok',
        events: [{ t: 100, stage: 'error', note: 'ignored' } as never],
      },
      adClean: null,
      trace: null,
      echo: 'entered | incognito=ok:true',
    });
  }

  it('顶层键集合固定，schema/kind 是常量', () => {
    const out = build();
    expect(Object.keys(out).sort()).toEqual([
      'configuration',
      'diagnostics',
      'exportScope',
      'exportedAt',
      'kind',
      'logs',
      'notes',
      'readIntegrity',
      'schema',
      'summary',
      'timeline',
      'version',
    ]);
    expect(out.schema).toBe(2);
    expect(out.kind).toBe('pluma-log-export');
    expect(out.exportedAt).toBe('2026-11-20T08:12:33.000Z');
  });

  it('★ informational 只活在内存行，绝不进导出 facts 的字段白名单', () => {
    const out = buildLogExport({
      rows: [
        { label: '对比结论', value: '无提升', informational: true, title: '内部口径说明' },
        { label: 'InPrivate 权限', value: '已允许', ok: true },
      ],
      logs: [],
      logsMeta: META,
      version: '1.4.0',
      now: new Date(0),
      loading: { status: 'absent', events: [] },
      adClean: null,
      trace: null,
      echo: null,
    });
    const facts = out.configuration.facts as unknown as Array<Record<string, unknown>>;
    expect(facts).toHaveLength(2);
    for (const fact of facts) {
      expect(Object.keys(fact).sort()).toEqual(
        ['label', 'value', ...(fact.ok === undefined ? [] : ['ok'])].sort(),
      );
      expect(fact).not.toHaveProperty('informational');
      expect(fact).not.toHaveProperty('title');
    }
    const json = JSON.stringify(out);
    expect(json).not.toContain('informational');
    expect(json).not.toContain('内部口径说明');
  });

  it('readIntegrity 只从 logsMeta 与日志实例集合推导', () => {
    const { readIntegrity } = build();
    expect(readIntegrity).toEqual({
      ok: true,
      err: null,
      count: 3,
      limit: 500,
      instanceCount: 2,
      instanceId: 'ab12cd',
      readAt: META.readAt,
    });
  });

  it('★任意自由文本字段塞凭据都会被剥掉', () => {
    const out = buildLogExport({
      rows: [{ label: 'SESSDATA=leak01', value: 'https://evil.example/x?token=leak02' }],
      logs: [{ at: 1, step: 'leak', detail: 'Cookie: SESSDATA=leak03', from: 'token=leak04' }],
      logsMeta: { ...META, err: 'unknown' },
      version: 'token=leak05',
      now: new Date(0),
      loading: { status: 'absent', events: [] },
      trace: { at: 2, step: 'leak', detail: 'upsig=leak06', from: 'token=leak07' },
      echo: 'SESSDATA=leak08',
    });
    const json = JSON.stringify(out);
    for (const secret of [
      'leak01',
      'leak02',
      'leak03',
      'leak04',
      'leak05',
      'leak06',
      'leak07',
      'leak08',
    ]) {
      expect(json).not.toContain(secret);
    }
    expect(json).not.toContain('SESSDATA=');
    expect(json).not.toContain('https://');
  });

  it('notes 是三条固定口径声明', () => {
    expect(build().notes).toEqual([
      '只记录本次有观测的项；未知项以 unknown 呈现，不猜测',
      '零异常不代表全正常；日志为 500 条上限的合并缓冲（按实例分 key），更早的记录可能已被挤出',
      '本文件已脱敏，不含任何凭据、完整 URL query 或账号值',
    ]);
  });
});

describe('★ buildTimeline', () => {
  it('合并日志 / 加载事件 / trace / echo 并按 at 升序', () => {
    const items = buildTimeline({
      logs: [
        { at: 30, step: 'a', detail: '日志' },
        { at: 10, step: 'b', detail: '失败' },
      ],
      loading: { status: 'ok', events: [{ t: 0, stage: 'playing' }] },
      trace: { at: 20, step: 'diag/facts', detail: 'ok', from: 'ab12cd' },
      echo: 'echo',
      readAt: 30,
      instanceId: 'ab12cd',
    });
    const at = items.map((e) => e.at);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(items.map((e) => e.step)).toContain('loading/playing');
    expect(items.map((e) => e.step)).toContain('diag/facts');
    expect(items.map((e) => e.step)).toContain('diag/facts/echo');
  });

  it('E/C 级附上下文条数，其他级别不附加', () => {
    const items = buildTimeline({
      logs: [
        { at: 1, step: 'a', detail: '普通' },
        { at: 2, step: 'b', detail: 'fatal' },
      ],
      loading: { status: 'absent', events: [] },
      trace: null,
      echo: null,
      readAt: 2,
      instanceId: 'x',
    });
    expect(items[0]).not.toHaveProperty('contextBefore');
    expect(items[1]).toMatchObject({ level: 'C', contextBefore: 1, contextAfter: 0 });
  });
});

/**
 * ★★ 净化档位必须**与面板同源**（2026-11-23）。
 *
 * ## 为什么要单独守这件事
 *
 * 净化档位（`adCleanBucket()`）在 `pgc` / `video` 页把 `dead` 降成中性。
 * 面板概览与导出 summary 各调一次 `computeOverview()`，**但入参不同**：
 * 面板传 `data.playPageKind`，导出传 `src.playPageKind`。
 *
 * 只要有一处忘了传，就会出现：
 *
 * ```
 * 面板概览：需处理 0          ← 用户看到的
 * 导出文件 summary.warn = 1   ← 排查时唯一能带走的证据
 * ```
 *
 * 那种漂移比"两边都错"更坏 —— 用户会以为面板在说谎。
 */
describe('★★ 净化档位：导出侧必须与面板同源（playPageKind 要传进去）', () => {
  /** 真机那条观测，逐字段照抄（`pluma-log-20261121-043952.json`） */
  const DEAD = { candidates: 0, marked: 0, containerMissing: false, verdict: 'dead' } as const;

  function buildWith(kind?: 'pgc' | 'video' | 'festival' | null) {
    return buildLogExport({
      rows: [],
      logs: [],
      logsMeta: META,
      version: '1.4.0',
      now: new Date(0),
      loading: { status: 'absent', events: [] },
      adClean: DEAD,
      ...(kind === undefined ? {} : { playPageKind: kind }),
      trace: null,
      echo: null,
    });
  }

  it('★★ pgc / festival 页：导出 summary 里不计数那格（净化器没启动），video 页仍计', () => {
    /**
     * ⚠️ 2026-11-23 第三轮用户裁决：`pgc` / `festival` 的净化器**根本没启动**
     * （`content-home.content.ts:93` 的 `kind === 'other'` 早退），
     * 所以那一格不是"判不出"，是"没观测" → **整格不计数**。
     *
     * 本 fixture 的 `loading` 是 `absent`（计 1 个 unknown），所以：
     *   - `pgc` / `festival` → unknown = 1（只剩 loading）
     *   - `video` → unknown = 2（loading + 净化；净化器在 `/video/*` 是真跑的）
     *
     * 这一组比单看 `pgc` 更要紧：导出文件是排查时**唯一能带走的证据**，
     * 它若与面板不同口径，用户会以为面板在说谎。
     */
    for (const kind of ['pgc', 'festival'] as const) {
      const out = buildWith(kind);
      expect(out.summary.factCounts.warn, `${kind} 页的 dead 已降级`).toBe(0);
      expect(out.summary.factCounts.unknown, `${kind} 页净化器没启动 → 整格不计数`).toBe(1);
      expect(out.summary.severity).toBe('unknown'); // loading absent 仍在
    }

    // 对照组：video 页净化器真启动了 → 那一格照常计数
    const video = buildWith('video');
    expect(video.summary.factCounts.warn, 'video 页的 dead 已降级').toBe(0);
    expect(video.summary.factCounts.unknown, 'video 页照常计那一格').toBe(2);
  });

  it('★★ 不传 / 类型未知 → 维持 warn：与面板的向后兼容口径一致', () => {
    for (const [label, kind] of [
      ['不传 kind', undefined],
      ['kind = null', null],
    ] as Array<[string, null | undefined]>) {
      const out = buildWith(kind);
      expect(out.summary.factCounts.warn, `${label} 必须维持 warn`).toBe(1);
    }
  });

  it('★ 反向验证：删掉 buildLogExport 里的 playPageKind 传参 → 导出与面板立刻漂移', () => {
    /**
     * 这条钉的是"漏传会怎样"，而不是"我们传了"。
     *
     * 手法与 `overview.test.ts` 的 `loadOverview()` 同源：把真源码抠出来、
     * 剥类型、交给 `new Function`，只改动那一处传参再跑一遍。
     */
    const src = readFileSync(
      resolve(process.cwd(), 'src/core/diagnostics/export-model.ts'),
      'utf8',
    );
    const ANCHOR = 'src.playPageKind ?? null,';
    expect(src, '导出侧的 playPageKind 传参锚点不见了').toContain(ANCHOR);

    const broken = src.replace(ANCHOR, '/* 反向验证：漏传 playPageKind */');

    type Export = (input: unknown) => { summary: { factCounts: { warn: number } } };

    const run = (source: string): Export => {
      const js = transpileModule(source, {
        compilerOptions: { target: 99, module: 1 },
      }).outputText;
      const bili = { exports: {} as Record<string, unknown> };
      new Function('require', 'module', 'exports', js)(
        (name: string) => {
          if (name === './overview') return { computeOverview, summarizeLogs };
          if (name === './log-level') return { isLogLevel, normalizeLogLevel, sourceGroupOf };
          throw new Error(`意外的 require: ${name}`);
        },
        bili,
        bili.exports,
      );
      return bili.exports.buildLogExport as Export;
    };

    const input = {
      rows: [],
      logs: [],
      logsMeta: META,
      version: 'x',
      now: new Date(0),
      loading: { status: 'absent', events: [] },
      adClean: DEAD,
      playPageKind: 'pgc',
      trace: null,
      echo: null,
    };

    const fixed = run(src)(input);
    const old = run(broken)(input);
    expect(fixed.summary.factCounts.warn, '修好后：pgc 页不报').toBe(0);
    expect(old.summary.factCounts.warn, '漏传 playPageKind → 导出比面板多一条 warn').toBe(1);
  });
});
