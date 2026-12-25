import type { JSX } from 'preact';
import type { IconName } from '@ui-kit/Icon';
import { Icon } from '@ui-kit/Icon';
import { SectionPage, ShowBlock } from '../ui/ShowBlock';

interface SkeletonItem {
  no: string;
  title: string;
  body: string;
}

const SKELETON_ITEMS: readonly SkeletonItem[] = [
  {
    no: '01',
    title: '令牌唯一源',
    body: '颜色 / 圆角 / 间距 / 阴影 / 排版 / 动效 / 层级全部收在 tokens.css，组件只写 var(--mui-*)。',
  },
  {
    no: '02',
    title: '页面底 → 表面 → 提升 → 最高',
    body: '用明度阶梯表达层级（page → surface → elevated → highest）；阴影只给浮层，暗色靠 1px border-subtle 分界。',
  },
  {
    no: '03',
    title: '圆角刻度',
    body: '8 / 12 / 16 / 24 / 28 / 32 / 999 七档；嵌套递减：外 16、内 12、内嵌元素 8。',
  },
  {
    no: '04',
    title: '状态叠加层',
    body: '可交互控件统一 ::after inset:0 overlay，hover / press / focus 只换 --mui-color-overlay-*。',
  },
  {
    no: '05',
    title: '双主题子树',
    body: 'html[data-theme] 切全局；任意子树加 data-theme 即强制成指定主题（Colors 区并排对照即用此法）。',
  },
  {
    no: '06',
    title: '浮层生命周期',
    body: 'Portal → usePresence 进出动画 → pushModal（锁滚动 + inert）→ useFocusTrap → useDismiss（ESC 栈）。',
  },
  {
    no: '07',
    title: '动效 token 化',
    body: '时长与缓动全部引用 --mui-dur-* / --mui-ease-*；reduced-motion 只归零 token 即全站生效。',
  },
];

const TOKEN_STATS: readonly { value: string; label: string; hint: string }[] = [
  { value: '51', label: '颜色令牌', hint: '12 组语义色 · Light / Dark' },
  { value: '15', label: '排版令牌', hint: 'Display → caption-mono' },
  { value: '17', label: '动效令牌', hint: '6 时长 + 6 缓动 + 5 形变' },
  { value: '30', label: '尺寸令牌', hint: '按钮 / 开关 / 面板 / 浮层' },
  { value: '7', label: '圆角刻度', hint: '8 → 999 · 含 sheet 28' },
  { value: '9', label: '间距档位', hint: '4 → 40 + group-inset 28' },
];

const QUICK_LINKS: readonly { href: string; title: string; desc: string; icon: IconName }[] = [
  {
    href: '#/tokens',
    title: 'Design Tokens',
    desc: '颜色 / 圆角 / 间距 / 阴影 / 透明度 / 动效的完整数值与真实样例',
    icon: 'sliders',
  },
  {
    href: '#/colors',
    title: 'Colors 并排对照',
    desc: '12 组语义色的 Light / Dark 子树并排、派生标记与对比度说明',
    icon: 'droplet',
  },
  {
    href: '#/preview',
    title: 'Bilibili Preview',
    desc: '首页模拟 + 悬浮控制面板：6 个控件真实改变预览效果',
    icon: 'tv',
  },
];

const REUSE_STEPS: readonly { step: string; title: string; body: string }[] = [
  {
    step: '1',
    title: '带走令牌',
    body: '复制或打包 showcase/src/design/tokens.css；只依赖原生 CSS 变量，无运行时依赖。',
  },
  {
    step: '2',
    title: '声明主题',
    body: '在宿主元素设 data-theme="light|dark"；变量全部继承，无需任何 showcase DOM。',
  },
  {
    step: '3',
    title: '复用组件 CSS',
    body: '按需复制 controls.css / overlay.css 的 mx- 块；B 站首页以 content script + Shadow DOM 挂载。',
  },
];

export function OverviewSection(): JSX.Element {
  return (
    <SectionPage
      id="overview"
      eyebrow="Foundations · 起点"
      title="Bili Pluma · MIUIX Showcase"
      lead="以真实的 MIUIX Compose（HyperOS 4）设计语言为参考、为桌面浏览器适配的一套设计系统验证页：先把颜色、圆角、间距、阴影、排版、动效与交互状态定下来，再用于 Bilibili 首页美化。"
    >
      <ShowBlock
        id="overview-skeleton"
        eyebrow="Overview · 可迁移骨架"
        title="7 条可迁移骨架"
        description="从 MIUIX 源码与文档实测中提炼；后续首页美化与扩展内的 P1 面板都按这 7 条落地。"
        tokens={['--mui-color-page', '--mui-color-surface', '--mui-radius-l']}
        source="compose-miuix-ui/miuix（commit 3564634）源码与文档实测 + 桌面网页适配"
      >
        <ul class="ov-skeleton">
          {SKELETON_ITEMS.map((item) => (
            <li class="ov-skeleton__item" key={item.no}>
              <span class="ov-skeleton__no">{item.no}</span>
              <div class="ov-skeleton__body">
                <p class="ov-skeleton__title">{item.title}</p>
                <p class="ov-skeleton__text">{item.body}</p>
              </div>
            </li>
          ))}
        </ul>
      </ShowBlock>

      <ShowBlock
        id="overview-stats"
        eyebrow="Overview · Token"
        title="Token 现状"
        description="数字与 design/tokens.css 的实际定义一致：颜色 51、排版 15、动效 17、尺寸 30、圆角 7、间距 9。"
        tokens={['--mui-color-primary', '--mui-color-surface-elevated', '--mui-text-display']}
      >
        <ul class="ov-stats">
          {TOKEN_STATS.map((stat) => (
            <li class="ov-stats__item" key={stat.label}>
              <span class="ov-stats__value">{stat.value}</span>
              <span class="ov-stats__label">{stat.label}</span>
              <span class="ov-stats__hint">{stat.hint}</span>
            </li>
          ))}
        </ul>
      </ShowBlock>

      <ShowBlock
        id="overview-quick"
        eyebrow="Overview · 导航"
        title="快速入口"
        description="三个最能代表这套系统的区域，直接跳转（hash 路由，浏览器前进后退可用）。"
      >
        <div class="ov-quick">
          {QUICK_LINKS.map((link) => (
            <a class="ov-quick__card" href={link.href} key={link.href}>
              <span class="ov-quick__icon">
                <Icon name={link.icon} size={22} />
              </span>
              <span class="ov-quick__body">
                <span class="ov-quick__title">{link.title}</span>
                <span class="ov-quick__desc">{link.desc}</span>
              </span>
              <Icon name="arrow-right" size={18} class="ov-quick__arrow" />
            </a>
          ))}
        </div>
      </ShowBlock>

      <ShowBlock
        id="overview-reuse"
        eyebrow="Overview · 落地"
        title="来源快照与复用三步"
        description="来源为离线快照（纯文本，不联网）；复用不依赖 showcase 运行时。"
      >
        <div class="ov-reuse">
          <div class="ov-reuse__col">
            <p class="ov-reuse__kicker">来源快照</p>
            <p class="ov-reuse__text">
              调研对象：compose-miuix-ui/miuix（仓库文本 compose-miuix-ui/miuix，commit
              3564634）的真实源码、文档与示例运行效果；文档文本
              compose-miuix-ui.github.io/miuix（zh_CN）。参考的是 HyperOS 4
              的设计语言，而不是手机截图或宣传图；Compose 的手机交互（整页底部抽屉、底部 Tab
              栏等）在桌面端一律改写为居中 Dialog / 左侧栏 / 舞台内悬浮面板。
            </p>
            <p class="ov-reuse__text">
              工程容器：Bili Pluma（仓库文本{' '}
              {'1290000/bili-pluma' /* secrets-ok: 公开 GitHub 仓库坐标 */}）。Showcase
              与扩展源码完全解耦，不进入扩展产物目录，也不改 manifest / wxt
              配置；只作为后续首页美化的设计基准。
            </p>
          </div>
          <ol class="ov-reuse__col ov-reuse__steps">
            {REUSE_STEPS.map((step) => (
              <li class="ov-reuse__step" key={step.step}>
                <span class="ov-reuse__step-no">{step.step}</span>
                <div class="ov-reuse__step-body">
                  <p class="ov-reuse__step-title">{step.title}</p>
                  <p class="ov-reuse__text">{step.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </ShowBlock>
    </SectionPage>
  );
}
