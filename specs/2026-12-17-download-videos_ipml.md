# 视频下载：实现说明

| 项目 | 内容 |
| --- | --- |
| 状态 | 已实现 M1~M3，2026-12-17。macOS（arm64，Electron 45.6.1 开发版）上用真实应用实测，单窗口、多窗口各跑一次；未登录；Windows / Linux 未测。同日改为组件直接从上游下载、不验签名（第 2 节第 1 条）；按用户要求把下载管理改成主页面上的 modal、去掉主界面的下载列表（第 2 节第 2 条） |
| 对应方案 | [2026-12-17-download-videos.md](2026-12-17-download-videos.md)（下文"方案 x.y"） |
| 代码编号 | 注释里的"download x.y"指方案章节 |
| 未完成 | Windows / Linux 真机验证、macOS 打包版验证（第 5 节）。方案 M4 里的正式清单、签名密钥和 FFmpeg 包上传不再需要 |

按方案实现：yt-dlp 子进程下载、FFmpeg 合并，两者作为组件在首次使用时直接从上游（GitHub Release、ffmpeg.martin-riedl.de）下载，按上游的 SHA-256 校验，yt-dlp 自动跟随上游最新版；JS 运行时用客户端自己的 Electron（`ELECTRON_RUN_AS_NODE`，macOS 用 Helper）；播放页 header 的画质弹层、主页面上的下载管理 modal、播放页里的本地播放页（`ytdc-media://` 协议，令牌授权，自己处理 Range）。和方案不同的地方列在第 2 节。

---

## 1. 改动清单

**主进程**

| 文件 | 改动 |
| --- | --- |
| `src/main/download/index.ts`（新增） | `DownloadService`：开始（地址重建、去重、保存目录检查、磁盘空间提示、文件名序号）、队列和并发、机器人验证自动重试、暂停 / 继续 / 取消 / 重试 / 移除 / 下载中删除（`delete`：结束进程、删中间文件、移除记录）、完成后的通知和统计、防休眠、退出确认；本地播放的 `local:open` / `local:position` / `local:action`；`registerDownloadIpc()` 注册全部下载通道 |
| `src/main/download/runner.ts`（新增） | `ProcessRun`：参数数组 spawn（不经过 shell）、按行切分 stdout / stderr、保留 stderr 最后 50 行、超时；`killTree`：macOS / Linux 进程组 SIGTERM，3s 后 SIGKILL，Windows `taskkill /T /F` |
| `src/main/download/probe.ts`（新增） | `yt-dlp -J`，60s 超时，按视频 ID 缓存 10 分钟，失败不缓存；机器人验证时 4s 后重试一次 |
| `src/main/download/components.ts`（新增） | `ComponentManager`：从上游解析下载计划（`net.request` 取 yt-dlp 的 `releases/latest`、martin-riedl 的 `redirect/latest` 重定向地址得到版本，读上游校验文件得到 SHA-256，HEAD 得到体积），youtube 分区的请求跟随代理；下载时边算 SHA-256 和上游比对；yt-dlp 用 `extractZip` 整包解压，FFmpeg 用 `extractEntries` 取出 ffmpeg、ffprobe；自检（`yt-dlp --version`、`ffmpeg -version`、`ffprobe -version`）后改名为版本目录、写 `.entry`；原子写 `current.json`（记上一个版本）；启动时清理旧版本和 `.tmp`；装过组件后 30s / 每 6h / 失败后检查 yt-dlp 新版本，FFmpeg 不自动更新 |
| `src/main/download/runtime.ts`（新增） | JS 运行时路径（macOS 的 `<App> Helper`）；子进程环境变量（删 `NODE_*`、代理变量、`ELECTRON_*`，设 `ELECTRON_RUN_AS_NODE`、`PYTHONUTF8`） |
| `src/main/download/cookies.ts`（新增） | 只导出 youtube.com 域的 Cookie 到 `tmpdir/ytdc-ck-<pid>-*/cookies.txt`（0700 / 0600），任务结束删除；启动时只清理已退出进程留下的目录 |
| `src/main/download/library.ts`（新增） | `downloads.json` 读写（逐条校验、1s 合并写入、临时文件改名、退出前同步写）、文件是否还在（16 并发 stat）、缩略图缩放缓存成 data URL |
| `src/main/download/media-protocol.ts`（新增） | `ytdc-media` 特权协议定义；只在播放页分区注册处理函数；令牌绑定 webContents、新的跨文档导航和销毁时作废；Range 200 / 206 / 416；扩展名白名单 |
| `src/main/download/pages.ts`（新增） | 本地播放页的地址和 `allowLocalPage` 登记；本地播放页地址的生成和解析 |
| `src/main/update/archive.ts` | 中央目录解析拆成函数；新增 `extractZip`：整包解压、恢复权限位、符号链接（目标不能越界）、拒绝目录穿越、先解到 `.tmp` 再改名；新增 `extractEntries`：从 zip 文件流式取出指定条目到指定路径，不把整个 zip 读进内存（Windows 的 FFmpeg 整包约 206 MB），逐个校验大小和 CRC32 |
| `src/main/ipc-router.ts` | `allowLocalPage(url, roles)` 按页面登记角色；`Caller.localPage` |
| `src/main/index.ts` | app ready 前 `protocol.registerSchemesAsPrivileged`；创建 `DownloadService`、`registerDownloadIpc`；`openDownloads()`（单窗口播放页先缩成悬浮窗，推 `download:open` 让主页面打开下载管理 modal，短时间重试，dom-ready 时补发；主页面重新加载时 modal 开着就重新打开，按 `download:visible` 记录）；`before-quit` 和 `app:restart` 的下载确认；主窗口获得焦点时刷新文件状态；未打包时的 `__ytdcDownloads` 等自动化入口 |
| `src/main/windows/main-window.ts` | Windows / Linux 主页面 Ctrl+Shift+J（打开下载管理） |
| `src/main/windows/player-host.ts` | `openLocal`、`localRecord`；`sameVideo` 按记录 ID 比较本地播放页；打开本地播放页时不同步 Cookie；`readResume` 支持本地播放页 |
| `src/main/menu.ts` | macOS"窗口 → 下载"（⌘⇧J） |
| `src/main/settings.ts` | `setDownloadDir()`（只给原生目录选择框用） |
| `src/main/analytics.ts` | 新事件名 |
| `src/main/windows/browser-host.ts` | 壳页按 `['browser']` 登记 |

**共用**

| 文件 | 改动 |
| --- | --- |
| `src/shared/download.ts`（新增） | 类型；`downloadTarget`；`buildArgs` / `buildProbeArgs` / `redactArgs`；`parseLine`、进度累计 `trackLine` / `aggregateProgress`；`classifyError`；`proxyFromPac`；`toNetscapeCookies`；`summarizeFormats` / `probeSummary`；`parseRange`；`filterLibrary` / `sortLibrary`；`qualityLabel`；`resumePosition` / `isWatched`；本地播放页地址；下载记录的校验和清理 |
| `src/shared/components.ts`（新增） | 上游来源表（各平台的 yt-dlp 包和可执行文件名、FFmpeg 来源）、重定向地址的解析和校验（同一站点、同一仓库或平台、版本号能当目录名）、sha256sum 格式校验文件的解析、`ffmpeg -version` 的版本、`current.json`、`ComponentsState` |
| `src/shared/download-text.ts`（新增） | 错误码、画质、阶段、状态对应的词表 key（主进程通知和页面共用） |
| `src/shared/ipc.ts` | 方案第 12 节的通道，去掉 `download:close-page`、`download:focus`，新增 `download:visible`（send）、`download:open`（push）；`download:control` 开放给播放页并多了 `delete`；`download:thumb`、`download:delete-file` 也开放给播放页（下载面板的封面和已下载的删除）；设置分组 `download` |
| `src/shared/settings.ts` | `download` 设置项；`SettingsPatch` 里的 `download` 不含 `dir`；`normalizeSettings` 校验绝对路径 |
| `src/shared/i18n/{zh,zh-TW,en}.json` | `download` / `downloads` 前缀的文案，`menuDownloads`、`tabDownload` |

**页面**

| 文件 | 改动 |
| --- | --- |
| `src/render/download/`（新增） | `PlayerPopover.vue`（下载面板：标题行右边"下载管理"链接；下载中、已下载都显示封面和进度条，下载中删除 / 暂停 / 继续，已下载删除（点两次）/ 再次下载 / 播放；本地播放页只有"在线原视频"）、`player-button.ts`（YouTube 播放页和本地播放页共用的下载按钮）、`TaskRow.vue`、`Thumb.vue`、`Icon.vue`；`popover.ts`（顶层 popover 定位、light dismiss）、`shadow.ts`（closed Shadow DOM 挂载）、`store.ts`（任务和组件状态）、`format.ts`、`progress-ring.ts`；`player-button.ts`、`main-button.ts`（主界面下载按钮上的进度环）；样式 `download.css`、`popover.css` |
| `src/render/downloads/`（新增） | 下载管理 modal：`index.ts`（`createDownloadsModal()`，closed Shadow DOM、按键拦截、Tab 限制在 modal 内）、`api.ts`、`App.vue`、`LibraryCard.vue`、`downloads.css` |
| `src/render/player/shell.ts`（新增） | 从 `player/index.ts` 拆出的通用部分：状态、header、悬浮条、小窗 / 悬浮窗布局、两个退出握手、startPaused、covered / hidden、A / B / S / Esc / G；`MediaAdapter` |
| `src/render/player/local.ts`（新增） | 本地播放页：`<video>`（铺满 header 以下，没有底部信息栏）、header 的下载按钮、续播、保存进度、快捷键、文件不在 / 解码失败提示、音频封面、`mediaSession` |
| `src/render/player/index.ts` | 改为 YouTube 媒体适配器 + shell；本地播放页先分流；header 加下载按钮 |
| `src/render/player/header.ts` | `initPlayerHeader({ extra })` |
| `src/render/main/index.ts`、`masthead.ts` | 创建下载管理 modal（和设置 modal 互斥）；masthead 下载按钮（描边图标，一直显示，点击打开下载管理，提示里带快捷键）；`download:open` 推送打开 modal |
| `src/render/main/offline.ts`、`resources/offline.html` | 网络错误页"观看已下载的视频" |
| `src/render/settings/App.vue`、`settings.css` | "下载"分组 |
| `src/render/shared/icons.ts`、`css/download-button.css`、`css/local-player.css` | 图标（含描边的 `downloadOutline`）；进度环；本地播放页布局 |
| `resources/local-player.html`（新增） | 本地播放页，CSP 不允许脚本 |

**脚本、测试、文档**

| 文件 | 改动 |
| --- | --- |
| `tests/unit/download.spec.ts`、`components.spec.ts`、`archive.spec.ts`（新增），`settings.spec.ts` | 方案第 17 节的单元测试，进度和错误分类用 yt-dlp 2026.12.12 的真实输出 |
| `.claude/skills/verify-download/`（新增） | 三个验证场景（第 4 节），组件按真实上游安装 |
| `docs/components.md`（新增）、`docs/architecture.md`、`docs/ga-analytics.md`、`docs/youtube-desktop.md`、`AGENTS.md`、`electron-builder.js`、`CHANGELOG.md`、三份 README、`app/README.md` | 方案第 21 节列出的同步 |

## 2. 和方案不同的地方

1. **组件直接从上游下载、不验签名**（2026-12-17 决定，取代方案 6.3 的签名清单）。yt-dlp 从 GitHub Release（yt-dlp/yt-dlp）的最新正式版下载；FFmpeg 在 macOS、Linux 从 ffmpeg.martin-riedl.de 的最新正式版下载，在 Windows 从 GitHub Release（yt-dlp/FFmpeg-Builds）下载。不经过 cntower.org.cn，不维护自己的清单、签名密钥和 FFmpeg 重新打包。完整性只靠 https 和上游同一处发布的 SHA-256 校验文件：能发现下载不完整、被中间环节改坏，防不住上游本身被入侵。和方案 6.3、6.4 相比少了这些：清单 `on: false` 远程关闭下载、暂缓或回滚有问题的上游版本（yt-dlp 跟随上游最新版，上游发了坏版本只能等上游修复或发客户端更新）、自己打包只含 ffmpeg / ffprobe 的 FFmpeg（Windows 只能下载约 206 MB 的整包，取出其中三个文件）。FFmpeg 不自动更新，只在首次安装和"重新安装"时下载。设计见 [docs/components.md](../docs/components.md)。
2. **下载管理改成主页面上的 modal，去掉主界面的下载列表**（2026-12-17 按用户要求）。方案 10.1 采用的是主窗口导航到本地页面 `resources/downloads.html`，实现后那个页面上没有 YouTube 自己的 header，只有客户端的按钮，看起来很空；后退时 YouTube 还要重新加载（M0 第 10 项）。改成和设置 modal 一样挂在主页面上（接近方案 10.1 的方案 C），YouTube 的 header 和页面状态不变，打开、关闭不导航，`resources/downloads.html` 删除。主界面 masthead 的下载按钮改成描边图标、一直显示，点击直接打开下载管理，方案 9.2 的下载列表（`Bubble.vue`）删除。播放页画质弹层去掉"全部下载"，标题旁加"下载管理"链接；当前视频正在下载时显示封面、状态和进度条，可以暂停、继续、删除（删除是取消下载并从列表里移除）。在启动页、网络错误页上也能打开 modal，缩略图用本地的 data URL。
3. **播放页下载面板和本地播放页**（2026-12-18 按用户要求）：下载中、已下载都显示封面和进度条，点"下载"后面板不关，换成下载中的样子（去掉"已开始下载"轻提示）；"下载管理"链接放到"下载"标题同一行，前面加跳转图标；删除按钮是红色描边和文字，已下载的删除点两次（第一次说明文件会移到废纸篓）。本地播放页去掉底部信息栏（"在文件夹中显示""用系统播放器打开"只在下载管理的"更多"菜单里），header 的"在线观看原视频"换成和 YouTube 播放页一样的下载按钮，面板里是这条记录和"在线原视频"，不显示删除。为此 `download:thumb`、`download:delete-file` 也开放给播放页。
4. **机器人验证自动重试**。实测同一代理出口约一半的 yt-dlp 请求被要求"Sign in to confirm you're not a bot"，隔几秒再试多半能过。探测失败后 4s 重试一次，下载失败后 5s、15s 各重试一次，还不行才报 `bot-check`。方案没有重试。
5. **再次下载同一视频时文件名加序号**。方案的 `%(title).150B [%(id)s].%(ext)s` 在文件已存在时，yt-dlp 会直接跳过下载（"has already been downloaded"），"再次下载"换画质会拿到旧文件。任务创建时挑一个保存目录里没被占用、其它记录也没在用的序号，从第二次起文件名是 `… [ID] (2).mp4`，记在 `DownloadRecord.tag`。取消时按 `[ID] (n).` 找这个任务的中间文件。
6. **记录多了 `dir`**。保存目录在任务创建时确定，暂停后改了设置也在原目录续传。`dir`、`filePath`、`tag` 都不推给页面。
7. **`download:storage` 也开放给播放页**，并带上 `defaultQuality`。画质弹层要显示"保存到"和默认画质，播放页调不了 `settings:get`。
8. **`download:start` 多了 `force`**，空间可能不足时返回 `{ ok: false, error: 'low-space', freeBytes, needBytes }`，弹层显示提示和"仍然下载"。`download:check-components` 多了 `{ force }`，对应设置里的"重新安装"（有任务在下载时不重新安装）。
9. **启动时排队中的任务也改成已暂停**。方案只写了进行中的任务；排队中的不改的话，崩溃后它们会留在队列里，没有人调度。
10. **开启"使用登录信息"时不传 `player_client`**。方案写的"改用 `tv_downgraded,web`"是 yt-dlp 带 Cookie 时自己的选择，客户端不覆盖。
11. **本地播放页的内容不放进 Shadow DOM**。页面是我们自己的本地文件，CSP 不允许脚本；主进程读取续播进度（`readResume`）和等待布局（`waitPlayerLayout`）要在主世界查到 `<video>` 和 html 上的类名。下载管理 modal、画质弹层仍在 closed Shadow DOM 里。
12. **组件版本目录里记一个 `.entry`**：每个版本目录记下自己的可执行文件路径。来源表里的文件名可能随客户端更新而变（上游改了包结构），已经装好的旧版本要按装的时候的路径找。
13. **postprocess 进度在 stderr**（实测），stdout 和 stderr 的带前缀行都解析。
13. 组件来源表、地址解析和组件状态放在单独的 `src/shared/components.ts`，文案 key 映射放在 `src/shared/download-text.ts`，`src/shared/download.ts` 已经很长。

## 3. M0 结论（2026-12-17，macOS arm64）

| 项 | 结论 |
| --- | --- |
| 1. Helper 以 Node 模式运行时 Dock 不出图标 | 开发版的 `Electron Helper` 能当 JS 运行时（`v24.23.0`），下载过程中没有出现额外的 Dock 图标。打包版的 `YouTube Desktop Helper` 未验证 |
| 2. yt-dlp onedir + `--js-runtimes node:<Electron Helper>` | yt-dlp 2026.12.12（方案写的是 2026.12.06，之后又发了新版本）能完成 `aqz-KE-bpKQ` 的探测（约 3.6s）和下载；360p（格式 18，单文件）和 480p / 720p（音视频两条流加合并）都实测过 |
| 3. `yt-dlp_macos.zip` 用 `extractZip` 解压 | 55,660,414 字节，162 个条目，没有符号链接，`entry` 为 `yt-dlp_macos`（zip 根目录，旁边是 `_internal/`）。解压后能运行，自检通过 |
| 4. Gatekeeper | 应用自己下载、解压的 yt-dlp 和 ffmpeg 只有 `com.apple.provenance`，没有 `com.apple.quarantine`，开发版运行时没有被拦。打包、签名后的版本未验证 |
| 5. FFmpeg 体积 | 直接下载上游文件后，首次安装合计：macOS arm64 约 113 MB、macOS x64 约 124 MB、Linux x64 约 109 MB、Linux arm64 约 99 MB、Windows x64 约 230 MB、Windows arm64 约 169 MB（[docs/components.md](../docs/components.md) 第 4 节）。Windows 上游只有含 ffplay、文档的整包。多数平台超过方案 6.2 的约 100 MB，精简版 FFmpeg 留在二期考虑 |
| 6. `resolveProxy` 和 `socks5h` | `YTDC_PROXY=http://…` 时下载走代理成功（直连在测试网络里访问不了 YouTube）。`socks5h://` 没有实测 |
| 7. 进度模板和 `-O` 的真实输出 | 字段选取语法可用；缺少的字段直接省略，不是 null；`download:` 进度在 stdout，`postprocess:` 进度在 stderr；音视频分开下载时 `format_id` 依次是视频、音频；续传时已下完的那条流不再输出进度。样例存进了 `tests/unit/download.spec.ts` |
| 8. Node 权限模型是否限制网络 | 未单独验证 |
| 9. Windows 子进程不闪窗口、`taskkill /T` | 没有 Windows 机器，未验证 |
| 10. 从管理页后退时的往返缓存 | 不走往返缓存：后退时 YouTube 页面重新加载（导航类型 `back_forward`，页面里设置的全局变量没有保留），首页滚动位置会丢失。下载管理改成主页面上的 modal 后（第 2 节第 2 条）不再导航，这个问题不存在了 |
| 11. 视图里 `<video>` 的全屏按钮 | 未用真实点击验证；F 键走 `requestFullscreen()`，和 YouTube 播放页同一条路径 |

另外两条实测：

- **机器人验证很频繁**：从数据中心代理出口请求时，约一半的探测和下载被要求验证（第 2 节第 4 条）。网页播放同一视频不受影响。
- **断点续传可用**：暂停（结束进程）后 `.f298.mp4.part` 保留，继续后从断点接着下载。

## 4. 验证结果

### 4.1 静态检查

- `pnpm typecheck`：通过（tsc + vue-tsc）。
- `pnpm test`：196 个用例全部通过（新增 `download.spec.ts` 61 个、`components.spec.ts` 10 个、`archive.spec.ts` 12 个，`settings.spec.ts` 新增 6 个）。

### 4.2 真实应用

`pnpm build:vite` 后用 `verify-download` skill（组件按真实上游安装；代理出口，未登录，视频 `aqz-KE-bpKQ`）：

| 场景 | 配置 | 结果 |
| --- | --- | --- |
| `scenario-download.mjs` | 单窗口、多窗口各一次，新数据目录 | 23 项全部通过。改成下载管理 modal 后重跑：主界面下载按钮在还没有下载时就显示、点击打开 modal 且不离开 YouTube 页面、Esc 关闭、主进程推送 `download:open` 能打开，都通过。改为直接从上游下载后单窗口重跑一次：从 GitHub 和 ffmpeg.martin-riedl.de 安装 yt-dlp 2026.12.12、FFmpeg 9.1，约 113 MB，经代理约 20s；启动 30s 后的检查更新确认 yt-dlp 已是最新 |
| `scenario-control.mjs` | 单窗口 | 17 项全部通过；第一次跑时 720p 三次都遇到机器人验证，整轮失败，隔几分钟重跑通过。新增"下载中删除"（记录移除、没有残留中间文件），通过 |
| `scenario-local.mjs` | 单窗口（中途切到多窗口再切回） | 9 项全部通过 |
| `drive-player-page` 的 `scenario-theater.mjs` | 单窗口、多窗口 | 全部通过（`player/index.ts` 拆成 shell 之后的回归） |
| `drive-player-page` 的 `scenario-maximize.mjs`、`scenario-boss-key.mjs` | 单窗口 | 全部通过 |

截图看过：组件未安装 / 安装中 / 画质列表 / 下载中（封面、进度条、删除 / 暂停）几种弹层、主界面的描边下载按钮、下载管理 modal、本地播放页（视频和音频）、本地播放的小窗和悬浮窗。

没有自动化覆盖、只按代码检查的：退出时有下载进行中的确认框（会弹原生对话框）、系统通知、yt-dlp 自动更新到新版本、上游校验文件对不上、磁盘满、保存目录被删除、登录信息、下载管理里的删除确认和"更多"菜单的点击、画质弹层里暂停 / 继续 / 删除按钮的点击（都在 closed Shadow DOM 里，只看了截图；对应的 `download:control` 由场景从主进程调用验证过）。

## 5. 后续

| 项 | 说明 |
| --- | --- |
| Windows / Linux | 2026-12-17 已从真实 zip 的中央目录核对 yt-dlp 的可执行文件名（`yt-dlp.exe`、`yt-dlp_arm64.exe`、`yt-dlp_linux`、`yt-dlp_linux_aarch64`），Windows 的 FFmpeg 整包（206 MB）在 macOS 上用 `extractEntries` 解压过；martin-riedl 的 Linux 构建动态链接 glibc，太旧的发行版可能运行不了。仍然没有在真机上跑过：安装、子进程窗口、`taskkill`、回收站、AppImage 路径 |
| macOS 打包版 | Helper 不出 Dock 图标、Gatekeeper 是否拦截下载的二进制 |
| 精简版 FFmpeg | 首次安装约 99~230 MB（视平台），见方案 6.2 |

## 6. 2026-12-18：组件下载续传、失败原因和手动下载

**起因**：Windows 的 FFmpeg 整包约 206 MB，下载到 99% 后失败，重试又从 0 开始。原来的 `downloadFile` 是一次 fetch + 30 分钟总超时，失败就丢临时文件；连接正常结束但字节数不够（例如被代理截断）时只会报 SHA-256 对不上，没有失败原因；设置里只有可以复制的下载地址，没有说明怎么手动装。

**改动清单**

| 文件 | 改动 |
| --- | --- |
| `src/main/download/transfer.ts`（新增） | 组件文件传输层（不依赖 Electron）：`.part` 按期望 SHA-256 命名、HTTP Range 续传（200 从头写、206 检查 `Content-Range`、416 本地校验）、60s 空闲超时（不是总时长）、每文件最多 4 次自动重试（408 / 425 / 429 / 5xx、连接中断、半截结束）、完整下载后 SHA-256 不对时删掉重下一次、失败保留 `.part` 并带上已保留字节数 |
| `src/main/download/components.ts` | `installComponent` 改用 `downloadResumable`；`.tmp/<sha256>.part` 失败 / 退出保留，启动时只清 7 天前的和其它残留，装好后删除；`ComponentsState.failure` 记录失败类别、组件、文件、具体原因、已保留字节、尝试次数；元数据请求自动重试 2 次；**Windows 上版本目录的 rename / rm 遇到 EPERM / EACCES / EBUSY 自动重试（`retryWindowsFs`，50ms 起，约 11s）**；新增 `importLocal()`（原生文件框多选 zip，按 SHA-256 匹配计划里的文件后解压、自检、切换版本）和 `openManualPage()`（系统浏览器打开发布页）；`installResolved()` 统一自动安装和本地安装的提交逻辑；失败后保留计划，设置里仍能看到下载地址 |
| `src/shared/components.ts` | 新增 `ComponentsFailure`、`ComponentDownloadHint`、`componentDownloadHints()`（各平台手动下载的上游发布页和文件名）；`ComponentsState` 增加 `failure`、`manual` |
| `src/shared/ipc.ts`、`src/main/download/index.ts` | 新增 `download:import-component`、`download:open-component-page`（只允许 `main`） |
| `src/render/settings/App.vue`、`settings.css` | 组件失败原因块（类别 + 组件 / 文件 + 详情 + 已保留进度 + 自动尝试次数）；"手动下载"区（帮助、文件名、打开发布页、从本地文件安装） |
| `src/render/download/PlayerPopover.vue`、`popover.css` | 画质弹层里也显示失败类别、具体原因、保留进度和手动下载提示 |
| `src/shared/i18n/*.json` | 三份词表新增失败原因类别、续传说明、手动下载和文件选择框的文案 |
| `tests/unit/transfer.spec.ts`（新增） | 本地 HTTP 服务器测试：chunked 提前正常结束后续传、服务器忽略 Range 时从头写、空闲超时后重试、5xx 重试 / 404 不重试、完整下载后 SHA-256 不对时从头再试一次、416 复用已下完的 `.part`、多次失败后保留的字节数 |
| `tests/unit/components.spec.ts` | 覆盖 `componentDownloadHints()` 在 Windows / macOS / Linux / 不支持平台的结果 |
| `docs/components.md`、`docs/architecture.md`、三份 README、CHANGELOG | 同步续传 / 失败原因 / 手动下载的说明 |

**行为细节**

- 续传按期望的 SHA-256 定位 `.part`，上游换了文件（FFmpeg-Builds 每天重建）时哈希不同，自然用新的 `.part`；同一次下载里两次响应总长不一致也会丢掉旧的部分重来。服务器不支持 Range 返回 200 时清空重写，不会把两段拼在一起。下载完成后 SHA-256 不变才算成功，成功安装到版本目录后才删 `.part`。
- 进度按 HEAD 拿到（或响应头补上）的总体积汇总；重试开始时先报告已有字节，进度不会从 0 跳回。失败信息 `failure.detail` 里只有主机名、文件名、状态码和字节数，不记录 Cookie、请求头和完整地址。
- 手动下载的入口在"设置 → 下载 → 组件"里，一直显示（不受下载计划解析是否成功影响）。"从本地文件安装…"的校验仍需要上游的 SHA-256：先解析下载计划（10 分钟内的缓存可用），再弹文件框；完全断网时解析会按 `network` 失败并显示原因。选中的文件按哈希匹配，不要求文件名或顺序一致（macOS / Linux 的 FFmpeg 同时选 `ffmpeg.zip` 和 `ffprobe.zip`）。
- **Windows 改名 EPERM（真实复现）**：在 Windows x64 开发版上按真实上游装 FFmpeg 时，下载、解压、自检都成功，`rename(.stage-* → <版本>)` 却稳定报 `EPERM: operation not permitted`（紧接着 `rm` 临时目录能成功，隔了 20 多秒重试仍复现；临时目录是空的，文件没有被长期占用）。这很可能就是用户看到的"99% 后失败、又要重新下载"：旧代码这时会删掉下载好的 zip，下次从头下 206 MB。现在对 Windows 的目录 `rename` / `rm` 遇到 `EPERM` / `EACCES` / `EBUSY` 自动重试；实测失败 6 次后（约 3 秒）第 7 次成功，安装完成。

**验证**

- `pnpm typecheck`：通过（tsc + vue-tsc）。
- `pnpm test`：204 个通过、1 个跳过（新增 `transfer.spec.ts` 8 个、`components.spec.ts` 1 个）。
- `pnpm build:vite`：通过。
- 2026-12-18 在 Windows x64 开发版（Electron 45.6.1，独立 `YTDC_USER_DATA`，经代理）用真实上游跑首次安装：yt-dlp 2026.12.12（约 24 MB）和 FFmpeg `N-130113-g19ca7cf527-20261217`（整包约 206 MB）都安装成功，`current.json` 写入、版本目录和 `.entry` 生成、自检通过，`.tmp` 在成功后清空。第一次跑复现了上面的改名 EPERM，加重试后同一个下载好的 `.part` 被复用（未重新下载 FFmpeg）并装好。同一真实应用里确认 `session.fetch` 带 `Range: bytes=1000000-1000099` 返回 206、`Content-Range` 和 100 字节响应体，续传请求在 Electron 网络栈上可用；用真实 `yt-dlp_win.zip` 验证了按 SHA-256 匹配本地文件（正确文件通过，错文件和空选择按 verify 失败并说明文件名）以及用本地文件解压、自检、装好 yt-dlp。设置 → 下载 → 组件的"手动下载"区和失败原因块（模拟 `failure` 状态）截图确认显示正常。原生文件选择框和播放页画质弹层没有用真实点击验证；续传 / 截断 / 空闲超时 / 校验由 `tests/unit/transfer.spec.ts` 的本地 HTTP 服务器用例覆盖。
