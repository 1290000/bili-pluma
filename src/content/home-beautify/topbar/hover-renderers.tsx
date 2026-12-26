/**
 * hover 浮层 7 类渲染器（纯展示 + 原站动作按钮；所有文字走 Preact 文本节点、链接
 * `target="_blank" rel="noopener noreferrer"`，href 在 extract 阶段已过 `safeHref`）。
 * 字段缺失容错：空数组 / undefined 不渲染该块。
 * 图片 `src` 再过一次 `safeImgSrc`（`http://` → `https://`、拒 `javascript:` / `data:`）作渲染兜底。
 *
 * v3.1 功能对齐原站：
 * - 历史 tabs / 收藏文件夹 → 可点击切换（`onAction` → 点击隐藏原站 vpop 对应节点 → 重新提取）；
 * - 赛事「精彩预告」→ 订阅按钮（原站动作）；「热门赛事」→ 序号 + 标题 + 看回放；
 * - 动态 → 头部「正在直播 / 查看更多」+ 直播 UP 列表 + 历史动态分隔 + 右侧封面；
 * - 收藏 → 文件夹可切换 + 作者名；历史 → 封面缩略图 + 时长 + 作者/时间；
 * - 头像 → 链接（个人中心/投稿管理）+ 动作（推荐服务/主题切换/退出登录）。
 */
import type { JSX } from 'preact';
import { safeImgSrc } from '../hover-extract';
import type { HoverAction, HoverBannerItem, HoverPanelModel } from '../hover-model';

type ActionHandler = ((action: HoverAction) => void) | undefined;

/** 图片兜底：非法 / 空 src 不渲染 `<img>` */
function hoverImg(src: string | undefined, className?: string): JSX.Element | null {
  const safe = safeImgSrc(src);
  return safe ? <img class={className} src={safe} alt="" loading="lazy" /> : null;
}

function runAction(ev: Event, onAction: ActionHandler, action: HoverAction | undefined): void {
  ev.preventDefault();
  ev.stopPropagation();
  if (action) onAction?.(action);
}

function renderLinkList(items: readonly { text: string; href: string }[]): JSX.Element {
  return (
    <div class="pt-hp-list">
      {items.map((item, index) => (
        <a
          key={`${item.href}-${index}`}
          class="pt-hp-link"
          href={item.href}
          target="_blank"
          rel="noopener noreferrer"
        >
          {item.text}
        </a>
      ))}
    </div>
  );
}

/** bannerList 的右侧/分组行（可选序号 + 副文 + 订阅按钮） */
function renderBannerRow(
  item: HoverBannerItem,
  index: number,
  onAction: ActionHandler,
): JSX.Element {
  if (item.action) {
    return (
      <div class="pt-hp-match-item" key={`${item.href}-${index}`}>
        <a
          class="pt-hp-match-item__link"
          href={item.href}
          target="_blank"
          rel="noopener noreferrer"
        >
          {item.index ? <span class="pt-hp-match-item__index">{item.index}</span> : null}
          <span class="pt-hp-match-item__body">
            <span class="pt-hp-match-item__title">{item.name}</span>
            {item.meta ? <span class="pt-hp-match-item__meta">{item.meta}</span> : null}
          </span>
        </a>
        <button
          type="button"
          class={item.actionDone ? 'pt-hp-sub pt-hp-sub--done' : 'pt-hp-sub'}
          onClick={(ev) => runAction(ev, onAction, item.action)}
        >
          {item.actionText ?? '订阅'}
        </button>
      </div>
    );
  }
  return (
    <a
      key={`${item.href}-${index}`}
      class="pt-hp-row"
      href={item.href}
      target="_blank"
      rel="noopener noreferrer"
    >
      {item.index ? <span class="pt-hp-match-item__index">{item.index}</span> : null}
      {hoverImg(item.img, 'pt-hp-row__icon')}
      <span class="pt-hp-row__text">{item.name}</span>
      {item.meta ? <span class="pt-hp-match-item__meta">{item.meta}</span> : null}
    </a>
  );
}

export function renderHoverModel(model: HoverPanelModel, onAction?: ActionHandler): JSX.Element {
  switch (model.kind) {
    case 'linkList':
      return renderLinkList(model.items);

    case 'bannerList': {
      // 赛事：左侧 3 张 banner + 右侧两组（热门赛事 / 精彩预告）
      if (model.groups && model.groups.length > 0) {
        return (
          <div class="pt-hp-match">
            {model.banners.length > 0 ? (
              <div class="pt-hp-match-banners">
                {model.banners.map((banner, index) => (
                  <a
                    key={`${banner.href}-${index}`}
                    class="pt-hp-match-banner"
                    href={banner.href}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {hoverImg(banner.img)}
                    {banner.title ? (
                      <span class="pt-hp-match-banner__title">{banner.title}</span>
                    ) : null}
                  </a>
                ))}
              </div>
            ) : null}
            {model.groups.map((group, groupIndex) => (
              <div class="pt-hp-section" key={`${group.title}-${groupIndex}`}>
                {group.title ? <div class="pt-hp-section__title">{group.title}</div> : null}
                <div class="pt-hp-list">
                  {group.items.map((item, index) => renderBannerRow(item, index, onAction))}
                </div>
              </div>
            ))}
          </div>
        );
      }
      return (
        <div class="pt-hp-banner-wrap">
          <div class="pt-hp-banners">
            {model.banners.map((banner, index) => (
              <a
                key={`${banner.href}-${index}`}
                class="pt-hp-banner"
                href={banner.href}
                target="_blank"
                rel="noopener noreferrer"
              >
                {hoverImg(banner.img)}
                {banner.title ? <span class="pt-hp-banner__title">{banner.title}</span> : null}
              </a>
            ))}
          </div>
          {model.list.length > 0 || model.listTitle ? (
            <div class="pt-hp-side">
              {model.listTitle ? <div class="pt-hp-side__title">{model.listTitle}</div> : null}
              {model.list.map((item, index) => renderBannerRow(item, index, onAction))}
            </div>
          ) : null}
        </div>
      );
    }

    case 'feedList':
      return (
        <div class="pt-hp-feedlist">
          {model.header ? (
            <div class="pt-hp-header">
              {model.header.titleHref ? (
                <a
                  class="pt-hp-header__title"
                  href={model.header.titleHref}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {model.header.title}
                </a>
              ) : (
                <span class="pt-hp-header__title">{model.header.title}</span>
              )}
              {model.header.moreHref ? (
                <a
                  class="pt-hp-header__more"
                  href={model.header.moreHref}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {model.header.moreText ?? '查看更多'}
                </a>
              ) : model.header.moreText ? (
                <span class="pt-hp-header__more">{model.header.moreText}</span>
              ) : null}
            </div>
          ) : null}
          {model.live && model.live.length > 0 ? (
            <div class="pt-hp-live">
              {model.live.map((up, index) => (
                <a
                  key={`${up.href}-${index}`}
                  class="pt-hp-live__item"
                  href={up.href}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {hoverImg(up.avatar, 'pt-hp-live__avatar')}
                  <span class="pt-hp-live__name">{up.name}</span>
                </a>
              ))}
            </div>
          ) : null}
          {model.sectionTip ? <div class="pt-hp-tip">{model.sectionTip}</div> : null}
          {model.tabs && model.tabs.length > 0 ? (
            <div class="pt-hp-tabs">
              {model.tabs.map((tab, index) => (
                <span key={`${tab}-${index}`} class="pt-hp-tab">
                  {tab}
                </span>
              ))}
            </div>
          ) : null}
          {model.items.map((item, index) => (
            <a
              key={`${item.href}-${index}`}
              class="pt-hp-feed"
              href={item.href}
              target="_blank"
              rel="noopener noreferrer"
            >
              {hoverImg(item.avatar, 'pt-hp-feed__avatar')}
              <span class="pt-hp-feed__body">
                {item.name ? <span class="pt-hp-feed__name">{item.name}</span> : null}
                <span class="pt-hp-feed__title">{item.title}</span>
                {item.time ? <span class="pt-hp-feed__time">{item.time}</span> : null}
              </span>
              {hoverImg(item.cover, 'pt-hp-feed__cover')}
            </a>
          ))}
        </div>
      );

    case 'historyList': {
      const activeTab = model.activeTab ?? 0;
      return (
        <div
          class={
            model.loading ? 'pt-hp-historylist pt-hp-historylist--loading' : 'pt-hp-historylist'
          }
          aria-busy={model.loading === true ? 'true' : undefined}
        >
          {model.tabs.length > 0 ? (
            <div class="pt-hp-tabs">
              {model.tabs.map((tab, index) => (
                <button
                  key={`${tab}-${index}`}
                  type="button"
                  class={index === activeTab ? 'pt-hp-tab pt-hp-tab--active' : 'pt-hp-tab'}
                  onClick={(ev) => runAction(ev, onAction, { type: 'historyTab', index })}
                >
                  {tab}
                </button>
              ))}
            </div>
          ) : null}
          {model.items.map((item, index) => {
            const meta = [item.up, item.time ?? item.date].filter(Boolean).join(' · ');
            return (
              <a
                key={`${item.href}-${index}`}
                class="pt-hp-row pt-hp-history"
                href={item.href}
                target="_blank"
                rel="noopener noreferrer"
              >
                {item.cover ? (
                  <span class="pt-hp-history__thumb">
                    {hoverImg(item.cover)}
                    {item.duration ? <span class="pt-hp-duration">{item.duration}</span> : null}
                  </span>
                ) : item.duration ? (
                  <span class="pt-hp-duration">{item.duration}</span>
                ) : null}
                <span class="pt-hp-history__body">
                  <span class="pt-hp-history__title">{item.title}</span>
                  {meta ? <span class="pt-hp-history__meta">{meta}</span> : null}
                </span>
              </a>
            );
          })}
        </div>
      );
    }

    case 'favPanel':
      return (
        <div class="pt-hp-favpanel">
          <div
            class={
              model.folders.length > 0
                ? 'pt-hp-favlayout'
                : 'pt-hp-favlayout pt-hp-favlayout--single'
            }
          >
            {model.folders.length > 0 ? (
              <div class="pt-hp-favfolders" role="tablist" aria-label="收藏夹">
                {model.folders.map((folder, index) => {
                  const cls = folder.active ? 'pt-hp-folder pt-hp-folder--active' : 'pt-hp-folder';
                  const body = (
                    <>
                      <span class="pt-hp-folder__name">{folder.name}</span>
                      {folder.count ? (
                        <span class="pt-hp-folder__count">{folder.count}</span>
                      ) : null}
                    </>
                  );
                  return folder.action ? (
                    <button
                      key={`${folder.name}-${index}`}
                      type="button"
                      role="tab"
                      aria-selected={folder.active === true}
                      class={cls}
                      onClick={(ev) => runAction(ev, onAction, folder.action)}
                    >
                      {body}
                    </button>
                  ) : (
                    <span key={`${folder.name}-${index}`} class={cls}>
                      {body}
                    </span>
                  );
                })}
              </div>
            ) : null}
            <div
              class={model.loading ? 'pt-hp-favvideos pt-hp-favvideos--loading' : 'pt-hp-favvideos'}
              aria-busy={model.loading === true ? 'true' : undefined}
            >
              {model.items.length > 0 ? (
                model.items.map((item, index) => (
                  <a
                    key={`${item.href}-${index}`}
                    class="pt-hp-fav"
                    href={item.href}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <span class="pt-hp-fav__thumb">
                      {hoverImg(item.cover)}
                      {item.duration ? <span class="pt-hp-fav__dur">{item.duration}</span> : null}
                    </span>
                    <span class="pt-hp-fav__body">
                      <span class="pt-hp-fav__title">{item.title}</span>
                      {item.author ? <span class="pt-hp-fav__author">{item.author}</span> : null}
                    </span>
                  </a>
                ))
              ) : (
                <div class="pt-hp-empty">该收藏夹暂无视频</div>
              )}
            </div>
          </div>
          {model.allHref ? (
            <div class="pt-hp-favfoot">
              <a
                class="pt-hp-favall"
                href={model.allHref}
                target="_blank"
                rel="noopener noreferrer"
              >
                {model.allText ?? '全部收藏夹'}
              </a>
            </div>
          ) : null}
        </div>
      );

    case 'vipPanel':
      return (
        <div class="pt-hp-vippanel">
          {model.privileges.length > 0 ? (
            <div class="pt-hp-chips">
              {model.privileges.map((item, index) =>
                item.href ? (
                  <a
                    key={`${item.label}-${index}`}
                    class="pt-hp-chip"
                    href={item.href}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {item.label}
                  </a>
                ) : (
                  <span key={`${item.label}-${index}`} class="pt-hp-chip">
                    {item.label}
                  </span>
                ),
              )}
            </div>
          ) : null}
          {model.statusText ? <p class="pt-hp-status">{model.statusText}</p> : null}
          {model.links.length > 0 ? (
            <div class="pt-hp-actions">
              {model.links.map((link, index) => (
                <a
                  key={`${link.href}-${index}`}
                  class="pt-hp-action"
                  href={link.href}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {link.text}
                </a>
              ))}
            </div>
          ) : null}
        </div>
      );

    case 'accountPanel':
      return (
        <div class="pt-hp-accountpanel">
          {model.name || model.badge || model.avatar ? (
            <div class="pt-hp-account">
              {hoverImg(model.avatar, 'pt-hp-account__avatar')}
              <span class="pt-hp-account__body">
                {model.name ? <span class="pt-hp-account__name">{model.name}</span> : null}
                {model.badge ? <span class="pt-hp-account__badge">{model.badge}</span> : null}
              </span>
            </div>
          ) : null}
          {model.stats.length > 0 ? (
            <div class="pt-hp-stats">
              {model.stats.map((stat, index) => (
                <span key={`${stat.label}-${index}`} class="pt-hp-stat">
                  <span class="pt-hp-stat__value">{stat.value}</span>
                  <span class="pt-hp-stat__label">{stat.label}</span>
                </span>
              ))}
            </div>
          ) : null}
          {model.links.length > 0 ? (
            <div class="pt-hp-actions">
              {model.links.map((link, index) => (
                <a
                  key={`${link.href}-${index}`}
                  class="pt-hp-action"
                  href={link.href}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {link.text}
                </a>
              ))}
            </div>
          ) : null}
          {model.actions && model.actions.length > 0 ? (
            <div class="pt-hp-actions">
              {model.actions.map((item, index) => (
                <button
                  key={`${item.text}-${index}`}
                  type="button"
                  class={item.danger ? 'pt-hp-action pt-hp-action--danger' : 'pt-hp-action'}
                  onClick={(ev) => runAction(ev, onAction, item.action)}
                >
                  {item.text}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      );

    default:
      return <div class="pt-hp-list" />;
  }
}
