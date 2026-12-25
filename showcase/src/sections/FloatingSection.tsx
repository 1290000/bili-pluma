import type { JSX } from 'preact';
import { useRef, useState } from 'preact/hooks';
import { showToast } from '@ui-kit/lib/toast';
import { readCssVar } from '../lib/theme';
import { Fab, IconButton } from '@ui-kit/Button';
import { FloatingPanel, FloatingToolbar } from '@ui-kit/Floating';
import { Icon } from '@ui-kit/Icon';
import type { MenuItemDef } from '@ui-kit/Menu';
import { DropdownMenu } from '@ui-kit/Menu';
import { Switch } from '@ui-kit/Selection';
import { SectionPage, ShowBlock } from '../ui/ShowBlock';

const MENU_ITEMS: readonly MenuItemDef[] = [
  { id: 'pin', label: '固定到首页', icon: 'bookmark' },
  { id: 'top', label: '回到顶部', icon: 'arrow-up' },
  { id: 'settings', label: '打开设置', icon: 'settings', dividerBefore: true },
  { id: 'reset', label: '恢复默认布局', icon: 'refresh', danger: true },
];

const Z_ROWS: readonly { name: string; where: string }[] = [
  { name: '--mui-z-float', where: '舞台内 FAB / FloatingToolbar' },
  { name: '--mui-z-floating', where: '舞台内 FloatingPanel' },
  { name: '--mui-z-popover', where: 'Portal 层 Popover / Menu / Select / ContextMenu' },
  { name: '--mui-z-tooltip', where: 'Tooltip' },
  { name: '--mui-z-overlay', where: 'Dialog / Modal / BottomSheet（scrim 900 · 面板 901）' },
  { name: '--mui-z-toast', where: 'Toast / Snackbar' },
];

export function FloatingSection(): JSX.Element {
  const stageRef = useRef<HTMLDivElement>(null);
  const [lite, setLite] = useState(true);
  const [contrast, setContrast] = useState(false);

  return (
    <SectionPage
      id="floating"
      eyebrow="Components · 悬浮"
      title="Floating UI"
      lead="悬浮层全部住在 .mx-stage 舞台里（isolation: isolate，z-index 500 / 520 被隔离，永不盖住侧栏与顶栏）：悬浮快捷按钮、悬浮工具栏、悬浮设置面板（默认胶囊）、可展开面板、可拖动面板（默认展开）与悬浮操作菜单。"
    >
      <ShowBlock
        id="floating-stage"
        eyebrow="Floating · 舞台"
        title="六种悬浮形态"
        description="左上：悬浮设置面板（默认胶囊，点击展开，外部点击 / ESC 收起）；舞台中央：悬浮操作菜单；右上：可拖动面板（锚角模型：拖标题栏，越界弹性 + 松手回弹）；左下：可展开面板；底部居中：悬浮工具栏（柔光玻璃，CSS 近似，blur 20px / saturate 1.8）；右下：FAB。"
        tokens={[
          '--mui-z-float',
          '--mui-z-floating',
          '--mui-z-popover',
          '--mui-elevation-3',
          '--mui-radius-l',
          '--mui-radius-full',
          '--mui-mat-glass-bg',
          '--mui-mat-glass-filter-toolbar',
        ]}
        params={[
          { label: '舞台', value: 'min-height 560 · isolation: isolate · overflow: hidden' },
          { label: '边界 clamp', value: '8px（四边留白）' },
          { label: '拖拽弹性', value: 'rubberBand(overshoot 80, factor 0.35)' },
          { label: '松手回弹', value: '250ms · --mui-ease-spring' },
          {
            label: '工具栏材质',
            value: '柔光玻璃（CSS 近似）：blur 20px / saturate 1.8；胶囊 tint 无 blur；回退时实色',
          },
        ]}
        source="架构 §1.8.10 · FloatingPanel / FloatingToolbar / Fab · z 500/520 舞台内比较 · 玻璃参数参考 MIUIX main 快照 @797f6c2（网页近似）"
      >
        <div class="mx-stage fl-stage" ref={stageRef} data-testid="floating-stage">
          <div class="fl-pos fl-pos--center">
            <DropdownMenu
              label="悬浮操作"
              variant="tonal"
              size="sm"
              icon="more"
              items={MENU_ITEMS}
              triggerTestId="floating-menu-trigger"
              menuTestId="floating-menu"
              onSelect={(id) => {
                const label = MENU_ITEMS.find((item) => item.id === id)?.label ?? id;
                showToast({ message: `已选择：${label}`, kind: 'info', durationMs: 2400 });
              }}
            />
          </div>

          <div class="fl-pos fl-pos--bottom-center">
            <FloatingToolbar ariaLabel="悬浮工具条" testId="floating-toolbar">
              <IconButton
                icon="heart"
                label="收藏"
                variant="plain"
                size="sm"
                onClick={() =>
                  showToast({ message: '已收藏当前视频', kind: 'success', durationMs: 2200 })
                }
              />
              <IconButton
                icon="clock"
                label="稍后再看"
                variant="plain"
                size="sm"
                onClick={() =>
                  showToast({ message: '已加入稍后再看', kind: 'info', durationMs: 2200 })
                }
              />
              <IconButton
                icon="share"
                label="分享"
                variant="plain"
                size="sm"
                onClick={() =>
                  showToast({ message: '已复制分享文案', kind: 'info', durationMs: 2200 })
                }
              />
              <IconButton
                icon="download"
                label="缓存"
                variant="plain"
                size="sm"
                onClick={() =>
                  showToast({ message: '已开始缓存', kind: 'success', durationMs: 2200 })
                }
              />
            </FloatingToolbar>
          </div>

          <div class="fl-pos fl-pos--bottom-right">
            <Fab
              icon="plus"
              label="快捷操作"
              testId="fab-demo"
              onClick={() => showToast({ message: '已触发悬浮快捷操作', kind: 'success' })}
            />
          </div>

          <FloatingPanel
            title="悬浮设置"
            icon="settings"
            stageRef={stageRef}
            defaultOpen={false}
            defaultPlacement="top-left"
            dismissOnOutsideClick
            width={284}
            testId="floating-panel"
          >
            <div class="fl-panel">
              <p class="fl-panel__hint">
                点击空白处收起为胶囊；胶囊点击重新展开并把焦点移到首个控件。
              </p>
              <Switch
                checked={lite}
                onChange={setLite}
                label="轻量模式"
                testId="floating-panel-switch-lite"
              />
              <Switch
                checked={contrast}
                onChange={setContrast}
                label="高对比文字"
                testId="floating-panel-switch-contrast"
              />
              <p class="fl-panel__meta">
                轻量模式 <code>{lite ? 'on' : 'off'}</code> · 高对比{' '}
                <code>{contrast ? 'on' : 'off'}</code>
              </p>
            </div>
          </FloatingPanel>

          <FloatingPanel
            title="可展开面板"
            icon="sparkle"
            stageRef={stageRef}
            defaultOpen
            defaultPlacement="bottom-left"
            dismissOnOutsideClick
            width={196}
            testId="floating-expand-panel"
          >
            <div class="fl-panel">
              <p class="fl-panel__hint">默认展开态；收起后变胶囊，可再次展开。</p>
              <div class="fl-panel__actions">
                <button
                  type="button"
                  class="fl-action"
                  onClick={() =>
                    showToast({ message: '已刷新缓存', kind: 'success', durationMs: 2200 })
                  }
                >
                  <span>刷新缓存</span>
                  <Icon name="refresh" size={16} />
                </button>
                <button
                  type="button"
                  class="fl-action"
                  onClick={() =>
                    showToast({ message: '已打开诊断面板', kind: 'info', durationMs: 2200 })
                  }
                >
                  <span>线路诊断</span>
                  <Icon name="shield" size={16} />
                </button>
                <button
                  type="button"
                  class="fl-action"
                  onClick={() =>
                    showToast({ message: '已导出日志', kind: 'info', durationMs: 2200 })
                  }
                >
                  <span>导出日志</span>
                  <Icon name="download" size={16} />
                </button>
              </div>
            </div>
          </FloatingPanel>

          <FloatingPanel
            title="可拖动面板"
            icon="float"
            stageRef={stageRef}
            defaultOpen
            defaultPlacement="top-right"
            width={284}
            testId="floating-drag-panel"
          >
            <div class="fl-panel">
              <p class="fl-panel__hint">
                按住标题栏拖动：拖出舞台边界会出现弹性（最高 28px），松手后 250ms
                回弹并夹回边界内；窗口变窄时自动重新夹取。
              </p>
              <ul class="fl-panel__list">
                <li>
                  <span class="fl-panel__dot" aria-hidden="true" />
                  标题栏按钮可点、不触发拖拽
                </li>
                <li>
                  <span class="fl-panel__dot" aria-hidden="true" />
                  锚角模型：translate3d(锚角x−100%, 锚角y−100%, 0)
                </li>
                <li>
                  <span class="fl-panel__dot" aria-hidden="true" />
                  舞台内 z-index = --mui-z-floating
                </li>
              </ul>
            </div>
          </FloatingPanel>
        </div>
      </ShowBlock>

      <ShowBlock
        id="floating-z"
        eyebrow="Floating · 层级"
        title="z-index 标尺与拖拽规则"
        description="舞台内的浮层只在隔离上下文里比较（500 / 520）；Popover 及以上由 Portal 挂到 #overlay-root，按全局标尺 700 → 950。"
        tokens={[
          '--mui-z-float',
          '--mui-z-floating',
          '--mui-z-popover',
          '--mui-z-overlay',
          '--mui-z-toast',
        ]}
      >
        <ul class="fl-zlist">
          {Z_ROWS.map((row) => (
            <li class="fl-zrow" key={row.name}>
              <code class="fl-zrow__name">{row.name}</code>
              <span class="fl-zrow__val">{readCssVar(row.name)}</span>
              <span class="fl-zrow__where">{row.where}</span>
            </li>
          ))}
        </ul>
        <p class="fl-rule">
          拖拽：header pointerdown（排除 button / input / [role=slider]）→ setPointerCapture →
          rubberBand(80, 0.35) 实时写 transform → pointerup clamp 到边界 → 250ms --mui-ease-spring
          回弹。整个舞台 isolation: isolate，悬浮面板不会盖住侧栏与顶栏。
        </p>
      </ShowBlock>
    </SectionPage>
  );
}
