import type { JSX } from 'preact';
import { clamp } from './lib/geometry';
import { Button } from './Button';

export interface SpinnerProps {
  size?: 16 | 20 | 30 | undefined;
}

/** 旋转加载指示：30 → 4px 线宽，20/16 → 2px；reduced-motion 下静止（.mx-spin 受媒体查询门控）。 */
export function Spinner({ size = 20 }: SpinnerProps): JSX.Element {
  return (
    <span
      class="mx-spinner mx-spin"
      role="progressbar"
      aria-label="加载中"
      style={{ width: size, height: size, borderWidth: size >= 30 ? 4 : 2 }}
    />
  );
}

export interface CircularProgressProps {
  value: number;
  size?: number | undefined;
}

/** 环形进度：0..1；轨道 track-off + 进度 primary，线宽 4。 */
export function CircularProgress({ value, size = 30 }: CircularProgressProps): JSX.Element {
  const clamped = clamp(value, 0, 1);
  const stroke = 4;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const center = size / 2;
  return (
    <svg
      class="mx-circular"
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      role="progressbar"
      aria-label="进度"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped * 100)}
    >
      <circle
        cx={center}
        cy={center}
        r={r}
        fill="none"
        stroke-width={stroke}
        style={{ stroke: 'var(--mui-color-track-off)' }}
      />
      <circle
        cx={center}
        cy={center}
        r={r}
        fill="none"
        stroke-width={stroke}
        stroke-linecap="round"
        stroke-dasharray={c}
        stroke-dashoffset={c * (1 - clamped)}
        transform={`rotate(-90 ${center} ${center})`}
        style={{ stroke: 'var(--mui-color-primary)' }}
      />
    </svg>
  );
}

export interface LinearProgressProps {
  /** 不传 = indeterminate（不定进度） */
  value?: number | undefined;
}

/** 线性进度：高 6；确定 = width%；不定 = 40% 内条平移循环。 */
export function LinearProgress({ value }: LinearProgressProps): JSX.Element {
  const indeterminate = value === undefined;
  const clamped = indeterminate ? 0 : clamp(value, 0, 1);
  return (
    <div
      class="mx-linear"
      role="progressbar"
      aria-label="进度"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={indeterminate ? undefined : Math.round(clamped * 100)}
    >
      {indeterminate ? (
        <span class="mx-linear__indeterminate" />
      ) : (
        <span class="mx-linear__bar" style={{ width: `${clamped * 100}%` }} />
      )}
    </div>
  );
}

export interface SkeletonProps {
  variant?: 'text' | 'rect' | 'circle' | undefined;
  width?: string | number | undefined;
  height?: string | number | undefined;
}

/** 骨架屏：surface-elevated 底 + 横向高光扫过（--mui-dur-skeleton 呼吸周期）。 */
export function Skeleton({ variant = 'text', width, height }: SkeletonProps): JSX.Element {
  const style: JSX.CSSProperties = {};
  if (width !== undefined) style.width = typeof width === 'number' ? `${width}px` : width;
  if (height !== undefined) style.height = typeof height === 'number' ? `${height}px` : height;
  return <span class={`mx-skeleton mx-skeleton--${variant}`} aria-hidden="true" style={style} />;
}

export interface StateViewProps {
  tone: 'empty' | 'error' | 'success';
  title: string;
  description?: string | undefined;
  actionLabel?: string | undefined;
  onAction?: (() => void) | undefined;
  actionTestId?: string | undefined;
  secondaryActionLabel?: string | undefined;
  onSecondaryAction?: (() => void) | undefined;
  secondaryActionTestId?: string | undefined;
  testId?: string | undefined;
}

const STATE_ART: Record<StateViewProps['tone'], JSX.Element> = {
  empty: (
    <>
      <rect x="24" y="30" width="48" height="30" rx="6" />
      <path d="M24 41h12l4 6h16l4-6h12" />
      <circle cx="48" cy="16" r="8" stroke-dasharray="3 4" />
      <path d="M14 52c-3 2-5 5-5 9" />
    </>
  ),
  error: (
    <>
      <circle cx="48" cy="38" r="22" />
      <path d="M48 28v13" />
      <path d="M48 48h.01" />
      <path d="M10 18l6 4M86 18l-6 4M8 60h8M80 60h8" />
    </>
  ),
  success: (
    <>
      <circle cx="48" cy="38" r="22" />
      <path d="m38 39 7 7 13-14" />
      <path d="M76 14l1.2 3.2 3.2 1.2-3.2 1.2L76 22.8l-1.2-3.2-3.2-1.2 3.2-1.2L76 14Z" />
      <path d="M18 16l.8 2.2 2.2.8-2.2.8L18 22l-.8-2.2-2.2-.8 2.2-.8L18 16Z" />
    </>
  ),
};

/** Empty / Error / Success 状态视图：96×80 内联 SVG 插画 + 标题 + 描述 + 可选动作（主 tonal / 次 text）。 */
export function StateView(props: StateViewProps): JSX.Element {
  const {
    tone,
    title,
    description,
    actionLabel,
    onAction,
    actionTestId,
    secondaryActionLabel,
    onSecondaryAction,
    secondaryActionTestId,
    testId,
  } = props;
  const hasPrimary = actionLabel !== undefined && actionLabel !== '' && onAction !== undefined;
  const hasSecondary = secondaryActionLabel !== undefined && secondaryActionLabel !== '';
  const secondaryHandler = hasSecondary ? onSecondaryAction : undefined;
  return (
    <div class="mx-state" data-tone={tone} data-testid={testId}>
      <span class="mx-state__art" aria-hidden="true">
        <svg
          viewBox="0 0 96 80"
          width="96"
          height="80"
          fill="none"
          stroke="currentColor"
          stroke-width="1.75"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          {STATE_ART[tone]}
        </svg>
      </span>
      <p class="mx-state__title">{title}</p>
      {description ? <p class="mx-state__desc">{description}</p> : null}
      {hasPrimary || secondaryHandler ? (
        <div class="mx-state__actions">
          {hasPrimary ? (
            <Button variant="tonal" size="sm" testId={actionTestId} onClick={onAction}>
              {actionLabel}
            </Button>
          ) : null}
          {secondaryHandler && secondaryActionLabel ? (
            <Button
              variant="text"
              size="sm"
              testId={secondaryActionTestId}
              onClick={secondaryHandler}
            >
              {secondaryActionLabel}
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
