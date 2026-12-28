# 文档索引

> **Pluma**（`bili-pluma`）— B站助手 · 画质与净化 · 许可证：GPL-3.0-only + [附加条款](../ADDITIONAL-TERMS.md)
>
> ⚠️ 使用前请先读 [README](../README.md) 首屏的免责声明与合规提示；🤖 **AI 代理 / 新接手者：先读 [AGENTS.md](../AGENTS.md)**（硬约束）。**本文件只是文档导航**，项目门面在根 [README.md](../README.md)。
>
> 仓库里有 4 个 `README.md`，各是不同目录的首页（GitHub 浏览该目录时会自动渲染）：根 = 项目门面 · `docs/` = 本文件 · `poc/q2-dnr-concurrency/` = Q2 操作手册 · `.githooks/` = 钩子说明。**引用时请写"根 `README.md`"或 `docs/README.md`**，只写 `README.md` 会有歧义。

---
## 先读这三份（约 30 分钟，读完就能开工）

> **不要从 01 开始按顺序读。** 四份主文档 + 60+ 个 ADR + 10 篇 guides 合计一万多行，通读一遍的成本远高于"先动手、按需查"。真实路径是：

| 顺序 | 文档 | 行数 | 读完你会知道 |
| --- | --- | --- | --- |
| 1 | [根 README](../README.md) | ~94 | 这是什么、能力边界在哪、怎么装 |
| 2 | [AGENTS.md](../AGENTS.md) | ~250 | **什么不能做**：12 条不可翻案决策 + 依赖禁令 + 改完跑什么 |
| 3 | 本文件 | ~150 | 剩下那些文档分别在回答什么问题 |

**这三份读完就够开工了。** 其余按需查，不要通读：

| 你现在的疑问 | 去看 |
| --- | --- |
| 某个设计为什么是这样 | [decisions/](./decisions/)（先看下面那张表定位） |
| 这段代码该放哪一层 | [04](./04-project-structure.md) §2 |
| 这个界面该长什么样 | [02](./02-ui-spec.md) |
| 还有什么事没定 | [03](./03-open-questions.md) §0 总览表 |
| 取流链路是怎么走通的 | [01](./01-architecture.md) §4 |
| 这个 bug 怎么查 | [guides/methodology.md](./guides/methodology.md) |
| 某个命令/脚本怎么跑 | **[AGENTS-TOOLS.md](../AGENTS-TOOLS.md)**（脚本清单的唯一权威位置） |
| 组队怎么组、怎么干（**仅 DSH 智能体团队模式**） | [guides/team-workflow.md](./guides/team-workflow.md) |
| 怎么算验过了 / 复核纪律（**任何 Harness 都适用**） | [guides/review-discipline.md](./guides/review-discipline.md) |
| 怎么读扩展状态 / 拨总开关 | [guides/bsk-page-bridges.md](./guides/bsk-page-bridges.md) |
| 发版前要过哪些验收 | [guides/v1-acceptance-checklist.md](./guides/v1-acceptance-checklist.md) |

---

## 四份主文档各回答什么

| # | 文档 | 回答什么问题 |
| --- | --- | --- |
| 1 | [01-architecture.md](./01-architecture.md) | **为什么这么设计**。取流链路、代码复用风险、关键难点 |
| 2 | [02-ui-spec.md](./02-ui-spec.md) | **界面长什么样**。popup 各状态、options 三个分区、页内角标、视觉令牌 |
| 3 | [03-open-questions.md](./03-open-questions.md) | **还差什么**。16 条问题里 **15 条已定**、只有 Q9/Q14 两条降级待定 —— **不要通读**，看开头摘要或 §0 总览表即可 |
| 4 | [04-project-structure.md](./04-project-structure.md) | **代码放哪**。技术选型、目录结构（WXT 约定）、分层职责、依赖禁令、解耦手段 |

> ⚠️ **本节不写"popup 几种状态""verify 几项"这类数字**——它们已经漂移过三次（规范说 5 种、代码 8 个；verify 说 10 项、实际 12）。要数字就去看代码或 `--help`。

---

## 按用途查

### 我想知道某个决策当初为什么这么定

看 [decisions/](./decisions/)（ADR，一条决策一个文件）：

| ADR | 决策 |
| --- | --- |
| [0001](./decisions/0001-use-mv3-pure-extension.md) | 纯 MV3 扩展，不做桌面端（撤回三进程方案） |
| [0002](./decisions/0002-dnr-to-replace-cookie-header.md) | 用 DNR 换 Cookie 头，不用 debugger（✅ Q2 已验证） |
| [0003](./decisions/0003-gplv3-with-additional-terms.md) | GPL-3.0-only + 第 7 条附加条款 |
| [0004](./decisions/0004-request-level-identity-proxy.md) | 请求级身份代理，不切 Cookie |
| [0005](./decisions/0005-adopt-wxt-conventions.md) | 接入 WXT 约定，放弃自定 `src/content/` 结构 |
| [0006](./decisions/0006-no-per-request-nonce.md) | **不用 per-request nonce**，改为按路径的常驻 DNR 规则 |
| [0007](./decisions/0007-v1-video-only-bangumi-deferred.md) | ~~v1 只支持普通视频，番剧留作 v1.5~~（**已被 0019–0023 取代**：番剧/国创/电影已支持） |
| [0008](./decisions/0008-cookies-permission-for-playback-credential.md) | **推翻 Q5「不申请 cookies」**：登录必须读 httpOnly 的 SESSDATA |
| [0009](./decisions/0009-drop-passphrase-mode.md) | 移除口令模式与自动锁定：防不住本机程序的机制一律不加 |
| [0010](./decisions/0010-page-proxy-via-tab-ids.md) | 页面代理用 tabIds 限定 + 常驻规则（不 hook fetch） |
| [0011](./decisions/0011-playback-login-overwrites-primary.md) | 登录播放账号会覆盖主账号登录态（问题记录） |
| [0012](./decisions/0012-isolated-window-login.md) | **播放账号在隔离窗口登录**：凭据脱离浏览器登录态 |
| [0013](./decisions/0013-patch-player-info-response.md) | **允许改写 `/x/player/wbi/v2` 响应体**（Q12 的例外，精确到字段） |
| [0014](./decisions/0014-quality-compare-from-page-data.md) | **画质对比只用页面已有的数据**：主账号列取自 SSR，且不承诺 HDR |
| [0015](./decisions/0015-lazy-health-check-no-alarms.md) | **凭据健康只做惰性检查**：不用 alarms，不做 cookie 刷新 |
| [0016](./decisions/0016-drop-quality-report-page.md) | **砍掉画质体检表与音质自检独立页**：options 五分区降为三 |
| [0017](./decisions/0017-restore-primary-progress-in-playurl.md) | **把主账号观看进度写回 playurl 响应**：修"看到一半重新打开从 0 开始" |
| [0018](./decisions/0018-ship-built-artifacts.md) | **放宽「只发源码」**：可发 zip（单个附件），源码走 Release 页自带的归档（2026-11-17 修订） |
| [0019](./decisions/0019-pgc-async-playurl-injection.md) | **支持番剧 / 国创 / 电影**：hook 播放器异步回调（**主路线已被实测推翻**，仅 R1/R2 等前提仍有效） |
| [0020](./decisions/0020-pgc-sync-injection-and-reload.md) | **PGC 完整流：`sessionStorage` 同步注入 + 二次加载**（整页加载路径，现行实现） |
| [0021](./decisions/0021-patch-pgc-preview-flags.md) | **改写 PGC 试看标记**：只换流不够，播放器会在 361 秒处主动停 |
| [0022](./decisions/0022-hide-pgc-preview-toast.md) | **隐藏「试看中」提示条**：只藏含 `PromptBar` 的，不误伤跳过片头/续播 |
| [0023](./decisions/0023-intercept-playview-durl-swap.md) | **SPA 切集拦 `playview` 换完整集 dash**：切集时 `__playinfo__` 不赋值，注入无效；换 durl 会把画质锁在 720P |
| [0024](./decisions/0024-pgc-no-primary-baseline.md) | **PGC 页不做主账号基线对比**：番剧页的 §2.3 只陈述事实 |
| [0025](./decisions/0025-cache-primary-display-profile.md) | **主账号显示档案缓存**：非播放页也能显示昵称（7 天，不含 mid/凭据） |
| [0026](./decisions/0026-quality-badge-by-id.md) | **画质徽章改用 `quality id`**，并修订 ADR 0014 的「HDR 不出徽章」 |
| [0027](./decisions/0027-proxy-backup-api-host.md) | **代理主机白名单加 `api.biliapi.net`**：限免集切 4K 失败的根因 |
| [0028](./decisions/0028-proxy-off-signal-for-pgc-injection.md) | **总开关的「关」必须在注入处可判**：`localStorage` 三态门控 |
| [0029](./decisions/0029-updatesessionrules-atomic-combined-call.md) | **`updateSessionRules` 组合形式是原子的**（实测）：可以收敛成一次调用 |
| [0030](./decisions/0030-pgc-reload-guard-semantics.md) | **刷新护栏改记「刷之后成了没有」**：成功即清，上限 1→2 |
| [0031](./decisions/0031-page-level-visual-cleanup-boundary.md) | **页内视觉改造是第三类能力**：不碰请求/响应/账号，边界按站点划；`host_permissions` 加 `live.bilibili.com` |
| [0032](./decisions/0032-subtitle-broaden-to-multitool.md) | **副标题改为「B站双账号助手 · 画质与净化」**：保留「双账号」，让副标题不再只说画质 |
| [0033](./decisions/0033-panel-first-interface.md) | **页内侧栏面板成为主操作界面**：推翻"不做悬浮球"，**options 页已废除、popup 瘦身为「悬浮入口开关」**；三 Tab（画质/净化/账号）+ 二级浮层（首页净化/诊断）已真机通过。含**两条已知限制**（诊断 4 项环境信息 / popup 闭环未真机验证），均不阻塞主功能 |
| [0034](./decisions/0034-dual-account-demoted-from-headline.md) | **双账号从主要卖点降为能力之一**：推翻 ADR 0032「『双账号』不能丢」，副标题去「双账号」。**架构、登录、功能全部不动**，只改它站的位置 |
| [0035](./decisions/0035-feed-rcmd-in-proxy-whitelist.md) | **首页推荐接口进代理白名单**：只换**滚动加载**那一段，首屏仍是页面身份、刷新即退回。首次给「非取流」接口开代理，故单独成篇写明边界 |
| [0036](./decisions/0036-auto-update.md) | **允许远程「版本查询」，仍然不做远程「配置」**：面板第 5 个 Tab「关于」可检查/安装更新。代价写明：一次目录授权、权限可能每次要再确认、**无签名校验** |
| [0037](./decisions/0037-panel-material.md) | **界面底板改用半透明材质**：照搬 DSH 的 70% 填充 + `blur(40px) saturate(150%)`，0.5px 描边藏进 box-shadow 第一层；代价写明（每帧重采样、播放页帧率未测、白底上不可见） |
| [0038](./decisions/0038-filter-pcdn-candidates.md) | **允许在取流数据上「只减不增」地过滤 PCDN 候选**（第五类响应体改写）：禁改 `quality`/`support_formats`/轨数、禁新增 URL、全 PCDN 的轨原样保留；同时追认 ADR 0020/0023 那两类此前漏登的流数据改写 |
| [0039](./decisions/0039-rewrite-pcdn-authority.md) | **把 PCDN 候选的 authority 换成官方镜像**（升级 ADR 0038 的删除路线）：只换 host、不增删候选、path/query 一字不动；`/v1/resource/upgcxcode/` 走 proxy 包装，清单经 `cfg` 下发；验证门通过前保持默认关闭 |
| [0040](./decisions/0040-festival-page-injection.md) | **注入面扩大到活动专区页**：两个 content 入口各加一条精确 `/festival/*` 模式，`parsePlayPage()` 认活动页（bvid 在 query）；不改 DNR / 白名单 / Cookie 读取，流接管另属第 3 步 |
| [0041](./decisions/0041-pgc-callback-takeover.md) | **PGC 页回调接管**：`createPlayer` 返回前同步替换 `reqHttpPlayUrlInfo`（保留 requestConfig 原对象 / 摘 prefetch 并兜底还原 / 门控未知不发请求 / 失败交还原回调）；取流结果合并进 SSR 骨架（`STREAM_FIELDS` 白名单）；`PGC_CALLBACK_TAKEOVER` 常量是唯一回滚开关 |
| [0042](./decisions/0042-explain-cdn-hit-rule.md) | **把 `os=mcdn` 判据的命中来源结构化输出**：新增 `explainCdn()` 返回 `rule`，`classifyCdn()` 委托它、返回形状与语义一个字不改（30 处精确断言零改动）；采集侧补 `hostCls`（只看主机时的类别）；面板据此把「官方镜像 + 资源标记 mcdn」如实说出来，不再画橙色 P2P。判据不收窄（收窄会漏判真实 PCDN） |
| [0043](./decisions/0043-diagnostics-redesign-and-log-export-v2.md) | **诊断页改为概览卡 + 分组 + 二级日志页，导出升级 v2**：三态 fail-closed、日志 500 条按实例分 key 合并、schema=2 白名单导出与统一时间线；写入点扩充与 PII 脱敏一并收口；明确不处理页面侧 `postMessage('*')` 既有暴露面 |
| [0044](./decisions/0044-pgc-early-not-truncated-filter.md) | **PGC 换集「未截断」出口补上 PCDN 过滤（条件重建）**：该出口此前结构性漏过滤（真机 8/8 次 `闸门=通 过滤=没跑`）。只补 `filterDashOf()` 是死代码（`vi` 是 `JSON.parse(t)` 的副本，返回 `null` 时调用方用原文），所以**真改了候选才重序列化**，`changed === false` 时输出与输入逐字节相同。不新增授权，补的是 ADR 0038「生效点」表缺的一行 |
| [0045](./decisions/0045-diagnostic-overview-pgc-accounting.md) | **诊断概览在番剧页的两个假信号**：① 主账号基线在 `pgc`/`festival` 上「拿不到」是**整类**结构性现象（`absent` / `unparsable` / `client-written` 三种，后两种由 2026-11-27 真机 `ss:28747` 修正），此前只认活动页 `absent`，番剧页凭空多「异常」（ADR 0024 明文「不做」）；② 净化格观测的其实是**没启动的功能** —— `content-home.content.ts:93` 的 `kind === 'other'` 早退让 `applyAdClean()` / `installAdObserver()` 都没跑，`candidates: 0` 不是「本页没广告位」。中性行改标 `informational`，否则它会以「未知」形式换个位置出现。不新增授权，`adCleanBucket()` 一字未改 |
| [0046](./decisions/0046-guest-mode-quality-card-and-badge.md) | **不登录扩展账号时照样能用（推翻 2026-10-29「开关关着不显示画质对比区」）**：① 画质卡常驻，`describeUnlock()` 的 `proxyEnabled` 扩成三态 —— 关着说「未接管」、读不到说「状态未知」，徽章报**事实档位**（单一值，走 `pageTierLabel()`，不套 PGC 过滤），锚点「浏览器当前账号提供」（活动页无数据时「本页画质未知」），未接管态**绝不出现**「已解锁 / 已取得」；② 删掉三句常驻红字；**「自动接管取流」与「首页推荐流使用取流账号」在缺前置条件时都可点 → 不翻转值、跳「账号」Tab**（同日改过三次，轨迹见 §三 3.1；状态读不到仍禁用）；③ 角标从「接管标记」改成「本页画质指示器」，未接管也画、圆点转中性色、详情前缀「未接管 · 」；④ 未登录账号页**只剩实心扫码按钮 + 小字 + A 卡**（引导卡已删），按钮改版到 30px 高 / 有底色 / 有焦点环 / 带扫码图标，B 卡下方是「⇄ 切换取流账号」动作行；⑤ 状态胶囊「已停用」改名「未接管」，`page` 身份那句副文案删除。不新增授权，不碰取流 / DNR / 白名单 |
| [0047](./decisions/0047-pgc-pay-tip-overlay-hidden.md) | **番剧 / 国创页藏掉「本片是大会员专享内容」提示条**（用户 2026-11-28「根治遮挡」）：只注入**一条** CSS（`.bpx-player-toast-item:has([class*="PromptBar_container"])`，用 CSS Modules 组件名前缀通配，避免 hash 随发版变），闸门只认 `pgc`（走 `parsePlayPage()`，不写番剧正则），随「删除广告」总开关注入/移除、幂等、关掉即摘。**明确的作用面扩大**（ADR 0045 §五 此前列为「不做」）：不扫 DOM、不装 MutationObserver、不跑整套净化；失效是**静默**的（前缀变了规则不生效），复测探针写在 ADR §四 |
| [0048](./decisions/0048-panel-entry-on-space-subdomain.md) | **面板入口扩到 `space.bilibili.com`**（UP 主主页 / 动态 / 投稿 / 合集左侧贴边条不出现）：根因是 `content-panel.content.ts` 的 `matches` 只登记了 www / live / search 三个域，而 `space` 是独立子域 → **Chrome 根本不注入**（构建不报错、单测也不红）。加第四个域，并把 `check-page-gate.mjs` 规则 2c 的 `requires` 同步扩为四项（含"缺 space → 四类页面没有面板入口"）。只注入面板：不跑净化、不碰取流、不发请求、不扫 DOM；动态 / 投稿是前端路由，首次注入后常驻 |
| [0049](./decisions/0049-comment-ip-location-from-component.md) | **评论 IP 属地显示（组件数据直读，只读注入）**：桌面网页不渲染属地，但评论组件实例的 `el.__data.reply_control.location` 就有（`"IP属地：四川"`）。新增一个 **MAIN world** 入口沿已知组件链**定向**观察 comment / reply，`updateComplete` 后把属地 `textContent` 插到 `#pubdate` 之后、`#like` 之前（内联样式跟 `#pubdate`）。**不拦网络、不改响应体、不碰 `main-world.js` / DNR / `PATCH_*`、不读 cookie**。`__data` 缺失 / 结构漂移 → 静默不插、**绝不显示「未知」**。开关（默认关）由 ISOLATED 镜像成 `documentElement[data-pluma-comment-ip]`（**非 postMessage**），MAIN 侧属性观察器据此增删。v1 只覆盖 video + bangumi + festival；整条链路独立、可整段回滚 |
| [0050](./decisions/0050-threaded-comment-tree.md) | **评论区树状楼中楼**：线是树的边而非行的装饰 —— 真实 `(rpid,parent)` → 逻辑树 → DFS 可见行 → 每个真实父一条有起止的 spine + 每条父子边一个 elbow，按实测几何画进**单个 SVG 覆盖层**（`pointer-events:none`，插在 `#expander` 内、内容之前）。取消 2 层缩进封顶，改渐变 + 120px gutter cap（用户拍板）；折叠后按新可见集重算，`ResizeObserver` + `window.resize` 重测重画，滚动用容器内相对坐标不重画。授权一次**只读 GET** `x/v2/reply/reply` 拿完整层级：不拦网络、不读凭据、不改响应；失败静默降级为 DOM 浅层。不碰 `main-world.js` / DNR / `PATCH_PATHS`，可随开关整段回滚 |
| [0051](./decisions/0051-cross-page-parent-context.md) | **跨分页评论的父节点上下文**：真实 `parentId` 与展示状态正交 —— 父在本页走原树 / 原线；父跨页但 GET 带回 member/content 时在 reply 自己的 open shadow 内、`#body` 之前挂轻量上下文卡片（头像 / `@用户名` / 摘要 / 「来自第 N 页」/ 查看原评论），父信息全无时只显示 `回复 @X` 或「未知回复对象」，**不伪造、不画线**。只读 GET 的 `ps` 从 20 提到 50（静默 clamp 才退回 20），「查看原评论」点 B站 原生分页后 `scrollIntoView` + 1.5s 高亮，失败给轻提示；按需取父页仅点击后发一次、缓存去重、fail-soft。主题判定只读，不碰 DNR / 凭据 / 响应体 |
| [0052](./decisions/0052-home-beautify-integration.md) | **首页美化接入（6 项设置 + 顶栏悬浮胶囊）**：卡片圆角 / 背景透明度（顶部 banner 图模糊壁纸，只读 DOM 不发请求）/ 悬浮效果 / 动效 / 材质三档（glass 仅顶栏，卡片不模糊）；默认关、严格 `=== true`、独立 `<style>` + 根属性、关闭零残留；令牌只在 tokens.css，`scopeTokensCss` 重写 `:host,:root` 并删 `color-scheme`；顶栏胶囊仅 `min-width:1024px` + 双属性 gate + 结构三子项校验，`!important` 只用于胶囊几何 10 个属性；不改 DNR / cookie / 取流 / 净化 / 账号 |
| [0053](./decisions/0053-panel-floating-control.md) | **面板入口改为 Pluma 悬浮控件（胶囊 ⇄ 悬浮面板）**：部分推翻 ADR 0033 决定一的「形态」（8px 贴边条 → 右上胶囊 + 336 宽 6 Tab 悬浮面板），保留 0033 决定二/三/四/五与 0048；点胶囊展开、×/ESC 收起、鼠标离开与点外部都不收起（删 pinned / insideClick）；host 改全视口 stage（z-index 原值），默认 dock `right:16,top:132`、`EDGE=8`、`clampPos`、header 拖拽；只持久化 `pluma:panel-float-pos`（不存 open）；Tab roving + ARIA |
| [0054](./decisions/0054-home-preview-rebuild.md) | **首页美化 v2（严格对齐 Preview 的整栏替换）**：隐藏原 `.bili-header` / `.header-channel`，closed Shadow 顶栏（logo + 7 导航 + 分区浮层三组 + 搜索 + 五入口 + 创作中心 / 投稿 / 头像，全部真实链接）；Preview 壁纸两层 + `#app` color-mix（默认 bgAlpha 90）；材质只留 glass（删 solid / tint，旧 `cardMaterial` 忽略）；流体网格 + 玻璃卡片 + `.recommended-swipe` 唯一 blur；resultbar 计数 + 换一换转发 `.roll-btn`；`!important` 三类预算 |
| [0055](./decisions/0055-home-beautify-v3.md) | **首页美化 v3**：logo 换 Preview 同款 TV SVG + `bilibili`；壁纸只留 gradient（删 texture，默认 bgAlpha 100）；分区浮层换 Preview 玻璃配方 + 删「默认」组（热门并入分区首位）；顶栏与内容同宽 + 搜索放大；5 列全宽网格 + gutter；floor 卡与普通卡统一 + badge 叠加；轮播方案 E（高度链 100% + 图片区 `calc(100% - 79px)` + cover）；hover 浮层延后到 ADR 0056 的 B-lite |
| [0056](./decisions/0056-ui-kit-and-preact-in-page-ui.md) | **共享 UI kit（`src/ui-kit`）+ 页内 UI 迁 Preact + MIUIX 令牌桥**：13 个 Showcase 组件 + 4 个 lib 抽成叶子层（只 import preact 与自身），Showcase 反向 import `@ui-kit/*`；`--mui-*` 令牌唯一源拆到 `src/ui-kit/tokens.css`（`check-css-tokens` 双源）；`KitRootContext` 让 Portal / useDismiss / activeElement 适配 closed shadow；修订 AGENTS §5.3（页内注入 UI 用 `@ui-kit`）；面板本轮只令牌对齐 + 美化 Tab 试点（6 Tab 全量分期） |
| [0057](./decisions/0057-home-beautify-v3-1-polish.md) | **首页美化 v3.1 打磨**：nav 玻璃移 `::before` 修复弹层 backdrop root（真柔光玻璃）；壁纸改 `body::before` 固定层 + 轮播去 blur 解决滚动卡顿；gutter 加大 + 顶栏宽预算收紧（头像不再错位）；弹层锚定触发按钮；搜索联想面板（原站 `.search-panel` 代理 + MIUIX 玻璃）；hover 功能对齐（历史 tabs / 收藏双栏 + 防乱序切换 / 赛事订阅 / 动态直播条 / 头像动作）；右侧栏只留三玻璃按钮（图标居中无文字、显隐过渡）；弹窗 / 面板 MIUIX 滚动条；去换一换 + 胶囊默认 dock 移至原换一换位置 `{32,74}`；标题固定两行 `height:2.7em` + 封面各层圆角对齐 + 分类徽标白底深字 |
| [0058](./decisions/0058-search-page-beautify.md) | **美化扩展到搜索结果页**：复用首页规格（共享令牌 / 壁纸 / 网格 / 视频卡 / 顶栏 Preact）重构搜索页 tabs 胶囊、筛选 chips、视频卡网格、分页器、UP 主卡（综合 / 用户 Tab）、番剧影视 media-card、专栏 article-card、直播主播卡 / 直播间；面板「首页美化」改名「美化」；顶栏按站点缩放反向补偿跨页统一；修复头像懒加载占位 / 搜索联想串面板 / UP 主名裁切 / 封面溢出 / 更多筛选收起残留；视觉审查（只动搜索页）：页脚 / 媒体卡角标与会员角标 / 专栏 / 直播排序 / 更多筛选 / 日期弹层对齐 MIUIX，柔光玻璃只给浮层 |
| [0059](./decisions/0059-video-page-beautify.md) | **美化扩展到视频详情页（播放页）**：复用首页规格（令牌 / 壁纸 / `#app` 表面 / 共享构建器）与 Shadow 顶栏；`#mirror-vdcon` 全宽 gutter（左栏弹性 + 右栏 350 + 24 gap）、`#playerWrap` 16:9 外壳（不碰 `.bpx-player-*` / `video`）；标题 22/600、工具栏玻璃胶囊、简介玻璃卡 + 标签 chip、创作团队 / 单 UP 卡（inline 粉色 `!important` 压回）、视频选集（含分 P）、弹幕列表、接下来播放（推荐卡复用首页卡片语言 + 自动连播 MIUIX 开关 + 展开胶囊）、评论区玻璃卡 + shadow 变量重映射（零 JS）、右下角悬浮栏玻璃；柔光玻璃页面级只给 3 个悬浮按钮；环境光 / 树状楼中楼 / IP 属地 / 播放零影响；§九：弹幕发送栏白玻璃（唯一 `.bpx-player-*` 例外，仅非全屏；全屏 / 网页全屏恢复 B站 原样式） |
| [0060](./decisions/0060-space-page-beautify.md) | **美化扩展到个人空间页**：`space.bilibili.com/*` 复用首页规格（令牌 / 壁纸 / `#app` 表面 / 共享构建器）与 Shadow 顶栏；锚点 `#biliMainHeader` + `.space-main`（CSR 有界等待）；压回 `#app` inline `margin-top:-64px`、隐藏头部深色遮罩；英雄卡（banner 168 + 玻璃信息条 + 头像压边环）、sticky 导航玻璃胶囊（清 B站 全宽描边环）、右侧栏全部卡片玻璃化（含充电 / 直播间 / 游戏下载软强调按钮）、空间视频卡 / 追番卡 / 收藏夹卡 / 动态卡 / 侧栏筛选 / 收藏 / 合集 / 设置 / 分页器 / 悬浮顶部按钮；页面级柔光玻璃只给导航胶囊与悬浮按钮；跨 7 个 Tab 真机验证 |
| [0061](./decisions/0061-topbar-panel-entry-and-roll-button.md) | **顶栏去「直播」+ 面板入口迁入顶栏 + 首页「换一换」回结果条右端**：顶栏导航只留首页 / 分区 / 游戏 / 会员购 / 漫画 / 赛事，直播只保留在分区弹窗（快捷入口兜底）；取消悬浮 Pluma 胶囊，`Entries` 新增 `.pt-pluma` 按钮，经 `document` 自定义事件 + `documentElement[data-pluma-panel-*]` 与 `content-panel` 桥接（就绪 / 开合 / 新版本 / 焦点）；顶栏不存在（直播页 / 关闭美化）保留胶囊兜底；首页 `resultbar` 右端新增文档流内「换一换」按钮（非 fixed 悬浮，与计数同基线、右缘对齐网格、上下 12px 间距），点击转发 `.roll-btn.click()` |
| [0062](./decisions/0062-dynamic-page-beautify.md) | **美化扩展到动态首页**：`t.bilibili.com/` 复用首页规格（令牌 / 壁纸 / `#app` 表面 / 共享构建器）与 Shadow 顶栏；隐藏 mini 顶栏宿主与主题背景层 `.bgc` / `.bg`；锚点 `.bili-header` + `.bili-dyn-home--member`（CSR 有界等待）；三栏 264 / 弹性 / 318 最大 1440；左栏我的信息 + 正在直播、发布框（话题胶囊 / 工具条 / 发布强调胶囊）、UP 横条、分段胶囊 tabs、动态玻璃卡 + 话题 chip + opus / 图片 / 引用块 / 视频卡 / 番剧卡 / 链接卡 / 预约卡 + 发丝操作栏、右栏 banner / 广告 / 热搜、右下角 40×40 柔光玻璃「顶部」按钮；页面级柔光玻璃只给悬浮按钮；`content-panel` matches 加 `t.bilibili.com` 让顶栏 Pluma 按钮可用 |
| [0063](./decisions/0063-dynamic-detail-page-beautify.md) | **美化扩展到动态详情页**：`t.bilibili.com/<id>` 与 `www.bilibili.com/opus/<id>` 两套 DOM 共用一套视觉；复用动态首页 hide / 动态卡 / 链接卡 / 内嵌卡规则 + 视频页评论区 shadow 变量重映射（`buildCommentShadowVars`）；主列 720 / 760 居中 + 右侧悬浮操作栏（点赞 / 收藏 / 转发 / 评论）与「顶部」按钮柔光玻璃（页面级唯二 blur）；评论区 tabs 分段胶囊；opus 正文作者名压回标题色 / 话题 chip / 图片圆角 / 代码块 / 链接卡；赞与转发列表 + 关注软强调胶囊；锚点 `#app > .content, #app > .opus-detail`（CSR 有界等待） |
| [0064](./decisions/0064-history-page-beautify.md) | **美化扩展到历史记录页**：`www.bilibili.com/history` 复用首页规格（令牌 / 壁纸 / `#app` 表面 / 共享构建器）与 Shadow 顶栏（`#biliMainHeader`）；锚点 `#biliMainHeader` + `main.history-record`（CSR 有界等待）；1440 居中 + gutter；页头图标软底方片 + 记录开关 + 视图切换；sticky 筛选玻璃胶囊（72px）+ 分段胶囊 tabs + 更多筛选 chips / 日期触发器 / 日期弹层（复用搜索页）；复用空间页视频卡规则（`buildSpaceVideoCardRules` 参数化）+ 直播角标白底深字 + 观看进度条 + 批量勾选框 + 删除钮；列表视图单列 920 玻璃行卡；时间线标签 / 轨道 / 圆点令牌化 + 固定标签避开胶囊；右侧 40×40 柔光玻璃浮钮；空态页脚复用搜索页玻璃页脚；页面级 blur 只给胶囊 / 浮钮 / 日期弹层 / 页脚图标弹层 |
| [0065](./decisions/0065-live-page-beautify.md) | **美化扩展到直播播放页**：`live.bilibili.com/<房间号>` 与 `/blanc/<房间号>` 复用首页 / 空间 / 动态 / 历史页规格；**不替换 Shadow 顶栏**，就地改造 B站直播 `.link-navbar` 为 52px 柔光玻璃胶囊（logo / 小电视 / 导航居中对齐、搜索框去灰底灰边钉 100% pill、我要开播强调胶囊）+ 注入 `#pluma-live-entry` 圆钮并经 `data-pluma-panel-inline-entry` 隐藏面板胶囊；播放器卡 / 标题条（两版）/ 礼物栏 glass 底（稳定 ID + `!important` 压回 B站 皮肤白底）；右侧栏玻璃卡 + 房间观众条（旧版单胶囊 / 新版 `.new` tabs + 榜单）+ 弹幕消息令牌化（粉丝团气泡改软强调底 10 圆角，昵称 / 正文压回）；「TA的动态」复用 `buildDynamicFeedRules(root)`（参数化）+ `buildDynamicMoreCardsRules`；主播信息卡 / 44×48 玻璃浮钮 / 透明页脚；页面级 blur 只给顶栏胶囊与侧栏浮钮 2 处 |
| [0066](./decisions/0066-topbar-popover-anchor-and-hover-fixes.md) | **顶栏弹窗居中锚定与首页美化真机交互修复**：`topbar/anchor.ts` 统一 `.pt-hoverpop` / `.pt-popover` 水平居中于触发按钮、左右放不下才 clamp，并做 `zoom` 物理→逻辑坐标归一（Pluma 按钮除外）；历史 / 动态浮层卡片放大（480 / 440 宽、136×76 / 112×63 封面、14px 标题）；动态浮层下滑向原站 `#biliHeaderDynScrollCon` 派发 `scroll` 加载更多（12 → 25）；搜索面板 wheel 隔离（不滚整页）；搜索提交走原站 `.nav-search-btn` 写历史；头像浮层就绪阈值 `stats >= 5` + 160ms 数值稳定等待，不缓存异步 0 |
| [0067](./decisions/0067-history-video-dynamic-polish-and-clean-option.md) | **历史 / 视频 / 动态页细节修复与「保留动态页推广卡」**：历史页 `scrollbar-gutter: stable` 消除切 tabs 宽度跳动、隐藏 `.timeline-start-track` 引导线与胶囊大扩散柔光；视频页四工具栏按钮统一 84px / 6px 间距（分享 hover「点击复制」留在胶囊内不跳动）、标签横线留 12px；动态页 tabs `border-box` 对齐；净化面板新增 `adPreserveDynamicPromo` 反向子项（随「删除广告」默认删动态页推广卡，开启保留才留，即时生效） |
| [0068](./decisions/0068-pluma-entry-timing-space-scroll-and-popover-bounds.md) | **Pluma 按钮同帧出现、空间页切 Tab 回顶与弹窗视口边界**：`content-panel` 改 `document_start` + 9 项存储并行读，消除视频页 Pluma 按钮滞后；`space-scroll.ts` 在空间页站内换页 / popstate 时即时回顶，消除切 Tab 闪烁与滚动残留；`anchor.ts` clamp 改用 `clientWidth`（不含滚动条）防右侧弹窗被裁；头像浮层 350ms 稳定等待 + 打开期间有界轮询隐藏 vpop，异步回填的关注数实时同步 |
| [0069](./decisions/0069-fav-popover-cards-and-video-fav-dialog.md) | **收藏弹窗卡片放大与视频页收藏夹对话框重设计**：首页收藏浮层 660 宽，收藏夹选项 40px / 14px、视频卡 128×72 / 14px 标题；视频页「添加到收藏夹」按 MIUIX OS4 重做为 440px 柔光玻璃圆角卡（唯一瞬态 blur）+ 44px 行 + 令牌化复选框 + 胶囊确定钮 |
| [0070](./decisions/0070-message-center-page-beautify.md) | **美化扩展到消息中心页**：`message.bilibili.com` 整站复用首页规格与 Shadow 顶栏；1120 居中弹性两栏 + 176 sticky 导航卡；私信页（会话列表卡 + 聊天窗卡，CSS Modules 属性前缀匹配）、回复 / @ / 赞交互行、系统通知独立卡、设置页令牌化单选与屏蔽词；本页零页面级 blur（静态 tint + 发丝边 + 柔光） |
| [0071](./decisions/0071-beautify-boot-and-performance.md) | **美化启动防闪烁与运行时性能收敛**：`localStorage` 启动镜像同步注入（首帧前挂样式 / 根属性 / Shadow 顶栏兜底数据）、存储读取并行化、解析期不插页面管理的 DOM（resultbar / 直播入口延后到 DCL / 锚点）、`<style>` 保持 head 末尾级联顺序；广告观察器改新增子树增量 + rAF，锚点 / 数据 / 容器观察器 microtask 合并并缩范围，头像统计轮询改 vpop 观察器；真机各页 `tInject` 均提前到首帧之前（如首页 1306→~480ms、直播 6246→~400ms、搜索 3254→~900ms）；§六：顶栏未读红点长期跟随原 header 角标 + 回到前台/路由重读；§七：未读改为主动查接口优先（30s 轮询 + 回前台/路由/角标变化立即查）+ 观察器晚挂载/替换自愈 + `.red-point` 支持；§八：动态未读接口补 cookie offset 参数（缺参数返回 0） |
| [0072](./decisions/0072-beautify-runtime-and-io-optimization.md) | **美化运行时与启动 IO 二次优化**：`content-panel` 9 项偏好合并为一次 `storage.get`、`content-home` 按页一次批量读（纯美化页不读净化偏好）；面板数据预热推迟到空闲（后台标签页不唤醒 SW）；首页分类标记观察器默认零工作 + 增量 + 容器范围；广告标记先读后写（消除样式重算抖动）+ 增量根过滤 + 去重复全扫；控制器相同设置跳过重建、顶栏数据 120ms 节流 / 逐字段比较、样式顺序仅新样式表到达才移动、顶栏锚点一次建索引与 Shadow 样式缓存 |
| [0073](./decisions/0073-video-search-space-polish-and-responsiveness.md) | **视频 / 搜索 / 空间细节修复与面板、hover 响应优化**：视频长标题展开弹窗与 UP 主悬浮卡改 MIUIX 柔光玻璃、推荐卡 80px 等高上下留白一致；搜索/空间头像去 `min-width`+缩放修正、角标 18px 兼容单小闪电 / 双角标且白环均匀；恢复搜索框有内容时「×」清除；原站提交可用时只开新标签不再跳当前页；联想新鲜度按高亮匹配当前 query（去空白）+ 前端即时过滤重算高亮；hover 等待改 MutationObserver、收藏夹切换 30ms 复核；面板净化 / 总开关乐观更新且不再等 2s 的 refreshModel、开关 CSS `:has` 即时过渡、美化 Tab 不整块替换 DOM |
| [0074](./decisions/0074-fav-popover-switch-responsiveness.md) | **收藏浮层切换收藏夹的即时反馈与缓存**：点击立刻切换高亮；按收藏夹名缓存视频列表（LRU 24）命中即展示、未命中旧列表置灰 + 2px 不确定进度条；`AbortController` + 序号让最新点击生效；轻量 DOM 探针替代每次整份提取（合并 16→0ms、稳定复核 30→16ms、空列表 400→160ms）、已激活 tab 直返；视频区 `min-height:420` 防跳高、切换复位滚动、条目淡入、锚点仅在换入口时重算 |
| [0075](./decisions/0075-badge-redesign-and-adaptive-position.md) | **页内角标 MIUIX OS4 重设计与右下角避让定位**：角标改 28px 柔光玻璃胶囊（`--pluma-home-glass-topbar-bg` + blur16 saturate160 + 发丝边/柔光阴影）、光环状态点、软强调 chips、16px 圆角展开卡与透明/blur 回退；定位实时避让右下角小窗（`data-screen="mini"`）与按钮列（`.fixed-sidenav-storage` / palette）：贴最上方障碍物上沿 8px、小窗可见时右缘对齐小窗，无遮挡时回退 `right:16/bottom:96`；scroll/resize/click/fullscreen + ResizeObserver rAF 合并，仅变化时写样式 |
| [0076](./decisions/0076-search-hover-polish-and-live-clean-fix.md) | **搜索结果页 / 悬停浮层细节修复与首悬停提速**：原站提交只点输入框同容器按钮（不再退回隐藏 mini header 旧按钮，修联想 / 回车跳错词）；搜索页顶栏按 URL `keyword` 预填且 `setData` 不清空输入；搜索 UP 主头像角标参照空间页挂右下外侧 18/20px（数字资产 + 小闪电相接不重叠）、综合 UP 主卡高度 auto / 信息区撑满 / 标题行 nowrap（+关注 不掉行不裁简介）；`applyHomeClean` 补标专题卡 + 面板净化应用拆 try（修「直播」分类失效）；首悬停提速：`HOVER_OPEN_DELAY` 250→120ms、enter 即预取与延迟并行、`load` 后空闲预取 10 入口（独立观察 + 重试 + 取消清理），顶栏数据索引排除 `.v-popover` 同名链接 |
| [0077](./decisions/0077-home-roll-with-feed-account-and-update-dot.md) | **取流账号下的首页「换一换」与更新提醒点**：开启「首页推荐流使用取流账号」时 `.roll-btn` 只刷新被 `#pluma-feed-hide` 隐藏的 `.feed-card` 批（可见的 `.bili-feed-card` rcmd 批不动）→ 结果条「换一换」改点右侧悬浮栏内层 `.flexible-roll-btn-inner`（重拉 rcmd 批并回顶），无隐藏样式时仍走 `.roll-btn`；计数排除隐藏 `.feed-card` 子树并观察 head 隐藏样式增删；`setUpdateSink` 接上即主动 `ensureUpdateRead()`、`readUpdateStatus` 消息失败时回退直读 storage，顶栏 `.pt-pluma .pt-dot` 与未开启美化时的胶囊 `.capsule.has-update` 均能亮起（真机降级版本复现验证） |
| [0078](./decisions/0078-default-settings-adjustment.md) | **扩展默认设置调整（2026-12-26）**：屏蔽 PCDN 线路开；使用取流账号播放关（`DEFAULT_STREAMING_IDENTITY='page'`）；删除广告开；保留活动横幅 / 动态页推广卡 / 调试模式 / 隐藏顶部大图推荐关；首页 9 类专题默认全隐藏（`hideCategories=OBSERVED_CATEGORIES`，显式 `[]` 保留）；美化开（圆角 18px、背景透明度 0%、悬浮 / 动效开）；页内角标关；视频环境光开 + 泊松扩散；评论 IP 属地 / 树状楼中楼开；自动检查更新开。只影响未保存过的键 |
| [0079](./decisions/0079-live-controls-clean-and-rank-popup.md) | **直播间控制、净化与榜单弹窗重绘（2026-12-27）**：自动最高画质（默认关，`switchQualityAsync` 取 `qn` 最大档、每房间一次、有界重试）；直播快捷键（默认开，F 全屏 / D 弹幕 / ↑↓ 音量 ±10，MAIN 世界读 `window.livePlayer`，属性镜像开关）；净化覆盖直播间横幅 `.left-container > .flip-view` + 新增「保留直播间横幅」（默认关）；「房间观众 / 大航海」榜单弹窗展开态提 `z-index: 11` 盖住弹幕（`.list-cntr[style*="z-index: 1"]` / `.guard-rank-cntr.open`）并按 MIUIX OS4 重绘（分段胶囊 / 数字 chip 名次 / 白环头像 / shadow 注入 `webcomponent-userinfo`）；§五-六续：环境光全页面可开关、直播播放页环境光（宿主 `appendToBody + z-index 2`、全屏/小窗判定、退出全屏重挂观察器）、直播页材质重做与光晕通透化、视频页弹幕发送栏例外、hoverFx 覆盖审查（消息通知卡 / opus 正文卡）；§七：礼物栏无缝、标题入口玻璃胶囊、信息卡错位修复、悬浮钮去外框、TA 动态胶囊贴合文字、阴影令牌名修正、顶栏阴影压回、环境光切清晰度不再被黑色占位层盖住；首帧占位图隐藏、加载期兜底探测接管光晕；展开键改玻璃小胶囊 + 强调箭头、滚动小窗立即切 mini 防光晕延伸闪烁 |
> ⚠️ **这张表必须与实际 `docs/decisions/` 对账** —— 2026-10-30 发现它漏了 0029/0030（新增 ADR 时忘了登记）。现在由 `check-adr-index` 自动断言，漏登记会红。
ADR 里没有的，查 [03-open-questions.md](./03-open-questions.md) 末尾的"决策记录"表格。

### 我要改代码 / 加功能

先读 [04-project-structure.md](./04-project-structure.md) §2「各层职责与禁令」。**别凭直觉往目录里塞文件**——禁令都是有原因的。

### 我要改界面 / 视觉

规则看 [02-ui-spec.md](./02-ui-spec.md) §6，值看 `src/design/tokens.css`（两处分工见方案 §9 R1）；2026-11 起有一份 UI 改版施工方案：[plans/2026-11-16-ui-redesign-plan.md](./plans/2026-11-16-ui-redesign-plan.md)（**草案，待拍板**，未动代码）。

### 我要发布一个版本

读 [guides/releasing.md](./guides/releasing.md)（命名、zip 结构、发布步骤）与 [guides/versioning.md](./guides/versioning.md)（版本号怎么定）。
Release 说明的措辞与结构看 [guides/release-notes-template.md](./guides/release-notes-template.md)；分发边界为什么这样划，看 [ADR 0018](./decisions/0018-ship-built-artifacts.md)。

> ⚠️ **下面全是历史方案，没有一份"当前有效"。**
> - [plans/1.0.0-release-plan.md](./plans/1.0.0-release-plan.md) —— **已发布（2026-10-29）**，历史记录（2026-11-10 精简至 130 行，只留决策与被引用的判据）。
> - [plans/1.1.0-completed.md](./plans/1.1.0-completed.md) —— **已发布（2026-11-10）**，历史记录。由原 `1.1.0-plan.md` + `1.1.0-multitool-plan.md` 合并而成；
>   那两份原件只保留为**引用锚点**（多份 ADR 按路径链接它们，删了会死链），内容已全部并入本文件。
>
> **要发下一个版本，别照它们抄流程** —— 用上面的 `releasing.md` + `versioning.md`。

### 我要动消息协议

读 [protocols/messages.md](./protocols/messages.md)。注意：`src/shared/types/messages.ts` 是真相源，文档是解释。

### 我要排查一个 bug / 改完不确定有没有坑
读 [guides/methodology.md](./guides/methodology.md)。两个部分：**穷举法**（怎么从症状走到根因，什么时候不该用它）和**考虑周全七问**（判据还是参数、修在哪一层、时序约束、反例验证……）。

具体怎么调 DNR、抓包、看日志，看 [guides/debugging.md](./guides/debugging.md)。

### 我要在真实登录态下验证画质 / 抓 playurl

`poc/verify/` 那套是干净 profile，拿不到你的登录态。要用 `bsk`（browser-skill）：配置、三个坑、验证命令见 [guides/browser-skill-setup.md](./guides/browser-skill-setup.md)。**这是本机环境快照，不是通用安装指南**；通用安装看官方 `AGENT_INSTALL.md`。

### 我在调 DNR 相关的问题

读 [decisions/0002](./decisions/0002-dnr-to-replace-cookie-header.md) 的"已知风险"一节，以及 [guides/debugging.md](./guides/debugging.md)。

### 用户说"Hi-Res 显示了但没声音"/"杜比放不出来"

读 [guides/audio-environment.md](./guides/audio-environment.md)。杜比要三条同时成立（EC-3 解码器 / media foundation flag / 系统空间音频），缺一条就静默降级。**扩展不解码，这条链路永远是浏览器 + 系统的事。**

---

## 已定事项与进度

> **本文不维护这两样，因为它们各有权威位置**，抄一份必然漂移。

| 想知道 | 去哪看 |
| --- | --- |
| **进度**（做到哪了） | 根 [README.md](../README.md) 首屏那一行 |
| **阶段与路线** | [04-project-structure.md](./04-project-structure.md) §6 |
| **16 个待确认问题的状态** | [03-open-questions.md](./03-open-questions.md) §0 总览表 |
| **每个决策的理由** | [decisions/](./decisions/) |

---
## 文档一致性约定

**规则本身在 [AGENTS.md](../AGENTS.md) §6**（权威位置表、引用规则、长度纪律），本文不重复；这里只放**检查命令**——因为 `AGENTS.md` §6.3 指向本文，而**命令只能有一处定义**。

### 文档检查命令

`node scripts/check-docs.mjs`：死链 + 4 份主文档的章节连号（含重复编号检测）。**改了文档跑 `node scripts/verify.mjs --fast` 就够** —— 文档检查已在那条链里，不用单独跑。**任何一项输出异常，先修完再交付。**

---
## 文档维护原则

1. **代码是真相，文档是解释。** 不要在文档里维护第二份"可执行的事实"（完整路径列表、完整类型定义）。文档放摘要 + 指向代码的引用。
2. **ADR 只记"改了主意"和"做了选择"。** 不记日常改动。
3. **待确认清单是有状态的**：🔴 阻塞 / 🟡 影响架构 / 🟢 可延后 / ✅ 已决策。解决一条就更新，别让它变成考古材料。
4. **编号即阅读顺序。** 新增文档时想清楚它该排第几，而不是随便加个名字。

---
## 本文件的失败史

> 记在这里而不是散在正文，是因为它们是**这个文件为什么这么短**的理由。**想往本文加一份"副本"之前，先看这两条。**

1. **曾自己维护一份「权威位置」副本** —— 与 `AGENTS.md` §6.1 漂移（少了两行），2026-10-26 删除。
2. **「已定事项」表抄错过状态** —— 写「Q4 ❌ 未做」，而 `03-open-questions.md` §0 记的是「Q4 ✅ 已实测」。

**共同结论：凡是"两边各写一份"的，最后都会变成两边不一样。**
