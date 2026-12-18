---
name: verify-offline-settings
description: 用不可达端口 / 只接受连接不响应的代理模拟无网，启动真实 Electron 应用，验证启动页和网络错误页上切换主题、语言是否立即生效、设置 modal 是否重新打开。用于修改离线页面（resources/offline.html、src/render/main/offline.ts）、主题 / 语言的同步通道（app:main-theme、app:language）、reloadMain / reloadMainForSettings 之后回归。
---

# 验证无网时的主题 / 语言切换

## 前提

- 先 `pnpm build:vite`，脚本启动 `app/` 下的构建产物。
- `playwright` 是仓库的开发依赖，脚本从仓库的 `node_modules` 加载。
- 环境里有 `ELECTRON_RUN_AS_NODE=1` 时脚本会自己删掉（否则 Electron 被当 Node 跑）；`YTDC_PROXY` 也会删掉（它会覆盖配置里的代理，影响无网场景）。
- 只使用临时数据目录（`YTDC_USER_DATA`），不碰正在使用的实例和用户数据。

## 用法

在仓库根目录执行（三个场景共约 35~40s，黑洞代理场景要等两次 20s 超时）：

```bash
node .claude/skills/verify-offline-settings/run.mjs
node .claude/skills/verify-offline-settings/run.mjs --only fast   # 只跑某个场景：fast / hang / boot
node .claude/skills/verify-offline-settings/run.mjs --keep        # 保留临时数据目录（含 logs/main.log）
```

| 场景 | 网络模拟 | 检查 |
| --- | --- | --- |
| `fast` | 代理指向 `127.0.0.1:1`（连接被拒，快速失败） | 错误页快速出现；切深色 / 浅色 / 英文在 2.5s 内生效；重载后设置 modal 仍打开；错误页查询参数（`code=`、`url=`）保留 |
| `hang` | 本地 TCP 服务只接受连接、不响应（docs 17.4 里最常见的无网表现：启动页等 20s 超时） | 20s 后显示 `code=TIMEOUT` 错误页；再切主题 / 语言在 2.5s 内生效（修复前要再等 20s，主题还一直是旧值）；错误页查询参数保留 |
| `boot` | 本地 TCP 服务接受连接后 2.5s 断开：留出启动页窗口 | 停在启动页时切主题 / 语言：会重新发起 targetUrl 请求（连接数增加），随后错误页为深色 + 英文，总耗时约 3~4s 而不是 20s+ |

输出每项一行 `PASS` / `FAIL`，有未通过项时退出码为 1。主进程日志在临时数据目录的 `logs/main.log`，可看到
`[net] main frame load failed (...)…showing offline page`、`[theme] PREF updated to dark`、`[session] language: en`。

## 手工驱动时的要点

- 设置 modal 在 closed Shadow DOM 里，`page.evaluate` 拿不到里面的控件。有两种办法：
  - 未打包时主进程有 `globalThis.__ytdcSetSettings(patch)`（和 `settings:set` 同一条保存路径，含主题 / 语言的联动），用 `app.evaluate(() => globalThis.__ytdcSetSettings({ mainTheme: 'dark' }))` 调用；
  - 要验证真实控件（比如语言下拉的 change 事件），用 CDP：`page.context().newCDPSession(page)` → `Runtime.evaluate` 取 `document.getElementById('ytdc-settings-host')` → `DOM.describeNode({ objectId })` 的 `shadowRoots[0]` → `DOM.resolveNode({ backendNodeId })` → `Runtime.callFunctionOn` 在 shadow root 上查询 / 点击。用 `webContents.send('settings:open', { tab })` 可以直接打开设置 modal。
- 页面状态用主进程 `browserWindow.webContents.executeJavaScript(...)` 读（`document.documentElement.hasAttribute('dark')`、`document.documentElement.lang`、`document.title`、`#ytdc-settings-host` 的 `style.display`）。
- 验证主题时同时看 `html[dark]` 和 `<html lang>`、`document.title`（错误页标题会跟着语言变）；窗口底色可用截图或 `BrowserWindow.getBackgroundColor()`。

## 已知的坑

- **导航挂起时不要 evaluate 页面**：停在启动页等 YouTube 响应期间（导航 pending），`page.evaluate` / `webContents.executeJavaScript` 实测会一直挂到 20s 超时导航结束才返回。此时只读 `wc.getURL()`（仍是 `offline.html?state=loading`）或用截图判断；等错误页出现后再 evaluate。
- **要区分两种“无网”**：代理端口不存在是快速失败（`ERR_PROXY_CONNECTION_FAILED`，约 0.5s 出错误页）；只接受连接不响应的代理才是文档里的无网场景（启动页 20s 超时，`code=TIMEOUT`）。只测快速失败会漏掉“设置变化重新请求 targetUrl 又挂 20s”的问题。
- **主题 / 语言不能用 `additionalArguments` 初始化本地页面**：它是窗口创建时的固定值，页面重新加载（同一个 webContents）后还是旧值。本地页面靠 preload 的同步通道 `app:main-theme`（主题）和 `app:language`（语言）在每次加载时读取；浏览器壳页的 `app:main-theme` 返回播放窗口主题（`role === 'browser'`）。
- **设置变化刷新主页面的两个函数**：`reloadMain()` 会重新请求 `targetUrl`（刷新按钮、代理变更用）；`reloadMainForSettings()` 在错误页上直接 reload 本地错误页、在启动页上重新加载启动页后再请求 `targetUrl`（主题、语言、广告屏蔽变化用）。改离线设置行为时别把前者换回后者。
- **`__ytdcSetSettings` 只在未打包时存在**：`electron.launch({ args: ['.'] })` 启动 `app/` 构建产物时 `IS_DEV` 为真；打出来的安装包没有这个入口。
- **不要用默认数据目录**：先确认没有同名窗口 / 单实例锁干扰；`YTDC_USER_DATA` 指向临时目录即可并行运行。
