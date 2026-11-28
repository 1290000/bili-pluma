/**
 * popup §2.3「当前页解锁画质」的视图模型 —— 纯函数，零 UI。
 *
 * ## 为什么抽到 core
 *
 * 这一块是"整个 popup 唯一不能省的部分"（`docs/02-ui-spec.md` §2.3），
 * 而它的文案判定比看上去复杂：**"已解锁"是能力声明，"没有提升"是事实陈述**，
 * 两者的分界线一旦画错，这个插件就变成了自我欺骗的装饰。
 *
 * 埋在 TSX 里只能靠肉眼看；抽出来就能用 Vitest 钉死。
 *
 * ## 三条不许
 *
 * 1. 拿不到播放账号侧数据时**不许**猜画质（只说"等待取流"）
 * 2. 拿不到主账号基线时**不许**编一个对比（锚点写"未知"）
 * 3. 两侧相同时**不许**写"已解锁"（那说明这个视频本来就这样，或者代理没生效）
 */

import type { Capability, PageTracksView } from '@shared/types/playinfo';
import { QUALITY_NAMES, heightLabel, pageTierLabel, qualityLabels } from '@shared/utils/quality';

/** 徽章上限。规范 §2.3：最多 6 个，超出收成 `+N`，不横向滚动 */
export const MAX_BADGES = 6;

/**
 * 这个 pageKey 是不是普通视频页。
 *
 * 判据是「以 `BV` 开头」，而不是去问 `parsePlayPage()` ——
 * `core/` 不许依赖 URL 解析那类的运行环境细节，而 pageKey 的形状契约
 * 是 `shared/types/playinfo.ts` 写死的：普通视频是 bvid（`BV…`），
 * PGC 是 `ep:` / `ss:` 前缀。
 *
 * ⚠️ 用 `startsWith('BV')` 而不是「不含冒号」之类的反向判据：
 * 反向判据会把将来任何新前缀都算成视频页，而正向前缀错了会立刻被单测抓到。
 */
export function isVideoPage(pageKey: string): boolean {
  return pageKey.startsWith('BV');
}

/**
 * PGC 页（番剧 / 国创 / 电影）的锚点。
 *
 * ## 为什么 PGC 页不做对比（ADR 0024）
 *
 * §2.3 的对比靠「主账号侧基线 vs 播放账号侧」。PGC 页上主账号侧那块数据
 * **拿不到也不该去拿**：
 *
 *   - SSR 的 `__playinfo__` 会被主世界换成播放账号的完整流（ADR 0019），不是基线
 *   - PGC 页面**根本不调** `/pgc/player/web/playurl`，没有可观测的响应
 *   - 想拿到只能以主账号身份主动请求一次，那是越界，不做
 *     （理由见 ADR 0024「为什么不用主账号再取一次」）
 *
 * 所以这里如实说"不提供"，而不是含糊地写「无法对比」——
 * 后者只说明"数据缺"，读起来像加载中，而这其实是**设计上就不做**。
 */
/**
 * PGC 页（番剧 / 国创 / 电影）的锚点：**只写来源，不加解释**。
 *
 * ## ⚠️ 不许补「此处不做主账号对比」（2026-10-29 用户要求删掉）
 *
 * 曾经写「播放账号提供 · 此处不做主账号对比」。那半句是**给开发者看的**：
 * 解释"为什么没有对比"。但用户点开 popup 不是来读设计说明的 ——
 * 他只需要知道"这些画质是谁给的"。多出来的解释占了他 2 秒里的一格注意力，
 * 而回答的是他根本没问过的问题。
 *
 * **"不做对比"这件事本身仍然成立**（ADR 0024），只是不需要在界面上声明：
 * 没有那行「主账号仅可用 X」时，用户自然不会以为自己在看对比。
 */
export const PGC_ANCHOR = '取流账号提供';

/**
 * PGC 页**不显示**的画质徽章。
 *
 * ## 判据不是"低画质"，而是"试看本来就能看"
 *
 * 番剧的试看限制的是**时长**（几分钟就断），**不是分辨率** ——
 * 未登录/无大会员的用户试看时照样能选 1080P。
 *
 * 所以这些档在番剧页标出来**没有任何信息量**：
 *
 * | 徽章 | 试看能不能看 | 结论 |
 * | --- | --- | --- |
 * | `1080P`(80) | 能 | 不标 |
 * | `720P`(64) / `480P`(32) / `360P`(16) | 能 | 不标 |
 * | `1080P+`(112) | —— | 标（高码率是额外价值） |
 * | `1080P60`(116) | —— | 标 |
 * | `HDR`(125) / `4K`(120) / `8K` | 不能 | 标 |
 *
 * ## ⚠️ `'1080P'` 这一项现在是**冗余防御**，但故意留着（2026-10-29）
 *
 * 同一天用户要求从 `BADGE_QUALITY_NAMES` 删掉 `80`(1080P) 与 `116`(1080P60)，
 * 于是 `unlockedBadges()` **再也不会产出 `'1080P'`** —— 这一项过滤的是
 * 一个不会出现的值，字面上已经是死条目。
 *
 * **仍然留着**，理由两条：
 *
 * 1. **它是文档**：这张表回答的是"PGC 页哪些档不该标"，
 *    而 1080P **在 PGC 页确实不该标**（试看就能看）。删掉它会让"为什么
 *    PGC 页没有 1080P"这个问题的答案散落到另一个文件里。
 * 2. **回归保险**：万一 `80` 被加回 `BADGE_QUALITY_NAMES`（比如产品改主意），
 *    删了这里就会让 1080P 徽章在番剧页直接冒出来 —— **而不会有任何测试变红**
 *    （因为它是"过滤一个不存在的值"，删掉它测试照样绿）。
 *
 * 也就是说：**这一项的成本是 0，收益是"将来某个改动不会静默走错"**。
 * 上面那条交叉校验断言（必须能在 `QUALITY_NAMES` 找到）对它仍然成立 ——
 * `QUALITY_NAMES` 里 `80` 还在（它描述的是"这个 id 叫什么"，与"要不要标"无关）。
 *
 * ## 为什么用字符串集合而不是 qid 集合
 *
 * 过滤发生在 `unlockedBadges()` **之后** —— 那一层的输出已经是标签文本，
 * 而 PGC 分支拿不到"哪个标签来自哪个 id"的对应关系。
 * 用标签名过滤的代价是：`QUALITY_NAMES` 改名时这里要一起改。
 *
 * **所以下面加了一条单测交叉校验**：`PGC_HIDDEN_BADGES` 里的每一项
 * 都必须能在 `QUALITY_NAMES` 的值里找到，否则说明改名漂移了。
 */
export const PGC_HIDDEN_BADGES: ReadonlySet<string> = new Set(['1080P', '720P', '480P', '360P']);

/**
 * PGC 页的标题。**是事实陈述，不是能力声明。**
 *
 * 没有基线就没有"提升"可言，所以绝不能说「已解锁」——
 * 那意味着"因为这些画质才有的"，而没有对比就没有这个证据。
 * 说「已取得 4K」只陈述"播放账号这次确实拿到了 4K"。
 *
 * @param label 最高画质的短标签（`4K` / `1080P` …）；空串表示拿不到高度
 */
export function pgcTitle(label: string): string {
  return label ? `已取得 ${label}` : '已取得取流账号的画质';
}

/**
 * 播放账号能力 → 徽章。
 *
 * ## 画质徽章改用 `quality id`（2026-10-29 真机修正）
 *
 * 原来只有 `heightLabel(cap.maxHeight)`，于是**同一高度下的多个档全被折叠成一个**。
 * 真机实测（ss34412）：播放账号拿到了 `112`(1080P 高码率) 和 `125`(HDR 真彩)，
 * 而 popup 只显示一个 `1080P` —— 用户当场指出「我测的这个番剧有 1080P 高码率还有 HDR 真彩」。
 *
 * 现在用 `topQualityIds`（直接从 `dash.video[].id` 取的真实 id）出徽章，
 * 顺序即 B 站画质菜单里的顺序（id 降序）。**取不到 id 才退回高度标签。**
 *
 * ## ⚠️ HDR 这条要分开说
 *
 * 旧注释写"不产出 HDR 徽章，四个可用信号全被证伪"（ADR 0014）。那句针对的是
 * **运行时信号**（`(video-dynamic-range: high)` 之类）—— 它们判断不了。
 * 但 `dash.video[].id === 125` 是**服务端在真实轨道上返回的档位 id**，
 * 与那些信号不是一回事：它只说明"这条轨是 HDR 档"，不声称"你正在看 HDR"。
 *
 * 所以现在只在 `QUALITY_NAMES` 有这个 id 且**该 id 真的出现在 dash 里**时才出徽章。
 * 这是 ADR 0014 的**修订**，理由与边界见 ADR 0026。
 *
 * ⚠️ 帧率用 `maxFrameRateAtTopHeight` 而不是 `maxFrameRate`：
 * "4K 能不能 60fps"和"这个视频最高有没有 120fps"是两个问题。
 */
export function unlockedBadges(cap: Capability | null): string[] {
  if (!cap) return [];

  const out: string[] = [];

  // 画质档：优先用真实 qid（能区分 1080P+ / HDR / 1080P），取不到才退回高度
  out.push(...qualityLabels(cap.topQualityIds, cap.maxHeight));

  // 30fps 是多数视频的默认值，标出来只是噪音（与角标同一判据）
  if (cap.maxFrameRateAtTopHeight >= 50) out.push(`${String(cap.maxFrameRateAtTopHeight)}fps`);
  if (cap.hasHiRes) out.push('Hi-Res');
  if (cap.hasDolbyAudio) out.push('杜比全景声');
  // 语义是"本视频提供杜比视界版本"，不是"当前在播"（ADR 0014）
  if (cap.providesDolbyVision) out.push('杜比视界');

  return out.slice(0, MAX_BADGES);
}

export interface UnlockSummary {
  /** 主文案：`已解锁` / `没有提升` / `无法对比` / `等待取流…` */
  title: string;
  /** 徽章（可能为空） */
  badges: string[];
  /** 锚点小字：`主账号仅可用 1080P` / `主账号基线未知` */
  anchor: string;
  /** 是否真的比主账号强。`false` 时标题不会是"已解锁" */
  improved: boolean;
}

/** 锚点小字 —— 价值锚点，没有它用户感受不到插件做了什么 */
function anchorText(view: PageTracksView): string {
  if (!isVideoPage(view.pageKey)) return PGC_ANCHOR;

  /**
   * ## `same-identity` **优先于**「未登录主账号」
   *
   * 两者互斥（游客态 `primaryMid === null` → `same-account` 分支不可能触发），
   * 所以正常情况下这个顺序无差别。**但互斥是另一个文件保证的**，不是本文件 ——
   * 一旦 `page.handler.ts` 改了，这个顺序就成了唯一的诚实性防线：
   *
   *   - 「未登录主账号」是**行动号召**（去登录）—— 只在真的没登录时才对
   *   - 「同一身份」是**事实陈述** —— 说错了用户会白跑一趟去登录
   *
   * 所以先说事实。单测在 `tests/unit/content/page-state-same-identity.test.ts`。
   *
   * ## ⚠️ 同一条 `same-identity`，**两种成因，两句话术**（2026-11-11 修）
   *
   * ### 用户看到的问题
   *
   * `page` 模式（用户主动选了「浏览器账号」）下，画质区**同一屏出现两句互不衔接的话**：
   *   - 标题「**无需代理**」—— 说的是"你选了浏览器账号"
   *   - 锚点「**取流身份与页面身份相同**」—— 说的是"两个账号刚好是同一个"
   *
   * 用户实测反馈：**「我是自己选的浏览器账号，为什么说身份相同？」**
   *
   * ### 根因：合并判据是对的，合并话术是错的
   *
   * `SAME_IDENTITY_REASONS = ['self', 'page-identity']` 回答的是
   * **「有没有第二个身份可比」** —— 两者答案确实相同（都没有），**所以那个数组合并是对的**。
   *
   * 但「**为什么**没有第二个身份」不同：
   *
   * | 成因 | 事实 | 该说的话 |
   * | --- | --- | --- |
   * | `self` | 两个 mid **碰巧相同** | **事实陈述**：「身份相同」 |
   * | `page-identity` | 用户**主动选择**用浏览器账号 | **选择陈述**：「用浏览器登录账号」 |
   *
   * **这就是「成因不同、后果相同」在界面层的落点遗漏** ——
   * 数据判据合并了，话术却没跟着分。
   *
   * ### 为什么用 `proxyIdentity` 而不是新增枚举值
   *
   * `primary.reason` 仍然只是 `'same-identity'`（**不改 `SAME_IDENTITY_REASONS`**，
   * 也不新增 `PrimaryBaselineReason` 值）—— 那会动摇"有没有第二个身份可比"这条判据。
   *
   * 区分显示只需要**多读一个已有字段**：`PageTracksView.proxyIdentity`
   * （`page-state.ts` 的 `setProxyIdentity()` 写入，取值域派生自 `ProxyActivateReason`）。
   */
  if (view.primary.reason === 'same-identity') {
    /**
     * `page-identity` → 用户的选择，不说"身份相同"。
     *
     * ⚠️ **`proxyIdentity` 可能缺失**（`undefined` = 老快照 / 还没收到回包）。
     * 缺失时回落到事实陈述 —— 那是**保守方向**：
     * 「身份相同」在 `self` 情形下永远正确，只是没说清成因；
     * 而反过来把 `self` 说成"你选的浏览器账号"是**假话**（用户可能根本没选）。
     */
    if (view.proxyIdentity === 'page-identity') {
      return '当前用浏览器登录账号取流，无对比基线';
    }
    return '取流身份与页面身份相同，无对比基线';
  }

  /**
   * ⚠️ **未登录主账号时，锚点不能说"仅可用 480P"。**
   *
   * 那句话读起来像"你这个号只有 480P"，而真实原因是"没有号"。
   * 而且游客态两侧都是 480P，`diff` 会判成"两侧相同"，
   * 于是标题落到「无提升（源限制）」—— 双重误导。
   */
  if (view.primary.loggedIn === 'no') return '主账号未登录，无对比基线';

  const cap = view.primary.capability;
  if (view.primary.usable && cap) {
    /**
     * ## ⚠️ 必须优先用 **quality id**，不能用 `heightLabel(maxHeight)`（2026-11-10 真机 bug）
     *
     * ### 用户看到的现象
     *
     * 视频 `BV1h14n6jEGf`（1600×900）：主账号最高 `id=80`（**1080P**），
     * 而面板显示「主账号仅可用 **720P**」—— 差了一整档。
     *
     * ### 根因
     *
     * `heightLabel(900)` 走的是 `>=720 → '720P'` 那条分支。
     * 而 B站 的 1080P 档 **height 不一定是 1080**：
     * 竖屏 / 非常规比例视频的 `dash.video[].height` 可能是
     * `768 / 816 / 900 / 1024` —— **verifier 边界扫描确认这些全部被说成 720P**。
     *
     * ### 为什么 id 是权威
     *
     * `id=80` 是服务端在真实轨道上标注的**档位标识**，与像素高度无关。
     * `capabilityOf()` 早已算出 `topQualityIds`（按 id 降序），
     * 这里只是**没用它**。
     *
     * `heightLabel` 只留作"id 不在表里"时的兜底 —— 那种情况确实只能按高度猜。
     */
    const topId = [...cap.topQualityIds].sort((a, b) => b - a)[0];
    const byId = topId === undefined ? undefined : QUALITY_NAMES[topId];
    const label = byId ?? heightLabel(cap.maxHeight);
    /**
     * ## 「仅可用」改成「最高」（2026-11-17，用户反馈）
     *
     * 用户原话：「当浏览器账号和扩展账号都有大会员时，画质界面显示……
     * 主账号仅可用杜比视界，这个描述明显是不对的」。
     *
     * 「仅可用」在**顶配档位**上读起来像贬低：杜比视界是本片最高档，
     * 说"仅可用杜比视界"等于说"你只有这个"，而事实是"你已经有最好的了"。
     *
     * 「最高」两种情况下都准确：
     *   - 主账号最高 1080P（本片有 4K）→ 上限是 1080P，该提升
     *   - 主账号最高 杜比视界（本片顶配）→ 上限就是顶配，无需提升
     */
    return label ? `主账号最高 ${label}` : `主账号最高 ${String(cap.maxHeight)}p`;
  }

  /**
   * ## 基线不可用时如实说"未知"，并区分原因
   *
   * ### ⚠️ 这里**故意不再列** `same-identity`
   *
   * `anchorText()` 开头（函数第一行之后）已经 `if (reason === 'same-identity') return`，
   * 所以走到这里时 TS 已经把该成员从联合里**收窄掉**了。再写
   * `case 'same-identity'` 会报 `TS2678: 不可比` —— 编译器在提醒"这条永远走不到"。
   *
   * 这不是妥协，是**比加分支更诚实的写法**：同一身份在函数开头就返回了，
   * 若在这里再写一遍，会让人以为这里也可能命中，从而不敢改上面的早退。
   *
   * ### 但仍然**不用 `default`**
   *
   * 封闭联合的意义是新增成员时编译器强制每个消费点表态。写成 `default`
   * 会让下一个新值静默落进"主账号基线未知"，而那句话未必对。
   * 现在四个 `case` 恰好覆盖收窄后的联合 —— 下次加 reason 时这里会报错，
   * 那正是我们要的强制提醒。
   */
  switch (view.primary.reason) {
    case 'client-written':
      return '主账号基线不可用（数据来源是取流账号）';
    case 'absent':
      /**
       * 2026-11-18 改：原来是"主账号基线未知（本页没有 SSR 数据）"。
       * 活动页实测（`poc/probe/festival/REPORT-baseline.md`）证明这里**补不出**基线：
       * ① 活动页 SSR 与 `__INITIAL_STATE__` 里没有任何画质/权益字段；
       * ② 唯一可能的源（主账号身份 playurl）要越 ADR 0006/0014 的边界；
       * ③ 即便拿到，两个大会员号的响应**逐字段相同**，对比没有价值。
       * 所以不再提"SSR 数据"这种实现细节（用户看不懂，还暗示"等加载就有"），
       * 直说这页不提供对比。视频页的 `ssr` / `client-written` 分支不受影响。
       */
      return '本页不提供主账号画质对比';
    case 'unparsable':
      return '主账号基线未知（数据解析失败）';
    case 'ssr':
      return '主账号基线未知';
  }
}

/**
 * ## 未接管态的四个常量（2026-11-27，[ADR 0046](../../../docs/decisions/0046-guest-mode-quality-card-and-badge.md)）
 *
 * 这一段替换掉 2026-10-29 那条「开关关着就整块不画」的裁决。新裁决的依据是：
 * **双账号已降级成「扩展的功能之一」**，不登录扩展账号的用户也必须看到
 * 本页的真实画质 —— 画质卡从此报**本页事实**，而不是报"代理成果"。
 *
 * | 输入 | 标题 | 锚点 |
 * | --- | --- | --- |
 * | `proxyEnabled === true` | 完全保持现状（已解锁 / 已取得 / 等待取流…） | 现状 |
 * | `proxyEnabled === false` | 「未接管」 | 「浏览器当前账号提供」 |
 * | `proxyEnabled === null` | 「状态未知」 | 同上 |
 *
 * ⚠️ **未接管态一个「已解锁 / 已取得」都不许出现** —— 那是能力声明，
 * 没有代理就没有"因为这个插件才有"的证据。
 */
export const GUEST_TITLE_NOT_PROXIED = '未接管';

/** 总开关状态读不到（`proxyEnabled === null`）。**与"未接管"性质不同**，不许合并 */
export const GUEST_TITLE_UNKNOWN = '状态未知';

/**
 * 未接管态的锚点：**只写来源**，与 `PGC_ANCHOR` 同一手法（不解释、不劝登录）。
 *
 * 用户此刻看到的画面确实是浏览器当前账号给的，这就是全部事实。
 */
export const GUEST_ANCHOR = '浏览器当前账号提供';

/**
 * 本页**完全没有画质数据**时的锚点。
 *
 * ## 为什么不是「等待本页取流数据」
 *
 * 活动页（`/festival/`）不装 XHR / fetch 响应观察钩子
 * （`main-world.js:1575` 那段注释写明了：只有活动页自己的 `createPlayer` 探针），
 * 所以 `capturePlayurlJson()` 在活动页**从不执行** → `pageState.playback` 恒 null。
 *
 * 也就是说"没有数据"在活动页上是**结构性必然**，不是"还没到"。
 * 写「等待…」会让用户等一个永远不会来的东西 —— 而卡片本身照常渲染（见 ADR 0046 §四）。
 */
export const GUEST_NO_DATA_ANCHOR = '本页画质未知';

/**
 * 未接管态（`proxyEnabled !== true`）的视图。
 *
 * ## 判据只有一处：本函数由 `describeUnlock()` 独家调用
 *
 * 调用点**不许**另写"开关关着就不画"或"没登录就说未配置"之类的判据 ——
 * 那正是 2026-11-12 那批「界面自相矛盾」缺陷的成因（一处判据两处实现）。
 *
 * ## 报的是**事实档位**，所以既不过滤、也不挂价值徽章（2026-11-28 修正）
 *
 * 未接管时徽章来自**页面自己那次 playurl**（没有任何东西被替换）。
 *
 * - **不再用 `unlockedBadges()`**：那是"额外拿到了什么"的价值列表，
 *   而这张卡要回答"这一页现在是哪一档"（真机 886p 被它说成 720P 的根因）
 * - **不再套 `PGC_HIDDEN_BADGES`**：那条过滤的理由是"番剧试看本来就能看 1080P，
 *   标出来是废话"—— 那是**价值判断**，只对能力/价值成立；在一张标题叫「未接管」、
 *   锚点写「浏览器当前账号提供」的事实卡上把真实档位滤掉，用户就不知道自己在看什么
 * - 因此 `badges` 恒为**一条**（`pageTierLabel()` 的结果），不是徽章列表
 *
 * @param view 当前页数据（**已保证非 null**）
 * @param proxyEnabled `false` = 用户关了开关；`null` = 状态读不到
 */
function guestSummary(view: PageTracksView, proxyEnabled: boolean | null): UnlockSummary {
  const playback =
    view.playback?.capability ?? (view.primary.usable ? view.primary.capability : null);
  /**
   * ## 取数为什么要有这条退回（2026-11-28 18:58 真机）
   *
   * 现场（`pluma-log-20261128-185850.json`）：
   * ```
   * 取流账号（页面 playurl 响应） = 尚未收到 playurl 响应
   * 主账号基线 · BV1gn1xz9EyU P1 = SSR，可用 · 最高 1080P
   * 界面：未接管 · 本页画质未知
   * ```
   * 用户关掉总开关后主世界的取流钩子不工作 —— 那是**预期**（不代理就不观察），
   * 但卡不该因此沉默：这一页的 SSR `__playinfo__` 一直都在，它记载的正是
   * "浏览器当前账号在这一页拿到的画质"，与 `playback` 是同一件事的两个来源
   * （同一账号、同一次取流）。
   *
   * ⚠️ 只在 `primary.usable`（`reason === 'ssr'`）时退回。PGC / 活动页的 SSR 是
   * `client-written` / 纯 durl → `usable === false` → 仍走「本页画质未知」，
   * 与 ADR 0024 / 0046 §六 一致。
   */

  /**
   * ## 未接管卡报的是**事实档位**，不是"额外拿到了什么"（2026-11-28 修正）
   *
   * 原来这里用 `unlockedBadges(playback)` —— 那是**价值导向**的徽章
   * （只报"这个身份额外拿到了什么"，所以 1080P 被 `BADGE_QUALITY_NAMES` 排除）。
   * 而未接管卡要回答的是"**这一页现在是哪一档**"，那是事实。
   *
   * 真机现场（`pluma-log-20261128-010600.json`）：`id=80`（1080P）的裁切宽银幕，
   * 像素高度 886，`unlockedBadges()` 因为"没有值得做徽章的档"退回了
   * `heightLabel(886)` = 「720P」—— 比真实档位低一整档。
   *
   * 改用 `pageTierLabel()`（同一个 helper 也给诊断事实行用，只有一份判据）。
   *
   * ## ⚠️ 这里**不做** `PGC_HIDDEN_BADGES` 过滤 —— 这是有意的，不是漏了
   *
   * 那条过滤的理由是"番剧试看本来就能看 1080P，标出来是废话" —— 那是**价值判断**：
   * 它问"这条信息对用户有没有增量"。
   * 而未接管卡是**事实陈述**：标题就叫「未接管」、锚点写「浏览器当前账号提供」，
   * 它要说的是"这一页在播 1080P"。在一张事实卡上把真实档位过滤掉，
   * 就会变成"标题说未接管、徽章区空着"—— 用户反而不知道自己在看什么。
   *
   * 换句话说：**过滤只对"能力/价值"成立，不对"事实"成立。**
   */
  const badges = playback ? [pageTierLabel(playback)] : [];

  return {
    title: proxyEnabled === false ? GUEST_TITLE_NOT_PROXIED : GUEST_TITLE_UNKNOWN,
    badges,
    /**
     * ⚠️ **没有画面数据时不能写「浏览器当前账号提供」** ——
     * 那是一句归因，而此刻我们连"谁提供的"都没观测到。
     * 活动页正是这种情况（见 `GUEST_NO_DATA_ANCHOR`）。
     */
    anchor: playback ? GUEST_ANCHOR : GUEST_NO_DATA_ANCHOR,
    improved: false,
  };
}

/**
 * 生成 §2.3 的视图。
 *
 * @param view content 报来的当前页数据；`null` 表示不是视频页 / 还没报到
 * @param proxyEnabled 总开关状态。**三态**：`true` 接管中 / `false` 未接管 /
 *   `null` 状态读不到（[ADR 0046](../../../docs/decisions/0046-guest-mode-quality-card-and-badge.md)）
 * @returns `null` 只在 `view === null`（通道断了 / 非播放页）时返回
 */
export function describeUnlock(
  view: PageTracksView | null,
  proxyEnabled: boolean | null = true,
): UnlockSummary | null {
  if (!view) return null;

  /**
   * ## 2026-11-27：**推翻** 2026-10-29 的「开关关着一律返回 null」
   *
   * 旧裁决（原文在旧版 `describeUnlock()` 的函数体里，现已删除）的理由是：
   * 开关关了以后画质区仍显示
   * 「主账号基线未知 · 1080P」，而那行字描述的是一个不存在的对比 —— 一条噪音。
   *
   * 那个观察**是对的**，结论**是错的**：噪音的来源是「拿"对比结论"去回答
   * 一个没有对比的页面」，不是"这张卡不该存在"。所以修法应该是
   * **换掉标题与锚点**（报本页事实），而不是把整块删掉。
   *
   * ### 为什么必须改（双账号降级之后）
   *
   * `docs/decisions/0034-dual-account-demoted-from-headline.md` 之后，
   * 不登录扩展账号是**正常用法**，不是"没配置好"。整块不画会带来两个后果：
   *
   * 1. 用户看不出本页到底在播多少 P —— 而那正是这个扩展最先要回答的问题；
   * 2. 面板因此显得"没登录就什么都不能用"，与「其余功能照常好用」直接冲突。
   *
   * ### `null` 的语义现在**只剩一种**
   *
   * "不是播放页 / 通道断了"。`popup` 与面板都不再需要根据 `null` 反推文案 ——
   * 那种"用同一个返回值表达两件事"的写法，正是旧裁决留下的债。
   */
  if (proxyEnabled !== true) return guestSummary(view, proxyEnabled);

  const playback = view.playback?.capability ?? null;
  const anchor = anchorText(view);

  // 播放账号侧还没数据：**绝不猜画质**
  if (!playback) {
    return { title: '等待取流…', badges: [], anchor, improved: false };
  }

  const badges = unlockedBadges(playback);

  /**
   * ## PGC 页走这条（ADR 0024）—— 排在所有对比判断之前
   *
   * PGC 页没有主账号基线，`diff` 恒为 `null`。若不在这里拦住，会落到下面的
   * 「无法对比」—— 那句话读起来像"还没加载完"，而真相是**设计上就不做对比**。
   *
   * 但也不能说「已解锁」：那是能力声明，没有对比就没有证据。
   * 所以陈述事实：「已取得 4K」+ 锚点只写来源。
   *
   * ## ⚠️ PGC 页的徽章要过滤掉 1080P 及以下（2026-10-29 用户要求）
   *
   * **番剧的试看本来就能看 1080P**（用户确认；B 站的试看限制是**时长**，不是分辨率）。
   * 所以在番剧页标一个 `1080P`，等于告诉用户"你能看 1080P"——
   * 那是他没有插件也能做到的事，**是废话，不是价值证明**。
   *
   * PGC 页的徽章只有一种用途：说明播放账号这次**额外**拿到了哪些档。
   * 见 `PGC_HIDDEN_BADGES`。
   */
  if (!isVideoPage(view.pageKey)) {
    const meaningful = badges.filter((b) => !PGC_HIDDEN_BADGES.has(b));

    /**
     * 标题也只报**过滤后剩下的最高档**。
     *
     * ⚠️ 不能直接取 `qualityLabels(...)[0]` —— 那一项可能正是被过滤掉的 `1080P`，
     * 于是出现"徽章全空、标题却写已取得 1080P"的矛盾。
     *
     * 全都被过滤光时（播放账号也只拿到 1080P 及以下）：
     * 标题退回 `pgcTitle('')`，即「已取得播放账号的画质」——
     * **不编一个具体档位出来**。
     */
    const topLabel = qualityLabels(playback.topQualityIds, playback.maxHeight).find(
      (l) => !PGC_HIDDEN_BADGES.has(l),
    );

    return {
      title: pgcTitle(topLabel ?? ''),
      badges: meaningful,
      anchor,
      improved: false,
    };
  }

  // 「已解锁」是事实陈述：两侧能比、且播放账号更强，就先说这个（与登录状态无关）
  if (view.diff?.improved) {
    return { title: '已解锁', badges, anchor, improved: true };
  }

  /**
   * ## `same-identity` → 「无法对比」，**必须排在「未登录主账号」之前**
   *
   * ### 为什么它必须排在 `loggedIn === 'no'` 前面
   *
   * 两者真机上互斥（游客态 `primaryMid === null` → `self` 分支不触发，
   * 见 `page.handler.ts`），**但互斥由另一个文件保证**。一旦被破坏：
   * 「未登录主账号」是**行动号召**（去登录），先说它会让用户白跑一趟；
   * 而"同一身份"是**事实陈述**，说了才算诚实。
   *
   * ### 为什么它还必须排在 `diff` 分支之前
   *
   * 取流身份与页面身份是同一个号时，`diff` **不是 `null`** ——
   * 两侧拿到的是同一份数据的两次计量，各项增益全为 0。
   *
   * 若不在这里拦住，会落到后面的 `same === true` 分支 →
   * 标题「无提升（源限制）」。
   *
   * ⚠️ **那是假事实**：它暗示"这个视频本来就只有这画质"，
   * 而真相是"你只有一个号，没什么可比的"。用户会据此以为插件没起作用。
   *
   * 「无法对比」只说"没有可比的数据"，不声称任何一方强弱 —— 语义正好，
   * 而且它是**已有状态**，不需要新增界面状态或开关。
   */
  if (view.primary.reason === 'same-identity') {
    return { title: '无法对比', badges, anchor, improved: false };
  }

  /**
   * 未登录主账号 → 排在「无法对比」之前。
   *
   * 有实测依据：**游客页根本没有 `__playinfo__`**（2026-10-26 InPrivate 实测，
   * 见 `poc/verify/RESULT.md` §六），所以游客态的 `diff` 恒为 null。
   * 若按"先判 diff"的顺序会显示「无法对比」—— 那句话只说明"数据缺"，
   * 不告诉用户"该去登录"，而登录是他唯一能做的动作。
   */
  if (view.primary.loggedIn === 'no') {
    return { title: '未登录主账号', badges, anchor, improved: false };
  }

  // 没有对比就没有"已解锁" —— 只能陈述事实
  if (!view.diff) {
    return { title: '无法对比', badges, anchor, improved: false };
  }

  /**
   * 没有提升有两种可能，**必须分开说**：
   *   - 主账号本来就能拿到同样的画质 → 视频源限制
   *   - 代理没生效（两个身份拿到的一样）→ 用户该去查开关
   * 判据是两侧能力是否完全相同；相同就说"源限制"，不同（播放账号更弱）就是异常。
   *
   * （"未登录主账号"已在函数前段拦掉，不会走到这里。）
   *
   * ## ⚠️ 2026-11-10：必须同时比 `topQualityIds` 的**最高档**
   *
   * `diffCapability().improved` 现在会因"播放账号拿到了更高的一档"而返回 `true`
   * （见 `rank.ts`）。如果 `same` 只看 height + hasHiRes，
   * 就会出现「`improved` 算的是有提升，但 `same` 说两侧一样」的矛盾。
   *
   * 两者必须用**同一套"相同"的定义**：高度、Hi-Res、以及**最高档 id**。
   *
   * ⚠️ **不能写成"集合完全相等"**：播放账号通常多出低档
   * （主账号 `[80]` vs 播放账号 `[112,80,64]`）—— 集合不相等但确实"更高"，
   * 那时不该走这个分支（它是"有提升"，上面已经 return 了）。
   * 走到这里只说明 `improved === false`，所以只需回答"两侧是不是同一档"。
   */
  const primaryCap = view.primary.capability;
  const topId = (ids: readonly number[]): number => {
    let top = -1;
    for (const id of ids) if (id > top) top = id;
    return top;
  };
  const primaryTop = primaryCap === null ? -1 : topId(primaryCap.topQualityIds);
  const playbackTop = topId(playback.topQualityIds);
  const same =
    primaryCap !== null &&
    primaryCap.maxHeight === playback.maxHeight &&
    primaryCap.hasHiRes === playback.hasHiRes &&
    primaryTop === playbackTop;

  /**
   * ## 「源限制」这个归因只在**两侧都停在免费档**时成立（2026-11-17，两轮用户反馈）
   *
   * `same === true` 有两种成因，原代码把它们说成同一句话，第二种是**假归因**：
   *
   * | 成因 | 事实 | 说「源限制」对不对 |
   * | --- | --- | --- |
   * | 视频最高就 1080P（免费档），两侧都到顶 | 确实是源的限制 | ✅ |
   * | 视频有会员档（1080P+ / 1080P60 / 4K / 杜比），两侧都是大会员，都到顶 | 是**两边权限相同**，不是源不够 | ❌ |
   *
   * 第一轮修复用 `>= 120`（4K）当阈值，**当天就被打脸**：用户拿
   * 「1080P 高码率」（112）与「1080P 60帧」（116）的视频来测 —— 这两档
   * 同样是大会员专属，同样不该说"源限制"。
   *
   * 正确的分界线是 **`80`（1080P）**：它是免费账号能拿到的最高档。
   * 两侧最高档**高于 80** ⟹ 双方都在用会员权益 ⟹ 相同 = 权限相同；
   * 两侧最高档 ≤ 80 ⟹ 视频源本来就没有更高档 ⟹ "源限制"成立。
   *
   * （720P60 `74` 理论上也曾是会员档，但它低于 80，走不到这里 ——
   * 两侧都停在 74 时 `topId` 是 74，≤ 80，会说"源限制"。
   * 这个边界目前没有实测数据，先按"低于 1080P 就算源限制"处理。）
   */
  const atCeiling = Math.max(primaryTop, playbackTop) > 80;

  return {
    title: !same ? '没有提升' : atCeiling ? '已是最高画质' : '无提升（源限制）',
    badges,
    anchor,
    improved: false,
  };
}
