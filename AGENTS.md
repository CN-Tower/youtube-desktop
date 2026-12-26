# AGENTS.md

YouTube Desktop 是 YouTube 网页的第三方 Electron 桌面客户端。页面内容全部来自 `https://www.youtube.com`，客户端不打包页面代码，只负责窗口编排、通过 preload 注入客户端 UI，以及会话与系统集成。

动手前先读 [docs/architecture.md](docs/architecture.md)，它描述当前实现的结构和每类改动的入口。需求、选型理由和实测结论在 [docs/youtube-desktop.md](docs/youtube-desktop.md)（代码注释里的"方案 x.y""docs x.y"指这份文档的章节）。更新机制见 [docs/updater-patch.md](docs/updater-patch.md)（增量）和 [docs/updater-app.md](docs/updater-app.md)（全量），使用统计见 [docs/ga-analytics.md](docs/ga-analytics.md)。

## 环境与命令

- Node.js `^20.19.0` 或 `>=22.12.0`，pnpm 10（`packageManager: pnpm@10.12.1`）。
- `.npmrc` 设置了 `node-linker=hoisted`，electron-builder 需要扁平的 node_modules 才能收全运行时依赖，不要改。
- 国内网络访问 YouTube 需要代理：`YTDC_PROXY=http://127.0.0.1:7890 pnpm dev`。

| 命令 | 作用 |
| --- | --- |
| `pnpm install` | 安装依赖。Electron 二进制下载慢时设 `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/` |
| `pnpm dev` / `pnpm dev:watch` | 启动开发环境；`dev:watch` 在主进程代码变更后自动重启 |
| `pnpm typecheck` | `tsc` 检查主进程（tsconfig.node.json），`vue-tsc` 检查 preload 和页面（tsconfig.web.json） |
| `pnpm test` | Playwright Test 跑 `tests/unit/` 下的单元测试，不启动 Electron。单个文件：`pnpm test tests/unit/urls.spec.ts` |
| `pnpm build:vite` | electron-vite 构建到 `app/` |
| `pnpm build` / `build:mac` / `build:win` / `build:linux` | 构建并用 electron-builder 打包到 `dist/` |

每次改动后至少跑 `pnpm typecheck` 和 `pnpm test`，两者都应通过。

## 目录与分层

```text
src/index.ts  主进程入口，构建时只去掉类型生成 app/index.js，决定加载安装包还是增量包
src/main/     主进程：窗口与视图、导航分流、IPC 校验、会话、设置、更新
src/preload/  每个入口只组装 jsb，再调用 startXxxPage
src/render/   注入 YouTube 页面的代码（DOM 适配、注入 UI）和 Vue 设置 modal
src/shared/   主进程和页面共用的纯 TS：IPC 契约、URL 分类、设置结构、i18n
resources/    本地页面：启动页 / 网络错误页、加载图、内置浏览器壳页
tests/unit/   src/shared 的单元测试
```

依赖方向只能是 `main → shared`、`preload → render → shared`：

- `src/render` 不 import `electron`，只通过 `render/shared/jsb.ts` 的 `Jsb` 接口和主进程通信。
- `src/preload` 保持最薄，只放入口和 `jsb.ts`。它是安全边界，新逻辑写进 `src/render`。
- 主进程不读 YouTube DOM。YouTube 的选择器、样式覆盖、事件 hook 都放在 `src/render/`。
- `src/shared` 只做纯计算，不依赖 Electron 和 DOM，新的可测试逻辑优先放这里并补单元测试。

## 必须遵守的约束

**构建**（详见 `electron.vite.config.ts` 的注释）

- 主进程必须是 ESM（electron-store 12 只提供 ESM）。
- preload 必须打成 CJS 单文件：sandbox 下 preload 不能用 ESM，也不能 `require` 本地文件。新增 preload 入口要加到 preload 的 `input` 里。
- 主进程静态资源放 `src/main/assets`，构建时原样复制。不要用 `?asset` 导入，带 hash 的文件名会让 macOS 托盘图标的 `Template` 后缀和 `@2x` 失效。
- `app/` 下除了 `app/README.md` 都是构建输出，不要手改，也不要提交。`app/README.md` 是随安装包分发的用户说明，直接在仓库里维护。
- `src/index.ts` 和 Electron 版本的改动无法通过增量更新推给已安装用户（全量更新还没配 `publish`）。改这两处之前先读 [docs/updater-patch.md](docs/updater-patch.md)。
- Electron 版本锁定为 `45.6.1`，不要顺手升级。
- 视频下载依赖 Electron 的 `runAsNode` fuse：yt-dlp 的 JS 运行时就是客户端自己的可执行文件加 `ELECTRON_RUN_AS_NODE=1`（`src/main/download/runtime.ts`）。`electron-builder.js` 有意没有配置 fuses，不要关闭 `runAsNode`，关了下载会失效。
- `protocol.registerSchemesAsPrivileged` 整个应用只能调用一次，在 `src/main/index.ts` 顶层（app ready 之前）。新增自定义协议要加到这同一个调用里，不要另起一次调用。

**安全**（远程页面不可信）

- 承载远程页面的 webContents 一律 `contextIsolation`、`sandbox`、`nodeIntegration: false`，由 `src/main/windows/web-preferences.ts` 按角色生成，不要绕开。
- 不向页面主世界暴露任何对象。主世界 hook 只能 `postMessage`，隔离世界要校验 `source`、`origin` 和 token。
- IPC 通道、载荷类型、允许的调用方角色都在 `src/shared/ipc.ts` 声明，handler 在 `src/main/index.ts` 的 `registerIpc()` 里注册。载荷里带 URL 的，主进程必须用 `classify()` 再判断一次，不能直接用页面给的地址。
- URL 路由只用 `src/shared/urls.ts` 的 `classify()`。打开外部地址只走 `nav-guard.ts` 的 `openExternal`（只允许 `https:`、`http:`、`mailto:`）。
- 会话权限只放行全屏、剪贴板写入、DRM，不要新增。
- 下载组件（yt-dlp、FFmpeg）由客户端直接从上游下载：GitHub 的 `yt-dlp/yt-dlp`、`yt-dlp/FFmpeg-Builds`（Windows 的 FFmpeg）和 `ffmpeg.martin-riedl.de`（macOS、Linux 的 FFmpeg）。不经过我们自己的服务器，不验签名，只按上游同一处发布的 SHA-256 校验文件比对；重定向地址要通过 `src/shared/components.ts` 的解析函数校验。来源表集中在 `src/shared/components.ts`，不要在别处写死下载地址。设计和取舍见 [docs/components.md](docs/components.md)。
- `ytdc-media` 协议的处理函数只注册在播放页分区（`src/main/download/media-protocol.ts`），不要注册到主分区：主页面、内置浏览器、登录窗口里请求 `ytdc-media://` 必须直接失败。访问权限只靠绑定 webContents 的令牌。
- 下载功能的页面拿不到文件路径：播放、打开、在文件夹中显示、删除都只传记录 ID，路径在主进程里查；保存位置只能通过 `download:choose-dir` 的原生对话框修改，`settings:set` 拒绝 `download.dir`。
- 日志不能记录 Cookie、账号信息和完整请求头，地址只记录路径或 origin。

**页面注入**

- YouTube 的 CSP 要求 Trusted Types，注入代码不能用 `innerHTML` / `DOMParser`，用 `src/render/shared/dom.ts` 的工具创建节点。设置 modal 用 Vue，挂在 closed Shadow DOM 里。
- 注入的类名、ID、CSS 变量统一用 `ytdc-` 前缀，避免和 YouTube 的 `ytd-` 冲突。
- 保留 Electron 默认 UA，不要伪装成 Chrome（伪装后约 45 秒断流）。

**品牌**：产品名是 `YouTube Desktop`，用户可见的地方要说明与 YouTube、Google 没有关联。

## 常见改动的入口

| 改动 | 要改的地方 |
| --- | --- |
| 新增 IPC 通道 | `src/shared/ipc.ts` 加通道类型，并在 `SEND_ROLES` / `INVOKE_ROLES` 写允许的角色（漏写会编译失败）→ `src/main/index.ts` 的 `registerIpc()` 注册 → 页面侧用 `jsb.send` / `jsb.invoke` / `jsb.on` |
| 新增设置项 | `src/shared/settings.ts` 的 `Settings`、`DEFAULT_SETTINGS`、`SettingsPatch`、`normalizeSettings`、`applySettingsPatch`；字段语义变化时提升 `version`，在 `src/main/settings.ts` 写迁移 → `tests/unit/settings.spec.ts` 补用例 → `src/render/settings/App.vue` 加界面 → 三份词表加文案 → 需要立即生效的在 `index.ts` 的 `settings().onChange` 里联动 |
| 新增或修改文案 | `src/shared/i18n/` 下的 `zh.json`、`zh-TW.json`、`en.json` 三份都要改。`zh.json` 是 key 的来源，`tests/unit/i18n.spec.ts` 会检查三份的 key 和 `{占位符}` 一致 |
| 适配 YouTube 改版 | 先看日志里的 `[nav] fallback … hit` 和 `[page:*]` 告警定位失效点；选择器改 `src/render/shared/selectors.ts`，布局改 `src/render/shared/css/*.css`，站内跳转识别改 `src/render/shared/main-world-hook.ts`，URL 规则改 `src/shared/urls.ts` 并补 `tests/unit/urls.spec.ts` |
| 新增承载页面 | 见 architecture.md 13.4：`Role` 加角色、新增 preload 入口、`registerContents`、远程页面挂 `attachNavGuard` |
| 平台差异 | 平台判断集中在 `src/main/env.ts`（`IS_MAC`、`IS_WIN`、`UI_PLATFORM`），页面侧用 `jsb.platform` 分支 |
| 下载组件的版本和来源 | yt-dlp 由客户端自动跟随 GitHub 的最新正式版，不用发版；FFmpeg 只在首次安装和"重新安装"时下载。换下载来源、平台或 zip 里的可执行文件名，改 `src/shared/components.ts` 的来源表并补 `tests/unit/components.spec.ts`，见 [docs/components.md](docs/components.md) |
| 适配 yt-dlp 输出 / 错误措辞 | `src/shared/download.ts` 的 `parseLine`（进度和结果行）、`classifyError`（错误码规则）、`buildArgs`（参数），用真实输出补 `tests/unit/download.spec.ts` 的样例 |

## 在真实应用里验证

单元测试只覆盖 `src/shared`。涉及窗口、注入 UI、导航的改动，需要启动应用确认。以下环境变量只在未打包时生效：

| 变量 | 作用 |
| --- | --- |
| `YTDC_PROXY=<url>` | 临时代理，不写入配置 |
| `YTDC_USER_DATA=<dir>` | 独立数据目录，可以和正在使用的实例并行运行，避免污染用户数据 |
| `YTDC_INACTIVE=1` | 窗口不抢前台、全部静音、被遮挡时不停止渲染，适合后台自动化 |
| `YTDC_DEBUG_PORT=<port>` | 打开 Chromium 远程调试端口（只监听 127.0.0.1） |
| `YTDC_UI_PLATFORM=win32` | 在 Mac 上预览 Windows 的注入 UI |

自动化驱动应用的做法：先 `pnpm build:vite`，再用 Playwright 的 `_electron.launch({ args: ['.'], env: { ...process.env, YTDC_INACTIVE: '1', YTDC_USER_DATA: <临时目录> } })` 启动，在临时目录预写 `config.json` 指定设置（如代理、窗口模式）。仓库里的 `.tmp-theater-inspect.mjs` 是一个完整示例。脚本和截图放到 `/tmp` 之类的临时目录，用完删掉。

下载功能的验证（组件安装、下载、暂停 / 继续 / 取消、主界面下载按钮和下载管理 modal、本地播放、`ytdc-media` 访问控制）用 `verify-download` skill，组件按真实上游安装（走 `YTDC_PROXY`）。跑之前在设置里把 `download.dir` 指到临时目录，不要写进用户的下载目录。

应用日志在 `userData/logs/main.log`（macOS 默认是 `~/Library/Application Support/YouTube Desktop/logs/main.log`，用了 `YTDC_USER_DATA` 时在该目录下）。

目前只在 macOS 上实测过。Windows、Linux 相关的改动要在结果里说明未实测。

## 沉淀 Skills

实现需求、排查问题时用到的、验证有效的方法、工具和经验，要封装成 skill 放进仓库，方便其他研发和 Agent 复用。

- 位置：`.claude/skills/<skill-name>/SKILL.md`，Claude Code 会自动发现。skill 名用英文短横线命名，如 `locate-youtube-breakage`。
- `.agents/skills` 是指向 `../.claude/skills` 的目录软链，供其他 Agent 读取，新建、删除 skill 不用单独处理。skill 只在 `.claude/skills/` 下增删改，不要把 `.agents/skills` 换成真实目录。
- 适合封装的内容：会反复用到的排查步骤（如从 main.log 定位 YouTube 改版的失效点）、驱动真实应用验证的脚本（如 `.tmp-theater-inspect.mjs` 这类 Playwright 启动方式）、绕开 Electron / Chromium / YouTube 行为的经验和判断依据。一次性操作，以及代码、文档里已经写清楚的内容，不需要封装。
- `SKILL.md` 开头的 frontmatter 写 `name` 和 `description`。`description` 说清楚它做什么、在什么场景下用，Agent 靠它判断要不要加载。正文写前提、步骤、怎么确认结果、已知的坑。配套脚本放在同一目录，用相对路径引用，不要依赖 `/tmp` 里的临时文件。
- 新建前先看 `.claude/skills/` 下有没有覆盖同一场景的 skill，有就更新，不要重复建。发现已有 skill 的步骤失效（如 YouTube 改版、依赖升级），要修正或删除。
- skill 里不能写 Cookie、账号、Token、代理的账号密码和本机私有路径，用环境变量或占位符代替。
- 新建或更新了 skill，要在结果里说明。

## 代码风格

- 2 空格缩进、LF、UTF-8、行尾无空格、文件末尾留空行（`.editorconfig`）。
- TS / Vue 代码用单引号、不写分号，行宽较宽（单行 120~140 字符很常见）。仓库没有 Prettier 配置，不要整文件重新格式化，只格式化自己改的行。`electron-builder.js` 用双引号加分号，改它时跟随该文件的写法。
- TypeScript 开启了 `strict`、`noUnusedLocals`、`noUnusedParameters`、`verbatimModuleSyntax`：纯类型导入写 `import type`，JSON 导入写 `with { type: 'json' }`。
- 注释用中文，重点写"为什么"，尤其是绕开 Electron / Chromium / YouTube 行为的地方，并标注对应的方案章节。
- 日志用 `[模块] 描述` 的前缀格式（如 `[nav]`、`[player]`、`[ipc]`），便于在 main.log 里检索。

## 文档与提交

- 一般文档（架构、需求、更新机制、发布说明等）放在 `docs/` 下。
- 技术方案以 Markdown 文档放在 `specs/` 下，文件名以 `YYYY-MM-DD-` 日期前缀加英文短横线命名，如 `specs/2026-12-17-download-videos.md`。方案里尽量配图辅助理解：有 UI 实现的画线框草图（` ```text ` 代码块），并按需补模块图、流程图、时序图（Mermaid），写法参考已有方案。
- 按技术方案实现功能后，改动说明和改动清单写到 `specs/` 下同名加 `_changes` 后缀的文件，如 `specs/2026-12-17-download-videos_changes.md`。
- 没有关联技术方案的代码改动，改动说明写到 `changes/` 下，文件名为 `YYYY-MM-DD-<改动名>.md`，改动名用英文短横线命名，如 `changes/2026-12-25-main-window-icons.md`。内容和 `_changes` 文件一样，写改动说明和改动清单。
- 新增功能和 Bug 修复要更新 `CHANGELOG.md`。
- `CHANGELOG.md` 按 `package.json` 的 `version` 填版本标题（如 `## v1.0.5`），不放“未发布”小节；当前改动记在当前版本下。补写旧版本时按实际发布的版本分到各自的标题（如 `## v1.0.3`、`## v1.0.4`、`## v1.0.5`），可对照 git tag 和 `docs/release-notes.md`。
- 更新 `docs/release-notes.md` 的版本发布说明时，同时更新三份 README「下载安装」里的下载表格，填上该版本的安装包下载链接（以 `docs/release-notes.md` 中该版本的下载链接表为准）。
- 改动了结构、流程、IPC 契约或安全措施时，同步更新 `docs/architecture.md` 对应章节。
- 用户可见的功能变化要同步三份 README：`README.md`（简体）、`README_zh-tw.md`（繁体）、`README_en-us.md`（英文），必要时也更新 `app/README.md`。
- 提交信息沿用 `feat:` / `fix:` / `chore:` 前缀加简短描述。
- 不要提交 `app/`（`app/README.md` 除外）、`dist/`、`test-results/` 等构建与测试产物。
