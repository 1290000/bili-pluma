/**
 * 顶栏搜索框（v3.1：受控输入 + 搜索联想面板作为 children 渲染在 form 内）。
 *
 * - 几何保留 v3 放大版（40 高 / 14px / 160–420 / 图标 18 / 提交按钮 32×32）；
 * - 颜色走 `--mui-mat-tint-*` + 焦点环 `--mui-color-primary`；
 * - 有内容时显示「×」清除按钮（v3.2 恢复，对齐未美化前 B站 行为；`type="text"` 不触发原生 cancel）；
 * - `<form role="search">`：submit 由 `TopbarApp` 处理；`onInput` / `onFocus` / `onKeyDown` 交给 TopbarApp
 *   驱动联想面板（`SearchPanel` 作为 children 绝对定位在 form 下方）；
 * - tiny 档：表单 `data-open` 由 `open` 驱动，`.pt-search-toggle` 切 `open`。
 */
import type { ComponentChildren, JSX } from 'preact';
import { Icon } from '@ui-kit/Icon';

export interface SearchBarProps {
  placeholder: string;
  open: boolean;
  value: string;
  inputRef: { current: HTMLInputElement | null };
  toggleRef: { current: HTMLButtonElement | null };
  onToggle(): void;
  onInput(value: string): void;
  onClear(): void;
  onFocus(): void;
  onKeyDown(ev: JSX.TargetedKeyboardEvent<HTMLInputElement>): void;
  onSubmit(ev: Event): void;
  children?: ComponentChildren;
}

export function SearchBar(props: SearchBarProps): JSX.Element {
  return (
    <>
      <form
        class="pt-search"
        role="search"
        aria-label="搜索"
        data-open={props.open ? 'true' : 'false'}
        onSubmit={props.onSubmit}
      >
        <Icon name="search" size={18} />
        <input
          class="pt-search__input"
          ref={props.inputRef}
          type="text"
          id="pt-search-input"
          aria-label="搜索"
          autocomplete="off"
          placeholder={props.placeholder}
          value={props.value}
          onInput={(ev) => props.onInput(ev.currentTarget.value)}
          onFocus={props.onFocus}
          onKeyDown={props.onKeyDown}
        />
        {props.value !== '' ? (
          <button
            class="pt-search__clear"
            type="button"
            aria-label="清除搜索"
            // 点清除不抢输入框焦点（与 B站 原版一致）
            onMouseDown={(ev) => ev.preventDefault()}
            onClick={props.onClear}
          >
            <Icon name="close" size={14} />
          </button>
        ) : null}
        <button class="pt-search__submit" type="submit" aria-label="搜索">
          <Icon name="search" size={18} />
        </button>
        {props.children}
      </form>
      <button
        class="pt-search-toggle"
        type="button"
        aria-label="搜索"
        aria-expanded={props.open ? 'true' : 'false'}
        aria-controls="pt-search-input"
        ref={props.toggleRef}
        onClick={props.onToggle}
      >
        <Icon name="search" size={18} />
      </button>
    </>
  );
}
