# 下载组件：来源、安装与更新

| 项目 | 内容 |
| --- | --- |
| 适用代码 | 2026-12-18 的 `master` |
| 读者 | 维护下载功能、排查组件安装问题的工程师 |
| 相关文档 | 方案 [specs/2026-12-17-download-videos.md](../specs/2026-12-17-download-videos.md) 第 6 节（下文"download x.y"，其中"组件清单"和"签名"两部分已不再采用，见第 1 节）；客户端实现 `src/main/download/components.ts`，来源表和地址解析在 `src/shared/components.ts` |

视频下载用到两个组件：yt-dlp（onedir 包）和 FFmpeg（`ffmpeg` + `ffprobe`）。它们不打进安装包，用户第一次下载时由客户端下载安装。

---

## 1. 来源

客户端直接从上游下载，不经过我们自己的服务器，也不校验签名（2026-12-17 决定，取代方案 6.3 的签名清单）。

| 组件 | 平台 | 上游 | 下载的文件 | 校验文件 |
| --- | --- | --- | --- | --- |
| yt-dlp | 全部 | GitHub Release [yt-dlp/yt-dlp](https://github.com/yt-dlp/yt-dlp/releases) 的最新正式版 | `yt-dlp_macos.zip`（universal）、`yt-dlp_win.zip`、`yt-dlp_win_arm64.zip`、`yt-dlp_linux.zip`、`yt-dlp_linux_aarch64.zip` | 同一个 release 的 `SHA2-256SUMS` |
| FFmpeg | macOS arm64 / x64 | [ffmpeg.martin-riedl.de](https://ffmpeg.martin-riedl.de) 的最新正式版（已签名并公证） | `ffmpeg.zip`、`ffprobe.zip` 各一个 | 每个 zip 旁边的 `<文件>.sha256` |
| | Linux x64 / arm64 | 同上 | 同上 | 同上 |
| | Windows x64 / arm64 | GitHub Release [yt-dlp/FFmpeg-Builds](https://github.com/yt-dlp/FFmpeg-Builds/releases/tag/latest)（yt-dlp 推荐的构建，GPL） | `ffmpeg-master-latest-win64-gpl.zip` / `…-winarm64-gpl.zip`，取出 `bin/ffmpeg.exe`、`bin/ffprobe.exe`、`LICENSE.txt` | release 里的 `checksums.sha256` |

**怎么确定版本**

- yt-dlp：请求 `https://github.com/yt-dlp/yt-dlp/releases/latest`，它重定向到 `/releases/tag/<版本>`，从重定向地址取版本号。不调用 GitHub API：未登录时每个 IP 每小时只有 60 次，共用代理出口时容易超。
- FFmpeg（martin-riedl）：请求 `/redirect/latest/<macos|linux>/<arm64|amd64>/release/<ffmpeg|ffprobe>.zip`，它重定向到 `/download/<os>/<arch>/<构建编号>_<版本>/…`，从地址里取版本号（2026-12-17 是 `9.1`）。`ffmpeg` 和 `ffprobe` 两次解析出的版本不同时（正好在中间发布了新版本），这次安装失败，下次再试。
- FFmpeg（FFmpeg-Builds）：`latest` 每天重新构建、文件名不变，没有版本号。装好后取 `ffmpeg -version` 第一行的版本（形如 `N-122345-g1a2b3c4d5e-20261216`）当目录名。

重定向地址都要通过 `src/shared/components.ts` 的解析函数：只接受同一个站点、https、同一个仓库或平台的路径，版本号要能当目录名（`^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`）。Electron 的 `session.fetch` 不支持 `redirect: 'manual'`，也拿不到跳转后的地址，所以取重定向用 `net.request` 的 `redirect` 事件（`components.ts` 的 `redirectTarget`）。

**完整性和它防不住的情况**

每个文件下载时边下边算 SHA-256，和上游在同一处发布的校验文件比对，对不上就不解压、不切换版本。这能发现下载不完整、被代理或中间环节改坏的文件。

它防不住上游本身被入侵：GitHub 仓库或 martin-riedl 的服务器被人控制后，文件和校验文件可以一起被替换，客户端会照样安装。这是不验签名换来的简单：不用维护自己的服务器、清单和签名密钥，yt-dlp 发新版后客户端直接跟上。也没有了方案 6.3 里"清单 `on: false` 远程关闭下载"和"暂缓有问题的上游版本"这两个手段：上游发了坏版本，只能等上游修复，或者发客户端更新。

---

## 2. 安装与更新

```mermaid
flowchart TD
    A["触发：弹层里点'下载组件'（没装时）；<br/>已安装：启动 30s 后、每 6 小时、<br/>任务因 extractor / http-403 失败后（10 分钟内最多一次）、<br/>设置里'检查更新'"] --> B["解析下载计划：版本、地址、上游 SHA-256、体积（HEAD）<br/>youtube 分区的请求，跟随客户端代理"]
    B -- 访问不了 --> X["记日志，保持现有版本"]
    B --> E{"yt-dlp 版本和 current.json 一致？"}
    E -- 是 --> Z["结束"]
    E -- 否，或首次安装 --> F["下载到 components/.tmp<br/>边下边算 SHA-256，和上游校验文件比对"]
    F -- 不一致 --> X
    F -- 一致 --> G["解压到 components/<名称>/.stage-*<br/>yt-dlp：整包，恢复权限位和符号链接，防目录穿越<br/>FFmpeg：只取 ffmpeg、ffprobe"]
    G --> H["自检：yt-dlp --version、ffmpeg -version、ffprobe -version（各 30s）"]
    H -- 失败 --> X
    H -- 通过 --> I["改名为 components/<名称>/<版本>/，写 .entry<br/>原子写入 current.json，记上一个版本<br/>新任务使用新版本"]
    I --> J["下次启动时删除不在使用的旧版本，保留上一个版本"]
```

- **yt-dlp 跟随上游最新正式版**，装过组件后定时检查，有新版本就装到新的版本目录。不用 yt-dlp 自己的 `-U`。
- **FFmpeg 不自动更新**，只在首次安装和设置里的"重新安装"时下载。合并和转封装对 FFmpeg 版本不敏感，Windows 的整包约 206 MB，没必要跟着上游每天的构建走。
- 没装过组件的用户只在打开画质弹层时向上游查一次版本和体积（几次很小的请求），用来显示首次要下载的总量；解析结果 10 分钟内复用，点"下载组件"时不再查。
- 版本按目录隔离，安装新版本时正在运行的任务用的是旧目录，不受影响。`current.json` 只在全部组件都装好后写入，装了一半的不切换。
- "重新安装"会重新解析、下载全部组件；有任务在下载时不允许（正在使用的版本目录会被替换）。
- Windows 的 FFmpeg 整包用 `extractEntries` 流式取出需要的三个文件，不把 206 MB 的 zip 读进内存（实测内存约 100 MB，1s 内完成）。yt-dlp 的 onedir 包用 `extractZip` 整包解压，二者都在 `src/main/update/archive.ts`。
- 单个文件超过 600 MB 时中止下载，防止异常响应把磁盘写满。

**续传、重试和超时（2026-12-18，`src/main/download/transfer.ts`）**

2026-12-18 用户反馈 Windows 的 FFmpeg 整包（约 206 MB）下载到 99% 失败后要从头再下。原来的 `downloadFile` 用一次 fetch 加 30 分钟总超时，失败时丢掉临时文件；连接正常结束但字节数不够时只会报 SHA-256 不匹配。现在：

- 临时文件按期望的 SHA-256 命名为 `components/.tmp/<sha256>.part`，失败或退出都保留（启动时只清掉 7 天前、空的、旧版本随机命名的残留）。重试（包括重开客户端后）带 `Range: bytes=<已有字节>-` 从断点续传。
- 服务器不支持 Range 返回 200 时，丢掉已有部分从头写；返回 206 时检查 `Content-Range` 的起点和总长，起点对不上或上游文件在两次请求间变了（FFmpeg-Builds 每天重建）就放弃旧的部分重来。返回 416 时先在本地算已有部分的 SHA-256，对得上直接完成。
- 没有整个下载的总时长限制，只有"连续 60s 没收到任何字节"的空闲超时。
- 响应头有 `Content-Length` / `Content-Range`，或调用方知道 HEAD 的体积时，收到的字节少于预期按网络中断处理（保留 `.part`、续传），不再误报校验失败。没用 HEAD 体积（`onTotal` 从响应头补上）时也能正确判断。
- 网络错误、408 / 425 / 429 / 5xx、连接中断、半截结束自动重试，每个文件最多 4 次（含第一次），间隔 1s / 2s / 4s。完整下载后 SHA-256 仍不一致时删掉 `.part` 从头再下一次，还不对才报 `verify` 错误。
- 解析版本、取校验文件的元数据请求（`fetchText`、`redirectTarget`）遇到网络错误也自动重试 2 次。
- 下载成功并装好（`rename` 到版本目录）后才删对应的 `.part`；失败时保留，设置里显示已保留的字节数，重试会继续。
- **Windows 的目录改名重试**：2026-12-18 在 Windows x64 实测，FFmpeg 解压、自检都通过后，`rename(.stage-* → <版本>)` 连续报 `EPERM: operation not permitted`，大约 3 秒后再试才成功（刚运行过的 `ffmpeg.exe` / `ffprobe.exe` 被系统短暂占用；`rm` 临时目录当时能成功）。`retryWindowsFs` 对 Windows 上版本目录的 `rename` / `rm` 遇到 `EPERM`、`EACCES`、`EBUSY` 自动重试，间隔 50 / 100 / 200 / 400 / 800 / 1500 / 2000 / 3000 / 3000 ms（约 11 秒）；其它平台和其它错误直接抛。没有这次重试时，下载和自检都成功了却报失败，旧代码还会删掉下好的文件、让用户重新下载 206 MB，正是用户反馈的"到 99% 失败"。

**失败原因**

`ComponentsState.error` 仍只有 `network` / `verify` / `download` / `selftest` 四类，新增 `failure` 记录具体原因：`component`、`file`、`detail`（例如 `HTTP 403 (github.com)`、`timeout: no data for 60s`、`connection closed after … of … bytes`、`SHA-256 mismatch (… bytes)`）、`downloaded`（已保留可续传的字节数）、`size`、`attempts`、`at`。`detail` 只包含主机名、文件名和字节数，不含 Cookie、请求头或带查询参数的地址。设置"下载 → 组件"和播放页画质弹层都显示类别、组件 / 文件、具体原因、保留的进度和尝试次数；后台更新 yt-dlp 失败也显示原因，下次成功装好或检查确认已是最新时清掉。

**手动下载**

设置"下载 → 组件"的"手动下载"区总是显示（不依赖下载计划是否解析成功，来源见 `src/shared/components.ts` 的 `componentDownloadHints`）：

- 每个组件一个"打开发布页"按钮（`download:open-component-page`），主进程按来源表生成地址，走 `nav-guard.ts` 的 `openExternal` 在系统默认浏览器打开上游发布页（内置浏览器不一定能下载文件），并列出需要下载的文件名。解析过下载计划后，上面的"下载地址"一行还会列出带具体版本号的完整地址，可以选中复制。
- 每个组件一个"从本地文件安装…"按钮（`download:import-component`），主进程弹出原生文件选择框（可多选 zip）。选中的文件按 SHA-256 和下载计划里的上游哈希匹配（不依赖文件名和顺序；macOS / Linux 的 FFmpeg 要同时选 `ffmpeg.zip` 和 `ffprobe.zip`），全部匹配后走和自动下载相同的解压、自检、切换版本流程；哈希对不上或少了文件按 `verify` 失败并指出是哪个文件。校验用的哈希仍从上游的校验文件解析，所以完全断网时这个入口也会卡在解析计划。

## 3. 本地文件

```text
userData/components/
  current.json               { "yt-dlp": "2026.12.12", "ffmpeg": "9.1", "previous": { … } }
  yt-dlp/2026.12.12/…        onedir 解压结果，.entry 记可执行文件的相对路径（yt-dlp_macos 等）
  ffmpeg/9.1/ffmpeg、ffprobe  Windows 还有 LICENSE.txt
  cache/                     yt-dlp 的 --cache-dir（播放器脚本的解算缓存）
  .tmp/<sha256>.part         可续传的下载临时文件（成功后删除；失败 / 退出保留，启动时清掉 7 天前和其它残留）
```

## 4. 体积（2026-12-17 实测）

| 平台 | yt-dlp | FFmpeg | 首次下载合计 |
| --- | --- | --- | --- |
| macOS arm64 | 55.7 MB（`yt-dlp_macos.zip`，162 个条目，没有符号链接，`entry` 为 `yt-dlp_macos`） | 28.6 + 28.5 MB（9.1） | 约 113 MB |
| macOS x64 | 同上 | 34.1 + 34.0 MB（9.1） | 约 124 MB |
| Linux x64 | 41.5 MB（`entry` 为 `yt-dlp_linux`） | 33.6 + 33.5 MB（9.1） | 约 109 MB |
| Linux arm64 | 40.9 MB（`entry` 为 `yt-dlp_linux_aarch64`） | 29.0 + 28.9 MB（9.1） | 约 99 MB |
| Windows x64 | 24.0 MB（`entry` 为 `yt-dlp.exe`） | 205.8 MB（整包） | 约 230 MB |
| Windows arm64 | 23.3 MB（`entry` 为 `yt-dlp_arm64.exe`） | 146.1 MB（整包） | 约 169 MB |

Windows 的 FFmpeg 整包里还有 ffplay 和文档，只用到其中约三分之二；上游没有只含 ffmpeg、ffprobe 的包。这是不自己托管文件的代价之一，精简版 FFmpeg（方案 6.2）仍留在二期。

martin-riedl 的 Linux 构建是动态链接 glibc 的（依赖 `libc.so.6`、`libstdc++.so.6` 等系统库），太旧的发行版上可能运行不了，自检会失败。2026-12-18 在 Windows x64 开发版上经代理按真实上游装过一次（yt-dlp 2026.12.12、FFmpeg `N-130113-g19ca7cf527-20261217`，约 230 MB），暴露出上面的改名 EPERM，加重试后装好、自检通过；Linux 仍未在真机上装过（只在 macOS 上核对了 zip 结构和解压）。

---

## 5. 开发与验证

- 下载走客户端代理。国内网络开发时设 `YTDC_PROXY=<代理地址>`，组件请求和 yt-dlp 都走它。
- 验证时用独立的 `YTDC_USER_DATA`，并在 `config.json` 里把 `download.dir` 设到临时目录，不要写进自己的下载目录。`verify-download` skill 会按真实上游安装组件；同一个数据目录只装一次，要重新验证首次安装就换一个数据目录。
- 排查安装问题看 `main.log` 里的 `[component]`：`download <host><path>`（下载了什么）、`download <n>/<总次数> failed (...); retry in ...ms with ... bytes kept`（自动重试）、`server did not honor Range; restarting ...`（服务器不支持续传，从头写）、`using local files for ...`（手动选择的本地文件）、`self test`（自检输出）、`failed (<原因>): <具体原因>`（`network` 上游访问不了或连接中断、`verify` SHA-256 对不上、`download` 下载 / 写入 / 解压失败、`selftest` 运行不了）。设置里显示的 `failure.detail` 和这里的 `failed` 行是同一段原因。
- 组件传输层的回归测试在 `tests/unit/transfer.spec.ts`：用本地 HTTP 服务器模拟正常结束但只传了一半、服务器忽略 Range、空闲超时、5xx、404、完整下载后 SHA-256 不对、416 复用已下完的 `.part`、多次失败后保留的字节数，不依赖真实上游。

## 6. 许可

yt-dlp 的可执行文件整体按 GPLv3+ 授权（源码 Unlicense），FFmpeg 是 GPL 构建。两者都由客户端在运行时从上游下载，是独立程序，通过命令行调用，不链接进客户端；我们不分发它们的二进制。设置的"下载 → 组件"里列出名称、版本、许可和上游地址（download 14）。
