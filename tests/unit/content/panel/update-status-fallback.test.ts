// @vitest-environment jsdom

/**
 * `readUpdateStatus()` 的本地兜底（ADR 0077）。
 *
 * 更新状态落在 `chrome.storage.local`；`update/status` 消息只是包了一层。
 * SW 冷启动 / 扩展刚重载时面板挂载那一刻的 `sendMessage` 可能失败一次 ——
 * 旧实现直接返回 null，而 `ensureUpdateRead()` 会把这次失败记成"本会话不再重试"，
 * 于是顶栏 Pluma 按钮与悬浮胶囊的更新圆点永远不亮。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';

import { readUpdateStatus } from '../../../../src/content/panel/panel-data';
import { UPDATE_STATE_KEY } from '@platform/update/state-store';

const STATE = {
  autoCheckEnabled: true,
  intervalDays: 1,
  lastCheckAt: Date.now() - 60_000,
  lastManualCheckAt: null,
  etag: null,
  latest: {
    version: '1.6.0',
    zipUrl: 'https://example.invalid/pluma-1.6.0.zip',
    sizeBytes: 100,
    publishedAt: '2026-12-26T00:00:00Z',
  },
  dismissedVersion: null,
  pendingUpdate: null,
  lastAppliedVersion: null,
  lastFailedUpdate: null,
};

function stubChrome(opts: {
  reply?: unknown;
  storageGet?: (key: string) => Promise<Record<string, unknown>>;
  version?: string;
}): { storageGet: ReturnType<typeof vi.fn> } {
  const storageGet = vi.fn((key: string) =>
    opts.storageGet ? opts.storageGet(key) : Promise.resolve({}),
  );
  const sendMessage = vi.fn(() =>
    opts.reply instanceof Error ? Promise.reject(opts.reply) : Promise.resolve(opts.reply),
  );
  vi.stubGlobal('chrome', {
    runtime: {
      sendMessage,
      getManifest: () => ({ version: opts.version ?? '1.5.0' }),
    },
    ...(opts.storageGet ? { storage: { local: { get: storageGet } } } : {}),
  });
  return { storageGet };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('readUpdateStatus：消息失败时直接读 storage（ADR 0077）', () => {
  it('update/status 正常应答：原样返回，不读 storage', async () => {
    const { storageGet } = stubChrome({
      reply: { type: 'update/status:ok', status: { phase: 'idle' } },
      storageGet: async () => ({ [UPDATE_STATE_KEY]: STATE }),
    });
    expect(await readUpdateStatus()).toEqual({ phase: 'idle' });
    expect(storageGet).not.toHaveBeenCalled();
  });

  it('★★ update/status 回 err（SW 冷启动）→ 读 storage 算出 available', async () => {
    const { storageGet } = stubChrome({
      reply: { type: 'update/status:err', detail: 'no receiver' },
      storageGet: async () => ({ [UPDATE_STATE_KEY]: STATE }),
    });
    const status = await readUpdateStatus();
    expect(storageGet).toHaveBeenCalledWith(UPDATE_STATE_KEY);
    expect(status?.currentVersion).toBe('1.5.0');
    expect(status?.latestVersion).toBe('1.6.0');
    expect(status?.phase).toBe('available');
  });

  it('★★ sendMessage 同步 reject（SW 未醒）→ 仍能从 storage 读到', async () => {
    const { storageGet } = stubChrome({
      reply: new Error('Could not establish connection'),
      storageGet: async () => ({ [UPDATE_STATE_KEY]: STATE }),
    });
    const status = await readUpdateStatus();
    expect(storageGet).toHaveBeenCalledTimes(1);
    expect(status?.phase).toBe('available');
  });

  it('storage 也读不到 / 不可用 → 返回 null（不编状态）', async () => {
    stubChrome({ reply: { type: 'update/status:err' } });
    expect(await readUpdateStatus()).toBeNull();

    stubChrome({
      reply: { type: 'update/status:err' },
      storageGet: async () => {
        throw new Error('storage unavailable');
      },
    });
    expect(await readUpdateStatus()).toBeNull();
  });
});
