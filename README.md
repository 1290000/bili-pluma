<p align="center">
  <img src="public/icon/128.png" width="96" alt="Pluma">
</p>

<h1 align="center">Pluma</h1>

<p align="center"><b>画质 · 净化 · 美化 · 线路诊断 —— B站 网页扩展（Chrome / Edge）</b></p>

<p align="center">
  <a href="https://github.com/1290000/bili-pluma/releases"><img src="https://img.shields.io/github/v/release/1290000/bili-pluma?label=Release&logo=github&logoColor=white&color=2f81f7" alt="Release"></a><!-- secrets-ok: 仓库所有者用户名，公开信息，非凭据 -->
  <a href="https://github.com/1290000/bili-pluma/blob/main/LICENSE"><img src="https://img.shields.io/github/license/1290000/bili-pluma?label=license&color=e05d44" alt="License"></a><!-- secrets-ok: 仓库所有者用户名，公开信息，非凭据 -->
</p>

<p align="center">
  <a href="https://t.me/iIi1290000">Telegram 频道</a>　·　<a href="https://t.me/Chat_1290000">Telegram 交流群</a>
</p>

## 功能

| 组 | 能力 |
| --- | --- |
| **画质** | 登录另一个大会员账号，用其权益解锁 4K / HDR / 杜比视界，互动仍记主账号 |
| **推荐流** | 首页推荐流可单独切换为取流账号的 |
| **净化** | 删除广告与推广，隐藏首页大图与 9 类专题推荐，清理直播间水印 |
| **美化** | 全站柔光玻璃重设计（首页 / 搜索 / 视频 / 空间 / 动态 / 历史 / 直播 / 消息中心） |
| **环境光** | 视频环境光跟随画面配色，支持高斯 / 泊松扩散 |
| **评论** | 显示评论 IP 属地与树状楼中楼 |
| **线路** | 屏蔽 PCDN 线路，展示加载时间轴 |
| **面板** | 顶栏 Pluma 按钮打开设置面板，含页内角标、诊断与一键更新 |

## 界面

| 首页 | 视频详情页 |
| :--: | :--: |
| <img src="assets/screenshots/home.jpg" width="440" alt="首页美化：悬浮顶栏、壁纸、玻璃卡片与推荐结果条"> | <img src="assets/screenshots/video.jpg" width="440" alt="视频详情页美化：播放器、简介、选集、推荐与评论区"> |
| **个人空间页** | **搜索结果页** |
| <img src="assets/screenshots/space.jpg" width="440" alt="个人空间页美化：英雄卡、导航胶囊与投稿卡片"> | <img src="assets/screenshots/search.jpg" width="440" alt="搜索结果页美化：顶栏搜索、筛选胶囊与结果卡片"> |

## 不做什么

- 不绕过付费墙、不解锁地区限制 —— **取流账号本身要有该内容的观看权**

## 安装

需要 Chrome 120+ 或 Edge。

1. 从 [Releases](https://github.com/1290000/bili-pluma/releases) 下载 `pluma-<版本>.zip`，解压到固定文件夹<!-- secrets-ok: 仓库所有者用户名，公开信息，非凭据 -->
2. `edge://extensions`（Chrome 用 `chrome://extensions`）→ 开启「开发者模式」
3. 点「加载已解压的扩展程序」，选中解压出的文件夹

## 使用

1. 打开任意 B站 页面，点击顶栏右侧 Pluma 按钮（未开启美化时为右上角悬浮胶囊）→ 面板展开即可调整各项设置
2. 想要更高画质：「账号」扫码登录一个大会员账号 —— 若提示需要「在 InPrivate 中允许」，按面板的引导去开一下，再回「画质」打开「使用取流账号播放」

**更新**：面板「关于」→ 检查更新 → 立即更新。第一次指定一次扩展目录，之后最多再点一次「允许」，不掉登录态。

## 凭据

AES-GCM 加密存在本地，密钥也在本地，不上传服务器。

`cookies` 权限只在扫码那一刻用一次，不读主账号。会记住主账号昵称（不含 mid 与凭据，7 天过期，退出即清）。

杜比全景声需要环境配合，见 [audio-environment.md](./docs/guides/audio-environment.md)。

## 开发

- 先读 [AGENTS.md](./AGENTS.md)；clone 后跑一次 `git config core.hooksPath .githooks`
- 改完跑 `node scripts/verify.mjs`
- 自己构建：Node 20+ / pnpm，`pnpm install && pnpm build`，加载 `.output/chrome-mv3`

## 致谢

| 来源 | 关系 |
| --- | --- |
| **[Bilibili-Evolved](https://github.com/the1812/Bilibili-Evolved)**（the1812、RieN7，MIT） | 页内清理与首页分类的选择器、判据 |
| **[BewlyCat](https://github.com/keleus/BewlyCat)** | 美化启动防闪烁与性能优化思路（启动镜像、先藏后显、空闲任务） |
| **[bilibili-margin](https://github.com/jiuyang5354/bilibili-margin)** | 首帧前同步换皮与运行时性能收敛思路 |
| **[extension.js《扩展性能手册》](https://extension.js.org/zh-Hans/docs/workflows/performance-playbook)** | content script 性能优化实践参考 |
| **[MIUIX / Xiaomi HyperOS](https://github.com/compose-miuix-ui/miuix)** | 柔光玻璃视觉语言、令牌与组件风格参考 |
| **[DSH / deepseek-harness](https://github.com/deepseek-ai/deepseek-harness)** | 面板底板与浮层的材质、描边、状态色配方 |
| **[Bettbox](https://github.com/appshubcc/Bettbox)** | 加载时间轴的界面形态（结论卡 + 时间轴 + 图例，细节收进二级浮层） |
| **[SuperLyric](https://github.com/HChenX/SuperLyric)** | 加载速览行的信息层级（状态胶囊 + 等宽计数） |
| **[bdFun](https://github.com/QxTeak/bdFun)** | PCDN 换 host 的设计思路与镜像清单 |
| **[BiliPai](https://github.com/jay3-yy/BiliPai)** | 多账号设计；PCDN 规则清单与其同源 |
| **[Bili Dual Account Helper](https://greasyfork.org/scripts/593022)** | 请求级身份代理思路 |

Bilibili-Evolved 与 DSH 有实质复用，其余未用其代码。逐项出处见 [NOTICE.md](./NOTICE.md)。

## 许可证与声明

[GPL-3.0-only](./LICENSE) + [附加条款](./ADDITIONAL-TERMS.md)。可自由使用、修改、分发，衍生作品须同样开源。

本项目为非官方扩展，与哔哩哔哩（bilibili.com）无隶属关系，未获授权或认可。**不破解任何加密，不绕过付费墙** —— 只在你自己账号已有的权益范围内改写播放器读到的判断。勿用于账号共享、出租或售卖。凭据只加密保存在本地。
