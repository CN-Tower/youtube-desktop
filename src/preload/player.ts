import { startPlayerPage } from '../render/player'
import { installJsb } from '../render/shared/jsb'
import { createJsb } from './jsb'

/**
 * 播放页 preload：创建 IPC jsb 对象，页面改动全部在 src/render/player（docs 8）。
 * 顶层同步执行：主世界 hook 要在 YouTube 脚本执行前安装。
 */
installJsb(createJsb('player'))
startPlayerPage()
