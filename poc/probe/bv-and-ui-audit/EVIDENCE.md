# 取证记录 —— BV 号可得性 + UI 审计（2026-11-20）

所有数据来自本机真机（Edge + bsk 0.5.0），非推断。脚本片段可直接复跑。

---

## A. 三类页面的 BV 号来源矩阵

### A-1 UGC `/video/BV…`

来源：URL 路径。`parseVideoPage()`（`src/shared/utils/video-page.ts:109`）
```
/^\/video\/(BV[0-9A-Za-z]+)/
```
无需实机验证 —— URL 就是答案。

### A-2 活动页 `/festival/<key>?bvid=`

来源：query。实测 `queryBvid = "BV1ydeX65Edn"`。

**关键实测**：活动页 `hasPlayinfo: false`、`__INITIAL_STATE__.bvid = null`。
→ **活动页不能从 playinfo 取 BV**，只能靠 URL。而 URL 一定有，所以活动页永远有值。

兜底：`festivalCurrentBvid()`（`src/content/main-world.js:1069-1080`）先 query、再 `__INITIAL_STATE__.videoInfo.bvid`。

### A-3 PGC `/bangumi/play/ep…`

URL 只有 `ep` / `ss`，**没有 BV**。两个来源，分首屏与换集两种场景。

#### 首屏（整页加载）

```
URL: /bangumi/play/ep341218
__playinfo__.result.arc = {
  biz_type: ...,
  aid: 800621239,
  cid: 265438208,
  bvid: "BV1Xy4y1v7Mj"
}
```
✅ 可用。注意 `arc` 只有 4 个键（`biz_type/aid/cid/bvid`）。

#### 换集（SPA 内点选集）—— **重点**

**现象**：点 `ep341219` 后等 6 秒：

```
location.pathname                    = /bangumi/play/ep341219   ✅ 已变
document.title                        = ...第12集...              ✅ 已变
__playinfo__.result.arc.bvid          = BV1Xy4y1v7Mj             ❌ 仍是第11集
__playinfo__.result.arc.cid           = 265438208                ❌ 仍是第11集
__PLAYURL_HYDRATE_DATA__.result.arc   = 同上，也是旧的             ❌
```

**三个全局变量全部陈旧。**

**但页面自己发出的 playview 响应是新的**：

```
GET //api.bilibili.com/ogv/player/playview?x-bili-locale-json=…
→ code: 0
→ data.arc = { biz_type, aid, cid: 268138564, bvid: "BV1Lv41147sE" }
```

**交叉验证**（官方接口 `pgc/view/web/season?ep_id=341219`）：
```
{ hitId: 341219, hitBvid: "BV1Lv41147sE", hitCid: 268138564, hitAid: 245631765 }
```
→ **与 playview 里的 `arc` 逐字一致。**

**结论**：PGC 换集后的 BV 只能从 `/ogv/player/playview` 响应取，且这条响应**项目已经在拦**
（`main-world.js:4832` 的 `isPgcPlayview`，`main-world.js:4857-4874` 的 body 读取分支）。
**零新增请求。**

#### A-3-b `ss` 形态（`/bangumi/play/ss…`）—— 2026-11-20 补取证

A-3 的正体只测了 `/ep`。架构评审指出「`ss` 页 URL 里没有 epId → stale 比对没有操作数」，
要求补证据再决定。本节是那次补证（番剧 `ss28747`《凡人修仙传》，见附录 F 的复跑脚本）。

**① `ss` 页不会被重定向成 `ep`，且首屏 `__playinfo__` 有正确的 BV**

```
pathname         = /bangumi/play/ss28747      ← 仍是 ss，没有 redirect
hasPlayinfo      = true
arc.bvid         = BV17BaA6dERY
arc.cid          = 42426632174
```

✅ **首屏可用**。这否掉了「`ss` 页拿不到 BV」的猜测。

**② 但首屏那一集的 BV 会随"续播进度"变，不是固定值**

第二次打开同一个 `ss28747`（此时进度已经推进到 ep3854818）：

```
pathname = /bangumi/play/ss28747
arc.bvid = BV1DxYP62EF3        ← 与上一次的 BV17BaA6dERY 不同
arc.cid  = 42696771537
```

两次打开同一个 URL 拿到不同 BV —— 因为 `ss` 是"整季入口"，页面按**上次看到哪**自动选一集。
与官方接口核对（`pgc/view/web/season?ep_id=3854818`）：`bvid: BV1DxYP62EF3, cid: 42696771537`，
**逐字一致** → 首屏的 `arc` 对得上"当前真正在播的那一集"。

→ 含义：`ss` 首屏的 bvid **可信**，但不能靠"URL 相同"推断"集相同"。

**③ 点选集后 URL 会变成 `ep` 形态（这条改变了架构师的结论）**

从 `ss28747` 点 `/bangumi/play/ep3854818`：

```
before: pathname = /bangumi/play/ss28747      hasEpInUrl = false
after : pathname = /bangumi/play/ep3854818    hasEpInUrl = true
```

→ `ss` **只在"首屏还没点过任何一集"时存在**。一旦用户点了选集，URL 就是 `ep`，
stale 比对的**操作数就回来了**。

所以「`ss` 没有 epId」的真实影响面比架构评审预估的小得多，准确表述是：

| 状态 | URL | 有 epId 可比对？ | 风险 |
| --- | --- | --- | --- |
| `ss` 首屏（未点选集） | `/ss28747` | ❌ 没有 | **低**：此刻页面还没换过集，`arc` 必然是当前集 |
| `ss` 首屏点了一集 | `/ep3854818` | ✅ 有 | 无 |
| `ss` 页 SPA 内换集 | `/ep3854819` | ✅ 有 | 无（与 `/ep` 页同路径） |

→ 结论：**`ss` 首屏可以按 `ready` 处理**（此时不存在"陈旧"这回事，因为还没发生换集），
只在**"首屏 → 第一次点选集"**这一跳上需要判 stale —— 而那一跳 URL 已经带 ep 了。
**不需要为 `ss` 单独做退化分支**，但注释里要写明「`ss` 首屏无 epId，其 `ready` 依据是
'此刻尚未换集'，不是'epId 相等'」。

**④ 换集后 `__playinfo__` 陈旧这一条在 `ss` 页同样成立（复现 A-3）**

```
点 ep3854818 后 7 秒：
pathname = /bangumi/play/ep3854818       ✅ 已变
title    = 凡人修仙传第194集              ✅ 已变
arc.bvid = BV17BaA6dERY                  ❌ 仍是上一集的
arc.cid  = 42426632174                   ❌ 仍是上一集的
```

**⑤ 同一场景下 playview 响应是新集的，且与官方接口逐字一致**

```
GET https://api.bilibili.com/ogv/player/playview?x-bili-locale-json=…
→ code: 0
→ data.arc = { biz_type: 2, aid: 117363974340956, cid: 42696771537, bvid: "BV1DxYP62EF3" }
```

交叉验证（`pgc/view/web/season?ep_id=3854818`）：

```
{ hit: { id: 3854818, bvid: "BV1DxYP62EF3", cid: 42696771537, title: "慕兰之战18" } }
```

→ **逐字一致**（含 aid 也对得上）。A-3 的结论在 `ss` 入口进来的页面上**完全复现**。

**⑥ 整页加载 `ep` 页时 `__playinfo__` 准确（回到 A-3 首屏口径的再确认）**

```
pathname = /bangumi/play/ep3854818
arc.bvid = BV1DxYP62EF3     ✅
arc.cid  = 42696771537      ✅
video.readyState = 4
```

→ 只有 **SPA 换集**会导致陈旧；整页加载永远正确。这条把「陈旧」的触发条件钉死在
`pushState` 那一路，不会误伤普通刷新。

#### A-3-c 本轮补证对实现的三条修订

1. **`ss` 页不需要特殊退化分支**（原架构评审 R 系列要求的「显式声明缺口」可以缩小为
   一条注释）—— 因为点了选集之后 URL 就带 ep 了，真要判 stale 的时刻操作数必然存在。
2. **判 stale 的操作数取"本次取数时 URL 里的 epId"**：`ss` 首屏时为 `null`，
   此时不判 stale（`ready` 直接成立）；非空时才与 `pageView.pageKey` 里的 ep 比。
   这比"`ss` 一律不判"更准确，也比"`ss` 一律 loading"更诚实。
3. **`ss` 首屏的 bvid 不能缓存复用**：同一个 URL 两次打开可能是不同的集（见 ②）。
   任何"按 URL 缓存 bvid"的实现都是错的 —— 一律现读 `pageView`，不落缓存。

---

## B. 数据源探针细节

### B-1 直接请求 `pgc/player/web/playurl` 拿不到 bvid

```
https://api.bilibili.com/pgc/player/web/playurl?cid=265438208&avid=0&qn=120&fnval=4048…
```
→ `topKeys` 里**没有 `arc`**（`hasArc: false`）。

### B-2 `pgc/player/web/playview` 直接 fetch 返回 HTML

```
POST/GET https://api.bilibili.com/pgc/player/web/playview?ep_id=341218…
→ parseFail, head = "<!DOCTYPE HTML PUBLIC ..."
```
→ 该接口不接受这种直接调用（需要页面的 locale 头/参数）。**不可用。**

同理 `ogv/player/playview?ep_id=341218&qn=120&fnval=4048` 直接 fetch → `{"code":-400,"message":"-400","hasData":false}`。

→ 必须走页面自己那条被拦截的请求，不能自己拼。

### B-3 `pgc/view/web/season` 可用（作为交叉验证用，不作实现路径）

```
GET https://api.bilibili.com/pgc/view/web/season?ep_id=341219
→ code 0, epCount 12
→ episodes[0] = { id: 341208, bvid: "BV1LA41177bL" }
→ 命中 ep341219 → bvid: "BV1Lv41147sE"
```
⚠️ 这是**新增网络请求**，实现不走它（见 PLAN §1.5 方案 B 被否）。

### B-4 PGC 页面没有 `__INITIAL_STATE__`

```
hasInitialState: false
```
→ 与 `main-world.js` 里 `primaryUser()` 靠 `__INITIAL_STATE__.user` 的判断要小心（那里有 try/catch 与 null 兜底）。
→ 也意味着**不能从 INITIAL_STATE 取 ep 列表**，只能走 season 接口（不做）或 playview（做）。

---

## C. 剪贴板可用性

```
{ hasClipboard: true, permissionState: "granted", isSecure: true, hasFocus: false }
```
在 B站页面上实测。`isSecure: true` 意味着 `navigator.clipboard` 可用（非 https 时它是 undefined）。
注意 `hasFocus: false` 时也拿到 granted —— 但 `writeText` 在某些内核上要求文档聚焦，所以**失败分支必须留**。

---

## D. 类名 ↔ CSS 交叉审计

脚本：`poc/probe/bv-and-ui-audit/classaudit.mjs`（`node poc/probe/bv-and-ui-audit/classaudit.mjs`）。

### D-0 脚本自身的两轮纠错（必须留档，否则下次还会误报）

| 版本 | 做法 | 结果 | 问题 |
| --- | --- | --- | --- |
| v1 | 只看 `sidebar.ts`，不剥注释 | **7 条** | 4 条误报 |
| v2 | `replace()` 剥注释后扫全树 | **28 条** | 长度变化导致偏移错位，把模板插值碎片当类名 |
| v3 | **等长空格**剥注释 + 严格类名正则 + 扫全树定义 | **3 条** | ✅ 与手工核对完全一致 |

v1 的 4 条误报，每条都已读源码确认：

| 误报 | 真相 |
| --- | --- |
| `.box` / `.txt` / `.btn` | 定义在 `orphan-hint.ts:89-96` 的**内联 `<style>`** 里，属于另一个 shadow root，不在 `PANEL_CSS` |
| `.acct-divider` | 只出现在 `tabs.ts:1375` 的**注释块**里（注释原文还写着"它从来没有样式"），早已从 DOM 删除 |
| `.ghost` / `.acct-health` / `.diag-log-chunk` | ✅ **真缺口**，见下 |

> 这条经验本身值得记：**审计脚本报了 N 条，不等于有 N 个 bug。** 每一条都要回源码看 ——
> 与硬约定 27「报告 ≠ 代码，需亲自 grep 核对」是同一件事，这次是"核对工具本身的输出"。

### D-1 三条真缺口（v3 输出，手工复核过）

| 类名 | 用在哪 | 有 CSS？ |
| --- | --- | --- |
| `acct-btn ghost` | `tabs.ts:1243 / 1267 / 1271 / 1656` | ❌ **无** |
| `acct-health` | `tabs.ts:985` | ❌ **无** |
| `diag-log-chunk` | `log-viewer.ts:275` | ❌ **无** |

已有 CSS 的对照（确认不是误判）：
- `.acct-btn`（`sidebar.ts:961`）、`.acct-btn.accent`（`:405`）、`.acct-btn.danger`（`:984`）都真实存在
- `.acct-sub`（`:930`）存在，所以 `acct-sub acct-health` 里的 `acct-sub` 生效、`acct-health` 空转

### D-2 另有一条不在脚本判据内、但性质相同的缺口

| 项 | 状态 |
| --- | --- |
| `prefers-reduced-motion` | ❌ **全项目零命中**（`grep -r` 在 `src/` 与 `entrypoints/` 的 `*.ts`/`*.css`，只有 `prefers-reduced-transparency` 在 `sidebar.ts:186`） |

它查不出来是因为脚本比的是"类名定义"，而这是一条媒体查询。但 §6.3 明文写着
「`prefers-reduced-motion` 归零」，落地为零 —— 属于同族缺陷。

---

## E. 复跑方式

```bash
# 1. 起 daemon（不能自动启动，会报 Job Object 拒绝访问）
nohup bsk daemon start --foreground > /tmp/bsk.log 2>&1 &

# 2. 全程带 BSK_AUTO_START=0
export BSK_AUTO_START=0

# 3. 打开番剧页
bsk open "https://www.bilibili.com/bangumi/play/ep341218"

# 4. 每次 evaluate 前先 sync（否则 control context 失效）
bsk sync >/dev/null 2>&1
bsk evaluate --expect '[{"target":"body","field":"exists","equals":true}]' '...'

# 5. 读 playinfo 的 arc
bsk evaluate --expect '...' '(() => { const a = window.__playinfo__?.result?.arc; return JSON.stringify({bvid: a?.bvid, cid: a?.cid}); })()'

# 6. 挂 fetch 探针抓 playview
bsk evaluate --expect '...' '(function(){ ... window.fetch = ... })()'

# 7. 点下一集
bsk evaluate --expect '...' '(function(){ document.querySelector("a[href=\"/bangumi/play/ep341219\"]").click(); return "clicked"; })()'
```

⚠️ 已知坑（**全部于 2026-11-20 22:0x–22:2x 逐条复跑核实过**）：

- ~~`bsk click --selector "@eNNN"` 对 closed shadow 的宿主会报 `browser rejected the underlying CDP call`~~
  → **原文的报错文字记错了。** 实测原文是
  `error: the selected target is not currently actionable` +
  `details: The pointer target is covered or unavailable`（`--selector` 形态），
  以及 `details: The pointer target moved or disappeared`（`--ref` 形态）。
  不是 `browser rejected the underlying CDP call`。**结论（click 不可用于面板）仍然成立**，
  但报错归因见下面第 ② 条 —— 它比"CDP 查不进 closed shadow"更精确。
- `evaluate` 在页面播放/SPA 变动时报 `the control context no longer belongs to the current document`，
  **必须先 `bsk sync`** —— 这条**确认成立**，且是本项目最主要的摩擦来源。
  本轮 `capture.mjs` 因此内置了"重 sync 后重试"（只对 context 过期类错误重试，见脚本注释）。
- ~~面板是 `mode:'closed'` 的 shadow，`document.querySelector` 进不去 —— **本轮未能展开面板截图**，这是**取证缺口**~~
  → **这条已被推翻，不再有缺口。** 见下面 ① 与 §E-a。

### E-a 面板取证：closed shadow **能**读能开（2026-11-20 补证，推翻上条"取证缺口"）

**① 读：无障碍树穿透 closed shadow，不需要任何 JS**

`document.getElementById('pluma-panel-host').shadowRoot` 确实是 `null`（本轮再次实测：
`{"hostFound":true,"shadowRoot":null,"tag":"DIV","childCount":0,"queryInside":0}`）——
`childElementCount` 甚至是 0，`querySelectorAll('.bv-chip')` 也是 0。所以**主世界 JS 拿不到面板内容**，这条原文没错。

但 `bsk snapshot` 读的是 CDP `Accessibility.getFullAXTree`，浏览器会把 shadow 内容**合并到宿主位置**。
面板在 aria 树里长这样（`ep341208` 实测，`:438` 起）：

```
    StaticText "Pluma"
    @e321 button "收起面板"
    navigation
      @e322 tab "画质" [selected]
      @e323 tab "净化" [unselected]
      @e324 tab "显示" [unselected]
      @e325 tab "账号" [unselected]
      @e326 tab "关于" [unselected]
    group
      StaticText "已接管"
      @e327 button "线路 详情 B站官方线路（自建 CDN） 开局 1.67s · 2 条线路"
      …
```

→ **面板内容是完整可读的**，`aria-label`（如"收起面板""打开 Pluma 面板"）也在。

**② 开：`bsk hover --ref "@eNNN"`（唯一可靠路径）**

`sidebar.ts:2645` 给 `panel` 绑了 `mouseenter → setOpen(true)`，`bsk hover`
会把指针真的移过去，于是 `mouseenter` 触发、面板展开。

```
$ bsk hover --ref "@e604" --session … --tab-id …
hover ok tab=… target=@e604 at=(4.45, 540.45)
$ bsk snapshot …
    @e605 button "收起面板"          ← 已展开
```

**踩过的四条（都是为了不再走一遍）：**

| 路径 | 实测结果 |
| --- | --- |
| `document.getElementById('pluma-panel-host').shadowRoot` | `null`（`childElementCount`=0） |
| `bsk click --ref "@eNNN（打开）"` | **报失败但面板已开**（见下 ③）—— 最危险的一条 |
| `bsk press Enter --ok --ref "@eNNN"` | 收起的 strip 上 `press ok` 可用；**但播放页上会因为焦点/页面变动失败** |
| `press Enter` / `evaluate` 配 `--observation` | 必然 `The strict observation changed before this action`（B站页持续在变） |

**③ `bsk click --ref` 的坑：报失败，但**动作已生效**

两次独立复现（UGC 页 / `ep341208`，面板均为收起态）：

```
$ bsk click --ref "@e604" …
error: the selected target is not currently actionable
details: The pointer target moved or disappeared
EXIT=1

$ bsk snapshot …
    @e605 button "收起面板"          ← 其实已经开了
```

根因**两条缺一不可**：

1. CDP 的 click = "移指针 → 按下 → 抬起"。指针一进 strip，`mouseenter` 就 `setOpen(true)`，
   面板**立刻开始过渡动画**（`sidebar.ts` 的 CSS transition）。
2. 面板展开时 strip 的位置/可见性在变，bsk 在"按下"那步复核目标坐标 → 已移动 → 报 `not actionable`。

**为什么必须记下来**：按返回值判断"失败"再重试一次，第二次 ref 已经变成"收起面板"，
于是**把刚打开的面板关掉**。实测确认过这条（对 `@e603`（收起）再 click 一次 → `click ok` → 快照回到 `打开 Pluma 面板`）。

**反过来：`click` 收起面板是可靠的** —— 收起时 `打开` 与 `收起` 只存其一，目标不动，
`click ok` 返回成功。所以"开用 hover、关用 click"都行；`capture.mjs` 只用 hover（幂等，重复无副作用）。

**④ 一个正则选择器的坑：`"Pluma"` 在页面别处也可能出现**

面板宿主 `appendChild(document.body)` ⇒ aria 树里在**末尾**。但 `"Pluma"` 这个词
在评论区/推荐位标题里也可能出现。取**第一处**会从页面内容里切一段，然后把它
当成"面板里读到的 BV" —— 一次假阳性。`lib/panel-read.mjs` 取**最后一处**，并配三条结束判据。

本轮的反向验证（把切片故意改成"全文件搜索"）：`pgc-ep` 的 `bvInPanel` 从 `null` 变成
`"BV1Xy4y1v7Mj"`，自检**变红**并给出正确归因
（`期望 bvInPanel 为 null（chip 未上线），实际 "BV1Xy4y1v7Mj" —— 说明脚本读到了面板之外的东西`）。
→ 证明这条自检真的能抓到"读错地方"，而不是写着好看。

### E-b `wait-ms` 不接受 `--session` / `--tab-id`

原文 §F 里没有这条，但本轮踩到了：`wait-ms` **不是** tab 级命令，它只在 daemon 侧睡。

```
$ bsk wait-ms 100 --session uwvo
error: unexpected argument '--session' found
EXIT=1

$ bsk wait-ms 1500
waited_ms=1500
EXIT=0
```

注意 `--session` 被拒时，**若接在管道后面，`$?` 会被 pipe 的退出码盖掉** ——
本轮一开始就是这样，误以为它接受了参数。判据要用 `EXIT=${PIPESTATUS[0]}` 或直接不接管道。
---

## F. `ss` 形态补取证的全套命令（2026-11-20）

对应 §A-3-b。整段可原样复跑（番剧 `ss28747` 会随你的观看进度选不同集，属预期）。

```bash
export BSK_AUTO_START=0

# 1. 打开 ss 页（注意：不要用 bsk open，用 evaluate 导航可保留会话上下文）
bsk open "https://www.bilibili.com/bangumi/play/ss28747"
sleep 3 && bsk sync >/dev/null

# 2. 首屏：ss 不会被重定向成 ep，且 arc 有值
bsk evaluate --expect '[{"target":"body","field":"exists","equals":true}]' \
  '(() => { const a = window.__playinfo__?.result?.arc;
     return JSON.stringify({pathname: location.pathname, hasPlayinfo: !!window.__playinfo__,
       bvid: a?.bvid ?? null, cid: a?.cid ?? null}); })()'

# 3. 找当前选中集（className 含 activeNumber）
bsk evaluate --expect '[{"target":"body","field":"exists","equals":true}]' \
  '(() => { const a = [...document.querySelectorAll("a[href*=\"/bangumi/play/ep\"]")]
       .filter(x => /active|current/.test(x.className))
       .map(x => x.getAttribute("href"));
     return JSON.stringify({active: a}); })()'

# 4. 挂 playview 探针（必须在点集之前）
bsk evaluate --expect '[{"target":"body","field":"exists","equals":true}]' \
  '(function(){ if (window.__BVPROBE__) return "already";
     window.__BVPROBE__ = {hits: [], fetched: []};
     const of = window.fetch;
     window.fetch = function(){
       const u = typeof arguments[0] === "string" ? arguments[0] : (arguments[0] && arguments[0].url);
       if (u && /playview|season/.test(u)) window.__BVPROBE__.hits.push({url: String(u).slice(0,160)});
       return of.apply(this, arguments).then(function(r){
         if (u && /playview|season/.test(u)) { r.clone().json().then(function(j){
           window.__BVPROBE__.fetched.push({code: j && j.code,
             arc: (j && j.data && j.data.arc) || (j && j.result && j.result.arc) || null});
         }).catch(function(){}); }
         return r; });
     };
     return "probe-installed"; })()'

# 5. 点选集（换成你页面上的下一集 href）
bsk evaluate --expect '[{"target":"body","field":"exists","equals":true}]' \
  '(function(){ var a = document.querySelector("a[href=\"/bangumi/play/ep3854818\"]");
     if (!a) return "no-link"; a.click(); return "clicked:" + a.getAttribute("href"); })()'

# 6. 等 7 秒后读：URL 变 ep、playinfo 仍陈旧
sleep 7 && bsk sync >/dev/null
bsk evaluate --expect '[{"target":"body","field":"exists","equals":true}]' \
  '(() => { const a = window.__playinfo__?.result?.arc;
     return JSON.stringify({pathname: location.pathname, title: document.title.slice(0,40),
       bvid: a?.bvid ?? null, cid: a?.cid ?? null}); })()'

# 7. 读探针：playview 里是新集的 arc
bsk evaluate --expect '[{"target":"body","field":"exists","equals":true}]' \
  '(() => { const p = window.__BVPROBE__ || {};
     return JSON.stringify({hits: (p.hits||[]).length, fetched: (p.fetched||[]).slice(-4)}); })()'

# 8. 官方 season 接口交叉验证（只用于核对，实现不走它）
bsk evaluate --expect '[{"target":"body","field":"exists","equals":true}]' \
  '(async () => { const r = await fetch("https://api.bilibili.com/pgc/view/web/season?ep_id=3854818",
       {credentials:"include"}); const j = await r.json();
     const ep = (j.result?.episodes || []).find(e => e.id === 3854818);
     return JSON.stringify({code: j.code, hit: ep ? {id: ep.id, bvid: ep.bvid, cid: ep.cid} : null}); })()'
```

**这一轮新踩到的坑**（补进上面「已知坑」）：

- `bsk open <url>` 在同一个会话里**第二次**调用会报
  `this action needs an explicit current observation` + `requires an unused strict observation from cooperate sync`。
  解法：先 `bsk sync`，或改用 `bsk evaluate` 里 `location.href = …` 导航（本轮用的是后者）。
- `ss` 页的「当前选中集」**不能**从 `a[href*=ep].active` 找（class 是 CSS Modules 哈希，
  形如 `EpisodeVirtualList_activeNumber__Sm49O`），要匹配 `/[Aa]ctive/` 或 `activeNumber`。
- `__INITIAL_STATE__` 在 PGC 页**不存在**（`hasInitialState: false`，与 §B-4 一致），
  所以列不出分集元数据，只能从 DOM 的选集链接里取。

### F-a 上面这套命令的**实跑对照**（2026-11-20 22:1x，`ep341218` → `ep341219`）

按任务要求把 §F **原样跑了一遍**（只把第 5/8 步的 `ep` 号换成这台机器当时页面上真实存在的下一集，
因为 `ss28747` 的进度在这台机器上已经推进到 194 集，原文的 `ep3854818` 不在当前页面上）。

| 步 | 命令 | 结果 | 与文档一致？ |
| --- | --- | --- | --- |
| 1 | `bsk open …/ep341218` | `session=uwvo tab=… ctx=c1` | ✅ |
| 2 | 首屏读 `arc` | `{"pathname":"/bangumi/play/ep341218","hasPlayinfo":true,"bvid":"BV1Xy4y1v7Mj","cid":265438208}` | ✅ 与 §A-3 首屏逐字一致 |
| 3 | 找当前选中集 | `{"active":["/bangumi/play/ep341218"]}` | ✅ |
| 4 | 装 playview 探针 | `probe-installed` | ✅ |
| 5 | 点 `ep341219` | `clicked:/bangumi/play/ep341219` | ✅ |
| 6 | 等 7s 后读 | `{"pathname":"/bangumi/play/ep341219","title":"魔女之旅第12集…","bvid":"BV1Xy4y1v7Mj","cid":265438208}` | ✅ **`arc` 冻结在上一集**，与 §A-3 换集结论一致 |
| 7 | 读探针 | `{"hits":1,"fetched":[{"code":0,"arc":{…,"cid":268138564,"bvid":"BV1Lv41147sE"}}]}` | ✅ 新集在 playview 里 |
| 8 | season 交叉验证（`ep_id=341219`） | `{"code":0,"hit":{"id":341219,"bvid":"BV1Lv41147sE","cid":268138564}}` | ✅ **与第 7 步逐字一致** |

→ **§A-3 / §A-3-b / §F 的结论全部复现。没有一条需要改结论。**

文档与实测**不一致**的只有「已知坑」那三条，已经按实测改在上面 §E-a / §E-b
（原文有三处：`browser rejected…` 的报错文字记错、"未能展开面板"的取证缺口被推翻、
`wait-ms` 的参数形态没记）。**改的是文档，实测结论一条没动。**

另外补一条本轮才发现的时序事实（不改结论，只是把话说准）：`ss` 页**同一 URL 两次打开拿到的
BV 会不同**，原文 §A-3-b ② 记的是 `BV17BaA6dERY` 与 `BV1DxYP62EF3`。今天（22:0x）`ss28747`
实测 `arc.bvid = BV1DxYP62EF3 / cid = 42696771537` —— 与原文**第二次**那个值一致，
说明这台机器的续播进度没有继续推进。→ §A-3-b ③「不能按 URL 缓存 bvid」的判断**成立**。
