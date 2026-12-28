/**
 * 视频详情页美化 CSS 生成单测（ADR 0059）。
 *
 * 覆盖：
 * - 复用首页规格：作用域 tokens / 根变量 / 网格断点 / 壁纸 + `#app` 表面 / 卡片令牌；
 * - 页面布局：原 header 隐藏 + `#mirror-vdcon` 全宽 gutter + 左栏弹性 / 右栏 350 + 播放器外壳 16:9；
 * - 组件重构：标题 / 元信息 / 工具栏胶囊 / 简介玻璃卡 + 标签 / 创作团队 / 单 UP 信息卡 /
 *   视频选集（含分 P）/ 弹幕列表 / 接下来播放（推荐卡 / 自动连播开关 / 展开）/ 评论区变量重映射 /
 *   右下角悬浮栏玻璃；
 * - 柔光玻璃克制：页面级只有悬浮栏 3 个按钮带 `backdrop-filter`；静态表面 tint 无 blur；
 * - 硬约束：无 hex / rgb / hsl 字面量、无 `url(`、无 `:host` / `:root`、不选择播放器内部
 *   （`.bpx-player-*` / `video`）、`!important` 白名单、motion / hoverFx / 回退。
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { scopeTokensCss } from '../../../../src/content/home-beautify/css';
import { ROOT_ATTR } from '../../../../src/content/home-beautify/selectors';
import { buildVideoBeautifyCss } from '../../../../src/content/home-beautify/video-css';
import {
  HOME_BEAUTIFY_DEFAULTS,
  type HomeBeautifySettings,
} from '../../../../src/shared/types/home-beautify';

const TOKENS_CSS = readFileSync(join(process.cwd(), 'src/design/tokens.css'), 'utf8');
const SCOPED_TOKENS = scopeTokensCss(TOKENS_CSS);
const SCOPE = `html[${ROOT_ATTR}='on']`;

function settings(overrides: Partial<HomeBeautifySettings> = {}): HomeBeautifySettings {
  return { ...HOME_BEAUTIFY_DEFAULTS, ...overrides };
}

function build(overrides: Partial<HomeBeautifySettings> = {}): string {
  return buildVideoBeautifyCss(settings(overrides), { tokensCss: TOKENS_CSS });
}

function rulesOf(css: string): string {
  return css.slice(SCOPED_TOKENS.length);
}

function buildRules(overrides: Partial<HomeBeautifySettings> = {}): string {
  return rulesOf(build(overrides));
}

function blockOf(rules: string, selector: string): string {
  const start = rules.indexOf(`${selector} {`);
  if (start === -1) return '';
  const end = rules.indexOf('}', start);
  return rules.slice(start, end === -1 ? undefined : end);
}

describe('视频页美化：作用域 / 结构', () => {
  it('以作用域 tokens 开头；全部规则挂在根属性下；无 hex / rgb / hsl / url( / :root / :host', () => {
    const css = build();
    const rules = buildRules();
    expect(css.startsWith(SCOPED_TOKENS)).toBe(true);
    expect(rules).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(rules).not.toMatch(/\brgba?\s*\(/);
    expect(rules).not.toMatch(/\bhsla?\s*\(/);
    expect(css).not.toContain('url(');
    expect(css).not.toContain(':host');
    expect(css).not.toContain(':root');
    const unscoped = rules
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => /^[.#]/.test(line));
    expect(unscoped).toEqual([]);
  });

  it('隐藏原 mini header；#app 顶部 76 + 壁纸复用首页；body 底色清透明（压过 inline）', () => {
    const rules = buildRules();
    const hide = blockOf(rules, `${SCOPE} #biliMainHeader,\n${SCOPE} .bili-header`);
    expect(hide).toContain('display: none !important;');
    expect(rules).toContain(`${SCOPE} #app {\n  padding-top: 76px;`);
    expect(rules).toContain('background-image: var(--pluma-home-wallpaper-gradient);');
    expect(rules).toContain('background-color: transparent !important;');
  });

  it('布局：全宽 gutter + 左栏弹性 + 右栏 350 + 播放器外壳 16:9（不碰播放器内部）', () => {
    const rules = buildRules();
    const page = `${SCOPE} #mirror-vdcon`;
    const root = blockOf(rules, page);
    expect(root).toContain('width: 100%;');
    expect(root).toContain('max-width: none;');
    expect(root).toContain('padding: 0 var(--pluma-home-gutter);');
    expect(root).toContain('gap: 24px;');
    const left = blockOf(rules, `${page} .left-container`);
    expect(left).toContain('flex: 1 1 auto;');
    expect(left).toContain('width: auto;');
    expect(left).toContain('min-width: 0;');
    const right = blockOf(rules, `${page} .right-container`);
    expect(right).toContain('flex: 0 0 350px;');
    expect(right).toContain('margin-left: 0;');
    const wrap = blockOf(rules, `${page} #playerWrap`);
    expect(wrap).toContain('aspect-ratio: 16 / 9;');
    expect(wrap).toContain('border-radius: var(--pluma-home-card-radius);');
    expect(wrap).toContain('overflow: hidden;');
    expect(wrap).toContain('box-shadow: var(--pluma-home-card-edge), var(--pluma-elevation-glow);');
    const player = blockOf(rules, `${page} #bilibili-player`);
    expect(player).toContain('width: 100%;');
    expect(player).toContain('height: 100%;');
    // 不选择播放器内部节点（.bpx-player-* / video）——唯一例外是弹幕发送栏（2026-12-27 用户要求）
    const allowed = new Set([
      // 发送栏全屏判据容器（`:not([data-screen="web"]):not([data-screen="full"])`）
      '.bpx-player-container',
      '.bpx-player-sending-area',
      '.bpx-player-sending-bar',
      '.bpx-player-video-info',
      '.bpx-player-video-info-online',
      '.bpx-player-video-inputbar',
      '.bpx-player-dm-input',
      '.bpx-player-dm-hint',
      '.bpx-player-dm-btn-send',
      '.bpx-player-dm-switch',
      '.bpx-player-dm-setting',
    ]);
    const bpx = [...rules.matchAll(/\.bpx-player-[a-z0-9-]+/g)].map((m) => m[0]);
    expect(bpx.length, '弹幕发送栏规则应存在').toBeGreaterThan(0);
    for (const selector of bpx) {
      expect(allowed.has(selector), `未登记的播放器内部选择器 ${selector}`).toBe(true);
    }
    expect(rules).not.toMatch(/(^|\s)video(\s|,|\{)/);
  });

  it('弹幕发送栏：白玻璃（74% 卡面 + backdrop blur）+ 发丝线，输入框 pill + 强调胶囊发送钮；全屏 / 网页全屏不应用（恢复原样式）', () => {
    const rules = buildRules();
    // 发送栏美化只在非全屏（data-screen 非 web/full）生效；全屏后 B站 原样式接管
    const normal = `${SCOPE} #mirror-vdcon #playerWrap .bpx-player-container:not([data-screen="web"]):not([data-screen="full"])`;
    const bar = blockOf(rules, `${normal} .bpx-player-sending-bar`);
    expect(bar).toContain(
      'background: color-mix(in srgb, var(--pluma-home-card-bg) 74%, transparent) !important;',
    );
    expect(bar).toContain('-webkit-backdrop-filter: var(--pluma-home-glass-filter);');
    expect(bar).toContain('backdrop-filter: var(--pluma-home-glass-filter);');
    expect(bar).toContain('box-shadow: inset 0 1px 0 var(--pluma-line);');
    const input = blockOf(rules, `${normal} .bpx-player-video-inputbar`);
    expect(input).toContain(
      'background: color-mix(in srgb, var(--pluma-home-page-surface) 82%, transparent) !important;',
    );
    expect(input).toContain('border-radius: var(--pluma-radius-pill) !important;');
    const send = blockOf(
      rules,
      `${normal} .bpx-player-sending-bar .bpx-player-dm-btn-send .bui-area`,
    );
    expect(send).toContain('background: var(--pluma-home-accent-fill) !important;');
    expect(send).toContain('border-radius: var(--pluma-radius-pill) !important;');
    // 不允许存在不带 :not 限定的发送栏规则（否则全屏时白玻璃仍会覆盖成白色遮罩）
    expect(rules).not.toContain(`${SCOPE} #mirror-vdcon #playerWrap .bpx-player-sending-bar {`);
    expect(rules).not.toContain(`${SCOPE} #mirror-vdcon #playerWrap .bpx-player-video-inputbar {`);
  });
});

describe('视频页美化：组件（MIUIX OS4）', () => {
  it('标题 / 元信息：22/600 标题 + meta 色元信息行 + 16px 图标', () => {
    const rules = buildRules();
    const title = blockOf(
      rules,
      `${SCOPE} #mirror-vdcon .left-container .video-info-title h1.video-title`,
    );
    expect(title).toContain('color: var(--pluma-home-card-title);');
    expect(title).toContain('font-size: 22px;');
    expect(title).toContain('font-weight: 600;');
    const meta = blockOf(
      rules,
      `${SCOPE} #mirror-vdcon .left-container .video-info-meta .video-info-detail-list`,
    );
    expect(meta).toContain('display: flex;');
    expect(meta).toContain('flex-wrap: wrap;');
    expect(meta).toContain('gap: 6px 16px;');
    expect(meta).toContain('color: var(--pluma-home-card-meta);');
    expect(
      blockOf(rules, `${SCOPE} #mirror-vdcon .left-container .video-info-meta .item svg`),
    ).toContain('width: 16px;');
  });

  it('工具栏：玻璃胶囊 chip（左主操作 + 右次操作）+ hover / on 软强调 + 更多下拉玻璃', () => {
    const rules = buildRules();
    const item = `${SCOPE} #mirror-vdcon :is(.video-toolbar-left-item, .video-toolbar-right > .video-toolbar-right-item)`;
    const chip = blockOf(rules, item);
    expect(chip).toContain('height: 36px;');
    expect(chip).toContain('border-radius: var(--pluma-radius-pill);');
    expect(chip).toContain('background: var(--pluma-home-card-bg);');
    expect(chip).toContain('box-shadow: var(--pluma-home-card-edge);');
    const hover = blockOf(rules, `${item}:hover,\n${item}.on`);
    expect(hover).toContain('background: var(--pluma-home-accent-soft);');
    expect(hover).toContain('color: var(--pluma-home-accent-soft-text);');
    expect(blockOf(rules, `${item} .video-toolbar-item-icon`)).toContain('width: 20px;');
    const pop = blockOf(rules, `${SCOPE} .video-tool-more-popover`);
    expect(pop).toContain('border-radius: var(--pluma-radius-float);');
    expect(pop).toContain('background: var(--pluma-home-card-bg);');
  });

  it('简介玻璃卡 + @提及强调色 + 展开按钮；标签 chip（BGM 软强调）', () => {
    const rules = buildRules();
    const desc = blockOf(
      rules,
      `${SCOPE} #mirror-vdcon .left-container #v_desc.video-desc-container`,
    );
    expect(desc).toContain('padding: 14px 16px;');
    expect(desc).toContain('border-radius: var(--pluma-home-card-radius);');
    expect(desc).toContain('background: var(--pluma-home-card-bg);');
    expect(desc).toContain('box-shadow: var(--pluma-home-card-edge), var(--pluma-elevation-glow);');
    expect(
      blockOf(
        rules,
        `${SCOPE} #mirror-vdcon .left-container #v_desc.video-desc-container .basic-desc-info a`,
      ),
    ).toContain('color: var(--pluma-home-accent-soft-text);');
    expect(
      blockOf(
        rules,
        `${SCOPE} #mirror-vdcon .left-container #v_desc.video-desc-container .toggle-btn`,
      ),
    ).toContain('color: var(--pluma-home-accent-soft-text);');
    const tag = blockOf(rules, `${SCOPE} #mirror-vdcon .left-container .tag-panel .tag-link`);
    expect(tag).toContain('height: 28px;');
    expect(tag).toContain('border-radius: var(--pluma-radius-pill);');
    expect(tag).toContain('background: var(--pluma-home-card-bg);');
    expect(
      blockOf(rules, `${SCOPE} #mirror-vdcon .left-container .video-tag-container .bgm-link`),
    ).toContain('background: var(--pluma-home-accent-soft);');
  });

  it('创作团队：玻璃卡 + 4 列成员卡 + 名字压回标题色（inline 粉色 !important）+ 防溢出 + 折叠箭头不贴右', () => {
    const rules = buildRules();
    const up = `${SCOPE} #mirror-vdcon .right-container .up-panel-container`;
    const card = blockOf(rules, `${up} .members-info-container`);
    expect(card).toContain('border-radius: var(--pluma-home-card-radius);');
    expect(card).toContain('background: var(--pluma-home-card-bg);');
    const header = blockOf(rules, `${up} .membersinfo-normal .header`);
    expect(header).toContain('background: transparent;');
    expect(header).toContain('font-weight: 600;');
    const fold = blockOf(rules, `${up} .fold-btn`);
    expect(fold).toContain('margin-left: 4px;');
    expect(fold).not.toContain('margin-left: auto;');
    const wrap = blockOf(rules, `${up} .membersinfo-upcard-wrap`);
    expect(wrap).toContain('width: 25%;');
    expect(wrap).toContain('min-width: 0;');
    const name = blockOf(rules, `${up} .staff-name`);
    expect(name).toContain('color: var(--pluma-home-card-title) !important;');
    expect(name).toContain('text-overflow: ellipsis;');
    expect(name).toContain('max-width: 100%;');
  });

  it('单 UP 信息卡：玻璃卡 + 名字 !important + 充电软强调 / 关注填充胶囊', () => {
    const rules = buildRules();
    const up = `${SCOPE} #mirror-vdcon .right-container .up-info-container`;
    const card = blockOf(rules, up);
    expect(card).toContain('padding: 12px;');
    expect(card).toContain('background: var(--pluma-home-card-bg);');
    expect(card).toContain('box-shadow: var(--pluma-home-card-edge), var(--pluma-elevation-glow);');
    const name = blockOf(rules, `${up} .up-name`);
    expect(name).toContain('color: var(--pluma-home-card-title) !important;');
    expect(name).toContain('font-weight: 600;');
    expect(blockOf(rules, `${up} .upinfo-btn-panel .new-charge-btn`)).toContain(
      'background: var(--pluma-home-accent-soft);',
    );
    expect(blockOf(rules, `${up} .upinfo-btn-panel .follow-btn`)).toContain(
      'background: var(--pluma-home-accent-fill-text);',
    );
    expect(blockOf(rules, `${up} .upinfo-btn-panel .follow-btn:not(.not-follow)`)).toContain(
      'background: var(--pluma-home-accent-soft);',
    );
  });

  it('视频选集：玻璃卡 + 订阅胶囊 + 条目 hover / active 软强调 + 分 P 按钮', () => {
    const rules = buildRules();
    const pod = `${SCOPE} #mirror-vdcon .right-container .video-pod`;
    const card = blockOf(rules, pod);
    expect(card).toContain('border-radius: var(--pluma-home-card-radius);');
    expect(card).toContain('background: var(--pluma-home-card-bg);');
    expect(
      blockOf(rules, `${pod} .video-pod__header .header-bottom .right .subscribe-btn`),
    ).toContain('background: var(--pluma-home-accent-soft);');
    expect(blockOf(rules, `${pod} .simple-base-item:hover`)).toContain(
      'background: var(--pluma-home-accent-soft);',
    );
    expect(blockOf(rules, `${pod} .simple-base-item.active .title`)).toContain(
      'color: var(--pluma-home-accent-soft-text);',
    );
    expect(blockOf(rules, `${pod} .video-pod__list.multip.grid .page.active`)).toContain(
      'background: var(--pluma-home-accent-fill-text);',
    );
  });

  it('弹幕列表：玻璃卡 + 透明折叠头 / 列表体 + 行 hover 软强调；隐藏态不留空隙', () => {
    const rules = buildRules();
    const dm = `${SCOPE} #mirror-vdcon .right-container .danmaku-box`;
    expect(rules).toContain(`${dm}:not(.overseas-hidden):not(.outslide-player) {`);
    expect(rules).toContain(`${dm}:has(.danmaku-wrap.hidden) {`);
    const wrap = blockOf(rules, `${dm} .danmaku-wrap`);
    expect(wrap).toContain('background: var(--pluma-home-card-bg);');
    expect(wrap).toContain('border-radius: var(--pluma-home-card-radius);');
    expect(blockOf(rules, `${dm} .bui-collapse-header`)).toContain('background: transparent;');
    expect(blockOf(rules, `${dm} .bui-collapse-body`)).toContain('background: transparent;');
    expect(blockOf(rules, `${dm} .dm-info-row:hover`)).toContain(
      'background: var(--pluma-home-accent-soft);',
    );
    expect(blockOf(rules, `${dm} .dm-info-dm`)).toContain('color: var(--pluma-home-card-title);');
  });

  it('接下来播放：标题 / 自动连播开关 / 推荐卡（固定两行标题 + 11px 时长 pill）/ 展开胶囊', () => {
    const rules = buildRules();
    const rec = `${SCOPE} #mirror-vdcon .right-container .recommend-list-v1`;
    expect(blockOf(rules, `${rec} .rec-title .title-txt`)).toContain('font-weight: 600;');
    const sw = blockOf(rules, `${rec} .continuous-btn .switch-btn`);
    expect(sw).toContain('width: 34px;');
    expect(sw).toContain('height: 20px;');
    expect(blockOf(rules, `${rec} .continuous-btn .switch-btn.on`)).toContain(
      'background: var(--pluma-home-accent-fill);',
    );
    expect(blockOf(rules, `${rec} .continuous-btn .switch-btn.on .switch-block`)).toContain(
      'left: 16px;',
    );
    const cardSel = `${SCOPE} #mirror-vdcon .right-container .video-page-card-small:not([data-pluma-ad='1'])`;
    const card = blockOf(rules, cardSel);
    expect(card).toContain('padding: 6px;');
    expect(card).toContain('border-radius: var(--pluma-home-card-radius);');
    expect(card).toContain('background: var(--pluma-home-card-bg);');
    expect(card).toContain('backdrop-filter: none;');
    const thumb = blockOf(rules, `${cardSel} .pic-box`);
    expect(thumb).toContain('width: 141px;');
    expect(thumb).toContain('height: 80px;');
    expect(thumb).toContain('border-radius: var(--pluma-home-cover-radius);');
    const title = blockOf(rules, `${cardSel} .info .title`);
    expect(title).toContain('height: 2.7em;');
    expect(title).toContain('font-size: 14px;');
    expect(title).toContain('-webkit-line-clamp: 2;');
    const duration = blockOf(rules, `${cardSel} .duration`);
    expect(duration).toContain('height: 18px;');
    expect(duration).toContain('border-radius: var(--pluma-radius-pill);');
    expect(duration).toContain('background: var(--pluma-home-badge-bg);');
    expect(blockOf(rules, `${rec} .rec-footer`)).toContain(
      'color: var(--pluma-home-accent-soft-text);',
    );
  });

  it('右下角悬浮栏：40×40 玻璃按钮（页面级唯一 blur）+ hover / on 软强调 + 图标 16', () => {
    const rules = buildRules();
    const nav = `${SCOPE} #mirror-vdcon .fixed-sidenav-storage`;
    const root = blockOf(rules, nav);
    expect(root).toContain('right: 16px;');
    expect(root).toContain('bottom: 24px;');
    expect(root).toContain('gap: 8px;');
    const item = blockOf(rules, `${SCOPE} #mirror-vdcon .fixed-sidenav-storage-item`);
    expect(item).toContain('width: 40px;');
    expect(item).toContain('height: 40px;');
    expect(item).toContain('border-radius: var(--pluma-radius-float);');
    expect(item).toContain('background: var(--pluma-home-card-bg);');
    expect(item).toContain('-webkit-backdrop-filter: var(--pluma-home-glass-filter);');
    expect(item).toContain('backdrop-filter: var(--pluma-home-glass-filter);');
    expect(
      blockOf(
        rules,
        `${SCOPE} #mirror-vdcon .fixed-sidenav-storage-item:hover,\n${SCOPE} #mirror-vdcon .fixed-sidenav-storage-item.on`,
      ),
    ).toContain('background: var(--pluma-home-accent-soft);');
    expect(
      blockOf(
        rules,
        `${SCOPE} #mirror-vdcon .fixed-sidenav-storage-item .fixed-sidenav-storage-item-icon`,
      ),
    ).toContain('width: 16px;');
  });

  it('评论区：玻璃卡 + 重映射 shadow 组件消费的 CSS 变量（文本 / 强调 / 分隔线 / 圆角 / 字号）', () => {
    const rules = buildRules();
    const comments = blockOf(rules, `${SCOPE} #commentapp`);
    expect(comments).toContain('padding: 16px 20px 4px;');
    expect(comments).toContain('border-radius: var(--pluma-home-card-radius);');
    expect(comments).toContain('background: var(--pluma-home-card-bg);');
    expect(comments).toContain('--text1: var(--pluma-home-card-title);');
    expect(comments).toContain('--text2: var(--pluma-home-card-meta);');
    expect(comments).toContain('--brand_blue: var(--pluma-home-accent-fill-text);');
    expect(comments).toContain('--brand_blue_rgb: var(--pluma-home-accent-fill-rgb);');
    expect(comments).toContain('--brand_blue_thin: var(--pluma-home-accent-soft);');
    expect(comments).toContain('--brand_pink: var(--pluma-home-accent-soft-text);');
    expect(comments).toContain('--brand_pink_thin: var(--pluma-home-accent-soft);');
    expect(comments).toContain('--graph_bg_thick: var(--pluma-line);');
    expect(comments).toContain('--line_regular: var(--pluma-line);');
    expect(comments).toContain('--bili-comments-font-size-title: 18px;');
    expect(comments).toContain('--bili-comments-font-size-content: 15px;');
    expect(comments).toContain('--bili-comment-picutres-border-radius: 12px;');
  });

  it('柔光玻璃克制：页面级 backdrop-filter 只有发送栏、悬浮栏与瞬态弹层（标题展开 / 收藏夹弹窗 / UP 主悬浮卡）；其余表面无 blur', () => {
    const rules = buildRules();
    const blur = rules
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.startsWith('backdrop-filter:') && line !== 'backdrop-filter: none;');
    expect(blur).toEqual([
      // 弹幕发送栏（2026-12-27：固定条，白玻璃）
      'backdrop-filter: var(--pluma-home-glass-filter);',
      'backdrop-filter: var(--pluma-home-glass-filter-surface);',
      'backdrop-filter: var(--pluma-home-glass-filter);',
      'backdrop-filter: var(--pluma-home-glass-filter-surface);',
      'backdrop-filter: var(--pluma-home-glass-filter-surface);',
    ]);
    const webkit = rules
      .split('\n')
      .map((line) => line.trim())
      .filter(
        (line) =>
          line.startsWith('-webkit-backdrop-filter:') && line !== '-webkit-backdrop-filter: none;',
      );
    expect(webkit).toEqual([
      '-webkit-backdrop-filter: var(--pluma-home-glass-filter);',
      '-webkit-backdrop-filter: var(--pluma-home-glass-filter-surface);',
      '-webkit-backdrop-filter: var(--pluma-home-glass-filter);',
      '-webkit-backdrop-filter: var(--pluma-home-glass-filter-surface);',
      '-webkit-backdrop-filter: var(--pluma-home-glass-filter-surface);',
    ]);
  });

  it('ADR 0069：收藏夹模态弹窗 MIUIX OS4 重设计（唯一瞬态 blur + 单一滑动指示器 + 令牌化复选框）', () => {
    const rules = buildRules();
    expect(rules).toContain(
      '.bili-dialog-m .bili-dialog-bomb {\n  width: min(420px, calc(100vw - 32px));\n  border-radius: 32px;',
    );
    expect(rules).toContain('.bili-dialog-m .collection-m-exp {\n  width: 100%;');
    expect(rules).toContain('  background: var(--pluma-home-glass-topbar-bg);');
    expect(rules).toContain('  backdrop-filter: var(--pluma-home-glass-filter-surface);');
    expect(rules).toContain(
      '  background: color-mix(in srgb, var(--pluma-home-badge-bg) 50%, transparent);',
    );
    // 只留 .group-list 一个滚动容器与一套 MIUIX OS4 滑动指示器
    expect(rules).toContain('.collection-m-exp > .content {\n  height: auto;');
    expect(rules).toContain('  overflow: hidden;');
    expect(rules).toContain('  scrollbar-color: var(--pluma-line-strong) transparent;');
    expect(rules).toContain('.collection-m-exp .group-list::-webkit-scrollbar-thumb {');
    expect(rules).toContain('  background-image: none !important;');
    expect(rules).toContain('.collection-m-exp .group-list label input:checked + i::after {');
    expect(rules).toContain('.collection-m-exp .btn.submit-move {\n  width: 160px;');
    const fallback = buildRules({ motion: false });
    expect(fallback).toContain(
      `  ${SCOPE} .bili-dialog-m .bili-dialog-bomb {\n    -webkit-backdrop-filter: none;`,
    );
  });
});

describe('视频页美化：动效 / hoverFx / 回退 / !important', () => {
  it('hoverFx 开：推荐卡 hover 抬升 + 悬浮阴影；关：无 hover 块', () => {
    const on = buildRules({ hoverFx: true });
    const card = `${SCOPE} #mirror-vdcon .right-container .video-page-card-small:not([data-pluma-ad='1'])`;
    const hover = blockOf(on, `${card}:hover,\n${card}:focus-within`);
    expect(hover).toContain('transform: translateY(var(--pluma-home-hover-lift));');
    expect(hover).toContain(
      'box-shadow: var(--pluma-home-card-edge), var(--pluma-home-hover-shadow);',
    );
    const off = buildRules({ hoverFx: false });
    expect(off).not.toContain('--pluma-home-hover-shadow');
  });

  it('motion 开 / 关：过渡选择器覆盖关键组件；关时多一条 transition-duration: 0s !important', () => {
    const on = buildRules({ motion: true });
    const off = buildRules({ motion: false });
    const count = (s: string): number =>
      s.split('\n').filter((line) => line.trim() === 'transition-duration: 0s !important;').length;
    expect(count(on)).toBe(1); // 只有 prefers-reduced-motion 块
    expect(count(off)).toBe(2); // + motion 关块
    for (const needle of [
      `${SCOPE} #mirror-vdcon .video-page-card-small:not([data-pluma-ad='1'])`,
      `${SCOPE} #mirror-vdcon .video-toolbar-left-item`,
      `${SCOPE} #mirror-vdcon .tag-panel .tag-link`,
      `${SCOPE} #mirror-vdcon .continuous-btn .switch-btn`,
      `${SCOPE} #mirror-vdcon .fixed-sidenav-storage-item`,
    ]) {
      expect(off).toContain(needle);
    }
    expect(on).toContain('@media (prefers-reduced-motion: reduce)');
    expect(on).toContain('--pluma-home-motion-duration: 0s;');
  });

  it('回退：reduced-transparency / 不支持 backdrop-filter → 卡片实色 + 关闭悬浮栏 blur', () => {
    const rules = buildRules();
    expect(rules).toContain('@media (prefers-reduced-transparency: reduce)');
    expect(rules).toContain(
      '@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px)))',
    );
    expect(rules).toContain('--pluma-home-card-bg: var(--pluma-home-page-surface);');
    expect(rules).toContain(
      `${SCOPE} #mirror-vdcon .fixed-sidenav-storage-item {\n    -webkit-backdrop-filter: none;`,
    );
  });

  it('!important 白名单：隐藏 header / body 透明 / 成员与 UP 名颜色 / motion 归零', () => {
    const allowed = new Set([
      'display: none !important;',
      'background-color: transparent !important;',
      'color: var(--pluma-home-card-title) !important;',
      'color: var(--pluma-home-accent-soft-text) !important;',
      'background-image: none !important;',
      'border-color: var(--pluma-home-accent-fill) !important;',
      'background-color: var(--pluma-home-accent-fill) !important;',
      'margin-left: 6px !important;',
      'margin-left: auto !important;',
      'width: 100% !important;',
      'margin: 8px 0 0 !important;',
      'border-top: 0 !important;',
      'display: flex !important;',
      'align-items: center !important;',
      'justify-content: center !important;',
      'height: 40px !important;',
      'margin: 0 10px !important;',
      'padding: 0 !important;',
      'border: 1px solid var(--pluma-line-strong) !important;',
      'border-radius: var(--pluma-radius-pill) !important;',
      'background: transparent !important;',
      'color: var(--pluma-home-card-title) !important;',
      'background: var(--pluma-home-accent-soft) !important;',
      'border-color: var(--pluma-home-accent-fill) !important;',
      'color: var(--pluma-home-accent-soft-text) !important;',
      // ADR 0073：UP 主悬浮卡（覆盖 B站 用户卡组件对名字 / 大会员标签 / 统计说明的 !important）
      'font-size: 17px !important;',
      'font-weight: 600 !important;',
      'line-height: 1.35 !important;',
      'height: 18px !important;',
      'margin: 0 !important;',
      'padding: 0 7px !important;',
      'border-radius: var(--pluma-radius-chip) !important;',
      'font-size: 11px !important;',
      'line-height: 1 !important;',
      'color: inherit !important;',
      'color: var(--pluma-home-card-meta) !important;',
      'transition-duration: 0s !important;',
      // 2026-12-27：弹幕发送栏（材质与圆角，压过 B站 播放器内联/高特异性样式）
      'background: var(--pluma-home-card-bg) !important;',
      'background: color-mix(in srgb, var(--pluma-home-card-bg) 74%, transparent) !important;',
      'background: color-mix(in srgb, var(--pluma-home-page-surface) 82%, transparent) !important;',
      'background: var(--pluma-home-page-surface) !important;',
      'width: auto !important;',
      'height: 26px !important;',
      'margin: 3px 3px 3px 6px !important;',
      'display: inline-flex !important;',
      'height: 100% !important;',
      'padding: 0 12px !important;',
      'background: var(--pluma-home-accent-fill) !important;',
      'color: var(--pluma-home-badge-surface) !important;',
      'background: var(--pluma-home-accent-fill-text) !important;',
      'font-size: 12px !important;',
      'font-weight: 600 !important;',
      'line-height: 1 !important;',
    ]);
    for (const line of buildRules({ motion: false })
      .split('\n')
      .filter((l) => l.includes('!important'))
      .map((l) => l.trim())) {
      expect(allowed.has(line), `白名单外的 !important：${line}`).toBe(true);
    }
  });

  it('ADR 0067：分享按钮与其它按钮同间距/同宽且 hover 不跳动 + 标签横线留 12px 距离', () => {
    const rules = buildRules({ motion: false });
    expect(rules).toContain('.video-share-wrap {\n  box-sizing: border-box;\n  width: 84px;');
    expect(rules).toContain('.video-share-wrap:hover {\n  padding: 0 3px;');
    expect(rules).toContain('.video-share {\n  gap: 6px;\n  width: 100%;');
    expect(rules).toContain('.video-share-info {\n  width: auto;\n  min-width: 0;');
    expect(rules).toContain(
      '.video-share-info-text {\n  position: relative;\n  right: auto;\n  white-space: nowrap;\n  transition: none;',
    );
    expect(rules).toContain('.video-tag-container {\n  margin: 0 0 16px;');
    expect(rules).toContain('padding: 0 0 12px;');
    expect(rules).toContain('border-bottom: 1px solid var(--pluma-line);');
  });
});

describe('ADR 0073：标题展开弹窗 + 推荐卡上下留白', () => {
  it('标题展开弹窗（.video-info-title .overflow-panel）：柔光玻璃 + 20px 圆角 + 17/600 标题 + meta 行', () => {
    const rules = buildRules();
    const panelSel = `${SCOPE} #mirror-vdcon .left-container .video-info-title .overflow-panel`;
    const panel = blockOf(rules, panelSel);
    expect(panel).toContain('padding: 14px 18px;');
    expect(panel).toContain('border-radius: 20px;');
    expect(panel).toContain('background: var(--pluma-home-glass-topbar-bg);');
    expect(panel).toContain('backdrop-filter: var(--pluma-home-glass-filter-surface);');
    expect(blockOf(rules, `${panelSel} .title`)).toContain('font-size: 17px;');
    expect(blockOf(rules, `${panelSel} .title`)).toContain('font-weight: 600;');
    expect(blockOf(rules, `${panelSel} .video-info-detail-list.info.pop-mode`)).toContain(
      'font-size: 12.5px;',
    );
    // 回退：reduced-transparency / 不支持 blur → 实色页表面
    expect(rules).toContain(
      `${SCOPE} #mirror-vdcon .left-container .video-info-title .overflow-panel {\n    -webkit-backdrop-filter: none;`,
    );
  });

  it('UP 主悬浮卡（.usercard-wrap .user-card-m-exp）：柔光玻璃 24 圆角 + 白环头像 + 胶囊按钮', () => {
    const rules = buildRules();
    const card = `${SCOPE} .usercard-wrap .user-card-m-exp`;
    const block = blockOf(rules, card);
    expect(block).toContain('border-radius: 24px;');
    expect(block).toContain('background: var(--pluma-home-glass-topbar-bg);');
    expect(block).toContain('backdrop-filter: var(--pluma-home-glass-filter-surface);');
    expect(blockOf(rules, `${card} .face`)).toContain(
      'box-shadow: 0 0 0 2px var(--pluma-home-page-surface), 0 0 0 3px var(--pluma-line);',
    );
    expect(blockOf(rules, `${card} .btn-box a.like`)).toContain(
      'background: var(--pluma-home-accent-fill);',
    );
    expect(rules).toContain(
      `${card} .btn-box a.message {\n  border: 1px solid var(--pluma-line-strong);`,
    );
  });

  it('推荐卡：缩略图与信息区同为 80px 高、上下 padding 6px 一致（不再上 6 下 11）', () => {
    const rules = buildRules();
    const cardSel = `${SCOPE} #mirror-vdcon .right-container .video-page-card-small:not([data-pluma-ad='1'])`;
    expect(blockOf(rules, `${cardSel} .card-box`)).toContain('align-items: center;');
    const info = blockOf(rules, `${cardSel} .info`);
    expect(info).toContain('display: flex;');
    expect(info).toContain('flex-direction: column;');
    expect(info).toContain('justify-content: space-between;');
    expect(info).toContain('height: 80px;');
    expect(blockOf(rules, `${cardSel} .info > a`)).toContain('display: block;');
  });
});
