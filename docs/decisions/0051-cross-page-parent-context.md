# ADR 0051：跨分页评论的父节点上下文（轻量卡片 + 展示状态机）

- 日期：2026-12-18
- 状态：已采纳
- 相关：[ADR 0050](./0050-threaded-comment-tree.md)（树状楼中楼：真实父子关系 + SVG 覆盖层连线 + 只读 GET 授权）

---

## 一、需求与问题

B站评论的父子关系可跨分页：父在第 1 页、子在第 2 页时，当前页渲染不出父节点。第四轮优化前，扩展的只读 GET（`ps=20`）已拿到全部父子链（真实 `parentId`、真实 depth、DFS 序都正确），但父没有 DOM 节点 → 覆盖层拿不到父头像几何 → 不画 elbow → 深层回复视觉悬空，且**没有任何上下文说明**（只剩 B站正文自带的「回复 @X：」）。

**分页只是数据展示边界，不是评论树的逻辑边界。** 本 ADR 记录"父不在当前展示节点时如何表达回复关系"，不改动已满意的树状布局。

## 二、核心原则：展示状态与真实 parentId 正交

真实 `parentId` 恒不改：`buildReplyTree` / `buildConnectorPlan` / DFS / `subtreeLastRowId` / CSS `order` 全部继续用真实 `parentId`。分页切换、展开收起、卡片显隐都不写回 `parentId`。仅在行/节点上加可选 `displayState`（展示状态），与拓扑数据分离：

| 状态 | 判据 | 展示 |
|---|---|---|
| `normal` | 父在当前展示节点集合（或 parent===root/'0'） | 原样，零卡片零新线 |
| `root` | 真正的根评论 | 原样 |
| `external-parent` | 父不在本页、但父信息可获取（缓存命中） | 轻量父评论上下文卡片，保留 parentId/depth |
| `missing-parent` | 父不在本页且取不到内容 | 仅「回复 @用户名」或「未知回复对象」，**不伪造内容、不画无意义连线** |

**不采信正文 @提及判断真实父子**（`parent` 字段才是权威，`dialog` 是顶层祖先、`@` 是文本）；**不因分页切换修改 parentId**。

## 三、轻量上下文卡片

挂在 `bili-comment-reply-renderer` 的 open shadow 内、`div#body` 之前，作为 reply 内部装饰（**不是** `#expander-contents` 的 flex item，不会被当成真实评论节点）；跟随 reply 的 `order` / `margin-left`，随 `removeInjectedTree()` 精确摘除。

- 独立类族 `pluma-comment-tree-context-*`，不复用完整评论卡片样式；
- 内容：被回复者头像（可取时）、`@用户名`、原评论摘要（单行截断 ≤80 字）、「来自第 N 页」标记、「查看原评论」入口；
- **不显示**点赞/点踩/回复、不重复完整用户信息与操作栏、无完整卡片边框背景；只用 1px 浅色左引导线 + 4px 左内边距，12px 低对比字；
- `missing-parent` 只渲染一行文本，无按钮/头像/引导线；
- 只用 `createElement` + `textContent`，绝不 `innerHTML`（§5.3 / ADR 0049 先例）。

连接线：卡片到下方回复用卡片 `::before` 一段短竖线（单段低成本，ADR 0050 §三允许）；**跨页父无 DOM 锚点，覆盖层不画跨页 elbow**（保持"无悬空线"，现状天然如此）；`missing-parent` 绝不画任何线；normal/root 的现有 spine/elbow 算法一字不改。

## 四、父信息获取与缓存（ADR 0050 §4.1 只读 GET 授权的延续）

- 复用**已授权的那次只读 GET**（`x/v2/reply/reply?oid=&root=&type=1&pn=&ps=`）：扩展 `parseThreadLinks` 保留每条 reply 的 `member.uname` / `member.avatar` / `content.message` 产出 `ParentInfo`，**不新增请求**。
- 用户拍板 `ps` 提高（实测可行上限）以覆盖更多跨页父，避免 B 状态退化为 C；仍是一次只读 GET，不自动扫多页。
- 缓存：`GroupState.parentCache: Map<rpid, ParentInfo>`（group 绑定唯一 oid+root）+ 按需页 `Map<pageNo, ParentInfo[]>` + `parentPageFetched:Set<number>` 去重；关→开重置（与 `fullLinks` 同策略）。
- 仅「查看原评论」点击且目标页未缓存时发一次 `pn=N&ps=10` 只读 GET；**不阻塞首次渲染**、fail-soft（失败/不存在保持 `missing-parent` 兜底、静默无控制台）。
- 边界：不拦网络、不读凭据内容、不改响应体、不碰 DNR/PATCH_PATHS/main-world.js（继承 ADR 0050 §4.1）。

## 五、「查看原评论」交互

真机确认：B站 原生 `#pagination bili-text-button[data-idx]` 可切页；子回复 GET 顺序与 UI 分页顺序一致（每页 10 条），父页码 = `floor(apiIndex/10)+1`（同一 root 内可靠）。

点击 → 切到推算分页 → 既有 `MutationObserver → reflowGroup` 接管 → `elById.get(parentId)` → `scrollIntoView({block:'center'})` + 1.5s 高亮 class。失败分支（页码按钮不存在 / 切页后找不到父）→ 轻提示「原评论位于第 N 页，请在分页中查看」，不强行跳转、不改当前展开态。全程不改 `parentId`、不伪造原生请求、不发非 GET。

## 六、不可翻案决策与不回退清单

§3 的 12 条一条不碰；零新增依赖；Shadow DOM 隔离；默认关、可整段回滚。已满意的现状逐条保留：缩进 24px/级 + 72px 封顶、`margin-left` 方案、DFS order 视觉重排、footer order=9999、单 SVG 覆盖层、spine/elbow 几何与栅栏、原生按钮/展开收起/分页、主题只读判定、浅色线色 `#5C5F66`。主题硬约束：真机测试收尾恢复用户原始主题，绝不锁深色（用户级 MEMORY.md）。

## 七、后果

- 正面：跨页父子关系在视觉上可理解——父在本页则正常树、父跨页则轻量上下文卡片 + 保留真实 parentId、取不到父则只显示 @用户名不伪造；分支不串线、无全局竖线、无悬空线。
- 代价：`__data` 与 GET 字段是 B站 私有/未契约字段，改版漂移时静默降级为 `missing-parent`（不报错）；按需定位依赖 UI 分页顺序推算，页码异常时给提示而非强行跳转。缓解：默认关、可整段回滚、真机 6 场景验收。

---

## 八、R4 跨页上下文去卡片化（2026-12-18）

真机量到 §三的"轻量卡片"实际高 61.9px、含 `border-left` + 头像 + 摘要块 + 按钮，视觉上就是一条 mini 评论，与 B站原生评论区格格不入。R4 保留四态/父缓存/只读 GET/点击定位/`parentId` 正交，只改展示形态：

- 上下文改为 `div#body` 上方的**一行低对比内联文本**：`回复 @用户名 · 来自第 N 页`，**不展示父摘要**（正文自带「回复 @X：」前缀，重复会抢占主体）；
- 删除 `border-left`、伪元素短竖线、头像 `<img>`、摘要块、按钮外观、背景盒、阴影与圆角；高亮只保留 1.5s 极淡背景，**无描边无圆角**；
- 整行可点（保留定位能力，`cursor:pointer` + 行级 click 委托，页码仍从 `data-pluma-ctx-page` 读）；`missing-parent` 仍仅一行文本、不可点、无线；
- 低对比通过 `opacity` 实现，颜色仍取 `resolveLineColor()` 唯一入口，**不新增颜色常量、不改线色**。

与 §三的卡片视觉描述冲突时，**以本节为准**；DOM 挂载点、幂等、精确摘除、跳转与缓存策略全部不变。

---

## 九、R5 引用与布局边界（2026-12-19）

R4 的行内上下文形态与四态机不变；R5 只明确“回复对象引用”与“当前页布局”的边界：

1. `external-parent` 只说明本条回复的父在本页无 DOM 锚点且缓存有父信息，**不改变当前页 `layoutDepth`**：跨页父不缩进、不建 spine，布局上退到最近已渲染祖先或 root。
2. `parentId` / `depth` / `displayState` 原样保留；同一评论多个引用不叠加缩进（`layoutParentId` 单值、单链去重），正文「回复 @X」仍只用于 `missing-parent` 取用户名。
3. 「查看原评论」分页切换后，父进入 `elById` → `renderedIds` 重算 → 子回复 `layoutDepth` 自动 1→2（24→48px），context 行消失并补上肘线；全程不改 `parentId`。
4. 跨页父无 DOM 锚点 → 覆盖层不画跨页 elbow；本页已渲染的子树按可见父链照常连线，纵向错位端不画悬空线。

与 §二/§六冲突的“按完整 depth 缩进 / 保留跨页父额外缩进”以本节为准；跳转 / 高亮 / 缓存 / 零新按钮与主题只读判定全部不变。
