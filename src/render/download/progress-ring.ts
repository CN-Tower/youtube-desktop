/**
 * header 按钮上的进度环（download 9.1、9.2）：有任务进行中时在按钮外圈画总进度，主界面再显示进行中的数量。
 * 按钮在 light DOM 里，用 DOM API 创建（YouTube 的 CSP 要求 Trusted Types，不用 innerHTML）。
 */
const SVG_NS = 'http://www.w3.org/2000/svg'
const R = 15
const C = 2 * Math.PI * R

export function attachProgressRing(button: HTMLElement) {
  const svg = document.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('class', 'ytdc-dl-ring')
  svg.setAttribute('viewBox', '0 0 36 36')
  svg.setAttribute('aria-hidden', 'true')
  const track = document.createElementNS(SVG_NS, 'circle')
  const bar = document.createElementNS(SVG_NS, 'circle')
  for (const c of [track, bar]) {
    c.setAttribute('cx', '18')
    c.setAttribute('cy', '18')
    c.setAttribute('r', String(R))
    c.setAttribute('fill', 'none')
    c.setAttribute('stroke-width', '2.5')
  }
  track.setAttribute('class', 'ytdc-dl-ring-track')
  bar.setAttribute('class', 'ytdc-dl-ring-bar')
  bar.setAttribute('stroke-dasharray', String(C))
  bar.setAttribute('transform', 'rotate(-90 18 18)')
  svg.append(track, bar)
  const badge = document.createElement('span')
  badge.className = 'ytdc-dl-badge'
  button.classList.add('ytdc-dl-btn')
  button.append(svg, badge)

  return {
    /** progress 为空时不显示进度环；undefined 以外的 NaN 等按 0 处理；count 为 0 时不显示数量 */
    set(progress: number | null, count = 0, indeterminate = false) {
      const on = progress !== null
      button.classList.toggle('ytdc-dl-busy', on)
      button.classList.toggle('ytdc-dl-indeterminate', on && indeterminate)
      const p = on && Number.isFinite(progress) ? Math.max(0, Math.min(1, progress!)) : 0
      bar.setAttribute('stroke-dashoffset', String(C * (1 - (indeterminate ? 0.25 : p))))
      badge.textContent = count > 1 ? String(count) : ''
      badge.hidden = count <= 1
    },
  }
}
