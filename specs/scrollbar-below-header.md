# 主界面与播放页滚动条下移到 header 以下技术方案

| 项目 | 内容 |
| --- | --- |
| 状态 | 已实现，2026-12-14。macOS 上用 `YTDC_UI_PLATFORM=win32` 预览经典滚动条验证；Windows 真机、Linux 未实测 |
| 读者 | Tube Desktop 的开发和评审者。默认已读过 [docs/architecture.md](../docs/architecture.md) |
| 关联文档 | [docs/youtube-desktop.md](../docs/youtube-desktop.md)（文中"方案 x.y"）、[scrollbar-below-header_changes.md](scrollbar-below-header_changes.md)（改动清单和实测结果） |
| 本文编号 | 代码注释引用本文时写"scrollbar x.y" |

**结论**：主界面和播放页的页面滚动条是浏览器画的根滚动条，天然占满整个视口高度，固定 header 盖不住它。Chromium 支持用 `::-webkit-scrollbar-track` 的 `margin-top` 把轨道（和 thumb 的可移动范围）整体下移；主界面下移 64px、播放页下移 48px，轨道上方的 16px 用 header 底色填掉，滚动条看起来就从 header 下沿开始。同时覆盖 YouTube 在 `html` 上设置的 `scrollbar-color`，让滚动条回到 `::-webkit-scrollbar` 的自定义样式（YouTube 自己的 thumb 样式保留）。全部改动是 CSS 加两处 `insertCSS`，不改主进程、IPC 和设置。

这个方案只处理 Windows / Linux 的经典滚动条。macOS 默认的覆盖式滚动条不占布局宽度，只在滚动时浮在包括 header 在内的所有内容上方；要把它也移到 header 以下，只能改成经典滚动条或自己实现一套覆盖式滚动条，代价见 3.3。

---

## 1. 背景与目标

### 1.1 现状

Windows 上主界面和播放页的页面滚动条都从窗口最顶端（y=0）开始，thumb 和轨道会盖住 header 右侧 16px。主界面 header 高 64px（YouTube masthead 56px + 顶部留白 8px），播放页 header 高 48px；滚动条轨道从 y=0 画到窗口底部，正好穿过 header 的右上角。

```text
修复前                                     修复后
┌───────────────────────────┬──▲──┐        ┌───────────────────────────┬──┬──┐
│ masthead / 播放页 header   │  █  │        │ masthead / 播放页 header   │  │  │
│ 64px / 48px               │  █  │        │ 64px / 48px               │  │  │
├───────────────────────────┤  █  │        ├───────────────────────────┼──┼──┤
│                           │  █  │        │                           │  █  │
│ 页面内容                   │  █  │        │ 页面内容                   │  █  │
│                           │  █  │        │                           │  █  │
└───────────────────────────┴──▼──┘        └───────────────────────────┴──▼──┘
  轨道占满视口高度，thumb 可以进 header        轨道从 header 下沿开始
```

### 1.2 目标

1. 主界面（YouTube masthead 64px）和播放页（客户端 header 48px）的页面滚动条，轨道和 thumb 都不进入 header 区域。
2. 保留原生滚动条的行为：滚轮、触控板、拖动 thumb、点击轨道翻页、键盘滚动都由 Chromium 处理。
3. 保留 YouTube 对滚动条 thumb 的现有样式（颜色、深色主题、4px 内缩），只改变轨道位置和轨道上方底色。
4. 覆盖播放页的剧场模式、全屏、小窗、悬浮窗，以及主界面的本地启动页 / 网络错误页。
5. 不引入 JS 滚动接管，不加 IPC，不加设置。

### 1.3 非目标

- 不改 macOS 默认的覆盖式滚动条行为（原因见 3.3）。
- 不改 YouTube 页面内部的滚动条（评论面板、播放列表面板、左侧菜单等），它们本来就在 header 下方或单独的浮层里。
- 不改 header 高度、内容顶部留白、交通灯 / 三键位置。
- 不接管滚动条 thumb 的绘制、动画和自动隐藏。

---

## 2. 现状与实测

以下结论来自 2026-12-14 的线上 YouTube 页面，Electron 45.6.1、Chromium 同版本，属于 YouTube 和 Chromium 的非公开实现，随版本可能变化。

### 2.1 页面滚动条实际来自 `body` 的伪元素

YouTube 的滚动结构和普通页面不同：

| 项 | 实测值 |
| --- | --- |
| `document.scrollingElement` | `HTML` |
| `window.scrollTo` / `window.scrollY` | 正常作用于 `html` |
| `html` 的 `overflow-y` | `visible` |
| `body` 的 `overflow-y` | `scroll` |
| `body` 的高度 | `0px` |
| `html` 的 `scrollHeight` | 页面内容总高度（可滚动） |

一开始按普通页面处理，把 `::-webkit-scrollbar-track { margin-top: 64px }` 写在 `html` 上：规则能查到，`getComputedStyle(html, '::-webkit-scrollbar-track').marginTop` 也返回 `64px`，但截图里 thumb 仍然从 y=0 开始。

后来在同一个页面分别把 margin 加到 `html` 和 `body`：

| 注入的规则 | 截图里 thumb 顶部（CSS px） |
| --- | --- |
| 初始（`html` 上 64px） | 4（thumb 的 4px 透明边框，等于轨道从 0 开始） |
| `body::-webkit-scrollbar-track { margin-top: 200px }` | 204 |
| 再追加 `html::-webkit-scrollbar-track { margin-top: 200px }` | 204（不变） |
| 再追加 `html.ytdc-win::-webkit-scrollbar-track { margin-top: 220px }` | 204（不变） |

结论：YouTube 页面上，真正被画出来的页面滚动条用的是 **`body` 的 `::-webkit-scrollbar-*` 伪元素**，`html` 上的那套不生效。YouTube 的样式表也是按 `body` 写的：

```css
html { scrollbar-color: var(--... ) transparent; }
body::-webkit-scrollbar { width: 16px; }
body:not([no-y-overflow])::-webkit-scrollbar-thumb { /* 圆角、4px 内缩、颜色 */ }
```

因此方案必须同时写 `html` 和 `body` 两套：YouTube 页面命中 `body`，本地启动页 / 网络错误页没有 YouTube 的 `overflow-y: scroll`，命中 `html`。

### 2.2 `scrollbar-color` 会压掉 `::-webkit-scrollbar` 样式

YouTube 在 `html` 上设置了 `scrollbar-color`，Chromium 会改用系统滚动条。系统滚动条（Windows 上带上下箭头）不理会 `::-webkit-scrollbar-track` 的 margin，轨道无法下移。

必须先覆盖：

```css
html.ytdc-win {
  scrollbar-color: auto !important;
  scrollbar-width: auto !important;
}
```

覆盖之后，`body::-webkit-scrollbar` 的 width / thumb 样式重新生效，thumb 变成 YouTube 自己的灰色圆角样式，轨道 margin 也生效。

### 2.3 `margin-top` 和 CSS 变量的实测

- `::-webkit-scrollbar-track` 的 `margin-top` 是 Chromium 的非标准实现，但能把轨道内容整体下移，thumb 的可移动范围跟着缩短；thumb 到轨道顶部、底部时不会被裁掉。Electron 45.6.1 实测有效，独立测试页和真实 YouTube 页面都验证过。
- **`::-webkit-scrollbar-*` 伪元素不解析 `var()`**：把 `margin-top` 写成 `var(--ytdc-scrollbar-top)` 时，计算值能拿到变量，但画面不移动；改成字面量 `64px` / `48px` 后立即生效。所以主界面和播放页的偏移、轨道底色都写死，见 4.4。
- thumb 自身的 4px 透明边框是 YouTube 的样式，视觉上 thumb 从轨道顶部 +4px 开始：主界面轨道从 64px 开始，thumb 可见部分从 68px 开始；播放页轨道 48px，thumb 从 52px 开始。这是预期效果，不是偏移算错。

### 2.4 header 高度

| 页面 | header | 来源 |
| --- | --- | --- |
| 主界面 | 64px | YouTube masthead 56px + `--ytdc-masthead-pad` 8px（`main.css` 同时把 `--ytd-toolbar-height` 改成 64px） |
| 播放页 | 48px | 客户端 `#ytdc-player-header`，页面 `#page-manager` 的 `margin-top: 48px` |

主界面和播放页的 header 都是 `position: fixed`，页面内容在它们下面滚动，所以滚动条轨道也必须从这两个高度开始。

---

## 3. 方案选型

### 3.1 候选方案

| 方案 | 做法 | 结论 |
| --- | --- | --- |
| **A. 原生轨道下移** | 覆盖 `scrollbar-color`，给 `body` / `html` 的 `::-webkit-scrollbar-track` 加 `margin-top`，轨道上方铺 header 底色 | **选用**。一行轨道偏移 + 一段底色，保留原生滚动、拖动、点击，不接管 thumb |
| B. 隐藏原生滚动条 + 自定义覆盖式滚动条 | `::-webkit-scrollbar { display: none }`，用固定定位的 `div` 画 thumb，监听 scroll 同步位置 | 不选。要自己实现 thumb 尺寸、拖动、点击翻页、自动隐藏、深色主题和响应式，代码量和回归面都大；能保留 macOS 覆盖式行为，但本次没有 macOS 需求 |
| C. 把页面滚动移到一个 header 以下的新容器 | 用 `html/body { overflow: hidden }` + 内部滚动容器 | 不选。YouTube 和客户端大量使用 `window.scrollTo` / `window.scrollY`（回到顶部、小播放器、Shorts 重置滚动），换滚动元素会让这些逻辑失效 |
| D. 用固定层盖住 header 区域的滚动条 | 在右上角放一块 header 底色的 `div` | 不选。滚动条由视口绘制，在页面内容之上，`z-index` 再高也盖不住它；只能改滚动条本身 |

### 3.2 覆盖 YouTube 的滚动条样式

选择方案 A 后还有两个必须处理的点：

1. **必须覆盖 `scrollbar-color`**：否则系统滚动条不理会 `::-webkit-scrollbar-track` 的 margin（2.2）。
2. **必须同时写 `body` 和 `html`**：YouTube 页面用 `body` 的伪元素，本地页面用 `html`（2.1）。

thumb 的样式不覆盖，继续用 YouTube 的 `body::-webkit-scrollbar-thumb`：灰色、4px 内缩、hover 加深，深色主题自动变浅。这样滚动条的颜色和 YouTube 网页一致，客户端只改"轨道从哪里开始"。

### 3.3 平台范围：只处理经典滚动条

| 平台 | 滚动条 | 方案 |
| --- | --- | --- |
| Windows / Linux | 经典滚动条，占 16px 布局宽度，常驻 | 使用方案 A |
| macOS（默认"滚动时显示"） | 覆盖式滚动条，不占布局宽度，滚动时浮在内容（包括 header）上方 | **本次不改**，保持系统行为 |

不把 macOS 的覆盖式滚动条强制改成经典滚动条，原因：

- 覆盖式滚动条一旦被 `::-webkit-scrollbar` 强制成经典，`clientWidth` 会少 16px，所有页面窄 16px；播放页右下角小播放器、回到顶部按钮等 `right: 24px` 的固定元素也会整体左移 16px。
- 不需要滚动的页面（新用户的空首页、加载页）会留下一条 16px 的空轨道（实测 `clientWidth` 从 1280 变成 1264）。
- 现有播放页自动化用例按 `innerWidth` 算固定元素的右边缘（[drive-player-page](../.claude/skills/drive-player-page/SKILL.md)），改成经典滚动条会让这些用例全部偏移 16px。

如果以后要处理 macOS，可选方案 B：隐藏覆盖式滚动条，在 header 以下画一条自己的覆盖式滚动条，保留"不占布局宽度、滚动时出现"的系统习惯。那是另一套实现，不在本次范围。

---

## 4. 设计

### 4.1 整体结构

```mermaid
flowchart LR
    P["preload 顶层<br/>startMainPage / startPlayerPage"] --> S["insertCSS(scrollbar.css)"]
    S --> W{"html 是否有<br/>ytdc-win？"}
    W -- 否（macOS） --> M["不注入经典滚动条规则<br/>保留覆盖式滚动条"]
    W -- 是（Windows/Linux） --> C["scrollbar-color: auto<br/>启用 ::-webkit-scrollbar"]
    C --> T["main.css / player.css<br/>body + html 的 track margin-top"]
    T --> R["轨道从 header 下沿开始<br/>上方铺 header 底色"]
```

CSS 插入顺序：

1. `scrollbar.css`：覆盖 `scrollbar-color`，写公共说明。
2. `main.css` 或 `player.css`：写本页的顶部偏移、轨道上方底色、特殊状态。

`scrollbar.css` 必须在 `main.css` / `player.css` 之前插入，后两者的字面量规则才能覆盖公共规则中的同名属性。

### 4.2 轨道上方为什么要有底色

`::-webkit-scrollbar-track` 加了 `margin-top` 后，轨道上方那一段仍然是 `::-webkit-scrollbar` 的区域，背景默认透明，会露出页面画布（YouTube 页面是 `#fff` / `#0f0f0f`）。播放页 header 的底色是 `#f8f8f8` / `#1a1a1a`，和页面画布不同，如果不铺底色，header 右侧会多出一条 16px 宽的浅色竖条。

所以 `::-webkit-scrollbar` 的背景写成一个渐变：

```css
background: linear-gradient(to bottom, #f8f8f8 0 48px, transparent 48px);
```

前 48px 用 header 底色，后面透明，让轨道和 thumb 正常显示。

### 4.3 关键规则

**公共（`scrollbar.css`）**

```css
html.ytdc-win {
  scrollbar-color: auto !important;
  scrollbar-width: auto !important;
}
```

**主界面（`main.css`）**

```css
html.ytdc-win::-webkit-scrollbar,
html.ytdc-win body::-webkit-scrollbar {
  background: linear-gradient(to bottom, #fff 0 64px, transparent 64px) !important;
}
html.ytdc-win[dark]::-webkit-scrollbar,
html.ytdc-win[dark] body::-webkit-scrollbar {
  background: linear-gradient(to bottom, #0f0f0f 0 64px, transparent 64px) !important;
}
html.ytdc-win::-webkit-scrollbar-track,
html.ytdc-win body::-webkit-scrollbar-track {
  margin-top: 64px !important;
  background: transparent !important;
}
```

**播放页（`player.css`）**

```css
html.ytdc-win::-webkit-scrollbar,
html.ytdc-win body::-webkit-scrollbar {
  background: linear-gradient(to bottom, #f8f8f8 0 48px, transparent 48px) !important;
}
html.ytdc-win[dark]::-webkit-scrollbar,
html.ytdc-win[dark] body::-webkit-scrollbar {
  background: linear-gradient(to bottom, #1a1a1a 0 48px, transparent 48px) !important;
}
html.ytdc-win::-webkit-scrollbar-track,
html.ytdc-win body::-webkit-scrollbar-track {
  margin-top: 48px !important;
  background: transparent !important;
}
```

- 宽度不写死，沿用 YouTube 给 `body::-webkit-scrollbar` 的 16px；本地页面没有 YouTube 样式时用浏览器默认宽度。
- thumb 完全不写，继续用 YouTube 的样式。
- `!important` 是为了压过 YouTube 的 `body:not([no-y-overflow])::-webkit-scrollbar-thumb` 等高特异性规则。
- `::-webkit-scrollbar-*` 里不能用 `var()`（2.3），64 / 48 和四个颜色值都是字面量。

### 4.4 页面参数

| 页面 | 轨道顶部 | 轨道上方底色（浅色） | 轨道上方底色（深色） | thumb |
| --- | --- | --- | --- | --- |
| 主界面 | 64px | `#fff` | `#0f0f0f` | YouTube `body` 规则 |
| 播放页 | 48px | `#f8f8f8` | `#1a1a1a` | YouTube `body` 规则 |

主界面的 `64px` 和 `--ytdc-masthead-pad` 绑定：如果以后改 `--ytdc-masthead-pad`，要同步改 `main.css` 里的 64px 和渐变位置。播放页的 48px 和 `--ytdc-masthead-height: 48px` 是同一个值，改播放页 header 高度时两处一起改。

### 4.5 特殊状态

| 状态 | 触发 | 轨道顶部 | 处理 |
| --- | --- | --- | --- |
| 主界面普通页 | `html.ytdc-win` | 64px | `main.css` 默认 |
| 本地启动页 / 网络错误页 | 同上 | 64px | `html` 伪元素的后备规则 |
| 播放页普通、剧场模式 | `html.ytdc-win` | 48px | `player.css` 默认 |
| 播放器 HTML 全屏 | `html.ytdc-html-fullscreen` | 0 | 去掉轨道偏移和上方底色；全屏时 header 隐藏，实测 `clientWidth === innerWidth`，页面滚动条本身也不占宽度 |
| 小窗 / 悬浮窗 | `html.ytdc-mini` / `html.ytdc-float` | 0 | 页面本来就 `overflow: hidden`，不会再出现页面滚动条；规则仍清零，避免切换瞬间留空隙 |
| 设置 modal 打开 | `html.ytdc-modal-open` | — | `overflow: hidden` 隐藏页面滚动条，不显示 |

播放页全屏、小窗、悬浮窗的覆盖规则：

```css
html.ytdc-win.ytdc-html-fullscreen::-webkit-scrollbar,
html.ytdc-win.ytdc-html-fullscreen body::-webkit-scrollbar {
  background: transparent !important;
}
html.ytdc-win.ytdc-html-fullscreen::-webkit-scrollbar-track,
html.ytdc-win.ytdc-html-fullscreen body::-webkit-scrollbar-track {
  margin-top: 0 !important;
}
html.ytdc-win.ytdc-mini::-webkit-scrollbar,
html.ytdc-win.ytdc-mini body::-webkit-scrollbar,
html.ytdc-win.ytdc-float::-webkit-scrollbar,
html.ytdc-win.ytdc-float body::-webkit-scrollbar {
  background: transparent !important;
}
html.ytdc-win.ytdc-mini::-webkit-scrollbar-track,
html.ytdc-win.ytdc-mini body::-webkit-scrollbar-track,
html.ytdc-win.ytdc-float::-webkit-scrollbar-track,
html.ytdc-win.ytdc-float body::-webkit-scrollbar-track {
  margin-top: 0 !important;
}
```

### 4.6 与现有布局的关系

- **滚动条宽度**：YouTube 自己设置 16px，方案没有改宽度，Windows 上布局宽度和现在一致。
- **header 右侧**：主界面的 Window 三键留白（`--ytdc-wc-space`）和播放页 header 的 `right: 0` 都按布局宽度算，滚动条在布局宽度之外。header 的底色会铺进滚动条上方的前 64 / 48px，和 header 本身接上。
- **固定右侧元素**：播放页的右下角小播放器、回到顶部、Shorts 按钮等 `right: 24px` 仍然相对布局宽度定位，和现在 Windows 上的位置一致，不会压到滚动条。
- **缩放**：方案里的 64 / 48 / 16 都是 CSS px，`setZoomFactor` 同时缩放 header 和滚动条，比例保持一致；实测 125% 时 header 仍是 48 CSS px、滚动条仍是 16 CSS px。
- **设置 modal**：`html.ytdc-modal-open` 把 `overflow` 设为 `hidden`，页面滚动条消失，这是原有行为；方案不改变。

---

## 5. 改动清单

| 文件 | 改动 |
| --- | --- |
| `src/render/shared/css/scrollbar.css`（新增） | 公共 `scrollbar-color` 覆盖和 body / html 伪元素的说明 |
| `src/render/shared/css/main.css` | 主界面轨道顶部 64px、轨道上方 `#fff` / `#0f0f0f` |
| `src/render/shared/css/player.css` | 播放页轨道顶部 48px、轨道上方 `#f8f8f8` / `#1a1a1a`；全屏、小窗、悬浮窗清零 |
| `src/render/main/index.ts` | 顶层 `insertCSS(scrollbarCss)` |
| `src/render/player/index.ts` | 顶层 `insertCSS(scrollbarCss)` |
| `specs/scrollbar-below-header.md`、`specs/scrollbar-below-header_changes.md`（本文件和实现说明） | 方案、实测和改动清单 |
| `CHANGELOG.md` | 未发布版本的 Bug 修复 |
| `.claude/skills/drive-player-page/scenario-scrollbar.mjs`、`SKILL.md` | 可重复的滚动条验证场景 |

---

## 6. 验证

### 6.1 静态检查

```bash
pnpm typecheck
pnpm test
```

两者都应通过；本次没有新增 `src/shared` 逻辑，不需要新增单元测试。

### 6.2 真实应用

用 [drive-player-page](../.claude/skills/drive-player-page/SKILL.md) 在 Windows UI 预览下跑（`YTDC_UI_PLATFORM=win32` 会在 macOS 上启用 `ytdc-win` 类，强制经典滚动条）：

```bash
YTDC_UI_PLATFORM=win32 YTDC_PROXY=<代理地址> \
  node .claude/skills/drive-player-page/run.mjs \
  --mode single --scenario .claude/skills/drive-player-page/scenario-scrollbar.mjs \
  --shots /tmp/scrollbar-shots
```

场景会：

1. 确认 `html` 有 `ytdc-win`，主界面 `clientWidth === innerWidth - 16`。
2. 把主界面导航到搜索结果页，等内容可滚动后截图。
3. 确认播放页 header 48px、`clientWidth === innerWidth - 16`，截图。
4. 输出主界面 / 播放页的截图，供像素核对。

像素核对：截图右侧 16px 是滚动条，thumb 顶部应该等于 `轨道顶部 + 4px`（YouTube thumb 自带的 4px 透明边框）：

| 页面 | 截图里 thumb 可见顶部 | 轨道顶部 | 验证 |
| --- | --- | --- | --- |
| 主界面 | 68px | 64px | 通过 |
| 播放页 | 52px | 48px | 通过 |
| 播放页剧场模式 | 52px | 48px | 通过 |
| 播放页全屏 | 不显示滚动条（`clientWidth === innerWidth`） | — | 通过 |
| 播放页小窗 / 悬浮窗 | 不显示滚动条 | — | 通过 |

实测细节见 [scrollbar-below-header_changes.md](scrollbar-below-header_changes.md)。

### 6.3 未验证

- Windows 真机、Linux 未跑；验证用 macOS 的 Windows UI 预览 + Chromium 经典滚动条模拟，渲染路径相同，但系统滚动条的主题、宽度和 DPI 缩放需要真机确认。
- macOS 覆盖式滚动条按 3.3 保持原样，没有改。
- 本地启动页 / 网络错误页的 `html` 后备规则没有单独触发验证（逻辑与主页面相同，只是伪元素从 body 换成 html）。

---

## 7. 风险与限制

| 风险 | 影响 | 处理 |
| --- | --- | --- |
| `::-webkit-scrollbar-track` 的 `margin-top` 是非标准行为 | Chromium 升级后可能失效，滚动条重新顶到 header | 升级 Electron 后用 6.2 的场景复测；失效时退回方案 B（自定义覆盖式滚动条） |
| `::-webkit-scrollbar-*` 不解析 `var()` | 用变量写偏移会"规则在但不生效"，很难排查 | 偏移和底色写死，改动时同步改 CSS 和本文档；代码注释已标 |
| 页面滚动条实际用 `body` 伪元素 | 只写 `html` 的规则在 YouTube 页面不生效 | `body` 和 `html` 两套都写；本地页面有后备 |
| YouTube 改 `overflow-y` / `scrollbar-color` / 滚动条宽度 | 轨道偏移失效或宽度变化 | 选择器和数值集中在 `scrollbar.css`、`main.css`、`player.css`；用场景复测 |
| 系统原生滚动条被换成 `::-webkit-scrollbar` 样式 | Windows 上失去上下箭头，宽度从系统值变成 YouTube 的 16px | 这是 YouTube 网页自己的滚动条样式；如果要保留系统样式，就不能用轨道 margin（3.2） |
| 轨道上方底色是字面量 | 主题色或播放页 header 底色变化后，header 和滚动条之间出现缝 | 与 `--ytdc-bg` / `--yt-spec-base-background` 同步修改；4 个颜色值都在 4.4 列出 |
| macOS 覆盖式滚动条仍会压住 header | macOS 用户看到的滚动条没有变化 | 本方案范围之外；需要时按方案 B 做自定义覆盖式滚动条 |
| 页面横向滚动 | 轨道 margin 也会作用在横向滚动条上 | 页面本身不横向滚动；出现横向滚动时需要加 `:vertical` 限定 |

---

## 8. 回退

删除 `scrollbar.css` 的 `scrollbar-color` 覆盖，或把 `main.css` / `player.css` 里的 `margin-top` 改回 0，滚动条恢复成原来的系统样式和行为。没有数据、IPC 或设置需要迁移。
