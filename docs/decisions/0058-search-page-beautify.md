# ADR 0058：美化扩展到搜索结果页（复用首页规格 / MIUIX OS4 组件重构 / 面板改名「美化」）

- 日期：2026-12-24
- 状态：**已采纳**（用户 2026-12-24 凌晨要求：按首页美化规格美化搜索结果页、面板「首页美化」改名「美化」、不得小修小补而是复用首页组件/参照组件展示页与 MIUIX OS4 重构；随后逐条反馈 UP 主卡 / 顶栏统一 / 搜索联想 / 封面溢出 / 更多筛选收起 / 头像占位 / 名字裁切）；**2026-12-26 修订**：取消顶栏缩放反向补偿，顶栏改为跟随页面缩放（不同安装 / 访问顺序下的大小不一致不再出现）
- 相关：[ADR 0052](./0052-home-beautify-integration.md)（接入与存储键）、[ADR 0055](./0055-home-beautify-v3.md)（v3 规格）、[ADR 0056](./0056-ui-kit-and-preact-in-page-ui.md)（令牌桥 / Preact）、[ADR 0057](./0057-home-beautify-v3-1-polish.md)（v3.1 打磨）
- 影响面：`src/content/home-beautify/{search-css,controller,search-proxy,selectors,css,topbar-data,topbar-css}.ts`、`src/content/home-beautify/topbar/{index,TopbarApp}.tsx`、
  `entrypoints/content-home.content.ts`、`src/content/panel/preact/BeautifyTab.tsx`、`src/content/panel/panel.ts`、`scripts/check-page-gate.mjs`、
  `poc/probe/reload-extension.mjs`、`tests/unit/content/home-beautify/*`、`tests/unit/content/panel-beautify-tab.test.ts`、`tests/unit/content/panel/preact-beautify-tab.test.tsx`

---

## 一、范围与入口

- **作用页**：`search.bilibili.com/*`（综合 `/all`、视频 `/video`、番剧 `/bangumi`、影视 `/pgc`、直播 `/live`、专栏 `/article`、用户 `/upuser`）。复用 `entrypoints/content-home.content.ts`：`matches` 增 `*://search.bilibili.com/*`（`check-page-gate` 登记改为 `requires` 两域）；`detectPage()` 增 `'search'`，该分支**只做美化**（不跑广告清理 / 首页净化），与首页同一份存储键 / 同一套 `storage.onChanged` 即时生效 / 关闭零残留。
- **面板改名**：`BeautifyTab` 总开关 `首页美化 → 美化`，hint `仅在 B站首页生效 → 在 B站首页与搜索结果页生效`；失败提示同步改为「美化开关 / 美化设置没保存成功」。存储键 `pluma:home-beautify-*` 不变（兼容旧数据）。
- **控制器**：`createHomeBeautifyController({ page?: 'home' | 'search' })`（缺省按 hostname 判断）；锚点搜索页为 `.bili-header` + `.search-layout`；搜索页不挂 resultbar；`initialSearch` 预填当前关键词。

## 二、复用首页规格（不是另起一套）

- **共享构建器**（从 `css.ts` 导出）：`buildRootVars` / `buildGridBreakpointVars` / `buildPageRules`（壁纸 `body::before` + `#app` color-mix + `padding-top:76px`）/ `buildVideoCardRules(selector)` / `buildSkeletonRules` / `buildLiveCardRules`。
- **顶栏**：完整复用 `createTopbar` + `TopbarApp`（logo / 导航 / 分区浮层 / 搜索 / 五入口 / 创作中心 / 投稿 / 头像 / hover 浮层）；搜索页隐藏原 `.bili-header` mini 顶栏，把原搜索框行 `.search-input` 隐藏并把搜索框迁入胶囊顶栏；`readTopbarData` 在搜索页可直接读到真实导航 / 入口 / 头像（缺失项走兜底常量）。
- **视频卡**：搜索页 `.bili-video-card` 复用首页同一套玻璃卡面 / 圆角 / 封面各层圆角 / 固定两行标题（`height:2.7em`）/ 元数据 12px muted；补充搜索页独有：`.bili-video-card__wrap` 是 absolute + `width:100%` → 改 `inset 4px + width/height auto`（否则盖掉卡面 padding / 用户区块封面溢出卡片）；骨架 info 高 69.9 + margin-top 8 对齐真实内容（卡高 221.1 与首页同源）；`.bili-video-card__info` 统一 block + margin-top 8；关键词 `.keyword` 粉色 → 强调色。

## 三、搜索页组件重构（MIUIX OS4）

| 组件 | 做法 |
| --- | --- |
| Tabs（综合 / 视频 / 番剧 / 影视 / 直播 / 专栏 / 用户） | 下划线 tab → 玻璃分段胶囊：`.vui_tabs` 玻璃底 + 圆角 16；tab 高 40、圆角 12；active 软强调色底 + 强调字 + 600；计数 `.vui_tabs--nav-num` 小 pill（active 反色填充）；隐藏下划线滑块；选择器带完整层级 + `padding !important` 压过 B站 搜索页 scoped 规则 |
| 排序 / 筛选（综合排序 / 最多播放… + 更多筛选） | 玻璃 chip（高 34、pill、card-bg + edge）；hover 软强调色；active 填充强调色 + 白字；`margin: 0 !important` 压掉 `.mr_sm/.mt_sm` 工具类；「更多筛选」面板展开态为玻璃卡，**收起态同时排除 `.hide` 与 `.ov_hidden`**（B站 收起只加 `.ov_hidden` + 内联 height:0 → 否则残留 24px 空白长条）；兼容 `.search-condition-row` 与用户页 `.condition-row` |
| 结果流 | `.video-list` flex 5 列 → 与首页同一套全宽自适应网格（`--pluma-home-cols` 2/3/4/5 + gap 16 + `--pluma-home-gutter`）；子项 `.col_*` 去宽度 / padding / margin |
| 分页器 | 白色方按钮 → 玻璃圆角 12 按钮（36 高）；hover 软强调色；active 填充强调色；disabled 0.45 透明 |
| UP 主卡（综合 Tab `.user-list .b-user-video-card`） | `.user-info` 头部玻璃卡（头像 64 圆形带环、名字 16/600、关注按钮强调色 pill、签名 muted）；其下 `.user-video-info` 复用视频卡网格；「查看TA的所有稿件」玻璃 pill；`.user-name` 解除 B站 `height:20px; overflow:hidden` 裁切（改 inline-flex + height auto + line-height 1.35） |
| 用户 Tab（`/upuser` `.b-user-info-card`） | `.media-list` 两列网格 + 每张玻璃卡（头像 72、名字 16/600、签名 muted、统计 + 关注按钮）；等高 `height:100%` |
| 番剧 / 影视（`/bangumi` `/pgc` `.media-card`） | 两列网格玻璃卡（海报 112×3:4 圆角、标题 15/600 两行、标签 soft pill、CV/简介 muted、评分强调色、立即观看强调色 pill、集数 chip + 会员 badge 强调色 `!important` 压过 B站 内联粉色）；footer-btns `height:auto` 修复集数条溢出卡片 |
| 专栏（`/article` `.b-article-card`） | 两列网格玻璃卡（封面 154×116 圆角 + 右文：标题 15/600、信息 / 摘要 / 作者 muted） |
| 直播（`/live`） | 子筛选 chips（全部 / 主播 / 直播间）；主播卡 `.b-user-live-card` 三列玻璃卡（头像 64 + 直播中 pill 居中叠头像底 + 名字 / 描述 / 标签 / 关注按钮）；直播间 `.live-room-cards` 复用首页 `.bili-live-card` 规则 + 自适应网格 + `margin/padding !important` 去 B站 30/32px 间距 |

## 四、顶栏跨页统一 / 头像 / 搜索联想修复

- **跨页统一（2026-12-26 已取消）**：用户 Edge 给 `www.bilibili.com` 设过 110% 站点缩放（`search` 为 100%）→ 同一窗口下顶栏 CSS 尺寸差 10%。原修法：入口读 `devicePixelRatio` 与 `chrome.storage.local` 基准（取见过的最小 dpr，换屏重置）得相对缩放，宿主 `zoom: 1/zoom` 反向补偿；顶栏 compact 阈值 `1319 → 1200`、`.pt-shell` 40px gutter 断点 `1280 → 1200`。因基准按扩展存储历史取值，新老安装与访问顺序会造成顶栏大小不一致，现改为顶栏跟随页面缩放（保留阈值与断点调整）。
- **头像占位**：`readTopbarData` 读头像兼容懒加载 `data-src` 并优先 `.bili-avatar-face`；控制器首读无头像时 5s 有界观察 DOM，拿到后 `topbar.setData` 补上。
- **搜索联想卡住**：搜索页同时存在 mini header 的 `.center-search-container input`（连空的 `nav-search-panel`）与页面搜索框 `.search-input-el`（连 `search-panel-popover`）→ `findOriginalSearchInput` 改为 **优先 `.search-input-el`**，面板优先 `.search-panel.search-panel-popover`；修复「首页搜完进搜索页再改词，联想一直是旧内容」。
- **重载脚本**：`poc/probe/reload-extension.mjs` 默认打开 `https://www.bilibili.com/`（不再打开固定视频页）；校验条件兼容首页（`window.__PLUMA_MAIN__` 或 `#pluma-panel-host`）。

## 五、边界与不变量

- 仍为纯 MV3 / 无新权限、依赖、消息类型（`chrome.storage.local` 基准键 `pluma:beautify-baseline-dpr` 已于 2026-12-26 取消读取，仅存 dpr + 屏宽、不含凭据）；默认关、严格 `=== true`、关闭零残留；页面级令牌仍只在 `tokens.css`；新增 `!important` 仅用于压 B站 搜索页 scoped / 工具类 / 内联样式（tabs padding、chip margin、more button、`.live-tab`、live room 间距、media badge、头像尺寸、`.tag` 描边、`.bili-footer` 背景、rcmd-label / 封面角标 inline 颜色、`.text2/.text3` 工具类、`.bd_radius`、日期弹层 today / active）。
- 首页行为不变（共享构建器仅参数化卡片选择器 / 导出；首页测试 354 测保持绿）。

## 六、验证

- 单测：`tests/unit/content/home-beautify` 15 文件 **374 测**（新增 `search-css.test.ts` 15 测；controller +3；search-proxy +1；topbar-data +1）；面板相关测试更新断言。
- 真机 bsk（登录态 1386 视口）：综合 / 视频 / 番剧 / 影视 / 直播 / 专栏 / 用户 7 页抽查；视频卡高 221.1 / 标题 40.5 / gap 4；用户区块封面不溢出（wrap 240.4 在卡 248.4 内）；更多筛选收起后 `.more-conditions` 高度 0；顶栏首页（110%）与搜索页（100%）logo 包围盒一致（54..71 × 29..44）；首页头像显示真实头像；搜索页顶栏输入「美食」联想更新为美食词条；UP 主名字完整不裁切。
- `node scripts/verify.mjs` 21/21。
- 体积：搜索页组件重构后 `content-home.js` raw **225,448 B** / gzip **57,936 B** → 预算由 raw ≤ 200 KB / gzip ≤ 56 KB 修订为 **raw ≤ 230 KB / gzip ≤ 60 KB**；**视觉审查后** raw **241,162 B** / gzip **59,768 B** → 预算再修订为 **raw ≤ 250 KB / gzip ≤ 62 KB**（见 [ADR 0056](./0056-ui-kit-and-preact-in-page-ui.md) §四）。

## 七、视觉审查（2026-12-24 第二轮，只动搜索页）

用户要求「再对搜索结果页完整视觉审查，确保所有元素 / 控件符合组件展示页或 MIUIX OS4」，并追问「柔光玻璃运用是否到位（不多不少，宁缺毋滥）」；**首页不动**（用户 04:45 明确「首页的就不用了」——`css.ts` 共享构建器零改动，修复全部落在 `search-css.ts`）。

**柔光玻璃口径（宁缺毋滥）**：页面级 `backdrop-filter` 只给**浮层** —— 日期选择弹层、页脚图标 hover 二维码弹层（各 webkit + 标准 2 条；`reduced-transparency` / 不支持 blur 回退块显式 `backdrop-filter: none`）；静态内容表面（视频卡 / tabs 条 / 更多筛选面板 / 页脚 / 媒体卡 / 专栏卡 / 主播卡）只用 0.82 tint + 发丝边 + 柔光（不铺 blur，滚动零重算）；Shadow 内顶栏 / 弹层 / 搜索联想保持真实玻璃。

| # | 审查发现（实测） | 修法 |
| --- | --- | --- |
| 1 | 视频卡 rcmd-label（「1千点赞」「课堂」）B站 inline 写死橙色 + 4px 圆角 | 强调色 soft chip：`--pluma-home-accent-soft` 底 + `--pluma-home-accent-soft-text` 字 + pill + 18 高 + 11/600（inline 只能 `!important`） |
| 2 | 元信息橙色文字（`--icon-text` / `--rcmd-text` #ff661a） | 强调色 12px/500 |
| 3 | 卡内过渡 B站 `all/color .2s linear`（mask / 标题 / owner） | 统一 `--pluma-home-motion-duration` / `--pluma-ease`；tabs 文字、更多筛选箭头、面板高度同理 |
| 4 | 更多筛选面板内按钮没套样式（B站 透明底 + 天蓝 active） | 与顶部 chip 同规格；面板底是 0.82 玻璃 → 面板内 chip 用实色页表面 + `--pluma-line` 发丝线才看得出边界；提示行 meta |
| 5 | 日期输入框白底 + 1px 灰边（B站 4 类选择器压过） | `.search-date-picker__trigger .date-trigger`：34 高 / 12 圆角 / 实色页表面 + 发丝线 / hover·active 软强调 / selected 软强调；「至」分隔符 meta |
| 6 | 日期弹层白底 + 1px 灰边（B站 `.search-date-picker[data-v] .search-date-picker__menu` 3 类） | 选择器带 `.search-date-picker` 前缀 → 真实柔光玻璃（blur + 浮层阴影 + 圆角 16 + 去箭头）；周标题 / 日期格 12 圆角 hover 软强调 / today 强调色描边 / active 填充强调色 |
| 7 | 媒体卡封面角标（大会员 / 会员特价 / 独家）inline 品牌粉 / 天蓝 + 贴边 | 白底深字 pill（`--pluma-home-badge-surface*`，与首页 floor 徽标同套）内缩 8px |
| 8 | 媒体卡 `.tag-primary` 带 1px 天蓝描边；评分 `.score-value` 橙色 #ffa058；`.score-text` #61666d | `border: 0`；评分 / 文案走 `accent-soft-text` / `card-meta` |
| 9 | 集数「会员」角标 B站 `scale(.5)` 缩成 17×9 不可读 + inline 粉 | 取消缩放，11px pill 居中叠在按钮上方（top -10 / 高 16）；`.media-footer` margin-top 14 留位；集数 / 立即观看补 hover |
| 10 | 专栏封面 6px（`.bd_radius` 工具类 `!important`）+ 与正文 26px 双倍间距；标题链接 `.text1` 18px #18191c；摘要 / 作者 `.text3 !important` 灰 | 圆角 `!important` 压回封面圆角 + margin-right 0（gap 14）；标题链接 15/600 标题色；摘要 / 作者 / 信息链接压回 meta |
| 11 | 用户 Tab 名字 `.text1` 18px #18191c、简介 `.text2 !important` #61666d | 名字 16/600 标题色；简介 meta（`!important`） |
| 12 | 直播页：区块标题 24/700；计数 `.text3` 灰；直播间排序按钮（B站 5 类选择器）仍是天蓝 / 灰底；主播卡简介 `.text3` 灰；标签带 1px 灰描边且被 `max-width:45%` 截断；直播卡标题 `<a>` #18191c | 标题 600；计数 meta 13px；排序按钮强选择器 → 玻璃 pill + active 强调色；简介 meta `!important` + 标签独占一行；标签去描边；直播卡标题 `a` 继承标题色 |
| 13 | 页脚：实色灰底 #f6f7f8（`!important`）+ 4 个品牌色圆形图标 + 12px #9499a0 版权字 + 合作机构 logo 图 + 贴边 56px 边距 | 玻璃卡（tint 无 blur）+ gutter 外边距 + 圆角 16；链接 / 版权 meta + hover 强调色；圆形图标改强调色软底 + 强调色图标（hover 反色）；分隔线 / 二维码框走令牌；隐藏 `.footer-icons`；图标 hover 弹层（挂 body `.win`）→ `.v-popover-content:has(> .footer-qrcode-popover)` 柔光玻璃 |

- 新增选择器常量（`selectors.ts`）：`VIDEO_CARD_RCMD_LABEL_SELECTOR`、`SEARCH_FOOTER_SELECTOR`、`SEARCH_DATE_TRIGGER_SELECTOR`、`SEARCH_DATEPICKER_MENU_SELECTOR`、`SEARCH_MEDIA_IMAGE_TAG_SELECTOR`、`SEARCH_MEDIA_FOOTER_BADGE_SELECTOR`、`SEARCH_MEDIA_FOOTER_BTN_SELECTOR`、`SEARCH_ARTICLE_BANNER_SELECTOR`。
- 单测：`search-css.test.ts` 15 → **25 测**（新增 10 组：柔光玻璃口径 / 更多筛选 / 日期弹层 / 媒体卡 / 专栏 / 用户 Tab / 直播 / 页脚 / 搜索页视频卡 / 直播卡标题）；`tests/unit/content/home-beautify` 15 文件 **384 测**；首页 62 测（`css.test.ts`）零改动保持绿。
- 真机 bsk（1386 视口）：7 页复测 + 更多筛选展开 / 日期弹层 / 页脚 hover（链接强调色、图标反色、二维码弹层玻璃）/ 立即观看 hover（`#3482ff`）/ 集数 hover（软强调）/ 首页零改动（rcmd 仍 B站 橙、时长角标不变）。
- 体积：`content-home.js` raw **241,162 B** / gzip **59,768 B** → 预算再修订为 **raw ≤ 250 KB / gzip ≤ 62 KB**（见 ADR 0056 §四）。

## 八、已知限制

- 依赖 B站 搜索页类名（`.bili-video-card` / `.b-user-info-card` / `.media-card` / `.b-article-card` / `.bili-live-card` 等）；改版时对应规则失效但不报错（控制器只在 `.bili-header` / `.search-layout` 缺失时 warn + abort）。
- ~~顶栏缩放补偿以「见过的最小 dpr」为基准；若用户只在缩放 110% 的站点首次打开，首次顶栏保持该缩放，访问 100% 页面后基准更新，下次打开即统一。~~（2026-12-26 起已取消缩放补偿，此限制不再适用）
- 深色主题沿用 `--pluma-*` 深色令牌，未逐页真机截图核对。
