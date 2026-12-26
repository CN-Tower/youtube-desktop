<div align="center">

<img src="build/logo.png" width="128" alt="YouTube Desktop" />

# YouTube Desktop

**把 YouTube 装进桌面：主界面专心逛，播放页独立看，小窗一直在。**

仿B站油管第三方桌面客户端，基于 Electron 构建

<p>
  <a href="https://github.com/CN-Tower/youtube-desktop/releases/latest"><img src="https://img.shields.io/github/package-json/v/CN-Tower/youtube-desktop?style=flat-square&color=ff0033&label=version" alt="版本" /></a>
  <a href="https://github.com/CN-Tower/youtube-desktop/releases"><img src="https://img.shields.io/github/downloads/CN-Tower/youtube-desktop/total?style=flat-square&color=2ea44f" alt="下载量" /></a>
  <a href="https://github.com/CN-Tower/youtube-desktop/stargazers"><img src="https://img.shields.io/github/stars/CN-Tower/youtube-desktop?style=flat-square&color=f5c518" alt="Stars" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue?style=flat-square" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/platform-macOS%20%7C%20Windows%20%7C%20Linux-lightgrey?style=flat-square" alt="平台" />
</p>
<p>
  <img src="https://img.shields.io/badge/Electron-45-47848F?style=flat-square&logo=electron&logoColor=white" alt="Electron 45" />
  <img src="https://img.shields.io/badge/TypeScript-6.0-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Vue-3.5-4FC08D?style=flat-square&logo=vuedotjs&logoColor=white" alt="Vue 3" />
  <img src="https://img.shields.io/badge/pnpm-10-F69220?style=flat-square&logo=pnpm&logoColor=white" alt="pnpm" />
</p>

<p>
  <a href="https://github.com/CN-Tower/youtube-desktop/releases/latest"><img src="https://img.shields.io/badge/macOS-%E4%B8%8B%E8%BD%BD-000000?style=for-the-badge&logo=apple&logoColor=white" alt="下载 macOS 版" /></a>
  <a href="https://github.com/CN-Tower/youtube-desktop/releases/latest"><img src="https://img.shields.io/badge/Windows-%E4%B8%8B%E8%BD%BD-0078D4?style=for-the-badge&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCI%2BPHBhdGggZmlsbD0iI2ZmZiIgZD0iTTAgMGgxMS40djExLjRIMHpNMTIuNiAwSDI0djExLjRIMTIuNnpNMCAxMi42aDExLjRWMjRIMHpNMTIuNiAxMi42SDI0VjI0SDEyLjZ6Ii8%2BPC9zdmc%2B" alt="下载 Windows 版" /></a>
  <a href="https://github.com/CN-Tower/youtube-desktop/releases/latest"><img src="https://img.shields.io/badge/Linux-%E4%B8%8B%E8%BD%BD-FCC624?style=for-the-badge&logo=linux&logoColor=black" alt="下载 Linux 版" /></a>
</p>

**简体中文** · [English](README_en-us.md) · [繁體中文](README_zh-tw.md)

[功能特性](#功能特性) · [下载安装](#下载安装) · [快捷键](#快捷键) · [常见问题](#常见问题) · [参与开发](#参与开发) · [路线图](#路线图)

<img src="docs/screenshots/tube-mac.png" alt="YouTube Desktop 在 macOS 上运行" />

</div>

---

## 简介

YouTube Desktop 直接加载 YouTube 官方网页，不替换播放器，不改动视频，也不调用 YouTube API。它在网页之上补齐了桌面应用该有的体验：

- **浏览和播放分开**：主界面只负责逛，点开视频就进入独立的播放页，主界面不会被悬停预览和自动播放打扰。
- **边看边逛**：回到主界面时，正在播放的视频自动缩成右下角的悬浮窗，继续播放。
- **置顶小窗**：一键把播放页缩成锁定比例的置顶小窗，写代码、开会时也能看。
- **像原生应用一样**：macOS 红绿灯、Windows 窗口按钮、可拖动的顶栏、托盘、开机自启、全套快捷键。

## 功能特性

### 窗口与界面

<img src="docs/screenshots/main.png" alt="YouTube Desktop 主界面" />

| | 功能 | 说明 |
| :---: | --- | --- |
| 🪟 | 原生标题栏 | macOS 保留红绿灯，YouTube 顶栏自动让位；Windows 和 Linux 自绘最小化、最大化、关闭按钮。顶栏空白处可以拖动窗口 |
| 🧭 | 顶栏导航按钮 | logo 右侧依次是后退、前进、刷新、设置、主题切换；有新版本时设置按钮带小红点。主界面右下角"回到顶部"上方还有一个常驻的刷新按钮 |
| 🎯 | 主界面不抢播放 | 点击视频在播放页打开；主界面不播放悬停预览和频道预告片。Shorts 例外，默认在主界面里刷，也可以一键放进播放页 |
| 🧩 | 首页多列网格 | 首页视频列表按窗口宽度显示 3 / 4 / 5 列，窗口越宽一行放越多；左侧菜单常驻展开时按内容区宽度计算。首页的"重大新闻"等视频栏目也按同样的列数显示 |
| 🔗 | 内置浏览器 | 站外链接在内置浏览器里打开，带后退、前进、刷新和"在默认浏览器打开" |
| 💾 | 记住窗口 | 各窗口的位置、尺寸和最大化状态都会记住，外接显示器拔掉后自动回到主屏 |

### 两种窗口模式

<div align="center">
<table>
  <tr>
    <td width="50%" align="center"><img src="docs/screenshots/player.png" alt="单窗口模式的播放页" /><br /><sub>单窗口模式：播放页铺满主窗口</sub></td>
    <td width="50%" align="center"><img src="docs/screenshots/multi-windows.png" alt="多窗口模式的主窗口和播放窗口" /><br /><sub>多窗口模式：播放窗口独立于主窗口</sub></td>
  </tr>
</table>
</div>

| 单窗口模式（默认） | 多窗口模式 |
| --- | --- |
| 播放页铺满主窗口，顶栏多一个"关闭当前页"按钮 | 主窗口和播放窗口相互独立，可以分屏摆放 |
| 回到主界面后，播放页缩成右下角 368×207 的悬浮窗继续播放，可以拖动位置 | 回到主界面只是把主窗口切到前面，播放窗口照常播放 |
| 小窗播放时，整个主窗口缩成小窗 | 小窗播放时，播放窗口缩成小窗；在小窗状态下关闭，下次打开仍是小窗 |

在设置里随时切换。正在播放的视频会按原来的进度在新模式里继续，暂停状态也会保留。

### 播放

- **固定（置顶）**：播放窗口保持在所有窗口之上。
- **小窗播放**：缩成置顶小窗，锁定视频宽高比，竖屏 Shorts 也适用；鼠标移入时显示标题栏。
- **剧场模式**：按 <kbd>X</kbd> 或 <kbd>T</kbd>，播放器铺满顶栏以下的整个窗口，标题和评论向下滚动查看。
- **右下角小播放器**：往下翻评论、推荐时，播放器滚出窗口后视频缩到右下角继续播放，滚回来恢复。
- **播放页内跳转**：推荐视频、播放列表、自动连播在当前播放页切换；点频道、话题等非视频页面会在主界面打开，播放不中断。
- **屏蔽广告**：默认不播放视频广告，并隐藏首页、搜索、推荐里的广告卡片；可以在 设置 → 通用 关闭。

### 下载视频

- **一键下载**：播放页顶栏的下载按钮选画质（最高画质、2160p ~ 360p、仅音频 M4A / MP3），默认 1080p，默认保存到系统"下载"文件夹里的 `youtube-desktop` 子目录（如 `~/Downloads/youtube-desktop`），可以在 设置 → 下载 里更改。1440p 及以上是 VP9 / AV1 编码，部分系统播放器打不开，在客户端里可以正常播放。
- **首次使用**：要先下载组件 yt-dlp 和 FFmpeg（约 100~230 MB，视平台而定：macOS arm64 约 113 MB，Windows x64 约 230 MB）。它们直接从上游下载（yt-dlp 来自 GitHub，FFmpeg 在 macOS、Linux 来自 [ffmpeg.martin-riedl.de](https://ffmpeg.martin-riedl.de)、在 Windows 来自 GitHub），按上游发布的 SHA-256 校验；之后 yt-dlp 在后台自动更新到上游最新版。它们是独立的开源程序（yt-dlp 可执行文件按 GPLv3+ 授权，FFmpeg 为 GPL），在运行时下载、通过命令行调用，不打包在安装包里，也不经过本项目的服务器。
- **组件下载**：组件下载中断后会自动重试并从断点续传（每个文件最多 4 次，重启客户端后也能接着下），不会从 0 重新下载；Windows 上组件目录被短暂占用时会等几秒自动重试。下载只在连续 60 秒收不到数据时才判定超时，不再限制总时长。仍然失败时，"设置 → 下载 → 组件"和播放页画质弹层会显示失败原因（例如连接中断、HTTP 状态、校验不通过）和已保留的进度；设置里的"手动下载"可以在浏览器打开发布页自己下载 zip，再用"从本地文件安装…"选择下载好的文件，客户端按上游 SHA-256 校验后安装。
- **下载管理**：点主界面顶栏的下载按钮，或按 <kbd>⌘</kbd>+<kbd>⇧</kbd>+<kbd>J</kbd>（Windows / Linux 为 <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>J</kbd>），在主界面上打开下载管理弹窗：下载中的任务可以暂停、继续、取消、重试，已下载的视频可以搜索、筛选、排序，删除的文件会移到废纸篓 / 回收站。下载进行中时，顶栏的下载按钮上显示总进度；播放页的下载弹层里也能暂停、继续、删除当前视频的下载。断网时网络错误页上有"观看已下载的视频"，可以离线观看。
- **在客户端里播放**：已下载的视频在播放页里播放，固定、小窗、悬浮窗照常可用，记住播放进度。
- **下载时使用登录信息**：默认关闭。开启后可以下载有年龄限制、会员专享的视频，但可能导致 Google 账号被临时或永久限制。
- 请只下载你有权保存的内容。不支持正在直播的视频、付费和 DRM 内容，也不支持播放列表批量下载。下载功能目前只在 macOS 上实测过。

### 个性化与系统集成

<img src="docs/screenshots/settings.png" alt="YouTube Desktop 客户端设置" />

- **主题**：主界面跟随系统、浅色或深色；播放页可以单独设置主题。
- **界面语言**：简体中文、繁體中文、English。首次启动时按系统语言选择，系统语言不在这三种里时用简体中文。切换后页面自动重新加载，不需要重启。
- **窗口缩放**：50% 到 200%，共十档，快捷键即时调整。
- **网络代理**：跟随系统、不使用代理、自定义（HTTP / HTTPS / SOCKS5）。连不上 YouTube 时显示网络错误页，可以直接在那里打开网络设置改代理（会预设选中"自定义"）。
- **系统集成**：开机自启；启动即显示托盘图标（macOS 菜单栏 / Windows 通知区域 / Linux 系统托盘），托盘菜单里可以刷新主界面、打开数据目录和日志目录、重启客户端；关闭主窗口时隐藏到托盘或退出客户端；老板键（默认 Ctrl+Shift+V，可自定义）一键隐藏所有窗口并暂停播放；遇到黑屏、闪烁可以禁用 GPU 加速。
- **更新**：新版本在后台下载，下载好后顶栏设置按钮出现小红点，并在按钮下方提示"新版本(vx)已就绪，重启生效"，重启客户端后生效，并提示"版本已更新到 vx"。主界面左下角显示当前版本号。

### 安全与隐私

- 网页运行在 `contextIsolation` 中，不向页面暴露任何 Node.js 或 Electron 接口。为避免部分 Windows 用户（尤其是装在 D 盘等非系统盘时）启动失败，客户端启动时带 `--no-sandbox`，不启用 Chromium 的系统级沙箱。
- 主进程按页面角色、frame 和来源地址校验每一次 IPC 调用；带地址的请求会重新分类，只接受 YouTube 视频地址。
- 只放行全屏、剪贴板写入和 DRM 三项网页权限，通知、定位、摄像头、麦克风一律拒绝。
- 设置、Cookie 和日志都只保存在本机。

## 下载安装

到 [Releases](https://github.com/CN-Tower/youtube-desktop/releases/latest) 下载对应平台的安装包，或直接下载当前版本 v1.0.5：

| 平台 | 安装包 | 状态 |
| --- | --- | --- |
| macOS 12 及以上（Apple 芯片） | [YouTubeDesktop-macos-v1.0.5-arm64.dmg](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.5/YouTubeDesktop-macos-v1.0.5-arm64.dmg) | ✅ 已测试 |
| macOS 12 及以上（Intel 芯片） | [YouTubeDesktop-macos-v1.0.5-x64.dmg](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.5/YouTubeDesktop-macos-v1.0.5-x64.dmg) | ✅ 已测试 |
| macOS 12 及以上（两种芯片通用，体积约为两倍） | [YouTubeDesktop-macos-v1.0.5-universal.dmg](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.5/YouTubeDesktop-macos-v1.0.5-universal.dmg) | ✅ 已测试 |
| Windows 10 / 11（x64） | [YouTubeDesktop-windows-v1.0.5-x64.exe](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.5/YouTubeDesktop-windows-v1.0.5-x64.exe) | ✅ 已测试 |
| Windows 10 / 11（ARM） | [YouTubeDesktop-windows-v1.0.5-arm64.exe](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.5/YouTubeDesktop-windows-v1.0.5-arm64.exe) | ✅ 已测试 |
| Windows 10 / 11（x64 和 ARM 通用，体积约为两倍） | [YouTubeDesktop-windows-v1.0.5.exe](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.5/YouTubeDesktop-windows-v1.0.5.exe) | ✅ 已测试 |
| Linux（x64，AppImage） | [YouTubeDesktop-linux-v1.0.5-x86_64.AppImage](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.5/YouTubeDesktop-linux-v1.0.5-x86_64.AppImage) | ✅ 已测试 |
| Linux（x64，deb） | [YouTubeDesktop-linux-v1.0.5-amd64.deb](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.5/YouTubeDesktop-linux-v1.0.5-amd64.deb) | ✅ 已测试 |
| Linux（arm64，AppImage） | [YouTubeDesktop-linux-v1.0.5-arm64.AppImage](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.5/YouTubeDesktop-linux-v1.0.5-arm64.AppImage) | ✅ 已测试 |
| Linux（arm64，deb） | [YouTubeDesktop-linux-v1.0.5-arm64.deb](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.5/YouTubeDesktop-linux-v1.0.5-arm64.deb) | ✅ 已测试 |

Windows 安装包为 NSIS 安装程序，可选择安装目录。

<details>
<summary><b>macOS 提示"已损坏，无法打开"或"无法验证开发者"</b></summary>

安装包目前没有签名和公证，macOS 会拦截。把应用拖进"应用程序"后，在终端执行：

```bash
xattr -dr com.apple.quarantine "/Applications/YouTube Desktop.app"
```

也可以在"系统设置 → 隐私与安全性"里点"仍要打开"。

</details>

<details>
<summary><b>Windows 提示"Windows 已保护你的电脑"</b></summary>

安装程序目前没有代码签名，会被 SmartScreen 拦截。点击"更多信息 → 仍要运行"即可。

</details>

<details>
<summary><b>Linux 安装方式</b></summary>

```bash
# AppImage（arm64 设备把 x86_64 换成 arm64）
chmod +x YouTubeDesktop-linux-v*-x86_64.AppImage
./YouTubeDesktop-linux-v*-x86_64.AppImage

# deb（Debian / Ubuntu；arm64 设备把 amd64 换成 arm64）
sudo apt install ./YouTubeDesktop-linux-v*-amd64.deb
```

</details>

## 快捷键

| 位置 | 作用 | macOS | Windows |
| --- | --- | --- | --- |
| 全局 | 老板键（默认，可自定义）：隐藏 / 显示所有窗口，隐藏时暂停播放 | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd> | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd> |
| 主界面 | 切换到播放页 | <kbd>B</kbd> / <kbd>Ctrl</kbd>+<kbd>Tab</kbd> | <kbd>B</kbd> / <kbd>Ctrl</kbd>+<kbd>Tab</kbd> |
| 主界面 | 后退 / 前进 | <kbd>⌘</kbd>+<kbd>[</kbd> / <kbd>⌘</kbd>+<kbd>]</kbd> | <kbd>Alt</kbd>+<kbd>←</kbd> / <kbd>Alt</kbd>+<kbd>→</kbd> |
| 主界面 | 刷新 | <kbd>⌘</kbd>+<kbd>R</kbd> | <kbd>Ctrl</kbd>+<kbd>R</kbd> / <kbd>F5</kbd> |
| 主界面 | 打开设置 | <kbd>⌘</kbd>+<kbd>,</kbd> | 顶栏设置按钮 |
| 主界面 | 打开下载管理 | <kbd>⌘</kbd>+<kbd>⇧</kbd>+<kbd>J</kbd> | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>J</kbd> |
| 播放页 | 回到主界面 | <kbd>A</kbd> / <kbd>B</kbd> / <kbd>Ctrl</kbd>+<kbd>Tab</kbd> | <kbd>A</kbd> / <kbd>B</kbd> / <kbd>Ctrl</kbd>+<kbd>Tab</kbd> |
| 播放页 | 小窗播放 / 恢复 | <kbd>S</kbd> | <kbd>S</kbd> |
| 播放页 | 退出小窗 | <kbd>Esc</kbd> | <kbd>Esc</kbd> |
| 播放页 | 剧场模式 / 恢复 | <kbd>X</kbd> / <kbd>T</kbd> | <kbd>X</kbd> / <kbd>T</kbd> |
| 主界面 / 播放页 / 内置浏览器 | 最大化 / 还原窗口（小窗、全屏时不生效） | <kbd>G</kbd> | <kbd>G</kbd> |
| 播放页（已下载的视频） | 播放 / 暂停、后退 / 前进 10 秒、后退 / 前进 5 秒、音量、静音、全屏、跳到 0%~90%、倍速 | <kbd>空格</kbd> / <kbd>K</kbd>、<kbd>J</kbd> / <kbd>L</kbd>、<kbd>←</kbd> / <kbd>→</kbd>、<kbd>↑</kbd> / <kbd>↓</kbd>、<kbd>M</kbd>、<kbd>F</kbd>、<kbd>0</kbd>~<kbd>9</kbd>、<kbd><</kbd> / <kbd>></kbd> | 同左 |
| 所有窗口 | 放大 / 缩小 / 恢复 100% | <kbd>⌘</kbd>+<kbd>=</kbd> / <kbd>⌘</kbd>+<kbd>-</kbd> / <kbd>⌘</kbd>+<kbd>0</kbd> | <kbd>Ctrl</kbd>+<kbd>=</kbd> / <kbd>Ctrl</kbd>+<kbd>-</kbd> / <kbd>Ctrl</kbd>+<kbd>0</kbd> |

- 单字母快捷键在搜索框、评论框里不生效。播放器全屏时 <kbd>Esc</kbd> 交给 YouTube 退出全屏。
- Linux 的快捷键与 Windows 相同，但目前还不支持后退、前进和刷新快捷键，可以用顶栏按钮代替。
- 老板键 <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd> 在其它应用里也生效（macOS 上是 <kbd>⌃</kbd> Control 键）：隐藏时正在播放的视频暂停，再按一次显示窗口并继续播放；从托盘、Dock 或任务栏把窗口叫回来也会继续播放。客户端运行期间，其它应用里的 <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd>（如 Windows 上的"粘贴为纯文本"）会被它占用；可以在"设置 → 快捷键"里关闭老板键，或换成别的组合键。

## 常见问题

<details>
<summary><b>能登录 YouTube 账号吗？</b></summary>

可以。在 设置 → 账号 里点"登录"，会先用客户端内的登录窗口。Google 可能拒绝在内嵌浏览器里登录（提示"此浏览器或应用可能不安全"），这时可以换一种方式：

- **通过浏览器登录**：客户端用本机的 Chrome、Edge、Brave 等 Chromium 内核浏览器打开登录页（使用单独的配置，不影响你自己的浏览器数据）。登录完成后自动同步回客户端，并关闭浏览器窗口。密码只在浏览器里输入。
- **手动导入 Cookie**：在任意浏览器登录 YouTube，从开发者工具里复制 `www.youtube.com` 请求的 Cookie 请求头，粘贴到设置里。Cookie 等同于登录凭证，不要发给别人。

登录信息只保存在本机，可以在 设置 → 账号 里退出登录。本项目不会尝试绕过 Google 的安全检测。

</details>

<details>
<summary><b>一直在加载，或者显示网络错误页</b></summary>

客户端默认跟随系统代理。如果系统代理没有开启，或者你需要指定代理，打开"设置 → 网络"，选择"自定义"并填写代理地址，例如 `http://127.0.0.1:7890` 或 `socks5://127.0.0.1:7890`。连接 10 秒没有响应时，客户端会显示网络错误页，页面上可以直接打开网络设置和重试。

</details>

<details>
<summary><b>会去广告吗？</b></summary>

会，默认打开。YouTube Desktop 在页面里删掉播放器数据中的广告，并隐藏首页、搜索、推荐里的广告卡片，不改动视频本身。YouTube 检测到广告屏蔽后可能限制播放，比如播放前多转几秒圈、弹出警告或无法播放；遇到这些情况，可以在"设置 → 通用"里关闭"屏蔽广告"。YouTube 插在视频流里的广告目前屏蔽不了。客户端不处理付费或 DRM 内容。

</details>

<details>
<summary><b>下载失败，提示"YouTube 要求验证"</b></summary>

YouTube 有时会要求下载请求"确认你不是机器人"，和网络出口有关，通过代理时更常见。客户端会自动重试两次，仍然失败时可以稍后再试，或者换一个代理节点。也可以在"设置 → 下载"里开启"下载时使用登录信息"，但这可能导致 Google 账号被限制。提示"组件可能需要更新"时，到"设置 → 下载 → 组件"里点"检查更新"。

</details>

<details>
<summary><b>组件下载失败，或一直停在某个百分比</b></summary>

到"设置 → 下载 → 组件"看失败原因（网络中断、HTTP 状态、校验不通过等）。下载中断会自动重试并保留已下载的部分，点"下载组件"重试会从断点继续。一直失败时，用该区域的"手动下载"：点"打开发布页"在浏览器里下载列出的 zip，再点"从本地文件安装…"选择下载好的文件，客户端按上游 SHA-256 校验后安装。具体原因也会写在日志 `main.log` 的 `[component] failed` 行里。

</details>

<details>
<summary><b>画面黑屏、闪烁或者播放卡顿</b></summary>

打开"设置 → 通用"，勾选"禁用 GPU 加速"，按提示重启客户端。如果问题仍然存在，欢迎附上日志[提交 Issue](https://github.com/CN-Tower/youtube-desktop/issues)。

</details>

<details>
<summary><b>数据保存在哪里？怎样彻底删除？</b></summary>

设置、窗口位置、Cookie 和缓存都保存在本机的数据目录里，日志在其中的 `logs/main.log`；下载记录在 `downloads.json`，下载组件在 `components/`。下载的视频本身在你选择的保存位置（默认是系统"下载"文件夹里的 `youtube-desktop` 子目录），删除数据目录不会删除它们：

| 平台 | 数据目录 |
| --- | --- |
| macOS | `~/Library/Application Support/YouTube Desktop` |
| Windows | `%APPDATA%\YouTube Desktop` |
| Linux | `~/.config/YouTube Desktop` |

卸载后删除这个目录即可清除全部数据。

</details>

## 参与开发

### 环境要求

- Node.js `^20.19.0` 或 `>=22.12.0`
- pnpm 10（可以用 `corepack enable` 启用）

### 本地运行

```bash
git clone https://github.com/CN-Tower/youtube-desktop.git
cd youtube-desktop
pnpm install
pnpm dev
```

国内网络访问 YouTube 需要代理。系统代理没有开启时，可以临时指定：

```bash
YTDC_PROXY=http://127.0.0.1:7890 pnpm dev
```

第一次运行时 Electron 会下载二进制文件。下载慢可以设置镜像：`ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/`。

### 常用命令

| 命令 | 作用 |
| --- | --- |
| `pnpm dev` | 启动开发环境 |
| `pnpm dev:watch` | 启动开发环境，修改主进程代码后自动重启 |
| `pnpm typecheck` | 类型检查（主进程、preload、页面代码） |
| `pnpm test` | 运行单元测试 |
| `pnpm build` | 构建并打包当前系统的安装包，输出到 `dist/` |
| `pnpm build:mac` / `build:win` / `build:linux` | 构建并打包指定平台 |

### 工作原理

```mermaid
flowchart LR
    Main["主进程<br/>窗口编排 · 导航分流 · IPC 校验 · 会话与设置"]
    MainPage["主界面<br/>youtube.com"]
    Player["播放页<br/>youtube.com/watch"]
    Browser["内置浏览器<br/>站外页面"]
    Main -->|"preload 注入顶栏、按钮、设置"| MainPage
    Main -->|"preload 注入播放页顶栏、小窗"| Player
    Main --> Browser
    MainPage -->|"jsb · IPC"| Main
    Player -->|"jsb · IPC"| Main
```

```text
src/
├─ main/      主进程：窗口与视图、导航分流、IPC 校验、会话、设置、更新
├─ preload/   只创建 IPC 桥（jsb），再启动对应页面的代码
├─ render/    注入 YouTube 页面的代码，以及 Vue 写的设置界面
└─ shared/    主进程和页面共用：IPC 契约、URL 分类、设置结构、多语言
resources/    本地页面：启动页、网络错误页、加载图、内置浏览器顶栏
docs/         架构文档与技术方案
```

想深入了解，请阅读 [架构文档](docs/architecture.md) 和 [技术方案](docs/youtube-desktop.md)；更新机制见 [增量更新](docs/updater-patch.md) 和 [全量更新](docs/updater-app.md)。

### 贡献代码

欢迎提交 Issue 和 Pull Request。

1. Fork 本仓库，从 `master` 新建分支。
2. 修改后运行 `pnpm typecheck` 和 `pnpm test`。
3. 提交 Pull Request，说明改动内容和验证方式。涉及界面的改动，请附上截图。

YouTube 改版导致按钮错位、视频没被拦截时，通常要改 `src/render/shared/selectors.ts` 里的选择器或 `src/render/shared/css/` 里的样式，排查方法见[架构文档](docs/architecture.md#133-适配-youtube-改版)。提交问题时附上日志（`logs/main.log`）能帮助更快定位，提交前请检查其中没有个人信息。

## 路线图

- [x] 单窗口 / 多窗口模式，切换时保留播放进度
- [x] 置顶、小窗播放、悬浮窗
- [x] 内置浏览器
- [x] 主题、界面语言、窗口缩放、网络代理
- [x] macOS、Windows、Linux 安装包
- [x] 繁体中文界面
- [x] 增量更新：后台下载新版本，重启后生效
- [x] Windows、Linux 实机测试
- [x] 视频下载、下载管理、离线观看
- [ ] macOS 签名与公证、Windows 代码签名
- [ ] 安装包自动更新（全量更新）
- [ ] 端到端自动化测试
- [ ] Linux 后退、前进、刷新快捷键

## Star History

<a href="https://star-history.com/#CN-Tower/youtube-desktop&Date">
  <img src="https://api.star-history.com/svg?repos=CN-Tower/youtube-desktop&type=Date" alt="Star History Chart" width="600" />
</a>

## 贡献者

<a href="https://github.com/CN-Tower/youtube-desktop/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=CN-Tower/youtube-desktop" alt="Contributors" />
</a>

## 致谢

YouTube Desktop 建立在这些优秀的开源项目之上：[Electron](https://www.electronjs.org/)、[electron-vite](https://electron-vite.org/)、[Vue](https://vuejs.org/)、[electron-builder](https://www.electron.build/)、[electron-updater](https://www.electron.build/auto-update)、[electron-store](https://github.com/sindresorhus/electron-store)、[electron-log](https://github.com/megahertz/electron-log)、[Material Icons](https://fonts.google.com/icons)。下载功能使用 [yt-dlp](https://github.com/yt-dlp/yt-dlp) 和 [FFmpeg](https://ffmpeg.org/)，它们在首次使用时单独下载，按各自的许可证（yt-dlp 可执行文件为 GPLv3+，FFmpeg 为 GPL）分发。

## 免责声明

YouTube Desktop 是第三方开源项目，与 YouTube、Google LLC 没有任何关联，也没有得到其认可或赞助。YouTube 是 Google LLC 的商标，YouTube 及相关内容的版权归 Google LLC 及各内容作者所有。

本项目的许可证只适用于本项目的源代码，不适用于通过本客户端访问的任何内容，也不适用于下载功能使用的 yt-dlp、FFmpeg。使用时请遵守 [YouTube 服务条款](https://www.youtube.com/t/terms)，只下载你有权保存的内容。因使用本项目产生的任何问题（包括但不限于账号受限），维护者不承担责任。如有不当之处，请通过 [Issue](https://github.com/CN-Tower/youtube-desktop/issues) 联系。

## 许可证

[MIT](LICENSE) © 2026 CN-Tower
