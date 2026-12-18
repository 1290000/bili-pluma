/**
 * 主世界内容脚本入口 —— **树状楼中楼**（MAIN world，播放页 + 动态页）。
 *
 * ## 为什么是 MAIN world
 *
 * 层级数据来自两处，都只有主世界拿得到：
 *   1. B站 评论组件的**私有字段 `el.__data.rpid/root/parent`**（ISOLATED 看不到组件实例）；
 *   2. 一条只读 GET `x/v2/reply/reply` 拿完整父子层级 —— 需要**页面当前登录态**的 cookie。
 *
 * ISOLATED world 两者都做不到；本脚本**不拦网络、不改响应体、不碰 dnr.ts**，
 * 只读 `__data` + 发一条普通只读 GET + 追加 DOM（缩进 / rail / chevron）。
 *
 * ## 为什么独立入口（与 main-hook-comment-ip.content.ts 分开）
 *
 * 与 IP 属地是**两个可独立开关的功能**（B5 隔离）：独立属性、独立 registry、独立类名。
 * 单独一个 MAIN 入口，互不影响、各自可回滚、各自一群 matches。
 *
 * ## 开关怎么同步
 *
 * 本脚本**不读 `chrome.storage`**（MAIN world 没有 `chrome.*`）。开关由 ISOLATED 侧的
 * `entrypoints/content.ts`（播放页）与 `entrypoints/comment-ip-flag.content.ts`（动态页）
 * 镜像成 `documentElement[data-pluma-comment-tree]`，`installCommentTree()` 观察这个属性。
 */

import { installCommentTree } from '@/src/content/comment-tree/observe';

export default defineContentScript({
  /**
   * 与 `main-hook-comment-ip.content.ts` **完全同一组 matches** ——
   * 评论组件在这几类页面上都是同一套 `bili-comments`。
   *
   * ⚠️ 本功能**不判 URL**：靠 `bili-comments` 元素是否存在来收窄。
   * matches 必须与 IP 属地入口一致，否则某一类页面上评论区树不会出现，且构建不报错。
   */
  matches: [
    '*://*.bilibili.com/video/*',
    '*://*.bilibili.com/bangumi/play/*',
    '*://www.bilibili.com/festival/*',
    '*://www.bilibili.com/opus/*',
    '*://t.bilibili.com/*',
    '*://space.bilibili.com/*',
  ],
  world: 'MAIN',
  runAt: 'document_start',
  main() {
    installCommentTree();
  },
});
