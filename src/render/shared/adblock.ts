import { AD_INITIAL_VARS, AD_PRUNE_RULES } from '../../shared/adblock'
import { adblockMainWorld } from './adblock-main-world'
import adblockCss from './css/adblock.css?inline'
import { jsb } from './jsb'

/**
 * 广告屏蔽的页面部分（ad-block 4.1）：L1 主世界响应裁剪 + L2 样式隐藏。主界面和播放页共用。
 * 必须在 preload 顶层调用：hook 要抢在 YouTube 的内联脚本（ytInitialPlayerResponse、bc-def）之前安装，
 * 样式在首帧前生效，广告位不会先出现再消失。开关关闭时什么都不装，页面保持原样。
 */
export function installAdblock() {
  const config = jsb.platform.adBlock
  if (!config.enabled) return
  jsb.executeInMainWorld({ func: adblockMainWorld, args: [AD_PRUNE_RULES, AD_INITIAL_VARS, config.debug] })
  jsb.insertCSS(adblockCss)
}
