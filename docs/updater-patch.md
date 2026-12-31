# 增量更新

增量更新只替换应用代码（`app.asar`），不替换 Electron。客户端按 `https://cntower.org.cn/youtube/update.json` 的配置，灰度下载新版本的 `app.asar`，下次启动时生效。整个安装包的更新（electron-updater）见 [updater-app.md](updater-app.md)，两者互不依赖。

| 代码 | 作用 |
| --- | --- |
| `src/index.ts` | 主进程入口的源码，构建时只去掉类型、生成 `app/index.js`（`package.json` 的 `main`），决定加载安装包的代码还是增量包 |
| `src/main/update/index.ts` | 拉取 update.json、下载、校验、写入，启动时清理旧文件 |
| `src/main/update/rules.ts` | update.json 的整理、命中规则、分桶 |
| `src/main/update/archive.ts` | 读 zip（只取 `update.asar`）和 asar（读 `package.json`、确认入口存在） |
| `scripts/after-build.js` | 打包时（`afterPack`）在 `app.asar` 同目录生成 `app.hash`；全部打完后用 `app.asar` 生成 `dist/update-<平台>-v<版本>.zip`（平台为 `mac` / `win` / `linux`） |
| `tests/unit/patch.spec.ts` | 命中规则、zip / asar 读取的单元测试 |

## 能更新什么

增量包就是新版本的 `app.asar`，里面的内容都能更新：

- 主进程、preload、注入页面的脚本和样式（`app/main`、`app/preload`）；
- 本地页面（`resources/`：加载页、离线页、内置浏览器的 header）；
- 托盘图标等主进程图片（`app/main/assets`）；
- 纯 JS 的依赖（`node_modules`）。增量包带着自己的 `node_modules`，增量包里的代码从这里加载依赖。

下面这些不在 `app.asar` 里，或者不会从增量包执行，改了必须发安装包：

| 改动 | 原因 |
| --- | --- |
| Electron 版本 | Electron 是安装包里的可执行文件 |
| `app/index.js` | 增量包里也有一份，但启动时执行的是安装包里的那份 |
| 安装包的 `resources/app.hash` | 在 `app.asar` 外，只随安装包更新；入口用它判断安装包是否被覆盖安装 |
| 应用图标、`Info.plist`、NSIS 安装脚本、`.desktop` 文件等 `electron-builder.js` 里的打包配置 | 在 `app.asar` 外面 |
| 引入原生模块（`.node`） | arm64 和 x64 的 `app.asar` 会不同，update.json 每个平台只有一个下载地址 |
| `app/index.js` 用到的依赖（目前只有 `semver`）的不兼容升级 | `app/index.js` 加载的是安装包里的那份 |

## 整体流程

```mermaid
flowchart LR
    subgraph Publish["发布"]
        B["pnpm build:mac 等<br/>生成 dist/update-平台-v版本.zip"] --> U["上传增量包"]
        U --> J["update.json 加一条配置<br/>版本、下载地址、分桶"]
    end
    subgraph Running["客户端运行中"]
        C["拉取 update.json<br/>启动 10s 后，之后每小时"] --> H{"命中？"}
        H -->|是| D["下载、校验<br/>写入 Resource/app-x.y.z.asar 和 version"]
        H -->|否| W["等下次检查"]
    end
    subgraph Next["客户端下次启动"]
        E["app/index.js 读 Resource/version"] --> R["加载增量包里的 app/main/index.js"]
    end
    J -.-> C
    D -.-> E
```

下载完成后，主界面 header 的设置按钮右上角出现小红点，按钮下方自动弹出"新版本(vx)已就绪，重启生效"；设置弹窗顶部出现带升级图标的"重启更新(vx)"按钮，"关于"里显示"新版本 x 已就绪，重启生效"和"立即重启"按钮（见下文"界面提示"）。不重启的话，下次启动时生效。macOS 上关掉窗口应用不会退出，要退出应用（⌘Q）再打开。

## 发布增量包

### 步骤

1. 改代码，把 `package.json` 的 `version` 升到比安装包和已发布的增量版本都高，例如 `0.1.1`。
2. 打包：`pnpm build:mac`、`pnpm build:win`、`pnpm build:linux`。每个平台生成自己的增量包，文件名带平台和版本，例如 `dist/update-mac-v0.1.1.zip`、`update-win-v0.1.1.zip`、`update-linux-v0.1.1.zip`，不会互相覆盖。
3. 把各平台的增量包上传到 https 地址。
4. 在 update.json 里加一条配置，先只对自己开放：`b` 留空，`wl` 填自己的设备 ID（见下文"设备 ID 与分桶"）。
5. 自测通过后逐步放量：`b` 从 `0~9`（1%）改到 `0~99`（10%），再到 `0~999`（全部）。

```mermaid
flowchart TD
    A["升级 package.json 的 version，打包"] --> B["上传各平台的增量包"]
    B --> C["update.json 加一条<br/>on: true，b 留空，wl 填自己的设备 ID"]
    C --> D{"自测通过？"}
    D -->|否| X["这条的 on 改为 false"]
    D -->|是| E["放量：b 改为 0~9，再到 0~99、0~999"]
    E --> F{"有问题？"}
    F -->|是| X
    F -->|否| G["全部放开"]
    X --> Y["修好后用新的版本号重新发布"]
```

update.json 修改后，最多 10 分钟才能拿到新内容（服务端响应头 `cache-control: max-age=600`）。客户端每小时检查一次，所以从改配置到客户端下载完，最长要 1 小时 10 分钟左右，下载后还要等用户重启。

### update.json 格式

```json
{
  "patchs": [
    {
      "on": true,
      "v": "0.1.1",
      "s": "",
      "b": "0~9",
      "bc": 1000,
      "sv": "",
      "ev": "",
      "wl": "",
      "bl": "",
      "uw": "https://…/update-win-v0.1.1.zip",
      "um": "https://…/update-mac-v0.1.1.zip",
      "ul": "https://…/update-linux-v0.1.1.zip"
    }
  ]
}
```

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `on` | boolean | `true` 才生效，其它值都按关闭处理 |
| `v` | string | 增量版本。必须是合法的版本号、高于安装包版本，并且和增量包里 `package.json` 的 `version` 一致，不一致时下载后校验失败 |
| `s` | string | 分桶盐值，可省略。换盐值会重新打散分桶 |
| `b` | string | 命中的桶：`"0~9"` 是 0 到 9 号（含两端），`"5"` 只有 5 号。留空时只有白名单命中 |
| `bc` | number | 桶总数，默认 1000。不是正整数时按 1000 |
| `sv` / `ev` | string | 正在运行的版本（包括增量版本）在 `sv` 到 `ev` 之间（含两端）才命中，留空为不限。写成非法版本号时不命中 |
| `wl` | string | 白名单，逗号分隔的设备 ID。命中时不看分桶，但仍受 `sv` / `ev` 限制 |
| `bl` | string | 黑名单，逗号分隔的设备 ID。优先于白名单 |
| `uw` / `um` / `ul` | string | Windows / macOS / Linux 的增量包（`update-win-v….zip` / `update-mac-v….zip` / `update-linux-v….zip`）地址，必须是 https。当前平台的地址为空时不命中 |

update.json 本身不是 `{ "patchs": [...] }` 的结构时，这次检查直接失败。单条配置里类型不对的字段按空值处理。

### 多条配置

一台设备可能同时命中多条配置，取其中版本最高的一条：

- 命中的就是正在运行的版本：不下载。
- 命中的版本已经下载好、等着下次启动：不重复下载。
- 其它情况：下载这个版本。

正在运行的版本命中时也算数，所以列表里可以同时留着新旧几个版本，不会来回切换。

### 版本号规则

- 同一个 `v` 不要换内容。客户端看到 `version` 文件里已经是这个版本、文件也在，就不会重新下载。修了问题用新的版本号发。
- 下一个安装包的版本号要高于所有已发布的增量版本。否则：
  - 运行增量版本的用户，electron-updater 比较的是增量版本（见下文"版本号"），不会更新到这个安装包；
  - 装了新安装包的用户会丢弃增量包，然后又下载版本更高、但代码更旧的增量包。
- 发了新的安装包之后，旧的增量配置不会再命中这个安装包的用户（`v` 不高于安装包版本），可以留着，也可以删掉。

### 回滚

把出问题的那条 `on` 改为 `false`：

- 还没下载的设备不会再下载。
- 已经在运行它的设备，如果列表里还有命中的较低版本，会下载那个版本，下次启动换回去。那条配置的 `sv` / `ev` 要包含出问题的版本，否则不命中。

没有较低的增量版本可回时（例如第一个增量版本就有问题），已经在运行它的设备会继续运行，只能再发一个修好的、版本号更高的增量包，或者让用户重装安装包。

### 设备 ID 与分桶

设备 ID 是打包版第一次启动时随机生成的 UUID，保存在 `config.json` 的 `deviceId` 里，只在本地计算分桶、比对黑白名单，不上报。查看自己的设备 ID：设置"关于"里的"Client ID"一行（可以选中复制）；日志 `userData/logs/main.log` 里每次启动也有一行 `[patch] running v0.1.0 (base v0.1.0), device <设备 ID>`。

桶号 = md5(设备 ID + 盐值) 的前 8 位十六进制，对桶总数取余。盐值和桶总数不变时，桶号不变，所以 `b` 从 `0~9` 扩大到 `0~99` 时，已经命中的 1% 仍在其中。算某台设备的桶号：

```bash
node -e "const [id, s = '', bc = 1000] = process.argv.slice(1); console.log(parseInt(require('crypto').createHash('md5').update(id + s).digest('hex').slice(0, 8), 16) % Number(bc))" <设备ID> [盐值] [桶总数]
```

## 检查与下载

主进程在 `app.whenReady()` 里调用 `startPatchUpdater()`。开发环境默认不检查（见"调试"）。

```mermaid
sequenceDiagram
    autonumber
    participant M as 主进程 src/main/index.ts
    participant P as src/main/update
    participant S as update.json 服务
    participant Z as 增量包地址
    participant R as userData/Resource
    M->>P: startPatchUpdater()
    P->>R: 删除用不到的 app-*.asar
    Note over P: 启动 10s 后检查，之后每小时一次
    P->>S: GET update.json（不用缓存，15s 超时）
    S-->>P: 配置列表 patchs
    P->>P: 整理配置，取命中的最高版本
    alt 没有命中
        Note over P: 等下次检查
    else 命中的是正在运行的版本
        P->>R: version 不是这个版本时改回来
    else 命中的版本已经下载好
        Note over P: 不重复下载
    else 需要下载
        P->>Z: GET update-平台-v版本.zip（10 分钟超时）
        Z-->>P: zip
        P->>P: 解出 update.asar，校验大小和 CRC32
        P->>P: 校验 package.json 的 version 等于 v，app/main/index.js 存在
        P->>R: 写 app-v.asar.download，改名为 app-v.asar
        P->>R: 写 version（先写 .tmp 再改名）
    end
```

一条配置是否命中：

```mermaid
flowchart TD
    S["一条配置"] --> A{"on 为 true，v 是合法版本号，<br/>当前平台的下载地址不为空？"}
    A -->|否| N["不命中"]
    A -->|是| B{"v 高于安装包版本，<br/>并且不是 .failed 里的版本？"}
    B -->|否| N
    B -->|是| C{"正在运行的版本在 sv 到 ev 之间？"}
    C -->|否| N
    C -->|是| D{"设备 ID 在 bl 里？"}
    D -->|是| N
    D -->|否| E{"设备 ID 在 wl 里？"}
    E -->|是| Y["命中"]
    E -->|否| F{"桶号在 b 的范围内？"}
    F -->|是| Y
    F -->|否| N
```

几点说明：

- 拉取、下载、校验任何一步失败都只写一行 `[patch] check failed: …` 日志，等下次检查重试，不影响使用。
- 同一时间只有一次检查在跑。上一次还在下载时，到点的检查直接跳过。
- 请求走 Electron 的 `net.fetch`，使用系统代理设置，不走设置里的代理（设置里的代理只作用于 YouTube 和统计的分区）。
- 校验 `package.json` 的版本，是因为启动时会按 `version` 文件设置 `app.getVersion()`，两者不一致时关于页显示的版本和实际代码对不上。

## 启动时生效

`app/index.js` 是主进程入口，在其它代码之前执行：

```mermaid
flowchart TD
    A["Electron 加载 app/index.js"] --> B{"已打包？"}
    B -->|否| BASE["加载安装包的 app/main/index.js"]
    B -->|是| C{".install 和这次的<br/>安装包版本 + app.asar 的 SHA-256 一致？"}
    C -->|否，首次启动或重新安装过| C1["写入新的 .install，删除 version<br/>和它指向的增量 asar"] --> BASE
    C -->|是| D{"version 有内容？"}
    D -->|否| BASE
    D -->|是| E{"版本号合法、高于安装包版本，<br/>app-版本.asar 存在？"}
    E -->|否| E1["删除 version"] --> BASE
    E -->|是| F["app.setVersion(增量版本)"] --> G["加载增量包的 app/main/index.js"]
    G --> H{"加载成功？"}
    H -->|是| OK["运行增量版本"]
    H -->|否| I["写 .failed，删除 version"]
    I --> J["app.relaunch()，退出"]
    J -.->|新进程| A
    I -->|删不掉 version| K["版本改回安装包版本"] --> BASE
```

```mermaid
sequenceDiagram
    autonumber
    participant E as Electron
    participant I as app/index.js
    participant R as userData/Resource
    participant P as 增量包 app-v.asar
    participant B as 安装包 app.asar
    E->>I: 加载入口（ESM）
    I->>R: 读 .install、version
    alt 没有可用的增量包
        I->>B: import ./main/index.js
    else 有可用的增量包
        I->>E: app.setVersion(v)
        I->>P: import app/main/index.js
        alt 加载成功
            Note over P: 单实例锁、禁用 GPU 等 ready 前的设置照常执行
        else 加载失败
            I->>R: 写 .failed，删除 version
            I->>E: app.relaunch()，app.exit(0)
            Note over E,B: 新进程没有 version，加载安装包
        end
    end
    Note over E,I: 入口的顶层 await 结束后 Electron 才发出 ready
```

- **重新安装的判断**：打包时 `afterPack` 在安装包的 `resources/app.hash` 写 `app.asar` 的 SHA-256。入口把它和安装包版本一起记在 `.install`（`<版本> <64 个十六进制字符>`）。覆盖安装、electron-updater 全量更新、降级安装会同时替换 `app.asar` 和 `app.hash`，哈希对不上就写入新的 `.install`、删除 `version` 和它指向的增量 asar（含 `.download`），回到新安装包的代码。
- **不再看 ctime**：软件管家或系统只改文件时间时，`app.hash` 和 `.install` 都没变，增量包继续生效。`app.hash` 缺失或不是合法的 SHA-256 时，入口每次启动现算 `app.asar` 的 SHA-256 作为标识（dist 的 4 MB `app.asar` 实测约 10 ms），同样不看 ctime。
- 同版本、`app.asar` 内容相同的覆盖安装不会丢弃增量包：安装包代码没变，增量包仍然适用。`app.hash` 只描述安装包里的 `app.asar`，不随增量包更新。
- **加载失败**：指 `import` 增量包的主进程入口时抛错，例如缺文件、语法错误、顶层代码出错。增量包的代码可能已经执行了一部分（注册了事件），所以重启而不是在同一个进程里接着加载安装包的代码。
- **不检测运行时的问题**：加载成功之后出现的崩溃、白屏不会自动回退，要靠回滚配置处理。

## 界面提示

"已就绪"指 `Resource/version` 指向的不是正在运行的版本，并且对应的 `app-<版本>.asar` 在，下次启动会加载它。

| 位置 | 显示 | 代码 |
| --- | --- | --- |
| 主界面 header | 设置按钮右上角的小红点。收到 `patch:status` 推送（发现新版本）时在设置按钮下方自动弹出"新版本(vx)已就绪，重启生效"和"取消""重启"（popover，点其它位置或按 Esc 关闭，"重启"用主色）；页面加载时读到的已就绪状态只显示小红点，不弹出（修改设置、切换主题会重新加载主页面）；设置打开着时不弹出，打开设置时收起 | `src/render/main/masthead.ts` 的 `initUpdateTip`，样式在 `main.css` |
| 主界面左下角 | 正在运行的版本号 `v<版本>`（`app:info` 的 `version`，运行增量包时是增量版本）。盖在 YouTube 左侧导航上（z-index 2029：高于常驻侧栏 2021、迷你导航 2028，低于展开的导航抽屉 2030），不响应鼠标 | `src/render/main/version.ts` 的 `initVersionLabel`，样式在 `main.css` |
| 设置弹窗顶部 | 增量包已就绪时，标题栏居中显示带升级图标和版本号（vx）的"重启更新(vx)"按钮，所有分组都能看到，点击走 `app:restart`；撤回后消失 | `src/render/settings/App.vue`，样式在 `settings.css` |
| 设置"关于" | 左侧"关于"文字右上角的小红点。顶部 YouTube Desktop 卡片：右侧"检查更新"旁边多一个"立即重启"按钮，左侧版本号下面显示"新版本 x 已就绪，重启生效"。"立即重启"走 `app:restart`（`app.relaunch()` + `app.exit(0)`） | `src/render/settings/App.vue` |

```mermaid
sequenceDiagram
    autonumber
    participant U as src/main/update
    participant M as 主进程 src/main/index.ts
    participant P as 主页面（header、设置"关于"）
    P->>M: 页面加载、设置弹窗挂载：invoke app:patch-status
    M->>U: patchStatus()
    U-->>P: { ready, version? }
    Note over U: 下载完成，或者 version 被改回正在运行的版本
    U->>M: 就绪状态变化
    M-->>P: push patch:status
    P->>P: 显示 / 隐藏小红点、设置顶部按钮和"关于"里的提示，发现新版本时弹出提示
    P->>M: 点"重启更新"或"立即重启"：invoke app:restart
    M->>M: app.relaunch()，app.exit(0)
```

- 主页面每次加载（切换主题、语言、登录状态变化都会重新加载）都会重新读一次状态，所以页面重新加载后按钮还在。

### 更新后的提示

增量更新后第一次启动，主页面底部居中提示"版本已更新到 v<版本>"，显示 4 秒（和缩放提示共用一个元素，`src/render/main/version.ts` 的 `initPatchAppliedTip`）。

- 主进程启动时（`startPatchUpdater` 开头）把正在运行的版本和 electron-store 的 `lastVersion` 比较，再把 `lastVersion` 改成正在运行的版本。判断规则在 `rules.ts` 的 `isJustUpdated`：运行的是安装包时不提示（全量安装、重新安装都走这里）；运行增量包、并且比 `lastVersion` 高，或者没有 `lastVersion` 时提示。没有记录说明带这段代码的增量包是第一次运行，也就是刚从旧版本更新过来。回滚到较低的增量版本不提示。
- 页面通过 `app:patch-applied` 取版本号，主进程只返回一次，之后返回空字符串，所以页面重新加载不会再提示。只在 YouTube 页面上取：启动页很快会被替换，在启动页提示看不到。主窗口隐藏着启动时，等页面可见再提示。
- 开发环境不读写 `lastVersion`：开发时可能和安装版共用 `userData`，写入开发版本号会让安装版误判。
- 判断放在主进程（`src/main/update`），不放在 `app/index.js`，所以这个功能可以随增量包下发。
- 开发环境只在设置了 `YTDC_PATCH_URL` 时显示。开发环境不加载增量包，重启后按钮仍在。

## 本地文件

都在 `userData/Resource` 下。`userData` 在 macOS 是 `~/Library/Application Support/YouTube Desktop`，Windows 是 `%APPDATA%\YouTube Desktop`，Linux 是 `~/.config/YouTube Desktop`。

| 文件 | 写入方 | 内容 |
| --- | --- | --- |
| `version` | `src/main/update` | 下次启动要运行的增量版本 |
| `app-<版本>.asar` | `src/main/update` | 增量包，即那个版本的 `app.asar` |
| `app-<版本>.asar.download` | `src/main/update` | 写入中的增量包，写完改名。中途退出留下的残留在下次启动时删除 |
| `.install` | `app/index.js` | 安装包标识：安装包版本 + `app.asar` 的 SHA-256 |
| `.failed` | `app/index.js` | 最近一次加载失败的增量版本，不再下载 |

安装包自己的 `app.hash` 不在 `userData/Resource`：它在安装包 resources 目录里的 `app.asar` 旁边（macOS 是 `Contents/Resources/app.hash`），由 electron-builder 的 `afterPack` 钩子生成，内容是 `app.asar` 的 SHA-256 加换行。

每次启动后，主进程删掉除"正在运行的"和"`version` 指向的"之外的 `app-*.asar`，最多保留两个。覆盖安装被入口发现时，入口会先删掉 `version` 和它指向的增量包。这个目录里的其它文件不会被删除。

增量包是 `.asar` 文件，Electron 打过补丁的 `fs` 会把它当成目录来读。所以 `app/index.js` 和 `src/main/update` 操作这些文件都用 `original-fs`。

## 版本号

运行增量包时有两个版本号：

| | 取法 | 用途 |
| --- | --- | --- |
| 安装包版本（base） | `app/index.js`：`setVersion` 之前的 `app.getVersion()`；主进程：读 `app.getAppPath()` 下的 `package.json` | 判断增量版本是否高于安装包、重新安装的判断 |
| 正在运行的版本（running） | `app.getVersion()`，`app/index.js` 已经改成增量版本 | 关于页、统计的 `app_version`、electron-updater 的版本比较、`sv` / `ev` 的比较 |

`app.setVersion` 只改当前进程里的值，不写回文件，所以每次启动 `app/index.js` 拿到的都是安装包版本。

## 开发注意事项

- `app/index.js` 由 `src/index.ts` 只去掉类型生成，不打包，只能用 `dependencies` 里的包和 Node / Electron 内置模块，不能 import `src` 下的其它模块。不要在里面引入加载时会注册全局状态的依赖：增量包会再加载一份自己的 `node_modules`，同一个包会加载两次。例如 electron-log 加载时注册 IPC 处理函数，第二份会报 `Attempted to register a second handler for '__ELECTRON_LOG__'`，所以 `app/index.js` 自己往日志文件里追加。
- 增量包里的代码定位自身文件要用 `import.meta.dirname`（现有代码都是这样）。`app.getAppPath()` 指向的仍是安装包的 `app.asar`，用它会读到旧文件。
- `app/index.js` 用 `semver`，它必须留在 `dependencies` 里。
- 改了 `app/index.js` 或上面"必须发安装包"表里的内容，就不能只发增量包。

## 调试

### 开发环境

开发环境默认不检查增量更新。设置 `YTDC_PATCH_URL` 指向一个 update.json 时会检查并下载，可以用 http，方便在本地起一个静态服务：

```bash
YTDC_USER_DATA=/tmp/ytdc-dev YTDC_PATCH_URL=http://127.0.0.1:8765/update.json pnpm dev
```

开发环境下 `app/index.js` 不会加载下载的增量包，只能验证下载流程。

### 打包后

打包版只认 https，并且会真的加载增量包。用独立的数据目录测，不碰自己正在用的数据：

1. 把 `package.json` 的 `version` 临时改成 `0.1.1` 打包，留下 `dist/update-mac-v0.1.1.zip`；改回 `0.1.0` 再打一个目录包：

   ```bash
   CSC_IDENTITY_AUTO_DISCOVERY=false pnpm exec electron-builder --mac dir --arm64 --config.directories.output=/tmp/ytdc-build
   ```

2. 启动一次生成 `.install`，退出：

   ```bash
   "/tmp/ytdc-build/mac-arm64/YouTube Desktop.app/Contents/MacOS/YouTube Desktop" --user-data-dir=/tmp/ytdc-ud
   ```

3. 从 `update-mac-v0.1.1.zip` 里解出 `update.asar`，放到 `/tmp/ytdc-ud/Resource/app-0.1.1.asar`，`version` 文件写 `0.1.1`。
4. 再启动，日志里应有 `[entry] run patch v0.1.1 (base v0.1.0)` 和 `[app] ready v0.1.1`。

下载流程要在打包版里测时，需要把 update.json 和增量包放到 https 地址上，`wl` 填测试数据目录的设备 ID。

### 日志

都在 `userData/logs/main.log`：

| 日志 | 含义 |
| --- | --- |
| `[entry] run patch v0.1.1 (base v0.1.0)` | 这次启动运行增量包 |
| `[entry] app reinstalled, drop patch` | 安装包变了（`app.hash` 和 `.install` 对不上），丢弃增量包 |
| `[entry] patch v… not usable (base v…), drop it` | `version` 指向的增量包不存在或版本不高于安装包 |
| `[entry] patch v… failed to load: …` | 增量包加载失败，接着会重启 |
| `[patch] running v… (base v…), device …` | 每次启动：正在运行的版本、安装包版本、设备 ID |
| `[patch] v… failed to load before, skipped` | `.failed` 里有记录，这个版本不会再下载 |
| `[patch] download v…` → `[patch] v… ready (… bytes), applies on next launch` | 开始下载 → 下载并校验完成 |
| `[patch] keep running v…` | 命中的是正在运行的版本，把 `version` 改回它 |
| `[patch] removed app-….asar` | 启动时清理旧的增量包 |
| `[patch] check failed: …` | 拉取、下载或校验失败，下次检查重试 |

## 已知限制

- 增量包没有签名。CRC32 只能发现传输中的损坏，能改 update.json 或增量包的人就能让客户端执行任意代码，安全性完全取决于这两个地址只走 https、托管账号不被盗用。
- 用户不重启就一直运行旧版本。header 的提示里没有重启按钮，要去设置"关于"里点"立即重启"，或者自己退出再打开。
- 只能回滚到别的增量版本，不能让已经运行增量包的设备回到安装包的代码。
- 加载成功后的运行时问题不会自动回退。
- `.failed` 只记最近一次失败的版本。
