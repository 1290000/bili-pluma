// @vitest-environment jsdom

/**
 * `search-proxy`（v3.1 搜索联想 / 历史 / 热搜 原站代理）单测。
 *
 * 守什么：
 * - `syncOriginalSearchInput` 用 native setter 写值 + 派发 input/focus（Vue v-model 能收到）；
 * - `readOriginalSearchPanel`：联想（高亮前缀）/ 历史（index）/ 热搜（rank + top）三类解析；
 * - `requestSearchPanel`：非空 query 必须等到包含该 query 的联想（不读上一轮旧结果）；空 query 等到历史/热搜；
 * - `clickOriginalSearchAction`：清空历史 / 删除单条 → 向隐藏 `.search-panel` 对应节点派发 click → 返回最新数据。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  clickOriginalSearchAction,
  findOriginalSearchInput,
  readOriginalSearchPanel,
  requestSearchPanel,
  submitOriginalSearch,
  syncOriginalSearchInput,
} from '../../../../src/content/home-beautify/search-proxy';

function setupDom(): {
  input: HTMLInputElement;
  panel: HTMLElement;
  setSuggestions: (items: { text: string; hl: string }[]) => void;
  setDefault: (
    history: string[],
    trending: { text: string; rank: string; top?: boolean }[],
  ) => void;
} {
  document.body.innerHTML =
    '<div class="center-search-container"><input class="nav-search-input" /></div>' +
    '<div class="search-panel nav-search-panel"></div>';
  const input = document.querySelector<HTMLInputElement>('.center-search-container input')!;
  const panel = document.querySelector<HTMLElement>('.search-panel')!;
  const setSuggestions = (items: { text: string; hl: string }[]): void => {
    panel.innerHTML =
      '<div class="suggestions">' +
      items
        .map(
          (item) =>
            `<div class="suggest-item" tabindex="0"><em class="suggest_high_light">${item.hl}</em>${item.text.slice(item.hl.length)}</div>`,
        )
        .join('') +
      '</div>';
  };
  const setDefault = (
    history: string[],
    trending: { text: string; rank: string; top?: boolean }[],
  ): void => {
    panel.innerHTML =
      (history.length > 0
        ? '<div class="history"><div class="header"><div class="title">搜索历史</div><div class="clear">清空</div></div><div class="histories">' +
          history
            .map(
              (h) =>
                `<div class="history-item" tabindex="0"><div class="history-text">${h}</div><div class="close">x</div></div>`,
            )
            .join('') +
          '</div></div>'
        : '') +
      '<div class="trending"><div class="header"><div class="title">bilibili热搜</div></div>' +
      trending
        .map(
          (t) =>
            `<div class="trending-item" tabindex="0"><div class="trendings-rank${t.top ? ' search-rank-top' : ''}">${t.rank}</div><div class="trending-text">${t.text}</div></div>`,
        )
        .join('') +
      '</div>';
  };
  return { input, panel, setSuggestions, setDefault };
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('search-proxy：同步 / 解析 / 动作', () => {
  it('syncOriginalSearchInput：native setter 写值 + input（+ focus）事件', () => {
    const { input } = setupDom();
    const onInput = vi.fn();
    const onFocus = vi.fn();
    input.addEventListener('input', onInput);
    input.addEventListener('focus', onFocus);

    expect(syncOriginalSearchInput(document, '原神', { focus: true })).toBe(true);
    expect(input.value).toBe('原神');
    expect(onInput).toHaveBeenCalledTimes(1);
    expect(onFocus).toHaveBeenCalledTimes(1);

    expect(syncOriginalSearchInput(document, '测试')).toBe(true);
    expect(input.value).toBe('测试');
    expect(onInput).toHaveBeenCalledTimes(2);
    expect(onFocus).toHaveBeenCalledTimes(1);
  });

  it('findOriginalSearchInput 缺元素 → null；sync 返回 false', () => {
    document.body.innerHTML = '';
    expect(findOriginalSearchInput(document)).toBeNull();
    expect(syncOriginalSearchInput(document, 'x')).toBe(false);
  });

  it('readOriginalSearchPanel：联想（高亮前缀 + 去重 + 上限 10）', () => {
    const { setSuggestions } = setupDom();
    setSuggestions([
      { text: '原神', hl: '原神' },
      { text: '原神剧情', hl: '原神' },
      { text: '原神剧情', hl: '原神' },
    ]);
    expect(readOriginalSearchPanel(document)).toEqual({
      kind: 'suggestions',
      items: [
        { text: '原神', highlight: '原神' },
        { text: '原神剧情', highlight: '原神' },
      ],
    });
  });

  it('readOriginalSearchPanel：历史（index）+ 热搜（rank / top）', () => {
    const { setDefault } = setupDom();
    setDefault(
      ['原神', '测试'],
      [
        { text: '寒潮又来了', rank: '1', top: true },
        { text: '普通热搜', rank: '4' },
      ],
    );
    expect(readOriginalSearchPanel(document)).toEqual({
      kind: 'default',
      history: [
        { text: '原神', index: 0 },
        { text: '测试', index: 1 },
      ],
      trending: [
        { text: '寒潮又来了', rank: '1', top: true },
        { text: '普通热搜', rank: '4', top: false },
      ],
    });
  });

  it('readOriginalSearchPanel：空面板 → null', () => {
    setupDom();
    expect(readOriginalSearchPanel(document)).toBeNull();
  });

  it('requestSearchPanel：非空 query 等到包含该 query 的联想（忽略上一轮旧结果）', async () => {
    const { input, setSuggestions } = setupDom();
    setSuggestions([{ text: '测试服', hl: '测试' }]);
    input.addEventListener('input', () => {
      if (input.value === '原神') {
        // 模拟 B站 异步：80ms 后才把旧结果换成新结果
        setTimeout(
          () =>
            setSuggestions([
              { text: '原神', hl: '原神' },
              { text: '原神剧情', hl: '原神' },
            ]),
          80,
        );
      }
    });
    const data = await requestSearchPanel(document, '原神', { timeoutMs: 800 });
    expect(data).toEqual({
      kind: 'suggestions',
      items: [
        { text: '原神', highlight: '原神' },
        { text: '原神剧情', highlight: '原神' },
      ],
    });
  });

  it('requestSearchPanel：空 query 等历史 / 热搜默认面板', async () => {
    const { input, setDefault } = setupDom();
    input.addEventListener('input', () => {
      if (input.value === '') {
        setDefault(['历史一'], [{ text: '热搜一', rank: '1', top: true }]);
      }
    });
    const data = await requestSearchPanel(document, '', { timeoutMs: 600 });
    expect(data?.kind).toBe('default');
    if (data?.kind === 'default') {
      expect(data.history.map((h) => h.text)).toEqual(['历史一']);
      expect(data.trending[0]?.text).toBe('热搜一');
    }
  });

  it('clickOriginalSearchAction：清空历史 / 删除单条 → 派发 click 并返回最新面板', async () => {
    const { panel, setDefault } = setupDom();
    setDefault(['甲', '乙'], [{ text: '热搜', rank: '1', top: true }]);
    const onClear = vi.fn(() => {
      setDefault([], [{ text: '热搜', rank: '1', top: true }]);
    });
    const onClose = vi.fn(() => {
      setDefault(['甲'], [{ text: '热搜', rank: '1', top: true }]);
    });
    // 事件委托（setDefault 会整块替换 innerHTML，节点级监听会被换掉）
    panel.addEventListener('click', (ev) => {
      const target = ev.target as HTMLElement | null;
      if (target?.classList.contains('clear')) onClear();
      if (target?.classList.contains('close')) onClose();
    });

    const afterRemove = await clickOriginalSearchAction(document, {
      type: 'removeHistory',
      index: 0,
    });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(afterRemove?.kind).toBe('default');
    if (afterRemove?.kind === 'default')
      expect(afterRemove.history.map((h) => h.text)).toEqual(['甲']);

    const afterClear = await clickOriginalSearchAction(document, { type: 'clearHistory' });
    expect(onClear).toHaveBeenCalledTimes(1);
    if (afterClear?.kind === 'default') expect(afterClear.history).toEqual([]);
  });

  it('clickOriginalSearchAction：缺面板 → null', async () => {
    document.body.innerHTML = '';
    expect(await clickOriginalSearchAction(document, { type: 'clearHistory' })).toBeNull();
  });

  it('搜索结果页（ADR 0058）：优先 .search-input-el + .search-panel-popover，不被 mini header 的 nav 输入/空面板带偏', async () => {
    document.body.innerHTML =
      '<div class="center-search-container"><input class="nav-search-input" /></div>' +
      '<div class="search-panel nav-search-panel"></div>' +
      '<input class="search-input-el" value="旧词" />' +
      '<div class="search-panel search-panel-popover">' +
      '<div class="suggestions"><div class="suggest-item"><em class="suggest_high_light">新词</em></div>' +
      '<div class="suggest-item"><em class="suggest_high_light">新词</em>大战</div></div>' +
      '</div>';
    const decoy = document.querySelector<HTMLInputElement>('.nav-search-input')!;
    const real = document.querySelector<HTMLInputElement>('.search-input-el')!;

    expect(findOriginalSearchInput(document)).toBe(real);
    expect(syncOriginalSearchInput(document, '新词', { focus: true })).toBe(true);
    expect(real.value).toBe('新词');
    expect(decoy.value).toBe('');

    const data = readOriginalSearchPanel(document);
    expect(data?.kind).toBe('suggestions');
    if (data?.kind === 'suggestions') expect(data.items[0]?.text).toBe('新词');

    const viaRequest = await requestSearchPanel(document, '新词', { timeoutMs: 200 });
    expect(viaRequest?.kind).toBe('suggestions');
  });

  it('submitOriginalSearch：同步隐藏 input 并点原站提交按钮（B站 自己写搜索历史）', () => {
    document.body.innerHTML =
      '<form id="nav-searchform">' +
      '<input class="nav-search-input" value="旧词" />' +
      '<div class="nav-search-btn"></div>' +
      '</form>';
    const btn = document.querySelector<HTMLElement>('.nav-search-btn')!;
    const onBtn = vi.fn();
    const onSubmit = vi.fn((ev: Event) => ev.preventDefault());
    btn.addEventListener('click', onBtn);
    document.querySelector('form')!.addEventListener('submit', onSubmit);

    expect(submitOriginalSearch(document, '新关键词')).toBe(true);
    expect(document.querySelector<HTMLInputElement>('.nav-search-input')!.value).toBe('新关键词');
    expect(onBtn).toHaveBeenCalledTimes(1);
    expect(onSubmit).not.toHaveBeenCalled(); // 按钮 handler 已处理，不重复派发 submit
  });

  it('submitOriginalSearch：无提交按钮时退回 form submit；无 input 返回 false', () => {
    document.body.innerHTML = '<form><input class="nav-search-input" /></form>';
    const onSubmit = vi.fn((ev: Event) => ev.preventDefault());
    document.querySelector('form')!.addEventListener('submit', onSubmit);
    expect(submitOriginalSearch(document, 'abc')).toBe(true);
    expect(onSubmit).toHaveBeenCalledTimes(1);
    document.body.innerHTML = '';
    expect(submitOriginalSearch(document, 'abc')).toBe(false);
  });

  it('搜索结果页：只点 .search-input-el 同容器的 .search-button，绝不点隐藏 mini header 的旧按钮（ADR 0076）', () => {
    document.body.innerHTML =
      '<form id="nav-searchform">' +
      '<input class="nav-search-input" value="沃玛" />' +
      '<div class="nav-search-btn"></div>' +
      '</form>' +
      '<div class="search-input-wrap">' +
      '<input class="search-input-el" value="沃玛" />' +
      '<div class="search-button"></div>' +
      '</div>';
    const staleInput = document.querySelector<HTMLInputElement>('.nav-search-input')!;
    const staleBtn = document.querySelector<HTMLElement>('.nav-search-btn')!;
    const pageInput = document.querySelector<HTMLInputElement>('.search-input-el')!;
    const pageBtn = document.querySelector<HTMLElement>('.search-button')!;
    const onStale = vi.fn();
    const onPage = vi.fn();
    staleBtn.addEventListener('click', onStale);
    pageBtn.addEventListener('click', onPage);

    expect(submitOriginalSearch(document, '极客湾Geekerwan')).toBe(true);
    expect(pageInput.value).toBe('极客湾Geekerwan');
    expect(onPage).toHaveBeenCalledTimes(1);
    // 旧按钮连的是另一个 input（值还是上一轮搜索词）→ 不能被点到
    expect(onStale).not.toHaveBeenCalled();
    expect(staleInput.value).toBe('沃玛');
  });

  it('搜索结果页：页面输入框容器内无提交按钮且不在 form 里 → 返回 false（不退回全局旧按钮）', () => {
    document.body.innerHTML =
      '<form id="nav-searchform">' +
      '<input class="nav-search-input" value="沃玛" />' +
      '<div class="nav-search-btn"></div>' +
      '</form>' +
      '<div class="search-input-wrap"><input class="search-input-el" /></div>';
    const onStale = vi.fn();
    document.querySelector<HTMLElement>('.nav-search-btn')!.addEventListener('click', onStale);
    expect(submitOriginalSearch(document, '极客湾Geekerwan')).toBe(false);
    expect(onStale).not.toHaveBeenCalled();
  });
});

describe('ADR 0073：联想新鲜度（旧高亮不配新输入）', () => {
  it('旧结果文本含新词但高亮仍是旧 query（wi → win）→ 必须等 B站 把高亮换成 win', async () => {
    const { input, setSuggestions } = setupDom();
    // 上一轮 wi 的结果：winter/windows 文本都包含 win，旧判据会误判为新鲜
    setSuggestions([
      { text: 'winter', hl: 'wi' },
      { text: 'Windows', hl: 'Wi' },
    ]);
    input.addEventListener('input', () => {
      if (input.value === 'win') {
        setTimeout(
          () =>
            setSuggestions([
              { text: 'Windows', hl: 'Win' },
              { text: 'winter喵', hl: 'win' },
            ]),
          80,
        );
      }
    });
    const data = await requestSearchPanel(document, 'win', { timeoutMs: 800 });
    expect(data).toEqual({
      kind: 'suggestions',
      items: [
        { text: 'Windows', highlight: 'Win' },
        { text: 'winter喵', highlight: 'win' },
      ],
    });
  });

  it('多词查询忽略空白（win 11 → B站 高亮 win11）也算新鲜', async () => {
    const { setSuggestions } = setupDom();
    setSuggestions([
      { text: 'win11专业版激活', hl: 'win11' },
      { text: 'win11更新', hl: 'win11' },
    ]);
    const data = await requestSearchPanel(document, 'win 11', { timeoutMs: 200 });
    expect(data?.kind).toBe('suggestions');
  });

  it('超时仍只有旧高亮 → 返回 null（不显示错配的旧结果）', async () => {
    const { setSuggestions } = setupDom();
    setSuggestions([{ text: 'winter', hl: 'wi' }]);
    expect(await requestSearchPanel(document, 'win', { timeoutMs: 80 })).toBeNull();
  });
});
