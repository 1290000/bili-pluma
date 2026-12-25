import type { JSX } from 'preact';
import { formatColorValue, readCssVar, useThemeMode } from '../lib/theme';
import { Icon } from '@ui-kit/Icon';
import { SectionPage, ShowBlock } from '../ui/ShowBlock';
import { SurfacesMaterialBlock } from './SurfacesMaterial';

const LADDER: readonly { name: string; label: string; note: string }[] = [
  { name: '--mui-color-page', label: 'Page', note: 'Scaffold 页面底：内容区 / 画布 / 侧栏 / 顶栏' },
  {
    name: '--mui-color-surface',
    label: 'Surface',
    note: '卡片 / 浮层面（ShowBlock、Dialog、Popover）',
  },
  {
    name: '--mui-color-surface-elevated',
    label: 'Elevated',
    note: 'Segmented 轨道 / SearchBar / Skeleton 基色',
  },
  { name: '--mui-color-surface-highest', label: 'Highest', note: 'Checkbox off 底 / 嵌套强调面' },
];

const ELEVATION_LEVELS: readonly { level: number; name: string }[] = [
  { level: 0, name: '--mui-elevation-0' },
  { level: 1, name: '--mui-elevation-1' },
  { level: 2, name: '--mui-elevation-2' },
  { level: 3, name: '--mui-elevation-3' },
  { level: 4, name: '--mui-elevation-4' },
];

export function SurfacesSection(): JSX.Element {
  // 订阅主题：阶梯 / 遮罩的数值随当前主题刷新
  useThemeMode();
  const scrimValue = formatColorValue(readCssVar('--mui-color-scrim'));

  return (
    <SectionPage
      id="surfaces"
      eyebrow="Foundations · 表面"
      title="Surfaces"
      lead="层级主要靠明度阶梯表达：page → surface → elevated → highest；阴影只给浮层，暗色下用 1px border-subtle 划界。浅色是温灰页面底 + 纯白卡片，深色是纯黑页面底 + 深灰 surface 卡片。"
    >
      <ShowBlock
        id="surfaces-ladder"
        eyebrow="Surfaces · 阶梯"
        title="page → surface → elevated → highest"
        description="四个层级的真实色值（随主题变化，右侧数值为当前主题计算值）；每个瓦片用 inset 细边保证浅色下可辨。"
        tokens={[
          '--mui-color-page',
          '--mui-color-surface',
          '--mui-color-surface-elevated',
          '--mui-color-surface-highest',
        ]}
      >
        <ul class="surf-ladder">
          {LADDER.map((tier, index) => (
            <li class="surf-tile" key={tier.name}>
              <div class="surf-tile__chip" style={{ background: `var(${tier.name})` }}>
                <span class="surf-tile__index">{index + 1}</span>
                <span class="surf-tile__label">{tier.label}</span>
              </div>
              <code class="surf-tile__token">{tier.name}</code>
              <code class="surf-tile__value">{formatColorValue(readCssVar(tier.name))}</code>
              <span class="surf-tile__note">{tier.note}</span>
            </li>
          ))}
        </ul>
      </ShowBlock>

      <ShowBlock
        id="surfaces-nested"
        eyebrow="Surfaces · 嵌套"
        title="嵌套面板与圆角衔接"
        description="外层 r24（surface）→ 内层 r16（page）→ 内嵌 r12（elevated）→ 小元素 r8；每层圆角向内递减，内边距 20 / 16 / 12。"
        tokens={[
          '--mui-radius-l',
          '--mui-radius-m',
          '--mui-radius-s',
          '--mui-radius-xs',
          '--mui-color-border-subtle',
        ]}
      >
        <div class="surf-nest surf-nest--l">
          <span class="surf-nest__tag">外层 · r24 · --mui-color-surface</span>
          <div class="surf-nest surf-nest--m">
            <span class="surf-nest__tag">内层 · r16 · --mui-color-page</span>
            <div class="surf-nest surf-nest--s">
              <span class="surf-nest__tag">内嵌 · r12 · --mui-color-surface-elevated</span>
              <span class="surf-nest__chip">Chip · r8 · secondary-variant</span>
            </div>
          </div>
        </div>
      </ShowBlock>

      <ShowBlock
        id="surfaces-tonal"
        eyebrow="Surfaces · Tonal"
        title="Tonal 层级"
        description="不靠阴影，靠色面与文字色成对出现：primary-soft、secondary-variant、error-container 三种语义底。"
        tokens={[
          '--mui-color-primary-soft',
          '--mui-color-primary-text',
          '--mui-color-secondary-variant',
          '--mui-color-error-container',
          '--mui-color-error-text',
        ]}
      >
        <div class="surf-tonal">
          <div class="surf-tonal__card surf-tonal__card--info">
            <Icon name="info" size={20} />
            <div class="surf-tonal__body">
              <p class="surf-tonal__title">信息底 · primary-soft</p>
              <p class="surf-tonal__text">
                选中底板 / 信息提示；标题用 primary-text，正文用 on-surface。
              </p>
            </div>
          </div>
          <div class="surf-tonal__card surf-tonal__card--neutral">
            <Icon name="layers" size={20} />
            <div class="surf-tonal__body">
              <p class="surf-tonal__title">中性底 · secondary-variant</p>
              <p class="surf-tonal__text">Tonal 按钮与芯片底；文字用 on-secondary-variant。</p>
            </div>
          </div>
          <div class="surf-tonal__card surf-tonal__card--danger">
            <Icon name="alert" size={20} />
            <div class="surf-tonal__body">
              <p class="surf-tonal__title">错误底 · error-container</p>
              <p class="surf-tonal__text">错误标题用 error-text，正文用 on-error-container。</p>
            </div>
          </div>
        </div>
      </ShowBlock>

      <SurfacesMaterialBlock />

      <ShowBlock
        id="surfaces-scrim"
        eyebrow="Surfaces · 遮罩"
        title="Scrim 遮罩"
        description="Dialog / BottomSheet 的遮罩层：浅色 30% 黑、深色 60% 黑；数值随主题切换刷新。"
        tokens={['--mui-color-scrim', '--mui-opacity-scrim']}
      >
        <p class="surf-scrim__cap">
          <code>--mui-color-scrim</code>
          <span>当前主题 · {scrimValue}</span>
        </p>
        <div class="surf-scrim-stage">
          <div class="surf-scrim-stage__content" aria-hidden="true">
            <span class="surf-scrim-stage__title" />
            <span class="surf-scrim-stage__line" />
            <span class="surf-scrim-stage__line surf-scrim-stage__line--short" />
            <span class="surf-scrim-stage__btn" />
          </div>
          <div class="surf-scrim-stage__over" aria-hidden="true" />
        </div>
      </ShowBlock>

      <ShowBlock
        id="surfaces-elevation"
        eyebrow="Surfaces · 阴影"
        title="Elevation 0–4 对照"
        description="同一张 surface 卡片在 5 档阴影下的样子（展示底为 surface；暗色下阴影加深，同时依赖 border-subtle 分界）。"
        tokens={[
          '--mui-elevation-0',
          '--mui-elevation-1',
          '--mui-elevation-2',
          '--mui-elevation-3',
          '--mui-elevation-4',
        ]}
      >
        <div class="surf-elev-stage">
          {ELEVATION_LEVELS.map((level) => (
            <div
              class="surf-elev-card"
              style={{ boxShadow: `var(${level.name})` }}
              key={level.name}
            >
              <span class="surf-elev-card__level">Level {level.level}</span>
              <code class="surf-elev-card__token">{level.name}</code>
            </div>
          ))}
        </div>
      </ShowBlock>
    </SectionPage>
  );
}
