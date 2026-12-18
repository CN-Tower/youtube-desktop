# RELEASE

## YouTube Desktop v1.0.2

YouTube Desktop 是仿 B 站客户端的 YouTube 第三方桌面客户端，直接加载 YouTube 官方网页，在上面补齐桌面应用的体验。

### 主要功能

- **浏览和播放分开**：点开视频进入独立的播放页，主界面不会播放悬停预览。
- **两种窗口模式**：单窗口模式下，播放页铺满主窗口，回到主界面后缩成右下角的悬浮窗继续播放；多窗口模式下，播放窗口独立。切换模式时保留播放进度。
- **播放体验**：播放页可以置顶、缩成锁定比例的小窗；支持剧场模式和右下角小播放器。
- **下载视频**：播放页顶栏可选画质下载视频（最高画质、2160p ~ 360p、仅音频 M4A / MP3），下载中的任务可以暂停、继续和取消；主界面提供下载管理，已下载的视频可以在客户端里播放，断网时也能观看。
- **屏蔽广告**：默认不播放视频广告，隐藏首页、搜索、推荐里的广告卡片，可以在"设置 → 通用"关闭。
- **账号登录**：可以在客户端内登录。被 Google 拒绝时，可以改用本机的 Chrome、Edge 等浏览器登录，或者导入 Cookie。
- **个性化**：主题（主界面和播放页可以分别设置）、简体中文 / 繁體中文 / English、50% 到 200% 窗口缩放、网络代理。
- **首页与导航**：首页视频列表按窗口宽度显示 3 / 4 / 5 列；顶栏提供后退、前进、刷新、设置和主题切换。
- **系统集成**：原生标题栏、托盘、开机自启、快捷键（含隐藏所有窗口的老板键、最大化 / 还原窗口的 <kbd>G</kbd>）；新版本在后台下载，重启后生效。
- **内置浏览器**：站外链接在客户端内打开。

### 下载

| 平台 | 文件 |
| --- | --- |
| macOS（Apple 芯片） | [YouTubeDesktop-macos-v1.0.2-arm64.dmg](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.2/YouTubeDesktop-macos-v1.0.2-arm64.dmg) |
| macOS（Intel 芯片） | [YouTubeDesktop-macos-v1.0.2-x64.dmg](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.2/YouTubeDesktop-macos-v1.0.2-x64.dmg) |
| macOS（两种芯片通用，体积约为两倍） | [YouTubeDesktop-macos-v1.0.2-universal.dmg](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.2/YouTubeDesktop-macos-v1.0.2-universal.dmg) |
| Windows（x64） | [YouTubeDesktop-windows-v1.0.2-x64.exe](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.2/YouTubeDesktop-windows-v1.0.2-x64.exe) |
| Windows（ARM） | [YouTubeDesktop-windows-v1.0.2-arm64.exe](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.2/YouTubeDesktop-windows-v1.0.2-arm64.exe) |
| Linux（x64，AppImage） | [YouTubeDesktop-linux-v1.0.2-x86_64.AppImage](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.2/YouTubeDesktop-linux-v1.0.2-x86_64.AppImage) |
| Linux（x64，deb） | [YouTubeDesktop-linux-v1.0.2-amd64.deb](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.2/YouTubeDesktop-linux-v1.0.2-amd64.deb) |
| Linux（arm64，AppImage） | [YouTubeDesktop-linux-v1.0.2-arm64.AppImage](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.2/YouTubeDesktop-linux-v1.0.2-arm64.AppImage) |
| Linux（arm64，deb） | [YouTubeDesktop-linux-v1.0.2-arm64.deb](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.2/YouTubeDesktop-linux-v1.0.2-arm64.deb) |

### 使用前须知

- 安装包没有签名。macOS 提示"已损坏"时，在终端执行 `xattr -dr com.apple.quarantine "/Applications/YouTube Desktop.app"`；Windows 出现 SmartScreen 提示时，点"更多信息 → 仍要运行"。
- macOS、Windows 和 Linux x64 已测试；Linux arm64 未实机测试。
- 本版本新增的下载功能只在 macOS 上实测，Windows、Linux 未实测。
- 客户端会上报匿名使用统计，比如启动次数、打开播放页的次数，不包含视频、网址、搜索词和账号信息。目前没有关闭开关。
- 默认屏蔽广告：不播放视频广告，隐藏首页、搜索、推荐里的广告卡片，可以在"设置 → 通用"关闭。YouTube 插在视频流里的广告目前屏蔽不了；YouTube 检测到广告屏蔽后可能限制播放，遇到无法播放或一直加载时可以关闭。本项目与 YouTube、Google 没有关联。
- 老板键默认 <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd>（macOS 上是 Control 键），在其它应用里也生效，客户端运行期间会占用这个组合键；可以在"设置 → 快捷键"关闭或者换成别的组合键。
- 下载功能首次使用需要从上游下载 yt-dlp 和 FFmpeg（约 100~230 MB，视平台而定，需要联网）。组件是独立的开源程序（yt-dlp GPLv3+、FFmpeg GPL），按上游发布的 SHA-256 校验，不打包在安装包里，也不经过本项目的服务器。下载中断会自动重试并从断点续传；一直失败时可以在"设置 → 下载 → 组件"里手动下载组件 zip，再从本地文件安装。请只下载你有权保存的内容，不支持直播、付费和 DRM 内容，也不支持播放列表批量下载。
- 下载时使用登录信息默认关闭；开启后可以下载有年龄限制、会员专享的视频，但可能导致 Google 账号被限制。
- **从 v0.1.x 升级**：应用名、包名和 `appId` 都已变更，系统会把它当成新应用；请先退出旧版再安装。旧版的设置、登录状态和窗口布局不会自动迁移，需要时把旧数据目录 `Tube Desktop` 改名为 `YouTube Desktop`（macOS 在 `~/Library/Application Support/`，Windows 在 `%APPDATA%\`，Linux 在 `~/.config/`），装完可以卸载旧版。

### 版本变更

#### 新增功能

- 下载视频：播放页 header 右侧（固定按钮左边）新增下载按钮，点开后选画质（最高画质、2160p~360p、仅音频 M4A / MP3），各画质显示是否可用和大约体积，不等画质信息加载完也可以直接下载。1080p 及以下优先 H.264 + AAC 的 MP4；1440p 及以上是 VP9 / AV1，部分系统播放器放不了，在客户端里能正常播放。点"下载"后面板不关，正在下载和已下载都在左边显示封面、右边显示进度条：下载中可以暂停、继续或删除，已下载可以删除文件（确认后移到废纸篓）、再次下载或播放；面板右上角的"下载管理"打开下载管理
- 第一次下载时先安装下载组件 yt-dlp 和 FFmpeg（约 100~230 MB，视平台而定，Windows 最大；界面显示体积和进度）。组件直接从上游下载：yt-dlp 来自 GitHub，FFmpeg 在 macOS、Linux 来自 ffmpeg.martin-riedl.de、在 Windows 来自 GitHub，每个文件按上游发布的 SHA-256 校验。yt-dlp 之后在后台自动跟随上游最新版，不用等客户端发版；FFmpeg 不自动更新，可以在设置里重新安装。组件是独立程序，许可和来源写在"设置 → 下载 → 组件"里
- 主界面 header 主题按钮后面新增下载按钮（描边图标，一直显示）：点击打开下载管理，下载中时按钮上显示总进度和进行中的数量。下载完成或失败时发系统通知，点完成通知打开下载管理并定位到这一项
- 下载走客户端的代理设置；YouTube 要求"确认你不是机器人"时自动重试两次。有下载进行中时退出或重启客户端会先确认，退出后任务暂停，下次打开可以继续，已下载的部分不会丢
- 下载管理（主界面 header 的下载按钮，或 ⌘⇧J，Windows / Linux 为 Ctrl+Shift+J；也可以从画质弹层的"下载管理"、设置进入）：在主界面上以弹窗打开，YouTube 页面保持原样；"已下载"标题右侧的"全部删除"删掉当前列表里的全部视频（跟随搜索和筛选，先确认，文件移到废纸篓）；弹窗底部右侧的"下载设置"打开设置的"下载"分组。下载中的任务可以暂停、继续、取消、重试；已下载的视频按标题或频道搜索，按视频 / 音频筛选，按下载时间、播放时间、标题、大小、时长排序；卡片上显示画质、时长和播放进度。删除文件会移到废纸篓 / 回收站，可以恢复；"从列表中移除"只删记录、保留文件；文件被移走后显示"文件已移动或删除"，可以重新下载。断网时网络错误页上有"观看已下载的视频"，可以离线观看
- 播放已下载的视频：在播放页里播放本地文件，固定、小窗、悬浮窗、窗口模式切换照常可用，记住播放进度，看完后下次从头播放；快捷键和 YouTube 播放页一致（空格 / K 播放暂停、J / L 后退 / 前进 10 秒、← / → 5 秒、↑ / ↓ 音量、M 静音、F 全屏、0~9 跳转、< / > 倍速），视频铺满 header 以下；header 上同样是下载按钮，点开显示这条下载记录，"在线原视频"打开原视频
- 设置新增"下载"分组（在"账号"下面）：最上面"已下载"是已下载的视频条数和总大小（"下载管理"打开下载管理），然后是"下载设置"：保存位置（默认是系统"下载"文件夹里的 `youtube-desktop` 子目录，第一次下载时创建；可以打开、更改，改过之后可以恢复默认）、默认画质、同时下载数（1~3）、下载完成时通知、下载时使用登录信息（默认关闭，用于有年龄限制或会员专享的视频；开启可能导致 Google 账号被限制，开关下方常驻提示），组件版本、本地位置（点击打开）、下载地址、检查更新和重新安装
- 设置 → 下载 → 组件新增"手动下载"：可以打开发布页用浏览器自行下载组件 zip，再点"从本地文件安装…"选择下载好的文件，客户端按上游 SHA-256 校验后安装（macOS / Linux 的 FFmpeg 需同时选 `ffmpeg.zip` 和 `ffprobe.zip`）

#### 变更

- 新版本提示改到设置按钮上：去掉 header 里单独的更新按钮，增量包下载好后设置按钮右上角显示小红点，并在设置按钮下方自动弹出"新版本(vx)已就绪，重启生效"（带"取消""重启"）；点其它位置或按 Esc 关闭，之后只保留小红点。设置弹窗左侧的"关于"旁边也显示小红点
- 设置"关于"的"检查更新""立即重启"按钮移到顶部 YouTube Desktop 卡片右侧，更新状态显示在卡片里的版本号下面
- 设置"关于"卡片里的版本号旁边新增 GitHub 链接，点击在浏览器打开项目仓库
- 设置"下载"里保存位置的"恢复默认"按钮移到"打开"按钮左边
- 设置"网络"里改了代理选项或地址、还没点"应用"时，"应用"按钮变成主按钮（高亮），应用后恢复
- 主界面启动页的 logo 从 220px 缩到 160px
- 连接 YouTube 的超时从 20 秒缩短为 10 秒，无响应时更快显示网络错误页

#### Bug 修复

- 网络错误页上，主界面 header 的后退、刷新、设置、主题、下载按钮获得焦点（如关闭下载管理或设置后）时出现蓝色描边，现在不再显示
- macOS 上展开左侧菜单后，"我""订阅""更多"等分组标题被整体右移、文字被截断（YouTube 改版后分组标题和抽屉顶栏用了同一个 id），现在和网页端一样左对齐；YouTube 旧版菜单不受影响
- 新版 YouTube 左侧菜单收起后只显示图标，图标之间几乎没有间隔，加大上下间距；旧版（图标下带文字）保持原样
- 主界面 Shorts 页打开评论后，右上角的"在播放页中打开"挡住了评论面板的关闭按钮：评论、简介等面板打开时按钮只显示图标，移到面板右侧的空白里，鼠标悬停显示说明；按钮整体也往下挪了一些
- 首页的"重大新闻"等视频栏目没有跟随窗口宽度调整列数（推荐视频已是 3 / 4 / 5 列时栏目仍固定 3 列）：现在栏目的列数和推荐视频一致，展开后也按新列数换行；Shorts 栏不受影响
- 无网时（连不上 YouTube、显示网络错误页）切换主题、在设置里切换语言不生效、页面不刷新：主题改由页面加载时同步读取当前主题，不再用窗口创建时的旧值；设置变化时直接重新加载本地错误页（保留错误信息，新主题和语言马上生效），不再重新请求 YouTube 等最长 10s 超时；启动页期间切换会先刷新启动页再重新请求目标地址
- Windows 下载 FFmpeg 整包到 99% 失败后要重新下载整个文件：组件下载现在支持断点续传（失败、退出后保留已下载的部分，重试带 Range 继续），每个文件自动重试最多 4 次；下载超时从 30 分钟总时长改为连续 60 秒没有数据；连接被截断、收到的字节少于 Content-Length 时按网络中断处理而不是报 SHA-256 不通过；服务器不支持 Range 或上游文件在下载期间被替换时从头重下，不会拼出坏文件
- Windows 下载组件到 100% 后失败、重试又要重新下载：解压、自检通过后把版本目录改名时，刚运行过的 ffmpeg.exe / ffprobe.exe 会被短暂占用（EPERM，实测约 3 秒后释放），现在 Windows 上对目录改名、删除的 EPERM / EACCES / EBUSY 自动重试（最多约 11 秒）；配合保留 `.part` 和续传，不会再因为这一步失败重新下载
- 组件下载失败时，设置 → 下载 → 组件和播放页画质弹层会显示具体原因（哪类错误、组件和文件、例如 HTTP 状态 / 连接中断 / 超时 / 校验不通过）以及已保留可续传的进度，不再只有一句通用提示

遇到问题请到 [Issues](https://github.com/CN-Tower/youtube-desktop/issues) 反馈。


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
