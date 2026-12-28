// @vitest-environment jsdom

/**
 * 大航海榜单条目 shadow 样式注入（2026-12-27）单测。
 *
 * 守什么：
 * - `#rank-list-vm` 已存在时立即给每个 `webcomponent-userinfo` 的 open shadow root 注入样式；
 * - 前三名（userinfo.rank ≤ 3）给 `.rank.top3-ranknum` 写 `data-pluma-rank`（CSS ::before 画数字）；
 * - 之后动态加入的条目（点开大航海 tab 才创建）也会被容器观察器补上；
 * - `#rank-list-vm` 晚于安装出现时通过有界重试找到容器；
 * - dispose 后样式全部移除、后续新增条目不注入。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  LIVE_GUARD_SHADOW_CSS,
  LIVE_GUARD_SHADOW_STYLE_ID,
  installLiveRankShadow,
} from '../../../../src/content/home-beautify/live-rank-shadow';

function makeHost(rank: number, withShadow = true): HTMLElement {
  const host = document.createElement('webcomponent-userinfo');
  host.setAttribute('userinfo', JSON.stringify({ rank, uinfo: { base: { name: `u${rank}` } } }));
  if (withShadow) {
    const shadow = host.attachShadow({ mode: 'open' });
    const wrap = document.createElement('span');
    wrap.className = 'userinfo_wb';
    const rankEl = document.createElement('span');
    rankEl.className = rank <= 3 ? 'rank rank-width-center top3-ranknum' : 'rank';
    if (rank > 3) rankEl.textContent = String(rank);
    wrap.appendChild(rankEl);
    shadow.appendChild(wrap);
  }
  return host;
}

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => {
  document.body.innerHTML = '';
  vi.useRealTimers();
});

describe('installLiveRankShadow', () => {
  it('立即注入样式与前三名名次标记；4 名以后只注入样式', () => {
    const vm = document.createElement('div');
    vm.id = 'rank-list-vm';
    vm.appendChild(makeHost(1));
    vm.appendChild(makeHost(2));
    vm.appendChild(makeHost(4));
    document.body.appendChild(vm);

    const handle = installLiveRankShadow(document);
    const hosts = vm.querySelectorAll('webcomponent-userinfo');
    for (const host of hosts) {
      const style = host.shadowRoot?.querySelector(`#${LIVE_GUARD_SHADOW_STYLE_ID}`);
      expect(style?.textContent).toBe(LIVE_GUARD_SHADOW_CSS);
    }
    const rank1 = hosts[0]?.shadowRoot?.querySelector('.rank.top3-ranknum');
    const rank2 = hosts[1]?.shadowRoot?.querySelector('.rank.top3-ranknum');
    const rank4 = hosts[2]?.shadowRoot?.querySelector('.rank');
    expect(rank1?.getAttribute('data-pluma-rank')).toBe('1');
    expect(rank2?.getAttribute('data-pluma-rank')).toBe('2');
    expect(rank4?.getAttribute('data-pluma-rank')).toBeNull();

    handle.dispose();
    for (const host of hosts) {
      expect(host.shadowRoot?.querySelector(`#${LIVE_GUARD_SHADOW_STYLE_ID}`)).toBeNull();
    }
  });

  it('动态加入的条目也会被补上样式与名次标记', async () => {
    const vm = document.createElement('div');
    vm.id = 'rank-list-vm';
    document.body.appendChild(vm);
    const handle = installLiveRankShadow(document);

    const late = makeHost(3);
    vm.appendChild(late);
    await flush();

    expect(late.shadowRoot?.querySelector(`#${LIVE_GUARD_SHADOW_STYLE_ID}`)?.textContent).toBe(
      LIVE_GUARD_SHADOW_CSS,
    );
    expect(
      late.shadowRoot?.querySelector('.rank.top3-ranknum')?.getAttribute('data-pluma-rank'),
    ).toBe('3');
    handle.dispose();
  });

  it('容器晚于安装出现时通过重试找到并注入', async () => {
    vi.useFakeTimers();
    const handle = installLiveRankShadow(document);

    const vm = document.createElement('div');
    vm.id = 'rank-list-vm';
    vm.appendChild(makeHost(1));
    document.body.appendChild(vm);

    await vi.advanceTimersByTimeAsync(600);
    const host = vm.querySelector('webcomponent-userinfo');
    expect(host?.shadowRoot?.querySelector(`#${LIVE_GUARD_SHADOW_STYLE_ID}`)).not.toBeNull();
    handle.dispose();
  });

  it('条目内容晚于宿主渲染：名次元素出现后补写 data-pluma-rank', async () => {
    const vm = document.createElement('div');
    vm.id = 'rank-list-vm';
    document.body.appendChild(vm);
    const handle = installLiveRankShadow(document);

    const host = makeHost(1, false);
    const shadow = host.attachShadow({ mode: 'open' });
    vm.appendChild(host);
    await flush();

    const wrap = document.createElement('span');
    wrap.className = 'userinfo_wb';
    const rankEl = document.createElement('span');
    rankEl.className = 'rank top3-ranknum';
    wrap.appendChild(rankEl);
    shadow.appendChild(wrap);
    await flush();

    expect(rankEl.getAttribute('data-pluma-rank')).toBe('1');
    expect(shadow.querySelector(`#${LIVE_GUARD_SHADOW_STYLE_ID}`)).not.toBeNull();
    handle.dispose();
  });

  it('dispose 后新增条目不注入（观察器已断开）', async () => {
    const vm = document.createElement('div');
    vm.id = 'rank-list-vm';
    document.body.appendChild(vm);
    const handle = installLiveRankShadow(document);
    handle.dispose();

    const late = makeHost(1);
    vm.appendChild(late);
    await flush();
    expect(late.shadowRoot?.querySelector(`#${LIVE_GUARD_SHADOW_STYLE_ID}`)).toBeNull();
    expect(late.shadowRoot?.querySelector('.rank')?.getAttribute('data-pluma-rank')).toBeNull();
  });
});
