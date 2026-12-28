// @vitest-environment jsdom

/**
 * 直播间横幅净化 + 「保留直播间横幅」子项（2026-12-27）单测。
 *
 * 守什么：
 * - `adPreserveLiveBanner` 在选项表 / 默认值 / meta / 归一化白名单里齐全，默认关；
 * - `applyBodyClasses` 同步反向语义类名 `pluma-clean-preserve-live-banner`；
 * - `LIVE_CLEAN_CSS` 仅在 mode-hide 且未开保留时隐藏 `.left-container > .flip-view`；
 *   调试模式红框标出、不隐藏；开保留时不隐藏也不标红框；
 * - 水印规则仍在（没被新规则挤掉）。
 */
import { describe, expect, it } from 'vitest';

import { LIVE_CLEAN_CSS } from '../../../../src/content/live/live-clean';
import {
  BODY_CLASS,
  applyBodyClasses,
  clearBodyClasses,
  readRenderMode,
} from '../../../../src/content/site-clean/body-classes';
import {
  CLEAN_OPTION_KEYS,
  CLEAN_OPTION_META,
  DEFAULT_CLEAN_OPTIONS,
  normalizeCleanOptions,
} from '../../../../src/content/site-clean/clean-options';

describe('净化子项：保留直播间横幅', () => {
  it('选项表 / 默认值 / meta / 归一化白名单齐全，默认关（随删除广告一起删除）', () => {
    expect(CLEAN_OPTION_KEYS).toContain('adPreserveLiveBanner');
    expect(DEFAULT_CLEAN_OPTIONS.adPreserveLiveBanner).toBe(false);
    const meta = CLEAN_OPTION_META.find((m) => m.key === 'adPreserveLiveBanner');
    expect(meta?.label).toBe('保留直播间横幅');
    // 用户 2026-12-27：描述只保留「开启后保留…」，不再附带「关闭且删除广告开启时一并隐藏」
    expect(meta?.hint).toBe('开启后保留直播间播放器下方的活动横幅');
    expect(meta?.hint).not.toContain('关闭且');
    expect(normalizeCleanOptions({ adPreserveLiveBanner: true }).adPreserveLiveBanner).toBe(true);
    expect(normalizeCleanOptions({ adPreserveLiveBanner: 'yes' }).adPreserveLiveBanner).toBe(false);
    expect(normalizeCleanOptions({}).adPreserveLiveBanner).toBe(false);
  });

  it('applyBodyClasses 同步反向语义类名与模式类（幂等 / 可清除）', () => {
    document.body.className = '';
    expect(
      applyBodyClasses({ ...DEFAULT_CLEAN_OPTIONS, adEnabled: true, adPreserveLiveBanner: true }),
    ).toBe(2);
    expect(document.body.classList.contains(BODY_CLASS.preserveLiveBanner)).toBe(true);
    expect(readRenderMode()).toBe('hide');
    expect(
      applyBodyClasses({ ...DEFAULT_CLEAN_OPTIONS, adEnabled: true, adPreserveLiveBanner: true }),
    ).toBe(0);
    expect(
      applyBodyClasses({
        ...DEFAULT_CLEAN_OPTIONS,
        adEnabled: true,
        adPreserveLiveBanner: false,
      }),
    ).toBe(1);
    expect(document.body.classList.contains(BODY_CLASS.preserveLiveBanner)).toBe(false);
    clearBodyClasses();
  });

  it('LIVE_CLEAN_CSS：仅 mode-hide 且未开保留时隐藏直播间横幅；调试模式只加红框；保留时不隐藏', () => {
    const hide = `body.${BODY_CLASS.modeHide}:not(.${BODY_CLASS.preserveLiveBanner}) .left-container > .flip-view`;
    const debug = `body.${BODY_CLASS.modeDebug}:not(.${BODY_CLASS.preserveLiveBanner}) .left-container > .flip-view`;
    expect(LIVE_CLEAN_CSS).toContain(`${hide} {\n  display: none !important;\n}`);
    expect(LIVE_CLEAN_CSS).toContain(`${debug} {\n  outline: 2px solid red !important;`);
    // 隐藏只出现在 mode-hide 选择器里（调试 / 保留 / 关闭广告都不会隐藏）
    expect(LIVE_CLEAN_CSS).not.toContain(
      `body.${BODY_CLASS.modeDebug}:not(.${BODY_CLASS.preserveLiveBanner}) .left-container > .flip-view {\n  display: none`,
    );
    // 水印规则仍在
    expect(LIVE_CLEAN_CSS).toContain('.bilibili-live-player-video-logo');
  });
});
