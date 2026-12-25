/**
 * 环境光层样式：上游 `styles/ambilight.scss` 的必要子集。
 *
 * 只保留 `.bewly-ambilight-host` / `canvas` / `.is-pending` / `.is-sleeping`
 * 这几条引擎真正用到的规则，全部作用于我们自己的 closed shadow root。
 * 上游那些写页面 `html` / `body` / 播放器背景 / 文字颜色的规则**一条不取**
 * （架构 C3/C7：不污染宿主页面，真机结束保持浅色主题）。
 */

export const AMBILIGHT_CSS = `
.bewly-ambilight-host {
  position: absolute;
  left: 0;
  top: 0;
  width: 100%;
  height: 0;
  pointer-events: none !important;
  z-index: -1;
  overflow: hidden;
  contain: layout style;
  opacity: 1;
  visibility: visible;
  transition: opacity 480ms ease-out, visibility 480ms ease-out;
}

.bewly-ambilight-host.is-viewport-locked {
  position: fixed;
  inset: 0;
  width: 100%;
  height: 100%;
}

.bewly-ambilight-host.is-pending,
.bewly-ambilight-host.is-sleeping {
  opacity: 0 !important;
  visibility: hidden !important;
}

/*
 * 消失统一走淡出：引擎在「视频滚出视口 / 视频位置跳变 / 小窗 / 失活」时会加
 * is-sleeping-immediate（setSleeping 的 immediate=true）。上游用
 * transition:none !important 让它瞬间隐藏——这不是我们想要的观感。
 *
 * 真机实测（bsk 0.7.0，BV1jt421t7XH，rAF 采样 getComputedStyle(inner).opacity）：
 *   - 关开关（is-sleeping，无 immediate）：1→0 平滑 480ms，无跳变（两种算法都是）；
 *   - 滚出视口 + 高斯：先淡到 0.8，随后引擎二次调用补上 immediate → opacity 瞬间 0；
 *   - 滚出视口 + 泊松：opacity 1 直接跳 0，全程 is-sleeping-immediate，完全没有淡出
 *     ——这就是用户报的「消失僵硬、尤其泊松」。
 *
 * 这里让 immediate 路径沿用与 is-sleeping 相同的 480ms opacity/visibility 过渡，
 * 消除瞬间跳变；不改引擎算法/绘制（照搬源码层逐字不动），也不改变淡出时长常量
 * （AMBILIGHT_FADE_OUT_MS=520 仍与 480ms 对齐）。visibility 仍在 opacity 归零后
 * 才翻到 hidden，不会出现末尾突兀。
 */
.bewly-ambilight-host.is-sleeping-immediate {
  transition: opacity 480ms ease-out, visibility 480ms ease-out !important;
}

.bewly-ambilight-host canvas {
  position: absolute;
  left: 0;
  top: 0;
  pointer-events: none;
}
`;
