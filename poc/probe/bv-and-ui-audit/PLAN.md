# BV 号显示 + 全面 UI 审视 —— 分步骤实现方案

> 状态：**草案，等用户确认**。代码一行未改。
> 基线：`HEAD = 20f3ede`（2026-11-20 14:29），1.4.0 已发布，本轮 17 个提交未发版。
> 取证日期：2026-11-20。所有行号均已在本轮**亲自 grep/read 核对**（硬约定 27）。

---

## 0. 先请你确认一件事（会影响验收口径）

上一轮我发现：`dist/pluma-1.4.0/`（你 Edge 里可能注册的那个目录）**不含本轮任何修复**。

| 目录 | 时间戳 | 含 `informational` / `无提升（画质相同）` / `日志异常` / `u_` |
| --- | --- | --- |
| `.output/chrome-mv3` | 2026-11-20 14:39 | ✅ 各 1 命中 |
| `dist/pluma-1.4.0/` | 2026-11-19 19:01（zip 同时间） | ❌ 全 0 命中 |

**请你回一句：你 Edge 扩展管理页里「加载解压缩的扩展」指向的是哪个路径？**

- 若指向 `dist/pluma-1.4.0/` → 你这两天在真机上看到的还是旧版，本轮修复**一次都没被你看过**；
- 若指向 `.output/chrome-mv3/` → 一切正常，只是 `dist/` 是个陈旧副本（建议删掉，避免下次再被骗）。

这一条不解决，后面所有「真机验收」都可能白做。所以我把它放在方案之前。

---

## 1. BV 号显示 —— 位置与形态

### 1.1 落点：**「画质」Tab 顶部，胶囊右侧**

不做成独立一行、不放进 sheet-head、不做成悬浮徽章。理由：

- `docs/02-ui-spec.md` §0 铁律「界面是查看器，不是操作台」。BV 号是**当前这块内容的身份**，属于"我正在看什么" —— 与「已接管」胶囊回答的是同一类问题，而不是某个功能的设置。
- §5.2 表格里「画质」Tab 的第一项就是「状态胶囊」。BV 号贴在它旁边，是**同一组的第二个事实**，天然归位。
- `.pane-head` 目前是 `display:flex; align-items:center`（`sidebar.ts:524-527`），胶囊是里面**唯一**的子元素，右侧整条是空的 —— 放这里**零布局改动**，也不占新增纵向高度（面板 `.panel-body` 上限 `min(420px, calc(100vh-120px))`，`sidebar.ts:286`）。
- 内容区只有 **272px**（`sidebar.ts:131` 的 300 − padding 28）。BV 号是 12 字符定长串，用 11px 等宽字体约占 88px，与胶囊并排完全放得下；`flex:1` + `text-align:right` + `ellipsis` 兜底，极端窄屏也不会撑出横向滚动。

> 为什么不放 sheet-head（标题「Pluma」旁）：那一行是**产品身份**，塞页面数据会变成"Pluma · BV1xx…"，读起来像版本号。为什么不做悬浮角标：页内角标已经占了播放器右下角（`right:16px;bottom:96px`），再加一个会和它抢，且角标语义是"我被接管了"。

### 1.2 视觉规格（全部落在 §6.3 的令牌内，不新造值）

```
┌──────────────────────────────┐
│ [已接管]            BV1Lv41147sE │  ← 11px 等宽，muted，右侧对齐
└──────────────────────────────┘
```

| 项 | 值 | 依据 |
| --- | --- | --- |
| 字号 | `--pluma-font-caption`（11px） | §6.3「元数据 11px，**不出现 11px 以下**」 |
| 字体 | `ui-monospace, SFMono-Regular, Menlo, monospace` | 与 `.diag-log-full`（`sidebar.ts:1333`）同一套；BV 号是**标识符**，等宽能一眼分辨 `0/O`、`1/l/I` |
| 字色 | `--pluma-text-muted` | 它是元数据，不是状态。**不用蓝** —— D2「蓝只给当前/可执行」，BV 号不表示"当前在哪" |
| 字重 | 400 | §6.3「只用 400/600」；11px 下 600 会发虚 |
| 圆角 | `--pluma-radius-chip`（6px） | hover 底色用它，与 `.badge-chip`（`sidebar.ts:633`）同一档 |
| 间距 | 与胶囊之间 `gap: 8px`（`.pane-head` 已有 gap 可复用） | §6.3 间距阶 |
| hover | `background: var(--pluma-accent-soft)`，120ms | D2 的"可执行"；与 `.row:hover`（`sidebar.ts:659`）同一底色 |
| active | `transform: scale(0.98)` | §6.3「只动颜色与 transform」 |
| cursor | `pointer` | —— |

**"足够现代"落在哪**：不是加阴影/渐变/发光（§6.4 与 D1 明令禁止），而是
① 等宽字 + 微胶囊 hover 底（点击区可见）
② 点完**就地变形**成「已复制 ✓」再 1.2s 淡回 —— 反馈就在原地，不弹 toast、不跳提示条
③ 无边框、无底色（静止态），只有 hover 才浮出一层 6px 圆角浅蓝

### 1.3 交互：左键单击直接复制

- 单击（`click`）= 复制，**不加二次确认**（用户明确要求"快速直接复制"）。
- 复制实现：`navigator.clipboard.writeText(bv)`，`.catch` 必须有分支。
  - 本机已实测：B站页面上 `hasClipboard:true`、`permissionState:"granted"`、`isSecure:true`（B站全站 https）。
  - 但这**不是**可以省略失败分支的理由 —— 权限可被策略覆盖。
- **反馈必须有三种结局**，不能照抄 `log-viewer.ts:293-294` 那种静默写法（那里成功/失败都没有任何提示，是本轮审计出的缺陷之一，见 §3.4）：

| 结局 | 显示 | 持续 |
| --- | --- | --- |
| 复制成功 | 文本临时替换为 `已复制` + 一个 12px 对勾图标，颜色转 `--pluma-ok` | 1.2s 后回到 BV 原文 |
| 剪贴板 API 不可用 | 显示 `复制失败 · 请手动选中`，颜色转 `--pluma-warning`，并 `select` 该文本 | 2.5s |
| `writeText` 抛错（权限/焦点） | 同上，并在 `title` 里写明原因 | 2.5s |

- 无障碍：`role="button"`、`tabindex="0"`、`aria-label="复制 BV 号 BV1xx…"`，Enter/Space 走同一条路径（`<button>` 原生行为即可，与 `tabs.ts:1095` 注释同一手法）。
- **不做**双击、右键、长按等第二入口（§7 反模式：一个动作只给一条路）。

### 1.4 三类页面 + 无 BV 的五种显示

这是本轮**实测**出来的矩阵（不是推断）。取证脚本见本目录 `EVIDENCE.md`。

| 页面 | URL 有 BV | 可靠来源 | 实测值 | 面板显示 |
| --- | --- | --- | --- | --- |
| UGC `/video/BV…` | ✅ 路径 | `parseVideoPage()`（`video-page.ts:109`） | 可靠 | `BV…` |
| 活动页 `/festival/<key>?bvid=` | ✅ query | `parseFestivalPage()`（全串 `^BV[0-9A-Za-z]+$`） | `BV1ydeX65Edn` 实测可取 | `BV…` |
| PGC `/bangumi/play/ep…` | ❌ 只有 ep/ss | `__playinfo__.result.arc.bvid`（**首屏**）<br>`/ogv/player/playview` 响应 `data.arc.bvid`（**换集**） | 首屏 `BV1Xy4y1v7Mj`；换集后 `BV1Lv41147sE`（与官方 season 接口逐字一致） | `BV…` |
| 播放页但 BV 还没到 | —— | —— | —— | `BV 号读取中…`（muted，**不可点**） |
| 非播放页（首页/直播/搜索） | ❌ | 不存在 | —— | **整块不渲染** |

**"没有 BV 该显示什么"的正式回答**：

1. **非播放页 → 不渲染。** 与 `buildQualityView()` 对非播放页一刀切 `unlock:null`（`panel-data.ts:248-264`）同一条纪律：这一页没有"当前视频"这回事，画一个「无 BV 号」等于让用户去找一个不存在的东西。
2. **播放页 + 数据未到 → 「BV 号读取中…」，不可点、不假装是值。** 不许画 `—`：`—` 会被读成"这个视频没有 BV 号"，而真相是"还没读到"。这是硬约定 22 的三态纪律。
3. **PGC 换集后的一小段窗口 → 沿用上一集的 BV 但打标记？** ❌ **不做**。见 §2，换集是**同步拿到新 BV** 的，不存在需要标记的窗口。
4. **活动页确实没有 playinfo（实测 `hasPlayinfo:false`）→ 走 query，永远有值。** 若 query 与 SSR 都没 bvid（`festivalCurrentBvid()` 返回空串，`main-world.js:1069-1080`）→ 归到第 2 类「读取中」，**不归到「无 BV」**（这一页本应有 BV，拿不到是读失败）。
5. **真的没有 BV 的播放页 → 「这个页面没有 BV 号」**（仅当页面类型确定是播放页、且所有来源都返回"确定没有"而非"不知道"时）。目前实测**不存在**这种页面，但分支要留，且判据必须是**确定的空**而不是 `undefined`。

### 1.5 PGC 换集 —— 本轮最硬的坑，以及解法

#### 实测结论（真机，2026-11-20）

我点了 `ep341218` → `ep341219`，等 6 秒后读：

```
URL / 标题：都已变成第 12 集（ep341219）
__playinfo__.result.arc.bvid = BV1Xy4y1v7Mj   ← 仍是第 11 集的
__playinfo__.result.arc.cid  = 265438208      ← 仍是第 11 集的
window.__PLAYURL_HYDRATE_DATA__.result.arc    = 同上，也是旧的
```

**三个全局变量全都是上一集的。** 这与交接单里 `f29ccc1`（昵称 bug）同源 —— PGC SPA 换集时 `__playinfo__` 根本不重新赋值。

而**换集时页面自己发出的那条 `/ogv/player/playview` 响应里，`data.arc` 是新集的**：

```
//api.bilibili.com/ogv/player/playview?x-bili-locale-json=… → code 0
  arc = { biz_type, aid, cid: 268138564, bvid: "BV1Lv41147sE" }
```

交叉验证（官方 `pgc/view/web/season?ep_id=341219`）：`id=341219, bvid=BV1Lv41147sE, cid=268138564` —— **逐字一致**。

#### 所以：**不要走新增请求，复用已拦截的那条通道**

方案 A（推荐）：**在 `main-world.js` 已有的 `isPgcPlayview` 分支里，把 `arc.bvid` 顺手带出来。**

- 位置：`main-world.js:4857-4874` 的 `if (isPgcPlayview)` 分支。它已经 `resp.text()` → `JSON.parse(t)` 拿到了整份 body，`body.data.arc.bvid` 就在手上，**零额外请求、零额外解析**（现有代码只用了 `arc.cid`，见 `main-world.js:5224`）。
- 传递方式：扩充现有 `pgc-playview-stream` 消息（`main-world.js:5445-5451` / `3483-3491`），加一个 `bvid` 字段。**不新开消息类型** —— ISOLATED 侧对它的处理正好是"先换 pageKey 再 applyPlayback"，语义完全一致，理由与 `main-world.js:3471-3475` 那段注释（"复用比新加消息类型好，新加要多改 messages.ts + check-messages"）相同。
- ISOLATED 侧：`content.ts:1110` 的 `if (d.type === 'pgc-playview-stream')` 分支里，`pageState.setBvid(...)` 与 `setPageKey` 同一轮落地。
- 面板侧：`pageState.view()` 增加 `bvid` 字段（`page-state.ts:381-423`），`PanelModel` 透传（`panel-data.ts:199` 附近）。

方案 B（不推荐）：**新增 `pgc/view/web/season?ep_id=` 请求。**

- 代价：新增一个**网络请求**。按项目纪律要走 ADR（`docs/decisions/`）+ DNR/白名单评审，`scripts/check-*.mjs` 里也有一批"外发请求"断言要跟着改。
- 收益：能在**首屏**就拿到（不用等换集）。但首屏 `__playinfo__.arc.bvid` 本来就是对的（实测 `BV1Xy4y1v7Mj`），**收益为零**。
- 结论：**不做**。方案 A 已经覆盖全部场景。

#### 陈旧态的最后一道防线（必须有）

即使有了方案 A，仍要防"消息没来 / 页面没发 playview"这两种情况。判据**不许**用"URL 变了就等于 BV 变了"（那是猜），而用已存在的事实：

```
换集后 URL 里的 epId 与 上次记下的 epId 不同 → 标记 bvid 为 stale
stale 期间显示「BV 号读取中…」（不可点），而不是继续显示旧 BV
新 BV 到达（pgc-playview-stream 或 ssr-playinfo）→ 清除 stale
```

这正是 `panel-data.ts` / `loading-trace.ts` 里 `reset 双判据（cidChanged && identityChanged）`（硬约定 25）的同一形状：**身份变了就先作废旧值，等新值来，而不是拿旧值顶**。

---

## 2. 五种显示态的数据契约（给实现用）

```ts
/** BV 号的四种状态 —— 与硬约定 22 的三态纪律同构 */
type BvState =
  | { kind: 'ready'; bvid: string; source: 'url' | 'ssr' | 'playview' }
  | { kind: 'loading' }          // 播放页、数据还没到（含换集后的 stale 窗口）
  | { kind: 'absent' }           // 确定没有（当前实测不存在，分支必须留）
  | { kind: 'not-play-page' };   // 非播放页 → 整块不渲染
```

| `kind` | 渲染 | 可点 | 文案 |
| --- | --- | --- | --- |
| `ready` | 等宽 11px muted | ✅ | `BV1Lv41147sE` |
| `loading` | 同字号 muted | ❌（`aria-disabled`） | `BV 号读取中…` |
| `absent` | 同字号 muted | ❌ | `这个页面没有 BV 号` |
| `not-play-page` | **不渲染** | —— | —— |

**不许出现**：`—`、`未知`、`null`、空串、`undefined`。

---

## 3. 全面 UI 审视（逐条附文件与行号）

> 下面每条都可在给定行号处直接核对。没有一条是"感觉"。

### 3.1 入口放错位置 —— 3 条实锤

#### ① 「显示」Tab 装了四类不同语义的东西

`displayTab()`（`tabs.ts:367-620`）当前渲染顺序：

| 组标题 | 内容 | 它回答的问题 | 与"显示"有关吗 |
| --- | --- | --- | --- |
| `页内显示`（:434） | 页内角标 switch | 播放器上**显示什么** | ✅ 是 |
| `首页推荐流`（:494） | 首页推荐流使用取流账号 | 首页用**谁的凭据** | ⚠️ 勉强（§5.2 已论证过，是用户裁决"移到显示 tab"，**不改名**） |
| `播放线路`（:574） | 屏蔽 PCDN 线路 switch | **取流数据**怎么处理 | ❌ 不是"显示" |
| `排查`（:594） | 诊断 ▸ 入口 | 出问题时去哪看 | ❌ 不是"显示" |

- **`屏蔽 PCDN` 明确放错了。** 它作用于 `filterDashOf()` 的取流候选（ADR 0038 / ADR 0039），与画质、线路是同一类事实 —— 而「画质」Tab 里已经有「线路 / 详情 ›」这类线路信息（`tabs.ts:132-133` 的 `loadingQuickRow`）。**建议移到「画质」Tab，紧跟在线路速览之后**，与「自动接管取流」并列。语义理由：画质 Tab 回答"我现在拿到什么流"，屏蔽 PCDN 改的正是这个。
  - ⚠️ 这需要一次用户裁决（改动会动到 §5.2 文档）。**我不擅自改，列为待确认项 C-1。**
- **`诊断` 入口位置存疑。** `panel.ts:591-592` 的注释写着"诊断分区是排查 InPrivate 权限的**唯一入口**"，但它被放在**「显示」**下面 —— 一个排查工具藏在"界面偏好"里，正是 `panel.ts:90-97` 那段注释自己批判过的错误（"塞「诊断」页 → 用户会以为它是排查工具"）。
  - 三个候选：①「关于」Tab（版本/诊断天然一组）②放到 sheet-head 右侧一个图标（全局入口，任何 Tab 都能进）③保持现状。
  - **我推荐 ②**：诊断是**跨页面**的（它回答"扩展整体怎么样"，不是"这一页显示什么"），做成一层面板的全局入口最诚实；且 `PanelLevel` 返回栈已经支持从任何 Tab 压栈（`panel.ts:127-130`）。
  - 列为待确认项 **C-2**。

#### ② 「净化」Tab 的二级入口与一级内容不同源

`cleanTab()` 只渲染 `AD_OPTION_KEYS` 三项（`tabs.ts:252`），而「首页净化 ▸」二级页装的是 `homeHideSwipe` + 9 个分类（`tabs.ts:647`）。

- 这本身**是对的**（`tabs.ts:241-251` 论证过为什么不重复）。
- 但一级页的 hint 只写"已隐藏 N 类 / 9 个分类"（`panel.ts` 侧的 `openSub` 调用点），**用户在一级页看不到"这 3 项是广告类、那 9 项在二级"的分组逻辑** —— 一级与二级之间缺一句"这是什么"。建议把二级入口的 hint 改成能自解释的短语（例如 `11 个首页分类 · 隐藏顶部大图`），让人知道点进去有什么。
- 列为 **C-3**（低风险文案改动）。

#### ③ 没有发现真正的「重复入口」

逐项核对过：

| 疑似重复 | 结论 |
| --- | --- |
| 「自动接管取流」（画质）vs「取流身份胶囊」（账号） | **不重复**：前者是"要不要代理"，后者是"用哪个号"，且胶囊只在"开关开 + 有账号"时渲染（`tabs.ts:1015-1018`） |
| 「页内角标」（显示）vs 角标本身 | 不重复，一个是开关一个是结果 |
| 「首页净化」一级/二级的 `homeHideSwipe` | **已确认不重复**（`tabs.ts:241-251` 按归组过滤） |
| 「检查更新」vs「立即更新」vs「GitHub Releases」 | 三个动作不同（检查/就地更新/跳下载页），且视觉已分层（`tabs.ts:1645/1656/1697`） |
| popup 的「显示悬浮入口」vs 面板任何东西 | 不重复，popup 是**唯一**能把面板叫回来的地方（`main.tsx:16-17`） |

### 3.2 Tab 名称 —— 1 条建议

| Tab | 当前名 | 评估 |
| --- | --- | --- |
| 画质 | `画质` | ✅ 准确（胶囊/线路/解锁卡/总开关都关于"拿到什么流"） |
| 净化 | `净化` | ✅ 准确（广告 + 首页分类，都是"页面内容减法"） |
| 显示 | `显示` | ⚠️ **名不符实**。装的是"页内角标 + 推荐流 + PCDN + 诊断"。若按 C-1/C-2 把后两者移走，它就**真的只剩"显示"**了 —— 这也反证那两项目前放错了 |
| 账号 | `账号` | ✅ 准确（A/B 双卡 + 身份 + 登录退出） |
| 关于 | `关于` | ✅ 准确（更新 + 署名） |

**不建议改 Tab 名**（`PANEL_TABS` / `TAB_LABEL`，`panel.ts:98/108`）。五个两字名在 272px 里每格 52.8px，改成三字会挤（`sidebar.ts:289-294` 已算过）。要解决"显示"的问题，**靠把东西移出去，不靠改名**。

### 3.3 选项 label / hint 文案 —— 4 条

| 位置 | 现状 | 问题 | 建议 |
| --- | --- | --- | --- |
| 页内角标 hint（`tabs.ts:445`） | 「接管生效时，在播放器右下角显示实际分辨率、帧率、音频编码」 | 31 字，两行。前半句是**条件**，后半句是**内容** —— 条件放前面是对的（2026-11-16 修过），但整句可以更短 | 「接管生效时，在播放器右下角显示实际画质」——但会丢"帧率/音频编码"这两个事实。**建议保留**，它已经是"条件+内容"的最短表达 |
| 首页推荐流（`tabs.ts:497`） | 开关**无 hint**（2026-11-12 用户明令删除） | 无凭据时是**灰的且没有原因**（`tabs.ts:488-492` 已声明"用户已明确接受"） | **不动**。这是用户裁决，重提会显得没记住 |
| 屏蔽 PCDN hint（`tabs.ts:578`） | 「把 PCDN 线路换成官方线路」 | 与 ADR 0039 的实情一致（换 authority 不删候选）。✅ 好 | 若 C-1 通过（移到画质 Tab），hint 可保持原样 |
| 「读不到…收起重开面板可重试」 | **三处措辞不一致**：<br>`tabs.ts:468` 角标<br>`tabs.ts:585` PCDN<br>`tabs.ts:1545` 关于 | 同一个动作，三种说法：<br>「收起重开面板可重试」<br>「收起重开面板可重试」（同上但指代"这个开关"）<br>「关掉面板再打开试试（后台可能还没醒来）」 | **统一为一种**，并抽成常量。注意：`tabs.ts:1102`（取流身份）还有第 4 种「收起重开面板会重新读取」，`panel.ts:358/366` 还有第 5、6 种（`NOTICE_*` 常量）。**建议统一成「收起重开面板可重试」，并只保留一份常量** |

> 这一条是**纯文案一致性**，零行为风险，建议**第一批就做**。

### 3.4 视觉改进空间 —— 4 条实锤

#### ① `.ghost` 这个类**根本没有 CSS**

审计脚本输出 3 条、手工逐条回源码复核后确认无一误报（脚本本身的 v1→v3 纠错过程见
`EVIDENCE.md` §D-0：v1 报 7 条含 4 条误报，v2 报 28 条是偏移错位，v3 收敛到 3 条）。

`sidebar.ts` 里 grep `.ghost` **零命中**；但 `tabs.ts` 有 4 处 `el('button','acct-btn ghost', …)`：
`:1243`（重新登录 / 扫码登录取流账号）、`:1267`（取消）、`:1271`（退出取流账号）、`:1656`（检查更新）。

后果：**次要按钮与主按钮视觉完全一样**。`.acct-btn`（`sidebar.ts:961-981`）只有 `transparent` 底 + `0.5px --pluma-border` 边；`.acct-btn.accent`（`:405`）才换成实心蓝。所以：
- 「立即更新」（accent）与「检查更新」（ghost）现在**只靠底色区分**，而「取消」/「退出取流账号」两个 ghost 与任何普通按钮无差别 —— 加上 `.acct-btn.danger`（`:984`，只给"确认退出"），用户看到的是"一排长得差不多的框"。
- **修法**：给 `.ghost` 补一条真实规则（文字色 `--pluma-text-muted`、hover 才出 `--pluma-accent-soft` 底、无边框），让它成为"次要动作"。这是 D2「强调色只给可执行主操作」要求的降级。

#### ② `.acct-health` 也没有 CSS

`tabs.ts:985` 用 `el('span','acct-sub acct-health', healthText)`，但 `.acct-health` 在 `sidebar.ts` 里**零命中**。

后果：凭据健康行（「刚刚校验」/「凭据异常：…」）与到期副标题（「仅取流 · 6 个月后到期」）**视觉完全同级**。而按 `tabs.ts:982` 的表格，`healthy:false` 是**影响可用性**的信息，应该比到期日更醒目。
- **修法**：`.acct-health` 至少让 `healthy:false` 那一档能说话。但注意 —— 现在 DOM 上**没有区分 healthy 与否的类**，只有一个文本。要么在 `tabs.ts:985` 按 `pb.healthy` 加一个修饰类（`acct-health bad`），要么接受"同级"。
- 建议：加 `acct-health` 基础规则（`font-size: caption`，与 `.acct-sub` 一致即可，避免叠两层字号），并在 `healthy === false` 时换 `--pluma-danger`。**这是数据契约的小改，需动 `describeHealth()` 的调用点。**

#### ③ `.diag-log-chunk` 也没有 CSS

`log-viewer.ts:275` 用 `el('span','diag-log-chunk', chunk)`，`sidebar.ts` 零命中。

后果：`messageChunks()`（`log-viewer.ts:84`）把消息**切成多段**是为了排版（每段一个 span），但没有样式 → 多段直接连排，切分**毫无意义**。等于白做了一次字符串切分。
- **修法**：给它 `display: block`（每段一行）或 `word-break` 规则。这是"做了但没生效"的典型，属于必须修。

#### ④ 全项目**没有一条 `prefers-reduced-motion`**

§6.3 明写「`prefers-reduced-motion` 归零」，但 `grep -r prefers-reduced-motion` 在 `src/` 与 `entrypoints/` 的 `*.ts`/`*.css` 里**零命中**（只有 `prefers-reduced-transparency` 在 `sidebar.ts:186`）。

后果：所有 `transition`（Tab 下划线、开关、hover 底、`.switch .knob`）在用户开了"减少动态效果"后**照旧动**。这是 §6.3 的明文要求未落地。
- **修法**：`PANEL_CSS` 末尾加一段 `@media (prefers-reduced-motion: reduce) { * { transition: none !important; animation: none !important } }`（shadow DOM 内生效，不影响宿主页）。

### 3.5 已知但**不建议本轮动**的（记录，避免下次重复审）

| 项 | 为什么不动 |
| --- | --- |
| `acct-divider` | **已从 DOM 删除**。`tabs.ts:1375` 里那串只出现在注释块中（注释原文写着"它从来没有样式"）。审计脚本 v1 曾把它当缺口 —— 已核实是误报 |
| A/B 卡不对称 | 已论证过（`sidebar.ts:803-807` 的表格）：A 平 B 浮是**有意的**语义区分 |
| `.about-divider` 用 `--pluma-border`（15%）而非 `--pluma-line`（10%）（`sidebar.ts:441`） | 它是"功能与署名之间唯一一条线"，需要比发丝清楚一点。属有意选择 |
| popup 文案「画质 / 净化 / 账号」少了"显示/关于"（`main.tsx:83`） | 只是举例，不是清单。但**可以顺手改成「画质 / 净化 / 显示 / 账号」**以对齐现状 —— 列为 **C-4**（一行文案） |

---

## 4. 分步骤实施计划

> 原则：**每一步都能独立回滚、独立验证**；顺序按"零风险 → 高风险"。

### 第 0 步：确认环境（**等你回答 §0 的问题**，不写代码）

### 第 1 步：纯文案一致性（零行为风险）

- [ ] 抽 `RECOVERY_HINT = '收起重开面板可重试'` 常量，统一 `tabs.ts:468 / 585 / 1102 / 1545` 与 `panel.ts:358 / 366`
- [ ] popup 举例文案补「显示」（`main.tsx:83`）
- [ ] 净化二级入口 hint 改成自解释短语（C-3）

**验证**：`pnpm verify --fast`（20 项），人工看三处文案。
**回滚**：单文件 revert。

### 第 2 步：补 3 条空转 CSS + 1 条媒体查询

- [ ] `.ghost`（次要按钮降级）
- [ ] `.acct-health`（+ `healthy === false` 时 `--pluma-danger`）
- [ ] `.diag-log-chunk`（`display:block`）
- [ ] `@media (prefers-reduced-motion: reduce)`

**验证**：`pnpm verify --fast`（20 项）；另跑 `node poc/probe/bv-and-ui-audit/classaudit.mjs`，输出应为 **0 条**（现在报 3 条，修完应当清空）。
**风险**：`.acct-health` 会让账号 B 卡多一行字号变化 → **必须真机看截图**，否则可能重演 `tabs.ts:929-949` 那次"副标题被挤断"。

### 第 3 步：BV 号数据管道（**先做数据，后做 UI**）

> ⚠️ **本节已于 2026-11-20 经架构评审 + `ss` 形态补取证后重写。**
> 初稿（「`page-state` 存三类页面的 bvid + `bvidEpId` + 把 bvid 挂到 `pgc-playview-stream`」）
> 有 3 处会**永久谎报**，已否掉。原始判断见文末 §7「修订记录」。

#### 3-A 取源：按页面类型二分，两处都不许 fallback

| 页面 | BV 从哪来 | 存哪 |
| --- | --- | --- |
| UGC `/video/BV…` | 本次取数时 `parsePlayPage(location.href)` **现派生** | **不存** |
| 活动页 `/festival/?bvid=` | 同上（`parseFestivalPage` 已做 `^BV[0-9A-Za-z]+$` 全串校验） | **不存** |
| PGC `/bangumi/play/ep·ss…` | `ssr-playinfo` 的 `data`（首屏）/ playview 通道（换集） | `page-state.bvid` |

**为什么 UGC/活动页不存**：它们的 BV 在 URL 里，`parsePlayPage()` 是 URL 事实的唯一真相源。
`report()` 一次页面生命周期只跑两次（`content.ts:3665`、`:3687`），SPA 换片后**不重跑** ——
存进 `page-state` 会与 `pageKey` 一起漂，界面把**上一片的 BV 显示成 `ready`**，且无任何东西能标 stale。
现派生则每次取数自动正确。

**禁止**：读 `pageKey` 当 BV（`pageKey` 只在 `report()` 与 playview 两处写，UGC 换片后是旧值）；
复用 `festivalCurrentBvid()`（`main-world.js:1069-1080`，query 分支**无全串校验**，垃圾串原样返回）；
跨类型 fallback（会把"没读到"掩盖成"读到一个错的"）。

#### 3-B stale：判据只写在 `panel-data` 的纯函数里

```
操作数 A：pageView.pageKey 里的 ep      （page-state 认为的当前身份）
操作数 B：本次取数时 parsePlayPage(location.href) 的 epId
A === B  → 允许 ready
A !== B  → 必须 loading（不是 ready，也不是 absent）
```

**不新增 `bvidEpId`**：`pageKey` 已含该信息，多存一份就是第二个真相源。

**`ss` 形态的真实行为**（2026-11-20 补取证，见 `EVIDENCE.md` §A-3-b）：

| 状态 | URL | 有 epId 可比？ | 处置 |
| --- | --- | --- | --- |
| `ss` 首屏（未点选集） | `/ss28747` | ❌ | **`ready`**，依据是"此刻尚未发生换集"，不是"epId 相等" |
| `ss` 首屏点了一集 | `/ep3854818` | ✅ | 正常判 stale |
| `ss` 页 SPA 换集 | `/ep3854819` | ✅ | 与 `/ep` 页同路径 |

→ **不需要为 `ss` 单独做退化分支**。但代码注释必须写明「`ss` 首屏的 `ready` 依据是'尚未换集'」，
否则下一个人会以为那条路径漏判了 stale。

⚠️ **`ss` 首屏的 bvid 不许按 URL 缓存**：实测同一个 `ss28747` 两次打开给出不同的 BV
（`BV17BaA6dERY` → `BV1DxYP62EF3`，因为按续播进度自动选集）。任何"URL → bvid"缓存都是错的。

#### 3-C 消息形态：**独立消息**，不搭 `pgc-playview-stream`

初稿要把 bvid 加进 `pgc-playview-stream`，三条硬理由否掉：

1. **`result` 会被静默剥掉**：那条字段过 `sanitizeForCapability()`，白名单
   `CAPABILITY_KEYS`（`main-world.js:150-208`）里**没有 `arc`、没有 `bvid`** → 字段消失且不报错。
   只能做 `cid` 的平级顶层字段。
2. **8 处以上早退不发消息**（dash 太短 `:5281`、画质不更高 `:5299`、无 dash 无 durl `:5477`…）
   → "能不能拿到 BV"变成取决于"画质能不能升级成功"，两件独立的事被焊在一起。
3. **durl 降级那条成功出口（`:5477-5543`）压根不发这条消息** → 老番/限免集换集后 BV 永远是上一集。
   而那恰恰是"扩展动过手但肉眼看不出来"的场景。

**落地**：在 `main-world.js:4857-4874` 那个已经 `JSON.parse` 完的 `isPgcPlayview` 分支里，
**只要 `body.data.arc.bvid` 有效就无条件发一条新 MAIN→ISOLATED 消息**（如 `pgc-ep-identity`，
载荷 `{type, token, cid, bvid}`），与换流成败 / dash·durl / 8 处早退**全部解耦**。零新增请求。

**新增消息无机械检查兜底**：`check-messages.mjs` 只覆盖 `messages.ts`↔background↔content 的
`page/` 直连字面量，**管不到 MAIN→ISOLATED**（该通道不在 `messages.ts` 里）。忘了加接收分支 =
静默失效 → **必须**用单测钉住（照 `main-world-spa-nickname.test.ts`：真实响应链 → 捕获
`postMessage` → 走一遍 `content.ts` 分支）。

#### 3-D 任务清单

- [ ] `page-state.ts`：加 `private bvid` + `setBvid()` + `view()` 输出 `bvid`（**不加 `bvidEpId`**）
- [ ] `page-state.ts`：`setBvid()` 必须是**独立方法**，不许塞进 `setPageKey()` ——
      后者在 key 未变时直接 return（`:242`），同集重复 playview 会让 bvid 更新不了
- [ ] `content.ts`：`ssr-playinfo` 分支里 `setBvid` 必须落在 `applySsr`（`:965`）之后、
      `gateSsrPlayinfo`（`:1034`）之前 —— gate 在 `handledCid === cid` 或 `alreadyTried` 时 skip，
      放在它之后会让第二/第三次上报拿不到首屏 BV
- [ ] `pgc-cache-inject.ts`：新增 `readBvidFromSsr()`，**紧挨 `readCidFromSsr()`**（`:39-56`），
      复用它的 `{result}` / `{data:{result}}` 双形状容错。不许在 `content.ts` 手写 `.result.arc.bvid`
- [ ] `main-world.js:4857-4874`：`JSON.parse` 后无条件发 `pgc-ep-identity`（bvid 有效才发）
- [ ] `content.ts`：新增该消息的接收分支，做边界校验（`typeof === 'string'` + `/^BV[0-9A-Za-z]+$/`）。
      **主世界→ISOLATED 不验 token**，页面脚本可伪造，而 bvid 会被复制进剪贴板 —— 必须在边界验一次，
      下游信任类型，不许各处再写 `?? ''` 兜底
- [ ] `panel-data.ts`：`PanelModel` 加 `bv: BvState`（四态：`ready` / `loading` / `absent` / `not-play-page`），
      **不加 `source` 字段**（没有 UI 消费，留着就是第二个判据源）
- [ ] `panel-data.ts`：stale 纯函数（见 3-B）
- [ ] `PageTracksView` 加**可选** `bvid?: string`（安全：`fetchPageStateViaPage` 只校验 `pageKey`；
      `buildPageSnapshot` 是显式白名单）。⚠️ **`BvState` 不许进这个类型** —— 它是渲染模型，
      而 `PageTracksView` 是跨 world 的事实契约

#### 3-E 两条禁令（违反会复现历史 bug）

1. **导航监听里不许碰 `pageState`**：`handlePlayPageNavigation()`（`content.ts:2792-2823`）不许调
   `setPageKey()` / `applySsr()`。`setPageKey()` 会清空 `user`（`page-state.ts:247`），而既有两个
   调用点都有配套补报（`report()` 后有 `ssr-playinfo`；playview 后有 `postSsrPlayinfo()` ——
   那就是 `f29ccc1` 的修法）。导航监听没有补报 → 昵称变 null 且永不回填，**原样复现那个 bug**。
2. **写序固定**：`setPageKey(...)` **先**，`setBvid(...)` **后**。反了会出现"新 pageKey + 旧 bvid"
   的瞬时组合，被 `view()` 读到就是一个谎报的 `ready`。

#### 3-F 一处顺带发现的真实缺陷（本步必须面对）

`content-panel.content.ts:261` 的 `const pageKind = detectPageKind();` 在 `main()` 里只算**一次**，
`loadOnce()`（`:715`）闭包捕获它。从 PGC 点相关推荐跳到 UGC（或反之）后，面板仍把当前页
当成原来那类 → BV 块会拿**上一类页面**的判据渲染，可能显示一个完全无关的 BV。

→ 本步必须把"当前页面身份"改成**每次取数重新解析**（`loadOnce()` 内算），
不许复用 `main()` 顶部那个常量。这是 `PanelModel` 契约的真实修正，不只是加字段。

**验证**：单测三组 —— ①`BvState` 四态纯函数（含 `A !== B → loading`）②`setBvid` 的独立性与写序
③`pgc-ep-identity` 全链路（真实响应链 → 捕获 `postMessage` → 走 `content.ts` 分支）。
**此步不改任何界面**，`vitest` + `tsc` 全绿即可。
**风险**：`main-world.js` 是主世界脚本，改错会让页面灰屏（`:4794-4804` 记过一次）。
改动必须**只读不写** `body.data.arc`，绝不 return 新对象。

### 第 4 步：BV 号 UI

- [ ] `tabs.ts` 的 `qualityTab()`：`pane-head` 里胶囊之后加 `bvChip(q.bv, actions.copyBv)`
- [ ] `sidebar.ts` 的 `PANEL_CSS`：`.bv-chip` 五条规则（静止/hover/active/copied/failed）
- [ ] `panel.ts:1806` 的 `qualityTab(...)` 调用点：传 `bv: model.bv` 与 `copyBv`
- [ ] 复制反馈：1.2s / 2.5s 两个定时器 **必须在 `dispose()` 里清**（`panel.ts:193` 已有 dispose 通道，`panel-data.ts:787` 的 `onLoadingChanged` 就是同一处）
- [ ] 无障碍：`role` / `tabindex` / `aria-label` / Enter·Space

**验证**：三类页面各截图一张（UGC / PGC 首屏 / PGC 换集后 / 活动页），并跑复制成功 + 禁用剪贴板两种路径。
**风险**：定时器泄漏（交接单记过 `window` 监听不摘导致 N 次重取）。**必须**在 dispose 里清。

### 第 5 步：入口重排（**需你先裁决 C-1 / C-2**）

只有你确认后才动：

- [ ] C-1：`屏蔽 PCDN` 从「显示」移到「画质」
- [ ] C-2：`诊断` 从「显示」移到 sheet-head 全局图标（或「关于」）
- [ ] 同步改 `docs/02-ui-spec.md` §5.2 的表格（**文档必须跟代码同一提交**，§5.2 那条「⚠️ 本表曾有两处过时」的教训）

**验证**：`verify` 全量 21 项（含结构契约测试，`displayTab` 的参数形状会变）。

### 第 6 步：真机验收 + 发版

- [ ] `pnpm verify`（21 项全量，非 `--fast`）
- [ ] 真机四类页面走一遍，重点：**PGC 换集后 BV 是否立刻变成新集**
- [ ] 截 4 张图（含 BV 复制成功态）
- [ ] 确认 `dist/` 与 `.output/` 的关系（见 §0），只打包一次，**构建时间必须晚于提交时间**（硬约定 26）
- [ ] 写 `HANDOFF.md`：记录「PGC 换集 BV 走 playview 通道」这条新事实

---

## 5. 需要你裁决的 4 件事

| 编号 | 问题 | 我的建议 |
| --- | --- | --- |
| **C-0** | Edge 扩展目录指向 `dist/pluma-1.4.0/` 还是 `.output/chrome-mv3/`？ | —— （必须知道才能验收） |
| **C-1** | 「屏蔽 PCDN 线路」要不要从「显示」移到「画质」？ | **建议移**。它是取流数据处理，不是显示偏好 |
| **C-2** | 「诊断」入口要不要从「显示」移出？移到哪？ | **建议移到 sheet-head 的全局图标**（0 号位置，任何 Tab 都能进） |
| **C-3** | BV 号带不带「点击复制」的手型光标 + hover 底？还是做成"看起来就是可点的胶囊" | **建议 hover 才浮现浅蓝底**（静止态保持等宽文字，不抢胶囊的注意力） |

---

## 6. 本方案**不做**的事（明确边界）

- 不新增任何网络请求（PGC BV 走已拦截的 `playview` 响应）
- 不改 `__playinfo__` / `__INITIAL_STATE__` 的任何行为（只读 `arc.bvid`）
- 不改 popup（除 §5 的 C-4 一行举例文案）
- 不改 Tab 名称、不改 Tab 数量
- 不动 `describeUnlock()` / `describePopup()` 的任何判据
---

## 7. 修订记录（2026-11-20，架构评审 + `ss` 补取证）

本节保留**被否掉的初稿判断**，避免下次有人重新提一遍。

### 7.1 第 3 步初稿的三处错误（已否）

| 初稿 | 为什么错 | 依据 |
| --- | --- | --- |
| `page-state` 存 UGC/活动页的 bvid | `report()` 一生只跑两次（`content.ts:3665`、`:3687`），SPA 换片后不重跑 → 存的值与 `pageKey` 一起漂，界面把**上一片**显示成 `ready`，无人能标 stale | 架构评审 R2 |
| stale 判据写在 `setPageKey()` 里 | `setPageKey()` 换集时**根本不会被调用**（`handlePlayPageNavigation()` `:2792-2823` 只清 loading trace）→ 死代码。它全仓只有 2 个调用点，且 `pgc-playview-stream:1114` 那一轮新 bvid 同时到达，**中间没有 stale 窗口** | 架构评审 Q2 |
| bvid 加进 `pgc-playview-stream` | ① `result` 过 `sanitizeForCapability()` 会被静默剥（白名单无 `arc`/`bvid`）② 8 处早退不发 ③ **durl 降级出口（`:5477-5543`）压根不发** → 老番换集 BV 永远陈旧 | 架构评审 R4/R5/R6 |
| 新增 `bvidEpId` 字段 | `pageKey` 已含该信息；多一份就是第二个真相源 | 架构评审 Q1 |
| `BvState` 带 `source: 'url'│'ssr'│'playview'` | 无 UI 消费；留着会被下一个人拿去解释"为什么不可信" = 第二个判据源 | 架构评审 Q3 |

### 7.2 `ss` 形态（原以为要退化为"不判 stale"，实测后不需要）

架构评审当时要求"`ss` 页显式退化为只信 `page-state`，并在注释里写明已知缺口"，
理由是 URL 里没有 epId、比对没有操作数。**补取证后这条要求可以缩小为一条注释**：

- 实测 `ss28747`：**不会**被 redirect 成 `ep`，首屏 `arc.bvid` 有值且正确（与官方 season 接口逐字一致）
- 但**点选集后 URL 就变成 `ep` 形态** → 真要判 stale 的时刻，操作数必然存在
- 所以只在"`ss` 首屏、尚未点过任何一集"这一种状态下没有操作数 —— 而那时**根本还没发生换集**，
  `ready` 天然成立，不是漏判

⚠️ 顺带确证一条**新**的、初稿与架构评审都不知道的事实：
同一个 `ss` URL 两次打开会给出**不同的 BV**（按续播进度自动选集，`BV17BaA6dERY` → `BV1DxYP62EF3`）。
→ **任何"URL → bvid"缓存都是错的**，必须每次现读 `pageView`。详见 `EVIDENCE.md` §A-3-b ②。

### 7.3 补取证复现了 A-3 的全部结论

`ss` 入口进来的页面，换集后：URL/标题已变、`__playinfo__.arc` 仍是上一集、
`playview` 响应是新集且与官方接口逐字一致（含 `aid`）。
→ A-3 的结论**不是 `/ep` 专有**，而是 PGC 通用。详见 `EVIDENCE.md` §A-3-b ④⑤。
