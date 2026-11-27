/**
 * 取流数据结构。
 *
 * 字段命名做了 camelCase 归一化（B站原始响应是 snake_case），
 * 类型层不掺业务逻辑。解析在 `core/playinfo/parse.ts`。
 *
 * ⚠️ 判据纪律：判断"某个身份能拿到什么画质"只能用 `dash.video[].height` 等轨道字段，
 * **不能用 `acceptQuality`**（未登录时它返回含 8K 的假数组，见 docs/03-open-questions.md Q9
 * 与 poc/verify/RESULT.md §四）。
 *
 * ⚠️ **不要从 `quality` / `id` 反推动态范围**（HDR / 杜比视界）。实测数据里
 * 同一条 2160p 轨道会以不同 `codecid` 出现，quality id 与动态范围没有稳定对应关系。
 * 杜比视界只能用 `dash.dolby.vision` 这个服务端布尔值判断，且它表达的是
 * "本视频**提供**该版本"，不是"当前在播"。见 docs/decisions/0014-quality-compare-from-page-data.md。
 */

import type { ProxyActivateReason } from './messages';

export interface VideoTrack {
  /** B站的 quality id（16/32/64/80/112/116/120/125/126/127） */
  id: number;
  /** 直链。缺失时为空串（能力统计不需要它，播放需要） */
  baseUrl: string;
  backupUrl: string[];
  /** bps */
  bandwidth: number;
  /** 7=H.264, 12=AV1, 13=HEVC */
  codecid: number;
  width: number;
  height: number;
  /**
   * 帧率，已解析成数字。
   *
   * ⚠️ **0 表示"解析不出来"，不是 30**。B站给的是字符串（`"60.000"`），
   * 有些轨道干脆没有这个字段。把 0 当默认值写进 UI 会凭空造出一个"30fps"。
   */
  frameRate: number;
  /** B站原始字符串，如 `"60.000"`。保留给诊断用，不参与判断 */
  frameRateRaw: string;
  mimeType: string;
}

export interface AudioTrack {
  id: number;
  baseUrl: string;
  backupUrl: string[];
  bandwidth: number;
  codecid: number;
  mimeType: string;
}

export interface DashData {
  /** 秒 */
  duration: number;
  video: VideoTrack[];
  audio: AudioTrack[];
  /** Hi-Res（FLAC in fMP4）；无则 null */
  flacAudio: AudioTrack | null;
  /** 杜比全景声（EC-3）；无则空数组 */
  dolbyAudio: AudioTrack[];
  /**
   * 服务端标注「本视频**提供**杜比视界版本」。
   *
   * ⚠️ 是**视频能力**，不是当前播放状态。只能用于"本视频提供"这类表述，
   * 不能写成"你在看杜比视界"。
   */
  dolbyVision: boolean;
}

export interface PlayInfo {
  /** 当前选中的画质 id */
  quality: number;

  /**
   * ⚠️ **这不是"你的账号能拿到哪些画质"。**
   *
   * 它表达的是"这个视频本身支持哪些画质"。2026-10-25 实测：未登录请求返回
   * `[127,120,116,80,64,32,16]`（含 8K/4K），但 `dash.video` 最高只有 480P。
   *
   * **判断权限边界的唯一正确依据是 `dash.video[].height` 的最大值。**
   * 见 docs/03-open-questions.md Q9。
   */
  acceptQuality: number[];

  /** 与 acceptQuality 一一对应的中文描述，仅用于展示 */
  acceptDescription: string[];

  /** 普通视频走 dash */
  dash: DashData | null;

  /**
   * 番剧走 durl（MP4 分段），且没有 dash。
   * v1 不支持番剧（ADR 0007），此字段保留仅为类型完整性。
   */
  durl: unknown[] | null;
}

// ── 能力与对比（数据形状放 shared，计算逻辑放 core/playinfo/rank.ts）──
//
// 为什么类型放这里而不是 rank.ts：`messages.ts` 要把它们放进跨环境消息里，
// 而 `shared` 不许依赖 `core`。类型是纯数据，放 shared 不违反分层。

/** 一个身份对某个视频的真实能力。只描述"拿得到什么"，不描述"在播什么" */
export interface Capability {
  /** `dash.video[].height` 的最大值。判权限边界的唯一依据 */
  maxHeight: number;
  /**
   * **全部轨道**里的最高帧率。
   *
   * 语义是"这个视频能给出的最高帧率"。⚠️ 它与 `maxHeight` 不一定是同一条轨：
   * 可能出现"4K 只有 60fps，而 1080P 有 120fps"。
   * 要回答"4K 能不能 60fps"，请用 `maxFrameRateAtTopHeight`。
   */
  maxFrameRate: number;
  /** **最高高度那一档**里的最高帧率。用于"4K60"这类表述 */
  maxFrameRateAtTopHeight: number;
  /** `dash.flac.audio` 存在（Hi-Res） */
  hasHiRes: boolean;
  /** `dash.dolby.audio` 非空（杜比全景声） */
  hasDolbyAudio: boolean;
  /** 服务端标注"本视频**提供**杜比视界版本"，不是"当前在播" */
  providesDolbyVision: boolean;
  /** 最高高度的那条轨（同高取码率更大者）。诊断用 */
  topTrack: VideoTrack | null;
  /** 视频轨条数（诊断用，能反映"这个身份拿到几条变体"） */
  videoCount: number;
  audioCount: number;
  /**
   * **最高那一档**在实际轨道里出现过的所有 `quality id`（去重、降序）。
   *
   * ## 为什么必须有这个字段（2026-10-29 真机发现）
   *
   * `maxHeight` 只有像素高度，而**同一高度下 B 站有多个不同档位**：
   *
   * | qid | 名称 | `height` |
   * | --- | --- | --- |
   * | 125 | HDR 真彩 | 1080 |
   * | 112 | 1080P 高码率 | 1080 |
   * | 80 | 1080P 高清 | 1080 |
   *
   * 用 `heightLabel(1080)` 三者全折叠成「1080P」——真机实测（ss34412）里，
   * 播放账号明明拿到了 112 和 125，popup 只显示一个 `1080P`，
   * 用户当场指出「我测的这个番剧有 1080P 高码率还有 HDR 真彩」。
   *
   * ## 判据来源
   *
   * 直接从 `dash.video[].id` 取 —— **这是服务端在真实轨道上一个一个返回的 id**，
   * 不是 `accept_quality` 那种"视频支持哪些档位"的清单
   * （后者未登录时会返回含 8K 的假数组，见 Q9）。
   * 所以用它出徽章不违反「判权限边界只认 dash」这条纪律。
   *
   * ⚠️ 空数组表示**取不到 id**（老数据 / 解析失败），此时 UI 必须退回
   * `heightLabel(maxHeight)`，**不许猜档位**。
   */
  topQualityIds: number[];
}

/** 两个身份的差异。正数 = 播放账号更强 */
export interface CapabilityDiff {
  /** 像素高度差，可正可负 */
  heightGain: number;
  /** 全轨道最高帧率差 */
  frameRateGain: number;
  /** 播放账号有 Hi-Res 而主账号没有 */
  hiResGained: boolean;
  dolbyAudioGained: boolean;
  /** 播放账号"提供的杜比视界"而主账号没有 */
  dolbyVisionGained: boolean;
  /** 是否存在任何一项提升。`false` 时 UI 应说"没有提升"而不是报错 */
  improved: boolean;
}

/** 主账号的显示信息。**只用于展示**，不含任何身份凭据 */
export interface PrimaryUser {
  uname: string;
  face: string | null;
  /**
   * 等级（如 6）。
   *
   * ⚠️ 从页面 `__INITIAL_STATE__.user.level_info.current_level` 容错读取 ——
   * 这个形状**没有实测确认过**，读不到就是 `null`，UI 退化成"只读"标签。
   * **不编一个等级**：卡片上写 "LV6" 就必须真是 6。
   */
  level: number | null;
}

/**
 * 主账号基线为什么不可用。
 *
 * ⚠️ 这个字段存在的唯一目的是**让"未知"可解释**。没有它，UI 只能显示
 * "主账号：未知"，用户和开发者都无法判断是"页面没加载完"还是"这条路根本走不通"。
 */
export type PrimaryBaselineReason =
  /** 基线可用，来自 SSR */
  | 'ssr'
  /** `__playinfo__` 是页面在**发过 playurl 之后**才写的 → 那份数据是播放账号身份，不能用 */
  | 'client-written'
  /**
   * **取流身份与页面身份是同一个号** → 根本不存在"另一个身份"可对比。
   *
   * ## 为什么它必须是一个独立的 reason，而不是复用 `client-written`
   *
   * | 场景 | 两侧数据 | 真实含义 |
   * | --- | --- | --- |
   * | `client-written` | 两侧都是**播放账号**的，基线被污染 | "基线不可信，请等/复查" |
   * | `same-identity` | 两侧是**同一份数据**的两次计量 | "没有第二个身份，比不了" |
   *
   * 两者的 UI 结论都是"无法对比"，但**对用户的含义完全不同**：前者是暂时的异常
   * （页面时序问题），后者是**设计上就没有可比的第二方**。
   * 混成一个值会让诊断台把"正常状态"报成"异常"（见 `collect.ts` 的三态设计）。
   *
   * ## ⚠️ 互斥不变量：`same-identity` 与 `loggedIn === 'no'` 不可能同时成立
   *
   * 游客态（`primaryMid === null`）时 `page.handler.ts` 的 `same-account` 分支
   * **不会触发**（那要求 `primaryMid !== null`），所以游客态继续代理 →
   * 不可能是 `same-identity`。
   *
   * **但这条互斥是由「另一个文件的另一个分支」保证的，不是本文件保证的。**
   * `page.handler.ts` 一旦改动，它就会静默破掉 —— 所以有单测钉住
   * （`tests/unit/content/page-state-same-identity.test.ts`）。
   *
   * ## 数据来源（跨文件、跨 world，最容易断的一环）
   *
   * ```
   * page.handler.ts:96-100   两账号 mid 相同 → reason: 'same-account'
   *          ↓  page/activate:ok 回包
   * entrypoints/content.ts   收到回包 → pageState.setProxyIdentity(reason)
   *          ↓
   * page-state.ts            setProxyIdentity() 写入 proxyIdentity
   *          ↓  view()
   * playinfo.ts              primary.reason = 'same-identity'
   * ```
   */
  | 'same-identity'
  /** 页面根本没有 `__playinfo__` */
  | 'absent'
  /** 有数据但解析不出轨道 */
  | 'unparsable';

/** 当前页面两侧的取流数据（content 直连应答，不经 SW） */
export interface PageTracksView {
  /**
   * 当前页的键。
   *
   * | 页面 | 值 |
   * | --- | --- |
   * | 普通视频 `/video/BV…` | `BV1xx411c7mD` |
   * | 番剧 / 国创 / 电影 `/bangumi/play/ep…` | `ep:3854821` |
   * | 同上，`ss…` 形式 | `ss:28747` |
   *
   * ⚠️ 这里**曾经叫 `bvid`**，而 PGC 页没有 bvid，于是 content 干脆不登记 PGC 页，
   * 结果 `view()` 在番剧页恒为 `null`（popup 的 §2.3 与 A 卡片一起失效）。
   * 改名是为了让「这个字段装得下 PGC」这件事在类型层就成立，而不是靠命名暗示。
   */
  pageKey: string;
  /** 第几个分 P */
  p: number;
  updatedAt: number;
  primary: {
    /** 基线是否可用（`reason === 'ssr'` 且拿到了能力） */
    usable: boolean;
    reason: PrimaryBaselineReason;
    capability: Capability | null;
    user: PrimaryUser | null;
    /**
     * 主账号 mid（`document.cookie` 的 `DedeUserID`）。
     *
     * ⚠️ 只在**打开过视频页**之后才有 —— 设置页独立打开时拿不到。
     * 没有时 UI 要显示"打开任意视频页后可见"，**不许自己发 nav 去猜**
     * （决策 4：扩展不读主账号凭据）。
     */
    mid: string | null;
    /**
     * 主账号是否登录。
     *
     * ⚠️ **三态，不是布尔。** `document_start` 时 `document.cookie` 往往是空的，
     * 那时读不到 `DedeUserID` 不代表游客 —— 必须等 DOM 就绪后再下结论。
     * 把"还没读到"当成"没登录"，会让每个刚打开的页面都闪一下"未登录主账号"。
     */
    loggedIn: 'yes' | 'no' | 'unknown';
  };
  /** 播放账号实际拿到的（页面自己的 playurl 响应，已被 DNR 换成播放账号身份） */
  playback: { capability: Capability | null } | null;
  /** 两侧都拿到才有；否则 `null`，UI 必须显示"未知" */
  diff: CapabilityDiff | null;
  /**
   * 当前这一集的 **BV 号**（2026-11-23，PLAN 3-A/3-D）。
   *
   * ## 只有 PGC 页会有值 —— 而且**这不是缺陷，是刻意的**
   *
   * 普通视频页 / 活动页的 BV 在 URL 里，`parsePlayPage()` 每取数一次都能**现派生**。
   * 存进这里反而会出错：`report()` 一次页面生命周期只跑两次，SPA 换片后不重跑，
   * 于是这个字段会与 `pageKey` 一起漂 —— 界面把**上一片**的 BV 显示成"确定值"，
   * 而且没有任何东西能标 stale（PLAN §3-A）。
   *
   * PGC 不行：URL 里只有 `ep…`/`ss…`，BV 只存在于页面数据里
   * （首屏 `__playinfo__.result.arc.bvid`；SPA 换集时 `/ogv/player/playview`
   * 响应的 `data.arc.bvid` —— 换集时 `__playinfo__` **完全不重新赋值**，
   * 见 EVIDENCE §A-3-b ④）。所以只有这一类页面需要在这里落一份。
   *
   * ## ⚠️ `undefined` 与 `''` **语义不同**（硬约定 22 的三态纪律）
   *
   * | 值 | 含义 | 界面必须画成 |
   * | --- | --- | --- |
   * | 合法 `BV…` 串 | 读到了，且确定是这一集的 | 真值 |
   * | **`''`** | 读到了，且确定是**空**（这一页确实没有 BV） | 「这个页面没有 BV 号」 |
   * | **`undefined`**（字段缺席） | **还没读到** | 「BV 号读取中…」，**不可点** |
   *
   * 把"还没读到"画成"没有"是这个项目反复踩过的错（`loggedIn` 的三态、
   * `QualityView.loading` 的 `absent` vs `unanswered` 都是同一类）。
   * 所以**绝不许**写 `bvid ?? ''` 之类的兜底 —— 那正好把未知说成确定的空。
   *
   * ## ⚠️ 渲染模型**不许**放这里
   *
   * `BvState`（`ready` / `loading` / `absent` / `not-play-page`）在
   * `panel-data.ts` 里算 —— 它是**渲染模型**，需要 `PageTracksView` 之外的输入
   * （URL 里的 epId、页面类型）。本接口是**跨 world 的事实契约**
   * （`page-snapshot` / `page-session-*` 都直接透传它），把渲染模型塞进来
   * 会让"事实"和"怎么画"混在一个类型里。
   */
  bvid?: string;
  /**
   * 最近一次 `page/activate` 的结果（`'unknown'` = 还没收到 / 本次不知道）。
   *
   * ## 它是 `'same-identity'` 这条链路的**唯一证据**
   *
   * `primary.reason === 'same-identity'` 只说了结论，没说"为什么"。
   * popup 需要区分两件事：
   *
   *   - 是同一身份（`'self'`）→ 说「当前只有一个身份」
   *   - 还是别的状态（`'disabled'` / `'error'` / `'unknown'`）→ 另说
   *
   * 二者都可能让 `same-identity` —— 不，只有前者会。但这个字段仍然必要：
   * `'self'` 时 popup 要说"你的号就是取流号"，而 `'disabled'` 时要说
   * "你关掉了开关"。**只在 `reason` 里塞结论会丢掉这个区分**。
   *
   * ⚠️ 取值域**派生自** `ProxyActivateReason`，不再手抄（2026-11-11）。
   *
   * 曾经这里手抄了一份 `'ok' | 'not-configured' | 'self' | 'same-account' | ...`，
   * 加 `'page-identity'` 时漏改 → `tsc` 不报错 → 断链被静默掩盖。
   * 现在加新值会自动跟上。`'unknown'` 是本文件额外需要的
   * （"没收到回包"，见 `page-state.ts` 的 `ProxyIdentityInput`）。
   */
  proxyIdentity?: ProxyActivateReason | 'unknown';
}
