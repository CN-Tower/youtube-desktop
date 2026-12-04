<script setup lang="ts">
import { computed, inject, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { AppInfo, UpdateStatus } from '../../shared/ipc'
import { isValidProxyUrl, type PlayerTheme, type ProxyMode, type Settings, type WindowMode } from '../../shared/settings'
import { jsb } from '../shared/jsb'
import { MODAL_API, type SettingsTab } from './api'

const api = inject(MODAL_API)!
const isMac = api.platform === 'darwin'

type Tab = SettingsTab
const tabs: { id: Tab; label: string }[] = [
  { id: 'window', label: '窗口' },
  { id: 'network', label: '网络' },
  { id: 'about', label: '关于' },
]
const tab = ref<Tab>(api.requestedTab.value ?? 'window')
watch(api.requestedTab, (t) => {
  if (!t) return
  tab.value = t
  api.requestedTab.value = null
})
api.requestedTab.value = null

const settings = ref<Settings | null>(null)
const info = ref<AppInfo | null>(null)
const switching = ref(false)
const pendingMode = ref<WindowMode | null>(null)
const modeError = ref('')

const proxyMode = ref<ProxyMode>('system')
const proxyUrl = ref('')
const proxyError = ref('')
const proxySaved = ref(false)

const update = ref<UpdateStatus>({ state: 'idle' })

const offs: (() => void)[] = []

function applySettings(s: Settings) {
  settings.value = s
  proxyMode.value = s.proxy.mode
  proxyUrl.value = s.proxy.url
}

onMounted(async () => {
  offs.push(jsb.on('settings:changed', applySettings))
  offs.push(jsb.on('window-mode:switching', (v) => (switching.value = v)))
  offs.push(jsb.on('update:status', (s) => (update.value = s)))
  offs.push(jsb.on('settings:open', () => refresh()))
  await refresh()
})
onBeforeUnmount(() => offs.forEach((off) => off()))

async function refresh() {
  const [s, i] = await Promise.all([jsb.invoke('settings:get'), jsb.invoke('app:info')])
  applySettings(s)
  info.value = i
}

// ---- 窗口模式 ----
async function chooseMode(mode: WindowMode) {
  if (!settings.value || switching.value || mode === settings.value.windowMode) return
  modeError.value = ''
  info.value = await jsb.invoke('app:info')
  if (info.value.playerOpened) {
    pendingMode.value = mode // 播放页打开时先确认"切换后将重新打开当前视频"
    return
  }
  await doSwitch(mode)
}

async function doSwitch(mode: WindowMode) {
  pendingMode.value = null
  switching.value = true
  try {
    const r = await jsb.invoke('window-mode:set', mode)
    if (!r.ok) modeError.value = r.reason === 'busy' ? '正在切换，请稍候' : '切换失败，请重试'
  } finally {
    switching.value = false
    await refresh()
  }
}

const shownMode = computed(() => pendingMode.value ?? settings.value?.windowMode ?? 'multi')

// ---- 播放页主题 ----
async function setPlayerTheme(mode: PlayerTheme) {
  if (!settings.value || settings.value.playerTheme === mode) return
  const r = await jsb.invoke('settings:set', { playerTheme: mode })
  if (r.ok) applySettings(r.settings)
}

// ---- 关闭主窗口时（仅 Windows）----
async function setCloseMain(v: string) {
  if (v !== 'quit' && v !== 'tray') return
  const r = await jsb.invoke('settings:set', { closeMainWindow: v })
  if (r.ok) applySettings(r.settings)
}

// ---- 代理 ----
async function setProxyMode(mode: ProxyMode) {
  proxyMode.value = mode
  proxyError.value = ''
  proxySaved.value = false
  if (mode === 'custom') {
    if (!isValidProxyUrl(proxyUrl.value)) return // 填好地址后再保存
  }
  await saveProxy()
}

async function saveProxy() {
  proxyError.value = ''
  proxySaved.value = false
  if (proxyMode.value === 'custom' && !isValidProxyUrl(proxyUrl.value)) {
    proxyError.value = '地址格式不正确，示例：http://127.0.0.1:7890 或 socks5://127.0.0.1:7890'
    return
  }
  const r = await jsb.invoke('settings:set', { proxy: { mode: proxyMode.value, url: proxyUrl.value.trim() } })
  if (r.ok) {
    applySettings(r.settings)
    proxySaved.value = true
  } else proxyError.value = r.error
}

// ---- 关于 ----
async function checkUpdate() {
  update.value = { state: 'checking' }
  update.value = await jsb.invoke('app:check-update')
}

const updateText = computed(() => {
  const u = update.value
  switch (u.state) {
    case 'idle':
      return ''
    case 'disabled':
      return u.message ?? '不检查更新'
    case 'checking':
      return '正在检查…'
    case 'available':
    case 'downloading':
      return `发现新版本 ${u.version ?? ''}，正在下载…`
    case 'downloaded':
      return `新版本 ${u.version ?? ''} 已下载，重启后生效`
    case 'not-available':
      return '已是最新版本'
    case 'error':
      return `检查失败：${u.message ?? '未知错误'}`
    default:
      return ''
  }
})

function openLink(url: string) {
  void jsb.invoke('app:open-external', { url })
}
</script>

<template>
  <div class="mask" @mousedown.self="api.close()">
    <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="ytdc-st-title">
      <header class="head">
        <h2 id="ytdc-st-title">客户端设置</h2>
        <button class="icon-btn" type="button" title="关闭" aria-label="关闭" @click="api.close()">
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
            <path
              fill="currentColor"
              d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"
            />
          </svg>
        </button>
      </header>

      <div class="body">
        <nav class="tabs" role="tablist" aria-orientation="vertical">
          <button
            v-for="t in tabs"
            :key="t.id"
            type="button"
            role="tab"
            class="tab"
            :class="{ active: tab === t.id }"
            :aria-selected="tab === t.id"
            :data-autofocus="t.id === 'window' ? '' : undefined"
            @click="tab = t.id"
          >
            {{ t.label }}
          </button>
        </nav>

        <section v-if="tab === 'window'" class="panel" role="tabpanel">
          <h3>窗口模式</h3>
          <div class="radio-group" role="radiogroup" aria-label="窗口模式">
            <label class="radio" :class="{ disabled: switching }">
              <input
                type="radio"
                name="ytdc-mode"
                value="multi"
                :checked="shownMode === 'multi'"
                :disabled="switching"
                @change="chooseMode('multi')"
              />
              <span class="radio-label">多窗口模式</span>
              <span class="hint">播放页使用独立窗口</span>
            </label>
            <label class="radio" :class="{ disabled: switching }">
              <input
                type="radio"
                name="ytdc-mode"
                value="single"
                :checked="shownMode === 'single'"
                :disabled="switching"
                @change="chooseMode('single')"
              />
              <span class="radio-label">单窗口模式</span>
              <span class="hint">播放页在主窗口内打开</span>
            </label>
          </div>
          <p class="note">切换后立即生效，正在播放的视频会重新打开。</p>
          <div v-if="pendingMode" class="confirm" role="alertdialog" aria-label="确认切换">
            <span>切换后将重新打开当前视频，从当前进度继续播放。</span>
            <span class="confirm-actions">
              <button type="button" class="btn" @click="pendingMode = null">取消</button>
              <button type="button" class="btn primary" @click="doSwitch(pendingMode!)">切换</button>
            </span>
          </div>
          <p v-if="switching" class="status">切换中…</p>
          <p v-if="modeError" class="error">{{ modeError }}</p>

          <h3 class="spaced">播放页主题</h3>
          <div class="radio-group" role="radiogroup" aria-label="播放页主题">
            <label class="radio">
              <input
                type="radio"
                name="ytdc-player-theme"
                value="follow"
                :checked="(settings?.playerTheme ?? 'follow') === 'follow'"
                @change="setPlayerTheme('follow')"
              />
              <span class="radio-label">跟随主窗口</span>
              <span class="hint">与主窗口主题一致</span>
            </label>
            <label class="radio">
              <input
                type="radio"
                name="ytdc-player-theme"
                value="light"
                :checked="settings?.playerTheme === 'light'"
                @change="setPlayerTheme('light')"
              />
              <span class="radio-label">浅色</span>
              <span class="hint">播放页始终使用浅色</span>
            </label>
            <label class="radio">
              <input
                type="radio"
                name="ytdc-player-theme"
                value="dark"
                :checked="settings?.playerTheme === 'dark'"
                @change="setPlayerTheme('dark')"
              />
              <span class="radio-label">深色</span>
              <span class="hint">播放页始终使用深色</span>
            </label>
          </div>

          <template v-if="!isMac">
            <h3 class="spaced">关闭主窗口时</h3>
            <select
              class="select"
              :value="settings?.closeMainWindow ?? 'quit'"
              aria-label="关闭主窗口时"
              @change="setCloseMain(($event.target as HTMLSelectElement).value)"
            >
              <option value="quit">退出应用</option>
              <option value="tray">最小化到托盘</option>
            </select>
          </template>
        </section>

        <section v-else-if="tab === 'network'" class="panel" role="tabpanel">
          <h3>代理</h3>
          <div class="radio-group" role="radiogroup" aria-label="代理">
            <label class="radio">
              <input type="radio" name="ytdc-proxy" :checked="proxyMode === 'system'" @change="setProxyMode('system')" />
              <span class="radio-label">跟随系统</span>
              <span class="hint">使用系统代理设置</span>
            </label>
            <label class="radio">
              <input type="radio" name="ytdc-proxy" :checked="proxyMode === 'direct'" @change="setProxyMode('direct')" />
              <span class="radio-label">不使用代理</span>
              <span class="hint">直连网络</span>
            </label>
            <label class="radio">
              <input type="radio" name="ytdc-proxy" :checked="proxyMode === 'custom'" @change="setProxyMode('custom')" />
              <span class="radio-label">自定义</span>
              <span class="hint">手动填写代理地址</span>
            </label>
          </div>
          <div v-if="proxyMode === 'custom'" class="proxy-row">
            <input
              v-model="proxyUrl"
              class="input"
              type="text"
              spellcheck="false"
              placeholder="http://127.0.0.1:7890"
              aria-label="自定义代理地址"
              @input="proxyError = ''"
            />
            <button type="button" class="btn primary" @click="saveProxy()">应用</button>
          </div>
          <p class="note">修改后立即生效，已打开的页面会重新加载。支持 http://、https://、socks5:// 地址。</p>
          <p v-if="proxyError" class="error">{{ proxyError }}</p>
          <p v-else-if="proxySaved" class="status">已应用</p>
        </section>

        <section v-else class="panel" role="tabpanel">
          <h3>{{ info?.name ?? 'Tube Desktop' }}</h3>
          <dl class="kv">
            <dt>版本</dt>
            <dd>{{ info?.version }}</dd>
            <dt>Electron</dt>
            <dd>{{ info?.electron }}</dd>
            <dt>Chromium</dt>
            <dd>{{ info?.chrome }}</dd>
          </dl>
          <div class="update-row">
            <button type="button" class="btn" :disabled="update.state === 'checking'" @click="checkUpdate()">检查更新</button>
            <button v-if="update.state === 'downloaded'" type="button" class="btn primary" @click="jsb.invoke('app:install-update')">
              重启并更新
            </button>
            <span class="status">{{ updateText }}</span>
          </div>
          <h3 class="spaced">开源许可</h3>
          <p class="note">
            本应用使用了 Electron（MIT）、Vue（MIT）、electron-store（MIT）、electron-log（MIT）、electron-updater（MIT）、
            Material Icons（Apache License 2.0）。
            <a href="#" @click.prevent="openLink('https://github.com/electron/electron/blob/main/LICENSE')">Electron 许可</a>
          </p>
          <p class="note">本应用是 YouTube 网页的第三方桌面外壳，与 YouTube、Google 没有关联。</p>
        </section>
      </div>
    </div>
  </div>
</template>
