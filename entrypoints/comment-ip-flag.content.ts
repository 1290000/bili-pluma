/**
 * 评论 IP 属地 —— **开关镜像入口**（ISOLATED world，动态详情页专用）。
 *
 * ## 为什么需要它（2026-12-04，动态页范围扩展）
 *
 * 评论 IP 属地的观察器跑在 **MAIN world**（要读页面评论组件实例的 `__data`），
 * 它靠 `documentElement[data-pluma-comment-ip]` 这个 DOM 属性判断该不该显示。
 * 播放页（video / bangumi / festival）由 `entrypoints/content.ts` 负责镜像这个属性；
 * 但**动态详情页（`www.bilibili.com/opus/*` 与 `t.bilibili.com/*`）没有 content.ts**，
 * 若不单独镜像，MAIN 观察器读到的是"无属性 → 关闭"，动态评论区就永远不显示属地。
 *
 * 所以新开这一个**职责极单一**的入口：只把 `pluma:comment-ip-enabled` 镜像成
 * `documentElement[data-pluma-comment-ip]`，供已覆盖动态页的 MAIN 入口读取。
 *
 * ## 边界（刻意压到最小）
 *
 * - 只做"开关 → DOM 属性"镜像，**不读评论、不碰网络、不改响应体、不扫 DOM**。
 * - matches **只覆盖动态/空间动态页**（opus、t.bilibili 短链、UP 主空间）；播放页由 `content.ts` 负责，两者**域不重叠**。
 * - 与 `content.ts` **不改同一份逻辑**（不 import 它的内部函数）—— 镜像本身只有几行，
 *   各入口各自持有，反而比"抽公共模块再三处引用"更不容易漂移。
 *
 * ## 文件名必须带 `.content.`
 *
 * WXT 靠文件名判定入口类型（`*.content.[jt]s` → content-script）。叫
 * `comment-ip-flag.ts` 会**正常构建出一个 js 文件、但不进 manifest 的 content_scripts**，
 * 动态页永远不会注入且**构建不报错** —— 这个坑 `check-page-gate.mjs` 的注释里记过。
 */

import {
  COMMENT_IP_ENABLED_KEY,
  COMMENT_TREE_ENABLED_KEY,
  readCommentIpEnabled,
  readCommentTreeEnabled,
} from '@platform/storage/ui-prefs-store';

/** IP 属地开关镜像所在的 DOM 属性名（MAIN 观察器读它） */
const ATTR = 'data-pluma-comment-ip';
/** 树状楼中楼开关镜像所在的 DOM 属性名（与 IP 属地**独立**，B5 隔离） */
const TREE_ATTR = 'data-pluma-comment-tree';

export default defineContentScript({
  /** 只覆盖动态/空间动态页：opus + t.bilibili 短链 + UP 主空间。播放页由 `content.ts` 负责，无重叠。 */
  matches: ['*://www.bilibili.com/opus/*', '*://t.bilibili.com/*', '*://space.bilibili.com/*'],
  runAt: 'document_start',
  main() {
    /**
     * 先**同步**置 `'0'`（fail-closed）：读 storage 是异步的，读之前必须有一个确定的
     * 初值，否则 MAIN 观察器可能读到残留/无属性。默认关保证"读到之前什么都不显示"。
     */
    document.documentElement.setAttribute(ATTR, '0');
    void readCommentIpEnabled()
      .then((on) => {
        document.documentElement.setAttribute(ATTR, on ? '1' : '0');
      })
      .catch(() => {
        /* 读失败保持 '0'（关闭） */
      });

    /**
     * 开关变化实时镜像到属性 —— 用户在别的 B站 标签页拨开关时，本页也能即时增删属地，
     * 无需刷新。
     */
    /**
     * 树状楼中楼开关的镜像 —— 与 IP 属地**同一个入口、各写各的属性**。
     *
     * 动态页没有 `content.ts`，所以这两个开关都得在这里镜像。INIT 先同步置 `'0'`
     * （fail-closed），再异步读真实值；两个 `read` 相互独立，读失败都保持关。
     */
    document.documentElement.setAttribute(TREE_ATTR, '0');
    void readCommentTreeEnabled()
      .then((on) => {
        document.documentElement.setAttribute(TREE_ATTR, on ? '1' : '0');
      })
      .catch(() => {
        /* 读失败保持 '0'（关闭） */
      });

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      const change = changes[COMMENT_IP_ENABLED_KEY];
      if (change) {
        document.documentElement.setAttribute(ATTR, change.newValue === true ? '1' : '0');
      }
      const treeChange = changes[COMMENT_TREE_ENABLED_KEY];
      if (treeChange) {
        document.documentElement.setAttribute(TREE_ATTR, treeChange.newValue === true ? '1' : '0');
      }
    });
  },
});
