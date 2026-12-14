---
name: probe-youtube-layout
description: 后台启动 Tube Desktop，在多个窗口宽度下测量 YouTube 页面的布局（如首页网格每行几张卡片、左侧菜单状态、网格控制器字段），并可在写正式代码前把一段主世界 hook 抢在 YouTube 脚本之前注入，验证改写 YouTube 组件的思路是否可行。用于调研或验证首页网格、侧栏、masthead 等随宽度变化的布局，以及排查 YouTube 改版后的布局问题。
---

# 测量 YouTube 页面布局

## 前提

- 先 `pnpm build:vite`，脚本启动的是 `app/` 下的构建产物。
- 国内网络设 `YTDC_PROXY=<代理地址>`，脚本把环境变量原样传给应用，代理不写进配置。
- `playwright` 是仓库的开发依赖，脚本从仓库的 `node_modules` 加载。

## 用法

在仓库根目录执行：

```bash
YTDC_PROXY=<代理地址> node .claude/skills/probe-youtube-layout/probe.mjs \
  --widths 1000,1199,1200,1312,1313,1500,1800 --warm
```

| 参数 | 作用 |
| --- | --- |
| `--url` | 要测的页面，默认首页 |
| `--widths` | 逗号分隔的窗口宽度（DIP），依次 `setSize` 后测量 |
| `--height` | 窗口高度，默认 900 |
| `--measure <file>` | 测量函数模块，导出 `measure()`，默认同目录的 `measure-home-grid.mjs` |
| `--hook <file>` | 会话 preload 文件（绝对或相对路径），在页面脚本之前执行，用来预先验证主世界 hook |
| `--warm` | 先用隐藏窗口看几个视频，生成观看记录（约 1 分钟） |
| `--zoom <percent>` | 写入配置的缩放比例，必须是设置里的档位（如 125） |
| `--shots <dir>` | 每个宽度截一张图 |
| `--data <dir>` | 指定数据目录并保留，下次可以跳过 `--warm`；不指定时用临时目录，结束后删除 |

每个宽度输出一行 JSON。默认的测量函数给出：`guide`（`persistent` / `mini`）、`elementsPerRow`、`layout`（行序列，如 `v5 s1 v5`，v 是视频行、s 是栏目行）、`cardWidth`、`rowsFull`、`firstColumnOk`、`alignedX`、`controller`（网格控制器的 `containerWidth`、`itemWidth`、`typographyBump`、`sizing`）。

## 预先验证主世界 hook

`--hook` 指向的文件作为会话 preload 注册，脚本随后重新加载页面，hook 在 YouTube 脚本之前执行，时机和正式代码里 preload 顶层的 `jsb.executeInMainWorld` 一致。写法：

```js
const { webFrame } = require('electron')
webFrame.executeJavaScript(`(() => {
  if (location.hostname !== 'www.youtube.com') return
  // 这里写要验证的主世界代码；可以把调试信息挂在 window 上，测量函数里读出来
})()`)
```

验证完把逻辑搬进 `src/render/`，用 `jsb.executeInMainWorld` 注入，不要保留会话 preload。

## 已知的坑

- **新数据目录的首页是空的**：未登录且没有观看记录时，YouTube 首页不给推荐，网格里没有卡片。测首页要加 `--warm`，或用 `--data` 复用预热过的目录。
- **测量函数跑在主世界**：Playwright 的 `page.evaluate` 在主世界执行，能读到 `el.polymerController` 等 YouTube 组件字段。正式代码的隔离世界读不到这些字段，只能读 DOM 属性（如网格的 `elements-per-row`）。
- **`loadURL` 可能以 `ERR_ABORTED (-3)` 拒绝**：YouTube 自己发起跳转时出现，脚本已忽略。
- **改尺寸后要等**：网格的 ResizeObserver 有节流，每次 `setSize` 后至少等 1.5s 再测。
- **宽度单位**：`setSize` 用 DIP，测量结果的 `viewport` 是 CSS 像素，缩放 100% 时两者相等。`setSize` 可以超出屏幕宽度。
- **左侧菜单阈值**：2026-12 实测窗口 1313px 起 YouTube 自动显示 240px 常驻菜单（`ytd-app[guide-persistent-and-visible]`），1312px 及以下是 72px 迷你导航。YouTube 改版后可能变化，以测量结果为准。
