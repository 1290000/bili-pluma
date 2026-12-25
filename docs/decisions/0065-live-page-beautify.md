# ADR 0065：美化扩展到直播播放页（live.bilibili.com/<房间号>，复用首页 / 动态页 / 空间页规格与组件 / 柔光玻璃克制）

- 日期：2026-12-25
- 状态：**已采纳**（用户 2026-12-25 要求：按美化首页的规格美化直播详情页（直播播放页）；不得小修小补，复用首页 / 视频详情页 / 搜索结果页 / 个人空间页 / 动态首页 / 动态详情页 / 历史记录页美化过程中已用过的组件或参照 Showcase / MIUIX OS4 重构各组件各元素；注意柔光玻璃的运用「不多不少，宁缺毋滥」；后续追加要求：顶栏 logo / 小电视图标对齐、搜索框修正、侧栏房间观众 tabs 不可见修复、弹幕消息区一并覆盖）
- 相关：[ADR 0031](./0031-page-level-visual-cleanup-boundary.md)（`content-home` 边界：只改外观）、[ADR 0052](./0052-home-beautify-integration.md)（接入与存储键）、[ADR 0055](./0055-home-beautify-v3.md)（v3 规格）、[ADR 0056](./0056-ui-kit-and-preact-in-page-ui.md)（令牌桥 / 体积预算）、[ADR 0058](./0058-search-page-beautify.md)、[ADR 0059](./0059-video-page-beautify.md)、[ADR 0060](./0060-space-page-beautify.md)、[ADR 0061](./0061-topbar-panel-entry-and-roll-button.md)（顶栏 Pluma 入口 / 胶囊兜底）、[ADR 0062](./0062-dynamic-page-beautify.md)、[ADR 0063](./0063-dynamic-detail-page-beautify.md)（`buildDynamicFeedRules` 复用）、[ADR 0064](./0064-history-page-beautify.md)
- 影响面：`src/content/home-beautify/{live-css,live-entry,dynamic-css,controller,selectors}.ts`、`src/shared/constants/panel-bridge.ts`、`entrypoints/content-home.content.ts`、`entrypoints/content-panel.content.ts`、`scripts/check-page-gate.mjs`、`src/content/panel/preact/BeautifyTab.tsx`、`tests/unit/content/home-beautify/{live-css.test.ts,live-entry.test.ts,controller.test.ts}`、`tests/unit/content/panel/entry-wiring.test.ts`、`tests/unit/content/panel-beautify-tab.test.ts`、`docs/decisions/0056-*.md`、`docs/02-ui-spec.md`、`docs/README.md`、`CHANGELOG.md`

---

## 一、范围与入口

- **作用页**：直播播放页（直播间）`live.bilibili.com/<数字房间号>` 与 `live.bilibili.com/blanc/<数字房间号>`；直播首页 / 分区页 / 活动页不注入（`detectPage` 返回 `other`）。
- **入口**：`content-home.content.ts` 的 `detectPage()` 对 live 域的房间路径返回 `'live'`，**只走美化分支**（不跑广告清理 / 首页净化；直播页的水印隐藏仍由独立入口 `content-live.content.ts` 负责，互不干扰）；`matches` 新增 `*://live.bilibili.com/*`（`scripts/check-page-gate.mjs` 的 `requires` / 说明同步）；`content-panel` 早已覆盖 live 域。
- **控制器**：`BeautifyPage` 增 `'live'`；`detectBeautifyPage()` 识别 live 域的房间路径（`/^\d+$/` 或 `/blanc/\d+`）；锚点是 **`.link-navbar` + `.live-room-app`**（缺任一 fail-closed abort）；CSR 有界等待复用 `startAnchorWait`（≤10s，超时 warn-once 放弃）；不挂 resultbar、不预填搜索框。
- **不替换 Shadow 顶栏**：直播站顶栏（`.link-navbar`）是 B站 自己的组件（10 项直播导航 + 直播搜索 + 关注 / 购买电池 / 下载客户端 / 我要开播），与主站 `TopbarData` 结构不同，替换会丢掉直播专属入口 → **就地改造为 52px 柔光玻璃胶囊**（与 Shadow 顶栏同一视觉配方），保留原有导航 hover 面板 / 搜索行为。
- **Pluma 面板入口**：新增 `live-entry.ts`（`mountLiveEntry`）在顶栏右侧（头像左侧）注入 36×36 圆钮 `#pluma-live-entry`；点击派发 `PANEL_TOGGLE_EVENT`，消费 `documentElement[data-pluma-panel-ready/open/update]` 同步显隐 / 激活态 / 新版本圆点；挂载期间置 `data-pluma-panel-inline-entry` → `content-panel` 隐藏自己的悬浮胶囊（卸载 / 关闭美化时属性移除 → 胶囊自动恢复），与「顶栏宿主存在 → 隐藏胶囊」等价。

## 二、复用首页 / 动态页 / 空间页 / 历史页规格（不是另起一套）

- **共享构建器**：`scopeTokensCss` / `buildRootVars` / `buildGridBreakpointVars`；页面表面与壁纸按 `buildPageRules()` 同一配方（`body::before` 固定渐变层 + `.live-room-app` color-mix 表面按 `--pluma-home-bg-alpha`）；隐藏 B站 直播间主题背景层（`#room-background-vm` / `.room-bg`）。
- **动态流复用**：`dynamic-css.ts` 的 `buildDynamicFeedRules(root = DP)` 参数化（默认仍 `#app`，动态首页 / 详情页零改动）；直播页以 `${SCOPE} .live-room-app .room-feed` 调用，复用整组动态卡规则（玻璃卡 / 标题 / 正文 / 话题 chip / opus 图片 / 引用块 / 视频卡 / 番剧卡 / 链接卡 / 操作栏）+ `buildDynamicMoreCardsRules`（内嵌卡）。
- **组件复用**：分段胶囊 tabs（搜索 / 动态 / 历史页同规格）、软强调胶囊按钮（关注 / 筛选 / 改版 tab）、白底深字徽标（首页直播卡）、圆角浮钮（空间 / 动态 / 历史页的 40×40 悬浮按钮 → 直播页 44×48 侧栏浮钮）、玻璃页脚（透明 + 内容居中 + 链接令牌化）、Shadow 顶栏的胶囊配方（顶栏就地改造）。
- **面板桥复用**：沿用 ADR 0061 的 `document` 事件 + `documentElement` 属性约定，只新增 `PANEL_INLINE_ENTRY_ATTR` 一个常量。

## 三、直播播放页组件重构（MIUIX OS4）

| 组件 | 做法 |
| --- | --- |
| 顶栏胶囊 `.link-navbar` | 外层 `.link-navbar-ctnr` 去白底阴影；`.link-navbar` fixed `top: 12px` / 居中 / `width: calc(100% - 24px)` / 高 52 / 圆角 float / `--pluma-home-card-bg` + **真实 `backdrop-filter`** + edge/glow；`.flex-block` / `.nav-items-ctnr` 压到 52 使左组与胶囊中心线对齐 |
| 顶栏 logo / 小电视 / 导航 | logo `::before`（100×26 横版图）B站 写死 `position:absolute; top:23px` → 改回 `position:static` 由 flex 垂直居中；`.entry_logo` 的 `position:relative; top:-5px` → `top:0`；`.tv-logo` 的 `position:relative; top:6px` → `top:0`；导航列表 `.dp-table` / `.dp-table-cell` 表格布局改 flex 垂直居中，`.nav-item` 32 高圆角 8 hover 软强调、文字 13/500 meta、`margin: 0`（间距 12 挂在 `<a>` 包裹层上）；「更多」`.showmore-link` 52 居中 + 令牌化；`#main-ctnr` padding-left 24 → 16；`.link-navbar` `min-width: 0`（压 B站 1100px） |
| 顶栏搜索 | `.search-block` 的 `top: 11px` → 0（胶囊内居中）；`.search-bar-ctnr` 钉 `display:block; width:100%; min-width:0`（原按输入框 20 字符撑到 234px 溢出胶囊）；`#nav-searchform` 浅灰底 + 灰边 + 8 圆角清掉；`.search-bar` 34 高 pill（页表面 + 发丝线 + focus 强调环 + margin 2px 0 居中）、padding `0 50px 0 12px`；输入框去边框/圆角、13px 标题色、flex 填满；清除图标 right 34 垂直居中；搜索钮 28 圆形 hover 软强调 |
| 顶栏右侧 / Pluma 入口 | 头像 2px 环；快捷项 52 高圆角 10 hover 软强调、文字 12/500 meta；「我要开播」品牌粉 → 强调填充胶囊（`!important` 压 B站 颜色）；`#pluma-live-entry` 36×36 圆钮（accent-soft 底 + sparkle，hover / 展开 → accent-fill 底白图标，新版本圆点，`[hidden]`） |
| 播放器整卡 / 房间标题条 | `.player-ctnr` 卡片圆角（ID + `!important` 压 B站 12px 皮肤规则）+ card-bg + edge/glow；`#head-info-vm` 白底（`.bg-bright-filter` + `!important`）→ card-bg（ID + `!important` 压回）+ 顶部圆角；标题 15/600 标题色；「未开播」→ 软强调胶囊；更多按钮 36×36 圆角 10 软强调（图标/文字颜色 `!important` 压回）；另一版标题条 `.live-profile`：主播名压回标题色（`!important`）、点赞数 meta、「关注 + G」按钮 → 强调填充胶囊 + 半透明白快捷键片 |
| 视频壳 / 礼物栏 | 只改外壳：`.fullscreen-container-paddingbox` / `.has-first-frame-bg` 清掉白色渐隐渐变、底圆角；`.player-section` 背景深色（不碰 `.live-player-ctnr` / `video` / 弹幕层 / 礼物特效）；`#gift-control-vm` card-bg + 底部圆角（ID + `!important`）；礼物项圆角 12 hover 软强调、名称 12/500 标题色、价格 11 meta、切换钮页表面圆角 12、选手评分文字标题色 |
| 右侧栏（玻璃卡） | `.aside-area` glass 卡（圆角 / card-bg / edge / glow）；`#rank-list-vm` / `#rank-list-ctnr-box` / `.chat-history-panel` / `#chat-history-list` / `#chat-control-panel-vm` / `.control-panel-ctnr` 全部透明（ID + `!important` 压 B站 `.bgStyle` / `.bg-bright-filter` 白底），并关闭输入面板的 `bg-bright-filter` blur |
| 房间观众条（两版） | 旧版（单条 `房间观众(N)`，31px）：胶囊软强调、左对齐；新版（`.new`：`房间观众 / 大航海` tabs + 前三名榜单，96px）：`.tab-list` 36px 左对齐分段胶囊（26 高 pill、gap 6；B站 skin 白字 / 居中 → meta `!important` + flex-start，active 软强调 + 强调文字 600）、`.tab-content` `height: 60px; min-height: 0`（压 B站 `min-height: 85px` 留下的 21px 空白）；前三名 `.top3` 100% 宽（border-box）+ 三列等宽 `.top3-item`（flex 1 / max 94 / overflow hidden）：头像 26 圆（2px 页表面环 + 发丝边）+ 软强调数字 chip（`.top3-rank-icon` 去 B站 粉色位图 `background-image: none !important`，`::before` 写 1/2/3）+ 昵称 12/500 meta 单行截断；大航海 tab `.guard-rank-cntr`：`.top3-cntr` `top: 10px; height: 50px` 三列等宽，昵称白字 → meta `!important` 单行截断，位图名次 `.rank` 改软强调数字 chip（`.rank-1/2/3::before`），榜单底透明 |
| 弹幕消息 | `.chat-item` 13px / 1.55 / meta；`.convention-msg` 系统提示 12px meta；`.user-name` 13/500 meta（`!important` 压 inline 粉丝团亮青）；`.danmaku-item-right` / `.open-menu` 13px 标题色（`!important`）；粉丝团「彩色气泡」`.has-bubble`：inline 浅蓝底 + 装饰位图 `border-image` → 软强调 10% 底 + 10 圆角 + 同色系发丝内描边（`border-image: none !important`）；普通行 hover 极浅 tint 圆角 8；进场卡 `.room-entry-card` 4% 浅底 12 圆角 + 标题 14/600 + 副标 12 meta；粉丝牌 / 荣耀等级 / 舰长徽章保持原图原色 |
| 弹幕输入面板 | 透明底（由 aside 承载）+ padding 8；`.chat-input-ctnr` 页表面 12 圆角 + 发丝线；textarea 13px 标题色 + 占位 meta；分隔线 `--pluma-line` |
| 「TA的动态」 | `.room-feed` 外层透明（去 B站 白底阴影）；`.new-tabs` 标题条 → 48 高玻璃胶囊 + 分段胶囊（B站 橙色文字 + 粉色下划线 → meta / 软强调 active，`span::after` 隐藏）；`.room-feed-content` margin-top 60；动态流整组复用 `buildDynamicFeedRules(FEED)` + `buildDynamicMoreCardsRules` |
| 主播信息卡 | `.room-detail-box` 透明；`.room-info-cntr` glass 卡（圆角 / edge / glow）；`.tabs-ctnr` 分段胶囊（`主播公告 / 主播荣誉 / 主播简介` 30 高圆角 8，active 软强调，隐藏粉色下划线）；空态提示 13 meta |
| 右侧悬浮栏 | `.side-bar-cntr` 透明；`.side-bar-btn` 44×48 圆角 float + card-bg + **真实 `backdrop-filter`** + edge/glow，hover 软强调；文字 inline 品牌色（实验室 `#0080c6`）→ meta `!important` |
| 页脚 | `.link-footer` 灰底 → 透明（`!important`）；`.footer-content` 与主栏同宽 1301 居中；链接 / 说明 meta 12px hover 强调色；分隔线 `--pluma-line` |

## 四、柔光玻璃口径（不多不少，宁缺毋滥）

- **页面级 `backdrop-filter` 只给 2 类浮在滚动内容之上的常驻 chrome**：① sticky 顶栏胶囊 `.link-navbar`；② 右侧悬浮浮钮 `.side-bar-btn`（各 webkit + 标准 2 条）。
- **所有静态表面不铺 blur**：播放器卡 / 房间标题条 / 礼物栏 / 侧栏玻璃卡 / 弹幕列表 / 输入面板 / 动态卡 / 主播信息卡只走 0.82 tint + 发丝边 + 柔光；B站 顶栏 hover 面板与搜索下拉在胶囊（已建 backdrop root）内 → 改用实色页表面 + 发丝边 + 柔光（不叠 blur）。
- `prefers-reduced-transparency` / 不支持 `backdrop-filter` 回退块：`--pluma-home-card-bg` 改实色页表面，并显式关闭顶栏胶囊与侧栏浮钮 blur。

## 五、交互 / 既有功能共存（零逻辑改动）

- 纯 CSS 注入 + 一个轻量 DOM 入口按钮：不改 B站 直播 Vue 组件结构、不注入脚本进页面上下文、不拦截请求；播放器内部节点（`.live-player-ctnr` / `video` / 弹幕层 / 礼物特效 / 全屏 / 画质切换）零触碰；房间切换 / 礼物 / 弹幕发送 / 表情 / 点赞 / 关注 / 搜索 / 导航 hover 面板 / 主播公告切换全部沿用 B站 逻辑。
- `hoverFx` 只给「TA的动态」动态卡 hover 抬升 + 悬浮阴影；`motion` 关 / `prefers-reduced-motion` 对顶栏导航 / 快捷项 / 搜索框 / 入口钮 / 礼物项 / 弹幕 tabs / 动态 tabs / 主播 tabs / 动态卡 / 侧栏浮钮 / 页脚链接统一 `transition-duration: 0s`。
- 面板总开关 / 5 个视觉参数沿用同一存储键；关闭美化 → `liveEntry.dispose()` 移除入口与 `data-pluma-panel-inline-entry` → 面板悬浮胶囊自动恢复（顶栏恢复 B站 原样）。

## 六、边界 / 不变量 / 体积

- 纯 MV3 / 无新权限、依赖、消息类型；默认关、严格 `=== true`、关闭零残留；所有规则挂在 `html[data-pluma-home-beautify='on']` 下；直播页规则以 `.live-room-app`（顶栏 / 侧栏 / 页脚等皮肤元素用稳定 ID）为作用域。
- 生成规则无 hex / rgb / hsl 字面量、无 `url(`、无 `:host` / `:root`。
- `!important` 白名单（直播页）：① 原顶栏容器去白底 / 阴影；② 皮肤白底与圆角：`#player-ctnr`（圆角）、`#head-info-vm`（底 + 顶圆角）、`#gift-control-vm`（底 + 底圆角）、`#rank-list-vm` / `#rank-list-ctnr-box` / `#chat-history-list` / `#chat-control-panel-vm` / `.control-panel-ctnr`（透明）、`.link-footer`（透明）——B站 皮肤类 `.bg-bright-filter` / `.bgStyle` 用高特异性类 + `!important` 写死白底，必须稳定 ID + `!important` 才能压回；③ 皮肤文字色：`.more-entry` / `.more-text`、`.anchor-username`、`#rank-list-vm.new .tab-item`（含 active）、`.top3-name`、`.guard-rank-cntr .uname a`、`.side-bar-btn .size-bar-text`（inline 品牌色）、`.chat-item .user-name`（inline 粉丝团颜色）、`.chat-item .danmaku-item-right` / `.open-menu`、`.not-yet-follow` / `.follow-info-prompt`（品牌粉）、`.startlive-btn`（品牌粉）；④ 粉丝团气泡 `.has-bubble` 的 inline 底色与 `border-image`；⑤ 榜单名次位图：`.top3-rank-icon` / `.guard-rank-cntr .rank` 的 inline `background-image`（`none !important` 换数字 chip）；⑥ 入口钮 `[hidden]`、`live-logo::before` 不涉及；⑦ motion 关 / `prefers-reduced-motion` 的 `transition-duration: 0s`。
- **体积预算修订**：`content-home.js` raw **423,811 B** / gzip **82,157 B** → 预算由 raw ≤ 420 KB / gzip ≤ 84 KB 修订为 **raw ≤ 430 KB / gzip ≤ 84 KB**（见 [ADR 0056](./0056-ui-kit-and-preact-in-page-ui.md) §四）。

## 七、验证

- 单测：新增 `tests/unit/content/home-beautify/live-css.test.ts`（21 测）、`live-entry.test.ts`（5 测）；`controller.test.ts` +4（`detectBeautifyPage` / page:live 注入与零残留 / 缺 `.live-room-app` 有界等待后 warn-once fail-closed / 根晚挂载自动注入并挂入口）；`entry-wiring.test.ts` +1（`content-panel` 认 `PANEL_INLINE_ENTRY_ATTR` 并观察该属性）；`panel-beautify-tab.test.ts` 提示文案更新；`tests/unit/content/home-beautify` 22 文件 **522 测**；home-beautify + panel 相关 68 文件 1371 测；`npx tsc --noEmit` 0 错。
- 真机 bsk（登录态 1395 视口浅色）：
  - `live.bilibili.com/1931165170`（新版房间观众条 + 主播资料版标题条 + 粉丝团气泡弹幕）：顶栏胶囊（logo / 小电视 / 导航对齐，搜索框 pill 181×34 居中，Pluma 圆钮，我要开播强调胶囊）；房间标题条（头像 + 主播名 + 点赞数 + 关注强调胶囊 + 更多 36×36）；`#head-info-vm` / `#gift-control-vm` glass 底；侧栏玻璃卡 + `房间观众(2) / 大航海(5)` 可见 + 前三名榜单 + 气泡弹幕（软强调底 10 圆角、昵称 meta、正文标题色、系统提示 meta）+ 输入 pill；`TA的动态` 胶囊标题条 + 玻璃动态卡；“主播公告”卡分段胶囊；右侧 44×48 浮钮；无横向滚动条（sw == cw 1395）；无 Pluma 控制台错误（B站 自有 `interactivePlay` 报错为页面既有）。
  - `live.bilibili.com/6`（旧版 31px 单条 `房间观众(47)` + 标题条 + 礼物栏）：三套皮肤白底均被压回玻璃底，侧栏结构正常，礼物栏 / 极简标题条 / 动态流玻璃卡正常；无横向滚动条。
  - `live.bilibili.com/972474`：标题条（发起者 / 未开播标签）、礼物栏、弹幕历史、右侧详情卡与悬浮栏一致。
- `node scripts/verify.mjs` 21/21 全绿。
- 体积：`content-home.js` raw **423,811 B** / gzip **82,157 B**（≤ 新预算 430 KB / 84 KB）；`content-panel.js` raw 266,946 B / gzip 88,579 B。

## 八、已知限制

- 深色主题未真机实测（令牌与浅色同源，单测覆盖生成结果）。
- 直播站自己的业务浮层（头像 hover 卡片、关注 / 电池 / 客户端 / 开播下拉面板、礼物面板「更多礼物 / 充值」弹层、「玩法 / 活动 / 引导卡」等）保留 B站 组件样式，未逐一重绘；只重绘常驻页面与已登记的顶栏胶囊 / 搜索框 / 导航 hover 面板容器。
- 顶栏宽度依赖 B站 原有「左组定宽 + 右组定宽 + 搜索弹性」布局：1395 视口下搜索框 306 宽（导航 13px / 间距 12 后左组 631）、1115 视口下 254 宽（B站 响应式自动收敛为 5 项导航 + 快捷项只留图标）；更窄窗口沿用 B站 响应式（未做移动端适配）。
- 直播间主题皮肤（活动徽章 / 礼物栏活动入口 / 房间背景图）按设计隐藏背景层、保留品牌图与品牌徽标（粉丝牌 / 荣耀等级 / 舰长 / 等级牌）。
- 极少数房间若存在第三套 `vm-header-info` 变体（活动专属按钮排列），只共享通用标题 / 标签 / 更多按钮规则，未逐一枚举。

## 九、真机复查补丁（2026-12-25 下午，用户反馈「顶部导航栏和房间观众有问题」）

用户截图（1395 视口）暴露两类问题，根因与修复：

1. **顶栏导航项 / 快捷项 / 搜索区规则全部未命中（双重 `.link-navbar` 前缀）**
   - `LIVE_NAV_ITEM_SELECTOR` / `LIVE_SHORTCUT_ITEM_SELECTOR` / `LIVE_HEADER_SEARCH_SELECTOR` 原本自带 `.link-navbar` 前缀，而 `live-css.ts` 又用 `HDR`（已含 `.link-navbar`）拼接 → 生成 `.link-navbar .link-navbar .nav-item` 永不匹配；单测只断言生成字符串，没发现。
   - 后果：导航项仍是 B站 64px 高 / 20px 间距 / 14px 字（文字中心比胶囊中心低 6px、溢出 52px 胶囊），快捷项没拿到 12px meta 标签与 hover 胶囊，搜索区没拿到 `padding: 0 8px`。
   - 修复：三个选择器去掉 `.link-navbar` 前缀（`selectors.ts`）；`live-css.ts` 全部改为 `${HDR} ${SELECTOR}`；单测新增回归断言 `expect(rules).not.toContain('.link-navbar .link-navbar')`。
2. **logo / 导航 / 「更多」垂直对齐与间距**
   - `.entry_logo` B站 `position: relative; top: -5px`（按 64 高算）→ `top: 0`；
   - `.nav-items-ctnr` 的 `.dp-table` / `.dp-table-cell` 是表格布局 + 64 行高 → 改 `display: flex; align-items: center; height: 52px`；
   - `.nav-item` 加 `margin: 0` 压掉 B站 20px，间距 12 挂在 `<a>` 包裹层（`a:last-child` 归零）；最初误把 `:last-child` 挂在 `.nav-item` 上——每个 `.nav-item` 都是 `<a>` 的唯一子节点，导致全部命中、间距全丢，真机发现后改挂包裹层；
   - 「更多」`.showmore-link`（是 `.flex-block` 的兄弟节点，不在 `.nav-items-ctnr` 内）补 `height: 52px; margin-left: 12px; display: inline-flex`，`.more-tab-animation` / `> a` 同高 52、`.more-label-text` 13/500 meta。
3. **顶栏窄视口溢出**
   - B站 给 `.link-navbar` 写了 `min-width: 1100px`，`calc(100% - 24px)` 被抬到 1100 → 视口 < 1124 时胶囊两侧溢出（实测 908 视口下 x = −96）。补 `min-width: 0`。
   - 修复后 1395 视口：左组 631（logo 100 + 首页 41 + 导航 395 + 更多 40 + padding）、搜索 306（在 Shadow 顶栏 260–420 规格内）、右组 434；1115 视口：B站 响应式收敛为 5 项导航 + 快捷项只留图标，搜索 254，胶囊 1091 宽不溢出。
4. **房间观众（`.rank-list-section.new`）tabs 居中 + 榜单空白 + 大航海 tab 不可读**
   - `.tab-list` B站 `justify-content: center` → `flex-start`；tab 行高 31 → 36、pill 22 → 26；
   - `.tab-content` 被 B站 `min-height: 85px` 撑住（比榜单内容高 21px）→ `height: 60px; min-height: 0`（36 + 60 = 96 = `.rank-list-ctnr` inline 高度，不破坏切 tab 的高度动画）；
   - 前三名：`.top3` 原本按内容收缩（257 宽）且 `width: 100%` 时 padding 溢出 10px → `width: 100%; box-sizing: border-box; padding: 0 10px`；`.top3-item` 三列等宽（flex 1 / max 94 / overflow hidden）+ 头像 26 圆 + 2px 页表面环 + 昵称 12/500 meta 单行截断；B站 粉色「榜1/2/3」位图（`<i>` inline `background-image`）→ 软强调数字 chip（`background-image: none !important` + `:nth-child(n)::before { content: '1'|'2'|'3' }`）；
   - 大航海 tab（`.guard-rank-cntr`）：B站 皮肤给 `.uname a` 写白字（浅玻璃卡上不可见）、名次是空 div 的背景位图 → 昵称 meta `!important` 单行截断、`.rank` 改软强调数字 chip（`.rank-1/2/3::before`）、`.top3-cntr` `top: 10px; height: 50px` 三列等宽，避免原 60 高在 96 盒内被裁掉底部。
5. **旧版房间观众条（`:not(.new)`）** 单胶囊补 `justify-content: flex-start`，与新版左对齐一致。

**复验（真机 bsk 1395 / 1115 浅色）**：1395 下 logo / 首页 / 导航 / 更多 / 搜索 / 快捷项同一中心线（导航项 y 22..54、label 32..45，中心 38.5；logo y 12..64）；房间观众两 tab 均左对齐、前三名三列等宽不重叠、无 21px 空白；`live.bilibili.com/6` 旧版单胶囊左对齐；1115 视口胶囊 1091 宽不溢出、无横向滚动条（sw == cw 1128 系 B站 弹幕层既有溢出）；无 Pluma 控制台错误。`tests/unit/content/home-beautify` 22 文件 **522 测**、`tsc --noEmit` 0 错、`node scripts/verify.mjs` 21/21。
