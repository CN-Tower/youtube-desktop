import { onReady } from '../shared/dom'
import { jsb, logToMain } from '../shared/jsb'
import { SEL } from '../shared/selectors'

/**
 * L3 播放兜底（ad-block 5.3）：主世界裁剪（L1）漏掉、播放器还是进入了广告状态时，把广告直接拖到结尾。
 * 每次命中都写 [adblock] 告警，作为 L1 失效（通常是 YouTube 改了取数路径）的信号，同一页面只写一次。
 *
 * - 不点"跳过"按钮：YouTube 会检查 click 事件的 isTrusted，页面里模拟的点击是 false（ad-block 2.2）；
 * - 不改 video.muted：广告时长一确定就拖到结尾，来不及出声；改静音会被 YouTube 记成用户的音量设置。
 */
export function initAdFallback() {
  if (!jsb.platform.adBlock.enabled) return
  let observed: Element | null = null

  const check = () => {
    if (!observed?.matches(SEL.playerAdShowing)) return
    logToMain('warn', `[adblock] fallback ad-showing hit on ${location.pathname}`)
    const v = observed.querySelector('video')
    // 广告视频的时长要等元数据加载完才有，没有时等 durationchange 再来
    if (v && Number.isFinite(v.duration) && v.duration > 0 && v.currentTime < v.duration) v.currentTime = v.duration
  }

  const observer = new MutationObserver(check)
  // 播放器由 YouTube 脚本在 DOMContentLoaded 之后创建，页内切换视频时可能重建：每次都确认监听的是当前节点
  const bind = () => {
    const player = document.querySelector(SEL.player)
    if (player !== observed) {
      observer.disconnect()
      observed = player
      if (player) observer.observe(player, { attributes: true, attributeFilter: ['class'] })
    }
    check()
  }

  // 媒体事件不冒泡，捕获阶段能收到；广告视频加载出时长、开始播放时再检查一次
  for (const type of ['durationchange', 'playing']) {
    document.addEventListener(type, (e) => e.target instanceof HTMLVideoElement && bind(), true)
  }
  document.addEventListener('yt-navigate-finish', bind)
  onReady(bind)
}
