# YouTube Desktop 屏蔽广告技术方案

| 项目 | 内容 |
| --- | --- |
| 状态 | P1 已实现，2026-12-15。第 0 节的决定已定；实现与本文的出入、实测结果见 [ad-block_changes.md](ad-block_changes.md)，P0 问题的结论见附录 D |
| 读者 | YouTube Desktop 的开发和评审者。默认已读过 [docs/architecture.md](../docs/architecture.md) |
| 关联文档 | [docs/youtube-desktop.md](../docs/youtube-desktop.md)（文中"方案 x.y"）、[docs/architecture.md](../docs/architecture.md)、[docs/updater-patch.md](../docs/updater-patch.md) |
| 本文编号 | 代码注释引用本文时写"ad-block x.y" |

**结论**：视频广告在页面层拦，做法和 uBlock Origin、AdGuard 一样：在 YouTube 脚本运行之前 hook 主世界的 `JSON.parse`、`Response.prototype.json`、XHR 和 `ytInitialPlayerResponse`，删掉 player 响应里的 `adPlacements`、`adSlots`、`playerAds`、`adBreakHeartbeatParams`。在这之外再加三层：CSS 隐藏信息流广告；`.ad-showing` 兜底（静音加 seek，并记日志）；主进程按 uBO 默认列表拦掉少量广告上报请求。不引入 `@ghostery/adblocker-electron`，它注入 scriptlet 太晚，拦不住视频广告（2.3）。功能做成设置项，放在"通用"分组，**默认打开**（第 0 节第 2 项）。

---

## 0. 需要先拍板的事

下面几项不是技术问题。2026-12-15 负责人决定：放弃"不去广告"，设置放在"通用"下，**默认打开**；R1 和独立规则文件按建议暂不做。

| # | 决定 | 建议 | 结果 | 说明 |
| --- | --- | --- | --- | --- |
| 1 | 是否放弃"不去广告"这条红线 | 由负责人决定 | 放弃 | 项目多处公开承诺不去广告：方案 2.4 非目标、方案 16.1 风险表、[docs/release-notes.md](../docs/release-notes.md)、三份 README 的简介和 FAQ、[app/README.md](../app/README.md)、[docs/starts-width-ai.md](../docs/starts-width-ai.md)。当初的理由是服务条款（11.1）。做这个功能意味着改变产品定位，需要同步改这些地方（第 13 节） |
| 2 | 默认开还是关 | 默认关闭，用户在设置里手动开启 | **默认打开**。设置说明写明后果，遇到无法播放时可以关闭 | YouTube 的惩罚落在用户账号上：播放前假缓冲、无法播放、弹窗警告（2.2）。让用户自己选择是否承担 |
| 3 | 是否做请求侧改写（5.6 的 R1） | P1 不做，P0 测出假缓冲严重再议 | 不做 | 这是 2025 年以后 uBO、AdGuard 的主力手段，效果最好，但它要伪造 InnerTube 请求里的客户端上下文，参数每周都在变。方案 16.1 写过"不伪造 PoToken、不伪装浏览器指纹"，R1 离这条线很近 |
| 4 | 规则怎么更新 | P1 只走现有增量更新；P2 再考虑独立的规则文件 | 走增量更新 | 第 7 节 |

---

## 1. 背景与目标

### 1.1 YouTube 的广告从哪里来

| 类型 | 出现位置 | 数据来源 | 本方案的处理层 |
| --- | --- | --- | --- |
| 视频前贴片、中插、后贴片 | 播放页 | player 响应的 `adPlacements` / `adSlots` / `playerAds`。冷启动时是内联脚本里的 `ytInitialPlayerResponse`，站内跳转时是 `/youtubei/v1/player` 的响应 | L1 裁剪，L3 兜底 |
| 服务端拼接广告（SSAP） | 播放页 | 广告直接拼进视频流（googlevideo），player 响应里没有广告字段 | P1 不处理（11.2） |
| 播放前假缓冲（SABR backoff） | 播放页 | 服务端在媒体流里下发 backoff，时长约为广告时长的 80% | P1 不处理（11.2） |
| 首页信息流广告、首页顶部大横幅 | 主窗口 | `ytInitialData`、`/youtubei/v1/browse` 里的 `adSlotRenderer` | L1 裁剪，L2 隐藏 |
| Shorts 信息流广告 | 主窗口（Shorts 在主窗口播放，方案 7.14） | `/youtubei/v1/reel/reel_watch_sequence` 里带 `adClientParams.isAd` 的条目 | L1 裁剪，L2 隐藏 |
| 搜索结果广告、推荐栏广告、商品栏、商品贴纸 | 主窗口、播放页 | `/youtubei/v1/search`、`/youtubei/v1/next` | L2 隐藏 |
| 广告展示和点击上报 | 两者 | `/pagead/`、`/api/stats/ads`、doubleclick 等请求 | L4 拦截 |

### 1.2 目标

- 主窗口、播放页的视频广告不播放，信息流广告不显示。
- 不降低现有的安全约束：`contextIsolation`、`sandbox`、Trusted Types、CSP、IPC 校验都保持不变。
- 规则失效时能从日志里看出来，规则可以通过增量更新快速修复。
- 功能关闭时，代码完全不进入页面，行为和现在一致。

### 1.3 非目标

- 内置浏览器打开的站外网页不屏蔽广告。内容视图不登记角色，L4 按角色过滤，自然不生效。
- 不做通用的广告过滤器，不订阅 EasyList 全量列表（3.2）。
- 不伪造 PoToken、BotGuard 结果、UA 和浏览器指纹（方案 16.1、17.2）。
- 不删除或改写 CSP 响应头，不关闭 `sandbox` / `contextIsolation`。pear-desktop、VacuumTube 都这么做了（2.3），本项目不做。
- P1 不做 SponsorBlock（跳过视频里的赞助片段），它和广告屏蔽是两回事，接入方式见附录 C。

---

## 2. 现有实现调研

### 2.1 浏览器扩展怎么拦 YouTube 广告

调研以 uBlock Origin（uAssets 规则仓库 `96752cce40`，2026-12-10）和 AdGuard（AdguardFilters `a90f1a89e7`，2026-12-09）为准。AdBlock / Adblock Plus 也用 EasyList 加 snippet，没有单独调研。

两家的做法分四层：

| 层 | 做法 | 代表规则（uBO，原文） | 作用 |
| --- | --- | --- | --- |
| 响应裁剪 | 在主世界包装 `JSON.parse`、`fetch`、`XMLHttpRequest`，删掉 player 响应里的广告字段 | `www.youtube.com##+js(json-prune-fetch-response, adPlacements adSlots playerResponse.adPlacements playerResponse.adSlots [].playerResponse.adPlacements [].playerResponse.adSlots, , propsToMatch, /\/player(\?\|$)/)`（quick-fixes L61）<br>`##+js(set, ytInitialPlayerResponse.adPlacements, undefined)`（filters.txt L35-38） | 去掉视频广告，这是主线 |
| 请求侧改写 | 包装 `JSON.stringify`，改写 `/youtubei/v1/player` 的请求体，让服务端认为当前是"频道页"等不投广告的上下文；被识别后换下一套参数，再调用 `loadVideoById` 重载 | `www.youtube.com##+js(trusted-edit-inbound-object, JSON.stringify, 0, [?.attestationRequest][?.context.client.userAgent*="oaeb"]+={"params":"oAEBogYBLg"})`（quick-fixes L26-29） | 服务端不分配广告，也就不会下发假缓冲。2025-09 起是主力 |
| 样式隐藏 | CSS 隐藏信息流、搜索、推荐栏里的广告卡片 | `youtube.com##ytd-rich-item-renderer:has(> #content > ytd-ad-slot-renderer)`（EasyList） | 隐藏页面上的广告位 |
| 网络拦截 | 拦截广告上报请求 | `\|\|youtube.com/pagead/`、`\|\|youtube.com/api/stats/ads?` | 只能拦上报。广告视频和正片都从 googlevideo.com 下载，按域名拦不掉 |

两家都**刻意保留**一些东西，因为 YouTube 用它们做诱饵检测拦截器：

- `#player-ads` 元素不隐藏（uBO quick-fixes L96：`youtube.com#@##player-ads`）。
- `static.doubleclick.net/instream/ad_status.js` 不拦截（AdGuard antiadblock.txt L6471）。
- `/api/stats/atr` 不拦截（uBO quick-fixes L110 用 `badfilter` 撤销了这条屏蔽）。

AdGuard 和 uBO 的主要差异：

- AdGuard 只在带 `playerResponse.streamingData.serverAbrStreamingUrl`（SABR）的响应上删字段。
- AdGuard 的请求侧改写轮换 5 套参数，hook 点多了 `TextEncoder.prototype.encode` 和 `Request` 构造器。
- AdGuard 有处理冷启动假缓冲的规则：发现 `backoffTimeMs` 后调用 `loadVideoById` 重载。
- AdGuard 有一条改写 player 脚本 `base.js` 的规则：`if(!U||!U.adPlacements&&!U.adSlots)` 改为 `if(!U||0)`。说明播放器对"响应里没有广告字段"有专门的分支，作用未核实，P0 要观察（12 节 P0-6）。

### 2.2 YouTube 的反制

| 时间 | 手段 | 来源 |
| --- | --- | --- |
| 2023 | 弹窗警告，三次警告后倒计时。帮助页原文："If you continue to use ad blockers, we may block your video playback." | [YouTube 帮助 14129599](https://support.google.com/youtube/answer/14129599) |
| 2024-06 | 测试服务端拼接广告（SSAI / SSAP） | [AdGuard 博客](https://adguard.com/en/blog/youtube-server-side-ad-insertion.html) |
| 2024-09 | player 检查"跳过"按钮 click 事件的 `isTrusted`，以及跳过按钮容器是否被隐藏 | yt-ad-autoskipper 2024-09-07 的提交 |
| 2025-06 | 假缓冲：SABR 媒体流里的 backoff，按 A/B 分组下发。页面最前面插入 `bc-def` 内联脚本，用 `Object.defineProperty` 冻结 `fetch`、`JSON.parse`、`JSON.stringify`、`Array.prototype.push` 等，让之后装的 hook 失效 | [iter.ca](https://iter.ca/post/yt-adblock/) |
| 2025-09 起 | uAssets 开 YouTube 总帖 #30157，至今 1784 条评论，规则几乎每周都在变 | [uAssets #30157](https://github.com/uBlockOrigin/uAssets/issues/30157) |
| 2026-11 | 约 5 秒的假缓冲按账号出现。维护者认为 Chromium 上必须另装 Violentmonkey 脚本，赶在 `bc-def` 之前执行（2026-12-08） | #30157 的评论 |

还有两种绕过方式：一是 YouTube 新建一个 about:blank iframe，从里面拿原生的 `fetch` 和 `Request`，以此避开 hook（uBO 用 `trusted-prevent-dom-bypass` 对付）；二是 `onAbnormalityDetected` 回调。

这些对本项目意味着两件事：

- **执行时机是优势**。扩展在 Chromium 上抢不到 `bc-def` 前面，本项目可以：preload 顶层同步调用 `contextBridge.executeInMainWorld`，执行时页面任何脚本都还没跑（方案 3 第 7 条已验证 hook 能装在 YouTube 脚本之前）。`bc-def` 冻结的将是我们的包装函数。需要 P0 实测确认。
- **假缓冲和 SSAP 在媒体流里**，页面层的响应裁剪对它们无效。要么让服务端不分配广告（请求侧改写），要么播放时 seek 跳过。

### 2.3 Electron 里的现成实现

| 项目 | 做法 | 能否直接用 |
| --- | --- | --- |
| [`@ghostery/adblocker-electron`](https://github.com/ghostery/adblocker) 2.20.3 | `enableBlockingInSession(session)`：网络规则走 `onBeforeRequest`；注册 frame preload，DOMContentLoaded 后通过 IPC 取 CSS 和 scriptlet，再用 `webContents.executeJavaScript` 注入 | **不能**。①Electron 文档写明 `webContents.executeJavaScript` 要等页面加载完才执行，scriptlet 晚于页面脚本，issue [#5862](https://github.com/ghostery/adblocker/issues/5862)（2026-10，未关闭）在 Electron 44.7 上实测前贴片照常播放；②第二个 session 会抛错（[#5347](https://github.com/ghostery/adblocker/issues/5347)），本项目有两个分区；③在全局 `ipcMain` 注册 handler，不经过 `ipc-router` 的角色校验；④import 时设置 `process.env.ELECTRON_DISABLE_SECURITY_WARNINGS = 'true'`；⑤占用两个分区的 `onBeforeRequest` 和 `onHeadersReceived` 唯一监听；⑥默认列表镜像停在 2026-08-14，`trusted-*` scriptlet 不做信任校验 |
| [pear-desktop](https://github.com/pear-devs/pear-desktop)（原 th-ch/youtube-music）v3.11 | ghostery 引擎加 "InPlayer" 模式：用 `webFrame.executeJavaScript` 在主世界给 `JSON.parse` 和 `Response.prototype.json` 套 Proxy，删 `playerAds`、`adPlacements`、`adSlots` | 思路可借鉴。主窗口 `sandbox: false`，并删除所有 https 响应的 CSP 头。3.12（2026-06）把插件改名为 do-not-track 并默认关闭；#4696 反馈没删 `adBreakHeartbeatParams` 时仍有广告 |
| [VacuumTube](https://github.com/shy1132/VacuumTube)（electron ^45.3.2） | 覆盖 `JSON.parse` 清空 `adPlacements` / `adSlots`；包装 XHR 改写 browse 和 search 的响应 | 思路可借鉴。`contextIsolation: false`、`sandbox: false`，并从 CSP 里删掉 `require-trusted-types-for` |
| [NouTube](https://github.com/nonbili/NouTube)（electron 43） | 裁剪 `adBreakHeartbeatParams`、`adPlacements`、`adSlots`、`playerAds`；用 `defineProperty` 劫持 `ytInitialData` 和 `ytInitialPlayerResponse`；改写 `/player` 请求的 `params` | 字段清单和 `defineProperty` 写法可借鉴。用 `<webview>`，`sandbox: false` |
| [Vieb](https://github.com/Jelmerro/Vieb)（electron 45.5.0） | 不调用 `enableBlockingInSession`，每个分区自己注册 preload，在自己唯一的 `onBeforeRequest` 里调用引擎 | 将来需要通用列表时的参考写法（3.2 方案 B） |

成熟的开源实现里，真正拦住视频广告的都在主世界、在页面脚本之前做响应裁剪。它们为了拿到这个时机关掉了 `sandbox` 或 `contextIsolation`。本项目用 `executeInMainWorld` 在 sandbox 下也能拿到同样的时机。

### 2.4 相关的 Electron 45 能力

| 能力 | 结论 | 来源 |
| --- | --- | --- |
| `contextBridge.executeInMainWorld` | preload 顶层同步执行，先于页面脚本。标注为 Experimental，项目已在用（`main-world-hook.ts`） | Electron 35 引入；方案 3 第 7 条 |
| `session.webRequest` | 每个事件只保留最后注册的监听；filter 支持 `urls`、`excludeUrls`、`types`；**不能改响应体** | [web-request.md v45.6.1](https://github.com/electron/electron/blob/v45.6.1/docs/api/web-request.md) |
| `protocol.handle('https')` | 能改响应体，但会接管整个 scheme，视频分片也要经过主进程 JS；有 Cookie 丢失、视频无法 seek 的未关闭 issue（#39525、#38749） | 不用于 YouTube 分区 |
| `webContents.debugger` + CDP `Fetch` 域 | 能改请求和响应，页面 JS 看不到；代价是所有匹配请求都要往返主进程，并且和开发者工具抢同一个 debugger | P1 不用，作为 L1 被 YouTube 针对时的备选 |
| 子 frame 的 preload | `nodeIntegrationInSubFrames` 关闭时，iframe 不运行 preload | [web-preferences.md](https://github.com/electron/electron/blob/v45.6.1/docs/api/structures/web-preferences.md) |

---

## 3. 方案选型

### 3.1 候选方案

| 方案 | 做法 | 拦视频广告 | 安全约束 | 维护成本 | 结论 |
| --- | --- | --- | --- | --- | --- |
| A. `@ghostery/adblocker-electron` | `enableBlockingInSession` | 不行（scriptlet 太晚） | 绕开 IPC 校验，改环境变量 | 依赖第三方镜像 | 不采用 |
| B. `@ghostery/adblocker` 引擎 + 自己的注入 | 主进程算出 youtube.com 的 CSS 和 scriptlet，preload 用 `sendSync` 同步取回后在顶层执行 | 可以 | 需要执行引擎组装的 scriptlet 源码，属于"把远程列表变成代码"，且不校验 trusted | 跟随 uBO 列表，但多 6.6 MB 依赖，YouTube 规则仍要自己追 | 暂不采用；将来要给内置浏览器做通用屏蔽时再评估 |
| C. 自研最小实现 | 主世界响应裁剪 + 内置 CSS + 兜底 + 少量网络规则；规则写成数据 | 可以 | 不新增攻击面，只多一个自包含的主世界函数 | YouTube 相关规则只有十几条，自己维护 | **采用** |
| D. CDP `Fetch` 域 | 主进程改写 `/youtubei/v1/player` 的响应 | 可以，页面看不到 | 主进程持有 debugger | 性能、和开发者工具冲突 | 备选（11.1） |
| E. `protocol.handle('https')` | 主进程代理全部请求 | 可以 | — | 视频 seek、Cookie 有已知问题 | 不采用 |

### 3.2 为什么不接 EasyList 全量列表

- YouTube 上真正起作用的规则是 uBO、AdGuard 专门写的 scriptlet，通用列表里的上千条规则在 youtube.com 上用不上。
- 通用列表里的 scriptlet 需要执行列表提供的代码。规则是数据，scriptlet 是代码，后者不能交给远程列表决定。
- 引擎和列表加起来约 6.6 MB，还要定期下载列表。

---

## 4. 总体设计

### 4.1 分层

```mermaid
flowchart TB
    subgraph Page["YouTube 页面（main、player 角色）"]
        subgraph MW["主世界"]
            L1["L1 响应裁剪<br/>JSON.parse · Response.json · XHR.response<br/>ytInitialPlayerResponse / ytInitialData · 同源 iframe"]
        end
        subgraph IW["隔离世界（preload 打包的 src/render）"]
            L2["L2 样式隐藏<br/>adblock.css，顶层 insertCSS"]
            L3["L3 播放兜底（仅 player）<br/>.ad-showing → 静音 + seek，记日志"]
            DET["检测告警<br/>强制弹窗、播放器报错"]
        end
    end
    subgraph Main["主进程"]
        SET["设置 adBlock<br/>同步通道 app:adblock"]
        L4["L4 网络拦截<br/>两个分区的 onBeforeRequest，只对 main、player 角色生效"]
    end
    SET -->|"sendSync，每次页面加载时读取"| IW
    IW -->|"preload 顶层 executeInMainWorld"| MW
    L3 -->|"app:log"| Main
    DET -->|"app:log"| Main
    SET --> L4
```

| 层 | 位置 | 角色 | 失效时的表现 |
| --- | --- | --- | --- |
| L1 响应裁剪 | 主世界 | main、player | 视频广告照常播放，L3 日志出现命中 |
| L2 样式隐藏 | 隔离世界 CSS | main、player | 信息流里出现广告卡片 |
| L3 播放兜底 | 隔离世界 | player | 广告会闪一下再被跳过 |
| L4 网络拦截 | 主进程 | main、player 发出的请求 | 只影响上报，用户感知不到 |

这和项目"多层兜底，命中留痕"的原则一致（architecture 1.1）。L3 命中就说明 L1 漏了，相当于导航分流里的 `[nav] fallback … hit`。

### 4.2 模块与文件

| 文件 | 内容 | 新增 / 修改 |
| --- | --- | --- |
| `src/shared/adblock.ts` | 规则数据（`AD_PRUNE_PATHS`、`AD_INITIAL_VARS`、`AD_NETWORK_URL_PATTERNS`，永不拦截的诱饵地址）、`isBlockedAdRequest(url)`、`AdblockConfig` 类型 | 新增 |
| `src/shared/settings.ts` | `adBlock: boolean` | 修改 |
| `src/shared/ipc.ts` | 同步通道常量 `ADBLOCK_CHANNEL = 'app:adblock'`，返回类型 `AdblockConfig` | 修改 |
| `src/preload/jsb.ts` | `readPlatform()` 里多读一次 `app:adblock`，放进 `JsbPlatform.adBlock` | 修改（一行 `sendSync`，与 `app:language` 相同） |
| `src/render/shared/adblock-main-world.ts` | 自包含的主世界函数 `adblockMainWorld`：不 import、不写 DOM 类型名，单元测试在 `node:vm` 里执行它的源码 | 新增 |
| `src/render/shared/adblock.ts` | `installAdblock()`：开关打开时调用 `jsb.executeInMainWorld` 和 `insertCSS(adblockCss)` | 新增 |
| `src/render/shared/css/adblock.css` | L2 选择器 | 新增 |
| `src/render/shared/selectors.ts` | `playerAdShowing` | 修改 |
| `src/render/player/ad-fallback.ts` | L3 播放兜底 | 新增 |
| `src/render/main/index.ts`、`src/render/player/index.ts` | 在顶层调用 `installAdblock()`；播放页再调用 `initAdFallback()`，播放器报错日志带上开关状态 | 修改 |
| `src/main/adblock.ts` | `applyAdblockNetwork(enabled)`：两个分区的 `onBeforeRequest` | 新增 |
| `src/main/index.ts` | 注册同步通道；在 `settings().onChange` 里联动 | 修改 |
| `src/render/settings/App.vue`、三份词表 | "通用"分组加开关和说明 | 修改 |
| `tests/unit/adblock.spec.ts`、`tests/unit/adblock-main-world.spec.ts`、`tests/unit/settings.spec.ts` | 第 10 节 | 新增 / 修改 |
| `tsconfig.node.json` | `include` 加上 `src/render/shared/adblock-main-world.ts`：测试 import 它，composite 项目要求列出 | 修改 |

依赖方向不变：`render/shared/adblock.ts` 只 import `src/shared/adblock.ts` 的规则数据；主世界函数本身不 import 任何东西。

### 4.3 开关生效流程

```mermaid
sequenceDiagram
    autonumber
    participant S as 设置 modal
    participant M as 主进程
    participant P as 页面 preload（main / player）
    participant W as 主世界

    S->>M: invoke settings:set({ adBlock: true })
    M->>M: applySettingsPatch 校验并保存
    M->>M: applyAdblockNetwork(true)：两个分区挂 onBeforeRequest
    M->>P: reloadMain()；播放页 reloadForTheme()（按原进度重新加载）
    Note over P: 页面重新加载，preload 顶层执行
    P->>M: sendSync app:adblock
    M-->>P: { enabled: true, debug }
    P->>W: executeInMainWorld(adblockMainWorld, [paths, initialVars, debug])
    P->>P: insertCSS(adblock.css)
    Note over W: 之后才执行 YouTube 的 bc-def 和内联脚本
```

- 用同步通道，不用 `additionalArguments`：`additionalArguments` 在 webContents 创建时就固定了，而多窗口模式下播放窗口是复用的。同步通道每次加载都会读，和 `app:language` 一样。返回值只有两个布尔值，不敏感。
- 关闭时同样重新加载页面。重新加载后主世界里就没有 hook 了，不需要写卸载逻辑。
- `reloadForTheme()` 本身就是"同步分区后按原进度重新加载"，直接复用，不改名。

---

## 5. 各层设计

### 5.1 L1：主世界响应裁剪

#### 5.1.1 注入时机

在 `startMainPage()` / `startPlayerPage()` 里和 `installNavHook` 放在同一处，preload 顶层同步调用。SPA 内跳转不会重跑 preload，所以 hook 装上后一直有效，覆盖整个页面生命周期。

关闭开关、about:blank、本地页面（启动页、网络错误页）上都不安装。

#### 5.1.2 hook 点

| hook 点 | 覆盖的路径 | 说明 |
| --- | --- | --- |
| `JSON.parse` | `fetch(...).then(r => r.text())` 后再解析；XHR 的 `responseText` 后再解析 | 返回值原地裁剪，对象身份不变 |
| `Response.prototype.json` | `fetch(...).then(r => r.json())`。这条路径不经过 `JSON.parse` | 在返回的 Promise 上裁剪，不需要重建 `Response`，避开 uBO 补 `url`、`type` 等属性的麻烦 |
| `XMLHttpRequest.prototype.response` getter | `responseType = 'json'` 时浏览器直接给出对象，不经过 `JSON.parse` | 只在 `responseType === 'json'` 时裁剪 |
| `window.ytInitialPlayerResponse`、`window.ytInitialData` 的 setter | 冷启动时内联脚本 `var ytInitialPlayerResponse = {...}` 是对象字面量，不经过 `JSON.parse` | `defineProperty` 设成 accessor（`configurable: true`）。顶层 `var` 声明遇到已有属性时不重新定义，之后的赋值会走 setter。uBO 的 `set` scriptlet 也是这个原理 |
| 同源 iframe 的 `contentWindow` / `contentDocument` getter | YouTube 从新建的 about:blank iframe 里拿原生 `fetch`（2.2） | 第一次访问时在子窗口里装同一套 hook。跨源 iframe 访问会抛错，直接跳过 |

**不 hook `fetch` 本身，也不改 XHR 的 `responseText`**：上面几个点已经覆盖了"拿到 JSON 对象"的所有原生路径。uBO 对 XHR 文本做了正则替换（quick-fixes L72-73），说明 YouTube 可能有不经过 `JSON.parse` 的文本解析路径。P0-2 会统计每个 hook 点的命中次数；如果 `/player` 响应在这些点都没有命中，再补 XHR 文本改写。

#### 5.1.3 裁剪规则

路径语法沿用 uBO 的子集：

- `a.b.c`：逐级访问属性，删除最后一级。
- `[]`：遍历数组的每个元素。
- `[-]`：删除数组里"后续路径存在且值为真"的元素。`[-]` 后面只能跟属性名。只看路径是否存在会误删 `isAd: false` 的正常条目。
- 路径第一段在对象上不存在时立即返回。所以对所有 `JSON.parse` 结果执行裁剪，开销也只有几次 `in` 检查，不需要按 URL 过滤。
- `guard`（可选）：从"要删字段所在的对象"出发的路径，存在且值为真时才删。

P1 的规则（`src/shared/adblock.ts` 的 `AD_PRUNE_RULES`）：

| 用途 | 路径 | guard | 来源 |
| --- | --- | --- | --- |
| player 响应 | `adPlacements`、`adSlots`、`playerAds`、`adBreakHeartbeatParams` | `streamingData.serverAbrStreamingUrl` | uBO quick-fixes L61、L69；NouTube；pear-desktop #4696；guard 同 AdGuard |
| `/next` 等嵌套的 player 响应 | `playerResponse.` 加上面 4 个字段 | 同上 | 同上 |
| `/get_watch`（顶层是数组） | `[].playerResponse.` 加上面 4 个字段 | 同上 | uBO quick-fixes L61 |
| Shorts 信息流 | `entries.[-].command.reelWatchEndpoint.adClientParams.isAd`、`reelWatchSequenceResponse.entries.[-].command.reelWatchEndpoint.adClientParams.isAd` | 无 | uBO filters.txt L46-47 |
| 首页信息流 | `contents.twoColumnBrowseResultsRenderer.tabs.[].tabRenderer.content.richGridRenderer.contents.[-].richItemRenderer.content.adSlotRenderer` | 无 | uBO experimental.txt L23 |

`AD_INITIAL_VARS = ['ytInitialPlayerResponse', 'ytInitialData']`。

搜索结果、推荐栏、商品栏的广告 uBO 也只用 CSS 隐藏，这里不做数据裁剪。

**player 响应的规则必须带 guard**。草案按 uBO 的方式无条件裁剪，实测（附录 D）YouTube 每次跳转都会构造几个带广告字段的假 player 响应，送进 `JSON.parse` 和 `new Response(...).json()`，例如 `{"adPlacements":true,"playerAds":true,"playerResponse":{"adPlacements":true,...}}`，以及 `videoId` 为 `ux` 的完整假响应。字段被删就判定装了拦截器，正片一直停在缓冲状态不起播。真实 player 响应都带 `streamingData.serverAbrStreamingUrl`（SABR 视频流地址），假响应没有，所以改成 AdGuard 的条件：只在带这个地址的对象上删。YouTube 以后给假响应也加上这个地址时，这条 guard 要换（第 7 节）。

#### 5.1.4 实现

代码在 `src/render/shared/adblock-main-world.ts`。主世界函数会被序列化后在新的 JS 世界里执行，和 `installNavHook` 一样**不能引用任何外部变量**，规则通过 `args` 传入：

```ts
// src/render/shared/adblock.ts
export function installAdblock() {
  const config = jsb.platform.adBlock
  if (!config.enabled) return
  jsb.executeInMainWorld({ func: adblockMainWorld, args: [AD_PRUNE_PATHS, AD_INITIAL_VARS, config.debug] })
  jsb.insertCSS(adblockCss)
}
```

结构：

- `matches` / `pruneAt` / `prune`：按 5.1.3 的语法原地裁剪，返回同一个对象；每条路径单独 try，出错时跳过。
- `install(w)`：给一个窗口装 4 类 hook（`JSON.parse`、`Response.prototype.json`、XHR `response`、iframe 的 `contentWindow` / `contentDocument` getter）。每个 hook 点用 `attempt()` 单独 try：某个属性已被冻结时跳过它，其它照常安装，整个函数不抛错，不会打断 preload 后面的页面初始化。
- 最后把 `ytInitialPlayerResponse`、`ytInitialData` 定义成 accessor。
- `debug`（未打包时为真）：每次裁剪 `console.debug('[ytdc-adblock]', hook 点, 路径, 个数)`。不 `postMessage`，所以不需要 token；验证脚本通过 Playwright 的 `console` 事件统计（`.claude/skills/drive-player-page/scenario-adblock.mjs`）。

#### 5.1.5 实现时要注意的坑

| 坑 | 处理 |
| --- | --- |
| hook 必须在 `bc-def` 之前装好，否则 `defineProperty` 会因为属性已被冻结而失败 | preload 顶层同步执行。实测页面加载完后 `JSON.parse` 是我们的 Proxy，`writable` 仍为 `true`：这次会话里 YouTube 没有冻结它（附录 D） |
| YouTube 用带广告字段的假 player 响应检测拦截器 | player 响应的规则带 guard，只删带 SABR 视频流地址的真实响应（5.1.3）。不带 guard 时正片一直缓冲不起播 |
| 同一个函数被包好几层，每次调用开销翻倍（ghostery #5855：6 条 scriptlet 叠加后，每次 `JSON.stringify` 实际调用 64 次，评论晚出现约 4 秒） | 一个 Proxy 处理全部路径，不按规则分别包装 |
| 页面递归调用到自己的 hook | 裁剪逻辑里不调用 `JSON.parse` / `JSON.stringify` |
| 异常导致页面出错 | 每条路径各自 try/catch，失败返回原数据 |
| 打包器改写函数体（注入 `__name` 之类的 helper），序列化后引用不存在的变量 | 单元测试在 `node:vm` 的新上下文里执行源码；`pnpm build:vite` 的产物里函数体原样保留，没有 helper，应用里实测生效 |
| Proxy 的 `toString()` 返回 `function () { [native code] }`，丢了函数名，可以用来发现 hook | P1 不伪装 `Function.prototype.toString`（5.6 的 R2）。P0 观察是否被针对 |
| Web Worker 里发的请求不经过页面的 hook | 实测 `/get_watch` 在页面主线程用 `fetch` 发出（附录 D 第 5 项） |

### 5.2 L2：样式隐藏

`src/render/shared/css/adblock.css`，开关打开时在 preload 顶层 `jsb.insertCSS`。和现有样式一样，首帧就生效，不会闪。

```css
/* 首页信息流、首页顶部大横幅（EasyList） */
ytd-rich-item-renderer:has(> #content > ytd-ad-slot-renderer),
ytd-rich-grid-renderer > #masthead-ad,
/* 搜索结果 */
ytd-search-pyv-renderer,
/* 播放页推荐栏、简介下的商品栏、播放器上的商品贴纸 */
ytd-watch-next-secondary-results-renderer ytd-ad-slot-renderer,
ytd-merch-shelf-renderer,
#shopping-timely-shelf,
yt-overlay-product-sticker,
.ytp-suggested-action > .ytp-suggested-action-badge,
/* Shorts 信息流里的广告条目 */
#shorts-inner-container > .ytd-shorts:has(> .ytd-reel-video-renderer > ytd-ad-slot-renderer) {
  display: none !important;
}
```

**不能隐藏**：`#player-ads`（诱饵，2.1）、跳过按钮及其容器 `.ytp-ad-skip-button-slot`（YouTube 检查它是否被隐藏，2.2）。

选择器来自 EasyList L79804-79824，属于 YouTube 的 DOM 适配，按项目约定放在 `src/render/shared/css/`。改版时和其它选择器一起维护（architecture 13.3）。

### 5.3 L3：播放兜底

`src/render/player/ad-fallback.ts`，只在播放页上运行，在隔离世界里操作 DOM。

1. 用 MutationObserver 监听播放器（`SEL.player`）的 `class` 属性。播放器在 DOMContentLoaded 之后创建、页内切换视频时可能重建，所以在 `onReady`、`yt-navigate-finish` 和 `<video>` 的 `durationchange` / `playing`（捕获阶段）时确认监听的是当前节点，并再检查一次。
2. 出现 `ad-showing`（`SEL.playerAdShowing`）时：
   - 写日志 `[adblock] fallback ad-showing hit on <路径>`，同一页面只写一次，只记录路径（AGENTS.md 的日志约束）；
   - `video.duration` 有限且大于 0 时，把 `currentTime` 设为 `duration`，让广告立即结束；时长还没加载出来时，等 `durationchange` 再处理。

实现时去掉了静音：广告时长一确定就拖到结尾，来不及出声；直接改 `video.muted` 还会被 YouTube 当成用户的音量设置记下来。

**不点"跳过"按钮**：YouTube 检查 click 事件的 `isTrusted`（2.2），页面脚本模拟的点击是 `false`。uBO 和 AdGuard 跳过 SSAP 广告都是用 seek，说明 seek 目前还可以用。

主窗口不需要 L3：主窗口只放 Shorts，Shorts 的广告是信息流里的独立条目，由 L1 和 L2 处理。

### 5.4 L4：网络拦截

`src/main/adblock.ts`：

```ts
/** 两个 YouTube 分区的 onBeforeRequest 归本模块所有：Electron 每个事件只保留最后一个监听（ad-block 5.4） */
export function applyAdblockNetwork(enabled: boolean) {
  for (const ses of [youtubeSession(), playerSession()]) {
    ses.webRequest.onBeforeRequest(enabled ? { urls: NETWORK_URL_PATTERNS } : null, (details, cb) => {
      // 内置浏览器的内容视图也用 persist:youtube，但不登记角色：只拦 YouTube 页面自己发出的请求
      const role = details.webContents ? roleOf(details.webContents) : undefined
      const block = (role === 'main' || role === 'player') && isBlockedAdRequest(details.url)
      cb(block ? { cancel: true } : {})
    })
  }
}
```

规则（`src/shared/adblock.ts`）：

| 规则 | 来源 | P1 |
| --- | --- | --- |
| `*://www.youtube.com/pagead/*` | EasyList `\|\|youtube.com/pagead/` | 拦 |
| `*://www.youtube.com/youtubei/v1/player/ad_break*` | EasyList | 拦 |
| `*://www.youtube.com/api/stats/ads*` | EasyPrivacy | 拦 |
| `*://www.youtube.com/pcs/activeview*` | EasyPrivacy | 拦 |
| `*://*.doubleclick.net/*`、`*://*.googlesyndication.com/*`、`*://*.googleadservices.com/*` | EasyList | P0 确认不触发检测后再加 |
| 例外：`static.doubleclick.net/instream/ad_status.js`、`/api/stats/atr` | AdGuard antiadblock、uBO badfilter | 永不拦截，`isBlockedAdRequest` 里写死 |

原则：L4 的行为是 uBO 默认配置在 youtube.com 上的子集。装了 uBO 的用户数量很大，YouTube 很难把这种请求模式单独拿出来针对。

`urls` filter 在 Chromium 内部过滤，不匹配的请求不会进入主进程 JS，对视频分片没有开销。Service Worker 发出的请求没有 `webContents`，不拦截。

目前代码里没有别的地方使用这两个分区的 `webRequest`（`analytics.ts` 用的是独立分区的 `protocol.handle`）。以后有新需求时，要改成一个分发器统一注册，这一点写进 architecture 的约束。

### 5.5 检测与告警

YouTube 识别出拦截器时会有这些表现。客户端只记录，不尝试绕过：

| 表现 | 检测方式 | 处理 | P1 |
| --- | --- | --- | --- |
| 无法播放，错误里带 `support.google.com/youtube/answer/3037019` 链接 | 现有的 `.ytp-error` 轮询（`player/index.ts`）已经把错误文字写进日志 | 日志里加上 `(adBlock on/off)`，方便对比 | 已做 |
| 强制弹窗（"不允许使用广告拦截器"） | 社区记载的元素名是 `ytd-enforcement-message-view-model`，**未核实** | 日志加播放页提示 | 未做：实测没有出现过弹窗，选择器无法核实。设置说明里已写明遇到时可以关闭 |
| "Experiencing interruptions" 提示条、播放前长时间转圈 | 记录从 `loadstart` 到正片 `playing` 的时间 | 超过 3 秒写日志 | 未做：实测开关打开、关闭两组的起播时间没有差别（附录 D），等出现问题再加 |

### 5.6 不做的事

| 编号 | 手段 | 不做的原因 | 什么时候重新评估 |
| --- | --- | --- | --- |
| R1 | 请求侧改写：包装 `JSON.stringify` 改 `/player` 请求的 `params` / `clientScreen`，失败时轮换参数，再 `loadVideoById` | 要伪造客户端上下文，离方案 16.1 的红线很近（0 节第 3 项）；参数是无文档的 base64 protobuf，uBO 和 AdGuard 每周都在换；改了参数后还要修静音、倍速锁定等副作用 | P0 测出假缓冲普遍且时间长 |
| R2 | 伪装 `Function.prototype.toString` | 修改主世界的全局对象，只为对抗检测 | P0 发现 YouTube 检查 hook |
| R3 | 伪造 `document.visibilityState`、`lactMilliseconds` 等 | 同上，并且会影响 YouTube 的"是否还在看"逻辑 | 不计划 |
| R4 | 删除或改写 CSP、`require-trusted-types-for` | 违反项目安全约束 | 不做 |
| R5 | 主进程用 `sendInputEvent` 点击"跳过"按钮（`isTrusted` 为 true） | 需要计算按钮坐标，处理缩放、小窗、悬浮窗；seek 已经够用 | L3 的 seek 被针对时 |
| R6 | SSAP 跳过：在主世界读 `movie_player.getStatsForNerds().debug_info`，以 `"SSAP, AD"` 开头时 seek | 需要调用 YouTube 播放器的非公开 API；SSAP 目前是 A/B 测试 | P0 观察到 SSAP |
| R7 | 屏蔽诱饵：`ad_status.js`、`#player-ads`、`/api/stats/atr` | 会触发检测（2.1） | 不做 |

---

## 6. 设置、IPC 与文案

**设置**（按 AGENTS.md "新增设置项"的步骤）

- `Settings.adBlock: boolean`，`DEFAULT_SETTINGS.adBlock = true`（第 0 节第 2 项），加进 `SettingsPatch`。`normalizeSettings` 遇到非布尔值时回退默认，`applySettingsPatch` 遇到非布尔值返回 `settingsErrorAdBlock`。
- 新增字段，没有改变已有字段的含义，**不提升 `version`**。旧配置里没有这个字段，读出来就是默认值，所以已安装的用户升级后也是打开的。
- `settings().onChange`：`adBlock` 变化时调用 `applyAdblock()`：`applyAdblockNetwork(next.adBlock)`、设置 modal 开着时记下重新打开"通用"、`reloadMain()`，播放页打开着的话再调用 `players.current.reloadForTheme()`。
- 启动时在 `setupSession` 之后调用一次 `applyAdblockNetwork(settings().get().adBlock)`。

**IPC**

- 同步通道 `app:adblock`（`ADBLOCK_CHANNEL`），和 `app:language`、`app:zoom` 一样用 `ipcMain.on` 注册，返回 `AdblockConfig = { enabled: boolean; debug: boolean }`。`debug` 在未打包时为 `true`。preload 读不到时按关闭处理，页面保持原样。
- 不新增 Send / Invoke 通道。日志走现有的 `app:log`。

**设置界面**：放在"通用"分组，在"启动"和"图形"之间新增"广告"一节，一个开关加一行说明。

```text
┌ 设置 ─────────────────────────────────────────────────────────────┐
│ ● 通用     │  语言                                                 │
│   账号     │  客户端语言                              [ 简体中文 ▾ ] │
│   外观     │                                                       │
│   网络     │  启动                                                 │
│   快捷键   │  开机自启                                       (  ○) │
│   开发     │  关闭主窗口时                            [ 隐藏到托盘 ▾ ] │
│   关于     │                                                       │
│            │  广告                                                 │
│            │  屏蔽广告                                       (●  ) │
│            │  不播放视频广告，隐藏首页、搜索和推荐里的广告。         │
│            │  YouTube 检测到后可能限制播放，遇到无法播放或一直        │
│            │  加载时可以关闭。切换后页面会重新加载。                 │
│            │                                                       │
│            │  图形                                                 │
│            │  禁用GPU加速                                    (  ○) │
└───────────────────────────────────────────────────────────────────┘
```

| key | zh | en |
| --- | --- | --- |
| `adBlockSection` | 广告 | Ads |
| `adBlock` | 屏蔽广告 | Block ads |
| `adBlockDesc` | 不播放视频广告，隐藏首页、搜索和推荐里的广告。YouTube 检测到后可能限制播放，遇到无法播放或一直加载时可以关闭。切换后页面会重新加载。 | Skips video ads and hides ads on Home, Search and recommendations. YouTube may restrict playback if it detects this; turn it off if videos fail to play or keep loading. Pages reload after switching. |
| `settingsErrorAdBlock` | 屏蔽广告选项不正确 | Invalid ad blocking option |

`zh-TW.json` 同步添加，`tests/unit/i18n.spec.ts` 会检查三份词表的 key 是否一致。

---

## 7. 规则维护与更新

| 内容 | 位置 | 改动频率（参考 uBO） |
| --- | --- | --- |
| 裁剪路径 | `src/shared/adblock.ts` | 字段名多年未变，低 |
| CSS 选择器 | `src/render/shared/css/adblock.css` | 跟随 YouTube 改版，中 |
| 网络规则 | `src/shared/adblock.ts` | 低 |
| 主世界 hook 点 | `src/render/shared/adblock-main-world.ts` | YouTube 换取数路径（如 `bc-def`、iframe 旁路）时，中 |

**P1 的更新方式**：规则随代码走现有的增量更新（[docs/updater-patch.md](../docs/updater-patch.md)），只替换 `app.asar`，支持灰度。`src/index.ts` 和 Electron 版本都不涉及，所以这些改动都能推给已安装的用户。

**P2 备选：独立规则文件**。如果增量更新的节奏跟不上，主进程可以拉取 `adblock-rules.json`，校验后缓存到 `userData`，再通过 `app:adblock` 交给页面。约束如下：

- 文件里只有数据（路径、选择器、URL pattern），**不能包含代码**，主世界函数始终是安装包里的版本。
- 主进程逐项校验：路径语法、选择器数量和长度、文件不超过 64 KB。校验失败就用内置规则。
- 来源和增量更新相同（`cntower.org.cn`，https）。

**跟踪上游**：每次修规则时，对照 uAssets 的 `filters/quick-fixes.txt`、`filters/filters.txt`，以及 AdguardFilters 的 `BaseFilter/sections/specific.txt` 里的 YouTube 部分。在附录 A 记录对照的快照版本。

---

## 8. 安全评估

逐条对照 AGENTS.md 的安全约束：

| 约束 | 本方案 |
| --- | --- |
| 远程页面的 webContents 一律 `contextIsolation` + `sandbox` + `nodeIntegration: false` | 不改 `web-preferences.ts` |
| 不向页面主世界暴露任何对象；主世界 hook 只能 `postMessage` | 主世界函数自包含，规则通过 `args` 以值的形式传入，不 `exposeInMainWorld`。主世界不发任何消息（见下） |
| 隔离世界校验 `source`、`origin` 和 token | 不涉及：广告 hook 不和隔离世界通信。开发时的命中统计走 `console.debug` |
| IPC 通道集中声明、按角色校验 | 只新增一个不带参数、只返回两个布尔值的同步通道 |
| URL 只用 `classify()` 路由 | L4 不做路由，只决定是否 `cancel`；`isBlockedAdRequest` 是纯函数，有单元测试 |
| 会话权限只放行全屏、剪贴板写入、DRM | 不变 |
| 日志不记录 Cookie、账号和完整请求头，地址只记录路径或 origin | L3 和检测日志只记录 `location.pathname`，不记录视频 ID |
| Trusted Types：不用 `innerHTML` / `DOMParser` | L1 不创建脚本也不生成 HTML；提示 UI 用 `dom.ts` 的工具创建 |

新增的风险点：

- **主世界的全局函数被替换**。页面脚本本来就能改这些全局函数，替换它们不会让页面多拿到任何权限。最坏情况是裁剪逻辑出错导致页面功能异常，用 try/catch 和"失败返回原数据"兜住。
- **主世界不发 `postMessage`**。页面脚本能监听到 `message` 事件，带 `adblock` 字样的消息等于主动告诉 YouTube。现有导航 hook 的消息不涉及广告，不受影响。开发时的 `console.debug` 只在未打包时输出。
- **L4 只拦不改**：不重定向、不返回伪造的响应体。

---

## 9. 可观测性

| 日志 | 位置 | 含义 |
| --- | --- | --- |
| `[adblock] network on` / `off` | 主进程 | 开关状态，启动时和切换时各写一次 |
| `[page:player] [adblock] fallback ad-showing hit <path>` | L3 | L1 漏掉了广告，通常说明 YouTube 改了取数路径。**这是规则失效的首要信号** |
| `[page:player] [adblock] enforcement dialog shown <path>` | 5.5 | YouTube 识别出拦截器 |
| `[page:player] [adblock] slow start <ms> <path>` | 5.5 | 正片开始播放超过 3 秒，可能是假缓冲 |
| `[page:*] youtube player error … adBlock=on` | 现有的 `.ytp-error` 日志 | 对比开关前后的播放错误 |
| 开发时：`[adblock] hits parse:adPlacements=1 json:entries=2 …` | L1 debug | 每个 hook 点、每条路径的命中次数，用于 P0 |

architecture.md 第 11 节的日志表要加上这些前缀。

---

## 10. 测试与验收

### 10.1 单元测试

| 文件 | 内容 |
| --- | --- |
| `tests/unit/adblock.spec.ts` | 路径语法：删除属性、`[]` 遍历、`[-]` 删除元素、路径不存在时对象不变且身份不变；`isBlockedAdRequest`：规则命中、例外（`ad_status.js`、`/api/stats/atr`）、相似但不该命中的地址 |
| `tests/unit/adblock-main-world.spec.ts` | 用 `node:vm` 新建上下文（提供 `Response`、`XMLHttpRequest`、`HTMLIFrameElement` 的最小替身），执行 `adblockMainWorld.toString()`：①函数能在没有外部变量的环境里运行，即自包含；②`JSON.parse`、`Response.json`、XHR json 的结果被裁剪，嵌套和数组形式的 player 响应也被裁剪；③`ytInitialPlayerResponse` / `ytInitialData` 赋值后被裁剪，对象身份不变；④YouTube 用来检测的假响应（没有 SABR 地址）原样返回；⑤不相关的 JSON、reviver、解析错误行为不变；⑥某个 hook 点被冻结时其它照常安装；⑦同源 iframe 装上同一套 hook。样本是手写的最小对象，字段形状取自实测 |
| `tests/unit/settings.spec.ts` | `adBlock` 的默认值、非法值回退、patch 校验 |

### 10.2 在真实应用里验证

按 AGENTS.md 的方法：`pnpm build:vite` 后用 Playwright `_electron.launch` 启动，`YTDC_INACTIVE=1`，`YTDC_USER_DATA` 指向临时目录，预写 `config.json` 设置 `adBlock` 和代理。

**要能看到广告，测试才有意义**。方案 17.5 第 11 项记录过测试期间没出现前贴片。所以：

- 代理出口选在广告投放多的地区（例如美国），测未登录和已登录（用 17.9 的导入 Cookie）两种状态。2.2 提到惩罚按账号区分。
- 每轮先用 `adBlock: false` 跑同一组视频，确认有广告，再打开开关跑一遍。

| 用例 | 判定 |
| --- | --- |
| 20 个热门视频，各打开一次 | 开关关闭时有前贴片的视频，打开后 `#movie_player.ad-showing` 出现 0 次（L3 命中也计为失败）；正片能开始播放 |
| 连续播放 10 分钟以上的长视频 | 没有中插广告；没有播放中断 |
| 首页、搜索、播放页推荐栏 | 可见的 `ytd-ad-slot-renderer`、`ytd-search-pyv-renderer` 为 0；页面布局没有空位 |
| Shorts 连续滑动 30 条 | 没有广告条目，滑动正常 |
| 正片开始时间 | 记录开关前后从打开到 `playing` 的时间，用来评估假缓冲 |
| 回归 | 小窗、悬浮窗、窗口模式切换（按原进度继续）、主题和语言切换后重新加载、直播和聊天室、播放列表自动连播、首映、频道预告片仍被暂停 |
| 关闭开关 | 页面重新加载后，主世界里的 `JSON.parse` 是原生函数，L4 不再拦截 |
| 多实例对照 | 同一网络下另开一个 `YTDC_USER_DATA` 实例，关闭开关，对比两边的播放错误和弹窗 |

截图和脚本放在 `/tmp`，用完删掉。Windows、Linux 未实测，结果里要注明。

---

## 11. 风险与已知限制

### 11.1 风险

| 风险 | 影响 | 应对 |
| --- | --- | --- |
| 服务条款与账号 | YouTube 明确表示使用拦截器可能被限制播放（2.2）；惩罚按账号生效 | 默认打开（第 0 节第 2 项），设置说明里写清楚后果和"遇到无法播放时可以关闭"；README FAQ 同样说明 |
| 产品定位与公开承诺 | 现有文档和 README 都承诺"不去广告" | 0 节第 1 项由负责人决定；按第 13 节同步修改 |
| 规则失效 | uBO 的 YouTube 总帖一年多有 1784 条评论，规则几乎每周都在变 | L3 兜底加日志；规则数据化；通过增量更新快速发布 |
| 裁剪后被判异常 | 无法播放、弹窗 | 2.1 提到播放器对"响应里没有广告字段"有专门分支，P0 观察；必要时改用 AdGuard 的"只裁剪 SABR 响应" |
| hook 被发现 | Proxy 的 `toString` 丢失函数名；可以检查属性描述符 | P1 不对抗；被针对时评估 R2 或方案 D（CDP，页面看不到） |
| 破坏页面功能 | 误删字段导致页面出错 | 路径精确到字段；每条路径各自 try/catch；回归用例 |
| 性能 | 每次 `JSON.parse` 多几次属性检查 | 一层 Proxy；P0 测量首页和播放页的长任务 |
| `executeInMainWorld` 是 Experimental API | Electron 升级时行为可能变 | Electron 锁定在 45.6.1；导航 hook 已经依赖它 |

### 11.2 已知限制

- **假缓冲（SABR backoff）**：服务端已经分配了广告时，媒体流里会带 backoff。页面层的裁剪去掉了广告画面，但去不掉这段等待，用户会看到几秒的转圈。只有请求侧改写（R1）能解决。P0 要量化它的普遍程度。
- **服务端拼接广告（SSAP）**：广告就在视频流里，player 响应没有广告字段。P1 只能靠 L3：如果 SSAP 播放时也会给播放器加 `ad-showing`，seek 就能跳过（未核实）。否则需要 R6。
- **Premium 用户**：本来就没有广告，开关打开也不会有影响。
- **内置浏览器的站外网页**：不屏蔽（1.3）。

---

## 12. 里程碑

| 阶段 | 内容 | 完成标准 |
| --- | --- | --- |
| P0 技术验证（约 1~2 天） | 在播放页写死规则做原型（L1 + L3 日志），回答下面 7 个问题 | 每个问题都有结论，写进本文附录 D |
| P1 实现（约 3~5 天） | 第 4~6 节的全部内容、单元测试、文档同步（第 13 节） | `pnpm typecheck`、`pnpm test` 通过；10.2 的用例通过 |
| P2 按需 | R1 / R2 / R6、独立规则文件（第 7 节）、SponsorBlock（附录 C） | 每项单独立项 |

P0 要回答的问题：

1. `executeInMainWorld` 是否先于 `bc-def` 和内联的 `ytInitialPlayerResponse` 执行？页面加载完后，`JSON.parse` 是否仍是我们的 Proxy、并且被冻结？
2. `/youtubei/v1/player` 的响应走的是哪条路径（`Response.json`、`JSON.parse`、XHR `json`、都不是）？用 debug 命中统计确认。
3. 只做 L1 时，开关关闭时有前贴片的视频里，有多少比例不再出现广告？中插呢？
4. 有没有出现假缓冲、弹窗、无法播放？连续使用一天后呢？已登录和未登录有没有区别？
5. YouTube 是否通过 about:blank iframe 或 Worker 发起 `/player` 请求？
6. 2.1 里 `base.js` 的"没有广告字段"分支，裁剪后是否被触发，触发后有什么表现？
7. 首页和播放页因 hook 增加的长任务时间是多少？

如果第 3 项低于 90%，或者第 4 项的假缓冲普遍超过 3 秒，P1 之前要先回到 0 节第 3 项，决定是否做 R1。

---

## 13. 需要同步修改的文档

| 文档 | 修改 | 状态 |
| --- | --- | --- |
| `docs/youtube-desktop.md` | 2.4 非目标的"不去广告"；11.1 设置结构；16.1 风险表"品牌与服务条款"一行；新增 17.11，链接到本文 | 已改 |
| `docs/architecture.md` | 4.2 模块地图；新增 5.5"广告屏蔽"（分层图、四层职责、guard）；5.3 同步通道；6.6 设置变更图；7.3；8 安全设计加"广告屏蔽替换主世界全局函数"；11 日志表加 `[adblock]`；12、14、15 | 已改 |
| `README.md`、`README_zh-tw.md`、`README_en-us.md` | 播放功能列表加一条；FAQ"会去广告吗" | 已改 |
| `app/README.md` | 功能列表、设置一览、遇到问题、说明 | 已改 |
| `CHANGELOG.md` | "未发布"下加新功能 | 已改 |
| `docs/release-notes.md` | 已发布版本（v1.0.0 及以前）的说明，"不去广告"在当时属实；下次发版时在新版本的说明里写 | 不改 |
| `docs/starts-width-ai.md` | 这是记录开发过程的文章，当时的说法属实。建议保留原文，在文末加一条后续说明，由负责人决定 | 不改 |

---

## 附录 A：规则来源快照

| 来源 | 版本 | 本文引用的位置 |
| --- | --- | --- |
| uBlockOrigin/uAssets | `96752cce40`（2026-12-10） | `filters/quick-fixes.txt` L25-29、L61-110；`filters/filters.txt` L18-52；`filters/experimental.txt` L19-31 |
| EasyList | `202612100310` | L79804-79824（YouTube CSS） |
| AdguardTeam/AdguardFilters | `a90f1a89e7`（2026-12-09） | `BaseFilter/sections/specific.txt` L995-1113；`BaseFilter/sections/antiadblock.txt` L6471 |
| gorhill/uBlock（scriptlet 实现） | `d68bab052e` | `src/js/resources/json-prune.js`、`json-edit.js`、`proxy-apply.js`、`object-prune.js`、`safe-self.js` |
| ghostery/adblocker | 2.20.3（2026-10-28） | `packages/adblocker-electron/src/index.ts` |

行号会随上游更新漂移，以版本号为准。

## 附录 B：参考资料

- uBO YouTube 总帖：[uAssets #30157](https://github.com/uBlockOrigin/uAssets/issues/30157)；早期的请求侧方案讨论：[uAssets #27415](https://github.com/uBlockOrigin/uAssets/issues/27415)
- 假缓冲与 `bc-def` 的分析：[iter.ca: YouTube's new anti-adblock measures](https://iter.ca/post/yt-adblock/)
- AdGuard：[BaseFilter specific.txt](https://github.com/AdguardTeam/AdguardFilters/blob/master/BaseFilter/sections/specific.txt)、[BlockYouTubeAdsShortcut](https://github.com/AdguardTeam/BlockYouTubeAdsShortcut)、[SSAI 博客](https://adguard.com/en/blog/youtube-server-side-ad-insertion.html)
- ghostery：[#5862 scriptlet 注入太晚](https://github.com/ghostery/adblocker/issues/5862)、[#5347 多 session](https://github.com/ghostery/adblocker/issues/5347)、[#5855 包装叠加的性能问题](https://github.com/ghostery/adblocker/pull/5855)
- Electron 客户端：[pear-desktop](https://github.com/pear-devs/pear-desktop)（`src/plugins/do-not-track/`，v3.11 的 `injectors/inject.ts`）、[VacuumTube](https://github.com/shy1132/VacuumTube)（`src/preload/modules/adblock.js`）、[NouTube](https://github.com/nonbili/NouTube)（`lib/intercept.ts`）、[Vieb](https://github.com/Jelmerro/Vieb)（`app/index.js`）
- YouTube 官方说明：[帮助 14129599（广告拦截器）](https://support.google.com/youtube/answer/14129599)、[帮助 3037019（视频错误排查）](https://support.google.com/youtube/answer/3037019)
- Electron v45.6.1 文档：[web-request.md](https://github.com/electron/electron/blob/v45.6.1/docs/api/web-request.md)、[context-bridge.md](https://github.com/electron/electron/blob/v45.6.1/docs/api/context-bridge.md)、[web-preferences.md](https://github.com/electron/electron/blob/v45.6.1/docs/api/structures/web-preferences.md)

## 附录 C：SponsorBlock（P2 备选）

SponsorBlock 跳过的是视频内容里的赞助、片头片尾等片段，不是 YouTube 的广告，和本方案相互独立。

- 公共 API：`https://sponsor.ajay.app`。查询接口 `GET /api/skipSegments/:sha256HashPrefix`，只上传视频 ID 的 SHA-256 哈希的前几个十六进制字符（长度要求以 [API 文档](https://wiki.sponsor.ajay.app/w/API_Docs) 为准），服务端返回所有匹配该前缀的视频的片段，客户端在本地按视频 ID 筛选。服务端无法确定用户在看哪个视频。
- 返回 `[{ videoID, segments: [{ segment: [start, end], category, actionType, ... }] }]`，可按 `categories` 过滤。
- 数据和 API 采用 CC BY-NC-SA 4.0 许可，需要署名并且不能商用；文档禁止自动提交片段。
- 接入方式：主进程请求（不进页面，不向页面暴露网络能力），通过 push 通道把片段交给播放页，播放页在 `timeupdate` 时 seek。

## 附录 D：P0 结论

2026-12-15，macOS，Electron 45.6.1，单窗口，未登录，代理出口 `gl=US`。详细数据见 [ad-block_changes.md](ad-block_changes.md) 第 3.2 节。

| # | 问题 | 结论 |
| --- | --- | --- |
| 1 | `executeInMainWorld` 是否先于 `bc-def` 和内联的 `ytInitialPlayerResponse` | 是。页面加载完后 `JSON.parse` 是我们的 Proxy；冷启动的 `ytInitialPlayerResponse` 经过了 setter（每个视频都有 `init` 命中）。`JSON.parse` 的 `writable` 仍为 `true`，这次会话里 YouTube 没有冻结它，`bc-def` 是否还在用无法确认 |
| 2 | `/player` 的响应走哪条路径 | 站内跳转走 `/youtubei/v1/get_watch`（`fetch`），YouTube 读的是 `Response.body` 流，再自己 `JSON.parse`，所以 `JSON.parse` 能拦到；`Response.prototype.json` 只被检测用的假响应调用过。`/next` 用 `Response.text` |
| 3 | 只做 L1 时有多少比例不再出现广告 | **没有测到**：对照组 8 个视频都没有排广告（只有 `adBreakHeartbeatParams`）。需要换会排广告的会话再测 |
| 4 | 有没有假缓冲、弹窗、无法播放 | 没有弹窗、没有无法播放；起播时间开关前后没有差别。**发现了另一种检测**：YouTube 每次跳转都把几个带广告字段的假 player 响应送进 `JSON.parse` 和 `new Response(...).json()`（如 `{"adPlacements":true,"playerAds":true,"playerResponse":{...}}`，以及 `videoId` 为 `ux` 的完整假响应），字段被删时正片停在缓冲状态不起播。已用 guard 解决（5.1.3） |
| 5 | 是否通过 about:blank iframe 或 Worker 发 `/player` | 没有观察到：`/get_watch` 在页面主线程用 `fetch` 发出 |
| 6 | `base.js` 里"没有广告字段"的分支 | 没有单独核实。第 4 项的假响应检测可能就是它 |
| 7 | hook 增加的长任务时间 | 没有测。裁剪只对带广告字段的对象做几次 `in` 检查，没有观察到页面变慢 |
