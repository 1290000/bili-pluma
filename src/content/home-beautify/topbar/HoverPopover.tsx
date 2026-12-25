/**
 * `.pt-hoverpop` 壳：单例、`position: absolute` 相对 `.pt-nav`（top: calc(100% + 8px)），
 * `left` 由 JS 依 trigger 与 nav 的 `getBoundingClientRect()` 计算并 clamp 到 `[8, navW − popW − 8]`
 * （jsdom 全 0 时落到 left 8）。宽度按 `[data-kind]`（见 topbar-css.ts）。
 *
 * 鼠标进入浮层 → `onEnter`（取消关闭计时）；离开浮层 → `onLeave`（启动 150ms 关闭）。
 */
import type { JSX } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { HOVER_LABELS, type HoverAction } from '../hover-model';
import { renderHoverModel } from './hover-renderers';
import type { HoverState } from './useHoverIntent';

export interface HoverPopoverProps {
  hover: HoverState | null;
  navRef: { current: HTMLDivElement | null };
  onEnter(): void;
  onLeave(): void;
  /** 浮层内原站动作（tab 切换 / 文件夹切换 / 订阅 / 头像操作） */
  onAction?: ((action: HoverAction) => void) | undefined;
}

export function HoverPopover(props: HoverPopoverProps): JSX.Element {
  const { hover, navRef } = props;
  const popRef = useRef<HTMLDivElement>(null);
  const [left, setLeft] = useState(8);

  useLayoutEffect(() => {
    if (!hover) return;
    const pop = popRef.current;
    const nav = navRef.current;
    if (!pop || !nav) return;
    const navRect = nav.getBoundingClientRect();
    if (!(navRect.width > 0)) {
      setLeft(8);
      return;
    }
    const triggerRect = hover.trigger.getBoundingClientRect();
    const popWidth = pop.getBoundingClientRect().width || 320;
    const desired = triggerRect.left - navRect.left + (triggerRect.width - popWidth) / 2;
    const max = Math.max(8, navRect.width - popWidth - 8);
    const next = Math.round(Math.min(Math.max(desired, 8), max));
    setLeft(next);
  }, [hover]);

  return (
    <div
      class="pt-hoverpop"
      ref={popRef}
      hidden={hover === null}
      role="dialog"
      aria-modal="false"
      aria-label={hover ? HOVER_LABELS[hover.key] : '入口浮层'}
      data-kind={hover ? hover.model.kind : undefined}
      style={{ left: `${left}px` }}
      onPointerEnter={props.onEnter}
      onPointerLeave={props.onLeave}
    >
      {hover ? renderHoverModel(hover.model, props.onAction) : null}
    </div>
  );
}
