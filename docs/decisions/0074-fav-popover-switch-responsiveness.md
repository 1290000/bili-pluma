# ADR 0074：顶部导航收藏浮层切换收藏夹的即时反馈与缓存

- 日期：2026-12-26
- 状态：**已采纳**（用户 2026-12-26 03:02 反馈：收藏浮层里切换各个收藏夹仍不够流畅、不够迅速）
- 相关：[ADR 0069](./0069-fav-popover-cards-and-video-fav-dialog.md)（收藏浮层卡片放大）、[ADR 0073](./0073-video-search-space-polish-and-responsiveness.md)（hover 等待改 MutationObserver / 30ms 复核）
- 影响面：`hover-model.ts`、`hover-proxy.ts`、`topbar/useHoverIntent.ts`、`topbar/HoverPopover.tsx`、`topbar/hover-renderers.tsx`、`topbar-css.ts`、对应单测

---

## 一、问题与实测

收藏浮层的数据来自隐藏原站 `.favorite-entry .v-popover`：点击我们浮层里的文件夹 → 向隐藏原站 tab 派发 `click` → B站 自己发接口并重绘隐藏列表 → 我们等新列表稳定后再 `extractHoverPanel` 提交给 Preact。真机（bsk / Edge）实测一次切换：

- 原站高亮 tab 切换：**~9–13ms**（同步）；
- 原站视频列表替换：冷请求 **~287–332ms**（接口 325ms），已访问过的文件夹再次切回 **~162ms**（B站 自己仍有缓存但 DOM 仍重绘）；
- 旧实现必须等「内容签名变化 + 30ms 稳定复核」后才提交，期间：**点击的文件夹不高亮、没有加载反馈、旧列表原样保留**，用户感觉点击后要卡 300–500ms 才动；
- 点当前已激活的文件夹也会派发 click 并空等 2500ms 超时（内容签名永远不会变）；
- 连续快速点击会并发多个等待，旧结果可能晚到覆盖新选择；
- 每次模型提交都会触发 `HoverPopover` 重新计算锚点（读写布局）、视频区滚动位置沿用上一个文件夹、视频少的文件夹会让浮层高度突然收缩。

## 二、方案

1. **即时反馈（乐观 UI）**
   - 点击收藏夹后立刻把高亮切到目标文件夹（不等原站）；
   - **按收藏夹名缓存视频列表**（模块级 `Map`，LRU 上限 24，`resetHoverCache()` 清空）：命中缓存时立刻展示缓存视频、不显示 loading，后台仍复用原站逻辑刷新；
   - 未命中缓存时保留旧列表但置灰（`opacity .42`、`pointer-events:none`）并显示顶部 2px 不确定进度条（`pt-hp-indeterminate`），`aria-busy="true"`，不先清空闪一下；
   - 新条目淡入 140ms（`pt-hp-item-in`，`motion=off` / `prefers-reduced-motion` 由既有规则归零）。
2. **最新点击生效**
   - `useHoverIntent` 维护 `actionSeq` + `AbortController`；新点击 / 关闭浮层 / 销毁时中止旧等待（`waitForActionSettled` 监听 `abort` 立即收尾），旧结果按序号丢弃，不覆盖新选择。
3. **缓存只在确认切换成功时写入**
   - `triggerHoverAction` 新增 `onSettled(settled)`：超时 / 取消（`false`）不写缓存，避免把旧列表记到新收藏夹名下；
   - 后台刷新结果与当前展示内容（忽略 `loading`）完全一致时跳过重绘，仅清掉过渡态。
4. **缩短等待与提取开销**
   - `actionSettled` 不再每次 DOM 变化都跑整份 `extractHoverPanel`，改用与提取器同源的轻量探针（active class / 卡片数 / 首卡 `data-mod` / 标题签名）；
   - MutationObserver 合并延迟 16ms → 0ms；内容签名变化后的稳定复核 30ms → 16ms（一帧）；空列表稳定判定 400ms → 160ms；
   - 点击当前已激活的 tab 直接返回，不派发 click、不空等。
5. **视觉稳定**
   - 多收藏夹布局视频区 `min-height: 420px`（与 `max-height` 相同），切换不同视频数的文件夹时浮层高度不跳；
   - 切文件夹时右侧视频列表 `scrollTop` 复位到 0；切历史 tab 时浮层滚动复位；
   - `HoverPopover` 锚点只在 `hover.key / hover.trigger` 变化时重算，浮层内换内容不再读写布局；
   - 历史浮层 tab 同步获得「立刻高亮 + 旧条目置灰 loading」反馈（无内容缓存）。

## 三、验证

- 单测：`hover-proxy.test.ts` +3（缓存读写 / 空列表 / LRU 24 / reset；已激活 tab 直返不派发 click；AbortSignal 取消旧等待并回调 `onSettled(false)`）；`hover-popover.test.tsx` +5（未缓存收藏夹即时高亮 + loading + 不闪空 + 滚动复位 + 内容到达去掉 loading；缓存命中即时展示 + 后台刷新更新缓存；连续先慢后快只让最后一次落地；点已激活收藏夹不派发 click；历史 tab 异步切换即时高亮 + loading）；`topbar.test.ts` +1（过渡态 / min-height / 关键帧样式断言）。
- 真机（bsk，Edge，窗口尺寸未改动）：收藏浮层打开正常；点击「歌」→ 激活与内容正确切换；再切「壁纸」→ 正确；点击已激活「壁纸」不空等且状态保持；切回已访问的「歌」内容正确；控制台无 Pluma 错误。
- `node scripts/verify.mjs` 21/21 全绿（108.2s）。

## 四、限制与后续

- 首次 hover 打开浮层仍需等原站首次接口（未改动 `triggerHover` 的就绪判据）；
- 缓存为页面内存态（上限 24，不持久化、不跨刷新），每次点击仍会在后台向原站刷新，内容变化时更新；
- 深色主题未真机复测（沿用同一套令牌）。
