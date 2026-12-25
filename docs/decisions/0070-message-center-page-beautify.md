# ADR 0070：美化扩展到消息中心页（message.bilibili.com）

- 日期：2026-12-25
- 状态：**已采纳**（用户 2026-12-25 晚：「接下来按美化首页的规格，美化消息中心页」）
- 相关：[ADR 0052](./0052-home-beautify-integration.md)（首页美化）、[ADR 0058](./0058-search-page-beautify.md)（搜索页）、[ADR 0060](./0060-space-page-beautify.md)（空间页）、[ADR 0064](./0064-history-page-beautify.md)（历史页）、[ADR 0065](./0065-live-page-beautify.md)（直播页）
- 影响面：`src/content/home-beautify/message-css.ts`（新）、`selectors.ts`、`controller.ts`、`entrypoints/content-home.content.ts`、`entrypoints/content-panel.content.ts`、`scripts/check-page-gate.mjs`、`BeautifyTab.tsx`、对应单测

---

## 一、背景

`message.bilibili.com` 是独立子域的 Vue SPA（哈希路由：`#/whisper`、`#/reply`、`#/at`、`#/love`、`#/system`、`#/config`），原站是旧版蓝白卡片 + 蓝色小点导航，与已美化的八个页面割裂。要求按首页规格重构，不复用「小修小补」，并遵循柔光玻璃「不多不少，宁缺毋滥」。

## 二、决定

### 1. 接入与作用域

- `content-home` / `content-panel` matches 与 `check-page-gate.mjs` 登记 `*://message.bilibili.com/*`；
- `detectPage` / `detectBeautifyPage` 认 `message.bilibili.com` → `message`（整站只走美化分支，不跑广告清理 / 首页净化）；
- 锚点：原顶栏宿主 `#message-pc-header`（内部仍是共享 `.bili-header`）+ 页面根 `.message-layout`（CSR，有界等待 ≤10s，超时 warn-once fail-closed）；
- 隐藏 `#message-pc-header`、`.message-bgc` / `.message-bg`，复用 Shadow Preact 顶栏与共享渐变壁纸（`buildPageRules` 给 `#app` 表面 + 76px 顶栏留白）。

### 2. 视觉重构（`message-css.ts`）

全部走 `--pluma-*` 令牌，无 hex / rgb / hsl / `url(`：

- **布局**：980 固定两栏 → `min(1120px, calc(100vw - 48px))` 居中，20px gap，左侧 176px 导航卡 + 右侧弹性主区；
- **左侧导航**：sticky（`top: 84px`）玻璃 tint 卡片 + 40px 胶囊项；hover / `.is-active` 软强调底 + 强调色文字 + 600；未读圆点改 6px 强调色圆点；设置组顶部发丝分隔；
- **主区标题条**：`width: 100%` 对齐下方卡片（原站 `width: calc(100% - 20px)` + `margin: 0 10px`，我们覆盖 margin 后右侧短 20px）；52px 玻璃卡（18/600 标题，发丝分隔在卡片内）；
- **私信页（`#/whisper`）**：CSS Modules 哈希类用属性前缀匹配（`[class*="_Sidebar_"]` / `[class^="_Msg_"]:not([class*="_Msg__"])` / `[class^="_MessageSendBox_"]:not([class*="__"])` / `[data-id^="contact_"]` 等），避免前缀误伤子类；`.im-container` 拆成会话列表卡（260px，52px 列表头，68px 会话行、40px 圆头像、14/500 昵称 + 12 meta 摘要）+ 聊天窗卡（52px 标题、48px 圆形更多钮、浅强调底消息区、白底气泡 14/1.6 圆角 14、输入区 pill 工具钮 + 圆角编辑框 + 右对齐计数 + 强调胶囊发送钮）；消息按列堆叠（时间居中 2px 内距、`_MsgIsMe_` 右对齐、tip 居中、自动回复说明独立发丝分隔）；整体高度 `calc(100vh - 172px)`，最小 480px；会话头像只圆角主头像层，外层 `overflow: visible` + `--bg1` 保留右下角小闪电标；侧栏卡 `box-sizing: border-box; width: 100%`、图标 `position: static` 复位并 `transform: none` 清掉 B站 残留的 `translateY(-50%)`（否则圆点上移 3px、齿轮上移 8px），圆点 6px 与齿轮 16px 同轴居中；聊天头像 `.b-img` / `picture` / `img` 统一 100% + `object-fit: cover`；
- **回复 / @ / 收到的赞**：一张玻璃卡 + `.interaction-item` 行（16×20 内距、hover 软强调、发丝分隔；头像 48px 圆，多头像改横向叠放 40px + 2px 页表面描边；UP 名强调色 14/600；正文 14/1.6 三行截断；时间 12 meta + 回复 / 点赞 28px 软强调胶囊钮；右侧 112×63 封面）；
- **系统通知（`#/system`）**：每条 `.notify-item` 独立玻璃卡（16×20 内距、标题 15/600 + 时间 12 meta、正文 14/1.65、链接强调色）；
- **消息设置（`#/config`）**：每个 `.config-content` 独立玻璃卡（18×20 内距）；标题 15/600 + 说明 12 meta；单选 18px 圆环（未选 `--pluma-line-strong`，选中强调蓝底 + 径向白点）；屏蔽词软强调胶囊 + 描边胶囊添加按钮；空区块（无 `.config-section` / 屏蔽词）用 `:has()` 隐藏；
- **柔光玻璃口径（宁缺毋滥）**：本页**没有任何页面级 `backdrop-filter`** —— 所有静态卡 / 列表 / 表单只用 0.82 tint + 发丝边 + 柔光阴影；真玻璃只在 Shadow 顶栏内；`prefers-reduced-transparency` / 不支持 blur 回退把 `--pluma-home-card-bg` 切到实色页表面；
- 滚动条统一 8px 透明轨道 + `--pluma-line-strong` 圆角 thumb（会话列表 / 聊天区 / 内容区）；
- 动效：hover / 选中过渡用 `--pluma-home-motion-duration` + `--pluma-ease`；`motion: false` 与 `prefers-reduced-motion` 归零。

## 三、验证

- 真机（bsk，1369×1202 浅色，窗口尺寸未改动）逐页复查：
  - `#/whisper`：会话列表 + 聊天窗两卡布局、选中会话后气泡 / 输入区 / 发送钮正常；
  - `#/reply`、`#/at`、`#/love`：交互行对齐、多头像叠放、封面 112×63；
  - `#/system`：通知卡片列表；
  - `#/config`：单选蓝点、空卡片隐藏；
  - 顶栏 Shadow 组件（导航 / 搜索 / Pluma 按钮 / 头像 / 快捷项）正常，无 Pluma 控制台错误。
- 单测：新增 `message-css.test.ts`（13 测）+ `controller.test.ts` 消息页 2 测；home-beautify 24 文件。
- `node scripts/verify.mjs` 21/21 全绿。

## 四、限制

- 私信页使用 CSS Modules 哈希类（`_Sidebar_15xnr_10` 等），已用属性前缀匹配降低改版风险；若 B站 改模块命名规范需同步更新选择器；
- 深色模式令牌已就绪但未在深色主题下真机实测。
