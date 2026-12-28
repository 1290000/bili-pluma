# ADR 0075：页内角标按 MIUIX OS4 重设计与右下角避让定位

- 日期：2026-12-26
- 状态：**已采纳**（用户 2026-12-26 15:11 反馈 + 截图：视频详情页下滑后页内角标与视频小窗、右下角按钮重叠；要求按 Showcase / MIUIX OS4 风格重设计并重新设计位置）
- 相关：[ADR 0046](./0046-guest-mode-quality-card-and-badge.md)（角标改为本页画质指示器 / 未接管中性圆点）、[ADR 0059](./0059-video-page-beautify.md)（视频页右下悬浮栏）
- 影响面：`src/content/isolated/badge.ts`、对应单测

---

## 一、问题与实测

旧实现把角标宿主写死为 `position: fixed; right: 16px; bottom: 96px;`（12px 小胶囊、blur 6px、0.5px 边框、chips 仅强调色文字）。在视频详情页下滑后，B站 会在右下角出现两个固定浮层：

| 元素 | 实测几何（1258×1093 视口） |
| --- | --- |
| 小窗播放器 `.bpx-player-container[data-screen="mini"]`（fixed，z 100000） | `[841, 865, 320, 180]`（右缘 1161，底 1045） |
| 右侧按钮列 `.fixed-sidenav-storage`（fixed，z 6） | `[1189, 933, 40, 136]`（小窗 / 客服 / 顶部，右缘 1229） |
| 旧角标宿主 | `[1116, 973, 112, 24]` |

角标同时压在小窗右下角（x 1116–1161 / y 973–997）与「客服」按钮（x 1189–1228 / y 981–997）上；且视觉仍是旧版小圆角胶囊，与 Showcase / MIUIX OS4 的柔光玻璃语言不一致。

## 二、重设计（Showcase / MIUIX OS4 口径）

- **主胶囊**：28px 高全圆角（`--pluma-radius-pill`），柔光玻璃底 `--pluma-home-glass-topbar-bg`（0.62 / 深色 0.66）+ `backdrop-filter: blur(16px) saturate(160%)`（含 `-webkit-` 前缀）+ `--pluma-elevation-stroke` 发丝边 + `--pluma-home-glass-topbar-shadow` 柔光阴影；hover 改 `color-mix(surface 88%)`；
- **状态圆点**：6px 强调色圆点 + 3px 同色 16% 光环（未接管态仍按 ADR 0046 只换中性色，光环同步换 muted；颜色全部走令牌 / `color-mix`，无硬编码色值）；
- **文字与 chips**：主文案 12px / 600 / tabular-nums；chips 改 18px 高软强调色小胶囊（`--pluma-home-accent-soft` 底 + `--pluma-home-accent-soft-text` 字，10.5px / 600）；
- **展开详情**：`border-radius: var(--pluma-radius-float, 16px)`、`max-width: 280px`、`padding: 10px 12px`、`row-gap: 8px`；详情行 11px / 400 / 1.5，顶部 0.5px `--pluma-line` 分隔；
- **回退**：`prefers-reduced-transparency: reduce` 与不支持 `backdrop-filter` 时改实色 `--pluma-surface` 并关闭模糊；`prefers-reduced-motion` 归零过渡沿用原规则。

## 三、避让定位

`updateBadgePosition()` 实时计算：

1. 识别可见的固定障碍物：小窗（`.bpx-player-container[data-screen="mini"]` / `.bpx-state-mini` / `#bilibili-player.mini-player` / NanoPlayer 等，要求 fixed、宽 ≥120、高 ≥60）与右侧按钮列（`.fixed-sidenav-storage` / `.palette-button-wrap`，只看右半屏、宽高 ≥24）；`display:none` / 不可见 / 无尺寸的节点忽略；
2. 取障碍物最上沿 `topLimit`，角标底距 = `视口高 − topLimit + 8px` → **贴在它们上方 8px**；并 clamp 在视口内（顶部至少留 8px）；
3. 水平：小窗可见时角标右缘与小窗右缘对齐（`right = max(16, 视口宽 − 小窗右缘)`），否则 `right: 16px` 与按钮列同右缘；两者都不可见时回退 `right:16 / bottom:96`；
4. 监听：`scroll`（capture / passive）+ `resize` + `click`（捕获后延迟补算）+ `fullscreenchange`，rAF 合并；`ResizeObserver` 观察小窗与按钮列尺寸变化（小窗开关、导航项显隐）；仅当 `right / bottom / data-anchor` 真的变化时才写样式，避免滚动时无谓样式失效；
5. 点击展开 / 鼠标移开重绘后立即重算（展开变高自动上移）；`removeBadge` / 不可见 / `resetBadgeCache` 时移除全部监听并断开观察器。

实测新几何（同视口）：

- 下滑后：角标 `[1021, 829, 139, 28]` → 底 857 距小窗顶 865 为 8px，右缘 1160 与小窗右缘 1161 对齐，且完全避开按钮列（x 1189+）；
- 顶部：角标 `[1089, 993, 139, 28]` → 底 1021 距「回到顶部」按钮顶 1029 为 8px，不再与按钮列重叠。

## 四、验证

- 单测：`badge-render-mount.test.ts` +5（默认回退 / 仅按钮列 / 小窗+按钮列 / 小窗隐藏回退 / resize 后重新计算）、`badge-idle-style.test.ts` +4（主胶囊玻璃与几何 / chips 与展开态 / 透明与 blur 回退 / 无硬编码颜色）；原有未接管中性圆点、挂载点健壮性测试全部保留。
- 真机（bsk，Edge，窗口尺寸未改动）：视频页顶部与下滑后截图/几何核查通过，角标不再压小窗与按钮列；控制台无 Pluma 错误。
- `node scripts/verify.mjs` 21/21 全绿（76.8s；本机 C 盘已满，验证时把临时目录重定向到 D 盘）。

## 五、限制与后续

- 避让只识别当前 B站 小窗与右侧按钮列选择器（并兼容旧版 `.palette-button-wrap`）；若 B站 改版选择器变化会退回默认位置（不会报错）；
- 深色主题未真机复测（沿用同一套令牌）。
- 2026-12-26 补充：视频页评论区打开图片查看器（PhotoSwipe `.pswp.pswp--open`，z-index 100000）时，角标宿主与顶栏宿主由 `bindViewerOcclusion` 临时降到查看器 z-index − 1，被查看器 80% 暗幕压暗且不可点击，查看器移除后恢复原值；详见 [ADR 0059](./0059-video-page-beautify.md) 修订说明。
