import type { ComponentChildren, JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { PlumaPanelSettings } from '../lib/pluma-panel-store';
import type { CardMaterial } from '../lib/preview-store';
import { showToast } from '@ui-kit/lib/toast';
import { Skeleton, StateView } from '@ui-kit/Feedback';
import { Icon } from '@ui-kit/Icon';
import { CoverArt } from './CoverArt';
import type { PreviewVideo } from './mock-data';
import { PREVIEW_FOLLOWED_IDS, PREVIEW_NAV_ITEMS } from './mock-data';
import { PreviewUploadDialog } from './PreviewCreateFlows';
import type { PreviewUploadValues } from './PreviewCreateFlows';
import { PreviewEntryPopups } from './PreviewEntryPopups';
import { PreviewEdgeTools, PreviewResultbar } from './PreviewHomeParts';
import { PreviewTopNav } from './PreviewTopNav';
import type { PreviewCreateView, PreviewEntryId, PreviewSlotId } from './PreviewTopNav';
import { accountDirect, isSearchCompressed, splitNavItems, useNavLayout } from './preview-layout';
import type {
  ContentState,
  PreviewHomeDefault,
  PreviewSessionState,
  WallpaperKind,
} from './preview-session';
import { rotateVideos } from './preview-session';

export interface PreviewStageProps {
  /** 普通视图传 stageRef（控制中心锚定用）；沉浸视图不传 */
  stageRef?: { current: HTMLElement | null } | undefined;
  wallpaperBg: string;
  /** Preview 级回退（manual / performance）；null 时属性缺省 */
  fxFallback: 'manual' | 'performance' | null;
  /** 默认 'preview-stage'；沉浸视图传 null → 不写 testid（保持 preview-stage 全页唯一） */
  testId?: string | null | undefined;
  children: ComponentChildren;
}

/** 舞台：.pv-stage.mx-stage + 壁纸 + 内容（#pv-root / 悬浮控制中心 / 沉浸占位）+ 回退属性（与 #pv-root 同值）。 */
export function PreviewStage(props: PreviewStageProps): JSX.Element {
  const { stageRef, wallpaperBg, fxFallback, testId, children } = props;
  const resolvedTestId = testId === null ? undefined : (testId ?? 'preview-stage');
  return (
    <section
      class="pv-stage mx-stage"
      ref={stageRef ?? null}
      data-testid={resolvedTestId}
      data-pv-fx-fallback={fxFallback ?? undefined}
    >
      <div
        class="pv-wallpaper"
        data-testid="preview-wallpaper"
        aria-hidden="true"
        style={{ background: wallpaperBg }}
      />
      {children}
    </section>
  );
}

export interface PreviewSurfaceFlags {
  beautify: boolean;
  hoverFx: boolean;
  motion: boolean;
  material: CardMaterial;
  wallpaper: WallpaperKind;
  fxFallback: 'manual' | 'performance' | null;
}

export interface PreviewSurfaceProps {
  view: 'stage' | 'immersive';
  flags: PreviewSurfaceFlags;
  session: PreviewSessionState;
  filtered: readonly PreviewVideo[];
  contentState: ContentState;
  countText: string;
  channelName: string | null;
  /** true → #pv-root 写 data-pv-fx-probe="on" */
  probe: boolean;
  unread: boolean;
  /** 动态未读点（BilibiliPreview 会话态） */
  dynamicUnread: boolean;
  /** Pluma 面板设置（画质联动宽卡徽标 / 净化 root 属性） */
  pluma: PlumaPanelSettings;
  /** 分区浮层快捷入口组开关（preview-store 显示域；false → 浮层不渲染「快捷入口」整组） */
  showQuickLinks: boolean;
  onQuery(query: string): void;
  onChannel(id: string): void;
  /** 分区浮层「默认」组（热门 / 全部）：清搜索 + homeDefault + seed 归 0 */
  onSelectHome(kind: PreviewHomeDefault): void;
  /** 换一换：仅 seed+1（重排当前 grid / compact 渲染序） */
  onShuffle(): void;
  onNav(id: string): void;
  onOpenDetail(video: PreviewVideo): void;
  onRetry(): void;
  onClearSearch(): void;
  onShowAll(): void;
  onMarkAllRead(): void;
  onNoticeToast(msg: string): void;
  /** 收藏 toggle（详情 / 收藏面板共用同一函数 → 三处状态同源，含 6s 撤销 Toast） */
  onToggleFavorite(video: PreviewVideo): void;
  /** 大会员每日签到（+5 成长值；一次性） */
  onCheckIn(): void;
  /** 历史删除单条 / 清空（含 6s 撤销 Toast） */
  onRemoveHistory(videoId: string): void;
  onClearHistory(): void;
  /** 视频投稿提交成功：草稿前插 session.drafts（不弹 Toast，Toast 由 PreviewSurface 统一发） */
  onSaveDraft(input: PreviewUploadValues): void;
  /** 打开动态面板 → 清除动态未读点（本地会话态，不持久化） */
  onDynamicOpen(): void;
}

interface CardProps {
  video: PreviewVideo;
  onOpenDetail: (video: PreviewVideo) => void;
}

function cardHandlers(video: PreviewVideo, onOpenDetail: (video: PreviewVideo) => void) {
  return {
    role: 'button',
    tabIndex: 0,
    'aria-haspopup': 'dialog',
    'aria-label': `打开视频详情：${video.title}`,
    onClick: () => onOpenDetail(video),
    onPointerDown: (event: JSX.TargetedPointerEvent<HTMLElement>): void => {
      // 鼠标点击时先把焦点落到卡片上：Dialog 关闭后 previous.focus() 才能回到原卡
      if (event.button === 0) event.currentTarget.focus({ preventScroll: true });
    },
    onKeyDown: (event: JSX.TargetedKeyboardEvent<HTMLElement>): void => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        onOpenDetail(video);
      }
    },
  } as const;
}

function GridCard({
  video,
  onOpenDetail,
  followed,
}: CardProps & { followed?: boolean | undefined }): JSX.Element {
  return (
    <article
      class="pv-card pv-card--grid"
      data-layout="grid"
      data-testid={`preview-card-${video.id}`}
      {...cardHandlers(video, onOpenDetail)}
    >
      <div class="pv-cover-wrap">
        <CoverArt video={video} layout="grid" />
        {video.badge ? <span class="pv-cover__tag">{video.badge}</span> : null}
      </div>
      <div class="pv-card__body">
        <h3 class="pv-title" title={video.title}>
          {video.title}
        </h3>
        <p class="pv-meta">
          {followed ? (
            <span class="pv-follow-tag" data-testid={`preview-card-followed-${video.id}`}>
              已关注
            </span>
          ) : null}
          <span class="pv-meta__item pv-meta__up" title={video.up}>
            {video.up}
          </span>
          <span class="pv-meta__item">
            <Icon name="play" size={13} />
            {video.plays}
          </span>
          <span class="pv-meta__item">
            <Icon name="message" size={13} />
            {video.danmaku}
          </span>
        </p>
      </div>
    </article>
  );
}

function WideCard({
  video,
  onOpenDetail,
  qualityDemo,
  followed,
}: CardProps & { qualityDemo?: boolean | undefined; followed?: boolean | undefined }): JSX.Element {
  return (
    <article
      class="pv-card pv-card--wide"
      data-layout="wide"
      data-testid={`preview-card-${video.id}`}
      {...cardHandlers(video, onOpenDetail)}
    >
      <CoverArt video={video} layout="wide" />
      <div class="pv-wide__body">
        {video.badge ? <span class="pv-wide__badge">{video.badge}</span> : null}
        {qualityDemo ? (
          <span class="pv-status pv-quality-chip" data-testid="preview-quality-badge">
            1080P+（演示）
          </span>
        ) : null}
        <h3 class="pv-wide__title" title={video.title}>
          {video.title}
        </h3>
        <p class="pv-wide__up" title={video.up}>
          {followed ? (
            <span class="pv-follow-tag" data-testid={`preview-card-followed-${video.id}`}>
              已关注
            </span>
          ) : null}
          {video.up}
        </p>
        <p class="pv-meta">
          <span class="pv-meta__item">
            <Icon name="play" size={13} />
            {video.plays}
          </span>
          <span class="pv-meta__item">
            <Icon name="message" size={13} />
            {video.danmaku}
          </span>
          <span class="pv-meta__item">{video.duration}</span>
        </p>
        <p class="pv-wide__desc">
          浅色并不是把白色调亮，而是让每一层表面有自己的明度与边界；这条视频用 18
          分钟把圆角、间距、阴影与动效串成一条可复用的规则链。
        </p>
      </div>
    </article>
  );
}

function CompactCard({
  video,
  onOpenDetail,
  followed,
}: CardProps & { followed?: boolean | undefined }): JSX.Element {
  return (
    <article
      class="pv-card pv-card--compact"
      data-layout="compact"
      data-testid={`preview-card-${video.id}`}
      {...cardHandlers(video, onOpenDetail)}
    >
      <CoverArt video={video} layout="compact" />
      <div class="pv-compact__body">
        <h3 class="pv-compact__title" title={video.title}>
          {video.title}
        </h3>
        <p class="pv-meta">
          {followed ? (
            <span class="pv-follow-tag" data-testid={`preview-card-followed-${video.id}`}>
              已关注
            </span>
          ) : null}
          <span class="pv-meta__item pv-meta__up" title={video.up}>
            {video.up}
          </span>
          <span class="pv-meta__item">
            <Icon name="play" size={13} />
            {video.plays}
          </span>
          <span class="pv-meta__item">
            <Icon name="message" size={13} />
            {video.danmaku}
          </span>
        </p>
      </div>
    </article>
  );
}

const SKELETON_CELLS = [0, 1, 2, 3, 4, 5];

/** 四个账号入口（narrow / tiny 收进账号更多；锚点映射到账号更多按钮）。 */
function isAccountSub(id: PreviewEntryId | null): boolean {
  return id === 'vip' || id === 'dynamic' || id === 'favorites' || id === 'history';
}

/**
 * Preview 视图（stage 普通视图 / immersive 沉浸视图共用）：
 * #pv-content（唯一滚动容器；首个 flex 子项为 sticky 顶栏 PreviewTopNav，其次结果条）：
 * 顶栏 = 三区（左 logo + 站点导航「7/7/3+更多/1+更多」其中第 2 项「分区」为浮层触发 / 中可伸缩搜索
 * （tiny 压缩内联展开）/ 右 账号更多? + 大会员 + 消息 + 动态 + 收藏 + 历史 + 创作中心 + 投稿 + 头像）+ nav live
 * + 结果条（计数 + 换一换）+ 骨架 / 空态 / 错误态 / 三布局卡片
 * + 入口弹层（单开协调器 openEntry 10 槽位：消息 / 头像 / 更多 / 账号更多 / 大会员 / 动态 / 收藏 / 历史 / 创作 /
 * 分区浮层）。R6 已删除 Banner / Hub / 推广位（内容流 = 顶栏 → 结果条 → 卡片）。全部为本地模拟数据。
 */
export function PreviewSurface(props: PreviewSurfaceProps): JSX.Element {
  const { flags, session, filtered, contentState, countText, probe, unread } = props;
  // 单开协调器（本地 UI 态，不进 session）：同一时刻仅 openEntry 指向的入口弹层展开
  const [openEntry, setOpenEntry] = useState<PreviewEntryId | null>(null);
  const [createView, setCreateView] = useState<PreviewCreateView>('menu');
  const [uploadOpen, setUploadOpen] = useState(false);
  /** 投稿 Dialog 来源：create（创作中心菜单/内容管理）或 submit（顶栏投稿按钮） */
  const [uploadOrigin, setUploadOrigin] = useState<'create' | 'submit'>('create');
  const [searchExpanded, setSearchExpanded] = useState(false);
  const [navLive, setNavLive] = useState('');
  const [shuffleLive, setShuffleLive] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const searchToggleRef = useRef<HTMLButtonElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const slotRefs = useRef<Partial<Record<PreviewSlotId, HTMLSpanElement | null>>>({});
  const slotCallbacksRef = useRef<
    Partial<Record<PreviewSlotId, (el: HTMLSpanElement | null) => void>>
  >({});
  const { tier: navTier, tight: navTight } = useNavLayout(rootRef);
  const immersive = props.view === 'immersive';
  const { overflow: overflowNav } = splitNavItems(navTier, PREVIEW_NAV_ITEMS);
  // 容器档位键：传给 PreviewEntryPopups 的每个 Popover（repositionKey）→ 跨档 resize 提交后重锚定
  const layoutKey = `${navTier}:${navTight}`;

  // 稳定 ref 回调（按槽位缓存函数本体：每次 render 传同一引用 → 不 detach / attach）
  const slotRef = (id: PreviewSlotId): ((el: HTMLSpanElement | null) => void) => {
    const cached = slotCallbacksRef.current[id];
    if (cached) return cached;
    const callback = (el: HTMLSpanElement | null): void => {
      slotRefs.current[id] = el;
    };
    slotCallbacksRef.current[id] = callback;
    return callback;
  };

  // 打开「动态」入口（直点或经账号更多）→ 通知上层清除动态未读点（幂等）
  const onDynamicOpenRef = useRef(props.onDynamicOpen);
  onDynamicOpenRef.current = props.onDynamicOpen;
  useEffect(() => {
    if (openEntry === 'dynamic') onDynamicOpenRef.current();
  }, [openEntry]);

  // 锚点解析：openEntry → 槽位 → 其中的 button；narrow / tiny 下四个账号入口映射到账号更多按钮
  const resolveAnchor = (id: PreviewEntryId | null): HTMLElement | null => {
    if (id === null) return null;
    const slot: PreviewSlotId = isAccountSub(id) && !accountDirect(navTier) ? 'accountMore' : id;
    return slotRefs.current[slot]?.querySelector<HTMLElement>('button') ?? null;
  };
  const anchor = resolveAnchor(openEntry);

  // Esc（唯一入口：document 捕获阶段，先于 useDismiss 注册）：
  // ① 输入框有词 → 清词；② 输入框空词且压缩展开 → 收起 + 焦点回 toggle；③ toggle 上 → 收起；④ 其余交还浮层栈。
  const queryRef = useRef(session.query);
  queryRef.current = session.query;
  const onQueryRef = useRef(props.onQuery);
  onQueryRef.current = props.onQuery;
  const searchExpandedRef = useRef(searchExpanded);
  searchExpandedRef.current = searchExpanded;
  useEffect(() => {
    const onKeyDownCapture = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      const active = document.activeElement;
      const input = searchInputRef.current;
      const toggle = searchToggleRef.current;
      const onInput = input !== null && active === input;
      const onToggle = toggle !== null && active === toggle;
      if (onInput && queryRef.current !== '') {
        event.preventDefault();
        event.stopImmediatePropagation();
        onQueryRef.current('');
        return;
      }
      if (onInput && queryRef.current === '' && searchExpandedRef.current) {
        event.preventDefault();
        event.stopImmediatePropagation();
        setSearchExpanded(false);
        // 收起后 toggle 才从 display:none 恢复 → 下一帧再把焦点还给它
        window.requestAnimationFrame(() => {
          searchToggleRef.current?.focus({ preventScroll: true });
        });
        return;
      }
      if (onToggle && searchExpandedRef.current) {
        event.preventDefault();
        event.stopImmediatePropagation();
        setSearchExpanded(false);
      }
    };
    document.addEventListener('keydown', onKeyDownCapture, true);
    return () => document.removeEventListener('keydown', onKeyDownCapture, true);
  }, []);

  // 档位变化：
  // ① 既有：压缩态且已有搜索词 → 自动展开输入（避免「有筛选但看不见」）；
  // ② 关闭锚点会卸载 / 切换的入口弹层（§5.2 F）：navMore 任何档位变化都关；accountMore 变宽档（按钮卸载）关；
  //    四个账号入口跨 956 边界（锚点：自身按钮 ↔ 账号更多）关；msg / avatar / create 元素常驻 → 不关（rAF 重锚定）。
  const prevTierRef = useRef(navTier);
  const openEntryRef = useRef(openEntry);
  openEntryRef.current = openEntry;
  useEffect(() => {
    setSearchExpanded(isSearchCompressed(navTier) && queryRef.current !== '');
    const prevTier = prevTierRef.current;
    prevTierRef.current = navTier;
    if (prevTier === navTier) return;
    const current = openEntryRef.current;
    if (current === null) return;
    const prevDirect = accountDirect(prevTier);
    const nextDirect = accountDirect(navTier);
    let closed = false;
    if (current === 'navMore') {
      setOpenEntry((prev) => (prev === 'navMore' ? null : prev));
      closed = true;
    } else if (current === 'accountMore' && nextDirect) {
      setOpenEntry((prev) => (prev === 'accountMore' ? null : prev));
      closed = true;
    } else if (isAccountSub(current) && prevDirect !== nextDirect) {
      setOpenEntry((prev) => (prev === current ? null : prev));
      closed = true;
    }
    if (!closed) return;
    // 焦点保护：焦点在被关弹层内，或随入口按钮卸载落回 body → rAF 聚焦替代锚点（accountMore ↔ vip；不抢外部焦点）
    window.requestAnimationFrame(() => {
      const active = document.activeElement;
      const insidePopup = active instanceof Element && active.closest('.mx-popover') !== null;
      const lost =
        active === null || active === document.body || active === document.documentElement;
      if (!insidePopup && !lost) return;
      const slot: PreviewSlotId = accountDirect(navTier) ? 'vip' : 'accountMore';
      slotRefs.current[slot]?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
    });
  }, [navTier]);

  const openSearch = (): void => {
    setSearchExpanded(true);
    setOpenEntry(null); // 展开搜索时收起入口弹层（单开协调器）
    window.requestAnimationFrame(() => {
      searchInputRef.current?.focus({ preventScroll: true });
    });
  };

  // 压缩态：焦点离开表单且词为空 → 收起（点清除按钮 / 点别处）
  const handleSearchFocusOut = (event: JSX.TargetedFocusEvent<HTMLFormElement>): void => {
    const next = event.relatedTarget;
    if (next instanceof Node && event.currentTarget.contains(next)) return;
    if (!isSearchCompressed(navTier)) return;
    if (queryRef.current !== '') return;
    setSearchExpanded(false);
  };

  const openDetailFromPanel = (video: PreviewVideo): void => {
    // 两层关闭顺序（§5.2 A）：先让入口按钮成为 activeElement（Dialog 的 previous 捕获它）→ 关面板 → 开详情
    anchor?.focus({ preventScroll: true });
    setOpenEntry(null);
    props.onOpenDetail(video);
  };

  const handleNavClick = (id: string, label: string): void => {
    props.onNav(id);
    setNavLive(`已切换到「${label}」（本地模拟入口，不跳转真实页面）`);
  };

  const handleNavMoreSelect = (id: string): void => {
    const label = overflowNav.find((item) => item.id === id)?.label ?? id;
    props.onNav(id);
    setNavLive(`已切换到「${label}」（本地模拟入口，不跳转真实页面）`);
    closeEntry('navMore');
  };

  const handleClearSearchInput = (): void => {
    props.onQuery('');
    // 清词后焦点留在输入框：压缩态不因按钮卸载而触发「焦点离开 → 收起」
    searchInputRef.current?.focus({ preventScroll: true });
  };

  // 单开协调器：点同一入口收起；点另一入口直接替换（旧弹层 open=false → closing）；账号更多 = 组开关
  const toggleEntry = (id: PreviewEntryId): void => {
    if (id === 'accountMore') {
      setOpenEntry((prev) => (prev === 'accountMore' || isAccountSub(prev) ? null : 'accountMore'));
      return;
    }
    if (openEntry === id) {
      setOpenEntry(null);
      return;
    }
    if (id === 'create') setCreateView('menu'); // 打开创作入口永远从菜单开始
    setOpenEntry(id);
  };

  // 幂等守卫：closing 期旧回调不误清新弹层
  const closeEntry = (id: PreviewEntryId): void =>
    setOpenEntry((prev) => (prev === id ? null : prev));

  const selectAccountMore = (id: string): void => {
    if (id === 'vip' || id === 'dynamic' || id === 'favorites' || id === 'history') {
      setOpenEntry(id);
    }
  };

  // 投稿 Dialog 两层顺序（§5.2 C）：先让来源按钮成为 activeElement（Dialog previous 捕获它）→ 关面板 → 开 Dialog
  // 来源：create（创作中心菜单 / 内容管理）或 submit（顶栏投稿按钮；不入单开协调器）
  const openUploadDialog = (origin: 'create' | 'submit'): void => {
    const slot: PreviewSlotId = origin === 'submit' ? 'submit' : 'create';
    slotRefs.current[slot]?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
    setOpenEntry(null);
    setCreateView('menu');
    setUploadOrigin(origin);
    setUploadOpen(true);
  };

  const uploadActive = uploadOpen && uploadOrigin === 'submit';

  // 投稿成功（§5.2 H）：onSaveDraft 已由 Dialog 调用；这里关窗（Dialog cleanup 焦点回创作按钮）+ Toast
  const handleUploadSuccess = (): void => {
    setUploadOpen(false);
    showToast({
      message: '已保存为本地模拟草稿',
      kind: 'success',
      actionLabel: '查看',
      durationMs: 6000,
      onAction: () => {
        setCreateView('works');
        setOpenEntry('create');
      },
    });
  };

  const wideVideo = filtered.find((video) => video.layout === 'wide') ?? null;
  // 换一换：仅重排 grid / compact 的渲染序（wide 仅 1 条不变）；不换 count / testid / 过滤集合
  const gridVideos = rotateVideos(
    filtered.filter((video) => video.layout === 'grid'),
    session.shuffleSeed,
  );
  const compactVideos = rotateVideos(
    filtered.filter((video) => video.layout === 'compact'),
    session.shuffleSeed,
  );
  const followed = (video: PreviewVideo): boolean => PREVIEW_FOLLOWED_IDS.has(video.id);

  const trimmedQuery = session.query.trim();
  const canClear = trimmedQuery !== '';
  // R6：canAll 不再含 mode（动态内容模式已删除）—— 非「全部分区」或有搜索词时可回到全部
  const canAll = session.activeChannel !== 'all' || canClear;
  const showCount = contentState === 'ready' || contentState === 'empty';
  const shuffleDisabled = filtered.length <= 1;

  // 换一换点击：seed+1（上层）+ sr-only live 播报 + Toast（data-spin 由 Resultbar 自持）
  const handleShuffleClick = (): void => {
    if (shuffleDisabled) return;
    props.onShuffle();
    setShuffleLive(`已换一换（本地模拟），当前展示 ${filtered.length} 条`);
    showToast({ message: '已换一换（本地模拟）', kind: 'info', durationMs: 1800 });
  };
  const emptyPrimary = canClear
    ? { label: '清除搜索', testId: 'preview-empty-clear', onAction: props.onClearSearch }
    : canAll
      ? { label: '查看全部', testId: 'preview-empty-all', onAction: props.onShowAll }
      : undefined;
  const emptySecondary =
    canClear && canAll
      ? { label: '查看全部', testId: 'preview-empty-all', onAction: props.onShowAll }
      : undefined;

  return (
    <div
      ref={rootRef}
      class="pv-root"
      id="pv-root"
      data-testid="preview-root"
      data-pv-beautify={flags.beautify ? 'on' : 'off'}
      data-pv-hover={flags.hoverFx ? 'on' : 'off'}
      data-pv-motion={flags.motion ? 'on' : 'off'}
      data-pv-material={flags.material}
      data-pv-wallpaper={flags.wallpaper}
      data-pv-fx-fallback={flags.fxFallback ?? undefined}
      data-pv-fx-probe={probe ? 'on' : undefined}
      data-pv-w={navTier}
      data-pv-clean-follow={props.pluma.cleanFollow ? 'on' : 'off'}
      data-pv-clean-duration={props.pluma.cleanDuration ? 'on' : 'off'}
    >
      <div
        ref={contentRef}
        class="pv-content"
        id="pv-content"
        data-testid="preview-content"
        data-pv-state={contentState}
        aria-busy={contentState === 'loading' ? 'true' : undefined}
        role="region"
        aria-label="内容区（含导航）"
      >
        <PreviewTopNav
          session={session}
          tier={navTier}
          tight={navTight}
          unread={unread}
          dynamicUnread={props.dynamicUnread}
          openEntry={openEntry}
          createView={createView}
          searchExpanded={searchExpanded}
          navLive={navLive}
          elevated={immersive}
          uploadActive={uploadActive}
          searchInputRef={searchInputRef}
          searchToggleRef={searchToggleRef}
          slotRef={slotRef}
          onQuery={props.onQuery}
          onNav={handleNavClick}
          onToggleEntry={toggleEntry}
          onSubmit={() => openUploadDialog('submit')}
          onOpenSearch={openSearch}
          onSearchFocusOut={handleSearchFocusOut}
          onClearSearchInput={handleClearSearchInput}
        />

        <PreviewResultbar
          countText={countText}
          showCount={showCount}
          showShuffle={contentState === 'ready'}
          shuffleDisabled={shuffleDisabled}
          shuffleLive={shuffleLive}
          onShuffle={handleShuffleClick}
        />

        {contentState === 'loading' ? (
          <div class="pv-skeleton" data-testid="preview-loading" role="status">
            <span class="mx-sr-only">正在加载内容（模拟）…</span>
            <div class="pv-skeleton__wide" aria-hidden="true">
              <Skeleton variant="rect" width={280} height={158} />
              <div class="pv-skeleton__lines">
                <Skeleton variant="text" width="62%" height={18} />
                <Skeleton variant="text" width="36%" />
              </div>
            </div>
            <div class="pv-skeleton__grid" aria-hidden="true">
              {SKELETON_CELLS.map((cell) => (
                <div class="pv-skeleton__cell" key={cell}>
                  <Skeleton variant="rect" height={104} />
                  <Skeleton variant="text" width="86%" />
                  <Skeleton variant="text" width="54%" />
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {contentState === 'error' ? (
          <StateView
            tone="error"
            title="内容加载失败（模拟）"
            description="这是本地演示状态，点击「重试」回到正常内容。"
            actionLabel="重试"
            onAction={props.onRetry}
            testId="preview-error"
            actionTestId="preview-retry"
          />
        ) : null}

        {contentState === 'empty' ? (
          <StateView
            tone="empty"
            title="没有找到视频"
            description="调整搜索关键词或切回「全部」频道；数据全部为本地模拟。"
            testId="preview-empty"
            actionLabel={emptyPrimary?.label}
            onAction={emptyPrimary?.onAction}
            actionTestId={emptyPrimary?.testId}
            secondaryActionLabel={emptySecondary?.label}
            onSecondaryAction={emptySecondary?.onAction}
            secondaryActionTestId={emptySecondary?.testId}
          />
        ) : null}

        {contentState === 'ready' ? (
          <>
            {wideVideo ? (
              <WideCard
                video={wideVideo}
                onOpenDetail={props.onOpenDetail}
                qualityDemo={props.pluma.qualityDemo}
                followed={followed(wideVideo)}
              />
            ) : null}
            {gridVideos.length > 0 ? (
              <div class="pv-grid">
                {gridVideos.map((video) => (
                  <GridCard
                    key={video.id}
                    video={video}
                    onOpenDetail={props.onOpenDetail}
                    followed={followed(video)}
                  />
                ))}
              </div>
            ) : null}
            {compactVideos.length > 0 ? (
              <div class="pv-compact-list">
                {compactVideos.map((video) => (
                  <CompactCard
                    key={video.id}
                    video={video}
                    onOpenDetail={props.onOpenDetail}
                    followed={followed(video)}
                  />
                ))}
              </div>
            ) : null}
          </>
        ) : null}
      </div>

      {/* P1 边缘小工具（回到顶部 / 反馈）：绝对定位在 #pv-root 右下，不进滚动流 */}
      <PreviewEdgeTools
        scrollRef={contentRef}
        onFeedback={() => props.onNoticeToast('已收到反馈（本地模拟，不发起真实提交）')}
      />

      <PreviewEntryPopups
        openEntry={openEntry}
        anchor={anchor}
        createView={createView}
        layoutKey={layoutKey}
        session={session}
        navOverflow={overflowNav}
        showQuickLinks={props.showQuickLinks}
        solid={flags.fxFallback !== null}
        elevated={immersive}
        onCloseEntry={closeEntry}
        onNavSelect={handleNavMoreSelect}
        onSelectAccountMore={selectAccountMore}
        onChannel={props.onChannel}
        onSelectHome={props.onSelectHome}
        onCreateView={setCreateView}
        onUploadOpen={() => openUploadDialog('create')}
        onOpenDetailFromPanel={openDetailFromPanel}
        onToggleFavorite={props.onToggleFavorite}
        onRemoveHistory={props.onRemoveHistory}
        onClearHistory={props.onClearHistory}
        onCheckIn={props.onCheckIn}
        onMarkAllRead={props.onMarkAllRead}
        onNoticeToast={props.onNoticeToast}
        onShowAll={props.onShowAll}
      />

      <PreviewUploadDialog
        open={uploadOpen}
        motion={flags.motion}
        onClose={() => setUploadOpen(false)}
        onSave={props.onSaveDraft}
        onSuccess={handleUploadSuccess}
      />
    </div>
  );
}
