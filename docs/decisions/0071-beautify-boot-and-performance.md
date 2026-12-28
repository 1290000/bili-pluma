# ADR 0071：美化启动性能与防闪烁（同步镜像提前注入 + 运行时开销收敛）

- 日期：2026-12-26
- 状态：**已采纳**（用户 2026-12-25 夜：「优化开启美化之后各页面的流畅度以及加载速度并降低性能占用…以及切换到 B 站的各页面时总是会先闪一下未美化前的 B 站样式…深入挖掘 BewlyCat 与 bilibili-margin」）；**2026-12-26 修订**：取消缩放基准镜像与顶栏反向补偿，顶栏跟随页面缩放
- 相关：[ADR 0052](./0052-home-beautify-integration.md)（首页美化）、[ADR 0058](./0058-search-page-beautify.md) / [0060](./0060-space-page-beautify.md) / [0062](./0062-dynamic-page-beautify.md) / [0063](./0063-dynamic-detail-page-beautify.md) / [0064](./0064-history-page-beautify.md) / [0065](./0065-live-page-beautify.md) / [0070](./0070-message-center-page-beautify.md)（各页美化）、[ADR 0067](./0067-history-video-dynamic-polish-and-clean-option.md)（广告净化）
- 影响面：`src/content/home-beautify/boot-mirror.ts`（新）、`controller.ts`、`topbar/index.ts`、`topbar-data.ts`、`topbar/useHoverIntent.ts`、`hover-proxy.ts`、`entrypoints/content-home.content.ts`、`src/content/site-clean/ads.ts`、`home-clean.ts`、对应单测

---

## 一、问题与基线实测

开启美化后切换到任意 B站 页面，都会先闪一下未美化的原版样式，再跳到美化样式。用 `documentElement.dataset` 打点（导航开始 → 内容脚本启动 / 状态读到 / 样式注入 / 首帧）测得的基线：

| 页面 | `t0` 脚本启动 | 读到真实状态 | 样式注入 `tInject` | 首帧 `firstPaint` | 闪烁窗口 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 首页 | 587 | 962 | 1306 | 776 | ~530ms |
| 视频页 | 486 | 649 | 1316 | 1172 | ~144ms |
| 搜索页 | 1048 | 1189 | 3254 | 1300 | ~1954ms |
| 空间页 | 316 | 411 | 1762 | 492 | ~1270ms |
| 动态首页 | 346 | 456 | 1208 | 620 | ~588ms |
| 历史页 | 211 | 326 | 748 | 416 | ~332ms |
| 消息中心 | 213 | 354 | 1442 | 468 | ~974ms |
| 直播播放页 | 518 | 634 | 6246 | 776 | ~5470ms |

（单位 ms，同一台机器同一浏览器、浅色主题、单次采样，仅用于前后对比。）

根因有两条：

1. **注入被串行存储读取与 DCL / 锚点等待拖到首帧之后**：`content-home` 在 `document_start` 先 `await readRawCleanOptions()`，再 `await readBeautifyZoom()`（get + 可能的 set），再 `await readHomeBeautifyState()`（两次 get）—— 实测 3 次串行 IPC 约 110–375ms；随后控制器在 `readyState === 'loading'` 时只挂 `DOMContentLoaded` 监听，CSR 页还要等锚点（空间 / 动态 / 历史 / 消息 / 直播的页面根出现，直播页甚至 6.2s）。
2. **运行时开销**：广告观察器对**每个** mutation 批次整页 `querySelectorAll('body ' + 预筛 33 选择器)` 并对每个候选读 `getComputedStyle`；控制器锚点 / 容器 / 头像观察器在解析期每个 mutation 都跑查询，头像补读更是每次 mutation 整份重读顶栏数据；头像浮层打开期间固定 120ms 轮询 6 秒。

## 二、参考项目深挖结论

### BewlyCat（`keleus/BewlyCat`，v1.8.10）

- **独立小入口 `pageLoading.js` 先于主包执行**（manifest `js` 数组首位，`document_start`）：首页先 `html > body { opacity: 0; pointer-events: none }`，全站先 `visibility: hidden` 原 `.bili-header` / `#biliMainHeader` 等；`MutationObserver` 在 `documentElement` 出现时挂 `<style>`，8s 超时自动恢复原版；主入口挂载成功或设置读完后 `revealHomepage()` / `dispose()`。**先藏后显**保证不闪原版。
- **Shadow DOM 样式分块注册表**（`mountShadowStyles`）：base → 图标分块 → UnoCSS 原子类 → 组件分块 → 自定义 CSS 锚点，保持级联顺序；图标与组件样式按 chunk 懒加载。
- **`runWhenIdle`**（`requestIdleCallback` 封装）做空闲任务；`writePageBootSnapshot` 把启动期需要的少量设置写进 `localStorage` 供页面脚本同步读；`cleanupBilibiliScripts` 清 `__INITIAL_STATE__` / `__playinfo__` 降内存。
- **`document_idle` 与 `document_start` 的取舍**：主包虽在 `document_start`，但大量功能（播放器 / 评论 / 收藏整理）按路由或交互懒加载。

### bilibili-margin（`jiuyang5354/bilibili-margin`，v0.70.60）

- **`localStorage` 设置镜像 + `document_start` 同步换皮**：`margin:skin:<page>` 存上次主题 / 开关，入口脚本不等 `chrome.storage` 就把换皮 CSS 挂上（`skinStyle()`），读到真实设置后再对齐（关掉则 `unskin()`）。实测效果：播放页换皮 CSS 在首帧前就位。
- **接管页 `hideOriginal()`**：`document_start` 同步注入 `HIDE_CSS`（`body > :not(...) { display:none }` + 同色底），同时 `muteNative()` 用 `MutationObserver` 在脚本执行前把原版 `<script>` 改 type 并移除、移除 `modulepreload` 与 iframe —— 把被藏起来的原版页面整套脚本（7000+ 节点、轮询、埋点）直接掐掉，文档记载首屏脚本耗时 2.02s → 0.32s、JS 堆 48.5MB → 3.6MB、节点 15287 → 2703。
- **按路由拆分代码**（`content.js` 447KB → 34KB，页面模块 `pages/*.js` 动态 `import(chrome.runtime.getURL(...))`）：入口只留路由判断 / 设置 / 字体 / 拦截 / 播放页换皮 CSS；其余按需加载。代价是接管页内容比整包直出晚约 100ms（2 核沙箱实测）。
- **共享周期任务调度器 `sched.ts`**：全页面只有一个 `setTimeout`，页面隐藏暂停、切回只补一次、到期相近合并；把 6 处 `setInterval` 全部收编。
- **高刷与交互性能（其仓库的 `performance-2026-11-07.md`）**：动画按实际经过时间归一化、每帧合并指针 / 缓存几何读取、只扫新增子树（评论 500 条后新增嵌套评论：全元素查询 529 → 4）、刻度动画改 `scaleX` 零布局、`motion.ts` 统一 `prefers-reduced-motion` + 用户开关。
- **CSS 侧**：`global.css` 用 `html.margin-ads-hide …` 类名开关 + `:has()` 隐藏容器；`contain: layout paint` / `isolation: isolate` 用于局部区域；圆角 / 主题走 `--margin-*` 变量，不重建样式表。

### 取舍：我们采用什么、不采用什么

| 手法 | 采用 | 说明 |
| --- | --- | --- |
| `localStorage` 启动镜像同步注入 | ✅ | 美化状态镜像；首帧前注入样式与根属性 |
| 解析期不插页面管理的 DOM | ✅ | 参考「先藏后显」的时序意识：顶栏宿主挂 `documentElement`（安全），`resultbar` / 直播入口等插进页面容器的节点等 DCL / 锚点齐全后再插 |
| 保持 `<style>` 在 `<head>` 末尾 | ✅ | 提前注入后 B站 CSS 后到，解析期监听 head 子列表挪回末尾，维持原级联顺序 |
| 观察器只扫新增子树 / 合并 / 缩范围 | ✅ | 广告增量扫描 + rAF；锚点 / 容器 / 数据观察器 microtask 合并、观察范围缩到原 header、静默自动断开 |
| 轮询改事件驱动 | ✅ | 头像浮层统计 120ms×6s 轮询 → 观察隐藏 `.v-popover` 子树 + 少量兜底重读 |
| 设置读取并行化 + 不阻塞无关页 | ✅ | `state` / `clean` 并行；纯美化页不等净化偏好；pgc 页不读美化状态 |
| 全页隐藏 + 拦截原版脚本（`muteNative`） | ❌ | 我们是「保留原站 DOM + CSS 覆盖」而不是接管式重写：B站 脚本仍负责数据与交互，拦掉会丢内容。`resultbar` 被 Vue 水合复用的教训也说明不能破坏原站节点结构 |
| 按路由动态 `import` 拆包 | ❌（本轮不做） | 实测 `content-home` 模块求值仅 1–4ms（首帧瓶颈在存储等待与注入时序，不在包体求值）；拆包需要 WXT 产物 / web_accessible_resources 改造，收益与风险不匹配 |
| 自建 `setInterval` 调度器 | ❌ | 美化侧无周期任务（唯一轮询已改事件驱动）；直播 / 播放器无关本 ADR |

## 三、决定

### 1. 启动镜像 `boot-mirror.ts`（同步路径）

- `pluma:beautify-boot:v1`：`{ enabled, settings }`；每次读到真实状态 / 收到 `storage.onChanged` 时写入当前 origin 的 `localStorage`（内容不变跳过写入）；所有访问 `try/catch`（隐私模式 / 禁用存储 → `null`，回落异步路径）。
- ~~`pluma:beautify-zoom:v1`：`{ base, screenW }` 缩放基准镜像；`computeZoomFromMirror()` 同步算缩放比，`readBeautifyZoom()` 异步算完后回写并 `controller.setZoom()` 对齐顶栏。~~（2026-12-26 取消）
- 镜像只是加速提示，真实状态永远以 `chrome.storage.local` 为准：到达后 `sameHomeBeautifyState` 比较，不同则重放（或 `apply(disabled)` 撤回），并刷新镜像。

### 2. `content-home` 启动重排

- `detectPage` 之后：pgc 页只读净化偏好；其它页先读镜像、**同步** `controller.apply(boot)`（美化开启时在第一个 `await` 之前完成注入）；随后 `statePromise` / `cleanPromise` 并行发起，真实状态到达后对齐。
- 纯美化页（search / space / dynamic / dynamic-detail / history / live / message）不再等净化偏好；动态页的 body 类名改 `applyBodyClassesWhenReady()`（`document_start` 时 body 可能未解析，等 body 出现立即补一次）。
- 首页 / 视频页的美化控制器同样在 `await cleanPromise` 之前先按镜像注入；广告清理仍在同一条启动路径上（`ensureAdStyle` + `applyAdClean` + 观察器），不受影响。

### 3. 控制器提前注入与校验分离（`controller.ts`）

- `apply(enabled)` 未挂载时 `refresh()`：**立即** `inject()` —— 设 `html[data-pluma-home-beautify='on']`、写 `<style>`、挂 Shadow 顶栏（先用 `readTopbarDataSafe()` 的兜底数据渲染，header 未解析时即兜底常量）；不再等 DCL / 锚点。
- **解析期不插页面管理的 DOM**：`ensureResultbar()` 在 `readyState === 'loading'` 时不挂（`resultbar` 若在解析期插到 `.container.is-version8` 前，B站新版首页 Vue 水合会把多出来的 div 当成容器复用，实测整页推荐流卡片塌成 0 宽）；直播入口 `mountLiveEntry` 也等锚点齐全（`.link-navbar` + `.live-room-app`）后再挂，避免被直播页框架水合覆盖。DCL 监听里补 `ensureResultbar()`。
- **样式级联顺序**：`ensureStyleOrder()` 在解析期监听 `head` 子列表（head 未出现时先盯 `documentElement`），把美化 `<style>` 挪到末尾；DCL 再归位一次并断开观察器。
- **锚点校验 `validateAnchors()`**（fail-closed 保留）：锚点齐全 → 收手（直播页补挂入口）；CSR 页缺锚点 → 有界观察器等待 ≤10s（mutation 用 microtask 合并）；SSR 页按 `loading` → DCL → `interactive` → load 兜底；最终缺失 → `warnOnce` + `clearInjected()` 撤回全部注入（零残留）。
- **顶栏数据补读 `startDataWait()`**：取代旧的「观察整个 body attributes+subtree、每次 mutation 整份重读」。新逻辑：120ms 低频轮询直到头像 `src` 出现（上限 6s），header 换节点时重挂观察器（实测视频页 header 晚渲染 / 头像走 `data-src`），观察范围缩到原 header 子树（`childList` + `src/data-src/href` 属性）、重读合并到 microtask、头像就绪后再等 900ms 静默自动断开（总上限 8s）。
- **`defaultIsVisible`** 改为计算样式判定（`display` / `visibility` / `hidden`）：早期隐藏 header 后 `getBoundingClientRect()` 全为 0，旧 rect 判定会把 21 个可见分区全判成隐藏而退回静态兜底；B站 隐藏分区用自身 `display:none`，子元素计算样式不受祖先隐藏影响，仍能正确区分可见 21 / 隐藏 18。
- ~~`TopbarHandle.setZoom(zoom)` + `controller.setZoom(zoom)`：缩放基准异步对齐，不阻塞首帧。~~（2026-12-26 取消）
- 容器 / 锚点观察器统一 microtask 合并（`pending` 标志 + `queueMicrotask`），避免解析期每个 mutation 批次都跑 `querySelector`。

### 4. 运行时开销收敛

- **广告清理增量扫描（`site-clean/ads.ts`）**：`markAdElements(doc, win, roots?)` 支持只扫描传入的新增子树；`installAdObserver` 改为单个 `body ?? documentElement` 观察器收集 `addedNodes`，用 `requestAnimationFrame`（无则 16ms 定时）合并成一批增量标记。不再每批次全页 `querySelectorAll` + 逐候选 `getComputedStyle`；全量扫描仍用于首屏 / 选项变化 / 撤销标记（`inspectAdClean` 不变）。
- **首页净化观察器**：保留 microtask 合并（原实现已合并），沿用容器范围。
- **头像浮层统计（`useHoverIntent` + `hover-proxy.resolveHoverVpop`）**：`MutationObserver` 观察隐藏 `.v-popover` 子树（`childList` + `characterData`，microtask 合并）+ 250/700/1400/2600ms 兜底重读，6s 自动断开；不再固定 120ms 轮询 6 秒。
- **`topbar-data` 默认可见性**：见上，隐藏 header 也能直接读真实分区。

## 四、验证

真机（bsk，Edge，1244×1092 / 1258×1092，浅色，窗口尺寸未改动）同机对比：

| 页面 | `tInject` 基线 → 优化后 | 首帧 `firstPaint` | 是否首帧前注入 |
| --- | ---: | ---: | --- |
| 首页 | 1306 → 463–503 | 612–804 | ✅ |
| 视频页 | 1316 → 474–521 | 768–1000 | ✅ |
| 搜索页 | 3254 → 862–1201 | 1156–1480 | ✅ |
| 空间页 | 1762 → 255–495 | 388–668 | ✅ |
| 动态首页 | 1208 → 198–372 | 356–624 | ✅ |
| 历史页 | 748 → 181 | 440 | ✅ |
| 消息中心 | 1442 → 167–230 | 344–408 | ✅ |
| 直播播放页 | 6246 → 336–460 | 592–768 | ✅ |

- 镜像命中时 `tInject` 与脚本启动 `t0` 相差 0–3ms；首次访问某子域（无镜像）走异步路径，`tInject` 仍在首帧之前（并行读取后立即注入），下一次访问命中同步镜像。
- 真机截图复查：首页（顶栏真实头像 / 分区 / 推荐流 4 列 + resultbar + 轮播卡）、视频页（顶栏头像经 `startDataWait` 补读后由兜底剪影更新为真实头像）、直播页（导航胶囊 + Pluma 入口 + 房间内容完整）、消息中心均正常；控制台无 Pluma 错误。
- 单测：新增 `boot-mirror.test.ts`（9 测）、`controller.test.ts`（提前注入 / 样式顺序 / setZoom / 直播入口延后）、`topbar-data.test.ts`（计算样式可见性）、`ad-clean-visibility.test.ts`（增量扫描 + observer 增量路径）；`controller.test.ts` 更新为新契约（提前注入 + 锚点缺失超时撤回）。
- `node scripts/verify.mjs` 21/21 全绿。

## 五、限制与后续

- 时间数字来自本机单次 / 少量采样，不是受控基准；不同机器、冷启动、网络与登录态会有波动，结论以「注入是否早于首帧」为准。
- 镜像按 origin 存储：在 A 子域打开美化后首次进入 B 子域没有镜像，走异步路径（实测仍在首帧前，因为读取已并行且注入不再等 DCL）；下一次进入即命中同步镜像。
- `content-home` 仍是单包（约 460KB raw / 90KB gzip）；模块求值实测 1–4ms，本轮不做路由拆包。若未来包体继续膨胀，可按 bilibili-margin 的方式把页面 CSS 构建器拆为 `web_accessible_resources` 动态 import。
- 未采用 `muteNative` 类「拦截原版脚本」：我们的页面美化依赖原站脚本提供数据与交互，只做样式覆盖与代理读取。
- 深色主题未在真机复测；逻辑与浅色共用同一套令牌与注入路径。

## 六、2026-12-27 修订：顶栏未读红点长期跟随

- 用户反馈：顶栏「消息 / 动态」入口的未读红点，有些时候浏览完消息后仍不消失。
- 根因：顶栏未读状态来自隐藏的原站 header DOM（`.red-num` / `.num` 角标）；`startDataWait()` 的数据观察器是**有界退出**的（头像就绪后 900ms 收手），且仅在「头像未就绪 / header 缺失」时才启动。之后原站角标变化（看完消息清零、新消息到来、消息中心内 hash 路由切换、新标签看完返回）不会再重读 → 红点残留；正常页面（SSR 头像已就绪）甚至连观察器都不会挂。
- 修复：新增 `src/content/home-beautify/topbar-unread-watch.ts`：
  - 在原 header 上挂长期 MutationObserver（childList / subtree / characterData / attributes: class / style），角标增删 / 文本 / class 变化 120ms 合并后调用 `onRefresh`（controller 里 `refreshTopbarData()`：重读 + `sameTopbarData` 比较 + `setData`）；
  - `visibilitychange`（可见时）/ `focus` / `pageshow` / `popstate` / `hashchange` / `pushstate` / `replacestate` 立即重读一次（覆盖切回标签页、消息中心内路由切换）；
  - 原 header 被整块替换时在下次刷新自动重挂观察器；
  - `inject()` 创建顶栏后无条件安装，`clearInjected()` 时 dispose（abort 监听 + disconnect + clearTimeout）。
- 单测：新增 `topbar-unread-watch.test.ts` 5 例（角标增删 / 合并防抖 / 可见性与路由事件 / header 替换重挂 / dispose 静默）。
- 真机（首页）：注入 `.red-num` 到原 header 消息入口 → 约 120ms 后顶栏消息图标右上角出现红点；移除 → 红点消失；截图确认。

## 七、2026-12-27 深夜修订（二次修复）：顶栏未读改为接口优先 + 观察器可靠挂载

- 用户反馈：未读红点「还是存在这个问题，并没有被真正的修复」。
- 实测定位到的两个根因：
  1. **原站 DOM 角标本身更新滞后 / 不更新**：动态入口未读只在页面加载时拉一次 `x/web-interface/dynamic/entrance`（看完动态回首页原 DOM 红点不会消失，除非悬停面板关闭或刷新）；消息入口靠 iframe localStorage 握手 + 60s 定时器（消息页上 `__IM_V2__` 走推送分支时定时器还会跳过），且 `window.onmessage` 被覆盖时不会刷新。只跟随 DOM 无法做到「看完消息红点消失」。
  2. **观察器挂载盲区**：`installTopbarUnreadWatch` 在 `inject()`（document_start / CSR 页）时 `doc.querySelector(headerSelector)` 多半是 null → 观察器没挂上，之后只能等偶然的页面事件才重挂；另外 `hasUnreadBadge` 只认 `.red-num` / `.num`，B站 的 `.red-point`（纯红点、无文本；动态 `firstTime` 与消息「红点」提醒模式）读不到。
- 修复：
  - 新增 `topbar-unread-source.ts`：并发只读 GET 4 个页面自己用的接口（`x/im/web/msgfeed/unread`、`session_svr/.../single_unread`、`link_setting/.../get`、`x/web-interface/dynamic/entrance`），`credentials: 'include'`，只解析计数；`msg_notify === 3`（不提醒）→ 消息红点 false；未登录 / 请求失败字段为 `null`。
  - 新增 `topbar-unread-poller.ts`：顶栏创建后 1.5s 首次查询；可见期间每 30s 轮询；`visibilitychange`（可见）/ `focus` / `pageshow` / `hashchange` / `popstate` 立即查询；3s 节流、隐藏页不发请求、在途不重发；暴露 `trigger()` 供原站角标变化时立即确认；`dispose` 清理全部定时器与监听并丢弃在途结果。
  - `controller.ts`：`refreshTopbarData()` 用接口结果覆盖 DOM 读取值（字段 `null` 回退 DOM）；`startDataWait` 的 `readNow` 改走同一合并逻辑；`installTopbarUnreadWatch` 的 `onRefresh` 同时 `unreadPoller.trigger()`；`clearInjected` 清理 poller 与 `unreadCounts`。
  - `topbar-unread-watch.ts`：每 500ms 检查 header 身份（一次 `querySelector`），header 出现 / 被替换时挂上观察器并 120ms 后补读一次；`topbar-data.ts` 的 `hasUnreadBadge` 支持 `.red-point`（存在即未读）。
- 单测：新增 `topbar-unread-source.test.ts` 8 例、`topbar-unread-poller.test.ts` 6 例；`topbar-unread-watch.test.ts` 加 2 例（header 晚出现 / 无事件替换自动重挂）；`topbar-data.test.ts` 加 `.red-point` 用例；`controller.test.ts` stub 全局 fetch 防真实网络请求。
- 真机（首页 / 消息中心页）：页面 resource entries 出现扩展发出的 4 个未读接口请求；往原 header 消息入口注入 `.red-num`、动态入口注入 `.red-point` 后，顶栏对应图标**不出现**红点（接口返回 0 覆盖 DOM 旧值）——证明接口成功且优先生效；注入已清理。
- 限制：接口字段若改版 / 风控失败，字段为 `null` 回退 DOM 读取（与上一轮行为一致，不误报）。

## 八、2026-12-28 实测修订：动态未读接口补 offset 参数

- 用户反馈「现在未读不为零了，你实测一下」。
- 实测（14:23 首页）：原站 header 动态入口有 `.red-num` = 5；原站页面加载时请求 `dynamic/entrance?alltype_offset=1286567366301319168&video_offset=0&article_offset=0&web_location=333.1007&...`；而扩展轮询请求的 `dynamic/entrance` **不带 offset 参数**、返回 `count: 0`，把顶栏动态红点覆盖成了无未读。
- 修复：`topbar-unread-source.ts` 新增 `buildDynamicEntranceUrl(doc)`：从 cookie 读 `DedeUserID`（或原 header 头像 `space.bilibili.com/<uid>` 兜底）与 `bp_t_offset_<uid>` / `bp_video_offset_<uid>` / `bp_article_offset_<uid>`（缺省 `0`），拼成与原站一致的 `alltype_offset / video_offset / article_offset` 参数；`fetchUnreadCounts` 改为 `{ doc, fetchImpl }` 入参，poller 默认传 `doc`。
- 后续确认：14:27 复查时所有未读接口（msgfeed / single / dynamic）均返回 0、新开首页原站 header 也无角标，且 cookie `bp_t_offset_<uid>` 已从 `1286567366301319168` 更新到 `1286775947093082112`（只有点击动态入口才会更新）→ 期间用户已读过动态，未读清零；扩展轮询请求本身不消费未读（带/不带 offset、旧/新 cookie 均返回 0，未登录时返回 `code: -101` → 字段 `null` 回退 DOM）。
- 单测：`topbar-unread-source.test.ts` 加 `buildDynamicEntranceUrl` 3 例（cookie offset 拼接 / 无 cookie 全 0 / `fetchUnreadCounts` 传带 offset URL）。
- 真机：重建重载后首页当前无未读（接口 0）→ 顶栏无红点；注入 `.red-num` 后仍被接口 `false` 覆盖（不显示红点），证明扩展 fetch 带登录 cookie 且优先生效；注入已清理。
