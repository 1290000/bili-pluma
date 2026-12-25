/**
 * 「美化」Tab —— Preact 试点（B-lite T03，ADR 0056 §6.2）。
 *
 * ## DOM 契约与旧 `tabs.ts#beautifyTab` **逐字一致**
 *
 * 旧实现用 `dom.ts` 的 `switchRow` / `sliderRow` 拼 DOM；这里用 Preact 组件产出**同一份结构**：
 * - `label.row`（或 `label.row.dim`）> `span.row-label`（`span` 文案 + 可选 `span.row-hint`）
 *   + `span.switch(.on/.busy)` > `input[type=checkbox]` + `span.knob`；
 * - `div.row.slider-row(.dim)` > `span.row-label` + `span.slider-box` > `input[type=range].slider-input`
 *   + `output.slider-value`；
 * - 恢复默认：`button.acct-btn.ghost[type=button]`。
 * 所以 `panel-beautify-tab.test.ts` 的 25+ 条断言**零改动**即可通过。
 *
 * ## 事件语义（照 `dom.ts` 的硬约定）
 *
 * | 事件 | 行为 |
 * | --- | --- |
 * | 整行 `click` | `stopPropagation()`（面板浮在 B站 页面上，点击不许冒到页面） |
 * | 开关 `change` | `stopPropagation()` → `onToggle(checked)` |
 * | 滑块 `input`（拖动中） | 只更新本地 `value` state（**不写存储**）；`output` 文本由 state 渲染 |
 * | 滑块 `change`（松手 / 键盘） | `stopPropagation()` → `onChange(value)` → 编排层写存储 |
 * | 恢复默认 `click` | `stopPropagation()` + `preventDefault()` → `onReset()` |
 *
 * ## 滑块受控（P4 修复）
 * 旧实现 `onInput` 用 ref 直改 `output.textContent`，Preact 的 vnode 仍指向被丢弃的文本节点 →
 * 「恢复默认」把 props 改回 16 时 `<output>` 仍显示旧值（QA 实测 8px）。现改为本地 state：
 * `useState(value)` + `useLayoutEffect(() => setLocal(value), [value])`（提交时同步，避免首帧 rAF
 * 之前拖动被初始值回写），`input.value` 与 `output` 文本都由 state 渲染 —— props 更新（含恢复默认）会同步回显。
 *
 * ## 总开关关着时：4 个子控件 `disabled` + 整行 `dim`，**值保留**
 *
 * 关掉总开关不等于丢参数（与旧实现同一条纪律）。总开关本身永远可点。
 */
import type { JSX } from 'preact';
import { useLayoutEffect, useState } from 'preact/hooks';
import type { HomeBeautifySettings } from '@shared/types/home-beautify';

export interface BeautifyTabProps {
  /** 总开关（`homeBeautifyEnabled`） */
  enabled: boolean;
  /** 4 个参数（已归一化） */
  settings: HomeBeautifySettings;
  onToggleEnabled(next: boolean): void;
  onPatch(patch: Partial<HomeBeautifySettings>): void;
  onReset(): void;
}

interface SwitchRowProps {
  label: string;
  hint?: string | undefined;
  checked: boolean;
  disabled?: boolean | undefined;
  dim?: boolean | undefined;
  onToggle(next: boolean): void;
}

/** 一行「标签 + 开关」（DOM 同 `dom.ts#switchRow`） */
function SwitchRow(props: SwitchRowProps): JSX.Element {
  const { label, hint, checked, disabled, dim, onToggle } = props;
  return (
    <label class={dim ? 'row dim' : 'row'} onClick={(ev) => ev.stopPropagation()}>
      <span class="row-label">
        <span>{label}</span>
        {hint ? <span class="row-hint">{hint}</span> : null}
      </span>
      <span class={`switch${checked ? ' on' : ''}${disabled ? ' busy' : ''}`}>
        <input
          type="checkbox"
          checked={checked}
          disabled={disabled === true}
          onChange={(ev) => {
            ev.stopPropagation();
            onToggle(ev.currentTarget.checked);
          }}
        />
        <span class="knob" />
      </span>
    </label>
  );
}

interface SliderRowProps {
  label: string;
  hint?: string | undefined;
  value: number;
  min: number;
  max: number;
  step: number;
  format(v: number): string;
  disabled?: boolean | undefined;
  dim?: boolean | undefined;
  onChange(v: number): void;
}

/** 一行「标签 + 滑块 + 数值」（DOM 同 `dom.ts#sliderRow`；受控：本地 state 跟 props 同步） */
function SliderRow(props: SliderRowProps): JSX.Element {
  const { label, hint, value, min, max, step, format, disabled, dim, onChange } = props;
  const [local, setLocal] = useState(value);
  // props 变化（恢复默认 / 其它入口改设置）→ 提交时同步回显
  useLayoutEffect(() => {
    setLocal(value);
  }, [value]);
  return (
    <div
      class={dim ? 'row slider-row dim' : 'row slider-row'}
      onClick={(ev) => ev.stopPropagation()}
    >
      <span class="row-label">
        <span>{label}</span>
        {hint ? <span class="row-hint">{hint}</span> : null}
      </span>
      <span class="slider-box">
        <input
          type="range"
          class="slider-input"
          min={String(min)}
          max={String(max)}
          step={String(step)}
          value={String(local)}
          disabled={disabled === true}
          aria-label={label}
          onInput={(ev) => {
            ev.stopPropagation();
            // 拖动中：只更新本地 state（output 文本由 state 渲染；不写存储）
            setLocal(Number(ev.currentTarget.value));
          }}
          onChange={(ev) => {
            ev.stopPropagation();
            onChange(Number(ev.currentTarget.value));
          }}
        />
        <output class="slider-value">{format(local)}</output>
      </span>
    </div>
  );
}

export function BeautifyTab(props: BeautifyTabProps): JSX.Element {
  const { enabled, settings } = props;
  const off = !enabled;
  return (
    <>
      {/* ① 总开关（永远可点） */}
      <SwitchRow
        label="美化"
        hint="在 B站首页、搜索结果页、视频播放页、个人空间、动态（首页 / 详情）、历史记录、直播播放页与消息中心生效"
        checked={enabled}
        onToggle={props.onToggleEnabled}
      />
      {/* ② 卡片圆角（0–24px） */}
      <SliderRow
        label="卡片圆角"
        hint="圆角 0–24px · 封面 = 卡片 −4px"
        value={settings.cardRadius}
        min={0}
        max={24}
        step={1}
        format={(v) => `${v}px`}
        disabled={off}
        dim={off}
        onChange={(v) => props.onPatch({ cardRadius: v })}
      />
      {/* ③ 背景透明度（0–100%） */}
      <SliderRow
        label="背景透明度"
        hint="100 不透出壁纸，越低壁纸越明显"
        value={settings.bgAlpha}
        min={0}
        max={100}
        step={1}
        format={(v) => `${v}%`}
        disabled={off}
        dim={off}
        onChange={(v) => props.onPatch({ bgAlpha: v })}
      />
      {/* ④ 悬浮效果 */}
      <SwitchRow
        label="悬浮效果"
        hint="卡片悬停抬升与阴影"
        checked={settings.hoverFx}
        disabled={off}
        dim={off}
        onToggle={(next) => props.onPatch({ hoverFx: next })}
      />
      {/* ⑤ 动效 */}
      <SwitchRow
        label="动效"
        hint="关闭后过渡立即停止"
        checked={settings.motion}
        disabled={off}
        dim={off}
        onToggle={(next) => props.onPatch({ motion: next })}
      />
      {/* ⑥ 恢复默认（只重置 4 个参数，不改总开关） */}
      <button
        class="acct-btn ghost"
        type="button"
        disabled={off}
        onClick={(ev) => {
          ev.stopPropagation();
          ev.preventDefault();
          props.onReset();
        }}
      >
        恢复默认
      </button>
    </>
  );
}
