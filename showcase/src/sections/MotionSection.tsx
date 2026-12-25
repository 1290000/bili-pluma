import type { JSX } from 'preact';
import { useState } from 'preact/hooks';
import { readCssVar } from '../lib/theme';
import { IconButton } from '@ui-kit/Button';
import { SectionPage, ShowBlock } from '../ui/ShowBlock';

interface MotionDemoProps {
  title: string;
  spec: string;
  tokens: string;
  render: () => JSX.Element;
}

/** 单个动效 demo：参数标签 + 重播按钮（重挂载 keyed 帧，动画重跑）。 */
function MotionDemo(props: MotionDemoProps): JSX.Element {
  const [runKey, setRunKey] = useState(0);
  return (
    <article class="mo-demo">
      <header class="mo-demo__head">
        <div class="mo-demo__meta">
          <p class="mo-demo__title">{props.title}</p>
          <p class="mo-demo__spec">{props.spec}</p>
        </div>
        <IconButton
          icon="refresh"
          label={`重播：${props.title}`}
          variant="plain"
          size="sm"
          onClick={() => setRunKey((k) => k + 1)}
        />
      </header>
      <div class="mo-demo__stage">
        <div class="mo-demo__frame" key={runKey}>
          {props.render()}
        </div>
      </div>
      <code class="mo-demo__tokens">{props.tokens}</code>
    </article>
  );
}

const DURATION_ROWS: readonly { name: string; use: string }[] = [
  { name: '--mui-dur-instant', use: 'Tooltip fade / glass fadeIn' },
  { name: '--mui-dur-fast', use: 'hover / press / 菜单开合 / 主题过渡' },
  { name: '--mui-dur-base', use: 'Dialog 退出 / Tab 指示器 / Toast' },
  { name: '--mui-dur-slow', use: 'Dialog 进入 / scrim / 浮动面板展开' },
  { name: '--mui-dur-slower', use: 'BottomSheet 进入' },
  { name: '--mui-dur-skeleton', use: 'Skeleton 呼吸周期' },
];

const EASE_ROWS: readonly { name: string; use: string }[] = [
  { name: '--mui-ease-out', use: '退出 / 收起默认' },
  { name: '--mui-ease-in', use: '加速进入' },
  { name: '--mui-ease-sine-out', use: '≈ SinOut' },
  { name: '--mui-ease-spring', use: '弱过冲（≤6%）' },
  { name: '--mui-ease-sheet', use: 'BottomSheet / 拖拽结算' },
  { name: '--mui-ease-linear', use: 'Tab 指示器 / Spinner' },
];

const SHAPE_ROWS: readonly { name: string; use: string }[] = [
  { name: '--mui-press-scale', use: '按钮按压' },
  { name: '--mui-press-scale-sm', use: '小面积按压' },
  { name: '--mui-press-scale-fab', use: 'FAB 按压' },
  { name: '--mui-slider-thumb-scale', use: '滑块拇指 hover / 拖拽' },
  { name: '--mui-card-hover-lift', use: 'Preview 卡片 hover 抬升' },
];

const PRINCIPLES: readonly { title: string; body: string }[] = [
  {
    title: '只引令牌',
    body: '时长与缓动全部来自 --mui-dur-* / --mui-ease-*；禁止在组件里写 200ms 之类的字面量（连续循环的 Spinner / 不定进度除外，已用媒体查询门控）。',
  },
  {
    title: '轻盈而短',
    body: '入场 ≤ 380ms（Dialog 300ms、BottomSheet 380ms），hover / press ≤ 150ms；过冲 ≤ 6%（--mui-ease-spring 1.06）。',
  },
  {
    title: '不做装饰性循环',
    body: '除加载指示（Spinner / 不定进度 / Skeleton 呼吸）外不使用无限循环动画；不做弹跳、抖动、光晕。',
  },
  {
    title: 'reduced-motion 优先',
    body: 'OS 开启「减少动态效果」时，tokens.css 把全部时长 token 归零、形变常量归 1 —— 所有组件零改动即瞬时完成。',
  },
  {
    title: 'Preview 动效开关',
    body: '#pv-root[data-pv-motion="off"] 子树用 !important 强制 transition-duration: 0s 与 animation: none，是额外约束而不是替代。',
  },
];

export function MotionSection(): JSX.Element {
  return (
    <SectionPage
      id="motion"
      eyebrow="Foundations · 动效"
      title="Motion"
      lead="MIUIX 的动效是「轻、短、可用于解释层级」：指针反馈 150ms，浮层进出 200–380ms，缓动默认减速（ease-out）与弱过冲（spring ≤6%）。每一类都可重播，参数标签给出人类可读值与令牌名。"
    >
      <ShowBlock
        id="motion-demos"
        eyebrow="Motion · 9 类"
        title="9 类动效（可重播）"
        description="点击每张卡右上角的刷新图标，演示元素会重新挂载并重跑一次动画。"
        tokens={[
          '--mui-dur-fast',
          '--mui-dur-base',
          '--mui-dur-slow',
          '--mui-ease-out',
          '--mui-ease-spring',
        ]}
      >
        <div class="mo-grid">
          <MotionDemo
            title="Hover"
            spec="overlay 透明度 0 → 1 → 0 · 300ms"
            tokens="--mui-dur-slow / --mui-ease-out / --mui-color-overlay-hover"
            render={() => <span class="mo-hover">Hover 反馈</span>}
          />
          <MotionDemo
            title="Press"
            spec="scale 1 → 0.96 → 1 · 150ms"
            tokens="--mui-dur-fast / --mui-ease-out"
            render={() => <span class="mo-press">Press</span>}
          />
          <MotionDemo
            title="Scale"
            spec="scale 0.92 → 1 + fade · 200ms"
            tokens="--mui-dur-base / --mui-ease-spring"
            render={() => <span class="mo-scale">Scale In</span>}
          />
          <MotionDemo
            title="Fade"
            spec="opacity 0 → 1 · 200ms"
            tokens="--mui-dur-base / --mui-ease-out"
            render={() => <span class="mo-fade">Fade In</span>}
          />
          <MotionDemo
            title="Expand"
            spec="scaleY 0.6 → 1 + opacity + clip · 300ms"
            tokens="--mui-dur-slow / --mui-ease-spring"
            render={() => <span class="mo-expand">Expand</span>}
          />
          <MotionDemo
            title="Collapse"
            spec="反向收起 · 150ms"
            tokens="--mui-dur-fast / --mui-ease-out"
            render={() => <span class="mo-collapse">Collapse</span>}
          />
          <MotionDemo
            title="Slide"
            spec="translateX(-16px) → 0 + fade · 250ms"
            tokens="--mui-dur-slow / --mui-ease-out"
            render={() => <span class="mo-slide">Slide In</span>}
          />
          <MotionDemo
            title="Dialog Transition"
            spec="scale 0.94 → 1 + scrim · 300ms spring"
            tokens="mx-dialog-in / mx-scrim-in · --mui-dur-slow / --mui-ease-spring"
            render={() => (
              <span class="mo-dialog">
                <span class="mo-dialog__scrim" aria-hidden="true" />
                <span class="mo-dialog__panel">Dialog</span>
              </span>
            )}
          />
          <MotionDemo
            title="Floating Panel Transition"
            spec="scale 0.96 → 1 + fade · 300ms spring"
            tokens="mx-float-in · --mui-dur-slow / --mui-ease-spring"
            render={() => <span class="mo-float">Floating</span>}
          />
        </div>
      </ShowBlock>

      <ShowBlock
        id="motion-tokens"
        eyebrow="Motion · Token 表"
        title="时长 / 缓动 / 形变常量"
        description="数值从 tokens.css 实时读回；reduced-motion 时前 6 项时长归零，形变常量归 1。"
        tokens={['--mui-dur-instant', '--mui-dur-slow', '--mui-ease-spring']}
      >
        <div class="mo-tables">
          <div class="mo-table-wrap">
            <p class="mo-table__caption">时长（6）</p>
            <table class="mo-table">
              <thead>
                <tr>
                  <th scope="col">Token</th>
                  <th scope="col">值</th>
                  <th scope="col">用途</th>
                </tr>
              </thead>
              <tbody>
                {DURATION_ROWS.map((row) => (
                  <tr key={row.name}>
                    <td>
                      <code>{row.name}</code>
                    </td>
                    <td class="mo-table__num">{readCssVar(row.name)}</td>
                    <td>{row.use}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div class="mo-table-wrap">
            <p class="mo-table__caption">缓动（6）</p>
            <table class="mo-table">
              <thead>
                <tr>
                  <th scope="col">Token</th>
                  <th scope="col">值</th>
                  <th scope="col">用途</th>
                </tr>
              </thead>
              <tbody>
                {EASE_ROWS.map((row) => (
                  <tr key={row.name}>
                    <td>
                      <code>{row.name}</code>
                    </td>
                    <td class="mo-table__num mo-table__num--wide">{readCssVar(row.name)}</td>
                    <td>{row.use}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <ul class="mo-shapes">
          {SHAPE_ROWS.map((row) => (
            <li class="mo-shapes__item" key={row.name}>
              <code>{row.name}</code>
              <span class="mo-shapes__value">{readCssVar(row.name)}</span>
              <span class="mo-shapes__use">{row.use}</span>
            </li>
          ))}
        </ul>
      </ShowBlock>

      <ShowBlock
        id="motion-rules"
        eyebrow="Motion · 原则"
        title="原则、禁止项与 reduced-motion"
        description="动效规范同时约束刚写的组件与后续首页美化。"
        tokens={['--mui-dur-fast', '--mui-ease-spring', '--mui-card-hover-lift']}
        note="html[data-motion='off'] 是调试 / QA 逃生舱：DevTools 手动设置即可让全站瞬时，不绑定任何 UI。"
      >
        <ul class="mo-rules">
          {PRINCIPLES.map((rule, index) => (
            <li class="mo-rules__item" key={rule.title}>
              <span class="mo-rules__no">{index + 1}</span>
              <div class="mo-rules__body">
                <p class="mo-rules__title">{rule.title}</p>
                <p class="mo-rules__text">{rule.body}</p>
              </div>
            </li>
          ))}
        </ul>
      </ShowBlock>
    </SectionPage>
  );
}
