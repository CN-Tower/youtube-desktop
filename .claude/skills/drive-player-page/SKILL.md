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

`scenario-theater.mjs` 对应 `specs/theater-mode.md` 第 7 节。改了 `src/render/player/theater.ts`、`corner-player.ts`、`player.css` 的剧场和小播放器部分、播放页快捷键之后，单窗口、多窗口各跑一次，再加 `--zoom 125 --theme dark --size 1400x900` 跑一次：

```bash
for mode in single multi; do
  YTDC_PROXY=<代理地址> node .claude/skills/drive-player-page/run.mjs --mode $mode | grep -v '^PASS'
done
```

全部通过时只剩 `全部通过` 和 `main.log` 告警。告警里出现 `[theater]` 说明 X 键转发的 T 键没生效。

## 页面滚动条场景

`scenario-scrollbar.mjs` 对应 `specs/scrollbar-below-header.md` 第 6.2 节。方案只处理 Windows / Linux 的经典滚动条，所以在 macOS 上要加 `YTDC_UI_PLATFORM=win32` 让页面带上 `ytdc-win` 类，`scrollbar.css` 才会生效：

```bash
YTDC_UI_PLATFORM=win32 YTDC_PROXY=<代理地址> \
  node .claude/skills/drive-player-page/run.mjs \
  --mode single --scenario .claude/skills/drive-player-page/scenario-scrollbar.mjs \
  --shots /tmp/scrollbar-shots
```

场景检查主界面 64px / 播放页 48px header、`clientWidth` 比 `innerWidth` 少 16px、两页可滚动，并截 `main-top` / `main-scroll` / `player-top` / `player-scroll` / `player-theater`。thumb 的可见上沿用同目录的 Python 脚本量（PIL 环境）：

```bash
python3 .claude/skills/drive-player-page/check-scrollbar-pixels.py /tmp/scrollbar-shots/main-top.png --scale 2 --expect-top 68
python3 .claude/skills/drive-player-page/check-scrollbar-pixels.py /tmp/scrollbar-shots/player-top.png --scale 2 --expect-top 52
```

`--scale` 是截图相对 CSS px 的倍率：Retina 默认 2，Windows 100% 用 1。改 `main.css` / `player.css` 的轨道偏移、header 高度、主题底色之后重新跑一遍；只改了滚动条颜色时看截图即可。

### 滚动条的坑

- **YouTube 页面实际使用 `body::-webkit-scrollbar-*`**，不是 `html`。`html` 上的 track margin 规则能查到但画面不生效；`body` 和 `html` 两套都要写（本地启动页 / 错误页走 `html`）。
- **`::-webkit-scrollbar-*` 不解析 `var()`**：偏移写成 CSS 变量时计算值能拿到，但 thumb 不动。用字面量，改 header 高度时同步改 CSS。
- **必须先覆盖 `html { scrollbar-color }`**：YouTube 设了 `scrollbar-color`，不覆盖的话 Chromium 用系统滚动条，`::-webkit-scrollbar-track` 的 margin 不生效。
- **thumb 顶部会比轨道顶部多 4px**：YouTube 的 thumb 自带 4px 透明边框，主界面 thumb 可见上沿是 68、播放页是 52，不是 64 / 48。
- **macOS 默认是覆盖式滚动条**：不加 `YTDC_UI_PLATFORM=win32` 时场景直接 `SKIP`；本方案不改 macOS 覆盖式滚动条（`specs/scrollbar-below-header.md` 3.3）。
- **缩放会改变截图倍率**：`--zoom 125` 时截图和 CSS px 不再简单 2 倍；先用几何检查，像素核对另算 `--scale`。


## 已知的坑

- **Esc 会退出 YouTube 的剧场模式**（2026-12 实测）。场景里关 YouTube 菜单不要按 Esc，点页面空白处。
- **合成按键要派发在元素上**：YouTube 的快捷键监听挂在元素上，`document.dispatchEvent` 收不到；派发在 `body`、`ytd-app`、`#movie_player` 上都行。YouTube 不调用 `preventDefault()`，不能用返回值判断是否生效，要等一帧后看 `ytd-watch-flexy` 的 `theater` 属性。
- **单窗口模式主窗口最小 1000×640**，`setSize` 更小也只到这个尺寸；测窄窗口用多窗口模式（播放窗口最小 640×400）。以场景里量到的 `innerWidth` / `innerHeight` 为准。
- **`elementFromPoint` 查遮挡**：`position: fixed` 的元素在祖先的层叠上下文里，`z-index` 再高也可能被页面内容盖住，几何正确不代表看得见、点得到。验证浮层要同时查命中元素。
- **多窗口模式偶尔拿不到推荐视频链接**（推荐列表还没加载），对应项输出 `SKIP`，不算失败。
- **`[nav] fallback will-navigate hit (main → video)` 告警是脚本自己造成的**：脚本在主页面用 `location.href` 整页跳转到视频，绕过了站内路由 hook，由主进程兜底分流。
- **打开下一个视频不保留剧场模式**：`syncPlayerSession()` 会清掉播放页分区的 `wide` Cookie（`specs/theater-mode.md` 8.1）。场景只在同一个播放页里测。
