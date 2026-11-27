/**
 * 主世界「纯诊断」消息的文案构造（S3.4 · 2026-10-30 从 `entrypoints/content.ts` 下沉）
 *
 * ## 这些分支的共同点
 *
 * `patch` / `sb-ok` / `sb-error` / `codec` / `req` / `pgc` 六条消息**只写诊断日志**，
 * 不改任何状态。它们在 365 行的大函数里各占一个 `if` + 一段模板字符串，
 * 改动它们要在十几个分支之间翻找，而且**任何一条文案写错都没有测试会红**。
 *
 * 抽出来之后：文案是纯函数，可以逐条断言；分支表见 `diagnostic-routes.ts`。
 *
 * ## 为什么这些文案值得测
 *
 * 它们不是给用户看的，是**排查时唯一的线索**。2026-10-28 那次真机坑就是
 * "诊断页一行 PGC 日志都没有" —— 日志本身是诊断资产，
 * 文案里少了 `stage` 或 `mime` 就等于那条线索断了。
 */

/** `patch`：会员状态响应已被改写 */
export function describePatch(p: { path?: string }): string {
  return `已改写会员状态响应: ${p.path ?? '?'}`;
}

/**
 * `sb-ok` / `sb-error`：SourceBuffer 装载结果。
 *
 * ⚠️ `buffered` 用 `Math.round` 取整秒 —— 保留小数会让日志噪音变大，
 * 而排查时关心的只是"有没有数据、大概几秒"。
 */
export function describeSourceBuffer(
  ok: boolean,
  s: { mime?: string; kind?: string; buffered?: number },
): string {
  const label = s.kind === 'video' ? '视频轨' : '音轨';
  return ok
    ? `${label}装载成功: ${s.mime ?? '?'} (缓冲 ${Math.round(s.buffered ?? 0)}s)`
    : `${label}装载失败: ${s.mime ?? '?'}`;
}

/** `codec`：播放器实际创建的 SourceBuffer 编码 */
export function describeCodec(c: { mime?: string; from?: string; kind?: string }): string {
  return `${c.kind === 'audio' ? '音频' : '视频'}编码(${c.from ?? '?'}): ${c.mime ?? '?'}`;
}

/**
 * `req`：页面真的发出了 playurl 请求。
 *
 * ⚠️ **只保留路径，丢掉 query** —— 这是 DNR 能不能生效的前提记录，
 * 而 query 里可能带 `cid` 等页面数据。日志不该比诊断需要的信息更多。
 */
export function describeRequest(d: { method?: string; url?: string }): string {
  const path = (d.url ?? '').split('?')[0];
  return `playurl 请求出现: ${d.method ?? 'GET'} ${path}`;
}

/** `pgc`：主世界 PGC 分支的阶段（`cfg` / `patch` / `error`） */
export function describePgcStage(p: { stage?: string; detail?: string }): string {
  return `[PGC] ${p.stage ?? '?'} ${p.detail ?? ''}`.trim();
}

/**
 * `pcdn-probe`：PGC 换流函数**每一个出口**的过滤实况（2026-11-23 取证埋点）。
 *
 * ## 为什么需要这条（这条文案本身就是一个判据）
 *
 * 用户报「屏蔽开着，时间轴还有 P2P」。原来 13 个出口里 9 个一个字节都不上报，
 * 于是三种**完全不同**的病因在日志里长得一模一样：
 *
 * | 组合 | 含义 | 修法 |
 * | --- | --- | --- |
 * | `ready=false` | 开关没开 / 规则没到齐 | 修配置下发 |
 * | `ready=true, ran=false` | 闸门通却没调过滤 | 修调用点 |
 * | `ran=true, left>0` | 过滤跑了但没改干净 | 修过滤判据 |
 *
 * 所以文案**必须把这四个数全部写出来**，少一个就退化成"看起来像没过滤"。
 *
 * ## 三态纪律：`ready === null` 是"本次没判"，不是"没就绪"
 *
 * 前三个出口（`body` / `data` / `video_info` 缺失）拿不到流，`ready` 无从判断，
 * 主世界明确发 `null`。这里渲染成 `未判`，**绝不**写成 `false` ——
 * 把"不知道"画成"没开"正是硬约定 22 禁的那件事。
 *
 * ## ⚠️ 只含枚举与计数
 *
 * 载荷里没有 URL / host / query（写入侧纪律，与 `pcdn-filter-stats` 同一口径）。
 * 文案里也不许拼任何 URL —— 这行日志会被用户截图贴出来。
 */
export function describePcdnProbe(p: {
  stage?: string;
  ready?: boolean | null;
  ran?: boolean;
  rewritten?: number;
  proxied?: number;
  fallbackKept?: number;
  leftDash?: number;
  leftDurl?: number;
  leftDurls?: number;
}): string {
  const stage = p.stage ?? '?';
  const ready = p.ready === true ? '通' : p.ready === false ? '未开' : '未判';
  const ran = p.ran === true ? '跑过' : '没跑';
  const num = (v: number | undefined): number =>
    typeof v === 'number' && Number.isFinite(v) ? v : 0;
  const left = `剩 dash=${num(p.leftDash)} durl=${num(p.leftDurl)} durls=${num(p.leftDurls)}`;
  return `[PCDN探针] ${stage} 闸门=${ready} 过滤=${ran} 改=${num(p.rewritten)} 代理=${num(
    p.proxied,
  )} 保底=${num(p.fallbackKept)} ${left}`;
}

/**
 * `festival`：活动页取流链路的阶段（`resp` / `firstWave` / `gate-timeout`）。
 *
 * 载荷的 `detail` 由主世界 `festivalPost()` 保证只含枚举 / 数字 / 短字符串
 * （响应码、首波来源、超时次数），不含 URL / query / 响应体。
 */
export function describeFestivalStage(p: { stage?: string; detail?: string }): string {
  return `[活动页] ${p.stage ?? '?'} ${p.detail ?? ''}`.trim();
}
