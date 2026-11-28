# ADR 0047：番剧 / 国创页藏掉「本片是大会员专享内容」提示条

- 日期：2026-11-28
- 状态：**已采纳**（用户原话：「根治遮挡」）
- 相关：[ADR 0031](./0031-page-level-visual-cleanup-boundary.md)（视觉清理入口的边界按**能力**划）、
  [ADR 0045](./0045-diagnostic-overview-pgc-accounting.md) §五（此前明确「不做」的那一条）、
  [ADR 0046](./0046-guest-mode-quality-card-and-badge.md)（同期另一条改动，与本文无关）
- 影响面：`src/content/site-clean/pgc-pay-tip-css.ts`（新建）、
  `entrypoints/content-home.content.ts`（加一个窄分支）

---

## 一、这是**扩大作用面**，不是补齐

[ADR 0045](./0045-diagnostic-overview-pgc-accounting.md) §五 原话：

> **不让 `detectPage()` 认番剧页。** 那会让净化器真正跑在番剧页上（新授权），
> 与本 ADR「只改计数口径」的性质不同。真要让那两类页有净化能力，需另开 ADR。

本文就是那份"另开的 ADR"。授权来源是用户 2026-11-28 的诉求：
番剧 / 国创页左下角那张「本片是大会员专享内容」卡片**一直盖在画面上**，要根治。

**但作用面被严格限定**（见 §三），不是把整套净化搬过去。

## 二、实测（2026-11-28，`ep341218`，bsk 在真实番剧页抓的 DOM）

```
div.bpx-player-toast-item                ← 全页只有 1 个，display:inline-flex、visible
 └ span.bpx-player-toast-text
    └ div
       └ div.PromptBar_container__dxyIw.PromptBar_containerFlexRow__ad_C0
          └ div.PromptBar_remindInfoWrap__b_L5U
             └ div.PromptBar_title__46RWS      ←「本片是大会员专享内容」
```

该 toast 的 `textContent` 是
`本片是大会员专享内容试看中 · 成为大会员 免费看本片成为大会员低至0.4元/天`
—— **「成为大会员」按钮与「低至0.4元/天」都在同一个 toast-item 里**，
所以藏**外层**就整块消失，不需要逐个子节点处理。

## 三、实现：一条 CSS，一个窄闸门

```css
.bpx-player-toast-item:has([class*="PromptBar_container"]) { display: none !important; }
```

### 3.1 为什么用前缀通配 `[class*="PromptBar_container"]`

`PromptBar_container__dxyIw` 里的 `__dxyIw` 是 CSS Modules 的 hash，
**B站 每次发版都可能变**。写死全名 = 下次发版静默失效。
`PromptBar_container` 是组件名，稳定得多。

### 3.2 为什么**不许**写裸 `.bpx-player-toast-item { display: none }`

它是**通用 toast 容器**：B站 也用它弹「已切换清晰度」「网络不佳」等正常提示。
裸选择器会连那些一起藏掉 —— 用户会以为播放器坏了。
`:has()` 把作用面收窄到"里面装着付费提示条的那一个 toast"。

单测里有一条**反向断言**钉着这件事（`PGC_PAY_TIP_CSS` 不许出现裸选择器）。

### 3.3 闸门（`entrypoints/content-home.content.ts`）

| 页类型 | 行为 |
| --- | --- |
| `pgc`（番剧 / 国创） | 按 `adEnabled` 注入 / 移除这**一条** `<style>`，然后 **return** |
| `video` / `home` | 原样（整套净化，未改） |
| `festival`（活动页） | **不动**（用户只报了番剧 / 国创） |
| 其它 | 什么都不做（ADR 0031 硬约束 1） |

`pgc` 的识别走 `parsePlayPage(url)?.kind === 'pgc'` —— **不写番剧路径正则**。

### 3.4 明确**不做**的（边界，也是"最小作用面"的落地）

- 不调 `ensureAdStyle` / `applyAdClean` / `installAdObserver` / `applyHomeClean`
- 不扫 DOM、不装 `MutationObserver`、不加依赖
- 不加任何新开关（沿用「删除广告」总开关 `adEnabled`）
- 只碰播放器**外层的 toast 容器**，不碰 `.bpx-player-*` 的其它内部节点（ADR 0031）

> ⚠️ ADR 0031 写着"绝不碰播放器内部节点（`.bpx-player-*`、`video`）"。
> 本次是**对那一条的窄例外**：`div.bpx-player-toast-item` 虽带该前缀，
> 但它是 B站 的**通用浮层容器**、不是播放器内核控件；用户报的正是它遮挡画面。
> 例外只覆盖"藏掉带 `PromptBar_container` 的那个 toast"，**不外延**。

## 四、失效模式（**静默**，所以写清复测方法）

若 B站 改掉 `PromptBar_` 前缀：

- 规则**不报错、不告警，只是不再生效**（卡片又回来）
- 复测（番剧页控制台，即本次抓 DOM 的同一探针）：
  ```js
  document.querySelectorAll('.bpx-player-toast-item:has([class*="PromptBar_container"])').length
  // 期望 1；若为 0 而卡片可见 → 前缀变了，改 PGC_PAY_TIP_CSS 里的前缀
  ```
- 这条规则**不进诊断页**（它是纯 CSS、没有"命中数"可观测）——
  这是本文主动接受的代价：与广告清理那套"能报命中/失效"不同，这里只能靠人眼。

## 五、开关行为

- 注入时**幂等**（稳定 id `pluma-pgc-pay-tip`，重复调用不重复 append）
- `adEnabled` 从开 → 关：**立刻摘掉 `<style>`**（`storage.onChanged` 通路，与既有净化开关一致），
  页面恢复原样，不需要刷新
- 关 → 开：再注入

## 六、验证

- 单测 18 条：选择器作用面 4 / 注入闸门 5 / 幂等与可撤销 5 / 入口接线 4
- 反例 3 条：去掉闸门 → video/festival/home+other 3 红；去掉幂等判断 → 重复注入红；
  换成裸选择器 → 选择器 3 红
- ⚠️ **真机未验证**：需重载扩展后打开任一 `ep`/`ss` 页确认卡片消失，
  且**正常 toast（如切清晰度）仍在**。
