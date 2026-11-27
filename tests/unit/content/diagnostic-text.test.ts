/**
 * 主世界诊断文案的测试（S3.4）
 *
 * 这些文案不是给用户看的，是**排查时唯一的线索**。
 * 2026-10-28 那次真机坑就是"诊断页一行 PGC 日志都没有" ——
 * 文案里少了 `stage` / `mime` / `path`，那条线索就断了。
 *
 * 抽成纯函数之前，这 6 条分支**没有任何测试**。
 */
import { describe, expect, it } from 'vitest';

import {
  describeCodec,
  describeFestivalStage,
  describePatch,
  describePcdnProbe,
  describePgcStage,
  describeRequest,
  describeSourceBuffer,
} from '@/src/content/isolated/diagnostic-text';

describe('诊断文案（S3.4 下沉后新增覆盖）', () => {
  describe('describePatch', () => {
    it('带出被改写的路径', () => {
      expect(describePatch({ path: '/x/vip/webschool' })).toBe(
        '已改写会员状态响应: /x/vip/webschool',
      );
    });

    it('路径缺失时用 ? 占位，不抛', () => {
      expect(describePatch({})).toBe('已改写会员状态响应: ?');
    });
  });

  describe('describeSourceBuffer', () => {
    it('成功时带 mime 与缓冲秒数', () => {
      expect(
        describeSourceBuffer(true, {
          kind: 'video',
          mime: 'video/mp4; codecs="avc1"',
          buffered: 12.7,
        }),
      ).toBe('视频轨装载成功: video/mp4; codecs="avc1" (缓冲 13s)');
    });

    it('buffered 取整（12.7 → 13，不保留小数）', () => {
      expect(describeSourceBuffer(true, { kind: 'video', buffered: 12.7 })).toContain('缓冲 13s');
      expect(describeSourceBuffer(true, { kind: 'video', buffered: 0.4 })).toContain('缓冲 0s');
    });

    it('失败时只说失败，不提缓冲（没有意义）', () => {
      const out = describeSourceBuffer(false, { kind: 'audio', mime: 'audio/mp4' });
      expect(out).toBe('音轨装载失败: audio/mp4');
      expect(out).not.toContain('缓冲');
    });

    it('kind 不是 video 时归为音轨（含 kind 缺失）', () => {
      expect(describeSourceBuffer(true, { kind: 'audio' })).toContain('音轨');
      expect(describeSourceBuffer(true, {})).toContain('音轨');
    });
  });

  describe('describeCodec', () => {
    it('音频与视频分别标出来', () => {
      expect(describeCodec({ kind: 'audio', from: 'sb', mime: 'audio/mp4' })).toBe(
        '音频编码(sb): audio/mp4',
      );
      expect(describeCodec({ kind: 'video', from: 'sb', mime: 'video/mp4' })).toBe(
        '视频编码(sb): video/mp4',
      );
    });

    it('缺失字段用 ? 占位', () => {
      expect(describeCodec({})).toBe('视频编码(?): ?');
    });
  });

  describe('describeRequest', () => {
    it('只保留路径，丢掉 query（日志不该带页面数据）', () => {
      const out = describeRequest({
        method: 'GET',
        url: 'https://api.bilibili.com/x/player/playurl?cid=123&avid=456&qn=80',
      });
      expect(out).toBe('playurl 请求出现: GET https://api.bilibili.com/x/player/playurl');
      expect(out).not.toContain('cid=');
      expect(out).not.toContain('123');
    });

    it('method 缺失时默认 GET', () => {
      expect(describeRequest({ url: 'https://e.com/p' })).toBe(
        'playurl 请求出现: GET https://e.com/p',
      );
    });
  });

  describe('describePgcStage', () => {
    it('带出阶段与细节', () => {
      expect(describePgcStage({ stage: 'patch', detail: 'cid=1 注入成功' })).toBe(
        '[PGC] patch cid=1 注入成功',
      );
    });

    it('末尾不留空白（detail 为空时 trim 掉）', () => {
      expect(describePgcStage({ stage: 'cfg' })).toBe('[PGC] cfg');
    });

    it('阶段缺失用 ? 占位', () => {
      expect(describePgcStage({})).toBe('[PGC] ?');
    });
  });

  describe('describeFestivalStage（活动页埋点进日志）', () => {
    it('带出阶段与脱敏细节（响应码 / 首波来源 / 超时计数）', () => {
      expect(describeFestivalStage({ stage: 'resp', detail: 'code=0' })).toBe(
        '[活动页] resp code=0',
      );
      expect(describeFestivalStage({ stage: 'firstWave', detail: 'ours' })).toBe(
        '[活动页] firstWave ours',
      );
      expect(describeFestivalStage({ stage: 'gate-timeout', detail: 'n=1' })).toBe(
        '[活动页] gate-timeout n=1',
      );
    });

    it('detail 为空时 trim 掉尾部空白，stage 缺失用 ? 占位', () => {
      expect(describeFestivalStage({ stage: 'resp' })).toBe('[活动页] resp');
      expect(describeFestivalStage({})).toBe('[活动页] ?');
    });

    it('只输出固定前缀 + stage + detail，不引入路径 / URL 格式', () => {
      const out = describeFestivalStage({ stage: 'resp', detail: 'code=-400' });
      expect(out).toBe('[活动页] resp code=-400');
      expect(out).toMatch(/^\[活动页\] /);
      expect(out).not.toContain('http');
      // detail 不含 URL 的上游保证在 main-world.js 的 festivalPost()，此处只核对文案模板。
    });
  });

  /**
   * `pcdn-probe`（2026-11-23 取证埋点）
   *
   * 这条文案**本身就是一个判据**：它把「闸门通不通 / 过滤跑没跑 / 还剩几条」
   * 三个互相独立的数写在一行里，用来分开三种长得一样的病因。
   *
   * 所以测试的重点不是"格式好看"，而是**三个数必须都出现且不许互相顶替** ——
   * 少写一个，真机上就又回到"看起来像没过滤"那个死胡同。
   */
  describe('describePcdnProbe（PGC 换流出口的过滤实况）', () => {
    it('闸门通且过滤跑过：三个数都带出来', () => {
      const out = describePcdnProbe({
        stage: 'swap-dash',
        ready: true,
        ran: true,
        rewritten: 17,
        proxied: 0,
        fallbackKept: 0,
        leftDash: 0,
        leftDurl: 0,
        leftDurls: 0,
      });
      expect(out).toContain('swap-dash');
      expect(out).toContain('闸门=通');
      expect(out).toContain('过滤=跑过');
      expect(out).toContain('改=17');
      expect(out).toContain('剩 dash=0 durl=0 durls=0');
    });

    /**
     * ⚠️ 这条是本轮 bug 的核心形态：闸门通、但**没跑过滤**，且交给播放器的
     * 那份容器里还剩 PCDN 候选 —— 界面显示「已开」，时间轴却出现 P2P。
     * 文案必须让这个组合一眼可辨（`闸门=通` 与 `过滤=没跑` 同屏出现）。
     */
    it('闸门通却没跑过滤：两个状态必须同屏可见（不许合并成一个"未过滤"）', () => {
      const out = describePcdnProbe({
        stage: 'early-not-truncated',
        ready: true,
        ran: false,
        leftDash: 4,
      });
      expect(out).toContain('闸门=通');
      expect(out).toContain('过滤=没跑');
      expect(out).toContain('剩 dash=4');
    });

    it('过滤跑过但还剩候选（durl 形态：filterDashOf 不碰 durl）', () => {
      const out = describePcdnProbe({
        stage: 'swap-durl',
        ready: true,
        ran: true,
        rewritten: 6,
        leftDurl: 11,
      });
      expect(out).toContain('过滤=跑过');
      expect(out).toContain('剩 dash=0 durl=11 durls=0');
    });

    /**
     * **三态纪律（硬约定 22）**：`ready === null` 是「本次没判」，
     * **不是**「没就绪」。主世界前三个出口拿不到 `video_info`，只能发 `null`。
     * 把它渲染成 `未开` 就是"把不知道画成没有"，下一个排查的人会去查配置下发，
     * 而真相是那条响应根本没有流。
     */
    it('ready=null 渲染成「未判」，绝不许画成「未开」', () => {
      const out = describePcdnProbe({ stage: 'early-no-data', ready: null });
      expect(out).toContain('闸门=未判');
      expect(out).not.toContain('闸门=未开');
      expect(out).not.toContain('闸门=通');
    });

    it('ready=false 才渲染成「未开」', () => {
      const out = describePcdnProbe({ stage: 'early-no-cid', ready: false, ran: false });
      expect(out).toContain('闸门=未开');
      expect(out).not.toContain('未判');
    });

    it('字段缺失 / 非有限数一律收敛成 0，不出现 NaN 或 undefined', () => {
      const out = describePcdnProbe({});
      expect(out).not.toContain('NaN');
      expect(out).not.toContain('undefined');
      expect(out).toContain('[PCDN探针] ?');
      expect(out).toContain('剩 dash=0 durl=0 durls=0');
      expect(describePcdnProbe({ stage: 'x', rewritten: Number.NaN })).not.toContain('NaN');
    });

    /**
     * 写入侧纪律：载荷里本来就没有 URL（主世界只发枚举/计数），
     * 文案也**不许**自己拼出 http 之类的东西 —— 这行日志会被用户截图贴出去。
     */
    it('绝不输出 URL 形态的内容', () => {
      const out = describePcdnProbe({ stage: 'swap-dash', ready: true, ran: true, leftDash: 3 });
      expect(out).not.toContain('http');
      expect(out).not.toContain('.cn');
      expect(out).not.toContain('.com');
    });
  });
});
