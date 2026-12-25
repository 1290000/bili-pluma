# AGENTS.md

> 给所有接手本项目的 AI 代理（以及人类开发者）的**强制规则**。
>
> 本文件**不是建议，是约束**。违反其中任何一条，请停下来问，不要自行判断。

---

## 0. 开工前必做（**第一条，比什么都重要**）

**先确认"我是不是在 Pluma 仓库里"。判据是仓库身份，不是路径字符串。**

```bash
git rev-parse --show-toplevel     # 必须能跑通（是 git 仓库）
ls AGENTS.md docs/decisions/      # 必须都存在
grep -q '"name": "bili-pluma"' package.json   # 项目身份（仓库名，不是项目名 Pluma）
```

**三条全部满足 → 开工。任一不满足 → 停下来问用户，不要新建任何文件。**

> ⚠️ **不要用绝对路径做判据**。`pwd == D:\Projects\Pluma` 会在这些正常场景误报：
> `git worktree add ../Pluma-feat-x`、换机器 / 换用户名、macOS/Linux（`~/code/Pluma`）、CI 容器。
> **只要 `.git` + `AGENTS.md` + `docs/decisions/` + name 对得上，在哪里都是正确的仓库。**

> **为什么放最前面**：2026-10-25 一个代理没确认目录，在空目录里重建了整个项目
> （11 处文档冲突、ADR 编号撞车、按已推翻方案写代码），数小时后被整体删除。

## 1. 三分钟认知

**Pluma**（`bili-pluma`）= B站助手 · 画质与净化，纯 MV3 扩展。
**原理**：浏览器全程保持主账号登录；扩展只在**白名单内的取流接口**上，用另一个（大会员）账号的凭据重发该请求。
**不是**破解，不是切 cookie，不是冒充会员。**当前状态**见 [README.md](./README.md) 首屏的 **Release 徽章**（它直接读 GitHub 的最新 tag，不再手写版本号），不要在此维护第二份。

---

## 1.5 先实测，再动手（**优先级仅次于 §0**）

**能实测就不要推理。** 2026-10-26 一轮连续六次"读代码 + 推理"判断根因，每次都被下次实测推翻。
四种典型：报"显示错了"→ 把真实数据喂进真实函数看输出（✗ 推理"可能是 X 的锅"）；
别人能做而我做不了 → 读完那份能工作的实现逐项对照（✗ 在自己代码里找原因）；
API 语义不确定 → 写最小复现脚本（✗ 按名字猜，如 `(dynamic-range)` vs `(video-dynamic-range)`）；
某条数据是否存在 → 抓**当前这个场景**的真实响应（✗ 从别的分 P / 别的样本推断）。

**任何"修好了"的结论，必须附一条能复现旧 bug 的验证**：把关键判断反向改回去，测试必须变红，否则那个测试等于没写。穷举法四步与"会不会翻车"七问 → [docs/guides/methodology.md](docs/guides/methodology.md)。

现成的实测工具与全部脚本命令见 [AGENTS-TOOLS.md](./AGENTS-TOOLS.md)（**脚本清单的唯一权威位置**，不在此重复）。

### ⚠️ 浏览器自动化：CDP 走不通，走扩展

**Playwright/CDP 无法同时拿到「用户登录态」和「调试端口」**（新 profile 没 cookie，带端口又与日常浏览器冲突），所以它**只用于不带登录态的验证**（DNR 规则、扩展加载、SW 生命周期）。**需要真实登录态时用 `bsk`（browser-skill）**：扩展 + 本地 IPC，不占调试端口，直接复用当前 profile。

- 本机配置、版本与能力边界：[docs/guides/browser-skill-setup.md](docs/guides/browser-skill-setup.md)。**当前 0.5.0**（2026-11-15 迁移，0.3.3 已归档为 `.bak`；**0.4.x 全线不可用** —— 它要求整页严格观测，B站 播放页必抛 `document_changed`）。⚠️ **0.5.0 起 `evaluate` 必须带 `--expect` 声明事实**，否则不给执行 —— 写法见 [AGENTS-TOOLS.md](./AGENTS-TOOLS.md)
- **读扩展状态 / 拨总开关**：见 [docs/guides/bsk-page-bridges.md](docs/guides/bsk-page-bridges.md)。⚠️ **必须 `async IIFE` + 内部 `await` 再 stringify** —— 直接 stringify 一个 Promise 会得到 `{}` 且看起来"成功"（实测踩过）。判播完完整性用 `poc/probe/verify-pgc-by-snapshot.mjs`。

---

## 2. 先读什么

**不要按顺序读完 `docs/`（七千多行）。按你要做的事查下表。**

| 我要做什么 | 必读（按序） | 可跳过 |
| --- | --- | --- |
| **任何事**（公共前缀） | 本文件 §0 → §1.5 → **§3** → §7 → §8 | —— |
| **验收 / 复核任何改动**（**不分有无团队**） | 公共前缀 + [review-discipline.md](./docs/guides/review-discipline.md) | 01 / 02 |
| 只有 DSH 团队模式才读 / 新会话组队开局 | 公共前缀 + [team-workflow.md](./docs/guides/team-workflow.md) | 01 / 02 |
| 改 PGC 注入 / 番剧页 | 公共前缀 + §4.3 + [01-architecture](./docs/01-architecture.md) §4 | 02-ui-spec |
| 改 UI / popup | 公共前缀 + §5.3 + [02-ui-spec](./docs/02-ui-spec.md) | 01-architecture |
| 改 DNR / 换 Cookie | 公共前缀 + §4.1 + §4.3 + [ADR 0006](./docs/decisions/0006-no-per-request-nonce.md) + [0029](./docs/decisions/0029-updatesessionrules-atomic-combined-call.md) | 02-ui-spec |
| 只改文档 | 公共前缀 + §6 | 其余全部 |
| 找某个工具怎么用 / 找某条规则在哪 | [AGENTS-TOOLS.md](./AGENTS-TOOLS.md)（脚本）、[AGENTS-RULES.md](./AGENTS-RULES.md)（规则速查） | —— |

**没在表里的情况**：先用 [AGENTS-TOOLS.md](./AGENTS-TOOLS.md) 找工具，再回本表找场景；两处都没有就先报告，不要自己发明。§3 决策的理由在 [docs/decisions/](./docs/decisions/)，选型与目录在 [docs/04-project-structure.md](./docs/04-project-structure.md)。

**关于 [03-open-questions](./docs/03-open-questions.md)**：16 条里 **15 条已定**，只有 Q9/Q14 降级待定。**不要通读**（838 行），查开头摘要或 §0 总览表；已定的结论按其指针去 `docs/decisions/`，不要在这里重新论证。

---

## 3. 不可翻案的决策（12 条）

已定稿。**没有用户明确指示，不得更改、不得"优化"、不得"顺便改进"。**

| # | 决策 | 违规示例（不要做） |
| --- | --- | --- |
| 1 | **纯 MV3 扩展，不做桌面端** | 提议"加个 Rust 后台进程会更稳" |
| 2 | **请求级代理，不切 cookie** | 提议"切一下 cookie 更简单" |
| 3 | **`declarativeNetRequest` 换 Cookie 头，不用 `chrome.debugger`** | 提议"用 debugger 能改响应体" |
| 4 | **主账号不归扩展管理**，就是浏览器当前登录态 | 提议"加个主账号管理页" |
| 5 | **不做伪装的会员标识**，连开关都不放（**唯一例外**见 §5.5 及其列出的各 ADR：只允许改写特定响应体的指定字段，路径与字段边界写在那一节，不在本表复述。**不许按本行举的例子理解范围**） | 提议"让画质菜单看起来正常点"；或往 `PATCH_PATHS` 加新接口 |
| 6 | **不做远程配置**，只本地版本号 + 升级提示 | 提议"加个远程白名单热更新" |
| 7 | **GPL-3.0-only + 第 7 条附加条款** | 提议"换成 MIT 更容易被采用" |
| 8 | **不上架商店**；分发方式见 [ADR 0018](./docs/decisions/0018-ship-built-artifacts.md)（可发 zip，但必须同时提供带源码的版本） | 提议"上架商店能扩大用户量"；或只发 zip 不发源码版 |
| 9 | **v1 只支持 Chrome + Edge** | 提议"顺手适配 Firefox" |
| 10 | **WXT 的 `entrypoints/` 约定** 优先于个人目录偏好 | 提议"把入口改回 `src/content/`" |
| 11 | **用无痕分区（`incognito: "split"`）登录播放账号** —— 推翻原"不支持无痕"（[ADR 0012](./docs/decisions/0012-isolated-window-login.md)） | 提议"直接在普通窗口扫码更简单" |
| 12 | **申请 `cookies` 权限**，仅在扫码登录那一刻读一次播放账号凭据 —— 推翻原"不申请"（[ADR 0008](./docs/decisions/0008-cookies-permission-for-playback-credential.md)） | 提议"从 `document.cookie` 借就够了" |

**认为某条决策有问题**：不要直接改、也不要绕过它写代码，**先说明理由由用户决定**（见 §7）。
ADR 记录"为什么当时这么定"，不是让你重新讨论。

---

## 4. 动手前必须知道的事

### 4.1 Q2 已实测通过 + 四个必读文件

**2026-10-25 实测 DNR 并发安全（180 并发串号 0、残留 0）→ 不需要 per-request nonce。** 规则写法见 §5.4，理由见 [ADR 0006](./docs/decisions/0006-no-per-request-nonce.md)。**不要重新论证。** 目录结构见 `docs/04-project-structure.md` §1；**判断某文件是否存在用 `git ls-files`，不要照那棵树。**

动手前确认这四个文件：

- [ ] `src/shared/constants/routes.ts` —— 路径白名单
- [ ] `src/shared/types/messages.ts` —— 消息类型（⚠️ **漏处理不会编译报错**，靠 `check-messages.mjs` 兜）
- [ ] `src/design/tokens.css` —— 视觉令牌（`core`/`shared` 不许引用 `@design/*`）
- [ ] `src/platform/http/dnr.ts` —— **风险最高，且无法用 Vitest 测**，只能靠 `poc/verify/`

---

## 4.3 触发路由表（**先查表，再动手**）

改完代码先跑 `git diff --name-only` 对照下表（边界见 `node scripts/verify.mjs --help`）：

| 信号（`git diff --name-only` 命中） | 动作 |
| --- | --- |
| `src/platform/http/dnr.ts` | **重跑两个脚本**：`node poc/verify/run-q2-auto.cjs`（并发安全，约 3 分钟）**和** `node poc/verify/dnr-disable-clears-tab-rules.cjs`（关开关后两类规则清零，约 15 秒）。**两个都不需要登录态**；单测测不到 DNR，见 §5.4 |
| `src/content/main-world.js` | `node --check` 它；涉及轨道判定/角标时必须向用户要一次真机日志 |
| `src/shared/types/messages.ts` | 新增类型时单跑 `node scripts/check-messages.mjs` 看白名单（verify 内已含） |
| `entrypoints/content-panel.content.ts`、`src/background/handlers/tabs.handler.ts` | 这两个文件都在回答"这是不是播放页"。**判据只许走 `parsePlayPage()`**，路径字面量只许留在 `video-page.ts` / `routes.ts` / 两个 content 入口的 `matches`；`page-gate` 会红（2026-10-29 加，因番剧页曾被三处正则漏掉）<br>⚠️ 2026-11-10 起 popup **不再判页面**（废除 options + 瘦身为纯开关后它只管一个 storage 开关），守卫从 popup **搬到面板入口** —— 面板是真正决定画质 Tab 行为的地方 |
| `.github/workflows/**` | `verify` 只抓 `set -x` / `printenv` 这类必泄露写法。**`echo "$RESP"` / `cat x.json` / `curl \| jq` 它抓不到** —— 必须**人工过一遍每个打印点**，判据只有一句：「这个响应里有没有属于别人的字段？」（`getUpdates` 有，`getMe` 没有） |
| `docs/**`、`*.md` | `node scripts/verify.mjs --fast` |
| `package.json` 的 `dependencies`/`devDependencies`/`scripts`/`engines`、`eslint.config.mjs`、`wxt.config.ts`，以及其余配置文件（`tsconfig`/`vitest.config`/`vite.config`/锁文件/`.prettierrc*` 等，**完整清单见 `node scripts/verify.mjs --help`**，本表不复述） | **完整** `node scripts/verify.mjs` |
| `scripts/**` 的**检查逻辑**（判据、断言、白名单） | **完整** verify |
| `package.json` 的 `description`/`version` 等**纯元数据**、`scripts/**` 的**用户文案常量** | `--fast` + `node --check` 该文件 |
| 用户说"不生效 / 闪一下 / 偶尔 / 感觉不对" | **停**：先做能产出真实数据的工具，禁止读代码推理（§1.5） |

⚠️ **判不准就按重的跑（完整 verify）**。这是规则的一部分，不是建议 —— 细节判据由你解释、由文件实际性质决定，**不许为了省时间往轻的那档靠**。同样：一处改动涉及多个文件时，取其中**最重**的那档。
**表里没有的情况**：不要自己发明检查项，**先报告**（见 §7）。任何改动的最终门是 §8 清单。

**`--changed` 与这张表的关系**：`--changed` 是**工具替你选档**，只按**文件名**分类，比本表**更保守** —— 本表说「`package.json` 纯元数据可 `--fast`」的那条它做不到，在 `package.json` 上一律退化全量。**这不是错误，是工具的安全余量**（工具选重了不算错，人按表选轻了才算错）。三档耗时与分级见 `node scripts/verify.mjs --help`。

---

## 5. 写代码的硬规则

### 5.1 依赖方向

`entrypoints/* → src/background、src/content → src/core → src/shared`

**反向一律禁止。** `core/` 想用 `chrome.storage`，正确答案是注入接口、实现在 `platform/`。
**强制手段**：ESLint 管静态 import，`scripts/check-boundaries.ts` 抓动态绕过（`(globalThis as any).chrome`），
**两道缺一不可**；原理见 [docs/04-project-structure.md](./docs/04-project-structure.md) §4。

### 5.2 三个"不许"

1. **`core/` 不许出现 `chrome.` / `window` / `document` / `fetch(`** —— 见 §5.1 的两道闸。
2. **不许在 popup 里做长任务**——失焦即销毁。扫码走独立窗口（`chrome.windows.create`）。
3. **不许把凭据下发给 UI**——UI 只能拿到 `AccountSummary`（`src/shared/types/account.ts`，不含凭据字段）。

### 5.3 页内注入

**必须用 Shadow DOM**（`mode: 'closed'`）隔离。**页内注入 UI 一律 `@ui-kit`（Preact）+ closed Shadow**，业务 / 取流 / 播放器仍纯 DOM 不动；
`@ui-kit` 是叶子层：只 import `preact` 与自身，不得 import `@core/@shared/@platform/@content`，业务层也不得反向 import 它（[ADR 0056](./docs/decisions/0056-ui-kit-and-preact-in-page-ui.md)）；
样式只进 shadow；用到的 `--pluma-*` / `--mui-*` 令牌必须注入 shadow root——**CSS 变量不穿透 shadow 边界**（顶栏 shadow 只用 `--mui-*`）。

### 5.4 DNR 相关

- 所有 DNR 代码只在 `src/platform/http/dnr.ts`；它导出的函数分四组（装/删/自愈/只读诊断），
  各有用途。⚠️ 曾写「只对外暴露 `withCookieFor()`」——**那函数从不存在**，是 ADR 0006 之前的残留。
- **按白名单路径各建一条常驻 session 规则，不带 nonce**；不要每请求 add/remove，也不要规则 ID 池（[ADR 0006](./docs/decisions/0006-no-per-request-nonce.md)）。
- 必须实现总开关 + SW 启动自愈重建，否则凭据失效时所有 playurl 一起变未登录。
- `/ogv/player/playview` 是 **GET**，但**绝不能进 DNR 白名单**：换了 Cookie 之后服务端
  返回的流形态从「durl 4 组 × 6 分钟」变成「完整集 dash」，而播放器已按 durl 分支准备好 →
  **灰屏**（两次实测）。正确做法是主世界拦它的响应换流（[ADR 0023](./docs/decisions/0023-intercept-playview-durl-swap.md)）。
  ⚠️ 本行曾写「它是 POST、csrf 在 body 里，DNR 改不了」——**方法就写错了**，而且那个理由
  会把人引向"改成 JS 重建请求"的错路。2026-10-28 审查更正。

### 5.5 响应体改写范围（决策 5 的例外边界）

`src/content/main-world.js` 有**五类响应体改写**（ADR 0013 / 0017 / 0021 / 0023 / 0038），另有两类不碰页面响应的改写（ADR 0022 隐藏 DOM、ADR 0020 注入 SSR）。**各带一个 ADR + 一个常量，不许合并**；**加路径或主机 = 扩大越权，先改 ADR 再改代码**：

| 常量 / 函数 | 改什么 | 授权 |
| --- | --- | --- |
| `PATCH_PATHS` | 会员字段伪装；字段限 `status`/`type`/`due_date`，**禁改 `mid`/`rights`** | [ADR 0013](./docs/decisions/0013-patch-player-info-response.md) |
| `PROGRESS_PATCH_PATHS` | 只改 `last_play_time`/`last_play_cid`，把被换成"播放账号的 0"的进度还原成主账号自己的 | [ADR 0017](./docs/decisions/0017-restore-primary-progress-in-playurl.md) |
| `PGC_PREVIEW_FLAGS` | PGC 试看标记（3 个字段），不改它播放器会在 361 秒处主动停 | [ADR 0021](./docs/decisions/0021-patch-pgc-preview-flags.md) |
| `PGC_TOAST_ITEM` + `PGC_TOAST_MARK` | 只隐藏含 `PromptBar` 的提示条（**DOM，不改数据**），不误伤跳过片头/续播 | [ADR 0022](./docs/decisions/0022-hide-pgc-preview-toast.md) |
| `pgcPatchPlayinfo` / `pgcCachedVideoInfo` | PGC 整页：把 `result.video_info` 换成缓存里的完整流（**`__playinfo__` 注入**） | [ADR 0020](./docs/decisions/0020-pgc-sync-injection-and-reload.md) |
| `pgcSwapPlayviewBody` | PGC 切集：换掉 `data.video_info`，含 `dash`/`quality`/`support_formats`/`accept_quality`，删 `durl`/`durls` | [ADR 0023](./docs/decisions/0023-intercept-playview-durl-swap.md) |
| 候选过滤（独立常量） | **只换 authority、不增删候选**：把 PCDN 候选的 `protocol`/`host`/`port` 换成官方镜像（mcdn 特例走 proxy 包装），`path`/`search`/`hash` 一字不动，候选条数严格不变；**禁改** `quality`/`support_formats`/轨数/`height`/`codecid`/带宽 | [ADR 0038](./docs/decisions/0038-filter-pcdn-candidates.md)（授权）+ [ADR 0039](./docs/decisions/0039-rewrite-pcdn-authority.md)（升级：取代 0038 的"删除/不许换 host/全 PCDN 原样保留"） |

⚠️ 本节曾写"两类"，ADR 0021/0022 之后没同步；**ADR 0020/0023 落地后仍未补登**（两者都在改 `dash`/`quality`/`support_formats`）——2026-11-17 由 ADR 0038 一次性纠正。加改写时先看 `check-patch-scope.mjs` 认了哪些常量：它**覆盖前六行 + 第七类**（2026-11-17：补上 `pgcSwapPlayviewBody` 写集断言、`pgcPatchPlayinfo`"只写 `result.video_info`"断言，以及候选过滤的写集/禁改字段/签名派生断言）。**第五类的实现与闸门已就位**（`a791d41`）；但注意其语义已由 [ADR 0039](./docs/decisions/0039-rewrite-pcdn-authority.md) 从"删除"升级为"换 authority"——**守卫断言与测试不变量必须同步升级**，否则仍是旧的"只减不增"口径。
⚠️ 本节曾把最后一行的常量写成 `PGC_TOAST_SELECTOR`——**代码里从没有这个名字**（2026-10-29 更正，B-10）。实际是 `PGC_TOAST_ITEM`（容器 `.bpx-player-toast-item`）与 `PGC_TOAST_MARK`（筛选标记 `[class*="PromptBar"]`），**两个都要有**，只有容器会把跳过片头/续播一起藏掉。
`PATCH_HOSTS`（裸 JS）与 `routes.ts` 的 `BILI_API_HOSTS` 是**手写两份**，已由 `check-patch-scope.mjs` 断言"集合完全一致"（B-06，2026-10-29 加）。

---

## 6. 改文档的硬规则

> 来自一次「自检修出 11 处矛盾」的教训。**违反它就会重现那些问题。**

### 6.1 每件事只有一个权威位置

| 内容 | 权威位置 |
| --- | --- |
| 技术选型与版本 | `docs/04-project-structure.md` §〇 |
| 实施路线与阶段 | `docs/04-project-structure.md` §6（`01` §9 只写验收标准） |
| 目录结构 | `docs/04-project-structure.md` §1 / §2 |
| 待确认问题状态 | `docs/03-open-questions.md` §0（正文各节必须与总览表一致） |
| 决策理由 | `docs/decisions/` |
| 合规/免责文案 | 根 `README.md`：首屏放**使用风险 + 一句归属声明**，完整声明与维护风险在末尾「声明」一节（2026-10-27 调整）。细则见 `docs/03` Q10 |
| 排查方法论（穷举法 / 七问） | `docs/guides/methodology.md`（§1.5 不复述四步七问） |
| **所有检查命令** | `scripts/`（`node scripts/verify.mjs --help`） |

**两处都写了同一件事 → 删掉一处改成引用**，不要"两边都更新"——那必然漂移。

### 6.2 引用规则

**必须写文件名**：`见 docs/04-project-structure.md §2`，不写"见 §7.2"——章节会重排，无锚点的相对位置一定会指错。

### 6.3 改完必跑检查

改了任何文档，**必须**跑 `node scripts/verify.mjs --fast`（死链 + `scripts/` 引用 + 篇幅上限 + 章节连号）。
**命令不在本文件复制，避免两处漂移。** 任何一项异常，先修完再交付。

**敏感信息（硬约束）**：克隆后第一件事 `git config core.hooksPath .githooks`，详见 [.githooks/README.md](./.githooks/README.md)。
**写「我脱敏了哪些值」时不要写具体值** —— 2026-10-27「修复泄露」的提交就是在信息里又列了一遍。

### 6.4 长度纪律

| 文件 | 上限 | 为什么 |
| --- | --- | --- |
| 根 `README.md` 全文 | **105 行** | 门面 + 快速上手；95 装不下新增的功能表与 7 家致谢（2026-11-19 放宽，理由见 `check-docs.mjs`） |
| 任何文档的单节 | **80 行** | 超了考虑拆分（`check-docs` 提示，不判失败） |
| 本文件 `AGENTS.md` | **260 行** | 必须一次读完，长了就没人读（2026-10-27 从 240 放宽，理由见 `check-docs.mjs`） |

**测试方法**：一段话删掉后读者仍知道"该做什么"，就该删。ADR 记理由，正文只记结论。
超限且不拆的例外写在 `check-docs.mjs` 的 `SECTION_LIMIT_WAIVED`，**加条目必须写理由**。

## 7. 遇到不确定时的处理

| 情况 | 正确做法 |
| --- | --- |
| 觉得某条决策有问题 | **停下来说明理由，由用户决定**，不要直接改 |
| 文档之间矛盾 | **先查 §6.1 的权威位置表**，改错误的那一份 |
| 接口行为不确定 | **抓官方前端**，不要猜；也不要依赖第三方文档（bilibili-API-collect 已关停） |
| 测试挂了 | 先判断是 `core/` 逻辑错还是 `platform/` 适配错，不要"改测试让它过" |
| 想加新依赖 | **先问**。依赖清单是封闭的，加任何一个都要有理由 |
| 触发路由表里没有的情况 | **先报告**，不要自己发明检查项 |

## 8. 交付前自检清单

**一条命令跑完全部**：`node scripts/verify.mjs`（`--help` 看检查项）

- [ ] `node scripts/verify.mjs` 全绿（`--fast` 只够改文档时用）
- [ ] §4.3 路由表的提醒都处理了（尤其 `dnr.ts` → **两个** DNR 回归脚本）
- [ ] 没有新增"两边都写同一件事"的重复
- [ ] 没有偷偷改 §3 的 12 条决策

## 9. 一句话总结

**这个项目不缺想法，缺的是"不擅自发挥"。** 该决定的都已决定，该记录的都已记录。
你的任务是**按图施工**，遇到图有问题就报告，不要自己改图。