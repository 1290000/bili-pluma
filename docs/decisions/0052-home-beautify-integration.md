# ADR 0052：首页美化接入（6 项设置 + 顶栏悬浮胶囊）

> ⚠️ **部分被 [ADR 0054](./0054-home-preview-rebuild.md) 取代（2026-12-22 晚）**：
> 顶栏胶囊化（改 `.bili-header__bar` 几何）、banner 图壁纸、三档材质（solid / tint / glass）均由 0054 改为
> 「隐藏原 header + Shadow 顶栏 / Preview 渐变纹理壁纸 / 仅 glass」；`data-pluma-home-topbar` 与胶囊几何规则已删除。
> 其余仍有效或由 0054 重述：默认关 fail-closed、两个存储键与归一化只在 `shared/types` 一处、`=== true` 语义、
> `scopeTokensCss` 的作用域化原则、测试与反向验证纪律；**`!important` 只用于胶囊的说法已失效**（现行预算见 0054 决定九）。
> 本文正文与 QA 真机表保留为历史记录。

- 日期：2026-12-22
- 状态：**已采纳**（用户裁决：顶栏内缩悬浮胶囊；bgAlpha 用顶部 banner 图做模糊壁纸；恢复默认保留总开关；Tab 顺序 画质 / 净化 / 美化 / 显示 / 账号 / 关于）
- 相关：[ADR 0031](./0031-page-level-visual-cleanup-boundary.md)（页内视觉改造的边界按能力划）、
  [ADR 0037](./0037-panel-material.md)（面板材质：`--pluma-menu-fill` + `--pluma-menu-blur`）、
  [ADR 0053](./0053-panel-floating-control.md)（同期：面板入口改为 Pluma 悬浮控件）
- 影响面：`src/shared/types/home-beautify.ts`、`src/content/home-beautify/*`、
  `src/design/tokens.css`、`src/platform/storage/ui-prefs-store.ts`、
  `entrypoints/content-home.content.ts`、`src/content/panel/{dom,tabs,panel,sidebar}.ts`、
  `entrypoints/content-panel.content.ts`

---

## 一、背景与目标

Bilibili Preview（`showcase/`，展示验证用，不进构建产物）验证了一套首页视觉方向：
卡片圆角、半透明页面底、悬浮效果、动效、三档材质与顶栏胶囊。用户要求把这套**视觉**接入
真实 B站 首页（`www.bilibili.com` 的 `/`、`/index.html`、`/v/*`），并提供面板内可调参数。

**只移植视觉层**：不改 B站 DOM 结构、不重排入口、不模拟数据、不做主题切换器
（跟随系统 `prefers-color-scheme` 与 B站 自身主题）。全部能力默认关闭、可整段回滚。

## 二、边界（硬约束）

- **纯 MV3 扩展**；不新增权限 / 依赖 / 消息类型 / content script（`matches` 一字不动）。
- **不碰** DNR、cookie、`src/content/main-world.js`、响应体改写、播放器节点（`.bpx-player-*` / `video`）、
  取流 / 净化 / 账号逻辑；不读写净化 / 广告 / 取流账号的 `<style>`（`#pluma-home-clean` 等）。
- **只在 `content-home.content.ts` 的 `kind === 'home'` 分支**创建控制器；
  `video` / `pgc` / `other` 不注入任何东西。
- 独立 `<style id="pluma-home-beautify-style">` + 独立根属性 `html[data-pluma-home-beautify="on"]`；
  关闭 → 删 `<style>`、删根属性与 `data-pluma-home-topbar`、断开全部监听，**零残留**。
- 默认关、fail-closed：`pluma:home-beautify-enabled` **严格 `=== true`** 才算开
  （`1` / `'true'` / `{}` / 键被删 / 读失败一律按关）。

## 三、参数与归一化

存储两个键（`chrome.storage.local`，不用 localStorage）：

| 键 | 形状 | 默认 | 说明 |
| --- | --- | --- | --- |
| `pluma:home-beautify-enabled` | boolean | `false` | 严格 `=== true`（与 IP 属地 / 环境光同纪律） |
| `pluma:home-beautify-settings` | `{ cardRadius, bgAlpha, hoverFx, motion, cardMaterial }` | 见下 | 读后 / 写前都过 `normalizeHomeBeautifySettings()` |

| 字段 | 规则 | 默认 |
| --- | --- | --- |
| `cardRadius` | 有限数 → `Math.round` → clamp `0..24`；否则默认 | `16` |
| `bgAlpha` | 有限数 → `Math.round` → clamp `0..100`；否则默认 | `100`（不透明 = 原样） |
| `hoverFx` / `motion` | 仅 `typeof === 'boolean'` 才采用；否则默认 | `true` |
| `cardMaterial` | 白名单 `'solid' | 'tint' | 'glass'`；否则默认 | `'solid'` |

- 归一化**只在 `src/shared/types/home-beautify.ts` 一处**（照 `clean-options` 的教训，两侧各写一份必然漂移）；
  `platform/storage/ui-prefs-store.ts` 只做原始读写（`readRawHomeBeautifySettings` 原样返回）。
- 入参非对象 / 数组 / null → 全默认；未知字段忽略；旧数据缺字段补默认；**永不抛错**。
- 面板侧（`content-panel.content.ts`）与 content 侧（`content-home`）各自缓存 + `storage.onChanged`
  热更新；`settings` 是整块对象，面板只传 patch，由入口合并 + 归一化后写。

## 四、视觉实现

### 4.1 令牌与作用域化（`scopeTokensCss`）

- 所有颜色 / 阴影 / 材质 / 动效值只在 `src/design/tokens.css`（`--pluma-home-*` + 几何
  `--pluma-radius-float` / `--pluma-radius-topbar`）；`css.ts` 生成的规则**只引用
  `var(--pluma-*)` / `var(--pluma-home-*)`，不出现 hex / rgb() / rgba() / hsl() 字面量**。
- `tokens.css` 的原始文本被入口以 `?raw` 传入（content 子模块不 import `@design/*`），
  由纯函数 `scopeTokensCss()` 收敛成**只作用于根属性**的令牌块：
  1. 剥离 CSS 注释（注释里含 `:host` / `:root` 字面量，不剥则「结果无 `:host` / `:root`」不成立）；
  2. 精确重写两处 `:host,\n:root {` → `html[data-pluma-home-beautify='on'] {`（缩进保留）；
  3. 删掉 `color-scheme: light dark;` 声明行 —— 实测 B站 `html` 当前是 `color-scheme: normal`，
     原样注入会改掉原生控件 / 滚动条；深色 `@media (prefers-color-scheme: dark)` 块保留。
- 新令牌必须写在 tokens.css 现有两个 `:host, :root` 块**内部**（`scopeTokensCss` 只重写这两处）；
  `css.test.ts` 断言「恰好 2 处替换 / 无 `:host` 无 `:root` / 无行首 `color-scheme:` 声明 / 深色块仍在」。

### 4.2 六项映射

| 维度 | 落点 |
| --- | --- |
| `cardRadius` | 根变量 `--pluma-home-card-radius: <r>px`；封面 = `max(0, r−4)`（`--pluma-home-cover-radius`）；频道项 = `min(r, 12px)`；视频卡表面 `::before` / floor 卡（`.floor-card.single-card` / `.floor-card-inner`）圆角；`.bili-video-card__stats` 底角同步；封面层补 `overflow:hidden` |
| `bgAlpha` | `--pluma-home-bg-alpha: <n>`（无单位）；`#app` 用 `color-mix(in srgb, page-surface calc(alpha*1%), transparent)` + `isolation:isolate`；`#app::before` 固定壁纸层（blur 48 / saturate 1.6 / scale 1.12 / `opacity: calc(1 - alpha/100)`）；`.bili-header` 与 `.bili-header__channel` 同半透明 page-surface |
| `hoverFx` | 开：hover / focus-within `translateY(var(--pluma-home-hover-lift))` + `box-shadow: var(--pluma-home-hover-shadow)` + 过渡；**关：整段不生成**（无 `:hover` 规则） |
| `motion` | 根变量 `--pluma-home-motion-duration`（开 `var(--pluma-home-duration)` / 关 `0s`）；关时受影响选择器显式 `transition-duration: 0s`；无论开关，`@media (prefers-reduced-motion: reduce)` 一律 `0s` |
| `cardMaterial` | 三档 role 变量：`--pluma-home-card-bg` / `--pluma-home-card-border-color` / `--pluma-home-topbar-bg` / `--pluma-home-topbar-filter` / `--pluma-home-topbar-shadow`。solid = 实色卡片 + 实色顶栏（filter none）；tint = 半透明卡片 + 发丝边 + 顶栏半透明无模糊；glass = 顶栏玻璃底 + `--pluma-home-glass-filter` + 玻璃阴影，**卡片仍为 tint、`backdrop-filter: none`**；tint / glass 下 `.floor-single-card .layer` 阴影层隐藏 |
| 壁纸 URL | 只读 DOM 属性 `.bili-header__banner img` 的 `currentSrc || src`（不新发请求）；校验 `http:` / `https:`（`javascript:` / `data:` / 相对路径拒绝）+ 转义后写入 `--pluma-home-wallpaper-image: url("…")`；取不到 → 不设变量，`#app::before` 用 `var(…, none)` 兜底（只保留半透明 page-surface） |

### 4.3 `backdrop-filter` 与回退

- **`backdrop-filter` 只允许出现在顶栏 `.bili-header__bar` 与滚动频道栏 `.header-channel`**
  （glass 档由 `--pluma-home-topbar-filter` 驱动）；卡片一律 `backdrop-filter: none`（`css.test.ts` 守）。
- `@media (prefers-reduced-transparency: reduce)` 与 `@supports not (backdrop-filter: blur(1px))`
  两块把 role 变量重指到 solid 档（实色顶栏 / 实色卡片）；**不删胶囊几何**（实色胶囊）。

## 五、顶栏悬浮胶囊（用户 2026-12-22 裁决：内缩悬浮胶囊，不做全宽保守方案）

- 仅 `@media (min-width: 1024px)` 生效；**双属性 gate**：`html[data-pluma-home-beautify='on'][data-pluma-home-topbar='capsule']`。
- 几何：`top:8; left:12; right:12; width:auto; height:52; padding:0 12px;
  border-radius: var(--pluma-radius-topbar); box-sizing:border-box; align-items:center`。
  `left:12 + padding:12 = 原 padding:24` → 内容横向几何不变；滚动 fixed 态（`.bili-header--slide-down`）
  同几何 `position:fixed; top:8`，底边 60 < `.header-channel` 的 63（3px 间隙，不下移）。
- 顶栏材质规则**不依赖 capsule 属性**，始终生效（回退时只剩全宽材质）。
- **结构 gate**：`verifyTopbarStructure()` 要求 `.bili-header__bar` 的**直接子项**同时含
  `.left-entry` / `.center-search-container` / `.right-entry`；缺一 → 不设 `data-pluma-home-topbar`
  （自动回退全宽材质）并 warn 一次（复用每页一次的 warn-once）。
- **`!important` 边界（全表只有两处合法例外，`css.test.ts` 逐行断言）**：
  1. **胶囊几何（恰好 10 个属性）**：第一段 8 个（top / left / right / width / height / padding /
     border-radius / box-sizing）+ 第二段 2 个（position / top）。理由：B站 滚动时由 JS 切换
     `position/top/background`，可能写 inline style，设计期无法确证只走 class；范围被根属性 +
     topbar 属性双 gate 与 `@media (min-width: 1024px)` 三层锁死。
  2. **motion 关 / `prefers-reduced-motion: reduce` 的 `transition-duration: 0s !important`**
     （**单属性**）：QA 真机实测 `.floor-card-inner` 的 `0s` 被 B站 更高优先级 / 后序规则压过
     （computed 仍 0.2s），而用户硬要求「motion 关时 computed transition-duration 必须为 0s」；
     被作用域根 + motion 关 / reduced-motion 双 gate 锁死。
- **三层回退**：总开关关 → 整段 revoke；结构不符 / 视口 < 1024 → 不设 / 不生效（全宽材质）；
  浏览器不认 `backdrop-filter` 或用户偏好减少透明 → 实色变量。

## 六、selector 真相源与失效处理

- `src/content/home-beautify/selectors.ts` 新增顶栏 / 卡片 / 封面 / 频道 / 搜索 / 排除项常量；
  `FEED_CONTAINER_SELECTOR` / `FLOOR_CARD_SELECTOR` / `SWIPE_SELECTOR` **re-export** 自
  `src/content/site-clean/home-selectors.ts`（单一真相源，不复制字面量）。
- **频道选择器（QA 真机实测后修正）**：`.bili-header__channel` 内是左侧 8 个 `.channel-link` +
  右侧 6 个 `.channel-link__right`，**没有** `.channel-item`（它只在滚动后的 `.header-channel`，
  45 个）—— 圆角 / 过渡分别作用在 `.bili-header__channel .channel-link`、
  `.bili-header__channel .channel-link__right`、`.header-channel .channel-item` 三处；
  **不再生成 `.bili-header__channel .channel-item`**（空转，匹配 0 个元素）。
- **锚点与失效处理**：顶栏 `.bili-header__bar` 必选 + 卡片组**任一**（`.bili-video-card.is-rcmd`
  或 `.floor-single-card`）—— QA 实测 `DOMContentLoaded` 时推荐流地板卡尚未渲染（稳定后 10 张），
  旧逻辑要求 `.floor-single-card` 必在会每次加载误报；卡片组缺失时若推荐流容器已出现
  （`FEED_CONTAINER_SELECTOR`）或文档已 `complete` → 记 missing，否则（DOM 仍在加载、推荐流未出现）
  **不 warn**，挂一次性 `window load` 监听，load 后重跑（`revoke` / `dispose` 摘除）。`document_start`
  时等一次性 `DOMContentLoaded` 不在空 DOM 上误报；缺失 →
  `console.warn('[pluma] 首页美化未找到 …，可能因 B站改版失效')` **每页仅一次**；不抛异常、
  不隐藏页面、不影响净化 / 广告。
- 视频卡加 `:not([data-pluma-ad='1'])` 排除广告；排除项（`.recommended-swipe` / `.carousel-item` /
  骨架 / `.feed-card` / `#pluma-*` / `.bpx-player-*` / `video`）不被任何规则命中。

## 七、验收（单测与反向验证）

- 单测：`tests/unit/content/home-beautify/{normalize,store,css,controller,settings}.test.ts`
  （默认值 / 越界 clamp / NaN / Infinity / 小数取整 / 未知字段 / 材质白名单 / 非布尔回落 true /
  `=== true` 语义 / 写前归一化 / `scopeTokensCss` / 无 hex-rgb-hsl 字面量 / 三档材质 /
  backdrop-filter 仅顶栏 / 胶囊几何 10 处 + motion 关 / reduced-motion 1 处 `!important` /
  频道三处落点 / 壁纸 URL 校验 / revoke 零残留 /
  锚点 warn-once / 结构 gate / `document_start`）。
- 反向验证（改坏 → 测试红 → 改回绿）：`=== true` 改 truthy、删 cardRadius clamp、
  删 `scopeTokensCss` 的 `:root` / `color-scheme` 处理、删 motion 关的 `transition-duration: 0s`、
  删 motion 块的 `!important`、删 hoverFx 分支、把 `backdrop-filter` 加到卡片、删 topbar 结构 gate、
  删 `revoke()` 的 style 移除、频道选择器改回旧形态、锚点改回「要求 `.floor-single-card` 必在」。
- 静态门：`node scripts/verify.mjs`（typecheck / format / lint / css-tokens / design-imports / page-gate / test 等）。

## 八、真机验收（QA 回填，2026-12-22）

> QA 在真实登录态首页（bsk 0.7.0 / Edge / 浅色 / 视口 1380×1107 / dpr 1.1）逐项执行；
> 证据 `.tmp/home-beautify/qa/`（截图 `*.png` + 探针 JSON），完整报告 `.tmp/home-beautify/03-qa-report.md`。
> **终验（第三轮，2026-12-22 晚，修复轮 2 后）：通过 ✅** —— 首轮 1 明显 + 2 轻微、复测轮剩余 1 明显全部关闭（见末两行）。

| 项 | 预期 | 实测（2026-12-22） |
| --- | --- | --- |
| 开启前基线 | 无 `#pluma-home-beautify-style`、无根属性 | ✅ 无 style、两属性 null；`html.class=""`、`prefers-color-scheme` light、`color-scheme: normal`；卡片 0px / 封面 6px / stats `0 0 6 6` / `#app` `rgb(255,255,255)` / 顶栏 absolute top 0 h 63.99 r 0（`01-baseline.png`） |
| 四档视口 × 未滚动 / 滚动（1024 / 1280 / 1440 / 1920） | 无横向溢出、无文字裁切、无 console error；胶囊底边 60 < `.header-channel` 63 | ⚠️ 1280 / 1440 / 1920 通过（未滚动 absolute top8/left12/right12/h51.99/r24；滚动 fixed top8、bottom 59.99 < channel 63）；**1024 档因滚动条（clientWidth 1010）`@media (min-width:1024px)` 不匹配 → 胶囊不生效、回落全宽材质**；1024 / 800 下 `scrollWidth=1100` 是 B站 自身 min-width（美化开/关一致）；`vp-{1024,1280,1440,1920,800}-{top,scrolled}.png` |
| cardRadius 0 / 16 / 24 | 卡片圆角 = r；封面 computed = max(0, r−4)；频道 = min(r, 12)；0 时归零 | ✅ 卡片 0 / 16 / 24，封面 0 / 12 / 20，stats 同步（`05-radius-8.png`：卡片 8 / 封面 4 / stats `0 0 4 4`）。**频道项（终验）**：`.bili-header__channel .channel-items__left .channel-link`（40）**12 / 8 / 0px + 0.15s** ✓；`.channel-items__right .channel-link__right`（6）12 / 8 / 0px + 0.15s ✓；`.header-channel .channel-item`（45）12 / 8 / 0px + 0.15s ✓（`r3-channel-{16,8,0}.json` / `r3-channel-16.png` / `r3-channel-scrolled.png`） |
| bgAlpha 0 / 50 / 100 | 100 时 `#app` 不透明、壁纸层 opacity 0；越低壁纸越透出；取不到 banner 图退化半透明 page-surface | ✅ 100：`color(srgb 1 1 1)`、`::before` opacity 0；40：`color(srgb 1 1 1 / 0.4)`、`::before` opacity 0.6 + `url(banner)` + `blur(48px) saturate(1.6)`、`.bili-header` / `__channel` 同 0.4（`06-alpha-40.png`） |
| hoverFx 开 / 关 | 开：hover 后 computed transform / box-shadow 生效；关：无位移、无阴影 | ✅ 开：`matrix(1, 0, 0, 1, 0, -2)` + `rgba(0, 0, 0, 0.1) 0 6px 18px` + 0.15s；关：`none` / `none` / 0s |
| motion 关 | 受影响选择器 computed `transition-duration: 0s` | ✅（终验）motion 关：**16 个受影响选择器全为 `0s`**（含 `.floor-card-inner`、`.header-channel .channel-item`、`.channel-link`、`.channel-link__right`，`r3-motion-off.json`）；motion 开：卡片 / floor 卡 / 滚动频道项 / 搜索框 / **`.channel-link` / `.channel-link__right` 均 0.15s**，`.floor-card-inner` 0.2s（B站 自身，保留，`r3-motion-on.json`） |
| 材质 solid / tint / glass | 顶栏 bg / filter / shadow 三档正确；glass 时 `backdrop-filter` 只命中 `.bili-header__bar` / `.header-channel`，卡片为 none | ✅ solid 白 / none；tint 顶栏 `rgba(255,255,255,0.82)` / none + 卡片 0.82 + 发丝边（`07-material-tint.png`）；glass 顶栏 `rgba(255,255,255,0.62)` + `blur(20px) saturate(1.8)`、卡片仍 0.82 / backdrop none（`08-material-glass.png`） |
| 关总开关 | style / 两个属性 / DOM 与 computed 回到基线（零残留） | ✅ 与基线逐字段全等（`11-off-baseline.png`）；storage `pluma:home-beautify-enabled=false` |
| 刷新后设置保持 | 参数与总开关持久化 | ✅ 8 / 60 / off / off / tint + 开启 → reload 后 computed 一致（`12-reload-persist.png`） |
| 视频页 / 番剧页 | 无 `#pluma-home-beautify-style`、无根属性、computed 与基线一致 | ✅ BV1jt421t7XH / ep341217 均无 style / 属性，胶囊可点开面板（`14-video-page.png` / `15-bangumi-page.png`） |
| 面板「美化」Tab | 6 控件 / 单位 / 关总开关子项置灰保值 / 恢复默认不改总开关 / 乐观写失败回滚 + 提示 | ✅ 6 控件 + 恢复默认；关总开关时 5 子项 disabled + dim + 值保留；恢复默认 → 16 / 100 / true / true / solid 且总开关仍开；磁盘满时真实触发一次写失败回滚 + 提示 |
| 收尾 | 恢复用户原主题与扩展原状态；停 bsk session / daemon | ✅ 美化关、参数默认、位置 16 / 132；主题浅色；session / daemon 停（`bsk status` 无 daemon）；`git status` 与开始时一致 |
| **偏差（首轮 QA 发现 → 修复轮 → 复测轮 → 终验）** | — | **首轮**：①明显 频道项选择器 `.bili-header__channel .channel-item` 匹配 0 个元素；②轻微 首页加载误报 `.floor-single-card` 锚点 warn；③轻微 motion 关时 `.floor-card-inner` 仍 0.2s。**复测**：②③ 已修复；① 部分修复（`.channel-link` 仍 6px）。**终验（第三轮）**：①**已修复** —— 频道选择器带分组容器层级后 `.channel-link` 12 / 8 / 0px + 0.15s、`.channel-link__right` 12 / 8 / 0px + 0.15s、滚动 `.channel-item` 12 / 8 / 0px + 0.15s（`r3-channel-*.json`）；console 仍 0 条 `[pluma]`（`r3-console.json`）；回归（卡片 16 / 封面 12 / 胶囊几何 / 关→基线全等 / verify 21/21）通过。**三项全部关闭，终验通过** |

> 修复与复测记录（2026-12-22 晚）：修复轮 1 —— 频道选择器改为 `.channel-link` / `.channel-link__right` / `.header-channel .channel-item`、锚点改为顶栏必选 + 卡片组任一 + 加载中延后到 `load`、motion 关 / reduced-motion 的 `transition-duration: 0s !important`；修复轮 2 —— 频道选择器带分组容器层级（`.channel-items__left .channel-link` / `.channel-items__right .channel-link__right`）。
> **QA 终验（第三轮，2026-12-22 晚）通过**：`.channel-link` 12 / 8 / 0px + 0.15s、`.channel-link__right` 12 / 8 / 0px + 0.15s、滚动 `.channel-item` 12 / 8 / 0px + 0.15s；motion 关 16 选择器全 0s；reload 后 console 0 条 `[pluma]`；关总开关与首轮基线逐字段全等；`verify.mjs` 21/21（79.8s）。证据：`r3-channel-{16,8,0}.json`、`r3-channel-16.png`、`r3-channel-scrolled.png`、`r3-motion-{off,on}.json`、`r3-console.json`、`r3-after-reload.json`、`r3-topbar-top.json`、`r3-off-baseline.json`、`verify-full-round3.log`；前两轮证据 `fix-*.json/png`、`verify-full-round2.log`。
