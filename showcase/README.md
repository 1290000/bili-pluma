# Bili Pluma · MIUIX 风格 UI Showcase

为 Bili Pluma 建立的独立设计系统验证页：以 MIUIX Compose（HyperOS 4 设计语言）为参考、为桌面浏览器适配，
在正式改造 Bilibili 首页之前，把颜色、圆角、间距、阴影、材质、排版、动效、组件形态与交互状态全部定稿。
**只共享 `src/ui-kit`（`@ui-kit/*` 别名，[ADR 0056](../docs/decisions/0056-ui-kit-and-preact-in-page-ui.md)）**；kit 不进扩展产物
（WXT 只打包 entrypoints 可达模块）；不新增任何 npm 依赖；不改扩展 manifest / 权限。

**上游参考**：`compose-miuix-ui/miuix` main 快照 `797f6c2`（2026-12-20；release `v0.9.5-rc06` / tag `5c732e1`，
核对记录与源码快照见 `.tmp/showcase-r4/01-research-prd.md` 与 `.tmp/showcase-r3/miuix-src/`（R3 起沿用））。
**所有材质 / 动效均为网页近似（CSS `backdrop-filter` 等），不等同于 Compose 材质的渲染结果；差异逐项记在差距表，
不宣称与系统级实现一致。**

## 命令（在仓库根目录执行）

| 命令 | 说明 |
|---|---|
| `pnpm showcase:dev` | Vite dev server，默认 `http://localhost:5199`（可 `-- --port 5200` 覆盖） |
| `pnpm showcase:build` | 构建到 `.tmp/showcase-dist`（`base: './'`，任意静态服务器可开） |
| `pnpm showcase:typecheck` | `tsc -p showcase/tsconfig.json --noEmit`（独立 strict 配置，不进根 tsconfig） |
| `node node_modules/eslint/bin/eslint.js showcase` | 0 error（`no-console` 只允许 warn / error） |
| `node node_modules/prettier/bin/prettier.cjs --check showcase` | 仓库 Prettier 规范（单引号 / 分号 / 100 列） |
| `node node_modules/vite/bin/vite.js build showcase` | 等价于 `showcase:build`（不依赖 `node_modules/.bin` 快捷方式） |

> 若 `node_modules/.bin/vite` 因重装丢失，等价命令：`node node_modules/vite/bin/vite.js showcase`。
> Vite 复用 WXT 传递到 `node_modules/vite` 的 8.3.5（**未写入根 package.json 依赖、零 lockfile 变更**）；
> 将来 WXT 升级或换包管理器导致它消失时，把 `vite@8.3.5` 加进 devDependencies 即可。

## 目录

```
showcase/
├── vite.config.mts        # Preact 插件（关闭 prefresh/devtools/react-alias）、端口 5199、outDir ../.tmp/showcase-dist
├── tsconfig.json          # 独立 strict 配置（noUncheckedIndexedAccess + exactOptionalPropertyTypes + verbatimModuleSyntax）
├── index.html             # data-theme 无 FOUC 内联脚本 + #app + #overlay-root
├── README.md
└── src/
    ├── main.tsx / app.tsx # 入口（先 initFx() 再 initTheme()）/ 壳（hash 路由、侧栏折叠、画布切换、ToastHost）
    ├── design/            # preview-tokens.css（--pv-* / 样张素材色 / fx 回退；通用 --mui-* 在 src/ui-kit/tokens.css）
    │                      # base.css（reset / focus / 滚动条 / 工具类 / squircle 渐进增强）
    ├── lib/               # theme / preview-store（显示域 8 字段）/ pluma-panel-store（画质·净化 3 字段）/
    │                      # fx（全局降级探测）/ fx-perf（Preview 性能探针）
    ├── shell/             # Sidebar（≤745px 高 active scrollIntoView）/ Topbar / DesignNotesDialog + shell.css
    ├── ui/                # ShowBlock（meta 折叠）+ showcase.css（其余组件 / CSS 已迁 src/ui-kit，ADR 0056）
    ├── sections/          # 15 个展示区 + index.tsx + SurfacesMaterial.tsx（三材质衬底样张）
    │                      # + foundations.css / components.css
    └── preview/           # mock-data / preview-session / preview-layout（容器档位）/ BilibiliPreview（状态编排）/
                           # PreviewSurface / PreviewTopNav（三区导航 + 竖向五入口 + 投稿）/
                           # PreviewHomeParts（计数行 / 边缘工具）/ PreviewCategoryPopover（分区浮层）/
                           # PreviewPanel（统一 Pluma 面板 · 5 Tab）/ PreviewDetail /
                           # PreviewEntryPopups（单开协调器 10 槽位）/ PreviewEntryPanels（五入口面板）/
                           # PreviewCreateFlows（创作菜单子面板 + 投稿表单）/ PreviewDemoBar / PreviewImmersive /
                           # CoverArt / preview.css
```

## Round 6 · 分区浮层 · 结构精简（本轮新增）

> 口径不变：网页近似 · main 快照 `797f6c2` · release `v0.9.5-rc06`；场景增强（本地模拟，不连接 B 站）。
> 增量研究 / 架构 / 自测证据见 `.tmp/showcase-r6/01-research-prd.md`、`02-architecture.md`、`pilot/`（`r6-check.cjs`，173 断言 0 失败）、
> `pilot-shots/` 与 `evidence/`。

- **导航「分区」触发（`PreviewTopNav.tsx`）**：`PREVIEW_NAV_ITEMS` 第 2 项 `{ id: 'category', label: '分区' }`（替换原番剧导航；
  `bangumi` 仍是浮层内的分区项）。四档可见集（`NAV_VISIBLE`）：**wide 7 全显**（首页 / 分区 / 直播 / 游戏中心 / 会员购 / 漫画 / 赛事，
  无「更多」）；**compact** `首页 / 分区 / 直播` + 更多 4；**narrow** `首页 / 分区` + 更多 5；**tiny** 仅 `分区` + 更多 6
  （首页在「更多」第 1 项，保持 `data-active` 与 aria-label「更多（当前：首页）」；小屏从「更多」进首页）。阈值 1116 / 956 / 672
  （tight 780）不变。触发 = `button.pv-nav__item.pv-nav__trigger`（`data-testid="preview-category-trigger"`，文本「分区」+ 14px
  chevron，gap 4，宽 50；展开时 chevron 旋转 180°（reduced-motion 即 0）；`aria-haspopup="dialog"`、`aria-expanded`、
  `aria-controls="pv-category-popup"`（仅展开时）；`data-active=true` 当 `activeChannel !== 'all'`；点击走单开协调器
  `onToggleEntry('category')`，不改 activeNav / navLive）。实测搜索宽：1440 **237.5** / 1280 **223.5** / 1024 **220** / tiny toggle **32**；
  四档 0 重叠、header / root 无横溢（tiny 358 仅 nav 内滚护栏）。
- **分区浮层（`PreviewCategoryPopover.tsx`，showcase 72 → 73 文件）**：锚定触发的玻璃 Popover（`id="pv-category-popup"`、
  `role="dialog"`、`aria-label="分区与快捷入口"`、`data-testid="preview-category-popup"`）；`placement bottom-start` / gap 10（贴 nav 底缘、与 nav 矩形零重叠）/
  padding 12 / `maxHeight=420`（内滚）/ `repositionKey=layoutKey`（跨档 resize 重锚、不关）/ `elevated`（沉浸 z 902）/
  回退 `mx-force-solid`；`width: min(440px, calc(100vw − 24px))`（覆盖 `.mx-popover` 的 320 上限）、r24；玻璃复用
  `.mx-glass-surface`（blur 24，浮层自身不写 backdrop-filter）。实测 1440 → **440×376.17**（无滚，分区网格 5 列×4 行）；
  `showQuickLinks=false` → 22 项、高 **264.78**；420 / 358 窗口 → 396 / 334 宽。三组（DOM / 视觉 / 键盘顺序，
  `role="group" aria-labelledby`）：**默认**（`preview-category-group-default`：热门 `preview-channel-hot`、全部
  `preview-channel-all`，2 个 pill 高 40）· **分区**（`preview-category-group-channels`：`PREVIEW_CATEGORIES` 20 项
  `preview-channel-${id}`，`auto-fill minmax(72px, 1fr)`，项高 32）· **快捷入口**（`preview-category-group-quicklinks`：
  `PREVIEW_QUICK_LINKS` 6 项 `preview-quick-link-${id}`，3 列×2、项高 36、图标 14 + 文字 12；仅 `showQuickLinks` 控制整组渲染）。
  无搜索框 / 无关闭钮 / 无标题行。
- **选中态模型**：删除内容模式（原 `PreviewMode` / `mode`）与头图关闭会话态；新增 `PreviewHomeDefault = 'hot' | 'all'`、
  `session.homeDefault` 默认 `'hot'`（纯选择态，不参与过滤、不持久化）。真值表（恒有且仅有 1 个 `aria-pressed=true` +
  `data-active=true`）：热门 = `activeChannel==='all' && homeDefault==='hot'`；全部 = `all + 'all'`；分区 = `activeChannel===id`
  （20 项互斥）；快捷项无 pressed 语义。点击：热门 / 全部 → `activeChannel='all'` + `query=''` + `homeDefault` + `shuffleSeed=0`；
  分区 → 保留 query、`homeDefault` 不动、`seed=0`；快捷 → Toast「模拟：打开「label」（本地演示，不跳转）」；点击后浮层关闭、
  焦点回 trigger。loading 仅 `changed && demoState==='ready'`（先 clear 旧 timer 再重设 320ms，连续切换不悬挂）；仅 query /
  homeDefault / 同项点击不 loading；空态「查看全部」→ all / query '' / `homeDefault='all'` / seed 0 / `channelLoading=false`；
  `canAll = activeChannel!=='all' || trimmedQuery!==''`。`filterVideos(videos, query, channelId)`、
  `formatCountText(n, channelName, query)` 去掉 mode 参数与动态计数段。
- **键盘 / 焦点**：打开焦点 = 当前选中项（`Popover` 新增可选 `initialFocusSelector`，缺省仍走旧选择器）；roving 唯一
  `tabIndex=0`；←→↑↓ 线性循环（末→首、首→末）、Home 首项、End 末项（有快捷 = newmusic，无快捷 = tv）；Enter / Space 原生；
  Tab / Shift+Tab `preventDefault` 后关闭（焦点回 trigger）；Esc / 外点走 useDismiss；项 `:focus-visible` 2px primary 环
  （outline-offset −2 防裁切）。
- **单开协调器**：`PreviewEntryId` 10 取值（+`category`）、`PreviewSlotId` 11 槽；`ENTRY_PANEL_IDS.category='pv-category-popup'`；
  `slotRef('category')` 包裹 trigger；tier 变化不关 category（仅重锚）；搜索展开 / 切其它入口 / 沉浸切换照旧关闭。
- **删除（R6 已移除）**：首页头图（会话关闭态 / 撤销 / 显示开关 / 面板控件 / 样式 / testid）、Hub 卡片（内容模式切换、21 分区网格、
  更多、快捷链接容器）、推广位与「隐藏推广位」净化开关、`PreviewMode` 与动态内容过滤、动态计数段、两个旧 `data-pv-*` 根属性。
  `PreviewHomeParts.tsx` 仅保留 `PreviewResultbar` / `PreviewEdgeTools`；`PreviewSurface` 内容流 = 顶栏 → 结果条 → 卡片。
  净化改为 `cleanDuration`（`pv-clean-duration` 隐藏封面时长角标，root `data-pv-clean-duration`；旧 JSON 键忽略、不做值迁移）；
  显示 Tab：`pv-group-quicklinks`（仅 `pv-show-quicklinks`，hint「控制「分区」浮层中的快捷入口（专栏 / 活动等 6 项）」）；
  preview-store **8 字段**（保留 showQuickLinks），pluma-panel 3 字段（qualityDemo / cleanDuration / cleanFollow）。
- **Resultbar 避让 / 首卡**：`.pv-resultbar { padding-right: 112px }`（beautify on/off 同值；换一换 ↔ Pluma 胶囊 gap 16–20，
  双 hit-test）；结果条 top 80（on）/ 68（off），首卡 top **128（on）/ 116（off）** 全视口一致；`#pv-content.children[1]` =
  `preview-resultbar`。
- **保留**：账号区「动态」入口 / 未读点 / 4 条面板 / 详情（`preview-dynamic-*`、`PREVIEW_DYNAMIC`、`PREVIEW_FOLLOWED_IDS`）·
  关注标记（`preview-card-followed-*`，`pv-clean-follow` 隐藏）· 画质徽章 · 换一换（6 次回默认）· 边缘小工具 · 顶栏五入口 +
  创作中心 + 投稿 · 搜索（tiny 压缩内联展开）· 详情 / 收藏 / 历史 / 大会员 / 创作中心 / 投稿 · 四类回退 / 主题 / reduced-motion ·
  5 Tab 统一 Pluma 面板（唯一实例、沉浸单实例）· **Segmented / Slider 维持 R4**（按用户 01:51 裁决，本轮未改原状）。
- **自测 / 证据**：`.tmp/showcase-r6/pilot/r6-check.cjs`（173 断言，0 失败）+ `r6-check-results.json`；截图 `pilot-shots/`；
  改前 / 改后对照与门禁记录见 `.tmp/showcase-r6/evidence/README.md`；旧 QA（1187）迁移由 QA 在 `.tmp/showcase-r6/qa-final/` 完成。

## Round 5 · 竖向入口 + 投稿 · 首页结构 · 统一 Pluma 扩展面板（历史记录；Round 6 已在其上迭代）

> ⚠️ 以下为 Round 5 当时口径（首页头图 / Hub / 推广位 / 动态内容模式 / 9 字段等），现行口径见上方 Round 6 与
> 「Preview 控制面板与本地场景」小节。

> 口径不变：网页近似 · main 快照 `797f6c2` · release `v0.9.5-rc06`；场景增强（本地模拟，不连接 B 站）。
> 增量研究 / 架构 / 自测证据见 `.tmp/showcase-r5/01-research-prd.md`、`02-architecture.md`、`pilot/`、`qa/`（自测副本）与 `evidence/`。
> **用户裁决（2026-12-22）**：① Segmented / Slider 指示器「维持上一版（R4）的样子」——本轮**未改**（架构 §D 作废）；
> ② 站点导航去掉年报 / 下载客户端，回到 7 项；③ 创作中心入口维持 R4 的 tonal `Button`（不套竖排入口）。

- **顶栏（`PreviewTopNav.tsx`）**：三区不变（左 logo + 7 站点导航 / 中主伸缩搜索 / 右 `[账号更多?] → 大会员 → 消息 →
  动态 → 收藏 → 历史 → 创作中心 → 投稿 → 头像`；DOM = 视觉 = Tab）。五个账号入口统一 `button.pv-entry` 竖向
  （icon 20 在上 / label 11px 在下 gap 1）：wide 44×44 带文字，compact 起 40×44 仅图标 + `aria-label` + Tooltip；
  `pv-entry--icon`；消息红点与动态未读点（primary）6×6（wide top 3 / right 2；≤1115 top 2 / right 0；净距 4px 不压图标）。
  创作中心维持 R4：tonal `Button`「上传 + 创作中心」（wide / compact / narrow 非 tight；≤780 图标 32×32；`aria-label` 恒有、
  展开态 inset 2px primary 环）。**投稿**为新增 `button.pv-submit`：wide / compact 62×36 实心 primary 胶囊（上传 16 + 「投稿」
  13/600，`::after` 命中区 68×44），narrow / tiny 40×44 图标（`aria-label="投稿"` + Tooltip）；不入单开协调器，只打开既有投稿
  Dialog（`uploadOrigin='submit'` → `aria-expanded`，关闭焦点由 Dialog 归还 submit；成功 Toast「查看」仍回 `create/works`）。
- **四档阈值（`#pv-root` 宽，`>=` 判定）**：**wide ≥ 1116｜compact 956–1115｜narrow 672–955｜tiny < 672**；`tight ≤ 780`。
  站点可见 **7 / 3+更多(4) / 2+更多(5) / 1+更多(6)**（wide 无「更多」）；`NAV_VISIBLE` + JS 档位与 CSS `@container pv`
  （1115 / 955 / 780 / 560 / 464 / 420，全部置于 `preview.css` 末尾）同阈值。搜索主伸缩：base `flex 1 1 220px; min 200;
  max 280`；≤780 `1 1 140px; min 170; max 220`；tiny 压缩 32（展开 min 96；≤464 降 0）。**实测搜索宽**（Edge）：
  1920 279.5 / 1440 255.5 / 1116 251.5 / 1280 241.5 / 956 237.5 / 955 280（封顶）/ 704 220 / 672 213.25 / 560 toggle 32；
  wide 下界余量 9.5px（1116 搜索 251.5 ≥ 200）。入口实测：wide 44×44（五入口）+ 创作中心 106×32 + 投稿 62×36 + 头像 32；
  compact 40×44 ×5 + 创作 106×32 + 投稿 62×36；narrow ≤780 创作 32×32、投稿 40×44。
- **首页结构（`PreviewHomeParts.tsx` + `PreviewSurface.tsx`）**：内容流 = 顶栏 → Banner → Hub → 推广位 → 计数行（计数 + 换一换）
  → 骨架 / 空 / 错 / 卡片流（+ `#pv-root` 右下绝对定位的边缘小工具）。
  - **Banner**（`preview-banner`）：token 渐变 + eyebrow / 标题 / 副文 / CTA「查看专题（模拟）」/ 关闭钮（`preview-banner-close`）；
    `min-height 148 / ≤780 112`，自然高 151.63 / 134.63；关闭 = 会话 `bannerDismissed` + 6s 撤销 Toast；`pv-show-banner`
    （preview-store）持久开关；beautify off 不渲染；右侧留出折叠 Pluma 胶囊安全区（padding-right 144、关闭钮 right 100，
    与胶囊不相交）。
  - **Hub**（`preview-hub`）：左「动态 / 热门」主切换（`preview-mode-dynamic` / `preview-mode-hot`，aria-pressed，真筛选：
    `mode` 与频道 / 搜索 AND；仅在 dynamic 计数追加「· 动态」；切换走 320ms 骨架；`onShowAll` 重置 channel/query/mode/seed）；
    中 21 分区网格（`preview-channels` aria-label 分区、`#pv-channels-grid`、折叠 12 +「更多/收起」`preview-channels-more`
    aria-expanded/controls；展开 21 项无内部滚动，hidden 不可聚焦；旧 12 testid 原样）；右快捷链接 6 项
    （`preview-quick-links`，`preview-quick-link-*`，点击 Toast；`pv-show-quicklinks` 或 beautify off 或 ≤780 隐藏）。
  - **推广位**（`preview-promo`）：`pv-clean-promo` 开 → 不渲染；「了解」→ Toast；beautify off 回朴素描边条。
  - **换一换**（`preview-shuffle`）：`rotateVideos(list, seed)`（grid 6 / compact 2 轮转，wide 不变；默认 seed 0 原序）；
    count / ID / testid 不变；点击 Toast + `preview-shuffle-live` sr-only 播报 + `data-spin` 360ms 自清（motion off / reduced-motion
    无动画）；仅 ready 且 >1 条可用；query / channel / mode / demoState / onShowAll 重置 seed。
  - **关注标记**：`PREVIEW_FOLLOWED_IDS`（v02/v05/v06/v08）→ `preview-card-followed-*`「已关注」（wide 在 UP 名前；grid / compact
    `.pv-meta` 首项）；只读；`data-pv-clean-follow=on` 隐藏；时长角标原样保留。**画质徽章**：`pv-quality-enable` 开 → wide 卡
    `preview-quality-badge`「1080P+（演示）」。
  - **边缘小工具（P1）**：`preview-edge-tools`（`preview-back-top` 仅在 `.pv-content.scrollTop > 240` 显示，rAF 节流，平滑/auto
    按 motion + reduced-motion；`preview-feedback` → Toast「已收到反馈（本地模拟，不发起真实提交）」）；不是第二个面板。
  - 首屏实测：1440 首卡 top 487.62（Banner 151.63 + Hub 120 + promo 40 + resultbar 32）；1024×768 442.62；560 476.63；无横溢。
- **统一 Pluma 扩展面板（`PreviewPanel.tsx`）**：全页唯一 `FloatingPanel`（title「Pluma」/ icon sparkle / 宽 336 /
  `data-panel-kind="pluma"` / collapsedLabel「打开 Pluma 面板」/ panelLabel「Pluma 扩展面板」/ `preview-panel` / v3 key /
  dock top 72 right 16 / surface glass / defaultOpen false / 外点不关 / reset-pos 保留）。**5 Tab**：画质 → 净化 → 显示 →
  账号 → 诊断（自写 tablist + tabpanel，roving ←→ / Home / End，5 个 panel 常驻 DOM 以 `hidden` 切换）；默认**显示**；
  `activeTab` 提升到 `BilibiliPreview`（关闭→重开重置 display；普通↔沉浸保留当前 Tab）。
  - 显示 Tab = 首页外观（`pv-beautify` / `pv-radius` / `pv-bg-alpha` / `pv-hover` / `pv-motion` / `pv-theme`）+ 材质与回退
    （`pv-material` / `pv-fx-fallback` + `pv-fx-hint` + `pv-fx-retry`）+ **首页结构**（`pv-show-banner` / `pv-show-quicklinks`）+
    `pv-reset`（只重置 preview-store 9 字段 + Toast「已恢复默认设置」，不动 pluma store）。
  - 画质：`pv-quality-status` / `pv-quality-route`（`-name` / `-latency` / `-routes`）/ `pv-quality-badges`（4K / 1080P+ / HDR）+
    `pv-quality-enable`（真联动宽卡徽标，持久化）。净化：`pv-clean-promo` / `pv-clean-follow`（写 `pluma.showcase.pluma-panel`，
    即时联动）；账号：`pv-account-card` / `pv-account-status` / `pv-account-growth` + 免责声明 + `pv-account-goto-display`（切显示）；
    诊断：`pv-diag-list` 5 行（`pv-diag-tokens` / `pv-diag-fx[data-state]` 真实随 fxFallback / perf / 全局回退 /
    `pv-diag-theme` 随主题 / `pv-diag-keyboard` / `pv-diag-network`），无网络请求。
  - 视觉：`.pv-stage .mx-float__body { padding:0; overflow:hidden; flex column }`，`.pv-pluma__tabs` 固定、`.pv-pluma__panes`
    唯一滚动；分组卡片 `pv-ctl__group`（surface-elevated r16 pad 8 12）；状态胶囊 `.pv-status`；Tab 选中 primary-soft /
    primary-text；删除旧的玻璃 fg 两处文字覆盖；`.pv-ctl .mx-seg*` 圆角覆盖按 R4 原样恢复（16 / 13）。
  - **沉浸可用（单实例 Portal · 方案 A′）**：`BilibiliPreview` 持唯一 `PreviewPanel`，稳定 `div.pv-panel-slot` 由 layout effect
    在普通 / 沉浸两个 stage 的 `.pv-panel-host` 间 `appendChild` 搬移（DOM 不重挂、`[data-testid=preview-panel]` 恒 1、open /
    位置 / Tab 保留）；`activeStageRef` 随视图切换；首帧先落 slot 再挂 portal（保证 FloatingPanel 的 stage 测量拿到已挂载的
    stage）。`PreviewImmersive` 新增 `escSuspended={panelOpen}`：面板开时 Esc 先收面板、第二次 Esc 退沉浸；默认 dock（top 72）
    在沉浸关闭钮（底 62）下方不重叠；关闭钮 z 在 stage 层叠上下文之上始终可点。blur：面板展开 +1（与 R4 同），新元素 0。
  - 持久化：`pluma.showcase.preview`（9 字段：旧 7 + showBanner + showQuickLinks；旧 JSON 缺字段自动补 true）、
    `pluma.showcase.pluma-panel`（qualityDemo / cleanPromo / cleanFollow 默认 false）、v3 面板位置/开合（不变）。
- **自测 / 证据**：`.tmp/showcase-r5/pilot/`（T01–T02 自测脚本 + 实测 JSON）、`.tmp/showcase-r5/qa/`（旧 QA 副本 + 迁移迁移自测）、
  `.tmp/showcase-r5/evidence/`（改前改后截图 / 面板 5 Tab / 沉浸 / 顶栏三档）、`.tmp/showcase-r5/pilot-shots/`。

## Round 4 · 悬浮导航五入口 · 三区响应 · 本地模拟面板（历史记录；Round 5 已在其上迭代）

> 口径不变：网页近似 · main 快照 `797f6c2` · release `v0.9.5-rc06`；场景增强（本地模拟，不连接 B 站）。
> 增量研究 / 架构 / 自测证据见 `.tmp/showcase-r4/01-research-prd.md`、`02-architecture.md`、`pilot/` 与 `engineer/`。
> ⚠️ 本节为 R4 当时记录：R5 已把阈值 684 → 672、站点回到 7 项（可见 7 / 3+更多 / 2+更多 / 1+更多）、账号入口改竖向
> 5 个 + 新增投稿、控制中心升级为 5 Tab 统一 Pluma 面板并可在沉浸内使用——当前口径以「Round 5」与「Preview 控制面板与
> 本地场景」两节为准。

- **三区 IA（`PreviewTopNav.tsx`）**：左 = logo + 站点导航（可见项 + 「更多」）；中 = 可伸缩搜索（`<684` 才压缩为
  图标内联展开）；右 = `[账号更多?] → 大会员 → 消息 → 动态 → 收藏 → 历史 → 创作中心 → 头像`。四个账号入口是同一个
  `button.pv-entry`（宽档 `icon + 简短文字`，大会员 crown 琥珀强调；compact 起同一元素加 `.pv-entry--icon` →
  32×32 仅图标 + `aria-label` + Tooltip）；创作中心是同一个 tonal `Button`（「图标 + 创作中心」↔ ≤780 图标档，
  `aria-label` 恒有）；未读点 6×6（top 2 / right 2，不压 18px 图标路径）；头像 32（+ml 4）。
- **四档阈值（`#pv-root` 宽，`>=` 判定）**：**wide ≥ 1116｜compact 956–1109｜narrow 684–955｜tiny < 684**；
  `tight ≤ 780`（gap 8 / 站点项 pad 6 / 搜索 basis 96·max 180 / 创作中心图标档）；logo 文字隐藏 ≤ 464；内容内距 12 ≤ 420。
  CSS `@container pv` 断点 780 / 560 / 464 / 420 与 JS 同步；`.pv-topnav max-width` **1120**（1440 stage 1120 → nav 1096；
  1024 沉浸 stage 992 → nav 968）。导航项 7 / 7 / 4+更多 / 2+更多；「更多」仅 narrow / tiny 渲染。
- **单开协调器（`PreviewSurface`）**：`openEntry`（9 槽位：vip / msg / dynamic / favorites / history / create / avatar /
  navMore / accountMore）+ `createView`（menu / works / stats）+ `uploadOpen`；点同一入口收起、点另一入口直接替换
  （旧弹层 closing 150ms、`pointer-events: none`，稳定态 `[data-state=open]` 恒 ≤ 1）；账号更多 = 组开关
  （4 项菜单：大会员 / 动态 / 收藏 / 历史；打开子面板时锚点 = 账号更多按钮）；narrow / tiny 四账号入口不再直出按钮。
  档位变化关闭「锚点会卸载 / 切换」的弹层（navMore / accountMore 变宽 / 四账号入口跨 956 边界）并做焦点保护
  （accountMore ↔ vip）；msg / avatar / create 元素常驻不关（Popover rAF 重锚定）；搜索展开先收弹层；沉浸 = 重挂载全清。
- **两层关闭顺序与焦点**：面板行 → 详情：`anchor.focus()` → 关面板 → 开 Dialog（Dialog 的 previous 捕获入口按钮；
  Esc 一次只关 Dialog → 焦点回入口按钮；窄档回账号更多）；删除 / 取消收藏面板保持打开，焦点 rAF 迁到下一行主按钮 →
  上一行 → 空态主按钮；撤销 Toast 只恢复数据、不动焦点。**Toast 区域（`.mx-toast-region`）不参与 Popover outside 判定**
  （`lib/modal.ts`：点「撤销」不关闭正在操作的面板）。创作：菜单 → 子面板同 Popover 换内容（`[data-autofocus]` 返回按钮）；
  菜单 / 子面板 → 投稿 Dialog：先 `focus(创作按钮)` → 关面板 → 开 Dialog；投稿成功 Toast「查看」→ 打开内容管理。
- **五入口面板（`PreviewEntryPanels` / `PreviewCreateFlows`，共用外壳 `.pv-panel*`）**：
  - 大会员（glass 280，`pv-vip-popup`）：模拟状态 + 成长值 120 + 3 权益 + 每日签到（+5，一次性禁用）+ 续费（仅 Toast）；
  - 动态（glass 340）：`PREVIEW_DYNAMIC` 4 条（引用 `PREVIEW_VIDEOS`，标题同源）→ 行点击开详情；
  - 收藏（glass 340）：种子 `['v02','v06']` + Set 迭代序；取消收藏 = 详情同一 toggle（6s 撤销）+ 空态（去首页看看 / 关闭）；
  - 历史（glass 340）：今天 / 昨天分组（种子 v02 42% / v05 100% / v06 65% / v09 100%）+ 4px 进度条 + 进度文案
    （刚开始看 / 看到 n% / 已看完）+ 删除单条 6s 撤销（原 index 插回）+ 清空（演示）撤销 + 空态；任意入口打开详情都
    `upsertHistory`（已有保留进度并置顶今天，无则 0%）；与收藏 / 详情交叉联动；
  - 创作中心（同一 `pv-create-popup`）：菜单（tint 248，role=menu，3 项带说明：视频投稿 / 内容管理 / 创作数据）↔
    内容管理（glass 360，草稿新→旧 + 已发布 3 + 空草稿入口）↔ 创作数据（glass 360，2×2 模拟指标；投稿 = 3 + 草稿数）；
    视频投稿 Dialog（solid 520：标题必填 ≥2、简介 ≤120、分区 Select `elevated` 902 压过 Dialog layer；校验失败
    aria-invalid + 行内 error 并聚焦首个错误字段；提交 → 草稿 `draft-N` 前插 `session.drafts` + Toast「已保存为本地模拟
    草稿」+「查看」；无 file input / 无网络 / 无上传措辞）。
- **材质 / 预算**：新面板统一消费 `.mx-glass-surface` / `.mx-tint-surface`（`preview.css` 不写 `backdrop-filter`）；
  玻璃入口面板 = vip / dynamic / favorites / history / works / stats（单开，`+1`；稳定态 ≤ 4，closing 150ms 瞬态不计）；
  tint 菜单 = create / navMore / accountMore（`+0`）；投稿 / 详情 Dialog solid（`+0`）；`elevated`（z 902）= Dialog 内
  Select + 沉浸内入口弹层与 Tooltip；回退走 `mx-force-solid` / token 重绑（0）。
- **沉浸**：1024×640 stage 992 → compact（nav 968 / inset 12）；入口弹层与 Tooltip `elevated` 902 不被 `.pv-immersive`（900）
  盖住；`.pv-immersive .pv-topnav { padding-right: 48px }` 给右上关闭钮留安全区（不压头像，nav 宽 / inset 不变）。
- **自测**：`.tmp/showcase-r4/engineer/`（脚本 + 结果 JSON + 说明）与 `.tmp/showcase-r4/engineer-shots/`（浅 / 深多视口与
  五入口展开态截图）；改前截图见 `.tmp/showcase-r4/baseline-shots/`。

## Round 3 · 柔光玻璃与桌面悬浮布局（Round 3 新增）

> 口径不变：网页近似 · main 快照 `797f6c2` · release `v0.9.5-rc06`；不写「完整还原 / 等价」。上游
> `GlassTopAppBar` 是整宽顶栏（无胶囊），「舞台内悬浮胶囊导航」为本项目设计决定（只借用 52dp 高度与玻璃语汇）。
> 本轮无新增上游证据（沿用同一 ref）；增量研究 / 架构见 `.tmp/showcase-r3/01-research-prd.md` 与 `02-architecture.md`。

- **导航定位 = 方案 B 滚动容器内 sticky**：`header.pv-topnav` 移入 `div.pv-content` 作为首个子项（`nav.pv-channels`
  紧随其后）；`#pv-content` 仍是唯一滚动容器（`#pv-content` / `preview-content` 不变）；`position: sticky` 只相对
  `.pv-content` 的 scrollport 吸附，**不 fixed 到窗口**（滚 `.mx-content` 时随舞台整体滚走）。
- **几何变量（preview 本地，仅声明在 `.pv-root`）**：`--pv-nav-top: 12px`、`--pv-nav-h: 52px`、
  `--pv-nav-clear: calc(top + h + 12px)`（76）；beautify off → `top: 0` / `clear: 52`。导航：
  `width: calc(100% + 8px)` + `max-width: 1120px` + `align-self: center` = `min(stageW − 24, 1120)`（12px 四周留白），
  `border-radius: 24px`、`padding: 0 12px`、`z-index: 5`（< `--mui-z-float` 500）、无 transition；
  `.pv-content { scroll-padding-top: var(--pv-nav-clear) }` 是唯一焦点 / `scrollIntoView` 保护。
- **beautify off 朴素基线**：同一 sticky 位，`top: 0`、全宽（`margin: 0 −16px`）、r0、`--pv-base-surface` + 1px 底边、
  无阴影、`--mui-mat-glass-filter-toolbar: none`（变量重绑，不写字面量 none）；高度恒 52 → 切换零跳变。
- **材质分配**：导航固定柔光玻璃 `backdrop-filter: var(--mui-mat-glass-filter-toolbar)`（blur 20；浅 saturate 1.8 /
  深 1.6），**不受 `data-pv-material` / `--pv-bg-alpha` 驱动**；`pv-material` 只控 `.pv-card`：solid / tint（无 blur）/
  glass（**仅 wide 卡 1 张真 blur**，其余 tint 近似）。**删除 hover 真 blur**（hover 只抬升阴影 + 位移，`backdrop-filter`
  不进 transition）；导航文字 `--mui-mat-glass-fg(-muted)`；搜索井 tint；频道 chip 仍 elevated 实色。
- **blur 预算（`#/preview`，beautify on）**：默认 1（仅 nav）→ 展开控制中心 2 → `pv-material=glass` 3（+ wide 卡）→
  hover 任意卡仍 3 → + 任一玻璃入口面板（msg / avatar / 大会员 / 动态 / 收藏 / 历史 / 内容管理 / 创作数据，单开）4；
  tint（「更多」/ 账号更多 / 创作菜单）与投稿 Dialog 不增；beautify off / manual / 性能 /
  `html[data-fx=solid]` = 0。回退时导航几何零跳变、文字仍可读。closing 150ms 瞬态（旧面板仍带玻璃类名）不计，按稳定态 ≤ 4 验收。
- **控制中心入口（D-3）**：默认 dock 改到**舞台右上、导航下方**（`defaultPlacement="top-right"` + `dockTopOffset={72}`
  → `x = stageW − 16, y = 72`；胶囊 106×40、tint 无 blur、beautify 面积 0.56–0.89% ≤ 2%、与 nav 不相交）；
  展开面板 `maxHeight = stageH − 72 − 8 = 600`，自然高 592（`.pv-stage .pv-ctl { padding: 1px 0 }`）；
  持久化 **`pluma.showcase.float.preview-panel.v3`**（旧 v2 / v1 不读不删）；重置位置回新 dock。
- **弹层锚定与透明遮挡**：`Popover.place()` 经 rAF 合并（scroll / resize 每帧最多 1 次），
  `desiredH = max(offsetHeight, scrollHeight)` 做翻转/落点决策（不受 maxHeight 截断耦合），锚点缺失或与视口交集
  < 50% → `onClose()`（焦点按现规则归还），新增可选 `id`；closing 期统一 `pointer-events: none`
  （`.mx-popover` / `.mx-menu--context` / `.mx-float[data-open='false'] .mx-float__inner` / `.mx-dialog` / `.mx-sheet` /
  `.mx-scrim` / `.mx-toast[data-leaving]` / `.pv-immersive`，含子元素兜底）→ 关闭窗口内点击不被吞。
  `ContextMenu` 不做滚动跟随（已知项，仅 closing 不拦截）。
- **容器查询 × 容器测量（双轨）**：`.pv-stage { container: pv / inline-size }`；`preview/preview-layout.ts` 用
  ResizeObserver 量 `#pv-root` → `data-pv-w`。
  - CSS `@container pv`：780（nav gap 8 / item padding 6 / 搜索 96–180 / 频道行右端让位胶囊 122）· 560（gap 6 /
    wide 卡纵向 + 封面 100% / grid 160）· 464（logo 文字 sr-only + `.pv-nav` 可横滚兜底，绝不裁切）· 420（内容内距 12）；
    删除旧 `@media (max-width: 860px)`。
  - JS 四档（R4 定稿：≥1116 wide / ≥956 compact / ≥684 narrow / <684 tiny）：导航项 7 / 7 / 4+更多 / 2+更多
    （narrow / tiny 才渲染「更多」菜单：`preview-nav-more` / `preview-more-menu` / `preview-more-item-<id>`，tint 无 blur、
    键盘 ↑↓/Home/End/Enter/Esc/外点、焦点归还、`aria-current="page"`）；仅 tiny 搜索压缩为图标内联展开
    （`preview-search-toggle`、展开时 `data-search-open` 隐藏 nav 让出整行、Esc 两段 / 焦点离开空词收起）；
    占位符仅 wide 用全文「搜索视频、UP主」，其余短「搜索视频/UP」。
- **已知量测说明**：导航宽度未达 `max-width: 1120px` 时，`.pv-content.scrollWidth = clientWidth + 4`（nav 为拿到
  12px 舞台留白对称外扩 4px 进入内容 box；`overflow-x: hidden`，`scrollLeft` 恒 0，无可见横向滚动）；nav 达 1120 后相等。

## 三类语义材质与回退（Round 2 新增）

- **Token 唯一来源** `src/ui-kit/tokens.css`（通用 `--mui-*`；Showcase 专属 `--pv-*` / 样张素材色 / fx 回退在 `design/preview-tokens.css`）：
  `--mui-mat-solid-*`（实色）/ `--mui-mat-tint-*`（轻透）/
  `--mui-mat-glass-*`（柔光玻璃）light / dark 各一套；共享 `--mui-mat-glass-filter-toolbar|surface`、
  `--mui-mat-*-edge`、`--mui-mat-sample-*`（样张素材色）；旧 `--mui-glass-*` / `--mui-color-glass-*` 保留为
  `@deprecated` alias（全仓零消费者）。对比度手算表与数值注释写在 tokens.css 内。
- **`backdrop-filter` 白名单**：只有 `src/ui-kit/*.css`（floating / glasspop 等）、`preview/preview.css`、`sections/foundations.css`，且一律
  `backdrop-filter: var(--mui-mat-glass-filter-toolbar|surface)`（唯一例外：`.mx-force-solid` 用 `none`）。
  取值：工具栏 blur 20px / saturate 1.8（暗 1.6）；面板 / 菜单 / Glass Dialog / 样张 blur 24px / saturate 1.6
  （不取上游 60dp，桌面成本 + 视觉，差距表已记）。
- **预算（Round 3 起）**：Preview 默认（solid + 收起）**1（仅 nav）**；控制中心展开 2；`material=glass` 时
  + wide 卡 1 = 3（hover 不再新增）；+ 消息弹层 / 头像 = 4（同页上限）；「更多」/ 创作菜单（tint）不增；
  beautify off / 任一回退 = 0。Surfaces 样张 1；Overlays Glass Dialog 打开时 +1；不给正文 / 滚动列表卡加 blur。
- **回退 4 触发 + 调试**（全部属性选择器重绑 token，零 `!important`）：
  - 不支持 `backdrop-filter` → `html[data-fx-fallback="unsupported"]`（`lib/fx.ts`，`CSS.supports`）；
  - 系统「减少透明效果」→ `html[data-fx-fallback="reduced-transparency"]`（`matchMedia` + `change`；
    不支持该 media 的浏览器自然跳过，由 `@supports` + 手动开关 + 性能探针兜底）；
  - 性能受限 → `#pv-root` 与 `.pv-stage` 的 `data-pv-fx-fallback="performance"`（`lib/fx-perf.ts`：仅在存在生效
    glass 表面时，滚动期 rAF 帧间隔滚动均值 > 28ms×30 帧触发；不持久化；`pv-fx-retry` 重试并冷却 5s）；
  - 手动 #8「强制实色」→ `data-pv-fx-fallback="manual"`（持久化进 `PreviewSettings.fxFallback`）；
  - 调试逃生舱 `html[data-fx="solid"]`（纯 CSS）。
  回退时 `backdrop-filter` 计算值为 `none`、玻璃 / 轻透变量解析为实色；Preview 级回退时 Portal 弹层由
  `mx-force-solid` 类兜底（Portal 不继承 `#pv-root` 的 token 重绑）。
- **透明度 / 材质解耦**：`--pv-bg-alpha` 只进 `#pv-root` 背景 `color-mix(in srgb, page α, transparent)` 与壁纸透出；
  卡片只读 `#pv-root[data-pv-material=solid|tint|glass]`（旧 `data-pv-glass` 已删除）。

## 动效与浮层

- Dialog / BottomSheet / Popover / ContextMenu / Tooltip / Toast / FloatingPanel / 沉浸全部改为 **state 驱动
  transition**（`@starting-style` 进场 + `[data-state='closing']` 退场）；`usePresence` 由 `transitionend`
  （opacity / transform）或 `motionDuration(exitMs) + 50ms` 兜底卸载 → 反向 / 连点自然中断；新增
  `--mui-dur-dismiss: 120ms` 并并入 `html[data-motion='off']` 与 `prefers-reduced-motion` 两处归零清单。
- 关键帧只保留 Motion 区一次性演示（`mx-dialog-in` / `mx-float-in` / `mx-scrim-in`，定义在 overlay.css 与
  foundations.css）与骨架呼吸（`mx-shimmer` / `mx-spin` / `mx-indeterminate`）。
- 关闭策略：可固定面板（Preview 控制中心）外部点击不关、ESC 恒收起到胶囊；临时菜单 / 弹层外部点击 + ESC；
  模态 ESC / 遮罩；沉浸查看无遮罩、ESC / 关闭按钮、焦点回入口。遮罩 / 焦点陷阱 / ESC 栈沿用 `lib/modal.ts`。

## Preview 控制面板与本地场景（场景增强）

- **统一 Pluma 扩展面板**（`preview/PreviewPanel.tsx`，Round 5 起）：默认收起为右上胶囊「Pluma」（dock 在导航下方：
  right 16 / top 72、tint 无 blur、40 高）；展开为 336 宽柔光玻璃面板（blur 24，内高 ≤ 600，5 Tab 默认「显示」）；
  header 有「重置面板位置」`preview-panel-reset-pos` 与「收起」；持久化 `pluma.showcase.float.preview-panel.v3`（旧 v2 / v1
  不读不删）。显示 Tab：首页外观（`pv-beautify` / `pv-radius` / `pv-bg-alpha` / `pv-hover` / `pv-motion` / `pv-theme`）+
  材质与回退（`pv-material` / `pv-fx-fallback` / `pv-fx-hint` / `pv-fx-retry`）+ 快捷入口组 `pv-group-quicklinks`
  （仅 `pv-show-quicklinks`：控制「分区」浮层中的快捷入口，专栏 / 活动等 6 项）+ `pv-reset`（重置 preview-store 8 字段 +
  Toast「已恢复默认设置」）。净化 Tab = `pv-clean-duration`（隐藏封面时长角标）+ `pv-clean-follow`（隐藏关注标记），写
  `pluma.showcase.pluma-panel`（3 字段：qualityDemo / cleanDuration / cleanFollow）；画质 Tab 的 `pv-quality-enable` 联动宽卡
  徽标；账号 / 诊断本地演示。**沉浸模式下同一单实例面板仍可用**（Esc 两段、不压关闭钮）。
- **场景增强（全部为本地模拟数据、不连接 B 站；与原任务已覆盖项分开声明）**：
  - 搜索：可输入（过滤标题与 UP 主）、清除按钮、无结果两恢复路径（清除搜索 / 查看全部）、Esc 只清搜索不关面板；
    <672 压缩为图标内联展开（Esc 两段：先清词再收合；焦点离开空词收起）；
  - 分区 × 搜索 AND：20 分区在「分区」浮层网格内（`preview-channel-${id}`，选中态 `aria-pressed` + `data-active`，320ms loading
    自动收敛）并与搜索 AND；计数行 `aria-live`（`共 N 条 · 频道「X」· 搜索「q」`）；空态「查看全部」回全部 + `homeDefault='all'`；
  - 默认组：热门 / 全部（`homeDefault` 选择态，不参与过滤）；快捷入口 6 项（浮层「快捷入口」组，Toast「模拟：打开「label」…」）；
  - 首页内容：结果条（计数 + 换一换；`padding-right: 112px` 避让折叠的 Pluma 胶囊）、换一换（确定性轮转，6 次回默认）、
    关注标记（净化可隐藏）、画质徽章（画质开关联动）、边缘小工具（回顶 / 反馈）；首卡 top 128（beautify on）/ 116（off）；
  - 视频详情：三布局卡片鼠标 + Enter / Space 打开；标题（全量）/ UP / 播放 / 弹幕 / 时长 / 频道 / 简介；
    稍后再看 / 收藏双 toggle（`aria-pressed`）+ 6s 撤销 Toast；关闭焦点回原卡；
  - 入口弹层（单开协调器 10 槽位：消息 / 头像 / 站点更多 / 账号更多 / 大会员 / 动态 / 收藏 / 历史 / 创作 / 分区浮层）：
    大会员（模拟状态 / 权益 / 签到 / 续费 Toast）、动态（4 条 UP 更新 → 详情，打开即清未读点）、收藏（种子 2、取消 + 6s 撤销、
    空态、与详情 / 头像计数同源）、历史（今天 / 昨天分组、进度条、删除 / 清空撤销、空态、打开详情自动 upsert）、创作中心
    （菜单 → 视频投稿表单 / 内容管理 / 创作数据，草稿存会话）；消息 GlassPopup（3 条通知 + 全部已读）、头像玻璃 Popover
    （昵称 / 稍后再看 / 收藏计数 / 会话说明）保留；导航 activeNav + `aria-current` + `aria-live` 模拟说明，窄舞台收纳进「更多」菜单
    （`aria-current="page"`）；投稿按钮（Round 5）打开同一投稿 Dialog；
  - 四态状态机：ready / loading / empty / error（重试链路）+ 场景演示条（stage 下方，不进面板；loading 固定 320ms
    自动收敛，避免长时间假加载）+ 壁纸渐变 / 纹理切换；
  - 沉浸查看：Portal 全屏 `role=dialog`、`#pv-root` 唯一、`100vw×100vh`（inner max-width 1480）、ESC / 关闭按钮、
    焦点回入口、会话状态保持、沉浸内可用唯一 Pluma 面板（单实例 portal 搬移，不重挂）；
  - 长标题 / 长 UP mock：v03 标题 ≥44 字、v07 UP 名 ≥18 字，用于三布局截断与详情全量验证。
- 会话态（搜索 / 频道 / 默认组选择态 / 换一换种子 / 导航 / 稍后再看 / 收藏 / 历史 / 大会员成长值与签到 / 投稿草稿 /
  演示状态 / 壁纸 / 详情 / 沉浸 / 动态未读 / 面板当前 Tab）**不持久化**；显示域设置（8 字段）持久化
  `pluma.showcase.preview`（旧数据缺字段自动容错补默认；已退役键忽略），画质 / 净化（3 字段）持久化 `pluma.showcase.pluma-panel`。

## 展示壳与布局

- **ShowBlock meta 折叠**：`{id}-meta-toggle`（`aria-expanded`，摘要「参数 n · Token m · 依据」）+ `{id}-meta`
  （`hidden` 保留 DOM → 旧 QA 的 `querySelector` 计数断言继续成立）。
- **Surfaces**：`surfaces-material` 样张（3 材质 × 4 背景，`mat-bg` 切换，`mat-card-*` / `mat-contrast-note`）。
- **圆角 / squircle**：面板 `clamp(16, --pv-card-radius, 24)`；分段控件 16（指示器 / 子项 13）；详情内嵌 24 / 行 16；
  玻璃菜单 24 / 项 16 / 按压底 15；`@supports (corner-shape: squircle)` 只给 r ≥ 12 表面（不支持则圆弧）。
- **Overlays** 新增第 8 块 `overlays-glass-dialog`（`glass-dialog`、`glass-dialog-open-button`、`glass-dialog-close`、
  `glass-dialog-btn-tonal|primary|destructive`；全站 ShowBlock 51 → 52）。
- **Floating** 工具栏柔光玻璃（blur 20 / saturate 1.8）；面板几何为锚角模型（旧三种 placement 的 rect 不变）。
- **侧栏**：`@media (max-height: 745px)` 才允许 nav 内滚 + 路由变化时 active `scrollIntoView({block:'nearest'})`
  （15 项自然高度约 738px + 余量；覆盖 125% 缩放的 1024×640 与 1152×720；768 / 800 高不命中媒体查询，
  保持 15 项一屏、scrollTop = 0）。Sidebar 的 `matchMedia` 阈值与 `shell.css` 的 `@media` 同步为 745px。

## 复用三步（未来 Bilibili 首页美化）

1. **带走令牌**：复制或打包 `src/ui-kit/tokens.css`（通用 `--mui-*`）+ `showcase/src/design/preview-tokens.css`（`--pv-*` / 样张素材色 /
   fx 回退块）。只依赖原生 CSS 变量，没有运行时依赖；
   浅色块 `:root, [data-theme='light']`、深色块 `:root[data-theme='dark'], [data-theme='dark']`；扩展 shadow 内用
   `scopeKitTokensForShadow()`（`src/ui-kit/scope.ts`）把 `:root` 重写成 `:host`。`lib/fx.ts` 可直接照搬做探测。
2. **声明主题**：在宿主元素（或 Shadow DOM 容器）上写 `data-theme="light|dark"` —— 变量全部继承，
   不依赖任何 showcase DOM。`[data-theme]` 子选择器正是为 Shadow DOM 内复用准备的。
3. **复用组件 CSS**：按需引用 `@ui-kit/*.css`（`button` / `segmented` / `field` / `selection` / `feedback` / `dialog` / `toast` /
   `popover` / `menu` / `select` / `tooltip` / `floating` / `glasspop` / `icon` / `base-lite`，全前缀、无全局
   标签选择器），含材质工具类 `.mx-glass-surface` / `.mx-tint-surface` / `.mx-force-solid`。Preview 的 `--pv-*`
   变量与 `data-pv-*` 属性（美化 / 圆角 / 背景透明度 / 悬浮 / 动效 / 主题 / 材质 / 回退）即「美化控制中心」的现成契约。

## 设计取舍与偏差（含本轮对旧限制的重评估）

- **Preview 控制面板圆角**：视频卡片 / 频道严格用 `var(--pv-card-radius)`；浮层面板用
  `clamp(16px, var(--pv-card-radius), 24px)`，避免 0px 把浮层变成直角。
- **对比度与源码保真**：填充色保持 MIUIX 原值（`primary #3482FF` 白字 3.63:1）；正文类文字用派生
  `--mui-color-primary-text` / `--mui-color-error-text`（≥4.5:1）；派生 success / warning 取 AA 可用值；
  玻璃 / 轻透内禁用 `--mui-color-text-summary`，一律 `--mui-mat-{glass,tint}-fg(-muted)`（暗色 muted α.92）。
- **SearchBar 45px**：保留 `SearchBar.kt` 源码值（非 4 的倍数），其余控件高均为 4 的倍数。
- **reduced-motion 优先**：OS 偏好通过 tokens.css 归零时长 token 全站生效；Preview 的「动效」开关只能进一步
  把预览子树归零（`transition-duration: 0s !important; animation: none !important`），不能覆盖 OS。
- **本轮重评估（旧 → 新，理由）**：
  - 顶栏 static 实色行（内容到不了导航背后）→ **滚动容器内 sticky 柔光玻璃悬浮胶囊**（12px 留白 / r24 / 1120 上限（R4 放宽）），
    内容可滚过并被玻璃采样；beautify off 回全宽实色基线。
  - 控制中心默认收起为右下胶囊（首屏不可见，D-3）→ **右上、导航下方 72**（首屏可见、与 nav 不相交）；
    dock 二次调整，持久化 key 升级 `pluma.showcase.float.preview-panel.v3`（旧 v2 / v1 不读不删）；面板自然高 608 → 592。
  - 玻璃 hover 卡真 blur（清晰↔模糊闪变）→ **删除**；glass 仅 wide 卡 1 张真 blur，hover 只抬升。
  - 弹层 scroll 同步重算 / 透明 closing 吞点击 → **rAF 合并 + desiredH 稳定翻转 + 出视区关闭 + closing pointer-events:none**。
  - 窄舞台 `overflow:hidden` 裁导航项 → **容器查询 + 容器测量四档**（更多收纳 / 搜索压缩 / 横滚兜底，不裁切）。
  - 「背景透明度」直接驱动卡片玻璃（耦合）→ **解耦**：`--pv-bg-alpha` 只管背景与壁纸透出，材质由
    `cardMaterial` 独立选择；`data-pv-glass` 删除。
  - 频道点击只切选中态 → **频道筛选 × 搜索 AND**（场景增强）。
  - ShowBlock 7 段常显信息负担重 → **meta 折叠**（默认 32px 摘要行 + 展开区）。
  - `backdrop-filter` 全站只允许 2 处 → **白名单 3 文件 + 同屏预算**（见上）。
  - 临时菜单与可固定面板共用外部点击策略 → **分策略**（控制中心外部点击不关、ESC 恒收；临时弹层外部点击 + ESC）。
  - `.mx-float` / `.mx-sheet` 常驻 `will-change` → **仅 `[data-dragging]` / `[data-snapping]`**。
- **派生 / 近似**：玻璃 blur 取 20 / 24px（不取上游 60dp）；视频详情 Dialog 取 520（上游 Dialog 420 不含 16:9 封面）；
  `prefers-reduced-transparency` 仅在支持该 media 的浏览器生效（其余由 `@supports` + 手动 #8 + 性能探针兜底）；
  性能回退是本地 rAF 帧间隔探针（非真实性能画像）。
- **路由**：hash 路由（`#/tokens`），静态产物可在任意路径 / 本地打开，刷新与深链直接恢复。
- **Bilibili 基线暗色**：PRD 只给白底基线，派生 `--pv-base-*` 暗色值，让「美化关闭」时主题切换仍成立。
- **本地存储**：`pluma.showcase.theme` / `pluma.showcase.preview` / `pluma.showcase.pluma-panel` /
  `pluma.showcase.sidebar` / `pluma.showcase.float.preview-panel.v3`（旧 v2 / v1 不读不删）；全部 try/catch，隐私模式静默降级为内存态。

## 未完成 / 后续

- 未接入真实 B 站接口与登录态（设计如此，全部为本地模拟数据；场景增强只是本地闭环，不代表完整 B 站业务）。
- 导航不做滚动进度 / 渐隐材质（对齐上游 `GlassTopAppBar` collapseRamp 的渐进带，与「克制、减少合成层」冲突，仅记为差距）；
  `corner-shape: superellipse()` 连续圆角未做（上游 `Smoothing 1f`，CSS 支持度不确定，默认不做）；
  `ContextMenu` 不跟随滚动（已知项，仅 closing 不拦截）；上游 GlassMaterial 为 20/60dp 多层混合 + 折射，
  本项目 blur 20 / 24 为网页近似，未 1:1 还原。
- P1 未做：`data-pv-density` 密度切换；头像 Popover 形变弹出（FLIP / GlassTransformPopup 近似）；卡片「稍后再看 / 已收藏」
  状态角标；搜索建议 / 最近搜索（Round 5 P1 安全变体——仅 ArrowDown 打开——本轮 deferred，不阻塞 P0）。
- 沉浸查看内不再受限：Round 5 起唯一 Pluma 面板可在沉浸内展开（Esc 两段回收）。
- Round 4 未做（P1 / P2）：收藏撤销「回原位」（当前按 Set 语义回末尾）；历史列表 PageUp/Down 翻页；草稿的编辑 / 删除；
  账号更多 / 消息菜单的 dialog 语义重评估（现保持 role=menu）；125% 系统缩放以 QA 视口等价
  （1024×640 / 1152×720）覆盖，不做浏览器 zoom 自动化。
- Round 5 取舍：按用户裁决 **SegmentedControl / Slider 维持 R4 原状未改**（架构 §D 与附录 A #11/#16 作废）；站点导航
  回到 7 项、创作中心恢复 R4 tonal Button。该轮的首页头图 / Hub / 推广位 / 动态内容模式已在 Round 6 删除，现行首卡 top
  128（beautify on）/ 116（off）、结果条 `padding-right: 112px` 避让折叠的 Pluma 胶囊（Round 6 口径见 `.tmp/showcase-r6/`）。
- 上游逐项对照与差距表见 `.tmp/showcase-r4/01-research-prd.md` §2（R2 / R3 对照见 `.tmp/showcase-r3/01-research-prd.md`）；
  Round 5 见 `.tmp/showcase-r5/01-research-prd.md` 与 `02-architecture.md`（含用户裁决后的偏差说明）；Round 6 见
  `.tmp/showcase-r6/01-research-prd.md` 与 `02-architecture.md`（分区浮层 / 结构精简 / 旧 QA 迁移台账）。

## 约束

- 无外部网络资源：无外链字体 / 图片 / CSS / 请求；封面、壁纸、头像均为内联 SVG 与 CSS 渐变。
- `showcase/src` 中 hex / rgba 字面量只允许出现在 `src/ui-kit/tokens.css`、`design/preview-tokens.css` 与
  `preview/mock-data.ts`（封面 / 壁纸 / 角标素材色，文件头已声明例外）。
- `backdrop-filter` 只在白名单 3 个 CSS 文件；`!important` 只用于 Preview 动效开关子树；`will-change` 只在拖拽 / 回弹；
  无 `any`、无 `console.log`、无 emoji 图标。
- 不改 `entrypoints/**`、`wxt.config.ts`、`src/design/tokens.css`、`package.json`；不新增根目录 md。共享 `src/ui-kit/**` 由
  Showcase 与扩展双向使用（[ADR 0056](../docs/decisions/0056-ui-kit-and-preact-in-page-ui.md)），改动需两端 `typecheck` + `showcase:build` 都绿。
