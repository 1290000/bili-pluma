/**
 * `cleanLocation` / `readLocationFromData` 的全分支单测（纯函数，Node 环境）。
 *
 * 覆盖范围对应文件头列出的处理顺序，每条都是真实可能出现的输入形态。
 */

import { describe, expect, it } from 'vitest';

import { cleanLocation, readLocationFromData } from '../../../src/content/comment-ip/core';

describe('cleanLocation —— 清洗 reply_control.location', () => {
  it('剥掉「IP属地：」全角冒号前缀', () => {
    expect(cleanLocation('IP属地：四川')).toBe('四川');
  });

  it('剥掉半角冒号的「IP属地:」前缀', () => {
    expect(cleanLocation('IP属地:江苏')).toBe('江苏');
  });

  it('前缀带前后空格也能剥干净', () => {
    expect(cleanLocation('  IP属地 ：  重庆  ')).toBe('重庆');
  });

  it('已经是纯地名（无前缀）原样返回', () => {
    expect(cleanLocation('广东')).toBe('广东');
  });

  it('非字符串一律 null（数字 / 对象 / null / undefined / 布尔）', () => {
    expect(cleanLocation(123)).toBeNull();
    expect(cleanLocation({ location: '四川' })).toBeNull();
    expect(cleanLocation(null)).toBeNull();
    expect(cleanLocation(undefined)).toBeNull();
    expect(cleanLocation(true)).toBeNull();
    expect(cleanLocation(['四川'])).toBeNull();
  });

  it('空串 / 纯空白 → null', () => {
    expect(cleanLocation('')).toBeNull();
    expect(cleanLocation('   ')).toBeNull();
  });

  it('只剩前缀（去前缀后为空）→ null', () => {
    expect(cleanLocation('IP属地：')).toBeNull();
    expect(cleanLocation('IP属地：   ')).toBeNull();
  });

  it('长度超过 24 → null（结构漂移防御）', () => {
    const tooLong = '四'.repeat(25);
    expect(cleanLocation(tooLong)).toBeNull();
    // 恰好 24 仍保留
    const okLen = '四'.repeat(24);
    expect(cleanLocation(okLen)).toBe(okLen);
  });
});

describe('readLocationFromData —— 从组件 __data 里读 location', () => {
  it('正常形状：reply_control.location 存在', () => {
    expect(readLocationFromData({ reply_control: { location: 'IP属地：四川' } })).toBe('四川');
  });

  it('缺 reply_control → null', () => {
    expect(readLocationFromData({ rpid: 1 })).toBeNull();
  });

  it('有 reply_control 但缺 location → null', () => {
    expect(readLocationFromData({ reply_control: {} })).toBeNull();
  });

  it('data 本身是 null / undefined / 非对象 → null', () => {
    expect(readLocationFromData(null)).toBeNull();
    expect(readLocationFromData(undefined)).toBeNull();
    expect(readLocationFromData(42)).toBeNull();
  });
});
