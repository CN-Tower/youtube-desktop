---
name: drive-player-page
description: 后台启动 Tube Desktop，从主界面走真实的视频拦截打开一个视频到播放页（单窗口或多窗口模式），再用场景脚本驱动播放页：按真实键盘快捷键、滚动、改窗口尺寸、测量播放器和注入 UI 的几何、截图，并汇总 main.log 告警。自带剧场模式和右下角小播放器场景（默认模式与剧场模式的右下角小播放器、剧场铺满、X 键、与小窗的切换），主界面 / 播放页页面滚动条下移到 header 以下的验证场景，G 键最大化 / 还原窗口的验证场景（主界面、播放页、悬浮窗、内置浏览器 header 和网页，小窗、全屏、输入框、长按不切换），小窗置顶与"小窗中点回到主页面"后主窗口尺寸的回归场景，以及老板键的验证场景（Ctrl+Shift+V 隐藏 / 显示窗口、隐藏时暂停播放、显示后继续，含主界面 Shorts、被浏览器页盖住时的叠加；设置里的开关、自定义组合键、在设置 modal 里录制组合键），以及手柄方案依赖的输入机制（Gamepad API 是否可用、合成事件与主进程 sendInputEvent 的用户激活、可信按键 / 点击 / 滚轮在播放页上的效果）和手柄操作的假手柄场景（响应页面、焦点导航、弹层、手柄菜单、键鼠共存、设置，连不上 YouTube 时可以用本地夹具页面离线跑）。用于验证或回归播放页的布局和快捷键改动，以及 YouTube 改版后排查播放页的问题。
---

# 驱动播放页验证

## 前提

- 先 `pnpm build:vite`，脚本启动的是 `app/` 下的构建产物。
- 国内网络设 `YTDC_PROXY=<代理地址>`，脚本把环境变量原样传给应用，代理不写进配置。
- `playwright` 是仓库的开发依赖，脚本从仓库的 `node_modules` 加载。
- 某些 Agent / CI 环境设置了 `ELECTRON_RUN_AS_NODE=1`，Electron 会当 Node 跑，启动报 `Process failed to launch!`。先 `unset ELECTRON_RUN_AS_NODE`。

## 用法

在仓库根目录执行：

```bash
YTDC_PROXY=<代理地址> node .claude/skills/drive-player-page/run.mjs --mode single --shots <截图目录>
```

| 参数 | 作用 |
| --- | --- |
| `--url` | 要打开的视频，默认 `https://www.youtube.com/watch?v=dQw4w9WgXcQ`（16:9，有推荐和评论） |
| `--scenario <file>` | 场景模块，导出 `async run(ctx)`，默认同目录的 `scenario-theater.mjs` |
| `--mode <single\|multi>` | 新数据目录写入的窗口模式，默认 `single` |
| `--size <W>x<H>` | 窗口尺寸（DIP），默认 `1200x800`。单窗口模式设主窗口，多窗口模式设播放窗口 |
| `--zoom <percent>` | 缩放比例，必须是设置里的档位（如 125、175，没有 150） |
| `--theme <light\|dark>` | 主界面主题，播放页默认跟随，默认 `light` |
| `--shots <dir>` | 场景里 `shot(name)` 的截图目录 |
| `--data <dir>` | 指定数据目录并保留；不指定时用临时目录，结束后删除 |
| `--settings <json>` | 新数据目录的其它设置项，按 JSON 合并进 `config.json`，如 `'{"adBlock":false}'` |

输出每项一行 `PASS` / `FAIL`（带测量值），最后列出 `main.log` 里的告警，有未通过项时退出码为 1。只看问题时 `| grep -v '^PASS'`。

## 写场景

`run(ctx)` 拿到的 `ctx`：

| 字段 | 说明 |
| --- | --- |
| `app`、`main`、`player` | Playwright 的 ElectronApplication、主页面、播放页 Page。单窗口模式下播放页是主窗口上的 `WebContentsView`，同样出现在 `app.windows()` 里 |
| `check(name, ok, detail)` | 记一项结果 |
| `ev(page, fn, arg)` | `page.evaluate`，出错时返回 `{ error }` 而不是抛出 |
| `sleep(ms)`、`shot(name)`、`setSize(w, h)` | 等待、截图、改窗口尺寸（之后等 1.5s） |
| `opt`、`dataDir` | 命令行参数、数据目录（`logs/main.log` 在这里） |

快捷键用 `player.keyboard.press('x')`，走真实的键盘事件，客户端在 preload 里的捕获监听能收到；`page.evaluate` 跑在页面主世界，读得到 DOM 和计算样式，读不到 preload 里的变量，客户端状态从 `<html>` 的类名判断（如 `ytdc-corner`、`ytdc-mini`）。

## 剧场模式场景

`scenario-theater.mjs` 对应 `specs/2026-12-14-theater-mode.md` 第 7 节。第 9 节在按 S 进入小窗前后按帧采样 `ytdc-mini`、header 可见性和视频是否铺满，确认 header 没有在小窗里露出过、顶部也没有空出页面底色（主进程要先推 `player:state` 再缩放窗口，期间 `shrinking` 让视频 cover 铺满；2026-12 修复的 header 闪现和空白回归）；按 Esc 退出小窗也按帧采样 `ytdc-mini-exiting`，确认页面先隐藏、隐藏覆盖窗口和布局的切换，退出后隐藏类已移除。改了 `src/render/player/theater.ts`、`corner-player.ts`、`player.css` 的剧场和小播放器部分、播放页快捷键之后，单窗口、多窗口各跑一次，再加 `--zoom 125 --theme dark --size 1400x900` 跑一次：

```bash
for mode in single multi; do
  YTDC_PROXY=<代理地址> node .claude/skills/drive-player-page/run.mjs --mode $mode | grep -v '^PASS'
done
```

全部通过时只剩 `全部通过` 和 `main.log` 告警。告警里出现 `[theater]` 说明 X 键转发的 T 键没生效。

## 广告屏蔽场景

`scenario-adblock.mjs` 对应 `specs/2026-12-15-ad-block.md` 第 10.2 节：依次打开 8 个热门视频（冷启动，走 `ytInitialPlayerResponse`），再点一个推荐视频（站内跳转，走 `/youtubei/v1/player`），检查：

- 主页面和播放页的 `JSON.parse` 已被包装、广告位样式已注入；
- 每个视频起播阶段按 250ms 采样，`#movie_player` 没有进入 `ad-showing`；
- 播放器实际拿到的数据（`movie_player.getPlayerResponse()`、`ytInitialPlayerResponse`）里没有 `adPlacements` / `adSlots` / `playerAds` / `adBreakHeartbeatParams`；
- 正片开始播放，并输出起播时间（假缓冲会让它变长）；
- `main.log` 里没有 `[adblock] fallback`（L3 兜底命中说明 L1 漏了）。

同时输出 YouTube 判定的地区（`gl`）、hook 在哪个 hook 点裁剪了什么（主世界 hook 在未打包时 `console.debug`，脚本从 Playwright 的 `console` 事件统计）、页面发出的广告相关请求和被 L4 拦下的请求。

开关打开和关闭（对照）各跑一次：

```bash
YTDC_PROXY=<代理地址> node .claude/skills/drive-player-page/run.mjs \
  --scenario .claude/skills/drive-player-page/scenario-adblock.mjs | grep -v '^  \['
YTDC_PROXY=<代理地址> node .claude/skills/drive-player-page/run.mjs \
  --scenario .claude/skills/drive-player-page/scenario-adblock.mjs --settings '{"adBlock":false}' | grep -v '^  \['
```

对照组只报告不判定。`YTDC_ADBLOCK_VIDEOS`（逗号分隔的视频 ID）换视频，`YTDC_ADBLOCK_SAMPLE_MS` 改每个视频的采样时长（默认 12000）。

### 广告场景的坑

- **对照组看不到广告不代表屏蔽没用**：广告投放按地区和账号，代理出口所在地区可能根本不投前贴片。看对照组的 `adPlacements` / `playerAds` 字段和 `ad-showing` 次数：两者都为 0 时，这一轮只能证明 hook 装上了、没有破坏播放，证明不了能拦住广告。换广告多的地区的出口，或用 `--data` 指向导入过 Cookie 的数据目录再测。
- **只有 `adBreakHeartbeatParams` 不算排了广告**：未登录、没有前贴片时，player 响应里通常也带这个字段。
- **`ad-showing` 采样间隔 250ms**：L3 兜底会立即把广告拖到结尾，短于采样间隔的广告可能采不到，所以同时看 `main.log` 的 `[adblock] fallback`。
- **hook 命中只在未打包时有**：打包后 `debug` 为 false，不输出 `console.debug`。

## 老板键场景

`scenario-boss-key.mjs` 对应 `specs/2026-12-15-boss-key.md` 第 6.2 节：播放中隐藏 → 窗口全部隐藏、视频暂停且不前进；显示 → 窗口恢复、视频继续；用户自己暂停的保持暂停；隐藏期间从别的入口叫回来（显示主窗口并发出 `browser-window-focus`）也恢复；主窗口隐藏到托盘（全部窗口 `hide()` 模拟）时按老板键显示主窗口，再按是正常的隐藏；单窗口模式下浏览器页盖住和老板键叠加，关闭浏览器页后才继续；最后在主界面打开一个 Shorts，检查隐藏时暂停、显示后继续。

```bash
for mode in single multi; do
  YTDC_PROXY=<代理地址> node .claude/skills/drive-player-page/run.mjs --mode $mode \
    --scenario .claude/skills/drive-player-page/scenario-boss-key.mjs | grep -v '^PASS'
done
```

默认不按真实按键：未打包时主进程挂了 `globalThis.__ytdcBossKey`，场景用 `app.evaluate(() => globalThis.__ytdcBossKey())` 切换，直接调用切换函数，不经过全局快捷键。改了 `src/main/boss-key.ts` 的注册或触发逻辑时，在 macOS 上加 `YTDC_BOSS_REAL_KEY=1` 再跑一次，场景改用 `osascript` 发真实的 ⌃⇧V。

### 老板键设置场景

`scenario-boss-key-settings.mjs` 对应 `specs/2026-12-15-boss-key.md` 9.7：开关、改组合键、不能用的组合键的错误原因、被占用时不保存并恢复原来的注册、在设置 modal 里录制（Esc 取消、先被拒绝再录到可用的、录制中按缩放快捷键不缩放）、恢复默认。不需要打开视频的步骤，但沿用 `run.mjs` 的启动流程。

```bash
YTDC_PROXY=<代理地址> node .claude/skills/drive-player-page/run.mjs --mode single \
  --scenario .claude/skills/drive-player-page/scenario-boss-key-settings.mjs --shots <截图目录>
```

- 改设置用未打包时才有的 `globalThis.__ytdcSetSettings`（和 `settings:set` 同一个函数，含"先注册再保存"），录制用 `__ytdcBossKeyRecord(true / false)`（相当于点"修改" / 取消）。
- 按键用主进程的 `webContents.sendInputEvent`：它会经过 `before-input-event`，录制就是在那里截获的。Playwright 的 `page.keyboard` 走 CDP，是否经过 `before-input-event` 没有验证过，测录制用 `sendInputEvent`。
- 打开设置 modal：`bw.webContents.send('settings:open', { tab: 'shortcuts' })`，push 通道就是普通的 IPC 消息。modal 在 closed Shadow DOM 里，`page.evaluate` 读不到里面的节点，界面用 `main.screenshot()` 截图看（`boss-settings-idle` / `-recording` / `-rejected` / `-saved`）。
- "被占用"用同一进程先注册目标组合键来模拟：macOS 上另一个进程注册同一个组合键不会让 `register` 失败（两边都响应），只有同一进程重复注册才返回 false。
- 加 `YTDC_BOSS_REAL_KEY=1` 会再用 `osascript` 发真实的 ⌃⌥L，确认自定义组合键能隐藏、显示。
- 只想验证启动时读配置：`--settings '{"bossKey":{"enabled":false}}'` 或 `'{"bossKey":{"accelerator":"Control+Alt+K"}}'`，在场景里用 `app.evaluate(({ globalShortcut }) => globalShortcut.isRegistered('…'))` 检查。

### 老板键场景的坑

- **真实按键要"辅助功能"权限**：`osascript ... keystroke` 需要终端（或 VS Code）在"系统设置 → 隐私与安全性 → 辅助功能"里有权限，没有时报错退出。
- **全局快捷键同一时间只有一个进程能注册**：已经有一个开发实例在跑时，测试实例注册失败，第 0 步的"已注册"为 `FAIL`，其余步骤用 `__ytdcBossKey` 照常验证。反过来，测试实例跑着时 ⌃⇧V 被它占用，在别的应用里按会隐藏测试实例。
- **"别的入口叫回来"是模拟的**：真实路径是系统激活应用、窗口获得焦点，脚本为了不抢前台，用 `showInactive()` 加手动 `app.emit('browser-window-focus')` 代替。系统激活后确实会发这个事件，`specs/2026-12-15-boss-key.md` 第 4 节有实测。
- **判断在播放要看 `currentTime` 前进**：只看 `paused` 会被 YouTube 起播阶段的状态骗到，场景按 1.5s 内 `currentTime` 是否前进判断。
- **全屏没有覆盖**：全屏会切换桌面空间，影响正在用电脑的人。全屏下的老板键按 `specs/2026-12-15-boss-key.md` 6.3 手工验证。

## 最大化快捷键场景

`scenario-maximize.mjs` 对应 `docs/youtube-desktop.md` 7.16：播放页按 G 最大化、再按还原，长按只切一次；全屏、小窗时不切换（多窗口模式下播放窗口是小窗时，主界面照常生效）；主界面按 G、搜索框里按 G；单窗口模式焦点在悬浮窗里按 G 最大化主窗口，悬浮窗到右边、下边的距离不变；内置浏览器打开 `example.com`，壳页、内容页按 G，内容页焦点在输入框里不切换。改了任何一处的 G 键处理、`toggleMaximize`、小窗或悬浮窗的布局之后，两种模式各跑一次：

```bash
for mode in single multi; do
  YTDC_PROXY=<代理地址> node .claude/skills/drive-player-page/run.mjs --mode $mode \
    --scenario .claude/skills/drive-player-page/scenario-maximize.mjs | grep -v '^PASS'
done
```

- 主页面、播放页用 `page.keyboard`；浏览器页的 G 在主进程 `before-input-event` 里处理，用 `webContents.sendInputEvent` 发键（`keyCode` 写小写 `g`，大写会带上 Shift）。
- **全屏是模拟的**：把宿主窗口的 `isFullScreen` 换成返回 `true`，页面照常发 IPC，看主进程有没有拦下。真的进全屏会切换桌面空间，影响正在用电脑的人；播放器全屏（YouTube 的 F 键）下页面侧的 `document.fullscreenElement` 判断要手工验证。
- 最大化后的 `bounds` 是屏幕可用区域（macOS 去掉菜单栏和 Dock），不同显示器数值不同，场景只看 `isMaximized()`。

## 小窗置顶与回到主页面场景

`scenario-mini-window.mjs` 对应 `docs/youtube-desktop.md` 8.5 / 8.6 / 9.5 / 9.7 第 7 条：按 S 进入小窗后窗口要真的置顶、最小尺寸按视频比例锁定；单窗口小窗里按 A 回主页面，主窗口要恢复进入小窗前的位置和尺寸（不能被变成 1000×640 的最小尺寸，窗口状态记忆也不能被改），再从悬浮窗恢复铺满、点固定 / 取消固定，最后验证从铺满播放页按 A 回主页面时主窗口尺寸不变。改了 `setPinned`、小窗进出、`nudgeMainWindowRepaint` 或窗口状态记忆之后，两种模式各跑一次：

```bash
for mode in single multi; do
  YTDC_PROXY=<代理地址> node .claude/skills/drive-player-page/run.mjs --mode $mode \
    --scenario .claude/skills/drive-player-page/scenario-mini-window.mjs | grep -v '^PASS'
done
```

- 单窗口的场景会用 `run.mjs` 传进来的 `dataDir` 读 `config.json` 的 `windowState.main`，确认记忆的正常尺寸没有被写成最小尺寸；要保留结果就加 `--data`。
- **Windows 置顶层级（Electron 45.6.1，2026-12-20 在 Windows 11 上实测）**：`win.setAlwaysOnTop(true, 'floating')`（也是不传 level 的默认）在 Windows 上反而会让窗口丢掉 `WS_EX_TOPMOST`——`floating` / `torn-off-menu` / `modal-panel` / `main-menu` / `status` 会被当成"排在任务栏后面"（`NativeWindowViews::MoveBehindTaskBarIfNeeded`），置顶变成排在普通窗口后面。Windows 要传 `'normal'`（z-order 仍是 `kFloatingWindow`，只是不套那一档处理）。`browserWindow.evaluate(bw => bw.isAlwaysOnTop())` 在 Windows 上读的就是真实的 `WS_EX_TOPMOST`（Electron 的 `DesktopWindowTreeHostWin::GetZOrderLevel` 读 `HWNDMessageHandler::IsAlwaysOnTop`），场景直接用它判断；用 Win32 `GetWindowLong(GWL_EXSTYLE)` 查到的结果一致。
- **小窗中按 A 的时序**：单窗口 `goMain()` 先调 `yieldFront()`（`exitMini()` 是异步的），紧接着 `coverMain(false)` 会触发 `nudgeMainWindowRepaint()`。这个 1px 重绘兜底的 60ms 定时器如果还按小窗尺寸还原，就会和退出小窗的恢复打架：Windows 会把主窗口夹到 1000×640 并写进窗口状态记忆（2026-12 的 bug）。修复后只有当前内容区仍是它自己加过 1px 的时候才还原；场景里的"回主页面后主窗口恢复原尺寸"和"2s 后仍然正常"两项就是盯这个回归。

## 页面滚动条场景

`scenario-scrollbar.mjs` 对应 `specs/2026-12-14-scrollbar-below-header.md` 第 6.2 节。所有平台（macOS / Windows / Linux）现在都统一使用经典滚动条，macOS 上直接跑：

```bash
YTDC_PROXY=<代理地址> \
  node .claude/skills/drive-player-page/run.mjs \
  --mode single --scenario .claude/skills/drive-player-page/scenario-scrollbar.mjs \
  --shots /tmp/scrollbar-shots
```

场景检查主界面 64px / 播放页 48px header、`clientWidth` 比 `innerWidth` 少 16px、两页可滚动，并截 `main-top` / `main-scroll` / `player-top` / `player-scroll` / `player-theater` / `player-fullscreen` / `player-mini`。截图前会把页面滚回顶部，thumb 上沿才是 64 / 48。thumb 的可见上沿用同目录的 Python 脚本量（PIL 环境）：

```bash
python3 .claude/skills/drive-player-page/check-scrollbar-pixels.py /tmp/scrollbar-shots/main-top.png --scale 2 --expect-top 64
python3 .claude/skills/drive-player-page/check-scrollbar-pixels.py /tmp/scrollbar-shots/player-top.png --scale 2 --expect-top 48
```

`--scale` 是截图相对 CSS px 的倍率：Retina 默认 2，Windows 100% 用 1。改 `main.css` / `player.css` 的轨道偏移、header 高度、主题底色之后重新跑一遍；只改了滚动条颜色时看截图即可。

### 滚动条的坑

- **YouTube 页面实际使用 `body::-webkit-scrollbar-*`**，不是 `html`。`html` 上的 track margin 规则能查到但画面不生效；`body` 和 `html` 两套都要写（本地启动页 / 错误页走 `html`）。
- **`::-webkit-scrollbar-*` 不解析 `var()`**：偏移写成 CSS 变量时计算值能拿到，但 thumb 不动。用字面量，改 header 高度时同步改 CSS。
- **必须先覆盖 `html { scrollbar-color }`**：YouTube 设了 `scrollbar-color`，不覆盖的话 Chromium 用系统滚动条，`::-webkit-scrollbar-track` 的 margin 不生效。
- **thumb 上沿已经和轨道顶部对齐**：YouTube 的 thumb 自带上下 4px 透明边框，`scrollbar.css` 已把上下边框改成 0，主界面可见上沿是 64、播放页是 48（左右 4px 保留，thumb 仍居中）。不要为了消除"和 header 的缝"再调轨道 margin。
- **macOS 现在也是经典滚动条**：`scrollbar.css` 覆盖了 YouTube 的 `scrollbar-color`，覆盖式滚动条被换成常驻的 16px 经典滚动条。页面会窄 16px、固定右侧元素左移，不需要滚动的页面会留一条空轨道；这是方案 3.3 明确接受的代价。
- **缩放会改变截图倍率**：`--zoom 125` 时截图和 CSS px 不再简单 2 倍；先用几何检查，像素核对另算 `--scale`。
- **播放页场景的右边缘用 `clientWidth`**：经典滚动条下 `position: fixed; right: 24px` 相对 `clientWidth`，不是 `innerWidth`；`scenario-theater.mjs` 已改成 `cw`（CSS `40vw` 仍按 `innerWidth`）。

## 手柄输入机制场景

`scenario-gamepad-input.mjs` 对应 `specs/2026-12-17-gamepad.md` 3.1，不需要真实手柄。它检查手柄方案依赖的几条事实：`navigator.getGamepads()` 在主页面、播放页可用（不需要会话权限）；页面里派发的 `keydown`、`element.click()` 不产生用户激活，这时 `requestFullscreen()` 被拒；主进程 `sendInputEvent` 的按键和点击产生用户激活；k、j、l、← / →、↑ / ↓（焦点在 `body` 和 `#movie_player` 两种情况）、点击播放按钮、`mouseWheel` 在播放页上的效果；首页卡片里有哪些可点元素。YouTube 改了快捷键、Electron 升级之后，或手柄功能的可信输入出问题时跑一次：

```bash
YTDC_PROXY=<代理地址> node .claude/skills/drive-player-page/run.mjs --mode single \
  --scenario .claude/skills/drive-player-page/scenario-gamepad-input.mjs | grep -v '^PASS'
```

### 手柄场景的坑

- **测用户激活不能用 `page.evaluate`**：Playwright 的 `evaluate` 走 CDP，执行时带用户手势，调用一次页面就获得临时激活（约 5s），之后测什么都是 `isActive: true`。场景先等 6.5s 让启动阶段的激活过期，之后全部在主进程用 `webContents.executeJavaScript(code)` 读，它的 `userGesture` 默认是 false。
- **`sendInputEvent` 的坐标是 DIP**：页面量到的是 CSS px，要乘以 `wc.getZoomFactor()`。
- **`mouseWheel` 前先 `mouseMove`**：紧接在一次点击之后直接发 `mouseWheel`，有一次页面没有滚动；先 `mouseMove` 到同一位置再发就稳定了。`deltaY` 为负表示向下滚。
- **↑ / ↓ 要焦点在播放器上才调音量**：焦点在 `body` 时 YouTube 把它们当作页面滚动（40px）。← / → 在 `body` 上也能快退快进。
- **场景不会真的进全屏**：没有激活时 `requestFullscreen()` 被拒，万一成功了会立刻 `exitFullscreen()`，但 macOS 上仍会切一下桌面空间。


## 手柄操作场景

`scenario-gamepad.mjs` 对应 `specs/2026-12-17-gamepad.md` 16.2，用假手柄驱动，不需要真实手柄：播放页的 X / LT / RT / LB 发出可信按键（带用户激活）、按住重复、手柄菜单和"小窗播放"、小窗里 B 退出；选择键切换页面且按住只切一次；主界面网格里上下左右、第一列进左侧菜单；动鼠标后焦点框隐藏、再按回到原目标；X 打开卡片菜单、B 关闭后回到卡片；设置 modal 里移动、RB 换分组、B 关闭；A 打开卡片的视频；失去前台、关闭开关后没有页面响应；确认键对调；内置浏览器里 ↓ 滚动网页、← / → 在 header 按钮间移动、B 回到主界面；`main.log` 里没有 `[gamepad] rejected`。

接真实 YouTube（需要代理）：

```bash
for mode in single multi; do
  YTDC_PROXY=<代理地址> node .claude/skills/drive-player-page/run.mjs --mode $mode \
    --scenario .claude/skills/drive-player-page/scenario-gamepad.mjs | grep -v '^PASS'
done
```

连不上 YouTube 时用同目录的 `gamepad-fixture.mjs`：它用 Playwright 的 `context.route` 把 `https://www.youtube.com/**` 和 `https://example.com/**` 换成本地夹具页面（网格、左侧菜单、卡片的更多操作弹层、播放器、长网页），再跑同一个场景。夹具只模仿 `SEL` 里的结构，验证的是客户端自己的逻辑；YouTube 改版后选择器还命不命中，要接真实 YouTube 跑。

```bash
for mode in single multi; do node .claude/skills/drive-player-page/gamepad-fixture.mjs --mode $mode | grep -v '^PASS'; done
node .claude/skills/drive-player-page/gamepad-fixture.mjs --mode single --zoom 125 --size 1500x950 | grep -v '^PASS'
```

- **假手柄**：未打包时主进程挂了 `globalThis.__ytdcGamepad({ buttons, axes })`（按钮序号按标准布局，0 是 A、9 是菜单键、12~15 是十字键；传 `null` 为断开），状态发给全部页面，响应页面把它当作一个标准手柄。一次"按键"是两次调用：按下的状态、等 60ms、全松开。间隔太短（同一帧内）时页面可能一帧都没读到按下。
- **前台窗口是模拟的**：`YTDC_INACTIVE` 的窗口不抢前台，`getFocusedWindow()` 为空，没有页面响应。场景用 `__ytdcGamepadFocus('main' | 'player' | 'browser' | null)` 指定"前台窗口"（单窗口模式三个页面都在主窗口上，传 `main`），`undefined` 恢复真实焦点；`__ytdcGamepadResponder()` 返回当前响应页面的角色。多窗口模式切换页面后要自己把"前台"换到新窗口，真实使用时由系统焦点决定。
- **焦点框的判断**：`#ytdc-gamepad-ring` 在 light DOM 里，`page.evaluate` 能读到位置；框紧贴目标外沿，比目标大一个边框宽度（3px），场景按计算样式里的边框宽度换算。目标在设置 modal、手柄菜单（closed Shadow DOM）里时只能用 `elementFromPoint` 看命中的宿主元素。
- **页面里的按键记录**：场景在播放页主世界挂 `keydown` 监听，看手柄发出的是不是可信按键、有没有用户激活。`page.evaluate` 本身会给页面临时激活（3.1 的坑），所以"带用户激活"这一项要和 `scenario-gamepad-input.mjs` 的主进程测量一起看。
- **夹具里的 `k 键没有切换播放状态` 告警是正常的**：夹具的播放器没有 YouTube 的快捷键处理。接真实 YouTube 时出现这条告警才说明 YouTube 改了快捷键。
- **真实手柄、进全屏要手工验证**：设备布局、主页键、悬停残留、Shorts 上的 ↑ / ↓、`>` / `<` 的写法是方案 3.2 的 M0 项。Y 进全屏会切换桌面空间，场景不测。

## 已知的坑

- **Playwright 的 `_electron.launch` 自带反节流参数**：它会给应用加 `disable-backgrounding-occluded-windows`、`disable-renderer-backgrounding` 和一长串 `disable-features`。所以"窗口被别的程序窗口盖住后渲染停在半路"这类问题在 Playwright 驱动的实例里复现不出来，`app.commandLine` 里能看到这些开关不是应用加的。要验证遮挡相关行为，直接 `electron .` 启动（带 `YTDC_DEBUG_PORT=<port>`），再用 `chromium.connectOverCDP('http://127.0.0.1:<port>')` 连上去操作；2026-12 排查 Windows 主页面半渲染时就是这样确认的。
- **Esc 会退出 YouTube 的剧场模式**（2026-12 实测）。场景里关 YouTube 菜单不要按 Esc，点页面空白处。
- **合成按键要派发在元素上**：YouTube 的快捷键监听挂在元素上，`document.dispatchEvent` 收不到；派发在 `body`、`ytd-app`、`#movie_player` 上都行。YouTube 不调用 `preventDefault()`，不能用返回值判断是否生效，要等一帧后看 `ytd-watch-flexy` 的 `theater` 属性。
- **单窗口模式主窗口最小 1000×640**，`setSize` 更小也只到这个尺寸；测窄窗口用多窗口模式（播放窗口最小 640×400）。以场景里量到的 `innerWidth` / `innerHeight` 为准。
- **`elementFromPoint` 查遮挡**：`position: fixed` 的元素在祖先的层叠上下文里，`z-index` 再高也可能被页面内容盖住，几何正确不代表看得见、点得到。验证浮层要同时查命中元素。
- **多窗口模式偶尔拿不到推荐视频链接**（推荐列表还没加载），对应项输出 `SKIP`，不算失败。
- **`[nav] fallback will-navigate hit (main → video)` 告警是脚本自己造成的**：脚本在主页面用 `location.href` 整页跳转到视频，绕过了站内路由 hook，由主进程兜底分流。
- **打开下一个视频不保留剧场模式**：`syncPlayerSession()` 会清掉播放页分区的 `wide` Cookie（`specs/2026-12-14-theater-mode.md` 8.1）。场景只在同一个播放页里测。
