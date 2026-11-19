# ADR 0043：诊断页重构为概览卡 + 分组 + 二级日志页，导出升级为日志 v2

- 日期：2026-11-20
- 状态：**已采纳**（8 项决策全部确认；第 8 项「写入点扩充范围」按保留策略收口）
- 相关：[ADR 0033](./0033-panel-first-interface.md)（面板优先）、[ADR 0037](./0037-panel-material.md)（材质配方）、[ADR 0042](./0042-explain-cdn-hit-rule.md)（CDN 判据可解释）
- 影响面：`entrypoints/content-panel.content.ts` → `src/content/panel/*`、`src/core/diagnostics/*`、`src/shared/types/diagnostics.ts`、`src/platform/storage/diag-store.ts`、`src/platform/diagnostics/*`、DNR / 更新 / 账号等写入点；**不新增权限，不改业务取流行为**

---

## 一、背景：三个各自成立、合起来把排障变成猜谜的问题

1. **主界面无分层**。诊断浮层把 sub-bar、tipFor、本次加载、页内净化、自检信息、
   诊断日志、导出全部平铺成同一种 11px 行；用户 2 秒看不出「严不严重、先看哪」。
2. **日志既短又会整段丢**。`diag()` 是「读整数组 → push → 写回」，`incognito: "split"`
   下普通 / 无痕两个 SW 共享 `storage.local`，并发写互相覆盖：实测 5 页面各 6 条
   共 30 条只落 6 条（丢 24 条）。30 条缓冲也装不下「出问题前那段时间」。
3. **导出对人和 AI 都不友好**。旧 JSON 只有 8 个平铺字段，日志无等级 / 无来源，
   定位信息与主日志互相挤掉，过滤条件与配置快照都不在文件里；拿到包还得跨字段拼时间线。

## 二、决策

### 2.1 信息架构与视觉

主界面固定八段：返回栏 → 健康概览卡（正常 / 需处理 / 异常 / 未知四指标，可点跳对应分组）
→ 一句 `tipFor()` 结论 → 分组卡「本次播放」→ 分组卡「净化状态」→ 分组卡「环境自检」
→ 日志摘要条（E/W/I 计数 + 二级入口）→ 导出与口径。**详细日志不再在主界面铺开**；
二级 `logViewer` 提供过滤芯片、来源下拉、搜索、就地展开与三态空态。

三态一律正向白名单：`ok === true` → good，`ok === false` → bad，
`ok === undefined` 或任何未知值 → unknown；未知绝不并入 good。
状态用**颜色 + 文字徽章 + 左侧 3px 色条**三重编码，不靠单一颜色通道。
新类全部 `diag-*` / `diag-log-*`，唯一定义处是 `sidebar.ts` 的 `PANEL_CSS`。

### 2.2 导出 v2

单文件 JSON，`schema: 2` / `kind: 'pluma-log-export'`，顶层 12 个字段固定：
`schema`、`kind`、`exportedAt`、`version`、`readIntegrity`、`summary`、`exportScope`、
`configuration`、`timeline`、`logs`、`diagnostics`、`notes`。
`timeline` 合并日志 + 加载事件 + trace + echo 按 `at` 升序，E/C 附前后文条数；
`notes` 写死三条口径声明（只记有观测项、零异常≠全正常且 500 条环形、已脱敏无凭据）。
所有自由文本过 `core/diagnostics/export-model.ts` 的 `redactForExport()`，逐字段挑、**禁止对象展开**；
`describeLogsError()` 白名单原样保留，`err` 绝不 `String(e)`。

### 2.3 日志保留

`DIAG_LIMIT` 30 → 500，新增 `DIAG_DETAIL_MAX = 600`；`diag()` 写自己的
`pluma:diag:<instanceId>`，旧 `pluma:diag` 只读兼容；`readDiag()` 用 `get(null)`
列举所有实例 key + 旧 key，按 `at` 归并、**复合键 `from|at|step|detail` 去重**
（同毫秒不同 step 合法），`slice(-500)` 后时间正序返回。对外签名与 `catch → []` 语义不变；
`diagChain` / `traceChain` / `withTimeout` / 3000ms 超时防悬挂一律不动。

### 2.4 写入点与脱敏

写入点扩充分三档：P0 DNR 六处规则装载与数量变化；P1 更新检查的 outcome / reason；
P2 账号 / 清理 / 心跳 / 统计 / 标签页。`page/quality` 高频日志按标签页对连续相同 note 去重。
新点只记 count / 枚举 / 比较结果，PII 只留掩码；写入侧与导出侧共用 `redactForExport()` 纪律。

## 三、理由

- **HyperCeiler**：分类摘要先于明细、错误上下文随手可得，所以概览卡四指标 + E/C 前后文。
- **Halcyon**：`sourceGroup` 与等级徽章 + 口径声明，所以日志按来源分组、等级双重编码、
  `notes` 明说「零异常不代表全正常」「未知不猜测」。
- **Bettbox**：卡片材质与留白分组，所以 `.diag-group` 复用 `.unlock-card` 的
  `--pluma-card` + 发丝描边，不叠第二层材质；蓝只给「当前 / 可执行」，不给状态。
- 分 key 而不是加大单 key：扩容只能延后覆盖，**分 key 才消除跨实例覆盖的成因**；
  读侧合并让历史日志不丢，旧 key 只读让升级不制造断点。
- 导出 v2 用 `schema` 而非另起文件：AI 与脚本已基于 JSON，单文件不引入新依赖 / 权限。

## 四、后果与已知项

- 新类名契约登记在 `tests/unit/design/ui-class-contract.test.ts`；`.diag-facts` /
  `.diag-ad-facts` 的隔离保留，既有定位测试不改判据。
- 导出形状守卫升级到 v2（固定 12 键 + schema + 文件名 `pluma-log-<时间戳>.json`），
  并保留「原始输入带凭据、导出里一个都不留」的自担保测试。
- 改了 `src/platform/http/dnr.ts` ⇒ 必须重跑两个 DNR 回归脚本
  （`run-q2-auto` 与 `dnr-disable-clears-tab-rules`），单测测不到 DNR 行为。
- **活动页（festival）埋点（后续补齐，commit `7100095`）**：本 ADR 初版时 festival 的
  `firstWave` / `lastRespCode` / `gateTimeouts` 只写 `window.__PLUMA_FESTIVAL__`，
  诊断日志看不到。后续新增 `festivalPost()` 上报 + `describeFestivalStage()` 文案 +
  `diagnostic-routes` 路由，三个关键节点（响应码 / 首波来源 / 门控超时）进统一日志。
  仅记枚举与数字，不含 URL 或响应体。
- **postMessage 广播签名响应体（后续修复，commit `7100095`）**：原本四条
  `playurl-raw` / `pgc-takeover-ok` / `pgc-playview-stream` 经 `postMessage(payload,'*')`
  把含 `upsig`/`uparams` 的完整响应体广播给同页脚本。后续在发送前经
  `sanitizeForCapability()` 剥掉所有直链字段，只留 `capabilityOf` 需要的画质能力字段
  （已确认能力计算不读 `base_url`）；**页面自身拿到的原始响应不变**，播放不受影响。
  原"本 ADR 不处理"的表述已作废。
- 8 项决策全部确认，实施按 T01 → T02 → T03 → T04 → T04.5 → T05 顺序完成并全量验证；
  上述两项后续修复同样全量验证通过（21/21）。
