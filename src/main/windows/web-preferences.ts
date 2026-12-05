import { join } from 'node:path'
import type { WebPreferences } from 'electron'
import { ARG_PLATFORM, ARG_THEME, ARG_TL_WIDTH, type Role } from '../../shared/ipc'
import { UI_PLATFORM } from '../env'
import { PARTITION, PARTITION_PLAYER } from '../session'
import { effectivePlayerTheme, resolveMainTheme } from '../theme'
import { TRAFFIC_LIGHT_WIDTH } from './traffic-light'

/** YouTube 是远程页面：隔离、沙箱、无 Node（docs 6.1） */
export function webPreferences(role: Role): WebPreferences {
  return {
    // 播放页独立分区，打开前同步主分区 Cookie（8.10）；内置浏览器与主界面同一分区，共享登录态（17.8）
    partition: role === 'player' ? PARTITION_PLAYER : PARTITION,
    contextIsolation: true,
    sandbox: true,
    nodeIntegration: false,
    webSecurity: true,
    spellcheck: false,
    preload: join(import.meta.dirname, `../preload/${role}.cjs`),
    additionalArguments: [
      `${ARG_PLATFORM}${UI_PLATFORM}`,
      `${ARG_TL_WIDTH}${TRAFFIC_LIGHT_WIDTH}`,
      // 内置浏览器 header 使用播放窗口主题设置（docs 17.8），其它页面使用主界面主题
      `${ARG_THEME}${role === 'browser' ? effectivePlayerTheme() : resolveMainTheme()}`,
    ],
    // 播放页被遮住、隐藏（多窗口回到主界面）时也要保持渲染，小窗、悬浮窗切换才不会白屏
    backgroundThrottling: role === 'main',
  }
}
