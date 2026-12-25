/**
 * Preview 首页附属件（R6：Banner / Hub / Promo 已删除）：
 * - PreviewResultbar：结果计数 + 换一换（留在 .pv-content：顶栏 → 结果条 → 卡片）
 * - PreviewEdgeTools：边缘小工具（回到顶部 / 反馈；绝对定位在 #pv-root 右下，不进滚动流）
 */
import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Icon } from '@ui-kit/Icon';

export interface PreviewResultbarProps {
  countText: string;
  showCount: boolean;
  showShuffle: boolean;
  shuffleDisabled: boolean;
  shuffleLive: string;
  onShuffle(): void;
}

/**
 * 计数 + 换一换行（本地模拟）：count 左（role=status 原样）、换一换右（data-spin 自持 360ms）、
 * 另带 sr-only live 区播报结果。换一换只在 ready 且结果 >1 时可用。
 */
export function PreviewResultbar(props: PreviewResultbarProps): JSX.Element {
  const { countText, showCount, showShuffle, shuffleDisabled, shuffleLive, onShuffle } = props;
  const [spin, setSpin] = useState(false);
  const spinTimer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (spinTimer.current !== null) window.clearTimeout(spinTimer.current);
    },
    [],
  );

  const handleShuffle = (): void => {
    if (shuffleDisabled) return;
    onShuffle();
    setSpin(true);
    if (spinTimer.current !== null) window.clearTimeout(spinTimer.current);
    spinTimer.current = window.setTimeout(() => {
      spinTimer.current = null;
      setSpin(false);
    }, 360);
  };

  return (
    <div class="pv-resultbar" data-testid="preview-resultbar">
      {showCount ? (
        <p class="pv-count" role="status" aria-live="polite" data-testid="preview-result-count">
          {countText}
        </p>
      ) : (
        <span />
      )}
      {showShuffle ? (
        <button
          type="button"
          class="pv-shuffle"
          data-testid="preview-shuffle"
          data-spin={spin ? 'true' : undefined}
          disabled={shuffleDisabled}
          title={shuffleDisabled ? '当前结果不足 2 条' : undefined}
          aria-label="换一换（本地模拟重排当前结果）"
          onClick={handleShuffle}
        >
          <Icon name="refresh" size={16} class="pv-shuffle__icon" />
          换一换
        </button>
      ) : null}
      <span class="mx-sr-only" role="status" aria-live="polite" data-testid="preview-shuffle-live">
        {shuffleLive}
      </span>
    </div>
  );
}

export interface PreviewEdgeToolsProps {
  scrollRef: { current: HTMLElement | null };
  onFeedback(): void;
}

/**
 * 边缘小工具（P1；绝对定位在 #pv-root 右下，不进 .pv-content 滚动流，不是第二个面板）：
 * - 回到顶部：仅在 .pv-content scrollTop > 240 时显示（passive scroll + rAF 节流）；
 * - 反馈：点击 → 上层 Toast（本地模拟，不发起真实提交）。
 */
export function PreviewEdgeTools(props: PreviewEdgeToolsProps): JSX.Element {
  const { scrollRef, onFeedback } = props;
  const [showTop, setShowTop] = useState(false);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return undefined;
    let raf = 0;
    const measure = (): void => {
      raf = 0;
      setShowTop(el.scrollTop > 240);
    };
    const onScroll = (): void => {
      if (raf !== 0) return;
      raf = window.requestAnimationFrame(measure);
    };
    measure();
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      el.removeEventListener('scroll', onScroll);
      if (raf !== 0) window.cancelAnimationFrame(raf);
    };
  }, [scrollRef]);

  const backTop = (): void => {
    const el = scrollRef.current;
    if (!el) return;
    const reduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const motionOn = document.querySelector('#pv-root')?.getAttribute('data-pv-motion') === 'on';
    el.scrollTo({ top: 0, behavior: motionOn && !reduced ? 'smooth' : 'auto' });
  };

  return (
    <div class="pv-edge-tools" data-testid="preview-edge-tools">
      <button
        type="button"
        class="pv-edge-tool"
        data-testid="preview-back-top"
        aria-label="回到顶部"
        hidden={!showTop}
        onClick={backTop}
      >
        <Icon name="arrow-up" size={18} />
      </button>
      <button
        type="button"
        class="pv-edge-tool"
        data-testid="preview-feedback"
        aria-label="反馈"
        onClick={onFeedback}
      >
        <Icon name="message" size={18} />
      </button>
    </div>
  );
}
