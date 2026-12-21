# 视频下载技术方案

| 项目 | 内容 |
| --- | --- |
| 状态 | 草案，2026-12-10，待评审。2026-12-15 补充下载管理页（第 10 节）和本地播放（第 11 节）。2026-12-17 实现 M1~M3，实现说明、和本文不同的地方、M0 结论见 [2026-12-17-download-videos_changes.md](2026-12-17-download-videos_changes.md)。同日组件分发改为客户端直接从上游（GitHub Release、ffmpeg.martin-riedl.de）下载、不验签名：6.3 的签名清单和 `on: false` 开关、6.6 的 `manifest.json` 不再采用，现行做法见 [docs/components.md](../docs/components.md)。同日下载管理改为主页面上的 modal（接近 10.1 的方案 C，不再导航到 `downloads.html`），9.2 的下载列表去掉，主界面下载按钮一直显示、点击直接打开下载管理，见 [2026-12-17-download-videos_changes.md](2026-12-17-download-videos_changes.md) 第 2 节第 2 条 |
| 读者 | 参与开发、评审和维护本项目的工程师 |
| 前置阅读 | [docs/architecture.md](../docs/architecture.md)（文中"架构 x.y"）、[docs/youtube-desktop.md](../docs/youtube-desktop.md)（文中"方案 x.y"） |
| 调研时间点 | 2026-12-10。版本号、体积、默认行为都按这一天的上游状态记录，第 20 节列出来源 |
| 结论 | 用 yt-dlp 子进程下载，FFmpeg 合并。两者作为"组件"在首次使用时下载，不打进安装包，按我们自己签名的清单独立更新。yt-dlp 需要的 JS 运行时直接用客户端自带的 Electron（`ELECTRON_RUN_AS_NODE`）。下载好的视频在主窗口的本地管理页里管理，在播放页里通过只对播放页分区开放、按令牌授权的 `ytdc-media://` 协议播放 |

---

## 1. 背景与范围

本方案新增视频下载功能；"不处理付费 / DRM 内容"保持不变，方案 17.2 的约束也不变：不伪造或自行生成 PoToken，不改写、不拦截 YouTube 播放器和 BotGuard 的脚本。

### 1.1 一期目标

- 在播放页 header 上一键下载当前视频，可以选画质，也可以只下载音频。
- 主界面有下载列表：显示进度、速度、剩余时间，可以暂停、继续、取消、重试、播放、在文件夹中显示。
- 下载管理页：浏览、搜索、筛选已下载的视频，删除文件，断网时也能打开（第 10 节）。
- 播放页可以播放已下载的视频，小窗、悬浮窗、固定照常可用，记住播放进度（第 11 节）。
- 首次使用时自动安装组件，之后组件独立更新，不依赖客户端发版。
- 下载走客户端的代理设置。
- 可选：下载时使用客户端的登录信息，默认关闭。
- macOS、Windows、Linux 都提供。

### 1.2 一期不做

| 项 | 原因 |
| --- | --- |
| 播放列表、频道批量下载 | 游客身份大约每小时 300 个视频就会被限流（yt-dlp wiki），批量下载需要单独设计节流和失败重试 |
| 正在直播、未开播的视频 | 录制直播是另一套流程（`--live-from-start`、无固定结束点）。已结束的直播回放可以下载 |
| 字幕、章节 | 二期再加，参数层面只是多几个 yt-dlp 选项 |
| DRM、付费内容 | yt-dlp 本身不支持 DRM，也不在本项目的范围内 |
| PO Token 生成 | 违反方案 17.2。只使用不需要 PO Token 的播放器客户端（3.2） |
| 主界面视频卡片右键下载、主界面内的 Shorts 下载 | 入口先只放在播放页。Shorts 用"在播放页中打开"后可以下载 |
| 自定义 yt-dlp 参数、使用系统里已装的 yt-dlp / FFmpeg | 版本和配置不受控，问题难排查 |
| 扫描保存目录、导入客户端以外下载的文件 | 管理页只管理客户端自己下载的记录。文件被改名或移走后不追踪 |
| 管理页批量选择、批量删除 | 先做单个删除 |
| 本地播放的自动连播、播放队列、字幕 | 一期不下载字幕；连播要另外设计播放队列 |
| 本地播放的自绘控制条 | 一期用 Chromium 自带的 `<video controls>` |

---

## 2. 方案总览

```mermaid
flowchart LR
    subgraph Pages["页面（隔离世界）"]
        PH["播放页 header<br/>下载按钮 + 画质弹层"]
        MH["主界面 masthead<br/>下载按钮 + 下载列表"]
        ST["设置 modal<br/>'下载'分组"]
        DP["下载管理页<br/>主窗口里的本地页面"]
        LP["本地播放页<br/>播放页里的本地页面"]
    end
    subgraph Main["主进程"]
        DS["DownloadService<br/>队列、并发、持久化、推送"]
        RN["Runner<br/>一个任务一个 yt-dlp 进程"]
        CM["ComponentManager<br/>清单验签、安装、更新"]
        LB["Library<br/>downloads.json、缩略图、删除"]
        MP["ytdc-media 协议<br/>只在播放页分区，令牌 + Range"]
    end
    subgraph Child["子进程"]
        YT["yt-dlp（onedir）"]
        JS["Electron 以 Node 模式运行<br/>--permission，解 YouTube 播放器的签名"]
        FF["ffmpeg / ffprobe<br/>合并、转封装、提取音频"]
    end
    CDN["组件清单与下载地址<br/>cntower.org.cn / GitHub Releases"]
    YTS["YouTube / googlevideo"]

    PH -->|"download:probe / start"| DS
    MH -->|"download:list / control"| DS
    ST -->|"download:choose-dir 等"| DS
    DS --> RN --> YT
    YT --> JS
    YT --> FF
    YT --> YTS
    DS --> CM --> CDN
    DS --> LB
    DP -->|"download:list / play / thumb / delete-file"| LB
    LP -->|"local:open / position"| LB
    LP -->|"video 元素请求文件"| MP
```

| 部分 | 选择 | 主要理由 |
| --- | --- | --- |
| 下载引擎 | yt-dlp 独立可执行文件，子进程调用 | 维护最活跃，约两周一个版本，YouTube 改动后修得最快；主流 Electron / Tauri 下载器都这么做（3.3） |
| 合并与转码 | FFmpeg（ffmpeg + ffprobe） | YouTube 1080p 以上只有音视频分离的流，必须合并 |
| JS 运行时 | 客户端自己的 Electron 可执行文件，以 Node 24 模式运行 | yt-dlp 2025 年起要求外部 JS 运行时；Electron 45.6.1 内置 Node 24.23.0，满足 yt-dlp 对 Node ≥ 22 的要求，不用再下载 Deno |
| 分发 | 首次使用时下载，按签名清单更新 | 安装包体积、GPL 二进制和应用本体分开、yt-dlp 的更新频率远高于客户端发版（6.1） |
| 界面 | 播放页弹层选画质，主界面下拉面板看进度，主窗口里的本地管理页管理已下载的视频 | 下载动作发生在看视频的时候，进度和管理放在常驻的主界面；管理页是本地页面，断网时也能用（10.1） |
| 本地播放 | 在现有播放页里加载本地播放页，`<video>` + `ytdc-media://` 协议 | 小窗、悬浮窗、固定、窗口模式切换直接沿用；文件路径不交给页面（11.1） |

下载功能本身（主进程、preload、页面代码）都是纯 JS，在 app.asar 里，可以通过增量更新发布（[updater-patch.md](../docs/updater-patch.md)）。不改 `src/index.ts`，不改 Electron 版本。

---

## 3. 调研与选型

### 3.1 为什么不直接保存播放器自己的视频流

YouTube 网页播放器已经改用 SABR 协议：播放器用 protobuf 格式的 POST 请求拉流，服务端返回 UMP 格式的分片，网页客户端拿到的播放信息里没有可直接下载的格式地址（yt-dlp issue #12482，2025-02 起；PO Token Guide 对 `web` 客户端的描述是"Only SABR formats available"）。

从播放器的网络请求里截流有三个问题：

- Electron 的 `webRequest` 读不到响应体，只能在页面里 hook `fetch`，这违反方案 17.2"不改写、不拦截播放器脚本"。
- 分片只覆盖播放器按自适应码率选中的画质和已经缓冲的时间段，拿不到完整的指定画质文件。
- UMP / SABR 是未公开的协议，FreeTube 就是因为 SABR 让下载功能失效，在 0.24.0-beta（2026-01）移除了下载（PR #8543）。

所以下载要另起一条通道，不复用页面里的播放。

### 3.2 候选库

| 方案 | 现状（2026-12-10） | 结论 |
| --- | --- | --- |
| **yt-dlp**（Python，独立可执行文件） | 最新 2026.12.06。默认播放器客户端为 `tv_samsung,visionos`，两者都不需要 PO Token；没有 JS 运行时时只用 `visionos`。需要外部 JS 运行时（Deno / Node / QuickJS / Bun）执行 YouTube 播放器脚本求签名，解算脚本 yt-dlp-ejs 已打进官方可执行文件。源码是 Unlicense，PyInstaller 打包的可执行文件整体按 GPLv3+ 授权 | **采用** |
| **YouTube.js**（youtubei.js，MIT） | v18.3.0，维护活跃。`download()` 还在，但作者在 #1171 里说很多示例已经不能用，#1123（SABR 响应里没有可解密的地址）未解决。解签名要调用方自己提供 JS 求值器（`Platform.shim.eval`），在主进程里安全地执行远程脚本需要 isolated-vm 这类原生模块。配合 LuanRT/googlevideo（SABR 客户端，v5.2.0）能拉流，但 PO Token 要靠 bgutils-js 跑 BotGuard 生成 | 不采用：可靠性不够，PO Token 路线违反方案 17.2，原生模块不能走增量更新 |
| **@distube/ytdl-core v5** | 2026-10-22 重写后复活，最新 5.2.2。声称支持纯 SABR 格式、本地解签名、在 worker 里生成 PO Token；依赖 jsdom、bgutils-js、googlevideo | 不采用：只有 7 周历史，同样靠生成 PO Token |
| **ytdl-core**（fent） | 2023-07 起停止开发，README 指向 @distube/ytdl-core | 不采用 |
| **youtube-dl-exec**（Node 包装） | 维护中（3.1.20）。安装时下载 yt-dlp，非 Windows 平台用 zipimport 版，需要系统有 Python ≥ 3.11 | 不采用：用户机器不保证有 Python；包装层本身只是 spawn |
| **yt-dlp-wrap** | npm 上已标记废弃，仓库 404 | 不采用 |

不用包装库，自己 spawn。参数构造和进度解析是几十行的纯函数，放在 `src/shared` 里写单元测试，比依赖一个包装库更好控制。

### 3.3 参考实现

| 项目 | 技术栈 | 引擎与组件分发 | 可借鉴的点 |
| --- | --- | --- | --- |
| aandrew-me/ytDownloader（GPL-3.0，v4.2.0） | Electron 44 | yt-dlp 子进程。首次运行从 GitHub 下载到 `~/.ytDownloader`，用 `--update-to` 更新；FFmpeg 打进安装包 | PR #654（2026-11-29）：JS 运行时依次尝试系统 Deno / Node、`ELECTRON_RUN_AS_NODE` 下的 Electron 自身、打包的 Node |
| jely2002/youtube-dl-gui（Open Video Downloader v3，AGPL-3.0） | Tauri（Vue 3 + Rust） | yt-dlp 子进程。运行时按 GitHub Pages 上的清单下载，清单用 ed25519 签名（公钥写在程序里），每个文件校验 SHA-256；用 yt-dlp 的 **onedir zip**，另带 ffmpeg、Deno | 签名清单 + onedir 的组合，本方案照搬 |
| nexmoe/VidBee（MIT，v2.6.0） | Electron 43 | yt-dlp 子进程，`--ignore-config --update-to stable` 更新，失败时直接下载 GitHub 最新版并记录 SHA-256 | macOS 上用 `<App> Helper` 可执行文件以 Node 模式运行，避免子进程在 Dock 出现图标；Node 不满足时回退到固定版本的 QuickJS-ng |
| imputnet/cobalt（AGPL-3.0） | Node 服务 | youtubei.js 17 + isolated-vm 求值器，默认 IOS 客户端，ffmpeg-static 合并 | 说明纯 JS 路线可行，但需要原生模块和会话服务；2026-04 后提交变少 |
| FreeTube | Electron 45 | 播放用 youtubei.js + googlevideo + shaka-player | 下载功能因 SABR 已移除（3.1） |

### 3.4 关键事实（本机已验证）

在本仓库的开发环境（Electron 45.6.1，macOS）里验证过：

| 验证项 | 结果 |
| --- | --- |
| `ELECTRON_RUN_AS_NODE=1 Electron --version` | 输出 `v24.23.0`。yt-dlp 用 `^v(\S+)` 解析版本，能识别 |
| `ELECTRON_RUN_AS_NODE=1 "Electron Helper" --version` | 同样输出 `v24.23.0`，Helper 可执行文件也能以 Node 模式运行 |
| `--permission -`，从标准输入读脚本 | 能执行（yt-dlp 调用 Node 的方式就是这样） |
| `--permission` 下读文件、启动子进程 | 都抛出 `ERR_ACCESS_DENIED` |
| `electron-builder.js` 是否配置了 fuses | 没有，`runAsNode` fuse 保持默认的开启状态 |

本地播放相关的验证见 11.6。

---

## 4. 模块划分

```text
src/shared/download.ts        纯函数：类型、画质预设 → 参数、进度行解析、错误分类、
                              下载地址规范化、PAC 结果 → 代理地址、Netscape Cookie 序列化、格式汇总
src/main/download/
  index.ts                    DownloadService：任务队列、并发、持久化、推送、防休眠、退出处理
  runner.ts                   单个任务：拼参数、启动 yt-dlp、解析输出、结束进程树
  probe.ts                    yt-dlp -J 读取视频信息，按视频 ID 缓存 10 分钟
  components.ts               ComponentManager：清单拉取与验签、下载、解压、自检、版本切换
  runtime.ts                  JS 运行时路径、子进程环境变量
  cookies.ts                  导出登录 Cookie 到临时文件，任务结束删除
  library.ts                  下载记录（downloads.json）、文件是否存在、缩略图缩放与缓存、移到废纸篓
  media-protocol.ts           ytdc-media 协议：令牌、Range（11.2）
src/main/update/archive.ts    增加 extractZip：多文件、权限位、符号链接、防目录穿越
src/main/ipc-router.ts        allowLocalPage 按角色登记（10.5）
src/main/windows/main-window.ts   管理页地址登记、openDownloadsPage（10.2）
src/main/windows/player-host.ts   openLocal、readResume 支持本地播放页（11.4）
resources/downloads.html      管理页（主窗口加载）
resources/local-player.html   本地播放页（播放页加载）
src/render/download/          画质弹层（播放页）、下载列表面板（主界面），Vue + closed Shadow DOM
src/render/downloads/         管理页的 Vue 应用
src/render/player/shell.ts    从 player/index.ts 拆出的通用部分：状态、header、悬浮条、小窗与悬浮窗、客户端快捷键（11.3）
src/render/player/local.ts    本地播放页
src/render/player/header.ts   下载按钮
src/render/main/masthead.ts   下载按钮
src/render/settings/App.vue   "下载"分组
tests/unit/download.spec.ts   src/shared/download.ts 的单元测试
```

`src/shared/download.ts` 另外放管理页和本地播放用到的纯函数：`parseRange`、`filterLibrary` / `sortLibrary`、`qualityLabel`（按短边出画质标签）、`resumePosition`（10s 到结束前 10s 才续播）、本地播放页地址的生成和解析。

依赖方向不变：主进程和页面都只引用 `src/shared/download.ts`；页面不接触任何文件路径和子进程。

---

## 5. 下载流程

### 5.1 主路径

```mermaid
sequenceDiagram
    autonumber
    participant U as 用户
    participant PP as 播放页（隔离世界）
    participant DS as DownloadService
    participant CM as ComponentManager
    participant Y as yt-dlp
    participant MP as 主页面

    U->>PP: 点击 header 的下载按钮
    PP->>DS: invoke download:components
    alt 组件未安装
        DS-->>PP: missing（附下载体积）
        U->>PP: 点击"下载组件"
        PP->>CM: invoke download:install-components
        CM-->>PP: push download:components-state（进度）
    end
    PP->>DS: invoke download:probe { url }
    DS->>DS: downloadTarget(url)：classify 为 video，按视频 ID 重建地址
    DS->>Y: yt-dlp -J（60s 超时）
    Y-->>DS: 视频信息 JSON
    DS-->>PP: 标题、时长、直播状态、各画质是否可用和大约体积
    U->>PP: 选画质，点"下载"
    PP->>DS: invoke download:start { url, quality }
    DS->>DS: 去重、检查磁盘空间、入队，写回默认画质
    DS->>Y: 有空位时启动下载进程
    loop 每 0.5s
        Y-->>DS: YTDC_P 进度行
        DS-->>MP: push download:tasks（最多每秒 4 次）
        DS-->>PP: push download:tasks
    end
    Y-->>DS: YTDC_FILE 最终路径，退出码 0
    DS->>DS: 标记完成，写入 electron-store，系统通知
```

`download:probe` 不阻塞下载：弹层打开时立即显示所有画质，探测结果回来后再把不可用的画质置灰、补上体积。用户不等探测完成就点"下载"也可以，yt-dlp 会自己选择不超过上限的最高画质。

一个视频会请求两次（探测一次，下载一次）。一期接受这个开销，离限流阈值很远。以后要省掉一次，可以把探测得到的 JSON 存成临时文件，下载时用 `--load-info-json`。

### 5.2 下载地址规范化

页面传来的地址只当作线索。主进程用 `downloadTarget(url)`（`src/shared/download.ts`）处理：

1. 调用 `classify(url)`，结果不是 `video` 就拒绝。
2. 从规范化后的地址里取视频 ID：`/watch?v=ID`、`/shorts/ID`、`/live/ID`。只有 `list` 没有 `v` 的播放列表地址拒绝。
3. 用 `^[A-Za-z0-9_-]{11}$` 校验 ID，重建为 `https://www.youtube.com/watch?v=ID`，丢掉 `list`、`t` 等全部参数。

传给 yt-dlp 的永远是重建后的地址，并且放在 `--` 之后。

### 5.3 任务状态

```mermaid
stateDiagram-v2
    state "排队" as Queued
    state "进行中" as Running {
        state "解析" as Extract
        state "下载视频" as Video
        state "下载音频" as Audio
        state "合并 / 后处理" as Post
        [*] --> Extract
        Extract --> Video
        Video --> Audio
        Audio --> Post
        Extract --> Post: 单文件格式
    }
    state "已暂停" as Paused
    state "已完成" as Done
    state "失败" as Failed
    state "已取消" as Canceled

    [*] --> Queued: 开始下载
    Queued --> Running: 有空闲并发
    Running --> Done: 退出码 0 且拿到文件路径
    Running --> Failed: 退出码非 0
    Running --> Paused: 用户暂停、退出客户端
    Paused --> Queued: 继续
    Failed --> Queued: 重试
    Queued --> Canceled: 取消
    Running --> Canceled: 取消
    Paused --> Canceled: 取消
```

- 暂停：结束 yt-dlp 进程，保留 `.part` 文件。继续：用同样的参数重新启动，yt-dlp 默认 `--continue`，从断点续传。
- 取消：结束进程，删除这个任务的中间文件（`.part`、`.ytdl`、`.f<格式>.<扩展名>`）。中间文件的命名在 M1 实测确认后写进代码。
- 客户端启动时，上次处于"进行中"的任务一律改成"已暂停"，不自动继续。
- 进行中的子阶段只用于界面显示，不持久化。

---

## 6. 组件

### 6.1 为什么不打进安装包

| 因素 | 说明 |
| --- | --- |
| 体积 | 当前安装包每个架构约 116~128 MB（`dist/` 里的 0.1.1）。yt-dlp onedir 包 23~54 MB，FFmpeg 再加几十 MB，安装包会大 40%~100%，而大部分用户可能从不下载 |
| 更新频率 | yt-dlp 约两周一个版本，YouTube 一改就要跟。全量更新还没打通（`publish: null`），增量更新只能换 app.asar，带不了平台相关的二进制（[updater-patch.md](../docs/updater-patch.md)"能更新什么"） |
| 许可 | yt-dlp 可执行文件和 FFmpeg 的 GPL 构建都是 GPL。作为独立程序在运行时下载、通过命令行调用，和 MIT 的客户端本体分开分发，边界最清楚（第 14 节） |

### 6.2 组件来源

| 组件 | 平台 | 文件 | 体积 |
| --- | --- | --- | --- |
| yt-dlp | macOS（universal，10.15+） | `yt-dlp_macos.zip` | 54.2 MB |
| | Windows x64 / arm64 | `yt-dlp_win.zip` / `yt-dlp_win_arm64.zip` | 23.9 / 23.2 MB |
| | Linux x64 / arm64 | `yt-dlp_linux.zip` / `yt-dlp_linux_aarch64.zip` | 41.2 / 40.8 MB |
| FFmpeg | macOS arm64 / x64 | ffmpeg.martin-riedl.de 的构建（签名并公证）。Intel 版的正式版构建到 2027-01 停止 | 待 M0 实测 |
| | Windows x64 / arm64、Linux x64 / arm64 | yt-dlp/FFmpeg-Builds 的 GPL 静态构建（win64、winarm64、linux64、linuxarm64） | 待 M0 实测 |

选择理由：

- **yt-dlp 用 onedir zip，不用单文件版。** 单文件版每次启动都要把整个 Python 环境解压到临时目录，每个任务多等几秒，在 Windows 上也更容易被杀毒软件误报。onedir 版不支持 yt-dlp 的自更新（`-U`），但我们本来就不用它自更新（6.4）。Open Video Downloader 也选的 onedir。
- **FFmpeg 只取 `ffmpeg` 和 `ffprobe` 两个文件**，由发布脚本重新打成 zip 放到我们自己的服务器上。上游压缩包里还有 ffplay、文档、动态库版本，Windows 上整包 206 MB。
- **macOS 没有 yt-dlp/FFmpeg-Builds 的构建**（它的 README 写明不提供），ffmpeg-static 的 macOS arm64 二进制来自 osxexperts.net，来源无法核实，所以用 martin-riedl.de。
- ffmpeg-static（npm 5.3.0）没有 Windows arm64 版本，FFmpeg 也是 6.1.1，比较旧，不用。

首次使用要下载的总量按清单里的 `size` 显示在界面上，不在代码里写死。M0 实测后如果总量超过约 100 MB，二期考虑自建精简版 FFmpeg：只编译 mux / demux、AAC、MP3 和封面图需要的部分，体积预计在 10 MB 以内，还可以用 LGPL 授权，代价是要维护 6 个目标平台的构建流水线。

### 6.3 组件清单

清单放在 `https://cntower.org.cn/youtube/components.json`，和增量更新的 `update.json` 同一个服务器，旁边放一个分离的签名文件 `components.json.sig`。

```json
{
  "on": true,
  "message": "",
  "components": {
    "yt-dlp": {
      "version": "2026.12.06",
      "files": {
        "darwin-arm64": { "url": "https://github.com/yt-dlp/yt-dlp/releases/download/2026.12.06/yt-dlp_macos.zip", "sha256": "…", "size": 56832000, "entry": "…" },
        "darwin-x64":   { "url": "…/yt-dlp_macos.zip", "sha256": "…", "size": 56832000, "entry": "…" },
        "win32-x64":    { "url": "…/yt-dlp_win.zip", "sha256": "…", "size": 25060000, "entry": "…" },
        "win32-arm64":  { "url": "…/yt-dlp_win_arm64.zip", "sha256": "…", "size": 24330000, "entry": "…" },
        "linux-x64":    { "url": "…/yt-dlp_linux.zip", "sha256": "…", "size": 43200000, "entry": "…" },
        "linux-arm64":  { "url": "…/yt-dlp_linux_aarch64.zip", "sha256": "…", "size": 42780000, "entry": "…" }
      }
    },
    "ffmpeg": {
      "version": "8.0.1",
      "files": {
        "darwin-arm64": { "url": "https://cntower.org.cn/youtube/components/ffmpeg-darwin-arm64-8.0.1.zip", "sha256": "…", "size": 0, "entry": "ffmpeg" }
      }
    }
  }
}
```

示例里的体积、FFmpeg 版本和地址是占位，以发布时的实际文件为准。

| 字段 | 说明 |
| --- | --- |
| `on` | `false` 时客户端关闭下载功能，显示 `message`（为空时显示默认文案）。用于上游出现坏版本或者需要整体下线的情况 |
| `version` | 组件版本，只用于显示和目录名。客户端总是安装清单里的版本，清单改成旧版本就是回滚 |
| `files` | 键为 `process.platform-process.arch`。当前平台没有条目时，这个平台不能下载 |
| `url` | 必须是 https。可以直接指向 GitHub Releases，也可以指向自己的镜像。文件内容由 `sha256` 固定，下载地址换了也不影响校验 |
| `sha256` / `size` | 下载后先比对大小和 SHA-256，再解压 |
| `entry` | 可执行文件在 zip 里的相对路径。yt-dlp onedir 包内的实际路径在 M0 时确认 |

**签名**：`components.json.sig` 是对 `components.json` 原始字节的 ed25519 签名，base64 编码。客户端用 Node 自带的 `crypto.verify(null, data, publicKey, sig)` 验证，公钥写在 `src/main/download/components.ts` 里，验证通过后才 `JSON.parse`。私钥不进仓库，只放在发布机器或 CI 的密钥里。

为什么组件要签名而 `update.json` 现在没有：组件是直接执行的二进制，清单服务器一旦被入侵，所有开启过下载的客户端都会运行攻击者的程序。https 加上清单里的 SHA-256 只能防传输过程中被篡改，防不住服务器本身被改。增量更新是否也加签名不在本方案范围内，可以以后用同一把密钥补上。

**发布流程**：上游 yt-dlp 发布新版本后，

1. 下载新版本各平台的 onedir zip，以及 `SHA2-256SUMS` 和 `SHA2-256SUMS.sig`，用 yt-dlp 仓库里的 `public.key` 验证 GPG 签名，再核对每个文件的哈希。
2. 在一台机器上用新版本跑一遍第 17 节的冒烟用例。
3. 改 `components.json`，重新签名，上传 `components.json` 和 `.sig`。

前两步可以做成定时运行的 GitHub Action，第 3 步保留人工确认。

### 6.4 安装与更新

```mermaid
flowchart TD
    A["触发：用户点'下载组件'；<br/>已安装时：启动 30s 后、每 6 小时、<br/>任务因 extractor / http-403 失败后"] --> B["拉取 components.json 和 .sig<br/>走 youtube 分区，跟随客户端代理"]
    B --> C{"ed25519 验签"}
    C -- 失败 --> X["记日志，保持现有版本"]
    C -- 通过 --> D{"on 为 true？"}
    D -- 否 --> OFF["关闭下载功能，显示 message"]
    D -- 是 --> E{"当前平台的版本和本地 current 一致？"}
    E -- 是 --> Z["结束"]
    E -- 否 --> F["下载到 components/.tmp<br/>比对 size、sha256"]
    F -- 不一致 --> X
    F -- 一致 --> G["解压到 components/名称/版本/<br/>恢复权限位和符号链接，防目录穿越"]
    G --> H["自检：yt-dlp --version、ffmpeg -version，30s 超时"]
    H -- 失败 --> X
    H -- 通过 --> I["原子写入 current.json<br/>新任务使用新版本"]
    I --> J["下次启动时删除不在使用的旧版本<br/>保留上一个版本"]
```

- 不使用 yt-dlp 的 `-U` / `--update-to`。版本由清单统一控制，可以暂缓有问题的上游版本，也可以回滚。
- 版本按目录隔离，安装新版本时正在运行的任务不受影响。
- 只有安装过组件的客户端才定时检查清单，没用过下载功能的用户不产生请求。
- 组件下载走 `youtubeSession()` 的 fetch，跟随客户端的代理设置。增量更新现在用的 `net.fetch` 走默认分区，默认分区没有设置客户端代理，这里不照搬。
- 清单拉取失败（离线、被墙）时，用上次验签通过并保存在本地的 `manifest.json`，已安装的组件照常使用。

### 6.5 解压

`src/main/update/archive.ts` 现在只能从 zip 里取出一个文件。增加 `extractZip(zip, destDir)`：

- 支持 store 和 deflate，与现有实现相同，不支持 ZIP64 和加密。
- 按 central directory 的外部属性恢复 Unix 权限位（可执行位）；属性是 `S_IFLNK` 的条目按符号链接创建，链接目标也要在 `destDir` 之内。
- 每个条目的路径先 `path.resolve` 到 `destDir` 下，结果不在 `destDir` 内（`../`、绝对路径、Windows 盘符）就整体失败。
- 先解压到 `<版本>.tmp`，全部成功后再改名为 `<版本>`。

macOS 的 onedir 包里可能有 Python.framework 的符号链接，M0 用 `yt-dlp_macos.zip` 实测。

### 6.6 本地文件

```text
userData/components/
  manifest.json              最近一次验签通过的 components.json（附带 .sig）
  current.json               { "yt-dlp": "2026.12.06", "ffmpeg": "8.0.1" }
  yt-dlp/2026.12.06/…        onedir 解压结果
  ffmpeg/8.0.1/ffmpeg、ffprobe
  cache/                     yt-dlp 的 --cache-dir（播放器脚本的解算缓存）
  .tmp/                      下载中的压缩包，启动时清空
```

---

## 7. 调用 yt-dlp

### 7.1 参数

参数由 `buildArgs(opts)`（`src/shared/download.ts`）生成，`runner.ts` 用参数数组 `spawn`，不经过 shell。

```text
<yt-dlp>
  --ignore-config --no-plugin-dirs                    # 不读用户自己的 yt-dlp 配置和插件
  --cache-dir <userData>/components/cache
  --no-js-runtimes --js-runtimes node:<JS 运行时路径>  # 7.2
  --ffmpeg-location <ffmpeg 所在目录>
  --proxy <代理地址或空字符串>                          # 7.5
  [--cookies <临时目录>/cookies.txt]                   # 7.6，默认不传
  --no-playlist --no-mtime --windows-filenames
  --color never --newline --progress --progress-delta 0.5 --no-simulate
  <画质参数>                                           # 7.3
  -P <保存目录> -o "%(title).150B [%(id)s].%(ext)s"
  --write-thumbnail --convert-thumbnails jpg           # 管理页的缩略图（10.4）
  -P "thumbnail:<userData>/downloads/thumbs" -o "thumbnail:<记录 ID>.%(ext)s"
  --progress-template "download:YTDC_P %(progress.{status,downloaded_bytes,total_bytes,total_bytes_estimate,speed,eta,fragment_index,fragment_count})j %(info.format_id)j"
  --progress-template "postprocess:YTDC_PP %(progress.{status,postprocessor})j"
  -O "video:YTDC_INFO %(.{id,title,channel,duration,live_status,format_id,filesize_approx,width,height})j"
  -O "after_move:YTDC_FILE %(filepath)j"
  -- https://www.youtube.com/watch?v=<ID>
```

| 参数 | 原因 |
| --- | --- |
| `--ignore-config --no-plugin-dirs` | 用户机器上可能装着自己的 yt-dlp 和配置、插件，不能影响客户端的行为 |
| `--cache-dir` | 缓存放在 userData 下，不和用户自己的 yt-dlp 共用 `~/.cache/yt-dlp` |
| `--no-playlist` | `classify` 保留了 `list` 参数，虽然 5.2 已经去掉，这里再兜一层 |
| `--windows-filenames` | Windows 上 yt-dlp 默认就会处理。macOS / Linux 也加上，文件拷到 exFAT 盘或 Windows 上时不会因为 `:`、`?` 等字符出问题 |
| `%(title).150B` | 按字节截断标题，给 Windows 的路径长度留余量 |
| `--no-simulate` | `-O` 默认带 `--simulate`，只有 `after_move` 这类后期阶段才会自动取消，显式写上更稳 |
| `--progress` | `-O` 默认带 `--quiet`，会把进度也关掉 |
| 不传 `--remote-components` | 解算脚本 yt-dlp-ejs 已经打进官方可执行文件，不在运行时从 npm 或 GitHub 拉取脚本 |
| `-P thumbnail:` / `-o thumbnail:` | 缩略图写到 userData 下，用记录 ID 命名，不在用户的下载目录里多出图片文件。同时有 `--embed-thumbnail`（音频）时，yt-dlp 嵌入封面后保留这份文件 |

探测用同一套公共参数加 `-J`，不带画质、输出和进度参数。

模板语法（`%(progress.{a,b})j` 选取字段）以 yt-dlp 文档为准，M1 用真实输出生成单元测试的样例。

### 7.2 JS 运行时

yt-dlp 需要 JS 运行时执行 YouTube 播放器脚本，求出视频地址的签名和 `n` 参数。只有 Deno 默认启用，所以要先 `--no-js-runtimes` 清掉，再用 `--js-runtimes node:<路径>` 指定。传文件路径时 yt-dlp 直接使用这个文件，先用 `<路径> --version` 读版本，再以 `<路径> --permission -` 从标准输入读脚本运行（Node 低于 23.5 时用 `--experimental-permission`）。

| 平台 | JS 运行时路径 |
| --- | --- |
| macOS | `<App>.app/Contents/Frameworks/YouTube Desktop Helper.app/Contents/MacOS/YouTube Desktop Helper`。用 Helper 是为了不让子进程在 Dock 出现图标（VidBee 的做法，待 M0 验证）；开发环境是 `Electron Helper` |
| Windows | `process.execPath`（`YouTube Desktop.exe`） |
| Linux | `process.execPath`。AppImage 运行时挂载在 `/tmp/.mount_*` 下，客户端运行期间路径有效 |

yt-dlp 进程的环境变量（`runtime.ts`）：

| 变量 | 处理 |
| --- | --- |
| `ELECTRON_RUN_AS_NODE=1` | 设置。yt-dlp 自己是 Python，不受影响，启动 JS 运行时时会原样传下去 |
| `NODE_OPTIONS` 及其它 `NODE_` 开头的变量 | 删除，防止用户环境里的配置让 Node 加载额外脚本，或者关掉权限模型 |
| `HTTP_PROXY`、`HTTPS_PROXY`、`ALL_PROXY`、`NO_PROXY`（含小写） | 删除。代理只用 `--proxy` 指定 |
| `PYTHONUTF8=1`、`PYTHONIOENCODING=utf-8` | 设置。Windows 上中文标题、中文路径的输出不会乱码 |
| 其它 | 继承 |

不要开启 yt-dlp 的 `youtube-ejs:jitless`：它会给运行时加 `--v8-flags=--jitless`，Electron 和 Node 22 都不认这个参数。

**权限模型的边界**：`--permission` 禁止 YouTube 的播放器脚本读写文件、启动子进程、创建 worker、加载原生模块。Node 24 的权限模型不限制网络（以 Node 文档为准，M0 确认）。这段脚本本来就是 YouTube 页面在浏览器里运行的代码，能联网的风险和打开网页相同，可以接受。

**对 `runAsNode` fuse 的依赖**：这个方案要求 `runAsNode` fuse 保持开启，现在没有配置任何 fuse，所以是开启的。将来如果为了加固关闭这个 fuse，下载功能会失效，要改成清单里多发一个 QuickJS-ng 组件（几 MB，0.12.0 以上性能可以接受；yt-dlp wiki 提醒它通过临时文件运行脚本，存在 TOCTOU 风险）。这条约束要写进 `electron-builder.js` 的注释和 AGENTS.md。

### 7.3 画质

画质只有一个维度，界面上是一个单选列表。

| `quality` | 界面 | 参数 |
| --- | --- | --- |
| `best` | 最高画质 | `-f "bv*+ba/b" -S "res,vcodec:h264,acodec:aac" --merge-output-format mp4` |
| `2160` `1440` `1080` `720` `480` `360` | 对应的分辨率 | `-f "bv*+ba/b" -S "res:<N>,vcodec:h264,acodec:aac" --merge-output-format mp4` |
| `audio-m4a` | 仅音频 M4A | `-f "ba[ext=m4a]/ba" -x --audio-format m4a --embed-thumbnail` |
| `audio-mp3` | 仅音频 MP3 | `-f "ba" -x --audio-format mp3 --audio-quality 0 --embed-thumbnail` |

所有画质都加 `--embed-metadata`。默认画质是 `1080`。

- `-S "res:<N>"` 的含义是优先选不超过 N 的最高分辨率，没有时降级，不会报"格式不存在"。`res` 按短边计算，竖屏视频（Shorts 1080×1920）也算 1080p。界面上的画质标签同样按短边。
- 同一分辨率下优先 H.264 和 AAC。YouTube 的 H.264 一般只到 1080p，所以 1080p 及以下得到的是兼容性最好的 H.264 MP4；1440p 及以上是 VP9 或 AV1 封装在 MP4 里，用 QuickTime 等系统播放器可能放不了，界面上要提示；在客户端里播放不受影响（11.5）。
- 一律输出 MP4。如果实测发现 VP9 / AV1 封装进 MP4 有问题，再加 MKV 选项。
- 音频 M4A：源流本身是 M4A（YouTube 的 140 格式）时只是提取，不重新编码。

探测结果经 `summarizeFormats(info)` 汇总成每个画质的"是否可用"和"大约体积"：取这个分辨率上 H.264 优先的视频流，加上最好的 M4A 音频流，用 `filesize` 或 `filesize_approx` 相加。这是估算，实际选哪个格式以 yt-dlp 为准，界面上写"约"。

### 7.4 进度与结果

stdout 里只认带前缀的行，其它行写进调试日志：

| 前缀 | 来源 | 用途 |
| --- | --- | --- |
| `YTDC_INFO` | `-O video:` | 标题、时长、直播状态、最终格式、总体积估计、实际宽高（管理页的画质标签）。`live_status` 是 `is_live` / `is_upcoming` 时直接结束任务，报 `live` |
| `YTDC_P` | `--progress-template download:` | 当前流的已下载字节、总字节、速度、剩余时间。`format_id` 变化说明进入下一条流（视频 → 音频） |
| `YTDC_PP` | `--progress-template postprocess:` | 进入合并或后处理阶段 |
| `YTDC_FILE` | `-O after_move:` | 最终文件路径。退出码 0 且拿到这一行才算完成 |

总进度由 `aggregateProgress()` 计算：已完成的流的字节数加上当前流的已下载字节数，除以 `YTDC_INFO` 的总体积估计；没有估计值时用已知各流的总字节数之和。速度和剩余时间直接用 yt-dlp 给的值。

stderr 保留最后 50 行，用于错误分类（7.7）。

### 7.5 代理

yt-dlp 不读 Electron 分区的代理，也不认 macOS 的系统代理设置（只认环境变量）。所以每个任务开始时，主进程调用 `youtubeSession().resolveProxy('https://www.youtube.com')`，拿到 Chromium 实际使用的代理，再转成 `--proxy` 参数。这样"跟随系统""直连""自定义"三种模式，以及开发时的 `YTDC_PROXY`，都只有这一条路径。

| `resolveProxy` 返回 | `--proxy` |
| --- | --- |
| `DIRECT` | `""`（yt-dlp 约定空字符串为直连） |
| `PROXY host:port` | `http://host:port` |
| `HTTPS host:port` | `https://host:port` |
| `SOCKS host:port`、`SOCKS5 host:port` | `socks5h://host:port`（由代理解析域名，和 Chromium 的行为一致，避免本地 DNS 污染；yt-dlp 是否支持 `socks5h` 待 M0 确认） |
| `SOCKS4 host:port` | `socks4://host:port` |
| 多个候选（`PROXY a; DIRECT`） | 取第一个 |

转换函数 `proxyFromPac()` 放在 `src/shared/download.ts`，写单元测试。

### 7.6 登录信息

设置项 `download.useAccount`，默认关闭。

yt-dlp wiki 明确写着：用账号 Cookie 下载可能导致账号被临时或永久封禁。另外 YouTube 会频繁轮换打开着的页面里的账号 Cookie，导出的 Cookie 可能很快失效。默认关闭的理由：

- 大部分公开视频不需要登录。
- 风险落在用户的 Google 账号上，应该由用户明确开启。

开启后对年龄限制、会员专享等需要登录的视频有用。开启时在设置里显示上面的风险说明。

实现：

1. 每个任务启动前，从 `persist:youtube` 读取 `youtube.com` 域的 Cookie（不导出 `google.com` 等其它域），用 `toNetscapeCookies()` 转成 Netscape 格式。hostOnly 的 Cookie 域名前不加点、第二列为 `FALSE`；会话 Cookie 的过期时间写 0；httpOnly 的行加 `#HttpOnly_` 前缀。
2. 写到 `os.tmpdir()/ytdc-<随机>/cookies.txt`，目录权限 0700，文件权限 0600。
3. yt-dlp 退出时会把 Cookie 写回这个文件（`--cookies` 的行为是"读取并写回"）。写回的内容直接丢弃，不同步回分区。
4. 进程结束后（无论成功失败）删除临时目录；客户端启动时清理残留的 `ytdc-*` 目录。
5. 带登录信息时 yt-dlp 改用 `tv_downgraded,web` 客户端。

### 7.7 错误分类

`classifyError(stderrTail)` 从 stderr 的 `ERROR:` 行归纳出错误码，界面按错误码显示文案和操作。匹配规则用真实输出做单元测试，YouTube 改了措辞时只改这一处。

| 错误码 | 典型输出 | 界面提示 | 额外处理 |
| --- | --- | --- | --- |
| `bot-check` | `Sign in to confirm you're not a bot` | YouTube 要求验证，稍后再试，或在设置里开启"下载时使用登录信息" | |
| `login-required` | `Sign in to confirm your age`、`members-only`、`Private video` | 这个视频需要登录或会员权限 | |
| `unavailable` | `Video unavailable`、`not available in your country` | 视频不可用 | |
| `live` | `YTDC_INFO` 的 `live_status`、`This live event will begin` | 直播中或未开播的视频不能下载 | |
| `drm` | `DRM protected` | 受版权保护的视频不能下载 | |
| `http-403`、`extractor` | `HTTP Error 403`、`Unable to extract`、`Signature extraction failed`、`n challenge`、`Requested format is not available` | 下载失败，组件可能需要更新 | 立即检查一次组件清单 |
| `js-runtime` | `No supported JavaScript runtime` | 组件运行环境异常 | 记日志，提示重新安装组件 |
| `network` | `timed out`、`Unable to download`、`Tunnel connection failed`、`getaddrinfo` | 网络连接失败，检查代理设置 | |
| `disk` | `No space left`、`Errno 28`、`Permission denied` | 磁盘空间不足或没有写入权限 | |
| `ffmpeg` | `ffmpeg not found`、`Postprocessing:` 开头的错误 | 合并失败 | 提示重新安装组件 |
| `unknown` | 其它 | 下载失败 | 在列表里可以展开最后一条 ERROR 行 |

### 7.8 进程控制

| 项 | 做法 |
| --- | --- |
| 并发 | 设置 `download.concurrency`，1~3，默认 2。超出的排队 |
| 结束进程树（macOS / Linux） | `spawn` 时 `detached: true`，yt-dlp 单独成一个进程组；结束时 `process.kill(-pid, 'SIGTERM')`，3s 后还没退出就 `SIGKILL`。这样 yt-dlp 启动的 ffmpeg 和 JS 运行时会一起结束 |
| 结束进程树（Windows） | `taskkill /PID <pid> /T /F` |
| 控制台窗口（Windows） | `windowsHide: true`。yt-dlp 是控制台程序，它的子进程共用这个隐藏的控制台，不会闪窗口（M0 确认） |
| 防休眠 | 有任务进行中时 `powerSaveBlocker.start('prevent-app-suspension')`，全部结束后停止 |
| 关闭主窗口 | 隐藏到托盘时下载继续；"关闭主窗口时退出"会走下面的退出流程 |
| 退出客户端 | `before-quit` 时如果有任务进行中，弹框"有 N 个下载正在进行，退出后会暂停，下次打开可以继续"，选"退出"后把进行中的任务改为已暂停，结束进程再退出（最多等 3s）。`app:restart`、安装更新也走这里 |
| 客户端崩溃 | 子进程不会随父进程结束，会继续下载完或者自己报错退出。一期接受，任务在下次启动时显示为已暂停 |
| 探测超时 | 60s，超时结束进程 |

---

## 8. 任务与持久化

任务记录存在单独的 `userData/downloads.json`，不放进 electron-store 的 `config.json`：已完成的记录就是管理页的内容，会越积越多，播放进度每 5s 更新一次，放在 `config.json` 里每次都要重写整个设置文件。

- 文件结构是 `{ "version": 1, "records": [...] }`，新的在前。读出后逐条校验，非法的记录丢掉并写日志，和设置的处理方式一致。
- 写入先写临时文件再改名；1s 内的多次修改合并成一次写入；退出前同步写一次。
- 已完成的记录不自动清理，由用户在管理页删除或移除。失败、已取消的记录最多保留 50 条，超出时丢掉最旧的。
- 下载进度不持久化，只在状态变化时写入。播放进度（`positionSec`）随 `local:position` 写入。
- 缩略图在 `userData/downloads/thumbs/`，记录被删除或移除时一起删掉。

```ts
// src/shared/download.ts
export type DownloadQuality = 'best' | '2160' | '1440' | '1080' | '720' | '480' | '360' | 'audio-m4a' | 'audio-mp3'
export type DownloadState = 'queued' | 'running' | 'paused' | 'done' | 'failed' | 'canceled'
export type DownloadPhase = 'extract' | 'video' | 'audio' | 'post'

/** 主进程保存的任务记录 */
export interface DownloadRecord {
  id: string
  videoId: string
  title: string
  channel: string
  durationSec: number
  quality: DownloadQuality
  state: DownloadState
  /** 失败时的错误码（7.7） */
  error?: DownloadErrorCode
  /** 完成后的文件路径，只在主进程里使用 */
  filePath?: string
  bytesTotal?: number
  /** 完成后的文件大小 */
  fileSize?: number
  /** 视频 / 纯音频，由画质决定 */
  kind: 'video' | 'audio'
  /** 实际下载到的宽高（YTDC_INFO），管理页按短边显示画质 */
  width?: number
  height?: number
  createdAt: number
  finishedAt?: number
  /** 本地播放进度（秒），看完后清零 */
  positionSec?: number
  watched?: boolean
  lastPlayedAt?: number
}

/** 推送给页面的任务：不含文件路径，只带显示需要的字段 */
export interface DownloadTask extends Omit<DownloadRecord, 'filePath'> {
  phase?: DownloadPhase
  /** 0~1，未知时为空 */
  progress?: number
  speed?: number
  eta?: number
  /** 已完成的任务：文件是否还在 */
  fileExists?: boolean
}
```

- 页面拿不到文件路径。"播放""用系统播放器打开""在文件夹中显示""删除文件"都只传任务 ID，路径在主进程里查。
- 缩略图：进行中的任务还没有本地缩略图，气泡在 YouTube 页面上按视频 ID 拼 `https://i.ytimg.com/vi/<ID>/mqdefault.jpg`。已完成的任务，以及在本地页面（错误页、管理页，CSP 只放行 `data:` 图片）上，用 `download:thumb` 返回的本地缩略图（10.4）。
- 去重：同一视频、同一画质已经在排队或进行中时，不新建任务，界面定位到已有的任务。已经下载完成且文件还在时，弹层显示"已下载"，提供"播放"（在播放页播放本地文件，第 11 节）和"再次下载"。
- 磁盘空间：开始前用 `fs.promises.statfs` 检查保存目录所在磁盘。剩余空间小于估计体积的 2 倍（合并时音视频和输出文件同时存在）时提示"空间可能不足"，用户可以继续。

---

## 9. 界面

所有注入的 UI 都用 `ytdc-` 前缀。弹层和面板用 Vue，挂在 closed Shadow DOM 里，和设置 modal 的挂载方式相同（`src/render/settings/mount.ts`）。播放页的 preload 原来没有打包 Vue，会增加约 100 KB。

### 9.1 播放页：下载按钮和画质弹层

header 右侧按钮变为：下载、固定、小窗、设置。小窗和悬浮窗里不显示下载按钮。下载图标要和主界面更新按钮的图标（Material download outlined）区分开。

```text
                                   [下载] [固定] [小窗] [设置]
                           ┌────────────────────────────────┐
                           │ 下载                            │
                           │ 视频标题（一行，超出省略）          │
                           │────────────────────────────────│
                           │ ○ 最高画质（2160p）     约 1.2 GB │
                           │ ○ 1440p                约 640 MB │
                           │ ● 1080p                约 320 MB │
                           │ ○ 720p                 约 150 MB │
                           │ ○ 480p                  约 80 MB │
                           │ ○ 仅音频 M4A              约 9 MB │
                           │ ○ 仅音频 MP3                     │
                           │ 1440p 及以上为 VP9/AV1 编码，     │
                           │ 部分系统播放器不支持                │
                           │────────────────────────────────│
                           │ 保存到：下载                      │
                           │              [全部下载] [下载]    │
                           └────────────────────────────────┘
```

| 状态 | 弹层内容 |
| --- | --- |
| 组件未安装 | "首次使用需要下载组件（共 N MB）"，按钮"下载组件"，下载时显示进度 |
| 下载功能被清单关闭 | 显示 `message`，没有下载按钮 |
| 探测中 | 列出全部画质，体积处显示"获取中"，可以直接点下载 |
| 探测完成 | 不可用的画质置灰，显示大约体积 |
| 直播中、未开播、需要登录、不可用 | 显示原因，下载按钮不可用 |
| 已在下载 | 显示当前进度和"全部下载" |
| 已下载过，文件还在 | 顶部显示"已下载 · 1080p"，按钮"播放"（在当前播放页换成本地文件，11.1）和"再次下载" |

- 默认选中设置里的 `download.quality`。用户选了别的画质并开始下载后，主进程把它写回设置，下次默认选中。
- 点"下载"后弹层关闭，按钮上显示一个小的进度环，并弹出轻提示"已开始下载"。
- "全部下载"：发 `download:open-page { focus }`，主进程让播放页回到主界面，再在主窗口打开管理页，定位到当前视频的任务（10.2）。
- 下载动作只由隔离世界里的按钮点击触发，不经过主世界的 `postMessage`，页面脚本没有办法触发下载。

### 9.2 主界面：下载按钮和列表面板

masthead 的按钮组在主题按钮后面加一个下载按钮（更新按钮仍在最后）。有任务记录时才显示。有任务进行中时，按钮上显示总进度环和进行中的数量。

点击后在按钮下方展开面板（类似浏览器的下载气泡）：

```text
┌──────────────────────────────────────────────┐
│ 下载                                  [全部下载] │
│──────────────────────────────────────────────│
│ [缩略图] 视频标题                     [暂停] [取消] │
│          1080p · 下载视频 45% · 3.2 MB/s · 剩余 1 分钟 │
│          ▓▓▓▓▓▓▓▓▓░░░░░░░░░░                   │
│ [缩略图] 视频标题                   [播放] [文件夹] │
│          1080p · 已完成 · 320 MB                  │
│ [缩略图] 视频标题                     [重试] [移除] │
│          720p · 失败：网络连接失败，检查代理设置       │
│──────────────────────────────────────────────│
│                    查看全部下载（32）               │
└──────────────────────────────────────────────┘
```

- 气泡只显示进行中的任务和最近 5 条已完成的任务，完整列表在管理页（第 10 节）。
- 进行中：暂停、取消。已暂停：继续、取消。失败：重试、从列表移除。已完成：播放（在播放页播放，第 11 节）、在文件夹中显示。删除文件、从列表中移除只放在管理页，气泡里不做。
- 文件已被移动或删除：显示"文件已移动或删除"，按钮换成"全部下载"，到管理页处理。
- 主界面停在启动页、网络错误页、管理页时也能打开气泡。

### 9.3 设置："下载"分组

| 项 | 控件 | 说明 |
| --- | --- | --- |
| 保存位置 | 路径文字 + "更改" + "打开" | "更改"调用 `download:choose-dir`，由主进程弹原生目录选择框 |
| 默认画质 | 下拉框 | 同 7.3 |
| 同时下载 | 下拉框 1 / 2 / 3 | |
| 下载时使用登录信息 | 开关 | 默认关闭，下方常驻显示风险说明（7.6） |
| 下载完成时通知 | 开关 | 默认开启 |
| 已下载的视频 | 条数和总大小 + "管理" | 打开管理页（10.2） |
| 组件 | 文字 + "检查更新" + "重新安装" | 显示 yt-dlp 和 FFmpeg 的版本、上次检查时间；附许可说明（第 14 节） |

### 9.4 通知

下载完成或失败时发系统通知（主进程的 `Notification`，不是网页通知权限，不涉及分区权限白名单）。点击完成通知时打开管理页并定位到这一项（10.2）。不直接开始播放，避免用户在做别的事时突然出声。

### 9.5 文案

新增的文案在 `src/shared/i18n/` 的 `zh.json`、`zh-TW.json`、`en.json` 里同时加，key 用 `download` 前缀，管理页和本地播放页的文案也用这个前缀。功能在界面上叫"下载""下载组件""已下载的视频"，不叫"YouTube 下载器"（第 14 节）。

---

## 10. 下载管理页

管理页列出客户端下载过的视频，可以搜索、筛选、播放、删除，也显示进行中的任务。它是一个本地页面，断网时也能打开，配合第 11 节的本地播放，可以离线观看。

### 10.1 承载方式

**采用：本地页面 `resources/downloads.html`，在主窗口自己的 webContents 里加载**，和启动页、网络错误页一样，由主窗口的 preload（`main.cjs`，角色 `main`）在页面上挂 header 和页面内容。

| 方案 | 做法 | 优点 | 缺点 |
| --- | --- | --- | --- |
| A：主窗口导航到本地页面（采用） | 主进程 `loadFile(downloads.html)`，后退回到 YouTube | 不新增角色、窗口和视图；断网时从网络错误页直接进入；单窗口模式下从管理页播放、回到主界面后，悬浮窗盖在管理页上，用户回到原处 | 离开了 YouTube 页面，后退时 YouTube 重新加载，首页滚动位置丢失（Electron 是否启用往返缓存待 M0 第 10 项确认） |
| B：新增一种承载页面（同内置浏览器） | 新角色 `downloads`；单窗口模式是盖在主窗口上的视图，多窗口模式是独立窗口 | YouTube 页面保持原样 | 要再写一个 Host（内置浏览器的 `BrowserHost` 约 770 行），处理和播放页、内置浏览器的叠放，B / Ctrl+Tab 的切换顺序，窗口模式切换；播放页显示前会收起盖在主窗口上的页面（同内置浏览器），从管理页播放、回到主界面后落在 YouTube 页面，不是管理页 |
| C：YouTube 主页面上的全屏浮层（同设置 modal） | Vue 挂在主页面的 closed Shadow DOM 里 | 改动最少 | 浮层跟着 YouTube 页面的生命周期，站内跳转、主题和语言切换重新加载时都要重建；和 YouTube 自己的快捷键、滚动容器冲突；断网时只能挂在错误页上 |

A 的缺点只在"从 YouTube 进入管理页再回去"时出现，代价是 YouTube 重新加载一次。如果评审认为保留 YouTube 页面状态更重要，改用 B，第 11 节的本地播放不受影响。

### 10.2 进入与离开

| 入口 | 行为 |
| --- | --- |
| masthead 下载按钮的气泡底部"全部下载"（9.2） | 主窗口打开管理页 |
| 播放页画质弹层的"全部下载"（9.1） | 播放页先回到主界面（单窗口缩成悬浮窗，多窗口把主窗口提到前面），主窗口再打开管理页，定位到当前视频的任务 |
| 网络错误页 | 有已下载的视频时显示"观看已下载的视频" |
| 设置"下载"分组 | "已下载的视频"一行的"管理"按钮 |
| 快捷键 ⌘⇧J / Ctrl+Shift+J | 与 Chrome 打开下载页的快捷键一致。macOS 在应用菜单"窗口"下加"下载"一项；Windows / Linux 在主页面的 `before-input-event` 里处理 |
| 下载完成的系统通知 | 打开管理页并定位到这一项 |

所有入口都调用 `openDownloadsPage(focus?)`（`src/main/windows/main-window.ts`）：

- 主窗口已经在管理页上时不重新加载，推送 `download:focus` 让页面滚动到对应条目。
- 否则 `loadFile(DOWNLOADS_FILE, { query: { focus } })`，然后 `showMainWindow()`。单窗口模式下播放页铺满时，先 `players.current.goMain()`。
- 管理页地址用 `allowLocalPage(url, ['main'])` 登记（10.5），网络错误页之后打开时，现有的 `dropLocalEntries` 只删除错误页的历史条目，管理页的条目保留。

离开：header 的后退按钮照常可用；页面标题旁边有"返回首页"，发 `download:close-page`，上一条历史是 YouTube 页面时后退，否则加载 `targetUrl`（首页，或网络错误前要打开的地址）。

### 10.3 页面布局

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ ● ● ●  [后退] [前进] [刷新] [设置] [主题] [下载]                                    │ ← 客户端 header，与错误页同一套
├──────────────────────────────────────────────────────────────────────────────┤
│  [返回首页]  下载                                       [搜索标题或频道          ]  │
│  32 个视频 · 共 12.4 GB · 磁盘剩余 120 GB          [全部|视频|音频]  [最近下载 ▾]   │
│                                                                              │
│  下载中（2）                                                                   │
│  [缩略图] 视频标题                    1080p · 下载视频 45% · 3.2 MB/s  [暂停] [取消] │
│           ▓▓▓▓▓▓▓▓▓░░░░░░░░░░                                                │
│  [缩略图] 视频标题                    720p · 失败：网络连接失败         [重试] [移除] │
│                                                                              │
│  已下载                                                                        │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐      │
│  │              │  │              │  │    封面图     │  │  （灰色）      │      │
│  │    缩略图     │  │    缩略图     │  │              │  │ 文件已移动或删除 │      │
│  │ 1080p  12:34 │  │ 4K      3:21 │  │ M4A     4:05 │  │        8:10 │      │
│  │▓▓▓▓▓░░░░░░░░░│  │              │  │              │  │              │      │
│  └──────────────┘  └──────────────┘  └──────────────┘  └──────────────┘      │
│  视频标题，最多两行     视频标题            歌曲标题            视频标题               │
│  频道 · 320 MB [更多]  频道 · 1.2 GB [更多] 频道 · 9 MB [更多]  频道    [更多]        │
│  3 天前下载            昨天下载             今天下载             [重新下载]            │
│                                                                              │
│  保存位置：~/Downloads  [打开] [更改]                                             │
└──────────────────────────────────────────────────────────────────────────────┘
```

卡片的"更多"菜单：

```text
┌──────────────────────┐
│ 播放                  │
│ 在线观看原视频          │
│ 用系统播放器打开         │
│ 在文件夹中显示          │
│ ──────────────────── │
│ 删除文件               │
│ 从列表中移除            │
└──────────────────────┘
```

| 区域 | 说明 |
| --- | --- |
| 顶部统计 | 已下载的条数、文件总大小（只算文件还在的）、保存目录所在磁盘的剩余空间（`statfs`） |
| 搜索 | 按标题和频道过滤，忽略大小写，先做 NFKC 规范化，全角半角都能搜到。`/` 键聚焦搜索框 |
| 筛选、排序 | 全部 / 视频 / 音频；最近下载（默认）、最近播放、标题、文件大小、时长 |
| 下载中 | 排队、进行中、已暂停、失败的任务，没有时整块隐藏。操作和气泡相同（9.2） |
| 已下载 | 网格卡片，列数随窗口宽度变化（`grid-template-columns: repeat(auto-fill, minmax(240px, 1fr))`）。缩略图左下角是画质（按短边：`4K`、`1440p`、`1080p`…，音频为 `M4A` / `MP3`），右下角是时长；底部红线是播放进度，看完的显示"已看完" |
| 卡片点击 | 在播放页播放（第 11 节）。焦点在卡片上时 Enter 播放、Delete 删除 |
| 文件不在了 | 卡片变灰，显示"文件已移动或删除"，按钮换成"重新下载"（同一画质），菜单只剩"在线观看原视频"和"从列表中移除" |
| 删除文件 | 页面内弹确认框："删除'标题'？文件会移到废纸篓。"（Windows / Linux 为"回收站"）。主进程用 `shell.trashItem` 移到废纸篓，可以从废纸篓恢复；这个文件正在播放时先关闭本地播放页。删除后记录和缩略图缓存一起移除 |
| 从列表中移除 | 只删记录和缩略图缓存，文件保留 |
| 空状态 | "还没有下载过视频。在播放页点击下载按钮即可下载。" |
| 定位 | 地址带 `focus` 或收到 `download:focus` 时滚动到对应条目，高亮 2s |

- 页面内容用 Vue 写（`src/render/downloads/`），挂在 closed Shadow DOM 里，挂载方式、颜色变量和设置 modal 共用。主题跟随主界面主题。
- 文案按 9.5 的规则加到三份词表。
- 窗口标题（`document.title`）为"下载"。
- header 上的下载按钮在管理页上显示为按下状态，点击时滚动到页面顶部。

### 10.4 数据

- 页面加载时调用 `download:list` 拿全部记录，之后跟随 `download:tasks` 推送更新。任务完成后，条目从"下载中"移到"已下载"的最前面。
- **文件是否还在**：页面加载时，以及主窗口重新获得焦点时，主进程对已完成的记录逐个 `stat`（最多 16 个并发），结果放在 `DownloadTask.fileExists`。文件被移回原处后会恢复正常显示。客户端不扫描保存目录，被改名或移走的文件找不回来（1.2）。
- **缩略图**：下载时由 yt-dlp 写到 `userData/downloads/thumbs/<记录 ID>.jpg`（7.1）。页面按需调用 `download:thumb { id }`，主进程用 `nativeImage` 缩到宽 480px、JPEG 质量 80，缓存为 `<记录 ID>-480.jpg`，返回 data URL（约 30 KB）。页面用 `IntersectionObserver` 只请求可见的卡片，结果缓存在内存里。没有缩略图时显示占位图标。
- 管理页不加载任何远程资源，CSP 和错误页一样只放行 `data:` 图片，断网时显示正常。
- 管理页要的"保存位置"和"磁盘剩余空间"由 `download:storage` 返回。

### 10.5 本地页面的 IPC 授权

`ipc-router.ts` 现在的规则是：已登记的本地页面只允许 `main`、`browser` 两个角色调用 IPC（架构 5.3）。改为登记时写明角色：

```ts
allowLocalPage(OFFLINE_URL, ['main'])
allowLocalPage(DOWNLOADS_URL, ['main'])
allowLocalPage(SHELL_URL, ['browser'])
allowLocalPage(LOCAL_PLAYER_URL, ['player'])   // 第 11 节
```

调用方校验时，页面地址是本地页面的，要求调用方角色在这个页面登记的角色里。这样本地播放页只能以播放页的身份调用，管理页只能以主页面的身份调用。

---

## 11. 本地播放

已下载的视频在**现有的播放页**里播放：播放页 webContents 加载本地页面 `resources/local-player.html?id=<记录 ID>`，preload 仍是 `player.cjs`，用 `<video>` 播放。文件通过自定义协议 `ytdc-media://` 提供。播放页的 header、固定、小窗、悬浮窗、窗口模式切换都直接沿用。

### 11.1 流程

```mermaid
sequenceDiagram
    autonumber
    participant DP as 管理页（主窗口）
    participant M as 主进程
    participant H as PlayerHost
    participant LP as 本地播放页（播放页 webContents）
    participant P as ytdc-media 协议

    DP->>M: invoke download:play { id }
    M->>M: 查记录：已完成，文件存在，扩展名在白名单内
    M->>H: openLocal(id)
    H->>LP: 显示加载图，loadFile(local-player.html?id=…)
    LP->>M: invoke local:open { id }
    M->>M: 确认调用方是本地播放页，生成令牌，绑定到这个 webContents
    M-->>LP: 标题、频道、时长、类型、封面、上次进度、媒体地址 ytdc-media://play/令牌
    LP->>P: video 元素请求文件，带 Range
    P->>P: 令牌 → 文件路径，按 Range 返回 206
    LP->>LP: 跳到上次进度，开始播放
    loop 每 5s、暂停时、离开页面时
        LP->>M: send local:position { id, sec }
    end
```

其它入口：播放页画质弹层里，当前视频已经下载过时显示"播放"（9.1），在同一个播放页里换成本地文件播放；后退可以回到 YouTube 页面。

| 不采用的做法 | 原因 |
| --- | --- |
| `<video src="file://…">` | 页面要拿到文件的真实路径，违反第 8 节"页面拿不到文件路径"；任何被授权的本地页面都能读取任意本地媒体文件 |
| 协议处理函数里直接 `net.fetch('file://…')` 转发 | 实测不支持 Range，不能拖动进度条（11.6） |
| 交给系统播放器 | 保留为"用系统播放器打开"。默认用系统播放器的话，客户端的小窗、悬浮窗、置顶都用不上 |
| 单独做一个本地播放窗口 | 要把小窗、悬浮窗、固定和窗口模式切换再实现一遍 |

### 11.2 ytdc-media 协议

**注册**：`src/main/index.ts` 顶层（app ready 之前）调用：

```ts
protocol.registerSchemesAsPrivileged([{ scheme: 'ytdc-media', privileges: { standard: true, secure: true, stream: true } }])
```

`stream: true` 是媒体流式读取需要的。这个 API 在整个应用里只能调用一次，以后新增自定义协议要加到同一个调用里，这一条要写进 AGENTS.md。调用位置在 `app/main/index.js` 里，不在 `src/index.ts`，可以走增量更新。

**处理函数只注册在播放页分区**（`playerSession().protocol.handle('ytdc-media', …)`）。主分区（主页面、内置浏览器、登录窗口）不注册，那里的页面请求 `ytdc-media://` 直接失败。

**令牌**：播放页分区里同样运行着 YouTube 页面。实测同一分区里的 https 页面可以把 `ytdc-media://` 地址作为 `<video>` 加载，而处理函数收到的请求里没有 Referer 和 Origin，分不出是谁发的（11.6）。所以访问权限只靠令牌：

- 地址形式是 `ytdc-media://play/<令牌>`。令牌是 16 字节随机数，base64url 编码，对应 `{ 记录 ID, 文件路径, webContents ID }`。
- 由 `local:open` 生成，每个 webContents 同时只有一个有效令牌。
- 这个 webContents 开始新的主框架导航（`did-start-navigation`，不含同文档导航）或者被销毁时，令牌作废。后退回到本地播放页时，页面重新调用 `local:open` 拿新令牌。
- 令牌只出现在本地播放页里。离开本地播放页、换成 YouTube 页面时它已经作废。

**处理请求**：

1. 取出令牌，查不到返回 404。
2. `fs.promises.stat` 确认是普通文件，扩展名在白名单（`mp4`、`m4a`、`mp3`、`webm`）内，否则返回 404。
3. 用 `parseRange(header, size)`（`src/shared/download.ts`）解析 `Range`：
   - 没有 `Range`：返回 200 和整个文件，带 `Accept-Ranges: bytes`。
   - `bytes=a-b`、`bytes=a-`、`bytes=-n`：返回 206 和 `Content-Range: bytes a-b/size`。
   - 超出文件大小：返回 416 和 `Content-Range: bytes */size`。
   - 多段 Range：按整个文件返回 200。Chromium 的媒体请求只用单段。
4. 响应体是 `Readable.toWeb(createReadStream(path, { start, end }))`，`Content-Type` 按扩展名设置（`video/mp4`、`audio/mp4`、`audio/mpeg`、`video/webm`），带 `Cache-Control: no-store`。

日志前缀 `[media]`，只记录记录 ID 和状态码，不记录路径和令牌。

### 11.3 本地播放页

`resources/local-player.html` 的 CSP：`default-src 'none'; style-src 'unsafe-inline'; img-src data:; media-src ytdc-media:`。页面内容由播放页 preload 生成：`startPlayerPage` 在判断 YouTube 域名之前，先判断是否本地播放页，是的话进入 `startLocalPlayerPage`。

**视频**

```text
┌────────────────────────────────────────────────────────────────────────────┐
│ ● ● ● [主界面] [关闭] [后退][前进][刷新]     视频标题     [在线观看] [固定] [小窗] [设置] │ ← 48px header，和 YouTube 播放页相同
├────────────────────────────────────────────────────────────────────────────┤
│                                                                            │
│                                                                            │
│                         <video>，黑底，按比例居中                              │
│                                                                            │
│                                                                            │
│  [播放] ─────────●─────────────────  03:12 / 12:34   [音量] [更多] [全屏]       │ ← Chromium 自带的控制条
├────────────────────────────────────────────────────────────────────────────┤
│ 视频标题                                                                     │
│ 频道 · 1080p · 320 MB · 2026-12-12 下载        [在文件夹中显示] [用系统播放器打开] │ ← 信息栏，64px
└────────────────────────────────────────────────────────────────────────────┘
```

**音频**

```text
├────────────────────────────────────────────────────────────────────────────┤
│                          ┌────────────────────┐                            │
│                          │       封面图         │                            │
│                          └────────────────────┘                            │
│                                                                            │
│  [播放] ─────────●─────────────────  01:02 / 04:05   [音量] [更多]            │
├────────────────────────────────────────────────────────────────────────────┤
```

**小窗、悬浮窗**：隐藏 header 和信息栏，`<video>` 铺满；小窗的悬浮条和 YouTube 播放页一样在鼠标移入时显示。

| 项 | 做法 |
| --- | --- |
| header | 复用 `initPlayerHeader`，右侧多一个"在线观看"：在当前播放页打开原视频（`local:action online`），后退可以回到本地播放 |
| 控制条 | Chromium 自带的 `<video controls>`，加 `controlsList="nodownload noremoteplayback"` 和 `disablePictureInPicture`，保留倍速。自绘控制条不在一期范围内 |
| 快捷键 | 和 YouTube 播放页一致的常用键：空格 / K 播放暂停，J / L 后退 / 前进 10s，← / → 5s，↑ / ↓ 音量，M 静音，F 全屏，0~9 跳到 0%~90%，`<` / `>` 倍速。客户端快捷键（S 小窗、Esc、A / B、Ctrl+Tab）不变 |
| 视频宽高比 | `loadedmetadata` 后用 `videoWidth / videoHeight` 发 `player:video-ratio`，小窗按它锁定比例；音频按 16:9 |
| 续播 | 打开时，保存的进度在 10s 到结束前 10s 之间就从那里开始；地址带 `t` 参数时（窗口模式切换、主题切换后重新加载）以 `t` 为准 |
| 保存进度 | 每 5s、暂停、`pagehide` 时发 `local:position`。播放到 95% 以上记为看完，下次从头播放 |
| 被内置浏览器盖住 | 和 YouTube 播放页一样：`covered` 为真时暂停，露出来后继续 |
| 窗口模式切换 | `startPaused` 同样生效（架构 6.5） |
| 系统媒体控制 | 设置 `navigator.mediaSession.metadata`（标题、频道、封面），macOS 的"正在播放"、耳机和键盘的媒体键可以控制 |
| 播放结束 | 停在最后一帧，显示"重新播放"。一期不自动播放下一个 |
| 主题 | 跟随播放页主题。`local:open` 返回当前主题；主题变化时走现有的 `reloadForTheme`，按当前进度重新加载本地播放页 |
| 文件不在了 | 显示"文件已移动或删除"，按钮"在线观看""从列表中移除" |
| 解码失败 | `video.error` 时显示"无法播放这个文件"，按钮"用系统播放器打开""在文件夹中显示" |
| 窗口标题 | `document.title` 设为视频标题，多窗口模式的播放窗口标题跟着变 |

页面代码的拆分：`src/render/player/index.ts` 里既有 YouTube 相关的部分（播放器选择器、masthead 样式、站内跳转分流、标题同步），也有通用的部分（状态、header、悬浮条、小窗和悬浮窗布局、悬浮窗恢复握手、`startPaused`、`covered`、客户端快捷键）。把通用部分拆到 `player/shell.ts`，参数是一个媒体适配器：

```ts
interface MediaAdapter {
  /** 当前的 <video>，用于暂停、续播、读取宽高比 */
  video(): HTMLVideoElement | null
  /** 小窗、悬浮窗时加 ytdc-fill-player 的元素 */
  fillTarget(): Element | null
}
```

YouTube 播放页和本地播放页各提供一个适配器。

### 11.4 PlayerHost 改动

| 位置 | 改动 |
| --- | --- |
| 打开 | 新增 `openLocal(id, opts)`：拼出本地播放页地址，走 `open` 的同一套流程（加载图、显示、小窗恢复）。统计 `open_player`，`reason` 为 `local` |
| `sameVideo` | 本地播放页按记录 ID 比较。同一条记录正在播放时只显示播放页，不重新加载 |
| `syncPlayerSession` | 打开本地播放页时跳过，不需要 Cookie |
| `readResume` | 现在只认 YouTube 视频地址。改为本地播放页也返回 `{ url, t, paused }`。脚本里已经有取 `document.querySelector('video')` 的兜底，地址用本地播放页地址 |
| `withStartTime` | 对本地播放页地址同样加 `t` 参数 |
| 兜底分流 | 不用改：`did-navigate` 里 `classify` 对 file:// 地址返回 `invalid`，不会被当成站外页面；页面发起的 file:// 导航（例如把文件拖进窗口）仍由 nav-guard 拦截 |
| 播放本地文件时删除这个文件 | 管理页删除前，主进程检查当前播放页是不是这条记录的本地播放页，是的话先 `closePage()`，否则 Windows 上文件被占用，移不到回收站 |

### 11.5 编码兼容

下载产物（7.3）在客户端内都能播放：H.264 / VP9 / AV1 视频封装在 MP4 里，音频是 AAC 或 Opus，纯音频是 M4A 或 MP3（11.6 实测）。所以画质弹层里对 1440p 及以上的提示只针对系统播放器（7.3、9.1）。

### 11.6 已验证（2026-12-15）

用 Electron 45.6.1（macOS，开发版二进制）写的最小脚本，页面在 `sandbox: true` 的窗口里，测试文件用 ffmpeg 生成：

| 验证项 | 结果 |
| --- | --- |
| H.264 + AAC 的 MP4、VP9 + Opus 的 MP4、AV1 + AAC 的 MP4、AAC 的 M4A、MP3 | 都能读出元数据并播放；音频文件的 `videoWidth` 为 0 |
| 文件名带中文、空格、方括号 | 正常。地址里只有令牌，不含路径 |
| 处理函数自己按 Range 返回 206 | 30s 的文件 `seekable` 为 0~30，跳到 80% 后从 24s 继续播放 |
| 处理函数直接 `net.fetch('file://…')` 转发 | 能播放，但 `seekable` 为空，跳转后回到 0。只有 5s 的小文件因为整个缓冲了才能跳转 |
| 同一分区里的 https 页面加载 `ytdc-media://` | `<video>` 能加载成功；处理函数收到的请求没有 Referer 和 Origin |
| file:// 页面用 `fetch()` 请求 `ytdc-media://` | 失败。本地播放页只用 `<video>`，不需要 `fetch` |

---

## 12. IPC

新增的通道（`src/shared/ipc.ts`）：

| 通道 | 类型 | 载荷 → 返回 | 调用方 |
| --- | --- | --- | --- |
| `download:components` | invoke | `void` → `ComponentsState` | main、player |
| `download:install-components` | invoke | `void` → `{ ok: boolean }`，进度通过推送 | main、player |
| `download:check-components` | invoke | `void` → `ComponentsState` | main |
| `download:probe` | invoke | `{ url }` → `ProbeResult` | main、player |
| `download:start` | invoke | `{ url, quality }` → `{ ok: true; id } \| { ok: false; error }` | main、player |
| `download:list` | invoke | `void` → `DownloadTask[]` | main、player |
| `download:control` | invoke | `{ id, action: 'pause' \| 'resume' \| 'cancel' \| 'retry' \| 'remove' }` → `void` | main |
| `download:reveal` | invoke | `{ id }` → `void` | main |
| `download:open-file` | invoke | `{ id }` → `{ ok: boolean }`，用系统播放器打开 | main |
| `download:choose-dir` | invoke | `void` → `{ ok: true; dir } \| { ok: false }` | main |
| `download:open-dir` | invoke | `void` → `void` | main |
| `download:play` | invoke | `{ id }` → `{ ok: true } \| { ok: false; error: 'not-found' \| 'missing' }`，在播放页播放 | main、player |
| `download:thumb` | invoke | `{ id }` → `string \| null`（data URL） | main |
| `download:delete-file` | invoke | `{ id }` → `{ ok: true } \| { ok: false; error: 'not-found' \| 'trash-failed' }` | main |
| `download:storage` | invoke | `void` → `{ dirLabel, freeBytes, usedBytes }` | main |
| `download:open-page` | send | `{ focus?: string }`，打开管理页 | main、player |
| `download:close-page` | send | `void`，管理页的"返回首页" | main |
| `local:open` | invoke | `{ id }` → `LocalMedia \| { ok: false; error: 'not-found' \| 'missing' }` | player（仅本地播放页） |
| `local:position` | send | `{ id, sec, ended?: boolean }` | player（仅本地播放页） |
| `local:action` | send | `{ id, action: 'online' \| 'reveal' \| 'open-file' \| 'remove' }` | player（仅本地播放页） |
| `download:tasks` | push | `DownloadTask[]` | → main、player |
| `download:components-state` | push | `ComponentsState`（含安装进度） | → main、player |
| `download:focus` | push | `{ id }`，已在管理页时定位条目 | → main |

- 架构 5.3 写着"所有 Invoke 通道只允许 `main`"。这是第一次给 `player` 开放 invoke 通道，文档要同步改。调用方校验（角色、顶层 frame、youtube.com 页面）照旧。
- `download:probe` / `download:start` 的 `url` 在主进程里经 `downloadTarget()` 重新判断（5.2）。`quality` 不在枚举内就拒绝。
- `download:tasks` 在进度变化时节流到每秒最多 4 次；状态变化立即推送。
- `download:open-file` 只打开扩展名为 `mp4`、`m4a`、`mp3`、`mkv`、`webm` 的文件，其它情况返回失败。
- 管理页是主窗口里的本地页面，调用方角色是 `main`；本地播放页是播放页里的本地页面，角色是 `player`（10.5）。
- `local:*` 三个通道除了角色，还要求调用方 frame 的地址是本地播放页，YouTube 播放页（角色同样是 `player`）调用会被拒绝。`local:open` 返回的 `LocalMedia` 含标题、频道、时长、类型、封面（data URL）、续播位置、播放页主题和媒体地址 `ytdc-media://play/<令牌>`，不含文件路径。
- `local:position` 的 `sec` 不是有限非负数时丢弃；`id` 必须是当前令牌绑定的记录。
- `download:delete-file` 在主进程里再查一次记录，只对记录里的路径调用 `shell.trashItem`。

---

## 13. 设置项

```ts
export interface DownloadSettings {
  /** 保存目录，空字符串表示系统下载目录（app.getPath('downloads')）。只能通过 download:choose-dir 修改 */
  dir: string
  quality: DownloadQuality
  concurrency: 1 | 2 | 3
  /** 下载时使用客户端的登录信息（7.6） */
  useAccount: boolean
  notify: boolean
}

// Settings 新增
download: DownloadSettings

// DEFAULT_SETTINGS 新增
download: { dir: '', quality: '1080', concurrency: 2, useAccount: false, notify: true }
```

- 新增字段有默认值，`normalizeSettings` 补默认即可，不提升 `version`。
- `SettingsPatch` 里的 `download` 不包含 `dir`，`applySettingsPatch` 遇到 `download.dir` 时拒绝。和 `windowMode` 只能走 `window-mode:set` 一样，保存路径只能来自主进程的原生对话框，页面不能指定任意路径。
- `normalizeSettings` 读到 `dir` 时检查是绝对路径；目录不存在或不可写时，任务开始前提示用户重新选择，不静默改回默认目录。
- `tests/unit/settings.spec.ts` 补用例：默认值、非法 `quality` / `concurrency`、patch 里带 `dir` 被拒绝。

---

## 14. 许可、合规与统计

**许可**

| 组件 | 许可 | 分发方式 | 需要做的事 |
| --- | --- | --- | --- |
| 客户端本体 | MIT | 安装包 | 不变 |
| yt-dlp 可执行文件 | 源码 Unlicense；PyInstaller 打包后的可执行文件整体为 GPLv3+ | 运行时下载，清单可以直接指向 GitHub Releases | 设置的组件区域列出名称、版本、许可、源码地址 |
| FFmpeg（GPL 构建） | GPL | 我们重新打包，放在自己的服务器 | 由我们分发 GPL 二进制，压缩包里带许可文本，并在同一处提供对应版本的源码地址（上游源码包和构建脚本的 tag） |

两者都是独立程序，通过命令行和管道交互，不链接进客户端。这是常见的"聚合分发"做法，但不是法律意见，正式发布前要再确认一次。

**合规**

- YouTube 的服务条款禁止在服务没有提供下载入口、也没有获得许可的情况下下载内容。这是产品层面的风险，需要项目负责人明确接受。客户端能做的是：首次使用时提示用户只下载自己有权保存的内容；保留清单里的 `on` 开关，必要时可以远程关闭下载功能。
- 不生成 PO Token，不集成 bgutil-ytdlp-pot-provider 这类插件（它在本机运行 BotGuard 生成 Token，违反方案 17.2，而且是 GPL 并依赖原生模块 `canvas`）。只用不需要 PO Token 的播放器客户端，YouTube 收紧后可能有一段时间下不了，等 yt-dlp 跟进。
- 说明文档和界面不宣传成"YouTube 下载器"，产品名的规则不变。

**统计**（[ga-analytics.md](../docs/ga-analytics.md)）

| 事件 | 参数 |
| --- | --- |
| `download_start` | `quality` |
| `download_done` | `quality` |
| `download_failed` | `quality`、`code`（7.7 的错误码） |
| `component_install` | `result`：`ok` / `verify` / `download` / `selftest` |
| `open_downloads_page` | `entry`：`bubble` / `player` / `offline` / `settings` / `shortcut` / `notification` |
| `open_player`（已有） | 本地播放时 `reason` 为 `local` |

不上报视频 ID、标题、文件路径。

---

## 15. 安全

| 威胁 | 措施 |
| --- | --- |
| 页面让主进程下载任意地址，或在地址里夹带 yt-dlp 参数 | 地址经 `downloadTarget()` 处理，只接受 YouTube 视频，用视频 ID 重建；参数数组 `spawn`，不经过 shell；地址放在 `--` 之后 |
| 页面指定保存位置或要打开的文件 | 保存位置只能通过主进程的原生对话框修改；打开和显示文件只传任务 ID，路径在主进程里查；`openPath` 只对扩展名白名单生效 |
| 组件被篡改（服务器被入侵、传输被劫持） | 清单 ed25519 验签，公钥写在代码里；每个文件比对 SHA-256 和大小；先校验后解压；解压时检查目录穿越和符号链接目标；自检失败不切换版本 |
| YouTube 播放器脚本在本机执行 | 交给 Node 权限模型执行（7.2），禁止文件、子进程、worker、原生模块；不从网络拉取解算脚本 |
| 用户环境影响子进程 | `--ignore-config --no-plugin-dirs`、独立的 cache 目录；删除 `NODE_OPTIONS` 等变量 |
| 登录 Cookie 泄露 | 默认不使用；开启后只导出 `youtube.com` 域，临时文件 0600，用完即删，启动时清理残留，不写回分区 |
| 日志泄露 | 日志只记任务 ID、视频 ID、错误码和最后一条 `ERROR:` 行；记录命令行时去掉 `--cookies` 和 `--proxy` 的值。前缀用 `[download]`、`[component]` |
| 权限白名单 | 不新增会话权限。系统通知由主进程发出，不经过网页的通知权限 |
| 网页读取本地下载的文件 | `ytdc-media` 只注册在播放页分区，主分区的页面请求直接失败；播放页分区里的 YouTube 页面能发请求，但没有令牌；令牌 128 位随机、绑定一个 webContents、离开本地播放页即作废（11.2）；处理函数只返回记录里的文件，检查扩展名和普通文件 |
| 本地页面被当成别的角色调用 IPC | `allowLocalPage` 按页面登记角色（10.5）；`local:*` 再检查 frame 地址是本地播放页 |
| 管理页误删文件 | 页面内确认；`shell.trashItem` 移到废纸篓，可以恢复；主进程按记录 ID 查路径，页面传不了路径 |
| 本地页面加载远程内容 | 管理页、本地播放页的 CSP 只放行 `data:` 图片和 `ytdc-media:` 媒体，没有脚本来源（脚本都在 preload 的隔离世界里） |

---

## 16. 平台差异

| 方面 | macOS | Windows | Linux |
| --- | --- | --- | --- |
| yt-dlp | `yt-dlp_macos.zip`（universal） | `yt-dlp_win.zip` / `yt-dlp_win_arm64.zip` | `yt-dlp_linux.zip` / `yt-dlp_linux_aarch64.zip` |
| FFmpeg | martin-riedl.de（arm64 / x64） | yt-dlp/FFmpeg-Builds（win64 / winarm64） | yt-dlp/FFmpeg-Builds（linux64 / linuxarm64） |
| JS 运行时 | `YouTube Desktop Helper`（Dock 不出图标，待验证） | `YouTube Desktop.exe` | `youtube-desktop`（AppImage 挂载路径） |
| 结束进程 | 进程组 `SIGTERM`，3s 后 `SIGKILL` | `taskkill /T /F` | 同 macOS |
| 运行下载来的二进制 | 应用用 `fetch` 下载并自己写入的文件不带 quarantine 扩展属性，预计 Gatekeeper 不拦截（待 M0 验证）。yt-dlp_macos 是否签名未知 | PyInstaller 程序可能被杀毒软件误报，onedir 比单文件版少（待验证） | 无 |
| 默认保存目录 | `~/Downloads` | `%USERPROFILE%\Downloads` | `xdg-user-dir DOWNLOAD` |
| 删除文件 | 移到废纸篓 | 移到回收站；文件正在被占用时失败，先关闭本地播放页（11.4） | 依赖桌面环境的回收站实现，失败时提示，不改为直接删除 |
| 系统媒体控制 | "正在播放"、媒体键（macOS 已有 Chromium 支持，待 M3 实测） | 系统媒体传输控件（未实测） | MPRIS（未实测） |
| 管理页快捷键 | ⌘⇧J，应用菜单"窗口 → 下载" | Ctrl+Shift+J | Ctrl+Shift+J |
| 实测状态 | M0、M1 实测 | 未实测 | 未实测 |

---

## 17. 测试

**单元测试**（`tests/unit/download.spec.ts`，覆盖 `src/shared/download.ts`）

| 函数 | 用例 |
| --- | --- |
| `downloadTarget` | watch / shorts / live / youtu.be / embed 地址；带 `list`、`t` 时去掉；只有 `list`、站外地址、非法 ID 时拒绝 |
| `buildArgs` | 每个画质的参数；有无 Cookie；三种代理；地址在 `--` 之后 |
| `parseLine` / `aggregateProgress` | 真实输出样例：单文件、音视频两条流、分片下载、`NA` 字段、合并阶段 |
| `classifyError` | 7.7 表里每个错误码至少一条真实输出 |
| `proxyFromPac` | 7.5 表里每一行 |
| `toNetscapeCookies` | hostOnly、secure、httpOnly、会话 Cookie |
| `summarizeFormats` | 横屏、竖屏、只有 360p、没有体积字段、直播 |
| `parseRange` | 无 Range、`a-b`、`a-`、`-n`、`b` 超出文件大小、起点超出（416）、多段、格式错误、空文件 |
| `filterLibrary` / `sortLibrary` | 标题和频道搜索、大小写和全角半角、视频 / 音频筛选、每种排序、文件不在了的记录 |
| `qualityLabel` | 横屏 1920×1080、竖屏 1080×1920、3840×2160 显示 `4K`、音频 |
| `resumePosition` | 小于 10s、结束前 10s 以内、已看完、地址带 `t` |
| 本地播放页地址 | 生成和解析；非法记录 ID 被拒绝 |
| 设置 | 第 13 节列出的用例 |

**组件**：`extractZip` 的目录穿越、符号链接越界、权限位用小的 zip 样例测试；验签用测试密钥对。

**下载记录**：`downloads.json` 损坏、字段非法、超过 50 条失败记录时的清理，用临时目录测试（主进程模块，测试时把文件读写和校验拆成可以单独调用的函数）。

**手工与自动化验证**（Playwright `_electron.launch`，`YTDC_USER_DATA` 指向临时目录）

| 场景 | 检查点 |
| --- | --- |
| 首次使用 | 组件下载进度、校验、自检，安装后立即能下载 |
| 各画质 | 用方案 17.2 里的测试视频 `aqz-KE-bpKQ`：1080p、最高画质、M4A、MP3 都能生成可播放的文件；画质和编码符合 7.3 |
| Shorts、已结束的直播回放 | 能下载；正在直播的视频提示 `live` |
| 代理 | 跟随系统、直连、自定义 HTTP、自定义 SOCKS5 |
| 暂停 / 继续 / 取消 | 续传后文件完整；取消后没有残留中间文件 |
| 退出时有任务进行中 | 弹框；下次启动显示为已暂停，可以继续 |
| 组件更新与回滚 | 清单改版本后自动切换；改回旧版本后回退；签名错误、哈希不符时保持原版本 |
| 清单 `on: false` | 下载入口显示说明，进行中的任务不受影响 |
| 断网、磁盘满、保存目录被删除 | 错误码和提示正确 |
| 登录信息 | 开启后能下载年龄限制视频；临时 Cookie 文件被删除 |
| 两种窗口模式 | 单窗口：弹层位置、"全部下载"让播放页缩成悬浮窗并在主窗口打开管理页；多窗口：主窗口提到前面并打开管理页 |
| 管理页 | 每个入口都能打开；搜索、筛选、排序；`focus` 定位；文件被移走后显示"文件已移动或删除"，移回后恢复；删除文件后废纸篓里能找到；从列表中移除后文件还在；"返回首页"回到 YouTube |
| 断网离线观看 | 断网启动，网络错误页上出现"观看已下载的视频"，进入管理页，缩略图正常，能播放 |
| 本地播放：格式 | H.264 MP4、VP9 / AV1 MP4、M4A、MP3 都能播放和拖动进度 |
| 本地播放：播放页能力 | 固定、小窗、悬浮窗、悬浮窗恢复铺满、被内置浏览器盖住时暂停、Ctrl+Tab 和 B 切换 |
| 本地播放：状态 | 续播位置；看完后从头播放；切换窗口模式后从原进度继续且保持暂停状态；切换播放页主题后从原进度继续 |
| 本地播放：其它 | 全屏（单窗口、多窗口）；快捷键；媒体键；"在线观看"后后退回到本地播放；播放中删除这个文件 |
| 本地播放：安全 | 播放页在 YouTube 页面上时，从页面里请求 `ytdc-media://play/<任意值>` 返回 404；离开本地播放页后，旧令牌请求返回 404；主窗口里请求 `ytdc-media://` 直接失败 |

上游每发一个 yt-dlp 版本，发布前用新版本跑"各画质"这一组（6.3 发布流程第 2 步）。

---

## 18. 里程碑

| 阶段 | 内容 | 产出 |
| --- | --- | --- |
| M0 验证 | 见下面的清单，用脚本在本机跑通，不写正式代码 | 实测结论补进本文（新增"M0 结论"一节） |
| M1 引擎 | `src/shared/download.ts` 及单元测试；组件管理（先用开发用的测试密钥和本地清单）；Runner；最简单的播放页弹层和主界面列表 | macOS 上能完整下载 |
| M2 完整功能 | 设置分组、登录信息、错误分类、通知、退出确认、防休眠、去重、磁盘空间检查、统计；`downloads.json` | 第 17 节的下载用例在 macOS 上通过 |
| M3 管理页与本地播放 | `allowLocalPage` 按角色登记；管理页；`ytdc-media` 协议；`player/shell.ts` 拆分和本地播放页；`PlayerHost.openLocal` 等改动（11.4） | 第 17 节的管理页和本地播放用例在 macOS 上通过 |
| M4 发布 | 正式签名密钥、清单和 FFmpeg 包上传、发布流程脚本；Windows / Linux 验证；文档同步（第 21 节） | 增量包发布 |

**M0 验证清单**

1. macOS 打包版里，用 `YouTube Desktop Helper` 以 Node 模式运行时 Dock 不出现图标；用主可执行文件对比一次。
2. yt-dlp 2026.12.06 onedir 版配合 `--js-runtimes node:<Electron>`，在 `ELECTRON_RUN_AS_NODE=1` 下能完成 `aqz-KE-bpKQ` 的探测和 1080p 下载；记录探测耗时和每个任务的启动耗时。
3. `yt-dlp_macos.zip` 用自己的 `extractZip` 解压后能运行（符号链接、可执行位）；确认 `entry` 路径。
4. 应用自己下载、解压的 yt-dlp 和 ffmpeg 在 macOS 上不被 Gatekeeper 拦截（检查 `xattr`）。
5. 各平台 FFmpeg 只保留 `ffmpeg`、`ffprobe` 后的压缩体积，决定是否要提前做精简构建。
6. `resolveProxy` 的返回格式；yt-dlp 是否接受 `socks5h://`。
7. `--progress-template` 字段选取语法和 `-O` 各阶段的真实输出，存成单元测试样例。
8. Node 24 权限模型是否限制网络（只为在文档里写准确）。
9. Windows：`windowsHide` 下 yt-dlp、ffmpeg、Electron 子进程都不闪窗口；`taskkill /T` 能结束整棵进程树（有 Windows 机器时做）。
10. 主窗口从 YouTube 首页进入本地管理页再后退时，YouTube 页面是否从往返缓存恢复（看后退的耗时和首页滚动位置）。不能恢复时把 10.1 的取舍交给评审再确认一次。
11. 单窗口模式下，播放视图（`WebContentsView`）里 `<video>` 自带的全屏按钮能让窗口进入全屏，退出后布局恢复；多窗口模式同样检查。

**M0 结论**（2026-12-17，macOS arm64）逐项记在 [2026-12-17-download-videos_changes.md](2026-12-17-download-videos_changes.md) 第 3 节。影响后续决定的三条：macOS 首次安装组件约 115 MB（超过 6.2 的约 100 MB）；从管理页后退时 YouTube 页面重新加载，不走往返缓存（10.1 需要评审再确认）；从数据中心代理出口请求时约一半被要求机器人验证，实现里加了自动重试。

---

## 19. 风险

| 风险 | 影响 | 应对 |
| --- | --- | --- |
| YouTube 收紧不需要 PO Token 的客户端 | 一段时间内下载失败 | 等 yt-dlp 跟进，清单推新版本；失败时自动检查清单；坚持不生成 PO Token |
| 用户 IP 触发 YouTube 的机器人验证 | 下载报 `bot-check`。是否会影响同一 IP 下网页播放未知 | 并发默认 2，不做批量；提示用户稍后再试 |
| 账号被封 | 用户开启登录信息后，Google 账号可能被限制 | 默认关闭，开启处常驻风险说明 |
| yt-dlp 坏版本 | 所有人下载失败 | 清单控制版本，发布前冒烟测试，可以回滚；`on` 开关 |
| 关闭 `runAsNode` fuse 的加固需求 | 下载功能失效 | 7.2 的 QuickJS-ng 备选；在 `electron-builder.js` 和 AGENTS.md 里写明依赖 |
| 首次下载组件体积大 | 用户等待，部分网络下载不下来 | 界面显示体积和进度；组件下载跟随客户端代理；必要时做精简版 FFmpeg（6.2） |
| 服务条款与分发渠道 | 法律和商店上架风险 | 第 14 节；目前只发布 dmg、NSIS、AppImage、deb，不涉及应用商店审核 |
| FFmpeg 的 Intel Mac 构建停更 | 2027-01 之后 Intel Mac 拿不到新版本 | 合并和转封装对 FFmpeg 版本不敏感，继续用最后一个版本 |
| 进入管理页后 YouTube 页面要重新加载 | 从管理页后退时首页重新加载，滚动位置丢失 | M0 第 10 项实测；影响大时改用 10.1 的方案 B |
| 用户在客户端外移动、改名文件 | 记录指向不存在的文件 | 显示"文件已移动或删除"，提供重新下载和移除；不扫描目录（1.2） |
| `player/index.ts` 拆分 | 拆出通用部分时可能影响 YouTube 播放页现有的小窗、悬浮窗行为 | 拆分单独提交，先用 `drive-player-page` skill 的现有场景回归，再加本地播放页 |

---

## 20. 参考资料

调研时间 2026-12-10。

- yt-dlp 2026.12.06 发布说明：https://github.com/yt-dlp/yt-dlp/releases/tag/2026.12.06
- yt-dlp README（许可、`--js-runtimes`、`--progress-template`、`-O`、预设别名）：https://github.com/yt-dlp/yt-dlp#readme
- yt-dlp wiki，EJS（JS 运行时优先级、最低版本、QuickJS 提醒）：https://github.com/yt-dlp/yt-dlp/wiki/EJS
- yt-dlp wiki，PO Token Guide：https://github.com/yt-dlp/yt-dlp/wiki/PO-Token-Guide
- yt-dlp wiki，Extractors / YouTube（账号封禁风险、Cookie 轮换、限流）：https://github.com/yt-dlp/yt-dlp/wiki/Extractors#youtube
- yt-dlp issue #12482（网页客户端只剩 SABR）：https://github.com/yt-dlp/yt-dlp/issues/12482
- yt-dlp/FFmpeg-Builds：https://github.com/yt-dlp/FFmpeg-Builds
- YouTube.js：https://github.com/LuanRT/YouTube.js ；求值器说明：https://ytjs.dev/guide/getting-started.html
- LuanRT/googlevideo：https://github.com/LuanRT/googlevideo
- @distube/ytdl-core：https://github.com/distubejs/ytdl-core
- bgutil-ytdlp-pot-provider：https://github.com/Brainicism/bgutil-ytdlp-pot-provider
- ytDownloader PR #654（Electron 作为 JS 运行时）：https://github.com/aandrew-me/ytDownloader/pull/654
- Open Video Downloader：https://github.com/jely2002/youtube-dl-gui
- VidBee：https://github.com/nexmoe/VidBee
- FreeTube PR #8543（移除下载）：https://github.com/FreeTubeApp/FreeTube/pull/8543
- cobalt：https://github.com/imputnet/cobalt
- youtube-dl-exec：https://github.com/microlinkhq/youtube-dl-exec
- ffmpeg-static：https://github.com/eugeneware/ffmpeg-static
- macOS FFmpeg 构建：https://ffmpeg.martin-riedl.de

---

## 21. 需要同步修改的文档

| 文档 | 改动 |
| --- | --- |
| `docs/youtube-desktop.md` 2.4 | 2.4 指向本文 |
| `docs/architecture.md` | 模块地图加 `src/main/download/`、`src/render/download/`、`src/render/downloads/`、`player/shell.ts`；3.1 的 webContents 表里主页面加管理页、播放页加本地播放页；5.3 改掉"所有 Invoke 通道只允许 main"，本地页面按角色登记；7.1 写明 `ytdc-media` 只在播放页分区；第 8 节安全表加第 15 节的内容；第 7.2 节持久化加 `downloads.json`、`userData/downloads/thumbs` 和 `userData/components`；第 11 节加日志前缀 `[download]`、`[component]`、`[media]`；第 15 节加 `runAsNode` 依赖 |
| `AGENTS.md` | "必须遵守的约束"加：下载功能依赖 `runAsNode` fuse，不要关闭；组件清单的签名私钥不进仓库；`protocol.registerSchemesAsPrivileged` 整个应用只能调用一次，新协议加到 `src/main/index.ts` 里的同一个调用；`ytdc-media` 不要注册到主分区 |
| `docs/ga-analytics.md` | 第 14 节的事件 |
| `README.md`、`README_zh-tw.md`、`README_en-us.md`、`app/README.md` | 功能说明、首次使用会下载组件、登录信息的风险、第三方组件的许可、管理页和离线观看 |
| `CHANGELOG.md` | 新增下载、管理页、本地播放 |
| 新增 `docs/components.md` | 清单格式、签名、发布与回滚流程（实现后从本文第 6 节整理过去） |
