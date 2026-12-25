import type { JSX } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { readCssVar } from '../lib/theme';
import { SectionPage, ShowBlock } from '../ui/ShowBlock';

interface SpecimenDef {
  name: string;
  className: string;
  sample: string;
  use: string;
  token: string;
}

const SPECIMENS: readonly SpecimenDef[] = [
  {
    name: 'Display',
    className: 'ty-display',
    sample: 'Bili Pluma 设计系统',
    use: '页面标题 h1',
    token: '--mui-text-display',
  },
  {
    name: 'Heading',
    className: 'ty-h1',
    sample: '让首页像 HyperOS 4 一样克制',
    use: '区块大标题（24/600）',
    token: '--mui-text-h1',
  },
  {
    name: 'Title',
    className: 'ty-h2',
    sample: '卡片组与分区标题',
    use: 'ShowBlock 标题',
    token: '--mui-text-h2',
  },
  {
    name: 'Subtitle',
    className: 'ty-title',
    sample: '行标题 / 列表主行 17/500',
    use: '顶栏 / 卡片行标题',
    token: '--mui-text-title',
  },
  {
    name: 'Body',
    className: 'ty-body',
    sample: '正文 16px：在 1080p 桌面上保证中文阅读的呼吸感，Mix English 与数字 1.6。',
    use: '正文段落',
    token: '--mui-text-body',
  },
  {
    name: 'Label',
    className: 'ty-label',
    sample: 'PLAYBACK · 播放设置',
    use: '组标题（SmallTitle）',
    token: '--mui-text-label',
  },
  {
    name: 'Caption',
    className: 'ty-caption',
    sample: '最后更新于 3 分钟前 · 适配 Pluma 1.6',
    use: '脚注 / helper / 参数标签',
    token: '--mui-text-caption',
  },
];

const WEIGHTS: readonly { value: string; token: string; name: string; sample: string }[] = [
  {
    value: 'regular',
    token: '--mui-weight-regular',
    name: '400 Regular',
    sample: '正文与长说明 400',
  },
  {
    value: 'medium',
    token: '--mui-weight-medium',
    name: '500 Medium',
    sample: '按钮 / 导航项 / 行标题 500',
  },
  {
    value: 'semibold',
    token: '--mui-weight-semibold',
    name: '600 Semibold',
    sample: '页面标题 / 卡片标题 600',
  },
  { value: 'bold', token: '--mui-weight-bold', name: '700 Bold', sample: '组标题 SmallTitle 700' },
];

/** 单个样式标本：左侧元信息 + 实测 computed（字号 / 行高 / 字重）+ 右侧样例。 */
function Specimen({ def }: { def: SpecimenDef }): JSX.Element {
  const sampleRef = useRef<HTMLParagraphElement>(null);
  const [metrics, setMetrics] = useState('读取中');

  useLayoutEffect(() => {
    const el = sampleRef.current;
    if (!el) return;
    const cs = getComputedStyle(el);
    setMetrics(`${cs.fontSize} / ${cs.lineHeight} / ${cs.fontWeight}`);
  }, []);

  return (
    <div class="ty-specimen">
      <div class="ty-specimen__meta">
        <span class="ty-specimen__name">{def.name}</span>
        <code class="ty-specimen__token">{def.token}</code>
        <span class="ty-specimen__metrics">{metrics}</span>
        <span class="ty-specimen__use">{def.use}</span>
      </div>
      <p ref={sampleRef} class={`ty-specimen__sample ${def.className}`}>
        {def.sample}
      </p>
    </div>
  );
}

export function TypographySection(): JSX.Element {
  const sans = readCssVar('--mui-font-sans');
  const mono = readCssVar('--mui-font-mono');

  return (
    <SectionPage
      id="typography"
      eyebrow="Foundations · 排版"
      title="Typography"
      lead="15 个 font 简写令牌（weight size/line-height family），全部走系统字体栈与中文回退，不加载任何外部字体。下方字号 / 行高 / 字重均为浏览器 computed 实测值。"
    >
      <ShowBlock
        id="type-specimens"
        eyebrow="Typography · 标本"
        title="7 组样式标本（实测 computed）"
        description="从 Display 到 Caption 的完整层级；样例中的中文与英文混排共享同一基线。"
        tokens={[
          '--mui-text-display',
          '--mui-text-h1',
          '--mui-text-h2',
          '--mui-text-title',
          '--mui-text-body',
          '--mui-text-label',
          '--mui-text-caption',
        ]}
        source="tokens.css §1.6.7（对应 MIUIX title1–4 / headline1–2 / body1–2 / button / subtitle / footnote1–2）"
      >
        <div class="ty-specimens">
          {SPECIMENS.map((def) => (
            <Specimen def={def} key={def.token} />
          ))}
        </div>
      </ShowBlock>

      <ShowBlock
        id="type-mix"
        eyebrow="Typography · 混排"
        title="中英混排与中文回退"
        description="字体栈优先 system-ui，再按 PingFang SC / HarmonyOS Sans SC / MiSans / Microsoft YaHei / Noto Sans SC 回退。"
        tokens={['--mui-font-sans', '--mui-font-mono', '--mui-text-body-lg', '--mui-text-body-sm']}
      >
        <div class="ty-mix">
          <p class="ty-mix__para">
            Bili Pluma 1.6 在 1280×800 的桌面窗口里，把卡片圆角从 16px 调到 20px、把背景透明度降到
            0，首页就会从「信息流」变成一块轻盈的 HyperOS 4 画布。Typography
            的目标不是炫技，而是让中文正文 （16px / 1.45）与英文标签（14px /
            500）在同一行里互不抢戏。
          </p>
          <p class="ty-mix__para ty-mix__para--sm">
            Mixed sample：Watch later · 稍后再看 · 1,234,567 播放 · 45,678 弹幕 · 03:24 · MIUIX
            Design Tokens v1.0（HyperOS 4）。
          </p>
          <div class="ty-mix__stacks">
            <div class="ty-mix__stack">
              <span class="ty-mix__stack-label">--mui-font-sans</span>
              <code class="ty-mix__stack-value">{sans}</code>
            </div>
            <div class="ty-mix__stack">
              <span class="ty-mix__stack-label">--mui-font-mono</span>
              <code class="ty-mix__stack-value">{mono}</code>
            </div>
          </div>
        </div>
      </ShowBlock>

      <ShowBlock
        id="type-weights"
        eyebrow="Typography · 字重"
        title="字重对比 400 / 500 / 600 / 700"
        description="同一句话在 4 档字重下的对比：正文用 400，控件与行标题用 500，标题用 600，组标题用 700。"
        tokens={[
          '--mui-weight-regular',
          '--mui-weight-medium',
          '--mui-weight-semibold',
          '--mui-weight-bold',
        ]}
      >
        <ul class="ty-weights">
          {WEIGHTS.map((weight) => (
            <li class="ty-weights__row" key={weight.value}>
              <span class="ty-weights__meta">
                <span class="ty-weights__name">{weight.name}</span>
                <code class="ty-weights__token">{weight.token}</code>
              </span>
              <span class={`ty-weights__sample ty-weight--${weight.value}`}>{weight.sample}</span>
            </li>
          ))}
        </ul>
      </ShowBlock>

      <ShowBlock
        id="type-card"
        eyebrow="Typography · 场景"
        title="卡片内用法"
        description="一张真实的信息卡里如何组合 h3 标题、body-sm 摘要、caption 脚注与主文字链接。"
        tokens={[
          '--mui-text-h3',
          '--mui-text-body-sm',
          '--mui-text-caption',
          '--mui-color-primary-text',
        ]}
      >
        <article class="ty-card">
          <div class="ty-card__head">
            <h3 class="ty-card__title">高帧率与画质增强可以共存</h3>
            <span class="ty-card__badge">实验性</span>
          </div>
          <p class="ty-card__desc">
            Pluma 会先让播放器请求原始码流，再在渲染层做一次轻量锐化；代价是首帧多等约
            120ms，换来的是 4K 下更干净的边缘与更少的色带。
          </p>
          <div class="ty-card__foot">
            <span class="ty-card__meta">更新于 3 天前 · 影响 12 个页面</span>
            <a class="ty-card__link" href="#/cards">
              查看卡片规范
            </a>
          </div>
        </article>
      </ShowBlock>
    </SectionPage>
  );
}
