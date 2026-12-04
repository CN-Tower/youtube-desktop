import { join } from 'node:path'
import type { WebPreferences } from 'electron'
import { ARG_PLATFORM, ARG_PLAYER_THEME, ARG_THEME, ARG_TL_WIDTH, type Role } from '../../shared/ipc'
import { UI_PLATFORM } from '../env'
import { PARTITION } from '../session'
import { currentTheme, effectivePlayerTheme } from '../theme'
import { TRAFFIC_LIGHT_WIDTH } from './traffic-light'

/** YouTube 是远程页面：隔离、沙箱、无 Node（docs 6.1） */
export function webPreferences(role: Role): WebPreferences {
  return {
    partition: PARTITION, // 主窗口、播放页共用，登录态一致
    contextIsolation: true,
    sandbox: true,
    nodeIntegration: false,
    webSecurity: true,
    spellcheck: false,
    preload: join(import.meta.dirname, `../preload/${role}.cjs`),
    additionalArguments: [
      `${ARG_PLATFORM}${UI_PLATFORM}`,
      `${ARG_TL_WIDTH}${TRAFFIC_LIGHT_WIDTH}`,
      `${ARG_THEME}${currentTheme()}`,
      ...(role === 'player' ? [`${ARG_PLAYER_THEME}${effectivePlayerTheme()}`] : []),
    ],
    // 播放页被遮住、隐藏（多窗口回到主界面）时也要保持渲染，小窗、悬浮窗切换才不会白屏
    backgroundThrottling: role === 'main',
  }
}
