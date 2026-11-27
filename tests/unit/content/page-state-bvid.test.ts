/**
 * `PageState.setBvid()` 的**独立性与写序**（2026-11-23，PLAN §3-D / §3-E）。
 *
 * ## 这个文件守什么
 *
 * PGC 换集时，`main-world.js` 发两条消息（`pgc-ep-identity` 与
 * `pgc-playview-stream`），`content.ts` 对两者的处理都是
 * "先 `setPageKey()` 换集、后 `setBvid()` 写 BV"。三条纪律必须同时成立：
 *
 * | 纪律 | 违反的后果（静默，都不报错） |
 * | --- | --- |
 * | `setBvid()` 是**独立方法**，不塞进 `setPageKey()` | `setPageKey()` 在 key 未变时 `return` → **同一集重复 playview 时 bvid 更新不了** |
 * | `setPageKey(newKey)` 之后 `setBvid(newBv)` → 两者都是新值 | —— 正常路径 |
 * | 只 `setPageKey(newKey)` 不 `setBvid` → `bvid === undefined` | 不清的话会出现"新 pageKey + 旧 bvid"，`view()` 读到就是**谎报的 ready** |
 * | 先 `setBvid` 后 `setPageKey` | 新 bvid 被 key 变更**清掉** → 换集后 BV 一直「读取中」 |
 *
 * ## 反向验证（AGENTS.md §1.5）
 *
 * 把 `setPageKey()` 里那句 `this.bvid = undefined;` 删掉 →
 * 「只换 key 不写 bvid → undefined」那条必红。
 * 把 `setBvid()` 合并进 `setPageKey()` 的尾部 →
 * 「同一集重复写 bvid 仍生效」那条必红（key 未变 → 早退 → bvid 没写）。
 */

import { describe, expect, it } from 'vitest';

import { PageState } from '../../../src/content/isolated/page-state';

/**
 * ⚠️ 为什么不复用 `page-state.test.ts` 的 `freshState()`：
 * 那里用的是 `playinfo` fixture（十几 KB 的响应）。本文件**不碰任何流数据**，
 * 只测 BV 与 pageKey 的关系 —— 造一个干净的实例就够了，
 * 而"能测出错"靠的是下面的断言，不是 fixture 的复杂度。
 */
function state(clock = { t: 1000 }): PageState {
  return new PageState(() => clock.t);
}

describe('setBvid：独立性', () => {
  it('★ setPageKey(same) 之后 setBvid 仍然生效（不被那个早退吞掉）', () => {
    /**
     * 真机场景：同一集里 `/ogv/player/playview` 会重复发（换画质、播放器重发、
     * 用户重进同一集）。第二次以后 key 相同 → `setPageKey()` 第二行直接 `return`。
     *
     * 若 `setBvid()` 的逻辑被塞进 `setPageKey()` 尾部（在 `return` 之后），
     * 那些重复上报就**永远写不进 bvid** —— 静默失效。
     *
     * 反例：把 `setBvid()` 的实现并进 `setPageKey()` 里（`return` 之后）→ 本条必红。
     */
    const s = state();
    s.setPageKey('ep:341219', 1);
    expect(s.view()?.bvid).toBeUndefined();

    // 第一次：同 key（新会话里还没写过 bvid），必须能写进去
    s.setBvid('BV1Lv41147sE');
    expect(s.view()?.bvid).toBe('BV1Lv41147sE');

    /**
     * 第二次：key **相同**再调一次 `setPageKey()` —— 它早退，
     * 但随后的 `setBvid()` 必须照旧生效（换成另一份数据也不能被吞）。
     */
    s.setPageKey('ep:341219', 1);
    s.setBvid('BV1Xy4y1v7Mj');
    expect(s.view()?.bvid).toBe('BV1Xy4y1v7Mj');
  });

  it('★ setPageKey(new) + setBvid(new) → view() 里两者都是新值', () => {
    const s = state();
    s.setPageKey('ep:341218', 1);
    s.setBvid('BV1Xy4y1v7Mj');

    // 换集：content.ts 的写法（先 key 后 bvid）
    s.setPageKey('ep:341219', 1);
    s.setBvid('BV1Lv41147sE');

    const v = s.view();
    expect(v?.pageKey).toBe('ep:341219');
    expect(v?.bvid).toBe('BV1Lv41147sE');
  });

  it("★ 只 setPageKey(new) 不 setBvid → bvid === undefined（不是旧值、不是 ''）", () => {
    /**
     * 这条是本组最重要的一条：**换页必须作废旧 BV**。
     *
     * 不作废的话，"新 pageKey + 旧 bvid"会同时成立一段时间 ——
     * `view()` 读到那个组合，`buildBvState()` 就可能在 key 相等时
     * 返回 `ready`，而 BV 是**上一集**的。
     *
     * ⚠️ 必须是 `undefined`（"还没读到"），**不是 `''`**（"确定没有"）——
     * 后者会让界面画「这个页面没有 BV 号」。
     *
     * 反例：删掉 `setPageKey()` 里的 `this.bvid = undefined;` → 本条必红。
     */
    const s = state();
    s.setPageKey('ep:341218', 1);
    s.setBvid('BV1Xy4y1v7Mj');

    s.setPageKey('ep:341219', 1);

    const v = s.view();
    expect(v?.pageKey).toBe('ep:341219');
    expect(v?.bvid).toBeUndefined();
    expect(v?.bvid, '"" 会被读成"确定没有"，与"还没读到"不同').not.toBe('');
  });
});

describe('setBvid：写序（反例钉住"先 bvid 后 key"是错的）', () => {
  it('★ 先 setBvid 后 setPageKey → 新 bvid 被清掉（所以写序必须固定）', () => {
    /**
     * 这条断言的是**错误顺序的后果**，而不是"我们这样做"。
     *
     * `content.ts` 里 `pgc-ep-identity` / `pgc-playview-stream` 两个分支
     * 都写成"先 key 后 bvid"。谁把它改成"先 bvid 后 key"，
     * 换集后 BV 就永久停在「读取中」—— 而这里先钉住那个形状，
     * 让"顺序反了会怎样"变成可读的证据，不靠注释里的口头约定。
     */
    const s = state();
    s.setPageKey('ep:341218', 1);
    s.setBvid('BV1Xy4y1v7Mj');

    // 错误顺序：先 bvid 后 key
    s.setBvid('BV1Lv41147sE');
    s.setPageKey('ep:341219', 1);

    expect(s.view()?.pageKey).toBe('ep:341219');
    expect(s.view()?.bvid, '错误的写序会把新 bvid 清掉').toBeUndefined();
  });

  it('key 未变时 setBvid 不会被清（同一集重复上报是幂等的）', () => {
    const s = state();
    s.setPageKey('ep:341219', 1);
    s.setBvid('BV1Lv41147sE');

    s.setPageKey('ep:341219', 1); // 早退，不清任何东西
    expect(s.view()?.bvid).toBe('BV1Lv41147sE');
  });
});

describe('setBvid：与既有字段互不干扰', () => {
  it('写 bvid 不动 pageKey / p', () => {
    const s = state();
    s.setPageKey('ep:341219', 1);
    s.setBvid('BV1Lv41147sE');

    const v = s.view();
    expect(v?.pageKey).toBe('ep:341219');
    expect(v?.p).toBe(1);
  });

  it('setBvid 会 touch（updatedAt 前进）', () => {
    const clock = { t: 1000 };
    const s = state(clock);
    s.setPageKey('ep:341219', 1);
    clock.t = 2000;
    s.setBvid('BV1Lv41147sE');
    expect(s.view()?.updatedAt).toBe(2000);
  });

  it('还没报到（pageKey 为空）时 view() 恒为 null —— bvid 也读不到', () => {
    /**
     * `view()` 的第一行是 `if (!this.pageKey) return null`。
     * 所以"有 bvid 但没有 pageKey"这个组合**不会**漏到界面上去
     * （`content.ts` 里 `setBvid` 排在 `applySsr` 之后正是为了让 pageKey 先成立）。
     */
    const s = state();
    s.setBvid('BV1Lv41147sE');
    expect(s.view()).toBeNull();
  });
});
