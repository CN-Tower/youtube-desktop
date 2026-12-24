import type { GamepadKey } from '../../shared/gamepad'
import type { PlayerPageState } from '../../shared/ipc'
import { isEditable } from '../shared/dom'
import { t } from '../shared/i18n'
import { jsb, logToMain } from '../shared/jsb'
import { SEL } from '../shared/selectors'
import type { GamepadProfile, Target } from '.'

/** 发给播放器的键：发之前把 DOM 焦点给播放器（gamepad 9.4） */
const PLAYER_KEYS = new Set<GamepadKey>([
  'play-pause',
  'seek-back-10',
  'seek-forward-10',
  'seek-back-5',
  'seek-forward-5',
  'volume-up',
  'volume-down',
  'fullscreen',
  'mute',
  'captions',
  'speed-up',
  'speed-down',
])

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/**
 * 播放页（specs/2026-12-17-gamepad.md 9.4、9.7、第 11 节）。state 是 shell 的播放页状态（小窗），
 * video / player 取 YouTube 播放页当前的 <video> 和播放器（Shorts 页取 #shorts-player）
 */
export function playerProfile(opts: { state(): PlayerPageState; player(): Element | null; video(): HTMLVideoElement | null }): GamepadProfile {
  const onShorts = () => location.pathname.startsWith('/shorts/')
  const fill = () => !!document.fullscreenElement || opts.state().mini
  let warnedK = false

  return {
    page: 'player',
    scene(target) {
      if (fill()) return 'fill'
      if (!onShorts()) return 'page'
      return target && target.matches(SEL.shortsPlayer) ? 'shorts' : 'shorts-page'
    },
    visibleTop() {
      const r = document.getElementById('ytdc-player-header')?.getBoundingClientRect()
      return r && r.height > 0 ? Math.max(0, r.bottom) : 0
    },
    initial(targets: readonly Target[]) {
      const p = opts.player()
      return (p && targets.find((x) => x.el === p)) || null
    },
    beforeKey(key) {
      if (key === 'arrow-up' || key === 'arrow-down') {
        const a = document.activeElement
        if (a instanceof HTMLElement && a !== document.body) a.blur()
        return
      }
      if (!PLAYER_KEYS.has(key)) return
      // ↑ / ↓ 要焦点在播放器上才调音量（gamepad 3.1 第 6 项），← / → 也不会被焦点所在的滑块等控件吃掉
      const p = opts.player()
      if (p instanceof HTMLElement && !p.contains(document.activeElement)) p.focus({ preventScroll: true })
    },
    afterKey(key) {
      // YouTube 改了快捷键时只留痕，不补救（gamepad 18，同 theater 4.3）
      if (key !== 'play-pause' || warnedK) return
      const v = opts.video()
      if (!v) return
      const before = v.paused
      setTimeout(() => {
        if (warnedK || opts.video() !== v || v.paused !== before) return
        warnedK = true
        logToMain('warn', '[gamepad] k 键没有切换播放状态')
      }, 500)
    },
    back(ctl) {
      // YouTube 弹层已经由 index 处理；全屏 → 小窗 → 输入框 → 回到主界面（gamepad 9.7）。
      // 其它情况不发 Esc：Esc 会让 YouTube 退出剧场模式（theater 2.4）
      if (document.fullscreenElement) return ctl.sendKey('escape')
      if (opts.state().mini) return jsb.send('player:exit-mini')
      const a = document.activeElement
      if (a instanceof HTMLElement && isEditable(a)) return a.blur()
      jsb.send('player:go-main')
    },
    async beforeMenu() {
      // 菜单画在文档上，全屏时显示不出来，小窗里也放不下：先退出全屏或小窗（gamepad 9.4）
      if (document.fullscreenElement) {
        await document.exitFullscreen().catch(() => {})
        await wait(300)
      }
      if (opts.state().mini) {
        jsb.send('player:exit-mini')
        for (let i = 0; i < 30 && opts.state().mini; i++) await wait(50)
        await wait(300)
      }
    },
    menuRows(ctl) {
      const key = (k: GamepadKey, keep = false) => ({ run: () => ctl.sendKey(k), keep })
      return [
        { items: [{ label: t('backToMain'), run: () => jsb.send('player:go-main') }] },
        { items: [{ label: t('gamepadMenuMini'), run: () => jsb.send('player:toggle-mini') }] },
        { items: onShorts() ? [] : [{ label: t('gamepadMenuTheater'), ...key('theater') }] },
        { items: [{ label: t('gamepadMenuCaptions'), ...key('captions') }] },
        { items: [{ label: t('gamepadMenuMute'), ...key('mute') }] },
        { label: t('gamepadMenuVolume'), items: [{ label: '−', ...key('volume-down', true) }, { label: '+', ...key('volume-up', true) }] },
        { label: t('gamepadMenuSpeed'), items: [{ label: '−', ...key('speed-down', true) }, { label: '+', ...key('speed-up', true) }] },
        {
          items: [
            { label: t('gamepadMenuPrevious'), ...key('previous') },
            { label: t('gamepadMenuNext'), ...key('next') },
          ],
        },
        { items: [{ label: t('gamepadMenuMaximize'), run: () => jsb.send('window:toggle-maximize') }] },
        { items: [{ label: t('gamepadMenuSettings'), run: () => jsb.send('player:open-settings') }] },
        { items: [{ label: t('closeCurrentPage'), run: () => jsb.send('player:close') }] },
      ]
    },
  }
}
