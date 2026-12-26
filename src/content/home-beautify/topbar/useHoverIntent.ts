/**
 * hover intent（120ms 开 / 150ms 关，ADR 0076）：
 * - `enter(key, trigger)`：清关闭计时；同 key 已开 → 无操作；换 key → 先关旧的；
 *   **立即**发起 `triggerHover` 预取（原站接口请求与 intent delay 并行），
 *   120ms 后调 `onBeforeOpen()`（互斥：关 `.pt-popover`）→ 等待预取结果 →
 *   `extractHoverPanel ?? genericListFromVpop ?? fallbackModel`；失败/超时 → `fallbackModel` + `warn`；
 * - `leave(key)`：还在等待（未满 120ms）→ 取消展示（**预取不取消**，结果进缓存供下次瞬开）；
 *   已开 → 150ms 后关；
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
  readFavFolderCache,
  readHoverModel,
  requestMoreDynamic,
  resolveHoverVpop,
  triggerHover,
  triggerHoverAction,
  writeFavFolderCache,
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
  /** 动态浮层滚到底时向原站请求下一批历史动态 */
  loadMore(): void;
}

interface TimerState {
  hover: HoverState | null;
  openTimer: ReturnType<typeof setTimeout> | null;
  closeTimer: ReturnType<typeof setTimeout> | null;
  pendingKey: HoverKey | null;
  /** 鼠标当前停在哪个入口上（用于丢弃「已离开但请求还在飞」的结果） */
  activeKey: HoverKey | null;
  /** 浮层动作序号（ADR 0074）：连续点收藏夹 / tab 时只让最后一次结果落地 */
  actionSeq: number;
  /** 当前进行中的动作等待取消器（新点击 / 关闭浮层时中止旧等待） */
  actionAbort: AbortController | null;
  disposed: boolean;
}

/** 去掉过渡态 `loading` 后比较两个模型是否等价（用于缓存命中后的后台刷新去重） */
function sameModelIgnoringLoading(a: HoverPanelModel, b: HoverPanelModel): boolean {
  try {
    const strip = (model: HoverPanelModel): unknown => {
      if (model.kind !== 'favPanel' && model.kind !== 'historyList') return model;
      const { loading: _loading, ...rest } = model;
      return rest;
    };
    return JSON.stringify(strip(a)) === JSON.stringify(strip(b));
  } catch {
    return false;
  }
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
    actionSeq: 0,
    actionAbort: null,
    disposed: false,
  });

  function commit(next: HoverState | null): void {
    stateRef.current.hover = next;
    setHover(next);
  }

  /** 取消进行中的动作等待（不派发 mouseleave；只是让旧 Promise 尽快收尾且不再落地） */
  function cancelAction(): void {
    const s = stateRef.current;
    s.actionSeq += 1;
    if (s.actionAbort) {
      s.actionAbort.abort();
      s.actionAbort = null;
    }
  }

  /** 去掉当前模型的过渡态 loading（动作超时 / 失败时用，避免一直置灰） */
  function clearLoading(key: HoverKey, trigger: HTMLElement): void {
    const s = stateRef.current;
    const latest = s.hover;
    if (!latest || latest.key !== key) return;
    const model = latest.model;
    if (model.kind !== 'favPanel' && model.kind !== 'historyList') return;
    if (!model.loading) return;
    const { loading: _loading, ...rest } = model;
    commit({ key, model: rest as HoverPanelModel, trigger });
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
    cancelAction();
    s.activeKey = null;
    dynamicEndRef.current = false;
    if (s.hover !== null) commit(null);
  }

  function enter(key: HoverKey, trigger: HTMLElement): void {
    const s = stateRef.current;
    if (s.disposed) return;
    clearClose();
    s.activeKey = key;
    if (s.hover && s.hover.key === key) return;
    if (s.hover) {
      cancelAction();
      commit(null);
    }
    dynamicEndRef.current = false;
    if (s.pendingKey === key && s.openTimer !== null) return;
    clearOpen();
    s.pendingKey = key;
    // 预取与 intent delay 并行（ADR 0076）：进入即向隐藏原站入口派发 hover，原站接口立刻开跑；
    // 即使未满 delay 就移走，请求也会完成并进缓存，下次悬停直接命中缓存。
    const preload = triggerHover(optsRef.current.doc, key, { timeoutMs: HOVER_WAIT_MS });
    s.openTimer = setTimeout(() => {
      s.openTimer = null;
      s.pendingKey = null;
      if (s.disposed || s.activeKey !== key) return;
      try {
        optsRef.current.onBeforeOpen?.();
      } catch {
        // 互斥回调抛错也不能影响浮层
      }
      void preload.then((vpop) => {
        if (s.disposed || s.activeKey !== key) return;
        const { warn } = optsRef.current;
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
      if (s.hover && s.hover.key === key) {
        cancelAction();
        commit(null);
      }
    }, HOVER_CLOSE_DELAY);
  }

  function cancelClose(): void {
    clearClose();
  }

  /**
   * 执行浮层内的原站动作（点击隐藏 vpop 的对应节点），等原站处理完后重新提取模型并刷新浮层：
   * - 期间浮层保持打开（`activeKey` 仍为当前 key）；
   * - **即时反馈（ADR 0074）**：收藏夹 / 历史 tab 点击后立刻切换高亮；收藏夹有缓存则立刻展示
   *   缓存视频，未缓存则旧列表置灰 + 细进度条（`loading: true`），不等原站接口；
   * - **最新点击生效**：连续点击时取消上一次等待（AbortSignal + 序号），旧结果不覆盖新选择；
   * - 结果为空 / 已关闭 / 已销毁 → 保持旧模型不闪空。
   */
  function runAction(action: HoverAction): void {
    const s = stateRef.current;
    const current = s.hover;
    if (!current || s.disposed) return;
    const key = current.key;

    let nextHover: HoverState | null = null;
    let cacheHit = false;
    if (key === 'fav' && action.type === 'favFolder' && current.model.kind === 'favPanel') {
      const folder = current.model.folders[action.index];
      if (!folder) return;
      // 已经在这个收藏夹：不重复触发原站请求，也不进入 loading
      if (folder.active === true) return;
      const cached = readFavFolderCache(folder.name);
      cacheHit = cached !== null;
      const model: HoverPanelModel = {
        ...current.model,
        folders: current.model.folders.map((f, i) => ({ ...f, active: i === action.index })),
        items: cached ? cached.map((item) => ({ ...item })) : current.model.items,
        ...(cached ? {} : { loading: true }),
      };
      nextHover = { ...current, model };
    } else if (
      key === 'history' &&
      action.type === 'historyTab' &&
      current.model.kind === 'historyList'
    ) {
      if (current.model.activeTab === action.index) return;
      nextHover = {
        ...current,
        model: { ...current.model, activeTab: action.index, loading: true },
      };
    }
    if (nextHover) commit(nextHover);

    cancelAction();
    const seq = s.actionSeq;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    s.actionAbort = controller;

    let settled = false;
    void triggerHoverAction(
      optsRef.current.doc,
      key,
      action,
      controller
        ? { signal: controller.signal, onSettled: (value) => (settled = value) }
        : { onSettled: (value) => (settled = value) },
    ).then((vpop) => {
      if (s.disposed || seq !== s.actionSeq) return;
      if (controller) s.actionAbort = null;
      const latest = s.hover;
      if (!latest || latest.key !== key) return;
      if (!vpop) {
        clearLoading(key, latest.trigger);
        return;
      }
      const extracted = extractHoverPanel(key, vpop);
      let model: HoverPanelModel | null =
        extracted && !isEmptyHoverModel(extracted) ? extracted : null;
      if (!model) model = genericListFromVpop(vpop);
      if (!model || isEmptyHoverModel(model)) {
        clearLoading(key, latest.trigger);
        return;
      }

      if (!settled) {
        // 超时未确认切换成功：不写缓存（避免把旧内容记到新收藏夹名下）；
        // 命中缓存时保留已展示的缓存内容，否则退回原站当前 DOM 的真实状态
        if (cacheHit) return;
        commit({ key, model, trigger: latest.trigger });
        return;
      }

      if (
        key === 'fav' &&
        action.type === 'favFolder' &&
        model.kind === 'favPanel' &&
        model.folders[action.index]?.active === true
      ) {
        writeFavFolderCache(model.folders[action.index]!.name, model.items);
      }

      // 与当前展示内容相同（缓存命中后后台刷新结果一致）→ 不重绘；仅清掉 loading
      if (sameModelIgnoringLoading(latest.model, model)) {
        if (
          (latest.model.kind === 'favPanel' || latest.model.kind === 'historyList') &&
          latest.model.loading
        ) {
          const { loading: _loading, ...rest } = latest.model;
          commit({ key, model: rest as HoverPanelModel, trigger: latest.trigger });
        }
        return;
      }
      commit({ key, model, trigger: latest.trigger });
    });
  }

  const loadingMoreRef = useRef(false);
  const dynamicEndRef = useRef(false);

  /** 动态浮层滚到底 → 派发原站 scroll 懒加载 → 追加新条目（并发去重 / 到底后不重复请求） */
  function loadMore(): void {
    const s = stateRef.current;
    const current = s.hover;
    if (
      !current ||
      s.disposed ||
      current.key !== 'dynamic' ||
      loadingMoreRef.current ||
      dynamicEndRef.current
    ) {
      return;
    }
    if (current.model.kind !== 'feedList') return;
    const before = current.model.items.length;
    loadingMoreRef.current = true;
    void requestMoreDynamic(optsRef.current.doc, before).then((vpop) => {
      loadingMoreRef.current = false;
      if (s.disposed || !vpop) {
        dynamicEndRef.current = true;
        return;
      }
      const latest = s.hover;
      if (!latest || latest.key !== 'dynamic') return;
      const extracted = extractHoverPanel('dynamic', vpop);
      if (extracted?.kind === 'feedList' && extracted.items.length > before) {
        commit({ key: latest.key, model: extracted, trigger: latest.trigger });
      } else {
        dynamicEndRef.current = true;
      }
    });
  }

  /**
   * 头像浮层统计（关注 / 粉丝 / 动态）由原站多个异步接口回填，首帧可能全是 0。
   * 浮层打开期间：观察隐藏 `.v-popover` 子树变化（microtask 合并）即时同步，另配几次兜底重读；
   * 相比固定 120ms 轮询 6 秒，既不空转也能在数字变化当下刷新（ADR 0071）。
   */
  useEffect(() => {
    if (hover?.key !== 'avatar') return;
    const s = stateRef.current;
    const sync = (): void => {
      if (s.disposed || !s.hover || s.hover.key !== 'avatar') return;
      const latest = readHoverModel(optsRef.current.doc, 'avatar');
      if (latest?.kind !== 'accountPanel') return;
      const cur = s.hover.model;
      if (
        cur.kind !== 'accountPanel' ||
        JSON.stringify(latest.stats) !== JSON.stringify(cur.stats)
      ) {
        const next = { ...s.hover, model: latest };
        s.hover = next;
        setHover(next);
      }
    };
    let pending = false;
    let observer: MutationObserver | null = null;
    const vpop = resolveHoverVpop(optsRef.current.doc, 'avatar');
    if (vpop && typeof MutationObserver !== 'undefined') {
      observer = new MutationObserver(() => {
        if (pending) return;
        pending = true;
        queueMicrotask(() => {
          pending = false;
          sync();
        });
      });
      try {
        observer.observe(vpop, { childList: true, subtree: true, characterData: true });
      } catch {
        observer = null;
      }
    }
    // 兜底：观察器不可用 / 原站用属性更新时，前 2.6 秒补读几次
    const timers = [
      setTimeout(sync, 250),
      setTimeout(sync, 700),
      setTimeout(sync, 1400),
      setTimeout(sync, 2600),
    ];
    const stopTimer = setTimeout(() => {
      observer?.disconnect();
      observer = null;
    }, 6000);
    return () => {
      observer?.disconnect();
      for (const t of timers) clearTimeout(t);
      clearTimeout(stopTimer);
    };
  }, [hover?.key]);

  useEffect(() => {
    const s = stateRef.current;
    return () => {
      s.disposed = true;
      s.actionSeq += 1;
      if (s.actionAbort) {
        s.actionAbort.abort();
        s.actionAbort = null;
      }
      if (s.openTimer !== null) clearTimeout(s.openTimer);
      if (s.closeTimer !== null) clearTimeout(s.closeTimer);
      s.openTimer = null;
      s.closeTimer = null;
      s.pendingKey = null;
      s.hover = null;
    };
  }, []);

  return { hover, enter, leave, cancelClose, close, runAction, loadMore };
}
