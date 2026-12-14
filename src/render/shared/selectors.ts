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
  /** 播放器：普通播放页 / Shorts（docs 8.6，M0 确认） */
  player: '#movie_player',
  shortsPlayer: '#shorts-player',
  playerVideo: '#movie_player video',
  shortsVideo: '#shorts-player video',
  watchTitle: 'ytd-watch-metadata h1',
  channelTrailer: 'ytd-channel-video-player-renderer',
  /** 首页视频网格（home-grid 2.1） */
  homeGrid: 'ytd-browse[page-subtype="home"] ytd-rich-grid-renderer',
  /** 左侧菜单常驻展开（非悬浮）时 ytd-app 带这个属性（home-grid 2.2） */
  guidePersistent: 'ytd-app[guide-persistent-and-visible]',
} as const
