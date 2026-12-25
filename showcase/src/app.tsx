import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { readString, writeString } from '@ui-kit/lib/storage';
import { getSection, groupLabel, useHashRoute } from './sections/index';
import { Sidebar } from './shell/Sidebar';
import { Topbar } from './shell/Topbar';
import { SectionPage } from './ui/ShowBlock';
import { ToastHost } from '@ui-kit/ToastHost';

const SIDEBAR_KEY = 'pluma.showcase.sidebar';

/** 应用壳：Sidebar + Topbar + 可滚动内容区 + ToastHost；hash 路由（`key={route}` 重挂载）。 */
export function App(): JSX.Element {
  const { route } = useHashRoute();
  const [rail, setRail] = useState<boolean>(() => readString(SIDEBAR_KEY) === 'rail');
  const [canvas, setCanvas] = useState<'page' | 'checker'>('page');
  const contentRef = useRef<HTMLElement>(null);

  const active = getSection(route);
  const ActiveComponent = active.component;

  useEffect(() => {
    const content = contentRef.current;
    if (content) content.scrollTop = 0;
    document.title = `${active.title} · Pluma MIUIX Showcase`;
  }, [route, active.title]);

  const toggleRail = (): void => {
    const next = !rail;
    setRail(next);
    writeString(SIDEBAR_KEY, next ? 'rail' : 'full');
  };

  const toggleCanvas = (): void => {
    setCanvas((prev) => (prev === 'page' ? 'checker' : 'page'));
  };

  return (
    <div
      class="mx-app"
      data-testid="app-root"
      data-canvas={canvas}
      data-rail={rail ? 'true' : 'false'}
      style={{
        '--mx-sidebar-w': rail ? 'var(--mui-size-sidebar-rail)' : 'var(--mui-size-sidebar)',
      }}
    >
      <Sidebar active={route} collapsed={rail} onToggle={toggleRail} />
      <div class="mx-main">
        <Topbar
          sectionTitle={active.title}
          canvasChecker={canvas === 'checker'}
          onToggleCanvas={toggleCanvas}
        />
        <main class="mx-content" data-testid="content" ref={contentRef}>
          <div class="mx-content__inner">
            {ActiveComponent ? (
              <ActiveComponent key={route} />
            ) : (
              <SectionPage
                id={active.id}
                eyebrow={groupLabel(active.group)}
                title={active.title}
                lead="该展示区正在按任务顺序装配，请先从其它分组浏览。"
              >
                <p class="mx-muted">请从侧栏选择其它展示区。</p>
              </SectionPage>
            )}
          </div>
        </main>
      </div>
      <ToastHost />
    </div>
  );
}
