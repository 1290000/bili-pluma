/**
 * Shadow DOM 顶栏入口（Preact，B-lite T02）—— 公开接口与旧 `topbar.ts` 逐字一致。
 *
 * ## 宿主与隔离
 * - 宿主 `div#pluma-home-topbar-host`：`position: fixed; inset: 0; pointer-events: none;
 *   z-index: 2147483646`（低于面板宿主 2147483647、高于 B站 最高 1002）；四边长写（jsdom cssstyle 会丢 inset）；
 * - `attachShadow({ mode: 'closed' })`；`<style>` = `scopeKitTokensForShadow(--mui)`
 *   + `stripCssComments(kitCss)` + `TOPBAR_CSS`（T04 起不再注入 `--pluma-*`，shadow 内只用 `--mui-*`）；
 * - `host.dataset.theme = 'light' | 'dark'`（`matchMedia('(prefers-color-scheme: dark)')` + change 监听，
 *   destroy 时摘除）；`host.dataset.motion / hoverFx` 由 `setState` 写（对应 `:host([data-motion='off'])`）；
 * - 不引 Preact 之外的东西：图标 / Button 来自 `@ui-kit`；不碰页面级 `<style>`。
 *
 * ## 生命周期
 * - `setState(state)`：写 host dataset + 同 mount 重渲染（Preact 复用实例，保留弹层/搜索/hover 内部 state）；
 * - `setData(data)`：重渲染；TopbarApp 的 `useEffect([data])` 关闭弹层 / 搜索 / hover 浮层；
 * - `destroy()`：`render(null, mount)` → 摘 `matchMedia` 监听 → `host.remove()` → 幂等。
 */

import { h, render } from 'preact';
import { scopeKitTokensForShadow, stripCssComments } from '@ui-kit/scope';
import { TOPBAR_CSS } from '../topbar-css';
import type { TopbarData } from '../topbar-data';
import { TopbarApp } from './TopbarApp';
import type { TopbarState } from './types';

export type { TopbarPopoverId, TopbarState } from './types';

/**
 * Shadow 内基础样式（`--mui-*` 令牌 + kit 子集）的模块级缓存（ADR 0072）：
 * `scopeKitTokensForShadow()` 与 `stripCssComments()` 都要对整份令牌 / kit 文本跑正则，
 * 美化开关来回切换会重建顶栏，同一份输入不重复处理。
 */
let shadowBaseCache: { mui: string; kit: string; css: string } | null = null;
function buildShadowBaseCss(muiTokensCss: string, kitCss: string): string {
  if (
    shadowBaseCache !== null &&
    shadowBaseCache.mui === muiTokensCss &&
    shadowBaseCache.kit === kitCss
  ) {
    return shadowBaseCache.css;
  }
  const css = [scopeKitTokensForShadow(muiTokensCss), stripCssComments(kitCss)]
    .filter((part) => part.trim() !== '')
    .join('\n');
  shadowBaseCache = { mui: muiTokensCss, kit: kitCss, css };
  return css;
}

export interface TopbarOptions {
  /** 目标文档（content script 传 `document`；单测可传 jsdom 文档） */
  doc?: Document | undefined;
  /**
   * `tokens.css?raw` 原文（`--pluma-*`，本模块不 import `@design/*`）。
   * @deprecated T04 起 shadow 内不再注入 `--pluma-*`（`TOPBAR_CSS` 全用 `--mui-*`）；
   *   保留入参仅为兼容既有调用/测试；页面级 style 仍由 controller 使用。
   */
  tokensCss?: string | undefined;
  /** `@ui-kit/tokens.css?raw` 原文（`--mui-*`；shadow 内用 `scopeKitTokensForShadow` 重写） */
  muiTokensCss: string;
  /** kit CSS 子集（icon + base-lite + button 的 `?raw` 拼接；注入前剥注释） */
  kitCss: string;
  /** 顶栏数据（由 `readTopbarData` 在隐藏原 header 之前读好） */
  data: TopbarData;
  /** 搜索跳转出口（默认 `doc.defaultView.location.assign`；单测传 spy） */
  navigate?: ((url: string) => void) | undefined;
  /** 搜索框初始值（搜索结果页预填当前关键词；首页不传） */
  initialSearch?: string | undefined;
  /** 当前标签页页面缩放（默认 1；非 1 时宿主 `zoom: 1/zoom` 反向补偿，使顶栏物理尺寸跨页一致） */
  zoom?: number | undefined;
  /** 警告出口（controller 传 warn-once；hover 降级时调） */
  warn?: ((message: string) => void) | undefined;
}

export interface TopbarHandle {
  host: HTMLElement;
  /** 仅供内部 / 测试（closed shadow，不挂在 host 上） */
  root: ShadowRoot;
  setState(state: TopbarState): void;
  setData(data: TopbarData): void;
  /** 缩放比异步对齐（启动镜像先给同步初值，真实基准读完后如有差异再修正） */
  setZoom(zoom: number): void;
  destroy(): void;
}

/** 创建并挂载 Shadow 顶栏（调用方负责在 revoke 时 `destroy()`） */
export function createTopbar(options: TopbarOptions): TopbarHandle {
  const doc = options.doc ?? document;
  const muiTokensCss = typeof options.muiTokensCss === 'string' ? options.muiTokensCss : '';
  const kitCss = typeof options.kitCss === 'string' ? options.kitCss : '';
  const warn = options.warn;
  const navigate =
    options.navigate ??
    ((url: string): void => {
      try {
        doc.defaultView?.location.assign(url);
      } catch {
        // jsdom / 受限环境：静默忽略
      }
    });

  let currentData: TopbarData = options.data;
  let currentState: TopbarState = { motion: true, hoverFx: true };
  let destroyed = false;

  const host = doc.createElement('div');
  host.id = 'pluma-home-topbar-host';
  host.style.position = 'fixed';
  host.style.inset = '0';
  // 四边同时写：部分环境（jsdom cssstyle）会丢弃 inset 简写
  host.style.top = '0';
  host.style.right = '0';
  host.style.bottom = '0';
  host.style.left = '0';
  host.style.pointerEvents = 'none';
  host.style.zIndex = '2147483646';
  // 页面缩放反向补偿（ADR 0058）：zoom 110% 的站点上，顶栏 1 CSS px 会被放大 1.1 倍 →
  // 宿主 zoom = 1/1.1 让顶栏回到 100% 缩放下的物理尺寸，与其它页面保持一致
  let pageZoom =
    typeof options.zoom === 'number' && Number.isFinite(options.zoom) && options.zoom > 0
      ? options.zoom
      : 1;
  function applyZoom(zoom: number): void {
    pageZoom = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
    if (Math.abs(pageZoom - 1) > 0.001) {
      host.style.setProperty('zoom', String(1 / pageZoom));
    } else {
      host.style.removeProperty('zoom');
    }
  }
  applyZoom(pageZoom);
  host.dataset.motion = 'on';
  host.dataset.hoverFx = 'on';

  const root = host.attachShadow({ mode: 'closed' });

  const styleEl = doc.createElement('style');
  styleEl.textContent = [buildShadowBaseCss(muiTokensCss, kitCss), TOPBAR_CSS]
    .filter((part) => part.trim() !== '')
    .join('\n');
  root.appendChild(styleEl);

  const mountEl = doc.createElement('div');
  mountEl.className = 'pt-mount';
  root.appendChild(mountEl);

  // 主题：host.dataset.theme 驱动 shadow 里的 :host([data-theme='dark']) 令牌块
  const view = doc.defaultView;
  let mq: MediaQueryList | null = null;
  try {
    mq =
      view && typeof view.matchMedia === 'function'
        ? view.matchMedia('(prefers-color-scheme: dark)')
        : null;
  } catch {
    mq = null;
  }
  function applyTheme(): void {
    const dark = mq?.matches === true;
    host.dataset.theme = dark ? 'dark' : 'light';
    host.style.colorScheme = dark ? 'dark' : 'light';
  }
  applyTheme();
  const onSchemeChange = (): void => {
    applyTheme();
  };
  try {
    mq?.addEventListener?.('change', onSchemeChange);
  } catch {
    // 旧环境只有 addListener：忽略
  }

  function paint(): void {
    render(
      h(TopbarApp, {
        data: currentData,
        state: currentState,
        host,
        navigate,
        initialSearch: options.initialSearch,
        warn,
      }),
      mountEl,
    );
  }

  doc.documentElement.appendChild(host);
  paint();

  function setState(state: TopbarState): void {
    if (
      !destroyed &&
      currentState.motion === state.motion &&
      currentState.hoverFx === state.hoverFx
    ) {
      return;
    }
    currentState = { motion: state.motion, hoverFx: state.hoverFx };
    host.dataset.motion = state.motion ? 'on' : 'off';
    host.dataset.hoverFx = state.hoverFx ? 'on' : 'off';
    if (!destroyed) paint();
  }

  function setData(data: TopbarData): void {
    if (destroyed || data === currentData) return;
    currentData = data;
    paint();
  }

  function setZoom(zoom: number): void {
    if (destroyed) return;
    applyZoom(zoom);
  }

  function destroy(): void {
    if (destroyed) return;
    destroyed = true;
    render(null, mountEl);
    try {
      mq?.removeEventListener?.('change', onSchemeChange);
    } catch {
      // 忽略
    }
    mq = null;
    host.remove();
  }

  return { host, root, setState, setData, setZoom, destroy };
}
