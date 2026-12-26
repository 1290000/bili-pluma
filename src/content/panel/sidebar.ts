/**
 * Pluma 悬浮控件（原「页内侧栏面板」的骨架）—— 胶囊 ⇄ 悬浮面板。
 * ⚠️ 文件名 sidebar.ts / 导出名 mountSidebar / PANEL_CSS 是**历史名**，被 4 个
 *    源码守卫测试与 13 个测试文件引用；改名 = 无收益的大面积机械改动，不做。
 *
 * ## 形态（ADR 0053；2026-12-22 用户裁决：Preview 式 Pluma 悬浮控件）
 *
 * ```text
 * 收起：  ┌──────────┐
 *         │ ✦ Pluma  │   ← 胶囊（36px 高、pill 圆角、材质与面板同一层）
 *         └──────────┘
 * 展开：  ┌────────────────────┐
 *         │ Pluma      诊断 ⟲ ×│   ← header 是拖拽把手
 *         │ （面板主体）         │
 *         └────────────────────┘
 * ```
 *
 * - 位置：`panel.style.right/top`（视口 px；存 right 不存 left）；默认 dock {16,132}；
 *   `EDGE = 8`，视口变化 / 展开 / 收起 / 拖拽 / 重置时 clamp（`offsetWidth <= 0` 跳过）。
 * - 交互：点胶囊展开；× / ESC 收起；鼠标离开**不**收起；点面板外**不**收起（非模态）。
 * - 焦点：展开后聚焦当前 Tab；收起后若焦点在 sheet 内或为空 → 回胶囊。
 * - 监听：`document` 的 keydown（**捕获阶段**，抢在 B站 自己的 ESC 之前）+ `window` 的
 *   resize；`dispose()` 必须把这两个都摘掉。
 *
 * ## 为什么要停止事件冒泡
 *
 * 面板浮在 B站 页面之上，点击会经 DOM 冒泡被页面自己的监听器接住
 * （首页推荐卡片的跳转、播放器的点击暂停）。所以每个交互点都要
 * `stopPropagation()`，与 `badge.ts` 的做法一致。
 */

import { iconClose, iconDiagnostics, iconRecenter, iconSparkle } from './dom';

/** 面板自己的样式。**全部用 `tokens.css` 的变量，不许硬编码颜色**（`02-ui-spec.md` §6） */
export const PANEL_CSS = `
.panel {
  position: absolute;
  pointer-events: none;
  font-family: var(--pluma-font-sans);
  user-select: none;
}

/* ── 收起态：胶囊（Pluma 悬浮控件，ADR 0053） ──
   36px 高（与 --pluma-h-row 同档）、pill 圆角、padding 0 12px。
   命中区就是胶囊本身（宿主与 .panel 都是 pointer-events:none，只有它和 .sheet 是 auto）。
   材质照抄旧贴边条与 .sheet：::before 铺 --pluma-menu-fill + --pluma-menu-blur，
   容器本身 transparent + box-shadow（elevation-prominent）—— 一层材质，不叠框。 */
.capsule {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 36px;
  padding: 0 12px;
  border: 0;
  border-radius: var(--pluma-radius-pill);
  background: transparent;
  box-shadow: var(--pluma-elevation-prominent);
  color: var(--mui-color-on-surface);
  font-family: inherit;
  font-size: var(--pluma-font-body);
  font-weight: var(--pluma-font-weight-strong);
  line-height: 1;
  cursor: pointer;
  pointer-events: auto;
  position: relative;
  isolation: isolate;
}

.capsule::before {
  content: '';
  position: absolute;
  inset: 0;
  z-index: -1;
  border-radius: inherit;
  background: var(--pluma-menu-fill);
  backdrop-filter: var(--pluma-menu-blur);
  pointer-events: none;
  transition: background-color var(--pluma-duration) var(--pluma-ease);
}

/* hover 靠把材质调「实」表达（混 20% surface），不再整块换底色 —— 与旧贴边条同配方 */
.capsule:hover::before {
  background: color-mix(in srgb, var(--pluma-menu-fill) 80%, var(--mui-color-surface));
}

/* 键盘用户也要看得见焦点 —— 胶囊是原生 button（Enter/Space 自动触发） */
.capsule:focus-visible {
  outline: 2px solid var(--mui-color-primary);
  outline-offset: 2px;
}

.capsule-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 auto;
}

.capsule-label {
  white-space: nowrap;
}

/* 有新版本：胶囊上多一颗 6px 强调色圆点（默认不占位）。
   读屏用户靠 aria-label（setUpdateDot 同步切），圆点本身 aria-hidden。 */
.capsule-dot {
  display: none;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--mui-color-primary);
  flex: 0 0 auto;
}

.capsule.has-update .capsule-dot {
  display: block;
}

/* ring 画在材质层 ::before 的 inset 上，不给容器加 border（一层材质，不叠框） */
.capsule.has-update::before {
  box-shadow: inset 0 0 0 1px var(--mui-color-primary);
}

/* ── 展开态：悬浮面板（ADR 0053） ──
   336px（2026-12-22）：内容区 = 336 − 左右 padding 28 = **308px**。
   六个 Tab 等分：gap 2 × 5 = 10 → 每格约 49.67px；中文两字 13px 约 26px，
   余量约 23.7px —— 不缩字号、不改图标。
   ⚠️ 再加 Tab 必须重算本行，并按窄屏规则复核 320 宽（max-width: calc(100vw - 16px)）。
   max-height 取 148 = 默认 dock top 132 + 16：默认位置下不会顶出视口底，
   拖到别处由 clamp 兜。 */
.sheet {
  display: none;
  flex-direction: column;
  box-sizing: border-box;
  width: 336px;
  max-width: calc(100vw - 16px);
  max-height: min(600px, calc(100vh - 148px));
  padding: 12px 14px 14px;
  /* 底板 = **一层材质**，不再是"实色 + 描边 + 投影"三件套（2026-11-16 改版，方案 §2.2）。
     材质必须铺在 ::before 而不是 .sheet 上：写在容器上会让后代（二级浮层）拿到
     新的 fixed 包含块，定位整体错位 —— 这是 DSH 「MenuSurface.module.css」 的原话。
     border 也必须为 0：0.5px 描边是 elevation 的**第一层**，两者并存会画成双线。 */
  border: 0;
  border-radius: var(--pluma-radius-float);
  color: var(--mui-color-on-surface);
  font-size: var(--pluma-font-body);
  line-height: 1.5;
  pointer-events: auto;
  position: relative;
  isolation: isolate;
  box-shadow: var(--pluma-elevation-prominent);
}

/* 材质层：70% 近白 + 40px 模糊（照搬 DSH 的值，见 tokens.css）。
   「inset:0」 + 「z-index:-1」 + 「border-radius:inherit」：只铺在内容下面，且跟着容器圆角走。
   ⚠️ 容器上不许出现 「opacity」 —— 那会让材质停止采样页面，模糊直接失效。 */
.sheet::before {
  content: '';
  position: absolute;
  inset: 0;
  z-index: -1;
  border-radius: inherit;
  background: var(--pluma-menu-fill);
  backdrop-filter: var(--pluma-menu-blur);
  pointer-events: none;
}

/* 回退：内核不认 backdrop-filter 时，只剩一层 70% 透明 —— 换成实色。
   v1 只支持 Chrome/Edge（AGENTS §3 第 9 条），但"不认"不等于"不存在"：
   旧内核、被禁用的 GPU 合成都可能走到这里，那时面板会变成"能看见页面文字"。 */
@supports not (backdrop-filter: blur(1px)) {
  .sheet {
    background: var(--mui-color-surface);
  }

  .sheet::before,
  .capsule::before {
    display: none;
  }

  .capsule {
    background: var(--mui-color-surface);
  }
}

/* 系统级"减少透明"偏好：直接给实色，不跟用户对着干 */
@media (prefers-reduced-transparency: reduce) {
  .sheet {
    background: var(--mui-color-surface);
  }

  .sheet::before,
  .capsule::before {
    display: none;
  }

  .capsule {
    background: var(--mui-color-surface);
  }
}

/* 展开时隐藏胶囊：与 .sheet 二选一 */
.panel.open .capsule {
  display: none;
}

/* 顶栏 Pluma 按钮接管入口时隐藏悬浮胶囊（ADR 0061）：面板本体 / 位置 / 拖拽不变 */
.panel.capsule-hidden .capsule {
  display: none;
}

.panel.open .sheet {
  display: flex;
}

.sheet-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-bottom: 8px;
  /* 面板里**唯一**一条横贯线（2026-11-16 改版：Tab 行那条已删）。
     走 --mui-color-divider（细分隔线）而不是 --mui-color-outline（描边）：
     后者在半透明白底上会显成一道灰杠，divider 才是"发丝"。 */
  border-bottom: 0.5px solid var(--mui-color-divider);
  /* 拖拽把手（ADR 0053）：整条 header 是把手；落在按钮上时由 pointerdown 的判据让路 */
  cursor: grab;
  touch-action: none;
  user-select: none;
}

.panel[data-dragging="true"] .sheet-head {
  cursor: grabbing;
}

.sheet-title {
  font-size: var(--pluma-font-title);
  font-weight: 600;
  letter-spacing: 0.2px;
}

.close {
  /* 24×24（2026-11-16 改版，原 20×20）：图标按钮的命中区下限。
     「×」字符换成内联 SVG —— 字形在不同中文字体里基线与宽度都不一样，
     控件尺寸不该交给字体（见 dom.ts 的 iconClose）。 */
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: none;
  border-radius: var(--pluma-radius-control);
  background: transparent;
  color: var(--mui-mat-glass-fg-muted);
  font-family: inherit;
  line-height: 1;
  cursor: pointer;
  transition:
    background-color var(--pluma-duration) var(--pluma-ease),
    color var(--pluma-duration) var(--pluma-ease);
}

.close:hover {
  background: var(--mui-color-primary-soft);
  color: var(--mui-color-on-surface);
}

/* ── 头部右侧的按钮组（2026-11-21，入口重排 C-2）──
   诊断图标与 × 并排，两者都是 24×24 的图标按钮，用 gap 2px 贴住：
   图标本身的墨迹比命中区小一圈，2px 的间隙在视觉上已经是"分开的两个控件"，
   更大的 gap 会让整组从标题右侧"飘"出来。 */
.sheet-actions {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 2px;
}

/* ── 全局诊断入口（2026-11-21，入口重排 C-2）──
   ## 为什么提到 sheet-head 而不是留在某个 Tab 里
   诊断回答的是"这个扩展此刻健不健康"，与用户正在看哪一页毫无关系。
   留在「显示」Tab 时，用户在「画质」页发现画质不对，得先切到「显示」才找得到
   排查入口 —— 而那时他已经忘了要查什么。

   ## 与 .close 共用同一套尺寸口径
   24×24 命中区 / --pluma-radius-control / 120ms 只动颜色。
   ⚠️ **强调色只给"当前 / 可执行"（D2）**：静止态是 --mui-mat-glass-fg-muted，
   hover 才升到 --mui-color-on-surface。这里**不用蓝色** —— 蓝意味着"这是当前页 / 现在该点它"，
   而诊断是一个常驻的次要入口，抢注意力会误导。

   ⚠️ 千万不要把这两个规则合成一条 「.close, .diag-open」 选择器：.close 的注释
   已经在解释它自己的尺寸来源，合写会让"改一个控件顺手改了另一个"。

   ⚠️ 本段属于 PANEL_CSS 的模板字符串，注释里**不许出现反引号**（会提前终止模板），
   所以选择器一律用 「」 包，不写成 markdown 行内代码。 */
.diag-open {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: none;
  border-radius: var(--pluma-radius-control);
  background: transparent;
  color: var(--mui-mat-glass-fg-muted);
  font-family: inherit;
  line-height: 1;
  cursor: pointer;
  transition:
    background-color var(--pluma-duration) var(--pluma-ease),
    color var(--pluma-duration) var(--pluma-ease);
}

.diag-open:hover {
  background: var(--mui-color-primary-soft);
  color: var(--mui-color-on-surface);
}

/* 键盘用户也要看得见焦点 —— 图标按钮没有文字，失焦时"我在哪"完全靠这一圈 */
.diag-open:focus-visible {
  outline: 2px solid var(--mui-color-primary);
  outline-offset: 1px;
}

/* ── 重置面板位置（ADR 0053）──
   与 .diag-open / .close 同一套 24×24 口径（不合并选择器：三者尺寸来源各自独立）。
   永远渲染（位置重置始终有意义；与 .diag-open 的"不传就不画"不同）。 */
.float-reset {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: none;
  border-radius: var(--pluma-radius-control);
  background: transparent;
  color: var(--mui-mat-glass-fg-muted);
  font-family: inherit;
  line-height: 1;
  cursor: pointer;
  transition:
    background-color var(--pluma-duration) var(--pluma-ease),
    color var(--pluma-duration) var(--pluma-ease);
}

.float-reset:hover {
  background: var(--mui-color-primary-soft);
  color: var(--mui-color-on-surface);
}

.float-reset:focus-visible {
  outline: 2px solid var(--mui-color-primary);
  outline-offset: 1px;
}

.skeleton {
  margin: 10px 0 0;
  padding: 10px;
  border-radius: var(--pluma-radius-control);
  background: var(--mui-color-primary-soft);
  color: var(--mui-color-on-surface);
  font-size: var(--pluma-font-caption);
  line-height: 1.45;
}

/* ── 展开区里的面板主体（阶段 2）──
   尺寸按 02-ui-spec §1：面板比 popup 窄一档，但同样不许出现横向滚动。
   高度改由 .sheet 的 max-height 管总高（ADR 0053）：.panel-body 弹性占满剩余高度，
   .panel-content 自己纵向滚动；旧的 max-height 上限已删（两处会打架）。 */
.panel-body {
  display: flex;
  flex-direction: column;
  min-height: 0;
  flex: 1 1 auto;
  margin-top: 8px;
}

/* ── Tab 栏 ──
   ## 六个 Tab 放得下（ADR 0053，2026-12-22 改版重算：336 宽）
   .sheet 336px 减左右 padding 28px = 308px，再减 5 个 gap（2px × 5 = 10px）= 298px。
   .tab 是 flex 1 1 0，每格约 **49.67px**。
   中文「画质」在 13px 字号下约 26px，横向零 padding、纵向 min-height 32px，
   余量约 23.7px —— 不缩字号，也不需要改成图标。
   ⚠️ 再加 Tab 必须重算本行，并按窄屏规则复核 320 宽（.sheet 的 max-width）。

   ## 为什么从「浅蓝圆角底」改成「下划线」（2026-11-16）
   参考图实测：激活项 = 蓝字 + 2px 下划线，**没有底色块**
   （截图里 83 个实心蓝像素 ≈ 2px × 40px 的一条，正好是下划线）。
   底色块在五格等分时会把每格都画成一个按钮，整条读起来像工具栏；
   下划线只标记"当前在哪一页"，符合 02 §0 的查看器定位。 */
.tabs {
  display: flex;
  gap: 2px;
  /* 无 border-bottom：整块面板只剩 sheet-head 那一条横贯线。
     这里也不留 padding-bottom —— 下划线与内容之间的呼吸由 .panel-content 的
     padding-top 给，多一层 padding 会让下划线浮在半空。 */
  padding-bottom: 0;
}

.tab {
  /* 红点用绝对定位挂在右上角，所以这里必须是定位上下文 */
  position: relative;
  flex: 1 1 0;
  display: flex;
  align-items: center;
  justify-content: center;
  /* border-box：min-height 要含那 2px 下划线，否则切 Tab 时行高会多 2px */
  box-sizing: border-box;
  min-height: var(--pluma-h-tab);
  padding: 0;
  border: none;
  /* 透明下划线占位：激活只换颜色，**不改变行高**（否则每次切 Tab 内容都跳 2px） */
  border-bottom: 2px solid transparent;
  border-radius: 0;
  background: transparent;
  color: var(--mui-mat-glass-fg-muted);
  font-family: inherit;
  font-size: var(--pluma-font-body);
  cursor: pointer;
  transition:
    color var(--pluma-duration) var(--pluma-ease),
    border-color var(--pluma-duration) var(--pluma-ease);
}

/* hover 只改文字色，**不给底色** —— 底色会和"激活"抢注意力（D2） */
.tab:hover {
  color: var(--mui-color-on-surface);
}

/* 「关于」Tab 的红点：有新版本时出现。
   用圆点而不是数字 —— 这里没有"几条"的概念，数字会被读成未读消息数。 */
.tab-dot {
  position: absolute;
  top: 4px;
  right: 6px;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--mui-color-error-text, #d33);
}

.tab-dot[hidden] {
  display: none;
}

/* ── 「关于」Tab 的组间距：**已升级为全局规则**（2026-11-16 裁决 E）──
   原来这里有一条「.tab-pane.about-pane { gap: 12px }」，理由写在它的注释里：
   "关于页不协调的根因是组间距与组内间距同值"。但那是**所有 Tab 的**问题，
   只给关于页打补丁意味着每加一个 Tab 都要再打一次。
   现在 「.tab-pane」 全局 12px，「.about-pane」 这个修饰类已经**没有样式职责**，
   从 DOM 里删掉了（契约测试同步移除）。 */

/* 元信息卡：与 「.unlock-card」 **同一款**（padding / 边框 / 圆角 / 底色），
   不新造一套卡视觉。卡内 4px 是"行距"，与组间距 12px 是两个量级。
   2026-11-16：底换 --pluma-card（半透明）—— 用户真机反馈「关于页这块白底突兀」，
   与解锁卡同一天、同一个原因，一次改齐。 */
.about-meta {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 8px 10px;
  /* 与 .unlock-card 同一档描边（见上） */
  border: 0.5px solid var(--mui-color-divider);
  border-radius: var(--pluma-radius-card);
  background: var(--pluma-card);
}

/* 卡头：标题左、状态徽标右 —— 与 「.unlock-head」 同一模式 */
.about-meta-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

/* 卡内的节标题沿用 「.diag-section」 的排版，只把它自带的外边距归零。
   同样用两个类提权重（理由同上：这条块在 「.diag-section」 之前） */
.diag-section.about-meta-title {
  margin: 0;
}

/* 数值等宽：三行的 「v1.x.y」 才能上下对齐，否则每次版本变化数字都左右跳 */
.about-meta .diag-value {
  font-variant-numeric: tabular-nums;
}

/* 「上次检查」不是主角，值也用 muted —— 否则三个值权重一样，看不清哪个是重点 */
.about-meta .diag-value.soft {
  color: var(--mui-mat-glass-fg-muted);
}

/* 主操作按钮：只换填充与字重，**高度/圆角/字号完全沿用 「.acct-btn」**。
   不复用 「.primary-btn」 —— 它字号是 body、还带 「margin-top:2px」，
   与 「.acct-btn」 并排会不等高、基线错开。

   ## 只剩一个名字（2026-11-27 23:14）
   曾经有两个选择器共享同一份声明：
   - 「.acct-btn.accent」 —— 历史名，用在「关于」Tab 的「立即更新」
   - 「.acct-btn.primary」 —— 语义名，用在未登录引导卡的主按钮

   引导卡删掉之后 .acct-btn.primary **没有任何使用者**，已合并回只剩 .acct-btn.accent。
   ⚠️ 不要为了"语义更准"再加第二个名字 —— 一个没人用的类名只会让下一次改版
   以为它还在某处生效。 */
.acct-btn.accent {
  border-color: var(--mui-color-primary);
  background: var(--mui-color-primary);
  color: var(--mui-color-on-primary);
  /* 主操作加粗到 600（§6.3 只许 400/600）。与次按钮的差别从"只有底色"
     变成"底色 + 字重"，一眼能分出主次。 */
  font-weight: 600;
}

/* 实心按钮的 hover 不能再叠 「.acct-btn:hover」 那层浅底（会出现"半蓝半灰"），
   改用轻微提亮 */
.acct-btn.accent:hover:not(:disabled) {
  background: var(--mui-color-primary);
  filter: brightness(1.06);
}

/* 实心按钮的按下反馈比次按钮略轻（0.96 vs 0.94）：它底色饱和，
   同样幅度压暗时对比更强，不需要更多。 */
.acct-btn.accent:active:not(:disabled) {
  filter: brightness(0.96);
}

/* 英文外链降级为**文字链接**：仍然可聚焦、可键盘触发（它还是个 <button>），
   只是不再和主操作抢同样的视觉重量 —— 三个等大按钮看不出主次。 */
.btn-link {
  align-self: flex-start;
  padding: 0;
  border: none;
  background: transparent;
  color: var(--mui-mat-glass-fg-muted);
  font-family: inherit;
  font-size: var(--pluma-font-caption);
  cursor: pointer;
}

.btn-link:hover {
  color: var(--mui-color-on-surface);
  text-decoration: underline;
}

/* 功能与署名之间**唯一**一条分隔线。
   ⚠️ 用 「height:0」 + border，不用 「height:1px」 + background —— 后者在 1.5x/2x
   屏上会被拉成 2px 灰条，看起来发毛；0.5px 的 border 会按 DPI 正确取整。 */
.about-divider {
  height: 0;
  border-top: 0.5px solid var(--mui-color-outline);
}

/* 署名区：一块，内部 6px */
.about-credit {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.about-credit .diag-section {
  margin: 0;
}

/* 「关于」Tab 的贡献者清单：两列换行，头像 + login */
.contributors {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 10px;
}

.contributor {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 4px;
  border: none;
  border-radius: var(--pluma-radius-control);
  background: transparent;
  color: inherit;
  font-family: inherit;
  font-size: var(--pluma-font-caption);
  cursor: pointer;
}

.contributor:hover {
  background: var(--mui-color-primary-soft);
}

.contributor-avatar {
  width: 20px;
  height: 20px;
  border-radius: 50%;
  flex: 0 0 auto;
}

.contributor-avatar[hidden] {
  display: none;
}

/* 名字用正文色（不是 muted）：这一排要读起来像**署名**，不是一排待点按钮 */
.contributor-name {
  color: var(--mui-color-on-surface);
}

/* 激活态 = 蓝字 + 2px 下划线，**没有底色**（2026-11-16 改版）。
   显式写 background: transparent，而不是"悄悄删掉老那条浅蓝底" ——
   这样下一个人想加"选中底色"时必须先动这一行，动不了就会看见冲突。 */
.tab.active {
  background: transparent;
  color: var(--mui-color-primary-text);
  border-bottom-color: var(--mui-color-primary);
  font-weight: var(--pluma-font-weight-strong);
}

.panel-content {
  overflow-y: auto;
  min-height: 0;
  flex: 1 1 auto;
  padding-top: 8px;
  scrollbar-width: thin;
  scrollbar-color: var(--mui-color-outline) transparent;
}

/* v3.1 滚动条：Showcase base.css 同款（透明轨道 + 8px 圆角 thumb，hover 变深） */
.panel-content::-webkit-scrollbar {
  width: 8px;
  height: 8px;
}

.panel-content::-webkit-scrollbar-track {
  background: transparent;
}

.panel-content::-webkit-scrollbar-thumb {
  background: var(--mui-color-outline);
  border-radius: var(--mui-radius-full);
}

.panel-content::-webkit-scrollbar-thumb:hover {
  background: var(--mui-color-text-tertiary);
}

/* 组间距 **12px，全局唯一值**（2026-11-16 裁决 E）。
   原来是 6px —— 组与组、组与组内元素同值，读起来是一条没有层级的长列表。
   组内自己用 4px（卡内行距）与 6px（同组控件）拉开，见各组件。
   ⚠️ 「.about-pane」那个局部补丁已删：它是同一个问题的第一次发作。 */
.tab-pane {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

/* ── 状态胶囊 ──
   颜色只来自 tokens.css（02-ui-spec §6）。neutral 用 muted 文字色，
   其余三档各用一个语义色 —— 与 popup 的胶囊同一套语义。 */
.pane-head {
  display: flex;
  align-items: center;
  /* 2026-11-23（第 4 步）：胶囊右侧多了 BV chip，需要一个固定间距 */
  gap: 8px;
  /* 2026-11-28：胶囊后面可能跟一句行内注脚（「还没配置取流账号」）。
     窄屏时让它自己折到第二行，否则长文案会把 BV chip 挤出面板。 */
  flex-wrap: wrap;
}

/* 胶囊后面的**行内注脚**（2026-11-28）。
   它回答的是"「未配置」是什么意思"，跟胶囊同一行读才通顺。

   ⚠️ 实测间距 = .pane-head 的 gap(8px) + 这里的 margin-left(8px) = **16px**。
   不复用 gap 那一份是刻意的（用户要求"跟在胶囊后面"要看得出来）：
   16px 恰好是「组内」与「组间」之间的那一档，而 8px 会让它读成胶囊的一部分。
   若将来觉得太宽，改这里的 margin 而不是动 .pane-head 的 gap（那个还管 BV chip）。

   颜色/字号都走 token（02-ui-spec §6）；**不加任何分隔符**（别发明点号之类的新文案）。

   本段禁止写反引号（模板字符串内部，会把 PANEL_CSS 提前闭合）。 */
.pane-line-inline {
  margin-left: 8px;
  color: var(--mui-mat-glass-fg-muted);
  font-size: var(--pluma-font-caption);
  align-self: center;
}

/* 胶囊 18px 高（2026-11-16 度量）：原来靠 padding + line-height 撑出约 19.4px，
   高度随字号漂；写死高度后，胶囊与它旁边 11px 文字的基线才对得稳。 */
.pill {
  display: inline-flex;
  align-items: center;
  height: 18px;
  padding: 0 8px;
  border-radius: var(--pluma-radius-pill);
  font-size: var(--pluma-font-caption);
  line-height: 1;
}

.pill-neutral {
  background: color-mix(in srgb, var(--mui-mat-glass-fg-muted) 16%, transparent);
  color: var(--mui-color-on-surface);
}

/* 「事实：正常」用绿，不用蓝（2026-11-16 裁决 A）。
   蓝从此只表示「交互：当前/去做」—— 两者之前撞在一起，扫一眼分不出哪条是状态。 */
.pill-good {
  /* 文字与底色是同一个绿，所以对比度靠绿够深而不是底够淡：
     ok 压深一档之后，16% 底上才过 4.5:1（压之前只有 4.07） */
  background: color-mix(in srgb, var(--mui-color-success) 16%, transparent);
  color: var(--mui-color-success);
}

.pill-warn {
  background: color-mix(in srgb, var(--mui-color-warning) 18%, transparent);
  color: var(--mui-color-warning);
}

.pill-bad {
  background: color-mix(in srgb, var(--mui-color-error-text) 16%, transparent);
  color: var(--mui-color-error-text);
}

/* ── BV 号 chip（2026-11-23，第 4 步；C-3 裁决）──
   ## 静止态为什么**没有**底色和边框
   它紧挨着状态胶囊。胶囊已经有底色（按 tone 分四色），chip 再上底色就是
   两个色块并排抢注意力 —— 而 BV 是一个"你要用的时候才拿走"的值，
   不是状态。所以静止态只有等宽文字。

   ## hover 为什么浮 6px 圆角浅蓝底
   浅蓝（--mui-color-primary-soft）在 D2 裁决里的语义是「可交互」，
   正好回答"这行字能点吗" —— 不需要额外的下划线或图标。
   6px 圆角小于 --pluma-radius-control（8px）是刻意的：chip 只有 18px 高，
   用 8px 会显得像个药丸，反而与旁边的胶囊撞型。

   ## 用 color-mix 而不是新令牌
   bv-copied / bv-failed 用的是 --mui-color-success / --mui-color-error-text 的 16% 混色，
   与 .pill-good / .pill-bad 同一套配方（那里也是 16%）—— 不新造令牌，
   明暗两套主题自动一致。

   ⚠️ 本段在 PANEL_CSS 模板字符串内部，注释里**不许出现反引号**（会提前终止模板）。
   选择器一律直接写，不写成 markdown 行内代码。 */
.bv-chip {
  flex: 0 0 auto;
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  height: 18px;
  padding: 0 6px;
  border-radius: 6px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: var(--pluma-font-caption);
  line-height: 1;
  letter-spacing: 0.02em;
  color: var(--mui-mat-glass-fg-muted);
  cursor: pointer;
  transition:
    background-color var(--pluma-duration) var(--pluma-ease),
    color var(--pluma-duration) var(--pluma-ease);
}

/* 只在真能复制时才给 hover 底。不可点的两种态是 .bv-chip-muted，见下 */
.bv-chip:hover {
  background: var(--mui-color-primary-soft);
  color: var(--mui-color-on-surface);
}

/* 按下时的反馈比 hover 深一档（18% vs accent-bg 的固定浅蓝）——
   没有这个的话，点击到复制完成之间那几十毫秒完全没有"按下去了"的证据 */
.bv-chip:active {
  background: color-mix(in srgb, var(--mui-color-primary) 18%, transparent);
}

/* 键盘用户：与 .diag-open:focus-visible 同一套焦点口径 */
.bv-chip:focus-visible {
  outline: 2px solid var(--mui-color-primary);
  outline-offset: 1px;
}

/* ── 不可点态：读取中 / 本页无 BV ──
   ## 为什么不要 cursor: pointer
   这两个态**点了没有反应**（没有绑 click）。给手型就是骗人点。

   ## 为什么不上等宽字体
   这里的文字是**句子**（「BV 读取中…」），不是标识符。
   等宽会让它读起来像一串代码，与旁边那句人话的语感不一致。
   覆盖掉 .bv-chip 的 font-family 与 cursor。 */
.bv-chip-muted {
  font-family: inherit;
  letter-spacing: 0;
  color: var(--mui-mat-glass-fg-muted);
  cursor: default;
}

/* ── 复制成功：就地变「已复制 ✓」，1.2s 后由 panel.ts 摘掉本类 ──
   绿色而非蓝：与 .pill-good 同一条语义（事实：正常），
   也与 D2 裁决一致 —— 蓝只表示"可交互"，复制完成是一个事实。 */
.bv-chip.bv-copied {
  background: color-mix(in srgb, var(--mui-color-success) 16%, transparent);
  color: var(--mui-color-success);
}

/* ── 复制失败：2.5s 后摘掉 ——
   比成功久一倍：失败要读，而且用户往往需要重试一次。
   用 danger 不是为了吓人，是让"没成"和"成了"在余光里就能分辨。 */
.bv-chip.bv-failed {
  background: color-mix(in srgb, var(--mui-color-error-text) 16%, transparent);
  color: var(--mui-color-error-text);
}

.pane-line {
  margin: 0;
  color: var(--mui-mat-glass-fg-muted);
  font-size: var(--pluma-font-caption);
  line-height: 1.45;
}

.pane-note {
  margin: 0;
  color: var(--mui-mat-glass-fg-muted);
  font-size: var(--pluma-font-caption);
  line-height: 1.45;
}

.pane-note.warn {
  color: var(--mui-color-warning);
}

/* ── 解锁画质卡（对应 02-ui-spec §2.3）──
   2026-11-16：底从 --mui-color-surface（实色白）换成 --pluma-card（半透明）。
   用户真机反馈：磨砂底板上一块实白卡"很突兀" —— 卡应该让材质透出来，
   只用一档更亮来分层（方案 §4.5）。 */
.unlock-card {
  padding: 8px 10px;
  /* 描边走发丝（10%）：卡底只有 50% 白，去掉描边会在磨砂底上"消失"，
     而 15% 又像画了个框 —— 10% 是这两者之间唯一说得通的值。 */
  border: 0.5px solid var(--mui-color-divider);
  border-radius: var(--pluma-radius-card);
  background: var(--pluma-card);
}

.unlock-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

.unlock-title {
  font-size: var(--pluma-font-body);
  font-weight: 600;
}

.unlock-title.good {
  /* 与 pill-good 同一个语义：这是事实（已解锁），不是交互 —— 所以是绿不是蓝 */
  color: var(--mui-color-success);
}

.unlock-title.muted {
  color: var(--mui-mat-glass-fg-muted);
}

.unlock-anchor {
  color: var(--mui-mat-glass-fg-muted);
  font-size: var(--pluma-font-caption);
  text-align: right;
}

.badges {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 6px;
}

/* 徽章圆角走令牌（4 → 6px）：4px 在 11px 字高上像个直角块 */
.badge-chip {
  padding: 1px 6px;
  border-radius: var(--pluma-radius-chip);
  background: var(--mui-color-primary-soft);
  color: var(--mui-color-primary-text);
  font-size: var(--pluma-font-caption);
  line-height: 1.5;
}

/* ── 开关行（与 popup / 设置页同一形态）── */
/* 开关行（2026-11-16 度量）：
   - min-height 36px：单行项原来只有 31px，手指落点偏小；两行项本来就 47px，
     **所以 padding 不加到 8px** —— 那会把两行项顶到 51px，把净化页拉长一大截。
   - hover 从"8% 灰"换成 accent-soft：可点区域全项目同一个反馈色，
     灰 hover 在半透明底上看起来像"这一行脏了"。 */
.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  min-height: var(--pluma-h-row);
  padding: 6px 8px;
  border-radius: var(--pluma-radius-control);
  cursor: pointer;
  transition: background-color var(--pluma-duration) var(--pluma-ease);
}

.row:hover {
  background: var(--mui-color-primary-soft);
}

.row.dim {
  opacity: 0.5;
}

.row-label {
  display: flex;
  flex-direction: column;
  gap: 1px;
  font-size: var(--pluma-font-body);
}

.row-hint {
  color: var(--mui-mat-glass-fg-muted);
  font-size: var(--pluma-font-caption);
  line-height: 1.35;
}

/* 开关本体 36×20（panel 与 popup 原来一个 34×18、一个 36×20，同一天统一） */
.switch {
  position: relative;
  flex: 0 0 auto;
  width: 36px;
  height: 20px;
  border-radius: 10px;
  background: var(--mui-color-outline);
  transition: background-color var(--pluma-duration) var(--pluma-ease);
}

.switch.on {
  background: var(--mui-color-primary);
}

/* 原生 checkbox 的 checked 状态直接驱动开关外观（ADR 0073）：
   乐观切换不重画 DOM 时，滑轨与圆点也能立即、平滑地过渡，而不是等整块 render。 */
.switch:has(> input:checked) {
  background: var(--mui-color-primary);
}

.switch.busy {
  opacity: 0.5;
}

.switch input {
  position: absolute;
  inset: 0;
  margin: 0;
  opacity: 0;
  cursor: pointer;
}

.switch .knob {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: var(--mui-color-on-primary);
  transition: transform var(--pluma-duration) var(--pluma-ease);
  pointer-events: none;
}

.switch.on .knob {
  transform: translateX(16px);
}

.switch:has(> input:checked) .knob {
  transform: translateX(16px);
}

/* ── 二级浮层入口 / 返回条 ── */
/* 二级入口行（2026-11-16）：
   - min-height 与开关行同档（36px）：它俩在同一个 Tab 里上下挨着，
     7+19+7=33 与 36 差 3px，肉眼能看出"这个入口小一号"
   - margin-top 归零：组间距已由 .tab-pane 的 12px 给，再叠 2px 就是 14
   - 描边走 10% 发丝（原本 15%，在半透明底上偏重） */
.sub-entry {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  min-height: var(--pluma-h-row);
  padding: 6px 8px;
  border: 0.5px solid var(--mui-color-divider);
  border-radius: var(--pluma-radius-control);
  background: transparent;
  color: var(--mui-color-on-surface);
  font-family: inherit;
  font-size: var(--pluma-font-body);
  text-align: left;
  cursor: pointer;
  transition: background-color var(--pluma-duration) var(--pluma-ease);
}

.sub-entry:hover {
  background: var(--mui-color-primary-soft);
}

.sub-entry-hint {
  flex: 1 1 auto;
  color: var(--mui-mat-glass-fg-muted);
  font-size: var(--pluma-font-caption);
}

/* 图标容器：字符箭头换成 SVG 后，这里只管对齐与颜色（2026-11-16） */
.sub-entry-chevron {
  display: flex;
  align-items: center;
  flex: 0 0 auto;
  color: var(--mui-mat-glass-fg-muted);
}

/* 展开态：同一枚 › 转 90 度变成朝下（2026-11-17，T7 的「原始事件」）。
   转一个 transform 比再备一份 SVG 好 —— 少一个"两个图标长得不一样"的机会。
   动效只动 transform，符合 tokens.css 的「只动颜色与 transform」。
   ⚠️ 本文件是模板字符串：注释里**不许出现反引号**（踩过三次，有守卫测试）。 */
.sub-entry-chevron.open {
  transform: rotate(90deg);
}

.sub-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  padding-bottom: 6px;
  border-bottom: 0.5px solid var(--mui-color-outline);
}

.sub-back {
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 4px 6px;
  border: none;
  border-radius: var(--pluma-radius-control);
  background: transparent;
  color: var(--mui-color-primary-text);
  font-family: inherit;
  font-size: var(--pluma-font-body);
  cursor: pointer;
}

.sub-back:hover {
  background: var(--mui-color-primary-soft);
}

.sub-title {
  font-size: var(--pluma-font-body);
  font-weight: 600;
}

/* ── 未登录引导卡：**已删除**（2026-11-27 23:14）──
   它曾有 .acct-intro / .acct-intro-title / .acct-intro-text 三条规则。
   用户看过真机截图后要求把整张卡删掉（"账号页本来就只有一个动作"），
   于是 DOM（tabs.ts 的 intro 块）与这三条规则一起删除。

   ⚠️ **不要只删 DOM 留 CSS**，也不要只删 CSS 留 DOM —— 两边各有守卫：
   前者会留下永不命中的死样式，后者会被 ui-class-contract 的
   "DOM 里的类名必须有定义"当场抓住。

   ⚠️ 随之收敛：.acct-btn.primary 没有任何使用者了，已合并回只剩 .acct-btn.accent
   （同一个"主操作"语义，不要留两个名字）。未登录时那颗「扫码登录取流账号」
   改用它 + 扫码图标，仍是实心主操作。

   ⚠️ 本段禁止写反引号（模板字符串内部，会把 PANEL_CSS 提前闭合）。 */

/* ── 账号卡（2026-11-16 改版：A 平 / B 浮，不再用"灰底 vs 蓝底"）──
   | 卡 | 原来 | 现在 | 为什么 |
   | --- | --- | --- | --- |
   | A 浏览器当前登录态 | 10% 灰底 | **无底色** | 它是背景信息，不是扩展管的东西；铺一层灰会读成"一张点不动的卡" |
   | B 取流账号 | 浅蓝底（accent-bg） | **--pluma-card + 发丝** | 蓝在新语言里只表示"当前/可执行"（裁决 A）；这张卡是"我的账号"，该靠明度浮起来而不是靠颜色 |

   ⚠️ 层级靠"有没有面"表达，不靠加粗、不靠颜色 —— 与面板底板同一套材质语言。 */
.acct-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border-radius: var(--pluma-radius-card);
}

.acct-row.primary {
  background: transparent;
}

.acct-row.playback {
  background: var(--pluma-card);
  border: 0.5px solid var(--mui-color-divider);
}

/* 24 → 28px：24 里塞一个 11px 汉字，四周只剩 6px，看起来像"字挤在圈里" */
.acct-avatar {
  display: flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 auto;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: color-mix(in srgb, var(--mui-mat-glass-fg-muted) 22%, transparent);
  color: var(--mui-color-on-surface);
  font-size: var(--pluma-font-caption);
}

.acct-avatar.accent {
  background: color-mix(in srgb, var(--mui-color-primary) 28%, transparent);
  color: var(--mui-color-primary-text);
}

.acct-main {
  display: flex;
  flex-direction: column;
  min-width: 0;
  flex: 1 1 auto;
}

/**
 * 取流身份胶囊的**独立行**（2026-11-11，S4）。
 *
 * ## 为什么它需要单独一行（真机像素实测）
 *
 * 面板真实宽 **311 CSS**，卡片内容区 295。行内原本塞了
 * '头像48 + main + VIP标签25.7 + 胶囊67'，三者都是 'flex: 0 0 auto'，
 * 于是 '.acct-main' 只剩 **154.3** —— 不够：
 *
 * '''
 * {{取流账号昵称}}（16 字）  →  {{取流账号昵称}}...   ← 少 4 字
 * 仅取流 · 6 个月后到期（13 字）→  仅取流 · 6 个月...  ← 截断
 * '''
 *
 * 挪出来后 '.acct-main' 从 154.3 → **229**（+67 胶囊 +8 间距），够放。
 *
 * ## 为什么左对齐而不是右对齐
 *
 * 左对齐与卡片左边缘对齐，读起来是"**这张卡**的当前设置"。
 * 右对齐会把它推离卡片视觉范围，反而像页面级的控件。
 *
 * ## ⚠️ 它与 '.acct-row' 是**同级**，不是子级
 *
 * 见 'tabs.ts' 的 'pillRow' —— 胶囊被 append 到 'box'，不在 'playbackRow' 里。
 * 所以这里的 'margin-left' 用来**模拟卡片内缩进**（与 '.acct-row' 的 padding 对齐）。
 */
.acct-pill-row {
  display: flex;
  align-items: center;
  /* 2026-11-27 23:10：**右对齐**。它是"这张卡当前设置"的动作，
     贴在卡片右边缘读起来像一个从属动作，而不是页面级控件。 */
  justify-content: flex-end;
  /* 与 .acct-row 的 padding: 8px 10px 右内边距对齐 */
  padding: 0 10px;
  /* ## 为什么是 -4px
     tab-pane 的组间距统一是 12px（2026-11-16 裁决），而这里需要 **8px**
     （切换行紧贴它所属的 B 卡，属于"组内"而不是"组间"）。
     12 + (-4) = 8。用负 margin 而不是给 tab-pane 打特例，是为了不动全局节奏。 */
  margin-top: -4px;
}

/* 切换行 → 操作区 = **16px**（2026-11-27 23:10 收敛）。
   同样从 tab-pane 的 12px 起算：12 + 4 = 16。
   用相邻兄弟选择器限定"前面确实是切换行"的场合 —— 未登录时没有切换行，
   那时「扫码」按钮直接跟在 A 卡后面，仍按组间距 12px。 */
.acct-pill-row + .acct-actions {
  margin-top: 4px;
}

/* 取流身份切换：24px 图标按钮（2026-11-16）。
   原来这里是一行「取流：扩展账号」—— 与 B 卡的「仅取流」重复，
   而且在「未接管」状态下照样显示（说的是设置值，不是生效值），读起来矛盾。
   （原文写「已停用」—— 该胶囊 2026-11-27 23:14 改名，同一个事实统一叫「未接管」。）
   现在只留 ⇄ 图标；"当前用谁、点了变谁"都在 title / aria-label 里。
   颜色用 accent：这是**可执行的动作**，符合「蓝只给当前/可执行」。 */
/* 取流身份切换：**有名字的动作行**（2026-11-27 23:10 改版）。
   原来这里是一个 24×24 的孤零零 ⇄ 图标 —— 用户截图里的原话是"读不出那是切换账号"。
   现在整行是「⇄ 切换取流账号」，右对齐在卡片下方（.acct-pill-row 负责对齐）。

   命中区：padding 4px 2px + 行高 ≈ 22 → ≥24px（仍满足可点尺寸）；
   用 padding 而不是固定 height，是为了不把这一行撑高、破坏 B 卡与操作区的节奏。

   颜色：**muted**（它不是主操作），hover 才转 accent + 底色 —— 
   与 .acct-btn.ghost 同一套"次要但可点"的语言。 */
.acct-identity-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 2px;
  border: none;
  border-radius: var(--pluma-radius-chip);
  background: transparent;
  color: var(--mui-mat-glass-fg-muted);
  font-family: inherit;
  font-size: var(--pluma-font-caption);
  line-height: 1.2;
  cursor: pointer;
  transition:
    background-color var(--pluma-duration) var(--pluma-ease),
    color var(--pluma-duration) var(--pluma-ease);
}

.acct-identity-btn:hover {
  background: var(--mui-color-primary-soft);
  color: var(--mui-color-primary-text);
}

/* 未知身份（读不到设置）→ **不可点**，所以 hover 不给"可点"的证据 */
.acct-identity-btn.unknown:hover {
  background: transparent;
}

/* 切换行里的文字（「切换取流账号」）。
   单独一个类而不是直接塞 textContent，是为了让**图标与文字**在两个独立节点里 ——
   gap 才生效、hover 变色也统一走父元素的 color。 */
.acct-identity-text {
  white-space: nowrap;
}

/* 未知态 = 读不到设置，**此刻不可操作**。
   用中性色而不是整块变淡：这与「dim（本质不可用）」是两种灰，
   混用会让用户以为功能坏了。 */
.acct-identity-btn.unknown {
  color: var(--mui-mat-glass-fg-muted);
  cursor: default;
}

.acct-identity-btn.unknown:hover {
  background: transparent;
}

.acct-name {
  font-size: var(--pluma-font-body);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.acct-sub {
  color: var(--mui-mat-glass-fg-muted);
  font-size: var(--pluma-font-caption);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/**
 * ── 凭据健康行（2026-11-20，UI 审计）──
 *
 * ## 这个类也**从来没有样式**
 *
 * tabs.ts:985 是 el('span', 'acct-sub acct-health', healthText) ——
 * acct-sub 生效、acct-health 空转。于是「凭据异常：…」与
 * 「仅取流 · 6 个月后到期」**视觉完全同级**（同色同字号同字重）。
 *
 * 但按 tabs.ts:972-1000 那张宽高表，healthy === false 是**影响可用性**的信息 ——
 * 它必须比"多久后到期"更醒目，否则用户会漏掉"这个号现在就用不了"。
 *
 * ## 只加"异常"那一档，正常态**保持与副标题同级**
 *
 * 正常态（「刚刚校验」/「N 分钟前校验」）是**卫生信息**，§2.4 的原话是
 * 「过期是内部卫生，不该变成 UI 上的疑虑」。给它加粗/加色等于把例行检查
 * 变成需要关注的事，那是反向噪音。
 *
 * ⚠️ **字号不在这里改**：acct-sub 已经是 --pluma-font-caption（11px），
 * 再叠一条同值规则只是重复；这里只负责**颜色**与**不被省略号吃掉**。
 *
 * ⚠️ overflow:hidden 继承自 .acct-sub —— 凭据异常的原因可能较长，
 * 但截断比换行好：.acct-main 是纵向 flex，多一行会把 B 卡撑高，
 * 而那正是那段"副标题被挤断"的记录里同类的老问题。
 * 完整原因**目前无处可看** —— 诊断页只有「本次加载 / 页内净化 / 环境自检 / 诊断日志」
 * 四个分区，没有任何凭据健康字段（2026-11-20 QA 核实：在 diagnostics.ts 里
 * grep health|reason 零命中）。所以这条截断**不能**靠"去诊断页看完整版"来兜。
 *
 * 目前不会截断：.acct-main 宽 229px，而 reason 最长是
 * 「网络不可达，未能校验凭据」（account-info.ts），加前缀共 16 字 ≈ 176px。
 * 若将来 reason 变长，要么扩 .acct-main，要么把完整原因加进诊断页 ——
 * **不要**在这里放宽 nowrap（会把 B 卡撑高，见上）。
 *
 * ⚠️ 本段在 PANEL_CSS 模板字符串内部，注释里**不许出现反引号**（会提前终止模板，
 * 整份 CSS 变成非法 TS），所以代码标识符一律不加 markdown 行内代码。
 */
.acct-health {
  color: var(--mui-mat-glass-fg-muted);
}

/* 凭据异常：这是**事实异常**（绿/琥珀/红的语义里，凭据失效=红），不是"当前可执行" */
.acct-health.bad {
  color: var(--mui-color-error-text);
}

.acct-tag {
  flex: 0 0 auto;
  color: var(--mui-mat-glass-fg-muted);
  font-size: var(--pluma-font-caption);
}

.acct-tag.accent {
  color: var(--mui-color-primary-text);
}

/* ── 面板内**并排按钮行**（2026-11-10 加，2026-11-17 起两个 Tab 共用）──
   账号 Tab：重新登录 / 退出播放账号；关于 Tab：立即更新 / 检查更新。
   两处都是"两个短中文按钮并排、各占一半"。面板内容区 308px
   （「.sheet」是 336px，减去左右各 14px padding），两格各约 151px，
   11px 字号下四字按钮约 44px —— 余量充足，竖排反而把下面的内容挤下去。 */
.acct-actions {
  display: flex;
  gap: 6px;
  /* 不再自己叠 margin：组间距由 .tab-pane 的 12px 给（2026-11-16 裁决 E）。
     以前这里是 8px，只有关于页靠一条 .about-pane 覆盖归零，账号页会变成 12+8=20。 */
  margin-top: 0;
}

/* ── 按钮基础（2026-11-27 23:07 改版）──
   用户真机反馈：「扫码登录取流账号」**看起来不像一个真的可点击控件** ——
   当时它是 11px + 无底色 + 0.5px 框，读起来像一段带框的文字。

   改法全部落在 docs/02-ui-spec.md §6.3 的既有口径里（不新造数值）：
   - 高 **30px**（控件高度节奏；用 height 而不是靠 padding 撑 —— padding 撑出来的
     高度会随字号/行高漂移，五个 Tab 之间对不齐）
   - 圆角 8（--pluma-radius-control，未改）
   - 字号只许 11/13 → 保持 11（caption）；字重 400（主按钮才是 600）
   - **描边改用 --mui-color-outline**（MIUIX outline，暗色下也立得住）：
     §6.3 末行要求"暗色只靠档位差，不靠描边分层"
   - **底色不再 transparent**：用 --mui-color-primary-soft 的 40% 混合，
     让它在磨砂底板上有"一块面"，而不是一行描边文字。**不写死色值**。
   - :focus-visible 焦点环（原来**完全没有**，键盘用户看不出选到哪）
   - :active 用 brightness(0.94) 做瞬时反馈：**只动 filter，不位移**，
     所以不需要 transition，也不会触发重排
   ⚠️ 不引入 box-shadow（§6.3：卡与按钮一律无阴影）。 */
.acct-btn {
  flex: 1 1 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 30px;
  padding: 0 6px;
  border: 0.5px solid var(--mui-color-outline);
  border-radius: var(--pluma-radius-control);
  background: color-mix(in srgb, var(--mui-color-primary-soft) 40%, transparent);
  color: var(--mui-color-on-surface);
  font-family: inherit;
  font-size: var(--pluma-font-caption);
  font-weight: 400;
  cursor: pointer;
  transition:
    background-color var(--pluma-duration) var(--pluma-ease),
    border-color var(--pluma-duration) var(--pluma-ease);
}

.acct-btn:hover:not(:disabled) {
  background: var(--mui-color-primary-soft);
}

/* 按下时的即时反馈：只动 filter（不位移、不用 transition），
   否则连点两下会看到"按钮在跳"。 */
.acct-btn:active:not(:disabled) {
  filter: brightness(0.94);
}

/* 键盘焦点环。⚠️ 用 :focus-visible 而不是 :focus —— 鼠标点击不该出现环。 */
.acct-btn:focus-visible {
  outline: 2px solid var(--mui-color-primary);
  outline-offset: 2px;
}

.acct-btn:disabled {
  opacity: 0.55;
  cursor: default;
}

/**
 * ⚠️ 本节**当前放在 .acct-btn.danger 之前，但顺序已不再是承重结构**
 * （2026-11-20 QA 验收 P0 的第一轮修法；第二轮复位规则见下方
 * 「acct-btn.ghost.danger」那段）。
 *
 * 留这段注释是当**历史记录**：它解释了 P0 是怎么发生的，
 * 但**不要**据此以为挪动顺序会改变结果 —— 现在真正承重的是复位规则
 * （静止 (0,3,0) / 悬停 (0,5,0)，两种状态都是硬胜）。
 *
 * ## 当时的现场
 *
 * .acct-btn.ghost 与 .acct-btn.danger 的特异性都是 (0,2,0) —— 同分时
 * **源码靠后的那条胜**。而「退出取流账号」按钮运行时会被 classList.add('danger')
 * 变成 acct-btn ghost danger（tabs.ts 的 removeBtn，点第一下确认时才加）。
 * 若本节在 danger 之后，ghost 的 color: var(--mui-mat-glass-fg-muted) 会盖掉红色的
 * --mui-color-error-text —— 实测（jsdom 注入真实 PANEL_CSS 算 computed style）：
 *
 *   改动前（.ghost 无 CSS）  acct-btn ghost danger → color: --mui-color-error-text   ✅ 红
 *   改动后（.ghost 在 danger 后）→ color: --mui-mat-glass-fg-muted                ❌ 灰
 *
 * 也就是说那条"第二次点击明显不同于第一次"的视觉警示**被这一轮修复吃掉了**。
 *
 * ⚠️ 顺序只救得了**静止态**。悬停态 ghost:hover:not(:disabled) 是 (0,4,0)，
 * 比 danger 的 (0,2,0) 高两档 —— 光靠顺序挪动无论如何都救不回来。
 * 那个残留面由下面的复位规则解决，**这才是现在的承重结构**。
 *
 * ## 这个类原本**从来没有样式**（2026-11-20 UI 审计）
 *
 * tabs.ts 有四处 el('button', 'acct-btn ghost', …)：
 *   - 重新登录 / 扫码登录取流账号
 *   - 取消
 *   - 退出取流账号（点第一下会加 danger）
 *   - 检查更新
 *
 * 而 sidebar.ts 里搜不到 .ghost —— 于是它们全都退回 .acct-btn 的样子：
 * 描边 + 透明底，与主按钮**只差一个填充色**。用户看到的是"一排长得差不多的框"，
 * 分不出哪个是主操作。「立即更新」是实心蓝（.accent），「检查更新」与它并排 ——
 * 那个对比本来应该在，实际不在。
 *
 * ## 修法：不要边框、不抢注意力，hover 才浮出来
 *
 * D2「强调色只给当前和可执行」的反面：**非主操作要能被认出来是次要的**。
 * 去掉边框是最直接的手段（D1 也说"能用留白就不用线，能用线就不用框"）——
 * 一个没有框的文字按钮，读起来就是"另一个选择"，而不是"另一个同等重要的操作"。
 *
 * ⚠️ **不改 .acct-btn 基类**：重新登录/取消/退出取流账号 之外还有
 * 「立即更新」（.accent）、「确认退出」（.danger）依赖基类的框与 flex: 1 1 0。
 * 动的只有 .ghost 这一档。
 */
.acct-btn.ghost {
  border-color: transparent;
  background: transparent;
  color: var(--mui-mat-glass-fg-muted);
}

/* hover 才给它"可点"的证据 —— 底色与全项目其它可点区域同一个（.row:hover） */
.acct-btn.ghost:hover:not(:disabled) {
  background: var(--mui-color-primary-soft);
  color: var(--mui-color-on-surface);
}

/* 「确认退出」—— 危险色，让第二次点击**明显不同于第一次**
   源码位置已不重要（复位规则硬胜），与 .ghost 谁先谁后都一样。
   当年靠顺序取胜的那段历史记在 .acct-btn.ghost 上方的注释里。*/
.acct-btn.danger {
  border-color: var(--mui-color-error-text);
  color: var(--mui-color-error-text);
  font-weight: 600;
}

/**
 * ⚠️ **「确认退出」悬停时也必须是红的**（2026-11-20 QA 验收 P0 的残留面）。
 *
 * 上一轮"把 .ghost 挪到 .danger 之前"只解决了**静止态** —— 两者特异性都是 (0,2,0)，
 * 同分靠源码顺序，所以 ghost 在前、danger 在后就赢。
 *
 * 但**悬停态不是同分**：
 *
 * | 选择器 | 特异性 | 命中条件 |
 * | --- | --- | --- |
 * | .acct-btn.danger | (0,2,0) | 静止 / 悬停都命中 |
 * | .acct-btn.ghost:hover:not(:disabled) | **(0,4,0)** | 只有悬停命中 |
 *
 * :not(:disabled) 会把它自己那一个类名算进特异性 —— 于是 ghost 的 hover
 * 比 danger 高出整整两档。**顺序救不了特异性差距**，把 ghost 挪到多前面都没用。
 *
 * 后果：classList.add('danger') 之后用户把鼠标停在「确认退出」上，
 * 颜色会跳回 --mui-color-on-surface（ghost:hover 定的是 var(--mui-color-on-surface)）。
 * 也就是说"第二次点击明显不同于第一次"这个警示**在用户真正准备点它的时候失效**。
 *
 * ## 为什么单独写一条而不是给 .ghost 加 :not(.danger)
 *
 * 加 :not() 会把静止态的 .ghost 从 (0,2,0) 抬到 (0,3,0)，**与
 * .acct-btn:hover:not(:disabled) 的 (0,3,0) 同分** —— 那就变成靠源码顺序决定
 * hover 底色，.ghost 在后面会把它盖成 transparent（hover 没有反馈了）。
 * 那是拿一个 bug 换另一个 bug。
 *
 * 这里选**纯增量**：两条既有规则一个字不动，只补一条特异性足够高的"复位"规则。
 * 静止态 (0,3,0) 压过 danger 的 (0,2,0)，悬停态 (0,5,0) 压过 ghost 的 (0,4,0)
 * —— 都是硬胜，不依赖顺序。
 *
 * ## ⚠️ 顺序与复位规则是**两层独立防线**，不是主从关系（2026-11-21 QA 实测）
 *
 * 上面那句「两条既有规则一个字不动」容易被读成"顺序仍然是承重结构，复位规则只是补丁"。
 * **实测不是**。QA 做了三个叠加变异，跑 acct-danger-cascade.test.ts：
 *
 * | 变异 | 结果 | 含义 |
 * | --- | --- | --- |
 * | 只把 .ghost 挪到 .danger 之后（复位规则保留） | 🟢 2 passed | 有复位规则时顺序无所谓 |
 * | 只删复位规则（顺序不动） | 🔴 1 failed | 复位规则是承重的 |
 * | 删复位规则 **+** 挪顺序（= 原始 bug 态） | 🔴 2 failed | 两者同时坏才回到原始 bug |
 *
 * 所以这是**纵深防御**：谁单独失效都不致回归。别因为它俩互为备份就把复位规则删掉，
 * 也别因为顺序现在不承重就随意挪动 —— 挪了不红不代表挪得对，只是还有另一层接着。
 *
 * ⚠️ 本段在 PANEL_CSS 模板字符串内部，注释里**不许出现反引号**（会提前终止模板）。
 * 选择器一律直接写，不加 markdown 行内代码。
 */

.acct-btn.ghost.danger,
.acct-btn.ghost.danger:hover:not(:disabled) {
  border-color: var(--mui-color-error-text);
  color: var(--mui-color-error-text);
}

/* 登录 / 退出的结果提示 */
.acct-result {
  margin: 6px 0 0;
  color: var(--mui-mat-glass-fg-muted);
  font-size: var(--pluma-font-caption);
  line-height: 1.4;
}

.acct-result.danger {
  color: var(--mui-color-error-text);
}

/* ── 面板底部提示条（登录失败等）──
   放在 root 末尾而不是 content 里 —— content 每次 render 都会被清空 */
.panel-notice {
  margin: 8px 0 0;
  padding: 6px 8px;
  border-radius: var(--pluma-radius-control);
  background: var(--mui-color-primary-soft);
  color: var(--mui-mat-glass-fg-muted);
  font-size: var(--pluma-font-caption);
  line-height: 1.4;
}

.panel-notice.danger {
  background: color-mix(in srgb, var(--mui-color-error-text) 14%, transparent);
  color: var(--mui-color-error-text);
}

/* ── 诊断浮层（阶段 3）── */
.diag-section {
  margin: 4px 0 0;
  color: var(--mui-mat-glass-fg-muted);
  font-size: var(--pluma-font-caption);
  font-weight: 600;
}

.diag-facts,
.diag-logs {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

/* 「页内净化」那一段的行容器（2026-11-19）。
   刻意**不共用** .diag-facts：共用会让 querySelector('.diag-facts') 先命中
   本段（DOM 里靠前），把「自检信息」那段挡在外面（见 diagnostics.ts 的注释）。
   所以样式复制一份，选择器名字独立。
   ⚠️ 本段注释在模板字符串里，不许出现反引号。 */
.diag-ad-facts {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

/* 净化段外层：只负责与上一组拉开距离，材质在内部卡片上 */
.diag-ad-clean {
  margin-top: 4px;
}

/* 净化状态卡：与 .unlock-card 同一档材质（卡片底 + 发丝描边），不新造材质。
   结论句在卡内第一行且是主信息；两行计数收在下面，整体比散排紧凑。 */
.diag-ad-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 10px;
  border: 0.5px solid var(--mui-color-divider);
  border-radius: var(--pluma-radius-card);
  background: var(--pluma-card);
}

.diag-ad-verdict {
  margin: 0;
  padding: 5px 8px;
  border-left: 3px solid var(--mui-color-success);
  border-radius: var(--pluma-radius-card);
  background: color-mix(in srgb, var(--mui-color-success) 10%, transparent);
  color: var(--mui-color-on-surface);
  font-size: var(--pluma-font-body);
  font-variant-numeric: tabular-nums;
  font-weight: var(--pluma-font-weight-strong);
  line-height: var(--pluma-line-height-body);
}

/* 警告档只换强调色，形状与字号不变（告警疲劳：不放大、不加图标） */
.diag-ad-verdict.warn {
  border-left-color: var(--mui-color-warning);
  background: color-mix(in srgb, var(--mui-color-warning) 12%, transparent);
}

/* 诊断事实行（2026-11-16）：行首 6px 状态点 + label + 右对齐 value。
   原来是 space-between + baseline —— 加点之后 space-between 会把 label 推向中间，
   所以改成"点 + label（不伸）+ value（伸满并右对齐）"，点这一列自然对齐。 */
.diag-row {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 2px 0;
  font-size: var(--pluma-font-caption);
  line-height: 1.4;
}

/* 状态点：ok 用 --mui-color-success（更鲜的绿，只给圆点）、bad 用危险色、
   没有状态时透明但仍占 6px（否则整列错位） */
.diag-dot {
  flex: 0 0 auto;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: transparent;
}

.diag-row.ok .diag-dot {
  background: var(--mui-color-success);
}

.diag-row.bad .diag-dot {
  background: var(--mui-color-error);
}

.diag-label {
  flex: 0 0 auto;
  max-width: 50%;
  color: var(--mui-mat-glass-fg-muted);
  overflow: hidden;
  text-overflow: ellipsis;
}

.diag-value {
  flex: 1 1 auto;
  color: var(--mui-color-on-surface);
  text-align: right;
  word-break: break-all;
}

/* ok===true 绿 / false 红 / 省略中性 —— 与 02-ui-spec §4.2 的自检行同一语义。
   2026-11-16：ok 从 accent 蓝改成 --mui-color-success 绿 —— 这是"事实：正常"，
   与 pill-good 同一个语义（裁决 A）。蓝只留给交互。 */
.diag-row.ok .diag-value {
  color: var(--mui-color-success);
}

.diag-row.bad .diag-value {
  color: var(--mui-color-error-text);
}

/* 第三档色调（2026-11-17，T7）：warn。
   诊断页的「当前线路 / 本次线路」在观测到 PCDN 时要变黄 —— 那是这一整块
   唯一想让人看见的事。只上 .diag-value 的颜色，不动状态点：点那一列
   表示"自检项成没成"，与"线路是哪种"不是同一件事。
   特异性 0,2,0（两个类），与 .diag-row.bad .diag-value 相同、且两者互斥，
   所以谁先谁后都不会打架（顺序只是可读性）。 */
.diag-row.warn .diag-value {
  color: var(--mui-color-warning);
}

/* 折叠态的原始事件表必须真的不占地方。
   ⚠️ 少了这一条 hidden 是**无效的**：.diag-logs 自己的 display:flex
   会盖掉 UA 样式表里的 [hidden] { display: none }（作者样式优先），
   于是"折叠"只是一个属性、界面照旧铺开。同 .tab-dot[hidden] 那一条。 */
.diag-logs[hidden] {
  display: none;
}

.diag-log {
  display: flex;
  gap: 6px;
  padding: 2px 0;
  font-size: var(--pluma-font-caption);
  line-height: 1.4;
  color: var(--mui-mat-glass-fg-muted);
}

.diag-time {
  flex: 0 0 auto;
  font-variant-numeric: tabular-nums;
}

.diag-step {
  flex: 0 0 auto;
  color: var(--mui-color-on-surface);
}

.diag-detail {
  flex: 1 1 auto;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* ── 二级日志页：过滤 / 分级列表 / 就地展开（T04）──

   等级徽章同时用文字与颜色，左侧 3px 色条是第三条通道。
   色值只走 --pluma-*，浅底一律 color-mix，不硬编码。 */

.diag-filter,
.diag-log-footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding: 8px 10px;
  border: 0.5px solid var(--mui-color-divider);
  border-radius: var(--pluma-radius-card);
  background: var(--pluma-card);
}

.diag-filter-row {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.diag-level-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 6px;
  border: 0.5px solid var(--mui-color-divider);
  border-radius: var(--pluma-radius-card);
  background: transparent;
  color: var(--mui-color-on-surface);
  font-family: inherit;
  font-size: var(--pluma-font-caption);
  cursor: pointer;
}

.diag-level-chip.active {
  border-color: var(--mui-color-primary);
  background: var(--mui-color-primary-soft);
}

.diag-level-chip.dim {
  color: var(--mui-mat-glass-fg-muted);
  opacity: 0.55;
}

.diag-level-count {
  font-variant-numeric: tabular-nums;
}

.diag-source-select,
.diag-search {
  box-sizing: border-box;
  min-width: 0;
  padding: 3px 6px;
  border: 0.5px solid var(--mui-color-divider);
  border-radius: var(--pluma-radius-card);
  background: var(--pluma-card);
  color: var(--mui-color-on-surface);
  font-family: inherit;
  font-size: var(--pluma-font-caption);
}

.diag-source-select { flex: 0 1 auto; }
.diag-search { flex: 1 1 120px; }

.diag-log-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.diag-log-entry {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  padding: 4px 6px;
  border-radius: var(--pluma-radius-card);
  cursor: pointer;
}

.diag-log-entry:hover {
  background: var(--mui-color-primary-soft);
}

.diag-log-bar {
  flex: 0 0 auto;
  width: 3px;
  min-height: 16px;
  border-radius: var(--pluma-radius-card);
  background: var(--mui-mat-glass-fg-muted);
}

.diag-log-E .diag-log-bar,
.diag-log-C .diag-log-bar { background: var(--mui-color-error); }
.diag-log-W .diag-log-bar { background: var(--mui-color-warning); }

.diag-log-level {
  flex: 0 0 auto;
  min-width: 56px;
  padding: 1px 4px;
  border-radius: var(--pluma-radius-card);
  background: color-mix(in srgb, currentColor 14%, transparent);
  color: var(--mui-mat-glass-fg-muted);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: var(--pluma-font-caption);
  font-weight: var(--pluma-font-weight-strong);
  text-align: center;
}

.diag-log-level-C {
  background: var(--mui-color-error-text);
  color: var(--mui-color-on-primary);
}

.diag-log-level-E {
  background: color-mix(in srgb, var(--mui-color-error-text) 16%, transparent);
  color: var(--mui-color-error-text);
}

.diag-log-level-W {
  background: color-mix(in srgb, var(--mui-color-warning) 18%, transparent);
  color: var(--mui-color-warning);
}

.diag-log-level-I { color: var(--mui-color-on-surface); }
.diag-log-level-D,
.diag-log-level-V { color: var(--mui-mat-glass-fg-muted); }

.diag-log-main {
  flex: 1 1 auto;
  min-width: 0;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-variant-numeric: tabular-nums;
}

.diag-log-expanded {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 0 0 4px;
  padding: 6px 8px;
  border: 0.5px solid var(--mui-color-divider);
  border-radius: var(--pluma-radius-card);
  background: var(--pluma-card);
}

.diag-log-full {
  display: flex;
  flex-direction: column;
  user-select: text;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: var(--pluma-font-caption);
  word-break: break-all;
}

/**
 * ── 日志正文的切块（2026-11-20，UI 审计）──
 *
 * ## 这个类也**从来没有样式**
 *
 * log-viewer.ts:275 把 messageChunks() 的每一块塞进一个
 * el('span', 'diag-log-chunk', chunk)，而 sidebar.ts 里搜不到 .diag-log-chunk。
 *
 * messageChunks() 的注释（log-viewer.ts:83）写着它的目的：
 * 「长文本按行、再按 200 字分块：**一整条大文本节点在排查时无法选中/复制局部**」。
 *
 * 也就是说：切块是为了**让用户能只选中其中一行/一段**。
 * 但这条类名从来没定义 —— span 默认是 inline，相邻块会连成一段连续文本，
 * 切块边界对用户体验毫无影响。**那 30 行切分逻辑近乎白做。**
 *
 * ## 修法：只补两个缺口
 *
 * ⚠️ 不用 display:block —— .diag-log-full 已经是 display:flex;
 * flex-direction: column（上半条规则），它的子元素**本来就是 flex item**、
 * 已经各占一行。所以真正的缺口不是"分段"，而是：
 *
 *   - **空的 chunk**（messageChunks 对空行 push('')）在 flex column 里
 *     会塌成 0 高度 —— 空行是原文的一部分，必须留一行的高度；
 *   - **每块要能被单独选中**，否则跨块拖选时浏览器按渲染行合并处理。
 *
 * 所以这条规则只做两件事：**空块留高度**、**每块可被单独选中**。
 * 断行不用管：父级的 break-all 已经覆盖，子元素继承即可。
 */
.diag-log-chunk {
  /* flex item 默认 min-height:auto，空文本会是 0 —— 补一行高度，保留原文的空行 */
  min-height: 1.5em;
  /* 每块独立可选中：跨块拖选时按块边界走，而不是按渲染行 */
  user-select: text;
}

.diag-log-tech {
  margin: 0;
  color: var(--mui-mat-glass-fg-muted);
  font-size: var(--pluma-font-caption);
}

.diag-log-actions {
  display: flex;
  gap: 6px;
}

.diag-log-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 16px 10px;
  color: var(--mui-mat-glass-fg-muted);
  text-align: center;
}

.diag-log-empty:empty,
.diag-log-list:empty {
  display: none;
}

/* ── 诊断概览卡 / 分组卡 / 日志摘要条（T03）──

   四档状态用**三条通道**表达：颜色 + 左侧 3px 色条 + 文字徽章，
   任一条失效仍能读懂。色值只走 --pluma-*，淡底用 color-mix(currentColor)，
   不新增令牌、不硬编码任何颜色。 */

.diag-overview {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
  margin-top: 8px;
}

.diag-overview-metric {
  display: flex;
  align-items: center;
  gap: 8px;
  box-sizing: border-box;
  width: 100%;
  min-height: 44px;
  padding: 4px 8px;
  border: 0.5px solid var(--mui-color-divider);
  border-left: 3px solid transparent;
  border-radius: var(--pluma-radius-card);
  background: var(--pluma-card);
  color: var(--mui-color-on-surface);
  font-family: inherit;
  font-size: var(--pluma-font-caption);
  text-align: left;
  cursor: pointer;
}

.diag-overview-metric:hover {
  background: var(--mui-color-primary-soft);
}

/* 0 档没有可跳的目标：弱化视觉，去掉 hover 手型（仍可点以获得就地反馈） */
.diag-overview-metric.diag-overview-empty {
  opacity: 0.45;
  cursor: default;
}
.diag-overview-metric.diag-overview-empty:hover {
  background: var(--pluma-card);
}

.diag-overview-good { border-left-color: var(--mui-color-success); }
.diag-overview-warn { border-left-color: var(--mui-color-warning); }
.diag-overview-bad { border-left-color: var(--mui-color-error-text); }
.diag-overview-unknown { border-left-color: var(--mui-mat-glass-fg-muted); }

.diag-overview-num {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  border-radius: 50%;
  background: color-mix(in srgb, currentColor 14%, transparent);
  font-size: var(--pluma-font-body);
  font-variant-numeric: tabular-nums;
}

.diag-overview-good .diag-overview-num { color: var(--mui-color-success); }
.diag-overview-warn .diag-overview-num { color: var(--mui-color-warning); }
.diag-overview-bad .diag-overview-num { color: var(--mui-color-error-text); }
.diag-overview-unknown .diag-overview-num { color: var(--mui-mat-glass-fg-muted); }
.diag-overview-label { color: var(--mui-mat-glass-fg-muted); }

.diag-group {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 8px 10px;
  border: 0.5px solid var(--mui-color-divider);
  border-radius: var(--pluma-radius-card);
  background: var(--pluma-card);
}

/* 概览卡点击后的落点提示：让"跳过去了"看得见，不靠焦点边框的默认样式 */
.diag-group-focus,
.diag-log-summary.diag-group-focus {
  outline: 2px solid var(--mui-color-primary);
  outline-offset: 2px;
}

.diag-group-title {
  margin: 0;
  color: var(--mui-color-on-surface);
  font-size: var(--pluma-font-caption);
  font-weight: 600;
}

.diag-log-summary {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  box-sizing: border-box;
  padding: 8px 10px;
  border: 0.5px solid var(--mui-color-divider);
  border-radius: var(--pluma-radius-card);
  background: var(--pluma-card);
}

.diag-log-summary-title {
  color: var(--mui-color-on-surface);
  font-size: var(--pluma-font-caption);
  font-weight: 600;
}

.diag-log-summary-counts {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  color: var(--mui-mat-glass-fg-muted);
  font-size: var(--pluma-font-caption);
  font-variant-numeric: tabular-nums;
}

.diag-log-summary-error { color: var(--mui-color-error-text); }
.diag-log-summary-warn { color: var(--mui-color-warning); }
.diag-log-summary-info { color: var(--mui-color-on-surface); }
.diag-log-summary .pane-note { width: 100%; margin: 0; }

/* ── 加载时间轴：速览行 + 「本次加载」浮层（T5，2026-11-17）──

   ## 为什么这一节必须留在 PANEL_CSS 的**最末尾**

   .ld-tone-* 与 .pane-note / .diag-section 都是**一个类选择器**（特异性 0,1,0），
   靠**顺序**覆盖文字颜色。往前挪，危险色/警告色的说明文字会变回 muted 灰 ——
   而那正是"读取失败"和"丢了更早的事件"两句，最不该变灰的两句。

   ## 颜色怎么来的

   全部走 tokens.css 的 --pluma-*。两处"淡底"用 color-mix 把 currentColor
   混进 14% 透明底（圆点、结论卡的 44px 圆底），所以**换色调只改一个类名**，
   不需要为每种色调各写一条底色，也不需要新增令牌。
   color-mix 在本文件里已有先例（.pill-neutral / .pill-good / .capsule 的兜底）。 */

/* 速览行：与 .unlock-card 同一档（--pluma-card 底 + 发丝描边），
   它在画质 Tab 里紧挨着解锁卡，两块的层次必须一致。 */
.ld-quick {
  display: flex;
  flex-direction: column;
  gap: 2px;
  width: 100%;
  /* ⚠️ 必须显式写：窗体的 UA 样式给 button 设了 border-box，但 div 没有。
     速览行两种元素都用（可点 = button，不可点 = div），不写这一行时
     不可点的那种会比面板宽 21px（100% + 左右 padding + 描边）—— 
     实测 294 vs 272，横向溢出。 */
  box-sizing: border-box;
  padding: 8px 10px;
  border: 0.5px solid var(--mui-color-divider);
  border-radius: var(--pluma-radius-card);
  background: var(--pluma-card);
  color: var(--mui-color-on-surface);
  font-family: inherit;
  font-size: var(--pluma-font-body);
  text-align: left;
  cursor: pointer;
  transition: background-color var(--pluma-duration) var(--pluma-ease);
}

/* 不可点的那一种（没人应答 / 调用方没给入口）：不显示手型，
   也不响应 hover —— 看起来能点却点不动，比不显示更糟。 */
.ld-quick.flat {
  cursor: default;
}

.ld-quick:not(.flat):hover {
  background: var(--mui-color-primary-soft);
}

.ld-quick-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.ld-quick-label {
  color: var(--mui-mat-glass-fg-muted);
  font-size: var(--pluma-font-caption);
}

.ld-quick-more {
  display: flex;
  align-items: center;
  gap: 2px;
  color: var(--mui-mat-glass-fg-muted);
  font-size: var(--pluma-font-caption);
}

/* 主行：圆点 + 文案。色调挂在这一层（.ld-tone-*），
   圆点的 currentColor 与标题的文字色因此只有一个来源。 */
.ld-quick-main {
  display: flex;
  align-items: center;
  gap: 6px;
}

.ld-quick-dot {
  display: flex;
  align-items: center;
  flex: 0 0 auto;
}

.ld-quick-title {
  font-size: var(--pluma-font-body);
  font-weight: var(--pluma-font-weight-strong);
}

/* 副行缩进 18px = 圆点 12 + 间距 6：与上一行的标题左边缘对齐，
   读起来是"主行的补充"，而不是另起一行。 */
.ld-quick-sub {
  padding-left: 18px;
  color: var(--mui-mat-glass-fg-muted);
  font-size: var(--pluma-font-caption);
  line-height: 1.35;
}

/* ── 结论卡 ── */
.ld-conclusion {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  padding: 10px;
  border: 0.5px solid var(--mui-color-divider);
  border-radius: var(--pluma-radius-card);
  background: var(--pluma-card);
}

/* 44px 圆底：底色是 currentColor 的 14%（半透明），语义色由 .ld-tone-* 给。
   不新增令牌：--mui-color-success / --mui-color-warning / --mui-color-error-text / --mui-mat-glass-fg-muted
   四个都已在 tokens.css 里，深浅两套色值都齐。 */
.ld-conclusion-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 auto;
  width: 44px;
  height: 44px;
  border-radius: 50%;
  background: color-mix(in srgb, currentColor 14%, transparent);
}

.ld-conclusion-body {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.ld-conclusion-kicker {
  color: var(--mui-mat-glass-fg-muted);
  font-size: var(--pluma-font-caption);
}

.ld-conclusion-title {
  font-size: var(--pluma-font-title);
  font-weight: var(--pluma-font-weight-strong);
  line-height: 1.3;
  word-break: break-word;
}

.ld-conclusion-tag {
  display: flex;
  align-items: center;
  margin-top: 2px;
}

/* 计数排：整张卡一行（width:100% 让它换到自己那一行去）。
   flex-wrap 是必需的 —— 三个计数最多 3 项，但 272px 宽放不下时不许溢出。 */
.ld-conclusion-counts {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  width: 100%;
  color: var(--mui-mat-glass-fg-muted);
  font-size: var(--pluma-font-caption);
  line-height: 1.35;
}

.ld-count {
  font-variant-numeric: tabular-nums;
}

/* 结论卡底部那句"为什么官方线路上还有 P2P"（2026-11-17，裁决 ②）。
   整行独占（width:100%）—— 它解释的是**整张结论卡**，不是某个计数，
   挤在计数那一排里会被读成第四个数。 */
.ld-conclusion-note {
  width: 100%;
  color: var(--mui-mat-glass-fg-muted);
  font-size: var(--pluma-font-caption);
  line-height: 1.35;
}

/* 「屏蔽开了却没换成」那一句要警示色（2026-11-19）。
   ⚠️ 必须写成两类的组合选择器（特异性 0,2,0），不能只靠 ld-tone-warn
   定义在本节靠后 —— 那条与 .ld-conclusion-note 同为 0,1,0，谁生效取决于
   本文件的书写顺序。靠顺序的样式是"改个段落位置就静默变灰"的那类 bug。
   ⚠️ 这段注释在模板字符串里，**不许出现反引号**（会提前闭合字符串）。 */
.ld-conclusion-note.ld-tone-warn {
  color: var(--mui-color-warning);
}

/* ── 时间轴 ──
   左列 30px：线路行放 28px 圆点、里程碑放 10px 短竖线（另一种东西，不共用形状）；
   两种都由一条 2px 竖线连起来。右列自适应，明细行只在有 host 时出现。 */
.ld-timeline {
  display: flex;
  flex-direction: column;
}

.ld-row {
  display: flex;
  gap: 8px;
  align-items: stretch;
}

/* 圆点列：28px 的圆 + 一条落到下一行的 2px 竖线。
   position:relative 是给竖线做定位基准（竖线绝对定位，不参与 flex 布局）。 */
.ld-node-wrap {
  position: relative;
  display: flex;
  justify-content: center;
  flex: 0 0 30px;
  width: 30px;
  padding-bottom: 4px;
}

.ld-node {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: color-mix(in srgb, currentColor 14%, transparent);
}

/* 里程碑的标记：一根 10px 高的短竖线（2026-11-17，裁决 ④）。
   里程碑（卡了一下 / 可以播放 / 开始播放 / 播放出错 / 页面开始加载）是
   "时间走到了这里"，不是"数据从哪条线路来" —— 它们**不占用线路形状**，
   否则会和图例里的圆/菱形撞形，看着像"一种没在图例里的线路"。
   颜色用 --mui-color-divider：这一列在里程碑上不表达任何状态。
   margin-top 9px 让它的中线落在 19px 标题行的中线上（4 + 19/2 ≈ 13.5）。 */
.ld-tick {
  display: block;
  width: 2px;
  height: 10px;
  margin-top: 9px;
  border-radius: 1px;
  background: var(--mui-color-divider);
}

/* 竖线从圆点下沿接到下一行的圆点上沿。用 --mui-color-outline 而不是
   状态色：它只表示"这两步是连续发生的"，不表示任何状态。 */
.ld-conn {
  position: absolute;
  top: 30px;
  bottom: 0;
  left: 50%;
  width: 2px;
  margin-left: -1px;
  background: var(--mui-color-outline);
}

/* 最后一行的竖线没有下一个点可接，隐藏 —— 留一条悬空的线会被读成"还有下文" */
.ld-row:last-child .ld-conn {
  display: none;
}

/* ── 空档分隔行（2026-11-17，T11）──
   相邻两个节点隔了 2 秒以上时插一行，说明那段时间的片段没有逐段列出。
   ⚠️ 它**不是事件**：不画圆点、不画短竖线，只有一条细横线加一句话，
   所以它既没有 ld-node-wrap 也没有 ld-conn（上一行的竖线到此断开，
   这个断口正是"中间有一段没列出来的时间"该有的样子）。
   ::before 那条线固定 30px，与圆点列同宽，文字的左边就落在标题行左边缘上。
   颜色用次要文字色 —— 它陈述的是一件次要的事，不该抢走圆点的注意力。 */
.ld-row.ld-gap {
  align-items: center;
  gap: 6px;
  margin: 1px 0;
  color: var(--mui-mat-glass-fg-muted);
  font-size: var(--pluma-font-caption);
  line-height: var(--pluma-line-height-meta);
}

.ld-row.ld-gap::before {
  content: '';
  flex: 0 0 30px;
  height: 1px;
  background: var(--mui-color-divider);
}

.ld-body {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
  padding: 4px 0 6px;
}

.ld-title-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

.ld-title {
  font-size: var(--pluma-font-body);
  line-height: var(--pluma-line-height-body);
}

/* 右列元信息（名字沿用 ld-delta：它已在类名契约里，改名等于毁约）。
   现在装三种形态：配对区间 4.22s → 4.39s · 0.17s、未完成 4.22s · 未完成、
   里程碑 3.18s +0.40s。tabular-nums 让所有行右边缘对齐 —— 各行的数字位数
   不一样，不固定字宽会读成"这几行没对齐"。
   ⚠️ 本文件是模板字符串：注释里**不许出现反引号**（踩过五次）。
   守卫在 tests/unit/design/panel-css-source.test.ts 里，它只读源码文本、
   不 import 本文件，所以字符串被截断时它仍然跑得起来。 */
.ld-delta {
  flex: 0 0 auto;
  color: var(--mui-mat-glass-fg-muted);
  font-size: var(--pluma-font-caption);
  font-variant-numeric: tabular-nums;
}

/* host 明细：单行省略。host 最长可到 40+ 字符（cn-jsnt-ct-01-07.bilivideo.com），
   272px 放不下，换行会把每一行撑成两行、9 行串成 18 行。 */
.ld-detail {
  overflow: hidden;
  color: var(--mui-mat-glass-fg-muted);
  font-size: var(--pluma-font-caption);
  line-height: var(--pluma-line-height-meta);
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* ── 图例 ── */
.ld-legend {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.ld-legend-item {
  display: flex;
  align-items: center;
  gap: 4px;
}

.ld-legend-text {
  color: var(--mui-mat-glass-fg-muted);
  font-size: var(--pluma-font-caption);
}

/* ── 语义色（本节的最后一块，理由见本节开头）──
   currentColor 是这一组唯一的入口：圆底、SVG 描边/填充、大字号结论全都跟着它走。 */
.ld-tone-ok {
  color: var(--mui-color-success);
}

.ld-tone-warn {
  color: var(--mui-color-warning);
}

.ld-tone-bad {
  color: var(--mui-color-error-text);
}

.ld-tone-muted {
  color: var(--mui-mat-glass-fg-muted);
}

.ld-tone-accent {
  color: var(--mui-color-primary-text);
}

/* ── 视频环境光：扩散算法二选一（原生 radio，互斥 name，禁用保留值）──
   只用 tokens.css 变量；不存在任何滑块/输入框，不显示工程参数数值。 */
.radio-row {
  cursor: default;
}

.radio-row:hover {
  background: transparent;
}

.radio-group {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 8px;
}

.radio-item {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: var(--pluma-font-caption);
  color: var(--mui-color-on-surface);
  cursor: pointer;
}

.radio-item input[type='radio'] {
  accent-color: var(--mui-color-primary);
  margin: 0;
  cursor: inherit;
}

.radio-item:has(input:disabled) {
  cursor: default;
}

/* ── 美化 Tab：滑块行（2026-12-22，ADR 0052；v2 删材质分段） ──
   .slider-row 沿用 .row 的横向布局（label 左 / 控件右），
   这里只补「控件占满右侧」的容器与数值口径。 */
.slider-row {
  align-items: center;
}

.slider-box {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 8px;
}

.slider-input {
  flex: 1 1 auto;
  min-width: 0;
  accent-color: var(--mui-color-primary);
  cursor: pointer;
}

.slider-input:disabled {
  cursor: default;
}

.slider-value {
  flex: 0 0 auto;
  min-width: 36px;
  text-align: right;
  font-size: var(--pluma-font-caption);
  color: var(--mui-mat-glass-fg-muted);
  font-variant-numeric: tabular-nums;
}

/* ── 减少动态效果（2026-11-20，UI 审计）──

   ## 为什么必须有这一节

   docs/02-ui-spec.md §6.3 明写：「动效 120ms ease-out，只动颜色与 transform；
   **prefers-reduced-motion 归零**」。

   而 2026-11-20 审计发现**全项目零命中** —— 在 src/ 与 entrypoints/
   的所有 .ts / .css 里一条都没有（只有 prefers-reduced-transparency，
   那是另一件事，在 .sheet 那段）。

   后果：Tab 下划线、开关旋钮、hover 底色、速览行在用户开了
   "减少动态效果"之后**照旧在动**。这不是审美问题 ——
   前庭功能障碍的用户会因为界面持续位移而眩晕，那是一个无障碍缺陷。

   ## 为什么是 * 而不是逐条 transition:none

   这条 CSS 在**面板自己的 shadow root** 里（host.ts:112-117 用
   document.createElement('style') + textContent 追加进 shadow），
   * 只命中面板内部的元素，**碰不到宿主页面**。
   （反例：若这条写在注入页面的全局样式里，* 会改掉 B站 的动画 —— 那是越界。）

   逐条写 transition:none 要维护一份"所有会动的元素"清单，
   而那正是会漏的东西 —— 本次审计的三条空转类就是"清单漏了"的产物。

   ## ⚠️ !important 在这里是**必要**的

   项目里几乎不用 !important。这里用的理由是：要压掉的是**各自写的**
   transition 简写（.row / .switch / .tab / .acct-btn / .ld-quick 各一套），
   它们的特异性都是 (0,1,0)，而 * 是 (0,0,0) —— 不加 !important 一条都压不住。
   这是"全局归零规则"这一类唯一被允许的用法。

   ⚠️ 放在 PANEL_CSS **最末尾**：* 与单类选择器的顺序无关（有 !important），
   但保持在末尾能让"最后一段是全局兜底"这件事一眼看得出来。 */
@media (prefers-reduced-motion: reduce) {
  * {
    transition: none !important;
    animation: none !important;
  }
}
`;

/** 默认 dock：顶栏下方（`.header-channel` 底 119 之下 13px），右贴 16（与旧角标同列、不同 y） */
/**
 * 默认停靠位置：原「换一换」按钮所在处（推荐流计数条右端，right 32 / top 74；v3.1 用户裁决）。
 * 说明：32 = 内容区 gutter（≥1024 档）；74 = 计数条 top 76 − 2px（36px 胶囊与 32px 按钮中心对齐）。
 */
export const DEFAULT_FLOAT_POS = { right: 32, top: 74 } as const;

/** 视口边缘最小留白（clamp 用） */
export const FLOAT_EDGE = 8;

/** 悬浮控件位置（视口 px；存 right 不存 left —— 窗口变宽变窄时右贴边语义稳定） */
export interface PanelFloatPos {
  right: number;
  top: number;
}

/**
 * 把位置 clamp 到视口内（纯函数，导出供单测）。
 *
 * `right ∈ [EDGE, max(EDGE, vw − w − EDGE)]`；`top ∈ [EDGE, max(EDGE, vh − h − EDGE)]`。
 * `Math.max(EDGE, …)` 保证极端尺寸（视口比面板还小）下不会出现 min > max。
 */
export function clampPos(
  pos: PanelFloatPos,
  w: number,
  h: number,
  vw: number,
  vh: number,
): PanelFloatPos {
  const maxRight = Math.max(FLOAT_EDGE, vw - w - FLOAT_EDGE);
  const maxTop = Math.max(FLOAT_EDGE, vh - h - FLOAT_EDGE);
  const clamp = (value: number, min: number, max: number): number =>
    Math.min(max, Math.max(min, value));
  return {
    right: clamp(pos.right, FLOAT_EDGE, maxRight),
    top: clamp(pos.top, FLOAT_EDGE, maxTop),
  };
}

/** 面板从收起切到展开 / 收回时要做的动作，由 `mountSidebar` 返回 */
export interface SidebarHandle {
  /** 是否已经展开 */
  isOpen(): boolean;
  /** 展开（幂等；false → true 时触发 `onOpen`） */
  open(): void;
  /** 收起（幂等；true → false 时触发 `onClose`，焦点回胶囊） */
  close(): void;
  /** 摘掉 `document` keydown 与 `window` resize 监听。面板销毁时必须调（幂等） */
  dispose(): void;
  /**
   * 有新版本、且用户还没看过这一版时，让**入口**显眼一点（2026-11-17，ADR 0053 沿用）。
   *
   * 入口 = 悬浮胶囊（无顶栏页面）或顶栏 Pluma 按钮（`content-panel` 同步到
   * `documentElement[data-pluma-panel-update]`，ADR 0061）。
   * 展开时胶囊本来隐藏、顶栏按钮显示激活态，不在这里处理。
   */
  setUpdateDot(active: boolean): void;
  /**
   * 隐藏 / 恢复悬浮胶囊（ADR 0061：顶栏 Pluma 按钮接管入口时隐藏；顶栏消失 / 关闭美化时恢复）。
   * 幂等；只切 `.panel.capsule-hidden`，不碰开合状态与位置。
   */
  setCapsuleHidden(hidden: boolean): void;
}

/** `mountSidebar` 的选项 */
export interface SidebarOptions {
  /** 塞进展开区的面板主体（`panel.ts` 的 `mountPanelBody().root`） */
  body?: HTMLElement | undefined;
  /**
   * **每次从收起变为展开时**回调一次。
   *
   * ## 为什么这个回调是必需的（2026-11-10 真机根因 2）
   *
   * 面板的取数原本只在**挂载时**跑一次（`content-panel.content.ts` 的 `paint()`
   * 在已有 sidebar 时短路）。而挂载发生在 `document_idle` —— 那时 `content.ts`
   * 的 `pageState` 刚初始化（`pageKey` 有值、`playback` 还是 null），
   * 于是面板拿到一份**半成品**并一直显示它。smoke 实测：
   * 等 20 秒重开一样、整页 reload 等 9 秒一样 —— 因为没有第二次取数。
   *
   * 有了这个回调，用户在「收起 → 展开」这个自然动作里就能刷新数据。
   *
   * ⚠️ 只在**状态真的从 false 变 true** 时调，重复的 `open()` 不重复触发。
   */
  onOpen?: (() => void) | undefined;
  /**
   * 打开诊断浮层（2026-11-21，入口重排 C-2）。
   *
   * ## 为什么要一个回调，而不是 sidebar 自己去做
   *
   * 「诊断」是一个**二级浮层**，它的状态（`diagData` / 返回栈 / 采集动作）
   * 全在 `panel.ts` 的编排层里。`sidebar.ts` 只搭壳，**不认识诊断页**
   * —— 也不该认识（依赖方向：`panel.ts` 已经 import 本文件的 `PANEL_CSS`，
   * 反过来 import 就成环了）。
   *
   * 所以这里只表达"用户点了头部那个图标"，真正的动作由入口接线到
   * `PanelController.openDiagnostics()`（见 `entrypoints/content-panel.content.ts`）。
   *
   * ⚠️ **不传就不渲染那颗按钮**：渲染一个点了没反应的图标，比没有更糟
   * （handoff §2.3 第 9 条）。单测里 `mountSidebar(shadow)` 不传这一项，
   * 那时头部只有标题、重置位置与 ×。
   */
  onOpenDiagnostics?: (() => void) | undefined;
  /**
   * **每次从展开变为收起时**回调一次（2026-11-10）。
   *
   * ## 为什么需要它
   *
   * 扫码登录后的轮询（`login-poller.ts`）是每 3 秒发一次 `account/summary` 的定时器。
   * 用户收起面板后它**必须停** —— 否则面板都看不见了，还在后台一直唤醒 background。
   *
   * 面板收起的路径（ADR 0053）：点 ×、按 ESC、外部调用 `close()`。
   * 三条都汇到 `setOpen(false)`，所以这里一个回调就能全覆盖。
   *
   * ⚠️ 与 `onOpen` 对称：只在**状态真的变了**时触发，重复的 `close()` 不重复调。
   */
  onClose?: (() => void) | undefined;
  /** 初始位置（来自 `pluma:panel-float-pos`）；null / 缺省 → 默认 dock {right:16, top:132} */
  initialPosition?: PanelFloatPos | null | undefined;
  /** 拖拽松手 / 重置位置时回调（入口写 storage；sidebar 不碰 chrome.*） */
  onPositionChange?: ((pos: PanelFloatPos) => void) | undefined;
}

/**
 * 在 shadow root 里搭出悬浮控件（胶囊 + 悬浮面板），并绑好开合 / 拖拽 / 键盘。
 *
 * ⚠️ 只在**新宿主建出时调用一次**（见 `host.ts` 的 `build` 参数）。
 * 重复调用会在同一个 DOM 上绑两套监听，表现为"点一次开、点两次关"。
 *
 * @param shadow `attachShadow()` 的返回值
 * @param opts 见 `SidebarOptions`
 *   - `body` 不传时退回占位文案 —— 那条路径留给单测与"面板还没接上"的场景。
 *     ⚠️ 接上之后**不要**再渲染占位文案：一句"尚未接入"挂在一个已经能用的面板上，
 *     比没有更糟（用户会以为功能坏了）。
 */
export function mountSidebar(shadow: ShadowRoot, opts: SidebarOptions = {}): SidebarHandle {
  const { body, onOpen, onClose, onOpenDiagnostics, initialPosition, onPositionChange } = opts;

  const panel = document.createElement('section');
  panel.className = 'panel';
  panel.setAttribute('data-surface', 'glass');
  panel.setAttribute('data-open', 'false');
  panel.setAttribute('aria-label', 'Pluma 扩展面板');

  /**
   * ## 收起态：胶囊（ADR 0053）
   *
   * 原生 `<button>`：Enter / Space 自动触发 click（旧 `.strip` 是 `div role=button` 才要手写
   * keydown）。`aria-expanded` 随开合同步；`aria-controls` 指向 `.sheet` 的 id。
   */
  const capsule = document.createElement('button');
  capsule.className = 'capsule';
  capsule.type = 'button';
  capsule.setAttribute('aria-label', '打开 Pluma 面板');
  capsule.setAttribute('aria-expanded', 'false');
  capsule.setAttribute('aria-controls', 'pluma-panel-sheet');

  const capsuleIcon = document.createElement('span');
  capsuleIcon.className = 'capsule-icon';
  capsuleIcon.setAttribute('aria-hidden', 'true');
  capsuleIcon.appendChild(iconSparkle(16));
  capsule.appendChild(capsuleIcon);

  const capsuleLabel = document.createElement('span');
  capsuleLabel.className = 'capsule-label';
  capsuleLabel.textContent = 'Pluma';
  capsule.appendChild(capsuleLabel);

  const capsuleDot = document.createElement('span');
  capsuleDot.className = 'capsule-dot';
  capsuleDot.setAttribute('aria-hidden', 'true');
  capsule.appendChild(capsuleDot);

  /** 展开态：悬浮面板 */
  const sheet = document.createElement('div');
  sheet.className = 'sheet';
  sheet.id = 'pluma-panel-sheet';
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-modal', 'false');
  sheet.setAttribute('aria-label', 'Pluma 扩展面板');

  /** header 同时是拖拽把手（`data-testid` 给单测/调试定位） */
  const head = document.createElement('header');
  head.className = 'sheet-head';
  head.setAttribute('data-testid', 'pluma-float-header');

  const title = document.createElement('span');
  title.className = 'sheet-title';
  title.textContent = 'Pluma';
  head.appendChild(title);

  /**
   * ## 头部右侧按钮组：诊断 + 重置位置 + 收起（ADR 0053）
   *
   * 诊断从「显示」Tab 提到这里，成为**全局入口** —— 任何 Tab 都点得到。
   * 理由见 `SidebarOptions.onOpenDiagnostics` 的注释。
   *
   * ⚠️ 用一层 `.sheet-actions` 包住而不是把按钮直接 append 到 `head`：
   * `sheet-head` 是 `justify-content: space-between` 的**两段式**（标题 | 按钮组），
   * 直接塞三个按钮会变成"标题 / 诊断 / 重置 / ×"**四段均分**，
   * 图标会飘到面板正中 —— 看起来像标题的一部分。
   */
  const actions = document.createElement('div');
  actions.className = 'sheet-actions';

  /**
   * ⚠️ **不传 `onOpenDiagnostics` 就不渲染这颗按钮**（不是渲染一个点了没反应的图标）。
   * handoff §2.3 第 9 条：死控件比没有控件更糟。单测与"面板还没接上"的路径都走这一支。
   */
  if (onOpenDiagnostics) {
    const diag = document.createElement('button');
    diag.className = 'diag-open';
    diag.type = 'button';
    // 图标是脉搏波形；为什么不用仪表盘 / ⓘ 见 dom.ts 的 iconDiagnostics
    diag.appendChild(iconDiagnostics());
    diag.setAttribute('aria-label', '诊断');
    /**
     * ⚠️ 必须 `stopPropagation()`：面板里每个交互点都要拦冒泡。
     *
     * 不拦的话点击会冒泡到 B站 页面（首页推荐卡片在 body 层监听 → 直接跳走一个视频）。
     */
    diag.addEventListener('click', (ev) => {
      ev.stopPropagation();
      ev.preventDefault();
      onOpenDiagnostics();
    });
    actions.appendChild(diag);
  }

  /** 重置位置：永远渲染（位置重置始终有意义，与 `.diag-open` 的"不传就不画"不同） */
  const reset = document.createElement('button');
  reset.className = 'float-reset';
  reset.type = 'button';
  reset.setAttribute('aria-label', '重置面板位置');
  reset.appendChild(iconRecenter(14));
  actions.appendChild(reset);

  const close = document.createElement('button');
  close.className = 'close';
  close.type = 'button';
  // `×` 换成内联 SVG：字形高度交给字体 = 控件尺寸不可控（见 dom.ts 的 iconClose）
  close.appendChild(iconClose());
  close.setAttribute('aria-label', '收起面板');
  actions.appendChild(close);

  head.appendChild(actions);

  sheet.appendChild(head);

  /**
   * 展开区内容：**有主体就放主体**，没有才退回占位文案。
   *
   * `docs/02-ui-spec.md` §0 的精神是"每个元素都要回答一个问题"；
   * 一个点了不动的 Tab 只会让用户以为坏了 —— 所以阶段 1 写的是"尚未接入"。
   * 现在主体已经接上，占位文案**不能再出现**（见函数签名注释）。
   */
  if (body) {
    sheet.appendChild(body);
  } else {
    const skeleton = document.createElement('p');
    skeleton.className = 'skeleton';
    skeleton.textContent = '面板内容（画质 / 净化 / 账号）尚未接入，后续版本开放。';
    sheet.appendChild(skeleton);
  }

  panel.appendChild(capsule);
  panel.appendChild(sheet);
  shadow.appendChild(panel);

  /**
   * ## 位置与 clamp（ADR 0053 §2.5）
   *
   * 位置用 inline style 的 `right/top`（不设 `left`）；默认 dock `{16,132}`。
   * `clampToViewport()` 在 `panel.offsetWidth/offsetHeight <= 0` 时**跳过** ——
   * jsdom 无布局（0 不能当真实尺寸），真机上尺寸来自布局。
   */
  let pos: PanelFloatPos = initialPosition
    ? { right: initialPosition.right, top: initialPosition.top }
    : { right: DEFAULT_FLOAT_POS.right, top: DEFAULT_FLOAT_POS.top };

  const applyPos = (): void => {
    panel.style.right = `${pos.right}px`;
    panel.style.top = `${pos.top}px`;
  };

  const clampToViewport = (): void => {
    const w = panel.offsetWidth;
    const h = panel.offsetHeight;
    if (w <= 0 || h <= 0) return;
    const next = clampPos(pos, w, h, window.innerWidth, window.innerHeight);
    if (next.right === pos.right && next.top === pos.top) return;
    pos = next;
    applyPos();
  };

  applyPos();
  clampToViewport();

  /** 展开后焦点落到当前 Tab（`tabindex=0`），退化到第一个 `.tab`；没有 Tab 时不动 */
  const focusActiveTab = (): void => {
    const tab =
      sheet.querySelector<HTMLElement>('.tab[tabindex="0"]') ??
      sheet.querySelector<HTMLElement>('.tab');
    tab?.focus({ preventScroll: true });
  };

  /** 胶囊是否被顶栏入口接管隐藏（隐藏后收起面板不再把焦点还给不可见的胶囊） */
  let capsuleHidden = false;

  /** 收起后焦点不能掉到 body：若焦点还在 sheet 内或为空 → 回胶囊（胶囊隐藏时不抢焦点） */
  const focusCapsuleIfNeeded = (): void => {
    if (capsuleHidden) return;
    const active = shadow.activeElement;
    if (active === null || sheet.contains(active)) {
      capsule.focus({ preventScroll: true });
    }
  };

  /**
   * 开合：class `open` 与 `data-open` 同步（两者都留：class 给既有测试与 CSS，
   * data 给样式与调试），`aria-expanded` 同步；只在状态真的变化时回调。
   */
  const setOpen = (next: boolean): void => {
    const was = panel.classList.contains('open');
    if (was === next) return;
    panel.classList.toggle('open', next);
    panel.dataset.open = next ? 'true' : 'false';
    capsule.setAttribute('aria-expanded', next ? 'true' : 'false');
    if (next) {
      clampToViewport();
      onOpen?.();
      focusActiveTab();
      return;
    }
    clampToViewport();
    onClose?.();
    focusCapsuleIfNeeded();
  };

  /**
   * ## 拖拽（header 把手，ADR 0053 §2.5）
   *
   * - `pointerdown`：只认左键；落在 `button, input, select, textarea, [data-no-drag]`
   *   上直接 return（点诊断 / 重置 / 关闭不进入拖拽）；`setPointerCapture` 保证
   *   指针移出窗口也收到 move/up。
   * - `pointermove`：`right = startRight − dx`（往右拖 = 离右边更近）、`top = startTop + dy`，
   *   每次 clamp。
   * - `pointerup` / `pointercancel`：释放 capture、删 `data-dragging`、四舍五入后回调
   *   `onPositionChange`（拖拽过程不写 storage，避免每帧写）。
   * - **不做 rubber band / 回弹动画**（tokens 的动效纪律是「只动颜色与 transform」）。
   */
  interface DragState {
    pointerId: number;
    startX: number;
    startY: number;
    startRight: number;
    startTop: number;
    w: number;
    h: number;
  }

  let drag: DragState | null = null;

  const onPointerDown = (ev: PointerEvent): void => {
    if (ev.button !== 0) return;
    const target = ev.target;
    if (
      target instanceof Element &&
      target.closest('button, input, select, textarea, [data-no-drag]')
    ) {
      return;
    }
    ev.preventDefault();
    drag = {
      pointerId: ev.pointerId,
      startX: ev.clientX,
      startY: ev.clientY,
      startRight: pos.right,
      startTop: pos.top,
      w: panel.offsetWidth,
      h: panel.offsetHeight,
    };
    panel.dataset.dragging = 'true';
    if (typeof head.setPointerCapture === 'function') {
      try {
        head.setPointerCapture(ev.pointerId);
      } catch {
        // 合成事件 / 无指针捕获的环境（jsdom）下忽略
      }
    }
  };

  const onPointerMove = (ev: PointerEvent): void => {
    if (!drag || ev.pointerId !== drag.pointerId) return;
    const dx = ev.clientX - drag.startX;
    const dy = ev.clientY - drag.startY;
    pos = clampPos(
      { right: drag.startRight - dx, top: drag.startTop + dy },
      drag.w,
      drag.h,
      window.innerWidth,
      window.innerHeight,
    );
    applyPos();
  };

  const endDrag = (ev: PointerEvent): void => {
    if (!drag || ev.pointerId !== drag.pointerId) return;
    const { startRight, startTop } = drag;
    drag = null;
    panel.removeAttribute('data-dragging');
    if (typeof head.releasePointerCapture === 'function') {
      try {
        head.releasePointerCapture(ev.pointerId);
      } catch {
        // 同上
      }
    }
    const nextRight = Math.round(pos.right);
    const nextTop = Math.round(pos.top);
    pos = { right: nextRight, top: nextTop };
    applyPos();
    /**
     * ⚠️ 仅当本次拖拽**真的改变了位置**才回调（QA 复测观察项）。
     *
     * 视口 clamp 可能已经把内存里的 `pos` 改小（resize / open / close 都会 clamp），
     * 此时一次**未位移**的 pointerdown→pointerup 若照旧回调，会把 clamp 后的值
     * 误写回 `pluma:panel-float-pos` —— 用户没拖，位置却被"钉"小了。
     * 比较的是四舍五入后的最终值与拖拽起点的 `startRight/startTop`。
     */
    if (nextRight !== startRight || nextTop !== startTop) {
      onPositionChange?.({ right: pos.right, top: pos.top });
    }
  };

  head.addEventListener('pointerdown', onPointerDown);
  head.addEventListener('pointermove', onPointerMove);
  head.addEventListener('pointerup', endDrag);
  head.addEventListener('pointercancel', endDrag);

  /**
   * 重置位置：回到默认 dock {16,132} 并回调（写 storage 由入口做）。
   * 极端小视口下仍会被 clamp 兜住 —— 回调上报的是 clamp 后的最终值。
   */
  const resetPosition = (): void => {
    pos = { right: DEFAULT_FLOAT_POS.right, top: DEFAULT_FLOAT_POS.top };
    clampToViewport();
    applyPos();
    onPositionChange?.({ right: Math.round(pos.right), top: Math.round(pos.top) });
  };

  /**
   * 交互点。⚠️ 每个都要 `stopPropagation`：
   * 不拦的话点击会冒泡到 B站 页面，首页会直接跳走（推荐卡片自己在 body 层监听）。
   */
  capsule.addEventListener('click', (ev) => {
    ev.stopPropagation();
    ev.preventDefault();
    setOpen(true);
  });

  reset.addEventListener('click', (ev) => {
    ev.stopPropagation();
    ev.preventDefault();
    resetPosition();
  });

  close.addEventListener('click', (ev) => {
    ev.stopPropagation();
    ev.preventDefault();
    setOpen(false);
  });

  /**
   * ## ESC 收起（ADR 0053 §2.7）
   *
   * `document` 的 **捕获阶段**：B站 可能在冒泡阶段监听 ESC，
   * 只有捕获才能抢在它之前把事件吃掉（`preventDefault + stopPropagation`）。
   * 只看 `key` 与是否展开，**不依赖 `ev.target`**（closed shadow 下 target 会被重定向）。
   */
  const onKeyDown = (ev: KeyboardEvent): void => {
    if (!panel.classList.contains('open')) return;
    if (ev.key !== 'Escape') return;
    ev.preventDefault();
    ev.stopPropagation();
    setOpen(false);
  };
  document.addEventListener('keydown', onKeyDown, true);

  /** 视口变化：重新 clamp（面板尺寸只在 open/close 变，不需要 ResizeObserver） */
  const onResize = (): void => {
    clampToViewport();
  };
  window.addEventListener('resize', onResize);

  /**
   * 胶囊上的"有新版本"标记（语义与旧贴边条一字不变）。
   *
   * ⚠️ `aria-label` 必须跟着切：那颗 6px 的小点对**读屏用户没有任何信息量**，
   * 只改颜色等于对他们什么都没发生。
   */
  const setUpdateDot = (active: boolean): void => {
    capsule.classList.toggle('has-update', active);
    capsule.setAttribute('aria-label', active ? '打开 Pluma 面板（有新版本）' : '打开 Pluma 面板');
  };

  const setCapsuleHidden = (hidden: boolean): void => {
    capsuleHidden = hidden;
    panel.classList.toggle('capsule-hidden', hidden);
  };

  let disposed = false;

  return {
    isOpen: () => panel.classList.contains('open'),
    open: () => {
      setOpen(true);
    },
    close: () => {
      setOpen(false);
    },
    /**
     * 摘掉 `document` keydown 与 `window` resize（幂等）。
     *
     * ⚠️ **必须在面板销毁时调用**（`content-panel.content.ts` 的 `removePanelHost()`
     * 那一路）。不摘的话：用户关掉开关 → 宿主移除 → 但 document 上还挂着一个
     * 指向已删除 DOM 的监听器，每按一次 ESC 就跑一次无用回调，长期累积。
     */
    dispose: () => {
      if (disposed) return;
      disposed = true;
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', onResize);
    },
    setUpdateDot,
    setCapsuleHidden,
  };
}
