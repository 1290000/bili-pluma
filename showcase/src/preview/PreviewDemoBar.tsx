import type { JSX } from 'preact';
import { Button } from '@ui-kit/Button';
import type { SegmentedItem } from '@ui-kit/SegmentedControl';
import { SegmentedControl } from '@ui-kit/SegmentedControl';
import type { DemoState, WallpaperKind } from './preview-session';

export interface PreviewDemoBarProps {
  demoState: DemoState;
  wallpaper: WallpaperKind;
  immersive: boolean;
  onDemoState: (next: DemoState) => void;
  onWallpaper: (next: WallpaperKind) => void;
  onImmersive: () => void;
}

const STATE_ITEMS: readonly SegmentedItem<DemoState>[] = [
  { value: 'ready', label: '正常' },
  { value: 'loading', label: '加载' },
  { value: 'empty', label: '空结果' },
  { value: 'error', label: '错误' },
];

const WALLPAPER_ITEMS: readonly SegmentedItem<WallpaperKind>[] = [
  { value: 'gradient', label: '渐变' },
  { value: 'texture', label: '纹理' },
];

/**
 * 场景演示条（渲染在 .pv-stage 之后、不属于 #pv-root，也不进控制中心）：
 * 内容状态（正常 / 加载 / 空结果 / 错误）· 壁纸（渐变 / 纹理）· 沉浸查看入口。
 * 仅用于演示，不改变首页美化设置（设置只存 pluma.showcase.preview 的 8 字段）。
 */
export function PreviewDemoBar(props: PreviewDemoBarProps): JSX.Element {
  const { demoState, wallpaper, immersive, onDemoState, onWallpaper, onImmersive } = props;
  return (
    <div class="pv-demo" data-testid="preview-demo-bar" aria-label="场景演示">
      <span class="pv-demo__label">场景演示</span>
      <SegmentedControl
        items={STATE_ITEMS}
        value={demoState}
        onChange={onDemoState}
        ariaLabel="场景演示：内容状态"
        size="sm"
        testId="pv-demo-state"
      />
      <SegmentedControl
        items={WALLPAPER_ITEMS}
        value={wallpaper}
        onChange={onWallpaper}
        ariaLabel="场景演示：壁纸"
        size="sm"
        testId="pv-demo-wallpaper"
      />
      <Button
        variant="tonal"
        size="sm"
        icon="expand"
        testId="preview-immersive-open"
        ariaHasPopup="dialog"
        ariaExpanded={immersive}
        onClick={onImmersive}
      >
        沉浸查看
      </Button>
      <span class="pv-demo__note" data-testid="preview-demo-note">
        仅用于演示，不改变首页美化设置
      </span>
    </div>
  );
}
