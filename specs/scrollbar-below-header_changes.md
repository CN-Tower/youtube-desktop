# 主界面与播放页滚动条下移到 header 以下：实现说明

| 项目 | 内容 |
| --- | --- |
| 状态 | 已实现，2026-12-14。macOS + Electron 45.6.1，用 `YTDC_UI_PLATFORM=win32` 强制经典滚动条验证；Windows 真机、Linux 未测 |
| 对应方案 | [scrollbar-below-header.md](scrollbar-below-header.md)（下文"方案 x.y"） |
| 代码编号 | 注释里的"scrollbar x.y"指方案章节 |

实现和方案一致：只覆盖 YouTube 的 `scrollbar-color`，给页面滚动条的 `body` / `html` 伪元素轨道加 `margin-top`（主界面 64px、播放页 48px），轨道上方铺 header 底色；thumb 的颜色、hover、拖动仍然交给 YouTube / Chromium。没有改主进程、IPC 和设置。

---

## 1. 改动清单

| 文件 | 改动 |
| --- | --- |
| `src/render/shared/css/scrollbar.css`（新增） | `html.ytdc-win` 上覆盖 `scrollbar-color` / `scrollbar-width`，启用 `::-webkit-scrollbar` 自定义滚动条 |
| `src/render/shared/css/main.css` | 主界面轨道 `margin-top: 64px`；轨道上方铺 `#fff` / `#0f0f0f`（body + html 两套伪元素） |
| `src/render/shared/css/player.css` | 播放页轨道 `margin-top: 48px`；轨道上方铺 `#f8f8f8` / `#1a1a1a`；全屏、小窗、悬浮窗清零 |
| `src/render/main/index.ts` | 顶层 `jsb.insertCSS(scrollbarCss)`，在 `mainCss` 之前 |
| `src/render/player/index.ts` | 顶层 `jsb.insertCSS(scrollbarCss)`，在 `playerCss` 之前 |
| `.claude/skills/drive-player-page/scenario-scrollbar.mjs`（新增） | 主界面 + 播放页滚动条场景：header 高度、16px 经典滚动条、剧场、全屏、小窗、截图 |
| `.claude/skills/drive-player-page/check-scrollbar-pixels.py`（新增） | 从截图右边缘量 thumb 可见上沿，断言主界面 68px、播放页 52px |
| `.claude/skills/drive-player-page/SKILL.md` | 新增"页面滚动条场景"和滚动条的坑 |
| `specs/scrollbar-below-header.md`、`specs/scrollbar-below-header_changes.md`（本文件） | 方案和实现说明 |
| `CHANGELOG.md` | 未发布版本的 Bug 修复 |

## 2. 过程中的调整

1. **从 `html` 改到 `body` + `html` 两套。** 第一版按普通页面把 `margin-top` 写在 `html::-webkit-scrollbar-track` 上，`getComputedStyle` 能读到 64px，但截图里 thumb 仍从 y=0 开始。实测：把 margin 加到 `body::-webkit-scrollbar-track` 后 thumb 从 4 移到 204（加 200px），再往 `html` 上加 200px / 220px 都不动。YouTube 页面真正画出来的是 `body` 的伪元素，本地启动页 / 错误页才走 `html`，所以两套都写（方案 2.1）。
2. **CSS 变量改成字面量。** 第一版用 `margin-top: var(--ytdc-scrollbar-top)`，计算值正确但画面不移动；`::-webkit-scrollbar-*` 伪元素不解析 `var()`（方案 2.3）。主界面 / 播放页的偏移和四个底色值改成字面量，注释里标了同步修改的位置。
3. **不覆盖 thumb，只动轨道。** 最初尝试自己画 thumb（边框、圆角、浅色 / 深色），验证时发现 YouTube 的 `body::-webkit-scrollbar-thumb` 本身就有 4px 内缩、`#606060`（深色 `#aaa`）和 hover 加深，直接保留更贴近网页原生样式（方案 3.2）。代价是 thumb 可见上沿比轨道多 4px（68 / 52），已写进验证预期。
4. **只开在 `.ytdc-win`。** 覆盖式滚动条只出现在 macOS 默认设置下，强制成经典会带来 16px 布局宽度、空轨道和固定元素位移（方案 3.3），本次没有处理；页面上的 `html.ytdc-win` 由 `platform.isMacUi` 决定，Linux 也走同一分支。

## 3. 验证结果

### 3.1 静态检查

- `pnpm typecheck`：通过（tsc + vue-tsc）。
- `pnpm test`：72 个用例全部通过（本次没有新增 `src/shared` 逻辑，没有新增单元测试）。

### 3.2 真实应用

先 `pnpm build:vite`，再跑：

```bash
YTDC_UI_PLATFORM=win32 YTDC_PROXY=<代理地址> \
  node .claude/skills/drive-player-page/run.mjs \
  --mode single --scenario .claude/skills/drive-player-page/scenario-scrollbar.mjs \
  --shots /tmp/shots-scrollbar-final
```

| 配置 | 结果 |
| --- | --- |
| 单窗口，1200×800，浅色，缩放 100% | 14 项检查全部通过；像素：主界面 thumb 上沿 68px，播放页 52px，剧场模式 52px |
| 单窗口，1200×800，深色，缩放 100% | 14 项检查全部通过；像素：主界面 68px，播放页 52px；轨道上方主界面 `#0f0f0f`、播放页 `#1a1a1a` |
| 单窗口，1400×900，浅色，缩放 125%（视口 1120×713） | 14 项几何检查全部通过：header 64 / 48px、滚动条 16px、全屏 / 小窗时 0px；截图倍率受缩放影响，没做像素断言 |

关键测量（单窗口 1200×800，浅色）：

| 项 | 结果 |
| --- | --- |
| 主界面 header | 64px |
| 播放页 header | 48px |
| 页面滚动条宽度 | 16px（`clientWidth` 1184 / `innerWidth` 1200） |
| 主界面 thumb 可见上沿 | 68px（轨道 64 + YouTube thumb 4px 透明边框） |
| 播放页 thumb 可见上沿 | 52px（轨道 48 + 4px） |
| 播放页剧场模式 | 剧场容器 y=48、1184×752；thumb 上沿 52px |
| 播放页全屏 | `fullscreenElement` 存在，header 隐藏，`clientWidth === innerWidth`（1512），不显示页面滚动条 |
| 播放页小窗 | `ytdc-mini`，`clientWidth === innerWidth`（480），不显示页面滚动条；Esc 退出后恢复 16px |
| 主界面滚到底 | thumb 可见下沿 793.5px（窗口高 800，底部 4px 透明边框 + 圆角） |
| 设置 modal | 未单独测；`html.ytdc-modal-open` 仍用 `overflow: hidden` 隐藏页面滚动条 |

`main.log` 只有一条 `[nav] fallback will-navigate hit (main → video)`，是验证脚本在主页面用 `location.href` 整页跳转造成的，和本次改动无关。

### 3.3 复测命令

```bash
pnpm typecheck && pnpm test && pnpm build:vite

# 主界面 + 播放页几何、剧场、全屏、小窗
YTDC_UI_PLATFORM=win32 YTDC_PROXY=<代理地址> \
  node .claude/skills/drive-player-page/run.mjs --mode single \
  --scenario .claude/skills/drive-player-page/scenario-scrollbar.mjs --shots /tmp/scrollbar-shots

# 像素：thumb 可见上沿
python3 .claude/skills/drive-player-page/check-scrollbar-pixels.py /tmp/scrollbar-shots/main-top.png --scale 2 --expect-top 68
python3 .claude/skills/drive-player-page/check-scrollbar-pixels.py /tmp/scrollbar-shots/player-top.png --scale 2 --expect-top 52

# 深色
YTDC_UI_PLATFORM=win32 YTDC_PROXY=<代理地址> \
  node .claude/skills/drive-player-page/run.mjs --mode single --theme dark \
  --scenario .claude/skills/drive-player-page/scenario-scrollbar.mjs --shots /tmp/scrollbar-dark
python3 .claude/skills/drive-player-page/check-scrollbar-pixels.py /tmp/scrollbar-dark/player-top.png --scale 2 --invert --threshold 80 --expect-top 52
```

## 4. 未验证 / 已知限制

- **Windows 真机、Linux 未测**：验证用 macOS 的 `YTDC_UI_PLATFORM=win32` + 强制经典滚动条，渲染路径相同，但系统滚动条宽度、DPI 缩放和 Windows 主题需要真机确认。
- **macOS 覆盖式滚动条未改**：默认设置下滚动条仍会浮在 header 上方，这是方案 3.3 的范围说明；需要时按方案 B 另做覆盖式滚动条。
- **本地启动页 / 网络错误页**：`html` 的后备规则没有单独触发验证，逻辑与主页面相同。
- **横向滚动**：轨道 `margin-top` 也会作用在页面横向滚动条上，页面目前不会横向滚动，没有加 `:vertical` 限定。
- **主题底色是字面量**：主界面 `#fff` / `#0f0f0f`、播放页 `#f8f8f8` / `#1a1a1a` 和 header 的 CSS 变量/常量重复，改主题色时四个值要一起改。
- **`margin-top` 是非标准行为**：升级 Electron / Chromium 后需要复跑 3.3 的像素断言；失效时退回自定义覆盖式滚动条。
- **缩放下的像素截图不可靠**：`--zoom 125` 时 Playwright 截图的采样倍率不是固定的 2，场景只做几何检查（header、`clientWidth`、全屏 / 小窗），像素核对留在 100%。
