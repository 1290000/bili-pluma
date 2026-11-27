# ADR 0044：PGC 换集「未截断」出口的 PCDN 候选过滤 —— 条件重建

- 日期：2026-11-23
- 状态：**已采纳**（用户 2026-11-23 裁决；实现在 `src/content/main-world.js` 的 `pgcSwapPlayviewBody()` `early-not-truncated` 出口）
- 授权来源：[ADR 0038](./0038-filter-pcdn-candidates.md)（第五类响应体改写）＋ [ADR 0039](./0039-rewrite-pcdn-authority.md)（换 authority 的八条硬边界）。**本 ADR 不新增授权，只补一个此前未登记的生效时点**
- 相关：[ADR 0023](./0023-intercept-playview-durl-swap.md)（`playview` 换流）、[ADR 0020](./0020-pgc-sync-injection-and-reload.md)（PGC 整页注入）、[ADR 0041](./0041-pgc-callback-takeover.md)（回调接管）
- 影响面：仅 `src/content/main-world.js` 的 `pgcSwapPlayviewBody()` 一个出口；**不改** `entrypoints/content.ts`、不改白名单、不改 DNR、不改任何权益字段

---

## 一、背景：一条结构性的漏过滤，此前被当成「没撞上」

真机日志 `pluma-log-20261121-043952.json`（2026-11-21 04:39 导出，500 条上限）里
8 次换集**全部**命中 `pgcSwapPlayviewBody()` 的 `early-not-truncated` 早退：

```
[PCDN探针] early-not-truncated 闸门=通 过滤=没跑 改=0 代理=0 保底=0 剩 dash=0 durl=0 durls=0
```

`闸门=通` + `过滤=没跑` 这两个字段同时出现，含义是：**过滤条件全部就绪，但没有任何代码
调用 `filterDashOf()`**。这不是概率问题。

### 1.1 那 8 次的 `剩 dash=0` 是两件事叠在一起造成的假象

`leftDash=0` 有两种完全不同的解释：

| 解释 | 判据 |
| --- | --- |
| 本集服务端没分配 PCDN | `isPcdnUrl()` 判得了（规则在），真的一条都没有 |
| **判不了** | `pcdnRules` 为空 → `isPcdnUrl()` 一律 `return false` → 计数恒 0 |

而这条出口的真实漏过滤是**结构性的**：只要走进来，无论有没有 PCDN 都不跑过滤。
构造验证（带 1 条 PCDN 候选、命中 `early-not-truncated`）得到的探针是
`ready=true / ran=false / leftDash=1` —— 播放器手里确实拿着 PCDN 地址。

⇒ 「没出现 P2P」是**没撞上**，不是**修好了**。

### 1.2 只补一行 `filterDashOf(vi)` 是死代码（实测，不是推演）

调用方（`main-world.js` 的 playview 分支）：

```js
return pgcSwapPlayviewBody(body, origFetch).then(function (swapped) {
  return rebuildResponse(resp, swapped !== null ? swapped : t);   // swapped 为 null → 用**原始文本 t**
});
```

`vi` 是 `JSON.parse(t)` 出来的**副本**。改了 `vi.dash` 回不到 `t`。

三组对照（eval 真源码，同一份带 1 条 PCDN 候选的响应）：

| 变体 | 探针 | 交付文本与原文逐字节相同 | 仍含 PCDN host |
| --- | --- | --- | --- |
| 改动前 | `ready=t / ran=f / leftDash=1` | 是 | **是** |
| 只加 `filterDashOf(vi)` | `ready=t / ran=f / leftDash=1` | 是 | **是** ← 过滤跑了，一个字节没到播放器 |
| 加过滤 **+** 重序列化 | — | 否 | 否 |

⇒ 必须**连交付形态一起改**。最低成本的做对方式是条件重建。

---

## 二、决定

### 2.1 生效点在 ADR 0038 的「生效点」表里的位置

ADR 0038「调用点记录」表的第 3 行只写「换流时刻」。`early-not-truncated` 属于
**换流根本没发生、原样下发**这个时点 —— 表里没有对应行。本 ADR 把它补上：

| # | 生效点 | 位置 | 判据来源 | 何时真的过滤 |
| --- | --- | --- | --- | --- |
| 3 | PGC 切集换流（`swap-dash` / `swap-durl`） | `pgcSwapPlayviewBody` | `cfg` | 换流成功、把 `full.dash` 换进去时 |
| **3b** | **PGC 切集「未截断」原样下发**（本 ADR） | `pgcSwapPlayviewBody` `early-not-truncated` 出口 | `cfg`（`probe.ready`，入口已问过） | **候选真的被改动时**（`changed === true`） |

「3b」不新增数据源、不新增写集 —— 用的是同一个函数、同一份 `cfg` 判据、同一套边界。

### 2.2 实现形态：条件重建

```
early-not-truncated 出口
  ├─ 闸门通（probe.ready === true）
  │    ├─ earlyFilterStats = filterDashOf(vi)          ← 只改 dash 四个容器里的候选 URL
  │    ├─ changed || fallbackKept > 0 → reportPcdnFilter(…, 'playview')
  │    └─ probe.ran / rewritten / proxied / fallbackKept 一并置位
  ├─ reportPcdnProbe('early-not-truncated', vi, probe)  ← 挪到过滤**之后**
  ├─ postPlayviewStream(cid, vi)                        ← 第一轮已加，位置不变
  └─ changed === true ? Promise.resolve(JSON.stringify(body)) : Promise.resolve(null)
```

四条承重理由（删任何一条下一个人就会改错）：

1. **为什么条件重建而不是无条件**：`filterDashOf()` 一条都没改时不换 `holder.dash`
   引用，此时 `JSON.stringify(body)` 等于把原文重新序列化一遍 —— 零收益、纯风险。
   真机那 8 次（`leftDash=0`）走的就是 `return null` 这条零重建老路，
   **行为与本改动前逐字节一致**。
2. **为什么安全**：重建走同一个 `rebuildResponse()`，形态不变（还是 dash）。
   本函数文档注释里记的两次灰屏事故根因是「把 dash 换成 durl / 形态不一致」；
   「重建 Response 破坏了响应语义」那个旧归因**已被实测推翻为误判**。
3. **`probe.ran` 必须同步置位**，且 `reportPcdnProbe` 必须挪到过滤之后 ——
   否则这个出口的 `ran` 永远报 `false`（一个永远为假的字段），
   而 `leftDash` 的语义是「交给播放器的那份里还剩几条」，过滤之后才有这个数。
   stage 名与载荷字段一个都没变，13 个出口的对外契约不受影响，变的只是取值。
4. **两条 return 分支都必须裹 `Promise.resolve()`** —— 调用方是
   `pgcSwapPlayviewBody(...).then(...)`。裸字符串会得到
   `TypeError: ... .then is not a function`，被外层 `.catch` 吞成 `new Response('')`
   → 页面拿到**空 body**、播放器黑屏。这条是写代码时实测踩到的，不是理论风险。

### 2.3 写集边界（继承 ADR 0039，一字不改）

| 项 | 本出口的处理 |
| --- | --- |
| `dash.video[]` / `dash.audio[]` / `dash.flac.audio` / `dash.dolby.audio[]` 的候选 URL | 允许换 authority（`protocol`/`host`/`port`），`pathname`/`search`/`hash` 一字不动 |
| 候选**条数** | 严格不变 |
| `quality` / `support_formats` / `accept_quality` / 轨数 / `height` / `codecid` / 带宽 | **一字不动** |
| `durl` / `durls` | **一个字节都不碰**（`filterDashOf()` 根本不看它们） |
| `changed === false` | **输出与输入逐字节相同**（零重建） |

---

## 三、灰屏回归的排除依据

| 事故 | 根因 | 本改动为何不触发 |
| --- | --- | --- |
| 切集灰屏（`duration: 0 / readyState: 0 / error: null`） | 把 **dash** 换成了 durl 再交给播放器 —— 形态不一致，MSE 装不进去 | 本出口不改形态：换进去的还是 dash，只换候选 authority |
| 「重建 Response 破坏语义」的旧归因 | **后来实测推翻**：换成 durl 之后重建 Response 完全正常 | 重建路径与 `swap-dash` 成功出口**同一条**（`rebuildResponse()`），且只在真改了候选时发生 |

另有一条实测的反向证据：`changed === true` 时交付文本变了且 PCDN host 消失
（说明重建真的把改动送到了播放器）；`changed === false` 时交付文本与原文**逐字节相同**
（说明真机最常见形状零行为变更）。

---

## 四、守卫与测试

| 位置 | 守什么 |
| --- | --- |
| `tests/unit/content/main-world-playview-early-filter.test.ts` | 两向：(a) 有候选 → 交付文本变了、PCDN host 消失、探针 `ran=true`；(b) **无候选 → 交付文本与原文逐字节相同**（原文故意带缩进，否则 `JSON.stringify(JSON.parse(x)) === x` 让断言不承重）；闸门不通 → 一字不改 |
| `tests/unit/content/main-world-pcdn-probe.test.ts` | 该出口的 `ran` 从恒 `false` 翻成 `true`（+ 闸门不通的对照组） |
| `scripts/check-patch-scope.mjs` 第 ⑥ 类 | 要求 `pgcSwapPlayviewBody` 同时出现 `pcdnFilterReady(` 与**至少 2 处** `filterDashOf(`（`minFilterCalls`）。⚠️ **这条判据本身被本 ADR 逼着改了**：原写法是 `body.masked.includes('filterDashOf(')`，只查包含不查次数 —— 本 ADR 在同一个函数里加了第二处调用后，"删掉换流成功那一处"会因为它还在而**照样全绿**（判据被自己的能力削松了）。现已改成按处数断言，并由 `tests/unit/scripts/check-patch-scope.test.ts:257` 那条「只删 `early-not-truncated` 那一处 → 仍然要红」钉住 |
| `tests/unit/scripts/check-patch-scope.test.ts` 的 `PLAYVIEW_CALL` 夹具 | 那个六行块**一个字都没动**；新增的 `var earlyFilterStats = null;` 在块外 |

反向验证（已实测，均按预期红）：

| 变异 | 变红的用例 |
| --- | --- |
| 返回判据改成恒不重建 | (a) |
| 返回判据改成恒重建 | (b) |
| 注掉 `filterDashOf(vi)` | (a)(b) + 凭据边界 + 探针两条 = 6 条 |
| `if (probe.ready === true)` 改成恒真（无视开关） | 闸门不通的两条 + "开关关着不许 ran=true" = 3 条 |
| `callSites` 里 `pgcSwapPlayviewBody` 的处数 `2` 改回 `1` | `check-patch-scope.test.ts` 那两条同时红 |

⚠️ **(b) 这条的构造有个坑**：第一版原文用**紧凑 JSON**，结果"无条件重建"那个变异
**照样全绿** —— 因为 `JSON.stringify(JSON.parse(x)) === x` 对紧凑输出恒成立，
`toBe(original)` 根本分不出做没做。原文必须**带缩进/换行**（`pretty: true`）才承重。
这就是 AGENTS §1.5「反向验证不红 = 等于没测」的原样照面。

---

## 五、边界（不做什么）

| 项 | 决定 | 理由 |
| --- | --- | --- |
| 无条件重序列化 | **不做** | 零收益、纯风险；真机最常见形状必须零行为变更 |
| 对 `durl` 降级出口做过滤 | **不做** | `filterDashOf()` 不碰 `durl`（ADR 0039 边界）；要动 `durl` 是另一类改写，需另立 ADR |
| 把 `reportPcdnProbe` 的 stage 改名或加字段 | **不做** | 13 个出口的 stage 名是上一轮真机取证埋点的对外契约，旧日志要能对照 |
| 在本出口改 `quality` / `height` 以"让过滤看起来有效" | **不做** | ADR 0039 边界 3/4；过滤只选线路，不改画质档位 |

---

## 六、相关

- [ADR 0038](./0038-filter-pcdn-candidates.md)：第五类响应体改写的主授权；本 ADR 补其「生效点」表缺失的一行
- [ADR 0039](./0039-rewrite-pcdn-authority.md)：八条硬边界（本出口逐条继承）
- [ADR 0023](./0023-intercept-playview-durl-swap.md)：`playview` 换流本身
- `docs/plans/2026-11-17-pcdn-diag-plan.md` §12：候选过滤算法与三步法