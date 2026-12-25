# ADR 0066：顶栏弹窗居中锚定与首页美化真机交互修复

- 日期：2026-12-25
- 状态：**已采纳**（用户 2026-12-25 反馈：顶栏各按钮入口弹窗尽量贴合按钮、尽量位于按钮中间，左右两侧实在不好搞的除外；Pluma 按钮除外；另修 6 项真机交互问题）
- 相关：[ADR 0057](./0057-home-beautify-v3-1-polish.md)（hover 浮层与搜索联想面板）、[ADR 0058](./0058-search-page-beautify.md)（顶栏缩放补偿）、[ADR 0061](./0061-topbar-panel-entry-and-roll-button.md)（顶栏 Pluma 按钮）
- 影响面：`src/content/home-beautify/topbar/{anchor.ts,HoverPopover.tsx,TopbarApp.tsx,SearchPanel.tsx,useHoverIntent.ts}`、`src/content/home-beautify/{hover-model.ts,hover-extract.ts,hover-proxy.ts,search-proxy.ts,topbar-css.ts}`、对应单测

---

## 一、背景

首页美化开启后，真机复查发现 6 项交互与可读性问题，以及顶栏弹窗水平锚定口径需要统一：

1. 历史 / 动态 hover 浮层卡片偏小（80×45 缩略图、13px 标题），不便阅读；
2. 动态浮层只显示首批 12 条历史动态，下滑不加载更多（未美化前原站会滚动懒加载）；
3. 搜索历史 / 热搜弹窗内滚轮有时会滚动整个页面而不是弹窗内容；
4. 顶栏搜索框输入关键词并回车后，搜索历史不新增；
5. 头像 hover 浮层未紧邻头像，且关注数等异步统计可能显示为 0；
6. 投稿 hover 浮层未紧邻投稿按钮；
7. 各入口弹窗应**尽量水平居中于触发按钮**，只有左右边缘实在放不下时才贴边 clamp（Pluma 按钮 / 扩展面板除外）。

## 二、决定

### 1. 弹窗水平居中锚定（`topbar/anchor.ts`）

`computeAnchoredLeft(nav, trigger, pop, fallbackWidth)` 统一给 `.pt-hoverpop` 与 `.pt-popover`（分区 / 更多 / 账号更多）用：

- `desired = triggerCenter − popWidth / 2`，即**弹窗中心对齐触发按钮中心**；
- clamp 到 `[8, 视口宽 − popWidth − 8]`（换算为相对 `.pt-nav` 的坐标），仅当边缘放不下时贴边；
- 上下沿沿用 `top: calc(100% + 8px)`，紧贴按钮下方；
- 首帧 `hidden → 可见` 宽度未落定时，下一帧 `requestAnimationFrame` 复算一次；
- **zoom 归一**：宿主为补偿站点缩放设 `zoom`（实测 110% 站点 → `0.909091`），`getBoundingClientRect()` 返回缩放后的物理像素，而 `style.left` 是宿主内部逻辑像素；用 `nav.offsetWidth / navRect.width` 将物理坐标归一到逻辑坐标再计算，避免右侧弹窗偏左约 9%。不使用 `instanceof ShadowRoot`（content script isolated world 跨 realm 失效）。

### 2. 历史 / 动态浮层卡片放大（`topbar-css.ts`）

| 项 | 调整前 | 调整后 |
| --- | --- | --- |
| 历史浮层宽 / 缩略图 | 420 / 80×45 | 480 / 136×76 |
| 历史标题 / meta | 13 / 11px | 14 / 12px |
| 动态浮层宽 / 封面 / 头像 | 360 / 80×45 / 32 | 440 / 112×63 / 36 |
| 动态标题 | 13px | 14px |
| 浮层最大高 | 560px / 72vh | 620px / 78vh |

只动几何尺寸与字号，不新增材质或模糊层（柔光玻璃「不多不少」）。

### 3. 动态浮层下滑加载更多（`hover-proxy.ts` / `useHoverIntent.ts` / `HoverPopover.tsx`）

- 真机探测：原站动态浮层滚动容器 `#biliHeaderDynScrollCon` 监听 `scroll`，滚到底会追加下一批历史动态（实测 12 → 25 条）；
- `requestMoreDynamic(doc, currentCount)` 向隐藏原站容器派发 `scroll`（复用 B站 自己的请求），轮询 `extractHoverPanel('dynamic', vpop)` 直到条目数增长；
- `HoverPopover` 的 `onScroll` 在距底 80px 内调 `hover.loadMore()`；并发去重、到底后不重复请求；
- `extractDynamic` 条目上限 12 → 100，避免截断后续批次。

### 4. 搜索弹窗滚轮隔离（`SearchPanel.tsx` / `topbar-css.ts`）

`.pt-search-panel` 加 `overscroll-behavior: contain`，并在 `onWheel` 中始终 `preventDefault()` + 手动更新 `scrollTop`（内容不足一屏时也吞掉滚轮），彻底阻断向整页的链式滚动。

### 5. 搜索历史写入（`search-proxy.ts` / `TopbarApp.tsx`）

`searchNavigate` 先调 `submitOriginalSearch(doc, q)`：用 native setter 同步隐藏原站 `.nav-search-input` 并派发 `input` / `focus`，再点击原站 `#nav-searchform .nav-search-btn`（无按钮时退回 form `submit`），让 B站 自己写搜索历史并处理跳转；随后仍调用 `navigate` 兜底。此前直接 `location.assign` 会绕过原站提交 handler。

### 6. 头像浮层统计准确性（`hover-model.ts` / `hover-proxy.ts`）

- `isHoverModelReady('avatar')` 阈值 `stats.length >= 2` → `>= 5`（硬币 / B币 / 关注 / 粉丝 / 动态齐全）；
- 新增 160ms 数值稳定等待（stats 签名连续一致才缓存），避免把原站异步回填前的 `0` 缓存住；超时仍走 `findPartialVpop` 兜底，不阻塞弹窗打开。

## 三、真机验证（bsk，登录态，浅色，1076×738）

- 历史 / 动态弹窗卡片放大、文字清晰；动态弹窗滚轮触发原站 12 → 25 条且 `window.scrollY === 0`；
- 搜索弹窗滚轮滚动弹窗内容、整页 `scrollY` 保持 0；输入并提交唯一关键词后，返回首页搜索历史首位出现该词；
- 头像弹窗统计 100 关注 / 174 粉丝 / 45 动态 / 1236.6 硬币 / 0.79 B币 与隐藏原站一致；
- 居中锚定：历史 / 动态弹窗中心对齐按钮中心；分区弹层靠左 clamp 到视口内 8px；投稿 / 头像弹窗靠右 clamp 到视口内且覆盖按钮下方，不溢出；
- 无 Pluma 控制台错误；`node scripts/verify.mjs` 21/21 全绿。

## 四、已知限制

- 头像 / 投稿等最右侧入口弹窗较宽，居中会溢出视口，按「左右两侧实在不好搞的除外」贴右边显示；
- 最左侧「分区」弹层宽 440px，居中会溢出左边，贴左边显示；
- 深色模式未真机实测；Pluma 按钮 / 扩展面板不纳入本轮锚定口径。
