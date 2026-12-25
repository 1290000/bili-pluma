import type { JSX } from 'preact';
import { showToast } from '@ui-kit/lib/toast';
import { Button } from '@ui-kit/Button';
import { CircularProgress, LinearProgress, Skeleton, Spinner, StateView } from '@ui-kit/Feedback';
import { SectionPage, ShowBlock } from '../ui/ShowBlock';

const SKELETON_ROWS: readonly number[] = [92, 72, 56];

export function FeedbackSection(): JSX.Element {
  const handleSnackbar = (): void => {
    showToast({
      message: '已删除 1 条屏蔽规则',
      kind: 'info',
      actionLabel: '撤销',
      durationMs: 4000,
      onAction: () => showToast({ message: '已撤销删除', kind: 'success', durationMs: 2400 }),
    });
  };

  const handleStack = (): void => {
    showToast({ message: '后台同步第 1 步：拉取订阅', kind: 'info', durationMs: 4000 });
    showToast({ message: '后台同步第 2 步：合并规则', kind: 'info', durationMs: 4000 });
    showToast({ message: '后台同步完成', kind: 'success', durationMs: 4000 });
  };

  return (
    <SectionPage
      id="feedback"
      eyebrow="Components · 反馈"
      title="Feedback"
      lead="Toast / Snackbar / Loading / Progress / Skeleton / Empty / Error / Success 八种反馈原语。Toast 底部居中堆叠（最多 4 条、4s 自动消失、可手动关闭或带「撤销」动作），Loading 与 Progress 全部带无障碍语义。"
    >
      <ShowBlock
        id="feedback-toast"
        eyebrow="Feedback · 通知"
        title="Toast 四种 kind 与 Snackbar"
        description="info / success / warning / error 四种图标色；Snackbar 带 action 按钮，4s 后自动消失；连发 3 条演示堆叠（同屏最多 4 条）。"
        tokens={[
          '--mui-z-toast',
          '--mui-size-toast-max',
          '--mui-radius-m',
          '--mui-elevation-3',
          '--mui-color-success',
          '--mui-color-warning',
          '--mui-color-error-text',
        ]}
        source="架构 §1.8.9 · ToastHost（Portal，底部居中，column-reverse，in 200ms / out 150ms）"
      >
        <div class="fb-rows">
          <div class="fb-row">
            <span class="fb-row__label">四种 kind</span>
            <div class="mx-demo-row">
              <Button
                variant="tonal"
                size="sm"
                testId="toast-info-button"
                onClick={() => showToast({ message: '已复制链接到剪贴板', kind: 'info' })}
              >
                Info
              </Button>
              <Button
                variant="tonal"
                size="sm"
                testId="toast-success-button"
                onClick={() => showToast({ message: '设置已保存', kind: 'success' })}
              >
                Success
              </Button>
              <Button
                variant="tonal"
                size="sm"
                testId="toast-warning-button"
                onClick={() => showToast({ message: '当前网络下可能缓冲较慢', kind: 'warning' })}
              >
                Warning
              </Button>
              <Button
                variant="tonal"
                size="sm"
                testId="toast-error-button"
                onClick={() => showToast({ message: '保存失败：请检查存储权限', kind: 'error' })}
              >
                Error
              </Button>
            </div>
          </div>
          <div class="fb-row">
            <span class="fb-row__label">Snackbar action 与堆叠</span>
            <div class="mx-demo-row">
              <Button
                variant="outlined"
                size="sm"
                testId="snackbar-demo-button"
                onClick={handleSnackbar}
              >
                带「撤销」的 Snackbar
              </Button>
              <Button
                variant="outlined"
                size="sm"
                testId="snackbar-stack-button"
                onClick={handleStack}
              >
                连发 3 条（堆叠）
              </Button>
            </div>
          </div>
        </div>
      </ShowBlock>

      <ShowBlock
        id="feedback-progress"
        eyebrow="Feedback · 加载"
        title="Loading 与 Progress"
        description="Spinner 三档尺寸；线性进度（确定 / 不定）、环形进度（0.25 / 0.6 / 0.85 / 1）；全部使用 role=progressbar + aria-valuenow。"
        tokens={[
          '--mui-color-primary',
          '--mui-color-track-off',
          '--mui-ease-sine-out',
          '--mui-dur-skeleton',
        ]}
      >
        <div class="fb-progress">
          <div class="fb-progress__group">
            <p class="fb-sub">Spinner（16 / 20 / 30）</p>
            <div class="fb-spinners" data-testid="spinner-demo">
              <span class="fb-spinner-item">
                <Spinner size={16} />
                <span>16</span>
              </span>
              <span class="fb-spinner-item">
                <Spinner size={20} />
                <span>20</span>
              </span>
              <span class="fb-spinner-item">
                <Spinner size={30} />
                <span>30</span>
              </span>
            </div>
          </div>
          <div class="fb-progress__group">
            <p class="fb-sub">LinearProgress（30% / 65% / 不定）</p>
            <div class="fb-linears" data-testid="progress-linear">
              <LinearProgress value={0.3} />
              <LinearProgress value={0.65} />
              <LinearProgress />
            </div>
          </div>
          <div class="fb-progress__group">
            <p class="fb-sub">CircularProgress（25% / 60% / 85% / 100%）</p>
            <div class="fb-circles" data-testid="progress-circular">
              {[0.25, 0.6, 0.85, 1].map((value) => (
                <span class="fb-circle-item" key={value}>
                  <CircularProgress value={value} />
                  <span>{Math.round(value * 100)}%</span>
                </span>
              ))}
            </div>
          </div>
        </div>
      </ShowBlock>

      <ShowBlock
        id="feedback-skeleton"
        eyebrow="Feedback · 骨架"
        title="Skeleton"
        description="surface-elevated 底 + 横向高光扫过（1600ms 呼吸周期）；只在首次加载时使用，加载完成后整块替换为真实内容。"
        tokens={['--mui-color-surface-elevated', '--mui-dur-skeleton', '--mui-ease-linear']}
      >
        <div class="fb-skeleton" data-testid="skeleton-demo">
          <div class="fb-skeleton__card">
            <div class="fb-skeleton__head">
              <Skeleton variant="circle" />
              <div class="fb-skeleton__lines">
                <Skeleton variant="text" width="42%" />
                <Skeleton variant="text" width="28%" />
              </div>
            </div>
            <Skeleton variant="rect" />
            {SKELETON_ROWS.map((width) => (
              <Skeleton key={width} variant="text" width={`${width}%`} />
            ))}
          </div>
        </div>
      </ShowBlock>

      <ShowBlock
        id="feedback-states"
        eyebrow="Feedback · 状态"
        title="Empty / Error / Success"
        description="三种状态视图共用 96×80 内联 SVG 插画 + 标题 + 描述 + 可选动作；颜色分别用 text-tertiary / error-text / success。"
        tokens={[
          '--mui-color-text-tertiary',
          '--mui-color-error-text',
          '--mui-color-success',
          '--mui-text-title',
        ]}
      >
        <div class="fb-states">
          <div class="fb-state-card">
            <StateView
              tone="empty"
              title="还没有收藏内容"
              description="看到喜欢的视频时点一下星标，它们会出现在这里。"
              actionLabel="去首页看看"
              onAction={() =>
                showToast({ message: '正在前往首页…', kind: 'info', durationMs: 2000 })
              }
              testId="empty-state"
            />
          </div>
          <div class="fb-state-card">
            <StateView
              tone="error"
              title="加载失败：网络不可用"
              description="无法连接到订阅源，已保留上次同步的规则。"
              actionLabel="重试"
              onAction={() =>
                showToast({ message: '正在重试…', kind: 'warning', durationMs: 2000 })
              }
              testId="error-state"
            />
          </div>
          <div class="fb-state-card">
            <StateView
              tone="success"
              title="已同步到 B 站账号"
              description="12 条屏蔽规则与 3 个收藏夹已是最新。"
              actionLabel="查看详情"
              onAction={() =>
                showToast({ message: '已打开同步详情', kind: 'success', durationMs: 2000 })
              }
              testId="success-state"
            />
          </div>
        </div>
      </ShowBlock>
    </SectionPage>
  );
}
