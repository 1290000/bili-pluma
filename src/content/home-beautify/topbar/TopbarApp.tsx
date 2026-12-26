/**
 * 顶栏根组件（Preact，B-lite T02）：logo + 导航 + 搜索 + 右侧入口 + 三个弹层 + hover 浮层。
 *
 * 状态机与旧纯 DOM 版 `topbar.ts` 语义一致：
 * - 弹层单开（`openPopover`）、Esc 关闭并还焦点、外部 `pointerdown` 关闭（`composedPath().includes(host)`，
 *   closed shadow 下 document 监听只能看到 host —— 这个判据恰好成立）；
 * - 打开弹层后聚焦面板内首个 `a, button`；关闭（Esc）时把焦点还给触发按钮；
 * - 搜索 submit：空串只聚焦、非空 `navigate(https://search.bilibili.com/all?keyword=…)`；清除清空 + 聚焦 + 派发 input；
 * - tiny 搜索折叠：`data-open` / `aria-expanded`；
 * - `setData`（data 变化）→ 关闭弹层 / 搜索 / hover 浮层（复现旧 `render()` 行为）；
 * - hover 浮层与 `.pt-popover` 互斥（`useHoverIntent.onBeforeOpen` 关弹层；`togglePopover` 关 hover）。
 */
import type { JSX } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import {
  PANEL_CLOSED_EVENT,
  PANEL_OPEN_ATTR,
  PANEL_READY_ATTR,
  PANEL_TOGGLE_EVENT,
  PANEL_UPDATE_ATTR,
} from '@shared/constants/panel-bridge';
import type { HoverKey } from '../hover-model';
import {
  clickOriginalSearchAction,
  requestSearchPanel,
  submitOriginalSearch,
  type SearchPanelAction,
  type SearchPanelData,
} from '../search-proxy';
import { scheduleHoverPrewarm } from '../hover-proxy';
import {
  FALLBACK_TOPBAR_DATA,
  NAV_VISIBLE,
  readLiveAvatarHref,
  readLiveEntryHref,
  resolveNavTier,
  safeHref,
  type TopbarData,
  type TopbarEntryLinks,
} from '../topbar-data';
import { computeAnchoredLeft } from './anchor';
import { AccountMorePopover } from './AccountMorePopover';
import { CategoryPopover } from './CategoryPopover';
import { Entries } from './Entries';
import { HoverPopover } from './HoverPopover';
import { NavLinks } from './NavLinks';
import { NavMorePopover } from './NavMorePopover';
import { SearchBar } from './SearchBar';
import { SearchPanel, flattenSearchPanel } from './SearchPanel';
import { TopbarLogo } from './TopbarLogo';
import { NAV_ITEMS, type NavMoreItem, type TopbarPopoverId } from './types';
import { useHoverIntent } from './useHoverIntent';

const PANEL_IDS: Record<TopbarPopoverId, string> = {
  category: 'pt-cat-panel',
  navMore: 'pt-more-panel',
  accountMore: 'pt-account-panel',
};

export interface TopbarAppProps {
  data: TopbarData;
  state: { motion: boolean; hoverFx: boolean };
  host: HTMLElement;
  navigate: (url: string) => void;
  /** 搜索框初始值（搜索结果页预填当前关键词） */
  initialSearch?: string | undefined;
  warn?: ((message: string) => void) | undefined;
}

export function TopbarApp(props: TopbarAppProps): JSX.Element {
  const { data, host, navigate, warn } = props;
  const doc = host.ownerDocument ?? document;
  const navRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchToggleRef = useRef<HTMLButtonElement>(null);
  const openTriggerRef = useRef<HTMLElement | null>(null);

  const [openPopover, setOpenPopover] = useState<TopbarPopoverId | null>(null);
  const [popoverLeft, setPopoverLeft] = useState<number | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState(() => props.initialSearch ?? '');
  const [searchPanel, setSearchPanel] = useState<SearchPanelData | null>(null);
  const [searchPanelOpen, setSearchPanelOpen] = useState(false);
  const [searchActive, setSearchActive] = useState(-1);
  const [channelsExpanded, setChannelsExpanded] = useState(false);
  const [navMoreItems, setNavMoreItems] = useState<readonly NavMoreItem[]>([]);
  const [panelReady, setPanelReady] = useState(
    () => doc.documentElement?.hasAttribute(PANEL_READY_ATTR) === true,
  );
  const [panelOpen, setPanelOpen] = useState(
    () => doc.documentElement?.getAttribute(PANEL_OPEN_ATTR) === 'true',
  );
  const [panelUpdate, setPanelUpdate] = useState(
    () => doc.documentElement?.hasAttribute(PANEL_UPDATE_ATTR) === true,
  );
  const searchSeqRef = useRef(0);
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const hover = useHoverIntent({
    doc,
    warn,
    onBeforeOpen: () => {
      closePopover(false);
      closeSearchPanel();
    },
  });
  const hoverKey = hover.hover?.key ?? null;

  function focusEl(target: HTMLElement | null): void {
    if (!target) return;
    try {
      target.focus();
    } catch {
      // jsdom / 已脱离文档：忽略
    }
  }

  function closePopover(restoreFocus: boolean): void {
    if (openPopover === null) return;
    const trigger = openTriggerRef.current;
    openTriggerRef.current = null;
    setOpenPopover(null);
    setPopoverLeft(null);
    if (restoreFocus) focusEl(trigger);
  }

  // ── 搜索联想面板（v3.1）：输入 → 同步隐藏原站 input（B站 自己请求联想）→ 读 `.search-panel` → 自绘 ──
  function closeSearchPanel(): void {
    searchSeqRef.current += 1;
    if (searchTimerRef.current !== null) {
      clearTimeout(searchTimerRef.current);
      searchTimerRef.current = null;
    }
    setSearchPanelOpen(false);
    setSearchActive(-1);
  }

  function requestPanel(query: string, delay: number): void {
    const seq = ++searchSeqRef.current;
    if (searchTimerRef.current !== null) {
      clearTimeout(searchTimerRef.current);
      searchTimerRef.current = null;
    }
    const run = (): void => {
      searchTimerRef.current = null;
      void requestSearchPanel(doc, query).then((result) => {
        if (seq !== searchSeqRef.current) return;
        if (!result) {
          setSearchPanel(null);
          setSearchPanelOpen(false);
          setSearchActive(-1);
          return;
        }
        setSearchPanel(result);
        setSearchPanelOpen(true);
        setSearchActive(-1);
      });
    };
    if (delay <= 0) run();
    else searchTimerRef.current = setTimeout(run, delay);
  }

  function searchNavigate(text: string): void {
    const q = text.trim();
    if (q === '') return;
    setSearchQuery(q);
    closeSearchPanel();
    // 先走原站提交出口（写搜索历史 + 由 B站 自己在新标签页打开搜索结果）；
    // 只有原站出口不可用（jsdom / 原站结构缺失）时才用当前页跳转兜底（ADR 0073）——
    // 旧实现无论原站是否处理都再 navigate 一次，导致当前页 + 新标签页都变成搜索结果页。
    const handled = submitOriginalSearch(doc, q);
    if (!handled) navigate(`https://search.bilibili.com/all?keyword=${encodeURIComponent(q)}`);
  }

  function handleSearchInput(value: string): void {
    setSearchQuery(value);
    if (openPopover !== null) closePopover(false);
    hover.close();
    // 防抖 100ms（原 140ms）：B站 自己的 suggest 接口通常 100–300ms，缩短等待让联想更快跟上输入
    requestPanel(value, 100);
  }

  /** 清除搜索框（有内容时显示的「×」，v3.2 恢复；对齐 B站 原版：清空 + 关闭联想 + 保持焦点） */
  function handleSearchClear(): void {
    setSearchQuery('');
    closeSearchPanel();
    focusEl(searchInputRef.current);
  }

  function handleSearchFocus(): void {
    requestPanel(searchQuery, 0);
  }

  function handleSearchKeyDown(ev: JSX.TargetedKeyboardEvent<HTMLInputElement>): void {
    if (!searchPanelOpen) return;
    const items = flattenSearchPanel(searchPanel, searchQuery);
    if (items.length === 0) return;
    if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      setSearchActive((prev) => (prev + 1) % items.length);
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      setSearchActive((prev) => (prev <= 0 ? items.length - 1 : prev - 1));
    } else if (ev.key === 'Enter' && searchActive >= 0 && searchActive < items.length) {
      ev.preventDefault();
      const text = items[searchActive];
      if (text) searchNavigate(text);
    }
  }

  function handleSearchAction(action: SearchPanelAction): void {
    const seq = ++searchSeqRef.current;
    void clickOriginalSearchAction(doc, action).then((result) => {
      if (seq !== searchSeqRef.current) return;
      if (!result) {
        setSearchPanel(null);
        setSearchPanelOpen(false);
        setSearchActive(-1);
        return;
      }
      setSearchPanel(result);
      setSearchPanelOpen(true);
      setSearchActive(-1);
    });
  }

  function handleNavPointerDown(ev: JSX.TargetedPointerEvent<HTMLDivElement>): void {
    if (!searchPanelOpen) return;
    const target = ev.target as HTMLElement | null;
    if (target && typeof target.closest === 'function' && target.closest('.pt-search')) return;
    closeSearchPanel();
  }

  /** 弹层尽量水平居中于触发按钮，仅左右放不下时 clamp 到视口内（见 anchor.ts） */
  function computePopoverLeft(id: TopbarPopoverId): number {
    const nav = navRef.current;
    const trigger = openTriggerRef.current;
    const panel = nav?.querySelector<HTMLElement>(`#${PANEL_IDS[id]}`);
    if (!nav || !trigger || !panel) return 8;
    return computeAnchoredLeft(nav, trigger, panel, id === 'category' ? 440 : 240);
  }

  // 弹层打开 / 列表变化后按实际宽度定位（DOM 已更新）
  useLayoutEffect(() => {
    if (openPopover === null) return;
    setPopoverLeft(computePopoverLeft(openPopover));
    const raf = requestAnimationFrame(() => setPopoverLeft(computePopoverLeft(openPopover)));
    return () => cancelAnimationFrame(raf);
  }, [openPopover, navMoreItems, channelsExpanded]);

  // 窗口尺寸变化时重新 clamp（只读 rect，不触发原站请求）
  useEffect(() => {
    if (openPopover === null) return;
    const onResize = (): void => setPopoverLeft(computePopoverLeft(openPopover));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [openPopover]);

  function togglePopover(id: TopbarPopoverId, trigger: HTMLElement): void {
    if (openPopover === id) {
      closePopover(true);
      return;
    }
    hover.close();
    closeSearchPanel();
    if (openPopover !== null) closePopover(false);
    if (id === 'navMore') {
      const win = doc.defaultView;
      const hostWidth =
        host.clientWidth || doc.documentElement?.clientWidth || win?.innerWidth || 0;
      const tier = resolveNavTier(hostWidth);
      const visible = new Set(NAV_VISIBLE[tier]);
      const items: NavMoreItem[] = NAV_ITEMS.filter((item) => !visible.has(item.id)).map(
        (item) => ({
          id: item.id,
          label: item.label,
          href: safeHref(data.nav[item.id], FALLBACK_TOPBAR_DATA.nav[item.id]),
        }),
      );
      if (items.length === 0) {
        // 无溢出项：不打开空弹层（不设 aria-expanded=true、不显示 panel）
        setNavMoreItems([]);
        return;
      }
      setNavMoreItems(items);
    }
    openTriggerRef.current = trigger;
    setOpenPopover(id);
  }

  function closeSearch(restoreFocus: boolean): void {
    closeSearchPanel();
    if (!searchOpen) return;
    setSearchOpen(false);
    if (restoreFocus) focusEl(searchToggleRef.current);
  }

  function toggleSearch(): void {
    setSearchOpen((prev) => {
      if (prev) closeSearchPanel();
      return !prev;
    });
  }

  function handleSearchSubmit(ev: Event): void {
    ev.preventDefault();
    const query = searchQuery.trim();
    if (query === '') {
      focusEl(searchInputRef.current);
      return;
    }
    searchNavigate(query);
  }

  // 打开弹层后聚焦面板内首个可聚焦项（隐藏面板里 focus 无效 → 必须等 DOM 更新后）
  useEffect(() => {
    if (openPopover === null) return;
    const panel = navRef.current?.querySelector<HTMLElement>(`#${PANEL_IDS[openPopover]}`);
    focusEl(panel?.querySelector<HTMLElement>('a, button') ?? null);
  }, [openPopover]);

  // 搜索打开时聚焦输入框
  useEffect(() => {
    if (searchOpen) focusEl(searchInputRef.current);
  }, [searchOpen]);

  // 文档级：外部 pointerdown 关闭 / Esc 关闭。
  // ⚠️ 常挂（mount 时挂、unmount 摘），不随开合反复挂摘：
  //    旧实现「有东西打开才挂」在 Preact 下要等 effect 刷（rAF）——浮层刚打开的那一帧 Esc / 外点
  //    会打空（单测实测）。handler 每次渲染更新进 ref，读到的永远是当前状态。
  const docHandlersRef = useRef<{
    pointerdown: (ev: Event) => void;
    keydown: (ev: KeyboardEvent) => void;
  }>({ pointerdown: () => undefined, keydown: () => undefined });
  docHandlersRef.current = {
    pointerdown: (ev: Event): void => {
      const path = typeof ev.composedPath === 'function' ? ev.composedPath() : [];
      if (path.includes(host)) return;
      closePopover(false);
      if (searchOpen) closeSearch(false);
      else closeSearchPanel();
      hover.close();
    },
    keydown: (ev: KeyboardEvent): void => {
      if (ev.key !== 'Escape') return;
      if (searchPanelOpen) {
        closeSearchPanel();
        return;
      }
      if (hoverKey !== null) {
        hover.close();
        return;
      }
      if (openPopover !== null) {
        closePopover(true);
        return;
      }
      if (searchOpen) closeSearch(true);
    },
  };
  useEffect(() => {
    const onPointerDown = (ev: Event): void => docHandlersRef.current.pointerdown(ev);
    const onKeyDown = (ev: KeyboardEvent): void => docHandlersRef.current.keydown(ev);
    doc.addEventListener('pointerdown', onPointerDown, true);
    doc.addEventListener('keydown', onKeyDown, true);
    return () => {
      doc.removeEventListener('pointerdown', onPointerDown, true);
      doc.removeEventListener('keydown', onKeyDown, true);
    };
  }, []);

  // 挂载：清搜索联想防抖计时器并让迟到结果失效
  useEffect(() => {
    return () => {
      searchSeqRef.current += 1;
      if (searchTimerRef.current !== null) {
        clearTimeout(searchTimerRef.current);
        searchTimerRef.current = null;
      }
    };
  }, []);

  // 空闲预取悬停浮层（ADR 0076）：页面空闲后依次触发隐藏原站入口的 hover，
  // 让动态 / 收藏 / 历史等浮层数据在首次悬停前就绪（否则首次要等原站接口 300–800ms）。
  useEffect(() => scheduleHoverPrewarm(doc), [doc]);

  // 面板桥（ADR 0061）：`documentElement` 上的 ready / open / update 属性 → 按钮显隐 / 激活态 / 小圆点
  useEffect(() => {
    const root = doc.documentElement;
    if (!root) return;
    const sync = (): void => {
      setPanelReady(root.hasAttribute(PANEL_READY_ATTR));
      setPanelOpen(root.getAttribute(PANEL_OPEN_ATTR) === 'true');
      setPanelUpdate(root.hasAttribute(PANEL_UPDATE_ATTR));
    };
    sync();
    if (typeof MutationObserver === 'undefined') return;
    const observer = new MutationObserver(sync);
    observer.observe(root, {
      attributes: true,
      attributeFilter: [PANEL_READY_ATTR, PANEL_OPEN_ATTR, PANEL_UPDATE_ATTR],
    });
    return () => observer.disconnect();
  }, [doc]);

  // 面板收起（× / ESC / 顶栏按钮再点）→ 焦点还给顶栏 Pluma 按钮（胶囊隐藏时无别处可还）
  useEffect(() => {
    const onClosed = (): void => {
      const button = navRef.current?.querySelector<HTMLElement>('.pt-pluma');
      try {
        button?.focus({ preventScroll: true });
      } catch {
        // jsdom / 不可聚焦：忽略
      }
    };
    doc.addEventListener(PANEL_CLOSED_EVENT, onClosed);
    return () => doc.removeEventListener(PANEL_CLOSED_EVENT, onClosed);
  }, [doc]);

  function togglePanel(): void {
    closePopover(false);
    closeSearchPanel();
    hover.close();
    doc.dispatchEvent(new CustomEvent(PANEL_TOGGLE_EVENT));
  }

  // setData（data 身份变化）→ 关弹层 / 搜索 / 搜索联想 / hover 浮层（复现旧 render() 行为）。
  // ⚠️ 首次挂载跳过：挂载 effect 要等 rAF 才刷；若挂载后立刻发生交互（单测 / 极快点击），
  //    这里会把刚设的状态重置掉（实测：toggle 搜索 / hover 计时器被清）。
  const lastDataRef = useRef(data);
  useEffect(() => {
    if (lastDataRef.current === data) return;
    lastDataRef.current = data;
    closePopover(false);
    setSearchOpen(false);
    // ⚠️ 不清空 searchQuery（ADR 0076）：搜索结果页预填的关键词 / 用户正在输入的内容
    // 会被 header 数据异步补读（startDataWait → setData）触发本 effect 清空。
    closeSearchPanel();
    setSearchPanel(null);
    setChannelsExpanded(false);
    hover.close();
  }, [data]);

  const hoverEnter = (key: HoverKey, trigger: HTMLElement): void => hover.enter(key, trigger);
  const hoverLeave = (key: HoverKey): void => hover.leave(key);
  const resolveLiveHref = (key: string): string | null =>
    key === 'avatar'
      ? readLiveAvatarHref(doc)
      : readLiveEntryHref(doc, key as keyof TopbarEntryLinks);

  return (
    <div class="pt-shell">
      <div class="pt-nav" ref={navRef} onPointerDown={handleNavPointerDown}>
        <TopbarLogo />
        <NavLinks
          data={data}
          openPopover={openPopover}
          onTogglePopover={togglePopover}
          hoverEnter={hoverEnter}
          hoverLeave={hoverLeave}
        />
        <SearchBar
          placeholder={data.searchPlaceholder}
          open={searchOpen}
          value={searchQuery}
          inputRef={searchInputRef}
          toggleRef={searchToggleRef}
          onToggle={toggleSearch}
          onInput={handleSearchInput}
          onClear={handleSearchClear}
          onFocus={handleSearchFocus}
          onKeyDown={handleSearchKeyDown}
          onSubmit={handleSearchSubmit}
        >
          <SearchPanel
            data={searchPanel}
            open={searchPanelOpen}
            query={searchQuery}
            activeIndex={searchActive}
            onSelect={searchNavigate}
            onHoverIndex={(index) => setSearchActive(index)}
            onAction={handleSearchAction}
          />
        </SearchBar>
        <Entries
          data={data}
          openPopover={openPopover}
          onTogglePopover={togglePopover}
          hoverEnter={hoverEnter}
          hoverLeave={hoverLeave}
          resolveHref={resolveLiveHref}
          navigate={navigate}
          panelReady={panelReady}
          panelOpen={panelOpen}
          panelUpdate={panelUpdate}
          onTogglePanel={togglePanel}
        />
        <CategoryPopover
          data={data}
          hidden={openPopover !== 'category'}
          left={popoverLeft}
          expanded={channelsExpanded}
          onToggleMore={() => setChannelsExpanded((prev) => !prev)}
        />
        <NavMorePopover
          hidden={openPopover !== 'navMore'}
          left={popoverLeft}
          items={navMoreItems}
        />
        <AccountMorePopover data={data} hidden={openPopover !== 'accountMore'} left={popoverLeft} />
        <HoverPopover
          hover={hover.hover}
          navRef={navRef}
          onEnter={hover.cancelClose}
          onLeave={() => {
            if (hover.hover) hover.leave(hover.hover.key);
          }}
          onAction={hover.runAction}
          onLoadMore={hover.loadMore}
        />
      </div>
    </div>
  );
}
