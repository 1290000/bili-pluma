// @vitest-environment jsdom

/**
 * 「树状楼中楼」开关单测（显示 Tab 「评论」分组，紧邻 IP 属地）。
 *
 * 断言：displayTab 渲染出该开关、label / hint 文案、默认 checked:false、
 * 与 IP 属地**互不影响**、onToggle 会被调用。
 */

import { describe, expect, it, vi } from 'vitest';

import { displayTab } from '../../../../src/content/panel/tabs';

/** displayTab 的 actions 桩，含 IP 属地与树状楼中楼两组字段 */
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
    commentTreeEnabled: false,
    toggleCommentTree: () => undefined,
    ambilightEnabled: false,
    toggleAmbilight: () => undefined,
    ambilightDiffusion: 'gaussian' as const,
    setAmbilightDiffusion: () => undefined,
    ...overrides,
  };
}

/** 按 label 找任意一行 */
function rowByLabel(root: HTMLElement, label: string): HTMLElement | null {
  for (const row of root.querySelectorAll('.row')) {
    if ((row.querySelector('.row-label')?.firstElementChild?.textContent ?? '') === label) {
      return row as HTMLElement;
    }
  }
  return null;
}

describe('displayTab —— 树状楼中楼开关', () => {
  it('渲染出「树状楼中楼」开关', () => {
    const box = displayTab(null, acts());
    expect(rowByLabel(box, '树状楼中楼'), '树状楼中楼开关整块不见了').not.toBeNull();
  });

  it('紧邻「评论 IP 属地」（同一「评论」分组、IP 之后）', () => {
    const box = displayTab(null, acts());
    const rows = [...box.querySelectorAll('.row')];
    const ipIndex = rows.findIndex(
      (r) =>
        (r.querySelector('.row-label')?.firstElementChild?.textContent ?? '') === '评论 IP 属地',
    );
    const treeIndex = rows.findIndex(
      (r) => (r.querySelector('.row-label')?.firstElementChild?.textContent ?? '') === '树状楼中楼',
    );
    expect(ipIndex).toBeGreaterThanOrEqual(0);
    expect(treeIndex).toBe(ipIndex + 1);
  });

  it('hint 文案正确', () => {
    const box = displayTab(null, acts());
    const hint = rowByLabel(box, '树状楼中楼')?.querySelector('.row-hint')?.textContent ?? '';
    expect(hint).toBe('按父子关系缩进楼中楼并可折叠分支(仅登录后显示完整层级)');
  });

  it('默认 checked:false', () => {
    const cb = rowByLabel(displayTab(null, acts()), '树状楼中楼')?.querySelector(
      'input',
    ) as HTMLInputElement;
    expect(cb.checked).toBe(false);
  });

  it('commentTreeEnabled:true 时渲染成开', () => {
    const cb = rowByLabel(
      displayTab(null, acts({ commentTreeEnabled: true })),
      '树状楼中楼',
    )?.querySelector('input') as HTMLInputElement;
    expect(cb.checked).toBe(true);
  });

  it('切换时只调用自己的 onToggle，不动 IP 属地', () => {
    const toggleCommentTree = vi.fn();
    const toggleCommentIp = vi.fn();
    const box = displayTab(null, acts({ toggleCommentTree, toggleCommentIp }));
    const cb = rowByLabel(box, '树状楼中楼')?.querySelector('input') as HTMLInputElement;

    cb.checked = true;
    cb.dispatchEvent(new Event('change'));

    expect(toggleCommentTree).toHaveBeenCalledTimes(1);
    expect(toggleCommentTree).toHaveBeenCalledWith(true);
    expect(toggleCommentIp).not.toHaveBeenCalled();
  });
});
