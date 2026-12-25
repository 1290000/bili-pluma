/**
 * 顶栏 Pluma 按钮 ↔ 页内面板 的 DOM 桥常量（ADR 0061）。
 *
 * `content-home`（Shadow 顶栏，isolated world A）与 `content-panel`（面板宿主，isolated world B）
 * 是两个独立的 content script：彼此拿不到对方 JS 作用域，但共享同一份 DOM。
 * 因此约定走**共享 DOM 上的事件 + `documentElement` 属性**：
 *
 * - 顶栏按钮点击 → `document.dispatchEvent(CustomEvent(PANEL_TOGGLE_EVENT))` → 面板切换开合；
 * - 面板开合 → `documentElement[data-pluma-panel-open='true'|'false']` → 顶栏按钮 `aria-expanded` / 激活态；
 * - 有新版本 → `documentElement[data-pluma-panel-update]` 存在 → 顶栏按钮显示小圆点；
 * - 面板收起 → `PANEL_CLOSED_EVENT` → 顶栏把焦点还给 Pluma 按钮（胶囊隐藏时无别处可还）。
 *
 * 全部是字符串常量，无任何运行时依赖（可被两个入口同时 import）。
 */

/** 顶栏宿主 id（`content-home` 挂载；面板据此判断是否隐藏自己的悬浮胶囊） */
export const TOPBAR_HOST_ID = 'pluma-home-topbar-host';

/** 面板已挂载可用（`documentElement` 属性；顶栏据此决定是否渲染 Pluma 按钮，避免死控件） */
export const PANEL_READY_ATTR = 'data-pluma-panel-ready';

/** 顶栏 Pluma 按钮点击 → 面板切换开合 */
export const PANEL_TOGGLE_EVENT = 'pluma:panel-toggle';

/** 面板收起 → 顶栏把焦点还给 Pluma 按钮 */
export const PANEL_CLOSED_EVENT = 'pluma:panel-closed';

/** 面板开合状态（`documentElement` 属性；值 `'true'` / `'false'`） */
export const PANEL_OPEN_ATTR = 'data-pluma-panel-open';

/** 有新版本提示（`documentElement` 布尔属性；存在 = 有新版本） */
export const PANEL_UPDATE_ATTR = 'data-pluma-panel-update';

/**
 * 页面内联 Pluma 入口已挂载（`documentElement` 布尔属性；ADR 0065）。
 *
 * 直播播放页不用 Shadow 顶栏（B站 直播顶栏是独立组件，就地改造成玻璃胶囊），
 * 由 `content-home` 的 `live-entry.ts` 在直播顶栏右侧挂一个 36×36 的 Pluma 圆钮；
 * 挂载期间置此属性 → `content-panel` 隐藏自己的悬浮胶囊（与顶栏宿主存在等价）；
 * 卸载 / 关闭美化时移除 → 胶囊自动恢复。
 */
export const PANEL_INLINE_ENTRY_ATTR = 'data-pluma-panel-inline-entry';
