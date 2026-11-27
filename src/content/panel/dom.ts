/**
 * 面板的 DOM 小工具 —— **纯 DOM，不用 Preact**（`AGENTS.md` §5.3）。
 *
 * ## 为什么不用框架
 *
 * 面板是**注入到别人页面里**的 UI。上框架的代价：
 *   - 多一个渲染器与 B站 页面抢同一个主线程
 *   - Preact 的 diff 会在页面样式突变时产生难以复现的重排
 *
 * 而面板的 DOM 规模是几十个节点、结构固定（三个 Tab），手写完全可控。
 * 规范（`docs/02-ui-spec.md` §5）明确要求页内注入走原生 DOM。
 *
 * ## 为什么统一走 `textContent`
 *
 * 面板要显示的数据来自 `chrome.storage` 与 background 应答 —— 那些内容
 * 理论上包含用户自己的昵称。用 `innerHTML` 等于把这些字符串当代码执行。
 * **本项目所有页内注入都只用 `textContent`**，这一层统一封住，调用方想出错也难。
 */

/** 建元素（可选 class / 文本） */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/**
 * 绑一个点击处理器，**并阻断冒泡**。
 *
 * ## 为什么每个交互点都必须阻断
 *
 * 面板浮在 B站 页面之上。点击事件会沿 DOM 树冒泡到页面自己的监听器：
 *   - 首页：推荐卡片在外层监听点击 → 面板里点一下会跳走一个视频
 *   - 视频页：播放器在 document 级监听 → 点面板可能触发暂停
 *
 * `badge.ts` 在角标上做过同样的事（`ev.stopPropagation()`），理由相同。
 */
export function onClick(node: HTMLElement, handler: () => void): void {
  node.addEventListener('click', (ev) => {
    ev.stopPropagation();
    ev.preventDefault();
    handler();
  });
}

/**
 * 一行「标签 + 开关」。
 *
 * ## ⚠️ 两种"灰"是两件事，别混（2026-11-17）
 *
 * | 传什么 | 效果 | 语义 | 例子 |
 * | --- | --- | --- | --- |
 * | 只传 `disabled` | 只**表盘**淡（`.switch.busy`） | **此刻**不可操作 | 读取中 / 读取失败 |
 * | 加传 `dim` | **整行**淡，含标签（`.row.dim`） | **本质**不可用（依赖不满足） | 父开关关着（净化子项） |
 *
 * 判据一句话：**"用户做点什么，它就会变可用吗？"**
 * 会（等读出来就好）⇒ 只 `disabled`；不会（得先开父开关）⇒ 加 `dim`。
 *
 * ⚠️ **2026-11-27 新增第三种：`navigateInstead` ——「可点，点了去别处」**
 * （ADR 0046）。「没有账号」那一类**已经不在上表里**了：它原来靠
 * `dim` + 一句常驻说明，用户实测看不懂；现在是一个能点、点了跳「账号」Tab
 * 的入口。**"控件没有账号就不能用"不等于"控件不该可点"** —— 它只是该换个动作。
 *
 * 两者可以同时传 —— 那时按 `dim` 渲染整行，表盘同时是 busy 态。
 *
 * 为什么要把这条写在这里：`dim` 原先只在净化子项那一处调用点上有解释，
 * 其余调用点一直在踩（"没有账号"只传了 `disabled`，用户反馈"灰得不明显"）。
 *
 * @param label 标题
 * @param hint 副标题（空则不渲染）
 * @param checked 当前值
 * @param disabled 是否禁用（`true` 时不可点，**且不显示为"关"**）
 * @param dim 是否**本质不可用**（整行淡）。见上表，别拿它表示"读取中"
 * @param navigateInstead 「可点，但点了**不翻转值**，而是去别处」
 * @param onToggle 切换回调
 */
export function switchRow(input: {
  label: string;
  hint?: string | undefined;
  checked: boolean;
  disabled?: boolean | undefined;
  /** **本质不可用**（依赖不满足）⇒ 整行淡。别拿它表示"读取中"，那是 `disabled` */
  dim?: boolean | undefined;
  /**
   * ## 「可点 → 去别处」，而不是「灰掉」+ 一句红字（2026-11-27，ADR 0046）
   *
   * 给「自动接管取流」用：没有可用取流账号时，开关**不再是禁用态**，
   * 而是变成一个"点了会把你送到账号页"的入口。传了它的时候：
   *
   * | 行为 | 结果 |
   * | --- | --- |
   * | `disabled` | **必须为 `false`** —— 灰着就没法点了，白设 |
   * | 点击 | **不翻转 `checked`**（值仍是用户设的那个），只调本回调 |
   *
   * ### 为什么不直接把 `onToggle` 写成"跳转"
   *
   * 那样用户点下去时 `<input>` 已经先翻成了相反值，`checked`/`.switch.on`
   * 会跟着变 —— 点击后"开关看起来被开启了"，而功能并不会生效。
   * 这里的复位是**在 change 事件里当场改回**，所以连一帧的错误状态都看不到。
   *
   * ### 为什么不是 `dim` + 一句说明
   *
   * 那是旧实现（"灰掉 + 常驻红字"）。用户实测反馈是：文字没人读，
   * 而一个点不动的控件只会被当成"坏了"。**一个能点的跳转比一句解释有用。**
   *
   * 详版理由与"为什么不违反『不许只灰不说』"见 ADR 0046 §三。
   */
  navigateInstead?: (() => void) | undefined;
  onToggle: (next: boolean) => void;
}): HTMLElement {
  const row = el('label', `row${input.dim ? ' dim' : ''}`);

  const labelBox = el('span', 'row-label');
  labelBox.appendChild(el('span', undefined, input.label));
  if (input.hint) labelBox.appendChild(el('span', 'row-hint', input.hint));
  row.appendChild(labelBox);

  const sw = el('span', `switch${input.checked ? ' on' : ''}${input.disabled ? ' busy' : ''}`);
  const cb = document.createElement('input');
  cb.type = 'checkbox';
  cb.checked = input.checked;
  cb.disabled = input.disabled === true;
  const navigateInstead = input.navigateInstead;
  cb.addEventListener('change', (ev) => {
    ev.stopPropagation();
    if (navigateInstead) {
      /**
       * ⚠️ 顺序不能反：先复位 `checked`（否则 `.switch.on` 由 `checked` 驱动、
       * 视觉上已经亮了），再跳转。跳转会由编排层 `render()` 整块换掉，
       * 但在那之前这一帧是**用户能看见**的。
       */
      cb.checked = input.checked;
      navigateInstead();
      return;
    }
    input.onToggle(cb.checked);
  });
  // 点 label 会冒泡到页面；整行的点击都拦掉
  row.addEventListener('click', (ev) => {
    ev.stopPropagation();
  });

  sw.appendChild(cb);
  sw.appendChild(el('span', 'knob'));
  row.appendChild(sw);

  return row;
}

/** 一个胶囊（状态点 + 文案）。`tone` 决定颜色，颜色全部来自 tokens.css */
export function pill(text: string, tone: 'neutral' | 'good' | 'warn' | 'bad'): HTMLElement {
  return el('span', `pill pill-${tone}`, text);
}

/**
 * 内联 SVG 图标。
 *
 * ## 为什么不用字符（`×` `▸` `‹`）
 *
 * 这三个字符在各平台的字形与基线都不一样：微软雅黑的 `×` 偏上、
 * 苹方的 `▸` 比雅黑窄，同一个按钮在 Edge 和 macOS 上视觉高度能差 1~2px。
 * 而它们是**控件**，不是标点 —— 用字形等于把控件尺寸交给字体。
 *
 * ## 为什么用 `currentColor`
 *
 * 图标要跟着按钮的 `color` 走（hover / 激活各自有颜色），
 * 写死 stroke 就得为每个状态各配一份。
 *
 * ⚠️ **只用 `createElementNS`，不用 innerHTML** —— 与 `dom.ts` 文件头的纪律一致。
 */
export function iconClose(size = 14): SVGSVGElement {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 14 14');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  // tokens.css 的 --pluma-icon-stroke 在 shadow 里可用；SVG 属性不吃变量，所以写常量
  svg.setAttribute('stroke-width', '1.5');
  svg.setAttribute('stroke-linecap', 'round');
  // 读屏用户靠按钮的 aria-label，图标本身没有语义 —— 不加这行会被念成"图形"
  svg.setAttribute('aria-hidden', 'true');
  // 命中区交给按钮，图标不吃指针事件
  svg.style.pointerEvents = 'none';

  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', 'M3.2 3.2 10.8 10.8M10.8 3.2 3.2 10.8');
  svg.appendChild(path);

  return svg;
}

/** 把容器的内容整个换掉（不用 innerHTML） */
export function replaceChildren(container: HTMLElement, children: readonly Node[]): void {
  container.textContent = '';
  for (const c of children) container.appendChild(c);
}

/**
 * 双向箭头（取流身份切换）。
 *
 * ## 为什么是图标而不是一行文字
 *
 * 原来这里渲染「取流：扩展账号」—— 与 B 卡里的「仅取流」重复，
 * 而且它在"已停用"状态下照样显示，读起来自相矛盾（面板说停用了，
 * 这行却说用扩展账号取流）。它承载的唯一新信息是"点我能切"，
 * 那用图标表达更省地方，也不跟账号属性抢注意力。
 *
 * @param size 图标边长；命中区由 CSS 的 `.acct-identity-btn` 给（24px）
 */
export function iconSwap(size = 12): SVGSVGElement {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 12 12');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.5');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.pointerEvents = 'none';
  svg.style.flex = '0 0 auto';

  // 上下两条反向箭头：3,4.5 → 9,4.5 与 9,7.5 → 3,7.5
  const top = document.createElementNS(NS, 'path');
  top.setAttribute('d', 'M3 4.5h6M7.5 2.5 9.5 4.5 7.5 6.5');
  const bottom = document.createElementNS(NS, 'path');
  bottom.setAttribute('d', 'M9 7.5H3M4.5 5.5 2.5 7.5 4.5 9.5');
  svg.appendChild(top);
  svg.appendChild(bottom);

  return svg;
}

/**
 * 方向箭头（二级入口的 `›` / 返回条的 `‹`）。
 *
 * ## 为什么不用 `▸` `‹` 字符
 *
 * 与 `iconClose` 同一个理由：中文字体里这三个箭头的**字形、宽度、基线**
 * 各家都不一样，同一份 CSS 在 Edge（雅黑）和 macOS（苹方）上视觉高度能差 1~2px。
 * 而它们出现在"可点的一行"里 —— 图标错位会被读成"这一行没对齐"。
 *
 * @param direction `'right'` = 进入二级（`›`）；`'left'` = 返回（`‹`）
 */
export function iconChevron(direction: 'left' | 'right', size = 12): SVGSVGElement {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 12 12');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.5');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.pointerEvents = 'none';
  svg.style.flex = '0 0 auto';

  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', direction === 'right' ? 'M4.5 2.5 8 6l-3.5 3.5' : 'M7.5 2.5 4 6l3.5 3.5');
  svg.appendChild(path);

  return svg;
}

/**
 * 诊断图标 —— **脉搏波形**（2026-11-21，入口重排 C-2）。
 *
 * ## 为什么是"脉搏"而不是仪表盘 / ⓘ
 *
 * 它现在坐在 `sheet-head` 里与 `×` 同一行，任何 Tab 都点得到，所以必须
 * 一眼说清"点进去看什么"，且与旁边那三个图标（`×` / `›` / `⇄`）不撞脸：
 *
 * | 候选 | 为什么不选 |
 * | --- | --- |
 * | 仪表盘（gauge / speedometer） | 扩展语境里会被读成"性能 / 网速"，而诊断答的是"健不健康" |
 * | 信息圆（ⓘ） | 与「关于」Tab 语义重叠（那是"这是什么"，不是"哪里坏了"） |
 * | 扳手 / 虫子 | 会把常驻入口读成"开发工具"，普通用户不敢点 |
 *
 * 脉搏波形与诊断页里的**健康概览卡**同源：那四档（正常 / 需处理 / 异常 / 未知）
 * 回答的正是"这个扩展此刻的心跳如何"。
 *
 * ## 口径照抄另外三个图标
 *
 * `fill="none"`、`stroke="currentColor"`、圆头圆角、`aria-hidden="true"`、
 * `pointerEvents='none'`、`flex='0 0 auto'` —— 与 `iconClose` / `iconSwap` /
 * `iconChevron` 完全一致，只有网格与线宽不同：
 *
 * - 它们是 **12/14 网格**配 `stroke-width 1.5`（小图标，形状简单）；
 * - 这个是 **24 网格**配 `1.75`（波形是一条连续折线，7 个顶点挤在 12 网格里
 *   会糊成一团）。默认显示 16px：与 `iconClose` 的 14px 并列时大致等重。
 *
 * 墨迹占 `x ∈ [4,20]`（左右各留 4 个网格单位），16px 显示时实际约 10.7px，
 * 落在按钮的 24px 命中区中央。
 */
export function iconDiagnostics(size = 16): SVGSVGElement {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  // 与 tokens.css 的 --pluma-icon-stroke 同一量级；SVG 属性不吃 CSS 变量，所以写常量
  svg.setAttribute('stroke-width', '1.75');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  // 读屏用户靠按钮的 aria-label；图标本身没有语义 —— 不加这行会被念成"图形"
  svg.setAttribute('aria-hidden', 'true');
  // 命中区交给按钮，图标不吃指针事件
  svg.style.pointerEvents = 'none';
  svg.style.flex = '0 0 auto';

  /**
   * 一条基线 → 一次心跳 → 回到基线：
   * `(4,12.5) → (8.2,12.5) → (10.3,7.1) → (13.4,17.5) → (15.5,12.5) → (20,12.5)`
   *
   * 只有一段 path（不是三条线段）：`stroke-linejoin="round"` 让拐点自然收圆，
   * 拆成三段会在拐点看到接缝。
   */
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', 'M4 12.5h4.2l2.1-5.4 3.1 10.4 2.1-5h4.5');
  svg.appendChild(path);

  return svg;
}
