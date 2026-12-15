/**
 * 暂停播放的原因：单窗口模式被内置浏览器页盖住（docs 9.3）、老板键隐藏了窗口（boss-key 3.3）。
 * 两个原因可能同时存在（盖住期间按老板键），全部解除后才继续。
 */
export type HoldReason = 'covered' | 'hidden'

/**
 * 有任意一个原因时暂停正在播放的视频；原因全部解除后只继续由这里暂停的，用户自己暂停的保持暂停。
 * 有原因期间开始的播放（页面加载完自动播放、自动连播）也暂停，解除后继续。
 * currentVideo 返回当前页面的主视频，其它 <video>（推荐列表的悬停预览等）不处理。
 */
export function createPlaybackHold(currentVideo: () => HTMLVideoElement | null) {
  const reasons = new Set<HoldReason>()
  let pausedByHold = false

  document.addEventListener(
    'playing',
    (e) => {
      const v = e.target
      if (!reasons.size || !(v instanceof HTMLVideoElement) || v !== currentVideo()) return
      pausedByHold = true
      v.pause()
    },
    true,
  )

  /** 设置一个原因；同一个值重复设置不会重复暂停或继续 */
  function set(reason: HoldReason, on: boolean) {
    const wasHeld = reasons.size > 0
    if (on) reasons.add(reason)
    else reasons.delete(reason)
    const held = reasons.size > 0
    if (held === wasHeld) return
    const v = currentVideo()
    if (held) {
      if (v && !v.paused && !v.ended) {
        pausedByHold = true
        v.pause()
      }
    } else if (pausedByHold) {
      pausedByHold = false
      if (v && v.paused && !v.ended) void v.play().catch(() => {})
    }
  }

  return { set }
}
