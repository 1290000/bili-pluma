/**
 * 页内侧栏面板入口 —— **第 4 个 content 入口**（ADR 0033 决定二）。
 *
 * ## 为什么必须新开一个入口，不能复用现有的三个
 *
 * 三个现有入口的 `matches` 都被 `scripts/check-page-gate.mjs` 锁死了，
 * **没有一个同时覆盖 `www` / `live` / `search` / `space` 四域**：
 *
 *   - `content.ts` —— 规则 2 强制它只能 `video` + `bangumi/play`
 *   - `content-home.content.ts` —— 只 `www`，不含直播域
 *   - `content-live.content.ts` —— 规则 2c 反向断言**禁止**它含播放页模式
 *
 * 面板要在"任何 B站 页面"都能唤起（首页 / 视频 / 直播 / 搜索 / UP 主空间），所以只能新开。
 *
 * ⚠️ 搜索必须**单独登记一个域**：B站搜索页最终落在独立子域
 * `search.bilibili.com/all`（不是 `www.bilibili.com/search`），Chrome 按文档注入，
 * 不写这个域就没有 content script、没有 `#pluma-panel-host`，贴边条静默消失。
 * `host_permissions` 里的 `*://*.bilibili.com/*` 只管 fetch/cookie，不管注入。
 *
 * ⚠️ `space` 同理（2026-11-28，ADR 0048）：UP 主主页 / 动态 / 投稿 / 合集全在
 * `space.bilibili.com`，漏了它这四类页面的贴边条就整块不见，而且不会有任何报错。
 *
 * ## ⚠️ 文件名必须带 `.content.`
 *
 * WXT 靠文件名判定入口类型（`PATH_GLOB_TO_TYPE_MAP`：`*.content.[jt]s` →
 * `content-script`）。叫 `content-panel.ts` 时它会**正常构建出一个 js 文件，
 * 但不进 manifest 的 `content_scripts`** —— 面板永远不会注入，且**构建不报任何错**。
 * 2026-10-31 实测踩过（记录在 `check-page-gate.mjs` 的 `NON_PLAY_PAGE_ENTRIES` 注释里）。
 *
 * ## 边界：本入口只负责"画壳"，不做取流
 *
 * 它**不碰** `parsePlayPage()`、不发消息、不读 cookie、不碰播放器节点。
 * 取流由 `content.ts` 负责。两者互不调用、各自独立失效 ——
 * 与 `content-home.content.ts` 的边界划分同一个原则（ADR 0031）。
 *
 * ## 为什么改为 `document_start`（ADR 0068）
 *
 * 原先是 `document_idle`，但视频详情页资源重（播放器 / 推荐流），`window.load` 才触发 idle，
 * 导致顶栏的 Pluma 按钮比其它按钮晚几百毫秒～数秒才出现（其它按钮由 `document_start` 的
 * `content-home` 渲染，仅 `.pt-pluma` 等 `PANEL_READY_ATTR`，而该属性是本入口挂好后才写的）。
 * 面板宿主挂在 `document.body ?? document.documentElement`（`host.ts` 已兜底），
 * 全程只操作 Shadow DOM，不依赖 `body`、不参与首屏布局；提前到 `document_start` 后与
 * `content-home` 同步启动，并把启动期的 9 次 storage 读并行成一次，Pluma 按钮与其它按钮同帧出现。
 */

import { ensurePanelHost, removePanelHost } from '@/src/content/panel/host';
import { mountSidebar, PANEL_CSS } from '@/src/content/panel/sidebar';
import {
  PANEL_CLOSED_EVENT,
  PANEL_INLINE_ENTRY_ATTR,
  PANEL_OPEN_ATTR,
  PANEL_READY_ATTR,
  PANEL_TOGGLE_EVENT,
  PANEL_UPDATE_ATTR,
  TOPBAR_HOST_ID,
} from '@shared/constants/panel-bridge';
import {
  mountPanelBody,
  NOTICE_LOAD_FAILED,
  NOTICE_LOGOUT_REFRESH_FAILED,
  type PanelController,
} from '@/src/content/panel/panel';
import { loadPanelModel } from '@/src/content/panel/panel-data';
import { createOpenCycler, type LoadResult } from '@/src/content/panel/open-cycler';
import {
  ALREADY_ASKED_TEXT,
  describeLoginOutcome,
  REPEAT_GUARD_MS,
  type LoginOpenReply,
} from '@/src/content/panel/login-outcome';
import {
  startLoginPolling,
  type AccountSnapshot,
  type LoginPoller,
} from '@/src/content/panel/login-poller';
import { resolvePrimaryCard } from '@shared/utils/primary-card';
import { AMBILIGHT_DIFFUSION_DEFAULT, type AmbilightDiffusion } from '@shared/types/ambilight';
import {
  HOME_BEAUTIFY_DEFAULTS,
  normalizeHomeBeautifySettings,
  type HomeBeautifySettings,
} from '@shared/types/home-beautify';
import type { StreamingIdentity } from '@shared/constants/streaming-identity';
import { isVaultChange } from '@shared/constants/storage-keys';
import { parsePlayPage } from '@shared/utils/video-page';
import { readPrimaryProfile } from '@platform/storage/primary-profile-store';
import { UPDATE_STATE_KEY } from '@platform/update/state-store';
import { currentVersion } from '@platform/update/version';
/**
 * `storage.onChanged` 拿到的是**归一化之前**的原始值，要变成面板认识的
 * `UpdateStatusView` 必须走 `toStatusView` —— 那是唯一实现（`phase` 判据在
 * `resolvePhase` 里，重写一份必然漂移）。
 *
 * ⚠️ 这两个都在 **core**（`@core/update/state`），不在 background 的 handler 里：
 * 本文件是 **content script**，不许依赖 background 的代码（AGENTS.md §5.1 的
 * `entrypoints → background` 是给 SW 入口用的）。2026-11-17 之前这里 import 过
 * `@/src/background/handlers/update.handler`，属于那笔债，已清。
 */
import { normalizeUpdateState, toStatusView } from '@core/update/state';
import {
  AMBILIGHT_DIFFUSION_KEY,
  AMBILIGHT_ENABLED_KEY,
  HOME_BEAUTIFY_ENABLED_KEY,
  HOME_BEAUTIFY_SETTINGS_KEY,
  PANEL_ENTRY_ENABLED_KEY,
  readPanelBootPrefs,
  writeAmbilightDiffusion,
  writeAmbilightEnabled,
  writeCommentIpEnabled,
  writeCommentTreeEnabled,
  writeHomeBeautifyEnabled,
  writeHomeBeautifySettings,
  writeLiveAutoQualityEnabled,
  writeLiveShortcutsEnabled,
  writePanelFloatPos,
} from '@platform/storage/ui-prefs-store';
/**
 * 孤儿态自愈提示（task-33）。
 *
 * ⚠️ 这条路径**必须不依赖 `controller`** —— 孤儿态下它最容易是 null，
 * 而旧代码写的是 `if (controller) controller.showNotice(...)`（等于静默）。
 * 详见 `src/content/panel/orphan-hint.ts` 文件头。
 */
import {
  isOrphanError,
  isOrphanHintShown,
  showOrphanHint,
  startOrphanWatch,
} from '@/src/content/panel/orphan-hint';
// tokens.css 的**原始文本**，注入 shadow root 用。
// ⚠️ 不能用 <link>：CSS 变量不穿透 shadow 边界，必须把规则塞进 shadow 内部
import tokensCss from '@/src/design/tokens.css?raw';
// B-lite（ADR 0056）：`--mui-*` 令牌（面板颜色已改引它；host 侧 `scopeKitTokensForShadow` 重写 `:root` → `:host`）
import muiTokensCss from '@/src/ui-kit/tokens.css?raw';

/**
 * 当前页是不是受支持的播放页。
 *
 * ⚠️ **必须走 `parsePlayPage()`**，不许在本文件写 `/video/` 正则 ——
 * 那正是 `check-page-gate.mjs` 规则 1/3 在防的事
 * （2026-10-28 番剧页就是被一份手写正则判成「未生效」的）。
 *
 * 这里**只调用**、不 import 常量，因此不违反"路径字面量不许越界"。
 *
 * ## ⚠️ 2026-11-23（PLAN §3-F）：这个函数**被删掉了**，判据留在 `loadOnce()` 里
 *
 * 原来它是一个模块级函数，`main()` 调一次、`loadOnce()` 闭包复用结果。
 * 那处缓存是一处真实缺陷（SPA 换页后判的仍是旧页面，BV 块会显示一个
 * 完全无关的 BV）。现在 `loadOnce()` 每次取数**现调 `parsePlayPage()`**。
 *
 * **不要把它加回来** —— 名字看起来无害，但它一旦存在就会有人"顺手复用它"，
 * 于是缓存重新长出来。判据现在有且只有一个落点。
 */

/**
 * 读主账号卡片原料。
 *
 * 播放页的实时昵称来自 `page/summary:get`（`PageTracksView.primary.user`）；
 * 非播放页读缓存显示档案（ADR 0025）。
 *
 * ⚠️ 判据（该不该读缓存、`unknown` 怎么渲染）在 `resolvePrimaryCard()`
 * 那个纯函数里，**本文件只负责"真去读"** —— 与 `popup/main.tsx` 同一个切法。
 */
async function readPrimary(
  pageKind: 'play' | 'other',
): Promise<ReturnType<typeof resolvePrimaryCard>> {
  const cached = await readPrimaryProfile().catch(() => null);
  const cache = cached ? { uname: cached.uname, level: cached.level } : null;

  /**
   * 面板这一侧拿不到"实时主账号"：`PageTracksView.primary.user` 要等
   * `page/summary:get` 的应答，而那条消息已经由 `loadPanelModel()` 在内部发过一次。
   * 为避免重复发消息，这里**只用缓存**，播放页的实时覆盖在模型重取时由
   * `panel-data` 自己拼（见 `buildPanelModel` 的 primary 参数）。
   *
   * 所以 `livePrimary` 传 `null` —— `resolvePrimaryCard` 会在播放页退到缓存兜底
   * （`loggedIn` 记 `unknown` → 显示「读取中…」而不是编一个"未登录"）。
   */
  return resolvePrimaryCard({ kind: pageKind === 'play' ? 'play' : 'other', primary: null }, cache);
}

/**
 * 活跃探活的心跳间隔 —— **已于 task-35 删除**。
 *
 * 曾有 `const PANEL_ALIVE_PROBE_MS = 20_000` 配一个 `setInterval`。撤掉的理由：
 * 没有 `document.hidden` 判断 ⇒ 每个后台 B 站标签页永久每 20s 唤醒 SW；
 * 且清理它的 `ctx.onInvalidated` 从不触发 ⇒ 心跳没有回收点。
 * 现在改成**动作驱动**（启动一次 / 点击 / `visibilitychange`），见 `main()`。
 *
 * ⚠️ 不要因为"探活不频繁了"就把这个常量加回来 —— 加了就等于恢复常驻轮询。
 */

export default defineContentScript({
  /**
   * ⚠️ 字面量，不能引用共享常量：WXT 生成 manifest 时对入口文件做**静态分析**，
   * 取不到跨文件常量的值（换成常量会让 manifest 里 `matches` 变空 = 扩展不注入）。
   *
   * **五个域**都要，而且**一个播放页模式都不许出现**：
   * 一旦含 `video/*` 或 `bangumi/play/*`，`check-page-gate.mjs` 规则 2c 的反向断言
   * 会把它判成"又一个播放页入口"（那个入口的规矩是「改 `content.ts`」，
   * 不是新开一个）。所以这里只写五个具体域：`www` / `live` / `search` / `space` / `t`。
   *
   * ⚠️ `space` 不能省（2026-11-28，ADR 0048）：UP 主主页 / 动态 / 投稿 / 合集
   * 全在 `space.bilibili.com` 这个**独立子域**，缺它 → 贴边条整块不出现。
   *
   * ⚠️ `t` 不能省（2026-12-25，ADR 0062）：动态首页在 `t.bilibili.com`，顶栏 Pluma 按钮
   * 通过 DOM 桥（`pluma:panel-toggle`）开合面板 —— 缺它 → 顶栏按钮点了没反应（构建不报错）。
   */
  matches: [
    '*://www.bilibili.com/*',
    '*://live.bilibili.com/*',
    '*://search.bilibili.com/*',
    '*://space.bilibili.com/*',
    '*://t.bilibili.com/*',
    '*://message.bilibili.com/*',
  ],

  /** 与 content-home 同帧启动，避免顶栏 Pluma 按钮滞后（见文件头 ADR 0068） */
  runAt: 'document_start',

  async main(ctx): Promise<void> {
    /** 用户是否允许显示悬浮入口（popup 唯一的开关，ADR 0033 决定三） */
    let enabled = true;
    /** 已经挂上的侧栏句柄；`null` 表示当前没挂 */
    let sidebar: ReturnType<typeof mountSidebar> | null = null;
    /** 顶栏 ↔ 面板 DOM 桥的清理函数（ADR 0061）：摘监听 + 清 documentElement 属性 */
    let panelBridgeCleanup: (() => void) | null = null;
    /** 面板编排层句柄（Tab / 返回栈 / 写入） */
    let controller: PanelController | null = null;
    /**
     * 扫码后的**一次性轮询**句柄；`null` = 没在轮询。
     *
     * ⚠️ **必须在面板收起 / 销毁时 `stop()`** —— 否则用户关掉面板后
     * 还会每 3 秒发一次 `account/summary`，白白唤醒 background。
     */
    let poller: LoginPoller | null = null;

    /**
     * ## 面板侧「刚点过扫码登录」的记忆（2026-11-15，task-44 缺陷 2）
     *
     * 存**上一次 `ok:true / reason:'assumed'` 的时间戳**；`null` = 没点过或已过期。
     *
     * ### 为什么需要它
     *
     * 真机实测（task-44 卡）：两次点击 ⇒ `windows.create` 跑两次 ⇒
     * 屏幕上多出**两个** 420×600 的二维码窗叠在一起（`windowsAfter` 4 → 6）。
     * 用户付了代价，只得到一次"我更确认了"。
     *
     * background 侧本来有 `probeExistingLoginWindow()` 想拦住第二次，
     * 但它靠**跨分区心跳**，而 split 模式下实测 `probe/heartbeat` **永远是 `none`**
     * —— 那条路在本机不存在。所以第二次点击必然又开一个窗口。
     *
     * 面板这一侧**知道一件事**：用户在这个 tab 刚点过。这就够拦第二次了。
     * 不需要知道窗口在不在（知道的话就轮到 background 了）。
     *
     * ### 为什么放这里（而不是 storage / 模块级 / 面板 controller）
     *
     * - **`main(ctx)` 闭包变量** ⇒ 天然「按 tab」：每个标签页各有一份 content script 实例。
     * - **内存级** ⇒ 页面刷新 / 扩展重载自动归零。这正是想要的：
     *   刷新页面 = 用户明确表示"我要重来"，此时**不该**继续拦他。
     * - **不写 storage**（卡里的硬约束）⇒ 不引入新的持久化面、不需要清理、
     *   不会跨标签页串味、也不会在扩展更新后留下一条过期的"刚点过"。
     * - 放在 `main()` 里而不是模块顶层：模块顶层在**同一页面**内也是单例，
     *   但 `main()` 更明确地表达"跟随这个页面实例"，和外层 `poller` 同一生命周期。
     *
     * 没有 `ctx.onInvalidated` 清理：闭包随页面卸载一起消失，
     * 清理是**不需要**的（不是"忘了写"，见 `probeAlive()` 上方同样的声明）。
     */
    /**
     * ## ⚠️ 临时债（**将来要整段删掉**，不是既有约定）—— 2026-11-15，task-47
     *
     * 这个变量现在**任何地方都不会被赋值**（赋值那一行已被删除，原因见
     * `openLogin()` 里那句 `⚠️ 这里**曾经**给「面板侧重复点击记忆」计时`）。
     * 于是 `shouldSkipRepeatOpen()` 恒 `false`，"发消息之前靠时间拦下第二次点击"
     * 这套推断**彻底作废**：窗口是否还开着已交给 background 的存活探测（pong）裁决。
     *
     * ### 本轮为什么留着（而不是现在就删）
     *
     * 删它要连带删掉 `lastAssumedAt` / `shouldSkipRepeatOpen` /
     * `ALREADY_ASKED_TEXT` / `REPEAT_GUARD_MS` **四样**，以及
     * `tests/unit/content/panel/assumed-repeat-guard.test.ts` 里
     * 约 200 行探针（`shouldSkipBody()` 直接从源码切片，删函数就删测试）。
     * 而当前时点是"修复已过真机验证、即将终验交付"—— **终验前不动**，
     * 避免把一次纯清理变成一轮新回归。
     *
     * ### 将来怎么处理（清理边界，照做即可）
     *
     * **整段删除**这四样 + 对应的探针组：
     * `lastAssumedAt`、`shouldSkipRepeatOpen`（本文件）、
     * `ALREADY_ASKED_TEXT`、`REPEAT_GUARD_MS`（`login-outcome.ts`），
     * 以及本文件里 `if (shouldSkipRepeatOpen()) { … }` 整块与其 import。
     * 那时这条 `eslint-disable` 也随之消失。
     *
     * **绝不要**反过来"修复"它（把赋值加回去）：接活 = 用户关窗后 2 分钟内
     * 点不出窗口 = 那个「点了没反应」原样复发（而且这次是我们主动拦的）。
     * 行为守卫：`assumed-repeat-guard.test.ts` 的
     * 「连续两次点击必须都发到 background」—— 谁接活，那条必红。
     *
     * ⚠️ lint 说明：`prefer-const` 会要求改成 `const`，但改成 `const` 后
     * `lastAssumedAt !== null` 会被 TS 收窄、下一句 `Date.now() - lastAssumedAt`
     * 直接报类型错。所以**临时**保留 `let` 并关掉那一条规则。
     */
    // eslint-disable-next-line prefer-const -- 临时债，见上方两节（为什么留着 / 将来怎么删）
    let lastAssumedAt: number | null = null;

    /**
     * 判断这次点击是否该被拦下（task-44 缺陷 2）。
     *
     * 只在**未过期**时返回 true。判据是**纯时间**，不看 background 的应答
     * —— 这正是它与 `already-open` 的区别：那个要等消息回来且依赖心跳，
     * 这个在**发消息之前**就能下结论。
     */
    const shouldSkipRepeatOpen = (): boolean =>
      lastAssumedAt !== null && Date.now() - lastAssumedAt < REPEAT_GUARD_MS;

    /**
     * ⚠️ **这里曾经有一个 `const pageKind = detectPageKind();`**（2026-11-23 删除）。
     *
     * 它在 `main()` 里只算一次、被 `loadOnce()` 闭包捕获 —— SPA 换页后
     * （PGC ↔ UGC 互相跳转）面板仍按"原来那类页面"渲染，BV 块会显示一个
     * 与本页完全无关的 BV。现在判据在 `loadOnce()` 里**每次取数现算**，
     * 见那个函数开头的注释。
     *
     * **不要加回来**：任何形式的"挂载时算一次、之后复用"都会复现那个缺陷。
     */

    /** 停轮询（幂等）。面板收起 / 销毁 / 重新登录前都要调 */
    const stopPolling = (): void => {
      poller?.stop();
      poller = null;
    };

    /** 读一次当前播放账号的 mid（轮询用） */
    const readAccountMid = async (): Promise<AccountSnapshot> => {
      const res = (await chrome.runtime
        .sendMessage({ type: 'account/summary' })
        .catch(() => null)) as {
        type?: string;
        account?: { profile?: { mid?: number } } | null;
      } | null;
      const mid = res?.type === 'account/summary:ok' ? (res.account?.profile?.mid ?? null) : null;
      return { mid: typeof mid === 'number' ? mid : null };
    };

    /**
     * 打开 login 窗口 —— 走 background 的既有消息，不新增类型。
     *
     * ## ⚠️ 失败必须让用户知道（2026-11-10）
     *
     * 旧实现是 `void sendMessage(...).catch(() => null)` —— **失败完全静默**，
     * 用户点了「扫码登录」什么也没发生，不知道是网络问题还是没开 InPrivate 权限。
     *
     * `login/open` 有明确的失败原因（`reason`），必须转成人话告诉用户。
     *
     * ## 成功后启动一次性轮询（2026-11-10，原 options 有、迁移时漏了）
     *
     * 扫码窗口在**无痕分区**，两个 background 实例不能通信，登录窗口没法
     * "通知"面板登录好了。唯一共享的是 `storage.local`，只能轮询。
     *
     * ⚠️ **先停旧的再开新的** —— 连点两次「重新登录」不能叠加两个轮询。
     */
    const openLogin = async (): Promise<void> => {
      /**
       * ## 同步孤儿守卫（task-39 / task-41-B，必须排在**一切**前面）
       *
       * 判据：`chrome` 本身没了，或者 `chrome.runtime` 没了 / `id` 读不到。
       *
       * ### 为什么必须写 `typeof chrome === 'undefined'`
       *
       * 运行时探针实测（verifier 报回的真机形态）：`chrome` **整体不存在**时
       * `chrome.runtime?.id` 会先抛 `TypeError: Cannot read properties of
       * undefined (reading 'runtime')` —— `?.` 只保护 `runtime` 那一侧，
       * 管不住 `chrome` 本身。守卫在自己那行同步抛，`showOrphanHint()`
       * 永远轮不到 ⇒ 用户看到的就是**"点了完全没反应"**，而这正是本报的缺陷。
       * 所以 `typeof` 判断必须在前，且**不能**写成 `chrome?.runtime?.id`。
       *
       * ### 为什么必须是同步的、而且必须在这里
       *
       * 下面 `controller?.clearNotice()`、`stopPolling()`、`await readAccountMid()`
       * 和 `await sendMessage(...)` 全都在之后。面板半失活（controller 还在、
       * 扩展上下文已换人）时 `sendMessage` 可能是**同步抛**的，`.catch()` 根本不跑。
       * 守卫挂晚了就轮不到它，所以放在**第一行** —— 连 `stopPolling()` 之前。
       *
       * ### 已知边界（不是缺陷，是取舍）
       *
       * 「`chrome` 与 `runtime` 都还在、但 handler 已经换人」这种形态本守卫**不覆盖**。
       * 那需要跨代可观测信号（例如 DOM 上的代次标记），而该机制**没有任何实测证据
       * 证明这个形态真实存在**，误报代价却是给正常用户弹「请刷新」。
       * 本轮裁决：不引入没证据的机制去守没证据的形态（详见 task-41 卡）。
       * 这一形态若真出现，落点在后面的 `.catch`（修 C）。
       */
      const orphan = typeof chrome === 'undefined' || chrome.runtime?.id == null;
      if (orphan) {
        showOrphanHint();
        return;
      }

      // 先停旧的：用户可能是因为上一次没反应才又点的一次
      stopPolling();

      /**
       * ## 点下去的第一时间**先清掉上一条提示**（2026-11-12，裁决 3）
       *
       * 取证 D.2：用户开完 InPrivate 权限回到网页再点这个按钮，底下还挂着
       * **上一次**的红字（「等了 3 分钟还没检测到新账号…」）。新提示确实会替换旧的，
       * 但两条红字长得一样 —— 用户分不清"这次的失败"还是"上次留下的"，
       * 于是以为"权限开了也没用"，只能刷新整页。
       *
       * 清掉之后，**屏幕上出现一条红字就只可能是这一次的失败**。
       *
       * ⚠️ 清的是**上一次**，不是给"这一次"的失败加超时 ——
       * 失败提示照旧常驻（`panel.ts` 的论证成立，裁决 3 明令不许改）。
       * ⚠️ 也**不许**用时间戳/序号区分新旧（那是把内部状态推给用户）。
       *
       * 顺序：先清、再读 mid、再发消息。清必须发生在**任何 await 之前**，
       * 否则用户看到的是"红字还留着，过了几百毫秒才消失"。
       */
      controller?.clearNotice();

      /**
       * ## 缺陷 2：第二次点击**不再发 `login/open`**（2026-11-15，task-44）
       *
       * ### 为什么拦在**这里**（发消息之前）
       *
       * 位置决定代价：拦在 `sendMessage` 之前 ⇒ **background 根本不知道有这次点击**
       * ⇒ 不会有第二次 `windows.create` ⇒ 屏幕上不会多出第二个二维码窗。
       * 拦在后面就等于"开了再关"，那既晚了也有新问题（关哪个？）。
       *
       * 顺序也很重要：**在 `clearNotice()` 之后**。用户看到的行为是
       * 「上一条提示先清空 → 立刻出现这一条」，而不是"旧的还挂着，新的叠上来"。
       *
       * ### 为什么不复用 `already-open`
       *
       * `already-open` 是 background 侧的结论，依赖 `probeExistingLoginWindow()`
       * 读跨分区心跳；真机实测**永远是 `none`**（task-44 卡），那条分支从未命中。
       * 本判据只看**面板自己记得的"我刚点过"**，在发消息之前就能下结论，
       * 不依赖任何跨分区通道 —— 这正是"面板侧能自己做的事"。
       *
       * ### 拦住之后**不**更新 `lastAssumedAt`
       *
       * 让窗口的起点固定在第一下点击。否则用户连点十次就把 2 分钟越推越远，
       * 变成"越点越开不出来"。现在最坏情况是：用户干等 2 分钟自动放行。
       */
      if (shouldSkipRepeatOpen()) {
        /**
         * `shouldPoll: false` 由这里直接表达（不经过 `describeLoginOutcome`）：
         * 我们要的是"好消息 + 不轮询"，但**没有**任何 `login/open` 应答可翻译。
         * 走 `describeLoginOutcome` 会需要一个假的 `already-open` 应答，
         * 那等于把"面板猜的"伪装成"background 说的"—— 两层混淆，不干。
         */
        if (!isOrphanHintShown()) controller?.showNotice(ALREADY_ASKED_TEXT, true);
        if (!isOrphanHintShown() && controller === null) showOrphanHint();
        return;
      }

      /**
       * 记下点之前的 mid —— 轮询靠"mid 变了"判断成功。
       * ⚠️ 在发 `login/open` **之前**读：读得晚可能已经把新号读到了，
       * 那样 `before` 就是新的，轮询会误判成"没变化"。
       *
       * ## 修 A（task-41）：同步抛也必须兜住
       *
       * 原来只写 `.catch(() => ({ mid: null }))` —— 那只管**异步** reject。
       * 上下文失效时 `chrome.runtime.sendMessage` 可能是**同步抛**的，
       * `.catch()` 根本来不及挂上，异常直接冲出 `openLogin`（一个未被捕获的
       * rejected promise ⇒ 用户看到"点了完全没反应"）。所以外面再包一层 try/catch，
       * 两层都归一到 `{ mid: null }` —— `mid` 读不到只影响"能不能判断轮询成功"，
       * 不该让整次点击中止。
       */
      /**
       * 记下点之前的 mid —— 轮询靠"mid 变了"判断成功。
       * ⚠️ 在发 `login/open` **之前**读：读得晚可能已经把新号读到了，
       * 那样 `before` 就是新的，轮询会误判成"没变化"。
       *
       * 不需要额外的 try/catch：`readAccountMid()` 内部自带 `.catch`，
       * 这里再挂一层 `.catch`。产物里它是**内联在 `let` 初始化式里**直接调用的
       * （investigator 拆产物确认），抛不出来（task-41 修 A 已作废）。
       */
      const beforeMid = (await readAccountMid().catch(() => ({ mid: null }))).mid;

      /**
       * ## 发 `login/open`：**任何失败都必须留痕**（task-41 修 C，本轮真正的洞）
       *
       * ### 为什么不能写 `.catch(...)`
       *
       * `chrome.runtime.sendMessage({...})` 是**普通函数调用**。孤儿态下它
       * **同步抛**，而同步抛发生在 `.catch(...)` 被挂上**之前** ——
       * `.catch` 里的 `showOrphanHint()` 一次都不会执行，异常冲出 `openLogin`
       * 变成一个没人处理的 rejected promise（`:590` 的 `void openLogin()` 直接丢掉）
       * ⇒ **零提示 + 零 diag + 零心跳**。
       *
       * 这正是 20:04 那次的指纹：`pluma:build-proof3` 320 次（扩展活着）、
       * `pluma:diag` 0 次、20:04:00 有心跳（+928ms），而 20:04 点击零记录。
       * 消息根本没发到 background，异常在上游就没了。
       *
       * ### 判据：走到 catch = 点了没反应 = 必须告诉用户
       *
       * **不许**再写 `if (isOrphanError(e)) { … } res = null;` 那种
       * "不是孤儿错就静默继续"的写法 —— 对用户来说两者没有区别，
       * 都是"点了一下，什么都没发生"。所以 catch 里**所有路径**都挂提示后返回，
       * 不再往下走 `describeLoginOutcome(null)`（那条路要依赖 `controller`，
       * 而孤儿态下它偏偏最可能是 null，等于又回到静默）。
       */
      let res: LoginOpenReply | null = null;
      try {
        res = (await chrome.runtime.sendMessage({ type: 'login/open' })) as LoginOpenReply | null;
      } catch (e) {
        /**
         * 走到这里 = 消息没发出去。同步抛与异步 reject 都在这里。
         *
         * `e` 只用来写注释级诊断，**不参与判据** —— 判据就是"catch 到了"。
         * `isOrphanError` 仍然引用一下，避免它成为只有别处用的死导入；
         * 同时把真实错误串留在异常上下文里，便于真机排查。
         */
        void isOrphanError(e);
        showOrphanHint();
        return;
      }
      const r = describeLoginOutcome(res);
      /**
       * ## ⚠️ 这里**曾经**给「面板侧重复点击记忆」计时 —— 现在**故意不计**（2026-11-15，task-47）
       *
       * 旧代码是 `if (r.ok && res?.reason === 'assumed') lastAssumedAt = Date.now();`
       *
       * ### 它之前为什么是死代码
       *
       * task-46 把 `assumed` 的口径改成 `opened: false`，而 `describeLoginOutcome()`
       * 对 `opened !== true` 一律返回 `ok: false` ⇒ `r.ok` 恒 false ⇒
       * `lastAssumedAt` **永远不被赋值** ⇒ 下面的 `shouldSkipRepeatOpen()` 恒 false。
       * 也就是说 task-44 的"防连点多开"**其实早已失效**。
       *
       * ### 现在它更不可能生效，而且是**故意的**
       *
       * task-47 把 `assumed` 改回 `ok: true`（正常路径不该报红，见
       * `src/content/panel/login-outcome.ts`）—— 这一改会让上面那个条件**成立**，
       * 于是这套计时器**活过来**。而它一旦活过来，后果是：
       *
       * > 用户关掉扫码窗后 2 分钟内再点「扫码登录」⇒ 面板**根本不发 `login/open`**，
       * > 只显示「刚已经开过一次，别重复点」⇒ **窗口开不出来、用户被拦住**。
       *
       * 那正是**验收标准 1** 要禁止的行为（关窗后 ≤5 秒再点必须能开出新窗口），
       * 也与 `assumed` 新文案里的「还是没有就再点一次」直接矛盾。
       *
       * ### 所以：判定权已经从"面板猜"交给 background 的**存活探测**
       *
       * 窗口是否还开着，现在由 `probeExistingLoginWindow()` 发 ping、页面当场回 pong
       * 来裁决（不受节流影响）；窗口真开着 ⇒ 返回 `already-open` ⇒ **不会多开**。
       * 于是"在发消息之前靠时间猜"这套推断**没有任何存在理由**了。
       *
       * ### ⚠️ 临时债（将来整段删除，见 `lastAssumedAt` 声明处的清理边界）
       *
       * `lastAssumedAt` / `shouldSkipRepeatOpen()` / `ALREADY_ASKED_TEXT` /
       * `REPEAT_GUARD_MS` 现在全部是**死代码**（永不被赋值 ⇒ 永不触发）。
       * **要修的正确方向是整段删掉这套时间推断，绝不是把它接活。**
       * 把它接活 = 让用户在关窗后 2 分钟内点不出窗口 = 用户报的那个
       * 「点了没反应」原样复发（而且这次是我们主动拦的）。
       *
       * 行为守卫：`tests/unit/content/panel/assumed-repeat-guard.test.ts` 的
       * 「连续两次点击必须都发到 background」—— 谁把这件事接活，那条必红。
       */
      /**
       * ⚠️ 孤儿态已经由 `showOrphanHint()` 给了明确提示，
       * 这里不要再叠一条长驻红字（两条提示会互相覆盖、反而更乱）。
       */
      if (!isOrphanHintShown()) controller?.showNotice(r.text, r.ok);
      /**
       * ⚠️ 还有一种形状：`controller` 为 null 且**不是**孤儿态
       * （例如面板刚被开关逻辑卸掉、或 `paint()` 还没建出 body）。
       * 那时 `showNotice` 整句被跳过 —— 用户点了还是没反应。
       * 所以补一条与 controller 无关的兜底：提示接不上就自己挂到 document 上。
       * 这不是孤儿也必须给反馈（任务卡三-B：**绝对不许静默失败**）。
       */
      if (!isOrphanHintShown() && controller === null) showOrphanHint();

      /**
       * ## 跳过轮询看 `shouldPoll`，**不看** `ok`（2026-11-12，task-25）
       *
       * 原来是 `if (!r.ok) return;` —— 拿"这条提示是不是坏消息"当
       * "要不要轮询"用。两件事被一个布尔量绑死，于是 `already-open`
       * 为了不轮询只能取 `ok: false`，结果红色常驻、用户以为出错了。
       *
       * 现在分开了：`ok` 只决定提示的颜色与是否自动消失，
       * `shouldPoll` 才决定这里要不要早退。
       *
       * 判据本意仍是「只有真的打开了窗口才轮询」：
       * 窗口已开着（`already-open`）时它自己就在跑轮询，再启一轮只是重复请求。
       */
      if (!r.shouldPoll) return;

      poller = startLoginPolling(
        {
          read: readAccountMid,
          onDone: (outcome) => {
            poller = null;
            if (!controller) return;
            if (outcome.kind === 'configured') {
              controller.showNotice('取流账号已配置，可以开始用了', true);
              /** 重新取数，账号卡变成已配置态 */
              void loadOnce();
            } else if (outcome.kind === 'timeout') {
              controller.showNotice(
                '等了 3 分钟还没检测到新账号 —— 扫码成功了吗？也可以点「重新登录」再试一次',
                false,
              );
            }
            // cancelled：面板收起时的正常停止，不打扰用户
          },
        },
        beforeMid,
      );
    };

    /**
     * 退出播放账号（`account/remove`）。
     *
     * ## 为什么返回结果而不是 `void`
     *
     * 调用方（账号 Tab）负责显示成败 —— 但**成功后的重新取数在这里做**，
     * 因为只有这里拿得到 `loadOnce()`。
     *
     * ⚠️ **两步确认由 UI 负责**（账号 Tab 里），这里不重复判 ——
     * 否则同一件事两处实现，迟早漂移。
     */
    const removeAccount = async (): Promise<{ ok: boolean; detail?: string }> => {
      const res = (await chrome.runtime
        .sendMessage({ type: 'account/remove' })
        .catch(() => null)) as { type?: string; detail?: string } | null;

      if (res?.type === 'account/remove:ok') {
        /**
         * 成功后重新取数：账号卡要变回"未配置"态。
         * ⚠️ 不 `await` 后再返回 —— 取数失败不该让"退出成功"变成"退出失败"。
         *
         * ## 但重取失败**必须告诉用户**（2026-11-12，task-3 裁决 1 第 4 条）
         *
         * 旧实现 `void loadOnce()` 完全不管结局。而退出后界面能不能变
         * **完全取决于这次重取**：失败 → 面板保持旧模型 → 取流卡片还在、
         * 按钮还是「重新登录」→ 用户看到的就是「点了确认退出，什么都没变」。
         *
         * `loadOnce()` 成功时会 `setModel()` 重画，而**成功提示由账号 Tab 自己发**
         * （`notifyResult`，见 `tabs.ts`）。所以这里只兜**失败**那一侧，
         * 且必须**覆盖**刚写的那句成功提示 —— 否则用户读到的"已退出"
         * 搭配的是一张还画着旧账号的卡，自相矛盾。
         *
         * ⚠️ 文案一字不改（裁决文件）：
         * 「已退出，但界面刷新失败 —— 收起重开面板可刷新」
         */
        void loadOnce().then((r) => {
          if (r === null) {
            controller?.showNotice(NOTICE_LOGOUT_REFRESH_FAILED, false);
          }
        });
        return { ok: true };
      }
      return { ok: false, detail: res?.detail ?? '消息没有返回成功的应答' };
    };

    /**
     * ## 取流身份（2026-11-11，步骤 4）
     *
     * ### 为什么走消息而不是直接读 `storage.local`
     *
     * 切身份 ≠ 只写一个配置位：它要**重建全部 DNR 规则**（先清两类、再按新身份建）。
     * 那个流程只在 background 里（`dnr.switchStreamingIdentity`）。
     *
     * 直接写 storage 会造成最坏的一类不一致：
     * **界面显示"取流：浏览器账号"，而规则还在换 Cookie** ——
     * inventory 里那句"界面说 A、实际做 B"的老问题，只是换了方向。
     *
     * ### 失败必须让用户知道
     *
     * 用 `showNotice` 说人话。静默失败会让用户以为点坏了，反复点。
     * 与 `openLogin` / `removeAccount` 的处理一致（"点了没反应"是最糟的反馈）。
     */
    const setStreamingIdentity = async (next: StreamingIdentity): Promise<void> => {
      const res = (await chrome.runtime
        .sendMessage({ type: 'streaming/set', identity: next })
        .catch(() => null)) as { type?: string; detail?: string } | null;

      if (res?.type === 'streaming/set:ok') {
        /**
         * 成功后**重新取数**：`page/activate` 会在下次页面加载时按新身份走，
         * 而账号卡上的胶囊已经由面板乐观更新过了。这里刷一次是为了让
         * 画质卡/账号卡其余部分与最新状态一致。
         *
         * ⚠️ 不 `await`：取数失败不该让"切换成功"变成"切换失败"。
         */
        void loadOnce();
        return;
      }

      /**
       * 失败：抛出去让 `panel.ts` 的乐观更新**回滚**。
       *
       * 为什么抛而不是只提示：面板已经先把胶囊切成新值了，
       * 不抛的话用户会看到一个"成功了"的胶囊 + 一句失败提示 —— 自相矛盾。
       */
      controller?.showNotice(`取流身份切换失败：${res?.detail ?? '后台没有应答'}`, false);
      throw new Error(res?.detail ?? 'streaming/set failed');
    };

    /**
     * 读当前取流身份（胶囊初值）。
     *
     * `null` = 读不到 → 胶囊**不渲染**（不猜默认值）。
     * 与 `readFeedBoundaryEnabled` 的"读不到就保持禁用、不画成关"同一纪律。
     */
    const readStreamingIdentity = async (): Promise<StreamingIdentity | null> => {
      const res = (await chrome.runtime
        .sendMessage({ type: 'streaming/status' })
        .catch(() => null)) as { type?: string; identity?: StreamingIdentity } | null;
      return res?.type === 'streaming/status:ok' && res.identity ? res.identity : null;
    };

    /**
     * 取流身份的**缓存值**。
     *
     * ## 为什么声明在这里（2026-11-11 Bug B 修复时上移）
     *
     * 它同时被两处消费：
     *   - `loadOnce()` —— 传给 `loadPanelModel()`，决定**画质 Tab** 说真话还是说假话
     *   - `mountPanelBody()` —— 传给账号卡胶囊作初值
     *
     * 原声明在 `loadOnce` 之后（`:375`），靠 `let` 的 TDZ 之外执行顺序侥幸能用，
     * 但**读代码的人会先看到 `loadOnce` 用了它、后看到它没有声明** ——
     * 这种"先用后声明"是最容易误判成 bug 的形状。上移到使用点之前。
     *
     * ## 三个值
     *
     * | 值 | 含义 | 表现 |
     * | --- | --- | --- |
     * | `undefined` | **还没读** | 胶囊渲染「未知」态；画质 Tab 走既有判据 |
     * | `null` | 读失败 | 同上（**但不再永久缓存**，见 `ensureStreamingIdentityRead`） |
     * | `'extension' \| 'page'` | 真实配置 | 正常渲染 |
     *
     * ⚠️ **未知态也渲染**（2026-11-11 修正）。上一版是"读不到就整块不渲染"，
     * 理由"不猜默认值"——但**控件消失不是安全默认值，而是隐形 bug**：
     * 用户看不见就以为功能没做。不猜**内容** ≠ 删掉**入口**。
     */
    let streamingIdentityCache: StreamingIdentity | null | undefined = undefined;

    /**
     * ── 首页推荐流开关的缓存（2026-11-11）──
     *
     * ## ⚠️ 它与 `streamingIdentityCache` 是**两件独立的事**
     *
     * 用户原话：「首页推荐流的变化与取流身份是完全独立的两个功能」。
     *
     * | 状态 | 数据源 | 谁写 |
     * | --- | --- | --- |
     * | `streamingIdentityCache` | `streaming/status` 消息 | `streaming/set` |
     * | **`feedAccountCache`** | **`storage.local` 的 `pluma:feed-account-enabled`** | **本开关自己** |
     *
     * 两者**互不派生、互不重置**。
     *
     * 默认 `false`（新功能默认关），不存在"还没读出来"的三态 ——
     * 读失败按 `false` 处理：**宁可显示成关，也不要因为读失败而画成开**
     * （那会让用户以为功能在生效）。
     */
    let feedAccountCache = false;

    /**
     * ── 评论 IP 属地开关的缓存（2026-12-04，ADR 0049）──
     *
     * 与 `feedAccountCache` 同一形状：默认 `true`（用户 2026-12-26 调整：评论 IP 属地默认开），
     * 显式 `false` 才关闭。
     *
     * 与另外两个缓存（`streamingIdentityCache` / `feedAccountCache`）**互相独立**，
     * 各自读写、各自不派生。
     */
    let commentIpCache = true;

    /**
     * ── 树状楼中楼开关的缓存（2026-12-17）──
     *
     * 与 `commentIpCache` 同形状、同纪律：默认 `true`（用户 2026-12-26 调整：树状楼中楼默认开）。
     * 两个缓存**互相独立**，绝不派生（B5 隔离）。
     */
    let commentTreeCache = true;

    /**
     * ── 直播间两个开关的缓存（2026-12-26）──
     *
     * 自动最高画质默认 `false`（新增行为，显式 `true` 才开）；
     * 快捷键默认 `true`（对齐视频页原生键位，显式 `false` 才关）。
     * 两者互相独立，镜像属性由 `content-live` 负责。
     */
    let liveAutoQualityCache = false;
    let liveShortcutsCache = true;

    /**
     * ── 视频环境光的两个缓存（2026-12，BewlyCat 移植）──
     *
     * 与 IP 属地 / 树状楼中楼同形状：默认 `true` / `'poisson'`（用户 2026-12-26 调整），
     * 显式 `false` 才关闭；两者互相独立，算法选择不随总开关清除。
     */
    let ambilightEnabledCache = true;
    let ambilightDiffusionCache: AmbilightDiffusion = AMBILIGHT_DIFFUSION_DEFAULT;

    /**
     * ── 首页美化（2026-12-22，ADR 0052）──
     *
     * 总开关默认 `true`（用户 2026-12-26 调整，仅显式 `false` 算关）；设置缓存始终是归一化后的形状
     * （唯一归一化在 `@shared/types/home-beautify`）。
     */
    let homeBeautifyEnabledCache = true;
    let homeBeautifySettingsCache: HomeBeautifySettings = { ...HOME_BEAUTIFY_DEFAULTS };

    /**
     * ── 悬浮控件位置（ADR 0053）──
     *
     * `null` = 没存过 / 读失败 → 用默认 dock `{ right: 32, top: 74 }`（v3.1：原「换一换」按钮位置）。
     * 只存位置，**不存 open**（每页默认收起）。
     */
    let panelFloatPosCache: { right: number; top: number } | null = null;

    /**
     * 当前页是不是受支持的播放页 —— **每次取数重新解析**（2026-11-23，PLAN §3-F）。
     *
     * ## ⚠️ 曾经在这里缓存过一次，那是一处真实缺陷
     *
     * 旧写法是 `main()` 里 `const pageKind = detectPageKind();`，`loadOnce()` 闭包
     * 捕获它。B站是 SPA：从 PGC 点相关推荐跳到 UGC（或反之）后 URL 变了、
     * 面板没重挂、取数也照旧 —— 于是面板把当前页当成**原来那类**：
     *
     * - 画质区的「适不适用」判错（本该有解锁卡的页面不画）
     * - **BV 块会拿上一类的判据渲染**，可能显示一个与本页完全无关的 BV
     *
     * 所以判据改成"取数时现算"。`playInfo` 也一起算：`buildBvState()` 需要它的
     * `epId` / `bvid`，而 `panel-data.ts` **不许**自己读 `location.href`
     * （那会在 `check-page-gate` 里多出一份手写判据）。
     *
     * ── 以下是本函数自身的契约 ──
     *
     * 取一次数据并塞进面板。
     *
     * ⚠️ 失败时**不抛**：面板已经画出来了，取数失败只是让各块显示"未知"，
     * 不该让整个面板（或页面控制台）报错。
     *
     * ## 编排（节流 / 并发 / 重试）不在这里
     *
     * 全部搬到了 `src/content/panel/open-cycler.ts` —— 那部分依赖只有
     * "取数 + 是否还活着 + 定时器"，抽出来就能**直接单测真实实现**，
     * 不必在测试里镜像一份逻辑（阶段 2 的折中，会漂移）。
     *
     * 本函数只负责"真去取"这一步。
     *
     * @returns 本次取数的结局（供 open-cycler 决定要不要排 `not-ready` 重试）。
     *   取数抛错时返回 `null`（open-cycler 会当作普通失败，不排重试）。
     */
    const loadOnce = async (): Promise<LoadResult | null> => {
      modelRequested = true;
      if (!controller) return null;
      try {
        /**
         * ⚠️ **在这里现解析**，不复用任何更早算出来的值（原因见上方那节）。
         *
         * `parsePlayPage()` 是判断"是不是播放页 / 是哪一类"的唯一入口
         * （`AGENTS.md §4.3`：不许写 `/video/` 正则）。
         */
        const info = parsePlayPage(location.href);
        const pageKind: 'play' | 'other' = info ? 'play' : 'other';
        const primary = await readPrimary(pageKind);
        /**
         * ⚠️ **必须传 `streamingIdentity`**（2026-11-11，Bug B 修复）。
         *
         * 不传的话 `describePopup()` 里 `if (snap.streamingIdentity === 'page')`
         * 那条短路永远不触发 → `page` 模式下画质 Tab 会显示「已接管」，
         * 而 `page` 模式下**什么都没换 Cookie** —— 那是假话。
         *
         * 这里用缓存值：`ensureStreamingIdentityRead()` 在挂载前已读过一次并缓存，
         * `toggleStreamingIdentity` 成功后也会更新它。
         */
        const model = await loadPanelModel({
          pageKind,
          /**
           * ⚠️ 与 `pageKind` **同源、同一次解析**：`buildBvState()` 要用它里面的
           * `epId`（判 stale）与 `bvid`（UGC / 活动页现派生）。分成两次解析会让
           * "说的是哪一页"和"BV 取自哪一页"在两个瞬间成立。
           */
          playInfo: info,
          primary,
          streamingIdentity: streamingIdentityCache ?? null,
        });
        /**
         * ⚠️ 这里**不再判"是不是最新的一次"** —— 那个判据在 `open-cycler` 里
         * （它持有序号）。这里只保证"取到就画"。
         *
         * 但 controller 可能在 await 期间被卸掉（用户关开关），所以仍要判一次。
         */
        if (!controller) return null;
        controller.setModel(model);
        return { pageStateKind: model.pageStateKind };
      } catch {
        /**
         * ## 取数失败**不再静默**（2026-11-12，task-3 修路径①）
         *
         * 旧实现是裸 `catch { return null; }`：既不重画也不提示，
         * 面板**保持上一帧的模型**。退出路径上这表现为
         * 「点了确认退出，界面什么都没变」（取证 A 节路径①）——
         * 因为旧模型里 `hasCredential` 仍是 true、`pb` 仍非空。
         *
         * ## 为什么**不**改成 `throw`
         *
         * `open-cycler` 把返回值当判据：`null` = 普通失败、**不排 `not-ready` 重试**
         * （见 `:354-355` 那段注释与 `open-cycler.ts` 的 `scheduleRetry`）。
         * 改成抛会让异常穿过 `load()` 进入 `cycler.run()` 的 `catch`，
         * 虽然结果同样是 `null`，但**语义**从"这次取数失败"变成"抛了个异常"，
         * 而且以后任何调用方都会被迫处理异常 —— 修一个 bug 引入另一个。
         *
         * **要的是让失败可见，不是让失败变响。** 所以返回值形状**一个字不变**，
         * 只多一条用户能看见的提示。
         *
         * ## 提示文案为什么是这句
         *
         * 它同时覆盖三种原因（消息没应答 / 并发任一条失败 / 解析抛错），
         * 而**失败归因**不能编 —— 面板拿不到"是哪一步坏了"。
         * 但用户至少要知道"不是你没点到，是这次没取到"，
         * 并且有一个**真能做的动作**（收起重开 = 再取一次）。
         *
         * ⚠️ 走 `showNotice`（`root` 级、跨 `replaceChildren` 存活），
         * 不另造第二套提示机制。失败色 → **常驻**，用户不会错过。
         */
        controller?.showNotice(NOTICE_LOAD_FAILED, false);
        return null;
      }
    };

    /**
     * 展开重取 / 节流 / 并发 / `not-ready` 重试的编排。
     *
     * 依赖只有三个，全部注入 → 本模块不碰 `chrome.*` 与 DOM，能在 Node 里直接测。
     */
    const cycler = createOpenCycler({
      load: loadOnce,
      isActive: () => enabled && controller !== null,
      now: () => Date.now(),
      setTimer: (fn, ms) => setTimeout(fn, ms),
      clearTimer: (h) => {
        clearTimeout(h as ReturnType<typeof setTimeout>);
      },
    });

    /**
     * 面板数据**空闲预热**（ADR 0072）。
     *
     * 旧实现在挂载完成时立刻 `void loadOnce()`：每开一个 B站 页面（哪怕用户从不打开面板）
     * 都会马上发 4 条 background 消息（`panel-data` 的 `fetchPanelReplies` / 加载快照）
     * 并读存储 / 取页面状态，与首屏加载抢主线程、还唤醒 Service Worker。
     *
     * 现在改成「浏览器空闲时再预热」：`requestIdleCallback`（2.5s 超时兜底）后才发起；
     * 后台标签页（`visibilityState === 'hidden'`）直接跳过 —— 用户不会在后台看面板，
     * 也避免为隐藏标签页唤醒 SW。用户提前打开面板时走 `cycler.open()` 立即取数，
     * `modelRequested` 置真后空闲回调不再重复请求。面板被卸载 / 开关关闭时取消。
     */
    let modelRequested = false;
    let prewarmHandle:
      { kind: 'idle'; id: number } | { kind: 'timeout'; id: ReturnType<typeof setTimeout> } | null =
      null;
    const cancelPrewarm = (): void => {
      if (prewarmHandle === null) return;
      if (prewarmHandle.kind === 'idle') {
        if (typeof window.cancelIdleCallback === 'function') {
          window.cancelIdleCallback(prewarmHandle.id);
        }
      } else {
        clearTimeout(prewarmHandle.id);
      }
      prewarmHandle = null;
    };
    const schedulePrewarm = (): void => {
      if (prewarmHandle !== null || modelRequested) return;
      const run = (): void => {
        prewarmHandle = null;
        if (!enabled || controller === null) return;
        if (modelRequested || cycler.isInFlight()) return;
        // 后台标签页不预热：用户看不见面板，也不需要为此唤醒 SW
        if (document.visibilityState === 'hidden') return;
        cycler.open();
      };
      if (typeof window.requestIdleCallback === 'function') {
        prewarmHandle = {
          kind: 'idle',
          id: window.requestIdleCallback(run, { timeout: 2500 }),
        };
        return;
      }
      prewarmHandle = { kind: 'timeout', id: setTimeout(run, 1200) };
    };

    /**
     * 读取流身份并缓存。
     *
     * ## ⚠️ 只缓存**成功**的结果（2026-11-11 修正）
     *
     * 上一版 `streamingIdentityCache = await readStreamingIdentity().catch(() => null)`
     * 把失败也**永久缓存**成 `null`：
     *
     * ```
     * 第一次读 → 失败 → 缓存 null
     * 之后每次 ensureStreamingIdentityRead() → 命中缓存 → 直接 return
     * → 这一页生命周期内**永不重试**
     * ```
     *
     * 后果：**用户不刷新页面就永远看不到胶囊**，即使 background 后来恢复了。
     *
     * 现在的规则：
     *   - 成功（`'extension'` / `'page'`）→ 缓存，不再重复请求
     *   - 失败（`null`）→ **不缓存**，下次开面板会再试
     *
     * ## 为什么不会"无限重试"
     *
     * 这个函数只在**面板挂载前**调一次（`main()` 里那句 `await`），
     * 收起重开才会再走。**用户不开面板就没有请求** —— 不存在轮询放大的风险。
     */
    const ensureStreamingIdentityRead = async (): Promise<void> => {
      if (streamingIdentityCache !== undefined) return;
      const v = await readStreamingIdentity().catch(() => null);
      // 只在拿到真实值时写缓存；`null` 保持 undefined，下次重试
      if (v !== null) streamingIdentityCache = v;
    };

    /**
     * 面板入口启动期的存储偏好**一次批量读**（ADR 0072）。
     *
     * 原先 9 项各自 `read*()`（ADR 0068 把它们并行成 `Promise.all`，仍是 9 次 IPC）；
     * 现在由 `readPanelBootPrefs()` 合并成一次 `chrome.storage.local.get([...])`，
     * 各字段的默认值 / 收敛口径与单项读取一致（读失败时 `get` 被 catch 成空对象）。
     * 取流身份不在这里：它走 `streaming/status` 消息（background 是唯一真相源），
     * 与这次存储批量读并行发起（`ensureStreamingIdentityRead()`）。
     *
     * v3.1 迁移：旧默认 dock `{16,132}` 视为未自定义 → 回 `null` 走新默认 `{32,74}`
     * （原「换一换」按钮位置）；用户自己拖过的其它坐标保持不动。
     */
    const applyBootPrefs = (prefs: Awaited<ReturnType<typeof readPanelBootPrefs>>): void => {
      enabled = prefs.panelEntryEnabled;
      feedAccountCache = prefs.feedAccountEnabled;
      commentIpCache = prefs.commentIpEnabled;
      commentTreeCache = prefs.commentTreeEnabled;
      liveAutoQualityCache = prefs.liveAutoQualityEnabled;
      liveShortcutsCache = prefs.liveShortcutsEnabled;
      ambilightEnabledCache = prefs.ambilightEnabled;
      ambilightDiffusionCache = prefs.ambilightDiffusion;
      homeBeautifyEnabledCache = prefs.homeBeautifyEnabled;
      homeBeautifySettingsCache = normalizeHomeBeautifySettings(prefs.rawHomeBeautifySettings);
      const stored = prefs.panelFloatPos;
      panelFloatPosCache = stored && stored.right === 16 && stored.top === 132 ? null : stored;
    };

    /**
     * 拨开关 → 写 `storage.local`。
     *
     * ## 为什么不需要走 background 消息（与取流身份不同）
     *
     * | | 取流身份 | **推荐流开关** |
     * | --- | --- | --- |
     * | 写存储后要做什么 | **重建 DNR 规则**（`switchStreamingIdentity`） | **同样要重建**（`applyRulePlan`） |
     * | 所以必须走消息吗 | 是 | **是** |
     *
     * 所以这里也走一条消息（`feed-account/set`），由 background 写存储并调
     * `applyRulePlan()` —— **面板不直接写 storage**，否则规则不会重建。
     */
    const setFeedAccount = async (next: boolean): Promise<void> => {
      const res = (await chrome.runtime
        .sendMessage({ type: 'feed-account/set', enabled: next })
        .catch(() => null)) as { type?: string; detail?: string } | null;
      if (res?.type !== 'feed-account/set:ok') {
        /**
         * ## 失败必须让用户知道（2026-11-12，task-5 静默点 6）
         *
         * 旧实现只 `throw`，而调用方是：
         * ```
         * void setFeedAccount(next).then(...).catch(() => { /* 失败由面板回滚 *\/ });
         * ```
         * **那个注释是错的**：`PanelActions.toggleFeedAccount` 的签名是
         * `(next: boolean) => void` —— 面板 `await` 到的是 `undefined`，
         * 它的 `try/catch` **永远不会进入**：
         *   - 不会回滚（开关停在用户拨的新值上）
         *   - 不会提示（一个字都没有）
         *
         * 而**规则根本没重建** —— 用户看到开关是"开"，实际没生效。
         * 这是本项目的典型形状：「界面说 A、实际做 B」。
         *
         * 修法对齐 `setStreamingIdentity`（那个失败时会 `showNotice`）：
         * 在这里说人话，然后**仍然抛出去**（保持调用链的失败语义不变）。
         */
        controller?.showNotice('首页推荐流开关没保存成功 —— 稍后再拨一次', false);
        throw new Error(res?.detail ?? 'feed-account/set failed');
      }
      feedAccountCache = next;
    };

    /** 按当前开关重画：开 → 挂（幂等），关 → 摘 */
    const paint = (): void => {
      if (!enabled) {
        cancelPrewarm();
        cycler.dispose();
        /**
         * ⚠️ **摘掉面板挂在 `window` 上的监听**（2026-11-20）。
         *
         * 面板订阅了 `loading-changed`（换集后主动重取，见 `panel.ts` 的
         * `onLoadingChanged`）。`window` 上的监听器不跟着 DOM 走 ——
         * 不摘的话每关一次开关就多叠一层，之后一次换集会触发 N 次重取。
         *
         * ⚠️ **必须在 `controller = null` 之前调**：置空之后就没法再摘了。
         */
        controller?.dispose();
        controller = null;
        /**
         * ⚠️ **先 `dispose()` 再置 null** —— sidebar 在 `document` 上挂了
         * 一个点击监听（"点面板外退出钉住态"）。不摘的话它会指向已删除的 DOM，
         * 每点一次页面就跑一次无用回调，长期累积。
         */
        sidebar?.dispose();
        sidebar = null;
        // 面板整个没了，轮询没有意义（否则关闭开关后还在每 3 秒发一次消息）
        stopPolling();
        panelBridgeCleanup?.();
        panelBridgeCleanup = null;
        removePanelHost();
        return;
      }
      // 已挂就不重建：ensurePanelHost 幂等，但 build 只在新建时跑一次
      if (sidebar !== null) return;
      const shadow = ensurePanelHost(tokensCss, PANEL_CSS, muiTokensCss, (s) => {
        /**
         * 建主体 → 塞进 sheet。
         *
         * ⚠️ `mountPanelBody` 的 `root` 必须在 `mountSidebar` **之前**建出来，
         * 因为 `mountSidebar` 会把它 append 进 sheet。顺序反了就塞不进去。
         */
        const body = mountPanelBody({
          login: () => void openLogin(),
          logout: removeAccount,
          // `undefined` → 传 null（面板视"还没读"与"读不到"为同一表现：胶囊不渲染）
          streamingIdentity: streamingIdentityCache ?? null,
          toggleStreamingIdentity: (next) => {
            // 成功后同步缓存，下次重挂载时不会退回旧值
            void setStreamingIdentity(next)
              .then(() => {
                streamingIdentityCache = next;
              })
              .catch(() => {
                /* 失败已由 setStreamingIdentity 内部提示 + 面板回滚 */
              });
          },
          /**
           * ⚠️ 推荐流开关与上面的身份**独立**：各自的缓存、各自的回调。
           * 不要在这里把两者写成联动（例如 toggle 时顺带改身份）。
           */
          feedAccountEnabled: feedAccountCache,
          toggleFeedAccount: (next) => {
            void setFeedAccount(next)
              .then(() => {
                feedAccountCache = next;
              })
              .catch(() => {
                /* 失败由面板回滚 + setFeedAccount 抛错 */
              });
          },
          /**
           * ── 评论 IP 属地开关（2026-12-04，ADR 0049）──
           *
           * 与推荐流开关**完全独立**：它不重建任何 DNR 规则，只写一个 storage 键。
           * 所以**直接写 `storage.local`**（仿角标），不走 background 消息。
           *
           * 闭包**返回写入的 Promise**（尽管 `PanelActions` 签名是 `void`）——
           * 这样面板侧的 `await` 能在写入失败时回滚 + 提示，而不是静默停在错值上。
           * 写成功后同步本地缓存，下次面板重挂载时初值正确。
           */
          commentIpEnabled: commentIpCache,
          toggleCommentIp: (next) => {
            const writing = writeCommentIpEnabled(next);
            void writing.then(() => {
              commentIpCache = next;
            });
            return writing;
          },
          /**
           * ── 树状楼中楼开关（2026-12-17）──
           *
           * 与 IP 属地开关**完全独立**：各写各的 storage 键、各镜像各的 DOM 属性。
           * 闭包返回写入的 Promise，让面板侧 `await` 能在写入失败时回滚 + 提示。
           */
          commentTreeEnabled: commentTreeCache,
          toggleCommentTree: (next) => {
            const writing = writeCommentTreeEnabled(next);
            void writing.then(() => {
              commentTreeCache = next;
            });
            return writing;
          },
          /** 直播间自动最高画质 / 快捷键（2026-12-26）：各写各的键，返回 Promise 供面板回滚 */
          liveAutoQualityEnabled: liveAutoQualityCache,
          toggleLiveAutoQuality: (next) => {
            const writing = writeLiveAutoQualityEnabled(next);
            void writing.then(() => {
              liveAutoQualityCache = next;
            });
            return writing;
          },
          liveShortcutsEnabled: liveShortcutsCache,
          toggleLiveShortcuts: (next) => {
            const writing = writeLiveShortcutsEnabled(next);
            void writing.then(() => {
              liveShortcutsCache = next;
            });
            return writing;
          },
          /**
           * ── 视频环境光（BewlyCat 移植）──
           *
           * 与 IP 属地同形：直接写 `storage.local`，闭包返回 Promise 供面板
           * 乐观更新失败时回滚 + `showNotice()`。播放页侧靠 `onChanged`
           * 实时启停 / 热切换，无需刷新页面。
           */
          ambilightEnabled: ambilightEnabledCache,
          toggleAmbilight: (next) => {
            const writing = writeAmbilightEnabled(next);
            void writing.then(() => {
              ambilightEnabledCache = next;
            });
            return writing;
          },
          ambilightDiffusion: ambilightDiffusionCache,
          setAmbilightDiffusion: (next) => {
            const writing = writeAmbilightDiffusion(next);
            void writing.then(() => {
              ambilightDiffusionCache = next;
            });
            return writing;
          },
          /**
           * ── 首页美化（2026-12-22，ADR 0052）──
           *
           * 与 ambilight 同形：直接写 `storage.local`，闭包返回 Promise 供面板
           * 乐观更新失败时回滚 + `showNotice()`。
           *
           * ⚠️ 写失败**不要 catch 吞掉** —— 面板靠这个 Promise 的 reject 回滚本地镜像。
           * 设置是整块对象：`setHomeBeautify(patch)` 在入口合并 + 归一化后写；
           * `resetHomeBeautify` 只重置 4 个参数（不碰总开关）。
           */
          homeBeautifyEnabled: homeBeautifyEnabledCache,
          homeBeautifySettings: homeBeautifySettingsCache,
          toggleHomeBeautify: async (next) => {
            await writeHomeBeautifyEnabled(next);
            homeBeautifyEnabledCache = next;
          },
          setHomeBeautify: async (patch) => {
            const next = normalizeHomeBeautifySettings({
              ...homeBeautifySettingsCache,
              ...patch,
            });
            await writeHomeBeautifySettings(next);
            homeBeautifySettingsCache = next;
          },
          resetHomeBeautify: async () => {
            const next = { ...HOME_BEAUTIFY_DEFAULTS };
            await writeHomeBeautifySettings(next);
            homeBeautifySettingsCache = next;
          },
          /**
           * ⚠️ 每次 `refreshModel()` 都**重新读缓存**，不是把值拷进去。
           *
           * `mountPanelBody()` 只在面板**首次挂载**时跑一次，而
           * `streamingIdentityCache` 会被 `toggleStreamingIdentity` 在之后更新
           * （见上面那个 `.then`）。传值 → 重取永远用挂载那一刻的旧身份；
           * 传取值函数 → 重取用的就是**当前**身份。
           *
           * 这正是 `refreshModel()` 缺参数那条缺陷（取证 B-1/B-2/B-3）的修法：
           * 值来自唯一真相源，**不硬编码** `'extension'` / `'page'`。
           */
          currentStreamingIdentity: () => streamingIdentityCache,
        });
        controller = body;
        sidebar = mountSidebar(s, {
          body: body.root,
          /**
           * 头部诊断图标 → 编排层的诊断浮层（2026-11-21，入口重排 C-2）。
           *
           * ## 为什么这一行必须存在
           *
           * 诊断入口原来在「显示」Tab 里，点击回调直接住在 `panel.ts` 的 `render()`
           * 中。现在按钮搬到了 `sheet-head`（`sidebar.ts` 的地盘），而
           * `sidebar.ts` **不认识诊断页** —— 它只知道"有个回调要调"。
           *
           * `controller`（= `body`）是唯一同时握着两边的东西，所以接线在这里。
           * 走 `body.openDiagnostics()` 而不是别的写法：那是 `PanelController`
           * 上的公开方法，语义与原来那个入口完全一致（清旧数据 → 采集 → 压栈 → 重画）。
           *
           * ⚠️ **不要**在这里内联一遍那四行：面板的返回栈是 `panel.ts` 的私有状态，
           * 外面拼不出来，硬拼只会得到第二条行为可能分叉的通道。
           */
          onOpenDiagnostics: () => {
            body.openDiagnostics();
          },
          /**
           * 每次「收起 → 展开」都重新取数（修 1，2026-11-10 真机根因 2）。
           *
           * 挂载时那次取数拿到的可能是 `pageState` 的**初始化态**
           * （`pageKey` 有值、`playback` 为 null），而它不会自己变新 ——
           * `paint()` 的 `if (sidebar !== null) return` 短路了所有后续取数。
           * 用户重新 hover 就刷新，是最自然、零成本的修复。
           */
          onOpen: () => {
            document.documentElement.setAttribute(PANEL_OPEN_ATTR, 'true');
            cycler.open();
          },
          /**
           * 收起面板（ADR 0061）：同步 `documentElement[data-pluma-panel-open]` 给顶栏按钮，
           * 并广播 `PANEL_CLOSED_EVENT` 让顶栏把焦点还给 Pluma 按钮（胶囊隐藏时没有别处可还）。
           */
          onClose: () => {
            document.documentElement.setAttribute(PANEL_OPEN_ATTR, 'false');
            document.dispatchEvent(new CustomEvent(PANEL_CLOSED_EVENT));
          },
          /**
           * ── 悬浮控件位置（ADR 0053）──
           *
           * 初始位置来自 `pluma:panel-float-pos`（`null` → 默认 dock）；
           * 拖拽松手 / 重置时回调：先更新缓存（下次重挂载不退回默认），
           * 再写 `storage.local`。**写失败不弹提示**：位置是手感偏好，
           * 写丢了下一次拖拽就重写，不值得打断用户。
           */
          initialPosition: panelFloatPosCache,
          onPositionChange: (p) => {
            panelFloatPosCache = p;
            void writePanelFloatPos(p).catch(() => undefined);
          },
          /**
           * ## 收起面板**不再**停轮询（2026-11-16 改）
           *
           * 原来这里接 `stopPolling()`，理由是"面板都看不见了，还每 3 秒发一次消息
           * 毫无意义"。那个理由漏了唯一重要的场景：**用户点完「扫码登录」必然要把
           * 鼠标移开**（去另一个窗口扫码），面板一收起轮询就被掐掉 ——
           * 而轮询正是"登录成功"的信号源。于是登录完后界面停在旧状态。
           *
           * 现在不接了。回收还剩两道：轮询自己 3 分钟超时（`POLL_MAX`），
           * 以及面板整体被卸掉时（`enabled === false` 分支）的 `stopPolling()`。
           * 代价是收起后最多 60 次轻量消息 —— 换"扫码成功后自己刷新"，划算。
           *
           * ⚠️ 也不要在这里提示用户"已取消"：收起面板是正常操作，不是失败。
           */
        });
        /**
         * 「有新版本」→ 贴边条变强调色（2026-11-17，用户选方案 A）。
         *
         * 为什么必须补这条通道：工具栏角标要求图标**固定在工具栏**（Edge 默认把
         * 新装的扩展收进「扩展」菜单，等于没有载体），「关于」Tab 的红点在面板内部
         * 且一进去就判已读 —— 两条都要求用户先做点什么。贴边条是唯一
         * "打开 B站 页面就在那儿"的载体。
         *
         * ⚠️ 必须在 `mountSidebar()` **之后**接：`mountPanelBody()` 先构造，
         * 那时还没有 sidebar 可接；`setUpdateSink()` 内部会回放当前状态，
         * 所以不存在"接晚了丢掉一次信号"的问题。
         */
        document.documentElement.setAttribute(PANEL_OPEN_ATTR, 'false');
        document.documentElement.setAttribute(PANEL_READY_ATTR, 'true');
        /**
         * ── 顶栏 Pluma 按钮 ↔ 面板（ADR 0061）──
         *
         * - 顶栏按钮点击 → `document` 上的 `PANEL_TOGGLE_EVENT` → 这里切换开合；
         * - 顶栏宿主存在 → 隐藏悬浮胶囊（入口已迁入顶栏）；顶栏消失 / 美化关闭 → 恢复胶囊；
         * - 清理函数在面板关闭 / 扩展失效时摘监听并清掉两个 documentElement 属性。
         */
        const onPanelToggle = (): void => {
          if (!sidebar) return;
          if (sidebar.isOpen()) sidebar.close();
          else sidebar.open();
        };
        document.addEventListener(PANEL_TOGGLE_EVENT, onPanelToggle);
        const syncCapsuleVisibility = (): void => {
          const root = document.documentElement;
          sidebar?.setCapsuleHidden(
            document.getElementById(TOPBAR_HOST_ID) !== null ||
              root.hasAttribute(PANEL_INLINE_ENTRY_ATTR),
          );
        };
        syncCapsuleVisibility();
        let topbarObserver: MutationObserver | null = null;
        if (typeof MutationObserver !== 'undefined') {
          topbarObserver = new MutationObserver(syncCapsuleVisibility);
          // 顶栏宿主挂在 documentElement 下（content-home 的 createTopbar）→ 只看直接子节点；
          // 直播页的内联入口（ADR 0065）是 documentElement 上的属性 → 同时看属性
          topbarObserver.observe(document.documentElement, {
            childList: true,
            attributes: true,
            attributeFilter: [PANEL_INLINE_ENTRY_ATTR],
          });
        }
        panelBridgeCleanup = () => {
          document.removeEventListener(PANEL_TOGGLE_EVENT, onPanelToggle);
          topbarObserver?.disconnect();
          topbarObserver = null;
          document.documentElement.removeAttribute(PANEL_OPEN_ATTR);
          document.documentElement.removeAttribute(PANEL_UPDATE_ATTR);
          document.documentElement.removeAttribute(PANEL_READY_ATTR);
        };
        body.setUpdateSink((available) => {
          sidebar?.setUpdateDot(available);
          document.documentElement.toggleAttribute(PANEL_UPDATE_ATTR, available);
        });
      });
      if (shadow === null) {
        sidebar = null;
        controller = null;
        return;
      }
      // 首屏预热推迟到空闲（ADR 0072）：不抢首屏主线程、不为后台标签页唤醒 SW
      schedulePrewarm();
    };

    /**
     * 挂载前把开关与全部缓存初值读完（ADR 0068 → ADR 0072）：
     * 9 项存储偏好合并成**一次** `chrome.storage.local.get([...])`（`readPanelBootPrefs()`），
     * 与走 background 消息的取流身份读取并行发起 —— 首屏只需等一次存储往返 + 一次消息往返，
     * 顶栏 Pluma 按钮仍与其它按钮同帧出现。读失败按各自兜底值处理，不阻断面板挂载。
     */
    const [bootPrefs] = await Promise.all([
      readPanelBootPrefs().catch(() => null),
      ensureStreamingIdentityRead(),
    ]);
    if (bootPrefs !== null) applyBootPrefs(bootPrefs);
    paint();

    /**
     * 开关变化 → 立即生效，不用刷新页面。
     *
     * 与角标开关同一模式（`entrypoints/content.ts` 的 `BADGE_ENABLED_KEY` 监听）。
     * 之所以必须监听而不是"开页时读一次"：popup 保存后页面已经加载完了，
     * 不监听就得让用户刷新 —— 而 popup 的文案不会说"刷新生效"。
     *
     * 同一个监听也负责**同步自动更新状态**（2026-11-17 三轮），见下面那段。
     */
    const onChanged = (
      changes: Record<string, chrome.storage.StorageChange>,
      area: string,
    ): void => {
      if (area !== 'local') return;

      /**
       * ## 更新状态同步：一个 Tab 里看过，「另一个 Tab」的红点也要消失
       *
       * `updateStatus` 是**面板实例自己的缓存**（`ensureUpdateRead` 读到一次就不再重读），
       * 所以两个 B站 页面各挂一个面板时：在 A 里点开「关于」（后台记成已读）之后，
       * **B 的红点仍然亮着** —— 界面与后台事实相反。
       *
       * 同理，若 SW 的启动自动检查在面板挂载**之后**才写出"有新版本"，
       * 那一屏的红点本来也永远不出现。
       *
       * 两件事都由这条监听解决：存储变了就把新状态推给面板。
       *
       * ⚠️ **不许在这里触发 dismiss**：状态是别的 Tab / 后台写进来的，
       * 不代表用户看过这一版。`applyUpdateStatus()` 内部已压制
       * （`suppressDismissOnce`），否则两个面板会互相踩。
       */
      const updateChange = changes[UPDATE_STATE_KEY];
      if (updateChange) {
        // 存储里的东西一律不可信（可能是老版本写的 / 被手改过）→ 先归一化
        const state = normalizeUpdateState(updateChange.newValue);
        controller?.applyUpdateStatus(toStatusView(state, currentVersion()));
      }

      /**
       * ## 取流凭据变了 → 重新取数（2026-11-16）
       *
       * 扫码窗口在**无痕分区**，没法给面板发消息；原来靠"窗口打开后轮询
       * `account/summary`"等结果，而轮询会被"面板收起"掐掉 —— 用户点完
       * 「扫码登录」**必然**要把鼠标移开去扫码，面板一收起轮询就停了。
       * 结果就是登录成功后面板停在旧状态，得收起重开才刷新。
       *
       * 存储是两边唯一共享的东西：登录成功 = `pluma:vault:*` 被写入，
       * 退出账号 = 被删除。监听它比轮询更直接，也不依赖面板是否展开。
       *
       * ⚠️ 面板收起时 `controller` 仍然存在（收起只是切 `.open` 类，不拆 DOM），
       * 所以这里 `setModel()` 会照常执行 —— 用户再次展开看到的就是新数据。
       */
      if (isVaultChange(Object.keys(changes))) {
        void loadOnce();
      }

      /**
       * 视频环境光：两个键各刷各的缓存，不派生、不联动。
       * 非法算法字符串落到默认值（与 store 的白名单同口径）。
       */
      const ambilightEnabledChange = changes[AMBILIGHT_ENABLED_KEY];
      if (ambilightEnabledChange) {
        ambilightEnabledCache = ambilightEnabledChange.newValue !== false;
      }
      const ambilightDiffusionChange = changes[AMBILIGHT_DIFFUSION_KEY];
      if (ambilightDiffusionChange) {
        const raw = ambilightDiffusionChange.newValue;
        ambilightDiffusionCache =
          raw === 'gaussian' || raw === 'poisson' ? raw : AMBILIGHT_DIFFUSION_DEFAULT;
      }

      /**
       * 首页美化：两个键各刷各的缓存（与 ambilight 同形）。
       *
       * - `enabled` 严格 `=== true`（`'true'` / `1` / 键被删都算关）；
       * - `settings` 重新 normalize（脏值 / 键被删 → 默认）。
       * 只更新缓存，不推 controller —— `content-home` 自己监听同样的键。
       */
      const homeBeautifyEnabledChange = changes[HOME_BEAUTIFY_ENABLED_KEY];
      if (homeBeautifyEnabledChange) {
        homeBeautifyEnabledCache = homeBeautifyEnabledChange.newValue !== false;
      }
      const homeBeautifySettingsChange = changes[HOME_BEAUTIFY_SETTINGS_KEY];
      if (homeBeautifySettingsChange) {
        homeBeautifySettingsCache = normalizeHomeBeautifySettings(
          homeBeautifySettingsChange.newValue,
        );
      }

      const change = changes[PANEL_ENTRY_ENABLED_KEY];
      if (!change) return;
      enabled = change.newValue !== false;
      paint();
    };
    chrome.storage.onChanged.addListener(onChanged);

    /**
     * ## 主动探活：扩展有没有被重新加载过（2026-11-12，task-33）
     *
     * 为什么必须**主动**：`devtools`/`wxt` 的失效通知在这条路径上不触发 ——
     * 见任务卡 §二.4 引用的 `content-script-context.mjs:57-60`（`isInvalid`
     * 是被动 getter）与 `:183-190`（`listenForNewScripts` 要求页面刷新）。
     * 所以下面那个 `ctx.onInvalidated` **从来没被调用过**。
     *
     * 判据只有一条：**消息能否往返**。`chrome.runtime.sendMessage` 在孤儿上下文里
     * 会抛 `Extension context invalidated`，而 `chrome.runtime` 对象本身、
     * `chrome.storage` 的旧监听器都还在 —— 所以只查 `chrome.runtime.id`
     * 不足以判定（它在部分形态下仍非空）。
     *
     * 探的是 `proxy/status` —— 一条**纯只读**消息（`proxy.handler.ts:66-113`
     * 只读 storage + 数规则，不写任何东西），所以探活不改变系统状态，
     * 也不会像写消息那样留下"探测副作用"。失败时才渲染提示；成功路径零额外 UI。
     */
    /**
     * 触发时机：① 启动时一次；② `document` capture 阶段任意点击（用户动作
     * 永远以点击开始）；③ 页面**重新变可见**时一次（用户从
     * `edge://extensions` 切回来正好命中，这是他实际的操作路径）。
     *
     * ## 🔴 为什么**没有**常驻心跳（2026-11-12，task-35 撤掉）
     *
     * 上一版有个 `setInterval(probeAlive, 20_000)`。verifier 裁决 + Lead 批准撤掉：
     * - `proxy/status` 虽然只读，但**没有 `document.hidden` 判断** ⇒ 每个后台
     *   B 站标签页都会永久每 20 秒唤醒一次 SW；
     * - 更要命的：清理它的 `ctx.onInvalidated` **本身就从不触发**（见下），
     *   所以 `clearInterval` 是死代码，心跳**没有回收点**。
     *
     * ⇒ 换成"动作驱动"：只在用户**真有动作**（点击 / 切回前台）时探一次，
     * 零后台开销，且覆盖了用户实际能遇到孤儿的全部路径
     * （孤儿态下他必然要么点一下、要么切回来）。
     *
     * ## ⚠️ 如实声明：这两个监听**没有显式回收点**
     *
     * `onInvalidated` 不触发（task-17 已证明），所以它们在页面生命周期内
     * 一直挂着，**随页面卸载自然消失**。这是可接受的：两个都是轻量监听、
     * 不开定时器、不持有外部引用；而唯一的"回收点"（`onInvalidated`）本身是假的 ——
     * 假装有回收点比没有更糟。**不要为了"对称"再加一个假的清理块。**
     */
    const probeAlive = (): void => {
      /**
       * ⚠️ 必须 try/catch 包住**同步**抛。
       *
       * 上下文失效时 `chrome.runtime.sendMessage` 是**同步抛**
       * `Error: Extension context invalidated.` —— 那时 `.catch` 还没挂上，
       * 异常直接冲出函数，`showOrphanHint()` 一次都不会执行。
       * 表现就是用户报的"点了没反应、也没有提示"。
       * （`openLogin()` 里修过同一类问题，这里漏了。）
       */
      let sending: Promise<unknown>;
      try {
        sending = chrome.runtime.sendMessage({ type: 'proxy/status' });
      } catch (e: unknown) {
        if (isOrphanError(e)) showOrphanHint();
        return;
      }
      void sending;
      /**
       * `Receiver not found` / `undefined` 都**不算孤儿**：前者是老版本
       * background 没有这个 handler（升级中途的正常态），后者是 handler
       * 没写 return —— 真孤儿是**抛异常**那一种。
       */
      void sending.catch((e: unknown) => {
        if (isOrphanError(e)) showOrphanHint();
      });
    };

    /** 启动时先探一次（页面可能是在扩展重载之后才加载完的） */
    void probeAlive();

    /**
     * 点击兜底：任何一次点击前都探一次活。
     *
     * 事件监听挂在 `document` 上、**capture 阶段**：比面板自己的 click handler
     * 先跑，所以提示会先出现、再轮到那次注定失败的业务调用。
     *
     * ⚠️ 必须 capture：shadow DOM 里的 click 在冒泡阶段才到 document，
     * 那时业务 handler 已经跑完并静默失败了。
     */
    /**
     * 存活监听：**不等用户动作**。
     *
     * 用户停在页面上、扩展在别处被 reload（或 InPrivate 权限被开关）时，
     * 之前的两条路径（点击 / 切回前台）都不会触发，面板就一直是死壳。
     * 这里每秒读一次 `chrome.runtime.id`（不发消息、不唤醒 SW），
     * 一旦失效立刻出提示。
     */
    startOrphanWatch({ onOrphan: () => showOrphanHint() });

    const onAnyClick = (): void => probeAlive();
    document.addEventListener('click', onAnyClick, true);

    /**
     * 切回前台探一次 —— **一次性，不是轮询**。
     *
     * 这正是用户的真实路径：去 `edge://extensions` 开/关 InPrivate 权限
     * （浏览器此时重载扩展）→ 切回 B 站标签页 → `visibilitychange` 触发 →
     * 发现自己是孤儿 → 立刻出提示。**他连点都不用点就能看到变化。**
     */
    const onVisible = (): void => {
      if (document.visibilityState === 'visible') probeAlive();
    };
    document.addEventListener('visibilitychange', onVisible);

    /**
     * 扩展被重新加载时摘掉面板 —— 否则页面上会留一个点了没反应的死壳
     * （旧 content script 的 chrome API 已失效，但 DOM 还在）。
     *
     * ⚠️ **实测这条回调不会触发**（task-17 已证明）。保留它是因为：① 将来 WXT
     * 若改成主动轮询它会自动生效，成本为零；② 它做的清理正是孤儿态该做的事，
     * 一旦触发就是对的。**真正的兜底是 `probeAlive()`，不是这里。**
     */
    ctx.onInvalidated(() => {
      document.removeEventListener('click', onAnyClick, true);
      document.removeEventListener('visibilitychange', onVisible);
      chrome.storage.onChanged.removeListener(onChanged);
      cancelPrewarm();
      cycler.dispose();
      // 摘掉面板挂在 `window` 上的 `loading-changed` 监听（见 `paint()` 里的同段注释）
      controller?.dispose();
      // 摘掉 sidebar 在 document 上挂的点击监听（见 `paint()` 里的同段注释）
      sidebar?.dispose();
      // 扩展失效（重载 / 卸载）→ 必须清轮询定时器，否则它挂在已失效的上下文里
      stopPolling();
      sidebar = null;
      controller = null;
      panelBridgeCleanup?.();
      panelBridgeCleanup = null;
      removePanelHost();
    });
  },
});
