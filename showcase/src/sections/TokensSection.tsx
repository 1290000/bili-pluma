import type { JSX } from 'preact';
import { readCssVar, useThemeMode } from '../lib/theme';
import { SectionPage, ShowBlock } from '../ui/ShowBlock';

const COLOR_SWATCHES: readonly { name: string; label: string }[] = [
  { name: '--mui-color-primary', label: 'Primary' },
  { name: '--mui-color-on-primary', label: 'On Primary' },
  { name: '--mui-color-primary-text', label: 'Primary Text' },
  { name: '--mui-color-primary-soft', label: 'Primary Soft' },
  { name: '--mui-color-secondary', label: 'Secondary' },
  { name: '--mui-color-secondary-variant', label: 'Secondary Variant' },
  { name: '--mui-color-page', label: 'Page' },
  { name: '--mui-color-surface', label: 'Surface' },
  { name: '--mui-color-surface-elevated', label: 'Elevated' },
  { name: '--mui-color-surface-highest', label: 'Highest' },
  { name: '--mui-color-outline', label: 'Outline' },
  { name: '--mui-color-on-surface', label: 'On Surface' },
  { name: '--mui-color-text-summary', label: 'Text Summary' },
  { name: '--mui-color-accent', label: 'Accent' },
  { name: '--mui-color-success', label: 'Success' },
  { name: '--mui-color-warning', label: 'Warning' },
  { name: '--mui-color-error', label: 'Error' },
];

const RADIUS_TOKENS: readonly { name: string; note: string }[] = [
  { name: '--mui-radius-xs', note: 'Chip / Checkbox / 嵌套小元素' },
  { name: '--mui-radius-s', note: '导航项 / Tab / 菜单项 / 小按钮' },
  { name: '--mui-radius-m', note: 'Button / Card / Field / 画布' },
  { name: '--mui-radius-l', note: 'ShowBlock 卡 / 浮层面板 / 舞台' },
  { name: '--mui-radius-xl', note: 'Dialog / Modal / Hero 卡' },
  { name: '--mui-radius-sheet', note: 'BottomSheet 顶部两角' },
  { name: '--mui-radius-full', note: 'Pill / FAB / Switch / 胶囊' },
];

const SPACING_TOKENS: readonly { name: string; use: string }[] = [
  { name: '--mui-space-1', use: '图标与徽标、微间距' },
  { name: '--mui-space-2', use: '图标 ↔ 文字、同组元素' },
  { name: '--mui-space-3', use: '按钮横向内边距、demo 行' },
  { name: '--mui-space-4', use: '默认内边距（行 / 卡片 / 面板）' },
  { name: '--mui-space-5', use: '卡片与卡片、紧凑区块' },
  { name: '--mui-space-6', use: '组间留白、ShowBlock 内边距' },
  { name: '--mui-space-8', use: '页头 ↔ 首块、区块间距' },
  { name: '--mui-space-10', use: '宽屏左右内边距、大区块' },
];

const ELEVATION_TOKENS: readonly { name: string; note: string }[] = [
  { name: '--mui-elevation-0', note: '默认表面（靠明度分层）' },
  { name: '--mui-elevation-1', note: '卡片 hover / Segmented 指示器 / 滑块拇指' },
  { name: '--mui-elevation-2', note: 'Popover / 菜单 / Tooltip' },
  { name: '--mui-elevation-3', note: 'FloatingToolbar / FloatingPanel / Toast / FAB' },
  { name: '--mui-elevation-4', note: 'Dialog / Modal / BottomSheet' },
];

const OPACITY_TOKENS: readonly { name: string; use: string }[] = [
  { name: '--mui-opacity-hover', use: 'hover overlay' },
  { name: '--mui-opacity-press', use: 'press overlay' },
  { name: '--mui-opacity-focus', use: 'focus overlay' },
  { name: '--mui-opacity-disabled', use: '通用禁用不透明度' },
  { name: '--mui-opacity-scrim', use: '遮罩（亮 .30 / 暗 .60）' },
  { name: '--mui-opacity-glass', use: 'glass 面 alpha' },
];

const MOTION_DURATIONS: readonly { name: string; use: string }[] = [
  { name: '--mui-dur-instant', use: 'Tooltip fade / glass fadeIn' },
  { name: '--mui-dur-fast', use: 'hover / press / 菜单开合 / 主题过渡' },
  { name: '--mui-dur-base', use: 'Dialog 退出 / Tab 指示器 / Toast' },
  { name: '--mui-dur-slow', use: 'Dialog 进入 / scrim / 浮动面板展开' },
  { name: '--mui-dur-slower', use: 'BottomSheet 进入' },
  { name: '--mui-dur-skeleton', use: 'Skeleton 呼吸周期' },
];

const MOTION_EASES: readonly { name: string; use: string }[] = [
  { name: '--mui-ease-out', use: '退出 / 收起默认（Decelerate 1.5）' },
  { name: '--mui-ease-in', use: '加速进入（Accelerate 1.5）' },
  { name: '--mui-ease-sine-out', use: '≈ SinOut' },
  { name: '--mui-ease-spring', use: '弱过冲（≤6%）Dialog / 面板 / 回弹' },
  { name: '--mui-ease-sheet', use: 'BottomSheet 进入 / 拖拽结算' },
  { name: '--mui-ease-linear', use: 'Tab 指示器 / Spinner' },
];

const SHAPE_TOKENS: readonly { name: string; use: string }[] = [
  { name: '--mui-press-scale', use: '按钮按压' },
  { name: '--mui-press-scale-sm', use: '小面积按压' },
  { name: '--mui-press-scale-fab', use: 'FAB 按压' },
  { name: '--mui-slider-thumb-scale', use: '滑块拇指 hover / 拖拽' },
  { name: '--mui-card-hover-lift', use: 'Preview 卡片 hover 抬升' },
];

interface Cubic {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function parseCubic(value: string): Cubic | null {
  const match =
    /cubic-bezier\(\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*\)/.exec(
      value,
    );
  if (!match) return null;
  const x1 = Number(match[1]);
  const y1 = Number(match[2]);
  const x2 = Number(match[3]);
  const y2 = Number(match[4]);
  if (![x1, y1, x2, y2].every((n) => Number.isFinite(n))) return null;
  return { x1, y1, x2, y2 };
}

/** 以参数方程采样 cubic-bezier 曲线（含过冲，viewBox 留 4px 边距）。 */
function curvePath(cubic: Cubic | null): string {
  const steps = 16;
  const points: string[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    let x: number;
    let y: number;
    if (cubic) {
      const u = 1 - t;
      x = 3 * u * u * t * cubic.x1 + 3 * u * t * t * cubic.x2 + t * t * t;
      y = 3 * u * u * t * cubic.y1 + 3 * u * t * t * cubic.y2 + t * t * t;
    } else {
      x = t;
      y = t;
    }
    points.push(`${(4 + x * 36).toFixed(1)},${(32 - y * 28).toFixed(1)}`);
  }
  return `M${points.join(' L')}`;
}

function EaseCurve({ value }: { value: string }): JSX.Element {
  return (
    <svg class="tok-ease__curve" viewBox="0 0 44 36" width="44" height="36" aria-hidden="true">
      <rect class="tok-ease__frame" x="4" y="4" width="36" height="28" rx="4" />
      <line class="tok-ease__diag" x1="4" y1="32" x2="40" y2="4" />
      <path class="tok-ease__path" d={curvePath(parseCubic(value))} />
    </svg>
  );
}

/** 时长 → 条形长度（可视化比例：1ms = 0.2px，12..120px）。 */
function durationWidth(value: string): number {
  const ms = Number.parseFloat(value);
  if (!Number.isFinite(ms)) return 12;
  return Math.max(12, Math.min(120, Math.round(ms / 5)));
}

export function TokensSection(): JSX.Element {
  // 订阅主题：切换后重新读取当前主题下的计算值（opacity / elevation 等亮暗不同）
  useThemeMode();

  return (
    <SectionPage
      id="tokens"
      eyebrow="Foundations · 令牌"
      title="Design Tokens"
      lead="所有令牌集中在 design/tokens.css，组件只消费 var(--mui-*)。下面每个样例都直接引用令牌，并展示从浏览器计算样式读回的真实数值——切换主题后数值同步更新。"
    >
      <ShowBlock
        id="tokens-colors"
        eyebrow="Tokens · 颜色"
        title="Colors · 语义色总览"
        description="17 个代表色（完整 51 个与 Light / Dark 并排对照在 Colors 区）。"
        tokens={['--mui-color-primary', '--mui-color-surface', '--mui-color-on-surface']}
      >
        <ul class="tok-colors">
          {COLOR_SWATCHES.map((swatch) => (
            <li class="tok-colors__item" key={swatch.name}>
              <span class="tok-colors__chip" style={{ background: `var(${swatch.name})` }} />
              <span class="tok-colors__label">{swatch.label}</span>
              <code class="tok-colors__name">{swatch.name}</code>
            </li>
          ))}
        </ul>
        <p class="tok-jump">
          完整 12 组语义色、派生标记与对比度说明：
          <a href="#/colors">前往 Colors 区查看并排对照</a>
        </p>
      </ShowBlock>

      <ShowBlock
        id="tokens-radius"
        eyebrow="Tokens · 圆角"
        title="Radius · 7 档刻度"
        description="8 / 12 / 16 / 24 / 28 / 32 / 999；嵌套递减：外 16、内 12、内嵌元素 8。"
        tokens={[
          '--mui-radius-xs',
          '--mui-radius-s',
          '--mui-radius-m',
          '--mui-radius-l',
          '--mui-radius-xl',
          '--mui-radius-sheet',
          '--mui-radius-full',
        ]}
      >
        <ul class="tok-radius">
          {RADIUS_TOKENS.map((token) => (
            <li class="tok-radius__item" key={token.name}>
              <span
                class="tok-radius__box"
                style={{ borderRadius: `var(${token.name})` }}
                aria-hidden="true"
              />
              <code class="tok-radius__name">{token.name}</code>
              <span class="tok-radius__value">{readCssVar(token.name)}</span>
              <span class="tok-radius__note">{token.note}</span>
            </li>
          ))}
        </ul>
      </ShowBlock>

      <ShowBlock
        id="tokens-spacing"
        eyebrow="Tokens · 间距"
        title="Spacing · 4 基准 8 档"
        description="另有 --mui-space-group-inset（28，SmallTitle 左缩进，仅作展示参数）。"
        tokens={[
          '--mui-space-1',
          '--mui-space-2',
          '--mui-space-3',
          '--mui-space-4',
          '--mui-space-5',
          '--mui-space-6',
          '--mui-space-8',
          '--mui-space-10',
        ]}
      >
        <ul class="tok-space">
          {SPACING_TOKENS.map((token) => (
            <li class="tok-space__row" key={token.name}>
              <code class="tok-space__name">{token.name}</code>
              <span class="tok-space__track">
                <span class="tok-space__bar" style={{ width: `var(${token.name})` }} />
              </span>
              <span class="tok-space__value">{readCssVar(token.name)}</span>
              <span class="tok-space__use">{token.use}</span>
            </li>
          ))}
        </ul>
      </ShowBlock>

      <ShowBlock
        id="tokens-elevation"
        eyebrow="Tokens · 阴影"
        title="Elevation · Level 0–4"
        description="阴影只给浮层；暗色加深并叠 1px border-subtle 分界。"
        tokens={[
          '--mui-elevation-0',
          '--mui-elevation-1',
          '--mui-elevation-2',
          '--mui-elevation-3',
          '--mui-elevation-4',
        ]}
      >
        <ul class="tok-elev">
          {ELEVATION_TOKENS.map((token) => (
            <li class="tok-elev__item" key={token.name}>
              <span
                class="tok-elev__card"
                style={{ boxShadow: `var(${token.name})` }}
                aria-hidden="true"
              />
              <code class="tok-elev__name">{token.name}</code>
              <span class="tok-elev__note">{token.note}</span>
              <code class="tok-elev__value">{readCssVar(token.name)}</code>
            </li>
          ))}
        </ul>
      </ShowBlock>

      <ShowBlock
        id="tokens-opacity"
        eyebrow="Tokens · 透明度"
        title="Opacity · 6 级"
        description="亮 / 暗不同：hover .08/.06、press .078/.141、focus .08/.12、scrim .30/.60；切换主题看数值变化。"
        tokens={[
          '--mui-opacity-hover',
          '--mui-opacity-press',
          '--mui-opacity-focus',
          '--mui-opacity-disabled',
          '--mui-opacity-scrim',
          '--mui-opacity-glass',
        ]}
      >
        <ul class="tok-opacity">
          {OPACITY_TOKENS.map((token) => (
            <li class="tok-opacity__item" key={token.name}>
              <span class="tok-opacity__base" aria-hidden="true">
                <span
                  class="tok-opacity__fill"
                  style={{ background: 'var(--mui-color-primary)', opacity: `var(${token.name})` }}
                />
              </span>
              <code class="tok-opacity__name">{token.name}</code>
              <span class="tok-opacity__value">{readCssVar(token.name)}</span>
              <span class="tok-opacity__use">{token.use}</span>
            </li>
          ))}
        </ul>
      </ShowBlock>

      <ShowBlock
        id="tokens-motion"
        eyebrow="Tokens · 动效"
        title="Motion · 12 项 + 5 个形变常量"
        description="时长条形按毫秒等比缩放；缓动以真实 cubic-bezier 采样曲线呈现。"
        tokens={['--mui-dur-fast', '--mui-ease-out', '--mui-ease-spring']}
      >
        <div class="tok-motion">
          <div class="tok-motion__col">
            <p class="tok-motion__heading">时长（6）</p>
            <ul class="tok-motion__list">
              {MOTION_DURATIONS.map((token) => {
                const value = readCssVar(token.name);
                return (
                  <li class="tok-motion__row" key={token.name}>
                    <code class="tok-motion__name">{token.name}</code>
                    <span class="tok-motion__track" aria-hidden="true">
                      <span
                        class="tok-motion__bar"
                        style={{ width: `${durationWidth(value)}px` }}
                      />
                    </span>
                    <span class="tok-motion__value">{value}</span>
                    <span class="tok-motion__use">{token.use}</span>
                  </li>
                );
              })}
            </ul>
          </div>
          <div class="tok-motion__col">
            <p class="tok-motion__heading">缓动（6）</p>
            <ul class="tok-motion__list">
              {MOTION_EASES.map((token) => {
                const value = readCssVar(token.name);
                return (
                  <li class="tok-motion__row tok-motion__row--ease" key={token.name}>
                    <EaseCurve value={value} />
                    <div class="tok-motion__ease-body">
                      <code class="tok-motion__name">{token.name}</code>
                      <span class="tok-motion__use">{token.use}</span>
                      <code class="tok-motion__value">{value}</code>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
        <ul class="tok-motion__shapes">
          {SHAPE_TOKENS.map((token) => (
            <li class="tok-motion__shape" key={token.name}>
              <code>{token.name}</code>
              <span class="tok-motion__shape-val">{readCssVar(token.name)}</span>
              <span class="tok-motion__use">{token.use}</span>
            </li>
          ))}
        </ul>
      </ShowBlock>
    </SectionPage>
  );
}
