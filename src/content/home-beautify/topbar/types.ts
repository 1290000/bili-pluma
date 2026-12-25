/**
 * 顶栏 Preact 组件共享类型 / 常量（无运行时依赖）。
 */

import type { HoverKey } from '../hover-model';

export type TopbarPopoverId = 'category' | 'navMore' | 'accountMore';

export interface TopbarState {
  motion: boolean;
  hoverFx: boolean;
}

export interface NavItemDef {
  id: 'home' | 'game' | 'mall' | 'comic' | 'esports';
  label: string;
}

/**
 * 5 个导航链接（分区是触发按钮，不在这里；「直播」入口已移除 —— 只保留在分区弹窗里，ADR 0061）。
 */
export const NAV_ITEMS: readonly NavItemDef[] = [
  { id: 'home', label: '首页' },
  { id: 'game', label: '游戏中心' },
  { id: 'mall', label: '会员购' },
  { id: 'comic', label: '漫画' },
  { id: 'esports', label: '赛事' },
];

/** 「更多」弹层里的一项（按档位列出的溢出导航） */
export interface NavMoreItem {
  id: string;
  label: string;
  href: string;
}

/** hover 入口绑定（NavLinks / Entries 共用） */
export interface HoverHandlers {
  hoverEnter(key: HoverKey, trigger: HTMLElement): void;
  hoverLeave(key: HoverKey): void;
}
