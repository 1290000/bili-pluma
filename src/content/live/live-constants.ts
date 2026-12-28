/**
 * 直播间播放页控制（2026-12-26）—— 开关镜像属性与路径判据。
 *
 * ISOLATED 侧（`entrypoints/content-live.content.ts`）把两个偏好镜像成
 * `documentElement[data-pluma-live-auto-quality]` / `documentElement[data-pluma-live-shortcuts]`
 * （`'1'` / `'0'`）；MAIN 侧（`src/content/live/live-controls.ts`）观察这两个属性。
 *
 * 只作用于直播**房间**路径（`/<房间号>`、`/blanc/<房间号>`、`/h5/<房间号>`）；
 * 直播首页 / 分区页不启用快捷键与自动画质。
 */

/** 自动切换最高画质开关镜像属性（ISOLATED 写，MAIN 读） */
export const LIVE_AUTO_QUALITY_ATTR = 'data-pluma-live-auto-quality';

/** 直播快捷键开关镜像属性（ISOLATED 写，MAIN 读） */
export const LIVE_SHORTCUTS_ATTR = 'data-pluma-live-shortcuts';

/** 直播房间路径：`/<数字>`、`/blanc/<数字>`、`/h5/<数字>` */
const LIVE_ROOM_PATH_RE = /^\/(?:blanc\/|h5\/)?\d+(?:\/|$)/;

export function isLiveRoomPath(pathname: string): boolean {
  return LIVE_ROOM_PATH_RE.test(pathname);
}
