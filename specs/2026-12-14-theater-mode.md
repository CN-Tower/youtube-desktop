# YouTube Desktop 播放页剧场模式技术方案

| 项目 | 内容 |
| --- | --- |
| 状态 | 已实现，2026-12-14。YouTube 侧的结构和行为来自在应用里的实测（macOS，Electron 45.6.1，未登录）。右下角小播放器最初只做剧场模式，按需求补充后默认模式也显示 |
| 读者 | YouTube Desktop 的开发和评审者。默认已读过 [docs/architecture.md](../docs/architecture.md) |
| 关联文档 | [docs/youtube-desktop.md](../docs/youtube-desktop.md)（文中"方案 x.y"）、[2026-12-14-theater-mode_changes.md](2026-12-14-theater-mode_changes.md)（改动清单和实测结果） |
| 本文编号 | 代码注释引用本文时写"theater x.y" |

**结论**：剧场模式下，播放器高度改为窗口减去 48px header，第一屏只有视频，标题、简介、评论在下面，向下滚动查看。默认模式和剧场模式下，播放器整块滚到 header 下面之后，把 `#movie_player` 本身用 `position: fixed` 移到右下角"回到顶部"按钮的上方继续播放，滚回来时恢复。X 键在原按键的目标元素上派发一个 `t` 键，交给 YouTube 自己切换，所以 X 和 T 的行为完全一样。全部改动都在 `src/render/player/` 和 `player.css` 里，不改主进程、IPC 和设置。

---

## 1. 背景与目标

### 1.1 现状

YouTube 的剧场模式（播放器下方按钮或 T 键）把播放器放到整宽的 `#full-bleed-container` 里，高度规则是"按视频比例，最高 `100vh - 169px`，最低 480px"。播放页窗口默认 1086×660，实测：

| 项 | 值 |
| --- | --- |
| 剧场容器高度 | 491px（`660 - 169`） |
| 第一屏露出的内容 | 容器下方 121px：标题、频道、点赞按钮一行 |
| 4:3 视频画面 | 655×491，左右黑边 |

客户端 header 只有 48px，比 YouTube 自己的 masthead（56px）矮，第一屏露出的标题区更多。

### 1.2 目标

1. **铺满**：剧场模式下播放器占满 header 以下的整块窗口（`100vh - 48px`），第一屏不显示标题等信息，向下滚动可以查看。
2. **右下角小播放器**：默认模式和剧场模式下，向下滚过一屏（播放器整块滚出可视区）后，视频在右下角的小播放器里继续播放，不能盖住"回到顶部"按钮。滚回来后恢复原位。
3. **X 键**：在播放页按 X 和按 T 一样，切换剧场模式。

### 1.3 非目标

- 小播放器不加客户端按钮（关闭、拖动、改尺寸）。它就是 YouTube 播放器本身，控制栏照常可用；回到顶部按钮就在它正下方。
- 不改 Shorts。Shorts 没有剧场模式，X 键在 Shorts 页只拦截，不做事。
- 不记住剧场模式开关（见 8.1）。

---

## 2. YouTube 剧场模式的实现（实测）

以下结构来自 2026-12-14 线上页面，属于 YouTube 的非公开实现，随时可能变化。

### 2.1 DOM 结构与属性

```text
ytd-watch-flexy[theater][full-bleed-player]        剧场模式时带这两个属性；全屏再加 [fullscreen]
├─ #full-bleed-container                           整宽容器，剧场模式时有高度；默认模式下高度为 0
│  └─ #player-full-bleed-container                 剧场时带 view-transition-name: player-resize
│     └─ #player-container
│        └─ ytd-player
│           └─ #movie_player (.html5-video-player)  播放器，按自身尺寸排版画面和控制栏
│              ├─ video
│              └─ .ytp-chrome-bottom …  .ytp-size-button（剧场按钮）
└─ #columns
   ├─ #primary  …  #below  ytd-watch-metadata（标题）、评论
   └─ #secondary                                   推荐列表
```

默认模式下 `#movie_player` 在 `#primary` 里的 `#player-container`（绝对定位，带 `view-transition-name: player-resize`）中，`#full-bleed-container` 高度为 0。切到剧场模式后，YouTube 把 `#player-container` 连同播放器移到 `#full-bleed-container` 里，所以两种模式下播放器的占位容器都是 `ytd-watch-flexy #player-container`。

默认模式的播放器高度上限是 `--ytd-watch-flexy-max-player-height`（`100vh - 48px - 12px - 48px`），比一屏矮。1200×800 窗口实测播放器 822×462，从 y=60 开始，页面滚动 475px 后整块滚出可视区。

### 2.2 剧场容器的高度规则

YouTube 样式表里和高度有关的规则（`ytd-watch-flexy` 的属性决定哪条生效）：

| 条件 | 规则 |
| --- | --- |
| `[full-bleed-player]` | `height: 56.25vw; max-height: calc(100vh - 169px); min-height: 480px` |
| `[full-bleed-player][respect-aspect-ratio]:not([fullscreen])` | `height` 按视频宽高比 × `100vw` |
| `[full-bleed-player][theater-match-space-below-player]` | `max-height: calc(100vh - 下方留白 - masthead 高度)` |
| `[full-bleed-player][i-max-theater-mode][theater]:not([fullscreen])` | `height: calc(100vh - masthead 高度); max-height: none`，就是本方案要的效果，但只对实验组开放 |
| `[fullscreen]` | `height: 100vh; max-height: none; min-height: 0` |
| `:not([fullscreen])[theater][full-window-mode_]` | `100vw × 100vh`（YouTube 的网页全屏） |

YouTube 已经有一个"铺满"的实验（`i-max-theater-mode`），说明这个布局在它的组件里是成立的：播放器在容器变高后会正常重排，下方内容跟着下移。

### 2.3 T 键

- YouTube 的快捷键处理不检查 `event.isTrusted`。在 `body`、`ytd-app` 或 `#movie_player` 上派发合成的 `keydown`（`key: 't'`、`keyCode: 84`）都能切换剧场模式。
- 派发在 `document` 上**不生效**，说明 YouTube 的监听挂在元素上，必须派发在元素上。
- 切换是异步的：派发返回时属性还没变，下一帧才变。
- YouTube 处理 T 后不调用 `preventDefault()`（真实按键和合成按键都是 `defaultPrevented: false`），不能用返回值判断是否生效。

### 2.4 Esc 也会退出剧场模式

2026-12 实测，按 Esc 会让 YouTube 退出剧场模式（在页面顶部和滚动到下方时都会）。这是 YouTube 自己的行为，客户端不拦截：客户端只在小窗状态下处理 Esc（方案 8.9），其他时候 Esc 照常交给 YouTube。

### 2.5 剧场模式的记忆

YouTube 在剧场模式下写 Cookie `wide=1`（域 `.youtube.com`），下次打开视频时直接进剧场模式。播放页分区里能看到这个 Cookie，但打开下一个视频时 `syncPlayerSession()` 会清空播放页分区再从主分区复制，`wide` 被清掉（见 8.1）。

---

## 3. 方案选型

### 3.1 铺满

| 方案 | 做法 | 结论 |
| --- | --- | --- |
| **A. 覆盖容器高度** | `insertCSS` 把 `#full-bleed-container` 设为 `calc(100vh - 48px)`，去掉最大、最小高度 | **选用**。和 YouTube 的 `i-max-theater-mode` 实验同一个效果，只改一条样式 |
| B. 打开 `i-max-theater-mode` 属性 | 在 `ytd-watch-flexy` 上加这个属性 | 不选。属性由 YouTube 的组件维护，可能被它自己重置；规则里的 `--ytd-masthead-height-accounting-for-hidden` 也要另外核对 |
| C. 改 `--ytd-watch-flexy-space-below-player` 等变量 | 让 `max-height` 公式算出窗口高度 | 不选。只有带 `theater-match-space-below-player` 时才用这个变量，还有 480px 的最小高度要处理 |

### 3.2 右下角小播放器

| 方案 | 做法 | 结论 |
| --- | --- | --- |
| **A. 把 `#movie_player` fixed 到右下角** | 加类名，CSS 改为 `position: fixed` 和固定尺寸，派发 `resize` 让播放器按新尺寸重排 | **选用**。和小窗、悬浮窗的 `ytdc-fill-player` 是同一个做法（方案 8.6），不换节点，播放、字幕、广告、控制栏都不受影响 |
| B. YouTube 自带的页内小窗（`ytd-miniplayer`） | 触发 YouTube 的 miniplayer | 不选。页内小窗会把页面切回浏览模式，客户端已经隐藏它并拦截 i 键（方案 8.7） |
| C. Picture-in-Picture | `video.requestPictureInPicture()` | 不选。是系统级浮窗，不在页面右下角；需要用户手势，滚动触发不了 |
| D. 复制画面（canvas / 第二个 video） | 在右下角另画一份 | 不选。性能差，DRM 内容画不出来，控制栏要自己做 |

### 3.3 X 键

| 方案 | 做法 | 结论 |
| --- | --- | --- |
| **A. 转发成 T 键** | 在原按键的目标元素上派发一个合成的 `t` 键 | **选用**。由 YouTube 自己决定能不能切、怎么切（全屏、直播、窄窗口等情况和 T 一致），满足"跟 T 一样" |
| B. 点剧场按钮 | `.ytp-size-button.click()` | 不选。按钮在某些状态下不存在或被隐藏，行为和 T 不一定一致；作为兜底又可能和迟到的 T 切换叠加成"切了两次" |

---

## 4. 设计

### 4.1 铺满

```text
┌──────────────────────────────────────────────────────────┐
│ ● ● ●  [⌂ 打开主界面] ← → ⟳      视频标题…      📌 ⧉ ⚙ │ 48px header
├──────────────────────────────────────────────────────────┤
│                                                          │
│                                                          │
│                  播放器（100vh - 48px）                   │
│                  画面按比例居中，黑边                      │
│                                                          │
│  ▶ ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━  控制栏              │
└──────────────────────────────────────────────────────────┘
   ↓ 向下滚动
   标题、频道、简介 │ 推荐列表
   评论            │
```

`player.css`：

```css
html:not(.ytdc-html-fullscreen) ytd-watch-flexy[full-bleed-player][theater]:not([fullscreen]):not([full-window-mode_]) #full-bleed-container {
  height: calc(100vh - 48px) !important;
  max-height: none !important;
  min-height: 0 !important;
}
```

- 播放器全屏（`[fullscreen]`、`ytdc-html-fullscreen`）和 YouTube 的网页全屏（`[full-window-mode_]`）有自己的尺寸，排除。
- 去掉 480px 最小高度：多窗口模式播放窗口最小 640×400，视口高 352px，按最小高度会超出一屏。
- 48px 是 CSS 像素，缩放后跟 header 一起缩放（方案 17.7），不用换算。
- 窗口全屏（macOS 绿色按钮，`ytdc-fullscreen`）时 header 仍在，规则不变。

### 4.2 右下角小播放器

**触发条件**（全部满足时显示）：

| 条件 | 原因 |
| --- | --- |
| `ytd-watch-flexy` 不带 `fullscreen`、`hidden` | 全屏时 YouTube 自己处理滚动；`hidden` 说明站内跳到了 Shorts 等页面 |
| 没有 `document.fullscreenElement` | 同上 |
| 不在客户端小窗、悬浮窗（`player:state` 的 `mini`、`float`） | 两者由 `ytdc-fill-player` 铺满接管播放器 |
| 占位容器 `ytd-watch-flexy #player-container` 高度不为 0，下边缘 ≤ 48px | 播放器整块滚到 header 下面。量占位容器而不是播放器本身：播放器 fixed 到右下角后，占位容器仍在原位、保持原尺寸 |

默认模式和剧场模式用同一条规则，区别只在什么时候满足：

| 模式 | 播放器高度 | 显示小播放器时的滚动距离（1200×800 窗口） |
| --- | --- | --- |
| 剧场 | `100vh - 48px`，正好一屏 | 752px，滚过一屏 |
| 默认 | 最高 `100vh - 108px`，不到一屏 | 475px，播放器刚好滚出可视区 |

默认模式没有等滚满一屏才显示：播放器滚出去以后到滚满一屏之间还有约 280px，这段时间页面上看不到视频。按"播放器整块滚出可视区"判断，两种模式下视频都不会从屏幕上消失。

**状态**：

```mermaid
stateDiagram-v2
    state "默认模式" as Default
    state "剧场：铺满" as Full
    state "剧场：右下角" as Corner
    state "小窗 / 悬浮窗" as Fill

    state "默认：右下角" as DefaultCorner

    [*] --> Default
    Default --> Full: T / X / 剧场按钮
    Full --> Default: T / X / Esc / 剧场按钮
    Default --> DefaultCorner: 播放器滚出可视区
    DefaultCorner --> Default: 滚回（回到顶部按钮、页内切换视频）
    Full --> Corner: 滚过一屏
    Corner --> Full: 滚回（回到顶部按钮、页内切换视频）
    Corner --> Default: T / X / Esc（切回默认模式后按默认模式的位置重新判断）
    Full --> Fill: S、回到主界面
    Corner --> Fill: S、回到主界面（先撤掉右下角样式）
    DefaultCorner --> Fill: S、回到主界面（先撤掉右下角样式）
    Fill --> Full: 退出小窗、恢复（小窗会把页面滚回顶部）
```

**位置和尺寸**：

```text
                                      ┌──────────────────────┐
                                      │                      │
                                      │   #movie_player      │  宽 min(400px, 40vw, 按可用高度换算)
                                      │   16:9，圆角 12px     │  高 = 宽 × 9/16
                                      │  ▶ ━━━━━━━━━━━  控制栏 │
                                      └──────────────────────┘ ← bottom 84px
                                                       16px
                                                      ┌────┐
                                                      │ ↑  │  回到顶部 44×44，bottom 24px
                                                      └────┘
                                                   right 24px（右边缘对齐）
```

- `bottom: 84px` = 回到顶部按钮的 `bottom 24px` + 高 44px + 间距 16px。显示小播放器时页面必然滚过 100px，回到顶部按钮一定可见，所以总是让出它的位置。
- 宽度 `min(400px, 40vw, (100vh - 48px - 84px - 24px) × 16/9)`：宽窗口最多 400px（和 YouTube 页内小窗相同）；窄窗口不超过 40%；矮窗口按高度收窄，顶边不压到 header。播放器框固定 16:9，竖屏或 4:3 视频由 YouTube 在框里加黑边。
- 播放器按自身元素尺寸排版画面和控制栏，所以切换前后都派发一次 `resize`（方案第 3 节第 11 条）。实测 400×225 时控制栏收窄到 376px。
- `#movie_player` 变成 fixed 后，占位容器仍保持自己的高度：剧场模式由 4.1 给了固定高度，默认模式的 `#player-container` 是绝对定位、尺寸由 YouTube 按列宽算出，都不依赖播放器。页面总高度不变，不会因为布局塌陷改变滚动位置、反复触发显示和隐藏。

**层级**：播放器的祖先带 `view-transition-name`，自成层叠上下文，播放器自己的 `z-index` 出不去：默认模式是 `#player-container`，剧场模式是 `#player-full-bleed-container`。实测不处理时，右下角的点击落在后面的推荐列表缩略图上，画面也被盖住。显示小播放器期间把 `#full-bleed-container`、`#player-full-bleed-container`、`#player-container` 的 `z-index` 设为 2100：

| 层 | z-index |
| --- | --- |
| 客户端 header、窗口三键 | 2147483000 |
| 回到顶部按钮 | 2147482000 |
| YouTube 弹出层（菜单 `tp-yt-iron-dropdown` 实测 2202，`ytd-popup-container` 下的对话框） | 2200 起 |
| **右下角小播放器的祖先容器** | **2100** |
| 页面内容（推荐列表、评论） | auto |

所以推荐列表、评论盖不住小播放器，YouTube 的菜单和对话框仍然盖在它上面。这些容器此时已经滚到 header 下面，抬高它们不会盖住别的东西。

**监听**：

| 事件 | 用途 |
| --- | --- |
| `window` 捕获阶段 `scroll`，合并到下一帧 | 滚动位置变化 |
| `ytd-watch-flexy` 的 `theater`、`fullscreen`、`hidden` 属性（`MutationObserver`） | T、X、Esc、剧场按钮、站内跳转 |
| `resize`、`fullscreenchange`、`yt-navigate-finish` | 窗口尺寸变化、全屏、页内切换视频（滚动归零、节点可能重建） |
| `player:state` | 进入小窗、悬浮窗前先撤掉右下角样式 |

`player:state` 的处理顺序：先调用 `corner.setState()` 撤掉 `ytdc-corner-player`，再执行小窗、悬浮窗的 `applyLayout()` 挂上 `ytdc-fill-player`，两套 fixed 样式不会同时作用在播放器上。

### 4.3 X 键

在播放页现有的 `keydown` 捕获监听里（方案 8.9）加一个分支：

```ts
else if (k === 'x' || k === 'X') {
  if (!e.repeat && !state.mini && !state.float && !isShorts()) theater.toggle(e)
}
```

- `toggle()` 在原按键的目标元素上派发 `keydown`（`key: 't'`、`code: 'KeyT'`、`keyCode: 84`、`bubbles`、`composed`）。原来的 X 事件照常 `stopImmediatePropagation()` + `preventDefault()`，YouTube 收不到 X。
- 和 T 共用同一套前提：输入框、评论框里不响应（`isEditable`），带 Cmd、Ctrl、Alt 的组合键不处理。
- 按住不放只切一次。T 是 YouTube 处理的，按住时的行为由 YouTube 决定，客户端不管。
- 小窗、悬浮窗、Shorts 只拦截不转发：前两者播放器铺满窗口，Shorts 没有剧场模式。
- X 目前不是 YouTube 的快捷键，拦截它不影响播放器。

**失效检测**：派发 1s 后，`ytd-watch-flexy` 的 `theater` 属性还没变，并且剧场按钮可见（排除全屏、窄窗口等 YouTube 本来就不让切的状态），写一条 `[page:player] [theater] X 键转发的 T 键没有切换剧场模式…` 告警，每个页面只写一次。只留痕不补救，理由见 3.3。

---

## 5. 模块

```mermaid
flowchart LR
    subgraph Preload["播放页 preload（隔离世界）"]
        Index["player/index.ts<br/>player:state、keydown"]
        Corner["player/corner-player.ts<br/>initCornerPlayer()：右下角判断"]
        Theater["player/theater.ts<br/>toggleTheater()：X 键转发"]
        ToTop["player/to-top.ts<br/>回到顶部"]
    end
    CSS["shared/css/player.css<br/>铺满、右下角、层级"]
    YT["YouTube 页面<br/>ytd-watch-flexy、#movie_player"]
    Index -->|"setState(state)"| Corner
    Index -->|"toggleTheater(e)"| Theater
    Corner -->|"ytdc-corner、ytdc-corner-player"| YT
    Theater -->|"合成 t 键"| YT
    CSS -.->|"insertCSS"| YT
    ToTop -.->|"bottom 24px，小播放器在它上方"| CSS
```

| 文件 | 内容 |
| --- | --- |
| `src/render/player/corner-player.ts` | `initCornerPlayer()`，返回 `setState(state)`；默认模式、剧场模式共用 |
| `src/render/player/theater.ts` | `toggleTheater(e)`：X 键转发成 T |
| `src/render/player/index.ts` | 顶层创建 `corner`；`applyState` 里先调 `corner.setState`；keydown 加 X |
| `src/render/shared/css/player.css` | 4.1 铺满、4.2 位置尺寸和层级 |
| `src/render/shared/selectors.ts` | `theaterContainer`、`playerContainer`、`theaterButton` |
| `src/render/settings/App.vue`、`src/shared/i18n/*.json` | 快捷键列表加"剧场模式 / 恢复：X、T" |

不新增 IPC 通道和设置项。右下角状态只存在页面里，不进 `PlayerHost.state`。

---

## 6. 风险与兜底

| 风险 | 表现 | 兜底 |
| --- | --- | --- |
| `theater`、`full-bleed-player` 属性或 `#full-bleed-container` 改名 | 剧场模式退回 YouTube 默认高度 | 没有报错，播放不受影响。选择器集中在 `selectors.ts`，样式在 `player.css` |
| `#player-container` 改名 | 不出现右下角小播放器 | 同上 |
| YouTube 开始检查 `isTrusted` 或改了 T 键 | X 键不生效 | `[theater]` 告警；T 和剧场按钮不受影响 |
| YouTube 给播放器的祖先加 `transform`、`contain` 等 | `position: fixed` 以祖先为基准，小播放器位置错乱 | 用 `drive-player-page` skill 的剧场场景复测（第 7 节） |
| YouTube 弹出层 z-index 降到 2100 以下 | 菜单被小播放器盖住 | 同上，场景里有这一项检查 |

---

## 7. 验证

自动化场景放在 `.claude/skills/drive-player-page/`（`scenario-theater.mjs`），用法见同目录 `SKILL.md`。覆盖：

0. 默认模式：播放器还露出一部分时不显示小播放器，整块滚出后显示；位置尺寸、可点击、不挡回到顶部按钮、占位容器不塌陷；回到顶部恢复原位。
1. X 进入、退出剧场模式；剧场容器从 y=48 开始、高度为窗口减 48px；标题在第一屏之外。
2. 滚动不到一屏时不显示小播放器；滚过一屏后显示，位置、尺寸、画面和控制栏重排、可点击、回到顶部按钮可见不被遮挡、header 在最上层。
3. 深滚动（推荐列表、评论继续加载）后位置不变；YouTube 菜单的 z-index 高于 2100。
4. 回到顶部恢复铺满；小播放器状态下按 T 退出剧场后，按默认模式的位置重新判断。
5. 小播放器状态下进入客户端小窗（S）由铺满接管，退出（Esc）后布局正常。
6. 窄窗口按 40vw 收窄；页内切换视频后回到铺满。

单窗口、多窗口两种模式，缩放 125% + 深色主题都要跑一遍。结果记录在 [2026-12-14-theater-mode_changes.md](2026-12-14-theater-mode_changes.md)。

---

## 8. 已知限制

### 8.1 打开下一个视频时剧场模式不保留

YouTube 用 Cookie `wide=1` 记住剧场模式（2.5）。打开播放页（以及从主界面打开下一个视频）前，`syncPlayerSession()` 会清空播放页分区再从主分区复制 Cookie，播放页里写下的 `wide` 被清掉，所以从主界面打开的每个视频都从默认模式开始。播放页内点推荐视频、自动连播不经过同步，剧场模式保留。

这是同步机制原有的行为，T 键同样受影响，本次没有改。要保留的话，可以在 `src/main/player-session.ts` 清空前读出播放页分区的 `wide`，复制完再写回。

### 8.2 其他

- Windows、Linux 未实测。逻辑只依赖 CSS 像素和 DOM 属性，没有平台分支；Windows 的经典滚动条占视口宽度，`right: 24px` 以视口为准，不会压到滚动条。
- 登录状态未测。登录后播放页多了会员、频道等按钮，剧场容器和播放器结构相同。
- 直播带聊天室时，YouTube 在剧场模式下把聊天放进 `#full-bleed-container` 右侧，聊天区高度跟着变成窗口减 48px；滚过一屏后只有播放器移到右下角，聊天留在原位，未单独验证。
- 小播放器会盖住右下角 400×225 范围内的推荐卡片和评论，和 YouTube 页内小窗相同的取舍；滚回播放器或进入剧场模式后回到顶部即可。
