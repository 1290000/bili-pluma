# REPORT · 评论 IP 属地 —— Phase 0 真机实测（2026-12-04）

> 目的：为「评论 IP 属地显示」功能在写码前锁定真实环境事实。
> 环境：Edge 158 / bsk 0.5.0 / 已登录 B站主账号（主账号昵称脱敏）；
> 样本：`https://www.bilibili.com/video/BV1Mr1ezGEva`（aid `117710809734696`）。
> 手段：bsk `evaluate`（页面 MAIN world），只读，不点赞/不发布/不发写请求。

---

## 结论（TL;DR）

1. **桌面网页当前不渲染 IP 属地**（用户假设成立）。评论操作行文本只有「时间 / 点赞数 / 回复」，无任何地区文本。
2. 评论 DOM 是**开放的 Web Component 影子树（open shadow DOM）**：
   `bili-comments` → `bili-comment-thread-renderer` → `bili-comment-renderer` → `bili-comment-action-buttons-renderer`。
   因此 `document.querySelector('.reply-item')` 一律为 0，**必须进 shadowRoot 才能拿到节点**。
3. 评论节点**没有 data-id 之类的 rpid 属性**（`getAttributeNames()` 为空，`id="comment"` 是通用值）。
   但组件实例上带着完整评论对象 **`el.__data`（等价 `el.data`）**，其中含 `rpid` 与 `reply_control.location`。
   → **【重要】不需要 hook 网络即可拿到真属地**，这比原方案（拦 fetch/XHR + rpid↔DOM 映射）简单得多且更可靠。
4. 登录态下 `reply_control.location` 真实存在：如 `"IP属地：四川"`；**57/57 条主评论、楼中楼子评论都有**。
5. 插入锚点精确：操作行子元素顺序为 `["pubdate","like","dislike","reply","more"]`，
   `#pubdate.nextElementSibling.id === "like"` → **在 `#pubdate` 之后、`#like` 之前插入**，正好是「时间与点赞之间」。
6. 视觉参考：`#pubdate` 计算样式 `font-size:13px; color:rgb(148,153,160)(#9499A0); line-height:19.5px`。

---

## 逐项证据

### P0-5 桌面是否已渲染属地 → 否
- 操作行 `bili-comment-action-buttons-renderer` 的 shadow 文本：`"2026-12-03 21:42 3969 回复"`。
- 在整行 shadow 文本里匹配地区词 → `null`。
- 遍历 `bili-comments` 全部 shadow 文本，无 `IP属地/属地`。

### P0-1 / P0-2 DOM 结构与 rpid 锚点
- `document.querySelector('bili-comments')` 存在，`.shadowRoot` 非空（open）。
- 树：`bili-comments#shadow > bili-comment-thread-renderer#shadow > bili-comment-renderer#shadow > bili-comment-action-buttons-renderer#shadow`。
- `bili-comment-thread-renderer`.getAttributeNames() = `[]`；`bili-comment-renderer` 仅 `id="comment"`。
- 组件实例属性含 `__data`：`{"rpid":322089390065,...,"reply_control":{"location":"IP属地：四川","time_desc":"1天前发布",...}}`。
- 57 条主评论扫描：`withLoc=57, withoutLoc=0`。

### P0-6 楼中楼
- `bili-comment-replies-renderer` shadow 内的 `bili-comment-reply-renderer` 同样有 `__data`，`root=父rpid`，含 `reply_control.location="IP属地：四川"`。
- 子评论的操作行结构同样是 `["pubdate","like","dislike","reply","more"]`。

### P0-7 插入锚点与样式
- `#pubdate` 计算样式：`13px / rgb(148,153,160) / 19.5px`。
- `#pubdate.parentElement` 即 `bili-comment-action-buttons-renderer` 的 shadow 容器；兄弟顺序 pubdate→like→dislike→reply→more。

### P0-3 / P0-4 接口（备用验证，非本方案依赖）
- 登录态页面内 `fetch('/x/v2/reply?...&oid=<aid>', {credentials:'include'})` → `code:0`，`reply_control.location` 为 `"IP属地：江苏/重庆/…"`。
- 说明数据源确实来自 B站官方字段；但**新方案直接从组件 `__data` 读，不必再发请求/拦请求**。

### 其它
- 全页可达 shadow host 约 **922 个**（大量嵌套 Lit 组件）→ 观察器必须**按已知 tag 定向挂载**，不能盲扫全部。

---

## 对实现方案的影响（相对架构师初版的修订）

| 维度 | 初版（网络观察） | **修订版（组件数据直读，推荐）** |
| --- | --- | --- |
| 取数 | MAIN hook fetch/XHR，rpid↔DOM 映射 | MAIN 读 `el.__data.reply_control.location` + `rpid`（同一元素，天然对应） |
| 复杂度/风险 | 需拦截、克隆、分页/楼中楼覆盖、无 rpid 锚点（已证不存在） | **大幅简化**：无网络 hook、无映射表、无协议消息 |
| 依赖内部点 | 接口响应结构 + rpid 属性（不存在） | Lit 组件私有属性 `__data`（需容错，缺失即不显示） |
| 注入位置 | 需先找到 DOM | 已知 `#pubdate` 之后 |
| 开关 | storage + 消息 | ISOLATED 把开关镜像为 `document.documentElement` 上的属性，MAIN 读取/监听 |

**修订后的组件关系**
- MAIN 入口（world:MAIN，play 页）：观察 `bili-comments` 及其 thread/replies 的 open shadow，渲染完成（`el.updateComplete`）后读 `__data` → 在 `#pubdate` 后插 `<span class="pluma-comment-ip">四川</span>`（幂等）。
- ISOLATED 入口：读 `pluma:comment-ip-enabled`，把 `data-pluma-comment-ip="1|0"` 写/更新到 `documentElement`；MAIN 依此增删。

## 仍需在做实现时顺带确认（低风险）
- 番剧 `/bangumi/play/*` 页是否同样用 `bili-comments`（预期是，同组件）。
- 无 location 的旧评论 → `__data.reply_control.location` 缺失时静默不插。
- 「查看更多回复 / 分页」新节点追加路径（预期仍是同一 `bili-comment-replies-renderer` / `bili-comments` 容器）。
- SPA 换视频/换集：`bili-comments` 重建 → 旧 span 随节点销毁；需清空已注入标记。
- 性能：922 shadow hosts，观察器务必定向（只挂 bili-comments / thread / replies 三类）。
