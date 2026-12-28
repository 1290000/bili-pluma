// @vitest-environment jsdom

/**
 * 直播间控制（2026-12-26）：
 * - 自动最高画质：挑最高 qn（排除 -1）、等播放器就绪再切、默认关、每房间只切一次、换房间重来；
 * - 快捷键：F 全屏 / 取消全屏、D 开关弹幕、↑↓ 音量 ±10%、输入框与修饰键不触发；
 * - 开关镜像属性驱动启停。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  LIVE_QUALITY_WAIT_INTERVAL_MS,
  installLiveControls,
  nextVolume,
  pickHighestQuality,
} from '../../../../src/content/live/live-controls';
import {
  LIVE_AUTO_QUALITY_ATTR,
  LIVE_SHORTCUTS_ATTR,
  isLiveRoomPath,
} from '../../../../src/content/live/live-constants';

interface FakePlayer {
  getPlayerInfo: ReturnType<typeof vi.fn>;
  switchQualityAsync: ReturnType<typeof vi.fn>;
  setFullscreenStatus: ReturnType<typeof vi.fn>;
  updateDMSetting: ReturnType<typeof vi.fn>;
  volume: ReturnType<typeof vi.fn>;
  mute: ReturnType<typeof vi.fn>;
  toast: ReturnType<typeof vi.fn>;
}

function makePlayer(overrides: Record<string, unknown> = {}): {
  player: FakePlayer;
  info: Record<string, any>;
} {
  const info: Record<string, any> = {
    quality: '250',
    qualityCandidates: [{ qn: '10000' }, { qn: '250' }, { qn: '-1' }],
    playingStatus: true,
    playerStatus: 0,
    volume: { value: 50, disabled: false },
    danmaku: { display: true },
    ...overrides,
  };
  const player: FakePlayer = {
    getPlayerInfo: vi.fn(() => info),
    switchQualityAsync: vi.fn(async (qn: string) => {
      info.quality = qn;
      return { code: 0 };
    }),
    setFullscreenStatus: vi.fn((status: number) => {
      info.playerStatus = status;
    }),
    updateDMSetting: vi.fn((patch: { display?: boolean }) => {
      if (patch.display !== undefined && info.danmaku) info.danmaku.display = patch.display;
    }),
    volume: vi.fn((value: number) => {
      info.volume.value = value;
    }),
    mute: vi.fn((muted: boolean) => {
      info.volume.disabled = muted;
    }),
    toast: vi.fn(),
  };
  return { player, info };
}

function setRoom(path = '/12345'): void {
  window.history.replaceState({}, '', path);
}

function press(
  key: string,
  init: KeyboardEventInit = {},
  target: EventTarget = window,
): KeyboardEvent {
  const ev = new KeyboardEvent('keydown', {
    key,
    bubbles: true,
    cancelable: true,
    ...init,
  });
  target.dispatchEvent(ev);
  return ev;
}

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

let cleanup: (() => void) | null = null;

beforeEach(() => {
  cleanup = null;
  document.documentElement.removeAttribute(LIVE_AUTO_QUALITY_ATTR);
  document.documentElement.removeAttribute(LIVE_SHORTCUTS_ATTR);
  delete (window as unknown as { livePlayer?: unknown }).livePlayer;
  setRoom('/12345');
});

afterEach(() => {
  cleanup?.();
  cleanup = null;
  vi.useRealTimers();
  document.body.innerHTML = '';
  delete (window as unknown as { livePlayer?: unknown }).livePlayer;
  document.documentElement.removeAttribute(LIVE_AUTO_QUALITY_ATTR);
  document.documentElement.removeAttribute(LIVE_SHORTCUTS_ATTR);
});

describe('纯函数', () => {
  it('pickHighestQuality：取 qn 数值最大且 > 0，排除 -1 / 非数字', () => {
    expect(pickHighestQuality([{ qn: '250' }, { qn: '10000' }, { qn: '-1' }])).toBe('10000');
    expect(pickHighestQuality([{ qn: '-1' }, { qn: 'abc' }, { qn: 0 }])).toBeNull();
    expect(pickHighestQuality([])).toBeNull();
    expect(pickHighestQuality(null)).toBeNull();
  });

  it('nextVolume：±10 并钳制在 0..100', () => {
    expect(nextVolume(50, 1)).toBe(60);
    expect(nextVolume(50, -1)).toBe(40);
    expect(nextVolume(95, 1)).toBe(100);
    expect(nextVolume(5, -1)).toBe(0);
    expect(nextVolume(100, 1)).toBe(100);
    expect(nextVolume(0, -1)).toBe(0);
  });

  it('isLiveRoomPath：只认房间路径', () => {
    expect(isLiveRoomPath('/12345')).toBe(true);
    expect(isLiveRoomPath('/blanc/12345')).toBe(true);
    expect(isLiveRoomPath('/h5/12345')).toBe(true);
    expect(isLiveRoomPath('/')).toBe(false);
    expect(isLiveRoomPath('/p/eden/area-tags')).toBe(false);
    expect(isLiveRoomPath('/12345abc')).toBe(false);
  });
});

describe('快捷键（F / D / ↑↓）', () => {
  it('F 全屏 / 取消全屏（0 → 2 → 0），并阻止默认行为', () => {
    const { player, info } = makePlayer();
    (window as unknown as { livePlayer: FakePlayer }).livePlayer = player;
    document.documentElement.setAttribute(LIVE_SHORTCUTS_ATTR, '1');
    cleanup = installLiveControls();

    const first = press('f');
    expect(player.setFullscreenStatus).toHaveBeenCalledWith(2);
    expect(first.defaultPrevented).toBe(true);
    expect(info.playerStatus).toBe(2);

    const second = press('f');
    expect(player.setFullscreenStatus).toHaveBeenLastCalledWith(0);
    expect(second.defaultPrevented).toBe(true);
  });

  it('F 在网页全屏（1）时切到全屏（2）', () => {
    const { player } = makePlayer({ playerStatus: 1 });
    (window as unknown as { livePlayer: FakePlayer }).livePlayer = player;
    document.documentElement.setAttribute(LIVE_SHORTCUTS_ATTR, '1');
    cleanup = installLiveControls();
    press('f');
    expect(player.setFullscreenStatus).toHaveBeenCalledWith(2);
  });

  it('D 开关弹幕：display true → false → true', () => {
    const { player, info } = makePlayer();
    (window as unknown as { livePlayer: FakePlayer }).livePlayer = player;
    document.documentElement.setAttribute(LIVE_SHORTCUTS_ATTR, '1');
    cleanup = installLiveControls();

    const first = press('d');
    expect(player.updateDMSetting).toHaveBeenCalledWith({ display: false });
    expect(first.defaultPrevented).toBe(true);
    expect(info.danmaku.display).toBe(false);

    press('D');
    expect(player.updateDMSetting).toHaveBeenLastCalledWith({ display: true });
    expect(info.danmaku.display).toBe(true);
  });

  it('↑↓ 音量 ±10%、钳制 0..100、静音时先解除静音并提示', () => {
    const { player, info } = makePlayer({ volume: { value: 50, disabled: true } });
    (window as unknown as { livePlayer: FakePlayer }).livePlayer = player;
    document.documentElement.setAttribute(LIVE_SHORTCUTS_ATTR, '1');
    cleanup = installLiveControls();

    const up = press('ArrowUp');
    expect(up.defaultPrevented).toBe(true);
    expect(player.mute).toHaveBeenCalledWith(false);
    expect(player.volume).toHaveBeenCalledWith(60);
    expect(player.toast).toHaveBeenCalledWith('音量 60%');
    expect(info.volume.value).toBe(60);

    press('ArrowDown');
    expect(player.volume).toHaveBeenLastCalledWith(50);
  });

  it('输入框 / 可编辑区域 / 扩展 UI 内不触发', () => {
    const { player } = makePlayer();
    (window as unknown as { livePlayer: FakePlayer }).livePlayer = player;
    document.documentElement.setAttribute(LIVE_SHORTCUTS_ATTR, '1');
    cleanup = installLiveControls();

    const input = document.createElement('input');
    document.body.appendChild(input);
    press('f', {}, input);
    press('d', {}, input);
    press('ArrowUp', {}, input);

    const editable = document.createElement('div');
    editable.setAttribute('contenteditable', 'true');
    document.body.appendChild(editable);
    press('d', {}, editable);

    const panel = document.createElement('div');
    panel.id = 'pluma-panel-host';
    document.body.appendChild(panel);
    press('f', {}, panel);

    expect(player.setFullscreenStatus).not.toHaveBeenCalled();
    expect(player.updateDMSetting).not.toHaveBeenCalled();
    expect(player.volume).not.toHaveBeenCalled();
  });

  it('Ctrl / Meta / Alt 修饰与 F / D 长按 repeat 不触发；↑↓ repeat 仍可调音量', () => {
    const { player } = makePlayer();
    (window as unknown as { livePlayer: FakePlayer }).livePlayer = player;
    document.documentElement.setAttribute(LIVE_SHORTCUTS_ATTR, '1');
    cleanup = installLiveControls();

    press('f', { ctrlKey: true });
    press('d', { metaKey: true });
    press('ArrowUp', { altKey: true });
    expect(player.setFullscreenStatus).not.toHaveBeenCalled();
    expect(player.updateDMSetting).not.toHaveBeenCalled();
    expect(player.volume).not.toHaveBeenCalled();

    press('f', { repeat: true });
    press('d', { repeat: true });
    expect(player.setFullscreenStatus).not.toHaveBeenCalled();
    expect(player.updateDMSetting).not.toHaveBeenCalled();

    press('ArrowUp', { repeat: true });
    expect(player.volume).toHaveBeenCalledWith(60);
  });

  it('非直播房间路径不触发快捷键', () => {
    setRoom('/p/eden/area-tags');
    const { player } = makePlayer();
    (window as unknown as { livePlayer: FakePlayer }).livePlayer = player;
    document.documentElement.setAttribute(LIVE_SHORTCUTS_ATTR, '1');
    cleanup = installLiveControls();
    press('f');
    expect(player.setFullscreenStatus).not.toHaveBeenCalled();
  });

  it('属性为 0 时不触发；改为 1 后生效', async () => {
    const { player } = makePlayer();
    (window as unknown as { livePlayer: FakePlayer }).livePlayer = player;
    document.documentElement.setAttribute(LIVE_SHORTCUTS_ATTR, '0');
    cleanup = installLiveControls();
    press('f');
    expect(player.setFullscreenStatus).not.toHaveBeenCalled();

    document.documentElement.setAttribute(LIVE_SHORTCUTS_ATTR, '1');
    await flush();
    press('f');
    expect(player.setFullscreenStatus).toHaveBeenCalledWith(2);
  });
});

describe('自动最高画质', () => {
  it('开启后自动切到最高 qn；每房间只切一次，用户手动切低不抢回', async () => {
    const { player, info } = makePlayer();
    (window as unknown as { livePlayer: FakePlayer }).livePlayer = player;
    document.documentElement.setAttribute(LIVE_AUTO_QUALITY_ATTR, '1');
    cleanup = installLiveControls();
    await flush();

    expect(player.switchQualityAsync).toHaveBeenCalledWith('10000');
    expect(info.quality).toBe('10000');

    // 用户手动切低后，不再抢回
    info.quality = '250';
    await flush();
    expect(player.switchQualityAsync).toHaveBeenCalledTimes(1);
  });

  it('默认关：没有属性 / 属性为 0 时不切画质', async () => {
    const { player } = makePlayer();
    (window as unknown as { livePlayer: FakePlayer }).livePlayer = player;
    cleanup = installLiveControls();
    await flush();
    expect(player.switchQualityAsync).not.toHaveBeenCalled();
  });

  it('已是最高画质时不调用切换', async () => {
    const { player } = makePlayer({ quality: '10000' });
    (window as unknown as { livePlayer: FakePlayer }).livePlayer = player;
    document.documentElement.setAttribute(LIVE_AUTO_QUALITY_ATTR, '1');
    cleanup = installLiveControls();
    await flush();
    expect(player.switchQualityAsync).not.toHaveBeenCalled();
  });

  it('未开播 / 未就绪时等待，播放后自动切换', async () => {
    vi.useFakeTimers();
    const { player, info } = makePlayer({ playingStatus: false });
    (window as unknown as { livePlayer: FakePlayer }).livePlayer = player;
    document.documentElement.setAttribute(LIVE_AUTO_QUALITY_ATTR, '1');
    cleanup = installLiveControls();
    expect(player.switchQualityAsync).not.toHaveBeenCalled();

    info.playingStatus = true;
    vi.advanceTimersByTime(LIVE_QUALITY_WAIT_INTERVAL_MS);
    await Promise.resolve();
    expect(player.switchQualityAsync).toHaveBeenCalledWith('10000');
  });

  it('切换返回非 0 时重试；房间变化后重新应用', async () => {
    vi.useFakeTimers();
    const { player } = makePlayer();
    player.switchQualityAsync.mockResolvedValueOnce({ code: -400 }).mockResolvedValue({ code: 0 });
    (window as unknown as { livePlayer: FakePlayer }).livePlayer = player;
    document.documentElement.setAttribute(LIVE_AUTO_QUALITY_ATTR, '1');
    cleanup = installLiveControls();
    await Promise.resolve();
    expect(player.switchQualityAsync).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(LIVE_QUALITY_WAIT_INTERVAL_MS);
    await Promise.resolve();
    expect(player.switchQualityAsync).toHaveBeenCalledTimes(2);

    // 换房间：重新应用
    window.history.replaceState({}, '', '/67890');
    window.dispatchEvent(new PopStateEvent('popstate'));
    await Promise.resolve();
    expect(player.switchQualityAsync).toHaveBeenCalledTimes(3);
  });

  it('关闭开关后取消等待；重新开启立即生效', async () => {
    vi.useFakeTimers();
    const { player, info } = makePlayer({ playingStatus: false });
    (window as unknown as { livePlayer: FakePlayer }).livePlayer = player;
    document.documentElement.setAttribute(LIVE_AUTO_QUALITY_ATTR, '1');
    cleanup = installLiveControls();

    document.documentElement.setAttribute(LIVE_AUTO_QUALITY_ATTR, '0');
    await Promise.resolve();
    info.playingStatus = true;
    vi.advanceTimersByTime(LIVE_QUALITY_WAIT_INTERVAL_MS * 2);
    expect(player.switchQualityAsync).not.toHaveBeenCalled();

    document.documentElement.setAttribute(LIVE_AUTO_QUALITY_ATTR, '1');
    await Promise.resolve();
    expect(player.switchQualityAsync).toHaveBeenCalledWith('10000');
  });
});
