import type { JSX } from 'preact';
import { useState } from 'preact/hooks';
import { SearchBar, TextField } from '@ui-kit/Field';
import { SectionPage, ShowBlock } from '../ui/ShowBlock';

export function InputsSection(): JSX.Element {
  const [title, setTitle] = useState('');
  const [cover, setCover] = useState('');
  const [rule, setRule] = useState('player.enhance');
  const [token, setToken] = useState('');
  const [note, setNote] = useState('');
  const [query, setQuery] = useState('');

  const ruleInvalid = rule.trim().length === 0 || !rule.includes('.');
  const ruleError = ruleInvalid ? '请输入包含域名后缀的规则，例如 player.enhance.top' : undefined;

  return (
    <SectionPage
      id="inputs"
      eyebrow="Components · 输入"
      title="Inputs"
      lead="6 种输入（普通 / 搜索 / 多行 / 带图标 / 带清除 / 带辅助说明）覆盖默认、聚焦、输入、禁用、错误 5 种状态。底座 48px、圆角 16、聚焦 2px primary 内描边，浮动标签在输入后上浮到 65%。"
    >
      <ShowBlock
        id="inputs-fields"
        eyebrow="Inputs · 表单"
        title="TextField 六种用法"
        description="全部受控可输入：标题输入后出现清除按钮；规则输入不含「.」时立即进入错误态。"
        tokens={[
          '--mui-size-field',
          '--mui-radius-m',
          '--mui-color-secondary-container',
          '--mui-color-primary',
          '--mui-color-error-text',
          '--mui-color-on-secondary-container',
        ]}
        source="TextField.kt · 48dp 高 · r16 · 焦点 2dp primary 内描边 · 错误 error-text"
        states={
          <div class="in-states">
            <div class="in-state">
              <span class="in-state__box">默认</span>
              <span class="in-state__cap">默认 · secondary-container 底</span>
            </div>
            <div class="in-state">
              <span class="in-state__box in-state__box--focus">聚焦</span>
              <span class="in-state__cap">聚焦 · 2px primary 内描边</span>
            </div>
            <div class="in-state">
              <span class="in-state__box in-state__box--filled">
                <span class="in-state__label">输入</span>
                <span class="in-state__value">已输入内容</span>
              </span>
              <span class="in-state__cap">输入 · 标签上浮 + 清除按钮</span>
            </div>
            <div class="in-state">
              <span class="in-state__box in-state__box--disabled">禁用</span>
              <span class="in-state__cap">禁用 · 60% 不透明</span>
            </div>
            <div class="in-state">
              <span class="in-state__box in-state__box--error">错误</span>
              <span class="in-state__cap">错误 · error-text 描边 + helper</span>
            </div>
          </div>
        }
      >
        <div class="in-grid">
          <TextField
            label="视频标题"
            value={title}
            onChange={setTitle}
            clearable
            maxLength={60}
            testId="input-text"
            helper="输入后清除按钮出现；click ✕ 清空并保持焦点"
          />
          <TextField
            label="封面地址"
            value={cover}
            onChange={setCover}
            leadingIcon="image"
            placeholder="cover.png 或相对路径"
            helper="带图标：leadingIcon=image（20px）"
          />
          <TextField
            label="访问口令"
            type="password"
            value={token}
            onChange={setToken}
            leadingIcon="lock"
            placeholder="至少 8 位"
            helper="密码类型 + 前置图标"
          />
          <TextField
            label="自定义规则"
            value={rule}
            onChange={setRule}
            testId="input-error"
            error={ruleError}
            helper="规则包含域名后缀的点号时错误消失"
          />
          <TextField
            label="跟随全局设置"
            value="已锁定 · 由策略下发"
            onChange={() => undefined}
            disabled
            leadingIcon="shield"
            helper="禁用态：字段与标签一起 60% 不透明"
          />
          <TextField
            label="备注（多行）"
            value={note}
            onChange={setNote}
            multiline
            rows={3}
            maxLength={120}
            testId="input-multiline"
            helper={`${note.length} / 120 字 · multiline 最小高 96`}
          />
        </div>
      </ShowBlock>

      <ShowBlock
        id="inputs-search"
        eyebrow="Inputs · 搜索"
        title="SearchBar · 45px 胶囊"
        description="高度保留 SearchBar.kt 的源码值 45px（非 4 倍数）；focus-within 显示 2px primary 内描边，输入后出现清除按钮。"
        tokens={[
          '--mui-size-searchbar',
          '--mui-radius-full',
          '--mui-color-surface-elevated',
          '--mui-color-text-summary',
        ]}
        source="SearchBar.kt · 45dp 高 · r50% · surfaceContainerHigh 底"
      >
        <div class="in-search-demo">
          <div class="in-search-demo__bar">
            <SearchBar
              value={query}
              onChange={setQuery}
              placeholder="搜索设计令牌、组件或页面…"
              testId="input-search"
              ariaLabel="搜索 Showcase"
            />
          </div>
          <p class="in-search-demo__hint">
            {query.length > 0
              ? `正在搜索：「${query}」 · ${query.length} 个字符（清除按钮已出现）`
              : '输入任意文字后右侧出现清除按钮；点击后清空并保持焦点。'}
          </p>
        </div>
      </ShowBlock>
    </SectionPage>
  );
}
