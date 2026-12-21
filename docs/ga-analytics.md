# 使用统计（Google Analytics）

客户端通过 Google Tag Manager 容器 `GTM-N7GTFXFJ` 上报匿名的使用统计，容器里配置的 GA4 衡量 ID 是 `G-2XJ8Y0HSFW`。实现在 `src/main/analytics.ts`，主进程调用 `track(name, params)` 上报事件。客户端不提供关闭统计的开关。

## 上报的事件

| 事件 | 时机 | 参数 |
| --- | --- | --- |
| `page_view` | 统计页面加载时由容器里的 GA4 配置自动上报，每次启动一次 | - |
| `app_start` | 每次启动 | `app_version`、`platform`、`os_version`、`arch`、`language`、`window_mode`、`main_theme`、`zoom` |
| `open_player` | 播放页打开新视频（同一视频重复打开不算） | `reason`（入口，如 `intercept`、`argv`、`player-link`、`mode-switch`；播放已下载的视频为 `local`，本地播放页点"在线观看"为 `local-online`）、`window_mode` |
| `open_browser` | 内置浏览器打开页面 | `reason`（入口，如 `main-link`、`player-link`、`settings-link`、`non-app-page`）、`window_mode` |
| `switch_window_mode` | 切换窗口模式成功 | `window_mode`（切换后的模式） |
| `sign_in_start` | 开始登录 | `method`：`window`（登录窗口）/ `browser`（浏览器登录） |
| `sign_in_rejected` | 登录窗口被 Google 拒绝 | - |
| `sign_in` | 浏览器登录或导入 Cookie 成功 | `method`：`browser` / `cookie` |
| `sign_in_failed` | 浏览器登录或导入 Cookie 时验证或写入失败 | `method`、`reason`：`verify` / `write` |
| `sign_out` | 在设置里退出登录 | - |
| `download_start` | 新建下载任务（同一视频同一画质已在排队或进行中时不算） | `quality`：`best` / `2160` / `1440` / `1080` / `720` / `480` / `360` / `audio-m4a` / `audio-mp3` |
| `download_done` | 下载完成 | `quality` |
| `download_failed` | 下载失败（机器人验证自动重试后仍失败才算一次） | `quality`、`code`（错误码，见 [specs/2026-12-17-download-videos.md](../specs/2026-12-17-download-videos.md) 7.7，如 `bot-check`、`network`、`extractor`） |
| `component_install` | 安装或更新下载组件（yt-dlp、FFmpeg）的结果 | `result`：`ok` / `verify`（下载的文件和上游校验文件的 SHA-256 对不上）/ `download`（下载、解压失败，或首次安装时上游访问不了）/ `selftest`（自检失败） |
| `open_downloads_page` | 打开下载管理（主页面上的 modal） | `entry`：`bubble`（主界面 header 的下载按钮）/ `player`（播放页画质弹层）/ `offline`（网络错误页）/ `settings`（设置"下载"分组）/ `shortcut`（⌘⇧J、Ctrl+Shift+J）/ `notification`（系统通知） |

参数只放客户端自己的取值。不上报视频 ID、网址、页面标题、搜索词、文件路径、Cookie 和账号信息。

登录窗口里登录成功没有单独的事件：登录窗口只知道页面回到了 youtube.com，判断不了是否真的登录成功。

## 实现

### 统计代码运行在隐藏页面里

统计代码不注入 YouTube 页面，原因有两个：

- GTM 容器的内容可以在后台随时修改。放进已登录的 youtube.com 主世界，就能读到页面里的 `SAPISID` 等 Cookie，以用户身份发请求。
- YouTube 的 CSP（`strict-dynamic` + nonce、Trusted Types）会拦截注入的外部脚本。

统计代码运行在一个隐藏的 `WebContentsView` 里：

- 不挂到任何窗口上，用户看不到；
- 使用独立分区 `persist:analytics`，拿不到 YouTube 分区的 Cookie；
- 不加载 preload、不登记 IPC 角色，不能调用客户端接口；
- 禁止导航、弹窗、下载和全部网页权限，并且静音。

### 页面地址

页面地址是虚构的 `https://app.youtube-desktop.invalid/`，`.invalid` 是保留域名，不会被解析。统计分区用 `protocol.handle('https')` 拦截请求：这个域名直接返回页面 HTML，内容就是 GTM 的接入代码；其它请求用 `ses.fetch(req, { bypassCustomProtocolHandlers: true })` 原样转发。

用真实的 https 来源，是为了让 GA 的 `_ga` Cookie 能写入并保存在分区里，这样同一台机器每次启动都是同一个 GA 用户。`file://` 和自定义协议的页面写不了 Cookie。

### 视图大小

视图设成 1280×800，页面 `body` 撑高到 100000px。没有挂到窗口上的视图，视口是 0×0。GA 的"滚动"自动事件在页面滚到 90% 时上报，0×0 的空页面一加载就算滚到底，每次启动会多报一个 `scroll`。

### 代理与重试

统计分区和 YouTube 分区一起由 `applyProxy`（`src/main/session.ts`）设置代理，所以在不能直连 Google 的网络里也能发出去。

页面 `did-finish-load` 时检查 `window.google_tag_manager`。没有说明 GTM 没加载成功，多半是网络不通。这时 `track` 的事件先缓存，最多 50 个，超出时丢掉最早的。代理设置变化后 `retryAnalytics()` 重新加载页面，加载成功后补发缓存的事件。

统计页面的渲染进程崩溃时，5s 后重建，最多重建 3 次。

## 新增事件

1. 在 `src/main/analytics.ts` 的 `AnalyticsEvent` 里加事件名。
2. 在主进程里调用 `track(name, params)`。页面里的操作先通过已有的 IPC 到主进程再上报，不要在页面里上报。
3. 参数只放客户端自己的取值，例如入口、窗口模式、登录方式这类枚举值。不要放网址、标题、Cookie 和账号信息。
4. 在上面的事件表里补一行。新的参数要在 GA4 后台注册，见下一节。

## GA4 后台配置

自定义参数（`app_version`、`window_mode`、`reason`、`method` 等）要在 GA4 后台的"自定义定义"里注册为事件范围的自定义维度，才能在报表里按参数筛选和查看。没有注册的参数在标准报表里看不到。

## 开发与调试

- 开发环境（未打包）默认不上报，避免开发时的数据混进正式统计。
- 用 `YTDC_ANALYTICS=1 pnpm dev` 启动时会上报。事件带 `debug_mode: true`，会出现在 GA4 的 DebugView 里。
- 开发环境上报时，日志（`userData/logs/main.log`）里记录每次请求带的事件名，例如 `[analytics] hit open_player, open_browser`。GA 会把多个事件合并成一次请求。
