import type { JSX } from 'preact';
import { useState } from 'preact/hooks';
import type { SegmentedItem } from '@ui-kit/SegmentedControl';
import { SegmentedControl } from '@ui-kit/SegmentedControl';
import { ShowBlock } from '../ui/ShowBlock';

/**
 * Surfaces · 材质样张（§7.2）：同一张卡片在四类背景下对照三类语义材质。
 *
 * 对比度手算（最不利背景；合成色 = α·fg + (1−α)·backdrop，WCAG 相对亮度；数值见 tokens.css 注释）：
 * - solid：不透明 on-surface（同现状，≥ 12:1）
 * - tint 亮 α.82 白底：正文 13.8:1 / 次要文字 α.72 黑 7.4:1
 * - tint 暗 α.80 深灰底：正文 7.2:1 / 次要文字 α.92 白 7.1:1
 * - glass 亮 α.62 白底：正文 7.84:1 / 次要文字 α.72 黑 5.1:1
 * - glass 暗 α.66 深灰底：正文 4.52:1（floor）/ 次要文字 α.92 白 4.57:1
 * 数值唯一来源是 design/tokens.css；本组件只按 data-mat 消费 --mui-mat-*，不写裸色值。
 */
type MatBg = 'bright' | 'dark' | 'color' | 'texture';
type MatKind = 'solid' | 'tint' | 'glass';

const BG_ITEMS: readonly SegmentedItem<MatBg>[] = [
  { value: 'bright', label: '明亮' },
  { value: 'dark', label: '深色' },
  { value: 'color', label: '彩色' },
  { value: 'texture', label: '纹理' },
];

const MAT_KINDS: readonly MatKind[] = ['solid', 'tint', 'glass'];

const LABEL: Record<MatKind, string> = {
  solid: '实色 Solid',
  tint: '轻透 Tint',
  glass: '柔光玻璃 Glass',
};

const TOKEN_NAME: Record<MatKind, string> = {
  solid: '--mui-mat-solid-bg',
  tint: '--mui-mat-tint-bg',
  glass: '--mui-mat-glass-bg',
};

export function SurfacesMaterialBlock(): JSX.Element {
  const [bg, setBg] = useState<MatBg>('bright');
  return (
    <ShowBlock
      id="surfaces-material"
      eyebrow="Surfaces · 材质"
      title="三类语义材质：实色 / 轻透 / 柔光玻璃"
      description="同一张卡片在四类背景下对照三类材质（背景：明亮 / 深色 / 彩色 / 高频纹理）。玻璃为 CSS backdrop-filter 网页近似，不等价 Compose 材质；数值集中在 tokens.css，不支持 / 减少透明 / 性能受限时自动回退实色。"
      tokens={[
        '--mui-mat-solid-bg',
        '--mui-mat-tint-bg',
        '--mui-mat-glass-bg',
        '--mui-mat-glass-filter-surface',
        '--mui-mat-glass-edge',
        '--mui-mat-glass-shadow',
        '--mui-mat-tint-fg-muted',
        '--mui-mat-glass-fg-muted',
      ]}
      source="GlassDefaults / GlassMaterial / EdgeStroke / GlassShadow（main 快照 @797f6c2）· 参数为网页近似值"
    >
      <div class="mat-demo" data-testid="surfaces-material-demo">
        <SegmentedControl
          items={BG_ITEMS}
          value={bg}
          onChange={setBg}
          ariaLabel="材质样张背景"
          size="sm"
          testId="mat-bg"
        />
        <div class="mat-demo__stage" data-bg={bg}>
          {MAT_KINDS.map((mat) => (
            <div
              class={`mat-card mat-card--${mat}`}
              data-mat={mat}
              data-testid={`mat-card-${mat}`}
              key={mat}
            >
              <span class="mat-card__eyebrow">{LABEL[mat]}</span>
              <p class="mat-card__title">正文示例 · 48 号线路</p>
              <p class="mat-card__text">次要文字（最不利底 ≥ 4.5:1）</p>
              <code class="mat-card__token">{TOKEN_NAME[mat]}</code>
            </div>
          ))}
        </div>
        <p class="mat-demo__note" data-testid="mat-contrast-note">
          对比度（最不利背景，派生）：实色 ≥ 12:1；轻透 亮 ≥ 7.4 / 暗 ≥ 7.1；玻璃 亮 ≥ 7.8 / 暗 ≥
          4.5；次要文字 亮 ≥ 5.1 / 暗 ≥ 4.5
        </p>
      </div>
    </ShowBlock>
  );
}
