import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'

export interface LoginBrowser {
  name: string
  path: string
}

/** 按 DevTools 协议的可靠程度排序，优先 Chrome / Edge */
const MAC_APPS: { name: string; bundle: string; exe: string }[] = [
  { name: 'Google Chrome', bundle: 'Google Chrome.app', exe: 'Google Chrome' },
  { name: 'Microsoft Edge', bundle: 'Microsoft Edge.app', exe: 'Microsoft Edge' },
  { name: 'Brave', bundle: 'Brave Browser.app', exe: 'Brave Browser' },
  { name: 'Vivaldi', bundle: 'Vivaldi.app', exe: 'Vivaldi' },
  { name: 'Chromium', bundle: 'Chromium.app', exe: 'Chromium' },
  { name: 'Opera', bundle: 'Opera.app', exe: 'Opera' },
  { name: 'Chrome Beta', bundle: 'Google Chrome Beta.app', exe: 'Google Chrome Beta' },
  { name: 'Chrome Dev', bundle: 'Google Chrome Dev.app', exe: 'Google Chrome Dev' },
  { name: 'Chrome Canary', bundle: 'Google Chrome Canary.app', exe: 'Google Chrome Canary' },
]

const WIN_LAYOUTS: { name: string; relative: string }[] = [
  { name: 'Google Chrome', relative: join('Google', 'Chrome', 'Application', 'chrome.exe') },
  { name: 'Microsoft Edge', relative: join('Microsoft', 'Edge', 'Application', 'msedge.exe') },
  { name: 'Brave', relative: join('BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe') },
  { name: 'Vivaldi', relative: join('Vivaldi', 'Application', 'vivaldi.exe') },
  { name: 'Chromium', relative: join('Chromium', 'Application', 'chrome.exe') },
  { name: 'Opera', relative: join('Opera', 'launcher.exe') },
]

const LINUX_COMMANDS: { name: string; commands: string[] }[] = [
  { name: 'Google Chrome', commands: ['google-chrome', 'google-chrome-stable'] },
  { name: 'Microsoft Edge', commands: ['microsoft-edge', 'microsoft-edge-stable'] },
  { name: 'Brave', commands: ['brave-browser', 'brave'] },
  { name: 'Vivaldi', commands: ['vivaldi', 'vivaldi-stable'] },
  { name: 'Chromium', commands: ['chromium', 'chromium-browser'] },
  { name: 'Opera', commands: ['opera'] },
]

function onPath(command: string): string | null {
  for (const dir of (process.env.PATH ?? '').split(delimiter)) {
    if (!dir) continue
    const p = join(dir, command)
    if (existsSync(p)) return p
  }
  return null
}

/**
 * 本机的 Chromium 内核浏览器（浏览器登录用，docs 17.9）。
 * Google 拒绝在内嵌浏览器里登录，只能在真正的浏览器里登录，再通过 DevTools 协议读取登录 Cookie。
 */
export function findLoginBrowser(): LoginBrowser | null {
  if (process.platform === 'darwin') {
    const roots = ['/Applications', join(homedir(), 'Applications')]
    for (const app of MAC_APPS) {
      for (const root of roots) {
        const path = join(root, app.bundle, 'Contents', 'MacOS', app.exe)
        if (existsSync(path)) return { name: app.name, path }
      }
    }
    return null
  }
  if (process.platform === 'win32') {
    const roots = [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter((v): v is string => !!v)
    for (const layout of WIN_LAYOUTS) {
      for (const root of roots) {
        const path = join(root, layout.relative)
        if (existsSync(path)) return { name: layout.name, path }
      }
    }
    return null
  }
  for (const item of LINUX_COMMANDS) {
    for (const cmd of item.commands) {
      const path = onPath(cmd)
      if (path) return { name: item.name, path }
    }
  }
  return null
}
