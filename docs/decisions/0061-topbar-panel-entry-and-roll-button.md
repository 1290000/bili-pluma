# ADR 0061：顶栏去掉「直播」、面板入口迁入顶栏、首页「换一换」回归结果条右端

- 日期：2026-12-24
- 状态：**已采纳**（用户 2026-12-24 要求：① 顶部导航栏的「直播」入口去掉，只保留分区弹窗里的；② 取消扩展面板的悬浮组件（Pluma 胶囊），把面板入口融入顶部导航栏；③ 首页在原 Pluma 胶囊默认位置处加上「换一换」按钮；随后补充：换一换不应是悬浮控件，而是位置固定的按钮，并处理好位置与周围控件距离）
- 相关：[ADR 0033](./0033-panel-first-interface.md)（页内面板）、[ADR 0053](./0053-panel-floating-control.md)（悬浮控件 / 胶囊 ⇄ 面板，被本 ADR 部分取代：顶栏存在时不再显示胶囊）、[ADR 0055](./0055-home-beautify-v3.md)（顶栏 v3）、[ADR 0057](./0057-home-beautify-v3-1-polish.md)（去换一换 + 胶囊默认 dock `{32,74}`）、[ADR 0060](./0060-space-page-beautify.md)（空间页美化）
- 影响面：`src/content/home-beautify/topbar/{NavLinks,Entries,CategoryPopover,TopbarApp,types}.tsx`、`topbar-data.ts`、`topbar-css.ts`、`topbar/index.ts`、`src/content/home-beautify/{resultbar,css,selectors}.ts`、`src/content/panel/sidebar.ts`、`entrypoints/content-panel.content.ts`、`src/shared/constants/panel-bridge.ts`、`tests/unit/content/home-beautify/{topbar,topbar-data,css,resultbar,controller}.test.ts`、`tests/unit/content/panel-float.test.ts`、`docs/02-ui-spec.md`、`docs/README.md`、`CHANGELOG.md`

---

## 一、顶栏导航去掉「直播」

- `NavLinks.tsx` 不再渲染 `linkFor('live')`；`NAV_ITEMS` / `NavItemDef` 去掉 `live`（顶栏只剩 首页 / 分区 / 游戏中心 / 会员购 / 漫画 / 赛事）。
- `NAV_VISIBLE`：`wide` 6 项（`home/category/game/mall/comic/esports`）、`compact` 2 项（`home/category`）、`narrow` 2 项、`tiny` 1 项 —— 「更多」溢出菜单在任何档位都不会再出现「直播」。
- **只保留在分区弹窗**：`CategoryPopover` 的快捷入口保证有「直播」——原站 `quickLinks` 自带则用原链接；缺失时用 `data.nav.live`（兜底 `//live.bilibili.com`）补在首位。`readTopbarData` 仍读取 `data.nav.live` 仅作该兜底，不再渲染为顶栏链接。
- 顶栏 CSS 删除 `@container (max-width: 955px) .pt-links [data-nav='live']` 死规则；腾出的宽度正好抵消顶栏新增的 Pluma 入口。

## 二、面板入口迁入顶栏（取消悬浮胶囊）

- **顶栏 Pluma 按钮**：`Entries` 在 `.pt-actions` 最左侧渲染 `button.pt-entry.pt-pluma[data-entry='pluma']`（`sparkle` 图标主色 + 11px「Pluma」标签，与站点入口同规格 44×44 / 软强调 hover；`aria-label` 随状态切「打开 Pluma 面板 / 打开 Pluma 面板（有新版本）/ 收起 Pluma 面板」，`aria-expanded` 驱动激活态，`aria-controls="pluma-panel-sheet"`）。
- **两个 content script 的 DOM 桥**（`src/shared/constants/panel-bridge.ts`，`content-home` 与 `content-panel` 各自 isolated world，只能走共享 DOM）：
  - 顶栏按钮点击 → `document.dispatchEvent(new CustomEvent('pluma:panel-toggle'))` → 面板切换开合（同时关顶栏弹层 / 搜索联想 / hover 浮层）；
  - 面板 `onOpen/onClose` → `documentElement[data-pluma-panel-open='true'|'false']` → 顶栏按钮激活态；
  - 面板挂载 → `documentElement[data-pluma-panel-ready='true']` → 顶栏才渲染 Pluma 按钮（面板被 popup 关闭 / 未挂载时不出现死控件）；卸载 / 关闭面板开关时移除；
  - `body.setUpdateSink` → 同步 `documentElement[data-pluma-panel-update]` → 顶栏按钮右上角 `.pt-dot`（保留「有新版本」提示）；
  - 面板收起 → `pluma:panel-closed` → 顶栏把焦点还给 Pluma 按钮（胶囊隐藏时没有别处可还）。
- **胶囊隐藏与兜底**：`mountSidebar` 新增 `setCapsuleHidden(hidden)`（只切 `.panel.capsule-hidden`，不碰开合 / 位置 / 拖拽）。`content-panel` 用 `MutationObserver(documentElement.childList)` 监听 `#pluma-home-topbar-host`：
  - 顶栏存在（美化开启的 www 首页 / 搜索 / 视频 / 空间）→ 隐藏胶囊，入口只在顶栏；
  - 顶栏不存在（`live.bilibili.com` 无美化顶栏；或用户关闭美化）→ 保留胶囊兜底，面板仍可达。
  - 胶囊隐藏时 `focusCapsuleIfNeeded` 不再把焦点抢回不可见胶囊。
- 面板本体（336 宽玻璃面板、6 Tab、诊断 / 重置位置 / 拖拽）不变；默认仍开在 `right:32 / top:74`。

## 三、首页「换一换」：结果条右端的固定按钮（不是悬浮控件）

- **位置**：`resultbar`（`.pluma-home-resultbar`，插在 `.container.is-version8` 之前的推荐流结果条）改为 `justify-content: space-between`：左侧计数「为你推荐 · N 个视频」，右侧 `button.pluma-home-resultbar__roll`（`refresh` 图标 + 「换一换」，32 高 / pill / 玻璃卡面 + 发丝边 + 13px/500 meta 色）。
- **不是 fixed 悬浮**：按钮在文档流内（`margin-left: auto` 贴结果条右端），右缘与推荐网格右缘 / 内容 gutter 对齐，与左侧计数同一基线；结果条 `min-height:32` + `margin-bottom:12` → 按钮与下方卡片间距 12px、与顶栏间距 12px（真机 1386 视口实测：`barRect [32,76,1196,32]`、`rollRect [1145,76,83,32]`、`gridRect y=120`）。
- **交互**：点击转发原站隐藏的 `.feed-roll-btn .roll-btn`（无则 `.roll-btn`）的 `click()`，由 B站 自己刷新推荐流；按钮短暂 `data-rolling='true'` 旋转 600ms（`@keyframes pluma-roll-spin`）。真机验证点击前后推荐卡 href 全部变化。
- **hover 归 hoverFx**：按钮 hover 软强调底 + 强调文字 + glow 放在 `buildHoverRules`（`hoverFx:false` 时整段不生成，保持既有「关则无 :hover」契约）；focus-visible 强调色描边。
- `resultbar.ts` 的 `dispose()` 同时摘按钮 click 监听、清 debounce 与旋转计时器；`motionSensitiveSelectors` 加入 `.pluma-home-resultbar__roll`。

## 四、边界 / 不变量

- 不新增权限 / 依赖 / 存储键；无新消息类型；纯 DOM 事件 + `documentElement` 属性。
- `TOPBAR_CSS` 仍全 `--mui-*`、无 hex/rgb/url、`!important` 仍 4 行；`.pt-roll` 相关样式从未落地（换一换不进 Shadow 顶栏）。
- 首页 `resultbar` 样式仍全 `--pluma-*`，无 hex/rgb/hsl。
- 胶囊仍保留在 `live.bilibili.com` 与「美化关闭」路径（无顶栏可承载入口）。

## 五、验证

- 单测：`topbar.test.ts` 更新导航 / 档位 / setData 断言，新增「分区弹窗直播兜底」「Pluma 按钮就绪 / 激活 / 小圆点」「点击派发 panel-toggle + panel-closed 还焦点」；`topbar-data.test.ts` NAV_VISIBLE 新期望；`resultbar.test.ts` 新增按钮结构与点击转发；`css.test.ts` resultbar 规则；`controller.test.ts` 换一换转发；`panel-float.test.ts` 新增 `setCapsuleHidden`。home-beautify 17 文件 + panel-float + panel-mount 共 19 文件 **468 测**全绿；`npx tsc --noEmit` 0 错。
- 真机 bsk（1386×1157 浅色）：
  - 首页：顶栏导航无「直播」，分区弹窗含「直播」；Pluma 按钮在顶栏右侧（sparkle + Pluma）；点开面板 `data-pluma-panel-open=true`、顶栏按钮软强调激活、悬浮胶囊不显示；再点收起；「换一换」在结果条右端，点击后推荐卡全部刷新（`BV1SX…` → `BV1Rds…`）；
  - 搜索页：顶栏有 Pluma 按钮、无「换一换」；`data-pluma-panel-ready=true`；
  - 直播页（无顶栏）：保留悬浮胶囊入口兜底（`button "打开 Pluma 面板"`）。
- 体积：`content-home.js` raw **325,599 B** / gzip **70,137 B**（仍在 raw ≤ 330 KB / gzip ≤ 70 KB 预算内）；`content-panel.js` raw 266,716 B / gzip 88,499 B。
- `node scripts/verify.mjs` 21/21 全绿。

## 六、已知限制

- 面板入口只在顶栏存在时迁入顶栏；`live.bilibili.com` 与关闭美化的页面仍显示胶囊（否则面板无入口）。
- 顶栏 Pluma 按钮依赖 `content-panel` 写入的 `data-pluma-panel-ready`：面板脚本未注入 / 被 popup 关闭时按钮不渲染。
- 「换一换」仍转发原站 `.roll-btn`：若 B站 改版移除该节点，按钮点击无效果（与 v3.1 之前 resultbar 换一换同一依赖）。
