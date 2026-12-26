/**
 * 页内面板的**数据层** —— 取数 + 组装。
 *
 * ## 为什么面板自己取数，而不是走 `content.ts` 的 postMessage 桥
 *
 * 面板覆盖 `www` + `live` 全站，而 `content.ts` 只在播放页注入。两者是**不同的
 * content script 实例**，内存状态互不可见 —— 面板那一侧没有 `pageState` 可用。
 *
 * 所以面板自己发消息取数。**不新增消息类型**（`messages.ts` 那些全部复用）。
 *
 * ## ⚠️ 消息通道：两条 chrome 路都不通，只能走 postMessage（2026-11-10 真机，两轮修正）
 *
 * 这一节是根据**两次真机失败**改的。原始推断错了两轮，保留经过以便后人不再踩：
 *
 * | 尝试 | 结果 | 原因 |
 * | --- | --- | --- |
 * | `chrome.runtime.sendMessage` | ❌ 拿不到应答 | 从 content script 发出时只到 background / popup / options，**到不了同页 content script** |
 * | `chrome.tabs.sendMessage(tabId, …)` | ❌ 拿不到应答 | MDN：发送方必须是 **privileged script**（background / popup / options）。**content script 不是 privileged**，发不出去 |
 * | **`window.postMessage`** | ✅ | 两个 content script **同页共享一个 `window`** |
 *
 * 真机症状（BV1jt421t7XH）：画质 Tab 只有胶囊、**没有解锁卡**，等 15 秒也不出现；
 * 而同期 snapshot 桥（同页 `content.ts` 实例）能拿到完整数据 —— **数据在，只是问不到**。
 *
 * ### 为什么 `page-state-client.ts` 能用 `tabs.sendMessage`
 *
 * 因为它**跑在 popup / options 里**（privileged），条件与面板不同。**照抄会失败。**
 *
 * ### `tabs.getCurrent()` 这条路已废弃
 *
 * 拿到 tabId 也没用 —— 发不出去。已从实现里删掉，避免后人以为"再拿到 tabId 就行"。
 *
 * ### 面板自己绝不能监听 `page-summary`
 *
 * 本项目里只有 `entrypoints/content.ts` 监听它。**一旦面板也监听，
 * 就可能自己回给自己**，拿到一个永远是 null 的答案，
 * 而且连"没人应答（超时）"这个唯一能暴露问题的信号都会消失。
 * 若将来面板要监听，必须用 `reply` 里回带的一次性 id 去重。
 *
 * 也就是说现在**分开发**：
 *   - 三条 background 消息 → `runtime.sendMessage`
 *   - 当前页取流数据 → **`window.postMessage`**（见 `fetchPageStateViaPage`）
 *   - 当前页加载快照 → **`window.postMessage`**（见 `fetchLoadingSnapshotViaPage`，
 *     T5 加的**第二条**同页桥，为什么另开一条写在那个函数头上）
 *
 * ## 文件分成两半，边界是"有没有副作用"
 *
 * | 半边 | 内容 | 可测性 |
 * | --- | --- | --- |
 * | **纯函数**（本文件上半部分） | 输入 → 面板渲染模型 | jsdom 单测直接跑 |
 * | **取数**（下半部分） | `chrome.*` 调用、storage 读 | 靠单测注入 fake chrome |
 *
 * 这个切法与 `core/playinfo/summary-view.ts` 同一个理由：
 * **判据可测，"去哪拿"不可测**。把所有 `if` 都留在纯函数里。
 *
 * ## ⚠️ 不许编数据
 *
 * 非播放页（首页 / 直播）**没有取流数据**。画质 Tab 在这里必须如实说"非播放页"。
 * `docs/02-ui-spec.md` §3 状态 5 的定稿是：非视频页**不渲染任何解释文字** ——
 * 用户已经知道自己在哪个页面。面板尺寸比 popup 大，但"不废话"的原则一样。
 */

import { describePopup, type PopupAccount, type PopupSnapshot } from '@core/ui/popup-state';
import type { AccountSummary } from '@shared/types/account';
import { describeUnlock, type UnlockSummary } from '@core/playinfo/summary-view';
import {
  normalizeCleanPreferences,
  type CleanOptions,
  type CleanPreferences,
} from '@/src/content/site-clean/clean-options';
import { readRawCleanOptions } from '@platform/storage/ui-prefs-store';
import { diag } from '@platform/storage/diag-store';
import type { StatBucket } from '@shared/types/stats';
import { normalizeUpdateState, toStatusView } from '@core/update/state';
import type { UpdateCheckOutcome, UpdateStatusView } from '@shared/types/update';
import { UPDATE_STATE_KEY } from '@platform/update/state-store';
import { currentVersion } from '@platform/update/version';
import type { PageTracksView } from '@shared/types/playinfo';
import type { PlayPageInfo } from '@shared/utils/video-page';
import { withLivePrimaryUser, type PrimaryCard } from '@shared/utils/primary-card';
import {
  DEFAULT_STREAMING_IDENTITY,
  isStreamingReady,
  type StreamingIdentity,
} from '@shared/constants/streaming-identity';
import type { LoadingOutcome } from './loading-pane';

// ─────────────────────────── 渲染模型 ───────────────────────────

/**
 * ── 恢复动作的**唯一说法**（2026-11-20，UI 审计）──
 *
 * ## 为什么放在这里，而不是 `panel.ts`
 *
 * 同一个动作（"把面板收起再展开"）在四处被写成了三种说法：
 *
 * | 位置 | 旧文案 |
 * | --- | --- |
 * | `tabs.ts` 角标读失败 | 「读不到角标开关的当前设置 —— **收起重开面板可重试**」 |
 * | `tabs.ts` PCDN 读失败 | 「读不到这个开关的当前设置 —— **收起重开面板可重试**」 |
 * | `tabs.ts` 关于页读失败 | 「读不到更新状态 —— **关掉面板再打开试试**（后台可能还没醒来）」 |
 * | `tabs.ts` 取流身份未知 | 「还没读到取流身份设置。**收起重开面板会重新读取**。」 |
 *
 * 四种措辞说的是同一件事。用户在不同 Tab 上看到不同句子，会以为它们是不同的机制
 * （"关掉再打开" vs "收起" vs "重新读取"），于是不知道该信哪个。
 *
 * ⚠️ **放在 `panel-data.ts` 是因为 `tabs.ts` 不许 import 编排层**（`panel.ts` 的注释：
 * "tabs.ts 是纯 DOM 层"）。而 `panel-data.ts` 是两边共同的**唯一**依赖方向：
 * `tabs.ts` 已经 import 它的类型与 `describeAdDebugCaveat`，`panel.ts` 也 import 它。
 * 放到 `panel.ts` 再让 `tabs.ts` 反向 import 会造出一个环。
 *
 * ## ⚠️ 只统一**后半句**，前半句各留各的
 *
 * 前半句说的是**这一处坏在哪**（角标开关 / 这个开关 / 更新状态 / 取流身份），
 * 那是各处真正的信息，不能合并成一句泛泛的"读不到"。
 * 统一的只是「用户该做什么」—— 这部分必须只有一个说法。
 *
 * ## 措辞取舍
 *
 * 选「收起重开面板可重试」而不是「关掉面板再打开试试」：
 *   - 「收起」是本产品里**唯一的**收起方式（`sidebar.ts` 的 × 与鼠标离开），
 *     而"关掉面板"听起来像关浏览器标签页；
 *   - 「可重试」说明了**重开之后会重新读**，而不是"重开也许有一天会好"。
 *
 * ⚠️ **`NOTICE_LOGOUT_REFRESH_FAILED` 不并入这里**：它说的是"界面刷新失败"，
 * 重开后看到的是**刷新后的正确状态**（不是"再试一次"），所以那个「可刷新」是对的。
 * 而且它有 `toBe()` 精确断言（`logout-notice-contract.test.ts:116`）——
 * 那不是随手写的，是裁决文件定下的原话，**不许为了"看起来统一"去改**。
 */
export const RECOVERY_HINT = '收起重开面板可重试';

/** 当前页是不是受支持的播放页。判据由调用方用 `parsePlayPage()` 算好传进来 */
export type PanelPageKind = 'play' | 'other';

/** 画质 Tab 要画什么 */
export interface QualityView {
  /** 胶囊文案（`已接管` / `未接管` / `非播放页` …） */
  pill: string;
  tone: 'neutral' | 'good' | 'warn' | 'bad';
  /**
   * 胶囊下面那句解释。
   *
   * **`null` 表示不渲染** —— `not-video` / `stopped` 这两种状态本来就是
   * "用户看得懂结果"的情况，再补一句是把已经知道的事说一遍
   * （`describePopup()` 的 `line` 已经是可选的，这里原样透传，**不自己发明文案**）。
   */
  line: string | null;
  /**
   * 那句解释是否**跟在胶囊同一行**（2026-11-28）。
   *
   * 只在 `not-configured`（「还没配置取流账号」）时为 `true` —— 它是**胶囊的注脚**，
   * 不是第二段结论。渲染层据此把它塞进 `head`，而不是另起一个 `<p>`。
   *
   * ⚠️ 文案与 `line` 是同一句，本字段**只改位置**。
   */
  lineInline?: boolean | undefined;
  /**
   * 解锁画质卡。**`null` 时整块不渲染**。
   *
   * `null` 现在**只有一种来源**：非播放页（或 `view` 为 null，见下面的占位）。
   *
   * ⚠️ 2026-11-27（ADR 0046）：曾有两种，第二种是"总开关关着"。**已废除** ——
   * 开关关着时 `describeUnlock()` 改为返回「未接管」视图（报本页事实）。
   * 判据仍然只在 `summary-view.ts` 一处，本字段只是透传。
   */
  unlock: UnlockSummary | null;
  /** 总开关开着吗。`null` = 读不到 `proxy/status`（此时开关显示为不可操作） */
  proxyEnabled: boolean | null;
  /** 当前页是不是播放页 —— 决定画质区显不显示 */
  pageKind: PanelPageKind;
  /**
   * 加载时间轴速览（T5）。
   *
   * ## 三态，且**不许**把第三态画成第二态
   *
   * | 值 | 含义 | 速览行 |
   * | --- | --- | --- |
   * | `{kind:'ok'}` | 拿到了快照 | 正常渲染（可能说"还不知道走哪条线路"） |
   * | `{kind:'absent'}` / `undefined` | 本页没有这条通道（非播放页） | **整卡不渲染** |
   * | `{kind:'unanswered'}` | 播放页但没人应答 | 危险色「读取失败 · 刷新页面后重试」 |
   *
   * `undefined` 与 `absent` 同义，只是为了让既有调用点（大量测试直接构造
   * `QualityView`）不必补字段；生产路径由 `buildQualityView` **总是**写上一个
   * 明确值。
   */
  loading?: LoadingOutcome | undefined;
  /**
   * BV 号（2026-11-23，第 4 步）。
   *
   * ## 为什么可选、缺省 = `not-play-page`
   *
   * 与上面 `loading?:` 同一条先例：既有 16 个测试文件直接构造 `QualityView`，
   * 加必填字段会让它们全部报错，而那些报错与"BV 该画什么"毫无关系。
   *
   * 缺省取 `not-play-page`（**整块不渲染**）而不是别的值 —— 这是四态里
   * 唯一"什么都不说"的一态，不会谎报。生产路径由 `buildQualityView` **总是**写明确值。
   *
   * ⚠️ 渲染层只许用本字段，不许回头去读 `pageView.bvid`（那会漏 stale，
   * 见 `PanelModel.bv` 的注释）。
   */
  bv?: BvState | undefined;
}

/** 账号 Tab 的双卡 */
export interface AccountView {
  primary: PrimaryCard;
  /**
   * 播放账号摘要（**不含凭据**）。`null` = 没配置或读不出资料。
   *
   * ⚠️ 凭据健康状态**就在这里面**（`healthy` / `checkedAt` / `reason` 三个扁平字段，
   * 见 `PopupAccount`），不需要另开一个 `health` 对象 —— 那是同两份数据。
   */
  playback: PopupAccount | null;
  /** 读不到 `account/summary` 时为 `true`，UI 要区分"没配"与"没读到" */
  unknown: boolean;
  /** 凭据在不在（`proxy/status.hasCredential`，同步硬证据） */
  hasCredential: boolean;
  needsLogin: boolean;
  /**
   * 总开关开着吗（`proxy/status.enabled`）。`null` = 还没读到。
   *
   * ## 账号 Tab 为什么要这个（2026-11-16）
   *
   * 「切换取流身份」那个入口只在**开关开着、且有账号**时才有意义：
   *   - 开关关着 → 实际就是浏览器账号在取流，切身份只改一个不生效的设置值
   *   - 没有账号 → 只能浏览器取流，切到 `page` 也没有区别
   *
   * 之前它在所有状态下都渲染，于是出现「已停用 + 开关关 + 这行说用扩展账号取流」
   * 的自相矛盾（它显示的是**设置值**，不是**生效值**）。用户原话：
   * 「取流：扩展账号这几个字可以删了」。
   */
  proxyEnabled: boolean | null;
}

/** 面板的完整渲染模型 */
export interface PanelModel {
  quality: QualityView;
  /** 净化偏好。`null` = 还没读出来 */
  clean: CleanPreferences | null;
  account: AccountView;
  /** 当前页类型，供净化 Tab 判断"适不适用" */
  pageKind: PanelPageKind;
  /**
   * 取流数据的**通道结局**（`PageStateOutcome.kind`）。
   *
   * ## 为什么把它放进模型（2026-11-10 真机教训）
   *
   * 播放页 + 拿不到 `pageView` 有**两种截然不同的原因**：
   *
   * | 结局 | 含义 | 用户该做什么 |
   * | --- | --- | --- |
   * | `not-ready` | 同页 content 在、数据还没到 | **等一下** |
   * | `no-content-script` / `timeout` | 没人答 / 超时 | **功能没生效** |
   *
   * 而这两种在旧实现里**都画成"没有解锁卡"**，用户和排查者都分不出 ——
   * 这一轮真机就是因此猜了两次。
   *
   * ⚠️ 注意：**只有播放页**才有"等数据"这回事。首页 / 直播页本来就没有取流，
   * 那里 `not-ready` 不该显示占位卡（那会让用户等一个永远不会来的东西）。
   * 所以占位只在 `pageKind === 'play'` 时出现，见 `buildQualityView`。
   */
  pageStateKind: PageStateOutcome['kind'];
  /**
   * 面板**手里那份**取流数据（`null` = 本页没有 / 没拿到）。
   *
   * ## 为什么要留在模型里（阶段 3 加）
   *
   * 诊断浮层要调 `collectFacts({ pageView })`。那个参数区分三态：
   * `undefined` = "你去查标签页"、`null` = "本页就是没有"、对象 = "用这份"。
   *
   * 面板**必须传** `null` 或对象，**绝不能传 `undefined`** ——
   * 后者会让 `collectFacts` 用 `chrome.tabs.query` 找到**别的**视频标签页，
   * 于是诊断页显示另一页的数据（或"打开任意视频页后可见"）。
   *
   * 所以模型必须保留原始 view，不能只留 `describeUnlock()` 的产出。
   */
  pageView: PageTracksView | null;
  /**
   * 当前这一集的 BV 号（四态）。2026-11-23，PLAN §2 / §3-B。
   *
   * ## ⚠️ 它是**渲染模型**，不是事实
   *
   * 与 `pageView.bvid`（事实，PLAN §3-D 明确不许把 `BvState` 塞进
   * `PageTracksView`）是两层不同的东西：
   *
   * | | `pageView.bvid` | 本字段 |
   * | --- | --- | --- |
   * | 是什么 | 页面数据里读到的那一集的 BV | "这一页该画什么" |
   * | 谁算 | `pageState`（ISOLATED 侧，事实落盘的一次） | `buildBvState()`（纯函数） |
   * | 能否回答 stale | **不能** —— 它不知道 URL 现在停在哪一集 | 能（比 `pageInfo.epId` 与 `pageKey`） |
   *
   * 面板画 BV 块**只许**用本字段。拿 `pageView.bvid` 直接画会漏掉 stale
   * （PGC 换集后 `pageState` 里可能还是上一集的 BV，而 URL 已经是新集）。
   */
  bv: BvState;
  /**
   * 加载时间轴通道的**原始结局**（不只是速览行要的那几个字段）。
   *
   * ## 为什么模型留原始结局，而不是留 `QualityView.loading` 的产物
   *
   * 二级浮层「本次加载」要画时间轴、图例、切换次数 —— 那些速览行不用，
   * 但浮层要用。若模型里只存一句文案，浮层就得**再取一次数**，
   * 于是"速览行说的"和"浮层说的"来自两次采集（它们会不一致）。
   *
   * 与 `pageView` 留在模型里同一个理由：**同一份数据只取一次**。
   *
   * `undefined` 与 `{kind:'absent'}` 同义（见 `QualityView.loading`）。
   */
  loading?: LoadingOutcome | undefined;
}

// ─────────────────────────── BV 号（四态） ───────────────────────────

/**
 * BV 号的**四态渲染模型**（2026-11-23，PLAN §3-B / §2）。
 *
 * ## 为什么是四态，而不是 `string | null`
 *
 * 与硬约定 22 的三态纪律同构。`null` 会把三种完全不同的情况压成一个值：
 *
 * | 真相 | 该做什么 |
 * | --- | --- |
 * | 还没读到（数据在路上） | **等一下** |
 * | 确定没有（这一页确实没有 BV） | 说「没有」 |
 * | 非播放页（首页 / 直播） | **整块不渲染** |
 *
 * 把它们画成同一个 `—` 是这类界面最常见的一种**谎报**：
 * 用户会以为"这个视频没有 BV 号"，而真相是"还没读到"。
 *
 * ## ⚠️ **不许**加 `source: 'url' | 'ssr' | 'playview'` 字段
 *
 * 初稿有它，架构评审 Q3 否掉了：
 *   - 没有任何 UI 会消费它（`ready` 的三种来源渲染完全相同）
 *   - 留着它会被下一个人拿去做判断依据（"这个值来自 URL，所以不可信"），
 *     于是长出**第二个判据源** —— 而"这个值可不可信"只能由 `kind` 回答
 *
 * 与 `PageTracksView.bvid` 不放 `BvState` 是同一条纪律的两面：
 * **事实**归事实契约，**怎么画**归渲染模型。
 */
export type BvState =
  /** 读到了，且确定是当前这一集的 */
  | { kind: 'ready'; bvid: string }
  /**
   * 播放页，但 BV 还没到 —— **含 PGC 换集后的 stale 窗口**。
   *
   * ⚠️ 这是本类型里最容易写错的一态：stale 时**必须**落在这里，
   * 不许"沿用上一集的值但打个标记"。见 `buildBvState()` 的表格。
   */
  | { kind: 'loading' }
  /** 确定没有（当前实测不存在这种页面，但分支必须留 —— 判据是"确定的空"） */
  | { kind: 'absent' }
  /** 非播放页 → 整块不渲染 */
  | { kind: 'not-play-page' };

/** 合法 BV 串的唯一判据，与 `video-page.ts:173` 的活动页同一条 */
const BV_PATTERN = /^BV[0-9A-Za-z]+$/;

/**
 * 把三份事实算成 BV 号的四态 —— **stale 判据的唯一位置**（PLAN §3-B）。
 *
 * ## 输入里为什么既有 `playInfo` 又有 `pageView`
 *
 * 两者回答的是不同的问题，**不能互相替代**：
 *
 * | 输入 | 来源 | 回答 |
 * | --- | --- | --- |
 * | `playInfo` | `parsePlayPage(location.href)`，**调用方每次取数现算** | URL 现在说是哪一集 |
 * | `pageView.pageKey` | `pageState`（ISOLATED 侧内存） | 我手里这份数据是哪一集的 |
 * | `pageView.bvid` | `pageState`（只有 PGC 页会填） | 那一集的 BV |
 *
 * ## 判据表（逐条对应 PLAN §3-B 的操作数 A / B）
 *
 * | 输入 | 输出 |
 * | --- | --- |
 * | `pageKind !== 'play'` 或 `playInfo === null` | `not-play-page` |
 * | `playInfo.kind === 'video'` | `ready`，bvid = `playInfo.bvid`（URL 现派生） |
 * | `playInfo.kind === 'festival'` | 同上 |
 * | `playInfo.kind === 'pgc'` 且 `epId !== null`，`pageKey !== 'ep:'+epId` | **`loading`（stale）** |
 * | 同上但相等 → 看 `pageView.bvid` | 合成串 → `ready`；`''` → `absent`；`undefined` → `loading` |
 * | `playInfo.kind === 'pgc'` 且 `epId === null`（`ss` 形态）→ 直接看 `pageView.bvid` | 同上 |
 *
 * ## ⚠️ 三条必须写清的注释
 *
 * ### ① `ss` 形态的 `ready` 依据是"此刻尚未发生换集"，**不是**"epId 相等"
 *
 * `ss` 页 URL 里没有 epId（`/bangumi/play/ss28747`），所以上面的比对**没有操作数**。
 * 但那时**根本还没发生换集** —— 首屏 `arc.bvid` 必然就是当前集，`ready` 天然成立。
 * 这不是"漏判 stale"：一旦用户点了选集，实测 URL **立刻**变成 `/bangumi/play/ep…`
 * （EVIDENCE §A-3-b ③），下一个取数周期操作数就回来了。
 * **不为 `ss` 单独做退化分支。**
 *
 * ### ② `ss` 首屏的 bvid **不许按 URL 缓存**
 *
 * 实测同一个 `ss28747` 两次打开给出**不同的 BV**（`BV17BaA6dERY` → `BV1DxYP62EF3`，
 * 页面按续播进度自动选集，EVIDENCE §A-3-b ②）。所以任何"URL → bvid"的缓存
 * 都是错的 —— 这里**每次**现读 `pageView.bvid`，不落任何缓存、不做记忆。
 *
 * ### ③ 三条禁令（PLAN §3-A）
 *
 * - **禁止**读 `pageView.pageKey` 当 BV：UGC 换片后它是**旧值**
 *   （`pageKey` 只在 `report()` 与 playview / ep-identity 两处写，SPA 换片不重跑 `report()`）
 * - **禁止**复用 `main-world.js:1069-1080` 的 `festivalCurrentBvid()`：
 *   它的 query 分支**没有全串校验**，垃圾串会原样返回
 * - **禁止**跨类型 fallback：那会把"没读到"掩盖成"读到一个错的"
 *
 * @param pageKind  `parsePlayPage(location.href)` 是否为 null（调用方算，本文件不读 URL）
 * @param playInfo  `parsePlayPage(location.href)` 的返回值 —— **每次取数现算的那一份**
 * @param pageView  `pageState.view()`（`null` = 本页没有 / 没拿到）
 */
export function buildBvState(input: {
  pageKind: PanelPageKind;
  playInfo: PlayPageInfo | null;
  pageView: PageTracksView | null;
}): BvState {
  const { pageKind, playInfo, pageView } = input;

  /**
   * ⚠️ 两个条件都要：`pageKind === 'play'` 来自入口的既有判据（它决定画质区画不画），
   * `playInfo !== null` 是本函数**自己**要用的操作数。
   * 只看其中一个的话，`pageKind === 'play'` + `playInfo === null` 会往下走到
   * `switch` 的 `default`，那是个不存在的状态 —— 与其猜，不如按"非播放页"处理。
   */
  if (pageKind !== 'play' || playInfo === null) return { kind: 'not-play-page' };

  /**
   * 普通视频页：BV 在路径里，**现派生**。
   *
   * 不读 `pageView`，也不读 `pageView.pageKey` —— 后者的理由是 ③ 里那条：
   * `report()` 一生只跑两次，UGC 换片后 `pageKey` 是**上一片**的。
   * 而 `playInfo` 是本次取数时从 `location.href` 解析的，永远对得上当前 URL。
   */
  if (playInfo.kind === 'video') return { kind: 'ready', bvid: playInfo.bvid };

  /**
   * 活动页：`parseFestivalPage()` 已经做过 `^BV[0-9A-Za-z]+$` 全串校验
   * （`video-page.ts:173`），所以这里的值可以直接用，不必再判一次。
   */
  if (playInfo.kind === 'festival') return { kind: 'ready', bvid: playInfo.bvid };

  /**
   * PGC：URL 里只有 `ep…`/`ss…`，BV 只可能来自 `pageView.bvid`。
   *
   * `epId !== null` 时才判 stale —— `ss` 形态没有操作数（注释 ①）。
   */
  if (playInfo.epId !== null && pageView !== null) {
    const expectedKey = `ep:${playInfo.epId}`;
    if (pageView.pageKey !== expectedKey) return { kind: 'loading' };
  }

  /**
   * 到这里只剩两种可能：`ep` 形态且 key 相等，或 `ss` 首屏（没有操作数）。
   * 两种都"此刻没有发生换集"，直接看 bvid 的三态。
   */
  const bvid = pageView?.bvid;

  /** 读到合法串 → 真值 */
  if (typeof bvid === 'string' && BV_PATTERN.test(bvid)) return { kind: 'ready', bvid };

  /**
   * ⚠️ **`''` 与 `undefined` 在这里必须分开**（硬约定 22）。
   *
   * `''` = 读到了、确定为空 → `absent`；
   * `undefined` = 还没读到 → `loading`。
   *
   * 合并成 `if (!bvid) return {kind:'absent'}` 是本函数最可能的写法，
   * 而它会让每个刚打开的番剧页**先闪一下**「这个页面没有 BV 号」再变成真值 ——
   * 正是 `loggedIn` 那个 bug 的形状。
   *
   * 非法串（比如被伪造进来的垃圾）也落 `loading`：那是"本侧没拿到可信值"，
   * 不是"这一页确定没有"。边界校验已经把它挡在 `pageState` 之外，
   * 走到这里说明有人绕过了边界 —— 宁可显示读取中，也不要显示一个假的"没有"。
   */
  if (bvid === '') return { kind: 'absent' };
  return { kind: 'loading' };
}

// ─────────────────────────── 纯函数 ───────────────────────────

/** 组装画质 Tab */
export function buildQualityView(input: {
  /** `describePopup()` 的产物；`null` = 拿不到 `proxy/status` */
  view: {
    pill: string;
    tone: 'neutral' | 'good' | 'warn' | 'bad';
    line?: string;
    /** 见 `QualityView.lineInline` */
    lineInline?: boolean;
  } | null;
  /** `describeUnlock()` 的结果 */
  unlock: UnlockSummary | null;
  proxyEnabled: boolean | null;
  pageKind: PanelPageKind;
  /** 取流通道的结局，见 `PanelModel.pageStateKind` */
  pageStateKind: PageStateOutcome['kind'];
  /** 加载时间轴通道的结局，见 `QualityView.loading`。缺省 = `absent` */
  loading?: LoadingOutcome | undefined;
  /** BV 号的四态。缺省 = `not-play-page`（与 `QualityView.bv` 同一条先例） */
  bv?: BvState | undefined;
}): QualityView {
  const { view, unlock, proxyEnabled, pageKind, pageStateKind } = input;

  /**
   * ⚠️ 缺省补成**明确值**，不留 `undefined`。
   *
   * 生产路径（`loadPanelModel`）总会给真值；补这一句是为了让
   * "调用方没给"与"本页没有"落到同一个语义上，而不是让下游各自 `?? null`
   * 猜一遍（那种分散的兜底正是 `logsMeta` 崩溃那件事的形状）。
   */
  const loading: LoadingOutcome = input.loading ?? { kind: 'absent' };

  /**
   * ## 非播放页：连解锁卡都不给
   *
   * 非播放页没有取流数据，画一张"等待取流…"的卡等于让用户一直等一个不会来的东西。
   * 这是「不许编数据」在面板上的落地。
   */
  if (pageKind !== 'play') {
    return {
      pill: view?.pill ?? '未知',
      tone: view?.tone ?? 'neutral',
      line: view?.line ?? null,
      lineInline: view?.lineInline === true,
      unlock: null,
      proxyEnabled,
      pageKind,
      /**
       * 非播放页**一刀切成 `absent`**，即使调用方传了别的值。
       *
       * 与上面 `unlock: null` 同一条纪律：这一页没有"加载"这回事，
       * 画一行"线路"只会让用户去猜它是从哪来的。判据收在这里，
       * 渲染层就不用再判一次页面类型（两处判据必然漂移）。
       */
      loading: { kind: 'absent' },
      /**
       * BV 同一条纪律：非播放页**一刀切成 `not-play-page`**，
       * 即使调用方传了 `ready` 也覆盖 —— 非播放页没有"当前这一集"这回事。
       */
      bv: { kind: 'not-play-page' },
    };
  }

  /**
   * ## 播放页 + 通道在但没数据 → 显示「等待取流…」
   *
   * `describeUnlock()` 只在**拿到 view** 时才返回「等待取流…」（`playback` 为 null 那条分支）。
   * 但 `pageView` 整体为 null（通道断了）时它直接返回 null，于是 UI 上什么都不画 ——
   * 而"等着"和"断了"看起来一样，这正是本轮真机排查卡住的地方。
   *
   * 所以这里补一个**如实的占位**：`not-ready` = 内容脚本在、数据还没到 → 说"等待"。
   * 其余非 ok 结局（`no-content-script` / `timeout`）**不摆占位**：
   * 那是"通道不通"，摆一个"等待中"等于骗用户继续等。
   *
   * ⚠️ 占位的标题/锚点都取自 `describeUnlock` 已有的语义，**不新造文案**。
   *
   * ## ⚠️ 2026-11-27（ADR 0046）：这个占位**只在通道断了时**出现
   *
   * `unlock === null` 现在只有一种成因（`view === null`）。总开关关着已经
   * **不再**产出 `null` —— 那时 `describeUnlock()` 返回「未接管」，
   * 它自己就会画出卡片，于是根本走不到这里。
   *
   * **不要**在这里补一条"开关关着就不摆占位"的判据：那等于把
   * `describeUnlock()` 的判据复制到第二个地方（ADR 0046 §五 明令禁止）。
   */
  const unlockForPage =
    unlock ??
    (pageStateKind === 'not-ready'
      ? {
          // 与 describeUnlock 的 `!playback` 分支同一句话（02-ui-spec §2.3 的标题表之一）
          title: '等待取流…',
          badges: [],
          anchor: '主账号基线未知',
          improved: false,
        }
      : null);

  return {
    pill: view?.pill ?? '未知',
    tone: view?.tone ?? 'neutral',
    line: view?.line ?? null,
    lineInline: view?.lineInline === true,
    unlock: unlockForPage,
    proxyEnabled,
    pageKind,
    loading,
    bv: input.bv ?? { kind: 'not-play-page' },
  };
}

/**
 * `AccountSummary`（消息形状，**嵌套**）→ `PopupAccount`（UI 形状，**扁平**）。
 *
 * ## 为什么必须显式映射（2026-11-10 真机假警报）
 *
 * 两种形状**不同**：
 *
 * | 字段 | `AccountSummary` | `PopupAccount` |
 * | --- | --- | --- |
 * | 昵称 | `profile.uname` | `uname` |
 * | mid | `profile.mid` | `mid` |
 * | 头像 | `profile.avatarUrl` | （未用） |
 * | 会员档 | `vipLabel` | `vipLabel` |
 * | 到期 | `expireAt` | `expireAt` |
 * | **健康** | **`health.healthy`** | **`healthy`** |
 * | **校验时刻** | **`health.checkedAt`** | **`checkedAt`** |
 * | **异常原因** | **`health.reason`** | **`reason`** |
 *
 * 原来面板用 `as` 把前者断言成后者（**编译器不校验 `as` 的字段**），
 * 于是 `healthy` 是 `undefined` → 假警报「凭据异常」。
 *
 * ⚠️ 这段映射 popup 里原本就有（`popup/main.tsx` 的 `refresh()`），
 * popup 瘦身后那段被删了，面板重写时漏掉 —— 现在是**唯一一份**，别在别处再抄。
 *
 * ⚠️ 字段用了可选链：真实应答里 `health` 一定在，但**测试与老版本 background**
 * 可能缺。缺了就当"未知"（`healthy: false` 都不给，让 `describeHealth` 走未知分支），
 * **不要默认 `true`** —— 那会把"读不到"谎报成"健康"。
 */
export function toPopupAccount(s: AccountSummary | null | undefined): PopupAccount | null {
  if (!s) return null;
  return {
    uname: s.profile?.uname ?? '',
    mid: s.profile?.mid ?? 0,
    vipLabel: s.vipLabel,
    expireAt: s.expireAt ?? null,
    /**
     * ⚠️ 这里**不能**写 `?? true` 或 `?? false`：
     * - `?? true` → 读不到时报"健康"，是谎报
     * - `?? false` → 读不到时报"异常"，正是本次要修的假警报
     *
     * 缺字段时**原样传 `undefined`**，让 `describeHealth` 的严格判据走"未知"分支。
     * 类型上 `AccountHealth.healthy` 是必填，所以正常路径不会是 `undefined`;
     * 这一句防的是"老版本 background / 测试造的数据"。
     */
    healthy: s.health?.healthy as boolean,
    checkedAt: s.health?.checkedAt ?? 0,
    reason: s.health?.reason ?? null,
  };
}

/**
 * 把 `proxy/status` / `account/summary` / `stats/recent` 三条应答拼成 `PopupSnapshot`。
 *
 * ## 为什么复用 `PopupSnapshot` 而不是新定义一个模型
 *
 * `describePopup()` 吃的是 `PopupSnapshot`，而它的判据（尤其是"凭据失效 vs 探测不确定"
 * 那一组边界）有真机踩出来的注释。**在面板里重写一份判据 = 把那些 bug 重犯一遍。**
 *
 * 所以面板只负责"取三条消息 → 拼成同一个形状 → 交给同一个函数"。
 *
 * @param replies 三条应答，任一失败传 `null`
 * @param pageKind 当前页类型
 */
export function buildPopupSnapshot(input: {
  proxy: { enabled: boolean; hasCredential: boolean; ruleCount: number } | null;
  account: { configured: boolean; account: PopupAccount | null } | null;
  buckets: StatBucket[];
  pageKind: PanelPageKind;
  /**
   * 用户选的取流身份（2026-11-11，步骤 6 段 1）。
   *
   * ⚠️ **必须透传**：`page` 身份下 `hasCredential` 恒为 `false`，
   * 而 `configured` / 「未配置」/「凭据失效」全靠它才能正确判断。
   * 缺省 `undefined` 时走既有判据（与 `lastActivateReason` 同一纪律）。
   */
  streamingIdentity?: StreamingIdentity | null;
}): PopupSnapshot | null {
  const { proxy, account, buckets, pageKind, streamingIdentity } = input;

  // `proxy/status` 都拿不到：`describePopup()` 没法判，如实返回 null
  if (!proxy) return null;

  return {
    proxy,
    /**
     * ## `configured` 的唯一判据在 `isStreamingReady()`
     *
     * 这里**不再自己写 `a || b`**。旧写法 `(account?.configured ?? false) || proxy.hasCredential`
     * 只认 vault 密文，于是「取流身份 = 浏览器登录态」这种**完全可用**的配置
     * 会被判成未配置。
     *
     * `account?.configured` 仍保留为兜底来源：它来自 background 的权威回答，
     * 且 `account.handler.ts` 那边**也已经**改用了同一个 `isStreamingReady()`。
     * 两者取或不会引入分歧 —— 因为底层判据只有一个。
     */
    configured:
      (account?.configured ?? false) ||
      isStreamingReady(streamingIdentity ?? DEFAULT_STREAMING_IDENTITY, proxy.hasCredential),
    account: account?.account ?? null,
    buckets,
    page: pageKind === 'play' ? { kind: 'play' } : { kind: 'other' },
    ...(streamingIdentity != null ? { streamingIdentity } : {}),
  };
}

/**
 * 把"取到的原始材料"组装成面板模型 —— **唯一的组装入口**。
 *
 * 判据全部委托给既有纯函数（`describePopup` / `describeUnlock`），
 * 本函数只做拼装，**不自己发明任何新判断**。
 */
export function buildPanelModel(input: {
  snapshot: PopupSnapshot | null;
  pageView: PageTracksView | null;
  primary: PrimaryCard;
  clean: CleanPreferences | null;
  pageKind: PanelPageKind;
  /**
   * `parsePlayPage(location.href)` 的结果 —— **调用方每次取数现算的那一份**。
   *
   * ## ⚠️ 为什么必须由调用方传，本文件不许自己读 `location.href`
   *
   * 本文件顶部已经声明"面板自己不判 URL，那样会在 `check-page-gate` 里多出一份
   * 手写判据"。而 BV 的 stale 判据**需要** URL 里的 epId（与 `pageKey` 比）。
   * 所以这个矛盾只能这样解：**由入口解析、以参数传进来**。
   *
   * ## ⚠️ 传 `null` 不是错误
   *
   * `null` = 非播放页，或调用方没解析出来。两种都落到 `not-play-page`
   * （`buildBvState` 的表格第一行）—— 那时整块不渲染，比猜一个 BV 好。
   */
  playInfo: PlayPageInfo | null;
  /** `account/summary` 的应答是否拿到了（区分"没配置"与"没读到"） */
  accountKnown: boolean;
  /** 取流通道的结局（区分"等数据"与"通道断了"） */
  pageStateKind: PageStateOutcome['kind'];
  /** 加载时间轴通道的结局，见 `PanelModel.loading`。缺省 = `absent` */
  loading?: LoadingOutcome | undefined;
  /**
   * 用户选的取流身份 —— 与 `loadPanelModel` / `buildPopupSnapshot` **同一份输入**
   * （2026-11-28，画质卡判据要用）。
   *
   * ⚠️ **不许在这里再读一次存储**：唯一真相源是 `streaming/status` 消息，
   * 由 `panel.ts` 传进来。缺省 `undefined` 当作"读不到" → 画质卡落「状态未知」。
   */
  streamingIdentity?: StreamingIdentity | null;
}): PanelModel {
  const { snapshot, pageView, primary, clean, pageKind, accountKnown, pageStateKind } = input;
  const { playInfo } = input;

  const loading: LoadingOutcome = input.loading ?? { kind: 'absent' };

  const view = snapshot ? describePopup(snapshot) : null;

  /**
   * ⚠️ `describeUnlock()` 的第二个参数是**三态**（`true` / `false` / `null`），
   * 缺省 `true`。判据全部在 `summary-view.ts` 那一处（ADR 0046），本文件只透传。
   *
   * ## 这里曾经传 `snapshot?.proxy.enabled !== false`（2026-11-27 修）
   *
   * `!== false` 把 `proxyEnabled === null`（状态读不到）**当成了"已接管"** ——
   * 于是一个读不到状态的快照会画出「已解锁 / 等待取流…」这种**能力声明**，
   * 而那时到底有没有在代理根本不知道。这是一条**谎报源**，不只是不精确：
   * 用户看到的"已解锁"可能是"其实没接管"。
   *
   * 现在原样透传三态：`snapshot ? snapshot.proxy.enabled : null`。
   * `snapshot === null`（连 `proxy/status` 都没拿到）也落 `null` → 「状态未知」。
   *
   * 详版理由见 `summary-view.ts` 的 `describeUnlock()` 与 ADR 0046。
   */
  /**
   * ## 画质卡的第二个参数：从「用户开关」改成「**实际是否在替换取流**」（2026-11-28）
   *
   * ### 旧口径为什么会说谎
   *
   * 原来传的是 `snapshot ? snapshot.proxy.enabled : null` —— 那是**用户的意图**
   * （开关开着没有），不是**事实**（有没有真的在换请求）。
   *
   * 真机现场（`pluma-log-20261128-173756.json`，guest 态）：
   *
   * ```
   * OK | 播放代理总开关 = 已开启（0 条路径规则）   ← 开关是开的
   * NG | 取流账号凭据 = 未配置                     ← 但没有号可用
   * ·  | 对比结论 = 无提升（画质相同）
   * ```
   *
   * 于是 `describeUnlock()` 走 `true` 分支：拿 SSR 基线跟"页面自己那次取流"比，
   * 两侧相同 → 画质卡写「**无提升（源限制）**」。
   * 而扩展**一个字节都没换** —— 这句话把"我们没干活"说成了"视频源就到这儿了"。
   *
   * ### 现在的判据（三态，输入是"实际是否替换"）
   *
   * | 情况 | `proxyActive` | 画质卡 |
   * | --- | --- | --- |
   * | 快照读不到（`snapshot === null`） | `null` | 「状态未知」 |
   * | 身份读不到 | `null` | 「状态未知」 |
   * | `page` 身份（本就不需要代理） | `false` | 「未接管」（正确：没替换） |
   * | 开关开 **且** 有凭据 | `true` | 走原来的对比逻辑（可能说「无提升」/「已解锁」） |
   * | 其余（开关关 / 没凭据） | `false` | 「未接管」+ 本页档位 |
   *
   * ⚠️ 判据本身仍然只在 `summary-view.ts` 一处，本文件只负责**把事实算对**。
   */
  const identity = input.streamingIdentity ?? null;
  const proxyActive: boolean | null =
    snapshot === null
      ? null
      : identity === null
        ? null
        : identity === 'page'
          ? false
          : snapshot.proxy.enabled && snapshot.proxy.hasCredential;

  const unlock = describeUnlock(pageView, proxyActive);

  /**
   * BV 四态。**只在这一处调用** `buildBvState()` —— 判据集中在那个纯函数里，
   * 这里只做"把三份输入递过去"。
   */
  const bv = buildBvState({ pageKind, playInfo, pageView });

  const quality = buildQualityView({
    view,
    unlock,
    proxyEnabled: snapshot ? snapshot.proxy.enabled : null,
    pageKind,
    pageStateKind,
    loading,
    /**
     * BV 四态从外面递进来。
     *
     * ⚠️ **不在 `buildQualityView` 内部调 `buildBvState`** —— 那会让那个只认识
     * `PanelPageKind` 粗粒度类型的函数突然要认识 `PlayPageInfo` / `PageTracksView`
     * 两个形状，职责边界变宽。判据仍然只在 `buildBvState` 一处。
     */
    bv,
  });

  return {
    quality,
    clean,
    account: {
      /**
       * ⚠️ **必须过 `withLivePrimaryUser()`**（2026-11-16，真机 bug）。
       *
       * 调用方传进来的 `primary` 只来自**缓存**（`entrypoints/content-panel.content.ts`
       * 的 `readPrimary()`，实时值刻意传 `null` 以免重复发消息）。而
       * `account/remove` 会 `clearPrimaryProfile()` —— 于是退出取流账号之后，
       * 缓存空了，这张卡永远停在「读取中…」，**只有刷新整个页面**（缓存的
       * 唯一写入时机）才会恢复。
       *
       * 而本函数手上其实一直有实时数据（`pageView.primary.user`，来自
       * `page/summary:get`），之前只把它喂给画质卡，A 卡没用 —— 原注释写的
       * "实时覆盖由 panel-data 自己拼"在代码里并不存在。
       */
      primary: withLivePrimaryUser(
        primary,
        pageKind === 'play' ? (pageView?.primary.user ?? null) : null,
      ),
      playback: snapshot?.account ?? null,
      unknown: snapshot === null || !accountKnown,
      hasCredential: snapshot?.proxy.hasCredential ?? false,
      needsLogin: view?.needsLogin ?? false,
      proxyEnabled: snapshot ? snapshot.proxy.enabled : null,
    },
    pageKind,
    pageStateKind,
    pageView,
    /** ⚠️ 必须原样透传（面板画 BV 块只读它，不读 `pageView.bvid`） */
    bv,
    loading,
  };
}

// ─────────────────────────── 净化开关的读—改—写 ───────────────────────────

/**
 * **一次只改一个布尔项，其余原样带回**。
 *
 * ## ⚠️ 为什么不能直接 `{...options, [key]: next}` 就写回去
 *
 * `writeCleanOptionFlags()` 是**整块覆盖**（见 `ui-prefs-store.ts` 的注释），
 * 它收到什么就写什么。所以"改一个键"这个动作天然要求调用方**先拿到完整集合**。
 *
 * 本函数把那条纪律变成代码形状：**输入完整 options，输出完整 options，差恰好一个键**。
 * 调用方拿不到 `options` 时根本调不了它（类型上要求非 null），
 * 于是"某处只写了一个键"在类型层就写不出来。
 *
 * ## 为什么 `adDebug` 需要特殊提示
 *
 * `adDebug` 与 `adEnabled` 是**两个独立布尔**，但 `resolveAdRenderMode()` 让
 * 调试模式优先于隐藏：`adEnabled=true` + `adDebug=true` 的结果是**不隐藏**。
 * 用户看到"删除广告"开着却没效果，会以为功能坏了。
 *
 * 所以这里只**推导**一个提示，不改写值 —— 改写值会让"我明明开了调试"变成"我的勾没了"。
 *
 * @returns 新集合（**不含** hideCategories —— 那是另一份写入，见 `writeCleanHideCategories`）
 */
export function patchCleanOption<K extends keyof CleanOptions>(
  current: CleanOptions,
  key: K,
  next: CleanOptions[K],
): CleanOptions {
  return { ...current, [key]: next };
}

/**
 * 开 `adDebug` 时，告诉 UI 一句"现在不会隐藏广告"。
 *
 * `null` = 不需要提示。判据与 `resolveAdRenderMode()` 一致（调试优先于隐藏），
 * 但这里**只产出文案**，不改任何值 —— 见 `patchCleanOption` 的注释。
 */
export function describeAdDebugCaveat(options: CleanOptions): string | null {
  if (!options.adEnabled || !options.adDebug) return null;
  return '调试模式开着：广告不会被隐藏，只会用红框标出。';
}

/**
 * **切换一个分类**（多选集合）。
 *
 * 与布尔项同一个纪律：输入完整集合、输出完整集合。分类**必须**保持去重 ——
 * 重复项会让 `buildHomeCleanCss()` 生成重复规则（无害但脏）。
 */
export function toggleHideCategory(current: readonly string[], cat: string, on: boolean): string[] {
  const set = new Set(current);
  if (on) set.add(cat);
  else set.delete(cat);
  return [...set];
}

// ─────────────────────────── 取数（有副作用，靠注入 fake chrome 单测） ───────────────────────────

/**
 * 取当前页取流数据时的四种结局。
 *
 * ## 为什么要把它们分开（2026-11-10 真机修正后新增）
 *
 * 原来的实现对 `page/summary:get` 只做 `.catch(() => null)` ——
 * 于是**三种完全不同的情况被归并成同一个 `null`**：
 *
 * | 真实情况 | 归并后 | 该做什么 |
 * | --- | --- | --- |
 * | 没有 `content.ts`（首页 / 直播页，或扩展刚重载页面是旧的） | `null` | 什么都不做（非播放页本来就没有） |
 * | `content.ts` 在但还没报到（`page/summary:none`） | `null` | **稍后重取** |
 * | 通道用错了（用 `runtime` 而不是 `tabs`） | `null` | **这是 bug** |
 *
 * 第三行就是真机抓到的那个 bug —— 它和前两种混在一起，所以
 * **UI 看不出来、单测也验不出来**，藏了两轮才被真机冒烟发现。
 *
 * 现在分开发：`kind` 至少让"为什么是 null"可辨，`fetchPageState` 的返回值可以断言。
 * UI 目前仍然只消费 `view`（三种 null 的表现都是"不渲染卡"），
 * 但**测试与将来排查**能分清。
 */
export type PageStateOutcome =
  | { kind: 'ok'; view: PageTracksView }
  /** 同页没有 `content.ts` 应答（非播放页 / 页面比扩展旧） */
  | { kind: 'no-content-script' }
  /** `content.ts` 在，但 `pageState.view()` 还是 null（还没报到） */
  | { kind: 'not-ready' }
  /** 等超时了 —— **无法区分**"没人在听"与"在听但很慢" */
  | { kind: 'timeout' };

/**
 * 通过 `window.postMessage` 问**同页的 `content.ts`** 要当前页取流数据。
 *
 * ## 为什么必须走 postMessage（2026-11-10 真机，两轮修正后的最终结论）
 *
 * `content.ts` 与 `content-panel.content.ts` 是同一个标签页里的**两个 content script**，
 * 共享同一个 `window`。两条 chrome 通道都不通，各有明确原因：
 *
 * | 通道 | 为什么不行 |
 * | --- | --- |
 * | `chrome.runtime.sendMessage` | 从 content script 发出时只到 background / popup / options，**到不了同页 content script** |
 * | `chrome.tabs.sendMessage` | MDN：发送方必须是 **privileged script**（background / popup / options）。**content script 不是 privileged**，发不出去 |
 *
 * 两者都表现为"拿不到应答"，于是画质 Tab 只有胶囊、没有解锁卡 ——
 * 而同期 snapshot 桥能拿到完整数据。**数据在，只是问不到。**
 *
 * 项目里 `page-state-client.ts` 用 `tabs.sendMessage` 是对的，因为**它跑在 popup/options 里**
 * （privileged）。面板跑在 content script 里，条件不同，不能照抄。
 *
 * ## 为什么必须带超时
 *
 * `postMessage` 是**单向广播**：没有"对方不存在"的概念，发包本身永不失败。
 * 所以没有超时就会永远挂住。超时归到 `timeout` 而不是 `no-content-script` ——
 * 因为我们**确实分不清**"没人在听"和"在听但慢"。
 *
 * ## 为什么不会被自己收到
 *
 * 本项目里只有 `content.ts` 监听 `page-summary`（`entrypoints/content.ts`），
 * 面板**不监听**它，所以不会自己回自己。
 * 若将来面板要监听，必须用 `reply` 里回带的一次性 id 去重，否则会自激。
 *
 * ## 安全边界
 *
 * 只读、不含凭据、无写操作 —— 完整说明写在接收侧
 * （`entrypoints/content.ts` 那个 `page-summary` 分支的注释里，**改之前先读**）。
 *
 * @param timeoutMs 等待上限。默认 2000ms：面板是交互界面，超过 2 秒用户已经在怀疑"没反应"了。
 */
export function fetchPageStateViaPage(timeoutMs = 2000): Promise<PageStateOutcome> {
  return new Promise<PageStateOutcome>((resolve) => {
    let settled = false;

    const finish = (out: PageStateOutcome): void => {
      if (settled) return;
      settled = true;
      window.removeEventListener('message', onMessage);
      window.clearTimeout(timer);
      void diag('panel/page-state', `kind=${out.kind}`).catch(() => {});
      resolve(out);
    };

    const onMessage = (ev: MessageEvent): void => {
      const d = ev.data as { __ns?: string; type?: string; view?: unknown } | null;
      if (!d || d.__ns !== PAGE_NS || d.type !== 'page-summary-reply') return;

      /**
       * ⚠️ 只认形状正确的 view。`null` 也认（= "我在，但还没数据" → `not-ready`），
       * 因为那是 `content.ts` 明确表达"content 在、数据没有"的唯一方式，
       * 与"没人应答（超时）"是不同的结局。
       */
      const v = d.view as PageTracksView | null | undefined;
      if (v && typeof v === 'object' && typeof v.pageKey === 'string') {
        finish({ kind: 'ok', view: v });
        return;
      }
      finish({ kind: 'not-ready' });
    };

    const timer = window.setTimeout(() => {
      finish({ kind: 'timeout' });
    }, timeoutMs);

    window.addEventListener('message', onMessage);
    window.postMessage({ __ns: PAGE_NS, type: 'page-summary' }, '*');
  });
}

/**
 * 跨 world 通信的命名空间，**必须与 `entrypoints/content.ts` 的 `NS` 一致**。
 *
 * 那边是 `const NS = '__PLUMA__'`（模块内私有），这里是第二个副本 ——
 * 两处漂移会让整条桥静默失效（发出去没人认，或者认了不同名）。
 * `entrypoints/content.ts` 里那条注释互相指向对方，改一处必须改另一处。
 */
const PAGE_NS = '__PLUMA__';

/**
 * 加载快照桥：问同页的 `content.ts` 要 `LoadingSnapshotLite`（T5）。
 *
 * ## 为什么这是**第二条**桥，而不是给 `page-summary` 加个字段
 *
 * 两条数据来自不同的采集器、回答不同的问题，而且**失败方式不同**：
 * 取流数据失败 → 解锁卡不渲染（用户看不出差别）；加载快照失败 →
 * 必须显示「读取失败」（那是本轮唯一要暴露的信号）。
 *
 * 混进同一条应答里，就得让"哪个字段缺了算哪一半失败"变成一个需要解释的判据 ——
 * 而 `diagnosticsPane` 的 `logsMeta` 那件事已经证明：**两件事共用一个 is-ok 字段，
 * 最后一定有人读错**。分开发，各自有各自的结局。
 *
 * ## 三种结局（见 `LoadingOutcome`），且**必须能辨**
 *
 * - `ok`：应答形状正确
 * - `unanswered`：等到超时，或者应答形状不对（老版本 content script）
 *
 * `absent` **不在这里产生** —— 那是"本页没有这条通道"，由 `fetchLoadingSnapshot()`
 * 先按 `pageKind` 判掉。非播放页上 `content.ts` 根本没注入（它的 `matches` 只有
 * 视频页与番剧页），硬问一次等于白等 2 秒再把"本页没有"谎报成"读取失败"。
 *
 * ## 为什么形状不对算 `unanswered` 而不是第三种结局
 *
 * 对用户是**同一件事**：面板拿不到数据，处置都是"刷新页面后重试"（扩展刚更新过时，
 * 页面里跑的还是旧版 content script）。多一个结局只会让 UI 多一条说不出区别的分支。
 *
 * ## 安全边界
 *
 * 与 `page-summary` 那条相同：**只读**、不含任何 URL / query / 凭据
 * （快照里只有 hostname，见 `loading-trace.ts` 文件头第 1 条）。
 * 页面脚本伪造 `loading-snapshot` 的最坏效果是让扩展多做一次只读的内存拷贝。
 *
 * @param timeoutMs 等待上限，默认 2000ms（与 `fetchPageStateViaPage` 同口径：
 *   面板是交互界面，超过 2 秒用户已经在怀疑"没反应"了）
 */
export function fetchLoadingSnapshotViaPage(timeoutMs = 2000): Promise<LoadingOutcome> {
  /** 快照的形状从 `LoadingOutcome` 自己推导 —— 不必再 import 采集器的类型 */
  type SnapshotOf = Extract<LoadingOutcome, { kind: 'ok' }>['snapshot'];

  return new Promise<LoadingOutcome>((resolve) => {
    let settled = false;

    const finish = (out: LoadingOutcome): void => {
      if (settled) return;
      settled = true;
      window.removeEventListener('message', onMessage);
      window.clearTimeout(timer);
      void diag('panel/loading-snapshot', `kind=${out.kind}`).catch(() => {});
      resolve(out);
    };

    const onMessage = (ev: MessageEvent): void => {
      const d = ev.data as { __ns?: string; type?: string; snapshot?: unknown } | null;
      if (!d || d.__ns !== PAGE_NS || d.type !== 'loading-snapshot-reply') return;

      const s = d.snapshot as SnapshotOf | null | undefined;
      /**
       * ⚠️ 认 `present` / `events` / `hosts` 三个字段判"形状对不对"：
       * - `present` 是布尔（区分空快照与垃圾对象）
       * - `events` 必须是数组（时间轴是这条桥的主体，缺了就没法画）
       * - `hosts` 必须是数组（2026-11-20 补：`describeSnapshotLine()` 直接
       *   `snapshot.hosts.filter(...)`，缺了会在**渲染**里抛 TypeError）
       *
       * 前两个字段不够。第三条是这次发现的真缺口：只认前两个时，一条
       * `{ present: true, events: [] }`（没有 `hosts`）能过校验、被判成 `ok`，
       * 然后在 `qualityTab()` → `buildLoadingQuick()` → `describeSnapshotLine()`
       * 里抛 `Cannot read properties of undefined (reading 'filter')` —— 而那个
       * 异常发生在一段没有 `await` 的渲染调用栈里，用户看到的是**面板整块消失**，
       * 不会看到任何"读取失败"的提示。
       *
       * 判据放在**这里**而不是各个消费方：这条桥是唯一的不信任输入边界
       * （`window.postMessage` 的来源是页面上下文，页面脚本可以伪造应答）。
       * 在边界上验一次，下游就可以信任类型 —— 各处再补 `.filter` 兜底反而会把
       * "形状不对"这件事分散成 N 个不一致的默认值。
       */
      if (
        s &&
        typeof s === 'object' &&
        typeof s.present === 'boolean' &&
        Array.isArray(s.events) &&
        Array.isArray(s.hosts)
      ) {
        finish({ kind: 'ok', snapshot: s });
        return;
      }
      finish({ kind: 'unanswered' });
    };

    const timer = window.setTimeout(() => {
      finish({ kind: 'unanswered' });
    }, timeoutMs);

    window.addEventListener('message', onMessage);
    window.postMessage({ __ns: PAGE_NS, type: 'loading-snapshot' }, '*');
  });
}

/**
 * 订阅「加载观测已经换了」的推送（2026-11-20）。
 *
 * ## 为什么需要它（真机实测的空白）
 *
 * 面板开着累计 900.4 秒、**0 次取数**；换集本身一条取数都不产生 ——
 * 只有用户手点 ⟳ 或「收起→再展开」才会重取。于是换集后用户把鼠标快速移到
 * 侧边条（谁会在那种时候去点 ⟳），时间轴停在旧数据上。
 *
 * ## 这是推送，不是轮询
 *
 * `entrypoints/content.ts` 在三处 `resetLoadingTrace()` 之后各发一条
 * `{ __ns, type: 'loading-changed' }`。没有定时器参与 —— 项目硬纪律：
 * 不许常驻定时器（曾因此挂后台白屏）。
 *
 * ## 消息里**没有任何数据**（安全边界）
 *
 * 与 `fetchLoadingSnapshotViaPage()` 那条桥同一条纪律：通知里只有一个类型名，
 * 快照仍由本模块发 `loading-snapshot` 去取（应答侧只读内存、不含凭据）。
 * 页面脚本伪造这条通知的最坏效果 = 让面板多做一次**只读**查询。
 *
 * ## ⚠️ 必须返回取消函数
 *
 * 面板会被卸载（用户关开关 / 扩展 reload / 导航走）。`window` 上的监听器
 * 不跟着 DOM 走 —— 不摘的话每次重挂都多叠一层，长期累积。
 *
 * @param cb 收到推送时调（调用方自己做 in-flight 去重，见 `panel.ts` 的 `refreshLoading`）
 * @returns 取消订阅函数（**幂等**，重复调用无害）
 */
export function onLoadingChanged(cb: () => void): () => void {
  const onMessage = (ev: MessageEvent): void => {
    const d = ev.data as { __ns?: string; type?: string } | null;
    if (!d || d.__ns !== PAGE_NS || d.type !== 'loading-changed') return;
    cb();
  };

  window.addEventListener('message', onMessage);
  return () => {
    window.removeEventListener('message', onMessage);
  };
}

/**
 * 取当前页的加载快照，**先判页面类型**。
 *
 * 非播放页直接 `absent`：那里没有 `content.ts`，问也问不到（见
 * `fetchLoadingSnapshotViaPage` 的注释）。这一句就是"没有数据"与"没人应答"
 * 的分界线 —— 前者是事实，后者是故障。
 *
 * @param input.pageKind 入口用 `parsePlayPage()` 算好的页面类型
 * @param input.timeoutMs 透传给桥，默认 2000ms
 */
export function fetchLoadingSnapshot(input: {
  pageKind: PanelPageKind;
  /** ⚠️ `exactOptionalPropertyTypes`：不许显式传 `undefined` */
  timeoutMs?: number;
}): Promise<LoadingOutcome> {
  if (input.pageKind !== 'play') return Promise.resolve({ kind: 'absent' });
  return fetchLoadingSnapshotViaPage(input.timeoutMs ?? 2000);
}

/**
 * 从 background 与同页 content script 取数。
 *
 * ## 四条消息，**全部复用现有类型**（没有新增）
 *
 * | 消息 | 通道 | 谁答 | 拿到时 |
 * | --- | --- | --- | --- |
 * | `proxy/status` | `runtime` | background | 总开关 / 凭据 / 规则数 |
 * | `account/summary` | `runtime` | background | 播放账号摘要 |
 * | `stats/recent` | `runtime` | background | 成功率统计 |
 * | `page/summary:get` | **`tabs`** | **同页的 `content.ts`** | 当前页取流数据 |
 *
 * ⚠️ 前三条与第四条**通道不同**，这是本文件最容易再写错的地方。
 * 规则见文件头那张表：`runtime` 到不了同页 content script。
 *
 * ## 为什么每条都单独 `.catch(() => null)`
 *
 * 面板是**常驻页面的 UI**，任何一条消息失败（SW 冷启动、扩展刚重载）
 * 都不该让整个面板报错消失。缺哪条就降级哪一块：
 *
 * | 缺哪条 | 面板表现 |
 * | --- | --- |
 * | `proxy/status` | 总开关禁用 + 画质区显示「未知」（`snapshot` 为 null） |
 * | `account/summary` | 账号卡降级，但**不谎报"未配置"**（`accountKnown: false`） |
 * | `stats/recent` | 没有统计，不影响任何判据（样本不足时 `describePopup` 不下降级结论） |
 * | `page/summary:get` | 非播放页 / 超时 → 画质卡不渲染（播放页会在 `not-ready` 时摆占位） |
 *
 * ⚠️ 四条**并行**发：串行会让面板慢四倍，而用户点开面板只想看一眼。
 */
export async function fetchPanelReplies(): Promise<{
  proxy: { enabled: boolean; hasCredential: boolean; ruleCount: number } | null;
  account: { configured: boolean; account: PopupAccount | null } | null;
  buckets: StatBucket[];
  pageState: PageStateOutcome;
}> {
  const [proxyRes, acctRes, statsRes, pageState] = await Promise.all([
    chrome.runtime.sendMessage({ type: 'proxy/status' }).catch(() => null),
    chrome.runtime.sendMessage({ type: 'account/summary' }).catch(() => null),
    chrome.runtime.sendMessage({ type: 'stats/recent' }).catch(() => null),
    // ⚠️ `window.postMessage`，**不是** `runtime` / `tabs` —— 见 `fetchPageStateViaPage`
    fetchPageStateViaPage(),
  ]);

  const p = proxyRes as {
    type?: string;
    enabled?: boolean;
    hasCredential?: boolean;
    ruleCount?: number;
  } | null;
  const a = acctRes as {
    type?: string;
    configured?: boolean;
    /**
     * ⚠️ **`AccountSummary`，不是 `PopupAccount`**（2026-11-10 真机假警报的根因）
     *
     * 这里原本写的是 `account?: PopupAccount | null`，而 `account/summary` 实际返回
     * 的是 `AccountSummary` —— 两者**形状不同**：
     *
     * | 字段 | `AccountSummary` | `PopupAccount` |
     * | --- | --- | --- |
     * | 昵称 | `profile.uname` | `uname` |
     * | mid | `profile.mid` | `mid` |
     * | 健康状态 | **`health.healthy`** | **`healthy`** |
     * | 到期 | `expireAt` | `expireAt` |
     *
     * 因为这是 `as` 断言（**编译器不校验字段**），错配在编译期完全看不出来。
     * 真机后果：`account.healthy` 是 `undefined` → 假警报「凭据异常」。
     *
     * 所以这里必须声明成真实形状，并显式映射（见 `toPopupAccount()`）。
     */
    account?: AccountSummary | null;
  } | null;
  const s = statsRes as { type?: string; buckets?: StatBucket[] } | null;

  return {
    proxy:
      p?.type === 'proxy/status:ok'
        ? {
            enabled: p.enabled === true,
            hasCredential: p.hasCredential === true,
            ruleCount: typeof p.ruleCount === 'number' ? p.ruleCount : 0,
          }
        : null,
    account:
      a?.type === 'account/summary:ok'
        ? { configured: a.configured === true, account: toPopupAccount(a.account) }
        : null,
    buckets: s?.type === 'stats/recent:ok' && Array.isArray(s.buckets) ? s.buckets : [],
    pageState,
  };
}

/**
 * 面板的**完整取数流程**：消息 + storage，一次拿齐。
 *
 * ## `pageView` 由本函数自己拿，不由调用方传
 *
 * 面板自己用 `tabs.sendMessage` 定向问同页的 `content.ts`（见 `fetchPageState`）。
 * 入口**不需要**先算好一份 pageView 再传进来 ——
 * 那样反而会诱使入口去 import `content.ts` 的东西（跨实例，拿不到）。
 *
 * @param pageKind 当前页类型（由入口用 `parsePlayPage()` 算好传入 ——
 *   面板自己不判 URL，那样会在 `check-page-gate` 里多出一份手写判据）
 * @param primary 主账号卡片原料（由入口用 `resolvePrimaryCard()` 算好）
 */
export async function loadPanelModel(input: {
  pageKind: PanelPageKind;
  /**
   * `parsePlayPage(location.href)` 的结果 —— 2026-11-23（PLAN §3-F 的修正）。
   *
   * ## ⚠️ 必须**每次取数重新解析**，不许缓存
   *
   * `entrypoints/content-panel.content.ts` 曾在 `main()` 里算一次
   * `const pageKind = detectPageKind();`，`loadOnce()` 闭包捕获它 ——
   * 从 PGC 点相关推荐跳到 UGC（或反之）后，面板仍把当前页当成原来那类，
   * BV 块会拿**上一类页面**的判据渲染，可能显示一个完全无关的 BV。
   *
   * 所以这个参数（以及 `playInfo`）都由调用方在**每次取数时**重新算。
   * 传 `null` 不是错误：非播放页就是这个值（→ `not-play-page`）。
   */
  playInfo: PlayPageInfo | null;
  primary: PrimaryCard;
  /**
   * 用户选的取流身份（2026-11-11，Bug B 修复）。
   *
   * ## ⚠️ 不传会导致「画质 Tab 说假话」
   *
   * 这个参数**曾经不存在**，于是 `buildPopupSnapshot()` 收到的
   * `streamingIdentity` 恒为 `undefined` → `describePopup()` 里那条
   * `if (snap.streamingIdentity === 'page')` 的短路**永远不触发** →
   * `page` 模式一路落到「已接管」。
   *
   * 而「已接管」的语义是"**我替你换了 Cookie**"，`page` 模式下**什么都没换**
   * （同一界面里「取流身份与页面身份相同，无对比基线」自己都说了）。
   * 那是**界面陈述错误事实**，与本轮修过的 `rewriteGate`、`same-account` 同类。
   *
   * ## 为什么走参数而不是面板自己读
   *
   * 唯一真相源是 `streaming/status` 消息（background 侧），面板是纯 DOM 层。
   * 见 `panel.ts` 的 `PanelActions.streamingIdentity` 注释。
   *
   * 缺省 `undefined` = 调用方没给 → 走既有判据（与 `lastActivateReason` 同一纪律）。
   */
  streamingIdentity?: StreamingIdentity | null;
  /**
   * 已持有的加载快照（ADR 0073）：给了就**不再**向页面桥发 `loading-snapshot`（避免 2s 超时等待）。
   * 只用于开关切换后的后台刷新（`refreshModel({ reuseLoading: true })`）；
   * 首次加载 / 重新打开面板仍走 `fetchLoadingSnapshot()` 取最新。
   */
  loading?: LoadingOutcome | undefined;
}): Promise<PanelModel> {
  const { pageKind, playInfo, primary, streamingIdentity } = input;

  const [replies, rawClean, loading] = await Promise.all([
    fetchPanelReplies(),
    readRawCleanOptions(),
    /**
     * ## 加载快照**并行**取，且不塞进 `fetchPanelReplies()`
     *
     * 并行：两条 postMessage 各等各的，串行会把播放页的首屏拖到 4 秒。
     *
     * 不塞进 `fetchPanelReplies()`：那条函数的契约是"三条 background 消息 +
     * 一条取流通道"，`panel-page-channel.test.ts` 直接断言它的运行时消息集合。
     * 加载快照是**另一条桥**（另一份数据、另一个失败语义），
     * 混进去等于让一个返回值同时承担两种结局。
     */
    input.loading !== undefined
      ? Promise.resolve(input.loading)
      : fetchLoadingSnapshot({ pageKind }),
  ]);

  const clean = normalizeCleanPreferences(rawClean);
  const snapshot = buildPopupSnapshot({
    proxy: replies.proxy,
    account: replies.account,
    buckets: replies.buckets,
    pageKind,
    // ⚠️ 必须透传：少了这一行，`page` 模式下画质 Tab 会说「已接管」（假话）
    ...(streamingIdentity !== undefined ? { streamingIdentity } : {}),
  });

  return buildPanelModel({
    snapshot,
    /**
     * 四种 `PageStateOutcome` 里只有 `ok` 有数据。
     * 但**结局本身要传下去**：`not-ready`（等数据）与 `no-content-script`（通道断）
     * 在播放页的表现**必须不同**，否则用户和排查者都分不清该不该等 —— 见 `pageStateKind`。
     */
    pageView: replies.pageState.kind === 'ok' ? replies.pageState.view : null,
    pageStateKind: replies.pageState.kind,
    primary,
    clean,
    pageKind,
    /**
     * ⚠️ **原样透传**，不在这里重算：本函数拿不到 `location.href` 的解析权
     * （见 `loadPanelModel` 顶部注释与 `buildBvState` 的参数说明）。
     */
    playInfo,
    accountKnown: replies.account !== null,
    /** ⚠️ 结局**原样**传下去（`unanswered` 与 `absent` 表现必须不同） */
    loading,
    /**
     * 画质卡的「实际是否在替换」判据要用身份（2026-11-28）。
     * **原样透传上面那一份**，不在这里再读一次。
     */
    ...(streamingIdentity !== undefined ? { streamingIdentity } : {}),
  });
}

// ── 自动更新（2026-11-16）──

/**
 * 读更新状态。
 *
 * 返回 `null` 表示**没读到**（后台没醒 / 消息失败），调用方要显示"读不到"，
 * **不许**落回"已是最新"——那是谎报。
 */
export async function readUpdateStatus(): Promise<UpdateStatusView | null> {
  const reply = (await chrome.runtime.sendMessage({ type: 'update/status' }).catch(() => null)) as {
    type?: string;
    status?: UpdateStatusView;
  } | null;
  if (reply?.type === 'update/status:ok') return reply.status ?? null;

  /**
   * 消息失败时的本地兜底（ADR 0077）。
   *
   * 更新状态本来就落在 `chrome.storage.local`（`pluma:update-state`），content script
   * 可以直接读；`update/status` 只是把它包了一层。SW 冷启动 / 刚重载扩展时，
   * 面板挂载那一刻发出的唯一一次 `sendMessage` 可能失败，旧实现会把这次瞬时失败
   * 固化成"本会话不再读取" → 顶栏 Pluma 按钮与悬浮胶囊的更新圆点永远不亮。
   *
   * 读 storage 不依赖 SW 唤醒；归一化与 `phase` 判据仍走 `core/update/state` 的唯一实现。
   * 上下文失效 / 无 storage 权限 / 测试桩缺字段 → 仍返回 null（fail-closed，不编状态）。
   */
  try {
    const storage = globalThis.chrome?.storage?.local;
    if (!storage) return null;
    const bag = await storage.get(UPDATE_STATE_KEY);
    return toStatusView(normalizeUpdateState(bag?.[UPDATE_STATE_KEY]), currentVersion());
  } catch {
    return null;
  }
}

export interface UpdateCheckReply {
  status: UpdateStatusView | null;
  outcome: UpdateCheckOutcome | null;
  reason: string | null;
}

/** 手动检查一次（用户点按钮）。`manual: true` 无视间隔闸门，但受 60s 冷却限制。 */
export async function requestUpdateCheck(): Promise<UpdateCheckReply> {
  const reply = (await chrome.runtime
    .sendMessage({ type: 'update/check', manual: true })
    .catch(() => null)) as {
    type?: string;
    status?: UpdateStatusView;
    outcome?: UpdateCheckOutcome;
    reason?: string | null;
  } | null;
  if (reply?.type !== 'update/check:ok') {
    return { status: null, outcome: 'failed', reason: '后台没有应答' };
  }
  return {
    status: reply.status ?? null,
    outcome: reply.outcome ?? 'failed',
    reason: reply.reason ?? null,
  };
}

/** 拨「自动检查」开关。 */
export async function writeUpdateAuto(enabled: boolean): Promise<UpdateStatusView | null> {
  const reply = (await chrome.runtime
    .sendMessage({ type: 'update/auto', enabled })
    .catch(() => null)) as { type?: string; status?: UpdateStatusView } | null;
  return reply?.type === 'update/auto:ok' ? (reply.status ?? null) : null;
}

/**
 * 把「当前这一版」标记为已读 —— 用户打开「关于」Tab 时调（2026-11-17）。
 *
 * 返回新的状态视图；`null` = **没读到 / 没成功**。
 *
 * ## `null` 时的语义是"当作没发生"，不是"出错"
 *
 * 调用方（`panel.ts`）拿到 `null` 必须**静默保留红点**：
 * dismiss 只是"别再提示我"，它失败不该把整个 Tab 切成错误态 ——
 * 版本行、检查按钮都还得能用。这与 `requestUpdateCheck` 的
 * `{ status: null, outcome: 'failed', reason: … }` 那种"把失败说出来"不同：
 * 那里用户主动点了按钮在等一个答案，这里他什么都没点。
 */
export async function requestUpdateDismiss(): Promise<UpdateStatusView | null> {
  const reply = (await chrome.runtime
    .sendMessage({ type: 'update/dismiss' })
    .catch(() => null)) as {
    type?: string;
    status?: UpdateStatusView;
  } | null;
  return reply?.type === 'update/dismiss:ok' ? (reply.status ?? null) : null;
}

/** 打开更新窗口（小窗，由 background 创建）。 */
export async function openUpdateWindow(): Promise<boolean> {
  const reply = (await chrome.runtime.sendMessage({ type: 'update/open' }).catch(() => null)) as {
    type?: string;
    opened?: boolean;
  } | null;
  return reply?.type === 'update/open:ok' && reply.opened === true;
}
