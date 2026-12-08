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
