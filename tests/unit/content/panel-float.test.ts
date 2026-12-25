// @vitest-environment jsdom

/**
 * Pluma 悬浮控件（T03，ADR 0053）—— 取代已删除的 `panel-pin.test.ts`。
 *
 * ## 形态变了什么
 *
 * | 旧（贴边条 + 钉住态） | 新（悬浮胶囊 ⇄ 悬浮面板） |
 * | --- | --- |
 * | 8px 贴边条常驻左中 | 胶囊「Pluma」dock 右上（right 32 / top 74） |
 * | hover 展开 / 鼠标离开收起 | **点击**胶囊展开；鼠标离开**不**收起 |
 * | 点面板外收起（insideClick 机制） | 点面板外**不**收起（非模态） |
 * | 钉住态 `pinned` / `isPinned()` | 整体删除 |
 * | 无 ESC | `document` 捕获阶段 ESC 收起 |
 * | 无拖拽 | header 拖拽把手 + `right/top` inline style + clamp |
 *
 * ## ⚠️ 必须用 `mode: 'closed'`（复现生产形态）
 *
 * 生产代码是 `closed`；`closed` 下 document 层收到的 `ev.target` 会被重定向为宿主。
 * 测试必须与生产同 mode，否则测的不是真机形态。`host.shadowRoot` 在 closed 下是
 * `null`，所以本文件自己保存 shadow 引用（生产 `host.ts` 的 `shadowRef` 同理）。
 *
 * 反向验证（改回旧行为必红）：
 * - 删 ESC 监听 → 「ESC 收起」必红；
 * - 默认 right/top 写死 0 → 「默认 dock」必红；
 * - 删 clamp → 「拖到视口外被 clamp 到 EDGE」必红；
 * - 删 dispose 的 keydown removeEventListener → 「dispose 后 ESC 不再触发 onClose」必红；
 * - 删 setUpdateDot 的 aria-label 切换 → 「setUpdateDot」必红；
 * - 删胶囊 click 的 stopPropagation → 「胶囊点击不冒泡到 document」必红。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PANEL_HOST_ID, ensurePanelHost, removePanelHost } from '../../../src/content/panel/host';
import {
  DEFAULT_FLOAT_POS,
  FLOAT_EDGE,
  PANEL_CSS,
  clampPos,
  mountSidebar,
  type SidebarHandle,
  type SidebarOptions,
} from '../../../src/content/panel/sidebar';

const TOKENS = ':host, :root { --pluma-accent: #206ebb; }';
/** 最小 kit tokens（host 要求 muiTokensCss 非空，ADR 0056） */
const MUI_TOKENS = ":root, [data-theme='light'] { --mui-color-primary: #3482ff; }";

/**
 * jsdom 没有 PointerEvent（或有但不完整）：就地 polyfill。
 * 生产代码只读 `button / pointerId / clientX / clientY`，MouseEvent 已提供其余字段。
 */
class TestPointerEvent extends MouseEvent {
  readonly pointerId: number;

  constructor(type: string, init: PointerEventInit = {}) {
    super(type, init);
    this.pointerId = init.pointerId ?? 0;
  }
}

function pointer(type: string, init: PointerEventInit = {}): PointerEvent {
  return new TestPointerEvent(type, init) as unknown as PointerEvent;
}

interface Mounted {
  host: HTMLDivElement;
  shadow: ShadowRoot;
  handle: SidebarHandle;
  panel: HTMLElement;
  capsule: HTMLElement;
  sheet: HTMLElement;
  head: HTMLElement;
  close: HTMLElement;
  reset: HTMLElement;
  diag: HTMLElement | null;
  body: HTMLElement;
  tab: HTMLElement;
}

let mounted: Mounted[] = [];

/** 建一个悬浮控件（closed shadow，与生产同 mode） */
function mount(opts: SidebarOptions = {}): Mounted {
  const host = document.createElement('div');
  host.id = 'test-panel-host';
  document.body.appendChild(host);
  const shadow = host.attachShadow({ mode: 'closed' });

  // 一个假的面板主体（模拟 panel.ts 的 root），含一个当前 Tab 供焦点测试
  const body = document.createElement('div');
  body.className = 'panel-body';
  const tab = document.createElement('button');
  tab.className = 'tab';
  tab.setAttribute('tabindex', '0');
  tab.textContent = '画质';
  body.appendChild(tab);

  const handle = mountSidebar(shadow, { body, ...opts });

  const panel = shadow.querySelector('.panel') as HTMLElement;
  const capsule = shadow.querySelector('.capsule') as HTMLElement;
  const sheet = shadow.querySelector('.sheet') as HTMLElement;
  const head = shadow.querySelector('.sheet-head') as HTMLElement;
  const close = shadow.querySelector('.close') as HTMLElement;
  const reset = shadow.querySelector('.float-reset') as HTMLElement;
  const diag = shadow.querySelector('.diag-open') as HTMLElement | null;

  return { host, shadow, handle, panel, capsule, sheet, head, close, reset, diag, body, tab };
}

function make(opts: SidebarOptions = {}): Mounted {
  const m = mount(opts);
  mounted.push(m);
  return m;
}

function click(node: Element): void {
  node.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
}

beforeEach(() => {
  mounted = [];
});

afterEach(() => {
  for (const m of mounted) m.handle.dispose();
  removePanelHost();
  document.body.textContent = '';
  vi.restoreAllMocks();
});

describe('★★ 默认态：收起 + 默认 dock + ARIA', () => {
  it('默认收起：无 open / data-open=false / aria-expanded=false / 默认 dock right 32 top 74', () => {
    const m = make();

    expect(m.handle.isOpen()).toBe(false);
    expect(m.panel.classList.contains('open')).toBe(false);
    expect(m.panel.dataset.open).toBe('false');
    expect(m.panel.dataset.surface).toBe('glass');
    expect(m.panel.getAttribute('aria-label')).toBe('Pluma 扩展面板');

    expect(m.panel.style.right).toBe('32px');
    expect(m.panel.style.top).toBe('74px');

    expect(m.capsule.tagName).toBe('BUTTON');
    expect(m.capsule.getAttribute('aria-label')).toBe('打开 Pluma 面板');
    expect(m.capsule.getAttribute('aria-expanded')).toBe('false');
    expect(m.capsule.getAttribute('aria-controls')).toBe('pluma-panel-sheet');
    expect(m.capsule.textContent).toContain('Pluma');
    expect(m.capsule.querySelector('.capsule-icon svg')).not.toBeNull();
    expect(m.capsule.querySelector('.capsule-dot')).not.toBeNull();

    expect(m.sheet.id).toBe('pluma-panel-sheet');
    expect(m.sheet.getAttribute('role')).toBe('dialog');
    expect(m.sheet.getAttribute('aria-modal')).toBe('false');
    expect(m.sheet.getAttribute('aria-label')).toBe('Pluma 扩展面板');
    expect(m.head.getAttribute('data-testid')).toBe('pluma-float-header');
  });

  it('头部按钮组：诊断（传了才画）+ 重置位置（永远画）+ 收起', () => {
    const without = make();
    expect(without.diag).toBeNull();
    expect(without.reset.getAttribute('aria-label')).toBe('重置面板位置');
    expect(without.reset.querySelector('svg')).not.toBeNull();
    expect(without.close.getAttribute('aria-label')).toBe('收起面板');

    const withDiag = make({ onOpenDiagnostics: () => undefined });
    expect(withDiag.diag).not.toBeNull();
    expect(withDiag.diag?.getAttribute('aria-label')).toBe('诊断');
  });

  it('无 body 时保留 .skeleton 占位文案（「尚未接入」）', () => {
    const m = make({ body: undefined });
    const skeleton = m.sheet.querySelector('.skeleton');
    expect(skeleton).not.toBeNull();
    expect(skeleton?.textContent).toContain('尚未接入');
  });

  it('setCapsuleHidden：顶栏接管入口时隐藏胶囊（只加 .panel.capsule-hidden，面板仍可打开 / 收起）', () => {
    const m = make();
    m.handle.setCapsuleHidden(true);
    expect(m.panel.classList.contains('capsule-hidden')).toBe(true);
    expect(PANEL_CSS).toMatch(/\.panel\.capsule-hidden\s+\.capsule\s*\{[^}]*display:\s*none/);

    // 胶囊隐藏后由顶栏按钮调 open()：展开正常、焦点落当前 Tab
    m.handle.open();
    expect(m.handle.isOpen()).toBe(true);
    expect(m.shadow.activeElement).toBe(m.tab);
    // 收起时不把焦点抢回不可见的胶囊
    m.handle.close();
    expect(m.handle.isOpen()).toBe(false);
    expect(m.shadow.activeElement).not.toBe(m.capsule);

    m.handle.setCapsuleHidden(false);
    expect(m.panel.classList.contains('capsule-hidden')).toBe(false);
  });
});

describe('★★ 开合：点击胶囊展开、× / ESC 收起', () => {
  it('点胶囊展开：isOpen / data-open / aria-expanded 同步，onOpen 只调一次', () => {
    const onOpen = vi.fn();
    const m = make({ onOpen });

    click(m.capsule);
    expect(m.handle.isOpen()).toBe(true);
    expect(m.panel.dataset.open).toBe('true');
    expect(m.panel.classList.contains('open')).toBe(true);
    expect(m.capsule.getAttribute('aria-expanded')).toBe('true');
    expect(onOpen).toHaveBeenCalledTimes(1);

    // 重复点击 / 重复 open() 不重复触发
    click(m.capsule);
    m.handle.open();
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('展开后同步聚焦当前 Tab（tabindex=0）', () => {
    const m = make();
    click(m.capsule);
    expect(m.shadow.activeElement).toBe(m.tab);
  });

  it('.close 收起：onClose 一次、焦点回胶囊', () => {
    const onClose = vi.fn();
    const m = make({ onClose });

    m.handle.open();
    expect(m.shadow.activeElement).toBe(m.tab);

    click(m.close);
    expect(m.handle.isOpen()).toBe(false);
    expect(m.panel.dataset.open).toBe('false');
    expect(m.capsule.getAttribute('aria-expanded')).toBe('false');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(m.shadow.activeElement).toBe(m.capsule);

    // 重复 close 不重复触发
    m.handle.close();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('ESC（document 捕获阶段）收起：onClose 一次 + preventDefault', () => {
    const onClose = vi.fn();
    const m = make({ onClose });
    m.handle.open();

    const ev = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    document.dispatchEvent(ev);

    expect(m.handle.isOpen()).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(ev.defaultPrevented).toBe(true);
  });

  it('收起状态下按 ESC 不触发 onClose（幂等）', () => {
    const onClose = vi.fn();
    const m = make({ onClose });
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(m.handle.isOpen()).toBe(false);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('mouseenter / mouseleave 不改变开合；点 document.body 不收起', () => {
    const m = make();

    m.panel.dispatchEvent(new MouseEvent('mouseenter'));
    expect(m.handle.isOpen(), 'hover 不再展开（ADR 0053）').toBe(false);

    m.handle.open();
    m.panel.dispatchEvent(new MouseEvent('mouseleave'));
    expect(m.handle.isOpen(), '鼠标离开不收起').toBe(true);

    const outside = document.createElement('div');
    document.body.appendChild(outside);
    outside.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
    expect(m.handle.isOpen(), '点面板外不收起（非模态）').toBe(true);
  });

  it('胶囊点击不冒泡到 document（stopPropagation）', () => {
    const m = make();
    const docClick = vi.fn();
    document.addEventListener('click', docClick, false);
    try {
      click(m.capsule);
    } finally {
      document.removeEventListener('click', docClick, false);
    }
    expect(docClick).not.toHaveBeenCalled();
    expect(m.handle.isOpen()).toBe(true);
  });
});

describe('★★ 诊断入口：调回调、保持打开、不冒泡到 document', () => {
  it('.diag-open 点击：onOpenDiagnostics 一次、保持打开、不冒泡', () => {
    const onOpenDiagnostics = vi.fn();
    const m = make({ onOpenDiagnostics });
    m.handle.open();

    const docClick = vi.fn();
    document.addEventListener('click', docClick, false);
    try {
      if (m.diag) click(m.diag);
    } finally {
      document.removeEventListener('click', docClick, false);
    }

    expect(onOpenDiagnostics).toHaveBeenCalledTimes(1);
    expect(m.handle.isOpen()).toBe(true);
    expect(docClick).not.toHaveBeenCalled();
  });

  it('.float-reset 点击：重置位置、保持打开、不冒泡', () => {
    const onPositionChange = vi.fn();
    const m = make({ onPositionChange, initialPosition: { right: 40, top: 200 } });
    m.handle.open();

    const docClick = vi.fn();
    document.addEventListener('click', docClick, false);
    try {
      click(m.reset);
    } finally {
      document.removeEventListener('click', docClick, false);
    }

    expect(m.panel.style.right).toBe('32px');
    expect(m.panel.style.top).toBe('74px');
    expect(onPositionChange).toHaveBeenCalledWith({ right: 32, top: 74 });
    expect(m.handle.isOpen()).toBe(true);
    expect(docClick).not.toHaveBeenCalled();
  });
});

describe('★★ 位置：initialPosition / clampPos / resize', () => {
  it('initialPosition 生效', () => {
    const m = make({ initialPosition: { right: 40, top: 200 } });
    expect(m.panel.style.right).toBe('40px');
    expect(m.panel.style.top).toBe('200px');
  });

  it('initialPosition=null / 缺省 → 默认 dock {32,74}', () => {
    const m = make({ initialPosition: null });
    expect(m.panel.style.right).toBe('32px');
    expect(m.panel.style.top).toBe('74px');
    expect(DEFAULT_FLOAT_POS).toEqual({ right: 32, top: 74 });
    expect(FLOAT_EDGE).toBe(8);
  });

  it('clampPos 纯函数：clamp 到 [EDGE, max(EDGE, vw−w−EDGE)]，极端尺寸不出现 min>max', () => {
    expect(clampPos({ right: 0, top: 0 }, 300, 200, 1000, 800)).toEqual({ right: 8, top: 8 });
    expect(clampPos({ right: 9999, top: 9999 }, 300, 200, 1000, 800)).toEqual({
      right: 692,
      top: 592,
    });
    // 视口比面板还小 → 上限退化到 EDGE
    expect(clampPos({ right: 500, top: 500 }, 300, 200, 100, 100)).toEqual({ right: 8, top: 8 });
  });

  it('resize 后 clamp：视口变窄时 right 被拉回视口内', () => {
    const m = make({ initialPosition: { right: 900, top: 100 } });
    // jsdom 无布局：offsetWidth/Height = 0 → 挂载时跳过 clamp
    expect(m.panel.style.right).toBe('900px');

    // 给面板一个真实尺寸，再把视口缩到 500
    Object.defineProperty(m.panel, 'offsetWidth', { configurable: true, value: 336 });
    Object.defineProperty(m.panel, 'offsetHeight', { configurable: true, value: 400 });
    const originalWidth = Object.getOwnPropertyDescriptor(window, 'innerWidth');
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 500 });
    try {
      window.dispatchEvent(new Event('resize'));
      // maxRight = max(8, 500 − 336 − 8) = 156
      expect(m.panel.style.right).toBe('156px');
      expect(m.panel.style.top).toBe('100px');
    } finally {
      if (originalWidth) {
        Object.defineProperty(window, 'innerWidth', originalWidth);
      } else {
        Reflect.deleteProperty(window as unknown as Record<string, unknown>, 'innerWidth');
      }
    }
  });

  it('拖拽：pointerdown → pointermove 改 right/top；越界被 clamp 到 EDGE；pointerup 回调', () => {
    const onPositionChange = vi.fn();
    const m = make({ onPositionChange });
    m.handle.open();

    // header 空白处按下（target 是 header 自己）
    m.head.dispatchEvent(
      pointer('pointerdown', { button: 0, clientX: 500, clientY: 200, pointerId: 1 }),
    );
    expect(m.panel.dataset.dragging).toBe('true');

    // 往左拖 50、往下 30：right = 32 − (−50) = 82，top = 74 + 30 = 104
    m.head.dispatchEvent(pointer('pointermove', { clientX: 450, clientY: 230, pointerId: 1 }));
    expect(m.panel.style.right).toBe('82px');
    expect(m.panel.style.top).toBe('104px');

    // 往右拖到视口外：right = 16 − 4500 → clamp 到 EDGE
    m.head.dispatchEvent(pointer('pointermove', { clientX: 5000, clientY: 230, pointerId: 1 }));
    expect(m.panel.style.right).toBe(`${FLOAT_EDGE}px`);

    m.head.dispatchEvent(pointer('pointerup', { clientX: 5000, clientY: 230, pointerId: 1 }));
    expect(m.panel.dataset.dragging).toBeUndefined();
    expect(onPositionChange).toHaveBeenCalledTimes(1);
    expect(onPositionChange).toHaveBeenCalledWith({ right: 8, top: 104 });
  });

  it('拖拽未产生位移（pointerdown 后直接 pointerup）不调用 onPositionChange', () => {
    /**
     * QA 复测观察项：resize clamp 可能已把内存里的 pos 改小；此时一次未位移的
     * pointerup 若照旧回调，会把 clamp 值误写回 storage。
     * 反向验证：删掉 endDrag 的「有位移才回调」判据 → 本条必红。
     */
    const onPositionChange = vi.fn();
    const m = make({ onPositionChange });
    m.handle.open();

    m.head.dispatchEvent(
      pointer('pointerdown', { button: 0, clientX: 500, clientY: 200, pointerId: 5 }),
    );
    m.head.dispatchEvent(pointer('pointerup', { clientX: 500, clientY: 200, pointerId: 5 }));

    expect(m.panel.dataset.dragging).toBeUndefined();
    expect(onPositionChange, '未位移的 pointerup 不得回调').not.toHaveBeenCalled();
  });

  it('pointermove 改了位置后 pointerup 才回调 onPositionChange', () => {
    const onPositionChange = vi.fn();
    const m = make({ onPositionChange });
    m.handle.open();

    m.head.dispatchEvent(
      pointer('pointerdown', { button: 0, clientX: 500, clientY: 200, pointerId: 6 }),
    );
    m.head.dispatchEvent(pointer('pointermove', { clientX: 490, clientY: 200, pointerId: 6 }));
    m.head.dispatchEvent(pointer('pointerup', { clientX: 490, clientY: 200, pointerId: 6 }));

    expect(onPositionChange).toHaveBeenCalledTimes(1);
    expect(onPositionChange).toHaveBeenCalledWith({ right: 42, top: 74 });
  });

  it('resize clamp 改小内存位置后，未位移的 pointerup 不把 clamp 值写回', () => {
    const onPositionChange = vi.fn();
    const m = make({ onPositionChange, initialPosition: { right: 900, top: 100 } });
    Object.defineProperty(m.panel, 'offsetWidth', { configurable: true, value: 336 });
    Object.defineProperty(m.panel, 'offsetHeight', { configurable: true, value: 400 });
    const originalWidth = Object.getOwnPropertyDescriptor(window, 'innerWidth');
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 500 });
    try {
      window.dispatchEvent(new Event('resize'));
      expect(m.panel.style.right).toBe('156px');
      m.handle.open();

      m.head.dispatchEvent(
        pointer('pointerdown', { button: 0, clientX: 500, clientY: 200, pointerId: 7 }),
      );
      m.head.dispatchEvent(pointer('pointerup', { clientX: 500, clientY: 200, pointerId: 7 }));

      expect(
        onPositionChange,
        '未位移的 pointerup 不得把 clamp 后的 156 写回 storage',
      ).not.toHaveBeenCalled();
    } finally {
      if (originalWidth) {
        Object.defineProperty(window, 'innerWidth', originalWidth);
      } else {
        Reflect.deleteProperty(window as unknown as Record<string, unknown>, 'innerWidth');
      }
    }
  });

  it('拖拽：非左键 / 落在按钮上不进入拖拽', () => {
    const m = make();
    m.handle.open();

    m.head.dispatchEvent(
      pointer('pointerdown', { button: 2, clientX: 500, clientY: 200, pointerId: 2 }),
    );
    expect(m.panel.dataset.dragging).toBeUndefined();

    // 落在 .close 上（事件冒泡到 head，但 target.closest('button') 命中 → 让路）
    m.close.dispatchEvent(
      pointer('pointerdown', { button: 0, clientX: 500, clientY: 200, pointerId: 3 }),
    );
    expect(m.panel.dataset.dragging).toBeUndefined();
  });

  it('pointercancel 同样收尾并回调（不卡在拖拽态）', () => {
    const onPositionChange = vi.fn();
    const m = make({ onPositionChange });
    m.handle.open();
    m.head.dispatchEvent(
      pointer('pointerdown', { button: 0, clientX: 500, clientY: 200, pointerId: 4 }),
    );
    m.head.dispatchEvent(pointer('pointermove', { clientX: 480, clientY: 200, pointerId: 4 }));
    m.head.dispatchEvent(pointer('pointercancel', { clientX: 480, clientY: 200, pointerId: 4 }));
    expect(m.panel.dataset.dragging).toBeUndefined();
    expect(onPositionChange).toHaveBeenCalledWith({ right: 52, top: 74 });
  });
});

describe('★★ CSS：有新版本的胶囊显示规则（反向验证 ⑦）', () => {
  it('.capsule.has-update 点亮圆点（display:block）并给材质层 ::before 画 accent ring', () => {
    expect(PANEL_CSS).toMatch(/\.capsule\.has-update\s+\.capsule-dot\s*\{[^}]*display:\s*block/);
    expect(PANEL_CSS).toMatch(
      /\.capsule\.has-update::before\s*\{[^}]*box-shadow:\s*inset 0 0 0 1px var\(--mui-color-primary\)/,
    );
    // 静止态圆点默认不占位
    expect(PANEL_CSS).toMatch(/\.capsule-dot\s*\{[^}]*display:\s*none/);
  });
});

describe('★★ dispose / setUpdateDot / host stage', () => {
  it('dispose() 后 ESC 不再触发 onClose（keydown 已摘）；幂等', () => {
    const onClose = vi.fn();
    const m = make({ onClose });
    m.handle.open();
    m.handle.dispose();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(m.handle.isOpen()).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
    expect(() => m.handle.dispose()).not.toThrow();
  });

  it('setUpdateDot 切换 has-update 与 aria-label', () => {
    const m = make();
    expect(m.capsule.classList.contains('has-update')).toBe(false);
    expect(m.capsule.getAttribute('aria-label')).toBe('打开 Pluma 面板');

    m.handle.setUpdateDot(true);
    expect(m.capsule.classList.contains('has-update')).toBe(true);
    expect(m.capsule.getAttribute('aria-label')).toContain('有新版本');

    m.handle.setUpdateDot(false);
    expect(m.capsule.classList.contains('has-update')).toBe(false);
    expect(m.capsule.getAttribute('aria-label')).toBe('打开 Pluma 面板');
  });

  it('host 是全视口 stage：fixed / 四边 0 / pointer-events none / z-index 原值', () => {
    const holder: { handle: SidebarHandle | null } = { handle: null };
    ensurePanelHost(TOKENS, PANEL_CSS, MUI_TOKENS, (shadow) => {
      holder.handle = mountSidebar(shadow);
    });
    const host = document.getElementById(PANEL_HOST_ID);
    expect(host).not.toBeNull();
    expect(host?.style.position).toBe('fixed');
    expect(host?.style.pointerEvents).toBe('none');
    expect(host?.style.zIndex).toBe('2147483647');
    expect(host?.style.left).toMatch(/^0(px)?$/);
    expect(host?.style.top).toMatch(/^0(px)?$/);
    expect(host?.style.right).toMatch(/^0(px)?$/);
    expect(host?.style.bottom).toMatch(/^0(px)?$/);
    holder.handle?.dispose();
  });
});
