# ADR 0049：评论 IP 属地显示（读取 B站评论组件 location，只读注入）

- 日期：2026-12-04
- 状态：已采纳
- 相关：[ADR 0033](./0033-panel-first-interface.md)（页内面板为主入口）、[ADR 0031](./0031-page-level-visual-cleanup-boundary.md)（页内改动边界）

---

## 一、需求

用户希望在 B站 视频 / 番剧页的**每条评论**（含楼中楼）旁边看到该评论的 IP 属地。
桌面网页当前**不渲染**这一信息（Phase 0 真机实测确认），需要扩展自己补上。

## 二、方案：直接读评论组件的私有数据（组件直读）

Phase 0 实测（`poc/probe/comment-location/REPORT.md`）锁定的事实：

1. 评论区是 **open shadow DOM** 组件树：
   `bili-comments → bili-comment-thread-renderer → bili-comment-renderer →
   bili-comment-action-buttons-renderer`（`#pubdate/#like/#dislike/#reply/#more`）；
   楼中楼：`… → bili-comment-replies-renderer → bili-comment-reply-renderer`。
2. 评论 host **没有 rpid 之类属性**，但组件实例上带着完整 reply 对象
   **`el.__data`（等价 `el.data`）**，含 `rpid` 与 `reply_control.location`
   （如 `"IP属地：四川"`），**57/57 条主评论与楼中楼都有**。
3. 插入锚点精确：在 `bili-comment-action-buttons-renderer`.shadowRoot 里，
   `#pubdate` 之后、`#like` 之前，正好是「时间与点赞之间」；`#pubdate` 实测样式
   `13px / #9499A0 / line-height 19.5px`。

因此方案是：一个 **MAIN world** 内容脚本，沿已知组件链**定向**观察 comment/reply 元素，
等它渲染完成（`el.updateComplete`）后读 `__data.reply_control.location`，
把一段 `<span class="pluma-comment-ip">四川</span>` 插到 `#pubdate` 之后。

**不做**的事：不 hook `fetch`/XHR、不拦网络、不改响应体、不建 rpid↔DOM 映射表。

## 三、`__data` 的容错立场（最重要的取舍）

`__data` 是 **B站 组件的私有字段**，不是公开契约，可能随改版漂移。立场：

- **缺 `reply_control.location` / 结构变化 / 取不到 `#pubdate` → 静默不插。**
- **绝不显示「未知」或任何占位**：宁愿这一条什么都不多，也不要陈述一个不存在的结论。
  （与全项目「不许谎报」同一条纪律。）
- 观察器全程 try/catch 静默，任何一条出错都不影响其它评论、不刷屏。

代价写清楚：B站 若改结构，本功能会**静默失效**（不报错 = 用户以为没开）。
缓解：开关默认关；失效时只是"看不到属地"，不影响页面任何其它行为；可整段回滚（见 §八）。

## 四、为什么不改响应体、为什么不算越权

- 属地数据在评论接口响应里也有，但**读取组件实例即可拿到**，无须拦网络，因此本功能
  **完全不碰** `PATCH_PATHS` / `PATCH_HOSTS` / `src/content/main-world.js`（那套是高风险的
  响应体改写，改动要重跑 DNR 回归）。本功能是**另一条独立链路**。
- 本功能只做两件只读动作：**读 DOM（含 shadow）** + **追加一段纯文本 `textContent`**。
  不发请求、不读 cookie、不写任何页面数据、不改任何响应。
- 追加的是**纯文本节点**，用 `textContent` 写入（**绝不用 `innerHTML`**），不执行任何标记。
  所以即使 `location` 字段被恶意构造，最坏结果也只是一段文本，不会成为注入点。

结论：不算扩大权限。它是"多看了一段页面本来就有的数据，再显示出来"。

## 五、shadow DOM 内联样式

B站 的评论是 shadow 树，外部 CSS 不穿透。所以属地 `span` 用**内联样式**：

```
font-size:inherit; color:#9499A0; line-height:inherit;
margin-left:8px; white-space:nowrap; user-select:none;
```

- `font-size` / `line-height` 用 `inherit` —— 跟随 `#pubdate` 的实际字号/行高，
  比写死 13px 更能适应 B站 后续调整；颜色固定 `#9499A0`（与实测一致）。
- `white-space:nowrap`：属地不与时间/点赞折行；`user-select:none`：不干扰用户复制。
- 因为不能引用 `tokens.css`（CSS 变量不穿透 shadow），这里只能写内联常量。

## 六、开关镜像：`documentElement[data-pluma-comment-ip]`（无 postMessage）

- 开关存在 `storage.local` 的 `pluma:comment-ip-enabled`（默认关，fail-closed）。
- 观察器跑在 **MAIN world**（要读页面组件实例），读不到 `chrome.storage`；
  开关由 **ISOLATED** 侧（播放页 `entrypoints/content.ts`、动态详情页 `entrypoints/comment-ip-flag.content.ts`）
  读取并**镜像**成 `document.documentElement` 上的 DOM 属性 `data-pluma-comment-ip="1|0"`：
  - 启动：先同步置 `'0'`（fail-closed），再异步读 storage 覆盖；
  - 变化：复用已有的 `chrome.storage.onChanged` 监听，实时翻属性。
- MAIN 侧用属性 `MutationObserver` 监听该属性 → 开则对已注入元素重插、关则移除。
- **不走 postMessage**：这个信号只需"主世界可读 + 能被属性观察器捕获"，
  一个 DOM 属性比跨 world 消息通道更简单、也不会因时序丢事件；且它**只决定显不显示**，
  不携带任何数据、不驱动任何写操作，页面脚本读它/改它最多影响"属地显不显示"。

## 七、v1 边界

- 覆盖 **`video/*` + `bangumi/play/*` + `festival/*`**（与既有播放页入口同一组 matches），
  以及**动态页：`www.bilibili.com/opus/*`、`t.bilibili.com/*`、UP 主空间「动态」Tab `space.bilibili.com/*`**
  （同一套 `bili-comments` 组件；bsk 真机实测 opus 52/52 条、空间动态评论均有 `reply_control.location`，
  如「IP属地：上海／云南」）。
- **开关镜像分两处（域不重叠）**：播放页由 `entrypoints/content.ts` 镜像；动态/空间动态页由新增的
  `entrypoints/comment-ip-flag.content.ts`（ISOLATED，覆盖 opus / t.bilibili / space 三条 matches）镜像 —— 两者写入的是
  **同一个** `documentElement[data-pluma-comment-ip]`，MAIN 观察器只认这一个属性。
- 本功能**不判 URL**：靠 `bili-comments` 元素是否存在来收窄；不在评论页就没有 root，自然无事。
- 只读、只加一段文本；**不带任何开关之外的持久化**。

## 八、被否决的方案

| 方案 | 否决理由 |
| --- | --- |
| 拦评论接口（fetch/XHR）拿 `reply_control.location` + rpid↔DOM 映射 | 复杂度高得多：需拦截、克隆、覆盖分页/楼中楼；而评论 host **没有 rpid 属性**（实测），映射无从建立。组件直读已能拿到同一字段，且天然对应到同一元素 |
| 改响应体注入属地字段 | 属于响应体改写，风险高（要新增 PATCH 路径 + 重跑 DNR），收益与"只读 DOM + 追加文本"完全一样 |
| 把属地放进 `innerHTML`/模板渲染 | 违反项目硬纪律（页内注入只用 `textContent`），且引入注入面 |
| 盲扫页面所有 shadow host 找评论 | 实测全页约 **922 个 shadow host**，盲扫会拖垮滚动性能 —— 必须沿已知组件链定向挂载 |

## 九、可回滚

- 整条功能是**新增的独立链路**：一个新 MAIN 入口 + `src/content/comment-ip/*` +
  一个 storage 键 + 面板一个开关。
- 回滚 = 删这个入口与目录、撤掉 `content.ts` 里那段镜像与监听、移除面板开关。
  **不触碰** `main-world.js`、DNR、任何 PATCH 常量，回滚无连带风险。
- 开关默认关，即便代码在，不打开发挥不了任何可见效果。

## 十、验证

- 纯逻辑与 DOM 注入：`tests/unit/content/comment-ip-core.test.ts`、
  `comment-ip-inject-dom.test.ts`；观察器端到端 `comment-ip-observe.test.ts`（jsdom）。
- 面板开关：`tests/unit/content/panel/comment-ip-toggle.test.ts`。
- 门禁：`check-page-gate.mjs`（新 MANIFEST 入口必须含三条播放页模式）、完整 `verify`。
- 真机（用户后续自验）：登录态下有属地的评论应显示地区；楼中楼同样；无 location 的旧评论不显示；
  开关关掉后立刻消失、打开后立刻恢复；SPA 换视频后新评论区仍生效。
