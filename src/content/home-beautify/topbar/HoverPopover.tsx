/**
 * `.pt-hoverpop` 壳：单例、`position: absolute` 相对 `.pt-nav`（top: calc(100% + 8px)），
 * `left` 由 `computeAnchoredLeft` 计算：尽量水平居中于触发按钮，仅左右放不下时 clamp 到视口内。
 * 首帧宽度未稳时下一帧复算一次。宽度按 `[data-kind]`（见 topbar-css.ts）。
 *
 * 鼠标进入浮层 → `onEnter`（取消关闭计时）；离开浮层 → `onLeave`（启动 150ms 关闭）。
 * 动态浮层滚动到底 → `onLoadMore`（向隐藏原站派发 scroll 加载更多历史动态）。
 */
import type { JSX } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { HOVER_LABELS, type HoverAction } from '../hover-model';
import { computeAnchoredLeft } from './anchor';
import { renderHoverModel } from './hover-renderers';
import type { HoverState } from './useHoverIntent';

export interface HoverPopoverProps {
  hover: HoverState | null;
  navRef: { current: HTMLDivElement | null };
  onEnter(): void;
  onLeave(): void;
  /** 浮层内原站动作（tab 切换 / 文件夹切换 / 订阅 / 头像操作） */
  onAction?: ((action: HoverAction) => void) | undefined;
  /** 动态浮层下滑加载更多 */
  onLoadMore?: (() => void) | undefined;
}

export function HoverPopover(props: HoverPopoverProps): JSX.Element {
  const { hover, navRef } = props;
  const popRef = useRef<HTMLDivElement>(null);
  const [left, setLeft] = useState(8);
  const prevFavFolderRef = useRef<number | null>(null);
  const prevHistoryTabRef = useRef<number | null>(null);

  useLayoutEffect(() => {
    if (!hover) {
      prevFavFolderRef.current = null;
      prevHistoryTabRef.current = null;
      return;
    }
    if (hover.key === 'fav' && hover.model.kind === 'favPanel') {
      const activeIndex = hover.model.folders.findIndex((folder) => folder.active === true);
      const prev = prevFavFolderRef.current;
      if (prev !== null && prev !== activeIndex) {
        const videos = popRef.current?.querySelector<HTMLElement>('.pt-hp-favvideos');
        if (videos) videos.scrollTop = 0;
      }
      prevFavFolderRef.current = activeIndex;
    } else {
      prevFavFolderRef.current = null;
    }
    if (hover.key === 'history' && hover.model.kind === 'historyList') {
      const activeTab = hover.model.activeTab ?? 0;
      const prev = prevHistoryTabRef.current;
      if (prev !== null && prev !== activeTab) {
        if (popRef.current) popRef.current.scrollTop = 0;
      }
      prevHistoryTabRef.current = activeTab;
    } else {
      prevHistoryTabRef.current = null;
    }
  }, [hover]);

  useLayoutEffect(() => {
    if (!hover) return;
    const pop = popRef.current;
    const nav = navRef.current;
    if (!pop || !nav) return;

    const compute = (): void => {
      setLeft(computeAnchoredLeft(nav, hover.trigger, pop));
    };

    compute();
    // 首帧 hidden → 可见时宽度可能尚未按 [data-kind] 落定，下一帧用真实宽度复算
    const raf = requestAnimationFrame(compute);
    return () => cancelAnimationFrame(raf);
    // ADR 0074：只在打开 / 换入口（key / trigger 变化）时重算锚点；
    // 浮层内切收藏夹 / 历史 tab 只换内容、宽度档不变，避免每次提交都读写布局。
  }, [hover?.key, hover?.trigger]);

  function handleScroll(ev: JSX.TargetedEvent<HTMLDivElement>): void {
    if (!hover || hover.key !== 'dynamic' || !props.onLoadMore) return;
    const el = ev.currentTarget;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 80) props.onLoadMore();
  }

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
      onScroll={handleScroll}
    >
      {hover ? renderHoverModel(hover.model, props.onAction) : null}
    </div>
  );
}
