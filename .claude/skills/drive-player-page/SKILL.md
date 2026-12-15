---
name: drive-player-page
description: 后台启动 Tube Desktop，从主界面走真实的视频拦截打开一个视频到播放页（单窗口或多窗口模式），再用场景脚本驱动播放页：按真实键盘快捷键、滚动、改窗口尺寸、测量播放器和注入 UI 的几何、截图，并汇总 main.log 告警。自带剧场模式和右下角小播放器场景（默认模式与剧场模式的右下角小播放器、剧场铺满、X 键、与小窗的切换），以及主界面 / 播放页页面滚动条下移到 header 以下的验证场景。用于验证或回归播放页的布局和快捷键改动，以及 YouTube 改版后排查播放页的问题。
---

# 驱动播放页验证

## 前提

- 先 `pnpm build:vite`，脚本启动的是 `app/` 下的构建产物。
- 国内网络设 `YTDC_PROXY=<代理地址>`，脚本把环境变量原样传给应用，代理不写进配置。
- `playwright` 是仓库的开发依赖，脚本从仓库的 `node_modules` 加载。
- 某些 Agent / CI 环境设置了 `ELECTRON_RUN_AS_NODE=1`，Electron 会当 Node 跑，启动报 `Process failed to launch!`。先 `unset ELECTRON_RUN_AS_NODE`。

## 用法

在仓库根目录执行：

```bash
YTDC_PROXY=<代理地址> node .claude/skills/drive-player-page/run.mjs --mode single --shots <截图目录>
```

| 参数 | 作用 |
| --- | --- |
| `--url` | 要打开的视频，默认 `https://www.youtube.com/watch?v=dQw4w9WgXcQ`（16:9，有推荐和评论） |
| `--scenario <file>` | 场景模块，导出 `async run(ctx)`，默认同目录的 `scenario-theater.mjs` |
| `--mode <single\|multi>` | 新数据目录写入的窗口模式，默认 `single` |
| `--size <W>x<H>` | 窗口尺寸（DIP），默认 `1200x800`。单窗口模式设主窗口，多窗口模式设播放窗口 |
| `--zoom <percent>` | 缩放比例，必须是设置里的档位（如 125、175，没有 150） |
| `--theme <light\|dark>` | 主界面主题，播放页默认跟随，默认 `light` |
| `--shots <dir>` | 场景里 `shot(name)` 的截图目录 |
| `--data <dir>` | 指定数据目录并保留；不指定时用临时目录，结束后删除 |
| `--settings <json>` | 新数据目录的其它设置项，按 JSON 合并进 `config.json`，如 `'{"adBlock":false}'` |

输出每项一行 `PASS` / `FAIL`（带测量值），最后列出 `main.log` 里的告警，有未通过项时退出码为 1。只看问题时 `| grep -v '^PASS'`。

## 写场景

`run(ctx)` 拿到的 `ctx`：

| 字段 | 说明 |
| --- | --- |
| `app`、`main`、`player` | Playwright 的 ElectronApplication、主页面、播放页 Page。单窗口模式下播放页是主窗口上的 `WebContentsView`，同样出现在 `app.windows()` 里 |
| `check(name, ok, detail)` | 记一项结果 |
| `ev(page, fn, arg)` | `page.evaluate`，出错时返回 `{ error }` 而不是抛出 |
| `sleep(ms)`、`shot(name)`、`setSize(w, h)` | 等待、截图、改窗口尺寸（之后等 1.5s） |
| `opt`、`dataDir` | 命令行参数、数据目录（`logs/main.log` 在这里） |

快捷键用 `player.keyboard.press('x')`，走真实的键盘事件，客户端在 preload 里的捕获监听能收到；`page.evaluate` 跑在页面主世界，读得到 DOM 和计算样式，读不到 preload 里的变量，客户端状态从 `<html>` 的类名判断（如 `ytdc-corner`、`ytdc-mini`）。

## 剧场模式场景

`scenario-theater.mjs` 对应 `specs/theater-mode.md` 第 7 节。第 9 节在按 S 进入小窗前后按帧采样 `ytdc-mini`、header 可见性和视频是否铺满，确认 header 没有在小窗里露出过、顶部也没有空出页面底色（主进程要先推 `player:state` 再缩放窗口，期间 `shrinking` 让视频 cover 铺满；2026-12 修复的 header 闪现和空白回归）；按 Esc 退出小窗也按帧采样 `ytdc-mini-exiting`，确认页面先隐藏、隐藏覆盖窗口和布局的切换，退出后隐藏类已移除。改了 `src/render/player/theater.ts`、`corner-player.ts`、`player.css` 的剧场和小播放器部分、播放页快捷键之后，单窗口、多窗口各跑一次，再加 `--zoom 125 --theme dark --size 1400x900` 跑一次：

```bash
for mode in single multi; do
  YTDC_PROXY=<代理地址> node .claude/skills/drive-player-page/run.mjs --mode $mode | grep -v '^PASS'
done
```

全部通过时只剩 `全部通过` 和 `main.log` 告警。告警里出现 `[theater]` 说明 X 键转发的 T 键没生效。

## 广告屏蔽场景

`scenario-adblock.mjs` 对应 `specs/ad-block.md` 第 10.2 节：依次打开 8 个热门视频（冷启动，走 `ytInitialPlayerResponse`），再点一个推荐视频（站内跳转，走 `/youtubei/v1/player`），检查：

- 主页面和播放页的 `JSON.parse` 已被包装、广告位样式已注入；
- 每个视频起播阶段按 250ms 采样，`#movie_player` 没有进入 `ad-showing`；
- 播放器实际拿到的数据（`movie_player.getPlayerResponse()`、`ytInitialPlayerResponse`）里没有 `adPlacements` / `adSlots` / `playerAds` / `adBreakHeartbeatParams`；
- 正片开始播放，并输出起播时间（假缓冲会让它变长）；
- `main.log` 里没有 `[adblock] fallback`（L3 兜底命中说明 L1 漏了）。

同时输出 YouTube 判定的地区（`gl`）、hook 在哪个 hook 点裁剪了什么（主世界 hook 在未打包时 `console.debug`，脚本从 Playwright 的 `console` 事件统计）、页面发出的广告相关请求和被 L4 拦下的请求。

开关打开和关闭（对照）各跑一次：

```bash
YTDC_PROXY=<代理地址> node .claude/skills/drive-player-page/run.mjs \
  --scenario .claude/skills/drive-player-page/scenario-adblock.mjs | grep -v '^  \['
YTDC_PROXY=<代理地址> node .claude/skills/drive-player-page/run.mjs \
  --scenario .claude/skills/drive-player-page/scenario-adblock.mjs --settings '{"adBlock":false}' | grep -v '^  \['
```

对照组只报告不判定。`YTDC_ADBLOCK_VIDEOS`（逗号分隔的视频 ID）换视频，`YTDC_ADBLOCK_SAMPLE_MS` 改每个视频的采样时长（默认 12000）。

### 广告场景的坑

- **对照组看不到广告不代表屏蔽没用**：广告投放按地区和账号，代理出口所在地区可能根本不投前贴片。看对照组的 `adPlacements` / `playerAds` 字段和 `ad-showing` 次数：两者都为 0 时，这一轮只能证明 hook 装上了、没有破坏播放，证明不了能拦住广告。换广告多的地区的出口，或用 `--data` 指向导入过 Cookie 的数据目录再测。
- **只有 `adBreakHeartbeatParams` 不算排了广告**：未登录、没有前贴片时，player 响应里通常也带这个字段。
- **`ad-showing` 采样间隔 250ms**：L3 兜底会立即把广告拖到结尾，短于采样间隔的广告可能采不到，所以同时看 `main.log` 的 `[adblock] fallback`。
- **hook 命中只在未打包时有**：打包后 `debug` 为 false，不输出 `console.debug`。

## 页面滚动条场景

`scenario-scrollbar.mjs` 对应 `specs/scrollbar-below-header.md` 第 6.2 节。所有平台（macOS / Windows / Linux）现在都统一使用经典滚动条，macOS 上直接跑：

```bash
YTDC_PROXY=<代理地址> \
  node .claude/skills/drive-player-page/run.mjs \
  --mode single --scenario .claude/skills/drive-player-page/scenario-scrollbar.mjs \
  --shots /tmp/scrollbar-shots
```

场景检查主界面 64px / 播放页 48px header、`clientWidth` 比 `innerWidth` 少 16px、两页可滚动，并截 `main-top` / `main-scroll` / `player-top` / `player-scroll` / `player-theater` / `player-fullscreen` / `player-mini`。截图前会把页面滚回顶部，thumb 上沿才是 64 / 48。thumb 的可见上沿用同目录的 Python 脚本量（PIL 环境）：

```bash
python3 .claude/skills/drive-player-page/check-scrollbar-pixels.py /tmp/scrollbar-shots/main-top.png --scale 2 --expect-top 64
python3 .claude/skills/drive-player-page/check-scrollbar-pixels.py /tmp/scrollbar-shots/player-top.png --scale 2 --expect-top 48
```

`--scale` 是截图相对 CSS px 的倍率：Retina 默认 2，Windows 100% 用 1。改 `main.css` / `player.css` 的轨道偏移、header 高度、主题底色之后重新跑一遍；只改了滚动条颜色时看截图即可。

### 滚动条的坑

- **YouTube 页面实际使用 `body::-webkit-scrollbar-*`**，不是 `html`。`html` 上的 track margin 规则能查到但画面不生效；`body` 和 `html` 两套都要写（本地启动页 / 错误页走 `html`）。
- **`::-webkit-scrollbar-*` 不解析 `var()`**：偏移写成 CSS 变量时计算值能拿到，但 thumb 不动。用字面量，改 header 高度时同步改 CSS。
- **必须先覆盖 `html { scrollbar-color }`**：YouTube 设了 `scrollbar-color`，不覆盖的话 Chromium 用系统滚动条，`::-webkit-scrollbar-track` 的 margin 不生效。
- **thumb 上沿已经和轨道顶部对齐**：YouTube 的 thumb 自带上下 4px 透明边框，`scrollbar.css` 已把上下边框改成 0，主界面可见上沿是 64、播放页是 48（左右 4px 保留，thumb 仍居中）。不要为了消除"和 header 的缝"再调轨道 margin。
- **macOS 现在也是经典滚动条**：`scrollbar.css` 覆盖了 YouTube 的 `scrollbar-color`，覆盖式滚动条被换成常驻的 16px 经典滚动条。页面会窄 16px、固定右侧元素左移，不需要滚动的页面会留一条空轨道；这是方案 3.3 明确接受的代价。
- **缩放会改变截图倍率**：`--zoom 125` 时截图和 CSS px 不再简单 2 倍；先用几何检查，像素核对另算 `--scale`。
- **播放页场景的右边缘用 `clientWidth`**：经典滚动条下 `position: fixed; right: 24px` 相对 `clientWidth`，不是 `innerWidth`；`scenario-theater.mjs` 已改成 `cw`（CSS `40vw` 仍按 `innerWidth`）。


## 已知的坑

- **Esc 会退出 YouTube 的剧场模式**（2026-12 实测）。场景里关 YouTube 菜单不要按 Esc，点页面空白处。
- **合成按键要派发在元素上**：YouTube 的快捷键监听挂在元素上，`document.dispatchEvent` 收不到；派发在 `body`、`ytd-app`、`#movie_player` 上都行。YouTube 不调用 `preventDefault()`，不能用返回值判断是否生效，要等一帧后看 `ytd-watch-flexy` 的 `theater` 属性。
- **单窗口模式主窗口最小 1000×640**，`setSize` 更小也只到这个尺寸；测窄窗口用多窗口模式（播放窗口最小 640×400）。以场景里量到的 `innerWidth` / `innerHeight` 为准。
- **`elementFromPoint` 查遮挡**：`position: fixed` 的元素在祖先的层叠上下文里，`z-index` 再高也可能被页面内容盖住，几何正确不代表看得见、点得到。验证浮层要同时查命中元素。
- **多窗口模式偶尔拿不到推荐视频链接**（推荐列表还没加载），对应项输出 `SKIP`，不算失败。
- **`[nav] fallback will-navigate hit (main → video)` 告警是脚本自己造成的**：脚本在主页面用 `location.href` 整页跳转到视频，绕过了站内路由 hook，由主进程兜底分流。
- **打开下一个视频不保留剧场模式**：`syncPlayerSession()` 会清掉播放页分区的 `wide` Cookie（`specs/theater-mode.md` 8.1）。场景只在同一个播放页里测。
