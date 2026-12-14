import type { PlayerPageState } from '../../shared/ipc'
import { htmlClass, whenRoot } from '../shared/dom'
import { SEL } from '../shared/selectors'

/** 客户端 header 高度（与 player.css 一致）：播放器的下边缘滚到 header 下面，就是整块滚出了可视区 */
const HEADER_HEIGHT = 48

/**
 * 播放页右下角小播放器（theater 4.2）：默认模式和剧场模式下，向下滚到播放器整块滚出可视区后，
 * 把 #movie_player 本身 fixed 到右下角继续播放，滚回来恢复。剧场模式下播放器正好一屏高；
 * 默认模式下播放器最高是窗口减 108px，不到一屏就滚出去了，这时就显示，中间不会出现没有画面的一段。
 * 样式在 player.css，这里只切类名。preload 顶层调用，节点都按需查询。
 */
export function initCornerPlayer() {
  let mini = false
  let float = false
  let corner: HTMLElement | null = null
  let observed: Element | null = null

  // theater / fullscreen / hidden 属性由 YouTube 切换（T、X、Esc、剧场按钮、站内跳转），属性变化时重新判断
  const attrMo = new MutationObserver(() => update())
  const observeFlexy = (flexy: Element | null) => {
    if (flexy === observed) return
    attrMo.disconnect()
    observed = flexy
    if (flexy) attrMo.observe(flexy, { attributes: true, attributeFilter: ['theater', 'fullscreen', 'hidden'] })
  }

  /** 应该挂到右下角的播放器；不该显示时返回 null */
  const target = (): HTMLElement | null => {
    const flexy = document.querySelector(SEL.watchFlexy)
    observeFlexy(flexy)
    if (mini || float || document.fullscreenElement) return null
    if (!flexy || flexy.hasAttribute('fullscreen') || flexy.hasAttribute('hidden')) return null
    // 量播放器的占位容器，不量播放器本身：播放器 fixed 到右下角后，占位容器仍保持原来的位置和尺寸
    const slot = document.querySelector(SEL.playerContainer)
    if (!slot) return null
    // 站内跳到 Shorts 等页面后 ytd-watch-flexy 被隐藏，容器高度为 0
    const r = slot.getBoundingClientRect()
    if (r.height === 0 || r.bottom > HEADER_HEIGHT) return null
    return document.querySelector<HTMLElement>(SEL.player)
  }

  const update = () => {
    const next = target()
    if (next === corner) return
    corner?.classList.remove('ytdc-corner-player')
    next?.classList.add('ytdc-corner-player')
    corner = next
    htmlClass('ytdc-corner', !!next)
    // 播放器按自身元素尺寸排版控制栏和画面，尺寸变了要派发一次 resize（docs 3 第 11 条）
    window.dispatchEvent(new Event('resize'))
  }

  // 滚动事件很密，合并到下一帧再判断
  let raf = 0
  const onScroll = () => {
    if (raf) return
    raf = requestAnimationFrame(() => {
      raf = 0
      update()
    })
  }

  whenRoot(() => {
    // 捕获阶段：YouTube 有些内容在自己的滚动容器里，滚动事件不冒泡
    window.addEventListener('scroll', onScroll, { passive: true, capture: true })
    window.addEventListener('resize', update)
    document.addEventListener('fullscreenchange', update)
    // 页内切换视频后滚动位置归零，不一定触发 scroll；播放器节点也可能重建
    document.addEventListener('yt-navigate-finish', update)
  })

  return {
    /** 小窗、悬浮窗由 ytdc-fill-player 接管播放器，必须在 applyLayout 之前调用，先撤掉右下角样式 */
    setState(s: PlayerPageState) {
      mini = s.mini
      float = s.float
      update()
    },
  }
}
