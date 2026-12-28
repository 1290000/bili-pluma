/**
 * 直播间内容脚本 —— 独立入口，**不与 `content.ts` 合并**（ADR 0031）。
 *
 * ## 为什么必须独立
 *
 * `content.ts` 是画质链路的编排层（报到、Observe 画质、下发配置给主世界）。
 * 让它注入直播间等于**凭空扩大取流逻辑的暴露面**，而我们**不支持直播取流**。
 *
 * 另外 `scripts/check-page-gate.mjs` 规则 2 要求 content 入口的 `matches`
 * 必须同时含 `video/*` 与 `bangumi/play/*`——把直播塞进同一入口就违反那条断言，
 * 等于让 page-gate 从此失去意义。
 *
 * ## 这个入口做什么
 *
 * 1. 插一段清理样式（隐藏水印 + 直播间横幅，纯 CSS、零请求）；
 * 2. 按净化偏好（「删除广告」「保留直播间横幅」「调试模式」）给 `<body>` 挂模式类名，
 *    由上面那份 CSS 消费（与首页 / 视频页同一套 body 类机制）；
 * 3. 把直播间两个开关（自动最高画质 / 快捷键）镜像成 `documentElement` 属性，
 *    供 MAIN 世界的 `main-hook-live.content.ts` 读取并操作 `window.livePlayer`。
 *    本文件不碰播放器、不发消息、不拦网络；
 * 4. 挂载视频环境光控制器（`AmbilightController`）：直播播放页同样有 `<video>` 与
 *    播放器容器，环境光在直播房间页生效（全屏 / 网页全屏 / 小窗时自动隐藏）。
 */

import { AmbilightController } from '@/src/content/ambilight/controller';
import { applyLiveClean } from '@/src/content/live/live-clean';
import { LIVE_AUTO_QUALITY_ATTR, LIVE_SHORTCUTS_ATTR } from '@/src/content/live/live-constants';
import { applyBodyClasses } from '@/src/content/site-clean/body-classes';
import { normalizeCleanPreferences } from '@/src/content/site-clean/clean-options';
import {
  CLEAN_OPTIONS_CHANGED_KEY,
  LIVE_AUTO_QUALITY_ENABLED_KEY,
  LIVE_SHORTCUTS_ENABLED_KEY,
  readLiveBootPrefs,
} from '@platform/storage/ui-prefs-store';
// tokens.css 的原始文本：环境光 closed shadow 宿主需要它（CSS 变量不穿透 shadow）
import tokensCss from '@/src/design/tokens.css?raw';

/**
 * 净化选项 → `<body>` 模式类名。`document_start` 时 body 可能还没解析，
 * 等 body 出现后立即补一次（只保留一个等待观察器，与 content-home 同构）。
 */
let bodyClassObserver: MutationObserver | null = null;
function applyCleanBodyClasses(rawClean: unknown): void {
  const options = normalizeCleanPreferences(rawClean).options;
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

export default defineContentScript({
  /**
   * ⚠️ 字面量，不能引用共享常量：WXT 生成 manifest 时对入口文件做静态分析，
   * 取不到跨文件常量的值（`shared/utils/video-page.ts` 里已记过同样的坑）。
   *
   * `live.bilibili.com/<房间号>` 与 `live.bilibili.com/blanc/<房间号>` 都要覆盖。
   */
  matches: ['*://live.bilibili.com/*'],

  /**
   * `document_start`：直播间快捷键 / 自动画质的开关镜像要尽早写入，
   * 让 MAIN 侧观察器在页面交互开始前就拿到真实值；水印样式提前插也不影响页面。
   */
  runAt: 'document_start',

  main(ctx): void {
    applyLiveClean();

    /**
     * 视频环境光（直播播放页适配）：与 `content.ts` 同一种挂载方式。
     * 控制器自己按 `isLiveRoomUrl()` 判页、找不到可采样视频就静默不挂载；
     * 偏好读取与热切换都走 `storage.local`，由下方 onChanged 转发。
     */
    const ambilight = new AmbilightController(tokensCss);
    void ambilight.init();
    ctx.signal.addEventListener('abort', () => ambilight.destroy(), { once: true });

    const root = document.documentElement;
    /**
     * 先同步写 `'0'`（保守：读 storage 是异步的，读之前不启用任何新行为），
     * 读到真实值后立即更新。两个开关独立：自动画质默认关、快捷键默认开。
     */
    root.setAttribute(LIVE_AUTO_QUALITY_ATTR, '0');
    root.setAttribute(LIVE_SHORTCUTS_ATTR, '0');
    void readLiveBootPrefs()
      .then((prefs) => {
        root.setAttribute(LIVE_AUTO_QUALITY_ATTR, prefs.autoQuality ? '1' : '0');
        root.setAttribute(LIVE_SHORTCUTS_ATTR, prefs.shortcuts ? '1' : '0');
        applyCleanBodyClasses(prefs.rawCleanOptions);
      })
      .catch(() => {
        /* 读失败保持 '0'（关闭）；body 类名不挂（净化保持原样） */
      });

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      // 环境光：启停 / 算法热切换（必须在其它分支前转发，不能被提前 return 吞掉）
      ambilight.onStorageChanged(changes, area);
      const autoChange = changes[LIVE_AUTO_QUALITY_ENABLED_KEY];
      if (autoChange) {
        root.setAttribute(LIVE_AUTO_QUALITY_ATTR, autoChange.newValue === true ? '1' : '0');
      }
      const shortcutsChange = changes[LIVE_SHORTCUTS_ENABLED_KEY];
      if (shortcutsChange) {
        root.setAttribute(LIVE_SHORTCUTS_ATTR, shortcutsChange.newValue !== false ? '1' : '0');
      }
      const cleanChange = changes[CLEAN_OPTIONS_CHANGED_KEY];
      if (cleanChange) applyCleanBodyClasses(cleanChange.newValue);
    });
  },
});
