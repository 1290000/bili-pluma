/**
 * `KitRootContext` —— 共享 UI kit 的「根」桥（Document 或 closed ShadowRoot）。
 *
 * 为什么需要它：kit 的 `Portal` / `useDismiss` / 焦点判定原来直接读全局 `document`。
 * 页内注入 UI 用的是 **closed Shadow DOM**：`document` 上的监听看到的是被重定向后的
 * `event.target === host`（拿不到内部节点），`document.activeElement` 也只是 host。
 * 所以把「事件/焦点判定根」与「Portal 挂载点」通过 context 传进来：
 *
 * - **无 Provider（Showcase 现状）**：默认值 = 现状 —— `root = document`、
 *   `portalContainer = document.getElementById('overlay-root')`，行为零变化；
 * - **有 Provider（扩展 shadow 内）**：传 `{ root: shadowRoot, portalContainer: shadow 内节点 }`。
 *
 * ⚠️ `portalContainer` 不能是被 `backdrop-filter` / `transform` / `filter` / `will-change`
 *    包住的节点（否则 `position: fixed` 的包含块会变成祖先元素）。
 */
import { createContext } from 'preact';
import { useContext } from 'preact/hooks';

export interface KitRoot {
  /** 事件 / 焦点判定的根：普通文档传 `document`，closed shadow 传 ShadowRoot */
  root: Document | ShadowRoot;
  /** Portal 的挂载点；`null` → `Portal` 返回 `null`（保持现状：`#overlay-root` 缺失时的行为） */
  portalContainer: Element | null;
}

export const KitRootContext = createContext<KitRoot | null>(null);

/** 读取当前 kit 根；无 Provider 时返回 Showcase 现状的默认值（每次调用都重新取 `#overlay-root`）。 */
export function useKitRoot(): KitRoot {
  const provided = useContext(KitRootContext);
  if (provided) return provided;
  if (typeof document === 'undefined') {
    // 无 DOM 环境（SSR / Node 模块求值）：调用方的 effect 不会执行；这里只给一个安全占位。
    return { root: null as unknown as Document, portalContainer: null };
  }
  return { root: document, portalContainer: document.getElementById('overlay-root') };
}

/**
 * 读取「当前焦点元素」——`Document` 与 `ShadowRoot` 都有 `activeElement`，
 * 但 closed shadow 里 `document.activeElement` 只是 host，必须查 shadow 自己的。
 */
export function activeElementOf(root: Document | ShadowRoot): Element | null {
  return root.activeElement ?? null;
}

/** 判断一个根是不是 ShadowRoot（用 `'host' in root`，jsdom 也实现 `ShadowRoot.host`）。 */
export function isShadowRoot(root: Document | ShadowRoot): root is ShadowRoot {
  return typeof root === 'object' && root !== null && 'host' in root;
}
