// @vitest-environment jsdom

/**
 * 「账号」Tab 的解剖：**未登录态只剩三样东西**，主操作是实心的扫码按钮。
 *
 * ## 这一块的形状在 2026-11-27 一天里改了两轮
 *
 * | 版本 | 未登录时长什么样 |
 * | --- | --- |
 * | 原状 | 一句「还没有配置取流账号」+ 一个 ghost 登录按钮 |
 * | 白天 | 引导卡 `.acct-intro`（标题 + 说明 + 扫码/改用浏览器账号 两个按钮） |
 * | **23:14 定稿** | **引导卡整块删除**；只剩「扫码登录取流账号」按钮（**实心主操作** + 扫码图标）+ 「主账号无需配置」小字 + A 卡 |
 *
 * 用户删卡的理由：账号页本来就只有一个动作（扫码），那张卡只是把按钮又包了一层，
 * 还把"未登录"当成一件需要被解释的事。
 *
 * ## 本文件守什么
 *
 * 1. 引导卡**真的没了**（DOM 里没有任何 `.acct-intro`）—— 反向断言，防加回来
 * 2. 未登录时扫码按钮是**实心主操作**（`acct-btn accent`）+ 扫码图标 ——
 *    它是这个页面上唯一的下一步，不能再退回"一段灰字"
 * 3. `unknown`（读不到账号资料）→ **一个按钮都不给**
 * 4. 已配置态**一个字都不许动**（重新登录仍是 ghost、退出仍是两步确认）
 * 5. 被两个开关"送过来"时那句一次性说明在；自己点进来时不在
 */

import { describe, expect, it, vi } from 'vitest';

import { accountTab } from '../../../../src/content/panel/tabs';
import type { AccountView } from '../../../../src/content/panel/panel-data';
import type { StreamingIdentity } from '../../../../src/shared/constants/streaming-identity';

function account(overrides: Partial<AccountView> = {}): AccountView {
  return {
    primary: { uname: '主账号', level: 6, loggedIn: 'yes', source: 'live' },
    playback: null,
    unknown: false,
    hasCredential: false,
    needsLogin: false,
    proxyEnabled: true,
    ...overrides,
  };
}

/** 已配置态：有 `pb`、有密文 */
function configured(overrides: Partial<AccountView> = {}): AccountView {
  return account({
    playback: {
      uname: '取流昵称',
      mid: 2,
      vipLabel: 'annual',
      expireAt: null,
      healthy: true,
      checkedAt: 0,
      reason: null,
    },
    hasCredential: true,
    ...overrides,
  });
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

function render(
  view: AccountView,
  identity: StreamingIdentity | null,
  focus: 'login' | null = null,
) {
  return accountTab(view, Date.now(), 'play', acts(identity), focus);
}

function buttonsOf(box: HTMLElement): HTMLButtonElement[] {
  return [...box.querySelectorAll('button')] as HTMLButtonElement[];
}

function loginBtnOf(box: HTMLElement): HTMLButtonElement | undefined {
  return buttonsOf(box).find((b) => (b.textContent ?? '').includes('扫码登录取流账号'));
}

describe('★★★ 引导卡已删除（2026-11-27 23:14）', () => {
  it('★★★ 未登录 → DOM 里**没有** `.acct-intro`（防加回来）', () => {
    /**
     * 反例：把 `tabs.ts` 里那个 intro 块加回一行（哪怕只是个空 div.acct-intro）
     * → 本条必红。
     *
     * ⚠️ 同时它也是"DOM 与 CSS 成对"的另一半：`.acct-intro*` 三条规则也删了，
     * `ui-class-contract` 的反向断言会抓住"DOM 有类名、CSS 没有"。
     */
    const box = render(account(), 'extension');
    expect(box.querySelector('.acct-intro')).toBeNull();
    expect(box.textContent ?? '').not.toContain('尚未登录扩展账号');
  });

  it('★★ 那句「不登录也能查看画质信息…」一并消失（它是卡里的正文）', () => {
    const box = render(account(), 'extension');
    expect(box.textContent ?? '').not.toContain('不登录也能查看画质信息');
  });
});

describe('★★★ 未登录：扫码按钮是**实心主操作**', () => {
  it('★★★ 只有一颗登录按钮，且带 `accent`（实心）', () => {
    /**
     * 反例：把 `tabs.ts` 里 `pb ? 'acct-btn ghost' : 'acct-btn accent'` 改回
     * 一律 `ghost` → 本条必红。
     */
    const box = render(account(), 'extension');
    const login = loginBtnOf(box);
    expect(login, '未登录时必须给登录入口').toBeDefined();
    expect(login?.classList.contains('accent'), '未登录时它是唯一的主操作，必须实心').toBe(true);
  });

  it('★★ 按钮带**扫码图标**（"这是个控件"的视觉锚点）', () => {
    /**
     * 用户 23:07：「看起来不像一个真的可点击控件」。除了实心 + 30px 高，
     * 还需要一个图标 —— 图标是"这是控件"的通用信号。
     *
     * 断言 `svg` 存在且 `aria-hidden="true"`（读屏靠按钮的 aria-label）。
     */
    const box = render(account(), 'extension');
    const svg = loginBtnOf(box)?.querySelector('svg');
    expect(svg, '主按钮缺图标').not.toBeNull();
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
  });

  it('★★ 可见文案仍是「扫码登录取流账号」，`aria-label` 也是这句', () => {
    const box = render(account(), 'extension');
    const login = loginBtnOf(box);
    expect(login?.textContent).toContain('扫码登录取流账号');
    expect(login?.getAttribute('aria-label')).toBe('扫码登录取流账号');
  });

  it('★★ 点它调 `login()`（不是别的动作）', () => {
    const login = vi.fn();
    const box = accountTab(account(), Date.now(), 'play', acts('extension', { login }));
    const btn = loginBtnOf(box);
    if (!btn) throw new Error('找不到扫码按钮');
    btn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(login).toHaveBeenCalledTimes(1);
  });

  it('★ 身份还没读到（`null`）→ 也照常给登录入口（保守一侧）', () => {
    expect(loginBtnOf(render(account(), null))).toBeDefined();
  });
});

describe('★★★ `unknown`（读不到账号信息）→ 不渲染按钮', () => {
  it('★★★ unknown → 一句说明，**一个按钮都没有**', () => {
    /**
     * 不知道有没有配置时给「扫码登录」可能让用户白扫一次，
     * 给「退出」更可能删掉一个其实存在的账号（`tabs.ts` 的既有注释）。
     */
    const box = render(
      account({ playback: null, hasCredential: false, unknown: true }),
      'extension',
    );
    const text = box.textContent ?? '';
    expect(text).toContain('账号信息读取失败');
    expect(buttonsOf(box)).toEqual([]);
  });
});

describe('★★ 被"送过来"时的一句说明', () => {
  it('★★ focus=login → 有「扫码登录取流账号后即可开启」', () => {
    /**
     * 两个开关（使用取流账号播放 / 首页推荐流）在没有前置条件时都会把用户送到这里。
     * 用户需要一个"为什么我到了这页"的答案。
     *
     * 反例：把 `panel.ts` 里传 `accountFocus` 的那一处删掉 → 本条必红。
     */
    const box = render(account(), 'extension', 'login');
    expect(box.textContent ?? '').toContain('扫码登录取流账号后即可开启');
  });

  it('★ focus 为 null（用户自己点进来的）→ **没有**那句说明', () => {
    const box = render(account(), 'extension', null);
    expect(box.textContent ?? '').not.toContain('扫码登录取流账号后即可开启');
  });
});

describe('★★ 已配置态**一个字都不许动**（回归守卫）', () => {
  it('★★ 有 pb + 有密文 → 卡片在、「重新登录」是 **ghost**、「退出取流账号」在', () => {
    const box = render(configured(), 'extension');
    expect(box.querySelector('.acct-intro')).toBeNull();
    expect(box.querySelector('.acct-row.playback')).not.toBeNull();

    const labels = buttonsOf(box).map((b) => b.textContent ?? '');
    expect(labels).toContain('重新登录');
    expect(labels).toContain('退出取流账号');

    const relogin = buttonsOf(box).find((b) => b.textContent === '重新登录');
    expect(relogin?.classList.contains('ghost'), '已配置的「重新登录」不是主任务，保持次要').toBe(
      true,
    );
    expect(relogin?.classList.contains('accent')).toBe(false);
  });

  it('★★ 退出仍是两步确认（第一次点击只换文案，不发请求）', () => {
    const logout = vi.fn(async () => ({ ok: true }));
    const box = accountTab(configured(), Date.now(), 'play', acts('extension', { logout }));
    const remove = buttonsOf(box).find((b) => b.textContent === '退出取流账号');
    if (!remove) throw new Error('找不到退出按钮');

    remove.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(remove.textContent).toBe('确认退出');
    expect(logout, '第一次点击不该发请求').not.toHaveBeenCalled();
  });

  it('★★ 「主账号无需配置」那行小字仍在（用户没要求删）', () => {
    const box = render(account(), 'extension');
    expect(box.textContent ?? '').toContain('主账号无需配置，自动沿用浏览器当前登录状态');
  });

  it('★ 顺序：小字在 A 卡之前（引导卡没了，它成了第一行）', () => {
    const box = render(account(), 'extension');
    const classes = [...box.children].map((n) => n.className);
    const noteAt = classes.findIndex((c) => c.includes('pane-note'));
    const primaryAt = classes.findIndex((c) => c.includes('acct-row') && c.includes('primary'));
    expect(noteAt, '小字必须在 A 卡之前').toBeGreaterThanOrEqual(0);
    expect(primaryAt).toBeGreaterThan(noteAt);
  });
});
