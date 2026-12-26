#!/usr/bin/env node
/**
 * 打包发布产物 —— 产出**一个** zip（+ `BUILD.md` 构建凭证）。
 *
 * ## 规范来源（不要在脚本里另立一套）
 *
 * - 命名 / 结构 / 安装说明全文：`docs/guides/releasing.md`
 * - 为什么这么分发：`docs/decisions/0018-ship-built-artifacts.md`
 *
 * 本脚本只负责**执行**那些规范，并把该报的错报出来。
 *
 * ## 产物
 *
 * ```
 * dist/pluma-<ver>.zip   构建产物，manifest.json 在根，可直接加载
 * dist/BUILD.md          构建凭证（commit / wxt 版本 / 产物逐文件 sha256）
 * dist/release-notes.md  Release 正文
 * ```
 *
 * ## 为什么不再打 `-with-source.zip`（2026-11-17）
 *
 * Release 页**自带 `Source code` 归档**（tag 的完整快照），可验证性没丢；
 * 而带源码包的体积是轻量版的 7 倍，多出来的只有"两份东西在一个包里"这点便利。
 * 决策记录见 `docs/decisions/0018-ship-built-artifacts.md` 文末的修订。
 *
 * `BUILD.md` **仍然生成**，但只留在 `dist/`（不进 zip、不上传）：clean-tree 门与
 * 新鲜度门的意义就是"这份产物对应哪个 commit"，那份记录对维护者仍然有用。
 *
 * ## 为什么脚本要做这么多自检
 *
 * 打包是**只在发版时跑一次**的动作，所以"跑过一次就好了"的错觉最强。
 * 而它的失败方式是静默的：zip 里多一层目录 → 用户报"清单文件缺失"；
 * 版本号不一致 → 用户装了两个版本却被当成同一个。
 * 这些错误人不会在发布那一刻发现，只会在用户抱怨时发现。
 * 所以宁可在打包时就红。
 *
 * ## 用法
 *
 * ```bash
 * node scripts/package.mjs            # 打包
 * node scripts/package.mjs --dry-run  # 只自检，不写文件
 * ```
 *
 * 退出码：0 成功｜1 自检未通过｜2 脚本自身出错
 */

import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';

const ROOT = process.cwd();
const BUILD_DIR = join(ROOT, '.output', 'chrome-mv3');
const DIST_DIR = join(ROOT, 'dist');
const MANIFEST = join(BUILD_DIR, 'manifest.json');
const PKG = join(ROOT, 'package.json');

/** 无论在哪一层，出现这些目录名就直接判失败（构建产物里绝不该有它们） */
const FORBIDDEN_DIRS = ['node_modules', '.git', '.workbuddy-ai', 'coverage', '.output'];

const problems = [];
// 唯一的告警通道是 `fail()`（problems）—— 没有「记一条 note 继续」这条路了：
// 源码版取消后，白名单缺失那类「可选条目不存在」的场景一并消失。

function fail(what, why) {
  problems.push({ what, why });
}

/** 读版本号，并核对两处一致 —— 这是最容易漂移的地方 */
async function readVersion() {
  const manifest = JSON.parse(await readFile(MANIFEST, 'utf8'));
  const pkg = JSON.parse(await readFile(PKG, 'utf8'));

  if (manifest.version !== pkg.version) {
    fail(
      '版本号不一致',
      `manifest.version = ${manifest.version}，package.json version = ${pkg.version}\n` +
        '    两处必须相同（wxt.config.ts 的 manifest.version 与 package.json 由发布流程同步）。',
    );
  }

  const v = manifest.version;
  /**
   * Chrome 的 manifest.version 每段上限 65535。
   * 日期类方案（20261026）会直接超限装不上，这里提前拦。
   */
  for (const seg of String(v).split('.')) {
    const n = Number(seg);
    if (!Number.isInteger(n) || n < 0 || n > 65535) {
      fail('版本号不合法', `"${seg}" 超出 0..65535（Chrome 扩展版本号规范）`);
    }
  }
  return v;
}

/** 递归收集文件（相对 BUILD_DIR），用于校验扁平结构 */
async function walkFiles(dir, base = dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walkFiles(full, base)));
    else out.push(relative(base, full).split('\\').join('/'));
  }
  return out;
}

/**
 * 安装说明全文。
 *
 * ## ⚠️ 文案**不在这里**，在 `assets/install-readme.txt`
 *
 * 第一版是把整段文案内嵌在这个函数里的（2026-10-27）。那造成同一个问题：
 * `releasing.md` 里展示了一份全文，脚本里又存一份 —— **改文档不会改产物**。
 * 这正是本项目反复踩的「两处各写一份，最后必然不一样」。
 *
 * 现在只有一个真相源：`assets/install-readme.txt`。`releasing.md` 只引用它，
 * 脚本只读它。改文案只需改那一个文件。
 *
 * 占位符 `{{VERSION}}` 在这里替换成实际版本号 —— 文案里要写版本，
 * 但版本号是打包时才知道的，所以不能硬编码进 txt。
 */
async function buildInstallReadme(version) {
  const tpl = await readFile(join(ROOT, 'assets', 'install-readme.txt'), 'utf8');
  if (!tpl.includes('{{VERSION}}')) {
    fail(
      'assets/install-readme.txt 缺少 {{VERSION}} 占位符',
      '安装说明标题要带版本号。没有占位符就意味着版本号写死在里面了，必然过期。',
    );
    return tpl;
  }
  return tpl.split('{{VERSION}}').join(version);
}

/**
 * 从 `CHANGELOG.md` 抽出某个版本的小节。
 *
 * ## 为什么需要它（2026-10-27）
 *
 * 原来的 `releaseNotes()` 是**整段硬编码**的模板，只有版本号会变 ——
 * 于是 1.0.0 的 Release 正文和 0.9.0 除了版本号一模一样，
 * **完全看不到"这一版改了什么"**。
 *
 * 用户直接指出：「那后面推送 1.0.0 或者 1.5.0 的时候
 * Release 里的内容不是应该写清楚一些 CHANGE 的吗？」
 *
 * 所以改成：**「本版内容」来自 CHANGELOG，其余（下载/怎么用/边界）来自模板。**
 * CHANGELOG 成为"这个版本有什么"的唯一真相。
 *
 * @param changelog 全文
 * @param version 版本号，如 `0.9.0`（对应 CHANGELOG 里的 `## 0.9.0`）
 * @returns 该版本的正文（不含 `## 0.9.0` 这一行本身）；找不到返回 null
 */
function extractChangelogSection(changelog, version) {
  const lines = changelog.split('\n');

  const start = lines.findIndex((l) => l.trim() === `## ${version}`);
  if (start < 0) return null;

  // 到下一个二级标题为止（或文件末尾）
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^##\s/.test(lines[i])) {
      end = i;
      break;
    }
  }

  // 去掉末尾的分隔线与空行
  const body = lines.slice(start + 1, end);
  while (
    body.length > 0 &&
    (body[body.length - 1].trim() === '' || body[body.length - 1].trim() === '---')
  ) {
    body.pop();
  }

  // 子节降一级 —— 它们要挂在「本版内容」下面用 ### 会和它平级，看不出从属关系
  return body.join('\n').replace(/^### /gm, '#### ').trim();
}

/**
 * Release 说明。
 *
 * **结构：**「本版内容」← CHANGELOG；「下载 / 怎么用」← 本模板。
 * 判据：**会不会随版本变？** 会变的放 CHANGELOG，不变的放这里。
 *
 * ⚠️ **不要再往模板里加「边界」「许可证」这类产品常量**（2026-10-29 删掉的）。
 * `releasing.md` 写明这类东西的权威位置是根 README —— 两处各写一份必然漂移，
 * 而且同样的内容在 `安装说明.txt` 里已经有第三份了。
 * 规范说明见 `docs/guides/release-notes-template.md`。
 *
 * ⚠️ **也不要有「校验和」一节**（2026-10-30 删掉的）。sha256 每次重打包都会变
 * （zip 容器的时间戳不进哈希表，但产物字节会随 commit 变），写进 Release 正文
 * 只会让"发了又改"变得尴尬。校验和的价值在**可独立核对**，而那件事由
 * `dist/BUILD.md`（维护者手里的凭证）与 `scripts/check-artifact.mjs`（产物结构）
 * 分别保证，不需要在 Release 页展示。
 */
async function releaseNotes(version) {
  const changelog = await readFile(join(ROOT, 'CHANGELOG.md'), 'utf8');
  const section = extractChangelogSection(changelog, version);

  if (section === null) {
    /**
     * 这里**不能只 `fail()`** —— `problems` 数组在更早的步骤就被检查完了，
     * 而 releaseNotes() 在打包末尾才调用，`fail()` 记下的问题没人看。
     *
     * 实测：把 CHANGELOG 的 `## 0.9.0` 改成 `## 9.9.9` 后，脚本仍然「打包完成」，
     * 只是 Release 正文里的「本版内容」变成空的。这种事必须硬失败。
     */
    throw new Error(
      `CHANGELOG.md 里找不到 "## ${version}" 这一节。` +
        '打 tag 前必须先写 CHANGELOG，否则 Release 正文的「本版内容」会是空的。',
    );
  }

  return `## Pluma ${version}

画质 · 净化 · 美化 · 线路诊断 —— B站 网页扩展（Chrome / Edge）。

### 本版内容

${section}

### 安装

1. 下载 \`pluma-${version}.zip\`，解压到**固定文件夹**（以后更新会覆盖这里）
2. 打开 \`edge://extensions\`（Chrome 用 \`chrome://extensions\`），开启「开发者模式」
3. 点「加载解压缩的扩展」，选中解压出的文件夹
4. 打开任意 B站 页面，点击 Pluma 入口（顶栏右侧 Pluma 按钮或右上角悬浮胶囊）—— 面板会展开，登录和设置都在那里

需要 Chrome 120+ 或 Edge。未经过商店签名，仅供学习交流使用。
从源码构建：\`pnpm install && pnpm build\`，加载 \`.output/chrome-mv3\`。
`;
}

/**
 * ## 为什么自己写 zip，不调系统 `tar` / `zip`（2026-10-27）
 *
 * 原来的实现调 `tar --force-local -a -c -f out.zip`（Windows）或 `zip -r`
 * （其他平台）。**这台机器上两个都不能用**：
 *
 * - 没有 `zip` 命令（`command not found`）
 * - `tar -a` 按扩展名选格式时，**exit code 是 0，但产出的 zip 全是 0 字节**，
 *   只有开头留了个 `./`。`unzip -l` 报 `End-of-central-directory signature
 *   not found`。
 *
 * 最要命的是**它不报错**：脚本照样打印「自检通过」，用户拿到的是坏包。
 *
 * 所以：自己按 ZIP 规范写，写完再用自己的解析器验一遍。
 * 不压缩（stored，method=0）就够用 —— 扩展产物本来就不大，
 * 少一个 zlib 依赖少一处出错可能。
 *
 * 格式参考 PKWARE APPNOTE.TXT：本地头(30B) + 文件名 + 数据，
 * 中央目录项(46B) + 文件名，末尾 EOCD(22B)。
 */

/** ZIP 用 CRC-32（IEEE 802.3） */
function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let k = 0; k < 8; k++) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** 收集目录下所有文件，返回 `{ name, data }[]`。`name` 用 `/` 分隔 */
async function collectFiles(rootDir, prefix = '') {
  const out = [];
  const entries = await readdir(rootDir, { withFileTypes: true });
  for (const e of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const abs = join(rootDir, e.name);
    const name = prefix ? `${prefix}/${e.name}` : e.name;
    if (e.isDirectory()) {
      out.push(...(await collectFiles(abs, name)));
    } else if (e.isFile()) {
      out.push({ name, data: await readFile(abs) });
    }
    // 符号链接与其他类型一律跳过：分发包里不该有
  }
  return out;
}

/**
 * 生成 zip 的 Buffer。
 *
 * @param files `{ name, data }[]`，`name` 是 zip 内路径
 */
function buildZip(files) {
  const parts = [];
  const central = [];
  let offset = 0;

  for (const { name, data } of files) {
    const nameBuf = Buffer.from(name, 'utf8');
    const crc = crc32(data);

    // ---- 本地文件头 30 字节 ----
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); // 签名
    local.writeUInt16LE(20, 4); // 解压所需版本 2.0
    local.writeUInt16LE(0x0800, 6); // bit11 = UTF-8 文件名（中文路径必须）
    local.writeUInt16LE(0, 8); // method 0 = stored，不压缩
    local.writeUInt16LE(0, 10); // 修改时间
    local.writeUInt16LE(0x21, 12); // 修改日期 1980-01-01（固定值，保证可复现）
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18); // 压缩后大小（stored 时相等）
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28); // extra 长度
    parts.push(local, nameBuf, data);

    // ---- 中央目录项 46 字节 ----
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); // 签名
    ch.writeUInt16LE(20, 4); // 创建者版本
    ch.writeUInt16LE(20, 6); // 解压所需版本
    ch.writeUInt16LE(0x0800, 8);
    ch.writeUInt16LE(0, 10);
    ch.writeUInt16LE(0, 12);
    ch.writeUInt16LE(0x21, 14);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(data.length, 20);
    ch.writeUInt32LE(data.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt16LE(0, 30); // extra
    ch.writeUInt16LE(0, 32); // comment
    ch.writeUInt16LE(0, 34); // 起始磁盘号
    ch.writeUInt16LE(0, 36); // 内部属性
    ch.writeUInt32LE(0, 38); // 外部属性
    ch.writeUInt32LE(offset, 42); // 本地头偏移
    central.push(ch, nameBuf);

    offset += local.length + nameBuf.length + data.length;
  }

  const centralBuf = Buffer.concat(central);

  // ---- EOCD 22 字节 ----
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20); // 注释长度

  return Buffer.concat([...parts, centralBuf, end]);
}

/**
 * 自检：读回刚写的 zip，确认结构完整。
 *
 * **光靠 `writeFile` 成功不算数** —— 原来 `tar` 的失败方式就是
 * "exit 0 + 坏文件"。这里按 ZIP 结构真正解析一遍：
 * 找 EOCD → 定位中央目录 → 核对条目数与每个本地头签名。
 *
 * @returns 条目名列表；结构不对时抛错
 */
function verifyZip(buf, expectCount) {
  if (buf.length < 22) throw new Error(`zip 只有 ${String(buf.length)} 字节，太短`);

  // EOCD 在末尾，可能带注释；从后往前找签名
  let eocd = -1;
  for (let i = buf.length - 22; i >= 0; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('找不到 EOCD 签名（文件不是合法 zip）');

  const count = buf.readUInt16LE(eocd + 10);
  if (count !== expectCount) {
    throw new Error(`中央目录条目数 ${String(count)}，期望 ${String(expectCount)}`);
  }

  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (cdOffset >= buf.length) throw new Error('中央目录偏移越界');

  const names = [];
  let p = cdOffset;
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) {
      throw new Error(`第 ${String(i + 1)} 个中央目录项签名不对（偏移 ${String(p)}）`);
    }
    const nameLen = buf.readUInt16LE(p + 28);
    const localOffset = buf.readUInt32LE(p + 42);
    if (buf.readUInt32LE(localOffset) !== 0x04034b50) {
      throw new Error(`第 ${String(i + 1)} 项的本地头签名不对`);
    }
    names.push(buf.subarray(p + 46, p + 46 + nameLen).toString('utf8'));
    p += 46 + nameLen + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  return names;
}

/**
 * 把目录打成 zip 并**当场验证**。
 *
 * @param topDir 非空时，所有条目放在这层目录下。
 *   **必须给**：解压后会得到一个规整的文件夹，
 *   而不是把 manifest.json 撒在用户的下载目录里。
 *   安装说明也因此能写死"选哪一个文件夹"。
 */
async function zipDir(cwd, outFile, topDir) {
  const files = await collectFiles(cwd);
  if (files.length === 0) throw new Error('目录是空的，拒绝打包');

  const entries = topDir ? files.map((f) => ({ ...f, name: `${topDir}/${f.name}` })) : files;
  const buf = buildZip(entries);

  await writeFile(outFile, buf);

  // 写完立刻验，坏包不能流到产物目录
  const names = verifyZip(buf, entries.length);
  if (names.length !== entries.length) throw new Error('自检条数不一致');
  if (topDir && !names.every((n) => n.startsWith(`${topDir}/`))) {
    throw new Error('自检：条目没有全部落在顶层目录下');
  }
  return names;
}

async function sha256(file) {
  const buf = await readFile(file);
  return createHash('sha256').update(buf).digest('hex');
}

/** 读 git 输出；失败时抛错，由调用方决定怎么报。 */
function gitOutput(args) {
  return execFileSync('git', args, {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

/** 递归找「最新修改时间」的文件，用于判断 `.output` 是否比源码旧。 */
async function newestMtime(p) {
  const s = await stat(p);
  const rel = relative(ROOT, p).split('\\').join('/');
  if (!s.isDirectory()) return { path: rel, mtime: s.mtimeMs };

  let newest = { path: rel, mtime: 0 };
  for (const e of await readdir(p, { withFileTypes: true })) {
    const child = await newestMtime(join(p, e.name));
    if (child.mtime > newest.mtime) newest = child;
  }
  return newest;
}

/**
 * G6 自检：git 可用 + 工作区干净 + `.output` 不比源码旧。
 *
 * ## 为什么必须在这里红
 *
 * `BUILD.md` 要记录「这份 zip 由哪个 commit 构建」。如果工作区是脏的，
 * 或者 `.output` 是旧构建，那么 ZIP 里的字节**不等于任何一个 commit** ——
 * 凭证只会说谎，比没有凭证更糟（它会让人相信一个假的对应关系）。
 *
 * 1.0.0 实测就是先打包（22:15）、后提交 CHANGELOG（22:16）：
 * zip 对应的是一个不存在的 commit 状态。
 *
 * @returns {Promise<string | null>} commit；自检失败返回 null（问题已记入 problems）
 */
async function checkProvenanceInputs() {
  let commit;
  try {
    commit = gitOutput(['rev-parse', 'HEAD']);
  } catch {
    fail(
      '无法读取 git commit',
      '不能用 git 记录 provenance。确认这是 git 仓库，且 git 在 PATH 里。',
    );
    return null;
  }
  if (!/^[0-9a-f]{40}$/.test(commit)) {
    fail('git rev-parse HEAD 返回的不是 40 位 commit', `实际：${commit}`);
    return null;
  }

  let status;
  try {
    // --untracked-files=all：未跟踪的新文件也算脏（它们可能正是产物缺的那部分）
    status = gitOutput(['status', '--porcelain', '--untracked-files=all']);
  } catch {
    fail('无法读取 git status', '工作区状态未知，不能证明产物 = 源码。');
    return null;
  }
  if (status !== '') {
    fail(
      '工作区不干净（G6 clean-tree 门）',
      'BUILD.md 要记录 commit，脏工作区意味着 zip 里的源码不等于任何 commit。\n' +
        '    先提交（或 stash）再打包。未提交改动：\n' +
        status
          .split('\n')
          .map((l) => `      ${l}`)
          .join('\n'),
    );
    return null;
  }

  const inputs = [
    'src',
    'entrypoints',
    'public',
    'wxt.config.ts',
    'package.json',
    'tsconfig.json',
    'pnpm-lock.yaml',
  ];
  let newest = { path: '', mtime: 0 };
  for (const rel of inputs) {
    const abs = join(ROOT, rel);
    if (!existsSync(abs)) continue;
    const m = await newestMtime(abs);
    if (m.mtime > newest.mtime) newest = m;
  }

  const manifestStat = await stat(MANIFEST);
  if (newest.mtime > manifestStat.mtimeMs) {
    fail(
      '.output 比源码旧（G6 新鲜度门）',
      `最新输入：${newest.path}（${new Date(newest.mtime).toISOString()}）\n` +
        `    manifest.json：${new Date(manifestStat.mtimeMs).toISOString()}\n` +
        '    先重新构建，否则 zip 里的产物不是这份源码构建的。',
    );
    return null;
  }

  return commit;
}

/**
 * G6.5：**历史泄漏门**（2026-11-19 加）。
 *
 * ## 为什么这一项必须在这里，而不能只在 verify 里
 *
 * `verify` 跑的 `secrets` 只看**当前已跟踪文件**（`--staged` 看 diff，`--tracked` 看索引）。
 * 它答的问题是"**现在**仓库里有没有敏感值"，答不了"**历史**里有没有"。
 *
 * 而 2026-11-19 的真实事故正是后者：5 个文件、91 处完整 `upsig` 签名
 * 早在 v0.9.0 之前就进了历史，当前索引里**一个都不剩**（都 `git rm --cached` 了），
 * 所以 `verify` 一直是绿的 —— 只要有人 `git show <旧提交>` 就能取出它们。
 *
 * ## 为什么放在打包时，不放进 verify
 *
 * 放进 `verify --fast` 会让"改一行文档"也等一次历史扫描，
 * 最后必然被人 `--no-verify` 掉 —— 那就又回到"防线形同虚设"。
 *
 * 打包是**不可逆的节点**：zip 一旦上传到 Release，用户就开始下载，
 * 此时再发现历史里有凭据，代价已经不是成本问题而是"东西已经出去了"。
 *
 * ## 为什么现在不慢了（增量水印）
 *
 * 原来这次扫描是 **29 秒全量**（404 提交 / 5079 个对象）。但其中 91 处是
 * **静态**的既有基线，每次原样再报一遍 —— 纯重复劳动。
 *
 * 现在 `check-secrets.mjs` 把「上次已验证的提交」记进 `.git/pluma-secrets-watermark`，
 * 只扫 `水印..HEAD`，实测 **0.3–0.9 秒**。水印缺失或失效时自动退回全量。详见该脚本头部注释。
 *
 * ## 为什么不能只靠 pre-commit 钩子
 *
 * 钩子只管正常 `commit` / `commit --amend`。实测这几种**都不跑** pre-commit：
 * `cherry-pick`、`merge --no-ff`、`rebase`；而新 clone 之后
 * `core.hooksPath` 是空的（本地配置，不进版本控制）。
 * 所以"未来的提交有钩子"这个假设不成立，历史门不能省。
 *
 * ## 为什么红了必须是 hard fail
 *
 * 历史泄漏无法靠"改文件"补救 —— 它要么接受，要么重写历史
 * （见 `docs/guides/security-notes.md`）。这是**用户决策，不是打包脚本能替的**。
 * 所以要停下来让人明确选择，不能给一个"跳过继续"的软提醒。
 *
 * @returns {Promise<boolean>} 通过返回 true；失败已记入 problems 并返回 false
 */
async function checkHistorySecrets() {
  try {
    execFileSync(process.execPath, ['scripts/check-secrets.mjs', '--history'], {
      cwd: ROOT,
      stdio: ['ignore', 'ignore', 'pipe'],
      timeout: 180_000,
    });
    process.stdout.write('✅\n');
    return true;
  } catch (err) {
    process.stdout.write('❌\n');
    const e = /** @type {{ status?: number, stderr?: Buffer|string, killed?: boolean }} */ (err);
    const detail = typeof e.stderr === 'string' ? e.stderr : (e.stderr?.toString('utf8') ?? '');

    if (e.killed) {
      fail(
        '历史泄漏扫描超时（180s）',
        '`check-secrets --history` 没在 180 秒内结束。\n' +
          '    先单独跑一次看它卡在哪：node scripts/check-secrets.mjs --history',
      );
      return false;
    }

    fail(
      '历史里含敏感信息（G6.5 门）',
      '当前索引是干净的，但**历史提交里仍能取出来** —— 改文件修不好这个。\n' +
        '    两条路，选一条（都要人决策，脚本不替你选）：\n' +
        '      · 接受现状：在 docs/guides/security-notes.md 的「触发条件」里记下这一次，\n' +
        '        并确认签名已过期（读 deadline 与当前时间比）\n' +
        '      · 洗历史：按 security-notes.md 里已验证过的 filter-branch 脚本走，代价要认\n' +
        '    扫描输出：\n' +
        detail
          .split('\n')
          .filter((l) => l.trim() !== '')
          .map((l) => `      ${l}`)
          .join('\n'),
    );
    return false;
  }
}

/**
 * 生成 `BUILD.md` —— 构建凭证（这份 zip 由哪个 commit、哪些字节构成）。
 *
 * ## 它现在去哪（2026-11-17）
 *
 * 只写到 `dist/BUILD.md`，**不进 zip、不上传**（`-with-source.zip` 已取消）。
 * 留着它的理由：clean-tree 门与新鲜度门的意义就是"产物对应哪个 commit"，
 * 这份记录对维护者排查"用户装的到底是哪一版"仍然有用。
 * 代价（第三方失去"一眼看到 commit"的入口）写在 ADR 0018 的 2026-11-17 修订里。
 *
 * ## ⚠️ 为什么 `extDir` 传 staging，而不是 `.output/chrome-mv3`（2026-11-19 修）
 *
 * 1.4.0 的包实测是 28 个 zip 条目，这张表只有 27 行 —— 少的正是 `安装说明.txt`。
 * 原因不在哈希，在**执行顺序**：说明文件是在 `cp` 到 staging **之后**才写进去的，
 * `.output/chrome-mv3` 里从来没有它。那时这里扫的是 `BUILD_DIR`，于是下面那句
 * 「针对 zip 内相对路径（真正进包的字节）」是假的：第三方拿这张表逐条核 zip，
 * 会得出「有一个文件不在表内」，看起来像包被篡改。
 *
 * 现在扫 staging —— 它就是要被压进 zip 的那棵目录树（`.output` 的内容 + 安装说明），
 * 表和 zip 条目因此天然一一对应。调用点还有一条断言把这件事钉死
 * （表行数必须等于 `zipDir()` 返回的条目数），别再把它改回去吧。
 *
 * @param opts.extDir 要计算哈希的目录 —— **传 staging，不要传 `.output/chrome-mv3`**。
 *   安装说明是在复制到 staging 之后才写的，`.output/` 里没有它；只扫 `.output/`
 *   必然漏掉一个真正进包的文件，而漏掉的那个恰恰是用户第一眼会打开的那个。
 * @returns {Promise<string>} Markdown 文本
 */
async function buildProvenance({ version, commit, extDir }) {
  const files = (await walkFiles(extDir)).sort();
  const rows = [];
  for (const rel of files) {
    const buf = await readFile(join(extDir, rel));
    rows.push(`| ${createHash('sha256').update(buf).digest('hex')} | ${rel} |`);
  }

  const lockHash = createHash('sha256')
    .update(await readFile(join(ROOT, 'pnpm-lock.yaml')))
    .digest('hex');
  const wxtVersion = JSON.parse(
    await readFile(join(ROOT, 'node_modules', 'wxt', 'package.json'), 'utf8'),
  ).version;

  return [
    '# BUILD PROVENANCE',
    '',
    '> 由 `scripts/package.mjs` 生成。逐文件哈希覆盖 **zip 内的全部条目**（含 `安装说明.txt`），',
    '> 表里的相对路径与 zip 内路径逐字相同；下方「zip 条目数」等于表行数，也等于 zip 的中央目录条目数。',
    '> 不在表内的只有两样，都不是 zip 条目：`BUILD.md` 自身，以及 zip 容器的时间戳。',
    '',
    `- 版本：${version}`,
    `- 提交：${commit}`,
    '- 工作区：clean',
    '- 构建命令：`node node_modules/wxt/bin/wxt.mjs build`',
    `- Node：${process.version}`,
    `- wxt：${wxtVersion}`,
    `- pnpm-lock.yaml sha256：${lockHash}`,
    `- zip 条目数：${String(files.length)}`,
    '',
    '## 产物逐文件 sha256',
    '',
    '| sha256 | 相对路径 |',
    '| --- | --- |',
    ...rows,
    '',
  ].join('\n');
}

async function sizeOf(file) {
  const s = await stat(file);
  return `${(s.size / 1024).toFixed(0)} KB`;
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');

  // ── 1. 构建产物必须存在 ──
  if (!existsSync(MANIFEST)) {
    console.error(`找不到 ${MANIFEST}\n先跑 \`pnpm build\`（或 node_modules/.bin/wxt build）。`);
    process.exit(2);
  }

  // ── 2. 自检：扁平结构 ──
  const files = await walkFiles(BUILD_DIR);
  if (!files.includes('manifest.json')) {
    fail(
      'manifest.json 不在构建产物根目录',
      '浏览器靠根目录的 manifest.json 识别扩展。「加载解压缩的扩展」只认这一层。',
    );
  }

  for (const forbidden of FORBIDDEN_DIRS) {
    if (files.some((f) => f.split('/').includes(forbidden))) {
      fail(`构建产物里含 ${forbidden}/`, '这是源码/依赖目录，不该出现在可加载的产物里。');
    }
  }

  // ── 3. 自检：版本号 ──
  const version = await readVersion();

  // ── 3b. G6 provenance 前置：git 可用 + 工作区干净 + .output 不比源码旧 ──
  const commit = await checkProvenanceInputs();

  // ── 3c. G6.5 历史泄漏门：当前索引干净 ≠ 历史干净 ──
  //
  // 放在 clean-tree 门之后：工作区脏的时候本来就不该继续，
  // 让它先报更具体的那条错（脏文件列表），不要用 29 秒的历史扫描盖住它。
  //
  // 先打一行进度：增量扫约 1 秒，但**首次 / 历史被 rewrite 时退回全量要 29 秒**。
  // 不退化的路径一闪而过，退化的路径原来是静默半分钟、人以为挂了（2026-11-19 实跑发现）。
  // 两种都提示一下，人不用猜现在是哪种 —— 具体扫了多少由 check-secrets 自己打印。
  //
  // ⚠️ 不要在这里写死提交数。我最初写了「404 个提交」，两个提交之后就过期了。
  if (commit !== null) {
    process.stdout.write('[package] 扫描提交历史（增量约 1s，全量约 30s）… ');
    await checkHistorySecrets();
  }

  // ── 4. 产物命名 ──
  const lightName = `pluma-${version}.zip`;

  /**
   * zip 内**不包顶层目录**，`manifest.json` 直接放在 zip 根。
   *
   * ## 为什么（2026-10-27 实测推翻前一版做法）
   *
   * 我一度在这里加了一层 `pluma-<版本>/`，理由是"解压后只有一个文件夹可选中"。
   * **实测发现那是错的**：Windows 资源管理器「全部解压」时，
   * **总是先用 zip 文件名建一层目录**，再按 zip 内结构展开。于是变成
   *
   *     pluma-0.9.0.zip  →  pluma-0.9.0/pluma-0.9.0/manifest.json   ← 两层
   *
   * 用户选外层就报「清单文件丢失或不可读取」，必须再点进去一层才对。
   *
   * 平铺之后 Windows 解压得到恰好一层：
   *
   *     pluma-0.9.0.zip  →  pluma-0.9.0/manifest.json                ← 一层 ✅
   *
   * **代价**：极少数情况下用户「解压到当前文件夹」会把文件散出来。
   * 但那是用户主动选择的行为，且安装说明里写了判据（那层应能看到 manifest.json）。
   * 相比之下"每个用 Windows 的人都踩两层"是必然而非偶然。
   *
   * ⚠️ **不要再用 zip 内目录去控制解压后的层级** —— 那层名字由解压工具决定，不由我们决定。
   */
  const TOP_DIR = '';

  if (problems.length > 0) {
    console.error(`\n[package] ❌ 自检未通过（${String(problems.length)} 项）\n`);
    for (const p of problems) console.error(`  ${p.what}\n    ${p.why}\n`);
    process.exit(1);
  }

  console.log(`[package] 版本 ${version} · ${String(files.length)} 个文件 · 自检通过`);

  if (dryRun) {
    console.log('[package] --dry-run：不写文件');
    return;
  }

  // ── 5. 打轻量版：直接压 staging 内容（manifest.json 在 zip 根，理由见 TOP_DIR） ──
  await rm(DIST_DIR, { recursive: true, force: true });
  await mkdir(DIST_DIR, { recursive: true });

  /**
   * 安装说明要写进**构建产物目录之外**，否则会污染 `.output/`。
   * 做法：先复制一份到临时 staging 目录，再往 staging 里加说明文件。
   */
  const staging = join(DIST_DIR, '.staging-light');
  await cp(BUILD_DIR, staging, { recursive: true });
  const readmeText = await buildInstallReadme(version);
  if (problems.length > 0) {
    console.error(`\n[package] ❌ 安装说明有误（${String(problems.length)} 项）\n`);
    for (const p of problems) console.error(`  ${p.what}\n    ${p.why}\n`);
    process.exit(1);
  }
  await writeFile(join(staging, '安装说明.txt'), readmeText, 'utf8');
  const zipNames = await zipDir(staging, join(DIST_DIR, lightName), TOP_DIR);

  // ── 6. 构建凭证：只写 dist/，不进 zip、不上传（见文件头） ──
  //
  // ⚠️ 顺序是硬要求，不是风格问题（2026-11-19 修）：必须在 `zipDir` 之后、
  // `rm(staging)` 之前，且**扫 staging**。
  // 原来的顺序是「压完 zip → 删 staging → 扫 `.output`」，于是 1.4.0 的包
  // 有 28 个条目、表里只有 27 行，漏的就是复制到 staging 之后才写的安装说明。
  // 下面那条断言是给未来的自己留的绊线：少一个就红，别调回去。
  const provenance = await buildProvenance({ version, commit, extDir: staging });
  const tableNames = provenance
    .split('\n')
    .map((l) => /^\| [0-9a-f]{64} \| (.+) \|$/.exec(l))
    .filter((m) => m !== null)
    .map((m) => m[1]);

  // 表行数必须等于 zip 中央目录条目数 —— 相等才说明「表覆盖了真正进包的每一个字节」。
  // 这条只有真的能拦住问题才有意义，所以它比的是 `zipDir()` 的返回值
  // （从压好的 zip 里解析出来的条目名），不是 staging 的文件数：
  // 后者在「写 staging 和扫 staging 两边一起改错」时会一起错，等于没守。
  //
  // 顺带按**条目名**比，不只看条数：将来若有人让表里多一个 `foo.txt`、
  // 少一个 `bar.txt`（条数正好相等），逐条核对的第三方同样会以为包被篡改。
  // 表里记的是**相对路径**（`walkFiles` 相对 staging），zip 条目名可能带 `TOP_DIR` 前缀。
  // 现在 TOP_DIR 是空串（理由见上），两者逐字相同；但把前缀剥掉的写法让这条断言
  // 在将来真的加回顶层目录时不会假红 —— 假红会让人把断言删掉，那就什么都没守住。
  const stripTop = (n) => (TOP_DIR ? n.slice(TOP_DIR.length + 1) : n);
  const zipRel = zipNames.map(stripTop);

  const missingFromTable = zipRel.filter((n) => !tableNames.includes(n));
  const extraInTable = tableNames.filter((n) => !zipRel.includes(n));

  if (missingFromTable.length > 0 || extraInTable.length > 0) {
    fail(
      'BUILD.md 的哈希表与 zip 条目不一致',
      `表内 ${String(tableNames.length)} 行，zip 里 ${String(zipNames.length)} 个条目。\n` +
        '    表必须覆盖 zip 内的**每一个**条目，否则第三方逐条核对时会以为包被篡改。\n' +
        '    `buildProvenance()` 的 extDir 必须传 staging（含安装说明），且在 zipDir 之后、rm(staging) 之前调用。\n' +
        `    zip 里有、表里漏掉：${missingFromTable.join('、') || '无'}\n` +
        `    表里有、zip 里没有：${extraInTable.join('、') || '无'}`,
    );
    console.error(`\n[package] ❌ ${String(problems.length)} 项自检未通过\n`);
    for (const p of problems) console.error(`  ${p.what}\n    ${p.why}\n`);
    process.exit(1);
  }

  await rm(staging, { recursive: true, force: true });
  await writeFile(join(DIST_DIR, 'BUILD.md'), provenance, 'utf8');

  // ── 7. Release 说明 ──
  await writeFile(join(DIST_DIR, 'release-notes.md'), await releaseNotes(version), 'utf8');

  // ── 8. 报告 ──
  const light = join(DIST_DIR, lightName);
  console.log('');
  console.log(
    `  ${lightName.padEnd(36)} ${(await sizeOf(light)).padStart(9)}  sha256:${await sha256(light)}`,
  );
  console.log(`  ${'BUILD.md'.padEnd(36)} （构建凭证，不进 zip、不上传）`);
  console.log(`  ${'release-notes.md'.padEnd(36)}`);
  console.log('');
  console.log('[package] ✅ 打包完成 → dist/');
  console.log('[package] 下一步：人工冒烟（解压 zip 并实际加载），见 releasing.md §4');
}

main().catch((err) => {
  console.error(`[package] 脚本自身出错：${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 2;
});
