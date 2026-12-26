# ADR 0073：视频 / 搜索 / 空间细节修复与面板、hover 响应优化

- 日期：2026-12-26
- 状态：**已采纳**（用户 2026-12-26 01:07–02:22 连续反馈：视频标题展开弹窗 / 推荐卡留白 / 搜索与空间头像角标 / 空间头像白环 / 搜索框清除按钮 / 搜索只开新标签 / 搜索联想高亮滞后 / 面板开关卡顿 / hover 弹窗首次慢 / UP 主头像悬浮卡风格）
- 相关：[ADR 0058](./0058-search-page-beautify.md) / [0059](./0059-video-page-beautify.md) / [0060](./0060-space-page-beautify.md) / [0069](./0069-fav-popover-cards-and-video-fav-dialog.md)（视频页弹窗规格）、[ADR 0071](./0071-beautify-boot-and-performance.md) / [0072](./0072-beautify-runtime-and-io-optimization.md)（性能）
- 影响面：`video-css.ts`、`search-css.ts`、`space-css.ts`、`topbar/SearchBar.tsx`、`topbar/SearchPanel.tsx`、`topbar/TopbarApp.tsx`、`topbar-css.ts`、`search-proxy.ts`、`hover-proxy.ts`、`panel/panel.ts`、`panel/panel-data.ts`、`panel/dom.ts`、`panel/sidebar.ts`、`site-clean/ads.ts`、`content-home.content.ts`、对应单测

---

## 一、UI 修复（视觉保持既有柔光玻璃口径：瞬态弹层真玻璃、静态卡 0.82 tint）

1. **视频页长标题展开弹窗（`.video-info-title .overflow-panel`）**：原站是 4px 圆角白底硬卡 + 30px 阴影。
   - 选择器修正：`.overflow-panel` 是 `.video-info-title` 的兄弟（不在 `h1.video-title` 内），改用 `.video-info-title .overflow-panel`；
   - 重构为 20px 圆角柔光玻璃（`--pluma-home-glass-topbar-bg` 0.62 + `--pluma-home-glass-filter-surface` blur20/saturate1.6 + 高光发丝边 + 柔光阴影），标题 17/600 标题色，元信息行 12.5px meta 色 / 14px 间距；`reduced-transparency` / 不支持 blur 回退实色页表面。
2. **视频页右侧推荐卡上下留白**：旧实现 `.info` 高度 84.96px（`<a>` inline 行盒多出 ~3px）而缩略图 80px、`align-items:flex-start` → 卡片内上 6px 下 11px。
   - `.card-box` 改 `align-items:center`；`.info` 改纵向 flex + `justify-content:space-between` + 固定 `height:80px`；`.info > a` 改 block；去掉 upname/playinfo 的 margin-top 由 space-between 分配。实测卡片内容 80px = 缩略图 80px，卡片高 92px，上下 padding 各 6px 完全一致。
3. **搜索页 / 空间页头像角标重叠被遮挡**：
   - 搜索页旧头像组件 `.search-user-avatar` 被 B站 写死 `min-width:86px` 且 `.avatar-wrap { transform: scale(.8) }`：我们缩外框到 64/72 后，容器仍 86 宽、头像被缩成 51.2px，而 30px 的认证 / 等级角标按 86 尺寸定位 → 视觉上挤在右下角并互相遮挡。修：`min-width:0 !important` + `.avatar-wrap { transform:none !important }`，角标按 `size/86` 比例缩到 22px（64 头像，right/bottom 10px）或 25px（72 头像，right 12 / bottom 11）。
   - 空间页 `.space-avatar` 旧规则 `overflow:hidden` 会把 B站 头像组件挂在右下外侧的角标裁掉。修：`overflow:visible`；头像圆图按 64px 内容区居中（canvas / center layer 用 50% + translate(-50%,-50%)）；角标保留 B站 按画布等比计算的内联 `left/top`（兼容**单个小闪电** / 双角标两种画布尺寸），只把 20px 缩到 18px（border 1.5px）→ 双角标恰好相接不重叠，单角标贴合右下边缘且不出头像外框。
   - 空间头像白环：B站 原 2px 半透明白边在深色 banner 上明显、在浅色卡片上几乎看不见（观感上宽窄不一）。改为 `border: 2px solid var(--pluma-home-page-surface)` + `box-shadow: 0 0 0 3px page-surface, 0 0 0 4px var(--pluma-line), hover-shadow` → 几何均匀的 5px 白环 + 1px 发丝描边，两种背景上都清晰。
4. **视频页 UP 主头像悬浮卡（`.usercard-wrap .user-card-m-exp`）**：原站 8px 白卡 + 品牌粉名字 + 蓝色方角按钮 + 粉底白字标签。
   - 按 MIUIX OS4 重构为 24px 圆角柔光玻璃卡（0.62 + blur20 + 高光发丝边 + 柔光阴影）；横幅 88px；48px 头像白环（2px 页表面 + 1px 发丝）；名字 17/600 标题色（压过 inline 品牌粉）；等级图标保留；大会员标签改软强调 chip；统计值加粗、说明 meta；认证 / 签名 meta 色（2 行截断）；关注 / 发消息改等高 36px 填充 / Outlined 胶囊按钮。
   - 选择器加 `.usercard-wrap` 前缀提高特异性（压过 B站 用户卡组件的高特异性 / `!important` 声明），回退规则关闭 blur 改实色页表面。
5. **搜索框清除按钮**：恢复有内容时显示的「×」（`SearchBar` 新增 `onClear`，`value !== ''` 才渲染 24px 圆形透明钮，hover 软底，点击清空 + 关闭联想 + 保持输入焦点；不触发原生 cancel）。
6. **搜索提交只开新标签页**：原站提交出口可用时不再无条件 `navigate` 当前页（旧实现当前页与新标签页同时变搜索结果页）；仅原站出口不可用（jsdom / 结构缺失）时才用当前页跳转兜底。

## 二、搜索联想高亮滞后（输入 win 仍高亮 wi）

- 根因：`requestSearchPanel` 的新鲜度判据是 `item.text.includes(query)` —— 连续输入 `wi → win` 时旧结果里的 `winter / windows` 文本都包含 `win`，立刻被误判为新鲜并返回旧面板（高亮仍是 `wi`）；且 `SearchPanel` 直接消费 B站 的旧 `highlight`。
- 修：
  1. 新鲜度改为「高亮归一化（去空白 + 小写）等于当前 query」——B站 对 `win` 高亮 `Win/win`、对 `win 11` 高亮 `win11`（实测），旧高亮 `wi` 不再匹配；无高亮节点时才退回文本包含。超时仍只有旧结果 → 返回 `null`（宁可不显示也不配错高亮）；空 query 超时也不返回旧 suggestions。
  2. `SearchPanel` 接收当前 `query`：渲染时按当前 query 即时过滤旧联想词（忽略空白 / 大小写匹配，过滤为空则保留原列表），并按当前 query 在原文本中定位高亮区间（支持词中高亮，如 `是winter喵` 高亮 `win`）；空 query 时不渲染旧 suggestions / 非空 query 时不渲染旧 default 面板。`flattenSearchPanel` 同步使用过滤后的列表，键盘 ↑↓ / Enter 索引一致。
  3. 输入防抖 140ms → 100ms。

## 三、hover 与面板响应优化

1. **hover 浮层首次慢（尤其首次）**：`triggerHover` 旧实现每 20ms 轮询并整份 `extractHoverPanel`，首次 B站 异步接口 300–800ms 期间每秒 50 次重提取，抢主线程拖慢原站渲染。改为 `MutationObserver`（wrapper 子树 childList / characterData / 关键属性）驱动检查 + 120ms 低频兜底 + 精确超时定时器；内容一变即检查。
2. **收藏夹切换卡顿**：`triggerHoverAction` 旧 `while (sleep(60)) actionSettled()` 每 60ms 整份提取、并再等一个 60ms 周期确认稳定。改为 `MutationObserver`（childList / characterData / class / data-mod / href）驱动，签名刚变化时 30ms 后复核稳定，另留 120ms 兜底轮询与精确超时。
3. **面板开关点击数秒才响应 / 滑块卡顿**：
   - 根因：净化开关 `writeOption` / `writeCategory` 无乐观更新且写完 `await refreshModel()` —— `loadPanelModel()` 在非播放页等 `page-summary` 桥 **2 秒超时**、播放页还可能等 `loading-snapshot` 桥 2 秒；`toggleProxy` 同样等 `refreshModel()`。UI 必须等完整重取结束才重画。
   - 净化开关：乐观更新 `model.clean`（`adEnabled` 影响广告子项置灰需重画，其余子项不重画）；写前仍重新读 storage（读—改—写纪律不变）；写完用刚写下的偏好直接 `applyCleanNow(nextClean)`（不再二次读 storage、不再 refreshModel）；失败回滚 + 重画 + 提示；真实值与乐观值不同才重画对齐。
   - 总开关 `toggleProxy`：乐观更新 `quality/account.proxyEnabled`（开关由原生 checkbox + CSS 过渡即时反馈），失败回滚；成功时非播放页无需重取，播放页后台异步 `refreshModel({ reuseLoading: true })`（`loadPanelModel` 支持传入已有 `loading` 跳过加载快照桥），不阻塞开关响应。
   - 面板开关视觉：`PANEL_CSS` 增加 `.switch:has(> input:checked)` 滑轨 / 圆点状态，`switchRow` 点击时就地切换 `.switch.on`；角标 / PCDN / 评论 IP / 树状楼中楼 / 推荐流 / 环境光扩散等单开关不再乐观整块 `render()`；`toggleAmbilight` 就地更新扩散单选禁用 / dim；美化 Tab 已挂载时不再 `replaceChildren`，交给 Preact 原地 diff。
   - `applyAdClean` 改为**先切 body 类名再标记**（原顺序会拿旧类名算判据导致需要二次全扫）；`content-home` 去掉 storage 变更后的重复全页 `markAdElements`。

## 四、验证

- 单测：`video-css.test.ts` +5（标题弹窗 / 推荐卡 80px / UP 悬浮卡 / 玻璃计数 / 回退）、`space-css.test.ts` +1（头像白环 / 角标只缩尺寸不写死位置）、`search-css.test.ts` +2（搜索头像 min-width/缩放/角标）、`topbar.test.ts` +2（清除按钮 / 原站提交不 navigate）、`search-proxy.test.ts` +3（旧高亮不配新输入 / 多词去空白 / 超时 null）、`search-panel.test.tsx` 更新（原站提交只开新标签 + 旧联想按当前 query 过滤）、`panel-write.test.ts` +1（净化开关不再触发后台重取消息）、`hover-proxy.test.ts` 32 测（MutationObserver 版时序全部通过）。
- 真机（bsk，Edge，窗口尺寸未改动）：
  - 视频长标题展开弹窗截图：玻璃 0.62 / 圆角 20 / 标题 17/600 / meta 12.5 正确；
  - 推荐卡实测内容高 80 = 缩略图 80、卡片高 92、padding 6/6；
  - 搜索用户卡头像 64×64、角标 22×22 右下 10/10；空间双角标 18px 恰好相接，单角标 18px 贴合右下且在头像框内；白环均匀；
  - UP 主悬浮卡截图：玻璃 / 24 圆角 / 标题 17/600 / 软强调标签 / 胶囊按钮正确；
  - 搜索输入 `win` 联想列表全部高亮 `win`（含 `是winter喵` 词中高亮）；清除按钮出现 / 点击清空并收起联想；提交后当前视频页保持原 URL、仅新标签页打开搜索结果；
  - 动态 hover 浮层首次悬停出现 12 条历史动态；控制台无 Pluma 错误。
- `node scripts/verify.mjs` 21/21 全绿（123.7s）。

## 五、限制与后续

- 深色主题未在真机复测（沿用同一套令牌）。
- UP 主悬浮卡规则本轮只挂在视频页 CSS（`video-css.ts`）；若后续其它页面（动态 / 空间评论）也出现 `.user-card-m-exp`，再把同一份规则提升到共享 CSS。
- hover 首次打开仍受 B站 自身异步接口耗时影响（本轮消除了轮询抢占与额外等待，未预取原站接口数据）。
