# AGENTS-TOOLS.md —— 脚本与工具清单（**唯一权威位置**）

> 本文件回答一个问题：**「我要做 X，该跑哪个命令？」**
> 规则本体在 [AGENTS.md](./AGENTS.md)；这里只做「场景 → 命令」的索引，**不复述规则**。
>
> ⚠️ **为什么单独成文件**：2026-10-30 发现 `reload-extension.mjs`（能自动重载扩展）
> 在 `AGENTS.md` 里**一次都没被提到**，只躺在 `docs/guides/browser-skill-setup.md` 里，
> 结果**团队里没人记得它存在**，每次都手工去点「重新加载」。
> 根因不是文档太长，是**清单不完整**。所以本文件的存在意义是：**让每个工具都有且只有一个登记处。**
>
> 完整性由 `scripts/check-tools.mjs` 强制：仓库里每个 `scripts/`、`poc/` 下的可执行脚本
> 都必须在本文件出现，否则 `verify` 变红。

---

## 0. 最常用的五条（先看这里）

| 我要… | 命令 | 需要登录态 | 副作用 |
| --- | --- | --- | --- |
| 跑全部检查 | `node scripts/verify.mjs` | ❌ | 无 |
| 只改文档后快查 | `node scripts/verify.mjs --fast` | ❌ | 无 |
| **改了 `src/` 后重载扩展** | `node poc/probe/reload-extension.mjs --no-build` | ❌ | ⚠️ **会关掉并重启浏览器** |
| 读扩展状态 / 拨总开关 | 见 [bsk-page-bridges.md](./docs/guides/bsk-page-bridges.md) | ✅ | 需 bsk daemon |
| 抓真实播放轨道 | `node poc/probe/probe-logged-in.mjs` | ✅ | 无 |

> ⚠️ `reload-extension.mjs` 会**强制结束 Edge 再重启**（`Preferences` 只有退出后才能改）。
> 有未提交的表单 / 正在上传的东西时**不要跑**。重载可能换扩展 ID，
> 脚本会自动搬运 `Local Extension Settings/<id>/`，但**跑完要确认凭据还在**。

---

## 1. 检查类（`scripts/`，全部不需要登录态）

| 命令 | 查什么 | 何时必须跑 |
| --- | --- | --- |
| `node scripts/verify.mjs` | **全部 20 项** | 任何改动交付前（`--help` 看清单） |
| `node scripts/verify.mjs --fast` | 只跑文档与静态项 | 只改 `docs/**`、`*.md` |
| `node scripts/check-messages.mjs` | 消息类型白名单（**漏处理不会编译报错**） | 改 `src/shared/types/messages.ts` |
| `node scripts/check-patch-scope.mjs` | 四类响应体改写的授权与常量对账 | 改 `main-world.js` 的改写常量 |
| `node scripts/check-boundaries.ts` | 依赖方向（抓动态绕过） | 改 `core/`、`shared/` |
| `node scripts/check-page-gate.mjs` | 「这是不是播放页」判据只走 `parsePlayPage()` | 改 popup / `tabs.handler.ts` / `page-state-client.ts` |
| `node scripts/check-secrets.mjs` | 测试账号标识 / 凭据形态 / **取流签名 `upsig`** | 提交前（pre-commit 自动跑 `--staged`） |
| `node scripts/check-secrets.mjs --all` | 同上，**含被 `.gitignore` 忽略的文件**（会区分「已入库」与「仅本地」） | 收工前 / 想确认本地抓包没漏出去 |
| `node scripts/check-secrets.mjs --history` | 同上，**扫提交历史**（增量，约 1s；全量 29s） | 发版前（`package.mjs` 的 G6.5 门自动跑） |
| `node scripts/check-secrets.mjs --history --full` | 同上，**强制全量**（不信水印） | 怀疑水印失效 / 刚 rewrite 过历史 |
| `node scripts/check-artifact.mjs` | 产物与源码一致性 | 改 `package.mjs` 或发版 |
| `node scripts/check-docs.mjs` | 文档死链 / 篇幅上限 / 章节连号 / 换行符 | 改任何 `docs/**`（`verify --fast` 已含） |
| `node scripts/check-workflow-logs.mjs` | CI 日志泄露（只抓 `set -x` / `printenv` 这类必泄露写法） | 改 `.github/workflows/**`，**仍须人工过每个打印点**（§4.3） |
| `node scripts/check-design-imports.mjs` | `core`/`shared` 不许引用 `@design/*` | 改视觉令牌或 `tokens.css` |
| `node scripts/check-css-tokens.mjs` | `var(--xxx)` 引用的变量必须在 `tokens.css` 或本文件里定义（**带 fallback 的也查**） | 改任何 `.css`，或改 `tokens.css` |
| `node scripts/check-tools.mjs` | **本文件自身的完整性**（每个脚本都要有登记处） | 新增/删除任何 `scripts/`、`poc/` 脚本 |
| `node scripts/check-adr-refs.mjs` | 代码注释里的 ADR 编号必须真实存在 | 新增 ADR、改 ADR 编号、或大量改注释 |
| `node scripts/check-doc-sections.mjs` | 文档里「AGENTS.md §N」的章节与**条目**引用必须真实存在 | 改 `AGENTS.md` 的章节结构、或改文档里的跨章引用 |
| `node scripts/check-required-files.mjs` | §4.1 四个必读文件存在，且关键导出/结构仍在 | 改 `routes.ts` / `messages.ts` / `tokens.css` / `dnr.ts` |
| `node scripts/check-dnr-regression.mjs` | 改 `dnr.ts` 后两个 DNR 脚本的回归凭据齐全且未过期 | 改 `dnr.ts`（跑完两个 DNR 脚本后自动通过） |
| `node scripts/check-rule-map.mjs` | 规则-保障对照表里提到的检查名真实存在 | 改 `AGENTS-RULES.md` §3 的对照表 |
| `node scripts/check-ad-selectors.mjs` | **广告判据与 JS 预筛是否同源**（每条判据的叶子都必须在预筛里） | 改 `src/content/site-clean/ad-selectors.ts` 或任何 `--pluma-ad-card` 判据 |
| `node scripts/loc.mjs` | **行数统一口径**（见 §5） | 想知道文件多长时 |

---

## 1.5 生成类（`scripts/`，构建期跑，结果要入库）

| 命令 | 生成什么 | 何时必须跑 |
| --- | --- | --- |
| `node scripts/gen-contributors.mjs` | `src/generated/contributors.ts`（面板「关于」Tab 的贡献者清单） | 发版前。**必须在干净网络下跑**：它调 GitHub `contributors` 接口，失败时不改文件并返回非 0 |

> 为什么不放在运行时拉：GitHub 未认证配额 60 次/小时且**按出口 IP 共享**，而贡献者名单
> 不是实时数据。名单过期几周不影响任何功能，见 [ADR 0036](./docs/decisions/0036-auto-update.md)。

---

## 2. 真机验证类（`poc/verify/`，多数不需要登录态）

| 命令 | 查什么 | 何时必须跑 |
| --- | --- | --- |
| `node poc/verify/run-q2-auto.cjs` | **DNR 并发安全**（约 3 分钟） | **改 `src/platform/http/dnr.ts` 必跑** |
| `node poc/verify/dnr-disable-clears-tab-rules.cjs` | 关开关后两类规则清零（约 15 秒） | **改 `dnr.ts` 必跑（与上一条一起）** |
| `node poc/verify/dnr-updatesessionrules-atomicity.cjs` | `updateSessionRules` 组合形式原子性 | 改 DNR 规则写法 |
| `node poc/verify/dnr-atomicity-sampler-selftest.cjs` | 上一项的采样器可信性自检 | 同上 |
| `node poc/verify/run-p0.cjs` | P0 阶段基线 | 追溯历史用 |
| `node poc/verify/check-urlfilter.cjs` | `urlFilter` 写法 | 改规则条件 |
| `node poc/verify/t3-loading-trace-console.cjs` | **真实 content script 的隔离世界能不能读到页面媒体请求**（PCDN 诊断的地基，约 40 秒） | 改 `src/content/isolated/loading-trace.ts` 或换 WXT/浏览器版本后。⚠️ 需要临时把 `[pluma-t3]` 探针加回采集器（脚本头有说明） |

> **两个 DNR 脚本必须一起跑**（`AGENTS.md` §4.3）——它们测的是不同东西，缺一不可。
>
> ### ⚠️ 每次改完 `dnr.ts` 都要**两个一起重跑**，不是"这个会话跑过一次就行"
>
> 跑完会在 `.tmp/dnr-regression-stamp.json` 写一条指纹（`dnr.ts` 的内容哈希）。
> `verify` 的 `dnr-regression` 项比对**当前文件指纹**与戳里的指纹：
> 对不上 = "改了但没重跑"，**直接判红**。
>
> **所以真实体验是**：改一行注释也会让戳失效，必须再花 3 分钟重跑。
> 这**不是** bug，是这条判据的全部意义 —— 防的是"改了代码却拿上一次的结果充数"。
> 2026-11-11 有人误以为戳坏了，实际是改完注释没收尾。
>
> **正确收尾顺序**：改完 `dnr.ts` → `pnpm build` → 两个脚本都跑 → 再跑 `verify`。
> （脚本读的是 `.output/chrome-mv3`，**不 build 就是拿旧产物测新代码**，会全红且看起来像环境问题。）

---

## 3. 真机探针（`poc/probe/`，需要登录态 / bsk）

| 命令 | 用途 |
| --- | --- |
| `node poc/probe/reload-extension.mjs --build\|--no-build\|--dry-run` | **重载扩展**（改了 `src/` 之后）。先 `--dry-run` 看计划 |
| `node poc/probe/probe-logged-in.mjs` | 用日常 profile 抓真实轨道 |
| `node poc/probe/verify-pgc-by-snapshot.mjs <session-id>` | **判播放完整性**（passive read，跨 bsk 版本可用） |
| `node poc/probe/probe-pgcpatched-timing.mjs <sid> <ep>` | `pgcPatched` 的到达时机（ADR 0030 前提验证） |
| `node poc/probe/probe-pgc-guard-paths.mjs <sid> <tab> <ep>` | 刷新护栏四条路径回归 |
| `node poc/probe/probe-pgc-path1-strict.mjs <sid> <ep>` | 只构造 `still-truncated` 裁决轮（路径 1 严格版） |
| `node poc/probe/probe-pgc-layer2-chain.mjs <sid> <tab> <ep>` | 第二层清缓存 → 第三层的完整链路 |
| `node poc/probe/read-diag.cjs` | 读产品自己写的 `pluma:diag` 日志 |
| `node poc/probe/tail-diag.cjs [n]` | 同上，但只看**最后 n 条**（扫真机最近的 `probe/` / `login/open` 记录） |
| `node poc/probe/heartbeat-check/verify-heartbeat-key.cjs` | **某 storage 键到底写没写过**（直接读 LevelDB 原始字节 + 三个对照组，只读） |
| `node poc/probe/popup-inspect.mjs` | 读 popup 状态 |
| `node poc/probe/probe-streaming-status.mjs <sid> <tab>` | **测 background SW 的消息通道**（见下） |
| `node poc/probe/setup-profile.mjs` | 准备测试用 profile |
| **`node poc/probe/pcdn-diag/probe.mjs`** | **PCDN 诊断的前置探针**（约 2 分钟）：抓 20 个热门视频的**候选 host 全集**（落 `poc/probe/result-pcdn-diag.json`）+ 验 isolated world 能不能看见页面媒体请求。改 `classify.ts` 的域名判据或 `loading-trace.ts` 的采集判据后重跑；结论见 `poc/probe/pcdn-diag/REPORT.md` |
| **`node poc/probe/bsk-eval.mjs <sid> <tab> <expr-file> [context] [expectJson]`** | **所有 `bsk evaluate` 都必须用它**（见 §3.1） |

### 3.1 ⚠️ 所有 `bsk evaluate` 都该走 `bsk-eval.mjs`（2026-11-11 实测踩坑）

**在 pwsh 里直接传表达式给 `bsk evaluate`，必然失败。**

```powershell
# ❌ 这些全部失败（括号/引号被 PowerShell 参数解析吃掉）
bsk evaluate --session <sid> --tab-id <tab> "(async () => { ... })()"
bsk evaluate --session <sid> --tab-id <tab> -- (async () => { ... })()
```

实测遇到的四种报错（都是同一个根因）：

```
error: unexpected argument '.map(a' found
evaluate threw: SyntaxError: missing ) after argument list
evaluate threw: SyntaxError: Invalid or unexpected token
evaluate threw: SyntaxError: Unexpected token '<'      ← 相对路径打到页面域名
```

**`bsk evaluate` 没有 `--stdin`，也没有 `--file`**，表达式只能走位置参数。

**0.5.0 起（2026-11-15 迁移）还有一条硬要求**：`evaluate` 是"任意脚本"，
不属于 target policy 放宽的那一档，所以**必须**给 `--context`（`open`/`sync` 返回的 `ctx`），
并且二选一：

| 给什么 | 语义 | B站页可用？ |
| --- | --- | --- |
| `--observation <id>` | 整页一次性**严格**观测 | ❌ 页面一变就 `document_changed` |
| `--expect '<facts>'`（省略 observation） | 只校验声明的几条事实，其余随便变 | ✅ |

本项目所有探针都跑在持续变化的 B站页上 ⇒ **一律用 `--expect`**。
包装脚本已按此改好（默认事实 `body exists`，第 5 个参数可覆盖）。

**正确形态**：用 `poc/probe/bsk-eval.mjs`，它把表达式作为**单元素 argv** 传给
`execFileSync('bsk', [..., expr])` —— **不经过任何 shell 解析**。

```bash
# 1) 表达式写进文件（文件里可以随意写括号引号，不用转义）
# 2) 用包装脚本调（context 从 `bsk open`/`bsk sync` 的 ctx 取）
node poc/probe/bsk-eval.mjs <session> <tabId> <expr-file> c1
# 需要校验业务事实时再给第 5 个参数：
node poc/probe/bsk-eval.mjs <session> <tabId> <expr-file> c1 \
  '[{"target":"video","field":"exists","equals":true}]'
```

> ⚠️ 漏了 `context` 的报错是 `This action requires a valid control context from cooperate sync`，
> **看起来像权限问题，其实是参数缺失**。

**为什么放在 `search-identity/` 却要给所有人用**：它本来就是通用的，
最初为搜索取证写的。**路径不好记的话记住"`bsk-eval.mjs` + 三个参数"即可**。

> 同类坑在 `docs/guides/browser-skill-setup.md` §7 也记过一次（shell 转义），
> 但那条只说了"注意引号"，**没给可用方案**。本节给的是方案。

### 测 background SW 的消息：为什么必须走 content 桥

`node poc/probe/probe-streaming-status.mjs` 是**本项目第一套能自己测 SW 消息的手段**。

| 发送方 | 能不能 | 为什么 |
| --- | --- | --- |
| 页面主世界（`bsk evaluate` 默认） | ❌ | 没有 `chrome.runtime` |
| popup（`chrome-extension://`） | ❌ | bsk 沙箱按 URL 白名单拒绝 |
| **background SW 自己** | ❌ | Chrome 不派发给发送者自己 → 恒报 `Receiving end does not exist`（**这是预期，不是 bug**） |
| **content script** | ✅ | **唯一可达的第三方上下文** |

**所以：不要要求用户开 console 去测消息。** 已有桥，自己测。

> ⚠️ **`undefined` 与"报错"是两种不同故障，别混**：
> - `Receiving end does not exist` → 没有接收方
> - **`undefined`（不报错）** → 消息派发了，但应答没接上
>   → **先怀疑「浏览器跑的是旧代码」**，读 `pluma:build-proof`（见 §5）

> ⚠️ **读页面状态必须用 `async IIFE` + 内部 `await` 再 stringify**。
> 直接 stringify 一个 Promise 会得到 `{}`，而 `bsk evaluate` **exit 0** ——看起来完全"成功"。
> 踩过的坑：[bsk-page-bridges.md](./docs/guides/bsk-page-bridges.md)。

---

### 3.2 归档探针批次（`poc/probe/<批次>/`，**不日常跑**）

一次取证会留下几十个一次性探针（`feed-cover/` 一个就 72 个），逐个登记会把本文件
写成文件清单 —— 而它存在的意义是「我要做 X → 命令」。所以 `check-tools` 允许
**按目录登记**：下表每个目录一行，覆盖该目录下所有脚本（判据见
`scripts/check-tools.mjs` 的 `registrationOf()`）。

| 批次目录 | 用途 | 日期 |
| --- | --- | --- |
| `poc/probe/api-inventory/` | 真实接口盘点：账号职责可配置化的可行性取证 | 2026-11-11 |
| `poc/probe/blocked-by-client/` | 扫码窗「已阻止 / `ERR_BLOCKED_BY_CLIENT`」取证 | 2026-11-15 |
| `poc/probe/bv-and-ui-audit/` | BV 号来源矩阵 + 面板 UI 审计：`classaudit.mjs` 查「DOM 用了但 CSS 没定义」的类名（**日常也能跑**，`verify` 里已由 `ui-class-contract.test.ts` 同源覆盖） | 2026-11-20 |
| `poc/probe/dnr-initiator/` | DNR 能力边界实测（initiator 判定 / 规则行为） | 2026-11-11 |
| `poc/probe/festival/` | 活动专区页 `/festival/*` 接管可行性探针（真机调查 + `nano.createPlayer` 方案 B 验证） | 2026-11-18 |
| `poc/probe/feed-boundary/` | 推荐流分界线：首屏 SSR 批大小是否稳定为 10 | 2026-11-11 |
| `poc/probe/feed-cover/` | 首页封面隐藏取证（含取流身份胶囊不渲染的配对取证） | 2026-11-11 |
| `poc/probe/heartbeat-check/` | 跨分区心跳到底写没写过（读 LevelDB 原始字节 + 对照组） | 2026-11-12 |
| `poc/probe/history-entry/` | 首页「历史」入口结构探测（H4 生死线，全程只读） | 2026-11-11 |
| `poc/probe/incognito-api-probe/` | 无痕分区 API 读翻转探测 | 2026-11-12 |
| `poc/probe/logout-login-round2/` | 孤儿态根因调查（退出登录 → 重登后的残留状态） | 2026-11-12 |
| `poc/probe/s3/` | S3 面板几何实测（尺寸 / 边距 / 层级） | 2026-11-11 |
| `poc/probe/verify-report-2026-11-12/` | 那一轮验收的**工具与原始证据**（`tools/` 下含变异与计数脚本） | 2026-11-12 |
| `poc/probe/verify-task22/` | verifier 独立验收 task-22（三处静默失败）的探针与报告 | 2026-11-12 |
| `poc/probe/verify-task24/` | 独立复核 task-24（心跳探测已开着的 InPrivate 扫码窗口） | 2026-11-12 |
| `poc/probe/verify-task25/` | 独立验收 task-25（`already-open` 走危险色 / 强杀窗口后误判） | 2026-11-12 |
| `poc/probe/verify-task26/` | 独立复核 task-26（`logsMeta` 可信度声明 + 孤儿态自证失效） | 2026-11-12 |
| `poc/probe/verify-task28/` | 独立验收 task-28（`logsMeta` 缺失时诊断页崩渲染） | 2026-11-12 |
| `poc/probe/verify-task30/` | 复核 task-30（守卫补位 + 注释口径 + 源码级断言） | 2026-11-12 |
| `poc/probe/verify-task33/` | 独立复核 task-33（孤儿态主动探测 + 永不静默） | 2026-11-12 |
| `poc/probe/verify-task37-39/` | 验收 task-37 / task-39（文案反转 + 同步孤儿守卫）的变异探针 | 2026-11-12 |
| `poc/probe/verify-task46/` | 验收 task-46（权限 `false` 不建窗 + `assumed` 不冒充成功） | 2026-11-12 |

> ⚠️ **往上面这些目录里加新脚本不必改本文件**（整批已登记）；
> **新建一个批次目录则必须在这里加一行**，否则 `check-tools` 变红 ——
> 这正是 2026-11-20 修掉的那个盲区（旧实现只扫一层，`pcdn-diag/probe.mjs`
> 之类的子目录脚本会**绕过闸门**，而检查仍打印"全部有归属"）。

### 3.3 PGC 同步注入 / 番剧进度探针（2026-11-18）

一次取证留下的 6 个脚本，跑在番剧页上。结论见
`poc/probe/pgc/REPORT-sync-callback.md` 与 [ADR 0019](./docs/decisions/0019-pgc-async-playurl-injection.md)
的「2026-11-18 归因更正」。

| 脚本 | 用途 | 用法 |
| --- | --- | --- |
| `poc/probe/pgc-sync-inject.cjs` | **在 `createPlayer` 返回前同步替换 PGC 取流回调**。四模式对照：`stub`（记录 params 后抛错，证明回调是否被调用）/ `raw`（返回接口扁平 json）/ `wrapped`（`{data:{code:0,data:{durl}}}`）/ `merged`（按 SSR 骨架合并）。`KEEP=1` = 只换函数字段、保留 `requestConfig` 原对象 | `MODE=stub POC_TARGET=<番剧 URL> POC_HEADLESS=1 node poc/probe/pgc-sync-inject.cjs`；`KEEP=1` 同法。产物 `result-pgc-sync-<mode>[-keep].json`（**不入库**，可能含未脱敏数据） |
| `poc/probe/pgc-facts.js` | 一屏读出 SSR `__playinfo__.result` 关键字段 + `__PLUMA_PGC__` 埋点 + `<video>` 状态 | `node poc/probe/bsk-eval.mjs <sid> <tabId> poc/probe/pgc-facts.js <ctx>` |
| `poc/probe/pgc-login-state.js` | 登录态 / 会员字段 / 主世界与 PGC 埋点是否在岗（判断"是不是登录态、扩展有没有装"） | 同上 |
| `poc/probe/pgc-episodes.js` | 列 season 的分集元数据（id / badge / 时长），用于挑"免费集 vs 会员集"做对照 | 同上（先 `bsk` 打开番剧页） |
| `poc/probe/pgc-playurl-progress.js` | 直接调 `/pgc/player/web/playurl`，**验证响应里有没有 `last_play_time` / `last_play_cid`**（番剧进度来自 SSR `watch_progress`，不是这个接口） | 同上 |
| `poc/probe/pgc-seed-cache.js` | 按产品自己的 `sessionStorage` 格式（`pluma:pgc-vi:<cid>`）写入扩展账号完整流，用于**强制走产品注入路径**观测进度是否回拽 | 同上 |

> ⚠️ 复用提醒：`pgc-sync-inject.cjs` **必须 `KEEP=1`** 才有意义 ——
> 整体替换 `config.requestConfig` 会丢掉 `reqHttpPlayUrlInfoScope`，回调 `cbHits=0`
> 且**静默失效**（播放器回落到 `enabled:false` 的 `/pgc/player/web/v2/playurl`，无报错）。
> 上面 6 个是**一次性取证脚本**：结论已写进 ADR 0019 与报告，日常不需要跑。

---

## 4. bsk（browser-skill）专用

| 事项 | 位置 |
| --- | --- |
| 本机配置、**版本锁 0.3.3（不要升 0.4.x）**、能力边界 | [browser-skill-setup.md](./docs/guides/browser-skill-setup.md) |
| 读扩展状态 / 拨总开关（页面桥用法） | [bsk-page-bridges.md](./docs/guides/bsk-page-bridges.md) |

**每次调用都必须先设环境变量**：

```powershell
$env:BSK_HOME = "C:\Users\i1290\.bsk"; $env:BSK_AUTO_START = "0"
$env:PATH = "C:\Users\i1290\.local\bin;" + $env:PATH
```

- daemon 用 `run_in_background` 起，**不要起第二个**（会撞 `daemon.lock`；进程名不叫 bsk，`Get-Process *bsk*` 看不到）
- 活动 home 是 `~/.bsk`，不是 `.bsk-agent`
- `doctor` 的 `auto-update` 行可能提示可升级 —— **前台启动的 daemon 不会自动装**。
  别单独跑 `bsk update`：它只升 CLI、扩展不动 ⇒ `doctor` 会把 `--expect` / `read` 标成
  `unavailable`。**两端必须一起升**（做法见 `docs/guides/browser-skill-setup.md` 的「迁移记录」）。
- ⚠️ **shell 语法要看是谁在用**（2026-11-15 实测校正，旧版那条已作废）：

  | 谁 | 可用 shell | 写什么语法 |
  | --- | --- | --- |
  | **Agent** | WorkBuddy 自带 PortableGit bash（`GNU bash 5.3.15`） | **优先 bash**：`export PATH=…`、`/c/Users/…` 都能跑 |
  | **人手动开终端** | 只有 Windows PowerShell **5.1**（`5.1.26100.9818`，Desktop） | 别用 7 才有的语法 |

  系统里**没有**独立安装的 Git for Windows，也**没有** `pwsh` 7。PowerShell 5.1 下
  `??`、三元 `?:`、`&&` / `||` 管道链**会直接解析报错** —— 这不是命令写错，是版本没有。

---

## 5. 环境与口径（踩过的坑，别重踩）

| 坑 | 正确做法 |
| --- | --- |
| **`node` 已在 PATH**（`v22.22.2`，指向 WorkBuddy binaries） | 直接用 `node`。旧文档要求"每条 pwsh 先拼 `$env:PATH`"已过时（2026-11-15 校正），别再加 |
| **`npx` 不可用** | 用 `node node_modules/vitest/vitest.mjs run` / `node node_modules/typescript/bin/tsc` |
| **`Get-Content` 数行数少读**（PS 5.1，`main-world.js` 报 2963 / 真值 3804） | 统一用 `node scripts/loc.mjs` |
| **`Get-Content` 读中文乱码**（`閲嶆柊鍔犺浇`） | 读文件用 read 工具；**绝不用 `Get-Content` + `Set-Content` 回写**（会真写坏中文） |
| **PowerShell 内联 Node 脚本的引号转义反复失败** | 写成独立 `.mjs` 文件再 `node` 执行 |
| **临时文件被 lint/prettier 扫到** | 放 `.tmp/`（已在 ignores 里），不要放 `.tmp-xxx/` |

### ⚠️ 真机验证前必须确认「浏览器跑的是这份代码」（2026-11-11，本轮最贵的一课）

**`reload-extension.mjs` 的 `✓ 生效：true` 只证明「主世界脚本在视频页跑起来了」**
（它检查 `window.__PLUMA_MAIN__`，而 `main-hook` 的 `matches` 只含播放页），
**不等于 background SW 是新代码。**

**判据**：读 storage 的 `pluma:build-proof`
- 有值 / `swStartedAt` 接近刚才的构建时间 → 跑的是新代码 → 实验有意义
- **没有 / 很旧 → 跑的是旧 bundle → 所有实验无效**

### 怎么读（**现成的自动化通道，不要问用户开控制台**）

`content.ts` 的 `streaming-probe` 桥已经会带回 `buildProof` ——
它是本项目"确认跑的是哪份代码"的**唯一自动化手段**：

```js
// bsk evaluate 里，在任意 bilibili 页面
(async () => {
  const r = await new Promise((res) => {
    const t = setTimeout(() => res({ jsTimeout: true }), 15000);
    const h = (e) => {
      if (e.data?.__ns === '__PLUMA__' && e.data.type === 'streaming-probe-reply') {
        clearTimeout(t); window.removeEventListener('message', h);
        res(e.data.trace);
      }
    };
    window.addEventListener('message', h);
    window.postMessage({ __ns: '__PLUMA__', type: 'streaming-probe', probeTypes: ['proxy/status'] }, '*');
  });
  return JSON.stringify(r);
})()
```

**返回的 `trace.buildProof` 就是 `{ swStartedAt, probeVersion }`。**

> ⚠️ **桥可能超时**（它要 `browser.runtime.sendMessage` 拿身份，
> background 慢/挂时会挂住）。**2026-11-11 实测两次 15s 超时。**
>
> **超时时的替代判据**（同样硬）：**看产物里独有的字符串有没有出现在页面上**。
> 例如那一轮验 hint 时，面板里出现了只有最新构建才有的新文案
> —— **旧产物不可能有那串字**，这就证明了跑的是新代码。

**若不符**：让用户在 `edge://extensions/` 点一次**「重新加载」**。

> **Edge 对解压加载扩展（`location: 4`）有 Service Worker 代码缓存。**
> `taskkill /F` + 重启浏览器 **清不掉它**，只有扩展页的「重新加载」能清。
>
> **代价实录**：2026-11-11 排查「面板胶囊不渲染」时，因为这个盲区
> 走了三条错路（归因 `incognito:split` / `return true` / listener 结构），
> 2 小时后才发现唯一解法是用户点一下「重新加载」。

---

## 6. 未登记的工具？

`verify` 里的 `check-tools` 会拦住它。**新增脚本必须同时更新本文件**——
这正是 2026-10-30 那次遗漏（`reload-extension.mjs` 没人知道）的防复发机制。
