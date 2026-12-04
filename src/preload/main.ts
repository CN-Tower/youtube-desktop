import { startMainPage } from '../render/main'
import { installJsb } from '../render/shared/jsb'
import { createJsb } from './jsb'

/**
 * 主窗口 preload：创建 IPC jsb 对象，页面改动全部在 src/render/main（docs 7.2）。
 * 顶层同步执行：主世界 hook 要在 YouTube 脚本执行前安装。
 */
installJsb(createJsb('main'))
startMainPage()
