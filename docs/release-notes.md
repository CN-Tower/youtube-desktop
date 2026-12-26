# RELEASE

## YouTube Desktop v1.0.5

YouTube Desktop 是仿 B 站客户端的 YouTube 第三方桌面客户端，直接加载 YouTube 官方网页，在上面补齐桌面应用的体验。

YouTube Desktop is a third-party YouTube desktop client modeled after Bilibili's desktop app: it loads the official YouTube website directly and fills in the desktop-app experience.

### 主要功能 / Key Features

- **浏览和播放分开**：点开视频进入独立播放页，主界面不播放悬停预览。
  **Separate browsing and playback:** Opening a video goes to a dedicated player page, and hover previews don't play in the main window.
- **两种窗口模式**：单窗口时播放页铺满主窗口，返回主界面后缩成右下角悬浮窗继续播放；多窗口时播放窗口独立，切换模式保留进度。
  **Two window modes:** In single-window mode the player fills the main window and shrinks to a bottom-right floating window when you go back; in multi-window mode it's a separate window, and progress is kept when switching.
- **播放体验**：播放页可置顶或缩成锁定比例的小窗，并支持剧场模式和右下角小播放器。
  **Playback experience:** The player can be pinned on top or shrunk into a fixed-aspect-ratio mini window, and supports theater mode and a bottom-right mini player.
- **下载视频**：播放页可按画质下载视频（最高画质、2160p~360p、仅音频 M4A / MP3），支持暂停、继续、取消、下载管理与离线播放。
  **Video downloads:** Download videos from the player in the highest quality, 2160p–360p, or audio-only M4A / MP3, with pause, resume, cancel, download management, and offline playback.
- **屏蔽广告**：默认跳过视频广告并隐藏首页、搜索、推荐中的广告卡片，可在"设置 → 通用"关闭。
  **Ad blocking:** Video ads are skipped and ad cards in Home, Search, and recommendations are hidden by default; you can turn this off in Settings → General.
- **账号登录**：支持客户端内登录，被 Google 拒绝时可改用本机 Chrome、Edge 等浏览器登录或导入 Cookie。
  **Account sign-in:** Sign in inside the client; if Google blocks it, sign in with a local browser such as Chrome or Edge, or import cookies.
- **个性化**：可分别设置主界面和播放页主题，支持简体中文 / 繁體中文 / English（首次启动按系统语言选择）、50% 到 200% 窗口缩放和网络代理。
  **Personalization:** Set separate themes for the main interface and player, switch between Simplified Chinese / Traditional Chinese / English (chosen from the system language on first launch), and adjust window zoom from 50% to 200% and the network proxy.
- **首页与导航**：首页视频列表按窗口宽度显示 3 / 4 / 5 列，顶栏提供后退、前进、刷新、设置和主题切换。
  **Home and navigation:** The Home video grid shows 3 / 4 / 5 columns based on window width, and the top bar offers Back, Forward, Refresh, Settings, and a theme toggle.
- **系统集成**：提供原生标题栏、托盘（菜单里可以刷新主界面、打开数据目录和日志目录、重启客户端）、开机自启和快捷键（含隐藏所有窗口的老板键、<kbd>G</kbd> 最大化 / 还原），新版本后台下载、重启生效。
  **System integration:** Includes a native title bar, tray (its menu can reload the main window, open the data and logs folders, and restart the client), launch at login, and shortcuts (including a boss key to hide all windows and <kbd>G</kbd> to maximize / restore), plus background updates that apply after restart.
- **内置浏览器**：站外链接在客户端内打开。
  **Built-in browser:** External links open inside the client.

### 下载 / Downloads

| 平台 / Platform | 文件 / File |
| --- | --- |
| macOS（Apple 芯片） / macOS (Apple silicon) | [YouTubeDesktop-macos-v1.0.5-arm64.dmg](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.5/YouTubeDesktop-macos-v1.0.5-arm64.dmg) |
| macOS（Intel 芯片） / macOS (Intel chip) | [YouTubeDesktop-macos-v1.0.5-x64.dmg](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.5/YouTubeDesktop-macos-v1.0.5-x64.dmg) |
| macOS（两种芯片通用，体积约为两倍） / macOS (universal, about twice the size) | [YouTubeDesktop-macos-v1.0.5-universal.dmg](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.5/YouTubeDesktop-macos-v1.0.5-universal.dmg) |
| Windows（x64） / Windows (x64) | [YouTubeDesktop-windows-v1.0.5-x64.exe](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.5/YouTubeDesktop-windows-v1.0.5-x64.exe) |
| Windows（ARM） / Windows (ARM) | [YouTubeDesktop-windows-v1.0.5-arm64.exe](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.5/YouTubeDesktop-windows-v1.0.5-arm64.exe) |
| Windows（两种芯片通用，体积约为两倍） / Windows (combined, about twice the size) | [YouTubeDesktop-windows-v1.0.5.exe](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.5/YouTubeDesktop-windows-v1.0.5.exe) |
| Linux（x64，AppImage） / Linux (x64, AppImage) | [YouTubeDesktop-linux-v1.0.5-x86_64.AppImage](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.5/YouTubeDesktop-linux-v1.0.5-x86_64.AppImage) |
| Linux（x64，deb） / Linux (x64, deb) | [YouTubeDesktop-linux-v1.0.5-amd64.deb](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.5/YouTubeDesktop-linux-v1.0.5-amd64.deb) |
| Linux（arm64，AppImage） / Linux (arm64, AppImage) | [YouTubeDesktop-linux-v1.0.5-arm64.AppImage](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.5/YouTubeDesktop-linux-v1.0.5-arm64.AppImage) |
| Linux（arm64，deb） / Linux (arm64, deb) | [YouTubeDesktop-linux-v1.0.5-arm64.deb](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.5/YouTubeDesktop-linux-v1.0.5-arm64.deb) |

### 使用前须知 / Before You Use

- 安装包没有签名。macOS 提示"已损坏"时，在终端执行 `xattr -dr com.apple.quarantine "/Applications/YouTube Desktop.app"`；Windows 出现 SmartScreen 提示时，点"更多信息 → 仍要运行"。
  The installers are unsigned. If macOS says the app is damaged, run `xattr -dr com.apple.quarantine "/Applications/YouTube Desktop.app"` in Terminal; if Windows shows a SmartScreen warning, click "More info → Run anyway".
- macOS、Windows 和 Linux 已测试。
  macOS, Windows, and Linux have been tested.
- 为避免部分用户（尤其是把客户端装在 D 盘等非系统盘时）启动失败，客户端启动时带 `--no-sandbox`（所有平台），不启用 Chromium 的系统级沙箱；页面仍运行在 `contextIsolation` 下，拿不到 Node.js / Electron 接口。
  To avoid startup failures for some users (especially when installed on a non-system drive such as D:), the client starts with `--no-sandbox` on all platforms, disabling Chromium's OS-level sandbox; pages still run with `contextIsolation` and have no access to Node.js or Electron APIs.
- 客户端会上报匿名使用统计，比如启动次数、打开播放页的次数，不包含视频、网址、搜索词和账号信息。目前没有关闭开关。
  The client reports anonymous usage statistics, such as launches and player-page opens, without video, URL, search-term, or account information; there is currently no opt-out switch.
- 默认屏蔽广告：不播放视频广告，隐藏首页、搜索、推荐里的广告卡片，可以在"设置 → 通用"关闭。YouTube 插在视频流里的广告目前屏蔽不了；YouTube 检测到广告屏蔽后可能限制播放，遇到无法播放或一直加载时可以关闭。本项目与 YouTube、Google 没有关联。
  Ads are blocked by default: video ads are skipped and ad cards in Home, Search, and recommendations are hidden, and you can turn this off in Settings → General. Ads inserted into the video stream cannot be blocked yet, and YouTube may limit playback when it detects ad blocking; turn the feature off if playback fails or keeps loading. This project is not affiliated with YouTube or Google.
- 老板键默认 <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd>（macOS 上是 Control 键），在其它应用里也生效，客户端运行期间会占用这个组合键；可以在"设置 → 快捷键"关闭或者换成别的组合键。
  The boss key defaults to <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd> (Control on macOS), works in other apps too, and is captured while the client is running; you can disable it or assign another shortcut in Settings → Shortcuts.
- 下载功能首次使用需要从上游下载 yt-dlp 和 FFmpeg（约 100~230 MB，视平台而定，需要联网）。组件是独立的开源程序（yt-dlp GPLv3+、FFmpeg GPL），按上游发布的 SHA-256 校验，不打包在安装包里，也不经过本项目的服务器。下载中断会自动重试并从断点续传；一直失败时可以在"设置 → 下载 → 组件"里手动下载组件 zip，再从本地文件安装。请只下载你有权保存的内容，不支持直播、付费和 DRM 内容，也不支持播放列表批量下载。
  The first use of downloads requires fetching yt-dlp and FFmpeg from upstream (about 100–230 MB depending on platform; internet required). The components are separate open-source programs (yt-dlp GPLv3+, FFmpeg GPL), verified against the upstream SHA-256, not bundled with the installer and not routed through this project's servers. Interrupted downloads retry automatically and resume where they left off; if they keep failing, download the component zip manually from Settings → Downloads → Components and install it from a local file. Only download content you have the right to save; live streams, paid and DRM-protected content, and playlist batch downloads are not supported.
- 下载时使用登录信息默认关闭；开启后可以下载有年龄限制、会员专享的视频，但可能导致 Google 账号被限制。
  Using sign-in info for downloads is off by default; enabling it allows downloading age-restricted and members-only videos but may result in restrictions on your Google account.
- **从 v0.1.x 升级**：应用名、包名和 `appId` 都已变更，系统会把它当成新应用；请先退出旧版再安装。旧版的设置、登录状态和窗口布局不会自动迁移，需要时把旧数据目录 `Tube Desktop` 改名为 `YouTube Desktop`（macOS 在 `~/Library/Application Support/`，Windows 在 `%APPDATA%\`，Linux 在 `~/.config/`），装完可以卸载旧版。
  **Upgrading from v0.1.x:** The app name, package name, and `appId` have changed, so the OS treats this as a new app; quit the old version before installing. Old settings, sign-in state, and window layout are not migrated automatically; if needed, rename the old data folder `Tube Desktop` to `YouTube Desktop` (macOS: `~/Library/Application Support/`, Windows: `%APPDATA%\`, Linux: `~/.config/`), and you can uninstall the old version afterwards.

### 版本变更 / What's Changed

#### 变更 / Changes

- 播放页页面与 header 之间增加 15px 边距（YouTube 播放页、Shorts 和本地播放页一致）：页面从 48px header 下方 15px 处开始；剧场模式、小窗、悬浮窗和全屏不留边距。
  The player page now has a 15px gap below the header (the same for YouTube videos, Shorts, and downloaded local videos): page content starts 15px below the 48px header; theater mode, the mini window, the floating window, and fullscreen keep no gap.

#### Bug 修复 / Bug Fixes

- 部分用户的客户端装在 D 盘时打不开：启动时加上 `--no-sandbox` 后可以正常启动（所有平台都会带这个参数）。
  The client failed to start for some users when installed on drive D:; it now starts with `--no-sandbox` (on all platforms), which lets it launch.
- 软件管家或系统修改 `app.asar` 的 ctime 后，增量更新会被误判成重新安装并回退到内置版本：现在打包时在 `app.asar` 同目录生成 `app.hash`，入口用安装包版本和 `app.asar` 的 SHA-256 识别覆盖安装，不再依赖 ctime；覆盖安装仍会清除版本并删除旧的增量包。入口改动随完整安装包生效，旧安装版需要装上本版本的安装包。
  When a software manager or the system changed `app.asar`'s ctime, incremental updates were mistaken for a reinstall and fell back to the bundled version: packaging now writes `app.hash` next to `app.asar`, and the entry uses the installer version plus `app.asar`'s SHA-256 to detect a reinstall instead of ctime; reinstalling still clears the patch version and removes old patch files. This entry change is delivered with the full installer, so existing installs need to install this version's installer for it to take effect.

遇到问题请到 [Issues](https://github.com/CN-Tower/youtube-desktop/issues) 反馈。
If you run into problems, please report them on [Issues](https://github.com/CN-Tower/youtube-desktop/issues).


## YouTube Desktop v1.0.4

YouTube Desktop 是仿 B 站客户端的 YouTube 第三方桌面客户端，直接加载 YouTube 官方网页，在上面补齐桌面应用的体验。

YouTube Desktop is a third-party YouTube desktop client modeled after Bilibili's desktop app: it loads the official YouTube website directly and fills in the desktop-app experience.

### 主要功能 / Key Features

- **浏览和播放分开**：点开视频进入独立播放页，主界面不播放悬停预览。
  **Separate browsing and playback:** Opening a video goes to a dedicated player page, and hover previews don't play in the main window.
- **两种窗口模式**：单窗口时播放页铺满主窗口，返回主界面后缩成右下角悬浮窗继续播放；多窗口时播放窗口独立，切换模式保留进度。
  **Two window modes:** In single-window mode the player fills the main window and shrinks to a bottom-right floating window when you go back; in multi-window mode it's a separate window, and progress is kept when switching.
- **播放体验**：播放页可置顶或缩成锁定比例的小窗，并支持剧场模式和右下角小播放器。
  **Playback experience:** The player can be pinned on top or shrunk into a fixed-aspect-ratio mini window, and supports theater mode and a bottom-right mini player.
- **下载视频**：播放页可按画质下载视频（最高画质、2160p~360p、仅音频 M4A / MP3），支持暂停、继续、取消、下载管理与离线播放。
  **Video downloads:** Download videos from the player in the highest quality, 2160p–360p, or audio-only M4A / MP3, with pause, resume, cancel, download management, and offline playback.
- **屏蔽广告**：默认跳过视频广告并隐藏首页、搜索、推荐中的广告卡片，可在"设置 → 通用"关闭。
  **Ad blocking:** Video ads are skipped and ad cards in Home, Search, and recommendations are hidden by default; you can turn this off in Settings → General.
- **账号登录**：支持客户端内登录，被 Google 拒绝时可改用本机 Chrome、Edge 等浏览器登录或导入 Cookie。
  **Account sign-in:** Sign in inside the client; if Google blocks it, sign in with a local browser such as Chrome or Edge, or import cookies.
- **个性化**：可分别设置主界面和播放页主题，支持简体中文 / 繁體中文 / English（首次启动按系统语言选择）、50% 到 200% 窗口缩放和网络代理。
  **Personalization:** Set separate themes for the main interface and player, switch between Simplified Chinese / Traditional Chinese / English (chosen from the system language on first launch), and adjust window zoom from 50% to 200% and the network proxy.
- **首页与导航**：首页视频列表按窗口宽度显示 3 / 4 / 5 列，顶栏提供后退、前进、刷新、设置和主题切换。
  **Home and navigation:** The Home video grid shows 3 / 4 / 5 columns based on window width, and the top bar offers Back, Forward, Refresh, Settings, and a theme toggle.
- **系统集成**：提供原生标题栏、托盘（菜单里可以刷新主界面、打开数据目录和日志目录、重启客户端）、开机自启和快捷键（含隐藏所有窗口的老板键、<kbd>G</kbd> 最大化 / 还原），新版本后台下载、重启生效。
  **System integration:** Includes a native title bar, tray (its menu can reload the main window, open the data and logs folders, and restart the client), launch at login, and shortcuts (including a boss key to hide all windows and <kbd>G</kbd> to maximize / restore), plus background updates that apply after restart.
- **内置浏览器**：站外链接在客户端内打开。
  **Built-in browser:** External links open inside the client.

### 下载 / Downloads

| 平台 / Platform | 文件 / File |
| --- | --- |
| macOS（Apple 芯片） / macOS (Apple silicon) | [YouTubeDesktop-macos-v1.0.4-arm64.dmg](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.4/YouTubeDesktop-macos-v1.0.4-arm64.dmg) |
| macOS（Intel 芯片） / macOS (Intel chip) | [YouTubeDesktop-macos-v1.0.4-x64.dmg](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.4/YouTubeDesktop-macos-v1.0.4-x64.dmg) |
| macOS（两种芯片通用，体积约为两倍） / macOS (universal, about twice the size) | [YouTubeDesktop-macos-v1.0.4-universal.dmg](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.4/YouTubeDesktop-macos-v1.0.4-universal.dmg) |
| Windows（x64） / Windows (x64) | [YouTubeDesktop-windows-v1.0.4-x64.exe](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.4/YouTubeDesktop-windows-v1.0.4-x64.exe) |
| Windows（ARM） / Windows (ARM) | [YouTubeDesktop-windows-v1.0.4-arm64.exe](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.4/YouTubeDesktop-windows-v1.0.4-arm64.exe) |
| Windows（两种芯片通用，体积约为两倍） / Windows (combined, about twice the size) | [YouTubeDesktop-windows-v1.0.4.exe](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.4/YouTubeDesktop-windows-v1.0.4.exe) |
| Linux（x64，AppImage） / Linux (x64, AppImage) | [YouTubeDesktop-linux-v1.0.4-x86_64.AppImage](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.4/YouTubeDesktop-linux-v1.0.4-x86_64.AppImage) |
| Linux（x64，deb） / Linux (x64, deb) | [YouTubeDesktop-linux-v1.0.4-amd64.deb](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.4/YouTubeDesktop-linux-v1.0.4-amd64.deb) |
| Linux（arm64，AppImage） / Linux (arm64, AppImage) | [YouTubeDesktop-linux-v1.0.4-arm64.AppImage](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.4/YouTubeDesktop-linux-v1.0.4-arm64.AppImage) |
| Linux（arm64，deb） / Linux (arm64, deb) | [YouTubeDesktop-linux-v1.0.4-arm64.deb](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.4/YouTubeDesktop-linux-v1.0.4-arm64.deb) |

### 使用前须知 / Before You Use

- 安装包没有签名。macOS 提示"已损坏"时，在终端执行 `xattr -dr com.apple.quarantine "/Applications/YouTube Desktop.app"`；Windows 出现 SmartScreen 提示时，点"更多信息 → 仍要运行"。
  The installers are unsigned. If macOS says the app is damaged, run `xattr -dr com.apple.quarantine "/Applications/YouTube Desktop.app"` in Terminal; if Windows shows a SmartScreen warning, click "More info → Run anyway".
- macOS、Windows 和 Linux x64 已测试；Linux arm64 未实机测试。
  macOS, Windows, and Linux x64 have been tested; Linux arm64 has not been tested on real hardware.
- 客户端会上报匿名使用统计，比如启动次数、打开播放页的次数，不包含视频、网址、搜索词和账号信息。目前没有关闭开关。
  The client reports anonymous usage statistics, such as launches and player-page opens, without video, URL, search-term, or account information; there is currently no opt-out switch.
- 默认屏蔽广告：不播放视频广告，隐藏首页、搜索、推荐里的广告卡片，可以在"设置 → 通用"关闭。YouTube 插在视频流里的广告目前屏蔽不了；YouTube 检测到广告屏蔽后可能限制播放，遇到无法播放或一直加载时可以关闭。本项目与 YouTube、Google 没有关联。
  Ads are blocked by default: video ads are skipped and ad cards in Home, Search, and recommendations are hidden, and you can turn this off in Settings → General. Ads inserted into the video stream cannot be blocked yet, and YouTube may limit playback when it detects ad blocking; turn the feature off if playback fails or keeps loading. This project is not affiliated with YouTube or Google.
- 老板键默认 <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd>（macOS 上是 Control 键），在其它应用里也生效，客户端运行期间会占用这个组合键；可以在"设置 → 快捷键"关闭或者换成别的组合键。
  The boss key defaults to <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd> (Control on macOS), works in other apps too, and is captured while the client is running; you can disable it or assign another shortcut in Settings → Shortcuts.
- 下载功能首次使用需要从上游下载 yt-dlp 和 FFmpeg（约 100~230 MB，视平台而定，需要联网）。组件是独立的开源程序（yt-dlp GPLv3+、FFmpeg GPL），按上游发布的 SHA-256 校验，不打包在安装包里，也不经过本项目的服务器。下载中断会自动重试并从断点续传；一直失败时可以在"设置 → 下载 → 组件"里手动下载组件 zip，再从本地文件安装。请只下载你有权保存的内容，不支持直播、付费和 DRM 内容，也不支持播放列表批量下载。
  The first use of downloads requires fetching yt-dlp and FFmpeg from upstream (about 100–230 MB depending on platform; internet required). The components are separate open-source programs (yt-dlp GPLv3+, FFmpeg GPL), verified against the upstream SHA-256, not bundled with the installer and not routed through this project's servers. Interrupted downloads retry automatically and resume where they left off; if they keep failing, download the component zip manually from Settings → Downloads → Components and install it from a local file. Only download content you have the right to save; live streams, paid and DRM-protected content, and playlist batch downloads are not supported.
- 下载时使用登录信息默认关闭；开启后可以下载有年龄限制、会员专享的视频，但可能导致 Google 账号被限制。
  Using sign-in info for downloads is off by default; enabling it allows downloading age-restricted and members-only videos but may result in restrictions on your Google account.
- **从 v0.1.x 升级**：应用名、包名和 `appId` 都已变更，系统会把它当成新应用；请先退出旧版再安装。旧版的设置、登录状态和窗口布局不会自动迁移，需要时把旧数据目录 `Tube Desktop` 改名为 `YouTube Desktop`（macOS 在 `~/Library/Application Support/`，Windows 在 `%APPDATA%\`，Linux 在 `~/.config/`），装完可以卸载旧版。
  **Upgrading from v0.1.x:** The app name, package name, and `appId` have changed, so the OS treats this as a new app; quit the old version before installing. Old settings, sign-in state, and window layout are not migrated automatically; if needed, rename the old data folder `Tube Desktop` to `YouTube Desktop` (macOS: `~/Library/Application Support/`, Windows: `%APPDATA%\`, Linux: `~/.config/`), and you can uninstall the old version afterwards.

### 版本变更 / What's Changed

#### 新增功能 / New Features

- 托盘菜单新增"刷新""数据目录""日志目录""重启客户端"：刷新会显示主窗口并重新加载主界面（主窗口藏在托盘里也一样）；数据目录和日志目录用系统文件管理器打开，和设置"开发"分组里的是同一个；重启客户端前如有下载进行中会先确认。
  The tray menu now includes Reload, Data folder, Logs folder, and Restart client: Reload shows the main window and reloads the main page (even when the window is hidden in the tray); the two folders open in the system file manager and are the same ones in Settings → Developer; restarting asks for confirmation first if downloads are in progress.

#### 变更 / Changes

- 客户端语言不再默认中文：首次启动（配置里还没有语言）时按系统首选语言依次匹配简体中文、繁體中文（zh-Hant / TW / HK / MO）、English，都不匹配时用简体中文；之后以设置为准，已保存过语言的配置不变。
  The client no longer defaults to Chinese: on first launch (when no language is saved yet) it matches the system's preferred languages against Simplified Chinese, Traditional Chinese (zh-Hant / TW / HK / MO), and English in order, falling back to Simplified Chinese if none match; after that the saved setting is used and existing language choices are unchanged.
- 设置里的"语言"标题同时显示中英文（"语言/Language""Language/语言"），语言选错时也能找到入口。
  The language heading in Settings now shows both Chinese and English ("语言/Language" or "Language/语言") so the setting is easy to find even if the wrong language was selected.

#### Bug 修复 / Bug Fixes

- 主界面左侧菜单、header 和页面里的图标不显示，用别的窗口盖住再露出来也不恢复：YouTube 算出的首页列数和客户端的列数规则不同时（如 1280px 宽的窗口），首页网格每次都要先按 YouTube 的列数、再按规则列数各排一遍，高度变化又触发下一轮，约 120ms 一次停不下来；主线程一直不空闲，YouTube 空闲时才画的图标就一直是空的，页面也变卡。现在列数没变时不再重排，变了也只按规则列数排一次。顺带修正首屏第一行可能少一张卡片、栏目插在行中间的问题
  Icons in the main window's left menu, header, and page could stay blank, and covering the window with another app and uncovering it didn't bring them back: when YouTube's calculated Home grid column count differed from the client's rule (for example in a 1280px-wide window), the grid re-laid out once for YouTube's columns and once for the rule's columns, and the height change triggered another round at about 120ms intervals; the main thread never went idle, so the icons YouTube only paints when idle stayed blank and the page got slow. The grid now skips relayout when the column count is unchanged, and when it changes lays out only once using the rule's columns. This also fixes a possible missing card in the first row on the initial screen and shelves being inserted in the middle of a row.
- 主窗口隐藏到托盘后按老板键叫不出客户端：没有看得见的窗口时，老板键以前仍进入"隐藏"状态，但一个窗口都没记下，再按也恢复不了任何窗口；现在这时按老板键和点托盘图标一样显示主窗口（窗口都最小化时也一样）
  After hiding the main window to the tray, the boss key could no longer bring the client back: with no visible windows the boss key still entered its hidden state but recorded no windows, so pressing it again restored nothing; it now shows the main window like clicking the tray icon (also when all windows are minimized).

遇到问题请到 [Issues](https://github.com/CN-Tower/youtube-desktop/issues) 反馈。
If you run into problems, please report them on [Issues](https://github.com/CN-Tower/youtube-desktop/issues).


## YouTube Desktop v1.0.3

YouTube Desktop 是仿 B 站客户端的 YouTube 第三方桌面客户端，直接加载 YouTube 官方网页，在上面补齐桌面应用的体验。

YouTube Desktop is a third-party YouTube desktop client modeled after Bilibili's desktop app: it loads the official YouTube website directly and fills in the desktop-app experience.

### 主要功能 / Key Features

- **浏览和播放分开**：点开视频进入独立播放页，主界面不播放悬停预览。
  **Separate browsing and playback:** Opening a video goes to a dedicated player page, and hover previews don't play in the main window.
- **两种窗口模式**：单窗口时播放页铺满主窗口，返回主界面后缩成右下角悬浮窗继续播放；多窗口时播放窗口独立，切换模式保留进度。
  **Two window modes:** In single-window mode the player fills the main window and shrinks to a bottom-right floating window when you go back; in multi-window mode it's a separate window, and progress is kept when switching.
- **播放体验**：播放页可置顶或缩成锁定比例的小窗，并支持剧场模式和右下角小播放器。
  **Playback experience:** The player can be pinned on top or shrunk into a fixed-aspect-ratio mini window, and supports theater mode and a bottom-right mini player.
- **下载视频**：播放页可按画质下载视频（最高画质、2160p~360p、仅音频 M4A / MP3），支持暂停、继续、取消、下载管理与离线播放。
  **Video downloads:** Download videos from the player in the highest quality, 2160p–360p, or audio-only M4A / MP3, with pause, resume, cancel, download management, and offline playback.
- **屏蔽广告**：默认跳过视频广告并隐藏首页、搜索、推荐中的广告卡片，可在"设置 → 通用"关闭。
  **Ad blocking:** Video ads are skipped and ad cards in Home, Search, and recommendations are hidden by default; you can turn this off in Settings → General.
- **账号登录**：支持客户端内登录，被 Google 拒绝时可改用本机 Chrome、Edge 等浏览器登录或导入 Cookie。
  **Account sign-in:** Sign in inside the client; if Google blocks it, sign in with a local browser such as Chrome or Edge, or import cookies.
- **个性化**：可分别设置主界面和播放页主题，支持简体中文 / 繁體中文 / English、50% 到 200% 窗口缩放和网络代理。
  **Personalization:** Set separate themes for the main interface and player, switch between Simplified Chinese / Traditional Chinese / English, and adjust window zoom from 50% to 200% and the network proxy.
- **首页与导航**：首页视频列表按窗口宽度显示 3 / 4 / 5 列，顶栏提供后退、前进、刷新、设置和主题切换。
  **Home and navigation:** The Home video grid shows 3 / 4 / 5 columns based on window width, and the top bar offers Back, Forward, Refresh, Settings, and a theme toggle.
- **系统集成**：提供原生标题栏、托盘、开机自启和快捷键（含隐藏所有窗口的老板键、<kbd>G</kbd> 最大化 / 还原），新版本后台下载、重启生效。
  **System integration:** Includes a native title bar, tray, launch at login, and shortcuts (including a boss key to hide all windows and <kbd>G</kbd> to maximize / restore), plus background updates that apply after restart.
- **内置浏览器**：站外链接在客户端内打开。
  **Built-in browser:** External links open inside the client.

### 下载 / Downloads

| 平台 / Platform | 文件 / File |
| --- | --- |
| macOS（Apple 芯片） / macOS (Apple silicon) | [YouTubeDesktop-macos-v1.0.3-arm64.dmg](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.3/YouTubeDesktop-macos-v1.0.3-arm64.dmg) |
| macOS（Intel 芯片） / macOS (Intel chip) | [YouTubeDesktop-macos-v1.0.3-x64.dmg](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.3/YouTubeDesktop-macos-v1.0.3-x64.dmg) |
| macOS（两种芯片通用，体积约为两倍） / macOS (universal, about twice the size) | [YouTubeDesktop-macos-v1.0.3-universal.dmg](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.3/YouTubeDesktop-macos-v1.0.3-universal.dmg) |
| Windows（x64） / Windows (x64) | [YouTubeDesktop-windows-v1.0.3-x64.exe](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.3/YouTubeDesktop-windows-v1.0.3-x64.exe) |
| Windows（ARM） / Windows (ARM) | [YouTubeDesktop-windows-v1.0.3-arm64.exe](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.3/YouTubeDesktop-windows-v1.0.3-arm64.exe) |
| Windows（两种芯片通用，体积约为两倍） / Windows (combined, about twice the size) | [YouTubeDesktop-windows-v1.0.3.exe](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.3/YouTubeDesktop-windows-v1.0.3.exe) |
| Linux（x64，AppImage） / Linux (x64, AppImage) | [YouTubeDesktop-linux-v1.0.3-x86_64.AppImage](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.3/YouTubeDesktop-linux-v1.0.3-x86_64.AppImage) |
| Linux（x64，deb） / Linux (x64, deb) | [YouTubeDesktop-linux-v1.0.3-amd64.deb](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.3/YouTubeDesktop-linux-v1.0.3-amd64.deb) |
| Linux（arm64，AppImage） / Linux (arm64, AppImage) | [YouTubeDesktop-linux-v1.0.3-arm64.AppImage](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.3/YouTubeDesktop-linux-v1.0.3-arm64.AppImage) |
| Linux（arm64，deb） / Linux (arm64, deb) | [YouTubeDesktop-linux-v1.0.3-arm64.deb](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.3/YouTubeDesktop-linux-v1.0.3-arm64.deb) |

### 使用前须知 / Before You Use

- 安装包没有签名。macOS 提示"已损坏"时，在终端执行 `xattr -dr com.apple.quarantine "/Applications/YouTube Desktop.app"`；Windows 出现 SmartScreen 提示时，点"更多信息 → 仍要运行"。
  The installers are unsigned. If macOS says the app is damaged, run `xattr -dr com.apple.quarantine "/Applications/YouTube Desktop.app"` in Terminal; if Windows shows a SmartScreen warning, click "More info → Run anyway".
- macOS、Windows 和 Linux x64 已测试；Linux arm64 未实机测试。
  macOS, Windows, and Linux x64 have been tested; Linux arm64 has not been tested on real hardware.
- 客户端会上报匿名使用统计，比如启动次数、打开播放页的次数，不包含视频、网址、搜索词和账号信息。目前没有关闭开关。
  The client reports anonymous usage statistics, such as launches and player-page opens, without video, URL, search-term, or account information; there is currently no opt-out switch.
- 默认屏蔽广告：不播放视频广告，隐藏首页、搜索、推荐里的广告卡片，可以在"设置 → 通用"关闭。YouTube 插在视频流里的广告目前屏蔽不了；YouTube 检测到广告屏蔽后可能限制播放，遇到无法播放或一直加载时可以关闭。本项目与 YouTube、Google 没有关联。
  Ads are blocked by default: video ads are skipped and ad cards in Home, Search, and recommendations are hidden, and you can turn this off in Settings → General. Ads inserted into the video stream cannot be blocked yet, and YouTube may limit playback when it detects ad blocking; turn the feature off if playback fails or keeps loading. This project is not affiliated with YouTube or Google.
- 老板键默认 <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd>（macOS 上是 Control 键），在其它应用里也生效，客户端运行期间会占用这个组合键；可以在"设置 → 快捷键"关闭或者换成别的组合键。
  The boss key defaults to <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd> (Control on macOS), works in other apps too, and is captured while the client is running; you can disable it or assign another shortcut in Settings → Shortcuts.
- 下载功能首次使用需要从上游下载 yt-dlp 和 FFmpeg（约 100~230 MB，视平台而定，需要联网）。组件是独立的开源程序（yt-dlp GPLv3+、FFmpeg GPL），按上游发布的 SHA-256 校验，不打包在安装包里，也不经过本项目的服务器。下载中断会自动重试并从断点续传；一直失败时可以在"设置 → 下载 → 组件"里手动下载组件 zip，再从本地文件安装。请只下载你有权保存的内容，不支持直播、付费和 DRM 内容，也不支持播放列表批量下载。
  The first use of downloads requires fetching yt-dlp and FFmpeg from upstream (about 100–230 MB depending on platform; internet required). The components are separate open-source programs (yt-dlp GPLv3+, FFmpeg GPL), verified against the upstream SHA-256, not bundled with the installer and not routed through this project's servers. Interrupted downloads retry automatically and resume where they left off; if they keep failing, download the component zip manually from Settings → Downloads → Components and install it from a local file. Only download content you have the right to save; live streams, paid and DRM-protected content, and playlist batch downloads are not supported.
- 下载时使用登录信息默认关闭；开启后可以下载有年龄限制、会员专享的视频，但可能导致 Google 账号被限制。
  Using sign-in info for downloads is off by default; enabling it allows downloading age-restricted and members-only videos but may result in restrictions on your Google account.
- **从 v0.1.x 升级**：应用名、包名和 `appId` 都已变更，系统会把它当成新应用；请先退出旧版再安装。旧版的设置、登录状态和窗口布局不会自动迁移，需要时把旧数据目录 `Tube Desktop` 改名为 `YouTube Desktop`（macOS 在 `~/Library/Application Support/`，Windows 在 `%APPDATA%\`，Linux 在 `~/.config/`），装完可以卸载旧版。
  **Upgrading from v0.1.x:** The app name, package name, and `appId` have changed, so the OS treats this as a new app; quit the old version before installing. Old settings, sign-in state, and window layout are not migrated automatically; if needed, rename the old data folder `Tube Desktop` to `YouTube Desktop` (macOS: `~/Library/Application Support/`, Windows: `%APPDATA%\`, Linux: `~/.config/`), and you can uninstall the old version afterwards.

### 版本变更 / What's Changed

#### Bug 修复 / Bug Fixes

- 修复 Windows 上固定和小窗置顶不生效、小窗反而排到其它窗口后面的问题，现在两者都能浮在普通窗口上方。
  Fixed pinning and mini-window always-on-top not working on Windows, where the mini window fell behind other windows; both now float above normal windows.
- 修复单窗口模式在小窗点击"回到主页面"后，主窗口缩成 1000×640 最小尺寸并被记住的问题，现在会正确恢复原尺寸。
  Fixed the main window shrinking to its 1000×640 minimum and saving it as the normal size after clicking "Back to main page" from the mini window; the original size is now restored.
- 修复 Windows 上主页面偶尔停在加载到一半、切换窗口后才补全的问题，现在被遮挡时继续渲染并主动重绘。
  Fixed the main page occasionally getting stuck half-loaded on Windows until you switched windows; it now keeps rendering while occluded and forces a full repaint on load and focus.

遇到问题请到 [Issues](https://github.com/CN-Tower/youtube-desktop/issues) 反馈。
If you run into problems, please report them on [Issues](https://github.com/CN-Tower/youtube-desktop/issues).


## YouTube Desktop v1.0.2

YouTube Desktop 是仿 B 站客户端的 YouTube 第三方桌面客户端，直接加载 YouTube 官方网页，在上面补齐桌面应用的体验。

YouTube Desktop is a third-party YouTube desktop client modeled after Bilibili's desktop app: it loads the official YouTube website directly and fills in the desktop-app experience.

### 主要功能 / Key Features

- **浏览和播放分开**：点开视频进入独立播放页，主界面不播放悬停预览。
  **Separate browsing and playback:** Opening a video goes to a dedicated player page, and hover previews don't play in the main window.
- **两种窗口模式**：单窗口时播放页铺满主窗口，返回主界面后缩成右下角悬浮窗继续播放；多窗口时播放窗口独立，切换模式保留进度。
  **Two window modes:** In single-window mode the player fills the main window and shrinks to a bottom-right floating window when you go back; in multi-window mode it's a separate window, and progress is kept when switching.
- **播放体验**：播放页可置顶或缩成锁定比例的小窗，并支持剧场模式和右下角小播放器。
  **Playback experience:** The player can be pinned on top or shrunk into a fixed-aspect-ratio mini window, and supports theater mode and a bottom-right mini player.
- **下载视频**：播放页可按画质下载视频（最高画质、2160p~360p、仅音频 M4A / MP3），支持暂停、继续、取消、下载管理与离线播放。
  **Video downloads:** Download videos from the player in the highest quality, 2160p–360p, or audio-only M4A / MP3, with pause, resume, cancel, download management, and offline playback.
- **屏蔽广告**：默认跳过视频广告并隐藏首页、搜索、推荐中的广告卡片，可在"设置 → 通用"关闭。
  **Ad blocking:** Video ads are skipped and ad cards in Home, Search, and recommendations are hidden by default; you can turn this off in Settings → General.
- **账号登录**：支持客户端内登录，被 Google 拒绝时可改用本机 Chrome、Edge 等浏览器登录或导入 Cookie。
  **Account sign-in:** Sign in inside the client; if Google blocks it, sign in with a local browser such as Chrome or Edge, or import cookies.
- **个性化**：可分别设置主界面和播放页主题，支持简体中文 / 繁體中文 / English、50% 到 200% 窗口缩放和网络代理。
  **Personalization:** Set separate themes for the main interface and player, switch between Simplified Chinese / Traditional Chinese / English, and adjust window zoom from 50% to 200% and the network proxy.
- **首页与导航**：首页视频列表按窗口宽度显示 3 / 4 / 5 列，顶栏提供后退、前进、刷新、设置和主题切换。
  **Home and navigation:** The Home video grid shows 3 / 4 / 5 columns based on window width, and the top bar offers Back, Forward, Refresh, Settings, and a theme toggle.
- **系统集成**：提供原生标题栏、托盘、开机自启和快捷键（含隐藏所有窗口的老板键、<kbd>G</kbd> 最大化 / 还原），新版本后台下载、重启生效。
  **System integration:** Includes a native title bar, tray, launch at login, and shortcuts (including a boss key to hide all windows and <kbd>G</kbd> to maximize / restore), plus background updates that apply after restart.
- **内置浏览器**：站外链接在客户端内打开。
  **Built-in browser:** External links open inside the client.

### 下载 / Downloads

| 平台 / Platform | 文件 / File |
| --- | --- |
| macOS（Apple 芯片） / macOS (Apple silicon) | [YouTubeDesktop-macos-v1.0.2-arm64.dmg](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.2/YouTubeDesktop-macos-v1.0.2-arm64.dmg) |
| macOS（Intel 芯片） / macOS (Intel chip) | [YouTubeDesktop-macos-v1.0.2-x64.dmg](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.2/YouTubeDesktop-macos-v1.0.2-x64.dmg) |
| macOS（两种芯片通用，体积约为两倍） / macOS (universal, about twice the size) | [YouTubeDesktop-macos-v1.0.2-universal.dmg](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.2/YouTubeDesktop-macos-v1.0.2-universal.dmg) |
| Windows（x64） / Windows (x64) | [YouTubeDesktop-windows-v1.0.2-x64.exe](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.2/YouTubeDesktop-windows-v1.0.2-x64.exe) |
| Windows（ARM） / Windows (ARM) | [YouTubeDesktop-windows-v1.0.2-arm64.exe](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.2/YouTubeDesktop-windows-v1.0.2-arm64.exe) |
| Windows（两种芯片通用，体积约为两倍） / Windows (combined, about twice the size) | [YouTubeDesktop-windows-v1.0.2.exe](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.2/YouTubeDesktop-windows-v1.0.2.exe) |
| Linux（x64，AppImage） / Linux (x64, AppImage) | [YouTubeDesktop-linux-v1.0.2-x86_64.AppImage](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.2/YouTubeDesktop-linux-v1.0.2-x86_64.AppImage) |
| Linux（x64，deb） / Linux (x64, deb) | [YouTubeDesktop-linux-v1.0.2-amd64.deb](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.2/YouTubeDesktop-linux-v1.0.2-amd64.deb) |
| Linux（arm64，AppImage） / Linux (arm64, AppImage) | [YouTubeDesktop-linux-v1.0.2-arm64.AppImage](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.2/YouTubeDesktop-linux-v1.0.2-arm64.AppImage) |
| Linux（arm64，deb） / Linux (arm64, deb) | [YouTubeDesktop-linux-v1.0.2-arm64.deb](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.2/YouTubeDesktop-linux-v1.0.2-arm64.deb) |

### 使用前须知 / Before You Use

- 安装包没有签名。macOS 提示"已损坏"时，在终端执行 `xattr -dr com.apple.quarantine "/Applications/YouTube Desktop.app"`；Windows 出现 SmartScreen 提示时，点"更多信息 → 仍要运行"。
  The installers are unsigned. If macOS says the app is damaged, run `xattr -dr com.apple.quarantine "/Applications/YouTube Desktop.app"` in Terminal; if Windows shows a SmartScreen warning, click "More info → Run anyway".
- macOS、Windows 和 Linux x64 已测试；Linux arm64 未实机测试。
  macOS, Windows, and Linux x64 have been tested; Linux arm64 has not been tested on real hardware.
- 本版本新增的下载功能只在 macOS 上实测，Windows、Linux 未实测。
  The download feature added in this version has only been tested on macOS, not on Windows or Linux.
- 客户端会上报匿名使用统计，比如启动次数、打开播放页的次数，不包含视频、网址、搜索词和账号信息。目前没有关闭开关。
  The client reports anonymous usage statistics, such as launches and player-page opens, without video, URL, search-term, or account information; there is currently no opt-out switch.
- 默认屏蔽广告：不播放视频广告，隐藏首页、搜索、推荐里的广告卡片，可以在"设置 → 通用"关闭。YouTube 插在视频流里的广告目前屏蔽不了；YouTube 检测到广告屏蔽后可能限制播放，遇到无法播放或一直加载时可以关闭。本项目与 YouTube、Google 没有关联。
  Ads are blocked by default: video ads are skipped and ad cards in Home, Search, and recommendations are hidden, and you can turn this off in Settings → General. Ads inserted into the video stream cannot be blocked yet, and YouTube may limit playback when it detects ad blocking; turn the feature off if playback fails or keeps loading. This project is not affiliated with YouTube or Google.
- 老板键默认 <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd>（macOS 上是 Control 键），在其它应用里也生效，客户端运行期间会占用这个组合键；可以在"设置 → 快捷键"关闭或者换成别的组合键。
  The boss key defaults to <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd> (Control on macOS), works in other apps too, and is captured while the client is running; you can disable it or assign another shortcut in Settings → Shortcuts.
- 下载功能首次使用需要从上游下载 yt-dlp 和 FFmpeg（约 100~230 MB，视平台而定，需要联网）。组件是独立的开源程序（yt-dlp GPLv3+、FFmpeg GPL），按上游发布的 SHA-256 校验，不打包在安装包里，也不经过本项目的服务器。下载中断会自动重试并从断点续传；一直失败时可以在"设置 → 下载 → 组件"里手动下载组件 zip，再从本地文件安装。请只下载你有权保存的内容，不支持直播、付费和 DRM 内容，也不支持播放列表批量下载。
  The first use of downloads requires fetching yt-dlp and FFmpeg from upstream (about 100–230 MB depending on platform; internet required). The components are separate open-source programs (yt-dlp GPLv3+, FFmpeg GPL), verified against the upstream SHA-256, not bundled with the installer and not routed through this project's servers. Interrupted downloads retry automatically and resume where they left off; if they keep failing, download the component zip manually from Settings → Downloads → Components and install it from a local file. Only download content you have the right to save; live streams, paid and DRM-protected content, and playlist batch downloads are not supported.
- 下载时使用登录信息默认关闭；开启后可以下载有年龄限制、会员专享的视频，但可能导致 Google 账号被限制。
  Using sign-in info for downloads is off by default; enabling it allows downloading age-restricted and members-only videos but may result in restrictions on your Google account.
- **从 v0.1.x 升级**：应用名、包名和 `appId` 都已变更，系统会把它当成新应用；请先退出旧版再安装。旧版的设置、登录状态和窗口布局不会自动迁移，需要时把旧数据目录 `Tube Desktop` 改名为 `YouTube Desktop`（macOS 在 `~/Library/Application Support/`，Windows 在 `%APPDATA%\`，Linux 在 `~/.config/`），装完可以卸载旧版。
  **Upgrading from v0.1.x:** The app name, package name, and `appId` have changed, so the OS treats this as a new app; quit the old version before installing. Old settings, sign-in state, and window layout are not migrated automatically; if needed, rename the old data folder `Tube Desktop` to `YouTube Desktop` (macOS: `~/Library/Application Support/`, Windows: `%APPDATA%\`, Linux: `~/.config/`), and you can uninstall the old version afterwards.

### 版本变更 / What's Changed

#### 新增功能 / New Features

- 播放页新增下载按钮，可选最高画质、2160p~360p 或仅音频（M4A / MP3）下载，并在面板中查看进度、暂停、继续或删除。
  The player page now has a download button for the highest quality, 2160p–360p, or audio-only (M4A / MP3) downloads, with progress, pause, resume, and delete controls in the panel.
- 首次下载会从上游自动下载并按 SHA-256 校验 yt-dlp 和 FFmpeg（约 100~230 MB），yt-dlp 自动跟随最新版，FFmpeg 可在设置中重新安装。
  The first download fetches and SHA-256-verifies yt-dlp and FFmpeg from upstream (about 100–230 MB); yt-dlp then follows the latest release automatically, while FFmpeg can be reinstalled in Settings.
- 主界面顶栏新增常驻下载按钮，显示总进度和进行中数量，点击打开下载管理，完成或失败时发系统通知。
  A permanent download button in the main header shows overall progress and the number of active downloads, opens the download manager, and sends a system notification when a download finishes or fails.
- 下载使用客户端代理，遇到"确认你不是机器人"时自动重试两次，退出前确认并暂停任务，下次可以继续。
  Downloads use the app's proxy settings, retry twice on YouTube's "confirm you're not a robot" check, and ask before quitting with active downloads so they pause and can resume next time.
- 下载管理弹窗支持暂停、继续、取消、重试，已下载视频可按标题或频道搜索、按视频 / 音频筛选、排序及全部删除，断网时可离线观看。
  The Downloads dialog can pause, resume, cancel, and retry tasks; downloaded videos can be searched by title or channel, filtered by video or audio, sorted, deleted all at once, and watched offline.
- 已下载视频可在播放页离线播放，支持固定、小窗、悬浮窗、窗口模式切换，并记住进度和使用与 YouTube 一致的快捷键。
  Downloaded videos play from local files on the player page with pin, mini window, floating window, and window-mode switching, plus saved progress and YouTube-compatible shortcuts.
- 设置新增"下载"分组，可设置保存位置、默认画质、同时下载数、完成通知和下载时使用登录信息，并查看、更新组件。
  A new Downloads settings section covers save location, default quality, simultaneous downloads, completion notifications, and using sign-in info for downloads, and shows and updates the components.
- 设置 → 下载 → 组件支持手动安装：可从发布页用浏览器下载组件 zip，再从本地文件安装并按 SHA-256 校验。
  Settings → Downloads → Components now supports manual install: download a component zip from its release page in a browser, then install it from a local file with SHA-256 verification.

#### 变更 / Changes

- 去掉顶栏单独的更新按钮，增量包就绪后在设置按钮显示小红点，并弹出可重启的"新版本已就绪"提示。
  The header's standalone update button is removed; when an incremental update is ready, a red dot appears on the Settings button and a prompt offers to restart and apply the new version.
- 设置"关于"的"检查更新""立即重启"按钮移到顶部 YouTube Desktop 卡片右侧，更新状态显示在版本号下方。
  The "Check for updates" and "Restart now" buttons in Settings → About moved to the right of the top YouTube Desktop card, with update status shown below the version number.
- 设置"关于"卡片里的版本号旁边新增 GitHub 链接，点击后用浏览器打开项目仓库。
  A GitHub link now sits next to the version number in the Settings → About card and opens the project repository in your browser.
- 设置"下载"里保存位置的"恢复默认"按钮移到"打开"按钮左边。
  In Settings → Downloads, the save location's "Restore default" button now sits to the left of the "Open" button.
- 设置"网络"里修改代理选项或地址后，在点击"应用"前"应用"按钮会高亮为主按钮。
  In Settings → Network, after changing the proxy option or address, the "Apply" button is highlighted as the primary button until clicked.
- 主界面启动页的 logo 从 220px 缩小到 160px。
  The main window's splash logo is reduced from 220px to 160px.
- 连接 YouTube 的超时从 20 秒缩短为 10 秒，无响应时更快显示网络错误页。
  The YouTube connection timeout has been shortened from 20 to 10 seconds, so the network error page shows sooner when YouTube doesn't respond.

#### Bug 修复 / Bug Fixes

- 网络错误页上，主界面顶栏按钮获得焦点（如关闭弹窗后）时不再出现蓝色描边。
  On the network error page, header buttons no longer show a blue focus outline when they receive focus, such as after a dialog closes.
- 修复 macOS 展开左侧菜单后"我""订阅""更多"等分组标题被右移、截断的问题，现与网页端一样左对齐。
  On macOS, expanded left-menu section titles such as "You", "Subscriptions", and "More" are no longer shifted right and truncated, and now align left like on the web.
- 修复新版 YouTube 左侧菜单收起后图标间距过小的问题，加大上下间距；旧版菜单保持原样。
  Collapsed left-menu icons in the new YouTube layout now have more vertical spacing, while the old icon-plus-label layout is unchanged.
- 修复 Shorts 页打开评论后"在播放页中打开"按钮遮挡关闭按钮的问题，面板打开时改为仅显示图标并移到右侧。
  On Shorts, the "Open in player page" button no longer covers the close button when comments are open; with a panel open it shows only an icon and moves to the right.
- 修复首页"重大新闻"等视频栏目未跟随窗口宽度调整列数的问题，现与推荐视频一样为 3 / 4 / 5 列。
  Home shelves such as "Breaking news" now follow the window-width-based 3 / 4 / 5-column layout like recommended videos instead of staying at 3 columns.
- 修复无网时切换主题或语言不生效的问题，网络错误页会立即重新加载并应用新设置。
  Changing the theme or language while offline now takes effect: the network error page reloads immediately with the new settings instead of staying unchanged.
- 修复 Windows 下载 FFmpeg 到 99% 失败后需重下整包的问题，组件下载改为支持断点续传和自动重试，超时按连续 60 秒无数据计算。
  Windows FFmpeg downloads no longer restart from zero after failing at 99%: component downloads now resume, retry automatically, and time out after 60 seconds with no data.
- 修复 Windows 下载组件到 100% 后因文件被占用导致安装失败并重下整包的问题，现在会自动重试目录改名和删除。
  On Windows, a component download that reached 100% no longer re-downloads when a busy executable blocks installation; directory renames and deletions are now retried automatically.
- 组件下载失败时，设置和画质弹层会显示具体原因（如 HTTP 状态、超时、校验失败）及已保留的可续传进度。
  When a component download fails, Settings and the quality popup now show the specific reason (such as HTTP status, timeout, or verification failure) and how much progress was kept for resuming.

遇到问题请到 [Issues](https://github.com/CN-Tower/youtube-desktop/issues) 反馈。
If you run into problems, please report them on [Issues](https://github.com/CN-Tower/youtube-desktop/issues).


## YouTube Desktop v1.0.1

YouTube Desktop 是仿 B 站客户端的 YouTube 第三方桌面客户端，直接加载 YouTube 官方网页，在上面补齐桌面应用的体验。

### 主要功能

- **浏览和播放分开**：点开视频进入独立的播放页，主界面不会播放悬停预览。
- **两种窗口模式**：单窗口模式下，播放页铺满主窗口，回到主界面后缩成右下角的悬浮窗继续播放；多窗口模式下，播放窗口独立。切换模式时保留播放进度。
- **播放体验**：播放页可以置顶、缩成锁定比例的小窗；支持剧场模式和右下角小播放器。
- **屏蔽广告**：默认不播放视频广告，隐藏首页、搜索、推荐里的广告卡片，可以在"设置 → 通用"关闭。
- **账号登录**：可以在客户端内登录。被 Google 拒绝时，可以改用本机的 Chrome、Edge 等浏览器登录，或者导入 Cookie。
- **个性化**：主题（主界面和播放页可以分别设置）、简体中文 / 繁體中文 / English、50% 到 200% 窗口缩放、网络代理。
- **首页与导航**：首页视频列表按窗口宽度显示 3 / 4 / 5 列；顶栏提供后退、前进、刷新、设置和主题切换。
- **系统集成**：原生标题栏、托盘、开机自启、快捷键（含隐藏所有窗口的老板键、最大化 / 还原窗口的 <kbd>G</kbd>）；新版本在后台下载，重启后生效。
- **内置浏览器**：站外链接在客户端内打开。

### 下载

| 平台 | 文件 |
| --- | --- |
| macOS（Apple 芯片） | [YouTubeDesktop-macos-v1.0.1-arm64.dmg](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.1/YouTubeDesktop-macos-v1.0.1-arm64.dmg) |
| macOS（Intel 芯片） | [YouTubeDesktop-macos-v1.0.1-x64.dmg](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.1/YouTubeDesktop-macos-v1.0.1-x64.dmg) |
| macOS（两种芯片通用，体积约为两倍） | [YouTubeDesktop-macos-v1.0.1-universal.dmg](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.1/YouTubeDesktop-macos-v1.0.1-universal.dmg) |
| Windows（x64） | [YouTubeDesktop-windows-v1.0.1-x64.exe](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.1/YouTubeDesktop-windows-v1.0.1-x64.exe) |
| Windows（ARM） | [YouTubeDesktop-windows-v1.0.1-arm64.exe](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.1/YouTubeDesktop-windows-v1.0.1-arm64.exe) |
| Linux（x64，AppImage） | [YouTubeDesktop-linux-v1.0.1-x86_64.AppImage](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.1/YouTubeDesktop-linux-v1.0.1-x86_64.AppImage) |
| Linux（x64，deb） | [YouTubeDesktop-linux-v1.0.1-amd64.deb](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.1/YouTubeDesktop-linux-v1.0.1-amd64.deb) |
| Linux（arm64，AppImage） | [YouTubeDesktop-linux-v1.0.1-arm64.AppImage](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.1/YouTubeDesktop-linux-v1.0.1-arm64.AppImage) |
| Linux（arm64，deb） | [YouTubeDesktop-linux-v1.0.1-arm64.deb](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.1/YouTubeDesktop-linux-v1.0.1-arm64.deb) |

### 使用前须知

- 安装包没有签名。macOS 提示"已损坏"时，在终端执行 `xattr -dr com.apple.quarantine "/Applications/YouTube Desktop.app"`；Windows 出现 SmartScreen 提示时，点"更多信息 → 仍要运行"。
- macOS、Windows 和 Linux x64 已测试；Linux arm64 未实机测试。
- 本版本新增的屏蔽广告、老板键和 <kbd>G</kbd> 快捷键只在 macOS 上实测，Windows、Linux 未实测。
- 客户端会上报匿名使用统计，比如启动次数、打开播放页的次数，不包含视频、网址、搜索词和账号信息。目前没有关闭开关。
- 默认屏蔽广告：不播放视频广告，隐藏首页、搜索、推荐里的广告卡片，可以在"设置 → 通用"关闭。YouTube 插在视频流里的广告目前屏蔽不了；YouTube 检测到广告屏蔽后可能限制播放，遇到无法播放或一直加载时可以关闭。本项目与 YouTube、Google 没有关联。
- 老板键默认 <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd>（macOS 上是 Control 键），在其它应用里也生效，客户端运行期间会占用这个组合键；可以在"设置 → 快捷键"关闭或者换成别的组合键。
- **从 v0.1.x 升级**：应用名、包名和 `appId` 都已变更，系统会把它当成新应用；请先退出旧版再安装。旧版的设置、登录状态和窗口布局不会自动迁移，需要时把旧数据目录 `Tube Desktop` 改名为 `YouTube Desktop`（macOS 在 `~/Library/Application Support/`，Windows 在 `%APPDATA%\`，Linux 在 `~/.config/`），装完可以卸载旧版。

### 版本变更

#### 新增功能

- 屏蔽广告，默认打开：播放器拿到的数据里删掉视频广告（前贴片、中插），首页、搜索、推荐栏里的广告卡片和商品栏隐藏，广告展示上报请求被拦下。可以在"设置 → 通用 → 广告"关闭，切换后页面自动重新加载，播放页从原进度继续。YouTube 插在视频流里的广告目前屏蔽不了；YouTube 检测到后可能限制播放，遇到无法播放或一直加载时可以关闭
- 老板键 <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd>（全局快捷键，macOS 上是 Control 键）：隐藏当前显示着的所有窗口，再按一次恢复。隐藏时正在播放的视频（播放页、主界面的 Shorts）暂停，显示后继续，自己暂停的保持暂停；隐藏期间从托盘、Dock、任务栏把窗口叫回来也会恢复其余窗口并继续播放。macOS 用系统的"隐藏应用"，全屏窗口也能隐藏；最小化的窗口保持最小化。可以在"设置 → 快捷键 → 全局"关闭老板键，或点"修改"后按下新的组合键：组合键要带 Ctrl / Alt / ⌘（Win）中的一个，不能和客户端自己的快捷键、复制粘贴等常用快捷键重复，被其它应用占用时提示换一个；连按时每次按下都立即隐藏或显示
- 快捷键 <kbd>G</kbd> 最大化 / 还原窗口：主界面、播放页、内置浏览器（header 和网页）里按 <kbd>G</kbd>，所在窗口最大化，再按一次还原；单窗口模式下作用于主窗口（焦点在右下角悬浮窗里也是）。播放页小窗、全屏时不生效，输入框里不生效，长按只切换一次。"设置 → 快捷键"里列出了这个快捷键

遇到问题请到 [Issues](https://github.com/CN-Tower/youtube-desktop/issues) 反馈。


## YouTube Desktop v1.0.0

YouTube Desktop 是仿 B 站客户端的 YouTube 第三方桌面客户端，直接加载 YouTube 官方网页，在上面补齐桌面应用的体验。

### 主要功能

- **浏览和播放分开**：点开视频进入独立的播放页，主界面不会播放悬停预览。
- **两种窗口模式**：单窗口模式下，播放页铺满主窗口，回到主界面后缩成右下角的悬浮窗继续播放；多窗口模式下，播放窗口独立。切换模式时保留播放进度。
- **播放体验**：播放页可以置顶、缩成锁定比例的小窗；支持剧场模式和右下角小播放器。
- **账号登录**：可以在客户端内登录。被 Google 拒绝时，可以改用本机的 Chrome、Edge 等浏览器登录，或者导入 Cookie。
- **个性化**：主题（主界面和播放页可以分别设置）、简体中文 / 繁體中文 / English、50% 到 200% 窗口缩放、网络代理。
- **首页与导航**：首页视频列表按窗口宽度显示 3 / 4 / 5 列；顶栏提供后退、前进、刷新、设置和主题切换。
- **系统集成**：原生标题栏、托盘、开机自启、快捷键；新版本在后台下载，重启后生效。
- **内置浏览器**：站外链接在客户端内打开。

### 下载

| 平台 | 文件 |
| --- | --- |
| macOS（Apple 芯片） | [YouTubeDesktop-macos-v1.0.0-arm64.dmg](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.0/YouTubeDesktop-macos-v1.0.0-arm64.dmg) |
| macOS（Intel 芯片） | [YouTubeDesktop-macos-v1.0.0-x64.dmg](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.0/YouTubeDesktop-macos-v1.0.0-x64.dmg) |
| macOS（两种芯片通用，体积约为两倍） | [YouTubeDesktop-macos-v1.0.0-universal.dmg](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.0/YouTubeDesktop-macos-v1.0.0-universal.dmg) |
| Windows（x64） | [YouTubeDesktop-windows-v1.0.0-x64.exe](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.0/YouTubeDesktop-windows-v1.0.0-x64.exe) |
| Windows（ARM） | [YouTubeDesktop-windows-v1.0.0-arm64.exe](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.0/YouTubeDesktop-windows-v1.0.0-arm64.exe) |
| Linux（x64，AppImage） | [YouTubeDesktop-linux-v1.0.0-x86_64.AppImage](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.0/YouTubeDesktop-linux-v1.0.0-x86_64.AppImage) |
| Linux（x64，deb） | [YouTubeDesktop-linux-v1.0.0-amd64.deb](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.0/YouTubeDesktop-linux-v1.0.0-amd64.deb) |
| Linux（arm64，AppImage） | [YouTubeDesktop-linux-v1.0.0-arm64.AppImage](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.0/YouTubeDesktop-linux-v1.0.0-arm64.AppImage) |
| Linux（arm64，deb） | [YouTubeDesktop-linux-v1.0.0-arm64.deb](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.0/YouTubeDesktop-linux-v1.0.0-arm64.deb) |

### 使用前须知

- 安装包没有签名。macOS 提示"已损坏"时，在终端执行 `xattr -dr com.apple.quarantine "/Applications/YouTube Desktop.app"`；Windows 出现 SmartScreen 提示时，点"更多信息 → 仍要运行"。
- macOS、Windows 和 Linux x64 已测试；Linux arm64 未实机测试。
- 客户端会上报匿名使用统计，比如启动次数、打开播放页的次数，不包含视频、网址、搜索词和账号信息。目前没有关闭开关。
- 不去广告。本项目与 YouTube、Google 没有关联。
- **从 v0.1.x 升级**：应用名、包名和 `appId` 都已变更，系统会把它当成新应用；请先退出旧版再安装。旧版的设置、登录状态和窗口布局不会自动迁移，需要时把旧数据目录 `Tube Desktop` 改名为 `YouTube Desktop`（macOS 在 `~/Library/Application Support/`，Windows 在 `%APPDATA%\`，Linux 在 `~/.config/`），装完可以卸载旧版。

### 版本变更

#### 新增功能

- 网络错误页点"打开网络设置"时预设选中"自定义"代理：只切换设置里的选项，填入地址并点"应用"后才保存

#### 变更

- 产品名从 Tube Desktop 改为 YouTube Desktop：窗口标题、应用菜单、安装包文件名、应用数据目录和下载文件名更新
- 内部标识从 `tube-desktop` 改为 `youtube-desktop`：`package.json` 包名、Linux 桌面文件名、`appId`、更新缓存目录和统计用虚构域名更新
- 旧版本的发布说明、安装包文件名和下载链接保留原名

遇到问题请到 [Issues](https://github.com/CN-Tower/youtube-desktop/issues) 反馈。


## Tube Desktop v0.1.3

Tube Desktop 是仿 B 站客户端的 YouTube 第三方桌面客户端，直接加载 YouTube 官方网页，在上面补齐桌面应用的体验。

### 主要功能

- **浏览和播放分开**：点开视频进入独立的播放页，主界面不会播放悬停预览。
- **两种窗口模式**：单窗口模式下，播放页铺满主窗口，回到主界面后缩成右下角的悬浮窗继续播放；多窗口模式下，播放窗口独立。切换模式时保留播放进度。
- **固定与小窗播放**：播放页可以置顶，也可以缩成锁定比例的置顶小窗。
- **账号登录**：可以在客户端内登录。被 Google 拒绝时，可以改用本机的 Chrome、Edge 等浏览器登录，或者导入 Cookie。
- **个性化**：主题（主界面和播放页可以分别设置）、简体中文 / 繁體中文 / English、50% 到 200% 窗口缩放、网络代理。
- **系统集成**：原生标题栏、托盘、开机自启、快捷键；新版本在后台下载，重启后生效。
- **内置浏览器**：站外链接在客户端内打开。

### 下载

| 平台 | 文件 |
| --- | --- |
| macOS（Apple 芯片） | [TubeDesktop-macos-v0.1.3-arm64.dmg](https://github.com/CN-Tower/youtube-desktop/releases/download/v0.1.3/TubeDesktop-macos-v0.1.3-arm64.dmg) |
| macOS（Intel 芯片） | [TubeDesktop-macos-v0.1.3-x64.dmg](https://github.com/CN-Tower/youtube-desktop/releases/download/v0.1.3/TubeDesktop-macos-v0.1.3-x64.dmg) |
| macOS（两种芯片通用，体积约为两倍） | [TubeDesktop-macos-v0.1.3-universal.dmg](https://github.com/CN-Tower/youtube-desktop/releases/download/v0.1.3/TubeDesktop-macos-v0.1.3-universal.dmg) |
| Windows（x64） | [TubeDesktop-windows-v0.1.3-x64.exe](https://github.com/CN-Tower/youtube-desktop/releases/download/v0.1.3/TubeDesktop-windows-v0.1.3-x64.exe) |
| Windows（ARM） | [TubeDesktop-windows-v0.1.3-arm64.exe](https://github.com/CN-Tower/youtube-desktop/releases/download/v0.1.3/TubeDesktop-windows-v0.1.3-arm64.exe) |
| Windows（x64 和 ARM 通用，体积约为两倍） | [TubeDesktop-windows-v0.1.3.exe](https://github.com/CN-Tower/youtube-desktop/releases/download/v0.1.3/TubeDesktop-windows-v0.1.3.exe) |
| Linux（x64，AppImage） | [TubeDesktop-linux-v0.1.3-x86_64.AppImage](https://github.com/CN-Tower/youtube-desktop/releases/download/v0.1.3/TubeDesktop-linux-v0.1.3-x86_64.AppImage) |
| Linux（x64，deb） | [TubeDesktop-linux-v0.1.3-amd64.deb](https://github.com/CN-Tower/youtube-desktop/releases/download/v0.1.3/TubeDesktop-linux-v0.1.3-amd64.deb) |
| Linux（arm64，AppImage） | [TubeDesktop-linux-v0.1.3-arm64.AppImage](https://github.com/CN-Tower/youtube-desktop/releases/download/v0.1.3/TubeDesktop-linux-v0.1.3-arm64.AppImage) |
| Linux（arm64，deb） | [TubeDesktop-linux-v0.1.3-arm64.deb](https://github.com/CN-Tower/youtube-desktop/releases/download/v0.1.3/TubeDesktop-linux-v0.1.3-arm64.deb) |

### 使用前须知

- 安装包没有签名。macOS 提示"已损坏"时，在终端执行 `xattr -dr com.apple.quarantine "/Applications/Tube Desktop.app"`；Windows 出现 SmartScreen 提示时，点"更多信息 → 仍要运行"。
- 这个版本只在 macOS 上测试过，Windows 和 Linux 还没有实机测试。
- 客户端会上报匿名使用统计，比如启动次数、打开播放页的次数，不包含视频、网址、搜索词和账号信息。目前没有关闭开关。
- 不去广告，不提供下载。本项目与 YouTube、Google 没有关联。

### 版本变更

#### 默认行为

- 新用户默认在关闭主窗口时隐藏到托盘（macOS / Windows / Linux 一致），已有用户的设置保持不变，仍可在设置中改为退出客户端

#### Bug 修复

- 启动后托盘没有图标：macOS / Windows / Linux 启动时就创建并常驻托盘图标，不再等关闭主窗口隐藏到托盘时才出现；创建失败时不会隐藏窗口，避免窗口找不到恢复入口
- 播放页切换到小窗或主界面悬浮窗后，页面 header 会先在小窗 / 悬浮窗里显示一会儿再消失：现在先让页面切到小窗 / 悬浮窗布局并渲染完成，再缩放窗口或视图
- 切换到小窗 / 悬浮窗的过程中，header 位置会先空出一块页面底色再消失：缩放期间让视频 cover 铺满播放器，缩放到目标尺寸后恢复原本的布局（悬浮窗里非 16:9 视频的黑边不变）
- 退出小窗时，窗口已经放大而页面还没切回正常布局，会先看到小播放器缩在窗口角落：退出时显示加载图并隐藏页面内容，窗口恢复尺寸并等页面按正常布局渲染完成后再显示
- 进入小窗或悬浮窗时，页面重排会短暂抖动：进入过渡期间显示加载图，等页面按目标尺寸渲染稳定后再收起
- 单窗口模式下主界面悬浮窗的默认位置偏右，会挡住右下角悬浮按钮：默认位置再向左让出页面滚动条的 16px

遇到问题请到 [Issues](https://github.com/CN-Tower/youtube-desktop/issues) 反馈。


## Tube Desktop v0.1.2

Tube Desktop 是仿 B 站客户端的 YouTube 第三方桌面客户端，直接加载 YouTube 官方网页，在上面补齐桌面应用的体验。

### 主要功能

- **浏览和播放分开**：点开视频进入独立的播放页，主界面不会播放悬停预览。
- **两种窗口模式**：单窗口模式下，播放页铺满主窗口，回到主界面后缩成右下角的悬浮窗继续播放；多窗口模式下，播放窗口独立。切换模式时保留播放进度。
- **固定与小窗播放**：播放页可以置顶，也可以缩成锁定比例的置顶小窗。
- **账号登录**：可以在客户端内登录。被 Google 拒绝时，可以改用本机的 Chrome、Edge 等浏览器登录，或者导入 Cookie。
- **个性化**：主题（主界面和播放页可以分别设置）、简体中文 / 繁體中文 / English、50% 到 200% 窗口缩放、网络代理。
- **系统集成**：原生标题栏、托盘、开机自启、快捷键；新版本在后台下载，重启后生效。
- **内置浏览器**：站外链接在客户端内打开。

### 下载

| 平台 | 文件 |
| --- | --- |
| macOS（Apple 芯片） | [TubeDesktop-macos-v0.1.2-arm64.dmg](https://github.com/CN-Tower/youtube-desktop/releases/download/v0.1.2/TubeDesktop-macos-v0.1.2-arm64.dmg) |
| macOS（Intel 芯片） | [TubeDesktop-macos-v0.1.2-x64.dmg](https://github.com/CN-Tower/youtube-desktop/releases/download/v0.1.2/TubeDesktop-macos-v0.1.2-x64.dmg) |
| macOS（两种芯片通用，体积约为两倍） | [TubeDesktop-macos-v0.1.2-universal.dmg](https://github.com/CN-Tower/youtube-desktop/releases/download/v0.1.2/TubeDesktop-macos-v0.1.2-universal.dmg) |
| Windows（x64） | [TubeDesktop-windows-v0.1.2-x64.exe](https://github.com/CN-Tower/youtube-desktop/releases/download/v0.1.2/TubeDesktop-windows-v0.1.2-x64.exe) |
| Windows（ARM） | [TubeDesktop-windows-v0.1.2-arm64.exe](https://github.com/CN-Tower/youtube-desktop/releases/download/v0.1.2/TubeDesktop-windows-v0.1.2-arm64.exe) |
| Windows（x64 和 ARM 通用，体积约为两倍） | [TubeDesktop-windows-v0.1.2.exe](https://github.com/CN-Tower/youtube-desktop/releases/download/v0.1.2/TubeDesktop-windows-v0.1.2.exe) |
| Linux（x64，AppImage） | [TubeDesktop-linux-v0.1.2-x86_64.AppImage](https://github.com/CN-Tower/youtube-desktop/releases/download/v0.1.2/TubeDesktop-linux-v0.1.2-x86_64.AppImage) |
| Linux（x64，deb） | [TubeDesktop-linux-v0.1.2-amd64.deb](https://github.com/CN-Tower/youtube-desktop/releases/download/v0.1.2/TubeDesktop-linux-v0.1.2-amd64.deb) |
| Linux（arm64，AppImage） | [TubeDesktop-linux-v0.1.2-arm64.AppImage](https://github.com/CN-Tower/youtube-desktop/releases/download/v0.1.2/TubeDesktop-linux-v0.1.2-arm64.AppImage) |
| Linux（arm64，deb） | [TubeDesktop-linux-v0.1.2-arm64.deb](https://github.com/CN-Tower/youtube-desktop/releases/download/v0.1.2/TubeDesktop-linux-v0.1.2-arm64.deb) |

### 使用前须知

- 安装包没有签名。macOS 提示"已损坏"时，在终端执行 `xattr -dr com.apple.quarantine "/Applications/Tube Desktop.app"`；Windows 出现 SmartScreen 提示时，点"更多信息 → 仍要运行"。
- 这个版本只在 macOS 上测试过，Windows 和 Linux 还没有实机测试。
- 客户端会上报匿名使用统计，比如启动次数、打开播放页的次数，不包含视频、网址、搜索词和账号信息。目前没有关闭开关。
- 不去广告，不提供下载。本项目与 YouTube、Google 没有关联。

### 版本变更

#### 新增功能

- 首页视频列表按窗口宽度显示 3 / 4 / 5 列：窗口宽度小于 1200px 显示 3 列，1200 ~ 1499px 显示 4 列，1500px 及以上显示 5 列；左侧菜单常驻展开时按内容区宽度（减去 240px）计算。首屏加载骨架也按同样的列数排版
- 播放页剧场模式：播放器铺满顶栏以下的整个窗口，标题、简介、评论向下滚动查看
- 播放页右下角小播放器：默认模式和剧场模式下，向下滚到播放器整块滚出窗口后，视频缩到右下角（"回到顶部"按钮上方）继续播放，滚回来恢复原位
- 播放页新增 <kbd>X</kbd> 快捷键切换剧场模式，和 YouTube 的 <kbd>T</kbd> 相同
- 主界面右下角"回到顶部"按钮上方新增刷新按钮：始终显示，页面加载中图标旋转，点击重新加载当前页面
- 主界面右下角"刷新""回到顶部"和播放页右下角"回到顶部"的图标从 20px 加大到 28px

#### Bug 修复

- 主界面和播放页的页面滚动条不再盖住 header：macOS / Windows / Linux 统一改为经典滚动条，轨道从 header 下沿开始（主界面 64px、播放页 48px），thumb 紧贴 header 下沿，不会再滚进 header 区域
- Windows 主界面启动或刷新时，YouTube 加载中的骨架 header 超出窗口宽度，右侧占位圆点盖在窗口三键上；macOS 上同一问题让占位圆点超出窗口右边缘

遇到问题请到 [Issues](https://github.com/CN-Tower/youtube-desktop/issues) 反馈。


## Tube Desktop v0.1.1

Tube Desktop 是仿 B 站客户端的 YouTube 第三方桌面客户端，直接加载 YouTube 官方网页，在上面补齐桌面应用的体验。

### 主要功能

- **浏览和播放分开**：点开视频进入独立的播放页，主界面不会播放悬停预览。
- **两种窗口模式**：单窗口模式下，播放页铺满主窗口，回到主界面后缩成右下角的悬浮窗继续播放；多窗口模式下，播放窗口独立。切换模式时保留播放进度。
- **固定与小窗播放**：播放页可以置顶，也可以缩成锁定比例的置顶小窗。
- **账号登录**：可以在客户端内登录。被 Google 拒绝时，可以改用本机的 Chrome、Edge 等浏览器登录，或者导入 Cookie。
- **个性化**：主题（主界面和播放页可以分别设置）、简体中文 / 繁體中文 / English、50% 到 200% 窗口缩放、网络代理。
- **系统集成**：原生标题栏、托盘、开机自启、快捷键；新版本在后台下载，重启后生效。
- **内置浏览器**：站外链接在客户端内打开。

### 下载

| 平台 | 文件 |
| --- | --- |
| macOS（Apple 芯片） | [TubeDesktop-macos-v0.1.1-arm64.dmg](https://github.com/CN-Tower/youtube-desktop/releases/download/v0.1.1/TubeDesktop-macos-v0.1.1-arm64.dmg) |
| macOS（Intel 芯片） | [TubeDesktop-macos-v0.1.1-x64.dmg](https://github.com/CN-Tower/youtube-desktop/releases/download/v0.1.1/TubeDesktop-macos-v0.1.1-x64.dmg) |
| macOS（两种芯片通用，体积约为两倍） | [TubeDesktop-macos-v0.1.1-universal.dmg](https://github.com/CN-Tower/youtube-desktop/releases/download/v0.1.1/TubeDesktop-macos-v0.1.1-universal.dmg) |
| Windows（x64） | [TubeDesktop-windows-v0.1.1-x64.exe](https://github.com/CN-Tower/youtube-desktop/releases/download/v0.1.1/TubeDesktop-windows-v0.1.1-x64.exe) |
| Windows（ARM） | [TubeDesktop-windows-v0.1.1-arm64.exe](https://github.com/CN-Tower/youtube-desktop/releases/download/v0.1.1/TubeDesktop-windows-v0.1.1-arm64.exe) |
| Windows（x64 和 ARM 通用，体积约为两倍） | [TubeDesktop-windows-v0.1.1.exe](https://github.com/CN-Tower/youtube-desktop/releases/download/v0.1.1/TubeDesktop-windows-v0.1.1.exe) |
| Linux（x64，AppImage） | [TubeDesktop-linux-v0.1.1-x86_64.AppImage](https://github.com/CN-Tower/youtube-desktop/releases/download/v0.1.1/TubeDesktop-linux-v0.1.1-x86_64.AppImage) |
| Linux（x64，deb） | [TubeDesktop-linux-v0.1.1-amd64.deb](https://github.com/CN-Tower/youtube-desktop/releases/download/v0.1.1/TubeDesktop-linux-v0.1.1-amd64.deb) |
| Linux（arm64，AppImage） | [TubeDesktop-linux-v0.1.1-arm64.AppImage](https://github.com/CN-Tower/youtube-desktop/releases/download/v0.1.1/TubeDesktop-linux-v0.1.1-arm64.AppImage) |
| Linux（arm64，deb） | [TubeDesktop-linux-v0.1.1-arm64.deb](https://github.com/CN-Tower/youtube-desktop/releases/download/v0.1.1/TubeDesktop-linux-v0.1.1-arm64.deb) |

### 使用前须知

- 安装包没有签名。macOS 提示"已损坏"时，在终端执行 `xattr -dr com.apple.quarantine "/Applications/Tube Desktop.app"`；Windows 出现 SmartScreen 提示时，点"更多信息 → 仍要运行"。
- 这个版本只在 macOS 上测试过，Windows 和 Linux 还没有实机测试。
- 客户端会上报匿名使用统计，比如启动次数、打开播放页的次数，不包含视频、网址、搜索词和账号信息。目前没有关闭开关。
- 不去广告，不提供下载。本项目与 YouTube、Google 没有关联。

### 版本变更
- 修复一些样式和体验问题

遇到问题请到 [Issues](https://github.com/CN-Tower/youtube-desktop/issues) 反馈。
