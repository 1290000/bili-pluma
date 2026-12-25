import type { JSX } from 'preact';
import { useRef } from 'preact/hooks';
import type { FxFallbackReason } from '../lib/fx';
import type { PlumaPanelSettings } from '../lib/pluma-panel-store';
import { savePlumaPanelSettings, usePlumaPanelSettings } from '../lib/pluma-panel-store';
import type { CardMaterial, PreviewSettings } from '../lib/preview-store';
import { resetPreview, savePreview, usePreviewSettings } from '../lib/preview-store';
import type { ResolvedTheme, ThemeMode } from '../lib/theme';
import { useThemeMode } from '../lib/theme';
import { showToast } from '@ui-kit/lib/toast';
import { Button } from '@ui-kit/Button';
import { FloatingPanel } from '@ui-kit/Floating';
import type { SegmentedItem } from '@ui-kit/SegmentedControl';
import { SegmentedControl } from '@ui-kit/SegmentedControl';
import { Slider, Switch } from '@ui-kit/Selection';
import { PREVIEW_MEMBER, PREVIEW_USER } from './mock-data';

/** 统一 Pluma 扩展面板的 5 个 Tab（顺序固定：画质 → 净化 → 显示 → 账号 → 诊断）。 */
export type PlumaTab = 'quality' | 'clean' | 'display' | 'account' | 'diag';

export const PLUMA_TABS: readonly { key: PlumaTab; label: string }[] = [
  { key: 'quality', label: '画质' },
  { key: 'clean', label: '净化' },
  { key: 'display', label: '显示' },
  { key: 'account', label: '账号' },
  { key: 'diag', label: '诊断' },
];

export interface PreviewPanelProps {
  stageRef: { current: HTMLElement | null };
  onOpenChange?: ((open: boolean) => void) | undefined;
  activeTab: PlumaTab;
  onTabChange(tab: PlumaTab): void;
  fx: {
    global: FxFallbackReason | null;
    perf: boolean;
    onRetryPerf: () => void;
  };
}

const THEME_ITEMS: readonly SegmentedItem<ThemeMode>[] = [
  { value: 'light', label: '浅色', icon: 'sun' },
  { value: 'dark', label: '深色', icon: 'moon' },
  { value: 'system', label: '自动', icon: 'monitor' },
];

const MATERIAL_ITEMS: readonly SegmentedItem<CardMaterial>[] = [
  { value: 'solid', label: '实色' },
  { value: 'tint', label: '轻透' },
  { value: 'glass', label: '柔光玻璃' },
];

type FxHintKey = 'idle' | 'manual' | 'performance' | 'unsupported' | 'reduced-transparency';

const FX_HINT: Record<FxHintKey, string> = {
  idle: '系统不支持 / 减少透明 / 性能受限时自动回退为实色',
  manual: '已强制实色：Preview 内玻璃/轻透全部回退为实色',
  performance: '性能受限：已自动回退为实色（未持久化）',
  unsupported: '当前浏览器不支持 backdrop-filter：全站已回退为实色',
  'reduced-transparency': '系统开启「减少透明效果」：全站已回退为实色',
};

type DiagFxState = 'ok' | 'manual' | 'performance' | 'unsupported' | 'reduced-transparency';

interface DiagFxView {
  state: DiagFxState;
  tone: 'success' | 'neutral' | 'warning';
  text: string;
}

/** 诊断 · 玻璃回退行：真实读取当前 Preview 级 / 全局回退状态。 */
function resolveDiagFx(settings: PreviewSettings, fx: PreviewPanelProps['fx']): DiagFxView {
  if (settings.fxFallback) return { state: 'manual', tone: 'neutral', text: '强制实色（手动）' };
  if (fx.perf) return { state: 'performance', tone: 'warning', text: '性能回退（性能受限）' };
  if (fx.global === 'unsupported') {
    return { state: 'unsupported', tone: 'warning', text: '已回退：不支持模糊' };
  }
  if (fx.global === 'reduced-transparency') {
    return { state: 'reduced-transparency', tone: 'warning', text: '已回退：减少透明' };
  }
  return { state: 'ok', tone: 'success', text: '正常（玻璃可用）' };
}

const THEME_MODE_LABEL: Record<ThemeMode, string> = { light: '浅色', dark: '深色', system: '自动' };
const THEME_RESOLVED_LABEL: Record<ResolvedTheme, string> = { light: '浅色', dark: '深色' };

/**
 * 统一 Pluma 扩展面板（唯一 FloatingPanel，surface=glass，宽 336）：
 * 默认收起为胶囊「Pluma」（右上 dock 72 / 距右 16）；展开为 5 Tab（画质 / 净化 / 显示 / 账号 / 诊断），
 * 默认「显示」Tab 承接首页外观 + 材质与回退 + 快捷入口（`pv-group-quicklinks`：`pv-show-quicklinks` 控制
 * 「分区」浮层内的快捷入口组）+ 重置（preview-store 8 字段；R6 已删头图开关与头图渲染）；
 * 画质 / 净化写 pluma-panel-store（3 字段：qualityDemo / cleanDuration / cleanFollow；`pv-clean-duration`
 * 隐藏封面时长角标，`pv-clean-follow` 隐藏关注标记）；账号 / 诊断只读本地演示。
 * 5 个 tabpanel 全部渲染（hidden 切换，aria-controls 引用恒存在）；Tablist roving（←→ / Home / End）。
 * ESC 收起、外部点击不关；持久化 key v3（位置 + 开合；Tab 不持久化，由 BilibiliPreview 持 activeTab）。
 */
export function PreviewPanel(props: PreviewPanelProps): JSX.Element {
  const { stageRef, onOpenChange, activeTab, onTabChange, fx } = props;
  const settings = usePreviewSettings();
  const pluma = usePlumaPanelSettings();
  const theme = useThemeMode();
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const patch = (next: Partial<PreviewSettings>): void => {
    savePreview({ ...settings, ...next });
  };

  const patchPluma = (next: Partial<PlumaPanelSettings>): void => {
    savePlumaPanelSettings({ ...pluma, ...next });
  };

  const handleReset = (): void => {
    resetPreview();
    showToast({ message: '已恢复默认设置', kind: 'info', durationMs: 2400 });
  };

  const handleResetPosition = (): void => {
    showToast({ message: '已重置面板位置', kind: 'info', durationMs: 2400 });
  };

  const fxHintKey: FxHintKey = settings.fxFallback
    ? 'manual'
    : fx.perf
      ? 'performance'
      : fx.global === 'unsupported'
        ? 'unsupported'
        : fx.global === 'reduced-transparency'
          ? 'reduced-transparency'
          : 'idle';

  const diagFx = resolveDiagFx(settings, fx);

  const onTabsKeyDown = (event: JSX.TargetedKeyboardEvent<HTMLDivElement>): void => {
    const count = PLUMA_TABS.length;
    const current = PLUMA_TABS.findIndex((tab) => tab.key === activeTab);
    let next = current < 0 ? 0 : current;
    switch (event.key) {
      case 'ArrowLeft':
        next = (next - 1 + count) % count;
        break;
      case 'ArrowRight':
        next = (next + 1) % count;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = count - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    const target = PLUMA_TABS[next];
    if (!target) return;
    onTabChange(target.key);
    tabRefs.current[next]?.focus();
  };

  return (
    <FloatingPanel
      title="Pluma"
      icon="sparkle"
      stageRef={stageRef}
      width={336}
      defaultOpen={false}
      defaultPlacement="top-right"
      dockTopOffset={72}
      surface="glass"
      dismissOnOutsideClick={false}
      persistKey="pluma.showcase.float.preview-panel.v3"
      collapsedLabel="打开 Pluma 面板"
      panelLabel="Pluma 扩展面板"
      onOpenChange={onOpenChange}
      onResetPosition={handleResetPosition}
      testId="preview-panel"
      panelKind="pluma"
    >
      <div class="pv-pluma">
        <div
          class="pv-pluma__tabs"
          role="tablist"
          aria-label="Pluma 面板分区"
          onKeyDown={onTabsKeyDown}
        >
          {PLUMA_TABS.map((tab, index) => {
            const selected = tab.key === activeTab;
            return (
              <button
                key={tab.key}
                ref={(el) => {
                  tabRefs.current[index] = el;
                }}
                type="button"
                role="tab"
                id={`pv-tab-${tab.key}`}
                class="pv-pluma__tab"
                data-testid={`preview-pluma-tab-${tab.key}`}
                aria-selected={selected}
                aria-controls={`pv-tabpanel-${tab.key}`}
                tabIndex={selected ? 0 : -1}
                onClick={() => onTabChange(tab.key)}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div class="pv-pluma__panes">
          <div
            class="pv-pluma__pane"
            role="tabpanel"
            id="pv-tabpanel-quality"
            data-testid="preview-pluma-panel-quality"
            aria-labelledby="pv-tab-quality"
            hidden={activeTab !== 'quality'}
          >
            <div class="pv-ctl__group">
              <h3 class="pv-ctl__group-title">画质（本地演示）</h3>
              <div class="pv-ctl">
                <div class="pv-ctl__row">
                  <span class="pv-status pv-status--neutral" data-testid="pv-quality-status">
                    演示 · 不读取播放页与真实账号
                  </span>
                </div>
              </div>
              <div class="pv-ctl" data-testid="pv-quality-route">
                <div class="pv-pluma__kv">
                  <span>当前线路</span>
                  <b data-testid="pv-quality-route-name">B 站官方线路 · 模拟</b>
                </div>
                <div class="pv-pluma__kv">
                  <span>延迟</span>
                  <b data-testid="pv-quality-latency">32 ms（模拟）</b>
                </div>
                <div class="pv-pluma__kv">
                  <span>可选线路</span>
                  <b data-testid="pv-quality-routes">3 条（模拟）</b>
                </div>
              </div>
              <div class="pv-ctl">
                <span class="pv-ctl__label">画质徽章</span>
                <div class="pv-pluma__badges" data-testid="pv-quality-badges">
                  <span class="pv-status pv-status--neutral" title="演示徽章">
                    4K
                  </span>
                  <span class="pv-status pv-status--neutral" title="演示徽章">
                    1080P+
                  </span>
                  <span class="pv-status pv-status--neutral" title="演示徽章">
                    HDR
                  </span>
                </div>
                <span class="pv-ctl__hint">仅展示演示徽章，不改变真实画质</span>
              </div>
              <div class="pv-ctl">
                <div class="pv-ctl__row">
                  <span class="pv-ctl__label-wrap">
                    <span class="pv-ctl__label">画质增强（本地演示）</span>
                    <span class="pv-ctl__hint">
                      仅本地：开启后宽卡显示「1080P+（演示）」徽标，不影响真实播放
                    </span>
                  </span>
                  <Switch
                    checked={pluma.qualityDemo}
                    onChange={(next) => patchPluma({ qualityDemo: next })}
                    ariaLabel="画质增强（本地演示）"
                    testId="pv-quality-enable"
                  />
                </div>
              </div>
            </div>
          </div>

          <div
            class="pv-pluma__pane"
            role="tabpanel"
            id="pv-tabpanel-clean"
            data-testid="preview-pluma-panel-clean"
            aria-labelledby="pv-tab-clean"
            hidden={activeTab !== 'clean'}
          >
            <div class="pv-ctl__group">
              <h3 class="pv-ctl__group-title">净化（本地演示）</h3>
              <div class="pv-ctl">
                <div class="pv-ctl__row">
                  <span class="pv-status pv-status--neutral">演示 · 仅作用于本 Preview</span>
                </div>
              </div>
              <div class="pv-ctl">
                <div class="pv-ctl__row">
                  <span class="pv-ctl__label-wrap">
                    <span class="pv-ctl__label">隐藏封面时长角标</span>
                    <span class="pv-ctl__hint">隐藏卡片封面右下角的时长角标（本地模拟）</span>
                  </span>
                  <Switch
                    checked={pluma.cleanDuration}
                    onChange={(next) => patchPluma({ cleanDuration: next })}
                    ariaLabel="隐藏封面时长角标"
                    testId="pv-clean-duration"
                  />
                </div>
              </div>
              <div class="pv-ctl">
                <div class="pv-ctl__row">
                  <span class="pv-ctl__label-wrap">
                    <span class="pv-ctl__label">隐藏「已关注」徽标</span>
                    <span class="pv-ctl__hint">隐藏卡片 UP 主旁的「已关注」标签</span>
                  </span>
                  <Switch
                    checked={pluma.cleanFollow}
                    onChange={(next) => patchPluma({ cleanFollow: next })}
                    ariaLabel="隐藏「已关注」徽标"
                    testId="pv-clean-follow"
                  />
                </div>
              </div>
              <p class="pv-pluma__note">
                真实扩展按站点规则净化；本演示仅上述 2 项，均即时生效、可随时关闭恢复。
              </p>
            </div>
          </div>

          <div
            class="pv-pluma__pane"
            role="tabpanel"
            id="pv-tabpanel-display"
            data-testid="preview-pluma-panel-display"
            aria-labelledby="pv-tab-display"
            hidden={activeTab !== 'display'}
          >
            <div class="pv-ctl__group" data-testid="pv-group-appearance">
              <h3 class="pv-ctl__group-title">首页外观</h3>

              <div class="pv-ctl">
                <div class="pv-ctl__row">
                  <span class="pv-ctl__label-wrap">
                    <span class="pv-ctl__label">首页美化</span>
                    <span class="pv-ctl__hint">
                      {settings.beautify ? 'MIUIX 体系' : '基线样式（4px 圆角 / 原始配色）'}
                    </span>
                  </span>
                  <Switch
                    checked={settings.beautify}
                    onChange={(next) => patch({ beautify: next })}
                    ariaLabel="首页美化"
                    testId="pv-beautify"
                  />
                </div>
              </div>

              <div class="pv-ctl">
                <Slider
                  label="卡片圆角"
                  value={settings.cardRadius}
                  min={0}
                  max={24}
                  step={1}
                  showValue
                  formatValue={(v) => `${v}px`}
                  onChange={(next) => patch({ cardRadius: next })}
                  testId="pv-radius"
                  ariaLabel="卡片圆角"
                />
                <span class="pv-ctl__hint">圆角 0–24px · 卡片 / 封面 −4px / 频道</span>
              </div>

              <div class="pv-ctl">
                <Slider
                  label="背景透明度"
                  value={settings.bgAlpha}
                  min={0}
                  max={100}
                  step={1}
                  showValue
                  formatValue={(v) => `${v}%`}
                  onChange={(next) => patch({ bgAlpha: next })}
                  testId="pv-bg-alpha"
                  ariaLabel="背景透明度"
                />
                <span class="pv-ctl__hint">只影响舞台背景与壁纸透出，不改变卡片材质</span>
              </div>

              <div class="pv-ctl">
                <div class="pv-ctl__row">
                  <span class="pv-ctl__label-wrap">
                    <span class="pv-ctl__label">悬浮效果</span>
                    <span class="pv-ctl__hint">卡片抬升 / 导航与频道悬停反馈</span>
                  </span>
                  <Switch
                    checked={settings.hoverFx}
                    onChange={(next) => patch({ hoverFx: next })}
                    ariaLabel="悬浮效果"
                    testId="pv-hover"
                  />
                </div>
              </div>

              <div class="pv-ctl">
                <div class="pv-ctl__row">
                  <span class="pv-ctl__label-wrap">
                    <span class="pv-ctl__label">动效</span>
                    <span class="pv-ctl__hint">关闭后预览内过渡与动画立即停止</span>
                  </span>
                  <Switch
                    checked={settings.motion}
                    onChange={(next) => patch({ motion: next })}
                    ariaLabel="动效"
                    testId="pv-motion"
                  />
                </div>
              </div>

              <div class="pv-ctl">
                <div class="pv-ctl__row">
                  <span class="pv-ctl__label-wrap">
                    <span class="pv-ctl__label">主题</span>
                    <span class="pv-ctl__hint">与顶栏同一 store，不设预览独立主题</span>
                  </span>
                </div>
                <SegmentedControl
                  items={THEME_ITEMS}
                  value={theme.mode}
                  onChange={theme.setMode}
                  ariaLabel="预览主题"
                  size="sm"
                  testId="pv-theme"
                />
              </div>
            </div>

            <div class="pv-ctl__group" data-testid="pv-group-material">
              <h3 class="pv-ctl__group-title">材质与回退</h3>

              <div class="pv-ctl">
                <span class="pv-ctl__label">卡片材质</span>
                <SegmentedControl
                  items={MATERIAL_ITEMS}
                  value={settings.cardMaterial}
                  onChange={(next) => patch({ cardMaterial: next })}
                  ariaLabel="卡片材质"
                  size="sm"
                  testId="pv-material"
                />
                <span class="pv-ctl__hint">
                  仅作用于卡片（导航材质固定，不随此变）· 柔光玻璃仅 wide
                  卡（≤1）真模糊，其余轻透近似
                </span>
              </div>

              <div class="pv-ctl">
                <div class="pv-ctl__row">
                  <span class="pv-ctl__label-wrap">
                    <span class="pv-ctl__label">强制实色</span>
                    <span class="pv-ctl__hint" data-testid="pv-fx-hint" data-fx-state={fxHintKey}>
                      {FX_HINT[fxHintKey]}
                    </span>
                  </span>
                  <Switch
                    checked={settings.fxFallback}
                    onChange={(next) => patch({ fxFallback: next })}
                    ariaLabel="强制实色回退"
                    testId="pv-fx-fallback"
                  />
                </div>
                {fxHintKey === 'performance' ? (
                  <Button variant="text" size="sm" testId="pv-fx-retry" onClick={fx.onRetryPerf}>
                    重试
                  </Button>
                ) : null}
              </div>
            </div>

            <div class="pv-ctl__group" data-testid="pv-group-quicklinks">
              <h3 class="pv-ctl__group-title">快捷入口</h3>

              <div class="pv-ctl">
                <div class="pv-ctl__row">
                  <span class="pv-ctl__label-wrap">
                    <span class="pv-ctl__label">显示快捷入口</span>
                    <span class="pv-ctl__hint">
                      控制「分区」浮层中的快捷入口（专栏 / 活动等 6 项）
                    </span>
                  </span>
                  <Switch
                    checked={settings.showQuickLinks}
                    onChange={(next) => patch({ showQuickLinks: next })}
                    ariaLabel="显示快捷入口"
                    testId="pv-show-quicklinks"
                  />
                </div>
              </div>
            </div>

            <div class="pv-ctl pv-ctl--reset">
              <Button
                variant="text"
                size="sm"
                icon="refresh"
                testId="pv-reset"
                onClick={handleReset}
              >
                重置为默认
              </Button>
            </div>
          </div>

          <div
            class="pv-pluma__pane"
            role="tabpanel"
            id="pv-tabpanel-account"
            data-testid="preview-pluma-panel-account"
            aria-labelledby="pv-tab-account"
            hidden={activeTab !== 'account'}
          >
            <div class="pv-ctl__group" data-testid="pv-account-card">
              <div class="pv-pluma__account">
                <span class="pv-pluma__avatar" aria-hidden="true">
                  {PREVIEW_USER.initial}
                </span>
                <span class="pv-ctl__label-wrap">
                  <span class="pv-pluma__name">{PREVIEW_USER.name}</span>
                  <span class="pv-ctl__hint">本地演示账号，不连接 Bilibili</span>
                </span>
                <span class="pv-status pv-status--neutral">演示数据</span>
              </div>
              <div class="pv-ctl">
                <div class="pv-pluma__kv">
                  <span>账号状态</span>
                  <span class="pv-status pv-status--neutral" data-testid="pv-account-status">
                    本地会话 · 模拟大会员
                  </span>
                </div>
              </div>
              <div class="pv-ctl">
                <div class="pv-pluma__kv">
                  <span>成长值</span>
                  <b data-testid="pv-account-growth">{`${PREVIEW_MEMBER.growth}（演示）`}</b>
                </div>
              </div>
              <div class="pv-ctl pv-ctl--reset">
                <Button
                  variant="text"
                  size="sm"
                  testId="pv-account-goto-display"
                  onClick={() => onTabChange('display')}
                >
                  外观设置见「显示」Tab
                </Button>
              </div>
              <p class="pv-pluma__note">
                本面板不连接真实账号，不读取、不显示、不保存任何凭据（Cookie / Token /
                密码）。所有数据均为本地演示。
              </p>
            </div>
          </div>

          <div
            class="pv-pluma__pane"
            role="tabpanel"
            id="pv-tabpanel-diag"
            data-testid="preview-pluma-panel-diag"
            aria-labelledby="pv-tab-diag"
            hidden={activeTab !== 'diag'}
          >
            <div class="pv-ctl__group" data-testid="pv-diag-list">
              <h3 class="pv-ctl__group-title">诊断（本地）</h3>
              <div class="pv-diag__row">
                <span>样式 Token</span>
                <span class="pv-status pv-status--success" data-testid="pv-diag-tokens">
                  正常（本地）
                </span>
              </div>
              <div class="pv-diag__row">
                <span>玻璃回退</span>
                <span
                  class={`pv-status pv-status--${diagFx.tone}`}
                  data-testid="pv-diag-fx"
                  data-state={diagFx.state}
                >
                  {diagFx.text}
                </span>
              </div>
              <div class="pv-diag__row">
                <span>主题</span>
                <span class="pv-status pv-status--neutral" data-testid="pv-diag-theme">
                  {`${THEME_RESOLVED_LABEL[theme.resolved]}（模式：${THEME_MODE_LABEL[theme.mode]}）`}
                </span>
              </div>
              <div class="pv-diag__row">
                <span>键盘可达</span>
                <span class="pv-status pv-status--success" data-testid="pv-diag-keyboard">
                  通过（本地检查）
                </span>
              </div>
              <div class="pv-diag__row">
                <span>网络与账号</span>
                <span class="pv-status pv-status--neutral" data-testid="pv-diag-network">
                  未连接（演示）
                </span>
              </div>
              <p class="pv-pluma__note">
                诊断项来自本地真实状态或固定演示值；本面板不发起任何网络请求。
              </p>
            </div>
          </div>
        </div>
      </div>
    </FloatingPanel>
  );
}
