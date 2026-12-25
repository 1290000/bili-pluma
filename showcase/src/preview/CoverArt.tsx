import type { JSX } from 'preact';
import type { PreviewVideo } from './mock-data';
import { COVER_FILL, COVER_GLYPH, COVER_STROKE } from './mock-data';

/** 8 种封面几何母题（内联 SVG，颜色由父级 svg 的 fill / stroke 属性统一给定）。 */
const MOTIF_ART = {
  rings: (
    <>
      <circle class="pv-art-fill" cx="160" cy="90" r="44" />
      <circle class="pv-art-stroke" cx="160" cy="90" r="72" />
      <circle class="pv-art-fill" cx="160" cy="90" r="18" />
    </>
  ),
  waves: (
    <>
      <path class="pv-art-stroke" d="M0 118c40-26 80-26 120 0s80 26 120 0 60-16 80-8" />
      <path class="pv-art-stroke" d="M0 138c40-26 80-26 120 0s80 26 120 0 60-16 80-8" />
      <circle class="pv-art-fill" cx="246" cy="48" r="20" />
    </>
  ),
  grid: (
    <>
      <path
        class="pv-art-stroke"
        d="M48 24v132M112 24v132M176 24v132M240 24v132M24 60h272M24 96h272M24 132h272"
      />
      <rect class="pv-art-fill" x="118" y="66" width="52" height="64" rx="10" />
    </>
  ),
  peaks: (
    <>
      <path class="pv-art-stroke" d="M0 156 84 56l52 56 44-38 64 82" />
      <path class="pv-art-fill" d="M0 168 84 80l48 48 42-32 66 72v12H0Z" />
      <circle class="pv-art-fill" cx="250" cy="44" r="16" />
    </>
  ),
  orbit: (
    <>
      <ellipse
        class="pv-art-stroke"
        cx="160"
        cy="90"
        rx="96"
        ry="38"
        transform="rotate(-18 160 90)"
      />
      <ellipse
        class="pv-art-stroke"
        cx="160"
        cy="90"
        rx="96"
        ry="38"
        transform="rotate(42 160 90)"
      />
      <circle class="pv-art-fill" cx="160" cy="90" r="24" />
      <circle class="pv-art-fill" cx="70" cy="58" r="8" />
    </>
  ),
  blocks: (
    <>
      <rect class="pv-art-fill" x="36" y="40" width="76" height="52" rx="12" />
      <rect class="pv-art-stroke" x="132" y="82" width="66" height="60" rx="12" />
      <rect class="pv-art-fill" x="214" y="36" width="70" height="70" rx="12" />
      <rect class="pv-art-stroke" x="64" y="112" width="44" height="30" rx="8" />
    </>
  ),
  stripes: (
    <>
      <path class="pv-art-stroke" d="M24 160 100 24M84 160 160 24M144 160 220 24M204 160 280 24" />
      <circle class="pv-art-fill" cx="76" cy="112" r="12" />
    </>
  ),
  dots: (
    <>
      <circle class="pv-art-fill" cx="60" cy="48" r="10" />
      <circle class="pv-art-fill" cx="110" cy="76" r="16" />
      <circle class="pv-art-stroke" cx="176" cy="50" r="12" />
      <circle class="pv-art-fill" cx="228" cy="86" r="18" />
      <circle class="pv-art-stroke" cx="86" cy="126" r="14" />
      <circle class="pv-art-fill" cx="156" cy="120" r="20" />
      <circle class="pv-art-fill" cx="232" cy="140" r="10" />
    </>
  ),
} satisfies Record<PreviewVideo['cover']['motif'], JSX.Element>;

export type CoverLayout = 'wide' | 'grid' | 'compact' | 'detail' | 'thumb';

export interface CoverArtProps {
  video: PreviewVideo;
  layout: CoverLayout;
}

/** 封面：渐变底 + 内联 SVG 母题 + 右下角字形 + 右下时长角标（detail 为 16:9 详情封面）。 */
export function CoverArt({ video, layout }: CoverArtProps): JSX.Element {
  const { cover } = video;
  return (
    <div
      class={`pv-cover pv-cover--${layout}`}
      style={{ background: `linear-gradient(${cover.angle}deg, ${cover.from}, ${cover.to})` }}
    >
      <svg
        class="pv-cover__art"
        viewBox="0 0 320 180"
        preserveAspectRatio="xMidYMid slice"
        fill={COVER_FILL}
        stroke={COVER_STROKE}
        stroke-width="1.75"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        {MOTIF_ART[cover.motif]}
        <text
          class="pv-cover__glyph"
          x="302"
          y="164"
          text-anchor="end"
          fill={COVER_GLYPH}
          stroke="none"
        >
          {cover.glyph}
        </text>
      </svg>
      <span class="pv-cover__duration">{video.duration}</span>
    </div>
  );
}
