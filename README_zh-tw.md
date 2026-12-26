<div align="center">

<img src="build/logo.png" width="128" alt="YouTube Desktop" />

# YouTube Desktop

**把 YouTube 搬上桌面：主畫面專心逛，播放頁獨立看，小視窗一直在。**

仿 B 站 YouTube 第三方桌面用戶端，以 Electron 打造

<p>
  <a href="https://github.com/CN-Tower/youtube-desktop/releases/latest"><img src="https://img.shields.io/github/package-json/v/CN-Tower/youtube-desktop?style=flat-square&color=ff0033&label=version" alt="版本" /></a>
  <a href="https://github.com/CN-Tower/youtube-desktop/releases"><img src="https://img.shields.io/github/downloads/CN-Tower/youtube-desktop/total?style=flat-square&color=2ea44f" alt="下載次數" /></a>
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
  <a href="https://github.com/CN-Tower/youtube-desktop/releases/latest"><img src="https://img.shields.io/badge/macOS-%E4%B8%8B%E8%BC%89-000000?style=for-the-badge&logo=apple&logoColor=white" alt="下載 macOS 版" /></a>
  <a href="https://github.com/CN-Tower/youtube-desktop/releases/latest"><img src="https://img.shields.io/badge/Windows-%E4%B8%8B%E8%BC%89-0078D4?style=for-the-badge&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCI%2BPHBhdGggZmlsbD0iI2ZmZiIgZD0iTTAgMGgxMS40djExLjRIMHpNMTIuNiAwSDI0djExLjRIMTIuNnpNMCAxMi42aDExLjRWMjRIMHpNMTIuNiAxMi42SDI0VjI0SDEyLjZ6Ii8%2BPC9zdmc%2B" alt="下載 Windows 版" /></a>
  <a href="https://github.com/CN-Tower/youtube-desktop/releases/latest"><img src="https://img.shields.io/badge/Linux-%E4%B8%8B%E8%BC%89-FCC624?style=for-the-badge&logo=linux&logoColor=black" alt="下載 Linux 版" /></a>
</p>

[简体中文](README.md) · [English](README_en-us.md) · **繁體中文**

[功能特色](#功能特色) · [下載安裝](#下載安裝) · [快速鍵](#快速鍵) · [常見問題](#常見問題) · [參與開發](#參與開發) · [路線圖](#路線圖)

<img src="docs/screenshots/tube-mac.png" alt="YouTube Desktop 在 macOS 上執行" />

</div>

---

## 簡介

YouTube Desktop 直接載入 YouTube 官方網頁，不替換播放器，不更動影片，也不呼叫 YouTube API。它在網頁之上補齊桌面應用程式該有的體驗：

- **瀏覽和播放分開**：主畫面只負責逛，點開影片就進入獨立的播放頁，主畫面不會被滑鼠懸停預覽和自動播放打擾。
- **邊看邊逛**：回到主畫面時，正在播放的影片自動縮成右下角的浮動視窗，繼續播放。
- **置頂小視窗**：一鍵把播放頁縮成鎖定比例的置頂小視窗，寫程式、開會時也能看。
- **像原生應用程式一樣**：macOS 紅綠燈、Windows 視窗按鈕、可拖曳的標題列、系統匣、開機自動啟動、完整的快速鍵。

## 功能特色

### 視窗與介面

<img src="docs/screenshots/main.png" alt="YouTube Desktop 主畫面" />

| | 功能 | 說明 |
| :---: | --- | --- |
| 🪟 | 原生標題列 | macOS 保留紅綠燈，YouTube 頂端列自動讓位；Windows 和 Linux 自行繪製最小化、最大化、關閉按鈕。頂端列空白處可以拖曳視窗 |
| 🧭 | 頂端列導覽按鈕 | logo 右側依序是上一頁、下一頁、重新整理、設定、主題切換；有新版本時設定按鈕帶小紅點。主介面右下角「回到頂端」上方還有一個常駐的重新整理按鈕 |
| 🎯 | 主畫面不搶播放 | 點擊影片會在播放頁開啟；主畫面不播放懸停預覽和頻道預告片。Shorts 例外，預設在主畫面裡滑，也可以一鍵移到播放頁 |
| 🧩 | 首頁多欄格線 | 首頁影片列表依視窗寬度顯示 3 / 4 / 5 欄，視窗越寬一行放越多；左側選單常駐展開時依內容區寬度計算。首頁的「重大新聞」等影片欄目也依相同欄數顯示 |
| 🔗 | 內建瀏覽器 | 站外連結在內建瀏覽器中開啟，附上一頁、下一頁、重新整理和「在預設瀏覽器開啟」 |
| 💾 | 記住視窗 | 各視窗的位置、大小和最大化狀態都會記住，外接螢幕拔掉後自動回到主螢幕 |

### 兩種視窗模式

<div align="center">
<table>
  <tr>
    <td width="50%" align="center"><img src="docs/screenshots/player.png" alt="單視窗模式的播放頁" /><br /><sub>單視窗模式：播放頁填滿主視窗</sub></td>
    <td width="50%" align="center"><img src="docs/screenshots/multi-windows.png" alt="多視窗模式的主視窗和播放視窗" /><br /><sub>多視窗模式：播放視窗獨立於主視窗</sub></td>
  </tr>
</table>
</div>

| 單視窗模式（預設） | 多視窗模式 |
| --- | --- |
| 播放頁填滿主視窗，頂端列多一個「關閉目前頁面」按鈕 | 主視窗和播放視窗彼此獨立，可以分割畫面擺放 |
| 回到主畫面後，播放頁縮成右下角 368×207 的浮動視窗繼續播放，可以拖曳位置 | 回到主畫面只是把主視窗切到最前面，播放視窗照常播放 |
| 小視窗播放時，整個主視窗縮成小視窗 | 小視窗播放時，播放視窗縮成小視窗；在小視窗狀態下關閉，下次開啟仍是小視窗 |

可以隨時在設定中切換。正在播放的影片會依原本的進度在新模式中繼續，暫停狀態也會保留。

### 播放

- **固定（置頂）**：播放視窗保持在所有視窗之上。
- **小視窗播放**：縮成置頂小視窗，鎖定影片長寬比，直式 Shorts 也適用；滑鼠移入時顯示標題列。
- **劇院模式**：按 <kbd>X</kbd> 或 <kbd>T</kbd>，播放器鋪滿頂欄以下的整個視窗，標題和留言向下捲動查看。
- **右下角小播放器**：往下看留言、推薦時，播放器捲出視窗後影片縮到右下角繼續播放，捲回來就還原。
- **播放頁內跳轉**：推薦影片、播放清單、自動播放在目前的播放頁切換；點選頻道、主題標籤等非影片頁面會在主畫面開啟，播放不中斷。
- **封鎖廣告**：預設不播放影片廣告，並隱藏首頁、搜尋、推薦中的廣告卡片；可以在 設定 → 一般 關閉。

### 下載影片

- **一鍵下載**：播放頁頂端列的下載按鈕可以選擇畫質（最高畫質、2160p ~ 360p、僅音訊 M4A / MP3），預設 1080p，預設儲存到系統「下載」資料夾裡的 `youtube-desktop` 子資料夾（如 `~/Downloads/youtube-desktop`），可以在 設定 → 下載 裡變更。1440p 以上是 VP9 / AV1 編碼，部分系統播放器無法開啟，在用戶端裡可以正常播放。
- **第一次使用**：需要先下載元件 yt-dlp 和 FFmpeg（約 100~230 MB，視平台而定：macOS arm64 約 113 MB，Windows x64 約 230 MB）。它們直接從上游下載（yt-dlp 來自 GitHub，FFmpeg 在 macOS、Linux 來自 [ffmpeg.martin-riedl.de](https://ffmpeg.martin-riedl.de)、在 Windows 來自 GitHub），依上游發布的 SHA-256 校驗；之後 yt-dlp 在背景自動更新到上游最新版。它們是獨立的開源程式（yt-dlp 執行檔依 GPLv3+ 授權，FFmpeg 為 GPL），在執行時下載、透過命令列呼叫，不包含在安裝檔裡，也不經過本專案的伺服器。
- **元件下載**：元件下載中斷後會自動重試並從斷點續傳（每個檔案最多 4 次，重新啟動用戶端後也能接著下），不會從 0 重新下載；Windows 上元件目錄被短暫佔用時會等幾秒自動重試。下載只在連續 60 秒收不到資料時才判定逾時，不再限制總時長。仍然失敗時，「設定 → 下載 → 元件」和播放頁畫質彈層會顯示失敗原因（例如連線中斷、HTTP 狀態、校驗未通過）和已保留的進度；設定裡的「手動下載」可以在瀏覽器開啟發佈頁自行下載 zip，再用「從本機檔案安裝…」選擇下載好的檔案，用戶端依上游 SHA-256 校驗後安裝。
- **下載管理**：點主畫面頂端列的下載按鈕，或按 <kbd>⌘</kbd>+<kbd>⇧</kbd>+<kbd>J</kbd>（Windows / Linux 為 <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>J</kbd>），在主畫面上開啟下載管理視窗：下載中的任務可以暫停、繼續、取消、重試，已下載的影片可以搜尋、篩選、排序，刪除的檔案會移到垃圾桶 / 資源回收筒。下載進行中時，頂端列的下載按鈕上顯示總進度；播放頁的下載彈出視窗裡也能暫停、繼續、刪除目前影片的下載。斷網時網路錯誤頁上有「觀看已下載的影片」，可以離線觀看。
- **在用戶端裡播放**：已下載的影片在播放頁裡播放，置頂、小視窗、浮動視窗照常可用，並記住播放進度。
- **下載時使用登入資訊**：預設關閉。開啟後可以下載有年齡限制、會員專屬的影片，但可能導致 Google 帳戶被暫時或永久限制。
- 請只下載你有權保存的內容。不支援正在直播的影片、付費和 DRM 內容，也不支援播放清單批次下載。下載功能目前只在 macOS 上實測過。

### 個人化與系統整合

<img src="docs/screenshots/settings.png" alt="YouTube Desktop 用戶端設定" />

- **主題**：主畫面跟隨系統、淺色或深色；播放頁可以另外設定主題。
- **介面語言**：簡體中文、繁體中文、English。首次啟動時依系統語言選擇，系統語言不在這三種裡時使用簡體中文。切換後頁面自動重新載入，不需要重新啟動。
- **視窗縮放**：50% 到 200%，共十段，可用快速鍵即時調整。
- **網路代理伺服器**：使用系統設定、不使用代理伺服器、自訂（HTTP / HTTPS / SOCKS5）。連不上 YouTube 時會顯示網路錯誤頁，可以直接在那裡開啟網路設定修改代理伺服器（會預設選取「自訂」）。
- **系統整合**：開機自動啟動；啟動即顯示系統匣圖示（macOS 選單列 / Windows 通知區域 / Linux 系統匣），系統匣選單裡可以重新整理主介面、開啟資料目錄和記錄檔目錄、重新啟動用戶端；關閉主視窗時隱藏到系統匣或結束用戶端；老闆鍵（預設 Ctrl+Shift+V，可自訂）一鍵隱藏所有視窗並暫停播放；遇到黑畫面、閃爍可以停用 GPU 加速。
- **更新**：新版本在背景下載，下載完成後頂端列的設定按鈕會出現小紅點，並在按鈕下方提示「新版本(vx)已就緒，重新啟動後生效」，重新啟動用戶端後生效，並提示「版本已更新至 vx」。主介面左下角顯示目前的版本號。

### 安全與隱私

- 網頁在 `contextIsolation` 中執行，不對網頁公開任何 Node.js 或 Electron 介面。為避免部分 Windows 使用者（尤其是安裝在 D 盤等非系統碟時）無法啟動，用戶端啟動時帶 `--no-sandbox`，不啟用 Chromium 的系統級沙箱。
- 主程序依照頁面角色、frame 和來源網址驗證每一次 IPC 呼叫；帶有網址的請求會重新分類，只接受 YouTube 影片網址。
- 只允許全螢幕、剪貼簿寫入和 DRM 三項網頁權限，通知、定位、相機、麥克風一律拒絕。
- 設定、Cookie 和記錄檔都只儲存在本機。

## 下載安裝

前往 [Releases](https://github.com/CN-Tower/youtube-desktop/releases/latest) 下載對應平台的安裝檔，或直接下載目前版本 v1.0.5：

| 平台 | 安裝檔 | 狀態 |
| --- | --- | --- |
| macOS 12 以上（Apple 晶片） | [YouTubeDesktop-macos-v1.0.5-arm64.dmg](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.5/YouTubeDesktop-macos-v1.0.5-arm64.dmg) | ✅ 已測試 |
| macOS 12 以上（Intel 晶片） | [YouTubeDesktop-macos-v1.0.5-x64.dmg](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.5/YouTubeDesktop-macos-v1.0.5-x64.dmg) | ✅ 已測試 |
| macOS 12 以上（兩種晶片通用，檔案約為兩倍大） | [YouTubeDesktop-macos-v1.0.5-universal.dmg](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.5/YouTubeDesktop-macos-v1.0.5-universal.dmg) | ✅ 已測試 |
| Windows 10 / 11（x64） | [YouTubeDesktop-windows-v1.0.5-x64.exe](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.5/YouTubeDesktop-windows-v1.0.5-x64.exe) | ✅ 已測試 |
| Windows 10 / 11（ARM） | [YouTubeDesktop-windows-v1.0.5-arm64.exe](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.5/YouTubeDesktop-windows-v1.0.5-arm64.exe) | ✅ 已測試 |
| Windows 10 / 11（x64 和 ARM 通用，檔案約為兩倍大） | [YouTubeDesktop-windows-v1.0.5.exe](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.5/YouTubeDesktop-windows-v1.0.5.exe) | ✅ 已測試 |
| Linux（x64，AppImage） | [YouTubeDesktop-linux-v1.0.5-x86_64.AppImage](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.5/YouTubeDesktop-linux-v1.0.5-x86_64.AppImage) | ✅ 已測試 |
| Linux（x64，deb） | [YouTubeDesktop-linux-v1.0.5-amd64.deb](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.5/YouTubeDesktop-linux-v1.0.5-amd64.deb) | ✅ 已測試 |
| Linux（arm64，AppImage） | [YouTubeDesktop-linux-v1.0.5-arm64.AppImage](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.5/YouTubeDesktop-linux-v1.0.5-arm64.AppImage) | ✅ 已測試 |
| Linux（arm64，deb） | [YouTubeDesktop-linux-v1.0.5-arm64.deb](https://github.com/CN-Tower/youtube-desktop/releases/download/v1.0.5/YouTubeDesktop-linux-v1.0.5-arm64.deb) | ✅ 已測試 |

Windows 安裝程式為 NSIS 安裝程式，可選擇安裝位置。

<details>
<summary><b>macOS 顯示「已損毀，無法打開」或「無法驗證開發者」</b></summary>

安裝檔目前尚未簽署和公證，macOS 會阻擋。把 App 拖進「應用程式」後，在終端機執行：

```bash
xattr -dr com.apple.quarantine "/Applications/YouTube Desktop.app"
```

也可以在「系統設定 → 隱私權與安全性」中按一下「強制打開」。

</details>

<details>
<summary><b>Windows 顯示「Windows 已保護您的電腦」</b></summary>

安裝程式目前沒有程式碼簽章，會被 SmartScreen 攔下。按一下「其他資訊 → 仍要執行」即可。

</details>

<details>
<summary><b>Linux 安裝方式</b></summary>

```bash
# AppImage（arm64 裝置把 x86_64 換成 arm64）
chmod +x YouTubeDesktop-linux-v*-x86_64.AppImage
./YouTubeDesktop-linux-v*-x86_64.AppImage

# deb（Debian / Ubuntu；arm64 裝置把 amd64 換成 arm64）
sudo apt install ./YouTubeDesktop-linux-v*-amd64.deb
```

</details>

## 快速鍵

| 位置 | 功能 | macOS | Windows |
| --- | --- | --- | --- |
| 全域 | 老闆鍵（預設，可自訂）：隱藏 / 顯示所有視窗，隱藏時暫停播放 | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd> | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd> |
| 主畫面 | 切換到播放頁 | <kbd>B</kbd> / <kbd>Ctrl</kbd>+<kbd>Tab</kbd> | <kbd>B</kbd> / <kbd>Ctrl</kbd>+<kbd>Tab</kbd> |
| 主畫面 | 上一頁 / 下一頁 | <kbd>⌘</kbd>+<kbd>[</kbd> / <kbd>⌘</kbd>+<kbd>]</kbd> | <kbd>Alt</kbd>+<kbd>←</kbd> / <kbd>Alt</kbd>+<kbd>→</kbd> |
| 主畫面 | 重新整理 | <kbd>⌘</kbd>+<kbd>R</kbd> | <kbd>Ctrl</kbd>+<kbd>R</kbd> / <kbd>F5</kbd> |
| 主畫面 | 開啟設定 | <kbd>⌘</kbd>+<kbd>,</kbd> | 頂端列的設定按鈕 |
| 主畫面 | 開啟下載管理 | <kbd>⌘</kbd>+<kbd>⇧</kbd>+<kbd>J</kbd> | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>J</kbd> |
| 播放頁 | 回到主畫面 | <kbd>A</kbd> / <kbd>B</kbd> / <kbd>Ctrl</kbd>+<kbd>Tab</kbd> | <kbd>A</kbd> / <kbd>B</kbd> / <kbd>Ctrl</kbd>+<kbd>Tab</kbd> |
| 播放頁 | 小視窗播放 / 還原 | <kbd>S</kbd> | <kbd>S</kbd> |
| 播放頁 | 離開小視窗 | <kbd>Esc</kbd> | <kbd>Esc</kbd> |
| 播放頁 | 劇院模式 / 還原 | <kbd>X</kbd> / <kbd>T</kbd> | <kbd>X</kbd> / <kbd>T</kbd> |
| 主畫面 / 播放頁 / 內建瀏覽器 | 最大化 / 還原視窗（小視窗、全螢幕時無效） | <kbd>G</kbd> | <kbd>G</kbd> |
| 播放頁（已下載的影片） | 播放 / 暫停、倒轉 / 快轉 10 秒、倒轉 / 快轉 5 秒、音量、靜音、全螢幕、跳到 0%~90%、播放速度 | <kbd>空白鍵</kbd> / <kbd>K</kbd>、<kbd>J</kbd> / <kbd>L</kbd>、<kbd>←</kbd> / <kbd>→</kbd>、<kbd>↑</kbd> / <kbd>↓</kbd>、<kbd>M</kbd>、<kbd>F</kbd>、<kbd>0</kbd>~<kbd>9</kbd>、<kbd><</kbd> / <kbd>></kbd> | 同左 |
| 所有視窗 | 放大 / 縮小 / 恢復 100% | <kbd>⌘</kbd>+<kbd>=</kbd> / <kbd>⌘</kbd>+<kbd>-</kbd> / <kbd>⌘</kbd>+<kbd>0</kbd> | <kbd>Ctrl</kbd>+<kbd>=</kbd> / <kbd>Ctrl</kbd>+<kbd>-</kbd> / <kbd>Ctrl</kbd>+<kbd>0</kbd> |

- 在搜尋框、留言框中輸入時，單一字母的快速鍵不會作用。播放器全螢幕時，<kbd>Esc</kbd> 交給 YouTube 離開全螢幕。
- Linux 的快速鍵與 Windows 相同，但目前還不支援上一頁、下一頁和重新整理快速鍵，可以改用頂端列的按鈕。
- 老闆鍵 <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd> 在其他應用程式中也有效（macOS 上是 <kbd>⌃</kbd> Control 鍵）：隱藏時正在播放的影片會暫停，再按一次顯示視窗並繼續播放；從系統匣、Dock 或工作列把視窗叫回來也會繼續播放。用戶端執行期間，其他應用程式裡的 <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd>（例如 Windows 上的「貼上為純文字」）會被它佔用；可以在「設定 → 快速鍵」中關閉老闆鍵，或換成其他組合鍵。

## 常見問題

<details>
<summary><b>可以登入 YouTube 帳號嗎？</b></summary>

可以。在 設定 → 帳戶 中點「登入」，會先使用用戶端內的登入視窗。Google 可能拒絕在內嵌瀏覽器中登入（顯示「這個瀏覽器或應用程式可能不安全」），這時可以改用其他方式：

- **透過瀏覽器登入**：用戶端以本機的 Chrome、Edge、Brave 等 Chromium 核心瀏覽器開啟登入頁（使用獨立的設定檔，不影響你自己的瀏覽器資料）。登入完成後自動同步回用戶端，並關閉瀏覽器視窗。密碼只在瀏覽器中輸入。
- **手動匯入 Cookie**：在任何瀏覽器登入 YouTube，從開發人員工具複製 `www.youtube.com` 請求的 Cookie 請求標頭，貼到設定中。Cookie 等同於登入憑證，請勿提供給他人。

登入資訊只儲存在本機，可以在 設定 → 帳戶 中登出。本專案不會嘗試繞過 Google 的安全檢查。

</details>

<details>
<summary><b>一直在載入，或顯示網路錯誤頁</b></summary>

用戶端預設使用系統的代理伺服器設定。如果系統沒有啟用代理伺服器，或你需要指定代理伺服器，請開啟「設定 → 網路」，選擇「自訂」並填寫位址，例如 `http://127.0.0.1:7890` 或 `socks5://127.0.0.1:7890`。連線 10 秒沒有回應時，用戶端會顯示網路錯誤頁，頁面上可以直接開啟網路設定並重試。

</details>

<details>
<summary><b>會擋廣告嗎？</b></summary>

會，預設開啟。YouTube Desktop 在頁面中刪除播放器資料裡的廣告，並隱藏首頁、搜尋、推薦中的廣告卡片，不更動影片本身。YouTube 偵測到廣告封鎖後可能限制播放，例如播放前多轉幾秒、跳出警告或無法播放；遇到這些情況，可以在「設定 → 一般」中關閉「封鎖廣告」。YouTube 插在影片串流中的廣告目前封鎖不了。用戶端不處理付費或 DRM 內容。

</details>

<details>
<summary><b>下載失敗，提示「YouTube 要求驗證」</b></summary>

YouTube 有時會要求下載請求「確認你不是機器人」，和網路出口有關，透過代理時更常見。用戶端會自動重試兩次，仍然失敗時可以稍後再試，或換一個代理節點。也可以在「設定 → 下載」裡開啟「下載時使用登入資訊」，但這可能導致 Google 帳戶被限制。提示「元件可能需要更新」時，到「設定 → 下載 → 元件」裡點「檢查更新」。

</details>

<details>
<summary><b>元件下載失敗，或一直停在某個百分比</b></summary>

到「設定 → 下載 → 元件」查看失敗原因（網路中斷、HTTP 狀態、校驗未通過等）。下載中斷會自動重試並保留已下載的部分，點「下載元件」重試會從斷點繼續。一直失敗時，用該區域的「手動下載」：點「開啟發佈頁」在瀏覽器下載列出的 zip，再點「從本機檔案安裝…」選擇下載好的檔案，用戶端依上游 SHA-256 校驗後安裝。具體原因也會寫在記錄檔 `main.log` 的 `[component] failed` 行裡。

</details>

<details>
<summary><b>畫面變黑、閃爍或播放卡頓</b></summary>

開啟「設定 → 一般」，勾選「停用 GPU 加速」，依照提示重新啟動用戶端。如果問題仍然存在，歡迎附上記錄檔[回報問題](https://github.com/CN-Tower/youtube-desktop/issues)。

</details>

<details>
<summary><b>資料存在哪裡？要怎麼完全刪除？</b></summary>

設定、視窗位置、Cookie 和快取都儲存在本機的資料夾中，記錄檔位於其中的 `logs/main.log`；下載紀錄在 `downloads.json`，下載元件在 `components/`。下載的影片本身在你選擇的儲存位置（預設是系統「下載」資料夾裡的 `youtube-desktop` 子資料夾），刪除資料夾不會刪除它們：

| 平台 | 資料夾 |
| --- | --- |
| macOS | `~/Library/Application Support/YouTube Desktop` |
| Windows | `%APPDATA%\YouTube Desktop` |
| Linux | `~/.config/YouTube Desktop` |

解除安裝後刪除這個資料夾，就能清除全部資料。

</details>

## 參與開發

### 環境需求

- Node.js `^20.19.0` 或 `>=22.12.0`
- pnpm 10（可以用 `corepack enable` 啟用）

### 在本機執行

```bash
git clone https://github.com/CN-Tower/youtube-desktop.git
cd youtube-desktop
pnpm install
pnpm dev
```

如果所在網路無法連上 YouTube，且系統沒有啟用代理伺服器，可以臨時指定：

```bash
YTDC_PROXY=http://127.0.0.1:7890 pnpm dev
```

第一次執行時 Electron 會下載執行檔。下載太慢可以用 `ELECTRON_MIRROR` 指定鏡像站。

### 常用指令

| 指令 | 作用 |
| --- | --- |
| `pnpm dev` | 啟動開發環境 |
| `pnpm dev:watch` | 啟動開發環境，主程序程式碼修改後自動重新啟動 |
| `pnpm typecheck` | 型別檢查（主程序、preload、頁面程式碼） |
| `pnpm test` | 執行單元測試 |
| `pnpm build` | 建置並打包目前作業系統的安裝檔，輸出到 `dist/` |
| `pnpm build:mac` / `build:win` / `build:linux` | 建置並打包指定平台 |

### 運作原理

```mermaid
flowchart LR
    Main["主程序<br/>視窗編排 · 導覽分流 · IPC 驗證 · 工作階段與設定"]
    MainPage["主畫面<br/>youtube.com"]
    Player["播放頁<br/>youtube.com/watch"]
    Browser["內建瀏覽器<br/>站外頁面"]
    Main -->|"preload 注入頂端列、按鈕、設定"| MainPage
    Main -->|"preload 注入播放頁頂端列、小視窗"| Player
    Main --> Browser
    MainPage -->|"jsb · IPC"| Main
    Player -->|"jsb · IPC"| Main
```

```text
src/
├─ main/      主程序：視窗與檢視、導覽分流、IPC 驗證、工作階段、設定、更新
├─ preload/   只建立 IPC 橋接（jsb），再啟動對應頁面的程式碼
├─ render/    注入 YouTube 頁面的程式碼，以及用 Vue 撰寫的設定介面
└─ shared/    主程序和頁面共用：IPC 合約、網址分類、設定結構、多語系
resources/    本機頁面：啟動頁、網路錯誤頁、載入畫面、內建瀏覽器頂端列
docs/         架構文件與技術方案
```

想深入了解，請閱讀[架構文件](docs/architecture.md)和[技術方案](docs/youtube-desktop.md)；更新機制請見[增量更新](docs/updater-patch.md)和[全量更新](docs/updater-app.md)。這些文件都是簡體中文。

### 貢獻程式碼

歡迎提交 Issue 和 Pull Request。

1. Fork 本儲存庫，從 `master` 建立新分支。
2. 修改後執行 `pnpm typecheck` 和 `pnpm test`。
3. 提交 Pull Request，說明修改內容和驗證方式。涉及介面的修改，請附上螢幕截圖。

YouTube 改版造成按鈕錯位、影片沒有被攔截時，通常要修改 `src/render/shared/selectors.ts` 中的選擇器或 `src/render/shared/css/` 中的樣式，排查方式請見[架構文件第 13.3 節](docs/architecture.md#133-适配-youtube-改版)。回報問題時附上記錄檔（`logs/main.log`）能幫助更快找到原因，提交前請確認其中沒有個人資訊。

## 路線圖

- [x] 單視窗 / 多視窗模式，切換時保留播放進度
- [x] 置頂、小視窗播放、浮動視窗
- [x] 內建瀏覽器
- [x] 主題、介面語言、視窗縮放、網路代理伺服器
- [x] macOS、Windows、Linux 安裝檔
- [x] 繁體中文介面
- [x] 增量更新：在背景下載新版本，重新啟動後生效
- [x] 影片下載、下載管理、離線觀看
- [ ] Windows、Linux 實機測試
- [ ] macOS 簽署與公證、Windows 程式碼簽章
- [ ] 安裝檔自動更新（全量更新）
- [ ] 端對端自動化測試
- [ ] Linux 上一頁、下一頁、重新整理快速鍵

## Star History

<a href="https://star-history.com/#CN-Tower/youtube-desktop&Date">
  <img src="https://api.star-history.com/svg?repos=CN-Tower/youtube-desktop&type=Date" alt="Star History Chart" width="600" />
</a>

## 貢獻者

<a href="https://github.com/CN-Tower/youtube-desktop/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=CN-Tower/youtube-desktop" alt="Contributors" />
</a>

## 致謝

YouTube Desktop 建立在這些優秀的開源專案之上：[Electron](https://www.electronjs.org/)、[electron-vite](https://electron-vite.org/)、[Vue](https://vuejs.org/)、[electron-builder](https://www.electron.build/)、[electron-updater](https://www.electron.build/auto-update)、[electron-store](https://github.com/sindresorhus/electron-store)、[electron-log](https://github.com/megahertz/electron-log)、[Material Icons](https://fonts.google.com/icons)。下載功能使用 [yt-dlp](https://github.com/yt-dlp/yt-dlp) 和 [FFmpeg](https://ffmpeg.org/)，它們在第一次使用時另外下載，依各自的授權條款（yt-dlp 執行檔為 GPLv3+，FFmpeg 為 GPL）散布。

## 免責聲明

YouTube Desktop 是第三方開源專案，與 YouTube、Google LLC 沒有任何關聯，也未獲得其認可或贊助。YouTube 是 Google LLC 的商標，YouTube 及相關內容的著作權歸 Google LLC 及各內容創作者所有。

本專案的授權條款只適用於本專案的原始碼，不適用於透過本用戶端存取的任何內容，也不適用於下載功能使用的 yt-dlp、FFmpeg。使用時請遵守 [YouTube 服務條款](https://www.youtube.com/t/terms)，只下載你有權保存的內容。因使用本專案產生的任何問題（包括但不限於帳號受限），維護者概不負責。如有不妥之處，請透過 [Issue](https://github.com/CN-Tower/youtube-desktop/issues) 聯絡。

## 授權條款

[MIT](LICENSE) © 2026 CN-Tower
