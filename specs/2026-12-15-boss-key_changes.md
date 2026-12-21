# 老板键：实现说明

| 项目 | 内容 |
| --- | --- |
| 状态 | 已实现，2026-12-15。同日追加开关和自定义组合键（第 4 节）。macOS、Electron 45.6.1 下按方案 6.2、9.7 实测；未登录；Windows / Linux 未测 |
| 对应方案 | [2026-12-15-boss-key.md](2026-12-15-boss-key.md)（下文"方案 x.y"） |
| 代码编号 | 注释里的"boss-key x.y"指方案章节 |

实现和方案一致：主进程 `boss-key.ts` 注册 `Control+Shift+V`，macOS 用 `app.hide()` / `app.show()`，其它平台逐个隐藏、显示窗口；页面侧把原来"被浏览器页盖住时暂停"的逻辑抽成按原因计数的 `playback-hold.ts`，老板键作为第二个原因接进播放页和主页面（Shorts）。第二轮加了设置项 `bossKey`（开关和组合键）和录制组合键用的两个通道，见第 4 节。

---

## 1. 改动清单

| 文件 | 改动 |
| --- | --- |
| `src/main/boss-key.ts`（新增） | `initBossKey()`：注册 / 注销全局快捷键；`conceal()` 记下可见窗口和焦点窗口后隐藏；`reveal()` 恢复窗口并聚焦；`browser-window-focus` 时结束隐藏状态；未打包时挂 `globalThis.__ytdcBossKey` |
| `src/main/app-state.ts` | 新增 `hiddenByBossKey` |
| `src/main/index.ts` | app ready 后 `initBossKey()`，`onHiddenChange` 调 `players.current.pushState()` 并推 `main:hidden` |
| `src/main/windows/player-host.ts` | `pageState()` 带 `hidden` |
| `src/main/windows/main-window.ts` | 主页面 dom-ready 时补发 `main:hidden` |
| `src/shared/ipc.ts` | `PlayerPageState.hidden`；推送通道 `main:hidden` |
| `src/render/shared/playback-hold.ts`（新增） | `createPlaybackHold(currentVideo)`：`set(reason, on)`，原因为 `covered` / `hidden` |
| `src/render/player/index.ts` | 删掉 `pausedByCover`、`applyCovered()` 和对应的 `playing` 监听，改为 `hold.set('covered', …)`、`hold.set('hidden', …)` |
| `src/render/main/index.ts` | YouTube 页面上创建 hold（只管 `/shorts/` 下的 `#shorts-player video`），接 `main:hidden` |
| `src/render/settings/App.vue`、`src/shared/i18n/{zh,zh-TW,en}.json` | 快捷键分组最上面加"全局"：`globalShortcuts`、`shortcutBossKey` |
| `.claude/skills/drive-player-page/scenario-boss-key.mjs`（新增）、`SKILL.md` | 方案 6.2 的验证场景，`YTDC_BOSS_REAL_KEY=1` 用真实按键；SKILL.md 加用法和坑 |
| `docs/architecture.md` | 4.2 模块地图（`boss-key.ts`、`playback-hold.ts`）；5.2 `PlayerPageState` 的两个暂停原因；5.3 推送通道示例；6.1 启动流程；新增 6.8 老板键；第 9 节平台差异；第 11 节 `[boss]` 日志 |
| `docs/youtube-desktop.md` | 7.15 快捷键加"全局" |
| `CHANGELOG.md`、`README.md`、`README_zh-tw.md`、`README_en-us.md`、`app/README.md` | 新功能、快捷键表、组合键占用说明 |
| `specs/2026-12-15-boss-key.md`、`specs/2026-12-15-boss-key_changes.md`（本文件） | 方案和实现说明 |

## 2. 过程中的决定

1. **macOS 用 `app.hide()`，不逐个隐藏窗口**。逐个 `hide()` 后应用仍在前台，菜单栏还写着 YouTube Desktop；全屏窗口还会留下黑屏的空间，要先退出全屏（约 0.7s 动画）才能隐藏。`app.hide()` 和 ⌘H 一样，焦点交还给之前的应用。实测 `app.show()` 不激活应用，所以恢复后还要聚焦一个窗口（方案 3.2、第 4 节）。
2. **用焦点事件判断"从别的入口叫回来"**。最初考虑监听被隐藏窗口的 `show` 事件，实测 macOS 上窗口被遮挡、露出时 Electron 也会发 `show` / `hide`，改用 `app` 的 `browser-window-focus`，并要求窗口此时可见。叫回来时其余窗口一起恢复，避免会话状态和屏幕不一致（方案 3.3）。
3. **老板键只处理看得见的窗口**。最小化的窗口、托盘里的主窗口都不隐藏，也不会被老板键显示出来。如果"没有可见窗口时按老板键就显示主界面"，用户最小化窗口后按老板键，窗口反而会弹出来（方案 1.3）。
4. **暂停逻辑抽成按原因计数的工具**。浏览器页盖住和老板键可能同时存在，两个独立的 `pausedByXxx` 会在一个原因解除时提前继续播放。`covered` 单独存在时行为和原来一样（方案 3.3）。
5. **主页面也接老板键**。主页面会播放 Shorts，而且有声音（方案 7.14），只暂停播放页的话 Shorts 会在窗口隐藏后继续出声。
6. **测试入口放在 `globalThis`**。Electron 没有触发已注册全局快捷键的 API；真实按键要"辅助功能"权限，且会和正在运行的实例抢组合键。未打包时挂 `__ytdcBossKey`，打包后不存在。

## 3. 验证结果

### 3.1 静态检查

- `pnpm typecheck`：通过（tsc + vue-tsc）。
- `pnpm test`：90 个用例全部通过（没有新增 `src/shared` 逻辑，没有新增单元测试；新增的 i18n key 由 `i18n.spec.ts` 检查三份一致）。

### 3.2 真实应用

`pnpm build:vite` 后用 `drive-player-page` 跑 `scenario-boss-key.mjs`（代理出口，未登录，默认视频 `dQw4w9WgXcQ`）：

| 配置 | 结果 |
| --- | --- |
| 单窗口，`__ytdcBossKey` 触发 | 18 项全部通过（含浏览器页盖住叠加、主界面 Shorts） |
| 多窗口，`__ytdcBossKey` 触发 | 15 项全部通过（主窗口和播放窗口两个窗口一起隐藏、恢复） |
| 多窗口，`YTDC_BOSS_REAL_KEY=1` 真实按键 | 15 项全部通过 |
| 单窗口，`scenario-theater.mjs` 回归 | 全部通过（播放页 `applyState` 有改动） |

`main.log` 里唯一的告警是 `[nav] fallback will-navigate hit (main → video)`，由脚本用 `location.href` 打开视频造成（见 SKILL.md"已知的坑"）。

关键测量（单窗口）：

| 项 | 结果 |
| --- | --- |
| 隐藏后 | 主窗口 `isVisible()` 为 false；视频 `paused`，2s 后 `currentTime` 仍为 5.9 |
| 显示后 | 主窗口可见；1.5s 内 `currentTime` 从 7.4 到 8.9 |
| 用户暂停后隐藏、显示 | 保持暂停 |
| 浏览器页盖着时隐藏、显示 | 保持暂停；关闭浏览器页后 `currentTime` 从 15.1 到 16.6 |
| 主界面 Shorts | 隐藏时暂停；显示后 1.5s 内从 3.7 到 5.2 |

### 3.3 未验证

- macOS 全屏下按老板键、按住不放、真实的 Dock / ⌘Tab / 托盘叫回来：需要手工按方案 6.3 验证。
- Windows、Linux（含 Wayland）全部未实测。

---

## 4. 第二轮：开关与自定义组合键

需求：设置 → 快捷键里，老板键支持自定义组合键，另外加一个老板键开关。方案见 [2026-12-15-boss-key.md](2026-12-15-boss-key.md) 第 9 节。

### 4.1 改动清单

| 文件 | 改动 |
| --- | --- |
| `src/shared/accelerator.ts`（新增） | 组合键的解析和规范写法（`parseAccelerator`、`normalizeAccelerator`）、规则（`bossKeyProblem`）、按键换组合键（`captureAccelerator`）、按平台显示（`displayAccelerator`、`primaryModifierHint`） |
| `src/shared/settings.ts` | `BossKeySettings`、`Settings.bossKey`（默认打开、`Control+Shift+V`）、`SettingsPatch.bossKey` 可以只改一项；`applySettingsPatch` 返回具体的规则错误；`normalizeSettings` 分别校验两项 |
| `src/shared/ipc.ts` | `AppInfo.bossKeyActive`；send 通道 `boss-key:record`（`main`）；push 通道 `boss-key:capture`（`BossKeyCapture`） |
| `src/main/boss-key.ts` | 按设置注册（`desired` / `registered`）；`applyBossKey()` 注册不上时恢复旧的并返回错误；`isBossKeyActive()`；录制：`startBossKeyRecording()` / `stopBossKeyRecording()`，`prependListener` 截获主页面按键；开发用 `__ytdcBossKeyRecord` |
| `src/main/index.ts` | `setSettings()`：`bossKey` 变化时先 `applyBossKey`，失败不保存；`settings:set` 改用它；注册 `boss-key:record`；关闭设置时结束录制；`AppInfo.bossKeyActive`；`onChange` 幂等兜底；开发用 `__ytdcSetSettings` |
| `src/main/zoom.ts`、`src/main/devtools.ts`、`src/main/windows/main-window.ts` | `before-input-event` 先检查 `e.defaultPrevented`，录制时不缩放、不开开发者工具、不切换窗口、不后退刷新 |
| `src/render/settings/App.vue`、`settings.css` | "全局"分组改为开关 + 组合键一行（显示、修改、取消、恢复默认）、错误和"没有生效"提示、占用说明；录制中、被拒绝两种描边 |
| `src/shared/i18n/{zh,zh-TW,en}.json` | 去掉只读展示用的 `shortcutBossKey`，加 `bossKey*` 共 14 个和 `settingsErrorBossKey` |
| `tests/unit/accelerator.spec.ts`（新增）、`tests/unit/settings.spec.ts` | 组合键解析、规则、录制、显示；`bossKey` 默认值、部分修改、错误原因、读取时重置 |
| `.claude/skills/drive-player-page/scenario-boss-key-settings.mjs`（新增）、`SKILL.md` | 方案 9.7 的验证场景 |
| `specs/2026-12-15-boss-key.md` | 新增第 9 节；更新结论、目标、3.4、3.5、第 4 节实测、第 5 节、6.1、第 7、8 节 |
| `docs/architecture.md`、`docs/youtube-desktop.md`、`CHANGELOG.md`、三份 README、`app/README.md` | 设置项、通道、可自定义 |

### 4.2 过程中的决定

1. **录制放在主进程**。在页面里监听按键的话，⌘Q、⌘W、⌘R 等应用菜单快捷键会先执行（按 ⌘Q 会退出客户端），Ctrl+Tab、缩放这些主进程快捷键页面也收不到。`before-input-event` 里 `preventDefault()` 能挡住页面和菜单；客户端自己的几个 `before-input-event` 处理改为检查 `defaultPrevented`（实测后面的监听能读到）。
2. **先注册再保存**。注册是否成功只有真的注册才知道，所以 `settings:set` 改到 `bossKey` 时先注册新的，失败就恢复旧的、不保存，设置页显示原因。这一步放在 `index.ts` 的 `setSettings()`，`SettingsService` 不感知老板键。
3. **⌘ / Win 键存成 `Super`**。Electron 的 `Super` 三端都有效，`Command` 只在 macOS 上有效；设置在三端通用。
4. **客户端自己的快捷键不分平台都禁用**。规则在 `src/shared`，`applySettingsPatch` 不知道平台；⌘R 和 Ctrl+R 都禁用，代价是 macOS 上用不了 ⌃R 这类少见的组合。
5. **macOS 上发现不了和其它应用重复**。实测两个进程注册同一个组合键都返回 true，按一次两边都响应。只能在设置页说明，让用户遇到时换一个。
6. **只看按下**。最初松开修饰键时也更新显示，"不能用"的提示会在松开时被冲掉，改为只处理按下。
7. **开始录制时主进程推一次空的 pending**。设置页最初在点"修改"时自己把状态切成录制中；测试脚本直接调用 `__ytdcBossKeyRecord` 时界面不变。改为以主进程推送的状态为准，两种入口表现一致。

### 4.3 验证结果

- `pnpm typecheck`：通过。
- `pnpm test`：107 个用例全部通过（新增 13 个组合键用例、4 个 `bossKey` 设置用例）。
- `scenario-boss-key-settings.mjs`，单窗口：23 项全部通过；加 `YTDC_BOSS_REAL_KEY=1` 用真实的 ⌃⌥L 隐藏、显示：25 项全部通过。
- 启动时配置为关闭：不注册任何组合键；配置为 `Control+Alt+K`：只注册它。
- `scenario-boss-key.mjs` 回归：单窗口 18 项、多窗口 15 项全部通过。
- 截图核对了设置页的平时、录制中、被拒绝（⌃C 红框和提示）、保存后（⌃⌥L 和"恢复默认"）四种状态。

未验证：Windows / Linux 上的录制和注册失败提示（"被占用"只在同一进程里模拟过）；真实的鼠标点击"修改""取消"（脚本用开发入口代替）；深色主题下的设置页。
