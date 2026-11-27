/**
 * 诊断路由表的测试（S3.4）
 *
 * 守三件事：
 *   1. 诊断消息都能被路由到（加新消息时忘了登记会红）
 *   2. **有状态写入的消息不许进表**（表的前提是"纯诊断"）
 *   3. 非诊断类型返回 null，让调用方继续走别的分支
 */
import { describe, expect, it } from 'vitest';

import {
  DIAGNOSTIC_ROUTES,
  describeDiagnostic,
  isDiagnosticType,
} from '@/src/content/isolated/diagnostic-routes';

describe('诊断路由表（S3.4 下沉后新增覆盖）', () => {
  describe('八条诊断消息都能路由', () => {
    it('patch / sb-ok / sb-error / codec / req / pgc / festival / pcdn-probe 全部在内', () => {
      expect(Object.keys(DIAGNOSTIC_ROUTES).sort()).toEqual([
        'codec',
        'festival',
        'patch',
        'pcdn-probe',
        'pgc',
        'req',
        'sb-error',
        'sb-ok',
      ]);
    });

    it.each([
      ['patch', { path: '/x/vip' }, '已改写会员状态响应: /x/vip'],
      [
        'sb-ok',
        { kind: 'video', mime: 'video/mp4', buffered: 5 },
        '视频轨装载成功: video/mp4 (缓冲 5s)',
      ],
      ['sb-error', { kind: 'audio', mime: 'audio/mp4' }, '音轨装载失败: audio/mp4'],
      ['codec', { kind: 'audio', from: 'sb', mime: 'audio/mp4' }, '音频编码(sb): audio/mp4'],
      [
        'req',
        { method: 'GET', url: 'https://e.com/p?cid=1' },
        'playurl 请求出现: GET https://e.com/p',
      ],
      ['pgc', { stage: 'cfg', detail: 'ok' }, '[PGC] cfg ok'],
      ['festival', { stage: 'resp', detail: 'code=0' }, '[活动页] resp code=0'],
      /**
       * `pcdn-probe`（2026-11-23 取证埋点）走的是**同一张表**：
       * 它不写任何状态，只是拼一行文案，所以符合"纯诊断"的前提。
       */
      [
        'pcdn-probe',
        { stage: 'swap-dash', ready: true, ran: true, rewritten: 3, leftDash: 0 },
        '[PCDN探针] swap-dash 闸门=通 过滤=跑过 改=3 代理=0 保底=0 剩 dash=0 durl=0 durls=0',
      ],
    ])('%s 产出正确文案', (type, payload, expected) => {
      expect(describeDiagnostic({ type, ...payload })).toBe(expected);
    });
  });

  describe('有状态写入的消息不许进表', () => {
    /**
     * 这条是表的前提。`ssr-playinfo` 写 pageState、`hdr` 写 badgeState、
     * `playurl-tracks` 写 badgeState —— 它们一旦混进来，
     * "这张表只管纯诊断"的承诺就破了，后续改动会重新变得不可预测。
     */
    it.each([
      'hello',
      'ready',
      'ssr-playinfo',
      'playurl-raw',
      'pgc-playview-stream',
      /**
       * `pgc-ep-identity`（2026-11-23，PLAN §3-C）：**有状态写入**消息
       * （`pageState.setPageKey()` + `setBvid()`），所以必须留在这张名单里。
       *
       * 为什么这条要单独钉：它是一条**新增**的 MAIN → ISOLATED 消息，
       * 而 `check-messages.mjs` 只对账 background ↔ content 的字面量，
       * **管不到**这个通道。一旦有人"顺手"把它登记进诊断路由表，
       * 它就会在 `listenMainWorld()` 末尾被当成纯诊断 —— 而真正的
       * 接收分支在上面已经 `return` 了，表现是"看起来登记了、其实两处都不对"。
       */
      'pgc-ep-identity',
      'playurl-tracks',
      'hdr',
    ])('%s 不在诊断表里', (type) => {
      expect(isDiagnosticType(type)).toBe(false);
      expect(describeDiagnostic({ type })).toBeNull();
    });
  });

  describe('非诊断类型返回 null（让调用方继续走别的分支）', () => {
    it('未知类型', () => {
      expect(isDiagnosticType('nope')).toBe(false);
      expect(describeDiagnostic({ type: 'nope' })).toBeNull();
    });

    it('type 缺失或非字符串', () => {
      expect(isDiagnosticType(undefined)).toBe(false);
      expect(describeDiagnostic({})).toBeNull();
    });

    it('原型链上的键不算（Object.hasOwn 而非 in）', () => {
      // 用 `in` 的话 'toString' 会被判成诊断类型
      expect(isDiagnosticType('toString')).toBe(false);
      expect(isDiagnosticType('constructor')).toBe(false);
    });
  });
});
