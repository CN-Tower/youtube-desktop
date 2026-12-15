import { AD_NETWORK_URL_PATTERNS, isBlockedAdRequest } from '../shared/adblock'
import { roleOf } from './ipc-router'
import { log } from './log'
import { playerSession, youtubeSession } from './session'

/**
 * L4 网络拦截（ad-block 5.4）：拦掉 YouTube 页面发出的广告上报请求。
 *
 * 两个 YouTube 分区的 webRequest.onBeforeRequest 归这个模块所有：Electron 每个 webRequest 事件只保留
 * 最后注册的监听，别的模块再注册会把这里覆盖掉。以后有新需求时改成一个分发器统一注册。
 *
 * 内置浏览器的内容视图也用 persist:youtube，但它不登记角色：只拦 main、player 角色发出的请求，
 * 站外网页不受影响（ad-block 1.3）。Service Worker 发出的请求没有 webContents，同样放行。
 */
export function applyAdblockNetwork(enabled: boolean) {
  for (const ses of [youtubeSession(), playerSession()]) {
    if (!enabled) {
      ses.webRequest.onBeforeRequest(null)
      continue
    }
    ses.webRequest.onBeforeRequest({ urls: [...AD_NETWORK_URL_PATTERNS] }, (details, cb) => {
      const role = details.webContents ? roleOf(details.webContents) : undefined
      cb({ cancel: (role === 'main' || role === 'player') && isBlockedAdRequest(details.url) })
    })
  }
  log.info(`[adblock] network ${enabled ? 'on' : 'off'}`)
}
