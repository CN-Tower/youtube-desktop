# 下载组件：来源、安装与更新

| 项目 | 内容 |
| --- | --- |
| 适用代码 | 2026-12-17 的 `master` |
| 读者 | 维护下载功能、排查组件安装问题的工程师 |
| 相关文档 | 方案 [specs/download-videos.md](../specs/download-videos.md) 第 6 节（下文"download x.y"，其中"组件清单"和"签名"两部分已不再采用，见第 1 节）；客户端实现 `src/main/download/components.ts`，来源表和地址解析在 `src/shared/components.ts` |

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

## 3. 本地文件

```text
userData/components/
  current.json               { "yt-dlp": "2026.12.12", "ffmpeg": "9.1", "previous": { … } }
  yt-dlp/2026.12.12/…        onedir 解压结果，.entry 记可执行文件的相对路径（yt-dlp_macos 等）
  ffmpeg/9.1/ffmpeg、ffprobe  Windows 还有 LICENSE.txt
  cache/                     yt-dlp 的 --cache-dir（播放器脚本的解算缓存）
  .tmp/                      下载中的文件，启动时清空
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

martin-riedl 的 Linux 构建是动态链接 glibc 的（依赖 `libc.so.6`、`libstdc++.so.6` 等系统库），太旧的发行版上可能运行不了，自检会失败。Windows、Linux 都没有在真机上装过（只在 macOS 上核对了 zip 结构和解压）。

---

## 5. 开发与验证

- 下载走客户端代理。国内网络开发时设 `YTDC_PROXY=<代理地址>`，组件请求和 yt-dlp 都走它。
- 验证时用独立的 `YTDC_USER_DATA`，并在 `config.json` 里把 `download.dir` 设到临时目录，不要写进自己的下载目录。`verify-download` skill 会按真实上游安装组件；同一个数据目录只装一次，要重新验证首次安装就换一个数据目录。
- 排查安装问题看 `main.log` 里的 `[component]`：`download <host><path>`（下载了什么）、`self test`（自检输出）、`failed (<原因>)`（`network` 上游访问不了、`verify` SHA-256 对不上、`download` 下载或解压失败、`selftest` 运行不了）。

## 6. 许可

yt-dlp 的可执行文件整体按 GPLv3+ 授权（源码 Unlicense），FFmpeg 是 GPL 构建。两者都由客户端在运行时从上游下载，是独立程序，通过命令行调用，不链接进客户端；我们不分发它们的二进制。设置的"下载 → 组件"里列出名称、版本、许可和上游地址（download 14）。
