/**
 * 内容脚本（ISOLATED world）—— 页面侧的编排层。
 *
 * 三件事：
 *   1. **报到**：告诉 background「这个标签页要代理取流」
 *   2. 观测：记录页面实际播放画质（诊断用）
 *   3. 把配置下发给主世界脚本
 *
 * ## 主世界脚本不在这个文件里注入（2026-10-27 改）
 *
 * 主世界部分是独立的 MAIN world 内容脚本 `entrypoints/main-hook.content.ts`。
 * 两种"手工注入"都试过，都不行：
 *
 *   - `<script src=chrome-extension://…/main-world.js>`：**异步加载**，
 *     `async = false` 只管动态脚本之间的执行顺序、不阻塞解析。PGC 页的
 *     `window.nano = …` / `createPlayer(…)` 全在内联脚本里，所以 hook 装不上。
 *     实测 `__PLUMA_MAIN__ === true` 但 `nano` 没被包住 → PGC 分支静默失效。
 *   - `script.text = …`（内联）：MV3 的 `extension_pages` CSP **拒绝**
 *     `script-src 'unsafe-inline'`，Edge 156 报「Insecure CSP value」且**装不上扩展**。
 *
 * 现在由浏览器在 `document_start` 直接把 MAIN world 入口注进去（`world: 'MAIN'`），
 * 时机正确，也不碰 CSP。
 *
 * ⚠️ 本文件在 ISOLATED world：有 chrome API，但看不到页面的 JS 变量。
 */

import { browser } from 'wxt/browser';

import { renderBadge, removeBadge } from '@/src/content/isolated/badge';
import {
  applyHdrInput,
  describeHdrInput,
  describeHdrPlayback,
  describeTracks,
} from '@/src/content/isolated/badge-input';
import { PageState } from '@/src/content/isolated/page-state';
import { parseEpIdentity } from '@/src/content/isolated/ep-identity';
import {
  canSkipPgcInjection,
  isBetterStream,
  isPreviewSsr,
  isStreamTruncated,
  isSyncCacheUsable,
  isVideoInfoTruncated,
  loadCachedVideoInfo,
  maxVideoHeight,
  readBvidFromSsr,
  readCidFromSsr,
  shouldPersistPgcCache,
  /**
   * ⚠️ `shouldWritePgcCache` **不再从这里 import**（2026-11-11）。
   *
   * 它没有消失，只是**降级为内部实现**：现在唯一的写入决策入口是
   * `shouldPersistPgcCache()`，它内部调 `shouldWritePgcCache()` 做质量闸。
   *
   * 这样调用方不会再误用"只判质量、不判身份"的那道闸 —— 那正是本轮的越权来源。
   * 需要质量闸单独行为时去 `pgc-cache-inject.ts` 测，不要在这里调。
   */
  writePgcSessionCache,
} from '@/src/content/isolated/pgc-cache-inject';
import { fetchPgcPlayurl } from '@/src/content/isolated/pgc-fetch';
import {
  clearPgcReloadGuards,
  clearPgcSessionCache,
  isProxyReenabled,
  readProxyOffMarkSync,
  writeProxyOffMark,
} from '@/src/content/isolated/pgc-proxy-off';
import {
  GUARD_KEY_PREFIX,
  MAX_RELOAD_ATTEMPTS,
  buildPlayurlUrl,
  guardActionForOutcome,
  isAlreadyTried,
  makeGuardAttempts,
  parseGuard,
  shouldReload,
  shouldResetGuardForBadCache,
  type PgcRoundOutcome,
} from '@/src/content/isolated/pgc-reload-plan';
import { restoreResumeTime, saveResumeTime } from '@/src/content/isolated/pgc-resume';
import { watchPlaybackQuality } from '@/src/content/isolated/quality-watch';
import {
  attachLoadingTraceVideo,
  getLoadingSnapshot,
  installLoadingTrace,
  markTraceOrigin,
  noteExtPatch,
  notePcdnFilter,
  notePcdnFilterOff,
  resetLoadingTrace,
  setLoadingTraceProxied,
} from '@/src/content/isolated/loading-trace';
import {
  createBadgeState,
  paintBadge as paintBadgeFromModule,
} from '@/src/content/isolated/badge-state';
import { handleHello } from '@/src/content/isolated/hello-timing';
import { describeSsrGate, gateSsrPlayinfo } from '@/src/content/isolated/ssr-gate';
import { describeDiagnostic } from '@/src/content/isolated/diagnostic-routes';
import { AmbilightController } from '@/src/content/ambilight/controller';
import { mergeVideoInfo } from '@core/playinfo/pgc-merge';
import { expectedDurationMs, readSsrVideoInfo } from '@core/playinfo/pgc-duration';
import { PROXY_ENABLED_KEY } from '@platform/http/dnr';
import { clearPgcCache, writePgcCache } from '@platform/storage/pgc-cache-store';
import { readPrimaryProfile, savePrimaryProfile } from '@platform/storage/primary-profile-store';
import { readStreamingIdentity } from '@platform/storage/streaming-identity-store';
import { needsProxy, type StreamingIdentity } from '@shared/constants/streaming-identity';
import {
  BADGE_ENABLED_KEY,
  COMMENT_IP_ENABLED_KEY,
  COMMENT_TREE_ENABLED_KEY,
  PCDN_FILTER_ENABLED_KEY,
  readBadgeEnabled,
  readCommentIpEnabled,
  readCommentTreeEnabled,
  readPcdnFilterEnabled,
} from '@platform/storage/ui-prefs-store';
import { PCDN_RULES } from '@core/cdn/classify';
import { DEFAULT_REWRITE_RULES, rewriteDashOf, type DashFilterStats } from '@core/cdn/filter';
import type { ProxyActivateReason } from '@shared/types/messages';
import { buildPageSnapshot } from '@core/ui/page-snapshot';
import {
  parsePlayPage,
  playPageIdentity,
  readDeviceCookies,
  readPrimaryMidFromCookie,
} from '@shared/utils/video-page';
// tokens.css 的**原始文本**，注入 shadow root 用。
// ⚠️ 不能用 <link>：CSS 变量不穿透 shadow 边界，必须把规则塞进 shadow 内部
import tokensCss from '@/src/design/tokens.css?raw';

/** 跨 world 通信的随机令牌。页面脚本能读到它，只用于防盲注 */
const CHANNEL_TOKEN = crypto.randomUUID().replace(/-/g, '').slice(0, 16);
const NS = '__PLUMA__';

/**
 * 给 background 发消息 —— **扩展上下文失效时静默返回，不抛错**。
 *
 * ## 为什么要收敛成一个函数（2026-10-27 修 `Extension context invalidated`）
 *
 * 扩展重新加载后，页面里旧 content script 的 `chrome.runtime` 已失效。
 * 这时 `browser.runtime.sendMessage` 会**同步抛出**，而各调用点写的是
 * `.catch(() => {})` —— **只接得住 Promise 拒绝，接不住同步抛出**。
 * 于是错误冒到控制台，扩展管理页显示「错误 1 个」，用户以为插件坏了。
 *
 * 本文件有 **10 处**发消息，逐个打补丁必然漏。所以全部走这里。
 *
 * 默认实现：**静默返回 null，不 reject**。
 *
 * ⚠️ 曾经这里是 `Promise.reject(new Error('sender 尚未安装'))`，那是个真 bug：
 * `reportQuality` 用 `void` 丢弃 Promise，而 `void` **不会消除未处理拒绝**。
 * 任何在 `main()` 之前触发的上报，都会在控制台留下
 * `Uncaught (in promise) Error: sender 尚未安装`。
 *
 * 现在与真实实现的契约一致：**失败就返回 null，永不 reject**。
 * 调用点可以放心 `void`。
 */
let sendToBackground: (msg: unknown) => Promise<unknown> = () => Promise.resolve(null);

/**
 * 由 `main()` 调用：装上真实发送器。
 *
 * ## 为什么不再用 `ctx.isInvalid` 做短路
 *
 * 那个 getter 是**带副作用**的（`runtime.id == null` 时会永久 abort ctx）。
 * 作为"每次发送前问一句"的判据太危险：SW 冷启动的瞬时读不到，
 * 就会把整个 content script 永久判死。
 *
 * 而 `try/catch` 本身已经能接住真正失效时的**同步抛出** ——
 * 那才是我们真正要解决的问题，不需要额外的预判。
 */
function installSender(): void {
  sendToBackground = async (msg) => {
    try {
      return await browser.runtime.sendMessage(msg);
    } catch {
      // 上下文失效（同步抛出）/ background 未就绪 / 未配置 —— 都不冒到控制台
      return null;
    }
  };
}

/** 发一条「页面画质」上报。失败静默 */
function reportQuality(payload: { height: number; note?: string }): void {
  void sendToBackground({ type: 'page/quality', ...payload });
}

/**
 * 「为什么这次没刷新 / 为什么刷了」的现场记录（2026-10-29 加）。
 *
 * ## 为什么需要它（真机排查踩的坑）
 *
 * 方向 B（重开开关 → 刷新 → 应恢复完整流）卡在 180 秒试看。当时的证据只有
 * 诊断日志的 30 条环形缓冲 —— 而 PGC 那条链路的判定分散在
 * `orchestratePgc` → `shouldReload` → `reloadWithGuard` 三处，
 * 中间还夹着两个 `return`。日志滚掉之后就只剩"结果不对"，
 * **看不出是哪一步退出的**。
 *
 * `window.__PLUMA_PGC__` 只记主世界的注入状态（`patchedAt` / `ssHit`），
 * 完全看不到 ISOLATED 侧"到底走到哪条分支" —— 这正是当时卡住的地方：
 * 主世界说 `patchedAt: 583`（注入了），但 `duration` 还是 180（播放器没用）。
 *
 * 所以这里在**页面**上挂一个只读快照，记录每次判定的入参和结论。
 * 无凭据、无用户数据，只有分支名与布尔值。
 */
const pgcReloadTrace = {
  /** `orchestratePgc` 被调了几次 */
  orchestrateCalls: 0,
  /** 最后一次 `orchestratePgc` 从哪条分支返回的（见下方各 `return` 处的赋值） */
  orchestrateExit: '',
  /** 最后一次 cid */
  cid: '',
  /** `hadSync`：进 cache 分支时 `sessionStorage` 本来有没有这份缓存 */
  hadSync: null as boolean | null,
  /** 这次 SSR 里的流是不是主世界注入的结果 */
  ssrPatchedByUs: null as boolean | null,
  /** 这次 SSR 判出来是否截断（`null` = 没有 SSR 数据） */
  ssrTruncated: null as boolean | null,
  /** `shouldReload` 被调用了几次 */
  shouldReloadCalls: 0,
  /** 最后一次 `shouldReload` 的入参 */
  shouldReloadArgs: null as { alreadyTried: boolean; hasStream: boolean } | null,
  /** 最后一次 `shouldReload` 的结论 */
  shouldReloadVerdict: null as boolean | null,
  /** `reloadWithGuard` 被调用了几次 */
  reloadWithGuardCalls: 0,
  /** `reloadWithGuard` 真正执行 `location.reload()` 了几次 */
  reloadIssued: 0,
  /** 最后一次没刷 / 没取流的原因 */
  lastReason: '',
  /**
   * ## PGC 回调接管已经成功（S4，ADR 0041）
   *
   * 主世界 `pgcFetch` 取流 + 合并成功后会发 `pgc-takeover-ok`，这里置 `true`：
   * `orchestratePgc` 的入口与 reload 决策点据此早退（不取流、不 reload）。
   * 面板数据由同一条消息分支直接 `applyPlayback`，不依赖本标志的时序。
   */
  callbackTakeover: false as boolean,
  /** 最近一轮加载观测到的结果（ADR 0030 方案 c 的输入，2026-10-30） */
  lastGuardOutcome: null as PgcRoundOutcome | null,
  /** 由 `lastGuardOutcome` 得出的护栏动作（`clear` / `keep` / `retry`） */
  lastGuardAction: null as 'clear' | 'keep' | 'retry' | null,
  /**
   * 因「本轮已达目标」而清掉护栏的累计次数。
   *
   * 排查时看它：它应当随**成功注入后的下一次加载**而增长。
   * 恒为 0 = c 的判定点没生效（要么 `pgcPatchedByUs` 永远 false，要么护栏本来就不存在）。
   */
  guardClearedByOutcome: 0,
  /**
   * ## 主世界注入门控的**最后一次**退出阶段（2026-11-11 新增）
   *
   * `main-world.js` 的 `pgcTrace.lastStage` 值，经 `pgc` 消息回传到这里。
   *
   * ## 为什么必须补这一项
   *
   * 2026-11-11 新增了**第零道门控** `if (rewriteGate !== true) return;`，
   * 它的退出阶段叫 `'skip-no-rewrite-gate'`。但那个值原本只存在
   * `window.__PLUMA_PGC__`（MAIN world）上，而：
   *   - `collect.ts`（诊断页）**从不读** `__PLUMA_PGC__`（实测：全仓读它的只有 `poc/` 探针）
   *   - ISOLATED 侧也从未消费 `pgc` 类消息
   *
   * → 新门控**生效与否在用户可见的地方完全不可观测**，真机验证会退化成"看画面猜"。
   *
   * **判据（Lead 2026-11-11）：任何门控都必须有一个可观测的出口。**
   * 所以这里接住它，并通过已有的 `page/snapshot:ok` 桥（`pgcReload` 字段）送出去 ——
   * 不需要开新通道。
   *
   * 常见值：`'boot'`（还没收到 cfg）／`'skip-no-rewrite-gate'`（扩展没参与取流）／
   * `'skip-disabled'`（总开关关着）／`'skip-inactive'`（page/activate 回未激活）／
   * `'patched'`（真的注入了）。
   */
  mainWorldStage: '',
};

try {
  (window as unknown as Record<string, unknown>).__PLUMA_PGC_ISOLATED__ = pgcReloadTrace;
} catch {
  /* 挂不上就只是少了排查手段，不影响功能 */
}

/**
 * S4（ADR 0041）：读回调接管标志。
 *
 * ## 为什么不直接写 `pgcReloadTrace.callbackTakeover === true`
 *
 * TS 对 `const` 对象的属性做**流收窄**：`orchestratePgc` 入口的检查会把
 * `callbackTakeover` 收窄成 `false`，一路流到 cache-nosync 决策点 ——
 * 那里的第二次检查就被判成 "'false' 与 'true' 无重叠"（TS2367，编译报错）。
 * 而标志恰恰**会在两次检查之间**被 `pgc-takeover-ok` 消息分支改成 true。
 * 函数读取绕过属性收窄，三处检查共用同一口径。
 */
function pgcCallbackTakeover(): boolean {
  return pgcReloadTrace.callbackTakeover;
}

/**
 * 当前页的取流数据（主账号基线 + 播放账号实际拿到的）。
 *
 * 纯逻辑在 `page-state.ts`（可单测）；这里只负责把消息喂给它、以及应答 UI 的查询。
 */
const pageState = new PageState();

/**
 * 角标状态与绘制入口已下沉到 `src/content/isolated/badge-state.ts`（S3.2）。
 *
 * ⚠️ 本轮**只搬走了类型定义、初始状态工厂、绘制入口**，
 * 实例与 `paintBadge()` 的调用点仍在本文件 —— 它被 8 处读写、8 处调用，
 * 一次性搬走要改 16 处，属于在无法被反例覆盖的地方做大范围机械改动。
 * 等 S3.4 消息泵路由表化、调用点收敛后再搬实例。
 *
 * ⚠️ 全部来自**主世界的实际观测**，不用 `accept_quality` 之类的接口字段——
 * 后者在未登录时就会返回含 8K 的完整数组，拿它展示等于骗用户。
 */
const badgeState = createBadgeState();

/**
 * 本页是否**曾经**成功接管过。
 *
 * 用于区分"从未接管"和"临时失败"：
 *   - 从未成功 → 失败时撤掉角标（诚实）
 *   - 曾成功过 → 失败时保留角标，不清缓存（避免闪回「已接管」）
 *
 * 见 `activate()` 的 `.catch` 注释。
 */
let hasEverActivated = false;

/**
 * 总开关的最近一次已知值（`true` / `false` / `null` = 还不知道）。
 *
 * ## 为什么不直接用 `badgeState.proxying`
 *
 * 那是两个不同的量：
 *
 * | 变量 | 回答的问题 |
 * | --- | --- |
 * | `badgeState.proxying` | 这个页面**装上规则了吗**（未配置 / 同账号 / 出错都会 false） |
 * | 这个 | 用户**想不想用**（总开关） |
 *
 * 同账号时开关是开着的，但 `proxying` 是 `false` —— 拿它当总开关会让
 * `cfg` 里报出一个错的值，而主世界的 `cfgEnabled` 就是靠这个值门控的。
 *
 * ## 为什么要单独记
 *
 * 2026-10-29 之前，`orchestratePgc` 里那条 `cfg` 写死了 `enabled: true`。
 * 后果不只是"门控失效"（第一层 `localStorage` 已经兜住了），
 * 更麻烦的是真机排查时 `lastCfgEnabled: true` 会让人以为"消息通道报的是开" ——
 * 掩盖了真实原因。实际值必须能被观测到。
 *
 * 初值 `null`：`page/activate` 回包之前确实不知道，不要假装知道。
 */
let proxyEnabledKnown: boolean | null = null;

/**
 * 最近一次 `page/activate` 回包里的两个布尔 —— **只为了让 `cfg` 能被重发**。
 *
 * ## 为什么要把它们记下来（2026-11-20，候选过滤开关热更新）
 *
 * 候选过滤开关变化时要**立刻**给主世界重发一条 `cfg`（否则用户拨了开关得刷新才
 * 生效 —— 正是 ADR 0028 那类"开关拨了没反应"的 bug）。而 `tellMainWorld()`
 * 每次都把 `enabled` / `pgcActive` / `rewriteGate` 一起发，其中后两个只在
 * `page/activate` 回包里出现过。
 *
 * ⚠️ 尤其 `rewriteGate`：`tellMainWorld()` 的形参默认值是 `false`，
 * 重发时若不传，主世界会**把改写闸关掉**（所有响应体改写立刻停摆）。
 * 所以必须记住真值再原样带上，不能靠默认值。
 *
 * 初值：`activatedKnown = null`（回包前不知道）、`rewriteGateKnown = false`
 * （与 `tellMainWorld()` 的默认一致，fail-closed）。
 */
let activatedKnown: boolean | null = null;
let rewriteGateKnown = false;

/**
 * 候选过滤开关的**最近已知值**（默认 `false`，fail-closed）。
 *
 * 只用于"重发 cfg 时带什么"，不是判据 —— 判据在 `ui-prefs-store` 的读取函数里。
 */
let pcdnFilterKnown = false;

/**
 * ## ⚠️ 这里**曾经**有一个模块级的 `extensionEngagedKnown`（2026-11-11 删除）
 *
 * 它原本的用途：让 PGC 缓存写入点知道「扩展这次有没有真的参与取流」，
 * 从而决定要不要把取到的流写进 `pluma:pgc-vi:*`。
 *
 * ## 为什么删掉：职责已被 `shouldPersistPgcCache()` 覆盖，而且后者更准确
 *
 * 写入点（`prepareFullStream` 等）现在调
 * `shouldPersistPgcCache(merged, expectedMs, await readStreamingIdentity())`，
 * 它内部同时做**身份闸**（`page` 身份一律不写）和**质量闸**（截断流不写）。
 *
 * 而 `extensionEngagedKnown` 要等 `page/activate` 回包（~400ms）才可靠，
 * 写入点却可能在回包之前就跑完（注入 ~358ms）—— **它天生会读到 `null`**。
 * 靠一个"可能还没到"的状态去做不可逆动作，比不做更糟。
 *
 * **判据**：`streamingIdentity` 是 `storage.local` 同步可读的，任何时候问都有答案；
 * `page/activate` 回包是异步的，问早了只有 `null`。**用前者，不用后者。**
 *
 * ⚠️ 删它时它**从未被赋值过**（声明之后全仓零写入），是纯粹的死变量 ——
 * 留着会让下一个人以为"有个状态在跟踪这件事"，而实际上没有任何东西在跟踪。
 */

/**
 * 用户是否允许显示页内角标（设置页「显示」分区控制）。
 *
 * 默认 `true`；只有显式关过才不画。读到之前先按 `true` 处理 ——
 * 反正角标本来就要等 `page/activate` 回来才出现，这几毫秒看不出来。
 */
let badgeEnabled = true;

/**
 * PGC 完整流缓存是否已经尝试下发过（ADR 0020）。
 *
 * `ssr-playinfo` 会被多次上报（hello + 两次延迟），只处理第一次，
 * 否则会往主世界重复 postMessage 几十 KB。
 */
let pgcCacheTried = false;

/**
 * 上一次处理的 cid。
 *
 * ⚠️ **SPA 切集时要重置 `pgcCacheTried`**（2026-10-28 真机踩到）：
 * 在播放器里点选集，页面不重载、`content script` 不重启，
 * 而 `pgcCacheTried` 一直是 true —— 于是新集永远不会走取流流程。
 * 实测：点「第 8 集」后 URL 变了，但 `__playinfo__.result.arc.cid` 还是第 7 集的，
 * 播放器于是用 360 秒的流播新集，6 分 01 秒撞墙。
 */
let pgcHandledCid = '';

/**
 * 当前加载观测对应的 cid（普通 `/video/` 页）。
 *
 * `null` = 还没见过第一次取流。来源：`playurl-tracks` 消息新带的 `cid` 字段
 * （主世界 `capturePlayurlJson` 填的）—— `/video/` 的合集 / 相关视频是 pushState
 * 导航，content script 不重启、采集器不重装， cid 变化是**唯一**能观测到换片的信号。
 * 用途见 `playurl-tracks` 分支里的重置逻辑（与 PGC 换集 `:1094` 同一条纪律）。
 */
let loadingTraceCid: string | null = null;

/**
 * 上面那个 cid 对应的**页面身份**（`playPageIdentity(location.href)`）。
 *
 * 2026-11-20 实机：视频正常播放中，8 条事件突然变 0，用户没换视频 —— 根因是
 * B站在**同一页**为预加载 / 其它分 P 再发一次 playurl，`cid` 变了但页面身份没变，
 * 旧判据只看 cid 就 reset 了整个时间轴。cid 必须与身份**同时**变化才算换片。
 */
let loadingTraceIdentity: string | null = null;

/** 重画角标。所有字段变化后统一调这一个入口（实现已下沉到 `badge-state.ts`） */
function paintBadge(): void {
  paintBadgeFromModule(badgeState, badgeEnabled, {
    render: renderBadge,
    remove: removeBadge,
    tokensCss,
  });
}

/**
 * 主世界脚本由 **MAIN world 内容脚本** entrypoints/main-hook.content.ts 注入。
 * 本文件不再手工注入 —— 两种手工方式都被平台否掉了（见文件头注释）。
 */

/**
 * 告知主世界脚本：代理是否已启用。
 *
 * @param enabled 扩展是否启用（主世界据此决定要不要藏 `__playinfo__` / 轮询会员状态）
 * @param pgcActive `page/activate` 的结果。`false` 时主世界**不接管 PGC 播放器**
 *   （没装规则就接管，取回来的还是主账号的试看，纯属浪费一次请求）
 * @param rewriteGate 主世界**是否允许改写响应体**（`__playinfo__` 藏起 / SSR 注入 /
 *   会员态轮询）。**默认 `false` —— fail-closed，只有明确说"允许"才允许。**
 *
 * ## ⚠️ 为什么需要第三个参数，而不是复用 `enabled`
 *
 * `enabled` 原本同时承担两件事：① 用户的总开关 ② 扩展是否在改写响应体。
 * 这两件事在大多数 reason 下同向，但 **`page-identity` 把它们分开了**：
 * 用户没关总开关（`enabled` 该是 `true`），可扩展**根本没参与取流**（一条 DNR 规则
 * 都没装）——那时改写 `__playinfo__` 只会把"页面自己的正确数据"改坏，
 * 再让 `summary-view` 说出「基线不可用（数据来源是取流账号）」这种**不存在的归因**。
 *
 * 详见 `poc/probe/verify-report/PROXYENABLED-DESIGN.md`。
 *
 * @param filterCandidates 候选过滤开关（ADR 0038）。默认 `false` —— **fail-closed**：
 *   它会改写响应体的 `dash[].base_url` / `backup_url`，属于有副作用的动作。
 *   只有用户在设置里明确打开（`storage.local` 里那个键为 `true`）才允许。
 */
function tellMainWorld(
  enabled: boolean,
  pgcActive?: boolean,
  rewriteGate = false,
  filterCandidates = false,
): void {
  window.postMessage(
    {
      __ns: NS,
      type: 'cfg',
      token: CHANNEL_TOKEN,
      enabled,
      pgcActive,
      rewriteGate,
      filterCandidates,
      /**
       * 判 PCDN 的**唯一真源**（`classify.ts` 的 `PCDN_RULES`）。
       *
       * ## 为什么把规则当数据下发，而不是让主世界自己写一份域名表
       *
       * 主世界是裸 JS（8 个测试直接 eval 它的源码），不能 `import`。
       * 抄一份域名表 = 两处真相源，必然漂移，而漂移的表现是
       * **开关开着却在走 PCDN**（静默失败）。发十几条短串的成本可以忽略。
       *
       * 每条 `cfg` 都带：它很小，而且"带与不带"会让主世界在
       * `pcdnRules === null` 时退化成"不过滤"——那种状态下开关打开也不生效，
       * 更难排查。宁可每次都带。
       */
      pcdnRules: PCDN_RULES,
      /**
       * ADR 0039 边界 6：镜像 / proxy 模板与判据同通道下发。
       *
       * 主世界是裸 JS（8 个测试直接 eval 真源码），不能 `import` 这条常量；
       * 抄一份域名表 = 两处真相源，漂移的表现是"开关开着仍走 PCDN"（静默失败）。
       * 唯一的默认值在 `core/cdn/filter.ts`（纯数据），这里只负责转发。
       */
      pcdnRewriteRules: DEFAULT_REWRITE_RULES,
    },
    '*',
  );
}

/**
 * 监听主世界的回执。
 *
 * ## ⚠️ 这里只校验 `__ns`，**不校验 token** —— 这是有意的，不是漏写
 *
 * token 只在**反方向**生效：MAIN 在第一个 `cfg` 里锁定 token，之后每条都校验。
 * 本侧不校验的理由是威胁模型很窄：
 *
 * 1. 主世界上报的内容只影响**画质显示**（徽章、主账号基线），不驱动任何实际行为
 * 2. 本侧**从不向 MAIN 发送凭据**；凭据只在 background，换 Cookie 由 DNR 在网络层完成
 *
 * 所以页面脚本伪造 `ssr-playinfo` 最多让 popup 显示一个错的画质数字 ——
 * 拿不到凭据、改不了取流、也影响不了别的标签页。
 *
 * 要加固就得让本侧也知道 token（等于把 MAIN 已锁定的东西再验一遍），
 * 收益是"防显示错误"，成本是改协议 + 两边同时改 + 重验跨 world 通道。v1 判断不值得。
 *
 * 详见 `docs/protocols/messages.md`「通道 A：防护做了什么、没做什么」。
 */

/**
 * 组装一份 popup 快照 —— **给自动化 / bsk 用，popup 本身不依赖它**。
 *
 * ## 为什么抽成函数（2026-10-29）
 *
 * 有两条通道要它：
 *   1. `chrome.runtime.onMessage` 的 `page/snapshot:get`（扩展页发起）
 *   2. `window.postMessage` 的 `__PLUMA__/snapshot` 桥（**页面侧发起**）
 *
 * 第二条是为了让 `bsk evaluate` 能直接拿到 JSON —— 否则 `chrome-extension://`
 * 被沙箱拒 `evaluate` 时，UI 状态只能靠人手点、肉眼描述。
 * 两条通道共用这一份实现，**绝不复制**（复制必然漂移）。
 *
 * ## 为什么异步
 *
 * 要账号摘要，而账号摘要只有 background 有。调用方必须 `await`。
 *
 * @returns `page/snapshot:ok` 应答。组装失败时返回一份空快照而非抛错 ——
 *   自动化脚本不该因为某个字段拿不到就崩掉
 */
async function takeSnapshot(): Promise<{
  type: 'page/snapshot:ok';
  snapshot: ReturnType<typeof buildPageSnapshot>;
  /**
   * ISOLATED world 的 PGC 重载诊断快照。
   *
   * 为什么放在这里：那个对象挂在 ISOLATED 的 `window` 上，而 `bsk evaluate`
   * 在 MAIN world，读不到。借这条已有的快照桥送出去。
   * **不进 popup 的渲染路径**，popup 也从不发 `snapshot`。
   */
  pgcReload: typeof pgcReloadTrace;
  /**
   * 取流身份的两个来源 + 消息耗时（2026-11-11，**只做诊断**）。
   *
   * 面板胶囊不渲染、且 popup 里 `streaming/status` 返回 `undefined` ——
   * 这两个字段让桥一次就能对比"消息通道"与"存储"两条路。
   * **不进 popup 渲染路径**，与 `pgcReload` 同性质。
   */
  streamingProbe: {
    fromMessage: StreamingIdentity | null;
    fromStorage: StreamingIdentity | null;
    messageElapsedMs: number;
    rawShape: string;
  };
}> {
  try {
    /**
     * 两样数据并行取：proxy/status、account/summary。
     * 串行会让快照慢三倍，而自动化脚本是反复跑的。
     *
     * `sendToBackground` 的返回是 `unknown`（它要兜住"上下文失效返回 null"
     * 与各种应答形状），所以这里按消息类型收窄 —— 与 `activatePage()` 同样的做法。
     *
     * ## ⚠️ 这里**刻意不**加 `streaming/status`（2026-11-11）
     *
     * 曾想把它塞进这个 `Promise.all` 让快照桥顺带测它，但那会把
     * **一条可能永不 resolve 的消息**放进自动化脚本的关键路径 ——
     * 一旦它挂住，整个快照也跟着挂，**排查工具本身被拖垮**。
     *
     * 正确做法是**单独一条带超时的诊断桥**（`streaming-probe`），
     * 失败不影响快照。见 `main()` 里 data.type === streaming-probe 那条分支。
     */
    const [proxyRes, acctRes] = (await Promise.all([
      sendToBackground({ type: 'proxy/status' }),
      sendToBackground({ type: 'account/summary' }),
    ])) as [
      {
        type?: string;
        enabled?: boolean;
        hasCredential?: boolean;
        ruleCount?: number;
      } | null,
      {
        type?: string;
        configured?: boolean;
        account?: {
          profile: { uname: string; mid: number };
          vipLabel: 'none' | 'monthly' | 'annual';
          expireAt: number | null;
          health: { healthy: boolean };
        } | null;
      } | null,
    ];

    const proxyOk = proxyRes?.type === 'proxy/status:ok';
    const acctOk = acctRes?.type === 'account/summary:ok';

    /**
     * ## 两个**独立来源**的取流身份（2026-11-11，定位 `streaming/status`）
     *
     * 面板胶囊不渲染，而 `streaming/status` 在 popup 里返回 `undefined`。
     * 要判断"是消息挂了还是存储本身有问题"，必须**分开取**：
     *
     * | 字段 | 来源 | 它回答 |
     * | --- | --- | --- |
     * | `streamingIdentityFromMessage` | `streaming/status` 消息 | **消息通道通不通** |
     * | `streamingIdentityFromStorage` | `chrome.storage.local` 直读 | **值本身是什么** |
     *
     * ⚠️ **只填一个是不够的**：若只填 message 来源，读到 `null` 时分不清
     * "消息坏了"还是"存储里真的没值"；若只填 storage 来源，
     * 又绕过了要排查的那条消息。
     *
     * ### 判读矩阵
     *
     * | message | storage | 结论 |
     * | --- | --- | --- |
     * | `'extension'` | `'extension'` | ✅ 两者都正常 → 问题在渲染层 |
     * | `null` | `'extension'` | 🔴 **消息坏了**（存储有值但没传出来） |
     * | `null` | `null` | 🟡 存储读取本身失败 |
     *
     * 两个字段都**只进快照**，不进 popup 渲染路径（与 `pgcReload` 同性质）。
     */
    const streamingStartedAt = Date.now();
    const streamingRes = await sendToBackground({ type: 'streaming/status' }).catch(() => null);
    const streamingElapsedMs = Date.now() - streamingStartedAt;

    const streamingIdentityFromMessage =
      (streamingRes as { type?: string; identity?: StreamingIdentity } | null)?.type ===
        'streaming/status:ok' &&
      (streamingRes as { identity?: StreamingIdentity }).identity !== undefined
        ? (streamingRes as { identity: StreamingIdentity }).identity
        : null;

    /**
     * ## 原始返回（**排查专用**，不是给 UI 的）
     *
     * 上一步的判据只会给出 `null`，**丢掉"到底收到了什么"** ——
     * 而 2ms 就返回说明它不是超时，是**拿到了一个非预期形状的应答**。
     *
     * 这里把**完整原始值**也带上，桥一次就能看到：
     *   - `res === undefined` → 通道关了（sendResponse 被丢弃）
     *   - `res === null` → `sendToBackground` 兜底（上下文失效）
     *   - `res` 有值但 `type !== 'streaming/status:ok'` → **background 回了别的**
     *   - `res.identity === undefined` → 回了 `:ok` 但**没带 identity 字段**
     *
     * ⚠️ **只含 `type` / `identity` 两个字段**，不含凭据。
     * 值先做 `JSON.stringify` 再截断，避免把意外字段整个带出来。
     */
    let streamingRawShape: string;
    try {
      streamingRawShape =
        streamingRes === undefined
          ? 'undefined'
          : streamingRes === null
            ? 'null'
            : JSON.stringify(streamingRes).slice(0, 200);
    } catch {
      streamingRawShape = '<非可序列化>';
    }

    const streamingIdentityFromStorage = await readStreamingIdentity().catch(() => null);

    const proxy = {
      enabled: proxyOk ? proxyRes.enabled === true : false,
      hasCredential: proxyOk ? proxyRes.hasCredential === true : false,
      ruleCount: proxyOk ? (proxyRes.ruleCount ?? 0) : 0,
    };

    const account =
      acctOk && acctRes.account
        ? {
            uname: acctRes.account.profile.uname,
            mid: acctRes.account.profile.mid,
            vipLabel: acctRes.account.vipLabel,
            expireAt: acctRes.account.expireAt,
            healthy: acctRes.account.health.healthy,
          }
        : null;

    /**
     * 组装逻辑全在 `core/ui/page-snapshot.ts`（纯函数 + 单测）。
     * 这里只取数。
     *
     * ## `cached` 必须真的读（2026-10-29 修）
     *
     * 原本这里传 `null`，注释理由是"快照报实时状态，缓存兜底是 popup 自己的事"。
     * **真机一测就发现那个理由站不住**：番剧页（没有 `__INITIAL_STATE__`）
     * 快照报 `primary: {uname: null, source: 'none'}`，而 popup 实际会用缓存显示昵称 ——
     * **快照与 popup 不一致，那这份快照就没法用来验 popup**。
     *
     * 尤其问题 2/3 的修复本身就是"播放页也用缓存兜底"，快照不读缓存
     * 等于把要验的东西从快照里删掉了。
     *
     * 判据与 `popup/main.tsx` 的 `needsCache` 一致：只有**真的可能用到**才读
     * （`chrome.storage.local.get` 是一次异步 IO，能省就省）。
     */
    const pageView = pageState.view();
    const needsCache = pageView === null || !pageView.primary.user?.uname;
    const cached = needsCache ? ((await readPrimaryProfile()) ?? null) : null;

    return {
      type: 'page/snapshot:ok',
      snapshot: buildPageSnapshot({
        pageView,
        proxy,
        account,
        cached: cached ? { uname: cached.uname, level: cached.level } : null,
        /**
         * `page/activate` 的结果 —— 给 popup 判「取流号是不是就是页面这个号」。
         *
         * 从 `pageView` 里取而不是从 `pageState` 直读：`view()` 是本类唯一出口
         * （理由见 `page-state.ts` 里 `proxyIdentity` 字段的注释）。
         * `pageView` 为 `null`（非播放页 / 还没报到）时传 `undefined`，
         * 表示"不知道"——**不许猜成 `'ok'`**。
         */
        lastActivateReason: pageView?.proxyIdentity,
      }),
      /**
       * PGC 重载链路的诊断快照（2026-10-29 加）。
       *
       * ## 为什么必须从这里带出来
       *
       * `pgcReloadTrace` 挂在 **ISOLATED world 的 `window`** 上，而 `bsk evaluate`
       * 跑在 **MAIN world** —— 两个 world 的 `window` 不是同一个对象，
       * 所以页面侧 `window.__PLUMA_PGC_ISOLATED__` **永远是 `undefined`**。
       *
       * 2026-10-29 真机验收时踩到这里：埋点写好了、值也在更新，但从页面读不到，
       * 等于白写。现在通过这条已有的快照桥把它送出来 —— 页面发一条
       * `postMessage({type:'snapshot'})` 就能拿到，不需要新通道。
       *
       * ⚠️ 它只在 `page/snapshot:ok` 里，**不进 popup 的渲染路径**。
       */
      pgcReload: pgcReloadTrace,

      /**
       * ## 取流身份的两个来源 + 耗时（2026-11-11，诊断用）
       *
       * 面板胶囊不渲染，而 `streaming/status` 在 popup 里返回 `undefined`。
       * 这两个字段让桥**一次就能对比**两条路：
       *
       * | fromMessage | fromStorage | 结论 |
       * | --- | --- | --- |
       * | `'extension'` | `'extension'` | ✅ 两者都正常 → 问题在渲染层 |
       * | `null` | `'extension'` | 🔴 **消息坏了**（存储有值却没传出来） |
       * | `null` | `null` | 🟡 存储读取本身失败 |
       *
       * ⚠️ **不进 popup 渲染路径**（与 `pgcReload` 同性质）。
       * ⚠️ 值只有 `'extension' | 'page' | null`，**不含任何凭据**。
       */
      streamingProbe: {
        /** 走 `streaming/status` 消息拿到的值（`null` = 没返回 `:ok` 或没带 identity） */
        fromMessage: streamingIdentityFromMessage,
        /** 直接读 `chrome.storage.local` 的凝聚值（`null` = 读取本身失败） */
        fromStorage: streamingIdentityFromStorage,
        /** 消息往返耗时（ms）。**异常大 = Promise 挂过** */
        messageElapsedMs: streamingElapsedMs,
        rawShape: streamingRawShape,
      },
    };
  } catch (e) {
    reportQuality({
      height: 0,
      note: `快照组装失败：${e instanceof Error ? e.message.slice(0, 60) : '?'}`,
    });
    return {
      type: 'page/snapshot:ok',
      snapshot: buildPageSnapshot({
        pageView: null,
        proxy: { enabled: false, hasCredential: false, ruleCount: 0 },
        account: null,
        cached: null,
      }),
      // 失败时也带上诊断 —— 排查恰恰最需要它
      pgcReload: pgcReloadTrace,
      /**
       * ⚠️ **失败分支也要给这三个字段**（`null` / `-1`），不能省。
       *
       * 省掉会让类型报错；而**用 `null` 而不是编一个默认值**，
       * 是为了让桥能把"组装失败"和"消息返回了 null"**区分开** ——
       * 这与整个排查的判据一致：不猜。
       */
      streamingProbe: {
        fromMessage: null,
        fromStorage: null,
        messageElapsedMs: -1,
        rawShape: '<catch>',
      },
    };
  }
}
function listenMainWorld(): void {
  window.addEventListener('message', (ev) => {
    const d = ev.data as
      | {
          __ns?: string;
          type?: string;
          url?: string;
          method?: string;
          path?: string;
          display?: string;
          video?: string;
          w?: number;
          h?: number;
          /** 主世界 `ssr-playinfo` 用 */
          firstSeen?: string;
          playurlBefore?: boolean;
          /**
           * `data` 里的流**是不是主世界自己注入进去的**（2026-10-29 加）。
           *
           * `ssrPlayinfo` 是 `__playinfo__` 的**同一个对象引用**，而注入会
           * `r.video_info = next` 原地替换 —— 所以上报的 `data` 里是注入后的完整流。
           * 上层必须靠这个标记区分「SSR 本来完整」与「被我们改成了完整」。
           */
          pgcPatched?: boolean;
          data?: unknown;
          user?: { uname?: string; face?: string | null; level?: number | null } | null;
          /** 主世界 `playurl-raw` 用 */
          json?: unknown;
          flags?: {
            define?: string;
            hadExisting?: boolean;
            playinfo?: string;
            hasInitialState?: boolean;
            readyState?: string;
          };
        }
      | undefined;
    if (!d || d.__ns !== NS) return;

    if (d.type === 'hello') {
      /**
       * 时序逻辑已下沉到 `src/content/isolated/hello-timing.ts`（S3.4 前置）。
       *
       * 那里把两条硬约束变成了可测的代码：
       *   1. 首发的 `cfg` 必须**同步**发出，不能等异步（2026-10-29 事故）
       *   2. `ready` 绝不回 `cfg`，否则无限回环 → Out of Memory（2026-10-26 事故）
       *
       * ## 首发值为什么不是写死的 `true`（2026-10-30，G5）
       *
       * 写死 `true` + 异步补 `false` 会留下一个窗口：开关其实关着时，
       * 主世界在这段窗口里的 `cfgEnabled` 是 `true`（诊断值说谎）。
       * 现在把**同步**的关闭标记读进来当首发值。
       *
       * ⚠️ 读标记本身也包在 try 里（`readProxyOffMarkSync` 内部已吞异常）；
       * 它在 `postMessage` 监听器的**同步路径**上，任何抛出都会让整条消息分支失效。
       * 判不了 → `null` → 放行（ADR 0020：不许把注入绑在异步通道上）。
       *
       * ⚠️ 不 await 返回的 promise —— 那正是第 1 条要避免的事。
       */
      void handleHello(d.flags, {
        reportQuality,
        tellMainWorld,
        readProxyOffSync: readProxyOffMarkSync,
        queryProxyStatus: () =>
          sendToBackground({ type: 'proxy/status' }).then((r) => {
            const st = r as { type?: string; enabled?: boolean } | null;
            if (st?.type !== 'proxy/status:ok') return null;
            return { enabled: st.enabled === true };
          }),
      });
      return;
    }

    if (d.type === 'ready') {
      /**
       * ⚠️ **不要在这里回 `cfg`。**
       *
       * 主世界收到 `cfg` 会回 `ready`，收到 `ready` 再回 `cfg` 就是无限回环。
       * 2026-10-26 因此出过 **Out of Memory**（视频页停留几十秒后页面崩溃，
       * 普通与 InPrivate 都会），根因是回环里每轮都夹带一份完整的 `__playinfo__`。
       *
       * 配置只下发一次（`hello` 那一次）。开关变化本来就靠刷新页面生效
       * （popup 上写着"刷新后生效"），不需要热切换通道。
       */
      return;
    }

    /**
     * ## 接住主世界的 PGC 门控阶段（2026-11-11 新增）
     *
     * `main-world.js` 的 `pgcPost(stage, detail)` 每退出一道门控就发一条，
     * 载荷里同时带两套枚举（**别混**）：
     *
     * | 字段 | 含义 | 例 |
     * | --- | --- | --- |
     * | `stage` | 事件类别 | `'skip'` / `'playview'` / `'error'` |
     * | **`lastStage`** | **注入链路停在哪一道门控** | **`'skip-no-rewrite-gate'`** / `'skip-disabled'` / `'patched'` |
     *
     * 这里取的是 **`lastStage`** —— 它才是回答"走到哪一步退出的"的那个值。
     * 取错成 `stage` 会让所有跳过都读成 `'skip'`，等于没观测。
     *
     * ⚠️ **这里必须 `return`**：`pgc` 消息不是 `ssr-playinfo`，落到下面会被
     * 当成基线载荷解析，污染 `PageState`。
     */
    if (d.type === 'pgc') {
      const lastStage = (d as { lastStage?: unknown }).lastStage;
      if (typeof lastStage === 'string' && lastStage) {
        pgcReloadTrace.mainWorldStage = lastStage;
      }
      /**
       * 修 pgc 事实死路径（T04.5）：`diagnostic-routes.ts` 注册了 pgc，但这里
       * 的 `return` 让消息永远走不到末尾的 `describeDiagnostic()`。保留 return
       * 的状态消费语义（不能落到基线解析），同时在此复用同一条脱敏文案写 diag。
       * 零新增消息类型、不改任何状态写入 —— 覆盖 PGC 首波/换流/门控的既有埋点。
       */
      const pgcNote = describeDiagnostic(d as { type?: string } & Record<string, unknown>);
      if (pgcNote !== null) reportQuality({ height: 0, note: pgcNote });
      return;
    }

    /**
     * 主账号基线（ADR 0014）。
     *
     * ⚠️ 这里**不判断"有没有数据"就收下**，而是把 `firstSeen` / `playurlBefore` 一起交给
     * `PageState` 判定 —— 因为页面在发过 playurl 之后自己写的那份 `__playinfo__`
     * 属于播放账号身份，拿它当基线会让对比永远显示"没有提升"。
     */
    if (d.type === 'ssr-playinfo') {
      const firstSeen =
        d.firstSeen === 'initial' || d.firstSeen === 'set' || d.firstSeen === 'none'
          ? d.firstSeen
          : 'none';
      const user =
        d.user && typeof d.user.uname === 'string'
          ? {
              uname: d.user.uname,
              face: typeof d.user.face === 'string' ? d.user.face : null,
              // 等级拿不到就是 null，UI 会退化成"只读"标签（不编数字）
              level: typeof d.user.level === 'number' ? d.user.level : null,
            }
          : null;

      pageState.applySsr({
        firstSeen,
        playurlBefore: d.playurlBefore === true,
        data: d.data ?? null,
        user,
      });

      /**
       * ## 首屏的 BV 号（2026-11-23，PLAN §3-D）
       *
       * PGC 页 URL 里只有 `ep…` / `ss…`，BV 只存在于页面数据里 ——
       * 首屏那份就在 `__playinfo__.result.arc.bvid`（实测 `BV1Xy4y1v7Mj`）。
       * 普通视频页 / 活动页在这里**什么都不做**：它们的 BV 在 URL 里，
       * 由 `panel-data.ts` 的 `buildBvState()` 每次取数现派生
       * （存进 `pageState` 会与 `pageKey` 一起漂，见 PLAN §3-A）。
       *
       * ## ⚠️ 位置：**必须在 `applySsr` 之后、`gateSsrPlayinfo` 之前**
       *
       * `gateSsrPlayinfo()` 在 `handledCid === cid`（第二次上报同一集）或
       * `alreadyTried` 时返回 `skip` → 下面 `return`。放在它**之后**的话，
       * 第二 / 第三次上报就永远走不到这里 —— 而那几次正是 `__INITIAL_STATE__`
       * 或 setter 补偿上报的时机，于是首屏 BV 可能一直拿不到。
       *
       * 放在 `applySsr` 之后是为了让"这一页已经登记了"先成立，
       * 避免出现"有 bvid 但没有 pageKey"的组合（`view()` 那时返回 `null`，
       * `bvid` 反正也读不到）。
       *
       * ⚠️ 只有 PGC 页会命中：其它类型的 `readBvidFromSsr()` 结果哪怕非 `null`
       * 也不该写 —— 但实测只有 PGC 的 SSR 里有 `arc`，所以这里不额外判页面类型
       * （多一个判据就多一处可能与 `parsePlayPage` 分裂的地方）。
       */
      const ssrBvid = readBvidFromSsr(d.data);
      if (ssrBvid !== null) pageState.setBvid(ssrBvid);

      /**
       * ## 主账号显示档案的回写（ADR 0025）—— **全项目唯一写入点**
       *
       * 目的：非播放页（首页 / 空间 / 收藏夹）点开 popup 时也能看到主账号昵称。
       * 那些页面没有 content script，昵称唯一的来源就是这份缓存。
       *
       * ## 为什么守卫放在 `savePrimaryProfile` 里而不是这里
       *
       * 这里能做的判断只有"`user` 非空"，而那条**不够**：
       * `ssr-playinfo` 走的是跨 world 通道，本侧**不校验 token**（见本文件
       * `listenMainWorld()` 的注释）—— 因为"主世界上报的内容只影响画质显示"。
       * 一旦它被持久化成"用户的账号"，页面脚本伪造一条消息就能把假昵称写进存储。
       *
       * 所以真正的闸门是「**同时读到真实的 `DedeUserID`**」，而 `mid` 只有这里
       * 能从 `document.cookie` 读到。`savePrimaryProfile()` 的签名**强制**调用方
       * 传 `mid`，拿不到的调用点根本写不出这段代码。
       *
       * ## `void` + 不 await
       *
       * 写缓存与画质显示完全无关，不该让它挡住后面 PGC 编排的同步路径。
       * 函数内部已经把所有异常吞掉了（返回 `false`），所以 `void` 是安全的。
       */
      if (user) {
        void savePrimaryProfile(user, readPrimaryMidFromCookie(document.cookie));
      }

      /**
       * PGC 的完整流编排（ADR 0020）—— **只做一次**。
       *
       * 两条分支：
       *   - 缓存命中 → 下发给主世界，让它同步注入；**不发请求、不刷新**
       *   - 缓存未命中 → 取流 → 写缓存 → 刷新一次（护栏在 `pgc-reload-plan.ts`）
       *
       * ## 为什么这里每一层判定都要落日志（2026-10-28 真机踩到）
       *
       * 真机现场：`cacheBytes=0`、`lastStage='boot'` —— 主世界从未收到 `cfg`，
       * 但**诊断页里一行 PGC 日志都没有**，于是无法判断是"消息没到 ISOLATED"
       * 还是"到了但判定没过"。三个 if 连着 return，静默得像什么都没发生。
       *
       * 现在每一层都报一句：`收到 SSR` / `不是 PGC 播放页` / `非试看` / `无 cid`。
       * **静默返回是这类 bug 的最大帮凶**（同一教训已踩过三次）。
       */
      const playInfo = parsePlayPage(location.href);
      reportQuality({
        height: 0,
        note:
          `[PGC] 收到 SSR playInfo=${String(!!d.data)} firstSeen=${firstSeen}` +
          ` page=${playInfo?.kind ?? 'none'}` +
          ` preview=${String(isPreviewSsr(d.data))}` +
          ` truncated=${String(isStreamTruncated(d.data))}` +
          ` cid=${readCidFromSsr(d.data) ?? 'none'}` +
          ` tried=${String(pgcCacheTried)}`,
      });

      /**
       * 门控链已下沉到 `src/content/isolated/ssr-gate.ts`（S3.4）。
       *
       * 原来这里是 5 个连着 `return` 的判定，**静默得像什么都没发生** ——
       * 2026-10-28 真机现场 `cacheBytes=0`、`lastStage='boot'`，诊断页里
       * 一行 PGC 日志都没有，无法判断是"消息没到"还是"到了但判定没过"。
       *
       * 现在每层退出都有名字（`describeSsrGate`），并逐个写进诊断日志。
       */
      const gate = gateSsrPlayinfo({
        pageKind: playInfo?.kind ?? null,
        cid: readCidFromSsr(d.data),
        handledCid: pgcHandledCid,
        alreadyTried: pgcCacheTried,
      });

      if (gate.kind === 'skip') {
        reportQuality({ height: 0, note: describeSsrGate(gate) });
        return;
      }

      // 通过门控 → 落状态：记住本集、标记"已试过"
      pgcHandledCid = gate.cid;
      pgcCacheTried = true;

      /**
       * 编排逻辑抽到 `orchestratePgc` —— 只服务整页加载。
       * SPA 切集由主世界在响应层拦 `/ogv/player/playview`（ADR 0023），不走这里。
       *
       * ⚠️ 第 3 个参数 `pgcPatched` 是 2026-10-29 加的关键判据：
       * 主世界在 setter 里注入成功后，`ssr-playinfo` 上报的 `data`
       * **已经是注入后的完整流**（同一对象引用被原地改过）。
       * 不传这个标记的话，ISOLATED 会把"自己的注入结果"误判成
       * "SSR 本来就是完整流"，于是走早退分支、永不 reload ——
       * 那就是「重开开关后卡在试看」。详见 `orchestratePgc` 里的长注释。
       */
      void orchestratePgc(gate.cid, d.data, d.pgcPatched === true);
      return;
    }

    /** 页面自己的 playurl 响应原文（播放账号身份）—— 用同一套解析器算能力 */
    if (d.type === 'playurl-raw') {
      pageState.applyPlayback(d.json ?? null);
      return;
    }

    /**
     * PGC 回调接管成功（S4，ADR 0041）：主世界 `pgcFetch` 取流 + 合并成功后回传。
     *
     * - **面板**：`applyPlayback` 直接喂 `{code:0,result}`（`parsePlayurl` 认识的形状；
     *   载荷是主世界在 PCDN 改写**之前**留的原文快照），画质卡不再停在「等待取流…」。
     * - **reload 决策**：`callbackTakeover = true` —— `orchestratePgc` 的入口与
     *   reload 决策点都会据此早退（见各处的 S4 注释）。
     * - **竞态覆盖**：若 `orchestratePgc` 已经跑完并记录了别的 `orchestrateExit`
     *   （比如 `'not-truncated-early-return'`），这里**覆盖**成 `'callback-takeover'`
     *   —— 埋点要反映"这一轮真正发生的事"：回调接管了，reload 决策已失效。
     */
    if (d.type === 'pgc-takeover-ok') {
      pgcReloadTrace.callbackTakeover = true;
      pgcReloadTrace.orchestrateExit = 'callback-takeover';
      pageState.applyPlayback(d.json ?? null);
      return;
    }

    /**
     * ## SPA 换集的**集身份**（BV 号）—— 2026-11-23，PLAN §3-C
     *
     * 主世界在读到 `/ogv/player/playview` 响应、`JSON.parse` 成功后**无条件**发这条
     * （只要 `data.arc.bvid` 合法），与它下面接着做的换流成败**完全解耦**。
     * 理由见 `ep-identity.ts` 的文件头：搭 `pgc-playview-stream` 有三条死路
     * （字段被 `sanitizeForCapability` 静默剥 / 8 处早退不发 / durl 降级出口压根不发）。
     *
     * ## ⚠️ 为什么放在 `pgc-playview-stream` **之前**（顺序有语义）
     *
     * 同一轮 `postMessage` 是**有序**的（主世界先发 ep-identity、后发 playview-stream
     * 或之后什么也不发）。放在前面让"这一集是谁"先落地，随后那条（如果有）
     * 只补能力 —— 与 `f29ccc1` 那次补报"先清后写"同一条纪律。
     *
     * 反过来放也没有正确性问题（两条消息写的是不同字段），但把**身份**排在前
     * 让读代码的人一眼看到"身份 → 能力"这个因果顺序。
     *
     * ## ⚠️ 边界校验必须做（不在这里手写，走 `parseEpIdentity`）
     *
     * 主世界 → ISOLATED 这条通道**不验 token**，页面脚本可以伪造一条；
     * 而 `bvid` 会被**复制进剪贴板**。所以校验在这里做一次，
     * 下游（`pageState` / `panel-data`）只信任类型，不许各处再 `?? ''` 兜底。
     */
    if (d.type === 'pgc-ep-identity') {
      const identity = parseEpIdentity(d);
      if (identity) {
        /**
         * ## ⚠️ 写序固定：**先** `setPageKey()`，**后** `setBvid()`
         *
         * `setPageKey()` 换 key 时会把 `bvid` 清回 `undefined`（"新 pageKey + 旧 bvid"
         * 是一个会被 `view()` 读到并**谎报成 ready** 的组合）。所以顺序反了会先写
         * 新 bvid、再被 key 变更清掉 —— 表现为"换集后 BV 一直读取中"。
         *
         * 而且 `setPageKey()` 在 key 未变时**直接 return**，这正好让"同一集重复
         * playview（换画质 / 播放器重发）"不误清 bvid —— 那条 `return` 在这里是**帮手**，
         * 不是要绕过的东西。所以 bvid 必须走**独立**的 `setBvid()`。
         *
         * 没有 `cid` 时不换 key（只写 bvid）：主世界发的是 `arc.cid ? String(…) : ''`，
         * 缺 cid 说明响应形状异常，那时换 key 无从谈起，但 bvid 依然可信。
         */
        if (identity.cid) pageState.setPageKey(pgcPageKeyForCid(identity.cid), 1);
        pageState.setBvid(identity.bvid);
        reportQuality({ height: 0, note: `[PGC] 换集身份已更新 bvid=${identity.bvid}` });
      }
      return;
    }

    /**
     * PGC 的 SPA 切集：主世界换完流后把新一集的能力送回来（ADR 0023 + 0024 的配套）。
     *
     * ## 为什么这条消息必须存在
     *
     * 切集时 `__playinfo__` **完全不重新赋值**，所以 `ssr-playinfo` 不会再来；
     * PGC 的请求也不走 `/x/player/…`，所以 `playurl-raw` 也不会来。
     * 没有这条消息，`pageState` 会永远停在这张标签页**首次加载**的那一集。
     *
     * ## 为什么先换 `pageKey`
     *
     * `applyPlayback()` 把能力记在"当前这一页"名下。切集后如果不先换 pageKey，
     * 新集的 4K 会被记到上一集头上 —— 之后切回去会显示一个错的画质，
     * 而且**不报错、不崩溃**，属于最难查的那类。
     *
     * 响应里只有 `cid`，而 `pageKey` 用的是 `ep:` / `ss:`。映射靠
     * `sessionStorage` 的 `pluma:pgc-ep:{ep_id} → cid`（由 `writePgcSessionCache` 写）。
     * 拿不到映射就退回用 `ep:{cid}`：数字对不上但不致命 ——
     * 下一次整页加载会用正确的 key 覆盖。
     */
    if (d.type === 'pgc-playview-stream') {
      const s = d as { cid?: string; result?: unknown };
      const cid = typeof s.cid === 'string' ? s.cid : '';
      if (cid && s.result) {
        pageState.setPageKey(pgcPageKeyForCid(cid), 1);
        pageState.applyPlayback({ code: 0, result: s.result });
        /**
         * 换集 → **清空加载观测**（T3）。
         *
         * PGC 切集是 SPA 内的动作，content script 不会重跑，采集器也不会重装。
         * 不清的话上一集的 host 统计会留在新一集名下：诊断页会指着一个这一集
         * 一条分片都没发过的线路说"当前线路"。计数与时间轴一起清，不留一半。
         */
        resetLoadingTrace();
        // 基线一起作废：换集后新集的 cid 与旧集不同，留着会让 playurl-tracks
        // 的兜底再清一次（与 handlePlayPageNavigation 同一条纪律）
        loadingTraceCid = null;
        loadingTraceIdentity = null;
        /**
         * ⚠️ **必须紧接着定原点**（2026-11-20，时间轴归零）。
         *
         * `resetLoadingTrace()` 的语义是"清空"，它把 `originT` 也清回 `0`
         * （= 不平移）。不补这一句的话，新一集的时间轴仍然是相对页面
         * `timeOrigin` 的绝对毫秒 —— 用户看到的第一行是 `55.62s` / `267.49s`
         * 这种大数（实测 `t=3229.65s` 与本集 `duration=1441s` 根本对不上），
         * 而它真正想说的是"这一集开播后第几秒"。
         *
         * 两条调用刻意分开：清空与"给新一集定起点"是两件事，
         * 详见 `markTraceOrigin()` 的注释。
         */
        markTraceOrigin(performance.now());
        /**
         * **主动推一次**：告诉同页的面板「加载观测已经换了，该重取」。
         *
         * ## 为什么必须是推送（2026-11-20 实测）
         *
         * 面板开着累计 900.4 秒、**0 次取数**；换集本身一条取数都不产生 ——
         * 只有用户手点 ⟳ 或「收起→再展开」才会重取。于是换集后鼠标快速移到
         * 侧边条（展开不看 ⟳），时间轴停在上一集、或只显示「下载视频片段」，
         * 拿不到「可以播放」「开始播放」这两行。
         *
         * ## 这不是轮询
         *
         * 项目硬纪律：**不许常驻定时器**（曾因此挂后台白屏）。这里只在"数据真的
         * 变了"的那一刻发一条消息，面板收到后才发 `loading-snapshot` 来取 ——
         * 没有 `setInterval`，也没有"每 N 毫秒看一眼"。
         *
         * ## 安全边界（与下面那条 `loading-snapshot` 应答同一条纪律）
         *
         * 这条消息里**只有类型名，不含任何数据**：快照仍由面板自己发
         * `loading-snapshot` 来取（应答侧只读内存）。页面脚本伪造它的最坏效果
         * 是让面板多做一次只读查询 —— 不扩大任何权限、不触发任何写操作。
         */
        window.postMessage({ __ns: NS, type: 'loading-changed' }, '*');
        // 播放器可能把 `<video>` 整个重建了（那时旧元素上的监听器再也不会触发）
        attachLoadingTraceVideo();
        reportQuality({ height: 0, note: `[PGC] 切集换流已记录 cid=${cid}` });
      }
      return;
    }

    // `patch` / `sb-ok` / `sb-error` 是**纯诊断**（只上报日志、不写状态），
    // 已收进 `diagnostic-routes.ts` 的路由表，由本函数末尾统一处理。

    // playurl 响应里的音频轨道清单 —— 确认 Hi-Res / 杜比轨有没有下发
    if (d.type === 'playurl-tracks') {
      const s = (
        d as {
          summary?: {
            audio?: { id: number; bw: number }[];
            video?: { id: number; h: number; codecid: number; bw: number }[];
            flac?: { id: number; bw: number; sampleRate: number } | null;
            dolby?: { id: number; bw: number; type: number }[] | null;
            /** 服务端标注：本视频提供杜比视界版本 */
            dolbyVision?: boolean;
          };
        }
      ).summary;
      if (!s) return;

      /**
       * SPA 换片 → **清空加载观测**（T3 同一条纪律的 `/video/` 版，2026-11-18）。
       *
       * B站合集 / 相关视频是 pushState 导航：页面不刷新、采集器不重装，
       * content.ts 也不追踪 `/video/` 的 pageKey —— cid 变化是唯一可观测信号。
       * 不清的话上一片（截图实测 48 次切换 / 时间轴滚到 26s+）会累加在新片名下。
       *
       * ## 两个时序陷阱（都实测过，别动）
       *
       * 1. **首次取流（`loadingTraceCid === null`）不许重置**：`loading-pane.ts`
       *    写明 `resetLoadingTrace()` 之后有意不补 `nav` 事件（补了会凭空多一条
       *    几分钟的空档）。首屏重置会把「页面开始加载 0.00s」清掉，时间轴起点
       *    变成 playurl 时刻 —— 每次加载的显示都会变样。
       * 2. **同 cid 不重置**：切画质也发 playurl（同 cid），时间轴继续累计
       *    是正确语义（同一次"本次加载"）。
       */
      const cidRaw = (d as { cid?: unknown }).cid;
      const cid = typeof cidRaw === 'string' ? cidRaw : '';
      /**
       * ## 2026-11-20 根治：cid 变 + **页面身份也变**才算换片
       *
       * 旧判据只看 `cid !== loadingTraceCid`。真机上用户没换视频、面板没关，
       * 8 条事件（nav / playurl / seg / canplay / playing）在播放中突然变 0 ——
       * 因为 B站在**同一页**还会为预加载 / 其它分 P 再发 playurl，cid 与当前片不同，
       * 却被当成了换片。这里加上身份判据：同一 `video:BV…:pN` 里的 cid 变化
       * （切画质、预加载下一集）**不清**已采到的数据。
       *
       * 真正的换片（合集 / 相关视频 pushState）身份一定变，`handlePlayPageNavigation`
       * 那条按身份的 reset 仍在；本分支作为"导航事件没来"的兜底也仍有效 ——
       * 那时 URL 已是新片，`loadingTraceIdentity` 还是旧片，身份判据照样成立。
       */
      const identity = playPageIdentity(location.href);
      const cidChanged = cid !== '' && loadingTraceCid !== null && cid !== loadingTraceCid;
      const identityChanged =
        identity !== null && loadingTraceIdentity !== null && identity !== loadingTraceIdentity;
      if (cidChanged && identityChanged) {
        // 与 PGC 换集（`:1094`）同一条纪律：SPA 换片是页内动作，采集器不会重装，
        // 不清的话上一片的线路统计与时间轴会留在新片名下。计数与时间轴一起清。
        resetLoadingTrace();
        /**
         * ⚠️ **紧接着定原点**（与 PGC 换集那条 `markTraceOrigin()` 同一纪律）。
         * 三处 reset 漏任何一处，那种换页方式的时间轴就不归零 —— 而"不归零"
         * 的表现是**看起来正常的**（一个 `267.49s` 的时间轴并不报错），
         * 所以漏了只能靠人肉对照集数与首行时刻才能发现。
         */
        markTraceOrigin(performance.now());
        // 数据换了就推一次，让面板重取（面板未挂载时这条消息没人听，无副作用）
        window.postMessage({ __ns: NS, type: 'loading-changed' }, '*');
        // 播放器可能把 `<video>` 整个重建了（那时旧元素上的监听器再也不会触发）
        attachLoadingTraceVideo();
      }
      if (cid) {
        loadingTraceCid = cid;
        loadingTraceIdentity = identity;
      }

      /**
       * 记录"本视频提供杜比视界"。
       *
       * ⚠️ 这是**视频能力**，不是"当前在播杜比视界"。
       * 所以只用在角标详情里，不进主文案。
       * 依据是 B站服务端的 `dash.dolby.vision` 布尔值，不是推断。
       */
      badgeState.dolbyVisionAvailable = s.dolbyVision === true;
      /**
       * ## 视频轨清单 → 角标（2026-11-28）
       *
       * 角标要按**档位**报（`id=80` → 1080P），不能只按 `<video>.videoHeight` 猜
       * （886 的裁切视频会被说成 720P）。这里把每条轨的 `{id, h}` 存下来供反查。
       *
       * ⚠️ 过滤 `id > 0 && h > 0`：主世界解析失败时会给 0，
       * 那种行留着只会让"同高度取最小 id"选到 0（表外 id → 退回像素高度，白存）。
       * ⚠️ **只存 id 与 h**，不要把 codecid / bw 也搬进来（见 `BadgeState.videoTracks`）。
       * ⚠️ 换片重置**不新增路径**：这个字段跟着同一条 playurl 消息更新，
       * 没收到新 playurl 前保持旧值 —— 与其它角标字段同一纪律。
       */
      badgeState.videoTracks = (s.video ?? [])
        .filter((t) => t.id > 0 && t.h > 0)
        .map((t) => ({ id: t.id, h: t.h }));
      paintBadge();

      // 一行日志：这次下发到底有哪些轨（拼接逻辑抽到 badge-input.ts，可单测）
      reportQuality({ height: 0, note: describeTracks(s) });
      return;
    }

    // HDR 状态：显示链路 + 视频通道 + 实际编码（视频 + 音频）
    if (d.type === 'hdr') {
      const h = d as {
        display?: string;
        video?: string;
        w?: number;
        h?: number;
        family?: string;
        profile?: string;
        frameRate?: number;
        canDecode?: string;
        audio?: string;
        audioFamily?: string;
        canPlayAudio?: string;
        vsb?: { total: number; active: number };
        asb?: { total: number; active: number };
        vDetail?: string;
        aDetail?: string;
      };

      /**
       * 写状态 + 两行诊断日志都抽到 `badge-input.ts` 了。
       *
       * 那里锁着两条踩过的规则（`h` 为 0 不清零、`'?'` 映射成 null），
       * 而它们原先埋在下面这 80 行里、没有任何测试。见该文件头注释。
       */
      applyHdrInput(badgeState, h);
      paintBadge();

      reportQuality({ height: 0, note: describeHdrInput(h, badgeState.dolbyVisionAvailable) });
      reportQuality({ height: h.h ?? 0, note: describeHdrPlayback(h) });

      // 逐条明细单独打一行，切换音质时看这个
      if (h.vDetail || h.aDetail) {
        reportQuality({
          height: 0,
          note: `轨道明细 视频[${h.vDetail ?? ''}] 音频[${h.aDetail ?? ''}]`,
        });
      }
      return;
    }

    // `codec` / `req` / `pgc` 也是纯诊断，同样交给末尾的路由表。

    /**
     * ── 纯诊断消息路由（S3.4）──
     *
     * `patch` / `sb-ok` / `sb-error` / `codec` / `req` / `pgc` / `festival`
     * 七条**只上报日志、不写任何状态**，统一在 `diagnostic-routes.ts` 里按 `type` 查表。
     *
     * ⚠️ `pgc` 因要消费 `lastStage` 而在前面有自己的分支（并在那里复用同一条文案
     * 写 diag）；`festival` 没有状态消费需求，**不设专门分支**，落到这里统一处理。
     *
     * ⚠️ 放在**最后**是刻意的：有状态写入的分支必须有机会先命中。
     * 若把它挪到前面，`ssr-playinfo` 等分支就不会被执行。
     *
     * ⚠️ 有状态写入的分支（ssr-playinfo / playurl-tracks / hdr）**不在表里** ——
     * 一旦混进去，"纯诊断"这个前提就破了。
     */
    const diagnosticNote = describeDiagnostic(d as { type?: string } & Record<string, unknown>);
    if (diagnosticNote !== null) {
      reportQuality({ height: 0, note: diagnosticNote });
    }
  });
}

/**
 * SPA 切集后，由 `cid` 推出这一集的 `pageKey`。
 *
 * ## 为什么优先用 URL 而不是反查映射
 *
 * `sessionStorage` 里只有 `pluma:pgc-ep:{ep_id} → cid`（正向），反查要遍历所有键。
 * 而 **SPA 切集时 `location.pathname` 会立刻更新**（ADR 0023 实测：点「第 8 集」后
 * URL 变了、`arc.cid` 还是第 7 集的）。所以 URL 是最直接的来源。
 *
 * 只有 URL 解析不出 ep/ss 时，才退回用 `cid` 当 key ——
 * 数字虽然对不上 `ep:` 前缀，但至少能保证"切到新集后旧能力被清空"，
 * 下一次整页加载会用真正的 key 覆盖。
 */
function pgcPageKeyForCid(cid: string): string {
  const info = parsePlayPage(location.href);
  if (info?.kind === 'pgc') {
    if (info.epId) return `ep:${info.epId}`;
    if (info.seasonId) return `ss:${info.seasonId}`;
  }
  return `ep:${cid}`;
}

/**
 * 时长已经够，但画质可能没到顶 —— 再试一次取流，更好才替换。
 *
 * ## 它只处理"时长够了"的集数
 *
 * 调用点在 `orchestratePgc` 里 `isStreamTruncated(...) === false` 之后。
 * 会员老番（只给 361 秒试看）走的是**另一条路径**，永远到不了这里 ——
 * 所以这个函数**不可能**让老番掉回试看。
 *
 * ## 为什么"不更好"时不写缓存
 *
 * `PGC_CACHE_MAX` 只有 8 条 LRU。如果每集都取、都写，一堆"取回来一样"的
 * 条目会把真正有价值的 4K 缓存挤出去，于是下次进同一集又要再取 —— 恶性循环。
 *
 * **没升级成功就不写缓存**，这是这条新路径能常驻的前提。
 *
 * ## 为什么失败要静默
 *
 * 这条路径是"锦上添花"：失败了用户仍能看完整集，只是画质停在 SSR 给的那档。
 * 弹错误提示反而让人以为坏了。
 *
 * @param cid     章节 id
 * @param ssrInfo SSR 里的 `video_info`（已含当前下发的流）
 * @returns `true` 表示已发起刷新（调用方该立刻 return）；`false` 表示不动
 */
async function tryUpgradeForQuality(cid: string, ssrInfo: unknown): Promise<boolean> {
  /**
   * S4（ADR 0041）：回调接管已成功 → 画质补取（以及它可能触发的 reload）不再需要。
   * 这是 orchestratePgc 决策点①的二次检查；决策点②在 cache-nosync 分支里。
   */
  if (pgcCallbackTakeover()) return false;

  const currentH = maxVideoHeight(ssrInfo);

  /**
   * SSR 里连一条带高度的视频轨都没有 → 判不了"当前拿到什么"，
   * 也就无从比较。这种集数（纯 durl / 结构异常）保持原样，不冒险。
   */
  if (currentH <= 0) return false;

  /**
   * 重刷护栏：本会话已为这一集刷过一次就不再取。
   *
   * 与 `prepareFullStream` 共用同一个 guard key —— 一个集数在本会话里
   * 最多因"填充"刷一次，不管是时长原因还是画质原因。否则两条路径各自
   * 刷一次，用户会看到两次闪屏。
   */
  const guardKey = GUARD_KEY_PREFIX + cid;
  let alreadyTried = false;
  try {
    alreadyTried = isAlreadyTried(parseGuard(sessionStorage.getItem(guardKey)), Date.now());
  } catch {
    /* 读不到就当没试过 */
  }
  if (alreadyTried) return false;

  // 第二参照：当前 SSR 流的时长（接口缺 timelength 时兜底）
  const expectedMs = expectedDurationMs(ssrInfo);
  const outcome = await fetchPgcPlayurl(cid, buildPlayurlUrl(cid), expectedMs);
  if (outcome.kind !== 'ok') {
    if (outcome.kind === 'truncated') {
      reportQuality({
        height: 0,
        note: '[PGC] 画质补取拿到的是截断流（试看），不替换、不写缓存',
      });
      return false;
    }
    reportQuality({
      height: 0,
      note: `[PGC] 画质补取失败（${outcome.kind === 'denied' ? `code=${outcome.code}` : outcome.detail}），保持现有画质`,
    });
    return false;
  }

  if (!isBetterStream(currentH, outcome.result)) {
    reportQuality({
      height: 0,
      note: `[PGC] 补取到的画质不高于现有 ${String(currentH)}p —— 不替换`,
    });
    return false;
  }

  const fetchedH = maxVideoHeight(outcome.result);
  const merged = mergeVideoInfo(ssrInfo, outcome.result);
  if (!merged) {
    reportQuality({ height: 0, note: '[PGC] 补取有更高画质但合并不出可用字段，保持现有' });
    return false;
  }

  /**
   * 走到这里才写缓存 —— **只有真正要用的那份才进 LRU**。
   * 入口已用长度闸拦过截断流（G1），这里再防御一次：写缓存是不可逆动作。
   */
  if (!shouldPersistPgcCache(merged, expectedMs, await readStreamingIdentity())) {
    reportQuality({
      height: 0,
      note: '[PGC] 补取结果不可写缓存（截断流，或取流身份 = 浏览器登录态）',
    });
    return false;
  }
  await writePgcCache(cid, merged);
  const epFromUrl = parsePlayPage(location.href);
  writePgcSessionCache(cid, merged, epFromUrl?.kind === 'pgc' ? epFromUrl.epId : null);

  reportQuality({
    height: 0,
    note: `[PGC] 补取到更高画质 ${String(currentH)}p → ${String(fetchedH)}p，刷新生效`,
  });
  reloadWithGuard(cid, `画质可从 ${String(currentH)}p 提升到 ${String(fetchedH)}p`);
  return true;
}

/**
 * PGC 完整流编排：**一条 cid 走一遍**（**只服务整页加载**，见 ADR 0023）。
 *
 * ## ⚠️ SPA 切集不走这里
 *
 * 曾以为切集会走 `__playinfo__` 的 setter，于是加过 `epchange` 通知链路。
 * 真机验证推翻了它：**切集后 `__playinfo__` 完全不重新赋值**，setter 不被调用
 * （实测切到 `ep341210` 后 `arc.cid` 仍是上一集的 `248742156`）。
 *
 * 切集改由主世界在**响应层拦截 `/ogv/player/playview`**、当场换成完整集 durl
 * 处理（ADR 0023）—— 那条路用户完全无感，不需要 reload。
 *
 * 所以这个函数**只负责整页加载**：缓存命中就下发（主世界在 setter 里同步注入），
 * 未命中就取流 + 刷一次。
 *
 * ## 两条分支
 *
 *   - **缓存命中** → 写同步通道 + 异步下发（后者兜底，前者才是关键路径）
 *   - **缓存未命中** → 取流 → 写缓存 → **立刻刷**（护栏见 `pgc-reload-plan.ts`）
 *
 * @param cid     章节 id
 * @param ssrData 主世界报来的 SSR 数据（用于判断是否真的需要完整流）
 */
async function orchestratePgc(
  cid: string,
  ssrData?: unknown,
  ssrWasPatchedByUs: boolean = false,
): Promise<void> {
  /**
   * S4（ADR 0041）：回调接管已经成功 → 面板数据已由 `pgc-takeover-ok` 分支喂过，
   * 这里不再取流、不再 reload（护栏计数也不动）。
   *
   * ## ⚠️ 时序：这条早退**常常接不住**，别指望它
   *
   * `orchestratePgc` 由 `ssr-playinfo` 触发（SSR 赋值，真机 ~673ms），而回调结果
   * ~900ms 才到 —— 本标志此刻多半还是 `false`。真正兜底的是：
   *   1. 下面 reload 决策点（`tryUpgradeForQuality` / cache-nosync 分支）的**第二次检查**；
   *   2. 竞态语义：orchestratePgc 跑完之后消息才到 → 允许旧链路已完成的结果保留
   *      （`prepareFullStream` 有 `alreadyTried` 护栏、`reloadWithGuard` 有 ADR 0030
   *      护栏，重复一次 reload 不会坏数据），但消息分支会覆盖 `orchestrateExit`。
   */
  if (pgcCallbackTakeover()) {
    pgcReloadTrace.orchestrateExit = 'callback-takeover';
    return;
  }

  const playInfo = parsePlayPage(location.href);
  const epId = playInfo?.kind === 'pgc' ? playInfo.epId : null;

  pgcReloadTrace.orchestrateCalls += 1;
  pgcReloadTrace.cid = cid;
  pgcReloadTrace.orchestrateExit = 'pending';

  /**
   * ## 只需浏览的集数不必取流，但**仍要记录它拿到的画质**
   *
   * 免费集 / 主账号本来就有权益的集数，SSR 流长度与 `timelength` 相符 ——
   * 注入完整流没有收益，反而可能把高清换成缓存里的旧 qn。
   *
   * ## ⚠️ 这里必须 `applyPlayback`（2026-10-29 真机发现）
   *
   * 原来此处直接 `return`，什么也不记。而 popup §2.3 的徽章只读
   * `pageState.playback`，它此前只在 `prepareFullStream` 里被填充 ——
   * 于是**免费集的 popup 永远显示「等待取流…」**，用户看到的和"插件没生效"一模一样。
   *
   * 真机现场（ep3854815）：`play_video_type=whole`、`timelength=1168405`、
   * `dash.duration=1169`、实际播放 3840×2160 —— 画质完全正常，
   * 但 popup 里一个徽章都不会有。**这是同一个用户反馈的另一种成因。**
   *
   * 这份 SSR 数据本身就是**页面在播放账号身份下拿到的响应**（DNR 已换 Cookie），
   * 所以它可以如实代表"播放账号这次拿到了什么"。
   */
  const ssrTruncated = ssrData !== undefined ? isStreamTruncated(ssrData) : true;
  pgcReloadTrace.ssrPatchedByUs = ssrWasPatchedByUs;
  pgcReloadTrace.ssrTruncated = ssrData !== undefined ? ssrTruncated : null;

  /**
   * ## 按**这一轮观测到的结果**更新刷新护栏（ADR 0030 方案 c，2026-10-30）
   *
   * 这是方案 c 的全部落点：护栏不再只记"刷了几次"，而是在每轮加载时
   * 先问一句「**上一轮那次刷新，到底成了没有**」，再决定护栏怎么变。
   *
   * | 观测 | `outcome` | 护栏 |
   * | --- | --- | --- |
   * | 流是我们注入的 | `injected` | **清掉**（成了，护栏无意义） |
   * | 本来就完整（免费集/已到顶） | `native-complete` | **清掉** |
   * | 仍截断 | `still-truncated` | 保留，允许再刷（上限 2） |
   * | `ssrData` 没到 / 判不了 | `unknown` | **维持原样**（不清也不消耗） |
   *
   * ### 为什么放在 `canSkipPgcInjection` **之前**
   *
   * 清护栏必须在下面所有分支之前完成 —— 包括那个早退分支。
   * 否则「刷了且成功」的集数会因为早退而永远轮不到清护栏，
   * 下一次 F5 又被一条本该消失的护栏挡住（这就是 ADR 0030 表里第 2/3/4 条）。
   *
   * ### 为什么 `unknown` 不清
   *
   * `ssrData === undefined` 意味着这个信号没到（主世界没上报 / 页面形态不同）。
   * 那时「清掉」= 在没有任何证据的情况下放开重试；ADR 0020 的口径是
   * **判不了就放行注入**，而不是"判不了就清护栏"。两者方向不同，别混。
   */
  const roundOutcome: PgcRoundOutcome =
    ssrData === undefined
      ? 'unknown'
      : ssrWasPatchedByUs
        ? 'injected'
        : ssrTruncated
          ? 'still-truncated'
          : 'native-complete';
  applyGuardDecisionForRound(cid, roundOutcome);

  if (
    ssrData !== undefined &&
    canSkipPgcInjection({ pgcPatchedByUs: ssrWasPatchedByUs, truncated: ssrTruncated })
  ) {
    const ssrInfo = readSsrVideoInfo(ssrData);
    if (ssrInfo) pageState.applyPlayback({ code: 0, result: ssrInfo });

    /**
     * ## ⚠️ 「流够长」不等于「画质到顶」（2026-10-29 真机修的第二个 bug）
     *
     * 上面那条 `isStreamTruncated` 只回答**时长**问题。而真机实测证明了
     * 另一个独立的问题：**限免 / 免费集的流是完整的，但画质没到顶。**
     *
     * ```
     * ep733317（限免集）
     *   dash:          80@1080 64@720 32@480 16@360   ← 服务端只下发到 1080
     *   timelength     1075582ms vs dash.duration 1076s ← 相符，不算截断
     *   accept_quality [125,122,120,112,80,...]         ← 内容有 HDR/4K/1080P+
     *   播放账号取流    最高 2160，含 125/120/112        ← 本来能拿到
     * ```
     *
     * 于是用户看到的是「画质菜单里能选 4K/HDR，选了没反应」——
     * 因为**播放账号压根没去取**。
     *
     * ## 为什么在这里再取一次流，而不是用 `accept_quality` 预判
     *
     * `accept_quality` 只说明"内容提供哪些档"，不说明"实际能取到哪些"。
     * 拿它预判会引入「漏取」风险 —— 而漏取正是当前这个 bug 的形态。
     * **取一次、比结果，事实说话**：`isBetterStream()` 只在严格更高时才返回 `true`。
     *
     * ## 为什么这不会拖累会员老番
     *
     * 会员老番（只有 720P）走的是**上面那条截断路径**，根本到不了这里 ——
     * 这里只处理"时长已经够了"的集数。所以「老番掉回试看」不可能发生：
     * `isStreamTruncated` 那条路一个字节都没改。
     */
    if (ssrInfo && (await tryUpgradeForQuality(cid, ssrInfo))) {
      pgcReloadTrace.orchestrateExit = 'quality-upgrade-reload';
      return;
    }

    /**
     * ## ⚠️ 方向 B 卡住的第一现场就在这里（2026-10-29 定位）
     *
     * 「流够长」→ 直接 `return`，**根本不会往下走到 cache 分支**，
     * 于是 `shouldReload` 永远不被调用 → `pluma:pgc-reload` 从来没被写过
     * （真机证据：三个 pgc-* key 里唯独没有它）。
     *
     * ## 为什么「流够长」这个判据在第二趟必然成立
     *
     * `ssr-playinfo` 上报的是 `ssrPlayinfo`，而它是 setter 里
     * `ssrPlayinfo = v` 记下的**引用**（`main-world.js:363`）。
     * 紧接着同一个 setter 里 `pgcPatchPlayinfo(v)` 会执行
     * `r.video_info = next`（`main-world.js:959`）—— **原地替换**。
     *
     * 引用是同一个，所以 ISOLATED 侧收到的 `ssr-playinfo.data` 里
     * 已经是**注入后的完整流**，不是原始试看：
     *
     * ```
     * 第一趟（无缓存）  ssr-playinfo 里的 dash.duration = 180   → isStreamTruncated = true  → 走 cache 分支 ✅
     * 第二趟（有缓存）  ssr-playinfo 里的 dash.duration = 1166  → isStreamTruncated = false → 早退 ❌
     * ```
     *
     * **注入越成功，这条路径越进不去。** 这才是方向 B 的真因 ——
     * 不是"注入失败"，是"注入成功了，于是判据认为不需要再管它"。
     *
     * ## 为什么不能简单删掉这个 `return`
     *
     * 它对**首访免费集**是必需的：SSR 本身就是完整流（`play_video_type: whole`），
     * 再取一次流纯属浪费，且可能把已到顶的画质换成缓存里的旧 qn。
     * 所以判据要保留，但要**排除"这份 SSR 是我们自己注入出来的"**这种情况。
     */
    reportQuality({
      height: 0,
      note: '[PGC] 流长度与 timelength 相符 —— 无需注入',
    });
    pgcReloadTrace.orchestrateExit = 'not-truncated-early-return';
    pgcReloadTrace.lastReason =
      'SSR 流够长（可能是自己注入的结果），未进入 cache 分支，因此不会 reload';
    return;
  }

  const cached = await loadCachedVideoInfo(cid);

  /**
   * 第二参照：这一集的预期总时长（SSR 的 `timelength`）。
   *
   * ## ⚠️ 必须和写入侧用**同一个** `expectedMs`（2026-10-30 补）
   *
   * `shouldWritePgcCache(merged, expectedMs)` 早就用 `expectedDurationMs(ssrVideoInfo)`
   * 兜底了，但下面两处读取判据（本函数的 `cachedUsable` 与 `isSyncCacheUsable` 调用）
   * 当时都没传 —— 同一份数据在**写入口**被判"截断"拒写，
   * 在**读取口**却被判"可用"放行。
   *
   * 触发条件：接口缺 `timelength` → `isTruncatedVideoInfo` 的 `refMs` 两边都是 0
   * → 直接 `return false`（判不截断）→ 一份 180 秒的试看流被当成可用缓存
   * → `hadSync = true` → 不刷新 → **永远 180 秒**。
   *
   * ## 为什么直接从 `ssrData` 取，而不是沿用上面那个 `ssrInfo`
   *
   * 上面 `const ssrInfo = readSsrVideoInfo(ssrData)` 在 `if (...)` 块里（早退分支），
   * 走到这里的只有一种情况：`ssrData === undefined`。而 `expectedDurationMs(null) === 0`
   * —— 即"没有第二参照"，行为与修复前一致。为了不把那个变量提到块外（会在
   * 「undefined 时 `ssrInfo` 是 null」这件事上制造歧义），这里重取一次。
   * 两者**逐字同一个表达式**，口径不会漂。
   */
  const cachedExpectedMs = expectedDurationMs(readSsrVideoInfo(ssrData));

  /**
   * ## 读取侧校验：丢弃已被污染的旧缓存（2026-10-29 加，问题 5 的「治存量」）
   *
   * ### 为什么光修写入侧不够
   *
   * 写入侧的校验只对**以后**写进去的缓存生效。但用户机器上**已经**躺着
   * 旧版本写进去的坏数据（`storage.local` 的 LRU 是 8 条、TTL 100 分钟；
   * `sessionStorage` 同样 100 分钟）。不在这里拦，那些用户要等 TTL 过期才自愈。
   *
   * 这里把它当成"没有缓存"处理 —— 落到后面的取流分支，重新取一次。
   * 取回来的如果是完整流就正常写入；如果仍是试看流，写入侧的校验（见
   * `prepareFullStream`）会拒绝写，也不会刷新。
   *
   * ### 为什么判据用 `isVideoInfoTruncated` 而不是"有没有 dash"
   *
   * 完整集也可能是**纯 durl**（`fnval=0` 的老路，单段 durl 且长度 = timelength）。
   * 拿"有没有 dash"当判据会把那种合法缓存误杀，导致每次都重新取流。
   * 长度判据对两种形态都成立。
   *
   * ### ⚠️ 必须带 `expectedMs`（2026-10-30）
   *
   * 不带的话，接口缺 `timelength` 时 `isTruncatedVideoInfo` 判不出截断
   * （`refMs === 0` 直接放行），旧版本写进去的 180 秒试看流会被当可用缓存。
   * 用法与写入侧 `shouldWritePgcCache(merged, expectedMs)` 对齐。
   */
  const cachedUsable = cached !== null && !isVideoInfoTruncated(cached, cachedExpectedMs);
  if (cached !== null && !cachedUsable) {
    reportQuality({
      height: 0,
      note: '[PGC] 缓存里的流短于 timelength（旧版本写入的试看流），**丢弃并重新取流**',
    });
    pgcReloadTrace.lastReason = '缓存是截断流，已丢弃';

    /**
     * ## 作废刷新护栏（2026-10-29 加，问题 5 的「坏缓存自愈」）
     *
     * ### 为什么要清
     *
     * 护栏（`pluma:pgc-reload:<cid>`）的语义在 2026-10-30 由 ADR 0030 方案 c 改写为
     * 「记刷之后成了没有」：上限 `MAX_RELOAD_ATTEMPTS = 2`，且**一旦观测到已达目标
     * 就清掉**。下面这段话记录的是改造**之前**（上限 1、只记次数）的场景，
     * 保留它是为了说明「坏缓存自愈」这个补丁为什么存在 ——
     * 它在 c 之内仍然有效（c 的清护栏是"按结果"，这里的是"按坏数据被丢弃"，
     * 两条互补，都会让护栏不再挡住一次合法重试）。
     *
     * 坏缓存打破了这个假设：
     *
     * ```
     * 第 1 轮  坏缓存 → hadSync=true → 不刷新（老 bug），但 guard 已被写
     * 第 2 轮  坏缓存被识别 → 想刷 → alreadyTried=true → **拒绝**
     *         → reloadIssued: 0、duration 停在 180，且没有任何提示
     * ```
     *
     * 真机证据：guard 的 `at` 比这次加载只早 2.4 分钟（TTL 是 10 分钟），
     * 也就是**上一轮**留下的、仍然有效，于是把这一轮的合法刷新挡掉了。
     *
     * ### 为什么这是一个安全的方向
     *
     * 护栏防的是「**同一个失效原因**反复刷新」。而"缓存内容坏"这个原因
     * **已经被这里处理掉了**（丢弃 + 重新取流），下次刷新是不同原因驱动的。
     *
     * ### 为什么不会变成无限刷新
     *
     * 因为 `prepareFullStream` 里的 `shouldWritePgcCache()` 闸在刷新**之前**：
     *
     * ```
     * 丢弃坏缓存 → 清护栏 → 取流
     *   ├─ 好流   → 写缓存 → reload → 第 2 趟 setter 有数据 → 注入成功（1 次，结束）
     *   └─ 仍试看 → shouldWritePgcCache=false → return，**不写也不刷** → 终止
     * ```
     *
     * 最坏是"用户每次手动刷新多一次取流请求"，**不会自动循环**。
     *
     * ⚠️ **只在这里清**：`hadSync === false` 另有"正常首访第二趟"这个成因，
     * 那种情况下护栏是对的，清掉会削弱它。详见 `shouldResetGuardForBadCache`。
     */
    if (shouldResetGuardForBadCache(true)) {
      const guardKey = GUARD_KEY_PREFIX + cid;
      try {
        sessionStorage.removeItem(guardKey);
        reportQuality({
          height: 0,
          note: '[PGC] 已作废本集的刷新护栏（坏缓存已丢弃，允许重新取流后刷新）',
        });
      } catch {
        /* sessionStorage 不可用：清不掉就算了，护栏仍会拦住刷新，只是不自愈 */
      }
    }
  }

  if (cachedUsable) {
    /**
     * ## 先看 `sessionStorage` 里**本来**有没有这份缓存
     *
     * 两个存储的生命周期不同：
     *   - `storage.local`：跨标签页、跨会话，有 LRU —— `loadCachedVideoInfo` 读它
     *   - `sessionStorage`：只活在这个标签页会话里，但**能被主世界同步读**
     *
     * 主世界注入必须在 `__playinfo__` 被赋值那一刻同步完成（`createPlayer` 紧跟其后
     * 0~2ms）。它只能读 `sessionStorage` —— 异步通道太慢。
     *
     * 真机实测（2026-10-28，ep3854815）：
     * ```
     * 第一趟（storage.local 命中、sessionStorage 空）
     *   ssAt 613 → patchedAt 1842     差 1229ms → 播放器已用 180 秒数据建好 → dur 180
     * 第二趟（sessionStorage 命中）
     *   ssAt 476 → patchedAt 478      差 2ms    → 同步注入成功 → dur 1169 / 3840×2160
     * ```
     *
     * **所以「`storage.local` 有、`sessionStorage` 没有」这个状态一定会失败**，
     * 必须写完同步缓存后**刷一次**进第二趟。这正是原来缺的那一步 ——
     * 旧代码在这里直接 `return`，用户就永远停在 180 秒试看，
     * 而试看状态下切 4K 找不到轨 → "切换失败"。
     */
    /**
     * 现在改成**内容校验**：键在但内容是截断流 → 等同没有 → 走"写完同步缓存再刷一次"。
     * 判据与 `cachedUsable` 用同一个（长度，不是"有没有 dash"）。
     *
     * ⚠️ **必须与 `cachedUsable` 传同一个 `cachedExpectedMs`**（2026-10-30）。
     * 两处判据一旦漂开，就会出现"上面判可用、下面判不可用"的中间态：
     * 缓存被下发进 `cfg`，但同时 `hadSync=false` 触发一次多余刷新 ——
     * 最坏情况是刷完进第二趟、判据又翻转，用户看到的是无谓的闪屏。
     *
     * 校验逻辑抽在 `isSyncCacheUsable()` 里（纯函数，有单测）——
     * 这个文件是 WXT 入口，**零单测覆盖**，写在这里等于没有守卫。
     */
    let hadSync = false;
    try {
      hadSync = isSyncCacheUsable(sessionStorage.getItem('pluma:pgc-vi:' + cid), cachedExpectedMs);
    } catch {
      /* sessionStorage 被禁用 → 当作没有 */
    }
    pgcReloadTrace.hadSync = hadSync;

    // 写同步通道 + 异步下发（后者兜底，前者才是关键路径）
    writePgcSessionCache(cid, cached, epId);
    /**
     * ## ⚠️ `enabled` 必须是**真实的开关值**，不能写死 `true`（2026-10-29 修 R1）
     *
     * 这里原来写死 `enabled: true`。当时的想法是"能走到 cache 分支说明有缓存，
     * 有缓存说明之前取流成功过，也就是开关开着" —— **这个推理不成立**：
     * 缓存是**上一次**开关开着时写下的，用户完全可能之后关掉开关再刷新。
     *
     * 后果有两条：
     *   1. 主世界 `cfgEnabled` 被推成 `true` → 第二道门控失效
     *      （第一道 `localStorage` 标记仍然拦得住，所以不致命）
     *   2. **更麻烦的**：真机排查时 `lastCfgEnabled: true` 会让人以为
     *      "消息通道报的是开"，从而去错误的方向找原因。
     */
    window.postMessage(
      {
        __ns: NS,
        type: 'cfg',
        token: CHANNEL_TOKEN,
        enabled: proxyEnabledKnown ?? true,
        pgcVideoInfo: cached,
      },
      '*',
    );
    reportQuality({
      height: 0,
      note: `[PGC] 命中缓存并下发（cid=${cid} 时长=${String(cached.timelength ?? 0)} 同步缓存原有=${String(hadSync)}）`,
    });

    /**
     * `sessionStorage` 本来就有 → 主世界在 setter 里已经同步注入成功，什么都不用做。
     * 本来没有 → 这一趟必然错过注入窗口，刷一次进第二趟。
     */
    if (!hadSync) {
      const guardKey = GUARD_KEY_PREFIX + cid;
      let alreadyTried = false;
      try {
        alreadyTried = isAlreadyTried(parseGuard(sessionStorage.getItem(guardKey)), Date.now());
      } catch {
        /* 读不到就当没试过 */
      }
      const verdict = shouldReload({ alreadyTried, hasStream: true });
      pgcReloadTrace.shouldReloadCalls += 1;
      pgcReloadTrace.shouldReloadArgs = { alreadyTried, hasStream: true };
      pgcReloadTrace.shouldReloadVerdict = verdict;
      if (verdict) {
        /**
         * S4 决策点②的二次检查（ADR 0041）：orchestratePgc 跑到一半时回调才成功
         * —— 面板已由消息分支喂过，不必再刷。竞态语义：允许旧链路走到这里
         * （护栏都还在），但此刻标志已真 → 直接早退，reload 不发。
         */
        if (pgcCallbackTakeover()) {
          pgcReloadTrace.orchestrateExit = 'callback-takeover';
          return;
        }
        pgcReloadTrace.orchestrateExit = 'cache-nosync-reload';
        reloadWithGuard(cid, `同步缓存刚写好（cid=${cid}），刷新进第二趟`);
      } else {
        pgcReloadTrace.orchestrateExit = 'cache-nosync-no-reload';
        pgcReloadTrace.lastReason = '同步缓存刚写好但本会话已刷过一次';
        reportQuality({
          height: 0,
          note: '[PGC] 同步缓存刚写好但本会话已刷过一次，不再刷新',
        });
      }
    } else {
      /**
       * `hadSync === true` → 按 ADR 0020 的设计**不该刷新**：
       * 主世界在 setter 里已经同步注入成功，播放器读到的就是完整流。
       *
       * ⚠️ 但真机上出现过"注入了却还是 180 秒"，所以这里把 `hadSync` 记进快照，
       * 排查时一眼能看出是不是走了这条"设计上正确但实际没用"的路。
       */
      pgcReloadTrace.orchestrateExit = 'cache-hadsync-no-reload';
      pgcReloadTrace.lastReason =
        '同步缓存本来就有（hadSync=true），按 ADR 0020 设计不刷新；若播放器仍是试看，说明注入没被播放器采用';
    }
    return;
  }

  /**
   * 取流前的预判：**只看"这一集是不是已经试过了"**。
   *
   * 这里不能判 `active` / `hasStream` —— 两个值此刻都还不知道
   * （`hasStream` 要等取流回来；`active` 依赖异步的 `page/activate`）。
   * 真正的刷新判定在 `prepareFullStream` 内部，那里 `hasStream` 是真的。
   */
  const guardKey = GUARD_KEY_PREFIX + cid;
  let alreadyTried = false;
  try {
    alreadyTried = isAlreadyTried(parseGuard(sessionStorage.getItem(guardKey)), Date.now());
  } catch {
    /* 读不到就当没试过 */
  }
  if (alreadyTried) {
    reportQuality({
      height: 0,
      note: '[PGC] 这一集本会话已刷过一次，不再取流',
    });
    return;
  }

  await prepareFullStream(cid, ssrData ?? null);
}

/**
 * 把 `guardActionForOutcome()` 的决策落到 `sessionStorage`（ADR 0030 方案 c）。
 *
 * ## 为什么需要一个"执行器"
 *
 * `pgc-reload-plan.ts` 里只有**纯函数**（决策），真正动存储的必须留在入口 ——
 * 那是既有分层（判断在 isolated/core，副作用在 entrypoints）。
 * 这个函数就是两者之间唯一的桥。
 *
 * ## 三个分支各自的动作
 *
 * | `guardActionForOutcome()` | 这里做什么 |
 * | --- | --- |
 * | `'clear'` | `removeItem` —— 已达目标，本集本会话不再需要护栏 |
 * | `'retry'` | **什么都不做**：保留现有 attempts，让 `isAlreadyTried` 自己判 |
 * | `'keep'` | **什么都不做**：判不了就不改变状态 |
 *
 * ⚠️ `'retry'` 不在这里 +1。次数只在**真的要刷**的那一刻（`reloadWithGuard`）增长 ——
 * 那才是"这一次尝试发生了"。在这里 +1 会把"观测到还没成"当成"又刷了一次"，
 * 观测次数与尝试次数就混了。
 *
 * ## 永不抛错
 *
 * `sessionStorage` 在隐私模式 / 配额满时会抛。这个函数跑在页面加载的关键路径上，
 * 抛出去会让整条 PGC 编排中断 —— 比"护栏没清掉"严重得多。
 * 清不掉的最坏后果只是下次多等一个 TTL，不是功能消失。
 */
function applyGuardDecisionForRound(cid: string, outcome: PgcRoundOutcome): void {
  const action = guardActionForOutcome(outcome);
  pgcReloadTrace.lastGuardOutcome = outcome;
  pgcReloadTrace.lastGuardAction = action;

  if (action !== 'clear') return;

  const guardKey = GUARD_KEY_PREFIX + cid;
  try {
    const had = sessionStorage.getItem(guardKey) !== null;
    sessionStorage.removeItem(guardKey);
    if (had) {
      pgcReloadTrace.guardClearedByOutcome += 1;
      reportQuality({ height: 0, note: `[PGC] 本轮已达目标（${outcome}），清除刷新护栏` });
    }
  } catch {
    // 清不掉不影响本轮结论，只是那条护栏会多留一个 TTL
  }
}

/**
 * 记进度 → 写护栏 → reload。
 *
 * 抽出来是因为"取流后刷"永远要做同样三件事，
 * 而其中**写护栏**这一步失败就意味着刷新循环，不允许多处各写一遍。
 *
 * @param cid  章节 id
 * @param why  日志里说明为什么要刷
 */
function reloadWithGuard(cid: string, why: string): void {
  const guardKey = GUARD_KEY_PREFIX + cid;
  pgcReloadTrace.reloadWithGuardCalls += 1;
  const v = document.querySelector('video');
  if (v && Number.isFinite(v.currentTime)) saveResumeTime(cid, v.currentTime);

  /**
   * ## 次数要**累加**，不能每次都写 1（ADR 0030 方案 c，2026-10-30）
   *
   * 原来是 `makeGuard()` —— 无条件 `attempts: 1`。在 `MAX_RELOAD_ATTEMPTS = 1`
   * 的时代这没问题（一次就满额）。但上限提到 **2** 之后就不行了：
   * 永远写 1 = 永远不满额 = **护栏永不生效**，退回无限刷新的老路。
   *
   * 所以这里读现值再加一，并**封顶**在上限 —— 封顶是为了让标记里的
   * `attempts` 语义稳定（"刷了几次，最多记到上限"），不会因为某条路径
   * 重复调用而无限增长。
   *
   * ⚠️ 读失败/`sessionStorage` 里的畸形数据一律当 0 重来：宁可多给一次机会，
   * 也不要因为一份坏标记把用户永久卡在试看。
   */
  let nextAttempts = MAX_RELOAD_ATTEMPTS;
  try {
    const prev = parseGuard(sessionStorage.getItem(guardKey));
    const prevAttempts = prev && Number.isFinite(prev.attempts) ? prev.attempts : 0;
    nextAttempts = Math.min(prevAttempts + 1, MAX_RELOAD_ATTEMPTS);
  } catch {
    // 读不出来就按"这一刷是第一次"处理
    nextAttempts = 1;
  }

  try {
    sessionStorage.setItem(guardKey, JSON.stringify(makeGuardAttempts(nextAttempts, Date.now())));
  } catch {
    // 写不进去就不刷 —— 没有标记会变成循环
    pgcReloadTrace.lastReason = 'reloadWithGuard: sessionStorage 写不进护栏，放弃刷新';
    reportQuality({ height: 0, note: '[PGC] 无法写刷新标记（sessionStorage 不可用），不刷新' });
    return;
  }
  pgcReloadTrace.reloadIssued += 1;
  reportQuality({ height: 0, note: `[PGC] ${why}，刷新一次（第 ${String(nextAttempts)} 次）` });
  location.reload();
}

/**
 * 写 PGC 缓存**之前**要不要做候选过滤？—— 写侧的**唯一判定点**（2026-11-22）。
 *
 * ## 为什么不用模块级的 `pcdnFilterKnown` 当判据
 *
 * `pcdnFilterKnown` 的初值是 `false`（fail-closed：「重发 cfg 时该带什么」），
 * 它在 `page/activate` 回包之后才被赋值。于是它有两个状态**无法区分**：
 * 「还没读出来（初值 `false`）」与「真的关着（读到 `false`）」。
 *
 * 而写缓存是**不可逆动作**（产物躺 100 分钟、每次刷新都注入它）。拿一个
 * "还没读到就当关着"的值当判据，等于让一个时序假设决定一份持久数据 ——
 * ADR 0028「洞 1」正是这类事故（`extensionEngagedKnown` 天生读到 `null`）。
 *
 * `readPcdnFilterEnabled()` 读 `storage.local`，**任何时候问都有答案**；
 * `ui-prefs-store.ts` 也写明"判据在读取函数里"。所以这里以它为准，
 * 顺手把 `pcdnFilterKnown` 同步成最新值（那个变量只服务"重发 cfg 带什么"）。
 *
 * @returns 这一次写缓存要不要过滤候选
 */
async function pcdnFilterEnabledNow(): Promise<boolean> {
  const on = await readPcdnFilterEnabled();
  pcdnFilterKnown = on;
  return on;
}

/**
 * 把一次候选改写的统计上报到诊断侧（ISOLATED 侧，**不走 postMessage**）。
 *
 * ## 为什么直接调 `notePcdnFilter()`
 *
 * 主世界那几条要走 `postMessage → window listener → notePcdnFilter()` 是因为它跨 world。
 * 本文件在 ISOLATED 侧、与 `loading-trace.ts` 同侧，绕一圈只会让"这次是写侧改的"
 * 更难看出来，还多一个可被页面脚本伪造的入口。所以同侧直接调。
 *
 * ## 为什么不带 `where`
 *
 * `where` 是主世界给调用点打的标签（`playurl` / `playinfo` / `playview` …），
 * `PcdnFilterStats` 里**没有**这个字段 —— 采集器把同一次页面的计数累加，
 * 不做调用点区分。为一句诊断文案去扩导出契约（`diagnostics.ts`）与一组 fixture
 * 不划算；调用点标识放在 `reportQuality` 的 note 里，诊断日志里看得见。
 *
 * @param stats `rewriteDashOf()` 的结果（`changed === true` 时才该调）
 * @param where 调用点标识，只进日志 note
 */
function reportPcdnFilterChange(stats: DashFilterStats, where: string): void {
  notePcdnFilter({
    applied: true,
    rewritten: stats.rewritten,
    proxied: stats.proxied,
    fallbackKept: stats.fallbackKept,
  });
  reportQuality({
    height: 0,
    note:
      `[PCDN] ${where}：已换 ${String(stats.rewritten)} 条候选的 authority` +
      `（其中 proxy ${String(stats.proxied)} 条，换不了原样保留 ${String(stats.fallbackKept)} 条）`,
  });
}

/**
 * 取完整流 → 写缓存 → 刷新一次（P2 的第一趟）。
 *
 * ## 护栏全在 `pgc-reload-plan.ts`（纯函数，有单测）
 *
 * 这条链路最危险的失败模式是**刷新循环**：取流失败 → 还是没缓存 → 再取 → 再刷。
 * 所以"能不能刷"由 `shouldReload` / `isAlreadyTried` 统一判定，
 * 不在这个函数里临时加条件。
 *
 * ## 为什么刷新前要记播放位置
 *
 * 刷新会丢进度。用户从第 3 分钟开始，刷完回到第 0 分钟，体感很差。
 * 记进 `sessionStorage`，第二趟由 `restoreResumeTime` 拉回去。
 *
 * ## ⚠️ 写缓存之前必须先过滤候选
 *
 * 见函数体内那一节长注释：主世界 `pgcPatchPlayinfo()` 的注入发生在 `cfg` 到达之前，
 * 那条路径上的过滤**结构性必然失效**。缓存是注入的唯一来源，所以判据要放在这里
 * （"判据该放在产出数据的地方，不是消费数据的地方"）。
 *
 * @param cid  章节 id
 * @param ssr  主世界报上来的 `ssr-playinfo` 的 `data`（用来取骨架 + 当前进度）
 */
async function prepareFullStream(cid: string, ssr: unknown): Promise<void> {
  const guardKey = GUARD_KEY_PREFIX + cid;
  let alreadyTried = false;
  try {
    alreadyTried = isAlreadyTried(parseGuard(sessionStorage.getItem(guardKey)), Date.now());
  } catch {
    /* 读不到就当没试过 */
  }

  /**
   * 第二参照：SSR 当前这份流自己的时长。
   * 接口缺 `timelength` 时，靠它仍能判"够不够长"（G1 Phase 2）。
   */
  const ssrVideoInfo = readSsrVideoInfo(ssr);
  const expectedMs = expectedDurationMs(ssrVideoInfo);

  const outcome = await fetchPgcPlayurl(cid, buildPlayurlUrl(cid), expectedMs);

  if (outcome.kind !== 'ok') {
    if (outcome.kind === 'truncated') {
      reportQuality({
        height: 0,
        note: '[PGC] 取回流短于元数据（试看），不写缓存、不刷新，按试看播放',
      });
      pgcReloadTrace.orchestrateExit = 'fetch-truncated';
      pgcReloadTrace.lastReason = '取流入口识别到截断流（G1）';
      return;
    }
    const why =
      outcome.kind === 'denied'
        ? `服务端拒绝（code=${outcome.code}）`
        : `取流失败（${outcome.detail}）`;
    reportQuality({ height: 0, note: `[PGC] ${why}，按试看播放，不刷新` });
    return;
  }

  // 合并到 SSR 骨架（字段白名单在 core/playinfo/pgc-merge.ts）
  const merged = mergeVideoInfo(ssrVideoInfo, outcome.result);
  if (!merged) {
    reportQuality({ height: 0, note: '[PGC] 接口有流但合并不出可用字段，按试看播放' });
    return;
  }

  /**
   * ## 把这次取流的结果交给 `pageState`（2026-10-29 加）
   *
   * ## 为什么 PGC 侧原来根本没有"播放账号拿到了什么"
   *
   * 普通视频的播放账号数据来自 `playurl-raw` 上报，而那个上报的闸门是
   * `isPlayurlPath()` —— 只认 `/x/player/wbi/playurl` 与 `/x/player/playurl`。
   * PGC 的 `/pgc/player/web/playurl` **不在 DNR 白名单里**（页面根本不调它），
   * 请求是本文件自己的 `fetchPgcPlayurl()` 发出的，响应只拿去合并、写缓存，
   * **从未回流到 `pageState`**。
   *
   * 于是即使 popup 的 §2.3 能显示（`pageKey` 修好之后），
   * `playback` 恒为 `null` → 徽章永远为空。
   *
   * ⚠️ 这里传的是**完整的接口响应**（`{code, result}`），不是 `outcome.result`。
   * 解析器 `parsePlayurl` 现在认识 `{code, result}` 形状（`pickData` 的 result 分支），
   * 传完整响应能让"接口形状"这一层判断只留在一个地方。
   */
  pageState.applyPlayback({ code: 0, result: outcome.result });

  /**
   * ## ⚠️ 写缓存前必须校验「够不够长」（2026-10-29 真机定位，问题 5）
   *
   * ### 踩到的现象
   *
   * 用户机器上的 `sessionStorage` 里躺着一份**自相矛盾**的缓存：
   *
   * ```
   * pluma:pgc-vi:42696771537
   *   hasDash        : false
   *   durl[0].length : 180160     ← 180 秒
   *   timelength     : 1166528    ← 19 分钟
   * ```
   *
   * 播放器拿到「1 段 180 秒的 durl」就只能播 180 秒 —— 这就是
   * 「重开开关后画质不恢复」的真正原因。**不是时序问题，是缓存里本身就是坏数据。**
   *
   * ### 坏数据是怎么来的
   *
   * ```
   * 播放账号这一刻没权益 → 接口返回 durl 1 段 180 秒 + timelength 19 分钟
   *   （接口自己就矛盾 —— ADR 0023 记过：timelength 是整集元数据，不代表流有多长）
   * → hasPlayableStream() 只看"有没有 durl" → true
   * → fetchPgcPlayurl() 返回 kind:'ok'        ← 漏点 1（本次**不修**，见下）
   * → mergeVideoInfo() 如实搬运（它没有校验职责）
   * → 这里直接写缓存                            ← 漏点 2（**本次修的就是它**）
   * ```
   *
   * ### ⚠️ 两个判据不要混用（写给下一个人）
   *
   * | 函数 | 回答的问题 |
   * | --- | --- |
   * | `hasPlayableStream()` | **有没有流**（只看 dash/durl/durls 存在与否，**不看长度**） |
   * | `isVideoInfoTruncated()` | **够不够长**（流时长 vs `timelength`） |
   *
   * `hasPlayableStream` 通过**不代表**是完整流 —— 试看流也有 durl。
   * 2026-10-29 之前这里两者都没用，所以坏数据一路写进了缓存，
   * 然后躺 100 分钟（`PGC_CACHE_TTL_MS`），期间每次刷新都注入它。
   *
   * ---
   *
   * ### ⚠️ 为什么这里是 `return`，而不是"只跳过写缓存"
   *
   * `prepareFullStream` 的后续是 **`shouldReload()` → `reloadWithGuard()`**。
   * 而 `reloadWithGuard` 的唯一作用就是**让第二趟去读这份缓存**。
   *
   * 既然这次取回来的是试看流、缓存也不写，那么：
   *   - 刷新之后仍然没有可用缓存 → 再取一次 → **又拿到试看** → 又刷 → **死循环**
   *   - 而 `shouldReload({ hasStream: true })` 会放行（它拿的是硬编码 `true`），
   *     真正拦住循环的只有 `pluma:pgc-reload` 护栏（10 分钟 TTL）
   *
   * 所以这里必须**整个函数退出**：不写缓存、也不刷新。
   * 让用户按试看播放（180 秒），与 `outcome.kind !== 'ok'` 那条分支的处置一致 ——
   * 那条分支同样只打日志、不刷新。
   *
   * **代价**：这一集在本次会话里不会再尝试取流（`pgcCacheTried` 已置 true）。
   * 用户刷新页面可以重试。这比"无限刷新"和"把坏数据存 100 分钟"都好。
   */
  /**
   * ## 写缓存前的**唯一门控点**（2026-11-11 修正）
   *
   * 两道闸合在一起：
   *   ① **身份闸**：`page` 身份下扩展没取流，这份流不该被后续注入（否则越权）
   *   ② **质量闸**：截断流（试看）不写
   *
   * ⚠️ 为什么身份闸在这里而不是主世界：写进 `pluma:pgc-vi:<cid>` 的流会在
   * 下一趟刷新的 `__playinfo__` setter 里被**同步**读走注入（358ms），
   * 而 `page/activate` 回包要 ~400ms —— **消费端判必然晚到**（ADR 0028 洞 1）。
   * 而写入这一刻，`streamingIdentity` 已经同步可知。
   *
   * 见 `pgc-cache-inject.ts` 的 `shouldPersistPgcCache()` 长注释。
   */
  const streamingIdentity = await readStreamingIdentity();
  if (!shouldPersistPgcCache(merged, expectedMs, streamingIdentity)) {
    // 分开记退出原因：身份闸 ≠ 质量闸，排查时结论相反
    if (!needsProxy(streamingIdentity)) {
      reportQuality({
        height: 0,
        note: '[PGC] 取流身份 = 浏览器登录态 → **不写缓存**（写进去就等于让扩展账号的流被注入）',
      });
      pgcReloadTrace.orchestrateExit = 'prepare-page-identity-no-write';
      pgcReloadTrace.lastReason = '取流身份是浏览器登录态，不写 PGC 缓存';
      return;
    }
    reportQuality({
      height: 0,
      note:
        `[PGC] 取回的是试看流而非完整流（dash/durl 短于 timelength ` +
        `${String(merged.timelength ?? 0)}ms），**不写缓存、不刷新**，按试看播放`,
    });
    pgcReloadTrace.orchestrateExit = 'prepare-truncated-no-write';
    pgcReloadTrace.lastReason = '合并结果是截断流，拒绝写入缓存（避免污染 100 分钟）';
    return;
  }

  /**
   * ## ★ 候选过滤必须发生在**写缓存之前**（2026-11-22 修：PGC 注入路径的过滤从未生效）
   *
   * ### 洞在哪：主世界那次注入，过滤条件**结构性**必然不成立
   *
   * `main-world.js` 的 `pgcPatchPlayinfo()` 在 `__playinfo__` 的 setter 里**同步**注入
   * 完整流（ADR 0020），注入前调 `pcdnFilterReady()` + `filterDashOf()` 做候选改写。
   * 但同一个函数自己的注释里记着真机时序：
   *
   * ```
   * ssAt      : 357ms   ← SSR 赋值，setter 触发
   * patchedAt : 358ms   ← 注入发生
   * cfgCount  : 4       ← cfg 全部在 358ms 之后才到
   * ```
   *
   * 而 `pcdnFilterReady()` 要求 `pcdnFilterOn && pcdnRules !== null && pcdnRewriteRules !== null`
   * —— **三个值全部来自 `cfg`**。于是：
   *
   * 1. 358ms 那次注入，过滤条件必然不成立（不管用户开关开没开）；
   * 2. 补救分支（`main-world.js:6066` 附近的 `if (playinfoValue && !pgcPatched) …`）
   *    因为 `pgcPatched` 早已置 `true` 而**不会补第二次**；
   * 3. 播放器 ~409ms 就把这份数据用掉了。
   *
   * 结论：**PGC 整页注入这条路径上的候选过滤在生产上大概率从未真正生效过。**
   * （UGC 的 `/x/player/playurl` 不受影响 —— 它的过滤发生在响应时刻，那时 `cfg` 早已到达。）
   *
   * ### 修法：把判据放在**产出数据的地方**（`main-world.js:3005` 那节的方法论）
   *
   * 写进 `pluma:pgc-vi:<cid>` 的那份数据就是注入的唯一来源。ISOLATED 侧本来就能同步读
   * 开关值、也本来就把规则当数据持有（`DEFAULT_REWRITE_RULES`），**不存在 `cfg` 时序问题**。
   * 在这里过滤一次，主世界读到的就已经是干净数据 —— 不需要主世界再判一次，
   * 也就不再受"`cfg` 晚于 setter"这个物理时序的支配。
   *
   * ⚠️ 主世界那四处调用点**保留不动**：它们服务的是别的时间点（`/video` 的 playurl 响应、
   * `playview` 换流、ADR 0041 的回调接管），那几处 `cfg` 已经到达、过滤是真的生效的。
   * 这里加的是**第五个生效点**，不是替换前四个。
   *
   * ### 位置约束（两条都不能动）
   *
   * | 约束 | 理由 |
   * | --- | --- |
   * | 在 `pageState.applyPlayback()` **之后** | 面板要的是**播放账号拿到的原文**，与 S4 的 `pgc-takeover-ok` 快照口径一致（那里明确写着"面板要的是改写前的原文"） |
   * | 在 `writePgcCache()` / `writePgcSessionCache()` **之前** | 这两处就是"产出数据"本身；写在之后等于没写 |
   *
   * ### 与"清缓存"的配套（一起改的，别拆开看）
   *
   * 写侧过滤会让缓存**永久携带**换过的 authority（TTL 100 分钟）。若用户随后关掉开关，
   * 缓存里那份过滤过的流仍会在下次刷新时被注入 → 表现为「关开关不生效」，
   * 正是 ADR 0028 那一类"开关的动作在另一个方向不生效"。所以
   * `chrome.storage.onChanged` 里 `PCDN_FILTER_ENABLED_KEY` 的那一段必须
   * **开→关时清掉 PGC 缓存**。两条是一对，缺任一条都会留下一个方向的 bug。
   */
  if (await pcdnFilterEnabledNow()) {
    const stats = rewriteDashOf(merged, DEFAULT_REWRITE_RULES);
    // `changed === false` 时不发上报：与主世界那几处口径一致（"剔了 0 条"不需要报告）
    if (stats.changed) reportPcdnFilterChange(stats, 'playinfo-cache');
  }

  await writePgcCache(cid, merged);

  /**
   * **同时写一份 `sessionStorage`** —— 这是第二趟能同步拿到的唯一途径。
   *
   * ## 为什么不能只靠 `storage.local`
   *
   * 真机 trace：`patchedAt: 2032` vs `createPlayer: 409ms`。
   * 走 `chrome.storage`（异步）→ `postMessage`（排队）→ 106 KB 结构化克隆，
   * 叠起来 1.6 秒，**必然错过播放器取数的那个窗口**。
   *
   * `sessionStorage` 是同步 API，主世界在 `__playinfo__` 的 setter 里直接
   * `getItem()`，微秒级完成。两份都要写：
   *   - `storage.local`：跨标签页、可清理、有 LRU
   *   - `sessionStorage`：**同步读**，专供注入
   */
  // epId 从 URL 再解析一次（prepareFullStream 的签名里没有它，
  // 但这里必须写映射，否则切集时找不到这份缓存）
  const epFromUrl = parsePlayPage(location.href);
  writePgcSessionCache(cid, merged, epFromUrl?.kind === 'pgc' ? epFromUrl.epId : null);

  /**
   * ## 走到这里，取流已经成功了
   *
   * **取流成功本身就是"DNR 已生效"的证明** —— 这个请求走
   * `credentials: 'include'` + DNR 换 Cookie，才可能拿到播放账号的 4K dash。
   * 所以这里**不再看 `badgeState.proxying`**：那是 `page/activate` 的异步回复，
   * 晚到或失败都会让明明能刷的情况被拦住，用户就停在 180 秒试看
   * （2026-10-28 真机定位，见 `shouldReload` 的注释）。
   */
  const prepareVerdict = shouldReload({ alreadyTried, hasStream: true });
  pgcReloadTrace.shouldReloadCalls += 1;
  pgcReloadTrace.shouldReloadArgs = { alreadyTried, hasStream: true };
  pgcReloadTrace.shouldReloadVerdict = prepareVerdict;
  if (!prepareVerdict) {
    pgcReloadTrace.orchestrateExit = 'prepare-no-reload';
    pgcReloadTrace.lastReason = '已缓存但本轮不刷新（本会话已刷过一次）';
    reportQuality({
      height: 0,
      note: '[PGC] 已缓存但本轮不刷新（本会话已刷过一次）',
    });
    return;
  }

  pgcReloadTrace.orchestrateExit = 'prepare-reload';
  reloadWithGuard(cid, `已取到完整流并缓存（cid=${cid}，时长=${String(merged.timelength ?? 0)}）`);
}

// `readSsrVideoInfo` / `expectedDurationMs` 已下沉到
// `src/core/playinfo/pgc-duration.ts`（S3.3）—— 两者都是无副作用的纯判据，
// 留在这里既测不到也违反 `docs/04-project-structure.md` 原则 1。

function report(): void {
  const info = parsePlayPage(location.href);
  if (!info) return;

  /** 状态键：视频页 / 活动页用 bvid，PGC 页用 `ep:` / `ss:` */
  let pageKey: string;
  let p: number;
  if (info.kind === 'pgc') {
    pageKey = info.epId ? `ep:${info.epId}` : `ss:${info.seasonId ?? ''}`;
    p = 1;
  } else {
    // 活动页的 bvid 在 query，parsePlayPage 已取出；沿用 bvid 作状态键
    pageKey = info.bvid;
    p = info.p;
  }

  /**
   * 登记当前页，供 popup §2.3 与 §2.4 的 A 卡片用。
   *
   * ## ⚠️ 这里**必须两类页面都登记**（2026-10-29 修）
   *
   * 原来写的是 `if (info.kind === 'video')`，理由是"§2.3 的对比依赖 SSR 基线，
   * 而 PGC 的 SSR 会被主世界改写成播放账号的流，基线不可信"。
   *
   * 那个理由只对**能力基线**成立。把整份登记一起跳过，代价是 PGC 页上
   * `PageState.view()` 恒为 `null` —— 于是**主账号的昵称/等级也一起没了**
   * （它跟取流身份毫无关系），popup 的 §2.3 永远停在「正在读取本页取流数据…」，
   * A 卡片永远写「打开视频页后可见」。一个"基线不可信"的局部判断，
   * 否决掉了整份数据。
   *
   * 现在改为：**两类页面都登记**，能不能出对比由 `capability` 是否为 null 决定
   * （PGC 侧解析出的 dash 见 `applyPlayback`）。主账号的显示信息与基线可用性解耦。
   */
  pageState.setPageKey(pageKey, p);

  /**
   * 主账号是否登录 —— 从页面 cookie 的 `DedeUserID` 判断（不读任何凭据）。
   *
   * ⚠️ `document_start` 时 `document.cookie` 往往是空的，读不到**不代表**游客，
   * 所以传 `settled: document.readyState !== 'loading'`：
   * 只有 DOM 就绪后的那次读取，才允许把"读不到"判成"未登录"。
   */
  pageState.setPrimaryMid(
    readPrimaryMidFromCookie(document.cookie),
    document.readyState !== 'loading',
  );

  /**
   * 上报「这个页面要用播放账号取流」，由 background 决定装不装规则。
   *
   * 走 `sendToBackground` 而不是直接 `browser.runtime.sendMessage`：
   * 后者在扩展重新加载后会**同步抛出**，`.catch()` 接不住。
   */
  void (async () => {
    const res = (await sendToBackground({
      type: 'page/activate',
      // 活动页取流与视频页同为 /x/player/wbi/playurl，按 video 装标签页规则（ADR 0040）
      kind: info.kind === 'festival' ? 'video' : info.kind,
      pageKey,
      p,
      deviceCookies: readDeviceCookies(document.cookie),
      // 主账号 mid 从**页面** cookie 读（普通分区），不从 background 发 nav 猜。
      primaryMid: readPrimaryMidFromCookie(document.cookie),
    })) as {
      type?: string;
      activated?: boolean;
      /**
       * 与 `messages.ts` 的 `page/activate:ok` 同源 —— **派生，不手抄**（2026-11-11）。
       *
       * ## ⚠️ 这是一个**内联字面量断言**，`tsc` 结构性保护不到它
       *
       * `as { ... reason?: ... }` 是一份**独立的结构类型**，与 `ResponseMsg` 没有
       * 任何链接。所以：
       *   - 这里漏写一个值 → `tsc` **不会报错**
       *   - `res.reason` 会比实际回包窄，后续 `=== '某值'` 判断会静默变成死分支
       *
       * 2026-11-11 就发生过：加 `'page-identity'` 时这里漏改，
       * 而 `page-snapshot.ts` / `playinfo.ts` / `page-state.ts` 也各自漏改，
       * 四处一起错让 `tsc` 全程沉默。
       *
       * 现在改成引用 `ProxyActivateReason`。⚠️ **但"下一个人再写一份内联断言"
       * 这个风险没有消除** —— 见 `messages.ts` 里 `ProxyActivateReason` 注释中
       * 「已知缺口」一节列的 6 类无法保护的位置。
       */
      reason?: ProxyActivateReason;
    } | null;

    /**
     * 代理是否真的装上，**只以 background 的回报为准**。
     * 不能因为"配置了账号"就假定生效——同账号、无白名单路径等情况都会 false。
     */
    if (res?.type === 'page/activate:ok') {
      badgeState.proxying = res.activated === true;

      /**
       * ## 把"本页取流是否由扩展代理"交给加载采集器（2026-11-20，T13/P0-3）
       *
       * 采集器要在 `playurl` 请求上补一条「扩展介入」，判据必须是
       * **background 回报的 `activated`**（规则真的装上了），不是"用户配了账号"
       * 的推断 —— 后者在 `page` 身份、同账号、白名单外等情形下都是假的。
       *
       * ⚠️ 回包比第一批请求晚（~400ms）。晚到的那次调用**不回填**已经记下的事件
       * （`setLoadingTraceProxied()` 只写一个布尔），所以不会把历史改写成
       * "扩展介入过"。宁可漏报，不可补造。
       */
      setLoadingTraceProxied(res.activated === true);

      /**
       * ## 把"这次到底有没有第二个身份"回灌给 `pageState`（步骤 3）
       *
       * ### 为什么必须由这里回灌
       *
       * 画质对比建立在「SSR = 一个账号、playurl = 另一个账号」上。
       * 但 `PageState` 的三个入口（`applySsr` / `setPrimaryMid` / `applyPlayback`）
       * **都无法回答"两者是不是同一个号"** —— 它们只看得到时机、mid、响应体。
       * 唯一知道答案的是 background：它在 `page.handler.ts` 比对两个 mid。
       *
       * 不回灌的后果不是"少一个提示"，而是 `'same-identity'` 成为**永远算不出来的
       * reason**：类型能编译、单测能过，真机上却是死代码。
       *
       * ### 为什么要传原始 reason 而不是传一个布尔
       *
       * 五种 reason 里只有 `'self'`（原 `same-account`）能确证"没有第二个身份"。
       * `disabled` / `error` 只是"没代理"/"装规则失败"——**不知道**两个号的关系，
       * 把它们说成"同一身份"就是拿未知冒充结论。
       * 判定责任放在 `PageState.setProxyIdentity()`（有输入域表格 + 单测）。
       *
       * ### ⚠️ `res.reason` 缺失时传 `'unknown'`，**不是 `'error'`**
       *
       * 两者都走保守分支（不断言同一身份），但语义不同：
       *
       *   - `'error'` = background **确实回了**"某处失败了"
       *   - `'unknown'` = 回了 `page/activate:ok` 但**没有 reason 字段** —— 协议没遵守
       *
       * 更根本的一条：`'error'` 本身也**不能**断言同一身份 ——
       * `self` 分支前面还有 credential / isProxyEnabled / 设备 Cookie 等若干步，
       * 任何一步抛异常都会变成 `'error'`。所以它的含义是"某处失败了"，
       * **不是"不是同一身份"**。
       *
       * ### 失败分支为什么不调用
       *
       * `res === null` / 非 `page/activate:ok`（background 未就绪、SW 休眠、
       * `Extension context invalidated`）→ **不调用**，`proxyIdentity` 保持 `'unknown'`。
       * "没收到回包" ≠ "不是同一账号"。
       */
      pageState.setProxyIdentity(res.reason ?? 'unknown');
      /**
       * 把 activate 的结果转给主世界：PGC 分支据此决定要不要接管播放器。
       *
       * ## ⚠️ 第一个参数是**总开关**，不是"扩展在工作"（2026-10-29 修）
       *
       * 原来这里是 `tellMainWorld(true, ...)` —— 无论总开关开还是关都写死 `true`。
       * 后果：`main-world.js` 的 `cfgEnabled` 永远是 `true`，
       * 于是「关开关后刷新番剧页 → 注入缓存的 4K 流 → 画质不回落」这条
       * **靠 `cfgEnabled` 判断的门控永远不生效**（真机实测：`cfgCount: 4`、
       * `lastCfgEnabled: true`，开关明明是关的）。
       *
       * `reason === 'disabled'` 是 background 明确说"用户关了总开关"
       * （`page.handler.ts` 的 `isProxyEnabled()` 分支），
       * 那是这里能拿到的**最权威**的开关信号 —— 比另外发一条 `proxy/status` 更好，
       * 因为它搭在这条**本来就要发的**消息上，不额外多一次往返、也不会晚到。
       *
       * ⚠️ **两个布尔，别合并**：它们默认向相反，且理由不同 —— 见下面的注释块。
       *
       * ### `switchOn` 为什么保留 fail-open（否定式）
       *
       * 它回答的是"**用户的总开关**开没开"，而这个值的**真相源是 `storage.local`**
       * （`isProxyEnabled()`）。这里只是顺路把 background 的判断带话给主世界，
       * 最坏情况是"少传一次关"——后果是主世界多跑一次同步，**不产生新的副作用**。
       *
       * 按 `poc/probe/verify-report/PROXYENABLED-DESIGN.md` §2.3 的判据：
       * **fail-open 只有在"放行 = 回退到既有行为、不产生新副作用"时可接受。**
       * 这一条满足，所以保持否定式 —— 与 `hello-timing.ts:103` 的 `offMark !== true` 同类。
       *
       * ### `extensionEngaged` 为什么必须 fail-closed（正向白名单）
       *
       * 它回答的是"**扩展这次有没有参与取流**"，而这个布尔**直接决定主世界要不要改写响应体**
       * ——那是**有副作用**的动作。放行会让主世界多做一件事，不满足上面那条判据。
       *
       * 而且原写法 `!(res.activated === false && res.reason === 'disabled')` 有个致命性质：
       * **新增 reason 时不需要任何人改这一行，它自动落进"在工作"。**
       * 错误是默认的、正确需要额外动作 —— 这正是 fail-open 的定义性危害
       * （真值表 6 行里原来只有 2 行对，`page-identity` 就在错的那 4 行里）。
       *
       * 所以写成 `=== 'ok'`：**默认不参与，只有明确成功才参与。**
       */
      const switchOn = res.reason !== 'disabled';
      const extensionEngaged = res.reason === 'ok';
      proxyEnabledKnown = switchOn;
      /**
       * 记住这两个布尔 —— 开关热更新时要重发 `cfg`（见 `activatedKnown` 的注释）。
       */
      activatedKnown = res.activated === true;
      rewriteGateKnown = extensionEngaged;

      /**
       * 候选过滤开关（ADR 0038）：**每次页面加载读一次**，随 `cfg` 下发。
       *
       * 默认 `false`（`readPcdnFilterEnabled()` 是 `=== true` 语义），
       * 所以"没配过 / 存储被清 / 读失败"三种情况都是不过滤 —— 保守方向正确。
       */
      pcdnFilterKnown = await readPcdnFilterEnabled();
      /**
       * 开关关着 → 让快照/导出能说清"没生效是因为关着"（而不是"剔了 0 条"）。
       * 开着时**不改** reason：真正的判定结果由主世界那几条上报决定。
       */
      if (!pcdnFilterKnown) notePcdnFilterOff();
      tellMainWorld(switchOn, activatedKnown, rewriteGateKnown, pcdnFilterKnown);

      /**
       * ## 总开关状态的本地落地（ADR 0028 第一层 + 第二层）
       *
       * ### 为什么必须在这里写（而不是等 popup 那条 `proxy/set`）
       *
       * 这条路径覆盖"**刷新页面时开关已经关着**"这个主场景：
       * `document_start` 就发出 `page/activate`，回包带着 `reason: 'disabled'`。
       * 而 popup 那条 `proxy/set` 只覆盖"用户此刻正在拨开关"，覆盖不到
       * "开关早就关了，用户现在刷新" —— 那正是用户报的场景。
       *
       * ### 为什么第一层（`localStorage` 标记）才是主修复
       *
       * 清 `sessionStorage`（第二层）**必然晚于**注入：真机
       * `patchedAt: 358ms` vs `page/activate` 回包 ~400ms。那只是把竞争从
       * "读缓存"挪到"删缓存"，同一个赛跑换个赛道，**不算修好**（ADR 0028 洞 1）。
       *
       * 标记则与时序无关：它由 `chrome.storage.onChanged` 在开关变化的那一刻
       * 同步写进所有已开标签页（见 `main()` 里的监听器），主世界在 setter 里
       * 读到的永远是"已落地"的状态。
       *
       * 这里也写一次，是为了兜住"扩展刚装上 / content 刚注入、onChanged 没收到
       * 那一次变化"的情况 —— 两条路互相兜底，任一条到就够。
       */
      /**
       * ⚠️ **`!switchOn` 的语义**（2026-11-11 补）：`switchOn` 是**肯定式**
       * （"用户的总开关开着"），而 `writeProxyOffMark()` 要的是**否定式**
       * （"代理已关"）。两者之间有一次取反，**它是一次隐式耦合**。
       *
       * 这一行曾经写成 `writeProxyOffMark(!proxyEnabled)` ——
       * **`proxyEnabled` 这个变量根本不存在**，而它没被发现，
       * 是因为当时文件里有一处注释块提前闭合（见文件顶部同类事故说明），
       * 把后面所有语义错误都挡住了。语法修好后才暴露出来。
       *
       * ⚠️ **写注释时不要在正文里出现注释结束符本身** —— 本段第一版就是
       * 在括号里写了那个符号，结果注释在这里就结束了，把后 5 行变成代码。
       *
       * **改 `switchOn` 的语义（例如改成 `res.reason === 'ok'`）时必须同时改这一行**，
       * 否则"代理已关"标记会在错误的时候被写上/漏写。
       */
      writeProxyOffMark(!switchOn);

      /**
       * 第二层：清掉注入缓存（**只做数据卫生 + 双保险**，不承担门控职责）。
       *
       * 只在 background **明确**说"总开关关着"时才清：
       * `reason === 'not-configured'` / `'self'` / `'error'` 都不清 ——
       * 那几种情况下开关其实是开着的，清了会让用户配好账号后白白多取一次流。
       *
       * `'self'`（2026-11-11，原 `same-account`）尤其不能清：取流账号就是页面这个号，
       * **无需代理** —— 规则不装，取流按页面自身身份进行，不经过扩展。
       * 这不是故障，是"不需要"。清缓存只会让用户白白多取一次流。
       *
       * ## ⚠️ `page-identity` **必须清**（2026-11-11 越权修复）
       *
       * 用户切到「浏览器账号取流」后，`sessionStorage` / `storage.local` 里
       * **还躺着上一轮用扩展账号取回的 4K 流**。那份流是**用户当前没有权限的画质** ——
       * 不清就是越权：他在 `page` 身份下拿到了大会员才有的档位。
       *
       * ## 三种"不装规则"的 reason，清缓存清单必须区分
       *
       * | reason | 语义 | 清不清 | 为什么 |
       * | --- | --- | --- | --- |
       * | `disabled` | 用户关总开关 | ✅ 清 | 关掉后不该再用扩展账号取回的流 |
       * | `self` | 两号相同 | ❌ **不清** | 同一身份取的流，仍是当前用户有权拿的 |
       * | `page-identity` | 用户选了浏览器账号 | ✅ **清** | 缓存来自**另一个**身份，权限不同 |
       *
       * ## ⚠️ 本判据与 `page-state.ts` 的 `SAME_IDENTITY_REASONS` **不是同一个问题**
       *
       * 两处都列了 `self` 与 `page-identity`，但**对它们的答案相反** ——
       * 下一个人看到两处都出现这两个值，会以为可以随便合并。**不能。**
       *
       * | | 这里（清缓存） | `SAME_IDENTITY_REASONS`（有没有第二个身份） |
       * | --- | --- | --- |
       * | **问的问题** | 这份旧缓存**该不该失效**？ | 有没有第二个身份**可对比**？ |
       * | `self` | ❌ 不清（同一身份，缓存仍有效） | ✅ **是**同一身份 |
       * | `page-identity` | ✅ **清**（另一个身份的流，越权） | ❌ **不是**"两个号相同"这个事实 |
       *
       * **为什么答案相反**：`self` 是"两个号恰好相同"的**事实**，缓存来自同一个号，
       * 所以还有效；`page-identity` 是"用户选了浏览器账号"的**选择**，
       * 缓存来自**另一个**（扩展托管的）账号 —— 权限完全不同。
       *
       * ⚠️ 两者在 `SAME_IDENTITY_REASONS` 里**答案也相反**（`page-identity` 被剔除过），
       * 因为那里问的是"有没有第二个身份可对比"：
       * `self` 的答案是"确实只有同一个"，而 `page-identity` 的答案是
       * "用户选了浏览器账号，本来就没有两个身份相比" —— 成因不同，不能合并。
       * 详见 `src/content/isolated/page-state.ts` 的 `SAME_IDENTITY_REASONS` 注释。
       *
       * ⚠️ **时序承认**：`page/activate` 回包（~400ms）晚于注入（~358ms），
       * 所以**这一页可能已经注入了旧流**，清缓存救不了它，只能修"下一次打开"。
       * **主修法在生产端**（`pgc-cache-inject.ts` 的 `shouldPersistPgcCache`：
       * `page` 身份下**根本不写**）；这里清缓存是**补充**，管的是存量。
       *
       * ## 这条分支现在做**两件事**，第二件是顺带修的既有缺陷
       *
       * | # | 清什么 | 之前 | 现在 |
       * | --- | --- | --- | --- |
       * | 1 | `sessionStorage`（同步缓存） | ✅ 一直接着 | 不变 |
       * | 2 | **`storage.local`（持久缓存）** | ❌ **从来没清过** | ✅ 现在清了 |
       *
       * 第 2 件为什么必须补：`clearPgcCache()` 在此之前**全仓零调用方**，
       * `pluma:pgc-playurl-cache` 只靠 100 分钟 TTL 自然过期。
       * 于是 `disabled` 路径原本就有一个洞 —— 用户关掉总开关后，
       * `storage.local` 里的旧流仍会被下次打开读出来。
       * **`page-identity` 让这个洞变成了越权**（另一身份的流），所以一并补上。
       *
       * ⚠️ `await` 是刻意的，不是 fire-and-forget：清缓存失败时 `reportQuality`
       * 说的"已清"就会变成假话。代价是这条分支多一次 `storage` 往返 —— 可接受，
       * 因为它只在"总开关刚关"或"刚切到浏览器账号"时走一次。
       */
      if (res.reason === 'disabled' || res.reason === 'page-identity') {
        const purged = clearPgcSessionCache();
        /**
         * `clearPgcCache()` 返回 `void`（`storage.local` 侧整表删）。
         *
         * ⚠️ 「顺手修了 `disabled` 路径不清异步缓存」这件事写在上面的表里 ——
         * **别把它当成只是为 `page-identity` 加的，`disabled` 也受益。**
         */
        await clearPgcCache();
        reportQuality({
          height: 0,
          note:
            res.reason === 'page-identity'
              ? `[PGC] 已切到浏览器账号取流，已清 ${String(purged)} 条同步缓存 + 持久缓存（避免用旧身份取的流）`
              : `[PGC] 总开关已关闭，已清 ${String(purged)} 条同步缓存 + 持久缓存（不影响本页已完成的注入）`,
        });
      }

      if (badgeState.proxying) hasEverActivated = true;
      paintBadge();
      return;
    }

    /**
     * 失败分支（含 `res === null`：background 未就绪 / 未配置 / 上下文已失效）
     *
     * ## 不能一失败就把角标撤掉（这是"乱跳"的根因之一）
     *
     * `page/activate` 在 SPA 路由变化、切 P、播放器重建时会被**重复调用**。
     * 只要有一次失败就 `removeBadge()`，而 `removeBadge` 会把
     * `lastPaintedHeight` 清零 —— 下一次 `paintBadge()` 时若高度恰好是 0，
     * 角标就闪回「已接管」。
     *
     * 用户看到的"角标在已接管和正常画质之间乱跳"就是这么来的。
     *
     * 现在的策略：
     *   - 从未成功过 → 撤掉角标（诚实：确实没接管上）
     *   - 曾经成功过 → 保留角标，只把状态降级，不清缓存
     *     （临时失败很可能是 SW 休眠唤醒中，不代表真失效）
     */
    badgeState.proxying = false;

    if (!hasEverActivated) {
      removeBadge();
      return;
    }
    paintBadge();
  })();
}

/**
 * SPA 换集后重新问一次 background「本页取流是不是扩展在代理」。
 *
 * ## 为什么必须补这一问（2026-11-20 调查结论）
 *
 * `resetLoadingTrace()` 会把 `streamingProxied` 清成 false（换集清零语义正确），
 * 而这个布尔**只由 `page/activate:ok` 写入**。但 `page/activate` 只在 `report()`
 * 里发过 —— `main()` 调一次、`DOMContentLoaded` 调一次，pushState 换集不再触发。
 * 不补这一问的话，新集起就永远拿不到「接管取流」这条时间轴事件，即使 DNR
 * 规则一直装在这个标签页上。
 *
 * 为什么不把旧值直接搬过来：`activated` 是 background 的回报，是唯一真相源；
 * 用户在会话中可能关掉开关或改取流身份，搬旧值等于拿历史冒充结论。
 *
 * ## 时序
 *
 * 回包可能晚于新集的第一批请求（老链路就有 ~400ms 的晚到）。晚到只写布尔、
 * 不回填事件（`setLoadingTraceProxied()` 的既有契约）——宁可漏报，不可补造。
 */
async function refreshProxiedFlagAfterNavigation(destUrl: string): Promise<void> {
  const info = parsePlayPage(destUrl);
  if (info === null) return;

  // 与 report() 同口径算 pageKey / p。这里是新增的旁路，不动 report() 的任何判断。
  const pageKey =
    info.kind === 'pgc'
      ? info.epId !== null
        ? `ep:${info.epId}`
        : `ss:${info.seasonId ?? ''}`
      : info.bvid;
  const p = info.kind === 'pgc' ? 1 : info.p;

  const res = (await sendToBackground({
    type: 'page/activate',
    kind: info.kind === 'festival' ? 'video' : info.kind,
    pageKey,
    p,
    deviceCookies: readDeviceCookies(document.cookie),
    primaryMid: readPrimaryMidFromCookie(document.cookie),
  })) as { type?: string; activated?: boolean } | null;

  if (res?.type === 'page/activate:ok') {
    setLoadingTraceProxied(res.activated === true);
  }
}

/**
 * 「导航后要不要清空加载观测」的唯一决策点。
 *
 * 做成具名函数而不是把判断写在监听器回调里，是为了能直接从源码取出来单测
 * （content.ts 是 WXT 入口，没法在 Node 里 import）。监听器只负责把
 * `ev.destination.url` 和 `location.href` 喂进来。
 *
 * @returns true = 已经换集并清过观测
 */
function handlePlayPageNavigation(destUrl: string, currentUrl: string): boolean {
  const nextIdentity = playPageIdentity(destUrl);
  /**
   * 两种"不动"：
   *   - 新身份为 null：导航到首页 / 直播等非播放页，不是本入口的职责
   *   - 身份相同：首次加载、同集切画质、`?t=` 变化 —— reset 会清掉 nav@0 与
   *     本集已有统计，那是误清；两处 cid 兜底 reset 也遵循同一条纪律
   */
  if (nextIdentity === null || nextIdentity === playPageIdentity(currentUrl)) return false;

  resetLoadingTrace();
  /**
   * 基线一并作废：换集后新页的第一条 playurl 是新片的，若还留着上一片的
   * cid / 身份，`playurl-tracks` 那条兜底会**再清一次**（刚采到的事件又没了）。
   * 清空后新页第一次取流只记基线，不会二次重置。
   */
  loadingTraceCid = null;
  loadingTraceIdentity = null;
  /**
   * ⚠️ **紧接着定原点**（2026-11-20，时间轴归零）。这是第三处、也是最常见的
   * 一处（真机实测 6/6 轮换集都由 pushState 触发 `navigate`，只晚 0.6–1.6ms）。
   * 漏了它，PG C／`/video/` 两条消息兜底路径都还在、时间轴却仍显示大数 ——
   * 那种"改了一半"的状态最难查。
   */
  markTraceOrigin(performance.now());
  // 数据换了就推一次，让面板重取（与两处 cid 兜底 reset 同一条纪律）
  window.postMessage({ __ns: NS, type: 'loading-changed' }, '*');
  // 播放器可能把 `<video>` 整个重建，旧元素上的监听器再也不会触发
  attachLoadingTraceVideo();
  void refreshProxiedFlagAfterNavigation(destUrl);
  return true;
}

/** Navigation API 的最小形状：只取本文件用到的 addEventListener + destination.url */
interface NavigateListenerHost {
  addEventListener(
    type: 'navigate',
    listener: (ev: { destination: { url: string } }) => void,
    options?: { signal?: AbortSignal },
  ): void;
}

export default defineContentScript({
  /**
   * 三类页面：
   *   - `/video/*` 普通视频（投稿）
   *   - `/bangumi/play/*` 番剧 / 国创 / 电影（PGC，ADR 0019）
   *   - `/festival/*` 活动专区页（ADR 0040，bvid 在 query）
   *
   * 主世界那一半是 `entrypoints/main-hook.content.ts`（`world: 'MAIN'`），
   * 匹配串必须与本文件保持一致 —— 只改一边会让某个页面"有 hook 没报到"或反之。
   */
  matches: [
    '*://*.bilibili.com/video/*',
    '*://*.bilibili.com/bangumi/play/*',
    '*://www.bilibili.com/festival/*',
  ],
  // document_start：必须早于播放器初始化。
  // - __playinfo__ 要在播放器读它之前藏好
  // - playurl 只在页面加载时调一次，晚了就没机会
  runAt: 'document_start',
  /**
   * ## 为什么接 `ctx`（2026-10-27 修 `Extension context invalidated`）
   *
   * 扩展被重新加载后，页面里**旧的 content script 还活着**，但它的
   * `chrome.runtime` 已经失效。此后任何扩展 API 调用都会抛
   * `Uncaught Error: Extension context invalidated`，扩展管理页会显示
   * 「错误 1 个」，用户以为插件坏了。
   *
   * 实测：单个 `.catch()` 兜不住 —— WXT 的 `browser.runtime.sendMessage`
   * 在上下文失效时**同步抛出**，不进入 Promise 链。
   *
   * WXT 的 `ctx` 提供了正规解法：它监听自身被替换 / 扩展卸载，
   * 触发时把 `ctx.signal` abort 掉。所以我们只要**用 signal 驱动所有
   * 异步任务和 addEventListener**，失效时它们会一起停，不再有调用发出。
   *
   * 这比在每个调用点套 try/catch 干净得多，也不会漏。
   */
  main(ctx) {
    /**
     * ⚠️ `ctx` 现在只用来接住 WXT 的生命周期，**不主动读 `ctx.isInvalid`**。
     *
     * 那个 getter 带副作用：`runtime.id == null` 时会调 `notifyInvalidated()`
     * 永久 abort 整个 ctx。作为高频判据太危险（2026-10-27 踩过，
     * 表现为设置页读不到主账号）。
     *
     * 真正的防护放在发送点：`sendToBackground` 用 try/catch 接同步抛出，
     * 这正是 `Extension context invalidated` 的产生方式。
     */
    void ctx;

    installSender();

    /**
     * 视频环境光（BewlyCat 移植）—— 播放页侧编排器。
     *
     * 只复用本文件已有的 `tokensCss` 与 `storage.onChanged` 通道：
     * 不新增 content 入口、不新增消息类型、不碰 DNR / badge / 评论逻辑。
     * 控制器自己按 `parsePlayPage()` 判页、找不到可采样视频就静默不挂载。
     */
    const ambilight = new AmbilightController(tokensCss);
    void ambilight.init();
    ctx.signal.addEventListener('abort', () => ambilight.destroy(), { once: true });

    /**
     * ## PCDN 诊断：加载观测采集器（T3，2026-11-19）
     *
     * 装上 `src/content/isolated/loading-trace.ts`：`PerformanceObserver`（resource,
     * `buffered: true`）+ `<video>` 事件，产出诊断面板要的时间轴与 host 统计。
     *
     * ## 为什么放在 `main()` 里而不是模块顶层
     *
     * 它需要一个**明确的卸载点**。`ctx.signal` 在扩展被重载 / 卸载时 abort，
     * 这是本仓库既有的生命周期出口（见 `main(ctx)` 顶部那段长注释）——
     * 放在模块顶层就没有 `ctx`，观察器会随着页面一直挂到进程结束。
     *
     * ## 它**只读**，不改本文件任何既有行为
     *
     * 采集器只写自己的内存状态：不发消息、不写 `chrome.storage`、不打印、
     * 不碰 DOM。所以装上之后扩展的既有逻辑（取流 / 面板 / 角标）**完全不变**。
     * 这也是本轮唯一允许的接入方式 —— 编排层的判断与顺序一个字都不能动。
     */
    const disposeLoadingTrace = installLoadingTrace();
    ctx.signal.addEventListener('abort', disposeLoadingTrace, { once: true });

    /**
     * ## SPA 换集 / 换推荐视频 → 按 URL 身份清空诊断观测（2026-11-20）
     *
     * 守的是"诊断面板不能把上一集的线路与时间轴算到新集名下"。
     *
     * 原来只有两条 cid 触发的兜底：PGC 挂在 `pgc-playview-stream`（只有换流成功才发，
     * 大会员完整流在 8 处早退，一条都不发）、UGC 挂在 `playurl-tracks`（只覆盖
     * `/x/player/playurl`）。现在改按**身份**监听页面导航，不依赖业务消息发不发。
     * 那两处 cid reset 保留：消息比 navigate 更早知道 cid 时仍是有效兜底，且
     * reset 只是换一份空 state，重复调用幂等。
     *
     * ## 为什么用 Navigation API 而不是 `wxt:locationchange`
     *
     * 后者在不支持 Navigation API 的浏览器里退化成每秒 `setInterval` 轮询；
     * 项目有"无常驻定时器"的硬纪律（曾因此白屏）。`minimum_chrome_version: 120`
     * 保证 Navigation API 原生可用，用 `ctx.signal` 一起卸载，不留全局监听。
     *
     * ## 为什么比身份而不是比 URL
     *
     * 切画质、`?t=`、追踪参数都会改 URL 但没换集 —— 见 `playPageIdentity()`。
     */
    const navigationApi = (globalThis as unknown as { navigation?: NavigateListenerHost })
      .navigation;
    if (navigationApi !== undefined) {
      navigationApi.addEventListener(
        'navigate',
        (ev) => {
          handlePlayPageNavigation(ev.destination.url, location.href);
        },
        { signal: ctx.signal },
      );
    }

    /**
     * popup / 诊断页**直连**查询当前页数据（不经 SW）。
     *
     * 用原生 `chrome.runtime.onMessage` 而不是 `browser.*`：
     * Edge 自带的 `browser` 命名空间会让 `sendResponse` + `return true` 静默失效
     * （见 `entrypoints/background.ts` 顶部注释）。这里同步应答，不返回 true。
     */
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      /**
       * ⚠️ **这里不能加 `dead()` 判断**（2026-10-27 踩到）。
       *
       * `ctx.isInvalid` 的 getter 是**带副作用的**：
       *
       * ```js
       * get isInvalid() {
       *   if (browser.runtime?.id == null) this.notifyInvalidated();  // ← abort！
       *   return this.signal.aborted;
       * }
       * ```
       *
       * 只要访问那一刻 `runtime.id` 读不到（SW 冷启动的瞬间就可能），
       * 它就会 **永久 abort 掉 ctx** —— 之后所有消息都不再应答，
       * 表现为「设置页的账号卡片读不到主账号」。
       *
       * 而这条判断本来就不必要：上下文失效后浏览器会**自动停用**这个监听器，
       * 我们不需要自己再问一遍。加它只带来了误判风险。
       *
       * 发送方向（`sendToBackground`）用 `dead()` 是对的 —— 那里是**发出去**
       * 才可能抛错，且即便误判也只是少发一条日志，不会让功能失效。
       */
      if ((msg as { type?: string } | undefined)?.type !== 'page/summary:get') return false;

      const view = pageState.view();
      sendResponse(
        view
          ? { type: 'page/summary:ok', view }
          : { type: 'page/summary:none', reason: 'not-ready' },
      );
      return false;
    });

    /**
     * popup 快照（`page/snapshot:get`）—— 给自动化 / bsk 用，**popup 不依赖它**。
     *
     * ## 为什么必须异步（返回 `true`）
     *
     * 与上一条不同：快照要账号摘要，而账号摘要只有 background 有。
     * 所以这里要 `await sendToBackground({type:'account/summary'})`，
     * 必须 `return true` 让 `sendResponse` 在回调之后仍然有效
     * （同步 `return false` 会让通道立刻关闭，应答丢失）。
     *
     * ## 为什么不复用 `page/summary:get`
     *
     * 那条是**同步**的、只回 `pageState`，且被 popup 与 options 用着。
     * 改成异步会动到两个现有调用方；而快照是"给机器看"的另一件事，
     * 分开两条通道互不影响。
     *
     * 组装逻辑在 `shared/utils/popup-snapshot.ts`（纯函数，有单测）——
     * 这里只负责取数。
     */
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if ((msg as { type?: string } | undefined)?.type !== 'page/snapshot:get') return false;

      void takeSnapshot().then(sendResponse);
      return true;
    });

    /**
     * **页面侧触发快照** —— 让 `bsk evaluate` 能直接拿到 JSON。
     *
     * ## 为什么需要它（2026-10-29）
     *
     * popup / options 都是 `chrome-extension://` 页面，而 bsk 的 Agent Window
     * 沙箱**按 URL 白名单**拒绝它们：`evaluate` 直接报
     * `operation denied by the Agent Window sandbox`。
     * 于是每个 UI 问题（主账号栏空着、画质区显示错话）都只能靠人点一次、
     * 肉眼描述 → 一轮排查来回三次。
     *
     * 而用 `page/snapshot:get` 也不行：那是 `chrome.runtime.onMessage` 通道，
     * 页面主世界的 `chrome` **没有 `runtime`**（实测：
     * `Cannot read properties of undefined (reading 'sendMessage')`）。
     *
     * 所以加一条**页面 → content** 的 postMessage 桥。用法：
     *
     * ```js
     * // bsk evaluate 里
     * window.postMessage({ __ns: '__PLUMA__', type: 'snapshot' }, '*');
     * window.addEventListener('message', e => {
     *   if (e.data?.__ns === '__PLUMA__' && e.data.type === 'snapshot-reply')
     *     console.log(JSON.stringify(e.data.snapshot));
     * });
     * ```
     *
     * ## 安全边界（**改这里之前先读完**）
     *
     * - **只读**：快照来自 `takeSnapshot()`，它只读 `pageState` 与两个 background 查询，
     *   **不改任何状态**。页面脚本伪造这条消息最多让**自己**多看到一份数据。
     * - **不含凭据**：`buildPageSnapshot` 的输出已经过 `AGENTS.md §5.2` 的约束
     *   （只有 uname / mid / vipLabel / expireAt / healthy 五个字段），
     *   `tests/unit/core/ui/page-snapshot.test.ts` 有序列化后 grep 的断言。
     *   但**主账号昵称与 mid 仍属账号标识** —— 页面脚本本来就能从
     *   `__INITIAL_STATE__` / cookie 读到同等的值，所以这里没有增加暴露面。
     * - **不回环**：只应答、不主动重发，且 `snapshot-reply` 的 `type` 与
     *   `snapshot` 不同名，不会自己触发自己。
     */
    window.addEventListener('message', (ev) => {
      const d = ev.data as { __ns?: string; type?: string } | null;
      if (!d || d.__ns !== NS || d.type !== 'snapshot') return;

      void takeSnapshot().then((reply) => {
        window.postMessage(
          {
            __ns: NS,
            type: 'snapshot-reply',
            snapshot: reply.snapshot,
            // ISOLATED world 的 PGC 重载诊断（MAIN world 读不到那个对象，见 `takeSnapshot`）
            pgcReload: 'pgcReload' in reply ? reply.pgcReload : null,
            /**
             * 取流身份的两个来源 + 耗时（2026-11-11，诊断用）。
             *
             * 面板胶囊不渲染、popup 里 `streaming/status` 返回 `undefined` ——
             * 这个字段让桥**一次就能对比**"消息通道"与"存储"两条路。
             * 只含 `'extension' | 'page' | null`，**不含任何凭据**。
             */
            streamingProbe: 'streamingProbe' in reply ? reply.streamingProbe : null,
          },
          '*',
        );
      });
    });

    /**
     * ## 诊断桥：`streaming-probe` —— 单独测 `streaming/status`（2026-11-11）
     *
     * ### 它回答什么问题
     *
     * 面板胶囊不渲染，怀疑 `streaming/status` 这条消息本身有问题。但：
     *   - 页面主世界**没有 `chrome.runtime`** → `bsk evaluate` 直接调不到
     *   - popup 是 `chrome-extension://` → bsk 沙箱按 URL 白名单拒绝
     *   - **只有 content script 有完整的 `chrome.runtime`**
     *
     * 所以这里开一条**只读、只测这一条消息**的桥。
     *
     * ### 为什么要带独立超时
     *
     * 三种机制必须区分开：
     *
     * | 结果 | 机制 |
     * | --- | --- |
     * | 立刻返回 `{type:'streaming/status:ok', identity:…}` | 通道正常，问题在别处 |
     * | 立刻返回 `undefined` | `sendResponse` 被丢弃（通道已关） |
     * | **超时（`timedOut: true`）** | Promise 永不 resolve（SW 挂起边界） |
     *
     * 没有超时的话，第三种会和"页面卡死"混在一起，**排查工具自己先挂住**。
     *
     * ### 安全边界（与 `snapshot` 同一条）
     *
     * - **只读**：不改任何状态
     * - **不含凭据**：只回 `identity`（`'extension' | 'page'`）与耗时
     * - **不回环**：`streaming-probe-reply` 与 `streaming-probe` 不同名
     */
    window.addEventListener('message', (ev) => {
      const d = ev.data as { __ns?: string; type?: string; probeTypes?: unknown } | null;
      if (!d || d.__ns !== NS || d.type !== 'streaming-probe') return;

      /**
       * ⚠️ 允许页面侧传一组消息类型来做**对照实验**。
       *
       * 白名单硬编码，**不接受任意类型** —— 这条桥是只读诊断通道，
       * 不开放成通用的"发任意消息"入口（那会绕过 `docs/guides/bsk-page-bridges.md` §3 的安全边界）。
       */
      const ALLOWED = ['streaming/status', 'proxy/status', 'account/summary'] as const;
      type Allowed = (typeof ALLOWED)[number];
      const requested = Array.isArray(d.probeTypes)
        ? d.probeTypes.filter((t): t is Allowed => ALLOWED.includes(t as Allowed))
        : (['streaming/status'] as Allowed[]);

      /**
       * ⚠️ 同时把 background 写进 `storage.local` 的**执行轨迹**带出来 ——
       * 那是唯一能看到 SW 内部执行到哪一步的手段（`bsk console` 读不到 SW）。
       */
      const readTrace = async (): Promise<unknown> => {
        try {
          const bag = await chrome.storage.local.get([
            'pluma:probe-streaming',
            'pluma:probe-types',
            'pluma:streaming-identity',
            'pluma:proxy-enabled',
            'pluma:probe-from-content',
            'pluma:probe-writecheck',
            'pluma:build-proof',
          ]);
          return {
            streaming: bag['pluma:probe-streaming'] ?? null,
            receivedTypes: bag['pluma:probe-types'] ?? null,
            /** content 刚写的键。**能读到 = content 侧 storage 读写正常** */
            contentWritten: bag['pluma:probe-from-content'] ?? null,
            /** background 自检：写完能不能读回。**有值 = listener 那次执行了** */
            writeCheck: bag['pluma:probe-writecheck'] ?? null,
            /**
             * ## 🔨 构建证明（2026-11-11）—— **真机验证的前置检查**
             *
             * background 每次 SW 启动都会写 `pluma:build-proof`。
             * 它存在 = **浏览器里跑的是带这段代码的产物**。
             *
             * 今天为此栽过两次：Edge 对解压扩展（`location:4`）有 SW 代码缓存，
             * `taskkill /F` + 重启浏览器清不掉，只有扩展页「重新加载」能清。
             * **没有这个键就当"跑的是旧代码"处理，不要继续验证。**
             */
            buildProof: bag['pluma:build-proof'] ?? null,
            /**
             * ## ⚠️ 运行中代码的自我指纹（2026-11-11）
             *
             * 关键判据：**能不能证明"浏览器跑的这份代码里含新增的探针字符串"**。
             *
             * - `runtimeVersion` 来自 `chrome.runtime.getManifest()` —— 它反映的是
             *   **当前加载的扩展包**，不是源码状态
             * - `probeKeyWritable`：本机能否写 `pluma:probe-types`（验证 storage 可用）
             *
             * 若 `runtimeVersion` 与 `.output/chrome-mv3/manifest.json` 的 version 一致，
             * 且 storage 可写，**那"探针键不出现"就只能归因于 background 那段代码没跑**。
             */
            runtimeVersion: chrome.runtime.getManifest().version,
            runtimeName: chrome.runtime.getManifest().name,
            /**
             * ⚠️ 这两个键用来验证 **content script 读到的分区
             * 与 background 写入的分区是不是同一个**。
             *
             * `incognito: 'split'` 下普通窗口与无痕窗口是**两个独立 SW**、
             * 共享同一份 `storage.local`。若它们不共享某个键，
             * 就会出现"background 写了、content 读不到"。
             */
            keysSeen: Object.keys(bag),
            identity: bag['pluma:streaming-identity'] ?? null,
            proxyEnabled: bag['pluma:proxy-enabled'] ?? null,
          };
        } catch {
          return null;
        }
      };

      const TIMEOUT_MS = 2000;

      const runOne = async (t: Allowed) => {
        /**
         * ## 探针第一步：**自己写一个 storage 键**
         *
         * 用来验证"content script 与 background 是不是同一个 `storage.local` 分区"。
         * 若 background 的探针键读不到、而这里写的键**能读到**，说明：
         *   - content 侧读写正常
         *   - **background 侧写进了另一个分区，或那段代码没跑**
         *
         * ⚠️ 必须放在 `runOne`（async）里：外层 `message` 回调不是 async。
         */
        await chrome.storage.local
          .set({ 'pluma:probe-from-content': Date.now() })
          .catch(() => undefined);

        const startedAt = Date.now();
        /**
         * ⚠️ **绕过 `sendToBackground` 直接调**，把异常原样抓出来。
         *
         * `sendToBackground` 内部 `catch { return null }` —— 它**吞掉**了
         * 真实的错误信息。而实测拿到的是 `undefined`（不是 `null`），
         * 说明那个 catch **根本没走**，是 `sendMessage` **正常 resolve 了 undefined**。
         *
         * 为了排除"其实是别的异常"，这里两条都测：
         *   - `raw`：直接 `browser.runtime.sendMessage`，异常原文
         *   - `viaHelper`：走 `sendToBackground`，看它吞成了什么
         */
        let raw: unknown;
        let rawError: string | null = null;
        try {
          raw = await browser.runtime.sendMessage({ type: t });
        } catch (e) {
          rawError = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
        }
        const rawMs = Date.now() - startedAt;

        const sent = sendToBackground({ type: t });
        const timeout = new Promise<{ timedOut: true }>((resolve) => {
          setTimeout(() => resolve({ timedOut: true }), TIMEOUT_MS);
        });
        const settled = sent.then((r) => ({
          timedOut: false as const,
          elapsedMs: Date.now() - startedAt,
          kind: r === undefined ? 'undefined' : r === null ? 'null' : 'value',
          shape:
            r === undefined ? 'undefined' : r === null ? 'null' : JSON.stringify(r).slice(0, 160),
        }));
        const viaHelper = await Promise.race([settled, timeout]);

        return {
          type: t,
          ...viaHelper,
          rawMs,
          rawError,
          rawShape:
            raw === undefined
              ? 'undefined'
              : raw === null
                ? 'null'
                : JSON.stringify(raw).slice(0, 160),
        };
      };

      void Promise.all(requested.map(runOne)).then(async (results) => {
        /**
         * 轨迹要在**消息发完之后**读 —— 此时 background 已经写过了。
         * 稍等一拍，避免和 SW 的 `storage.local.set` 抢跑。
         */
        await new Promise((r) => setTimeout(r, 120));
        const trace = await readTrace();
        window.postMessage({ __ns: NS, type: 'streaming-probe-reply', probe: results, trace }, '*');
      });
    });

    /**
     * **页面侧切换总开关** —— 让自动化能验「关开关 → 刷新 → 画质回落」。
     *
     * ## 为什么必须有它
     *
     * 验收第 5 条（关总开关 → 刷新 → 画质回落）与用户报的问题 5/6 都要求
     * **真的去拨那个开关**。而 popup / options 是 `chrome-extension://`，
     * bsk 沙箱拒绝 `evaluate`；页面主世界又没有 `chrome.storage`
     * （实测 `typeof chrome.storage === 'undefined'`）。
     * 所以只能由 content 转一手。
     *
     * ## ⚠️ 为什么**不用 token 做防护**（重要，别加回来）
     *
     * 第一反应是"带个随机 token 只让知道的人用"。**但 token 对页面是公开的**：
     * `tellMainWorld()` 把 `CHANNEL_TOKEN` 直接 `postMessage` 到 `'*'`，
     * 页面脚本加个监听器就能拿到。拿一个页面能读到的值当权限凭证是自欺。
     *
     * ## 真正的边界：**只允许写一个键，且只允许布尔值**
     *
     * 这条通道能做的事被硬限制在：
     *   - **只有一个目标**：总开关（`pluma:proxy-enabled`）。不开放任意 key。
     *   - **只接受 `true` / `false`**（`=== true` / `=== false` 严格判断，
     *     字符串 `"false"`、`1`、`null` 一律拒绝）。
     *   - 走的是与 popup **完全相同**的那条消息（`proxy/set`），
     *     所以"关开关 → 删两类 DNR 规则"的既有语义不受影响。
     *
     * 即使页面脚本伪造，它能达到的最坏效果是**帮用户点了一下总开关** ——
     * 而用户本来就能点，且 popup 会立刻显示状态变化。
     * **不能借此读到凭据、不能改白名单、不能改账号。**
     *
     * ## 与快照桥分开写（不合并）
     *
     * 一条只读、一条会改状态。合并成一个 handler 会让"能不能写"取决于
     * 中间某个分支，读代码的人无法一眼确认。**分开 = 边界可见。**
     */
    window.addEventListener('message', (ev) => {
      const d = ev.data as { __ns?: string; type?: string; enabled?: unknown } | null;
      if (!d || d.__ns !== NS || d.type !== 'set-proxy') return;

      /** 严格布尔：`"false"` / `1` / `null` 全部拒绝（见上面「真正的边界」） */
      const enabled = d.enabled === true ? true : d.enabled === false ? false : null;
      if (enabled === null) {
        window.postMessage(
          { __ns: NS, type: 'set-proxy-reply', ok: false, error: 'enabled 必须是布尔值' },
          '*',
        );
        return;
      }

      void sendToBackground({ type: 'proxy/set', enabled })
        .then((res) => {
          const r = res as { type?: string; enabled?: boolean; detail?: string } | null;
          const ok = r?.type === 'proxy/set:ok';
          window.postMessage(
            {
              __ns: NS,
              type: 'set-proxy-reply',
              ok,
              enabled: ok ? r?.enabled === true : enabled,
              ...(ok ? {} : { error: r?.detail ?? '切换失败' }),
            },
            '*',
          );
        })
        .catch((e: unknown) => {
          window.postMessage(
            {
              __ns: NS,
              type: 'set-proxy-reply',
              ok: false,
              error: e instanceof Error ? e.message.slice(0, 60) : 'unknown',
            },
            '*',
          );
        });
    });
    /**
     * **同页面板问取流数据**（2026-11-10 加，ADR 0033 阶段 2）。
     *
     * ## 为什么走 `window.postMessage` 而不是 chrome 消息
     *
     * `content.ts` 与 `content-panel.content.ts` 是**同一个标签页里的两个 content script**，
     * 它们共享同一个 `window`，所以 postMessage 是唯一不需要 background 中转的路。
     *
     * 两条 chrome 通道都不行，各有明确原因（**都真机踩过**）：
     *
     * | 通道 | 为什么不行 |
     * | --- | --- |
     * | `chrome.runtime.sendMessage`（面板发） | 只到 background / popup / options，**到不了同页 content script** |
     * | `chrome.tabs.sendMessage`（面板发） | MDN：发送方必须是 **privileged script**（background / popup / options）。**content script 不是 privileged** |
     *
     * 结果是面板拿不到 `PageTracksView`，画质 Tab 只有胶囊、没有解锁卡。
     *
     * ## 安全边界（改这里之前先读完）
     *
     * - **只读**：只回 `pageState.view()` 的当前快照，**不改任何状态**。
     * - **不含凭据**：`PageTracksView` 只有轨道数据 + 主账号的 uname/level/mid，
     *   本来就在页面 DOM / `__INITIAL_STATE__` 里公开。**没有 cookie、没有 token。**
     * - **没有可写操作**：这条分支不认识任何写指令（写走上面那条 `set-proxy`，边界独立）。
     * - **不回环**：`page-summary-reply` 与 `page-summary` 不同名，不会自己触发自己。
     * - **与主世界无关**：`main-world.js` 的监听器只认 `type === 'cfg'`，
     *   收到 `page-summary` 会直接 return（见该文件 3626-3628 行）。
     *
     * 页面脚本伪造 `page-summary` 的最坏效果是**让扩展多做一次只读查询** ——
     * 不扩大任何权限。
     */
    window.addEventListener('message', (ev) => {
      const d = ev.data as { __ns?: string; type?: string } | null;
      if (!d || d.__ns !== NS || d.type !== 'page-summary') return;

      window.postMessage(
        { __ns: NS, type: 'page-summary-reply', view: pageState.view() ?? null },
        '*',
      );
    });

    /**
     * **同页面板问加载快照**（T5）。
     *
     * ## 为什么另开一条，而不是塞进上面那条应答
     *
     * 两条数据来自不同的采集器（`page-state` 与 `loading-trace`），
     * 而且**失败语义不同**：取流数据拿不到 = 解锁卡不渲染（用户看不出差别）；
     * 加载快照拿不到 = 面板必须说「读取失败」。
     *
     * 合成一条的话，就得让"哪个字段缺了算哪一半没成"变成一个需要解释的判据 ——
     * `diagnostics.ts` 的 `logsMeta` 那件事已经证明这种合并最后一定被读错。
     *
     * ## 安全边界（与 `page-summary` 那条同一条）
     *
     * - **只读**：`getLoadingSnapshot()` 只读内存状态，不安装观察器、不清空、
     *   不写 `chrome.storage`、不发消息、不打印（`loading-trace.ts` 的三条硬约束）。
     * - **不含凭据**：快照里只有 hostname（`upsig` / `uparams` 那类 query 在采集侧
     *   就被丢掉了，见 `loading-trace.ts` 文件头第 1 条）。
     * - **不回环**：`loading-snapshot-reply` 与 `loading-snapshot` 不同名。
     * - 页面脚本伪造 `loading-snapshot` 的最坏效果是让扩展多做一次只读的内存拷贝。
     *
     * ⚠️ 面板侧对应的是 `panel-data.ts` 的 `fetchLoadingSnapshotViaPage()`，
     * 两边的 `type` 与 `NS` 必须一致，改一处必须改另一处。
     */
    window.addEventListener('message', (ev) => {
      const d = ev.data as { __ns?: string; type?: string } | null;
      if (!d || d.__ns !== NS || d.type !== 'loading-snapshot') return;

      window.postMessage(
        { __ns: NS, type: 'loading-snapshot-reply', snapshot: getLoadingSnapshot() },
        '*',
      );
    });

    /**
     * **主世界报告"我改了取流响应"**（2026-11-20，T11）。
     *
     * 这条不是诊断上报，是**时间轴上「扩展介入」节点的唯一数据源**：
     * 采集器读的是 ISOLATED 侧的 resource 条目，看不到主世界什么时候改写了
     * playurl —— 所以这个阶段一直在，却从来没有事件。
     *
     * ## 判据只有一条：`__PLUMA_EXT_PATCH__ === true`
     *
     * 主世界**只在真改过字段之后**发（`reportExtPatch()` 的两个调用点都在
     * `patchPlayurlXhrProgress()` 确认成功的那一行）。所以这里不做任何二次判断，
     * 只把时间戳交给采集器 —— 它负责"一次页面只记第一条"。
     *
     * ## 时间戳
     *
     * `at` 是主世界的 `performance.now()`，与采集侧同一时基（都以页面导航为原点）。
     * **必须是有限数**：我们两边都是自己写的，缺 `at` 说明有一侧改坏了，
     * 补一个 `performance.now()` 会把一个 bug 掩盖成"看起来正常的一毫秒"。
     *
     * 页面脚本伪造这条消息的最坏效果是让时间轴多一个「扩展介入」节点
     * （它会出现在诊断导出里）—— 不扩大任何权限、不触发任何写操作。
     */
    window.addEventListener('message', (ev) => {
      const d = ev.data as { __ns?: string; __PLUMA_EXT_PATCH__?: unknown; at?: unknown } | null;
      if (!d || d.__ns !== NS || d.__PLUMA_EXT_PATCH__ !== true) return;
      if (typeof d.at !== 'number' || !Number.isFinite(d.at)) return;

      noteExtPatch(d.at);
      // 把"扩展真的改写了取流响应"写进 diag（复用 page/quality 通道，零新增消息类型）
      reportQuality({ height: 0, note: '[ext-patch] 主世界确认改写取流响应' });
    });

    /**
     * **主世界报告"候选过滤做了什么"**（ADR 0038，2026-11-20 接线）。
     *
     * 这条上报只服务**诊断导出的 `filter` 字段**（`applied` / `rewritten` /
     * `proxied` / `fallbackKept` / `reason`）—— 改写本身已经在主世界同步完成了，
     * 这条消息**不参与任何判定**，晚到 / 丢了都只影响导出，不影响播放。
     *
     * ## 判据是"形状对"而不是"值可信"
     *
     * 页面脚本伪造它，最坏效果是让导出的数字变难看（多报几百条 rewritten）。
     * 它不驱动任何行为：没有开关、没有网络请求、没有写 storage。
     * 所以这里只做**类型收敛**（布尔 / 非负整数），不做来源校验 —— 与
     * `ext-patch` 那条同一条安全边界。
     *
     * `rewritten` / `proxied` / `fallbackKept` 收成"非负整数"：负数和 `NaN`
     * 一旦进到快照，导出里就会出现 `-3` 这种**看起来像统计口径问题**的数字。
     */
    window.addEventListener('message', (ev) => {
      const d = ev.data as {
        __ns?: string;
        type?: string;
        applied?: unknown;
        rewritten?: unknown;
        proxied?: unknown;
        fallbackKept?: unknown;
        reason?: unknown;
      } | null;
      if (!d || d.__ns !== NS || d.type !== 'pcdn-filter-stats') return;

      const toCount = (v: unknown): number =>
        typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
      const reason =
        d.reason === 'rulesMissing' || d.reason === 'off'
          ? (d.reason as 'rulesMissing' | 'off')
          : undefined;

      const applied = d.applied === true;
      const rewritten = toCount(d.rewritten);
      const proxied = toCount(d.proxied);
      const fallbackKept = toCount(d.fallbackKept);
      notePcdnFilter({
        applied,
        rewritten,
        proxied,
        fallbackKept,
        ...(reason !== undefined ? { reason } : {}),
      });
      // 写入侧纪律：只记布尔/计数/枚举，零 URL / 响应体
      reportQuality({
        height: 0,
        note: `[pcdn-filter] applied=${applied} rewritten=${rewritten} proxied=${proxied} fallbackKept=${fallbackKept}${reason !== undefined ? ` reason=${reason}` : ''}`,
      });
    });

    /**
     * 评论 IP 属地开关 → 镜像成 `documentElement[data-pluma-comment-ip]`（ADR 0049）。
     *
     * ## 为什么走 DOM 属性而不是消息
     *
     * 属地的观察器跑在 **MAIN world**（要读页面组件实例 `__data`，ISOLATED 看不到）；
     * 而开关存在 `storage.local`（ISOLATED 才能读）。两边的桥只需一个**主世界可读、
     * 能用属性观察器捕获**的信号 —— `document.documentElement` 上的一个属性正合适，
     * 比跨 world 的 postMessage 简单、也不会因时序丢事件。
     *
     * ## 先同步置 `'0'` 再异步读
     *
     * 脚本 `document_start` 就注入，读 storage 是异步的。在读到之前**必须先有一个确定
     * 的初值**，否则主世界的观察器可能拿不到属性、或读到上一次会话的残留 ——
     * 默认关（`'0'`，fail-closed）保证"读到之前什么都不显示"。
     */
    document.documentElement.setAttribute('data-pluma-comment-ip', '0');
    void readCommentIpEnabled()
      .then((on) => {
        document.documentElement.setAttribute('data-pluma-comment-ip', on ? '1' : '0');
      })
      .catch(() => {
        /* 读失败保持 '0'（关闭），不显示属地 */
      });

    /**
     * 树状楼中楼开关 → 镜像成 `documentElement[data-pluma-comment-tree]`（与 IP 属地同族）。
     *
     * ## 为什么要镜像
     *
     * 树观察器跑在 **MAIN world**（读组件 `__data` + 发只读 GET），而开关存在
     * `storage.local`（ISOLATED 才能读）。DOM 属性是主世界可读、属性观察器可捕获的桥。
     * 与 IP 属地**各用一个属性**，功能互不干扰（B5 隔离）。
     *
     * ## 先同步置 '0' 再异步读
     *
     * `document_start` 注入、读 storage 是异步的。读到之前必须有确定初值 ——
     * 默认关（fail-closed）保证"读到之前不改评论区排版"。
     */
    document.documentElement.setAttribute('data-pluma-comment-tree', '0');
    void readCommentTreeEnabled()
      .then((on) => {
        document.documentElement.setAttribute('data-pluma-comment-tree', on ? '1' : '0');
      })
      .catch(() => {
        /* 读失败保持 '0'（关闭） */
      });

    /**
     * 角标开关（设置页「显示」分区）。
     *
     * 读一次 + 监听变化：设置页保存后**不用刷新页面**角标就消失/出现，
     * 因为它只是不再渲染，不涉及 DNR 规则（那是总开关的事）。
     */
    void readBadgeEnabled().then((enabled) => {
      badgeEnabled = enabled;
      paintBadge();
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;

      /**
       * ## 总开关变化 → 同步本地标记（ADR 0028 第一层，跨标签页机制）
       *
       * `chrome.storage.onChanged` **在所有已打开的 B站标签页里都会触发**
       * （不只当前那个），所以这一个监听器就补掉了 ADR 0028 的「洞 3」：
       * 用户开着 5 个番剧标签页时，关一次开关，5 个页面的 `localStorage` 标记
       * 同时更新 —— 逐个刷新时全部回落。
       *
       * ## 为什么用 storage 事件而不是 `page/activate` 回包
       *
       * `page/activate` 只在**页面加载时**发一次。开关变化发生在页面已经加载完之后，
       * 那时不会再有回包。所以"拨开关"这个动作必须靠 storage 事件传播，
       * 否则用户得先刷新才生效 —— 而 popup 的提示语是"刷新生效"，
       * 意思是"刷新之后就生效"，不是"得先刷两次"。
       *
       * 标记写的是 `{at: <now>}`，主世界侧有 30 分钟 TTL（`PROXY_OFF_TTL_MS`）。
       */
      const proxyChange = changes[PROXY_ENABLED_KEY];
      if (proxyChange) {
        const off = proxyChange.newValue === false;
        writeProxyOffMark(off);
        /**
         * 同步更新"已知开关值"，让后续 `cfg` 报出真实状态。
         *
         * `newValue` 可能是 `undefined`（键被删）—— 那种情况不更新，
         * 保持上一次的已知值比"猜一个"更安全。
         */
        if (typeof proxyChange.newValue === 'boolean') {
          proxyEnabledKnown = proxyChange.newValue;
        }

        /**
         * ## 第三层：**重开**开关时清掉刷新护栏（ADR 0028 的「洞 2」）
         *
         * 只在 `oldValue === false && newValue === true` 这一个瞬间清 ——
         * **不能无条件清**。每次 storage 变化都清会废掉 `alreadyTried` 的
         * 防刷新循环本意（`pgc-reload-plan.ts` 的三条硬护栏之一）。
         *
         * 为什么要清：用户
         * ```
         * 关开关 → 缓存被清（第二层）、guard 保留
         * 重开开关 → 刷新 → 无缓存，该取流了
         *          → isAlreadyTried(guard) === true → 直接 return
         *          → 不取流、不刷新、无提示 → 停在试看，最长 10 分钟
         * ```
         * 这正是"开关的动作在另一个方向不生效"，与用户报的 bug 同类。
         *
         * ⚠️ 用 `=== false` / `=== true` 严格比较：`oldValue` 在"键从未存在过"
         * 时是 `undefined`，那种情况**不算重开**（用户从没开过，或存储被清过）。
         */
        if (isProxyReenabled(proxyChange.oldValue, proxyChange.newValue)) {
          const cleared = clearPgcReloadGuards();
          if (cleared > 0) {
            reportQuality({
              height: 0,
              note: `[PGC] 总开关已重开，已清 ${String(cleared)} 条刷新护栏（避免卡在试看）`,
            });
          }
        }
      }

      /**
       * ## 候选过滤开关变化 → **立刻重发 `cfg`**（ADR 0038，2026-11-20）
       *
       * 不重发的后果是"拨了开关要刷新才生效"—— 与 ADR 0028 那次
       * 「关开关后画质不回落」同一类：开关的动作在另一个方向不生效，用户以为功能坏了。
       *
       * ⚠️ 三个值全部按**已记住的真值**重发，绝不能靠 `tellMainWorld()` 的默认值：
       * `rewriteGate` 的默认是 `false`，一旦漏传，主世界会把**改写闸关掉** ——
       * 会员字段伪装、PGC 注入、候选过滤会一起停摆。
       *
       * ⚠️ `proxyEnabledKnown === null` 时**不发**：说明 `page/activate` 还没回包，
       * 那时 `enabled` 该报什么我们并不知道，硬发一条只会在真机日志里留下一个假状态。
       * 而 `page/activate` 是 `document_start` 就发的，这条 guard 只覆盖几百毫秒的窗口。
       */
      const filterChange = changes[PCDN_FILTER_ENABLED_KEY];
      if (filterChange && proxyEnabledKnown !== null) {
        const nextOn = filterChange.newValue === true;
        if (nextOn !== pcdnFilterKnown) {
          pcdnFilterKnown = nextOn;
          /**
           * ## 关掉开关 → **必须清 PGC 缓存**（2026-11-22，与写侧过滤配套）
           *
           * 写侧过滤（`prepareFullStream` 里那次 `rewriteDashOf`）让
           * `pluma:pgc-vi:<cid>` / `pluma:pgc-playurl-cache` 里**永久携带**换过的
           * authority，TTL 是 100 分钟。用户关掉开关后刷新，主世界照旧从
           * `sessionStorage` 同步读走这份缓存并注入 —— 注入的仍是**过滤过**的流。
           *
           * 结果：**关开关不生效**（画质、线路都没回落），最长持续 100 分钟。
           * 这正是 ADR 0028 那一类「开关的动作在另一个方向不生效」的 bug，
           * 也是本功能自己上一次踩过的坑（"拨了开关要刷新才生效"）。
           *
           * 只清 `sessionStorage` 不够 —— `storage.local` 里那份 LRU 会在下一次
           * 进同一集时被读出来，所以两处都清（与 `disabled` 分支同一手法）。
           *
           * ### ⚠️ 只清"开→关"这一个方向
           *
           * `nextOn === false` 且 `pcdnFilterKnown` 原来是 `true`。**从没开过**
           * （键被删 / 首次安装 / 存储被清 → `newValue === undefined`）不算关闭，
           * 那时也没有需要清的缓存。
           *
           * 关→开**不清**：缓存里那份是过滤过的、正是新状态想要的，清掉反而要重新取流。
           *
           * ### 代价：可能掉回试看 —— 但那正是"关掉"的语义
           *
           * 清掉缓存后，下一次加载 `prepareFullStream` 会重新取流、重新写缓存。
           * 在那之前若当前页面的播放器已经用掉了旧缓存，用户可能停在试看 ——
           * **这是正确行为**：关掉开关就不该再注入扩展账号的流。
           *
           * ### ⚠️ 绝不清 `pluma:pgc-reload:` 护栏
           *
           * 那是 ADR 0030 的三条硬护栏之一。清掉会让"取流 → 刷新 → 又没有缓存 → 再取 → 再刷"
           * 变成死循环。`clearPgcSessionCache()` 只清 `pluma:pgc-vi:` 前缀（见它的文档表格），
           * `clearPgcCache()` 只删 `pluma:pgc-playurl-cache` 这一个键 —— 两者都不碰护栏。
           */
          if (nextOn === false) {
            const purged = clearPgcSessionCache();
            void clearPgcCache();
            reportQuality({
              height: 0,
              note:
                `[PCDN] 候选过滤已关闭，已清 ${String(purged)} 条 PGC 同步缓存 + 持久缓存` +
                '（否则关掉后仍会注入过滤过的流）',
            });
          }
          tellMainWorld(
            proxyEnabledKnown,
            activatedKnown ?? undefined,
            rewriteGateKnown,
            pcdnFilterKnown,
          );
          reportQuality({
            height: 0,
            note: `[PCDN] 候选过滤已${nextOn ? '打开' : '关闭'}（已重发 cfg，无需刷新）`,
          });
        }
      }

      /**
       * 评论 IP 属地开关 → 同步镜像到 DOM 属性（ADR 0049）。
       *
       * 主世界观察器只认 `documentElement[data-pluma-comment-ip === '1']`；
       * 这里把 `storage.local` 的变化实时翻成属性，主世界据此增删属地，**无需刷新**。
       * `newValue` 可能是 `undefined`（键被删）—— 只有显式 `=== true` 才算开，
       * 其余一律 `'0'`（fail-closed）。
       */
      const commentIpChange = changes[COMMENT_IP_ENABLED_KEY];
      if (commentIpChange) {
        document.documentElement.setAttribute(
          'data-pluma-comment-ip',
          commentIpChange.newValue === true ? '1' : '0',
        );
      }

      /**
       * 树状楼中楼开关 → 同步镜像到 DOM 属性。
       *
       * 主世界观察器只认 `documentElement[data-pluma-comment-tree === '1']`；
       * 面板拨开关后**无需刷新**即时建树 / 摘除。只有显式 `=== true` 才算开，
       * 其余（`undefined` 键被删 / 读失败）一律 `'0'`（fail-closed）。
       */
      const commentTreeChange = changes[COMMENT_TREE_ENABLED_KEY];
      if (commentTreeChange) {
        document.documentElement.setAttribute(
          'data-pluma-comment-tree',
          commentTreeChange.newValue === true ? '1' : '0',
        );
      }

      /**
       * 视频环境光：只把两个存储键转发给控制器，启停 / 热切换都在控制器内完成。
       * 必须放在 BADGE 那段 `if (!change) return` **之前**，否则环境光变化会被
       * 那句提前返回吞掉（面板拨了开关但页面没反应）。
       */
      ambilight.onStorageChanged(changes, area);

      const change = changes[BADGE_ENABLED_KEY];
      if (!change) return;
      badgeEnabled = change.newValue !== false;
      paintBadge();
    });
    listenMainWorld();

    /**
     * 主世界脚本由浏览器在 `document_start` 直接注入
     * （`entrypoints/main-hook.content.ts`，`world: 'MAIN'`），这里**不再手工注入**。
     *
     * 只留一条可观测的自检：确认它真的跑起来了。没跑起来时诊断日志会明确说出来，
     * 而不是表现为"功能莫名其妙不生效"。
     */
    reportQuality({
      height: 0,
      note:
        (window as unknown as Record<string, unknown>).__PLUMA_MAIN__ === true
          ? '主世界已就绪（MAIN world 内容脚本）'
          : '主世界未就绪（检查 manifest 里是否有 world:MAIN 的内容脚本）',
    });

    report();

    /**
     * PGC：刷新后把播放位置还原（P2 的代价补偿）。
     *
     * 只在 PGC 播放页跑；`restoreResumeTime` 内部会**先看有没有记录**，
     * 没有记录就什么都不做 —— 所以普通视频页 / 首次进入都不会挂定时器。
     */
    const pgcPage = parsePlayPage(location.href);
    if (pgcPage?.kind === 'pgc') {
      const cid = pgcPage.epId ?? pgcPage.seasonId ?? '';
      if (cid) {
        restoreResumeTime(cid, (detail) =>
          reportQuality({ height: 0, note: `[PGC] 位置恢复：${detail}` }),
        );
      }
    }

    if (document.readyState === 'loading') {
      document.addEventListener(
        'DOMContentLoaded',
        () => {
          report();
          watchPlaybackQuality(reportQuality);
        },
        { once: true },
      );
    } else {
      watchPlaybackQuality(reportQuality);
    }
  },
});
