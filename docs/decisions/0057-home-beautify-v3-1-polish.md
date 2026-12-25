# ADR 0057：首页美化 v3.1 打磨（柔光玻璃修复 / 性能 / 布局 / 搜索联想 / hover 功能对齐 / 右侧栏与默认 dock）

- 日期：2026-12-23
- 状态：**已采纳**（用户 2026-12-23 晚逐条反馈后裁决；在 [ADR 0054](./0054-home-preview-rebuild.md) / [ADR 0055](./0055-home-beautify-v3.md) / [ADR 0056](./0056-ui-kit-and-preact-in-page-ui.md) 基础上**增量修订，不推翻**）
- 相关：[ADR 0053](./0053-panel-floating-control.md)（悬浮控件；默认 dock 从 `{16,132}` 改为 `{32,74}`）
- 影响面：`src/content/home-beautify/{css,topbar-css,hover-proxy,hover-extract,hover-model,resultbar,selectors,topbar-data}.ts`、
  `src/content/home-beautify/topbar/{TopbarApp,Entries,SearchBar,SearchPanel,HoverPopover,hover-renderers,useHoverIntent,index}.tsx`、
  `src/content/home-beautify/search-proxy.ts`（新增）、`src/content/panel/sidebar.ts`、`entrypoints/content-panel.content.ts`、
  `tests/unit/content/home-beautify/*`、`tests/unit/content/panel-float.test.ts`、`tests/unit/content/panel-mount.test.ts`

---

## 一、用户反馈与对应决定

| # | 反馈 | 决定 |
| --- | --- | --- |
| 1 | 顶栏头像突出错位 | 顶栏宽预算收紧：`.pt-link` padding `0 10px → 0 6px`、`.pt-links` gap 2→0、`.pt-actions` gap 4→2、`.pt-search` `flex 1 1 220 / min-width 160`；`@container (max-width:1319px)` 时 nav gap 8、入口宽 40；compact/narrow 搜索 min 160（原 220/180 在 956–1040 会溢出） |
| 2 | 内容区与窗口边界距离太小 | gutter 16 / 24（≥768）/ 32（≥1024）/ 40（≥1280）/ 48（≥1440）/ 64（≥1920）；顶栏 `.pt-shell` 同步 |
| 3 | 上下滑动十分卡 | ① 壁纸从 `body { background-attachment: fixed }`（滚动整页重绘）改为 `body::before` 固定合成层（`position:fixed; inset:0; z-index:-1`）；② 去掉 `.recommended-swipe` 的 `backdrop-filter`（约 500×470 大面积模糊每帧重算），改用 `--pluma-home-card-bg` 半透卡面；③ 顶栏玻璃移 `.pt-nav::before`（见 #5） |
| 4 | 分区弹窗应贴在「分区」按钮旁展开 | `TopbarApp` 按触发按钮 rect 计算 `left`（分区左缘对齐触发按钮；更多 / 账号更多右缘对齐；clamp 在 nav 内 8px），`CategoryPopover` / `NavMorePopover` / `AccountMorePopover` 接 `left` prop |
| 5 | 弹窗必须柔光玻璃（现在只是半透明） | **根因**：`.pt-nav` 自身 `backdrop-filter` 形成 backdrop root，子级 `.pt-popover` / `.pt-hoverpop` 只能采样 nav 内部 → 看不到页面。**修法**：把 nav 玻璃（背景 / blur / 边 / 影）移到 `.pt-nav::before`，nav 自身不再有 `backdrop-filter` → 弹层可正常模糊页面 |
| 6 | 弹窗功能要与未美化前一致 | 见 §二 |
| 7 | 右下角只留稍后再看 / 刷新 / 顶部，重设计为 MIUIX + 柔光玻璃；图标居中、不要文字（刷新 / 稍后再看）；显隐过渡自然 | 隐藏 `.fixed-card` / `.storage-box`；保留 3 个 40×40 圆角 16 按钮（`--pluma-home-card-bg` + `--pluma-home-glass-filter` + 边/影）；内部容器用强特异性 `:is(.palette-button-outer .palette-button-inner, body)` 清掉 B站 白底/蓝底；图标统一 18×18 居中；稍后再看 / 刷新不显示文字，顶部保留 9px「顶部」；`.hidden` 用 opacity / translateY(6px) / scale(.96) + visibility 延迟 150ms 过渡；`left:auto !important; right:16px; transform:none` 防 inline left 溢出 |
| 8 | 搜索框去掉「×」 | `SearchBar` 删清除按钮、`type="text"`、删 `handleSearchClear` 与 `.pt-search__clear` CSS |
| 9 | 创作中心下划线 | `.pt-create { text-decoration: none }`（`<a>` 用 kit `.mx-btn` 类，kit 只给 `<button>` 用没写） |
| 10 | 输入时要有搜索联想框（MIUIX） | 新增 `search-proxy.ts`：把输入同步到隐藏原站 `input`（native setter + `input`/`focus`）→ **B站 自己**请求联想并渲染 `.search-panel` → 读结构化数据 → Shadow 内 `SearchPanel.tsx` 自绘玻璃下拉（联想高亮前缀 / 历史 chips + 清空 / 单删 / 热搜序号）；↑↓/Enter/Esc/外点；空 query 等历史+热搜（最多再等 400ms 补热搜） |
| 11 | 收藏弹窗排版杂乱、要能滚动看更多 | 收藏改**双栏**：左收藏夹栏 152px（可滚动）+ 右视频列（96×54 封面 + 时长角标 + 两行标题 + 作者，可滚动，max-height 360）+ 底部「全部收藏夹」；弹层 `max-height: min(560px, 72vh)`、`overscroll-behavior: contain`；提取上限 收藏 24 / 历史 20 / 动态 12；历史 / 动态封面统一 80×45 |
| 12 | 收藏夹点击跳错（点稍后再看后再点别的文件夹内容不符） | **实测**：B站 切换时先改高亮与 `data-mod`、再改 href（`watchlater?oid=undefined&bvid=旧BV`），标题/封面最后到（约 400ms）。修法：`contentSignature` 改用**标题**序列；`actionSettled` 增加目标 `data-mod` 校验（view_later / default_collection / custom_collection）+ 连续两次签名一致 + 空列表稳定 400ms；超时上限 2500ms |
| 13 | 顶栏「收藏」点击没跳到个人空间收藏 tab | 首读 `readTopbarData` 时用户 uid 可能未回填（href 还是根地址）→ 新增 `readLiveEntryHref` / `readLiveAvatarHref`，`Entries` 点击时读隐藏原站锚点实时 href，与渲染值不同则 `preventDefault` + `navigate(live)` |
| 14 | 弹窗 / 面板滚动条难看、不在同一图层 | 统一 Showcase base.css 配方：透明轨道 + 8px 圆角 thumb（`--mui-color-outline`，hover `--mui-color-text-tertiary`）+ `scrollbar-width: thin; scrollbar-color`；覆盖 `.pt-popover` / `.pt-hoverpop` / `.pt-search-panel` / `.pt-hp-favfolders` / `.pt-hp-favvideos` / `.panel-content` |
| 15 | 去掉「换一换」按钮，Pluma 默认位置移到它那里 | `resultbar.ts` 只留计数（删 shuffle 按钮 / `onShuffle` / `.roll-btn` 转发；`.roll-btn` / `.feed-roll-btn` 仍隐藏）；`DEFAULT_FLOAT_POS` `{16,132}` → `{32,74}`（实测原按钮 rect `[1125,76,83,32]`，内容右缘 = cw−32，计数条 top 76 → 36px 胶囊 top 74 中心对齐）；`content-panel` 读位置时把旧默认 `{16,132}` 视为未自定义 → 迁移到新默认，其它自定义坐标保留 |
| 16 | 两行标题下隐约露出第三行字顶 | 实测 B站 标题盒高 44px（2×20.25=40.5 + 3.5 多余）→ 视频卡 / floor 卡标题加 `height: auto; max-height: 2.7em`（实测 40.48px，clientH 40） |

## 二、hover 浮层功能对齐原站

| 入口 | 新增能力 |
| --- | --- |
| 历史 | tabs（视频 / 直播 / 专栏）可点击切换（`{type:'historyTab', index}`）；真实类名提取封面 / 时长 / 标题 / 作者 / 时间 / 进度 / 日期分组；activeTab |
| 收藏 | 左栏文件夹可点击切换（`{type:'favFolder', index}`，排除「全部收藏夹」）；右列封面 + 时长角标 + 两行标题 + 作者；全部收藏夹链接；上限 24 |
| 赛事 | `groups` 两组：热门赛事（序号 + 标题 + 看回放）+ 精彩预告（时间 + 标题 + 订阅按钮 `{type:'matchSubscribe', index}`） |
| 动态 | header（正在直播 / 查看更多）+ 直播 UP 条（`.living-up-list .up-item`）+ 历史动态 tip + 右侧封面；上限 12 |
| 头像 | 硬币 / B币 / 关注 / 粉丝 / 动态统计（真实类名）+ 链接（个人中心 / 投稿管理）+ 原站动作（推荐服务 / 主题切换 / 退出登录，`{type:'avatarAction', index}`；退出登录 danger 色） |
| 大会员 | `.renew-btn` 已含 `.btn-corner` 时不重复拼「限时特惠」 |
| 游戏 | 小图标入口标题取兄弟 `.game-left-panel-item-title`（原取 a 内文本为空） |
| 漫画 | 人气榜序号 `index` |

动作代理：`triggerHoverAction(doc, key, action)` 向隐藏 `.v-popover` 对应节点派发 click（复用 B站 自己的请求与逻辑，不新增接口）；`useHoverIntent.runAction` 等动作完成后重新提取并刷新模型（浮层保持打开）。

## 三、边界与不变量

- 仍为纯 MV3 / 仅 home 分支 / 默认关 fail-closed / 无新权限、依赖、消息类型、content script。
- 页面级 `!important` 白名单增补：`left: auto !important`（右侧栏取消 B站 inline left）；其余仍是隐藏原顶栏 / `.feed-roll-btn` / 右侧栏广告与反馈块、motion 0s、`.roll-btn` opacity/pointer-events。
- 页面级 `backdrop-filter` 仅右侧 3 个按钮（`--pluma-home-glass-filter`）；Shadow 内顶栏 / 弹层 / 搜索面板用 `--mui-mat-glass-filter-*`；`prefers-reduced-transparency` / `@supports not` 回退实色（右侧栏按钮同样回退）。
- 顶栏滚动期间**保持柔光玻璃**（用户裁决；不做滚动降级）。
- 体积：`content-home.js` raw 191,082 B / gzip 53,669 B；`content-panel.js` raw 265,128 B / gzip 89,117 B（v3.1 新增搜索联想 / 动作代理 / 收藏双栏 → 预算修订 **raw ≤ 200 KB / gzip ≤ 56 KB**，见 [ADR 0056](./0056-ui-kit-and-preact-in-page-ui.md) §四）。

## 四、验证

- `node scripts/verify.mjs` 21/21；`tests/unit/content/home-beautify` 14 文件 352 测；面板相关 51 文件 917 测。
- 反向验证（改坏→红→恢复→绿）：`=== true`→truthy、删 cardRadius clamp、删 revoke、删 scopeTokensCss、删 ESC、slider 写时机、频道 selector、锚点、motion `!important`、endDrag、fav data-mod 校验、标题签名、hover 静默、搜索 wait 等。
- 真机 bsk（登录态 1254×1052 浅色）：分区浮层锚定按钮旁 + 玻璃模糊；搜索默认面板（历史 + 热搜）与输入联想（高亮前缀）；动态浮层 header / 直播条 / 封面；收藏双栏 + 歌→稍后再看→歌 内容一致；收藏入口跳 `space.bilibili.com/411257962/favlist`；右侧三按钮 40×40、`blur(20px) saturate(1.8)`、图标居中、无文字；顶栏滚动保持玻璃；两行标题高 40.48px 无第三行露边；resultbar 仅计数、胶囊位于原换一换位置（right 32 / top 74）。 <!-- secrets-ok: public snapshot fixture in ADR, not a credential -->

## 五、已知限制

- 搜索联想依赖 B站 隐藏 `.search-panel` 的 DOM 结构（改版则降级为无下拉，不报错）。
- 收藏切换依赖 `data-mod` 归属校验（若 B站 改名会退化为只等标题签名变化）。
- 面板其余 5 Tab 迁 Preact 仍按 [ADR 0056](./0056-ui-kit-and-preact-in-page-ui.md) 分期。

## 六、v3.1 修 2–4（2026-12-24 用户反馈）：卡片尺寸统一 / UP 位置固定 / 直播卡补齐

真机实测（bsk，登录态 1254 视口，4 列 × 282px；证据 `.tmp/home-beautify-v5/*.out.json`）：

| # | 反馈 | 根因（实测） | 修法 |
| --- | --- | --- | --- |
| 17 | 直播 / 番剧 / 国创卡与视频卡大小不一致 | 标题是 `height:auto; max-height:2.7em` → **单行标题只占 20.24px**：视频卡 235.1 vs 239.6（info 撞 B站 `min-height:65`），floor 卡 219.7 vs 239.6（−19.9） | 视频卡 / floor 卡 / 直播卡标题统一 **`height: 2.7em`**（2×1.35em 固定两行）：单行也占满两行 → 视频卡 239.6、floor 卡 240（+0.4）、标题不露第三行 |
| 18 | 单行标题时 UP 主 / 日期上移 | 同 17（标题盒矮 → `__info--bottom`（margin-top 4）跟着上移） | 同 17；实测视频卡 26/26 标题 40.5、卡高 239.6、title→bottom 间距 4 恒定；floor 副文与视频卡 owner 行 y 完全一致（332.6） |
| 19 | 部分直播卡**完全没套样式**（「年货节…」「复健…」） | 推荐流 `goto === live` 是**第二种直播卡** `.bili-live-card`（B站 bundle `BiliLiveCard`）——之前一条规则都没有；`__wrap` 绝对定位、高度靠常驻 `.bili-live-card__skeleton`（`visibility:hidden`）撑；`__info` 写死 42px、标题 44px/行高 22 | 新增 `buildLiveCardRules()`：卡面 / 圆角 / padding 4 / 边 + glow / 过渡；骨架 info 高 69.5（→ 卡高 239.6 = 视频卡）；wrap 改贴内容盒（top/left 4、width `calc(100% - 8px)`）；封面 / stats 圆角；info `2px 6px 6px` + `height:auto`；标题 15/1.35/500 固定两行；UP 名 `display:flex` 12px/1.45 muted（作者名 line-height 1.45） |
| 20 | 「直播中」粉色 pill 与标题同行挤压 | floor 卡 `.living`（gif + 文字）是标题里的 `inline-flex`；`.bili-live-card__info--living` 同理 | 都改**绝对定位叠在封面右上**（20 高 pill：`--pluma-home-badge-bg` / `--pluma-home-badge-text` / `--pluma-radius-pill`）：floor 用 `top:12px; right:12px`（含块 `.floor-card.single-card`，卡面 padding 4 → 封面内缩 8）、z-index 4；live 卡用 `container-type: inline-size` + `top: calc(-0.5625 * 100cqw - var(--info-margin-top, 8px) + 6px)`（含块 `__info--text`，反推封面高 = 56.25% × 卡内容宽；用 B站 `--info-margin-top` 抵消 1367–1700 → 10 / ≥2200 → 12 的媒体查询，避免宽视口漂移 2~4px）+ `right: 2px`，220 / 282 两档实测均 8/8 内缩 |
| 21 | floor 徽标（直播 / 番剧 / 国创…）看不见 | 实测封面 `<picture class="v-img cover">` 是 `position:absolute; z-index:3`，badge 的 `z-index:2` 被整块盖住（`elementsFromPoint` 返回 IMG） | badge `z-index: 2 → 4`；实测 `elementsFromPoint` 命中 badge |
| 22 | 视频封面圆角没处理好（封面看起来近乎直角，与 18px 卡片不匹配） | 实测 B站 封面 `<picture class="v-img bili-video-card__cover">` 是 `position:absolute`（包含块在外层 `__image`，而 `__image--wrap` 是 static）→ wrap 的 `border-radius` + `overflow:hidden` **裁不到**封面图；且 B站 给 `__image` / `__cover` 写死 `border-radius:6px`（`__cover` 自带 overflow:hidden）；`.recommended-swipe-body` 也写死 6px | wrap 加 `position: relative`；`__image` / `__cover` / `__cover img` 直接覆盖为 `--pluma-home-cover-radius`（`__cover` 保留 overflow:hidden）；`__mask` 同圆角 + overflow hidden（stats 渐变不露直角）；`.recommended-swipe-body` 改 `--pluma-home-card-radius`（与轮播外框一致）。实测 computed：wrap/cover/img/mask 全 14px、swipe-body 18px |
| 23 | 直播卡片左上角「直播」标识底色改白（不是改图标颜色） | floor `.badge` 之前被我们改成 `--pluma-home-accent-fill-text` 蓝底白字（B站 原版即白底）；徽标内 `<svg class="icon-title">` 自带 fill（`#23ADE5` 等） | badge 改白底 `--pluma-home-badge-surface`（#fff）+ 深字 `--pluma-home-badge-surface-fg`（#0b0d11，对比 18:1）；不覆盖任何 svg fill；删除不再使用的 `--pluma-home-badge-fg`。实测 badge bg `rgb(255,255,255)`、color `rgb(11,13,17)`、svg path fill 仍 `rgb(35,173,229)` |
| 24 | （QA P2）live 卡「直播中」pill 在宽视口漂移 2–4px | 公式写死 info margin-top=8，但 B站 媒体查询在 1367–1700.9 → 10、≥2200 → 12 | 同 #20：改用 `var(--info-margin-top, 8px)` 动态抵消 |

- 选择器新增（`selectors.ts`）：`LIVE_CARD_SELECTOR` / `LIVE_CARD_WRAP_SELECTOR` / `LIVE_CARD_COVER_SELECTOR` / `LIVE_CARD_STATS_SELECTOR` / `LIVE_CARD_INFO_SELECTOR` / `LIVE_CARD_TITLE_SELECTOR` / `LIVE_CARD_UNAME_SELECTOR` / `LIVE_CARD_LIVING_SELECTOR` / `LIVE_CARD_SKELETON_COVER_SELECTOR` / `LIVE_CARD_SKELETON_INFO_SELECTOR`、`FLOOR_CARD_LIVING_SELECTOR`、`VIDEO_CARD_MASK_SELECTOR`。直播卡 hover / motion 选择器同步加入 `buildHoverRules` / `motionSensitiveSelectors`；无新增 `!important`。
- 单测：`css.test.ts` 62 测（floor `.living` pill、`.bili-live-card` 全量规则、封面各层圆角、轮播 body 圆角、白底徽标与对比度）；`tests/unit/content/home-beautify` 14 文件 354 测；`node scripts/verify.mjs` 21/21。
- 体积：`content-home.js` raw 194,477 B / gzip 54,151 B（仍 ≤ 200 KB / 56 KB 预算）。
- 真机（bsk 1254，重建 + 重启浏览器后）：视频卡 26/26 标题 40.5 / 卡高 239.6 / title→bottom 4；floor 直播卡 282×240、标题 40.5、副文 y 与视频卡 owner 同基线（332.6）；徽标 + 「直播中」pill 均在封面内缩 8 且在最上层；封面圆角各层 14px、轮播 body 18px、徽标白底深字（图标 fill 保持 `#23ADE5`）；`.bili-live-card` 按 B站 bundle 模板造临时节点实测：卡 282×239.6、封面 274×154.1、标题 40.5、UP 行 y 与视频卡 owner 同（212.6 rel）、pill 内缩 8/8（220 宽卡同样 8/8），测完已移除；截图 `.tmp/home-beautify-v5/after-top.png` / `synth-livecard.png`、`.tmp/verify-crop.png`。
- 已知限制：登录态首页的直播 / 番剧 / 国创卡是 floor 卡（`.floor-single-card`）；`.bili-live-card` 只在推荐流返回 `goto=live` 时出现（本次会话未抽到真卡 → 用 bundle 的模板结构造临时节点验证）；未登录时的 `.bili-login-card` 不在本次范围。
