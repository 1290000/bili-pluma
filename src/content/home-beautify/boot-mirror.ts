/**
 * 美化启动镜像（`localStorage`，ADR 0071）—— `document_start` **同步**判断是否开启。
 *
 * ## 为什么需要它
 *
 * `chrome.storage.local.get` 是异步消息往返（实测首屏 100–180ms 的串行等待会拖到首帧之后），
 * 而内容脚本运行在 `document_start`：只要在首帧之前把 `html[data-pluma-home-beautify='on']`
 * 与 `<style>` 挂上，浏览器就不会先画一遍未美化的 B站 原版样式（FOUC）。
 *
 * 做法与 bilibili-margin 的 `margin:skin:*`、BewlyCat 的 boot snapshot 同一思路：
 * 每次读到真实状态 / 收到 storage 变更时把状态写进当前 origin 的 `localStorage`；
 * 下次进入同 origin 的页面时先同步读镜像注入，再等 `chrome.storage.local` 的真实值对齐
 * （镜像被别处改旧了也能在真实值到达后立即纠正 / 撤回）。
 *
 * ## 边界
 *
 * - 只存美化状态（`enabled` + 4 个视觉参数）与缩放基准（`{ base, screenW }`），不含任何凭据；
 * - 所有 `localStorage` 访问都包在 `try/catch` 里：隐私模式 / 禁用存储 / 沙箱 iframe 一律回落
 *   `null`（等价于「没有镜像」→ 走原来的异步路径）；
 * - 镜像只是**加速提示**，不是真相源：真实状态永远以 `chrome.storage.local` 为准。
 */

import {
  normalizeHomeBeautifySettings,
  type HomeBeautifySettings,
} from '@shared/types/home-beautify';

import type { HomeBeautifyState } from './settings';

/** 美化状态镜像键（值：`{ enabled, settings }` JSON） */
export const BOOT_MIRROR_KEY = 'pluma:beautify-boot:v1';
/** 缩放基准镜像键（值：`{ base, screenW }` JSON，`base` = 见过的最小 dpr） */
export const ZOOM_MIRROR_KEY = 'pluma:beautify-zoom:v1';

export interface ZoomMirror {
  /** 见过的最小 devicePixelRatio（基准 100% 缩放） */
  base: number;
  /** 记录基准时的屏幕宽度；换显示器 / 改系统缩放后基准失效 */
  screenW: number;
}

function safeStorage(win: Window | null | undefined): Storage | null {
  try {
    return win?.localStorage ?? null;
  } catch {
    return null;
  }
}

function parseJson(raw: string | null): unknown {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

/** 同步读美化状态镜像；缺失 / 损坏 / 存储不可用 → `null` */
export function readBootMirror(win: Window | null | undefined): HomeBeautifyState | null {
  try {
    const raw = parseJson(safeStorage(win)?.getItem(BOOT_MIRROR_KEY) ?? null);
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const bag = raw as Record<string, unknown>;
    return {
      enabled: bag.enabled !== false,
      settings: normalizeHomeBeautifySettings(bag.settings),
    };
  } catch {
    return null;
  }
}

/** 写美化状态镜像（内容不变时跳过，避免无谓的存储写入） */
export function writeBootMirror(win: Window | null | undefined, state: HomeBeautifyState): void {
  try {
    const storage = safeStorage(win);
    if (!storage) return;
    const next = JSON.stringify({
      enabled: state.enabled !== false,
      settings: normalizeHomeBeautifySettings(state.settings),
    });
    if (storage.getItem(BOOT_MIRROR_KEY) !== next) storage.setItem(BOOT_MIRROR_KEY, next);
  } catch {
    // 存储写失败（配额 / 隐私模式）不影响功能：下次走异步路径
  }
}

/** 同步读缩放基准镜像；缺失 / 损坏 → `null` */
export function readZoomMirror(win: Window | null | undefined): ZoomMirror | null {
  try {
    const raw = parseJson(safeStorage(win)?.getItem(ZOOM_MIRROR_KEY) ?? null);
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const bag = raw as Record<string, unknown>;
    const base = bag.base;
    const screenW = bag.screenW;
    if (typeof base !== 'number' || !Number.isFinite(base) || base <= 0) return null;
    if (typeof screenW !== 'number' || !Number.isFinite(screenW)) return null;
    return { base, screenW };
  } catch {
    return null;
  }
}

/** 写缩放基准镜像 */
export function writeZoomMirror(win: Window | null | undefined, mirror: ZoomMirror): void {
  try {
    const storage = safeStorage(win);
    if (!storage) return;
    const next = JSON.stringify({ base: mirror.base, screenW: mirror.screenW });
    if (storage.getItem(ZOOM_MIRROR_KEY) !== next) storage.setItem(ZOOM_MIRROR_KEY, next);
  } catch {
    // 忽略
  }
}

/**
 * 同步算「当前页缩放比」（与 `entrypoints/content-home.content.ts` 的 `resolveBeautifyZoom` 同一口径）：
 * 基准取同屏幕宽度下见过的最小 dpr；当前 dpr 大于基准即用户给该站设了放大。
 * 没有镜像 / 屏幕宽度变了 → 以当前 dpr 为基准 → 返回 1（后续异步对齐会修正并写回镜像）。
 */
export function computeZoomFromMirror(win: Window | null | undefined): number {
  try {
    if (!win) return 1;
    const dpr = win.devicePixelRatio || 1;
    const screenW = win.screen?.width ?? 0;
    const mirror = readZoomMirror(win);
    let base = mirror && mirror.screenW === screenW ? mirror.base : 0;
    if (base === 0 || dpr < base) base = dpr;
    const ratio = dpr / base;
    return Number.isFinite(ratio) && ratio > 0.5 && ratio < 2 ? ratio : 1;
  } catch {
    return 1;
  }
}

/** 镜像与真实状态是否等价（用于避免重复 apply 重建 CSS） */
export function sameHomeBeautifyState(a: HomeBeautifyState, b: HomeBeautifyState): boolean {
  if (a.enabled !== b.enabled) return false;
  const x: HomeBeautifySettings = a.settings;
  const y: HomeBeautifySettings = b.settings;
  return (
    x.cardRadius === y.cardRadius &&
    x.bgAlpha === y.bgAlpha &&
    x.hoverFx === y.hoverFx &&
    x.motion === y.motion
  );
}
