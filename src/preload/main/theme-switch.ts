import { logToMain } from '../shared/ipc'
import { currentTheme } from '../shared/theme'

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** 轮询等待一个可见的元素 */
async function waitVisible(select: () => Element | null, timeout = 2500): Promise<HTMLElement | null> {
  const until = Date.now() + timeout
  while (Date.now() < until) {
    const el = select()
    if (el && (el as HTMLElement).offsetParent !== null) return el as HTMLElement
    await sleep(100)
  }
  return null
}

const themeToggle = () => document.querySelector('ytd-toggle-theme-compact-link-renderer')

/** 菜单入口：未登录是设置齿轮，已登录是头像；都在 #end 里，从右往左试 */
function endMenuButtons(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('#end ytd-topbar-menu-button-renderer button, #end ytd-button-renderer button')]
    .filter((b) => b.offsetParent !== null)
    .reverse()
}

function pressEscape() {
  for (const type of ['keydown', 'keyup'] as const) {
    document.dispatchEvent(new KeyboardEvent(type, { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }))
  }
}

/** 打开设置 / 账号菜单，返回"外观"项 */
async function openAppearanceMenu(): Promise<HTMLElement | null> {
  const existing = themeToggle()
  if (existing && (existing as HTMLElement).offsetParent !== null) return existing as HTMLElement
  for (const btn of endMenuButtons()) {
    btn.click()
    // 账号菜单需要加载用户信息，比设置菜单慢
    const toggle = await waitVisible(themeToggle, 2000)
    if (toggle) return toggle
    pressEscape()
    await sleep(200)
  }
  return null
}

/**
 * 主题按钮（docs 7.5）：通过 YouTube 自己的"外观"菜单切换深色 / 浅色。
 *
 * 不能只改 html[dark]：YouTube 的内部状态、PREF cookie 和其它组件（搜索框、账号菜单里的"外观"显示）
 * 都按它自己的设置渲染，只改属性会出现菜单还显示浅色、搜索框颜色错乱。走一遍菜单，YouTube 会自己
 * 更新 cookie（PREF 的 f6 字段）、html[dark] 和所有组件，重启后也保持。
 */
export async function toggleYouTubeTheme(): Promise<void> {
  const target = currentTheme() === 'dark' ? '浅色主题' : '深色主题'
  // 用户自己已经打开着菜单时直接操作；需要我们打开菜单时，整个过程把菜单隐藏起来，
  // 不然会看到设置 / 账号菜单闪一下（main.css 的 ytdc-theme-switching 只改渲染，不影响脚本点击）
  const existing = themeToggle()
  const userMenuOpen = !!existing && (existing as HTMLElement).offsetParent !== null
  if (!userMenuOpen) document.documentElement.classList.add('ytdc-theme-switching')
  try {
    const entry = await openAppearanceMenu()
    if (!entry) {
      logToMain('warn', '[theme] YouTube 外观菜单没有出现，主题未切换')
      return
    }
    entry.click()
    const option = await waitVisible(
      () =>
        [...document.querySelectorAll<HTMLElement>('ytd-compact-link-renderer')].find(
          (el) => el.offsetParent !== null && el.textContent?.trim() === target,
        ) ?? null,
      2000,
    )
    if (!option) {
      logToMain('warn', `[theme] 外观菜单里没有找到"${target}"`)
      return
    }
    option.click()
    // 等 YouTube 写入设置、更新 html[dark]，再收起菜单
    const until = Date.now() + 2000
    while (Date.now() < until && currentTheme() !== (target === '深色主题' ? 'dark' : 'light')) await sleep(50)
  } finally {
    pressEscape()
    if (!userMenuOpen) {
      // 等菜单关闭的过渡结束再恢复显示，否则关闭动画会闪出来
      await sleep(400)
      document.documentElement.classList.remove('ytdc-theme-switching')
    }
  }
}
