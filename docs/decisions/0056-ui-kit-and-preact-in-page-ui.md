# ADR 0056：共享 UI kit（`src/ui-kit`）+ 页内 UI 迁 Preact + MIUIX 令牌桥

- 日期：2026-12-23
- 状态：**已采纳**（用户 2026-12-23 裁决两条：① 现在就做 B-lite —— 共享 UI kit + 令牌桥 + 改 AGENTS §5.3/ADR + 顶栏/浮层/面板迁 Preact；② 颜色 / 字体 / 图标对齐 Preview / Showcase / MIUIX）
- 相关：[ADR 0054](./0054-home-preview-rebuild.md)（**部分推翻**其「方案 A 纯 DOM、不引 Preact」的实现约束；顶栏/浮层几何沿用）、
  [ADR 0055](./0055-home-beautify-v3.md)（v3 的 logo / 壁纸 / 分区浮层 / 网格 / floor / 轮播 E；其 hover 浮层在本 ADR 的 T02 交付）、
  [ADR 0053](./0053-panel-floating-control.md)（面板悬浮控件）、[ADR 0037](./0037-panel-material.md)（面板材质 `--pluma-menu-*`）
- 设计：`.tmp/home-beautify-v3/BLITE-ARCH.md`（施工级：§2 kit、§3 令牌桥、§4 文档/守卫、§6 面板、§7 任务、§8 风险）
- 影响面：新增 `src/ui-kit/**`（31 项）；`showcase/src/**`（反向 import 35 文件）；根 `tsconfig.json`、`vitest.config.ts`、`eslint.config.mjs`、`wxt.config.ts`、`showcase/{tsconfig.json,vite.config.mts}`、`scripts/{check-css-tokens,check-design-imports}.mjs`；`AGENTS.md` §5.3、`AGENTS-RULES.md`、`docs/**`；`tests/unit/ui-kit/*`

---

## 一、背景

ADR 0052 / 0053 / 0054 时代的实现约束是「页内注入纯 DOM、不引 Preact」（`AGENTS.md` §5.3 原文：「**不用 Preact**，纯 DOM 即可」）。
到 2026-12-23，`showcase/` 已把 Bilibili Preview 的组件与 MIUIX 令牌定稿成事实标准，扩展侧（顶栏 671 行 `topbar.ts` + 721 行 `topbar-css.ts`）
却要手工复刻同一套配方 —— 两份实现持续漂移，用户实测「颜色等没有对齐」。

用户裁决：**不再手抄**，抽共享 UI kit（Preact）给 Showcase 与扩展共用；页内注入 UI 改 `@ui-kit` + closed Shadow；
本轮只做 B-lite（kit 抽取 + 顶栏/浮层迁 Preact + 面板令牌对齐 + 美化 Tab 试点），面板 6 Tab 全量迁移写进分期表（§六）。

## 二、决定

### 1. `src/ui-kit/` 是叶子层（只 import `preact` 与自身）

- 位置 `src/ui-kit/`（不放 `src/shared/`：那里被 `check-boundaries.ts` 扫、禁 window/document/localStorage；kit 是 DOM/Preact 层）。
- 内容：12 个 Showcase 组件（`Icon` / `Button` / `SegmentedControl` / `Field` / `Selection` / `Feedback` / `Floating` / `Dialog` / `Popover` / `Menu` / `GlassPopup` / `ToastHost`）
  + `root.tsx`（`KitRootContext` / `useKitRoot` / `activeElementOf` / `isShadowRoot`）+ `scope.ts`（`scopeKitTokensForShadow` / `stripCssComments`）
  + `lib/{geometry,modal,storage,toast}.ts` + `tokens.css` + 按组件族拆的 CSS（`icon/button/segmented/field/selection/feedback/dialog/toast/popover/menu/select/tooltip/floating/glasspop/base-lite`）。
- **不设 barrel（`index.ts`）**：逐个文件 import，避免把 13 个组件全拖进 content script。
- 依赖方向：kit 只 import `preact` 与自身相对路径；业务层（`src/shared|core|platform`）**不得**反向 import `@ui-kit`（`check-design-imports.mjs` 守）。
- 别名 `@ui-kit/*` 接 5 处：根 `tsconfig.json` paths、`vitest.config.ts` alias、`showcase/tsconfig.json` paths + include、`showcase/vite.config.mts` alias + `server.fs.allow`、`wxt.config.ts` `alias`（并写入 `.wxt/tsconfig.json`）。
- Showcase 反向 import：`showcase/src/**` 35 个文件的 `../ui/*` / `../lib/{geometry,modal,storage,toast}` → `@ui-kit/*`；`ShowBlock.tsx` 留 Showcase（依赖 `sections/index` 的 `SectionId`）。
- `preact()` 选项统一为 `preact({ prefreshEnabled: false, devToolsEnabled: false, reactAliasesEnabled: false })`（与 showcase 一致）。

### 2. 令牌方案 A：`--mui-*` 唯一源在 `src/ui-kit/tokens.css`

- `showcase/src/design/tokens.css` 拆两半：
  - MIUIX 通用令牌（颜色 / 透明度 / 阴影 / 材质 / 圆角 / 间距 / 排版 / 动效 / 层级 / 尺寸）+ `[data-motion='off']` / `prefers-reduced-motion` 归零块 → **`src/ui-kit/tokens.css`**；
  - `--pv-*` 运行时 / 基线色 / 材质样张素材色（`--mui-mat-sample-*`）/ fx 回退块（`html[data-fx-fallback]…`）→ **`showcase/src/design/preview-tokens.css`**（只 Showcase 加载）。
- 不并入 `src/design/tokens.css`：那会把 13.6KB `--mui-*` 塞进**页面级** `<style>`（`tokens.css?raw` 全文进页面），且 `[data-theme]` 选择器会被 `scopeTokensCss` 留在页面根（只重写 `:host,\n:root`）。
- `scripts/check-css-tokens.mjs` 改多源：`TOKENS_FILES = ['src/design/tokens.css','src/ui-kit/tokens.css']`（并集 + 双 skip）；
  另补一类**运行时内联变量**（`style={{ '--mx-seg-count': n }}` / `setProperty('--x', …)`，从 `src/**/*.{ts,tsx}` 收集）——
  否则 `src/ui-kit/*.css` 进扫描范围后 `var(--mx-seg-count, 1)` 等 4 处会被误报「未定义」。

### 3. Shadow 注入与主题（T02 落点）

- `scopeKitTokensForShadow(tokensCss)`（纯函数）：先剥注释，再按表重写 —— `:root,\n[data-theme='light'] {` → `:host, [data-theme='light'] {`；
  `:root[data-theme='dark'],\n[data-theme='dark'] {` → `:host([data-theme='dark']), [data-theme='dark'] {`；`:root {` → `:host {`（含缩进版）；`:root[data-motion='off'] {` → `:host([data-motion='off']) {`。
- 顶栏 shadow `<style>` = `scopeKitTokensForShadow(--mui)` + kit CSS 子集（`?raw`，剥注释）+ `TOPBAR_CSS`；**`--mui-*` 不进页面**。
  T04 清理：shadow 内**不再**注入 `scopeTokensCssForShadow(tokensCss)`（`TOPBAR_CSS` 全 `--mui-*`，无 `--pluma-*` 引用）；页面级 style 仍由 controller 注入 `scopeTokensCssForShadow(tokensCss)`。`createTopbar` 的 `tokensCss` 入参保留并标 `@deprecated`（兼容调用/测试）。
- host 上写 `data-theme="light|dark"`（`matchMedia` + change 监听，destroy 摘除）、`data-motion` / `data-hover-fx` 沿用现有 `host.dataset`。
- 深色优先级：`:host([data-theme='dark'])` (0,2,0) > `:host` (0,1,0) 且 dark 块在后（与 Showcase `:root[data-theme='dark']` > `:root` 同构）。
- **不注入 `base.css`**（有 `html/body/#app` 规则）；只借 focus 环一条 → `src/ui-kit/base-lite.css`。

### 4. `KitRootContext`：Portal / useDismiss / activeElement 的 shadow 语义（T01 已落地）

closed shadow 下 `document` 上的监听看到的是被重定向后的 `event.target === host`，`document.activeElement` 也只是 host。新增 `KitRoot { root: Document|ShadowRoot; portalContainer: Element|null }`：

- `useKitRoot()` 无 Provider 时返回 Showcase 现状默认值（`root = document`、`portalContainer = document.getElementById('overlay-root')`）→ **Showcase 零行为变化**；
- `Portal` 读 `portalContainer`（null → 返回 null，保持「`#overlay-root` 缺失」行为）；
- `useDismiss`：`root` 是 ShadowRoot 时，在 shadow root 上挂 `pointerdown`（capture，**真实 target** 做 ignoreRefs / `.mx-toast-region` 判定），
  并在 `document` 上再挂一条（`event.target === root.host` → 忽略，其余 = 外部 → dismiss）；`root === document` 时原逻辑一字不改；
- `activeElementOf(root)` 替换 5 处 `document.activeElement`（`Popover` / `GlassPopup` / `Menu`×2 / `modal.useFocusTrap`×2）；`Dialog` 与 `Floating` 仍用 `document`（扩展不用）。
- 顶栏三分区浮层**不用** kit `Popover`/`Portal`：`.pt-nav` 有 `backdrop-filter`（fixed 后代的包含块），且 `.pt-popover` / `.pt-hoverpop` 几何已实测（PLAN v3 §6）—— 保留 `position: absolute` 在 `.pt-nav` 内。

### 5. 视觉对齐：几何保留 v3 裁决值，颜色 / 字号 / 图标改引 `--mui-*`

**表 A（shadow 内顶栏，`topbar-css.ts`）**：`.pt-nav` → `--mui-mat-glass-bg/fg/filter-toolbar/edge/shadow`；`.pt-logo` → `--mui-color-primary`；
`.pt-logo__name` → `--mui-color-on-surface`；`.pt-link` 12px/500/32 高/`--mui-radius-s`、`--mui-mat-glass-fg-muted`；hover → `--mui-color-overlay-hover`，展开 → `--mui-color-primary-soft` + `--mui-color-primary-text`；
`.pt-search` → `--mui-mat-tint-bg/fg/fg-muted`、焦点环 `--mui-color-primary`；`.pt-entry` 同 `.pt-link` 语义 + `--mui-radius-s`、大会员图标 `--mui-color-warning`；
`.pt-dot` → `--mui-color-error` + `box-shadow: 0 0 0 2px var(--mui-color-surface)`（动态点 `--mui-color-primary`）；`.pt-create` → kit `Button variant="tonal"`；
`.pt-submit` → `--mui-color-primary` / `--mui-color-on-primary` / `--mui-radius-full`；`.pt-avatar` → primary 渐变兜底；`.pt-popover` → `--mui-mat-glass-*`；
`.pt-cat__*` / `.pt-list__item` → `--mui-mat-glass-fg-muted` + hover `--mui-color-overlay-hover` + 选中 `--mui-color-primary-soft/-text`；`.pt-cat__grid` → `repeat(auto-fill, minmax(72px, 1fr))` gap 6；全部 `:focus-visible` → `--mui-color-primary`。
kit 组件动效走 `--mui-dur-*`（`host[data-motion='off']` 归零）；`.pt-*` 仍保留 `--pluma-home-motion-duration` 机制。

**表 B（页面级 B站 DOM，`css.ts`）**：卡片 / floor 标题 → `--pluma-home-card-title`（= `--mui-color-on-surface`）；元数据 / UP / 播放数 / resultbar 计数 → `--pluma-home-card-meta`（= `--mui-mat-tint-fg-muted`）；
时长角标底 → `--pluma-home-badge-bg` = `rgba(0,0,0,0.62)`（= `--pv-badge-bg`）；floor 徽标 → `--pluma-home-accent-fill-text`（`#1d5fd6`，5.74:1 AA）+ 白字；换一换 hover → `--pluma-home-accent-soft`、focus → `--pluma-home-accent-fill`。
`--pluma-accent` / `--pluma-text` / `--pluma-text-muted` **不改值**（全扩展共用；面板 74 个测试的视觉基线不动）。

**AA 取舍（用户拍板 A）**：投稿按钮（13px/600）用 `--mui-color-primary #3482ff`（与 Preview 逐像素一致，白字 3.63:1 仅过大文本）；
11px 的 floor 徽标等小字底用 `--mui-color-primary-text #1d5fd6`（5.74:1）。深色徽标实施前用对比度脚本算并写进 `css.test.ts` 注释。

### 6. 面板：本轮只做「令牌对齐（C）+ 美化 Tab 试点（B 第一步）」

6 Tab 全量迁移分期表（后续轮次）：

| 步 | 范围 | 验收 |
| --- | --- | --- |
| 0 | 壳（host / capsule / sheet 开合与拖拽 / Tab 栏 roving） | 74 文件全绿；拖拽 / roving / 层级 / `stopPropagation` 不变 |
| 1 | **美化**（试点） | 5 控件 + 恢复默认；切 Tab 往返无泄漏；事件不冒泡 |
| 2 | 画质 | 画质卡 8 状态 + 未接管/未登录态测试绿 |
| 3 | 净化 | 4 开关 + 9 分类 + 诊断二级浮层测试绿 |
| 4 | 显示 | 测试绿 |
| 5 | 账号 | 登录轮询 / 二维码 / 退出测试绿 |
| 6 | 关于 / 诊断 | 诊断 + 导出 v2 测试绿 |

每步门：`pnpm test` 全绿 + `node scripts/verify.mjs` 全绿 + 该 Tab 真机截图对照。

## 三、不做

- 面板 6 Tab 全量 Preact 重写（分期表见 §二-6）；
- 顶栏几何再调（搜索 40 高、顶栏 52 高、5 列网格等 v3 裁决值不动）；
- Showcase 视觉改版（只搬文件 + 改 import，**逐像素不变**：controls 4 文件拼接 == 原 controls.css、overlay 8 文件拼接 == 原 overlay.css、showcase 剩余 == 原对应行，**逐字节相等**）；
- 内容区（B站 DOM）任何渲染范式改动（仍是 B站 DOM + `<style>`）；
- 不碰 `src/content/ambilight/**`、`.miora` 文件、DNR / 取流 / 净化；不新增依赖 / 权限 / 消息类型 / content script。

## 四、风险与回退

| 风险 | 处置 / 回退 |
| --- | --- |
| WXT content script 打包 Preact/JSX（prefresh 注 HMR） | `preact({ prefreshEnabled:false, devToolsEnabled:false, reactAliasesEnabled:false })`；改完 `pnpm build` + 临时 `@ui-kit/icon.css?raw` 探针验证已进 `content-home.js`（验证后撤销探针） |
| vitest JSX | vitest 2.1.9 走嵌套 Vite 5 的 esbuild → `esbuild: { jsx:'automatic', jsxImportSource:'preact' }`；`.test.tsx` 冒烟先跑通 |
| Portal 逃出 closed shadow | 顶栏不用 Portal；kit `Portal` 读 `KitRootContext`，默认分支 = 现状；`popover-shadow.test.tsx` 守「portalContainer 为空 → null」与「传 shadow 内节点 → 挂进去」 |
| `check-css-tokens` 误报 | 双源并集 + 运行时内联变量；`src/ui-kit/*.css` 进扫描是故意的（拆错名会红） |
| `check-page-gate` 扫 `.tsx` | kit 里不得出现 `/video/`、`/festival/` 字面量；`topbar-data.ts` 的 `'…upload/' + 'video/frame'` 拼接不要合并 |
| 双 tsconfig 严格度 | kit 同时被根（`exactOptionalPropertyTypes` 等）与 showcase（`isolatedModules` 等）检查：不用 `?raw` import、不用 `const enum`、可选属性写 `| undefined` |
| 体积 | **T04 实测并修订**：`content-home.js` raw **151,423 B** / gzip **45,127 B**；`content-panel.js` raw 263,903 B / gzip 88,493 B → 预算修订为 **raw ≤ 155 KB / gzip ≤ 46 KB**（原 §5.5 raw ≤130KB 系 v2 时代值，T02 实测已 151.6KB；原计划「删 shadow pluma tokens 后 ≈137–140KB / 41KB」**未兑现**：`tokens.css?raw` 仍被 controller 用于页面级 style，bundle 里的 raw 字符串仍在，T04 只少 169 B raw / 104 B gz —— 删的是 shadow 运行时再注入的一份文本）。**v3.1 再修订**：新增搜索联想 / 动作代理 / 收藏双栏后 `content-home.js` raw 191,082 B / gzip 53,669 B → 预算 **raw ≤ 200 KB / gzip ≤ 56 KB**（见 [ADR 0057](./0057-home-beautify-v3-1-polish.md) §三）；**2026-12-24 再修订**：搜索结果页重构后 raw 225,448 B / gzip 57,936 B → 预算 **raw ≤ 230 KB / gzip ≤ 60 KB**（见 [ADR 0058](./0058-search-page-beautify.md) §六）；**2026-12-24 视觉审查后** raw 241,162 B / gzip 59,768 B → 预算 **raw ≤ 250 KB / gzip ≤ 62 KB**（见 [ADR 0058](./0058-search-page-beautify.md) §七）；**2026-12-24 视频详情页后** raw 270,022 B / gzip 63,404 B → 预算 **raw ≤ 280 KB / gzip ≤ 66 KB**（见 [ADR 0059](./0059-video-page-beautify.md) §六）；**2026-12-24 个人空间页后** raw 321,330 B / gzip 68,911 B → 预算 **raw ≤ 330 KB / gzip ≤ 70 KB**（见 [ADR 0060](./0060-space-page-beautify.md) §六）；**2026-12-25 动态首页后** raw 355,862 B / gzip 73,501 B → 预算 **raw ≤ 360 KB / gzip ≤ 76 KB**（见 [ADR 0062](./0062-dynamic-page-beautify.md) §六）；**2026-12-25 动态详情页后** raw 367,501 B / gzip 74,809 B → 预算 **raw ≤ 380 KB / gzip ≤ 78 KB**（见 [ADR 0063](./0063-dynamic-detail-page-beautify.md) §六）；**2026-12-25 历史记录页后** raw 392,307 B / gzip 77,543 B → 预算 **raw ≤ 400 KB / gzip ≤ 80 KB**（见 [ADR 0064](./0064-history-page-beautify.md) §六）；**2026-12-25 直播播放页后** raw 418,993 B / gzip 81,685 B → 预算 **raw ≤ 420 KB / gzip ≤ 84 KB**（见 [ADR 0065](./0065-live-page-beautify.md) §六）；**2026-12-25 直播页复查补丁后** raw 423,811 B / gzip 82,157 B → 预算 **raw ≤ 430 KB / gzip ≤ 84 KB**（见 [ADR 0065](./0065-live-page-beautify.md) §九） |
| 回退 | `createTopbar` 公开接口不变 → T02 回退 = revert 该 commit（恢复纯 DOM 顶栏）；T01 独立 commit（kit 目录 + Showcase 改 import），revert 即回原状。不做运行时双实现开关 |

## 五、验收与实测记录（T04 回填）

| 门 | 判据 | 结果 |
| --- | --- | --- |
| 静态 | `pnpm typecheck` / `lint` / `format:check` 绿；`node scripts/verify.mjs` **21/21**（`showcase` 不新增 verify 步骤；`pnpm showcase:typecheck` + `pnpm showcase:build` 作为独立必跑门） | ✅ T04：`verify` **21/21**（81.4s）；`showcase:typecheck` / `showcase:build` 绿；`node scripts/check-docs.mjs` 绿 |
| Showcase | `pnpm showcase:typecheck` 绿；`pnpm showcase:build` 成功；CSS 拆分拼接**逐字节相等**（3 条） | ✅ T01：typecheck / build 绿；3 条对账全等（`.tmp/home-beautify-v3/css-split-reconcile.txt`）；T04 复跑仍绿 |
| 单测 | `tests/unit/ui-kit/*`（scope / icon / button / popover-shadow / modal-dismiss-shadow）全绿 | ✅ T04：5 文件 **27 例**；home-beautify 286 例（含 hover-proxy 11 / hover-extract 15 / hover-popover 8）；`preact-beautify-tab.test.tsx` 7 例 |
| 反向 | `button.css` 加 `var(--mui-nope)` → `check-css-tokens` 红；`src/core` 加 `import '@ui-kit/Icon'` → `check-design-imports` 红；删默认 `portalContainer` 分支 → popover-shadow 红；dark 重写改回 `:root[data-theme='dark']` → scope 红 | ✅ T04：T01 **6/6**（`neg-check-t01.mjs`）、T02 **12/12**（`neg-check-t02.mjs`）、T03 **4/4**（`neg-check-t03.mjs`），逐条红 → 还原 → 绿 |
| 收口（T04） | 去 shadow 内 `--pluma-*` 注入；实测体积；文档（0055 / 0056 / CHANGELOG / 02-ui-spec / 04-project-structure） | ✅ T04：`content-home.js` raw 151,423 B / gz 45,127 B；`content-panel.js` raw 263,903 B / gz 88,493 B；grep `mx-btn` / `mx-icon` / `--mui-color-primary` / `pt-hoverpop` / `--pluma-home-card-title` 均在；`docs/README.md` 218 行、`AGENTS.md` 259 行（≤260） |
| 真机 | T05 矩阵：10 入口 hover、1024–1920、深浅主题、关回基线、零残留、颜色/字体/图标截图对照 | ❌ 2026-12-23 QA 不通过（见 §六；深色未模拟） |

## 六、真机验收（2026-12-23 QA 回填；首轮不通过 → 复测仍不通过 → **第三轮终验（修复轮 2 后）：通过 ✅** —— P1–P7 全部关闭；残余：CTA 文案「限时特惠」重复、隐藏 vpop 3 处 http 内联背景图（关闭美化时触发 1 条自动升级警告）、B站 match 占位偶发降级；详见 `.tmp/home-beautify-v3/qa/03-qa-report.md`）

| 项 | 判据 | 实测（2026-12-23，登录态首页 1380×1107 cw1366 浅色；bsk 0.7.0） |
| --- | --- | --- |
| 静态 / 构建 / 反向 | `verify` 21/21；showcase 门；单测 27 + 286；反向 ≥8 条 | ✅ `verify` **21/21**（89.9s）；content+design+ui-kit **2595 例**（ui-kit 27、home-beautify 286）；独立反向 **10 项**（9 项按预期红、B5 红在 `topbar.test.ts` 而非 `hover-popover.test.tsx`；恢复 sha256 一致、合跑 62 files/1159 绿）；`wxt build` 成功、manifest 前后一致、体积 151,423/45,127 B 与 263,903/88,493 B 均达预算 |
| kit 令牌桥 / 主题 | host `data-theme` 跟随系统；shadow 只用 `--mui-*`；页面级不注入 `--mui-*` | ✅ host `data-theme=light`（`motion/hoverFx` 随设置）、页面 `--mui-color-primary` 为 `''`（未泄漏）；`scopeKitTokensForShadow` 单测 3 项守门 |
| 10 入口 hover | 内容真实、移入保持、150ms 后关、Esc/外点关、与分区互斥、无 hover 入口不出浮层、console 无 `[pluma]` | ❌ **大会员**显示消息链接（`hover-proxy.ts` vip wrapper 解析成 `.right-entry__main` → 取到消息 vpop）；**历史**恒降级（原站 handler 在内层 `a.right-entry__item-trigger`，向 wrapper 派发不触发）；赛事/动态/收藏/头像冷启动可能降级（2.5s 超时，再 hover 恢复）；游戏/漫画/消息/收藏/投稿/头像内容 ✓；移入保持/150ms 关/Esc/外点/互斥/无 hover 入口 ✓；console `[pluma]` warn 2 条（降级路径）。**复测（2026-12-23）**：大会员 = 5 项特权 chip（大会员特权/热剧抢先看/会员免费看/4K超清画质/会员专属装扮，无消息链接；残余：原站状态/CTA「您的大会员已过期/立即开通…」在 `.btn-wrap > .btn-desc` 未提取）；历史 = tabs 视频/直播/专栏 + 10 条（无 warn）；10 入口 reload 后全跑均真实内容；互斥/移入保持/移出关/Esc/外点/无 hover 入口 ✓；**动态/收藏首次 hover 仍部分内容**（动态 1 条「动态」、收藏仅文件夹；无 warn，再 hover 完整）；`v3-r2-vip.png`、`v3-r2-history.png`。**终验（修复轮 2）**：大会员 = 5 chip + paragraph「您的大会员已过期 · 立即开通继续享受大会员特权」+ CTA「成为大会员 限时特惠 限时特惠」→ account.bilibili.com（文案重复=残余 R1）；reload 后首次 hover：动态 1102ms/8 links、收藏 2165ms/9 links+43 texts（8 视频+全部收藏夹）、赛事 1094ms/8 links、头像 1059ms/12 texts、历史 1071ms/10 links+3 tabs，`[pluma]` 0；hover 漫画 Mixed Content 0（本端 4 封面均 https；隐藏 vpop 3 处 http 内联背景图被 B站 异步重写=残余 R2，仅关闭美化时触发自动升级警告）；`v3-r3-vip.png`、`r3-hover-cold.json`、`r3-vpop-protocols.json` |
| 面板（T03 试点） | 6 Tab；美化 5 控件 + hint + 恢复默认；改值即生效；切 Tab 10 次无泄漏；令牌对齐 | ✅ 6 Tab；圆角 8 → 页面 r8/cover4/swipe8/floor8；恢复默认 → 16/100/true/true；美化↔画质 10 往返每次 1 tabpanel/6 tab；净化/画质无回归、主色 MIUIX 蓝；⚠️ **恢复默认后「卡片圆角」数值标签不刷新**（`BeautifyTab.tsx` onInput 直改 `output.textContent`，Preact 不更新；滑块 16 / 标签 8px）。**复测**：SliderRow 受控后 16 → 8 → 恢复默认 → slider `="16"` 且 `status "16px"`（页面 r16/cover12）✓；6 Tab 往返 10 次仍 1 tabpanel/6 tab ✓；`v3-r2-panel-beautify.png`。**终验**：同值复验通过（`v3-r3-panel.png`、`r3-panel-default.json`）；alpha 100 后已键盘恢复 11 |
| 视口矩阵 / 溢出 | 1024–1920 列数 4/5/5/5、卡片宽 232.5/230.8/262.8/355.6（±2）、gutter 16/24/24/32、无横向溢出；顶栏档位 | ⚠️ 1280/1440/1920：5/5/5 列、230.88/262.87/355.68、gutter 24/24/32、wide 7 导航 ✓；1024：4 列、compact（3+更多→4 项）✓ 但卡片 **245.0**（B站 1060 min-width）；**开启后 1280–1920 横向溢出 19–27px**（`.feed-roll-btn` right:-40 相对全宽 aside；关闭时 0）；800/600 narrow/tiny 正常、溢出为站点 1060。**复测**：`.feed-roll-btn{display:none}` 后 1280/1380/1440/1920 `scrollWidth==clientWidth`（1266/1366/1426/1906）、maxX 0，关闭美化也 0；换一换转发有效（`.roll-btn` click 0→1、首卡变化）；`v3-r2-1380.png` |
| 回归 / 收尾 | 关回基线；刷新保持；三页隔离；console；收尾状态 | ✅ 关回零残留（style/属性/宿主/resultbar、`--pluma-home-*`/`--mui-*` 不残留、原 header 回）；刷新保持 8/60/off/off；视频/番剧/直播隔离且面板美化 Tab 可用；无新增 error（B站 自身噪声 12 条）；收尾 enabled=true / 16·11·true·true / 浅色 / scrollY 0 / 面板关；`panel-float-pos` 实测 `{right:8,top:70}`（交接单写 `{8,64}`，未拖动）。**复测**：关回零残留（含 `--mui-color-primary` 页面根 `''`、off 溢出 0）；面板 6 Tab 往返 10 次无泄漏；10 入口 hover 全真实内容；console `[pluma]` **0**、无新增 error（Mixed Content 1 条来自原站隐藏 vpop 内联 background-image）；收尾 enabled=true / 16·11·true·true / pos `{8,70}` / 浅色 / scrollY 0 / 面板关。**终验**：同值复验通过；4 视口溢出 0；console `[pluma]` 1（match 占位降级，B站 偶发）、error 全为 B站 自身；收尾 enabled=true / 16·11·true·true / pos `{8,70}` / 浅色 / scrollY 0 / 面板关（`r3-state-final.json`） |

> 证据：`.tmp/home-beautify-v3/qa/`（`03-qa-report.md`、`shots/v3-*.png`、`shots/v3-r2-*.png`、`state-*.json`、`r2-*.json`、`snapshot-*.json`、`reverse-verify.{json,log}`、`verify-full.log`、`verify-r2-full.log`）。已知限制：closed shadow 内 computed 不可页面 JS 读（VOM + 截图 + 单测佐证）；深色 / `prefers-reduced-transparency` 无 bsk 模拟手段；Esc 焦点归还无法从 closed shadow 观测。
