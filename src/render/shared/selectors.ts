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
} as const
