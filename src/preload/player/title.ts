/** 去掉前缀的未读数 "(3) " 和后缀 " - YouTube"（docs 8.3） */
export function cleanTitle(raw: string) {
  return raw
    .replace(/^\(\d+\+?\)\s*/, '')
    .replace(/\s+-\s+YouTube$/, '')
    .trim()
}

/** 监听 <title> 变化。YouTube 页内切换视频时标题随之更新。 */
export function watchTitle(fn: (title: string) => void) {
  let last = ''
  let observed: Element | null = null
  const mo = new MutationObserver(() => check())
  function check() {
    const el = document.querySelector('title')
    if (el && el !== observed) {
      mo.disconnect()
      mo.observe(el, { childList: true, characterData: true, subtree: true })
      if (document.head) mo.observe(document.head, { childList: true })
      observed = el
    }
    const t = cleanTitle(document.title)
    if (t !== last) {
      last = t
      fn(t)
    }
  }
  check()
  document.addEventListener('yt-navigate-finish', check)
  setInterval(check, 2000)
}
