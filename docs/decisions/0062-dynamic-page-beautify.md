# ADR 0062：美化扩展到动态首页（t.bilibili.com，复用首页 / 空间页规格与组件 / 柔光玻璃克制）

- 日期：2026-12-25
- 状态：**已采纳**（用户 2026-12-25 要求：按美化首页的规格美化动态首页；不得小修小补，复用首页 / 视频详情页 / 搜索结果页 / 个人空间页已用过的组件或参照 Showcase / MIUIX OS4 重构各组件各元素；注意柔光玻璃的运用「不多不少，宁缺毋滥」）
- 相关：[ADR 0031](./0031-page-level-visual-cleanup-boundary.md)（`content-home` 边界：只改外观）、[ADR 0048](./0048-panel-entry-on-space-subdomain.md)（子域注入先例）、[ADR 0052](./0052-home-beautify-integration.md)（接入与存储键）、[ADR 0055](./0055-home-beautify-v3.md)（v3 规格）、[ADR 0056](./0056-ui-kit-and-preact-in-page-ui.md)（令牌桥 / 体积预算）、[ADR 0058](./0058-search-page-beautify.md)（搜索页先例）、[ADR 0059](./0059-video-page-beautify.md)（视频页先例）、[ADR 0060](./0060-space-page-beautify.md)（空间页先例）、[ADR 0061](./0061-topbar-panel-entry-and-roll-button.md)（顶栏 Pluma 入口）
- 影响面：`src/content/home-beautify/{dynamic-css,controller,selectors}.ts`、`entrypoints/content-home.content.ts`、`entrypoints/content-panel.content.ts`、`scripts/check-page-gate.mjs`、`src/content/panel/preact/BeautifyTab.tsx`、`tests/unit/content/home-beautify/{dynamic-css.test.ts,controller.test.ts,topbar-data.test.ts}`、`tests/unit/content/panel-beautify-tab.test.ts`、`docs/decisions/0056-*.md`、`docs/02-ui-spec.md`、`docs/README.md`、`CHANGELOG.md`

---

## 一、范围与入口

- **作用页**：`t.bilibili.com/`（动态首页，`/` 或 `/index.html`）。动态详情页（`t.bilibili.com/<id>`）结构不同且不在本次范围 → `detectPage()` 返回 `'other'`，不注入、不 warn。
- **入口**：`content-home.content.ts` 的 `matches` 增加 `*://t.bilibili.com/*`（`check-page-gate.mjs` 的 `requires` 同步登记）；`detectPage()` 对 `t.bilibili.com` 根路径返回 `'dynamic'`，**只走美化分支**（不跑广告清理 / 首页净化），与搜索页 / 空间页同一模式：默认关、严格 `=== true`、`storage.onChanged` 立即生效、关闭零残留。
- **面板入口**：`content-panel.content.ts` 的 `matches` 同步增加 `*://t.bilibili.com/*`（`check-page-gate.mjs` 登记）—— 动态页顶栏 Pluma 按钮经 DOM 桥（`pluma:panel-toggle` / `data-pluma-panel-*`，ADR 0061）开合面板，缺该域按钮点了没反应且构建不报错。
- **控制器**：`BeautifyPage = 'home' | 'search' | 'video' | 'space' | 'dynamic'`；动态页锚点是 **`.bili-header`（`.bili-header--mini`）+ `.bili-dyn-home--member`**（缺任一 fail-closed abort）；不挂 resultbar、不预填搜索框。
- **CSR 等待**：动态首页初始 HTML 只有 `#bili-header-container` 空壳与脚本（实测 3.6KB），`.bili-header` 与 `.bili-dyn-home--member` 都由客户端渲染 → 缺锚点时挂**有界 MutationObserver（≤10s）**，锚点齐全即注入；超时 warn-once 并放弃。
- **顶栏**：原 `#bili-header-container`（含 `.bili-header--mini`）隐藏 → 复用 Shadow DOM Preact 顶栏（`createTopbar` + `readTopbarData`）。mini 顶栏的头像锚点（`.header-entry-mini` / `.header-entry-avatar`）仍在 `.right-entry` 内、带真实 `img[src]`，`readTopbarData` 原逻辑直接可用；没有频道栏 → 分区 / 快捷入口回落 21+18+6 静态兜底表；`topbar-data.test.ts` 补 mini 顶栏回归用例。
- **面板**：美化 Tab 提示更新为「在 B站首页、搜索结果页、视频播放页、个人空间与动态首页生效」；存储键 `pluma:home-beautify-*` 不变。

## 二、复用首页 / 搜索页 / 视频页 / 空间页规格（不是另起一套）

- **共享构建器**：`buildRootVars` / `buildGridBreakpointVars` / `buildPageRules`（`body::before` 固定壁纸 + `#app` color-mix 表面 + `padding-top: 76px`）。
- **令牌**：颜色只走 `--pluma-home-*`（`card-bg` / `card-edge` / `elevation-glow` / `card-title` / `card-meta` / `accent-fill` / `accent-fill-text` / `accent-soft` / `accent-soft-text` / `badge-bg` / `badge-text` / `badge-surface` / `badge-surface-fg` / `cover-radius` / `hover-lift` / `hover-shadow`）；未新增令牌。
- **组件复用**：玻璃卡（`--pluma-home-card-bg` + 发丝边 + 柔光 + `--pluma-home-card-radius`）、分段胶囊 tabs（搜索页 / 空间页导航 tab 同规格）、软强调胶囊按钮（空间页充电 / 关注 / 下载同规格）、强调填充发布按钮、内嵌卡内层浅底 14 圆角（空间页动态转发块语言）、白底徽标（首页直播卡徽标）、时长药丸（首页视频卡）、Shadow 顶栏与浮层、40×40 柔光玻璃「顶部」按钮（空间页同规格）。
- **布局**：`#app` 顶部 76px；`.bili-dyn-home--member` 全宽 `padding: 0 var(--pluma-home-gutter) 48px`，最大 `calc(1440px + gutter × 2)` 居中；三栏 **左 264 + gap 20 + 主栏弹性 + gap 20 + 右 318**；保持 flex `align-items: stretch` 让左栏「正在直播」与右栏「热搜」的 sticky 在整列高度内生效（`top: 72px` = 顶栏底 64 + 8 缝）。

## 三、动态首页组件重构（MIUIX OS4）

| 组件 | 做法 |
| --- | --- |
| 页面根 / 背景 | 隐藏 `#bili-header-container`、`.bili-header` 与 B站 动态页主题背景层 `#app > .bgc` / `#app > .bg`（改用首页渐变壁纸 + `#app` 表面）；`#app` 无 inline `margin-top`（无需 `!important` 压回） |
| 左栏「我的信息」卡 | `.bili-dyn-my-info` 玻璃卡（padding 16）；头像 48 圆形 + 强调软底；昵称 15/600 标题色；三列统计（关注 / 粉丝 / 动态）数字 16/700 `tabular-nums`、标签 12 meta，单项 10 圆角 + 软强调 hover |
| 左栏「正在直播」卡 | `.bili-dyn-live-users` 玻璃卡（B站 内联 `position: sticky; top: 72px` 保持）；标题 15/600、更多 12 meta hover 强调；直播项 58 高、容器 12 圆角软强调 hover、头像圆形、昵称 14/500、标题 12 meta |
| 发布框 | `.bili-dyn-publishing` 玻璃卡（padding 16 18 12）；话题选择器收起态软强调胶囊（`.bili-topic-search__popover`）、展开态浮层玻璃卡 + 搜索框浅底胶囊；标题输入透明 15/600、placeholder meta；正文 `.bili-rich-textarea__inner` 透明、placeholder meta；工具按钮 32×32 / 10 圆角（图标 20）hover 软强调；发布按钮强调填充胶囊（禁用 / 发专栏 → 软强调胶囊、`opacity: 1`） |
| 关注 UP 主横条 | `.bili-dyn-up-list` 玻璃卡（padding 6 0 4）；头像 2px 页表面环 + 发丝边，hover / active 强调色环；昵称 12 meta，hover / active 强调文字 600；左右翻页按钮 28×28 玻璃圆钮，渐隐遮罩改用 `--pluma-home-card-bg` 渐变 |
| 分类 tabs | `.bili-dyn-list-tabs` 玻璃胶囊条（padding 4、圆角 `--pluma-radius-float`）；`.bili-dyn-list-tabs__item` 40 高 12 圆角（hover 软强调、active 软强调 + 强调文字 600）；隐藏 B站 下划线指示条 `.bili-dyn-list-tabs__highlight` |
| 动态卡本体 | `.bili-dyn-item` 玻璃卡（`min-width: 0`）；`.bili-dyn-item__main` 保持 0 20 0 88；头像位不动；标题 `.bili-dyn-title__text` 压回标题色 15/600（覆盖 `normal-vip-color` 粉色）；时间 12 meta；更多按钮 28×28 / 8 圆角 hover 软强调；正文 `.bili-rich-text` 标题色；`@` / 话题 / 抽奖：`.opus-text-rich-hl.topic|lottery` 与 `.bili-rich-text-module.topic` 软强调 chip（13/500、8 圆角）、`.at` 强调文字 |
| opus 摘要 / 图片 | `.dyn-card-opus__summary` 标题色、段落 1.65 行高；「展开」13/500 强调色；`.bili-album__preview__picture`（含 img）封面圆角 |
| 引用 / 转发块 | `.bili-dyn-content__orig.reference` 内层浅底（`color-mix` 4%）14 圆角 padding 14 16（复用空间页动态转发块）；块内正文 / 转发评论标题色 |
| 链接卡（相关游戏 / 直播预约外） | `.bili-dyn-card-link-common__wrap` 内层浅底 14 圆角 padding 10；封面 10 圆角；标题 14/600；副标题 tag 重置 B站 `scale(.5)` 20px 写法 → 11px 软强调 chip（18 高）；「进入」按钮 32 高软强调胶囊 hover 填充 |
| 内嵌视频卡 | `.bili-dyn-card-video` 内层浅底 14 圆角 + `overflow: hidden`；封面 / 遮罩去圆角、去掉底部黑色渐变（时长改药丸）；标题 15/600 两行、简介 12 meta、统计 12 meta；角标「动态视频 / 直播回放」白底深字 20 高；时长药丸 18 高 badge 底 / 字 `tabular-nums` |
| 内嵌番剧 / 影视卡 | `.bili-dyn-card-pgc` 同视频卡内层浅底 14 圆角；角标（综艺 / 番剧）白底深字；标题 15/600、统计 12 meta |
| 其他内嵌卡 | 专栏 `.bili-dyn-card-article`、直播 `.bili-dyn-card-live`、通用 `.bili-dyn-card-common`、投稿 / 媒体列表 `.bili-dyn-card-ugc__wrap` / `.bili-dyn-card-medialist`、投票 `.bili-dyn-card-vote`、音乐 `.bili-dyn-card-music`、直播预约 `.bili-dyn-card-reserve__card`（标题 / 描述 / 抽奖行 + 预约按钮软强调胶囊）、订阅 `.bili-dyn-card-subscription`：统一内层浅底 4% 14 圆角、白底徽标、强调色标题 / 软强调按钮 |
| 操作栏 | `.bili-dyn-item__footer` 48 高 + 顶部发丝分隔线（`inset 0 1px 0 --pluma-home-card-border`）；`.bili-dyn-action` 13 meta、hover / active 强调色、图标 `fill: currentColor`；展开的评论 / 转发面板底部留白 12 |
| 右栏 banner / 广告 | `.bili-dyn-banner` 玻璃卡 padding 4 + 封面 16:9 比例圆角；`.bili-dyn-ads` 广告轮播只套玻璃卡壳（保留内容，不隐藏） |
| 右栏热搜 | `.bili-dyn-search-trendings` 玻璃卡（padding 16 12 12）；标题 16/600；`.trending` 36 高 10 圆角 hover 软强调；序号 14/700 `tabular-nums`、inline 品牌色用 `!important` 压回 meta 色，前 3 名强调色；文本 14 标题色 hover 强调 |
| 右下角悬浮「顶部」 | `.bili-dyn-sidebar` `right: 16 / bottom: 24 / height: auto / transform: none`；`.bili-dyn-sidebar__btn` 40×40 柔光玻璃（圆角 `--pluma-radius-float` + card-bg + 真实 `backdrop-filter` + edge/glow，hover 软强调；文字 9px 与空间页悬浮按钮一致）；显隐仍由 B站 inline `display` 控制（不覆盖） |

## 四、柔光玻璃口径（不多不少，宁缺毋滥）

- **页面级 `backdrop-filter` 只给 1 类浮在滚动内容之上的常驻 chrome**：右下角悬浮「顶部」按钮 `.bili-dyn-sidebar__btn`（webkit + 标准共 2 条声明）。
- **所有静态表面不铺 blur**：左栏 / 发布框 / UP 横条 / tabs / 动态卡 / 内嵌卡 / 右栏 banner / 广告 / 热搜一律 0.82 tint + 发丝边 + 柔光（滚动零重算）；sticky 的「正在直播」与「热搜」是内容卡（不是导航 chrome），同样不铺 blur。
- `prefers-reduced-transparency` / 不支持 `backdrop-filter` 回退块：`--pluma-home-card-bg` 改实色页表面，并显式关闭悬浮按钮 blur（背景回落实色页表面）。
- Shadow 内顶栏 / 弹层 / 搜索联想 / hover 浮层的真玻璃在 `topbar-css.ts`，不在此文件。

## 五、交互 / 既有功能共存（零逻辑改动）

- 纯 CSS 注入 + 既有 Shadow 顶栏：不改动态页 Vue 组件结构、不注入脚本、不拦截请求、不碰发布 / 转发 / 评论 / 点赞 / 轮播任何逻辑；B站 自己的 tabs 切换、UP 主横条翻页、主题背景显隐（inline display）均保留。
- 面板总开关 / 5 个视觉参数（圆角 / 背景透明度 / 悬浮效果 / 动效）沿用同一存储键；`hoverFx` 只给动态卡 `.bili-dyn-item` 与右栏 banner hover 抬升 + 悬浮阴影；`motion` 关 / `prefers-reduced-motion` 对统计项 / 直播项 / 工具按钮 / 发布按钮 / UP 昵称 / tabs / 动态卡 / 更多按钮 / 操作栏 / 展开 / 链接卡按钮 / banner / 热搜项 / 悬浮按钮统一 `transition-duration: 0s`。
- 顶栏搜索 / 分区浮层 / hover 浮层 / 头像链接与首页同源；顶栏 Pluma 按钮经 `content-panel` DOM 桥开合面板（真机验证 `data-pluma-panel-open=true`、面板正常展开）。

## 六、边界 / 不变量 / 体积

- 纯 MV3 / 无新权限、依赖、消息类型；默认关、严格 `=== true`、关闭零残留；所有规则挂在 `html[data-pluma-home-beautify='on']` 下；动态页选择器统一以 `#app` 为作用域（id 级特异性压过 B站 单类 / 多类规则）。
- 生成规则无 hex / rgb / hsl 字面量、无 `url(`、无 `:host` / `:root`。
- `!important` 白名单（动态页）：① 隐藏原顶栏宿主与主题背景层 `display: none !important;`；② 热搜序号颜色（压 B站 inline 品牌色，base + 前 3 名）；③ motion 关 / `prefers-reduced-motion` 的 `transition-duration: 0s`。
- **体积预算修订**：`content-home.js` raw **355,862 B** / gzip **73,501 B** → 预算由 raw ≤ 330 KB / gzip ≤ 70 KB 修订为 **raw ≤ 360 KB / gzip ≤ 76 KB**（见 [ADR 0056](./0056-ui-kit-and-preact-in-page-ui.md) §四）。

## 七、验证

- 单测：新增 `tests/unit/content/home-beautify/dynamic-css.test.ts`（17 测）；`controller.test.ts` +4（`detectBeautifyPage` / page:dynamic 注入 / 缺 `.bili-dyn-home--member` 有界等待后 warn-once fail-closed / 锚点晚挂载后自动注入）；`topbar-data.test.ts` +1（mini 顶栏读取导航 / 入口 / 头像 / 搜索占位 + 分区兜底）；`panel-beautify-tab.test.ts` 提示文案更新；`tests/unit/content/home-beautify` 18 文件 **452 测**；`npx tsc --noEmit` 0 错。
- 真机 bsk（登录态 1386×1157 浅色）：
  - 首页 `/`：三栏布局（左 264 / 主栏弹性 / 右 318）、左栏两卡、发布框 + UP 横条 + 分段 tabs、动态卡（opus 文本 / 话题 chip / 多图圆角 / 相关游戏卡 / 视频卡 / 番剧卡 / 转发引用块 / 直播预约卡）、右栏 banner / 广告 / 热搜（前 3 强调色）、无横向滚动条；
  - 滚动后：左「正在直播」与右「热搜」sticky 在 `top: 72px`；右下角「顶部」按钮出现（40×40 柔光玻璃）；
  - tabs 切换：追番追剧（番剧卡）、专栏（opus 图文卡）、全部均正常；
  - 顶栏 Pluma 按钮：点开面板 `data-pluma-panel-open=true`、面板展开；顶栏导航 / 入口 / 头像 / 搜索占位正常。
- `node scripts/verify.mjs` 21/21 全绿。
- 体积：`content-home.js` raw **355,862 B** / gzip **73,501 B**（≤ 新预算 360 KB / 76 KB）。

## 八、已知限制

- 深色主题未真机实测（令牌与浅色同源，单测覆盖生成结果）。
- 动态详情页（`t.bilibili.com/<id>`）不在范围（`detectPage` 返回 `other`）。
- B站 动态流卡片类型较多：已覆盖 opus / 视频 / 番剧 / 专栏 / 直播 / 通用 / 投稿 / 媒体列表 / 投票 / 音乐 / 直播预约 / 订阅；未逐一验证的类型（赛事 / 商品 / 课程等 `.bili-dyn-card-match|goods|courses`）只共享通用规则，未单独真机走查。
- 空间 / 动态内部业务浮层（发布更多菜单、表情面板、@ 列表、话题展开面板、评论展开面板内部）未逐一重绘；只覆盖常驻页面与已登记组件。
- B站 品牌徽标（等级 / 大会员 / 粉丝牌 / 直播中 / 抽奖图标）保留原图 / 原色。
- 窄屏（< 1100px）三栏会挤压主栏（B站 动态页本身为桌面三栏布局），未做移动端适配。
