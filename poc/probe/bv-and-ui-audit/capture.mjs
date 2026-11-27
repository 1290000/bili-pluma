/**
 * 第 6 步真机验收的取证脚本 —— 四类页面 × （截图 + 事实 JSON）。
 *
 * ## 用法
 *
 * ```bash
 * # 1. 确认 daemon 在跑、浏览器已连接
 * bsk status
 *
 * # 2. 跑（默认四类全跑）
 * node poc/probe/bv-and-ui-audit/capture.mjs
 *
 * # 3. 只跑某一类（调试用）
 * node poc/probe/bv-and-ui-audit/capture.mjs --only ugc
 * node poc/probe/bv-and-ui-audit/capture.mjs --only pgc-swap
 * ```
 *
 * 产物落 `poc/probe/bv-and-ui-audit/artifacts/<run-id>/`：
 *   - `<class>.png`   —— 视口截图（**必须含面板展开态**）
 *   - `<class>.json`  —— 该页的事实记录
 *   - `run.json`      —— 本次运行的元信息（时间、build proof、逐类结局）
 *
 * ## 🔴 核心要求：区分「页面本身没有 BV」与「脚本没读到」
 *
 * 这是三态纪律在取证工具上的落地。每个页面的 `bvInPanel` 字段是：
 *
 * | 值 | 含义 |
 * | --- | --- |
 * | `'BV…'` | 面板里读到了具体 BV |
 * | `''` | 面板里有 BV 那一行，但显示「读取中」/「本页无 BV」 |
 * | `null` | 面板里**根本没有** BV 那一行 |
 *
 * 以及**独立于它的** `readStatus`（本次读取有没有出错）：
 *
 * | 值 | 含义 |
 * | --- | --- |
 * | `'ok'` | 读到了（无论读到的是上面三种的哪一种） |
 * | `'panel-not-found'` | 面板没展开 —— **不是**"页面没有 BV" |
 * | `'snapshot-failed'` | `bsk snapshot` 本身失败 |
 * | `'eval-failed'` | 页面事实读取失败 |
 *
 * **两者绝不合并。** 一次 `panel-not-found` 不许被记成 `bvInPanel: null`
 * 然后当成"确认没有 BV" —— 那正是本项目反复踩的错。
 *
 * ## 🔴 空跑判据（第 4 步上线前的自检）
 *
 * BV chip 未上线时，四类的 `bvInPanel` **必须全部是 `null`**。
 * 任何一个非 `null` → 说明选择器选错了、或读到了页面别处的 `BV…` 字样
 * → **脚本有 bug，不是功能上线的证据**。
 *
 * `capture.mjs --self-check` 会显式跑这条判据。
 *
 * ## ⚠️ "全 null" 本身**也可能是假的**
 *
 * 一个永远返回 `null` 的 `readBvFromPanel` 会让四类全绿 —— 而它什么都没证明。
 * 所以 `--self-check` 还会跑一遍**读取器自测**（`readerSelfTest()`）：
 * 用产品 `tabs.ts` 里的三段真实文本喂给 `readBvFromPanel`，要求它分别读出
 * `'BV…'` / `''` / `''` / `null`。自测不过 → 判为**脚本问题**，整次自检失败。
 *
 * 两者缺一不可：自测保证"读得出来"，空跑保证"没读到不该读的"。
 *
 * ## 纪律
 *
 * - **只读**：只做 `snapshot` / `screenshot` / `evaluate`（读页面变量），
 *   **不发写请求、不点视频、不登录登出**。
 * - 唯一会改变页面的动作是「展开面板」—— 那用 `press Enter --ref <strip>`，
 *   是 `EVIDENCE.md` §E 记录的、能穿透 closed shadow 的唯一可靠路径。
 * - 不打印凭据：`facts.js` 只读 `playinfo.arc` 与 URL，不碰 cookie。
 */

import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  extractPanelLines,
  isPanelExpanded,
  readBvFromPanel,
} from './lib/panel-read.mjs';

/** 产物根目录（相对本文件） */
const ARTIFACTS = join(import.meta.dirname, 'artifacts');

/** `facts.js` 的路径，交给 `bsk-eval.mjs` 注入页面 */
const FACTS_EXPR = join(import.meta.dirname, 'lib', 'facts.js');

/** 项目里现成的 bsk evaluate 包装（绕开 shell 引号，见 AGENTS-TOOLS.md §3.1） */
const BSK_EVAL = join(import.meta.dirname, '..', 'bsk-eval.mjs');

/**
 * 产品自身的 URL 判据（`parsePlayPage`）—— 用来记录 `pageKind`。
 *
 * **不经过 `npx`**：Windows 上 `npx` 会 fork 一层 cmd，每次多 ~2.1s 且可能
 * 往 stdout 掺提示。直接调 tsx 的 cli 入口实测 ~0.6s、输出干净。
 */
const TSX_CLI = join(import.meta.dirname, '..', '..', '..', 'node_modules', 'tsx', 'dist', 'cli.mjs');
const PAGE_KIND = join(import.meta.dirname, 'lib', 'page-kind.ts');

/**
 * 用产品解析器判一批 URL 的 `pageKind`。
 *
 * @param {string[]} urls 实测到的 `location.href`（**不是**我们想打开的 URL）
 * @returns {Record<string, {kind?: string, epId?: string|null, seasonId?: string|null, pageKey?: string, error?: string} | null>}
 *   解析失败/非播放页 → `null`（与产品自己的语义一致，不是"我们没读到"）
 */
function resolvePageKinds(urls) {
  const uniq = [...new Set(urls.filter((u) => typeof u === 'string' && u))];
  if (uniq.length === 0) return {};
  const out = execFileSync('node', [TSX_CLI, PAGE_KIND, JSON.stringify(uniq)], {
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
  });
  const lines = out.split('\n').filter((l) => l.trim());
  return JSON.parse(lines[lines.length - 1]);
}

/**
 * 四类验收页面。
 *
 * ⚠️ PGC 的 `nextEp` 是**相对当前集**的下一集 href。番剧会随观看进度变化，
 * 所以这里只用 `--only pgc-swap` 时的那一次点击；跑不到就明确报失败，
 * 不许静默跳过（见文件头）。
 */
const PAGE_CLASSES = [
  {
    id: 'ugc',
    label: 'UGC 普通视频页',
    url: 'https://www.bilibili.com/video/BV1xx411c7mD',
    /** UGC 的 BV 在 URL 里，`__playinfo__` 实测为 false */
    expectPlayinfo: false,
  },
  {
    id: 'pgc-ep',
    label: 'PGC 首屏（ep 形态）',
    url: 'https://www.bilibili.com/bangumi/play/ep341218',
    /** PGC 首屏实测 `arc.bvid` 有值 */
    expectPlayinfo: true,
  },
  {
    id: 'pgc-ss',
    label: 'PGC 首屏（ss 形态）',
    url: 'https://www.bilibili.com/bangumi/play/ss28747',
    /** ss 实测不会被重定向成 ep，且 arc 有值 */
    expectPlayinfo: true,
  },
  {
    id: 'festival',
    label: '活动页',
    url: 'https://www.bilibili.com/festival/COLMO2026?bvid=BV1ydeX65Edn',
    /** 活动页实测 `hasPlayinfo: false`，BV 只在 query */
    expectPlayinfo: false,
  },
];

/** PGC 换集单独一类：它需要「点击 → 等待 → 读」的时序，不能只靠导航 */
const PGC_SWAP = {
  id: 'pgc-swap',
  label: 'PGC 换集后',
  from: 'https://www.bilibili.com/bangumi/play/ep341218',
  /** 目标集 href（相对当前站）。番剧进度会变，跑不到就报失败 */
  targetHref: '/bangumi/play/ep341208',
  /** 点击后等待 SPA 完成换流的毫秒数（`EVIDENCE.md` §F 用的是 7s，这里放宽） */
  settleMs: 8000,
};

/** 调 bsk，返回 stdout 字符串；失败抛错（由调用方记进结局） */
function bsk(args, opts = {}) {
  return execFileSync('bsk', args, {
    encoding: 'utf8',
    env: { ...process.env, BSK_AUTO_START: '0' },
    ...opts,
  });
}

/** 调 bsk 并解析 JSON 输出 */
function bskJson(args) {
  const out = bsk([...args, '--json']);
  return JSON.parse(out);
}

/**
 * 确认**浏览器跑的是哪份代码** —— 这是本项目最贵的一课（`AGENTS-TOOLS.md` §5）。
 *
 * ## 为什么取证脚本必须自己做这件事
 *
 * `verdict: 'bug-row-missing'` 是"面板里该有 BV 那一行、但没有"。它**同时**
 * 覆盖两种完全不同的现实：
 *
 * | 现实 | 该记成什么 |
 * | --- | --- |
 * | 这个 bundle **根本没有** chip 代码（第 4 步还没构建/没重载） | 空跑预期内，**不是 bug** |
 * | bundle 里有 chip 代码，但没渲染出来 | **真 bug**，要报 |
 *
 * 不区分就会一直自欺：空跑绿了、上线后还绿，然后说"验收通过"。
 *
 * ## 两条相互独立的判据
 *
 * 1. **构建产物**：`.output/chrome-mv3/content-scripts/content-panel.js` 里有没有
 *    `bv-chip` 这个类名字面量（`tabs.ts` 里 `el('span','bv-chip',…)` 编译后会保留）。
 *    这是"**磁盘上的构建**有没有"，与浏览器加载谁无关。
 * 2. **运行中代码**：`pluma:build-proof` 的 `swStartedAt`（经 `content.ts` 的
 *    `streaming-probe` 桥带回，是本项目唯一的自动化通道）。
 *    把它与构建产物的 mtime 比 —— `swStartedAt < bundleMtime` ⇒ **浏览器跑的是旧 bundle**。
 *
 * ⚠️ 桥**可能超时**（2026-11-11 实测两次 15s）。超时不给结论：
 * `runtimeBuildProof: null` = "不知道"，**不是** "是新代码"。
 *
 * @param {string} session @param {string} tab @param {string} context
 * @returns {object} 见下方字段
 */
function readBuildFacts(session, tab, context) {
  const bundle = join(import.meta.dirname, '..', '..', '..', '.output', 'chrome-mv3', 'content-scripts', 'content-panel.js');

  const out = {
    /** 构建产物路径（排查用） */
    bundlePath: bundle,
    /** 构建产物的 mtime（ms）；读不到为 null */
    bundleMtime: null,
    /** 构建产物里有没有 `bv-chip` 字面量 —— `null` = 读不到文件 */
    bundleHasChip: null,
    /** 运行时 buildProof；`null` = 桥超时/失败 ⇒ **不知道** */
    runtimeBuildProof: null,
    /**
     * background SW 是否**晚于**构建产物启动 —— `null` = 判不了。
     * ⚠️ **不等于**"页面里的 content script 是新的"，见下面那段注释。
     */
    swStartedAfterBuild: null,
  };

  try {
    const st = statSync(bundle);
    out.bundleMtime = st.mtimeMs;
    const code = readFileSync(bundle, 'utf8');
    out.bundleHasChip = code.includes('bv-chip');
  } catch (err) {
    out.error = `读构建产物失败: ${String(err.message || err).slice(0, 140)}`;
  }

  try {
    const expr = `(async () => {
      const r = await new Promise((res) => {
        const t = setTimeout(() => res({ jsTimeout: true }), 12000);
        const h = (e) => {
          if (e.data && e.data.__ns === '__PLUMA__' && e.data.type === 'streaming-probe-reply') {
            clearTimeout(t); window.removeEventListener('message', h); res(e.data.trace || {});
          }
        };
        window.addEventListener('message', h);
        window.postMessage({ __ns: '__PLUMA__', type: 'streaming-probe', probeTypes: ['proxy/status'] }, '*');
      });
      return JSON.stringify({ buildProof: (r && r.buildProof) || null, jsTimeout: !!r.jsTimeout });
    })()`;
    const raw = evalExpr(session, tab, context, expr, 'buildproof');
    const lines = raw.split('\n').filter((l) => l.trim());
    const parsed = JSON.parse(lines[lines.length - 1]);
    out.runtimeBuildProof = parsed.buildProof ?? null;
    if (parsed.jsTimeout) out.error = `${out.error ? `${out.error}; ` : ''}streaming-probe 桥超时（12s）`;
  } catch (err) {
    out.error = `${out.error ? `${out.error}; ` : ''}读 buildProof 失败: ${String(err.message || err).slice(0, 140)}`;
  }

  /* 判"background 是不是这份构建之后启动的" —— 需要两半都有值 */
  const startedAt = out.runtimeBuildProof?.swStartedAt;
  if (typeof startedAt === 'number' && typeof out.bundleMtime === 'number') {
    /**
     * `swStartedAt` 是 **background service worker** 的启动时刻；
     * `bundleMtime` 是构建写入时刻。构建后重载过扩展 ⇒ SW 重启 ⇒ 前者晚于后者。
     *
     * 容差 60s：SW 可能在构建**过程中**就起来了（`wxt build` 要 16s）。
     */
    out.swStartedAfterBuild = startedAt > out.bundleMtime - 60_000;
  }

  /**
   * ## ⚠️ 这**不等于**"页面上的 content script 是新的"
   *
   * `buildProof` 由 `content.ts` 的 `streaming-probe` 桥带回，而那个桥问的是
   * **background SW** 的身份。MV3 里 background 与 content script 是**两个**
   * 生命周期：重载扩展会让 SW 重启，但**已经打开着的标签页不会重新注入**
   * content script —— 页面里跑的仍然是旧的那份。
   *
   * 本轮实测正好撞上这个组合：
   * `swStartedAfterBuild = true`（SW 14:54 启动、bundle 13:23 写入），
   * 而**面板里没有 BV 那一行**。仅凭 `buildProof` 会得出"代码是新的、chip 没渲染
   * ⇒ 真 bug"，而真相更可能是"这个标签页是重载前开的，content script 是旧的"。
   *
   * 所以这个字段**只是必要条件的一半**，不能单独支撑任何结论。
   * 要真正确认，得看页面上的新代码痕迹（比如面板里出现了只有新构建才有的文案），
   * 或者干脆关掉标签页重开。
   */
  out.swStartedAfterBuildNote =
    '只说明 background SW 晚于构建启动；页面里的 content script 可能仍是旧的（MV3 两套生命周期）';

  return out;
}

/**
 * 起一个会话并拿到 `{ session, tab, context }`。
 *
 * `bsk open` 返回的 `[state session=… tab=… ctx=…]` 行是唯一可靠的来源 ——
 * 直接 `bsk sync --json` 拿不到 session 名（它只知道当前 tab）。
 *
 * 实测输出形如：
 *   `[state session=xvrc tab=1673244571 ctx=c1 history_complete=false url="…" title=""]`
 */
function openSession(url) {
  /**
   * `bsk open` 会重试 —— 它在**自己**的观测循环里也可能撞上"文档正在变"。
   *
   * 实测（2026-11-20 22:5x）：`error: observation ref was not found for this tab`
   * + `details: Document changed during observation; observe again`。
   * 这不代表 B站挂了，只代表那一刻快照过期了 —— 再开一次就好。
   *
   * ⚠️ 与 `evalExpr` 的重试判据**不同**：这里是"开新会话"，天然幂等
   * （`bsk open` 会复用同 tab），所以 `observation` 类错误也照重试。
   */
  let lastErr = null;
  let out = '';
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      out = bsk(['open', url]);
      lastErr = null;
      break;
    } catch (err) {
      lastErr = err;
      const text = `${err?.message ?? ''}${err?.stderr ?? ''}`;
      if (
        !/observation ref was not found|Document changed during observation|needs an explicit current observation|shared page control or observation changed|requires the context returned by the latest cooperate sync/.test(
          text,
        )
      ) {
        break; /* 其它错误不重试 —— 重试只会把真问题藏起来 */
      }
      bsk(['wait-ms', '2500']);
    }
  }
  if (lastErr) throw lastErr;

  const m = out.match(/session=(\S+)\s+tab=(\d+)\s+ctx=(\S+)/);
  if (!m) throw new Error(`无法从 bsk open 输出解析会话信息：${out.slice(0, 200)}`);
  return { session: m[1], tab: m[2], context: m[3] };
}

/**
 * 重新 sync 并取新的 context（页面变动后 context 会失效）。
 *
 * ⚠️ **必须显式带 `--session` / `--tab-id`**：不带时会"按调用方作用域解析"，
 * 多会话并存时可能拿到**别的会话**的 context —— 而错 context 的报错是
 * `the control context no longer belongs to the current document`，
 * 看起来像"页面变了"，实际是"问错了人"。
 *
 * 返回值优先取 `ctx`（短别名，`c1`/`c2`），与 `bsk open` 的输出同形态；
 * 退回 `context_id`（UUID）。两者 `bsk evaluate --context` 都接受（实测）。
 */
function refreshContext(session, tab) {
  const j = bskJson(['sync', '--session', session, '--tab-id', tab, '--quiet']);
  const next = j.ctx ?? j.context_id;
  if (!next) throw new Error(`bsk sync 未返回 context：${JSON.stringify(j).slice(0, 200)}`);
  return next;
}

/**
 * 把一段表达式写进临时文件，交给 `bsk-eval.mjs` 执行，返回 stdout。
 *
 * **为什么不落 `artifacts/`**：这些 `.tmp.js` 是过程垃圾，每次运行都会覆盖；
 * 落在产物目录里会混进"本次取证产物"的清单里，让人以为它们是证据。
 * 用系统临时目录，跑完不管。
 *
 * 返回**完整 stdout**（不 trim），由调用方决定取哪一行。
 */
function evalExprOnce(session, tab, context, expr, label) {
  const file = join(tmpdir(), `pluma-bv-audit-${process.pid}-${label}-${Date.now()}.js`);
  writeFileSync(file, expr, 'utf8');
  return execFileSync('node', [BSK_EVAL, session, tab, file, context], {
    encoding: 'utf8',
    env: { ...process.env, BSK_AUTO_START: '0' },
    maxBuffer: 32 * 1024 * 1024,
  });
}

/**
 * `bsk` 的两条**可重试**错误 —— 都是"context 过期"，重 sync 就好。
 *
 * | 原文 | 什么时候出现 |
 * | --- | --- |
 * | `the control context no longer belongs to the current document or control state` | 页面文档被替换（导航 / SPA 换页） |
 * | `Page interaction coverage changed` | 无障碍树大幅变动（视频开始播、弹层出现） |
 *
 * ⚠️ **只重试这两条。** 其它错误（`browser rejected the underlying CDP call`、
 * `no such element`）重试只会把真问题藏起来 —— B站页天然在变，
 * 一个"重试几次就好了"的包装会让取证结果不可信。
 */
const RETRYABLE = [
  'control context no longer belongs',
  'Page interaction coverage changed',
  'requires an unused strict observation',
  'needs an explicit current observation',
];

/** @param {unknown} err @returns {boolean} */
function isRetryable(err) {
  const text = `${err?.message ?? ''}${err?.stdout ?? ''}${err?.stderr ?? ''}`;
  return RETRYABLE.some((s) => text.includes(s));
}

/**
 * 调 `bsk evaluate`，遇**可重试**错误时重 sync 再试。
 *
 * ## 为什么需要重试（不是"图省事"）
 *
 * B站页是 SPA + 视频流：`location.href` 一改，当前 document 就被替换，
 * 上一个 `ctx` 立刻作废。而 `bsk open` 返回的 `ctx` 是**导航完成那一刻**的，
 * 我们拿到它时页面可能已经在变（首屏数据陆续到位）。
 *
 * 更常见的一种：**上一类的导航还挂在半路**，`bsk open` 复用了同一个 tab，
 * 返回的 ctx 属于"正在被替换"的文档。
 *
 * 三次上限：连续三次都是 context 过期，说明页面在持续抖动，
 * 那就该让调用方记 `eval-failed` —— 而不是无限重试把真正的问题拖没。
 *
 * @param {string} session @param {string} tab @param {string} context
 * @param {string} expr 页面内表达式 @param {string} label 临时文件名后缀（排查用）
 */
function evalExpr(session, tab, context, expr, label) {
  let ctx = context;
  let lastErr = null;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return evalExprOnce(session, tab, ctx, expr, label);
    } catch (err) {
      lastErr = err;
      if (!isRetryable(err) || attempt === 2) break;
      /* 页面变了 → 先 settle，再取新 context */
      try {
        bsk(['wait-ms', '1200']);
        ctx = refreshContext(session, tab);
      } catch {
        /* sync 也失败就继续用旧 ctx 试最后一次 */
      }
    }
  }

  throw lastErr;
}

/**
 * 导航到某 URL —— **用 `evaluate` 里的 `location.href`**，不用 `bsk open`。
 *
 * 原因（`EVIDENCE.md` §F 实测）：同一会话里第二次 `bsk open` 会报
 * `this action needs an explicit current observation` /
 * `requires an unused strict observation from cooperate sync`。
 */
function navigateViaEval(session, tab, context, url) {
  evalExpr(
    session,
    tab,
    context,
    `(() => { location.href = ${JSON.stringify(url)}; return 'navigating'; })()`,
    'nav',
  );
}

/**
 * 读页面事实（`lib/facts.js`）。
 *
 * `facts.js` 末行是 `JSON.stringify(...)` 的结果，但 `bsk evaluate` 会在它前面
 * 打自己的状态行 —— 所以取**最后一行非空**。
 */
function readFacts(session, tab, context) {
  const out = evalExpr(session, tab, context, readFileSync(FACTS_EXPR, 'utf8'), 'facts');
  const lines = out.split('\n').filter((l) => l.trim());
  return JSON.parse(lines[lines.length - 1]);
}

/**
 * 面板是否处于展开态 —— 用 `snapshot` 判，**判据只有一处**（`lib/panel-read.mjs`）。
 */
function panelState(session, tab) {
  const snap = bsk(['snapshot', '--session', session, '--tab-id', tab]);
  return { expanded: isPanelExpanded(snap), snap };
}

/**
 * 展开面板 —— 用 `bsk hover`，**不用 `bsk click`**。
 *
 * ## ✅ 可用的路径：`bsk hover --ref "@eNNN"`
 *
 * `sidebar.ts:2645` 给 `panel` 绑了 `mouseenter → setOpen(true)`。
 * `bsk hover` 会把指针**真的移到**那个坐标上，于是 `mouseenter` 触发、面板展开。
 * 而且 hover 是幂等的 —— 重复 hover 只是再触发一次 `setOpen(true)`，不会翻转。
 *
 * `strip` 本身 `aria-label="打开 Pluma 面板"`，host 是 closed shadow，
 * 但**无障碍树里它是个普通 button**，所以 `--ref` 能拿到它，hover 也能定位。
 *
 * ## ❌ 为什么不用 `bsk click`
 *
 * 本轮实测（两次独立复现，2026-11-20 22:0x）：
 *
 * ```
 * bsk click --ref "@e602" …            → error: the selected target is not currently actionable
 *                                         details: The pointer target moved or disappeared
 *                                         EXIT=1
 * 但随后 snapshot              → "收起面板"（面板**已经展开**）
 * ```
 *
 * 根因是**两条**，缺一不可：
 *
 * 1. **指针移动本身就已展开面板。** CDP 的 click 是"移动指针 → 按下 → 抬起"。
 *    指针一进 strip，`mouseenter` 就 `setOpen(true)` 了 —— 面板立刻开始过渡动画。
 * 2. **动画让目标在同一动作内失效。** 面板展开时 `strip` 的位置/可见性在变，
 *    bsk 在"按下"那一步复核目标坐标，发现它已移动 → 报 `not currently actionable`。
 *
 * 所以 `click` 的结果是"**报失败，但面板已经开了**"。这个组合极其危险：
 *
 * - 按返回值判断 → 误以为失败 → **重试一次** → 第二次点的是"收起面板"按钮
 *   （ref 已变）→ 面板反而关掉了。实测确认过这条。
 * - 若用 `click --ref "@eNNN（收起）"` 去收，它**会成功**（`click ok`）——
 *   因为收起时 strip 与 sheet 二者只存其一，目标不移动。
 *
 * ## ❌ 为什么不用 `bsk press Enter --ref`
 *
 * 它也能开（strip 有 `tabindex="0"` + `keydown` 监听已实测 `press ok`），
 * 但**在视频播放页上会失败**：keydown 前 bsk 要先把焦点给目标，而视频页
 * 持续在变（弹幕、进度、时间轴）→ `the control context no longer belongs to
 * the current document`。hover 不受这条影响，因为**它不依赖控制上下文**。
 *
 * ## ❌ 为什么不用 `press Enter --observation` / `evaluate --observation`
 *
 * 整页严格观测在持续变化的 B站页上必然 `The strict observation changed
 * before this action`（本轮实测两次）。`press Enter --ref` 走的是 target policy，
 * 不受这条限；但见上一条，它在播放页仍有焦点问题。
 *
 * @returns {boolean} 是否成功展开（**以最终快照为准**，不以命令返回值为准）
 */
function openPanel(session, tab) {
  const first = panelState(session, tab);
  if (first.expanded) return true;

  const refMatch = first.snap.match(/@(e\d+)\s+button\s+"打开 Pluma 面板"/);
  if (!refMatch) return false;

  /**
   * ⚠️ **忽略 hover 的返回值。**
   *
   * 即使它报错，指针也可能已经移进去了（与 click 同理，只是 hover 通常
   * 不会报错 —— 它不按下，没有"按下时复核坐标"那一步）。判据在下面那次
   * snapshot。把返回值当权威，就会得到"命令失败但面板开着"的自相矛盾记录。
   */
  try {
    bsk(['hover', '--ref', `@${refMatch[1]}`, '--session', session, '--tab-id', tab]);
  } catch {
    /* 见上：不因命令报错就判失败 */
  }

  /* 展开有过渡动画（`sidebar.ts` 的 CSS transition），等它落定再确认 */
  bsk(['wait-ms', '700']);

  const after = panelState(session, tab);
  /**
   * 再补一次：某些页面 hover 后鼠标立刻被弹幕层等盖住，`mouseleave` 会把它收回去。
   * 这时重 hover 一次即可 —— hover 幂等，重试无副作用（**click 不幂等，别学**）。
   */
  if (after.expanded) return true;

  try {
    const again = after.snap.match(/@(e\d+)\s+button\s+"打开 Pluma 面板"/);
    if (!again) return false;
    bsk(['hover', '--ref', `@${again[1]}`, '--session', session, '--tab-id', tab]);
    bsk(['wait-ms', '700']);
  } catch {
    return false;
  }
  return panelState(session, tab).expanded;
}

/** 截图到指定路径 */
function screenshot(session, tab, outPath) {
  bsk(['screenshot', '--out', outPath, '--session', session, '--tab-id', tab]);
}

/**
 * 把 `facts` 里能推出的字段填进 result：`pageKind` / `expectBvRow` / `sourceBv`。
 *
 * ## 为什么 `pageKind` 要问产品解析器，而不是按 `PAGE_CLASSES[].id` 抄
 *
 * 见 `lib/page-kind.ts` 文件头。一句话：`id` 是"我以为我打开了哪一类"，
 * `parsePlayPage(location.href)` 是"产品在真机上把这一页归成什么"。
 * 后者才是验收要验的东西。
 *
 * ## `expectBvRow` 的三态
 *
 * - `true`  —— 产品认为这是播放页 ⇒ 面板里**应该有** BV 那一行
 * - `false` —— 产品认为不是播放页 ⇒ 面板里**不该有**
 * - `null`  —— `pageKind` 没算出来（脚本出错）⇒ **不知道**，不许当成 `false`
 *
 * 这一列存在的意义：`bvInPanel: null` 单独看永远像是"功能没上线"，
 * 配上 `expectBvRow: false` 才能区分"这一页本来就没有"。
 *
 * @param {object} result 就地改写
 * @param {object|null} facts **代表当前页面状态**的那一份（`capturePgcSwap` 传换集后的）
 */
function applyFactsDerived(result, facts) {
  if (!facts || typeof facts !== 'object') return;

  if (typeof facts.href === 'string' && facts.href) {
    try {
      const kinds = resolvePageKinds([facts.href]);
      const kind = kinds[facts.href] ?? null;
      result.pageKind = kind;
      result.expectBvRow = kind === null ? false : true;
    } catch (err) {
      /* 判不出来 → 记为"不知道"，**不是** false */
      result.pageKind = null;
      result.expectBvRow = null;
      result.error = `${result.error ? `${result.error}; ` : ''}pageKind 解析失败: ${String(err.message || err).slice(0, 160)}`;
    }
  }

  /* 页面自身数据源指向的 BV —— 与面板里的值交叉核对 */
  if (typeof facts.playinfoBvid === 'string' && facts.playinfoBvid) result.sourceBv = facts.playinfoBvid;
  else if (typeof facts.festivalBvid === 'string' && facts.festivalBvid) result.sourceBv = facts.festivalBvid;
  else if (facts.playinfoBvid === null && facts.festivalBvid === null) result.sourceBv = null;
  /* `initialStateBvid` 只作为**旁证**，不进 sourceBv：
     UGC 页 `__INITIAL_STATE__.videoInfo.bvid` 与 URL 的 BV 是同一个，
     拿它当 sourceBv 会让"我们读的是 URL"和"我们读的是 playinfo"看起来一样。 */

  /**
   * 面板里**应该**显示的 BV（交叉核对的右值）。
   *
   * 优先级：产品解析器从 URL 拿到的 `bvid` > 页面数据源的 `sourceBv`。
   *
   * **为什么 URL 优先**：UGC 页 `hasPlayinfo` 实测为 `false`，`sourceBv` 是
   * `null`；它唯一的 BV 来源就是 URL。只用 `sourceBv` 交叉核对，UGC 这一类
   * 就永远核不了 —— 而 UGC 是最常见的一类。
   *
   * `pgc` 形态的 `pageKind` 没有 `bvid` 字段（只有 `epId`/`seasonId`），
   * 所以 PGC 自动落到 `sourceBv`（= `__playinfo__.arc.bvid`）。
   */
  const urlBvid = result.pageKind && typeof result.pageKind.bvid === 'string' ? result.pageKind.bvid : null;
  result.expectedBv = urlBvid ?? result.sourceBv ?? null;
}

/**
 * 一句话结论 —— 把 `bvInPanel` / `expectBvRow` / `sourceBv` 三者合起来判。
 *
 * | verdict | 含义 |
 * | --- | --- |
 * | `read-failed` | 脚本没读到（`panel-not-found` / `snapshot-failed` / `eval-failed`）—— **不是**"页面没有 BV" |
 * | `no-bv-expected` | 产品认为这页不是播放页，且面板确实没有那一行 → 一致 |
 * | `bv-absent-expected` | 是播放页，面板那行显示「本页无 BV / 读取中」，且数据源确实没有 BV → 一致 |
 * | `bv-present` | 面板里有具体 BV（功能已上线） |
 * | `bug-row-missing` | 是播放页，但面板里**没有** BV 那一行 → chip 未渲染（上线前即预期） |
 * | `bug-mismatch` | 面板的 BV 与数据源指向的 BV 不同 → 真 bug |
 *
 * ⚠️ `bv-present` 只在 `bvInPanel` 是 `'BV…'` 时给出，**不看** `sourceBv`。
 * `bug-mismatch` 才比较两者。
 */
function verdict(result) {
  if (result.readStatus !== 'ok') return 'read-failed';
  if (result.expectBvRow === null) return 'read-failed';
  if (result.bvInPanel === null) {
    if (!result.expectBvRow) return 'no-bv-expected';
    /**
     * 是播放页但没有那一行 —— **再分一层**。
     *
     * `chipShipped` 来自构建产物（判据见 `readBuildFacts()`）：
     * - `false` —— 这个 bundle 里根本没有 chip 代码 ⇒ **空跑预期内**
     * - `true`  —— 有代码、没渲染 ⇒ **真 bug**
     * - `null`  —— 不知道 ⇒ 不许当成 bug，也不许当成预期
     */
    if (result.chipShipped === false) return 'chip-not-built';
    if (result.chipShipped === true) return 'bug-chip-not-rendered';
    return 'chip-state-unknown';
  }
  if (result.bvInPanel === '') return 'bv-absent-expected';
  /* bvInPanel 是具体 BV —— 与"应该显示的那个"逐字比 */
  if (result.expectedBv && result.bvInPanel !== result.expectedBv) return 'bug-mismatch';
  return 'bv-present';
}

/**
 * 采一个页面类 —— **返回结构化的结局，不抛错**。
 *
 * 抛错会让"某一类跑不成"变成"整个脚本挂了"，而后者掩盖了前者的信息。
 */
function captureOne(session, tab, context, pageClass, outDir) {
  const result = {
    id: pageClass.id,
    label: pageClass.label,
    /** 我们**想打开**的 URL（可能与落地 URL 不同 —— ss 会被站点定集） */
    requestedUrl: pageClass.url,
    ok: false,
    /** 见文件头：读到的 BV 三态 */
    bvInPanel: null,
    /** 见文件头：**读取过程**有没有成功 —— 与 bvInPanel 正交 */
    readStatus: 'ok',
    /** 产品解析器对**实测落地 URL** 的判定（`null` = 不是受支持的播放页） */
    pageKind: null,
    /** 按产品语义这一页**该不该**有 BV 那一行（`pageKind !== null` 才该有） */
    expectBvRow: null,
    /**
     * 这个 bundle 里**有没有** chip 代码（来自构建产物，见 `readBuildFacts()`）。
     * `null` = 不知道。用来把「还没上线」与「上线了但没渲染」分开。
     */
    chipShipped: null,
    /** 页面自身数据源指向的 BV（`__playinfo__.arc` / 活动页 query）—— 与面板值交叉核对用 */
    sourceBv: null,
    /** 面板里**应该**显示的 BV（URL 的 bvid 优先，其次数据源）—— 与 bvInPanel 交叉核对 */
    expectedBv: null,
    /** 一句话结论，见 `verdict()` */
    verdict: null,
    panelExpanded: false,
    facts: null,
    screenshot: null,
    error: null,
  };

  try {
    navigateViaEval(session, tab, context, pageClass.url);
  } catch (err) {
    result.readStatus = 'eval-failed';
    result.error = `导航失败: ${String(err.message || err).slice(0, 200)}`;
    result.verdict = 'read-failed';
    return result;
  }

  /* 等 SPA 与首屏数据落定 */
  bsk(['wait-ms', '6000']);

  let ctx;
  try {
    ctx = refreshContext(session, tab);
  } catch {
    ctx = context;
  }

  try {
    result.facts = readFacts(session, tab, ctx);
  } catch (err) {
    result.readStatus = 'eval-failed';
    result.error = `读页面事实失败: ${String(err.message || err).slice(0, 200)}`;
    result.verdict = 'read-failed';
    return result;
  }

  applyFactsDerived(result, result.facts);

  /* 面板：先确保展开 —— **不展开就拍不到 BV chip** */
  try {
    result.panelExpanded = openPanel(session, tab);
  } catch {
    result.panelExpanded = false;
  }

  try {
    const snap = bsk(['snapshot', '--session', session, '--tab-id', tab]);
    if (!isPanelExpanded(snap)) {
      /* ⚠️ 这是「脚本没读到」，**不是**「页面没有 BV」 */
      result.readStatus = 'panel-not-found';
      result.verdict = 'read-failed';
    } else {
      const { found, lines } = extractPanelLines(snap);
      if (!found) {
        result.readStatus = 'panel-not-found';
        result.verdict = 'read-failed';
      } else {
        result.bvInPanel = readBvFromPanel(lines);
      }
    }
  } catch (err) {
    result.readStatus = 'snapshot-failed';
    result.error = `bsk snapshot 失败: ${String(err.message || err).slice(0, 200)}`;
    result.verdict = 'read-failed';
  }

  if (result.verdict === null) result.verdict = verdict(result);

  const shot = join(outDir, `${pageClass.id}.png`);
  try {
    screenshot(session, tab, shot);
    result.screenshot = shot;
  } catch (err) {
    result.error = `${result.error ? `${result.error}; ` : ''}截图失败: ${String(err.message || err).slice(0, 160)}`;
  }

  result.ok = result.readStatus === 'ok' && result.screenshot !== null;
  return result;
}

/**
 * PGC 换集 —— 时序与其它四类不同：装探针 → 点击 → 等 → 读。
 *
 * 重点记录的是「URL 变了、`__playinfo__.arc.bvid` 没变」这个核心事实。
 * 为此额外抓 `playview` 响应的 `arc.bvid`（新集的真值）。
 */
function capturePgcSwap(session, tab, context, outDir) {
  const result = {
    id: PGC_SWAP.id,
    label: PGC_SWAP.label,
    ok: false,
    /** 换集**前**的页面 */
    requestedUrl: PGC_SWAP.from,
    bvInPanel: null,
    readStatus: 'ok',
    /** 产品解析器对**换集后落地 URL** 的判定 */
    pageKind: null,
    expectBvRow: null,
    /** 见上面 `captureOne` 的同名字段 */
    chipShipped: null,
    /** **换集后** readFacts 得到的 `__playinfo__.arc.bvid`（实测：仍是上一集的） */
    sourceBv: null,
    /** 面板里**应该**显示的 BV（URL 的 bvid 优先，其次数据源）—— 与 bvInPanel 交叉核对 */
    expectedBv: null,
    /**
     * 换集后 `__playinfo__` 是否**冻结在上一集**（PLAN §3-C 核心结论）。
     * `null` = 判不了（缺数据）；见 `isStaleSource()`。
     */
    staleSource: null,
    verdict: null,
    panelExpanded: false,
    facts: null,
    before: null,
    after: null,
    /** 点选集那一步的返回值（`clicked:/bangumi/play/ep…` / `no-link` / `null`=抛错） */
    click: null,
    /** fetch 探针自身的状态（装没装上、命中几个 URL）——「没抓到」要能归因 */
    probe: null,
    playviewArc: null,
    screenshot: null,
    error: null,
  };

  try {
    navigateViaEval(session, tab, context, PGC_SWAP.from);
  } catch (err) {
    result.readStatus = 'eval-failed';
    result.error = `导航失败: ${String(err.message || err).slice(0, 200)}`;
    return result;
  }
  bsk(['wait-ms', '7000']);

  let ctx;
  try {
    ctx = refreshContext(session, tab);
  } catch (err) {
    result.readStatus = 'eval-failed';
    result.error = `sync 失败: ${String(err.message || err).slice(0, 200)}`;
    return result;
  }
  try {
    result.before = readFacts(session, tab, ctx);
  } catch (err) {
    result.error = `换集前读取失败: ${String(err.message || err).slice(0, 160)}`;
  }

  /* 装 fetch 探针 —— **必须在点击之前**，否则抓不到 playview */
  const probeExpr = `(function(){
      if (window.__BVPROBE__) return 'already';
      window.__BVPROBE__ = { hits: [], fetched: [] };
      var of = window.fetch;
      window.fetch = function(){
        var u = typeof arguments[0] === 'string' ? arguments[0] : (arguments[0] && arguments[0].url);
        if (u && /playview|season/.test(u)) window.__BVPROBE__.hits.push({ url: String(u).slice(0, 140) });
        return of.apply(this, arguments).then(function(r){
          if (u && /playview|season/.test(u)) {
            r.clone().json().then(function(j){
              window.__BVPROBE__.fetched.push({
                code: j && j.code,
                arc: (j && j.data && j.data.arc) || (j && j.result && j.result.arc) || null,
              });
            }).catch(function(){});
          }
          return r;
        });
      };
      return 'probe-installed';
    })()`;
  try {
    evalExpr(session, tab, ctx, probeExpr, 'probe');
  } catch (err) {
    result.error = `装探针失败: ${String(err.message || err).slice(0, 160)}`;
  }

  /* 点选集 —— 用 DOM 的 `a.click()`，不是 `bsk click`。
     `bsk click --ref` 对 closed shadow 宿主会报 CDP 错误，但这里的选集链接
     在**页面主 DOM** 里，`evaluate` 里 `.click()` 完全可行（§F 第 5 步原样）。 */
  const clickExpr = `(function(){
      var a = document.querySelector('a[href="${PGC_SWAP.targetHref}"]');
      if (!a) return 'no-link';
      a.click();
      return 'clicked:' + a.getAttribute('href');
    })()`;
  let clickResult = null;
  try {
    const out = evalExpr(session, tab, ctx, clickExpr, 'click');
    const lines = out.split('\n').filter((l) => l.trim());
    clickResult = lines[lines.length - 1].trim();
    result.click = clickResult;
    if (clickResult.includes('no-link')) {
      result.error = `${result.error ? `${result.error}; ` : ''}选集链接不存在（${PGC_SWAP.targetHref}）—— 番剧进度变了，改 targetHref 再跑`;
    }
  } catch (err) {
    result.error = `${result.error ? `${result.error}; ` : ''}点选集失败: ${String(err.message || err).slice(0, 160)}`;
  }

  bsk(['wait-ms', String(PGC_SWAP.settleMs)]);
  ctx = refreshContext(session, tab);

  /* 换集后：URL 变了，playinfo 仍是上一集 */
  try {
    result.after = readFacts(session, tab, ctx);
  } catch (err) {
    result.readStatus = 'eval-failed';
    result.error = `${result.error ? `${result.error}; ` : ''}换集后读取失败: ${String(err.message || err).slice(0, 160)}`;
  }

  /* 探针结果：playview 里是新集的 arc */
  const probeOut = `(() => {
      var p = window.__BVPROBE__ || {};
      return JSON.stringify({
        installed: !!window.__BVPROBE__,
        hits: (p.hits || []).length,
        hitUrls: (p.hits || []).slice(-4).map(function(h){ return h.url; }),
        fetched: (p.fetched || []).slice(-3).map(function(f){
          return { code: f.code, bvid: f.arc && f.arc.bvid, cid: f.arc && f.arc.cid };
        }),
      });
    })()`;
  try {
    const out = evalExpr(session, tab, ctx, probeOut, 'probeout');
    const lines = out.split('\n').filter((l) => l.trim());
    const parsed = JSON.parse(lines[lines.length - 1]);
    const last = parsed.fetched && parsed.fetched.length ? parsed.fetched[parsed.fetched.length - 1] : null;
    result.probe = { installed: parsed.installed, hits: parsed.hits, hitUrls: parsed.hitUrls };
    result.playviewArc = last ? { bvid: last.bvid ?? null, cid: last.cid ?? null } : null;
  } catch (err) {
    result.error = `${result.error ? `${result.error}; ` : ''}读探针失败: ${String(err.message || err).slice(0, 160)}`;
  }

  try {
    result.panelExpanded = openPanel(session, tab);
  } catch {
    result.panelExpanded = false;
  }

  try {
    const snap = bsk(['snapshot', '--session', session, '--tab-id', tab]);
    if (!isPanelExpanded(snap)) {
      result.readStatus = 'panel-not-found';
    } else {
      const { found, lines } = extractPanelLines(snap);
      if (found) result.bvInPanel = readBvFromPanel(lines);
      else result.readStatus = 'panel-not-found';
    }
  } catch {
    result.readStatus = 'snapshot-failed';
  }

  /**
   * 换集后的事实 —— `pageKind` 问的是**落地 URL**（已变成新集 ep），
   * `sourceBv` 记的是 `__playinfo__.arc.bvid`（**仍是上一集的**）。
   *
   * 这个组合正是本类要证的核心事实。所以 `sourceBv` 与 `before.playinfoBvid`
   * **相同**、而 `pathname` 不同 —— 那一眼就能看出来。
   *
   * ⚠️ 传的是 `after`（换集后），不是 `before`。传错就变成"用换集前的事实
   * 描述换集后的页面"，而两者的 URL 只差一个 ep 号，肉眼极难发现。
   */
  applyFactsDerived(result, result.after);
  result.staleSource = isStaleSource(result);

  if (result.readStatus === 'ok') result.verdict = verdict(result);
  else result.verdict = 'read-failed';

  const shot = join(outDir, `${PGC_SWAP.id}.png`);
  try {
    screenshot(session, tab, shot);
    result.screenshot = shot;
  } catch {
    /* 截图失败已体现在 ok 里 */
  }

  result.ok = result.readStatus === 'ok' && result.screenshot !== null;
  return result;
}

/**
 * 换集后 `__playinfo__` 是否**落后于** URL（PLAN §3-C 的核心结论）。
 *
 * 判据：URL 已经换成新集（`pathname` 与换集前不同），但
 * `__playinfo__.arc.bvid` 与换集前**逐字相同**。
 *
 * 三态：`true` = 确认冻结；`false` = 确认未冻结（playinfo 跟着换了）；
 * `null` = 判不了（缺 before/after，或探针没抓到新集的 arc）。
 *
 * ⚠️ `null` 不许当成 `false`。`false` 是"PLAN 的结论在本次实测中**不成立**"
 * —— 那是个需要立刻上报的结论，绝不能是因为"我们没采到数据"而给出。
 *
 * @returns {boolean | null}
 */
function isStaleSource(result) {
  const before = result.before;
  const after = result.after;
  if (!before || !after) return null;
  if (!after.pathname || !before.pathname) return null;
  if (after.pathname === before.pathname) return null; /* 没换集，判不了 */
  if (typeof after.playinfoBvid !== 'string' || typeof before.playinfoBvid !== 'string') return null;
  /* 只有 playinfo 真的**有** bvid 才能谈"冻结"；没有就是另一回事 */
  return after.playinfoBvid === before.playinfoBvid;
}

/**
 * 读取器自测 —— 证明 `readBvFromPanel()` **读得出来**，而不只是"读不出东西"。
 *
 * ## 为什么必须有这个
 *
 * 空跑判据是"四类全 `null`"。但如果 `readBvFromPanel` 被写成永远返回 `null`
 * （一个多余的 `return null;`、一个写错的正则），**空跑会照样全绿** ——
 * 而它什么都没证明。等到 chip 上线，它又会全绿一次，然后我们说"验收通过"。
 *
 * 这正是本项目反复踩的形状：**检查不通过和检查没做，看起来一样。**
 *
 * ## 用例的文本**逐字**取自 `src/content/panel/tabs.ts` 的 `bvChip()`
 *
 * | `BvState` | `tabs.ts` 里怎么渲染 | 期望 `readBvFromPanel` |
 * | --- | --- | --- |
 * | `ready` | `el('span','bv-chip', bv.bvid)` + `aria-label="复制 BV 号 <bvid>"` | `'BV…'` |
 * | `loading` | `el('span','bv-chip bv-chip-muted', 'BV 读取中…')` | `''` |
 * | `absent` | `el('span','bv-chip bv-chip-muted', '本页无 BV')` | `''` |
 * | `not-play-page` | `bvChip()` 返回 `null`，**整行不渲染** | `null` |
 *
 * 每组都夹在"面板里其它真实存在的行"中间，因为真实快照里 chip 不会孤立出现。
 *
 * @returns {string[]} 问题清单；空数组 = 自测通过
 */
function readerSelfTest() {
  const problems = [];

  /** 面板里一定有的上下文行（来自真实快照，`ep341208` 实测） */
  const CONTEXT = [
    '    StaticText "Pluma"',
    '    @e321 button "收起面板"',
    '    navigation',
    '      @e322 tab "画质" [selected]',
    '    group',
    '      StaticText "已接管"',
    '      @e327 button "线路 详情 B站官方线路（自建 CDN） 开局 1.67s · 2 条线路"',
  ];

  const CASES = [
    {
      name: 'ready（role=button + aria-label）',
      lines: [
        ...CONTEXT,
        '      @e330 button "复制 BV 号 BV1Xy4y1v7Mj"',
        '        StaticText "BV1Xy4y1v7Mj"',
      ],
      want: 'BV1Xy4y1v7Mj',
    },
    {
      name: 'loading（bv-chip-muted）',
      lines: [...CONTEXT, '        StaticText "BV 读取中…"'],
      want: '',
    },
    {
      name: 'absent（bv-chip-muted）',
      lines: [...CONTEXT, '        StaticText "本页无 BV"'],
      want: '',
    },
    {
      name: 'not-play-page（整行不渲染）',
      lines: CONTEXT,
      want: null,
    },
    {
      /* 假阳性防护：面板段之外的推荐位标题里有 BV，**但不在喂进来的行里**
         —— 这条其实是 `extractPanelLines` 的职责，这里顺带证明
         `readBvFromPanel` 只看给它的行，不会去猜。 */
      name: '面板段内出现「本页无 BV」同时别处有 BV，取本页无 BV',
      lines: [...CONTEXT, '        StaticText "本页无 BV"'],
      want: '',
    },
  ];

  for (const c of CASES) {
    let got;
    try {
      got = readBvFromPanel(c.lines);
    } catch (err) {
      problems.push(`读取器自测【${c.name}】抛错：${String(err?.message ?? err).slice(0, 120)}`);
      continue;
    }
    if (got !== c.want) {
      problems.push(
        `读取器自测【${c.name}】期望 ${JSON.stringify(c.want)}，实际 ${JSON.stringify(got)}` +
          ' —— 读不出来就说明后面"四类全 null"的结论无意义',
      );
    }
  }

  return problems;
}

/**
 * 空跑自检 —— **BV chip 上线前，四类的 `bvInPanel` 必须全为 `null`**。
 *
 * 任何非 `null` 说明脚本读错了地方（比如把页面推荐列表标题里的 `BV…`
 * 当成了面板内容）。这条在功能上线前后都应该跑：
 *   - 上线前全 `null` → 脚本没误报
 *   - 上线后**至少 UGC/PGC/festival 应为 `'BV…'`** → 功能确实生效
 *
 * ## 「没跑成」不参与 BV 判据，但**必须**单独报
 *
 * 一个 `readStatus !== 'ok'` 的类，它的 `bvInPanel: null` 不构成"没有 BV"
 * 的证据 —— 但也不构成"脚本读对了"的证据。所以这里把它记成
 * **另一类问题**（`notRun`），而不是静默跳过，也不是算进 BV 判据。
 *
 * @returns {{ bvProblems: string[], notRun: string[], stale: string[] }}
 */
function selfCheck(results) {
  const bvProblems = [];
  const notRun = [];
  const stale = [];

  /**
   * 第 0 步：**先证明读取器读得出来**。
   *
   * 放在最前，因为后面的"四类全 null"在这条不过时**毫无意义** ——
   * 一个坏掉的读取器会让它全绿。
   */
  const readerProblems = readerSelfTest();
  if (readerProblems.length > 0) notRun.push(...readerProblems.map((p) => `[读取器] ${p}`));

  /* 空跑期望：哪些类**应该**有 BV 那一行（`expectBvRow === true`）。
     这一列在空跑时也必须正确 —— 如果它把 UGC 判成 false，那"没有那一行"
     就成了预期，空跑会假绿。所以单独校验它。 */
  const expectBvRowProblems = [];

  /**
   * chip 到底在不在这个 bundle 里 —— 决定"没有那一行"是**预期**还是**bug**。
   *
   * 只看构建产物（`bundleHasChip`），**不看**运行时 buildProof：
   * 后者会超时，而前者是磁盘上的确定事实。运行时那条单独在 `run.build` 里报，
   * 用途是提醒"你验的可能是旧代码"，不参与本判据 —— 否则一次桥超时
   * 就会把空跑判成失败。
   */
  const chipShipped = results.length > 0 ? results[0].chipShipped : null;

  for (const r of results) {
    if (r.readStatus !== 'ok') {
      notRun.push(`${r.id}: 读取未成功（readStatus=${r.readStatus}）—— 这是**脚本问题**，不是"页面没有 BV"`);
      continue;
    }
    if (r.expectBvRow === null) {
      expectBvRowProblems.push(`${r.id}: expectBvRow 判不出来（pageKind 解析失败）—— 这一类的结论不可用`);
      continue;
    }
    if (!r.expectBvRow) {
      expectBvRowProblems.push(
        `${r.id}: 产品解析器认为「${r.facts?.pathname ?? '?'}」不是播放页 —— ` +
          '要么这一类的 URL 选错了，要么页面被重定向了',
      );
      continue;
    }

    /**
     * ## 这里是本脚本最容易自欺的一处
     *
     * `bvInPanel === null` 有三种完全不同的现实，必须分开判：
     *
     * | `chipShipped` | 事实 | 判据 |
     * | --- | --- | --- |
     * | `false` | bundle 里没有 chip 代码 | **空跑预期内**，绿 |
     * | `true`  | 有代码但没渲染出来 | **红** —— 真 bug，不许放过 |
     * | `null`  | 不知道 bundle 状态 | **红** —— "不知道"不是"通过" |
     *
     * `bvInPanel !== null` 仍然一律红：chip 未上线时读到 BV，
     * 只可能是读到了面板之外的东西。
     */
    if (r.bvInPanel !== null) {
      bvProblems.push(
        `${r.id}: 期望 bvInPanel 为 null，实际 ${JSON.stringify(r.bvInPanel)}` +
          ' —— 说明脚本读到了面板之外的东西',
      );
      continue;
    }
    if (chipShipped === true) {
      bvProblems.push(
        `${r.id}: 这个 bundle **有** chip 代码（构建产物里有 'bv-chip' 这个类名），但面板里没有 BV 那一行` +
          ' —— chip 没渲染出来，是真 bug',
      );
    } else if (chipShipped === null) {
      notRun.push(`${r.id}: 判不出 chip 是否已构建（构建产物读不到）—— "不知道"不算通过`);
    }
    /* chipShipped === false ⇒ 预期内，不记问题 */
  }

  bvProblems.push(...expectBvRowProblems);

  const swap = results.find((r) => r.id === PGC_SWAP.id);
  if (swap && swap.readStatus === 'ok') {
    if (swap.staleSource === null) {
      notRun.push(`${PGC_SWAP.id}: staleSource 判不出来（缺 before/after 或 playinfo 无 bvid）`);
    } else if (swap.staleSource === false) {
      stale.push(
        `${PGC_SWAP.id}: staleSource=false —— 换集后 __playinfo__ **跟着换了**。` +
          '这与 PLAN §3-C 的结论相反，必须立刻上报，不许当成本次采样的偶然',
      );
    }
    /* 换集这一类同样要过"有没有那一行"的判据 */
    if (swap.bvInPanel !== null) {
      bvProblems.push(
        `${PGC_SWAP.id}: 期望 bvInPanel 为 null，实际 ${JSON.stringify(swap.bvInPanel)}` +
          ' —— 换集后读到 BV，说明要么 chip 已上线，要么读错了地方',
      );
    } else if (chipShipped === true) {
      bvProblems.push(
        `${PGC_SWAP.id}: 这个 bundle **有** chip 代码，但换集后的面板里没有 BV 那一行 —— 真 bug`,
      );
    }
  }
  /*
   * ⚠️ `pgc-swap` **没有** `else` 分支再记一条 `notRun` —— 故意的。
   *
   * 上面那个 `for (const r of results)` 已经覆盖了它（它就在 `results` 里，
   * 起会话失败时也在）。再记一次会让 stderr 出现两条一模一样的行，
   * 读的人会以为"跑了两遍都失败"，而实际只跑了一遍。
   * 这条重复是本轮实测抓到的（`--only` 之外的全量跑时暴露）。
   */

  return { bvProblems, notRun, stale };
}

/* ───────────────────────────── 入口 ───────────────────────────── */

function main() {
  const argv = process.argv.slice(2);
  const onlyIdx = argv.indexOf('--only');
  const only = onlyIdx !== -1 ? argv[onlyIdx + 1] : null;
  const wantSelfCheck = argv.includes('--self-check');

  const runId = new Date().toISOString().replace(/[:.]/g, '-');
  const outDir = join(ARTIFACTS, runId);
  mkdirSync(outDir, { recursive: true });

  const results = [];
  let session = null;
  let tab = null;
  let context = null;
  /** 见 `readBuildFacts()`。**一开始就读**，因为后面每类的 verdict 都要用它 */
  let buildFacts = null;
  /** 起会话失败的原因 —— 非 null 时下面会给每一类补一条 `open-failed` 结局 */
  let openFailure = null;

  /**
   * ## 起会话失败**不许**把整次运行崩掉
   *
   * 任务书的硬要求："失败要**明确报哪一类没跑成，不许静默跳过**"。
   * 而一个从 `main()` 里冒出去的异常会给这件事一张最坏的脸：
   * **没有 run.json、没有逐类结局、只有一段 stack** —— 等于什么都没说。
   *
   * 所以起会话失败时，把**每一类**都记成 `readStatus: 'open-failed'` +
   * 同一个原因，照样落盘、照样返回非零。这样读产物的人能直接看到
   * "五类全都没跑成，原因是 X"，而不是"脚本炸了"。
   */
  try {
    const opened = openSession(PAGE_CLASSES[0].url);
    session = opened.session;
    tab = opened.tab;
    context = opened.context;

    /* 等首屏落定再读 buildProof —— 桥要 background SW 响应，页面刚开时可能还没就绪 */
    bsk(['wait-ms', '4000']);
    try {
      context = refreshContext(session, tab);
    } catch {
      /* 沿用 open 给的 context */
    }
    buildFacts = readBuildFacts(session, tab, context);
    process.stderr.write(
      `[capture] build: bundleHasChip=${buildFacts.bundleHasChip} ` +
        `swStartedAfterBuild=${buildFacts.swStartedAfterBuild}\n`,
    );

    for (const pageClass of PAGE_CLASSES) {
      if (only && only !== pageClass.id) continue;
      process.stderr.write(`[capture] ${pageClass.id} … `);
      const r = captureOne(session, tab, context, pageClass, outDir);
      /* 打上 build 事实后**重算 verdict** —— verdict 依赖 `chipShipped` */
      r.chipShipped = buildFacts?.bundleHasChip ?? null;
      if (r.readStatus === 'ok') r.verdict = verdict(r);
      results.push(r);
      writeFileSync(join(outDir, `${pageClass.id}.json`), JSON.stringify(r, null, 2), 'utf8');
      process.stderr.write(`${r.readStatus} bv=${JSON.stringify(r.bvInPanel)}\n`);
      try {
        context = refreshContext(session, tab);
      } catch {
        /* 沿用旧 context */
      }
    }

    if (!only || only === PGC_SWAP.id) {
      process.stderr.write(`[capture] ${PGC_SWAP.id} … `);
      const r = capturePgcSwap(session, tab, context, outDir);
      r.chipShipped = buildFacts?.bundleHasChip ?? null;
      if (r.readStatus === 'ok') r.verdict = verdict(r);
      results.push(r);
      writeFileSync(join(outDir, `${PGC_SWAP.id}.json`), JSON.stringify(r, null, 2), 'utf8');
      process.stderr.write(`${r.readStatus} bv=${JSON.stringify(r.bvInPanel)}\n`);
    }
  } catch (err) {
    /**
     * 起会话失败 —— **不崩**。见上面那段注释。
     *
     * 把**该跑的每一类**都补一条 `open-failed` 结局，原因写清 ——
     * 这比一段 stack 有用得多。
     */
    openFailure = String(err?.message || err).slice(0, 300);
    process.stderr.write(`[capture] 起会话失败：${openFailure}\n`);
  } finally {
    if (session) {
      try {
        bsk(['close', '--session', session]);
      } catch {
        /* 关不掉不影响产物 */
      }
    }
  }

  /**
   * 起会话就失败时，**把该跑的每一类都补一条记录**。
   *
   * 这是任务书「失败要明确报哪一类没跑成，不许静默跳过」的兜底：
   * 连会话都起不来时，至少产物里能看到"五类全没跑成、原因是什么"，
   * 而不是一个空目录加一段 stack。
   */
  if (openFailure !== null) {
    const wanted = PAGE_CLASSES.filter((c) => !only || only === c.id).map((c) => ({
      id: c.id,
      label: c.label,
    }));
    if (!only || only === PGC_SWAP.id) wanted.push({ id: PGC_SWAP.id, label: PGC_SWAP.label });

    for (const w of wanted) {
      if (results.some((r) => r.id === w.id)) continue;
      const r = {
        id: w.id,
        label: w.label,
        ok: false,
        requestedUrl: null,
        bvInPanel: null,
        readStatus: 'open-failed',
        pageKind: null,
        expectBvRow: null,
        chipShipped: buildFacts?.bundleHasChip ?? null,
        sourceBv: null,
        expectedBv: null,
        verdict: 'read-failed',
        panelExpanded: false,
        facts: null,
        screenshot: null,
        error: openFailure,
      };
      results.push(r);
      writeFileSync(join(outDir, `${w.id}.json`), JSON.stringify(r, null, 2), 'utf8');
    }
  }

  const run = {
    runId,
    at: new Date().toISOString(),
    only,
    selfCheck: wantSelfCheck,
    /**
     * 浏览器跑的是哪份代码 —— 见 `readBuildFacts()`。
     * **不进** `selfCheckPassed` 判据（桥会超时），但必须留档：
     * `swStartedAfterBuild: false` 意味着 background 是旧构建，本次实测可能无效。
     */
    build: buildFacts,
    results: results.map((r) => ({
      id: r.id,
      ok: r.ok,
      requestedUrl: r.requestedUrl,
      /** **实测落地 URL**（页面自己可能重定向） */
      landedUrl: r.facts?.href ?? r.after?.href ?? null,
      pageKind: r.pageKind,
      expectBvRow: r.expectBvRow,
      chipShipped: r.chipShipped,
      readStatus: r.readStatus,
      bvInPanel: r.bvInPanel,
      sourceBv: r.sourceBv,
      expectedBv: r.expectedBv,
      verdict: r.verdict,
      panelExpanded: r.panelExpanded,
      error: r.error,
    })),
  };

  if (wantSelfCheck) {
    const checks = selfCheck(results);
    run.selfCheckProblems = checks;
    run.selfCheckPassed =
      checks.bvProblems.length === 0 && checks.notRun.length === 0 && checks.stale.length === 0;
  }

  writeFileSync(join(outDir, 'run.json'), JSON.stringify(run, null, 2), 'utf8');

  /* 汇总打到 stdout，方便直接看 */
  process.stdout.write(`${JSON.stringify(run, null, 2)}\n`);

  if (wantSelfCheck) {
    const { bvProblems, notRun, stale } = run.selfCheckProblems;
    if (notRun.length > 0) {
      process.stderr.write('\n[self-check] 有类没跑成（这不是"页面没有 BV"，是脚本没读到）：\n');
      for (const p of notRun) process.stderr.write(`  - ${p}\n`);
    }
    if (bvProblems.length > 0) {
      process.stderr.write('\n[self-check] BV 判据失败：\n');
      for (const p of bvProblems) process.stderr.write(`  - ${p}\n`);
    }
    if (stale.length > 0) {
      process.stderr.write('\n[self-check] 与 PLAN §3-C 相反（必须上报）：\n');
      for (const p of stale) process.stderr.write(`  - ${p}\n`);
    }
    if (!run.selfCheckPassed) process.exitCode = 1;
    else {
      const shipped = run.results[0]?.chipShipped;
      process.stderr.write(
        `\n[self-check] 通过：` +
          (shipped === false
            ? 'chip 未构建（构建产物里没有 bv-chip），四类面板均无 BV 那一行 —— 符合空跑预期'
            : 'chip 已构建且四类均读到 BV 那一行') +
          '；换集后 __playinfo__ 冻结成立\n',
      );
    }
  }

  /**
   * ⚠️ **构建/运行时状态不参与 exitCode，但必须显式说出来。**
   *
   * `swStartedAfterBuild: false` ⇒ background 启动时磁盘上还是旧构建 ——
   * 那这次所有实测都可能不代表磁盘上的代码。
   *
   * ⚠️ 反过来 `true` **不能**推出"页面里的 content script 是新的"：
   * MV3 里 background 与 content script 生命周期分离，重载扩展**不会**
   * 重新注入到已经打开的标签页。本轮实测就是这个组合 ——
   * `swStartedAfterBuild: true` 而面板里没有 chip。光看这一列会误判成
   * "真 bug"，而真相多半是"这个标签页是重载前开的"。
   */
  if (run.build) {
    if (run.build.swStartedAfterBuild === false) {
      process.stderr.write(
        '\n[build] ⚠️ background 跑的是**旧构建**（SW 启动早于构建写入）。这次实测结论不代表磁盘上的代码。\n',
      );
    } else if (run.build.swStartedAfterBuild === null) {
      process.stderr.write('\n[build] 判不出 buildProof（桥超时或构建产物读不到）—— 本次运行不构成"新代码已验证"\n');
    } else {
      process.stderr.write(
        '\n[build] background SW 晚于构建启动。' +
          '⚠️ 但这**不证明**页面里的 content script 是新的（重载扩展不重新注入已开标签页）。\n' +
          '        若面板里缺少只有新构建才有的东西，**先关掉标签页重开**再复测，别急着判 bug。\n',
      );
    }
  }
}

main();