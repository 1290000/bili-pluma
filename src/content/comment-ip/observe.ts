/**
 * 评论 IP 属地 —— **MAIN world 观察器**（在页面主世界运行，读组件 `__data`）。
 *
 * ## 它做什么（一句话）
 *
 * 定向地在 B站 评论组件的 open shadow 树里找到每条评论，等它渲染完成，
 * 从组件实例的 `__data.reply_control.location` 读出属地，插到「时间之后、点赞之前」。
 *
 * ## 为什么必须**定向**挂载（绝不盲扫）
 *
 * 实测（`poc/probe/comment-location/REPORT.md`）：B站 全页可达 shadow host 约 **922 个**。
 * 盲扫所有 shadowRoot 会让评论区滚动时每帧都在遍历一大片无关组件，直接拖垮页面。
 *
 * 所以观察器**只沿着已知的组件链向下挂**，每一层只认一个已知 tag：
 *
 * ```text
 * document.documentElement ──(childList+subtree)──> bili-comments            （根 host）
 *   └─ shadow ──> bili-comment-thread-renderer                                （thread）
 *        └─ shadow ──> bili-comment-renderer    （主评论） ──┐
 *                   └─ bili-comment-replies-renderer         │ 都在这两条上 processComment
 *                        └─ shadow ──> bili-comment-reply-renderer（楼中楼）──┘
 * ```
 *
 * 每层的 MutationObserver 只观察**那个 host 的 shadowRoot**，且 `accept` 集合里
 * 只有下一层的 tag —— 别的一律忽略。
 *
 * ## 开关镜像（无 postMessage）
 *
 * ISOLATED 侧把用户开关镜像成 `document.documentElement[data-pluma-comment-ip="1|0"]`，
 * 本文件读这个属性决定「插 / 摘」。**不走 postMessage**：这个信号只需要是
 * 一个能被属性观察器捕获的 DOM 属性，比跨 world 消息通道简单、且不会因时序丢事件。
 *
 * ## 容错总纲
 *
 * `__data` 缺失 / 结构变化 / 取不到 `#pubdate` → **静默不插**，不抛错、不刷屏
 * （`processComment` 全程 try/catch）。拿不到数据就**什么都不显示**，
 * **绝不显示一个「未知」** —— 那比不显示更糟（会让人以为拿到了属地）。
 */

import { readLocationFromData } from './core';
import { ensureInjected, getActionButtons, hasInjected, removeInjected } from './inject-dom';

/** 根 host 的自定义元素 tag */
const TAG_ROOT = 'bili-comments';
/** 评论线程 */
const THREAD = 'bili-comment-thread-renderer';
/** 主评论渲染器 */
const RENDERER = 'bili-comment-renderer';
/** 楼中楼容器 */
const REPLIES = 'bili-comment-replies-renderer';
/** 楼中楼单条回复 */
const REPLY = 'bili-comment-reply-renderer';

/** 开关镜像所在的 DOM 属性名（ISOLATED 侧写，本文件读） */
const ENABLED_ATTR = 'data-pluma-comment-ip';

/**
 * 带 Lit / ReactiveElement 私有成员的组件形状（**局部接口**，不污染全局）。
 *
 * ⚠️ 不用 `any`：`__data` / `updateComplete` 都是**页面私有字段**，用局部接口 +
 * 一次受控的 `as` 收窄，比 `(el as any).__data` 更安全，也不会触发项目的
 * `no-explicit-any` 规则。
 */
interface CommentComponentLike extends Element {
  /** 完整 reply 对象（含 `rpid` / `reply_control.location`），等价 `el.data` */
  readonly __data?: unknown;
  /** 同上，某些版本暴露成 `data` */
  readonly data?: unknown;
}

interface UpdateableLike extends Element {
  /** Lit 的渲染完成 promise；非 Lit 元素上没有此属性 */
  readonly updateComplete?: Promise<unknown>;
}

/**
 * 当前开关是否为开。
 *
 * @returns `documentElement` 上 `data-pluma-comment-ip === '1'`
 */
function isEnabled(): boolean {
  return document.documentElement.getAttribute(ENABLED_ATTR) === '1';
}

/**
 * 安装评论 IP 属地观察器。
 *
 * @returns `dispose()` —— 断开所有观察器、摘掉所有已注入的属地、清空内部状态。
 *   返回后**再调用一次** `installCommentIp()` 可从零重来（每次安装状态独立）。
 */
export function installCommentIp(): () => void {
  /**
   * 本页**已发现**的评论元素（不论当时开关是开是关、是否已成功注入）。
   *
   * ## 为什么收全部，而不只收"已注入的"（2026-12-04 QA 复核发现的功能缺口）
   *
   * 开关默认开（用户 2026-12-26 调整）；显式关闭后移除已注入的属地。
   * 那时这些评论元素早就渲染完、早就进过 `processComment`、但因为关闭态被提前
   * `return`。若集合只收"已成功注入"的元素，`applyEnabledState(true)` 遍历它得到
   * 空集 → 已加载的评论永远不补插 → 拨开关看不到任何变化，会被当成坏了。
   *
   * 所以 `processComment` **最顶部**（在 `isEnabled` 判断之前）就 `registry.add`。
   * "是否已注入"由 `hasInjected()` 单独判断（幂等守卫），不靠集合成员关系。
   * 关闭时对集合里每个元素 `removeInjected`（没注入过的是 no-op，无害）。
   */
  const registry = new Set<Element>();
  /** host 元素 → 它 shadow 上的子观察器 */
  const childObservers = new Map<Element, MutationObserver>();

  let disposed = false;

  /**
   * 清理已从文档移除的 host 观察器与 registry 项。
   *
   * SPA 换视频 / 换集会重建 `bili-comments` 整棵树；旧节点 `isConnected === false`。
   * 断开它们的观察器，避免对已脱离文档的节点持续响应。
   */
  function pruneDisconnected(): void {
    for (const [host, mo] of childObservers) {
      if (!host.isConnected) {
        mo.disconnect();
        childObservers.delete(host);
      }
    }
    for (const el of registry) {
      if (!el.isConnected) registry.delete(el);
    }
  }

  /**
   * 处理**一条评论**：登记到 registry → 等渲染完成 → 读 `__data` → 找到操作行 → 幂等注入。
   *
   * 全程 try/catch 静默：任何一个内部点抛错都只让「这一条不显示」，
   * 不影响其它评论，也不把异常冒到页面控制台。
   *
   * ## 三处 `isEnabled()` 复查
   *
   * `await updateComplete` 会让出事件循环；用户可能正好在这段 await 里把开关**关掉**。
   * 每次 await 之后都再判一次开关，避免「开启瞬间关掉」把 span 插上、
   * 又因为摘不掉而残留的竞态（QA 实测过这条）。
   *
   * ## `__data` 挪到 `updateComplete` 之后再读
   *
   * 组件可能先插入 DOM、后补 `__data`。一开始就读会读到 `undefined`，
   * 于是这条被静默跳过且再没人重试。等渲染完成再读，消除这个漏读窗口。
   */
  async function processComment(commentEl: Element): Promise<void> {
    try {
      // 最先登记（哪怕当前关闭）：开关 0→1 时靠它补插已加载的评论
      registry.add(commentEl);
      if (!isEnabled()) return;

      // 等组件渲染完成（非 Lit 元素没有 updateComplete，退化成已就绪）
      await ((commentEl as UpdateableLike).updateComplete ?? Promise.resolve());
      if (!isEnabled()) return;

      const comp = commentEl as CommentComponentLike;
      const loc = readLocationFromData(comp.__data ?? comp.data);
      if (loc === null) return;

      const ab = getActionButtons(commentEl);
      if (ab === null) return;

      await ((ab as UpdateableLike).updateComplete ?? Promise.resolve());
      if (!isEnabled()) return;

      if (hasInjected(ab)) return;
      ensureInjected(ab, loc);
    } catch {
      /* 静默：这一条拿不到数据就不显示，绝不影响页面 */
    }
  }

  /**
   * 观察一个 host 的 shadowRoot：只认 `accept` 里的 tag，对命中的子节点调 `onChild`。
   *
   * - **已存在的子节点**也要处理一次（attach 时先扫该 host 的 shadow，定向、不盲扫 document）；
   * - 新节点：`addedNodes` 里命中 tag 的直接处理；若新增的是一个**容器**，
   *   再在它的子树里找命中的 tag（应对一次插入一大片子树的场景）；
   * - `removedNodes` 触发一次断连清理。
   *
   * ## shadow 尚未升级出来时
   *
   * 页面是 SPA，`bili-comments` 可能先以**未升级**的未知元素形态被插入（`shadowRoot` 为
   * `null`），之后才被 `customElements.define` 升级、attachShadow。此时用
   * `customElements.whenDefined(tag)` 等它定义后再挂。这条兜底只在 MAIN world 可用
   * （`customElements` 是页面全局）—— jsdom / 老环境没有就跳过。
   */
  function observeShadow(
    host: Element,
    accept: ReadonlySet<string>,
    onChild: (child: Element) => void,
  ): void {
    if (childObservers.has(host) || disposed) return;

    const attach = (shadow: ShadowRoot): MutationObserver => {
      // 处理该 shadow 里**已存在**的目标子节点（定向扫描：只在这个 host 的 shadow 内）
      for (const tag of Array.from(accept)) {
        shadow.querySelectorAll(tag).forEach((node) => onChild(node));
      }

      const selector = Array.from(accept).join(',');
      const mo = new MutationObserver((records) => {
        for (const record of records) {
          record.addedNodes.forEach((node) => {
            if (!(node instanceof Element)) return;
            if (accept.has(node.localName)) onChild(node);
            if (selector !== '' && node.childElementCount > 0) {
              node.querySelectorAll(selector).forEach((desc) => {
                if (accept.has(desc.localName)) onChild(desc);
              });
            }
          });
          if (record.removedNodes.length > 0) pruneDisconnected();
        }
      });
      mo.observe(shadow, { childList: true, subtree: true });
      return mo;
    };

    const shadow = host.shadowRoot;
    if (shadow !== null) {
      childObservers.set(host, attach(shadow));
      return;
    }

    if (typeof customElements !== 'undefined' && host.localName.includes('-')) {
      const tag = host.localName;
      customElements
        .whenDefined(tag)
        .then(() => {
          if (disposed || childObservers.has(host)) return;
          const s = host.shadowRoot;
          if (s !== null) childObservers.set(host, attach(s));
        })
        .catch(() => {
          /* 环境不支持 / 升级失败：静默跳过这一层 */
        });
    }
  }

  /** 处理楼中楼容器：其 shadow 里只认单条回复 `REPLY` */
  function handleReplies(repliesEl: Element): void {
    observeShadow(repliesEl, new Set([REPLY]), (child) => {
      void processComment(child);
    });
  }

  /** 处理一个线程：其 shadow 里认主评论 `RENDERER` 与楼中楼容器 `REPLIES` */
  function handleThread(threadEl: Element): void {
    observeShadow(threadEl, new Set([RENDERER, REPLIES]), (child) => {
      if (child.localName === RENDERER) {
        void processComment(child);
      } else if (child.localName === REPLIES) {
        handleReplies(child);
      }
    });
  }

  /** 处理根 host：其 shadow 里只认线程 `THREAD` */
  function handleRoot(rootEl: Element): void {
    observeShadow(rootEl, new Set([THREAD]), (child) => {
      handleThread(child);
    });
  }

  /**
   * 应用当前开关状态。
   *
   * - **开**：遍历 `registry`（**所有已发现的**评论，不只是已注入的）重新
   *   `processComment` —— 这样"已渲染完但当时开关关着"的评论也能补插；
   * - **关**：遍历 `registry` 逐个 `removeInjected`（没注入过的是 no-op）；
   * - 已脱离文档的元素顺手从 registry 清掉。
   *
   * ⚠️ 关的时候**不清 registry** —— 保留它们，用户重新打开时才不会重复注入/漏摘。
   */
  function applyEnabledState(on: boolean): void {
    for (const el of Array.from(registry)) {
      if (!el.isConnected) {
        registry.delete(el);
        continue;
      }
      if (on) {
        void processComment(el);
      } else {
        const ab = getActionButtons(el);
        if (ab !== null) removeInjected(ab);
      }
    }
  }

  // ── 根 MutationObserver：只认新增/移除的 `bili-comments` ──
  const docObserver = new MutationObserver((records) => {
    if (disposed) return;
    for (const record of records) {
      record.addedNodes.forEach((node) => {
        if (!(node instanceof Element)) return;
        if (node.localName === TAG_ROOT) handleRoot(node);
        // 兜底：一次插入一大片子树时，在子树里定向找 bili-comments
        if (node.childElementCount > 0) {
          node.querySelectorAll(TAG_ROOT).forEach((root) => handleRoot(root));
        }
      });
      if (record.removedNodes.length > 0) pruneDisconnected();
    }
  });
  docObserver.observe(document.documentElement, { childList: true, subtree: true });

  // ── 开关属性观察：值变化时增删已注入的属地 ──
  const attrObserver = new MutationObserver(() => {
    if (disposed) return;
    applyEnabledState(isEnabled());
  });
  attrObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: [ENABLED_ATTR],
  });

  // ── 启动时先处理已存在的根 host（页面可能在注入前就渲染完了）──
  document.querySelectorAll(TAG_ROOT).forEach((root) => handleRoot(root));

  return () => {
    if (disposed) return;
    disposed = true;

    docObserver.disconnect();
    attrObserver.disconnect();
    for (const mo of childObservers.values()) mo.disconnect();
    childObservers.clear();

    // 摘掉所有已注入的属地（节点可能已随 SPA 销毁，逐条 try）
    for (const el of registry) {
      try {
        const ab = getActionButtons(el);
        if (ab !== null) removeInjected(ab);
      } catch {
        /* 已脱离文档 / shadow 变了：忽略 */
      }
    }
    registry.clear();
  };
}
