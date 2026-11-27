/**
 * 健康概览与日志摘要（纯函数，不碰 chrome / DOM）。
 *
 * ## fail-closed 是硬纪律
 *
 * 三态必须用正向白名单：`ok === true` → good，`ok === false` → bad，
 * `ok === undefined`（以及任何未知值）→ unknown。
 * 绝不能写 `!ok` 或 `ok !== false` —— 那会把「没读到」算成正常，
 * 与 `collect.ts` 的 `tipFor()` 三态口径直接冲突。
 *
 * ## 2026-11-20 全量复核：`ok: false` 只允许表达真故障
 *
 * 本函数**不自己判故障**，只忠实计数上游给的三态。上游 `collect.ts` 里
 * 保留 `ok: false` 的只有：InPrivate 未允许、基线真的坏（`video` 页的
 * client-written / unparsable / absent）、凭据未配置、总开关关闭、全局规则 0、
 * "页面说装了标签页规则却读到 0"；"无提升 / 播放页 absent / 标签页规则 0
 * （页面没要求装）/ adClean dead"都已改成中性或警告，不再进 bad。
 *
 * ⚠️ **2026-11-27 补**：`pgc` / `festival` 页的 `client-written` /
 * `unparsable` 也不再落 bad（ADR 0024：那两类页「没有，且不做」主账号基线，
 * 三种 reason 都是结构性必然）。所以上面那句"基线真的坏"现在**只对
 * `video` 页成立** —— 本函数看不到 reason，那条判据在 `collect.ts` 里。
 *
 * ## 2026-11-23：净化档位收敛成 `adCleanBucket()`
 *
 * 播放页的 `dead` 从 warn 再降一级到**中性**（用户裁决「改成不报警」）。
 * 判据只写在那个导出函数里，面板侧两处色调与概览卡跳转也调它 ——
 * 五处口径同源，不再靠"记得同步改"。
 */

import type {
  AdCleanView,
  DiagEntry,
  DiagRow,
  HealthCounts,
  HealthOverview,
  HealthSeverity,
  LogCounts,
  LogsMeta,
} from '@shared/types/diagnostics';
import type { PlayPageInfo } from '@shared/utils/video-page';

import { isLogLevel, normalizeLogLevel } from './log-level';

/**
 * 加载结局的最小结构。真实 `LoadingOutcome` 带 `snapshot` 等字段，
 * 结构化类型下可原样传入；core 不能反向 import content 的类型。
 */
export interface LoadingOutcomeLite {
  kind: 'ok' | 'absent' | 'unanswered';
}

/** 由四档计数推严重度：bad > warn > unknown > good */
export function severityOf(counts: HealthCounts): HealthSeverity {
  if (counts.bad > 0) return 'bad';
  if (counts.warn > 0) return 'warn';
  if (counts.unknown > 0) return 'unknown';
  return 'good';
}

/**
 * 页内净化观测该落在哪一档 —— **全仓唯一**的判据（2026-11-23）。
 *
 * ## 为什么必须收敛成一个导出函数
 *
 * 同一个判断原本散在**五处**：
 *
 * | # | 位置 | 形态 |
 * | --- | --- | --- |
 * | 1 | 本文件 `computeOverview()` | `add('warn')` |
 * | 2 | `panel/diagnostics.ts` `bucketOfAdClean()` | `return 'warn'`（概览卡跳转用） |
 * | 3 | `panel/diagnostics.ts` `adCleanSection()` 结论句色调 | `note.classList.add('warn')` |
 * | 4 | 同上，计数行色调 | `markedRow.classList.add('warn')` |
 * | 5 | `core/diagnostics/export-model.ts` 经 `computeOverview()` | 与 #1 同源但**入参不同** |
 *
 * 2026-11-20 已经因为「三处口径不一致」让活动页凭空多一个"异常"，
 * 本轮（播放页误报「需处理」）是同一类病的第二次发作。所以判据收敛到这里，
 * 其余四处一律**调用**它，不许再写一遍 `verdict === 'dead'`。
 *
 * ## 播 放页的 `dead` 为什么是中性而不是 warn
 *
 * `dead` 的含义是「整页连一个像广告位的候选都没有」= **判据可能失效**。
 * 但番剧 / 普通视频播放页**本来就没有信息流广告位** —— 那里的 `dead`
 * 是结构性必然，不是证据。真机日志里它恒定挂着 1 个「需处理」，
 * 长期效果是教用户忽略这个颜色（告警疲劳，本项目在 `suspect` 那档记过同一条）。
 *
 * 用户 2026-11-23 裁决（verbatim）：「改成不报警（中性）」。
 *
 * ## ⚠️ 三态纪律：降级成**中性（unknown）**，不是 `ok: true`
 *
 * 「页面本来没广告位」≠「净化正常工作」。落 `good` 就是一次谎报 ——
 * 那会让"选择器全挂了"与"这页真的没广告"在概览卡上变得一模一样。
 *
 * ## `containerMissing` 仍然 warn
 *
 * 它与 `verdict` 是**两条独立证据轴**：`containerMissing` 说的是"15 秒内
 * 连一个已知内容容器都没出现"，那是时间维度的观测，比"此刻数不到"强得多，
 * 与"这页本来没广告"不冲突 —— 所以本轮不动它。
 *
 * ## 活动页（`festival`）一并降级（2026-11-23 第三轮，用户补充裁决）
 *
 * 上一轮按用户 verbatim「改成不报警（中性）」**逐字**只降了 `pgc` / `video`，
 * 于是活动页出现了**文案说"正常"、计数仍 warn** 的不一致 —— 因为
 * `adCleanVerdictText()`（`panel/diagnostics.ts`）早已把活动页也算进"播放页"
 * （`playPageKind !== null && ad.verdict !== 'working'` → 「本页没有广告位（正常）。」）。
 *
 * 用户本轮裁决：**一并降级**。理由是同一条：活动页与番剧 / 普通视频播放页一样
 * **本来就没有信息流广告位**，那里的 `dead` 是结构性必然，不是证据。
 * 三态纪律不变 —— 仍是 `unknown`，**不是** `ok: true`。
 *
 * @param ad 来自 `inspectAdClean()` 的观测
 * @param playPageKind 当前播放页类型，**只**来自 `parsePlayPage()`。
 *   不传（或 `null`）时按"类型未知"处理 → 保留旧的 warn 口径。
 * @returns 三态档位（`good` / `warn` / `unknown`），调用方自行决定怎么用
 */
export function adCleanBucket(
  ad: AdCleanView,
  playPageKind?: PlayPageInfo['kind'] | null,
): 'good' | 'warn' | 'unknown' {
  /**
   * ⚠️ **`containerMissing` 必须排在最前**（`working` 之前）。
   *
   * 它是时间维度的证据（15 秒内一个已知内容容器都没出现），比"此刻页面上
   * 数得到几处"强得多：哪怕现在已经标记了 5 处，「曾经 15 秒没容器」
   * 仍然说明页面结构与预期不符 —— 与 `adCleanVerdictText()` 的优先级一字不差。
   */
  if (ad.containerMissing === true) return 'warn';

  if (ad.verdict === 'working') return 'good';

  if (ad.verdict === 'dead') {
    /**
     * 三种播放页（`pgc` / `video` / `festival`）一律降级为中性。
     *
     * 用户 2026-11-23 第二轮只点了 `pgc` / `video`，第三轮补充裁决把
     * `festival` 一并纳入 —— 因为 `adCleanVerdictText()` 早已把活动页算进
     * 「播放页」，两侧必须同口径，否则活动页会「文案说正常、计数仍 warn」。
     * `undefined` / `null`（手工构造的测试数据、或不传第 5 参的老调用点）
     * 无法判类型 → 维持旧的 `warn` 口径（fail-closed，不猜）。
     */
    if (playPageKind === 'pgc' || playPageKind === 'video' || playPageKind === 'festival') {
      return 'unknown';
    }
    return 'warn';
  }

  // suspect：预筛宽于判据是设计，候选在而判据不命中多半正常 → 不报警也不报正常
  return 'unknown';
}

/**
 * 算四档指标：自检行 + 读日志结局 + 加载结局 + 页内净化观测。
 *
 * `adClean` 缺席时不计数（没观测就不产指标），与既有界面「缺数据就整段不画」一致。
 *
 * @param playPageKind 当前播放页类型（**只**来自 `parsePlayPage()`）。
 *   第 5 个参数是**可选**的：不传时 `dead` 仍按旧口径记 warn ——
 *   这样 `export-model.ts` 之外的老调用点（含既有单测的 4 参写法）行为不变。
 */
export function computeOverview(
  rows: readonly DiagRow[],
  logsMeta: LogsMeta,
  loading: LoadingOutcomeLite,
  adClean?: AdCleanView,
  playPageKind?: PlayPageInfo['kind'] | null,
): HealthOverview {
  const counts: HealthCounts = { good: 0, warn: 0, bad: 0, unknown: 0 };
  const add = (bucket: keyof HealthCounts): void => {
    counts[bucket] += 1;
  };

  for (const row of rows ?? []) {
    /**
     * 纯展示信息（对比结论 / 昵称短码 / 窗口数 / manifest incognito / 白名单版本…）
     * 没有好坏之分，不计入任何一档；仍照常显示在自检列表里。
     *
     * ⚠️ 必须在三态判断**之前**跳过，而且只看显式 `informational === true`：
     * `ok === undefined` 的真未知（读不到 / 判不出）仍要落 unknown，不能被吞掉。
     */
    if (row?.informational === true) continue;
    if (row?.ok === true) add('good');
    else if (row?.ok === false) add('bad');
    else add('unknown');
  }

  if (logsMeta?.ok === false) add('bad');
  else if (logsMeta?.ok === true) add('good');
  else add('unknown');

  if (loading?.kind === 'ok') add('good');
  else if (loading?.kind === 'unanswered') add('bad');
  else add('unknown'); // absent 是「本页没有这条通道」，中性/未知，不是失败

  if (adClean !== undefined && adClean !== null) {
    /**
     * 判据**只在这里**：`adCleanBucket()` 是全仓唯一的净化档位判据。
     *
     * 播放页的 `dead` 降级成中性（unknown）是本轮修复（用户裁决「改成不报警」）；
     * 不传 `playPageKind` 时保留旧口径（`dead` 记 warn），
     * 所以既有 4 参调用点一个一个都不用改。
     */
    const bucket = adCleanBucket(adClean, playPageKind);
    /**
     * ## 净化器在 `pgc` / `festival` 页**根本没启动** → 不产指标
     *
     * `entrypoints/content-home.content.ts` 的 `detectPage()` 只认 `home` / `video`，
     * 其余（番剧 `/bangumi/play/*`、活动 `/festival/*`）一律 `'other'`，
     * 而 `main()` 在 `kind === 'other'` 处**直接 return** —— `ensureAdStyle()`、
     * `applyAdClean()`、`installAdObserver()` 一个都没跑。
     *
     * 所以那两类页上的 `candidates: 0, marked: 0` **不是**「本页没有广告位」，
     * 而是「压根没观测」。把它算进任何一档都是在替一个没运行的功能表态 ——
     * 与 `adClean === undefined`（没观测就不产指标）同一语义。
     *
     * ⚠️ **只排除 `'unknown'`**。`containerMissing` 为真时在
     * `adCleanBucket()` 里排在所有 `dead` 判断**之前**，仍返回 `'warn'` ——
     * 那是时间维度的真证据（15 秒内一个已知容器都没出现），必须照常计数。
     * 若把排除条件放宽成"三种播放页一律不计数"，`video` 页的真警告会被一起吞掉。
     *
     * ⚠️ 这里**不许**再手写净化判据（去读 `ad.verdict` 或 `ad.containerMissing`）：
     * 判据只有 `adCleanBucket()` 一处，结构性断言钉着。
     */
    const adsNotRun =
      (playPageKind === 'pgc' || playPageKind === 'festival') && bucket === 'unknown';
    if (!adsNotRun) add(bucket);
  }

  return { ...counts, severity: severityOf(counts) };
}

/** 日志摘要计数；显式 level 优先，否则按 step/detail 推断 */
export function summarizeLogs(logs: readonly DiagEntry[]): LogCounts {
  const out: LogCounts = { error: 0, warning: 0, info: 0, debug: 0 };
  for (const entry of logs ?? []) {
    const level = isLogLevel(entry?.level)
      ? entry.level
      : normalizeLogLevel(String(entry?.step ?? ''), entry?.detail);
    if (level === 'E' || level === 'C') out.error += 1;
    else if (level === 'W') out.warning += 1;
    else if (level === 'I') out.info += 1;
    else out.debug += 1;
  }
  return out;
}
