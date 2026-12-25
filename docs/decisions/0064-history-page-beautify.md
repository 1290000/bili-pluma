# ADR 0064：美化扩展到历史记录页（www.bilibili.com/history，复用首页 / 空间页 / 搜索页规格与组件 / 柔光玻璃克制）

- 日期：2026-12-25
- 状态：**已采纳**（用户 2026-12-25 要求：按美化首页的规格美化历史记录页；不得小修小补，复用首页 / 视频详情页 / 搜索结果页 / 个人空间页 / 动态首页 / 动态详情页美化过程中已用过的组件或参照 Showcase / MIUIX OS4 重构各组件各元素；注意柔光玻璃的运用「不多不少，宁缺毋滥」）
- 相关：[ADR 0031](./0031-page-level-visual-cleanup-boundary.md)（`content-home` 边界：只改外观）、[ADR 0052](./0052-home-beautify-integration.md)（接入与存储键）、[ADR 0055](./0055-home-beautify-v3.md)（v3 规格）、[ADR 0056](./0056-ui-kit-and-preact-in-page-ui.md)（令牌桥 / 体积预算）、[ADR 0058](./0058-search-page-beautify.md)（筛选 chips / 日期弹层 / 页脚玻璃卡）、[ADR 0059](./0059-video-page-beautify.md)、[ADR 0060](./0060-space-page-beautify.md)（`#biliMainHeader` + `.bili-video-card` 空间版规格 / sticky 导航胶囊 / 悬浮按钮）、[ADR 0061](./0061-topbar-panel-entry-and-roll-button.md)（顶栏 Pluma 入口）、[ADR 0062](./0062-dynamic-page-beautify.md)、[ADR 0063](./0063-dynamic-detail-page-beautify.md)
- 影响面：`src/content/home-beautify/{history-css,space-css,search-css,controller,selectors}.ts`、`entrypoints/content-home.content.ts`、`src/content/panel/preact/BeautifyTab.tsx`、`tests/unit/content/home-beautify/{history-css.test.ts,controller.test.ts}`、`tests/unit/content/panel-beautify-tab.test.ts`、`docs/decisions/0056-*.md`、`docs/02-ui-spec.md`、`docs/README.md`、`CHANGELOG.md`

---

## 一、范围与入口

- **作用页**：`www.bilibili.com/history`（旧地址 `/account/history` 会 302 到 `/history`，一并识别）。
  - 页面是 www 站内的 **Vue 子应用**：`header#biliMainHeader`（与空间页同一个共享 mini header）+ `#app > main.history-record`（CSR）+ `#biliMainFooter`（非空态下 B站 以 inline `height:0; overflow:hidden` 隐藏；空态 / 搜索无结果时露出）。
- **入口**：`content-home.content.ts` 的 `detectPage()` 对 `/history`、`/history/`、`/account/history`、`/account/history/` 返回 `'history'`，**只走美化分支**（不跑广告清理 / 首页净化）；`matches` 无需新增域（`www.bilibili.com` 早已登记）；`content-panel` 同样已覆盖 www（顶栏 Pluma 按钮可用）。
- **控制器**：`BeautifyPage` 增 `'history'`；`detectBeautifyPage()` 识别 `/history` 与 `/account/history`；锚点是 **`#biliMainHeader` + `main.history-record`**（缺任一 fail-closed abort）；**CSR 有界等待**（与空间页 / 动态页共用 `startAnchorWait`，≤10s MutationObserver，超时 warn-once 放弃）；不挂 resultbar、不预填搜索框。
- **顶栏**：原 `#biliMainHeader` 隐藏 → 复用 Shadow DOM Preact 顶栏（`readTopbarData` 直接命中 `.left-entry a[href]` / `.right-entry a[href]` / `.header-entry-mini img[data-src]`；搜索 placeholder 走兜底文案）；顶栏数据读取无需新增兜底分支。

## 二、复用首页 / 空间页 / 搜索页规格（不是另起一套）

- **共享构建器**：`scopeTokensCss` / `buildRootVars` / `buildGridBreakpointVars` / `buildPageRules`（`body::before` 固定壁纸 + `#app` color-mix 表面 + `padding-top: 76px`）。
- **空间页视频卡直接复用**：`space-css.ts` 的 `buildSpaceVideoCardRules(scope?, cardSelector?)` 改为可参数化并导出；历史页网格卡调用 `buildSpaceVideoCardRules(H, \`${H} .history-card.grid-mode .bili-video-card\`)` —— 历史卡内层本就是空间页同款 `.bili-video-card > __wrap > __cover > .bili-cover-card`（缩略图 / 底部渐变 stats / 时长药丸 / 固定两行标题 2.7em / 副标题 meta）。
- **日期弹层复用搜索页**：搜索页 `buildDatePickerMenuRules(menuPrefix)` 抽成导出函数（搜索页自身调用后输出逐字不变），历史页以 `${SCOPE} .search-date-picker .search-date-picker__menu` 前缀复用 —— 同一套玻璃弹层 + 日历格子 MIUIX 化。
- **页脚复用搜索页**：搜索页 `#biliMainFooter` 同结构（`.bili-footer > .b-footer-wrap`）→ `buildFooterBeautifyRules(rootSelector)` 抽出，历史页传 `#biliMainFooter`（空态露出时是玻璃卡页脚；非空态被 B站 inline `height:0` 隐藏，不受影响），并给外层容器 `background: transparent` 透出壁纸。
- **组件复用**：分段胶囊 tabs（搜索页 / 动态页同规格）、软强调胶囊按钮（工具栏 / 筛选 / 开关 / 批量管理）、分段胶囊内 chip（space `.radio-filter__item` 同规格）、白底深字徽标 `--pluma-home-badge-surface`（首页「直播中」同款）、时长药丸（空间页同款）、40×40 柔光玻璃悬浮浮钮（空间页 / 动态页同款）。
- **顶栏 Pluma 按钮 / 面板**：经 `content-panel` DOM 桥与 `documentElement[data-pluma-panel-*]` 正常开合（与其余页一致）。

## 三、历史记录页组件重构（MIUIX OS4）

| 组件 | 做法 |
| --- | --- |
| 页面容器 | `.main-head` / `.main-content` 统一 1440 居中 + `padding-inline: var(--pluma-home-gutter)` + `box-sizing: border-box`；`main.history-record` 透明 + `padding-bottom: 56px`；`html` 壁纸 + `#app` 表面来自 `buildPageRules()` |
| 页头 `.main-head` | 图标 40×40 强调色软底方片（圆角 12，压 inline `font-size:32px` → 24 `!important`）+ 标题 24/700 标题色；右侧「记录浏览历史」开关（B站 inline 蓝 / 灰 → `!important` 压成 `--pluma-home-accent-fill` / `--pluma-line-strong`，滑块页表面色）+ 发丝竖线 16 + 视图切换 34×34 玻璃方钮（图标 18 `!important`，hover 软强调） |
| sticky 筛选胶囊 `.main-breadcrumbs` | sticky `top: 72px` / `z-index: 90`；内层 `.breadcrumbs` 胶囊（padding 6 10、圆角 `--pluma-radius-float`、`--pluma-home-card-bg` + **真实 `backdrop-filter`** + edge / glow），宽度与内容同 1440 居中；展开「更多筛选」时面板在胶囊内向下展开（顶部发丝线分隔） |
| 分类 tabs | `.radio-tabs` 分段胶囊（padding 4 / 圆角 14 / 5% 标题色底）；`.radio-tabs__item` 36 高 / padding 0 14 / 圆角 10 / 13 500 meta；hover 软强调；`--active` 软强调底 + 强调文字 600；隐藏下划线光标 `.radio-tabs__cursor` |
| 工具栏按钮 | 更多筛选 / 清空历史 / 批量管理：34 高 pill、页表面 + 发丝线（`inset 0 0 0 1px --pluma-line`）、13/500 meta、hover 软强调；「批量管理」常态软强调（hover 强调填充 + 白字）；「删除」`--pluma-danger` 文字、disabled 0.45；图标继承文字色 |
| 搜索框 | pill 34 高 / 页表面 + 发丝线；`:focus-within` 强调色 2px 环；输入透明 13px 标题色；搜索钮 28 圆形 hover 软强调（图标 16 `!important`）；清除图标 meta |
| 更多筛选面板 | `.breadcrumbs__bottom` 内 `.filters` 纵向 flex gap 8 + 顶部发丝线；`.radio-filter__item` 32 高 pill（页表面 + 发丝线 / hover 软强调 / `--active` 强调填充 + 白字 600）；日期区间 132×32 12 圆角玻璃输入框（hover / active / selected 同搜索页）；日期弹层复用 `buildDatePickerMenuRules` |
| 批量管理 | `.select-all` 复选框 16×16 圆角 5（选中强调填充）+ 已选计数 13 meta + 竖线；卡片勾选框 `.bili-card-checkbox` 24×24 圆角 8 白底深字（`--visible` 显示、`--checked` 强调填充白勾）；遮罩层只接管点击 |
| 时间线 | `.history-timeline` 左 36 内边距（给日期标签留位）；`.anchor-track` 2px `--pluma-line-strong` 圆角；起点渐变轨道；圆点 `.section-anchor-icon .inner` 8px 页表面 + 2px 强调色环；日期标签 13/600 标题色不换行；滚动后 B站 把 `section-label fixed` 用 inline `top`（按它自己的 74px 栏算的 94px）钉在视口 → 顶部钉住的那份（`[style*="bottom: unset"]`）`translateY(44px)` 落到胶囊下方（130 + 8 缝），固定标签 z-index 80 低于胶囊 90 |
| 卡片网格 | `.section-cards` 自适应列 `repeat(auto-fill, minmax(224px, 1fr))`、gap 32 16、底部留白 48（B站 写死 4 列 250 + 100） |
| 网格卡 | 复用 `buildSpaceVideoCardRules`（玻璃卡面 / 4px 内边距 / 圆角 / 固定两行标题 / 时长药丸）；补历史页独有：直播角标 → 白底深字徽标 18 高 6 圆角；观看进度条 3px 底部贴圆角、进度色强调填充；时间角标 12 meta + 图标继承；删除钮 24×24 圆角 8 图标钮 hover 软强调（标题 `padding-right:30px` 不变） |
| 列表视图 | `.section-cards.list-mode` 单列 `minmax(0,1fr)` 最大 920 居中、gap 12；`.history-card.list-mode` 玻璃行卡（padding 8 + 卡片圆角 + edge/glow，hover 抬升）；左封面 176 宽圆角 + stats 药丸；右侧 `.info__top` 标题 15/500 两行 clamp + 右上 28×28 删除钮；`.info__bottom` meta 12（图标 14 继承色，作者 hover 强调色） |
| 右侧悬浮栏 | `.fixed-side-menu` padding 与内容同 gutter + `.content` 1440 居中；`.right-side` `top: auto; right: 0; bottom: 24px; left: auto; width: 40px`（gap 8）；`.feedback` / `.to-top` 40×40 圆角 `--pluma-radius-float` 玻璃卡 + **真实 `backdrop-filter`** + edge/glow，hover 软强调；「顶部」按钮显隐仍由 B站 `visibility` 控制（不覆盖） |
| 空态 / 页脚 | `.main-content .empty .tips` 14/500 meta；空态露出的 `#biliMainFooter` 复用搜索页玻璃页脚 + 外层透明 |
| 加载骨架 | `.history-skeleton-card .bili-skeleton-card__cover` 封面圆角 |

## 四、柔光玻璃口径（不多不少，宁缺毋滥）

- **页面级 `backdrop-filter` 只给 4 类浮层**：① sticky 筛选胶囊 `.main-breadcrumbs .breadcrumbs`（常驻 chrome，与空间页导航胶囊同规格）；② 右侧悬浮浮钮 `.right-side > *`（新版反馈 + 顶部）；③ 日期选择弹层（瞬态浮层，复用搜索页）；④ 页脚图标二维码 / 微信弹层（瞬态浮层，复用搜索页页脚规则）。
- **所有静态表面不铺 blur**：卡片网格 / 列表行卡 / 页头 / 筛选面板 / 筛选 chips / 开关 / 批量勾选框一律 0.82 tint + 发丝边 + 柔光。
- `prefers-reduced-transparency` / 不支持 `backdrop-filter` 回退块：`--pluma-home-card-bg` 改实色页表面，并显式关闭筛选胶囊 / 悬浮浮钮 / 日期弹层 blur。
- Shadow 内顶栏 / 弹层 / 搜索联想 / hover 浮层的真玻璃在 `topbar-css.ts`，不在此文件。

## 五、交互 / 既有功能共存（零逻辑改动）

- 纯 CSS 注入 + 既有 Shadow 顶栏：不改历史页 Vue 组件结构、不注入脚本、不拦截请求；tabs 切换（综合 / 视频 / 直播 / 专栏）、更多筛选（时长 / 时间 / 设备 / 日期区间）、搜索、清空历史、批量管理（全选 / 删除 / 退出管理）、卡片点击跳转、单条删除、视图切换（网格 / 列表）、滚动置顶、记录开关全部沿用 B站 逻辑。
- 面板总开关 / 5 个视觉参数沿用同一存储键；`hoverFx` 只给网格卡 `.history-card.grid-mode .bili-video-card` 与列表行卡 `.history-card.list-mode` hover 抬升 + 悬浮阴影；`motion` 关 / `prefers-reduced-motion` 对 tabs / chips / 按钮 / 开关 / 视图切换 / 搜索框 / 卡片 / 删除钮 / 勾选框 / 悬浮浮钮统一 `transition-duration: 0s`。
- 顶栏搜索 / 分区浮层 / hover 浮层 / 头像链接与首页同源；顶栏 Pluma 按钮经 `content-panel` DOM 桥开合面板。

## 六、边界 / 不变量 / 体积

- 纯 MV3 / 无新权限、依赖、消息类型；默认关、严格 `=== true`、关闭零残留；所有规则挂在 `html[data-pluma-home-beautify='on']` 下；历史页选择器统一以 `#app` 为作用域（页脚 / 顶栏宿主除外）。
- 生成规则无 hex / rgb / hsl 字面量、无 `url(`、无 `:host` / `:root`。
- `!important` 白名单（历史页）：① 隐藏原顶栏宿主 `display: none;`；② 页头图标压 inline 字号 `font-size: 24px !important;`；③ 记录开关压 inline `border-color / background-color: var(--history-brand-color)`（未选 / 选中两态）；④ 视图切换图标 `font-size: 18px !important;`；⑤ 筛选按钮箭头 / 搜索图标 / 列表删除图标 / 列表 meta 图标压 inline 字号；⑥ motion 关 / `prefers-reduced-motion` 的 `transition-duration: 0s`；⑦ 复用搜索页页脚 / 日期弹层规则自带的 `!important`。
- **体积预算修订**：`content-home.js` raw **392,307 B** / gzip **77,543 B** → 预算由 raw ≤ 380 KB / gzip ≤ 78 KB 修订为 **raw ≤ 400 KB / gzip ≤ 80 KB**（见 [ADR 0056](./0056-ui-kit-and-preact-in-page-ui.md) §四）。

## 七、验证

- 单测：新增 `tests/unit/content/home-beautify/history-css.test.ts`（16 测）；`controller.test.ts` +4（`detectBeautifyPage` / page:history 注入 / 缺 `main.history-record` 有界等待后 warn-once fail-closed / 根晚挂载自动注入）；`panel-beautify-tab.test.ts` 提示文案更新；`tests/unit/content/home-beautify` 20 文件 **491 测**；`npx tsc --noEmit` 0 错。
- 真机 bsk（登录态 1260 视口浅色）：
  - `www.bilibili.com/history`：Shadow 顶栏 + Pluma 按钮（大会员 / 消息 / 动态 / 收藏 / 历史 / 创作中心 / 投稿 / 头像均正常）；页头（时钟软底方片 + 24/700 标题 + 记录开关 + 视图切换）；sticky 筛选胶囊（滚动后停 72px，tabs / 更多筛选 / 搜索框 / 清空历史 / 批量管理）；展开更多筛选（时长 / 时间 / 设备 chips + 日期区间 + 玻璃日期弹层圆角 16 / 0.82 / blur 20）；时间线（轨道 / 圆点 / 今天昨天标签；滚动后固定标签落到胶囊下方）；4 列自适应卡片网格（直播角标白底深字、进度条 3px 强调色、标题两行、时长药丸、删除钮）；视频 Tab 与综合 Tab 切换；搜索无结果空态（提示 meta 色 + 玻璃页脚卡）；批量管理（全选 / 已选计数 / 删除危险色胶囊 / 勾选框白底 → 选中强调填充白勾）；列表视图（单列 920 玻璃行卡）；右侧 40×40 悬浮浮钮对齐内容右缘；无横向滚动条（sw == cw 1260）；无控制台错误。
- `node scripts/verify.mjs` 21/21 全绿。
- 体积：`content-home.js` raw **392,307 B** / gzip **77,543 B**（≤ 新预算 400 KB / 80 KB）；`content-panel.js` raw 266,769 B / gzip 88,524 B。

## 八、已知限制

- 深色主题未真机实测（令牌与浅色同源，单测覆盖生成结果）。
- 顶栏搜索 placeholder 使用兜底文案（页面无居中搜索框 DOM）。
- 日期选择弹层内部少量 dp 组件（年 / 月切换面板、禁用日期）沿用搜索页规则，未逐一重绘。
- 历史页内部业务浮层（单条删除确认、清空历史确认、搜索联想下拉等）未重绘；只覆盖常驻页面与已登记组件。
- B站 品牌徽标（等级 / 大会员 / 粉丝牌 / 直播角标图形 / 空态插画）保留原图 / 原色。
- 窄屏未做移动端适配（筛选栏无换行降级）。
