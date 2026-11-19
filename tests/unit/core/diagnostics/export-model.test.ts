/** 导出脱敏与文件名的门禁（写入侧与导出侧共用同一份纯逻辑） */

import { describe, expect, it } from 'vitest';

import {
  buildLogFileName,
  redactForExport,
} from '../../../../src/core/diagnostics/export-model';

describe('redactForExport', () => {
  it('剥掉 ? 之后的 query', () => {
    expect(redactForExport('/x/player/wbi/playurl?foo=1&bar=2')).toBe('/x/player/wbi/playurl');
  });

  it('★凭据词形全部脱敏（token / sign / upsig / uparams / w_rid / SESSDATA）', () => {
    const input =
      'token=abc123 sign=dead upsig=beef uparams=1 w_rid=cafe SESSDATA=xyz ' +
      '"upsig":"secret-value"';
    const out = redactForExport(input);
    for (const secret of ['abc123', 'dead', 'beef', 'cafe', 'xyz', 'secret-value']) {
      expect(out).not.toContain(secret);
    }
    expect(out).toContain('[redacted]');
  });

  it('完整 URL 只留 hostname，账号 ID 不留明文', () => {
    const out = redactForExport(
      'https://api.example.com/x/playurl?upsig=secret dedeUserId=123456 primaryMid=654321',
    );
    expect(out).toContain('[url:api.example.com]');
    expect(out).not.toContain('upsig=secret');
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
