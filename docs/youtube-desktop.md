# YouTube 桌面客户端技术方案

## 1. 概述

用 Electron 承载 `https://www.youtube.com` 网页，做一个 macOS / Windows 桌面客户端。页面内容（首页、搜索、频道、订阅、播放器）全部使用 YouTube 官方网页，客户端只做三件事：

- 窗口：主窗口负责浏览，播放窗口负责播放，支持多窗口 / 单窗口两种窗口模式；
- header：主窗口沿用 YouTube 网页自带的 header，只做平台适配和按钮注入；播放窗口隐藏 YouTube header，换成客户端自己的 header；
- 播放窗口能力：回到主界面、固定（置顶）、小窗播放。

| 项目 | 内容 |
| --- | --- |
| 目标平台 | macOS 12+（Apple Silicon / Intel）、Windows 10 / 11 |
| 页面来源 | `https://www.youtube.com`（远程网页，不打包页面代码） |
| Electron | 45.x（2026-12-04 npm 最新为 45.6.1，第 3 节的验证基于该版本） |
| 默认窗口模式 | 单窗口（首次打开；之后记住用户的选择） |
| 应用名 / 图标 | `YouTube Desktop`，自绘占位图标（13.3） |
| 文档状态 | 第一版，2026-12-04；同日按实现结果补充（第 17 节） |

参考项目中可以直接借鉴的部分：

| 参考点 | 参考项目位置 | 本方案的处理 |
| --- | --- | --- |
| 播放页 header（回到主界面、置顶、小窗、Windows 三键） | `src/render/components/player/PlayerHeader.vue` | 交互和尺寸照搬（48px、mac 左侧 65px 留白），实现改为向 YouTube 页面注入 DOM |
| 小窗 header | `src/render/components/player/PlayerMiniHeader.vue` | 同上，渐变悬浮条，悬停显示 |
| 窗口参数与交通灯位置 | `src/main/config/window-config.ts`、`src/main/window/window.factory.ts` | 播放窗口沿用 `{ x: 12, y: 16 }`；主窗口按 YouTube 56px header 重新计算 |
| 小窗进入 / 退出 | `src/main/window/window.service.ts` 的 `miniPlayerWindow` / `unminPlayerWindow` | 沿用"两套窗口状态 + 锁定宽高比 + 鼠标轮询"的做法 |
| 单窗口模式 | `specs/single-win-mode.md`、`src/main/window/window-host.service.ts` | 沿用"逻辑窗口与承载方式分离"的思路，只有播放页一种嵌入页面，规模小很多 |
| 主进程框架 | NestJS + 自定义 IPC 层 | 不引入 NestJS，见 4.4 |

## 2. 需求

### 2.1 主窗口

- 加载 `youtube.com`，使用网页默认 header（masthead）。
- macOS：
  - 左上角显示系统交通灯（红绿灯）；
  - YouTube 的菜单按钮和 logo 整体右移，给交通灯让位；
  - logo 右侧依次显示后退、前进、刷新、设置、主题五个按钮；
  - 点击设置弹出客户端设置 modal。
- Windows：
  - 不显示交通灯，菜单按钮和 logo 保持 YouTube 默认位置，logo 右侧同样显示五个按钮；
  - header 右侧内容（通知、头像等）整体左移，最右侧放最小化、最大化 / 还原、关闭三键。
- 主窗口默认不播放普通视频；Shorts 例外，默认在主窗口内浏览和播放（7.14）。点击普通视频后在播放窗口打开。

### 2.2 播放窗口

- 加载 YouTube 播放页（`/watch`、`/live`；Shorts 通过主窗口右上角的“在播放页中打开”入口打开，7.14），隐藏 YouTube 默认 header。
- 顶部是客户端 header，交互参考 B 站客户端播放页：
  - 左侧：回到主界面；
  - 中间：视频标题；
  - 右侧：固定（置顶）、小窗播放；Windows 再加三键。
- 小窗播放：窗口缩小、置顶、锁定视频宽高比，header 变为悬停显示的悬浮条。

### 2.3 窗口模式

- 客户端设置中提供"多窗口模式 / 单窗口模式"；首次打开默认单窗口，之后记住用户的选择。
- 多窗口：主窗口、播放窗口是两个独立窗口。
- 单窗口：播放页铺满主窗口显示，"回到主界面"后播放页缩为主窗口右下角的悬浮窗继续播放。
- 切换后立即生效，已打开的播放页按新模式重新打开，并从原进度继续播放。

### 2.4 非目标

- 不重写 YouTube 页面，不替换播放器，不调用 YouTube Data API。
- 不处理付费 / DRM 内容（见第 15 节）。
- ~~不提供视频下载~~：2026-12-17 起支持下载视频（yt-dlp 子进程，组件在首次使用时下载），付费 / DRM 内容仍不处理，见 [specs/2026-12-17-download-videos.md](../specs/2026-12-17-download-videos.md)。
- ~~不去广告~~：2026-12-15 起默认屏蔽广告，设置里可以关闭（17.11、[specs/2026-12-15-ad-block.md](../specs/2026-12-15-ad-block.md)）。
- 不支持 Linux（技术上可行，一期不测试、不发布）。

## 3. 已验证的关键事实

方案中的关键假设在 2026-12-04 做过验证。环境：macOS，Electron 45.6.1（Chromium 156），`contextIsolation: true`、`sandbox: true`；另用 Chrome 158 检查 YouTube 的 DOM 和样式。

| # | 结论 | 对方案的影响 |
| --- | --- | --- |
| 1 | `youtube.com` 响应头带 `X-Frame-Options: SAMEORIGIN` | 不能用 `<iframe>` 嵌入，用 `BrowserWindow.loadURL` / `WebContentsView` 承载 |
| 2 | CSP 带 `require-trusted-types-for 'script'`。preload（隔离世界）中给 `innerHTML` 赋值、`DOMParser.parseFromString` 都会被拦截；`document.createElement` / `createElementNS` 正常；`trustedTypes.createPolicy` 可以创建任意名称的策略（CSP 中没有 `trusted-types` 指令） | 注入 UI 一律用 DOM API 创建节点，不用 `innerHTML` 拼模板（7.5） |
| 3 | Vue 3.5.47 的 `runtime-dom` 会自行创建名为 `vue` 的 Trusted Types 策略 | 设置 modal 可以用 Vue（7.7） |
| 4 | `webFrame.insertCSS` 在 YouTube 的 CSP 下生效；在 preload 顶层（`document.readyState` 为 `loading`）调用，`#masthead-container` 第一次出现时就已经是 `display: none` | 播放窗口隐藏 header 不会闪 |
| 5 | Shadow DOM（`mode: 'closed'`）+ `adoptedStyleSheets` 样式正常生效 | 设置 modal 用 Shadow DOM 隔离样式 |
| 6 | 隔离世界读取 `yt-navigate` 事件的 `detail` 得到 `null`，但在捕获阶段调用 `stopImmediatePropagation()` 能阻止 YouTube 站内跳转 | 需要读取跳转目标时，监听要装在主世界 |
| 7 | `contextBridge.executeInMainWorld` 可用。装在主世界的 `yt-navigate` 捕获监听能读到 `detail.endpoint.watchEndpoint` 和 `commandMetadata.webCommandMetadata.url`（如 `/watch?v=JlZSZCKQqYM`），拦截后页面地址不变，再用 `postMessage` 把地址交给隔离世界 | 视频拦截的主路径（7.8） |
| 8 | masthead 高 56px，结构为 `#container > #start / #center / #end`，`#container` 左右内边距 16px；`#start` 内依次是 `#back-button`（默认隐藏）、`#guide-button`（40×40）、`#logo` | 主窗口 header 的适配点（7.3、7.4） |
| 9 | 视口 1400px 时侧栏常驻；1100px 时侧栏变为浮层抽屉，抽屉自带一份菜单按钮 + logo 的 header，位于 y=0，`z-index` 2030，高于 masthead 的 2020 | macOS 下抽屉 header 同样要给交通灯让位，并设为不可拖拽（7.3、7.6） |
| 10 | 播放页 `#page-manager` 的 `margin-top` 为 56px；播放器高度由 `ytd-watch-flexy` 上的 `--ytd-watch-flexy-masthead-height` 等变量计算，变量设在 `ytd-watch-flexy` 自身，只覆盖 `ytd-app` 上的变量不生效 | 覆盖时直接写在 `ytd-watch-flexy` 上；改为 48px 后默认布局和影院模式的播放器位置正确（实测 1100×720 视口影院模式播放器为 y=48、1100×551） |
| 11 | 把 `#movie_player` 用 CSS 固定铺满视口后派发一次 `resize` 事件，播放器按新尺寸重新布局（视频 1100×619 居中、控制栏铺满宽度）；去掉样式后恢复原布局 | 小窗、悬浮窗只需切换页面样式，播放不中断（8.6） |
| 12 | 文档级读取不到 `--yt-spec-text-primary` 等主题变量（为空，或指向混淆过的变量名）；暗色主题由 `html[dark]` 属性表示 | 客户端 UI 自带一套颜色，按 `html[dark]` 切换 |
| 13 | Electron 45 默认使用系统代理（本机代理 127.0.0.1:7890 下无需配置即可打开 YouTube）；`WebContentsView`、`webContents.navigationHistory` 可用 | 代理默认跟随系统；单窗口模式用 `WebContentsView` |

未验证、需要在 M0 完成的事项见 16.2。

## 4. 技术选型

### 4.1 技术栈

| 项 | 选择 | 说明 |
| --- | --- | --- |
| 运行时 | Electron 45.x | 使用 `WebContentsView`（`BrowserView` 自 Electron 30 起已废弃）、`contextBridge.executeInMainWorld` |
| 语言 | TypeScript | 主进程、preload（jsb）、render 页面共用类型 |
| 构建 | electron-vite 6 | 主进程、两个 preload 入口分别构建；render 页面代码打进对应 preload 的单个 CommonJS 文件（sandbox 下 preload 不能加载其它本地模块） |
| 注入 UI | 原生 DOM（header 按钮）+ Vue 3.5（设置 modal） | 见 4.3 |
| 存储 | electron-store 12 | 设置、窗口位置；12.x 只提供 ESM，主进程按 ESM 构建 |
| 打包 / 更新 | electron-builder 26 + electron-updater 6 | macOS dmg + zip（签名、公证），Windows NSIS |
| 测试 | Playwright（`_electron`） | 见第 14 节 |

### 4.2 页面承载方式

| 方式 | 结论 |
| --- | --- |
| `<iframe src="https://www.youtube.com">` | 被 `X-Frame-Options` 拒绝，不可行 |
| `<webview>` | 官方不推荐，且需要本地壳页面，层级和事件都多一层，不采用 |
| `BrowserWindow.loadURL` | 主窗口、多窗口模式的播放窗口采用 |
| `WebContentsView` | 单窗口模式下播放页挂在主窗口上，采用 |

需求里的"网页嵌入"在本方案中指 Electron 直接加载远程网页，客户端 UI 通过 preload 创建的 jsb 桥和 `src/render` 里的页面代码注入到网页里，没有本地壳页面。

### 4.3 客户端 UI 放在哪里

**header 按钮、播放页 header**：注入到 YouTube 页面，用 `document.createElement` / `createElementNS` 直接创建节点。数量少，结构固定，不需要框架。

**设置 modal**：两种做法对比：

| 维度 | A. 页面内 Shadow DOM（采用） | B. 盖在主窗口上的透明 `WebContentsView`，加载本地页面 |
| --- | --- | --- |
| 实现量 | 一个挂载点，显示 / 隐藏改 CSS | 视图创建、布局、焦点、Esc、窗口缩放都要处理 |
| 与 YouTube 的隔离 | Shadow DOM 隔离样式；需要拦截键盘事件，避免触发 YouTube 快捷键 | 完全隔离，不受 Trusted Types 影响 |
| Windows 拖拽区域 | 不涉及 | 宿主页面的拖拽区域会盖过上层视图（参考项目在 Electron 22 上实测），要先清掉主页面的拖拽区域 |
| 受 YouTube 改版影响 | 只依赖 `document.body` | 不受影响 |

选择 A。B 的优势在于完全隔离，但多出的视图管理和 Windows 拖拽问题成本更高。如果 YouTube 以后在 CSP 中加入 `trusted-types` 指令限制策略名，Vue 无法创建策略，再改为 B。

### 4.4 主进程结构

参考项目用 NestJS 组织几十个模块。本项目主进程只有窗口、导航、设置三块逻辑，按功能分目录、用普通 class 和函数组织即可。保留参考项目两个做法：

- IPC 通道集中声明在 `src/shared/ipc.ts`，主进程、preload 都从这里引用；
- preload（`src/preload/jsb.ts`）只创建 IPC jsb 对象，提供 `send` / `invoke` / `on` / `log` / `insertCSS` / `executeInMainWorld`；`src/render` 的页面代码只通过 jsb 方法和主进程交互；
- 每个通道声明允许的调用方（主窗口页面 / 播放页面），在统一入口校验（6.3）。

### 4.5 Windows 三键：自绘还是系统

Electron 提供 `titleBarOverlay`，由系统绘制三键，Windows 11 悬停最大化按钮时有贴靠布局（Snap Layouts）浮层。没有采用，原因：

- 小窗需要三键随 header 悬停显示、移开隐藏，系统三键不能隐藏；
- 单窗口模式下 header 高度在 56px 和 48px 之间切换，悬浮窗、小窗也各有布局，自绘更好控制；
- 与参考项目一致。

代价是失去 Snap Layouts 浮层（`Win + Z` 和拖到屏幕边缘贴靠仍然可用）。

## 5. 总体架构

### 5.1 进程与职责

```mermaid
flowchart LR
    subgraph Main["主进程"]
        WM["WindowManager<br/>主窗口 / 播放窗口"]
        HOST["PlayerHost<br/>多窗口 / 单窗口承载"]
        NAV["NavGuard<br/>导航拦截 / 外链"]
        IPC["IpcRouter<br/>调用方校验"]
        ST["Settings<br/>electron-store"]
    end
    subgraph MainPage["主窗口：youtube.com"]
        MP["render/main<br/>header 适配 / 五个按钮 / 三键 / 设置 modal / 视频拦截"]
        JSB1["jsb（src/preload）<br/>send / invoke / on"]
        MW1["主世界 hook<br/>yt-navigate 拦截"]
    end
    subgraph PlayerPage["播放窗口：youtube.com/watch"]
        PP["render/player<br/>隐藏 masthead / 播放页 header / 小窗 / 悬浮窗"]
        JSB2["jsb（src/preload）<br/>send / invoke / on"]
        MW2["主世界 hook<br/>站内跳转分流"]
    end
    MW1 -- postMessage --> MP
    MW2 -- postMessage --> PP
    MP -- jsb 方法 --> JSB1
    PP -- jsb 方法 --> JSB2
    JSB1 --> IPC
    JSB2 --> IPC
    IPC --> WM
    IPC --> HOST
    IPC --> ST
    NAV --> HOST
```

- 主进程不解析 YouTube DOM。所有 DOM 适配都在 `src/render/`，YouTube 改版时改动集中在这里。
- preload 只创建 IPC jsb 对象（`src/preload/`），页面代码通过 `jsb.send` / `jsb.invoke` / `jsb.on` 等方法与主进程交互，不直接依赖 electron。
- 主世界 hook 只做一件事：读取 `yt-navigate` 的跳转目标，按规则拦截并通知隔离世界。其余逻辑都在隔离世界。
- `PlayerHost` 对外提供 `open`、`goMain`、`togglePin`、`enterMini`、`exitMini`、`close`，内部按窗口模式分别用播放窗口或主窗口内的视图实现。其它模块不关心当前是哪种模式。

### 5.2 目录结构

```text
youtube-desktop/
├─ docs/youtube-desktop.md
├─ electron.vite.config.ts
├─ electron-builder.js
├─ src/
│  ├─ main/
│  │  ├─ index.ts                 # 生命周期、单实例、session 初始化
│  │  ├─ session.ts               # 分区、UA、权限、代理
│  │  ├─ windows/
│  │  │  ├─ main-window.ts        # 主窗口创建与事件
│  │  │  ├─ player-host.ts        # 播放页承载：多窗口 / 单窗口 / 小窗 / 悬浮窗
│  │  │  ├─ browser-host.ts       # 内置浏览器：多窗口 / 单窗口嵌入、内容视图、加载图
│  │  │  ├─ window-state.ts       # 位置、尺寸、最大化记忆（正常 / 小窗 / 浏览器）
│  │  │  └─ traffic-light.ts      # macOS 交通灯位置常量与切换
│  │  ├─ nav-guard.ts             # will-navigate、window.open、外链
│  │  ├─ ipc-router.ts            # 通道注册与调用方校验
│  │  ├─ settings.ts              # 设置读写、校验、广播
│  │  ├─ zoom.ts                  # 窗口缩放：比例、快捷键、最小尺寸 / 交通灯换算
│  │  ├─ theme.ts                 # 主题内存 / 持久化、PREF
│  │  ├─ cookies.ts               # Cookie 写回（hostOnly / domain）
│  │  ├─ player-session.ts        # 播放页分区 Cookie 同步
│  │  ├─ autostart.ts             # 开机自启
│  │  ├─ tray.ts                  # Windows 托盘
│  │  └─ updater.ts
│  ├─ preload/                    # 只放 IPC jsb，不含页面逻辑
│  │  ├─ jsb.ts                   # send / invoke / on / log / insertCSS / executeInMainWorld
│  │  ├─ main.ts                  # 主窗口入口：创建 jsb → startMainPage()
│  │  ├─ player.ts                # 播放页入口：创建 jsb → startPlayerPage()
│  │  └─ browser.ts               # 内置浏览器壳页入口：创建 jsb → startBrowserPage()
│  ├─ render/                     # 页面代码，打包进 preload（main.cjs / player.cjs）
│  │  ├─ main/                    # 主窗口页面
│  │  │  ├─ index.ts              # startMainPage：注入流程
│  │  │  ├─ masthead.ts           # header 让位、五个按钮、重挂载
│  │  │  ├─ fixed-buttons.ts      # 右下角"刷新""打开播放页""回到顶部"
│  │  │  ├─ offline.ts            # 本地启动页 / 网络错误提示页
│  │  │  ├─ video-intercept.ts    # 视频拦截（隔离世界部分）
│  │  │  └─ media-block.ts        # 主窗口禁止播放
│  │  ├─ player/                  # 播放页页面
│  │  │  ├─ index.ts              # startPlayerPage
│  │  │  ├─ header.ts             # 48px 播放页 header
│  │  │  ├─ bar.ts                # 小窗 / 悬浮窗顶部条
│  │  │  ├─ nav-split.ts          # 播放页内站内跳转分流
│  │  │  ├─ title.ts              # 标题同步
│  │  │  └─ to-top.ts             # 右下角"回到顶部"
│  │  ├─ browser/                 # 内置浏览器壳页：48px header
│  │  ├─ settings/                # Vue 3 设置 modal
│  │  └─ shared/
│  │     ├─ jsb.ts                # jsb 类型与渲染进程访问入口
│  │     ├─ main-world-hook.ts    # 注入主世界的 yt-navigate 监听
│  │     ├─ dom.ts                # h()、svg() 等 DOM 工具，不使用 innerHTML
│  │     ├─ icons.ts              # 图标 path 数据
│  │     ├─ selectors.ts          # YouTube 选择器集中定义
│  │     ├─ theme.ts              # YouTube 页面 html[dark] 监听
│  │     ├─ i18n.ts               # t()：按 MessageKey 取客户端 UI 文案
│  │     ├─ window-controls.ts    # Windows 三键
│  │     ├─ zoom.ts               # --ytdc-zoom：交通灯预留按 DIP 下限
│  │     ├─ zoom-tip.ts           # 缩放轻提示
│  │     └─ css/                  # 以 ?inline 导入的样式
│  └─ shared/
│     ├─ ipc.ts                   # 通道、载荷类型、允许的调用方
│     ├─ i18n/
│     │  ├─ index.ts              # 语言表、MessageKey、translate()
│     │  ├─ zh.json               # 中文词表（key 为英文 camelCase）
│     │  └─ en.json               # 英文词表
│     ├─ settings.ts              # Settings 类型与默认值
│     └─ urls.ts                  # YouTube URL 分类（主进程、render 共用）
└─ tests/
   ├─ fixtures/                   # 仿 YouTube DOM 结构的本地页面
   └─ e2e/
```

注入样式的类名统一用 `ytdc-` 前缀（YouTube Desktop Client）。`ytd-` 是 YouTube 自己的自定义元素前缀（`ytd-app`、`ytd-masthead`），不能使用。

### 5.3 状态模型

```ts
type WindowMode = 'multi' | 'single'

interface PlayerState {
  opened: boolean        // 播放页是否打开（被关闭后为 false）
  shown: boolean         // 单窗口：是否铺满主窗口；多窗口：播放窗口是否可见
  pinned: boolean        // 置顶
  mini: boolean          // 小窗
  float: boolean         // 单窗口：是否为主界面右下角悬浮窗
  videoRatio: number     // 当前视频宽高比，小窗锁定比例用，默认 16 / 9
}
```

| 场景 | 多窗口 | 单窗口 |
| --- | --- | --- |
| 浏览 | 主窗口 | 主窗口，播放视图未挂载 |
| 播放 | 播放窗口 | 播放视图铺满主窗口 |
| 回到主界面 | 主窗口到前台，播放窗口继续播放 | 播放视图缩为右下角悬浮窗继续播放 |
| 小窗 | 播放窗口缩小、置顶 | 主窗口整体缩小为小窗，播放视图保持铺满 |
| 关闭播放页 | 播放窗口隐藏，页面换成 `about:blank` | 移除播放视图，页面换成 `about:blank` |

## 6. 安全与会话

### 6.1 webPreferences

YouTube 是远程页面，不能沿用参考项目的 `nodeIntegration: true`、`webSecurity: false`：

```ts
const webPreferences: WebPreferences = {
  // 播放页独立分区，PREF 主题可以和主窗口不同；打开前从主分区同步 Cookie（8.10）
  partition: role === 'player' ? 'persist:youtube-player' : 'persist:youtube',
  contextIsolation: true,
  sandbox: true,                  // preload 只用 ipcRenderer、webFrame、contextBridge，sandbox 下都可用（已验证）
  nodeIntegration: false,
  webSecurity: true,
  spellcheck: false,
  preload: join(__dirname, '../preload/main.cjs'),   // 播放页为 player.cjs
}
```

- 不向主世界暴露任何 API。主世界 hook 通过 `contextBridge.executeInMainWorld` 注入，只调用 `postMessage`。
- 主世界 hook 发出的消息带一个每次加载随机生成的 token。页面脚本理论上能伪造消息，所以主进程对 `video:open` 等通道的 URL 再做一次白名单校验（6.3），最坏情况只是打开一个 YouTube 视频。

### 6.2 session

```ts
const main = session.fromPartition('persist:youtube')
const player = session.fromPartition('persist:youtube-player')

// 1. UA：去掉 Electron 和应用名标识，版本号跟随内置 Chromium，不写死
app.userAgentFallback = buildChromeUA(process.versions.chrome)

// 2. 权限：只放行播放需要的（两个分区都设置）
for (const ses of [main, player]) {
  ses.setPermissionRequestHandler((_wc, permission, cb) => {
    cb(['fullscreen', 'clipboard-sanitized-write', 'mediaKeySystem'].includes(permission))
  })
}

// 3. 代理：默认跟随系统；设置中选择"自定义"时（两个分区都设置）
for (const ses of [main, player]) {
  await ses.setProxy({ proxyRules: 'socks5://127.0.0.1:7890', proxyBypassRules: '<local>' })
}
```

- 启动时按客户端语言给两个分区设置 `Accept-Language`，并把 PREF 的 `hl` 写成对应语言（7.13）。
- 主窗口、登录窗口使用 `persist:youtube`；播放页使用 `persist:youtube-player`。播放页打开前 `syncPlayerSession()` 把主分区 Cookie 复制过去（保留登录态），PREF 的 `f6` 改成播放页主题（8.10）。登录态变化在下次打开播放页时同步。

```ts
function buildChromeUA(chrome: string) {
  const major = chrome.split('.')[0]
  const os =
    process.platform === 'darwin' ? 'Macintosh; Intel Mac OS X 10_15_7' : 'Windows NT 10.0; Win64; x64'
  return `Mozilla/5.0 (${os}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`
}
```

- 用 `app.userAgentFallback` 统一设置，Service Worker 和新开的窗口也生效。
- 版本号只保留主版本（与 Chrome 自身的 UA 精简规则一致）。
- **实测后放弃伪装（17.2）**：伪装成 Chrome UA 后，YouTube 在播放约 45s 时拒绝视频流（`ump.spsrejectfailure`），Google 登录也照样被拒绝。实现改为保留 Electron 默认 UA（Chromium 实际版本 + `Electron/45.6.1`），与 Client Hints（品牌为 `Chromium`）一致，只去掉 UA 里的应用名一段。上面的 `buildChromeUA` 不再使用。
- 通知、地理位置、摄像头、麦克风等一律拒绝。

### 6.3 IPC 调用方校验

- webContents 创建时登记角色：`main`（主窗口页面）、`player`（播放窗口或播放视图的页面）。
- `src/shared/ipc.ts` 为每个通道声明允许的角色。`IpcRouter` 收到调用时，先查 `event.sender.id` 的角色，不在允许列表中就拒绝并打日志。
- 页面是远程的，还要校验 `event.senderFrame` 是顶层 frame，且 `senderFrame.url` 的域名是 `www.youtube.com`（或 `m.youtube.com`，会被重定向）。
- 带 URL 的通道（`video:open`、`main:open-url`）在主进程按 `src/shared/urls.ts` 再分类一次，只接受 `https://www.youtube.com/*`、`https://youtu.be/*`。

### 6.4 导航与外链

| 情况 | 处理 |
| --- | --- |
| 站内导航 | 允许（主窗口的视频跳转先被拦截，见 7.8） |
| Google 登录（`accounts.google.com` 等登录域名） | ~~在当前窗口内允许~~ 改为在独立的登录窗口打开（系统标题栏、不加载 preload、使用主分区的 `persist:youtube`），登录完成回到 YouTube 后关闭，主窗口重新加载；Google 拒绝时降级（17.3） |
| 其它站外链接（`will-navigate`） | 阻止，`shell.openExternal` 打开 |
| `window.open`、`target=_blank`、Ctrl / Cmd + 点击、中键 | `setWindowOpenHandler` 一律 `deny`；视频地址交给播放页，站内其它地址在主窗口打开，站外地址用系统浏览器打开 |
| `shell.openExternal` 的协议 | 只允许 `https:`、`http:`、`mailto:` |
| 证书错误 | 保持 Chromium 默认行为，不注册 `certificate-error` 放行 |

## 7. 主窗口

### 7.1 窗口参数

```ts
const MAIN_WINDOW = { defaultWidth: 1280, defaultHeight: 800, minWidth: 1000, minHeight: 640 }

const mainWindow = new BrowserWindow({
  ...mainWindowState.bounds(),          // 记忆的位置尺寸，超出屏幕时回到默认值
  minWidth: MAIN_WINDOW.minWidth,
  minHeight: MAIN_WINDOW.minHeight,
  show: false,
  titleBarStyle: 'hidden',              // mac 保留交通灯；Windows 去掉标题栏，保留缩放边框
  trafficLightPosition: MAIN_TRAFFIC_LIGHT,
  backgroundColor: themeBackground(),
  webPreferences: { ...webPreferences, preload: join(__dirname, '../preload/main.cjs') },
})
mainWindow.loadURL('https://www.youtube.com/')
mainWindow.once('ready-to-show', () => mainWindow.show())
```

- `minWidth: 1000`：左侧多了交通灯留白和五个按钮（约 305px），再窄搜索框会被压得过短。
- 背景色按记住的主题取（`src/main/theme.ts` 的 `themeBackground()`：浅色 `#ffffff`、深色 `#0f0f0f`），减少首屏闪烁。启动时从 electron-store 恢复上次主题（11.3）；YouTube 的主题以页面 `html[dark]` 为准，页面加载后 preload 把实际主题通知主进程，主进程记录、持久化并更新 `setBackgroundColor`；播放窗口和单窗口的播放视图也用同一个底色。

### 7.2 注入流程

`src/preload/main.ts` 在 preload 顶层创建 jsb，接着同步调用 `src/render/main/index.ts` 的 `startMainPage()`（页面注入流程都在 render 目录）：

1. 安装主世界 hook（7.8）。要在 YouTube 脚本执行前完成，所以放在顶层，不等 `DOMContentLoaded`。
2. `jsb.insertCSS(mainCss)`（preload 内部是 `webFrame.insertCSS`）：header 让位、拖拽区域、禁止预览等全部样式。顶层调用即可生效（第 3 节第 4 条）。You 频道页的 YouTube masthead 背景默认透明（用来露出频道 banner），`main.css` 统一铺 `--yt-spec-base-background`（浅色 `#fff` / 深色 `#0f0f0f`），滚动时频道头像、频道名和按钮不会透到 header 上。
3. 给 `<html>` 加平台类名 `ytdc-mac` / `ytdc-win`。~~`<html>` 在 preload 执行时已经存在。~~ 实测 Electron 45.6.1 的 preload 顶层执行时 `document.documentElement` 为 `null`，直接操作会抛错、整个 preload 失败。`htmlClass()` 先记下类名，用 `MutationObserver` 监听 `document` 的子节点，`<html>` 一出现就补上（回调在微任务里执行，早于首帧）。`insertCSS` 不受影响。
4. `<html>` 一出现（不等 `DOMContentLoaded`）：
   - 创建五个按钮（含主题切换），先放进浮动 header `#ytdc-header`（`position: fixed`，按钮组的位置与正式 header 里相同：16px + 交通灯让位 + 菜单按钮 40px + logo 129px），页面加载中也能后退、前进、刷新、打开设置；
   - 每 100ms 检查一次，`ytd-masthead #start #logo` 出现后把按钮组挪到 logo 之后，移除浮动 header；`DOMContentLoaded` 15s 后还没有 logo 就打日志，按钮留在浮动 header 里；
   - YouTube 页面上浮动 header 不拦截点击、不作拖拽区域（拖拽由骨架或正式 masthead 提供），选择器失效时不会挡住搜索框；
   - Windows 下插入三键（挂到 `<body>` 下：画在 masthead 拖拽区域之外时会被当成标题栏，见 7.4）；
   - 设置 modal 首次打开时才挂载 Vue 应用，挂载点放在 `<body>` 下，`<body>` 还没有时放在 `<html>` 下。
   YouTube 首屏 HTML 先输出骨架 masthead（`ytd-masthead.shell`，`position: fixed`，菜单图标在最左边），`<head>` 有几百 KB，网络慢时骨架阶段会持续十几秒。`main.css` 给骨架 masthead 同样做交通灯 / 三键让位，并设为拖拽区域。
   **2026-12-14**：骨架 masthead 是 `position: fixed; left: 0; right: 0`，但 YouTube 的 `ytd-masthead { width: 100% }` 也作用在它上面（内容盒宽度），加上让位内边距后总宽超出窗口（1280px 窗口实测 1416px）。右侧三个骨架占位圆点因此被推到窗口右边缘：Windows 上盖住三键，macOS 上超出窗口。`main.css` 给 `ytd-masthead.shell` 设 `width: auto !important`，宽度由 `left` / `right` 决定，内边距在窗口内让位。不改成 `border-box`：骨架高度 56px 会把顶部 8px 内边距算进去，图标上移。修正后实测（Windows UI，1280px）：圆点右边缘 x=1120，三键从 x=1144 开始；1000px 窗口为 840 / 864。
5. `DOMContentLoaded` 后：
   - 安装隔离世界的视频拦截、禁止播放逻辑；
   - 监听 `html[dark]` 变化，同步客户端 UI 主题，并通知主进程。
6. 重挂载：YouTube 是单页应用，masthead 可能被重新渲染，插入的节点会丢失。监听 `ytd-masthead #start` 的 `childList` 变化和 `yt-navigate-finish` 事件，检查按钮组是否还在 logo 之后，不在就重新插入；另加 2s 一次的兜底检查。不对整个文档做 `subtree` 监听，YouTube 页面的 DOM 变化非常频繁。

所有 YouTube 选择器集中在 `src/render/shared/selectors.ts`。找不到节点时跳过对应功能并打日志，不能抛错影响页面。

### 7.3 macOS header

```text
┌───────────────────────────────────────────────────────────────────────────────┐
│ ● ● ●   ☰  ▶YouTube   ←  →  ⟳  ⚙          [ 搜索                 🔍 ] 🎤    ＋ 🔔 👤 │
└───────────────────────────────────────────────────────────────────────────────┘
  └交通灯┘ └─YouTube──┘ └─客户端注入─┘
x: 16     84         124 + logo 宽 + 12
```

- 交通灯位置 `MAIN_TRAFFIC_LIGHT`（最终值见下面的实测修正表）：
  - 初始值 `y: 20`：参考项目在 48px header 中用 `y: 16`，即按 16px 高度垂直居中；YouTube header 为 56px，`(56 - 16) / 2 = 20`；
  - `x: 16` 与 YouTube `#container` 的 16px 左内边距对齐。
- 菜单按钮从 x=16 移到 x=84：`#container` 原有 16px 内边距，再给 `#start` 加 68px 左内边距。
- **实测修正（M0 第 3 项，macOS 27.0.1，截图量像素）**：macOS 26 起交通灯变大，圆点直径约 14pt、圆心间距 23pt，三个按钮总宽 60pt（以前是 12pt、20pt、52pt），圆心 = `y + 6.5pt`。按上面的值，圆心比菜单按钮中心（28pt）高 1.5pt，而且 68px 的留白只剩 8px 间距。实现按系统版本取值（`src/main/windows/traffic-light.ts`）：

  | | macOS 15 及以前 | macOS 26 及以后 |
  | --- | --- | --- |
  | 主窗口交通灯 | `{ x: 16, y: 28 }` | `{ x: 16, y: 28 }`（用户指定，见下） |
  | 播放页交通灯 | `{ x: 12, y: 16 }` | `{ x: 12, y: 17 }` |
  | 主窗口让位 `--ytdc-tl-space` | 68px | 76px（交通灯总宽 + 16px） |
  | 播放页 header 左侧留白 | 72px | 80px（12 + 交通灯总宽 + 8px） |

  交通灯总宽由主进程通过 `additionalArguments` 传给 preload，写成 CSS 变量 `--ytdc-tl-width`。修正后量得交通灯圆心 y=27.5pt、菜单按钮中心 y=27.75pt，菜单按钮左边缘距绿灯右边缘 16pt。
  **2026-12-05**：按用户要求主窗口红绿灯固定 `y = 28`（两种按钮大小相同），播放页不变。
- **header 顶部留白（2026-12-04）**：主窗口的 masthead 加 8px `padding-top`，与窗口顶部（macOS 圆角区域）留出空隙。`main.css`：

  ```css
  html {
    --ytdc-masthead-pad: 8px;
    --ytd-toolbar-height: calc(56px + var(--ytdc-masthead-pad)) !important;
  }
  ytd-masthead { padding-top: var(--ytdc-masthead-pad) !important; }
  ```

  `--ytd-toolbar-height` 是 YouTube 的 header 高度（定义在 `<html>` 上，`#page-manager` 按它留出顶部空间），一起加高到 64px，内容才不会被下移后的 header 遮住。骨架 masthead 和正式 masthead 都生效，顶部 8px 空隙也是拖拽区域。交通灯 `y` 按用户指定为 28（见上）；浮动 header `#ytdc-header` 同样加高、加同样的内边距，按钮在本地页面、骨架 header、正式 masthead 三种状态下位置一致（实测 top=16、x=273）。页面内边距位置实测：`#container` top=8、`#page-manager` top=64。
- 侧栏变为浮层抽屉时（窗口较窄，第 3 节第 9 条），抽屉自带的 header 盖在 masthead 上，同样右移。

```css
html.ytdc-mac { --ytdc-tl-space: 68px; }

html.ytdc-mac ytd-masthead #start,
html.ytdc-mac tp-yt-app-drawer#guide #header {
  padding-left: var(--ytdc-tl-space) !important;
}

/* 抽屉宽 240px，右移后放不下菜单按钮 + logo，加宽抽屉（M0 确认变量名）。
   只加宽浮层抽屉：宽窗口的常驻侧栏（persistent）没有 header、背景透明，页面内容按 240px 留空，
   加宽后右侧 76px 和页面内容重叠，内容会透出来 */
html.ytdc-mac tp-yt-app-drawer#guide:not([persistent]) {
  --app-drawer-width: calc(240px + var(--ytdc-tl-space));
}

/* 原生全屏时系统隐藏交通灯，去掉留白 */
html.ytdc-mac.ytdc-fullscreen ytd-masthead #start,
html.ytdc-mac.ytdc-fullscreen tp-yt-app-drawer#guide #header {
  padding-left: 0 !important;
}
```

- `ytdc-fullscreen` 由主进程在 `enter-full-screen` / `leave-full-screen` 时通过 `window:state` 通知 preload 添加或移除。
- 交通灯位置在主进程集中定义（`traffic-light.ts`），单窗口模式下切换（9.2）。

### 7.4 Windows header

```text
┌──────────────────────────────────────────────────────────────────────────────────┐
│ ☰  ▶YouTube   ←  →  ⟳  ⚙         [ 搜索                 🔍 ] 🎤     ＋ 🔔 👤 │  ─   □   ✕ │
└──────────────────────────────────────────────────────────────────────────────────┘
  └─YouTube──┘ └─客户端注入─┘                                    └─右移让位─┘ └─ 三键 ─┘
```

- `#start` 保持 YouTube 默认位置，五个按钮同样插在 logo 之后。
- `#container` 的右内边距加上三键宽度，`#end`（通知、头像）整体左移：

```css
html.ytdc-win { --ytdc-wc-space: 136px; }   /* 三键 40 × 3 = 120px，加两个 4px 间距和 8px 右留白 */

html.ytdc-win ytd-masthead #container {
  padding-right: calc(16px + var(--ytdc-wc-space)) !important;
}
```

- 三键挂在 `document.body` 下的固定定位容器中，按钮与所在 header 的客户端按钮同尺寸、同圆角、同悬停底色：主窗口 40×40 圆形（对齐左侧五个 40px 圆形导航按钮，`top: 8px` 与 masthead 下移一致），播放页 / 内置浏览器 36×36、圆角 4px（对齐 `#ytdc-player-header` / `#ytdc-browser-header` 的按钮）。
- 图标是描边 SVG，线宽统一 2px（按按钮上的 CSS px 换算回 viewBox）；图标尺寸取 24 / 20px——和 24×24 viewBox 的缩放比是 1 和 5/6，图形边缘落在整数像素上，1x 屏幕没有抗锯齿造成的发虚（22px 是 11/12，会糊）。主窗口 24px、播放页 / 内置浏览器 20px，视觉粗细和左右的 Material 图标一致；不再依赖 `Segoe Fluent Icons` 字体字形。
- 关闭按钮悬停为 `#c42b1c` 底、白色图标；其余悬停用所在 header 的 `--ytdc-hover`（主窗口 `rgba(0,0,0,0.1)`）。
- `z-index` 设为 2147483000，高于 YouTube 的抽屉遮罩（2030）和对话框，任何时候都能点到。
- 三键所在区域必须从 masthead 的 `-webkit-app-region: drag` 拖拽区域里减掉，否则会被当成标题栏（没有 hover、按下变拖动窗口）。Chromium 不会减掉画在 masthead 图层之外的 fixed 元素的 no-drag，所以 `controls.css` 在 `ytd-masthead #container` 和本地页面的 `#ytdc-header` 上用 `::after` 挖了一块同尺寸的 no-drag 洞（`pointer-events: none`），三键挂载位置改为 `document.body`。
- 最大化状态由主进程在 `maximize` / `unmaximize` 时通过 `window:state` 推送，用于切换最大化 / 还原图标。
- 点击关闭按钮调用 `window:close`，按设置"关闭主窗口时"处理（11.1）。
- 页面滚动条（2026-12-14）：macOS / Windows / Linux 统一改为经典滚动条，页面滚动条轨道从 header 下沿开始（主界面 64px、播放页 48px），thumb 不会进入 header；macOS 从覆盖式改成经典后页面窄 16px。原因、YouTube 的 `body` 伪元素行为和实测见 [specs/2026-12-14-scrollbar-below-header.md](../specs/2026-12-14-scrollbar-below-header.md)。

### 7.5 header 按钮

| 按钮 | 行为 | 状态 |
| --- | --- | --- |
| 后退 | `webContents.navigationHistory.goBack()` | 不能后退时置灰 |
| 前进 | `navigationHistory.goForward()` | 不能前进时置灰 |
| 刷新 | `webContents.reload()` | 加载中图标旋转 |
| 设置 | 打开 / 关闭设置 modal | modal 打开时保持按下态；增量包下载好、下次启动生效时右上角带小红点，发现新版本时按钮下方自动弹出"新版本(vx)已就绪，重启生效"（[updater-patch.md](updater-patch.md)） |
| 主题 | 切换主界面主题（7.12）：当前深色切到浅色，当前浅色切到深色 | 浅色显示月亮（"切换到深色主题"），深色显示太阳 |

主题按钮直接修改设置里的 `mainTheme`（`jsb.invoke('settings:set', { mainTheme })`），主进程按新主题更新 PREF 并重新加载主页面。和设置弹窗里的"主界面主题"是同一个设置，持久化在 electron-store；系统跟随需要在设置里选择。

- 尺寸与 YouTube 的菜单按钮一致：40×40 圆形，图标 24px（设置 22px、主题 23px）；按钮间距 4px，按钮组距 logo 4px。
- 颜色：浅色主题 `#0f0f0f`，暗色主题 `#f1f1f1`；悬停底色分别为 `rgba(0,0,0,0.1)`、`rgba(255,255,255,0.1)`。不依赖 YouTube 的 `--yt-spec-*` 变量（第 3 节第 12 条）。
- 提示文案用 `title`；按钮带 `aria-label`。
- 快捷键：macOS `Cmd+[`、`Cmd+]`、`Cmd+R`（放在应用菜单里），Windows `Alt+←`、`Alt+→`、`Ctrl+R` / `F5`（`before-input-event` 处理）。

节点用 DOM API 创建（第 3 节第 2 条）：

```ts
// src/render/shared/dom.ts
const SVG_NS = 'http://www.w3.org/2000/svg'

export function icon(d: string, size = 24) {
  const svg = document.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('width', String(size))
  svg.setAttribute('height', String(size))
  svg.setAttribute('aria-hidden', 'true')
  const path = document.createElementNS(SVG_NS, 'path')
  path.setAttribute('d', d)
  path.setAttribute('fill', 'currentColor')
  svg.append(path)
  return svg
}

// src/render/main/masthead.ts
function buildNav(actions: NavActions) {
  const nav = document.createElement('div')
  nav.id = 'ytdc-nav'
  for (const def of NAV_BUTTONS) {           // back / forward / reload / settings
    const btn = document.createElement('button')
    btn.className = 'ytdc-nav-btn'
    btn.dataset.action = def.id
    btn.title = def.title
    btn.setAttribute('aria-label', def.title)
    btn.append(icon(def.path))
    btn.addEventListener('click', (e) => {
      e.stopPropagation()                    // 不让 YouTube 的 masthead 处理这次点击
      actions[def.id]()
    })
    nav.append(btn)
  }
  return nav
}
```

主进程推送导航状态：

```ts
const pushNavState = () => {
  const wc = mainWindow.webContents
  send(wc, 'nav:state', {
    canGoBack: wc.navigationHistory.canGoBack(),
    canGoForward: wc.navigationHistory.canGoForward(),
    loading: wc.isLoading(),
  })
}
for (const evt of ['did-navigate', 'did-navigate-in-page', 'did-start-loading', 'did-stop-loading'] as const) {
  mainWindow.webContents.on(evt as any, pushNavState)
}
```

YouTube 站内跳转走 `history.pushState`，会触发 `did-navigate-in-page`，所以后退、前进对站内页面同样有效。视频跳转在 `pushState` 之前就被拦截，主窗口的历史记录里只有浏览页。

### 7.6 拖拽区域

规则：只把 masthead 的背景设为可拖拽，其它所有可交互元素、以及会盖到 header 区域的浮层都显式设为不可拖拽。Chromium 计算拖拽区域时只看 `-webkit-app-region`，不看元素是否被其它元素盖住，没有声明的浮层盖在拖拽区域上时，点击会变成拖动窗口。

```css
ytd-masthead #container { -webkit-app-region: drag; }

ytd-masthead #guide-button,
ytd-masthead #center > *:not(yt-searchbox),  /* 搜索区里的其它控件；搜索框自身见下 */
ytd-masthead #buttons > *,                   /* 右侧按钮区里的控件 */
ytd-masthead yt-icon-button,
ytd-masthead ytd-button-renderer,
ytd-masthead ytd-topbar-menu-button-renderer,
ytd-masthead button,
ytd-masthead a,
tp-yt-app-drawer#guide,          /* 浮层抽屉，盖在 masthead 左侧 */
ytd-popup-container,             /* 账号菜单、通知等下拉层 */
tp-yt-iron-dropdown,
#ytdc-nav,
#ytdc-window-controls {
  -webkit-app-region: no-drag;
}

/*
 * 搜索框自己的空白（YouTube 在输入区外侧留的 4px + 32px 内边距）也可以拖动窗口：
 * 搜索框本身不设 no-drag，只把输入框、搜索按钮、建议下拉设成可交互。
 */
ytd-masthead yt-searchbox .ytSearchboxComponentInputBox,
ytd-masthead yt-searchbox .ytSearchboxComponentInputBox *,
ytd-masthead yt-searchbox .ytSearchboxComponentSearchButton,
ytd-masthead yt-searchbox button,
ytd-masthead yt-searchbox input,
ytd-masthead yt-searchbox form,
ytd-masthead yt-searchbox .ytSearchboxComponentSuggestionsContainer,
ytd-masthead yt-searchbox .ytSearchboxComponentSuggestionsContainer * {
  -webkit-app-region: no-drag;
}

/* 设置 modal 打开时整页不可拖拽，避免点遮罩变成拖动窗口；三键仍可用 */
html.ytdc-modal-open *:not(#ytdc-window-controls):not(#ytdc-window-controls *) {
  -webkit-app-region: no-drag !important;
}
```

- 不可拖拽的只有控件本身。`#center`（搜索区）、`#end` / `#buttons`（右侧按钮区）里的空白也算 header 空隙，可以拖动窗口；这些区域不整体设 `no-drag`，改为把里面的搜索框、图标按钮、菜单按钮组件设成 `no-drag`。
- 实测（Electron 45.6.1）：交通灯右侧、logo 右侧、搜索框左侧、麦克风右侧、`#buttons` 内按钮之间的空隙都是 `drag`；搜索框输入框、麦克风、创建、设置按钮是 `no-drag`。点击空隙不会聚焦搜索框、不会误触按钮；点击输入框正常聚焦；点击设置按钮正常打开 modal。
- 搜索框内部的空白（YouTube 在输入框外侧留的 4px + 32px 内边距）也能拖动：实测搜索框左边缘（x+2）、输入区外侧空白（x+20）是 `drag`；输入框、搜索按钮是 `no-drag`。输入文字后弹出的建议下拉位于搜索框内，`no-drag` 同样生效，点击建议项正常跳到 `/results?search_query=…`。
- 双击 header 空隙（包括 `#center` / `#end` 里的空白）同样走标题栏双击逻辑，实测日志出现 `titlebar dblclick fallback, action=Maximize`。
- 拖拽区域里的链接、图片还要禁用 HTML5 拖拽，否则在 logo 上按住拖动会触发 Chromium 的链接拖拽，弹出 `https://www.youtube.com/` 的链接预览：

  ```css
  ytd-masthead a,
  ytd-masthead img,
  ytd-masthead #logo,
  ytd-masthead #logo * {
    -webkit-user-drag: none;
  }
  ```

  实测：logo 与内部 `<a>` 的 `-webkit-user-drag` 为 `none`，在 logo 上按下并移动 8 次都没有触发 `dragstart`；`#container` 仍是 `drag`，窗口拖动不受影响。只作用于 masthead，页面内容的元素不受影响。
- logo 区域本身是拖拽区域，点击不再跳转回首页（在 logo 上单击，页面不会刷新，URL 不变）。logo 内部的链接之前被 `ytd-masthead a` 设为 `no-drag`，要显式改回 `drag`：

  ```css
  ytd-masthead #logo,
  ytd-masthead #logo a,
  ytd-masthead #logo * {
    -webkit-app-region: drag;
  }
  ```

  双击判断里把 logo 区域当作 header 空隙：单击不导航，双击走标题栏双击（实测日志出现 `titlebar dblclick fallback, action=Maximize`）。实测 logo、内部 `<a>`、`<svg>` 的 `-webkit-app-region` 都是 `drag`，菜单按钮和 `#ytdc-nav` 仍是 `no-drag`。
- 双击 header：
  - Windows 由系统处理（拖拽区域相当于标题栏），双击最大化 / 还原；
  - macOS 参考项目的做法，在 preload 监听 header 空白处的 `dblclick`，调用 `window:titlebar-dblclick`，主进程按系统设置 `AppleActionOnDoubleClick` 执行缩放或最小化。M0 先确认 Electron 45 是否已原生处理，已处理就去掉这段逻辑。

### 7.7 设置 modal

```text
┌──────────────────────────────────────────────────────────┐
│ (▶) 客户端设置                                     ✕    │
│     单窗口模式 · 播放页在主窗口内打开                     │
├──────────┬───────────────────────────────────────────────┤
│ ▤ 通用   │ 语言                                          │
│ ▣ 外观   │ 客户端语言                      [ 中文 ▾ ]      │
│ ◉ 网络   │ 切换后重启客户端生效。                        │
│ ⌨ 快捷键 │ 启动                                          │
│ ⓘ 关于   │ 开机自启                              [开关]  │
│          │ 登录系统后自动启动客户端。                    │
│          │ 关闭主窗口时              [ 隐藏到托盘 ▾ ]      │
│          │                                               │
│ · 已应用 │                                               │
├──────────┴───────────────────────────────────────────────┤
│ 设置会立即生效                                  [ 完成 ]  │
└──────────────────────────────────────────────────────────┘
```

- 样式参考 youtube-desktop2 的设置弹窗：品牌头部、带图标的侧栏、窗口模式卡片、行式设置和固定底部栏；颜色变量按 `data-theme` 切换，主色浅色 `#ff0033`、深色 `#ff4d68`。
- 修改禁用 GPU 加速后，底部提示变为“禁用 GPU 加速修改后需要重启客户端”，并显示“重启客户端”按钮；改回启动时的值后提示恢复为“设置会立即生效”，按钮隐藏。
- 窗口模式的切换提示放在卡片上方。

设置项（一期只放必要的）：

| 分组 | 设置项 | 取值 | 默认 | 生效方式 |
| --- | --- | --- | --- | --- |
| 通用 | 开机自启 | 开 / 关 | 关 | 立即；通过 `app.setLoginItemSettings` 注册登录项（开发模式跳过） |
| 通用 | 关闭主窗口时 | 隐藏到托盘 / 退出客户端 | 新用户默认隐藏到托盘，可改为退出客户端；已有配置保持原值 | 立即；macOS v1 配置迁移为隐藏到托盘 |
| 通用 · 语言 | 客户端语言 | 中文 / 英语 | 中文 | 切换后自动重新加载页面（无需重启）；客户端 UI 和 YouTube 界面语言一起切换（7.13） |
| 通用 · 图形 | 禁用GPU加速 | 开 / 关 | 关 | 重启客户端后生效；启动时在 app ready 之前调用 `app.disableHardwareAcceleration()`；与启动值不同时底部显示重启按钮 |
| 外观 · 主题 | 主界面主题 | 跟随系统 / 浅色 / 深色 | 跟随系统 | 立即；主窗口页面、客户端 UI、窗口底色和本地页面一起切换，页面重新加载（7.12） |
| 外观 | 窗口模式 | 多窗口 / 单窗口 | 单窗口 | 立即；播放页打开时先确认"切换后将重新打开当前视频"（第 9 节） |
| 外观 · 主题 | 播放窗口与浏览器主题 | 跟随主窗口 / 浅色 / 深色 | 跟随主窗口 | 立即；播放页按当前进度重新加载，内置浏览器 header 同时切换，主窗口主题不变（8.10） |
| 网络 | 代理 | 跟随系统 / 不使用代理 / 自定义 | 跟随系统 | 立即，已打开的页面重新加载 |
| 网络 | 自定义代理地址 | `http://host:port`、`socks5://host:port` | 空 | 同上；格式不合法时不保存并提示 |
| 快捷键 | 主界面 / 播放页快捷键 | - | - | 只读说明（7.15） |
| 关于 | 版本号、检查更新、开源许可、免责声明 | - | - | - |

修改后立即生效，没有"保存 / 取消"按钮。

实现：

- 挂载点 `div#ytdc-settings-host` 放在 `document.body` 下，`attachShadow({ mode: 'closed' })`，页面脚本拿不到内部节点。
- Vue 应用挂载在 shadow root 内。样式不能用 SFC 的 `<style>`（构建后会插到主文档的 `<head>`），改为单独的 CSS 文件以 `?inline` 导入，`new CSSStyleSheet()` + `replaceSync` 后设置到 `shadowRoot.adoptedStyleSheets`。
- 字体继承页面（Roboto / 系统字体），颜色按 `html[dark]` 切换，与 YouTube 观感一致。
- 键盘：打开期间在 `window` 捕获阶段监听 `keydown` / `keyup` / `keypress`，事件来自 modal 内部时 `stopPropagation()`，避免 YouTube 快捷键（`/` 聚焦搜索等）响应；Esc 关闭 modal。焦点限制在 modal 内（Tab 循环），关闭后还给设置按钮。B 在焦点不是文本输入时仍然切换窗口（closed shadow root 用 `root.activeElement` 判断，7.11）。
- 打开时 `<html>` 加 `ytdc-modal-open`：锁定页面滚动，关闭拖拽区域（7.6）。
- 点击遮罩、✕、Esc 关闭。
- 读写：打开时 `settings:get`，修改时 `settings:set(patch)`，主进程校验后广播 `settings:changed`；窗口模式走 `window-mode:set`（第 9 节）。

### 7.8 视频拦截

主窗口里的视频入口很多：卡片、搜索结果、播放列表的"全部播放"、通知、键盘回车。按三层处理，前一层漏掉的由后一层兜底。

**第一层：主世界 hook（主路径）**

YouTube 的站内跳转都会先派发 `yt-navigate` 事件，`detail.endpoint` 描述目标页面：视频为 `watchEndpoint`，Shorts 为 `reelWatchEndpoint`。隔离世界读不到 `detail`（第 3 节第 6 条），所以监听装在主世界：

```ts
// src/render/shared/main-world-hook.ts
export function installNavHook(token: string, role: 'main' | 'player') {
  contextBridge.executeInMainWorld({
    // func 会被序列化后在主世界执行，不能引用外部变量，参数通过 args 传入
    func: (token: string, role: string) => {
      document.addEventListener(
        'yt-navigate',
        (e: any) => {
          const ep = e.detail?.endpoint
          const url = ep?.commandMetadata?.webCommandMetadata?.url
          if (!url) return
          const isVideo = !!(ep.watchEndpoint || ep.reelWatchEndpoint)
          // Shorts 默认留在主窗口，不拦截；播放页拦截非视频跳转（7.14 / 8.7）
          const isShorts = /^\/shorts\//.test(url)
          if (role === 'main' ? !isVideo || isShorts : isVideo) return
          e.stopImmediatePropagation()
          e.preventDefault()
          window.postMessage({ __ytdc: token, type: 'nav', url, isVideo }, location.origin)
        },
        true
      )
    },
    args: [token, role],
  })
}
```

隔离世界收到消息（校验 `event.source === window` 和 token）后调用 `video:open`。

按跳转目标的类型判断，比按 URL 判断更可靠：频道的 `/@xxx/live`、播放列表的"全部播放"在跳转前看不出是视频，但 endpoint 已经是 `watchEndpoint`。Shorts 的 `reelWatchEndpoint` 不拦截，交给主窗口自己的 Shorts 页面。

**第二层：隔离世界的点击捕获**

不经过 YouTube 路由的普通链接（如简介、评论里的视频链接）在 `document` 捕获阶段处理：`closest('a[href]')` 指向视频地址、且没有按修饰键时，`preventDefault()` + `stopPropagation()` 后调用 `video:open`；Shorts 地址跳过，留给主窗口导航（7.14）。

**第三层：主进程兜底**

```ts
const wc = mainWindow.webContents
wc.on('will-navigate', (e, url) => {
  if (classify(url).kind === 'video' && !isShortsUrl(url)) {
    e.preventDefault(); playerHost.open(url, 'fallback-will-navigate')
  }
})
wc.on('did-navigate-in-page', (_e, url, isMainFrame) => {
  const c = classify(url)
  if (isMainFrame && c.kind === 'video' && !isShortsUrl(c.url)) {
    playerHost.open(c.url, 'fallback-in-page')
    wc.navigationHistory.goBack()
  }
})
wc.on('did-navigate', (_e, url) => {
  // 页面刷新时正停在视频页、或启动参数直接是视频地址
  const c = classify(url)
  if (c.kind === 'video' && !isShortsUrl(c.url)) {
    playerHost.open(c.url, 'fallback-load'); wc.loadURL('https://www.youtube.com/')
  }
})
```

兜底层每次命中都打日志。命中说明前两层漏了某个入口（多半是 YouTube 改版），需要跟进。

**带修饰键的点击**（Ctrl / Cmd / Shift + 点击、中键）由浏览器按新窗口处理，进入 `setWindowOpenHandler`（6.4）。

**URL 分类**（`src/shared/urls.ts`，主进程和 preload 共用）：

| 地址 | 在主窗口中 | 在播放页中 |
| --- | --- | --- |
| `/watch?v=…`、`/live/<id>`、`youtu.be/<id>` | 交给播放页 | 在当前播放页播放 |
| `/shorts/<id>` | 默认留在主窗口浏览 / 播放 | 通过主窗口右上角“在播放页中打开”按钮打开（7.14） |
| `/embed/<id>` | 转为 `/watch?v=<id>` 交给播放页 | 同左 |
| `/playlist?list=…` | 主窗口浏览 | 交给主窗口 |
| 频道、搜索、订阅、历史、`/hashtag/…` 等其它站内页面 | 主窗口浏览 | 交给主窗口 |
| 站外地址 | 系统浏览器 | 系统浏览器 |

`video:open` 的处理：多窗口模式下创建或显示播放窗口并加载该地址；单窗口模式见第 9 节。播放页只有一个，打开新视频会替换当前视频。

### 7.9 主窗口不播放

除了点击跳转，主窗口还会在两种情况下播放视频：首页卡片悬停时的静音预览、频道首页自动播放的预告片。处理：

- CSS 隐藏预览层：`ytd-video-preview, #video-preview { display: none !important; }`。
- 在 `document` 捕获阶段监听 `play` 事件（媒体事件不冒泡，但捕获阶段能收到），任何 `<video>` 开始播放就 `pause()`。
- 主窗口 webContents 调用 `setAudioMuted(true)`。普通页面永远不需要声音，作为最后一道保险。Shorts 例外：Shorts 页面取消静音并允许播放（7.14），离开后恢复静音；`INACTIVE` 后台测试实例始终静音。单窗口模式的播放视图是另一个 webContents，不受影响。
- 频道预告片：点击画面时取它的视频地址交给播放页。

### 7.10 右下角悬浮按钮

参考项目 `FixedButtons` 的做法，主窗口右下角固定放一组悬浮按钮（`src/render/main/fixed-buttons.ts`，按钮基础样式在 `fixed-buttons.css`，主界面专用部分在 `main.css`）：

| 按钮 | 显示条件 | 行为 |
| --- | --- | --- |
| 打开浏览器 | 内置浏览器打开时（17.8） | 44×44 圆形按钮，窗口图标（`ICONS.window`）；发送 `browser:open-page`：多窗口把浏览器窗口显示到前面（最小化时恢复），单窗口把收起的浏览器页重新盖到主窗口上（7.11）；浏览器关闭后隐藏。单窗口模式浏览器页盖住主页面时整组隐藏 |
| 打开播放页 | 播放页打开时 | 44×44 圆形按钮，不显示文字，内容是播放中的音量条动画；发送 `player:open-page`：多窗口把播放窗口显示到前面，单窗口把右下角悬浮窗恢复铺满；播放页关闭后隐藏 |
| 刷新 | 始终显示 | 44×44 圆形按钮，刷新图标（`ICONS.reload`）；发送 `nav:reload` 重新加载主窗口（停在本地页面时重新加载目标地址，17.4）；页面加载中图标旋转，和 header 的刷新按钮一致 |
| 回到顶部 | 页面下滑超过 100px（`window.scrollY`） | 平滑滚动到页面顶部 |

- 位置：容器是右下角（右、下各 24px）的 0×0 锚点，按钮绝对定位。从下到上依次是"回到顶部"（`bottom: 0`）、"刷新"（`bottom: 54px`，回到顶部按钮 44px + 10px 间距）、"打开播放页"（`bottom: 108px`）、"打开浏览器"（"打开播放页"打开时 `bottom: 162px`，没有打开时下移到 `bottom: 108px`，CSS `:has()` 判断）。"刷新""打开播放页"的位置固定，回到顶部隐藏时也不下移。按钮绝对定位，容器不占位置，只有按钮本身响应点击。
- 状态来源：主进程在播放页打开 / 关闭时推送 `player:main-state { opened }`，内置浏览器打开 / 关闭时推送 `browser:main-state { opened }`；主页面重新加载时在 `dom-ready` 各补发一次。主页面上的 `opened` 不区分多窗口和单窗口。
- 单窗口模式的悬浮窗默认位置向左让出按钮区域（9.4），按钮组不需要跟着悬浮窗移动。悬浮窗被拖到右侧盖住按钮时按钮仍保持原位。
- 单窗口模式播放页铺满（`html.ytdc-main-covered`）或设置 modal 打开（`html.ytdc-modal-open`）时整组隐藏，主页面被盖住时不会误点到。
- 按钮在 `window` 的捕获阶段监听 `scroll`，另在 `yt-navigate-finish` 时重算，单页应用切换页面后滚动位置归零也能正确隐藏。颜色按 `html[dark]` 切换；系统开启"减少动态效果"时音量条停止动画。

### 7.11 窗口切换快捷键

| 位置 | 按键 | 行为 |
| --- | --- | --- |
| 主界面、播放页、内置浏览器 | B（输入框里不生效）、Ctrl+Tab | 按 主界面 → 播放页 → 内置浏览器 → 主界面 的顺序切到下一个打开着的页面，跳过没有打开的。只开着两个时就是两者互相切换；只有主界面时无动作 |
| 播放页 | A | 回到主界面（8.4 / 9.4），不参与循环 |

- 切换在主进程的 `switchWindow`（`src/main/index.ts`）里统一处理，顺序由 `nextWindow`（`src/shared/window-switch.ts`）决定。"当前页面"在多窗口模式下是收到按键的页面（按调用方角色）；单窗口模式三者叠在主窗口上，按最上面显示的是哪个判断（浏览器页 → 铺满的播放页 → 主界面），焦点在悬浮窗里按键也算在主界面上。
- 各目标的动作：切到主界面，多窗口显示主窗口（从播放页切走时和"回到主界面"一样取消置顶）；单窗口先把铺满的播放页缩成悬浮窗，再收起浏览器页，中间不会露出铺满的播放页。切到播放页，多窗口显示播放窗口；单窗口先收起浏览器页，再把悬浮窗恢复铺满。切到内置浏览器，多窗口显示浏览器窗口；单窗口把收起的浏览器页重新盖到主窗口上（铺满的播放页留在下面）。从播放页切走前调用 `PlayerHost.yieldFront()`：取消置顶，单窗口模式还会先退出小窗。
- 单窗口模式下切走时浏览器页只是收起（`BrowserHost.hideFromMain`），网页保留，可以再切回来或点主界面右下角"打开浏览器"（7.10）。header 的"关闭当前页"和"打开主页面"仍然关闭浏览器页。
- B 在主页面、播放页由页面在 `window` 捕获阶段监听后发送 `window:switch`；长按的重复按键不处理。
- Ctrl+Tab 在主进程处理：Chromium 把它当作浏览器级快捷键，页面收不到 keydown。主窗口、播放页、内置浏览器的 webContents 都监听 `before-input-event`，命中后 `preventDefault()` 再调用 `switchWindow`。输入框、设置 modal 打开时也切换（主进程不判断页面焦点状态）。
- 主界面的 B 监听在设置 modal 创建之后注册，B 在 `isEditable()` 为真时不处理。设置 modal 打开时由 modal 自己的按键处理接管：焦点在文本输入框、文本域时按输入处理，其余位置（按钮、单选项等）按 B 切换窗口。播放页沿用 8.9 的捕获监听，B 在输入框判断之后处理。
- B / Ctrl+Tab 不是 YouTube 的快捷键，拦截后不影响页面。
- 内置浏览器在主进程处理（`browser-host.ts`）：壳页（header）没有输入框，B 和 Ctrl+Tab 都在 `before-input-event` 里拦截后切换。内容视图是任意站外网页、不加载 preload，Ctrl+Tab 同样直接拦截；B 不拦截，照常交给网页，同时在独立的 isolated world 里检查 `document.activeElement`，不在输入位置才切换。输入框、文本域、下拉框、`contenteditable`、`role="textbox"`、`designMode` 都算输入位置；焦点在 iframe 里时看不到里面的元素（可能是跨域的输入框），也按输入处理。带修饰键（Shift、Cmd、Ctrl、Alt）的 B、长按的重复按键、输入法组字中的按键都不处理。

### 7.12 主界面主题

设置 modal 的"外观"分组最上面是"主题"分组，包含"主界面主题"（三个带效果示意的卡片）和"播放窗口与浏览器主题"。

| 选项 | 行为 |
| --- | --- |
| 跟随系统（默认） | 跟随 macOS / Windows 的浅色 / 深色外观，系统切换时实时更新 |
| 浅色 | 客户端 UI 始终使用浅色 |
| 深色 | 客户端 UI 始终使用深色 |

- 控制整个主窗口：YouTube 主页面、注入的客户端按钮 / 三键 / 悬浮按钮、设置 modal、窗口底色、本地启动页 / 网络错误提示页。
- 主进程用 `resolveMainTheme()` 解析（固定值优先，`system` 取 `nativeTheme.shouldUseDarkColors`）；启动时 `initTheme()` 按它初始化，`applyThemeCookie()` 把主分区 `PREF` 的 `f6` 写成对应主题，窗口底色和本地页面也用它。
- 设置变化或系统外观变化时：更新 `PREF`、清一次主分区 HTTP 缓存、按当前地址重新加载主页面，并更新窗口底色。设置 modal 打开时，重新加载后自动重新打开（`settings:visible` + `settings:open`）。
- 本地页面（启动页、网络错误提示页）在每次加载时通过同步通道 `app:main-theme` 读取主题，首帧之前设置 `html[dark]`；不能用 `additionalArguments`，它是窗口创建时的固定值，页面重新加载后还是旧主题。停在网络错误页时切换主题直接重新加载本地错误页（保留错误信息，不重新请求 YouTube，避免无网时再等 10s）；停在启动页时重新加载启动页，再重新请求目标地址。
- header 的主题按钮也是修改这个设置（固定浅色 / 深色之间切换）；系统跟在设置里选。
- 播放页主题为"跟随主窗口"时会同步切换播放页（8.10）。
- 三个卡片是纯 CSS 效果示意（跟随系统为左右分半，浅色 / 深色为对应底色）。

### 7.13 语言

设置 modal 的"通用"分组里有"语言"，位于该页最上方：

```ts
// src/shared/i18n/index.ts
export const LANGUAGES = [
  { id: 'zh', labelKey: 'languageChinese', accept: 'zh-CN,zh;q=0.9,en;q=0.8', hl: 'zh-CN' },
  { id: 'zh-TW', labelKey: 'languageTraditionalChinese', accept: 'zh-TW,zh;q=0.9,en;q=0.8', hl: 'zh-TW' },
  { id: 'en', labelKey: 'languageEnglish', accept: 'en-US,en;q=0.9', hl: 'en' },
]
export type MessageKey = keyof typeof zh // 以 zh.json 的 key 为准
```

```json
// src/shared/i18n/en.json
{ "settingsTitle": "Client settings", "clientLanguage": "Client language" }
```

- 文案 key 全部是英文 camelCase 且扁平命名（如 `settingsTitle`、`backToMain`），JSON 的 key 就是 `MessageKey`。
- 新增语言：在 `src/shared/i18n/` 下加 `xx.json`，在 `MESSAGES` 里注册，并在 `LANGUAGES` 里加一项（`labelKey` 指向该语言显示名的 key）；设置弹窗的下拉从这张表生成。
- 占位符用 `{version}` / `{error}` 形式，由 `translate(lang, key, params)` 替换。
- 语言保存在 `Settings.language`；修改后**不需要重启客户端**：主进程更新两个分区的 `Accept-Language` 和 PREF 的 `hl`，重建应用菜单 / 托盘，重新加载主窗口和播放页（设置弹窗自动重新打开）。设置底部的"重启客户端"按钮（`app:restart`）只在禁用 GPU 加速与本次启动实际应用的值不同时显示，改回原值后隐藏。
- 停在网络错误页时切换语言直接重新加载本地错误页（保留错误信息，不重新请求 YouTube），新文案由 preload 在页面加载时通过 `app:language` 读取；停在启动页时重新加载启动页后，再重新请求目标地址。
- YouTube 界面：启动时给主分区和播放页分区的 session 设置 `Accept-Language`，并把 PREF 的 `hl` 改成对应语言（播放页分区由 Cookie 同步复制）；主窗口和播放页的 YouTube 界面都会切换。
- 客户端 UI：preload 在页面加载时通过同步 IPC `app:language` 读取当前语言（刷新页面即生效），页面通过 `src/render/shared/i18n.ts` 的 `t(key, params?)` 取文案（key 为英文 camelCase，词表在 `src/shared/i18n/zh.json` / `zh-TW.json` / `en.json`；缺失 key 回退 `zh.json`）。已经覆盖设置弹窗、masthead 按钮、右下角悬浮按钮、播放页 header / 悬浮条、Windows 三键、托盘、macOS 应用菜单、登录被拒弹框和更新提示。
- 网络错误提示页 `resources/offline.html` 只有结构，文案由 `src/render/main/offline.ts` 按客户端语言填写（带 `<strong>` / `<code>` 的句子用 `tNodes` 把 `{name}` 占位符换成节点），并按语言设置 `<html lang>`；页面标题固定为 `YouTube Desktop`，提示页显示时改为翻译后的标题。
- `settings:set` 校验失败时返回的 `error` 是词表 key，由设置弹窗用 `t()` 翻译后显示。

### 7.14 Shorts

Shorts 默认在主窗口内浏览和播放：

- 主世界 hook 不拦截 `/shorts/<id>` 的 `yt-navigate`；第二层点击捕获和主进程 `will-navigate` / `did-navigate*` 兜底也放行，Shorts 停留主窗口（7.8）。
- 主窗口在 Shorts 页面取消静音（`wc.setAudioMuted(false)`），离开后恢复静音；`media-block` 在 Shorts 页面不暂停视频（7.9）。
- 右上角 header 下方显示“在播放页中打开”按钮（`#ytdc-shorts-open`，仅 `/shorts/<id>` 页面），点击先暂停主窗口里的 Short，再发 `video:open`，用播放页打开当前 Short。评论、简介等面板打开时（`ytd-engagement-panel-section-list-renderer[visibility="ENGAGEMENT_PANEL_VISIBILITY_EXPANDED"]`）按钮只显示图标：宽窗口下面板右边紧贴上下翻页栏，完整按钮会挡住面板的关闭按钮和评论的“⋮”菜单，图标落在翻页栏的空白里（2026-12 实测）。
- 从 Shorts 打开新窗口（修饰键点击、`target=_blank`）和启动参数里的 Shorts 地址都回主窗口；播放页仍支持 Shorts（8.x 的居中规则）。

### 7.15 快捷键

设置 modal → 快捷键，只读展示主界面和播放页的快捷键；按键提示按平台显示（macOS 用 `⌘`，Windows 用 `Alt` / `Ctrl`）：

- 主界面：B / Ctrl+Tab 切换主窗口与播放页；后退 / 前进（macOS `⌘[` / `⌘]`，Windows `Alt+←` / `Alt+→`）；刷新（macOS `⌘R`，Windows `Ctrl+R` / `F5`）；macOS 另有 `⌘,` 打开设置；窗口缩放：Ctrl（macOS 为 `⌘`）+ `-` / `+` / `0` 缩小、放大、恢复 100%。
- 播放页：A / B / Ctrl+Tab 回到主界面；S 小窗播放 / 恢复；Esc 退出小窗（播放器全屏时交给 YouTube）。
- 全局：老板键，隐藏 / 显示所有窗口，隐藏时暂停播放。默认 Ctrl+Shift+V（三端都是 Control 键），这一组可以关闭、点"修改"后按下新的组合键（方案见 [specs/2026-12-15-boss-key.md](../specs/2026-12-15-boss-key.md) 第 9 节）。
- 输入框、搜索框内不响应单字母快捷键；Ctrl+Tab 由主进程处理，输入时也生效（7.11、8.9）。
- 主界面、播放页：G 最大化 / 退出最大化（7.16）。

### 7.16 最大化快捷键

| 位置 | 按键 | 行为 |
| --- | --- | --- |
| 主界面、播放页、内置浏览器（header 和网页） | G（输入框里不生效） | 所在窗口最大化；已经最大化时退出最大化。单窗口模式下三者都在主窗口上，作用于主窗口；多窗口模式作用于各自的窗口 |
| 播放页小窗、全屏（窗口全屏或播放器全屏） | G | 不处理 |

- 最大化统一走主进程的 `toggleMaximize`（`src/main/index.ts`），Windows 三键的最大化按钮（`window:toggle-maximize`）也走这里。窗口全屏或最小化时不处理；播放页所在的窗口是小窗时不处理：小窗锁定了宽高比、强制置顶，最大化后再退出小窗，恢复的尺寸和置顶状态都会错。多窗口模式下播放窗口是小窗时，主窗口、浏览器窗口按 G 照常生效。
- 单窗口模式的悬浮窗算在主界面上：焦点在悬浮窗里按 G，最大化主窗口，悬浮窗按到右边、下边的距离重新贴到右下角。
- 主页面、播放页在 `window` 捕获阶段监听 `keydown`（和 B 同一处），`isEditable()` 为真时不处理；命中后 `stopImmediatePropagation()`，G 不是 YouTube 的快捷键，拦截不影响页面。页面侧再判断一次 `document.fullscreenElement`，播放页还判断 `state.mini`，小窗、播放器全屏时只拦截不发送。
- 主界面带修饰键（Shift、Cmd、Ctrl、Alt）的 G 不处理；播放页沿用 8.9 的规则，只排除 Cmd、Ctrl、Alt。长按的重复按键只处理第一次，否则窗口会来回切换。
- 设置 modal 打开时由 modal 的按键处理接管，和 B 一样：焦点不在文本输入框、文本域时按 G 最大化 / 退出最大化。
- 内置浏览器在主进程的 `before-input-event` 里处理，规则同 7.11 的 B：壳页直接拦截；内容页不拦截，交给网页，同时在 isolated world 里检查焦点，不在输入位置才切换。站外网页自己用 G 做快捷键时两边都会响应。

## 8. 播放窗口

### 8.1 窗口参数

```ts
const PLAYER_WINDOW = { defaultWidth: 1086, defaultHeight: 660, minWidth: 640, minHeight: 400 }   // 默认尺寸同参考项目
const PLAYER_TRAFFIC_LIGHT = { x: 12, y: 16 }                                                     // 同参考项目，对应 48px header

const playerWindow = new BrowserWindow({
  ...playerWindowState.bounds(),
  minWidth: PLAYER_WINDOW.minWidth,
  minHeight: PLAYER_WINDOW.minHeight,
  show: false,
  titleBarStyle: 'hidden',
  trafficLightPosition: PLAYER_TRAFFIC_LIGHT,
  backgroundColor: themeBackground(),
  webPreferences: { ...webPreferences, preload: join(__dirname, '../preload/player.cjs') },
})
```

- 使用独立的 `persist:youtube-player` 分区（8.10）：打开播放页前从主分区同步 Cookie，登录态一致；PREF 主题可以与主窗口不同。
- 窗口和单窗口播放视图的底色跟随主题（`themeBackground()`）：浅色 `#ffffff`、深色 `#0f0f0f`。单窗口打开视频时页面还没加载出来显示的是白色，不再黑屏；悬浮窗恢复铺满的过渡期间视图背景保持透明，主题变化不会覆盖。
- 位置尺寸记两份：正常尺寸（`playerWindowState`）、小窗尺寸（`miniWindowState`），互不覆盖。
- 窗口标题沿用页面标题（Electron 默认行为），任务栏、`Cmd + ~` 切换时能看到视频名。

### 8.2 隐藏 YouTube header

preload 顶层调用 `webFrame.insertCSS`，masthead 不会闪现（第 3 节第 4 条）：

```css
#masthead-container,
ytd-miniplayer,                       /* YouTube 自带的页内小窗 */
.ytp-miniplayer-button,
ytd-mini-guide-renderer,              /* Shorts 页左侧的迷你导航栏 */
tp-yt-app-drawer#guide {              /* 宽窗口（约 1313px 起）Shorts 页的常驻侧栏 */
  display: none !important;
}

/* 导航隐藏后 YouTube 仍按导航宽度留左边距（常驻 240px、迷你 72px），去掉后 Shorts 居中 */
ytd-page-manager#page-manager {
  margin-left: 0 !important;
}

/* Shorts 加载骨架给左侧导航留了 120px 内边距，去掉后加载中的播放器居中 */
#player.skeleton.shorts {
  padding-left: 0 !important;
}

/* 841px 起 YouTube 给 #shorts-container 留 96px 右边距放上下切换按钮，视频偏左 48px；
   左边补同样的边距后视频居中。打开评论等面板（is-watch-while-mode）、小窗、悬浮窗时不改 */
@media (min-width: 841px) {
  html:not(.ytdc-mini):not(.ytdc-float) ytd-shorts:not([is-watch-while-mode]) #shorts-container {
    margin-left: 96px !important;
  }
}

/* 给客户端 header 让出 48px，再加 15px 页面边距；变量设在 ytd-watch-flexy 自身，必须写在这个元素上（第 3 节第 10 条） */
ytd-app { --ytd-masthead-height: 63px !important; }
ytd-watch-flexy { --ytd-watch-flexy-masthead-height: 63px !important; }
ytd-shorts { --ytd-shorts-masthead-height: 63px !important; }   /* M0 确认 Shorts 页变量所在元素 */

html:not(.ytdc-html-fullscreen) ytd-page-manager#page-manager {
  margin-top: 63px !important;
}

/* 播放器全屏：隐藏客户端 header，交给 YouTube 自己的全屏布局 */
html.ytdc-html-fullscreen #ytdc-player-header { display: none !important; }
```

- 播放页加载图不在播放页 DOM 里：`src/main/windows/loading-view.ts` 用独立的 `WebContentsView`（BrowserView 的替代）加载 `resources/loading.html`（图片 `resources/youtube.png`，按 `min(120px, 30vmin)` 缩放），覆盖在播放窗口 / 播放视图上方。打开、刷新、切换窗口模式后显示；播放页 `dom-ready` 后等两帧移除。背景跟随播放页主题（浅色 `#fff`、深色 `#0f0f0f`），加载页可拖动窗口。
- 页面和 header 之间留 15px 边距（2026-12-26）：页面从 63px 开始（48px header + 15px），`ytd-app`、`ytd-watch-flexy`、`ytd-shorts` 的 masthead 高度变量和 `#page-manager` 的 `margin-top` 一起改为 63px。本地播放页 `#ytdc-local` 的 `top` 也是 63px。剧场模式不留边距：`ytd-watch-flexy[theater]` 时页面边距、变量恢复到 48px，剧场容器高度仍为 `calc(100vh - 48px)`。小窗、悬浮窗、播放器全屏保持原来的铺满布局（0）；滚动条轨道仍从 48px header 下沿开始。
- 播放器全屏走 HTML Fullscreen API，Electron 会让窗口一起进入全屏。preload 监听 `fullscreenchange`，切换 `ytdc-html-fullscreen`。
- 窗口全屏（macOS 绿色按钮）不隐藏 header，只去掉交通灯留白，类名为 `ytdc-fullscreen`，与主窗口一致。
- masthead 隐藏后，YouTube 页面里的搜索、返回入口一并消失。播放页只做播放，返回由"回到主界面"承担。

### 8.3 播放页 header

```text
macOS
┌────────────────────────────────────────────────────────────────────┐
│ ● ● ●  [⌂ 打开主界面]  ←  →  ⟳     视频标题……            📌  ⧉  ⚙ │ 48px
├────────────────────────────────────────────────────────────────────┤
│                  YouTube 播放页（masthead 已隐藏）                   │

Windows
┌────────────────────────────────────────────────────────────────────┐
│ [⌂ 打开主界面]  ←  →  ⟳       视频标题……            📌  ⧉  ⚙ │ ─  □  ✕ │
└────────────────────────────────────────────────────────────────────┘
  ✕（关闭当前页）只在单窗口模式显示，位于“打开主界面”右边；后退 / 前进 / 刷新在它右边
```

尺寸照搬参考项目 `PlayerHeader.vue`：

| 元素 | 规格 |
| --- | --- |
| header | 高 48px，左右内边距 12px，`position: fixed; top: 0`，可拖拽 |
| macOS 左侧留白 | 65px，对应交通灯 `{ x: 12, y: 16 }` |
| 打开主界面 | 高 32px，左右内边距 14px，圆角 4px，图标 22px + 14px 文字，有底色 |
| 后退 / 前进 / 刷新 | 36×36 图标按钮（图标 22px），左间距 10px；位于“打开主界面”右边（单窗口模式在“关闭当前页”右边），后退 / 前进无历史时禁用，刷新时图标旋转 |
| 关闭当前页 | 36×36 图标按钮（图标 22px），位于"打开主界面"右侧，只在单窗口模式显示 |
| 标题 | 居中，单行省略，左右各留 80px |
| 固定、小窗、设置 | 36×36（图标 22px），圆角 4px，左间距 10px；默认针尖朝左下，固定后针尖朝下。设置在小窗右边，点击切到主窗口并打开设置 modal 的"窗口"分组 |
| Windows 三键 | 前面 1×16px 分隔线（左间距 20px），按钮 36×36、圆角 4px（图标 20px），与左侧图标按钮一致；主窗口为 40×40 圆形 |

颜色按 `html[dark]` 切换：

| | 暗色 | 浅色 |
| --- | --- | --- |
| header 背景 | `#1a1a1a`（比页面底色略浅） | `#f8f8f8`（比页面底色略深） |
| 底部分隔线 | `rgba(255,255,255,0.06)` | `rgba(0,0,0,0.06)` |
| 文字、图标 | `#f1f1f1` | `#0f0f0f` |
| 按钮悬停、"回到主界面"底色 | `rgba(255,255,255,0.1)` | `rgba(0,0,0,0.05)` |

按钮行为：

| 按钮 | 多窗口 | 单窗口 | 快捷键 |
| --- | --- | --- | --- |
| 回到主界面 | 见 8.4 | 播放页缩为悬浮窗，露出主界面（9.4） | A / B / Ctrl+Tab |
| 关闭当前页 | 不显示 | 关闭播放页并回到主界面（9.6） | - |
| 后退 / 前进 | 播放页历史前进 / 后退，无历史时禁用 | 同左 | - |
| 刷新 | 重新加载播放页 | 同左 | - |
| 固定 | 播放窗口置顶 / 取消置顶（8.5） | 作用于主窗口 | - |
| 小窗 | 进入小窗（8.6） | 主窗口整体缩为小窗（9.5） | S |
| 设置 | 切到主窗口并打开设置 modal 的"窗口"分组（7.7、7.11） | 同左 | - |
| 最小化、最大化 / 还原 | 作用于播放窗口 | 作用于主窗口 | - |
| 关闭（Windows） | 见 8.8 | 见 9.6 | - |

实现要点：

- header 挂在 `document.body` 下，节点用 DOM API 创建（7.5 的 `icon()` 工具）。
- `z-index` 2147483000，高于页面内所有元素；播放器全屏时 YouTube 的全屏元素在 top layer，不会被 header 遮挡。
- 按钮、标题设为 `no-drag`；双击 header 空白处与主窗口相同（7.6）。
- 是否显示"关闭当前页"、是否已固定、是否小窗，都来自主进程推送的 `player:state`，页面不自行判断窗口模式；后退 / 前进是否可用来自 `nav:state`，由播放页 webContents 的历史和加载状态推送。
- 标题：监听 `<title>` 的变化（`MutationObserver`），去掉前缀的未读数 `(3) ` 和后缀 ` - YouTube`。YouTube 页内切换视频时标题随之更新。

### 8.4 回到主界面（多窗口）

```ts
function goMain() {
  if (state.pinned && !state.mini) setPinned(false)   // 与参考项目一致：取消置顶，主窗口才能到前面
  mainWindow.show()
  mainWindow.focus()
}
```

- 播放窗口保持原样，视频继续播放。
- 小窗状态下不取消置顶，小窗继续浮在主窗口上方，这是小窗的用途。这一点与参考项目不同（参考项目回到主界面时总是取消置顶）。
- 主窗口被隐藏（macOS 关闭、Windows 托盘）时重新显示；最小化时 `restore()`。

### 8.5 固定

```ts
// Windows 必须用 normal，不能用 floating（见下）
const ON_TOP_LEVEL = IS_WIN ? 'normal' : 'floating'

function setPinned(pinned: boolean) {
  const win = playerHost.hostWindow()        // 多窗口为播放窗口，单窗口为主窗口
  win.setAlwaysOnTop(pinned, ON_TOP_LEVEL)
  state.pinned = pinned
  pushPlayerState()
}
```

- 只保存在内存，下次启动不恢复。
- 进入小窗时自动固定，退出小窗时恢复进入前的固定状态。
- 置顶层级（2026-12，Windows 11 实测）：macOS / Linux 用 `floating`。Windows 不能用 `floating`：Electron 45.6.1 把 `floating` / `torn-off-menu` / `modal-panel` / `main-menu` / `status` 当成 macOS 上"在 Dock 下面"的等价物，调用 `NativeWindowViews::MoveBehindTaskBarIfNeeded()` 把窗口插到任务栏后面；实测这条路径反而让窗口丢掉 `WS_EX_TOPMOST`，置顶完全失效、排到普通窗口后面。Windows 传 `normal`：`setAlwaysOnTop(true)` 的 z-order 仍是 `kFloatingWindow`，只是不套用"任务栏后面"的处理，窗口真正置顶；`setAlwaysOnTop(false)` 照常取消。

### 8.6 小窗

```text
┌───────────────────────────────────────────┐
│ (● ● ●)  ⌂   视频标题（滚动）…    📌  ⤢  ✕ │ ← 48px 渐变悬浮条，悬停时显示
│                                           │
│                 视频画面                   │
│  ▶  ━━━━━━━━━━━━━━━━━━━  YouTube 控制栏   │
└───────────────────────────────────────────┘
  交通灯只在 macOS、悬浮条显示时出现；✕ 只在 Windows 显示
```

**主进程（多窗口）**

```ts
const MINI = { longSide: 480, minWidth: 288, minHeight: 162 }

async function enterMini(ratio = state.videoRatio) {
  const win = playerWindow
  if (state.mini) return
  if (win.isFullScreen()) { win.setFullScreen(false); await once(win, 'leave-full-screen') }
  state.preMini = { maximized: win.isMaximized(), pinned: state.pinned }
  playerWindowState.unmanage()                    // 正常尺寸不被小窗覆盖
  if (state.preMini.maximized) win.unmaximize()
  win.setMaximizable(false)
  win.setFullScreenable(false)
  state.mini = true
  pushPlayerState()
  await waitPlayerLayout('ytdc-mini')   // 等页面切到小窗布局（隐藏 header）并渲染两帧
  win.setMinimumSize(MINI.minWidth, MINI.minHeight)
  win.setBounds(miniWindowState.boundsFor(ratio), true)   // 上次的小窗位置；首次为当前屏幕工作区右下角，边距 24px
  win.setAspectRatio(ratio)
  miniWindowState.manage(win)
  setPinned(true)
  if (IS_MAC) win.setWindowButtonVisibility(false)
  startCursorWatch(win)
}

function exitMini() {
  const win = playerWindow
  if (!state.mini) return                         // 幂等，多个入口都会调用
  stopCursorWatch()
  miniWindowState.unmanage()
  win.setAspectRatio(0)
  win.setMaximizable(true)
  win.setFullScreenable(true)
  win.setMinimumSize(PLAYER_WINDOW.minWidth, PLAYER_WINDOW.minHeight)
  win.setBounds(playerWindowState.bounds(), true)
  playerWindowState.manage(win)
  if (state.preMini.maximized) win.maximize()
  setPinned(state.preMini.pinned)
  if (IS_MAC) win.setWindowButtonVisibility(true)
  state.mini = false
  pushPlayerState()
}
```

- 先推 `player:state` 并等页面按小窗布局渲染完，再 `setBounds`：`setBounds(..., true)` 的 macOS 缩放动画会阻塞主进程，若动画结束后才推状态，页面在整个动画期间还是旧布局，header 会在小窗里露出约 400ms（2026-12 实测）。等待由 `waitPlayerLayout()` 完成：轮询页面上的 `ytdc-mini` class，再等两帧，超时 300ms；页面还没 `dom-ready`（例如隐藏状态复用窗口）时不等。悬浮窗（9.4）进入时同理，等 `ytdc-float`。
- 进入小窗 / 悬浮窗的过渡期间显示加载图（窗口可见且页面就绪时），等窗口中页面按目标尺寸再渲染两帧后收起，盖住刚进入时的页面重排抖动；加载图收起由 `finishTransitionLoading()` 统一处理，期间开始新导航时交给 `dom-ready`。
- 小窗里页面始终给 `<html>` 加 `ytdc-cover`，让视频用 `cover` 裁切铺满播放器：小窗窗口按视频比例锁定，静止时 cover 和 contain 效果一样；进入小窗时窗口已经缩放但 YouTube 还按旧尺寸摆视频的那几帧，这样既不会露出 header 位置的页面底色，视频也不会缩在窗口角落（退出小窗的过渡见下文）。悬浮窗固定 16:9、可能长期和视频比例不一致，只在切换过程中（`player:state.shrinking` 为 true）铺满，缩放到目标尺寸后主进程推 `shrinking: false` 移除类名，非 16:9 视频仍保留原本的黑边。
- 小窗尺寸按视频比例计算，长边 480px：横屏 16:9 为 480×270，竖屏（Shorts）为 270×480。
- 宽高比来自页面：preload 在捕获阶段监听 `loadedmetadata`，读取 `videoWidth / videoHeight` 后发 `player:video-ratio`。小窗期间换了比例不同的视频，保持宽度不变，重算高度并重新 `setAspectRatio`。
- 小窗状态写入 `miniWindowState`。关闭播放窗口时正处于小窗的，下次打开视频仍以小窗打开（与参考项目一致）。

**页面布局**

主进程推送 `player:state { mini: true }` 后，preload 给 `<html>` 加 `ytdc-mini`，让播放器铺满视口，再派发一次 `resize` 事件让播放器按新尺寸布局（第 3 节第 11 条）：

```css
html.ytdc-mini,
html.ytdc-mini body { overflow: hidden !important; }

html.ytdc-mini ytd-app { visibility: hidden !important; }   /* 不用 display: none，避免播放器被卸载 */

html.ytdc-mini #movie_player {
  visibility: visible !important;
  position: fixed !important;
  inset: 0 !important;
  width: 100vw !important;
  height: 100vh !important;
  z-index: 2147482000 !important;
}

html.ytdc-mini #ytdc-player-header { display: none !important; }
```

- 同一个 webContents，不重新加载，播放不中断。
- Shorts 页的播放器不是 `#movie_player`（M0 确认选择器，候选 `#shorts-player`），选择器放在 `selectors.ts`。
- Shorts 在小窗 / 悬浮窗里居中：隐藏 header 后，`ytd-page-manager` 仍带 63px 上边距，短片卡片固定 315px 宽且带 `contain: size layout`，铺满的播放器会以卡片为定位基准而偏移。`player.css` 在小窗 / 悬浮窗类下把页面 manager 的上边距设为 0、`#shorts-container` 用 `overflow: clip` 阻止横向滚动、去掉 `.reel-video-in-sequence-new` 的 `contain`，进入时再复位页面滚动，播放器和视频居中。
- 退出小窗时去掉类名，再派发一次 `resize`。
- 退出小窗的过渡：窗口放大后、页面按新尺寸出第一帧之前，显示的还是小窗布局的旧画面，会缩在放大后窗口的左上角。`exitMini()` 先显示加载图，再给页面加 `ytdc-mini-exiting`（背景透明、`body` 透明度 0）并等两帧，再恢复窗口尺寸、推 `player:state { mini: false }`；页面按正常布局渲染两帧并再等 120ms 后发 `player:mini-exit-ready`，主进程收到后去掉隐藏类并收起加载图。等待有超时兜底（隐藏 300ms / 渲染就绪 500ms），关闭或销毁播放页时取消过渡。窗口隐藏或页面还没 `dom-ready` 时跳过过渡，直接恢复尺寸（8.8 关闭多窗口播放页时窗口先隐藏）。

**悬浮条**

- 结构参考 `PlayerMiniHeader.vue`：高 48px，背景 `linear-gradient(to bottom, rgba(0,0,0,0.8), rgba(0,0,0,0))`，白色图标。
  - 左侧：回到主界面；macOS 左边距 80px，给交通灯留位；
  - 中间：滚动标题；
  - 右侧：固定、退出小窗；Windows 再加关闭。
- 悬浮条可拖拽，按钮不可拖拽。视频画面不可拖拽，单击仍是 YouTube 的暂停 / 播放。
- 显示条件：鼠标在窗口内，并且 YouTube 控制栏可见（`#movie_player` 没有 `ytp-autohide` 类）或鼠标在悬浮条上。与控制栏同步显示、隐藏，观感一致。
- 鼠标位置由主进程判断：Windows 下拖拽区域属于非客户区，页面收不到 `mousemove` / `mouseleave`，所以小窗期间主进程每 100ms 读取 `screen.getCursorScreenPoint()`，变化时推送 `player:hover { inWindow, inBar }`（参考项目同样用轮询）。
- macOS 交通灯随悬浮条显示：`setWindowButtonVisibility(visible)`。

### 8.7 播放页内的跳转

- 播放页内点击推荐视频、播放列表、自动连播：在当前播放页切换，不拦截。
- 点击频道、话题、搜索等非视频页面：主世界 hook 拦截（7.8 中 `role === 'player'` 的分支），通过 `main:open-url` 交给主窗口加载并显示主窗口，播放页继续播放。
- 键盘 `i`（YouTube 页内小窗）在捕获阶段拦截。页内小窗会把播放页切回浏览模式，与客户端小窗冲突。
- 站外链接、`window.open` 按 6.4 处理。
- 兜底：`did-navigate-in-page` 发现播放页跳到了非视频页面时，把地址交给主窗口，播放页 `goBack()`。

### 8.8 关闭与复用（多窗口）

- 点击关闭（Windows 三键、macOS 红灯、`Cmd+W`）时，在 `close` 事件中 `preventDefault()`，然后：
  1. 播放器全屏时先退出全屏；
  2. 记录是否处于小窗，然后取消置顶；
  3. `webContents.loadURL('about:blank')`：停止播放、释放页面内存，隐藏的窗口不会继续出声；
  4. `hide()`。
- 再次打开视频：显示窗口并 `loadURL(视频地址)`。上次关闭时是小窗的，加载后进入小窗。
- 退出应用（`before-quit`）时放开拦截，真正关闭窗口。
- 主窗口关闭并退出应用时，播放窗口一起关闭。

### 8.9 快捷键

| 按键 | 行为 | 说明 |
| --- | --- | --- |
| A / B / Ctrl+Tab | 回到主界面 | A 同参考项目；B、Ctrl+Tab 也可从主界面切到播放页（7.11） |
| S | 进入 / 退出小窗 | 同参考项目 |
| Esc | 小窗中退出小窗 | 播放器全屏时 Esc 由 YouTube 退出全屏，不处理；其他时候交给 YouTube（会退出剧场模式） |
| X | 切换剧场模式，与 YouTube 的 T 相同 | 在原按键目标上派发 `t` 键；小窗、悬浮窗、Shorts 只拦截（方案 theater 4.3） |
| G | 最大化 / 退出最大化 | 单窗口模式作用于主窗口；小窗、全屏时只拦截（7.16） |
| i | 拦截 | 见 8.7 |

- 在 `window` 捕获阶段监听 `keydown`，焦点在输入框、文本域、`contenteditable`（评论框）时不处理；Ctrl+Tab 在主进程的 `before-input-event` 里处理（7.11），输入时也生效。
- 命中后 `stopImmediatePropagation()`。A、B、S、X、G、Ctrl+Tab 目前不是 YouTube 的快捷键，拦截不影响播放器。

### 8.10 播放页主题

设置 modal → 外观 → 主题 → 播放窗口与浏览器主题里可以单独设置播放页主题，内置浏览器的 header 也使用这个设置：

| 选项 | 行为 |
| --- | --- |
| 跟随主窗口（默认） | 使用主窗口当前主题，主窗口切换主题时播放页跟着变 |
| 浅色 | 播放页始终使用浅色，主窗口主题不变 |
| 深色 | 播放页始终使用深色，主窗口主题不变 |

实现：

- 设置在 `Settings.playerTheme`（`follow` / `light` / `dark`），通过 `settings:set` 修改，主进程广播 `settings:changed`。
- 主进程用 `effectivePlayerTheme()` 解析：固定浅色 / 深色优先，`follow` 时取主界面主题（`resolveMainTheme()`，7.12）。
- 播放页使用独立分区 `persist:youtube-player`。打开前（以及切换视频前）调用 `syncPlayerSession()`：清空播放页分区的 Cookie，从主分区复制全部 Cookie，保留登录态；`PREF` 的 `f6` 改为播放页主题（深色 `400`、浅色 `80000`）。主题变化时顺带清一次 HTTP 缓存，避免重新加载拿到旧主题页面。
- 不修改 `html[dark]`：YouTube 的组件颜色不仅看这个属性，强行改会让推荐栏、页面背景等样式不一致。播放页从它的 PREF 加载，和 YouTube 自己的主题切换结果一致。
- 设置变化或跟随模式下主窗口主题变化时，重新同步 Cookie 并按当前进度重新加载播放页：读取 `{ url, t, paused }`，用 `withStartTime()` 恢复进度，原来的暂停状态通过 `player:state.startPaused` 恢复。
- 播放窗口 / 播放视图的底色同步使用 `effectivePlayerTheme()`。
- 内置浏览器（17.8）复用这个设置：header 壳页的 `html[dark]`（页面加载时同步读取 `app:main-theme`，之后由 `browser:theme` 推送）、浏览器窗口 / 单窗口壳视图的底色、加载图底色都用 `effectivePlayerTheme()`。播放窗口主题设置变化，或跟随模式下主界面主题变化时，调用 `BrowserHost.setTheme()` 更新，不需要重新加载。网页内容是站外页面，不受影响。
- 播放页上报的 `app:theme` 只更新播放页自己的底色，不覆盖主窗口主题和 electron-store 里的 `theme`。

### 8.11 播放页回到顶部

播放页右下角也有"回到顶部"悬浮按钮（`src/render/player/to-top.ts`），和主界面（7.10）一致：

- 页面下滑超过 100px（`window.scrollY`）时出现，点击平滑滚动到页面顶部。
- 按钮和容器复用 `fixed-buttons.css` 里的基础样式（44×44 圆形、`html[dark]` 配色），位置在右、下各 24px；按钮隐藏时容器不占位置。
- 小窗（`html.ytdc-mini`）、悬浮窗（`html.ytdc-float`）、播放器全屏（`html.ytdc-html-fullscreen`）时整组隐藏。
- 在 `window` 捕获阶段监听 `scroll`，另在 `yt-navigate-finish` 时重算，单页应用切换视频后滚动位置归零也能正确隐藏。
- 播放器整块滚出可视区后（默认模式、剧场模式都是），右下角小播放器放在这个按钮上方（`bottom: 84px`，右边缘对齐），不遮挡按钮（[specs/2026-12-14-theater-mode.md](../specs/2026-12-14-theater-mode.md) 4.2）。

## 9. 窗口模式

### 9.1 切换流程

设置 modal 调用 `window-mode:set(mode)`，主进程按"关闭后按新模式重新打开"处理，不在两种承载方式之间迁移 webContents：

1. 正在切换时返回 `{ ok: false, reason: 'busy' }`；目标与当前相同时直接返回成功。
2. 广播 `window-mode:switching(true)`，设置 modal 显示"切换中…"并禁用选项。
3. 播放页已打开时，读取恢复信息（在播放页主世界执行，超时 1s，失败时只恢复地址）：

   ```ts
   const resume = await playerContents.executeJavaScript(`(() => {
     const v = document.querySelector('#movie_player video')
     return { url: location.href, t: Math.floor(v?.currentTime ?? 0), paused: v?.paused ?? false }
   })()`)
   ```

4. 按旧模式关闭播放页：先退出小窗、悬浮窗，再销毁播放窗口或播放视图。
5. 写入 `settings.windowMode`，广播 `settings:changed`。
6. 有恢复信息时按新模式打开：地址去掉原有的 `t` 参数，加上 `t=${t}s`；原来是暂停的，页面开始播放时立即暂停（主进程通过 `player:state.startPaused` 告诉 preload）。不恢复小窗。
7. 广播 `window-mode:switching(false)`，返回 `{ ok: true }`。

- 播放页打开时，设置 modal 在调用前先确认"切换后将重新打开当前视频"。
- 第 6 步失败只打日志，设置已经生效。用户可以重新打开视频。
- 启动时按 `settings.windowMode` 决定模式，运行期间只有这个流程会改变它。

### 9.2 单窗口模式布局

播放页是一个 `WebContentsView`，挂在主窗口的 `contentView` 上，铺满整个内容区，盖住主窗口的 YouTube 页面：

```text
┌──────────────────────────────────────────────────────────────┐
│ ● ● ●  [⌂ 回到主界面]  ✕       视频标题……       📌  ⧉ │ ─ □ ✕ │ ← 播放页自己的 48px header
├──────────────────────────────────────────────────────────────┤
│                                                              │
│              WebContentsView：YouTube 播放页                  │
│                                                              │
└──────────────────────────────────────────────────────────────┘
bounds = { x: 0, y: 0, width: contentWidth, height: contentHeight }
```

- 播放页的 preload、样式、header 与多窗口完全相同，只是 `player:state.embedded` 为 true，header 多显示一个"关闭当前页"按钮。
- 布局：在主窗口 `resize`、`maximize`、`unmaximize`、`enter-full-screen`、`leave-full-screen`、`restore` 以及挂载视图时，按 `getContentBounds()` 重算 bounds。不用自动缩放（参考项目实测 Windows 下最大化、还原时有偏差）。
- macOS 交通灯：播放页铺满时 `setWindowButtonPosition(PLAYER_TRAFFIC_LIGHT)`（`{ x: 12, y: 16 }`），回到主界面时切回 `MAIN_TRAFFIC_LIGHT`（主窗口 56px header 的值，见 7.3）。
- Windows 三键：播放页铺满时用播放页 header 的三键，主进程按调用方映射到主窗口（10 节"作用对象"）；主窗口的三键被盖住，同一时刻只看到一套。
- 主窗口最小尺寸始终为 1000×640（小窗期间除外），回到主界面后 YouTube 布局不受影响。
- 置顶作用于主窗口。

### 9.3 显示与隐藏

```ts
function show() {                               // 打开视频、悬浮窗点"恢复"
  if (state.shown) return
  coverMain(true)                               // 先通知主页面清掉拖拽区域，再挂载视图（9.7 第 1 条）
  if (state.float) leaveFloat()                 // 视图已挂载，只改布局
  else mainWindow.contentView.addChildView(playerView)
  layoutPlayer()
  mainWindow.setWindowButtonPosition?.(PLAYER_TRAFFIC_LIGHT)
  state.shown = true
  pushPlayerState()
  playerView.webContents.focus()
}

function goMain() {                             // 回到主界面
  if (!state.shown) return
  if (state.mini) exitMini()                    // 单窗口下小窗是主窗口本身，先恢复
  if (state.pinned) setPinned(false)
  state.shown = false
  coverMain(false)
  mainWindow.setWindowButtonPosition?.(MAIN_TRAFFIC_LIGHT)
  enterFloat()                                  // 播放页缩为悬浮窗继续播放（9.4）
  pushPlayerState()
  mainWindow.webContents.focus()
}

function closePlayer() {                        // 关闭当前页、悬浮窗的 ✕
  if (state.mini) exitMini()
  if (state.pinned) setPinned(false)
  mainWindow.contentView.removeChildView(playerView)
  playerView.webContents.loadURL('about:blank') // 保留 webContents，下次打开更快
  Object.assign(state, { opened: false, shown: false, float: false })
  coverMain(false)
  mainWindow.setWindowButtonPosition?.(MAIN_TRAFFIC_LIGHT)
  pushPlayerState()
}
```

`coverMain(covered)`：

- 向主页面发送 `main:covered`，主页面给 `<html>` 加 / 去掉 `ytdc-main-covered`，期间所有元素 `-webkit-app-region: no-drag`；
- 覆盖期间关闭主页面后台节流并保持渲染；恢复时不再重新打开节流（恢复节流会丢弃被盖住期间停止出帧的最后一帧）。同时做一次窗口级重绘兜底：在 macOS 上移除 `WebContentsView` 后合成器可能保留旧 surface 导致黑屏，用 1px 的尺寸变化强制重新分配（最大化 / 全屏时用一次同尺寸 resize），并派发页面 resize、调用 `invalidate()`（9.7 第 1、2 条）。

被内置浏览器页盖住（2026-12-05）：

- 单窗口模式下浏览器页盖到主窗口上（打开、B / Ctrl+Tab 切回来、点"打开浏览器"，17.8 / 7.11）时，下面的播放页不论铺满还是悬浮窗都暂停；浏览器页关闭或收起后继续播放。多窗口模式是两个独立窗口，不处理。
- 主进程只维护"是否被盖住"：浏览器页盖上时 `BrowserCallbacks.shownInMain` → `PlayerManager.coveredByBrowser()`，关闭 / 收起时 `restoreMain` → `restoreAfterBrowser()`，通过 `player:state.covered` 推送给播放页。暂停和继续由播放页自己做（`video.pause()` / `play()`），主进程不进入播放页执行脚本。
- 只继续由盖住而暂停的播放：盖住之前用户已经暂停的，露出来后保持暂停。盖住期间开始的播放（页面在盖住时加载完自动播放）也会被暂停，露出来后继续。
- 播放页显示到最上面之前（`show()`，例如浏览器页打开时从启动参数打开视频）先收起浏览器页（`HostCallbacks.beforeShow`），保证两者只有一个在最上面，被盖住的判断不会出错。

### 9.4 回到主界面与悬浮窗

单窗口下没有另一个窗口能让视频继续显示，所以参考项目的做法是：回到主界面时，播放页缩为主界面右下角的悬浮窗继续播放。

```text
┌──────────────────────────────────────────────────────────────┐
│ ● ● ●  ☰ ▶YouTube ← → ⟳ ⚙       [ 搜索 ]           ＋ 🔔 👤 │
├──────────────────────────────────────────────────────────────┤
│                                                              │
│                  主窗口 YouTube 页面                          │
│                                          ┌───────────────┐   │
│                                          │ 标题…   ⤢  ✕  │   │
│                                          │   368 × 207   │   │
│                                          └───────────────┘   │
└──────────────────────────────────────────────────────────────┘
```

- 尺寸 368×207（参考项目 `PLAYER_FLOAT`），默认距内容区右边缘 96px（24px 边距 + 44px 悬浮按钮 + 12px 间距 + 16px 页面经典滚动条）、下边缘 24px。右侧留出的位置给主界面的右下角悬浮按钮，默认不遮挡（7.10）。
- 可移动范围：内容区内、masthead 下方（y ≥ 64）。Windows 下主页面的拖拽区域会盖过视图（9.7 第 1 条），悬浮窗不能移到 header 上。
- 位置按到右、下边缘的距离记录，主窗口改变大小时保持在右下角；只保存在内存。
- 页面布局：`player:state.float` 为 true 时加 `ytdc-float`，样式与小窗相同（播放器铺满视口，8.6，含 Shorts 居中处理），再加圆角 8px。
- 进入悬浮窗也和小窗一样先让页面切到 `ytdc-float` 布局、渲染完再缩小视图（8.6 的 `waitPlayerLayout()`），否则 header 会先露在悬浮窗里再消失；切换期间用 `player:state.shrinking` + `ytdc-cover` 让视频铺满，避免先空出一块（2026-12 修复）。进入过渡期间同样显示加载图，等视图按悬浮窗尺寸渲染两帧后再收起。
- 背景：固定黑底，不跟随主题。页面 `html`、`body` 和播放视图底色在悬浮窗期间都是黑色（恢复铺满的过渡里仍为透明）。
- 顶部悬浮条：渐变背景，左侧标题，右侧"恢复"（⤢，调用 `show()`）和"关闭"（✕，调用 `closePlayer()`）。悬停显示，与 YouTube 控制栏同步。
- 恢复铺满的过渡（9.7 第 4 条）：`show()` 先给页面加 `ytdc-float-exiting`（背景透明、`body` 透明度 0）并等两帧，视图背景设为透明后原地放大；页面收到 `player:state.float = false` 后切换为完整布局，渲染两帧、再等 120ms 后发 `player:float-exit-ready`，主进程收到后移除隐藏类、恢复视图背景并聚焦。等待有超时兜底（隐藏 300ms / 完整布局 500ms），过渡期间回到悬浮窗或关闭播放页会作废这次过渡。
- 恢复铺满通常没有导航，不会触发打开视频时的加载图，所以过渡开始时也先显示加载图（沿悬浮窗位置展开到铺满），页面按完整布局显示出来后隐藏。过渡期间若开始了新的导航，或当前文档还没到 `dom-ready`，加载图交给导航的 `dom-ready` 隐藏；其余情况过渡结束时隐藏。判断用 `documentReady`（跨文档导航开始时清零、`dom-ready` 时置位），不能用 `isLoading()`：`dom-ready` 之后子资源还在加载时它仍为 true，这次的 `dom-ready` 已经过去，加载图要等 15s 超时才收起（2026-12-05 修复，刚打开视频就从悬浮窗恢复铺满时出现）。
- 拖动：悬浮窗是主窗口里的一个视图，`-webkit-app-region: drag` 会拖动整个主窗口，不能用。改为在悬浮条上监听 `pointerdown`，按下并移动超过 3px 后发送 `player:float-drag { phase: 'start' }`，之后每帧最多发送一次 `move`，松开时发送 `end`。主进程用 `screen.getCursorScreenPoint()` 计算新位置后 `setBounds`，不依赖页面坐标。
- 画面区域保持 YouTube 的行为（单击暂停 / 播放）。
- 主窗口最小化、隐藏时悬浮窗随之不可见；主窗口进入小窗不会发生（小窗只能从播放页进入）。

### 9.5 单窗口模式下的小窗

小窗由主窗口整体缩小实现，播放视图保持铺满，与参考项目单窗口模式一致：

- 进入：流程同 8.6，作用对象换成主窗口；`mainWindowState.unmanage()` 后套用 `miniWindowState`，主窗口保存的正常尺寸不会被覆盖；最小尺寸改为 288×162。
- 退出：恢复主窗口的位置、尺寸、最大化状态和最小尺寸（1000×640）。
- 小窗中点"回到主界面"：先退出小窗，再按 9.3 回到主界面（转为悬浮窗）。
- 小窗期间被盖住的主页面会按小尺寸重新布局，退出后恢复，用户看不到。
- 小窗中"回到主界面"时，退出小窗的异步恢复会和 `coverMain(false)` 触发的 `nudgeMainWindowRepaint()` 同时进行：后者的 60ms 定时器若还用 60ms 前记录的小窗内容尺寸 `setContentSize()`，Windows 会按刚恢复的 1000×640 最小尺寸夹住，主窗口变成最小尺寸并被窗口状态记忆记成正常尺寸。`nudgeMainWindowRepaint()` 只在当前内容区仍是它自己加过 1px 的尺寸时才还原；尺寸已被别处改掉就跳过（9.7 第 7 条）。

### 9.6 关闭

| 操作 | 多窗口 | 单窗口 |
| --- | --- | --- |
| 播放页 header 的"关闭当前页" | 不显示 | `closePlayer()`，主窗口保持显示 |
| 悬浮窗的 ✕ | 无悬浮窗 | `closePlayer()` |
| 播放页 header 的 ✕（Windows） | 关闭播放窗口（8.8） | 先 `closePlayer()`，再按"关闭主窗口时"设置隐藏到托盘或退出客户端 |
| macOS 红灯、`Cmd+W` | 关闭当前聚焦的窗口 | 播放页铺满时：`closePlayer()` 后按设置隐藏到托盘或退出客户端；主界面显示时：同左（悬浮窗随之隐藏） |
| 主窗口 ✕ | 按设置隐藏到托盘或退出客户端 | 同左；悬浮窗随主窗口处理 |

新用户，以及 macOS 上从 v1 迁移的旧配置，默认隐藏主窗口到托盘，点 Dock 图标或托盘图标重新显示主界面；也可以在设置里改为退出客户端。macOS 点击托盘图标直接显示主界面，不弹出菜单；右键或 Ctrl+点击才弹出菜单（显示主界面、刷新、数据目录、日志目录、重启客户端、退出客户端；刷新会先显示主窗口再重新加载主界面，两个目录和重启与设置里的同名功能走同一套逻辑）。Windows / Linux 左键显示主界面，右键弹出菜单。三端都是启动后就创建并常驻托盘图标，与"关闭主窗口时"设置无关（设为退出客户端时关闭窗口仍会退出并销毁托盘）。

### 9.7 参考项目踩过的坑

以下问题来自参考项目 `specs/single-win-mode.md`，环境是 Electron 22 + `BrowserView`。本方案先按对策实现，M3 在 Electron 45 + `WebContentsView` 上逐条复测，问题已经不存在的就删掉对应对策：

| # | 问题 | 原因 | 对策 |
| --- | --- | --- | --- |
| 1 | Windows 下播放视图铺满时，主页面 header 所在位置点不了 | Windows 按宿主 webContents 上报的拖拽区域做命中测试，不管上面有没有视图；主页面被完全盖住后停止渲染，去掉拖拽区域的样式也不会上报 | 先发 `main:covered`，再挂载视图；覆盖期间主页面 `setBackgroundThrottling(false)` 保持渲染 |
| 2 | Windows 下覆盖期间改变窗口大小，回到主界面白屏 0.5~1.5s | 隐藏状态下改变尺寸，Chromium 丢弃旧画面 | 覆盖期间一直不恢复后台节流（同第 1 条） |
| 3 | 切到其它应用再切回来，快捷键对播放页无效 | 窗口重新获得焦点时，焦点回到窗口自身的 webContents（被盖住的主页面） | 主窗口 `focus` 后的下一个任务里，播放页铺满时把焦点还给播放视图 |
| 4 | 悬浮窗恢复铺满时，左上角闪一下悬浮窗画面 | 视图放大后、页面按新尺寸出第一帧之前，显示的仍是旧画面 | 页面加 `ytdc-float-exiting` 隐藏内容、背景透明，等两帧后把视图背景设为透明再放大；页面在完整布局下渲染两帧后发 `player:float-exit-ready`，主进程再移除隐藏类并恢复背景（9.4） |
| 5 | macOS 下缩为悬浮窗时偶尔在左上角闪一帧 | 视图的位置和页面画面分别提交，不同步 | 先移除视图，50ms 后按悬浮窗尺寸重新挂载 |
| 6 | 悬浮窗圆角外露出底色 | 视图背景在页面切换样式前被改回不透明 | 页面进入悬浮窗样式后，再设置一次视图透明背景 |
| 7 | Windows 上单窗口小窗中点"回到主界面"后，主窗口变成最小尺寸（1000×640），而且被记成正常尺寸 | 同一轮 `goMain` 里，`exitMini()` 的异步恢复和 `coverMain(false)` 的 `nudgeMainWindowRepaint()` 并发：后者 60ms 后用 60ms 前记录的小窗内容尺寸 `setContentSize(478, 270)`，Windows 按刚恢复的最小尺寸 1000×640 夹住 | `nudgeMainWindowRepaint()` 的定时器只在当前内容区仍是自己加过 1px 的尺寸时才还原；尺寸已经变过（退出小窗恢复了正常尺寸）就跳过——窗口重新合成过了，这次还原不需要 |
| 8 | Windows 上主页面偶尔停在加载到一半的画面：筛选条只剩骨架，左侧导航、通知等 header 元素和部分缩略图 / 元信息没画出来，缩略图和标题已经有了；切换别的程序窗口再回来才补全（2026-12 用户反馈） | Chromium 在 Windows 上通过原生窗口遮挡检测把被别的窗口完全盖住的窗口当成后台（渲染停止、JS 节流），窗口露出来后不保证马上重绘完整 | Windows 上启动时用命令行关闭遮挡检测和遮挡后台化：`CalculateNativeWinOcclusion`（追加到已有的 `disable-features` 里，不覆盖 Electron / Playwright 带进来的项）、`disable-backgrounding-occluded-windows`、`disable-renderer-backgrounding`，被盖住也保持渲染；主窗口重新获得焦点时 `webContents.invalidate()`，主页面 `did-finish-load` 后 800ms 调一次 `nudgeMainWindowRepaint()` 主动整窗重绘（`src/main/index.ts` 顶层、`windows/main-window.ts`） |

## 10. IPC 清单

通道定义在 `src/shared/ipc.ts`。"调用方"是允许发送的页面角色（6.3）；"作用对象"说明主进程把调用落到哪个窗口。

| 通道 | 方向 | 载荷 | 调用方 | 作用对象 / 说明 |
| --- | --- | --- | --- | --- |
| `window:minimize` | 页面 → 主进程 | - | main、player | 调用方所在的原生窗口（单窗口模式的播放视图映射到主窗口） |
| `window:toggle-maximize` | 页面 → 主进程 | - | main、player | 同上 |
| `window:close` | 页面 → 主进程 | - | main、player | 主窗口按"关闭主窗口时"；播放页按 8.8 / 9.6 |
| `window:titlebar-dblclick` | 页面 → 主进程 | - | main、player | 仅 macOS，按系统设置缩放或最小化 |
| `window:switch` | 页面 → 主进程 | - | main、player | B：切到下一个打开着的页面（主界面 → 播放页 → 内置浏览器，7.11） |
| `window:state` | 主进程 → 页面 | `{ maximized, fullscreen, focused }` | - | 变化时推送，页面加载完成后推送一次 |
| `settings:visible` | 页面 → 主进程 | `boolean` | main | 设置 modal 打开 / 关闭；主界面主题切换重新加载后用它决定是否重新打开 modal（7.12） |
| `nav:back` / `nav:forward` / `nav:reload` | 页面 → 主进程 | - | main、player | 调用方所在 webContents；播放页刷新只重载自己，不触发主窗口刷新 |
| `nav:state` | 主进程 → 页面 | `{ canGoBack, canGoForward, loading }` | - | 主窗口、播放页 |
| `video:open` | 页面 → 主进程 | `{ url }` | main | 校验 URL 后 `playerHost.open` |
| `main:open-url` | 页面 → 主进程 | `{ url }` | player | 主窗口加载该地址并显示 |
| `main:non-app-page` | 页面 → 主进程 | - | main | 主页面不是 YouTube 应用页面（没有 `ytd-app`）：主窗口当前地址交给内置浏览器，主窗口退回（17.8） |
| `main:covered` | 主进程 → 页面 | `boolean` | - | 单窗口模式，发给主页面 |
| `player:go-main` | 页面 → 主进程 | - | player | 8.4 / 9.3 |
| `player:toggle-pin` | 页面 → 主进程 | - | player | 播放页所在的原生窗口 |
| `player:enter-mini` / `player:exit-mini` | 页面 → 主进程 | - | player | 8.6 / 9.5 |
| `player:close` | 页面 → 主进程 | - | player | 单窗口"关闭当前页"、悬浮窗 ✕ |
| `player:open-page` | 页面 → 主进程 | - | main | 主界面"打开播放页"按钮：多窗口聚焦播放窗口，单窗口悬浮窗恢复铺满 |
| `player:open-settings` | 页面 → 主进程 | - | player | 播放页 header 的设置按钮：先 `goMain()` 切到主窗口，再推送 `settings:open { tab: 'window' }` |
| `player:float-exit-ready` | 页面 → 主进程 | - | player | 单窗口悬浮窗恢复铺满：页面已在完整布局下渲染，可以显示（9.4 / 9.7） |
| `player:mini-exit-ready` | 页面 → 主进程 | - | player | 退出小窗：页面已按正常布局渲染，可以移除隐藏类（8.6） |
| `player:video-ratio` | 页面 → 主进程 | `number` | player | 小窗锁定比例 |
| `player:float-drag` | 页面 → 主进程 | `{ phase: 'start' \| 'move' \| 'end' }` | player | 只在悬浮窗状态处理 |
| `player:state` | 主进程 → 页面 | `{ embedded, pinned, mini, float, shrinking, startPaused, covered }` | - | 变化时推送；`covered`：单窗口模式被内置浏览器页盖住，播放页暂停（9.3）；`shrinking`：正在切到小窗 / 悬浮窗，页面让视频铺满（8.6） |
| `player:main-state` | 主进程 → 页面 | `{ opened }` | - | 主界面右下角悬浮按钮的状态 |
| `player:hover` | 主进程 → 页面 | `{ inWindow, inBar }` | - | 小窗期间的鼠标位置 |
| `browser:go-main` | 页面 → 主进程 | - | browser | 打开主页面：多窗口切到主窗口，单窗口关闭浏览器页 |
| `browser:back` / `browser:forward` / `browser:reload` | 页面 → 主进程 | - | browser | 内置浏览器 header，作用于内容视图 |
| `browser:close` | 页面 → 主进程 | - | browser | 单窗口模式关闭浏览器页；多窗口模式隐藏窗口 |
| `browser:open-external` | 页面 → 主进程 | - | browser | 用默认浏览器打开内容页当前地址 |
| `browser:open-settings` | 页面 → 主进程 | - | browser | 切到主窗口打开设置；单窗口模式先关闭浏览器页 |
| `browser:open-page` | 页面 → 主进程 | - | main | 主界面"打开浏览器"按钮：多窗口把浏览器窗口显示到前面（7.10） |
| `browser:main-state` | 主进程 → 页面 | `{ opened }` | - | 主界面"打开浏览器"按钮的状态 |
| `browser:state` | 主进程 → 页面 | `{ embedded, canGoBack, canGoForward, loading, title, url }` | - | 内置浏览器 header 状态（17.8） |
| `browser:theme` | 主进程 → 页面 | `'dark' \| 'light'` | - | 内置浏览器 header 主题，使用播放窗口主题设置（8.10） |
| `settings:get` | 页面 → 主进程 | - | main | 返回完整设置 |
| `settings:set` | 页面 → 主进程 | `Partial<Settings>` | main | 按 schema 校验，未知字段丢弃；不能修改 `windowMode` |
| `settings:changed` | 主进程 → 页面 | `Settings` | - | 广播给主页面 |
| `zoom:changed` | 主进程 → 页面 | `number` | - | 窗口缩放变化（百分比）：主界面、播放页更新 `--ytdc-zoom` |
| `zoom:tip` | 主进程 → 页面 | `{ scale, limit? }` | - | 快捷键调整缩放后的轻提示（17.7） |
| `settings:open` | 主进程 → 页面 | `{ tab?: 'general' \| 'account' \| 'window' \| 'network' \| 'shortcuts' \| 'about' }` | - | 打开设置 modal；应用菜单传 `general`，播放页设置按钮传 `window`（界面标签为“外观”） |
| `window-mode:set` | 页面 → 主进程 | `'multi' \| 'single'` | main | 9.1，返回 `{ ok, reason? }` |
| `window-mode:switching` | 主进程 → 页面 | `boolean` | - | 发给主页面 |
| `app:theme` | 页面 → 主进程 | `'dark' \| 'light'` | main、player | 记录当前主题，更新窗口和单窗口播放视图的背景色 |
| `app:check-update` | 页面 → 主进程 | - | main | 设置 modal 的"检查更新" |
| `app:install-update` | 页面 → 主进程 | - | main | 下载完成后重启并安装更新 |
| `app:restart` | 页面 → 主进程 | - | main | 设置底部"重启客户端"、设置弹窗顶部"重启更新"、"关于"里增量更新的"立即重启"：`app.relaunch()` + `app.exit(0)` |
| `app:patch-status` | 页面 → 主进程 | - | main | 增量更新状态 `{ ready, version? }`：主页面加载、设置弹窗挂载时读取 |
| `app:patch-applied` | 页面 → 主进程 | - | main | 增量更新后第一次启动时返回新版本号，只返回一次，其它情况返回空字符串：主页面提示"版本已更新到 vx"（docs/updater-patch.md） |
| `patch:status` | 主进程 → 页面 | `{ ready, version? }` | - | 增量包下载好（或被撤回）时推送给主页面：设置按钮的小红点和弹出提示、设置弹窗顶部的"重启更新"按钮、"关于"里的小红点和提示 |
| `app:open-folder` | 页面 → 主进程 | `{ folder: 'userData' \| 'logs' }` | main | 设置"开发"分组：用系统文件管理器打开目录，返回 `{ ok, error? }`（17.10） |
| `account:get` | 页面 → 主进程 | - | main | 返回 `{ signedIn, browser, task }`（17.9） |
| `account:sign-in` | 页面 → 主进程 | - | main | 默认登录方式：打开独立登录窗口 |
| `account:browser-login` / `account:browser-login-cancel` | 页面 → 主进程 | - | main | 用本机浏览器登录 / 取消，进度走 `account:state` |
| `account:import-cookies` | 页面 → 主进程 | `{ header }` | main | 手动导入 Cookie 请求头，返回本次结果 |
| `account:sign-out` | 页面 → 主进程 | - | main | 删除本机的 YouTube / Google Cookie（保留 PREF）和浏览器登录 profile |
| `account:state` | 主进程 → 页面 | `{ signedIn, browser, task }` | - | 登录状态或进度变化时推送给主页面 |

单窗口模式下，播放视图的 webContents 登记为 `player` 角色，宿主窗口为主窗口。窗口类通道用"登记的宿主窗口"而不是 `BrowserWindow.fromWebContents` 查找作用对象：视图被移除（关闭播放页）后后者会返回 null。

`app:language` 是同步 IPC（`ipcRenderer.sendSync`），不在 `InvokeChannels` 里：preload 在每次页面加载时读取当前语言，所以切换语言后刷新页面就能拿到新文案，不需要重建 webContents。

`app:zoom` 是同步 IPC（`ipcRenderer.sendSync`），不在 `InvokeChannels` 里：preload 在每次页面加载时读取当前缩放比例，首帧就能设置 `--ytdc-zoom`。不能用 `additionalArguments`：它是窗口创建时的固定值，页面完整导航后会读到旧比例。运行中变化走 `zoom:changed` 推送。

`app:main-theme` 也是同步 IPC：preload 在每次页面加载时读取主题，内置浏览器壳页（role 为 `browser`）得到播放窗口主题，其它页面得到主界面主题。不能用 `additionalArguments`：主题切换后页面重新加载，复用的窗口仍然带着创建时的旧值。

## 11. 配置与存储

### 11.1 设置

```ts
// src/shared/settings.ts
export interface Settings {
  version: 2
  windowMode: 'multi' | 'single'
  closeMainWindow: 'quit' | 'tray'           // 退出客户端 / 隐藏到托盘
  mainTheme: 'system' | 'light' | 'dark'     // 主界面主题（整个主窗口），默认跟随系统
  playerTheme: 'follow' | 'light' | 'dark'   // 播放页单独主题，默认跟随主窗口
  zoom: 50 | 67 | 75 | 80 | 90 | 100 | 110 | 125 | 175 | 200  // 窗口缩放（百分比），默认 100
  launchAtLogin: boolean                     // 开机自启
  disableGpu: boolean                        // 禁用 GPU 加速，重启后生效
  devMode: boolean                           // 开发模式，重启后可以打开开发者工具（17.10）
  language: 'zh' | 'zh-TW' | 'en'            // 客户端语言，切换后重新加载页面
  adBlock: boolean                           // 屏蔽广告，默认打开，切换后重新加载页面（17.11）
  proxy: { mode: 'system' | 'direct' | 'custom'; url: string }
}

export const DEFAULT_SETTINGS: Settings = {
  version: 2,
  windowMode: 'single',
  closeMainWindow: 'tray',
  mainTheme: 'system',
  playerTheme: 'follow',
  zoom: 100,
  launchAtLogin: false,
  disableGpu: false,
  devMode: false,
  language: 'zh',
  adBlock: true,
  proxy: { mode: 'system', url: '' },
}
```

- 用 electron-store 的 `schema`（JSON Schema）校验，读到非法值时回退默认值并打日志。
- `version` 用于以后迁移。v1 → v2：macOS 上原来这个设置不可用、配置里的 `quit` 都是默认值，迁移为 `tray`（隐藏到托盘）；Windows 保持 `quit`。新安装不再写入旧默认值，直接使用默认的 `tray`。
- 代理：`system` 对应 `session.setProxy({ mode: 'system' })`，`direct` 对应 `{ mode: 'direct' }`，`custom` 对应 `{ proxyRules: url, proxyBypassRules: '<local>' }`。切换后重新加载主窗口和播放页。
- 开机自启：启动时和设置变化时调用 `configureLoginItem()` → `app.setLoginItemSettings({ openAtLogin })`；开发模式（`!app.isPackaged`）跳过，避免把 Electron 二进制写进登录项。
- 禁用 GPU 加速：主进程在 `app.whenReady()` 之前读取 `disableGpu`，为 true 时调用 `app.disableHardwareAcceleration()`；修改后需要重启客户端。`app:info` 返回本次启动实际应用的 `disableGpuApplied`，设置弹窗用它判断底部是否显示重启按钮。
- 窗口缩放：`zoom` 只能取固定档位，`settings:set` 校验后立即应用并持久化（17.7）。

### 11.2 窗口状态

| 键 | 内容 |
| --- | --- |
| `windowState.main` | 主窗口位置、尺寸、是否最大化 |
| `windowState.player` | 播放窗口正常尺寸（多窗口模式） |
| `windowState.mini` | 小窗位置、尺寸（两种模式共用） |
| `windowState.playerWasMini` | 关闭播放窗口时是否为小窗（多窗口模式） |

- 恢复时校验位置是否落在当前某块屏幕的工作区内（拔掉外接显示器后），不在就居中到主屏。
- 移动、缩放时防抖 500ms 写入。

### 11.3 主题

| 键 | 内容 |
| --- | --- |
| `theme` | `'dark' \| 'light'`，最近一次页面 `app:theme` 上报的主题 |

- 启动时 `initTheme()` 在创建窗口之前读取；主窗口、播放窗口、单窗口播放视图的初始底色用 `themeBackground()`（浅色 `#ffffff`、深色 `#0f0f0f`）。没有记录时按系统主题。
- 有记录时，启动阶段还会调用 `applyThemeCookie()`，把主分区 YouTube `PREF` cookie 的 `f6` 设置为对应值（深色 `400`、浅色 `80000`），保留其它字段、域名和过期时间（hostOnly 和 domain 两份都会更新）。这样即使上次切换时 cookie 没有落盘（例如切完立刻退出），打开客户端后也不会又变回旧主题。播放页分区在打开前由 `syncPlayerSession()` 按播放页主题设置 PREF（8.10）。
- 主界面主题由 preload 在每次页面加载时通过同步通道 `app:main-theme` 读取（不能用 `additionalArguments`：它是窗口创建时的固定值，主题切换后重新加载还是旧值）；本地页面（启动页、网络错误提示页）在首帧之前给 `<html>` 设置 `dark`，`resources/offline.html` 的颜色变量按 `html[dark]` 切换，不再使用 `prefers-color-scheme`。主页面也按主界面主题的 PREF 加载，客户端 UI 和 YouTube 页面都用 `html[dark]`，不会出现深浅混杂。
- 启动时 `initTheme()` 按 `mainTheme` + 系统主题设置当前主题并写入 `theme`；之后只有主窗口页面（role `main`）上报的 `app:theme` 会更新它，播放页上报的主题只影响播放页自己的底色（8.10）。

## 12. 关键时序

### 12.1 主窗口点击视频（多窗口）

```mermaid
sequenceDiagram
    autonumber
    participant MW as 主窗口主世界
    participant MI as main-preload
    participant M as 主进程
    participant P as 播放窗口
    MW->>MW: 捕获 yt-navigate，endpoint 为 watchEndpoint
    MW->>MW: stopImmediatePropagation，主窗口不跳转
    MW->>MI: postMessage { url }
    MI->>M: video:open { url }
    M->>M: 校验调用方与 URL
    alt 播放窗口不存在
        M->>P: 创建窗口，loadURL(url)
    else 已存在（可能隐藏）
        M->>P: loadURL(url)，show()
    end
    P->>P: preload 顶层 insertCSS，隐藏 masthead，挂载 header
    M->>P: player:state
```

### 12.2 单窗口模式：回到主界面

```mermaid
sequenceDiagram
    autonumber
    participant PV as 播放视图
    participant M as 主进程
    participant MP as 主页面
    PV->>M: player:go-main
    M->>M: 小窗中先退出小窗；置顶时取消置顶
    M->>MP: main:covered(false)
    MP->>MP: 恢复拖拽区域
    M->>M: 交通灯切回 { x: 16, y: 20 }
    M->>PV: player:state { float: true, shrinking: true }
    PV->>PV: 切换悬浮窗样式，视频铺满（ytdc-cover），派发 resize
    M->>M: 等页面渲染两帧
    M->>M: playerView.setBounds(右下角 368×207)
    M->>PV: player:state { shrinking: false }
    M->>MP: 聚焦主页面
```

### 12.3 切换窗口模式

```mermaid
sequenceDiagram
    autonumber
    participant S as 设置 modal
    participant M as 主进程
    participant Old as 旧播放页
    participant New as 新播放页
    S->>S: 播放页已打开时确认
    S->>M: window-mode:set('single')
    M-->>S: window-mode:switching(true)
    M->>Old: executeJavaScript 读取 url、t、paused
    M->>Old: 退出小窗 / 悬浮窗，销毁
    M->>M: 写入 windowMode，广播 settings:changed
    M->>New: 按新模式打开 url + t
    M-->>S: window-mode:switching(false)
    M-->>S: { ok: true }
```

## 13. 工程与发布

### 13.1 开发环境

```bash
pnpm install
pnpm dev             # electron-vite dev（不监听文件；需要修改后自动重启用 pnpm dev:watch）
pnpm typecheck       # tsc（主进程）+ vue-tsc（render / preload jsb）
pnpm build           # build:vite + build:pkg
pnpm build:vite      # electron-vite 构建到 app/
pnpm build:pkg       # electron-builder 打包当前系统的安装包到 dist/（macOS → dmg + zip，Windows → NSIS），完成后生成 dist/update-<平台>-v<版本>.zip
pnpm build:pkg:mac   # 指定打 macOS 包；build:pkg:win、build:pkg:linux 分别指定打 Windows、Linux 包
pnpm test            # Playwright：目前只有 URL 分类、设置校验的单元测试（tests/unit）
```

包管理器为 pnpm（`package.json` 的 `packageManager` 字段固定版本）。`.npmrc` 设置了 `node-linker=hoisted`，node_modules 为扁平布局，electron-builder 打包时才能完整收集运行时依赖。Electron 二进制在第一次运行 `electron` 时下载，不依赖 install 脚本。

国内开发环境访问 YouTube 需要代理（本机为 `http://127.0.0.1:7890`）：

- Electron 默认使用系统代理。系统代理已指向 7890 时不需要额外配置（第 3 节第 13 条）。
- 系统代理没有开启时，用环境变量 `YTDC_PROXY=http://127.0.0.1:7890 pnpm dev`。主进程只在开发模式读取这个变量，启动时按"自定义代理"设置到主分区和播放页分区，不写入用户设置。
- 安装 Electron 时下载二进制也要走代理：`ELECTRON_GET_USE_PROXY=1 GLOBAL_AGENT_HTTPS_PROXY=http://127.0.0.1:7890 pnpm dev`（Electron 45 在第一次运行时下载二进制，所以变量加在第一次运行的命令上）；或者改用镜像 `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/`。只设 `https_proxy` 时依赖包能装上，但 Electron 二进制下载不会生效。
- e2e 的线上冒烟用例（14.1）同样需要代理，CI 机器要配置 `YTDC_PROXY`。
- 其它开发专用环境变量（只在未打包时生效，`src/main/env.ts`、`src/main/index.ts`）：

  | 变量 | 作用 |
  | --- | --- |
  | `YTDC_USER_DATA=<dir>` | 独立的数据目录。单实例锁按数据目录区分，可以和正在使用的实例同时运行 |
  | `YTDC_DEBUG_PORT=<port>` | 打开 Chromium 远程调试端口（127.0.0.1），自动化验证用 |
  | `YTDC_INACTIVE=1` | 窗口只 `showInactive`、不抢前台、全部静音、被遮挡时不停止渲染。别人正在用这台电脑时跑验证用 |
  | `YTDC_UI_PLATFORM=win32` | 在 mac 上预览 Windows 的注入 UI（三键、header 让位），窗口行为仍按真实平台 |

- 实测：Playwright 1.65 的 `chromium.connectOverCDP` 连 Electron 45 的调试端口会卡在连接阶段（超时），自动化验证改为直接用 CDP WebSocket（`Runtime.evaluate`、`Input.dispatchMouseEvent`）。14.1 用 `_electron.launch()` 的方案没有受影响，但还没有落地。

### 13.2 构建

electron-vite 三个构建目标：

| 目标 | 入口 | 产物 | 说明 |
| --- | --- | --- | --- |
| main | `src/main/index.ts` | `app/main/index.js`（ESM） | electron-store 12 只提供 ESM。`package.json` 的 `main` 是 `app/index.js`（由 `src/index.ts` 只去掉类型生成，不打包），由它决定加载这个文件还是增量包（13.4） |
| preload | `src/preload/main.ts`、`src/preload/player.ts` | `app/preload/main.cjs`、`player.cjs` | 只创建 IPC jsb；CommonJS 单文件，render 页面代码和 Vue 一起打进对应入口；sandbox 下 preload 不能 `require` 本地文件 |
| 样式 | `src/render/shared/css/*.css` | 以字符串打进 preload | `import css from './main.css?inline'`，再交给 `insertCSS` 或 `adoptedStyleSheets` |

构建配置（`electron.vite.config.ts`）的实现细节：

- Vite 8 底层是 rolldown，electron-vite 6 读 `build.rolldownOptions`。
- 主进程：`package.json` 为 `"type": "module"`，electron-vite 默认输出 ESM；用 `import.meta.dirname` 代替 `__dirname`。`dependencies` 默认外置，运行时从 `node_modules` 加载。
- preload：`output.format: 'cjs'`、`entryFileNames: '[name].cjs'`，`isolatedEntries: true`（两个入口各自打成独立文件、不拆共享 chunk），`externalizeDeps: false`（vue 打进去）。
- vue：显式 alias 到 `vue/dist/vue.runtime.esm-bundler.js`，并定义 `process.env.NODE_ENV`、`__VUE_OPTIONS_API__` 等编译开关。
- electron-vite 用 SSR 模式构建 preload（`build.ssr = true`），`@vitejs/plugin-vue` 因此会把 SFC 模板编译成 `ssrRender`，挂载时没有 `render` 函数。配置里用 `vueForPreload()` 包一层，把 plugin-vue 的 `load` / `transform` 强制按客户端编译。plugin-vue 升级后如果 hook 结构变了，构建会直接报错提示。
- 没有 renderer：所有页面都是远程 YouTube 页面，构建时 electron-vite 会提示 `renderer config is missing`，可以忽略。
- 网络错误提示页 `resources/offline.html` 是静态文件，打包时随 `resources/**` 一起放进 asar（17.4）；播放页加载页 `resources/loading.html` 和 `resources/youtube.png` 同样随 `resources/**` 打包。

### 13.3 打包与签名

- macOS：dmg + zip，`arm64` 和 `x64` 分别打包；启用 hardened runtime，签名后公证（notarize）。zip 供自动更新使用。
- Windows：NSIS 安装包（x64），代码签名。未签名的安装包会被 SmartScreen 拦截提示。
- Linux：AppImage + deb（x64、arm64），`pnpm build:pkg:linux`。deb 的 maintainer 暂填产品名，发布前换成"名字 <邮箱>"；homepage 由 git remote（GitHub）推出。
- `appId`、产品名、图标在立项时确定，注意 16.1 中的品牌风险。
- **已定（2026-12-04，2026-12-15 更名为 `YouTube Desktop`）**：`appId` 暂用 `dev.youtubedesktop.app`，图标为自绘占位图标（靛蓝渐变圆角方块 + 白色圆形 + 播放三角，`scripts/make-icons.mjs` 生成 `build/icon.png` 1024px、`build/tray.png` 32px）。客户端在 README、安装包说明和设置里说明与 YouTube、Google 没有关联；正式图标、`appId` 发布前替换。`package.json` 的 `name` 为 `youtube-desktop`（只是 npm 包名，不对用户展示）；`userData` 目录随 `productName` 为 `~/Library/Application Support/YouTube Desktop`。
- 签名、公证不写进仓库：`electron-builder.js` 里 `notarize: false`，证书和 Apple ID 在 CI 用环境变量提供。**目前（2026-12-08）macOS 不签名**：`mac.identity: null`，否则 electron-builder 会自动用本机钥匙串里的证书签名，签名失败会中断打包；以后签名时删掉这一项，证书由 `CSC_LINK` / `CSC_NAME` 提供；`publish: null`，更新源确定前 electron-updater 不检查更新（设置"关于"里显示"未配置更新源"）。

### 13.4 更新

- electron-updater，全量更新；启动 10s 后检查一次，之后每 6 小时检查一次。流程、发布步骤见 [updater-app.md](updater-app.md)。
- 下载完成后在设置 modal 顶部和"关于"中提示重启；不强制更新。
- 增量更新（只替换 app.asar，Electron 不变）：按 `https://cntower.org.cn/youtube/update.json` 灰度下载增量包（`update-<平台>-v<版本>.zip`），下次启动生效，流程和字段见 [updater-patch.md](updater-patch.md)。

### 13.5 单实例与启动参数

- `app.requestSingleInstanceLock()`；第二个实例启动时把参数交给第一个实例，显示并聚焦主窗口。
- 参数中有 YouTube 地址时按 URL 分类处理：视频交给播放页，其它在主窗口打开。

### 13.6 日志

用 electron-log 写入 `userData/logs`。必须记录：兜底拦截命中（7.8）、IPC 调用被拒绝（6.3）、选择器找不到节点（7.2）、窗口模式切换结果（9.1）。不记录 Cookie、账号信息和完整的请求头。

## 14. 测试与验收

### 14.1 自动化

两类用例：

- **固定页面用例**（每次提交都跑）：测试模式下用 `session.protocol.handle('https', …)` 拦截 `https://www.youtube.com/*`，返回 `tests/fixtures/` 中仿 YouTube DOM 结构的页面（masthead、侧栏抽屉、播放页的 `#movie_player`、派发 `yt-navigate` 的卡片）。地址仍是 youtube.com，调用方校验照常生效，结果稳定，不依赖网络。覆盖：按钮注入与重挂载、header 让位、视频拦截三层、播放页 header、小窗样式切换、窗口模式切换。
- **线上冒烟用例**（每天跑一次）：加载真实的 youtube.com，检查 `selectors.ts` 中每个选择器都能找到节点、点击推荐视频能被拦截、播放页隐藏 masthead 后播放器位置正确。失败说明 YouTube 改版，需要更新适配。

Playwright 通过 `_electron.launch()` 启动应用，`electronApp.windows()` 拿到主窗口和播放窗口；单窗口模式的播放视图通过测试模式下暴露的 `webContents.id` 连接。

### 14.2 功能矩阵

| 功能 | mac 多窗口 | mac 单窗口 | Win 多窗口 | Win 单窗口 |
| --- | --- | --- | --- | --- |
| 主窗口 header 让位、五个按钮 | ✓ | ✓ | ✓ | ✓ |
| 交通灯 / 三键 | 交通灯 | 交通灯（切换位置） | 三键 | 三键（两套交替） |
| 视频在播放页打开 | 播放窗口 | 视图铺满 | 播放窗口 | 视图铺满 |
| 播放页 header | ✓ | ✓（含关闭当前页） | ✓ | ✓（含关闭当前页） |
| 回到主界面 | 聚焦主窗口 | 悬浮窗 | 聚焦主窗口 | 悬浮窗 |
| 固定 | 播放窗口 | 主窗口 | 播放窗口 | 主窗口 |
| 小窗 | 播放窗口缩小 | 主窗口缩小 | 播放窗口缩小 | 主窗口缩小 |
| 设置 modal | ✓ | ✓ | ✓ | ✓ |
| 窗口模式切换 | ✓ | ✓ | ✓ | ✓ |

### 14.3 必测用例

**主窗口**

1. macOS：交通灯与菜单按钮垂直居中、不重叠；窗口缩窄到侧栏变为浮层抽屉后，打开抽屉，抽屉 header 同样让位且可以点击。
2. Windows：三键与通知、头像不重叠；最大化后图标变为还原；系统缩放 100%、150%、200% 下位置正确。
3. 后退、前进、刷新：站内跳转后状态正确；刷新时图标旋转；快捷键可用。
4. 切换 YouTube 主题（设置里的外观），客户端按钮、三键、设置 modal 跟随变化。
4a. 点击主题按钮：主窗口页面和客户端 UI 一起切换浅色 / 深色，设置里的“主界面主题”变成对应的固定值，按钮图标和页面颜色一致；重启后保持。设置里选择“跟随系统”后，系统切换外观时主窗口跟着切换。
5. 从首页卡片、搜索结果、播放列表"全部播放"、通知、Ctrl / Cmd + 点击打开视频，主窗口都不跳转、不出声，视频在播放页打开。
6. 首页悬停卡片不播放预览；频道首页预告片不自动播放。
7. 在 masthead 空白处可以拖动窗口；在搜索框、按钮、头像菜单、浮层抽屉上不会误拖。
8. 设置 modal：打开后按 `/`、`k` 不触发 YouTube 快捷键；Esc、遮罩、✕ 都能关闭；Windows 下点遮罩顶部不会拖动窗口。
9. 右下角悬浮按钮："刷新"始终显示在"回到顶部"上方，页面加载中图标旋转，点击重新加载页面；页面下滑超过 100px 出现"回到顶部"，点击回到顶部后隐藏；打开视频后出现播放中的动态图标按钮，点击能回到播放页，关闭播放页后按钮消失；"刷新""打开播放页"位置固定、回到顶部隐藏时不下移；单窗口悬浮窗默认在按钮左侧、不遮挡按钮；浅色 / 深色主题颜色正确。
10. 窗口切换快捷键：主界面按 B 或 Ctrl+Tab 切到播放页（单窗口为恢复悬浮窗）；播放页按 B 或 Ctrl+Tab 回到主界面；在主界面搜索框、设置 modal 输入框里输入 B 不触发切换；设置 modal 中焦点在按钮、单选项等非输入位置时按 B 能切换窗口；输入框里按 Ctrl+Tab 仍切换。
11. 窗口缩放：外观设置里选择各档位后，主窗口和播放页的文字、界面立即变化并持久化；Ctrl（macOS 为 ⌘）+ `=` / `-` / `0` 放大、缩小、恢复 100%，窗口下方居中显示提示；到达 200% / 50% 只提示不再变化；macOS 交通灯在放大、缩小时仍在 header 内、不压住页面按钮；Windows 三键跟随页面缩放。
12. 内置浏览器：主界面 / 播放页点击站外链接或 `window.open` 打开内置浏览器；登录窗口里的帮助 / 隐私政策链接、设置里的站外链接也走内置浏览器；多窗口模式为独立窗口，单窗口模式嵌在主窗口内（左侧显示关闭按钮）；内容页的所有链接（含 `target=_blank`）都在同一视图打开；打开时显示加载图，页面开始渲染后消失；header 的打开主页面、后退 / 前进 / 刷新、默认浏览器打开、设置和 Windows 三键可用；缩放跟随设置；与主窗口共享 YouTube 登录态。

**播放页**

1. 打开时看不到 YouTube masthead 闪现；默认布局、影院模式下播放器顶部紧贴客户端 header。
2. 播放器全屏、退出全屏后 header 和布局正确。
3. 标题随页内切换视频更新，带未读数前缀时正确去掉。
4. 点击频道名、话题标签：主窗口打开对应页面并显示，播放页继续播放。
5. 固定后其它窗口不能盖住播放窗口；再次点击取消。
6. 小窗：尺寸按视频比例；拖动边缘时保持比例；悬浮条随鼠标显示、隐藏；macOS 交通灯随之显示；退出后恢复原位置、尺寸、最大化和固定状态。
7. 小窗中关闭再打开视频，仍为小窗。
8. 关闭播放窗口后不再出声，重新打开视频正常。
9. 按 `i` 不会出现 YouTube 页内小窗。
10. header 右侧"客户端设置"按钮：切到主窗口（单窗口为悬浮窗），设置 modal 打开在"外观"分组。
11. 视频页下滑超过 100px 后右下角出现"回到顶部"，点击平滑回顶；小窗、悬浮窗、播放器全屏时不显示。

**单窗口模式**

1. 打开视频时播放页铺满主窗口；Windows 下 header 上的每个按钮都能点（9.7 第 1 条）。浅色主题下，播放页加载出来之前窗口是白色，不出现黑屏。
2. 回到主界面后悬浮窗在右下角继续播放；可以拖动，不能拖到 header 上；改变主窗口大小时保持在右下角。
3. 悬浮窗"恢复"、新打开视频时恢复铺满，没有闪烁（9.7 第 4、5 条）。
4. "关闭当前页"、悬浮窗 ✕ 后回到主界面，主窗口保持显示。
5. 小窗进入、退出后主窗口恢复原位置和尺寸。
6. 切到其它应用再切回，快捷键直接对播放页生效（9.7 第 3 条）。
7. 播放中切换窗口模式：两个方向都从原进度继续；原来暂停的保持暂停。

## 15. 里程碑

| 阶段 | 内容 | 完成标准 |
| --- | --- | --- |
| M0 技术验证 | 16.2 的验证清单；最小原型：主窗口加载 YouTube + 注入一个按钮 + 拦截视频 | 清单逐条有结论；Google 登录有可行方案，否则先暂停项目 |
| M1 主窗口与多窗口播放 | 工程骨架、session、IPC 层；主窗口 header 适配（两个平台）、五个按钮、三键、视频拦截、禁止播放；播放窗口隐藏 masthead、播放页 header、回到主界面、关闭与复用 | 14.3 主窗口全部用例、播放页 1~4、8 通过 |
| M2 播放窗口能力与设置 | 固定、小窗（悬浮条、鼠标轮询、比例锁定）；设置 modal；代理设置 | 播放页用例全部通过 |
| M3 单窗口模式 | `WebContentsView` 承载、显示与隐藏、悬浮窗、单窗口小窗、窗口模式切换；复测 9.7 | 单窗口用例全部通过 |
| M4 发布 | 打包、签名、公证、自动更新、日志、线上冒烟用例 | 两个平台安装包可用，更新链路走通 |

## 16. 风险与待验证

### 16.1 风险

| 风险 | 影响 | 应对 |
| --- | --- | --- |
| Google 拒绝在内嵌浏览器中登录（"此浏览器或应用可能不安全"） | 无法登录，订阅、历史、会员都不可用 | **已实测：被拒绝**（17.3）。独立登录窗口 + Chrome UA + 去掉 Electron 标识仍然被拒。已做降级：检测到拒绝页后关闭登录窗口、说明原因，客户端未登录继续可用，需要账号功能时在系统浏览器打开。不再尝试绕过 Google 的检测 |
| YouTube 拒绝视频流（播放约 45s 后"出了点问题"，`ump.spsrejectfailure`） | 视频播放中断 | **已实测并处理**（17.2）：由伪装 Chrome UA 引起，改为保留 Electron 默认 UA 后正常。不伪造 PoToken、不改写播放器和 BotGuard 脚本、不伪装浏览器指纹 |
| YouTube 改版导致选择器、CSS 变量、`yt-navigate` 事件失效 | 按钮丢失、布局错位、视频在主窗口播放 | 选择器集中管理；找不到节点时跳过而不是报错；视频拦截有三层兜底；线上冒烟用例每天检查 |
| YouTube 的 CSP 收紧 Trusted Types（加入 `trusted-types` 指令限制策略名） | Vue 无法创建策略，设置 modal 失效 | header 和按钮不依赖策略；设置 modal 改为方案 B（4.3） |
| 付费电影、部分会员内容需要 Widevine | Electron 官方版本不含 Widevine，这类内容无法播放 | 一期不支持并在文档中说明；如需支持，评估 castlabs 的 Electron 发行版 |
| 内存占用 | 主窗口和播放页是两个完整的 YouTube 页面 | 关闭播放页时加载 `about:blank`；M0 测量常驻内存 |
| Windows 下 `WebContentsView` 的拖拽区域问题 | 单窗口模式下 header 点不了或拖不动 | 9.7 的对策；M3 复测 |
| 品牌与服务条款 | 应用名含 YouTube，图标若沿用 YouTube 的 logo 可能违反品牌规范；修改页面行为需符合服务条款 | README、安装包说明和设置里说明与 YouTube、Google 没有关联；发布前确认名称、图标和分发方式。屏蔽广告（17.11）同样涉及服务条款：YouTube 明确表示检测到拦截器可能限制播放，设置里可以关闭，说明文字写明后果 |
| 网络 | 部分地区直连不可用 | 代理默认跟随系统，设置中可以自定义；客户端不内置代理服务 |

### 16.2 M0 验证清单

1. Google 账号登录（含两步验证、通行密钥）在 Electron 45 + Chrome UA 下是否可用。
2. macOS 双击拖拽区域时 Electron 45 是否按系统设置缩放（7.6）。
3. 交通灯 `{ x: 16, y: 20 }` 与 YouTube 菜单按钮是否垂直居中（截图量像素）。
4. 浮层抽屉：`--app-drawer-width` 是否生效，抽屉 header 让位后的观感。
5. Shorts 页：masthead 高度变量所在元素、播放器选择器、小窗布局。
6. 直播页（含聊天室）隐藏 masthead 后的布局。
7. Windows：masthead 拖拽、双击最大化、三键位置；系统缩放 150%、200%。
8. Windows + `WebContentsView`：9.7 第 1~3 条是否仍然存在。
9. 小窗：用 `ytp-autohide` 同步悬浮条是否自然；Windows 下鼠标轮询的延迟是否可接受。
10. 登录后首页的悬停预览、频道预告片是否全部被阻止。
11. 主题设置："播放窗口主题"选深色、主窗口浅色（及反向）时，播放页推荐栏、页面背景、文字等样式一致，不会出现深浅混杂；主窗口主题不受影响；切换后播放页按原进度继续；播放页仍保持登录态。
12. 图形：开启“禁用GPU加速”后重启客户端，GPU 进程不再用于页面渲染（可通过 `app.isHardwareAccelerationEnabled()` 确认为 false）；主窗口和播放页仍能正常显示。
13. 客户端语言：选择英语后主窗口和播放页自动重新加载（不重启客户端），设置弹窗自动重新打开，设置弹窗、masthead 按钮、播放页 header、托盘和菜单文案为英文，YouTube 主页面和播放页界面也是英文；切回中文恢复。
14. 主界面主题：三种卡片可切换；切换后主页面、客户端 header、设置 modal、窗口底色和本地页面一起变化，页面重新加载，设置 modal 自动重新打开；系统切换浅色 / 深色时“跟随系统”实时更新；播放页主题选“跟随主窗口”时跟着切换。
15. 重启按钮：默认不显示；修改禁用 GPU 加速后底部出现“重启客户端”且提示变为 GPU 重启说明，改回原值后隐藏。点击后应用退出并自动重新启动，新设置生效。
16. You 页面：滚动时频道头像 / 频道名 / 按钮不透过 header；浅色和深色下 masthead 背景与页面底色一致。
17. Shorts：从首页 / 搜索点击 Shorts 留在主窗口播放；右上角显示“在播放页中打开”，点击后用播放页打开当前 Short，主窗口 Short 暂停；离开 Shorts 后按钮隐藏、主窗口恢复静音。
18. 设置 → 快捷键：侧栏网络下面有“快捷键”，主界面和播放页分组显示快捷键；macOS 显示 ⌘ 组合，Windows 显示 Alt / Ctrl 组合。
19. 播放页 header：打开主界面旁边显示后退 / 前进 / 刷新；单窗口模式在关闭当前页右边；后退 / 前进按历史启用，刷新重新加载当前视频。
20. 播放页加载：打开、刷新或切换窗口模式后，播放窗口出现独立的 loading WebContentsView（不在播放页 DOM 中），显示 youtube.png；播放页开始渲染后移除。
11. 前贴片广告播放期间，小窗、标题、宽高比的表现。
12. 主窗口 + 播放窗口同时打开时的常驻内存。

## 17. 实现补充（2026-12-04）

M0 原型和 M1~M3 的主要功能已经实现，本节记录实现时补充的决定、实测结论和修正。环境：macOS 27.0.1（Apple Silicon），Electron 45.6.1（Chromium 156.0.8078.129），代理 `http://127.0.0.1:7890`。

### 17.1 文档没定的细节：决定与理由

| 项 | 决定 | 理由 |
| --- | --- | --- |
| 应用名、图标 | `YouTube Desktop`，自绘占位图标（13.3） | README 等说明与 YouTube、Google 没有关联（16.1） |
| 主窗口 header 按钮顺序 | logo 右侧依次为后退、前进、刷新、设置 | 已定 |
| Google 登录页 | 在独立的普通窗口打开（系统标题栏、不加载 preload，与主窗口共用主分区 `persist:youtube`）。回到 youtube.com（非 `/signin` 中转页）后关闭，主窗口重新加载；未登录时访问订阅等页面被服务器重定向到登录页，也在 `will-redirect` 里转到登录窗口 | 主窗口和播放页都是无边框窗口，登录页没有 YouTube header，在里面打开就没有返回入口，也没有拖拽区域 |
| 应用菜单（macOS） | 应用（关于、设置… `Cmd+,`、隐藏、退出）、编辑（撤销、剪切、拷贝、粘贴、全选）、导航（`Cmd+[`、`Cmd+]`、`Cmd+R`）、显示（缩放、全屏，开发模式下有开发者工具）、窗口（最小化、缩放、关闭、主界面 `Cmd+0`） | macOS 惯例；没有编辑菜单时输入框里的 `Cmd+C` / `Cmd+V` 不可用 |
| 应用菜单（Windows） | 不显示菜单栏，快捷键在 `before-input-event` 里处理 | 无边框窗口，与 7.5 一致 |
| 主窗口被页面 `window.close()` 销毁 | 点 Dock 图标（`activate`）时重新创建 | macOS 惯例，避免应用变成没有窗口的状态 |
| 设置的持久化校验 | 不用 electron-store 的 `schema`，读出后由 `normalizeSettings` 逐字段校验，非法值回退默认并打日志；JSON 本身损坏时 `clearInvalidConfig` 重建 | `schema` 校验失败时 electron-store 的构造函数直接抛错，应用起不来 |
| 小窗最小尺寸 | 横屏 288×162，竖屏 162×288 | 8.6 只给了横屏，竖屏视频（Shorts）按同样的长短边处理 |
| 小窗中换了比例不同的视频 | 保持长边不变，右下角不动，重算尺寸（8.6 原为保持宽度） | 横屏 480 宽切到竖屏，保持宽度会变成 480×853 |
| 小窗位置 | 上次的位置，按新尺寸限制在所在屏幕的工作区内 | 横竖切换后尺寸变了，原位置可能超出屏幕 |
| 单窗口模式的小窗入口 | 只能从铺满的播放页进入，悬浮窗状态下不能进入 | 与 9.4 最后一条一致 |
| 播放页 header 标题宽度 | 左右留白 = 两侧按钮组中较宽的一侧 + 80px，用 `ResizeObserver` 动态计算 | 8.3 要求标题居中、左右各留 80px，按钮组宽度随平台和单窗口模式变化 |
| Windows 三键图标 | 统一用描边 SVG（线宽 2px；主窗口 24px、播放页 / 内置浏览器 20px，缩放比 1 和 5/6，1x 下不发虚），与左边的 Material 图标同一视觉粗细 | 不再依赖系统图标字体（Segoe Fluent Icons），跨平台一致 |
| 窗口模式切换确认 | 设置 modal 里用 popover 浮在所选卡片上方，显示"切换后将重新打开当前视频"及取消 / 切换按钮，不弹原生对话框。popover 在顶层渲染，不被面板滚动裁剪，用 CSS anchor positioning 跟着卡片，卡片滚出可见区域时隐藏；底边有指向卡片的小箭头。上方放不下时放到下方、箭头朝上：由 `App.vue` 按卡片位置和弹框高度计算后写到 `data-side`（构建用的 lightningcss 不支持 `@container anchored()`，CSS 判断不了浏览器有没有自动翻转）。popover 打开期间改 `position-area`，Chromium 不会重新定位，换边时要关掉再打开一次；Esc、点击其它位置、再点当前模式的卡片、切换分组、关闭设置都会取消 | 焦点和键盘拦截都留在 modal 内；Esc 先关 popover，不关闭设置 |
| 自定义代理 | 选"自定义"后填写地址、点"应用"才保存；格式不合法时不保存并提示 | 7.7 要求"格式不合法时不保存并提示"，边输边存会在输入过程中反复切代理 |
| 设置 modal 的"关于" | 版本、Electron、Chromium 版本；检查更新；开源许可；免责声明（许可范围、YouTube 版权、使用风险、联系方式）；"与 YouTube、Google 没有关联"的说明 | 13.4、16.1 |
| macOS 双击标题栏 | 页面报告双击后，主进程等 250ms：窗口已经开始缩放或最小化，就认为系统已经处理；否则按 `AppleActionOnDoubleClick` 处理 | Electron 45 内置的 Chromium（`native_widget_mac_nswindow.mm`）也会读取这个设置，两边都处理会缩放两次（等于没变）。是否原生处理需要真实指针确认（17.5 第 2 项） |
| 播放页的后台节流 | 播放页 `backgroundThrottling: false`，主页面保持默认（单窗口覆盖时按 9.3 关闭） | 多窗口"回到主界面"后播放窗口在后面继续播放，小窗、悬浮窗切换不会白屏 |
| 其它安全细节 | 所有 webContents 禁止附加 `<webview>`；`setPermissionCheckHandler` 与请求处理用同一白名单；`preload-error`、`render-process-gone` 写日志 | 6.1 的补充 |
| 播放器报错 | 播放页每 3s 检查一次 `.ytp-error`，出现时写一条日志（只记录播放进度和错误文案第一行） | 17.2 的问题排查时需要；13.6 的补充 |

IPC 在第 10 节的基础上增加了这些通道（`src/shared/ipc.ts`）：`player:toggle-mini`（S 键）、`player:restore`（悬浮窗"恢复"）、`player:bar-visible`（小窗悬浮条显示状态，macOS 交通灯随之显示）、`app:log`（页面写日志）、`app:info`、`app:open-external`、`app:install-update`（页面 → 主进程），以及 `settings:open`（应用菜单"设置…"）、`update:status`（主进程 → 页面）。

### 17.2 播放约 45s 后中断：伪装 Chrome UA 引起

现象：按 6.2 设置 Chrome UA 后，视频播放约 45~50s 时 YouTube 播放器显示"出了点问题。请刷新或稍后重试"，`getDebugText()` 中 `debug_error.errorCode` 为 `ump.spsrejectfailure`（`HTML5_SPS_UMP_STATUS_REJECTED`，服务端拒绝继续下发视频流）。刷新后又能播放约 1 分钟。

对照实验（同一视频 `aqz-KE-bpKQ`、同一代理，每组 90~120s）：

| 环境 | UA | 结果 |
| --- | --- | --- |
| 不带 preload 的最小 Electron 45 | Chrome UA，精简版本（`Chrome/156.0.0.0`，6.2 的写法） | 45~50s 中断 |
| 不带 preload 的最小 Electron 45 | Chrome UA，完整版本（`Chrome/156.0.8078.129`，去掉 `Electron/`） | 45~50s 中断 |
| 不带 preload 的最小 Electron 45 | Electron 默认 UA（带 `Electron/45.6.1`） | 120s 正常 |
| Chrome 158（新 profile，非 headless） | Chrome 自身 | 90s 正常 |
| 本应用（改为 Electron 默认 UA 后） | 见下 | 90s 正常 |

结论：问题与本应用注入的代码和代理出口 IP 都无关，是 UA 声称自己是 Chrome、而浏览器的其它特征（Client Hints 品牌为 `Chromium`，没有 `Google Chrome`）对不上引起的。处理：

- 保留 Electron 默认 UA（Chromium 实际版本 + `Electron/45.6.1`），只去掉 UA 里的应用名一段（`src/main/session.ts`），UA 与 Client Hints 一致。6.2 的 `buildChromeUA` 不再使用。
- 不做下面这些事：伪造或自行生成 PoToken、改写或拦截 YouTube 播放器和 BotGuard 的脚本、伪装浏览器指纹。这些属于绕过 YouTube 的反滥用检测。
- castlabs ECS（带 Widevine 和 VMP 的 Electron 发行版）只做了评估，没有替换：最新的 45.x 是 `v45.5.0+wvcus`，比 45.6.1 低一个小版本；它解决的是 Widevine DRM 内容的播放（16.1 付费内容），与这个问题无关；生产环境的 VMP 签名需要另外接入 castlabs EVS。

复现方法：`tests` 之外的最小脚本，用 `app.userAgentFallback` 设成 Chrome UA，`loadURL('https://www.youtube.com/watch?v=aqz-KE-bpKQ')`，每 10s 读取 `#movie_player video` 的 `currentTime` 和 `#movie_player .ytp-error` 是否可见；约 50s 时出现错误。YouTube 的判断规则随时可能变化，每次升级 Electron 时都应重跑这组对照。

### 17.3 Google 登录实测

- 环境：独立登录窗口（不加载 preload）+ Chrome UA + 去掉 Electron 标识（当时 17.2 的修改还没有做）。
- 结果：输入账号后跳到 `accounts.google.com/v3/signin/rejected`，提示"无法登录 / 此浏览器或应用可能不安全"。Google 不允许在内嵌浏览器里登录，改回 Electron 默认 UA 只会更明确地被识别为内嵌浏览器。
- 降级（已实现，`src/main/windows/login-window.ts`）：检测到拒绝页后隐藏登录窗口，弹框说明原因，提供"继续未登录使用"和"在浏览器中打开 YouTube"两个选项。客户端在未登录状态下可以正常浏览、搜索、播放。
- 补充（2026-12-05）：兜底登录方式（本机浏览器登录、手动导入 Cookie）见 17.9，二者都不绕过 Google 的检测。
- 不再尝试绕过 Google 的检测。如果以后一定要支持登录，可以评估的合规方向是 Google 官方的 OAuth 授权流程（在系统浏览器里授权），但那只能拿到 API 令牌，不能让网页登录，和本方案"不调用 YouTube Data API"的前提冲突，需要重新立项讨论。

### 17.4 网络错误提示页

问题：设置默认"跟随系统"代理。系统代理没有开启时（本机当时就是这种情况，`scutil --proxy` 显示 HTTP / HTTPS / SOCKS 都未启用），直连 YouTube 的 TCP 连接会一直挂着，实测 90s 都不报错，用户只能看到白屏。

处理（`src/main/windows/main-window.ts`、`resources/offline.html`、`src/render/main/offline.ts`）：

- 主窗口加载 YouTube 页面时，`did-fail-load`（主框架、非 `ERR_ABORTED`）或导航开始后 10s 仍未收到响应，就停止加载，打开本地页面 `resources/offline.html`。
- 提示页按当前代理模式给出说明：跟随系统时提示系统代理未开启或不可用，建议在"客户端设置 → 网络"里改为自定义并填写本机代理地址（如 `http://127.0.0.1:7890`）；自定义时提示确认代理程序在运行；不使用代理时建议改为跟随系统或自定义。
- "打开网络设置"直接在提示页里打开设置 modal 的"网络"分组，并预设选中"自定义"代理（只切换界面上的选项，填入地址点"应用"后才写入设置；主窗口 preload 在这个本地页面上也会挂载设置 modal；IPC 调用方校验额外允许这个 `file://` 页面，仅限主窗口角色）。"重试"重新加载失败的地址。顶部 56px 是拖拽区域，Windows 下有三键。
- 代理设置改变后主窗口重新加载失败的地址；加载成功后清空导航历史，后退不会回到提示页。
- 实测：关掉 `YTDC_PROXY` 启动，20s 后出现提示页；在提示页里改为自定义代理并应用后，YouTube 正常加载，后退按钮为禁用状态。

补充（2026-12-04）：等待 YouTube 响应的 20s 里窗口原来是白的，header 和按钮都没有，也打不开设置。改为：

- 启动时主窗口先打开同一个本地页面的启动页（`offline.html?state=loading`，只有 header，提示内容隐藏），加载完再打开 YouTube。导航没有提交之前窗口里一直是启动页，按钮、设置、Windows 三键可用，刷新图标旋转。
- 主窗口 preload 在本地页面上也挂按钮（浮动 header，见 7.2 第 4 步），提示页的"打开网络设置"打开同一个设置 modal 的"网络"分组。原来提示页上的独立拖拽条去掉，由浮动 header 提供。
- 启动页等待 YouTube 响应期间，窗口中心显示 `src/render/assets/img/youtube.png`（`?inline` 打进 preload，页面 CSP 允许 `img-src data:`），160px 宽、轻微呼吸动画（`prefers-reduced-motion` 时静止）。`src/render/main/offline.ts` 的 `showLoading()` 在 `state=loading` 时挂载，YouTube 页面提交后随文档一起消失。
- 本地页面的配色跟随记住的主题（11.3）：主题由 preload 在页面加载时通过同步通道 `app:main-theme` 读取，首帧之前设置 `html[dark]`；`resources/offline.html` 的颜色变量按 `html[dark]` 切换，不再跟随系统 `prefers-color-scheme`，窗口底色和页面颜色保持一致。
- 停在本地页面时（包括 YouTube 还没响应时，`getURL()` 是已提交的本地页面）刷新按钮、`Cmd+R`、代理变更都重新加载目标地址：启动时为首页（或启动参数里的地址），失败后为失败的地址。
- 历史清理：打开过本地页面后，之后每次 `did-navigate` 都在下一轮事件循环用 `navigationHistory.removeEntryAtIndex` 去掉历史里的本地页面，直到 YouTube 页面提交。YouTube 页面的历史保留，后退会跳过提示页回到之前的 YouTube 页面（原来是整个 `clear()`）。
- 实测（Electron 45.6.1）：用只接受连接、不响应的代理启动，启动页 1s 内出现，按钮可用；20s 后出现提示页，后退仍为禁用（启动页已从历史去掉）；在提示页的设置里改为自定义代理并应用后，YouTube 正常加载，按钮挪进 masthead（x=273，与浮动 header 中的位置相同），历史只有首页。限速 40KB/s 打开 `/feed/trending`：按钮先在浮动 header，正式 masthead 渲染后挪进 `#start`，位置不变，刷新图标旋转。

补充（2026-12-09）：在主界面打开"频道状态和功能"（`/features`）后，内置浏览器正常打开，但 20s 后主界面显示"连接超时"。原因：`/features` 由服务器 301 重定向到 `studio.youtube.com`，`will-redirect` 把它交给内置浏览器并取消了主窗口的导航（6.4）。导航被取消时页面留在原地，不会触发 `did-navigate`、`did-fail-load`，20s 的计时器没有被清掉，到点后把主界面换成了提示页。被重定向到登录页的地址（如 `/account_advanced`）也一样。

- 计时器到点时先看 `webContents.isWaitingForResponse()`：为 false 说明已经没有在等响应的导航，记一条 `[net] commit timeout skipped` 日志，不显示提示页。连接一直挂着时它仍为 true，照常显示提示页。
- 实测（Electron 45.6.1）：打开 `/features` 后内置浏览器打开 Studio，主界面 30s 后仍停在首页；用只接受连接、不响应的代理启动，20s 后照常出现提示页。

补充（2026-12-18）：无网（连接挂起，20s 后显示错误页）时在错误页上切换主题、在设置里切换语言原来不生效：主题切换后页面仍用窗口创建时的 `--ytdc-theme`（旧主题）；语言和主题变化都先调用 `reloadMain()` 重新请求 `targetUrl`，可能再挂起 20s 才回到错误页，看起来页面没有刷新。现在主题、语言、广告屏蔽变化走 `reloadMainForSettings()`（architecture 6.2）：网络错误页直接重新加载本地错误页（保留错误信息和查询参数），启动页先重新加载启动页再重新请求 `targetUrl`；新主题、语言由 preload 在页面加载时通过同步通道读取。实测（Windows，只接受连接不响应的代理）：启动页约 1s 出现，20s 后显示错误页；在错误页切深色、切英文都在 0.5s 内更新，不再等 20s；启动页期间切换后新设置立刻生效，并在随后的错误页上保持；在线 YouTube 页面切换主题、语言仍按原路径重新加载并自动重新打开设置弹窗。

补充（2026-12-18）：等待 YouTube 响应的超时从 20s 改为 10s，连不上 YouTube 时更早显示网络错误页。上面的实测记录是当时 20s 超时的结果。

### 17.5 M0 验证清单结论（16.2）

| # | 项 | 结论 |
| --- | --- | --- |
| 1 | Google 登录 | 被拒绝，已做降级（17.3） |
| 2 | macOS 双击拖拽区域是否按系统设置缩放 | 未确认，需要真实指针手测。Electron 45 的 Chromium 二进制里包含读取 `AppleActionOnDoubleClick` 的代码，所以可能已经原生处理；实现了"250ms 内未处理才补做"的兜底，避免处理两次（17.1） |
| 3 | 交通灯与菜单按钮垂直居中 | 原值不居中（macOS 26 起交通灯变大），已按系统版本修正（7.3）。主窗口量得交通灯圆心与菜单按钮中心差 0.25pt；播放页交通灯圆心 y=23.75pt，"回到主界面"按钮中心 23.5pt，按钮左边缘距绿灯右边缘 13pt。另外发现 `setWindowButtonVisibility(true)` 会把交通灯放回系统默认位置（退出小窗后交通灯跑到 y≈16pt），实现里显示后重新设置一次位置 |
| 4 | 浮层抽屉 | `--app-drawer-width` 生效。抽屉 header 自带 16px 左内边距，让位要多加 16px；抽屉内菜单列表固定 240px，要设为 100%。修正后菜单按钮与 masthead 对齐 |
| 5 | Shorts 页 | 变量 `--ytd-shorts-masthead-height` 在 `ytd-shorts` 上，覆盖为 48px 生效；播放器为 `#shorts-player`（附录 A）；小窗为 270×480，播放器铺满 |
| 6 | 直播页 | 隐藏 masthead 后布局正常：播放器在 48px header 下方，聊天室在右侧 |
| 7 | Windows：masthead 拖拽、双击最大化、三键位置、系统缩放 | 未测，这台机器是 Mac。用 `YTDC_UI_PLATFORM=win32` 在 mac 上预览过布局：三键在右上角，通知、头像整体左移，不重叠 |
| 8 | Windows + `WebContentsView` 的 9.7 第 1~3 条 | 未测，需要 Windows 机器 |
| 9 | 小窗悬浮条随 `ytp-autohide` 同步 | 显示逻辑已实现，鼠标在窗口内时悬浮条可见；观感是否自然需要真实指针手测。Windows 的轮询延迟未测 |
| 10 | 登录后悬停预览、频道预告片 | 未登录状态下首页卡片悬停 5s 没有视频播放，预览层为 `display: none`，频道页没有视频在播放。登录后的情况无法测（17.3） |
| 11 | 前贴片广告期间的小窗、标题、宽高比 | 未测：测试期间没有出现前贴片广告 |
| 12 | 常驻内存 | 主窗口加一个播放窗口（播放 1080p）共约 1.4GB RSS：两个渲染进程约 400MB 和 460MB（JS 堆各约 110MB），GPU 进程约 115MB，主进程约 190MB |

另外实测到的两处与文档不一致的地方，已在原文对应位置标注：preload 顶层执行时 `document.documentElement` 为 `null`（7.2），伪装 Chrome UA 导致播放中断（6.2、17.2）。

### 17.6 14.3 必测用例的实测情况

在 macOS 上用独立的测试实例实测（独立数据目录、`YTDC_INACTIVE=1`，通过 CDP 派发页面内的鼠标和键盘事件，见 13.1）：

- 主窗口：按钮位置正确，后退和前进的启用状态随站内跳转变化，刷新可用，设置打开 modal（第 3 条）；`html[dark]` 切换后客户端按钮和三键跟着变色（第 4 条）；从搜索结果点视频，主窗口不跳转、不出声，视频在播放窗口打开（第 5 条，搜索结果入口）；首页悬停没有预览（第 6 条）；masthead 的 `-webkit-app-region` 计算值正确：`#container` 为 drag，`#center`、`#end`、菜单按钮、logo、`#ytdc-nav`、抽屉、弹出层为 no-drag（第 7 条的样式部分）；modal 打开时按 `/` 不聚焦搜索框，Esc 关闭（第 8 条）。
- 播放页：masthead 不出现，播放器位于 48px header 下方（第 1 条）；标题去掉未读数前缀和 ` - YouTube` 后缀（第 3 条）；点频道名后主窗口打开频道页，播放页继续播放（第 4 条）；固定、取消固定可用，回到主界面时取消固定（第 5 条）；小窗为 480×270、置顶、播放器铺满，S 键和 Esc 都能退出，退出后恢复原位置、尺寸和固定状态（第 6 条的非指针部分）；小窗中关闭再打开仍为小窗（第 7 条）；关闭后页面变为 `about:blank`、窗口隐藏，再次打开复用同一个 webContents（第 8 条）；按 `i` 不会出现页内小窗（第 9 条）。
- 单窗口模式：播放页铺满主窗口并显示"关闭当前页"（第 1 条的 mac 部分）；回到主界面后在右下角缩为 368×207 的悬浮窗，"恢复"重新铺满（第 2、3 条的非指针部分）；"关闭当前页"后主窗口保持显示，不再被遮住（第 4 条）；小窗时主窗口整体缩为 480×270，退出后恢复原位置和尺寸（第 5 条）；播放中切换窗口模式，两个方向都从原进度继续，原来暂停的保持暂停（第 7 条）。第一次测试时暂停状态没有保持：YouTube 起播阶段被暂停后会自己再次播放，已改为 8s 内、用户没有操作过页面时，每次开始播放都暂停。

需要真实指针或真实按键、留给人工测试的项：拖动 masthead 和播放页 header 移动窗口，搜索框、按钮、抽屉上不会误拖；双击标题栏（17.5 第 2 项）；macOS 应用菜单快捷键 `Cmd+[`、`Cmd+]`、`Cmd+R`、`Cmd+W`、`Cmd+,`（CDP 派发的按键不会触发应用菜单）；小窗拖动边缘时保持比例；小窗悬浮条随真实鼠标移入移出显示、隐藏，以及 macOS 交通灯随之显示；悬浮窗拖动，并且不能拖到 header 上；单窗口模式切到其它应用再切回来，快捷键直接对播放页生效（第 6 条）；播放器全屏和退出全屏（第 2 条）。

Windows 相关的用例都没有测（这台机器是 Mac），包括三键、缩放 150% / 200%、托盘、"关闭主窗口时"设置、9.7 的各项复测。

### 17.7 窗口缩放（2026-12-05）

设置 modal → 外观 → 窗口 → 窗口缩放（窗口模式下方的最后一行），可选 50%、67%、75%、80%、90%、100%、110%、125%、175%、200%，默认 100%。快捷键 Ctrl（macOS 为 ⌘）+ `=` / `-` / `0` 放大、缩小、恢复 100%，改变时在按下快捷键的页面下方居中显示 1.5s 提示。

- 用 Chromium 的页面缩放（`webContents.setZoomFactor`），不改页面 CSS。全局统一比例，作用于主窗口、播放窗口和单窗口模式的播放视图；每个 `webContents` 创建时应用一次，`did-navigate` / `did-navigate-in-page` 后再校正一次（Chromium 的缩放值按 host 记录，可能恢复旧值）。
- 比例保存在 `Settings.zoom`，设置页修改走 `settings:set { zoom }`，立即生效并持久化。下拉框旁有「恢复 100%」按钮，已是 100% 时禁用。
- 快捷键在主进程的 `before-input-event` 里处理（`src/main/zoom.ts`）：macOS 只认 ⌘，其它平台只认 Ctrl；同时匹配 `key` 和 `code`，兼容 Shift 组合、非美式键盘和小键盘；长按不连续缩放，输入框里也生效。应用菜单的"实际大小 / 放大 / 缩小"只显示快捷键（`registerAccelerator: false`），实际按键由 `before-input-event` 处理，不会触发两次；原先"主界面"的 `Cmd+0` 加速度被移除，避免和恢复 100% 冲突。
- 提示通过 `zoom:tip` 推送，主界面和播放页都挂载 `zoom-tip.ts`，文案分"缩放比例 / 已恢复 100% / 已到最大 / 已到最小"；连续按键替换文案并重新计时。小窗、悬浮窗内容隐藏时不显示。设置页下拉框修改比例不弹提示。
- 窗口最小尺寸按比例换算（`scaleMinSize`）：页面 CSS 视口不小于 1000×640（主窗口）、640×400（播放窗口）；换算后的值按所在屏幕工作区收窄，避免大比例下窗口放不进屏幕。
- macOS 交通灯按 DIP 定位、页面 header 按 CSS 缩放：交通灯位置以按钮组中心为基准换算（`scaleTrafficLight`），放大时随预留区域右移、保持垂直居中，缩小时水平位置不变；页面 header / 抽屉 / 小窗悬浮条按 DIP 下限预留空间（`--ytdc-zoom`，`max(基础值, 基础值 / 缩放系数)`），50% 时交通灯也不会压住页面按钮。Windows 三键在页面 DOM 里，跟随页面缩放，不需要额外处理。
- 页面首帧的 `--ytdc-zoom` 由 preload 通过同步 IPC `app:zoom` 读取（完整导航后仍是最新比例），之后跟随 `zoom:changed` 推送更新。

### 17.8 内置浏览器窗口（2026-12-05）

非 YouTube 页面（http/https 站外链接）改为在内置浏览器中打开，不再直接交给系统浏览器。按用户要求**不做多 partition / 安全域隔离**：内容视图和主界面共用 `persist:youtube` 分区，直接共享 YouTube 登录态。

- 入口：主窗口、播放页的站外链接（`will-navigate`、`window.open`）统一走 `BrowserManager.open`；启动参数里的站外 http(s) 地址、登录窗口里的帮助 / 隐私政策链接、设置里的站外链接也在内置浏览器打开。Google 登录流程（accounts.google.*、consent.*、回到 YouTube）仍留在独立登录窗口，mailto 等仍交给系统浏览器。
- 跳转识别：YouTube 的 `/redirect?q=` 中转（`externalRedirectTarget`）、服务器 302（`will-redirect`）、`target=_blank` / `window.open` 都在 `nav-guard` 里分流到内置浏览器，不让主窗口 / 播放页加载中转页或跟随重定向离开 YouTube；`did-navigate` 另有兜底，页面落到站外时交给浏览器并退回。
  - 站内的非应用页面（`NON_APP_SEGMENTS`，按路径第一段：`about`、`ads`、`creators`、`howyoutubeworks`、`intl`、`jobs`、`kids`、`myfamily`、`t`、`trends`、`yt`）：这些页面没有 `ytd-app`，也就没有 YouTube 的默认 header，在主窗口里打开没有返回入口。主要是左侧导航底部的链接：关于、新闻、版权、联系我们、创作者、广告、条款、隐私权、政策与安全、YouTube 的运作方式。`classify` 直接把它们归为站外，原地址交给内置浏览器加载，由浏览器跟随重定向（`/about/copyright/` → `/howyoutubeworks/copyright/`，`/t/privacy` → policies.google.com）。2026-12-05 逐个请求确认过；`/new`（测试新功能）、`/premium`、`/trust` 是应用页面，留在主窗口。
  - 其中 `/ads/` 返回 200 的空白页，再用 meta refresh + `location.href` 跳到 business.google.com，`will-redirect` 拦不到。如果按站内页面放行，主窗口会先提交这个空白文档，之后的站外跳转虽然被拦下，主窗口却停在空白页上，关闭浏览器页后黑屏（2026-12-05 实测，禁用硬件加速后同样出现，和 GPU 无关）。
  - 兜底：列表外的非应用页面（例如 404 页）在主窗口加载后，主页面在 DOMContentLoaded 时检查 `ytd-app`（服务器返回的 HTML 里就有），没有就发送 `main:non-app-page`。主进程取主窗口当前地址（不用页面传来的地址），交给内置浏览器，主窗口退回上一页。首页不处理，避免 YouTube 返回错误页时反复弹出浏览器。
- 单实例：`BrowserManager` 只维护一个 `BrowserHost`；重复打开时复用窗口/视图并加载新地址。
- 多窗口模式：独立 `BrowserWindow`（记住位置、尺寸、最大化），窗口页面是壳页 `resources/browser.html`（`src/render/browser`），48px header；内容用 `WebContentsView` 放在 header 下方。Windows 三键在 header 右侧，macOS 交通灯为 `{ x: 12, y: 16/17 }`。
- 单窗口模式：header 和内容都是主窗口上的 `WebContentsView`，header 左侧多一个"关闭当前页"按钮。打开时主页面进入 covered 状态；关闭后恢复遮罩、交通灯和焦点（和播放页共用 `setMainCovered`、`PlayerHost.restoreTrafficLight`）。B / Ctrl+Tab 切走时只收起：两个视图从主窗口移除，内容视图保留，切回来时重新挂上（7.11）。
- header：左侧"打开主页面"、后退 / 前进 / 刷新（单窗口模式再加关闭），中间页面标题，右侧"在默认浏览器打开"和设置。"打开主页面"在多窗口模式把主窗口显示到前面（浏览器窗口保留），单窗口模式关闭浏览器页回到主页面。设置按钮在多窗口模式切到主窗口打开设置；单窗口模式先关闭浏览器页再切到主界面（不保留浏览器页）。
- 内容视图：不加载客户端 preload；所有 http(s) 链接（含 `target=_blank`、`window.open`）都在同一个视图打开，其它协议交给系统浏览器或拦截。**禁用 WebGL**：广告等页面会创建 WebGL 上下文，移除内容视图后残留的 GPU 合成状态会让主窗口黑屏；条款、帮助等文档页面不受影响。
- 关闭时直接移除并销毁内容视图（释放 GPU 状态、停止播放），header 壳页和窗口保留复用，下次打开重新创建内容视图。回到主界面时做 `invalidate` 和 1px 尺寸变化，尝试让合成器重新嵌入 webContents surface。
- 加载图：打开时显示在 header 下方，内容页 `dom-ready` 后等两帧隐藏。
- 缩放：壳页和内容视图都由 `src/main/zoom.ts` 统一设置；内容视图的 `y = round(48 × 缩放系数)`，缩放变化时重新布局。壳页的缩放提示显示在 header 内（网页视图会盖住 header 以下区域）。
- 窗口模式切换：浏览器页会关闭，视图不跨模式迁移。

### 17.9 账号与兜底登录（2026-12-05）

默认的登录方式不变：独立登录窗口（17.3）。Google 拒绝内嵌浏览器登录时，提供两种兜底方式，参考 youtube-desktop2 项目的实现。设置新增"账号"分组（在"快捷键"前面），显示登录状态，提供登录、退出登录和两种兜底方式。

- 登录状态：主分区 `youtube.com` 上有 `SID`、`__Secure-1PSID`、`__Secure-3PSID` 之一即为已登录。主进程监听 `persist:youtube` 的 Cookie 变化，变化后通过 `account:state` 推送给设置 modal，所以登录窗口、YouTube 页面里的退出登录也会更新状态。
- 默认登录：设置里的"登录"关闭 modal，用 `signinUrl()`（`passive=false`，总是显示登录表单）打开独立登录窗口。被 Google 拒绝时的弹框改为提供"用 {浏览器} 登录"（本机有 Chromium 内核浏览器时）、"手动导入 Cookie"（打开设置的"账号"分组）、"继续未登录使用"。原来的"在浏览器中打开 YouTube"去掉。
- 浏览器登录（`src/main/account/browser-login.ts`）：按 Chrome、Edge、Brave、Vivaldi、Chromium、Opera 的顺序找本机浏览器，用客户端专用 profile（`userData/login-browser`）和 `--remote-debugging-port=0` 启动，打开登录页。浏览器把实际端口写进 profile 下的 `DevToolsActivePort`，客户端连接浏览器级 DevTools WebSocket，每 1.5s 用 `Storage.getCookies` 读一次 Cookie，出现 YouTube 登录 Cookie 后再等 2s 读最终结果，然后关闭浏览器。用户关闭全部页面（macOS 上浏览器进程还在）、取消、10 分钟超时都会结束。代理按客户端设置传给浏览器（直连 `--no-proxy-server`，自定义 `--proxy-server`，跟随系统不传）。密码只在浏览器里输入。
- 手动导入：粘贴任意浏览器里 `www.youtube.com` 请求的 Cookie 请求头。可以只粘贴值，也可以带 `Cookie:` 前缀或整段请求头（`parseCookieHeader`）。必须包含 SID 系列 Cookie。请求头里没有属性，统一写到 `.youtube.com`（`__Host-` 前缀的写成 host-only），按浏览器里的情况设置 HttpOnly，过期时间一年。
- 写入前验证：两种方式都先把 Cookie 写进内存分区 `ytdc-account-check`，按客户端代理请求一次 YouTube 首页，看 `ytcfg` 的 `"LOGGED_IN"`。为 `false` 时不写入（避免覆盖现有登录），提示登录信息已失效；网络不通等无法判断时照常写入。验证通过后删掉主分区里 `youtube.com` / `google.com` 的 Cookie（保留 `PREF`，主题和语言仍由客户端控制），再写入新的，然后同步播放页分区并刷新主窗口和播放页。
- 退出登录：删掉主分区里 `youtube.com` / `google.com` 的 Cookie（保留 `PREF`）和浏览器登录用的 profile。只清本机数据，不会让这个 Google 会话在服务器端失效。
- 安全：DevTools 端口只监听 127.0.0.1，登录结束后浏览器随即关闭；profile 和用户自己的浏览器数据分开。日志只记录 Cookie 数量，不记录名字和值。粘贴内容超过 64 KB 直接拒绝。

### 17.10 开发设置（2026-12-05）

设置新增"开发"分组（在"关于"前面），用于排查问题。

- 开发模式（`devMode`，默认关闭）：和禁用 GPU 加速一样只在启动时读取（`src/main/devtools.ts` 的 `initDevMode`），修改后底栏提示重启。`app:info` 返回本次启动实际应用的 `devModeApplied`，设置 modal 对比两个值决定是否显示"重启客户端"；GPU 和开发模式同时待重启时提示"部分设置修改后需要重启客户端"。
- 开启后：每个 webContents（主页面、播放页、内置浏览器、登录窗口）都能用 F12，或 macOS 的 ⌥⌘I、其它平台的 Ctrl+Shift+I，打开当前页面的开发者工具；macOS 的"显示"菜单里出现"开发者工具"，作用于当前聚焦的页面（单窗口模式下可能是播放视图）。开发者工具使用独立窗口（`mode: 'detach'`），不挤压无边框窗口和 `WebContentsView` 的布局。关闭时不注册快捷键、不显示菜单项。开发环境（未打包）始终可用。
- 打开目录：用户数据目录（`app.getPath('userData')`，设置、Cookie、缓存）和日志目录（`userData/logs`，`main.log`），通过 `app:open-folder` 调用 `shell.openPath`。主进程只接受 `userData`、`logs` 两个值，不接受页面传入的路径；目录不存在时先创建。

### 17.11 屏蔽广告（2026-12-15）

推翻 2.4 的"不去广告"：设置"通用"分组新增"广告 → 屏蔽广告"（`adBlock`，默认打开）。技术方案、调研和实测结论见 [specs/2026-12-15-ad-block.md](../specs/2026-12-15-ad-block.md)，改动清单见 [specs/2026-12-15-ad-block_changes.md](../specs/2026-12-15-ad-block_changes.md)。

- 做法和 uBlock Origin、AdGuard 的主线一致：preload 顶层用 `executeInMainWorld` 在 YouTube 脚本之前包装主世界的 `JSON.parse` 等函数，删掉 player 响应里的 `adPlacements`、`adSlots`、`playerAds`、`adBreakHeartbeatParams`；CSS 隐藏信息流广告位；播放器仍进入 `ad-showing` 时把广告拖到结尾并写日志；主进程拦掉广告上报请求。
- 不伪造请求参数、不伪装 UA 和指纹（16.1 的原则不变），所以插在视频流里的广告（SSAP）和播放前的假缓冲屏蔽不了。
- 切换后重新加载主页面，播放页按原进度重新打开；内置浏览器的站外网页不屏蔽。
- 16.2 第 11 项"前贴片广告期间的小窗、标题、宽高比"在开关打开时不再出现；开关关闭时仍未测。

## 附录 A：YouTube 选择器

均放在 `src/render/shared/selectors.ts`，2026-12-04 在 Chrome 158 上核对；首页网格、常驻菜单和加载骨架三项 2026-12-14 在 Electron 45 上核对；首页视频栏目 2026-12-18 在 Electron 45 上核对。

| 用途 | 选择器 | 备注 |
| --- | --- | --- |
| header 容器 | `#masthead-container`、`ytd-masthead` | 高 56px，`position: fixed`，`z-index` 2020 |
| header 三段 | `ytd-masthead #container > #start / #center / #end` | `#container` 左右内边距 16px |
| 菜单按钮 | `ytd-masthead #guide-button` | 40×40 |
| logo | `ytd-masthead #logo`（`ytd-topbar-logo-renderer`） | 宽度随地区角标变化（约 113~129px），按钮组插在它之后 |
| 浮层抽屉 | `tp-yt-app-drawer#guide`，其中 `#header` | 窄窗口下出现，`z-index` 2030 |
| 弹出层 | `ytd-popup-container`、`tp-yt-iron-dropdown` | 账号菜单、通知等 |
| 播放页内容区 | `ytd-page-manager#page-manager` | `margin-top` 56px |
| 播放页布局 | `ytd-watch-flexy` | 变量 `--ytd-watch-flexy-masthead-height` 在此元素上；剧场模式带 `theater`、`full-bleed-player` 属性，全屏带 `fullscreen` |
| 剧场模式容器 | `ytd-watch-flexy #full-bleed-container` | 剧场模式下整宽，默认高度 `min(按比例, 100vh - 169px)`、最小 480px；默认模式下高度为 0。子节点 `#player-full-bleed-container` 带 `view-transition-name`，自成层叠上下文（方案 theater 2.1、4.2）。2026-12-14 Electron 45 实测 |
| 剧场模式按钮 | `#movie_player .ytp-size-button` | 与 T 键同一个切换；只用来判断当前状态能不能切剧场模式 |
| 播放器 | `#movie_player`（`.html5-video-player`） | 控制栏隐藏时带 `ytp-autohide` 类 |
| Shorts 播放器 | `#shorts-player`、`#shorts-player video` | 2026-12-04 Electron 45 实测。Shorts 页同时存在一个 0×0 的隐藏 `#movie_player`，要按页面类型选择 |
| Shorts 布局 | `ytd-shorts` | 变量 `--ytd-shorts-masthead-height` 在此元素上，覆盖为 48px 生效 |
| 抽屉内菜单列表 | `tp-yt-app-drawer#guide ytd-guide-renderer#guide-renderer` | 固定 240px，抽屉加宽后要跟着设为 100% |
| 频道预告片 | `ytd-channel-video-player-renderer` | |
| 首页网格 | `ytd-browse[page-subtype="home"] ytd-rich-grid-renderer` | 每行个数由控制器 `refreshGridLayout` 计算，`elements-per-row` 属性可读；只有主世界能读到控制器（方案 home-grid 2.1） |
| 首页视频栏目 | `ytd-browse[page-subtype="home"] ytd-rich-shelf-renderer[has-expansion-button]:not([is-shorts])` | "重大新闻"等栏目的每行个数由控制器 `refreshGridLayoutNew` 计算，`elements-per-row` 属性可读；Shorts 栏带 `is-shorts`、`sizing=EXTRA_COMPACT` 另算（方案 home-grid 5.7） |
| 左侧菜单常驻展开 | `ytd-app[guide-persistent-and-visible]` | 窗口宽度 1313px 及以上出现，常驻 240px；宽度读网格计算样式里的 `--app-drawer-width`（方案 home-grid 1.2） |
| 首页加载骨架 | `#home-page-skeleton`、`#home-container-media`、`#guide-skeleton` | 服务器渲染，24 张 `.rich-grid-media-skeleton` 占位卡，列数由 `#home-container-skeleton` 的 container query 固定为 1/2/3/4；网格列数在 `src/render/shared/css/home-grid.css` 覆盖（方案 home-grid 5.6） |
| 视频元素 | `#movie_player video` | |
| 视频标题 | `<title>`，或 `ytd-watch-metadata h1` | 优先用 `<title>` |
| 悬停预览 | `ytd-video-preview`、`#video-preview` | |
| 页内小窗 | `ytd-miniplayer`、`.ytp-miniplayer-button` | 播放页隐藏 |
| 暗色主题 | `html[dark]` | |

## 附录 B：验证方法

第 3 节的结论用两种方式得到：

- **Electron 探测**：在临时目录写一个最小应用（`contextIsolation: true`、`sandbox: true`），preload 中分别尝试 `insertCSS`、`innerHTML`、`DOMParser`、`trustedTypes.createPolicy`、Shadow DOM、`yt-navigate` 拦截和 `contextBridge.executeInMainWorld`，把结果通过 IPC 发回主进程打印。加载地址为 `https://www.youtube.com/watch?v=jNQXAC9IVRw`。主要结论基于 45.6.1；另用 Electron 22.3.27（参考项目版本）跑过前半部分，`insertCSS` 生效、`innerHTML` 被拦截，与 45.6.1 一致。
- **Chrome 检查**：用 Chrome DevTools 在真实页面上读取元素位置、计算样式和 CSS 变量；在 1400px、1100px 两种视口下检查侧栏形态；临时插入样式验证播放页 48px 偏移和小窗布局，验证后移除。

YouTube 页面经常变化，M0 和每次大版本发布前都应重新跑一遍。
