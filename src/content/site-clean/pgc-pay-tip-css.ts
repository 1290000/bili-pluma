/**
 * 番剧 / 国创页的「本片是大会员专享内容」左下角提示条 —— **藏掉它**（2026-11-28）。
 *
 * ## 这不是"顺手多清一点"，是一次**明确的作用面扩大**
 *
 * ADR 0045 §五 曾把"番剧页装净化观察器"列为**不做**。本次授权来自用户
 * 2026-11-28 的原话「根治遮挡」：那张卡一直盖在画面上，影响看片。
 * 所以边界被**严格限定**成一条 CSS（见下），不是把整套净化搬到番剧页。
 * 决策记录：[ADR 0047](../../../docs/decisions/0047-pgc-pay-tip-overlay-hidden.md)
 *
 * ## 实测（2026-11-28，`ep341218`，bsk 在真实番剧页抓的 DOM）
 *
 * ```
 * div.bpx-player-toast-item               ← 全页只有 1 个，display:inline-flex、visible
 *  └ span.bpx-player-toast-text
 *     └ div
 *        └ div.PromptBar_container__dxyIw.PromptBar_containerFlexRow__ad_C0
 *           └ div.PromptBar_remindInfoWrap__b_L5U
 *              └ div.PromptBar_title__46RWS      ←「本片是大会员专享内容」
 * ```
 *
 * 该节点的 `textContent` 是
 * `本片是大会员专享内容试看中 · 成为大会员 免费看本片成为大会员低至0.4元/天`
 * —— **「成为大会员」按钮和「低至0.4元/天」都在同一个 toast-item 里**，
 * 所以藏外层就整块消失，不需要逐个子节点处理。
 *
 * ## 为什么用 `[class*="PromptBar_container"]` 前缀通配
 *
 * `PromptBar_container__dxyIw` 里的 `__dxyIw` 是 CSS Modules 生成的 hash，
 * **B站 每次发版都可能变**。写死全名等于下次发版就静默失效。
 * 前缀 `PromptBar_container` 是组件名，稳定得多。
 *
 * ## ⚠️ 为什么**不许**写成裸 `.bpx-player-toast-item { display: none }`
 *
 * `.bpx-player-toast-item` 是**通用** toast 容器：B站 也用它弹
 * 「已切换清晰度」「网络不佳」等正常提示。裸选择器会把那些一起藏掉 ——
 * 用户会以为播放器坏了。所以必须用 `:has()` 把作用面收窄到
 * **"里面装着付费提示条的那一个 toast"**。
 *
 * ## 失效模式（写在这里，因为它是**静默**的）
 *
 * 若 B站 改掉 `PromptBar_` 前缀，这条规则**不报错、不告警，只是不再生效** ——
 * 用户会看到卡片又回来了。复测方法：在番剧页控制台跑
 * `document.querySelectorAll('.bpx-player-toast-item:has([class*="PromptBar_container"])').length`，
 * 期望 `1`（见 ADR 0047 §失效模式）。
 */

/**
 * 唯一的一条规则。
 *
 * ⚠️ 改这里之前先读文件头的"为什么不许裸选择器"——那是本条唯一的护栏。
 */
export const PGC_PAY_TIP_CSS =
  '.bpx-player-toast-item:has([class*="PromptBar_container"]) { display: none !important; }\n';

/** `<style>` 的稳定 id（重复注入靠它幂等） */
export const PGC_PAY_TIP_STYLE_ID = 'pluma-pgc-pay-tip';

/**
 * 插一次样式；已存在则跳过（幂等）。
 *
 * 与 `ads.ts` 的 `ensureAdStyle()` 同一手法：拿 id 判存在，不重复 append。
 * `document_start` 时 `<head>` 可能还没出来，退到 `documentElement`。
 */
export function ensurePgcPayTipStyle(doc: Document = document): void {
  if (doc.getElementById(PGC_PAY_TIP_STYLE_ID)) return;
  const style = doc.createElement('style');
  style.id = PGC_PAY_TIP_STYLE_ID;
  style.textContent = PGC_PAY_TIP_CSS;
  (doc.head ?? doc.documentElement)?.appendChild(style);
}

/**
 * 摘掉样式（用户把「删除广告」总开关关掉时用）。
 *
 * 用户关掉开关 = 改变主意，页面必须**立刻恢复原样**，不能等刷新。
 * 这条通路与既有净化开关的行为一致（`content-home.content.ts` 的
 * `storage.onChanged` 监听）。
 */
export function removePgcPayTipStyle(doc: Document = document): void {
  doc.getElementById(PGC_PAY_TIP_STYLE_ID)?.remove();
}

/**
 * 本文件服务的页面类型（与 `content-home.content.ts` 的 `PageKind` 同源）。
 *
 * 单独放在这里而不是从入口 import：入口是 WXT content script，
 * **import 即有副作用**（会执行 `defineContentScript()`），不能被单测拉进来。
 * 所以判据类型与"注入闸门"一起放在本模块，入口只负责调它。
 */
export type PayTipPageKind = 'home' | 'video' | 'pgc' | 'other';

/**
 * **注入闸门**：只有番剧 / 国创页（`kind === 'pgc'`）才碰这条样式。
 *
 * ## 为什么要把它抽成函数（而不是在入口里写 `if`）
 *
 * 这是本轮唯一的"作用面"判据。写死在入口里就**只能靠读代码**确认
 * "视频页 / 首页 / 活动页真的不会被注入" —— 而那种断言是最容易随着改动失真的。
 * 抽出来后可以逐页类型断言：非 pgc 一律 **0 个 `<style>`**。
 *
 * @param kind     当前页类型（`detectPage()` 的结果）
 * @param enabled  用户的「删除广告」总开关
 * @param doc      目标文档（测试注入用）
 */
export function syncPgcPayTipFor(
  kind: PayTipPageKind,
  enabled: boolean,
  doc: Document = document,
): void {
  // 不是番剧页 → 一个字节都不动（这是硬边界，见 ADR 0047）
  if (kind !== 'pgc') return;
  if (enabled) ensurePgcPayTipStyle(doc);
  else removePgcPayTipStyle(doc);
}
