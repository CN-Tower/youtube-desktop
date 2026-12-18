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
} as const
