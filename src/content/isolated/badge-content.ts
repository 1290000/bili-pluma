/**
 * 状态文本的纯逻辑 —— 零 DOM、零 chrome API，可在 Node 里测。
 *
 * 角标的显示逻辑有个容易忽略的点：**它不能什么都往"已解锁"上写**。
 * 用户看到"4K"就必须真的是 4K，看到"Hi-Res"就必须真的有 FLAC 轨。
 * 否则这个角标就成了自我欺骗的装饰。
 *
 * 所以这里只做一件事：把已知事实翻译成短语，不知道的一律不说。
 */

/**
 * ## ⚠️ 这里**曾经**有一个 `STREAMING_IDENTITY_PREFIX`（2026-11-11 删除）
 *
 * 它原本被三处 hover 详情用来拼 `取流身份：取流账号 …`。
 *
 * ## 为什么整体删掉，而不是改成动态
 *
 * 那一行是**身份陈述**，而角标回答的是"当前画面是多少画质" ——
 * **它不该说"谁在取流"**。三个理由：
 *
 * 1. **信息量为零**：用户点了角标是为了看画质，不是看"谁在取流"；
 *    扩展在不在工作，他点开 popup / 面板一眼就知道。
 * 2. **静态字符串在说一个可能不存在的实体**：取流身份可以设成「浏览器账号」，
 *    那时根本没有"取流账号"这个东西 —— 这比"动态但可能拿不到"更糟，
 *    因为前者**永远在说错**。
 * 3. 改成动态要跨链路把 `lastActivateReason` 传进 `BadgeInput`，
 *    而角标在 `document_start` 早期根本拿不到它 —— **成本与收益不匹配**。
 *
 * **判据**（与 `streaming-pill.ts` 的"拿不到就不渲染"是同一条原则的两个方向）：
 *   - 胶囊：**拿不到就不猜**
 *   - 角标：**从来没拿到过，就不该假装有**
 *
 * ⚠️ 删的只是"取流身份：XX"这一行**身份陈述**。
 * **画质高度、chips、编码、音频信息全部保留** —— 那才是角标的本职。
 */
/** 角标要显示的内容 */
export interface BadgeContent {
  /** 是否显示 */
  visible: boolean;
  /**
   * 是否处于**未接管**态（2026-11-27，[ADR 0046](../../../docs/decisions/0046-guest-mode-quality-card-and-badge.md)）。
   *
   * 只驱动一件事：`badge.ts` 给根元素加 `.idle`，圆点从强调色换成**中性色**。
   * 语义是"这个数字不是扩展换来的" —— 用颜色区分，不新增文案、不新增图标。
   *
   * ⚠️ 它**不**表示"角标不可信"。未接管态报的仍然是**真实高度**，
   * 只是详情前缀多一句「未接管 · 」把来源说清楚。
   */
  idle: boolean;
  /** 主文案，如 "4K" / "1080P" / "已接管" */
  label: string;
  /** 附加徽章，如 ["60fps", "Hi-Res"] */
  chips: string[];
  /** hover 详情 */
  detail: string;
}

/** 输入：从页面观测到的真实情况 */
export interface BadgeInput {
  /** 代理是否生效（DNR 规则在 + 开关开） */
  proxying: boolean;
  /** 页面实际播放高度（videoHeight）。0 表示还没开始播 */
  playingHeight: number;
  /** 播放器实际用的视频编码家族 */
  videoFamily: string;
  /** 播放器实际用的音频编码家族 */
  audioFamily: string;
  /**
   * 当前轨道的实际帧率（0 = 未知）。
   *
   * ⚠️ 是**数值**不是布尔。曾经用布尔 + 写死文案 "60fps"，
   * 导致 120fps 的视频被标成 60fps（用户实测报过 BV1beNcz2ECq）。
   */
  frameRate: number;
  /**
   * 浏览器的 `(video-dynamic-range: high)` 媒体查询结果。
   *
   * `true` = 当前视频通道确实以 HDR 呈现；`false` = 不是；`null`/省略 = 未知。
   *
   * ## 它用来消除「SDR 的 HEVC 被误标成 HDR」
   *
   * quality id 为 120 但编码是 HEVC 时，光看 codec 分不清是 HDR 还是 SDR 的 HEVC
   * （B 站会给 4K 视频转 HEVC 省码率）。这时用这个信号做**否定判断**：
   * 浏览器说不是 HDR，那就不是，不标 HDR 徽章。
   *
   * 注意它只能回答"是不是 HDR"，回答不了"HDR10 还是 HDR10+"——
   * 后者浏览器 API 根本读不到（见 docs/02-ui-spec.md §5）。
   */
  videoDynamicRange?: boolean | null;
  /**
   * `(dynamic-range: high)` 的结果 —— **显示设备**是否支持 HDR。
   *
   * 与 `videoDynamicRange` 是两回事，但**两者都是 HDR 的正面证据**：
   *   - display=high：屏幕和系统确实在 HDR 模式
   *   - video=high：视频通道确实以 HDR 呈现
   *
   * 实测踩过：用户屏幕和系统都开了 HDR、画面也是 HDR 效果，
   * 但 `video-dynamic-range` 返回 standard（AV1 编码的 HDR 轨上出现过）。
   * 只信它就会漏报。所以改成**两条证据取并集**。
   */
  displayDynamicRange?: boolean | null;
  /**
   * HEVC 的 profile 段，形如 `2.4.L153.90`。来自主世界的 `hevcProfile()`。
   *
   * 非 HEVC（AV1 / H.264）时为 `'?'` 或空。
   * 用来在详情里标出 10bit —— 只是排查线索，不是画质结论（见 `hevcBitDepth`）。
   */
  hevcProfile?: string | null;
  /**
   * 本视频是否**提供**杜比视界版本（服务端 `dash.dolby.vision`）。
   *
   * ⚠️ 是视频能力，不是当前播放状态。
   * 只能写进详情当提示，不能进主文案 ——
   * 否则会把"这个视频有 DV 轨"说成"你正在看 DV"，那是谎报。
   */
  dolbyVisionAvailable?: boolean;
  /**
   * 本次 playurl 下发的视频轨（**只** `id` 与高度 `h`）。
   *
   * 用途：把"当前播放高度"反查成**档位**（`id=80` → 1080P）。
   * 没有它就只能按像素高度猜，而宽银幕裁切视频（1920×886）会被猜低一整档。
   * 缺省 / 空数组 → 退回 `heightLabel()`，与旧行为一致。
   */
  videoTracks?: { id: number; h: number }[];
  /**
   * 上一次成功观测到的播放高度（0 表示从未观测到）。
   *
   * 用途：本次读到 0 时不要清空已有信息——那会让角标在切画质瞬间
   * 闪回「已接管」。由调用方（`badge.ts`）维护，保持本函数无状态。
   */
  lastKnownHeight?: number;
}

/**
 * 高度 → 画质短语。
 *
 * ⚠️ 实现已移到 `@shared/utils/quality`（popup §2.3 也要用，而 core 不许依赖 content）。
 * 这里**保留导出**，因为角标的既有测试与调用方都从这里取；
 * 不要再写第二份 —— 8K/4K 的顺序曾经写反过，一份就够复发一次了。
 */
import { QUALITY_NAMES, heightLabel } from '@shared/utils/quality';

export { heightLabel };

/**
 * 从 HEVC 的 level 推断"这条轨是否可能是 HDR"，返回理由字符串或 null。
 *
 * ## 依据（来自实测日志，不是推测）
 *
 * 用户环境实测：
 *   - 播放 4K HDR 视频时，`addSourceBuffer` 收到的 mime 是
 *     `hvc1.2.4.**L156**.90`
 *   - 同一视频的普通档是 `hev1.1.6.**L120**.90`
 *
 * HEVC 的 Level 里 L150 / L153 / L156 这些高位等级，
 * 意味着码率与分辨率都远超 SDR 4K 的常规需求。
 * **B站把 HDR 轨放在这些高等级上**，SDR 轨停在 L120~L153。
 *
 * ## 为什么必须加这条判据
 *
 * 原本只信 `(video-dynamic-range: high)`，但**实测证明它在用户环境下恒为 false**
 * （日志：`display=true video=false`，画面却确实是 HDR）。
 * 只靠它就永远标不出 HDR。
 *
 * ## 这是"弱信号"，不进主文案
 *
 * Level 高**不能 100% 证明是 HDR**（理论上高码率 SDR 也可能用高 Level）。
 * 所以它只作为 HDR 徽章的**替代证据**，且详情里如实写"HEVC L1xx"，
 * 让用户自己判断。
 *
 * @param profile `hevcProfile()` 的输出，形如 `2.4.L156.90`
 * @returns 形如 `'L156'` 的等级串；低于 L150 或解析失败返回 null
 */
export function hevcHdrLevel(profile: string | null | undefined): string | null {
  if (!profile || profile === '?') return null;

  const m = /L(\d+)/.exec(profile);
  if (!m) return null;

  const level = Number(m[1]);
  if (!Number.isFinite(level)) return null;

  // L150 = Level 5.0 起算。实测 HDR 轨是 L156，SDR 轨停在 L120~L153。
  return level >= 150 ? `L${String(level)}` : null;
}

/**
 * 从 HEVC 的 profile 字段推断位深，返回 "10bit" 或 null。
 *
 * ## 输入是什么
 *
 * `hevcProfile()` 从 codec 字符串里提出来的那一段，形如：
 *   `hvc1.2.4.L153.90`  →  `2.4.L153.90`
 *
 * 分解：profile_idc=2（Main10）、tier=L、level=153、约束=90
 *
 * ## 判据：profile_idc >= 2 就是 Main10
 *
 * HEVC 的 profile_idc：
 *   1 = Main（8bit）
 *   2 = Main10（10bit）
 *   3 = Main Still Picture
 *
 * 所以 `2.x.*` 说明是 Main10，也就是 **10bit 编码**。
 *
 * ## 为什么这是"弱信号"，只放详情不放主文案
 *
 * 10bit 编码**不等于 HDR**：
 *   - B站有些 SDR 视频也用 Main10 转码（避免色带）
 *   - 反过来 HDR 一定用 Main10，所以"不是 10bit"能**否定** HDR，
 *     但"是 10bit"**不能肯定** HDR
 *
 * 因此它只能作为排查线索（"这条轨确实是 10bit，可能走的是高动态范围那条"），
 * 不能当成画质结论。主文案仍然只写分辨率。
 *
 * @param profile `hevcProfile()` 的输出，非 HEVC 时为 '?'
 */
export function hevcBitDepth(profile: string | null | undefined): string | null {
  if (!profile || profile === '?') return null;

  // 形如 "2.4.L153.90"，第一段是 profile_idc
  const m = /^(\d+)\./.exec(profile);
  if (!m) return null;

  const profileIdc = Number(m[1]);
  if (!Number.isFinite(profileIdc)) return null;

  // 2 = Main10，3 = Main Still Picture（也是 10bit 能力）
  if (profileIdc >= 2) return '10bit';
  return null;
}

/**
 * 音频家族 → 徽章。
 *
 * 只有真正在解的编码才算。比如播放器选了 AAC 就绝不写 Hi-Res，
 * 哪怕 playurl 响应里带了 FLAC 轨。
 */
export function audioChip(family: string): string | null {
  if (family === 'FLAC') return 'Hi-Res';
  if (family === 'Dolby(EC-3)') return '杜比';
  if (family === 'ALAC') return 'ALAC';
  return null;
}

/**
 * 播放高度 → **档位短语**：在本次 playurl 的轨里找同高度的轨，取其中**最小 id**。
 *
 * ## 为什么不能只用 `heightLabel(videoHeight)`
 *
 * `<video>.videoHeight` 是**像素**。1920×886 的宽银幕裁切视频（去黑边后高度变了）
 * 像素高度 886 落进 `heightLabel()` 的 `>=720` 区间 → 说成 **720P**，
 * 而 B站 的档位是 `id=80` → **1080P**。真机日志（`pluma-log-20261128-010600.json`）：
 *
 * ```
 * 轨道 886p/590p/394p/294p（id 80/64/32/16）· 画面 1920x886
 * 复算 886/1080 = 0.820 · 590/720 = 0.819 · 394/480 = 0.821 · 294/360 = 0.817
 * ```
 *
 * ## 为什么取**最小** id，而不是最大
 *
 * 同一高度上会并存多个档：`{125 HDR, 112 1080P+, 80 1080P}`。
 * 而 `<video>` **无法证明**它正在放哪一条（同一个 height 下三条轨像素完全一样）。
 * 取最大 id 会把 SDR 说成 HDR / 把普通档说成高码率 —— **那是夸大**。
 * 取最小 id 得到的是"这个高度上的**基础档**"，是**不夸大**的说法。
 *
 * 这与 `badge-content.ts` 开头那条纪律一致：*看到"HDR"就必须真的是 HDR*。
 * HDR/DV 的正面判断仍走原来的三条件（`dolbyVisionAvailable` + 高度 + HEVC），
 * 本函数**不参与**、也**不会**把档位说成 HDR。
 *
 * ## 边界
 *
 * - 没有同高度的轨（还没收到 playurl / 活动页）→ `heightLabel(height)`
 * - 表外 id → `heightLabel(height)`
 *
 * ⚠️ **不改 `heightLabel()` 的阈值**：那只是把错位区间挪个位置（见 `quality.ts` 文件头）。
 *
 * @param tracks 本次 playurl 的视频轨（只 `id` 与 `h`）
 * @param height 当前播放高度（`<video>.videoHeight`）
 */
export function tierLabelAtHeight(
  tracks: readonly { id: number; h: number }[] | undefined,
  height: number,
): string {
  if (!tracks || tracks.length === 0) return heightLabel(height);

  const sameHeight = tracks.filter((t) => t.h === height && t.id > 0);
  if (sameHeight.length === 0) return heightLabel(height);

  // 取最小 id：那是"这个高度上的基础档"，不夸大（见上面的论证）
  let baseId = Number.POSITIVE_INFINITY;
  for (const t of sameHeight) {
    if (t.id < baseId) baseId = t.id;
  }
  return QUALITY_NAMES[baseId] ?? heightLabel(height);
}

/**
 * 生成角标内容。
 *
 * ## 决策规则（2026-11-27 改，ADR 0046 §四）
 *
 * | 输入 | 显示？ | 主文案 | 详情 |
 * | --- | --- | --- | --- |
 * | 接管中（`proxying === true`） | ✅（沿用旧规则：没开播说「已接管」） | 现状 | 现状 |
 * | 未接管 + **确实观测到高度** | ✅ | **真实高度短语** | 「未接管 · 」+ 现状正文 |
 * | 未接管 + 从未观测到高度 | ❌ | —— | —— |
 *
 * ## 为什么角标不再"没接管就不显示"
 *
 * 旧的第一条判据是「没在代理 → 不显示」，因为角标的语义是"**我现在被接管了**"。
 * 双账号降级之后这个语义**换了**：它现在是「**本页画质指示器**」——
 * 回答"我正在看的这一帧是多少 P"，而那件事**与谁在取流无关**。
 *
 * ### ⚠️ 但"不显示"的那一档必须留着
 *
 * 用户之所以会看到"开了角标却没角标"，除了解析/时序问题，还有一类**正常**情形：
 * 页面还没开始播（`<video>.videoHeight === 0` 且从没读到过非 0 值）。
 * 那时报任何数字都是编的。所以判据从"没接管"换成
 * **"从没观测到高度"** —— 这才是真正决定"有没有东西可说"的那一维。
 *
 * ## 不许越界的两条（原样保留）
 *
 * 1. 不说「已解锁」：那是能力声明，而角标只说当前画面
 * 2. 不把"本视频提供 DV 轨"说成"正在看 DV"（见下面的三条件判定）
 */
export function buildBadge(input: BadgeInput): BadgeContent {
  /**
   * 「有没有可说的东西」= 本次读到高度 **或** 上次读到过。
   *
   * ⚠️ 用 `||` 而不是只看 `playingHeight`：切画质瞬间 `videoHeight` 会归 0，
   * 那时上一次的值仍然是**事实**（见下面「高度为 0 时的处理」）。
   */
  const observedHeight = input.playingHeight > 0 || (input.lastKnownHeight ?? 0) > 0;

  /**
   * 未接管态（ADR 0046）。`idle` 只影响圆点颜色，见 `BadgeContent.idle`。
   */
  const idle = !input.proxying;

  if (idle && !observedHeight) {
    return { visible: false, idle, label: '', chips: [], detail: '' };
  }

  /**
   * 详情前缀：**未接管时必须说清来源**。
   *
   * 只在这里拼一次 —— 散在三个 return 里拼，就会出现"有的分支忘了加"
   * 那种最典型的漏改（而它只影响悬停态，肉眼很难发现）。
   */
  const withIdlePrefix = (detail: string): string => (idle ? `未接管 · ${detail}` : detail);

  const chips: string[] = [];
  // 只有明显高于常规帧率时才单独出徽章。
  // 30fps 是多数视频的默认值，标出来只是噪音；50 以上才算"高帧率"。
  if (input.frameRate >= 50) chips.push(`${String(input.frameRate)}fps`);

  const audio = audioChip(input.audioFamily);
  if (audio) chips.push(audio);

  /**
   * ## 高度为 0 时的处理 —— 别急着退回"已接管"
   *
   * 踩过的 bug：视频明显在播，角标却只显示「已接管」，过几秒才恢复正常。
   *
   * 原因：切画质 / 切换分辨率时 `<video>.videoHeight` 会短暂变成 0，
   * 而旧逻辑一看到 0 就整体退回初始态，把已知的分辨率、编码、音频徽章
   * **全部清空**。用户看到的就是"闪一下，然后什么都没了"。
   *
   * 现在的做法：
   *   - 首次加载（从没拿到过高度）→ 说「已接管」，这是诚实的
   *   - **曾经拿到过**高度、这次读到 0 → 是"暂时读不到"，
   *     保留上一次已知的 label 与 chips，只把 detail 换成"正在切换"
   *
   * 判据用调用方传入的 `lastKnownHeight`（见 badge.ts 的 lastPainted），
   * 这样纯函数本身无状态、可测。
   */
  if (input.playingHeight <= 0) {
    const lastKnown = input.lastKnownHeight ?? 0;
    if (lastKnown > 0) {
      return {
        visible: true,
        idle,
        // 与主路径同一判据：有轨就按档位，没轨才按像素（同一个 bug 的两处出口）
        label: tierLabelAtHeight(input.videoTracks, lastKnown),
        chips,
        detail: withIdlePrefix(`画面正在切换（上次 ${String(lastKnown)}p）`),
      };
    }
    /**
     * 走到这里必然是**接管中** —— 未接管且从未观测到高度的那一支
     * 在函数开头就早退了（`idle && !observedHeight`）。
     * 所以「已接管」这句话只可能出现在真正接管的时候，一个字不用改。
     */
    return {
      visible: true,
      idle,
      label: '已接管',
      chips: [],
      detail: withIdlePrefix('等待播放器开始加载视频…'),
    };
  }

  /**
   * 画质名称。
   *
   * ## 基线：只看实际高度
   *
   * ⚠️ 曾经用 B站 quality id 反查当前轨道，已撤掉 ——
   * `<video>` 只给宽高，无法知道自己在放哪条 dash 轨，
   * 强行反查会匹配到同高度的另一条轨 → 「4K SDR 显示成杜比视界」。
   *
   * ## 杜比视界的判定：三个条件**同时**成立才写
   *
   * | 条件 | 理由 |
   * | --- | --- |
   * | `dolby.vision === true` | 服务端说这个视频**提供** DV 版本 |
   * | 高度 >= 2160 | DV 只存在于 4K 及以上 |
   * | 编码是 HEVC | **DV 必须走 HEVC**，AV1 / H.264 不承载 |
   *
   * 三个条件缺一不可：
   *   - 只有 `dolby.vision` → 用户切到 1080P 也会显示杜比视界（谎报）
   *   - 只有高度 + HEVC → 普通 HDR 也是 4K HEVC，会混淆
   *
   * 实测验证：用户的 DV 视频在 4K 下编码确实是 `HEVC(hvc1)`。
   */
  const isHevc = /HEVC/i.test(input.videoFamily);
  const isDolbyVision =
    input.dolbyVisionAvailable === true && input.playingHeight >= 2160 && isHevc;

  /**
   * ## 主文案的来源：**档位优先，像素兜底**（2026-11-28）
   *
   * 旧实现是 `heightLabel(input.playingHeight)` —— 只按像素猜，于是
   * 886 的裁切视频被说成 720P。现在先按 playurl 的轨反查档位（`tierLabelAtHeight`）。
   *
   * ⚠️ DV 那条判据**一个字没改**（`dolbyVisionAvailable` + 高度 >= 2160 + HEVC），
   * 而且它优先级仍高于档位名 —— 那是因为它有**三条正面证据**；
   * 而"档位名"只证明分辨率档，不证明 HDR/DV，所以不能反过来覆盖 DV。
   */
  const label = isDolbyVision
    ? '杜比视界'
    : tierLabelAtHeight(input.videoTracks, input.playingHeight);

  /**
   * ## HDR 徽章已移除（2026-10-26 实测决定）
   *
   * 不是偷懒，是**所有可用信号都被实测证伪**：
   *
   * | 信号 | 现状 |
   * | --- | --- |
   * | `(video-dynamic-range: high)` | 用户环境下**恒为 false**（日志实证：`display=true video=false`，画面却确实是 HDR） |
   * | `(dynamic-range: high)` | 只说明屏幕在 HDR 模式，属**观看条件**，曾导致 8K SDR 被误标 |
   * | HEVC Level（L156） | **HDR 与 8K SDR 完全相同**（两条视频实测都是 `hvc1.2.4.L156.90`），零区分度 |
   * | `dolby.vision` | 只说明"视频提供 DV 版本"，且实测那个视频是 `false` |
   *
   * 四个信号全废。继续做只有两种结果：猜则误报（8K SDR 标 HDR），
   * 不猜则漏报。**漏报可以接受，误报会让用户不再信任整个角标。**
   *
   * 所以角标只报能 100% 确定的三类：分辨率、帧率、音频编码。
   * 想看 HDR 请用播放器右键 →「视频统计信息」，那里是 B站自己的数据，最权威。
   */

  const detailParts = [`当前画面 ${String(input.playingHeight)}p`];
  if (input.frameRate > 0) detailParts.push(`${String(input.frameRate)}fps`);
  if (input.videoFamily && input.videoFamily !== 'unknown') {
    // 10bit 只作为线索附在编码后面，例如 "视频 HEVC(hvc1) 10bit"
    const depth = hevcBitDepth(input.hevcProfile);
    detailParts.push(depth ? `视频 ${input.videoFamily} ${depth}` : `视频 ${input.videoFamily}`);
  }
  if (input.audioFamily && input.audioFamily !== 'unknown') {
    detailParts.push(`音频 ${input.audioFamily}`);
  }

  /**
   * 视频提供杜比视界时，在详情里补一句。
   *
   * 措辞必须是「本视频提供」而不是「杜比视界」——
   * 因为 `dash.dolby.vision` 只说明服务端有这个版本，
   * 不说明播放器当前选中的就是它（用户实测过：杜比视界视频播的是 HDR 轨）。
   */
  const dolbyNote = input.dolbyVisionAvailable
    ? isDolbyVision
      ? '；当前播放杜比视界'
      : '；本视频提供杜比视界版本（当前未播放该版本）'
    : '';

  return {
    visible: true,
    idle,
    label,
    chips,
    /**
     * ⚠️ 前缀加在**整串最前面**：详情是「未接管 · 当前画面 1080p ｜ 60fps …」。
     * 放在中间或末尾会让它读起来像某一段的属性，而它描述的是**整条信息**的来源。
     */
    detail: withIdlePrefix(detailParts.join(' ｜ ') + dolbyNote),
  };
}
