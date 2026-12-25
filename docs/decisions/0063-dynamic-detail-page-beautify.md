# ADR 0063：美化扩展到动态详情页（t.bilibili.com/<id> 与 www.bilibili.com/opus/<id>，复用动态首页 / 视频页规格与组件 / 柔光玻璃克制）

- 日期：2026-12-25
- 状态：**已采纳**（用户 2026-12-25 要求：按美化首页的规格美化动态详情页；不得小修小补，复用首页 / 视频详情页 / 搜索结果页 / 个人空间页 / 动态首页美化过程中已用过的组件或参照 Showcase / MIUIX OS4 重构各组件各元素；注意柔光玻璃的运用「不多不少，宁缺毋滥」）
- 相关：[ADR 0031](./0031-page-level-visual-cleanup-boundary.md)（`content-home` 边界：只改外观）、[ADR 0052](./0052-home-beautify-integration.md)（接入与存储键）、[ADR 0055](./0055-home-beautify-v3.md)（v3 规格）、[ADR 0056](./0056-ui-kit-and-preact-in-page-ui.md)（令牌桥 / 体积预算）、[ADR 0058](./0058-search-page-beautify.md)、[ADR 0059](./0059-video-page-beautify.md)（评论区 shadow 变量重映射先例）、[ADR 0060](./0060-space-page-beautify.md)、[ADR 0061](./0061-topbar-panel-entry-and-roll-button.md)（顶栏 Pluma 入口）、[ADR 0062](./0062-dynamic-page-beautify.md)（动态首页）
- 影响面：`src/content/home-beautify/{dynamic-detail-css,dynamic-css,video-css,css,controller,selectors}.ts`、`entrypoints/content-home.content.ts`、`tests/unit/content/home-beautify/{dynamic-detail-css.test.ts,controller.test.ts}`、`docs/decisions/0056-*.md`、`docs/02-ui-spec.md`、`docs/README.md`、`CHANGELOG.md`

---

## 一、范围与入口

- **作用页**（两套 URL 同一视觉，两套 DOM）：
  - `t.bilibili.com/<数字 id>`：动态详情（`#app > .content > .card > .bili-dyn-item + .bili-tabs.dyn-tabs` + `.sidebar-wrap`）；
  - `www.bilibili.com/opus/<id>`：opus / 图文详情（`#app > .opus-detail > .bili-opus-view + .bili-tabs.opus-tabs` + `.right-sidebar-wrap`）。
  - 动态首页 `t.bilibili.com/` 仍为 `dynamic`（ADR 0062）；其余 `t.bilibili.com/*` 仍 `other`。
- **入口**：`content-home.content.ts` 的 `detectPage()` 对 `t.bilibili.com/<数字 id>` 与 `www.bilibili.com/opus/*` 返回 `'dynamic-detail'`，**只走美化分支**（不跑广告清理 / 首页净化）；`matches` 无需新增域（www 与 t 均已在 ADR 0062 登记）；`content-panel` 同样已覆盖两域（顶栏 Pluma 按钮可用）。
- **控制器**：`BeautifyPage = 'home' | 'search' | 'video' | 'space' | 'dynamic' | 'dynamic-detail'`；`detectBeautifyPage()` 识别 `t.bilibili.com` 非首页路径与 `www` 的 `/opus/` 前缀；锚点是 **`.bili-header` + `#app > .content, #app > .opus-detail`**（同一选择器列表，t 站 / www 站各命中其一；缺任一 fail-closed abort）；不挂 resultbar、不预填搜索框。
- **CSR 等待**：两套页面均为客户端渲染（初始 HTML 为壳）→ 缺锚点时挂**有界 MutationObserver（≤10s）**，锚点齐全即注入；超时 warn-once 并放弃。
- **顶栏**：原 `#bili-header-container`（`.bili-header--mini`）隐藏 → 复用 Shadow DOM Preact 顶栏（`createTopbar` + `readTopbarData`，与动态首页同源；www opus 页顶栏容器是 `<header id="bili-header-container">`，id 选择器同样命中）。

## 二、复用首页 / 视频页 / 动态首页规格（不是另起一套）

- **共享构建器**：`buildRootVars` / `buildGridBreakpointVars` / `buildPageRules`（`body::before` 固定壁纸 + `#app` color-mix 表面 + `padding-top: 76px`）。
- **直接复用动态首页规则（`dynamic-css.ts` 导出）**：
  - `buildDynamicHideRules()`：隐藏 `#bili-header-container` / `.bili-header` 与主题背景层 `#app > .bgc` / `#app > .bg`；
  - `buildDynamicFeedRules()`：t 站详情 `.bili-dyn-item` 玻璃卡 / 标题 15/600 压回 / 时间 / 更多按钮 / 正文 / 话题 chip / opus 摘要与图片圆角 / 引用块 / 视频卡 / 番剧卡 / 链接卡 / 操作栏（详情页无 footer，规则无害）；
  - `buildDynamicLinkCommonRules(scope)`：链接卡（相关游戏 / 直播预约 / 音乐 / 商品等）—— t 站（`.bili-dyn-content`）与 www opus（`.opus-module-content`）共用同一份声明（本次从 `buildDynamicFeedRules` 抽成参数化构建器）；
  - `buildDynamicMoreCardsRules(scope)`：专栏 / 直播 / 通用 / 投稿 / 媒体列表 / 投票 / 音乐 / 直播预约 / 订阅等内嵌卡；详情页传 `:is(.bili-dyn-content, .opus-module-content)` 同时覆盖两种 DOM。
- **评论区变量重映射复用视频页**：把视频页 `buildVideoCommentsRules()` 里的 `bili-comments` open shadow CSS 变量声明抽成 `css.ts` 的 `buildCommentShadowVars()`，视频页与动态详情页共用（输出逐字不变，视频页测试零改动）。
- **组件复用**：分段胶囊 tabs（动态首页 / 搜索页同规格）、软强调胶囊按钮（关注 / 进入 / 预约）、40×40 柔光玻璃「顶部」按钮（空间页 / 动态首页同规格）、悬浮玻璃胶囊（视频页右下悬浮栏同配方）、白底徽标 / 时长药丸 / 话题 chip / 内层浅底 14 圆角（动态首页同规格）。
- **布局**：`#app` 顶部 76px；t 站主列 `min(720px, 100vw - 2×gutter)` 居中（B站 632 / 822 被覆写），www 站 opus 主列 `min(760px, 100vw - 2×gutter)` 居中（B站 708 被覆写）；B站 白底 `.card` / `.opus-detail` 透明化，改由内部玻璃卡承载（`.bili-dyn-item` / `.bili-opus-view`）；右侧悬浮操作栏：t 站 `.sidebar-wrap`（`right:-12px` 在 `.content` 内）自动跟随主列，www 站 `.right-sidebar-wrap`（B站 `fixed; margin-left:720px`）改 `left: calc(50% + min(380px, 50% - gutter) + 12px); margin-left: 0`；`@media (max-width: 960px)` 隐藏操作栏避免溢出。

## 三、动态详情页组件重构（MIUIX OS4）

| 组件 | 做法 |
| --- | --- |
| 页面根 / 背景 | 隐藏 `#bili-header-container`、`.bili-header`、`#app > .bgc` / `.bg`；首页渐变壁纸 + `#app` 表面；`#app { padding-top: 76px; min-height: 100vh }` |
| t 站动态卡 | 复用 `buildDynamicFeedRules()`：`.bili-dyn-item` 玻璃卡（标题压回标题色 15/600、时间 12 meta、更多按钮 28×28、正文标题色、话题 / 抽奖软强调 chip、`@` 强调、opus 展开 13/500 强调色、`.bili-album` 封面圆角、引用 / 转发块浅底 4% 14 圆角、链接卡浅底 14 圆角 + 副标题 tag 重置 `scale(.5)` + 「进入」软强调胶囊、视频 / 番剧内嵌卡）；详情页无操作栏（操作在右侧悬浮栏）→ `.bili-dyn-item__main` 底部补 20px 留白 |
| www 站 opus 正文卡 | `.bili-opus-view` 玻璃卡（B站 白底 → `--pluma-home-card-bg` + 圆角 + edge/glow + `overflow: hidden`）；作者区 padding 20 24 12、头像 48 圆形、作者名 16/600 标题色（压 B站 inline `#FB7299`，`!important`）、发布时间 12 meta、更多按钮 28×28 / 8 圆角 hover 软强调；正文 `.opus-module-content` padding 0 24 24、16px / 1.75 标题色；话题 / 抽奖 `.opus-text-rich-hl.topic|lottery` 软强调 chip（压 inline 17px → 14px `!important`）、`@` 强调色；`.bili-album` 图片 / `.opus-para-pic img` 封面圆角；`.opus-para-code` 浅底 12 圆角；文章型 `.opus-module-title__text` 22/600；链接卡复用 `buildDynamicLinkCommonRules` |
| 评论区 tabs | `.bili-tabs` 玻璃卡（margin-top 16 + 圆角 + edge/glow + `overflow: hidden`）；`.bili-tabs__header` 透明 / 去下边框 / padding 6 8；`.bili-tabs__nav__item` 40 高 12 圆角（hover 软强调、`.is-active` 软强调 + 强调文字 600）；隐藏下划线指示条 `.bili-tabs__active-bar` |
| 评论区 | `.comment-wrap` padding 4 16 12 + `buildCommentShadowVars()`（`--text1/2/3/4`、`--bg1/2/3`、`--brand_blue*`、`--brand_pink*`、`--graph_bg_*`、`--line_*`、`--text_link`、`--Ga1`、`--Or1/5`、`--bili-comments-font-size-*`、`--bili-comment-picutres-border-radius: 12px`）→ `bili-comments` open shadow 内配色 / 字号 / 图片圆角对齐（零 JS，评论树 / 楼中楼 / IP 属地零影响）；`.bili-comment-container` padding 0；`bili-comments` `display: block` |
| 赞与转发 | `.reaction-list` padding 8 16 12；`.reaction-item` padding 12 4 + 项间顶部发丝线（`inset 0 1px 0 --pluma-home-card-border`）；头像 40 圆形；`.reaction-item__name` 14/600 标题色、`.reaction-item__action` 13 meta、`.reaction-item__desc` 12 meta；关注按钮 `.bili-follow-button__action` 压 B站 `height:30px!important` → 32 高软强调胶囊（hover 填充、`font-weight: 600`） |
| 右侧悬浮操作栏 | `.side-toolbar` 56 宽；`.side-toolbar__box` 玻璃胶囊（padding 8 4 + 圆角 `--pluma-radius-float` + card-bg + **真实 `backdrop-filter`** + edge/glow）；`.side-toolbar__action` 48 宽 / 12 圆角 / 间距 4、hover 软强调、`.is-active` 强调色、图标 22、计数 12/500 `tabular-nums` |
| 悬浮「顶部」按钮 | `.side-toolbar__bottom` fixed bottom 24 居中；`.side-toolbar__btn` 40×40 柔光玻璃（圆角 `--pluma-radius-float` + card-bg + **真实 `backdrop-filter`** + edge/glow，hover 软强调）；`back-top` 文字 9px、箭头图标居中；显隐仍由 B站 `.side-toolbar.on` 的 opacity / pointer-events 控制（不覆盖） |

## 四、柔光玻璃口径（不多不少，宁缺毋滥）

- **页面级 `backdrop-filter` 只给 2 类浮在滚动内容之上的常驻 chrome**：① 右侧悬浮操作栏 `.side-toolbar__box`；② 悬浮「顶部」按钮 `.side-toolbar__btn`（各 webkit + 标准共 4 条声明）。
- **所有静态表面不铺 blur**：动态卡 / opus 正文卡 / 评论区 tabs / 评论区 / 赞与转发一律 0.82 tint + 发丝边 + 柔光（滚动零重算）。
- `prefers-reduced-transparency` / 不支持 `backdrop-filter` 回退块：`--pluma-home-card-bg` 改实色页表面，并显式关闭操作栏与顶部按钮 blur（背景回落实色页表面）。
- Shadow 内顶栏 / 弹层 / 搜索联想 / hover 浮层的真玻璃在 `topbar-css.ts`，不在此文件。

## 五、交互 / 既有功能共存（零逻辑改动）

- 纯 CSS 注入 + 既有 Shadow 顶栏：不改详情页 Vue 组件结构、不注入脚本、不拦截请求；点赞 / 收藏 / 转发 / 评论 / 评论树 / 楼中楼 / IP 属地 / 赞与转发加载更多 / 返回顶部等全部沿用 B站 逻辑。
- 面板总开关 / 5 个视觉参数沿用同一存储键；`hoverFx` 只给 t 站详情主卡 `.bili-dyn-item` hover 抬升 + 悬浮阴影（www opus 页为单篇正文卡，不整体抬升）；`motion` 关 / `prefers-reduced-motion` 对 tabs / 操作栏 / 顶部按钮 / 赞与转发项 / 关注按钮 / 详情卡 / 链接卡按钮 / 更多按钮统一 `transition-duration: 0s`。
- 顶栏搜索 / 分区浮层 / hover 浮层 / 头像链接与首页同源；顶栏 Pluma 按钮经 `content-panel` DOM 桥开合面板。

## 六、边界 / 不变量 / 体积

- 纯 MV3 / 无新权限、依赖、消息类型；默认关、严格 `=== true`、关闭零残留；所有规则挂在 `html[data-pluma-home-beautify='on']` 下；详情页选择器统一以 `#app` 为作用域。
- 生成规则无 hex / rgb / hsl 字面量、无 `url(`、无 `:host` / `:root`。
- `!important` 白名单（动态详情页）：① 隐藏原顶栏宿主与主题背景层 `display: none !important;`（复用动态首页）；② www opus 作者名压 B站 inline 粉色 `color: var(--pluma-home-card-title) !important;`；③ opus 话题 chip 压 inline 17px `font-size: 14px !important;`；④ 赞与转发关注按钮压 B站 `height:30px!important` `height: 32px !important;`；⑤ motion 关 / `prefers-reduced-motion` 的 `transition-duration: 0s`。
- **体积预算修订**：`content-home.js` raw **367,501 B** / gzip **74,809 B** → 预算由 raw ≤ 360 KB / gzip ≤ 76 KB 修订为 **raw ≤ 380 KB / gzip ≤ 78 KB**（见 [ADR 0056](./0056-ui-kit-and-preact-in-page-ui.md) §四）。

## 七、验证

- 单测：新增 `tests/unit/content/home-beautify/dynamic-detail-css.test.ts`（14 测）；`controller.test.ts` +5（`detectBeautifyPage` / t 站详情注入 / www opus 注入 / 缺根有界等待后 warn-once fail-closed / 根晚挂载自动注入）；`video-css.test.ts` 18 测（评论变量抽取后零改动全绿）；`tests/unit/content/home-beautify` 19 文件 **471 测**；`npx tsc --noEmit` 0 错。
- 真机 bsk（登录态 1386 / 1260 视口浅色）：
  - `t.bilibili.com/1285439082745299012`：Shadow 顶栏 + Pluma 按钮、主列 720 玻璃卡（作者 / 话题 chip / 正文 / 图片圆角 / 相关游戏链接卡）、评论区 tabs 分段胶囊 + 玻璃卡 + 评论输入软强调 + 评论列表（头像 / 名称 / 图片圆角 / 时间属地 meta / 回复展开）、右侧悬浮操作栏（点赞 / 转发 / 评论）玻璃胶囊、滚动后「顶部」按钮 40×40 柔光玻璃、无横向滚动条（sw == cw 1386）、无控制台错误；
  - `www.bilibili.com/opus/1285439082745299012`：主列 760 玻璃卡（作者名压回标题色 / 话题 chip / 16px 正文 / 图片圆角 / 相关游戏链接卡）+ 评论区玻璃卡；「赞与转发」tab：头像 + 名称 + 赞了 / 转发了 meta + 「关注」软强调胶囊 + 项间发丝线；右侧操作栏 4 项（点赞 / 收藏 / 转发 / 评论）玻璃胶囊（x = 主列右 + 12）；无横向滚动条（sw == cw 1260）。
- `node scripts/verify.mjs` 21/21 全绿。
- 体积：`content-home.js` raw **367,501 B** / gzip **74,809 B**（≤ 新预算 380 KB / 78 KB）；`content-panel.js` raw 266,754 B / gzip 88,516 B。

## 八、真机复查补丁（2026-12-25 用户反馈：链接卡对齐与四周距离）

| 问题 | 根因 | 修复 |
| --- | --- | --- |
| 链接卡（相关游戏）底边几乎贴住主卡下缘 | 详情页 `.bili-dyn-item__main` 底部 `padding-bottom: 20px` 写在 `buildDetailLayoutRules()`（位于 `buildDynamicFeedRules()` 之前），与动态流规则 `padding: 0 20px 0 88px` 特异性相同 → 被后者覆盖，实际 padding 仍为 `0 20px 0 88px` | 新增 `buildDetailFeedOverridesRules()` 置于动态流规则之后，选择器提为 `#app > .content .bili-dyn-item .bili-dyn-item__main`（(1,1,3) > (1,1,2)）→ `padding: 0 20px 20px 88px`，卡片底边距主卡下缘 20px（与右侧 padding 20 对称） |
| 链接卡左缘与正文对齐线视觉上不明显 | 卡片浅底仅 4% tint，在白色玻璃卡面上边缘过淡；14px 圆角 + 10px 内边距让封面看起来再右移 10px | `buildDynamicLinkCommonRules`：底色调为 5% + 加 1px 同色系发丝内描边（`inset 0 0 0 1px color-mix(... 5%)`），左缘与正文左对齐线清晰可辨；与上方内容间距 12 → 16px、标签与卡片间距 6 → 8px |
| www 站 opus 详情页链接卡居中且只有 460px 宽 | B站 `.opus-para-link-card .bili-dyn-card-link-common { margin: 0 auto; width: 460px }`（其余 goods / music / ugc / live / opus 链接卡同） | 新增规则 `.opus-para-link-card :is(...) { width: 100%; margin: 0; }` → 与正文同宽 712 左对齐（实测卡片 x=274 = 正文 x=274） |

- 真机复验（bsk 浅色）：t 详情链接卡 `x=421 w=612` = 正文 `x=421 w=612`、`wrapBottomToItemBottom = 20`；www opus 链接卡 `x=274 w=712` = 正文 `x=274 w=712`。
- 单测：`dynamic-detail-css.test.ts` 更新（主卡底部 padding 选择器 / 链接卡 5% + 发丝描边 / 16px / 8px / opus 链接卡 100% + margin 0）；home-beautify 19 文件 **471 测**；`node scripts/verify.mjs` 21/21。

## 九、已知限制

- 深色主题未真机实测（令牌与浅色同源，单测覆盖生成结果）。
- 评论区 `bili-comments` 为多层 open shadow：只能通过 CSS 变量重映射配色 / 字号 / 图片圆角；shadow 内 B站 inline 颜色的用户 VIP 名称（`color:#FB7299`）与等级牌图片不可覆盖（与视频页同一限制）。
- www 站 opus 文章型内容的少量模块（`.opus-module-collection` / `.opus-module-extend` / `.opus-module-bottom` 分享反馈等）未逐一重绘；只覆盖常驻的作者 / 正文 / 图片 / 代码块 / 标题 / 链接卡 / 评论 / 赞与转发 / 操作栏。
- 窄屏（< 960px）隐藏右侧悬浮操作栏（否则溢出视口），操作入口退化为 B站 原页内能力；未做移动端适配。
- B站 品牌徽标（等级 / 大会员 / 粉丝牌 / 追番角标 / 抽奖图标）保留原图 / 原色。
