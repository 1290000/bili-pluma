/**
 * 页面事实采集表达式 —— 由 `capture.mjs` 通过 `bsk-eval.mjs` 注入页面主世界执行。
 *
 * ## ⚠️ 为什么是一个独立的 `.js` 文件而不是内联字符串
 *
 * `AGENTS-TOOLS.md` §3.1：**在 shell 里直接传表达式给 `bsk evaluate` 必然失败**
 * （括号/引号被 PowerShell 参数解析吃掉）。唯一可用形态是把表达式写进文件，
 * 再由 `bsk-eval.mjs` 以**单元素 argv** 交给 `execFileSync` —— 不经过任何 shell。
 *
 * ## ⚠️ 为什么要 `async IIFE` + 内部 `await` 再 stringify
 *
 * `AGENTS-TOOLS.md`：直接 stringify 一个 Promise 会得到 `{}`，而 `bsk evaluate`
 * **exit 0** —— 看起来完全"成功"。这是本项目踩过的坑。
 *
 * ## 三态纪律在取证工具上的落地
 *
 * 本文件**不**把"没读到"和"确定为 null"合并。每个字段都是：
 *   - 有值 → 该值
 *   - 读不到（异常/字段不存在）→ `null`
 *   - 明确读到但为空 → `''`
 *
 * 并且额外返回 `probeErrors` 数组 —— 任何一次 `safe()` 吞掉的异常都记进去。
 * 这样调用方可以区分「页面就没有这个字段」与「我们的读取代码出错了」。
 *
 * ## `__playinfo__` 的三种存在状态
 *
 * - `hasPlayinfo: false` —— UGC 页 / 活动页的正常状态（实测确认，见 EVIDENCE §A-1/A-2）
 * - `hasPlayinfo: true`  + `arc.bvid` 有值 —— PGC 首页（实测确认，§A-3）
 * - `hasPlayinfo: true`  + `arc.bvid` 是**上一集**的 —— PGC 换集后（§A-3-b，重点）
 *
 * 这三种在 JSON 里必须可区分，否则"换集后仍是旧 BV"这个核心事实会被
 * 当成"读到了正确的 BV"。
 */
(async () => {
  const probeErrors = [];

  /**
   * 包一层 try/catch，**吞掉异常但记录它**。
   *
   * 不记的话，一个因为页面结构变化而抛错的字段会静默变成 `null`，
   * 与"页面本来就没有这个字段"无法区分 —— 那正是三态纪律要防的。
   */
  const safe = (label, fn, fallback) => {
    try {
      return fn();
    } catch (err) {
      probeErrors.push({ label, message: String((err && err.message) || err) });
      return fallback;
    }
  };

  const arc = safe(
    'playinfo.arc',
    () => {
      const pi = window.__playinfo__;
      return (pi && pi.result && pi.result.arc) || null;
    },
    null,
  );

  /**
   * 活动页的 BV 兜底来源（`main-world.js` 的 `festivalCurrentBvid()` 同一条取法）。
   *
   * 注意这里**故意不做全串校验** —— 取证的目的是记录"页面上到底是什么"，
   * 校验属于实现侧的职责。如果这里先校验再返回，一个非法串会被记成
   * `null`，看起来像"页面没有"，而实际上是"页面有个垃圾串"。那会掩盖问题。
   */
  const festivalBvid = safe(
    'festival.query.bvid',
    () => {
      const q = new URLSearchParams(location.search).get('bvid');
      return q === null ? null : q;
    },
    null,
  );

  const initialStateBvid = safe(
    'initialState.videoInfo.bvid',
    () => {
      const s = window.__INITIAL_STATE__;
      const v = s && s.videoInfo;
      return v && typeof v.bvid === 'string' ? v.bvid : null;
    },
    null,
  );

  /**
   * 当前播放器是否真的在播 —— 用来判断"页面加载完了吗"。
   *
   * 只看 `document.querySelectorAll('video').length` 不够：换集瞬间旧的
   * `<video>` 还在，长度始终是 1。所以同时记 `currentSrc` 与 `readyState`。
   */
  const video = safe(
    'video',
    () => {
      const v = document.querySelector('video');
      if (!v) return null;
      return {
        readyState: v.readyState,
        duration: Number.isFinite(v.duration) ? Math.round(v.duration) : null,
        currentSrc: v.currentSrc ? String(v.currentSrc).slice(0, 160) : '',
      };
    },
    null,
  );

  return JSON.stringify({
    href: location.href,
    pathname: location.pathname,
    search: location.search,
    title: document.title.slice(0, 80),
    hasPlayinfo: safe('hasPlayinfo', () => !!window.__playinfo__, null),
    playinfoBvid: arc ? (typeof arc.bvid === 'string' ? arc.bvid : null) : null,
    playinfoCid: arc ? (arc.cid ? String(arc.cid) : null) : null,
    hasInitialState: safe('hasInitialState', () => !!window.__INITIAL_STATE__, null),
    festivalBvid,
    initialStateBvid,
    video,
    probeErrors,
  });
})()