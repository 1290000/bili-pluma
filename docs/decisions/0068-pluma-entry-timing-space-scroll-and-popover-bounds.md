# ADR 0068：视频页 Pluma 按钮同步出现、空间页切 Tab 回顶与顶栏弹窗视口边界

- 日期：2026-12-25
- 状态：**已采纳**（用户 2026-12-25 下午反馈 4 项）
- 相关：[ADR 0061](./0061-topbar-panel-entry-and-roll-button.md)（顶栏 Pluma 入口）、[ADR 0066](./0066-topbar-popover-anchor-and-hover-fixes.md)（弹窗居中锚定与头像统计 0）、[ADR 0060](./0060-space-page-beautify.md)（空间页美化）
- 影响面：`entrypoints/content-panel.content.ts`、`src/content/home-beautify/{topbar/anchor.ts,topbar/useHoverIntent.ts,hover-proxy.ts,space-scroll.ts,controller.ts}`、对应单测

---

## 一、背景

| # | 页面 | 现象 | 根因 |
| --- | --- | --- | --- |
| 1 | 视频详情页 | 从其它页面进入视频播放页时，顶栏 Pluma 按钮总比其它按钮晚一拍出现 | `content-home` 在 `document_start` 渲染 Shadow 顶栏，`.pt-pluma` 却等 `documentElement[data-pluma-panel-ready]`；而 `content-panel` 是 `document_idle`（视频页需等 `window.load` + 播放器资源），且启动期 9 次 storage 读串行 `await` |
| 2 | 个人空间页 | 下滑一段距离后切「主页 / 动态 / 投稿」等 Tab，新页面闪一下并保留旧 scrollY | B站空间页是 Vue SPA，切 Tab 只 `pushState` + 局部替换 `<main>`，浏览器不自动回顶；旧内容在旧滚动位置先闪一帧 |
| 3 | 首页顶栏 | 投稿 / 头像 hover 弹窗右侧超出浏览器可视窗口被裁切 | `anchor.ts` 上界用 `window.innerWidth × scale`，`innerWidth` 含 14px 滚动条，且宿主实际逻辑宽是 `clientWidth × scale` → clamp 上界偏大约 15px |
| 4 | 首页顶栏 | 头像弹窗关注数偶尔仍显示 0（实际 100） | `triggerHover` 只做一次性轮询 + 160ms 稳定等待；B站 关注 / 粉丝 / 动态由多个接口先后回填，晚于首次提交时渲染模型不再更新 |

## 二、决定

### 1. Pluma 按钮与其余顶栏按钮同帧出现（`content-panel.content.ts`）

- `runAt` 由 `document_idle` 改为 `document_start`：与 `content-home` 同步启动；宿主 `ensurePanelHost` 已兜底 `document.body ?? document.documentElement`，面板全程只操作 Shadow DOM，不依赖 `body`、不参与首屏布局；
- 启动期 9 项独立存储读取（入口开关 + 取流身份 + 推荐流 / IP 属地 / 树状楼中楼 / 环境光两项 / 美化两项 / 浮钮位置）合并进一次 `Promise.all`，把 9 个串行 IPC 往返收成一批；
- 读失败仍按各自兜底值处理，不阻断面板挂载与 `PANEL_READY_ATTR` 写入。

### 2. 空间页切 Tab 重置滚动（`space-scroll.ts` + `controller.ts`）

- 新增 `mountSpaceScroll(doc, win)`，仅在 `page === 'space'` 且美化开启时挂载、`clearInjected()` 时 `dispose()`（零残留）；
- 捕获阶段监听站内 `a[href]` 点击（跨域 / 同路径 / `#` 锚点忽略）：Vue 路由处理前立即 `scrollTo({ top: 0, behavior: 'instant' })`，再于 rAF 与 120ms 补一次，覆盖异步渲染；
- 同时监听 `popstate` / `hashchange` 覆盖前进 / 后退；不拦截路由、不改 B站 历史。

### 3. 弹窗视口 clamp 用 `clientWidth`（`topbar/anchor.ts`）

- `hostWidth = documentElement.clientWidth * scale`（不含滚动条），取代 `innerWidth * scale`；`clientWidth` 为 0 时退回 `navRect.width * scale`；
- 保持 `zoom` 物理→逻辑坐标归一和「居中于触发按钮、放不下才 clamp」口径不变。

### 4. 头像统计异步回填实时同步（`hover-proxy.ts` + `useHoverIntent.ts`）

- 新增 `readHoverModel(doc, key)`：只读隐藏原站 `.v-popover` 的最新模型，不派发事件、不缓存；
- `AVATAR_STABLE_MS` 160 → 350ms，减少 0 值首次放行概率；
- 头像浮层打开期间有界轮询（120ms / 最长 6s）隐藏 `.v-popover`，stats 签名一变就刷新渲染模型；浮层关闭 / 卸载即停。

## 三、验证

- 真机（bsk，1395 视口浅色）：
  - 首页 → 视频详情页首次评估时 `data-pluma-panel-ready="true"`、`#pluma-home-topbar-host` 已存在，顶栏 Pluma 按钮与其余按钮同帧可见；
  - 空间页主页 `scrollY=1200` → 点「动态」`afterClick=0`、1.2s 后仍 `0`；动态 `scrollY=1500` → 点「投稿」立即 `0`、1s 后仍 `0`；
  - 投稿 / 头像弹窗右侧距 1076 视口右缘留 8px，不再裁切；头像显示 100 关注 / 174 粉丝 / 45 动态；无 Pluma 控制台错误。
- 单测：`space-scroll.test.ts`（2）、`entry-wiring.test.ts` +2、`hover-popover.test.tsx` +2、`hover-proxy.test.ts` +1；home-beautify 23 文件 553 测。
- `node scripts/verify.mjs` 21/21 全绿。

## 四、限制

- 空间页点击非 `<a>` 的自定义路由跳转（若 B站 未来改用 `<div>` 导航）仍可能保留旧 scrollY；当前 B站空间页 Tab 均为 `a.nav-tab__item`；
- 头像统计同步依赖隐藏 `.v-popover` 仍在 DOM 中；若原站销毁该节点则保持最后一次成功渲染的模型。
