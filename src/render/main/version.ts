import { h, whenRoot } from '../shared/dom'
import { t } from '../shared/i18n'
import { jsb } from '../shared/jsb'
import type { ShowTip } from '../shared/zoom-tip'

/** "版本已更新到 vx"的显示时长 */
const APPLIED_DURATION = 4000

/**
 * 主界面左下角的版本号（正在运行的版本，增量更新后是增量版本）。只用来查看，不响应鼠标，
 * 点击交给下面的 YouTube 导航栏；版本详情在设置"关于"里。
 */
export function initVersionLabel() {
  const el = h('div', { id: 'ytdc-version', 'aria-hidden': 'true' })
  jsb
    .invoke('app:info')
    .then((info) => (el.textContent = `v${info.version}`))
    .catch(() => {})
  whenRoot(() => (document.body ?? document.documentElement).append(el))
}

/**
 * 增量更新后第一次启动：提示"版本已更新到 vx"（docs/updater-patch.md"界面提示"）。
 * 主进程只返回一次，所以只在 YouTube 页面上调用，启动页很快会被替换，在那里提示看不到。
 * 主窗口隐藏着启动时（例如关闭到托盘后从命令行唤起），等窗口显示出来再提示。
 */
export function initPatchAppliedTip(showTip: ShowTip) {
  jsb
    .invoke('app:patch-applied')
    .then((version) => {
      if (!version) return
      const show = () => showTip(t('patchApplied', { version }), APPLIED_DURATION)
      if (document.visibilityState === 'visible') return show()
      const onVisible = () => {
        if (document.visibilityState !== 'visible') return
        document.removeEventListener('visibilitychange', onVisible)
        show()
      }
      document.addEventListener('visibilitychange', onVisible)
    })
    .catch(() => {})
}
