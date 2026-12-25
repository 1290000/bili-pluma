# ADR 0067：历史 / 视频 / 动态页真机细节修复与动态页推广卡保留项

- 日期：2026-12-25
- 状态：**已采纳**（用户 2026-12-25 按截图反馈 6 项细节）
- 相关：[ADR 0064](./0064-history-page-beautify.md)（历史记录页）、[ADR 0059](./0059-video-page-beautify.md)（视频播放页）、[ADR 0062](./0062-dynamic-page-beautify.md)（动态首页）、[ADR 0066](./0066-topbar-popover-anchor-and-hover-fixes.md)（同轮顶栏弹窗修复）
- 影响面：`src/content/home-beautify/{history-css,video-css,dynamic-css}.ts`、`src/content/site-clean/{clean-options,body-classes,ads-css}.ts`、`src/content/panel/tabs.ts`、`entrypoints/content-home.content.ts`、对应单测

---

## 一、背景

按用户截图与录屏反馈，逐项定位并修复以下 6 个问题：

| # | 页面 | 现象 | 根因 |
| --- | --- | --- | --- |
| 1 | 历史记录页 | 「今天」日期标签附近隐隐约约的线条突出、胶囊两端淡弧；下滑后胶囊左右两侧再次出现淡横线 | B站 `.timeline-start-track` 绝对定位渐变引导线（胶囊下方伸出 94px）+ `.breadcrumbs` 的 `0 0 16px` 扩散柔光；下滑后全宽 `.main-breadcrumbs` 被加 `0 2px 4px` 阴影，在 1012px 胶囊两侧 gutter 内露出 |
| 2 | 历史记录页 | 切换综合 / 视频等 tabs 时横幅与顶栏跳动闪烁 | 切 tab 瞬间 B站 清空内容 → 滚动条消失 → `window.innerWidth` +14px → 顶栏与胶囊宽度同步跳变 50ms |
| 3 | 视频播放页 | 分享按钮胶囊比实际内容宽一截（右侧空白）；与另三个按钮图标数字间距不一致；hover 时胶囊长度跳动 / 图标文字从胶囊外跳入闪烁 | B站 `.video-share-info` 预留 26px + 数字绝对定位 `left:0; right:26px`；`.video-share` 内部无 gap；hover 时数字替换为更宽的「点击复制」 |
| 4 | 视频播放页 | 标签行下方横线紧贴标签 | B站 `.video-tag-container` 原生 `border-bottom` 且 `padding: 0` |
| 5 | 动态首页 | 分类 tabs 横条向右突出、未与发布框 / 动态卡对齐 | `.bili-dyn-list-tabs` 为 `content-box` + `padding: 4px` → 实际宽 482px，邻居 474px |
| 6 | 动态首页 | 开启「删除广告」后右侧栏推广卡未被删除；需要可保留的反向选项 | 动态页不跑整套广告清理，通用 `.bili-dyn-ads` 判据与 `adEnabled` 未联动 |

## 二、决定

### 1. 历史记录页（`history-css.ts`）

- `${SCOPE} { scrollbar-gutter: stable; }`：固定滚动条槽位，内容短暂清空时视口宽与顶栏 / 胶囊宽度恒定；
- `.timeline-start-track { display: none; }`：隐藏从筛选胶囊连到日期标签的渐变引导线；
- `.breadcrumbs` 去掉 `var(--pluma-elevation-glow)`（16px 扩散），只保留 `var(--pluma-home-card-edge)` 发丝边与轻阴影；
- `.main-breadcrumbs { box-shadow: none !important; }`：压掉 B站 下滑后给全宽外层加的 `0 2px 4px` 阴影（真机 `scrollY=300` 时外层阴影从 `rgba(0,0,0,0.08) 0px 2px 4px` 变为 `none`，胶囊两侧横线消失）。

### 2. 视频播放页（`video-css.ts`）

- `.video-share-info { width: auto; min-width: 0; }` + `.video-share-info-text { position: relative; right: auto; white-space: nowrap; transition: none; }`：胶囊宽度贴合分享数字，去掉 B站 预留 26px 与文案切换过渡；用高特异性选择器压过 B站，不新增 `!important`；
- `.video-tag-container { padding: 0 0 12px; border-bottom: 1px solid var(--pluma-line); }`：横线与标签留 12px 呼吸距离并令牌化；
- 工具栏四按钮统一：`.video-share { gap: 6px; width: 100%; }` 让图标与文字间距与点赞 / 投币 / 收藏一致（此前 B站 `.video-share` 无 gap）；`.video-share-wrap { box-sizing: border-box; width: 84px; overflow: hidden; }` 固定胶囊宽；hover 时 B站 把数字换成更宽的「点击复制」（**保留该文案与点击复制功能**），用 `.video-share-wrap:hover { padding: 0 3px; }` 收紧左右内边距让「点击复制」完整落在 84px 胶囊内，不外溢、不跳入、长度恒定（真机四按钮均 84px / 间距 6px）。

### 3. 动态首页（`dynamic-css.ts`）

- `.bili-dyn-list-tabs { box-sizing: border-box; width: 100%; }`：与发布框 / UP 横条 / 动态卡精确同宽（真机均 474px）。

### 4. 净化面板子项「保留动态页推广卡」（`clean-options.ts` 等）

- 新增 `adPreserveDynamicPromo` 布尔项，默认 `false`（与 `adPreserveEventBanner` 同为反向语义子项），`CLEAN_OPTION_META` 文案「保留动态页推广卡」；
- **受 `adEnabled` 总开关控制**：开启「删除广告」后默认删除动态页广告，只有打开「保留动态页推广卡」才保留；总开关关着时该子项置灰；
- `BODY_CLASS.preserveDynamicPromo = 'pluma-clean-preserve-dynamic-promo'` 由 `applyBodyClasses` 同步；
- `AD_CLEAN_CSS` 在 `body.pluma-clean-mode-hide:not(.pluma-clean-preserve-dynamic-promo)` 下隐藏 `.bili-dyn-ads` 及其外层 `aside.right > section:has(.bili-dyn-ads)`（不留 8px 空白），并在保留开启时覆盖通用 `[data-pluma-ad]` 判据恢复显示；调试模式（`mode-debug`）不隐藏；
- `content-home.content.ts` 动态首页 / 详情页分支注入 `ensureAdStyle()` + `applyBodyClasses` 并监听 `CLEAN_OPTIONS_CHANGED_KEY`，不跑广告扫描 / 观察器；面板切换开关立即同步 body 类名，无需刷新页面。

## 三、真机验证（bsk，登录态，浅色，1076×750）

- 历史页：引导线隐藏、胶囊两端无淡弧、下滑到 `scrollY=300` 后外层阴影为 `none`（两侧横线不再出现）；切换「视频」tab 时 `host.w` / `crumbs.w` / `bar.w` 全程恒定 1076 / 1076 / 1012（修复前瞬间 +14px）；
- 视频页：点赞 / 投币 / 收藏 / 分享四按钮均 84px 宽、图标文字间距均 6px；分享 hover 时「点击复制」与分享弹层正常显示且胶囊仍 84px 不跳动、无外溢；标签横线距标签 12px；
- 动态页：tabs 宽 474px 与邻居一致；开启「删除广告」后 `.bili-dyn-ads` 与外层 `<section>` 立即 `display: none`，打开「保留动态页推广卡」立即恢复（318px），关闭保留立即再隐藏；
- 无 Pluma 控制台错误；`node scripts/verify.mjs` 21/21 全绿。

## 四、已知限制

- 深色模式未真机实测；
- `scrollbar-gutter: stable` 依赖 Chromium 121+ / 现代 Edge（本项目目标浏览器为 Chromium 系 MV3）。
