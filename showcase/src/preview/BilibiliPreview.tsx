import type { JSX } from 'preact';
import { createPortal } from 'preact/compat';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { useFxState } from '../lib/fx';
import { useFxPerfFallback } from '../lib/fx-perf';
import { usePlumaPanelSettings } from '../lib/pluma-panel-store';
import { usePreviewSettings } from '../lib/preview-store';
import { useThemeMode } from '../lib/theme';
import { showToast } from '@ui-kit/lib/toast';
import type { PreviewVideo } from './mock-data';
import {
  PREVIEW_CHANNELS,
  PREVIEW_VIDEOS,
  WALLPAPER_GRADIENT_DARK,
  WALLPAPER_GRADIENT_LIGHT,
  WALLPAPER_TEXTURE_DARK,
  WALLPAPER_TEXTURE_LIGHT,
} from './mock-data';
import type { PreviewUploadValues } from './PreviewCreateFlows';
import { PreviewDemoBar } from './PreviewDemoBar';
import { PreviewDetail } from './PreviewDetail';
import { PreviewImmersive } from './PreviewImmersive';
import { PreviewPanel } from './PreviewPanel';
import type { PlumaTab } from './PreviewPanel';
import { PreviewStage, PreviewSurface } from './PreviewSurface';
import type {
  DemoState,
  PreviewHomeDefault,
  PreviewSessionState,
  WallpaperKind,
} from './preview-session';
import {
  PREVIEW_CHANNEL_LOADING_MS,
  createPreviewSession,
  filterVideos,
  formatCountText,
  resolveContentState,
  upsertHistory,
} from './preview-session';

/**
 * Bilibili 首页模拟区（本地模拟数据，不连接 B 站）：
 * 状态所有者 + 视图编排 —— 会话态（query / activeChannel / activeNav / homeDefault / shuffleSeed /
 * watchLater / favorites / history / membership / drafts / demoState / channelLoading / wallpaper / detailId /
 * immersive）提升到这里，纯函数在 preview-session.ts；设置来自 preview-store（8 字段，持久化）+
 * pluma-panel-store（3 字段：qualityDemo / cleanDuration / cleanFollow）；渲染 PreviewStage（普通 + 沉浸）
 * + PreviewSurface + 单实例 PreviewPanel（portal 容器在普通 / 沉浸 stage 的 .pv-panel-host 间搬移）+
 * PreviewDemoBar + PreviewDetail + PreviewImmersive；Preview 级回退（manual / performance）写 .pv-stage 与
 * #pv-root。加载为本地固定 320ms 模拟（无真实请求）。R6 已删除 Banner / Hub / 推广位 / 动态内容模式。
 */
export function BilibiliPreview(): JSX.Element {
  const settings = usePreviewSettings();
  const plumaSettings = usePlumaPanelSettings();
  const theme = useThemeMode();
  const fxState = useFxState();
  const stageRef = useRef<HTMLElement>(null);
  const immersiveStageRef = useRef<HTMLElement>(null);
  const [session, setSession] = useState<PreviewSessionState>(createPreviewSession);
  const [panelOpen, setPanelOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<PlumaTab>('display');
  const [unread, setUnread] = useState(true);
  const [dynamicUnread, setDynamicUnread] = useState(true);
  const detailRef = useRef<PreviewVideo | null>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const channelTimer = useRef<number | null>(null);
  const demoTimer = useRef<number | null>(null);

  // ── 单实例 Pluma 面板跨 stage 迁移（方案 A′）──
  // 稳定 portal 容器（创建一次）；layout effect 把它 appendChild 到当前激活 stage 的 .pv-panel-host；
  // DOM 整体搬移不重挂 → 组件 state / 输入值 / 同一节点保留（[data-testid=preview-panel] 恒 1）。
  const slotElRef = useRef<HTMLDivElement | null>(null);
  if (slotElRef.current === null && typeof document !== 'undefined') {
    const el = document.createElement('div');
    el.className = 'pv-panel-slot';
    slotElRef.current = el;
  }
  const slotEl = slotElRef.current;
  const hostEls = useRef<{ normal: HTMLDivElement | null; immersive: HTMLDivElement | null }>({
    normal: null,
    immersive: null,
  });
  const [, bumpHosts] = useState(0);
  const hostCbRef = useRef<{
    normal: (el: HTMLDivElement | null) => void;
    immersive: (el: HTMLDivElement | null) => void;
  } | null>(null);
  if (hostCbRef.current === null) {
    hostCbRef.current = {
      normal: (el) => {
        hostEls.current.normal = el;
        bumpHosts((n) => n + 1);
      },
      immersive: (el) => {
        hostEls.current.immersive = el;
        bumpHosts((n) => n + 1);
      },
    };
  }
  const hostCallbacks = hostCbRef.current;
  const activeStageRef = session.immersive ? immersiveStageRef : stageRef;
  // 首帧先让 slot 落到当前宿主再挂载 portal：
  // FloatingPanel 的 stage 测量 effect 只在 stageRef 变化时重跑，而 portal 子树在父提交的 diff 期就提交
  // （此时本轮新挂载的 stage ref 尚未 apply）→ 必须先提交一次再把面板挂进去，确保 stageRef.current 已可用。
  const [slotMounted, setSlotMounted] = useState(false);

  useLayoutEffect(() => {
    const slot = slotElRef.current;
    const host = session.immersive ? hostEls.current.immersive : hostEls.current.normal;
    if (slot && host && slot.parentNode !== host) {
      host.appendChild(slot);
      if (!slotMounted) setSlotMounted(true);
    }
  });

  // 卸载清理本地定时器
  useEffect(
    () => () => {
      if (channelTimer.current !== null) window.clearTimeout(channelTimer.current);
      if (demoTimer.current !== null) window.clearTimeout(demoTimer.current);
    },
    [],
  );

  // 设置 → CSS 变量（所有 .pv-stage + 唯一 #pv-root；面板的 clamp 圆角也读 --pv-card-radius）
  useLayoutEffect(() => {
    const apply = (el: Element | null): void => {
      if (!(el instanceof HTMLElement)) return;
      el.style.setProperty('--pv-card-radius', `${settings.cardRadius}px`);
      el.style.setProperty('--pv-bg-alpha', `${settings.bgAlpha / 100}`);
      el.style.setProperty('--pv-wallpaper-alpha', settings.beautify ? '1' : '0');
    };
    document.querySelectorAll('.pv-stage').forEach(apply);
    apply(document.getElementById('pv-root'));
  }, [settings, session.immersive]);

  const filtered = filterVideos(PREVIEW_VIDEOS, session.query, session.activeChannel);
  const channelName =
    PREVIEW_CHANNELS.find((channel) => channel.id === session.activeChannel)?.name ?? null;
  const contentState = resolveContentState(session, filtered.length);
  const countText = formatCountText(filtered.length, channelName, session.query);

  // 生效 glass 表面存在且未被 manual / 全局回退禁用时启用性能探针（hook 前先算好）
  const glassActive =
    !settings.fxFallback &&
    fxState.fallback === null &&
    settings.beautify &&
    ((settings.cardMaterial === 'glass' && contentState === 'ready') || panelOpen);
  const perf = useFxPerfFallback(glassActive);
  const previewFallback: 'manual' | 'performance' | null = settings.fxFallback
    ? 'manual'
    : perf.fallback
      ? 'performance'
      : null;

  const detailVideo = session.detailId
    ? (PREVIEW_VIDEOS.find((video) => video.id === session.detailId) ?? null)
    : null;
  if (detailVideo) detailRef.current = detailVideo;
  const shownDetail = detailVideo ?? detailRef.current;
  const detailOpen = session.detailId !== null;
  const watchLater = shownDetail ? session.watchLater.has(shownDetail.id) : false;
  const favorite = shownDetail ? session.favorites.has(shownDetail.id) : false;

  const wallpaperBg =
    session.wallpaper === 'texture'
      ? theme.resolved === 'dark'
        ? WALLPAPER_TEXTURE_DARK
        : WALLPAPER_TEXTURE_LIGHT
      : theme.resolved === 'dark'
        ? WALLPAPER_GRADIENT_DARK
        : WALLPAPER_GRADIENT_LIGHT;

  const clearChannelTimer = (): void => {
    if (channelTimer.current !== null) {
      window.clearTimeout(channelTimer.current);
      channelTimer.current = null;
    }
  };

  const clearDemoTimer = (): void => {
    if (demoTimer.current !== null) {
      window.clearTimeout(demoTimer.current);
      demoTimer.current = null;
    }
  };

  const handleQuery = (query: string): void => {
    // 搜索输入永不触发 loading；改词重置换一换 seed（0 = 原序）
    setSession((s) => (s.query === query ? s : { ...s, query, shuffleSeed: 0 }));
  };

  /** 重设频道切换 320ms 骨架计时器（先清旧 timer，防连续切换悬挂） */
  const scheduleChannelLoading = (): void => {
    clearChannelTimer();
    channelTimer.current = window.setTimeout(() => {
      channelTimer.current = null;
      setSession((s) => ({ ...s, channelLoading: false }));
    }, PREVIEW_CHANNEL_LOADING_MS);
  };

  // 分区切换（R6）：changed 才清旧 timer / loading 仅 changed && demoState==='ready'；
  // 同项再点 → seed 归 0、不 loading、不 clear 旧 timer；仅 query / homeDefault 变化不 loading。
  const handleChannel = (id: string): void => {
    const changed = session.activeChannel !== id;
    const shouldLoad = changed && session.demoState === 'ready';
    if (changed) clearChannelTimer();
    setSession((s) => ({
      ...s,
      activeChannel: id,
      shuffleSeed: 0,
      channelLoading: shouldLoad ? true : changed ? false : s.channelLoading,
    }));
    if (shouldLoad) scheduleChannelLoading();
  };

  // 分区浮层默认组（热门 / 全部）：activeChannel='all' + query='' + homeDefault=kind + seed 0；
  // 仅 prev!=='all' && demoState==='ready' 才走 320ms 骨架（纯选择态切换不 loading）。
  const handleSelectHome = (kind: PreviewHomeDefault): void => {
    const changed = session.activeChannel !== 'all';
    const shouldLoad = changed && session.demoState === 'ready';
    if (changed) clearChannelTimer();
    setSession((s) => ({
      ...s,
      activeChannel: 'all',
      query: '',
      homeDefault: kind,
      shuffleSeed: 0,
      channelLoading: shouldLoad ? true : changed ? false : s.channelLoading,
    }));
    if (shouldLoad) scheduleChannelLoading();
  };

  // 换一换：只推进 seed（旋转由 PreviewSurface 纯函数派生；count / testid / 过滤不变）
  const handleShuffle = (): void => {
    setSession((s) => ({ ...s, shuffleSeed: s.shuffleSeed + 1 }));
  };

  const handleNav = (id: string): void => {
    setSession((s) => ({ ...s, activeNav: id }));
  };

  const handleDemoState = (next: DemoState): void => {
    clearDemoTimer();
    clearChannelTimer();
    setSession((s) => ({ ...s, demoState: next, shuffleSeed: 0, channelLoading: false }));
    if (next === 'loading') {
      demoTimer.current = window.setTimeout(() => {
        demoTimer.current = null;
        setSession((s) => ({ ...s, demoState: 'ready' }));
      }, PREVIEW_CHANNEL_LOADING_MS);
    }
  };

  const handleWallpaper = (next: WallpaperKind): void => {
    setSession((s) => (s.wallpaper === next ? s : { ...s, wallpaper: next }));
  };

  const handleRetry = (): void => {
    clearChannelTimer();
    clearDemoTimer();
    setSession((s) => ({ ...s, demoState: 'loading', shuffleSeed: 0, channelLoading: false }));
    demoTimer.current = window.setTimeout(() => {
      demoTimer.current = null;
      setSession((s) => ({ ...s, demoState: 'ready' }));
    }, PREVIEW_CHANNEL_LOADING_MS);
  };

  const handleOpenDetail = (video: PreviewVideo): void => {
    // 任意入口打开详情都写观看历史：已有 → 保留进度并置顶「今天」；没有 → 今天首位、progress 0
    setSession((s) => ({ ...s, detailId: video.id, history: upsertHistory(s.history, video.id) }));
  };

  const handleCloseDetail = (): void => {
    setSession((s) => (s.detailId === null ? s : { ...s, detailId: null }));
  };

  const handleClearSearch = (): void => {
    handleQuery('');
  };

  const handleShowAll = (): void => {
    // 空态「查看全部」：清 timer；切「全部」+ 清空搜索 + homeDefault 回 'all' + 换一换 seed 回 0 + 强制不 loading
    clearChannelTimer();
    setSession((s) => ({
      ...s,
      activeChannel: 'all',
      query: '',
      homeDefault: 'all',
      shuffleSeed: 0,
      channelLoading: false,
    }));
  };

  const handleImmersiveOpen = (): void => {
    returnFocusRef.current = document.querySelector<HTMLElement>(
      '[data-testid="preview-immersive-open"]',
    );
    setSession((s) => ({ ...s, detailId: null, immersive: true }));
  };

  const handleImmersiveClose = (): void => {
    setSession((s) => (s.immersive ? { ...s, immersive: false } : s));
  };

  const handleMarkAllRead = (): void => {
    setUnread(false);
    showToast({ message: '已全部标为已读', kind: 'info', durationMs: 2200 });
  };

  // 打开「动态」入口（直点 / 经账号更多）→ 清除动态未读点（本地会话级，不持久化）
  const handleDynamicOpen = (): void => {
    setDynamicUnread(false);
  };

  const handleNoticeToast = (message: string): void => {
    showToast({ message, kind: 'info', durationMs: 2200 });
  };

  // 大会员每日签到（本地模拟）：一次性 +5 成长值；已签到直接忽略（按钮同时 disabled）
  const handleCheckIn = (): void => {
    if (session.membership.checkedIn) return;
    setSession((s) =>
      s.membership.checkedIn
        ? s
        : {
            ...s,
            membership: { ...s.membership, growth: s.membership.growth + 5, checkedIn: true },
          },
    );
    showToast({ message: '已签到（模拟）：成长值 +5', kind: 'success', durationMs: 2200 });
  };

  // 历史删除单条：记录 {item, index} → 6s 撤销按原 index 插回（恢复原分组 / 原序 / 原进度）；
  // 若撤销前同 videoId 已被 upsert 回来 → 跳过（不重复插入）
  const handleRemoveHistory = (videoId: string): void => {
    const index = session.history.findIndex((item) => item.videoId === videoId);
    const item = index >= 0 ? session.history[index] : undefined;
    if (!item) return;
    const removed = item;
    setSession((s) => ({ ...s, history: s.history.filter((entry) => entry.videoId !== videoId) }));
    showToast({
      message: '已从历史移除',
      actionLabel: '撤销',
      durationMs: 6000,
      onAction: () =>
        setSession((s) => {
          if (s.history.some((entry) => entry.videoId === removed.videoId)) return s;
          const next = [...s.history];
          next.splice(Math.min(index, next.length), 0, removed);
          return { ...s, history: next };
        }),
    });
  };

  // 清空历史：快照 → 6s 撤销（仅当当前 history 仍为空才恢复快照）
  const handleClearHistory = (): void => {
    const snapshot = session.history;
    if (snapshot.length === 0) return;
    setSession((s) => ({ ...s, history: [] }));
    showToast({
      message: '已清空历史（模拟）',
      actionLabel: '撤销',
      durationMs: 6000,
      onAction: () => setSession((s) => (s.history.length === 0 ? { ...s, history: snapshot } : s)),
    });
  };

  // 视频投稿提交：draft-N（N = 现有草稿数 + 1，前插新→旧；不弹 Toast —— 关窗 + Toast 由 PreviewSurface 统一）
  const handleSaveDraft = (input: PreviewUploadValues): void => {
    setSession((s) => ({
      ...s,
      drafts: [
        {
          id: `draft-${s.drafts.length + 1}`,
          title: input.title,
          desc: input.desc,
          category: input.category,
          createdAt: Date.now(),
          status: 'draft',
        },
        ...s.drafts,
      ],
    }));
  };

  const toggleWatchLater = (video: PreviewVideo): void => {
    const was = session.watchLater.has(video.id);
    setSession((s) => {
      const next = new Set(s.watchLater);
      if (was) next.delete(video.id);
      else next.add(video.id);
      return { ...s, watchLater: next };
    });
    showToast({
      message: was ? '已取消稍后再看' : '已加入稍后再看',
      actionLabel: '撤销',
      durationMs: 6000,
      onAction: () =>
        setSession((s) => {
          const revert = new Set(s.watchLater);
          if (was) revert.add(video.id);
          else revert.delete(video.id);
          return { ...s, watchLater: revert };
        }),
    });
  };

  const toggleFavorite = (video: PreviewVideo): void => {
    const was = session.favorites.has(video.id);
    setSession((s) => {
      const next = new Set(s.favorites);
      if (was) next.delete(video.id);
      else next.add(video.id);
      return { ...s, favorites: next };
    });
    showToast({
      message: was ? '已取消收藏' : '已收藏',
      actionLabel: '撤销',
      durationMs: 6000,
      onAction: () =>
        setSession((s) => {
          const revert = new Set(s.favorites);
          if (was) revert.add(video.id);
          else revert.delete(video.id);
          return { ...s, favorites: revert };
        }),
    });
  };

  const renderSurface = (view: 'stage' | 'immersive'): JSX.Element => (
    <PreviewSurface
      view={view}
      flags={{
        beautify: settings.beautify,
        hoverFx: settings.hoverFx,
        motion: settings.motion,
        material: settings.cardMaterial,
        wallpaper: session.wallpaper,
        fxFallback: previewFallback,
      }}
      session={session}
      filtered={filtered}
      contentState={contentState}
      countText={countText}
      channelName={channelName}
      probe={perf.probing}
      unread={unread}
      dynamicUnread={dynamicUnread}
      pluma={plumaSettings}
      showQuickLinks={settings.showQuickLinks}
      onQuery={handleQuery}
      onChannel={handleChannel}
      onSelectHome={handleSelectHome}
      onShuffle={handleShuffle}
      onNav={handleNav}
      onOpenDetail={handleOpenDetail}
      onRetry={handleRetry}
      onClearSearch={handleClearSearch}
      onShowAll={handleShowAll}
      onMarkAllRead={handleMarkAllRead}
      onNoticeToast={handleNoticeToast}
      onToggleFavorite={toggleFavorite}
      onCheckIn={handleCheckIn}
      onRemoveHistory={handleRemoveHistory}
      onClearHistory={handleClearHistory}
      onSaveDraft={handleSaveDraft}
      onDynamicOpen={handleDynamicOpen}
    />
  );

  return (
    <>
      <PreviewStage stageRef={stageRef} wallpaperBg={wallpaperBg} fxFallback={previewFallback}>
        {session.immersive ? (
          <div
            class="pv-immersive-placeholder"
            data-testid="preview-immersive-placeholder"
            aria-hidden="true"
          />
        ) : (
          renderSurface('stage')
        )}
        {/* 空宿主：普通视图下 Pluma 面板 portal 容器挂这里（沉浸期间保持挂载，退出即回） */}
        <div class="pv-panel-host" ref={hostCallbacks.normal} />
      </PreviewStage>

      <PreviewDemoBar
        demoState={session.demoState}
        wallpaper={session.wallpaper}
        immersive={session.immersive}
        onDemoState={handleDemoState}
        onWallpaper={handleWallpaper}
        onImmersive={handleImmersiveOpen}
      />

      <PreviewDetail
        open={detailOpen}
        video={shownDetail}
        motion={settings.motion}
        watchLater={watchLater}
        favorite={favorite}
        onClose={handleCloseDetail}
        onToggleWatchLater={() => {
          if (shownDetail) toggleWatchLater(shownDetail);
        }}
        onToggleFavorite={() => {
          if (shownDetail) toggleFavorite(shownDetail);
        }}
      />

      <PreviewImmersive
        open={session.immersive}
        motion={settings.motion}
        onClose={handleImmersiveClose}
        returnFocusRef={returnFocusRef}
        escSuspended={panelOpen}
      >
        <PreviewStage
          stageRef={immersiveStageRef}
          wallpaperBg={wallpaperBg}
          fxFallback={previewFallback}
          testId={null}
        >
          {renderSurface('immersive')}
          <div class="pv-panel-host" ref={hostCallbacks.immersive} />
        </PreviewStage>
      </PreviewImmersive>

      {/* 唯一 PreviewPanel 实例：稳定 portal 容器在普通 / 沉浸 stage 的 .pv-panel-host 间搬移（方案 A′） */}
      {slotEl && slotMounted
        ? createPortal(
            <PreviewPanel
              stageRef={activeStageRef}
              activeTab={activeTab}
              onTabChange={setActiveTab}
              onOpenChange={(open) => {
                setPanelOpen(open);
                if (!open) setActiveTab('display');
              }}
              fx={{
                global: fxState.fallback,
                perf: perf.fallback,
                onRetryPerf: perf.retry,
              }}
            />,
            slotEl,
          )
        : null}
    </>
  );
}
