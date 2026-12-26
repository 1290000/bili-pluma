/**
 * `www.bilibili.com` 全站的**视觉清理**入口（ADR 0031 决定二）。
 *
 * ## 边界：能力划分，不是站点划分
 *
 * 本入口只管「改页面长什么样」，**绝不**做取流相关的事：
 * 不读 cookie、不发请求、不改响应、不碰播放器内部节点。
 *
 * 取流由 `entrypoints/content.ts` 负责（只注入 `/video/*` 与 `/bangumi/play/*`）。
 * 两者**互不调用、互不读对方状态**，各自独立失效。
 *
 * ## 为什么 matches 是全站而不是只写首页
 *
 * 2026-10-31 实测：**视频详情页同样有 3 个可见广告单元**
 * （`.ad-report.strip-ad.left-banner` 668×56、`.ad-report` 350×104、
 * `.ad-report.ad-floor-exp` 350×175）。只在首页注入会漏掉它们。
 *
 * 所以 matches 放宽到整站，**由下面的 URL 分支决定做什么** ——
 * 这是"能力范围"的放宽（已在 ADR 0031 记录），不是权限放宽
 * （`host_permissions` 本来就有 `*://*.bilibili.com/*`）。
 *
 * ## ⚠️ 硬约束（ADR 0031）
 *
 * 1. **不认识的页面直接 return**，不许"顺手也清一下"
 * 2. **绝不碰播放器内部节点**（`.bpx-player-*`、`video`）
 * 3. 新增作用面必须先改 ADR
 */

import {
  computeZoomFromMirror,
  readBootMirror,
  sameHomeBeautifyState,
  writeBootMirror,
  writeZoomMirror,
} from '@/src/content/home-beautify/boot-mirror';
import { applyAdClean, ensureAdStyle, installAdObserver } from '@/src/content/site-clean/ads';
import { applyBodyClasses } from '@/src/content/site-clean/body-classes';
import {
  normalizeCleanPreferences,
  type CleanPreferences,
} from '@/src/content/site-clean/clean-options';
import {
  applyHomeClean,
  installCleanObserver,
  markCategoryCards,
} from '@/src/content/site-clean/home-clean';
import { syncPgcPayTipFor, type PayTipPageKind } from '@/src/content/site-clean/pgc-pay-tip-css';
import { createHomeBeautifyController } from '@/src/content/home-beautify/controller';
import {
  applyHomeBeautifyChange,
  type HomeBeautifyState,
} from '@/src/content/home-beautify/settings';
import { normalizeHomeBeautifySettings } from '@shared/types/home-beautify';
import {
  CLEAN_OPTIONS_CHANGED_KEY,
  HOME_BEAUTIFY_ENABLED_KEY,
  HOME_BEAUTIFY_SETTINGS_KEY,
  readRawCleanOptions,
} from '@platform/storage/ui-prefs-store';
import { parsePlayPage } from '@shared/utils/video-page';
// tokens.css 的**原始文本**，注入首页美化 <style> 用。
// ⚠️ content 子模块只接收文本参数（不 import @design/*）；scopeTokensCss 在 content 内做。
import tokensCss from '@/src/design/tokens.css?raw';
// B-lite（ADR 0056）：shadow 内 `--mui-*` 令牌 + kit CSS 子集（icon / base-lite / button）
import muiTokensCss from '@/src/ui-kit/tokens.css?raw';
import kitIconCss from '@/src/ui-kit/icon.css?raw';
import kitBaseLiteCss from '@/src/ui-kit/base-lite.css?raw';
import kitButtonCss from '@/src/ui-kit/button.css?raw';

const kitCss = [kitIconCss, kitBaseLiteCss, kitButtonCss].join('\n');

/** 缩放基准存储键（与 `boot-mirror.ts` 的 `ZOOM_MIRROR_KEY` 对应：镜像只是它的本地快照） */
const BEAUTIFY_BASELINE_DPR_KEY = 'pluma:beautify-baseline-dpr';

/**
 * 一次 `chrome.storage.local.get(keys)` 取回本页启动所需的全部原始值（ADR 0072）。
 *
 * 旧实现拆成 `readHomeBeautifyState()`（2 次 get）+ `readRawCleanOptions()`（1 次）
 * + `readBeautifyZoom()`（1 次）并发发起，仍是 3–4 次独立 IPC；现在合并成 1 次。
 * `ok=false` 表示存储读取失败 —— 调用方据此避免把「读不到基准」误当成「没有基准」写回存储。
 */
async function readBootStorage(
  keys: readonly string[],
): Promise<{ ok: boolean; bag: Record<string, unknown> }> {
  try {
    const raw = await chrome.storage.local.get([...keys]);
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      return { ok: true, bag: raw as Record<string, unknown> };
    }
    return { ok: true, bag: {} };
  } catch {
    return { ok: false, bag: {} };
  }
}

/**
 * 算「当前页相对缩放比」（ADR 0058，与 `computeZoomFromMirror` 同一口径）：
 * 用户可能给 www 站设过独立缩放（如 110%），顶栏用 1/zoom 反向补偿。
 * 基准取同屏幕宽度下见过的最小 dpr；缺失 / 换屏 / 读取失败 → 以当前 dpr 为基准（返回 1）。
 * 基准需要更新时异步写回（不阻塞启动对齐），并同步刷新镜像。
 */
function resolveBeautifyZoom(stored: unknown, storageOk: boolean): number {
  try {
    const dpr = window.devicePixelRatio || 1;
    const screenW = window.screen?.width ?? 0;
    const record =
      stored && typeof stored === 'object'
        ? (stored as { dpr?: unknown; screenW?: unknown })
        : undefined;
    let base =
      storageOk &&
      typeof record?.dpr === 'number' &&
      Number.isFinite(record.dpr) &&
      record.dpr > 0 &&
      record.screenW === screenW
        ? record.dpr
        : 0;
    if (base === 0 || dpr < base) {
      base = dpr;
      if (storageOk) {
        void chrome.storage.local
          .set({ [BEAUTIFY_BASELINE_DPR_KEY]: { dpr: base, screenW } })
          .catch(() => undefined);
      }
    }
    if (storageOk) writeZoomMirror(window, { base, screenW });
    const ratio = dpr / base;
    return Number.isFinite(ratio) && ratio > 0.5 && ratio < 2 ? ratio : 1;
  } catch {
    return 1;
  }
}

/**
 * 动态页 / 动态详情页的 body 类名（「保留动态页推广卡」，ADR 0067 / 0071）：
 * `document_start` 时 body 可能还没解析 → 等 body 出现后立即补一次（只保留一个等待观察器）。
 */
let bodyClassObserver: MutationObserver | null = null;
function applyBodyClassesWhenReady(options: CleanPreferences['options']): void {
  if (document.body) {
    bodyClassObserver?.disconnect();
    bodyClassObserver = null;
    applyBodyClasses(options, document.body);
    return;
  }
  const root = document.documentElement;
  if (!root || typeof MutationObserver === 'undefined') return;
  bodyClassObserver?.disconnect();
  const obs = new MutationObserver(() => {
    if (!document.body) return;
    obs.disconnect();
    if (bodyClassObserver === obs) bodyClassObserver = null;
    applyBodyClasses(options, document.body);
  });
  bodyClassObserver = obs;
  try {
    obs.observe(root, { childList: true, subtree: true });
  } catch {
    bodyClassObserver = null;
  }
}

/** 本页要做什么（类型由 `pgc-pay-tip-css.ts` 定义，与注入闸门共用一份；ADR 0058 增 search，ADR 0060 增 space，ADR 0062 增 dynamic，ADR 0063 增 dynamic-detail，ADR 0064 增 history，ADR 0065 增 live） */
type PageKind =
  | PayTipPageKind
  | 'search'
  | 'space'
  | 'dynamic'
  | 'dynamic-detail'
  | 'history'
  | 'live'
  | 'message';

/**
 * 判断当前页属于哪一类。
 *
 * ⚠️ **不复用 `parsePlayPage()`**：那是"这是不是受支持的播放页"的判据（只认
 * `/video/BV…` 与 `/bangumi/play/ep…`），服务于取流链路。
 * 这里要回答的是"这是哪一类视觉清理场景"，语义不同，且还要认出首页。
 *
 * 本文件是 content 入口，`/video/` 字面量已在 `check-page-gate.mjs` 的
 * `NON_PLAY_PAGE_ENTRIES` 白名单内，合法。
 */
function detectPage(url: string): PageKind {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return 'other';
  }
  // 搜索结果页（search.bilibili.com 独立子域，ADR 0058）：只做美化，不做广告 / 首页净化
  if (u.hostname === 'search.bilibili.com') return 'search';
  // 个人空间页（space.bilibili.com 独立子域，ADR 0060）：只做美化，不做广告 / 首页净化
  if (u.hostname === 'space.bilibili.com') return 'space';
  // 消息中心页（message.bilibili.com 独立子域，ADR 0070）：整站只做美化（哈希路由 #/whisper / #/reply / …）
  if (u.hostname === 'message.bilibili.com') return 'message';
  // 直播播放页（live.bilibili.com 独立子域，ADR 0065）：只认「直播间」路径
  // （`/<数字房间号>` 与 `/blanc/<数字房间号>`）；直播首页 / 分区页 / 活动页 → 'other' 不动作
  if (u.hostname === 'live.bilibili.com') {
    const parts = u.pathname.split('/').filter((part) => part !== '');
    const isRoom =
      (parts.length === 1 && /^\d+$/.test(parts[0] ?? '')) ||
      (parts.length === 2 && parts[0] === 'blanc' && /^\d+$/.test(parts[1] ?? ''));
    return isRoom ? 'live' : 'other';
  }
  // 动态首页 / 动态详情页（t.bilibili.com 独立子域，ADR 0062 / 0063）：只做美化，不做广告 / 首页净化
  if (u.hostname === 't.bilibili.com') {
    if (u.pathname === '/' || u.pathname === '/index.html') return 'dynamic';
    // 动态详情页：`t.bilibili.com/<数字 id>`（ADR 0063）
    if (/^\/\d+\/?$/.test(u.pathname)) return 'dynamic-detail';
    return 'other';
  }
  if (u.hostname !== 'www.bilibili.com' && u.hostname !== 'bilibili.com') return 'other';

  // 动态详情页（www.bilibili.com/opus/<id>，ADR 0063）：只做美化，不做广告 / 首页净化
  if (u.pathname.startsWith('/opus/')) return 'dynamic-detail';

  // 历史记录页（www.bilibili.com/history，ADR 0064；旧地址 /account/history 会重定向到 /history）：
  // 只做美化，不跑广告清理 / 首页净化
  if (
    u.pathname === '/history' ||
    u.pathname === '/history/' ||
    u.pathname === '/account/history' ||
    u.pathname === '/account/history/'
  ) {
    return 'history';
  }

  // 首页：根路径或首页分区页 /v/*
  if (u.pathname === '/' || u.pathname === '/index.html' || u.pathname.startsWith('/v/')) {
    return 'home';
  }
  // 视频详情页
  if (u.pathname.startsWith('/video/')) return 'video';

  /**
   * 番剧 / 国创页（2026-11-28 新增，**只有一条 CSS**，见 `pgc-pay-tip-css.ts`）。
   *
   * ⚠️ 判据走 `parsePlayPage()`，**不在这里手写番剧路径正则**：
   * 那是"是不是受支持的播放页 / 哪一类"的唯一真相源（ADR 0031 硬约束的同一道理）。
   * 本文件**只用它回答"是不是 pgc"**，不用它做任何取流判断。
   */
  if (parsePlayPage(url)?.kind === 'pgc') return 'pgc';

  // 其它（空间、搜索…）**不在本次范围**，直接不动作
  return 'other';
}

export default defineContentScript({
  /**
   * ⚠️ 字面量。WXT 生成 manifest 时对入口文件做静态分析，取不到跨文件常量。
   *
   * 全站注入由 `detectPage()` 在运行时收窄 —— 见文件头的三条硬约束。
   */
  matches: [
    '*://www.bilibili.com/*',
    '*://search.bilibili.com/*',
    '*://space.bilibili.com/*',
    '*://t.bilibili.com/*',
    '*://live.bilibili.com/*',
    '*://message.bilibili.com/*',
  ],

  /**
   * `document_start`：广告卡片随推荐流异步插入，
   * 样式先就位才能避免用户先看到广告再闪一下。
   */
  runAt: 'document_start',

  async main(ctx): Promise<void> {
    const kind = detectPage(location.href);

    // 不认识的页面：什么都不做（ADR 0031 硬约束 1）
    if (kind === 'other') return;

    const isBeautifyOnly =
      kind === 'search' ||
      kind === 'space' ||
      kind === 'dynamic' ||
      kind === 'dynamic-detail' ||
      kind === 'history' ||
      kind === 'live' ||
      kind === 'message';

    /**
     * 美化状态存储键（与缩放基准一起**一次批量读**，ADR 0072）。
     * 纯美化页不读净化偏好；首页 / 视频页 / 动态页额外把 `CLEAN_OPTIONS_CHANGED_KEY` 并进同一批。
     */
    const beautifyKeys = [
      HOME_BEAUTIFY_ENABLED_KEY,
      HOME_BEAUTIFY_SETTINGS_KEY,
      BEAUTIFY_BASELINE_DPR_KEY,
    ] as const;
    const stateFromBag = (bag: Record<string, unknown>): HomeBeautifyState => ({
      enabled: bag[HOME_BEAUTIFY_ENABLED_KEY] !== false,
      settings: normalizeHomeBeautifySettings(bag[HOME_BEAUTIFY_SETTINGS_KEY]),
    });

    /**
     * ## 番剧 / 国创页：**只做一件事，然后 return**（2026-11-28）
     *
     * 窄到什么程度（硬约束，别扩）：
     * - **不**调 `ensureAdStyle` / `applyAdClean` / `installAdObserver` / `applyHomeClean`
     *   —— 那是把整套净化搬到番剧页，不是用户要的
     * - **不**扫 DOM、**不**装 MutationObserver
     * - 只注入一条 CSS（藏掉「本片是大会员专享内容」提示条）
     *
     * 边界来源：[ADR 0047](../../docs/decisions/0047-pgc-pay-tip-overlay-hidden.md)
     */
    if (kind === 'pgc') {
      const rawClean = await readRawCleanOptions().catch(() => undefined);
      let prefs = normalizeCleanPreferences(rawClean);
      syncPgcPayTipFor(kind, prefs.options.adEnabled);

      // 设置页改偏好 → 立即生效。只切这一条 <style>，不触发任何扫描。
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'local' || !changes[CLEAN_OPTIONS_CHANGED_KEY]) return;
        prefs = normalizeCleanPreferences(changes[CLEAN_OPTIONS_CHANGED_KEY].newValue);
        syncPgcPayTipFor(kind, prefs.options.adEnabled);
      });

      // ⚠️ 必须 return：下面那段会装上整套广告清理的样式与观察器
      return;
    }

    /**
     * 启动镜像（ADR 0071）：`document_start` 同步读 `localStorage` 镜像，
     * 美化开启时**立刻**注入（不等 storage 异步往返）→ 首帧即美化样式，不再先闪一遍原版。
     */
    const boot = readBootMirror(window);
    const bootZoom = computeZoomFromMirror(window);

    /**
     * ## 搜索结果页（search.bilibili.com，ADR 0058）/ 个人空间页（space.bilibili.com，ADR 0060）/
     * 动态首页（t.bilibili.com，ADR 0062）/ 动态详情页（t.bilibili.com/<id> 与 www.bilibili.com/opus/<id>，ADR 0063）/
     * 历史记录页（www.bilibili.com/history，ADR 0064）/ 直播播放页（live.bilibili.com/<id>，ADR 0065）/
     * 消息中心页（message.bilibili.com，ADR 0070）：**只做美化**
     *
     * - 不跑广告清理 / 首页净化（那几套是 www 站内的能力；直播页的水印隐藏由独立的 content-live 负责）；
     * - 复用同一个 `createHomeBeautifyController` → 同一份存储键 / 同一套令牌与视频卡规格；
     * - 与首页一致：默认开（仅显式 `false` 关闭）、关闭零残留、storage.onChanged 立即生效；
     * - 启动镜像命中时在首个 await 之前同步注入（ADR 0071）；
     * - 美化状态 + 缩放基准（+ 动态页的净化偏好）合并成**一次**存储读取（ADR 0072）。
     */
    if (isBeautifyOnly) {
      const controller = createHomeBeautifyController({
        doc: document,
        page: kind,
        tokensCss,
        muiTokensCss,
        kitCss,
        zoom: bootZoom,
        warn: (message) => console.warn(message),
      });
      if (boot && boot.enabled) controller.apply(boot);
      ctx.onInvalidated(() => controller.dispose());

      const needsClean = kind === 'dynamic' || kind === 'dynamic-detail';
      const { ok, bag } = await readBootStorage(
        needsClean ? [...beautifyKeys, CLEAN_OPTIONS_CHANGED_KEY] : beautifyKeys,
      );
      const real = stateFromBag(bag);
      const zoom = resolveBeautifyZoom(bag[BEAUTIFY_BASELINE_DPR_KEY], ok);
      writeBootMirror(window, real);
      let state: HomeBeautifyState = real;
      if (!(boot && boot.enabled && sameHomeBeautifyState(boot, real))) {
        // 镜像缺失 / 被别处改旧 / 首次访问：用真实状态对齐（enabled=false 时由 apply 撤回）
        controller.apply(real);
      }
      if (Math.abs(zoom - bootZoom) > 0.001) controller.setZoom(zoom);

      // 动态页不跑整套广告扫描，但净化面板的「保留动态页推广卡」开关需要样式 + body 类名
      if (needsClean) {
        const prefs = normalizeCleanPreferences(bag[CLEAN_OPTIONS_CHANGED_KEY]);
        ensureAdStyle();
        applyBodyClassesWhenReady(prefs.options);
      }

      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'local') return;
        if (changes[HOME_BEAUTIFY_ENABLED_KEY] || changes[HOME_BEAUTIFY_SETTINGS_KEY]) {
          state = applyHomeBeautifyChange(state, changes);
          writeBootMirror(window, state);
          controller.apply(state);
        }
        if (
          (kind === 'dynamic' || kind === 'dynamic-detail') &&
          changes[CLEAN_OPTIONS_CHANGED_KEY]
        ) {
          applyBodyClassesWhenReady(
            normalizeCleanPreferences(changes[CLEAN_OPTIONS_CHANGED_KEY].newValue).options,
          );
        }
      });
      return;
    }

    /**
     * 页面美化（首页 ADR 0052 / 视频详情页 ADR 0059）—— 与净化 / 广告互不引用：
     * 独立 `<style id="pluma-home-beautify-style">` + 独立根属性；同一份存储键 / 令牌 / 顶栏组件，
     * 只是页面级 CSS 按作用页切换（`page: 'home' | 'video'`）。
     * ⚠️ 视频页只做视觉样式：不碰 `#bilibili-player` 内部节点（`.bpx-player-*` / `video`），
     * 不拦截播放 / 弹幕 / 评论树 / IP 属地 / 环境光任何逻辑。
     */
    const beautifyController =
      kind === 'home' || kind === 'video'
        ? createHomeBeautifyController({
            doc: document,
            page: kind === 'video' ? 'video' : 'home',
            tokensCss,
            muiTokensCss,
            kitCss,
            zoom: bootZoom,
            warn: (message) => console.warn(message),
          })
        : null;
    let beautifyState: HomeBeautifyState | null = null;
    if (beautifyController) {
      if (boot && boot.enabled) {
        beautifyState = boot;
        beautifyController.apply(boot);
      }
      ctx.onInvalidated(() => beautifyController.dispose());
    }

    /**
     * 一次批量读回：美化状态 + 缩放基准 + 净化偏好（ADR 0072，旧实现是 3–4 次独立 IPC）。
     * 净化偏好用 `normalizeCleanPreferences` 完整归一化（首页净化需要 `{ options, hideCategories }`）。
     */
    const { ok, bag } = await readBootStorage([...beautifyKeys, CLEAN_OPTIONS_CHANGED_KEY]);
    let prefs: CleanPreferences = normalizeCleanPreferences(bag[CLEAN_OPTIONS_CHANGED_KEY]);

    if (beautifyController) {
      const real = stateFromBag(bag);
      const zoom = resolveBeautifyZoom(bag[BEAUTIFY_BASELINE_DPR_KEY], ok);
      writeBootMirror(window, real);
      if (!beautifyState || !sameHomeBeautifyState(beautifyState, real)) {
        beautifyState = real;
        beautifyController.apply(real);
      }
      if (Math.abs(zoom - bootZoom) > 0.001) beautifyController.setZoom(zoom);
    }

    // 样式与 body 类名先就位（早于卡片渲染）
    ensureAdStyle();
    applyAdClean(prefs.options, document);

    /**
     * 动态监听：推荐流无限滚动、视频页右栏异步渲染，
     * 都需要持续补标记。
     */
    const { stop: stopAds } = installAdObserver(
      document,
      () => {
        console.warn('[pluma] 未找到已知内容容器 —— 广告清理可能已因 B站 改版失效');
      },
      // applyAdClean 刚做过整页全量标记（ADR 0072）：不重复扫第二遍
      { initialScan: false },
    );
    ctx.onInvalidated(stopAds);

    /**
     * 首页净化（仅首页）—— 视频页没有 `.floor-single-card` 分类推荐位。
     */
    let stopHome: (() => void) | null = null;
    if (kind === 'home') {
      applyHomeClean(prefs, document);
      const { stop } = installCleanObserver(
        () => prefs,
        document,
        () => {
          console.warn('[pluma] 首页推荐流容器 15 秒内未出现 —— 净化规则可能已因 B站 改版失效');
        },
      );
      stopHome = stop;
      ctx.onInvalidated(stop);
    }

    // 设置页改偏好 → 立即生效（与角标开关同一模式，见 02-ui-spec §4.3）
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      if (changes[CLEAN_OPTIONS_CHANGED_KEY]) {
        prefs = normalizeCleanPreferences(changes[CLEAN_OPTIONS_CHANGED_KEY].newValue);
        // applyAdClean 内部已「先切 body 类名 → 再全量标记」（ADR 0073），不需要再补一次全扫
        applyAdClean(prefs.options, document);
        if (kind === 'home') {
          applyHomeClean(prefs, document);
          // 观察器默认不标记分类（用户没隐藏任何分类时零成本）；一旦勾了分类，
          // 需要给**已存在**的专题卡补标一次（新增卡片由观察器增量补标，ADR 0072）
          if (prefs.hideCategories.length > 0) markCategoryCards(document);
        }
      }
      // 美化两个键：折叠状态后立即重放（开 → 更新 style；关 → revoke 零残留）；首页与视频页共用
      if (
        beautifyController &&
        beautifyState &&
        (changes[HOME_BEAUTIFY_ENABLED_KEY] || changes[HOME_BEAUTIFY_SETTINGS_KEY])
      ) {
        beautifyState = applyHomeBeautifyChange(beautifyState, changes);
        writeBootMirror(window, beautifyState);
        beautifyController.apply(beautifyState);
      }
    });

    void stopHome;
  },
});
