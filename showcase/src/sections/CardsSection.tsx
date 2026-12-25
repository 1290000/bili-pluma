import type { JSX } from 'preact';
import { showToast } from '@ui-kit/lib/toast';
import { Icon } from '@ui-kit/Icon';
import { SectionPage, ShowBlock } from '../ui/ShowBlock';

const ROW_ITEMS: readonly {
  id: string;
  icon: 'sliders' | 'message' | 'droplet';
  title: string;
  summary: string;
  meta: string;
}[] = [
  {
    id: 'play',
    icon: 'sliders',
    title: '播放设置',
    summary: '自动选择 1080P 高码率',
    meta: '自动',
  },
  {
    id: 'danmaku',
    icon: 'message',
    title: '弹幕设置',
    summary: '屏蔽等级 8 · 合并重复弹幕',
    meta: '已开',
  },
  { id: 'theme', icon: 'droplet', title: '外观', summary: '跟随系统 · MIUIX 卡片', meta: '跟随' },
];

export function CardsSection(): JSX.Element {
  return (
    <SectionPage
      id="cards"
      eyebrow="Components · 卡片"
      title="Cards & Surfaces"
      lead="7 种卡片（普通 / 信息 / 图片 / 列表 / 嵌套 / 可交互 / 悬浮）验证圆角衔接、明度层级与内部间距：外 16、内 12、内嵌元素 8；阴影只在悬浮与浮层出现，静态卡片只用 1px border-subtle。"
    >
      <ShowBlock
        id="cards-types"
        eyebrow="Cards · 7 种"
        title="七种卡片形态"
        description="静态卡片无阴影（elevation-0 + inset 细边）；信息卡用 primary-soft 做 tonal 底；图片卡的封面是纯色块 + 内联 SVG，不加载任何外部图片。"
        tokens={[
          '--mui-radius-m',
          '--mui-radius-s',
          '--mui-color-surface',
          '--mui-color-border-subtle',
          '--mui-elevation-3',
        ]}
        source="MIUIX 卡片：圆角 16dp、无阴影、靠明度与间距分层；可交互卡片 hover 才抬升"
      >
        <div class="cards-grid">
          <article class="cards-card">
            <p class="cards-card__eyebrow">普通卡片</p>
            <h3 class="cards-card__title">静态信息容器</h3>
            <p class="cards-card__desc">
              surface 底 + r16 + 1px 细边，无阴影。适合承载一段说明或一组只读信息。
            </p>
            <p class="cards-card__meta">elevation-0 · padding 16</p>
          </article>

          <article class="cards-card cards-card--info">
            <div class="cards-card__info-head">
              <Icon name="sparkle" size={20} />
              <h3 class="cards-card__title">信息卡片</h3>
              <span class="cards-card__chip">推荐</span>
            </div>
            <p class="cards-card__desc">
              primary-soft 底 + primary-text 标题；强调面不用阴影，也不会和主按钮抢注意力。
            </p>
            <p class="cards-card__meta">primary-soft · primary-text</p>
          </article>

          <article class="cards-card cards-card--media">
            <div class="cards-card__cover" aria-hidden="true">
              <svg
                viewBox="0 0 240 120"
                width="100%"
                height="100%"
                fill="none"
                stroke="currentColor"
                stroke-width="1.75"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <path d="M30 96l44-40 32 28 26-22 52 34" />
                <circle cx="176" cy="34" r="12" />
              </svg>
            </div>
            <div class="cards-card__body">
              <h3 class="cards-card__title">图片卡片</h3>
              <p class="cards-card__desc">
                封面 16:9 纯色面 + 内联 SVG；正文与元信息在下方，间距 12。
              </p>
              <p class="cards-card__meta">封面 r12 · 内距 16</p>
            </div>
          </article>

          <article class="cards-card cards-card--list">
            <h3 class="cards-card__title">列表卡片</h3>
            <ul class="cards-card__list">
              <li class="cards-card__list-row">
                <span class="cards-card__list-dot" aria-hidden="true" />
                <span class="cards-card__list-label">自动跳过片头片尾</span>
                <span class="cards-card__list-meta">已开启</span>
              </li>
              <li class="cards-card__list-row">
                <span class="cards-card__list-dot" aria-hidden="true" />
                <span class="cards-card__list-label">记住播放倍速</span>
                <span class="cards-card__list-meta">1.25×</span>
              </li>
              <li class="cards-card__list-row">
                <span class="cards-card__list-dot" aria-hidden="true" />
                <span class="cards-card__list-label">后台继续播放</span>
                <span class="cards-card__list-meta">关闭</span>
              </li>
            </ul>
          </article>

          <article class="cards-card">
            <p class="cards-card__eyebrow">嵌套卡片</p>
            <h3 class="cards-card__title">外层 r16 · 内层 r12 · 元素 r8</h3>
            <div class="cards-card__nest">
              <p class="cards-card__nest-title">内层卡片 · page 底</p>
              <p class="cards-card__desc">嵌套只改变底色与圆角，不叠阴影。</p>
              <div class="cards-card__nest-row">
                <span class="cards-card__pill">r8 Chip</span>
                <span class="cards-card__pill">r8 Chip</span>
              </div>
            </div>
          </article>

          <button
            type="button"
            class="cards-card cards-card--interactive"
            data-testid="card-interactive"
            onClick={() => showToast({ message: '打开卡片：直播清晰度增强', kind: 'info' })}
          >
            <p class="cards-card__eyebrow">可交互卡片</p>
            <h3 class="cards-card__title">整卡可点击（button）</h3>
            <p class="cards-card__desc">
              hover 时抬升 1 档阴影并叠加 overlay，active 轻微缩放；点击触发 Toast。
            </p>
            <span class="cards-card__action">
              打开详情
              <Icon name="arrow-right" size={16} />
            </span>
          </button>

          <article class="cards-card cards-card--floating">
            <p class="cards-card__eyebrow">悬浮卡片</p>
            <h3 class="cards-card__title">elevation-3 + border-subtle</h3>
            <p class="cards-card__desc">
              只用于真正漂浮在内容之上的卡片（浮层、抽屉里的摘要卡）；静态卡片不要用阴影。
            </p>
            <p class="cards-card__meta">box-shadow: elevation-3, 0 0 0 1px border-subtle</p>
          </article>
        </div>
      </ShowBlock>

      <ShowBlock
        id="cards-rows"
        eyebrow="Cards · 列表行"
        title="BasicComponent 行（min-height 56）"
        description="设置页 / 列表的通用行：左侧 40×40 图标底（r12）、中间 17/500 标题 + 14 摘要、右侧元信息与 chevron；整行可点击。"
        tokens={[
          '--mui-size-row',
          '--mui-radius-s',
          '--mui-color-surface',
          '--mui-color-text-summary',
        ]}
      >
        <div class="cards-rows">
          {ROW_ITEMS.map((row) => (
            <button
              type="button"
              class="cards-row"
              key={row.id}
              data-testid={`cards-row-${row.id}`}
              onClick={() =>
                showToast({ message: `打开：${row.title}`, kind: 'info', durationMs: 2200 })
              }
            >
              <span class="cards-row__icon">
                <Icon name={row.icon} size={20} />
              </span>
              <span class="cards-row__body">
                <span class="cards-row__title">{row.title}</span>
                <span class="cards-row__summary">{row.summary}</span>
              </span>
              <span class="cards-row__meta">{row.meta}</span>
              <Icon name="chevron-right" size={18} class="cards-row__chevron" />
            </button>
          ))}
        </div>
      </ShowBlock>

      <ShowBlock
        id="cards-radius"
        eyebrow="Cards · 圆角衔接"
        title="嵌套递减：外 16 / 内 12 / 元素 8"
        description="半径随层级向内递减；内边距保持 16 → 12 → 8 的 4 基准节奏，圆角之间不会出现「胖角套瘦角」。"
        tokens={[
          '--mui-radius-m',
          '--mui-radius-s',
          '--mui-radius-xs',
          '--mui-space-4',
          '--mui-space-3',
        ]}
        note="封面内层在 Preview 中另用 calc(var(--pv-card-radius) - 4px)。"
      >
        <div class="cards-radius">
          <div class="cards-radius__l1">
            <span class="cards-radius__tag">外卡 · r16 · padding 16</span>
            <div class="cards-radius__l2">
              <span class="cards-radius__tag">内卡 · r12 · padding 12</span>
              <div class="cards-radius__l3">
                <span class="cards-radius__tag">元素 · r8 · 28 高</span>
              </div>
            </div>
          </div>
          <ul class="cards-radius__notes">
            <li>同一卡片内只允许一条圆角链：16 → 12 → 8，不允许 16 里直接放 16。</li>
            <li>内边距同步递减 16 → 12 → 8，保证 4 基准倍数。</li>
            <li>按钮与输入框同为 r16；小号按钮降为 r12；Chip / Badge 用 r8。</li>
          </ul>
        </div>
      </ShowBlock>
    </SectionPage>
  );
}
