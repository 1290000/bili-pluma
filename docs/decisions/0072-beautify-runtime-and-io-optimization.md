# ADR 0072：美化运行时与启动 IO 二次优化（批量存储读 / 空闲预热 / 观察器收敛）

- 日期：2026-12-26
- 状态：**已采纳**（用户 2026-12-26 00:22：「继续在保证视觉效果尽量不变的情况下，优化流畅度、性能占用与加载速度的表现，你可以去网上查看各种优秀案例或者教程」）
- 相关：[ADR 0071](./0071-beautify-boot-and-performance.md)（启动镜像与首轮性能收敛）、[ADR 0067](./0067-history-video-dynamic-polish-and-clean-option.md)（广告净化）、[ADR 0068](./0068-pluma-entry-timing-space-scroll-and-popover-bounds.md)（面板同帧出现）
- 影响面：`entrypoints/content-home.content.ts`、`entrypoints/content-panel.content.ts`、`src/platform/storage/ui-prefs-store.ts`、`src/content/home-beautify/{settings,controller,topbar-data,boot-mirror}.ts`、`src/content/home-beautify/topbar/index.ts`、`src/content/site-clean/{ads,home-clean}.ts`、对应单测

---

## 一、问题：ADR 0071 之后还剩什么成本

ADR 0071 把首帧闪烁与「每批次全页扫描」解决了，但启动与长时运行仍有几块可量化的浪费：

1. **启动存储 IPC 仍是多次往返**
   - `content-panel` 启动用 `Promise.all` 发 9 个 `read*()`，仍是 9 次 `chrome.storage.local.get`（每个标签页每次加载都跑）；
   - `content-home` 的 `readHomeBeautifyState()` 自己拆成 2 次 get，加上净化偏好与缩放基准共 3–4 次 get；
   - 纯美化页（搜索 / 空间 / 历史 / 消息 / 直播）根本不用净化偏好，旧实现仍无条件 `readRawCleanOptions()`。
2. **面板挂载即预热数据**：`paint()` 末尾 `void loadOnce()` 立刻向 background 发 4 条消息（`panel-data` 的 `fetchPanelReplies` / 加载快照）并取页面状态 —— 即使面板从未被打开、甚至标签页在后台。首屏主线程与 Service Worker 都被无关唤醒。
3. **首页分类标记观察器仍在做全量扫描**：`installCleanObserver` 每个 mutation 批次（微任务）都 `markCategoryCards(doc)` 整页 `querySelectorAll('.floor-single-card')`；而默认配置 `hideCategories` 为空 —— 标记分类对视觉没有任何作用，却随无限滚动持续跑。
4. **广告标记读写交错 + 重复扫描**：
   - `markAdElements()` 对每个候选先 `getComputedStyle` 读判据、命中就立刻 `setAttribute` —— 写属性弄脏样式，下一个候选又触发样式重算（首页几十张视频卡都命中预筛 → O(n²) 级强制样式计算）；
   - 入口先 `applyAdClean()`（内部整页全量标记）再 `installAdObserver()`（安装时又整页全量标记一遍）；
   - observer 把所有 `addedNodes`（含文本节点）塞进待扫队列，同一批次里父节点与其子节点会被重复扫两遍。
5. **顶栏数据补读与 CSS 顺序维护的细碎开销**：
   - `startDataWait` 对 header 每个 mutation 批次都整份 `readTopbarData` + `JSON.stringify` 比较（解析期 header 子树连续变动几十次）；
   - `ensureStyleOrder` 只要 head 有任何子节点插入（meta / title / script）就把我们的 `<style>` 挪到末尾，解析期做几十次无谓 DOM 移动；
   - `readTopbarData` 为 6 个导航 + 7 个入口标签各跑一次 `querySelectorAll`（13 次全文档查询）；
   - `defaultIsVisible` 对 39 个分区逐个 `getComputedStyle`（含明显内联 `display:none` 的隐藏分区）；
   - 顶栏重建时重复跑 `scopeKitTokensForShadow` / `stripCssComments` 正则；`setState` 相同状态也会整棵 Preact 重渲染；
   - `controller.apply()` 在参数未变时仍重写整份页面 CSS。
6. **可参考的公开实践**：extension.js《扩展性能手册》的 content script 检查表（入口保持小巧、非关键工作延后、observer 缩小作用域并合并、避免 `document_start` 重扫描）、Chrome 官方关于 `MutationObserver` 批量与 `scheduler` 的文档、`content-visibility` 指南等，都指向同一组手法：**批量化 IO、空闲预热、增量 / 合并观察、先读后写、减少重复计算**。

## 二、决定

### 1. 启动存储读取批量化

- `ui-prefs-store.ts` 新增：
  - `readRawHomeBeautifyPair()`：一次 `storage.get([enabledKey, settingsKey])` 取回美化状态与设置原始值（`settings.ts` 的 `readHomeBeautifyState()` 改用它）；
  - `readPanelBootPrefs()`：一次 `storage.get([...9 个键])` 取回面板启动期全部偏好，逐字段归一化口径与各单项 `read*()` 完全一致（读失败回落同一组默认值）。
- `content-panel` 启动改为 `Promise.all([readPanelBootPrefs(), ensureStreamingIdentityRead()])`：**1 次存储往返 + 1 次取流身份消息**并行；旧的 7 个单项 `ensure*Read` 函数删除。取流身份仍走 `streaming/status` 消息（background 是唯一真相源，不塞进存储批量读）。
- `content-home` 新增 `readBootStorage(keys)`：按页面类型一次取回本页所需原始值 —— 纯美化页取 `[美化开关, 美化设置, 缩放基准]`（动态页额外并入净化偏好键）；首页 / 视频页取 `[...上述 3 键, 净化偏好键]`；pgc 仍只读净化偏好。缩放计算改为 `resolveBeautifyZoom(stored, ok)`（读失败不写回基准；需要更新基准时异步写、不阻塞状态对齐）。
- 这样每个页面启动的存储 IPC 从 3–4 次（`content-home`）+ 9 次（`content-panel`）降到 **1 次 + 1 次**。

### 2. 面板数据预热推迟到空闲（`content-panel`）

- `paint()` 末尾不再直接 `loadOnce()`，改为 `schedulePrewarm()`：
  - 有 `requestIdleCallback` 时用 `requestIdleCallback(run, { timeout: 2500 })`，否则回退 `setTimeout(run, 1200)`；
  - `run()` 检查 `document.visibilityState === 'hidden'` → 后台标签页不预热（不为隐藏页唤醒 SW）；已请求过（`modelRequested`）或正在取数（`cycler.isInFlight()`）则跳过；
  - 用户提前打开面板时 `onOpen → cycler.open()` 立即取数，同时把 `modelRequested` 置真，空闲回调不再重复发；
  - 面板关闭 / 扩展失效时 `cancelPrewarm()` 取消挂起回调。
- 打开面板后的数据刷新 / 节流 / `not-ready` 重试语义不变（仍由 `open-cycler` 负责）。

### 3. 首页分类标记观察器：按需 + 增量 + 切容器

- `markCategoryCards(doc, roots?)` 支持增量模式：只查 `roots` 内（含根本身）的 `.floor-single-card` 并去重。
- `installCleanObserver` 重写：
  - **默认零标记工作**：`getPrefs().hideCategories.length === 0` 时，初扫与回调都直接返回；用户勾选隐藏分类时由 `content-home` 的 `storage.onChanged` 分支调用 `markCategoryCards(document)` 补标已有卡片；
  - 新增节点只收元素节点，rAF（无则 16ms 定时）合并成一批后增量标记；
  - 容器未出现时暂挂根观察器；容器出现后断开根观察器，只观察 `.container`（`flush` 里 250ms 节流尝试切换）；15s 仍未出现仍走 `onGiveUp`。

### 4. 广告标记：先读后写 + 增量根过滤

- `markAdElements` 两阶段：先遍历候选读 `--pluma-ad-card` 并记录需变更项，再统一 `setAttribute` / `removeAttribute` —— 整批只弄脏一次样式。
- 增量 `roots` 过滤：只留元素节点、跳过扩展自己的 UI（`#pluma-*` 宿主、`.pluma-home-resultbar`）、去掉被其他根包含的重复子节点。
- `installAdObserver` 的 mutation 回调只收集元素节点（不再收文本节点）并跳过自家 UI；新增可选参数 `{ initialScan?: boolean }`（默认 `true` 保持单测/独立调用语义），`content-home` 在 `applyAdClean()` 之后传 `{ initialScan: false }`，去掉重复的整页全量扫描。

### 5. 控制器与顶栏读取收敛

- `controller.apply()`：已挂载且四个视觉参数与当前一致时直接返回（不重写整份 CSS、不重渲染顶栏）。
- `sameTopbarData()` 改逐字段比较（导航 6 / 入口 7 / 头像 / 占位符 / 未读 / 热门 / 三组链接），不再每次 `JSON.stringify`。
- `startDataWait` 的 header mutation 读取改为 120ms 尾随节流（解析期几十次变动合并为少数几次完整读取），首次挂上观察器时仍立即读一次。
- `ensureStyleOrder` 只在新增节点是 `<style>` 或 `<link rel="stylesheet">` 时把美化 `<style>` 挪回 head 末尾，meta / title / script 等插入不再触发 DOM 移动。
- `topbar-data.ts`：`indexAnchorsByText()` 把 13 次标签查询合并为 2 次全文档查询（左右入口各一次，同文字取文档顺序第一个）；`defaultIsVisible` 先看 `hidden` 与内联 `style.display / visibility`，命中即返回，省掉隐藏分区的 `getComputedStyle`。
- `topbar/index.ts`：`scopeKitTokensForShadow` + `stripCssComments` 结果按输入缓存（模块级，仅一份）；`setState` 与当前状态一致时跳过重渲染；`setData` 同引用跳过。

## 三、取舍：考虑过但本轮不采用

| 手法 | 决定 | 理由 |
| --- | --- | --- |
| `content-visibility: auto` + `contain-intrinsic-size` 铺到首页 / 搜索网格卡片 | ❌ | 卡片是网格项：未渲染行的估算高度与真实高度不一致时，行高与滚动条会随渲染进出跳动（用户要求视觉效果尽量不变）；要精确估算需要按列宽动态维护 `contain-intrinsic-size`，收益与风险不匹配 |
| `contain: paint` 铺到卡片 | ❌ | 会裁剪卡片内绝对定位的业务浮层（如「更多」下拉）—— 可能产生视觉回归 |
| 页面 CSS 改 `document.adoptedStyleSheets` 以彻底去掉样式顺序观察器 | ❌ | 需改注入 / 撤销 / 单测契约与兼容面；当前样式顺序观察器已缩到只在真正新样式表到达时挪动，收益有限 |
| 按路由拆 content-home 包（动态 `import`） | ❌（同 ADR 0071） | 模块求值仅 1–4ms，拆包需改 WXT 产物与 web_accessible_resources，收益不匹配 |
| 面板 DOM 整体延后到空闲构建 | ❌（本轮不做） | 胶囊是关闭美化 / 无顶栏页面的唯一入口，延后会出现可见延迟；本轮先拿掉「挂载即发 4 条 background 消息」的大头 |
| 拦截原版脚本（`muteNative` 式） | ❌（同 ADR 0071） | 我们的页面美化依赖 B站 原站脚本提供数据与交互，只做样式覆盖与代理读取 |

## 四、验证

- 单测：新增 `home-clean.test.ts`（6 测：增量标记 / 默认零标记 / 容器切换 / stop）、`panel-boot-prefs.test.ts`（3 测：单次 get 9 键 / 默认值 / 读失败兜底）、`settings.test.ts` +1（成对读取单次 get）、`controller.test.ts` +1（相同设置不重写 style）、`ad-clean-visibility.test.ts` +3（先读后写 / 跳过自家 UI 与重复根 / `initialScan:false`）、`entry-wiring.test.ts` 更新为批量读 + 空闲预热断言。
- 真机（bsk，Edge，窗口尺寸未改动）：首页 / 视频 / 搜索 / 空间 / 动态 / 消息 / 历史 / 直播 8 页 `data-pluma-home-beautify='on'`、顶栏 / 面板宿主 / 结果条按页就位；顶栏 Pluma 按钮经 `pluma:panel-toggle` 开合面板正常；首页截图正常（真实头像 / 结果条计数 / 卡片网格）；首页批量插入 40 张卡片主线程 `insertMs` 2.2ms、无 long task；控制台无 Pluma 错误。
- `node scripts/verify.mjs` 21/21 全绿（118.8s）。

## 五、限制与后续

- 性能数字为本机单次采样，不是受控基准；不同机器与登录态会有波动。
- 深色主题未在真机复测（逻辑与浅色共用同一套注入路径）。
- 面板 DOM / CSS 仍随 `document_start` 同步构建；若后续实测其构建耗时明显，可再评估「轻量胶囊先行 + 面板体空闲 / 首次点击构建」。
