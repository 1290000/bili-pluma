# ADR 0059：美化扩展到视频详情页（播放页）（复用首页规格 / MIUIX OS4 组件重构 / 既有功能零影响）

- 日期：2026-12-24
- 状态：**已采纳**（用户 2026-12-24 要求：按首页美化规格美化视频详情页（视频播放页），不得小修小补而是复用首页组件或参照组件展示页 / MIUIX OS4 重构各组件各元素；注意柔光玻璃「不多不少，宁缺毋滥」；并确保视频环境光、树状楼中楼、IP 属地显示等功能正常生效）；**2026-12-26 修订**：评论区图片查看器（PhotoSwipe）打开时，顶栏与页内角标宿主临时降到查看器 z-index − 1，被查看器暗幕压暗且不可点击，关闭后恢复（`src/content/viewer-occlusion.ts`）
- 相关：[ADR 0031](./0031-page-level-visual-cleanup-boundary.md)（`content-home` 边界：不碰播放器内部）、[ADR 0052](./0052-home-beautify-integration.md)（接入与存储键）、[ADR 0055](./0055-home-beautify-v3.md)（v3 规格）、[ADR 0056](./0056-ui-kit-and-preact-in-page-ui.md)（令牌桥 / 体积预算）、[ADR 0057](./0057-home-beautify-v3-1-polish.md)（v3.1 打磨）、[ADR 0058](./0058-search-page-beautify.md)（搜索页先例）
- 影响面：`src/content/home-beautify/{video-css,controller,selectors}.ts`、`entrypoints/content-home.content.ts`、`src/content/panel/preact/BeautifyTab.tsx`、`src/design/tokens.css`、
  `tests/unit/content/home-beautify/{video-css.test.ts,controller.test.ts}`、`tests/unit/content/panel-beautify-tab.test.ts`、`docs/decisions/0056-*.md`、`docs/02-ui-spec.md`、`docs/README.md`、`CHANGELOG.md`

---

## 一、范围与入口

- **作用页**：`www.bilibili.com/video/*`（`detectPage()` 原本就返回 `'video'`，但只跑广告清理）。本轮在该分支**同时**挂载美化控制器（`page: 'video'`）——广告清理 / 首页净化逻辑不变：`ensureAdStyle` / `applyAdClean` / `installAdObserver` 仍先执行，`content-home` 入口的 `matches` 不新增项。
- **控制器**：`BeautifyPage = 'home' | 'search' | 'video'`；锚点 `.bili-header` + `#mirror-vdcon`（缺任一 abort + warn once）；视频页不挂 resultbar；不预填搜索框；`storage.onChanged` 与首页共用（开 → 重写 style；关 → revoke 零残留）。
- **面板**：美化 Tab hint `在 B站首页与搜索结果页生效 → 在 B站首页、搜索结果页与视频播放页生效`；存储键 `pluma:home-beautify-*` 不变。
- **顶栏**：视频页原 header 是 `.bili-header--mini.bili-header--fixed`（结构同搜索页 mini header），直接复用 Shadow `createTopbar` + `TopbarApp`（logo / 导航 / 分区浮层 / 搜索 / 五入口 / 创作中心 / 投稿 / 头像 / hover 浮层 / 搜索联想）；`readTopbarData` 在视频页 mini header 上可读到真实导航 / 入口 / 头像；搜索代理沿用 `.center-search-container input` + `.search-panel`。

## 二、复用首页 / 搜索页规格（不是另起一套）

- **共享构建器**：`buildRootVars` / `buildGridBreakpointVars` / `buildPageRules`（壁纸 `body::before` 固定层 + `#app` color-mix + `padding-top:76px`）。
- **令牌**：颜色只走 `--pluma-home-*`（`card-bg` / `card-edge` / `elevation-glow` / `card-title` / `card-meta` / `accent-fill` / `accent-fill-text` / `accent-soft` / `accent-soft-text` / `badge-bg` / `badge-text` / `cover-radius` / `hover-lift` / `hover-shadow`）；新增 `--pluma-home-accent-fill-rgb`（浅 `52, 130, 255` / 深 `39, 122, 247`），供评论区 shadow 组件 `rgba(var(--brand_blue_rgb), .5)` 复用。
- **卡片语言**：0.82 白玻璃 tint + 发丝白边 + 柔光阴影 + `--pluma-home-card-radius`（用户设置）+ 封面圆角 `max(0, card − 4)` + 固定两行标题 + 12px meta 元数据 + 强调色软底 / 填充 / 文字三件套（与搜索页一致）。
- **顶栏 / 悬浮胶囊**：`createTopbar`（含 `zoom` 反向补偿）原样复用；面板胶囊保持用户默认 `{32,74}`。

## 三、视频页布局与组件重构（MIUIX OS4）

| 组件 | 做法 |
| --- | --- |
| 页面布局 | 隐藏原 `#biliMainHeader` / `.bili-header`；`body` 的 inline 灰底 `background-color: var(--bg3)` 用 `!important` 清透明（否则盖住 `body::before` 壁纸）；`#mirror-vdcon` 全宽（`padding: 0 var(--pluma-home-gutter)`、`gap: 24px`、`box-sizing: border-box`）；左栏 `flex: 1 1 auto; width: auto; min-width: 0`（压过 B站 inline `<style>` 的 `.left-container{width:798px}`），右栏固定 350、`margin-left: 0` |
| 播放器外壳 | 只动 `#playerWrap` 外壳：`width: 100%; height: auto; aspect-ratio: 16 / 9` + 卡片圆角 + `overflow: hidden` + 柔光阴影；`#bilibili-player` 宽高 100% 跟随（B站 播放器自身按容器尺寸重排）。**不选择任何 `.bpx-player-*` / `video` 节点**（ADR 0031 硬约束）；真机验证 822×462（16:9）、视频播放 / 弹幕 / 画质正常 |
| 标题 / 元信息 | `h1.video-title` 22 / 600 / 1.4 标题色；元信息行 flex + `gap: 6px 16px`、meta 色 13px、图标 16px；链接继承 meta |
| 工具栏 | 点赞 / 投币 / 收藏 / 分享 + 举报 / 记笔记 / 更多 → 玻璃胶囊 chip（36 高 / pill / card-bg + edge / 图标 20）；hover / `.on` 软强调底 + 强调文字；右侧直接子项（不含下拉 `.dropdown-item`）；「更多」下拉（用手机看 / 稍后再看）→ 玻璃浮层（圆角 16 + 浮层阴影） |
| 简介 + 标签 | `#v_desc` 玻璃卡（padding 14/16）；正文 14 / 1.65 标题色；`@提及` 强调色；`展开更多` 强调色 13/500；标签行 → 玻璃 chip（28 高 / pill / card-bg + edge），BGM 标签软强调底 + 强调文字、图标 `fill: currentColor` |
| 创作团队（合作视频） | `.up-panel-container` 玻璃卡（padding 10/12/4）；标题行去灰底、15/600、人数 meta 12、折叠箭头 24×24 紧跟人数（不贴右，避免被右上 Pluma 胶囊盖住）；成员卡 4 列 `width:25% + min-width:0`；头像 40 带发丝环、关注加号 18 强调填充 + 页表面描边；名字 12/500 标题色（B站 inline `#FB7299` 用 `!important` 压回）+ 省略号；角色 meta 11 |
| 单 UP 信息卡 | `.up-info-container` 玻璃卡（padding 12，保持原 104 高）；头像原尺寸；`.up-name` 15/600 标题色（inline 粉色 `!important`）；`发消息` meta 12；签名 meta 12/1.45；`充电` 软强调胶囊（隐藏 B站 粉色图标图）；`关注` 强调填充胶囊（32 高 / pill / 600），已关注态（非 `.not-follow`）软强调底 + 强调文字 |
| 视频选集 / 合集 | `.video-pod` 玻璃卡；标题 15/600；`订阅合集` 软强调胶囊（28 高）；`video-pod__body` 负 margin 贴卡片边 + 细滚动条；条目 `.simple-base-item` 10 圆角 hover 软强调、标题 13/1.45、active 强调文字 500 + 播放图标；时长 meta 12 tabular-nums；多 P 分页按钮 `.page` 玻璃小按钮 + active 强调填充 |
| 弹幕列表 | 只选 `.danmaku-box`（右侧栏辅助 docker，位于 `#bilibili-player` 之外）：`.danmaku-wrap` 玻璃卡；折叠头透明 44 高、标题 15/600、图标 meta；展开体透明；行 `.dm-info-row` hover 软强调；时间 / 发送时间 meta tabular-nums、弹幕内容标题色；`overseas-hidden` / `outslide-player` / `.danmaku-wrap.hidden` 不留 12px 空隙 |
| 接下来播放 | 标题 16/600；自动连播开关 34×20（off 发丝灰、`.on` 强调填充、滑块 16 页表面 + 阴影，left 16）；推荐卡 `.video-page-card-small` 玻璃卡（padding 6 / 10 间距 / hover 抬升）+ 缩略图 141×80 封面圆角 + 11/600 时长 pill 18 高 + 标题 14/500 固定两行 `height:2.7em` + UP 主 / 播放信息 meta 12；`展开` 玻璃 pill（40 高 / 强调文字） |
| 评论区 | `#commentapp` 玻璃卡（padding 16/20/4）+ 在宿主上重映射 B站 shadow 组件消费的 CSS 变量：`--text1/2/3/4`、`--bg1/2/3`、`--bg1_float`、`--brand_blue*`、`--brand_pink*`、`--graph_bg_*`、`--line_*`、`--text_link`、`--Ga1`、`--Or1/5`、`--bili-comments-font-size-*`、`--bili-comment-picutres-border-radius: 12px`。零 JS 注入、零结构改动 |
| 右下角悬浮栏 | `.fixed-sidenav-storage` 右 16 / 下 24 / gap 8；3 个 40×40 按钮复用首页右侧三按钮玻璃规格（card-bg + `--pluma-home-glass-filter` + edge + glow、圆角 16、图标 16、9px 标签），hover / `.on` 软强调 |

## 四、柔光玻璃口径（不多不少，宁缺毋滥）

- **页面级 `backdrop-filter` 只给右下角 3 个悬浮按钮**（`.fixed-sidenav-storage-item`，与首页右侧三按钮同规格，webkit + 标准共 2 条）；`prefers-reduced-transparency` / 不支持 blur 回退块显式 `backdrop-filter: none`。
- **所有静态内容表面不铺 blur**：播放器外壳、工具栏 chip、简介卡、标签、创作团队、单 UP 卡、视频选集、弹幕列表、推荐卡、展开按钮、评论区卡一律 0.82 tint + 发丝边 + 柔光（滚动零重算）。
- Shadow 内顶栏 / 弹层 / 搜索联想 / hover 浮层的真玻璃在 `topbar-css.ts`，不在此文件。

## 五、既有功能共存（零逻辑改动）

- **视频环境光**：只改了页面背景（`body` 透明 + `body::before` 壁纸 z-index -1 + `#app` 按 bgAlpha 透出）；环境光宿主 `#pluma-ambilight-host`（body 首子节点、z-index 0）仍在 `#app` 之上、`#app` 内容之下正常渲染；真机截图可见视频四周辉光，宿主高度随文档增长（ResizeObserver 不受影响）。
- **树状楼中楼 / IP 属地**：只在 `#commentapp` 上设置继承 CSS 变量与卡片容器样式，不改 shadow 结构、不注入脚本、不隐藏任何 `.pluma-comment-*` 节点；真机确认 `[data-pluma-comment-tree]` 宿主、树线 SVG、`.pluma-comment-ip` 文本、嵌套回复均正常渲染（单页抽到 10 个树宿主 / 30 条属地）。
- **播放 / 弹幕**：不选 `#bilibili-player` 内部节点；`#playerWrap` 16:9 重排后真机确认视频播放中（`paused=false`、3840×2160 流）、弹幕滚动、播放器菜单正常。
- **搜索联想 / hover 浮层 / 面板胶囊**：与首页 / 搜索页共用同一套代码，无分叉。
- **广告清理**：视频页原有 `applyAdClean` / `installAdObserver` 保留在美化之前执行；左栏 `.ad-report` 仍被清理。

## 六、边界 / 不变量 / 体积

- 纯 MV3 / 无新权限、依赖、消息类型；默认关、严格 `=== true`、关闭零残留；所有规则挂在 `html[data-pluma-home-beautify='on']` 下。
- 生成规则无 hex / rgb / hsl 字面量、无 `url(`、无 `:host` / `:root`；不选择 `.bpx-player-*` / `video`。
- `!important` 白名单（视频页）：① 隐藏原 header `display: none`；② `body` 透明（压 inline 灰底）；③ 成员名 / UP 名 inline 粉色 → 标题色（base + hover）；④ motion 关 / `prefers-reduced-motion` 的 `transition-duration: 0s`。
- **体积预算修订**：`content-home.js` raw **270,022 B** / gzip **63,404 B** → 预算由 raw ≤ 250 KB / gzip ≤ 62 KB 修订为 **raw ≤ 280 KB / gzip ≤ 66 KB**（见 [ADR 0056](./0056-ui-kit-and-preact-in-page-ui.md) §四）。

## 七、验证

- 单测：新增 `tests/unit/content/home-beautify/video-css.test.ts`（18 测）；`controller.test.ts` +3（page:video 注入 / 缺 `#mirror-vdcon` abort / revoke 零残留）；`tests/unit/content/home-beautify` 16 文件 **405 测**；含面板 / 入口相关共 19 文件 454 测；`npx tsc --noEmit` 0 错。
- 真机 bsk（登录态 1260 视口，浅色）：
  - 合作视频 `BV1jt421t7XH`（创作团队 5 人）：标题 22/600、工具栏胶囊、简介卡、标签 chip、创作团队 4 列（名字省略号、折叠箭头可见）、弹幕列表展开、推荐卡玻璃 + 时长 pill + 固定两行标题、评论区玻璃卡 + 变量重映射（输入框软强调、禁用发布按钮 `rgba(52,130,255,.5)`）；
  - 单 UP + 合集视频 `BV1uu4y1s7TB`（单 UP 卡 + 视频选集 1/19）：充电软强调 / 关注填充胶囊、选集玻璃卡 + active 条目强调 + 可滚动列表、播放中视频 16:9 自适应、环境光辉光可见、10 个评论树宿主 / 30 条 IP 属地正常、右下角 3 按钮玻璃；
  - hover 推荐卡：`translateY(-2px)` + hover 阴影；「更多」下拉玻璃浮层。
- `node scripts/verify.mjs` 21/21 全绿。
- 体积：`content-home.js` raw **270,022 B** / gzip **63,404 B**（≤ 新预算 280 KB / 66 KB）。

## 八、已知限制

- 评论区在 B站 `bili-comments` 的多层 open shadow 内：页面 CSS 只能通过继承变量 + 宿主卡片改配色 / 字号 / 图片圆角，无法改内部布局；等级牌（LV6 等）为图片、部分硬编码白底（如输入框下拉 / 图片上传阴影）未覆盖；评论树 / IP 属地相关节点完全未触碰。
- 播放器内部（`.bpx-player-*`：控件 / 菜单 / 结束推荐浮层）按 ADR 0031 不触碰，仍为 B站 原样式；**例外**见 §九（弹幕发送栏）。
- 右侧栏弹幕列表只做了容器 / 折叠头 / 列表体 / 行配色，列表表头（`.bpx-player-dm-function`）仍用 B站 原 12px 灰色；为遵守「不选 `.bpx-player-*`」未覆盖。
- 未覆盖模块：视频笔记侧栏、互动视频节点、AI 小助手、B站 自动小窗播放器（`.mini-player-window` 浮层本体）——均属播放器 / 独立业务浮层，保持原样。
- 深色主题未真机实测（令牌与浅色同源，单测覆盖生成结果）。

## 九、2026-12-27 修订：弹幕发送栏材质（唯一 `.bpx-player-*` 例外）

- 用户反馈播放器底部弹幕发送栏「看着和其他地方的材质不一样，很突兀」：B站 给它纯白不透明底 + 直角 + `#f1f2f3` 方圆输入框 + 亮蓝方形发送钮。
- 新增 `buildVideoSendingBarRules()`：仅改**材质与圆角**，不碰视频 / 弹幕层 / 控制条：
  - `.bpx-player-sending-bar` → 74% 半透明白玻璃（`color-mix(in srgb, var(--pluma-home-card-bg) 74%, transparent)`）+ `backdrop-filter: var(--pluma-home-glass-filter)` + 顶部发丝分隔线；在线人数 / 弹幕礼仪 / 输入文字令牌化；
  - `.bpx-player-video-inputbar` → 82% 半透页表面全圆角 pill + 发丝描边 + focus 强调环；
  - `.bpx-player-dm-btn-send` / `.bui-area` → 强调色胶囊「发送」（`border-radius: var(--pluma-radius-pill)`、12px/600）；
  - 弹幕开关 / 设置图标 hover 软强调圆底；
  - 回退：`prefers-reduced-transparency: reduce` 或不支持 `backdrop-filter` 时发送栏退回实色页表面并关闭 blur（`buildVideoFallbackRules`）。
- 守卫更新：`video-css.test.ts` 的 `.bpx-player-*` 断言从「一律禁止」改为**白名单**（只允许发送栏相关 10 个选择器）；`!important` 白名单与柔光玻璃克制断言同步补充（发送栏是固定条，允许 blur）。
- 真机（BV1jt421t7XH，2026-12-27 复测）：发送栏 `color(srgb 1 1 1 / 0.607)` + `backdrop-filter: blur(20px) saturate(1.8)`、输入框 `color(srgb 1 1 1 / 0.82)` + `border-radius: 999px`、发送钮 `rgb(52,130,255)` 胶囊；首版仅 0.82 白底无 blur，在浅色壁纸上与纯白无异（用户质疑「真的应用上白玻璃了吗」），改为 74% + blur 后透出画面色彩。
- **全屏例外（2026-12-27 晚）**：用户反馈视频全屏 / 网页全屏后发送栏白玻璃在黑色控制栏上形成显眼白色遮罩、影响沉浸感，要求全屏后恢复未美化前的样式。修复：`buildVideoSendingBarRules()` 与回退规则的选择器前缀改为 `#playerWrap .bpx-player-container:not([data-screen="web"]):not([data-screen="full"])`（网页全屏 `data-screen="web"`、原生全屏 `"full"`）→ 全屏时整段美化规则不匹配，B站 原样式自然生效（实测网页全屏：发送栏透明底 / 无 blur / 输入框 `rgba(255,255,255,0.3)` 圆角 8 / 发送钮 `rgb(0,174,236)` 方角；退出全屏恢复白玻璃）。`video-css.test.ts` 白名单加入 `.bpx-player-container`，发送栏测试改为新前缀并加「不存在不带 :not 限定的发送栏规则」反向断言。
