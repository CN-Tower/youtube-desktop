import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import electronUpdater from 'electron-updater'
import { translate } from '../shared/i18n'
import type { UpdateStatus } from '../shared/ipc'
import { log } from './log'
import { settings } from './settings'

const { autoUpdater } = electronUpdater

const FIRST_CHECK_DELAY = 10_000
const CHECK_INTERVAL = 6 * 60 * 60 * 1000

let status: UpdateStatus = { state: 'idle' }
let notify: (s: UpdateStatus) => void = () => {}

function set(next: UpdateStatus) {
  status = next
  notify(status)
}

/** electron-builder 打包时只有配置了 publish 才会生成 app-update.yml；没有就不检查更新 */
function updaterConfigured() {
  return app.isPackaged && existsSync(join(process.resourcesPath, 'app-update.yml'))
}

/** electron-updater，全量更新；启动 10s 后检查一次，之后每 6 小时一次；不强制更新（docs 13.4） */
export function startUpdater(onStatus: (s: UpdateStatus) => void) {
  notify = onStatus
  if (!updaterConfigured()) {
    status = {
      state: 'disabled',
      message: translate(settings().get().language, app.isPackaged ? 'updateNoSource' : 'updateDisabledDev'),
    }
    return
  }
  autoUpdater.logger = log
  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.on('checking-for-update', () => set({ state: 'checking' }))
  autoUpdater.on('update-available', (i) => set({ state: 'downloading', version: i.version }))
  autoUpdater.on('update-not-available', () => set({ state: 'not-available' }))
  autoUpdater.on('update-downloaded', (i) => set({ state: 'downloaded', version: i.version }))
  autoUpdater.on('error', (e) => set({ state: 'error', message: e?.message ?? String(e) }))
  setTimeout(() => void checkForUpdates(), FIRST_CHECK_DELAY)
  setInterval(() => void checkForUpdates(), CHECK_INTERVAL)
}

export async function checkForUpdates(): Promise<UpdateStatus> {
  if (status.state === 'disabled') return status
  try {
    await autoUpdater.checkForUpdates()
  } catch (e) {
    set({ state: 'error', message: (e as Error).message })
  }
  return status
}

export function installUpdate() {
  if (status.state === 'downloaded') autoUpdater.quitAndInstall()
}

export function updateStatus() {
  return status
}
