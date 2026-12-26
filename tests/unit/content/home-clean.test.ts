// @vitest-environment jsdom

/**
 * 首页净化（分类标记）的运行时性能契约（ADR 0072）。
 *
 * - `markCategoryCards(doc, roots)` 增量模式只扫传入的新增子树；
 * - 没勾选任何隐藏分类时观察器不标记（默认配置下零标记工作）；
 * - 勾选后：已有卡片补标、新增卡片增量补标、容器出现后切到容器范围；
 * - `stop()` 之后不再标记。
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { normalizeCleanPreferences } from '../../../src/content/site-clean/clean-options';
import {
  CATEGORY_MARK_ATTR,
  FEED_CONTAINER_SELECTOR,
} from '../../../src/content/site-clean/home-selectors';
import {
  applyHomeClean,
  installCleanObserver,
  markCategoryCards,
} from '../../../src/content/site-clean/home-clean';

function floorCard(category: string): HTMLElement {
  const card = document.createElement('div');
  card.className = 'floor-single-card';
  const badge = document.createElement('span');
  badge.className = 'badge';
  badge.textContent = category;
  card.appendChild(badge);
  return card;
}

function wait(ms = 40): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

beforeEach(() => {
  document.body.innerHTML = '';
});

afterEach(() => {
  document.body.innerHTML = '';
});

describe('markCategoryCards：全量与增量', () => {
  it('增量模式只标记 roots 里的专题卡，不动 roots 之外的卡片', () => {
    const inside = floorCard('番剧');
    const outside = floorCard('电影');
    document.body.appendChild(inside);
    document.body.appendChild(outside);

    const wrapper = document.createElement('div');
    const nested = floorCard('国创');
    wrapper.appendChild(nested);
    document.body.appendChild(wrapper);

    const marked = markCategoryCards(document, [wrapper]);
    expect(marked).toBe(1);
    expect(nested.getAttribute(CATEGORY_MARK_ATTR)).toBe('国创');
    expect(inside.hasAttribute(CATEGORY_MARK_ATTR)).toBe(false);
    expect(outside.hasAttribute(CATEGORY_MARK_ATTR)).toBe(false);
  });

  it('未知分类不标记；已标记的不重复计数', () => {
    const unknown = floorCard('不存在分类');
    const known = floorCard('直播');
    document.body.appendChild(unknown);
    document.body.appendChild(known);
    expect(markCategoryCards(document)).toBe(1);
    expect(unknown.hasAttribute(CATEGORY_MARK_ATTR)).toBe(false);
    expect(known.getAttribute(CATEGORY_MARK_ATTR)).toBe('直播');
    expect(markCategoryCards(document)).toBe(0);
  });
});

describe('installCleanObserver：零标记工作 + 增量补标', () => {
  it('显式不隐藏任何分类 → 已有与新增专题卡都不标记', async () => {
    const prefs = normalizeCleanPreferences({ hideCategories: [] });
    const existing = floorCard('番剧');
    document.body.appendChild(existing);
    const container = document.createElement('div');
    container.className = 'container';
    document.body.appendChild(container);

    const handle = installCleanObserver(() => prefs);
    expect(existing.hasAttribute(CATEGORY_MARK_ATTR)).toBe(false);

    container.appendChild(floorCard('电影'));
    await wait();
    expect(container.querySelector('[data-pluma-cat]')).toBeNull();
    handle.stop();
  });

  it('勾选隐藏分类 → 初扫已有卡片、新增卡片在 rAF/定时合并后补标', async () => {
    const prefs = normalizeCleanPreferences({ hideCategories: ['番剧', '电影'] });
    const container = document.createElement('div');
    container.className = 'container';
    const existing = floorCard('番剧');
    container.appendChild(existing);
    document.body.appendChild(container);

    const handle = installCleanObserver(() => prefs);
    expect(existing.getAttribute(CATEGORY_MARK_ATTR)).toBe('番剧');

    const added = floorCard('电影');
    container.appendChild(added);
    await wait();
    expect(added.getAttribute(CATEGORY_MARK_ATTR)).toBe('电影');
    handle.stop();
  });

  it('容器晚出现：先挂根观察器，容器出现后仍能补标；stop 后不再标记', async () => {
    const prefs = normalizeCleanPreferences({ hideCategories: ['番剧'] });
    const handle = installCleanObserver(() => prefs);

    // 容器尚未出现，直接插到 body
    const loose = floorCard('番剧');
    document.body.appendChild(loose);
    await wait();
    expect(loose.getAttribute(CATEGORY_MARK_ATTR)).toBe('番剧');

    // 容器出现 → 切到容器范围
    const container = document.createElement('div');
    container.className = 'container';
    document.body.appendChild(container);
    await wait();
    const inContainer = floorCard('电影');
    container.appendChild(inContainer);
    await wait();
    expect(inContainer.getAttribute(CATEGORY_MARK_ATTR)).toBe('电影');

    handle.stop();
    const afterStop = floorCard('番剧');
    container.appendChild(afterStop);
    await wait();
    expect(afterStop.hasAttribute(CATEGORY_MARK_ATTR)).toBe(false);
  });
});

describe('FEED_CONTAINER_SELECTOR 契约', () => {
  it('容器选择器仍是实测结构（容器出现后观察器只盯它）', () => {
    expect(FEED_CONTAINER_SELECTOR).toBe(
      'main > .feed2 > .recommended-container_floor-aside > .container',
    );
  });
});

describe('ADR 0076：applyHomeClean 自洽应用（样式 + 标记）', () => {
  it('勾选隐藏分类时顺手标记已有专题卡（面板首次开启直播等分类不再空转）', () => {
    const live = floorCard('直播');
    const bangumi = floorCard('番剧');
    document.body.appendChild(live);
    document.body.appendChild(bangumi);

    applyHomeClean(normalizeCleanPreferences({ hideCategories: ['直播'] }));

    expect(live.getAttribute(CATEGORY_MARK_ATTR)).toBe('直播');
    // 其它分类卡也一并标记（与观察器初扫口径一致），但 CSS 只隐藏被勾选的分类
    expect(bangumi.getAttribute(CATEGORY_MARK_ATTR)).toBe('番剧');
    const css = document.getElementById('pluma-home-clean')?.textContent ?? '';
    expect(css).toContain('[data-pluma-cat="直播"] { display: none !important; }');
    expect(css).not.toContain('番剧');
  });

  it('未勾选任何分类时零标记（CSS 为空）；默认配置则隐藏全部 9 类专题', () => {
    const card = floorCard('直播');
    document.body.appendChild(card);

    applyHomeClean(normalizeCleanPreferences({ hideCategories: [] }));

    expect(card.hasAttribute(CATEGORY_MARK_ATTR)).toBe(false);
    expect(document.getElementById('pluma-home-clean')?.textContent ?? '').toBe('');

    const defaults = normalizeCleanPreferences({});
    expect(defaults.hideCategories).toEqual([
      '直播',
      '番剧',
      '国创',
      '综艺',
      '课堂',
      '电影',
      '电视剧',
      '纪录片',
      '漫画',
    ]);
    applyHomeClean(defaults);
    expect(card.getAttribute(CATEGORY_MARK_ATTR)).toBe('直播');
    expect(document.getElementById('pluma-home-clean')?.textContent ?? '').toContain(
      '[data-pluma-cat="直播"] { display: none !important; }',
    );
  });
});
