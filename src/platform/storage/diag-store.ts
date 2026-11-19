/**
 * 诊断日志 —— 存在 `storage.local` 里的、按实例分 key 的合并环形缓冲。
 *
 * ## 为什么在 `platform/`
 *
 * 它原来是 `background/login-window.ts` 的一部分（因为最早只有登录窗口用它）。
 * 但 options 的「诊断」分区也要读日志，而 **`entrypoints` 不许依赖 `background`** ——
 * 所以实现下沉到 `platform/storage`，两边都从这里取。
 *
 * ## 为什么按实例分 key（取代旧「30 条够」的注释）
 *
 * 旧实现里 `diag()` 是"读整个数组 → push → 写回"。`incognito: "split"` 下
 * 普通/无痕是**两个 SW 实例共享同一个 `storage.local`**：两边并发写会互相覆盖，
 * 实测 5 页面各 6 条共 30 条只存下 6 条（丢 24 条）。**扩容不修并发只会把
 * "缺段"放大到 500 条的规模**，所以分 key 与扩容是不可拆的同一个改动：
 *
 * - 写入：`diag()` 只读写自己的 `pluma:diag:<instanceId>`，每个 key 只有一个
 *   实例写（单事件循环），push 后 `slice(-500)`；`detail` 截到 600 字符与
 *   `trace()` 对齐。旧 key `pluma:diag` 只读兼容，升级后不再写。
 * - 读取：`readDiag()` 用 `get(null)` 列举所有实例 key + 旧 key，按 `at` 归并
 *   排序、复合键 `from|at|step|detail` 去重（同毫秒不同 step 合法）、
 *   最后 `slice(-500)`；对外签名、时间正序与 `catch → []` 语义完全不变。
 *
 * `diagChain` 串行化、`traceChain` 独立、`withTimeout` / `WRITE_TIMEOUT_MS=3000`
 * 的防悬挂语义一律保持不变。
 */

import type { DiagEntry, LogLevel, LogSource } from '@shared/types/diagnostics';

export type {
  AdCleanView,
  DiagEntry,
  DiagRow,
  DiagTraceView,
  ExportLogV2,
  ExportScope,
  ExportSummary,
  HealthCounts,
  HealthOverview,
  HealthSeverity,
  LogCounts,
  LogEntryView,
  LogLevel,
  LogSource,
  LoadingStatus,
  LogsMeta,
  TimelineEvent,
} from '@shared/types/diagnostics';

/** 旧版单 key（只读兼容：历史日志不能凭空消失） */
export const DIAG_KEY = 'pluma:diag';
/** 新版按实例分 key 的前缀 */
export const DIAG_PREFIX = 'pluma:diag:';

/** 合并后保留条数。30 → 500：一次页面加载约 8-10 条，500 才有问题前的时间纵深 */
export const DIAG_LIMIT = 500;
/** 单条 `detail` 上限，与 `trace()` 对齐 */
export const DIAG_DETAIL_MAX = 600;

/** 本实例写入的 key */
export function diagKey(id: string): string {
  return DIAG_PREFIX + id;
}

/**
 * 本实例的随机 ID。
 *
 * 模块级变量在同一个 background 进程里是稳定的，而 split 模式下普通/无痕
 * 是两个独立进程 → 各自生成不同的 ID。
 * **这比任何 API 探测都可靠**：不依赖"能否看到对方分区"这类不确定行为。
 */
const INSTANCE_ID = Math.random().toString(36).slice(2, 8);

export function instanceId(): string {
  return INSTANCE_ID;
}

/**
 * 写入队列 —— 把并发的 `diag()` 串行化。
 *
 * ## 为什么必须有（2026-10-27 实测复现的真 bug）
 *
 * `diag()` 是典型的 **read-modify-write**：
 *
 * ```
 * get() → list.push() → set()
 * ```
 *
 * 多个 content script 同时上报时，两次 get 会读到**同一份快照**，
 * 后写的那个把先写的整条覆盖掉。
 *
 * 实测（5 个页面各 6 条，共 30 条）：**只存下 6 条，丢了 24 条**。
 * 表现是"诊断日志看不出问题"—— 因为大部分记录根本没落盘。
 *
 * 分 key 之后这条链只串行化**本实例**的写入；跨实例不再共享同一个 key，
 * 所以两条链各管各的、互不覆盖。
 *
 * ## 为什么是 Promise 链而不是锁
 *
 * 这里只有单线程（一个 SW 实例一个事件循环），不需要真锁。
 * 把每次写入挂在上一次之后，就保证"读到的是上一条写完的结果"。
 *
 * ## ⚠️ 但**绝不能**让"一次卡住"变成"永久悬挂"（2026-11-10 修）
 *
 * ### 原实现的问题
 *
 * 原来 `diag()` 和 `trace()` **共用同一个模块级 `pending`**：
 *
 * ```ts
 * let pending: Promise<void> = Promise.resolve();
 * export function diag(...)  { pending = pending.then(...); return pending; }
 * export function trace(...) { pending = pending.then(...); return pending; }   // ← 同一条链
 * ```
 *
 * 只要链上**任何一次** `chrome.storage.local.get/set` 卡住（SW 挂起、storage 争用），
 * 整条链就永久悬挂，之后**所有** `diag()` / `trace()` 都返回那个卡住的 Promise。
 *
 * 后果是**诊断功能整体失效且无感知** —— 日志一条不写，而调用方拿到的
 * 只是"一个永远不 resolve 的 Promise"（多数地方 `void` 掉，看起来一切正常）。
 * 更糟的是它会让后续排查**全部误判**：看到"日志里没有"就以为"代码没执行"。
 *
 * ### 现在的做法：**每类通道各自一条链 + 每次写入都有超时**
 *
 * - `diag()` 一条链，`trace()` 一条链 —— 互不牵连
 * - **每次写入与超时竞速**（`WRITE_TIMEOUT_MS`）：超时后链**继续往下走**，
 *   不会因为一次卡住而把后面全堵死
 * - 语义完全不变：仍是 `DIAG_LIMIT` 条环形缓冲、时间正序、静默失败
 */
export const WRITE_TIMEOUT_MS = 3000;

/** `diag()` 专用链 */
let diagChain: Promise<void> = Promise.resolve();
/** `trace()` 专用链（与 `diag()` 分开，互不牵连） */
let traceChain: Promise<void> = Promise.resolve();

/**
 * 把一次写入包成"最多等 `WRITE_TIMEOUT_MS`"。
 *
 * ⚠️ 超时**不抛错**，resolve 掉 —— 目的是让链继续，而不是报告失败。
 * 诊断本身失败不需要任何人知道（调用方全是 `void`）。
 */
function withTimeout(task: () => Promise<void>): Promise<void> {
  return new Promise<void>((resolve) => {
    let settled = false;
    const done = (): void => {
      if (settled) return;
      settled = true;
      resolve();
    };
    // 不清理句柄：它最多存活 3s，清理逻辑只会多出错面
    setTimeout(done, WRITE_TIMEOUT_MS);
    void task().then(done, done);
  });
}

/** `diag()` 的可选显式元数据；不传时由 core 从 step/detail 推断 */
export interface DiagWriteOptions {
  level?: LogLevel;
  source?: LogSource;
}

/** 记录一条诊断信息（只保留本实例最近 `DIAG_LIMIT` 条） */
export function diag(step: string, detail?: string, opts?: DiagWriteOptions): Promise<void> {
  diagChain = diagChain.then(() =>
    withTimeout(async () => {
      try {
        const key = diagKey(INSTANCE_ID);
        const bag = await chrome.storage.local.get(key);
        const list = (bag[key] as DiagEntry[] | undefined) ?? [];
        const entry: DiagEntry = {
          at: Date.now(),
          step: String(step).slice(0, 60),
          from: INSTANCE_ID,
          ...(detail === undefined ? {} : { detail: String(detail).slice(0, DIAG_DETAIL_MAX) }),
          ...(opts?.level === undefined ? {} : { level: opts.level }),
          ...(opts?.source === undefined ? {} : { source: opts.source }),
        };
        list.push(entry);
        await chrome.storage.local.set({ [key]: list.slice(-DIAG_LIMIT) });
      } catch {
        // 诊断失败不能影响主流程
      }
    }),
  );
  return diagChain;
}

/** 把任意运行时的 `at` 收成有限数字，防止历史脏数据让排序不稳定 */
function atOf(entry: DiagEntry): number {
  return typeof entry.at === 'number' && Number.isFinite(entry.at) ? entry.at : 0;
}

/**
 * 合并排序：at 升序为主键，同毫秒再按 from / step / detail 作稳定次级键。
 * 次级键保证两个实例即便写出相同的 at，结果也完全确定。
 */
function compareEntries(a: DiagEntry, b: DiagEntry): number {
  const da = atOf(a);
  const db = atOf(b);
  if (da !== db) return da - db;

  const fa = String(a.from ?? '');
  const fb = String(b.from ?? '');
  if (fa !== fb) return fa < fb ? -1 : 1;

  const sa = String(a.step ?? '');
  const sb = String(b.step ?? '');
  if (sa !== sb) return sa < sb ? -1 : 1;

  const ta = String(a.detail ?? '');
  const tb = String(b.detail ?? '');
  return ta < tb ? -1 : ta > tb ? 1 : 0;
}

/**
 * 复合键去重：同毫秒、不同 step 是合法的两条，不能按 `at` 单独去重。
 * 分 key 后正常情况下不会重复，这是防御列举重复读等意外的安全网。
 */
function dedupeKey(entry: DiagEntry): string {
  return `${String(entry.from ?? '')}|${String(atOf(entry))}|${String(entry.step ?? '')}|${String(entry.detail ?? '')}`;
}

/**
 * 读取诊断日志，**时间正序（最旧在前）**。
 *
 * ⚠️ 这是**数据层**的顺序，与写入顺序一致，导出诊断包也按它。
 * 界面展示是**最新在上**，倒序在渲染层做（`options/sections/diagnostics.tsx`
 * 的 `LogList`）。**别为了显示去改这里** —— 会让导出文件和分析脚本跟着变。
 *
 * 读所有 `pluma:diag:*` 实例 key + 旧 `pluma:diag` 后合并；
 * 读失败仍返回 `[]`（调用方靠 `LogsMeta.ok` 区分"读失败"与"真没日志"）。
 */
export async function readDiag(): Promise<DiagEntry[]> {
  try {
    const bag = await chrome.storage.local.get(null);
    const merged: DiagEntry[] = [];
    for (const [key, value] of Object.entries(bag)) {
      if (key !== DIAG_KEY && !key.startsWith(DIAG_PREFIX)) continue;
      if (!Array.isArray(value)) continue;
      for (const item of value as DiagEntry[]) {
        if (item && typeof item === 'object') merged.push(item);
      }
    }

    const seen = new Set<string>();
    const unique: DiagEntry[] = [];
    for (const entry of merged) {
      const signature = dedupeKey(entry);
      if (seen.has(signature)) continue;
      seen.add(signature);
      unique.push(entry);
    }
    unique.sort(compareEntries);
    return unique.slice(-DIAG_LIMIT);
  } catch {
    return [];
  }
}

// ─────────────────────────── 定位追踪通道 ───────────────────────────

/**
 * 定位追踪的 storage key —— **与主日志分开，独立存活**。
 *
 * ## 为什么必须有单独通道（2026-11-10 第七轮，smoke 发现）
 *
 * `diag()` 是 30 条环形缓冲，而 `page/quality` 在播放中**每几秒写一轮、
 * 一次 3 条** —— 几分钟就把缓冲冲干净。
 *
 * 于是出现了两次误判：调者看到"没有任何 `onMessage` / `entered` 日志"，
 * 就以为"这条代码没执行"，而实际上**它执行了，只是被挤掉了**。
 *
 * 第七轮之前的排查因此反复跑偏。
 *
 * ## 两个通道的设计
 *
 * | 通道 | 语义 | 保留 |
 * | --- | --- | --- |
 * | `diag()` → `pluma:diag` | 事件流（发生过什么） | 30 条环形 |
 * | **`trace()`** → `pluma:diag-trace` | **最近一次的定位结果**（覆盖写） | **1 条** |
 *
 * 覆盖写是刻意的：定位只需要"现在这一点是什么"，不需要历史。
 * 这保证**永远看得见最近一次**，不会被任何高频日志挤掉。
 */
export const DIAG_TRACE_KEY = 'pluma:diag-trace';

/** 追踪记录（覆盖写，只有最近一条） */
export interface DiagTrace {
  at: number;
  /** 哪一段（如 `diag/facts`） */
  step: string;
  /** 结果摘要（已截断，不会很大） */
  detail: string;
  /** 哪个实例写的（split 模式下普通/无痕是两个 SW） */
  from: string;
}

/** `detail` 的最大长度 —— 覆盖写要保证一条记录不会把 storage 撑大 */
export const DIAG_TRACE_DETAIL_MAX = 600;

/**
 * 写一条定位追踪（**覆盖**上一条，不追加）。
 *
 * ⚠️ 失败静默：定位通道坏掉不应该影响主流程。
 *
 * @param step 哪一段
 * @param detail 结果摘要（会被截断到 `DIAG_TRACE_DETAIL_MAX`）
 */
export function trace(step: string, detail: string): Promise<void> {
  traceChain = traceChain.then(() =>
    withTimeout(async () => {
      try {
        const entry: DiagTrace = {
          at: Date.now(),
          step: step.slice(0, 60),
          detail: String(detail).slice(0, DIAG_TRACE_DETAIL_MAX),
          from: INSTANCE_ID,
        };
        await chrome.storage.local.set({ [DIAG_TRACE_KEY]: entry });
      } catch {
        /* 定位失败不影响主流程 */
      }
    }),
  );
  return traceChain;
}

/** 读当前那条追踪记录；没有或读失败返回 `null` */
export async function readDiagTrace(): Promise<DiagTrace | null> {
  try {
    const bag = await chrome.storage.local.get(DIAG_TRACE_KEY);
    const raw = bag[DIAG_TRACE_KEY] as unknown;
    if (!raw || typeof raw !== 'object') return null;
    const o = raw as Record<string, unknown>;
    if (typeof o.step !== 'string' || typeof o.detail !== 'string') return null;
    return {
      at: typeof o.at === 'number' ? o.at : 0,
      step: o.step,
      detail: o.detail,
      from: typeof o.from === 'string' ? o.from : '?',
    };
  } catch {
    return null;
  }
}
