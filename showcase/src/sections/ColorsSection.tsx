import type { JSX } from 'preact';
import { formatColorValue, readCssVar, useThemeMode } from '../lib/theme';
import { SectionPage, ShowBlock } from '../ui/ShowBlock';

interface ColorDef {
  name: string;
  use: string;
  derived?: boolean;
}

interface ColorGroup {
  id: string;
  label: string;
  colors: readonly ColorDef[];
}

/** 51 个颜色令牌按语义分 12 组（与 tokens.css §1.6.1 一一对应）。 */
const COLOR_GROUPS: readonly ColorGroup[] = [
  {
    id: 'primary',
    label: 'Primary',
    colors: [
      {
        name: 'primary',
        use: '主强调填充：Filled 按钮、Switch on、Slider 已选段、FAB、focus ring',
      },
      { name: 'on-primary', use: 'primary 填充上的文字与图标' },
      {
        name: 'primary-text',
        use: '派生：primary 作正文 / 链接 / 选中标签（达 AA）',
        derived: true,
      },
      { name: 'primary-variant', use: '强调变体（按下态 / 次级强调填充）' },
      { name: 'primary-container', use: '强调容器（大块强调面）' },
      { name: 'on-primary-container', use: '容器上文字' },
      { name: 'primary-soft', use: '选中底板 / 信息底（侧栏 active、Tab 选中、Chip 选中）' },
      { name: 'primary-soft-text', use: 'soft 底上的装饰图标（非正文）' },
      { name: 'primary-disabled', use: '禁用 primary 填充' },
      { name: 'on-primary-disabled', use: '禁用 primary 上文字' },
    ],
  },
  {
    id: 'secondary',
    label: 'Secondary',
    colors: [
      { name: 'secondary', use: 'Switch off 轨道 / 次级填充' },
      { name: 'on-secondary', use: 'onSecondary（源码值，仅入 Token 表展示）' },
      { name: 'secondary-variant', use: 'Tonal 按钮底 / 芯片底' },
      { name: 'on-secondary-variant', use: 'Tonal 按钮文字' },
      { name: 'secondary-container', use: '输入框底 / Select 触发器底' },
      { name: 'on-secondary-container', use: '输入占位 / 浮动标签（非正文）' },
    ],
  },
  {
    id: 'surface',
    label: 'Surface / Background',
    colors: [
      { name: 'page', use: '页面底（Scaffold）：内容区、画布、侧栏 / 顶栏' },
      { name: 'background', use: '组件级背景（对照展示）' },
      { name: 'surface', use: '卡片 / 浮层面（ShowBlock 卡、Dialog、Popover、菜单）' },
      { name: 'surface-variant', use: '表面变体（对照展示）' },
      { name: 'surface-elevated', use: '提升层：Segmented 轨道、SearchBar、Skeleton' },
      { name: 'surface-highest', use: '最高层：Checkbox off 底、嵌套强调面' },
    ],
  },
  {
    id: 'text',
    label: 'Text',
    colors: [
      { name: 'on-surface', use: '主文字 / 标题' },
      { name: 'text-secondary', use: '次文字（导航未选中、正文次要）' },
      { name: 'text-summary', use: '摘要 / 说明 / 占位 / 未选中标签' },
      { name: 'text-tertiary', use: '弱化图标 / 装饰（非正文）' },
      { name: 'text-on-variant', use: '表面变体上的辅助字（非正文）' },
      { name: 'text-disabled', use: '禁用文字 / 图标' },
    ],
  },
  {
    id: 'accent',
    label: 'Accent',
    colors: [{ name: 'accent', use: '= primary 别名（PRD 12 组之 Accent）' }],
  },
  {
    id: 'outline',
    label: 'Outline',
    colors: [
      { name: 'outline', use: '描边（Outlined 按钮、卡片边）' },
      { name: 'divider', use: '分割线（hairline，不顶边）' },
      { name: 'border-subtle', use: '派生：叠加在阴影后的 1px 细边（暗色分界）', derived: true },
    ],
  },
  {
    id: 'success',
    label: 'Success',
    colors: [
      { name: 'success', use: '派生：成功（文字 + 填充两用，达 AA）', derived: true },
      { name: 'on-success', use: '派生：成功填充上文字', derived: true },
    ],
  },
  {
    id: 'warning',
    label: 'Warning',
    colors: [
      { name: 'warning', use: '派生：警告（文字 + 填充两用，达 AA）', derived: true },
      { name: 'on-warning', use: '派生：警告填充上文字', derived: true },
    ],
  },
  {
    id: 'error',
    label: 'Error',
    colors: [
      { name: 'error', use: '错误填充 / 图标（Danger 按钮底）' },
      { name: 'on-error', use: '错误填充上文字' },
      { name: 'error-text', use: '派生：错误文字 / helper（达 AA）', derived: true },
      { name: 'error-container', use: '错误底' },
      { name: 'on-error-container', use: '错误底上文字' },
    ],
  },
  {
    id: 'scrim',
    label: 'Scrim',
    colors: [{ name: 'scrim', use: '遮罩（亮 .30 / 暗 .60）' }],
  },
  {
    id: 'overlay',
    label: 'Overlay',
    colors: [
      { name: 'overlay-hover', use: 'hover 状态叠加层' },
      { name: 'overlay-press', use: 'press 状态叠加层' },
      { name: 'overlay-focus', use: 'focus 状态叠加层' },
    ],
  },
  {
    id: 'glass',
    label: 'Glass / Inverse / Track',
    colors: [
      { name: 'glass-bg', use: 'glass 样张面（仅浮层 / P1）' },
      { name: 'glass-border', use: 'glass 内高光边' },
      { name: 'slider-track', use: 'Slider 轨道（来源 sliderBackground）' },
      { name: 'track-off', use: '通用未选轨道 / 进度条底' },
      { name: 'surface-inverse', use: 'Tooltip / 反向对比面底' },
      { name: 'on-surface-inverse', use: '反向面上文字' },
    ],
  },
];

const CONTRAST_ROWS: readonly {
  pair: string;
  light: string;
  dark: string;
  verdict: string;
  warn?: boolean;
}[] = [
  { pair: 'on-surface / page', light: '19.6', dark: '17.5', verdict: '达 AA' },
  { pair: 'on-surface / surface', light: '21.0', dark: '13.8', verdict: '达 AA' },
  { pair: 'text-secondary / surface', light: '12.6', dark: '10.2', verdict: '达 AA' },
  { pair: 'text-summary / surface', light: '5.74', dark: '4.86', verdict: '达 AA' },
  { pair: 'text-summary / page', light: '5.36', dark: '6.66', verdict: '达 AA' },
  { pair: 'primary-text / surface', light: '5.72', dark: '6.76', verdict: '达 AA' },
  {
    pair: 'primary-text / primary-soft',
    light: '5.08',
    dark: '4.98',
    verdict: '达 AA（导航 active）',
  },
  {
    pair: 'error-text / surface',
    light: '5.48',
    dark: '6.0',
    verdict: '达 AA（helper / 错误标题）',
  },
  { pair: 'success / surface', light: '5.01', dark: '8.81', verdict: '达 AA' },
  { pair: 'warning / surface', light: '5.02', dark: '8.38', verdict: '达 AA' },
  {
    pair: 'on-primary / primary（填充保真）',
    light: '3.63',
    dark: '3.78',
    verdict: '未达 AA · 仅填充',
    warn: true,
  },
  {
    pair: 'error 作文字 / surface',
    light: '3.88',
    dark: '3.66',
    verdict: '未达 AA → 用 error-text',
    warn: true,
  },
  {
    pair: 'text-tertiary / text-on-variant 作正文',
    light: '2.85',
    dark: '2.99',
    verdict: '明确仅装饰 / 占位',
    warn: true,
  },
];

const EMPHASIS_RULES: readonly string[] = [
  'primary 只用于「可交互或选中」：Filled 按钮、Switch on、Slider 已选段、Checkbox / Radio 选中、FAB、focus ring；每个展示块 primary 出现 ≤ 3 处。',
  'primary-text 是 primary 的正文派生：链接、选中标签、Nav active 文字用 primary-text（5.72 / 6.76 ≥ 4.5）。',
  'error 只做填充与图标；错误文字 / helper 用 error-text（5.48 / 6.0 ≥ 4.5）。',
  'text-tertiary / text-on-variant 仅装饰与占位，不作正文。',
  '选中底板 primary-soft 上不再叠 primary 填充，文字统一 primary-text。',
  '填充色值保持 MIUIX 源码原值（on-primary / primary = 3.63 / 3.78），保真优先于对填充文字的 AA；正文类文本一律换派生色。',
];

const LAYERS: readonly { name: string; label: string }[] = [
  { name: '--mui-color-overlay-hover', label: 'hover' },
  { name: '--mui-color-overlay-press', label: 'press' },
  { name: '--mui-color-overlay-focus', label: 'focus' },
  { name: '--mui-color-scrim', label: 'scrim' },
];

/** 一行 swatch：名称 + 用途 + Light / Dark 两个主题子树（data-theme）+ readCssVar 读回数值。 */
function SwatchRow({ def }: { def: ColorDef }): JSX.Element {
  const full = `--mui-color-${def.name}`;
  const lightRaw = readCssVar(full, 'light');
  const darkRaw = readCssVar(full, 'dark');
  return (
    <div class="col-row" data-derived={def.derived ? 'true' : undefined}>
      <div class="col-row__meta">
        <code class="col-row__name">
          {full}
          {def.derived ? ' *' : ''}
        </code>
        <span class="col-row__use">{def.use}</span>
      </div>
      <div class="col-row__cell" data-theme="light" title={`light · ${lightRaw}`}>
        <span class="col-row__chip" style={{ background: `var(${full})` }} aria-hidden="true" />
        <span class="col-row__value">{formatColorValue(lightRaw)}</span>
      </div>
      <div class="col-row__cell" data-theme="dark" title={`dark · ${darkRaw}`}>
        <span class="col-row__chip" style={{ background: `var(${full})` }} aria-hidden="true" />
        <span class="col-row__value">{formatColorValue(darkRaw)}</span>
      </div>
    </div>
  );
}

export function ColorsSection(): JSX.Element {
  // 订阅主题：叠层示意读取的是当前主题的实际值
  useThemeMode();

  return (
    <SectionPage
      id="colors"
      eyebrow="Foundations · 颜色"
      title="Colors"
      lead="12 组语义色共 51 个令牌。每一行左右并排 Light / Dark：色块渲染在 data-theme 子树里（真实响应主题规则），数值由 readCssVar 探针从对应主题读回。带 * 的为派生令牌。"
    >
      <ShowBlock
        id="colors-pairs"
        eyebrow="Colors · 并排对照"
        title="12 组语义色 · Light / Dark"
        description="每行：左 = Light（data-theme='light' 子树）· 右 = Dark（data-theme='dark' 子树）。* = 派生（为 AA 对比度或暗色分界增补，非 MIUIX 原值）。"
        tokens={[
          '--mui-color-primary',
          '--mui-color-primary-text',
          '--mui-color-surface',
          '--mui-color-on-surface',
          '--mui-color-border-subtle',
        ]}
        source="tokens.css §1.6.1（51 个 --mui-color-*，与 MIUIX HyperOS 4 源码对照定稿）"
      >
        <p class="col-legend">
          Light 列与 Dark 列都来自同一份 tokens.css
          的子树覆盖；切换页面主题时，完整表格本身不变，但叠层与遮罩示意会跟着变。
        </p>
        <div class="col-groups">
          {COLOR_GROUPS.map((group) => (
            <section class="col-group" key={group.id} aria-label={group.label}>
              <header class="col-group__head">
                <h3 class="col-group__title">{group.label}</h3>
                <span class="col-group__count">{group.colors.length} 项</span>
              </header>
              <div class="col-group__rows">
                {group.colors.map((def) => (
                  <SwatchRow def={def} key={def.name} />
                ))}
              </div>
            </section>
          ))}
        </div>
      </ShowBlock>

      <ShowBlock
        id="colors-contrast"
        eyebrow="Colors · 对比度"
        title="对比度估算（WCAG 2.1）"
        description="手算相对亮度：所有正文 / 标题 / 说明 / 链接 / 错误提示 / 成功警告组合 ≥ 4.5:1；唯二未达 AA 的是 MIUIX 源码的 primary / error 填充与同色文字。"
        tokens={['--mui-color-on-surface', '--mui-color-primary-text', '--mui-color-error-text']}
      >
        <div class="col-table-wrap">
          <table class="col-table">
            <thead>
              <tr>
                <th scope="col">组合</th>
                <th scope="col">Light</th>
                <th scope="col">Dark</th>
                <th scope="col">判定</th>
              </tr>
            </thead>
            <tbody>
              {CONTRAST_ROWS.map((row) => (
                <tr data-warn={row.warn ? 'true' : undefined} key={row.pair}>
                  <td>{row.pair}</td>
                  <td class="col-table__num">{row.light}</td>
                  <td class="col-table__num">{row.dark}</td>
                  <td>{row.verdict}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ShowBlock>

      <ShowBlock
        id="colors-rules"
        eyebrow="Colors · 规则"
        title="强调色规则与叠层示意"
        description="primary 克制使用；状态叠加与遮罩全部走独立令牌，不手写 rgba。"
        tokens={[
          '--mui-color-overlay-hover',
          '--mui-color-overlay-press',
          '--mui-color-overlay-focus',
          '--mui-color-scrim',
          '--mui-color-primary-soft',
        ]}
      >
        <div class="col-rules">
          <ul class="col-rules__list">
            {EMPHASIS_RULES.map((rule) => (
              <li class="col-rules__item" key={rule}>
                {rule}
              </li>
            ))}
          </ul>
          <div class="col-layers">
            {LAYERS.map((layer) => (
              <figure class="col-layer" key={layer.name}>
                <div class="col-layer__stage">
                  <span class="col-layer__base">Surface</span>
                  <span class="col-layer__over" style={{ background: `var(${layer.name})` }} />
                </div>
                <figcaption class="col-layer__cap">
                  <span class="col-layer__label">{layer.label}</span>
                  <code class="col-layer__token">{layer.name}</code>
                  <code class="col-layer__value">{formatColorValue(readCssVar(layer.name))}</code>
                </figcaption>
              </figure>
            ))}
          </div>
        </div>
      </ShowBlock>
    </SectionPage>
  );
}
