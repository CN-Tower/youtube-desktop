# 全量更新

全量更新用 electron-updater 下载新版本的安装包并安装，替换整个应用，包括 Electron。只替换应用代码（`app.asar`）的增量更新见 [updater-patch.md](updater-patch.md)，两者互不依赖。

**当前状态**：`electron-builder.js` 里 `publish: null`，没有配置更新源。打出来的安装包里没有 `app-update.yml`，客户端不检查全量更新，设置"关于"里显示"未配置更新源"。下文的流程在配置更新源之后才生效，整条链路还没有实际跑过。

| 代码 | 作用 |
| --- | --- |
| `src/main/updater.ts` | 判断是否启用、定时检查、把 electron-updater 的事件转成状态推给页面、"重启并更新" |
| `src/render/settings/App.vue`（"关于"） | "检查更新"按钮、状态文字、"重启并更新"按钮 |
| `src/shared/ipc.ts` | `UpdateStatus`，通道 `app:check-update`、`app:install-update`、`update:status` |
| `electron-builder.js` | `publish`（更新源）、各平台的安装包格式 |

## 和增量更新的区别

| | 全量更新 | 增量更新 |
| --- | --- | --- |
| 替换的内容 | 整个应用 | 只有 `app.asar` |
| 更新源 | `publish` 配置的地址，读 `latest-mac.yml` 等文件 | `https://cntower.org.cn/youtube/update.json` |
| 灰度 | `stagingPercentage`，按百分比 | 分桶、黑白名单、版本范围 |
| 检查间隔 | 启动 10s 后一次，之后每 6 小时 | 启动 10s 后一次，之后每小时 |
| 用户看得到 | 设置"关于"里显示状态和"重启并更新" | 不提示 |
| 生效时机 | 点"重启并更新"，或退出应用时安装 | 下次启动 |
| 必须用它的改动 | 升级 Electron、改 `app/index.js`、改图标等打包配置 | - |

## 整体流程

```mermaid
flowchart LR
    subgraph Publish["发布"]
        A["升级 version，打包<br/>生成安装包和 latest*.yml"] --> B["上传到 publish 配置的地址<br/>安装包先传，yml 最后传"]
    end
    subgraph Client["客户端运行中"]
        C["读 latest*.yml<br/>启动 10s 后，之后每 6 小时"] --> D{"有更新？"}
        D -->|是| E["后台下载安装包<br/>校验 sha512"]
        E --> F["设置'关于'里显示<br/>'重启并更新'"]
        D -->|否| G["等下次检查"]
    end
    subgraph Install["安装"]
        H["点'重启并更新'"] --> J["安装新版本"]
        I["正常退出应用"] --> J
    end
    B -.-> C
    F -.-> H
    F -.-> I
```

## 启用更新源

### 配置 publish

在 `electron-builder.js` 里把 `publish: null` 换成更新源，例如自己的静态文件服务器：

```js
publish: { provider: 'generic', url: 'https://example.com/youtube-desktop/' },
```

不要直接删掉 `publish` 这一项。不写时 electron-builder 会按环境变量里的 `GH_TOKEN` 等，或者 git 仓库的地址，推断成 GitHub 等发布方式。

配置后，打包时会多出两类文件：

- 安装包里的 `app-update.yml`（macOS 在 `YouTube Desktop.app/Contents/Resources/`，Windows、Linux 在 `resources/`）。客户端从这里读更新源地址：

  ```yaml
  provider: generic
  url: https://example.com/youtube-desktop/
  updaterCacheDirName: youtube-desktop-updater
  ```

- `dist/` 下的版本信息文件，和安装包一起上传：`latest-mac.yml`、`latest.yml`（Windows）、`latest-linux.yml`（Linux x64）、`latest-linux-arm64.yml`（Linux arm64）。

### 签名

| 平台 | 要求 |
| --- | --- |
| macOS | 应用必须签名。macOS 上的安装由系统的 Squirrel.Mac 完成，它会校验新版本和当前应用的签名，没签名的应用能下载，但装不上 |
| Windows | 签名不是必须的。打包时配置了签名，`app-update.yml` 里会带上 `publisherName`，下载后会校验安装包的签名，签名不符就不安装 |
| Linux | 不需要签名 |

### 已经发出去的安装包

`publish: null` 时打的安装包里没有 `app-update.yml`，`src/main/updater.ts` 看到没有这个文件就不检查，已经安装的用户收不到全量更新。让他们升级有两个办法：

- 让用户手动下载、安装配置了更新源的新安装包。
- 先发一个增量包，修改 `src/main/updater.ts`：不再要求 `app-update.yml` 存在，把更新源配置写到 `userData` 里，再用 electron-updater 的 `updateConfigPath` 指过去。这个办法目前没有实现，也没有验证过。

## 发布新版本

### 步骤

1. 把 `package.json` 的 `version` 升到比已发布的安装包、已发布的增量版本都高。
2. 打包。每个平台在一条命令里打完所有架构：`pnpm build:mac` 会同时打 arm64 和 x64，`latest-mac.yml` 里同时有这两个架构。分开两次打包，后一次会覆盖前一次的 `latest-mac.yml`，另一个架构的用户就拿到了错误架构的安装包。
3. 把安装包和 blockmap 先上传到 `publish` 的地址，`latest*.yml` 最后上传。反过来的话，客户端可能读到新的 yml 时安装包还没传完，下载失败。

| 平台 | 上传的文件 |
| --- | --- |
| macOS | `latest-mac.yml`、`YouTubeDesktop-macos-v<版本>-arm64.zip`、`-x64.zip` 和对应的 `.zip.blockmap`。dmg 只给新用户手动下载，自动更新用的是 zip |
| Windows | `latest.yml`、`YouTubeDesktop-windows-v<版本>-x64.exe`、`-arm64.exe` 和对应的 `.exe.blockmap` |
| Linux | `latest-linux.yml`（x64）、`latest-linux-arm64.yml`（arm64），以及两个架构的 AppImage、deb |

yml 里的文件地址是相对路径，安装包要和 yml 放在同一个目录下。

### latest*.yml

electron-builder 生成的 `latest-mac.yml`：

```yaml
version: 0.1.1
files:
  - url: YouTubeDesktop-macos-v0.1.1-arm64.zip
    sha512: …
    size: 117969187
  - url: YouTubeDesktop-macos-v0.1.1-x64.zip
    sha512: …
    size: 122267157
path: YouTubeDesktop-macos-v0.1.1-arm64.zip
sha512: …
releaseDate: '2026-12-06T00:00:00.000Z'
```

客户端从 `files` 里选当前架构的文件：macOS 上 Apple 芯片的 Mac（包括在 Rosetta 下运行的 x64 版）选文件名带 `arm64` 的，Intel Mac 选不带 `arm64` 的；Windows 选文件名带当前应用架构（`x64`、`arm64`）的；Linux 每个架构单独一份 yml，x64 读 `latest-linux.yml`、arm64 读 `latest-linux-arm64.yml`，再按扩展名选 AppImage 或 deb。`artifactName` 里有 `${arch}`，不要去掉。

### 灰度

electron-updater 自带按百分比灰度：在上传前给 yml 加一行 `stagingPercentage`，例如只给 10% 的用户：

```yaml
version: 0.1.1
stagingPercentage: 10
files: …
```

每台设备第一次检查时生成一个随机 ID，保存在 `userData/.updaterId`。ID 换算成 0 到 1 之间的数，小于 `stagingPercentage / 100` 时这台设备才会更新。之后把数字改大，已经命中的设备仍在其中。去掉这一行就是全部放开。

这里的灰度只有百分比，没有白名单。想先在自己机器上验证，可以先把安装包、yml 传到另一个目录测试（见下文"调试"）。

### 回滚

全量更新不能回退到旧版本（`allowDowngrade` 是默认的 `false`）。新版本有问题时：

- 还没下载的设备：改小 `stagingPercentage`，或者把 yml 换回旧版本的内容。已经下载好的设备，这次退出时仍会安装。
- 已经装上的设备：发一个版本号更高的修复版，或者用增量更新发一个修复包（版本号要高于这个安装包）。

## 检查与下载

```mermaid
sequenceDiagram
    autonumber
    participant M as src/main/updater.ts
    participant U as electron-updater
    participant S as 更新服务器
    participant C as 缓存目录
    participant P as 设置"关于"
    Note over M,P: electron-updater 的事件由 updater.ts 转成状态，经 update:status 推给页面，图里省略这一步
    M->>M: 已打包，并且有 app-update.yml？
    alt 否
        M-->>P: disabled（未配置更新源 / 开发模式不检查更新）
    else 是
        Note over M: 启动 10s 后检查，之后每 6 小时一次
        M->>U: checkForUpdates()
        U-->>P: checking（"正在检查…"）
        U->>S: GET latest-mac.yml / latest.yml / latest-linux(-arm64).yml
        S-->>U: 最新版本和文件列表
        U->>U: 比较版本，检查 stagingPercentage
        alt 没有更新
            U-->>P: not-available（"已是最新版本"）
        else 有更新
            U-->>P: downloading（"发现新版本 x，正在下载…"）
            U->>C: 已经下载过这个版本？
            opt 没有
                U->>S: 下载安装包（能差量就只下载变化的块）
                U->>U: 校验 sha512（Windows 还校验签名）
                U->>C: 保存到 pending 目录
            end
            U-->>P: downloaded（"新版本 x 已下载，重启后生效"），显示"重启并更新"
        end
    end
```

是否有更新：

```mermaid
flowchart TD
    A["latest*.yml 里的 version"] --> B{"和正在运行的版本相同？"}
    B -->|是| N["没有更新"]
    B -->|否| C{"yml 里有 minimumSystemVersion，<br/>并且系统版本更低？"}
    C -->|是| N
    C -->|否| D{"yml 里有 stagingPercentage，<br/>并且这台设备不在比例内？"}
    D -->|是| N
    D -->|否| E{"比正在运行的版本高？"}
    E -->|是| Y["有更新，开始下载"]
    E -->|否| N
```

几点说明：

- "正在运行的版本"是 `app.getVersion()`。运行增量包时它是增量版本，不是安装包版本（见下文"和增量更新的关系"）。
- 手动点"检查更新"和定时检查走同一个 `checkForUpdates()`。同时只有一次检查在跑，下载中再检查不会重复下载。已经下载好的版本再检查时直接用缓存里的文件，状态马上变成"已下载"。
- 差量下载：macOS 和 Windows 用 blockmap 只下载变化的部分，需要本地有旧版本的安装包、服务器上有新旧两个版本的 blockmap，缺一个就整包下载。
- 请求走 electron-updater 自己的分区（`electron-updater`），使用系统代理，不走设置里的代理。
- 失败（网络、校验、签名）时状态变成 `error`，"关于"里显示"检查失败：…"，等下次定时检查或手动重试。

缓存目录：

| 平台 | 目录 |
| --- | --- |
| macOS | `~/Library/Caches/youtube-desktop-updater` |
| Windows | `%LOCALAPPDATA%\youtube-desktop-updater` |
| Linux | `~/.cache/youtube-desktop-updater` |

下载中的、下载好的安装包在 `pending/` 下。

## 安装

下载好之后有两种安装方式：

- 点"关于"里的"重启并更新"：调用 `autoUpdater.quitAndInstall()`，退出、安装，然后重新打开。
- 不点，正常退出应用时自动安装（`autoInstallOnAppQuit: true`），装完不会自动重新打开。

```mermaid
flowchart TD
    D["已下载"] --> Q{"怎么触发？"}
    Q -->|点'重启并更新'| R["quitAndInstall()"]
    Q -->|正常退出| X["退出时安装"]
    R --> P{"平台"}
    X --> P
    P -->|macOS| M1["Squirrel.Mac 校验签名后替换 YouTube Desktop.app"]
    P -->|Windows| W1["运行新的 NSIS 安装程序（--updated）<br/>退出时安装加 /S 静默"]
    P -->|Linux AppImage| L1["用新文件替换当前的 AppImage"]
    P -->|Linux deb| L2["弹出管理员密码框（pkexec 等）<br/>dpkg -i 安装"]
    M1 --> O["点'重启并更新'时装完重新打开<br/>退出时安装的不重新打开"]
    W1 --> O
    L1 --> O
    L2 --> O
```

```mermaid
sequenceDiagram
    autonumber
    participant P as 设置"关于"
    participant M as src/main/updater.ts
    participant U as electron-updater
    participant N as 系统安装程序
    participant A as Electron app
    Note over U,N: macOS：下载完成后，electron-updater 在 127.0.0.1 起一个临时服务，<br/>把 zip 交给 Squirrel.Mac 再取一次，Squirrel 校验签名后准备好安装
    P->>M: invoke app:install-update
    M->>M: 状态是 downloaded？
    M->>U: quitAndInstall()
    alt macOS
        opt Squirrel.Mac 还没准备好
            U->>N: 等 Squirrel 的 update-downloaded
        end
        U->>N: Squirrel quitAndInstall
        N->>A: 先关闭所有窗口，再退出
        N->>N: 替换 YouTube Desktop.app，重新打开
    else Windows / Linux
        U->>N: 启动安装程序（Windows：--updated --force-run）
        U->>A: app.quit()
        N->>N: 等应用退出后安装，重新打开
    end
```

## 状态与界面

`src/main/updater.ts` 把 electron-updater 的事件转成 `UpdateStatus`，通过 `update:status` 推给主页面，设置"关于"里按状态显示：

| 状态 | 来源 | "关于"里的文字 | "重启并更新" |
| --- | --- | --- | --- |
| `idle` | 初始值 | 不显示 | - |
| `disabled` | 未打包，或没有 `app-update.yml` | "开发模式不检查更新" / "未配置更新源" | - |
| `checking` | `checking-for-update` | "正在检查…" | - |
| `not-available` | `update-not-available` | "已是最新版本" | - |
| `downloading` | `update-available` | "发现新版本 x，正在下载…" | - |
| `downloaded` | `update-downloaded` | "新版本 x 已下载，重启后生效" | 显示 |
| `error` | `error` | "检查失败：…" | - |

`UpdateState` 里还有 `available`，目前没有用到：`autoDownload` 是 `true`，发现新版本就直接下载。下载进度（`download-progress`）也没有显示。

## 和增量更新的关系

- **版本比较**：运行增量包时，`app/index.js` 用 `app.setVersion` 把版本改成了增量版本，electron-updater 拿它和 yml 里的版本比。例如安装包 0.1.0 上运行增量版本 0.1.1，发布的安装包必须高于 0.1.1，否则这台设备认为"已是最新版本"。
- **装上新安装包后**：安装包重新写入了 `app.asar` 和同目录的 `app.hash`，`app/index.js` 发现 `.install` 里记录的哈希对不上，丢弃增量包，运行新安装包的代码。
- **能用增量包改的部分**：`src/main/updater.ts` 在 `app.asar` 里，检查间隔、界面这些逻辑能通过增量包更新；`app-update.yml` 在 `app.asar` 外面，更新源地址改不了。

## 调试

### 开发环境

开发环境（未打包）不检查全量更新，"关于"里显示"开发模式不检查更新"。

### 打包后

用一个本地的 http 服务做更新源：

1. 在 `electron-builder.js` 里临时把 `publish` 改成 `{ provider: 'generic', url: 'http://127.0.0.1:8080/' }`。
2. `version` 为 0.1.0 时打包并安装。
3. 把 `version` 改成 0.1.1 再打包，在 `dist/` 下起服务：`python3 -m http.server 8080 --bind 127.0.0.1 --directory dist`。
4. 打开 0.1.0，10s 后或者在"关于"里点"检查更新"。

macOS 上本地打的未签名包能走到下载完成，到 Squirrel.Mac 校验签名时会报错，要验证安装得用签名后的包。Windows 未签名的包可以完整走完。

### 日志

electron-updater 的日志写在 `userData/logs/main.log`（`autoUpdater.logger = log`），没有前缀：

| 日志 | 含义 |
| --- | --- |
| `Checking for update` | 开始检查 |
| `Update for version 0.1.0 is not available (latest version: 0.1.0, downgrade is disallowed).` | 没有更新 |
| `Staging percentage: 0.1, percentage: …, user id: …` | yml 里有 `stagingPercentage`，这台设备的比例 |
| `Found version 0.1.1 (url: …)` | 有更新 |
| `New version 0.1.1 has been downloaded to …` | 下载完成 |
| `Install on explicit quitAndInstall` | 点了"重启并更新"（Windows、Linux） |
| `Auto install update on quit` | 退出时自动安装（Windows、Linux） |
| `Error: …` | 检查、下载或安装失败 |

## 已知问题

- **还没有更新源**：`publish: null`，整条链路没有实际跑过。已经发出去的安装包没有 `app-update.yml`，见上文"已经发出去的安装包"。
- **macOS 上"重启并更新"可能只是隐藏窗口**：Electron 的 `quitAndInstall()` 会先关闭所有窗口，再触发 `before-quit`（Electron 文档里的说明）。主窗口的关闭处理（`src/main/index.ts` 的 `onMainCloseRequest`）在 `before-quit` 之前执行，这时 `appState.quitting` 还是 `false`。"关闭主窗口时"设为"隐藏到托盘"时（macOS 的默认值），主窗口只会隐藏，不会关闭，应用就不会退出安装；要等用户真正退出应用（⌘Q）时才安装。这是读代码得出的，没有实测。可以在 Electron `autoUpdater` 的 `before-quit-for-update` 事件里把 `appState.quitting` 设为 `true` 来修。
- **第一次打开设置之前的状态看不到**：设置弹窗第一次打开时才挂载、开始接收 `update:status`，之前推送的状态丢了，"关于"里不显示，也没有"重启并更新"。点一下"检查更新"会重新拿到当前状态。
- **没有主动提示**：下载完成后不弹通知，用户不打开设置就不知道有更新，只能等退出时安装。
- **Linux deb**：安装时要用 pkexec、gksudo 等图形化的提权工具输入管理员密码，系统里没有这类工具时装不上。
