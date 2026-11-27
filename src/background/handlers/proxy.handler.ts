/**
 * 总开关处理 —— ADR 0006 的硬性配套之一。
 *
 * 为什么必须有：常驻规则意味着播放账号凭据一旦失效，**所有白名单路径会一起变未登录**。
 * 没有开关，用户只能卸载扩展才能恢复，而且会以为 B站坏了。
 *
 * ## 归属
 *
 * - `handleProxyStatus`：popup 打开时读一次
 * - `handleProxySet`：popup 的开关调它
 *
 * ## 设计要点：把"关着"的原因分开
 *
 * `enabled: false` 可能是三种完全不同的情况，UI 必须区别对待：
 *
 * | 情况 | UI 应该说什么 |
 * | --- | --- |
 * | `hasCredential: false` | 还没配置 → 主按钮是「扫码登录」 |
 * | `enabled: false` + 有凭据 | 用户主动关的 → 主按钮是「重新开启」 |
 * | `enabled: true` + `ruleCount: 0` | **本实例的路径规则数为 0**，见下方 ⚠️ —— **不等于代理没生效**，不要报异常 |
 *
 * `ruleCount` 必须回传给 UI，不能只报 `enabled` —— 但**它的含义被 2026-11-10 的排查更正过**。
 *
 * ## ⚠️ `enabled: true` + `ruleCount: 0` **不是**"最危险的不一致状态"
 *
 * 本行原来写的是「**不一致状态**，说明规则被清了（如浏览器重启后自愈失败）」。
 * **那句话是错的**，已导致一次整轮排查（task-15）白跑：有人拿它当 bug 去追，
 * 最后发现根本没有规则丢失。三个事实：
 *
 * 1. **本实例视角，不是全局视角。** `wxt.config.ts` 是 `incognito: "split"`，
 *    普通/无痕是**两个独立 SW 进程**。`enabled` 存在 `storage.local`（跨实例共享），
 *    而 `sessionRules` 是**实例内存**（Chrome 规格：backed in memory，不跨 session 持久）。
 *    两者天然可能不同源 —— 在无痕窗口里读到 `enabled: true + ruleCount: 0`
 *    是**正常现象**，普通实例的 3 条规则好好的。详见 `dnr.ts` 的 `countPathRules()`。
 *
 * 2. **计数口径与生效规则不是一回事。** `ruleCount` 只数 `kind === 'path'`（10000 段），
 *    而番剧页实际生效的是**标签页规则**（20000 段，随 `page/activate` 异步重建）。
 *    番剧页读到 0 而代理完全正常。
 *
 * 3. **用户已明确定过性：不报警。** 2026-10-29 用户实测否决了旧的「请关闭再开启一次」提示，
 *    原话：「可问题是播放已经成功的被接管了，不用再重新开关一次」。
 *    理由与现在的判据见 `src/core/ui/popup-state.ts:295-315`。
 *
 * **「取流成功了」这个事实比规则计数硬得多。** 判代理有没有生效，看真实取流高度，
 * 不要看这个数。
 *
 * ⚠️ 仍有一处口径残留：`src/platform/diagnostics/collect.ts` 的 `consistent` 判据
 * 还按老含义标「⚠️ 不一致」，与 `popup-state.ts` 冲突 —— 已作为待办另行处理，
 * **不要照它写新逻辑**。
 */

import { describeRules, disableProxy, enableProxy, isProxyEnabled } from '@platform/http/dnr';
import { diag } from '@platform/storage/diag-store';

/**
 * `ruleCount` 的"未知"哨兵值。
 *
 * 用 -1 而不是 0：0 表示"确认没有规则"，那是真实的不一致状态；
 * -1 表示"读不到"，UI 必须区别对待，否则会把读失败误报成不一致。
 */
export const RULE_COUNT_UNKNOWN = -1;
import { readPersistedCredential } from '@platform/storage/credential-store';
import { serializeCookie } from '@shared/utils/cookie';
import type { ResponseMsg } from '@shared/types/messages';

export async function handleProxyStatus(): Promise<ResponseMsg> {
  /**
   * ## 这里曾有一个"静默降级"的 bug
   *
   * 旧实现把所有取值包在一个 try 里，任何一处抛异常就返回
   * `{ enabled: false, hasCredential: false, ruleCount: 0 }`。
   *
   * 结果诊断页显示「已开启（0 条路径规则，⚠️ 不一致）」——
   * 而同一时刻诊断页自己调 `getSessionRules()` 能看到 2 条规则。
   * 两处数字对不上，用户和开发者都无从判断哪个是真的。
   *
   * 现在**每项独立降级**：某一项失败只影响那一项，不会把整份状态抹平。
   * 失败项用安全默认值 + 记诊断，绝不静默变成"什么都没配置"。
   */
  let enabled = false;
  let hasCredential = false;
  let ruleCount = 0;

  try {
    enabled = await isProxyEnabled();
  } catch {
    // 读不到开关状态时按"关"处理：宁可少代理，不可错代理
  }

  try {
    hasCredential = (await readPersistedCredential()) !== null;
  } catch {
    // 解密失败 ≠ 没配置。但这里拿不到密文是否存在的证据，
    // 只能保守报 false；「凭据失效」态会由 account/summary 那条路径覆盖
  }

  try {
    const rules = await describeRules();
    // 只数**全局路径规则**（10000 段）。
    // 标签页规则随页面开关，不能当作"总开关是否生效"的证据。
    ruleCount = rules.filter((r) => r.kind === 'path').length;
  } catch (e) {
    /**
     * ⚠️ 关键：拿不到规则列表时**不要把 ruleCount 报成 0**。
     * 0 在 UI 里意味着"开关开着却没规则 = 不一致"，会触发误报警。
     * 拿不到就是"不知道"，用 -1 表示，UI 会跳过一致性检查。
     */
    ruleCount = RULE_COUNT_UNKNOWN;
    void diag('proxy/status', `读取规则失败: ${e instanceof Error ? e.name : 'unknown'}`);
  }

  return { type: 'proxy/status:ok', enabled, hasCredential, ruleCount };
}

export async function handleProxySet(enabled: boolean): Promise<ResponseMsg> {
  try {
    if (!enabled) {
      await disableProxy();
      return { type: 'proxy/set:ok', enabled: false };
    }

    // 开启需要凭据。没有就明确报错，不要假装成功
    const credential = await readPersistedCredential();
    if (!credential) {
      /**
       * ## 措辞 2026-11-27 改（ADR 0046 §三）
       *
       * 旧文案是「还没有配置取流账号」—— 它属于用户要求消灭的那套"催登录"措辞：
       * 只陈述"你没有"，既不说下一步在哪，也没说明"不登录其实也能用"。
       *
       * 现在这句话**明确给出落点**（「账号」Tab 的扫码入口），与面板那条
       * `gotoAccount('proxy')` 的跳转是同一个目的地 —— 两条路说同一件事、指同一个地方。
       *
       * ⚠️ 它仍然只在这一条路径上说：`enabled === false`（关闭）永远不需要凭据。
       */
      return {
        type: 'proxy/set:err',
        detail: '尚未配置取流账号，请在「账号」Tab 扫码登录后再试',
      };
    }

    const cookie = serializeCookie({
      SESSDATA: credential.sessdata,
      bili_jct: credential.biliJct,
      DedeUserID: credential.dedeUserId,
    });

    // enableProxy 在"白名单无启用项"时会抛错，不会留下"开关 true、规则 0 条"的状态。
    // 错误信息已经是给人看的（不含技术细节），直接透出
    await enableProxy(cookie);
    return { type: 'proxy/set:ok', enabled: true };
  } catch (e) {
    return {
      type: 'proxy/set:err',
      detail: e instanceof Error ? e.message.slice(0, 80) : '未知错误',
    };
  }
}
