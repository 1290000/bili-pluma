import type { JSX } from 'preact';
import type { SegmentedItem } from '@ui-kit/SegmentedControl';
import { useState } from 'preact/hooks';
import type { ThemeMode } from '../lib/theme';
import { useThemeMode } from '../lib/theme';
import { IconButton } from '@ui-kit/Button';
import { Tooltip } from '@ui-kit/Popover';
import { SegmentedControl } from '@ui-kit/SegmentedControl';
import { DesignNotesDialog } from './DesignNotesDialog';

export interface TopbarProps {
  sectionTitle: string;
  canvasChecker: boolean;
  onToggleCanvas: () => void;
}

const THEME_ITEMS: readonly SegmentedItem<ThemeMode>[] = [
  { value: 'light', label: '浅色', icon: 'sun' },
  { value: 'dark', label: '深色', icon: 'moon' },
  { value: 'system', label: '自动', icon: 'monitor' },
];

/** 顶栏：标题 + 当前区名；画布切换 / ThemeControl / 设计说明入口。 */
export function Topbar({ sectionTitle, canvasChecker, onToggleCanvas }: TopbarProps): JSX.Element {
  const theme = useThemeMode();
  const [notesOpen, setNotesOpen] = useState(false);

  return (
    <header class="mx-topbar" data-testid="topbar">
      <div class="mx-topbar__title">
        <span class="mx-topbar__brand">Pluma · MIUIX Showcase</span>
        <span class="mx-topbar__sep" aria-hidden="true">
          /
        </span>
        <span class="mx-topbar__section">{sectionTitle}</span>
      </div>
      <div class="mx-topbar__actions">
        <Tooltip label="切换展示画布：页面底 / 棋盘格">
          <IconButton
            icon="grid"
            label="切换展示画布：页面底 / 棋盘格"
            variant="plain"
            active={canvasChecker}
            testId="canvas-toggle"
            onClick={onToggleCanvas}
          />
        </Tooltip>
        <SegmentedControl
          items={THEME_ITEMS}
          value={theme.mode}
          onChange={theme.setMode}
          ariaLabel="主题"
          size="sm"
          testId="theme-option"
        />
        <span class="mx-topbar__divider" aria-hidden="true" />
        <Tooltip label="设计说明">
          <IconButton
            icon="info"
            label="设计说明"
            variant="plain"
            testId="design-notes-button"
            onClick={() => setNotesOpen(true)}
          />
        </Tooltip>
      </div>
      <DesignNotesDialog open={notesOpen} onClose={() => setNotesOpen(false)} />
    </header>
  );
}
