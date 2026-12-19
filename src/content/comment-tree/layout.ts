/**
 * 树状楼中楼 —— **尺寸常量与连线判据**（零 DOM / 零 `chrome.*` / 零网络）。
 *
 * ## 为什么要单独一个文件
 *
 * 缩进、头像间距、圆角、线宽这些数字此前散落在 `core.ts` / `inject-dom.ts` /
 * `overlay.ts` 里。本文件是**唯一常量源**：
 * - `core.ts` 只算树拓扑（不认识像素），spine 的取舍问 `shouldDrawSpine()`；
 * - `inject-dom.ts` 只把 `indentForDepth()` 的结果写进 host `margin-left`（flex 容器下
 *   推挤布局、不越界；`position:relative` 仅作 overlay 定位基准），`#body` 固定
 *   `BODY_GUTTER_PAD`，不再二次收窄正文；
 * - `overlay.ts` 按实测几何画 SVG，肘线取舍问 `shouldDrawElbow()`。
 *
 * ## R3 树序修订（A+ 方案，覆盖 R2 减法）
 *
 * R2 把缩进压到 16px/级、肘线阈值 12px、depth≥3 不画线，真机结果是 1 条 616px
 * 贯穿线 + 0 条肘线。根因是「时间序扁平列表上画父子线」，不是线太多。
 * R3 先用 CSS order 把视觉序重排成 DFS 树序，再恢复可辨识的分支几何：
 * - 缩进每级 **24px**、视觉封顶 **72px**（24/48/72 三个视觉层；d≥4 逻辑树完整、
 *   视觉同列，72px ≪ R1 的 120px，正文仍够宽）；
 * - 肘线横向段 ≥ **6px** 才画（真机 24−半径12−GAP4=8px，R2 的 12 会全砍掉）；
 * - **不再按 depth 禁画肘线**：d3 肘线 8px 可见，d≥4 因视觉封顶 run=0 自然不画；
 * - spine 仍只给「真实分叉父（ownerDepth>0 且 ≥2 可见子）」画，root 永不画；
 *   新增 `subtreeSpan` 约束：子树渲染行数不得小于可见子数，防止越界连线；
 * - 线色仍为低对比度、线宽 1px（`resolveLineColor()` 是唯一入口）。
 *
 * ## R4 几何修订（2026-12-18）
 *
 * `BEND_OFFSET 9→0`（落子头像中心轴），新增 `ELBOW_TAIL_MIN=3` 与
 * `clampElbowRadius()`（圆角不得吃掉全部水平段）；spine x、线色、线宽与
 * 24/48/72 缩进全部不变。
 *
 * ## R6 缩进评估（不改数字）
 *
 * 用户建议的 16–20px/级**不采用**：真机头像半径 12px、`AVATAR_GAP=1`（R7 由 4 压到 1），
 * 可用横向段 = `indentStep − 12 − 1`。16px→3px、18px→5px、20px→7px；
 * 16/18 仍低于 `ELBOW_MIN_RUN=6`，20px 虽可画但线头几乎贴住头像，信息密度不如 24px。
 * 保持浅层 24px（横向段 11px，`clampElbowRadius` 留 3px 水平尾段），
 * 深层仍用 72px 视觉封顶保护正文宽度；同列退化边由 overlay 的同列竖直
 * continuation 表达，不再靠继续加缩进换横向空间。
 *
 * ⚠️ 本文件属 `content` 层，但刻意不碰任何浏览器 API —— 可在 Node 单测里穷举。
 */

/** 每级缩进步长（px）：depth 1→24、2→48、3→72、≥4 封顶 72 */
export const INDENT_STEP = 24;
/** 视觉缩进绝对封顶（px）—— 3 个视觉层，远小于 R1 的 120px */
export const VISUAL_INDENT_CAP = 72;
/** `#body` 固定 padding-right（px）—— 只防正文压线，不随 depth 累加 */
export const BODY_GUTTER_PAD = 8;
/** 肘线最小横向段（px）；`ax-px < 6` 的退化线不画 */
export const ELBOW_MIN_RUN = 6;

/**
 * 肘线终点与子头像左缘的间距（px）。
 *
 * R7：4px 在 24px 头像上会形成"半空小钩子"，视觉上像竖线突出的曲线；
 * 压到 1px 后线头贴近头像但仍不穿过头像，圆角尾段仍 ≥3px。
 */
export const AVATAR_GAP = 1;
/** spine 起点相对父头像底边的间距（px） */
export const SPINE_START_GAP = 2;
/** elbow 落点相对子头像中心的垂直偏移（px）；R4 归零，落在头像中心轴 */
export const BEND_OFFSET = 0;
/** elbow 圆角半径上限（px） */
export const BEND_RADIUS = 9;
/**
 * 圆角之后必须保留的水平尾段（px）。
 *
 * 实测根因：缩进 24px、头像半径 12px、AVATAR_GAP 4px → 可用横向段仅 8px；
 * 旧 clamp 把 8px 全给圆角，路径末段 `Q … L ax cy` 变成零长度，视觉上退化为直角。
 */
export const ELBOW_TAIL_MIN = 3;
/** 连接线描边宽度（px）—— 保持 R2 的 1px */
export const STROKE_WIDTH = 1;
/** 覆盖层在 shadow 内的 z-index（画在内容下层） */
export const OVERLAY_Z_INDEX = 0;
/** B站 原生 `#view-more` 的视觉 order：永远排在 DFS 树序之后 */
export const VIEW_MORE_ORDER = 9999;

// ── 跨分页父节点上下文（ADR 0051）────────────────────────────────────────────
// 以下常量只描述"读多少 / 显示多久 / 用什么类名"，不含任何主题判据；
// 线色仍由 inject-dom.ts 的 resolveLineColor() 唯一入口给出。

/**
 * 首次只读 GET 的单页大小。
 *
 * 原 ps=20 只能覆盖 2 个 UI 分页（每页 10 条）；提到 50 可覆盖 5 页，
 * 让"父不在本页但 GET 里拿得到"的 B 状态覆盖更多楼。仍是**一次**只读 GET，
 * 不扫多页；服务端若收紧上限，data.ts 会静默退回 20 条契约。
 */
export const THREAD_PAGE_SIZE = 50;
/** 服务端拒绝大 ps 时退回的保守单页大小（原值，实测可用） */
export const LEGACY_THREAD_PAGE_SIZE = 20;
/** 「查看原评论」按需取父页时的 ps（与 UI 每页条数一致） */
export const PARENT_PAGE_SIZE = 10;
/** B站 UI 每页楼中楼条数：父页码 = floor(apiIndex / 10) + 1 */
export const DISPLAY_PAGE_SIZE = 10;
/** 上下文卡片摘要最大字符数（解析层截断，CSS 再单行 ellipsis） */
export const CONTEXT_EXCERPT_MAX = 80;
/** 「查看原评论」定位成功后的高亮时长（ms） */
export const CONTEXT_HIGHLIGHT_MS = 1500;
/** 定位失败轻提示的驻留时长（ms） */
export const CONTEXT_HINT_MS = 2400;
/** 上下文卡片独立类族主类（不复用完整评论卡片） */
export const CONTEXT_CLASS = 'pluma-comment-tree-context';
/** 卡片 `<style>` 的标记属性（每个 reply shadow 内至多一份） */
export const CONTEXT_STYLE_ATTR = 'data-pluma-ctx-style';
/** 定位成功时加在 reply host 上的 class（QA 探针） */
export const CONTEXT_HIGHLIGHT_CLASS = 'pluma-comment-tree-highlight';

/**
 * 浅色主题连接线色：对齐 BiliPai 浅色实测 RGB(92,95,102) = `#5C5F66`（用户要求）。
 * 原 `#C9CCD1` 太淡；新值对白底约 6.1:1，清晰但不刺眼。深色档不受影响。
 */
export const LIGHT_LINE_COLOR = '#5C5F66';
/** 夜间主题连接线色：低透明度白，退为背景纹理 */
export const DARK_LINE_COLOR = 'rgba(255,255,255,0.20)';

/**
 * 某层回复需要的水平缩进。
 *
 * @param depth 当前页可见父链层级（主评论为 0，一级子回复为 1；core 的 `layoutDepth`）；
 *   非法值按 0 处理。跨页引用不在这里计入，故不会把子回复多推 24px/级。
 * @returns 缩进像素数，恒为 `[0, VISUAL_INDENT_CAP]` 内的整数
 */
export function indentForDepth(depth: number): number {
  if (!Number.isFinite(depth) || depth <= 0) return 0;
  return Math.min(VISUAL_INDENT_CAP, Math.trunc(depth) * INDENT_STEP);
}

/**
 * 是否画一条 spine（同父多子共享的竖线）。
 *
 * 反例守卫：旧实现给虚拟 root 也画一条 1038px 贯穿线，并给单子父画竖线 ——
 * 这里两条都必须被否掉；只有真实父节点、≥2 个可见直接子、且该父子树里
 * 渲染行数覆盖得住这些子（`subtreeSpan >= childCount`）才画。
 *
 * @param childCount   该 owner 当前可见的直接子数
 * @param ownerDepth   owner 的真实 depth（主评论/未知 owner 为 0）
 * @param subtreeSpan  该 owner 子树内**已渲染**的后代总数（不含自身）；默认同 childCount
 */
export function shouldDrawSpine(
  childCount: number,
  ownerDepth: number,
  subtreeSpan: number = childCount,
): boolean {
  if (!Number.isFinite(childCount) || !Number.isFinite(ownerDepth)) return false;
  if (!Number.isFinite(subtreeSpan)) return false;
  if (ownerDepth <= 0 || Math.trunc(childCount) < 2) return false;
  // 子树区间必须容得下全部可见直接子，否则说明数据自相矛盾，宁可不画。
  return Math.trunc(subtreeSpan) >= Math.trunc(childCount);
}

/**
 * 圆角半径的实际取值。
 *
 * R4 修复真机「直角/毛刺」：24px 缩进下可用横向段只有 8px，旧实现把 8px
 * 全给圆角，路径末段 `Q … L ax cy` 零长度，视觉上退化为直角。现在强制
 * 给水平段留下 `ELBOW_TAIL_MIN`，圆角只在剩余空间内取值。
 *
 * @param horizontalRun 可用横向段 `ax - px`（px）
 * @param verticalRun   可用纵向段 `cy - y0`（px）
 * @returns 非负、有限、且不会吃掉全部水平段的半径
 */
export function clampElbowRadius(horizontalRun: number, verticalRun: number): number {
  if (!Number.isFinite(horizontalRun) || !Number.isFinite(verticalRun)) return 0;
  const horizontalBudget = horizontalRun - ELBOW_TAIL_MIN;
  if (horizontalBudget <= 0 || verticalRun <= 0) return 0;
  return Math.min(BEND_RADIUS, horizontalBudget, verticalRun);
}

/**
 * 是否画一条肘线。
 *
 * R3 不再按 depth 禁画：deep 的肘线同样表达真实父子边；d≥4 因视觉缩进封顶
 * （同一列）横向段自然为 0，会被下面的阈值否掉。
 *
 * @param childDepth    子的真实 depth（只做合法性校验，不再是上限）
 * @param horizontalRun 肘线横向段长度 `ax - px`（px）
 */
export function shouldDrawElbow(childDepth: number, horizontalRun: number): boolean {
  if (!Number.isFinite(childDepth) || !Number.isFinite(horizontalRun)) return false;
  if (childDepth <= 0) return false;
  return horizontalRun >= ELBOW_MIN_RUN;
}
