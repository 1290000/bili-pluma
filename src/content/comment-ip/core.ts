/**
 * 评论 IP 属地 —— **纯逻辑**（零 DOM、零 `chrome.*`、零网络）。
 *
 * ## 为什么单独一个文件
 *
 * 取数与清洗是这条链路里最容易出错、也最需要单测的部分：
 *   - B站 返回的 `reply_control.location` 形如 `"IP属地：四川"`，要剥掉前缀；
 *   - 页面组件 `el.__data` 是**私有字段**，可能缺 `reply_control`、可能整块没有；
 *   - 长度上限是**防御**：正常地名很短，超长的多半是结构漂移，宁可显示不出来
 *     也不要把一整段 JSON 片段塞进评论行。
 *
 * 把这三件事收敛成纯函数，就能在 Node 里穷举所有分支（见
 * `tests/unit/content/comment-ip-core.test.ts`），而不必依赖 jsdom / 真机。
 *
 * ⚠️ 本文件属 `content` 层，但**刻意不碰任何浏览器 API** —— 它只处理 `unknown`
 * 输入、返回 `string | null`，因此天然可测、可复用。
 */

/**
 * 我们关心的 `reply_control` 形状（只描述用到的字段）。
 *
 * ⚠️ `location` 用 `unknown` 而不是 `string`：它是**页面私有数据**，
 * 我们不能假设它一定是字符串（实测是，但结构会随 B站 改版漂移）。
 * 收窄交给 `cleanLocation()`，调用方不许直接读它。
 */
export interface ReplyDataLike {
  reply_control?: { location?: unknown };
}

/**
 * 把 B站 返回的 `location` 清洗成可显示的「地区」文本。
 *
 * 处理顺序（每条都对应一个真实可能的输入）：
 *   1. **非字符串 → `null`**（结构漂移 / 字段缺失 / 数字 / 对象）；
 *   2. `trim()` 去掉首尾空白（粘贴 / 序列化可能带进来）；
 *   3. 去掉前导 `IP属地：` / `IP属地:`（全角 / 半角冒号都认）；
 *   4. 去前缀后再 `trim()`，为空 → `null`（只剩前缀等于没有）；
 *   5. 长度 `> 24` → `null`（正常地名极短，超长几乎一定是结构漂移，不显示）。
 *
 * @param raw `reply_control.location` 的原始值
 * @returns 清洗后的地区文本；任何异常形态都返回 `null`（**绝不编造**）
 */
export function cleanLocation(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  // 前导 `IP属地：` / `IP属地:`（`\s*` 允许冒号两侧有空格）
  const stripped = trimmed.replace(/^\s*IP属地\s*[:：]\s*/, '').trim();
  if (stripped === '') return null;
  if (stripped.length > 24) return null;
  return stripped;
}

/**
 * 从一个「评论组件数据对象」里读出地区文本。
 *
 * 只认 `reply_control.location` 这一条路径 —— 与 Phase 0 真机实测一致
 * （`poc/probe/comment-location/REPORT.md`）。任何一层缺失都安全退化成 `null`，
 * 调用方据此「不插、不显示」，而**不是**显示一个「未知」。
 *
 * @param data 组件实例上的 `__data`（等价 `data`），形状未知
 * @returns 地区文本或 `null`
 */
export function readLocationFromData(data: unknown): string | null {
  const control = (data as ReplyDataLike | null | undefined)?.reply_control;
  return cleanLocation(control?.location);
}
