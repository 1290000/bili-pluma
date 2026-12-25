import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { showToast } from '@ui-kit/lib/toast';
import { Button } from '@ui-kit/Button';
import { BottomSheet, Dialog } from '@ui-kit/Dialog';
import { TextField } from '@ui-kit/Field';
import type { MenuItemDef } from '@ui-kit/Menu';
import { ContextMenu, DropdownMenu } from '@ui-kit/Menu';
import { Popover, Tooltip } from '@ui-kit/Popover';
import { SectionPage, ShowBlock } from '../ui/ShowBlock';

const SORT_ITEMS: readonly MenuItemDef[] = [
  { id: 'smart', label: '综合排序', icon: 'sparkle' },
  { id: 'latest', label: '最新发布', icon: 'clock' },
  { id: 'plays', label: '最多播放', icon: 'play' },
  { id: 'danmaku', label: '最多弹幕', icon: 'message' },
  { id: 'saved', label: '仅看已收藏', icon: 'bookmark', dividerBefore: true, disabled: true },
  { id: 'block', label: '屏蔽该 UP 主', icon: 'close', danger: true, shortcut: 'Shift+B' },
];

const CONTEXT_ITEMS: readonly MenuItemDef[] = [
  { id: 'copy', label: '复制视频链接', icon: 'copy' },
  { id: 'later', label: '加入稍后再看', icon: 'clock' },
  { id: 'cache', label: '缓存到本地', icon: 'download' },
  { id: 'hide', label: '不再推荐此内容', icon: 'close', dividerBefore: true, danger: true },
];

const SHARE_TARGETS: readonly {
  id: string;
  label: string;
  icon: 'message' | 'share' | 'copy' | 'bookmark';
}[] = [
  { id: 'msg', label: '私信', icon: 'message' },
  { id: 'share', label: '分享', icon: 'share' },
  { id: 'copy', label: '复制链接', icon: 'copy' },
  { id: 'later', label: '稍后再看', icon: 'bookmark' },
];

export function OverlaysSection(): JSX.Element {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [modalName, setModalName] = useState('');
  const [modalError, setModalError] = useState<string | undefined>(undefined);
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [popoverAnchor, setPopoverAnchor] = useState<HTMLElement | null>(null);
  const [flipOpen, setFlipOpen] = useState(false);
  const [flipAnchor, setFlipAnchor] = useState<HTMLElement | null>(null);
  const [flipBoundary, setFlipBoundary] = useState<{ width: number; height: number } | null>(null);
  const [sort, setSort] = useState('smart');
  const [contextPoint, setContextPoint] = useState<{ x: number; y: number } | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [glassOpen, setGlassOpen] = useState(false);

  const popoverHostRef = useRef<HTMLSpanElement>(null);
  const flipHostRef = useRef<HTMLSpanElement>(null);
  const flipStageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setPopoverAnchor(popoverHostRef.current);
    setFlipAnchor(flipHostRef.current);
  }, []);

  const openModal = (): void => {
    setModalName('');
    setModalError(undefined);
    setModalOpen(true);
  };

  const submitModal = (): void => {
    const name = modalName.trim();
    if (name.length === 0) {
      setModalError('请输入收藏夹名称');
      return;
    }
    setModalOpen(false);
    showToast({ message: `已创建收藏夹「${name}」`, kind: 'success' });
  };

  const toggleFlip = (): void => {
    if (flipOpen) {
      setFlipOpen(false);
      return;
    }
    const stage = flipStageRef.current;
    if (stage) {
      const rect = stage.getBoundingClientRect();
      setFlipBoundary({ width: window.innerWidth, height: rect.bottom + 24 });
    }
    setFlipOpen(true);
  };

  const sortLabel = SORT_ITEMS.find((item) => item.id === sort)?.label ?? sort;

  return (
    <SectionPage
      id="overlays"
      eyebrow="Components · 浮层"
      title="Overlays"
      lead="Dialog、Modal（表单）、Popover（含边缘翻转）、Dropdown Menu、Tooltip、Context Menu 与 Bottom Sheet 七种浮层，全部桌面化处理：居中 Dialog、锚定 Popover、光标处右键菜单、底部居中的短 Bottom Sheet，所有浮层都有完整的键盘与焦点行为。"
    >
      <ShowBlock
        id="overlays-dialog"
        eyebrow="Overlays · 对话框"
        title="Dialog 与 Modal（表单）"
        description="Dialog 宽 420 / r32；Modal（width=md）宽 520。打开时 pushModal 锁滚动 + #app inert，焦点进入 data-autofocus 主按钮，Tab 循环不逃逸；ESC / 遮罩 / 关闭按钮关闭后焦点回到触发按钮。"
        tokens={[
          '--mui-size-dialog-max',
          '--mui-size-modal-max',
          '--mui-radius-xl',
          '--mui-elevation-4',
          '--mui-color-scrim',
          '--mui-z-overlay',
        ]}
        source="Dialog.kt · 圆角 32dp · scrim 30%/60% · 进出 300ms spring / 200ms out"
      >
        <div class="ov-row">
          <div class="ov-trigger">
            <Button
              variant="filled"
              testId="dialog-open-button"
              onClick={() => setDialogOpen(true)}
            >
              打开 Dialog
            </Button>
            <span class="ov-trigger__cap">width=sm · 420</span>
          </div>
          <div class="ov-trigger">
            <Button variant="tonal" testId="modal-open-button" onClick={openModal}>
              打开 Modal 表单
            </Button>
            <span class="ov-trigger__cap">width=md · 520 · 含校验</span>
          </div>
        </div>
        <Dialog
          open={dialogOpen}
          onClose={() => setDialogOpen(false)}
          title="应用新配色？"
          description="这会把 Showcase 的主强调色切到 MIUIX 推荐的 HyperOS 4 蓝，并同步更新所有已打开的界面。"
          testId="dialog"
          actions={
            <>
              <Button variant="text" testId="dialog-cancel" onClick={() => setDialogOpen(false)}>
                取消
              </Button>
              <Button
                variant="filled"
                testId="dialog-primary"
                autoFocus
                onClick={() => {
                  setDialogOpen(false);
                  showToast({ message: '已应用新配色', kind: 'success' });
                }}
              >
                应用新配色
              </Button>
            </>
          }
        >
          <p>
            配色只影响 emphasis 类令牌（primary / primary-soft /
            primary-text），不会改变页面底与卡片层级；随时可以在 Design Tokens 区核对数值。
          </p>
        </Dialog>
        <Dialog
          open={modalOpen}
          onClose={() => setModalOpen(false)}
          title="新建收藏夹"
          description="表单校验演示：名称为空时提交会在输入框下方显示 error-text 提示，焦点保持不动。"
          width="md"
          testId="modal"
          actions={
            <>
              <Button variant="text" onClick={() => setModalOpen(false)}>
                取消
              </Button>
              <Button variant="filled" testId="modal-submit" autoFocus onClick={submitModal}>
                创建收藏夹
              </Button>
            </>
          }
        >
          <TextField
            label="收藏夹名称"
            value={modalName}
            onChange={(next) => {
              setModalName(next);
              if (modalError && next.trim().length > 0) setModalError(undefined);
            }}
            error={modalError}
            helper="最多 20 个字 · 回车可直接提交"
            maxLength={20}
            clearable
            testId="modal-name"
          />
        </Dialog>
      </ShowBlock>

      <ShowBlock
        id="overlays-popover"
        eyebrow="Overlays · 气泡"
        title="Popover（锚定 · 自动翻转）与 Tooltip"
        description="Popover 挂到 Portal，按锚点计算位置并夹在视口内；下面第二个触发器位于容器底部，点击后空间不足会自动向上翻（data-placement 变为 top-start）。Tooltip 悬停 / 聚焦 400ms 出现、离开 150ms 消失、ESC 可关。"
        tokens={[
          '--mui-z-popover',
          '--mui-z-tooltip',
          '--mui-radius-m',
          '--mui-elevation-2',
          '--mui-size-tooltip-max',
        ]}
      >
        <div class="ov-popover-row">
          <span class="mx-anchor" ref={popoverHostRef}>
            <Button
              variant="outlined"
              icon="info"
              testId="popover-open-button"
              ariaHasPopup="dialog"
              ariaExpanded={popoverOpen}
              onClick={() => setPopoverOpen((prev) => !prev)}
            >
              打开 Popover
            </Button>
          </span>
          <Tooltip label="悬停 400ms 出现 · 离开 150ms 消失 · ESC 关闭" testId="tooltip">
            <Button variant="tonal" icon="message" testId="tooltip-trigger">
              Tooltip 触发器
            </Button>
          </Tooltip>
        </div>
        <Popover
          open={popoverOpen}
          anchor={popoverAnchor}
          onClose={() => setPopoverOpen(false)}
          placement="bottom-start"
          role="dialog"
          ariaLabel="快捷信息"
          testId="popover"
          gap={8}
        >
          <div class="ov-pop">
            <p class="ov-pop__title">锚定 Popover</p>
            <p class="ov-pop__text">
              fixed 定位 + 自动翻转 + 视口 clamp + maxHeight 滚动；外部点击或 ESC
              关闭后焦点回到触发按钮。
            </p>
            <div class="ov-pop__actions">
              <Button variant="text" size="sm" onClick={() => setPopoverOpen(false)}>
                关闭
              </Button>
              <Button
                variant="tonal"
                size="sm"
                onClick={() => {
                  setPopoverOpen(false);
                  showToast({ message: '已复制参数', kind: 'info', durationMs: 2200 });
                }}
              >
                复制参数
              </Button>
            </div>
          </div>
        </Popover>

        <div class="ov-flip" ref={flipStageRef}>
          <p class="ov-flip__hint">容器底部触发器：空间不足时向上翻转</p>
          <span class="mx-anchor" ref={flipHostRef}>
            <Button
              variant="outlined"
              icon="arrow-up"
              testId="popover-flip-button"
              ariaHasPopup="dialog"
              ariaExpanded={flipOpen}
              onClick={toggleFlip}
            >
              边缘翻转 Popover
            </Button>
          </span>
          <Popover
            open={flipOpen}
            anchor={flipAnchor}
            onClose={() => setFlipOpen(false)}
            placement="bottom-start"
            role="dialog"
            ariaLabel="翻转提示"
            testId="popover-flip"
            gap={8}
            boundary={flipBoundary ?? undefined}
          >
            <div class="ov-pop">
              <p class="ov-pop__title">空间不足 → 向上翻</p>
              <p class="ov-pop__text">
                首选 bottom-start 放不下时自动改为 top-start，并保持水平左对齐与视口内 clamp。
              </p>
            </div>
          </Popover>
        </div>
      </ShowBlock>

      <ShowBlock
        id="overlays-menu"
        eyebrow="Overlays · 菜单"
        title="Dropdown Menu 与 Context Menu"
        description="Dropdown：Button 触发器（aria-haspopup=menu）+ MenuList；上下方向键循环、Home/End、Tab 关闭。Context Menu：在右侧拦截区点击右键（浏览器菜单被 preventDefault），出现在光标处并贴边翻转。"
        tokens={['--mui-size-menu-min', '--mui-size-menu-max', '--mui-z-popover', '--mui-radius-s']}
      >
        <div class="ov-menu-row">
          <div class="ov-menu-cell">
            <p class="ov-sub">Dropdown Menu</p>
            <DropdownMenu
              label={`排序：${sortLabel}`}
              icon="list"
              items={SORT_ITEMS}
              onSelect={(id) => {
                if (id === 'block') {
                  showToast({
                    message: '已屏蔽该 UP 主（演示）',
                    kind: 'warning',
                    durationMs: 2400,
                  });
                  return;
                }
                setSort(id);
                showToast({
                  message: `排序切换为：${SORT_ITEMS.find((item) => item.id === id)?.label ?? id}`,
                  kind: 'info',
                  durationMs: 2400,
                });
              }}
              triggerTestId="dropdown-open-button"
              menuTestId="dropdown-menu"
            />
            <p class="ov-readout">
              sort = <code>{sort}</code>
            </p>
          </div>
          <div class="ov-menu-cell ov-menu-cell--grow">
            <p class="ov-sub">Context Menu（右键点击下方区域）</p>
            <div
              class="ov-context-area"
              data-testid="context-area"
              onContextMenu={(event) => {
                event.preventDefault();
                setContextPoint({ x: event.clientX, y: event.clientY });
              }}
            >
              <span class="ov-context-area__title">视频：HyperOS 4 动效拆解</span>
              <span class="ov-context-area__hint">在此区域点击右键</span>
            </div>
          </div>
        </div>
        <ContextMenu
          point={contextPoint}
          items={CONTEXT_ITEMS}
          onSelect={(id) => {
            const label = CONTEXT_ITEMS.find((item) => item.id === id)?.label ?? id;
            showToast({ message: `右键菜单：${label}`, kind: 'info', durationMs: 2400 });
          }}
          onClose={() => setContextPoint(null)}
        />
      </ShowBlock>

      <ShowBlock
        id="overlays-sheet"
        eyebrow="Overlays · 底部面板"
        title="Bottom Sheet（桌面化）"
        description="桌面端不照搬手机全屏抽屉：最大宽 520、底部居中、顶角 r28、底部贴边；把手可以向下拖拽（超过 120px 或快速甩动）关闭，也可用 ESC / 遮罩 / 关闭按钮。"
        tokens={[
          '--mui-size-sheet-max',
          '--mui-radius-sheet',
          '--mui-elevation-4',
          '--mui-ease-sheet',
          '--mui-dur-slower',
        ]}
      >
        <div class="ov-row">
          <div class="ov-trigger">
            <Button
              variant="tonal"
              icon="share"
              testId="sheet-open-button"
              onClick={() => setSheetOpen(true)}
            >
              打开 Bottom Sheet
            </Button>
            <span class="ov-trigger__cap">max 520 · 顶角 r28 · 把手可拖拽关闭</span>
          </div>
        </div>
        <BottomSheet
          open={sheetOpen}
          onClose={() => setSheetOpen(false)}
          title="分享到"
          testId="bottom-sheet"
          actions={
            <Button variant="tonal" size="sm" onClick={() => setSheetOpen(false)}>
              完成
            </Button>
          }
        >
          <p class="ov-sheet__desc">选择一个分享目标；BottomSheet 关闭后焦点回到触发按钮。</p>
          <div class="ov-sheet__grid">
            {SHARE_TARGETS.map((target) => (
              <Button
                key={target.id}
                variant="tonal"
                size="sm"
                icon={target.icon}
                fullWidth
                onClick={() => {
                  setSheetOpen(false);
                  showToast({
                    message: `已选择分享目标：${target.label}`,
                    kind: 'success',
                    durationMs: 2400,
                  });
                }}
              >
                {target.label}
              </Button>
            ))}
          </div>
        </BottomSheet>
      </ShowBlock>

      <ShowBlock
        id="overlays-glass-dialog"
        eyebrow="Overlays · 玻璃对话框"
        title="Glass Dialog（柔光玻璃示例）"
        description="Dialog 的 glass 变体（surface=glass）：背景 / 边 / 影读 --mui-mat-glass-*，backdrop-filter 用 --mui-mat-glass-filter-surface（blur 24px / saturate 1.6，网页近似，不取上游 60dp）。圆角 r32 / 宽 420 / 内距 24 不变；模糊不支持、减少透明或性能受限时自动回退实色。"
        tokens={[
          '--mui-mat-glass-bg',
          '--mui-mat-glass-filter-surface',
          '--mui-mat-glass-edge',
          '--mui-mat-glass-shadow',
          '--mui-radius-xl',
        ]}
        source="GlassDialog.kt · RoundCorner 32dp · GlassDefaults blurRadius 60dp（网页近似 24px，不取 60dp）· main 快照 @797f6c2"
      >
        <div class="ov-row">
          <div class="ov-trigger">
            <Button
              variant="tonal"
              testId="glass-dialog-open-button"
              onClick={() => setGlassOpen(true)}
            >
              打开 Glass Dialog（示例）
            </Button>
            <span class="ov-trigger__cap">surface=glass · blur 24px · r32 · 420</span>
          </div>
        </div>
        <Dialog
          open={glassOpen}
          onClose={() => setGlassOpen(false)}
          title="Glass Dialog 示例"
          width="sm"
          surface="glass"
          testId="glass-dialog"
          class="gd-demo"
        >
          <p>
            柔光玻璃为 CSS backdrop-filter 网页近似，不等价 Compose 材质；不取上游 60dp，采用 24px +
            saturate 1.6。打开时全页 backdrop-filter 仅此一处（遮罩之上 +1）。
          </p>
          <div class="gd-demo__actions">
            <Button
              variant="tonal"
              testId="glass-dialog-btn-tonal"
              onClick={() => {
                setGlassOpen(false);
                showToast({
                  message: 'Glass Dialog：普通操作（模拟）',
                  kind: 'info',
                  durationMs: 2200,
                });
              }}
            >
              Normal
            </Button>
            <Button
              variant="filled"
              testId="glass-dialog-btn-primary"
              onClick={() => {
                setGlassOpen(false);
                showToast({
                  message: 'Glass Dialog：主要操作（模拟）',
                  kind: 'success',
                  durationMs: 2200,
                });
              }}
            >
              Primary
            </Button>
            <Button
              variant="danger"
              testId="glass-dialog-btn-destructive"
              onClick={() => {
                setGlassOpen(false);
                showToast({
                  message: 'Glass Dialog：危险操作（模拟）',
                  kind: 'warning',
                  durationMs: 2200,
                });
              }}
            >
              Destructive
            </Button>
          </div>
        </Dialog>
      </ShowBlock>
    </SectionPage>
  );
}
