# ADR 0069：收藏弹窗卡片放大与视频页「添加到收藏夹」对话框重设计

- 日期：2026-12-25
- 状态：**已采纳**（用户 2026-12-25 晚按截图反馈）
- 相关：[ADR 0066](./0066-topbar-popover-anchor-and-hover-fixes.md)（历史 / 动态浮层卡片放大）、[ADR 0059](./0059-video-page-beautify.md)（视频播放页美化）
- 影响面：`src/content/home-beautify/topbar-css.ts`、`src/content/home-beautify/video-css.ts`、`tests/unit/content/home-beautify/{topbar,video-css}.test.ts`

---

## 一、背景

1. 首页顶栏「收藏」hover 弹窗在 ADR 0066 放大历史 / 动态卡片时未同步放大：收藏夹选项 32px 高 / 12px 字，视频卡缩略图 96×54 / 13px 标题，阅读吃力；
2. 视频详情页点「收藏」后弹出的「添加到收藏夹」对话框（`.bili-dialog-m > .bili-dialog-bomb > .collection-m-exp`）仍是 B站 原生白底直角卡片 + 位图复选框 + 灰色直角确定钮，与 MIUIX OS4 体系割裂。

## 二、决定

### 1. 首页收藏悬浮弹窗（`topbar-css.ts`）

沿用 ADR 0066 的历史 / 动态卡片口径：

- `.pt-hoverpop[data-kind='favPanel']` 宽 580 → **660px**（`.pt-hp-favfolders` 152 → 184px、`.pt-hp-favlayout` gap 10 → 12）；
- 收藏夹选项 `.pt-hp-folder`：高 32 → **40px**、字号 12 → **14px**、内边距 0 8 → 0 10；`.pt-hp-folder__count` 11 → **12px**；列表 gap 2 → 4；
- 视频卡片 `.pt-hp-fav`：封面 96×54 → **128×72**、标题 13/1.4 → **14/1.45**、作者 11 → **12px**、内边距 6 → **8px**、时长角标 10 → **11px**；
- 双栏滚动区 `.pt-hp-favfolders` / `.pt-hp-favvideos` 最大高 360 → **420px**，底部「全部收藏夹」36px / 13px。

### 2. 视频页「添加到收藏夹」对话框（`video-css.ts`）

新增 `buildVideoFavDialogRules()`，挂在 `html[data-pluma-home-beautify='on']` 下，全部走 `--pluma-*` 令牌，无 hex / rgb / `url(`：

- **柔光玻璃克制且正确**：只给这一处**瞬态弹层** `.bili-dialog-bomb` 真实 `backdrop-filter`，Showcase Glass Dialog 口径 420px 宽 / r32 圆角 / **`--pluma-home-glass-topbar-bg`**（0.62 透度，与 `--mui-mat-glass-bg` 同值；初版误用静态卡 `--pluma-home-glass-card-bg` 0.82，导致模糊几乎不可见、观感发灰）+ **`--pluma-home-glass-filter-surface`**（`blur(20px) saturate(1.6)`）+ 高光 `inset 0 1px 0 var(--pluma-home-card-border)` + 发丝描边 + `--pluma-home-glass-topbar-shadow`；scrim 由 B站 65% 黑降为 `color-mix(in srgb, var(--pluma-home-badge-bg) 50%, transparent)`（≈31%），让背后视频色彩透过玻璃柔化可见；列表行与底栏不铺第二层 blur；
- **单一滑动指示器**：压掉 B站 `.content` 的原生滚动条（`height:auto; overflow:hidden`），只留 `.group-list` 一个滚动容器 + MIUIX OS4 8px 圆角 thumb（`scrollbar-width: thin` / `scrollbar-color: var(--pluma-line-strong) transparent` + WebKit 伪元素）；
- 标题条 60px、16/600、发丝分隔（`.title::after` 统一 24px 内距）；关闭钮位图换 CSS 双线 × 并垂直居中；
- 收藏夹行 48px 高、hover 软强调；复选框位图换 18px 令牌化圆角方框，勾选态 `!important` 压回蓝底 + 居中 CSS 勾形（修正勾选后 hover 位图重叠与勾形偏斜）；计数右对齐 `margin-left: auto !important`；
- 新建收藏夹按 Showcase **Outlined 胶囊**（40px 高 / 1px 实线 `--pluma-line-strong` / 40px 全圆角），与列表间**无分隔线**，左右两端精确对齐收藏夹选项的勾选框左缘与 `x/1000` 计数右缘（即行内 10px 内距）；底部「确定」40px 全圆角胶囊，启用态强调蓝、禁用态 `--pluma-line` 灰；
- `prefers-reduced-transparency` / 不支持 blur 回退：弹层 `backdrop-filter: none`。

## 三、验证

- 真机（bsk，浅色，窗口尺寸保持不变）：
  - 首页收藏弹窗：收藏夹选项 40px / 14px，视频卡 128×72 / 14px 标题；
  - 视频页收藏对话框：420px r32 玻璃卡、60px 标题条、48px 收藏夹行、唯一滚动指示器、勾选后 hover 蓝底白勾无重叠、新建收藏夹 Outlined 胶囊（`x=446.3 / right=789.2` 精确对齐勾选框与 `x/1000` 末尾）；标题与底栏分隔线统一 `x=436.3..808.3`；点击复制 / 收藏动作零影响；无 Pluma 控制台错误。
- 单测：`topbar.test.ts` +1（收藏卡片与文件夹选项规格）、`video-css.test.ts` +1（对话框规格、单一指示器与回退）、柔光玻璃 blur 计数更新为「悬浮栏 + 瞬态收藏夹弹窗」各 webkit + 标准；home-beautify 23 文件 **542 测**。

## 四、限制

- 弹窗内「新建收藏夹」输入框由 B站 动态渲染，仍沿用其原生表单样式（仅容器与按钮令牌化）；
- 深色模式令牌已就绪但未在深色主题下真机实测。
