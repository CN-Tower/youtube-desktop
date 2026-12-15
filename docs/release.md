# RELEASE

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
