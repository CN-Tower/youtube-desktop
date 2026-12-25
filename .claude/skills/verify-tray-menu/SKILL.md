---
name: verify-tray-menu
description: 后台启动 YouTube Desktop，不弹出真的原生菜单就取到托盘菜单并点击其中的项：检查菜单项顺序和简体 / 英文 / 繁体文案（切换语言后跟随），“数据目录”“日志目录”打开的路径，“刷新”是否把藏在托盘里的主窗口显示出来并重新加载主界面，“重启客户端”是否调用 relaunch + exit(0)。方法是用 `-r` 在主进程入口之前预加载一个 hook，截获 Tray 实例和菜单、给 shell.openPath / app.relaunch / app.exit 打桩，也适用于验证其它拿不到实例的主进程对象。用于修改 src/main/tray.ts、托盘相关文案或 index.ts 里的 openAppFolder / restartApp 之后回归。
---

# 验证托盘菜单

## 前提

- 先 `pnpm build:vite`，脚本启动的是 `app/` 下的构建产物。
- 国内网络设 `YTDC_PROXY=<代理地址>`。不设也能跑：主界面停在本地网络错误页，“刷新”走 `reloadMain` 重新请求 YouTube 的分支。
- 某些 Agent / CI 环境设置了 `ELECTRON_RUN_AS_NODE=1`，脚本会从子进程环境里去掉。

## 用法

在仓库根目录执行：

```bash
YTDC_PROXY=<代理地址> node .claude/skills/verify-tray-menu/run.mjs
```

| 参数 | 作用 |
| --- | --- |
| `--repo <dir>` | 仓库根目录，默认是脚本往上三级 |
| `--keep` | 保留临时数据目录（看 main.log） |

每项输出一行 `PASS` / `FAIL`（带实测值），有未通过项时退出码为 1。数据目录用临时目录（`YTDC_USER_DATA`），结束后删除；`YTDC_INACTIVE=1`，窗口不抢前台。菜单项改了顺序或文案，先改 `run.mjs` 里的 `EXPECTED`。

## 怎么拿到托盘和菜单

Electron 没有列出 Tray 实例的 API，`app.evaluate` 又只拿得到 `electron` 模块，所以在创建之前就要打桩：

- Playwright 启动 Electron 时把自己的 `-r loader.js` 放在参数最前面（延迟 `ready`，等它连上再放行）。在 `args` 里再加 `-r hook.cjs`，这个文件同样在主进程入口之前执行。不要改成启动后再 `app.evaluate` 打桩：托盘在 `whenReady` 之后创建，和 Playwright 放行 `ready` 之间是竞争关系。
- `hook.cjs` 改的是 `Tray.prototype`：`tray.ts` 创建后立刻 `setToolTip`，在那里记下实例；`popUpContextMenu` 改成只记录菜单、不弹出（不占用屏幕）；`setContextMenu` 照常设置并记录。状态在主进程的 `globalThis.__trayProbe`。
- 主进程是 ESM，`import { shell } from 'electron'` 拿到的和 `require('electron').shell` 是同一个对象，所以给 `shell.openPath`、`app.relaunch`、`app.exit` 打桩对主进程生效。打桩之后不会弹出 Finder 窗口，也不会真的重启出一个脱离 Playwright、带着 `--inspect` 参数的进程。
- 取菜单：macOS 的菜单在右键时生成，脚本对实例 `emit('right-click')`；Windows / Linux 取最后一次 `setContextMenu` 的菜单（切换语言时 `refreshTray` 会重新设置）。点击用 `menu.items.find(...).click()`。

## 已知的坑

- 重启只验证了没有下载进行中的情况。有下载时 `restartApp` 先走 `downloads.confirmExit()` 弹确认框，要验证这一支用 `verify-download` 先开始一个下载。
- `__ytdcSetSettings` 只在未打包（`IS_DEV`）时挂到 `globalThis`，切换语言依赖它。
- 只在 macOS 上跑过。Windows / Linux 上取菜单的分支按代码推断应该可用，未实测。
