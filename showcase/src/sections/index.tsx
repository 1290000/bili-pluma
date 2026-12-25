import type { ComponentType } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { IconName } from '@ui-kit/Icon';
import { BilibiliPreviewSection } from './BilibiliPreviewSection';
import { ButtonsSection } from './ButtonsSection';
import { CardsSection } from './CardsSection';
import { ColorsSection } from './ColorsSection';
import { FeedbackSection } from './FeedbackSection';
import { FloatingSection } from './FloatingSection';
import { InputsSection } from './InputsSection';
import { NavigationSection } from './NavigationSection';
import { OverlaysSection } from './OverlaysSection';
import { SelectionSection } from './SelectionSection';
import { MotionSection } from './MotionSection';
import { OverviewSection } from './OverviewSection';
import { SurfacesSection } from './SurfacesSection';
import { TokensSection } from './TokensSection';
import { TypographySection } from './TypographySection';

export type SectionGroup = 'foundations' | 'components' | 'application';

export type SectionId =
  | 'overview'
  | 'tokens'
  | 'typography'
  | 'colors'
  | 'surfaces'
  | 'buttons'
  | 'inputs'
  | 'selection'
  | 'cards'
  | 'navigation'
  | 'floating'
  | 'overlays'
  | 'feedback'
  | 'motion'
  | 'preview';

export interface SectionDef {
  id: SectionId;
  title: string;
  group: SectionGroup;
  icon: IconName;
  component?: ComponentType;
}

export const SECTION_GROUPS: readonly { id: SectionGroup; label: string }[] = [
  { id: 'foundations', label: 'Foundations' },
  { id: 'components', label: 'Components' },
  { id: 'application', label: 'Application' },
];

/** 顺序 = 侧栏顺序（架构 §1.9 注册表）。T03/T04/T05 逐批把 component 填上。 */
export const SECTIONS: readonly SectionDef[] = [
  {
    id: 'overview',
    title: 'Overview',
    group: 'foundations',
    icon: 'home',
    component: OverviewSection,
  },
  {
    id: 'tokens',
    title: 'Design Tokens',
    group: 'foundations',
    icon: 'sliders',
    component: TokensSection,
  },
  {
    id: 'typography',
    title: 'Typography',
    group: 'foundations',
    icon: 'type',
    component: TypographySection,
  },
  {
    id: 'colors',
    title: 'Colors',
    group: 'foundations',
    icon: 'droplet',
    component: ColorsSection,
  },
  {
    id: 'surfaces',
    title: 'Surfaces',
    group: 'foundations',
    icon: 'layers',
    component: SurfacesSection,
  },
  {
    id: 'buttons',
    title: 'Buttons',
    group: 'components',
    icon: 'square',
    component: ButtonsSection,
  },
  { id: 'inputs', title: 'Inputs', group: 'components', icon: 'pencil', component: InputsSection },
  {
    id: 'selection',
    title: 'Selection Controls',
    group: 'components',
    icon: 'toggle',
    component: SelectionSection,
  },
  { id: 'cards', title: 'Cards', group: 'components', icon: 'card', component: CardsSection },
  {
    id: 'navigation',
    title: 'Navigation',
    group: 'components',
    icon: 'compass',
    component: NavigationSection,
  },
  {
    id: 'floating',
    title: 'Floating UI',
    group: 'components',
    icon: 'float',
    component: FloatingSection,
  },
  {
    id: 'overlays',
    title: 'Overlays',
    group: 'components',
    icon: 'window',
    component: OverlaysSection,
  },
  {
    id: 'feedback',
    title: 'Feedback',
    group: 'components',
    icon: 'bell',
    component: FeedbackSection,
  },
  { id: 'motion', title: 'Motion', group: 'components', icon: 'motion', component: MotionSection },
  {
    id: 'preview',
    title: 'Bilibili Preview',
    group: 'application',
    icon: 'tv',
    component: BilibiliPreviewSection,
  },
];

const FALLBACK_DEF: SectionDef = SECTIONS[0] ?? {
  id: 'overview',
  title: 'Overview',
  group: 'foundations',
  icon: 'home',
};

export function getSection(id: SectionId): SectionDef {
  return SECTIONS.find((section) => section.id === id) ?? FALLBACK_DEF;
}

export function groupLabel(group: SectionGroup): string {
  return SECTION_GROUPS.find((entry) => entry.id === group)?.label ?? 'Foundations';
}

/** `#/tokens` → 'tokens'；未知 / 空 / 非法 → 'overview'。 */
export function parseHash(hash: string): SectionId {
  const match = /^#\/?([a-z0-9-]+)/i.exec(hash);
  const raw = match?.[1]?.toLowerCase() ?? '';
  const found = SECTIONS.find((section) => section.id === raw);
  return found ? found.id : 'overview';
}

export function useHashRoute(): { route: SectionId; navigate: (id: SectionId) => void } {
  const [route, setRoute] = useState<SectionId>(() => parseHash(window.location.hash));

  useEffect(() => {
    const onHashChange = (): void => setRoute(parseHash(window.location.hash));
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const navigate = (id: SectionId): void => {
    const next = `#/${id}`;
    if (window.location.hash === next) setRoute(id);
    else window.location.hash = next;
  };

  return { route, navigate };
}
