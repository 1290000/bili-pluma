/**
 * `pageKind` 的**唯一可信来源** —— 直接调用产品自己的 `parsePlayPage()`。
 *
 * ## 为什么要绕这么一圈（tsx + 产品源码）
 *
 * 取证 JSON 里要记 `pageKind`。但这个字段有两种填法：
 *
 * | 填法 | 问题 |
 * | --- | --- |
 * | 在 `capture.mjs` 里手写正则 | 那是**取证脚本**的判据，不是产品的。产品哪天改了判据（比如 ss 页从"重定向成 ep"改成"保真"），脚本还按老逻辑报"pgc"，**验收就变成了自己考自己** |
 * | 从 `PAGE_CLASSES[].id` 直接抄 | 那是"我以为我打开了哪一类"，不是"产品认出来是哪一类" |
 *
 * 所以这里 import 产品源码的 `parsePlayPage()`，把**实测到的 `location.href`**
 * 喂进去。这样 `pageKind` 回答的是"产品在真机上会把这一页归成什么"。
 *
 * ## 为什么是 `.ts` 而不是 `.mjs`
 *
 * 产品源码是 TypeScript。`capture.mjs` 用 `node node_modules/tsx/dist/cli.mjs`
 * 跑本文件 —— **不经过 `npx`**（`npx` 在 Windows 上会 fork 一层 cmd，
 * 拖慢 2s 且会把 stdout 弄脏）。
 *
 * 相对导入写 `../../../../src/…`：本文件在 `poc/probe/bv-and-ui-audit/lib/`，
 * 往上**四层**才是仓库根（`lib` → `bv-and-ui-audit` → `probe` → `poc` → 根）。
 * **不带 `.ts` 后缀** —— tsx 在 CJS 解析路径下加后缀会 `MODULE_NOT_FOUND`（实测）。
 * 挪动本文件时必须同步改这段层级，否则报错形态是 `MODULE_NOT_FOUND`，
 * 而**不是**"找不到模块"的更清楚提示。
 *
 * ## 用法
 *
 * ```bash
 * node node_modules/tsx/dist/cli.mjs poc/probe/bv-and-ui-audit/lib/page-kind.ts '<json 数组>'
 * ```
 * stdout 是一行 JSON：`{ "<url>": {"kind":"pgc","epId":"341218","seasonId":null} | null }`
 */

import { parsePlayPage } from '../../../../src/shared/utils/video-page';

const raw = process.argv[2];
if (!raw) {
  process.stderr.write('用法: page-kind.ts \'["<url>", …]\'\n');
  process.exit(2);
}

let urls: unknown;
try {
  urls = JSON.parse(raw);
} catch {
  process.stderr.write('参数必须是 JSON 数组\n');
  process.exit(2);
}
if (!Array.isArray(urls)) {
  process.stderr.write('参数必须是 JSON 数组\n');
  process.exit(2);
}

const out: Record<string, unknown> = {};
for (const u of urls) {
  const url = String(u);
  /* 逐个 try：一个坏 URL 不该让整批返回空 —— 那会让"这一类没读到"
     和"解析器对整批都失败"看起来一样。 */
  try {
    out[url] = parsePlayPage(url);
  } catch (err) {
    out[url] = { error: String((err as Error)?.message ?? err) };
  }
}

process.stdout.write(JSON.stringify(out));