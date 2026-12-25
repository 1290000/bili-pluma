import type { JSX } from 'preact';
import { useState } from 'preact/hooks';
import { showToast } from '@ui-kit/lib/toast';
import { Checkbox, Radio, Slider, Switch } from '@ui-kit/Selection';
import { Select } from '@ui-kit/Menu';
import type { SegmentedItem } from '@ui-kit/SegmentedControl';
import { SegmentedControl } from '@ui-kit/SegmentedControl';
import { SectionPage, ShowBlock } from '../ui/ShowBlock';

type DensityMode = 'a' | 'b' | 'c';

const SEGMENT_ITEMS: readonly SegmentedItem<DensityMode>[] = [
  { value: 'a', label: '卡片', icon: 'card' },
  { value: 'b', label: '列表', icon: 'list' },
  { value: 'c', label: '紧凑', icon: 'grid' },
];

const RADIO_OPTIONS: readonly {
  value: string;
  label: string;
  testId: string;
  disabled?: boolean;
}[] = [
  { value: 'a', label: '跟随系统', testId: 'radio-a' },
  { value: 'b', label: '始终浅色', testId: 'radio-b' },
  { value: 'c', label: '深色（禁用）', testId: 'radio-disabled', disabled: true },
];

const QUALITY_OPTIONS = [
  { value: 'auto', label: '自动（跟随网络）', icon: 'sparkle' as const },
  { value: 'high', label: '高帧率 120fps', icon: 'play' as const },
  { value: 'balanced', label: '均衡', icon: 'sliders' as const },
  { value: 'saver', label: '省电', icon: 'shield' as const },
];

export function SelectionSection(): JSX.Element {
  const [switchOn, setSwitchOn] = useState(true);
  const [switchDisabled, setSwitchDisabled] = useState(true);
  const [checked, setChecked] = useState(true);
  const [radioValue, setRadioValue] = useState('a');
  const [radius, setRadius] = useState(16);
  const [volume, setVolume] = useState(60);
  const [density, setDensity] = useState<DensityMode>('b');
  const [quality, setQuality] = useState('auto');

  const onRadioGroupKeyDown = (event: JSX.TargetedKeyboardEvent<HTMLDivElement>): void => {
    if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    const enabled = RADIO_OPTIONS.filter((option) => option.disabled !== true);
    if (enabled.length === 0) return;
    const currentIndex = enabled.findIndex((option) => option.value === radioValue);
    const delta = event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 1;
    const nextIndex = (Math.max(0, currentIndex) + delta + enabled.length) % enabled.length;
    const next = enabled[nextIndex];
    if (!next) return;
    setRadioValue(next.value);
    const root = event.currentTarget;
    const target = root.querySelector<HTMLElement>(`[data-testid="${next.testId}"]`);
    target?.focus({ preventScroll: true });
  };

  const radioLabel = RADIO_OPTIONS.find((option) => option.value === radioValue)?.label ?? '';

  return (
    <SectionPage
      id="selection"
      eyebrow="Components · 选择"
      title="Selection Controls"
      lead="Switch / Checkbox / Radio / Slider / Segmented Control / Select 六种选择控件，全部真实可操作：点击或键盘 Space 切换、方向键选择、拖动滑块、锚定下拉。桌面命中区 ≥ 40px，视觉尺寸保持 MIUIX 的 26–49px 比例。"
    >
      <ShowBlock
        id="selection-toggles"
        eyebrow="Selection · 开关与勾选"
        title="Switch / Checkbox / Radio"
        description="Switch 49×28（拇指位移 21px）、Checkbox 26×26、Radio 26×26（选中 8px primary 环 + 白心）；Radio 组支持方向键切换。"
        tokens={[
          '--mui-size-switch-w',
          '--mui-size-switch-travel',
          '--mui-size-checkbox',
          '--mui-size-radio',
          '--mui-color-primary',
          '--mui-color-secondary',
        ]}
      >
        <div class="sel-grid">
          <div class="sel-card">
            <p class="sel-card__title">Switch · 49×28</p>
            <div class="mx-demo-col">
              <Switch
                checked={switchOn}
                onChange={(next) => {
                  setSwitchOn(next);
                  showToast({
                    message: `MIUIX 卡片风格：${next ? '已开启' : '已关闭'}`,
                    kind: 'info',
                    durationMs: 2000,
                  });
                }}
                label="启用 MIUIX 风格卡片"
                testId="switch-basic"
              />
              <Switch
                checked={switchDisabled}
                onChange={setSwitchDisabled}
                label="禁用态（开）"
                testId="switch-disabled"
                disabled
              />
            </div>
            <p class="sel-card__readout">
              aria-checked = <code>{String(switchOn)}</code>
            </p>
          </div>
          <div class="sel-card">
            <p class="sel-card__title">Checkbox · 26×26</p>
            <div class="mx-demo-col">
              <Checkbox
                checked={checked}
                onChange={setChecked}
                label="记住我的选择"
                testId="checkbox-basic"
              />
              <Checkbox checked disabled onChange={() => undefined} label="禁用态（已选）" />
            </div>
            <p class="sel-card__readout">
              aria-checked = <code>{String(checked)}</code>
            </p>
          </div>
          <div class="sel-card">
            <p class="sel-card__title">Radio · 26×26</p>
            <div
              class="sel-radios"
              role="radiogroup"
              aria-label="主题偏好"
              data-testid="radio-group"
              onKeyDown={onRadioGroupKeyDown}
            >
              {RADIO_OPTIONS.map((option) => (
                <Radio
                  key={option.value}
                  name="theme-pref"
                  value={option.value}
                  checked={radioValue === option.value}
                  onChange={setRadioValue}
                  label={option.label}
                  disabled={option.disabled === true}
                  testId={option.testId}
                />
              ))}
            </div>
            <p class="sel-card__readout">
              selected = <code>{radioLabel}</code>
            </p>
          </div>
        </div>
      </ShowBlock>

      <ShowBlock
        id="selection-slider"
        eyebrow="Selection · 滑块"
        title="Slider · 指针拖动与完整键盘"
        description="role=slider + aria-valuenow/min/max/valuetext；鼠标可在轨道任意位置按下拖动（pointer capture），聚焦后 ←→ 步进 1、PageUp/Down 步进 10、Home/End 到端点。"
        tokens={[
          '--mui-size-slider-h',
          '--mui-size-slider-thumb',
          '--mui-slider-thumb-scale',
          '--mui-color-slider-track',
          '--mui-color-primary',
        ]}
      >
        <div class="sel-sliders">
          <Slider
            label="卡片圆角（0–24px）"
            value={radius}
            min={0}
            max={24}
            step={1}
            onChange={setRadius}
            showValue
            formatValue={(v) => `${v}px`}
            testId="slider-basic"
            ariaLabel="卡片圆角"
          />
          <Slider
            label="音量（0–100）"
            value={volume}
            min={0}
            max={100}
            step={5}
            onChange={setVolume}
            showValue
            formatValue={(v) => `${v}%`}
            testId="slider-volume"
            ariaLabel="音量"
          />
          <Slider
            label="禁用态"
            value={35}
            min={0}
            max={100}
            step={5}
            onChange={() => undefined}
            showValue
            formatValue={(v) => `${v}%`}
            disabled
            ariaLabel="禁用滑块"
          />
        </div>
      </ShowBlock>

      <ShowBlock
        id="selection-segmented-select"
        eyebrow="Selection · 分段与下拉"
        title="Segmented Control 与 Select"
        description="Segmented：radiogroup + 滑动指示器（200ms 位移）；Select：combobox 触发器 + 锚定 Popover(listbox)，宽度与触发器一致，空间不足自动向上翻。"
        tokens={[
          '--mui-radius-full',
          '--mui-color-surface-elevated',
          '--mui-color-surface',
          '--mui-dur-base',
          '--mui-z-popover',
        ]}
      >
        <div class="sel-pair">
          <div class="sel-card">
            <p class="sel-card__title">Segmented Control</p>
            <SegmentedControl
              items={SEGMENT_ITEMS}
              value={density}
              onChange={setDensity}
              ariaLabel="列表密度"
              testId="segmented-basic"
            />
            <p class="sel-card__readout">
              selected = <code>{density}</code>（
              {SEGMENT_ITEMS.find((i) => i.value === density)?.label}）
            </p>
            <p class="sel-card__sub">禁用态（disabled）</p>
            <SegmentedControl
              items={SEGMENT_ITEMS}
              value="b"
              onChange={() => undefined}
              ariaLabel="禁用列表密度"
              size="sm"
              disabled
              testId="segmented-disabled"
            />
          </div>
          <div class="sel-card">
            <p class="sel-card__title">Select · combobox + listbox</p>
            <Select
              label="播放策略"
              value={quality}
              options={QUALITY_OPTIONS}
              onChange={(next) => {
                setQuality(next);
                showToast({
                  message: `播放策略：${QUALITY_OPTIONS.find((o) => o.value === next)?.label ?? next}`,
                  kind: 'info',
                  durationMs: 2000,
                });
              }}
              testId="select-trigger"
            />
            <p class="sel-card__readout">
              selected = <code>{quality}</code>
            </p>
          </div>
          <div class="sel-card">
            <p class="sel-card__title">Select · 禁用态</p>
            <Select
              label="已锁定策略"
              value="balanced"
              options={QUALITY_OPTIONS}
              onChange={() => undefined}
              disabled
              testId="select-disabled"
            />
            <p class="sel-card__readout">触发器 disabled · 不响应点击与键盘</p>
          </div>
        </div>
      </ShowBlock>
    </SectionPage>
  );
}
