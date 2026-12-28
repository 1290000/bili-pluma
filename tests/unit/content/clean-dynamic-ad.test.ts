// @vitest-environment jsdom

/**
 * 净化面板子项「保留动态页推广卡」（ADR 0067）单测。
 *
 * 守什么：
 * - `adPreserveDynamicPromo` 在选项表 / 默认值 / meta / 归一化白名单里齐全，默认 `false`；
 * - 旧键 `adHideDynamicAd` 被白名单收敛忽略；
 * - `applyBodyClasses` 同步反向语义类名 `pluma-clean-preserve-dynamic-promo`；
 * - `AD_CLEAN_CSS` 仅在 `mode-hide`（即 `adEnabled=true`）且未开保留时隐藏 `.bili-dyn-ads`
 *   及其外层 `<section>`（不留 8px 空白）；调试模式不隐藏。
 */
import { describe, expect, it } from 'vitest';

import { AD_CLEAN_CSS } from '../../../src/content/site-clean/ads-css';
import {
  BODY_CLASS,
  applyBodyClasses,
  clearBodyClasses,
  readRenderMode,
} from '../../../src/content/site-clean/body-classes';
import {
  CLEAN_OPTION_KEYS,
  CLEAN_OPTION_META,
  DEFAULT_CLEAN_OPTIONS,
  normalizeCleanOptions,
} from '../../../src/content/site-clean/clean-options';

describe('净化子项：保留动态页推广卡', () => {
  it('选项表 / 默认值 / meta / 归一化白名单齐全，默认关（随删除广告一起删除）', () => {
    expect(CLEAN_OPTION_KEYS).toContain('adPreserveDynamicPromo');
    expect(DEFAULT_CLEAN_OPTIONS.adPreserveDynamicPromo).toBe(false);
    const meta = CLEAN_OPTION_META.find((m) => m.key === 'adPreserveDynamicPromo');
    expect(meta?.label).toBe('保留动态页推广卡');
    // 用户 2026-12-27：描述只保留「开启后保留…」，不再附带「关闭且删除广告开启时一并隐藏」
    expect(meta?.hint).toBe('开启后保留动态首页右侧栏推广卡');
    expect(meta?.hint).not.toContain('关闭且');
    expect(normalizeCleanOptions({ adPreserveDynamicPromo: true }).adPreserveDynamicPromo).toBe(
      true,
    );
    expect(normalizeCleanOptions({ adPreserveDynamicPromo: 'yes' }).adPreserveDynamicPromo).toBe(
      false,
    );
    // 旧键自然淘汰
    expect(normalizeCleanOptions({ adHideDynamicAd: true }).adPreserveDynamicPromo).toBe(false);
  });

  it('applyBodyClasses 同步反向语义类名与模式类（幂等 / 可清除）', () => {
    document.body.className = '';
    expect(
      applyBodyClasses({ ...DEFAULT_CLEAN_OPTIONS, adEnabled: true, adPreserveDynamicPromo: true }),
    ).toBe(2);
    expect(document.body.classList.contains(BODY_CLASS.preserveDynamicPromo)).toBe(true);
    expect(readRenderMode()).toBe('hide');
    expect(
      applyBodyClasses({ ...DEFAULT_CLEAN_OPTIONS, adEnabled: true, adPreserveDynamicPromo: true }),
    ).toBe(0);
    expect(
      applyBodyClasses({
        ...DEFAULT_CLEAN_OPTIONS,
        adEnabled: true,
        adPreserveDynamicPromo: false,
      }),
    ).toBe(1);
    expect(document.body.classList.contains(BODY_CLASS.preserveDynamicPromo)).toBe(false);
    clearBodyClasses();
  });

  it('AD_CLEAN_CSS：仅 mode-hide 且未开保留时隐藏 .bili-dyn-ads 与外层 section', () => {
    const hideSelector = `body.${BODY_CLASS.modeHide}:not(.${BODY_CLASS.preserveDynamicPromo})`;
    expect(AD_CLEAN_CSS).toContain(`${hideSelector} .bili-dyn-ads,`);
    expect(AD_CLEAN_CSS).toContain(`${hideSelector} aside.right > section:has(.bili-dyn-ads) {`);
    expect(AD_CLEAN_CSS).toContain(
      `body.${BODY_CLASS.preserveDynamicPromo} .bili-dyn-ads {\n  display: block !important;\n}`,
    );
    expect(AD_CLEAN_CSS).not.toContain(
      `body.${BODY_CLASS.modeDebug}:not(.${BODY_CLASS.preserveDynamicPromo})`,
    );
  });
});
