/**
 * 首页美化的 DOM 选择器与属性常量 —— 单一真相源（v2，PLAN §3.6）。
 *
 * 实测依据：`.tmp/home-beautify-v2/PLAN.md` §1.1 / §2.6 与
 * `.tmp/home-beautify-v2/probe/*.parsed.json`（2026-12-22 登录态首页实测）。
 *
 * ⚠️ 与首页净化共用的三个 selector **re-export** 自 `../site-clean/home-selectors`，
 *    不在这里复制字面量（单一真相源）。
 */

export {
  FEED_CONTAINER_SELECTOR,
  FLOOR_CARD_SELECTOR,
  SWIPE_SELECTOR,
} from '../site-clean/home-selectors';

/** 首页美化唯一 `<style>` 节点 id（与净化 / 广告的 style 互不引用） */
export const STYLE_ID = 'pluma-home-beautify-style';

/** 根作用域属性：值 `'on'` 时全部规则生效；关闭时整个属性移除 */
export const ROOT_ATTR = 'data-pluma-home-beautify';

// ── 隐藏原顶栏 / 频道栏（v2：整块隐藏，顶栏改由 Shadow DOM 重建） ──
/** 原顶栏整块（banner + bar + 频道栏）—— 隐藏 + 必选锚点 */
export const HEADER_SELECTOR = '.bili-header';
/** 滚动后固定出现的频道栏 —— 隐藏 */
export const FIXED_CHANNEL_SELECTOR = '.header-channel';
/** 原顶栏内的频道区 —— 隐藏 */
export const HEADER_CHANNEL_SELECTOR = '.bili-header__channel';
/** 原顶栏右侧「动态 / 热门」图标 —— 隐藏 + 数据读取 */
export const CHANNEL_ICONS_SELECTOR = '.channel-icons';
/** 原频道区右侧 6 个快捷入口容器 —— 隐藏 */
export const RIGHT_CHANNEL_SELECTOR = '.right-channel-container';

// ── 内容区锚点 / 网格 ──
/** 首页推荐流根 —— 必选锚点 */
export const FEED_ROOT_SELECTOR = '.bili-feed4';
/** 推荐流网格容器（CSS 重排 + resultbar 插入点） */
export const CONTAINER_SELECTOR = '.container.is-version8';
/** 首页推荐流外层（v3 全宽覆写：main → feed2 → aside → container） */
export const FEED_MAIN_SELECTOR = 'main.bili-feed4-layout';
/** 推荐流二级容器（v3 全宽：width 100% / max-width none） */
export const FEED2_SELECTOR = '.feed2';
/** 推荐流楼层侧栏容器（v3 全宽：width 100% / max-width none） */
export const FEED_ASIDE_SELECTOR = '.recommended-container_floor-aside';
/** 视频卡外层（网格子项；min-width: 0 防溢出） */
export const FEED_CARD_SELECTOR = '.bili-feed-card';
/** 普通视频卡（排除广告标记 `data-pluma-ad="1"`） */
export const VIDEO_CARD_SELECTOR = ".bili-video-card.is-rcmd:not([data-pluma-ad='1'])";

// ── 视频卡内部（实测类名，见 probe/tools.parsed.json） ──
export const VIDEO_CARD_COVER_WRAP_SELECTOR = '.bili-video-card__image--wrap';
export const VIDEO_CARD_COVER_SELECTOR = '.bili-video-card__image';
export const VIDEO_CARD_COVER_PICTURE_SELECTOR = '.bili-video-card__cover';
export const VIDEO_CARD_STATS_SELECTOR = '.bili-video-card__stats';
export const VIDEO_CARD_DURATION_SELECTOR = '.bili-video-card__stats__duration';
export const VIDEO_CARD_INFO_SELECTOR = '.bili-video-card__info';
export const VIDEO_CARD_TITLE_SELECTOR = '.bili-video-card__info--tit';
export const VIDEO_CARD_OWNER_SELECTOR = '.bili-video-card__info--owner';
export const VIDEO_CARD_BOTTOM_SELECTOR = '.bili-video-card__info--bottom';
/** 封面遮罩层（hover 蒙层 + stats，绝对定位贴封面） */
export const VIDEO_CARD_MASK_SELECTOR = '.bili-video-card__mask';
/**
 * 信息区小标签（「1千点赞」「课堂」等，ADR 0058 视觉审查）：B站 用 **inline style**
 * 写死橙色（`color:var(--Or5);background-color:var(--Or1);border:1px solid var(--Or1)`）+
 * 4px 圆角 → 覆盖成强调色 soft chip 需要 `!important`（内联样式只能被 `!important` 压过）。
 */
export const VIDEO_CARD_RCMD_LABEL_SELECTOR = '.bili-video-card__info--rcmd-label';

// ── 搜索结果页（search.bilibili.com，ADR 0058） ──
/** 搜索页布局根（锚点 + 横向 gutter 容器） */
export const SEARCH_LAYOUT_SELECTOR = '.search-layout';
/** 搜索页头部区（原搜索框 + tabs + 筛选） */
export const SEARCH_HEADER_SELECTOR = '.search-header';
/** 原搜索框整行（搜索框已迁入 Shadow 顶栏 → 隐藏整行；原 input 仍保留给联想代理） */
export const SEARCH_INPUT_ROW_SELECTOR = '.search-input';
/** 原站搜索输入框（搜索联想代理的同步目标） */
export const SEARCH_INPUT_EL_SELECTOR = '.search-input-el';
/** 搜索页分类 tabs 容器 */
export const SEARCH_TABS_SELECTOR = '.search-tabs';
/** 搜索页排序 / 筛选条件容器 */
export const SEARCH_CONDITIONS_SELECTOR = '.search-conditions';
/** 搜索页结果区 */
export const SEARCH_CONTENT_SELECTOR = '.search-content';
/** 搜索结果视频列表（flex 5 列 → 重排为网格） */
export const SEARCH_VIDEO_LIST_SELECTOR = '.video-list';
/** 搜索结果普通视频卡（无 `.is-rcmd`；仍排除广告标记） */
export const SEARCH_VIDEO_CARD_SELECTOR = ".bili-video-card:not([data-pluma-ad='1'])";
/** 搜索页分页器 */
export const SEARCH_PAGINATION_SELECTOR = '.vui_pagenation';
/** 搜索页「UP 主」结果块（综合 Tab 顶部的用户+其视频列表） */
export const SEARCH_USER_LIST_SELECTOR = '.user-list';
/** 综合 Tab 的 UP 主视频卡（含 `.user-info` 头部 + `.user-video-info` 视频网格） */
export const SEARCH_USER_VIDEO_CARD_SELECTOR = '.b-user-video-card';
/** 「用户」Tab（`/upuser`）里的 UP 主卡片 */
export const SEARCH_USER_INFO_CARD_SELECTOR = '.b-user-info-card';
/** 「用户」Tab 的卡片列表容器（`.media-list.row`） */
export const SEARCH_USER_MEDIA_LIST_SELECTOR = '.media-list';
/** UP 主头像容器 */
export const SEARCH_USER_AVATAR_SELECTOR = '.search-user-avatar';
/** 番剧 / 影视结果页的媒体卡（`.media-card`） */
export const SEARCH_MEDIA_CARD_SELECTOR = '.media-card';
/** 专栏结果页的文章卡（`.b-article-card`） */
export const SEARCH_ARTICLE_CARD_SELECTOR = '.b-article-card';
/** 直播结果页：主播卡 / 直播间列表 / 子筛选 */
export const SEARCH_LIVE_USER_CARD_SELECTOR = '.b-user-live-card';
export const SEARCH_LIVE_USER_LIST_SELECTOR = '.live-user-cards';
export const SEARCH_LIVE_ROOM_LIST_SELECTOR = '.live-room-cards';
export const SEARCH_LIVE_CONDITION_SELECTOR = '.live-condition';

// ── 搜索结果页组件补充（ADR 0058 视觉审查，2026-12-24） ──
/** 页脚整块（B站 原版：实色灰底 + 品牌色圆形图标；重构为玻璃卡 + 中性图标） */
export const SEARCH_FOOTER_SELECTOR = '.biliMainFooterWrapper';
/** 更多筛选：日期输入触发器（`.date-trigger.start` / `.end`） */
export const SEARCH_DATE_TRIGGER_SELECTOR = '.date-trigger';
/** 更多筛选：日期选择弹层（vue-datepicker，浮层 → 唯一带 blur 的页面级组件） */
export const SEARCH_DATEPICKER_MENU_SELECTOR = '.search-date-picker__menu';
/** 媒体卡（番剧 / 影视）封面角标（大会员 / 会员特价 / 独家；B站 用 inline style 写死品牌色） */
export const SEARCH_MEDIA_IMAGE_TAG_SELECTOR = '.media-card-image-tag';
/** 媒体卡集数按钮上的「会员」角标（B站 用 `scale(.5)` 缩成 17×9 不可读小点） */
export const SEARCH_MEDIA_FOOTER_BADGE_SELECTOR = '.media-footer-badge';
/** 媒体卡集数 / 语言按钮 */
export const SEARCH_MEDIA_FOOTER_BTN_SELECTOR = '.media-footer-btn';
/** 专栏卡封面容器（带 `.bd_radius` 工具类 → `border-radius: 6px !important`） */
export const SEARCH_ARTICLE_BANNER_SELECTOR = '.article-banner';

// ── 视频详情页（www.bilibili.com/video/*，ADR 0059） ──
/** 视频页内容根（`#mirror-vdcon`，B站 布局为 flex：左主栏 + 右 350 侧栏）—— 必选锚点 */
export const VIDEO_ROOT_SELECTOR = '#mirror-vdcon';
/** 视频页左主栏（标题 / 播放器 / 工具栏 / 简介 / 标签 / 评论） */
export const VIDEO_LEFT_COLUMN_SELECTOR = '.left-container';
/** 视频页右侧栏（创作团队 / 弹幕列表 / 接下来播放） */
export const VIDEO_RIGHT_COLUMN_SELECTOR = '.right-container';
/** 视频页右侧栏 sticky 内层 */
export const VIDEO_RIGHT_INNER_SELECTOR = '.right-container-inner';
/** 标题 + 元信息块 */
export const VIDEO_INFO_SELECTOR = '#viewbox_report';
/** 视频标题 `h1.video-title` */
export const VIDEO_TITLE_SELECTOR = '.video-info-title h1.video-title';
/** 元信息行（播放量 / 弹幕数 / 发布时间 / 未经作者授权提示） */
export const VIDEO_META_SELECTOR = '.video-info-meta';
/** 播放器外壳（只动外壳：圆角 / 16:9 自适应；不碰 `#bilibili-player` 内部 `.bpx-player-*` 与 `video`） */
export const VIDEO_PLAYER_WRAP_SELECTOR = '#playerWrap';
/** 播放器挂载根（只设宽高 100% 跟随外壳） */
export const VIDEO_PLAYER_SELECTOR = '#bilibili-player';
/** 工具栏（点赞 / 投币 / 收藏 / 分享 + 举报 / 记笔记 / 更多） */
export const VIDEO_TOOLBAR_SELECTOR = '#arc_toolbar_report';
/** 工具栏左侧主操作项（`.video-like` / `.video-coin` / `.video-fav` / `.video-share-wrap`） */
export const VIDEO_TOOLBAR_LEFT_ITEM_SELECTOR = '.video-toolbar-left-item';
/** 工具栏右侧次操作项（直接子项：举报 / 记笔记 / 更多；不含下拉里的 `.dropdown-item`） */
export const VIDEO_TOOLBAR_RIGHT_ITEM_SELECTOR = '.video-toolbar-right > .video-toolbar-right-item';
/** 简介容器（`#v_desc`） */
export const VIDEO_DESC_SELECTOR = '#v_desc.video-desc-container';
/** 简介正文（B站 inline `height` 控制展开/收起） */
export const VIDEO_DESC_INFO_SELECTOR = '.basic-desc-info';
/** 简介「展开更多 / 收起」 */
export const VIDEO_DESC_TOGGLE_SELECTOR = '.toggle-btn';
/** 标签行容器 */
export const VIDEO_TAG_CONTAINER_SELECTOR = '.video-tag-container';
/** 标签 chip（`.tag-link`：普通标签 / 话题 / BGM） */
export const VIDEO_TAG_LINK_SELECTOR = '.tag-panel .tag-link';
/** 创作团队（`.up-panel-container`：标题 + 成员卡） */
export const VIDEO_UP_PANEL_SELECTOR = '.up-panel-container';
/** 创作团队卡容器（玻璃卡本体） */
export const VIDEO_MEMBERS_CONTAINER_SELECTOR = '.members-info-container';
/** 创作团队成员卡（头像 + 名字 + 角色） */
export const VIDEO_MEMBER_CARD_SELECTOR = '.membersinfo-upcard';
/** 成员名字（B站 inline `color:#FB7299` 粉色 → 需 `!important` 压回标题色） */
export const VIDEO_MEMBER_NAME_SELECTOR = '.staff-name';
/** 单 UP 主信息卡（`.up-info-container`：头像 + 名字 / 签名 + 充电 / 关注按钮） */
export const VIDEO_UP_INFO_SELECTOR = '.up-info-container';
/** 单 UP 主名字（B站 inline `color:#FB7299` 粉色 → 需 `!important` 压回标题色） */
export const VIDEO_UP_NAME_SELECTOR = '.up-name';
/** 视频选集 / 合集模块（`.video-pod`：标题 + 订阅合集 + 可滚动条目列表） */
export const VIDEO_POD_SELECTOR = '.video-pod';
/** 右侧栏弹幕列表（`.danmaku-box`，位于 `#bilibili-player` 之外的辅助 docker） */
export const VIDEO_DANMAKU_BOX_SELECTOR = '.danmaku-box';
/** 弹幕列表折叠头（`.bui-collapse-header`） */
export const VIDEO_DANMAKU_HEADER_SELECTOR = '.bui-collapse-header';
/** 弹幕列表展开体（`.bui-collapse-body`） */
export const VIDEO_DANMAKU_BODY_SELECTOR = '.bui-collapse-body';
/** 弹幕列表行（`.dm-info-row`：时间 + 弹幕内容 + 发送时间） */
export const VIDEO_DANMAKU_ROW_SELECTOR = '.dm-info-row';
/** 弹幕列表列文本 */
export const VIDEO_DANMAKU_TIME_SELECTOR = '.dm-info-time';
export const VIDEO_DANMAKU_TEXT_SELECTOR = '.dm-info-dm';
export const VIDEO_DANMAKU_DATE_SELECTOR = '.dm-info-date';
/** 接下来播放（`.recommend-list-v1`：标题 + 自动连播开关 + 卡片列表 + 展开按钮） */
export const VIDEO_RECOMMEND_SELECTOR = '.recommend-list-v1';
/** 推荐标题行（`.rec-title`：接下来播放 + 自动连播） */
export const VIDEO_REC_TITLE_SELECTOR = '.rec-title';
/** 推荐卡（`.video-page-card-small`；排除广告标记） */
export const VIDEO_REC_CARD_SELECTOR = ".video-page-card-small:not([data-pluma-ad='1'])";
/** 推荐卡内缩略图框（141×80） */
export const VIDEO_REC_THUMB_SELECTOR = '.pic-box';
/** 推荐卡标题（`p.title`） */
export const VIDEO_REC_CARD_TITLE_SELECTOR = '.info .title';
/** 推荐卡 UP 主行（`.upname`） */
export const VIDEO_REC_CARD_OWNER_SELECTOR = '.info .upname';
/** 推荐卡播放信息（`.playinfo`） */
export const VIDEO_REC_CARD_PLAYINFO_SELECTOR = '.info .playinfo';
/** 推荐卡时长角标（`.duration`） */
export const VIDEO_REC_CARD_DURATION_SELECTOR = '.duration';
/** 推荐列表底部「展开」按钮（`.rec-footer`） */
export const VIDEO_REC_FOOTER_SELECTOR = '.rec-footer';
/** 自动连播开关（`.continuous-btn` 内的 `.switch-btn` / `.switch-block`；激活态 `.switch-btn.on`） */
export const VIDEO_AUTOPLAY_SWITCH_SELECTOR = '.continuous-btn .switch-btn';
/** 评论区宿主（`#commentapp`，内含 `bili-comments` open shadow；通过继承 CSS 变量重映射配色） */
export const VIDEO_COMMENTS_SELECTOR = '#commentapp';
/** 视频页右下角悬浮栏（小窗 / 客服 / 顶部） */
export const VIDEO_FIXED_NAV_SELECTOR = '.fixed-sidenav-storage';
/** 悬浮栏按钮（复用首页右侧三按钮玻璃规格） */
export const VIDEO_FIXED_NAV_ITEM_SELECTOR = '.fixed-sidenav-storage-item';

// ── 骨架屏 ──
export const VIDEO_CARD_SKELETON_SELECTOR = '.bili-video-card__skeleton';
export const VIDEO_CARD_SKELETON_COVER_SELECTOR = '.bili-video-card__skeleton--cover';

// ── 赛事 / 直播 / 广告 floor 卡 ──
export const FLOOR_CARD_SURFACE_SELECTOR = '.floor-card.single-card';
export const FLOOR_CARD_INNER_SELECTOR = '.floor-card-inner';
export const FLOOR_CARD_COVER_SELECTOR = '.floor-card .cover-container';
export const FLOOR_CARD_INFO_SELECTOR = '.floor-card .info-container';
/** floor 卡标题（实测 `.info-container .title`，内含 `a.font-medium`） */
export const FLOOR_CARD_TITLE_SELECTOR = '.floor-card .info-container .title';
/** floor 卡副文 / 元数据（实测 `a.sub-title`，UP 主 / 观看数等） */
export const FLOOR_CARD_SUBTITLE_SELECTOR = '.floor-card .info-container .sub-title';
/** floor 卡分类徽标（「直播 / 番剧」等，实测在 `.cover-container` 内） */
export const FLOOR_CARD_BADGE_SELECTOR = '.floor-card .badge';
export const FLOOR_CARD_LAYER_SELECTOR = '.layer';
/**
 * floor 卡标题里的「直播中」pill（实测 `.info-container .title .living`：`<picture class="v-img gif">`
 * + `<span>直播中</span>`；B站 是 `inline-flex` 跟在标题首行 → 挤占标题行）。
 */
export const FLOOR_CARD_LIVING_SELECTOR = '.floor-card .info-container .title .living';

// ── 直播卡 `.bili-live-card`（推荐流 `goto === live` 的第二种直播卡，与 floor 卡并存） ──
// 实测来源：B站 首页 bundle（`BiliLiveCard` 组件 + `.bili-live-card*` 规则，2026-12-24）。
// 结构：`.bili-live-card > .bili-live-card__skeleton`（常驻占位撑高度）+ `.bili-live-card__wrap`（绝对定位）>
// `__image--link > __image > __cover + __stats` 与 `__info > __info--text > __info--tit + __info--uname`。
export const LIVE_CARD_SELECTOR = '.bili-live-card';
export const LIVE_CARD_WRAP_SELECTOR = '.bili-live-card__wrap';
export const LIVE_CARD_COVER_SELECTOR = '.bili-live-card__image';
export const LIVE_CARD_STATS_SELECTOR = '.bili-live-card__stats';
export const LIVE_CARD_INFO_SELECTOR = '.bili-live-card__info';
export const LIVE_CARD_TITLE_SELECTOR = '.bili-live-card__info--tit';
export const LIVE_CARD_UNAME_SELECTOR = '.bili-live-card__info--uname';
export const LIVE_CARD_LIVING_SELECTOR = '.bili-live-card__info--living';
export const LIVE_CARD_SKELETON_COVER_SELECTOR = '.bili-live-card__skeleton--cover';
export const LIVE_CARD_SKELETON_INFO_SELECTOR = '.bili-live-card__skeleton--info';

// ── 边缘工具 / 换一换 / resultbar ──
/** 原「换一换」悬浮按钮（视觉隐藏，保留节点以便 `.click()` 转发） */
export const ROLL_BTN_SELECTOR = '.roll-btn';
/** 右下角边缘工具容器 */
export const PALETTE_SELECTOR = '.palette-button-wrap, .palette-button-outer';
/** 边缘工具容器（列容器本体；B站 把按钮直接挂在 `.palette-button-wrap` 下） */
export const PALETTE_WRAP_SELECTOR = '.palette-button-wrap';
/** 边缘工具里的按钮本体（实测 `.float-button`） */
export const PALETTE_BUTTON_SELECTOR = '.float-button';
/** 右侧悬浮栏里需要隐藏的块：广告卡（`.fixed-card`）与反馈/客服/更多（`.storage-box`） */
export const PALETTE_HIDE_SELECTOR = '.fixed-card, .storage-box';
/** 保留的三个按钮：稍后再看（`.watchlater-pip-button`）/ 刷新内容（`.flexible-roll-btn`）/ 回到顶部（`.to-top-btn`） */
export const PALETTE_KEEP_SELECTORS = [
  '.watchlater-pip-button',
  '.flexible-roll-btn',
  '.to-top-btn',
] as const;
/** resultbar（document DOM，由 T04 挂载） */
export const RESULTBAR_CLASS = 'pluma-home-resultbar';
export const RESULTBAR_COUNT_CLASS = 'pluma-home-resultbar__count';
/** resultbar 右端「换一换」按钮（位置固定在本行右端，非悬浮控件；ADR 0061） */
export const RESULTBAR_ROLL_CLASS = 'pluma-home-resultbar__roll';

// ── 数据读取（只读原 header DOM；v2 顶栏 / 分区浮层的数据源） ──
export const ORIG_LEFT_LINK = '.left-entry a[href]';
export const ORIG_RIGHT_LINK = '.right-entry a[href]';
export const ORIG_CHANNEL_LINK = '.channel-items__left .channel-link';
export const ORIG_CHANNEL_LINK_RIGHT = '.channel-items__right .channel-link__right';
export const ORIG_CHANNEL_ICON = '.channel-icons__item';
export const ORIG_SEARCH_INPUT = '.center-search-container input';

// ── 个人空间页（space.bilibili.com，ADR 0060） ──
/** 空间内容根（`.space-main`：各 Tab 的主容器，必选锚点） */
export const SPACE_ROOT_SELECTOR = '.space-main';
/** 原站 mini 顶栏宿主（`header#biliMainHeader`，顶栏由 Shadow DOM 重建 → 隐藏） */
export const SPACE_HEADER_HOST_SELECTOR = '#biliMainHeader';
/** 空间主题背景层（固定层，用首页渐变壁纸取代 → 隐藏） */
export const SPACE_THEME_BG_SELECTOR = '.space-theme-bg';
/** 空间个人头部（banner + 用户信息） */
export const SPACE_PROFILE_HEADER_SELECTOR = '.space-header';
/** 空间导航条（主页 / 动态 / 投稿 / 合集 / 收藏 / 追番 / 设置 + 搜索 + 统计） */
export const SPACE_NAVBAR_SELECTOR = '.space-navbar';
/** 空间右侧栏容器（首页 / 动态 / 上传共用 `.aside` / `__right`） */
export const SPACE_ASIDE_SELECTOR = '.aside';
/** 空间首页区块（`.section-wrap`：视频 / 收藏夹 / 追番 / 投币 / 合集 / 点赞） */
export const SPACE_SECTION_SELECTOR = '.section-wrap';
/** 空间视频卡（B站 空间版 `.bili-video-card`：`.bili-cover-card` 新封面结构） */
export const SPACE_VIDEO_CARD_SELECTOR = ".bili-video-card:not([data-pluma-ad='1'])";
/** 空间追番卡（封面 154×205 + 右侧详情） */
export const SPACE_BANGUMI_CARD_SELECTOR = '.bili-bangumi-card';
/** 空间收藏夹卡 */
export const SPACE_FAV_CARD_SELECTOR = '.fav-card';
/** 动态卡片 */
export const SPACE_DYN_ITEM_SELECTOR = '.bili-dyn-item';
/** 动态转发 / 引用块（内层浅底卡片） */
export const SPACE_DYN_ORIG_SELECTOR = '.bili-dyn-content__orig';
/** 竖向侧栏筛选（上传 / 动态 / 追番共用 `.side-nav`） */
export const SPACE_SIDE_NAV_SELECTOR = '.side-nav';
/** 空间「顶部」悬浮按钮 */
export const SPACE_FLOAT_SELECTOR = '.space-float .float-button';
/** 空间分页器（收藏 / 追番 / 上传共用） */
export const SPACE_PAGINATION_SELECTOR = '.vui_pagenation';
/** 投稿页视频卡外层（左日期 + 右视频卡） */
export const SPACE_UPLOAD_CARD_SELECTOR = '.upload-video-card';
/** 收藏页左侧收藏夹列表 */
export const SPACE_FAV_ASIDE_SELECTOR = '.favlist-aside';
/** 收藏页主区域 */
export const SPACE_FAVLIST_MAIN_SELECTOR = '.favlist-main';
/** 合集页「前往创作中心添加」占位卡 */
export const SPACE_LISTS_ADD_CARD_SELECTOR = '.add-card';
/** 设置页开关（`.is-checked` 为开启态） */
export const SPACE_SETTINGS_SWITCH_SELECTOR = '.vui_switch--switch';
/** 投稿「图文」页图文卡（`.opus-card`，封面 `.opus-card__cover` + 标题 `.opus-card__title`） */
export const SPACE_OPUS_CARD_SELECTOR = '.opus-card';
/** 投稿「图文」页内容 Tab（全部图文 / 专栏 / 动态） */
export const SPACE_CONTENT_TAB_SELECTOR = '.content-tab';
/** 空间首页「专栏」区文章卡（`.article-card`，封面 `.article-card__cover` + 标题 `.title` + 日期 `.subtitle`） */
export const SPACE_ARTICLE_CARD_SELECTOR = '.article-card';

// ── 动态首页（t.bilibili.com，ADR 0062） ──
/** 动态首页根（`.bili-dyn-home--member`：左栏 + 主栏 + 右栏，必选锚点） */
export const DYNAMIC_ROOT_SELECTOR = '.bili-dyn-home--member';
/** 原站顶栏宿主（`#bili-header-container`，内含 `.bili-header--mini`；隐藏后由 Shadow 顶栏取代） */
export const DYNAMIC_HEADER_HOST_SELECTOR = '#bili-header-container';
/** 左栏「我的信息」卡（头像 + 昵称 + 关注 / 粉丝 / 动态） */
export const DYNAMIC_MY_INFO_SELECTOR = '.bili-dyn-my-info';
/** 左栏「正在直播」卡（sticky，含 `.bili-dyn-live-users__item*`） */
export const DYNAMIC_LIVE_USERS_SELECTOR = '.bili-dyn-live-users';
/** 主栏动态发布框（话题选择 + 标题 + 正文 + 工具条 + 发布按钮） */
export const DYNAMIC_PUBLISHING_SELECTOR = '.bili-dyn-publishing';
/** 主栏关注 UP 主横条（「全部动态」+ UP 头像列表） */
export const DYNAMIC_UP_LIST_SELECTOR = '.bili-dyn-up-list';
/** 主栏分类 tabs（全部 / 视频投稿 / 追番追剧 / 专栏；下划线 `.bili-dyn-list-tabs__highlight`） */
export const DYNAMIC_TABS_SELECTOR = '.bili-dyn-list-tabs';
/** 主栏动态列表（`.bili-dyn-list__items` 内多个 `.bili-dyn-list__item`） */
export const DYNAMIC_LIST_SELECTOR = '.bili-dyn-list';
/** 动态卡本体（`.bili-dyn-item`：头像 + 头部 + 正文 + 操作栏） */
export const DYNAMIC_ITEM_SELECTOR = '.bili-dyn-item';
/** 动态内嵌视频卡（`.bili-dyn-card-video`：左封面 + 右标题 / 简介 / 统计） */
export const DYNAMIC_CARD_VIDEO_SELECTOR = '.bili-dyn-card-video';
/** 动态内嵌番剧 / 影视卡（`.bili-dyn-card-pgc`：左封面 + 角标 + 右标题 / 统计） */
export const DYNAMIC_CARD_PGC_SELECTOR = '.bili-dyn-card-pgc';
/** 动态正文 opus 卡（`.dyn-card-opus`：摘要 + 展开 + 图片 `.bili-album`） */
export const DYNAMIC_OPUS_CARD_SELECTOR = '.dyn-card-opus';
/** 右栏 banner 卡（`.bili-dyn-banner`） */
export const DYNAMIC_BANNER_SELECTOR = '.bili-dyn-banner';
/** 右栏「bilibili热搜」卡（`.bili-dyn-search-trendings`，sticky 区） */
export const DYNAMIC_TRENDINGS_SELECTOR = '.bili-dyn-search-trendings';
/** 右下角悬浮「顶部」按钮（`.bili-dyn-sidebar__btn`，inline `display:none` 控制显隐） */
export const DYNAMIC_SIDEBAR_BTN_SELECTOR = '.bili-dyn-sidebar__btn';

// ── 动态详情页（t.bilibili.com/<id> 与 www.bilibili.com/opus/<id>，ADR 0063） ──
/** 详情页根（t 站 `#app > .content` / www 站 `#app > .opus-detail`，二者皆可；必选锚点） */
export const DYNAMIC_DETAIL_ROOT_SELECTOR = '#app > .content, #app > .opus-detail';
/** t 站动态详情：主卡容器（`.card` 内 `.bili-dyn-item` + `.bili-tabs.dyn-tabs`） */
export const DYNAMIC_DETAIL_CONTENT_SELECTOR = '#app > .content';
/** t 站动态详情：主卡外层（B站 白色底卡 → 透明化，改由内部玻璃卡承载） */
export const DYNAMIC_DETAIL_CARD_SELECTOR = '#app > .content > .card';
/** www 站 opus 详情：主列（`.opus-detail`：`.bili-opus-view` + `.bili-tabs.opus-tabs` + `.right-sidebar-wrap`） */
export const DYNAMIC_DETAIL_OPUS_SELECTOR = '#app > .opus-detail';
/** www 站 opus 详情：作者区 / 正文（`.opus-module-author` / `.opus-module-content`） */
export const DYNAMIC_DETAIL_OPUS_AUTHOR_SELECTOR = '.opus-module-author';
export const DYNAMIC_DETAIL_OPUS_CONTENT_SELECTOR = '.opus-module-content';
/** 评论区 tabs（`.bili-tabs`：评论 / 赞与转发；`.bili-tabs__active-bar` 为下划线指示条） */
export const DYNAMIC_DETAIL_TABS_SELECTOR = '.bili-tabs';
/** 评论区容器（`.comment-wrap` > `.bili-comment-container` > `bili-comments` open shadow） */
export const DYNAMIC_DETAIL_COMMENT_WRAP_SELECTOR = '.comment-wrap';
/** 赞与转发列表（`.reaction-list`：`.reaction-item` + 关注按钮 + 加载更多） */
export const DYNAMIC_DETAIL_REACTION_LIST_SELECTOR = '.reaction-list';
/** 右侧悬浮操作栏（`.side-toolbar` > `.side-toolbar__box` 动作列 + `.side-toolbar__bottom` 顶部按钮） */
export const DYNAMIC_DETAIL_TOOLBAR_SELECTOR = '.side-toolbar';
export const DYNAMIC_DETAIL_TOOLBAR_BOX_SELECTOR = '.side-toolbar__box';
export const DYNAMIC_DETAIL_TOOLBAR_BTN_SELECTOR = '.side-toolbar__btn';
/** 右侧操作栏包裹层（t 站 `.sidebar-wrap` 绝对定位在 `.content` 内 / www 站 `.right-sidebar-wrap` 固定定位） */
export const DYNAMIC_DETAIL_SIDEBAR_WRAP_SELECTOR = '.sidebar-wrap';
export const DYNAMIC_DETAIL_RIGHT_SIDEBAR_WRAP_SELECTOR = '.right-sidebar-wrap';

// ── 历史记录页（www.bilibili.com/history，ADR 0064） ──
/** 原站顶栏宿主（`header#biliMainHeader`，与空间页同一个共享 header 组件；必选锚点） */
export const HISTORY_HEADER_HOST_SELECTOR = '#biliMainHeader';
/** 页面根（`main.history-record`，Vue 应用外壳；必选锚点） */
export const HISTORY_ROOT_SELECTOR = 'main.history-record';
/** 历史内容列表（数据加载后渲染：时间线 + 卡片网格） */
export const HISTORY_LIST_SELECTOR = '.history-list';
/** 顶栏标题区（标题 + 记录开关 + 视图切换） */
export const HISTORY_HEAD_SELECTOR = '.main-head';
/** sticky 筛选栏外层（`position: sticky; top: 0`） */
export const HISTORY_BREADCRUMBS_SELECTOR = '.main-breadcrumbs';
/** sticky 筛选栏本体（tabs + 更多筛选 + 搜索 + 清空 / 批量管理） */
export const HISTORY_BREADCRUMBS_BAR_SELECTOR = '.breadcrumbs';
export const HISTORY_BREADCRUMBS_TOP_SELECTOR = '.breadcrumbs__top';
export const HISTORY_BREADCRUMBS_BOTTOM_SELECTOR = '.breadcrumbs__bottom';
/** 分类 tabs（综合 / 视频 / 直播 / 专栏） */
export const HISTORY_TABS_SELECTOR = '.radio-tabs';
export const HISTORY_TAB_ITEM_SELECTOR = '.radio-tabs__item';
/** 更多筛选按钮（展开后带 `.revert`） */
export const HISTORY_FILTER_SWITCHER_SELECTOR = '.filter-switcher';
/** 更多筛选面板（时长 / 时间 / 设备 + 日期区间） */
export const HISTORY_FILTERS_SELECTOR = '.filters';
/** 筛选 chip（面板内） */
export const HISTORY_RADIO_FILTER_ITEM_SELECTOR = '.radio-filter__item';
/** 搜索框（搜索标题 / up 主昵称） */
export const HISTORY_SEARCH_BAR_SELECTOR = '.search-bar';
/** 工具栏按钮（清空历史 / 批量管理 / 删除 / 退出管理） */
export const HISTORY_ACTION_BTN_SELECTOR = '.action-btn';
/** 主内容区（时间线容器） */
export const HISTORY_CONTENT_SELECTOR = '.main-content';
/** 时间线（按天分组：`.history-timeline-item`） */
export const HISTORY_TIMELINE_SELECTOR = '.history-timeline';
export const HISTORY_TIMELINE_ITEM_SELECTOR = '.history-timeline-item';
/** 每个分组的卡片网格 */
export const HISTORY_SECTION_CARDS_SELECTOR = '.section-cards';
/** 卡片外层（`grid-mode` / `list-mode`） */
export const HISTORY_CARD_SELECTOR = '.history-card';
/** 卡片内视频卡（复用空间页 `.bili-video-card` 规格） */
export const HISTORY_VIDEO_CARD_SELECTOR = '.bili-video-card';
/** 右侧悬浮栏（固定层：新版反馈 + 顶部） */
export const HISTORY_SIDE_MENU_SELECTOR = '.fixed-side-menu';
export const HISTORY_SIDE_ACTIONS_SELECTOR = '.right-side';
export const HISTORY_FEEDBACK_SELECTOR = '.feedback';
export const HISTORY_TO_TOP_SELECTOR = '.to-top';
/** 「记录浏览历史」开关 */
export const HISTORY_SWITCH_SELECTOR = '.record-switcher .vui_switch--switch';
/** 页脚（空态下 B站 会显示 `#biliMainFooter` 全局页脚；样式复用搜索页页脚规则） */
export const HISTORY_FOOTER_SELECTOR = '#biliMainFooter';

// ── 直播播放页（live.bilibili.com/<房间号>，ADR 0065） ──
/** 页面根（`.live-room-app`：B站 直播间的 SSR + Vue 应用根，必选锚点） */
export const LIVE_ROOT_SELECTOR = '.live-room-app';
/** 原站直播顶栏（`nav.link-navbar`：固定 64px；就地改造成玻璃胶囊，不替换成 Shadow 顶栏） */
export const LIVE_HEADER_SELECTOR = '.link-navbar';
/** 原站直播顶栏外层（`.link-navbar-ctnr`，白底 + 阴影 → 透明） */
export const LIVE_HEADER_HOST_SELECTOR = '.link-navbar-ctnr';
/** 顶栏右侧区（头像 + 关注 / 购电池 / 下载客户端 / 我要开播；Pluma 入口按钮插在这里） */
export const LIVE_HEADER_RIGHT_SELECTOR = '.link-navbar .right-part';
/** 顶栏搜索区（`.search-block`，收紧内边距给入口让位）；不带 `.link-navbar` 前缀（与导航项同一约定） */
export const LIVE_HEADER_SEARCH_SELECTOR = '.search-block';
/**
 * 顶栏导航项（直播 / 网游 / 手游 / 单机游戏 / …）。
 * ⚠️ 不带 `.link-navbar` 前缀：`live-css.ts` 里统一以 `HDR`（已含 `.link-navbar`）作前缀拼接，
 * 再带前缀会变成 `.link-navbar .link-navbar .nav-item` 永不命中（ADR 0065 §十）。
 */
export const LIVE_NAV_ITEM_SELECTOR = '.nav-item';
/** 顶栏快捷项（关注 / 购买电池 / 下载客户端 / 我要开播）；同样不带 `.link-navbar` 前缀 */
export const LIVE_SHORTCUT_ITEM_SELECTOR = '.shortcut-item';
/** 顶栏导航 hover 面板（`.area-list-panel`）与搜索联想（`.search-pannel`） */
export const LIVE_AREA_PANEL_SELECTOR = '.area-list-panel';
export const LIVE_SEARCH_PANEL_SELECTOR = '.search-pannel';
/** 顶栏「我要开播」按钮（品牌粉 → 强调填充） */
export const LIVE_START_BTN_SELECTOR = '.startlive-btn';
/** 主内容区（`.app-body`：左 989 + 右 300 双栏，宽 1301 居中） */
export const LIVE_APP_BODY_SELECTOR = '.app-body';
/** 页面背景层（`.room-bg` / `#room-background-vm`：B站 主题背景，隐藏改用首页壁纸） */
export const LIVE_ROOM_BG_SELECTOR = '.room-bg';
/** 播放 + 侧栏区（`.player-and-aside-area`） */
export const LIVE_PLAYER_AREA_SELECTOR = '.player-and-aside-area';
/** 播放器卡片（`.player-ctnr`：房间标题条 + 视频 + 礼物栏） */
export const LIVE_PLAYER_CTNR_SELECTOR = '.player-ctnr';
/** 房间标题条（`.vm-header-info`：52px，标题 / 发起者 / 状态标签 / 更多） */
export const LIVE_HEAD_INFO_SELECTOR = '.vm-header-info';
/** B站 皮肤色块用高特异性类 + `!important` 写死白底（`.bg-bright-filter` / `.bgStyle`）→ 用稳定 id 压回 */
export const LIVE_HEAD_INFO_ID = '#head-info-vm';
export const LIVE_GIFT_SECTION_ID = '#gift-control-vm';
export const LIVE_ASIDE_ID = '#aside-area-vm';
export const LIVE_RANK_ID = '#rank-list-vm';
export const LIVE_RANK_CTNR_ID = '#rank-list-ctnr-box';
export const LIVE_CHAT_LIST_ID = '#chat-history-list';
export const LIVE_CHAT_CONTROL_ID = '#chat-control-panel-vm';
export const LIVE_PLAYER_CTNR_ID = '#player-ctnr';
/** 视频 + 礼物栏容器（`.fullscreen-container-paddingbox`：顶部留视频比例高度） */
export const LIVE_PLAYER_BOX_SELECTOR = '.fullscreen-container-paddingbox';
/** 视频区（`.player-section`：只改外壳，不碰播放器内部节点） */
export const LIVE_PLAYER_SECTION_SELECTOR = '.player-section';
/** 礼物栏（`.gift-control-section`：84px） */
export const LIVE_GIFT_SECTION_SELECTOR = '.gift-control-section';
/** 右侧栏（`.aside-area`：房间观众 + 弹幕历史 + 输入框，300×692） */
export const LIVE_ASIDE_SELECTOR = '.aside-area';
/** 房间观众条（`.rank-list-section` / `.rank-list-ctnr`，31px） */
export const LIVE_RANK_SECTION_SELECTOR = '.rank-list-section';
/** 弹幕历史面板（`.chat-history-panel` / `.chat-history-list`） */
export const LIVE_CHAT_PANEL_SELECTOR = '.chat-history-panel';
export const LIVE_CHAT_LIST_SELECTOR = '.chat-history-list';
/** 弹幕输入面板（`.chat-control-panel`，60px） */
export const LIVE_CHAT_CONTROL_SELECTOR = '.chat-control-panel';
/** 下方左栏「TA的动态」（`.room-feed`：复用动态首页 `buildDynamicFeedRules`） */
export const LIVE_ROOM_FEED_SELECTOR = '.room-feed';
/** 「TA的动态」tab 条（`.new-tabs`） */
export const LIVE_FEED_TABS_SELECTOR = '.new-tabs';
/** 下方右栏主播信息卡（`.room-detail-box` / `.room-info-cntr`：公告 / 荣誉 / 简介） */
export const LIVE_ROOM_DETAIL_SELECTOR = '.room-detail-box';
/** 主播信息卡 tabs（`.tabs-ctnr` > `.tab-candidate`） */
export const LIVE_TABS_SELECTOR = '.tabs-ctnr';
/** 右侧固定悬浮栏（`.side-bar-cntr`：实验室 / 关注，44 宽） */
export const LIVE_SIDE_BAR_SELECTOR = '.side-bar-cntr';
/** 页脚（`.link-footer`，灰底全宽 → 透明 + 令牌化） */
export const LIVE_FOOTER_SELECTOR = '.link-footer';
/** 注入的 Pluma 入口按钮（`.link-navbar .right-part` 首位；`live-entry.ts` 挂载） */
export const LIVE_ENTRY_ID = 'pluma-live-entry';

/* ── 消息中心页（message.bilibili.com，ADR 0070） ── */

/** 原顶栏宿主（`header#message-pc-header`，内部仍是共享 `.bili-header` 组件） */
export const MESSAGE_HEADER_HOST_SELECTOR = '#message-pc-header';
/** 页面根（`.message-layout`：左侧导航 + 主区，CSR） */
export const MESSAGE_ROOT_SELECTOR = '.message-layout';
/** 原站背景层（`.message-bgc` 纯色底 / `.message-bg` 纹理层 → 隐藏，换我们的壁纸） */
export const MESSAGE_BG_LAYER_SELECTOR = '.message-bgc, .message-bg';
/** 布局壳 */
export const MESSAGE_LAYOUT_SELECTOR = '.message-layout';
export const MESSAGE_ASIDE_SELECTOR = '.message-aside';
export const MESSAGE_SIDEBAR_SELECTOR = '.message-sidebar';
export const MESSAGE_SIDEBAR_TITLE_SELECTOR = '.message-sidebar__title';
export const MESSAGE_SIDEBAR_ITEM_SELECTOR = '.message-sidebar__item';
export const MESSAGE_SIDEBAR_SETTINGS_SELECTOR = '.message-sidebar__settings';
export const MESSAGE_MAIN_SELECTOR = '.message-main';
/** 各子页共用的标题条（`.message-header`） */
export const MESSAGE_HEADER_SELECTOR = '.message-header';
export const MESSAGE_HEADER_TITLE_SELECTOR = '.message-header__title';
/** 内容区通用壳 */
export const MESSAGE_CONTENT_SELECTOR = '.message-content';
export const MESSAGE_CONTENT_WRAPPER_SELECTOR = '.message-content__wrapper';
export const MESSAGE_CONTENT_INNER_SELECTOR = '.message-content__inner';
/** 卡片容器（`.message-section`） */
export const MESSAGE_SECTION_SELECTOR = '.message-section';
/** 私信页（`#/whisper`） */
export const MESSAGE_WHISPER_SELECTOR = '.whisper';
export const MESSAGE_IM_SELECTOR = '.im-container';
/** 回复 / @ / 收到的赞（`#/reply` / `#/at` / `#/love`）：共用 `.interaction-item` */
export const MESSAGE_INTERACTION_ITEM_SELECTOR = '.interaction-item';
/** 系统通知（`#/system`） */
export const MESSAGE_SYSTEM_SELECTOR = '.system';
export const MESSAGE_NOTIFY_ITEM_SELECTOR = '.notify-item';
/** 消息设置（`#/config`） */
export const MESSAGE_CONFIG_SELECTOR = '.config';
export const MESSAGE_CONFIG_SECTION_SELECTOR = '.config-section';
export const MESSAGE_CONFIG_RADIO_SELECTOR = '.m-radio';
