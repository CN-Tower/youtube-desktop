---
name: verify-download
description: 后台启动 YouTube Desktop，驱动视频下载功能的完整流程：首次从上游（GitHub、ffmpeg.martin-riedl.de）安装 yt-dlp 和 FFmpeg 组件、播放页画质弹层、下载进度和 header 进度环、主界面一直显示的下载按钮和下载管理 modal、暂停 / 继续 / 取消 / 下载中删除（续传、中间文件清理）、去重和同一视频再次下载的文件名、仅音频 M4A、本地播放页（ytdc-media 协议的 Range 拖动、伪造令牌和主分区访问被拒绝、小窗、悬浮窗、主题切换和窗口模式切换后的续播、保存播放进度）、播放中删除文件。用于修改 src/main/download、src/render/download、src/render/downloads、player/shell.ts / local.ts、组件来源表（src/shared/components.ts）之后回归，以及 yt-dlp 发新版本后的冒烟。
---

# 验证视频下载

对应 [specs/2026-12-17-download-videos.md](../../../specs/2026-12-17-download-videos.md) 第 17 节的手工与自动化用例。场景复用 `drive-player-page` 的启动脚本（`../drive-player-page/run.mjs`）：它后台启动应用、从主界面打开一个视频到播放页，再把 Playwright 的页面交给场景模块。

## 前提

- 先 `pnpm build:vite`，脚本启动的是 `app/` 下的构建产物。
- 国内网络设 `YTDC_PROXY=<代理地址>`。组件从上游下载、yt-dlp 的 `--proxy`（应用按 `resolveProxy` 换算）都走这个代理。
- 组件按真实上游安装，没有本地替身：yt-dlp 来自 GitHub 的最新正式版，FFmpeg 在 macOS、Linux 来自 ffmpeg.martin-riedl.de、在 Windows 来自 GitHub 的 yt-dlp/FFmpeg-Builds（[docs/components.md](../../../docs/components.md)）。macOS arm64 首次安装下载约 113 MB，经代理约 20s。
- 某些 Agent / CI 环境设置了 `ELECTRON_RUN_AS_NODE=1`，先 `unset ELECTRON_RUN_AS_NODE`。
- 一定要用 `--settings` 把保存目录指到临时目录，否则会下载到用户自己的"下载"文件夹。

## 跑场景

```bash
export YTDC_PROXY=<代理地址>
VIDEO='https://www.youtube.com/watch?v=aqz-KE-bpKQ'   # 方案 17.2 的测试视频，10 分钟，360p 约 30 MB
RUN=.claude/skills/drive-player-page/run.mjs
SK=.claude/skills/verify-download

# 首次安装组件、下载 360p、主界面下载按钮和下载管理 modal、本地播放、访问控制
node $RUN --mode single --url "$VIDEO" --scenario $SK/scenario-download.mjs --data <数据目录> \
  --settings '{"download":{"dir":"<保存目录>"}}' --shots <截图目录>
# 暂停 / 继续 / 取消、下载中删除、去重、仅音频 M4A、播放中删除（要用上一步保留的数据目录：组件已装好、有保存目录设置）
node $RUN --mode single --url "$VIDEO" --scenario $SK/scenario-control.mjs --data <数据目录> --shots <截图目录>
# 本地播放的状态：主题切换、悬浮窗、窗口模式切换后续播并保持暂停、再次打开续播（要有已完成的记录）
node $RUN --mode single --url "$VIDEO" --scenario $SK/scenario-local.mjs --data <数据目录> --shots <截图目录>
```

`--mode multi` 也要各跑一次。输出每项一行 `PASS` / `FAIL`，最后列出 `main.log` 的告警；只看问题时 `| grep -v '^PASS'`。

| 场景 | 主要检查点 |
| --- | --- |
| `scenario-download.mjs` | 主界面下载按钮在还没有下载时就显示；播放页 header 下载按钮、点击打开弹层；组件 missing 时拿到体积，安装后 ready；`download:start` 接受带 `list`、`t` 的地址；完成后有标题、频道、宽高、缩略图；下载中按钮有进度环；点主界面下载按钮打开下载管理 modal（不离开 YouTube 页面、页面锁定滚动、按钮按下态），Esc 关闭；主进程推送 `download:open` 能打开 modal；本地播放页 `ytdc-media://play/<令牌>`、`seekable` 覆盖整段、拖到 300s；伪造令牌和主分区请求失败；S 进入小窗；暂停后保存进度 |
| `scenario-control.mjs` | 同一视频同一画质不重复建任务；720p 暂停后 `.part` 还在、继续后 `.part` 变大（续传）；取消后没有中间文件；下载中删除（`download:control` 的 `delete`）后记录移除、没有中间文件；再次下载同一视频时文件名带" (2)"；M4A 扩展名和 `kind`；M4A 在本地播放页播放（`videoWidth` 为 0，封面作为 poster）；播放中删除：先关闭播放页，文件进废纸篓，记录移除 |
| `scenario-local.mjs` | `reloadForTheme()` 后地址带 `t=…s`、从原进度继续、保持暂停；单窗口回到主界面后是悬浮窗、能恢复铺满；切换窗口模式后续播并保持暂停；关闭后再次打开从保存的进度续播 |

截图里可以看画质弹层（组件未安装、安装中、画质列表、下载中的封面和进度条）、下载管理 modal、本地播放页和小窗。

## 已知的坑

- **机器人验证**：从数据中心代理出口请求时，YouTube 大约一半的请求要求"Sign in to confirm you're not a bot"（2026-12-17 实测）。应用对探测重试 1 次、对下载自动重试 2 次（5s、15s），仍然可能失败；`scenario-control.mjs` 的 720p 偶尔整轮失败，隔一会儿重跑即可。`main.log` 里的 `[download] … failed (bot-check …)` 告警是这个原因，不是代码问题。
- **组件传输层不要靠真实 206 MB 断网验证**：续传、截断、空闲超时、自动重试和校验都在 `tests/unit/transfer.spec.ts` 里用本地 HTTP 服务器模拟（chunked 提前正常结束、服务器忽略 Range 返回 200、发一半不断开触发空闲超时、5xx / 404、完整下载后 SHA-256 不对、416 复用完整 `.part`、全部失败后保留的字节数）。改了 `src/main/download/transfer.ts` 先跑 `pnpm test tests/unit/transfer.spec.ts`，不要等真实上游。真实应用里看 `components/.tmp/<sha256>.part` 是否保留、`main.log` 的 `[component] download … failed (...); retry in …` 和 `failed (kind): …`，以及状态 `failure.detail / downloaded / attempts`。
- **Windows 上 FFmpeg 装好后 rename 会 EPERM**：解压、自检都通过后，把 `.stage-*` 改名为 `<版本>` 会连续报 `EPERM: operation not permitted`（刚运行过的 `ffmpeg.exe` / `ffprobe.exe` 被系统短暂占用；紧接着 `rm` 临时目录能成功）。`retryWindowsFs` 对 Windows 的 rename / rm 自动重试（约 11s），`main.log` 里会看到 `rename ffmpeg <版本> failed (EPERM), retry in …ms`，成功时不需要重新下载（`.part` 还在 / 已复用）。别把它当成下载失败或校验失败；在 Windows 上真实验证会碰到，Linux / macOS 不会。实测删除临时目录有时能成功，不代表 rename 能成功。
- **手动下载**：设置 → 下载 → 组件里"打开发布页"走系统浏览器（`download:open-component-page`），"从本地文件安装…"弹原生文件框（`download:import-component`，可多选 zip），按计划里的上游 SHA-256 匹配文件，不依赖文件名和顺序。验证时可以先用 `download:components` 的 `details[].urls` 下载真实 zip 再选它；故意选错文件应显示 verify 失败原因。文案和失败原因块在 closed Shadow DOM 里，界面效果看截图。
- **弹层和下载管理 modal 在 closed Shadow DOM 里**：Playwright 的 locator 和 `page.evaluate` 都进不去，只能看到宿主 `#ytdc-download-popover`、`#ytdc-downloads-host` 的显示状态。场景只点 light DOM 里的按钮（header 下载按钮、masthead 下载按钮），弹层和 modal 里的操作改从主进程调用：未打包时 `globalThis.__ytdcDownloads`（DownloadService）、`__ytdcOpenDownloads(focus, entry)`、`__ytdcPlayers()`（当前 PlayerHost）、`__ytdcSwitchMode(mode)` 指向和 IPC 相同的入口。弹层和 modal 的样子看截图。
- **`app.evaluate` 的第一个参数是 electron 模块**：传参要写成 `app.evaluate((_electron, arg) => …, arg)`，写成 `(arg) => …` 拿到的是模块对象（`download:start` 会返回 `invalid`）。
- `main.log` 里的 `[nav] fallback will-navigate hit (main → video)` 是 `run.mjs` 用 `location.href` 打开视频造成的；`[media] unknown token → 404` 是场景故意请求伪造令牌；`youtube player error … 出了点问题` 是播放页的 YouTube 播放器偶发报错，和下载无关。
- 同一个数据目录里组件只装一次。要重新验证首次安装，换一个新的 `--data`。
- 组件安装依赖上游可用：GitHub 或 ffmpeg.martin-riedl.de 访问不了、代理断了时，"组件安装成功"一项失败，`main.log` 里是 `[component] failed (network)`。上游正好发布新版本时，下载到的 yt-dlp / FFmpeg 版本会和上次不同，这是正常的。
- Windows、Linux 没有跑过这些场景。Windows 首次安装要下载约 230 MB（FFmpeg 整包），时间相应变长。
