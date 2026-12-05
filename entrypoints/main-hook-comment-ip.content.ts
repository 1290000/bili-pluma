/**
 * 主世界内容脚本入口 —— **评论 IP 属地**（MAIN world，播放页）。
 *
 * ## 为什么是 MAIN world
 *
 * 属地数据不在网络响应里，而在 B站 评论组件的**私有实例字段 `el.__data`** 上
 * （Phase 0 真机实测：`reply_control.location`，见
 * `poc/probe/comment-location/REPORT.md`）。ISOLATED world 看不到页面的组件实例，
 * 所以必须在主世界读。**不拦网络、不改响应体** —— 纯只读 DOM + 追加纯文本。
 *
 * ## 为什么独立入口、只加这一条 MANIFEST 项
 *
 * 现有的 `main-hook.content.ts` 负责重写响应体那套（风险最高，改动它要重跑 DNR 回归）；
 * 本功能与之**完全独立**，单独一个 MAIN 入口，互不影响、各自可回滚。
 *
 * ## 开关怎么同步
 *
 * 本脚本**不读 `chrome.storage`**（MAIN world 没有 `chrome.*`）。开关由 ISOLATED 侧的
 * `entrypoints/content.ts` 镜像成 `documentElement[data-pluma-comment-ip]`，
 * `installCommentIp()` 观察这个属性。
 */

import { installCommentIp } from '@/src/content/comment-ip/observe';

export default defineContentScript({
  /**
   * 与 `entrypoints/content.ts` / `main-hook.content.ts` 同一组播放页匹配 ——
   * 评论组件只出现在这些页面（活动页 / 番剧页同样是同一套 `bili-comments`）。
   *
   * ⚠️ 本功能**不判 URL**：靠 `bili-comments` 元素是否存在来收窄。
   * 但 MANIFEST 匹配仍要与既有播放页入口一致，否则在这些页面上根本不注入。
   */
  matches: [
    '*://*.bilibili.com/video/*',
    '*://*.bilibili.com/bangumi/play/*',
    '*://www.bilibili.com/festival/*',
    /**
     * 动态详情页：`www.bilibili.com/opus/<id>` 与 `t.bilibili.com/*` 用的是**同一套**
     * `bili-comments` 组件（bsk 真机确认 52/52 条都有 `reply_control.location`）。
     * UP 主空间「动态」Tab（`space.bilibili.com/*`）点开「评论」后也是同一套组件
     * （真机确认 `reply_control.location` 在位，如「IP属地：云南」）。
     * 运行时不判 URL，靠"找不到 `bili-comments` 即 no-op"收窄，多注入这些域无副作用。
     */
    '*://www.bilibili.com/opus/*',
    '*://t.bilibili.com/*',
    '*://space.bilibili.com/*',
  ],
  world: 'MAIN',
  runAt: 'document_start',
  main() {
    installCommentIp();
  },
});
