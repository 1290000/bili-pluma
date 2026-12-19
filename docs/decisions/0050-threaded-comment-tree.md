# ADR 0050：评论区树状楼中楼（真实父子关系 + SVG 覆盖层连线）

- 日期：2026-12-18
- 状态：已采纳
- 相关：[ADR 0049](./0049-comment-ip-location-from-component.md)（评论组件直读 + 只追加节点 + 静默降级）、[ADR 0033](./0033-panel-first-interface.md)（面板为主交互入口）

---

## 一、需求与背景

用户希望 B站 评论区呈现 YouTube 式树状楼中楼：清晰的父子层级、连续的连接线、统一缩进、多级嵌套，且保留 B站 原有内容与交互。首版实现（给扁平列表加绝对定位线）经真机验证存在拓扑级缺陷：长竖线贯穿全楼到分页栏、elbow 悬空、深层层级被压平、折叠后错位。本 ADR 记录重构后的技术方案与权限边界。

## 二、方案：线是"树的边"，不是"行的装饰"

真实 `(rpid, parent)` → 逻辑树 → DFS 可见行 → 连接计划（spines + elbows）→ 按实测几何画进**单个 SVG 覆盖层**。

- **每条 spine（竖线）有真实父节点主人**：从该父头像下方起、到其最后一个可见直接子节点的转角止。不存在无主竖线，因此竖线不会贯穿到无关回复或分页栏。
- **每个 elbow（转角）对应一条真实父子边**：起点取同一 spine 的 x，终点 = 实测子头像左缘 − 固定 gap，不按假定缩进反推、不受硬编码长度限制。
- **一次画全楼**：所有边画进同一个 `svg.pluma-comment-tree-overlay`，spine 是一条连续 path（天然无接缝）；折叠后按新可见集重算。
- **不移动、不替换任何 B站 节点**：扁平列表原样保留；逻辑树是内存对象，视觉由覆盖层 + host 上的层级变量表达。

## 三、为什么不用 CSS 伪元素画连接线

用户技术要求"优先 CSS 伪元素，必要时独立容器"。每行只有两个伪元素，无法表达"一条 spine 穿过 N 个中间行 + 多个不同层级祖先 spine 叠加 + 圆角贝塞尔 + 精确 Y 区间"；强用伪元素会退回"每行一段绝对定位线"的老路（正是首版缺陷的根因）。故选独立 SVG 覆盖层，插在 `bili-comment-replies-renderer` shadow 的 `#expander` 内、`#expander-contents` 之前（画在内容下层），`pointer-events:none`，可幂等摘除。伪元素仅用于 chevron 箭头等低成本装饰。

## 四、权限边界（关键）

### 4.1 只读 GET `x/v2/reply/reply` 的授权

本功能会发**一次只读 GET**（`https://api.bilibili.com/x/v2/reply/reply?oid=&root=&type=1&pn=&ps=`），用页面当前登录态（MAIN world `fetch`，`credentials:'include'`）拿完整父子层级。这是在 ADR 0049 之外新增的网络行为，故在此明确授权与边界：

- **只读**：GET，读的是 B站 本来就返回的公开评论 JSON；**不拦网络、不 hook fetch/XHR、不读 cookie 内容、不把数据发给 background 或扩展页、不改任何响应体**。
- **不碰高风险链路**：不触及 `PATCH_PATHS` / `PATCH_HOSTS` / `src/content/main-world.js` / `dnr.ts`，不因此重跑 DNR 回归。
- **为何必要**：桌面网页默认只渲染浅层回复（parent===root），深层父子关系要靠这次只读 GET 才能拿到；拿掉会让层级判断、折叠条数 N 退化成"只按已渲染节点"的不准确状态。
- **fail-soft**：请求失败 / 超时 / 非 200 / 形状异常一律返回 `null`，观察器静默降级为"只用 DOM 已渲染浅层"，不报错、不刷控制台。

结论：这是"多看了一段页面本来就会请求、用户本就有权看到的公开数据"，不扩大权限。

### 4.2 与 ADR 0049 的继承与差异

- 继承：沿已知组件链**定向**观察（不盲扫）、读组件 `__data`、只追加节点、全程静默容错、独立属性 `data-pluma-comment-tree` 与类名族 `pluma-comment-tree-*`、与 IP 属地严格隔离。
- 差异：注入物从"纯文本 span"扩展到"SVG 覆盖层 + host 层级变量 + chevron"，注入更重，但全部 `pointer-events:none`（chevron 除外）、可幂等摘除、默认关（跟随开关）、可整段回滚。

## 五、多级嵌套与 gutter 封顶

取消两层级硬编码（`MAX_SUB_REPLY_THREAD_INDENT` / `MAX_INDENT`）。缩进统一在 `layout.ts`：`indent(d) = d<=4 ? 24*d : min(120, 96+12*(d-4))`，绝对封顶 120px，第 7 层+ 共用列。这是**明确声明的视觉降级**：层级语义仍由 spine/elbow 表达，但更深层的头像缩进不再增加，以免正文区被挤没。

## 六、动态适应

- 折叠/展开只改 `collapsed` 集合 → 重算连接计划 → 覆盖层只更新目标分支的 spine/elbow，其它分支几何不变。
- `ResizeObserver`（`#expander` / `#expander-contents`）+ `window.resize` → rAF 合并重测重画。
- 滚动用容器内相对坐标，不改变相对几何，不重画。
- 覆盖层自愈式重建（标记与节点不一致即重建，复用 ADR 0049 自查模式）；关开关/dispose 完整还原。

## 七、不可翻案决策的遵守

§3 的 12 条决策一条不碰：纯 MV3、请求级代理、不切 cookie、不碰 DNR/响应体改写、不做伪装会员标识、不做远程配置、不上架、只 Chrome+Edge。本方案不发非只读请求、不读凭据内容、不改响应、不加依赖。

## 八、后果

- 正面：真正按父子关系生成树状结构，线连续、缩进统一、支持多级、折叠隔离、动态适应；用户可随时关闭（默认关）回到 B站 原样。
- 代价：`__data` 是 B站 私有字段、只读 GET 的接口形状可能漂移；改版后静默失效（不报错）。缓解：默认关、可整段回滚、真机 8 场景验收。

---

## 九、R2 减法修订（2026-12-18，第二轮重构）

首版拓扑重构（本 ADR 正文）解决了"线贯穿全楼 / 悬空 / 层级抹平"，但真机暴露新问题：为表达每一条父子边，画出 5 spine + 8 elbow（含一条 1038px root 长竖线），并给每条有后代的回复注入「收起回复」胶囊（10 条里 6 条），正文被 host `left` + `#body padding-right` 双重挤压（597→573→549px）。视觉杂乱。R2 在不推翻本 ADR 拓扑模型（线仍是树的边、单 SVG 覆盖层、只读 GET）的前提下，做三项减法修订：

1. **收起按钮**：删除扩展注入的逐条 chevron（`chevronLabel` / `setChevronCollapsed` / `resolveActionColor` 及注入段），整楼展开/收起全部复用 B站原生 `#view-more`「共N条回复，点击查看」与 thread 内原生「收起」。真机证实原生无逐条折叠、逐条按钮 100% 为扩展注入，故扩展交互按钮数降为 0。分支级折叠不作为默认能力。
2. **连接线**：取消 root 贯穿 spine；单子父不画 spine（竖线只在 ≥2 可见直接子时画）；肘线最小横向段 `ELBOW_MIN_RUN` 8→12 消除零长度线；depth ≥ 3 不画肘线，靠 B站原生「回复 @用户名」表达对象；线色降为低对比度中性色（夜间 `rgba(255,255,255,0.20)` / 浅色 `#C9CCD1`）、`stroke-width` 1.5→1。预期线数 13 → 约 1–2 spine + 4–5 elbow。
3. **缩进**：每级步长 24→16px，视觉封顶 `min(48, depth*16)`（depth≥3 固定 48px）；删除 `#body padding-right` 的 indent 赋值，改固定 8px 防压线；正文宽不再随深度无限收窄。逻辑深度仍不封顶，仅视觉列封顶。

此修订与正文第二/五/六节的旧参数（96/120px 缩进、逐条 chevron、`#D0D4DC` 1.5px 线）冲突时，**以本节为准**。只读 GET 授权（第四节 4.1）与所有不可翻案决策（第七节）不变。设计细节见 `.tmp/visual-review/R2-DESIGN.md`（gitignore）。

---

## 十、R3 树序修订（2026-12-18，第三轮重构）

R2 的"减法"方向错了：真机发现它把线几乎全删（只剩 1 条 spine + 0 肘线），但根因不是"线太多"，而是**线画在错误的时间序扁平列表上**——B站 DOM 里回复按发布时间平铺，父子节点不相邻（实测父在 DOM[0]、子在 DOM[2]/DOM[8]，中间隔 6 条无关行），任何父→子线必然跨过无关行，形成用户看到的"贯穿竖线 Timeline"。R3 恢复真正树状分支，用户已拍板接受"时间序→树序"的阅读顺序改变（同 YouTube/GitHub Discussions）。

1. **真实树重建**：只用 `__data.parent`（**权威字段**；`dialog` 是对话顶层祖先不是父，正文「回复 @X」会挂错父，均不采信；时间序也不采信）从扁平数组建完整树（`ReplyTreeNode` / `ReplyTree`），DFS 摊平，保留 Root/Parent/Child/Sibling 语义。逻辑深度不封顶。
2. **视觉 DFS 重排（关键，CSS order 只改视觉序不改 DOM）**：给 `div#expander-contents` 注入 `display:flex;flex-direction:column`，按 DFS 序给每条 reply 设 `style.order`（`#view-more` 置末尾）。**DOM 节点一个不移动、不替换、不改结构**，B站原生事件/分页/收起全不变；关开关可精确还原。这样同一子树视觉连续，线只走自身子树、不碰无关节点，天然无全局贯穿线。
3. **每子树连接线**：spine 只覆盖"分叉父自身子树区间"（加 `subtreeLastRowId` 约束不越界）；恢复单子短肘线与 depth3 肘线；root 仍不建 spine（在主评论容器外，画了就是贯穿线）。参数 `INDENT_STEP` 16→24、`VISUAL_INDENT_CAP` 48→72（3 视觉层，d≥4 封顶但逻辑树完整）、`ELBOW_MIN_RUN` 12→6、移除 `DEEP_NO_ELBOW_DEPTH`；线色/线宽保持 R2 低对比度 1px。浅色档后按用户 BiliPai 浅色截图实测 RGB(92,95,102) 对齐（原 `#C9CCD1` 偏淡），深色档不变，仍属清晰但不刺眼。
4. **保留 R2 成果**：注入交互按钮 0（复用原生展开收起）、无重复竖线、无装饰、正文不无限收窄（cap 72 ≪ R1 的 120）、单 SVG 覆盖层、只读 GET 授权不变。

与 §九（R2 减法）冲突时，**以本节为准**。设计细节见 `.tmp/visual-review/R3-DESIGN.md`（gitignore）。主题硬约束：真机测试收尾必须恢复用户原始主题，绝不锁深色（见用户级 MEMORY.md）。

---

## 十一、R4 连接线几何修订（2026-12-18）

R3 的树序与拓扑不变；真机量到肘线路径末段为 `L 124 87.91 L 124 87.91`（水平尾段 0），圆角把 24px 缩进下仅有的 8px 横向空间吃光，视觉上退化为直角/毛刺。R4 只修几何，**不改线色/线宽/拓扑**：

1. `BEND_OFFSET 9→0`：spine 终点与肘线转角都落在子头像实测中心轴，不再偏上 9px；spine x 仍严格等于父头像实测 `cx`（否决独立 gutter 列）。
2. 新增 `ELBOW_TAIL_MIN=3` 与 `clampElbowRadius()`：半径取 `min(9, run-3, cy-y0)`，保证圆角后仍有 ≥3px 水平尾段；纵向不足时半径回退，分支点不会越过 spine 起点。
3. 分叉肘线新增 `buildBranchElbowPath()`：从 spine 上的分支点 `(px, cy-r)` 起笔，不再重复画 spine 已有竖段；**单子父没有 spine**，其短肘线仍用 `buildElbowPath()` 自带竖段，这是正确形态。
4. `ResizeObserver` 增挂每条 `#body`：图片/表情改变单行高度时也能触发 rAF 重测；滚动仍不监听、不重画。
5. 线色常量与唯一入口不变：浅 `#5C5F66`、深 `rgba(255,255,255,0.20)`、`stroke-width=1`；`stroke-linejoin=round` 只改描边接合，不改颜色。

与 §五/§九/§十中冲突的旧几何参数以本节为准；反向验证（半径回退、分叉起笔回 y0、spine x 改 gutter、线色回旧值）必须变红。

---

## 十二、R5 布局锚点修订（2026-12-19）

R4 几何不变；最小复现确认根因是把 GET 完整链 `depth` 当成了当前页布局深度：跨页父虽无 DOM 节点，仍多推 24px/级，并让深层肘线因 72px 封顶横向段为 0 而被砍。R5 只分离“引用”与“布局”，不推翻树序 / 单 SVG / 只读 GET：

1. `depth` 仍是 GET 完整链的**引用深度**，只用于拓扑 / 诊断；`parentId`、`rootId`、`dialog` 语义不变。
2. 新增只读派生 `layoutDepth` / `layoutParentId`：由当前页 `renderedIds` 沿单链推导，未渲染的中间父跳过；重复引用只取第一条，正文 `@` 不参与。
3. `margin-left` 与肘线判据只用 `layoutDepth`；spine owner 取 `layoutParentId`（最近已渲染祖先），跨页父不参与缩进、不建 spine、不得画到页外或形成悬空线。
4. 24/48/72 缩进、72px 封顶、线色（浅 `#5C5F66` / 深 `rgba(255,255,255,0.20)`）、`stroke-width=1`、`BEND_OFFSET=0`、`ELBOW_TAIL_MIN=3` 全部不变；不新增 gutter 列、按钮或视觉组件。

与前文冲突的“用完整 depth 缩进 / 以完整 parent 建 owner”以本节为准；反向验证（退回 `row.depth`、退回完整 `parentId`、删纵向错位守卫）必须变红。

---

## 十三、R6 连线同源与同列 continuation（2026-12-19）

R5 的布局锚点不变；R6 只修连接计划与 SVG 几何的同源性，不改线色 / 线宽 / spine x / 单 SVG 方案。

1. spine 终点取「最后一条真正画得出来的子边转角」与子树末行栅栏的较小值，不再直接用拓扑 `lastChildId`；末子跨页 / 测不到 / 纵向错位时不留悬空线头。
2. 可见父子边一律取 `plan.elbows`（当前页可见父链），不读完整链 `node.childIds`；脏 links 里同一 `replyId` 的重复引用去重。
3. 视觉缩进封顶后父子同列时，真实父子边退化为 collinear continuation（同一 SVG、同色同宽）；仅当父子头像中心轴差 ≤1px 才降级，避免把错列边画成假线。
4. 16–20px/级不采用：头像半径 12px + `AVATAR_GAP=4` 下可用横向段仅 0/2/4px，低于 `ELBOW_MIN_RUN=6`，会砍掉肘线；保持 24/48/72 与 72px 封顶。

与前文冲突的“spine 终点只看拓扑末子 / d≥4 同列边自然丢弃”以本节为准；反向验证（恢复 `lastChildId` 终点、恢复 `node.childIds` 判据、删除 collinear 降级）必须变红。

---

## 十四、R7 首屏 GET 与当前页 DOM 身份合并（2026-12-19）

只读 GET 只覆盖首屏（`ps=50` 常被服务端 clamp 到 20）。`observe.ts` 不再用 GET 链接表整体替换 DOM 身份，改为 `mergeReplyLinks()`：GET 优先、当前页 DOM `__data` 补齐未覆盖的回复；重复 `replyId` 只保留第一条。否则楼中楼第 3 页以后不进 `visibleRows`，既没有缩进 / order 也没有连线。

不新增网络请求、不改线色 / 线宽 / 缩进 / 头像间距，也不新增 UI。反向验证：恢复“GET 整组替换 DOM 链”时，第 3 页用例必须变红。

---

## 十五、R8 圆角让位但不回程（2026-12-19）

连续 spine 与分叉肘线 Q 在 `[cy-r, cy]` 重叠，形成用户否掉的「竖线穿过圆角」；回程 Q 虽消除重叠，却形成用户同样否掉的括号。
最终方案：spine 在分叉处止于 `cy-r`，下一段以 `M x cy` 直接续纯竖线（全路径仅 M/L，无 Q/C/A 回程）；窗口内只有肘线 Q，末分支不再续线。
半径与肘线同源、相邻分支各让半间距的 clamp 保留；所有 path 仍 `stroke-linecap=round`，`AVATAR_GAP=4`、线色 / 线宽 / spine x / 24-48-72 缩进 / 第 3 页合并 / artifact 修复均不变。
与旧方案（连续 spine、回程 Q）冲突时以本节为准；反例：恢复连续 spine 或回程 Q，定向断言必须变红。

---

## 十六、R9 末子让位与连续 spine（2026-12-19）

用户决定性规则：**末尾**竖线不能穿过圆角，**中间的可以**；分叉肘线保留 Q 圆角（否决水平直线）；全程无回程 Q（否决括号）。
实现：`buildSpinePath` 一条连续 `M x y0 L x y1`，中间分叉 cy 全部由 spine 覆盖（正常穿过）；仅末子让位——spine 终点 `y1 = cy_last - r_last`（末条可画子边的圆角起笔点），与末子肘线 Q 起笔点同源无缝；fence 栅栏与 R6 candidate-first 保留。
半径与肘线共用 clamp、相邻分支各让半间距不变；单子父短肘线 `buildElbowPath`、collinear 不动。
覆盖关系：§十五（R8）「所有分叉都让位」被本节取代（那会造成中间断裂）；与前文「竖线穿过圆角」冲突处以本节为准——被否的仅是末子穿角，中间穿过圆角是用户接受的形态。
冻结项：`AVATAR_GAP=4`、所有 path `stroke-linecap=round`、线色（浅 `#5C5F66` / 深 `rgba(255,255,255,0.20)`）与 `stroke-width=1`、spine x=父头像实测 `cx`、24/48/72 缩进与 72px 封顶、collinear、第 3 页合并、check-artifact 修复均不变。
反向验证：恢复全分叉让位 / 末子 spine 画到 cy / 肘线改水平直线，定向断言必须变红。
