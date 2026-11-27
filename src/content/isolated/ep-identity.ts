/**
 * `pgc-ep-identity` 消息的**边界校验**（2026-11-23，PLAN §3-C/§3-D）。
 *
 * ## 这条消息是什么、为什么必须单独存在
 *
 * PGC（番剧）是 SPA，**换集时 `window.__playinfo__` 完全不重新赋值**
 * （真机实测，EVIDENCE §A-3-b ④：URL/标题已变，`arc.bvid` / `arc.cid`
 * 仍是上一集的）。页面自己改用 `GET /ogv/player/playview?ep_id=…` 拿新一集的流，
 * 而**那条响应里的 `data.arc` 才是新一集的**（与官方 `pgc/view/web/season`
 * 逐字一致，含 `aid`）。
 *
 * 所以换集后的 BV **只能**从这条已拦截的响应里取。它必须是一条**独立**消息，
 * 不能搭上 `pgc-playview-stream`（PLAN §3-C 的三条硬理由）：
 *
 * 1. 那条消息的 `result` 要过 `sanitizeForCapability()`，白名单里**没有**
 *    `arc` / `bvid` → 字段会被**静默剥掉**（不报错，只是消失）；
 * 2. 换流有 8 处以上早退（dash 太短 / 画质不更高 / 无 dash 无 durl…），
 *    塞进去会让"能不能拿到 BV"取决于"画质能不能升级成功"—— 两件独立的事被焊死；
 * 3. **durl 降级那条成功出口（`main-world.js:5477-5543`）压根不发那条消息**
 *    → 老番 / 限免集换集后 BV 永远是上一集，而那恰恰是"扩展动过手但肉眼看不出来"的场景。
 *
 * ## ⚠️ 为什么要在这里做校验（而不是信任主世界）
 *
 * **主世界 → ISOLATED 这条通道不验 token**（见 `content.ts` 的
 * `listenMainWorld()` 注释：主世界上报的内容原本只影响画质显示）。
 * 同页任何脚本都能 `window.postMessage` 伪造一条。而 `bvid` 会被
 * **复制进剪贴板**（PLAN 1.3）—— 伪造一条就能把任意字符串塞进用户剪贴板。
 *
 * 所以边界**必须**验一次：`typeof === 'string'` + `^BV[0-9A-Za-z]+$` **全串**。
 * 下游（`pageState` / `panel-data`）只信任类型，**不许**各处再写 `?? ''` 兜底 ——
 * 那正好把"这条不合法、该丢掉"变成"这条是空的、该显示没有 BV"。
 *
 * ## 为什么抽成独立模块，而不是写在 `content.ts` 分支里
 *
 * `entrypoints/content.ts` 是 WXT 入口，单测里**没法 import**（它 `import` 了
 * 一堆运行时依赖，整文件 eval 会炸）。写在里面的校验逻辑就只能靠"从源码切片 +
 * `new Function`"去测，那是既有测试逼出来的折中，不是首选。
 * 抽出来之后，第 7 组单测能直接钉住这条边界，不必碰整个 entrypoint。
 */

/** 校验通过之后的形状 —— 两个字段都保证是**非空合法串** */
export interface EpIdentity {
  /**
   * 这一集的 cid（`arc.cid`）。拿不到 / 不是正整数时是 `''`。
   *
   * ⚠️ `''` **不是**错误：`cid` 只用于"要不要顺手把 `pageKey` 换到新集"，
   * 而 BV 与它解耦（PLAN §3-C：无条件发，只要 bvid 有效）。
   * 没有 cid 时仍应写 `bvid`，只是不换 key。
   */
  cid: string;
  /** 这一集的 BV 号，已过 `^BV[0-9A-Za-z]+$` 全串校验 */
  bvid: string;
}

/**
 * 把一条 `pgc-ep-identity` 消息的载荷收敛成**可信**的形状。
 *
 * @param raw `window.postMessage` 收到的那个对象（**不可信**）
 * @returns 校验通过的 `{cid, bvid}`；不通过返回 `null`（调用方应当整条丢弃）
 */
export function parseEpIdentity(raw: unknown): EpIdentity | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;

  const bvid = o.bvid;
  if (typeof bvid !== 'string') return null;
  /**
   * **全串**匹配，不用 `includes` / `startsWith`：`BV1xx'"><script>` 这类串
   * 会通过前缀判断，而它会被原样写进剪贴板与 DOM。
   */
  if (!/^BV[0-9A-Za-z]+$/.test(bvid)) return null;

  /**
   * `cid` 是可选的：主世界那边 `arc.cid ? String(arc.cid) : ''`。
   * 这里只接受**纯数字**串 —— 它会被拼进 `pluma:pgc-ep:` 的映射查询，
   * 混进非数字只会让查询必然落空（那时会退回 `ep:{cid}`，一个对不上的 key）。
   */
  const cid = typeof o.cid === 'string' && /^\d+$/.test(o.cid) ? o.cid : '';

  return { cid, bvid };
}
