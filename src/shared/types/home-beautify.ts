/**
 * 首页美化的存储类型、默认值、边界与归一化（v2，ADR 0052 / PLAN §6）。
 *
 * 本文件是**纯类型 + 纯函数**模块：不 import 任何东西，不依赖 chrome / DOM，
 * 以便 `platform/storage`、`content/home-beautify`、`content/panel` 共用而不破坏依赖方向
 * （照 `src/shared/types/ambilight.ts` 的先例）。
 *
 * ## 为什么默认值与归一化只放在这一处
 *
 * 存储层（`ui-prefs-store.ts`）只做原始读写，默认值与边界**只在这里定义一次**。
 * 两侧各写一份默认值必然漂移（AGENTS.md §6.1 的教训）。
 *
 * ## 归一化规则（PLAN §6）
 *
 * | 字段 | 规则 | 默认 |
 * | --- | --- | --- |
 * | `cardRadius` | 有限数 → `Math.round` → clamp `0..24`；否则默认 | `16` |
 * | `bgAlpha` | 有限数 → `Math.round` → clamp `0..100`；否则默认 | `100` |
 * | `hoverFx` / `motion` | 仅 `typeof === 'boolean'` 才采用；否则默认 | `true` |
 *
 * v2 起材质只保留 glass（无 `cardMaterial` 字段）：旧数据里的 `cardMaterial`
 * 与其他未知字段一律被丢弃，**不抛错**。
 *
 * 入参非对象 / 数组 / null → 全默认；未知字段忽略；旧数据缺字段补默认；**永不抛错**。
 */

/** 首页美化的 4 个视觉参数（总开关单独一个存储键） */
export interface HomeBeautifySettings {
  /** 卡片圆角（px），0..24，默认 16；封面圆角 = max(0, 卡片 − 4) */
  cardRadius: number;
  /** 页面背景不透明度（%），0..100，默认 100（对齐 Preview；100 = 不透出壁纸） */
  bgAlpha: number;
  /** 卡片悬浮抬升与阴影开关，默认 true */
  hoverFx: boolean;
  /** 过渡动效开关，默认 true；关 → 受影响选择器 transition-duration: 0s */
  motion: boolean;
}

/** 默认值：总开关默认关（新增能力纪律），参数默认即 Preview 配方 */
export const HOME_BEAUTIFY_DEFAULTS: HomeBeautifySettings = {
  cardRadius: 16,
  bgAlpha: 100,
  hoverFx: true,
  motion: true,
};

/** 数值边界（闭区间） */
export const HOME_BEAUTIFY_LIMITS: {
  readonly cardRadius: readonly [number, number];
  readonly bgAlpha: readonly [number, number];
} = {
  cardRadius: [0, 24],
  bgAlpha: [0, 100],
};

/** 有限数 → 四舍五入 → clamp 到 [min, max]；其余一律回落 fallback */
function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  const rounded = Math.round(value);
  if (rounded < min) return min;
  if (rounded > max) return max;
  return rounded;
}

/**
 * 把任意存储值收敛成合法的 `HomeBeautifySettings`。
 *
 * - 入参不是普通对象（null / 数组 / 字符串 / 数字…）→ 全默认；
 * - 每个字段独立回落默认值（缺字段 / 类型不对 / 越界 / NaN / Infinity）；
 * - 未知字段被丢弃（返回值只有 4 个已知键，含旧版 `cardMaterial`）；
 * - **永不抛错**：即使属性读取本身抛异常也回落全默认。
 */
export function normalizeHomeBeautifySettings(raw: unknown): HomeBeautifySettings {
  try {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
      return { ...HOME_BEAUTIFY_DEFAULTS };
    }
    const bag = raw as Record<string, unknown>;

    const cardRadius = clampInt(
      bag.cardRadius,
      HOME_BEAUTIFY_LIMITS.cardRadius[0],
      HOME_BEAUTIFY_LIMITS.cardRadius[1],
      HOME_BEAUTIFY_DEFAULTS.cardRadius,
    );
    const bgAlpha = clampInt(
      bag.bgAlpha,
      HOME_BEAUTIFY_LIMITS.bgAlpha[0],
      HOME_BEAUTIFY_LIMITS.bgAlpha[1],
      HOME_BEAUTIFY_DEFAULTS.bgAlpha,
    );
    const hoverFx = typeof bag.hoverFx === 'boolean' ? bag.hoverFx : HOME_BEAUTIFY_DEFAULTS.hoverFx;
    const motion = typeof bag.motion === 'boolean' ? bag.motion : HOME_BEAUTIFY_DEFAULTS.motion;

    return { cardRadius, bgAlpha, hoverFx, motion };
  } catch {
    return { ...HOME_BEAUTIFY_DEFAULTS };
  }
}
