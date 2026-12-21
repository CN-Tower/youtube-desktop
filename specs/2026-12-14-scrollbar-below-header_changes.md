# 主界面与播放页滚动条下移到 header 以下：实现说明

| 项目 | 内容 |
| --- | --- |
| 状态 | 已实现，2026-12-14。macOS + Electron 45.6.1 直接验证（改用经典滚动条）；Windows 用 `YTDC_UI_PLATFORM=win32` 预览验证；Windows 真机、Linux 未测 |
| 对应方案 | [2026-12-14-scrollbar-below-header.md](2026-12-14-scrollbar-below-header.md)（下文"方案 x.y"） |
| 代码编号 | 注释里的"scrollbar x.y"指方案章节 |

实现和方案一致：只覆盖 YouTube 的 `scrollbar-color`，给页面滚动条的 `body` / `html` 伪元素轨道加 `margin-top`（主界面 64px、播放页 48px），轨道上方铺 header 底色；thumb 的颜色、hover、拖动仍用 YouTube / Chromium，只把上下 4px 透明边框改成 0（方案 4.7）。没有改主进程、IPC 和设置。

---

## 1. 改动清单

| 文件 | 改动 |
| --- | --- |
| `src/render/shared/css/scrollbar.css`（新增） | `html` 上覆盖 `scrollbar-color` / `scrollbar-width`，所有平台启用 `::-webkit-scrollbar` 经典滚动条；去掉 thumb 上下 4px 透明边框 |
| `src/render/shared/css/main.css` | 主界面轨道 `margin-top: 64px`；轨道上方铺 `#fff` / `#0f0f0f`（body + html 两套伪元素） |
| `src/render/shared/css/player.css` | 播放页轨道 `margin-top: 48px`；轨道上方铺 `#f8f8f8` / `#1a1a1a`；全屏、小窗、悬浮窗清零 |
| `src/render/main/index.ts` | 顶层 `jsb.insertCSS(scrollbarCss)`，在 `mainCss` 之前 |
| `src/render/player/index.ts` | 顶层 `jsb.insertCSS(scrollbarCss)`，在 `playerCss` 之前 |
| `.claude/skills/drive-player-page/scenario-scrollbar.mjs`（新增） | 主界面 + 播放页滚动条场景：header 高度、16px 经典滚动条、剧场、全屏、小窗、截图 |
| `.claude/skills/drive-player-page/check-scrollbar-pixels.py`（新增） | 从截图右边缘量 thumb 可见上沿，断言主界面 64px、播放页 48px |
| `.claude/skills/drive-player-page/scenario-theater.mjs` | 右下角小播放器的右边缘断言从 `innerWidth` 改为 `clientWidth`，适配经典滚动条 |
| `.claude/skills/drive-player-page/SKILL.md` | 新增"页面滚动条场景"和滚动条的坑 |
| `specs/2026-12-14-scrollbar-below-header.md`、`specs/2026-12-14-scrollbar-below-header_changes.md`（本文件） | 方案和实现说明 |
| `CHANGELOG.md` | 未发布版本的 Bug 修复 |

## 2. 过程中的调整

1. **从 `html` 改到 `body` + `html` 两套。** 第一版按普通页面把 `margin-top` 写在 `html::-webkit-scrollbar-track` 上，`getComputedStyle` 能读到 64px，但截图里 thumb 仍从 y=0 开始。实测：把 margin 加到 `body::-webkit-scrollbar-track` 后 thumb 从 4 移到 204（加 200px），再往 `html` 上加 200px / 220px 都不动。YouTube 页面真正画出来的是 `body` 的伪元素，本地启动页 / 错误页才走 `html`，所以两套都写（方案 2.1）。
2. **CSS 变量改成字面量。** 第一版用 `margin-top: var(--ytdc-scrollbar-top)`，计算值正确但画面不移动；`::-webkit-scrollbar-*` 伪元素不解析 `var()`（方案 2.3）。主界面 / 播放页的偏移和四个底色值改成字面量，注释里标了同步修改的位置。
3. **不重画 thumb，只动轨道和上下内缩。** 最初尝试自己画 thumb（边框、圆角、浅色 / 深色），验证时发现 YouTube 的 `body::-webkit-scrollbar-thumb` 本身就有 `#606060`（深色 `#aaa`）、hover 加深和左右 4px 内缩，直接保留颜色和左右内缩（方案 3.2）。第一版保留了 thumb 的上下 4px 透明边框，导致页面没滚动时 thumb 与 header 之间还有 4px 空条；按反馈在 `scrollbar.css` 里把上下边框改成 0，thumb 可见上沿从 68 / 52 变成 64 / 48（方案 4.7）。
4. **从只开在 `.ytdc-win` 改为全平台。** 第一版为了避免 macOS 布局变化，把规则限定在 Windows / Linux；按要求改成所有平台统一经典滚动条后，macOS 也会窄 16px、固定右侧元素左移、空页面留空轨道（方案 3.3）。同时把播放页场景的右边缘断言从 `innerWidth` 改成 `clientWidth`，因为经典滚动条下 `position: fixed; right: 24px` 相对 `clientWidth`。

## 3. 验证结果

### 3.1 静态检查

- `pnpm typecheck`：通过（tsc + vue-tsc）。
- `pnpm test`：72 个用例全部通过（本次没有新增 `src/shared` 逻辑，没有新增单元测试）。

### 3.2 真实应用

先 `pnpm build:vite`，再跑：

```bash
YTDC_PROXY=<代理地址> \
  node .claude/skills/drive-player-page/run.mjs \
  --mode single --scenario .claude/skills/drive-player-page/scenario-scrollbar.mjs \
  --shots /tmp/shots-scrollbar-mac
```

| 配置 | 结果 |
| --- | --- |
| macOS 单窗口，1200×800，浅色，缩放 100% | 12 项检查全部通过；像素：主界面 thumb 上沿 64px，播放页 48px，剧场模式 48px |
| macOS 单窗口，1200×800，深色，缩放 100% | 12 项检查全部通过；像素：主界面 64px，播放页 48px；轨道上方主界面 `#0f0f0f`、播放页 `#1a1a1a` |
| macOS 单窗口，1400×900，浅色，缩放 125%（视口 1120×713） | 12 项几何检查全部通过：header 64 / 48px、滚动条 16px、全屏 / 小窗时 0px；截图倍率受缩放影响，没做像素断言 |
| macOS 剧场模式场景（`scenario-theater.mjs`） | 全部通过（右边缘断言改用 `clientWidth`），macOS 经典滚动条下播放器、右下角小播放器和小窗位置正常 |
| macOS 首页列数探测（1000 / 1199 / 1200 / 1312 / 1313 / 1500 / 1800） | 列数、行边界、首列对齐、卡片宽度全部正常；经典滚动条没有破坏首页网格 |

关键测量（单窗口 1200×800，浅色）：

| 项 | 结果 |
| --- | --- |
| 主界面 header | 64px |
| 播放页 header | 48px |
| 页面滚动条宽度 | 16px（`clientWidth` 1184 / `innerWidth` 1200） |
| 主界面 thumb 可见上沿 | 64px（和轨道顶部对齐，上下 4px 透明边框已去掉） |
| 播放页 thumb 可见上沿 | 48px（和轨道顶部对齐） |
| 播放页剧场模式 | 剧场容器 y=48、1184×752；thumb 上沿 48px |
| 播放页全屏 | `fullscreenElement` 存在，header 隐藏，`clientWidth === innerWidth`（1512），不显示页面滚动条 |
| 播放页小窗 | `ytdc-mini`，`clientWidth === innerWidth`（480），不显示页面滚动条；Esc 退出后恢复 16px |
| 主界面 thumb 底部 | 上下 4px 透明边框去掉后贴到窗口底；未单独做像素断言 |
| 设置 modal | 未单独测；`html.ytdc-modal-open` 仍用 `overflow: hidden` 隐藏页面滚动条 |

`main.log` 只有一条 `[nav] fallback will-navigate hit (main → video)`，是验证脚本在主页面用 `location.href` 整页跳转造成的，和本次改动无关。

### 3.3 复测命令

```bash
pnpm typecheck && pnpm test && pnpm build:vite

# 主界面 + 播放页几何、剧场、全屏、小窗
YTDC_PROXY=<代理地址> \
  node .claude/skills/drive-player-page/run.mjs --mode single \
  --scenario .claude/skills/drive-player-page/scenario-scrollbar.mjs --shots /tmp/scrollbar-shots

# 像素：thumb 可见上沿
python3 .claude/skills/drive-player-page/check-scrollbar-pixels.py /tmp/scrollbar-shots/main-top.png --scale 2 --expect-top 64
python3 .claude/skills/drive-player-page/check-scrollbar-pixels.py /tmp/scrollbar-shots/player-top.png --scale 2 --expect-top 48

# 深色
YTDC_PROXY=<代理地址> \
  node .claude/skills/drive-player-page/run.mjs --mode single --theme dark \
  --scenario .claude/skills/drive-player-page/scenario-scrollbar.mjs --shots /tmp/scrollbar-dark
python3 .claude/skills/drive-player-page/check-scrollbar-pixels.py /tmp/scrollbar-dark/player-top.png --scale 2 --invert --threshold 80 --expect-top 48
```

## 4. 未验证 / 已知限制

- **Windows 真机、Linux 未测**：macOS 已直接验证；Windows 用 `YTDC_UI_PLATFORM=win32` 预览验证。系统滚动条宽度、DPI 缩放和 Windows 主题需要真机确认。
- **macOS 改成经典滚动条**：覆盖式滚动条被替换成常驻的 16px 经典滚动条，所有页面窄 16px、固定右侧元素左移 16px；不需要滚动的页面（新用户空首页、加载页）会留一条 16px 空轨道。这是方案 3.3 明确接受的代价。
- **本地启动页 / 网络错误页**：`html` 的后备规则没有单独触发验证，逻辑与主页面相同。
- **悬浮窗（float）**：没有单独跑；它和小窗共用 `html.ytdc-mini` / `html.ytdc-float` 的 `overflow` 和滚动条清零规则。
- **横向滚动**：轨道 `margin-top` 也会作用在页面横向滚动条上，页面目前不会横向滚动，没有加 `:vertical` 限定。
- **主题底色是字面量**：主界面 `#fff` / `#0f0f0f`、播放页 `#f8f8f8` / `#1a1a1a` 和 header 的 CSS 变量/常量重复，改主题色时四个值要一起改。
- **`margin-top` 是非标准行为**：升级 Electron / Chromium 后需要复跑 3.3 的像素断言；失效时退回自定义覆盖式滚动条。
- **缩放下的像素截图不可靠**：`--zoom 125` 时 Playwright 截图的采样倍率不是固定的 2，场景只做几何检查（header、`clientWidth`、全屏 / 小窗），像素核对留在 100%。
