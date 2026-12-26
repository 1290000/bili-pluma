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
 * ## ⚠️ 第三种：`navigateInstead` ——「可点，点了去别处」（2026-11-27）
 *
 * 有些控件**不是坏了，只是缺一个前置条件**（得先登录、先去配置）。
 * 对它来说"灰掉"和"当开关用"都不对 —— 它是**一个导航入口**。
 *
 * 现有两个使用者（同一件事的两个面）：
 *
 * | 控件 | 什么时候走这条路 |
 * | --- | --- |
 * | 「使用取流账号播放」 | `!proxyUsable`（没有可用取流账号） |
 * | 「首页推荐流使用取流账号」 | `!hasCredential`（没有托管账号） |
 *
 * 两者的共同点：**值本身是对的，只是现在不生效**。所以传了它的时候：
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
 * ### 它为什么不是"假开关"
 *
 * 点击有**明确的导航结果**（页面真的切到「账号」页），而且**不写存储、不改值** ——
 * 值的真实生效条件仍由 `isStreamingReady()` / `hasCredential` 决定，一个字没放松。
 *
 * 完整轨迹（这个行为在 2026-11-27 改过三次）见 ADR 0046 §三。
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
 * @param navigateInstead 「可点，但点了**不翻转值**，而是去别处」——见上节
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
   * 「可点，但点了**不翻转值**，而是去别处」（2026-11-27，ADR 0046 §三）。
   *
   * 给"缺前置条件"的控件用：现有两个使用者（「使用取流账号播放」/「首页推荐流」）。
   * 传了就**必须不传 `disabled`**，否则没人点得到它。详版见文件上方那节。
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
    // 先就地同步开关外观（原生 checkbox 已翻转 → 类名 / CSS 过渡即时反馈，不等整块重画；ADR 0073）
    sw.classList.toggle('on', cb.checked);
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

/**
 * 一行「标签 + 互斥单选组」。
 *
 * 用于「显示」Tab 的扩散算法二选一：原生 `<input type="radio">` + 同名 `name`
 * 保证互斥；禁用时**保留 value 与 checked**，只是点不动 —— 关掉总开关不该
 * 抹掉用户选过的算法（架构 §3.4 / PRD §4.2）。
 *
 * 与 `switchRow` 同一纪律：只用 `textContent` 输出文案，整行点击阻断冒泡，
 * 不写 `innerHTML`、不写页面 DOM。
 */
export function radioGroupRow(input: {
  label: string;
  hint?: string | undefined;
  /** 同名互斥；调用方保证同一组里只有一份 */
  name: string;
  options: readonly { value: string; label: string }[];
  value: string;
  disabled?: boolean | undefined;
  onSelect: (value: string) => void;
}): HTMLElement {
  const row = el('div', `row radio-row${input.disabled ? ' dim' : ''}`);

  const labelBox = el('span', 'row-label');
  labelBox.appendChild(el('span', undefined, input.label));
  if (input.hint) labelBox.appendChild(el('span', 'row-hint', input.hint));
  row.appendChild(labelBox);

  const group = el('span', 'radio-group');
  for (const option of input.options) {
    const item = el('label', 'radio-item');
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = input.name;
    radio.value = option.value;
    radio.checked = option.value === input.value;
    radio.disabled = input.disabled === true;
    radio.addEventListener('change', (ev) => {
      ev.stopPropagation();
      if (radio.checked) input.onSelect(option.value);
    });
    item.appendChild(radio);
    item.appendChild(el('span', undefined, option.label));
    group.appendChild(item);
  }
  row.appendChild(group);
  row.addEventListener('click', (ev) => {
    ev.stopPropagation();
  });
  return row;
}

/**
 * 一行「标签 + 滑块 + 数值」（2026-12-22，ADR 0052 美化 Tab）。
 *
 * ## 两个事件的语义**必须分开**（硬约定）
 *
 * | 事件 | 时机 | 做什么 |
 * | --- | --- | --- |
 * | `input` | 拖动中（每移动一步） | **只更新数值文本**（+ 可选 `onInput`），**不写存储** |
 * | `change` | 松手 / 键盘步进 | 调 `onChange` → 编排层写存储 |
 *
 * 把 `onChange` 接到 `input` 上等于每拖动一像素就写一次 `storage.local` ——
 * 既打爆写入频率，也会让乐观更新 + `render()` 在拖动中反复重建 DOM（滑块被拽回去）。
 *
 * ## 口径照 `switchRow`
 *
 * 只用 `textContent`、整行 `click` 阻断冒泡（防冒泡到 B站 页面）、`aria-label` 用
 * 可见 label 文本（可见 label 是 `span` 不是 `<label for>`，直接给 aria-label 最稳）。
 * `disabled` 时 range 禁用但**值保留**（关掉总开关不该抹掉用户选过的数值）。
 */
export function sliderRow(input: {
  label: string;
  hint?: string | undefined;
  value: number;
  min: number;
  max: number;
  step: number;
  format?: ((v: number) => string) | undefined;
  disabled?: boolean | undefined;
  dim?: boolean | undefined;
  /** `input` 事件（拖动中）：只更新数值文本 / 回调，**不写存储** */
  onInput?: ((v: number) => void) | undefined;
  /** `change` 事件（松手 / 键盘步进）：写存储 */
  onChange: (v: number) => void;
}): HTMLElement {
  const row = el('div', `row slider-row${input.dim ? ' dim' : ''}`);

  const labelBox = el('span', 'row-label');
  labelBox.appendChild(el('span', undefined, input.label));
  if (input.hint) labelBox.appendChild(el('span', 'row-hint', input.hint));
  row.appendChild(labelBox);

  const format = input.format ?? ((v: number): string => String(v));

  const box = el('span', 'slider-box');

  const range = document.createElement('input');
  range.type = 'range';
  range.className = 'slider-input';
  range.min = String(input.min);
  range.max = String(input.max);
  range.step = String(input.step);
  range.value = String(input.value);
  range.disabled = input.disabled === true;
  range.setAttribute('aria-label', input.label);

  const value = el('output', 'slider-value', format(input.value));

  range.addEventListener('input', (ev) => {
    ev.stopPropagation();
    const v = Number(range.value);
    value.textContent = format(v);
    input.onInput?.(v);
  });
  range.addEventListener('change', (ev) => {
    ev.stopPropagation();
    input.onChange(Number(range.value));
  });

  box.appendChild(range);
  box.appendChild(value);
  row.appendChild(box);

  // 整行点击都会冒泡到页面（首页推荐卡会跳走），统一拦掉
  row.addEventListener('click', (ev) => {
    ev.stopPropagation();
  });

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
/**
 * 扫码图标（2026-11-27，账号页主按钮的视觉锚点）。
 *
 * ## 为什么主按钮需要它
 *
 * 用户 23:07 的反馈：那个「扫码登录取流账号」按钮"看起来不像一个真的可点击控件"
 * （当时它是 11px + 无底色 + 0.5px 框，读起来像一段带框的文字）。除了把它做实心
 * （`.acct-btn.accent`）与加高（30px），还需要一个**图标** —— 图标是"这是个控件"
 * 的通用信号，也是"点它会发生什么"（扫一扫）的象形提示。
 *
 * ## 形状：取景框 + 二维码
 *
 * 四个角各一个 L 形（取景框的角标）+ 中间一个 6×6 的小方块（二维码的示意）。
 * 不用真实的二维码图案：12px 下任何真实的点阵都会糊成一团噪点。
 *
 * ## 口径照抄另外四个图标
 *
 * `fill="none"`、`stroke="currentColor"`、圆头圆角、`aria-hidden="true"`、
 * `pointerEvents='none'`、`flex='0 0 auto'` —— 与 `iconClose` / `iconSwap` /
 * `iconChevron` / `iconDiagnostics` 完全一致。14 网格配 `stroke-width 1.5`。
 *
 * ⚠️ 图标**不吃指针事件**：命中区交给按钮，否则按钮边缘的点击会打在图标上。
 *
 * @param size 图标边长（默认 14 —— 与 `.acct-btn` 的 11px 文字并排时视觉重量相当）
 */
export function iconScan(size = 14): SVGSVGElement {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 14 14');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.5');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  // 读屏用户靠按钮的 aria-label，图标本身没有语义 —— 不加这行会被念成"图形"
  svg.setAttribute('aria-hidden', 'true');
  svg.style.pointerEvents = 'none';
  svg.style.flex = '0 0 auto';

  /**
   * 四个角的 L 形，每个角**一条 path**（两段折线）：
   * 竖边 3 → 拐角 → 横边 3。内缩 1.5，让 1.5 的线宽不贴网格边缘。
   */
  for (const d of [
    'M1.5 4.5V1.5h3', // 左上
    'M12.5 4.5V1.5h-3', // 右上
    'M1.5 9.5v3h3', // 左下
    'M12.5 9.5v3h-3', // 右下
  ]) {
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', d);
    svg.appendChild(p);
  }

  /** 中间的二维码示意：一个 5×5 的方框（用 rect 描边，不是填充） */
  const code = document.createElementNS(NS, 'rect');
  code.setAttribute('x', '4.5');
  code.setAttribute('y', '4.5');
  code.setAttribute('width', '5');
  code.setAttribute('height', '5');
  code.setAttribute('rx', '0.5');
  svg.appendChild(code);

  return svg;
}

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

/**
 * Pluma 品牌标 —— 四角星 + 一枚小星（2026-12-22，ADR 0053 悬浮胶囊）。
 *
 * ## 为什么是星星而不是复用 `iconDiagnostics`
 *
 * 胶囊上的图标是**品牌标**（"这是 Pluma 的入口"），不是功能图标。
 * 拿诊断的脉搏波形当品牌标会把「哪里坏了」读成这个入口的含义（误导）；
 * 字符/emoji 则在不同平台字形不一（见 `iconClose` 的注释）。
 *
 * ## 口径照抄 `iconDiagnostics`（24 网格 / 1.75 线宽）
 *
 * `viewBox 0 0 24 24`、`fill="none"`、`stroke="currentColor"`、
 * `stroke-width 1.75`、圆头圆角、`aria-hidden="true"`、`pointerEvents='none'`、
 * `flex='0 0 auto'`。形状是**一条主 path + 一条小 path**（不是字符、不是 emoji）。
 *
 * @param size 图标边长（默认 16 —— 与 13px 的「Pluma」文案并排时视觉重量相当）
 */
export function iconSparkle(size = 16): SVGSVGElement {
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

  /** 主星：四角星，中心 (12,11)，尖角到 x=5/19、y=4/18 */
  const main = document.createElementNS(NS, 'path');
  main.setAttribute('d', 'M12 4l1.9 5.1L19 11l-5.1 1.9L12 18l-1.9-5.1L5 11l5.1-1.9z');
  svg.appendChild(main);

  /** 小星：右上角一枚同形小星，中心 (18.5,6.5) */
  const spark = document.createElementNS(NS, 'path');
  spark.setAttribute('d', 'M18.5 4.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z');
  svg.appendChild(spark);

  return svg;
}

/**
 * 重置面板位置图标 —— 四角括号 + 中心小圆（2026-12-22，ADR 0053）。
 *
 * ## 与 `iconScan` 的区分
 *
 * 两者都是"四角取景框"，但中心不同：`iconScan` 是二维码示意（5×5 **方框**），
 * 这里是「回正」的**小圆**。同一个面板里不会同时出现（scan 在账号页按钮里，
 * recenter 在 sheet-head 里），但形状必须一眼可分。
 *
 * 口径与 `iconClose` / `iconScan` 一致：14 网格、`stroke-width 1.5`、圆头圆角、
 * `aria-hidden="true"`、`pointerEvents='none'`、`flex='0 0 auto'`。
 *
 * @param size 图标边长（默认 14 —— 与 `.close` / `.diag-open` 的图标同档）
 */
export function iconRecenter(size = 14): SVGSVGElement {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 14 14');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.5');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  // 读屏用户靠按钮的 aria-label；图标本身没有语义
  svg.setAttribute('aria-hidden', 'true');
  svg.style.pointerEvents = 'none';
  svg.style.flex = '0 0 auto';

  // 四个角的 L 形取景框（内缩 1.5，线宽不贴网格边缘）
  for (const d of [
    'M1.5 4.5V1.5h3', // 左上
    'M12.5 4.5V1.5h-3', // 右上
    'M1.5 9.5v3h3', // 左下
    'M12.5 9.5v3h-3', // 右下
  ]) {
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', d);
    svg.appendChild(p);
  }

  /** 中心小圆（与 iconScan 的中心方框区分）：回到中心 = 重置位置 */
  const center = document.createElementNS(NS, 'circle');
  center.setAttribute('cx', '7');
  center.setAttribute('cy', '7');
  center.setAttribute('r', '1.5');
  svg.appendChild(center);

  return svg;
}
