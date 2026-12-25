import type { ComponentChildren, JSX } from 'preact';
import { useId, useState } from 'preact/hooks';
import { showToast } from '@ui-kit/lib/toast';
import type { SectionId } from '../sections/index';
import { Icon } from '@ui-kit/Icon';

export interface ParamItem {
  label: string;
  value: string;
  note?: string | undefined;
}

export interface ShowBlockProps {
  /** 锚点与 testid 后缀：块 = `block-${id}`，画布 = `${id}-preview` */
  id: string;
  title: string;
  eyebrow?: string | undefined;
  description?: string | undefined;
  /** 可交互预览主体（画布） */
  children: ComponentChildren;
  /** 状态矩阵（静态或可交互） */
  states?: ComponentChildren;
  params?: readonly ParamItem[] | undefined;
  tokens?: readonly string[] | undefined;
  source?: string | undefined;
  note?: string | undefined;
}

export interface SectionPageProps {
  id: SectionId;
  eyebrow: string;
  title: string;
  lead?: string | undefined;
  children: ComponentChildren;
}

export interface TokenChipProps {
  name: string;
  copyable?: boolean | undefined;
}

/** TokenChip：点击复制 `var(--xxx)` 并 Toast 反馈；copyable=false 时渲染静态 <code>。 */
export function TokenChip({ name, copyable = true }: TokenChipProps): JSX.Element {
  const label = `var(${name})`;
  if (!copyable) {
    return (
      <code class="mx-token-chip mx-token-chip--static" data-token={name}>
        {label}
      </code>
    );
  }
  const handleCopy = (): void => {
    const done = (): void => {
      showToast({ message: `已复制 ${label}`, kind: 'info', durationMs: 2400 });
    };
    const fail = (): void => {
      showToast({ message: '复制失败，请手动选择文本', kind: 'warning', durationMs: 2400 });
    };
    if (
      typeof navigator !== 'undefined' &&
      navigator.clipboard &&
      typeof navigator.clipboard.writeText === 'function'
    ) {
      navigator.clipboard.writeText(label).then(done).catch(fail);
    } else {
      fail();
    }
  };
  return (
    <button
      type="button"
      class="mx-token-chip"
      data-token={name}
      data-testid={`token-chip-${name}`}
      title={`复制 ${label}`}
      onClick={handleCopy}
    >
      {label}
    </button>
  );
}

/** ShowBlock 蓝图：头部 → 画布 → 可选状态行 → 可选元信息（折叠：参数 / Token / 依据 / 补充）。 */
export function ShowBlock(props: ShowBlockProps): JSX.Element {
  const { id, title, eyebrow, description, children, states, params, tokens, source, note } = props;
  const titleId = useId();
  const [metaOpen, setMetaOpen] = useState(false);
  const hasParams = Boolean(params && params.length > 0);
  const hasTokens = Boolean(tokens && tokens.length > 0);
  const hasMeta = hasParams || hasTokens || Boolean(source) || Boolean(note);
  const summaryParts: string[] = [];
  if (hasParams && params) summaryParts.push(`参数 ${params.length}`);
  if (hasTokens && tokens) summaryParts.push(`Token ${tokens.length}`);
  if (source || note) summaryParts.push('依据');
  const summary = summaryParts.join(' · ');

  return (
    <section
      class="show-block"
      id={`block-${id}`}
      data-testid={`block-${id}`}
      aria-labelledby={titleId}
    >
      <header class="show-block__head">
        {eyebrow ? <span class="show-block__eyebrow">{eyebrow}</span> : null}
        <h2 class="show-block__title" id={titleId}>
          {title}
        </h2>
        {description ? <p class="show-block__desc">{description}</p> : null}
      </header>
      <div class="show-block__preview" data-testid={`${id}-preview`}>
        {children}
      </div>
      {states ? (
        <div class="show-block__states">
          <span class="show-block__label">状态</span>
          <div class="show-block__states-body">{states}</div>
        </div>
      ) : null}
      {hasMeta ? (
        <footer class="show-block__meta" data-open={metaOpen ? 'true' : 'false'}>
          <button
            type="button"
            class="show-block__meta-toggle"
            data-testid={`${id}-meta-toggle`}
            aria-expanded={metaOpen}
            aria-controls={`${id}-meta`}
            onClick={() => setMetaOpen((value) => !value)}
          >
            <span class="show-block__meta-summary">{summary}</span>
            <Icon name="chevron-down" size={16} class="show-block__meta-chevron" />
          </button>
          <div
            class="show-block__meta-body"
            id={`${id}-meta`}
            role="region"
            aria-label="参数、Token 与依据"
            data-testid={`${id}-meta`}
            hidden={!metaOpen}
          >
            {hasParams && params ? (
              <dl class="show-block__params">
                {params.map((param) => (
                  <div class="show-block__param" key={param.label}>
                    <dt>{param.label}</dt>
                    <dd>
                      {param.value}
                      {param.note ? (
                        <span class="show-block__param-note"> {param.note}</span>
                      ) : null}
                    </dd>
                  </div>
                ))}
              </dl>
            ) : null}
            {hasTokens && tokens ? (
              <ul class="show-block__tokens" aria-label="对应 Token">
                {tokens.map((token) => (
                  <li key={token}>
                    <TokenChip name={token} />
                  </li>
                ))}
              </ul>
            ) : null}
            {source ? <p class="show-block__source">依据：{source}</p> : null}
            {note ? <p class="show-block__note">补充：{note}</p> : null}
          </div>
        </footer>
      ) : null}
    </section>
  );
}

/** SectionPage：页面头（eyebrow → h1[data-testid=page-title] → lead）+ 块容器（gap 32）。 */
export function SectionPage(props: SectionPageProps): JSX.Element {
  const { id, eyebrow, title, lead, children } = props;
  return (
    <article class="mx-section" data-testid={`section-${id}`}>
      <header class="mx-page-header">
        <span class="mx-page-header__eyebrow">{eyebrow}</span>
        <h1 class="mx-page-header__title" data-testid="page-title">
          {title}
        </h1>
        {lead ? <p class="mx-page-header__lead">{lead}</p> : null}
      </header>
      <div class="mx-section__blocks">{children}</div>
    </article>
  );
}
