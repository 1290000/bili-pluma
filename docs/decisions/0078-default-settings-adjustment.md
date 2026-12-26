# ADR 0078：扩展默认设置调整（2026-12-26）

- 日期：2026-12-26
- 状态：**已采纳**（用户 2026-12-26 逐项指定默认设置，随后补充「屏蔽 PCDN 线路默认开」）
- 相关：[ADR 0031](./0031-page-level-visual-cleanup-boundary.md)（净化）、[ADR 0038](./0038-filter-pcdn-candidates.md)（PCDN 过滤）、[ADR 0049](./0049-comment-ip-location-from-component.md)（评论 IP 属地）、[ADR 0050](./0050-threaded-comment-tree.md)（树状楼中楼）、[ADR 0052](./0052-home-beautify-integration.md)（美化）、[ADR 0077](./0077-home-roll-with-feed-account-and-update-dot.md)（换一换 / 更新提醒）
- 影响面：`src/shared/constants/streaming-identity.ts`、`src/shared/types/{ambilight,home-beautify}.ts`、`src/platform/storage/ui-prefs-store.ts`、`src/content/site-clean/clean-options.ts`、`src/content/home-beautify/{settings,boot-mirror,css}.ts`、`entrypoints/{content,content-home,content-panel,comment-ip-flag}.content.ts`、`src/content/panel/{panel,panel-data,tabs}.ts`、对应单测与文档

---

## 一、默认值总表

| 设置 | 默认值 | 存储键 / 位置 | 语义 |
| --- | --- | --- | --- |
| 屏蔽 PCDN 线路 | **开** | `pluma:pcdn-filter-enabled` | `!== false`（仅显式 `false` 关闭） |
| 使用取流账号播放 | **关** | `pluma:streaming-identity` | 默认 `page`（浏览器账号）；`normalizeStreamingIdentity` 只认精确 `'extension'`，其余回落默认 `page` |
| 删除广告 | **开** | `clean-options.options.adEnabled` | `DEFAULT_CLEAN_OPTIONS` |
| 保留活动横幅 | **关** | `adPreserveEventBanner` | 仍为 `false`（即默认删除活动横幅） |
| 保留动态页推广卡 | **关** | `adPreserveDynamicPromo` | 仍为 `false`（随删除广告一起隐藏） |
| 调试模式 | **关** | `adDebug` | 仍为 `false` |
| 隐藏顶部大图推荐 | **关** | `homeHideSwipe` | 仍为 `false` |
| 首页 9 类专题（直播 / 番剧 / 国创 / 综艺 / 课堂 / 电影 / 电视剧 / 纪录片 / 漫画） | **开（默认隐藏）** | `clean-options.hideCategories` | 默认值 = `OBSERVED_CATEGORIES` 全部 9 项；显式存 `[]` 表示全不隐藏 |
| 美化 | **开** | `pluma:home-beautify-enabled` | `!== false`（仅显式 `false` 关闭） |
| 卡片圆角 | **18px** | `HOME_BEAUTIFY_DEFAULTS.cardRadius` | clamp 0..24 |
| 背景透明度 | **0%** | `HOME_BEAUTIFY_DEFAULTS.bgAlpha` | clamp 0..100；`#app` color-mix 回退值同步为 0 |
| 悬浮效果 | **开** | `hoverFx` | 仍为 `true` |
| 动效 | **开** | `motion` | 仍为 `true` |
| 页内角标 | **关** | `pluma:badge-enabled` | `=== true`（仅显式 `true` 开启） |
| 视频环境光 | **开** | `pluma:ambilight-enabled` | `!== false`（仅显式 `false` 关闭） |
| 扩散算法 | **泊松扩散** | `pluma:ambilight-diffusion` | `AMBILIGHT_DIFFUSION_DEFAULT = 'poisson'`；非法值回落 `poisson` |
| 评论 IP 属地 | **开** | `pluma:comment-ip-enabled` | `!== false` |
| 树状楼中楼 | **开** | `pluma:comment-tree-enabled` | `!== false` |
| 自动检查更新 | **开** | `update-state.autoCheckEnabled` | 原值即 `true`，保持不变 |

## 二、口径与边界

- **只影响未保存过的键**：已显式存过的值（如用户手动关掉美化 / 打开取流账号）保持原样；`!== false` 语义下只有显式布尔 `false` 算关，脏值（字符串 / 数字 / null）按默认开。
- **单一真相源**：
  - 布尔默认值集中在 `ui-prefs-store.ts`（单项 `read*` 与 `readPanelBootPrefs()` 同口径）；
  - 净化选项 / 分类默认值在 `clean-options.ts`（`DEFAULT_CLEAN_OPTIONS` / `DEFAULT_CLEAN_PREFERENCES`）；`writeCleanOptionFlags(options, hideCategories?)` 允许调用方带入当前分类集合，避免新装用户只拨布尔项时把默认 9 类覆盖成空数组；
  - 美化参数在 `shared/types/home-beautify.ts`；环境光算法在 `shared/types/ambilight.ts`；取流身份在 `shared/constants/streaming-identity.ts`。
- **联动点同步**：
  - `content-home` / `home-beautify/settings.ts` / `boot-mirror.ts` / `content-panel` 缓存 / `panel.ts` 本地镜像全部按新默认开语义（`!== false`）判断；
  - `content.ts` 与 `comment-ip-flag.content.ts` 的 `storage.onChanged` 镜像、`content-panel` 的 onChanged 缓存更新、`panel-data.ts` 的 `streamingIdentity ?? DEFAULT_STREAMING_IDENTITY` 同步改为默认值口径；
  - 评论显示属性初始仍先置 `'0'` 再异步读真实值（读取前保守，读到默认开 / 用户选择后立即切换）。
- 不新增存储键 / 消息类型 / 权限；不改任何功能逻辑，仅改默认值及其语义判断。

## 三、验证

- 全量单测 `npx vitest run`：**241 个测试文件全绿**（更新了 streaming-identity、ambilight、home-beautify normalize/settings/store/boot-mirror/css、panel-boot-prefs、panel-beautify-tab、panel-data、home-clean、guest-fact-counts、collect-injected-view 等默认值断言）。
- `node scripts/verify.mjs`：21/21 全绿。
- 文档：`docs/02-ui-spec.md` §5.2 增加默认设置总表并同步各 Tab 描述、`docs/README.md` 220 行、`CHANGELOG.md` 未发布节。
