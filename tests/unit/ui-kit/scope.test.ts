/**
 * `scopeKitTokensForShadow` / `stripCssComments`（`src/ui-kit/scope.ts`）单测。
 *
 * 守什么：`--mui-*` 的 `:root` 形态与 `--pluma-*` 不同，必须单独重写；
 * 重写后能直接塞进 closed shadow root 的 `<style>`。
 *
 * 反向验证（改回旧行为必红）：
 * - 把 dark 重写改回 `:root[data-theme='dark']` → 「深色块重写」用例必红；
 * - 删 `:root {` → `:host {` 重写 → 「无 :root 残留」用例必红；
 * - 删 `:root[data-motion='off']` 重写 → 「motion 关」用例必红。
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { scopeKitTokensForShadow, stripCssComments } from '../../../src/ui-kit/scope';

const TOKENS_CSS = readFileSync(join(process.cwd(), 'src/ui-kit/tokens.css'), 'utf8');

describe('scopeKitTokensForShadow：MIUIX 令牌 → shadow 作用域', () => {
  const scoped = scopeKitTokensForShadow(TOKENS_CSS);

  it('先剥注释：结果里没有 /* */（注释里的 :root 不会残留）', () => {
    expect(scoped).not.toContain('/*');
    expect(scoped).not.toContain('*/');
    expect(TOKENS_CSS).toContain('/*'); // 原文确实有注释（防止测试自我证明）
  });

  it("无 :root 残留；浅色块重写为 :host, [data-theme='light']", () => {
    expect(scoped).not.toContain(':root');
    expect(scoped).toContain(":host, [data-theme='light'] {");
  });

  it("深色块重写为 :host([data-theme='dark']), [data-theme='dark'] 且写在浅色块之后", () => {
    expect(scoped).toContain(":host([data-theme='dark']), [data-theme='dark'] {");
    expect(scoped).not.toContain(":root[data-theme='dark']");
    const lightAt = scoped.indexOf(":host, [data-theme='light']");
    const darkAt = scoped.indexOf(":host([data-theme='dark'])");
    expect(lightAt).toBeGreaterThan(-1);
    expect(darkAt).toBeGreaterThan(lightAt);
  });

  it('无主题 :root { 全部重写为 :host {（含 @media reduced-motion 块里的缩进版）', () => {
    expect(scoped).toMatch(/^:host \{$/m);
    expect(scoped).toContain('  :host {');
    expect(scoped).toContain('@media (prefers-reduced-motion: reduce)');
    expect(scoped).not.toContain(':root');
  });

  it(":root[data-motion='off'] 重写为 :host([data-motion='off'])（与 host.dataset.motion 对齐）", () => {
    expect(scoped).toContain(":host([data-motion='off']) {");
    expect(scoped).toContain('--mui-dur-fast: 0ms;');
  });

  it('保留 MIUIX 令牌值（浅 / 深两套）', () => {
    expect(scoped).toContain('--mui-color-primary: #3482ff;');
    expect(scoped).toContain('--mui-color-primary: #277af7;');
    expect(scoped).toContain('--mui-mat-glass-bg: rgba(255, 255, 255, 0.62);');
    expect(scoped).toContain('--mui-mat-glass-bg: rgba(36, 36, 36, 0.66);');
  });

  it('不含 html[ 选择器 / 样张素材色 / --pv-*（fx 回退块与样张在 preview-tokens.css，不进 shadow）', () => {
    expect(scoped).not.toContain('html[');
    expect(scoped).not.toContain('--mui-mat-sample-');
    expect(scoped).not.toContain('--pv-');
  });

  it('幂等：已重写文本再过一次不变', () => {
    expect(scopeKitTokensForShadow(scoped)).toBe(scoped);
  });

  it('空串 / 非字符串 → 空串（不抛）', () => {
    expect(scopeKitTokensForShadow('')).toBe('');
    expect(scopeKitTokensForShadow(undefined as unknown as string)).toBe('');
    expect(stripCssComments('')).toBe('');
    expect(stripCssComments('a { /* x */ color: red; }')).toBe('a {  color: red; }');
  });
});
