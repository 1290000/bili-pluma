/**
 * 主世界内容脚本入口 —— **直播间控制**（MAIN world）。
 *
 * ## 为什么是 MAIN world
 *
 * B站 直播播放器实例挂在页面 `window.livePlayer` 上，ISOLATED world 看不到。
 * 自动最高画质（`switchQualityAsync`）与快捷键（全屏 / 弹幕 / 音量）都要调它的 API。
 * 本脚本不拦网络、不改响应体、不碰 DNR。
 *
 * ## 开关怎么同步
 *
 * 本脚本**不读 `chrome.storage`**（MAIN world 没有 `chrome.*`）。开关由 ISOLATED 侧的
 * `entrypoints/content-live.content.ts` 镜像成
 * `documentElement[data-pluma-live-auto-quality]` / `[data-pluma-live-shortcuts]`，
 * `installLiveControls()` 观察这两个属性。
 *
 * ## 与其它 MAIN 入口的关系
 *
 * 与 `main-hook.content.ts`（取流重写）/ `main-hook-comment-ip.content.ts` /
 * `main-hook-comment-tree.content.ts` 完全独立：只注入 `live.bilibili.com`，
 * 互不影响、各自可回滚。
 */

import { installLiveControls } from '@/src/content/live/live-controls';

export default defineContentScript({
  /**
   * 与 `entrypoints/content-live.content.ts` 同一匹配域（只直播站）。
   *
   * ⚠️ 字面量：WXT 静态分析 manifest 时取不到跨文件常量。
   */
  matches: ['*://live.bilibili.com/*'],
  world: 'MAIN',
  runAt: 'document_start',
  main() {
    installLiveControls();
  },
});
