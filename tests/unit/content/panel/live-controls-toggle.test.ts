// @vitest-environment jsdom

/**
 * 「直播间」两个开关（显示 Tab，2026-12-26）：
 * - 自动切换最高画质：默认关（`=== true` 才开）；
 * - 直播快捷键：默认开（`!== false` 才开）。
 *
 * 断言：分组标题、label / hint、默认值与切换只调用自己的 onToggle。
 */
import { describe, expect, it, vi } from 'vitest';

import { displayTab } from '../../../../src/content/panel/tabs';

function acts(overrides: Record<string, unknown> = {}) {
  return {
    toggleBadge: () => undefined,
    feedAccountEnabled: false,
    toggleFeedAccount: () => undefined,
    hasCredential: true,
    gotoAccount: () => undefined,
    badgeReadFailed: false,
    commentIpEnabled: true,
    toggleCommentIp: () => undefined,
    commentTreeEnabled: true,
    toggleCommentTree: () => undefined,
    liveAutoQualityEnabled: false,
    toggleLiveAutoQuality: () => undefined,
    liveShortcutsEnabled: true,
    toggleLiveShortcuts: () => undefined,
    ambilightEnabled: true,
    toggleAmbilight: () => undefined,
    ambilightDiffusion: 'poisson' as const,
    setAmbilightDiffusion: () => undefined,
    ...overrides,
  };
}

function rowByLabel(root: HTMLElement, label: string): HTMLElement | null {
  for (const row of root.querySelectorAll('.row')) {
    if ((row.querySelector('.row-label')?.firstElementChild?.textContent ?? '') === label) {
      return row as HTMLElement;
    }
  }
  return null;
}

describe('displayTab —— 直播间开关', () => {
  it('有「直播间」分组，两个开关都在', () => {
    const box = displayTab(null, acts());
    const sections = [...box.querySelectorAll('.diag-section')].map((n) => n.textContent ?? '');
    expect(sections).toContain('直播间');
    expect(rowByLabel(box, '自动切换最高画质')).not.toBeNull();
    expect(rowByLabel(box, '直播快捷键')).not.toBeNull();
  });

  it('hint 文案正确', () => {
    const box = displayTab(null, acts());
    expect(rowByLabel(box, '自动切换最高画质')?.querySelector('.row-hint')?.textContent).toBe(
      '进入直播间后自动切换到当前直播间的最高画质',
    );
    expect(rowByLabel(box, '直播快捷键')?.querySelector('.row-hint')?.textContent).toBe(
      'F 切换全屏 · D 开关弹幕 · ↑↓ 调节音量',
    );
  });

  it('默认值：自动最高画质关、直播快捷键开', () => {
    const box = displayTab(null, acts());
    const auto = rowByLabel(box, '自动切换最高画质')?.querySelector('input') as HTMLInputElement;
    const shortcuts = rowByLabel(box, '直播快捷键')?.querySelector('input') as HTMLInputElement;
    expect(auto.checked).toBe(false);
    expect(shortcuts.checked).toBe(true);
  });

  it('显式值能正确渲染：自动最高画质开、快捷键关', () => {
    const box = displayTab(
      null,
      acts({ liveAutoQualityEnabled: true, liveShortcutsEnabled: false }),
    );
    expect(
      (rowByLabel(box, '自动切换最高画质')?.querySelector('input') as HTMLInputElement).checked,
    ).toBe(true);
    expect(
      (rowByLabel(box, '直播快捷键')?.querySelector('input') as HTMLInputElement).checked,
    ).toBe(false);
  });

  it('切换只调用自己的 onToggle，不互相影响', () => {
    const toggleLiveAutoQuality = vi.fn();
    const toggleLiveShortcuts = vi.fn();
    const box = displayTab(null, acts({ toggleLiveAutoQuality, toggleLiveShortcuts }));

    const auto = rowByLabel(box, '自动切换最高画质')?.querySelector('input') as HTMLInputElement;
    auto.checked = true;
    auto.dispatchEvent(new Event('change'));
    expect(toggleLiveAutoQuality).toHaveBeenCalledWith(true);
    expect(toggleLiveShortcuts).not.toHaveBeenCalled();

    const shortcuts = rowByLabel(box, '直播快捷键')?.querySelector('input') as HTMLInputElement;
    shortcuts.checked = false;
    shortcuts.dispatchEvent(new Event('change'));
    expect(toggleLiveShortcuts).toHaveBeenCalledWith(false);
    expect(toggleLiveAutoQuality).toHaveBeenCalledTimes(1);
  });
});
