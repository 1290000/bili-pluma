import type { JSX } from 'preact';
import { useState } from 'preact/hooks';
import { Icon } from '@ui-kit/Icon';
import type { IconName } from '@ui-kit/Icon';
import type { SegmentedItem } from '@ui-kit/SegmentedControl';
import { SegmentedControl } from '@ui-kit/SegmentedControl';
import { SectionPage, ShowBlock } from '../ui/ShowBlock';

type TabKey = 'a' | 'b' | 'c';

type NavSegKey = 'recommend' | 'follow' | 'hot';

const NAV_SEG_ITEMS: readonly SegmentedItem<NavSegKey>[] = [
  { value: 'recommend', label: '推荐', icon: 'sparkle' },
  { value: 'follow', label: '关注', icon: 'users' },
  { value: 'hot', label: '热门', icon: 'flag' },
];

const TABS: readonly { key: TabKey; label: string; body: string }[] = [
  { key: 'a', label: '推荐', body: '按综合热度与关注关系混合排序，每 10 分钟刷新一次。' },
  { key: 'b', label: '热门', body: '全站 24 小时播放增速最快的内容，排序对所有人一致。' },
  { key: 'c', label: '最新', body: '按发布时间倒序，适合追更常看的 UP 主。' },
];

const NAV_DEMO_ITEMS: readonly { id: string; icon: IconName; label: string }[] = [
  { id: 'home', icon: 'home', label: '首页' },
  { id: 'tokens', icon: 'sliders', label: 'Design Tokens' },
  { id: 'colors', icon: 'droplet', label: 'Colors' },
  { id: 'motion', icon: 'motion', label: 'Motion' },
];

const CHIPS: readonly string[] = ['全部', '动画', '音乐', '游戏', '知识', '科技', '生活'];

const CATEGORIES: readonly { id: string; label: string; count: string }[] = [
  { id: 'bangumi', label: '番剧', count: '3.2 万' },
  { id: 'guochuang', label: '国创', count: '1.8 万' },
  { id: 'variety', label: '综艺', count: '2.6 万' },
  { id: 'animation', label: '动画', count: '9.4 万' },
  { id: 'kichiku', label: '鬼畜', count: '4.1 万' },
  { id: 'dance', label: '舞蹈', count: '3.7 万' },
  { id: 'ent', label: '娱乐', count: '5.9 万' },
  { id: 'tech', label: '科技', count: '6.3 万' },
  { id: 'food', label: '美食', count: '2.9 万' },
  { id: 'car', label: '汽车', count: '1.5 万' },
  { id: 'sport', label: '运动', count: '2.2 万' },
];

export function NavigationSection(): JSX.Element {
  const [tab, setTab] = useState<TabKey>('a');
  const [navSeg, setNavSeg] = useState<NavSegKey>('recommend');
  const [navItem, setNavItem] = useState('tokens');
  const [chip, setChip] = useState('全部');
  const [category, setCategory] = useState('animation');

  const tabIndex = Math.max(
    0,
    TABS.findIndex((entry) => entry.key === tab),
  );
  const activeTab = TABS[tabIndex] ?? TABS[0];

  const onTabsKeyDown = (event: JSX.TargetedKeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const delta = event.key === 'ArrowLeft' ? -1 : 1;
    const nextIndex = (tabIndex + delta + TABS.length) % TABS.length;
    const next = TABS[nextIndex];
    if (!next) return;
    setTab(next.key);
    const target = event.currentTarget.querySelector<HTMLElement>(
      `[data-testid="tab-${next.key}"]`,
    );
    target?.focus({ preventScroll: true });
  };

  return (
    <SectionPage
      id="navigation"
      eyebrow="Components · 导航"
      title="Navigation"
      lead="Navigation Item、侧栏迷你示例、Tab（42 高 + 200ms linear 指示器位移）、Segmented Navigation、Breadcrumb、Chip 与 Category Selector 七种导航形态，强调「当前位置明确、hover 有反馈、键盘可走」。"
    >
      <ShowBlock
        id="nav-items"
        eyebrow="Navigation · 导航项"
        title="Navigation Item 与侧栏迷你示例"
        description="项高 40、圆角 12、图标 20 + 文字 14/500；选中态是 primary-soft 底 + primary-text + 左侧 3×16 指示条，hover 叠 overlay。"
        tokens={[
          '--mui-size-nav-item',
          '--mui-radius-s',
          '--mui-color-primary-soft',
          '--mui-color-primary-text',
          '--mui-color-overlay-hover',
        ]}
      >
        <div class="nav-demo-row">
          <div class="nav-items-demo">
            <p class="nav-sub">Navigation Item（独立控件）</p>
            <ul class="nav-items-demo__list">
              {NAV_DEMO_ITEMS.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    class="mx-nav-item nav-item-btn"
                    aria-current={navItem === item.id ? 'page' : undefined}
                    data-testid={`nav-demo-${item.id}`}
                    onClick={() => setNavItem(item.id)}
                  >
                    <Icon name={item.icon} size={20} class="mx-nav-item__icon" />
                    <span class="mx-nav-item__label">{item.label}</span>
                  </button>
                </li>
              ))}
            </ul>
            <p class="nav-readout">
              current = <code>{navItem}</code>
            </p>
          </div>

          <div class="nav-mini" aria-label="侧栏迷你示例">
            <div class="nav-mini__brand">
              <span class="nav-mini__mark" aria-hidden="true" />
              <span class="nav-mini__name">Pluma</span>
            </div>
            <p class="nav-mini__group">Foundations</p>
            <ul class="nav-mini__list">
              <li>
                <a class="mx-nav-item" href="#/overview">
                  <Icon name="home" size={20} class="mx-nav-item__icon" />
                  <span class="mx-nav-item__label">Overview</span>
                </a>
              </li>
              <li>
                <a class="mx-nav-item" href="#/tokens" aria-current="page">
                  <Icon name="sliders" size={20} class="mx-nav-item__icon" />
                  <span class="mx-nav-item__label">Design Tokens</span>
                </a>
              </li>
              <li>
                <a class="mx-nav-item" href="#/colors">
                  <Icon name="droplet" size={20} class="mx-nav-item__icon" />
                  <span class="mx-nav-item__label">Colors</span>
                </a>
              </li>
            </ul>
            <p class="nav-sub nav-mini__note">侧栏迷你示例 · 240px 宽（真实侧栏见左侧）</p>
          </div>
        </div>
      </ShowBlock>

      <ShowBlock
        id="nav-tabs"
        eyebrow="Navigation · Tab"
        title="Tab 与滑动指示器"
        description="Tab 高 42、指示器 3px 圆角条 200ms linear 位移；←→ 可切换并移动焦点，role=tab / tablist / tabpanel 关联完整。"
        tokens={[
          '--mui-size-tab',
          '--mui-dur-base',
          '--mui-ease-linear',
          '--mui-color-primary',
          '--mui-color-text-summary',
        ]}
      >
        <div class="nav-tabs-demo">
          <div
            class="nav-tabs"
            role="tablist"
            aria-label="分区排序"
            data-testid="tabs-demo"
            style={{ '--mx-tab-index': tabIndex, '--mx-tab-count': TABS.length }}
            onKeyDown={onTabsKeyDown}
          >
            {TABS.map((entry) => (
              <button
                key={entry.key}
                type="button"
                role="tab"
                id={`nav-tab-${entry.key}`}
                class="nav-tabs__tab"
                aria-selected={tab === entry.key}
                aria-controls={`nav-panel-${entry.key}`}
                tabIndex={tab === entry.key ? 0 : -1}
                data-active={tab === entry.key ? 'true' : undefined}
                data-testid={`tab-${entry.key}`}
                onClick={() => setTab(entry.key)}
              >
                {entry.label}
              </button>
            ))}
            <span class="nav-tabs__indicator" data-testid="tab-indicator" aria-hidden="true" />
          </div>
          <div
            class="nav-tabs__panel"
            role="tabpanel"
            id={`nav-panel-${tab}`}
            aria-labelledby={`nav-tab-${tab}`}
            data-testid="tab-panel"
          >
            <p class="nav-tabs__panel-title">{activeTab?.label}</p>
            <p class="nav-tabs__panel-body">{activeTab?.body}</p>
          </div>
        </div>
      </ShowBlock>

      <ShowBlock
        id="nav-mix"
        eyebrow="Navigation · 其它"
        title="Segmented Navigation / Breadcrumb / Chip / Category Selector"
        description="四种辅助导航：分段导航用于少量互斥视图切换；Breadcrumb 用 chevron 分隔；Chip 与 Category Selector 都是可点选的筛选项，后者横向滚动并带数量。"
        tokens={[
          '--mui-radius-full',
          '--mui-radius-xs',
          '--mui-color-primary-soft',
          '--mui-color-text-summary',
        ]}
      >
        <div class="nav-mix">
          <div class="nav-mix__row">
            <p class="nav-sub">Segmented Navigation</p>
            <div class="nav-seg-row">
              <SegmentedControl
                items={NAV_SEG_ITEMS}
                value={navSeg}
                onChange={setNavSeg}
                ariaLabel="导航模式"
                size="md"
                testId="nav-segmented"
              />
              <p class="nav-readout">
                selected = <code>{navSeg}</code>（
                {NAV_SEG_ITEMS.find((item) => item.value === navSeg)?.label}）
              </p>
            </div>
          </div>

          <div class="nav-mix__row">
            <p class="nav-sub">Breadcrumb</p>
            <nav class="nav-crumb" aria-label="面包屑">
              <a href="#/navigation">首页</a>
              <Icon name="chevron-right" size={14} />
              <a href="#/navigation">分区</a>
              <Icon name="chevron-right" size={14} />
              <a href="#/navigation">动画</a>
              <Icon name="chevron-right" size={14} />
              <span aria-current="page">2026 春季新番导视</span>
            </nav>
          </div>

          <div class="nav-mix__row">
            <p class="nav-sub">Chip（可点选）</p>
            <div class="nav-chips" role="group" aria-label="内容标签">
              {CHIPS.map((item) => (
                <button
                  key={item}
                  type="button"
                  class="nav-chip"
                  aria-pressed={chip === item}
                  data-active={chip === item ? 'true' : undefined}
                  onClick={() => setChip(item)}
                >
                  {item}
                </button>
              ))}
            </div>
          </div>

          <div class="nav-mix__row">
            <p class="nav-sub">Category Selector（横向滚动）</p>
            <div class="nav-cats" role="group" aria-label="分区选择">
              {CATEGORIES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  class="nav-cat"
                  aria-pressed={category === item.id}
                  data-active={category === item.id ? 'true' : undefined}
                  onClick={() => setCategory(item.id)}
                >
                  <span class="nav-cat__label">{item.label}</span>
                  <span class="nav-cat__count">{item.count}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </ShowBlock>
    </SectionPage>
  );
}
