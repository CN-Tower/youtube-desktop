<script setup lang="ts">
import { computed, inject, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { AppInfo, UpdateStatus } from '../../shared/ipc'
import { isValidProxyUrl, type MainTheme, type PlayerTheme, type ProxyMode, type Settings, type WindowMode } from '../../shared/settings'
import { jsb } from '../shared/jsb'
import { MODAL_API, type SettingsTab } from './api'

const api = inject(MODAL_API)!

type Tab = SettingsTab
const tabs: { id: Tab; label: string }[] = [
  { id: 'general', label: '通用' },
  { id: 'window', label: '外观' },
  { id: 'network', label: '网络' },
  { id: 'about', label: '关于' },
]
const tab = ref<Tab>(api.requestedTab.value ?? 'general')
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
const subtitle = computed(() => {
  if (switching.value) return '正在切换窗口模式…'
  return shownMode.value === 'single' ? '单窗口模式 · 播放页在主窗口内打开' : '多窗口模式 · 播放页使用独立窗口'
})

// ---- 主界面主题 ----
async function setMainTheme(mode: MainTheme) {
  if (!settings.value || (settings.value.mainTheme ?? 'system') === mode) return
  const r = await jsb.invoke('settings:set', { mainTheme: mode })
  if (r.ok) applySettings(r.settings)
}

// ---- 播放页主题 ----
async function setPlayerTheme(mode: PlayerTheme) {
  if (!settings.value || settings.value.playerTheme === mode) return
  const r = await jsb.invoke('settings:set', { playerTheme: mode })
  if (r.ok) applySettings(r.settings)
}

function onPlayerThemeChange(e: Event) {
  const v = (e.target as HTMLSelectElement).value
  if (v === 'follow' || v === 'light' || v === 'dark') void setPlayerTheme(v)
}

// ---- 关闭主窗口时（仅 Windows）----
async function setCloseMain(v: string) {
  if (v !== 'quit' && v !== 'tray') return
  const r = await jsb.invoke('settings:set', { closeMainWindow: v })
  if (r.ok) applySettings(r.settings)
}

// ---- 开机自启 ----
async function setLaunchAtLogin(v: boolean) {
  if (!settings.value || settings.value.launchAtLogin === v) return
  const r = await jsb.invoke('settings:set', { launchAtLogin: v })
  if (r.ok) applySettings(r.settings)
}

// ---- 图形选项 ----
async function setDisableGpu(v: boolean) {
  if (!settings.value || settings.value.disableGpu === v) return
  const r = await jsb.invoke('settings:set', { disableGpu: v })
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
        <div class="brand">
          <span class="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
              <path
                d="M21.6 7.2a2.8 2.8 0 0 0-2-2C17.9 4.8 12 4.8 12 4.8s-5.9 0-7.6.4a2.8 2.8 0 0 0-2 2A29 29 0 0 0 2 12a29 29 0 0 0 .4 4.8 2.8 2.8 0 0 0 2 2c1.7.4 7.6.4 7.6.4s5.9 0 7.6-.4a2.8 2.8 0 0 0 2-2A29 29 0 0 0 22 12a29 29 0 0 0-.4-4.8ZM9.8 15.3V8.7l6.3 3.3-6.3 3.3Z"
              />
            </svg>
          </span>
          <div class="brand-text">
            <h2 id="ytdc-st-title">{{ info?.name ?? 'Tube Desktop' }} 设置</h2>
            <p>{{ subtitle }}</p>
          </div>
        </div>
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
        <nav class="tabs" role="tablist" aria-orientation="vertical" aria-label="设置分区">
          <button
            v-for="t in tabs"
            :key="t.id"
            type="button"
            role="tab"
            class="tab"
            :class="{ active: tab === t.id }"
            :aria-selected="tab === t.id"
            :data-autofocus="t.id === 'general' ? '' : undefined"
            @click="tab = t.id"
          >
            <span class="tab-icon" aria-hidden="true">
              <svg v-if="t.id === 'general'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
                <path d="M4 7h10M18 7h2M4 17h2M10 17h10" />
                <circle cx="16" cy="7" r="2" />
                <circle cx="8" cy="17" r="2" />
              </svg>
              <svg v-else-if="t.id === 'window'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
                <rect x="3" y="4" width="18" height="16" rx="2" />
                <path d="M3 9h18M8 9v11" />
              </svg>
              <svg v-else-if="t.id === 'network'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
                <circle cx="12" cy="12" r="9" />
                <path d="M3 12h18M12 3c2.5 2.6 3.8 5.7 3.8 9S14.5 18.4 12 21c-2.5-2.6-3.8-5.7-3.8-9S9.5 5.6 12 3Z" />
              </svg>
              <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
                <circle cx="12" cy="12" r="9" />
                <path d="M12 11v5" />
                <circle cx="12" cy="8" r="1" fill="currentColor" stroke="none" />
              </svg>
            </span>
            {{ t.label }}
          </button>
          <div class="tabs-foot"><span class="dot on"></span>已应用</div>
        </nav>

        <section v-if="tab === 'general'" class="panel" role="tabpanel">
          <section class="section">
            <h3>启动</h3>
            <label class="row switch-row">
              <span class="row-text">
                <span class="row-title">开机自启</span>
                <span class="row-desc">登录系统后自动启动客户端。</span>
              </span>
              <span class="switch">
                <input
                  type="checkbox"
                  :checked="settings?.launchAtLogin ?? false"
                  @change="setLaunchAtLogin(($event.target as HTMLInputElement).checked)"
                />
                <span class="switch-track" aria-hidden="true"></span>
              </span>
            </label>
            <div class="row">
              <div class="row-text">
                <span class="row-title">关闭主窗口时</span>
                <span class="row-desc">关闭主窗口后隐藏到托盘继续运行，或退出客户端。</span>
              </div>
              <select
                class="select"
                :value="settings?.closeMainWindow ?? 'quit'"
                aria-label="关闭主窗口时"
                @change="setCloseMain(($event.target as HTMLSelectElement).value)"
              >
                <option value="tray">隐藏到托盘</option>
                <option value="quit">退出客户端</option>
              </select>
            </div>
          </section>

          <section class="section">
            <h3>图形</h3>
            <label class="row switch-row">
              <span class="row-text">
                <span class="row-title">禁用GPU加速</span>
                <span class="row-desc">关闭硬件加速，重启客户端后生效；可用于排查花屏、黑屏等问题。</span>
              </span>
              <span class="switch">
                <input
                  type="checkbox"
                  :checked="settings?.disableGpu ?? false"
                  @change="setDisableGpu(($event.target as HTMLInputElement).checked)"
                />
                <span class="switch-track" aria-hidden="true"></span>
              </span>
            </label>
          </section>
        </section>

        <section v-else-if="tab === 'window'" class="panel" role="tabpanel">
          <section class="section">
            <h3>主题</h3>
            <div class="setting-block">
              <div class="row-text">
                <span class="row-title">主界面主题</span>
                <span class="row-desc">跟随系统，或固定使用浅色 / 深色。</span>
              </div>
              <div class="theme-grid" role="radiogroup" aria-label="主界面主题">
              <label class="theme-card" :class="{ selected: (settings?.mainTheme ?? 'system') === 'system' }">
                <input
                  type="radio"
                  name="ytdc-main-theme"
                  value="system"
                  :checked="(settings?.mainTheme ?? 'system') === 'system'"
                  @change="setMainTheme('system')"
                />
                <span class="theme-preview system" aria-hidden="true">
                  <span class="tp-half light">
                    <span class="tp-side"></span>
                    <span class="tp-main">
                      <i class="tp-line w1"></i><i class="tp-line w2"></i><i class="tp-line accent"></i><i class="tp-pill"></i>
                    </span>
                  </span>
                  <span class="tp-half dark">
                    <span class="tp-side"></span>
                    <span class="tp-main">
                      <i class="tp-line w1"></i><i class="tp-line w2"></i><i class="tp-line accent"></i><i class="tp-pill"></i>
                    </span>
                  </span>
                </span>
                <span class="theme-name">跟随系统</span>
                <span class="check">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="m5 12 5 5 9-10" /></svg>
                </span>
              </label>
              <label class="theme-card" :class="{ selected: settings?.mainTheme === 'light' }">
                <input
                  type="radio"
                  name="ytdc-main-theme"
                  value="light"
                  :checked="settings?.mainTheme === 'light'"
                  @change="setMainTheme('light')"
                />
                <span class="theme-preview light" aria-hidden="true">
                  <span class="tp-side"></span>
                  <span class="tp-main">
                    <i class="tp-line w1"></i><i class="tp-line w2"></i><i class="tp-line accent"></i><i class="tp-pill"></i>
                  </span>
                </span>
                <span class="theme-name">浅色</span>
                <span class="check">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="m5 12 5 5 9-10" /></svg>
                </span>
              </label>
              <label class="theme-card" :class="{ selected: settings?.mainTheme === 'dark' }">
                <input
                  type="radio"
                  name="ytdc-main-theme"
                  value="dark"
                  :checked="settings?.mainTheme === 'dark'"
                  @change="setMainTheme('dark')"
                />
                <span class="theme-preview dark" aria-hidden="true">
                  <span class="tp-side"></span>
                  <span class="tp-main">
                    <i class="tp-line w1"></i><i class="tp-line w2"></i><i class="tp-line accent"></i><i class="tp-pill"></i>
                  </span>
                </span>
                <span class="theme-name">深色</span>
                <span class="check">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="m5 12 5 5 9-10" /></svg>
                </span>
              </label>
              </div>
            </div>

            <div class="row">
              <div class="row-text">
                <span class="row-title">播放窗口主题</span>
                <span class="row-desc">播放窗口可以单独使用浅色或深色，默认跟随主窗口。</span>
              </div>
              <select
                class="select"
                :value="settings?.playerTheme ?? 'follow'"
                aria-label="播放窗口主题"
                @change="onPlayerThemeChange"
              >
                <option value="follow">跟随主窗口</option>
                <option value="light">浅色</option>
                <option value="dark">深色</option>
              </select>
            </div>
          </section>

          <section class="section">
            <h3>窗口模式</h3>
            <p class="note">切换后立即生效，正在播放的视频会重新打开。</p>
            <div class="mode-grid">
              <label class="mode-card" :class="{ selected: shownMode === 'multi', disabled: switching }">
                <input
                  type="radio"
                  name="ytdc-mode"
                  value="multi"
                  :checked="shownMode === 'multi'"
                  :disabled="switching"
                  @change="chooseMode('multi')"
                />
                <span class="mode-head">
                  <strong>多窗口模式</strong>
                  <span class="check" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="m5 12 5 5 9-10" /></svg>
                  </span>
                </span>
                <span class="mode-desc">播放页使用独立窗口，可与主窗口分开摆放。</span>
              </label>
              <label class="mode-card" :class="{ selected: shownMode === 'single', disabled: switching }">
                <input
                  type="radio"
                  name="ytdc-mode"
                  value="single"
                  :checked="shownMode === 'single'"
                  :disabled="switching"
                  @change="chooseMode('single')"
                />
                <span class="mode-head">
                  <strong>单窗口模式</strong>
                  <span class="check" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="m5 12 5 5 9-10" /></svg>
                  </span>
                </span>
                <span class="mode-desc">播放页铺满主窗口，回到主界面时缩为右下角悬浮窗。</span>
              </label>
            </div>
            <div v-if="pendingMode" class="confirm" role="alertdialog" aria-label="确认切换">
              <span>切换后将重新打开当前视频，从当前进度继续播放。</span>
              <span class="confirm-actions">
                <button type="button" class="btn secondary" @click="pendingMode = null">取消</button>
                <button type="button" class="btn primary" @click="doSwitch(pendingMode!)">切换</button>
              </span>
            </div>
            <p v-if="switching" class="status">切换中…</p>
            <p v-if="modeError" class="error">{{ modeError }}</p>
          </section>

        </section>

        <section v-else-if="tab === 'network'" class="panel" role="tabpanel">
          <section class="section">
            <h3>代理</h3>
            <label class="row radio-row">
              <span class="row-text">
                <span class="row-title">跟随系统</span>
                <span class="row-desc">使用系统代理设置</span>
              </span>
              <input class="radio-input" type="radio" name="ytdc-proxy" :checked="proxyMode === 'system'" @change="setProxyMode('system')" />
            </label>
            <label class="row radio-row">
              <span class="row-text">
                <span class="row-title">不使用代理</span>
                <span class="row-desc">直连网络</span>
              </span>
              <input class="radio-input" type="radio" name="ytdc-proxy" :checked="proxyMode === 'direct'" @change="setProxyMode('direct')" />
            </label>
            <label class="row radio-row">
              <span class="row-text">
                <span class="row-title">自定义</span>
                <span class="row-desc">手动填写代理地址</span>
              </span>
              <input class="radio-input" type="radio" name="ytdc-proxy" :checked="proxyMode === 'custom'" @change="setProxyMode('custom')" />
            </label>
            <div v-if="proxyMode === 'custom'" class="row row-sub">
              <input
                v-model="proxyUrl"
                class="input"
                type="text"
                spellcheck="false"
                placeholder="http://127.0.0.1:7890"
                aria-label="自定义代理地址"
                @input="proxyError = ''"
              />
              <button type="button" class="btn secondary" @click="saveProxy()">应用</button>
            </div>
            <p class="note">修改后立即生效，已打开的页面会重新加载。支持 http://、https://、socks5:// 地址。</p>
            <p v-if="proxyError" class="error">{{ proxyError }}</p>
            <p v-else-if="proxySaved" class="status">已应用</p>
          </section>
        </section>

        <section v-else class="panel" role="tabpanel">
          <div class="hero">
            <span class="hero-mark" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="28" height="28" fill="currentColor"><path d="M8 5.5v13l11-6.5-11-6.5Z" /></svg>
            </span>
            <div>
              <h3>{{ info?.name ?? 'Tube Desktop' }}</h3>
              <p>版本 {{ info?.version ?? '-' }}</p>
            </div>
          </div>
          <div class="meta-grid">
            <span>版本</span><strong>{{ info?.version }}</strong>
            <span>Electron</span><strong>{{ info?.electron }}</strong>
            <span>Chromium</span><strong>{{ info?.chrome }}</strong>
          </div>
          <div class="update-row">
            <button type="button" class="btn secondary" :disabled="update.state === 'checking'" @click="checkUpdate()">检查更新</button>
            <button v-if="update.state === 'downloaded'" type="button" class="btn primary" @click="jsb.invoke('app:install-update')">
              重启并更新
            </button>
            <span class="status">{{ updateText }}</span>
          </div>
          <section class="section">
            <h3>开源许可</h3>
            <p class="note">
              本应用使用了 Electron（MIT）、Vue（MIT）、electron-store（MIT）、electron-log（MIT）、electron-updater（MIT）、
              Material Icons（Apache License 2.0）。
              <a href="#" @click.prevent="openLink('https://github.com/electron/electron/blob/main/LICENSE')">Electron 许可</a>
            </p>
            <p class="fineprint">本应用是 YouTube 网页的第三方桌面外壳，与 YouTube、Google 没有关联。</p>
          </section>
        </section>
      </div>

      <footer class="footer">
        <span class="footer-hint">设置会立即生效</span>
        <div class="footer-actions">
          <button type="button" class="btn primary" @click="api.close()">完成</button>
        </div>
      </footer>
    </div>
  </div>
</template>
