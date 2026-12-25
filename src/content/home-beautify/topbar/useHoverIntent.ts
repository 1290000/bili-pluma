/**
 * hover intent（250ms 开 / 150ms 关）：
 * - `enter(key, trigger)`：清关闭计时；同 key 已开 → 无操作；换 key → 先关旧的；
 *   250ms 后调 `onBeforeOpen()`（互斥：关 `.pt-popover`）→ `triggerHover` →
 *   `extractHoverPanel ?? genericListFromVpop ?? fallbackModel`；失败/超时 → `fallbackModel` + `warn`；
 * - `leave(key)`：还在等待（未满 250ms）→ 取消（**不触发请求**）；已开 → 150ms 后关；
 * - 浮层自身 `pointerenter` → `cancelClose()`；`pointerleave` → `leave(key)`；
 * - `close()`：立即关（Esc / 外点 / 打开分区浮层 / setData）；
 * - 卸载（destroy）时清 timer 并置 disposed（迟到的异步结果不再 setState）。
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { extractHoverPanel, fallbackModel, genericListFromVpop } from '../hover-extract';
import {
  isEmptyHoverModel,
  type HoverAction,
  type HoverKey,
  type HoverPanelModel,
} from '../hover-model';
import {
  HOVER_CLOSE_DELAY,
  HOVER_OPEN_DELAY,
  HOVER_WAIT_MS,
  triggerHover,
  triggerHoverAction,
} from '../hover-proxy';

export interface HoverState {
  key: HoverKey;
  model: HoverPanelModel;
  trigger: HTMLElement;
}

export interface UseHoverIntentOptions {
  doc: Document;
  warn?: ((message: string) => void) | undefined;
  /** 打开 hover 浮层之前调用（互斥：关 `.pt-popover`） */
  onBeforeOpen?: (() => void) | undefined;
}

export interface HoverIntent {
  hover: HoverState | null;
  enter(key: HoverKey, trigger: HTMLElement): void;
  leave(key: HoverKey): void;
  cancelClose(): void;
  close(): void;
  /** 执行浮层内的原站动作（tab 切换 / 文件夹切换 / 订阅 / 头像操作）并刷新模型 */
  runAction(action: HoverAction): void;
}

interface TimerState {
  hover: HoverState | null;
  openTimer: ReturnType<typeof setTimeout> | null;
  closeTimer: ReturnType<typeof setTimeout> | null;
  pendingKey: HoverKey | null;
  /** 鼠标当前停在哪个入口上（用于丢弃「已离开但请求还在飞」的结果） */
  activeKey: HoverKey | null;
  disposed: boolean;
}

export function useHoverIntent(options: UseHoverIntentOptions): HoverIntent {
  const optsRef = useRef(options);
  optsRef.current = options;
  const [hover, setHover] = useState<HoverState | null>(null);
  const stateRef = useRef<TimerState>({
    hover: null,
    openTimer: null,
    closeTimer: null,
    pendingKey: null,
    activeKey: null,
    disposed: false,
  });

  function commit(next: HoverState | null): void {
    stateRef.current.hover = next;
    setHover(next);
  }

  function clearOpen(): void {
    const s = stateRef.current;
    if (s.openTimer !== null) {
      clearTimeout(s.openTimer);
      s.openTimer = null;
    }
    s.pendingKey = null;
  }

  function clearClose(): void {
    const s = stateRef.current;
    if (s.closeTimer !== null) {
      clearTimeout(s.closeTimer);
      s.closeTimer = null;
    }
  }

  function close(): void {
    const s = stateRef.current;
    clearOpen();
    clearClose();
    s.activeKey = null;
    if (s.hover !== null) commit(null);
  }

  function enter(key: HoverKey, trigger: HTMLElement): void {
    const s = stateRef.current;
    if (s.disposed) return;
    clearClose();
    s.activeKey = key;
    if (s.hover && s.hover.key === key) return;
    if (s.hover) commit(null);
    if (s.pendingKey === key && s.openTimer !== null) return;
    clearOpen();
    s.pendingKey = key;
    s.openTimer = setTimeout(() => {
      s.openTimer = null;
      s.pendingKey = null;
      if (s.disposed) return;
      try {
        optsRef.current.onBeforeOpen?.();
      } catch {
        // 互斥回调抛错也不能影响浮层
      }
      const { doc, warn } = optsRef.current;
      void triggerHover(doc, key, { timeoutMs: HOVER_WAIT_MS }).then((vpop) => {
        if (s.disposed || s.activeKey !== key) return;
        let model: HoverPanelModel | null = null;
        if (vpop) {
          const extracted = extractHoverPanel(key, vpop);
          if (extracted && !isEmptyHoverModel(extracted)) model = extracted;
          else model = genericListFromVpop(vpop);
        }
        let degraded = false;
        if (!model || isEmptyHoverModel(model)) {
          model = fallbackModel(key);
          degraded = true;
        }
        if (degraded) {
          try {
            warn?.(`[pluma] 首页美化：${key} hover 浮层降级`);
          } catch {
            // 警告出口抛错忽略
          }
        }
        if (!model || isEmptyHoverModel(model)) return;
        commit({ key, model, trigger });
      });
    }, HOVER_OPEN_DELAY);
  }

  function leave(key: HoverKey): void {
    const s = stateRef.current;
    if (s.disposed) return;
    if (s.activeKey === key) s.activeKey = null;
    if (s.pendingKey === key) {
      clearOpen();
      return;
    }
    if (!s.hover || s.hover.key !== key) return;
    clearClose();
    s.closeTimer = setTimeout(() => {
      s.closeTimer = null;
      if (s.disposed) return;
      if (s.hover && s.hover.key === key) commit(null);
    }, HOVER_CLOSE_DELAY);
  }

  function cancelClose(): void {
    clearClose();
  }

  /**
   * 执行浮层内的原站动作（点击隐藏 vpop 的对应节点），等原站处理完后重新提取模型并刷新浮层：
   * - 期间浮层保持打开（`activeKey` 仍为当前 key）；
   * - 结果为空 / 已关闭 / 已销毁 → 保持旧模型不闪空。
   */
  function runAction(action: HoverAction): void {
    const s = stateRef.current;
    const current = s.hover;
    if (!current || s.disposed) return;
    const key = current.key;
    void triggerHoverAction(optsRef.current.doc, key, action).then((vpop) => {
      if (s.disposed || !s.hover || s.hover.key !== key || !vpop) return;
      const extracted = extractHoverPanel(key, vpop);
      let model: HoverPanelModel | null =
        extracted && !isEmptyHoverModel(extracted) ? extracted : null;
      if (!model) model = genericListFromVpop(vpop);
      if (model && !isEmptyHoverModel(model)) {
        const latest = s.hover;
        if (latest && latest.key === key) commit({ key, model, trigger: latest.trigger });
      }
    });
  }

  useEffect(() => {
    const s = stateRef.current;
    return () => {
      s.disposed = true;
      if (s.openTimer !== null) clearTimeout(s.openTimer);
      if (s.closeTimer !== null) clearTimeout(s.closeTimer);
      s.openTimer = null;
      s.closeTimer = null;
      s.pendingKey = null;
      s.hover = null;
    };
  }, []);

  return { hover, enter, leave, cancelClose, close, runAction };
}
