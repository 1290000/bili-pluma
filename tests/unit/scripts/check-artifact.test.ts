// @vitest-environment node

/**
 * `scripts/check-artifact.mjs` 的**多 MAIN 入口判据自检**。
 *
 * 2026-12-19 误报根因：manifest 里有两条 `world:'MAIN'` 声明，旧实现
 * `list.find(...).js[0]` 只取第一条（`main-hook-comment-ip.js`），而 PGC 四段
 * 特征串在第二条声明的 `main-hook.js` 里 → 正常产物被判红。误报会让后续
 * 真缺陷也被忽略，所以把"多条入口必须按内容选中携带特征串的那条"固化成测试。
 *
 * 做法：在临时目录造最小 zip（stored 条目）+ `.output/chrome-mv3`，跑真脚本，
 * 断言退出码与输出。测试不碰仓库的 `dist/` / `.output/`。
 */

import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const REPO = process.cwd();
const SCRIPT = join(REPO, 'scripts', 'check-artifact.mjs');
const IP_SCRIPT = 'content-scripts/main-hook-comment-ip.js';
const PGC_SCRIPT = 'content-scripts/main-hook.js';

const SIGNATURES = ['bpx-player-toast-item', 'PromptBar', 'last_play_time', 'play_video_type'];
const PGC_BODY = SIGNATURES.join(' ');

let box = '';

afterEach(() => {
  if (box !== '') rmSync(box, { recursive: true, force: true });
  box = '';
});

/** 把 `{路径: 文本}` 打成最小 zip（全部 stored，校验器只用中央目录定位 / inflate） */
function makeZip(files: Record<string, string>): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;

  for (const [name, text] of Object.entries(files)) {
    const nameBuf = Buffer.from(name, 'utf8');
    const body = Buffer.from(text, 'utf8');
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0, 6); // flags
    local.writeUInt16LE(0, 8); // stored
    local.writeUInt16LE(0, 10); // time
    local.writeUInt16LE(0, 12); // date
    local.writeUInt32LE(0, 14); // crc：校验器不读
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(body.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, nameBuf, body);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4); // made by
    central.writeUInt16LE(20, 6); // needed
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(0, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(body.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30); // extra
    central.writeUInt16LE(0, 32); // comment
    central.writeUInt16LE(0, 34); // disk
    central.writeUInt16LE(0, 36); // internal attrs
    central.writeUInt32LE(0, 38); // external attrs
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuf);

    offset += local.length + nameBuf.length + body.length;
  }

  const centralSize = centrals.reduce((sum, part) => sum + part.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...locals, ...centrals, end]);
}

interface SandboxOptions {
  /** 第一条 MAIN 入口的 js（默认不含 PGC 串） */
  firstJs?: string;
  /** 第二条 MAIN 入口的 js（默认含 PGC 串） */
  secondJs?: string;
  /** zip 里是否放入声明的脚本；删掉用来验"缺文件"判据 */
  includeInZip?: boolean;
  /** zip 里第二条 MAIN 脚本的内容（默认含四段特征串） */
  pgcBody?: string;
  /** .output 里第二条脚本的内容（默认与 zip 相同） */
  outPgcBody?: string;
}

function sandbox(options: SandboxOptions = {}): string {
  const {
    firstJs = IP_SCRIPT,
    secondJs = PGC_SCRIPT,
    includeInZip = true,
    pgcBody = PGC_BODY,
    outPgcBody = PGC_BODY,
  } = options;
  box = mkdtempSync(join(tmpdir(), 'pluma-artifact-'));
  const manifest = {
    icons: { '48': 'icon.png' },
    content_scripts: [
      { world: 'MAIN', js: [firstJs] },
      { world: 'MAIN', js: [secondJs] },
    ],
  };
  const files: Record<string, string> = {
    'manifest.json': JSON.stringify(manifest),
    'icon.png': 'icon',
  };
  if (includeInZip) {
    files[firstJs] = 'comment-ip hook，无 PGC 特征串';
    files[secondJs] = pgcBody;
  }
  mkdirSync(join(box, 'dist'), { recursive: true });
  writeFileSync(join(box, 'dist', 'pluma-1.2.3.zip'), makeZip(files));

  const outDir = join(box, '.output', 'chrome-mv3');
  mkdirSync(dirname(join(outDir, firstJs)), { recursive: true });
  writeFileSync(join(outDir, firstJs), 'comment-ip hook');
  writeFileSync(join(outDir, secondJs), outPgcBody);
  return box;
}

interface RunResult {
  status: number;
  out: string;
}

function runIn(dir: string): RunResult {
  try {
    const out = execFileSync('node', [SCRIPT], { cwd: dir, encoding: 'utf8', stdio: 'pipe' });
    return { status: 0, out };
  } catch (err) {
    const e = err as { status?: number; stdout?: string; stderr?: string };
    return { status: e.status ?? -1, out: `${e.stdout ?? ''}${e.stderr ?? ''}` };
  }
}

describe('check-artifact：manifest 多条 MAIN 入口按内容选', () => {
  it('★ 现状：第一条无特征串、第二条有 → 绿，并点名真正检查的 main-hook.js', () => {
    const { status, out } = runIn(sandbox());
    expect(status).toBe(0);
    expect(out).toContain('MAIN world（2 条声明）');
    expect(out).toContain(`zip 内 ${PGC_SCRIPT} 特征串齐全`);
    expect(out).toContain('与构建产物一致');
  });

  it('⛔ zip 里所有 MAIN 入口都缺 PGC 特征串 → 红（不能静默跳过）', () => {
    const { status, out } = runIn(
      sandbox({ pgcBody: 'no signatures here', outPgcBody: 'no signatures here' }),
    );
    expect(status).toBe(1);
    expect(out).toContain("所有 world:'MAIN' 脚本都没有完整的 PGC 特征串");
  });

  it('⛔ zip 齐全但 .output 那份缺特征串 → 红（两层判据都要守）', () => {
    const { status, out } = runIn(sandbox({ outPgcBody: 'no signatures here' }));
    expect(status).toBe(1);
    expect(out).toContain('缺少这些特征串');
    expect(out).toContain('play_video_type');
  });

  it('⛔ 声明的 MAIN 文件没进 zip → 红（每条入口都存在才算完整）', () => {
    const { status, out } = runIn(sandbox({ includeInZip: false }));
    expect(status).toBe(1);
    expect(out).toContain('zip 里没有这个文件');
  });
});
