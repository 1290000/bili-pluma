# ADR 0048：面板入口扩到 `space.bilibili.com`（UP 主主页 / 动态 / 投稿 / 合集）

- 日期：2026-11-28
- 状态：已采纳
- 相关：[ADR 0033](./0033-panel-first-interface.md)（面板为主入口）、[ADR 0031](./0031-page-level-visual-cleanup-boundary.md)（页内清理边界）

---

## 一、现场

用户真机反馈：**UP 主主页 / 动态页 / 投稿页 / 合集页的左侧都看不到扩展的贴边条**，
而这四个页面的地址都在 `space.bilibili.com`：

| 页面 | 典型 URL |
| --- | --- |
| UP 主主页 | `https://space.bilibili.com/<mid>` |
| 动态页 | `https://space.bilibili.com/<mid>/dynamic` |
| 投稿页 | `https://space.bilibili.com/<mid>/video` |
| 合集页 | `https://space.bilibili.com/<mid>/lists`、`/channel/collectiondetail?sid=…` |

实测确认（用户自己的标签页 `space.bilibili.com/80304/lists`）：页面里
**没有 `#pluma-panel-host`**。

## 二、根因

不是样式问题，是**根本没有注入**。

`entrypoints/content-panel.content.ts` 的 `matches` 只登记了三个域：

```
*://www.bilibili.com/*   *://live.bilibili.com/*   *://search.bilibili.com/*
```

`space.bilibili.com` 是**独立子域**（与 `search` 同理）。Chrome 按 manifest 的
`matches` 决定往哪些文档注入 content script —— 没登记就没有脚本、没有宿主节点，
贴边条自然"消失"，而且**构建不报错、单测也不会红**。

`scripts/check-page-gate.mjs` 的规则 2c 逐项对账 `matches`：三个域是它当时
登记的"全集"。也就是说这条缺口是**判据本身写少了**，不是实现漂移。

## 三、决定

在 `matches` 里增加第四个域：

```ts
'*://space.bilibili.com/*'
```

同时把 `check-page-gate.mjs` 的 `requires` 扩充为四项 —— 判据与实现必须一起改，
否则下一次有人删掉这一项，没有任何检查会发现。

### 边界（刻意压到最小）

- **只注入面板**（静息贴边条 → 展开面板）。不跑净化、不碰取流、不发请求、不扫 DOM。
- 非播放页的 Tab 行为**沿用现有逻辑**：画质 Tab 在非播放页走
  「非播放页不渲染解锁卡/线路」那套判据（`buildQualityView` 的 `pageKind !== 'play'` 分支），
  一个字不改。
- 动态 / 投稿是前端路由（pushState），**不重新注入**；贴边条在首次注入后常驻，
  路由切换不丢（与 www 站内 SPA 同一机制）。

## 四、替代方案与否决理由

| 方案 | 否决理由 |
| --- | --- |
| 用 `*://*.bilibili.com/*` 全站通配 | 注入面过大：所有子域（含活动、游戏、开放平台等）都会挂一个 UI。规则 2c 会把它判成"扩大注入面"而红，且这是**能力**上的扩张，不是本需求需要的 |
| 让用户去 www 域名下中转 | 这四个页面只有 space 域有；"请换个页面用"不是解决方案 |
| 在每个子页面单独写精确路径 | 投稿/合集/动态的路径形态会随 B站 改版变，精确路径会**再次静默失效**；按**域**登记才是稳定判据（与 `search` 同一条先例） |

## 五、判据与验证

- `check-page-gate.mjs` 规则 2c：`content-panel.content.ts` 的 `requires` 必须含四个域；
  有未登记项 → 报"未登记的域"；缺项 → 点名缺哪个（含"缺 space → UP 主四类页面没有面板入口"）。
- 本 ADR 补记后，`page-gate` 必须仍然全绿，且 `verify` 全量 21 项通过。
- 真机复测（用户）：UP 主主页 / 动态 / 投稿 / 合集四类页面的左侧应出现贴边条，
  点击可展开面板；「画质」Tab 在非播放页应显示非播放页态的说明，而不是空卡。
