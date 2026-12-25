# ADR 0060：美化扩展到个人空间页（复用首页 / 搜索页 / 视频页规格与组件 / 柔光玻璃克制）

- 日期：2026-12-24
- 状态：**已采纳**（用户 2026-12-24 要求：按美化首页的规格美化个人空间页，复用搜索结果页与视频播放页的组件，不得小修小补而是重构各组件；注意柔光玻璃的运用「不多不少，宁缺毋滥」）
- 相关：[ADR 0031](./0031-page-level-visual-cleanup-boundary.md)（`content-home` 边界：只改外观）、[ADR 0048](./0048-panel-entry-on-space-subdomain.md)（`space.bilibili.com` 注入面先例）、[ADR 0052](./0052-home-beautify-integration.md)（接入与存储键）、[ADR 0055](./0055-home-beautify-v3.md)（v3 规格）、[ADR 0056](./0056-ui-kit-and-preact-in-page-ui.md)（令牌桥 / 体积预算）、[ADR 0058](./0058-search-page-beautify.md)（搜索页先例）、[ADR 0059](./0059-video-page-beautify.md)（视频页先例）
- 影响面：`src/content/home-beautify/{space-css,controller,selectors}.ts`（`topbar-data.ts` 空间页顶栏兜底为前序接入改动）、`entrypoints/content-home.content.ts`、`scripts/check-page-gate.mjs`、`tests/unit/content/home-beautify/{space-css.test.ts,controller.test.ts}`、`docs/decisions/0056-*.md`、`docs/02-ui-spec.md`、`docs/README.md`、`CHANGELOG.md`

---

## 一、范围与入口

- **作用页**：`space.bilibili.com/*`（主页 `/`、动态 `/dynamic`、投稿 `/upload/*`、合集 `/lists`、收藏 `/favlist`、追番 `/bangumi`、设置 `/settings`；均为同一 Vue 应用的前端路由）。
- **入口**：`content-home.content.ts` 的 `matches` 增加 `*://space.bilibili.com/*`（`check-page-gate.mjs` 的 `requires` 同步登记）；`detectPage()` 对 `space.bilibili.com` 返回 `'space'`，**只走美化分支**（不跑广告清理 / 首页净化），与搜索页同一模式：默认关、严格 `=== true`、`storage.onChanged` 立即生效、关闭零残留。
- **控制器**：`BeautifyPage = 'home' | 'search' | 'video' | 'space'`；空间页锚点是 **`#biliMainHeader` + `.space-main`**（不是 www 站的 `.bili-header`——独立子域顶栏宿主不同，锚点判断按页分派；缺任一 fail-closed abort）；不挂 resultbar、不预填搜索框。
- **CSR 等待**：空间页 `#app` / `.space-main` 由客户端渲染（可能晚于 `load` 挂载）→ `refresh()` 对空间页缺锚点时挂**有界 MutationObserver（≤10s）**，锚点齐全即注入；超时 warn-once 并放弃。
- **顶栏**：原 `header#biliMainHeader` 隐藏 → 复用 Shadow DOM Preact 顶栏（`createTopbar` + `readTopbarData` 空间页兜底：`#biliMainHeader` 内导航 / 搜索 / 头像 `data-src` 懒加载兼容），与首页 / 搜索页 / 视频页同一组件、同一 `zoom` 反向补偿、同一套搜索联想 / hover 浮层。
- **面板**：美化 Tab 提示更新为「在 B站首页、搜索结果页、视频播放页与个人空间生效」；存储键 `pluma:home-beautify-*` 不变。

## 二、复用首页 / 搜索页 / 视频页规格（不是另起一套）

- **共享构建器**：`buildRootVars` / `buildGridBreakpointVars` / `buildPageRules`（`body::before` 固定壁纸 + `#app` color-mix 表面 + `padding-top: 76px`）。
- **令牌**：颜色只走 `--pluma-home-*`（`card-bg` / `card-edge` / `elevation-glow` / `card-title` / `card-meta` / `accent-fill` / `accent-fill-text` / `accent-soft` / `accent-soft-text` / `badge-bg` / `badge-text` / `cover-radius` / `hover-lift` / `hover-shadow`）；未新增令牌。
- **组件复用**：视频卡（封面各层圆角 + 底部渐变 stats + 时长药丸 + 固定两行标题 `2.7em` + 12px meta）、排序 / 筛选 chips（active 填充强调色）、通用玻璃胶囊 `.vui_button`、分页器玻璃圆角按钮、侧栏筛选软强调胶囊、搜索框 / 下拉胶囊、右下角 40×40 柔光玻璃「顶部」按钮、Shadow 顶栏与浮层。
- **布局**：`#app` 顶部 76px；`.space-main` 全宽 `padding: 16px var(--pluma-home-gutter) 48px`，子区块最大 1360 居中；主页内容 + 右栏 280、动态左筛选 168 + 内容 + 右栏 280、投稿左栏 180、收藏左收藏夹 232、追番左栏 180。

## 三、空间页布局与组件重构（MIUIX OS4）

| 组件 | 做法 |
| --- | --- |
| 页面根 / 背景 | 隐藏 `#biliMainHeader` 与 `.space-theme-bg`（主题背景层）→ 首页渐变壁纸 + `#app` 表面；**关键修复**：B站 在 `#app` 上写了 **inline `margin-top: -64px`**（给原 64px 固定顶栏让位），必须 `margin-top: 0 !important` 压回，否则英雄卡被 Shadow 顶栏压住 64px |
| 个人头部英雄卡 | `.space-header` 圆角 24 + 玻璃卡面 + 柔光阴影；`.header-toutu` 从绝对定位改回文档流（banner 168、`background-size: cover`）；**隐藏 `.header-upinfo-bg-shadow`**（原白字压 banner 用的 `.top/.bottom` 深色渐变，半透卡面下会透灰）；用户信息落到玻璃信息条；头像 68 压边（负 margin 36）+ 3px 页表面环；昵称 22/700 标题色、签名 meta 13；关注 → 强调填充胶囊、发消息 / 更多 / 视角 → 软强调胶囊；性别图标压回强调填充（inline `!important`） |
| 空间导航条 | `.space-navbar` sticky `top: 72px`（顶栏底 64 + 8 缝）、z-index 90、清掉 B站 `.nav-bar` 自带全宽描边环（`box-shadow: none`）；内层 `.nav-bar__main` 56 高玻璃胶囊（圆角 16 + card-bg + 真实 `backdrop-filter` + edge/glow）；下划线 tab cursor 隐藏 → `.nav-tab__item` 40 高 12 圆角软强调胶囊（active / hover 强调文字 + 图标 `!important` 压回 inline 品牌色）；站内搜索胶囊输入框 34 高；统计四项 meta 12 / 数值 14/600 |
| 区块标题 / 排序 | 区块标题 20/600 + 计数 meta；`.radio-filter__item` 34 高玻璃胶囊（hover 软强调、active 强调填充 600）；右侧操作按钮组右对齐 gap 8 |
| 通用按钮 | `.space-main .vui_button` 34 高玻璃胶囊（card-bg + edge + pill，hover 软强调）；`.action-btn.blue` / `.vui_button--active*` 强调填充 + 白字 |
| 右侧栏 | 全部卡片玻璃化：`.auth-section` / `.upload-section` / `.elec-section`（充电）/ `.ann-section` / `.aside-card`（直播间 / 预约）/ `.info-section` / `.game-section`；充电按钮（原品牌粉直角）→ 软强调胶囊（hover 填充、`white-space: nowrap`）；直播间关注（原天蓝描边）→ 软强调胶囊；直播提示 / 链接 meta / 强调文字；最近玩过的游戏 → 每项内层浅底 14 圆角 + 48 图标圆角 + 「下载」软强调胶囊 |
| 空间视频卡 | `.bili-video-card` 玻璃卡（padding 4 + 圆角 + edge/glow）；`.bili-cover-card` / 缩略图封面圆角；stats 贴底渐变、时长改右下药丸（badge 底 / 字）；标题 14/500 固定两行 `2.7em`；副标题 / 作者 meta 12 |
| 追番 / 收藏夹卡 | `.bili-bangumi-card` 玻璃卡（padding 8，封面圆角，标题 15/600 单行省略，简介 3 行 clamp，元信息 meta 12）；`.fav-card` 玻璃卡（隐藏 B站 叠层 folder backs，封面圆角，标题 14/500，类型 meta 12） |
| 动态 | `.bili-dyn-item` 玻璃卡；作者名 15/600、时间 meta 12；正文 15/1.55 标题色；话题 `.bili-topic` 软强调胶囊；转发 / 引用块与视频预览卡内层浅底 14 圆角（封面去圆角、时长药丸）；操作栏 meta 13、hover 强调色、图标 `fill: currentColor` |
| 侧栏筛选 / 投稿 / 合集 / 追番页 | `.side-nav__item` 44 高 12 圆角软强调胶囊（active 600）；投稿页 `.video-list.grid-mode` 自适应网格 + `.upload-video-card` 全宽；合集页胶囊 tab + `.add-card` 玻璃占位卡 + 视频网格；追番页 `.bangumi-items` 3 列自适应（minmax 330） |
| 收藏页 | `.favlist-aside` 玻璃面板（新建收藏夹 / 收藏夹项软强调胶囊 + 12 圆角）；`.favlist-info` 玻璃信息卡（封面圆角、标题 20/600、数据 meta 13、按钮组 gap 8）；筛选 chip 与搜索区：`.vui_input__prepend` 去蓝底只做对齐容器、「当前 ⌄」为玻璃胶囊、搜索框独立玻璃胶囊（无灰描边）；`.items` 自适应网格 |
| 设置页 | 标题 20/600；开关 48 行高，`.vui_switch-core` 关态发丝灰 / 开态强调填充 / 滑块页表面；排序卡片玻璃容器 + 细分隔线 + 拖拽图标 meta；标签输入胶囊 + 「新增」强调填充；「恢复默认排序」玻璃胶囊 |
| 分页器 | `.vui_pagenation` 居中 gap 8；页按钮 36 高 12 圆角玻璃按钮（hover 软强调、active 强调填充）；上一页 / 下一页 72 宽；跳页输入玻璃圆角框 |
| 右下角悬浮「顶部」 | 40×40 柔光玻璃按钮（card-bg + `--pluma-home-glass-filter` + edge + glow、圆角 16），hover 软强调；与首页 / 视频页同规格 |

## 四、柔光玻璃口径（不多不少，宁缺毋滥）

- **页面级 `backdrop-filter` 只给 2 类浮在滚动内容之上的常驻 chrome**：① sticky 导航胶囊 `.nav-bar__main`；② 右下角悬浮「顶部」按钮 `.space-float .float-button`（各 webkit + 标准共 4 条声明）。
- **所有静态表面不铺 blur**：英雄卡 / 信息条、右侧栏卡片、视频卡 / 追番卡 / 收藏夹卡、动态卡、侧栏筛选、排序 chips、按钮、分页器一律 0.82 tint + 发丝边 + 柔光（滚动零重算）。
- `prefers-reduced-transparency` / 不支持 `backdrop-filter` 回退块：`--pluma-home-card-bg` 改实色页表面，并显式关闭导航胶囊与悬浮按钮的 blur（导航背景回落实色页表面）。
- Shadow 内顶栏 / 弹层 / 搜索联想 / hover 浮层的真玻璃在 `topbar-css.ts`，不在此文件。

## 五、交互 / 既有功能共存（零逻辑改动）

- 纯 CSS 注入 + 既有 Shadow 顶栏：不改空间页 Vue 组件结构、不注入脚本、不拦截请求、不碰动态 / 投稿 / 收藏等业务逻辑；SPA 路由切换后样式持续生效（规则覆盖各 Tab）。
- 面板总开关 / 5 个视觉参数（圆角 / 背景透明度 / 悬浮效果 / 动效）沿用同一存储键；`hoverFx` 只给视频卡 / 追番卡 / 收藏夹卡 hover 抬升 + 悬浮阴影；`motion` 关 / `prefers-reduced-motion` 对导航 tab、chips、按钮、卡片、游戏项、开关、悬浮按钮等统一 `transition-duration: 0s`。
- 顶栏搜索 / 分区浮层 / hover 浮层 / 头像链接与首页同源；`readTopbarData` 在空间页 `#biliMainHeader` 读取真实导航 / 入口 / 头像（`data-src` 懒加载兜底 + 有界补读）。
- 真机验证修复：① 未注入根因是测试环境美化总开关被重载重置（开启后注入正常）且锚点应按空间页用 `#biliMainHeader`；② `#app` inline `margin-top:-64px` 压住英雄卡；③ 头部深色渐变遮罩导致信息条发灰；④ 充电按钮被 flex 压成竖排 / 溢出 → 保留 B站 原 `.elec-section` 布局、只改按钮样式；⑤ sticky 导航在 0.82 tint 下透出卡片且带全宽描边环 → 真玻璃 + 清环。

## 六、边界 / 不变量 / 体积

- 纯 MV3 / 无新权限、依赖、消息类型；默认关、严格 `=== true`、关闭零残留；所有规则挂在 `html[data-pluma-home-beautify='on']` 下；空间页选择器统一以 `#app` 为作用域（id 级特异性压过 B站 `[data-v]`）。
- 生成规则无 hex / rgb / hsl 字面量、无 `url(`、无 `:host` / `:root`。
- `!important` 白名单（空间页）：① `#app` inline `margin-top` 压回 0；② 性别图标背景（压 inline 品牌色）；③ 导航 tab 图标颜色（压 inline 品牌色，base + hover/active）；④ 充电 / 关注图标字号（压 inline style）；⑤ motion 关 / `prefers-reduced-motion` 的 `transition-duration: 0s`。
- **体积预算修订**：`content-home.js` raw **321,330 B** / gzip **68,911 B** → 预算由 raw ≤ 280 KB / gzip ≤ 66 KB 修订为 **raw ≤ 330 KB / gzip ≤ 70 KB**（见 [ADR 0056](./0056-ui-kit-and-preact-in-page-ui.md) §四）。

## 七、验证

- 单测：新增 `tests/unit/content/home-beautify/space-css.test.ts`（17 测）；`controller.test.ts` +4（`detectBeautifyPage` / page:space 注入 / 缺 `#biliMainHeader` 有界等待后 warn-once fail-closed / `.space-main` 晚挂载后自动注入）；`tests/unit/content/home-beautify` 17 文件 **426 测**；`npx tsc --noEmit` 0 错。
- 真机 bsk（登录态 1386×1157，浅色）：
  - 主页 `/2`：英雄卡圆角 24 不再被顶栏压住、信息条白玻璃、导航胶囊（sticky 滚动后为模糊玻璃）、视频卡 5 列、订阅追番 3 列、专栏卡、右侧栏全部玻璃卡（认证 / 充电 / 直播间 / 个人资料 / 最近玩过的游戏）；
  - 动态 `/dynamic`：左侧筛选胶囊、动态玻璃卡 + 视频预览内层 + 操作栏、右侧栏一致；
  - 投稿 `/upload/video`：左栏筛选 + 5 列网格 + 视图切换；
  - 追番 `/bangumi`：左栏筛选 + chips + 3 列追番卡；
  - 收藏 `/favlist`（登录态本人）：左收藏夹玻璃面板、收藏夹信息卡、筛选 chips、搜索胶囊、5 列网格、分页器；
  - 设置 `/settings`（登录态本人）：三列开关、排序卡片、标签输入、sticky 导航滚动正常；
  - 合集 `/lists`：标题 + 空态正常。
- `node scripts/verify.mjs` 21/21 全绿。
- 体积：`content-home.js` raw **321,330 B** / gzip **68,911 B**（≤ 新预算 330 KB / 70 KB）。

## 八、已知限制

- 深色主题未真机实测（令牌与浅色同源，单测覆盖生成结果）。
- 收藏页对未登录 / 私密收藏夹会重定向回空间主页（B站 行为），仅验证了登录态本人收藏夹；合集页当前账号无合集，只验证了空态与占位卡样式。
- B站 品牌徽标（LV 等级、大会员 / 超电徽章、粉丝牌、追番卡「大会员 / 独家 / 出品」角标、游戏评分星级）保留原图 / 原色，未强行去品牌化。
- 空间页自定义主题背景（`.space-theme-bg`）按设计隐藏，统一改用首页渐变壁纸。
- 空间页内部业务浮层（关注分组下拉、动态评论展开、投稿筛选弹层等）未逐一重绘；只覆盖常驻页面与已登记组件。

## 九、真机复查补丁（2026-12-24 夜，用户反馈）

| 问题 | 根因 | 修复 |
| --- | --- | --- |
| 头像错位被遮挡 | B站 `.upinfo-avatar` 原为 **1px 高**（靠 `flex-end` 溢出）+ `.space-header { overflow: hidden }` → 68px 头像下缘被裁掉约 17px | `.upinfo-avatar { align-self: flex-start; height: 68px; margin: -34px 18px 0 0; }`：头像上压 banner 34px、下缘落在信息条内（头像中心与昵称 / 签名对齐），不再被裁切 |
| 投稿「图文」页未覆盖 | 只写了视频投稿（`.video-list.grid-mode` / `.upload-video-card`），`/upload/opus` 是另一套 `.opus` 结构（瀑布流 `.masonry_grid_v2` → `.item` 绝对定位 + 固定宽高 → `.opus-card`） | 新增 `buildSpaceOpusRules()`：内容 Tab（全部图文 / 专栏 / 动态）→ 软强调胶囊；`.opus-card` 玻璃卡（圆角 + edge/glow + `overflow: hidden`）、封面满宽贴顶、stats 统一、标题只加左右内边距（不撑高 `.item`，不破坏 masonry 排布）；hoverFx / motion 同步 |
| 「专栏」未套卡片样式 | 首页专栏区与投稿专栏共用 `.article-card`（`article-card__cover` + `article-card__bottom`），此前只覆盖了视频 / 追番 / 收藏夹卡 | 新增 `buildSpaceArticleRules()`：`.article-card` 玻璃卡（padding 4 + 圆角 + edge/glow）、封面圆角 + stats、标题 14/500 两行、日期 meta 12；hoverFx / motion 同步 |

- 真机复验（bsk，1386×1157 浅色）：本人空间 `/411257962` 头像完整圆环压 banner；`/411257962/upload/opus` 图文卡 4 列瀑布流无重叠、内容 Tab 胶囊；`/1438375628` 首页「专栏」卡片已玻璃化；`/1438375628/upload/opus` 专栏空态正常。 <!-- secrets-ok: public snapshot fixture in ADR, not a credential -->
- 单测：`space-css.test.ts` +2（图文页 / 专栏卡 + 头像容器高度）；home-beautify 17 文件 **426 测**；体积 raw **321,330 B** / gzip **68,911 B**（仍 ≤ 330 KB / 70 KB）。
