# ADR 0079：直播间控制、净化与榜单弹窗重绘（2026-12-27）

- 日期：2026-12-27
- 状态：**已采纳**（用户 2026-12-26 要求新增直播间自动最高画质与 F / D / ↑↓ 快捷键并接入扩展面板；2026-12-26 要求修复直播间「房间观众 / 大航海」榜单与弹幕重叠并按 MIUIX OS4 重设计；2026-12-27 要求净化覆盖直播间横幅并新增默认关闭的「保留」选项；2026-12-27 要求环境光开关在所有页面可开关、直播播放页适配环境光，并删除两个「保留」选项描述里的尾部说明）
- 相关：[ADR 0031](./0031-page-level-visual-cleanup-boundary.md)（净化边界）、[ADR 0049](./0049-comment-ip-location-from-component.md) / [ADR 0050](./0050-threaded-comment-tree.md)（显示属性镜像桥）、[ADR 0065](./0065-live-page-beautify.md)（直播播放页美化）、[ADR 0078](./0078-default-settings-adjustment.md)（默认设置）
- 影响面：`src/content/live/{live-constants,live-controls,live-clean}.ts`、`src/content/ambilight/{controller,host}.ts`、`entrypoints/{content-live,main-hook-live,content-panel}.content.ts`、`src/platform/storage/ui-prefs-store.ts`、`src/content/site-clean/{clean-options,body-classes}.ts`、`src/content/panel/{panel,tabs}.ts`、`src/content/home-beautify/{live-css,live-rank-shadow,controller}.ts`、对应单测与文档

---

## 一、直播间控制（MAIN 世界）

### 为什么在 MAIN world

B站 直播播放器实例挂在页面 `window.livePlayer` 上（ISOLATED world 看不到），切画质 / 全屏 / 弹幕 / 音量都得调它的 API：

| 动作 | API |
| --- | --- |
| 切画质 | `switchQualityAsync(qn)`（返回 `{code:0}`；失败重试，旧版回退 `switchQuality(qn)`） |
| 全屏 / 退出全屏 | `setFullscreenStatus(2)` / `setFullscreenStatus(0)`（1 = 网页全屏） |
| 开关弹幕 | `updateDMSetting({ display })`（`setDanmaku` 在 3.11.13 里是空函数） |
| 音量 | `volume(0..100)`（内部除以 100；`getPlayerInfo().volume.value` 同单位） |

新增 `entrypoints/main-hook-live.content.ts`（`matches: ['*://live.bilibili.com/*']`、`world: 'MAIN'`、`runAt: 'document_start'`）只调用 `installLiveControls()`；不改取流 / 不碰 DNR。

### 开关镜像（不走 postMessage）

ISOLATED 侧 `entrypoints/content-live.content.ts` 把两个偏好镜像成 `documentElement[data-pluma-live-auto-quality]` / `[data-pluma-live-shortcuts]`（先同步置 `'0'`，异步读 `readLiveBootPrefs()` 后更新，`storage.onChanged` 实时同步）；MAIN 侧 `installLiveControls()` 观察这两个属性。与评论 IP 属地 / 树状楼中楼同一种桥。

### 自动最高画质（默认关）

- 存储键 `pluma:live-auto-quality-enabled`，`=== true` 语义；面板「显示」Tab「直播间」组开关；
- 只在直播房间路径生效（`/<数字>`、`/blanc/<数字>`、`/h5/<数字>`）；
- 等 `window.livePlayer.getPlayerInfo()` 的 `playingStatus === true` 且有 `qualityCandidates` 后，取 `qn` 数值最大且 > 0 的一档（排除 `-1` 自动）；
- 调用 `switchQualityAsync(highest)`；失败 / 未就绪按 400ms × 50 次（20s）有界重试，成功后停止；
- 每进入一个房间只切一次（用户之后手动切低画质不抢回）；切换房间 / 关闭再打开开关重置已应用标记；无常驻定时器。

### 快捷键（默认开，对齐视频详情页键位）

- 存储键 `pluma:live-shortcuts-enabled`，`!== false` 语义；面板同一组开关；
- 仅直播房间路径生效；`window` 捕获阶段监听 `keydown`：
  - `F`：全屏 / 取消全屏（当前有 `document.fullscreenElement` 或 `playerStatus === 2` 则退出，否则进浏览器全屏）；
  - `D`：开关弹幕（读 `getPlayerInfo().danmaku.display` 取反）；
  - `↑` / `↓`：音量 ±10（0–100 钳制；静音时先 `mute(false)` 再调 `volume`，并调 `player.toast('音量 N%')` 反馈）；
- 输入框 / 可编辑区 / `role="textbox"` / 扩展面板与顶栏内不触发；带 Ctrl / Meta / Alt / 组合输入不触发；F / D 长按（`repeat`）不连发，↑↓ 允许长按连续调节；
- 触发后 `preventDefault + stopPropagation`，避免与播放器自身快捷键双重响应。

### 真机验证（2026-12-27）

- `D`：弹幕 `true → false → true`，`defaultPrevented: true`；
- `↑↓`：音量 `100 → 100（钳制）→ 90`，静音被解除；
- 自动最高画质：房间候选 `[10000, 400, 250, -1]`，属性置 `'1'` 后画质 `400 → 10000`；
- 面板「显示」Tab 显示「直播间」组两开关（默认关 / 开），点击后 `data-pluma-live-auto-quality` `0↔1`、`data-pluma-live-shortcuts` `1↔0↔1` 实时镜像；
- 真实按键 `F`（隐藏动态区后通过严格观察）：`playerStatus 0 → 2 → 0`。说明：无头自动化环境本身拒绝 `requestFullscreen()`（静态测试页同样返回 `TypeError: not granted`），所以浏览器级全屏画面无法在自动化里截到，已验证的是按键 → 播放器 API 调用链与状态回切。

## 二、直播间横幅净化 + 「保留直播间横幅」

- 目标：播放器下方的活动横幅轮播 `#sections-vm .left-container > .flip-view`（实测整页仅 1 个 `.flip-view`，隐藏后「TA的动态」自动上移补位）；
- 复用全站 body 类机制（`applyBodyClasses`）：新增 `BODY_CLASS.preserveLiveBanner = 'pluma-clean-preserve-live-banner'` 与选项 `adPreserveLiveBanner`（默认 `false` = 随「删除广告」隐藏；反向语义，`CLEAN_OPTION_META` 标签「保留直播间横幅」，面板「净化」Tab 一级展示且随总开关置灰）；
- `content-live` 启动时 `readLiveBootPrefs()` 一次 `storage.get` 取回直播两开关 + 净化原始值（`CLEAN_OPTIONS_KEY`），`normalizeCleanPreferences(raw).options` → `applyBodyClasses`（body 未解析时等一次，同 `content-home` 的 `applyBodyClassesWhenReady`）；`storage.onChanged` 监听净化键实时重挂；
- `LIVE_CLEAN_CSS` 增加规则：
  - `body.pluma-clean-mode-hide:not(.pluma-clean-preserve-live-banner) .left-container > .flip-view { display: none !important; }`
  - `body.pluma-clean-mode-debug:not(.pluma-clean-preserve-live-banner) .left-container > .flip-view { outline: 2px solid red !important; }`（调试模式不隐藏、只标红框）
- 真机验证（极客湾直播间 544843，默认设置）：`body` 带 `pluma-clean-mode-hide`，`.flip-view` 为 `display:none`，「TA的动态」从 885 上移到 769；在面板「净化」打开「保留直播间横幅」→ body 增加 `pluma-clean-preserve-live-banner`、横幅恢复（100px 高）；关回 → 再次隐藏。

## 三、榜单弹窗与弹幕重叠修复 + MIUIX OS4 重绘

### 根因与修复

- 展开态 `#rank-list-ctnr-box` 高 438px 覆盖在聊天区上，但 `.rank-list-section` 是 `z-index: 0`（低于 `.chat-history-panel` 的 `z-index: 9`），且美化把 box 背景清成了 `transparent` → 榜单与弹幕互相叠字；
- 修复：`#rank-list-vm:has(.list-cntr[style*="z-index: 1"], .guard-rank-cntr.open)` 提到 `z-index: 11`；`#rank-list-ctnr-box` 同条件改 `background: var(--pluma-home-page-surface)` + 底部圆角 + 柔光阴影；收起时保持透明；
- 两个 tab 的展开判据不同（实测）：房间观众是 `.list-cntr` 内联 `opacity: 1; z-index: 1;`（收起 `opacity: 0; z-index: -1;`）；大航海是 `.guard-rank-cntr` 加 `.open` 类（收起无该类）。

### 重绘（组件展示页 / MIUIX OS4 口径）

- 二级 tab（在线榜 / 日榜 / 周榜 / 月榜；周榜 / 月榜 / 陪伴榜）→ 分段胶囊：去 B站 粉色高亮底与固定宽度（`width: auto` + 文字 `width: auto` + `flex: 0 0 auto`），选中软强调底 + 强调色 600；
- 名次 → 软强调数字 chip：去皇冠位图（`background-image: none`），1/2/3 软强调底 + 强调色粗体（`::before` 补数字），4+ 透明 meta；分数右对齐等宽数字；
- 头像 30px 圆 + 白环（`box-shadow: 0 0 0 2px page-surface, card-edge`），隐藏大航海装饰框 `.guard-frame` / `.guard-border`；昵称标题色 13/500；列表行 46px 圆角 12 + 软 hover；底部「我的贡献」与「主播等你来上船」改浅底圆角条，上船按钮改强调胶囊；列表区 MIUIX 细滚动条；
- 大航海条目是 `webcomponent-userinfo` 自定义元素（open shadow root，内部结构与皮肤样式在 shadow 里）：新增 `live-rank-shadow.ts`，观察 `documentElement` 子树新增（不绑定会被 B站 重渲染替换的 `#rank-list-vm`），向每个条目的 shadow root 追加 `<style id="pluma-live-rank-shadow">`（`LIVE_GUARD_SHADOW_CSS`），并对前三名 `.rank.top3-ranknum` 写 `data-pluma-rank`（B站 前三名名次元素无文本，CSS `::before` 用 `attr(data-pluma-rank)` 画数字）；条目内容晚于宿主渲染时由 shadow 观察器补写；`dispose()` 断开观察器并移除全部注入样式；
- `controller.ts` 在直播页注入 / 锚点校验时挂上 `installLiveRankShadow`，`clearInjected()` 释放（关闭美化零残留）。

### 真机验证

- 房间观众展开：section `z-index: 11`、box 背景 `rgb(255,255,255)`（页表面）、底部圆角 18px、阴影生效；截图确认 4 个二级 tab 为分段胶囊、名次为数字 chip、头像白环、无弹幕重叠；收起后 `z-index: 0` / 透明；
- 大航海展开：`.guard-rank-cntr.open` 触发同样提升；4 个 `webcomponent-userinfo` 均注入 `pluma-live-rank-shadow` 样式，前三名 `data-pluma-rank` = 1/2/3；截图确认分段胶囊、上周 TOP1 浅底条、名次数字 chip 与强调色「立即上船」；
- 面板开关与快捷键 / 自动画质真机结果见 §一、§二。

## 四、限制

- 自动画质与快捷键依赖页面 `window.livePlayer`；若 B站 改版移除该对象或改名，功能静默不生效（不报错、不影响播放）；
- 浏览器级全屏在无头自动化环境无法实测画面（环境拒绝 `requestFullscreen`），仅验证按键 → `setFullscreenStatus` → 状态回切链路；
- 大航海条目样式注入依赖 open shadow root；若 B站 改为 closed shadow 将无法注入（列表保持原站样式，不报错）；
- 深色主题未真机复测（沿用同一套令牌）。

## 五、2026-12-27 追加：环境光全页面开关、直播播放页环境光、保留选项文案

### 1. 保留选项文案精简

- `CLEAN_OPTION_META` 中「保留动态页推广卡」hint 改为 `开启后保留动态首页右侧栏推广卡`，「保留直播间横幅」hint 改为 `开启后保留直播间播放器下方的活动横幅`（删去「；关闭且「删除广告」开启时一并隐藏」）。

### 2. 视频环境光开关全页面可切

- 删除 `displayTab` 的 `ambilightDisabled` 字段与 `panel.ts` 的 `ambilightDisabled: model?.pageKind !== 'play'`；总开关在所有页面均可点击，扩散算法仅在总开关关闭时置灰。切换写 `storage.local`，播放页 / 直播页由各自控制器的 `storage.onChanged` 即时应用。

### 3. 直播播放页环境光

- `entrypoints/content-live.content.ts` 挂载 `AmbilightController(tokensCss)`，`ctx.signal` abort 时 `destroy()`；`storage.onChanged` 转发 `ambilight.onStorageChanged(changes, area)`（必须在其它分支提前 return 之前）。
- `controller.ts`：
  - 判页 `isAmbilightSupportedUrl()` = `parsePlayPage()` 或 `isLiveRoomUrl()`（`live.bilibili.com` + `isLiveRoomPath()`，路径正则仍在 `live-constants.ts` 一处）；支持注入 `urlProvider` 便于单测；
  - 视频发现新增 `#live-player video` / `.live-player-mounter video` / `.player-section video`（排在通用 `video` 之前）；容器发现新增 `#live-player` / `.live-player-mounter` / `.player-section`；
  - 直播全屏判据：网页全屏 `body.player-full-win`（B站 live-room 实测：`setFullscreenStatus(1)` 后 body 加 `player-full-win over-hidden`）、窗口全屏 `body.fullscreen-fix`、原生 `document.fullscreenElement`；小窗 `#live-player-ctnr.minimal` → `mini`；
  - 模式观察目标在直播页增加 `#live-player-ctnr`、`body`、`documentElement`（`class` 变化触发 250ms 合并 sync）；加载期占位层也挂观察器；
  - 关键修复：`teardown()` 在 `hardTeardown()` 后调用 `resumeModeObservation()`（仅开关开启且当前页受支持时重新 `observePlayerContainer()`）——直播页退出网页全屏只改 `body` class、没有 `fullscreenchange`，不重挂观察器环境光永不恢复；
  - 直播页宿主 `ensureAmbilightHost(..., { appendToBody: true, zIndex: 2 })`：`.live-room-app` 是 `position: relative` 不透明白底，宿主作为首子节点（z-index 0）会被整层盖住；追加到 `body` 末尾并 z-index 2 后位于页面白底 / `#room-background-vm`（z-index 1）之上、`.app-body`（z-index 5）之下；`host.ts` 记住 zIndex，`syncAmbilightHostHeight()` 重写样式时保留。
- 真机（直播间 701209，播放中）：`#pluma-ambilight-host` 存在、`z-index:2`、`height:5294px`；开关前后截图量化对比：视频左侧边缘 `RGB(119,109,108)` vs 关闭 `RGB(244,246,250)`、播放器下方 `RGB(168,159,152)` vs `RGB(243,245,249)`（远处衰减到 -2），确认光晕可见；面板关闭开关 → 宿主淡出摘除，重新打开 → 宿主重建；网页全屏 `setFullscreenStatus(1)` → body 出现 `player-full-win over-hidden`、宿主消失，退出 → body 恢复、宿主自动恢复。
- 单测：`controller.test.ts` 新增直播适配 9 例（`isLiveRoomUrl` / `isAmbilightSupportedUrl` / 直播挂载与宿主选项 / 加载期占位 / 网页全屏 / 窗口全屏与恢复 / 小窗 / 非房间页 / 退出全屏重挂观察器）；`host.test.ts` 新增 `appendToBody + zIndex` 与高度同步保留 z-index；`ambilight-controls.test.ts` 更新为非播放页可切（渲染层 + 编排层各 1 例）。

## 六、2026-12-27 续：直播页材质重做、环境光通透化与 hoverFx 覆盖审查

### 1. 直播页环境光被遮挡的根因与修复

- 根因：直播页视频宽 972（几乎占满左栏 989），四周被 `.player-ctnr`（0.82 白底整卡，含 52px 标题条 + 84px 礼物栏）、`.aside-area`（0.82 白底 300×683）与动态卡覆盖；`.app-body` 又是 `z-index: 5` 的层叠墙，环境光宿主（z-index 2）只能从页面外边距透出，视觉上被组件大量遮挡。
- 修复（`live-css.ts` `buildLivePlayerRules`）：
  - `.player-ctnr` 改透明外壳（无卡底 / 无阴影 / `overflow: visible`），不再整片盖住光晕；
  - `#head-info-vm` 改透明标题区（`height: 44px; margin-bottom: 8px` = 原 52 高，不改下方布局），与视频页标题区同一语言，让上方 100px 环境光完整透出；头像 / 标题 / 关注 / 榜单入口直接落在光晕上；
  - 视频 + 礼物栏外层 `.fullscreen-container-paddingbox` 独立 18px 圆角卡（`overflow: hidden` + 发丝边 / 柔光阴影），视频与礼物栏之间留 8px 缝隙透出光晕；
  - 礼物栏 `#gift-control-vm` 改 62% 混合（约 0.5 白度）+ 独立 18px 圆角 + `margin-top: 8px`，不再用 84px 白卡把视频底部光晕全部挡住（`.player-ctnr` 增高 8px，`#sections-vm` 左右两栏一起顺移，不影响对齐）。
- 真机（直播间 7777 播放中）：透明标题区 + 8px 缝隙 + 半透礼物栏下，视频左 / 上 / 下均可见环境光辉光，截图对比原版（整块白卡包裹）明显通透；播放器 / 礼物栏 / 标题均不再出现「一块白板压住光晕」。

### 2. 直播页组件按组件展示页 / MIUIX OS4 重做

- 榜单标题栏：
  - 旧版（`#rank-list-vm:not(.new)`）B站 是 `flex-direction: column` 且高度 31px，把 `.tab` 从 22px 压成 12px 并居中 → 容器改 `flex-direction: row; justify-content: flex-start`，`.tab` 加 `flex: 0 0 auto; height: 22px`，恢复左对齐软强调胶囊；
  - 新版选择器从 `.new` 改为 `:has(.tab-list)`（实测新版 DOM 带 `.new`，但避免变体 class 缺失时失效），`tab-list` / `tab-item` / `top3` / `guard-rank` 规则均可命中；实测 `tab-item.active` 软强调 pill（radius 999、26px）、top3 名次数字 chip、头像白环生效。
- 弹幕区：
  - 系统提示 `.convention-msg` 改 3% 浅底圆角提示条（11.5px/1.65）；
  - 输入框 `.chat-input-ctnr` 改全圆角 pill + focus 强调环；
  - 右侧工具钮统一圆形 hover 软强调；发送钮 `.send-btn-wrapper` 由 B站 粉色 24px 圆图标改为 52×28 强调填充胶囊「发送」（CSS `::after` 文案，保留 B站 显隐行为）；
  - 弹幕历史细滚动条。
- 主播信息卡（`.room-detail-box`）：去掉 B站 固定 340px 高度与 248px 内容区（改 `height: auto`），消除大片空白；tabs 改全圆角 pill（28px）；公告正文令牌化 13px/1.65；「x-x 更新」由绝对定位改静态右对齐；细滚动条。
- 「TA的动态」：标题条 `box-shadow` 补 `!important`（B站 压成 none）；tab 改全圆角 pill；动态图文宫格（`.dyn-card-opus__pics .bili-dyn-gallery__image` / `.bili-dyn-pic__img`）补 14px 圆角 + 裁切（此前为直角）；细滚动条。
- 顶部榜单 / 活动图片入口：胶囊裁切 + 柔光边；「更多」圆钮改 50%。

### 3. hoverFx 覆盖审查（全页面）

| 页面 | 卡片实体 | 状态 |
| --- | --- | --- |
| 首页 | 视频卡 / 直播卡 / 轮播与楼层卡 | ✅ 已覆盖 |
| 搜索页 | 视频 / 直播 / UP 主信息卡 / 番剧影视 / 专栏 / 直播用户卡 | ✅ 已覆盖（`.b-user-video-card` 为透明头部包装，不参与抬升） |
| 视频详情页 | 右侧推荐卡 | ✅ 已覆盖 |
| 个人空间页 | 投稿视频 / 番剧 / 收藏夹 / 图文 / 专栏（含 `upload-video-card` 内 `.bili-video-card`） | ✅ 已覆盖 |
| 动态首页 | `.bili-dyn-item` / 右栏 banner | ✅ 已覆盖 |
| 动态详情页 | t 站 `.bili-dyn-item` | ✅ 已覆盖；**补齐** www 站 opus 正文卡 `.bili-opus-view` |
| 历史记录页 | 网格视频卡 / 列表模式卡 | ✅ 已覆盖 |
| 直播播放页 | 「TA的动态」`.bili-dyn-item` | ✅ 已覆盖 |
| 消息中心页 | 系统通知独立卡 `.notify-item` | **补齐** hover 抬升 + 悬浮阴影（原仅换底色） |
- 新增单测：`message-css.test.ts` / `dynamic-detail-css.test.ts` 各 1 例（hoverFx 开含抬升、关不生成）。

## 七、2026-12-27 深夜：直播页细节修复与环境光消失根因

- **礼物栏与视频无缝衔接**：用户要求礼物栏不要与视频有间隔、顶部不要圆角 → `#gift-control-vm` 改 `margin-top: 0 !important; border-radius: 0 !important`；外层 `.fullscreen-container-paddingbox` 的圆角加 `!important` 压回 18px（B站 写死 `0 0 16px 16px`）并继续 `overflow: hidden` 裁切底部圆角。
- **标题栏右侧入口统一为 36px 玻璃胶囊**：图片入口（活动 / 榜单）保留图片内容，统一 pill 裁切 + 发丝边 + 柔光阴影 + hover 轻微提亮；「更多」从 36px 圆钮（13px 网格图标 + 10px 文案竖排）改为横向胶囊（14px 网格图标 + 12px/600 文案、玻璃底、hover 强调填充），与图片入口同高。
- **主播信息卡错位根因与修复**（实测 computed）：
  - B站 给 `.content-wrapper` 写死 `width: 258px` + `box-sizing: content-box`（右侧缺 10px 且出现滚动条）；`.a-content-text` 写死 `height: 64px` + `padding-bottom: 22px` + `overflow: auto`；`.button-edit .left` 是 `position: absolute; top: 150px; left: 0`（相对卡片定位，时间跑到卡片左缘）。
  - 修复：`.tabs-ctnr` 改整行等分分段胶囊槽（`flex: 1 1 0`、选中项页表面白胶囊）；`.content-wrapper` `width: 100% !important; box-sizing: border-box; overflow: visible !important`；`.a-content-text` `height: auto !important; padding: 0 !important; overflow: visible !important`；`.button-edit` 改 `display: flex; justify-content: flex-end`，`.left` `position: static !important; margin-left: auto`；`.room-info-cntr` `overflow: hidden !important`。
  - 真机（10055155）：卡片 189 → 152px，tabs 276 宽均分，公告 2 行 43px 无滚动，更新时间右对齐到 x=1315（内容右缘）。
- **右侧悬浮钮外圈框**：根因是 `.side-bar-cntr` 的 B站 `border: 1px solid #e3e5e7` + `box-shadow: 0 0 20px rgba(0,85,255,.1)`（蓝光晕）→ 清 `border: 0 !important; box-shadow: none !important`（保留 padding 不动位置）；按钮自身 `box-shadow` 之前因令牌名写错无效，一并修复。
- **「TA的动态」胶囊过宽**：B站 给 `.new-tabs .item` 写死 `width: 122px`（文字仅 55px）→ `flex: 0 0 auto; width: auto !important`，实测 83px（55 + 28 padding）。
- **阴影令牌名 bug**：`live-css.ts` 8 处误写 `--pluma-home-elevation-glow`（不存在）→ `box-shadow: var(--pluma-home-card-edge), var(--pluma-home-elevation-glow)` 整条无效；全局改为 `--pluma-elevation-glow`，测试同步。
- **顶部导航柔光玻璃**：`backdrop-filter: blur(20px) saturate(1.8)` 与 0.82 背景生效；但 B站 `.link-navbar` 的 `inset 0 -1px 0 #f1f2f3` 覆盖了卡片发丝边 + 柔光阴影 → `box-shadow` 加 `!important` 压回。
- **直播环境光「有些时候失效消失」根因与修复**：`sync()` 加载分支在**引擎已存在**时也调用 `mountLoadingOverlay()`；占位 canvas 是 `shadow.appendChild`（后插入，位于引擎画布之上），直播切清晰度 / 缓冲 / 切后台回来时 `readyState < 2` → 黑色占位层盖住真实光晕，视觉上变黑 / 像消失；若淡出计时器同时在跑还会被 `hardTeardown` 摘掉。修复：引擎与宿主已存在时不再挂占位层，改为 `cancelFade()` + `engine.setSleeping(false)` + `observePlayerContainer()` 保留上一帧光晕；仅初次加载 / teardown 后重建才挂黑色占位层。新增单测 `controller.test.ts`「引擎已存在时视频短暂不可采样 → 不挂黑色占位层、保持唤醒」。
- **验证**：`live-css.test.ts` / `video-css.test.ts` / `controller.test.ts` 全绿；真机 10055155 与视频页 BV1jt421t7XH 截图确认各修复点。

### 补充（2026-12-27 晚）：首帧占位图透出与加载期光晕不接管

- **礼物栏「有些时候」变深灰**（真机直播间 1841977871）：`#fullscreen-container.has-first-frame-bg::before` 挂着一张 `data:image/jpeg` 首帧占位图（absolute inset 0、z-index 0，铺满视频 + 礼物栏区域）；`.has-first-frame-bg` 只清了元素自身的 `background-image`，伪元素仍绘制。礼物栏 50% 白半透明叠在深色首帧图上 → 灰褐色；而礼物栏文字/图标仍是深色令牌（`gift-label` 实测 `rgb(0,0,0)`），看起来就是「材质明显有问题」。修复：`${L} .has-first-frame-bg::before { display: none !important; }`（加载期已有 `.player-section` 深色底兜底）。真机复测 `beforeDisplay: none`，礼物栏恢复浅色玻璃（区域均色 152 → 195）。
- **环境光「不跟随画面内容变化」**（同一房间）：真机检查 `document.hidden=false`、video `readyState=4`、`canSampleVideoFrame` 可采样（`[35,21,8]`），但页面两侧光晕区像素两次截图 diff 为 0、颜色为静态暗灰 [86,87,89] —— 是加载期挂的**黑色占位 canvas 一直没被接管**。原因：`AmbilightController.init()` 异步读 storage 时，直播 video 往往已 `playing`（`play` / `loadedmetadata` 事件已错过）但尚未出帧（`readyState < 2`）→ `sync()` 进加载分支挂占位层 + 只观察 container class；之后出帧触发的是 `loadeddata` / `canplay` / `playing`，不在监听列表里 → 不会再 sync，占位层常驻。手动在页面 dispatch `play` 后光晕立刻恢复动态（像素均色 [86,87,89] → [194,184,173] 且随帧变化），确认根因。
  - 修复：`attachDiscoveryListeners` 的 video 事件补 `loadeddata` / `canplay` / `playing`；`sync()` 加载分支加 `ensureLoadingProbe()`（500ms 重试一次、最多 40 次 ≈ 20s，出帧建引擎后 `stopLoadingProbe()`，`hardTeardown` 也清理）兜底事件全部错过的情况。
  - 单测：`controller.test.ts` 补 2 例（`loadeddata` 事件接管 / 无事件时 500ms 兜底探测接管）；`live-css.test.ts` 补首帧伪元素隐藏断言。
  - 真机复测（1841977871，不手动 dispatch）：`::before` display none，两张间隔 4s 截图左侧光晕均色 [116,112,118] → [143,134,140]（diff ≈ 20+），上方 / 右侧同样变化，环境光已跟随画面。

### 补充（2026-12-27 晚 2）：展开键重做与滚动小窗环境光延伸

- **礼物栏展开键**（用户截图：白色竖条突兀、箭头看不清）：B站 原 `.gift-panel-switch` 24×64 纯白圆角条 + 16px 黑色箭头（svg path 写死 `fill="#000000"`）。`live-css.ts` 改为 24×40 半透明玻璃小胶囊（`color-mix(in srgb, var(--pluma-home-card-bg) 72%, transparent)` + 发丝边 + 柔光阴影）、`.more-gift-section` flex 居中；`svg path { fill: currentColor }` 覆盖 presentation attribute，箭头用 `var(--pluma-home-accent-soft-text)`（强调蓝），hover 浅强调底 + 深强调箭头。真机：rect `[895,695,24,40]`、bg `color(srgb 1 1 1 / 0.59)`、color `rgb(52,130,255)`、radius 999px，截图箭头清晰、与礼物栏同材质。`live-css.test.ts` 补断言。
- **直播页向下滚动时环境光突然向下延伸一大段闪一下**（用户录屏）：
  - 根因：直播页滚动到下方时 B站 把 `#live-player-ctnr` 加 `minimal` 类并改 `position: fixed`（右下角 300×232 小窗），主视频滚出视口；controller 的 mini 判定挂在 `#live-player-ctnr` class 观察器上但走 250ms `scheduleSync`。在这 250ms 内，`window scroll` → `engine.handleScroll()` rAF 先跑：`isMiniPlayer()` 用上游 `MINI_PLAYER_SELECTOR`（不含直播 `.minimal`）判 false → `isVideoViewportAnchored()` 见 video 祖先 fixed 判 true → `setViewportLocked(true)` 视口锁定 + `applyCanvasPosition` 用小窗视口 rect 套**原大视频的 glow 尺寸**（约 972+2×margin × 547+2×margin）→ 画布被甩到右下角向下铺开一大片，随后 250ms 到点切 mini 再淡出。
  - 修复（`ambilight/controller.ts`）：新增 `currentMode`；`observePlayerContainer` 的观察器回调改 `onModeMutation`——直播页 `isLiveMiniActive() !== (currentMode === 'mini')` 时**立即 `sync()`**（MutationObserver microtask，早于下一帧 rAF → `setDisplayMode('mini')` → `sleepForMiniPlayer`，画布留在原文档位置淡出，不视口锁定）；`scroll` 监听加同样兜底（小窗已出现但观察器还没跑时立即 sync 并跳过 `engine.handleScroll`）；`teardown` 清 `currentMode`。
  - 单测：`controller.test.ts` 补 3 例（小窗出现立即切 mini 不等 250ms / 小窗退出立即恢复 normal / scroll 兜底不调 handleScroll）。
  - 真机（544843）：平滑滚动到 1800 触发小窗，连续截图确认右下角小窗出现时页面下方只有壁纸与动态卡片、无光晕甩出；滚回顶部环境光恢复。
