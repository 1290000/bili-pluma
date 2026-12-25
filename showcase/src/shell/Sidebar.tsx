import type { JSX } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { SECTION_GROUPS, SECTIONS } from '../sections/index';
import type { SectionId } from '../sections/index';
import { IconButton } from '@ui-kit/Button';
import { Icon } from '@ui-kit/Icon';

export interface SidebarProps {
  active: SectionId;
  collapsed: boolean;
  onToggle: () => void;
}

/** 左侧导航：品牌区 + 3 分组 + 15 个 `<a href="#/…">` + 折叠态（64px rail）。 */
export function Sidebar({ active, collapsed, onToggle }: SidebarProps): JSX.Element {
  const navRef = useRef<HTMLElement>(null);

  // 仅矮视口（max-height: 745px，如 125% 缩放的 1024×640 / 1152×720）命中时执行：
  // 15 项侧栏自然高度约 738px + 余量；768/800 不命中媒体查询 → 不调用、scrollTop 保持 0。
  // 把当前 active 项滚进可见区（block: nearest）；阈值与 shell.css 的 @media 保持同步（745px）。
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    if (!window.matchMedia('(max-height: 745px)').matches) return;
    const nav = navRef.current;
    const el = nav?.querySelector<HTMLElement>('.mx-nav-item[aria-current="page"]');
    el?.scrollIntoView({ block: 'nearest', behavior: 'instant' as ScrollBehavior });
  }, [active]);

  return (
    <aside class="mx-sidebar" data-testid="sidebar" data-collapsed={collapsed ? 'true' : 'false'}>
      <div class="mx-brand">
        <span class="mx-brand__mark" aria-hidden="true">
          <svg viewBox="0 0 28 28" width="28" height="28">
            <rect class="mx-brand__tile" width="28" height="28" rx="8" />
            <path
              class="mx-brand__plume"
              d="M7 21c0-7.5 4.8-12.6 14-13.2-.4 8.4-5.6 13.4-14 13.6V21Z"
            />
            <path class="mx-brand__stem" d="M9.2 19.4 17.4 11" />
          </svg>
        </span>
        {collapsed ? null : (
          <div class="mx-brand__text">
            <span class="mx-brand__name">Pluma</span>
            <span class="mx-brand__sub">MIUIX Showcase</span>
          </div>
        )}
      </div>

      <nav class="mx-sidebar__nav" aria-label="Showcase 导航" ref={navRef}>
        {SECTION_GROUPS.map((group) => (
          <div class="mx-sidebar__group" key={group.id}>
            <div class="mx-sidebar__group-title">{group.label}</div>
            <ul class="mx-sidebar__list">
              {SECTIONS.filter((section) => section.group === group.id).map((section) => (
                <li key={section.id}>
                  <a
                    class="mx-nav-item"
                    href={`#/${section.id}`}
                    aria-current={active === section.id ? 'page' : undefined}
                    data-testid={`nav-${section.id}`}
                    title={collapsed ? section.title : undefined}
                  >
                    <Icon name={section.icon} size={20} class="mx-nav-item__icon" />
                    <span class="mx-nav-item__label">{section.title}</span>
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>

      <footer class="mx-sidebar__footer">
        <IconButton
          icon="panel-left"
          label={collapsed ? '展开侧栏' : '收起侧栏'}
          variant="plain"
          size="sm"
          active={collapsed}
          testId="sidebar-toggle"
          onClick={onToggle}
        />
        {collapsed ? null : <span class="mx-sidebar__version">v1.6 · MIUIX 4</span>}
      </footer>
    </aside>
  );
}
