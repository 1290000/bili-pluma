// @vitest-environment jsdom

/**
 * 「账号」Tab 的未登录引导卡（2026-11-27，ADR 0046 §五）。
 *
 * ## 它取代了什么
 *
 * 原来那句「还没有配置取流账号」只说**归因**（你没有），不说**后果**与**动作**。
 * 而新裁决是「不登录扩展账号也是正常用法」—— 用户需要知道的是
 * "我没损失什么、登录能多什么、要做点什么"。
 *
 * ## 三态触发条件（**不许**简化成 `!hasCredential`）
 *
 * | 条件 | 结果 |
 * | --- | --- |
 * | `!streamingReady` 且身份 ≠ `page` 且 `!unknown` | **渲染引导卡** |
 * | 身份 = `page` | **不渲染**（那是正常配置，不是"没登录"） |
 * | `unknown`（读到失败） | **不渲染**，也**一个按钮都不给**（不知道就别劝人扫码） |
 *
 * ## 已配置态**一个字都不许动**
 *
 * 有 `pb` 时的卡片 / 退出按钮 / 两步确认，全部原样 —— 本文件最后两条是回归守卫。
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

describe('★★★ 未登录 → 渲染引导卡', () => {
  it('★★★ extension + 无凭据 → `.acct-intro` 在，标题/说明都在', () => {
    /**
     * 反例：把 `showIntro` 改回 `false`（或删掉那段渲染）→ 本条必红。
     */
    const box = render(account(), 'extension');
    const intro = box.querySelector('.acct-intro');
    expect(intro).not.toBeNull();
    expect(intro?.querySelector('.acct-intro-title')?.textContent).toBe('尚未登录扩展账号');
    expect(intro?.querySelector('.acct-intro-text')?.textContent).toBe(
      '不登录也能查看画质信息、使用页内角标与净化；登录后可解锁更高画质',
    );
  });

  it('★★★ 画面里**不含**「还没有配置取流账号」（那句整句删除）', () => {
    const box = render(account(), 'extension');
    expect(box.textContent ?? '').not.toContain('还没有配置取流账号');
  });

  it('★★ 两个动作都在：主按钮「扫码登录取流账号」+ 次按钮「改用浏览器账号取流」', () => {
    const box = render(account(), 'extension');
    const labels = buttonsOf(box).map((b) => b.textContent ?? '');
    expect(labels).toContain('扫码登录取流账号');
    expect(labels).toContain('改用浏览器账号取流');
  });

  it('★★ 主按钮是 `.acct-btn.primary`，次按钮是 `.acct-btn.ghost`', () => {
    /**
     * 主/次的视觉差是「哪一个是推荐动作」的唯一线索。
     *
     * 反例：把 `acct-btn primary` 写成 `acct-btn`（漏了修饰类）→ 本条必红，
     * 而界面上两颗按钮会长得一模一样（`.ghost` 无边框，主按钮有边框但不实心）。
     */
    const box = render(account(), 'extension');
    const login = buttonsOf(box).find((b) => b.textContent === '扫码登录取流账号');
    const page = buttonsOf(box).find((b) => b.textContent === '改用浏览器账号取流');
    expect(login?.classList.contains('primary')).toBe(true);
    expect(page?.classList.contains('ghost')).toBe(true);
  });

  it('★★ 点「扫码登录取流账号」→ 调 `login()`（不是别的动作）', () => {
    const login = vi.fn();
    const box = accountTab(account(), Date.now(), 'play', acts('extension', { login }));
    const btn = buttonsOf(box).find((b) => b.textContent === '扫码登录取流账号');
    if (!btn) throw new Error('找不到扫码按钮');
    btn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(login).toHaveBeenCalledTimes(1);
  });

  it('★★ 点「改用浏览器账号取流」→ 调 `toggleStreamingIdentity("page")`', () => {
    /**
     * 反例：把参数写成 `'extension'`（或"取反"）→ 本条必红：
     * 用户点"改用浏览器账号"，结果又切回扩展账号，等于什么都没做。
     */
    const toggle = vi.fn();
    const box = accountTab(
      account(),
      Date.now(),
      'play',
      acts('extension', {
        toggleStreamingIdentity: toggle,
      }),
    );
    const btn = buttonsOf(box).find((b) => b.textContent === '改用浏览器账号取流');
    if (!btn) throw new Error('找不到"改用浏览器账号"按钮');
    btn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(toggle).toHaveBeenCalledWith('page');
  });

  it('★ 身份还没读到（`null`）→ 走保守判据，仍渲染引导卡', () => {
    expect(render(account(), null).querySelector('.acct-intro')).not.toBeNull();
  });

  it('★★ 自顶向下的顺序：引导卡 → 「主账号无需配置」小字 → 主账号卡', () => {
    /**
     * ADR 0046 §五 的结构是**有序**的，不是"三样都在就行"：
     * 用户先要知道"我没登录、但我没损失什么"，再看到"主账号不用配"，
     * 最后才是"这是谁"。小字原来挂在动作区下面（离主账号卡隔着两个按钮），
     * 读起来像一句附注 —— 所以这里钉住顺序。
     *
     * 反例：把那行小字挪回 `box.appendChild(actionsRow)` 之后 → 本条必红。
     */
    const box = render(account(), 'extension');
    const classes = [...box.children].map((n) => n.className);
    const introAt = classes.findIndex((c) => c.includes('acct-intro'));
    const noteAt = classes.findIndex((c) => c.includes('pane-note'));
    const primaryAt = classes.findIndex((c) => c.includes('acct-row') && c.includes('primary'));

    expect(introAt, '引导卡必须在最上面').toBe(0);
    expect(noteAt, '「主账号无需配置」那行必须在引导卡之后').toBeGreaterThan(introAt);
    expect(primaryAt, '主账号卡必须在那行小字之后').toBeGreaterThan(noteAt);
  });
});

describe('★★★ `page` 身份是**正常配置** → 不渲染引导卡', () => {
  it('★★★ identity=page + 无凭据 → 没有 `.acct-intro`', () => {
    /**
     * `page` 下 `hasCredential` 恒为 false（本来就不需要凭据）。
     * 只判 `!hasCredential` 会把这个**完全可用**的配置报成"还没登录" ——
     * 那正是 `isStreamingReady()` 存在的理由。
     *
     * 反例：把 `streamingIdentity !== 'page'` 这个合取项删掉 → 本条必红。
     */
    const box = render(account(), 'page');
    expect(box.querySelector('.acct-intro')).toBeNull();
    expect(box.textContent ?? '').not.toContain('尚未登录扩展账号');
  });
});

describe('★★★ `unknown`（读不到账号信息）→ 不渲染引导卡、**一个按钮都不给**', () => {
  it('★★★ unknown → 引导卡不渲染，且只有一个说明句', () => {
    /**
     * 不知道有没有配置时给「扫码登录」可能让用户白扫一次，
     * 给「退出」更可能删掉一个其实存在的账号（`tabs.ts` 的既有注释）。
     */
    const box = render(
      account({ playback: null, hasCredential: false, unknown: true }),
      'extension',
    );
    expect(box.querySelector('.acct-intro')).toBeNull();
    expect(box.textContent ?? '').toContain('账号信息读取失败');
    expect(box.textContent ?? '').not.toContain('尚未登录扩展账号');
  });

  it('★★★ unknown → **一个按钮都没有**（连重新登录都不给）', () => {
    const box = render(
      account({ playback: null, hasCredential: false, unknown: true }),
      'extension',
    );
    expect(buttonsOf(box).map((b) => b.textContent ?? '')).toEqual([]);
  });
});

describe('★★ focus=login：一次性说明 + 主按钮已就位', () => {
  it('★★ 有那句「扫码登录后即可开启自动接管取流」', () => {
    /**
     * 用户是被画质 Tab 的开关"传送"过来的，必须知道**为什么到了这里**。
     *
     * 反例：把 `panel.ts` 里传 `accountFocus` 的那一处删掉 → 本条必红。
     */
    const box = render(account(), 'extension', 'login');
    expect(box.textContent ?? '').toContain('扫码登录后即可开启自动接管取流');
  });

  it('★ focus 为 null（用户自己点进来的）→ **没有**那句说明', () => {
    const box = render(account(), 'extension', null);
    expect(box.textContent ?? '').not.toContain('扫码登录后即可开启自动接管取流');
  });
});

describe('★★ 已配置态**一个字都不许动**（回归守卫）', () => {
  it('★★ 有 pb + 有密文 → 不渲染引导卡，卡片与两个按钮原样', () => {
    const box = render(configured(), 'extension');
    expect(box.querySelector('.acct-intro')).toBeNull();
    expect(box.querySelector('.acct-row.playback')).not.toBeNull();
    const labels = buttonsOf(box).map((b) => b.textContent ?? '');
    expect(labels).toContain('重新登录');
    expect(labels).toContain('退出取流账号');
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
});
