// @vitest-environment jsdom

/**
 * 「评论 IP 属地」开关（显示 Tab 第三个开关）单测。
 *
 * 断言 `displayTab()` 渲染出该开关、label / hint 文案正确、默认 `checked:false`、
 * `onToggle` 会被调用。
 */

import { describe, expect, it, vi } from 'vitest';

import { displayTab } from '../../../../src/content/panel/tabs';

/** displayTab 的 actions 桩，含「评论 IP 属地」两个字段 */
function acts(overrides: Record<string, unknown> = {}) {
  return {
    toggleBadge: () => undefined,
    feedAccountEnabled: false,
    toggleFeedAccount: () => undefined,
    hasCredential: true,
    gotoAccount: () => undefined,
    badgeReadFailed: false,
    commentIpEnabled: false,
    toggleCommentIp: () => undefined,
    ambilightEnabled: false,
    toggleAmbilight: () => undefined,
    ambilightDiffusion: 'gaussian' as const,
    setAmbilightDiffusion: () => undefined,
    ...overrides,
  };
}

/** 找到「评论 IP 属地」那一行 */
function commentIpRow(root: HTMLElement): HTMLElement | null {
  for (const row of root.querySelectorAll('.row')) {
    if (
      (row.querySelector('.row-label')?.firstElementChild?.textContent ?? '') === '评论 IP 属地'
    ) {
      return row as HTMLElement;
    }
  }
  return null;
}

describe('displayTab —— 评论 IP 属地开关', () => {
  it('渲染出「评论 IP 属地」开关', () => {
    const box = displayTab(null, acts());
    const row = commentIpRow(box);
    expect(row, '评论 IP 属地开关整块不见了').not.toBeNull();
  });

  it('有分组小标题「评论」', () => {
    const box = displayTab(null, acts());
    const sections = [...box.querySelectorAll('.diag-section')].map((n) => n.textContent ?? '');
    expect(sections).toContain('评论');
  });

  it('hint 文案正确', () => {
    const box = displayTab(null, acts());
    const row = commentIpRow(box);
    const hint = row?.querySelector('.row-hint')?.textContent ?? '';
    expect(hint).toBe('在每条评论旁显示IP属地(仅登录后可见)');
  });

  it('默认 checked:false', () => {
    const box = displayTab(null, acts({ commentIpEnabled: false }));
    const cb = commentIpRow(box)?.querySelector('input') as HTMLInputElement;
    expect(cb.checked).toBe(false);
  });

  it('commentIpEnabled:true 时渲染成开', () => {
    const box = displayTab(null, acts({ commentIpEnabled: true }));
    const cb = commentIpRow(box)?.querySelector('input') as HTMLInputElement;
    expect(cb.checked).toBe(true);
  });

  it('切换时调用 onToggle', () => {
    const toggleCommentIp = vi.fn();
    const box = displayTab(null, acts({ toggleCommentIp }));
    const cb = commentIpRow(box)?.querySelector('input') as HTMLInputElement;

    cb.checked = true;
    cb.dispatchEvent(new Event('change'));

    expect(toggleCommentIp).toHaveBeenCalledTimes(1);
    expect(toggleCommentIp).toHaveBeenCalledWith(true);
  });
});
