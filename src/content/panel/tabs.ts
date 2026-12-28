/**
 * 面板各 Tab 的视图 —— **纯 DOM 构建函数**，每个接收模型、返回一个元素。
 *
 * ## 职责边界
 *
 * 这里只负责"把模型画成 DOM"与"把用户操作回调出去"，**不取数、不写存储**。
 * 取数在 `panel-data.ts`，写存储与主动应用在 `panel.ts`（编排层）。
 *
 * 这样每个 Tab 都能在 jsdom 里单独测：喂一个模型，断言画出来的文本与控件状态。
 *
 * ## 不许谎报（`02-ui-spec.md` §3 / §5）
 *
 * - 非播放页**不渲染**任何画质卡，也不补一句"当前页不是播放页"——
 *   用户已经知道自己在哪个页面。
 * - 拿不到数据时显示「未知」，**不落回某个看起来正常的默认值**。
 */

import type { CleanOptionKey, CleanPreferences } from '@/src/content/site-clean/clean-options';
import { CLEAN_OPTION_META } from '@/src/content/site-clean/clean-options';
import { OBSERVED_CATEGORIES } from '@/src/content/site-clean/home-selectors';
import {
  describeAdDebugCaveat,
  RECOVERY_HINT,
  type AccountView,
  type BvState,
  type QualityView,
} from './panel-data';
import { el, iconChevron, iconScan, iconSwap, pill, radioGroupRow, switchRow } from './dom';
import type { AmbilightDiffusion } from '@shared/types/ambilight';
import type { HomeBeautifySettings } from '@shared/types/home-beautify';
import { h } from 'preact';
import { BeautifyTab } from './preact/BeautifyTab';
import { mountPreactTab } from './preact/mount';
import { buildLoadingQuick, loadingQuickRow } from './loading-pane';
import { describeExpiry, describeHealth } from '@core/ui/popup-state';
import { describeStreamingIdentity } from '@core/ui/streaming-pill';
import { isNewerThan } from '@core/update/state';
import type { StreamingIdentity } from '@shared/constants/streaming-identity';
import type { UpdateStatusView } from '@shared/types/update';
import { CONTRIBUTORS } from '@/src/generated/contributors';
import { primaryPlaceholder } from '@shared/utils/primary-card';

/** 会员类型短标签 */
const VIP_TAG: Record<'none' | 'monthly' | 'annual', string> = {
  none: '非会员',
  monthly: '大会员',
  annual: '年度大会员',
};

// ─────────────────────────── 画质 Tab ───────────────────────────

/**
 * BV 号 chip。
 *
 * ## 四态 × 三结局的文案（**不编**）
 *
 * | `BvState` | 静止态文字 | 可点 |
 * | --- | --- | --- |
 * | `ready` | BV 原文（等宽字体） | ✅ |
 * | `loading` | `BV 读取中…` | ❌ |
 * | `absent` | `本页无 BV` | ❌ |
 * | `not-play-page` | **整块不渲染**（返回 `null`） | —— |
 *
 * ⚠️ `loading` 与 `absent` **必须分开**（硬约定 22）：前者是"还没到"，
 * 后者是"确定没有"。合并成一句"无 BV"会让每个刚打开的番剧页先闪一下假结论
 * —— 正是 `loggedIn` 那个 bug 的形状。
 *
 * ## 为什么 surface 用 `span` 而不是 `button`
 *
 * `role="button"` 已经给出了"可点"的语义给辅助技术，而 `<button>` 会带来
 * 一整套 UA 默认样式（内边距、字体、`border`）和 `:active` 的按压态，
 * 与旁边那颗 `.pill` 的视觉语言打架。这里用 `span` + `role` + `tabIndex`
 * 是 ARIA 里"自定义控件"的标准做法，键盘事件在下面显式处理。
 */
function bvChip(
  bv: BvState,
  copyBv: (chip: HTMLElement, bvid: string) => void,
): HTMLElement | null {
  if (bv.kind === 'not-play-page') return null;

  if (bv.kind === 'ready') {
    const chip = el('span', 'bv-chip', bv.bvid);
    /** 等宽 + 可点：静止态不加底色（C-3 裁决），hover 才浮现 */
    chip.setAttribute('role', 'button');
    chip.tabIndex = 0;
    chip.setAttribute('aria-label', `复制 BV 号 ${bv.bvid}`);
    chip.title = '点击复制 BV 号';
    /**
     * ⚠️ 原文存进 `dataset`：复制反馈期间 `textContent` 会变成「已复制 ✓」，
     * 还原时不能靠读它。`data-*` 是标准用法，且不与 `textContent` 抢真相源。
     */
    chip.dataset.bvid = bv.bvid;

    const fire = () => {
      copyBv(chip, bv.bvid);
    };
    chip.addEventListener('click', (ev) => {
      /**
       * **必须阻断冒泡**：面板浮在 B站 页面之上，不阻断会触发播放器
       * 在 document 级的暂停监听（`dom.ts` 的 `onClick` 同一条理由）。
       * 这里不用 `onClick()` 是因为它还会 `preventDefault()`，
       * 而 chip 不是链接/按钮，preventDefault 没有必要且会干扰焦点行为。
       */
      ev.stopPropagation();
      fire();
    });
    chip.addEventListener('keydown', (ev) => {
      /** Enter / Space —— `role="button"` 的标准激活键（Space 要防默认滚动） */
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        ev.stopPropagation();
        fire();
      }
    });
    return chip;
  }

  /** `loading` / `absent`：**不可点**，所以不给 role / tabindex / cursor */
  const text = bv.kind === 'loading' ? 'BV 读取中…' : '本页无 BV';
  return el('span', 'bv-chip bv-chip-muted', text);
}

/**
 * 画质 Tab：状态胶囊 + BV 号 + 线路速览 + 解锁画质卡 + 屏蔽 PCDN + 总开关。
 *
 * ## 结构（自上而下）
 *
 * ```text
 * [已接管]              BV1xx411c7mD   ← 胶囊 + BV chip（非播放页不渲染后者）
 * 线路                      详情 ›   ← 加载速览（非播放页不渲染，T5）
 * ● B站官方线路（自建 CDN）
 *   开局 3.3s · 3 条线路
 * ┌─────────────────────────────┐
 * │ 未接管        浏览器当前账号提供 │  ← 解锁卡（**一直渲染**，ADR 0046）
 * │ [4K] [60fps] [Hi-Res]        │
 * └─────────────────────────────┘
 * 屏蔽 PCDN 线路            [开关]   ← 2026-11-21 从「显示」Tab 迁来
 * 使用取流账号播放              [开关]   ← 没账号时**灰掉**（值保留）
 * ```
 *
 * ⚠️ 解锁卡那一行在 2026-11-27 之前是「非播放页 / 开关关着时不渲染」。
 * 开关关着**不再**不渲染：改为报本页事实（「未接管」+ 真实徽章）。
 */
export function qualityTab(
  q: QualityView,
  actions: {
    toggleProxy: (next: boolean) => void;
    /**
     * ── 总开关这一次**能不能真的切换**（2026-11-12 task-10）──
     *
     * ## 用户裁决（原话，2026-11-12）
     *
     * > 「可以保留这个开关原本的状态，但是因为退出了扩展账号所以这个开关
     * > 即便是开着也是没有用了，所以整个开关应变为灰色不可点击」
     *
     * ## ⚠️ 2026-11-27 23:06 **第三版（定稿）：改回"可点 → 跳「账号」Tab"**
     *
     * 这一天里它变过三次，**每一次都有明确理由**，轨迹见 ADR 0046 §三：
     *
     * | 时间 | 行为 |
     * | --- | --- |
     * | 19:xx 第一版 | 可点 → 跳「账号」Tab |
     * | 21:xx 第二版 | 改回灰掉（用户复看："一眼看出这个开关现在没用"） |
     * | **23:06 第三版** | **再次改回可点跳转**，且**推荐流开关同样处理**（两个开关一致） |
     *
     * 现行行为：
     *
     * - **保留状态**：`checked` 照旧反映用户设的值（不许为了"看起来一致"画成关）
     * - **可点**：`!proxyUsable` 时点下去**不翻转值、不写存储**，直接跳「账号」页
     * - **不 disabled、不 dim** —— 它现在是一个**能用的导航入口**，不是死控件
     * - 那句长红字**仍然不回来**（用户 19:xx 那一轮明确要求删除，至今有效）；
     *   这一行的 `hint`（说明这个功能做什么）保留
     *
     * ⚠️ **`proxyEnabled === null`（读不到状态）仍然 `disabled`**：那是真故障，
     * 与"没登录"性质不同 —— 跳账号页对它没有任何帮助。
     *
     * ## 判据**不许在本函数里写**
     *
     * 三种情况必须区分，而只有一处实现（`streaming-identity.ts`）：
     *
     * | 取流身份 | 有凭据 | 能用吗 | 开关 |
     * | --- | --- | --- | --- |
     * | `page` | 无 | **能**（本就不需要扩展参与） | 照常切换 |
     * | `extension` | 有 | 能 | 照常切换 |
     * | `extension` | 无 | 不能（真的没配） | **可点 → 跳「账号」Tab** |
     *
     * ⚠️ **`page` 身份下 `hasCredential` 恒为 `false`** —— 只看 `hasCredential`
     * 会把一个**完全可用**的配置误判成"没账号"（这正是 `isStreamingReady()`
     * 被抽出来的原因）。判据在 `panel.ts` 里走 `isStreamingReady()`。
     */
    proxyUsable: boolean;
    /**
     * ── 「这里做不了，去账号页做」的出口（2026-11-27 23:06，ADR 0046 §三）──
     *
     * 两个使用者：本 Tab 的总开关、显示 Tab 的推荐流开关。**不带参数** ——
     * 它们去的是同一个地方，不需要"为什么来"的枚举。
     */
    gotoAccount: () => void;
    /**
     * ── 加载时间轴速览的「详情 ›」入口（T5）──
     *
     * 打开二级浮层「本次加载」。由编排层压栈（与「诊断 ▸」同一手法）。
     *
     * ⚠️ **可以不给**：既有调用点（单测直接构造 `QualityView`）没有这一层，
     * 那时速览行渲染成**静态行**、不出现「详情 ›」—— 而不是渲染一个点了没反应的箭头
     * （handoff §2.3 第 9 条：死控件比没有控件更糟）。
     */
    openLoading?: (() => void) | undefined;
    /**
     * ── 屏蔽 PCDN（ADR 0038，2026-11-17 接线）──
     *
     * `null` = 还没读出来 → 禁用，**不画成"关"**（与角标同一纪律）。
     * 读失败单独走 `pcdnFilterReadFailed`，理由同 `badgeReadFailed`。
     *
     * ## ⚠️ 2026-11-21 从「显示」Tab 迁到这里（入口重排 C-1）
     *
     * 它原来在 `displayTab()` 里。**位置本身就是错的**：
     * 屏蔽 PCDN 改的是**取流线路**（把 PCDN 候选的 authority 换成官方镜像），
     * 是"这条流怎么取"，而「显示」Tab 回答的是"页面上显示什么"。
     * 两个问题毫无关系 —— 与当初把诊断从「净化」搬出去是同一类错位。
     *
     * 判据一个字没改（仍然只判"读没读到"），只是**画的 Tab 变了**。
     */
    pcdnFilterEnabled: boolean | null;
    pcdnFilterReadFailed: boolean;
    togglePcdnFilter: (next: boolean) => void;
    /**
     * 复制 BV 号。**第一个参数是要就地改视觉态的那颗 chip 元素**。
     *
     * ## 为什么把元素传出去，而不是在本函数里 await + setTimeout
     *
     * 复制反馈要挂 1.2s / 2.5s 两个定时器，而 `tabs.ts` **没有 dispose 通道**
     * （依赖方向决定了它不能有：`panel.ts` import 本文件，反过来就成环）。
     * 定时器不在这里排，泄漏才有人管 —— `panel.ts` 的 `dispose()` 是既有的唯一清点。
     *
     * 本函数只负责"画"和"把用户动作连同这颗元素的句柄抛出去"，符合文件头
     * 那句"不取数、不写存储"。
     */
    copyBv: (chip: HTMLElement, bvid: string) => void;
  },
): HTMLElement {
  const box = el('div', 'tab-pane');

  const head = el('div', 'pane-head');
  head.appendChild(pill(q.pill, q.tone));
  /**
   * ## 行内注脚（2026-11-28）
   *
   * `lineInline === true` 时（目前只有「还没配置取流账号」），那句解释是
   * **胶囊的注脚** —— 它回答"「未配置」是什么意思"，跟着胶囊读才通顺。
   * 另起一行会把同一件事读成两件事，还白占一行高度（用户真机反馈）。
   *
   * 位置：pill 之后、BV chip 之前。`head` 是 flex 且**允许换行**
   * （`.pane-head { flex-wrap: wrap }`），所以窄屏时它自己折到第二行，
   * 不会把 BV chip 挤出面板。
   *
   * ⚠️ 文案两个字都没改，只改位置；别的状态仍走下面那个 `<p class="pane-line">`。
   */
  if (q.line && q.lineInline === true) head.appendChild(el('span', 'pane-line-inline', q.line));
  /**
   * BV 号 chip：胶囊之后、靠右（`margin-left: auto`）。
   *
   * `not-play-page` 时**整块不渲染** —— 与 `unlock: null`、`loading: absent`
   * 同一条纪律：非播放页没有 BV 这回事，摆一个"无 BV"是替用户下错结论。
   */
  const bv = bvChip(q.bv ?? { kind: 'not-play-page' }, actions.copyBv);
  if (bv !== null) head.appendChild(bv);
  box.appendChild(head);

  // 行内注脚已经塞进 head 了，这里只处理"独立成行"的其它状态
  if (q.line && q.lineInline !== true) box.appendChild(el('p', 'pane-line', q.line));

  /**
   * ── 加载时间轴速览（T5，2026-11-17）──
   *
   * ## 位置：胶囊与解锁卡**之间**
   *
   * 放这里而不是塞进 `pane-head` 那颗胶囊里：那颗胶囊是 `describePopup()`
   * 的 8 状态判据（已接管 / 未接管 / 非播放页 …），往里加 CDN 维度会把它污染成
   * 一个既说取流状态又说线路状态的复合体 —— 而那两个问题毫无关系
   * （线路是**页面自己**在用哪条 CDN，取流状态是**扩展**有没有接管）。
   *
   * ## 非播放页**整块不渲染**
   *
   * `buildLoadingQuick()` 对 `absent`（含 `undefined`）返回 `null`。
   * 判据在 `buildQualityView()` 里已按页面类型收口，这里只负责如实不画。
   */
  const quick = buildLoadingQuick(q.loading);
  if (quick !== null) box.appendChild(loadingQuickRow(quick, actions.openLoading));

  /**
   * 解锁卡。`null` 时**整块不渲染** —— 包括"等待取流"这类占位也不行：
   * 非播放页根本没有取流这回事，摆一张卡等于让用户等一个不会来的东西。
   */
  if (q.unlock) {
    const card = el('div', 'unlock-card');

    const row = el('div', 'unlock-head');
    row.appendChild(
      el('span', `unlock-title ${q.unlock.improved ? 'good' : 'muted'}`, q.unlock.title),
    );
    row.appendChild(el('span', 'unlock-anchor', q.unlock.anchor));
    card.appendChild(row);

    if (q.unlock.badges.length > 0) {
      const badges = el('div', 'badges');
      for (const b of q.unlock.badges) badges.appendChild(el('span', 'badge-chip', b));
      card.appendChild(badges);
    }

    box.appendChild(card);
  }

  /**
   * ## 屏蔽 PCDN：为什么放在**解锁卡之后、总开关之前**（2026-11-21，入口重排 C-1）
   *
   * 它原来在「显示」Tab 里 —— 位置错在两个层面：
   *
   * 1. **语义**：屏蔽 PCDN 是「取流质量」（把 PCDN 候选的 authority 换成官方镜像），
   *    「显示」Tab 回答的是"页面上显示什么"（角标 / 推荐流）。两件事毫无关系。
   * 2. **阅读顺序**：它和解锁卡是**同一类事** —— 卡在说"这条流拿到了什么"
   *    （已解锁 / 4K / 60fps），开关在说"要不要换一条线路去取"。
   *    紧挨着读，才是一句完整的话：**先看拿到什么 → 再决定换不换线路 → 再决定要不要扩展接管**。
   *
   * ⚠️ 放速览行**之前**会把"看数据"和"改配置"混在相邻两行里，
   * 把"这条流怎么样"的三段读成一堆并列项 —— 所以不选那个位置。
   *
   * ### hint 为什么只讲"能干什么"，不再讲"代价"
   *
   * ADR 0039 把"删除 PCDN 候选"升级为"把候选的 authority 换成官方镜像"，
   * **候选条数不变**（4K 验证 33/33 = 206，`REPORT-rewrite-4k.md`）。
   * 所以旧文案"剔除后只剩一条线路、弱网更容易卡"**不再成立** —— 那是删时代的代价。
   *
   * 之后曾写"部分起播会变慢"（代价是少数 `mcdn` + `/v1/resource/upgcxcode/` 的候选
   * 必须经官方代理包装）。**这句 2026-11-19 撤掉**，依据是三轮实测（ADR 0039
   * 「proxy 代价的结案」）：
   *
   * - TTFB 是两档波动值（同一批候选测出 949 / 220 / 297 ms），**不是稳定属性**，
   *   写"变慢"既可能夸大也可能低估；
   * - 吞吐才是可靠口径：36 对配对（各下 2 MiB、交替 × 3 轮）proxy 中位 7.78 MB/s
   *   vs 直连 5.27 MB/s，**stall 0/36**，36/36 满足轨码率 1.5 倍余量；
   * - 16 MiB 长窗口（2 MiB 只够 23 Mbps 的轨播 0.7 s，会漏掉限速拐点）8 对：
   *   proxy **8/8 全程不掉速**（末/首 1.68–6.25）。直连侧 `mirrorbd` 2 条呈断崖后平稳，
   *   但按轨码率算**稳态余量仍 2.0×/4.6×，可播**；全 16 行里唯一绝对不够播的是
   *   `mirrorcoso1` 上某轨的**首桶**（0.29×，慢启动所致）—— 风险性质是起播慢，不是卡顿。
   *
   * 用户要的是一眼看懂能干什么。代理包装属于诊断面板该说的事，不是开关描述。
   * 不写收益数字的纪律不变 —— ADR 0038「价值判断」节。
   *
   * ### 可点性
   *
   * 只判"读没读到"（`null` → 禁用）。它与账号、身份都无关 ——
   * 过滤发生在取流数据上，没登录扩展账号时这个开关没有意义，但也不会因此变灰：
   * 判据越多，越容易写出"用户不知道为什么点不动"的开关。
   */
  box.appendChild(
    switchRow({
      label: '屏蔽 PCDN 线路',
      hint: '把 PCDN 线路换成官方线路',
      checked: actions.pcdnFilterEnabled === true,
      disabled: actions.pcdnFilterEnabled === null,
      onToggle: actions.togglePcdnFilter,
    }),
  );
  if (actions.pcdnFilterReadFailed) {
    box.appendChild(el('p', 'pane-note', `读不到这个开关的当前设置 —— ${RECOVERY_HINT}`));
  }

  /**
   * 总开关。
   *
   * ⚠️ `proxyEnabled === null`（读不到 `proxy/status`）时**禁用**，而不是画成"关"。
   * 把"未知"画成"关"，用户会以为功能自己关掉了 —— 与角标开关同一个纪律。
   *
   * ## 2026-11-27 23:06 **第三版（定稿）**
   *
   * | 情况 | 禁用？ | 整行淡？ | 点击效果 |
   * | --- | --- | --- | --- |
   * | 状态读不到（`proxyEnabled === null`） | ✅ | ❌ | 不可点 + 「状态读取失败，暂时无法切换」 |
   * | **没有可用账号**（`!proxyUsable`） | ❌ | ❌ | **不翻转值 → 跳「账号」Tab** |
   *
   * ### 为什么"没账号"这一档又变回可点（一天里第三次改）
   *
   * 完整轨迹见 ADR 0046 §三。一句话：**两个开关要一致** ——
   * 推荐流开关在无凭据时本来就没法用，若它可点而总开关灰着，同一个面板里
   * 两套规则；而"能点 → 去登录"比"灰着 + 不解释"更能让人继续往下走。
   *
   * ### 它不算"点了没反应"，也不算"假开关"
   *
   * - **有明确的导航结果**：页面真的切到「账号」页，扫码按钮被高亮
   * - **不翻转值、不写存储**：`navigateInstead` 在 `change` 里当场把 `checked`
   *   复位（见 `dom.ts`），所以"看起来被开启了"这件事不会发生
   * - **值的真实生效条件没有放松**：仍由 `isStreamingReady()` 决定要不要装规则
   *
   * ### 那句长红字**不回来**
   *
   * 「还没有可用的取流账号 —— 到「账号」Tab 扫码登录取流账号后就能打开」
   * 在 19:xx 那一轮已由用户要求删除，**至今有效**。这一行保留 `hint`
   * （"使用取流账号的大会员权益(如有)…"）—— 它说明**功能是什么**，不是催登录。
   */
  /**
   * 「可点但换个动作」只在**状态读得到 + 账号不可用**时挂。
   *
   * - 状态读不到 → `disabled` 已经挡掉 change，不需要第二个动作
   * - 账号可用 → 正常切换，`onToggle` 生效
   */
  const navigateInstead =
    q.proxyEnabled === null || actions.proxyUsable ? undefined : () => actions.gotoAccount();

  box.appendChild(
    switchRow({
      label: '使用取流账号播放',
      hint: '使用取流账号的大会员权益(如有)让视频以更高画质播放，收藏/点赞/历史仍记在主账号上',
      /**
       * ⚠️ 不可切换时**仍然渲染开关本身**（不是不渲染）。
       *
       * handoff §2.3 第 9 条：控件消失是隐形 bug —— 用户看不见就以为功能没做。
       * `checked` 照旧反映用户设的值（task-10 的要求：**保留原本的状态**）——
       * 包括"没账号但原来是开"的那一种：值不变、功能不生效，界面照样说"开"。
       */
      checked: q.proxyEnabled === true,
      /** 只剩"状态读不到"这一种禁用（真故障） */
      disabled: q.proxyEnabled === null,
      /**
       * ⚠️ **不传 `dim`**（2026-11-27 23:06）。
       *
       * 整行淡表示"本质不可用"，而没账号时它现在是**可点**的 ——
       * 给一个能点的控件按暗，比不禁用更让人困惑。剩下的禁用形态（读不到状态）
       * 只该淡表盘，因为那种灰会自己恢复。
       */
      ...(navigateInstead === undefined ? {} : { navigateInstead }),
      onToggle: actions.toggleProxy,
    }),
  );

  /**
   * ## 只剩"状态读不到"这一句
   *
   * 「状态读取失败，暂时无法切换」**必须保留** —— 那是真故障（读不到
   * `proxy/status`），与"没登录"性质不同，用户也确实需要知道该重开面板重读。
   *
   * ⚠️ **不要再加回"没有可用账号"的长红字**：它已由用户裁决删除（ADR 0046 §三）。
   */
  if (q.proxyEnabled === null) {
    box.appendChild(el('p', 'pane-note', '状态读取失败，暂时无法切换'));
  }

  return box;
}

// ─────────────────────────── 净化 Tab ───────────────────────────

/**
 * 净化 Tab：四个布尔开关 + 二级浮层入口。
 *
 * ## 四个开关的来源
 *
 * `CLEAN_OPTION_META` 是**唯一真相源**（`clean-options.ts`），文案不在 UI 里另写一份。
 * 顺序也用它的顺序 —— 设置页与面板必须一致，否则用户换个地方看就找不到同一项。
 *
 * ## 二级浮层入口
 *
 * 「首页净化 ▸」不是开关，是**进入二级页的入口**：9 个分类 + 隐藏顶部大图
 * 放在那里。不进二级的话，面板里要平铺 9 个分类开关，把三个 Tab 挤成一坨。
 *
 * @param openSub 点击"首页净化 ▸"时调用（由编排层压栈）
 */
/**
 * 一级「净化」Tab **只放广告相关的三项**。
 *
 * ## 为什么 `homeHideSwipe` 不在这里
 *
 * `CLEAN_OPTION_META` 里它有，但它属于**首页净化**那一组，
 * 与 9 个分类一起放在二级浮层（`homeCleanPane`）。
 *
 * 否则它会同时出现在一级 Tab 和二级页里 —— 两个位置同一个开关，
 * 用户在二级页里改了、回到一级看到状态没变（或反之）会以为其中一个是坏的。
 *
 * 这条过滤是**按归组**而不是"少写一项"：`homeHideSwipe` 在二级页里有明确的家，
 * 见 `homeCleanPane`。
 */
const AD_OPTION_KEYS = new Set<CleanOptionKey>([
  'adEnabled',
  'adPreserveEventBanner',
  'adPreserveDynamicPromo',
  'adPreserveLiveBanner',
  'adDebug',
]);
/** 这四项是 `adEnabled` 的子项（总开关关着时置灰） */
const AD_SUB_OPTION_KEYS = new Set<CleanOptionKey>([
  'adPreserveEventBanner',
  'adPreserveDynamicPromo',
  'adPreserveLiveBanner',
  'adDebug',
]);

export function cleanTab(
  prefs: CleanPreferences | null,
  actions: {
    toggleOption: (key: CleanOptionKey, next: boolean) => void;
    openSub: () => void;
    /**
     * ## ❌ 这里曾有 `toggleFeedBoundary` / `feedBoundaryEnabled`（2026-11-11 删除）
     *
     * 它们服务于「显示推荐来源分界线」那个开关。**分界线功能整体取消**：
     *
     * 1. 用户裁决：设完取流账号后直接隐藏 `.feed-card`，首屏就是取流账号的，线没有意义
     * 2. 而隐藏方案也因**选择器与身份两层都未验证**（父子嵌套 / M1）而冻结
     *
     * 所以净化 Tab 里那个开关、它的 action、它的参数全部删除。
     *
     * ⚠️ **不要为了"以后可能要用"把它加回来** —— 一个"看起来在做"
     * 但永远不生效的开关，比没有更糟（用户会拨它，然后什么都没发生）。
     */
  },
): HTMLElement {
  const box = el('div', 'tab-pane');

  // 还没读出来：整块禁用，**不把 null 当成全关**
  const unknown = prefs === null;
  const options = prefs?.options ?? null;

  for (const meta of CLEAN_OPTION_META) {
    if (!AD_OPTION_KEYS.has(meta.key)) continue;
    /**
     * `adDebug` / `adPreserveEventBanner` 是广告的子项：总开关关着时置灰。
     * 判据与设置页 `clean.tsx` 的 `isSubAdOption` 一致 —— 两处必须同语义，
     * 否则用户在面板里能点、在设置页里点不了（或反之），会以为其中一个坏了。
     */
    const isSub = AD_SUB_OPTION_KEYS.has(meta.key);
    const dim = isSub && options?.adEnabled !== true;

    box.appendChild(
      switchRow({
        label: meta.label,
        hint: meta.hint || undefined,
        checked: options?.[meta.key] === true,
        disabled: unknown || dim,
        dim,
        onToggle: (next) => actions.toggleOption(meta.key, next),
      }),
    );
  }

  if (options && describeAdDebugCaveat(options)) {
    box.appendChild(el('p', 'pane-note warn', describeAdDebugCaveat(options) ?? ''));
  }

  // ── 二级浮层入口 ──
  const sub = el('button', 'sub-entry');
  sub.type = 'button';
  const count = prefs?.hideCategories.length ?? 0;
  sub.appendChild(el('span', undefined, '首页净化'));
  /**
   * ## hint 要说清「点进去有什么」（2026-11-20 UI 审计）
   *
   * 旧文案在没隐藏过任何分类时只写「9 个分类」—— 用户在一级页看到这四个字，
   * 不知道它是"9 个开关"还是"9 个已隐藏的东西"，也不知道二级页里还有
   * 「隐藏顶部大图」那一项（它只存在于二级页，见 `homeCleanPane`）。
   *
   * 现在：没隐藏过 → 说明二级页里**有什么**（分类 + 顶图）；
   * 隐藏过 → 报**已经生效的数量**（这时数量是用户更关心的信息）。
   *
   * ⚠️ 分类数走 `OBSERVED_CATEGORIES.length`，**不写死 9** ——
   * 那 9 项是 2026-10-31 实测出来的（`home-selectors.ts:24-35`），
   * B站 加一个分类时写死的数字就会撒谎。
   */
  sub.appendChild(
    el(
      'span',
      'sub-entry-hint',
      count > 0
        ? `已隐藏 ${String(count)} 类`
        : `${String(OBSERVED_CATEGORIES.length)} 个分类 · 顶部大图`,
    ),
  );
  sub.appendChild(entryChevron());
  sub.addEventListener('click', (ev) => {
    ev.stopPropagation();
    ev.preventDefault();
    actions.openSub();
  });
  box.appendChild(sub);

  /**
   * ## ⚠️ 角标开关与诊断入口**已从这里移走**（2026-11-10 真机反馈）
   *
   * 它们搬去了新的「显示」Tab（见 `displayTab`）。原因：
   * 角标是**界面偏好**、诊断是**排查工具**，都不是"净化页面内容"。
   *
   * `docs/02-ui-spec.md` §4.3 当初在 options 里就论证过这条，
   * 面板里却重犯了 —— 用户指出后单开「显示」Tab。
   */

  return box;
}

// ─────────────────────────── 显示 Tab ───────────────────────────

/**
 * 「显示」Tab —— 回答"**页面上显示什么**"（2026-11-10 新增，真机反馈）。
 *
 * ## 为什么单开这个 Tab
 *
 * 原来角标开关和诊断入口都塞在**净化** Tab 底部。用户指出位置不对：
 *
 * | 项 | 是什么 | 为什么不属于「净化」 |
 * | --- | --- | --- |
 * | 页内角标 | **界面偏好** | 「净化」回答"我让网站变成什么样"，而角标是"我要不要看到自己的状态" |
 * | 诊断 | **排查工具** | 塞在净化里会让人以为它是净化的一部分 |
 *
 * `docs/02-ui-spec.md` §4.3 当初在 options 里就专门论证过这条：
 * > 塞「诊断」页 → 用户会以为它是排查工具，而它是常驻的显示偏好
 *
 * 面板里重犯了同一个错，所以单开。
 *
 * ## 现在这个 Tab 只剩**两个开关**（2026-11-21，入口重排）
 *
 * 两件事都从它搬走了，理由都是"位置本身就是错的"：
 *
 * | 项 | 搬到哪 | 为什么 |
 * | --- | --- | --- |
 * | 屏蔽 PCDN | **画质** Tab | 它改的是**取流线路**（取流质量），不是"页面上显示什么" |
 * | 诊断 | **`sheet-head` 全局图标** | 它回答"这个扩展此刻健不健康"，与正在看哪一页无关 |
 *
 * 所以本 Tab 现在的语义终于单一了：**页面上要不要显示我的东西**
 * （页内角标 / 首页推荐流用谁的凭据）。
 *
 * ⚠️ 角标开关写完**不需要**面板做什么：`entrypoints/content.ts` 监听
 * `BADGE_ENABLED_KEY` 的 `storage.onChanged` 并立刻重画角标。
 *
 * @param badgeEnabled 角标开关。`null` = 还没读出来 → 禁用，**不画成"关"**
 * @param badgeReadFailed 角标开关**读失败**（`true` 时禁用态要说明原因）。
 *   默认 `false`：区分"正在读"与"读不到" —— 见 `panel.ts` 的 `badgeReadFailed`。
 */
export function displayTab(
  badgeEnabled: boolean | null,
  actions: {
    toggleBadge: (next: boolean) => void;
    /**
     * ## ❌ 这里曾有 `openDiag`（2026-11-21 删除，入口重排 C-2）
     *
     * 诊断入口从「显示」Tab 提到了 `sheet-head` 的全局图标按钮
     * （`sidebar.ts` 的 `.diag-open`），任何 Tab 都能进 ——
     * 因为"排查工具"本来就不属于任何一个 Tab 的内容，它回答的是
     * "这个扩展此刻健不健康"，与当前看的是哪一页无关。
     *
     * 所以这个回调参数**整个删掉**：本 Tab 不再有任何通往诊断的路。
     * ⚠️ **不要为了"以防万一"把它加回来** —— 一个没有调用点的可选参数
     * 只会让下一个人以为这里还有入口。
     */
    /**
     * ## ❌ 这里曾有 `badgeUsable` / `badgeDisabledReason`（2026-11-27 删除，ADR 0046）
     *
     * 它们的来历：2026-11-16 用户报「没有登录扩展账号时，页内角标的开关即便打开了
     * 也不会出现页内角标」。当时的判据是 `buildBadge()` 的第一条「没在代理 → 不显示」，
     * 于是按「使用取流账号播放」同一套办法把开关**灰掉 + 说明原因**。
     *
     * ## 为什么现在整条删掉
     *
     * 那条判据本身被推翻了：角标从"接管标记"改成"**本页画质指示器**" ——
     * 不接管时它也画（只要**确实观测到高度**），只是圆点用中性色、
     * 详情前缀「未接管 · 」。所以「没账号 ⇒ 开关不可用」这个前提**不存在了**。
     *
     * ⚠️ **不要为了"以后可能要用"把它加回来** —— 它连着两处常驻红字，
     * 而那正是本轮要删的东西（ADR 0046 §三）。
     */
    /**
     * ── 首页推荐流开关（2026-11-11 从「账号」Tab 迁来）──
     *
     * ## 为什么归「显示」而不是「账号」
     *
     * 用户原话：「**移到显示 tab，但不改 tab 名**」。
     *
     * 语义上也确实更合：这个 Tab 的现有内容（页内角标）都是
     * **"页面怎么表现"的偏好**，而"首页用谁的推荐"正是同一类。
     * 它**不是**"我有哪几个号"——那才是「账号」Tab 的回答。
     *
     * ## 可点性判据不变
     *
     * 仍然是 `hasCredential`（没有托管账号就没有"另一个账号"可用），
     * **不是** `streamingIdentity` —— 见 `accountTab` 里那段原注释。
     * 迁 Tab 只改渲染位置，**不改判据**。
     */
    feedAccountEnabled: boolean;
    toggleFeedAccount: (next: boolean) => void;
    /** 有没有扫码登录过扩展账号 —— 决定推荐流开关**是切换**还是**跳「账号」Tab** */
    hasCredential: boolean;
    /**
     * ── 「这里做不了，去账号页做」的出口（2026-11-27 23:06，ADR 0046 §三）──
     *
     * 本 Tab 的推荐流开关在无凭据时调它；画质 Tab 的总开关也调同一件事。
     *
     * ⚠️ **不带参数**：两个开关去的是同一个地方（「账号」页），
     * 不需要"为什么来"的枚举 —— 那种只剩一个取值的枚举是纯噪音。
     */
    gotoAccount: () => void;
    /**
     * 角标开关**读失败**（`true` 时禁用态必须说明原因）。
     *
     * ## 为什么必须是显式字段而不是从 `badgeEnabled === null` 推
     *
     * `badgeEnabled === null` 同时表示「正在读」与「读不到」：
     *   - 正在读 → 灰几毫秒是正常的，不该弹一句"失败"
     *   - 读不到 → **必须解释**，否则用户面对一个永远点不动的开关
     *
     * 两者混在一起，就写不出"只在真的失败时才说话"的断言
     * （那正是 task-5 卡里提醒的"很容易写成永远为真的断言"）。
     */
    badgeReadFailed: boolean;
    /**
     * ── 评论 IP 属地开关（2026-12-04，ADR 0049）──
     *
     * 默认开的显示功能（用户 2026-12-26 调整）。`checked` 只反映用户选择；`onToggle` 由编排层
     * 负责乐观更新 + 写 `storage.local`（`pluma:comment-ip-enabled`），
     * 不涉及 DNR / 网络，写完由 content 侧镜像成 DOM 属性即可生效。
     */
    commentIpEnabled: boolean;
    toggleCommentIp: (next: boolean) => void;
    /**
     * ── 树状楼中楼开关（2026-12-17）──
     *
     * 默认开的显示功能（用户 2026-12-26 调整）。`checked` 只反映用户选择；`onToggle` 由编排层负责
     * 乐观更新 + 写 `storage.local`（`pluma:comment-tree-enabled`），
     * 写完由 content 侧镜像成 DOM 属性即可生效，不涉及 DNR / 网络改写。
     *
     * 做成可选：与 `PanelActions` 同纪律 —— 面板缺它也能渲染（当"关"处理），
     * 不强迫既有只构造 `displayTab` actions 桩的单测逐个补字段。
     */
    commentTreeEnabled?: boolean;
    toggleCommentTree?: (next: boolean) => void;
    /**
     * ── 直播间开关（2026-12-26）──
     *
     * 自动最高画质默认关（`=== true`）、快捷键默认开（`!== false`）；可选字段
     * 与 commentTree 同纪律，面板缺它也能渲染。
     */
    liveAutoQualityEnabled?: boolean;
    toggleLiveAutoQuality?: (next: boolean) => void;
    liveShortcutsEnabled?: boolean;
    toggleLiveShortcuts?: (next: boolean) => void;
    /**
     * ── 视频环境光（BewlyCat 移植）──
     *
     * 只有这两项可写：总开关 + 算法二选一。影院预设与 30fps 全锁死，
     * 界面不提供任何调参入口。四个字段**必填**，缺一个就是死控件
     * （与 `PanelActions` 的可选纪律不同，这里刻意收紧）。
     */
    ambilightEnabled: boolean;
    toggleAmbilight: (next: boolean) => void;
    ambilightDiffusion: AmbilightDiffusion;
    setAmbilightDiffusion: (next: AmbilightDiffusion) => void;
  },
): HTMLElement {
  const box = el('div', 'tab-pane');

  box.appendChild(el('p', 'diag-section', '页内显示'));
  box.appendChild(
    switchRow({
      label: '页内角标',
      /**
       * ## hint 2026-11-27 改口（ADR 0046 §四）
       *
       * 原来是「**接管生效时**，在播放器右下角显示…」—— 前半句是**条件**。
       * 那个条件已经不存在了：角标现在不接管也画（只要确实观测到高度），
       * 于是"接管生效时"会让用户以为"没登录就看不到"。
       *
       * 现在说的是**它显示什么**（实际分辨率 / 帧率 / 音频编码），
       * 不再声明条件 —— 条件写在角标自己身上（未接管时前缀「未接管 · 」）。
       */
      hint: '在播放器右下角显示本页实际分辨率、帧率、音频编码',
      checked: badgeEnabled === true,
      /**
       * ⚠️ 现在**只剩一种禁用**：读不到开关设置（`badgeEnabled === null`）。
       *
       * `!badgeUsable`（"没接管，所以角标不可能出现"）那条判据已删除 ——
       * 角标不再依赖接管（ADR 0046）。所以也不再传 `dim`：
       * 唯一剩下的形态是"此刻读不到"，那是会自己恢复的，按暗整行等于说"坏了"。
       */
      disabled: badgeEnabled === null,
      onToggle: actions.toggleBadge,
    }),
  );
  /**
   * ## 只剩"读失败"这一句（2026-11-27）
   *
   * 旧实现还有第二个分支（`!badgeUsable` → 渲染 `badgeDisabledReason`），
   * 那句「还没有可用的取流账号 —— 到「账号」Tab 扫码登录后，角标才会出现」
   * 已删除：角标不再依赖账号，那句话从此是错的。
   *
   * ⚠️ 「读不到角标开关的当前设置」**保留** —— 它描述的是真故障
   * （连用户的选择都读不出来），与"没登录"完全不同。
   */
  if (actions.badgeReadFailed) {
    /**
     * 前半句说"这一处坏在哪"（角标开关的设置读不到），后半句统一走 `RECOVERY_HINT`。
     * 见 `panel-data.ts` 里那个常量的注释（2026-11-20 UI 审计）。
     */
    box.appendChild(el('p', 'pane-note', `读不到角标开关的当前设置 —— ${RECOVERY_HINT}`));
  }

  /**
   * ── 视频环境光（BewlyCat 移植，PRD §4.2）──
   *
   * 这是"查看器不是操作台"的最直接落地：一个总开关、一个算法二选一，
   * hint 只陈述"当前是什么"（影院预设 + 固定帧率），不展示任何可调参数。
   * 算法组在总开关关闭时**置灰但保留值**，因为关掉总开关不等于丢掉选择。
   */
  box.appendChild(el('p', 'diag-section', '视频环境光'));
  box.appendChild(
    switchRow({
      label: '视频环境光',
      hint: '影院预设 · 高斯柔化 / 泊松扩散 · 30fps 固定',
      checked: actions.ambilightEnabled !== false,
      onToggle: actions.toggleAmbilight,
    }),
  );
  box.appendChild(
    radioGroupRow({
      label: '扩散算法',
      name: 'pluma-ambilight-diffusion',
      options: [
        { value: 'gaussian', label: '高斯柔化' },
        { value: 'poisson', label: '泊松扩散' },
      ],
      value: actions.ambilightDiffusion,
      disabled: actions.ambilightEnabled === false,
      onSelect: (value) => actions.setAmbilightDiffusion(value as AmbilightDiffusion),
    }),
  );

  /**
   * ── 直播间（2026-12-26）──
   *
   * 两个开关都只在直播播放页（`live.bilibili.com/<房间号>`）生效：
   * - 自动最高画质：进入房间后把画质切到当前直播间可选最高一档（默认关）；
   * - 直播快捷键：F 全屏 / D 弹幕 / ↑↓ 音量（默认开，对齐视频详情页原生键位）。
   */
  box.appendChild(el('p', 'diag-section', '直播间'));
  box.appendChild(
    switchRow({
      label: '自动切换最高画质',
      hint: '进入直播间后自动切换到当前直播间的最高画质',
      checked: actions.liveAutoQualityEnabled === true,
      onToggle: actions.toggleLiveAutoQuality ?? (() => undefined),
    }),
  );
  box.appendChild(
    switchRow({
      label: '直播快捷键',
      hint: 'F 切换全屏 · D 开关弹幕 · ↑↓ 调节音量',
      checked: actions.liveShortcutsEnabled !== false,
      onToggle: actions.toggleLiveShortcuts ?? (() => undefined),
    }),
  );

  /**
   * ## 首页推荐流（2026-11-11 从「账号」Tab 迁来）
   *
   * ## 说明文字的两次反转
   *
   * - **2026-11-12（task-11）**：用户要求删掉长描述（「标题已经能够完美解释」），
   *   于是 `hint` 被整个去掉，下方那句引导语也一并删除。
   * - **2026-12-04**：用户又要求加回一句短描述 ——
   *   `将首页推荐流的卡片替换为取流账号拉取`。只加这一句，**不要**把当年删掉的
   *   长文案（「打开后，首页推荐换成取流账号的…」）或机制词（首屏 / 滚动加载 / 隐藏）搬回来。
   *
   * ### 已知副作用（用户已明确接受）
   *
   * ~~无凭据时这个开关是**灰的且没有原因说明**~~ → **2026-11-27 23:06 取消**：
   * 无凭据时它**不再灰**，改成"可点 → 跳「账号」Tab"（见下面的 `navigateInstead`）。
   * 那个副作用是"灰 + 不解释"时代的问题，现在不适用了。
   *
   * 机制细节（首屏藏 / 滚动换 Cookie）在 [ADR 0035] 里给维护者，**不在界面上**。
   */
  box.appendChild(el('p', 'diag-section', '首页推荐流'));
  box.appendChild(
    switchRow({
      label: '首页推荐流使用取流账号',
      hint: '将首页推荐流的卡片替换为取流账号拉取',
      /**
       * ## ⚠️ 渲染的必须是**生效状态**，不是"用户选的开关值"（2026-11-12，task-5）
       *
       * 旧写法是 `checked: actions.feedAccountEnabled` —— 于是「用户开过这个开关、
       * 后来退出了取流账号」时，控件渲染成**「开 + 灰」**，而功能其实没在生效。
       *
       * 真机证据（`poc/probe/logout-login/REPORT.md` E-3）：
       * `@e267 checkbox [disabled] [checked]="on"` —— **陈述了一件没发生的事**。
       *
       * 判据在 `rule-plan.ts` 的 `buildRulePlan()`：
       * ```
       * if (!state.hasCredential) return { feedStreaming: false, feedAccount: false };
       * ```
       * 没有凭据时 `feedAccount` **恒为 `false`**。
       *
       * ### 所以 `checked` 与 `disabled` 用**同一个与逻辑**
       *
       * ⚠️ **判据一行没改**（裁决文件「定稿 C」）：`disabled` 仍然只判
       * `hasCredential`，`rule-plan.ts` 里那个"只看 `feedAccountEnabled`"的
       * 独立防线也一个字没动。这里改的只是**这一个控件渲染什么值**。
       *
       * ⚠️ 也**没有**去改通用的 `switchRow()`（`dom.ts`）。
       */
      checked: actions.hasCredential && actions.feedAccountEnabled,
      /**
       * ## 没有托管账号 → **可点，点了跳「账号」Tab**（2026-11-27 23:06 定稿）
       *
       * 判据**一个字没改**（仍是 `!hasCredential`，不掺任何身份相关值 ——
       * 那是"两个功能独立"在代码上的落地），改的只是"没有前置条件时给什么动作"：
       *
       * | 旧 | 现在 |
       * | --- | --- |
       * | `disabled` + `dim`，且没有原因说明 | **不禁用、不淡**，点击**不翻转值**、跳「账号」Tab |
       *
       * ⚠️ **不许顺手把 `disabled` / `dim` 加回来**：用户明确要求"两个开关都可点"。
       * ⚠️ **`checked` 的与逻辑不许动**：它渲染的是**生效状态**，无凭据时恒 `false`
       * （2026-11-12 修过真机 bug：旧写法渲染成"开 + 灰"，陈述了一件没发生的事）。
       * 现在"可点"与"值是关"同时成立，这不矛盾 —— 值说的是"生效了吗"，
       * 可点说的是"点一下能去哪"。
       */
      navigateInstead: actions.hasCredential ? undefined : () => actions.gotoAccount(),
      onToggle: actions.toggleFeedAccount,
    }),
  );

  /**
   * ## ⚠️ 屏蔽 PCDN 开关**已从这里移走**（2026-11-21，入口重排 C-1）
   *
   * 它搬去了「画质」Tab，紧跟在解锁卡之后、总开关之前。
   * 理由：屏蔽 PCDN 改的是**取流线路**（取流质量），而这个 Tab 回答的是
   * "页面上显示什么"。两件事没有任何关系 —— 与当初把诊断搬出去是同一类错位。
   *
   * 见 `qualityTab()` 里那段注释（写清了新位置的选择理由与 hint 的来龙去脉）。
   */

  /**
   * ── 评论 IP 属地（2026-12-04，ADR 0049）──
   *
   * ## 为什么归「显示」Tab
   *
   * 它回答的是"页面上**显示什么**"（在每条评论时间旁多一截属地文本），
   * 与「页内角标」「首页推荐流」是同一类偏好。它**不改取流、不拦网络**，
   * 只读 B站 评论组件里的 `reply_control.location` 并追加纯文本。
   *
   * ## 文案（hint）
   *
   * 2026-12-04 用户定为一句：`在每条评论旁显示IP属地(仅登录后可见)`。
   * 只保留「显示什么 + 前提（仅登录后可见）」；降级行为（拿不到字段就不显示、
   * 不编「未知」）仍由实现保证，但不再写进界面文案。
   */
  box.appendChild(el('p', 'diag-section', '评论'));
  box.appendChild(
    switchRow({
      label: '评论 IP 属地',
      hint: '在每条评论旁显示IP属地(仅登录后可见)',
      checked: actions.commentIpEnabled !== false,
      onToggle: actions.toggleCommentIp,
    }),
  );

  /**
   * ── 树状楼中楼（2026-12-17）──
   *
   * 与上面的 IP 属地同属「显示 / 评论」分组、紧邻排列，但**两个开关完全独立**：
   * 它把同一楼里平铺的子回复按父子关系缩进（封顶 2 层）、画竖线、支持按分支折叠。
   * 只读评论组件 `__data` + 一条只读 GET 拿层级，**不拦网络、不改响应体**；
   * 层级缺失时静默降级为只处理 DOM 已渲染的浅层。
   */
  box.appendChild(
    switchRow({
      label: '树状楼中楼',
      hint: '按父子关系缩进楼中楼并可折叠分支(仅登录后显示完整层级)',
      checked: actions.commentTreeEnabled !== false,
      onToggle: actions.toggleCommentTree ?? (() => undefined),
    }),
  );

  return box;
}

/**
 * 二级入口右侧的「›」。
 *
 * 抽成一行是因为它原本有两处调用（首页净化 / 诊断），而"两个地方各拼一次"就是
 * 下次其中一处改样的起点 —— 与 `.acct-actions` 那条纪律同一个道理。
 *
 * ⚠️ 2026-11-21 后只剩**一处**调用（「首页净化」）：诊断入口搬去了 `sheet-head`
 * 的全局图标按钮，那里不放箭头（它不在"进入二级的列表行"里）。
 * 保留这个函数而不是就地内联：类名 `.sub-entry-chevron` 是类名契约的一部分
 * （`ui-class-contract.test.ts`），合成一处也不会让它更容易改错。
 */
function entryChevron(): HTMLElement {
  const box = el('span', 'sub-entry-chevron');
  box.appendChild(iconChevron('right'));
  return box;
}

// ─────────────────────────── 二级浮层：首页净化 ───────────────────────────

/**
 * 二级浮层「首页净化」：隐藏顶部大图 + 9 个分类。
 *
 * ## 为什么是"返回"而不是"跳转"
 *
 * 用返回栈（见 `panel.ts` 的 `viewStack`），不是新窗口也不是新标签页。
 * 用户在首页看得好好的，点一下设置不该丢掉上下文 —— 这条与
 * popup「播放账号」就地展开是同一个理由（`02-ui-spec.md` §2.6）。
 *
 * @param back 点返回时调用（编排层弹栈）
 */
export function homeCleanPane(
  prefs: CleanPreferences | null,
  actions: {
    toggleOption: (key: CleanOptionKey, next: boolean) => void;
    toggleCategory: (cat: string, next: boolean) => void;
    back: () => void;
  },
): HTMLElement {
  const box = el('div', 'tab-pane');

  const bar = el('div', 'sub-bar');
  const backBtn = el('button', 'sub-back');
  backBtn.type = 'button';
  backBtn.appendChild(iconChevron('left'));
  backBtn.appendChild(el('span', undefined, '返回'));
  backBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    ev.preventDefault();
    actions.back();
  });
  bar.appendChild(backBtn);
  bar.appendChild(el('span', 'sub-title', '首页净化'));
  box.appendChild(bar);

  const unknown = prefs === null;
  const options = prefs?.options ?? null;

  // 隐藏顶部大图（布尔项，不是分类）
  const swipeMeta = CLEAN_OPTION_META.find((m) => m.key === 'homeHideSwipe');
  box.appendChild(
    switchRow({
      label: swipeMeta?.label ?? '隐藏顶部大图推荐',
      checked: options?.homeHideSwipe === true,
      disabled: unknown,
      onToggle: (next) => actions.toggleOption('homeHideSwipe', next),
    }),
  );

  box.appendChild(el('p', 'pane-note', '按分类隐藏首页的专题推荐位。'));

  const cats = prefs?.hideCategories ?? [];
  for (const cat of OBSERVED_CATEGORIES) {
    box.appendChild(
      switchRow({
        label: cat,
        checked: cats.includes(cat),
        disabled: unknown,
        onToggle: (next) => actions.toggleCategory(cat, next),
      }),
    );
  }

  return box;
}

// ─────────────────────────── 账号 Tab ───────────────────────────

/**
 * 账号 Tab：A/B 双卡 + 登录入口。
 *
 * ## 视觉层级刻意拉开（`02-ui-spec.md` §2.4）
 *
 * 用户的潜在恐惧是"我的号会不会被切走"。所以要让人一眼看出：
 * A 是**主账号**（只读、灰、列出收藏/点赞/评论/历史四项社交行为），
 * B 是**受控工具**（信息色、副标题写「仅取流」）。
 *
 * ## 不许编数据
 *
 * 昵称读不到就写占位（`primaryPlaceholder()`，复用而不是另写一份文案），
 * 等级读不到就写「只读」，**不编一个 LV 数字**。
 */
/**
 * 账号 Tab 的动作。
 *
 * ## 为什么 2026-11-10 从「只有 login」变成了三个（真机功能缺失）
 *
 * 迁移时漏了 `logout` —— 原 `options/sections/account.tsx` 有「重新登录」和
 * 「退出播放账号」两个按钮，随 options 一起删了，但面板没接上。
 *
 * 结果：**配置成功之后账号 Tab 一个按钮都没有**，用户既不能重新登录，也不能退出。
 * 这是功能缺失，不是设计。
 *
 * ⚠️ `logout` 返回 `Promise<{ok, detail?}>` 而不是 `void`：
 * 失败必须能让 UI 说清原因（"点了没反应"是最糟的反馈）。
 */
export interface AccountActions {
  /** 打开扫码窗口（`login/open`） */
  login: () => void;
  /** 退出播放账号（`account/remove`）。**调用前 UI 必须已经过两步确认** */
  logout: () => Promise<{ ok: boolean; detail?: string }>;
  /**
   * ── 退出结果的**出口**（2026-11-12，task-3 修路径②）──
   *
   * ## 为什么不能继续写在 `box` 里
   *
   * 旧实现把结果写进 `box` 的 `.acct-result`（本文件末尾那段）。而
   * `panel.ts` 的 `render()` 每次切 Tab / `setModel` 都会
   * `replaceChildren(content, [accountTab(...)])` —— **整个 `box` 被丢弃**，
   * 刚写的结果文案随之消失。
   *
   * 更糟的是**退出成功本身会触发重画**：`logout` 的实现会重新取数并
   * `setModel()`，那次重画必然把 `.acct-result` 冲掉。于是用户点了
   * 「确认退出」，面板看起来**什么都没发生**（取证 A 节路径②）。
   *
   * 而竞态（重画先到还是文案先写）决定了文案能不能被看到**一瞬** ——
   * 这正是用户说的「**有些时候**点击退出……没有任何变化」。
   *
   * ## 怎么修 / 修成什么样
   *
   * 由**编排层**（`panel.ts`）把结果交给 `PanelController.showNotice()`：
   * 它挂在 `root` 上（**跨 `replaceChildren` 存活**，见那条的注释），
   * 与登录结果同一条通道，不另造第二套提示机制。
   *
   * ⚠️ 本模块**不认识** `PanelController`（`tabs.ts` 是纯 DOM 层，
   * 不 import 编排层）—— 所以这里只声明一个回调，实现由调用方注入。
   * 这与 `toggleStreamingIdentity` 同一个手法。
   *
   * @param text 给用户看的一句话
   * @param ok   `true` 中性/成功色，`false` 危险色
   */
  notifyResult: (text: string, ok: boolean) => void;
  /**
   * ── 取流身份（2026-11-11，步骤 4）──
   *
   * ## 为什么是**必填**（原本做成可选，2026-11-11 改）
   *
   * 第一版做成可选，理由是"不破坏既有 8 处测试"。**那个理由掩盖了一个真缺口**：
   * `panel.ts` 调 `accountTab()` 时根本没传这两个字段，于是
   * **胶囊永远不渲染 → 这个功能在生产里是死代码**，而所有测试都是绿的。
   *
   * 做成必填后，每个调用点都必须**明确表态**：
   *   - 有身份 → 传 `'extension' | 'page'`
   *   - 确实没有（例如测试里只想看账号卡）→ 传 `null` 并断言"胶囊不渲染"
   *
   * **"明确表达这里没有" ≠ "忘了传"。** 前者是一个判据，后者是一个缺口。
   */
  /** 当前取流身份；`null` = 还没读出来（胶囊不渲染，**不猜**） */
  streamingIdentity: StreamingIdentity | null;
  /** 点胶囊切换。`next` 是要切到的目标，不是"取反"（让调用方可复用同一回调） */
  toggleStreamingIdentity: (next: StreamingIdentity) => void;

  /**
   * ── 首页推荐流开关**已迁到「显示」Tab**（2026-11-11）──
   *
   * 这两个字段（`feedAccountEnabled` / `toggleFeedAccount`）**已移到
   * `displayTab()` 的 `actions` 里**，不再属于 `AccountActions`。
   *
   * 用户裁决：「**移到显示 tab，但不改 tab 名**」。
   *
   * ## ⚠️ 迁位置 ≠ 迁判据
   *
   * 原有一段类型级防线（不能删，只是搬走了）：
   *
   * > 本字段的**类型里根本没有 `StreamingIdentity`** ——
   * > 谁想在推荐流开关的判据里用取流身份，必须先改这个签名，
   * > 而改签名会让调用点报错 → **不可能静默发生**。
   *
   * 那条防线**现在由 `displayTab()` 的 `actions` 类型承担**：
   * 它同样只有 `hasCredential: boolean`，**没有** `StreamingIdentity`。
   *
   * **迁 Tab 只改渲染位置，没改这条判据。**
   */
}

/**
 * 账号 Tab —— 回答"两个身份分别是谁"，并提供重新登录 / 退出。
 *
 * ## 两个按钮为什么现在**总是**出现（2026-11-10）
 *
 * 旧实现只在"未配置"时给按钮，配置成功后一个按钮都没有 —— 用户无法重新登录或退出。
 *
 * 现在的规则：
 * - **重新登录**：**只要读过 `account/summary`（`!unknown`）就显示** ——
 *   已配置时它是"换一个号"，未配置时它就是登录入口
 * - **退出播放账号**：只在**确实有凭据**（`pb || hasCredential`）时显示 ——
 *   没配置时给一个"退出"按钮会让人莫名其妙
 *
 * ## 退出是两步（`docs/02-ui-spec.md` §7 禁止 `confirm()`）
 *
 * ```
 * 点「退出播放账号」→ 变成「确认退出」+「取消」
 * 点「确认退出」→ 才执行
 * ```
 *
 * 理由（`02` §7 原话）：`alert` / `confirm` 会阻塞 SW，且在扩展页面里表现异常。
 *
 * @param a     账号视图
 * @param now   当前时刻（算到期日）
 * @param pageKind 页面类型（决定主账号占位文案）
 * @param actions 见 `AccountActions`
 */
export function accountTab(
  a: AccountView,
  now: number,
  pageKind: 'play' | 'other',
  actions: AccountActions,
  focus: 'login' | null = null,
): HTMLElement {
  const box = el('div', 'tab-pane');

  /**
   * 播放账号摘要（`null` = 没配置或读不出资料）。
   *
   * ⚠️ 提到函数开头：下面「主账号无需配置」那行小字要用它，
   * 而它排在 A 卡之前。B 卡那段**原样使用同一个别名** —— 不是第二份判据。
   */
  const pb = a.playback;

  /**
   * ## ❌ 这里曾有「尚未登录扩展账号」引导卡（`.acct-intro`，2026-11-27 23:14 删除）
   *
   * 它 2026-11-27 白天做的，内容是一张卡：标题「尚未登录扩展账号」+ 一句
   * "不登录也能…登录后可解锁更高画质" + 两个按钮（扫码 / 改用浏览器账号）。
   *
   * **用户看过真机截图后要求整块删掉**：那张卡把"未登录"当成一件需要被解释的事，
   * 而他的判断是——账号页本来就只有一个动作（扫码），卡片只是把按钮又包了一层。
   *
   * 删掉之后**没有丢功能**：
   *
   * | 原来靠引导卡承担的 | 现在由谁承担 |
   * | --- | --- |
   * | 「扫码登录取流账号」入口 | 动作区的 `loginBtn`（未登录时**实心主操作** `acct-btn accent`） |
   * | 「改用浏览器账号取流」入口 | **有意去掉** —— 它是高级选项，已有一处入口（B 卡下方的切换行，配过号后才出现） |
   * | "不登录也有功能可用"的解释 | 删掉。用户不想在这里读说明 |
   *
   * ⚠️ 随之删除的还有 `showIntro` 判据与 `sidebar.ts` 的 `.acct-intro*` 三条 CSS；
   * `.acct-btn.primary` 因此没有任何使用者，收敛回只剩 `.accent`（ADR 0046 §五）。
   */

  /**
   * ## 「被送过来」时的一句说明（2026-11-27 23:06）
   *
   * 两个开关（画质 Tab 的「使用取流账号播放」/ 显示 Tab 的「首页推荐流」）
   * 在没有前置条件时都会把用户送到这里。用户需要一个**"为什么我到了这页"**的答案。
   *
   * ⚠️ **一句通用文案，不按来源分两条**：两个开关说的是同一件事
   * （"扫码登录后那个开关就能用了"），分两条只会制造两套术语。
   *
   * ⚠️ 它是**动作残留不是状态**：`accountFocus` 在 `showTab()` 里切走即复位，
   * 所以用户自己点进「账号」时看不到它。
   */
  if (focus === 'login') {
    box.appendChild(el('p', 'pane-note', '扫码登录取流账号后即可开启'));
  }

  /**
   * ## 「主账号无需配置」那行小字（结构里的第 2 项，ADR 0046 §五）
   *
   * 原文一字未改，**只是位置从 Tab 底部提到了账号卡之前**：它说明的是"主账号
   * 这件事你不用管"，而下面紧跟的就是主账号那张卡 —— 相邻才读得通。
   *
   * ⚠️ 条件是 `!pb`（与原来完全一致）：有账号资料时这句是废话。
   * `docs/03-open-questions.md` 记过它的作用：消除"我要不要把主账号密码也给出去"的疑虑。
   */
  if (!pb) {
    box.appendChild(el('p', 'pane-note', '主账号无需配置，自动沿用浏览器当前登录状态'));
  }

  // ── A：主账号（只读）──
  const primaryRow = el('div', 'acct-row primary');
  primaryRow.appendChild(el('span', 'acct-avatar', '主'));
  const pMain = el('span', 'acct-main');
  /**
   * ⚠️ 占位文案必须走 `primaryPlaceholder(pageKind, loggedIn)`，**不能自己写一份**。
   *
   * 那条纯函数里钉着两条纪律（`primary-card.ts` 的注释有完整出处）：
   *   - 播放页 + `unknown` → 「读取中…」，**绝不能写"未登录"**（刚进页面的常见路径）
   *   - 非播放页 → 「打开视频页后可见」
   *
   * 面板自己拼一句，就会在"刚进视频页"那 1.5 秒里显示一个错的结论。
   */
  pMain.appendChild(
    el('span', 'acct-name', a.primary.uname ?? primaryPlaceholder(pageKind, a.primary.loggedIn)),
  );
  pMain.appendChild(el('span', 'acct-sub', '收藏 · 点赞 · 评论 · 历史'));
  primaryRow.appendChild(pMain);
  // 等级拿不到就写「只读」—— 不编一个 LV 数字
  primaryRow.appendChild(
    el('span', 'acct-tag', a.primary.level !== null ? `LV${String(a.primary.level)}` : '只读'),
  );
  box.appendChild(primaryRow);

  // ── B：播放账号 ──
  if (pb || a.hasCredential) {
    const playbackRow = el('div', 'acct-row playback');
    /**
     * 头像字用「**取**」不是「播」。
     *
     * 踩过：这里原本是 `'播'`（"播放账号"的缩写），而全线已改叫**取流账号**
     * （术语纠错，`task-1`）。留下 `播` 会让用户在账号卡上看到一个
     * 在别处已经不存在了的叫法 —— 术语漂移的典型形态。
     *
     * ⚠️ A 卡是 `'主'`。两个字都只有 1 字符，`.acct-avatar` 是 24×24 定宽，
     * 换成「取」不会改变任何布局。
     */
    playbackRow.appendChild(el('span', 'acct-avatar accent', '取'));
    const bMain = el('span', 'acct-main');
    /**
     * ## ⚠️ `pb === null && hasCredential` 时**只能有一个结论**（2026-11-12，task-3 修 B-4）
     *
     * 这个组合是真实存在的：`hasCredential` 来自 `proxy/status`（vault 里有没有密文），
     * 而 `pb` 来自 `account/summary`（账号资料读没读出来）。两者**各有各的失败方式**，
     * 于是会出现「密文还在，但资料读不出」。
     *
     * ### 旧实现在这张卡上放了**三句互相矛盾**的话
     *
     * | 位置 | 旧文案 | 读起来 |
     * | --- | --- | --- |
     * | 昵称（`:580`） | 「取流账号已配置」 | 已配置 |
     * | 标签（`:626`） | 「已配置」 | 已配置 |
     * | 副标题（`:608`） | 「读不出账号资料 · 点下方重新登录」 | **没配置** |
     *
     * 同一张卡同时说"配好了"和"读不出来"，用户不知道该信哪句 ——
     * 这正是「界面自相矛盾」类缺陷（与 `pb`/`hasCredential` 那轮同类）。
     *
     * ### 现在的规则：卡上**统一说"已配置，但资料暂时读不出"**
     *
     * 事实是：密文在（功能可用），只是这次没读到昵称/到期日。
     * 所以三处都按「已配置」这一侧说话，**不出现"未配置"的暗示**；
     * 唯一的例外是把"为什么没有昵称"讲清楚（那才是用户会疑惑的点）。
     *
     * ⚠️ **不改判据结构**（裁决文件「定稿 B」）：`if (pb || hasCredential)`
     * 这个入口条件一行不动，`AccountView` 的形状也不动。
     * 本轮只要求"文案不自相矛盾"，不是重做数据模型。
     */
    bMain.appendChild(
      el(
        'span',
        'acct-name',
        pb?.uname ??
          /**
           * ⚠️ 只有 `hasCredential` 为真才会走到这里（外层 `if (pb || a.hasCredential)`）。
           * 此时**不能**写「取流账号已配置」当昵称 —— 那是个**占位符冒充昵称**，
           * 而下方标签已经说了「已配置」。昵称位说"资料没读出来"才是准确的信息。
           */
          '取流账号（昵称暂未读出）',
      ),
    );
    const exp = pb ? describeExpiry(pb.expireAt, now) : '';
    /**
     * ## ⚠️ 副标题**保持原样**，不要在这里缩短（2026-11-11 回退）
     *
     * 曾经试过把 `仅取流 · 6 个月后到期`（13 字）缩成 `仅取流 · 6 个月`（9 字），
     * 想靠少三个字解决截断。**已回退。**
     *
     * ### 为什么回退
     *
     * 真机实测证明**光把胶囊挪出卡片就够了**：`.acct-main` 从 **154.3 → 229**，
     * 229 放得下 13 字的副标题。
     *
     * 更重要的理由是方法论：**一次只改一个变量**。
     * 若同时挪胶囊 + 缩文案，复测"变好了"就**无法归因**是哪个改动的功劳；
     * 万一还是截断，也不知道该再动哪个。
     *
     * ### 如果将来真需要缩短
     *
     * 判据是**真机复测显示 229 仍不够**，而不是"看起来挤"。
     * 那时优先缩短文案，**但不要改 `describeExpiry()`** ——
     * 它是 `popup-state.ts` 的共用纯函数，输出 `N 个月后到期` 在别的语境下是完整句子；
     * 而且它承载单位换算的正确性（曾因子单位算错显示过"698197 个月后到期"）。
     */
    bMain.appendChild(
      el(
        'span',
        'acct-sub',
        pb
          ? exp
            ? `仅取流 · ${exp}`
            : '仅取流 · 无到期日'
          : /**
             * `pb === null` 但密文在（见上面 `acct-name` 的注释）。
             *
             * ⚠️ 旧文案「读不出账号资料 · 点下方重新登录」与同卡的
             * 「已配置」并列 → 自相矛盾（B-4）。而且"重新登录"这个建议
             * 也不成立：密文在、功能可用，用户没有必须重扫的理由。
             *
             * 现在说的是**事实**：账号已配置，只是这次没读到资料；
             * 并给出一个**用户真能做的**动作（重开面板会重取一次，
             * 与 `loadOnce` 的超时重试同一路径）。
             */
            '已配置 · 账号资料暂时读不出，收起重开面板可重试',
      ),
    );
    /**
     * 凭据健康状态（2026-11-10，原 options 有、迁移时漏了）。
     *
     * ⚠️ **只显示相对时间**，不加"可能已过期"这类猜测 ——
     * `02-ui-spec.md` §2.4：「过期是内部卫生，不该变成 UI 上的疑虑」。
     *
     * | 情况 | 渲染 |
     * | --- | --- |
     * | `health` 为 `null`（读不到） | **整行不渲染** |
     * | `healthy: true` | 「刚刚校验」/「N 分钟前校验」 |
     * | `healthy: false` | 「凭据异常：<reason>」—— 这个**必须**说，因为它影响可用性 |
     *
     * ## ⚠️ 判据写 `=== false`，但**它其实是第二道闸，不是唯一一道**（2026-11-21 QA 实测）
     *
     * `describeHealth()` 内部对 `healthy` 用的也是 `=== false`（`popup-state.ts:759`），
     * 理由在它的注释里记过一整段真机事故：`!healthy` 会把 `undefined` 当成异常，
     * 造成**没有原因的假警报**。
     *
     * 这里给 `.acct-health.bad` 上色是同一个判断的**视觉侧**，所以判据也必须
     * 同样是 `=== false` —— 不能用 `!pb.healthy`，否则"字段缺失"会被染成红色。
     * 那比"不上色"更糟：红色在 D2 里专指**凭据失效**这件事实。
     *
     * ### ⚠️ 但这一行**改坏了测试也抓不到** —— 别把它的安全性记在新测试头上
     *
     * QA 实测：把本行改成 `!pb?.healthy`，`panel-tabs.test.ts` **72 passed 全绿**。
     * 原因是**上游已经挡掉了**：`describeHealth()` 对 `healthy !== true` 且非
     * `false` 的形状直接返回空串（见 `popup-state.ts:768`），于是下面的
     * `if (healthText)` 根本不进来 —— 这一行永远只在 `healthy` 明确为
     * `true` / `false` 时才被求值，两种写法结果相同。**理论上它是等价变异。**
     *
     * 那它为什么还写 `=== false`？**为了不依赖上游**。哪天有人给
     * `describeHealth()` 加一个"未知也要说一句"的分支，这行就会立刻变成
     * "把未知染成红"——那时它自己得是对的。保留严格判据是**冗余安全**，不是没意义。
     *
     * ⇒ 真正的守卫在上游：`tests/unit/core/describe-health.test.ts` 有一条
     * 「healthy 缺失时不该有任何健康行（连灰的都不该有）」，变异
     * `popup-state.ts:759` 的 `=== false` → `!` 时它会红。**改这一行不会有测试红**，
     * 改上游才有 —— 想知道"这条防线在哪"的时候别看这里。
     */
    const healthText = describeHealth(pb, now);
    if (healthText) {
      const bad = pb?.healthy === false;
      bMain.appendChild(
        el('span', bad ? 'acct-sub acct-health bad' : 'acct-sub acct-health', healthText),
      );
    }
    playbackRow.appendChild(bMain);
    playbackRow.appendChild(el('span', 'acct-tag accent', pb ? VIP_TAG[pb.vipLabel] : '已配置'));

    /**
     * 胶囊的**独立行容器**（2026-11-11，S4 新增）。
     *
     * 它不在 `playbackRow` 里 —— 见下面"为什么挪出来"的实测数据。
     * 单独建一个容器而不是直接 append 到 `box`，是为了让 CSS 能把它
     * 与卡片**视觉绑定**（缩进对齐），同时又不参与卡片内部的 flex 竞争。
     */
    const pillRow = el('div', 'acct-pill-row');

    /**
     * ── 取流身份胶囊（2026-11-11，步骤 4）──
     *
     * ## 为什么放在 B 卡上而不是 A 卡
     *
     * A 卡是**浏览器登录态**（`tabs.ts` 文件头那段：A 只读、灰、列出四项社交行为）。
     * 让它变成可点击的，会让用户怀疑扩展在管主账号 —— 与 [ADR 0004] 的
     * 设计意图（消除"我的号会不会被切走"的恐惧）直接冲突。
     *
     * 胶囊挂在 B 卡，语义是"**扩展这一侧提供哪种取流**"：
     *   - 「取流：扩展账号」→ 用 vault 里那个号
     *   - 「取流：浏览器账号」→ 扩展不介入，页面自己取流
     *
     * 两个状态都是**正常配置**，没有一个是"停用"。
     *
     * ## ⚠️ `identity === null` 时**仍然渲染**（2026-11-11 修正）
     *
     * ⚠️ 2026-11-16 补一句前提：**下面这条"不许消失"只在入口该出现的状态下成立**。
     * 入口该不该出现由外层条件决定（开关开着 + 有账号）—— 开关关着时整块不渲染，
     * 那是**有意的信息减法**，不是"控件消失是隐形 bug"那个坑：
     * 此时"用哪个号取流"本来就不生效，显示它只会与开关读起来重复。
     *
     * ### 上一版是错的
     *
     * 上一版写的是 `if (streamingIdentity !== null) { … }` —— **`null` 时整块消失**。
     * 当时的理由是"渲染任何默认值都是编数据"。**那个理由只对了一半**：
     *
     * | 规则 | 正确理解 |
     * | --- | --- |
     * | 「不渲染任何默认值」 | 是**内容**规则 —— 不许假装用户选了 `extension` 或 `page` |
     * | 但它**不是**删掉入口的许可 | **控件消失不是安全默认值，而是隐形 bug** |
     *
     * `null` 有两种成因，上一版**把它们都吞成了"不存在"**：
     *   - 消息还没回来（读得晚）
     *   - 消息**永远失败**（background 没应答 / 实例不对）
     *
     * 第二种下用户**永远看不到这个控件的任何痕迹** —— 而它是"切换取流身份"的
     * **唯一入口**。用户看不见 = 功能没做。
     *
     * ### 现在的规则
     *
     * | 值 | 图标按钮 | 可点 |
     * | --- | --- | --- |
     * | `'extension'` | 双向箭头，aria 说明「当前用扩展账号」 | ✅ |
     * | `'page'` | 双向箭头，aria 说明「当前用浏览器账号」 | ✅ |
     * | **`null`** | 灰色双向箭头，aria 说明「还没读到」 | ❌（点了也不知道切成什么） |
     *
     * 未知态**不可点**：在没有读到当前值时，"切到另一个"这个动作的目标是不确定的
     * —— 若当前其实已经是 `page`，用户点一下反而切到了 `extension`。
     * **宁可少一个动作，不可让动作的结果违反预期。**
     */
    if (a.proxyEnabled === true && a.hasCredential) {
      const identity = actions.streamingIdentity;
      const known = identity !== null;
      const button = el('button', `acct-identity-btn${known ? '' : ' unknown'}`);

      /**
       * ## 2026-11-27 23:10：**从"孤零零的 ⇄ 图标"改成有名字的动作行**
       *
       * 用户给了一张登录后的账号页截图：卡片下方一个蓝色的 ⇄ 离卡片很远、
       * 没有任何文字，读不出那是"切换账号"。
       *
       * 现在可见文字是 **「切换取流账号」**（6 字 ≈ 66px + 图标 12 + gap 4 = 82px，
       * 右对齐在 272 内绰绰有余），整行是一个 `.acct-identity-btn`（命中区 ≥24px）。
       *
       * ### 为什么原来只有图标（那段理由仍然成立，只是被推翻了）
       *
       * 2026-11-16 用户说「取流：扩展账号这几个字可以删了」，于是把语义全塞进
       * `title` / `aria-label`。**那次删的是错的字**（与 B 卡「仅取流」重复的
       * 身份陈述），但删完之后连"这是什么动作"也没了。
       *
       * 所以现在的口径是：**可见文字只说动作**（「切换取流账号」），
       * **完整语义仍在 `title` / `aria-label`**（当前用谁、点了变成谁）——
       * 读屏与悬停拿到的信息一个字没少。
       */
      button.type = 'button';
      button.appendChild(iconSwap(12));
      button.appendChild(el('span', 'acct-identity-text', '切换取流账号'));

      if (known) {
        /**
         * 可点：`toggleStreamingIdentity` 现在是**必填**（见 `AccountActions` 的注释），
         * 所以这里不再需要"有没有回调"的分支 —— 那就跳过了一个"渲染了点不动的按钮"的坑。
         */
        const current = describeStreamingIdentity(identity).label;
        const next = identity === 'extension' ? '浏览器账号' : '扩展账号';
        const label = `${current} · 点击改为${next}取流`;
        button.title = label;
        button.setAttribute('aria-label', label);

        const toggle = actions.toggleStreamingIdentity;
        const fire = (ev: Event): void => {
          ev.stopPropagation();
          ev.preventDefault();
          // 传**目标值**而不是"取反"：调用方不需要自己算 next，也就不可能算错
          toggle(identity === 'extension' ? 'page' : 'extension');
        };
        /**
         * ⚠️ 不用再挂 `keydown`：`<button>` 原生把 Enter / Space 转成 click。
         * 原来那个 span + `role="button"` 才必须手写键盘处理。
         */
        button.addEventListener('click', fire);
      } else {
        /**
         * 未知态：**留痕但不给动作**。
         *
         * `title` 说明"为什么不能点"，而不是让用户点一下没反应（那更糟）。
         */
        /**
         * ⚠️ 后半句统一走 `RECOVERY_HINT`（2026-11-20 UI 审计）。原来是
         * 「收起重开面板会重新读取」—— 与另外三处的说法不一致，而它们说的是同一件事。
         * 它在这条上是 `title`（悬停才可见），所以改措辞不影响任何布局。
         */
        const note = `还没读到取流身份设置。${RECOVERY_HINT}。`;
        button.title = note;
        button.setAttribute('aria-label', note);
        button.disabled = true;
      }

      /**
       * ## ⚠️ 胶囊**不再 append 进 `playbackRow`**（2026-11-11，S4）
       *
       * ### 为什么挪出来：实测它把昵称挤断了
       *
       * 真机像素实测（面板真实宽 **311 CSS**）：
       *
       * | 元素 | 宽 | 说明 |
       * | --- | --- | --- |
       * | 卡片内容区 | 295 | 311 − padding 16 |
       * | 头像 + 间距 | 48 | `flex: 0 0 auto` |
       * | VIP 标签 | 25.7 | `flex: 0 0 auto` |
       * | **胶囊** | **67.0** | `flex: 0 0 auto` |
       * | **`.acct-main` 剩余** | **154.3** | ← **不够** |
       *
       * 后果（截图实证）：
       *   - `.acct-name`：`{{取流账号昵称}}`（16 字）→ 屏显 `{{取流账号昵称}}...`（**少 4 字**）
       *   - `.acct-sub`：`仅取流 · 6 个月后到期` → 屏显 `仅取流 · 6 个月...`
       *
       * 胶囊移出后 `.acct-main` 从 **154.3 → 229**（+67 胶囊 +8 间距），
       * 229 足够放 16 字昵称（≈110–120）与 9 字副标题（≈70–80）。
       *
       * ### 为什么语义上也该分开
       *
       * | 元素 | 表达什么 |
       * | --- | --- |
       * | 昵称 / VIP / 健康 | **账号属性**（这个号是什么、多强、还好吗） |
       * | **胶囊** | **当前设置**（现在用谁取流） |
       *
       * 两者不是一类 —— 前者随账号变，后者随用户选择变。
       * 挤在同一行还会让用户以为胶囊是"这个账号的属性之一"。
       *
       * ### ⚠️ 不要动 `.acct-main` 的 `flex: 1 1 auto`
       *
       * 它**本来就该占剩余空间**。问题在胶囊不收缩（`flex: 0 0 auto`），不在 main。
       * 把 main 改成 `flex: 1 1 0` 之类只会让它更窄。
       *
       * ### 2026-11-16：胶囊换成 24px 图标后，这行只剩 24px
       *
       * 上面那 67px 是文字胶囊的宽度。换成图标后降到 24，`.acct-main` 的余量
       * 只会更宽 —— "昵称被挤断"这件事不会再发生。它仍然留在卡片**外面**：
       * 表达的是设置，不是这个账号的属性。
       */
      pillRow.appendChild(button);
    }

    box.appendChild(playbackRow);
    /**
     * 胶囊单独一行，挂在**卡片下方**（不是卡片内部）。
     *
     * 左对齐 —— 与卡片左边缘对齐，读起来是"这张卡的当前设置"。
     */
    if (pillRow.childElementCount > 0) box.appendChild(pillRow);

    /**
     * ## 「有凭据但读不出资料」的解释（2026-11-10，原 options 有、迁移时漏了）
     *
     * 上面卡片副标题只写了「读不出账号资料 · 点下方重新登录」——
     * 那是**现象**，缺**归因**。`02-ui-spec.md` 反复强调
     * 「归因 + 后果 + 动作」三者缺一不可。
     *
     * 措辞来自原 `options/sections/account.tsx`。
     *
     * ⚠️ 与「真的没配置」必须分开：混成一句会让用户以为账号没了，
     * 跑去重新扫码 —— 而他其实**只是这次没读到资料**。
     */
    if (!pb) {
      box.appendChild(
        el(
          'p',
          'pane-note',
          '已配置，但暂时读不出账号资料（可能是网络或风控）。点下方「重新登录」可以重新扫码。',
        ),
      );
    }
  }

  /**
   * ## ❌ 这里曾有「还没有配置取流账号 / 账号信息读取失败，稍后重试」（2026-11-27 删除）
   *
   * 那一整段是 2026-11-10 加的「三种"看起来都像没配置"的状态必须分开说」：
   *
   * | 状态 | 旧文案 |
   * | --- | --- |
   * | 真的没配置（`!pb && !hasCredential && !unknown`） | 「还没有配置取流账号」 |
   * | 有凭据但读不出资料 | 见上面 playback 分支里的专门文案 |
   * | 完全不知道（`unknown`） | 「账号信息读取失败，稍后重试」 |
   *
   * ### 为什么前两行整块删掉
   *
   * 第一行由**引导卡**（本函数开头）承担：它说清了"不登录还有哪些功能、
   * 登录多什么、两个动作在哪" —— 一句"你还没有配置"只剩归因，没有后果与动作。
   *
   * ### 为什么 `unknown` 那半句**必须留着**
   *
   * 读不到 `account/summary` 与"没配置"是两件事（`messages.ts` 记过这条的真实后果：
   * 说"未配置"会引导用户去扫一个可能已经存在的号）。
   * 所以它不并入引导卡 —— 走的是独立的一句（见下面 `if (a.unknown) return box` 之前）。
   *
   * ⚠️ **判据不许在这里重算**：`streamingReady` / `showIntro` 在本函数开头算过一次，
   * 这里再写一遍就是「同一判据两处实现」。
   */
  if (a.unknown) {
    box.appendChild(el('p', 'pane-note', '账号信息读取失败，稍后重试'));
  }

  // ── 操作区：重新登录 / 退出播放账号 ──

  /**
   * ⚠️ 读不到 `account/summary`（`unknown`）时**一个按钮都不给** ——
   * 那时不知道有没有配置，给「重新登录」可能让用户白扫一次，
   * 给「退出」更可能删掉一个其实存在的账号。
   */
  if (a.unknown) {
    return box;
  }

  const actionsRow = el('div', 'acct-actions');

  /**
   * **重新登录 / 扫码登录取流账号**。
   *
   * 已配置时是"换一个号"，未配置时它就是登录入口 —— 两种情况同一个动作。
   * 所以文案按状态变，行为不变。
   *
   * ## ⚠️ 未登录时它是**实心主操作**（2026-11-27 23:14）
   *
   * `acct-btn accent`（实心蓝 + 600 字重）+ 一个 14px 扫码图标。
   *
   * 理由：引导卡删掉之后，**它是这个页面上唯一的下一步**。用户 23:07 的反馈是
   * 上一版那个 `ghost`（无边框 + muted 文字 + 11px）"看起来不像一个真的可点击控件"，
   * 读起来像一段带框的灰字。主操作不该长成那样。
   *
   * ⚠️ **已配置时保持 `ghost`**：那时"重新登录"只是换号，不是主任务；
   * `accent` 留给真正需要用户立即做的那一件事。
   *
   * ⚠️ 图标只挂在**未登录**那一态：已配置态的「重新登录」不是"扫码"语义
   * （它走同一个登录流程，但用户的心智是"换号"），给扫码图标会误导。
   */
  const loginBtn = el(
    'button',
    pb ? 'acct-btn ghost' : 'acct-btn accent',
    pb ? '重新登录' : '扫码登录取流账号',
  );
  loginBtn.type = 'button';
  if (!pb) {
    /**
     * ⚠️ 图标要插在**文字前面**，而 `el()` 的第 3 个参数已经把文字塞进去了 ——
     * 所以这里重排：先 `textContent = ''`，再 append 图标 + 文字。
     *
     * 用 `prepend()` 也行，但显式重排更清楚"文本是唯一真相、图标只是装饰"。
     */
    const label = '扫码登录取流账号';
    loginBtn.textContent = '';
    loginBtn.appendChild(iconScan(14));
    loginBtn.appendChild(el('span', undefined, label));
    /** 读屏靠 aria-label 拿完整意思（图标 aria-hidden，textContent 也能读，但显式更稳） */
    loginBtn.setAttribute('aria-label', label);
  }
  loginBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    ev.preventDefault();
    actions.login();
  });
  actionsRow.appendChild(loginBtn);

  /**
   * **退出播放账号** —— 只在确实有凭据时给。
   *
   * ## 两步确认（`docs/02-ui-spec.md` §7 禁止 `confirm()`）
   *
   * 第一次点击**不执行任何东西**，只把按钮换成「确认退出」+「取消」。
   * 第二次点「确认退出」才真的发 `account/remove`。
   *
   * ⚠️ 这是**有意不做成一步**：退出之后取流会回退到主账号身份，
   * 番剧页会立刻掉回 1080P，用户如果只是误触会很难受。
   */
  if (pb || a.hasCredential) {
    let confirming = false;

    /** 「取消」按钮 —— 只在确认态存在 */
    const cancelBtn = el('button', 'acct-btn ghost', '取消');
    cancelBtn.type = 'button';
    cancelBtn.style.display = 'none';

    const removeBtn = el('button', 'acct-btn ghost', '退出取流账号');
    removeBtn.type = 'button';

    /** 回到非确认态 */
    const reset = (): void => {
      confirming = false;
      removeBtn.textContent = '退出取流账号';
      removeBtn.classList.remove('danger');
      cancelBtn.style.display = 'none';
    };

    cancelBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      ev.preventDefault();
      reset();
    });

    removeBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      ev.preventDefault();

      if (!confirming) {
        // 第一步：只切文案，不发任何请求
        confirming = true;
        removeBtn.textContent = '确认退出';
        removeBtn.classList.add('danger');
        cancelBtn.style.display = '';
        return;
      }

      /**
       * 第二步：真正执行。
       *
       * 先复位文案再发请求 —— 失败时按钮不会卡在「确认退出」上，
       * 用户可以再点一次。
       */
      reset();
      removeBtn.disabled = true;
      cancelBtn.disabled = true;

      void actions.logout().then((r) => {
        removeBtn.disabled = false;
        cancelBtn.disabled = false;

        /**
         * ## 结果交给 `root` 级的提示条，**不再写进 `box`**（2026-11-12，路径②）
         *
         * 旧实现写 `.acct-result`，而它随 `box` 一起被 `replaceChildren` 丢弃 ——
         * 而退出成功**必然**触发一次重画（`logout` 实现会重取并 `setModel`），
         * 所以文案几乎总是被自己触发的那次重画冲掉。
         * 用户看到的就是「点了没反应」，与「有些时候」吻合（竞态）。
         *
         * `notifyResult` 由 `panel.ts` 注入，实现在 `showNotice()` ——
         * 挂在 `root`，**跨 `replaceChildren` 存活**。
         *
         * ⚠️ 文案是裁决文件钉死的那两句，一字不改（权威顺序：
         * 裁决文件 > 任务卡 > 聊天消息）：
         *   - 成功 → 「已退出取流账号，取流回退到浏览器当前账号」
         *   - 失败 → 「退出失败：<detail>」
         *
         * ⚠️ 说法必须是「浏览器当前账号」不是「主账号」——
         * 用户能读懂前者，后者是内部术语（裁决 1 第 2 条）。
         */
        /**
         * ⚠️ 这两句与 `panel.ts` 的 `NOTICE_LOGOUT_OK` 必须**逐字一致**。
         *
         * 为什么不是 import 那个常量：`panel.ts` import 本文件（`accountTab` 等），
         * 反向 import 会形成循环依赖（ESLint 的 import 规则也会红）。
         *
         * 契约靠测试守：`tests/unit/content/panel/logout-notice-contract.test.ts`
         * 断言界面上的文字 === `NOTICE_LOGOUT_OK` —— 两边任何一处漂移都会红。
         */
        actions.notifyResult(
          r.ok ? '已退出取流账号，取流回退到浏览器当前账号' : `退出失败：${r.detail ?? '未知原因'}`,
          r.ok,
        );
        /**
         * 成功后**不用**这里手动刷新：`logout` 的实现（`content-panel.content.ts`）
         * 会重新取数并重画面板。这里只负责把"刚才发生了什么"说清楚。
         *
         * ⚠️ 重取**失败**时的那句「已退出，但界面刷新失败」由实现方负责
         * （它才知道 `loadOnce()` 的结局，见 `content-panel.content.ts`）——
         * 本模块拿不到那个信息，不要在这里编。
         */
      });
    });

    actionsRow.appendChild(removeBtn);
    actionsRow.appendChild(cancelBtn);
  }

  box.appendChild(actionsRow);

  /**
   * ⚠️ 「主账号无需配置，自动沿用浏览器当前登录状态」那行**不在这里**了
   * （2026-11-27 提到账号卡之前，见本函数开头）。它原来挂在动作区下面，
   * 而它说的是"主账号这件事你不用管"—— 离主账号那张卡隔着两个动作按钮，
   * 读起来像一句附注。
   */

  /**
   * ## 首页推荐流开关**已迁到「显示」Tab**（2026-11-11）
   *
   * 用户裁决：「**移到显示 tab，但不改 tab 名**」。
   *
   * 这里原本是：
   * ```
   * box.appendChild(el('div', 'acct-divider'));
   * box.appendChild(switchRow({ label: '首页推荐流使用取流账号', hint: '打开后，首页推荐流（含首屏）…（62 字）', … }));
   * if (!a.hasCredential) box.appendChild(el('p','pane-note','先扫码登录取流账号…'));
   * ```
   *
   * ### 为什么连 `acct-divider` 一起删
   *
   * 它只有一个用途 —— 把推荐流开关与账号卡**隔开**，传达"这是另一件事"。
   * 开关迁走后，**它失去了唯一的功能**。
   *
   * ⚠️ 而且它**从来没有样式**：`sidebar.ts` 里搜不到 `.acct-divider`
   * （2026-11-11 盘点确认，`task-28` PLAN.md §1.4）。也就是说它一直是
   * 一个**零高度、无边框的空 div** —— 那个"用分隔线告诉用户这是两件事"
   * 的设计意图，**从未真正实现过**。
   *
   * 所以删它不是"清理顺手"，而是**删掉一个从未生效的东西**。
   */
  return box;
}

// ─────────────────────────── 关于 Tab ───────────────────────────

/**
 * 「上次检查」的相对说法。**不要显示绝对时间戳**：
 * 用户问的是"刚才查了没有"，不是"哪年哪月哪秒"。
 */
function describeLastCheck(lastCheckAt: number | null, now: number): string {
  if (lastCheckAt === null) return '从未检查';
  const diff = now - lastCheckAt;
  // 时钟回拨时 diff 为负，说"刚刚"就好，别显示"-3 分钟前"那种东西
  if (diff < 60_000) return '刚刚';
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 60) return `${String(minutes)} 分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${String(hours)} 小时前`;
  return `${String(Math.floor(hours / 24))} 天前`;
}

/** 体积文案。真实包约 283 KB，没必要显示精确到字节。 */
function describeSize(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes) || bytes <= 0) return '';
  return bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
    : `${String(Math.round(bytes / 1024))} KB`;
}

/**
 * 自动检查的节奏文案。
 *
 * ## 为什么是"最多查一次"，不是"每 N 天查一次"
 *
 * 触发点不是定时器，而是 **SW 每次启动**（`entrypoints/background.ts` 顶层跑
 * `runStartupUpdateCheck()`），真正发不发由 `core/update/gate.ts` 的 `shouldCheck`
 * 闸门决定（开关 / 从没查过 / 时钟回拨 / 间隔是否已过）。
 *
 * 也就是说一天里 SW 可能启动几十次（装完、重载、空闲被回收后再唤醒……），
 * 但**真正发出请求最多一次**。说"每 N 天查一次"会让人以为后台挂了个定时任务 ——
 * 那正是本项目**没有**做的事（理由见 docs/decisions/0015-lazy-health-check-no-alarms.md：
 * 不申请 `alarms` 权限、不加任何定时任务）。
 *
 * ## 为什么删掉"首次打开时"
 *
 * 那不是"用户首次打开浏览器"。SW 的启动时机由浏览器决定，用户感知不到 ——
 * 写在开关下面只会让人以为"我今天没开过浏览器所以没查"，而实际可能刚查过。
 *
 * ## 为什么 1 天要单独成句
 *
 * 默认值是 1（`DEFAULT_UPDATE_STATE.intervalDays`），
 * 「每 1 天最多查一次」中文不通顺，应读作「每天最多查一次」。
 *
 * ## 为什么**不再**写「关掉后仍可手动检查」
 *
 * 2026-11-17 用户决定删掉这句。两个理由：
 *
 * 1. **标签已经说了**。开关叫「**自动**检查更新」，"自动"两个字本身就是
 *    "关掉只停自动、手动仍在"的载体 —— 在 hint 里再解释一遍是同一件事说两次。
 * 2. **hint 会折行**。面板内容区只有 272px（改版后），加上这半句就变成两行，
 *    把一个设置项的说明撑成一个段落，是净增噪音。
 *
 * ⚠️ 因此**「自动」两字不许从标签里删**：它现在独自承担这条区分，
 * 删了它 = 用户再次以为关掉后手动也失效。这条约束写在
 * `docs/02-ui-spec.md` §5.3 的反模式表里，改标签前先看那里。
 */
function autoCheckHint(intervalDays: number): string {
  return intervalDays === 1 ? '每天最多查一次' : `每 ${String(intervalDays)} 天最多查一次`;
}

/**
 * 元信息卡里的一行：label 左（muted）/ value 右（正文色）。
 *
 * 复用 `.diag-row` 的既有对齐模式（`justify-content: space-between` +
 * `align-items: baseline`），**不新造一套 label/value 排版** ——
 * 诊断浮层里那十几行就是这么写的，视觉上必须一致。
 *
 * 为什么必须这么排：原来是一整行
 * `当前 v1.1.0 · 最新 v1.2.0（283 KB）`，在 272px 的内容区里**必然折行**，
 * 折出来的第二行还以「最新」开头，看起来像一个独立的段。拆成两行对齐后，
 * 版本号又短又靠右，永远不会折。
 *
 * @param label 左侧标签（muted）
 * @param value 右侧数值
 * @param testid 给测试定位用（`update-current` / `update-latest` / `update-last-check`）
 * @param soft `true` = value 也用 muted。只给"上次检查"这种非主角的行用
 */
function metaRow(label: string, value: string, testid: string, soft = false): HTMLElement {
  const row = el('div', 'diag-row');
  row.appendChild(el('span', 'diag-label', label));
  const v = el('span', soft ? 'diag-value soft' : 'diag-value', value);
  v.setAttribute('data-testid', testid);
  row.appendChild(v);
  return row;
}

/**
 * 关于 Tab：版本 / 更新 / 仓库入口。
 *
 * ## 为什么「检查更新」与「立即更新」是两个东西
 *
 * 前者只问一句"有没有新的"，后者才动文件。用户可能只想确认一下，
 * 也可能只想点「去 Releases 自己下」——三条路径**互不替代**。
 * 所以这里不给"去更新"这种含糊按钮。
 *
 * ## 版式（2026-11-17 排版改造，2026-12-09 Releases 顺序微调，见 `docs/02-ui-spec.md` §5.3）
 *
 * ```text
 * [元信息卡]  更新 ─────────── [有新版本]
 *             当前        v1.1.0
 *             最新        v1.2.0 · 283 KB
 *             上次检查    3 分钟前
 * [失败提示]（若有，在卡外 —— 它是一段长句，塞进卡里会把卡撑变形）
 * [立即更新] [检查更新]        ← 并排，主左次右
 * GitHub Releases ↗           ← 文字链接，不是按钮
 * 自动检查更新        [开关]
 * ────────────                ← 唯一一条分隔线
 * 贡献者
 * ```
 *
 * ## 读不到状态时不落默认值
 *
 * `view === null` 表示面板与后台没对上（SW 未醒 / 消息失败）。
 * 此时**不显示"已是最新"**——那是谎报。只说明读不到，并让用户重开面板。
 * 同理**不放状态徽标**：既不能说"已是最新"，也不能瞎标"有新版本"。
 *
 * ## `phase` 只决定"提不提示"，不决定"有没有更新"
 *
 * `'dismissed'` = 用户已经打开过这个 Tab，这一版不再打扰。
 * 它**不是**"没有新版"：版本行照常显示「最新 vY」，「立即更新」照常可点。
 * 官方规格见 `docs/02-ui-spec.md` §5.3「通知通道」那一节。
 */
export function aboutTab(
  view: UpdateStatusView | null,
  actions: {
    check: () => void;
    openUpdate: () => void;
    openReleases: () => void;
    toggleAuto: (next: boolean) => void;
    /** 正在检查（按钮置灰 + 文案改成"检查中…"） */
    busy: boolean;
  },
): HTMLElement {
  /**
   * 组间距由 `.tab-pane` 的 12px 统一给出（2026-11-16 裁决 E）。
   * 以前这里挂 `.about-pane` 把 6px 局部放大到 12px —— 那个补丁已删：
   * "组内外同间距"是所有 Tab 的问题，不是关于页独有的。
   */
  const box = el('div', 'tab-pane');

  if (!view) {
    box.appendChild(el('p', 'diag-section', '更新'));
    box.appendChild(el('p', 'pane-note', `读不到更新状态 —— ${RECOVERY_HINT}（后台可能还没醒来）`));
    return box;
  }

  const latest = view.latestVersion;
  const size = describeSize(view.latestSizeBytes);
  /**
   * 有没有"比当前新"的正式版。**与提示是否显示无关**（dismiss 后它仍然为 true）。
   *
   * ⚠️ 判据必须走 `isNewerThan`（逐段数字比较），**不是** `latest !== currentVersion`。
   * 后者是字符串不等：本地装了 1.2.0、线上最新还是 1.1.0 时它返回 true ⇒
   * 卡头挂上「有新版本」，而下面的按钮用 `phase` 算出来是 `idle` 所以是禁用的 ——
   * 同一个面板自相矛盾（2026-11-17 真机冒烟抓到的 bug）。
   */
  const hasNewer = isNewerThan(latest, view.currentVersion);

  // ── ① 元信息卡 ──────────────────────────────────────────────
  const card = el('div', 'about-meta');

  const head = el('div', 'about-meta-head');
  // 复用 `.diag-section` 的排版（muted / caption / 600），只把多余的外边距归零
  head.appendChild(el('span', 'diag-section about-meta-title', '更新'));
  /**
   * 状态徽标：**只在有新版本时**出现。
   *
   * - 无新版时不放 —— 版本行已经写着「已是最新」，再挂个徽标是重复；
   * - 读不到状态时不放 —— 看不见的东西不许下结论（见上面文件注释）。
   *
   * 它是**信息**，不是提示：dismiss 过之后红点会消失，但"有新版"这个事实不变，
   * 卡里照常标出来（用户已经在这一页上了，不存在"打扰"）。
   */
  if (hasNewer) {
    const badge = pill('有新版本', 'good');
    badge.setAttribute('data-testid', 'update-badge');
    head.appendChild(badge);
  }
  card.appendChild(head);

  card.appendChild(metaRow('当前', `v${view.currentVersion}`, 'update-current'));
  /**
   * 「最新」那一行的值 —— **三分支，不是两分支**（2026-11-17 第三轮）。
   *
   * | 情形 | 显示 | 为什么 |
   * | --- | --- | --- |
   * | `latest === null`（从没查过） | `还没检查过` | 说「已是最新」是**谎报**：根本没比过 |
   * | 线上确实更新 | `v1.2.0 · 283 KB` | 正常 |
   * | 比过了、不新 | `已是最新` | 正常 |
   *
   * 漏掉第一列就是这一轮修的 bug：它掉进"无新版"分支，而下面「上次检查」那行
   * 明明写着「从未检查」—— 同一张卡里两行自相矛盾。
   * 规格见 `docs/02-ui-spec.md` §5.3 的四态表。
   */
  card.appendChild(
    metaRow(
      '最新',
      latest === null
        ? '还没检查过'
        : hasNewer
          ? `v${latest}${size ? ` · ${size}` : ''}`
          : '已是最新',
      'update-latest',
    ),
  );
  // 这一行的数值也用 muted：它是个附属信息，不该和版本号抢注意力
  card.appendChild(
    metaRow('上次检查', describeLastCheck(view.lastCheckAt, Date.now()), 'update-last-check', true),
  );
  box.appendChild(card);

  /**
   * ── ② 「上次更新没生效」────────────────────────────────────
   *
   * 这条不能省。用户为更新点过一次目录授权；如果写进去的文件没被加载
   * （多半选错了目录），不说清楚的话他会看到"更新完成"而版本没变，然后完全无从下手。
   *
   * ⚠️ 放在**卡外**：它是一整句长文案，塞进 label/value 卡里会把卡撑变形。
   * 类名用 `.pane-note.warn`（琥珀色），不是 `.warning` —— 后者不存在。
   */
  if (view.lastFailedVersion) {
    const failed = el(
      'p',
      'pane-note warn',
      `上次更新到 v${view.lastFailedVersion} 没有生效 —— 可能选错目录了。重新选一次目录，或在扩展详情页点「重新加载」。`,
    );
    failed.setAttribute('data-testid', 'update-failed');
    box.appendChild(failed);
  }

  // ── ③ 主次两个按钮并排（主左次右）──────────────────────────
  const actionRow = el('div', 'acct-actions');

  /**
   * 「立即更新」= 主操作（实心 accent）。
   *
   * ⚠️ **`dismissed` 必须也视为可执行**（2026-11-17）。
   * 它只表示"这一版不再提示"，**不代表没有更新** —— `latestVersion` 仍然比当前新。
   * 只认 `'available'` 的话，用户点进「关于」Tab（自动 dismiss）之后
   * 按钮会被永久禁用，**从此无法更新** —— 比"红点消不掉"严重得多的功能倒退。
   */
  const updateBtn = el('button', 'acct-btn accent', '立即更新');
  updateBtn.type = 'button';
  updateBtn.disabled = view.phase !== 'available' && view.phase !== 'dismissed';
  updateBtn.setAttribute('data-testid', 'update-now');
  updateBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    ev.preventDefault();
    actions.openUpdate();
  });
  actionRow.appendChild(updateBtn);

  const checkBtn = el('button', 'acct-btn ghost', actions.busy ? '检查中…' : '检查更新');
  checkBtn.type = 'button';
  checkBtn.disabled = actions.busy;
  checkBtn.setAttribute('data-testid', 'update-check');
  checkBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    ev.preventDefault();
    actions.check();
  });
  actionRow.appendChild(checkBtn);

  box.appendChild(actionRow);

  /**
   * ── ④ GitHub Releases 文字链接（紧跟更新动作，不跟自动开关）──
   *
   * 2026-12-09 排版微调：原先它渲染在「自动检查更新」开关**之后**、分隔线之前，
   * 读起来像那个开关的附属说明，用户觉得位置怪。它是**另一个取更新包的入口**
   * （手动去下载页），语义属于上面那一组动作，不属于自动检查设置。
   * 所以只把它移到按钮组之后、开关之前 —— 不新增按钮 / 依赖 / 样式，
   * `window.open(UPDATE_RELEASES_PAGE)` 的跳转行为由 `panel.ts` 的回调原样提供，
   * 仍是 `.btn-link` 文字链接，不抢「立即更新」的视觉重量。
   *
   * 仍然是 `<button>` 而不是 `<a>`：面板在 shadow root 里，`<a target=_blank>`
   * 会在页面上留下一个可被 B站 样式污染的链接元素；button 能聚焦、能键盘触发。
   */
  const releases = el('button', 'btn-link', 'GitHub Releases ↗');
  releases.type = 'button';
  releases.setAttribute('data-testid', 'update-releases');
  releases.addEventListener('click', (ev) => {
    ev.stopPropagation();
    ev.preventDefault();
    actions.openReleases();
  });
  box.appendChild(releases);

  /**
   * ── ⑤ 自动检查开关 ────────────────────────────────────────
   *
   * 放在按钮组**之后**：原来是"检查更新 → 开关 → 立即更新"的三明治，
   * 主操作被一个设置项夹在中间，视线要跨过它才能找到「立即更新」。
   *
   * ⚠️ 文案**不能**写成"启用更新检查"——那会让用户以为关掉后手动也失效。
   * 它只停"自动发起"，见方案 §6.3。
   */
  box.appendChild(
    switchRow({
      label: '自动检查更新',
      hint: autoCheckHint(view.intervalDays),
      checked: view.autoCheckEnabled,
      onToggle: actions.toggleAuto,
    }),
  );

  // ── ⑥ 分隔线（唯一一条，功能与署名之间）───────────────────
  box.appendChild(el('div', 'about-divider'));

  /**
   * ── ⑦ 贡献者（署名区）─────────────────────────────────────
   *
   * ⚠️ 头像走 `avatars.githubusercontent.com`。B站页面的 CSP 有可能拦掉第三方图片，
   * 所以 `img` 出错时**只隐藏图片保留名字** —— 名字才是必须显示的，头像是修饰。
   */
  if (CONTRIBUTORS.length > 0) {
    const credit = el('div', 'about-credit');
    credit.appendChild(el('p', 'diag-section', '贡献者'));
    const list = el('div', 'contributors');
    for (const person of CONTRIBUTORS) {
      const item = el('button', 'contributor');
      item.type = 'button';
      item.title = `${person.login} · ${String(person.contributions)} commits`;

      const avatar = document.createElement('img');
      avatar.className = 'contributor-avatar';
      avatar.alt = '';
      avatar.loading = 'lazy';
      avatar.src = person.avatarUrl;
      avatar.addEventListener('error', () => {
        avatar.hidden = true;
      });
      item.appendChild(avatar);
      item.appendChild(el('span', 'contributor-name', person.login));

      item.addEventListener('click', (ev) => {
        ev.stopPropagation();
        ev.preventDefault();
        window.open(person.htmlUrl, '_blank', 'noopener,noreferrer');
      });
      list.appendChild(item);
    }
    credit.appendChild(list);
    box.appendChild(credit);
  }

  return box;
}

// ─────────────────────────── 美化 Tab ───────────────────────────

/**
 * 「美化」Tab（2026-12-22，ADR 0052；v2 删材质）—— 首页美化的 5 个控件 + 恢复默认。
 *
 * ## 顺序与「不加分组标题」
 *
 * 与其它 5 个一级 Tab 一致：**不加分组标题**（`tab-pane` 直接是控件行）。
 * 顺序固定为：总开关 → 卡片圆角 → 背景透明度 → 悬浮效果 → 动效 → 恢复默认。
 * v2 起材质只留 glass（无分段控件；旧 `cardMaterial` 存储字段忽略）。
 *
 * ## 总开关关着时：4 个子控件 `disabled` + `dim`，**值保留**
 *
 * 关掉总开关不等于丢掉参数 —— 每个子控件仍渲染当前值，只是点不动；
 * 总开关本身永远可点（否则关掉之后就再也开不回来）。
 *
 * ## 「恢复默认」只重置 4 个参数，**不改总开关**
 *
 * 与上面的纪律同源：`actions.reset()` 由编排层实现，那里只重置
 * `homeBeautifySettings`，`enabled` 一个字不动。
 *
 * ## 这里不取数、不写存储
 *
 * 与其它 Tab 同一职责边界：只把 `view` 画成 DOM、把用户动作回调给编排层
 * （乐观更新 / 回滚 / 写存储都在 `panel.ts` 与入口）。
 */
export function beautifyTab(
  view: { enabled: boolean; settings: HomeBeautifySettings },
  actions: {
    toggleEnabled: (next: boolean) => void;
    setSetting: (patch: Partial<HomeBeautifySettings>) => void;
    reset: () => void;
  },
): HTMLElement {
  /**
   * B-lite T03 试点（ADR 0056 §6.2）：**渲染改走 Preact**（`BeautifyTab`），
   * 但对外签名 / 返回的 `div.tab-pane` / 内部 DOM 契约与旧实现逐字一致。
   *
   * - 挂载点是这里的 `tab-pane` 容器（`mountPreactTab` = `render(vnode, container)`）；
   * - `panel.ts` 的「美化」分支**不**调本函数（它用跨 render 复用的持久容器 + `mountPreactTab`，
   *   切 Tab 时 `unmountPreactTab` 卸载，避免每次 render 新建一棵 Preact 树造成泄漏）；
   *   本函数保留给既有单测与「一次性渲染」场景（调用方可自行 `unmountPreactTab(box)` 验证卸载）。
   */
  const box = el('div', 'tab-pane');
  mountPreactTab(
    box,
    h(BeautifyTab, {
      enabled: view.enabled,
      settings: view.settings,
      onToggleEnabled: actions.toggleEnabled,
      onPatch: actions.setSetting,
      onReset: actions.reset,
    }),
  );
  return box;
}
