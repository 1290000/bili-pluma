import type { JSX } from 'preact';
import { Fragment } from 'preact';
import { useState } from 'preact/hooks';
import { showToast } from '@ui-kit/lib/toast';
import type { ButtonVariant } from '@ui-kit/Button';
import { Button, Fab, IconButton } from '@ui-kit/Button';
import { SectionPage, ShowBlock } from '../ui/ShowBlock';

const MATRIX_VARIANTS: readonly { variant: ButtonVariant; label: string }[] = [
  { variant: 'filled', label: 'Filled' },
  { variant: 'tonal', label: 'Tonal' },
  { variant: 'outlined', label: 'Outlined' },
  { variant: 'text', label: 'Text' },
  { variant: 'danger', label: 'Danger' },
];

const MATRIX_STATES: readonly { key: string; label: string }[] = [
  { key: 'default', label: 'Default' },
  { key: 'hover', label: 'Hover' },
  { key: 'press', label: 'Pressed' },
  { key: 'focus', label: 'Focused' },
  { key: 'disabled', label: 'Disabled' },
];

export function ButtonsSection(): JSX.Element {
  const [loading, setLoading] = useState(false);

  const handleLoading = (): void => {
    if (loading) return;
    setLoading(true);
    window.setTimeout(() => {
      setLoading(false);
      showToast({ message: '加载完成', kind: 'success', durationMs: 2600 });
    }, 1400);
  };

  return (
    <SectionPage
      id="buttons"
      eyebrow="Components · 按钮"
      title="Buttons"
      lead="5 种核心变体（Filled / Tonal / Outlined / Text / Danger）× 5 种状态，加上 Icon / FAB / Compact / Pill 特殊形态。按下 0.98 缩放、状态统一走 overlay 叠加层，全部可真实点击。"
    >
      <ShowBlock
        id="buttons-matrix"
        eyebrow="Buttons · 状态矩阵"
        title="5 变体 × 5 状态"
        description="Hover / Pressed / Focused 三列用强制状态类复现（与真实交互走同一组 overlay 令牌），Disabled 列为真实 disabled。"
        tokens={[
          '--mui-color-overlay-hover',
          '--mui-color-overlay-press',
          '--mui-color-overlay-focus',
          '--mui-press-scale',
          '--mui-color-primary-disabled',
        ]}
        source="Button.kt · CornerRadius 16dp · minHeight 40 · pressedScale 0.98"
      >
        <div class="btn-matrix-wrap">
          <div class="btn-matrix">
            <span class="btn-matrix__corner" aria-hidden="true">
              变体 \ 状态
            </span>
            {MATRIX_STATES.map((state) => (
              <span class="btn-matrix__col" key={state.key}>
                {state.label}
              </span>
            ))}
            {MATRIX_VARIANTS.map((entry) => (
              <Fragment key={entry.variant}>
                <span class="btn-matrix__row">{entry.label}</span>
                {MATRIX_STATES.map((state) => {
                  const disabled = state.key === 'disabled';
                  const forced =
                    state.key === 'default' || disabled ? '' : ` btn-state--${state.key}`;
                  return (
                    <div class="btn-matrix__cell" key={`${entry.variant}-${state.key}`}>
                      <Button
                        variant={entry.variant}
                        size="sm"
                        disabled={disabled}
                        class={`btn-matrix__btn${forced}`}
                      >
                        {entry.label}
                      </Button>
                    </div>
                  );
                })}
              </Fragment>
            ))}
          </div>
        </div>
      </ShowBlock>

      <ShowBlock
        id="buttons-interactive"
        eyebrow="Buttons · 交互"
        title="真实点击与特殊形态"
        description="点击任意按钮都有反馈：主按钮与危险按钮触发 Toast；Icon、FAB、Compact、Pill、Loading 都是真实可点控件。"
        tokens={[
          '--mui-size-button-sm',
          '--mui-size-button-md',
          '--mui-size-button-lg',
          '--mui-size-icon-button',
          '--mui-size-fab',
          '--mui-radius-full',
        ]}
        note="primary 出现次数刻意克制：本块仅 Filled「应用设置」、FAB、Pill 三个主强调点。"
      >
        <div class="btn-rows">
          <div class="btn-row">
            <span class="btn-row__label">核心变体（点击 → Toast）</span>
            <div class="mx-demo-row">
              <Button
                variant="filled"
                testId="btn-primary"
                onClick={() => showToast({ message: '已触发 Primary 操作', kind: 'success' })}
              >
                应用设置
              </Button>
              <Button
                variant="tonal"
                testId="btn-tonal"
                onClick={() => showToast({ message: '已触发 Tonal 次要操作', kind: 'info' })}
              >
                次要操作
              </Button>
              <Button
                variant="outlined"
                testId="btn-outlined"
                icon="download"
                onClick={() => showToast({ message: '已导出配置 JSON', kind: 'info' })}
              >
                导出配置
              </Button>
              <Button
                variant="text"
                testId="btn-text"
                onClick={() => showToast({ message: '已打开使用说明', kind: 'info' })}
              >
                查看说明
              </Button>
              <Button
                variant="danger"
                testId="btn-danger"
                icon="trash"
                onClick={() =>
                  showToast({ message: '危险操作已触发（演示不会删除数据）', kind: 'warning' })
                }
              >
                删除全部
              </Button>
              <Button variant="filled" disabled testId="btn-disabled">
                已禁用
              </Button>
            </div>
          </div>
          <div class="btn-row">
            <span class="btn-row__label">特殊形态（Icon / FAB / Compact / Pill / Loading）</span>
            <div class="mx-demo-row">
              <IconButton
                icon="star"
                label="收藏"
                variant="tonal"
                testId="btn-icon-demo"
                onClick={() => showToast({ message: '已收藏', kind: 'success' })}
              />
              <Fab
                icon="plus"
                label="新建"
                testId="btn-fab-demo"
                onClick={() => showToast({ message: '已新建', kind: 'success' })}
              />
              <Button variant="tonal" size="sm" icon="arrow-down" testId="btn-compact">
                紧凑按钮
              </Button>
              <Button
                variant="filled"
                pill
                icon="play"
                testId="btn-pill"
                onClick={() => showToast({ message: '开始播放', kind: 'info' })}
              >
                Pill 按钮
              </Button>
              <Button
                variant="outlined"
                icon={loading ? undefined : 'refresh'}
                loading={loading}
                testId="btn-loading-demo"
                onClick={handleLoading}
              >
                {loading ? '处理中…' : '点击加载'}
              </Button>
            </div>
          </div>
        </div>
      </ShowBlock>

      <ShowBlock
        id="buttons-sizes"
        eyebrow="Buttons · 尺寸"
        title="sm / md / lg 与 fullWidth"
        description="高度只取 32 / 40 / 48 三档（--mui-size-button-*）；fullWidth 用于浮层底部操作组。"
        tokens={['--mui-size-button-sm', '--mui-size-button-md', '--mui-size-button-lg']}
      >
        <div class="btn-rows">
          <div class="btn-row">
            <span class="btn-row__label">sm · 32px</span>
            <div class="mx-demo-row">
              <Button variant="tonal" size="sm" icon="check">
                Small
              </Button>
              <Button variant="outlined" size="sm">
                取消
              </Button>
              <IconButton icon="bell" label="通知" size="sm" variant="plain" />
            </div>
          </div>
          <div class="btn-row">
            <span class="btn-row__label">md · 40px（默认）</span>
            <div class="mx-demo-row">
              <Button variant="tonal" icon="check">
                Medium
              </Button>
              <Button variant="outlined">取消</Button>
              <IconButton icon="bell" label="通知" size="md" variant="plain" />
            </div>
          </div>
          <div class="btn-row">
            <span class="btn-row__label">lg · 48px</span>
            <div class="mx-demo-row">
              <Button variant="tonal" size="lg" icon="check">
                Large
              </Button>
              <Button variant="outlined" size="lg">
                取消
              </Button>
            </div>
          </div>
          <div class="btn-row">
            <span class="btn-row__label">fullWidth</span>
            <div class="btn-full-demo">
              <Button variant="outlined" fullWidth icon="upload">
                上传配置文件
              </Button>
            </div>
          </div>
        </div>
      </ShowBlock>
    </SectionPage>
  );
}
