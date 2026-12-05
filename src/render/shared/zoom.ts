import { whenRoot } from './dom'
import { jsb } from './jsb'

/**
 * 维护 `<html>` 上的 `--ytdc-zoom`（缩放系数）：macOS 交通灯按 DIP 定位、页面 header 按 CSS 缩放，
 * 缩小时 header 里的预留空间要按 DIP 下限保留（docs 17.7）。首页用启动参数，之后跟随主进程推送。
 */
export function initZoom() {
  const apply = (percent: number) => {
    const value = Number.isFinite(percent) && percent > 0 ? percent / 100 : 1
    whenRoot(() => document.documentElement.style.setProperty('--ytdc-zoom', String(value)))
  }
  apply(jsb.platform.zoom)
  jsb.on('zoom:changed', apply)
}
