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
 * - 只存美化状态（`enabled` + 4 个视觉参数），不含任何凭据；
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
