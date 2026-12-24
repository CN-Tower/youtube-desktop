/** YouTube 选择器集中定义（docs 附录 A）。YouTube 改版时只改这里。 */
export const SEL = {
  /** YouTube 应用根节点：服务器返回的 HTML 里就有；没有它的页面（关于、条款、404 等）也没有默认 header */
  app: 'ytd-app',
  mastheadContainer: '#masthead-container',
  masthead: 'ytd-masthead',
  mastheadStart: 'ytd-masthead #start',
  logo: 'ytd-masthead #start #logo',
  guideButton: 'ytd-masthead #guide-button',
  drawer: 'tp-yt-app-drawer#guide',
  pageManager: 'ytd-page-manager#page-manager',
  watchFlexy: 'ytd-watch-flexy',
  /** 剧场模式播放器所在的整宽容器（theater 2.1），剧场模式下 ytd-watch-flexy 带 theater、full-bleed-player 属性 */
  theaterContainer: 'ytd-watch-flexy #full-bleed-container',
  /** 播放器的占位容器：默认模式在 #primary 里，剧场模式在整宽容器里，播放器 fixed 后仍保持原尺寸（theater 2.1） */
  playerContainer: 'ytd-watch-flexy #player-container',
  /** 播放器控制栏的剧场模式按钮，T 键和它是同一个切换 */
  theaterButton: '#movie_player .ytp-size-button',
  /** 播放器：普通播放页 / Shorts（docs 8.6，M0 确认） */
  player: '#movie_player',
  shortsPlayer: '#shorts-player',
  playerVideo: '#movie_player video',
  /** 播放器正在播放广告（ad-block 5.3）：YouTube 在广告期间给 #movie_player 加 ad-showing */
  playerAdShowing: '#movie_player.ad-showing',
  shortsVideo: '#shorts-player video',
  watchTitle: 'ytd-watch-metadata h1',
  channelTrailer: 'ytd-channel-video-player-renderer',
  /** 首页视频网格（home-grid 2.1） */
  homeGrid: 'ytd-browse[page-subtype="home"] ytd-rich-grid-renderer',
  /** 首页视频栏目（"重大新闻"等带展开按钮的 rich shelf，home-grid 5.7）；Shorts 栏带 is-shorts 另算 */
  homeShelf: 'ytd-browse[page-subtype="home"] ytd-rich-shelf-renderer:not([is-shorts])[has-expansion-button]',
  /** 左侧菜单常驻展开（非悬浮）时 ytd-app 带这个属性（home-grid 2.2） */
  guidePersistent: 'ytd-app[guide-persistent-and-visible]',

  // ---- 手柄（specs/2026-12-17-gamepad.md 8.1、8.2，M0 对照 DOM 定稿）----
  /** 播放器整体算一个目标，确认键发 k */
  gamepadPlayers: '#movie_player, #shorts-player',
  /** 视频卡片整体算一个目标，嵌套命中时取最外层 */
  gamepadCards:
    'ytd-rich-item-renderer, yt-lockup-view-model, ytd-video-renderer, ytd-compact-video-renderer, ytd-grid-video-renderer, ytd-playlist-panel-video-renderer, ytd-reel-item-renderer, ytm-shorts-lockup-view-model',
  /** 卡片里的缩略图链接：确认键点它的中心；找不到时用第一个 a[href] */
  gamepadCardLink: 'a#thumbnail, a.yt-lockup-view-model__content-image, a.shortsLockupViewModelHostEndpoint, a.reel-item-endpoint, a#wc-endpoint',
  /** 卡片的"更多操作"（⋮）按钮 */
  gamepadCardMenu:
    '.yt-lockup-metadata-view-model__menu-button button, .yt-lockup-metadata-view-model-wiz__menu-button button, ytd-menu-renderer yt-icon-button#button button, ytd-menu-renderer #button-shape button, ytd-menu-renderer button, .shortsLockupViewModelHostOutsideMetadataMenu button, button[aria-haspopup]',
  /** YouTube 的弹层：菜单和对话框。有可见的匹配节点时焦点只在它们里面移动 */
  gamepadPopups: 'ytd-popup-container tp-yt-iron-dropdown, ytd-popup-container tp-yt-paper-dialog, ytd-popup-container yt-sheet-view-model, tp-yt-paper-dialog[opened]',
  /** YouTube 搜索框（主界面 Y 键聚焦） */
  gamepadSearch: 'ytd-masthead input#search, ytd-masthead yt-searchbox input, ytd-masthead input[name="search_query"]',
  /** 区域（gamepad 8.2）：同区域优先。header 包括 YouTube masthead 和客户端自己的 header */
  gamepadRegionHeader: '#masthead-container, #ytdc-header, #ytdc-player-header, #ytdc-browser-header',
  gamepadRegionGuide: 'tp-yt-app-drawer, ytd-mini-guide-renderer',
  gamepadRegionContent: 'ytd-page-manager',
} as const
