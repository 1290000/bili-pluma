// @vitest-environment jsdom

/**
 * 「切换取流账号」那行（2026-11-27 23:10）。
 *
 * ## 用户截图里的问题
 *
 * 卡片下方一个**孤零零的蓝色 ⇄**、离卡片很远、没有任何文字 —— 读不出那是"切换账号"。
 *
 * 现在它是一行**右对齐、带文字**的动作：`⇄ 切换取流账号`。
 * 可见文字只说**动作**；"当前用谁、点了变成谁"仍完整保留在 `title` / `aria-label` 里
 * （读屏与悬停拿到的信息一个字没少）。
 *
 * ## 判据与点击行为**一个字没改**
 *
 * 它仍然是 `toggleStreamingIdentity(identity === 'extension' ? 'page' : 'extension')`，
 * 仍然只在「开关开着 + 有账号」时渲染（既有 `if (a.proxyEnabled === true && a.hasCredential)`
 * 条件一行未动），未知身份仍然不可点 + `title` 说明。
 */

import { describe, expect, it, vi } from 'vitest';

import { accountTab } from '../../../../src/content/panel/tabs';
import type { AccountView } from '../../../../src/content/panel/panel-data';
import type { StreamingIdentity } from '../../../../src/shared/constants/streaming-identity';

function account(overrides: Partial<AccountView> = {}): AccountView {
  return {
    primary: { uname: '主账号', level: 6, loggedIn: 'yes', source: 'live' },
    playback: {
      uname: '取流昵称',
      mid: 2,
      vipLabel: 'annual',
      expireAt: null,
      healthy: true,
      checkedAt: 0,
      reason: null,
    },
    unknown: false,
    hasCredential: true,
    needsLogin: false,
    proxyEnabled: true,
    ...overrides,
  };
}

function acts(identity: StreamingIdentity | null, overrides: Record<string, unknown> = {}) {
  return {
    login: () => undefined,
    logout: async () => ({ ok: true }),
    streamingIdentity: identity,
    toggleStreamingIdentity: () => undefined,
    notifyResult: () => undefined,
    ...overrides,
  };
}

function render(identity: StreamingIdentity | null, overrides: Record<string, unknown> = {}) {
  return accountTab(account(), Date.now(), 'play', acts(identity, overrides));
}

/** 切换行那一颗按钮 */
function toggleBtn(box: HTMLElement): HTMLButtonElement | null {
  return box.querySelector('.acct-pill-row .acct-identity-btn');
}

describe('★★★ 有名字、右对齐、命中区够大', () => {
  it('★★★ 可见文字是「切换取流账号」（不再只是一个孤儿图标）', () => {
    /**
     * 反例：把 `el('span', 'acct-identity-text', '切换取流账号')` 那行删掉
     * （只留图标）→ 本条必红。
     */
    const btn = toggleBtn(render('extension'));
    expect(btn?.textContent).toContain('切换取流账号');
  });

  it('★★ 它挂在 `.acct-pill-row` 里（容器负责右对齐）', () => {
    const box = render('extension');
    const row = box.querySelector('.acct-pill-row');
    expect(row).not.toBeNull();
    expect(toggleBtn(box)).not.toBeNull();
  });

  it('★★ `title` / `aria-label` 仍保留完整语义（含"点击改为…"）', () => {
    /**
     * 可见文字只说动作；"当前用谁、点了变成谁"必须还能拿到 ——
     * 否则就是 2026-11-16 那次"把语义全塞进图标"的复现。
     */
    const btn = toggleBtn(render('extension'));
    expect(btn?.getAttribute('aria-label')).toContain('点击改为');
    expect(btn?.title).toContain('点击改为');
  });

  it('★ 图标仍在（12px，与文字并列）', () => {
    const svg = toggleBtn(render('extension'))?.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute('width')).toBe('12');
  });
});

describe('★★ 点击行为一个字没改', () => {
  it('★★ `extension` → 点它切到 `page`', () => {
    const toggle = vi.fn();
    const btn = toggleBtn(render('extension', { toggleStreamingIdentity: toggle }));
    if (!btn) throw new Error('找不到切换按钮');
    btn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(toggle).toHaveBeenCalledWith('page');
  });

  it('★★ `page` → 点它切回 `extension`', () => {
    const toggle = vi.fn();
    const btn = toggleBtn(render('page', { toggleStreamingIdentity: toggle }));
    if (!btn) throw new Error('找不到切换按钮');
    btn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(toggle).toHaveBeenCalledWith('extension');
  });

  it('★★ 未知身份（`null`）→ 渲染但**不可点**，`title` 说明原因', () => {
    const btn = toggleBtn(render(null));
    expect(btn).not.toBeNull();
    expect(btn?.disabled).toBe(true);
    expect(btn?.title).toContain('还没读到取流身份设置');
  });

  it('★ 开关关着 / 没账号 → 整行不渲染（既有条件未动）', () => {
    const off = accountTab(account({ proxyEnabled: false }), Date.now(), 'play', acts('extension'));
    expect(off.querySelector('.acct-pill-row')).toBeNull();

    const noCred = accountTab(
      account({ hasCredential: false, playback: null }),
      Date.now(),
      'play',
      acts('extension'),
    );
    expect(noCred.querySelector('.acct-pill-row')).toBeNull();
  });
});
