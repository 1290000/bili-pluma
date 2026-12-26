# ADR 0077：取流账号下的首页「换一换」、推荐流计数与更新提醒点

- 日期：2026-12-26
- 状态：**已采纳**（用户 2026-12-26 17:54 反馈：① 首页「换一换」点击没有实际效果；② 检测到更新后顶栏 Pluma 按钮 / 未开启美化时的悬浮胶囊要出现提醒点；③ 确认开启美化后「首页推荐流使用取流账号」是否仍生效）
- 相关：[ADR 0035](./0035-feed-rcmd-in-proxy-whitelist.md)（推荐流接口白名单）、[ADR 0061](./0061-topbar-panel-entry-and-roll-button.md)（resultbar 换一换）、[ADR 0072](./0072-beautify-runtime-and-io-optimization.md)（面板启动优化）
- 影响面：`src/content/home-beautify/resultbar.ts`、`src/content/panel/{panel,panel-data}.ts`、对应单测、`docs/02-ui-spec.md`、`CHANGELOG.md`

---

## 一、取流账号开启时「换一换」没有效果

### 现象与根因

首页开启「首页推荐流使用取流账号」后，`content-feed-order` 注入 `#pluma-feed-hide`，把首屏 SSR 批 `.feed-card`（页面账号）隐藏；可见流是原站 rcmd 批的直接子元素 `.bili-feed-card`（走 DNR 11000 取流账号）。

真机抓包：结果条「换一换」转发 `.roll-btn.click()` 会请求 `/x/web-interface/wbi/index/top/feed/rcmd`，但 B站只刷新**被隐藏的 `.feed-card` 批**（以及轮播），可见的 `.container.is-version8 > .bili-feed-card` 27 张卡片一字未变 → 用户看到「点了没反应」。同一现象也解释了用户对「取流账号是否还生效」的疑问：功能本身是生效的（`.feed-card` 10 张 `display:none`、直接 `.bili-feed-card` 可见），只是刷新按钮走错了目标批。

### 修复

- `resultbar.ts` 新增 `isFeedAccountHideActive(doc)`（`#pluma-feed-hide` 存在）与 `findRollSource(doc)`：
  - 隐藏生效：优先点原站右侧悬浮栏「刷新内容」内层 `.flexible-roll-btn .flexible-roll-btn-inner`（B站 自己的 rcmd 刷新入口：重新拉取 rcmd 批并回到顶部，与「换一换」语义一致）；找不到时回退 `.roll-btn`；
  - 未隐藏：仍转发 `.feed-roll-btn .roll-btn, .roll-btn`（原行为不变）。
- 计数口径同步修正：隐藏生效时 `countCards()` 排除 `.feed-card` 子树（此前把 10 张隐藏 SSR 卡也算进「为你推荐 · N 个视频」，显示 28 而实际可见 18）；MutationObserver 追加观察 `<head>`，取流账号开关增删隐藏样式时也重算计数（150ms 防抖不变）。

### 真机验证（Edge，窗口尺寸未改动）

- 美化开 + 取流账号开：`#pluma-feed-hide` 在、`.feed-card` 10 张 `display:none`、直接 `.bili-feed-card` 可见；点击结果条「换一换」后可见 rcmd 批 27 → 18 张且标题全部变化、`scrollY=0`、计数从 `27` 同步为 `18`。
- 取流账号关闭路径（无 `#pluma-feed-hide`）由单测钉住仍点 `.roll-btn`；`resultbar.test.ts` 覆盖「隐藏生效点 inner / 不点 roll-btn」「计数排除 `.feed-card` 子树 + head 样式增删后更新」。

## 二、更新提醒点（顶栏 Pluma 按钮 / 未开启美化时的悬浮胶囊）

### 现状与加固

- 两条通道原本已存在：`panel.ts` 的 `setUpdateSink` 回调同时调用 `sidebar.setUpdateDot(available)`（胶囊 `.capsule.has-update`）与 `documentElement.toggleAttribute(PANEL_UPDATE_ATTR, available)`（顶栏 `.pt-pluma .pt-dot`，`live-entry` 同源观察）。
- 加固 ①（`panel.ts`）：`setUpdateSink(sink)` 接上时主动调用一次 `ensureUpdateRead()`（自带三条早退，不会重复发消息），避免通知通道依赖「别的逻辑顺手调过 `render()`」；读取完成后 `.finally(render())` 会再经过 sink 回放。
- 加固 ②（`panel-data.ts`）：`readUpdateStatus()` 在 `update/status` 消息失败时**直接读 `chrome.storage.local` 的 `pluma:update-state`**（归一化 + `toStatusView` 仍走 core 唯一实现）。复现发现：SW 冷启动 / 扩展刚重载时，面板挂载那一刻的唯一一次 `sendMessage` 可能失败，旧实现直接返回 `null` 并把 `updateReadFailed` 锁成 true → 本会话再也不读、圆点永远不亮（除非点进「关于」）。storage 读取不依赖 SW 唤醒；storage 也不可用时仍返回 `null`（fail-closed）。
- 补测试：`entry-wiring.test.ts` 断言两条通道都在 `body.setUpdateSink` 接线里；`update-status-fallback.test.ts` 覆盖消息 err / 同步 reject 时从 storage 算出 `available`，以及 storage 不可用返回 `null`。

### 真机验证

临时把构建产物 `manifest.version` 改为 `1.5.0`（线上 state 的 `latest` 为 `1.6.0`）并重载扩展，复现 `phase === 'available'`：

- 第一次复现：`documentElement[data-pluma-panel-update]` 存在；顶栏按钮快照为「打开 Pluma 面板（有新版本）」且截图可见按钮右上强调色圆点；关闭美化后悬浮胶囊恢复，快照为「打开 Pluma 面板（有新版本）」且截图可见胶囊圆点。
- 第二次复现抓到了真实故障：页面加载时那唯一一次 `update/status` 消息失败（SW 冷启动），`updateReadFailed` 被锁成 true，之后即使「关于」页已显示「有新版本」，`data-pluma-panel-update` 也一直缺失 → 因此补上 `readUpdateStatus()` 的 storage 兜底；该兜底由 `update-status-fallback.test.ts` 覆盖（消息 err / 同步 reject 均能从 storage 算出 `available`）。
- 验证后恢复构建版本 `1.6.0` 并重新构建。

## 三、边界

- 不新增权限 / 存储键 / 消息类型；不碰 DNR、取流身份、白名单；`content-feed-order` 的隐藏逻辑一字未改。
- 「换一换」对 B站 右侧刷新按钮的依赖与原有 `.roll-btn` 依赖同级：若 B站 改版移除 `.flexible-roll-btn-inner`，回退 `.roll-btn`（取流账号下会退化为只刷新隐藏批），属已知限制。
