# ADR 0055：首页美化 v3（logo / 渐变壁纸 / 玻璃分区浮层 / 5 列全宽 / floor 统一 / 轮播方案 E）

- 日期：2026-12-23
- 状态：**已采纳**（用户 2026-12-23 凌晨裁决：轮播保留现有视觉效果 → 方案 E；默认 `bgAlpha=100`；实现方式本轮继续 A 纯 DOM/CSS；hover 浮层按推荐做但延后）
- 相关：[ADR 0054](./0054-home-preview-rebuild.md)（**增量，不推翻**：顶栏/浮层/网格/卡片结构沿用；本 ADR 改其中 logo / 壁纸 / 分区分组 / 顶栏宽高 / 搜索 / 网格 / floor / 轮播）、
  [ADR 0052](./0052-home-beautify-integration.md)（首页美化接入）、[ADR 0056](./0056-ui-kit-and-preact-in-page-ui.md)（B-lite：本 ADR 的 hover 浮层在那边实现）
- 影响面：`src/design/tokens.css`、`src/shared/types/home-beautify.ts`、`src/content/home-beautify/{selectors,css,topbar-css,topbar-data}.ts`、
  `src/content/home-beautify/topbar/`（B-lite T02 起，13 文件 Preact；原 `topbar.ts` / `topbar-icons.ts` 已删，见 [ADR 0056](./0056-ui-kit-and-preact-in-page-ui.md)）、
  `tests/unit/content/home-beautify/{css,topbar,normalize,settings}.test.ts`、`tests/unit/content/panel-beautify-tab.test.ts`
- 施工与证据：`.tmp/home-beautify-v3/PLAN.md`（方案）、`.tmp/home-beautify-v3/probe/`（实测：`grid-v2.*`、`floors-swipe.*`、`swipe-inspect*`、`swipe-fix-test*`、`hover-*`、`vpop-dump`、`v2-on-1380.png`）

---

## 一、范围

本轮交付 **T01–T03**（纯 DOM/CSS，增量在 v2 上）：

1. **logo**：`.pt-logo` 改 Preview 同款 —— TV 描边 SVG 22×22（`rect 3 6.5 18 12.5 rx3` + 天线 + 双眼，1.75 描边、`--pluma-accent`）+ 文本 `bilibili`（18px/700/-0.01em、`--pluma-text`、gap 6）；去掉「哔哩哔哩」与 hover 变透明（只保留 `:focus-visible`）。
2. **壁纸**：只保留 `--pluma-home-wallpaper-gradient`；**删除 `--pluma-home-wallpaper-texture`（浅/深两处）与 body 纹理层**；默认 `bgAlpha` 90 → **100**（对齐 Preview）。
3. **分区浮层**：`.pt-popover` 换 Preview 玻璃配方（`--pluma-home-glass-topbar-bg` + `--pluma-home-glass-filter` + `--pluma-home-card-edge` + `--pluma-home-glass-topbar-shadow`）；**删「默认」组与「全部」**，「热门」并入「分区」组排第一（21 可见 + 更多展开 18 / 快捷入口 6）；不再有 `aria-current="page"`。
4. **顶栏自适应**：`.pt-nav` 删 `max-width: 1120px`（与内容同宽 = 视口 − 2×gutter）；`.pt-shell` padding-inline 16 / 24（≥1280）/ 32（≥1920）、<560 → 8；`.pt-nav` 高 52 / 48（≤1023）/ 44（≤767，圆角 22 / 20）。
5. **搜索放大**：`.pt-search` 40 高 / 14px / min 260 · max 420 / `padding: 0 8px 0 16px` / gap 8 / 玻璃卡底 + hover 与 `:focus-within` 2px accent 环；图标 18；清除 / 提交按钮 32×32；`@container 1115` → 220/340，`@container 955` → 180/280 + 36 高 13px；tiny 折叠展开态 `min-width: 0`。
6. **网格全宽 + 5 列上限**：根变量 `--pluma-home-gutter`（16 / 24 / 32）与 `--pluma-home-cols`（2 / 3 / 4 / 5，断点 768 / 1024 / 1280 / 1920）；覆写 `main.bili-feed4-layout`（`width: 100%` + `padding-inline: gutter`）、`.feed2` / `.recommended-container_floor-aside`（全宽）、`.container.is-version8`（`repeat(var(--pluma-home-cols), minmax(0, 1fr))` gap 16）；resultbar `width: 100%`。
7. **floor 卡统一**：`.floor-card.single-card` padding 4 + 圆角 + edge/glow；`.floor-card-inner` 透明 / 无内缩；`.cover-container` 宽 100% + 16:9；`.info-container` `2px 6px 6px`；标题 15px/1.35/500 两行 clamp；`.sub-title` 12px/1.45 muted；`.badge` 绝对定位小 pill（top/left 8、height 20、`--pluma-accent` 底、`--pluma-surface` 字、11px/600、`width: auto`）。
8. **轮播方案 E**：保留 2×2 占位；内部高度链 9 个选择器 `height: 100%`；`.carousel-area { height: calc(100% - 79px) }`（79px = 实测页脚 79.2：title bottom 42+25、dots bottom 20+16）；`.carousel-area-img img { object-fit: cover }`；页脚（B站 绝对定位）自动贴底。
9. **hover 浮层（原 T04）**：**延后到 [ADR 0056](./0056-ui-kit-and-preact-in-page-ui.md) 的 B-lite T02**（实现方式改 Preact `@ui-kit`）；本 ADR 不交付。

## 二、为什么（实测依据）

| 项 | 实测（`.tmp/home-beautify-v3/probe/`） |
| --- | --- |
| 现状 v2 问题 | 搜索被 7 导航挤压到约 140px（`v2-on-1380.png`）；顶栏固定 1120 居中与内容区不齐；分区浮层三组含「默认/全部」；body 有 texture 层；floor 卡 220×214.5 vs 普通卡 220×210.2（封面 218 vs 212、info padding `0 12 16` vs `2 6 6`、标题行高 22 vs 20.25） |
| 轮播空位根因 | `.recommended-swipe` 2×2 被拉伸到 452×436.7，内部 core 只有 338（shim 决定）→ v2 玻璃底包住 98.7px 空白（`grid-v2.parsed.json`、`floors-swipe.parsed.json`）；原站透明所以不显眼 |
| 方案 E 实测 | 高度链 100% + 图片区 `calc(100% - 79px)` + cover：`.carousel-area` 452×358、图片 452×358 cover、标题 y=490（距底 42）、圆点 y=522（距底 20）→ 452×436.7 大卡无空白（`swipe-fix-test2.png`） |
| 原站基线 | `.container` 1180 宽 4×280 gap 20（`grid-orig.parsed.json`）；顶栏入口 hover 10 个有 `.v-popover`（`hover-*.out.json`、`vpop-dump.parsed.json`） |

## 三、关键决定与边界

- **轮播不碰 B站 JS**：只改高度与 `object-fit`，横向 `translateX` 幻灯片 / 圆点 / 自动轮播不受影响；`motionSensitiveSelectors` 不含 `.vui_carousel__slides`（沿用现有 motion 列表）。
- **`!important` 预算不变**（仍三类：隐藏原顶栏 `display:none`、motion 关 / reduced-motion 的 `transition-duration`、`.roll-btn` 的 opacity / pointer-events）；网格 / floor / 轮播 E **只靠特异性**（真机若被 B站 规则压过再加并记录）。
- **几何保留 v3 已裁决值**（搜索 40 高、顶栏 52 高、5 列全宽、gutter 16/24/32）—— B-lite 只换颜色/字号令牌（见 ADR 0056）。
- **banner 壁纸 / 材质三档 / 流体网格**：ADR 0054 的这部分已被本 ADR 取代（壁纸只 gradient、网格改 5 列断点、floor 统一、轮播 E）。
- **验证（T04 回填实测 2026-12-23）**：`node scripts/verify.mjs` **21/21**（v3 阶段 89.7s）；**16 条反向验证**（改坏→红→还原）逐条变红（`.tmp/home-beautify-v3/neg-check.mjs`，16/16；还原后 `verify` 复绿）；
  `tests/unit/content/home-beautify/{css,topbar,controller,normalize,settings}.test.ts` 全绿（B-lite 后 home-beautify 目录 286 例）；`content-home.js` 实测 raw 151,423 B / gzip 45,127 B（B-lite T04 收口，见 ADR 0056 §五）；
  真机矩阵（1024 / 1280 / 1440 / 1920 × 深浅、floor 同高 ±1、轮播填满、关回基线）待 QA 按 PLAN v3 §10.4 回填。

## 四、真机验收（2026-12-23 QA 回填；首轮不通过 → 复测仍不通过 → **第三轮终验（修复轮 2 后）：通过 ✅** —— P1–P7 全部关闭；残余：大会员 CTA 文案「限时特惠」重复、隐藏 vpop 3 处 http 内联背景图（关闭美化时 1 条 Mixed Content 自动升级警告）、B站 match 占位偶发降级；详见 `.tmp/home-beautify-v3/qa/03-qa-report.md`）

| 项 | 判据 | 实测（2026-12-23，1380×1107 cw1366 浅色，除另注） |
| --- | --- | --- |
| logo | TV SVG 22 + `bilibili` 18/700；无 hover 变透明 | ✅ VOM `link "bilibili 首页"`；`v3-02-topbar.png` |
| 壁纸 | body 仅 gradient（无 repeating-linear-gradient）；默认 `bgAlpha=100` | ✅ body 4×radial+linear、fixed、cover（无 repeating）；接手 `bgAlpha=11`、恢复默认 100 → `color(srgb 1 1 1)`；`v3-01-on.png` |
| 顶栏/搜索 | 1380：顶栏宽 = 内容宽（1318）；搜索 ≥260 不截断占位符 | ✅ 网格容器 1318.38；7 导航（wide）+ 入口/搜索 VOM 正常；搜索宽度 closed shadow 不可直读（截图 + 单测）；`v3-02-topbar.png` |
| 网格 | 1024/1280/1440/1920：4/5/5/5 列，卡片宽 232.5/230.8/262.8/355.6（±1），gutter 16/24/24/32 | ⚠️ 1280/1440/1920：5/5/5 列、230.88/262.87/355.68、gutter 24/24/32 ✅；**1024：4 列但卡片 245.0**（B站 `.bili-feed4` 窄视口固定 1060 → container 1028）；**1280–1920 有 19–27px 横向溢出（本轮引入：`.feed-roll-btn` right:-40 相对全宽 aside）**；`v3-grid-*.png`。**复测（2026-12-23）**：`.feed-roll-btn{display:none}` 后 1280/1380/1440/1920 `scrollWidth==clientWidth`（1266/1366/1426/1906）、maxX 0，关闭美化也 0；换一换转发仍有效（`.roll-btn` click 0→1、首卡变化）；`v3-r2-1380.png` |
| 分区浮层 | 两组（分区 / 快捷入口）；热门在分区组第一项；无默认组/全部 | ✅ 分区=热门+21+更多→18；快捷入口 6；无默认/全部/aria-current；Esc/外点关闭、热门 → `/v/popular/all`；`v3-05/06-category*.png`；复测仍 ✓（28 links、两组、无默认/全部） |
| floor 统一 | `.floor-single-card` 与相邻 `.bili-video-card` 同宽同高（±1）、cover 同宽、info `2px 6px 6px`、title 15/20.25；badge 绝对定位 20 高 | ⚠️ 同宽 250.88、info/title/badge ✅；**高 226.21 vs 227.57（−1.36，超 ±1）**：`.floor-card.single-card` 仍带 B站 0.909px 边框（cover 241.08 vs 242.9）、`.sub-title` 12px/1.45 被原站压成 13px/18.85；`floor-detail.json`。**复测**：border 0 / inner·cover 242.9（= 卡宽 −8）/ sub 12px·17.4 ✅；**高 223.98 vs 227.57 = −3.59（仍 >1）**——视频卡 `.bili-video-card__info--bottom` 有 B站 `margin-top:4px`，floor `.sub-title` margin-top 0；`r2-floor-detail.json`、`r2-floor-gap.json`、`v3-r2-floor.png`。**终验（修复轮 2：sub-title margin-top:4px）**：2 张真实 floor **227.97 vs 227.57 = +0.40（≤1 ✓）**、cover 242.9、sub 12/17.4 + margin-top 4px；`r3-floor.json`、`v3-r3-floor.png` |
| 轮播 E | swipe 452×436.7、carousel-area 452×358、图片 cover、标题/圆点距底 42/20、无空白 | ✅（v3 5×250.88 下实测 swipe 517.76×471.14、area/img 517.76×392.13 = 100%−79、cover、标题距底 41.99、圆点 19.5、无空白；452×436.7 为 v2 5×220 数值）；点圆点可切；`v3-04-swipe.png` |
| 回归 | 关回基线零 diff；刷新保持；视频/番剧/直播隔离；console `[pluma]` 0 | ✅ 关回：style/属性/宿主/resultbar 全消失、原 header 回、`--mui-*`/`--pluma-home-*` 不残留；刷新保持 8/60/off/off；三页隔离 + 面板可用；⚠️ console `[pluma]` **2 warn**（history / match hover 降级，对应 hover 缺陷）；`state-off.json`、`state-after-reload.json`、`state-video/bangumi/live2.json`、`console-final.json`。**复测**：关回零残留（含 `--mui-color-primary` 页面根 `''`、off 溢出 0）；面板 6 Tab 往返 10 次无泄漏；10 入口 hover 全真实内容；console `[pluma]` **0**、无新增 error（Mixed Content 1 条来自原站隐藏 vpop 内联 background-image，见 §四末）。**终验**：关回零残留（`--mui-color-primary` 页面根 `''`、off 溢出 0）；4 视口溢出 0；面板恢复默认标签 16px、6 Tab 往返 10 次 1 tabpanel/6 tab；轮播 E 517.76×471.53 / area 517.76×392.53 cover 无空白；console `[pluma]` 1（match 占位降级，B站 偶发）、error 全为 B站 自身 |

> 真机另见 ADR 0056 §六 的 B-lite 项：首轮 10 入口 hover（大会员内容错误、历史恒降级、赛事/动态/收藏冷启动降级；美化 Tab 恢复默认数值标签不刷新）→ **复测**：大会员 = 5 项特权 chip（不再消息链接）、历史 = 3 tabs + 10 条、恢复默认标签 16px 已同步；动态/收藏首次 hover 仍部分内容（无 warn，再 hover 完整）；渲染 `<img>` 已归一 https。→ **终验（修复轮 2）**：大会员 + 状态行「您的大会员已过期 · 立即开通继续享受大会员特权」+ CTA「成为大会员 限时特惠 限时特惠」→ account.bilibili.com（文案重复=残余 R1）；reload 后首次 hover 动态 8 条 / 收藏 9 links（8 视频+全部收藏夹）/ 赛事 8 / 头像 12 texts / 历史 10+3 tabs，无 warn；hover 漫画 Mixed Content 0（本端 img 全 https；隐藏 vpop 3 处 http 内联背景图=残余 R2）。截图与探针：`.tmp/home-beautify-v3/qa/`（`shots/v3-*.png`、`shots/v3-r2-*.png`、`shots/v3-r3-*.png`、`state-*.json`、`r2-*.json`、`r3-*.json`、`snapshot-*.json`）。
