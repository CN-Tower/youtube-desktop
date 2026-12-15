# YouTube Desktop 老板键技术方案

| 项目 | 内容 |
| --- | --- |
| 状态 | 已实现，2026-12-15。同日追加开关和自定义组合键（第 9 节）。macOS（Electron 45.6.1）实测；Windows、Linux 未实测 |
| 读者 | YouTube Desktop 的开发和评审者。默认已读过 [docs/architecture.md](../docs/architecture.md) |
| 关联文档 | [docs/youtube-desktop.md](../docs/youtube-desktop.md)（文中"方案 x.y"）、[boss-key_changes.md](boss-key_changes.md)（改动清单和实测结果） |
| 本文编号 | 代码注释引用本文时写"boss-key x.y" |

**结论**：主进程用 `globalShortcut` 注册老板键，默认 `Control+Shift+V`，可以在设置 → 快捷键里关闭或换成别的组合键（第 9 节）。按下时记下当前可见的窗口，先通知播放页和主页面暂停播放，再隐藏窗口：macOS 用 `app.hide()`（同 ⌘H），其它平台逐个 `hide()`。再按一次恢复这些窗口，把原来有焦点的窗口放回最前面，页面只继续由老板键暂停的视频。隐藏期间用户从托盘、Dock、⌘Tab、任务栏把应用叫回来，也按"显示"处理。设置项是 `bossKey: { enabled, accelerator }`；新的组合键先注册成功才保存，注册不上时设置页显示原因。

---

## 1. 背景与目标

### 1.1 需求

1. 加一个老板键全局快捷键 Ctrl+Shift+V：隐藏和显示已经打开的窗口；播放器正在播放时，隐藏时暂停，显示时恢复。
2. 设置 → 快捷键里，老板键支持自定义组合键，另外加一个老板键开关。

### 1.2 目标

1. **全局生效**：焦点在其它应用里也能触发。三端都是 Control+Shift+V，macOS 上是 ⌃ 键，不是 ⌘。
2. **一键隐藏**：按下时显示着的本应用窗口全部消失，包括多窗口模式的播放窗口、内置浏览器窗口、登录窗口；单窗口模式下就是主窗口（播放页、悬浮窗、浏览器页都是它上面的视图）。
3. **一键恢复**：再按一次，被隐藏的窗口回到原位，原来有焦点的窗口在最前面。
4. **播放联动**：隐藏时正在播放的视频暂停，显示后继续；用户自己暂停的，显示后保持暂停。主界面里播放的 Shorts 同样处理。
5. **可以关、可以换**：设置里有开关，关闭后注销全局快捷键，其它应用重新收得到这个组合键；组合键在设置里按一下就能换，不能用的组合键当场说明原因（第 9 节）。

### 1.3 非目标

- 只支持"修饰键 + 一个主键"，不支持连续按两组键（chord），也不支持只有一个键。
- 不隐藏 Dock 图标、托盘图标和任务栏按钮。
- 不暂停内置浏览器里站外网页的声音（见 7.4）。
- 不把最小化的窗口、托盘里的主窗口当成"打开着的窗口"：老板键只隐藏看得见的窗口，也只恢复它自己隐藏的窗口，按下去永远不会多冒出一个窗口。

---

## 2. 现状与约束

| 项 | 现状 | 对方案的影响 |
| --- | --- | --- |
| 窗口 | 主窗口常驻；多窗口模式另有播放窗口、浏览器窗口（关闭时只隐藏并复用）；登录窗口按需创建 | 隐藏对象按"按下时可见"选，不按角色列举 |
| 播放页暂停 | 单窗口模式被内置浏览器页盖住时暂停、露出来后继续，只继续由它暂停的（方案 9.3，`player:state.covered`） | 老板键是第二个暂停原因，两个原因可能同时存在，抽成一个按原因计数的工具（3.3） |
| 主页面播放 | 主页面禁止播放，只有 Shorts 例外（方案 7.9、7.14） | 主页面也要接一个暂停原因，只管 Shorts 播放器 |
| 页面可见性 | 播放页关闭了后台节流，按 Electron 文档 Page Visibility API 也不再变化；最小化、被遮挡也会改变可见性 | 页面不能靠 `visibilitychange` 判断，暂停必须由主进程明确下发 |
| 全屏 | 关闭主窗口时先退出全屏再隐藏（`onMainCloseRequest`），因为 macOS 上直接 `hide()` 全屏窗口会留下一个黑屏的空间 | 老板键不能等退出全屏的动画（约 0.7s），macOS 改用系统的"隐藏应用"（3.2） |
| 单实例 | `requestSingleInstanceLock`，第二个实例的参数交给已运行实例 | 全局快捷键只在一个进程里注册 |

---

## 3. 方案

### 3.1 模块与数据流

```mermaid
flowchart LR
    subgraph Main["主进程"]
        GS["globalShortcut<br/>设置里的组合键"]
        BK["boss-key.ts<br/>conceal / reveal / 会话"]
        AS["app-state.ts<br/>hiddenByBossKey"]
        IDX["index.ts<br/>onHiddenChange"]
        PH["PlayerHost.pageState()"]
        MW["main-window.ts<br/>dom-ready 补发"]
    end
    subgraph Pages["页面（隔离世界）"]
        PP["播放页 player/index.ts"]
        MP["主页面 main/index.ts"]
        HOLD["shared/playback-hold.ts"]
    end
    GS --> BK
    BK --> AS
    BK -->|"app.hide / hide()、app.show / showInactive"| WIN["窗口"]
    BK --> IDX
    IDX -->|"pushState()"| PH
    PH -->|"player:state.hidden"| PP
    IDX -->|"main:hidden"| MP
    MW -->|"main:hidden（重新加载后）"| MP
    AS -.-> PH
    AS -.-> MW
    PP --> HOLD
    MP --> HOLD
```

- 隐藏状态只有一份：`appState.hiddenByBossKey`。播放页拿到的是 `PlayerPageState.hidden`，和 `covered` 放在一起；主页面用新的推送通道 `main:hidden`，和 `main:covered` 并列。
- 隐藏、显示时两个页面都只接收状态，不向主进程发消息。设置页录制组合键用到的通道见 9.3。

### 3.2 隐藏与显示窗口

```mermaid
stateDiagram-v2
    state "显示中" as Shown
    state "老板键隐藏中" as Hidden

    [*] --> Shown
    Shown --> Hidden: 老板键（conceal）
    Hidden --> Shown: 老板键（reveal）
    Hidden --> Shown: 隐藏期间任一窗口获得焦点（托盘、Dock、⌘Tab、任务栏、第二个实例）
```

**隐藏（conceal）**

1. 选出 `BrowserWindow.getAllWindows()` 里 `isVisible()` 为真的窗口，记下其中有焦点的那个（`getFocusedWindow()`，焦点在别的应用时为空）。被同应用其它窗口或别的应用完全盖住的窗口 `isVisible()` 仍为真（第 4 节），会被隐藏；最小化的为假，不处理。
2. 置 `appState.hiddenByBossKey = true`，推送给页面暂停播放（3.3）。先推送再隐藏：页面收消息不受窗口可见性影响，声音不会在窗口消失后再响一下。
3. 隐藏窗口，按平台：

| 平台 | 做法 | 原因 |
| --- | --- | --- |
| macOS | `app.hide()`，相当于 ⌘H | 系统把焦点交还给之前的应用，菜单栏不再显示本应用；全屏窗口所在的空间一起收起。逐个 `hide()` 的话应用仍是前台、菜单栏还写着 YouTube Desktop，全屏窗口还会留下黑屏的空间 |
| Windows / Linux | 逐个 `hide()`，有焦点的最后隐藏 | 先隐藏有焦点的窗口，系统会把焦点交给下一个还显示着的本应用窗口，这一下会被当成"从别的入口叫回来"（3.3） |

**显示（reveal）**

1. 先清掉会话：后面聚焦窗口会再触发 `browser-window-focus`。
2. 恢复窗口：macOS 用 `app.show()`；其它平台对记下的窗口 `showInactive()`。
3. 聚焦一个窗口，把它放到最前面：隐藏期间被叫回来的那个 → 按下时有焦点的那个 → 主窗口 → 最后一个被隐藏的窗口。走 `presentWindow`，`YTDC_INACTIVE=1` 时只显示不聚焦。实测 `app.show()` 只恢复窗口、不激活应用（第 4 节），这一步不能省。
4. 置 `appState.hiddenByBossKey = false`，推送给页面继续播放。

macOS 上最小化的窗口不受 `app.hide()` 影响，留在 Dock 里；其它平台本来就不处理最小化的窗口。三端表现一致：最小化的窗口保持最小化。

### 3.3 暂停、继续与隐藏状态的结束

**页面侧**：`src/render/shared/playback-hold.ts` 的 `createPlaybackHold(currentVideo)` 按"原因"管理暂停，原因有 `covered`（被浏览器页盖住）和 `hidden`（老板键）。

| 时机 | 行为 |
| --- | --- |
| 第一个原因出现 | 当前主视频正在播放（`!paused && !ended`）就暂停，记下"由这里暂停" |
| 有原因期间开始播放（`playing` 捕获监听） | 立即暂停，同样记下"由这里暂停"。覆盖页面重新加载后的自动播放、自动连播、媒体键 |
| 原因全部解除 | 只有"由这里暂停"时才继续播放；用户自己暂停的保持暂停 |
| 同一个原因重复设置 | 不重复暂停或继续（`player:state` 每次状态变化都会整份推送） |

被浏览器页盖住期间按老板键，再按一次显示时浏览器页仍盖着，视频保持暂停；关闭浏览器页后才继续。原来 `player/index.ts` 里 `pausedByCover` 的逻辑原样搬进这个工具，`covered` 单独存在时行为不变。

| 页面 | 状态来源 | 主视频 |
| --- | --- | --- |
| 播放页 | `player:state.hidden`（`PlayerHost.pageState()` 读 `appState`）。页面 dom-ready 时主进程本来就会推一次 `player:state` | 原有的 `mainVideo()`：普通视频 `#movie_player video`，Shorts `#shorts-player video` |
| 主页面 | `main:hidden`，老板键切换时推送，主页面 dom-ready 时补发 | 只在 `/shorts/` 下取 `#shorts-player video`，其它视频本来就被 `media-block` 禁止播放 |

隐藏期间页面可能重新加载，例如主界面主题跟随系统、系统到点切换深色。两个页面在加载后都能拿到 `hidden: true`，自动播放会被暂停，显示后继续。

**隐藏状态的结束**：除了再按一次老板键，隐藏期间任何窗口获得焦点也算"显示"。触发场景：

| 入口 | 发生了什么 |
| --- | --- |
| 托盘图标、托盘菜单"显示主界面" | `showMainWindow()` → `presentWindow` 聚焦主窗口 |
| macOS 点 Dock 图标、⌘Tab | 系统激活应用并恢复全部窗口，原来的主窗口重新获得焦点 |
| Windows / Linux 点任务栏里最小化的窗口 | 窗口还原并获得焦点 |
| 第二个实例、启动参数打开视频 | `showMainWindow()` 或播放窗口 `presentWindow` |

处理方式和按老板键一样：其余被隐藏的窗口一起恢复，播放继续，日志写 `[boss] app brought back while hidden`。只恢复一部分窗口会让会话状态和屏幕对不上，下一次按老板键的结果就不可预期了。

监听的是 `app` 的 `browser-window-focus`，并要求窗口此时可见，不用窗口的 `show` 事件：macOS 上 Electron 在窗口被遮挡、露出时也会发 `show` / `hide`（第 4 节）。

### 3.4 快捷键注册与触发

- app ready 之后按设置注册（`globalShortcut.register(accelerator, …)`），设置关闭时不注册，`will-quit` 时注销。设置变化时的注册见 9.4。
- 组合键被其它应用占用时，Windows / Linux 上 `register` 返回 false，写 `[boss] shortcut … not registered` 警告，设置页显示"没有生效"（9.4），客户端其它功能不受影响。macOS 上其它应用占用时 `register` 仍返回 true，两边都会响应，客户端发现不了（第 4 节）。
- **不做时间防抖**：每次触发都立即切换，连按两次都生效，不等 800ms 窗口。按住不放时是否重复触发由系统热键实现决定（Windows 的 `RegisterHotKey` 不带 `MOD_NOREPEAT` 时会按键盘重复速率反复发送；Chromium 注册时是否带这个标志没有核实），不额外拦截。
- **测试入口**：未打包时 `globalThis.__ytdcBossKey` 指向切换函数，自动化脚本用 `app.evaluate(() => globalThis.__ytdcBossKey())` 调用，不需要真的按键。打包后不挂。

### 3.5 设置界面

设置 → 快捷键最上面是"全局"分组：老板键开关、组合键和"修改"按钮，线框图见 9.5。

### 3.6 一次完整的隐藏与显示

```mermaid
sequenceDiagram
    autonumber
    participant U as 用户
    participant B as boss-key.ts
    participant PP as 播放页
    participant MP as 主页面
    participant OS as 系统

    U->>B: Control+Shift+V
    B->>B: 记下可见窗口、焦点窗口；hiddenByBossKey = true
    B->>PP: player:state（hidden 为 true）
    B->>MP: main:hidden(true)
    PP->>PP: 视频在播放 → pause()，记下由老板键暂停
    B->>OS: macOS app.hide()；其它平台逐个 hide()
    Note over OS: 焦点回到之前的应用
    U->>B: Control+Shift+V（或从托盘 / Dock 叫回来）
    B->>B: 清掉会话
    B->>OS: macOS app.show()；其它平台 showInactive()
    B->>OS: presentWindow(原来有焦点的窗口或主窗口)
    B->>PP: player:state（hidden 为 false）
    B->>MP: main:hidden(false)
    PP->>PP: 由老板键暂停的 → play()
```

---

## 4. 实测依据

2026-12-15，macOS，Electron 45.6.1，用一个只有几个空白窗口的 Electron 脚本测量。

| 项 | 结果 | 用在哪里 |
| --- | --- | --- |
| 被同应用另一个窗口完全盖住的窗口 | `isVisible()` 仍为 true，但收到 `hide` 事件，露出来时收到 `show` | 3.2 用 `isVisible()` 选窗口；3.3 不能用 `show` 事件判断"被叫回来" |
| 最小化的窗口 | `isVisible()` 为 false，`isMinimized()` 为 true | 3.2 不处理最小化的窗口 |
| `app.hide()` | 全部窗口 `isVisible()` 变为 false，触发 `did-resign-active`；最小化的保持最小化 | 3.2 macOS 隐藏 |
| `app.show()` | 窗口异步恢复（调用后立即读 `isVisible()` 仍为 false），不激活应用，`getFocusedWindow()` 为空 | 3.2 恢复后要再聚焦一个窗口 |
| 隐藏后激活应用（`app.focus({ steal: true })`，模拟 ⌘Tab） | 系统恢复全部窗口，原来的焦点窗口触发 `browser-window-focus` | 3.3 用焦点事件判断"被叫回来" |
| 隐藏后对一个窗口 `show()` + `focus()`（托盘的路径） | 全部窗口恢复，该窗口触发 `browser-window-focus` | 同上 |
| `globalShortcut.register('Control+Shift+V')` | 返回 true；用 `osascript` 发 ⌃⇧V 能触发回调 | 3.4；验证脚本的真实按键模式 |
| 两个进程先后注册同一个组合键 `Control+Alt+J` | 两个都返回 true；按一次，两个进程的回调都触发 | 3.4、9.4：macOS 上发现不了和其它应用重复 |
| 同一个进程重复注册同一个组合键 | 第二次返回 false | 9.7 用它模拟"被占用" |
| 注册格式不对的组合键（`Control+Shift+Bogus`） | 抛出 `conversion failure` | 9.4 区分"被占用"和"格式不对" |
| `Super+Shift+K`、`Control+Shift+=`、`Control+Alt+num5` | 都能注册 | 9.2 支持的主键 |
| `before-input-event` 里先注册的监听调用 `preventDefault()` | 后面的监听收到的 `e.defaultPrevented` 为 true | 9.3 录制时其它快捷键跳过 |
| `webContents.sendInputEvent` 发的按键 | 经过 `before-input-event` | 9.7 不按真实键盘也能测录制 |

---

## 5. 改动范围

| 层 | 文件 | 内容 |
| --- | --- | --- |
| 主进程 | `src/main/boss-key.ts`（新增） | 注册快捷键、conceal / reveal、`browser-window-focus` 结束会话、开发用的 `__ytdcBossKey` |
| 主进程 | `src/main/app-state.ts` | `hiddenByBossKey` |
| 主进程 | `src/main/index.ts` | `initBossKey`，`onHiddenChange` 推送给播放页和主页面 |
| 主进程 | `src/main/windows/player-host.ts` | `pageState()` 带 `hidden` |
| 主进程 | `src/main/windows/main-window.ts` | dom-ready 时补发 `main:hidden` |
| 契约 | `src/shared/ipc.ts` | `PlayerPageState.hidden`；推送通道 `main:hidden` |
| 页面 | `src/render/shared/playback-hold.ts`（新增） | 按原因暂停 / 继续 |
| 页面 | `src/render/player/index.ts` | 原来的 `pausedByCover` 换成 `playback-hold`，接 `covered`、`hidden` 两个原因 |
| 页面 | `src/render/main/index.ts` | YouTube 页面上接 `main:hidden`，只管 Shorts 播放器 |
| 界面 | `src/render/settings/App.vue`、`settings.css`、三份词表 | 快捷键里的"全局"分组：开关、组合键、录制 |
| 开关与组合键 | `src/shared/accelerator.ts`（新增）、`src/shared/settings.ts`、`src/main/boss-key.ts`、`src/main/index.ts`、`src/shared/ipc.ts` | 组合键的解析、规则、录制、显示；`bossKey` 设置项；保存前注册；录制通道（第 9 节） |
| 主进程 | `src/main/zoom.ts`、`src/main/devtools.ts`、`src/main/windows/main-window.ts` | 录制组合键时跳过已被截获的按键（`defaultPrevented`） |

完整清单见 [boss-key_changes.md](boss-key_changes.md)。

---

## 6. 验证

### 6.1 单元测试与类型检查

隐藏、显示和暂停的逻辑和 Electron 窗口、页面媒体元素绑在一起，没有单元测试。组合键的解析、规则、录制、显示在 `src/shared/accelerator.ts`，由 `tests/unit/accelerator.spec.ts` 覆盖；`bossKey` 设置项的校验、旧配置读取由 `tests/unit/settings.spec.ts` 覆盖。`pnpm typecheck`、`pnpm test` 必须通过；新增的词表 key 由 `i18n.spec.ts` 检查三份一致。

### 6.2 真实应用

`.claude/skills/drive-player-page/scenario-boss-key.mjs`，用法见该 skill 的 SKILL.md：

```bash
pnpm build:vite
for mode in single multi; do
  YTDC_PROXY=<代理地址> node .claude/skills/drive-player-page/run.mjs --mode $mode \
    --scenario .claude/skills/drive-player-page/scenario-boss-key.mjs | grep -v '^PASS'
done
```

| 步骤 | 检查 |
| --- | --- |
| 0 | `main.log` 里有 `[boss] shortcut Control+Shift+V registered`；`__ytdcBossKey` 存在 |
| 1 | 播放中触发：之前可见的窗口全部隐藏，视频暂停，2s 内 `currentTime` 不前进 |
| 2 | 再触发：窗口全部恢复，视频继续（1.5s 内 `currentTime` 前进） |
| 3 | 用户先暂停，再隐藏、显示：保持暂停 |
| 4 | 隐藏后显示主窗口并发出 `browser-window-focus`（模拟托盘）：其余窗口恢复、视频继续、写了日志 |
| 5 | 仅单窗口：浏览器页盖住时暂停；隐藏再显示后仍暂停；关闭浏览器页后继续 |
| 6 | 主界面打开一个 Shorts：隐藏时暂停，显示后继续（首页没有 Shorts 链接时 `SKIP`） |

`YTDC_BOSS_REAL_KEY=1` 时改用 `osascript` 发真实的 ⌃⇧V，连全局快捷键的注册一起验证（仅 macOS，终端需要"辅助功能"权限）。

开关和自定义组合键另有场景，见 9.7。

### 6.3 手工验证（自动化覆盖不到）

| 项 | 怎么测 |
| --- | --- |
| macOS 全屏 | 播放页全屏播放时按老板键：画面消失、回到之前的应用和空间，没有黑屏空间残留；再按恢复到全屏 |
| 焦点归还 | 在别的应用里按老板键隐藏、再按显示：客户端窗口在最前面并有焦点 |
| 按住不放 | 按住 Control+Shift+V 两秒：观察是否按系统热键速率反复切换（没有时间防抖，按系统的重复行为） |
| Dock / ⌘Tab / 托盘叫回来 | 隐藏后用这几种方式叫回来：全部窗口恢复，视频继续 |
| Windows / Linux | 以上各项，加上任务栏还原最小化窗口；Linux 分别测 X11 和 Wayland |

---

## 7. 风险与限制

### 7.1 默认的 Ctrl+Shift+V 会被占用

全局快捷键是系统级的：客户端运行期间，其它应用收不到这个组合键。默认的 Ctrl+Shift+V 在 Windows 和 Linux 上很常用，比如浏览器、Slack 等应用里的"粘贴为纯文本"，VS Code 的 Markdown 预览，Windows Terminal、GNOME Terminal 的粘贴。macOS 上 ⌃⇧V 很少有应用使用，影响小。默认值按需求保留；受影响的用户可以在设置里换一个组合键或关掉老板键，README 和设置页都写明了占用。

### 7.2 和其它应用重复

- Windows / Linux：注册失败，设置页显示原因，新组合键不保存；启动时注册失败，设置页显示"没有生效"（9.4）。
- macOS：系统允许多个应用注册同一个组合键，按一次两边都响应，客户端发现不了（第 4 节）。设置页的说明里提示用户遇到这种情况换一个。

### 7.3 平台

- Windows、Linux 未实测：`hide()` 的焦点转移、`showInactive()` 的窗口层级都按文档和 Chromium 的实现推断。
- Linux Wayland 下 Electron 的全局快捷键需要桌面环境支持 GlobalShortcuts portal，可能注册不上。
- macOS 全屏依赖系统的"隐藏应用"，自动化没有覆盖（全屏会切换桌面空间，影响正在用电脑的人），在 6.3 手工验证。

### 7.4 没有覆盖的情况

- **最小化的窗口**留在 Dock / 任务栏里，悬停能看到缩略图。
- **内置浏览器里的站外网页**没有 preload，有声音的话不会暂停。
- **系统对话框**（如 Windows 上的消息框）不是 `BrowserWindow`，不会被隐藏。
- **隐藏期间媒体键按播放**：会被立即暂停，隐藏期间不能出声。
- **隐藏期间页面重新加载**时，如果视频原来是用户暂停的，重新加载后的自动播放会被当成"由老板键暂停"，显示后会继续播放。原来的 `covered` 也有同样的问题，概率很低，没有处理。

---

## 8. 后续可选

开关、自定义组合键、注册失败提示已在第 9 节实现。以下按需要再做：

| 项 | 做法 |
| --- | --- |
| 隐藏时静音浏览器 | 隐藏期间 `setAudioMuted(true)` 内置浏览器的内容视图，显示后还原 |
| 启动时注册失败后自动重试 | 现在要用户关掉再打开开关；可以在主窗口获得焦点时重试一次 |

---

## 9. 开关与自定义组合键

### 9.1 设置项

```ts
// src/shared/settings.ts
interface BossKeySettings {
  enabled: boolean      // 默认 true
  accelerator: string   // 默认 'Control+Shift+V'，Electron accelerator 的规范写法
}
Settings.bossKey: BossKeySettings
SettingsPatch.bossKey?: Partial<BossKeySettings>   // 开关、组合键可以分开改
```

- 组合键存 Electron accelerator 字符串的规范写法：修饰键按 `Control`、`Alt`、`Shift`、`Super` 的顺序（和 macOS 菜单里 ⌃⌥⇧⌘ 的顺序一致），再接一个主键，如 `Control+Alt+K`。
- ⌘ / Win 键统一写 `Super`：Electron 在 macOS 上把它当 ⌘、在 Windows / Linux 上当 Win 键，同一份设置三端都能注册。`Command` 只在 macOS 上有效，不用。
- 旧配置没有 `bossKey`，读出来是默认值，不提升 `version`。`normalizeSettings` 分别校验两项，坏了哪项只重置哪项。

### 9.2 组合键规则

规则在 `src/shared/accelerator.ts` 的 `bossKeyProblem()`。设置页录制时、`settings:set` 保存时、读取配置时用同一份规则。

| 规则 | 原因 | 错误提示（词表 key） |
| --- | --- | --- |
| 只能是"修饰键 + 一个主键" | Electron accelerator 的格式 | `bossKeyErrorKey` |
| 主键是字母、数字、F1–F24、小键盘、方向键、空格、回车、Tab、退格、Delete、Insert、Home、End、PageUp、PageDown 或标点 `- = [ ] \ ; ' , . / `` ` `` | 按 `KeyboardEvent.code` 取物理键位。macOS 按住 Option 时 `key` 是别的字符（⌥V 是 √），不能用 `key` | `bossKeyErrorKey` |
| 除 Shift 外至少还有一个修饰键（Ctrl / Alt / ⌘ 或 Win） | 只带 Shift 会吃掉其它应用里的大写输入，不带修饰键会吃掉普通输入 | `bossKeyErrorModifier`（带 `{mods}`，按平台显示修饰键） |
| 不能是客户端自己的快捷键 | 全局快捷键注册后，客户端有焦点时也会被它截走。列表包括 Ctrl+Tab、后退 / 前进、刷新、打开设置、缩放、开发者工具；⌘ 和 Ctrl 两种写法都列，不分平台 | `bossKeyErrorApp` |
| 不能是常用的编辑、系统快捷键 | 只带一个 Ctrl 或 ⌘ 时的 A、C、V、X、Z、Y、S、F、P、N、T、W、Q、H、M、O、L、Tab、空格；以及 ⌘⇧Z / Ctrl+Shift+Z、⌘⇧3/4/5、⌃⌘Q、Alt+Tab、Alt+F4 等。多一个修饰键就可以用（如 Ctrl+Alt+C） | `bossKeyErrorSystem` |

系统独占、本来就注册不上的组合键（Win+L、Ctrl+Alt+Delete 等）不必列全，注册失败会单独提示（9.4）。

### 9.3 录制组合键

点"修改"后，按键不交给页面，在主进程截获：

| 做法 | 原因 |
| --- | --- |
| 主页面的 `before-input-event` 用 `prependListener` 挂在最前面，每个按键都 `preventDefault()` | 页面收不到按键，⌘Q、⌘W、⌘H、⌘R 等应用菜单快捷键也不会触发（Electron 文档）。在页面里录制的话，按 ⌘Q 会直接退出客户端 |
| Ctrl+Tab、缩放、开发者工具、Windows 导航键的 `before-input-event` 处理先检查 `e.defaultPrevented` | 这几个是客户端自己在主进程处理的快捷键，`preventDefault()` 挡不住同一个事件的其它监听（第 4 节实测：后面的监听能读到 `defaultPrevented`） |
| 录制期间注销老板键 | 否则按下当前组合键会直接把窗口隐藏 |
| 主窗口失去焦点、主页面整页跳转或销毁、关闭设置、切换分组时结束录制 | 录制期间老板键是注销的，不能停在这个状态 |
| 只看按下，不看松开 | 松开修饰键时如果更新显示，"不能用"的提示还没看清就被冲掉 |

```mermaid
sequenceDiagram
    autonumber
    participant U as 用户
    participant UI as 设置 modal（App.vue）
    participant M as 主进程 boss-key.ts
    participant S as setSettings（index.ts）

    U->>UI: 点"修改"
    UI->>M: send boss-key:record(true)
    M->>M: 注销老板键，挂 before-input-event
    M-->>UI: boss-key:capture pending('')，显示"请按下组合键"
    U->>M: 按下 ⌃
    M-->>UI: pending('Control')，显示 ⌃…
    U->>M: 按下 ⌃C
    M-->>UI: invalid('Control+C', bossKeyErrorSystem)，红框 + 提示，继续录制
    U->>M: 按下 ⌃⌥L
    M->>M: 结束录制，重新注册原来的组合键
    M-->>UI: done('Control+Alt+L')
    UI->>S: invoke settings:set({ bossKey: { accelerator } })
    S->>M: applyBossKey：注销旧的，注册新的
    S-->>UI: ok，显示 ⌃⌥L
    Note over U,M: 任何时候按 Esc、点"取消"、切到别的应用：cancel，恢复原来的注册
```

| 通道 | 方向 | 载荷 | 调用方 |
| --- | --- | --- | --- |
| `boss-key:record` | 页面 → 主进程（send） | `boolean`：开始 / 结束录制 | `main` |
| `boss-key:capture` | 主进程 → 页面（push） | `{ state: 'pending' \| 'invalid' \| 'done' \| 'cancel', accelerator?, error? }` | 主页面 |

录制只截获发起录制的那个页面（主页面）的按键，结果也只推给它。载荷里的组合键在 `settings:set` 时由主进程再校验一次，页面不能绕过 9.2 的规则。

### 9.4 保存与注册

`settings:set` 改到 `bossKey` 时，主进程先按新设置注册，注册成功才写入设置（`src/main/index.ts` 的 `setSettings()`）：

```mermaid
flowchart TD
    A["settings:set（bossKey 有变化）"] --> B{"applySettingsPatch<br/>9.2 的规则"}
    B -- 不通过 --> E1["返回规则对应的错误，不保存"]
    B -- 通过 --> C{"新设置"}
    C -- 关闭 --> D["注销，保存"]
    C -- "组合键和已注册的相同" --> F["保存"]
    C -- 新组合键 --> G["注销旧的，注册新的"]
    G -- 成功 --> F
    G -- "返回 false（被占用）" --> H["重新注册旧的<br/>返回 bossKeyTaken，不保存"]
    G -- "抛出（格式不对）" --> I["重新注册旧的<br/>返回 settingsErrorBossKey，不保存"]
```

- 启动时注册失败（设置是打开的，但组合键被其它应用占用）：`AppInfo.bossKeyActive` 为 false，设置页在组合键下面显示"组合键被其它应用占用，老板键没有生效"。用户换一个组合键，或关掉再打开开关重试。
- 打开开关时注册失败：返回 `bossKeyTaken`，开关拨回关闭。

### 9.5 设置界面

设置 → 快捷键 → 全局。组合键按平台显示：macOS 用符号（⌃⇧V），Windows / Linux 用 `Ctrl+Shift+V`（Win 键在 Windows 上写 Win，在 Linux 上写 Super）。

```text
平时
┌ 全局（在其它应用里也生效） ─────────────────────────────────────────┐
│ 老板键                                                      [●━━] │
│ 在任何应用里按下都能隐藏 / 显示所有窗口，隐藏时暂停播放，显示后继续        │
├───────────────────────────────────────────────────────────────────┤
│ 组合键                                 [ ⌃⌥L ] [修改] [恢复默认]   │
│ 点"修改"后按下新的组合键，Esc 取消                                    │
├───────────────────────────────────────────────────────────────────┤
│ ▌全局快捷键在所有应用里都生效：客户端运行时，其它应用收不到这个组合键。…   │
└───────────────────────────────────────────────────────────────────┘

录制中（强调色描边）                     按了不能用的组合键（红框，继续录制）
│ 组合键   [ 请按下组合键 ] [取消] │      │ 组合键          [ ⌃C ] [取消] │
│                                │      │ 这是复制、粘贴、退出等常用快捷键，请换一个 │
```

- "恢复默认"只在组合键不是默认值时显示。
- 开关关闭时组合键一行变淡，"修改""恢复默认"不可点。
- 错误提示在组合键下面；没有错误、但启动时注册失败时显示"没有生效"。

### 9.6 兼容

- 默认值和之前一样（打开、Control+Shift+V），已经在用的用户升级后行为不变。
- `bossKey` 是新字段，旧版本的客户端读到会忽略。用增量更新回退到旧版本时，老板键回到固定的 Control+Shift+V。

### 9.7 验证

单元测试见 6.1。真实应用用 `.claude/skills/drive-player-page/scenario-boss-key-settings.mjs`：

```bash
pnpm build:vite
YTDC_PROXY=<代理地址> node .claude/skills/drive-player-page/run.mjs --mode single \
  --scenario .claude/skills/drive-player-page/scenario-boss-key-settings.mjs --shots <截图目录>
```

| 步骤 | 检查 |
| --- | --- |
| 0 | 默认注册 Control+Shift+V |
| 1 | 关闭：注销、写入配置；打开：重新注册 |
| 2 | 改成 `alt+ctrl+k`：保存为 `Control+Alt+K`，新的注册、旧的注销 |
| 3 | `Control+C`、`Shift+K`、`Control+Tab` 分别返回 `bossKeyErrorSystem`、`bossKeyErrorModifier`、`bossKeyErrorApp`，原来的注册不变 |
| 4 | 进程里先注册 `Control+Alt+J`，再设置成它：返回 `bossKeyTaken`，不保存，原来的恢复 |
| 5 | 打开设置 modal：开始录制后老板键注销；Esc 取消后恢复，设置 modal 不会被 Esc 一起关掉；先按 Ctrl+C 被拒绝、继续录制，再按 Ctrl+Alt+L 保存并注册；录制中按缩放快捷键不缩放 |
| 6 | `YTDC_BOSS_REAL_KEY=1` 时用真实的 ⌃⌥L 隐藏、显示 |
| 7 | 恢复默认 |

脚本通过未打包时才有的 `globalThis.__ytdcSetSettings`（和 `settings:set` 是同一个函数）改设置，`__ytdcBossKeyRecord` 开始 / 结束录制，`webContents.sendInputEvent` 发按键。设置 modal 在 closed Shadow DOM 里读不到，界面看 `--shots` 的截图：`boss-settings-idle`、`-recording`、`-rejected`、`-saved`。
