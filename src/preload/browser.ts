import { startBrowserPage } from '../render/browser'
import { installJsb } from '../render/shared/jsb'
import { createJsb } from './jsb'

/**
 * 内置浏览器壳页面 preload（docs 17.8）：创建 IPC jsb 对象，header 在 src/render/browser。
 * 网页内容视图不加载这个 preload。
 */
installJsb(createJsb('browser'))
startBrowserPage()
