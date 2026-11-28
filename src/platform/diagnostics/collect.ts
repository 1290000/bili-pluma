/**
 * 自检数据的采集 —— options「诊断」分区的唯一数据源。
 * （原独立自检页 2026-10-26 已并入并删除。）
 *
 * ## 为什么抽出来
 *
 * 这两处显示的是同一批事实（InPrivate 权限 / 分区 / 凭据 / DNR 规则 / 当前页取流数据）。
 * 抄两遍必然漂移 —— 而漂移的后果是**排障时两个页面给出不同结论**，那比只有一个页面更糟。
 *
 * ## 分层
 *
 * `platform/` 是唯一允许碰 `chrome.*` 的地方；本文件只采集"事实"，不做展示。
 * 文案（`tipFor`）虽然是文案，但它是对这批事实的**解读规则**，跟数据强耦合，
 * 所以也放这里 —— 两处 UI 都调它，就不会出现"一边说正常一边说异常"。
 */

import { redactForExport } from '@core/diagnostics/export-model';
import { queryPageState } from '@platform/page/page-state-client';
import { ROUTES_CHECKED_AT, ROUTES_REVISION } from '@shared/constants/routes';
import { readDiag, diag } from '@platform/storage/diag-store';
import { readPrimaryProfile } from '@platform/storage/primary-profile-store';
import { readStreamingIdentity } from '@platform/storage/streaming-identity-store';
import {
  DEFAULT_STREAMING_IDENTITY,
  type StreamingIdentity,
} from '@shared/constants/streaming-identity';
import type { PageTracksView, PrimaryBaselineReason } from '@shared/types/playinfo';
import { heightLabel, pageTierLabel } from '@shared/utils/quality';
import type { DiagRow } from '@shared/types/diagnostics';
import type { PlayPageInfo } from '@shared/utils/video-page';

/**
 * `DiagRow` 等规范类型已下沉到 `shared/types/diagnostics.ts`（core 要用它们，
 * 而 core 不许反向依赖 platform）。本模块保留原 import 路径的 re-export，
 * 现有调用方一个都不用改。
 */

/**
 * 主账号基线不可用的原因，翻成人话。
 *
 * ⚠️ `client-written` 是**最需要警惕**的一条：它意味着 `__playinfo__` 是页面发完
 * playurl 之后自己写的，那份数据属于播放账号身份。拿它当基线会让画质对比
 * 永远显示"没有提升"（ADR 0014 的验证门就是查这个）。
 */
const REASON_TEXT: Record<PrimaryBaselineReason, string> = {
  ssr: 'SSR，可用',
  'client-written': '取流账号身份，不可作基线',
  'same-identity': '同一身份，无需基线',
  absent: '本页数据源不含基线',
  unparsable: '有数据但解析不出轨道',
};

/**
 * 主账号昵称的**导出口径**：只留一个稳定的短码，不留任何昵称字符。
 *
 * ## 为什么不是「首尾各留一个字」
 *
 * 中文昵称按字符取首尾仍然高度可识别（`张*明`、`王*`），而导出日志是用户
 * 会**主动发给别人**排查的东西 —— 那等于把可识别信息随手交出去。
 *
 * ## 为什么是 hash 短码
 *
 * - 同账号稳定 → "这次读到的是不是上次那个号"仍然可判（这是诊断价值所在）；
 * - 不同账号不同 → 换号/换身份能被发现；
 * - 只有枚举化的 8 位十六进制串，昵称一个字符都不进 facts → 不进导出 JSON。
 *
 * 算法只需确定性，不需要密码学强度（昵称不是口令）：FNV-1a 32 位，对 UTF-16
 * 码元逐位混入，中文/emoji 同样能稳定出码。停在没有昵称时**原样保留那句
 * 「未读到」**——"没读到"与"读到了但脱敏"必须能一眼分开。
 *
 * ⚠️ 注意：这里只改诊断 facts 的导出口径。页内账号卡仍显示原文昵称
 * （用户自己的页面、自己的眼睛，不涉及分享）。
 *
 * @param uname 页面读到的昵称；`null` / 空串表示没读到
 * @returns 脱敏短码（`u_` + 8 位十六进制），或"未读到"的原文案
 */
export function redactNickname(uname: string | null | undefined): string {
  if (typeof uname !== 'string' || uname.trim().length === 0) {
    // 不说"可能未登录"：基线可用时用户确实登录了，只是这一路没读到昵称
    return '未读到昵称（不代表未登录）';
  }

  const text = uname.trim();
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `u_${hash.toString(16).padStart(8, '0')}`;
}

/**
 * 调用方**自己就在那个页面里**时（页内面板），直接传当前页数据。
 *
 * ## ⚠️ `undefined` 与 `null` 是两个不同的意思，**不要合并**
 *
 * | 传值 | 含义 | 行为 |
 * | --- | --- | --- |
 * | 不传（`undefined`） | "我不知道，你去查" | 走 `queryPageState()` —— **options 的现行行为** |
 * | `null` | "我查过了，就是没有" | **不查**，直接报"没有取流数据" |
 * | `PageTracksView` | "我手里就有" | **不查**，用它渲染那几行 |
 *
 * 合并这两者会出一个具体的错：面板在**首页 / 直播页**时手里就是 `null`，
 * 若当成 `undefined` 去 `queryPageState()`，那个函数会用 `chrome.tabs.query`
 * 找一个**别的**视频标签页 —— 于是面板在首页显示"打开任意视频页后可见"，
 * 甚至显示**另一个标签页**的取流数据。那是错的：面板说的是"当前页"。
 *
 * 单测：`tests/unit/platform/collect-injected-view.test.ts`。
 */
export interface CollectOptions {
  /** 见上方表格。不传 = 自己去查（options 行为不变） */
  pageView?: PageTracksView | null;
  /**
   * 当前页的播放页类型，由调用方用 `parsePlayPage(location.href)?.kind` 算好后传入。
   *
   * ## 为什么必须显式传，而不是在这里读 `location`
   *
   * 本模块同时被页内面板与 options 页调用；options 页的 `location` 根本不是 B站页面。
   * 更关键的是 AGENTS.md §4.3 的判据纪律：播放页识别只许走 `parsePlayPage()`，
   * 路径字面量只许留在 `video-page.ts` / `routes.ts`。这里只消费结论，不自己判 URL。
   *
   * | 传值 | 含义 |
   * | --- | --- |
   * | `undefined` | 调用方没给（老调用 / options）→ **不据此断言任何页面类型** |
   * | `null` | 调用方已确认当前不是受支持的播放页 |
   * | `'video' / 'pgc' / 'festival'` | `parsePlayPage()` 解析出的当前页类型 |
   */
  playPageKind?: PlayPageInfo['kind'] | null;
}

/** 当前页两侧的取流数据 —— ADR 0014 的验证门就看这几行 */
async function pageTracksRows(
  injected: PageTracksView | null | undefined,
  playPageKind: PlayPageInfo['kind'] | null | undefined,
): Promise<DiagRow[]> {
  const rows: DiagRow[] = [];

  /**
   * 三种情况（见 `CollectOptions` 的表格）：
   *   - `undefined` → 自己去查（options）
   *   - `null`      → 调用方查过了，就是没有
   *   - 有对象      → 用调用方给的
   *
   * ⚠️ 用 `injected !== undefined` 而不是 `injected`：
   * 后者会把 `null` 也当成"没传"，于是面板在首页又去 `queryPageState()`，
   * 拿到**别的标签页**的数据 —— 那正是本参数要修的问题。
   */
  if (injected !== undefined) {
    if (injected === null) {
      rows.push({
        label: '当前页取流数据',
        value: '本页没有取流数据',
        title: '首页 / 直播页，或本页不是播放页',
      });
      return rows;
    }
    return await pageTracksRowsFrom(injected, rows, playPageKind);
  }

  const res = await queryPageState();

  if (res.kind === 'no-tab') {
    rows.push({
      label: '当前页取流数据',
      value: '没有打开的 B站视频页 —— 先打开一个视频，再回来',
    });
    return rows;
  }
  if (res.kind === 'no-content-script') {
    rows.push({
      label: '当前页取流数据',
      value: `标签页「${res.title}」没有 content script —— 刷新那个视频页再试`,
    });
    return rows;
  }
  if (res.kind === 'not-ready') {
    rows.push({ label: '当前页取流数据', value: 'content 在，但还没报到（稍等再点一次）' });
    return rows;
  }

  return await pageTracksRowsFrom(res.view, rows, playPageKind);
}

/**
 * 把一份 `PageTracksView` 渲染成诊断行。
 *
 * 从原 `pageTracksRows()` 的后半段**原样切出**（不重写逻辑），
 * 两条入口共用：options 走 `queryPageState()` 拿到的 view，面板走自己手里的 view。
 */
/**
 * 「最高 X」这一小段文案 —— 档位名 + （必要时）画面高度附注。
 *
 * ## 为什么需要附注
 *
 * 2026-11-28 真机日志里「最高 886p」被当成解析错误看了半天，实际是
 * **1920×886 的宽银幕裁切**：B站 档位是 `id=80` → 1080P，只是去黑边后像素高度变了
 * （886/1080 = 0.820）。
 *
 * 所以：**档位名与像素高度不一致时**，把画面高度也写出来，让下一个人一眼看出
 * "这是裁切，不是解析错"。
 *
 * ⚠️ 判据只有 `pageTierLabel(cap) !== heightLabel(cap.maxHeight)` 一条，
 * 且**两处调用点共用本函数** —— 不要在某一处手写第二份，否则两个行会给出不同说法。
 */
function tierWithHeightNote(cap: { topQualityIds: number[]; maxHeight: number }): string {
  const tier = pageTierLabel(cap);
  /**
   * 只在"档位名 != 像素高度名"时附注。相等时不写 —— 那是绝大多数正常视频
   * （1080 档 + 1080 像素），多一句纯噪音。
   */
  const note =
    tier !== heightLabel(cap.maxHeight)
      ? `（画面高度 ${String(cap.maxHeight)}p，裁切/非 16:9）`
      : '';
  return `${tier}${note}`;
}

async function pageTracksRowsFrom(
  v: PageTracksView,
  rows: DiagRow[],
  playPageKind: PlayPageInfo['kind'] | null | undefined,
): Promise<DiagRow[]> {
  const primary = v.primary;
  const playback = v.playback?.capability ?? null;

  /**
   * ## ⚠️ `same-identity` 时**不设 `ok` 字段** —— 这是"修诊断遮蔽"的核心一行
   *
   * ### 修的是什么
   *
   * 单账号模式（取流号 == 页面身份号）下 `primary.usable` 恒为 `false`，
   * 于是这一行原本会带 `ok: false` → `tipFor()` **第一个 return** 就是
   * 「主账号基线不可用」（见 `tipFor()` 里的注释），把
   * 「代理已关闭」「全局规则没装上」「标签页规则为 0」这些**用户真正需要看的**
   * 诊断全部遮蔽掉。
   *
   * 更严重的是：它会把一个**正常状态**报成异常。用户看到红字说基线坏了，
   * 而他的号本来就只有这一个，什么都不缺。
   *
   * ### 为什么用"不设 `ok`"而不是"改 `tipFor()` 的判据"
   *
   * `tipFor()` 的文档（`:532-557`）已经定义了**三态**：
   *
   * | 情况 | 含义 | 行为 |
   * | --- | --- | --- |
   * | `ok === undefined` | 不需要关注（中性） | 不报警 |
   * | `ok === false` | 确实是坏的 | 报警 |
   * | `ok === true` | 正常 | 往下走 |
   *
   * `same-identity` 正好是第三态"不需要关注" —— **塞进现有设计就够了**。
   * 改 `tipFor()` 的判据需要给 `DiagRow` 加 `code` 字段（扩影响所有诊断行的
   * 公共类型），换来的只是一个枚举值，不划算。
   *
   * ⚠️ 也**不能**写成 `ok: primary.usable || primary.reason === 'same-identity'`：
   * 那会把这行标成"正常 ✓"，而它其实只是"不适用" —— 中性 ≠ 正常。
   */
  const neutral = primary.reason === 'same-identity';

  /**
   * ## 播放页「本页不做主账号对比」的**全部**形态（2026-11-27 修正）
   *
   * ADR 0024 :43：主账号能力基线在 PGC / 活动页「**没有，且不做**」。
   * 所以"拿不到基线"的原因**不止 `absent` 一种**，三种都在设计之内：
   *
   * | reason | 真机实证 | 为什么不是故障 |
   * | --- | --- | --- |
   * | `absent` | `ep:3854817`（2026-11-21） | 页面根本没有 `__playinfo__` |
   * | `unparsable` | `ss:28747`（2026-11-27） | PGC SSR 只有 `durl`、没有 `dash`，`capabilityOf()` 必然 null（ADR 0024 :82-84） |
   * | `client-written` | 潜伏（ADR 0024 说这是 PGC 常态） | 那份 `__playinfo__` 是页面自己（取流账号身份）写的 |
   *
   * ### `unparsable` 为什么**必然**出现在 PGC 页（实测复现，不是推理）
   *
   * ```
   * PGC 的真机 SSR：{ result: { video_info: { timelength, durl:[…], quality } } }
   *   parsePlayurl → { dash: null, durlLen: 1 }      ← 解析成功
   *   capabilityOf → null                            ← rank.ts:31-32 `if (!dash) return null`
   *   → page-state.ts `else if (reason !== 'ssr') reason = 'unparsable'`
   * ```
   *
   * ADR 0024 :82-84 原话：「实测 PGC 的 SSR 是纯 `durl`/`durls`、`type: 3`，
   * **没有 `dash`**，`durl` 里没有 `height`，反推不出档位。」
   * 所以「有数据但解析不出轨道」是**页面结构**，不是我们的解析器出错。
   *
   * ⚠️ **`ssr` 必须排除**：那是真的拿到了可用基线（`capabilityOf` 非 null），
   * 该计 good，不许一起中性化。反向验证见用例「`pgc + ssr → ok:true`」。
   * ⚠️ **`same-identity` 必须排除**：它已有独立的 `neutral` 通路（不设 ok、
   * 落 unknown），不许并进 `informational`（用户上一轮明确裁决「两条路分开」）。
   * ⚠️ **`video` 页一个字不许改**：普通视频页 `unparsable` 是真故障
   * （`__playinfo__` 本该有 dash），这条边界由对照用例钉着 ——
   * 本轮就是在"该不该放宽"上判错过一次，必须有一条钉住 video 不受影响。
   * ⚠️ 页面类型只能来自 `parsePlayPage()`（经 `playPageKind` 传入），
   * 不能从 `pageKey` 前缀猜：活动页的 `pageKey` 也是 bvid，和视频页完全同形。
   */
  const baselineNotApplicableOnPlayPage =
    (playPageKind === 'pgc' || playPageKind === 'festival') &&
    primary.reason !== 'ssr' &&
    primary.reason !== 'same-identity';
  const baselineIsNeutral = neutral || baselineNotApplicableOnPlayPage;

  /**
   * 文案后缀：空串表示"不是播放页的中性情形"，此时不加后缀也不加 `title`。
   *
   * 三种 reason 各说各的理由 —— 混成一句就是假话：
   * `absent` 与 `client-written` 是"数据源的问题"，`unparsable` 是"数据源里
   * 没有那个字段"。合成一句会误导下一个人去找一个根本不存在的字段。
   *
   * ⚠️ `absent` 那两档的文案**逐字保留**（既有用例钉着它们）。
   */
  const baselineNote = !baselineNotApplicableOnPlayPage
    ? ''
    : primary.reason === 'absent'
      ? playPageKind === 'pgc'
        ? '（番剧页按 ADR 0024 不做主账号对比）'
        : '（活动页无此数据源）'
      : primary.reason === 'unparsable'
        ? '（本页 SSR 只有 durl、没有 dash，属正常）'
        : '（数据源是取流账号，本页按 ADR 0024 不做对比）';

  const baselineTitle = !baselineNotApplicableOnPlayPage
    ? ''
    : primary.reason === 'absent'
      ? playPageKind === 'pgc'
        ? 'ADR 0024：PGC 页技术上能取基线，但产品决定不做对比 —— 不是故障'
        : '活动页只有 __INITIAL_STATE__，没有 __playinfo__，基线不可得'
      : primary.reason === 'unparsable'
        ? 'ADR 0024：PGC / 活动页的 SSR 是纯 durl（type:3），不含 dash，取不出画质档位 —— 这是结构，不是解析故障'
        : '那份 __playinfo__ 是页面自己（取流账号身份）写的，不是主账号基线';

  rows.push({
    label: `主账号基线 · ${v.pageKey} P${String(v.p)}`,
    value:
      REASON_TEXT[primary.reason] +
      (primary.capability ? ` · 最高 ${tierWithHeightNote(primary.capability)}` : '') +
      baselineNote,
    ...(baselineTitle === '' ? {} : { title: baselineTitle }),
    /**
     * ## 播放页「本页不提供主账号对比」是**纯展示**，不进四档
     *
     * 这一行在 `pgc` / `festival` 上说的性质与「对比结论 · 无法比较」完全
     * 一样：没有好坏之分，用户也无从行动。
     *
     * 只靠「不设 `ok`」**不够** —— 那样它仍会落进 `unknown` 档
     * （`computeOverview()` 里 `else add('unknown')`），概览上留一个
     * 用户无法处理的「未知」。2026-11-23 端到端重放真机 19 行实证：
     * 异常消掉之后，未知**只是换了个来源**（净化格 → 基线行），四格仍不干净。
     *
     * ⚠️ **`same-identity` 不许一起打**：那种情形下这行说的是「同一身份，
     * 无需基线」，而「是否需要关注」在单账号模式下仍是**有意义的信息**
     * （用户会想知道自己只有一个号）。既有用例也钉着它走中性档。
     * 两条路分开，不可合并。
     */
    ...(baselineNotApplicableOnPlayPage ? { informational: true } : {}),
    ...(baselineIsNeutral ? {} : { ok: primary.usable }),
  });

  rows.push({
    label: '取流账号（页面 playurl 响应）',
    value:
      playback !== null
        ? `最高 ${tierWithHeightNote(playback)} · ${String(playback.videoCount)} 条视频轨` +
          (playback.hasHiRes ? ' · Hi-Res' : '') +
          (playback.hasDolbyAudio ? ' · 杜比音频' : '')
        : v.playback === null
          ? '尚未收到 playurl 响应'
          : '收到但解析不出轨道',
    ...(playback !== null ? { ok: true } : {}),
    /**
     * ## 没收到 playurl → **纯信息**，不进四档（2026-11-28）
     *
     * 真机现场（`pluma-log-20261128-185850.json`）：用户关掉了总开关，
     * 主世界不观察取流 → 这一行「尚未收到 playurl 响应」被算成 `unknown`，
     * 概览上多一个用户无法处理的「未知」。
     *
     * 关着开关时"没有取流响应"是**预期**（不代理就不观察），与活动页那种
     * 结构性缺失同类。真正有没有在取流由「总开关」「DNR 规则」两行回答，
     * 这一行只回答"我们看到了什么数据"。
     */
    ...(playback === null ? { informational: true } : {}),
    ...(playback === null
      ? {
          title: '关着总开关时不会观察取流响应（没有数据属正常）；开着仍为空可刷新一次再试',
        }
      : {}),
  });

  /**
   * ## ⚠️ `improved === false` **不是异常**（2026-11-20 实机 bug 修复）
   *
   * PGC / UGC 真机日志里，两侧都是 2160p、取流号照样 19 条视频轨，
   * 「对比结论 · 无提升」原本带 `ok: false` → 概览凭空多一个异常。
   * 但"视频源本身没有更高档"是**正常结论**，不是故障。
   *
   * `CapabilityDiff` 只有 `improved` 这个聚合布尔，没有"两侧相同 vs 取流号更弱"
   * 的独立字段（heightGain/frameRateGain 只能覆盖部分倒退，quality id 降级
   * 在 height 相同时看不出来）。所以这里**不设 `ok`** 走中性：
   *
   * - 提升 → `ok: true`（这是扩展确实做到了的事）
   * - 无提升 → 不设 `ok`（如实说"无提升"，但不塞进 bad，也不谎报 good）
   * - 缺一侧数据 → 不设 `ok`（`v.diff === null`，原本就是中性）
   *
   * 三态纪律不变：unknown 绝不并进 good；只是不再把"没提升"当失败。
   */
  rows.push({
    label: '对比结论',
    // 纯展示结论：有提升/无提升/无法比较都不是健康状态，不计入概览四档
    informational: true,
    value: v.diff
      ? v.diff.improved
        ? `提升 ${String(v.diff.heightGain)}p` +
          (v.diff.frameRateGain > 0 ? ` · +${String(v.diff.frameRateGain)}fps` : '') +
          (v.diff.hiResGained ? ' · +Hi-Res' : '')
        : '无提升（画质相同）'
      : '无法比较（缺一侧数据）',
    ...(v.diff && !v.diff.improved
      ? { title: '两侧能力相同或取流账号更弱；正常结论，不计入异常' }
      : {}),
    ...(v.diff?.improved === true ? { ok: true } : {}),
  });

  /**
   * ## 为什么 live 读不到时要查缓存（2026-11-20 实机 bug）
   *
   * 昵称只有 `__INITIAL_STATE__.user.uname` 一个上游来源（ADR 0025），
   * 它随 `ssr-playinfo` 写进 `PageState.user`；但 `setPageKey()` 在 SPA 换片 /
   * 换集时会**清空 user**，而主世界只在整页加载时补报那三次 ——
   * 于是"基线能力读得到、昵称却永远未读到"，那句"可能未登录"是错的。
   *
   * ADR 0025 的缓存来自**同一个 SSR 字段**，写入还额外要求读到真实
   * `DedeUserID`（页面脚本伪造不了），所以是可靠的第二来源。缓存也没有时
   * 才如实说"未读到"，且**不再暗示未登录**。
   */
  const liveName = primary.user?.uname ?? null;
  const cachedName =
    liveName === null ? ((await readPrimaryProfile().catch(() => null))?.uname ?? null) : null;
  const uname = liveName ?? cachedName;

  rows.push({
    label: '主账号昵称',
    // 纯标识信息：短码是给排查者对照"是不是同一个号"的，无好坏之分
    informational: true,
    // 原文昵称绝不进 facts —— 它会跟着诊断导出 JSON 被用户分享出去
    value: redactNickname(uname),
    ...(uname === null
      ? { title: '本页数据与本地缓存都没有读到昵称；不代表未登录' }
      : cachedName !== null && liveName === null
        ? { title: '来自上次在播放页读到的缓存（ADR 0025）' }
        : {}),
  });

  return rows;
}

/** 总开关状态（只读） */
async function proxyState(): Promise<{ enabled: boolean; ruleCount: number }> {
  try {
    const r = await chrome.runtime.sendMessage({ type: 'proxy/status' });
    if (r?.type === 'proxy/status:ok') return { enabled: r.enabled, ruleCount: r.ruleCount };
  } catch {
    // 读不到就按"关"处理 —— 宁可少代理，不可错代理
  }
  return { enabled: false, ruleCount: 0 };
}

/** 最近 1 小时的取流失败次数。读不到就当 0（不因为读不到而报警） */
async function recentFailures(): Promise<number> {
  try {
    const r = (await chrome.runtime.sendMessage({ type: 'stats/recent' })) as
      { type?: string; buckets?: { ok: number; fail: number }[] } | undefined;
    if (r?.type !== 'stats/recent:ok' || !Array.isArray(r.buckets)) return 0;
    return r.buckets.reduce((n, b) => n + b.fail, 0);
  } catch {
    return 0;
  }
}

/**
 * 最近一次 `diag/facts` 应答里的 `echo`（调试验证用）。
 *
 * ## 为什么用模块级变量而不是返回值（2026-11-10 第八轮）
 *
 * `diagFacts()` 的返回值被 `collectFacts()` 用来拼四行自检；
 * 而 `echo` 只有排查时才需要。把它单开一路，调用方不用改签名就能读。
 *
 * ## 为什么不用 storage
 *
 * 前七轮证明 storage 通道在真机上不可靠（`diag()` 被挤掉、`trace()` 写不进）。
 * 这个变量活在 content script 的内存里，**同一次页面会话内一定读得到**。
 *
 * `null` = 还没有成功解析过应答 / 老版本 background 没回 echo。
 */
let lastDiagEcho: string | null = null;

/**
 * 读最近一次 `diag/facts` 的调试回显。
 *
 * 调用方（面板）把它放进导出 JSON，排查时**不依赖任何存储通道**。
 */
export function readLastDiagEcho(): string | null {
  return lastDiagEcho;
}

/**
 * 读诊断环境事实（`diag/facts`）。
 *
 * ## 为什么不能在这里直接调 chrome API
 *
 * 本函数有两个调用方：options 页（扩展页面）和**页内面板**（content script）。
 * 而在 content script 里 `chrome.windows` / `chrome.cookies` /
 * `chrome.declarativeNetRequest` / `chrome.extension.isAllowedIncognitoAccess`
 * **整个是 `undefined`**（2026-11-09 真机实测），不是权限不足 —— 是命名空间不存在。
 *
 * 所以统一走 background 代查，**两个调用方都走同一条路** ——
 * 那样 options 与面板的自检结论才不会因为运行环境不同而不一致。
 *
 * @returns 四项事实；任一项为 `null` 表示**那一项读失败**（不是"值是 0/false"）。
 *   整条消息失败时四项全 `null`。
 *
 *   ⚠️ `echo` 通过 `lastDiagEcho` 单独导出（见下方），因为调用方多数只关心四项。
 */
async function diagFacts(): Promise<{
  incognitoAllowed: boolean | null;
  windows: { total: number; incognito: number } | null;
  cookieStores: string[] | null;
  dnrRuleIds: { path: number[]; tab: number[] } | null;
}> {
  /** 四项全 null 的返回值。多处复用，避免各处抄一份 */
  const none = {
    incognitoAllowed: null,
    windows: null,
    cookieStores: null,
    dnrRuleIds: null,
  } as const;

  /**
   * ## 每一步都留痕（2026-11-10 第五轮，smoke 说"一条 diag/facts 日志都没有"）
   *
   * ### 为什么原实现会"零日志"
   *
   * 原来的结构是：
   * ```ts
   * try {
   *   const res = await sendMessage(...);
   *   if (res?.type === 'diag/facts:ok' && res.facts) { return 正常值; }
   * } catch { /* 静默 *\/ }
   * return 四项全 null;   // ← 不抛错、不写日志
   * ```
   *
   * **"零日志 + 四项全 null"至少有四种来源**，而它们在里面**完全同形**：
   *
   * | 来源 | 说明 |
   * | --- | --- |
   * | `sendMessage` 抛错 | 接收方不存在 / 扩展上下文失效 |
   * | 应答是 `undefined` | 有监听器 `return true` 却没调 `sendResponse` |
   * | `type` 不是 `:ok` | 走到了 `:err`（那时 background 侧**应该有**日志） |
   * | 形状对不上 | `facts` 字段缺失/改名 |
   *
   * 上一轮"零日志"被误读成"handler 从未被调用"，但那只排除了第一种。
   * 所以现在**每个分支都写一行**，并且把**原始应答 JSON** 打进日志 ——
   * 只要能看到它，根因立刻确定。
   *
   * ⚠️ 一律 `void ... .catch(() => {})`：诊断日志不能拖慢、更不能让自检失败。
   */
  const trace = (line: string): void => {
    void diag('diag/facts', line.slice(0, 300)).catch(() => {});
  };

  let res: unknown;
  try {
    res = await chrome.runtime.sendMessage({ type: 'diag/facts' });
    /**
     * ## 先记原始应答，再解析
     *
     * 这一行是本轮最关键的信息：它区分"没到 background"与"到了但应答不对"。
     * ⚠️ 用 `JSON.stringify` 前先处理 undefined / 循环引用 ——
     * `JSON.stringify(undefined)` 返回 `undefined`（不是字符串），
     * 直接 `.slice()` 会抛 TypeError，而那会让诊断本身炸掉。
     */
    let raw: string;
    try {
      const s = JSON.stringify(res);
      raw = s === undefined ? 'undefined' : s;
    } catch {
      raw = String(res);
    }
    // 红线（§5.6.4.3）：应答原文可能含签名 URL / upsig，先过 redactForExport 再落盘
    trace(`reply: ${redactForExport(raw).slice(0, 280)}`);
  } catch (e) {
    const detail =
      e instanceof Error ? `${e.name}: ${e.message}` : typeof e === 'string' ? e : String(e);
    trace(`send-error: ${detail.slice(0, 200)}`);
    /**
     * ## ⚠️ 走到这里时，先确认是不是「content script 孤儿态」（2026-11-12，task-14）
     *
     * **这不是产品缺陷，是观测环境的污染。** 2026-11-12 的二次验收里，
     * verifier 报「诊断页整表读不出 InPrivate 权限」，排查后归因被它自己撤回：
     *
     * > 真因是它自己执行了**重载扩展**，已注入的 content script 从那一刻起
     * > **孤儿化**；而它为「不许刷新」那条判据**全程没刷新 B 站页面** ⇒
     * > content script 一直是孤儿态（报 `Extension context invalidated`）。
     *
     * ### 怎么一眼区分「孤儿态」与「真故障」
     *
     * | 现象 | 含义 |
     * | --- | --- |
     * | 这里记的是 **`Extension context invalidated`** | **孤儿态** → 刷新页面即可，不是 bug |
     * | 四项里只有一项 `null`，其他有值 | **正常**的逐项降级（`diag.handler.ts` 明确设计） |
     * | 四项**全** `null` 且**没有**这条 send-error | 真的到了 background 但全项读失败 —— 那才要看 handler 日志 |
     *
     * ### 干净环境下的实测基线（2026-11-12，task-14 取证）
     *
     * 重载扩展 → **刷新一次 B站页面** → 打开面板「显示 → 诊断」：
     * ```
     * InPrivate 权限      已允许
     * 可见窗口数          3
     * 可见 cookie 分区    0
     * diag/facts  reply:  {"type":"diag/facts:ok","facts":{"incognitoAllowed":true,
     *                      "windows":{"total":3,"incognito":0},"cookieStores":["0"],…}}
     * ```
     * **三项全部正常** ⇒ 那条"整表读不出"的现象在干净环境下**不复现**。
     *
     * ⚠️ 所以：看到整表失败时**先刷一次页面**再判断，别在孤儿态上建卡。
     */
    return none;
  }

  // 分支 1：空应答 —— 有监听器 return true 却没 sendResponse，或根本没到 background
  if (!res) {
    trace('branch: empty-reply');
    return none;
  }

  const r = res as { type?: unknown; facts?: unknown };

  // 分支 2：type 不是 :ok（含 :err / 类型名不匹配 / 根本没 type）
  if (r.type !== 'diag/facts:ok') {
    trace(`branch: ${typeof r.type === 'string' ? r.type : '(no-type)'}`);
    return none;
  }

  // 分支 3：:ok 但 facts 缺失
  if (!r.facts) {
    trace('branch: no-facts');
    return none;
  }

  const f = r.facts as {
    incognitoAllowed?: boolean | null;
    windows?: { total: number; incognito: number } | null;
    cookieStores?: string[] | null;
    dnrRuleIds?: { path: number[]; tab: number[] } | null;
  };

  /**
   * 分支 4：解析成功。
   *
   * ⚠️ 这一条 `trace()` 写的是 storage —— 前七轮已经证明它在真机上可能写不进去。
   * 所以**同时**把 `echo` 存到模块级变量，供 `collectFacts()` 的调用方读走、
   * 最终进导出 JSON（不依赖 storage）。
   */
  const rawEcho = (res as { echo?: unknown }).echo;
  lastDiagEcho = typeof rawEcho === 'string' ? rawEcho : null;
  trace(
    `branch: ok | incognito=${String(f.incognitoAllowed)} ` +
      `windows=${f.windows ? String(f.windows.total) : 'null'} ` +
      `cookies=${Array.isArray(f.cookieStores) ? f.cookieStores.join(',') : 'null'} ` +
      `dnr=${f.dnrRuleIds ? `${String(f.dnrRuleIds.path.length)}/${String(f.dnrRuleIds.tab.length)}` : 'null'}`,
  );

  return {
    incognitoAllowed: typeof f.incognitoAllowed === 'boolean' ? f.incognitoAllowed : null,
    windows:
      f.windows && typeof f.windows.total === 'number'
        ? { total: f.windows.total, incognito: f.windows.incognito }
        : null,
    cookieStores: Array.isArray(f.cookieStores)
      ? f.cookieStores.filter((s): s is string => typeof s === 'string')
      : null,
    dnrRuleIds:
      f.dnrRuleIds && Array.isArray(f.dnrRuleIds.path) && Array.isArray(f.dnrRuleIds.tab)
        ? { path: f.dnrRuleIds.path, tab: f.dnrRuleIds.tab }
        : null,
  };
}

/**
 * 采集全部自检事实。
 *
 * ⚠️ **每项独立**：某一项读失败只影响那一项，不会把整份状态抹平成
 * "什么都没配置"（`proxy.handler` 里踩过这个坑，见它的注释）。
 */
export async function collectFacts(opts: CollectOptions = {}): Promise<DiagRow[]> {
  const rows: DiagRow[] = [];
  /**
   * @param informational 纯展示信息（无好坏之分），**不计入健康概览四档**。
   *   必须显式传 true —— 不能用 `ok === undefined` 反推，那会把真未知一起吞掉。
   */
  const put = (
    label: string,
    value: unknown,
    ok?: boolean,
    title?: string,
    informational?: boolean,
  ): void => {
    rows.push({
      label,
      value: String(value),
      ...(ok === undefined ? {} : { ok }),
      ...(title ? { title } : {}),
      ...(informational === true ? { informational: true } : {}),
    });
  };

  /**
   * 先取环境事实（一次往返）。下面 1) / 3) / 4) / 7) 都用它。
   *
   * ⚠️ 不要改成在这里直接 `chrome.windows.getAll()` —— 面板是 content script，
   * 那些命名空间不存在（见 `diagFacts()` 的注释）。
   */
  const facts = await diagFacts();

  // 1) InPrivate 权限 —— 这是整个隔离登录方案的前置条件
  if (facts.incognitoAllowed === null) {
    // 读不到 → **不 put ok**（中性行），绝不写成"未允许"——那是把未知当失败
    put('InPrivate 权限', '读取失败（background 未返回这一项）');
  } else {
    put('InPrivate 权限', facts.incognitoAllowed ? '已允许' : '未允许', facts.incognitoAllowed);
  }

  // 2) 当前页取流数据
  //
  // ⚠️ 把 `opts.pageView` **原样传下去**（可能是 `undefined` / `null` / 对象），
  // 不要在这里做 `?? undefined` 之类的归一 —— 三者语义不同，见 `CollectOptions`。
  for (const r of await pageTracksRows(opts.pageView, opts.playPageKind)) rows.push(r);

  // 3) 窗口
  if (facts.windows === null) {
    put('窗口列表', '读取失败（background 未返回这一项）');
  } else {
    put('可见窗口数', facts.windows.total, undefined, undefined, true);
    put('无痕窗口数（当前分区可见）', facts.windows.incognito, undefined, undefined, true);
  }

  // 4) cookie 分区
  if (facts.cookieStores === null) {
    put('cookie 分区', '读取失败（background 未返回这一项）');
  } else {
    put('可见 cookie 分区', facts.cookieStores.join(', ') || '(空)', undefined, undefined, true);
  }

  /**
   * 5) 取流账号凭据
   *
   * ## ⚠️ 单账号模式下「未配置」是**假警报**（2026-11-11）
   *
   * 取流身份 = `'page'`（浏览器当前登录态）时**不需要任何凭据**，
   * 而此时 vault 里自然没有 blob。旧判据只看 blob 在不在 →
   * 这条**必然**「未配置」+ `ok: false` → 诊断页**常红**，
   * 把用户引去查一个根本不是问题的地方。
   *
   * 判据统一走 `isStreamingReady()`（与 `popup-state` / `account.handler` 同一处），
   * 不在这里另写一份。
   */
  /**
   * ⚠️ 这两项**提到函数作用域**，因为第 5) 与第 7) 两项都要用它们
   * （2026-11-28）。**不许在两处各自再读一次** —— 两份读取必然漂移，
   * 而漂移的表现是"凭据行说未配置、规则行却按有凭据说事"，比不判更糟。
   */
  let hasCredential = false;
  /**
   * `null` = 读取抛了（下面 `catch` 分支）。**与 `'extension'` 不是一回事**：
   * 读不到时不能替用户下"他本该配号"的结论。
   */
  let credentialIdentity: StreamingIdentity | null = null;

  try {
    const bag = await chrome.storage.local.get('pluma:vault:blob');
    hasCredential = !!bag['pluma:vault:blob'];
    credentialIdentity = await readStreamingIdentity().catch(() => DEFAULT_STREAMING_IDENTITY);

    if (credentialIdentity === 'page') {
      // 「不需要」而不是「未配置」—— 后者读起来像故障
      put('取流账号凭据', '不需要（取流使用浏览器登录身份）', true);
    } else {
      /**
       * ## 未登录（guest）→ **informational**，不标红（2026-11-28）
       *
       * 双账号已降级为「扩展的功能之一」之后，**没登录是合法形态**：
       * 画质卡、角标、净化照常工作，只是拿不到更高画质。
       * 给它一个红点等于把用户引去"修"一个正常状态 ——
       * 而用户 2026-11-28 的真机日志里，这条红点正是 `bad: 2` 的其中一个。
       *
       * 文案「未配置」不变（它陈述事实），只是不再进 bad 档。
       */
      if (hasCredential) put('取流账号凭据', '已配置', true);
      else put('取流账号凭据', '未配置', undefined, undefined, true);
    }
  } catch (e) {
    put('凭据状态', '读取失败: ' + String(e));
  }

  // 6) 总开关
  //
  /**
   * ## ⚠️ `enabled` 是**唯一**判据，`ruleCount` 只作信息展示（2026-11-10 改）
   *
   * 原判据是：
   *
   * ```ts
   * const consistent = !proxy.enabled || !ruleCountKnown || proxy.ruleCount > 0;
   * ```
   *
   * 它有两个方向都错的后果：
   *
   * | 状态 | 旧判据 | 错在哪 |
   * | --- | --- | --- |
   * | `enabled: true` + `ruleCount: 0` | **`false`（标红）** | 与 `popup-state.ts:295-315` 直接矛盾 —— 同一个界面，诊断报红「不一致」，画质区却说「已接管」 |
   * | `enabled: false` | **`true`（中性色）** | 关着反而不标；而 `tipFor()` 靠 `ok === false` 识别"已关闭"，于是**永远走不到那条分支** |
   *
   * 第二条是真 bug：`tipFor()` 里 `if (proxyRow && proxyRow.ok === false) return '代理已关闭…'`
   * 在修复前是**死代码**，任何"开关关着"的场景下诊断页都说不出这句话。
   *
   * ### 为什么 `ruleCount` 不能参与判据（三条，均已核实）
   *
   * 1. **本实例视角，不是全局视角。** `wxt.config.ts` 是 `incognito: "split"`，
   *    普通/无痕是两个独立 SW 进程；`enabled` 在 `storage.local`（跨实例共享），
   *    而 `sessionRules` 是**实例内存**。两者天然可能不同源 —— 在无痕窗口读到
   *    `enabled: true + ruleCount: 0` 是**正常现象**，普通实例的规则好好的。
   *    见 `dnr.ts` 的 `countPathRules()` 与 ADR 0012 补充三。
   * 2. **计数口径与生效规则不是一回事。** 这里数的是 10000 段路径规则，
   *    而番剧页实际生效的是 20000 段**标签页规则**（随 `page/activate` 异步重建）。
   * 3. **用户已明确否决报警。** 2026-10-29 用户实测原话见 `popup-state.ts:295-315`：
   *    「可问题是播放已经成功的被接管了，不用再重新开关一次」。
   *
   * ### 「规则到底几条」由第 7 项负责
   *
   * 第 7 项（`DNR 全局路径规则`）有三态判据，能把"读不到"和"读到 0 条"分开。
   * 本项不再重复这件事 —— 两项各管一件事：**本项管开关**，第 7 项管规则。
   */
  const proxy = await proxyState();
  const ruleCountKnown = proxy.ruleCount >= 0;
  /**
   * 文案如实报数；口径说明（"本实例视角"）移到 title，不占正文。
   */
  const countText = !ruleCountKnown ? '规则数读不到' : `${String(proxy.ruleCount)} 条路径规则`;
  put(
    '播放代理总开关',
    proxy.enabled ? `已开启（${countText}）` : '已关闭',
    /**
     * ⚠️ 2026-11-28：**「关着」不是故障**（用户真机报的 `bad 1` 就是它）。
     *
     * `02-ui-spec.md` §7 明令「把开关关闭表达成功能失败」是反模式 ——
     * 用户主动关掉的开关，不该在体检里变成红点。开着 → good；关着 → informational。
     */
    proxy.enabled ? true : undefined,
    '规则数是本实例视角，不等于全局；无痕分区是独立实例',
    proxy.enabled ? undefined : true,
  );

  // 7) DNR 规则 —— "取流是否生效"的直接证据
  //
  // ⚠️ 读不到时**不产出行**（走 `tipFor()` 的 `undefined` 中性分支），
  // 不要 `put('DNR 全局路径规则', '读取失败')` —— 那一行会带上 label，
  // 于是 `tipFor()` 会找到它并认为"读到了"，判据就退化成 `ok === undefined`。
  if (facts.dnrRuleIds !== null) {
    const pathRules = facts.dnrRuleIds.path;
    const tabRules = facts.dnrRuleIds.tab;

    /**
     * ## `ok` 的判据：0 条**只在「本可装却没装」时才算故障**（2026-11-28）
     *
     * 旧判据是 `pathRules.length > 0` —— 于是 guest 态（没登录、压根没装规则的
     * 理由）也被标红。用户 2026-11-28 的日志里这条是 `bad: 2` 的另一个：
     *
     * ```
     * NG | DNR 全局路径规则 = 0
     * ```
     * 而同一个日志里「播放代理总开关 = 已开启（0 条路径规则）」是 **OK** ——
     * 两条相邻的行对同一件事给出相反判断，这才是真正的自相矛盾。
     *
     * | 情况 | 结论 |
     * | --- | --- |
     * | 读到 > 0 | good |
     * | 读到 0，且**开关开 + 有凭据 + 用扩展身份** | **bad**（真故障：本该有规则却没有） |
     * | 读到 0，其余（无凭据 / 开关关 / `page` 身份 / 身份读不到） | informational |
     * | 读不到（`facts.dnrRuleIds === null`） | **不产行**（走 `tipFor()` 中性分支） |
     *
     * ⚠️ 判据复用的是第 5) 项**已经读到的** `hasCredential` / `credentialIdentity`，
     * 不再读一次 vault / identity。
     */
    const canExpectRules = proxy.enabled && hasCredential && credentialIdentity === 'extension';
    put(
      'DNR 全局路径规则',
      pathRules.length,
      pathRules.length > 0 ? true : canExpectRules ? false : undefined,
      ...(pathRules.length > 0 || canExpectRules
        ? []
        : ['本页没有需要换 Cookie 的理由（未登录 / 开关关 / 用浏览器身份），0 条属正常']),
      pathRules.length > 0 || canExpectRules ? undefined : true,
    );
    for (const id of pathRules.slice(0, 5)) put(`  ${String(id)}`, '(规则 id)', true);

    /**
     * ## 标签页规则 0：**不是天然异常**（2026-11-20 实机 bug 修复）
     *
     * 标签页规则只在 `page/activate` 明确回报 `'ok'`（装上了）时才该存在：
     * 首页 / 直播页不注入 content，根本没有标签页规则；单账号模式（`'self'` /
     * `'page-identity'`）与总开关关闭时也会主动清掉它。这些场景下 0 是**正常**。
     *
     * 所以判据从"读到 0 就红"改成：
     *
     * | 情况 | 产行 | `ok` |
     * | --- | --- | --- |
     * | 读到 > 0 | 是 | `true` |
     * | 读到 0，且当前页 `proxyIdentity === 'ok'` 且总开关开着 | 是 | `false`（真不一致） |
     * | 读到 0，但当前页没要求装标签页规则 / 不是播放页 | 是 | **不设**（中性） |
     * | 读不到（`dnrRuleIds === null`） | **不产行** | —— |
     *
     * 关键：这里**不放宽**判据 —— 只在"页面自己说装了规则却读到 0"这一种
     * 真正矛盾的场景才报警；其余场景本来就不该报警，文案也不再自相矛盾。
     */
    const view = opts.pageView;
    const expectedTabRule =
      view !== null && view !== undefined && proxy.enabled && view.proxyIdentity === 'ok';
    if (tabRules.length > 0) {
      put('DNR 标签页规则', tabRules.length, true);
      for (const id of tabRules.slice(0, 5)) put(`  ${String(id)}`, '(标签页规则 id)', true);
    } else if (expectedTabRule) {
      put('DNR 标签页规则', '0（页面已装，这里读到 0）', false);
    } else {
      /**
       * 读到 0，但当前页本就不需要标签页规则：如实报数 + **informational**。
       *
       * ⚠️ 2026-11-28：这里原来**没打 informational**，于是它落进 `unknown` 一档
       * （`computeOverview()` 里 `else add('unknown')`）。用户日志里
       * `factCounts.unknown = 1` 的唯一来源就是这行 —— 一行本来就写着"正常"的行，
       * 却让概览显示"1 项未知"。
       */
      put('DNR 标签页规则', '0（本页不需要，正常）', undefined, undefined, true);
    }
  }

  // 8) manifest
  try {
    const manifest = chrome.runtime.getManifest() as chrome.runtime.Manifest & {
      incognito?: string;
    };
    put('manifest incognito', manifest.incognito ?? '(未设置)', undefined, undefined, true);
  } catch {
    put('manifest incognito', '读取失败');
  }

  // 9) 白名单版本 —— **纯信息，永远中性色**
  //
  // 不做"超过 N 天就变琥珀"：B站 一年不改接口的话白名单一年不用动，
  // 那个颜色会一直亮着，最后没人看。日期回答的是"这份清单是哪天的"，不是"它过期了"。
  put(
    '代理路径白名单',
    `r${String(ROUTES_REVISION)} · 核对于 ${ROUTES_CHECKED_AT}`,
    undefined,
    undefined,
    true,
  );

  // 10) **按证据报警**：只有真的出现取流失败，才提示"可能是接口变了"
  const fails = await recentFailures();
  if (fails > 0) {
    put(
      '白名单是否过期',
      `最近 ${String(fails)} 次取流失败；刷新后仍持续请更新版本`,
      undefined,
      '若刷新后仍失败，可能是接口路径变了',
    );
  }

  return rows;
}

/**
 * 根据事实给一句"该看哪"的解读。
 *
 * 两处 UI 都调它 —— 否则会出现"自检页说正常、诊断分区说异常"这种自相矛盾。
 *
 * ## ⚠️ 三态判据：`ok === false`（失败）/ `ok === true`（正常）/ **行不存在（未知）**
 *
 * ### 2026-11-10 真机修的恐慌性误报
 *
 * 现场：4K 正常在播、总开关显示「已开启（3 条路径规则）」，
 * 而诊断浮层顶部红字报「代理开了但全局规则没装上 —— 打开视频页不会生效」。
 *
 * 根因：`DNR 全局路径规则` 那一行**只在 `getSessionRules()` 成功时才被 `put()`**
 * （它在 `try` 块里）。而**面板的 content script 环境里 `chrome.declarativeNetRequest`
 * 整个是 `undefined`** → 抛错 → 走 catch → 那一行**根本不存在**。
 *
 * 于是 `!pathRow?.ok` 对 `undefined` 求值为 `true` → 触发"没装上"。
 *
 * 这是把**"读不到（未知）"当成"没装上（失败）"** —— 与 `02-ui-spec.md` §7
 * 「把'开关关闭'表达成功能失败」是同一类错误。而且它在**任何页面都会误报**，
 * 用户看到会以为功能坏了。
 *
 * ### 现在的判据
 *
 * | 情况 | 含义 | 文案 |
 * | --- | --- | --- |
 * | `row === undefined` | 那项压根没产出行（读取失败/环境不支持） | **中性**："状态未知"，不报警 |
 * | `row.ok === false` | 读到了，且确实是坏的 | **报警** |
 * | `row.ok === true` | 读到了，正常 | 往下走 |
 *
 * ⚠️ 不要写 `!row?.ok` —— 那两条会被合并成同一条路径。
 */
export function tipFor(rows: readonly DiagRow[]): string {
  const proxyRow = rows.find((r) => r.label === '播放代理总开关');
  const pathRow = rows.find((r) => r.label === 'DNR 全局路径规则');
  const tabRow = rows.find((r) => r.label === 'DNR 标签页规则');
  // 主账号基线优先：它是 ADR 0014 的验证门，比 DNR 状态更值得先看
  const primaryRow = rows.find((r) => r.label.startsWith('主账号基线'));

  if (primaryRow && primaryRow.ok === false) {
    return '主账号基线不可用';
  }

  /**
   * 总开关。
   *
   * ⚠️ 与下面两条不同：**没有这一行**时也要报警。
   * 理由：`播放代理总开关` 是 `collectFacts()` 里**无条件 `put()`** 的
   * （不在 try 里，见 `proxyState()` 的 `put`）。所以正常情况下它永远存在；
   * 不存在只可能是调用方喂了残缺数据 —— 那种情况说"读不到"比说"已关闭"安全。
   */
  if (proxyRow && proxyRow.ok === false) {
    return '代理已关闭，请求以主账号身份发出。';
  }
  if (proxyRow === undefined) {
    return '代理状态未知。';
  }

  // ── DNR 全局路径规则：三态 ──
  if (pathRow === undefined) {
    /**
     * ⚠️ 文案里**不许出现"没装上"四个字**。
     *
     * 单测断言的是 `not.toContain('没装上')` —— 如果中性文案自己带这四个字，
     * 那条断言会永远红（或者反过来，一旦有人把它改成"可能没装上"就骗过了测试）。
     * 中性就要**彻底中性**：只说"未知"，不说任何与失败相近的词。
     */
    return '规则状态未知（当前环境读不到 DNR 规则）。';
  }
  if (pathRow.ok === false) {
    return '代理开了但全局规则没装上，打开视频页不会生效。';
  }

  // ── DNR 标签页规则：三态 ──
  if (tabRow === undefined) {
    return '全局规则正常；标签页规则状态未知。';
  }
  if (tabRow.ok === false) {
    return '全局规则正常，但当前页没有标签页规则（页面说已装，读到 0 —— 不一致）。';
  }
  if (tabRow.ok === undefined) {
    // 0 条但不需要标签页规则（首页 / 单账号 / 开关关）—— 与 collectFacts 的判据同源
    return '全局规则正常，标签页规则为 0 是本页不需要（正常）。';
  }

  return '规则齐全，视频页正在被代理。';
}

/** 诊断日志（时间正序）。条数上限见 `diag-store` 的 `DIAG_LIMIT` */
export { readDiag };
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
