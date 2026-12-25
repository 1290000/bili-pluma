# ADR 0053：面板入口改为 Pluma 悬浮控件（胶囊 ⇄ 悬浮面板）

- 日期：2026-12-22
- 状态：**已采纳**（用户 2026-12-22 裁决：「现有扩展的侧边贴条及其面板应像 Bilibili Preview 页面一样移入 Pluma 悬浮控件中」）
- 相关：[ADR 0033](./0033-panel-first-interface.md)（面板成为主操作界面 —— 本文**部分推翻其决定一的「形态」**，保留决定二 / 三 / 四 / 五）、
  [ADR 0048](./0048-panel-entry-on-space-subdomain.md)（面板入口扩到 `space.bilibili.com`，继续有效）、
  [ADR 0037](./0037-panel-material.md)（材质配方继续沿用）、
  [ADR 0052](./0052-home-beautify-integration.md)（同期：首页美化接入）
- 影响面：`src/content/panel/host.ts`、`src/content/panel/sidebar.ts`、`src/content/panel/dom.ts`、
  `src/content/panel/panel.ts`、`entrypoints/content-panel.content.ts`、`tests/unit/content/panel-float.test.ts`

---

## 一、部分推翻 ADR 0033 决定一（只推翻「形态」）

ADR 0033 决定一定的是「**左侧 8px 贴边条 + hover 展开 + 钉住态**」。用户 2026-12-22 裁决改为
**Preview 式 Pluma 悬浮控件**：

| | 旧（ADR 0033 决定一） | 新（本 ADR） |
| --- | --- | --- |
| 收起态 | 左侧 8px 贴边条（hover / 点击展开） | 右上角胶囊「Pluma」（**点击**展开；默认 dock `right:16, top:132`） |
| 展开态 | 贴边面板（宽 300、5 Tab） | 悬浮面板（宽 336、**6 Tab**、圆角 `--pluma-radius-float`、header 可拖拽） |
| 收起方式 | 鼠标离开 / × / 点外部 | **× / ESC**；鼠标离开**不**收起；点外部**不**收起（非模态） |
| 钉住态 | `pinned` / `isPinned()` | **整段删除**（取消 hover 收起后这个概念不存在） |

**保留**：决定二（新入口 `content-panel.content.ts` 及 `matches` 四域）、决定三（`pluma:panel-entry-enabled`
由 popup 写、content 侧挂 / 摘宿主）、决定四（只读 `storage.local`、不新增消息类型）、决定五（面板是第二写者、
读—改—写纪律）；ADR 0048 的 `space` 域继续有效。ADR 0033 本身不动（ADR 记录历史）。

## 二、DOM / class 契约与命名

保留 `src/content/panel/sidebar.ts` / `mountSidebar` / `PANEL_CSS` 三个**历史名**（4 个读源码文本的守卫测试
与 13 个测试文件引用它们；改名 = 无收益的大面积机械改动）。DOM（closed shadow 内）：

```
section.panel[data-open="true|false"][data-surface="glass"][aria-label="Pluma 扩展面板"]
├─ button.capsule[aria-label][aria-expanded][aria-controls="pluma-panel-sheet"]
│    ├─ span.capsule-icon（iconSparkle(16)）
│    ├─ span.capsule-label（「Pluma」）
│    └─ span.capsule-dot（默认 display:none；.has-update 时显示）
└─ div.sheet#pluma-panel-sheet[role="dialog"][aria-modal="false"][aria-label="Pluma 扩展面板"]
     ├─ header.sheet-head（拖拽把手，data-testid="pluma-float-header"）
     │    ├─ span.sheet-title（「Pluma」）
     │    └─ div.sheet-actions
     │         ├─ button.diag-open（仅传 onOpenDiagnostics 才渲染）
     │         ├─ button.float-reset（始终渲染，aria-label="重置面板位置"）
     │         └─ button.close（aria-label="收起面板"）
     └─ opts.body（.panel-body）或 .skeleton 占位（「尚未接入」）
```

- 状态属性：`.panel` 同时保留 class `open` 与 `data-open="true|false"`（class 给既有测试与 CSS，
  data 给样式与调试）；拖拽期间 `data-dragging="true"`（仅用于 `cursor: grabbing`）。
- `setUpdateDot(active)` 语义不变：`capsule.classList.toggle('has-update')` + `aria-label` 含「有新版本」；
  视觉为 6px 强调色圆点 + 材质层 `::before` 的 inset 1px accent ring（不给容器加 border —— D1 一层材质不叠框）。
- `ui-class-contract` 同步：`浮层壳` 删 `strip` / `strip-dot`，加 `capsule` / `capsule-icon` / `capsule-label` /
  `capsule-dot` / `float-reset`；`.capsule.has-update` **不进 COMPOUND**（它只有 `::before` / 后代规则，
  无无伪类基规则；行为由 `about-dismiss-wiring` + `panel-float` 测试守）。

## 三、几何与宿主

- **宿主 `host.ts` 改为全视口 stage**：`position:fixed;left:0;top:0;right:0;bottom:0;z-index:2147483647;pointer-events:none`
  （`left/top/right/bottom` 长写，不用 `inset`；`z-index` 原值不动 —— ADR 0033 阶段 0 实测直播页 iframe 覆盖左侧时
  `shadowHostHitIndex: 0` 的依据）。命中区只在 shadow 内的 `.capsule` / `.sheet`（`pointer-events:auto`）。
- `.panel`：`position:absolute; pointer-events:none; font-family/user-select`；位置用 inline style
  `right` / `top`（**不设 left**；存 right 不存 left —— 窗口变宽变窄时右贴边语义稳定）。
- **默认 dock** `{ right: 16, top: 132 }`：顶栏 `.bili-header__bar` 0..64、滚动频道栏 `.header-channel` 63..119，
  132 在两者下方留 13px；右侧 16 与旧角标同列（不同 y）。`EDGE = 8`。
- **`clampPos(pos, w, h, vw, vh)`（导出纯函数）**：`right ∈ [EDGE, max(EDGE, vw−w−EDGE)]`、
  `top ∈ [EDGE, max(EDGE, vh−h−EDGE)]`；`offsetWidth/offsetHeight <= 0` 时跳过（jsdom 无布局，0 不是真实尺寸）。
  触发：首次挂载 / open / close / `window resize` / 拖拽 move / 重置。不引入 `ResizeObserver`。
- **拖拽（header 把手）**：`pointerdown`（仅左键；`target.closest('button, input, select, textarea, [data-no-drag]')`
  命中则让路）→ `setPointerCapture` + `data-dragging="true"` → `pointermove`
  （`right = startRight − dx`、`top = startTop + dy`，每次 clamp）→ `pointerup` / `pointercancel` 释放 capture、
  删 `data-dragging`、四舍五入后**仅当本次拖拽真的改变了位置**才回调 `onPositionChange`
  （拖拽过程不写 storage；未位移的 pointerup 不回调 —— 防 resize clamp 后的内存值被误写回
  storage，QA 复测观察项）。**不做 rubber band / 回弹动画**
  （tokens 动效纪律：只动颜色与 transform）。
- **`.sheet`**：`width:336px; max-width:calc(100vw - 16px); max-height:min(600px, calc(100vh - 148px));
  padding:12px 14px 14px; border:0; border-radius:var(--pluma-radius-float);
  box-shadow:var(--pluma-elevation-prominent); pointer-events:auto; position:relative; isolation:isolate`；
  材质沿用 `.sheet::before`（`--pluma-menu-fill` + `--pluma-menu-blur`，ADR 0037）；`.panel-body` 弹性占满 +
  `.panel-content` 自行纵向滚动（旧 `max-height: min(420px, …)` 删除）。6 Tab 宽度核算：336 − 28 = 308；
  gap 2×5=10 → 每格 ≈ 49.67px，两字中文 ≈ 26px，余量 ≈ 23.7px，不缩字号。
- 回退：`@supports not (backdrop-filter: blur(1px))` 与 `@media (prefers-reduced-transparency: reduce)` 两块里
  `.sheet::before, .capsule::before { display:none }`、`.sheet` / `.capsule` 用 `--pluma-surface` 实色；
  `prefers-reduced-motion` 全局归零块保持在 `PANEL_CSS` 最末尾。

## 四、持久化

| 项 | 决定 |
| --- | --- |
| 键 | `pluma:panel-float-pos`（`chrome.storage.local`，不用 localStorage） |
| 形状 | `{ right: number; top: number }`（视口 px，四舍五入整数） |
| 读 | `readPanelFloatPos()`：非对象 / 数组 / 缺字段 / 非有限数 → `null`（用默认 dock），不抛错 |
| 写 | `writePanelFloatPos(pos)`：写前 `Math.round`；`onPositionChange` 在**拖拽松手（且本次拖拽确有位移）**与**重置**时各调一次（未位移的 pointerup 不回调，防 resize clamp 值被误写回）；写失败静默（位置是手感偏好） |
| open 状态 | **不持久化**（每页默认收起，避免「首屏先展开再收起」闪烁与打扰） |
| 跨标签同步 | 不做（位置是每页手感）；`storage.onChanged` 仍只处理既有键 + 两个美化键 |

`pluma:panel-entry-enabled` 的开关语义与写者（popup）**一字不变**；`content-panel` 的 `onChanged → paint()` 挂 / 摘宿主不变。

## 五、交互差异、键盘与 ARIA

| 场景 | 旧 | 新 |
| --- | --- | --- |
| 展开 | hover 或点击 | **点击胶囊**（或 `handle.open()`）；`aria-expanded` 同步；`onOpen` 仅 false→true 一次 |
| 收起 | 鼠标离开 / × / 点外部 | **× / ESC**；`onClose` 仅 true→false 一次 |
| 鼠标离开 | 预览态收起 | **不收起** |
| 点面板外 | 钉住态退出并收起 | **不收起**（非模态；整段删除 `insideClick` / 捕获置标 / `setTimeout(0)` 复位） |
| ESC | 无 | `document.addEventListener('keydown', onKeyDown, true)`：`open && key === 'Escape'` → `preventDefault + stopPropagation` → 收起（捕获阶段抢在 B站 之前；只看 key 与 open，不依赖 `ev.target`） |
| 展开后焦点 | 无 | 同步聚焦当前 Tab（`sheet.querySelector('.tab[tabindex="0"]')`，退化到第一个 `.tab`） |
| 收起后焦点 | 无 | `shadow.activeElement` 在 `.sheet` 内或为 `null` → `capsule.focus({ preventScroll: true })` |
| Tab 键盘 | 无 | `nav` 上 `ArrowLeft` / `ArrowRight` 循环、`Home` / `End` 跳首尾 → `showTab(next)` + 焦点移到对应 tab；roving `tabIndex`（当前 0、其余 -1，render 同步） |
| 外部监听 | `document` click | `document` keydown(capture) + `window` resize；`dispose()` 两个都摘（幂等） |
| 登录轮询 | 收起不停（2026-11-16 裁决） | **不变**（`onClose` 不接 `stopPolling`） |

ARIA（`panel.ts`）：`nav.tabs[role="tablist"][aria-label="Pluma 面板分区"]`；每个 `.tab` 是 `type=button` +
`role="tab"` + `id="pluma-tab-<key>"` + `aria-controls="pluma-tabpanel"` + `aria-selected` + `tabIndex`；
内容区 `.panel-content#pluma-tabpanel[role="tabpanel"]`，`aria-labelledby="pluma-tab-<当前 tab>"`（每次 render 同步）。
每个交互点仍 `stopPropagation()`（胶囊 / `.diag-open` / `.float-reset` / `.close` / `.tab` / 控件行）。

## 六、测试影响

| 文件 | 动作 |
| --- | --- |
| 原贴边条测试 `panel-pin`（已删除） | **删除**，改写为 `tests/unit/content/panel-float.test.ts`（closed shadow 复现生产形态：默认 dock / 开合 / ESC / 焦点 / 拖拽 / clamp / resize / 重置 / dispose / setUpdateDot / host stage / 无 hover 开合 / 点外部不收起） |
| `tests/unit/content/panel-mount.test.ts` | `.strip` → `.capsule`；补 host stage（fixed / 四边 0 / pointer-events / z-index）、默认 dock、data-open / aria-expanded；保留 z-index、空 tokens 抛错、body=null 兜底、幂等、`.close`、`.skeleton` |
| `tests/unit/content/panel-diag-wiring.test.ts` | `isPinned()` → `isOpen()`；mouseenter 展开改为点 `.capsule`；Tab 循环遍历 `PANEL_TABS` |
| `tests/unit/content/panel/about-dismiss-wiring.test.ts` | `.strip` → `.capsule`（helper 改名 `mountWithCapsule`）；has-update / aria-label 断言不变 |
| `tests/unit/design/ui-class-contract.test.ts` | CONTRACT `浮层壳` 删 `strip` / `strip-dot`、加 `capsule` / `capsule-icon` / `capsule-label` / `capsule-dot` / `float-reset` |
| `tests/unit/content/panel/sub-pane-over-tab.test.ts` | describe 名「五个 → 六个一级 Tab」（循环自动覆盖 `beautify`） |
| 其余 7 个文件 | 零改动（`panel-log-viewer` / `panel-css-source` / `acct-button-visual` / `acct-danger-cascade` / `panel-tabs` / `display-text-removed` / `silent-controls`） |

反向验证（改坏 → 测试红 → 改回绿）：删 ESC 监听、默认 right/top 写死 0、删 `clampPos` 的 clamp、
删 `dispose()` 的 keydown 移除、删 `setUpdateDot` 的 aria-label 切换、删胶囊 click 的 `stopPropagation`、
删 `.capsule.has-update .capsule-dot` 显示规则。

## 七、已知限制

- SPA 换页时面板不重挂，面板开着跨 SPA 时数据可能停在旧页（**与改造前相同**，重开即重取）。
- `setPointerCapture` 在极老内核 / 合成事件下可能不可用：已做 `typeof` 守卫 + try/catch，拖拽退化为仅 header 内可拖。
- 窄视口（<352）`.sheet` 由 `max-width: calc(100vw - 16px)` 收缩，内容区内部滚动；胶囊不受影响。

## 八、真机验收（QA 回填，2026-12-22）

> QA 在真实登录态首页（bsk 0.7.0 / Edge / 浅色 / 视口 1380×1107）逐项执行；证据 `.tmp/home-beautify/qa/`，完整报告 `.tmp/home-beautify/03-qa-report.md`。

| 项 | 预期 | 实测（2026-12-22） |
| --- | --- | --- |
| 默认态 | 右上胶囊（right 16 / top 132）、默认收起、`aria-expanded=false` | ✅ 胶囊像素 bbox x 1267.3–1349.1（宽 81.8）/ y 131.8–167.3（高 35.5），top ≈ 132、右缘距布局右缘 16；VOM 仅 `button "打开 Pluma 面板"`、无 dialog（收起） |
| 点胶囊展开 | 悬浮面板 336 宽、6 Tab 不换行、不横向滚动 | ✅ 面板 x 1014.4–1350.4（宽 336）/ top 132；6 Tab 文字簇中心 1052.7 / 1104.1 / 1155.9 / 1208.2 / 1258.6 / 1311.8（间距 ≈ 51.8 = 49.67 + 2），无换行（`02-panel-6tabs.png`） |
| × / ESC 收起 | 收起后焦点回胶囊；ESC 不被 B站 页面抢先 | ✅ 「收起面板」按钮与 ESC（document 捕获）均收起；`document.activeElement` = `#pluma-panel-host`，直接按 Enter 可重新展开 |
| 鼠标离开 / 点面板外 | 不收起 | ✅ 点面板外（页面搜索框）不收起；鼠标离开未单独真机复测（`panel-float.test.ts` 覆盖） |
| 拖拽 | 拖拽 header 移动、松手后位置持久化；刷新后位置保持 | ✅ drag(-200, +80)：Tab 中心 (1053.20, 200.87) → (853.20, 280.87)；storage `pluma:panel-float-pos {"right":216,"top":212}`；reload 后位置保持（`17-panel-dragged.png`） |
| 拖出视口 / 缩小窗口 | clamp 到 EDGE=8 / 视口内，不出现负值或溢出 | ✅（第三轮）`bsk emulate` 300×420 触发 clamp：sheet 右缘 right≈8（EDGE）、top 132（maxTop=140）；**未位移 pointer 不写回 storage**（`r3-float-pos.json` / `r3-tiny-viewport.png`） |
| 重置位置 | 点 `.float-reset` 回到 `{16,132}` | ✅ Tab 回 (1053.20, 200.87)；storage `{"right":16,"top":132}` |
| 直播页 iframe | 胶囊可点（z-index 2147483647 仍生效）；非控件区域点击穿透到页面 | 真机未复测（z-index / pointer-events 单测覆盖） |
| 材质 / 减少透明 / 减少动态 | glass 模糊生效；回退块实色；reduced-motion 归零 | glass 模糊生效 ✅（`08-material-glass.png`）；reduced-* 回退块未真机模拟（CSS 静态断言覆盖） |
| 300px 面板 / 6 Tab | 6 Tab 不换行不溢出（真机复核） | ✅ 现宽 336（内容区 308）：6 Tab 不换行不溢出（见上） |
| 收尾 | 恢复用户原状态；停 bsk session / daemon | ✅ 见 ADR 0052 §八 收尾行 |

> **QA 复测轮（2026-12-22 晚，随 ADR 0052 修复轮 1）**：回归复核顶栏胶囊几何不变（未滚动 absolute top8/left12/right12/h51.99/r24；滚动 fixed top8、bottom 59.99 < `.header-channel` 63；搜索框 / right-entry Δ0.01px，`r2-topbar-top.json` / `fix-regress-scrolled.json`）；关闭美化后与首轮基线逐字段全等（`fix-off-baseline.json`）。
>
> **QA 终验（第三轮，2026-12-22 晚，修复轮 2 后）：通过 ✅** —— 修复轮 2：`endDrag` 仅当本次拖拽**真的改变位置**（round 后 right/top ≠ start）才回调 `onPositionChange`（未位移的 pointerup 不把 resize clamp 后的内存值误写回 storage）。真机复测（`r3-float-pos.json`）：`bsk emulate` 到 300×420 触发 clamp（截图像素实测 sheet 右缘 x≈278.2 vs 布局右 286.4 → right≈8，`r3-tiny-viewport.png`）→ **header 空白处不移动 click（pointerdown/up）后 storage 仍 `{16,132}`**（修复前会把 clamp 后的值写回）；恢复 1380×1107 后真实拖拽 `--dx -100 --dy 60` → storage `{108,192}`；点重置 → `{16,132}`（画质 Tab 回 (1053.20, 200.87)）。顶栏胶囊几何回归不变（`r3-topbar-top.json` / `r3-channel-scrolled.json`），关闭美化与首轮基线逐字段全等（`r3-off-baseline.json`）。
