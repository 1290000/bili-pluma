# ADR 0045：诊断概览在番剧页的四档口径 —— 两个假报警与一个「观测了没启动的功能」

- 日期：2026-11-23（**2026-11-27 修正 §2.1 与 §四**：`unparsable` / `client-written` 一并纳入中性）
- 状态：**已采纳**（用户 2026-11-21 真机反馈 + 2026-11-23 三轮裁决 + 2026-11-27 真机二次修正）
- 授权来源：不新增任何授权。本 ADR 只改**诊断计数口径**，不碰取流、不改白名单、不改 DNR、
  不动任何权益字段，也不改变扩展对页面的任何实际行为
- 相关：[ADR 0024](./0024-pgc-no-primary-baseline.md)（PGC 页不做主账号基线对比）、
  [ADR 0014](./0014-quality-compare-from-page-data.md)（对比只用页面数据）、
  [ADR 0031](./0031-page-level-visual-cleanup-boundary.md)（页内净化边界）
- 影响面：`src/platform/diagnostics/collect.ts`、`src/core/diagnostics/overview.ts`、
  `src/content/panel/diagnostics.ts`（概览卡跳转表）。**`adCleanBucket()` 一个字未改**

---

## 一、背景：番剧页稳定挂着「1 异常 + 1 未知」

真机日志 `pluma-log-20261121-153921.json`（2026-11-21 15:39，schema 2，500 条）的
`summary.factCounts`：

```json
{ "good": 13, "warn": 0, "bad": 1, "unknown": 1 }
```

那唯一的 `bad` 行完整内容是：

```json
{ "label": "主账号基线 · ep:3854817 P1", "value": "本页数据源不含基线", "ok": false }
```

两个数字各自有一个独立的根因，且**都不是扩展真的坏了**。用户的原话是
「番剧页还是有一个异常和一个未知」—— 这是两个假信号在同一屏上叠加。

### 1.1 为什么「1 异常」是假报警

`collect.ts` 里把「本页没有基线」判成中性的判据，此前只覆盖活动页：

```ts
const festivalBaselineAbsent = primary.reason === 'absent' && playPageKind === 'festival';
```

而番剧页（`playPageKind === 'pgc'`）的 `primary.reason` 同样是 `'absent'` ——
PGC 页没有 `__playinfo__`。判据不命中 → 落进 `{ ok: primary.usable }`，
而 `usable` 恒为 `false` → `ok: false` → 计一个 `bad`。

[ADR 0024](./0024-pgc-no-primary-baseline.md) :43 的表格里写着：

| 数据 | PGC 页有没有 |
| --- | --- |
| 主账号能力基线（对比锚点） | **没有，且不做** |

既然产品决定不做，这一行在番剧页就**不该表达任何健康状态**。

### 1.2 为什么「1 未知」不是「本页没有广告位」，而是「净化器根本没启动」

这是本轮最容易被误判的一处，也是最初诊断方向被推翻的地方。

`adClean.verdict === 'dead'` 在播放页被判成 `unknown`（前一轮的裁决），
所以概览上留一格 `unknown`。看起来是「中性态无可避免」，实际原因更糟：

`entrypoints/content-home.content.ts` 的 `main()`：

```ts
const kind = detectPage(location.href);
if (kind === 'other') return;            // ← 番剧页走这条
…
ensureAdStyle();                          // :104
applyAdClean(prefs.options, document);    // :105
installAdObserver(document, …);           // :111
```

而 `detectPage()`（`:55-73`）只认 `home` / `video`：

```ts
if (pathname === '/' || '/index.html' || startsWith('/v/')) return 'home';
if (pathname.startsWith('/video/')) return 'video';
return 'other';   // 番剧 /festival / 空间 / 搜索…
```

⇒ 在番剧页与活动页上，`ensureAdStyle()`、`applyAdClean()`、`installAdObserver()`
**三个都没跑**。那两份 `candidates: 0, marked: 0` 不是「观测到本页没有广告位」，
而是**对一个从未启动的功能做了观测**。

### 1.3 三种播放页在这一点上**不同质**

| 页面 | `detectPage()` | 净化器 | `containerMissing` 能否为真 |
| --- | --- | --- | --- |
| 番剧 `pgc` | `other`（早退） | **不启动** | **结构上不可能** |
| 活动页 `festival` | `other`（早退） | **不启动** | **结构上不可能** |
| UGC 视频 `video` | `video` | **启动** | **可能**（`.right-container` 版式变化时） |

`containerMissing` 恒 false 的证据链（三处，逐层收紧）：

1. `installAdObserver(` 全仓唯一调用点 = `content-home.content.ts:111`
   （`panel.ts:1905` 只是注释提到函数名；其余命中都在测试里）。
2. `AD_DEAD_ATTR` 全仓唯一**写入**点 = `ads.ts:266`，就在那个 observer 的 15 秒定时器内。
3. `entrypoints/content.ts`（播放页入口）**零** site-clean import —— 没有第二条写入路径。

⇒ 番剧页的 `containerMissing: false` 不是「碰巧没落」，是**必然**。

---

## 二、决定

五处改动，全部只影响诊断计数与文案。

### 2.1 `collect.ts`：播放页的「拿不到基线」整类中性化，文案按原因分档

**⚠️ 2026-11-27 修正**：本节初稿只拦 `absent`，当天就被真机推翻 —— `ss:28747`（国创季页面）
报的是 `unparsable`，同一行又红了一次。**按 reason 逐个打补丁是错误的抽象层次。**

```ts
const baselineNotApplicableOnPlayPage =
  (playPageKind === 'pgc' || playPageKind === 'festival') &&
  primary.reason !== 'ssr' &&
  primary.reason !== 'same-identity';
```

判据表达的是「这两类页**按设计**不做主账号对比」，而不是「某一种 reason 恰好正常」。
所以凡不是「真拿到可用基线」的 reason 都归中性，覆盖三种：

| reason | 真机实证 | 为什么不是故障 | 文案后缀 |
| --- | --- | --- | --- |
| `absent` | `ep:3854817`（2026-11-21） | 页面根本没有 `__playinfo__` | `（番剧页按 ADR 0024 不做主账号对比）` / `（活动页无此数据源）` |
| `unparsable` | `ss:28747`（2026-11-27） | PGC 的 SSR 只有 `durl`、没有 `dash`，`capabilityOf()` 必然 null | `（本页 SSR 只有 durl、没有 dash，属正常）` |
| `client-written` | 潜伏（ADR 0024 :100 说是 PGC 常态） | 那份 `__playinfo__` 是页面自己（取流账号身份）写的 | `（数据源是取流账号，本页按 ADR 0024 不做对比）` |

**两个必须排除的**：

- `ssr` —— 真拿到了可用基线（`capabilityOf` 非 null），该计 `good`
- `same-identity` —— 已有独立的 `neutral` 通路（不设 `ok`、落 `unknown`），
  不许并进 `informational`（用户裁决「两条路分开」，§2.2）

`unparsable` 在 PGC 上是**结构必然**，实测复现：

```
PGC 真机 SSR：{ result: { video_info: { timelength, durl:[…], quality } } }
  parsePlayurl → { dash: null, durlLen: 1 }   ← 解析成功
  capabilityOf → null                          ← rank.ts:31-32 `if (!dash) return null`
  → page-state.ts `else if (reason !== 'ssr') reason = 'unparsable'`
```

ADR 0024 :82-84 原话：「实测 PGC 的 SSR 是纯 `durl`/`durls`、`type: 3`，**没有 `dash`**」。
所以「有数据但解析不出轨道」是**页面结构**，不是解析器坏了。

文案**按原因分开**：三种 reason 的成因不同源（一个是没有 `__playinfo__`、一个是数据里没有
`dash`、一个是数据源身份不对），混成一句就是假话，会让排查者去找一个根本不存在的字段。
`absent` 的两句**逐字保留**（既有用例钉着）。

**`REASON_TEXT` 一个字都不改**：`unparsable` 仍显示「有数据但解析不出轨道」——
这是**事实**，我们只补一句「这属于正常」，不掩盖观测。

**`REASON_TEXT.absent`（`本页数据源不含基线`）不改** —— 它是 reason 到文案的公共映射，
被 `summary-view.ts` 之外的既有断言使用，改字会引发连锁红。

### 2.2 `collect.ts`：中性基线行标 `informational`

只靠「不设 `ok`」还不够。「中性」在 `computeOverview()` 里落的是 `unknown` 档：

```ts
if (row?.ok === true) add('good');
else if (row?.ok === false) add('bad');
else add('unknown');        // ← 中性 / 未判定 都在这里
```

于是修好「1 异常」之后，那行会以「1 未知」的形式**换个位置出现**。端到端重放实证：

```
【修复前】 good 13 / warn 0 / bad 1 / unknown 1
【修复后，仅改 2.1】 good 13 / warn 0 / bad 0 / unknown 1    ← 异常没了，未知还在
【修复后，加 2.2】 good 13 / warn 0 / bad 0 / unknown 0
```

这行在 `pgc` / `festival` 上说的是「本页不提供主账号对比」，性质与
「对比结论 · 无法比较」**完全一样**：没有好坏之分，用户也无从行动。
所以标 `informational`（`shared/types/diagnostics.ts:30-40` 定义的那一类）。

⚠️ **`same-identity` 不走这条路。** 那种情形下这行说的是「同一身份，无需基线」，
在单账号模式里「是否需要关注」仍是有意义的信息，既有决策（`collect.ts` 里那大段
`neutral` 注释）让它走中性档。两条路**理由不同，归属不同**。

### 2.3 `overview.ts`：净化格在净化器没启动的页**不产指标**

```ts
const bucket = adCleanBucket(adClean, playPageKind);
const adsNotRun =
  (playPageKind === 'pgc' || playPageKind === 'festival') && bucket === 'unknown';
if (!adsNotRun) add(bucket);
```

语义与既有的「`adClean === undefined`（没观测就不产指标）」完全一致 ——
这里不是「没观测」，而是「观测了一个没启动的功能」，同样不该替它表态。

**`adCleanBucket()` 一个字未改。** 它的 `containerMissing` 在前、`dead` 在后的顺序，
是本改动安全性的全部基础：

```ts
if (ad.containerMissing === true) return 'warn';   // ← 排在所有 dead 判断之前
…
if (ad.verdict === 'dead') { … }
```

⚠️ **只排除 `'unknown'` 这一档。** 若把条件放宽成「三种播放页一律不计数」，
UGC `video` 页的真警告会被一起吞掉 —— 那一页的净化器是真启动的。

### 2.4 `diagnostics.ts`：`bucketOfRow()` 跳过 `informational`

概览卡的跳转候选表与 `computeOverview()` 的计数判据**必须同源**：

```ts
function bucketOfRow(row: DiagRow): OverviewBucket | null {
  if (row?.informational === true) return null;   // ← 与 computeOverview():175 一字不差
  if (row?.ok === true) return 'good';
  if (row?.ok === false) return 'bad';
  return 'unknown';
}
```

此前不跳过，于是「对比结论」「主账号昵称」「可见窗口数」等 7 行纯展示信息
被算成 `unknown` 候选 → 点「未知」第一个命中「环境自检」，而那里**一个未知项都没有**
（informational 行渲染时不带任何档位）。那是一次**空跳转**。

### 2.5 `diagnostics.ts`：净化格按真实 DOM id 挂，并按 2.3 同步排除

```ts
'diag-group-adclean': adCleanBucketNow === null || adCleanNotRun ? [] : [adCleanBucketNow],
```

两处修正：
1. 不再借用 `[OVERVIEW_TARGETS.warn]` 这个桶名 —— 它字面值恰好也是
   `'diag-group-adclean'`，**运行时等价**，但把「净化格永远在 warn」这个错误假设
   写死在代码里。改成真实 id 让「这个 key 是 DOM id，不是桶名」可见。
2. `pgc` / `festival` 的 `unknown` 不进候选。否则概览说「未知 0」、点下去却跳到净化组
   —— 与 2.4 同源的另一种空跳转。

---

## 三、反向验证

⚠️ 本项目纪律（AGENTS §1.5）：**变异不红 = 等于没测**。下表每一行都真的注掉过、
跑过、确认变红、再恢复。

| # | 注掉什么 | 结果 |
| --- | --- | --- |
| 1 | `baselineNotApplicableOnPlayPage` 里的 `primary.reason !== 'ssr'` | 1 条红（`pgc + ssr → ok:true`） |
| 1b | kind 列表整段（`(pgc \|\| festival)` → `false`） | **8 条红**（`absent` / `unparsable` / `client-written` / 文案差异 / 端到端） |
| 2 | `adsNotRun` 整段（恢复无条件 `add`） | 1 条红（pgc/festival 整格不计数） |
| 3 | **`&& bucket === 'unknown'` 这个合取项** | **3 条红**，含既有 `containerMissing 仍要 warn` |
| 4 | `bucketOfRow()` 里的 `informational` 跳过 | 1 条红（跳到环境自检而非有未知项的分组） |
| 5 | `adCleanNotRun`（2.5） | 1 条红（未知落到 adclean 而非 playback） |
| 6 | `informational: true` 那行 | 2 条红（`informational` 断言 + 端到端 `unknown` 变回 1） |
| 7 | `informational` 无条件生效（连 `same-identity` 也打） | 1 条红（same-identity 对照，见 3.3） |
| 8 | 把 `'video'` 加进 `baselineNotApplicableOnPlayPage` 的 kind 列表 | **4 条红**，含 `video + unparsable → ok:false`（§四的关键护栏） |
| 9 | `primary.reason !== 'same-identity'` 这个排除 | 1 条红（same-identity 对照，**但第一版没红，见 3.3**） |

### 3.1 ⚠️ 3 号变异最初写错了对象（本 ADR 必须记这一笔）

第一版写的是「把 `'video'` 加进 `adsNotRun` 的 kind 列表 → `containerMissing 仍要 warn` 必红」。
**实测不会红**，只有新加的 video 对照组红：

```
× ★★ video 页：净化器**真启动了** → dead 仍落 unknown
Tests  1 failed | 20 passed (21)
```

原因：`containerMissing: true` 时 `adCleanBucket()` 返回 `'warn'`，
而 `&& bucket === 'unknown'` 把它挡在门外 —— 加 kind 够不着 warn 那条路。

**真正的护栏是那个合取项**，不是 kind 列表。去掉它才会真红：

```
× ★ containerMissing 与 kind 无关，任何时候都是 warn
× ★★ pgc 页 containerMissing + dead → warn 仍计 1
× ★ working 仍是 good —— 播放页也一样
Tests  3 failed | 18 passed (21)
```

记这一笔的理由：一个「看上去对」的反向验证如果不红，它保护的东西就是**零**。

### 3.2 一处**不承重**的用例（已重写）

`pgc` 页「未知为 0 时点它只就地反馈」这个写法**测不到跳转表**：计数为 0 的档位
在 `overviewCard` 那层就被挡住（`diag-overview-empty` + `aria-disabled`），
点击根本走不到 `jumpTo()`。注掉 `adCleanNotRun` 后 26 条**全绿**。

重写方式是让 `loading: absent` 自己贡献 1 个真 `unknown`（按钮因此可点），
于是 `jumpTo()` 一定执行，区别只在于落到哪个分组：

- 正确 → `diag-group-playback`（facts 里没有 unknown，adclean 被排除）
- 有 bug → `diag-group-adclean`

### 3.3 又一处**不承重**的对照（kind 列表漏了被测的那一档）

本轮 `same-identity` 的对照用例沿用了上一轮的 `for (const kind of [undefined, 'video'])`。
去掉 `primary.reason !== 'same-identity'` 这个合取项后 —— **26 条全绿，一条都没红**。

原因：那个合取项只在 `pgc` / `festival` 上才可能命中，而 `same-identity` 的对照
**恰好没测这两档**。代码在测试层面无人承重，删掉它没有任何东西会红。

补进 `'pgc'` / `'festival'`（并加文案断言）后才承重：

```
× ★★ 对照：same-identity 行**不带** informational（两条路必须分开，含 pgc）
   → pgc 页的 same-identity 不许打成纯展示: expected true to be undefined
```

**通则（与 3.2 同源，但换了个面）**：3.2 是「断言的执行路径没走到底」，
这一条是「**对照组没覆盖被测条件能命中的那一维**」。
写对照用例时不能只挑"最容易构造"的那一档，要看判据实际依赖哪些维度（reason × 页面类型）。

---

## 四、边界：只有 `video` 页的 `unparsable` 是真故障

**⚠️ 本节初稿写的是反的**（2026-11-23 初稿 → 2026-11-27 真机推翻）。

初稿说「`unparsable` 是解析逻辑出了问题，番剧页仍必须 `ok: false`」，并把它写成一条护栏。
那条护栏**钉住的正是用户 11-27 报的 bug** —— 判据方向错了，护栏越硬，错得越久。

真正的边界是**页面类型**，不是 reason：

| 页面 | `unparsable` 的含义 | 处置 |
| --- | --- | --- |
| `pgc` / `festival` | SSR 里没有 `dash`，结构必然 | 中性（`informational`） |
| `video` | `__playinfo__` 本该有 `dash`，真出问题 | **仍 `ok: false`** |

所以有一条**必须有**的对照用例：`video + unparsable → ok:false`。
反向验证：把 `'video'` 加进 kind 列表 → 4 条红，这条在列：

```
× ★★ 对照①：video 页 unparsable **仍 ok:false**（本轮最关键的边界护栏）
```

同一条对照也覆盖 `video + client-written → ok:false` 与既有的 `video + absent → ok:false`。

**教训**：当初那条「护栏」的错不在实现，在**抽象层次** —— 它把一个页面结构的必然，
当成了通用意义上的故障。写护栏之前要先问：「这个判据在**每一种页面**上都成立吗？」

---

## 五、不做什么

- **不改 `adCleanBucket()`。** 判据顺序是安全基础（§2.3）。
- **不把 `video` 纳入中性化。** 普通视频页 `absent` 是真异常；
  `video` 的净化格也照常计数（净化器真启动了）。
- **不让 `detectPage()` 认番剧页。** 那会让净化器真正跑在番剧页上（新授权），
  与本 ADR「只改计数口径」的性质不同。真要让那两类页有净化能力，需另开 ADR。
- **不给 `pgc` / `festival` 补 `containerMissing` 失效可见化。** 当前那个信号在
  这两类页上是**聋的**（§1.3）。要修得先改 `detectPage()` 或把 observer 装到
  `content.ts`，同属新授权。
- **不改 `REASON_TEXT.absent`** 的公共文案（§2.1）。

---

## 六、验证

端到端重放（用真机日志 `configuration.facts` 的 19 行逐字复刻）：

```
【修复前】 good 13 / warn 0 / bad 1 / unknown 1
【修复后】 good 13 / warn 0 / bad 0 / unknown 0     ← 用户报的两个数字都消失
【video 页】good 13 / warn 0 / bad 1 / unknown 1    ← 不受影响（基线 absent 仍是真异常）
【pgc + containerMissing】 warn 1 照常计数          ← 真警告没被连带吞掉
```

第二次真机（2026-11-27，`ss:28747`，`unparsable`）触发 §2.1 修正后，同一手法重放：

```
【修复前】 good 13 / warn 0 / bad 1 / unknown 0     ← 用户报的「1 异常」
【修复后】 good 13 / warn 0 / bad 0 / unknown 0
【video + unparsable】 bad 1                        ← 边界未波及
```

门禁：`node --check` · `check-patch-scope` 5 项 · `tsc --noEmit` · `prettier --check` ·
`verify --fast` 20 项 · `vitest run` 176 files / 3267 tests，全绿。

⚠️ **真机未验证。** 上述是单测与重放结论。用户需重载扩展后打开同一集
（`ep:3854817` / `ss:28747`）确认概览卡变成 `13 / 0 / 0 / 0`。这一步不要当成已完成。