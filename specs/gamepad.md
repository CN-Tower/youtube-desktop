# YouTube Desktop 手柄操作技术方案

| 项目 | 内容 |
| --- | --- |
| 状态 | 方案，2026-12-17，未实现。第 3.1 节在 macOS（Electron 45.6.1）上实测，没有接真实手柄；要真实手柄才能确认的事项列在 3.2，由 M0 验证 |
| 读者 | YouTube Desktop 的开发和评审者。默认已读过 [docs/architecture.md](../docs/architecture.md) |
| 关联文档 | [docs/youtube-desktop.md](../docs/youtube-desktop.md)（文中"方案 x.y"）、[theater-mode.md](theater-mode.md)（"theater x.y"）、[ad-block.md](ad-block.md)（"ad-block x.y"）；实现后的改动清单写在 `gamepad_changes.md` |
| 本文编号 | 代码注释引用本文时写"gamepad x.y" |

**结论**：主页面、播放页、内置浏览器壳页在 preload 的隔离世界里用 Gamepad API 读手柄。主进程按"前台窗口里最上面显示的页面"指定唯一一个响应的页面，用 `gamepad:state` 推送，其它页面不轮询。按键先换成标准布局的逻辑按钮（十字键和左摇杆合并，按住重复），再按页面和场景映射成动作。焦点移动、滚动、手柄菜单在页面里完成；点击和 YouTube 快捷键（k、j、l、f、方向键等）由主进程用 `webContents.sendInputEvent` 发成可信输入（`gamepad:input`），这样能进全屏，也和真实键鼠走同一条处理路径；回到主界面、小窗、切换页面等复用现有 IPC。焦点用客户端画的焦点框表示，不改 DOM 焦点，也不移动系统鼠标；目标是页面上可点的元素，视频卡片整体算一个。不引入原生模块，不新增会话权限。设置里可以关闭手柄操作，也可以把确认键设成下方键或右方键。内置浏览器里的站外网页只支持滚动和 header 上的按钮。

---

## 1. 背景与目标

### 1.1 需求

客户端支持手柄操作：不用键盘鼠标，只用游戏手柄就能在主界面找视频、打开播放、控制播放，并在页面之间切换。

### 1.2 目标

1. **插上就能用**：Chromium 识别为标准布局（`Gamepad.mapping === 'standard'`）的手柄不用设置。Xbox、PlayStation、Switch Pro 手柄在 Chromium 里一般是标准布局（M0 确认）。
2. **浏览**：十字键或左摇杆在页面上可点的元素之间移动焦点，确认键点击。视频卡片整体算一个目标，不用在缩略图、标题、频道名之间一格一格地移。
3. **播放控制**：播放 / 暂停、快退 / 快进、全屏、上一个 / 下一个、音量、字幕、剧场模式、小窗。
4. **应用操作**：返回、回到主界面、切换页面（同键盘 B / Ctrl+Tab）、最大化窗口、打开设置，常用的放在按键上，其余集中在手柄菜单里。
5. **只有一个页面响应**：客户端不在前台时不响应；在前台时只由前台窗口里最上面显示的页面响应，被盖住的页面和其它窗口不跟着动。
6. **不干扰键鼠**：动鼠标、按键盘后焦点框自动隐藏，再按手柄时回到原来的位置。
7. **可以关闭**：设置里有开关；确认键可以选下方键（Xbox 的 A、PlayStation 的 ✕）或右方键（Switch 的 A）。

### 1.3 非目标

- 不移动系统鼠标，也不在页面上画虚拟鼠标指针（4.2、4.3）。
- 内置浏览器里的站外网页不做焦点导航：内容页不加载 preload，只支持滚动和壳页 header 上的按钮（9.6）。
- 一期没有屏幕键盘。搜索框只能聚焦，文字要用键盘输入（19）。
- 一期不支持非标准布局的手柄，设置页列出这类手柄并说明不支持（7.6）。
- 不操作 YouTube 播放器自己的设置菜单（画质、倍速子菜单）。倍速用 YouTube 的快捷键调整，放在手柄菜单里。
- 不支持多个手柄分别控制不同窗口。同时连着多个手柄时，都能操作当前页面。
- 登录窗口、加载图，以及下载管理页和本地播放页（download 方案，开发中）一期不接入。
- 不做震动反馈和使用统计。

---

## 2. 现状与约束

| 项 | 现状 | 对方案的影响 |
| --- | --- | --- |
| 页面 | 主界面、播放页是远程的 YouTube 页面，客户端代码跑在 preload 的隔离世界里。内置浏览器的壳页是本地页面（48px header），内容页是站外网页，没有 preload | 读手柄、找目标、画焦点框都放在 `src/render`。站外网页里放不进任何代码 |
| 窗口与视图 | 单窗口模式下主页面、播放视图、浏览器视图叠在主窗口上；播放页和浏览器关闭了后台节流，被盖住也照常渲染（架构 3.1、3.2） | 同一时刻可能有多个可见页面能读到手柄，要由主进程指定一个 |
| 已有快捷键 | 客户端：A、B、S、X、G、Esc（页面捕获监听，方案 8.9、7.11、7.16），Ctrl+Tab（主进程 `before-input-event`）。YouTube：k、j、l、f、m、c、t、←→、Shift+N / Shift+P | 手柄尽量换成这些按键或它们背后的 IPC，不另写一套行为 |
| 用户激活 | 页面里派发的合成事件不产生用户激活（3.1） | 全屏这类要求用户激活的操作，必须用可信输入 |
| YouTube 检查 `isTrusted` | 跳过广告按钮检查（ad-block 架构说明） | 点击统一走可信输入，不用 `element.click()` |
| IPC 与权限 | 通道按角色白名单（架构 5.3）；会话只放行全屏、剪贴板写入、DRM | 新通道要声明角色；不加权限 |
| 设置 modal | 挂在主页面的 closed Shadow DOM 里，`document` 查不到里面的节点 | modal 要把自己的根节点交给手柄模块（8.1） |
| 增量更新 | 引入原生模块（`.node`）后不能走增量更新（[updater-patch.md](../docs/updater-patch.md)） | 不用原生模块读手柄或模拟输入 |

---

## 3. 实测依据

### 3.1 已验证（2026-12-17）

条件：macOS，Electron 45.6.1，单窗口模式，缩放 100%。用 drive-player-page 的启动方式（`YTDC_INACTIVE=1`）打开 `dQw4w9WgXcQ`。场景脚本：[.claude/skills/drive-player-page/scenario-gamepad-input.mjs](../.claude/skills/drive-player-page/scenario-gamepad-input.mjs)。

| # | 测什么 | 结果 |
| --- | --- | --- |
| 1 | youtube.com 上的 Gamepad API | 主页面、播放页的 `navigator.getGamepads()` 都能调用，返回 8 个空位；`isSecureContext` 为 true，`document.featurePolicy.allowsFeature('gamepad')` 为 true。YouTube 的 `Permissions-Policy` 响应头只列了 client hints。结论：不需要会话权限 |
| 2 | 页面里派发 `keydown`（k） | YouTube 切换暂停，和 theater 2.3 的结论一致：YouTube 快捷键不检查 `isTrusted` |
| 3 | 页面里派发 `keydown`、调用 `element.click()` 后的用户激活 | `navigator.userActivation.isActive` 仍为 false；这时调用 `requestFullscreen()` 被拒（`TypeError`） |
| 4 | 主进程 `sendInputEvent` 发按键、点击 | 都产生用户激活。发 k 能切换暂停；在播放按钮中心点击能切换暂停 |
| 5 | `sendInputEvent` 发 ← / →，DOM 焦点在 `body` | 快退 / 快进约 5 秒。j / l 约 10 秒 |
| 6 | `sendInputEvent` 发 ↑ / ↓ | 焦点在 `body` 时页面滚动 40px，音量不变；焦点在 `#movie_player` 时音量 100 → 95 → 100 |
| 7 | `sendInputEvent` 发 `mouseWheel` | `deltaY: -300` 让页面向下滚 300px，Electron 的负值表示向下。紧接在一次点击之后直接发 `mouseWheel`，有一次没有滚动；先发 `mouseMove` 到同一位置再发 `mouseWheel`，重复跑都能滚动 |
| 8 | 首页结构 | 30 个 `ytd-rich-item-renderer`：20 个里面是 `yt-lockup-view-model`，10 个是 Shorts 卡片。一张卡片里可点的有：缩略图链接（`tabindex=-1`）、`role=button` 的 div、标题链接、频道链接、⋮ 按钮。整个首页符合通用可点选择器（8.2）的元素有 230 个，视口内 72 个，其中没被遮挡的 67 个 |

测量上的坑：Playwright 的 `page.evaluate` 走 CDP，执行时带用户手势，调用一次就会让页面获得临时激活，测出来全是 true。测用户激活要在主进程用 `webContents.executeJavaScript(code)`，它的 `userGesture` 参数默认是 false。

### 3.2 要用真实手柄验证（M0）

1. **数据发给哪些页面**：前台窗口里被盖住的页面、非前台窗口里可见的页面、隐藏的页面分别能不能读到。Chromium 的实现是页面不可见时停止下发、可见就下发，不看焦点。如果实测只发给有焦点的页面，第 6 节的裁决照样成立，只是多了一层保险。
2. **手柄什么时候出现**：Chromium 在用户按下手柄上的键之前不暴露手柄（防指纹）。要确认是整个应用按一次之后都能看到，还是每个文档都要按一次。结果决定 6.3 里第一次按键怎么处理。
3. **布局**：常见手柄（Xbox 无线、DualSense、Switch Pro、一款杂牌手柄）在 macOS、Windows 上是否报 `standard`，按钮序号是否和 7.1 一致；Switch Pro 的下方键（B）是不是 0 号。
4. **主页键**：macOS 上会不会被系统拿走（打开"游戏"应用或启动台），Windows 上 Xbox 键会打开 Game Bar。
5. **缩放**：125%、75% 下 `sendInputEvent` 的坐标换算（10.2）。
6. **悬停残留**：点击后补发 `mouseLeave`，能否清掉悬停状态（缩略图悬停效果、播放器控制栏不自动隐藏）。
7. **Shorts 和选择器**：Shorts 页上 k、↑ / ↓ 是否生效；卡片 ⋮ 按钮要不要悬停才出现；YouTube 菜单、对话框的选择器；`Shift+.` / `Shift+,` 用 `sendInputEvent` 怎么写。

---

## 4. 方案选型

### 4.1 在哪里读手柄

| 方案 | 做法 | 结论 |
| --- | --- | --- |
| **A. 每个页面自己读，主进程指定谁响应** | 主页面、播放页、壳页的隔离世界里用 Gamepad API；主进程推送"现在由你响应"，只有被指定的页面轮询 | **选用**。不加 webContents，不加原生依赖；页面本来就要找目标、画焦点框，读和用放在同一处 |
| B. 专门的隐藏页面读，再转发 | 加一个本地页面读手柄，经主进程转给目标页面 | 不选。Chromium 不给不可见的页面下发手柄数据，这个页面必须挂在每个窗口上，保持可见（至少 1×1）并且在最上层，还要跟着窗口模式和视图叠放顺序维护；输入也要多转一次 |
| C. 主进程用原生模块读（SDL、HID） | 主进程直接读设备 | 不选。原生模块不能走增量更新，还要按 CPU 架构分别打包；Chromium 已经做好了各平台的设备适配和布局映射 |

### 4.2 怎样执行动作

| 方案 | 做法 | 结论 |
| --- | --- | --- |
| **A. 页面里能做的在页面里做，其余由主进程发可信输入** | 焦点移动、滚动、菜单在页面里；点击和 YouTube 快捷键由主进程对该页面的 webContents 调用 `sendInputEvent` | **选用**。可信输入带用户激活，全屏能进（3.1）。和真实键鼠走同一条路：YouTube 的快捷键、客户端的捕获监听、`before-input-event` 都照常处理 |
| B. 全部在页面里派发合成事件 | `dispatchEvent(new KeyboardEvent(...))`、`element.click()` | 不选。没有用户激活，`requestFullscreen` 被拒（3.1）；YouTube 的跳过广告按钮检查 `isTrusted`，以后别的控件也可能检查 |
| C. 移动系统鼠标、模拟系统键盘（nut-js 一类） | 主进程控制真实光标和键盘 | 不选。要用原生模块，问题同 4.1 的 C；macOS 要辅助功能授权，没授权时静默失效；会抢用户的鼠标，还可能点到别的应用 |

### 4.3 焦点怎样表示

| 方案 | 做法 | 结论 |
| --- | --- | --- |
| **A. 客户端画焦点框，自己维护当前目标** | 扫描可点元素，在选中的目标外面画一个 `fixed` 定位的框；不改 DOM 焦点 | **选用**。不影响 YouTube 的键盘处理和焦点样式；卡片可以整体算一个目标；客户端的 closed Shadow DOM 弹层也能用同一套 |
| B. DOM 焦点加 Chromium 内置的空间导航（`--enable-spatial-navigation`） | 方向键在可聚焦元素之间移动 DOM 焦点 | 不选。开关作用于整个应用，键盘用户的方向键也被接管，和 YouTube 的 ←→ 快退快进冲突；YouTube 卡片里的可聚焦元素拆得很细，缩略图链接还是 `tabindex=-1`（3.1） |
| C. 页面上画虚拟指针，用摇杆移动 | 指针加确认键点击 | 不作为主要方式。在视频网格里移动指针比跳焦点慢得多。可以作为站外网页的后续方案（19） |

---

## 5. 总体设计

### 5.1 模块与数据流

```mermaid
flowchart LR
    subgraph Page["页面隔离世界（main / player / browser 角色）"]
        GP["navigator.getGamepads()<br/>requestAnimationFrame 轮询"]
        TR["PadTracker<br/>src/shared/gamepad.ts<br/>逻辑按钮、边沿、按住重复"]
        MAP["按键映射<br/>页面 × 场景 → 动作"]
        NAV["焦点导航<br/>layers · targets · spatial-nav"]
        RING["焦点框 · 手柄菜单"]
        ACT["页面动作<br/>滚动、打开菜单、关闭弹层"]
    end
    subgraph Main["主进程"]
        OWN["gamepad.ts<br/>由谁响应（第 6 节）"]
        INP["gamepad:input<br/>校验后 sendInputEvent"]
        OLD["现有处理<br/>player:go-main、window:switch、nav:back …"]
    end
    OWN -->|"gamepad:state"| GP
    GP --> TR --> MAP
    MAP --> NAV --> RING
    MAP --> ACT
    MAP -->|"点击、YouTube 快捷键"| INP
    MAP -->|"应用操作"| OLD
    INP -->|"可信鼠标 / 键盘事件"| Page
```

- 判断"由谁响应"、生成可信输入都在主进程，其余都在页面里。
- `src/shared` 里放纯计算：按键状态机、映射表、方向选择算法、可信按键白名单。它们不依赖 DOM，用单元测试覆盖。

### 5.2 一次按键的处理

以主界面按确认键打开一个视频为例：

```mermaid
sequenceDiagram
    autonumber
    participant Pad as 手柄
    participant P as 主页面·隔离世界
    participant R as IpcRouter
    participant G as main/gamepad.ts
    participant YT as 主页面·YouTube

    Pad->>P: 下一帧 getGamepads() 读到 0 号键按下
    P->>P: PadTracker 产生 confirm 按下事件
    P->>P: 场景为"页面"，动作为 confirm；目标是一张卡片，取缩略图链接的中心
    P->>R: gamepad:input { type: 'click', x, y }（CSS 像素）
    R->>G: 角色 main，顶层 frame，youtube.com
    G->>G: 调用方是当前响应页面；坐标在视口内
    G->>YT: sendInputEvent mouseMove → mouseDown → mouseUp → mouseLeave（坐标 × 缩放）
    YT->>YT: 可信点击走 YouTube 路由，现有视频拦截交给播放页（架构 6.3）
```

播放页按 Y 进全屏是同一条路：页面发 `gamepad:input { type: 'key', key: 'fullscreen' }`，主进程发 f 键，YouTube 带着用户激活调用 `requestFullscreen`。

### 5.3 文件

```text
src/shared/gamepad.ts          逻辑按钮、阈值、PadTracker、映射表、GamepadKey 白名单（纯函数）
src/shared/spatial-nav.ts      方向选择算法 pickNext()（纯函数）
src/render/gamepad/
  index.ts                     initGamepad(profile)：gamepad:state、轮询、分发、和键鼠共存
  layers.ts                    导航层：手柄菜单、客户端弹层、YouTube 弹层、页面
  targets.ts                   在一层里扫描候选目标
  scroll.ts                    把目标滚进可视区、右摇杆滚动
  ring.ts                      焦点框
  menu.ts                      手柄菜单（closed Shadow DOM）
  main.ts / player.ts / browser.ts   各页面的场景判断和动作实现（profile）
src/render/shared/css/gamepad.css    焦点框、菜单样式（?inline）
src/main/gamepad.ts            由谁响应、gamepad:state 推送、gamepad:input 处理
```

主页面、播放页、壳页的入口（`startMainPage` 等）各加一行 `initGamepad(profile)`。YouTube 的选择器照旧写在 `src/render/shared/selectors.ts`。

---

## 6. 由谁响应手柄

### 6.1 规则

主进程在 `src/main/gamepad.ts` 里算出唯一的"响应页面"：

| 前台窗口（`BrowserWindow.getFocusedWindow()`） | 响应页面 |
| --- | --- |
| 没有（客户端不在前台、老板键隐藏了窗口） | 无 |
| 主窗口，单窗口模式 | 最上面显示的：浏览器页显示在主窗口上时是壳页；播放页铺满（含整体缩成小窗）时是播放页；其它情况是主页面，悬浮窗也算主界面 |
| 主窗口，多窗口模式 | 主页面 |
| 播放窗口（多窗口，含小窗） | 播放页 |
| 浏览器窗口（多窗口） | 壳页 |
| 登录窗口等其它窗口 | 无 |
| 设置里关闭了手柄操作 | 无 |

单窗口模式下"最上面显示的页面"和 `switchWindow` 判断当前页面的逻辑相同（方案 7.11：浏览器页 → 铺满的播放页 → 主界面）。把这段判断抽成 `frontRole()`，两处共用。

### 6.2 什么时候重新计算

以下任一事件发生后重新计算，结果有变化时推送：

- `app` 的 `browser-window-focus`、`browser-window-blur`。
- 单窗口模式下视图叠放变化：`setMainCovered()` 被调用（播放页铺满或缩成悬浮窗、浏览器页显示或收起）。
- 播放页状态推送（`PlayerHost.pushState()`）：打开、关闭、进出小窗。
- 窗口模式切换后，新页面 `dom-ready`。每个登记了角色的页面在 `dom-ready` 时都补发一次当前状态，页面重新加载后不会丢。
- 设置里的 `gamepad` 有变化。

`gamepad:state` 发给所有登记了 main、player、browser 角色的页面（最多 3 个），每个页面拿到的是 `{ active, confirm }`：`active` 表示自己是不是响应页面，`confirm` 是确认键位置（7.4）。全部推送比只推给变化的两方简单，页面忽略和上次相同的状态。漏发会导致两个页面同时响应，或者都不响应，所以宁可多发。

### 6.3 页面侧的状态

```mermaid
stateDiagram-v2
    state "停用" as Off
    state "等待手柄" as Wait
    state "轮询" as Poll

    [*] --> Off
    Off --> Wait: 收到 active 为 true
    Wait --> Poll: gamepadconnected，或 getGamepads() 里已有手柄
    Poll --> Wait: 全部断开
    Poll --> Off: active 为 false
    Wait --> Off: active 为 false
```

- **轮询**：用 `requestAnimationFrame`，每帧读一次 `navigator.getGamepads()`。页面不可见时 Chromium 本来就不更新手柄数据，rAF 跟着停没有损失。
- **成为响应页面时先记一个基线**：当时已经按着的键算"按住"，要先松开再按下才算一次按键。按选择键切到播放页时，选择键在新页面里还按着，没有基线的话会再切一次。
- **`gamepadconnected` 不记基线**：手柄第一次出现就是因为用户按了键（3.2 第 2 项），这一下要处理。M0 确认每个文档是否都要重新按一次；如果要，就会出现"新页面第一下按键只用来唤醒手柄"，属于可以接受的表现。
- **失去响应资格时**：停掉按住重复的计时，隐藏焦点框（记住目标，回来时还在原处），关闭手柄菜单。

---

## 7. 输入处理

`src/shared/gamepad.ts` 的 `PadTracker` 把每帧读到的原始状态换成逻辑按钮事件，只处理 `mapping === 'standard'` 的手柄。

### 7.1 标准布局

下文的按键名用 Xbox 的标注：

| 序号 | 本文名称 | Xbox | PlayStation | Switch Pro |
| --- | --- | --- | --- | --- |
| 0 | A（下方键） | A | ✕ | B |
| 1 | B（右方键） | B | ○ | A |
| 2 | X（左方键） | X | □ | Y |
| 3 | Y（上方键） | Y | △ | X |
| 4 / 5 | LB / RB | LB / RB | L1 / R1 | L / R |
| 6 / 7 | LT / RT | LT / RT | L2 / R2 | ZL / ZR |
| 8 | 选择键 | View | Create | − |
| 9 | 菜单键 | Menu | Options | + |
| 10 / 11 | L3 / R3（按下摇杆） | | | |
| 12–15 | 十字键 上 / 下 / 左 / 右 | | | |
| 16 | 主页键 | Xbox | PS | Home |
| 轴 0、1 | 左摇杆 x、y（向下为正） | | | |
| 轴 2、3 | 右摇杆 x、y | | | |

主页键不用：macOS 上它可能打开系统的游戏界面，Windows 上 Xbox 键打开 Game Bar（3.2 第 4 项）。L3、R3 一期不用。

### 7.2 摇杆和扳机

- **左摇杆当十字键用**：径向死区 0.25。幅度达到 0.6、并且一个轴明显占优（较大的轴 ≥ 较小的轴 × 1.2）时，算对应方向按下；幅度降到 0.4 以下算松开。按着时换了方向，按"旧方向松开、新方向按下"处理。左摇杆和十字键产生同一组 `up` / `down` / `left` / `right` 逻辑按钮，按"或"合并，重复规则共用。
- **右摇杆**：死区 0.25，输出连续值，用于滚动（8.4）。
- **LT / RT**：标准布局里是模拟量，`value` 达到 0.5 算按下，降到 0.3 以下算松开。

### 7.3 按下、松开和按住重复

每个逻辑按钮产生 `press`、`repeat`、`release` 三种事件。可以重复的动作和间隔：

| 动作 | 首次重复 | 之后每隔 |
| --- | --- | --- |
| 移动焦点 | 400ms | 120ms |
| 快退 / 快进（LT / RT、全屏时的 ← / →） | 400ms | 250ms |
| 音量（全屏时的 ↑ / ↓） | 400ms | 150ms |
| 其余（确认、返回、全屏、切换页面、菜单、上一个 / 下一个等） | 不重复 | |

时间取 rAF 回调的时间戳。重复间隔写在映射表里，不写在 `PadTracker` 里。

### 7.4 确认键位置

设置 `gamepad.confirm`：`south`（默认）时 A 确认、B 返回；`east` 时两者对调，适合习惯 Switch 或日版 PlayStation 布局的用户。对调在 `PadTracker` 的输出端完成，映射表里只有"确认""返回"，不区分物理位置。手柄菜单底部的按键提示和设置页的按键说明跟着对调。

### 7.5 多个手柄

每个手柄单独记上一帧状态、单独做边沿判断，产生的事件合并后分发。同一个物理手柄被驱动工具（Steam Input、DS4Windows）额外映射出一个虚拟手柄时，两者几乎同时按下，合并按"或"处理后只算一次。两个手柄同时按同一个键，也只算一次。

### 7.6 非标准布局

`mapping` 不是 `standard` 的手柄一期忽略：不轮询它，设置页列出它的 `id`，标注"布局不支持"。二期再做按键学习，按 `id` 保存映射（19）。

---

## 8. 焦点导航

### 8.1 导航层

焦点只在最上面打开着的一层里移动，从上到下：

| 层 | 根节点 | 打开的判断 | 关闭方式 |
| --- | --- | --- | --- |
| 手柄菜单 | 自己的 closed shadow root | 菜单显示中 | 返回键、菜单键 |
| 客户端弹层：设置 modal | modal 的 closed shadow root，modal 创建时用 `registerLayer()` 交给手柄模块 | `modal.isOpen()` | 返回键调用 `modal.close()` |
| YouTube 弹层 | `ytd-popup-container` 下可见的菜单（`tp-yt-iron-dropdown`）和对话框（`tp-yt-paper-dialog`）等，选择器写进 `SEL.gamepadPopups`，M0 对照 DOM 定稿 | 有可见的匹配节点 | 返回键发 Esc（可信按键） |
| 页面 | `document`，排除以上各层 | 总是打开 | |

- 一层打开后，第一次方向键选中这一层的初始目标（8.6）。这一层关闭后，焦点回到打开它之前的目标。
- 其它客户端弹层（以后的下载弹层等）用同一个 `registerLayer()` 接入。

### 8.2 候选目标

在当前层里按下面三类找候选。前两类是"整体目标"，它们内部的元素不再单独算候选：

| 类型 | 选择器（写进 `SEL`） | 确认键的动作 |
| --- | --- | --- |
| 播放器 | `#movie_player`、`#shorts-player` | 播放 / 暂停（发 k，不点画面中心，避免点到片尾卡片等覆盖物） |
| 视频卡片 | `ytd-rich-item-renderer`、`yt-lockup-view-model`、`ytd-video-renderer`、`ytd-compact-video-renderer`、`ytd-grid-video-renderer`、`ytd-playlist-panel-video-renderer`、`ytd-reel-item-renderer`、`ytm-shorts-lockup-view-model`。嵌套命中时取最外层 | 点击卡片里的缩略图链接（`a#thumbnail`、`a.yt-lockup-view-model__content-image` 等，找不到时用第一个 `a[href]`）的中心 |
| 通用可点元素 | `a[href]`、`button`、`select`、`textarea`、`input:not([type="hidden"])`、`[contenteditable="true"]`、`[contenteditable=""]`、`[tabindex]:not([tabindex="-1"])`，以及 `role` 为 `button`、`link`、`tab`、`option`、`menuitem`、`menuitemradio`、`menuitemcheckbox`、`checkbox`、`radio`、`switch` 的元素。嵌套命中时取外层 | 点击元素中心；`select` 见 9.5 |

过滤条件：

- 有布局（`getClientRects()` 非空），宽高都不小于 8px，`visibility` 不是 `hidden`；`disabled` 的不算。
- 不在 `[inert]`、`[aria-hidden="true"]`、`[hidden]` 里面，不在焦点框和手柄菜单自己的节点里。
- 水平方向和视口有交集；垂直方向在"视口上方一屏到下方两屏"的范围内。超出范围的不扫描：YouTube 评论区、长列表的节点可能上千个。
- 不检查遮挡：被固定 header 盖住的目标，选中后滚进可视区就能看到。弹层造成的遮挡由 8.1 的分层处理。

每个候选记一个**区域**，用于 8.3 的同区域优先：header（YouTube masthead、客户端 header）、左侧菜单（`tp-yt-app-drawer`、`ytd-mini-guide-renderer`）、内容区（`ytd-page-manager`）、其它。

扫描只在按方向键时做，同一帧里复用结果；结果缓存 200ms。

### 8.3 方向选择

`src/shared/spatial-nav.ts`：

```ts
export interface NavRect { x: number; y: number; w: number; h: number }
export type NavDir = 'up' | 'down' | 'left' | 'right'
/** 返回候选的下标，没有合适的返回 -1（gamepad 8.3） */
export function pickNext(from: NavRect, dir: NavDir, cands: readonly { rect: NavRect; region: string }[], fromRegion: string): number
```

以向下为例：

1. **方向过滤**：候选中心比当前中心低 4px 以上，并且候选下沿低于当前下沿。第二个条件排除包住当前目标的大元素。
2. **距离**：主轴距离 `major = max(0, 候选上沿 − 当前下沿)`；副轴距离 `minor` = 两者在水平方向上中心的距离。
3. **同行、同列优先**：候选和当前目标在副轴上的投影有重叠，就算同列。只要同列里最近的候选，`major` 不超过所有候选的最小 `major` 加上当前目标的高度，就只在同列候选里选。这样在网格里按下键会落到正下方那张卡片，不会因为斜下方的卡片离得近而跳过去。
4. **打分**：`major² × 13 + minor²`，取最小（权重同 Android 的 FocusFinder，主轴距离优先）。
5. **同区域优先**：先只看和当前目标同一区域、`major` 不超过一屏的候选，没有再看全部。效果是首页第一列按左键进左侧菜单，第一行按上键先到分类标签，再按上键才到 header；在左侧菜单里上下移动不会跳进内容区。

单元测试用矩形夹具覆盖：三列网格、左侧菜单加网格、一行小按钮、播放器加右侧推荐列、包含关系、空结果。

### 8.4 滚动

- **把目标滚进可视区**：可视区上沿是固定 header 的下沿（主界面取 `#masthead-container` 的实际位置，播放页取客户端 48px header），下沿是视口底部。目标不完全在里面时，滚动它最近的可滚动祖先（`overflow-y` 为 `auto` / `scroll` 并且内容超出），没有就滚 `document.scrollingElement`，让目标离边缘 24px；目标比可视区还高时对齐上沿。用 `behavior: 'smooth'`，焦点框每帧跟着目标走（8.5）。
- **到头了**：向下没有候选、页面还能往下滚时，先滚一屏，300ms 后重新扫描。首页、搜索结果是滚动加载的，YouTube 在接近底部时加载下一批。向上同理。
- **右摇杆**：滚动焦点目标所在的可滚动区域，没有目标时滚整个页面。速度 `((幅度 − 0.25) / 0.75)² × 2000` px/s，按帧间隔累加。滚动不移动焦点；原来的目标滚出可视区后，下一次方向键从可视区里离它最近的目标开始。
- **LB / RB 翻页**（主界面）：滚动可视区高度的 85%，焦点移到新可视区里离原位置最近的目标。

### 8.5 焦点框

- 一个 `div#ytdc-gamepad-ring`，挂在 `<html>` 下（和设置 modal 的宿主同一个做法），`position: fixed`、`pointer-events: none`，`z-index` 高于设置 modal（2147482500）。
- 显示期间每帧读一次目标的 `getBoundingClientRect()` 更新位置，目标被滚动、重新布局时框跟着动。圆角取目标的 `border-radius`，最小 8px。
- 颜色用 YouTube 的强调蓝（浅色 `#065fd4`，深色 `#3ea6ff`），3px 实线，外加一圈半透明黑描边，在缩略图上也看得清。主题跟随 `watchTheme`。
- 播放器全屏时只有全屏元素的子树会渲染，焦点框看不到，这时也不需要它：全屏场景的方向键用来快退快进和调音量（9.4）。
- 类名、ID、CSS 变量用 `ytdc-` 前缀，样式放 `src/render/shared/css/gamepad.css`。

### 8.6 初始焦点、保持与重置

- **第一次按方向键**（焦点框还没显示）：先显示焦点框。原来的目标还在可视区里就用它；否则选初始目标：页面层取内容区里第一张可见的卡片，没有就取内容区第一个候选，再没有就取第一个候选；设置 modal 取当前分组的标签按钮；YouTube 弹层、手柄菜单取第一项。这一下只显示，不移动。
- **YouTube 站内跳转**（`yt-navigate-finish`）后重新选初始目标，焦点框保持当前的显示状态。
- **目标被 YouTube 重新渲染掉**（节点不在文档里了）：取离它最后位置最近的候选。
- 不移动 DOM 焦点，也不加 `:focus` 样式。可信点击之后 DOM 焦点会落在被点的元素上，这是浏览器的正常行为。

### 8.7 和键盘鼠标共存

- 真实的鼠标移动（`pointermove` 位移超过 2px）、真实按键（`keydown`）发生时隐藏焦点框，记住目标。
- 手柄自己发的可信输入也会触发这些事件。页面在发 `gamepad:input` 前记下"预期的输入"（点击的坐标、按键名），300ms 内匹配上的事件不算用户操作。
- 焦点在输入框里时（`isEditable()`，比如用 Y 聚焦了搜索框），发 YouTube 快捷键前先让输入框失焦，否则 k 之类的字母会被打进输入框。方向键在输入框里照常移动焦点框，确认键聚焦输入框。

---

## 9. 按键映射

映射表放在 `src/shared/gamepad.ts`，结构是"页面 × 场景 × 逻辑按钮 → 动作"。场景由各页面的 profile 判断，优先级：手柄菜单 → 弹层（8.1）→ 播放器铺满窗口（全屏、小窗）→ 焦点在 Shorts 视频上 → 页面。下面的表只列和上一级不同的部分。

### 9.1 所有页面

| 按键 | 动作 |
| --- | --- |
| 十字键 / 左摇杆 | 移动焦点，按住重复 |
| A | 确认：按 8.2 的规则点击焦点目标 |
| B | 返回（9.7） |
| 菜单键 | 打开 / 关闭手柄菜单（第 11 节） |
| 选择键 | 切到下一个打开着的页面，同键盘 B / Ctrl+Tab（`window:switch`，方案 7.11） |
| 右摇杆 | 滚动（8.4） |

### 9.2 主界面

| 按键 | 动作 |
| --- | --- |
| X | 焦点在视频卡片上时，打开卡片的"更多操作"菜单（点击卡片里的 ⋮ 按钮）。⋮ 按钮要悬停才出现时，先发一次 `hover` 到卡片中心，等两帧再量位置（3.2 第 7 项） |
| Y | 焦点移到 YouTube 搜索框并聚焦。一期要用键盘输入 |
| LB / RB | 上翻 / 下翻一屏（8.4） |
| LT / RT | 不使用 |

主界面是禁止播放的（方案 7.9），确认键点开的视频照常由视频拦截交给播放页。

### 9.3 Shorts（主界面的 `/shorts/`）

Shorts 留在主界面播放（方案 7.14）。焦点默认在 Shorts 视频上：

| 场景 | 按键 | 动作 |
| --- | --- | --- |
| 焦点在 Shorts 视频上 | ↑ / ↓ | 上一个 / 下一个（发 ↑ / ↓，3.2 第 7 项） |
| 焦点在 Shorts 视频上 | ← / → | 移动焦点到右侧的点赞、评论等按钮 |
| 任意 | A（在视频上）、X | 播放 / 暂停（k） |
| 任意 | LB / RB | 上一个 / 下一个，同 ↑ / ↓ |

焦点在右侧按钮列里时，↑ / ↓ 照常在按钮之间移动，← 回到视频。

### 9.4 播放页

| 场景 | 按键 | 动作 | 可信按键 |
| --- | --- | --- | --- |
| 页面 | X | 播放 / 暂停 | k |
| 页面 | Y | 进入 / 退出全屏 | f |
| 页面 | LT / RT | 快退 / 快进 10 秒，按住重复 | j / l |
| 页面 | LB / RB | 上一个 / 下一个视频。上一个只在播放列表里有效，这是 YouTube 的行为 | Shift+P / Shift+N |
| 铺满窗口（全屏、小窗） | ← / → | 快退 / 快进 5 秒，按住重复 | ← / → |
| 铺满窗口 | ↑ / ↓ | 音量 +5% / −5%，按住重复 | ↑ / ↓ |
| 铺满窗口 | A | 播放 / 暂停 | k |
| 铺满窗口 | 菜单键 | 先退出全屏或小窗，再打开手柄菜单：菜单画在文档上，全屏时显示不出来，小窗里也放不下 | |

- 发播放器按键之前，焦点不在播放器里时先把 DOM 焦点给 `#movie_player`（`preventScroll`）。↑ / ↓ 要焦点在播放器上才调音量（3.1 第 6 项），←→ 也不会被焦点所在的滑块等控件吃掉。
- 窗口模式（非全屏、非小窗）下的音量在手柄菜单里调。
- 单窗口模式的悬浮窗算在主界面上（6.1），按选择键或菜单里的"打开播放页"回到播放页。

### 9.5 弹层

| 层 | 按键 | 动作 |
| --- | --- | --- |
| YouTube 菜单、对话框 | 方向键、A | 在弹层里移动、点击 |
| YouTube 菜单、对话框 | B | 关闭（Esc） |
| 设置 modal | 方向键、A | 在控件之间移动；A 点击按钮、开关、单选项，聚焦文本框（需要键盘输入） |
| 设置 modal | 焦点在下拉框上时 ← / → | 切到上一个 / 下一个选项：改 `selectedIndex` 后派发 `change`。不点击下拉框：macOS 上会弹出系统原生菜单，手柄操作不了 |
| 设置 modal | LB / RB | 切到上一个 / 下一个设置分组（modal 提供 `switchTab(±1)`） |
| 设置 modal | B | 关闭设置 |
| 手柄菜单 | ↑ / ↓、A、B、菜单键 | 选择、执行、关闭、关闭 |

### 9.6 内置浏览器

响应页面是壳页（6.1）。站外网页里没有客户端代码，只能从外面滚动它：

| 按键 | 动作 |
| --- | --- |
| ← / → | 在 header 的按钮之间移动焦点 |
| ↑ / ↓ | 网页向上 / 向下滚动 120px，按住重复 |
| 右摇杆 | 滚动网页 |
| A | 点击 header 上的焦点按钮 |
| B | 网页能后退时后退（`browser:back`），否则回到主界面（`browser:go-main`） |
| LB / RB | 后退 / 前进 |
| 选择键 | 切换页面（`window:switch` 的角色加上 browser） |
| 菜单键 | 不使用：壳页只有 48px 高，放不下菜单；菜单里的操作 header 上都有按钮 |

网页滚动用 `gamepad:input { type: 'wheel' }`，主进程在内容视图的中心发 `mouseWheel`（10.2）。不给站外网页发点击和按键。

### 9.7 返回键

按顺序找第一个成立的条件：

| 页面 | 顺序 |
| --- | --- |
| 主界面 | 1. 手柄菜单开着：关闭 → 2. 设置 modal 开着：关闭 → 3. YouTube 弹层开着：Esc → 4. 焦点在输入框里：失焦 → 5. 能后退：`nav:back` → 6. 无动作 |
| 播放页 | 1. 手柄菜单：关闭 → 2. YouTube 弹层：Esc → 3. 播放器全屏：Esc，由 YouTube 退出全屏 → 4. 小窗：`player:exit-mini` → 5. 输入框：失焦 → 6. 回到主界面：`player:go-main`（单窗口缩成悬浮窗，多窗口把主窗口提到前面） |
| 内置浏览器 | 见 9.6 |

播放页不在其它情况下发 Esc：Esc 会让 YouTube 退出剧场模式（theater 2.4）。

---

## 10. 执行动作

### 10.1 在页面里完成的

移动焦点、显示焦点框、滚动、打开和关闭手柄菜单、关闭客户端弹层、让输入框失焦、聚焦搜索框、设置 modal 里切换下拉框的选项。这些都是客户端自己的 DOM 操作，不需要用户激活，也不经过主进程。

### 10.2 可信输入：`gamepad:input`

```ts
/** 手柄发起的可信输入（gamepad 10.2）。坐标是调用方视口内的 CSS 像素 */
export type GamepadInput =
  | { type: 'click'; x: number; y: number }
  | { type: 'hover'; x: number; y: number }
  | { type: 'key'; key: GamepadKey }
  /** 只有 browser 角色可用：滚动内置浏览器的内容视图，dy 为正表示向下 */
  | { type: 'wheel'; dx: number; dy: number }

/** 白名单：页面只能说"要哪个动作"，具体按键由主进程决定 */
export type GamepadKey =
  | 'play-pause' | 'seek-back-10' | 'seek-forward-10' | 'seek-back-5' | 'seek-forward-5'
  | 'volume-up' | 'volume-down' | 'fullscreen' | 'mute' | 'captions' | 'theater'
  | 'next' | 'previous' | 'speed-up' | 'speed-down' | 'escape' | 'arrow-up' | 'arrow-down'
```

主进程的处理（`src/main/gamepad.ts`）：

1. **校验**：调用方必须是当前响应页面（6.1），否则丢弃；`x`、`y` 是有限数，换算后落在调用方视图的范围内；`key` 在白名单里；`wheel` 只接受 browser 角色，`|dx|`、`|dy|` 不超过 2000；每个页面每秒最多 120 次，超出丢弃。被拒时写 `[gamepad] rejected …`，同一原因每个页面只写一次。
2. **点击**：坐标乘以 `wc.getZoomFactor()` 后取整，依次发 `mouseMove`、`mouseDown`（左键，`clickCount: 1`）、`mouseUp`、`mouseLeave`。最后的 `mouseLeave` 用来清掉悬停状态（3.2 第 6 项）。`hover` 只发 `mouseMove`。
3. **按键**：查 `GAMEPAD_KEYS` 得到 `keyCode` 和修饰键，依次发 `keyDown`、`char`（可打印字符才发）、`keyUp`。例如 `play-pause` 是 `k`，`seek-back-5` 是 `Left`，`next` 是带 `shift` 的 `N`。`speed-up` / `speed-down` 对应 YouTube 的 `>` / `<`，`sendInputEvent` 里的写法在 M0 确认。
4. **滚动**：目标是内置浏览器的内容视图，先在它的中心发 `mouseMove`，再发 `mouseWheel`，`deltaY` 取页面给的 `dy` 的相反数（3.1 第 7 项）。

可信按键和真实按键走同一条路：会经过客户端的 `before-input-event` 和页面捕获监听。白名单里的按键都不是客户端快捷键，只有 Esc 会被播放页的小窗处理接住，而 9.7 在小窗时直接发 `player:exit-mini`，不发 Esc。Electron 要求 `sendInputEvent` 的目标所在窗口有焦点，响应页面总在前台窗口里（6.1）。

### 10.3 复用的通道

| 动作 | 通道 |
| --- | --- |
| 切换页面 | `window:switch`（角色加 browser） |
| 回到主界面 | `player:go-main`、`browser:go-main` |
| 小窗 | `player:toggle-mini`、`player:exit-mini` |
| 最大化 / 还原窗口 | `window:toggle-maximize` |
| 后退 / 前进 / 刷新 | `nav:back`、`nav:forward`、`nav:reload`；内置浏览器用 `browser:back`、`browser:forward`、`browser:reload` |
| 打开设置 | 主界面直接调用 modal；播放页 `player:open-settings`；内置浏览器 `browser:open-settings` |
| 关闭当前页 | `player:close`、`browser:close` |
| 打开播放页 / 浏览器 | `player:open-page`、`browser:open-page` |
| 在默认浏览器打开 | `browser:open-external` |

能不能后退取自已有的 `nav:state`、`browser:state` 推送。

---

## 11. 手柄菜单

按菜单键打开，画在页面中央，挂在 closed Shadow DOM 里，是最上面的导航层（8.1）。

```text
              ┌────────────────────────────────┐
              │  手柄菜单                       │
              │ ┏━━━━━━━━━━━━━━━━━━━━━━━━━━━━┓ │
              │ ┃  回到主界面                 ┃ │  ← 焦点框
              │ ┗━━━━━━━━━━━━━━━━━━━━━━━━━━━━┛ │
              │    小窗播放                     │
              │    剧场模式                     │
              │    字幕                         │
              │    静音                         │
              │    音量  −                +    │
              │    倍速  −                +    │
              │    上一个            下一个     │
              │    最大化窗口                   │
              │    设置                         │
              │    关闭当前页                   │
              │ ────────────────────────────── │
              │  A 确认   B 返回   ≡ 关闭       │
              └────────────────────────────────┘
```

| 页面 | 菜单项 |
| --- | --- |
| 主界面 | 后退、前进、刷新；打开播放页、打开浏览器（对应页面打开着时才显示）；搜索；最大化 / 还原窗口；设置 |
| 播放页 | 回到主界面、小窗播放、剧场模式（t）、字幕（c）、静音（m）、音量 −/+（↑ / ↓）、倍速 −/+（`<` / `>`）、上一个 / 下一个（Shift+P / Shift+N）、最大化 / 还原窗口、设置、关闭当前页 |
| 内置浏览器 | 没有菜单（9.6） |

- ↑ / ↓ 选择，A 执行，B 或菜单键关闭。"音量""倍速""上一个 / 下一个"这几行，← / → 在行内的两个按钮之间切换。
- 执行后关闭菜单。音量、倍速执行后不关闭，方便连续调整。
- 菜单底部的按键提示随确认键位置对调（7.4），PlayStation、Switch 手柄也显示 Xbox 的标注，文案里不区分品牌。
- 播放页单窗口模式下打开设置时，设置 modal 在主页面上，`player:open-settings` 的现有行为不变。

---

## 12. 设置

### 12.1 设置项

```ts
export type GamepadConfirm = 'south' | 'east'

/** 手柄操作（specs/gamepad.md 第 12 节） */
export interface GamepadSettings {
  enabled: boolean
  /** 确认键：south 为下方键（Xbox A、PlayStation ✕），east 为右方键（Switch A）；返回键随之对调 */
  confirm: GamepadConfirm
}
```

- `Settings` 加 `gamepad: GamepadSettings`，默认 `{ enabled: true, confirm: 'south' }`。默认打开：只在客户端是前台窗口时响应，不按手柄就什么都不发生。
- `SettingsPatch` 加 `gamepad?: Partial<GamepadSettings>`，`applySettingsPatch` 逐项校验，`normalizeSettings` 对缺失或非法的值回退默认。新增字段不改变已有字段的含义，`version` 不变。
- `index.ts` 的 `settings().onChange` 里 `gamepad` 有变化时重新计算并推送 `gamepad:state`（6.2）。

### 12.2 界面

放在设置 → 快捷键，排在"全局快捷键"之后：

```text
┌ 手柄 ──────────────────────────────────────────────────────┐
│ 手柄操作                                              [ ●] │
│ 用游戏手柄浏览和控制播放，只在客户端是当前窗口时响应        │
│                                                            │
│ 确认键         (●) 下方键（Xbox A / PlayStation ✕）        │
│                ( ) 右方键（Switch A）                      │
│                                                            │
│ 已连接         Xbox Wireless Controller          可以使用   │
│                USB Gamepad (Vendor: 0079 …)      布局不支持 │
│                没有显示？按一下手柄上的任意键               │
├ 手柄按键 ──────────────────────────────────────────────────┤
│ 十字键 / 左摇杆      移动焦点                               │
│ A                    确认                                   │
│ B                    返回                                   │
│ ≡ 菜单键             手柄菜单                               │
│ ⧉ 选择键             切换主界面与播放页                     │
│ 右摇杆               滚动                                   │
│ X / Y                播放页：播放暂停 / 全屏                │
│ LT / RT              播放页：快退 / 快进 10 秒              │
│ LB / RB              播放页：上一个 / 下一个                │
└────────────────────────────────────────────────────────────┘
```

- "已连接"由设置 modal 自己读 `navigator.getGamepads()`，打开时读一次，之后在 `gamepadconnected` / `gamepaddisconnected` 时刷新，不轮询。Chromium 在按键之前不暴露手柄，所以有一行提示。
- 关闭开关后，确认键和按键说明变灰（同老板键关闭时的 `row-off`）。
- 按键说明是只读列表，和现有的主界面、播放页快捷键列表同一个样式，A / B 随确认键对调。

### 12.3 文案

新增的 key 加到 `src/shared/i18n/` 的 `zh.json`、`zh-TW.json`、`en.json`（`tests/unit/i18n.spec.ts` 检查三份一致）：设置项标题和说明、确认键两个选项、已连接列表的状态和提示、按键说明、手柄菜单的各项和底部提示。手柄的设备名（`Gamepad.id`）原样显示，不翻译。

---

## 13. IPC

| 通道 | 类型 | 方向 | 允许的角色 | 载荷 | 说明 |
| --- | --- | --- | --- | --- | --- |
| `gamepad:state` | Push | 主进程 → 页面 | main、player、browser | `{ active: boolean; confirm: GamepadConfirm }` | 第 6 节 |
| `gamepad:input` | Send | 页面 → 主进程 | main、player、browser | `GamepadInput` | 10.2，只接受当前响应页面 |
| `gamepad:dev-pad` | Push | 主进程 → 页面 | main、player、browser | 假手柄的按键和摇杆状态 | 只在未打包时由 `globalThis.__ytdcGamepad` 发送（16.2） |
| `window:switch` | Send（改） | 页面 → 主进程 | 加上 browser | 不变 | 9.6 |

`SEND_ROLES` 里写上新通道的角色，漏写会编译失败。没有新的 Invoke 通道。

---

## 14. 安全

| 威胁 | 措施 |
| --- | --- |
| 页面脚本借手柄通道伪造可信输入 | `gamepad:input` 只能从隔离世界的 jsb 发出，YouTube 主世界拿不到。主进程再校验三件事：调用方是当前响应页面、坐标落在调用方自己的视图内、按键在白名单里。可信输入只发给调用方自己的 webContents，最坏情况等于用户在这个页面上点了一下或按了一个 YouTube 快捷键 |
| 站外网页收到合成输入 | 内容视图只接收 `mouseWheel`，而且只能由壳页发起。不发点击、不发按键 |
| 页面把主进程当成任意键盘 | 载荷里没有原始按键码，只有动作名（`GamepadKey`），具体按键由主进程决定 |
| 高频输入拖慢主进程 | 每个页面每秒最多 120 次，超出丢弃 |
| 权限 | 不新增会话权限：Gamepad API 不受权限控制（3.1 第 1 项） |
| 主世界暴露 | 不向主世界暴露对象；手柄的读取、焦点框、菜单都在隔离世界和 closed Shadow DOM 里 |
| 日志 | 只记连接的手柄数量和是否标准布局，不记设备 ID 和按键内容。前缀 `[gamepad]` |

---

## 15. 平台差异

| 方面 | macOS | Windows | Linux |
| --- | --- | --- | --- |
| 设备 | Chromium 用 GameController 框架，Xbox、DualShock 4、DualSense、Switch Pro、MFi 手柄一般是标准布局 | XInput（最多 4 个）加 Raw Input / HID | evdev，是否标准布局取决于 Chromium 的映射表 |
| 主页键 | 可能打开系统的游戏界面（系统设置 → 游戏控制器里可改），客户端不用这个键 | Xbox 键打开 Game Bar，客户端不用 | 不用 |
| 驱动工具 | 无 | Steam 运行时，Steam Input 可能把手柄映射成虚拟 Xbox 手柄；DS4Windows 会多出一个虚拟手柄。按 7.5 合并 | Steam Input 同 Windows |
| 全屏 | 进全屏会切换桌面空间，和键盘按 f 一样 | 无此问题 | 无此问题 |
| 实测状态 | M0 实测 | 未实测 | 未实测 |

---

## 16. 测试

### 16.1 单元测试

- `tests/unit/gamepad.spec.ts`：死区和滞回、主轴占优判断、摇杆换方向、扳机阈值、按住重复的时间点、成为响应页面时的基线、多个手柄合并、确认键对调、映射表（每个页面、场景下的按键都对应到已定义的动作）、`GamepadKey` 白名单和 `GAMEPAD_KEYS` 一一对应。
- `tests/unit/spatial-nav.spec.ts`：8.3 列的夹具。
- `tests/unit/settings.spec.ts`：`gamepad` 的默认值、非法值回退、patch 校验。

### 16.2 真实应用（假手柄）

自动化环境没有手柄。未打包时主进程挂 `globalThis.__ytdcGamepad(state)`，通过 `gamepad:dev-pad` 把假手柄状态发给响应页面，页面在未打包时把它当作一个标准布局手柄，和 `navigator.getGamepads()` 的结果合并。从按键状态机往后的路径（映射、焦点、`gamepad:input`、`sendInputEvent`）都和真实手柄一样，只有读取设备这一步被替换。

在 drive-player-page 里新增 `scenario-gamepad.mjs`，单窗口、多窗口各跑一次，再加 `--zoom 125` 跑一次：

1. 主界面：第一次按方向键显示焦点框；在网格里上下左右移动，落点符合 8.3；第一列按左进左侧菜单；向下移动时页面跟着滚动，到底后加载出下一批；A 打开视频，播放页打开。
2. 播放页：X 暂停 / 继续；LT / RT 进度变化约 10 秒；LB / RB 换视频；B 回到主界面（单窗口变成悬浮窗）；选择键在主界面和播放页之间切换，按着不放只切一次。
3. 响应页面：单窗口模式播放页铺满时，主页面不响应；悬浮窗时主页面响应；主窗口失焦后两者都不响应。多窗口模式按窗口焦点判断。
4. 弹层：卡片上按 X 打开"更多操作"菜单，焦点只在菜单里，B 关闭后焦点回到卡片；打开设置 modal，方向键在控件之间移动，下拉框上 ← / → 换选项，B 关闭。
5. 手柄菜单：打开、选择、执行"小窗播放"，B 关闭。
6. 键鼠共存：动鼠标后焦点框隐藏，再按方向键回到原目标。
7. 设置：关闭开关后按键无反应；确认键改成右方键后 A / B 对调。
8. `main.log` 里没有 `[gamepad] rejected`。

全屏用 skill 里"把 `isFullScreen` 换成返回 true"的办法模拟页面侧判断，真的进全屏和 Y 键手工验证。

### 16.3 真实手柄（手工）

| 手柄 | macOS | Windows |
| --- | --- | --- |
| Xbox 无线手柄（蓝牙 / USB） | 必测 | 必测 |
| DualSense | 必测 | 必测 |
| Switch Pro | 必测 | 选测 |
| 一款非标准布局的杂牌手柄 | 设置页显示"布局不支持" | 同左 |

每个组合测：按键序号和 7.1 一致；16.2 的第 1 到 5 项；Y 进出全屏；全屏时 ←→ 快退快进、↑↓ 调音量；主页键不触发客户端动作；客户端在后台时按手柄没有反应；Windows 上开着 Steam 时不会一次按键触发两次。

---

## 17. 里程碑

| 阶段 | 内容 | 完成标准 |
| --- | --- | --- |
| M0 预研 | 接真实手柄验证 3.2 的 7 项，定稿 `SEL` 里的卡片、弹层选择器 | 结论补进第 3 节；和本文不符的地方先改方案 |
| M1 输入和主进程 | `src/shared/gamepad.ts`、`spatial-nav.ts` 和单元测试；`src/main/gamepad.ts`（6、10.2）；`gamepad` 设置项；`gamepad:state`、`gamepad:input`、`gamepad:dev-pad` | `pnpm typecheck`、`pnpm test` 通过；假手柄能让响应页面收到事件 |
| M2 焦点导航 | 导航层、候选扫描、焦点框、滚动；主界面和设置 modal 接入 | 16.2 第 1、4、6 项通过 |
| M3 播放页和其它页面 | 播放页、Shorts、内置浏览器的映射；返回键顺序；手柄菜单 | 16.2 全部通过 |
| M4 设置界面和收尾 | 设置 → 快捷键的"手柄"分组、三份文案、文档、`gamepad_changes.md` | 16.3 的 macOS 部分实测通过；Windows 在结果里注明未实测 |

---

## 18. 风险与限制

| 风险 | 影响 | 处理 |
| --- | --- | --- |
| YouTube 改了卡片、弹层的 DOM | 卡片选择器不命中时退化成通用可点元素，一张卡片变成好几个目标，仍然能用但要多按几下；弹层选择器不命中时焦点会跑到弹层后面的页面上 | 主界面首页有视频链接、卡片却一个都没命中时，写 `[page:main] [gamepad] 卡片选择器没有命中` 告警，每个页面一次。选择器集中在 `SEL`，随增量更新修 |
| YouTube 改了快捷键 | 播放 / 暂停、快进等失效 | 发 k 后 500ms 内 `video.paused` 没变时写 `[page:player] [gamepad] k 键没有切换播放状态` 告警，每个页面一次，同 theater 4.3 的做法：只留痕，不补救 |
| Chromium 给被盖住的页面也下发数据 | 没有第 6 节的裁决时多个页面同时响应 | 裁决由主进程统一做，漏推送时宁可多发（6.2） |
| 非标准布局的手柄 | 一期用不了 | 设置页说明；二期做按键学习 |
| 用户在用手柄玩别的游戏，同时客户端在前台 | 按键会操作客户端 | 只在客户端是前台窗口时响应；设置里可以关闭 |
| 全屏切换桌面空间（macOS） | 和键盘按 f 一样 | 不处理 |
| 扫描候选的开销 | 评论区、长列表节点多 | 只在按方向键时扫描，限定垂直范围，缓存 200ms（8.2） |
| 搜索要键盘 | 只用手柄的用户搜不了 | 二期做屏幕键盘 |
| 站外网页只能滚动 | 内置浏览器里点不了链接 | 内置浏览器本来是看帮助、条款这类页面的；需要时再做虚拟指针 |

---

## 19. 后续可选

- **屏幕键盘**：Y 打开一个手柄可操作的键盘面板，输入后提交到 YouTube 搜索框。
- **非标准布局的按键学习**：设置页依次提示"按下确认键""按下返回键"等，按 `Gamepad.id` 保存映射。
- **站外网页的虚拟指针**：在内容视图上叠一个透明视图画指针，摇杆移动，确认键对内容视图发可信点击。
- **长按加速**：按住 RT 超过 1 秒切到 2 倍速，松开恢复。
- **震动反馈**：`vibrationActuator.playEffect('dual-rumble', …)`，用于开关手柄操作、到达边界时的提示。
- **下载管理页、本地播放页接入**：它们是本地页面，注册一个导航层即可。

---

## 20. 需要同步修改的文档

- `docs/architecture.md`：模块地图加 `src/main/gamepad.ts`、`src/render/gamepad/`；第 5 或第 6 节加"手柄"一节（由谁响应、可信输入、导航层）；IPC 说明加三个通道和 `window:switch` 的角色；第 8 节安全表加 `gamepad:input`；第 11 节日志前缀加 `[gamepad]`。
- `docs/youtube-desktop.md` 7.15：快捷键分组里加手柄一组的说明。
- `CHANGELOG.md`、`README.md`、`README_zh-tw.md`、`README_en-us.md`、`app/README.md`：新增手柄操作，注明 Windows、Linux 未实测。
- `specs/gamepad_changes.md`：实现后的改动说明和清单。
- `.claude/skills/drive-player-page/SKILL.md`：加手柄场景（16.2）的用法和坑。
