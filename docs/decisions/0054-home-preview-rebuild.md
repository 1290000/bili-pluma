# ADR 0054：首页美化 v2（严格对齐 Bilibili Preview 的整栏替换）

- 日期：2026-12-22
- 状态：**已采纳**（用户 2026-12-22 晚裁决：v1「小修小补不达预期」，确认 Preview 式整栏重构；推荐项全部采纳）
- 相关：[ADR 0052](./0052-home-beautify-integration.md)（**部分被本 ADR 取代**：顶栏胶囊化 / banner 图壁纸 / 三档材质）、
  [ADR 0053](./0053-panel-floating-control.md)（面板悬浮控件不变）、
  [ADR 0031](./0031-page-level-visual-cleanup-boundary.md)（页内视觉改造的能力边界）、
  [ADR 0037](./0037-panel-material.md)（浮层材质 `--pluma-menu-fill` / `--pluma-menu-blur`）
- 影响面：`src/shared/types/home-beautify.ts`、`src/content/home-beautify/*`（含新增 `topbar-icons` / `topbar-data` / `topbar-css` / `topbar` / `resultbar`）、
  `src/design/tokens.css`、`src/content/panel/{dom,tabs,panel,sidebar}.ts`、
  `entrypoints/content-panel.content.ts`、`tests/unit/content/home-beautify/*`、
  `tests/unit/content/panel-beautify-tab.test.ts`、`tests/unit/design/ui-class-contract.test.ts`

---

## 一、背景与用户裁决

v1（[ADR 0052](./0052-home-beautify-integration.md)）只做了「卡片圆角 / 背景透明度 / 悬浮 / 动效 / 材质三档 + 原顶栏胶囊化」，
用户实测后判定**小修小补、不达预期**。Bilibili Preview（`showcase/`，只作视觉/交互规格，不进构建产物）已定稿首页形态；
用户明确要求首页**严格对齐 Preview**，并提出 6 条要求：

1. 顶栏严格对齐 Preview：logo + 7 项导航（首页 / 分区 / 直播 / 游戏中心 / 会员购 / 漫画 / 赛事）+ 分区触发 + 搜索 + 五入口 + 创作中心 + 投稿 + 头像；
2. 原频道栏并入「分区」浮层，首页不再单独出现频道栏；
3. 下滑不再出现 `.header-channel` 与横幅，只剩顶栏；
4. 背景复用 Preview 壁纸，不再读 banner 图；
5. 材质只留柔光玻璃（glass-only）；
6. 内容区按 Preview 重构（流体网格 / 玻璃卡片 / 宽卡 / 标题元数据 / resultbar）。

**用户确认的推荐项（全部采纳）**：方案 A 纯 DOM/CSS 移植（不引 Preact）；保留 `.recommended-swipe` 为玻璃宽卡；
Preview 流体网格（`auto-fill minmax(220px,1fr)` / gap 12 / 容器 `min(100% - 32px, 1360px)`）；默认 `bgAlpha = 90`；
入口全部真实链接（不拦截跳转）。

## 二、决策

### 1. 方案 A：纯 DOM/CSS 移植，不引 Preact

遵守 AGENTS.md §5.3（页内注入用 Shadow DOM、纯 DOM、不引框架）。Showcase 只作**视觉/交互规格**：
不复制其 mock 数据 / store / Preact 组件 / `pv-*` 类名；图标按同一规格（24 网格 / 1.75 描边 / currentColor）在
`topbar-icons.ts` 返回 SVG 字符串；面板既有图标写法不动。

### 2. 隐藏原顶栏 + closed Shadow DOM 新建顶栏

- 隐藏 `html[data-pluma-home-beautify='on']` 下的 `.bili-header`、`.header-channel`、`.bili-header__channel`、
  `.channel-icons`、`.right-channel-container`（`display: none !important`）；B站 JS 仍可给隐藏节点加类，无副作用。
- 顶栏宿主 `div#pluma-home-topbar-host`：`position: fixed; inset: 0; pointer-events: none; z-index: 2147483646`
  （低于面板宿主 `2147483647`、高于 B站 最高 `1002`），`attachShadow({ mode: 'closed' })`；
  shadow 内 `<style>` = `scopeTokensCssForShadow(tokensCss)` + `TOPBAR_CSS`。
- `.pt-nav`：宽 `min(100%, 1120px)`、高 52、圆角 `--pluma-radius-topbar`（24）、top 12、玻璃底 +
  `backdrop-filter: var(--pluma-home-glass-filter)`（`blur(20px) saturate(180%)`）+ 细边 + 玻璃阴影。
- `#app { padding-top: 76px }`（12 + 52 + 12 = Preview `--pv-nav-clear`）；不再有 scroll 监听（顶栏恒 fixed）。
- `scopeTokensCssForShadow` 剥注释后把两处 `:host,\n:root {` 重写为 `:host {`（深色 `@media` 保留、
  `color-scheme` **保留** —— 只影响 Shadow 内原生控件）；页面级 `scopeTokensCss` 行为不变。

### 3. 频道整合进「分区」浮层

「分区」是 `<button aria-haspopup="dialog" aria-expanded aria-controls="pt-cat-panel">`，浮层三组：

| 组 | 内容 | 数据来源 |
| --- | --- | --- |
| 默认（2） | 热门 → `.channel-icons` 热门 href；全部 → `/`（`aria-current="page"`） | 原 DOM + 兜底 |
| 分区（21 + 更多 18） | `.channel-items__left .channel-link` 按可见性拆 21 / 18；「更多」就地展开 / 收起 18 项 | 原 DOM 可见性 + 静态兜底表 |
| 快捷入口（6） | `.channel-items__right .channel-link__right`（DOM 顺序） | 原 DOM + 兜底 |

- 全部输出 href 过 `safeHref(href, fallback)`：只放行 `https://` / `http://` / `//` / `/`，拒绝 `javascript:` / `data:` /
  含空白或控制字符 / 非字符串；缺失用 PLAN §1.2 实测兜底表。
- 浮层同一时刻只开一个；`aria-expanded` 同步；打开焦点进首项；Esc / 点外部（`composedPath()` 不含 host）关闭，
  焦点还给触发按钮；点浮层内不关闭；Tab 自然循环（非模态，不做焦点陷阱）。

### 4. 壁纸：Preview 配方（不再读 banner 图）

- 删除 `.bili-header__banner img` 读取、URL 校验与 `--pluma-home-wallpaper-image` / `#app::before` 模糊层。
- `tokens.css` 新增 `--pluma-home-wallpaper-gradient` / `--pluma-home-wallpaper-texture`（浅 / 深两套，
  值逐字照搬 Preview `mock-data.ts` 的 `WALLPAPER_*` 常量）。
- `html[on] body`：`background-image: texture, gradient` + `background-attachment: fixed` + `cover` + `center`；
  `html[on] #app`：`background: color-mix(in srgb, var(--pluma-home-page-surface) calc(var(--pluma-home-bg-alpha, 100) * 1%), transparent)`。
- `bgAlpha` 语义：`100` 完全不透明（壁纸不可见），越低壁纸透出越多；**默认 90**；不参与卡片样式。

### 5. 材质只留柔光玻璃（glass-only）

- 删 `HomeBeautifyMaterial` / `HOME_BEAUTIFY_MATERIALS` / `cardMaterial` 字段与归一化分支；删 solid / tint 六个令牌
  与面板「材质」分段（`segmentedRow` 与 `.seg-*` CSS 一并删）；`HomeBeautifySettings = { cardRadius, bgAlpha, hoverFx, motion }`。
- 旧存储数据里的 `cardMaterial` 作为**未知字段忽略**（不迁移、不报错）；归一化其余规则不变（默认 `16 / 90 / true / true`）。
- blur 边界：**仅**顶栏 `.pt-nav`、弹层 `.pt-popover`（复用 `--pluma-menu-blur`）与 `.recommended-swipe`（≤1 张，
  `--pluma-home-glass-filter-surface`）；普通视频卡 / floor 卡 / 骨架 / 边缘工具**不铺 blur**（视频卡显式 `backdrop-filter: none`）。
- 回退：`@media (prefers-reduced-transparency: reduce)` 与
  `@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px)))` → 卡片底改实色 page-surface、
  顶栏 / 浮层 / 宽卡 `backdrop-filter: none` 且实色底（后写顺序压过主规则）。

### 6. 内容区 + resultbar

- 保留 B站 真实卡片 DOM，CSS 按 `.pv-card` 配方重写：`.container.is-version8` 流体网格
  `repeat(auto-fill, minmax(220px, 1fr))` / gap 12 / `width: min(100% - 32px, 1360px)` / `margin-inline: auto`；
  `.bili-feed-card { min-width: 0 }`。
- 视频卡：`background: var(--pluma-home-card-bg)` + `padding: 4px` + 圆角 + 细边 + glow；
  封面 `.__image--wrap` 圆角 `max(0, r−4)` + `overflow: hidden`；标题两行截断（15px / 1.35）、元数据 muted 12px、
  时长角标 `--pluma-home-badge-*` + `tabular-nums`；floor 卡（`.floor-card.single-card` /
  `.floor-card.single-card .floor-card-inner` / `.cover-container` / `.info-container` /
  `.floor-card.single-card .layer`）玻璃卡面 + 圆角 + `.layer` 透明；骨架与边缘工具重样式。
- `.recommended-swipe` 保留为玻璃宽卡：`grid-column: span 2` + glass 底 + `backdrop-filter`（唯一常驻 blur 的卡片）；
  swipe 与 floor 根 / surface 均声明 `transition`（`--pluma-home-motion-duration`）。
- resultbar：`div.pluma-home-resultbar` 插在 `.container.is-version8` 之前；`p.__count`（`为你推荐 · N 个视频`，
  MutationObserver + 150ms 防抖重算）+ `button.__shuffle`（refresh 图标 + 「换一换」→ `opts.onShuffle()` →
  controller 转发 `doc.querySelector('.roll-btn')?.click()`；无 `.roll-btn` 时 disabled）。原 `.roll-btn` 只做
  `opacity: 0 !important; pointer-events: none !important`（保留节点以便 `.click()` 转发）。

### 7. 搜索 / 创作中心 / 投稿 / 未读点

- 搜索 `<form role="search">`：占位符读 `.center-search-container input` 的 `placeholder`（缺省「搜索视频、番剧、UP主」）；
  提交 `preventDefault()` → 空串只聚焦、非空跳 `https://search.bilibili.com/all?keyword=<encoded>`；
  清除按钮清空 + 聚焦 + 派发 `input`；tiny 档折叠为 `.pt-search-toggle` 内联展开（Esc 收起并还焦点）。
- 创作中心 / 投稿改为**直链**（`//member.bilibili.com/platform/home` /
  `//member.bilibili.com/platform/upload/video/frame`），不移植 Preview 的 works/stats 弹层。
- 消息 / 动态未读点可选：读原入口 item 内非空 `.red-num, .num`，读不到不显示。
- 所有入口为真实 `<a href>`，不拦截点击、不设 `target` / `rel`；搜索与弹层按钮为 `<button type="button">`。

### 8. 响应式：容器查询 + 档位

- `TOPBAR_CSS` 容器查询阈值按**宿主宽**（= 布局视口宽，与 JS 同源）：`1115 / 955 / 780 / 671 / 560 / 464 / 420`
  （**只有 `:host` 声明 `container-type: inline-size`**；`.pt-nav` 不声明 —— 否则量到的是含 padding 的内容盒
  1120−24=1096，永远 ≤1115 → wide 不可达。阈值与 `resolveNavTier` 对齐：1115↔1116 / 955↔956 / 671↔672）。
- 「更多」（`navMore`）打开时按 `resolveNavTier(host.clientWidth || documentElement.clientWidth || innerWidth)`
  的 `NAV_VISIBLE` 计算溢出项（wide 7 / compact 3 / narrow 2 / tiny 1，仅「分区」）；溢出 0（wide）时不打开空弹层；
  `accountMore` 列 4 项（大会员 / 动态 / 收藏 / 历史）。
- 窄档：≤1115 入口 icon-only；≤955 显示「账号更多」+ 投稿 icon-only；≤780 创作中心 icon-only；
  ≤671 隐藏首页导航 + 搜索折叠 + 隐藏 logo 文字；≤560 shell / nav 内边距 8；≤464 头像 28；≤420 账号更多 36。

### 9. `!important` 预算

页面级（`css.ts`）**三类**：① 隐藏原 header / 频道栏的 `display: none !important`（防 B站 内联 / JS 回写）；
② motion 关 / `prefers-reduced-motion` 的 `transition-duration: 0s !important`；③ `.roll-btn` 的
`opacity` / `pointer-events`。Shadow 内（`TOPBAR_CSS`）仅 motion 关（`:host([data-motion='off'])`）与
`prefers-reduced-motion` 的 `transition-duration` / `animation-duration` 归零。v1 胶囊几何的 10 条 `!important`
随原顶栏隐藏一并删除。`css.test.ts` / `topbar.test.ts` 逐行断言白名单与计数（页面 motion 开 4 / 关 5；Shadow 4）。

### 10. 数据读取时机与失效处理

- **先读 DOM 再注入隐藏样式**：controller 在设根属性 / 写 `<style>` 之前调 `readTopbarData(doc)`（此时原 header
  仍可见，`getBoundingClientRect()` 判定频道项可见性有效；隐藏后 rect 全 0）。
- 锚点：`.bili-header` 与 `.bili-feed4` **必在**，缺任一 → `warn` 每页一次 + abort（不注入 style / 根属性 / 宿主）；
  卡片组可空不 warn；`document_start` 延后到 `DOMContentLoaded` / `window load`（有界兜底）。
- 已挂载时 `apply` 只重写 style 文本 + `topbar.setState({ motion, hoverFx })`，**不重读 DOM 数据**、不新增 style / 宿主。
- resultbar 容器缺失 → 有界等待（MutationObserver + 5s 超时）后跳过、**不 warn**；`revoke()` / `dispose()`
  删 style、删根属性、`topbar.destroy()`、`resultbar.dispose()`、断开 observer / 监听 / 定时器，零残留、幂等。

## 三、测试与反向验证

- 单测：`tests/unit/content/home-beautify/{normalize,store,settings,css,controller,topbar-data,topbar,resultbar}.test.ts`、
  `tests/unit/content/panel-beautify-tab.test.ts`、`tests/unit/design/ui-class-contract.test.ts`。
- 反向验证（18 条，详见 `.tmp/home-beautify-v2/PLAN.md` §8.2 与各测试头注释；逐条改坏 → 红 → 改回 → 绿）：
  1. `normalizeHomeBeautifySettings` 重新接受 `cardMaterial` → normalize 红；
  2. 删隐藏 `.bili-header` 的 `display:none` → css 红；
  3. 视频卡规则加 `backdrop-filter` → css 红；
  4. 规则加 `url(` → css 红；
  5. 删 `prefers-reduced-transparency` 回退块 → css 红；
  6. 删 motion 关的 `0s !important` 块 → css 红；
  7. 删 controller 的 header 缺失 abort → controller 红；
  8. 面板恢复默认顺带重置 enabled → panel-beautify-tab 红；
  9. 顶栏导航 href 写死 `#` 不读 data → topbar 红；
  10. 删 Esc 关闭逻辑 → topbar 红；
  11. 删 `aria-expanded` 同步 → topbar 红；
  12. 删外部点击关闭（document pointerdown）→ topbar 红；
  13. 删搜索 submit 的 `preventDefault` / 空串守卫 → topbar 红；
  14. `revoke()` 不调 `topbar.destroy()` → controller 红；
  15. `revoke()` 不调 `resultbar.dispose()` → controller 红；
  16. resultbar shuffle 不调 `onShuffle` → resultbar 红；
  17. `TOPBAR_CSS` 加 hex 颜色 → topbar 红；
  18. `scopeTokensCss` / `scopeTokensCssForShadow` 依赖 tokens.css 恰好两处 `:host,\n:root {` 形状（改结构即红）。
- 静态门：`node scripts/verify.mjs` 21/21（含 `tsc` / eslint / prettier / css-tokens / design-imports / page-gate / docs / test）。

## 四、已知限制

- 视口 < 1024 的档位回退：容器查询覆盖 1115/955/780/671/560/464/420，但 < 1024 下的真实观感（尤其 560/464/420）
  待真机抽查；极窄视口下 B站 自身 `min-width` 可能产生横向滚动（美化开 / 关一致）。
- B站 独立深色标记（`localStorage.pbp_theme_v4` / `html.dark`）待只读探测：当前只跟随系统 `prefers-color-scheme`；
  确认后 Shadow 侧宿主需同步 `data-bili-dark`（尚未实现）。
- 空态 / 错误态未新建 DOM：推荐流为空时保留 B站 原 DOM（低置信，已知限制）；resultbar 计数为 0 不 warn。
- `.recommended-swipe` 内层轮播的适配（span 2 + `overflow: hidden` 后的尺寸 / 裁切）待真机确认。
- 面板 SPA 旧页（[ADR 0053](./0053-panel-floating-control.md) 既有）：面板开着跨 SPA 时数据可能停在旧页。
- 弹层玻璃回退、`prefers-reduced-motion` / `prefers-reduced-transparency` 的真实渲染待真机模拟确认。

## 五、真机验收（QA 回填 2026-12-22；复测 2026-12-23 通过）

> QA 2026-12-22 在真实登录态首页（Edge / bsk 0.7.0 / 浅色 / 1380×1107 cw1366）逐项执行；证据放 `.tmp/home-beautify-v2/qa/`（截图 `shots/*.png` + 探针 JSON）；完整报告 `.tmp/home-beautify-v2/03-qa-report.md`。
> **首轮（2026-12-22）：不通过**（无阻断；3 明显 + 2 轻微：顶栏 wide 档位不可达 / 「更多」≥1140 空弹层 / floor `.floor-card-inner`·`.layer` 规则未胜出 / swipe·floor 无 transition / motion 关 `.floor-card-inner` 0.2s）→ 工程师修复后**复测（2026-12-23）：通过 ✅**（5 项全部关闭，见各行「复测」注记；复测证据 `v2-r2-*.png` / `snapshot-r2-*.json` / `r2-*.json`）。

| 项目 | 期望 | 实测 | 证据 |
| --- | --- | --- | --- |
| 基线（美化关） | 原顶栏 / 频道栏可见；无宿主、无 resultbar、无 style / 根属性 | ✅ 无 style/根属性/宿主/resultbar；`.bili-header` block h265；`.bili-header__channel` flex 1180×110 @y155；`#app` p0/白；body 无壁纸；卡片 r0；grid 280×4 gap20 | `state-01-baseline-off.json`、`v2-01-baseline.png` |
| 开启顶栏 | `#pluma-home-topbar-host` 存在（closed shadow）；rect ≈ 居中 / top 12 / 高 52 / 圆角 24；logo + 7 导航 + 搜索 + 五入口 + 创作中心 + 投稿 + 头像齐全 | ✅ 宿主 fixed/inset0/pe none/z2147483646/closed；rect top12 h52 x123 w1121、圆角≈24；**复测：1380 为 wide —— VOM 7 导航（首页/分区/直播/游戏中心/会员购/漫画/赛事）+ 五入口带文字 + 创作中心/投稿带文字 + 头像，无「更多」**；1280/1440/1920 同 wide | `topbar-geom-1380.json`、`v2-02-on.png`；复测 `snapshot-r2-1380.json`、`snapshot-r2-1280/1440/1920.json`、`v2-r2-1380-wide.png` |
| 分区浮层 | 三组标题 默认 / 分区 / 快捷入口；条目数 2 / 21（+更多 18）/ 6；href 与实测一致；Esc / 点外关闭并还焦点 | ✅ 默认 2（热门/全部）/ 分区 21 + 更多 → 39 项、按钮变「收起」/ 快捷入口 6；番剧→`/anime/`、专栏→`/read/home/` 真实跳转；Esc 与外部点击均关闭 | `snapshot-12/13`、`v2-04/05-category*.png` |
| 更多频道 | 点「更多」追加 18 项，再点收起；`aria-expanded` 同步 | ✅ 追加 18 → 39 项、按钮「收起」、`aria-expanded` 同步 | `snapshot-12/13-category*.json` |
| 频道栏与滚动 | `.bili-header__channel` / `.channel-icons` / `.right-channel-container` 不可见；`scrollY=520` 后 `.header-channel` 仍 `display:none`，只剩固定顶栏 | ✅ 三类 none；scrollY=520 后 `.header-channel` none/rect0、`.bili-header__channel` none、顶栏 fixed top12 bottom63 | `scroll-520.json`、`v2-09-scrolled.png` |
| 壁纸 | 默认 90 与 `bgAlpha=40` 下 `#app` 为 `color-mix` 半透明、`body` 两层壁纸 + `fixed`；浅 / 深两套 | ✅ 90 → `color(srgb 1 1 1 / 0.9)`；40 → `/ 0.4`；body radial+linear+repeating、fixed、cover；**深色未测**（bsk 不支持 color-scheme 模拟，限制） | `state-03/08`、`bg-chain.json`、`v2-10-alpha-40.png` |
| glass-only | 顶栏 / 弹层 blur 生效；普通卡片 `backdrop-filter: none`；`.recommended-swipe` blur 生效；回退块实色 | ✅ 卡片 0.82/r16/p4/backdrop none；swipe `blur(20px) saturate(1.6)`/span2/452 宽；骨架 r16；**复测 floor 修复：16/16 `.floor-card-inner` r16 + rgba(255,255,255,0.82)、32/32 `.layer` 透明（rgba(0,0,0,0)）、`.floor-card.single-card` r16/0.82、cover r12+hidden、info 透明**；回退块未测（限制） | `state-03`、`v2-12-cards.png`；复测 `r2-floor.json`、`v2-r2-floor.png` |
| motion（动效） | 开：卡片 / resultbar 按钮 / swipe / floor 过渡 0.15s 左右；关：全部 0s（含 floor inner） | ✅ **复测（开）**：root 150ms；card `0.15s`、shuffle `0.15s`、**swipe `0.15s, 0.15s`、`.floor-single-card` `0.15s`、`.floor-card.single-card` `0.15s`**；**复测（关）**：root 0s，card / coverWrap / swipe / floor / floorSurface / **floorInner** / shuffle / palette **全 0s** | `r2-motion-on.json`、`r2-motion-off.json`、`r2-motion-on-again.json` |
| 内容网格与卡片 | 列数随视口变化无溢出；卡片圆角 / 封面 / 标题 / 元数据 / 角标 / floor 卡 / 骨架正常 | ✅ 列数 4/4/5/5/5（1024/1280/1380/1440/1920），容器 988/1114.36/1148/1274.36/1360，gap12；标题 15px/2 行、元数据 12px、角标 r8；floor 见 glass-only 行（复测已修） | `grid-*.json`；复测 `r2-grid-1380.json`、`r2-state-02-regress.json` |
| resultbar | 位于网格上方；计数正确并随懒加载更新；点「换一换」触发原 `.roll-btn`（B站 刷新推荐） | ✅ 在 `.container` 前（y76），计数=卡片数（47/47 等）；无限滚动 40→56→63 计数同步；点换一换 → `.roll-btn` click 计数 +1；与基线行为一致（domChanged=true/visChanged=false 同）；卡片点击新标签打开视频页 | `shuffle-before/after.json`、`roll-vs-visible*.json`、`infinite-scroll.json` |
| 四档视口 | 1024（compact）/ 1280 / 1440 / 1920（wide）档位正确；800 / 560 无横向溢出 | ✅ **复测：1380/1280/1440/1920 wide（7 导航+入口文字，无「更多」）**；1024 compact（3 + 更多 → 4 项：游戏中心/会员购/漫画/赛事）；800 narrow（2 + 更多 → 5 项含直播；账号更多 → 4 项；消息直显）；600 tiny（分区 + 更多 → 6 项；搜索折叠可展开）；600 sw=1060 属站点 min-width（关 1100） | 首轮 `snapshot-17..26`、`v2-06/07/08`、`overflow-600-on/off.json`；复测 `v2-r2-1024/800/600.png`、`snapshot-r2-1024*`、`snapshot-r2-800*`、`snapshot-r2-600*` |
| 视频 / 番剧 / 直播页隔离 | 无 style / 宿主 / resultbar；原顶栏原样；胶囊面板仍可用 | ✅ 三页均无 style/根属性/宿主/resultbar；视频/番剧原 header 正常；胶囊可开面板；console 仅既有 durl/unload | `state-18/19/20`、`console-video/bangumi/live.json` |
| 关回基线 | 关总开关后 DOM / computed 与基线逐字段全等（零残留） | ✅ 首轮 `DIFF_COUNT: 0`；**复测：`DIFF_COUNT: 2` 仅 `container.rect.h/bottom`（当前 52 卡 vs 基线 36 卡的内容高度差），其余字段 0 diff** | `state-16-off-after-v2.json`、`off-vs-baseline-diff.txt`；复测 `r2-state-03-off.json`、`r2-off-vs-baseline-diff.txt` |
| 刷新保持 | 参数与总开关持久化；旧 `cardMaterial` 数据不报错 | ✅ 8/60/off/off reload 后保持（computed + 面板）；旧 `cardMaterial` 被归一化丢弃不报错（单测 + 真机） | `state-14/15`、`v2-14-persist.png` |
| console | 开启 / 滚动 / 弹层 / 换一换后 0 条 `[pluma]` warn、0 error | ✅ 首轮序列前后 97 条仅新增 1 条 B站 自身 warning；`[pluma]` 0、新增 error 0；**复测 8 条：`[pluma]` 0，error 3 条均为 B站 自身（unload 策略 ×2、data.bilibili.com 400 ×1）** | `console-home-before/after.json`；复测 `console-r2.json` |
| 收尾 | 恢复用户原主题 / 默认设置 / 滚动 0；停 bsk session / daemon | ✅ 首轮与复测均恢复 `enabled=true` / 16/100/true/true（= 接手原值）/ pos{8,64}；浅色（`prefersDark=false`、html 无 dark）；scrollY 0；session+daemon 停；`git status` 43 行不变 | `state-22-final-restored.json`、`storage-final.txt`；复测 `r2-state-04-restored.json`、`storage-final-r2.txt` |

## 六、关联 ADR

- [ADR 0052](./0052-home-beautify-integration.md)：v1 接入（**部分被本 ADR 取代** —— 顶栏胶囊化、banner 图壁纸、
  三档材质；默认关 fail-closed、存储键与归一化原则、`scopeTokensCss` 仍沿用）。
- [ADR 0053](./0053-panel-floating-control.md)：面板悬浮控件（不变；顶栏宿主 z-index 2147483646 < 面板宿主 2147483647）。
- [ADR 0031](./0031-page-level-visual-cleanup-boundary.md)：页内视觉改造的边界按能力划。
- [ADR 0037](./0037-panel-material.md)：浮层材质配方（弹层复用 `--pluma-menu-fill` / `--pluma-menu-blur`）。
