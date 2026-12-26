<div align="center">

<img src="build/logo.png" width="128" alt="YouTube Desktop" />

# YouTube Desktop

**YouTube, at home on your desktop. Browse in one window, watch in another, keep a mini player on top.**

A third-party YouTube desktop client modeled on the bilibili desktop app, built with Electron.

<p>
  <a href="https://github.com/CN-Tower/youtube-desktop/releases/latest"><img src="https://img.shields.io/github/package-json/v/CN-Tower/youtube-desktop?style=flat-square&color=ff0033&label=version" alt="Version" /></a>
  <a href="https://github.com/CN-Tower/youtube-desktop/releases"><img src="https://img.shields.io/github/downloads/CN-Tower/youtube-desktop/total?style=flat-square&color=2ea44f" alt="Downloads" /></a>
  <a href="https://github.com/CN-Tower/youtube-desktop/stargazers"><img src="https://img.shields.io/github/stars/CN-Tower/youtube-desktop?style=flat-square&color=f5c518" alt="Stars" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue?style=flat-square" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/platform-macOS%20%7C%20Windows%20%7C%20Linux-lightgrey?style=flat-square" alt="Platforms" />
</p>
<p>
  <img src="https://img.shields.io/badge/Electron-45-47848F?style=flat-square&logo=electron&logoColor=white" alt="Electron 45" />
  <img src="https://img.shields.io/badge/TypeScript-6.0-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Vue-3.5-4FC08D?style=flat-square&logo=vuedotjs&logoColor=white" alt="Vue 3" />
  <img src="https://img.shields.io/badge/pnpm-10-F69220?style=flat-square&logo=pnpm&logoColor=white" alt="pnpm" />
</p>

<p>
  <a href="https://github.com/CN-Tower/youtube-desktop/releases/latest"><img src="https://img.shields.io/badge/macOS-Download-000000?style=for-the-badge&logo=apple&logoColor=white" alt="Download for macOS" /></a>
  <a href="https://github.com/CN-Tower/youtube-desktop/releases/latest"><img src="https://img.shields.io/badge/Windows-Download-0078D4?style=for-the-badge&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCI%2BPHBhdGggZmlsbD0iI2ZmZiIgZD0iTTAgMGgxMS40djExLjRIMHpNMTIuNiAwSDI0djExLjRIMTIuNnpNMCAxMi42aDExLjRWMjRIMHpNMTIuNiAxMi42SDI0VjI0SDEyLjZ6Ii8%2BPC9zdmc%2B" alt="Download for Windows" /></a>
  <a href="https://github.com/CN-Tower/youtube-desktop/releases/latest"><img src="https://img.shields.io/badge/Linux-Download-FCC624?style=for-the-badge&logo=linux&logoColor=black" alt="Download for Linux" /></a>
</p>

[简体中文](README.md) · **English** · [繁體中文](README_zh-tw.md)

[Features](#features) · [Download](#download) · [Keyboard Shortcuts](#keyboard-shortcuts) · [FAQ](#faq) · [Development](#development) · [Roadmap](#roadmap)

<img src="docs/screenshots/tube-mac.png" alt="YouTube Desktop running on macOS" />

</div>

---

## Overview

YouTube Desktop loads the official YouTube website as is. It does not replace the player, touch videos, or call the YouTube API. What it adds is everything you expect from a desktop app:

- **Browsing and watching, separated.** The main window is for browsing. Videos open in a dedicated player, and hover previews never start playing behind your back.
- **Keep watching while you browse.** Go back to the main window and the current video shrinks into a floating player in the corner.
- **Always-on-top mini player.** One key turns the player into a small, aspect-locked window that stays above everything else.
- **Feels native.** macOS traffic lights, Windows caption buttons, a draggable title bar, tray icon, launch at login, and a full set of keyboard shortcuts.

## Features

### Windows and interface

<img src="docs/screenshots/main-en.png" alt="YouTube Desktop main window" />

| | Feature | Details |
| :---: | --- | --- |
| 🪟 | Native title bar | On macOS the YouTube header makes room for the traffic lights. On Windows and Linux the app draws its own minimize, maximize and close buttons. Empty header space drags the window |
| 🧭 | Navigation buttons | Back, forward, reload, settings and theme toggle, placed right after the YouTube logo. The settings button shows a red dot when a new version is ready. A permanent reload button also sits above "Back to top" in the bottom-right corner of the main window |
| 🎯 | Main window stays quiet | Clicking a video opens it in the player. Hover previews and channel trailers don't play in the main window. Shorts are the exception: they play in the main window by default, with a button to move them into the player |
| 🧩 | Adaptive home grid | The home feed shows 3, 4 or 5 videos per row as the window gets wider. When the guide is expanded, its width is subtracted and the grid follows the content area. Video shelves such as "Breaking news" use the same column count |
| 🔗 | Built-in browser | External links open in a built-in browser with back, forward, reload and "Open in default browser" |
| 💾 | Remembers your layout | Window positions, sizes and maximized state are restored. If a monitor is gone, windows move back to the primary screen |

### Two window modes

<div align="center">
<table>
  <tr>
    <td width="50%" align="center"><img src="docs/screenshots/player.png" alt="Player page in single-window mode" /><br /><sub>Single window: the player fills the main window</sub></td>
    <td width="50%" align="center"><img src="docs/screenshots/multi-windows.png" alt="Main window and player window in multi-window mode" /><br /><sub>Multi-window: the player has its own window</sub></td>
  </tr>
</table>
</div>

| Single window (default) | Multi-window |
| --- | --- |
| The player fills the main window, and its header gets a "Close current page" button | The main window and the player window are separate, so you can tile them side by side |
| Going back to the main window shrinks the player into a draggable 368×207 floating player in the bottom-right corner | Going back just brings the main window to the front. The player window keeps playing |
| The mini player shrinks the whole main window | The mini player shrinks the player window. If you close the player in mini mode, it reopens in mini mode |

Switch modes in Settings at any time. The current video continues from the same position in the new mode, and stays paused if it was paused.

### Playback

- **Pin**: keep the player window above all other windows.
- **Mini player**: an always-on-top small window that locks the video aspect ratio, including vertical Shorts. The title bar appears on hover.
- **Theater mode**: press <kbd>X</kbd> or <kbd>T</kbd> and the player fills the whole window below the top bar. Scroll down for the title and comments.
- **Corner player**: when you scroll down to comments or recommendations and the player leaves the window, the video keeps playing in a small player in the bottom-right corner. Scroll back up to restore it.
- **Navigation inside the player**: related videos, playlists and autoplay stay in the player. Channels, hashtags and other non-video pages open in the main window without interrupting playback.
- **Ad blocking**: on by default. Video ads don't play, and ad cards on Home, Search and recommendations are hidden. You can turn it off in Settings → General.

### Downloading videos

- **Download from the player**: the download button in the player header lets you pick a quality (best, 2160p–360p, or audio only as M4A / MP3). The default is 1080p. Files go to a `youtube-desktop` folder inside your system Downloads folder (for example `~/Downloads/youtube-desktop`) by default; change it in Settings → Downloads. 1440p and above use VP9 / AV1, which some system players can't open; they play fine in the app.
- **First use**: the app first downloads two components, yt-dlp and FFmpeg (about 100–230 MB depending on the platform: about 113 MB on macOS arm64, about 230 MB on Windows x64). They come straight from upstream (yt-dlp from GitHub; FFmpeg from [ffmpeg.martin-riedl.de](https://ffmpeg.martin-riedl.de) on macOS and Linux, from GitHub on Windows), not from this project's servers, and each file is checked against the SHA-256 published upstream. After that, yt-dlp updates itself to the latest upstream release in the background. They are separate open-source programs (the yt-dlp executable is licensed under GPLv3+, FFmpeg under the GPL), downloaded at runtime and run from the command line. They are not bundled with the installer.
- **Component downloads**: if a component download is interrupted, the app retries automatically and resumes from where it stopped (up to 4 attempts per file, and it can resume after restarting the app) instead of starting over; on Windows, if the component folder is briefly in use, the app waits a few seconds and retries. Downloads only time out after 60 seconds without receiving any data, not after a fixed total time. If it still fails, Settings → Downloads → Components and the player's download popover show the reason (for example an interrupted connection, an HTTP status or a checksum mismatch) and how much has been kept. Under "Manual download" in Settings you can open the upstream release page in your browser, download the zip yourself, then click "Install from local file…" and pick it; the app verifies it against the upstream SHA-256 before installing.
- **Download manager**: click the download button in the main window header, or press <kbd>⌘</kbd>+<kbd>⇧</kbd>+<kbd>J</kbd> (<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>J</kbd> on Windows / Linux), to open the download manager over the main window. You can pause, resume, cancel and retry downloads in progress, and search, filter, sort and delete downloaded files (they go to the Trash / Recycle Bin). While something is downloading, the header button shows the overall progress; the player page's download popover can also pause, resume or delete the current video's download. When you're offline, the network error page offers "Watch downloaded videos".
- **Play in the app**: downloaded videos play in the player page with pin, mini player and floating player, and the app remembers where you stopped.
- **Use sign-in info for downloads**: off by default. Turning it on lets you download age-restricted or members-only videos, but it may get your Google account temporarily or permanently restricted.
- Only download content you have the right to save. Live streams, paid and DRM content, and whole playlists are not supported. Downloading has only been tested on macOS so far.

### Personalization and system integration

<img src="docs/screenshots/settings-en.png" alt="YouTube Desktop settings" />

- **Theme**: the main window follows the system, or stays light or dark. The player can have its own theme.
- **Interface language**: Simplified Chinese, Traditional Chinese and English. On first launch it follows the system language, falling back to Simplified Chinese when the system language is none of these. Pages reload automatically after switching, no restart needed.
- **Zoom**: ten steps from 50% to 200%, adjustable with shortcuts.
- **Proxy**: use system proxy settings, no proxy, or a custom HTTP / HTTPS / SOCKS5 proxy. When YouTube can't be reached, a network error page lets you open the network settings and change the proxy right there ("Custom" is preselected).
- **System integration**: launch at login; a tray icon from startup (macOS menu bar / Windows notification area / Linux system tray) whose menu can reload the main window, open the data and logs folders, and restart the client; hide to tray or quit when closing the main window; a boss key (Ctrl+Shift+V by default, customizable) that hides every window and pauses playback; disable GPU acceleration if you see black screens or flicker.
- **Updates**: new versions download in the background. When one is ready, the settings button in the header shows a red dot, and a tip below it says "A new version (vx) is ready. Restart to apply." The update applies after a restart, followed by an "Updated to vx" notice. The current version is shown in the bottom-left corner of the main window.

### Security and privacy

- Web pages run with `contextIsolation`; no Node.js or Electron API is exposed to them. To avoid startup failures for some Windows users (especially when installed on a non-system drive such as D:), the client starts with `--no-sandbox`, disabling Chromium's OS-level sandbox.
- The main process checks every IPC call against the page's role, frame and origin. Requests that carry a URL are re-classified, and only YouTube video URLs are accepted.
- Only three web permissions are granted: fullscreen, clipboard write and DRM. Notifications, location, camera and microphone are always denied.
- Settings, cookies and logs stay on your machine.

## Download

Get the installer for your platform from [Releases](https://github.com/CN-Tower/youtube-desktop/releases/latest), or download v1.0.5 directly:

| Platform | Package | Status |
| --- | --- | --- |
| macOS 12 or later (Apple silicon) | [YouTubeDesktop-macos-v1.0.5-arm64.dmg](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.5/YouTubeDesktop-macos-v1.0.5-arm64.dmg) | ✅ Tested |
| macOS 12 or later (Intel chip) | [YouTubeDesktop-macos-v1.0.5-x64.dmg](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.5/YouTubeDesktop-macos-v1.0.5-x64.dmg) | ✅ Tested |
| macOS 12 or later (universal, about twice the size) | [YouTubeDesktop-macos-v1.0.5-universal.dmg](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.5/YouTubeDesktop-macos-v1.0.5-universal.dmg) | ✅ Tested |
| Windows 10 / 11 (x64) | [YouTubeDesktop-windows-v1.0.5-x64.exe](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.5/YouTubeDesktop-windows-v1.0.5-x64.exe) | ✅ Tested |
| Windows 10 / 11 (ARM) | [YouTubeDesktop-windows-v1.0.5-arm64.exe](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.5/YouTubeDesktop-windows-v1.0.5-arm64.exe) | ✅ Tested |
| Windows 10 / 11 (x64 and ARM combined, about twice the size) | [YouTubeDesktop-windows-v1.0.5.exe](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.5/YouTubeDesktop-windows-v1.0.5.exe) | ✅ Tested |
| Linux (x64, AppImage) | [YouTubeDesktop-linux-v1.0.5-x86_64.AppImage](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.5/YouTubeDesktop-linux-v1.0.5-x86_64.AppImage) | ✅ Tested |
| Linux (x64, deb) | [YouTubeDesktop-linux-v1.0.5-amd64.deb](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.5/YouTubeDesktop-linux-v1.0.5-amd64.deb) | ✅ Tested |
| Linux (arm64, AppImage) | [YouTubeDesktop-linux-v1.0.5-arm64.AppImage](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.5/YouTubeDesktop-linux-v1.0.5-arm64.AppImage) | ✅ Tested |
| Linux (arm64, deb) | [YouTubeDesktop-linux-v1.0.5-arm64.deb](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.5/YouTubeDesktop-linux-v1.0.5-arm64.deb) | ✅ Tested |

Windows installers are NSIS installers with a selectable install location.

<details>
<summary><b>macOS says the app "is damaged" or "the developer cannot be verified"</b></summary>

The builds are not signed or notarized yet, so macOS blocks them. After dragging the app into Applications, run:

```bash
xattr -dr com.apple.quarantine "/Applications/YouTube Desktop.app"
```

Alternatively, click "Open Anyway" in System Settings → Privacy & Security.

</details>

<details>
<summary><b>Windows says "Windows protected your PC"</b></summary>

The installer is not code-signed yet, so SmartScreen warns about it. Click "More info", then "Run anyway".

</details>

<details>
<summary><b>Installing on Linux</b></summary>

```bash
# AppImage (on arm64, replace x86_64 with arm64)
chmod +x YouTubeDesktop-linux-v*-x86_64.AppImage
./YouTubeDesktop-linux-v*-x86_64.AppImage

# deb (Debian / Ubuntu; on arm64, replace amd64 with arm64)
sudo apt install ./YouTubeDesktop-linux-v*-amd64.deb
```

</details>

## Keyboard Shortcuts

| Where | Action | macOS | Windows |
| --- | --- | --- | --- |
| Global | Boss key (default, customizable): hide / show all windows, pausing playback while hidden | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd> | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd> |
| Main window | Switch to the player | <kbd>B</kbd> / <kbd>Ctrl</kbd>+<kbd>Tab</kbd> | <kbd>B</kbd> / <kbd>Ctrl</kbd>+<kbd>Tab</kbd> |
| Main window | Back / Forward | <kbd>⌘</kbd>+<kbd>[</kbd> / <kbd>⌘</kbd>+<kbd>]</kbd> | <kbd>Alt</kbd>+<kbd>←</kbd> / <kbd>Alt</kbd>+<kbd>→</kbd> |
| Main window | Reload | <kbd>⌘</kbd>+<kbd>R</kbd> | <kbd>Ctrl</kbd>+<kbd>R</kbd> / <kbd>F5</kbd> |
| Main window | Open settings | <kbd>⌘</kbd>+<kbd>,</kbd> | Settings button in the header |
| Main window | Open the download manager | <kbd>⌘</kbd>+<kbd>⇧</kbd>+<kbd>J</kbd> | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>J</kbd> |
| Player | Back to the main window | <kbd>A</kbd> / <kbd>B</kbd> / <kbd>Ctrl</kbd>+<kbd>Tab</kbd> | <kbd>A</kbd> / <kbd>B</kbd> / <kbd>Ctrl</kbd>+<kbd>Tab</kbd> |
| Player | Toggle mini player | <kbd>S</kbd> | <kbd>S</kbd> |
| Player | Exit mini player | <kbd>Esc</kbd> | <kbd>Esc</kbd> |
| Player | Toggle theater mode | <kbd>X</kbd> / <kbd>T</kbd> | <kbd>X</kbd> / <kbd>T</kbd> |
| Main window / player / built-in browser | Maximize / restore the window (not in the mini player or fullscreen) | <kbd>G</kbd> | <kbd>G</kbd> |
| Player (downloaded videos) | Play / pause, back / forward 10 s, back / forward 5 s, volume, mute, fullscreen, jump to 0%–90%, speed | <kbd>Space</kbd> / <kbd>K</kbd>, <kbd>J</kbd> / <kbd>L</kbd>, <kbd>←</kbd> / <kbd>→</kbd>, <kbd>↑</kbd> / <kbd>↓</kbd>, <kbd>M</kbd>, <kbd>F</kbd>, <kbd>0</kbd>–<kbd>9</kbd>, <kbd><</kbd> / <kbd>></kbd> | Same |
| All windows | Zoom in / out / reset to 100% | <kbd>⌘</kbd>+<kbd>=</kbd> / <kbd>⌘</kbd>+<kbd>-</kbd> / <kbd>⌘</kbd>+<kbd>0</kbd> | <kbd>Ctrl</kbd>+<kbd>=</kbd> / <kbd>Ctrl</kbd>+<kbd>-</kbd> / <kbd>Ctrl</kbd>+<kbd>0</kbd> |

- Single-letter shortcuts are ignored while typing in the search box or a comment. In fullscreen, <kbd>Esc</kbd> is left to YouTube to exit fullscreen.
- Linux uses the Windows shortcuts, except back, forward and reload, which are not supported yet. Use the header buttons instead.
- The boss key <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd> works in any app (on macOS it is the <kbd>⌃</kbd> Control key). It pauses the playing video while the windows are hidden; press it again to show the windows and resume. Bringing a window back from the tray, the Dock or the taskbar also resumes playback. While the client is running, other apps no longer receive <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd> (for example "paste as plain text" on Windows). You can turn the boss key off or pick another shortcut under Settings → Shortcuts.

## FAQ

<details>
<summary><b>Can I sign in to my YouTube account?</b></summary>

Yes. Go to Settings → Account and click "Sign in". The client first tries its built-in sign-in window. Google may block sign-in from embedded browsers ("this browser or app may not be secure"). If it does, use one of the other options:

- **Sign in with a browser**: the client opens the sign-in page in Chrome, Edge, Brave or another Chromium-based browser on your computer, using a separate profile that doesn't touch your own browser data. After you sign in, the client imports the session and closes the browser window. Your password is only entered in the browser.
- **Import cookies manually**: sign in to YouTube in any browser, copy the Cookie request header of a `www.youtube.com` request from the developer tools, and paste it into Settings. Cookies work like your password, so don't share them.

Your sign-in is stored only on this computer, and you can sign out in Settings → Account. This project will not try to bypass Google's security checks.

</details>

<details>
<summary><b>It keeps loading, or shows a network error page</b></summary>

By default the client uses your system proxy settings. If the system proxy is off, or you need a specific proxy, open Settings → Network, choose "Custom" and enter an address such as `http://127.0.0.1:7890` or `socks5://127.0.0.1:7890`. If there is no response within 10 seconds, the client shows a network error page where you can open the network settings and retry.

</details>

<details>
<summary><b>Does it block ads?</b></summary>

Yes, by default. YouTube Desktop removes ads from the player data inside the page and hides ad cards on Home, Search and recommendations. The video itself is not modified. If YouTube detects ad blocking it may restrict playback, for example with a few extra seconds of loading, a warning, or videos that won't play. If that happens, turn off "Block ads" in Settings → General. Ads that YouTube stitches into the video stream can't be blocked yet. The client does not handle paid or DRM content.

</details>

<details>
<summary><b>A download fails with "YouTube asked for verification"</b></summary>

YouTube sometimes asks download requests to confirm you're not a bot. It depends on your network exit and happens more often behind proxies. The app retries twice on its own; if it still fails, try again later or switch to another proxy server. You can also turn on "Use sign-in info for downloads" in Settings → Downloads, but that may get your Google account restricted. If the message says the components may need an update, click "Check for updates" under Settings → Downloads → Components.

</details>

<details>
<summary><b>A component download fails or stops at a percentage</b></summary>

Settings → Downloads → Components shows the reason (an interrupted connection, an HTTP status, a checksum mismatch, and so on). Interrupted downloads retry automatically and keep the downloaded part; click "Download components" to try again and it resumes from where it stopped. If it keeps failing, use "Manual download" in that section: click "Open release page" to download the listed zip files in your browser, then click "Install from local file…" and pick them. The app verifies them against the upstream SHA-256 before installing. The reason is also written to the `[component] failed` lines of `main.log`.

</details>

<details>
<summary><b>Black screen, flicker or stuttering playback</b></summary>

Open Settings → General, check "Disable GPU acceleration" and restart the client when prompted. If the problem persists, please [open an issue](https://github.com/CN-Tower/youtube-desktop/issues) with your log attached.

</details>

<details>
<summary><b>Where is my data stored, and how do I remove it completely?</b></summary>

Settings, window positions, cookies and cache live in the app's data directory. The log is at `logs/main.log` inside it, the download records are in `downloads.json`, and the download components are in `components/`. Downloaded videos themselves are in the save location you chose (by default, a `youtube-desktop` folder inside your Downloads folder); deleting the data directory doesn't delete them.

| Platform | Data directory |
| --- | --- |
| macOS | `~/Library/Application Support/YouTube Desktop` |
| Windows | `%APPDATA%\YouTube Desktop` |
| Linux | `~/.config/YouTube Desktop` |

Delete this directory after uninstalling to remove everything.

</details>

## Development

### Requirements

- Node.js `^20.19.0` or `>=22.12.0`
- pnpm 10 (run `corepack enable` to get it)

### Run locally

```bash
git clone https://github.com/CN-Tower/youtube-desktop.git
cd youtube-desktop
pnpm install
pnpm dev
```

If YouTube is not reachable from your network and the system proxy is off, point the dev build at a proxy:

```bash
YTDC_PROXY=http://127.0.0.1:7890 pnpm dev
```

Electron downloads its binary on the first run. If that is slow, set a mirror with `ELECTRON_MIRROR`.

### Scripts

| Command | What it does |
| --- | --- |
| `pnpm dev` | Start the app in development mode |
| `pnpm dev:watch` | Same, and restart when main-process code changes |
| `pnpm typecheck` | Type-check the main process, preload and page code |
| `pnpm test` | Run unit tests |
| `pnpm build` | Build and package for the current OS into `dist/` |
| `pnpm build:mac` / `build:win` / `build:linux` | Build and package for a specific platform |

### How it works

```mermaid
flowchart LR
    Main["Main process<br/>window orchestration · navigation routing · IPC checks · session and settings"]
    MainPage["Main window<br/>youtube.com"]
    Player["Player<br/>youtube.com/watch"]
    Browser["Built-in browser<br/>external pages"]
    Main -->|"preload injects header, buttons, settings"| MainPage
    Main -->|"preload injects player header, mini player"| Player
    Main --> Browser
    MainPage -->|"jsb · IPC"| Main
    Player -->|"jsb · IPC"| Main
```

```text
src/
├─ main/      Main process: windows and views, navigation routing, IPC checks, sessions, settings, updates
├─ preload/   Creates the IPC bridge (jsb) and starts the page code, nothing else
├─ render/    Code injected into YouTube pages, plus the settings UI written in Vue
└─ shared/    Shared by main process and pages: IPC contract, URL classification, settings schema, i18n
resources/    Local pages: startup page, network error page, loading screen, built-in browser header
docs/         Architecture document and technical design
```

For the full picture, read the [architecture document](docs/architecture.md) and the [technical design](docs/youtube-desktop.md). Updates are covered in [incremental updates](docs/updater-patch.md) and [full updates](docs/updater-app.md). All of these documents are in Chinese.

### Contributing

Issues and pull requests are welcome.

1. Fork the repository and create a branch from `master`.
2. Run `pnpm typecheck` and `pnpm test` after your changes.
3. Open a pull request describing what changed and how you verified it. Please include screenshots for UI changes.

When a YouTube redesign misplaces the buttons or lets videos slip into the main window, the fix is usually in the selectors in `src/render/shared/selectors.ts` or the styles in `src/render/shared/css/`. See [section 13.3 of the architecture document](docs/architecture.md#133-适配-youtube-改版) for how to track it down. Attaching your log (`logs/main.log`) to an issue helps a lot; please check it for personal information first.

## Roadmap

- [x] Single-window and multi-window modes, with playback position kept when switching
- [x] Pin, mini player and floating player
- [x] Built-in browser
- [x] Themes, interface language, zoom and proxy settings
- [x] Installers for macOS, Windows and Linux
- [x] Traditional Chinese interface
- [x] Incremental updates: new versions download in the background and apply after a restart
- [x] Video downloads, download manager and offline viewing
- [ ] Testing on real Windows and Linux machines
- [ ] macOS signing and notarization, Windows code signing
- [ ] Automatic installer updates (full updates)
- [ ] End-to-end automated tests
- [ ] Back, forward and reload shortcuts on Linux

## Star History

<a href="https://star-history.com/#CN-Tower/youtube-desktop&Date">
  <img src="https://api.star-history.com/svg?repos=CN-Tower/youtube-desktop&type=Date" alt="Star History Chart" width="600" />
</a>

## Contributors

<a href="https://github.com/CN-Tower/youtube-desktop/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=CN-Tower/youtube-desktop" alt="Contributors" />
</a>

## Acknowledgements

YouTube Desktop is built on these excellent open-source projects: [Electron](https://www.electronjs.org/), [electron-vite](https://electron-vite.org/), [Vue](https://vuejs.org/), [electron-builder](https://www.electron.build/), [electron-updater](https://www.electron.build/auto-update), [electron-store](https://github.com/sindresorhus/electron-store), [electron-log](https://github.com/megahertz/electron-log) and [Material Icons](https://fonts.google.com/icons). Downloading uses [yt-dlp](https://github.com/yt-dlp/yt-dlp) and [FFmpeg](https://ffmpeg.org/), which are downloaded separately on first use and distributed under their own licenses (GPLv3+ for the yt-dlp executable, GPL for FFmpeg).

## Disclaimer

YouTube Desktop is an independent open-source project. It is not affiliated with, endorsed by or sponsored by YouTube or Google LLC. YouTube is a trademark of Google LLC. YouTube and its content are copyright of Google LLC and the respective creators.

The license of this project covers its source code only, not any content accessed through the client, and not the yt-dlp and FFmpeg components used for downloading. Please follow the [YouTube Terms of Service](https://www.youtube.com/t/terms) when using it, and only download content you have the right to save. The maintainers are not responsible for any issues arising from the use of this project, including but not limited to account restrictions. If anything here is inappropriate, please reach out through [Issues](https://github.com/CN-Tower/youtube-desktop/issues).

## License

[MIT](LICENSE) © 2026 CN-Tower
