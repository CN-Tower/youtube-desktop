---
name: probe-youtube-layout
description: 后台启动 Tube Desktop，在多个窗口宽度下测量 YouTube 页面的布局（如首页网格每行几张卡片、左侧菜单状态、网格控制器字段），并可在写正式代码前把一段主世界 hook 抢在 YouTube 脚本之前注入，验证改写 YouTube 组件的思路是否可行；也能挡住 YouTube 主脚本，让页面停在加载中的骨架 masthead 阶段再测量。用于调研或验证首页网格、侧栏、masthead 等随宽度变化的布局，排查启动 / 刷新时骨架 header 的让位问题（交通灯、Windows 三键），排查主界面图标（左侧菜单、header、页面里的 yt-icon）不显示、主线程不空闲、首页网格循环重排，以及排查 YouTube 改版后的布局问题。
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
| `--theme <light\|dark>` | 新数据目录写入的主界面主题，默认 `light` |
| `--block <patterns>` | 逗号分隔的 URL 通配符，加载页面前用 CDP `Network.setBlockedURLs` 挡住，页面停在加载中的状态 |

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

## 验证正式实现

正式代码实现之后，不用 `--hook`：先 `pnpm build:vite`，直接 `probe.mjs` 量构建产物。首页列数的 hook 生效时，网格的 `elements-per-row` 和行内 `--ytd-rich-grid-items-per-row` 都等于规则值，`layout` 里每行个数一致、Shorts 栏在行边界，`firstColumnOk` 和 `alignedX` 正常。

想确认 hook 失效时有没有告警，可以临时把 `src/render/main/home-grid.ts` 里判断的方法名改成一个不存在的名字，重新构建后量一次，再 `grep '\[grid\]' <数据目录>/logs/main.log`，最后改回并重新构建。

## 测量加载中的骨架 masthead

YouTube 首屏 HTML 先输出骨架 masthead（`ytd-masthead.shell`，右侧三个灰色占位圆点），正式 header 渲染后移除。正常网速下骨架只存在几百毫秒，截图、轮询都很难抓到。挡住 YouTube 的主脚本，页面会一直停在骨架阶段：

```bash
YTDC_PROXY=<代理地址> YTDC_UI_PLATFORM=win32 node .claude/skills/probe-youtube-layout/probe.mjs \
  --widths 1000,1280 --theme dark \
  --block '*ytmainappweb*/js/*' \
  --measure .claude/skills/probe-youtube-layout/measure-skeleton-masthead.mjs \
  --shots <截图目录>
```

- `YTDC_UI_PLATFORM=win32` 在 mac 上预览 Windows 的注入 UI（三键）；不设时测 mac 的交通灯让位。
- 输出里 `mastheadClass` 要包含 `shell`，否则说明没挡住，量到的是正式 masthead。
- `overflow` 为 `true` 表示骨架比窗口宽；`overlapControls` 为 `true` 表示占位圆点伸进了三键。`iconsRight` 是圆点右边缘，`windowControls` 是三键的矩形。
- 只挡 `/js/`：主脚本 URL 形如 `…/_/ytmainappweb/_/js/k=…`，同一路径下还有 `…/_/ss/…` 样式表。用 `*ytmainappweb*` 会把样式表也挡掉，`ytd-masthead { width: 100% }` 这类规则跟着消失，量出来的布局和真实加载过程不一样。

## 测量首页加载骨架的列数

首页的加载骨架是 YouTube 服务器渲染的（`body > #home-page-skeleton`），不经过 `ytd-rich-grid-renderer` 控制器，列数由 `#home-container-media` 的 container query 固定为 1/2/3/4。它只在主脚本接管前出现，正常网速下很短。挡住主脚本就能停在骨架阶段：

```bash
YTDC_PROXY=<代理地址> node .claude/skills/probe-youtube-layout/probe.mjs \
  --widths 1200,1313,1440,1500,1740 \
  --block '*ytmainappweb*/js/*' \
  --measure .claude/skills/probe-youtube-layout/measure-home-grid-skeleton.mjs \
  --data <数据目录>
```

骨架不依赖观看记录，`--data` 目录不用 `--warm`。

输出里 `skeleton` 为 `true` 才说明停在骨架阶段；`columns` / `firstRow` 是每行几个，`guideWidth` 是骨架菜单占位（240 常驻 / 72 迷你），`columnsVar` 是注入代码写的 `--ytdc-home-columns`，`homeGrid` 为 `false` 表示正式网格还没出现。Tube Desktop 的正式实现（`src/render/shared/css/home-grid.css`）用这个变量覆盖骨架列数；量到 3 列且 `columnsVar` 为空，说明覆盖没生效。

骨架的卡片是 `.rich-grid-media-skeleton`，固定 24 张（8 行 × 3），列数改为 4 / 5 后行数会变，最后一行可能不满。

## 测量首页视频栏目（重大新闻等）

首页的"重大新闻"等模块是 `ytd-browse[page-subtype="home"]` 里的 `ytd-rich-shelf-renderer`（在 `ytd-rich-section-renderer` 里），有自己的一套控制器和列数。用这个测量函数看栏目和顶层网格的列数是否一致：

```bash
YTDC_PROXY=<代理地址> node .claude/skills/probe-youtube-layout/probe.mjs \
  --widths 1000,1200,1313,1440,1500,1740,1800 \
  --measure .claude/skills/probe-youtube-layout/measure-home-shelves.mjs \
  --data <数据目录>
```

输出每行有 `gridColumns`（顶层网格列数）、`gridCardWidth` 和 `shelves` 数组。每个栏目给出 `title`、`isShorts`、`sizing`、`useResponsiveGrid`、`elementsPerRow`、`currentElementsPerRow`、`cardWidth`、`rendered`（收起时渲染的条目数，应等于列数）、`contents`（数据条数）、`expanded`。`isShorts` 的 Shorts 栏每行个数自己按宽度算，不和网格比较；`sizing: "STANDARD"` 的普通视频栏目应和 `gridColumns` 一致，`cardWidth` 应等于 `gridCardWidth`。

栏目收起时只渲染第一行，展开后渲染全部。验证展开：在页面里点 `ytd-rich-shelf-renderer` 里可见的 `ytd-button-renderer.expand-collapse-button`，等 1s，再看 `rendered` 是否变成 `contents`、行内宽度是否仍是新列数。栏目和网格的 `elements-per-row` 属性、行内 `--ytd-rich-grid-items-per-row` 都可以在隔离世界读取，读不到控制器字段时用它们核对。

## 排查图标不显示（主线程不空闲）

YouTube 的图标（`yt-icon`）在实验 `wil_icon_render_when_idle` 下等主线程空闲才画。页面里有什么一直占着主线程（如首页网格反复重排），左侧菜单、header、页面里的图标就一直是空的，用别的窗口盖住再露出来也不会补上。2026-12-25 实测的例子：首页列数 hook 和 YouTube 算出的列数不同时每次都重排两遍，网格高度变化又触发 ResizeObserver，约 120ms 一轮。

```bash
YTDC_PROXY=<代理地址> node .claude/skills/probe-youtube-layout/probe.mjs \
  --widths 1280 --height 808 \
  --measure .claude/skills/probe-youtube-layout/measure-main-idle.mjs \
  --data <数据目录>
```

- `emptyIcons` 是可见但没有 `<svg>` 的图标个数，正常是 0；`emptyIconsWhere` 说明在 `guide` / `masthead` / `page` 哪里。
- `gridCallsIn3s` 是宽度不变时 3s 内 `refreshGridLayout` 的调用次数，正常是 0；几十次就是在循环重排。
- `idleMs` 为 `null` 表示 2s 内 `requestIdleCallback` 没有执行。刚加载完的页面也可能暂时忙，要和前两项一起看。
- 是否复现取决于首页数据：新数据目录往往复现不了。可以把用户的数据目录（不含 `logs`、`downloads`、`components`）复制到临时目录用 `--data` 指过去，用完删掉（里面有登录 Cookie）。`probe.mjs` 会把最后一个宽度写进这个目录的窗口状态，重复测量前把 `config.json` 的 `windowState.main` 改回原来的尺寸。
- 确认是谁占着主线程：用 Playwright 的 `page.context().newCDPSession(page)` 录 4s `Profiler`，按函数汇总 self time。上面的例子里热点是 `get offsetParent`、`getPropertyValue`，调用栈指向 `resizeObserved` → `refreshGridLayout`。

## 已知的坑

- **新数据目录的首页是空的**：未登录且没有观看记录时，YouTube 首页不给推荐，网格里没有卡片。测首页要加 `--warm`，或用 `--data` 复用预热过的目录。
- **测量函数跑在主世界**：Playwright 的 `page.evaluate` 在主世界执行，能读到 `el.polymerController` 等 YouTube 组件字段。正式代码的隔离世界读不到这些字段，只能读 DOM 属性（如网格的 `elements-per-row`）。
- **`ELECTRON_RUN_AS_NODE=1`**：某些 Agent / CI 环境会设置这个变量，Electron 会当 Node 跑，Playwright 报 `Process failed to launch!`，直接启动则报 `does not provide an export named 'app'`。启动前 `unset ELECTRON_RUN_AS_NODE`（或 `env -u ELECTRON_RUN_AS_NODE node …`）。
- **启动后先等窗口状态恢复再 `setSize`**：`--data` 目录里存着上次的窗口尺寸，应用启动后会异步恢复，恢复时可能被屏幕宽度收窄。紧接着 `setSize` 的话第一次测量的宽度可能不是你设的值；启动后等 2s 左右再设宽度，或每次改完宽度重新读 `viewport` 确认。
- **缩放档位**：设置里的 `ZOOM_STEPS` 没有 150%，写 150 会被当成无效值回退 100%。要测更大缩放用 125 / 175 / 200。
- **`loadURL` 可能以 `ERR_ABORTED (-3)` 拒绝**：YouTube 自己发起跳转时出现，脚本已忽略。
- **改尺寸后要等**：网格的 ResizeObserver 有节流，每次 `setSize` 后至少等 1.5s 再测。
- **宽度单位**：`setSize` 用 DIP，测量结果的 `viewport` 是 CSS 像素，缩放 100% 时两者相等。`setSize` 可以超出屏幕宽度。
- **骨架阶段 YouTube 的样式表已经生效**：外链样式表（如 `ytd-masthead { width: 100% }`）在主脚本之前加载，同样作用在骨架 masthead 上。给骨架加内边距时，要同时考虑它的 `position: fixed` 和这些规则。
- **左侧菜单新旧版本在灰度**：2026-12 实测同一个新数据目录每次启动可能拿到不同版本的左侧菜单。新版迷你导航是只有图标的窄栏（`ytd-mini-guide-renderer` 带 `rail`、`no-labels` 属性，每项高 40px），旧版图标下带文字（每项高 76px）。测量结果先记下这两个属性再下结论；要验证某一版就重复启动，直到拿到它。新版展开的抽屉里"我 / 订阅 / 更多"分组标题的 id 也是 `header`，选抽屉 header 时要排除 `ytd-guide-renderer` 里的。
- **左侧菜单阈值**：2026-12 实测窗口 1313px 起 YouTube 自动显示 240px 常驻菜单（`ytd-app[guide-persistent-and-visible]`），1312px 及以下是 72px 迷你导航。YouTube 改版后可能变化，以测量结果为准。
