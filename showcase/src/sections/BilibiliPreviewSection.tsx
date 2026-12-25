import type { JSX } from 'preact';
import { BilibiliPreview } from '../preview/BilibiliPreview';
import type { ParamItem } from '../ui/ShowBlock';
import { SectionPage, ShowBlock } from '../ui/ShowBlock';

const CONTROL_PARAMS: readonly ParamItem[] = [
  {
    label: '首页美化 · pv-beautify',
    value:
      'data-pv-beautify=on|off → 卡片 r16→4px、基线配色、字体回退、壁纸 opacity 1→0、无过渡；关闭时悬浮导航回全宽实色基线（同为 sticky、52 高，零跳变），分区触发按钮回基线链接色；换一换 / 入口 / 投稿 / 结果条 / 分区浮层回基线',
  },
  {
    label: '卡片圆角 · pv-radius',
    value: '--pv-card-radius 0–24px → 卡片 / 封面 −4px；面板 clamp(16, r, 24)',
  },
  {
    label: '背景透明度 · pv-bg-alpha',
    value:
      '--pv-bg-alpha 0–1 → 仅 #pv-root 背景 color-mix(page α, transparent) 与壁纸透出；不改变卡片材质，也不影响悬浮导航',
  },
  {
    label: '悬浮效果 · pv-hover',
    value:
      'data-pv-hover=on|off → 卡片抬升 translateY(-2px) + elevation-1；导航 / 入口悬停反馈（分区浮层项 hover 不受 data-pv-hover 约束，与既有入口弹层同策略）；关闭时无 hover 反馈（不抬升 / 不变色）',
  },
  {
    label: '动效 · pv-motion',
    value:
      'data-pv-motion=off → 子树 transition-duration 0s、animation none（computed 0s）；换一换旋转 / 浮层淡入同样归零',
  },
  {
    label: '主题 · pv-theme',
    value:
      '与顶栏同一 theme store → html[data-theme]；禁止预览独立主题，基线色同步；诊断 Tab 主题行读真实模式',
  },
  {
    label: '卡片材质 · pv-material',
    value:
      'data-pv-material=solid|tint|glass → solid 不透明 / tint 半透明无模糊 / glass 仅 wide 卡（≤1）真模糊，其余轻透近似；只控卡片，导航材质固定（柔光玻璃）不受影响',
  },
  {
    label: '分区浮层 · preview-category-trigger / pv-category-popup',
    value:
      '「分区」触发按钮（四档必显；wide 7 全显 / compact 3+更多 4 / narrow 2+更多 5 / tiny 1+更多 6：分区为唯一可见站点项，首页在「更多」）→ 锚定 glass Popover（min(440px,100vw−24px)、r24、maxHeight 420 内滚；三组：默认 热门/全部 · 分区 20 项 auto-fill 72 网格 · 快捷入口 6 项 3 列，仅 showQuickLinks 控制且任何档位都显示）· 选中态 aria-pressed+data-active（热门=all+hot / 全部=all+all / 分区 activeChannel 互斥）· 键盘线性循环+Home/End+Tab 关闭+Esc/外点+焦点归还 trigger · 单开 10 槽位 · tier 变化重锚不关',
  },
  {
    label: '首页内容 · 结果条与徽标',
    value:
      '无 Banner/Hub/推广位；结果条 = 计数 + 换一换（seed 轮转 / 6 次回默认 / 筛选或搜索重置；padding-right:112px 避让折叠的 Pluma 胶囊）；首卡 top 128（beautify on）/ 116（off）；关注标记（cleanFollow 隐藏）；画质徽章（qualityDemo → wide 卡 1080P+）；净化 cleanDuration 隐藏 .pv-cover__duration 时长角标',
  },
  {
    label: '统一 Pluma 面板 · 5 Tab',
    value:
      '唯一 FloatingPanel：title「Pluma」/ 宽 336 / data-panel-kind=pluma / 胶囊「打开 Pluma 面板」/ panelLabel「Pluma 扩展面板」/ v3 位置与开合不变；Tab 顺序 画质 → 净化 → 显示 → 账号 → 诊断（默认显示；activeTab 提升到 BilibiliPreview：关闭→重开回显示，普通↔沉浸保留当前 Tab）。显示 Tab = 3 组 10 常驻控件（首页外观 6：pv-beautify / pv-radius / pv-bg-alpha / pv-hover / pv-motion / pv-theme + 材质与回退：pv-material / pv-fx-fallback + 快捷入口 pv-show-quicklinks + pv-reset；preview-store 8 字段）；净化 Tab = pv-clean-duration + pv-clean-follow（pluma.showcase.pluma-panel 3 字段：qualityDemo / cleanDuration / cleanFollow）；账号 / 诊断为本地演示（诊断 fx/theme 读真实条件，无网络请求）',
  },
  {
    label: '容器适配 · data-pv-w · @container pv',
    value:
      '按 #pv-root 宽度四档（>= 判定）：≥1116 wide（7 站点全显，无「更多」；含「分区」触发；5 竖向入口 44×44 带 11px 文字 + 创作中心 tonal 106×32 + 投稿胶囊 62×36 + 头像）/ 956–1115 compact（首页 / 分区 / 直播 + 更多 4；5 入口 40×44 仅图标 + 创作中心带字 + 投稿带字）/ 672–955 narrow（首页 / 分区 + 更多 5；≤780 创作中心收为 32×32 图标；投稿 40×44 图标）/ <672 tiny（仅「分区」+ 更多 6（首页在「更多」）；搜索压缩为图标内联展开）；搜索主伸缩（min 200 / max 280；≤780 170–220）；CSS @container 断点 1115 / 955 / 780 / 560 / 464 / 420（≤464 logo 仅图标 + nav 可横滚兜底）',
  },
  {
    label: '右侧入口 · 场景增强',
    value:
      '竖向五入口（大会员 / 消息 / 动态 / 收藏 / 历史：图标 20 上、文字 11px 下；仅图标档 Tooltip + aria-label；消息红点 / 动态未读点 6×6 不压图标）+ 创作中心（R4：Button tonal「上传 + 创作中心」，≤780 图标）+ 投稿（primary 胶囊「上传 + 投稿」，窄档 40×44 图标）+ 头像；DOM / 视觉 / Tab 顺序 [账号更多?] → 大会员 → 消息 → 动态 → 收藏 → 历史 → 创作中心 → 投稿 → 头像（投稿不入单开协调器，打开既有投稿 Dialog；单开协调器 10 槽位（含 category 分区浮层），narrow / tiny 四账号入口收进「账号更多」4 项菜单；锚点 = 账号更多按钮）',
  },
  {
    label: '强制实色 · pv-fx-fallback',
    value:
      'data-pv-fx-fallback=manual → Preview 内玻璃 / 轻透全部回退实色（backdrop-filter: none，含悬浮导航与分区浮层 mx-force-solid；几何零跳变）；另支持 unsupported / reduced-transparency / 性能自动回退；面板在 .pv-stage 内随 DOM 继承 token 重绑（不加 mx-force-solid）',
  },
  {
    label: '重置 · pv-reset',
    value:
      '只重置「显示」域：preview-store 8 字段恢复默认（beautify on / 16px / 100% / hover on / motion on / 材质 solid / 强制实色 off / showQuickLinks on）并弹 Toast「已恢复默认设置」；不动 pluma-panel-store',
  },
  {
    label: '沉浸 · 单实例面板',
    value:
      'PreviewPanel 唯一实例经稳定 portal 容器在普通 / 沉浸 stage 的 .pv-panel-host 间搬移（DOM 不重挂、[data-testid=preview-panel] 恒 1）：open / 拖拽位置 / 当前 Tab 保留；Esc 两段（面板开时第 1 次只收面板，第 2 次退沉浸）；默认 dock top 72 在沉浸关闭钮（底 62）下方，不遮关闭钮；沉浸内分区浮层 elevated z 902（Esc 先关浮层、再退沉浸）',
  },
  {
    label: '场景演示条（stage 下方，不进面板）',
    value:
      'pv-demo-state=ready|loading|empty|error（loading 320ms 自动收敛）· pv-demo-wallpaper=gradient|texture · preview-immersive-open 沉浸查看 · Segmented / Slider 按用户要求维持 R4 原状（本轮未改）',
  },
];

export function BilibiliPreviewSection(): JSX.Element {
  return (
    <SectionPage
      id="preview"
      eyebrow="Application · 应用"
      title="Bilibili Preview"
      lead="用模拟数据验证设计系统落到真实信息密度上：舞台内 sticky 柔光玻璃悬浮导航（三区：左 logo + 7 站点导航（第 2 项「分区」为分区浮层触发，四档必显：wide 7 全显 / compact 3+更多 4 / narrow 2+更多 5 / tiny 仅「分区」+更多 6）、中主伸缩搜索、右五个竖向账号入口 + 创作中心 + 投稿 + 头像；四档 1116 / 956 / 672 收纳，搜索仅极窄档 <672 压缩内联展开）/ 首页内容 = 结果条（计数 + 换一换）→ 三布局视频卡片（无头图 / Hub / 推广位）/ 分区浮层（三组：默认 热门·全部 / 分区 20 项网格 / 快捷入口 6 项；选中态 aria-pressed + data-active，键盘 ←→↑↓ / Home / End、Tab 关闭、Esc / 外点归还焦点）/ 统一 Pluma 扩展面板（默认收起为右上胶囊「Pluma」、导航下方 72；展开 336 宽柔光玻璃面板，5 Tab：画质 / 净化 / 显示 / 账号 / 诊断，默认显示；显示 Tab 8 字段、净化 2 开关真实联动；沉浸单实例可用）。账号动态与大会员 / 收藏 / 历史 / 创作中心入口、投稿表单、搜索、分区 × 搜索 AND、视频详情、四态状态机与沉浸查看均为场景增强（本地模拟，不连接 B 站）。Segmented / Slider 按用户要求维持 R4 原状。"
    >
      <BilibiliPreview />
      <ShowBlock
        id="preview-controls"
        eyebrow="Preview · 控制映射"
        title="预览控制项 → 生效点映射"
        description="统一 Pluma 面板里的每一项都直接改 DOM 属性（data-pv-*）或 CSS 变量（--pv-*），没有装饰性假开关。材质为 CSS 网页近似：参考 MIUIX main 快照 @797f6c2（release v0.9.5-rc06）的玻璃语汇与 52dp 顶栏高度；上游 GlassTopAppBar 为整宽顶栏（无胶囊），舞台内悬浮胶囊导航是本项目设计决定，不等价 Compose 材质。"
        params={CONTROL_PARAMS}
        tokens={[
          '--pv-nav-clear',
          '--pv-card-radius',
          '--pv-bg-alpha',
          '--pv-wallpaper-alpha',
          '--pv-base-radius',
          '--pv-base-page',
          '--pv-base-link',
          '--mui-mat-solid-bg',
          '--mui-mat-tint-bg',
          '--mui-mat-glass-bg',
        ]}
        source="模拟数据（preview/mock-data.ts），不连 B 站接口；封面 / 壁纸 / 头像全部为内联 SVG 与 CSS 渐变，无外链资源；材质参数参考 MIUIX main 快照 @797f6c2（release v0.9.5-rc06；blur 20 / 24 网页近似，非等价 Compose 材质）"
        note="9 条视频 = 1 wide + 6 grid + 2 compact；v03 长标题 / v07 长 UP 主用于截断验证。20 分区（分区浮层网格；演示数据覆盖 6 个分区，其余空态为诚实空态）、热门 / 全部默认组选择态、分区 × 搜索 AND、快捷入口 6 项（浮层内，本地 Toast）、换一换（6 次回默认）、关注标记、搜索（<672 压缩内联展开）、视频详情、入口弹层（五入口，账号动态保留）、四态状态机、壁纸切换与沉浸查看均为场景增强（本地模拟），不宣称完整 B 站业务；封面母题 8 种、调色板 9 组。导航按容器宽度四档收纳（data-pv-w：1116 / 956 / 672；CSS @container 1115 / 955 / 780 / 560 / 464 / 420）：wide 7 / compact 3+更多 4 / narrow 2+更多 5 / tiny 仅「分区」+更多 6（小屏从「更多」进首页）；Pluma 胶囊默认 dock 在舞台右上、导航下方 72（结果条 padding-right 112 避让，不与换一换相交）。"
      >
        <p class="pv-mapping-note">
          面板位置与开合持久化在 pluma.showcase.float.preview-panel.v3（旧 v2 / v1
          不读不删）；显示域设置持久化在 pluma.showcase.preview（8 字段），画质 / 净化持久化在
          pluma.showcase.pluma-panel（3 字段：qualityDemo / cleanDuration / cleanFollow）；写入
          localStorage 失败时静默降级为内存态。会话态（搜索 / 频道 / 默认组选择态 homeDefault /
          换一换种子 / 导航 / 稍后再看 / 收藏 / 历史 / 大会员成长值与签到 / 投稿草稿 / 演示状态 /
          壁纸 / 详情 / 沉浸 / 动态未读 / 面板当前 Tab）不持久化，刷新即清。展开面板宽 336、上限
          600（stageH − dockTop 72 − 8；内部 .pv-pluma__panes 唯一滚动）；重置位置回新 dock（x =
          stageW − 16，y = 72）。导航滚动容器为 #pv-content（sticky
          只相对它吸附，不固定到窗口）。分区浮层为玻璃 Popover（maxHeight 420 内滚、跨档 resize
          重锚不关、沉浸 elevated 902）；Segmented / Slider 按用户 2026-12-22 裁决维持 Round 4
          原状。
        </p>
      </ShowBlock>
    </SectionPage>
  );
}
