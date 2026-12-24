# YouTube Desktop 架构文档

| 项目 | 内容 |
| --- | --- |
| 适用代码 | 2026-12-17 的 `master`（`34765f1` 及之后未提交的改动，含视频下载） |
| 读者 | 参与开发、评审和维护本项目的工程师 |
| 与技术方案的关系 | [youtube-desktop.md](youtube-desktop.md) 记录需求、选型理由、实测结论和逐项细节。本文只讲**当前实现的结构**：有哪些部件、怎样协作、改动时从哪里入手。文中"方案 7.8"指技术方案的第 7.8 节 |
| 技术栈 | Electron 45.6.1 · TypeScript 6.0 · electron-vite 6（Vite 8 / rolldown）· Vue 3.5 · electron-store 12 · electron-log 5 · electron-updater 6 · electron-builder 26 · Playwright 1.65 |

---

## 1. 概述

YouTube Desktop 是 YouTube 网页的桌面客户端。页面内容全部来自 `https://www.youtube.com`，客户端不打包任何页面代码，只负责三件事：

- **窗口编排**：主窗口用于浏览，播放页用于播放，站外链接进内置浏览器，Google 登录进独立登录窗口。播放页和内置浏览器支持多窗口、单窗口两种承载方式。
- **页面增强**：通过 preload 向 YouTube 页面注入客户端 UI，包括 header 适配、导航按钮、设置 modal、Windows 三键、播放页 header、小窗和悬浮窗；默认屏蔽广告（5.5）。
- **会话与系统集成**：分区与 Cookie、代理、主题、语言、缩放、托盘、开机自启、日志和更新。
- **视频下载**：yt-dlp 子进程下载、FFmpeg 合并，两者作为组件在首次使用时直接从上游（GitHub Release、ffmpeg.martin-riedl.de）下载，按上游的 SHA-256 校验，yt-dlp 自动跟随上游最新版；下载好的视频在主页面上的下载管理 modal 里管理，在播放页里播放（6.9、6.10，[specs/2026-12-17-download-videos.md](../specs/2026-12-17-download-videos.md)）。

### 1.1 架构原则

| 原则 | 落地方式 |
| --- | --- |
| 远程页面直接加载，UI 靠注入 | `BrowserWindow.loadURL` / `WebContentsView` 承载 youtube.com。客户端 UI 由 `src/render` 生成，打进 preload，用 DOM API 创建 |
| DOM 适配只放在一处 | YouTube 的选择器、样式覆盖、事件 hook 都在 `src/render/`。主进程原则上不读 YouTube DOM，例外见第 15 节 |
| 远程页面不可信 | `contextIsolation` + `sandbox`，不向主世界暴露 API。IPC 按角色、frame 和 URL 三重校验，带 URL 的载荷在主进程再分类一次 |
| 逻辑窗口与承载方式分离 | `PlayerHost` / `BrowserHost` 对外提供同一组操作，内部按窗口模式选择独立窗口或主窗口上的视图。切换模式时销毁重建，不迁移 webContents |
| 单一契约来源 | IPC 通道、载荷和调用方角色定义在 `src/shared/ipc.ts`；URL 分类在 `src/shared/urls.ts`；设置结构和校验在 `src/shared/settings.ts`。主进程、preload、render 共用这三份定义 |
| 多层兜底，命中留痕 | 视频拦截、导航分流都有"页面层 → 主进程事件层"多道防线，兜底层每次命中都写日志，作为 YouTube 改版的信号 |

---

## 2. 系统上下文

```mermaid
flowchart LR
    user(["用户"])
    app["YouTube Desktop<br/>Electron 客户端"]
    yt["www.youtube.com<br/>页面、视频流"]
    google["accounts.google.com<br/>Google 登录"]
    ext["站外网站<br/>条款、帮助、外链"]
    os["操作系统<br/>菜单栏 / 托盘、登录项、系统代理、默认浏览器"]
    upd["更新源<br/>（未配置）"]

    user --> app
    app -->|"主窗口、播放页"| yt
    app -->|"登录窗口"| google
    app -->|"内置浏览器"| ext
    app -->|"托盘、开机自启、mailto、在默认浏览器打开"| os
    app -.->|"electron-updater"| upd
```

外部依赖都是 YouTube 的**非公开实现**：`yt-navigate` 事件结构、DOM 结构和选择器、CSS 变量、`PREF` Cookie 字段。它们没有兼容承诺，是本项目最主要的变更来源（第 15 节）。

---

## 3. 运行时架构

### 3.1 进程与 webContents

```mermaid
flowchart TB
    subgraph MainProc["主进程（Node.js，ESM：app/main/index.js）"]
        direction TB
        Entry["index.ts<br/>组合根：生命周期、IPC 注册、设置联动"]
        Router["ipc-router<br/>角色登记、调用方校验、push"]
        Guard["nav-guard<br/>will-navigate / will-redirect / window.open 分流"]
        PM["PlayerManager<br/>Multi / SingleWindowHost"]
        BM["BrowserManager<br/>BrowserHost"]
        MW["main-window<br/>主窗口、启动页、网络错误页"]
        LW["login-window"]
        Svc["settings · store · theme · zoom · session<br/>player-session · updater · tray · menu · log"]
        DL["download/<br/>DownloadService · 组件 · 下载记录 · ytdc-media"]
    end

    subgraph R1["主页面 role=main"]
        MainPage["youtube.com 或 offline.html<br/>preload：main.cjs"]
    end
    subgraph R2["播放页 role=player"]
        PlayerPage["youtube.com/watch 等<br/>preload：player.cjs"]
    end
    subgraph R3["内置浏览器"]
        Shell["壳页 browser.html<br/>preload：browser.cjs，role=browser"]
        Content["站外网页<br/>无 preload，WebGL 关闭"]
    end
    subgraph R4["辅助页面"]
        Login["登录窗口<br/>无 preload"]
        Loading["加载图 loading.html<br/>无 preload"]
    end
    subgraph R5["子进程"]
        YTDLP["yt-dlp（onedir）<br/>ffmpeg · Electron 以 Node 模式运行"]
    end

    MainPage <-->|"jsb / IPC"| Router
    PlayerPage <-->|"jsb / IPC"| Router
    Shell <-->|"jsb / IPC"| Router
    Router --> Entry
    Entry --> PM
    Entry --> BM
    Entry --> MW
    Entry --> Svc
    Guard -.-> MainPage
    Guard -.-> PlayerPage
    PM --> PlayerPage
    PM --> Loading
    BM --> Shell
    BM --> Content
    MW --> MainPage
    LW --> Login
    Entry --> DL
    DL --> YTDLP
    DL -.->|"ytdc-media（播放页分区）"| PlayerPage
```

| webContents | 承载 | 加载内容 | preload | 分区 | IPC 角色 |
| --- | --- | --- | --- | --- | --- |
| 主页面 | 主窗口 `BrowserWindow` | youtube.com；启动页、网络错误页为 `resources/offline.html`（下载管理是主页面上的 modal，不是单独的页面） | `main.cjs` | `persist:youtube` | `main` |
| 播放页 | 多窗口：播放窗口；单窗口：主窗口上的 `WebContentsView` | `/watch`、`/live`、`/shorts`；已下载的视频为本地播放页 `resources/local-player.html?id=<记录 ID>` | `player.cjs` | `persist:youtube-player` | `player` |
| 浏览器壳页 | 多窗口：浏览器窗口；单窗口：主窗口上的 `WebContentsView` | `resources/browser.html`（48px header） | `browser.cjs` | `persist:youtube` | `browser` |
| 浏览器内容 | `WebContentsView`，位于壳页 header 下方 | 站外 http(s) 页面 | 无 | `persist:youtube` | 不登记，不能调用 IPC |
| 登录窗口 | `BrowserWindow`，系统标题栏 | `accounts.google.*` 等登录页 | 无 | `persist:youtube` | 不登记 |
| 加载图 | `WebContentsView`，盖在播放页 / 浏览器内容上 | `resources/loading.html` | 无 | 默认分区 | 不登记 |

yt-dlp 不是 webContents，是主进程启动的子进程（每个下载任务一个，`src/main/download/runner.ts`），它再启动 ffmpeg 和 JS 运行时（客户端自己的可执行文件加 `ELECTRON_RUN_AS_NODE=1`，6.9）。

所有承载远程页面的 webContents 都使用 `contextIsolation: true`、`sandbox: true`、`nodeIntegration: false`、`webSecurity: true`（`src/main/windows/web-preferences.ts`）。主页面开启后台节流；播放页和浏览器关闭节流，被遮住或隐藏时仍保持渲染，切换小窗和悬浮窗时才不会白屏。

### 3.2 两种窗口模式下的视图组成

默认是单窗口模式（`DEFAULT_SETTINGS.windowMode = 'single'`），用户可以在设置中切换，选择会被记住。

```mermaid
flowchart LR
    subgraph Multi["多窗口模式"]
        direction TB
        W1["主窗口<br/>主页面"]
        W2["播放窗口<br/>播放页 + 加载图视图"]
        W3["浏览器窗口<br/>壳页 + 内容视图 + 加载图视图"]
    end
    subgraph Single["单窗口模式：全部挂在主窗口上"]
        direction TB
        S0["主页面（窗口自身的 webContents）"]
        S1["播放视图：铺满，或右下角 368×207 悬浮窗"]
        S2["浏览器壳页视图 + 内容视图"]
        S3["加载图视图"]
        S0 --- S1 --- S2 --- S3
    end
```

单窗口模式下，视图按添加顺序叠放，后加的在上层。播放视图或浏览器视图盖住主页面时，主进程推送 `main:covered(true)`：主页面清掉拖拽区域，关闭后台节流。视图移除后，主进程主动重绘窗口（`nudgeMainWindowRepaint`），绕开 macOS 合成器残留黑帧的问题（方案 9.7、17.8）。

---

## 4. 代码结构

### 4.1 分层与依赖规则

```mermaid
flowchart BT
    Shared["src/shared<br/>ipc · urls · settings · i18n · download · components<br/>纯 TS，不依赖 Electron 和 DOM"]
    Main["src/main<br/>主进程"]
    Preload["src/preload<br/>只组装 jsb，再调用 startXxxPage"]
    Render["src/render<br/>页面代码：DOM 适配、注入 UI、Vue 设置 modal"]
    Main --> Shared
    Preload --> Shared
    Preload --> Render
    Render --> Shared
```

| 规则 | 原因 |
| --- | --- |
| `src/render` 不 import `electron`，只通过 `render/shared/jsb.ts` 声明的 `Jsb` 接口和主进程交互 | sandbox 下 preload 不能加载本地模块，页面代码要和 preload 一起打成单文件；jsb 接口也让页面代码不依赖 Electron 细节 |
| `src/preload` 只有入口和 `jsb.ts`（`send` / `invoke` / `on` / `log` / `insertCSS` / `executeInMainWorld`） | preload 是安全边界，越薄越好审查 |
| 主进程模块不读 YouTube DOM | YouTube 改版时，改动集中在 `src/render` |
| `src/shared` 只做纯计算 | 主进程、preload、单元测试都能直接使用 |

### 4.2 模块地图

**主进程入口 `src/index.ts`**：构建时只去掉类型、生成 `app/index.js`（`package.json` 的 `main`），决定加载安装包的 `app/main/index.js` 还是增量包（[updater-patch.md](updater-patch.md)）。

**主进程 `src/main/`**

| 模块 | 职责 |
| --- | --- |
| `index.ts` | 组合根。负责启动顺序、单实例、应用生命周期、全部 IPC handler 注册、设置变更联动、启动参数分流 |
| `ipc-router.ts` | webContents 角色登记（`registerContents`）、调用方校验、`onSend` / `onInvoke` / `push`、窗口状态广播 |
| `nav-guard.ts` | 给主页面和播放页挂 `will-navigate`、`will-redirect`、`setWindowOpenHandler`，按 URL 分类分流；`openExternal` 协议白名单 |
| `windows/main-window.ts` | 主窗口创建、启动页 → YouTube 的加载流程、网络错误页、主窗口兜底拦截、`setMainCovered`；Windows / Linux 上主页面的 Ctrl+Shift+J（打开下载管理） |
| `windows/player-host.ts` | `PlayerHost`（抽象）、`MultiWindowHost`、`SingleWindowHost`、`PlayerManager`（窗口模式切换） |
| `windows/browser-host.ts` | `BrowserHost`（两种模式都在一个类里分支实现）、`BrowserManager` |
| `windows/login-window.ts` | Google 登录窗口、登录完成判定、被拒绝时的兜底选项 |
| `devtools.ts` | 开发模式：启动时读取、开发者工具快捷键和菜单项（方案 17.10） |
| `boss-key.ts` | 老板键：按设置注册全局快捷键（默认 `Control+Shift+V`，可关闭、可自定义），隐藏 / 显示窗口，通知页面暂停 / 继续播放，设置页录制组合键（6.8，[specs/2026-12-15-boss-key.md](../specs/2026-12-15-boss-key.md)） |
| `gamepad.ts` | 手柄：算出唯一的响应页面（前台窗口里最上面显示的页面）并推送 `gamepad:state`，校验 `gamepad:input` 后用 `sendInputEvent` 发可信输入（6.11，[specs/2026-12-17-gamepad.md](../specs/2026-12-17-gamepad.md)） |
| `adblock.ts` | 广告屏蔽的网络层：两个 YouTube 分区的 `webRequest.onBeforeRequest`，只拦 `main`、`player` 角色发出的广告上报（5.5） |
| `analytics.ts` | 使用统计：隐藏的 GTM 页面（独立分区、虚构的 https 来源）、事件缓存与上报（[ga-analytics.md](ga-analytics.md)） |
| `download/index.ts` | 视频下载的 `DownloadService`：任务队列、并发、去重、磁盘空间检查、进度推送节流、防休眠、系统通知、退出确认；`registerDownloadIpc()` 注册全部下载通道（6.9） |
| `download/runner.ts` | `ProcessRun`：参数数组 spawn（不经过 shell）、按行解析 stdout / stderr、保留 stderr 最后 50 行、超时、结束进程树 |
| `download/probe.ts` | `yt-dlp -J` 探测，按视频 ID 缓存 10 分钟，60s 超时，机器人验证时重试一次 |
| `download/components.ts` | `ComponentManager`：从上游解析版本（重定向地址）、下载并按上游校验文件比对 SHA-256、解压、自检、版本目录切换、yt-dlp 定时检查更新；记录失败原因（`ComponentsState.failure`）、手动下载入口和从本地 zip 校验安装（[components.md](components.md)） |
| `download/transfer.ts` | 组件文件的传输层（不依赖 Electron）：按期望 SHA-256 命名的 `.part`、HTTP Range 续传（200 从头写、206 校验 `Content-Range`、416 本地校验）、60s 空闲超时、自动重试、完整下载后的 SHA-256 校验（`tests/unit/transfer.spec.ts`） |
| `download/runtime.ts` | yt-dlp 的 JS 运行时路径（macOS 用 `<App> Helper`）、子进程环境变量 |
| `download/cookies.ts` | "下载时使用登录信息"：导出 youtube.com 域的 Cookie 到临时文件（0600），任务结束删除，启动时清理残留 |
| `download/library.ts` | 下载记录 `downloads.json`（校验、合并写入、退出前同步写）、文件是否还在、缩略图缩放与缓存 |
| `download/media-protocol.ts` | `ytdc-media` 协议：令牌（绑定 webContents）、Range、扩展名白名单，只注册在播放页分区（6.10） |
| `download/pages.ts` | 本地播放页的地址（生成、解析）和 `allowLocalPage` 登记 |
| `account/` | 账号：登录状态、浏览器登录（本机 Chromium 内核浏览器 + DevTools 读 Cookie）、手动导入 Cookie、写入前验证、退出登录（方案 17.9） |
| `windows/loading-view.ts` | 加载图视图（15s 超时自动收起） |
| `windows/window-state.ts` | 位置、尺寸、最大化记忆（主窗口 / 播放窗口 / 浏览器窗口 / 小窗），500ms 防抖写入，恢复时校验屏幕可见性 |
| `windows/traffic-light.ts` | macOS 交通灯位置常量（区分 macOS 26+ 的大按钮）与显示切换 |
| `windows/web-preferences.ts` | 按角色生成 `webPreferences`，通过 `additionalArguments` 传平台、交通灯宽度；主题、语言、缩放、广告屏蔽由 preload 在页面加载时通过同步通道读取 |
| `session.ts` | 两个分区的权限、代理、Accept-Language、UA |
| `player-session.ts` · `cookies.ts` | 主分区 Cookie 复制到播放页分区；Cookie 写回（区分 hostOnly） |
| `settings.ts` · `store.ts` | 设置读写、校验、迁移、变更通知；electron-store 封装 |
| `theme.ts` | 主界面 / 播放页主题解析、`PREF.f6` 写回、窗口底色 |
| `zoom.ts` | 全局缩放比例、快捷键、最小尺寸和交通灯换算 |
| `update/` | 增量更新：拉取 update.json、命中规则、下载校验（[updater-patch.md](updater-patch.md)）；`archive.ts` 的 `extractZip`（整包）、`extractEntries`（流式取出指定文件）也给下载组件解压用 |
| `menu.ts` · `tray.ts` · `autostart.ts` · `updater.ts` · `log.ts` · `env.ts` · `app-state.ts` | 应用菜单（仅 macOS）、托盘、开机自启、全量更新（[updater-app.md](updater-app.md)）、日志、环境开关、进程级状态 |

**共享 `src/shared/`**：除了 `ipc`、`urls`、`settings`、`i18n`，手柄的纯函数在 `gamepad.ts`（逻辑按钮、摇杆和扳机阈值、按键状态机 `PadTracker`、页面 × 场景 → 动作的映射表、可信按键白名单 `GAMEPAD_KEYS`、`gamepad:input` 载荷校验）和 `spatial-nav.ts`（方向选择 `pickNext`），`window-switch.ts` 的 `frontRole` 是单窗口模式下最上面显示的页面（B / Ctrl+Tab 和手柄共用）；下载功能的纯函数在 `download.ts`（下载地址规范化、yt-dlp 参数、输出解析与进度、错误分类、代理转换、Cookie 序列化、格式汇总、Range、下载管理的筛选排序、画质标签、续播位置、下载记录校验）、`components.ts`（组件来源表、重定向地址和校验文件的解析、手动下载入口 `componentDownloadHints`、组件状态和失败原因 `ComponentsFailure`）、`download-text.ts`（错误码、画质、阶段对应的词表 key）。

**preload `src/preload/`**：`main.ts`、`player.ts`、`browser.ts` 各三行。调用 `installJsb(createJsb(role))` 后，再调用对应的 `startMainPage` / `startPlayerPage` / `startBrowserPage`。全部在顶层同步执行，主世界 hook 才能抢在 YouTube 脚本之前安装。

**页面代码 `src/render/`**

| 目录 | 内容 |
| --- | --- |
| `main/` | 主页面：注入流程（`index.ts`，也创建设置 modal 和下载管理 modal）、masthead 让位与六个按钮（第六个是下载管理）、首页网格列数（正式网格和视频栏目的主世界 hook、加载骨架的列数、隔离世界核对）、视频拦截（隔离世界部分）、禁止播放、右下角悬浮按钮、左下角版本号与更新后的提示、Shorts 入口、启动页 / 错误页逻辑 |
| `player/` | 播放页：`shell.ts` 是和页面内容无关的部分（状态、header、悬浮条、小窗 / 悬浮窗布局与握手、startPaused、covered / hidden 暂停、客户端快捷键），参数是媒体适配器；`index.ts` 是 YouTube 播放页（隐藏 masthead、站内跳转分流、标题同步、回到顶部、剧场模式、右下角小播放器、广告兜底 `ad-fallback.ts`）；`local.ts` 是本地播放页（6.10） |
| `download/` | 下载的注入 UI：播放页 header 的下载按钮和画质弹层（`player-button.ts`、`PlayerPopover.vue`）、主界面 header 下载按钮上的进度环（`main-button.ts`）、共用的任务行、缩略图、进度环、格式化、任务和组件状态（`store.ts`）、closed Shadow DOM 挂载（`shadow.ts`） |
| `downloads/` | 下载管理 modal（`createDownloadsModal()`，Vue，和设置 modal 一样挂在主页面的 closed Shadow DOM 里）：搜索、筛选、排序、下载中的任务、已下载的卡片网格（标题右侧"全部删除"：删掉当前列表里的全部，跟随搜索和筛选，按钮下方弹出确认，`download:delete-files`）、更多菜单、删除确认；底部是保存位置和右侧的"下载设置"（关掉下载管理，打开设置的"下载"分组） |
| `browser/` | 内置浏览器壳页的 header |
| `gamepad/` | 手柄（6.11）：`index.ts` 读手柄、分发动作、和键鼠共存；`layers.ts` 导航层（手柄菜单、设置 / 下载管理 modal、YouTube 弹层、页面）；`targets.ts` 候选目标；`scroll.ts`、`ring.ts`（焦点框）、`menu.ts`（手柄菜单，closed Shadow DOM）；`main.ts` / `player.ts` / `browser.ts` 是各页面的场景和动作 |
| `settings/` | Vue 3 设置 modal，挂在 closed Shadow DOM 里，分为通用、外观、网络、下载、账号、快捷键、开发、关于 |
| `shared/` | `jsb` 代理、主世界 hook（导航、广告裁剪 `adblock-main-world.ts`）、按原因暂停 / 继续播放（`playback-hold.ts`：被浏览器页盖住、老板键）、DOM 工具（不用 `innerHTML`）、选择器、图标、主题监听、i18n、Windows 三键、缩放变量、样式（`?inline` 导入，含首页加载骨架的列数覆盖 `css/home-grid.css`、广告位隐藏 `css/adblock.css`） |

注入的类名和 ID 统一用 `ytdc-` 前缀，避免和 YouTube 自己的 `ytd-` 前缀冲突。

---

## 5. 核心机制

### 5.1 承载抽象

```mermaid
classDiagram
    class PlayerManager {
        -host: PlayerHost
        -switching: boolean
        +current: PlayerHost
        +switchMode(mode) ModeSwitchResult
        +restoreAfterBrowser()
        +onSwitching(fn)
    }
    class PlayerHost {
        <<abstract>>
        +mode: WindowMode
        +state: PlayerState
        +open(url, opts)*
        +goMain()*
        +closePage()*
        +handleWindowClose()*
        +onMainWindowClose()* boolean
        +destroy()*
        +togglePin()
        +enterMini()
        +exitMini()
        +setVideoRatio(ratio)
        +readResume() ResumeInfo
        +reloadForTheme()
    }
    class MultiWindowHost {
        -win: BrowserWindow
        -loading: LoadingView
    }
    class SingleWindowHost {
        -view: WebContentsView
        -loading: LoadingView
        -floatPos
        +restore()
        +floatDrag(phase)
        +floatExitReady()
        +layout()
    }
    class BrowserManager {
        -host: BrowserHost
        +open(url, reason)
        +switchMode(mode)
    }
    class BrowserHost {
        +mode: WindowMode
        -win: BrowserWindow
        -shell: WebContentsView
        -content: WebContentsView
        +open(url, reason)
        +goMain()
        +closePage()
        +destroy()
    }
    class LoadingView
    class WindowStateKeeper

    PlayerManager --> PlayerHost
    PlayerHost <|-- MultiWindowHost
    PlayerHost <|-- SingleWindowHost
    MultiWindowHost --> LoadingView
    SingleWindowHost --> LoadingView
    PlayerHost ..> WindowStateKeeper : 正常尺寸 / 小窗尺寸
    BrowserManager --> BrowserHost
    BrowserHost --> LoadingView
```

- 其它模块只通过 `players.current` 和 `browsers.current` 访问承载，不判断当前模式。
- `PlayerHost` 基类实现与模式无关的部分：固定、小窗、视频宽高比、加载图时序、读取恢复信息、按主题重新加载、播放页 webContents 的公共初始化（`setupContents`，包括角色登记、导航守卫、`Ctrl+Tab`、兜底分流）。
- 子类只实现承载差异：多窗口关闭时隐藏窗口并换成 `about:blank`，窗口复用；单窗口挂载或移除视图，并处理悬浮窗。
- 播放页和内置浏览器都是单实例。打开新视频会替换当前视频，打开新链接会替换当前页面。

### 5.2 播放页状态

状态定义在 `PlayerHost.state`：`opened`、`shown`、`pinned`、`mini`、`float`、`shrinking`、`videoRatio`、`startPaused`。页面收到的是它的投影 `player:state`（`PlayerPageState`），另外带两个暂停原因：`covered`（单窗口模式被浏览器页盖住）和 `hidden`（老板键隐藏了窗口，取自 `appState.hiddenByBossKey`，6.8）。`shrinking` 表示正在切到小窗 / 悬浮窗：小窗期间页面一直用 `ytdc-cover` 让视频铺满播放器，悬浮窗只在 `shrinking` 期间铺满（见 6.4）。

**单窗口模式**

```mermaid
stateDiagram-v2
    state "未打开（about:blank）" as Closed
    state "铺满主窗口" as Covering
    state "主窗口整体缩为小窗" as Mini
    state "右下角悬浮窗" as Float

    [*] --> Closed
    Closed --> Covering: open(url)
    Covering --> Mini: enterMini，S 键
    Mini --> Covering: exitMini，Esc 或 S 键
    Covering --> Float: goMain，A / B 键，Ctrl+Tab
    Mini --> Float: goMain（先 exitMini）
    Float --> Covering: restore，打开播放页按钮，open(url)
    Covering --> Closed: 关闭当前页
    Mini --> Closed: closePage
    Float --> Closed: 悬浮窗关闭按钮
```

**多窗口模式**的差异：

| 状态 | 表现 |
| --- | --- |
| 未打开 | 播放窗口隐藏，页面为 `about:blank`，窗口和 webContents 复用 |
| 正常 | 播放窗口可见。`goMain` 只把主窗口提到前面，未处于小窗时顺带取消置顶 |
| 小窗 | 播放窗口缩小、置顶、锁定视频宽高比。关闭时记住 `playerWasMini`，下次打开直接进入小窗 |

`pinned`（置顶）和上面的状态正交，进入小窗时强制置顶，退出时恢复进入前的值。

### 5.3 IPC 契约与调用方校验

`src/shared/ipc.ts` 定义四类通道。主进程（`onSend` / `onInvoke` / `push`）和页面（`jsb.send` / `jsb.invoke` / `jsb.on`）共用同一份类型，通道名和载荷写错会在编译期报错。

| 类型 | 方向 | 机制 | 示例 |
| --- | --- | --- | --- |
| `SendChannels` | 页面 → 主进程，单向 | `ipcRenderer.send` | `video:open`、`player:toggle-mini`、`browser:back` |
| `InvokeChannels` | 页面 → 主进程，有返回 | `ipcRenderer.invoke` | `settings:set`、`window-mode:set`、`app:info` |
| `PushChannels` | 主进程 → 页面 | `webContents.send` | `player:state`、`nav:state`、`settings:changed`、`zoom:changed`、`main:hidden` |
| 同步通道 | preload → 主进程，加载时读取 | `ipcRenderer.sendSync` | `app:language`、`app:main-theme`、`app:zoom`、`app:adblock` |

每个 Send / Invoke 通道在 `SEND_ROLES` / `INVOKE_ROLES` 里声明允许的调用方角色。两张表的类型是 `Record<通道, Role[]>`，新增通道时漏写角色会编译失败。设置、账号、更新等 Invoke 通道只允许 `main`（设置 modal 只在主页面上）；播放页下载面板要用的下载通道（`download:components`、`install-components`、`probe`、`start`、`list`、`control`、`play`、`storage`、`thumb`、`delete-file`）同时开放给 `player`，本地播放页的 `local:open` 只开放给 `player`。

```mermaid
flowchart TD
    A["ipcMain 收到 send / invoke"] --> B{"sender 已登记角色？"}
    B -- 否 --> X["拒绝并记日志<br/>invoke 抛出 forbidden"]
    B -- 是 --> C{"角色在该通道的白名单内？"}
    C -- 否 --> X
    C -- 是 --> D{"senderFrame 是顶层 frame？"}
    D -- 否 --> X
    D -- 是 --> E{"frame URL 是 https 的 www 或 m.youtube.com？<br/>或已登记的本地页面，且调用方角色在该页面登记的角色里"}
    E -- 否 --> X
    E -- 是 --> F["handler(payload, caller)<br/>caller 含 wc、role、host（宿主窗口）"]
    F --> G{"载荷带 URL？"}
    G -- 是 --> H["主进程 classify 再分类<br/>类型不符就丢弃"]
    G -- 否 --> I["执行"]
    H --> I
```

- 本地页面按页面登记角色（`allowLocalPage(fileUrl, roles)`）：网络错误页 `offline.html` 登记为 `main`，壳页 `browser.html` 为 `browser`，本地播放页 `local-player.html` 为 `player`。地址比较时去掉查询参数和 hash。调用方是本地页面时，`caller.localPage` 是它的登记地址。
- `local:open`、`local:position`、`local:action` 除了角色，handler 里还要求 `caller.localPage` 是本地播放页：YouTube 播放页的角色同样是 `player`，调用会被拒绝并记 `[ipc] rejected … not local player page`。
- `caller.host` 是调用方所在的原生窗口。单窗口模式下播放视图的 host 是主窗口，所以 `window:minimize` 等窗口操作对两种模式都成立。
- `window:toggle-maximize`（Windows 三键的最大化按钮、主页面和播放页的 G 键）和内置浏览器 `before-input-event` 里的 G 键都调用 `toggleMaximize(host)`：窗口全屏、最小化，或者是播放页正处于小窗的窗口时不处理（方案 7.16）。
- 手柄的通道（6.11）：`gamepad:state`（Push，发给 main、player、browser 三个页面，`{ active, confirm }`）、`gamepad:input`（Send，三个角色都能发，handler 里只接受当前响应页面）、`gamepad:dev-pad`（Push，只在未打包时由 `__ytdcGamepad` 发送假手柄状态）。`window:switch` 也对 browser 开放，壳页的手柄选择键用它切换页面。
- 同一个通道可以按调用方角色分派。例如 `window:close` 的调用方是主页面时关闭主窗口；是播放页或壳页时先关闭对应页面，单窗口模式下再按"关闭主窗口时"设置处理主窗口。`window:switch` 按调用方角色确定当前页面，再切到下一个打开着的页面（主界面 → 播放页 → 内置浏览器，方案 7.11）。
- 同步通道 `app:language`、`app:main-theme`、`app:zoom`、`app:adblock` 直接用 `ipcMain.on` 注册，不经过校验，只返回语言、主题、缩放比例和广告屏蔽开关等非敏感值。`app:main-theme` 按调用方角色返回：内置浏览器壳页是播放窗口主题，其它页面是主界面主题。
- 设置里的手动下载通道 `download:open-component-page`（按组件名在系统浏览器打开发布页，地址由主进程按来源表生成）和 `download:import-component`（弹原生文件选择框，按上游 SHA-256 校验选中的 zip 后安装）只允许 `main`，和 `download:check-components`、`download:open-component-dir` 一样只给主页面设置 modal 用。

### 5.4 URL 分类与导航路由

`classify(url)`（`src/shared/urls.ts`）是唯一的路由判断函数，返回 `video` / `site` / `login` / `blank` / `external` / `invalid`，同时规范化地址：视频统一为 `https://www.youtube.com/watch?v=…`，只保留 `list`、`index`、`t`、`start`、`pp` 参数。`externalRedirectTarget` 识别 YouTube 的 `/redirect?q=` 中转，直接取出站外目标。站内的非应用页面（关于、条款、创作者等没有 `ytd-app` 的页面，`NON_APP_SEGMENTS`）也归为 `external`，在内置浏览器打开；列表外的由主页面检测后通过 `main:non-app-page` 上报兜底（方案 17.8）。

| 分类结果 | 主页面 | 播放页 | 登录窗口 | 浏览器内容视图 |
| --- | --- | --- | --- | --- |
| `video`（非 Shorts） | 交给播放页 | 在当前播放页切换 | 阻止 | 在当前视图打开 |
| `video`（Shorts） | 留在主窗口 | `will-navigate` 时留在播放页；新窗口打开时交给主窗口 | 阻止 | 在当前视图打开 |
| `site` | 放行 | 交给主窗口，播放页继续播放 | 放行，用于判断登录是否完成 | 在当前视图打开 |
| `login` | 登录窗口 | 登录窗口 | 放行 | 在当前视图打开 |
| `external` http(s)，含 `/redirect?q=` | 内置浏览器 | 内置浏览器 | 内置浏览器 | 在当前视图打开 |
| `external` mailto | 系统默认程序 | 系统默认程序 | 系统默认程序 | 系统默认程序 |
| `invalid` | 阻止 | 阻止 | 阻止 | 阻止 |

`window.open`、`target=_blank` 和修饰键点击一律 `deny`，再按上表分流。`shell.openExternal` 只接受 `https:`、`http:`、`mailto:`。

拦截点按触发先后排列：

| 层 | 位置 | 覆盖的入口 |
| --- | --- | --- |
| 1. 主世界 hook | `render/shared/main-world-hook.ts` | YouTube 站内路由（`yt-navigate`）。按 endpoint 类型判断，频道 `/live`、播放列表"全部播放"也能识别 |
| 2. 隔离世界点击捕获 | `render/main/video-intercept.ts`、`render/player/nav-split.ts` | 不经过 YouTube 路由的普通 `<a>` 链接，比如简介和评论里的链接 |
| 3. 主进程导航事件 | `nav-guard.ts`（`will-navigate`、`will-redirect`、`setWindowOpenHandler`） | 整页导航、服务器重定向、新窗口 |
| 4. 主进程兜底 | `main-window.ts`、`PlayerHost.setupContents`（`did-navigate`、`did-navigate-in-page`） | 前几层都漏掉的情况。命中时写 `[nav] fallback … hit` 日志，然后把页面退回 |

### 5.5 广告屏蔽

设置 `adBlock`（默认打开）控制，方案见 [specs/2026-12-15-ad-block.md](../specs/2026-12-15-ad-block.md)（代码注释里的"ad-block x.y"）。广告数据在页面里删，不在主进程改响应：`webRequest` 改不了响应体，`protocol.handle` 接管 https 会让视频分片也经过主进程 JS。

```mermaid
flowchart TB
    subgraph Page["YouTube 页面（main、player 角色）"]
        subgraph MW["主世界"]
            L1["L1 响应裁剪 adblock-main-world.ts<br/>JSON.parse · Response.json · XHR json<br/>ytInitialPlayerResponse / ytInitialData · 同源 iframe"]
        end
        subgraph IW["隔离世界"]
            L2["L2 样式隐藏 css/adblock.css"]
            L3["L3 播放兜底 player/ad-fallback.ts<br/>.ad-showing → 拖到结尾，写日志"]
        end
    end
    subgraph Main["主进程"]
        SET["adBlock 设置<br/>同步通道 app:adblock"]
        L4["L4 网络拦截 adblock.ts<br/>两个分区的 onBeforeRequest"]
    end
    SET -->|"sendSync，每次页面加载读一次"| IW
    IW -->|"preload 顶层 executeInMainWorld"| MW
    L3 -->|"app:log"| Main
    SET --> L4
```

| 层 | 做法 | 失效时 |
| --- | --- | --- |
| L1 响应裁剪 | preload 顶层用 `executeInMainWorld` 包装主世界的 `JSON.parse`、`Response.prototype.json`、XHR 的 json 响应，把 `ytInitialPlayerResponse` / `ytInitialData` 定义成 setter；按 `src/shared/adblock.ts` 的规则删掉 `adPlacements`、`adSlots`、`playerAds`、`adBreakHeartbeatParams`，以及首页、Shorts 信息流里的广告条目。player 响应的字段只在带 `streamingData.serverAbrStreamingUrl` 的真实响应上删：YouTube 会把带广告字段的假响应送进 `JSON.parse` 检测拦截器，删了它们正片就不起播。抢在 YouTube 的内联脚本和 `bc-def`（冻结 `JSON` 等全局函数）之前执行 | 视频广告照常播放，L3 命中 |
| L2 样式隐藏 | 顶层 `insertCSS`，首帧前生效。不隐藏 `#player-ads` 和跳过按钮容器（YouTube 用来判断是否装了拦截器） | 信息流里出现广告卡片 |
| L3 播放兜底 | 播放器出现 `ad-showing` 时把广告视频的 `currentTime` 设到结尾，写 `[adblock] fallback` 告警。不点跳过按钮（YouTube 检查 `isTrusted`） | 广告闪一下再结束 |
| L4 网络拦截 | 拦 `/pagead/`、`/api/stats/ads` 等广告上报；`/api/stats/atr`、`ad_status.js` 是诱饵，永不拦截 | 只影响上报 |

- 开关切换：主进程重新挂 L4，重新加载主页面，播放页按原进度重新打开（`reloadForTheme`）。页面里的 hook 装上后卸不掉，所以靠重新加载生效，关闭时页面里什么都不装。
- 两个 YouTube 分区的 `webRequest.onBeforeRequest` 归 `adblock.ts` 所有：Electron 每个事件只保留最后一个监听，其它模块再注册会互相覆盖。
- 内置浏览器的内容视图和主界面共用 `persist:youtube`，但不登记角色，L4 不拦它的请求；站外网页不屏蔽广告。
- 屏蔽不了的：YouTube 插在视频流里的广告（SSAP）、播放前的假缓冲（SABR backoff）。方案第 11.2 节。

---

## 6. 关键流程

### 6.1 启动

```mermaid
flowchart TD
    subgraph Pre["模块加载阶段（app ready 之前）"]
        P1["开发环境变量<br/>YTDC_USER_DATA、YTDC_DEBUG_PORT、YTDC_INACTIVE"] --> P2["initLog"]
        P2 --> P3{"requestSingleInstanceLock"}
        P3 -- 失败 --> P4["退出<br/>参数由已运行实例的 second-instance 处理"]
        P3 -- 成功 --> P5["setupUserAgent：UA 去掉应用名一段"]
        P5 --> P6["设置 disableGpu 为真时禁用硬件加速<br/>读取 devMode"]
    end
    subgraph Ready["app.whenReady"]
        R1["initZoom<br/>读取比例，接管所有 webContents 的缩放和快捷键"] --> R2["setupSession<br/>两个分区的 Accept-Language、权限、代理"]
        R2 --> R3["initTheme + applyThemeCookie<br/>写回 PREF.f6"]
        R3 --> R4["applyLanguageCookie<br/>写回 PREF.hl"]
        R4 --> R5["configureLoginItem"]
        R5 --> R6["syncPlayerSession"]
        R6 --> R7["注册同步通道 app:language、app:main-theme、app:zoom、app:adblock"]
        R7 --> R8["createMainWindow<br/>先打开启动页，再加载 youtube.com"]
        R8 --> R9["按 windowMode 创建 PlayerManager、BrowserManager"]
        R9 --> R10["settings.onChange 联动<br/>registerIpc、buildMenu、initBossKey、startUpdater"]
        R10 --> R11["handleArgv：启动参数里的地址分流"]
    end
    P6 --> R1
```

顺序上有四处约束：

- 禁用 GPU 必须在 app ready 之前。`protocol.registerSchemesAsPrivileged`（`ytdc-media`）也必须在 app ready 之前，而且整个应用只能调用一次，放在 `src/main/index.ts` 顶层。
- Windows 上启动时（app ready 前）把 `CalculateNativeWinOcclusion` 追加到已有的 `disable-features` 里，并加上 `disable-backgrounding-occluded-windows`、`disable-renderer-backgrounding`：关闭 Chromium 的原生窗口遮挡检测和遮挡后的后台化，窗口被别的程序盖住也继续渲染完整页面。主窗口重新获得焦点时 `webContents.invalidate()`，主页面 `did-finish-load` 后 800ms 调一次 `nudgeMainWindowRepaint()` 主动整窗重绘（方案 9.7 第 8 条）。
- `DownloadService.init()` 在 `registerIpc()` 之前：下载记录同步读出，页面加载时就能 `download:list`；组件状态在后台读，`download:components` 等它读完。
- 缩放比例要在创建窗口之前确定，因为窗口最小尺寸和交通灯位置都要按比例换算。
- 主题和语言 Cookie 要在主页面加载之前写好，YouTube 首屏才会用正确的主题和语言渲染。

### 6.2 主窗口加载与网络错误页

```mermaid
stateDiagram-v2
    state "启动页 offline.html?state=loading" as Boot
    state "加载 targetUrl" as Loading
    state "YouTube 页面" as YT
    state "网络错误页 offline.html" as Offline

    [*] --> Boot: createMainWindow
    Boot --> Loading: 启动页加载完成
    Loading --> YT: 导航提交（did-navigate）
    Loading --> Offline: did-fail-load，或 10s 内没有提交
    YT --> Loading: 整页导航
    Offline --> Loading: 重试、刷新、代理变更（reloadMain）
    Offline --> Offline: 主题 / 语言 / 广告屏蔽变化（reloadMainForSettings）
```

- 启动页和错误页是同一个本地文件，主页面 preload 在上面也挂 header、按钮和设置 modal。连不上 YouTube 时，用户仍然可以打开"网络"设置改代理。IPC 校验只对已登记的这个 `file://` 页面放行。
- `targetUrl` 是停在本地页面时要打开的地址：启动时为首页（或启动参数里的地址），失败后为失败的地址。
- YouTube 页面提交后，主进程从导航历史中删除本地页面，后退不会回到启动页或错误页。
- 主题、语言、广告屏蔽变化走 `reloadMainForSettings()`：主页面是 YouTube 页面时重新加载当前页；是网络错误页时直接重新加载本地错误页（保留错误信息和查询参数），不再重新请求 `targetUrl`——无网时请求可能挂起 10s，用户会以为设置没生效；是启动页时先重新加载启动页，加载完再重新请求 `targetUrl`。重试、刷新、代理变更仍走 `reloadMain()`，会重新请求 `targetUrl`。

### 6.3 打开视频（单窗口模式，主路径）

```mermaid
sequenceDiagram
    autonumber
    participant U as 用户
    participant MW as 主页面·主世界
    participant IW as 主页面·隔离世界
    participant R as IpcRouter
    participant H as SingleWindowHost
    participant S as player-session
    participant PV as 播放视图

    U->>MW: 点击视频卡片
    MW->>MW: yt-navigate 捕获监听，endpoint 为 watchEndpoint
    MW->>MW: stopImmediatePropagation，YouTube 不跳转
    MW->>IW: postMessage（随机 token、站内地址）
    IW->>IW: 校验 source、origin、token，补成绝对地址
    IW->>R: video:open
    R->>R: 校验角色 main、顶层 frame、youtube.com
    R->>H: classify 为 video 后调用 open(url)
    H->>S: syncPlayerSession()
    S-->>H: Cookie 已复制，PREF.f6 为播放页主题
    H->>PV: 显示加载图，loadURL(url)
    H->>H: setMainCovered(true)，挂载视图，交通灯切到播放页位置
    PV->>PV: preload 顶层 insertCSS 隐藏 masthead，安装 hook
    PV-->>H: dom-ready
    H->>PV: player:state（embedded、pinned、mini、float）
    H->>H: 等两帧后收起加载图
```

多窗口模式的区别只在第 11 到 12 步：创建或复用播放窗口，然后 `presentWindow`。上次在小窗状态下关闭的，先在隐藏状态下进入小窗再显示，避免窗口先大后小。

### 6.4 小窗 / 悬浮窗的进入、恢复与退出

视图直接放大的话，页面按新尺寸出第一帧之前，左上角会闪一下悬浮窗的旧画面。所以恢复过程分成"隐藏 → 放大 → 等页面确认 → 显示"四步，由主进程和页面握手完成（方案 9.7）：

```mermaid
sequenceDiagram
    autonumber
    participant MP as 主页面
    participant H as SingleWindowHost
    participant PV as 播放视图

    MP->>H: player:open-page（悬浮窗上的"恢复"发 player:restore）
    H->>MP: main:covered(true)，主页面清掉拖拽区域
    H->>H: 显示加载图，视图背景改为透明
    H->>PV: executeJavaScript：加上 ytdc-float-exiting，等两帧
    Note over PV: 页面内容变透明，旧画面消失
    H->>H: setBounds 铺满，圆角 0，交通灯切到播放页位置
    H->>PV: player:state（float 为 false）
    PV->>PV: 取消悬浮窗布局，派发 resize，等两帧再加 120ms
    PV->>H: player:float-exit-ready
    Note over H: 最多等 500ms
    H->>PV: 恢复背景色，去掉 ytdc-float-exiting
    H->>H: 收起加载图，焦点交给播放视图
```

过渡用序号 `floatExitSeq` 标识。过渡期间回到悬浮窗、关闭或销毁播放页时，序号递增，进行中的过渡全部作废。

反过来缩为小窗或悬浮窗时，也是先推 `player:state`（`shrinking: true`）并等页面按新布局渲染两帧（`waitPlayerLayout()`，轮询客户端注入的 class），再缩放窗口或视图：`setBounds(..., true)` 的 macOS 缩放动画会阻塞主进程，若动画结束后才推状态，header 会在小窗 / 悬浮窗里露出整个动画时长。进入过渡期间也显示加载图（窗口可见且页面就绪时），并等页面按目标尺寸渲染两帧后再收起，盖住刚进入时的页面重排抖动；加载图的收起同样由 `finishTransitionLoading()` 处理，期间开始新导航时交给 `dom-ready`。小窗期间页面一直用 `ytdc-cover` 让视频 cover 铺满（小窗按视频比例锁定窗口，静止时与 contain 等价），避免进入 / 退出小窗时窗口已缩放而 YouTube 还没重排的那几帧露出底色或把视频缩在角落；悬浮窗固定 16:9，只在 `shrinking` 期间铺满，缩放到目标尺寸后主进程推 `shrinking: false` 移除类名，非 16:9 视频静止时仍保留黑边。等待期间状态被撤销（退出小窗、关闭播放页）时放弃这次缩放。

**退出小窗**（两种模式共用，`PlayerHost.exitMini()`）的过渡与悬浮窗恢复铺满同一套思路，避免窗口放大后在左上角闪出小窗布局的旧画面：

```mermaid
sequenceDiagram
    autonumber
    participant H as PlayerHost
    participant Win as 窗口
    participant PV as 播放页

    H->>H: 显示加载图（beginLoading）
    H->>PV: executeJavaScript：加上 ytdc-mini-exiting，等两帧
    Note over PV: 页面内容和背景透明，旧画面不再显示
    H->>Win: 恢复窗口尺寸、最小尺寸、最大化、置顶
    H->>PV: player:state（mini 为 false）
    PV->>PV: 切回正常布局，渲染两帧并再等 120ms
    PV->>H: player:mini-exit-ready
    H->>PV: 去掉 ytdc-mini-exiting
    H->>H: 收起加载图
```

过渡用序号 `miniExitSeq` 标识。关闭、销毁播放页时调用 `cancelMiniExit()` 作废进行中的过渡并去掉隐藏类；隐藏等待 300ms、页面就绪等待 500ms 均有超时兜底。窗口隐藏或页面还没 `dom-ready` 时跳过过渡，直接同步恢复尺寸（关闭多窗口播放页先隐藏窗口就是这种情况）。过渡期间窗口大小在变、页面在重排，加载图盖在最上层，收起逻辑和悬浮窗恢复铺满一致（新导航由 `dom-ready` 负责收起）。

单窗口小窗里"回到主界面"时，退出小窗的异步恢复和 `setMainCovered(false)` 触发的重绘兜底（`nudgeMainWindowRepaint()`：先加 1px 尺寸再在 60ms 后还原）会同时进行。重绘兜底只在当前内容区仍是它自己加过 1px 的尺寸时才还原；这期间窗口尺寸已经被退出小窗改回正常值就跳过，否则旧的小窗尺寸会把主窗口设回最小尺寸，并被 `WindowStateKeeper` 记成正常尺寸（方案 9.7 第 7 条）。

### 6.5 切换窗口模式

```mermaid
sequenceDiagram
    autonumber
    participant S as 设置 modal
    participant I as index.ts
    participant PM as PlayerManager
    participant Old as 旧 PlayerHost
    participant New as 新 PlayerHost
    participant BM as BrowserManager

    S->>S: 播放页已打开时先确认
    S->>I: invoke window-mode:set(mode)
    I->>PM: switchMode(mode)
    PM-->>S: push window-mode:switching(true)
    PM->>Old: readResume()，主世界读取 url、currentTime、paused，1s 超时
    PM->>Old: destroy()，退出小窗、取消置顶、销毁窗口或视图
    PM->>New: 按新模式创建
    PM->>PM: settings.setWindowMode，广播 settings:changed
    PM->>New: open(url 加 t 参数，startPaused，noMini)
    PM-->>S: push window-mode:switching(false)
    PM-->>I: ok
    I->>BM: switchMode(mode)，关闭浏览器页并按新模式重建
    I-->>S: ok
```

- 正在切换时再次调用返回 `busy`。
- 重新打开失败只写日志，设置照样生效。
- 原来是暂停的，页面在 8s 内、用户没有操作时，每次开始播放都立即暂停。YouTube 起播阶段被暂停后会再次自动播放，所以只暂停一次不够。
- 运行期间只有这个流程会修改 `windowMode`，`settings:set` 不接受这个字段。

### 6.6 设置变更

```mermaid
flowchart LR
    Modal["设置 modal"] -->|"invoke settings:set(patch)"| Svc["SettingsService.set<br/>applySettingsPatch：字段白名单 + 逐项校验"]
    Svc -->|"失败"| Err["返回 ok 为 false，不保存"]
    Svc -->|"成功"| Commit["写入 electron-store<br/>通知监听方（next, prev）"]
    Commit --> Push["settings:changed 推送到主页面"]
    Commit --> Theme["mainTheme：applyMainTheme<br/>PREF.f6、清缓存、窗口底色、重新加载主页面"]
    Commit --> PTheme["playerTheme：reloadForTheme<br/>同步分区，按原进度重新加载播放页"]
    Commit --> Lang["language：applyLanguage<br/>Accept-Language、PREF.hl、菜单、托盘、重新加载"]
    Commit --> Proxy["proxy：applyProxy<br/>两个分区 setProxy、断开现有连接、重新加载"]
    Commit --> Zoom["zoom：applyZoom<br/>setZoomFactor、zoom:changed、最小尺寸、交通灯"]
    Commit --> AdBlock["adBlock：applyAdblock<br/>两个分区的网络拦截、重新加载主页面、按原进度重新加载播放页"]
    Svc -.->|"bossKey 有变化：保存前先注册（setSettings）"| Boss["applyBossKey<br/>注册不上时恢复原来的，返回错误，不保存"]
    Commit --> Other["launchAtLogin：登录项<br/>closeMainWindow 改为 quit：销毁托盘"]
```

下载设置（`download`）不需要联动：`concurrency` 变化时 `DownloadService` 立即按新的并发数调度，保存目录、使用登录信息在下一个任务开始时读取，完成通知在发通知时读取。

`disableGpu`、`devMode` 只保存，重启后生效。设置 modal 对比 `settings.disableGpu` / `settings.devMode` 和 `app:info` 的 `disableGpuApplied` / `devModeApplied`，有不同时在底栏显示提示和"重启"按钮（`app:restart`）。

### 6.7 Google 登录

```mermaid
sequenceDiagram
    autonumber
    participant MP as 主页面或播放页
    participant G as nav-guard
    participant L as 登录窗口
    participant MW as 主窗口

    MP->>G: will-navigate 或 will-redirect 到 accounts.google.com
    G->>G: classify 为 login，preventDefault
    G->>L: openLoginWindow(url)
    Note over L: 系统标题栏，无 preload，分区为 persist:youtube
    L->>L: 用户在 Google 页面登录
    alt 回到 youtube.com，且路径不是 /signin
        L->>MW: loadURL(回跳地址或首页)
        L->>L: close()
    else 跳到 /signin/rejected
        L->>L: 隐藏窗口，弹窗说明原因
        L->>MW: 用本机浏览器登录、手动导入 Cookie，或未登录继续
    end
```

登录窗口和主窗口共用 `persist:youtube`，登录态直接写进主分区。播放页在下次打开时通过 `syncPlayerSession` 拿到新的登录态。实测 Google 会拒绝内嵌浏览器登录，兜底路径是当前的常态（方案 17.3）。

兜底登录由 `AccountService`（`src/main/account/`）处理，入口是设置的"账号"分组和拒绝弹框（方案 17.9）：

```mermaid
flowchart LR
    B["浏览器登录<br/>本机 Chrome / Edge 等，专用 profile"] -->|"DevTools Storage.getCookies"| V
    C["手动导入<br/>粘贴 Cookie 请求头"] --> V
    V["内存分区 ytdc-account-check<br/>请求首页看 LOGGED_IN"] -->|"false：不写入"| X["提示登录信息失效"]
    V -->|"true 或无法判断"| W["清掉主分区 youtube.com / google.com 的 Cookie（保留 PREF）<br/>写入新的"]
    W --> S["syncPlayerSession，刷新主窗口和播放页"]
```

### 6.8 老板键

`boss-key.ts` 在 app ready 后按设置 `bossKey` 注册全局快捷键，默认打开、`Control+Shift+V`（三端都是 Control 键），设置 → 快捷键里可以关闭或换组合键。方案和取舍见 [specs/2026-12-15-boss-key.md](../specs/2026-12-15-boss-key.md)（代码注释里的"boss-key x.y"）。

```mermaid
sequenceDiagram
    autonumber
    participant K as 全局快捷键
    participant B as boss-key.ts
    participant P as 播放页 / 主页面
    participant W as 窗口

    K->>B: Control+Shift+V（每次触发都立即切换）
    B->>B: 记下可见窗口和有焦点的窗口，appState.hiddenByBossKey = true
    B->>P: player:state（hidden 为 true）、main:hidden(true)
    P->>P: playback-hold：正在播放的暂停，记下"由这里暂停"
    B->>W: macOS：app.hide()；其它平台：逐个 hide()，有焦点的最后隐藏
    K->>B: 再按一次
    B->>W: macOS：app.show()；其它平台：showInactive()
    B->>W: presentWindow（原来有焦点的，或主窗口）
    B->>P: hidden 为 false
    P->>P: 只继续由这里暂停的
```

- 隐藏期间任何窗口获得焦点（托盘、Dock、⌘Tab、任务栏、第二个实例、启动参数打开视频）都按"显示"处理：其余窗口一起恢复，播放继续。监听的是 `app` 的 `browser-window-focus`，不是窗口的 `show`：macOS 上窗口被遮挡、露出时 Electron 也会发 `show` / `hide`。
- 只隐藏按下时可见的窗口；最小化的窗口保持最小化。按下时一个看得见的窗口都没有（主窗口在托盘里、窗口都最小化了）时不进入隐藏状态，而是和点托盘图标一样显示主窗口。
- 页面在隐藏期间重新加载（例如跟随系统的主题变化）时，播放页由 `player:state`、主页面由 dom-ready 时补发的 `main:hidden` 拿到状态，自动播放也会被暂停。
- **设置**（boss-key 第 9 节）：组合键存 Electron accelerator 的规范写法（`src/shared/accelerator.ts`，⌘ / Win 键写 `Super`），解析、规则、显示都在这个纯函数模块里。`settings:set` 改到 `bossKey` 时，`index.ts` 的 `setSettings()` 先注册新的组合键，注册不上（Windows / Linux 上被其它应用占用）就恢复原来的、不保存，返回错误给设置页。启动时注册失败由 `AppInfo.bossKeyActive` 告诉设置页。macOS 上和其它应用重复时注册不会失败，两边都会响应。
- **录制组合键**：设置页发 `boss-key:record(true)`，主进程注销老板键，在主页面的 `before-input-event` 最前面截获按键（`preventDefault()` 挡住页面和应用菜单快捷键），按键结果用 `boss-key:capture` 推回；录到可用的组合键后页面再走 `settings:set` 保存。客户端自己在主进程处理的快捷键（Ctrl+Tab、缩放、开发者工具、Windows 导航键）检查 `e.defaultPrevented` 后跳过。Esc、取消、主窗口失焦、关闭设置时结束录制并恢复注册。
- 未打包时 `globalThis.__ytdcBossKey` 指向切换函数，`__ytdcBossKeyRecord` 开始 / 结束录制，`__ytdcSetSettings` 走和 `settings:set` 相同的路径，供自动化脚本调用（`.claude/skills/drive-player-page/scenario-boss-key*.mjs`）。

### 6.9 视频下载

方案见 [specs/2026-12-17-download-videos.md](../specs/2026-12-17-download-videos.md)（代码注释里的"download x.y"），组件的来源、安装和更新见 [components.md](components.md)。下载引擎是 yt-dlp 子进程，FFmpeg 合并；页面不接触文件路径和子进程。

```mermaid
sequenceDiagram
    autonumber
    participant PP as 播放页画质弹层（隔离世界）
    participant DS as DownloadService
    participant CM as ComponentManager
    participant Y as yt-dlp 子进程
    participant P as 主页面 / 播放页

    PP->>DS: invoke download:components
    alt 组件未安装
        PP->>CM: invoke download:install-components
        CM-->>P: push download:components-state（进度）
    end
    PP->>DS: invoke download:probe { url }
    DS->>Y: yt-dlp -J（60s 超时，结果缓存 10 分钟）
    Y-->>PP: 标题、各画质是否可用、大约体积
    PP->>DS: invoke download:start { url, quality }
    DS->>DS: downloadTarget 重建地址、去重、检查保存目录和磁盘空间、入队
    DS->>Y: 有空位时启动（resolveProxy → --proxy，可选导出 Cookie）
    loop 下载中
        Y-->>DS: YTDC_INFO / YTDC_P / YTDC_PP 行
        DS-->>P: push download:tasks（状态变化立即，进度每秒最多 4 次）
    end
    Y-->>DS: YTDC_FILE + 退出码 0
    DS->>DS: 标记完成，写 downloads.json，系统通知
```

- **地址**：页面给的地址只当线索，`downloadTarget()` 要求 `classify` 为 `video`，取出 11 位视频 ID，重建为 `https://www.youtube.com/watch?v=ID`，放在 `--` 之后。下载动作只由隔离世界里的按钮点击触发，不经过主世界的 `postMessage`。
- **参数**：`buildArgs()`（`src/shared/download.ts`）生成参数数组：`--ignore-config --no-plugin-dirs`、独立的 `--cache-dir`、`--no-js-runtimes --js-runtimes node:<客户端可执行文件>`、`--ffmpeg-location`、`--proxy`，画质用 `-f` / `-S`，输出 `%(title).150B [%(id)s].%(ext)s`。同一视频再次下载时文件名加" (2)"等序号（`DownloadRecord.tag`），否则 yt-dlp 会跳过已存在的文件。
- **输出解析**：只认带前缀的行。实测 download 进度写到 stdout，postprocess 进度写到 stderr，两边都解析（`parseLine`）。总进度由 `aggregateProgress()` 按已完成的流加当前流的字节数除以 `filesize_approx` 计算，续传时把已经下载完、yt-dlp 不再输出进度的流算作完成。
- **任务状态**：排队 → 进行中（解析 / 下载视频 / 下载音频 / 合并）→ 已完成 / 失败 / 已暂停 / 已取消。暂停是结束进程、保留 `.part`，继续时同样的参数重新启动，yt-dlp 从断点续传；取消是结束进程并删除文件名带这个任务标识（`[ID] (n).`）的中间文件。启动时上次"进行中"的记录一律改成"已暂停"。
- **失败**：`classifyError()` 从 stderr 最后 50 行的 `ERROR:` 行归纳错误码。`bot-check`（"Sign in to confirm you're not a bot"）是间歇出现的，自动重试 2 次（间隔 5s、15s）后才算失败；`extractor`、`http-403` 失败后检查一次 yt-dlp 有没有新版本（10 分钟内最多一次）。
- **并发与进程**：设置 `download.concurrency`（1~3，默认 2）。macOS / Linux 上 yt-dlp 单独成进程组，结束时对整个组 `SIGTERM`，3s 后 `SIGKILL`；Windows 用 `taskkill /T /F`。有任务进行中时 `powerSaveBlocker` 防止休眠。
- **退出**：`before-quit` 时有任务进行中先弹框确认，选"退出"后把任务改为已暂停、结束进程（最多等 3s）再退出；`app:restart`（`app.exit` 不经过 `before-quit`）同样先确认。
- **组件安装**：`ComponentManager` 解析计划（版本、地址、上游 SHA-256、体积）后，用 `transfer.ts` 把文件下载到 `components/.tmp/<sha256>.part`：支持 Range 续传（失败、退出后保留，启动时只清 7 天前的残留）、60s 空闲超时（不是总时长）、最多 4 次自动重试（408 / 425 / 429 / 5xx、连接中断、半截结束；完整下载后 SHA-256 不对会从头再试一次）。解压、自检后把 `.stage-*` 改名为版本目录时，Windows 上可能因刚运行过的 exe 被短暂占用报 EPERM，`retryWindowsFs` 对 Windows 的目录改名 / 删除自动重试（50ms 起，共约 11s）。失败记录在 `ComponentsState.failure`（类别、组件 / 文件、`detail`、已保留字节、尝试次数），设置和画质弹层显示原因及可续传进度。设置 → 下载 → 组件还有"手动下载"：`download:open-component-page` 在系统浏览器打开上游发布页，`download:import-component` 弹文件框、按 SHA-256 把选中的 zip 和计划里的文件对上后走同样的解压 / 自检流程（详见 [components.md](components.md) 第 2 节）。
- **下载面板**：播放页 header 的下载按钮（固定按钮左边）弹出下载面板（`popover="auto"` 的顶层元素，内容是 closed Shadow DOM 里的 Vue）。YouTube 播放页和本地播放页都是这个按钮和面板。面板标题行右边是"下载管理"链接（跳转图标加文字，和"下载"同一行）。
  - 没下载过：画质列表。点"下载"后面板不关，换成下载中的样子。
  - 下载中：左边封面（YouTube 页面上是 i.ytimg.com），右边状态和进度条；按钮"删除"（红色描边）和"暂停" / "继续"（`download:control` 的 `delete`、`pause`、`resume`；`delete` 结束进程、删掉中间文件并移除记录，已完成的任务不能这样删）。
  - 已下载、文件还在：同样是封面和（满的）进度条；按钮"删除"（第一次点变成"确认删除"并说明文件会移到废纸篓，第二次才调用 `download:delete-file`）、"再次下载"、"播放"。
  - 本地播放页：只显示正在播放的这条记录（封面用 `download:thumb` 的 data URL），按钮只有"在线原视频"（`local:action` 的 `online`），不显示删除。
- **下载管理**：主页面上的 modal（`src/render/downloads`），和设置 modal 一样挂在 closed Shadow DOM 里，YouTube 自己的 header 和页面状态不变，打开、关闭不导航。主界面 masthead 主题按钮后面的下载按钮（描边图标，一直显示，有任务进行中时显示进度环和数量）点击打开它，再点一次关闭。打开的入口（这个按钮、⌘⇧J / Ctrl+Shift+J、画质弹层的"下载管理"、系统通知、设置"下载"分组的"管理"、网络错误页的"观看已下载的视频"）都走 `download:open-page` → 主进程 `openDownloads(focus, entry)`（统计 `open_downloads_page`）：单窗口模式下播放页铺满时先缩成悬浮窗、收起盖在主窗口上的浏览器页，再推 `download:open { focus }` 让主页面打开 modal 并定位；推送可能丢失（主页面正在加载），和设置 modal 一样短时间重试几次，并在 dom-ready 时补发。主页面因主题、语言、代理、账号变化重新加载时，modal 开着的话重新打开（主进程按 `download:visible` 记录）。下载管理和设置 modal 不叠在一起，打开一个时关掉另一个；在 modal 里播放已下载的视频时 modal 保持打开（回到主界面后可以接着点下一个），在线观看原视频时关闭 modal。打开期间按键在 window 的捕获阶段拦下（不交给 YouTube），B / G 在非文本输入位置照常切换窗口、最大化，Tab 限制在 modal 内，Esc 依次关菜单、删除确认、清搜索，最后关闭 modal。

### 6.10 本地播放

已下载的视频在现有的播放页里播放：播放页 webContents 加载 `resources/local-player.html?id=<记录 ID>`，preload 仍是 `player.cjs`，`startPlayerPage()` 先判断是本地播放页就交给 `startLocalPlayerPage()`。header、固定、小窗、悬浮窗、窗口模式切换都由 `player/shell.ts` 提供。

```mermaid
sequenceDiagram
    autonumber
    participant M as 下载管理 / 画质弹层
    participant DS as DownloadService
    participant H as PlayerHost
    participant LP as 本地播放页
    participant P as ytdc-media（播放页分区）

    M->>DS: invoke download:play { id }
    DS->>DS: 已完成、文件存在、扩展名在白名单内
    DS->>H: openLocal(id)（跳过 syncPlayerSession）
    H->>LP: 加载图，loadURL(local-player.html?id=…)
    LP->>DS: invoke local:open { id }（要求 caller.localPage 是本地播放页）
    DS-->>LP: 标题、频道、封面、续播位置、主题、ytdc-media://play/<令牌>
    LP->>P: <video> 请求，带 Range
    P-->>LP: 206 + Content-Range
    loop 每 5s、暂停、pagehide
        LP->>DS: send local:position { id, sec }
    end
```

- **令牌**：16 字节随机数（base64url），绑定一个 webContents，每个 webContents 同时只有一个；主框架开始跨文档导航或 webContents 销毁时作废，删除文件前也作废。处理函数只返回令牌对应记录的文件，检查普通文件和扩展名（`mp4`、`m4a`、`mp3`、`webm`），自己按 `Range` 返回 206 / 416（`net.fetch('file://…')` 转发不支持 Range，不能拖动进度条）。
- **页面**：本地播放页的 CSP 不允许任何脚本，内容直接放在 light DOM 里（主进程的 `readResume`、`waitPlayerLayout` 要在主世界里查到 `<video>` 和 html 类名）。用 Chromium 自带的 `<video controls>`，视频铺满 header 以下（2026-12-18 起没有底部信息栏）；header 右侧是和 YouTube 播放页一样的下载按钮，面板里是这条记录和"在线原视频"。音频文件用封面作为 poster，小窗按 16:9。快捷键和 YouTube 播放页一致（空格 / K、J / L、← / →、↑ / ↓、M、F、0~9、`<` / `>`）。
- **PlayerHost**：`openLocal(id)` 走 `open()` 的同一套流程，统计 `open_player` 的 `reason` 为 `local`；`sameVideo` 对本地播放页按记录 ID 比较；`readResume` 对本地播放页返回本地地址和 `<video>` 的进度，窗口模式切换、主题切换后按原进度重新打开；`localRecord()` 给"删除正在播放的文件"判断要不要先 `closePage()`。
- **续播**：保存的进度在 10s 到结束前 10s 之间才续播，地址带 `t` 时以 `t` 为准；播放到 95% 以上记为看完，下次从头播放。

---

### 6.11 手柄

方案见 [specs/2026-12-17-gamepad.md](../specs/2026-12-17-gamepad.md)（代码注释里的"gamepad x.y"）。主页面、播放页、内置浏览器壳页在隔离世界里用 Gamepad API 读手柄，不引入原生模块，不新增会话权限。

```mermaid
flowchart LR
    subgraph Page["响应页面·隔离世界"]
        GP["getGamepads()<br/>rAF 轮询"] --> TR["PadTracker<br/>逻辑按钮、按住重复"]
        TR --> MAP["bindingFor(页面, 场景, 按钮)"]
        MAP --> NAV["导航层 · 候选目标 · pickNext<br/>焦点框 · 手柄菜单"]
    end
    subgraph Main["主进程 gamepad.ts"]
        OWN["响应页面：前台窗口 + frontRole"]
        INP["校验后 sendInputEvent"]
    end
    OWN -->|"gamepad:state"| GP
    MAP -->|"gamepad:input（点击、YouTube 快捷键、滚轮）"| INP
    MAP -->|"window:switch、player:go-main 等现有通道"| Main
    INP -->|"可信鼠标 / 键盘事件"| Page
```

- **由谁响应**：`BrowserWindow.getFocusedWindow()` 是主窗口时，单窗口模式按 `frontRole()`（浏览器页 → 铺满或小窗的播放页 → 主界面，悬浮窗算主界面），多窗口模式是主页面；播放窗口、浏览器窗口分别是播放页、壳页；没有前台窗口、其它窗口、老板键隐藏、设置里关闭时没有响应页面。`browser-window-focus` / `blur`、`setMainCovered`（`onMainCoveredChange`）、`PlayerHost.pushState`（`HostCallbacks.stateChanged`）、登记了角色的页面 `dom-ready`、`gamepad` 设置变化、老板键显隐都会重新计算，同一轮事件循环里合并成一次，结果推给全部三个页面。只有响应页面轮询，成为响应页面时先记基线：当时按着的键要先松开。
- **可信输入**：点击和 YouTube 快捷键（k、j、l、f、方向键、Shift+N / P 等）由主进程对调用方自己的 webContents `sendInputEvent`，带用户激活（全屏能进），和真实键鼠走同一条路。页面只传动作名（`GamepadKey`），具体按键由 `GAMEPAD_KEYS` 决定；坐标按 `getZoomFactor()` 换算后要在宿主窗口内容区里；每个页面每秒最多 120 次。站外网页只接收壳页发起的滚轮（`BrowserHost.scrollContent`）。焦点移动、滚动、菜单、关闭客户端弹层都在页面里完成。
- **导航层**：焦点只在最上面打开的一层里移动：手柄菜单 → 客户端弹层（设置 modal、下载管理，创建时用 `registerLayer()` 交出 closed shadow root）→ YouTube 弹层（`SEL.gamepadPopups`）→ 页面。上层打开时记下下面的目标，关闭后回到它。焦点框是客户端画的 `#ytdc-gamepad-ring`，不改 DOM 焦点；真实的鼠标移动、按键发生时隐藏（手柄自己发的可信输入在 300ms 内按坐标、按键名匹配后不算）。
- 未打包时主进程挂了 `__ytdcGamepad(state)`（假手柄，发给全部页面）、`__ytdcGamepadFocus(role)`（把某个页面所在的窗口当作前台窗口，`YTDC_INACTIVE` 的窗口没有焦点）、`__ytdcGamepadResponder()`，给 `.claude/skills/drive-player-page/scenario-gamepad.mjs` 用。

## 7. 会话与数据

### 7.1 分区

```mermaid
flowchart LR
    subgraph P1["persist:youtube"]
        C1["Cookie：登录态、PREF（f6 为主界面主题，hl 为语言）"]
    end
    subgraph P2["persist:youtube-player"]
        C2["Cookie：主分区的副本，PREF.f6 改为播放页主题"]
    end
    MainPage["主页面"] --> P1
    Login["登录窗口"] --> P1
    Account["AccountService<br/>浏览器登录 / 导入 Cookie"] -->|"验证后写入"| P1
    subgraph P3["persist:analytics"]
        C3["Cookie：GA 的 _ga（app.youtube-desktop.invalid）"]
    end
    Analytics["统计页面（隐藏，GTM）"] --> P3
    Browser["浏览器壳页、内容视图"] --> P1
    Player["播放页"] --> P2
    P1 -->|"syncPlayerSession：先清空再复制<br/>时机：启动、打开播放页、主题或语言变化"| P2
```

播放页使用独立分区，是为了让播放页主题可以和主界面不同（YouTube 的主题由 `PREF.f6` 决定，同一分区只能有一个值）。两个分区都设置了同样的权限白名单（`fullscreen`、`clipboard-sanitized-write`、`mediaKeySystem`）、代理和 Accept-Language。

`ytdc-media` 协议（本地播放，6.10）的处理函数只注册在 `persist:youtube-player` 上，主分区不注册：主页面、内置浏览器、登录窗口请求 `ytdc-media://` 直接失败。播放页分区里的 YouTube 页面能发请求，但拿不到令牌。

下载组件、yt-dlp 不经过分区：组件从上游下载时用 `youtubeSession()` 的 `fetch` 和 `net.request`（取重定向地址），跟随客户端代理；yt-dlp 不读分区的代理，每个任务开始时用 `youtubeSession().resolveProxy('https://www.youtube.com')` 拿到 Chromium 实际使用的代理，转成 `--proxy`（`proxyFromPac`）。开启"下载时使用登录信息"时，只导出主分区 youtube.com 域的 Cookie 到临时文件，写回的内容丢弃，不同步回分区。

### 7.2 持久化

| 存储 | 位置 | 内容 |
| --- | --- | --- |
| electron-store | `userData/config.json` | `settings`：读出后由 `normalizeSettings` 逐字段校验，非法值回退默认，带版本迁移（v1 → v2）。`windowState`：`main` / `player` / `browser` / `mini` 的位置和尺寸，以及 `playerWasMini`。`theme`：最近一次页面主题。`deviceId`：增量更新的设备 ID。`lastVersion`：上次运行的版本，判断是否刚完成增量更新 |
| Chromium 分区 | `userData/Partitions/…` | 两个分区的 Cookie、缓存、站点数据 |
| 日志 | `userData/logs/main.log` | electron-log，单文件上限 5MB |
| 下载记录 | `userData/downloads.json` | `{ version: 1, records: [...] }`，新的在前。读出后逐条校验（`normalizeRecord`），非法的丢掉；失败、已取消的最多保留 50 条。1s 内的修改合并写入（先写临时文件再改名），退出前同步写一次。`filePath`、`dir` 只在主进程里，推给页面时去掉 |
| 下载缩略图 | `userData/downloads/thumbs/` | yt-dlp 写的 `<记录 ID>.jpg`，以及下载管理用的缩放缓存 `<记录 ID>-480.jpg`；记录删除或移除时一起删掉 |
| 下载组件 | `userData/components/` | `current.json`、`yt-dlp/<版本>/`、`ffmpeg/<版本>/`、`cache/`（yt-dlp 的解算缓存）、`.tmp/<sha256>.part`（可续传的下载临时文件，成功后删除，失败 / 退出保留，启动时清 7 天前的残留；[components.md](components.md) 第 3 节） |
| 登录 Cookie 临时文件 | `os.tmpdir()/ytdc-ck-<进程号>-<随机>/cookies.txt` | 只在开启"下载时使用登录信息"的任务运行期间存在，目录 0700、文件 0600，任务结束删除；启动时清理已退出进程留下的 |

`userData` 目录名跟随 `productName`，macOS 上是 `~/Library/Application Support/YouTube Desktop`。没有使用 electron-store 的 schema：schema 校验失败时构造函数会直接抛错，应用起不来。JSON 损坏时由 `clearInvalidConfig` 重建。

以下状态只保存在内存里：播放页和浏览器的打开状态、悬浮窗位置、当前缩放比例、主题缓存、`appState.quitting`、下载进度、文件是否还在、探测结果缓存、`ytdc-media` 令牌。

设置里的 `download`（保存目录、默认画质、并发数、使用登录信息、完成通知）保存在 `config.json` 的 `settings` 里。`download.dir` 只能经 `download:choose-dir` 的原生对话框修改，`settings:set` 里带 `dir` 时拒绝。

### 7.3 主题、语言、缩放如何作用到页面

| 维度 | 来源 | 作用方式 |
| --- | --- | --- |
| 主界面主题 | `mainTheme`（跟随系统 / 浅色 / 深色）+ `nativeTheme` | 写入主分区 `PREF.f6`（深色 `400`，浅色 `80000`）后重新加载；同时设置窗口底色（`#0f0f0f` / `#ffffff`）。本地页面在加载时通过同步通道 `app:main-theme` 读取主题（完整导航后仍是新值，`additionalArguments` 是窗口创建时的旧值）。播放窗口主题为跟随主窗口时，播放页和内置浏览器 header 跟着变 |
| 播放页主题 | `playerTheme`（跟随主界面 / 浅色 / 深色） | 写入播放页分区 `PREF.f6`，按原进度重新加载。只改 `html[dark]` 会让 YouTube 组件样式不一致，所以必须走 Cookie。内置浏览器 header（本地壳页）也用这个设置，直接切换 `html[dark]` 和底色 |
| 语言 | `language`（`zh` / `zh-TW` / `en`），配置里没有时按 `app.getPreferredSystemLanguages()` 用 `detectLanguage()` 选择（都不支持时为 `zh`）并写回配置 | 两个分区的 Accept-Language 和 `PREF.hl`；客户端文案由 preload 在页面加载时通过同步通道读取，切换后重新加载页面即可，不需要重启 |
| 广告屏蔽 | `adBlock`（默认打开） | preload 在页面加载时通过同步通道 `app:adblock` 读取，打开时在页面脚本之前安装主世界 hook 和样式；切换后重新加载页面（5.5） |
| 缩放 | `zoom`（50% 到 200%，共 10 档） | 每个 webContents 调用 `setZoomFactor`，导航后再校正一次。按 DIP 写死的值（窗口最小尺寸、交通灯位置）由 `zoom.ts` 换算；页面通过 `--ytdc-zoom` 预留交通灯空间 |

---

## 8. 安全设计

```mermaid
flowchart LR
    subgraph Untrusted["不可信：远程页面主世界"]
        YTJS["YouTube 和第三方脚本"]
        Hook["主世界 hook<br/>导航 hook：只调用 postMessage<br/>首页网格 / 栏目 hook：改写 YouTube 组件方法<br/>广告 hook：包装 JSON.parse 等，不发消息"]
    end
    subgraph Isolated["隔离世界：preload，sandbox"]
        Render["src/render 页面代码"]
        JSB["jsb"]
    end
    subgraph Main["主进程"]
        Router["IpcRouter 校验"]
        Classify["classify 再分类"]
        Handlers["业务处理"]
    end
    Hook -->|"postMessage + token"| Render
    YTJS -.->|"可以伪造 postMessage"| Render
    Render --> JSB
    JSB -->|"ipcRenderer"| Router
    Router --> Classify
    Classify --> Handlers
```

| 威胁 | 措施 |
| --- | --- |
| 页面脚本调用 Node 或 Electron API | `contextIsolation`、`sandbox`、`nodeIntegration: false`。不向主世界暴露任何对象，主世界 hook 用 `executeInMainWorld` 注入。导航 hook 只能 `postMessage`；首页网格 / 栏目 hook 会改写 YouTube 自己的网格和栏目控制器方法，但不接收任何客户端对象，参数只有断点表等数字，失败时退回 YouTube 默认排版（方案 home-grid 5.2、5.7） |
| 广告屏蔽替换主世界全局函数 | 广告 hook 包装 `JSON.parse`、`Response.prototype.json`、XHR `response` 和 iframe 的 `contentWindow` getter。页面脚本本来就能改这些函数，替换它们不会让页面多拿到权限。hook 不接收客户端对象（参数只有路径字符串），不 `postMessage`（页面能收到 message，等于告诉 YouTube 装了拦截器）；每个 hook 点单独 try，裁剪出错时返回原数据（5.5） |
| 页面伪造 hook 消息 | 隔离世界校验 `source`、`origin` 和每次加载随机生成的 token。即使伪造成功，主进程也只接受 `classify` 为 `video` 的地址，最坏结果是打开一个 YouTube 视频 |
| 非预期页面调用 IPC | 角色登记 + 通道白名单 + 顶层 frame + 页面 URL 校验（5.3）。浏览器内容视图、登录窗口不登记角色，不能调用 IPC |
| 主窗口被导航到任意站点 | `nav-guard` 分流加 `did-navigate` 兜底。主页面和播放页只停留在 youtube.com，站外地址进内置浏览器 |
| 权限滥用 | 两个分区只放行全屏、剪贴板写入、DRM 三项权限，通知、定位、摄像头、麦克风一律拒绝。下载完成的系统通知由主进程的 `Notification` 发出，不经过网页的通知权限 |
| 页面借手柄通道伪造可信输入 | `gamepad:input` 只能从隔离世界的 jsb 发出；主进程只接受当前响应页面，坐标要落在调用方自己的视图里，按键只接受白名单里的动作名，可信输入只发给调用方自己，每秒最多 120 次；站外网页只收壳页发起的滚轮。最坏情况等于用户在这个页面上点了一下或按了一个 YouTube 快捷键（6.11） |
| 嵌入其它内容 | 所有 webContents 禁止 `<webview>`（`will-attach-webview`） |
| 打开任意协议 | `openExternal` 只允许 `https:`、`http:`、`mailto:` |
| 页面让主进程打开任意路径 | `app:open-folder` 只接受 `userData`、`logs` 两个枚举值，路径在主进程里决定；下载相关见下面几行 |
| 打包版被打开开发者工具 | 只有用户在设置里开启开发模式并重启后才注册快捷键和菜单项 |
| 证书错误 | 保持 Chromium 默认行为，不注册 `certificate-error` 放行 |
| 日志泄露 | 不记录 Cookie、账号信息和完整请求头；日志里的地址只记录路径或 origin |
| 远程统计代码读取 YouTube 登录态 | GTM 容器只在隐藏页面里运行：独立分区 `persist:analytics`、不挂窗口、无 preload、不登记 IPC 角色、禁止导航和全部权限；不注入 YouTube 页面 |
| 浏览器登录的 DevTools 端口 | 只监听 127.0.0.1，端口由浏览器随机分配；使用客户端专用 profile，登录结束后立即关闭浏览器，退出登录时删除 profile |
| 导入无效 Cookie 覆盖现有登录 | 先在内存分区验证 `LOGGED_IN`，YouTube 明确返回未登录时不写入；粘贴内容限制 64 KB |
| 页面让主进程下载任意地址，或在地址里夹带 yt-dlp 参数 | `downloadTarget()` 只接受 YouTube 视频，用视频 ID 重建地址；参数数组 spawn，不经过 shell；地址放在 `--` 之后；`quality` 不在枚举内就拒绝 |
| 页面指定保存位置或要打开的文件 | 页面拿不到文件路径，播放、打开、在文件夹中显示、删除都只传记录 ID，路径在主进程里查；保存位置只能经 `download:choose-dir` 的原生对话框修改；"用系统播放器打开"只对 `mp4`、`m4a`、`mp3`、`mkv`、`webm` 生效 |
| 下载组件在传输中被篡改 | 只从 https 的上游下载；重定向地址要通过 `src/shared/components.ts` 的解析（同一站点、同一仓库或平台、版本号能当目录名）；每个文件和上游同一处发布的校验文件比对 SHA-256，先校验后解压；解压时拒绝目录穿越和越界的符号链接；自检失败不切换版本。不验签名，防不住上游本身被入侵（GitHub 仓库或 martin-riedl 的服务器被控制时，文件和校验文件可以一起被换掉，[components.md](components.md) 第 1 节） |
| YouTube 播放器脚本在本机执行 | yt-dlp 用客户端可执行文件以 `--permission` 运行解算脚本，Node 权限模型禁止文件、子进程、worker、原生模块；不传 `--remote-components`，不从网络拉取解算脚本 |
| 用户环境影响子进程 | `--ignore-config --no-plugin-dirs`、独立的 `--cache-dir`；子进程环境删掉 `NODE_*`、`ELECTRON_*`（再设 `ELECTRON_RUN_AS_NODE=1`）和 `HTTP(S)_PROXY` 等代理变量 |
| 登录 Cookie 泄露 | 默认不使用；开启后只导出 youtube.com 域，临时文件 0600、目录 0700，任务结束删除，启动时清理残留，不写回分区 |
| 下载日志泄露 | 只记任务 ID、视频 ID、错误码和最后一条 `ERROR:` 行；命令行只在开发环境记录，并去掉 `--cookies`、`--proxy` 的值；`[media]` 只记记录 ID 和状态码，不记路径和令牌 |
| 网页读取本地下载的文件 | `ytdc-media` 只注册在播放页分区；令牌 128 位随机、绑定一个 webContents、离开本地播放页即作废；处理函数只返回令牌对应记录的文件，检查普通文件和扩展名 |
| 本地页面被当成别的角色调用 IPC | `allowLocalPage` 按页面登记角色；`local:*` 再检查 `caller.localPage` 是本地播放页 |
| 下载管理里误删文件 | modal 内确认；`shell.trashItem` 移到废纸篓 / 回收站，可以恢复；主进程按记录 ID 查路径 |
| 本地页面加载远程内容 | 本地播放页的 CSP 没有脚本来源，只放行 `data:` 图片和 `ytdc-media:` 媒体；下载管理是主页面上的 modal，在启动页、网络错误页上打开时缩略图用 `download:thumb` 的 data URL |

有意接受的取舍：内置浏览器的内容视图和主界面共用 `persist:youtube`，按需求共享登录态，没有做分区隔离（方案 17.8）。这和普通浏览器的 Cookie 行为一致。

---

## 9. 平台差异

平台判断集中在 `src/main/env.ts`。`IS_MAC` / `IS_WIN` 决定窗口行为。`UI_PLATFORM` 决定注入的 UI，开发时可以用 `YTDC_UI_PLATFORM=win32` 在 Mac 上预览 Windows 布局。页面侧通过 `jsb.platform`（`isMacUi`、`hasWindowControls`）分支。

| 方面 | macOS | Windows | Linux |
| --- | --- | --- | --- |
| 标题栏 | `titleBarStyle: 'hidden'` 加交通灯。主窗口交通灯在 `{16, 28}`，播放页和浏览器在 `{12, 16}`（macOS 26 起为 `{12, 17}`） | 无标题栏，三键在页面 DOM 里自绘（`window-controls.ts`） | 与 Windows 相同 |
| 关闭主窗口 | 默认隐藏到托盘（新用户及 v2 迁移），可改为退出 | 同左 | 同左 |
| 所有窗口关闭后 | 不退出；点 Dock 图标重新显示或重建主窗口 | 退出 | 退出 |
| 菜单与导航快捷键 | 应用菜单：`Cmd+[`、`Cmd+]`、`Cmd+R`、`Cmd+,` | 无菜单栏，`before-input-event` 处理 `Alt+←/→`、`Ctrl+R`、`F5` | 无菜单栏，暂无导航快捷键 |
| 托盘图标 | `MacTemplate.png`，模板图，跟随菜单栏深浅色 | `WinTemplate.png` | `WinTemplate.png` |
| 托盘何时创建 | 启动即创建并常驻，与"关闭主窗口时"设置无关 | 同左 | 同左 |
| 双击标题栏 | 页面上报后等 250ms，系统没有处理就按 `AppleActionOnDoubleClick` 补做 | 由系统处理拖拽区域 | 由系统处理 |
| 老板键隐藏窗口 | `app.hide()`（同 ⌘H），全屏窗口也能隐藏，焦点交还给之前的应用 | 逐个 `hide()`，未实测 | 同 Windows；Wayland 下全局快捷键可能注册不上，未实测 |
| 下载：JS 运行时 | `<App>.app/Contents/Frameworks/<Name> Helper.app/…/<Name> Helper`（没有 Dock 图标），找不到时用主可执行文件 | `process.execPath`，未实测 | `process.execPath`（AppImage 挂载路径），未实测 |
| 下载：结束进程树 | 进程组 `SIGTERM`，3s 后 `SIGKILL` | `taskkill /PID <pid> /T /F`，`windowsHide`，未实测 | 同 macOS，未实测 |
| 下载：默认保存目录 | `app.getPath('downloads')` 下的 `youtube-desktop`（`~/Downloads/youtube-desktop`），第一次用到时创建 | 同左（`%USERPROFILE%\Downloads\youtube-desktop`），未实测 | 同左，未实测 |
| 下载：删除文件 | `shell.trashItem` 移到废纸篓 | 移到回收站；正在播放时先关闭本地播放页，未实测 | 依赖桌面环境的回收站，失败时提示，未实测 |
| 下载管理快捷键 | 应用菜单"窗口 → 下载"，⌘⇧J | 主页面 `before-input-event` 处理 Ctrl+Shift+J，未实测 | 同 Windows，未实测 |
| 安装包 | dmg + zip，arm64、x64 分别打包 | NSIS，x64、arm64 | AppImage + deb，x64 |
| 实测状态 | 已实测（方案 17.5、17.6） | 未实测 | 未实测 |

所有平台都有的行为：`Ctrl+Tab` 在主页面和播放页之间切换（Chromium 把它当作浏览器级快捷键，页面收不到，所以在主进程处理）；`G` 最大化 / 退出最大化当前窗口（macOS 上是系统的"缩放"，铺满屏幕可用区域，不进入全屏）；小窗期间主进程每 100ms 轮询鼠标位置，用来显示或隐藏悬浮条（Windows 的拖拽区域属于非客户区，页面收不到鼠标事件）。

---

## 10. 构建、打包与更新

```mermaid
flowchart LR
    subgraph Src["源码"]
        SE["src/index.ts<br/>主进程入口"]
        SM["src/main"]
        SA["src/main/assets"]
        SP["src/preload"]
        SR["src/render<br/>Vue SFC、CSS ?inline"]
        SS["src/shared"]
        RES["resources<br/>本地页面、图片"]
    end
    subgraph Vite["pnpm build:vite（electron-vite）"]
        OE["app/index.js<br/>只去掉类型，不打包"]
        OM["app/main/index.js<br/>ESM，dependencies 外置"]
        OA["app/main/assets<br/>原样复制"]
        OP["app/preload/main.cjs、player.cjs、browser.cjs<br/>CJS 单文件，Vue 打进去"]
    end
    subgraph Builder["pnpm build:pkg（electron-builder）"]
        ASAR["app.asar<br/>app、resources、package.json"]
        MAC["macOS：dmg + zip"]
        WIN["Windows：NSIS"]
        LNX["Linux：AppImage + deb"]
        UPD["dist/update-平台-v版本.zip<br/>scripts/after-build.js"]
    end
    SE --> OE
    SM --> OM
    SS --> OM
    SA --> OA
    SP --> OP
    SR --> OP
    SS --> OP
    OE --> ASAR
    OM --> ASAR
    OA --> ASAR
    OP --> ASAR
    RES --> ASAR
    ASAR --> MAC
    ASAR --> WIN
    ASAR --> LNX
    ASAR --> UPD
```

| 命令 | 作用 |
| --- | --- |
| `pnpm build` | `build:vite` 后接 `build:pkg` |
| `pnpm build:vite` | electron-vite 构建到 `app/` |
| `pnpm build:pkg` | 打当前系统的安装包到 `dist/` |
| `pnpm build:pkg:mac` / `:win` / `:linux` | 指定平台打包 |

构建上的几个硬约束（`electron.vite.config.ts`）：

- 主进程必须是 ESM，因为 electron-store 12 只提供 ESM。
- preload 必须是 CJS 单文件，因为 sandbox 下 preload 不能用 ESM，也不能 `require` 本地文件。所以设置了 `isolatedEntries: true`、`externalizeDeps: false`。
- electron-vite 用 SSR 模式构建 preload，`vueForPreload()` 强制让 plugin-vue 按客户端编译 SFC。
- 主进程静态资源原样复制，不用 `?asset`：带 hash 的文件名会让 macOS 托盘图标的 `Template` 后缀和 `@2x` 查找失效。
- 主进程入口 `src/index.ts` 只用 Oxc 去掉类型，生成 `app/index.js`，不打包：它要在运行时决定加载哪份 `app/main/index.js`，依赖和相对路径都留到运行时解析。`app/` 下除了 `app/README.md`（客户端介绍和使用说明，直接维护在仓库里，随 `app/**` 打进 app.asar）都是构建输出，不进 git。

**全量更新**（[updater-app.md](updater-app.md)）：electron-updater 只在打包后、并且存在 `app-update.yml`（即配置了 `publish`）时启用。启用后启动 10s 检查一次，之后每 6 小时检查一次，自动下载，退出时安装，不强制更新。当前 `publish: null`，更新状态为 `disabled`。

**增量更新**（[updater-patch.md](updater-patch.md)）：只替换应用代码（app.asar），Electron 不变。主进程（`src/main/update`）按 `https://cntower.org.cn/youtube/update.json` 的灰度配置下载新版本的 app.asar 到 `userData/Resource`；下次启动时入口 `app/index.js`（`package.json` 的 `main`）判断要加载增量包还是安装包的 `app/main/index.js`。`dist/update-<平台>-v<版本>.zip`（如 `update-mac-v0.1.0.zip`）就是发布用的增量包，每个平台一个。

---

## 11. 可观测性与调试

**日志**写在 `userData/logs/main.log`。页面侧通过 `app:log` 上报，同一条消息只发一次。

| 日志前缀 | 含义与用途 |
| --- | --- |
| `[nav] fallback … hit` | 兜底拦截命中，说明前面的拦截层漏掉了入口，通常是 YouTube 改版 |
| `[grid] 首页列数未生效…` | 隔离世界核对发现首页列数不是规则值，说明网格 hook 没装上或被 YouTube 改版绕过（方案 home-grid 5.4） |
| `[grid] 首页栏目列数未生效…` | 隔离世界核对发现首页视频栏目（"重大新闻"等）列数不是规则值，说明栏目 hook 没装上或被 YouTube 改版绕过（方案 home-grid 5.4、5.7） |
| `[ipc] rejected …` | 调用方校验失败，附带原因（未登记、角色不符、非顶层 frame、URL 不符） |
| `[mode] switched` / `switch failed` | 窗口模式切换结果和恢复进度 |
| `[boss] shortcut … registered` / `not registered` | 老板键注册结果，`not registered` 说明组合键被其它应用占用（6.8） |
| `[boss] hide n window(s)` / `show n window(s)` / `app brought back while hidden` | 老板键隐藏、显示，以及隐藏期间从别的入口叫回来 |
| `[boss] off` / `recording shortcut` / `recording captured …` / `recording canceled` | 老板键关闭；设置页录制组合键的开始和结果 |
| `[player]` / `[browser]` | 承载的打开、关闭、小窗切换 |
| `[gamepad] responder …` / `rejected input …` | 手柄的响应页面变化；`gamepad:input` 被拒绝的原因（不是响应页面、坐标越界、超频等），同一原因每个页面只记一次 |
| `[page:*] [gamepad] connected …` / `卡片选择器没有命中` / `k 键没有切换播放状态` | 手柄连接（只记数量和是否标准布局）；YouTube 改了卡片 DOM；k 键 500ms 内没有切换播放状态（只留痕，不补救） |
| `[net] main frame load failed` | 主窗口加载失败，显示网络错误页，附带当前代理模式 |
| `[login]` | 登录窗口打开、完成、被 Google 拒绝 |
| `[page:main]` / `[page:player]` | 页面上报，比如选择器找不到节点、YouTube 播放器报错 |
| `[adblock] network on` / `off` | 广告屏蔽的网络层开关状态，启动和切换时各一条 |
| `[page:player] [adblock] fallback ad-showing hit on /watch` | 播放器还是进入了广告状态，L3 把广告拖到结尾。说明 L1 漏了，通常是 YouTube 改了取数路径或字段名（5.5） |
| `[page:player] [theater] X 键转发的 T 键没有切换…` | X 键转发的 T 键 1s 后没有切换剧场模式，说明 YouTube 的快捷键处理改了（方案 theater 4.3） |
| `[process] … gone` / `[render] wc#… gone` / `[preload] … failed` | 子进程崩溃、渲染进程退出、preload 异常 |
| `[download] queued / start / done / paused / canceled <任务 ID>` | 下载任务的状态变化，`start` 带视频 ID、画质和 yt-dlp 版本 |
| `[download] <任务 ID> failed (<错误码>, exit n): ERROR: …` | 下载失败和最后一条 ERROR 行。`bot-check` 频繁出现说明出口 IP 被 YouTube 要求验证；`extractor` / `http-403` 说明 yt-dlp 可能需要更新（会触发一次 `[component] check (failure)`） |
| `[download] probe <视频 ID> ok in …ms` / `failed (…)` | 画质探测结果和耗时 |
| `[component] download <host><path>` / `<名称> <版本> ready` | 从上游下载了哪个文件、装好了哪个版本（[components.md](components.md)） |
| `[component] failed (<原因>): …` / `resolve failed: …` | 安装或更新失败：`network` 上游访问不了、`verify` SHA-256 和上游校验文件对不上、`download` 下载或解压失败、`selftest` 装好后运行不了；`resolve failed` 是弹层打开时向上游查版本和体积失败 |
| `[component] check (<原因>)` / `yt-dlp <版本> is up to date` | yt-dlp 检查更新（`startup`、`interval`、`failure`、`user`）和结果 |
| `[media] <记录 ID> → 404 / 416`、`unknown token → 404` | 本地播放协议的拒绝。`unknown token` 是令牌已作废或被伪造 |
| `[ipc] rejected local:… not local player page` | YouTube 播放页调用了本地播放页的通道 |

**开发专用环境变量**（只在未打包时生效）：

| 变量 | 作用 |
| --- | --- |
| `YTDC_PROXY=<url>` | 临时代理，覆盖用户设置，不写入配置 |
| `YTDC_USER_DATA=<dir>` | 独立数据目录。单实例锁按数据目录区分，可以和正在使用的实例并行运行 |
| `YTDC_DEBUG_PORT=<port>` | 打开 Chromium 远程调试端口，只监听 127.0.0.1 |
| `YTDC_INACTIVE=1` | 窗口不抢前台、全部静音、被遮挡时不停止渲染，用于后台跑自动化验证 |
| `YTDC_UI_PLATFORM=win32` | 在 Mac 上预览 Windows 的注入 UI |

未打包时主进程还挂了 `globalThis.__ytdcDownloads`（`DownloadService`）、`__ytdcOpenDownloads(focus, entry)`（和 `download:open-page` 同一个入口，打开下载管理 modal）、`__ytdcPlayers`、`__ytdcBrowsers`、`__ytdcSwitchMode`，手柄的三个见 6.11，给 `verify-download` skill 驱动：画质弹层和下载管理在 closed Shadow DOM 里，Playwright 点不到里面的按钮。

---

## 12. 测试

| 类型 | 现状 |
| --- | --- |
| 单元测试 | `tests/unit/` 下 `src/shared` 的纯函数测试（URL 分类、设置校验、广告规则、下载的参数 / 输出解析 / 错误分类 / Range / 记录校验 `download.spec.ts`、组件来源和地址解析 `components.spec.ts`、zip 解压 `archive.spec.ts` 等，解析用例取自真实的 yt-dlp 输出），以及 `adblock-main-world.spec.ts`：把主世界的广告 hook 放进 `node:vm` 新上下文执行，确认它不依赖外部变量。用 Playwright Test 运行，不启动 Electron |
| 类型检查 | `pnpm typecheck`：tsc 检查主进程，vue-tsc 检查页面与 preload |
| 固定页面 e2e、线上冒烟 | 方案 14.1 已有设计，尚未实现 |
| 手工验证 | macOS 上按方案 14.3 的用例实测，记录在方案 17.6。需要真实指针的项和 Windows 项待测 |
| 下载功能 | `.claude/skills/verify-download` 驱动真实应用跑组件安装、下载、暂停 / 继续 / 取消 / 下载中删除、主界面下载按钮和下载管理 modal、本地播放和 `ytdc-media` 的访问控制，组件按真实上游安装 |

`src/shared` 是纯函数，优先在这里补单元测试。

---

## 13. 扩展指南

### 13.1 新增 IPC 通道

1. 在 `src/shared/ipc.ts` 的 `SendChannels` / `InvokeChannels` / `PushChannels` 中加通道和载荷类型。Send / Invoke 通道还要在 `SEND_ROLES` / `INVOKE_ROLES` 里写上允许的角色，漏写会编译失败。
2. 在 `src/main/index.ts` 的 `registerIpc()` 里用 `onSend` / `onInvoke` 注册 handler。需要主动推送时用 `push(wc, channel, payload)`。
3. 页面侧用 `jsb.send` / `jsb.invoke` / `jsb.on`，类型自动推导。
4. 载荷里有 URL 的，在 handler 里用 `classify` 再判断一次，不要直接使用页面给的地址。

### 13.2 新增设置项

1. `src/shared/settings.ts`：在 `Settings`、`DEFAULT_SETTINGS`、`SettingsPatch` 中加字段，在 `normalizeSettings` 和 `applySettingsPatch` 中加校验。字段语义改变时提升 `version` 并在 `SettingsService` 里写迁移。
2. `tests/unit/settings.spec.ts` 补校验用例。
3. `src/render/settings/App.vue` 加界面；`src/shared/i18n/zh.json`、`en.json` 加文案。
4. 需要立即生效的，在 `index.ts` 的 `settings().onChange` 里加联动。

### 13.3 适配 YouTube 改版

1. 看日志里的 `[nav] fallback … hit` 和 `[page:*]` 选择器告警，确定失效点。
2. 选择器改 `src/render/shared/selectors.ts`（对照方案附录 A）。布局覆盖改 `src/render/shared/css/*.css`。站内跳转识别改 `main-world-hook.ts`。
3. URL 规则改 `src/shared/urls.ts`，并补 `tests/unit/urls.spec.ts`。

### 13.4 新增一种承载页面

1. `src/shared/ipc.ts` 的 `Role` 加新角色。
2. `src/preload/<role>.ts` 新增入口，并加到 `electron.vite.config.ts` 的 preload `input` 中。`webPreferences(role)` 按角色名加载 `<role>.cjs`。
3. 创建 webContents 后调用 `registerContents(wc, role, host)`，加载远程页面的还要挂 `attachNavGuard`。
4. 需要在单窗口模式下盖住主页面的，复用 `setMainCovered`，并在移除视图后恢复交通灯和焦点（参考 `PlayerManager.restoreAfterBrowser`）。

### 13.5 新增语言

按 `src/shared/i18n/index.ts` 顶部的说明操作：在 `LANGUAGES` 里加一项（含 Accept-Language 和 `hl`），新增 JSON 词表，在 `MESSAGES` 中注册。

---

## 14. 架构决策索引

| 决策 | 主要理由 | 详见 |
| --- | --- | --- |
| 用 `loadURL` / `WebContentsView` 承载远程页面，不用 iframe、webview | youtube.com 带 `X-Frame-Options: SAMEORIGIN`；webview 官方不推荐 | 方案 3、4.2 |
| 注入 UI 用 DOM API 创建；设置 modal 用 Vue + closed Shadow DOM | YouTube 的 CSP 要求 Trusted Types，`innerHTML` 会被拦截；Vue 会自建 Trusted Types 策略 | 方案 3、4.3 |
| 主进程不引入框架，IPC 契约集中声明 | 规模小；契约集中便于校验和审查 | 方案 4.4 |
| Windows 三键自绘，不用 `titleBarOverlay` | 小窗要随悬浮条隐藏三键，header 高度会在 56px 和 48px 之间切换 | 方案 4.5 |
| 切换窗口模式时销毁重建，按进度重新打开 | 在两种承载之间迁移 webContents 的状态和事件太复杂 | 方案 9.1 |
| 播放页使用独立分区 | 播放页主题要能和主界面不同 | 方案 8.10 |
| 保留 Electron 默认 UA，不伪装 Chrome | 伪装后约 45s 断流（`ump.spsrejectfailure`），对登录也没有帮助 | 方案 17.2 |
| Google 登录走独立窗口，被拒绝时降级 | 无边框主窗口里的登录页没有返回入口和拖拽区域；Google 拒绝内嵌浏览器 | 方案 17.3 |
| 兜底登录：本机浏览器登录、手动导入 Cookie，写入前验证 | Google 只允许真正的浏览器登录；密码不经过客户端；无效 Cookie 不覆盖现有登录 | 方案 17.9 |
| 视频拦截分三层加兜底 | 视频入口太多，单靠一层会漏 | 方案 7.8 |
| 启动页、网络错误页用本地页面，挂同一套 header | 被墙或代理失效时不白屏，用户仍能改代理 | 方案 17.4 |
| 缩放用 `setZoomFactor`，全局统一比例 | 不改页面 CSS，所有窗口一致 | 方案 17.7 |
| 站外链接进内置浏览器，共用主分区，内容视图禁用 WebGL | 共享登录态；WebGL 残留的 GPU 合成状态会让主窗口黑屏 | 方案 17.8 |
| 设置不用 electron-store schema，读出后逐字段校验 | schema 校验失败会让应用起不来 | `src/main/store.ts` |
| 广告在页面主世界里删，不用 `@ghostery/adblocker-electron`、不在主进程改响应 | ghostery 用 `webContents.executeJavaScript` 注入，晚于页面脚本，拦不住视频广告；`webRequest` 改不了响应体；`protocol.handle` 接管 https 有 seek、Cookie 问题 | ad-block 2.3、3.1 |

---

## 15. 已知限制与技术债

| 项 | 影响 | 处理方向 |
| --- | --- | --- |
| Windows、Linux 未实测 | 三键、托盘、系统缩放、`WebContentsView` 在 Windows 上的表现（方案 9.7）均未验证 | 需要 Windows / Linux 机器按方案 14.3 复测 |
| Linux 没有导航快捷键 | `Alt+←/→`、`Ctrl+R` 只在 `IS_WIN` 下注册，Linux 也没有菜单栏 | 把快捷键条件改为非 macOS |
| 自动化测试只有少量单元测试 | 改版和回归主要靠手测；播放页剧场模式有一个驱动真实应用的场景（`.claude/skills/drive-player-page`），不在 `pnpm test` 里 | 落地方案 14.1 的固定页面用例和线上冒烟用例 |
| 依赖 YouTube 非公开实现 | `yt-navigate` 结构、选择器、CSS 变量、`PREF` 字段、首页网格控制器字段（`refreshGridLayout`、`reflowContent`、`elementsPerRow` 等）、首页栏目控制器字段（`refreshGridLayoutNew`、`useResponsiveGrid`、`sizing` 等）、剧场模式的属性和容器（`ytd-watch-flexy[theater]`、`#full-bleed-container`）、合成按键能触发 T 键、player 响应里的广告字段名和 `ad-showing` 类名随时可能变化 | 兜底日志加线上冒烟用例，尽早发现；首页网格和栏目 hook 失效时退回 YouTube 默认列数并写 `[grid]` 告警；广告裁剪失效时 L3 兜底并写 `[adblock] fallback` 告警 |
| 广告屏蔽有屏蔽不了的部分 | 插在视频流里的广告（SSAP）、播放前的假缓冲；YouTube 检测到后可能限制播放 | 设置里可以关闭；规则随增量更新修复（ad-block 7、11） |
| 主进程有少量 `executeJavaScript` 进入播放页 | 读取播放进度（`readResume`）、悬浮窗过渡、等待首帧，是"主进程不读 DOM"原则的例外 | 范围小且有超时；如果继续增加，改为页面通过 IPC 上报 |
| 全量更新未打通 | `publish: null`，electron-updater 不检查更新；只有增量更新可用，改 Electron 版本、`app/index.js` 时没有途径推给已安装的用户 | 确定更新源后配置 `publish` |
| `index.ts` 职责集中 | 组合根和全部 IPC handler 在同一个文件（约 450 行） | 通道继续增加时，按领域拆出 `registerXxxIpc()` |
| 下载依赖 `runAsNode` fuse | yt-dlp 的 JS 运行时是客户端自己的可执行文件加 `ELECTRON_RUN_AS_NODE=1`；以后为了加固关闭这个 fuse，下载会失效 | `electron-builder.js` 有意不配置 fuses；要关闭时先多加一个 QuickJS-ng 下载来源，改用它当 JS 运行时（方案 download 7.2） |
| 下载功能 Windows、Linux 未实测 | JS 运行时路径、`taskkill` 结束进程树、`windowsHide` 不闪窗口、回收站、杀毒软件对 PyInstaller 程序的误报都没验证；zip 里的可执行文件名已从真实 zip 的中央目录核对（2026-12-17），Windows 的 FFmpeg 整包在 macOS 上解压过；martin-riedl 的 Linux 构建动态链接 glibc，太旧的发行版可能运行不了 | 有机器后按方案 download 第 17 节复测 |
| YouTube 的机器人验证 | 2026-12-17 实测，通过代理出口时约一半的 yt-dlp 请求被要求"Sign in to confirm you're not a bot"；探测重试 1 次、下载自动重试 2 次后仍可能失败 | 坚持不生成 PO Token（方案 17.2）；等 yt-dlp 跟进，新版本发布后客户端自动更新；用户可以开启"下载时使用登录信息"（有账号风险） |
| 首次下载组件体积大 | macOS arm64 约 113 MB，Windows x64 约 230 MB（上游只有含 ffplay、文档的 FFmpeg 整包），其它平台约 100~124 MB（[components.md](components.md) 第 4 节） | 二期考虑精简版 FFmpeg（方案 download 6.2） |
| 下载组件不验签名 | 上游（GitHub 仓库、martin-riedl 的服务器）被入侵时客户端发现不了；也没有远程关闭下载、暂缓有问题的上游版本的手段，上游发了坏版本只能等上游修复或发客户端更新 | 2026-12-17 有意的取舍，换来不用维护服务器、清单和签名密钥（[components.md](components.md) 第 1 节） |
| 发布信息是占位值 | `appId`、deb 的 `maintainer`、图标是占位；macOS 签名和公证未配置，`mac.identity: null` 跳过签名 | 发布前替换；签名时删掉 `identity: null`，签名凭据由 CI 环境变量提供 |
