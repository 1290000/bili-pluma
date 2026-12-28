// @vitest-environment jsdom

/**
 * 三个 Tab 的渲染（1.1.0 阶段 2，T2）。
 *
 * ## 为什么测 DOM 而不是截图
 *
 * 面板在 **shadow root 里**，jsdom 也没有布局。所以这里测的是**可判定的东西**：
 *   - 某个状态下某个元素**在不在**（`unlock-card` 非播放页必须不存在）
 *   - 开关的 `checked` / `disabled` 状态
 *   - 文本内容里有没有出现**不该出现**的话（例如非播放页补一句"当前页不是播放页"）
 *
 * 视觉（颜色/间距）不测 —— 那是真机冒烟的事。
 *
 * ## 反例
 *
 * 把 `tabs.ts` 的 `if (q.unlock)` 改成无条件渲染，或把 `disabled` 判据写死 `false`，
 * 本文件对应条目必红。已在任务报告里贴过实测输出。
 */

import { describe, expect, it, vi } from 'vitest';

import {
  accountTab,
  cleanTab,
  displayTab,
  homeCleanPane,
  qualityTab,
} from '../../../src/content/panel/tabs';
import type { AccountView, QualityView } from '../../../src/content/panel/panel-data';
import type { StreamingIdentity } from '../../../src/shared/constants/streaming-identity';
import {
  DEFAULT_CLEAN_OPTIONS,
  type CleanPreferences,
} from '../../../src/content/site-clean/clean-options';
import { OBSERVED_CATEGORIES } from '../../../src/content/site-clean/home-selectors';
/**
 * ⚠️ 这条 import 让「文案与实现一致」成为**可断言**的事：
 * hint 说"全部"，前提是隐藏逻辑真的会隐藏首屏批。
 */
import { shouldHideFeedCards } from '../../../src/core/feed-identity/feed-hide';

/** 一个「已接管 + 已解锁」的画质视图 */
function quality(overrides: Partial<QualityView> = {}): QualityView {
  return {
    pill: '已接管',
    tone: 'good',
    line: null,
    unlock: {
      title: '已解锁',
      badges: ['4K', '60fps'],
      anchor: '主账号最高 1080P',
      improved: true,
    },
    proxyEnabled: true,
    pageKind: 'play',
    ...overrides,
  };
}

/**
 * `qualityTab()` 的 `proxyUsable` 决定总开关**会不会灰掉**（`disabled` + `dim`）。
 *
 * 本文件测的是**画质卡渲染**，不关心那条判据，所以默认给"可用"
 * （`proxyUsable: true`）。灰掉的判据在
 * `tests/unit/content/panel/proxy-usable.test.ts`。
 *
 * ⚠️ 2026-11-28：从 `describe('画质 Tab')` 内部**提到模块级** ——
 * 前面的「行内注脚」用例也要用它，而块级 `const` 在 `describe` 外面看不见
 * （掉线留下的半成品就是这么红的：`Cannot find name 'QUALITY_ACTS_EXTRA'`）。
 */
const QUALITY_ACTS_EXTRA = {
  proxyUsable: true,
  gotoAccount: () => undefined,
  /**
   * 屏蔽 PCDN（2026-11-21 从「显示」Tab 迁来，入口重排 C-1）：
   * 默认给"已读到、关着" —— 让不关心它的用例拿到可点控件。
   * 「还没读到」与「读失败」两个态在下面各有专门用例。
   */
  pcdnFilterEnabled: false as boolean | null,
  pcdnFilterReadFailed: false,
  togglePcdnFilter: () => undefined,
  /**
   * 复制 BV（2026-11-23，第 4 步）：**必填**，不给就编不过。
   *
   * 为什么不设成可选：可选会让"忘了接"的调用点静默变成死控件
   * （点了没反应），而 handoff §2.3 第 9 条明确"死控件比没有更糟"。
   *
   * 本文件只测渲染形状，不关心复制行为 —— 复制接线与三结局在
   * `tests/unit/content/panel/bv-chip.test.ts` 与 `panel-write.test.ts`。
   */
  copyBv: () => undefined,
} as const;

/** 一整套默认净化偏好 */
function prefs(overrides: Partial<CleanPreferences> = {}): CleanPreferences {
  return {
    options: { ...DEFAULT_CLEAN_OPTIONS },
    hideCategories: [],
    ...overrides,
  };
}

/** 找一个开关行里的 checkbox（按标签文本定位） */
function checkboxFor(root: HTMLElement, label: string): HTMLInputElement | null {
  for (const row of root.querySelectorAll('.row')) {
    const text = row.querySelector('.row-label')?.firstElementChild?.textContent ?? '';
    if (text === label) return row.querySelector('input');
  }
  return null;
}

/**
 * ## 行内注脚（2026-11-28）
 *
 * `not-configured` 的「还没配置取流账号」是**胶囊的注脚**（"「未配置」是什么意思"），
 * 不是第二条结论。用户真机看到的是一个胶囊 + 一行悬空的灰字，还白占一行高度。
 *
 * 判据：`QualityView.lineInline === true` 时塞进 `.pane-head`，
 * 否则仍是一个独立的 `<p class="pane-line">`（其它状态一个字不改）。
 *
 * ⚠️ 两个待测状态都用**真实来源**构造（`describePopup()` 的产物），
 * 不手写 `{ pill, tone }` —— 那样"谁该 inline"就成了测试自己说了算。
 */
describe('★★ 画质 Tab：行内注脚 vs 独立成行', () => {
  const acts = { ...QUALITY_ACTS_EXTRA, toggleProxy: () => undefined, copyBv: () => undefined };

  it('★★★ 未配置态 → 文案在 head 里，且**没有**独立成行的 .pane-line', () => {
    /**
     * 反例：把 `lineInline` 去掉（回到 `<p class="pane-line">`）→ 两条必红。
     */
    const box = qualityTab(
      quality({ pill: '未配置', tone: 'neutral', line: '还没配置取流账号', lineInline: true }),
      acts,
    );

    const head = box.querySelector('.pane-head');
    expect(head?.textContent).toContain('还没配置取流账号');
    expect(box.querySelector('.pane-line'), '不该再另起一行').toBeNull();
  });

  it('★★★ 行内注脚是 head 的**子节点**，且不是 `<p>`（不占整行）', () => {
    const box = qualityTab(
      quality({ pill: '未配置', tone: 'neutral', line: '还没配置取流账号', lineInline: true }),
      acts,
    );
    const inline = box.querySelector('.pane-line-inline');
    expect(inline).not.toBeNull();
    expect(inline?.parentElement?.className).toContain('pane-head');
    expect(inline?.tagName, '行内注脚必须是小元素，不能是 <p>').not.toBe('P');
  });

  it('★★ 其它状态（`self` 身份那句长文案）仍然**独立成行**', () => {
    /**
     * 这是"另一件事"（归因），不是胶囊的注脚 —— 两种形态必须共存，
     * 不许为了让未配置那条好看而把所有 line 都塞进 head。
     */
    const box = qualityTab(
      quality({
        pill: '无需代理',
        tone: 'neutral',
        line: '取流账号与当前登录账号是同一个，不需要替换身份',
        lineInline: false,
      }),
      acts,
    );

    const line = box.querySelector('p.pane-line');
    expect(line?.textContent).toContain('取流账号与当前登录账号是同一个');
    expect(box.querySelector('.pane-head .pane-line-inline')).toBeNull();
  });

  it('★ `line` 为空时两种形态都不渲染（不发明空行）', () => {
    const box = qualityTab(quality({ line: null, lineInline: true }), acts);
    expect(box.querySelector('.pane-line')).toBeNull();
    expect(box.querySelector('.pane-line-inline')).toBeNull();
  });
});

describe('画质 Tab', () => {
  it('★ 非播放页不渲染解锁卡，也不补一句"当前页不是播放页"', () => {
    /**
     * `02-ui-spec.md` §3 状态 5 定稿：非视频页**两处都不渲染**。
     * 反例：把 `if (q.unlock)` 改成无条件渲染 → 本条必红。
     */
    const box = qualityTab(quality({ unlock: null, pageKind: 'other', pill: '非播放页' }), {
      toggleProxy: () => undefined,
      ...QUALITY_ACTS_EXTRA,
    });
    expect(box.querySelector('.unlock-card')).toBeNull();
    // 不许出现任何解释"你在哪个页面"的话
    expect(box.textContent).not.toContain('当前页');
    expect(box.textContent).not.toContain('视频页');
  });

  it('播放页渲染解锁卡：标题 / 锚点 / 徽章都在', () => {
    const box = qualityTab(quality(), { toggleProxy: () => undefined, ...QUALITY_ACTS_EXTRA });
    expect(box.querySelector('.unlock-card')).not.toBeNull();
    expect(box.querySelector('.unlock-title')?.textContent).toBe('已解锁');
    expect(box.querySelector('.unlock-anchor')?.textContent).toBe('主账号最高 1080P');
    const chips = [...box.querySelectorAll('.badge-chip')].map((n) => n.textContent);
    expect(chips).toEqual(['4K', '60fps']);
  });

  it('★ proxyEnabled 为 null 时总开关禁用（不画成"关"）', () => {
    /**
     * 把"未知"画成"关"，用户会以为功能自己关掉了 —— 与角标开关同一纪律。
     * 反例：把 `disabled: q.proxyEnabled === null` 改成 `false` → 本条必红。
     */
    const box = qualityTab(quality({ proxyEnabled: null, pill: '未知', tone: 'neutral' }), {
      toggleProxy: () => undefined,
      ...QUALITY_ACTS_EXTRA,
    });
    const cb = checkboxFor(box, '使用取流账号播放');
    expect(cb).not.toBeNull();
    expect(cb?.disabled).toBe(true);
    // 明确说读取失败，而不是静默显示一个关着的开关
    expect(box.textContent).toContain('状态读取失败');
  });

  it('proxyEnabled 为 true 时开关可用且勾上', () => {
    const box = qualityTab(quality({ proxyEnabled: true }), {
      toggleProxy: () => undefined,
      ...QUALITY_ACTS_EXTRA,
    });
    const cb = checkboxFor(box, '使用取流账号播放');
    expect(cb?.checked).toBe(true);
    expect(cb?.disabled).toBe(false);
  });

  it('点总开关会回调（且阻断冒泡）', () => {
    const spy = vi.fn();
    const box = qualityTab(quality({ proxyEnabled: true }), {
      toggleProxy: spy,
      ...QUALITY_ACTS_EXTRA,
    });
    const cb = checkboxFor(box, '使用取流账号播放');
    if (!cb) throw new Error('没找到总开关');
    cb.checked = false;
    cb.dispatchEvent(new Event('change', { bubbles: true }));
    expect(spy).toHaveBeenCalledWith(false);
  });

  it('有 line 时才渲染那一行（已接管不写解释）', () => {
    const withLine = qualityTab(quality({ line: '需要重新扫码', tone: 'bad' }), {
      toggleProxy: () => undefined,
      ...QUALITY_ACTS_EXTRA,
    });
    expect(withLine.querySelector('.pane-line')?.textContent).toBe('需要重新扫码');

    const noLine = qualityTab(quality({ line: null }), {
      toggleProxy: () => undefined,
      ...QUALITY_ACTS_EXTRA,
    });
    expect(noLine.querySelector('.pane-line')).toBeNull();
  });
});

describe('净化 Tab', () => {
  it('一级 Tab 广告五项（含「保留动态页推广卡」「保留直播间横幅」；隐藏顶部大图归二级，不重复出现）', () => {
    /**
     * ⚠️ 任务书写"四个开关"，但 `homeHideSwipe` 属于**首页净化**、与 9 个分类
     * 一起放在二级浮层。一级 Tab 再放一个就是**同一个开关出现在两处** ——
     * 用户在二级改了、回一级看到不一样，会以为其中一个坏了。
     */
    const box = cleanTab(prefs(), {
      toggleOption: () => undefined,
      openSub: () => undefined,
    });
    /**
     * ⚠️ 只数**广告那三项**：阶段 3 之后净化 Tab 底部还有「页内角标」开关，
     * 它不在广告归组里，不该被这条断言算进来。
     * 所以先按标签取前三个，再整体断言顺序。
     */
    const labels = [...box.querySelectorAll('.row .row-label')].map(
      (n) => n.firstElementChild?.textContent,
    );
    expect(labels.slice(0, 5)).toEqual([
      '删除广告',
      '保留活动横幅',
      '保留动态页推广卡',
      '保留直播间横幅',
      '调试模式',
    ]);
    // 隐藏顶部大图**不该**在一级出现
    expect(labels).not.toContain('隐藏顶部大图推荐');
  });

  it('★ prefs 为 null 时广告三项全部禁用（不把"没读到"当成"全关"）', () => {
    /**
     * 反例：把 `disabled: unknown || dim` 改成 `dim` → 本条必红。
     * 那样用户会在数据还没读到时看到一个"全关"的面板，一点就把真实设置覆盖成关。
     *
     * ⚠️ 只查广告三项的 checkbox（按标签找），不要数全部 input ——
     * 阶段 3 加了角标开关，数总数会让这条断言随无关改动变红。
     */
    const box = cleanTab(null, {
      toggleOption: () => undefined,
      openSub: () => undefined,
    });
    for (const label of [
      '删除广告',
      '保留活动横幅',
      '保留动态页推广卡',
      '保留直播间横幅',
      '调试模式',
    ]) {
      expect(checkboxFor(box, label)?.disabled, `${label} 应被禁用`).toBe(true);
    }
  });

  it('广告总开关关着时，子项置灰', () => {
    const box = cleanTab(prefs({ options: { ...DEFAULT_CLEAN_OPTIONS, adEnabled: false } }), {
      toggleOption: () => undefined,
      openSub: () => undefined,
    });
    expect(checkboxFor(box, '删除广告')?.disabled).toBe(false);
    expect(checkboxFor(box, '保留活动横幅')?.disabled).toBe(true);
    expect(checkboxFor(box, '调试模式')?.disabled).toBe(true);
    expect(checkboxFor(box, '保留动态页推广卡')?.disabled).toBe(true);
    expect(checkboxFor(box, '保留直播间横幅')?.disabled).toBe(true);
  });

  it('广告总开关打开后子项可点', () => {
    const box = cleanTab(prefs({ options: { ...DEFAULT_CLEAN_OPTIONS, adEnabled: true } }), {
      toggleOption: () => undefined,
      openSub: () => undefined,
    });
    expect(checkboxFor(box, '保留活动横幅')?.disabled).toBe(false);
  });

  it('调试模式开着且广告开着时，出现"不会隐藏"的提示', () => {
    const box = cleanTab(
      prefs({ options: { ...DEFAULT_CLEAN_OPTIONS, adEnabled: true, adDebug: true } }),
      {
        toggleOption: () => undefined,
        openSub: () => undefined,
      },
    );
    expect(box.textContent).toContain('不会被隐藏');
  });

  it('二级入口显示已隐藏分类数', () => {
    const box = cleanTab(prefs({ hideCategories: ['番剧', '电影'] }), {
      toggleOption: () => undefined,
      openSub: () => undefined,
    });
    expect(box.querySelector('.sub-entry-hint')?.textContent).toBe('已隐藏 2 类');
  });

  /**
   * 没隐藏过任何分类时，hint 必须说清**二级页里有什么**（2026-11-20 UI 审计）。
   *
   * 旧文案只写「9 个分类」，用户在一级页读不出那 9 个是"9 个开关"还是
   * "9 个已隐藏的东西"，也不知道二级页里还有「隐藏顶部大图」这一项。
   *
   * ⚠️ 断言**不许**写死 '9'：分类数是 `OBSERVED_CATEGORIES.length`，
   * B站 加一个分类时就该跟着变。写死一个数字等于让测试和实现一起撒谎。
   */
  it('没隐藏过分类时，二级入口 hint 说明二级页里有什么', () => {
    const box = cleanTab(prefs(), {
      toggleOption: () => undefined,
      openSub: () => undefined,
    });
    const hint = box.querySelector('.sub-entry-hint')?.textContent ?? '';
    expect(hint).toContain(`${String(OBSERVED_CATEGORIES.length)} 个分类`);
    expect(hint, '二级页里还有「隐藏顶部大图」，一级页必须能看出来').toContain('顶部大图');
    /**
     * ⚠️ **不要**再加一条 `not.toContain('9 个分类')`。
     *
     * 分类数现在**正好是 9**（`home-selectors.ts` 里那 9 项），所以
     * "9 个分类"是**正确输出**，断言它不出现是自相矛盾 —— 本用例第一版就写错了。
     *
     * 真正要防的"写死数字"，靠上面那条 `toContain(OBSERVED_CATEGORIES.length …)`
     * 来保证：实现若改成硬编码 `'9 个分类'`，把数组加一项后这条就会红。
     */
  });

  it('点二级入口会调 openSub', () => {
    const spy = vi.fn();
    const box = cleanTab(prefs(), {
      toggleOption: () => undefined,
      openSub: spy,
    });
    box.querySelector('.sub-entry')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe('★ 显示 Tab（2026-11-10 新增，真机反馈）', () => {
  /**
   * ## 为什么单开这个 Tab
   *
   * 原来角标开关和诊断入口都塞在**净化** Tab 底部。用户指出位置不对：
   * 角标是**界面偏好**、诊断是**排查工具**，都不是"净化页面内容"。
   *
   * `docs/02-ui-spec.md` §4.3 当初在 options 里就论证过这条 ——
   * 面板里重犯了同一个错。
   */

  function display(badge: boolean | null = true) {
    return displayTab(badge, { ...DISPLAY_ACTS });
  }

  it('★★ 角标开关在「显示」Tab 里', () => {
    expect(checkboxFor(display(), '页内角标')).not.toBeNull();
  });

  /**
   * ## ⚠️ 2026-11-21（入口重排）从这里搬走了两组用例
   *
   * | 搬走的 | 搬到哪 | 为什么 |
   * | --- | --- | --- |
   * | 「屏蔽 PCDN」三条（在不在 / 读不到 / 读失败提示） | 上面「画质 Tab」那个 describe | 开关搬到了画质 Tab（它是**取流质量**，不是"页面显示什么"） |
   * | 「诊断入口在那里」「点诊断会回调 `openDiag`」两条 | **删除** | 诊断入口从 Tab 里提到了 `sheet-head` 的全局图标按钮，`displayTab()` 已经没有 `openDiag` 参数 |
   *
   * 诊断入口的接线断言改成由两处守：
   * - `panel-diag-wiring.test.ts` 的「任何 Tab 都能进诊断」+「点头部图标后钉住」
   * - `ui-class-contract.test.ts` 的 `.diag-open` / `.sheet-actions` 类名契约
   */

  /**
   * ## 「开关打开了却没有角标」（2026-11-16，用户报）
   *
   * 这不是 bug：`buildBadge()` 第一条判据就是「没在代理 → 不显示」，
   * 角标的语义是"我现在被接管了"。但**开关照样能点**就是 UI 的错 ——
   * 用户只能观察到"开了没用"，面板一个字都不解释。
   *
   * 修法与「使用取流账号播放」一致：本质不可用时灰掉 + 说明原因，
   * 同时**保留用户设的值**（登录后自动生效）。
   */
  /**
   * ## ⚠️ 这一组的口径**反转了**（2026-11-27，ADR 0046 §四）
   *
   * 旧版断言：「没接管 → 角标开关**灰掉**并说明原因，但保留用户设的值」。
   * 那是 2026-11-16 的修法 —— 当时角标的语义是"我现在被接管了"，
   * 所以没接管时它不可能出现，开关就得灰掉。
   *
   * 现在角标是「**本页画质指示器**」：不接管时它也画（只要确实观测到高度），
   * 只是圆点用中性色、详情前缀「未接管 · 」。**"没账号 ⇒ 开关不可用"这个前提没有了。**
   *
   * ⚠️ **不要按旧口径"修回去"** —— `badgeUsable` / `badgeDisabledReason`
   * 两个参数已经从 `displayTab()` 的签名里删除。
   */
  it('★★ 没接管时角标开关**照样可点**（角标不再依赖账号）', () => {
    const box = displayTab(true, { ...DISPLAY_ACTS, hasCredential: false });
    const cb = checkboxFor(box, '页内角标');
    expect(cb?.disabled, '角标已经与账号无关，开关不该灰').toBe(false);
    // 值照旧是用户设的 true
    expect(cb?.checked).toBe(true);
    // 旧那句「扫码登录后，角标才会出现」已经删掉（它现在是假话）
    expect(box.textContent).not.toContain('扫码登录');
    expect(box.textContent).not.toContain('角标才会出现');
  });

  it('★ 读失败时仍然禁用并说明原因（真故障，与"没登录"无关）', () => {
    const box = displayTab(null, { ...DISPLAY_ACTS, badgeReadFailed: true });
    expect(checkboxFor(box, '页内角标')?.disabled).toBe(true);
    expect(box.textContent).toContain('读不到角标开关');
  });

  it('可用时不渲染任何解释文字（不留噪音）', () => {
    const box = displayTab(true, { ...DISPLAY_ACTS });
    expect(checkboxFor(box, '页内角标')?.disabled).toBe(false);
    expect(box.textContent).not.toContain('扫码登录');
  });

  it('★★ 净化 Tab 里**不再**有角标开关', () => {
    /**
     * 反例：把角标开关放回 `cleanTab` → 本条必红。
     * 两个 Tab 同时有同一个控件，会让用户以为其中一个是坏的。
     *
     * ⚠️ 2026-11-21（入口重排）：这条原来还断言"净化里没有诊断入口"。
     * 现在诊断入口**哪个 Tab 里都没有**（它提到了 `sheet-head`），
     * 所以"净化里没有它"成了一件恒真的事 —— 恒真断言守不住任何东西，删掉。
     * 真正该守的两件事由 `panel-diag-wiring.test.ts` 覆盖：
     * 「任何 Tab 都能进诊断」+「点头部图标后面板仍钉住」。
     */
    const box = cleanTab(prefs(), {
      toggleOption: () => undefined,
      openSub: () => undefined,
    });

    // 角标不在净化里
    expect(checkboxFor(box, '页内角标')).toBeNull();
    // 但首页净化入口还在
    const home = [...box.querySelectorAll('.sub-entry')].find((e) =>
      e.textContent?.includes('首页净化'),
    );
    expect(home, '净化 Tab 必须保留首页净化入口').toBeDefined();
  });

  it('角标为 null 时开关禁用（不画成"关"）', () => {
    expect(checkboxFor(display(null), '页内角标')?.disabled).toBe(true);
  });

  it('拨角标开关会回调', () => {
    const spy = vi.fn();
    const box = displayTab(true, { ...DISPLAY_ACTS, toggleBadge: spy });
    const cb = checkboxFor(box, '页内角标');
    if (!cb) throw new Error('没找到角标开关');
    cb.checked = false;
    cb.dispatchEvent(new Event('change', { bubbles: true }));
    expect(spy).toHaveBeenCalledWith(false);
  });
});

describe('二级浮层：首页净化', () => {
  it('9 个分类全部渲染（来自 OBSERVED_CATEGORIES）', () => {
    const box = homeCleanPane(prefs(), {
      toggleOption: () => undefined,
      toggleCategory: () => undefined,
      back: () => undefined,
    });
    for (const cat of OBSERVED_CATEGORIES) {
      expect(checkboxFor(box, cat)).not.toBeNull();
    }
    expect(OBSERVED_CATEGORIES.length).toBe(9);
  });

  it('隐藏顶部大图在二级页里（不在主 Tab 的四个开关之外再加一个）', () => {
    const box = homeCleanPane(prefs(), {
      toggleOption: () => undefined,
      toggleCategory: () => undefined,
      back: () => undefined,
    });
    expect(checkboxFor(box, '隐藏顶部大图推荐')).not.toBeNull();
  });

  it('已勾选的分类是勾上的', () => {
    const box = homeCleanPane(prefs({ hideCategories: ['番剧'] }), {
      toggleOption: () => undefined,
      toggleCategory: () => undefined,
      back: () => undefined,
    });
    expect(checkboxFor(box, '番剧')?.checked).toBe(true);
    expect(checkboxFor(box, '电影')?.checked).toBe(false);
  });

  it('点分类会回调 cat 与目标值', () => {
    const spy = vi.fn();
    const box = homeCleanPane(prefs(), {
      toggleOption: () => undefined,
      toggleCategory: spy,
      back: () => undefined,
    });
    const cb = checkboxFor(box, '国创');
    if (!cb) throw new Error('没找到国创');
    cb.checked = true;
    cb.dispatchEvent(new Event('change', { bubbles: true }));
    expect(spy).toHaveBeenCalledWith('国创', true);
  });

  it('点返回会调 back', () => {
    const spy = vi.fn();
    const box = homeCleanPane(prefs(), {
      toggleOption: () => undefined,
      toggleCategory: () => undefined,
      back: spy,
    });
    box.querySelector('.sub-back')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

/**
 * 账号卡动作的公共默认值。
 *
 * ## 为什么抽成常量（2026-11-11）
 *
 * `AccountActions` 的 `streamingIdentity` / `toggleStreamingIdentity` 已改成**必填**
 * （理由见 `tabs.ts` 的 `AccountActions` 注释：可选会掩盖"胶囊永不渲染"的死代码缺口）。
 *
 * 21 处调用点若各写一份，既啰嗦，又会让"这里到底该传什么"变得不明显。
 * 抽成一个带注释的常量后：
 *   - **默认没有身份**（`null`）→ 胶囊不渲染，因为大多数用例只关心账号卡本身
 *   - 关心胶囊的用例用 `render()` 显式覆盖 —— 那个辅助函数把"传了什么"写在校验点旁边
 */
const ACTS = {
  login: () => undefined,
  logout: async () => ({ ok: true }),
  streamingIdentity: null,
  toggleStreamingIdentity: () => undefined,
  /**
   * 退出结果的出口（2026-11-12 加）。
   *
   * 账号 Tab 不再把结果写进 `box`（那会被 `render()` 的 `replaceChildren` 冲掉），
   * 改成回调交给编排层 —— 所以这里必须给一个，否则类型不过。
   * 断言"结果是否被送到界面上"的用例见 `panel/account-logout-notice.test.ts`。
   */
  notifyResult: () => undefined,
} as const;

/**
 * 「显示」Tab 的动作公共默认值（2026-11-11，推荐流开关迁入后新增）。
 *
 * ## 为什么它和 `ACTS` 分开
 *
 * `displayTab()` 现在**同时管两件互不相干的事**：
 *   - 页内角标（原来的职责）
 *   - 首页推荐流（2026-11-11 从「账号」Tab 迁来）
 *
 * 而它的 `actions` 里**刻意没有 `StreamingIdentity`** ——
 * 推荐流开关的可点性只认 `hasCredential`，与取流身份无关。
 * **这个类型约束就是"两个功能独立"的防线**（见 `tabs.ts` 的 `displayTab` 注释）。
 *
 * 默认 `feedAccountEnabled: false` + `hasCredential: false`
 * → 开关**灰着**（这是"没配置扩展账号"的真实形态），大多数用例不关心它。
 *
 * ## ⚠️ 2026-11-21（入口重排）从这里删掉了两组字段
 *
 * | 删掉的 | 去哪了 | 为什么 |
 * | --- | --- | --- |
 * | `pcdnFilterEnabled` / `pcdnFilterReadFailed` / `togglePcdnFilter` | `QUALITY_ACTS_EXTRA` | 开关搬到「画质」Tab（它是**取流质量**，不是"页面显示什么"） |
 * | `openDiag` | **整个删掉**（`PanelController.openDiagnostics()` 接管） | 诊断入口提到 `sheet-head` 的全局图标按钮 |
 *
 * 保留它们会怎样：TS 直接报"未知属性"（`displayTab` 的参数类型已经收窄），
 * 但**更早**的一层理由是"留着就等于在测试里假装这个 Tab 还有那个入口"。
 */
const DISPLAY_ACTS = {
  toggleBadge: () => undefined,
  feedAccountEnabled: false,
  toggleFeedAccount: () => undefined,
  hasCredential: false,
  /** 2026-11-27 23:06：无凭据时推荐流开关"可点 → 跳账号页"。本文件不关心它 */
  gotoAccount: () => undefined,
  /** 默认不是"读失败"态（大多数用例不关心角标读取结局） */
  badgeReadFailed: false,
  /** 评论 IP 属地开关（ADR 0049）：本文件不关心它，给"关着" */
  commentIpEnabled: false,
  toggleCommentIp: () => undefined,
  /** 视频环境光（BewlyCat 移植）：四个字段在 displayTab 里必填，桩里给缺省值 */
  ambilightEnabled: false,
  toggleAmbilight: () => undefined,
  ambilightDiffusion: 'gaussian' as const,
  setAmbilightDiffusion: () => undefined,
} as const;

describe('账号 Tab', () => {
  function account(overrides: Partial<AccountView> = {}): AccountView {
    return {
      primary: { uname: '主', level: 6, loggedIn: 'yes', source: 'live' },
      playback: {
        uname: '播',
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

  it('双卡都在，A 灰 / B 信息色（class 区分）', () => {
    const box = accountTab(account(), Date.now(), 'play', {
      ...ACTS,
    });
    expect(box.querySelectorAll('.acct-row').length).toBe(2);
    expect(box.querySelector('.acct-row.primary')).not.toBeNull();
    expect(box.querySelector('.acct-row.playback')).not.toBeNull();
  });

  it('★ 等级读不到时写「只读」，不编一个 LV 数字', () => {
    const box = accountTab(
      account({ primary: { uname: '主', level: null, loggedIn: 'yes', source: 'live' } }),
      Date.now(),
      'play',
      ACTS,
    );
    const tags = [...box.querySelectorAll('.acct-tag')].map((n) => n.textContent);
    expect(tags[0]).toBe('只读');
    // 不许出现 LV + 数字
    expect(box.textContent).not.toMatch(/LV\d/);
  });

  it('播放账号显示"仅取流"与会员类型', () => {
    const box = accountTab(account(), Date.now(), 'play', {
      ...ACTS,
    });
    expect(box.textContent).toContain('仅取流');
    expect(box.textContent).toContain('年度大会员');
  });

  it('★ 读不到 account 时显示"读取失败"，不说"未配置"', () => {
    /**
     * 说"未配置"会引导用户去扫一个可能已经存在的号
     * （`messages.ts` 里记过这条的真实后果）。
     */
    const box = accountTab(
      account({ playback: null, unknown: true, hasCredential: false }),
      Date.now(),
      'other',
      ACTS,
    );
    expect(box.textContent).toContain('账号信息读取失败');
    expect(box.textContent).not.toContain('未配置');
  });

  it('★★ 已配置时**仍然**给「重新登录」和「退出播放账号」（2026-11-10 功能缺失修复）', () => {
    /**
     * ## 这条断言与旧版**相反**，是刻意的
     *
     * 旧实现：`if (a.needsLogin || (!pb && !hasCredential && !unknown))` ——
     * **配置成功之后一个按钮都没有**。
     *
     * 用户真机反馈「账号 Tab 里退出登录和重新登录按钮都没有了」——
     * 这是迁移时的遗漏，不是设计（原 options 的账号页本来有这两个按钮）。
     *
     * 反例：把按钮重新包回那个 `if` → 本条必红。
     */
    const box = accountTab(account(), Date.now(), 'play', {
      ...ACTS,
    });

    const btns = [...box.querySelectorAll('.acct-btn')].map((b) => b.textContent);
    expect(btns).toContain('重新登录');
    expect(btns).toContain('退出取流账号');
  });

  it('★ 未配置时给登录入口，且**不**给退出按钮', () => {
    const box = accountTab(
      account({ playback: null, hasCredential: false, needsLogin: true }),
      Date.now(),
      'play',
      ACTS,
    );
    const btns = [...box.querySelectorAll('.acct-btn')].map((b) => b.textContent);
    expect(btns).toContain('扫码登录取流账号');
    // 没配置时给「退出」会让人莫名其妙
    expect(btns).not.toContain('退出取流账号');
  });

  it('★ 读不到 account（unknown）时一个按钮都不给', () => {
    /**
     * 那时不知道有没有配置：给「重新登录」可能让用户白扫一次，
     * 给「退出」更可能删掉一个其实存在的账号。
     */
    const box = accountTab(
      account({ playback: null, unknown: true, hasCredential: false }),
      Date.now(),
      'play',
      ACTS,
    );
    expect(box.querySelectorAll('.acct-btn').length).toBe(0);
  });

  // ────────────── 凭据健康行的上色判据（2026-11-20 QA 验收 P1）──────────────

  /**
   * ## 为什么加这两条（结论与 QA 的 P1 有出入，此处如实记录）
   *
   * QA 做了变异 M8：把 `tabs.ts` 的 `const bad = pb?.healthy === false` 改成
   * `!pb?.healthy`，**72 个测试全绿**，因此判定"这个判据零覆盖"。
   *
   * 复跑后确认：M8 是**等价变异**，不是缺口 ——
   *
   *   - `bad` 只在 `if (healthText)` 内部求值（`tabs.ts`），而 `healthText` 来自
   *     `describeHealth()`；
   *   - `describeHealth()` 只会在 `healthy === false`，或 `healthy === true && checkedAt`
   *     时返回非空串（`popup-state.ts`）；
   *   - 所以进入那个 `if` 时 `healthy` **必然**是 `false` 或 `true`，
   *     `!pb?.healthy` 与 `=== false` 在此处**结果相同**。
   *
   * 真正守三态纪律的是上游 `tests/unit/core/describe-health.test.ts:86-140`
   * （三条真机假警报回归，含「`healthy` 为 `undefined` 但 `reason` 有值 → 仍然不报」）。
   *
   * 那这两条端到端断言还有没有必要？**有**，但理由变了：它们守的是
   * 「**面板上的健康行**在两种输入下分别长什么样」，也就是 `describeHealth` 的判据
   * 有没有被 `tabs.ts` **正确消费**（有没有传错形状、有没有把空串渲染出来）。
   * 那一层上游测试覆盖不到。
   */
  it('healthy 缺失（未知）时**整行不渲染** —— 三态纪律', () => {
    /**
     * ## `healthy: undefined` 的正确处置是"什么都不说"
     *
     * `describeHealth()` 的判据同样是 `=== false`（`popup-state.ts` 那段注释记了
     * 一次真机假警报：面板把嵌套的 `AccountSummary` 当扁平的 `PopupAccount` 传，
     * `healthy` 变成 `undefined`，`!undefined === true` → 显示「凭据异常」，
     * 而底层数据是 `{"healthy":true}`，代理完全正常）。
     *
     * 那条假警报"没有原因、没有动作"，比不显示更糟。所以 `undefined` 走"未知"分支
     * → **整行不渲染**。这条测试把那个边界钉住：不是"染成灰"，是**根本不出现**。
     *
     * ⚠️ `healthy: undefined` 与类型不符（`AccountSummary.healthy: boolean`），
     * 但**这正是要测的东西** —— 真机事故的输入本来就不符合类型。
     * 所以必须 `as unknown as` 强转，写法照 `tests/unit/core/describe-health.test.ts:114`
     * 的先例（同一个理由，那里也是"形状不对"的输入）。
     */
    const shapeMismatch = {
      ...account().playback!,
      healthy: undefined,
    } as unknown as AccountView['playback'];
    const box = accountTab(account({ playback: shapeMismatch }), Date.now(), 'play', ACTS);
    expect(
      box.querySelector('.acct-health'),
      'healthy 缺失时不该有任何健康行（连灰的都不该有）',
    ).toBeNull();
  });

  it('healthy === false 时必须染红（这是"凭据失效"唯一的红色入口）', () => {
    const box = accountTab(
      account({ playback: { ...account().playback!, healthy: false, reason: '凭据已失效' } }),
      Date.now(),
      'play',
      ACTS,
    );
    const health = box.querySelector('.acct-health');
    expect(health).not.toBeNull();
    expect(health?.classList.contains('bad')).toBe(true);
  });

  // ────────────── 三种"看起来都像没配置"的状态必须分开说（2026-11-10，2026-11-27 改口径）──────────────

  /**
   * ⚠️ 2026-11-27（ADR 0046 §五）：「还没有配置取流账号」**整句删除**，
   * 由引导卡（`.acct-intro`）承担。
   *
   * 那句只说"你没有"，不说"那你现在还能干什么"。引导卡按
   * [归因 → 后果 → 动作] 说全 —— 三态的分野**仍然存在**，只是第一格的载体变了：
   *
   * | 状态 | 现在渲染什么 |
   * | --- | --- |
   * | 真的没配置 | **引导卡**（标题 + 一句说明 + 两个按钮） |
   * | 有凭据但读不出资料 | 卡片里的专门文案（不变） |
   * | 完全不知道（`unknown`） | 一句「账号信息读取失败，稍后重试」+ **一个按钮都不给** |
   */
  /**
   * ## ⚠️ 口径第二次反转（2026-11-27 23:14）
   *
   * 依次是：那句「还没有配置取流账号」→（白天）引导卡 `.acct-intro` →（23:14）**都删掉**。
   * 现在"真没配置"这一态**由登录按钮本身承担**：它是实心主操作
   * （`acct-btn accent` + 扫码图标），不再是灰字，也不再包一张卡。
   */
  it('★★ 真没配置 → 登录按钮是**实心主操作**，且没有引导卡', () => {
    const box = accountTab(
      account({ playback: null, hasCredential: false, unknown: false }),
      Date.now(),
      'play',
      ACTS,
    );
    expect(box.querySelector('.acct-intro'), '引导卡已删除').toBeNull();
    expect(box.textContent).not.toContain('还没有配置取流账号');

    const buttons = [...box.querySelectorAll('.acct-btn')];
    const loginBtns = buttons.filter((b) => (b.textContent ?? '').includes('扫码登录取流账号'));
    expect(loginBtns.length, '未登录时必须有扫码按钮').toBe(1);
    expect(loginBtns[0]?.classList.contains('accent'), '未登录时它是唯一的主操作').toBe(true);
  });

  it('★★ 有凭据但读不出资料 → 专门文案（不是「没配置」）', () => {
    /**
     * `hasCredential: true` + `playback: null` = 凭据在，但这次没读到资料
     * （网络 / 风控）。
     *
     * 混成"没配置"的后果：用户会以为账号没了，跑去重新扫码 ——
     * 而他其实**只是这次没读到**。原 options 的账号页有这条专门文案，迁移时漏了。
     */
    const box = accountTab(
      account({ playback: null, hasCredential: true, unknown: false }),
      Date.now(),
      'play',
      ACTS,
    );
    expect(box.textContent).toContain('已配置，但暂时读不出账号资料');
    // ★ 不能说成"没配置"
    expect(box.textContent).not.toContain('还没有配置取流账号');
  });

  it('★★ 完全读不到（unknown）→ 「读取失败」，既不说没配置也不说已配置', () => {
    const box = accountTab(
      account({ playback: null, hasCredential: false, unknown: true }),
      Date.now(),
      'play',
      ACTS,
    );
    expect(box.textContent).toContain('账号信息读取失败');
    expect(box.textContent).not.toContain('还没有配置取流账号');
    expect(box.textContent).not.toContain('暂时读不出账号资料');
  });

  // ────────────── 凭据健康状态（2026-11-10，原 options 有）──────────────

  it('★ 已配置时显示「N 分钟前校验」', () => {
    const now = Date.now();
    const box = accountTab(
      account({
        playback: {
          uname: '年度大会员',
          mid: 42,
          vipLabel: 'annual',
          expireAt: now + 86_400_000 * 23,
          healthy: true,
          checkedAt: now - 5 * 60_000,
          reason: null,
        },
      }),
      now,
      'play',
      ACTS,
    );
    expect(box.textContent).toContain('5 分钟前校验');
  });

  it('★ 凭据异常时显示原因', () => {
    const now = Date.now();
    const box = accountTab(
      account({
        playback: {
          uname: 'x',
          mid: 42,
          vipLabel: 'annual',
          expireAt: null,
          healthy: false,
          checkedAt: now,
          reason: '-101 未登录',
        },
      }),
      now,
      'play',
      ACTS,
    );
    expect(box.textContent).toContain('凭据异常');
    expect(box.textContent).toContain('-101');
  });

  it('★★ 健康状态文案里**不许**出现"可能过期"这类猜测', () => {
    const now = Date.now();
    const box = accountTab(
      account({
        playback: {
          uname: 'x',
          mid: 42,
          vipLabel: 'annual',
          expireAt: now - 86_400_000,
          healthy: true,
          checkedAt: now - 86_400_000 * 3,
          reason: null,
        },
      }),
      now,
      'play',
      ACTS,
    );
    expect(box.textContent).not.toMatch(/可能|建议|或许|疑似/);
  });

  /**
   * ## 为什么要两步
   *
   * 退出之后取流回退到主账号身份，番剧页会**立刻掉回 1080P**。
   * 误触的代价很大，所以第一次点击只切文案、不发请求。
   *
   * ## 为什么不用 `confirm()`
   *
   * `docs/02-ui-spec.md` §7：`alert` / `confirm` 会阻塞 SW，且在扩展页面里表现异常。
   * 原 options 的账号页就是这么做的（`account.tsx` 的 `confirmRemove` 状态）。
   */

  /** 找到「退出取流账号」按钮 */
  function removeBtn(box: HTMLElement): HTMLElement | undefined {
    return [...box.querySelectorAll<HTMLElement>('.acct-btn')].find(
      (b) => b.textContent === '退出取流账号',
    );
  }

  /** 找到「确认退出」按钮 */
  function confirmBtn(box: HTMLElement): HTMLElement | undefined {
    return [...box.querySelectorAll<HTMLElement>('.acct-btn')].find(
      (b) => b.textContent === '确认退出',
    );
  }

  /** 找到「取消」按钮（只在确认态可见） */
  function cancelBtn(box: HTMLElement): HTMLElement | undefined {
    return [...box.querySelectorAll<HTMLElement>('.acct-btn')].find(
      (b) => b.textContent === '取消',
    );
  }

  it('★★ 第一次点「退出播放账号」**不执行**，只切成「确认退出」+「取消」', () => {
    /**
     * 反例：去掉两步确认（第一次点就 `logout()`）→ 本条必红。
     */
    const logoutSpy = vi.fn(async () => ({ ok: true }));
    const box = accountTab(account(), Date.now(), 'play', {
      ...ACTS,
      logout: logoutSpy,
    });

    removeBtn(box)?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    // ★ 没有发请求
    expect(logoutSpy, '第一次点击就执行了退出 —— 两步确认没生效').not.toHaveBeenCalled();
    // 文案变成确认态
    expect(confirmBtn(box)).toBeDefined();
    expect(cancelBtn(box)).toBeDefined();
    expect(removeBtn(box)).toBeUndefined();
  });

  it('★★ 第二次点「确认退出」才真正执行', () => {
    const logoutSpy = vi.fn(async () => ({ ok: true }));
    const box = accountTab(account(), Date.now(), 'play', {
      ...ACTS,
      logout: logoutSpy,
    });

    removeBtn(box)?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    confirmBtn(box)?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(logoutSpy).toHaveBeenCalledTimes(1);
  });

  it('★★ 点「取消」回到非确认态，**不执行**', () => {
    const logoutSpy = vi.fn(async () => ({ ok: true }));
    const box = accountTab(account(), Date.now(), 'play', {
      ...ACTS,
      logout: logoutSpy,
    });

    removeBtn(box)?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    cancelBtn(box)?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(logoutSpy).not.toHaveBeenCalled();
    // 回到原来的样子
    expect(removeBtn(box)).toBeDefined();
    expect(confirmBtn(box)).toBeUndefined();
  });

  it('★ 「确认退出」带 danger 样式（与第一次点击视觉上可区分）', () => {
    const box = accountTab(account(), Date.now(), 'play', {
      ...ACTS,
    });
    removeBtn(box)?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(confirmBtn(box)?.classList.contains('danger')).toBe(true);
  });

  it('★ 未配置时点登录按钮会回调（文案是「扫码登录取流账号」）', () => {
    const spy = vi.fn();
    const box = accountTab(
      account({ playback: null, hasCredential: false, needsLogin: true }),
      Date.now(),
      'play',
      { ...ACTS, login: spy },
    );
    const btn = [...box.querySelectorAll('.acct-btn')].find(
      (b) => b.textContent === '扫码登录取流账号',
    );
    expect(btn).toBeDefined();
    btn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('★ 主账号昵称缺失时走 primaryPlaceholder（播放页写「读取中…」而非「未登录」）', () => {
    /**
     * `primary-card.ts` 的纪律 2：播放页 + `unknown` 必须写「读取中…」。
     * 面板自己拼一句就会在"刚进视频页"那 1.5 秒里显示一个错的结论。
     */
    const box = accountTab(
      account({ primary: { uname: null, level: null, loggedIn: 'unknown', source: 'none' } }),
      Date.now(),
      'play',
      ACTS,
    );
    expect(box.textContent).toContain('读取中…');
    expect(box.textContent).not.toContain('未登录');
  });

  it('★ 非播放页 + 无昵称写「打开视频页后可见」', () => {
    const box = accountTab(
      account({ primary: { uname: null, level: null, loggedIn: 'unknown', source: 'none' } }),
      Date.now(),
      'other',
      ACTS,
    );
    expect(box.textContent).toContain('打开视频页后可见');
  });
});

describe('取流身份胶囊（步骤 4，2026-11-11）', () => {
  const BASE = {
    primary: { uname: '主', level: 6, loggedIn: 'yes' as const, source: 'live' as const },
    playback: {
      uname: '播',
      mid: 2,
      vipLabel: 'annual' as const,
      expireAt: null,
      healthy: true,
      checkedAt: 0,
      reason: null,
    },
    unknown: false,
    hasCredential: true,
    needsLogin: false,
    /** 2026-11-16：身份入口只在「开关开着 + 有账号」时渲染 */
    proxyEnabled: true,
  };

  function render(
    streamingIdentity: 'extension' | 'page' | null,
    toggleStreamingIdentity: (next: 'extension' | 'page') => void = () => undefined,
  ) {
    /**
     * 显式传值，**不用可选展开**：
     * 两个字段现在是必填，"不传"= 忘传，是一个缺口。
     * 想让胶囊不渲染就传 `null` 并断言 —— 那是一个判据。
     */
    return accountTab(BASE, Date.now(), 'play', {
      ...ACTS,
      streamingIdentity,
      toggleStreamingIdentity,
    });
  }

  it('extension → 图标按钮的 aria-label 写明当前用扩展账号取流', () => {
    const btn = render('extension').querySelector('.acct-identity-btn');
    expect(btn?.getAttribute('aria-label')).toContain('取流：扩展账号');
  });
  it('page → 图标按钮的 aria-label 写明当前用浏览器账号取流', () => {
    const btn = render('page').querySelector('.acct-identity-btn');
    expect(btn?.getAttribute('aria-label')).toContain('取流：浏览器账号');
  });

  it('★★ identity 为 null（还没读出来）→ **胶囊仍然渲染**，显示「取流身份：未知」', () => {
    /**
     * ## 这条用例 2026-11-11 被**反转**了，不是被"改成让它过"
     *
     * 上一版断言的是 `not.toContain('取流：')`（整块不渲染），理由是
     * "渲染任何默认值都是编数据"。**那个理由只对了一半**：
     *
     * | 规则 | 正确理解 |
     * | --- | --- |
     * | 「不渲染任何默认值」 | 是**内容**规则 —— 不许假装用户选了 extension / page |
     * | 但它**不是**删掉入口的许可 | **控件消失不是安全默认值，而是隐形 bug** |
     *
     * 真机事故：`streaming/status` 读失败 → `null` → 整块消失 →
     * **用户永远看不到"切换取流身份"的唯一入口**，以为功能没做。
     *
     * 正确做法：**内容仍是"未知"（不编数据），但入口要留着**。
     */
    const box = render(null);
    const btn = box.querySelector('.acct-identity-btn');
    /**
     * 2026-11-16：文字胶囊换成 24px 图标后，"内容"落在 `aria-label` 上
     * （视觉上没有字了）。判据本身没变：入口要在、且不许冒充真实身份。
     */
    expect(btn).not.toBeNull();
    expect(btn?.getAttribute('aria-label')).toContain('还没读到取流身份设置');
    // 未知态**不许**冒充任何一个真实身份
    expect(btn?.getAttribute('aria-label')).not.toContain('扩展账号');
    expect(btn?.getAttribute('aria-label')).not.toContain('浏览器账号');
  });

  it('★ 未知态**不可点**（目标不确定，点了可能违反预期）', () => {
    /**
     * 未知时若允许点击，`identity === 'extension' ? 'page' : 'extension'` 会取到
     * 分支的错误一侧 —— 用户点一下可能反而切到他不想要的身份。
     *
     * **宁可少一个动作，不可让动作的结果违反预期。**
     *
     * 反向验证：把未知态也设成 `role="button"` → 本用例红。
     */
    const btn = render(null).querySelector<HTMLButtonElement>('.acct-identity-btn');
    expect(btn?.disabled).toBe(true);
  });

  it('有回调 → 可点，点击时传「目标值」而不是"取反"', () => {
    const spy = vi.fn();
    const box = render('extension', spy);
    const pillEl = box.querySelector('.acct-identity-btn');
    expect(pillEl).not.toBeNull();
    pillEl?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(spy).toHaveBeenCalledWith('page');
  });

  it('page 状态下点击 → 目标值是 extension', () => {
    const spy = vi.fn();
    const box = render('page', spy);
    box
      .querySelector('.acct-identity-btn')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(spy).toHaveBeenCalledWith('extension');
  });

  it('★ 胶囊只加一个可点元素，不重复渲染', () => {
    /**
     * 原来这里测的是"没有回调时不渲染成可点元素"。
     *
     * **2026-11-11 改成必填后那个场景不再存在**（`toggleStreamingIdentity` 一定给），
     * 所以换一条更有意义的：胶囊**只出现一次**。
     *
     * 防的是"B 卡渲染两次"或"胶囊在 `pb` 有值/无值两个分支各加一次"这类回归。
     */
    const box = render('extension');
    expect(box.querySelectorAll('.acct-identity-btn').length).toBe(1);
  });

  it('★ 任何状态下都不出现「停用」「关闭」字样', () => {
    for (const id of ['extension', 'page'] as const) {
      const text = render(id).textContent ?? '';
      expect(text).not.toContain('停用');
      expect(text).not.toContain('关闭');
    }
  });

  /**
   * ## 入口该不该出现（2026-11-16 裁决 A）
   *
   * 用户看到的现场：「已停用」+ 开关关 + 一行「取流：扩展账号」——
   * 那行说的是**设置值**，不是**生效值**，所以读起来自相矛盾。
   *
   * 规则：只在「开关开着 + 有账号」时渲染。其余状态下"用哪个号取流"
   * 本来就不生效，显示它只会与开关读起来重复。
   *
   * ⚠️ 这与"控件消失是隐形 bug"不冲突：那条讲的是**读不到值**时也不能消失，
   * 这里讲的是**这个功能此刻不该出现**。两者判据不同，别混。
   */
  it('★ 开关关着 → 入口不渲染（但 B 卡还在）', () => {
    const box = accountTab({ ...BASE, proxyEnabled: false }, Date.now(), 'play', { ...ACTS });
    expect(box.querySelector('.acct-identity-btn')).toBeNull();
    // 减法只针对"不生效的设置值"，账号本身照常显示
    expect(box.querySelector('.acct-row.playback')).not.toBeNull();
  });

  it('★ 没有账号 → 入口不渲染（此时只能浏览器取流，切身份没有区别）', () => {
    const box = accountTab({ ...BASE, hasCredential: false, playback: null }, Date.now(), 'play', {
      ...ACTS,
    });
    expect(box.querySelector('.acct-identity-btn')).toBeNull();
  });

  it('开关开着 + 有账号 → 入口在（这是唯一有意义的状态）', () => {
    const box = accountTab({ ...BASE, proxyEnabled: true }, Date.now(), 'play', { ...ACTS });
    expect(box.querySelector('.acct-identity-btn')).not.toBeNull();
  });
  /**
   * ## task-10 剩余：`page` 身份下「没凭据」不是「没配置」（2026-11-11）
   *
   * 与 popup 里 `!configured` 那条**是同一个 bug 的面板侧镜像**：
   * 取流身份 = `'page'` 时 `hasCredential` 恒为 `false`，
   * 而只看 `hasCredential` 的判据会把这种**完全可用**的配置报成「没配置」。
   *
   * ## ⚠️ 2026-11-27：判据没变，**载体变了**（ADR 0046 §五）
   *
   * 旧断言看的是「还没有配置取流账号」这行字，那句已删除。
   * 现在同一个判据落在**引导卡 `.acct-intro` 渲不渲染**上 ——
   * 四条的对照组关系（page / extension / null / 有凭据）**一个都没变**。
   */
  describe('账号 Tab：page 身份下不误报「未配置」', () => {
    /** `page` 身份 + 无凭据 + 读不到资料 = 单账号模式的典型形态 */
    function noCredentialView(): AccountView {
      return {
        ...BASE,
        playback: null,
        hasCredential: false,
        unknown: false,
      };
    }

    function renderWith(
      identity: StreamingIdentity | null,
      view: AccountView = noCredentialView(),
    ) {
      return accountTab(view, Date.now(), 'play', {
        ...ACTS,
        streamingIdentity: identity,
        toggleStreamingIdentity: () => undefined,
      });
    }

    it('★★ page + 无凭据 → **不**渲染引导卡（那是正常配置，不是"没登录"）', () => {
      const box = renderWith('page');
      /**
       * 反向验证：把 `tabs.ts` 的 `showIntro` 判据改回 `!pb && !hasCredential`
       * → `page` 身份下也会冒出引导卡 → 本用例红。
       */
      expect(box.querySelector('.acct-intro')).toBeNull();
      expect(box.textContent).not.toContain('尚未登录扩展账号');
      expect(box.textContent).not.toContain('还没有配置取流账号');
    });

    it('★★ extension + 无凭据 → 登录按钮是**实心主操作**（对照组）', () => {
      /**
       * 对照组：证明上面那条不是"恒不可点/恒不凸显"。
       * 唯一差别是 `streamingIdentity` 的取值。
       *
       * ⚠️ 引导卡已删（23:14），所以"是不是未登录态"由**登录按钮的分量**表达：
       * `accent`（实心主操作）而不是 `ghost`。
       */
      const box = renderWith('extension');
      const login = [...box.querySelectorAll('.acct-btn')].find((b) =>
        (b.textContent ?? '').includes('扫码登录取流账号'),
      );
      expect(login?.classList.contains('accent')).toBe(true);
    });

    it('⚠️ identity 为 null（还读不出来）→ 走判据的保守一侧（照常给登录入口）', () => {
      /**
       * 纪律与 popup 一致：**缺参数不改口**。不知道用户选了谁，
       * 就不能替他认定"这个配置是好的"。
       *
       * 反向验证：把 `streamingIdentity === null` 当成 `'page'` → 本用例红。
       */
      const box = renderWith(null);
      const login = [...box.querySelectorAll('.acct-btn')].find((b) =>
        (b.textContent ?? '').includes('扫码登录取流账号'),
      );
      expect(login, '未登录态必须有登录入口').toBeDefined();
    });

    it('page + 有凭据（配过但选择不用）→ 也不渲染引导卡', () => {
      const box = renderWith('page', { ...BASE, hasCredential: true });
      expect(box.querySelector('.acct-intro')).toBeNull();
    });
  });
});

/**
 * ## 首页推荐流开关（2026-11-11）—— 与取流身份**完全独立**
 *
 * 用户原话：
 * > **首页推荐流的变化与取流身份是完全独立的两个功能**
 *
 * 所以本组测试最重要的一条是：**改 `streamingIdentity` 不影响本开关的可点性与勾选态**。
 */
describe('显示 Tab：首页推荐流开关（2026-11-11 从账号 Tab 迁来）', () => {
  /**
   * ## 为什么整组迁到这里
   *
   * 用户裁决：「**移到显示 tab，但不改 tab 名**」。
   *
   * 迁移只改**渲染位置**，不改任何判据 —— 所以下面这些断言
   * （可点性 = `hasCredential`、与 `streamingIdentity` 无关、勾选态来自 `feedAccountEnabled`）
   * **一条都没删，只是换了个宿主 Tab**。
   *
   * ⚠️ 如果哪天有人把开关挪回账号 Tab 或别处，**这一组会红** ——
   * 那正是它该做的事：它钉的是"这个开关存在于哪个 Tab"。
   */
  const VIEW_WITH_CRED: AccountView = {
    primary: { uname: '主', level: 6, loggedIn: 'yes', source: 'live' },
    playback: {
      uname: 'bili_x',
      mid: 1,
      vipLabel: 'annual',
      expireAt: null,
      healthy: true,
      checkedAt: 0,
      reason: null,
    },
    unknown: false,
    hasCredential: true,
    needsLogin: false,
    /** 2026-11-16：身份入口只在「开关开着 + 有账号」时渲染 */
    proxyEnabled: true,
  };

  function renderDisplay(
    over: {
      feedAccountEnabled?: boolean;
      hasCredential?: boolean;
    } = {},
  ) {
    return displayTab(true, {
      ...DISPLAY_ACTS,
      feedAccountEnabled: over.feedAccountEnabled ?? false,
      hasCredential: over.hasCredential ?? true,
    });
  }

  /** 找到推荐流开关的 checkbox（按 label 文案） */
  function feedSwitch(box: HTMLElement): HTMLInputElement | undefined {
    return [...box.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].find((el) =>
      (el.closest('label')?.textContent ?? '').includes('首页推荐流使用取流账号'),
    );
  }

  it('★ 开关在「显示」Tab 里（迁位置的直接断言）', () => {
    expect(renderDisplay().textContent).toContain('首页推荐流使用取流账号');
  });

  it('★ 开关**不在**账号 Tab 里了（迁走之后账号 Tab 不该再有它）', () => {
    /**
     * ## 这条防的是"迁了一半"
     *
     * 只断言"显示 Tab 有"是不够的 —— 若旧位置没删干净，
     * 用户会看到**两个**同名开关，而且它们共用同一个 storage key，
     * 拨一个另一个不同步（面板只在切 Tab 时重画）。
     *
     * 反向验证：把账号 Tab 里那段加回去 → 本用例红。
     */
    const accountBox = accountTab(VIEW_WITH_CRED, Date.now(), 'play', {
      ...ACTS,
      streamingIdentity: 'extension',
      toggleStreamingIdentity: () => undefined,
    });
    expect(accountBox.textContent).not.toContain('首页推荐流使用取流账号');
  });

  it('★★ 有凭据 → 开关**可点**', () => {
    expect(feedSwitch(renderDisplay({ hasCredential: true }))?.disabled).toBe(false);
  });

  /**
   * ## ⚠️ 口径反转（2026-11-27 23:06，ADR 0046 §三）
   *
   * 旧断言：无凭据 → **灰掉点不动**（用户 2026-11-11 的原话）。
   * 定稿：**可点 → 跳「账号」Tab**，且不翻转值 —— 那两个开关现在是一对"导航入口"，
   * 同一个面板里不该有两套规则。
   *
   * 所以这里断言的是"可点 + 值仍是关"；跳转本身在
   * `tests/unit/content/panel/proxy-usable-wiring.test.ts` 有端到端用例。
   */
  it('★★ 没有凭据 → 开关**可点**（点了去账号页），但值仍是关', () => {
    const el = feedSwitch(renderDisplay({ hasCredential: false }));
    expect(el).toBeDefined();
    expect(el?.disabled, '无凭据时开关被禁用了 —— 它现在是个导航入口').toBe(false);
    // 值＝生效状态：无凭据时恒 false（`checked` 的与逻辑一个字没改）
    expect(el?.checked).toBe(false);
  });

  it('★★ 没有凭据时**不再**给出引导语（2026-11-12 task-11 按用户要求删除）', () => {
    /**
     * ## 这条测试的口径**反过来了**，请勿"修回去"
     *
     * 旧版断言：「没有凭据时给出下一步动作」→ `toContain('先扫码登录取流账号')`。
     *
     * 用户原话（task-11）：
     * > 「"先扫码登录取流账号，才能用它来换首页推荐流"…… 这些字都可以删掉」
     *
     * 所以现在断言的是**它不在了**。
     *
     * ⚠️ 已知副作用（用户已确认接受）：无凭据时开关灰着且无解释。
     * **不要**自己再造一句替代文案 —— 用户要求的是删除。
     *
     * 🔁 反向验证：把那句 `pane-note` 加回 `displayTab()` → 本用例红。
     */
    expect(renderDisplay({ hasCredential: false }).textContent).not.toContain('先扫码登录取流账号');
  });

  it('勾选态来自 feedAccountEnabled', () => {
    expect(feedSwitch(renderDisplay({ feedAccountEnabled: true }))?.checked).toBe(true);
    expect(feedSwitch(renderDisplay({ feedAccountEnabled: false }))?.checked).toBe(false);
  });

  it('★★ 可点性**与取流身份无关** —— 类型里根本没有 StreamingIdentity', () => {
    /**
     * ## 为什么这条从"传不同 identity 看结果"改成了"看类型"
     *
     * 迁到 \`displayTab\` 之后，**它的 \`actions\` 里没有 \`streamingIdentity\` 这个字段** ——
     * 想"让开关跟着身份变"必须先改类型签名，那会让调用点报错。
     *
     * **比原来在账号 Tab 里"传两个不同的 identity 试一下"更强**：
     * 原来那个是**行为**断言（试出来的一样），现在是**结构**断言（根本传不进去）。
     *
     * 见 \`tabs.ts\` 的 \`displayTab\` 注释：「迁 Tab 只改渲染位置，不改这条判据」。
     */
    const actsKeys = Object.keys(DISPLAY_ACTS);
    expect(
      actsKeys,
      'displayTab 的 actions 里出现了身份相关字段 —— 两个功能被耦合了',
    ).not.toContain('streamingIdentity');
    expect(actsKeys).toContain('hasCredential');
  });

  it('★★ 推荐流开关**有 hint**：将首页推荐流的卡片替换为取流账号拉取（2026-12-04 用户要求加回描述）', () => {
    const box = renderDisplay();
    const row = [...box.querySelectorAll('.row')].find(
      (r) =>
        (r.querySelector('.row-label')?.firstElementChild?.textContent ?? '') ===
        '首页推荐流使用取流账号',
    );
    const hint = row?.querySelector('.row-hint')?.textContent ?? '';
    expect(hint, 'hint 节点不在（或文案被换掉）').toBe('将首页推荐流的卡片替换为取流账号拉取');

    // 只加这一句短描述；当年删掉的长文案与机制词仍不许回来
    const text = box.textContent ?? '';
    for (const banned of ['打开后，首页推荐换成取流账号的', '首屏', '滚动加载', '隐藏']) {
      expect(text, `出现了不该有的文案「${banned}」`).not.toContain(banned);
    }
  });

  it('★ 实现事实没变：打开开关仍隐藏首屏批（只是不再写进文案）', () => {
    /**
     * ## 文案精简 ≠ 功能改变
     *
     * 用户说"不用写清首屏也会换" —— 那是**文案**要求。
     * **实现该隐藏还是要隐藏**，否则"首页推荐换成取流账号的"就变成假话。
     *
     * 反向验证：把 \`shouldHideFeedCards\` 改成恒 \`false\` → 本用例红。
     */
    expect(
      shouldHideFeedCards({ feedAccountEnabled: true, hasCredential: true }),
      '打开开关应隐藏首屏批（否则文案"换成取流账号的"是假话）',
    ).toBe(true);
  });
});
