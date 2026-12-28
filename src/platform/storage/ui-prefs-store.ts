/**
 * 界面偏好（页内角标开关、页内侧栏面板入口开关）。
 *
 * ## 为什么单独一个文件
 *
 * 这些值有**多个读者**：popup / 设置页（写）和 content script（读，
 * 决定要不要渲染）。放在 `platform/storage/` 是因为它是"落盘 + 跨环境共享"，
 * 和 `stats-store` / `health-store` 同一性质。
 *
 * ## 默认值口径（用户 2026-12-26 统一调整）
 *
 * - **默认开**（只有显式存过 `false` 才算关，`!== false`）：面板入口、屏蔽 PCDN 线路、
 *   评论 IP 属地、树状楼中楼、视频环境光、首页美化、直播间快捷键；
 * - **默认关**（只有显式存过 `true` 才算开，`=== true`）：使用取流账号播放、首页推荐流、
 *   页内角标、直播间自动最高画质；净化选项（删除广告等）与分类默认值在 `clean-options.ts` 单一真相源；
 * - 脏值 / 键不存在按各自默认值处理，不把非布尔 truthy 误当开关。
 */

import {
  AMBILIGHT_DIFFUSION_DEFAULT,
  AMBILIGHT_DIFFUSIONS,
  type AmbilightDiffusion,
} from '../../shared/types/ambilight';
import {
  normalizeHomeBeautifySettings,
  type HomeBeautifySettings,
} from '../../shared/types/home-beautify';

const BADGE_KEY = 'pluma:badge-enabled';

/** 供 content script 监听 `storage.onChanged` 时比对键名 */
export const BADGE_ENABLED_KEY = BADGE_KEY;

/** 角标是否显示。默认 `false`（用户 2026-12-26 调整：页内角标默认关，`=== true` 才算开） */
export async function readBadgeEnabled(): Promise<boolean> {
  const bag = await chrome.storage.local
    .get(BADGE_KEY)
    .catch(() => ({}) as Record<string, unknown>);
  return bag[BADGE_KEY] === true;
}

export async function writeBadgeEnabled(enabled: boolean): Promise<void> {
  await chrome.storage.local.set({ [BADGE_KEY]: enabled });
}

/**
 * 页内侧栏面板入口（左侧贴边条）的开关 —— ADR 0033 决定三。
 *
 * ## 为什么与角标开关分成两个键，而不是共用一个"页内控件"开关
 *
 * 两者回答的是不同问题：角标是**状态回显**（"现在画质是多少"），
 * 面板是**操作入口**（"我要改设置"）。用户完全可能想留面板、讨厌角标，
 * 或反之。合成一个键就得二选一，那是把两个偏好硬绑在一起。
 *
 * ## 默认值同样是"开"
 *
 * 理由与角标完全相同：面板是 1.1.0 的主操作界面，第一次安装若被当成关掉的，
 * 用户会以为功能没做出来。所以仍然是 `!== false` 语义。
 */
const PANEL_ENTRY_KEY = 'pluma:panel-entry-enabled';

/** 供 content script 监听 `storage.onChanged` 时比对键名 */
export const PANEL_ENTRY_ENABLED_KEY = PANEL_ENTRY_KEY;

/** 页内悬浮入口是否显示。默认 `true` */
export async function readPanelEntryEnabled(): Promise<boolean> {
  const bag = await chrome.storage.local
    .get(PANEL_ENTRY_KEY)
    .catch(() => ({}) as Record<string, unknown>);
  return bag[PANEL_ENTRY_KEY] !== false;
}

export async function writePanelEntryEnabled(enabled: boolean): Promise<void> {
  await chrome.storage.local.set({ [PANEL_ENTRY_KEY]: enabled });
}

/**
 * ## ❌ 这里**曾有** `pluma:feed-boundary-enabled`（2026-11-11 删除）
 *
 * 它控制"首页推荐流来源分界线"显不显示。那条线**整体不再做**：
 *
 * | 阶段 | 状态 |
 * | --- | --- |
 * | 原设计 | 在第 10 个 `.is-rcmd` 卡后插一条线，说明"以下来自取流账号" |
 * | 第二阶段（缺陷） | 锚点判据无几何过滤 → 第 10 个可能是 `height=0` 骨架卡 → 线落在首页顶部 → **陈述错误事实** |
 * | 第三阶段（用户裁决） | **不做分界线**。设完取流账号后直接隐藏 `.feed-card`，首屏就是取流账号的，线没有意义 |
 * | 现在 | 隐藏方案也因**选择器与身份两层都未验证**（父子嵌套 / M1）而冻结 |
 *
 * **所以这个键、它的读写函数、面板上的开关全部删除。**
 *
 * ⚠️ **删的理由不是"没用了"，是"留着会制造三个错误印象"**：
 *   1. 存储里有个键，但**永远没有 UI 会去写它**
 *   2. 有测试在为**一个已取消的功能**守默认值
 *   3. 下一个人看到它，会以为"分界线还在做，只是默认关"
 *
 * 🔗 **判据本身没有丢**：`src/core/feed-identity/` 保留了
 * `resolveFeedIdentity` / `shouldSwitchFeed` ——
 * 那套「取流账号是否真的 ≠ 页面账号」的六态判据，正是任何
 * "按身份做条件渲染"的功能都要用的东西。
 */
/**
 * 首页推荐流「使用取流账号」开关（2026-11-11，用户最终需求）。
 *
 * ## 它与取流身份**完全独立**
 *
 * 用户原话：「首页推荐流的变化与取流身份是完全独立的两个功能」。
 *
 * | 开关 | 管什么 | 依赖 |
 * | --- | --- | --- |
 * | 取流身份（`pluma:streaming-identity`） | playurl 族用谁的凭据 | vault 有凭据 |
 * | **本开关**（`pluma:feed-account-enabled`） | **首页推荐流用谁的凭据** | vault 有凭据 |
 *
 * **改一个不影响另一个。** 所以本键**绝不能**被当成取流身份的派生值，
 * 也不能在切取流身份时顺带清掉。
 *
 * ## 默认 `false`
 *
 * 这是**新增功能**，默认关闭。用户不主动打开就保持原样（全是浏览器账号的推荐）。
 * 语义是 `=== true`。
 *
 * ## 可点性由 `hasCredential` 决定（**不是**本键）
 *
 * 没有扫码登录扩展账号时，面板上的开关应灰掉点不动 ——
 * 那个判据读的是 `proxy/status.hasCredential`，与存储里这个布尔无关。
 * 本键只记录"用户希望它是开的"，**能不能开由凭据决定**。
 */
const FEED_ACCOUNT_KEY = 'pluma:feed-account-enabled';

/** 供 content script 监听 `storage.onChanged` 时比对键名 */
export const FEED_ACCOUNT_ENABLED_KEY = FEED_ACCOUNT_KEY;

/** 首页推荐流是否使用取流账号。默认 `false` */
export async function readFeedAccountEnabled(): Promise<boolean> {
  const bag = await chrome.storage.local
    .get(FEED_ACCOUNT_KEY)
    .catch(() => ({}) as Record<string, unknown>);
  return bag[FEED_ACCOUNT_KEY] === true;
}

export async function writeFeedAccountEnabled(enabled: boolean): Promise<void> {
  await chrome.storage.local.set({ [FEED_ACCOUNT_KEY]: enabled });
}

/**
 * 候选改写开关（ADR 0038 授权 → ADR 0039 换 authority）—— 把 PCDN 候选的 authority 换成官方镜像。
 *
 * ## 为什么放在本文件（它其实不是"界面偏好"）
 *
 * 形态与 `FEED_ACCOUNT_ENABLED_KEY` 相同（布尔、独立键、content 侧读 + 监听），
 * 但默认值不同：本开关**默认 `true`**（用户 2026-12-26 调整：屏蔽 PCDN 线路默认开，`!== false` 语义）。
 * 为它单开一个 store 文件只是
 * 把同一套五行代码换个地方放。⚠️ 但它改的是**取流行为**（会改写响应体的
 * `dash[].base_url` / `backup_url`），不是"页面长什么样" —— 所以：
 *
 * - 默认开但**可显式关闭**：`false` 时完全不改响应体（`core/cdn/filter.ts` 判据）。
 * - 它的判据在 `core/cdn/filter.ts`，**不在本文件**：这里只存"用户想不想开"。
 *
 * ## 为什么要能被 `storage.onChanged` 热更新
 *
 * 关掉开关后刷新页面，主世界若还按旧值过滤，用户会看到"开关关了 PCDN 还在变少"
 * 或者反过来 —— 与 ADR 0028 那次「关开关后画质不回落」同类。所以
 * `content.ts` 监听本键并**重发一次 `cfg`**（不是靠"刷新生效"）。
 */
const PCDN_FILTER_KEY = 'pluma:pcdn-filter-enabled';

/** 供 content script 监听 `storage.onChanged` 时比对键名 */
export const PCDN_FILTER_ENABLED_KEY = PCDN_FILTER_KEY;

/** 是否把 PCDN 候选换成官方镜像。默认 `true`（用户 2026-12-26 调整：默认开，`!== false` 语义） */
export async function readPcdnFilterEnabled(): Promise<boolean> {
  const bag = await chrome.storage.local
    .get(PCDN_FILTER_KEY)
    .catch(() => ({}) as Record<string, unknown>);
  return bag[PCDN_FILTER_KEY] !== false;
}

export async function writePcdnFilterEnabled(enabled: boolean): Promise<void> {
  await chrome.storage.local.set({ [PCDN_FILTER_KEY]: enabled });
}

/**
 * 评论 IP 属地显示开关（2026-12-04，ADR 0049）。
 *
 * ## 默认开（用户 2026-12-26 调整默认设置）
 *
 * `!== false` 语义：键不存在 / 读取失败按默认开处理，显式 `false` 才关闭。
 * 拿不到评论数据时仍静默不显示，不编造属地。
 */
const COMMENT_IP_KEY = 'pluma:comment-ip-enabled';

/** 供 content script 监听 `storage.onChanged` 时比对键名 */
export const COMMENT_IP_ENABLED_KEY = COMMENT_IP_KEY;

/** 是否在每条评论旁显示 IP 属地。默认 `true`（用户 2026-12-26 调整：默认开） */
export async function readCommentIpEnabled(): Promise<boolean> {
  const bag = await chrome.storage.local
    .get(COMMENT_IP_KEY)
    .catch(() => ({}) as Record<string, unknown>);
  return bag[COMMENT_IP_KEY] !== false;
}

export async function writeCommentIpEnabled(enabled: boolean): Promise<void> {
  await chrome.storage.local.set({ [COMMENT_IP_KEY]: enabled });
}

/**
 * 树状楼中楼显示开关（2026-12-17）。
 *
 * ## 与 IP 属地**完全独立**的两个开关
 *
 * 两者都在面板「显示」Tab 的「评论」分组、紧邻排列，但回答的是不同问题：
 * IP 属地问「每条评论旁显示什么文本」，树状楼中楼问「楼中楼的父子层级怎么排」。
 * 用户完全可能只开其中一个 —— 所以**各用一个键、各一个镜像属性、各一个 registry**。
 *
 * ## 默认开（用户 2026-12-26 调整默认设置）
 *
 * 与 IP 属地同为默认开、`!== false` 语义；两者仍各用一个键、各一个镜像属性、
 * 各一个 registry，互不派生。
 */
const COMMENT_TREE_KEY = 'pluma:comment-tree-enabled';

/** 供 content script 监听 `storage.onChanged` 时比对键名 */
export const COMMENT_TREE_ENABLED_KEY = COMMENT_TREE_KEY;

/** 是否启用树状楼中楼。默认 `true`（用户 2026-12-26 调整：默认开） */
export async function readCommentTreeEnabled(): Promise<boolean> {
  const bag = await chrome.storage.local
    .get(COMMENT_TREE_KEY)
    .catch(() => ({}) as Record<string, unknown>);
  return bag[COMMENT_TREE_KEY] !== false;
}

export async function writeCommentTreeEnabled(enabled: boolean): Promise<void> {
  await chrome.storage.local.set({ [COMMENT_TREE_KEY]: enabled });
}

/**
 * 直播间自动最高画质开关（2026-12-26）。
 *
 * 进入直播间播放页后自动切到当前直播间可选画质里最高的一档（`qn` 数值最大，
 * 排除 `-1` 自动）。**默认关**：这是新增行为，用户不打开就不改播放器画质。
 * 语义 `=== true`。
 */
const LIVE_AUTO_QUALITY_KEY = 'pluma:live-auto-quality-enabled';

/** 供 content / panel 监听 `storage.onChanged` 时比对键名 */
export const LIVE_AUTO_QUALITY_ENABLED_KEY = LIVE_AUTO_QUALITY_KEY;

/** 直播间是否自动切换最高画质。默认 `false` */
export async function readLiveAutoQualityEnabled(): Promise<boolean> {
  const bag = await chrome.storage.local
    .get(LIVE_AUTO_QUALITY_KEY)
    .catch(() => ({}) as Record<string, unknown>);
  return bag[LIVE_AUTO_QUALITY_KEY] === true;
}

export async function writeLiveAutoQualityEnabled(enabled: boolean): Promise<void> {
  await chrome.storage.local.set({ [LIVE_AUTO_QUALITY_KEY]: enabled });
}

/**
 * 直播间快捷键开关（2026-12-26）：F 切换全屏、D 开关弹幕、↑↓ 调节音量。
 *
 * **默认开**（`!== false`）：对齐视频详情页的原生快捷键，用户不主动关就生效。
 */
const LIVE_SHORTCUTS_KEY = 'pluma:live-shortcuts-enabled';

/** 供 content / panel 监听 `storage.onChanged` 时比对键名 */
export const LIVE_SHORTCUTS_ENABLED_KEY = LIVE_SHORTCUTS_KEY;

/** 直播间快捷键是否启用。默认 `true` */
export async function readLiveShortcutsEnabled(): Promise<boolean> {
  const bag = await chrome.storage.local
    .get(LIVE_SHORTCUTS_KEY)
    .catch(() => ({}) as Record<string, unknown>);
  return bag[LIVE_SHORTCUTS_KEY] !== false;
}

export async function writeLiveShortcutsEnabled(enabled: boolean): Promise<void> {
  await chrome.storage.local.set({ [LIVE_SHORTCUTS_KEY]: enabled });
}

/** 直播间两个开关一次读取（content-live 启动时用，少一次 IPC） */
export async function readLivePrefs(): Promise<{
  autoQuality: boolean;
  shortcuts: boolean;
}> {
  const bag = await chrome.storage.local
    .get([LIVE_AUTO_QUALITY_KEY, LIVE_SHORTCUTS_KEY])
    .catch(() => ({}) as Record<string, unknown>);
  return {
    autoQuality: bag[LIVE_AUTO_QUALITY_KEY] === true,
    shortcuts: bag[LIVE_SHORTCUTS_KEY] !== false,
  };
}

/**
 * 直播间启动批量读（2026-12-27）：两个直播开关 + 净化偏好原始值**一次 `storage.get`**。
 *
 * `content-live` 既要镜像直播开关，又要按「删除广告 / 保留直播间横幅」切换 body 类名，
 * 合成一次读取避免启动时多一次 IPC；净化原始值由调用方过 `normalizeCleanPreferences()`。
 */
export async function readLiveBootPrefs(): Promise<{
  autoQuality: boolean;
  shortcuts: boolean;
  rawCleanOptions: unknown;
}> {
  const bag = await chrome.storage.local
    .get([LIVE_AUTO_QUALITY_KEY, LIVE_SHORTCUTS_KEY, CLEAN_OPTIONS_KEY])
    .catch(() => ({}) as Record<string, unknown>);
  return {
    autoQuality: bag[LIVE_AUTO_QUALITY_KEY] === true,
    shortcuts: bag[LIVE_SHORTCUTS_KEY] !== false,
    rawCleanOptions: bag[CLEAN_OPTIONS_KEY],
  };
}

/**
 * 视觉清理选项（ADR 0031 / 0032）。
 *
 * ## 为什么这里只做"存取"，不做校验
 *
 * 选项的**合法形状**定义在 `src/content/site-clean/clean-options.ts`
 * （`DEFAULT_CLEAN_OPTIONS` / `normalizeCleanOptions`）。
 * 本文件若再写一份默认值，两处必然漂移 —— `AGENTS.md` §6.1 的教训。
 *
 * 但 `platform/` 不能 import `content/`（依赖方向：content → platform 才合法）。
 * 所以这里**只返回原始对象**，收敛交给消费方调用 `normalizeCleanOptions()`。
 */
const CLEAN_OPTIONS_KEY = 'pluma:clean-options';

/** 供 content script 监听 `storage.onChanged` 时比对键名 */
export const CLEAN_OPTIONS_CHANGED_KEY = CLEAN_OPTIONS_KEY;

/** 读原始值（**未收敛**，消费方必须过一次 `normalizeCleanOptions`） */
export async function readRawCleanOptions(): Promise<unknown> {
  const bag = await chrome.storage.local
    .get(CLEAN_OPTIONS_KEY)
    .catch(() => ({}) as Record<string, unknown>);
  return bag[CLEAN_OPTIONS_KEY];
}

/**
 * 写整份清理偏好。
 *
 * ## ⚠️ 两个写入函数，形状不同，**不能混用**（2026-10-31 verifier 指出）
 *
 * 存储容器是 `{ options: {...}, hideCategories: [...] }`，
 * 而 `normalizeCleanPreferences()` 按 `bag.options ?? bag` 读布尔项、
 * 按 `bag.hideCategories` 读分类集合。
 *
 * 曾经只有一个 `writeCleanOptions(options: Record<string, boolean>)`，
 * 它写进去的是**扁平**形状（`{adDebug:false, ...}`）——
 * 用它写分类会**把 `hideCategories` 整个丢掉**：
 *
 * - `normalizeCleanPreferences` 走 `bag.options ?? bag` 取默认值 → 布尔项读不到
 * - `bag.hideCategories` 得到 `[]` → **用户勾了分类等于没勾**
 *
 * 而且这个 bug 在两侧都验不出来：离线 jsdom 不碰 storage；
 * 真机手工写 storage 时是自己构造的形状，天然正确。
 *
 * 所以现在拆成两个函数，**写哪半就调哪个**，不要合成一个。
 */

/** 只写布尔选项（保留已有的 hideCategories；未传且存储里没有时保留空数组） */
export async function writeCleanOptionFlags(
  options: Record<string, boolean>,
  hideCategories?: string[],
): Promise<void> {
  const bag = await chrome.storage.local
    .get(CLEAN_OPTIONS_KEY)
    .catch(() => ({}) as Record<string, unknown>);
  const raw = bag[CLEAN_OPTIONS_KEY] as Record<string, unknown> | undefined;
  const prevCats = hideCategories ?? (Array.isArray(raw?.hideCategories) ? raw.hideCategories : []);
  await chrome.storage.local.set({
    [CLEAN_OPTIONS_KEY]: { options, hideCategories: prevCats },
  });
}

/**
 * 取"现有布尔选项"，形状非法时回退空对象。
 *
 * ## ⚠️ 必须排除数组（2026-10-31 verifier 实测）
 *
 * 原写法是 `raw?.options && typeof raw.options === 'object' ? ... : (raw ?? {})`，
 * 有两个漏洞：
 *
 *   1. **`raw` 是字符串/数字时被原样透传** —— 存储值若被外部写成 `"garbage"` / `42`，
 *      写回时 `options` 就是字符串/数字而不是对象。
 *   2. **`typeof [] === 'object'`** —— 数组会被误判成合法对象
 *      （verifier 的用例里 `[]` 之所以"通过"正是这个误判）。
 *
 * 影响面实测（verifier）：分类仍能读回、布尔项回退默认值（不损坏）、
 * 下次拨开关即自愈。**不阻塞**，但形状本来就该收窄。
 */
function pickExistingOptions(raw: unknown): Record<string, boolean> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const bag = raw as Record<string, unknown>;
  const inner = bag.options;
  if (inner && typeof inner === 'object' && !Array.isArray(inner)) {
    return inner as Record<string, boolean>;
  }
  return bag as Record<string, boolean>;
}

/** 只写分类集合（保留已有的布尔选项） */
export async function writeCleanHideCategories(categories: string[]): Promise<void> {
  const bag = await chrome.storage.local
    .get(CLEAN_OPTIONS_KEY)
    .catch(() => ({}) as Record<string, unknown>);
  const prevOptions = pickExistingOptions(bag[CLEAN_OPTIONS_KEY]);
  await chrome.storage.local.set({
    [CLEAN_OPTIONS_KEY]: { options: prevOptions, hideCategories: categories },
  });
}

/** 写整份偏好（设置页"恢复默认"用） */
export async function writeCleanPreferences(prefs: {
  options: Record<string, boolean>;
  hideCategories: string[];
}): Promise<void> {
  await chrome.storage.local.set({
    [CLEAN_OPTIONS_KEY]: { options: prefs.options, hideCategories: prefs.hideCategories },
  });
}

/**
 * 视频环境光总开关（BewlyCat 移植）。
 *
 * 用户 2026-12-26 调整默认设置：默认开（`!== false`），显式 `false` 才关闭。
 */
const AMBILIGHT_ENABLED_KEY_RAW = 'pluma:ambilight-enabled';

/** 供 content / panel 监听 `storage.onChanged` 时比对键名 */
export const AMBILIGHT_ENABLED_KEY = AMBILIGHT_ENABLED_KEY_RAW;

/** 环境光总开关。默认 `true`（用户 2026-12-26 调整：默认开） */
export async function readAmbilightEnabled(): Promise<boolean> {
  const bag = await chrome.storage.local
    .get(AMBILIGHT_ENABLED_KEY_RAW)
    .catch(() => ({}) as Record<string, unknown>);
  return bag[AMBILIGHT_ENABLED_KEY_RAW] !== false;
}

export async function writeAmbilightEnabled(enabled: boolean): Promise<void> {
  await chrome.storage.local.set({ [AMBILIGHT_ENABLED_KEY_RAW]: enabled });
}

/**
 * 环境光扩散算法。默认 `'poisson'`（用户 2026-12-26 调整：默认泊松扩散），
 * 字符串白名单收敛：存储被外部写成任何非法值（含大小写变体）都回落默认值，绝不把脏值喂给引擎。
 */
const AMBILIGHT_DIFFUSION_KEY_RAW = 'pluma:ambilight-diffusion';

/** 供 content / panel 监听 `storage.onChanged` 时比对键名 */
export const AMBILIGHT_DIFFUSION_KEY = AMBILIGHT_DIFFUSION_KEY_RAW;

/** 环境光算法。默认 `'poisson'` */
export async function readAmbilightDiffusion(): Promise<AmbilightDiffusion> {
  const bag = await chrome.storage.local
    .get(AMBILIGHT_DIFFUSION_KEY_RAW)
    .catch(() => ({}) as Record<string, unknown>);
  return normalizeAmbilightDiffusionValue(bag[AMBILIGHT_DIFFUSION_KEY_RAW]);
}

function normalizeAmbilightDiffusionValue(raw: unknown): AmbilightDiffusion {
  return AMBILIGHT_DIFFUSIONS.find((candidate) => candidate === raw) ?? AMBILIGHT_DIFFUSION_DEFAULT;
}

export async function writeAmbilightDiffusion(diffusion: AmbilightDiffusion): Promise<void> {
  await chrome.storage.local.set({
    [AMBILIGHT_DIFFUSION_KEY_RAW]: normalizeAmbilightDiffusionValue(diffusion),
  });
}

/**
 * 首页美化总开关（2026-12-22，ADR 0052）。
 *
 * 用户 2026-12-26 调整默认设置：默认开（`!== false`），显式 `false` 才关闭。
 */
const HOME_BEAUTIFY_ENABLED_KEY_RAW = 'pluma:home-beautify-enabled';

/** 供 content / panel 监听 `storage.onChanged` 时比对键名 */
export const HOME_BEAUTIFY_ENABLED_KEY = HOME_BEAUTIFY_ENABLED_KEY_RAW;

/** 首页美化总开关。默认 `true`（用户 2026-12-26 调整：默认开） */
export async function readHomeBeautifyEnabled(): Promise<boolean> {
  const bag = await chrome.storage.local
    .get(HOME_BEAUTIFY_ENABLED_KEY_RAW)
    .catch(() => ({}) as Record<string, unknown>);
  return bag[HOME_BEAUTIFY_ENABLED_KEY_RAW] !== false;
}

export async function writeHomeBeautifyEnabled(enabled: boolean): Promise<void> {
  await chrome.storage.local.set({ [HOME_BEAUTIFY_ENABLED_KEY_RAW]: enabled });
}

/**
 * 首页美化 4 个视觉参数（整块对象存储；v2 删材质）。
 *
 * ## 为什么这里只做"存取"，不做校验
 *
 * 合法形状 / 默认值 / 边界的**唯一真相源**是
 * `src/shared/types/home-beautify.ts`（`HOME_BEAUTIFY_DEFAULTS` /
 * `normalizeHomeBeautifySettings`）。本文件若再写一份默认值，两处必然漂移
 * （照 `clean-options` 的教训）。
 *
 * - 读：返回**原始值**（未收敛），消费方必须过一次 `normalizeHomeBeautifySettings()`；
 * - 写：写前过一次 `normalizeHomeBeautifySettings()`（脏值永不落盘）。
 */
const HOME_BEAUTIFY_SETTINGS_KEY_RAW = 'pluma:home-beautify-settings';

/** 供 content / panel 监听 `storage.onChanged` 时比对键名 */
export const HOME_BEAUTIFY_SETTINGS_KEY = HOME_BEAUTIFY_SETTINGS_KEY_RAW;

/** 读原始值（**未收敛**，消费方必须过一次 `normalizeHomeBeautifySettings`） */
export async function readRawHomeBeautifySettings(): Promise<unknown> {
  const bag = await chrome.storage.local
    .get(HOME_BEAUTIFY_SETTINGS_KEY_RAW)
    .catch(() => ({}) as Record<string, unknown>);
  return bag[HOME_BEAUTIFY_SETTINGS_KEY_RAW];
}

/** 写整份美化参数（写前归一化：越界 / 非数 / 旧 cardMaterial 等未知字段都不会落盘） */
export async function writeHomeBeautifySettings(settings: HomeBeautifySettings): Promise<void> {
  await chrome.storage.local.set({
    [HOME_BEAUTIFY_SETTINGS_KEY_RAW]: normalizeHomeBeautifySettings(settings),
  });
}

/**
 * 悬浮控件位置（ADR 0053）。
 *
 * 形状 `{ right: number; top: number }`（视口 px，存 right 不存 left ——
 * 窗口变宽变窄时右贴边语义稳定）。**不持久化 open**（每页默认收起）。
 *
 * 校验：非对象 / 数组 / 缺字段 / 非有限数 → `null`（用默认 dock）；不抛错。
 */
const PANEL_FLOAT_POS_KEY_RAW = 'pluma:panel-float-pos';

/** 供 content-panel 监听 / 比对键名 */
export const PANEL_FLOAT_POS_KEY = PANEL_FLOAT_POS_KEY_RAW;

/** 读悬浮控件位置；形状非法 → `null`（消费方回默认 dock） */
export async function readPanelFloatPos(): Promise<{ right: number; top: number } | null> {
  const bag = await chrome.storage.local
    .get(PANEL_FLOAT_POS_KEY_RAW)
    .catch(() => ({}) as Record<string, unknown>);
  return normalizePanelFloatPosValue(bag[PANEL_FLOAT_POS_KEY_RAW]);
}

function normalizePanelFloatPosValue(raw: unknown): { right: number; top: number } | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const right = record.right;
  const top = record.top;
  if (typeof right !== 'number' || !Number.isFinite(right)) return null;
  if (typeof top !== 'number' || !Number.isFinite(top)) return null;
  return { right, top };
}

/** 写悬浮控件位置（写前 `Math.round`，拖拽过程不写、松手 / 重置时各写一次） */
export async function writePanelFloatPos(pos: { right: number; top: number }): Promise<void> {
  await chrome.storage.local.set({
    [PANEL_FLOAT_POS_KEY_RAW]: { right: Math.round(pos.right), top: Math.round(pos.top) },
  });
}

/**
 * 首页美化状态**成对读取**（ADR 0072）：总开关 + 原始设置一次 `storage.get` 取回。
 *
 * 原先 `readHomeBeautifyEnabled()` + `readRawHomeBeautifySettings()` 是两次独立 IPC；
 * 内容脚本在 `document_start` 就要对齐真实状态，少一次往返就少一段首屏前等待。
 * 读失败按空对象处理 → `{ enabled: undefined, settings: undefined }`（消费方回落关闭 + 默认）。
 */
export async function readRawHomeBeautifyPair(): Promise<{
  enabled: unknown;
  settings: unknown;
}> {
  const bag = await chrome.storage.local
    .get([HOME_BEAUTIFY_ENABLED_KEY_RAW, HOME_BEAUTIFY_SETTINGS_KEY_RAW])
    .catch(() => ({}) as Record<string, unknown>);
  return {
    enabled: bag[HOME_BEAUTIFY_ENABLED_KEY_RAW],
    settings: bag[HOME_BEAUTIFY_SETTINGS_KEY_RAW],
  };
}

/** 面板入口启动期需要的全部存储偏好（一次 `storage.get` 取齐，ADR 0072） */
export interface PanelBootPrefs {
  /** 悬浮入口是否显示（`!== false`，默认开） */
  panelEntryEnabled: boolean;
  /** 首页推荐流开关（`=== true`，默认关） */
  feedAccountEnabled: boolean;
  /** 评论 IP 属地开关（`!== false`，默认开） */
  commentIpEnabled: boolean;
  /** 树状楼中楼开关（`!== false`，默认开） */
  commentTreeEnabled: boolean;
  /** 直播间自动最高画质开关（`=== true`，默认关） */
  liveAutoQualityEnabled: boolean;
  /** 直播间快捷键开关（`!== false`，默认开） */
  liveShortcutsEnabled: boolean;
  /** 环境光总开关（`!== false`，默认开） */
  ambilightEnabled: boolean;
  /** 环境光算法（白名单收敛，默认 `'poisson'`） */
  ambilightDiffusion: AmbilightDiffusion;
  /** 首页美化总开关（`!== false`，默认开） */
  homeBeautifyEnabled: boolean;
  /** 首页美化设置原始值（未归一化，消费方过一次 `normalizeHomeBeautifySettings`） */
  rawHomeBeautifySettings: unknown;
  /** 悬浮控件位置；缺失 / 非法 → `null`（默认 dock） */
  panelFloatPos: { right: number; top: number } | null;
}

/**
 * 面板入口启动期的全部偏好**一次 `storage.get` 取齐**（ADR 0072）。
 *
 * 旧实现是 9 个独立 `read*()` 并行发起（ADR 0068）—— 虽然并行，但仍是 9 次
 * `chrome.storage.local.get` IPC 往返（每个标签页每次加载都跑）。这里合并成一次
 * 批量读，各字段的默认值 / 收敛口径与对应单项 `read*()` 完全一致
 * （读失败时 `get` 被 catch 成空对象，得到与单项读取相同的兜底值）。
 */
export async function readPanelBootPrefs(): Promise<PanelBootPrefs> {
  const bag = await chrome.storage.local
    .get([
      PANEL_ENTRY_KEY,
      FEED_ACCOUNT_KEY,
      COMMENT_IP_KEY,
      COMMENT_TREE_KEY,
      LIVE_AUTO_QUALITY_KEY,
      LIVE_SHORTCUTS_KEY,
      AMBILIGHT_ENABLED_KEY_RAW,
      AMBILIGHT_DIFFUSION_KEY_RAW,
      HOME_BEAUTIFY_ENABLED_KEY_RAW,
      HOME_BEAUTIFY_SETTINGS_KEY_RAW,
      PANEL_FLOAT_POS_KEY_RAW,
    ])
    .catch(() => ({}) as Record<string, unknown>);
  return {
    panelEntryEnabled: bag[PANEL_ENTRY_KEY] !== false,
    feedAccountEnabled: bag[FEED_ACCOUNT_KEY] === true,
    commentIpEnabled: bag[COMMENT_IP_KEY] !== false,
    commentTreeEnabled: bag[COMMENT_TREE_KEY] !== false,
    liveAutoQualityEnabled: bag[LIVE_AUTO_QUALITY_KEY] === true,
    liveShortcutsEnabled: bag[LIVE_SHORTCUTS_KEY] !== false,
    ambilightEnabled: bag[AMBILIGHT_ENABLED_KEY_RAW] !== false,
    ambilightDiffusion: normalizeAmbilightDiffusionValue(bag[AMBILIGHT_DIFFUSION_KEY_RAW]),
    homeBeautifyEnabled: bag[HOME_BEAUTIFY_ENABLED_KEY_RAW] !== false,
    rawHomeBeautifySettings: bag[HOME_BEAUTIFY_SETTINGS_KEY_RAW],
    panelFloatPos: normalizePanelFloatPosValue(bag[PANEL_FLOAT_POS_KEY_RAW]),
  };
}
