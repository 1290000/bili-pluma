# ADR 0076：搜索结果页 / 悬停浮层细节修复与首悬停提速

- 日期：2026-12-26
- 状态：**已采纳**（用户 2026-12-26 15:50–17:12 反馈 + 截图：搜索结果页 UP 主头像数字资产 / 小闪电角标与 UP 主卡片问题、搜索联想点击 / 回车跳错词、搜索后输入框被清空、首页净化「直播」分类总失败、首次悬停动态 / 收藏 / 历史等浮层仍慢；并要求角标参照美化后的个人空间页）
- 相关：[ADR 0058](./0058-search-page-beautify.md)（搜索页美化）、[ADR 0073](./0073-video-search-space-polish-and-responsiveness.md)（搜索提交 / 头像 / hover 响应）、[ADR 0074](./0074-fav-popover-switch-responsiveness.md)（收藏浮层切换）、[ADR 0031](./0031-page-level-visual-cleanup-boundary.md)（首页净化）
- 影响面：`src/content/home-beautify/{search-proxy,search-css,topbar-data,hover-proxy}.ts`、`topbar/{TopbarApp,useHoverIntent}.tsx/ts`、`controller.ts`、`src/content/site-clean/home-clean.ts`、`src/content/panel/panel.ts` 与对应单测

---

## 一、搜索结果页

### 1. 联想点击 / 回车跳错词（选「极客湾Geekerwan」却跳到「沃玛」）

- **根因**：搜索结果页有两个搜索框 —— 页面搜索框 `.search-input-el`（旁有 `.search-button`，不在 `<form>` 里）与 mini header 的隐藏 `#nav-searchform .nav-search-input`。旧 `submitOriginalSearch()` 只找 `input.closest('form')`；对 `.search-input-el` 得到 `null` 后**全局兜底**点了 `#nav-searchform .nav-search-btn` —— 那个按钮提交的是另一个 input 里残留的上一轮搜索词。
- **修复**：只在输入框所属容器（`form` / `.search-input-wrap` / `.search-input` / `.search-input-container` / 父元素）内找提交按钮或 `form.submit`，找不到返回 `false` 交给调用方兜底跳转，**不再全局点隐藏旧按钮**。

### 2. 搜索后输入内容被自动清空

- **根因**：`readInitialSearch()` 优先读原站 `.search-input-el` 的 `value`，而 B站 跳转后该 input 已被清空；且 `TopbarApp` 的 `data` 变化 effect（header 数据异步补读 `setData`）会把 `searchQuery` 重置为 `''`。
- **修复**：`readInitialSearch()` 优先取 URL `keyword`（其次原站 input）；`TopbarApp` 的 `setData` effect 不再清空 `searchQuery`（预填关键词 / 正在输入的内容均保留）。

### 3. UP 主头像数字资产 / 小闪电角标（参照美化后的空间页）

- **问题**：搜索页旧头像组件 `.bili-avatar` 的认证小闪电被改过，但数字资产角标 `.bili-avatar-nft-icon` 仍是 B站 按 86px 写的 30px 内联 `left/top` → 两个角标互相覆盖，且压在头像内部。
- **修复**（对齐美化后的个人空间页：角标挂在头像右下角**外侧**，只压住圆弧角落）：
  - 两角标统一缩放：64px 头像 → 18px，72px（用户 Tab）→ 20px；
  - `right / bottom: -6px`（72 → -7px）挂到头像框外侧；`.bili-avatar` `overflow: visible` 防裁切；
  - 数字资产角标在有小闪电时左移（`right: 12px` / 72 → `13px`），两者紧邻相接；
  - 只有一个小闪电时仍贴右下外侧（无需特判）。

### 4. UP 主卡片布局（+关注 掉行、简介被裁）

- **根因**：B站 给 `.user-info` 写死 `height: 68px`；`.info-card` / `.user-content` 不撑满（内容宽度由简介文案长度决定），简介短时标题行变窄 → `.i_card_title { flex-wrap: wrap }` 把「+ 关注」挤到第二行，内容超出 68px 被卡片裁切。
- **修复**：`.user-info { height: auto; min-height: 68px; box-sizing: border-box }`；`.info-card` / `.user-content { flex: 1 1 auto }`；`.i_card_title { flex-wrap: nowrap }`；`.user-name { flex: 0 1 auto; min-width: 0 }`；`.user-actions { flex: 0 0 auto }`。

## 二、首页净化「直播」分类总失败

- **根因**：面板的 `applyCleanNow()` 只调 `applyAdClean()` + `applyHomeClean()`（样式），**不补标** `data-pluma-cat`；页面若在 `hideCategories` 为空时加载（观察器默认零标记），用户在面板首次勾选分类时 CSS 规则空转、卡片仍在；面板路径依赖 content-home 的 `onChanged` 补标，任何一环异常就表现为「开关失败」。
- **修复**：
  - `applyHomeClean()` 在有 `hideCategories` 时顺手 `markCategoryCards(doc)`（幂等），让「应用首页净化」自洽；
  - 面板 `applyCleanNow()` 拆成两个独立 `try/catch`，广告清理异常不再连带跳过首页净化。

## 三、首次悬停浮层提速

- **根因**：`HOVER_OPEN_DELAY = 250ms` 后才派发原站 hover；原站隐藏浮层首次要等异步接口（实测 300–800ms）→ 首次悬停体感 0.6–1s。
- **修复**：
  - `HOVER_OPEN_DELAY` 250 → **120ms**；
  - `useHoverIntent.enter()` **进入即预取**（立即 `triggerHover` 派发原站 hover，与 intent delay 并行）；未满 delay 移走只取消展示，请求继续完成并进缓存，下次悬停命中缓存；
  - **空闲预取** `scheduleHoverPrewarm()`：`load` 后 `requestIdleCallback` 依次预取 10 个入口（动态 / 收藏 / 历史 / 消息 / 头像 / 投稿 / 大会员 / 游戏 / 漫画 / 赛事），每入口独立观察隐藏 vpop（**不占用 `pending`**，不影响用户悬停），未就绪 1s 后重试（最多 3 次），后台标签页跳过，顶栏销毁时清理；
  - 配套修复：`topbar-data` 的文本索引与头像候选**排除 `.v-popover` 内链接**（预取 / 悬停后浮层里的同名链接如「动态」→ `space…/dynamic` 曾把入口 href 顶掉）。

## 四、验证

- 单测：`search-proxy.test.ts` +2（容器内提交按钮 / 不退回旧按钮）、`search-css.test.ts`（角标外侧定位与卡片布局断言）、`topbar.test.ts`（预取时序 + `initialSearch` / `setData` 不清空输入）、`hover-proxy.test.ts` +4（预取就绪进缓存 / 取消 / 顺序 / 无 rIC 跳过）、`topbar-data.test.ts` +1（浮层同名链接不顶掉 href）、`home-clean.test.ts` +2（`applyHomeClean` 补标 / 零分类零标记）。
- 真机（bsk，Edge，窗口尺寸未改动）：
  - 搜索页顶栏预填「泠鸢yousa」；联想点「极客湾Geekerwan」/ 直接回车均跳到正确关键词；首页回车只开新标签、当前页不动，新标签搜索框预填关键词；
  - 搜索 UP 主头像角标几何：64px 头像 `[47,217,64,64]`，数字资产 `[81,269,18,18]`、小闪电 `[99,269,18,18]`（挂右下外侧 6px、相接不重叠，与空间页 34/52 定位一致）；未关注 UP 主卡 `+ 关注` 与名字同行、卡片高 87、简介不再被裁；
  - 首页 `load` 后空闲预取 10 个入口全部就绪（动态 46 links / 收藏 23 / 历史 21 / 头像 9 …），首次悬停 200ms 内浮层已出现；顶栏「动态」href 仍为 `t.bilibili.com`；
  - 首页净化 9 个分类（含直播）均生效，直播专题卡 `display:none`；控制台无 Pluma 错误。
- `node scripts/verify.mjs` 21/21 全绿（113.7s）。
