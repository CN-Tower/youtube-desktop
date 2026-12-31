---
name: verify-patch-update-tip
description: 后台启动 YouTube Desktop，不用真的发布增量包，就把增量更新做成"已就绪"状态，并从主进程模拟推送 patch:status（发现新版本、换版本、撤回），验证主界面的更新提示：设置按钮右上角的小红点、按钮下方自动弹出的"新版本(vx)已就绪，重启生效"popover（定位、文案、点外部关闭、打开设置时收起、设置打开着时不弹、"重启"按钮主色）、设置弹窗顶部居中空心主色带升级图标的"重启更新(vx)"按钮（位置、版本号、空心主色样式、显示、撤回后消失）、设置弹窗"关于"旁的小红点，并在浅色 / 深色主题下截图。用于修改 src/render/main/masthead.ts 的 initUpdateTip、main.css 的更新提示样式、设置"关于"的更新提示之后回归。
---

# 验证增量更新提示

## 前提

- 先 `pnpm build:vite`，脚本启动的是 `app/` 下的构建产物。
- 国内网络设 `YTDC_PROXY=<代理地址>`，脚本等 YouTube 的 masthead 出现后才开始验证。
- 某些 Agent / CI 环境设置了 `ELECTRON_RUN_AS_NODE=1`，先 `unset ELECTRON_RUN_AS_NODE`。

## 用法

在仓库根目录执行：

```bash
YTDC_PROXY=<代理地址> node .claude/skills/verify-patch-update-tip/run.mjs --shots <截图目录>
YTDC_PROXY=<代理地址> node .claude/skills/verify-patch-update-tip/run.mjs --theme dark --shots <截图目录>
```

| 参数 | 作用 |
| --- | --- |
| `--theme <light\|dark>` | 主界面主题，默认 `light` |
| `--shots <dir>` | 截图目录，文件名带主题前缀：`1-loaded`（header）、`2-popover`（弹出提示）、`3-settings-general`（顶部"重启更新"按钮）、`4-settings-about`（"关于"小红点，卡片右侧的"检查更新""立即重启"）、`4b-settings-about-two-status`（卡片里两行状态）、`4c-settings-about-narrow`（800px 宽窗口）、`5-settings-about-cleared`（撤回后，顶部按钮消失） |
| `--repo <dir>` | 仓库根目录，默认当前目录 |

每项输出一行 `PASS` / `FAIL`（带测量值），有未通过项时退出码为 1。数据目录用临时目录，结束后删除。

## 怎么做到"已就绪"

`src/main/update/index.ts` 的 `readyVersion()`：`Resource/version` 指向的不是正在运行的版本，并且 `Resource/app-<版本>.asar` 在，就是已就绪。脚本在临时数据目录里写 `Resource/version = 9.9.9` 和一个空的 `app-9.9.9.asar`（只检查文件存在）。

开发环境（未打包）默认不启用增量更新，要设 `YTDC_PATCH_URL`。脚本把它指向 `http://127.0.0.1:9/update.json`，检查请求失败只打一条 `[patch] check failed` 告警，预置的就绪状态不受影响；开发环境 `app/index.js` 不加载增量包，所以不会真的去跑这个空文件。

启动时主进程把已就绪版本记为"已推送"，不会推 `patch:status`，页面加载时只通过 `app:patch-status` 读到就绪状态。这正好用来验证"加载时只显示小红点、不弹出"。

## 怎么模拟"发现新版本"

主进程的推送就是 `webContents.send(channel, payload)`（`src/main/ipc-router.ts` 的 `push`），脚本用 Playwright 在主进程里直接发：

```js
const mainWin = await app.browserWindow(main)
await mainWin.evaluate((bw, s) => bw.webContents.send('patch:status', s), { ready: true, version: '9.9.10' })
```

`{ ready: false }` 模拟撤回。打开设置的指定分组同理推 `settings:open`（`{ tab: 'about' }`）。

## 已知的坑

- 设置 modal 在 closed Shadow DOM 里，`page.evaluate` 和 locator 都读不到里面的节点；脚本用 CDP 的 `DOM.getDocument`（`pierce: true`）检查顶部"重启更新"按钮的文案、升级图标 path 和撤回后的消失，截图也能看到按钮。
- popover 在顶层渲染，设置 modal 是 `z-index` 很高的普通 fixed 元素，popover 会盖在 modal 上面，所以设置打开着时不能弹出提示（脚本第 5 步覆盖）。
- 设置弹窗每次打开都会重新读 `app:patch-status`，只推 `{ ready: false }` 的话，再打开设置时又读到预置的就绪状态。模拟撤回前要先删掉预置的 `app-9.9.9.asar`（脚本第 6 步）。
- 设置按钮上的小红点是 `::after`，用 `getComputedStyle(btn, '::after')` 判断是否存在。
