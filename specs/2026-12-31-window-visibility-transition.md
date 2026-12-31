# YouTube Desktop 窗口转场特效技术方案

| 项目 | 内容 |
| --- | --- |
| 状态 | 2026-12-31 · 第二版，待评审。显隐已有离线原型和 macOS 独立实验，三类转场均未接入客户端 |
| 基线 | `fc230c8` · Electron 45.6.1 · 实验用 Three.js r180 |
| 关联 | [架构 3.2、5.2、5.3、6.3、6.4、6.8](../docs/architecture.md) · [窗口方案 7.11、8.4、9.6、9.7、17.8](../docs/youtube-desktop.md) · [老板键](2026-12-15-boss-key.md) |
| 引用 | 代码注释引用本文时写“window-transition x.y” |

**整窗显隐由一扇独立的透明特效窗接手。** 主进程截取一次原窗口的内容，特效窗在相同位置画出截图。确认首帧已经绘制就立即调用原窗口的 `hide()`，整个退出动画由特效窗里的 Three.js 播放。恢复时取新图，反向播放到原位，再交还真窗。真窗不改尺寸、透明度和页面布局，隐藏期间只记效果和随机种子。

本版把“窗口消失”和“焦点转到另一个页面”分开处理。先按用户动作决定真实窗口的最终状态，再选择动画。关闭特效、超时或渲染失败时，业务结果相同。

| 用户动作 | 最终状态 | 建议动画 | 落地顺序 |
| --- | --- | --- | --- |
| [隐藏到托盘、从托盘或 Dock 恢复](#5-整窗显隐) | 同一主窗口隐藏或重新显示 | 独立透明窗 + 一张截图 + 六种 Three.js 效果，支持固定、随机、关闭 | 第一期 |
| [单窗口下打开视频、返回主页、恢复播放页](#7-单窗口切页) | 同一主窗口内挂载播放视图，或在铺满和悬浮窗之间切换 | 封面展开、播放器连续缩放，必要时用局部静帧或加载图 | 第二期 |
| [多窗口下从主页切到播放窗或切回](#8-多窗口切换) | 两扇真窗保留位置、尺寸和播放状态，目标窗获得焦点 | 重叠处揭幕，分开时提示焦点，首次打开可用封面飞入 | 第三期 |

系统最小化、系统窗口切换、全屏、老板键和退出沿用已有行为。托盘和 Dock 只负责召回，所有动画均不读取它们的位置，也不把画面拉向任务栏。

[离线交互原型](window-transition-preview.html) · [六种显隐效果慢放 GIF](assets/window-transition.gif) · [慢放 WebP](assets/window-transition.webp)

![六种转场在隐藏到一半时的对比。上排为螺旋、百叶窗、风琴折，下排为像素消散、镜头光圈、显像管](assets/transition-effects-sheet.png)

*对比图取隐藏进度 50% 的同一时刻。动图按相同进度慢放，原型可选择实际速度、4 倍慢放或拖动进度。HTML 已内嵌示例图，可以离线打开。桌面为示意，示例窗口由[仓库截图](../docs/screenshots/main.png)改制。*

## 1. 效果与设置

### 1.1 六种双向转场

| 设置项 | 隐藏 | 显示 | 隐藏 / 显示时长 |
| --- | --- | --- | --- |
| 螺旋 `spiral` | 内圈先旋转，四角随后弯入中心，最后收成小旋涡 | 从中心反向旋开，四角展开后图文回正 | 360 / 380 ms |
| 百叶窗 `blinds` | 十片横向叶片从上向下依次翻至侧面，桌面从叶片之间露出 | 从下往上逐片翻回，末帧无缝拼合 | 300 / 320 ms |
| 风琴折 `fold` | 八个纵向折面交替向前和向后折叠，左右边缘向中线合拢 | 折面从中线向两侧展开，明暗随折角消失 | 320 / 340 ms |
| 像素消散 `pixels` | 从右上到左下，错落的方块各自在原地旋转、缩小并消失 | 同一批方块从左下向右上重新拼合 | 350 / 370 ms |
| 镜头光圈 `iris` | 旋转的八边形开口由外向内闭合，图文保持静止 | 开口由中心向外打开，逐渐露出四角 | 280 / 300 ms |
| 显像管 `crt` | 画面先压成细亮线，两端再缩回中心，光点熄灭 | 中心亮点拉成水平细线，再向上下展开 | 260 / 280 ms |

时长从首帧就绪开始计。若想减少画面旋转，推荐镜头光圈。系统开启“减少动态效果”时，所有真实窗口直接显隐。显像管效果只给细线加局部柔光，不加全屏闪白、频闪或音效。

### 1.2 外观设置

沿用 [设置页](../src/render/settings/App.vue) 的“外观 → 窗口”，将转场设置放在窗口模式与窗口缩放之间。三项互相独立。第一期只展示“窗口显示与隐藏”，默认关闭。后两项分别随对应能力上线，只展示当前窗口模式适用的一项，切换窗口模式保留原选择。下图示意完整布局，示例已选择随机。

```text
设置 / 外观 / 窗口
┌───────────────────────────────────────────────────────────────┐
│ 窗口显示与隐藏                                                │
│ 隐藏主窗口到托盘及恢复时播放。                                │
│                                                               │
│   ○ 关闭        ● 随机         ○ 螺旋       ○ 百叶窗          │
│   ○ 风琴折      ○ 像素消散      ○ 镜头光圈    ○ 显像管        │
│                                                               │
│   ┌────────────────────┐   随机 · 百叶窗                      │
│   │   示例桌面和窗口   │   每轮换一种，隐藏和恢复成对播放。   │
│   └────────────────────┘   [播放预览]  [换一个]               │
│                                                               │
│ 单窗口模式   页面切换       [视频连续变换              ▾]     │
│ 多窗口模式   窗口切换       [智能选择                  ▾]     │
└───────────────────────────────────────────────────────────────┘
```

- 选择后通过 `settings:set` 立即保存，主进程返回成功后更新选中态并在小画布上预览一次。失败恢复旧值并提示，保存中防止重复提交。只预览示例窗口，不截取当前页面、不触发真实显隐。选“关闭”时显示静止示例，停止播放并释放资源。
- “随机”始终是选中的设置项，预览标题标明这一次抽到的名称。“换一个”只影响预览，固定选项可重播。真实窗口和预览的抽取记录独立，反复试选不会提前消耗正式播放顺序。
- 显隐用原生 radio 支持 Tab、方向键和空格，另两项沿用设置页的下拉选择器。选中项同时显示勾选标记和项目强调色。窄面板改为两列，深色模式复用现有主题色。系统限制动画时保留用户选择，说明原因并仅显示静帧。若关闭主窗口的行为为“退出客户端”，只在显隐项提示“设置为隐藏到托盘后生效”，不能改写关闭行为。
- 客户端内的预览建议用预渲染的小尺寸帧图，由设置组件控制单次播放，关闭设置或离开分组即释放。预览可使用简化的本地窗口图案，无需向远程主页注入 Three.js。交互原型额外提供暂停、拖动和慢放，方便评审。它默认选中螺旋，所有选择只在本页有效。

### 1.3 整窗显隐的随机规则

每次成功开始一轮隐藏动画时确定一个效果。**一次隐藏和紧随其后的恢复算一轮。** 例如用户抽到“百叶窗”，这一轮先逐片翻走，再逐片翻回。下一次隐藏才换成另一种。

1. 固定模式直接选用指定效果。随机模式将当前可用的六种效果用 Fisher–Yates 洗牌，逐个取出。一组用完再洗，若新组首项与上一组末项相同，和后续任一项交换。有多种可用效果时保证相邻两轮不重复，单一可用时允许重复，无可用项则直接显隐。
2. 每个主窗口只在内存中保留剩余顺序、上次用过的 ID 和本轮 `{ effect, seed }`。准备阶段先看队首，真窗成功隐藏并发出 `play` 后才消费。重复请求、预热失败、准备超时或开播前取消不计为一轮。播放中断后清除配对记录，保留已消费的顺序。每帧禁止重新抽取效果或方块顺序。
3. 恢复时重新截取当前画面，复用这一轮的 ID 和种子。若隐藏时未播放、配置改变、效果失效、窗口重建或主进程重启，直接显示，避免凭空插入一段不同的动画。任何路径完成恢复都清除配对记录。候选集变化时重建洗牌顺序，保留相邻去重规则。
4. 例如第 1 组抽到“螺旋 → 镜头光圈 → 百叶窗 → 像素消散 → 显像管 → 风琴折”，第 2 组即使首次抽到风琴折也要交换。模式为固定时不做去重。转场设置改变时取消在途动画，按最新显隐意图落到稳定状态。

### 1.4 第一期的业务入口

首期处理主窗口隐藏到托盘及恢复，保留现有播放、下载和页面生命周期语义。各入口如下。

| 入口或状态 | 行为 |
| --- | --- |
| `closeMainWindow === 'tray'` 且 `ensureTray()` 成功，用户关闭前台主窗口 | 符合第 4 节条件就播放退出动画。托盘创建失败沿用现有 `return false`，放行原生关闭，不走 `hide()`，不记恢复配对 |
| 托盘左键、托盘菜单“显示主界面”、Dock 激活、应用菜单“主界面” | 仅对上次明确隐藏到托盘、仍未显示的主窗口播放出现动画。已可见就聚焦，已最小化走 `restore()` |
| 首次启动、托盘刷新、第二实例、打开视频或 URL、设置、下载管理、快捷键切页 | 直接显示，调用方可以照常在下一行刷新、导航、挂视图或发消息 |
| 老板键及其恢复、系统隐藏应用、最小化、全屏切换、退出或重启 | 不截屏、不等待动画。老板键可以立即撤销已出现的截图 |
| 单窗口的播放视图、悬浮窗、内置浏览器、加载图，以及独立播放窗、浏览器窗、登录窗 | 首期保留已有行为。多层截图见 4.3。关闭独立播放窗会加载 `about:blank`，重新打开也可能是另一个视频，不能沿用上次的画面 |

特效只挂在**明确的业务请求**上。macOS 上窗口被盖住、重新露出也可能收到 `hide` / `show` 事件，用这些事件触发特效会循环播放。在 `presentWindow()` 里统一加动画还会拖慢所有内部调用。

## 2. 独立透明特效窗

### 2.1 一扇业务窗口，一扇临时特效窗

```mermaid
flowchart LR
  E["关闭主窗口 / 托盘 / Dock"] --> C["主进程 WindowTransitionManager<br/>判断场景、管理请求序号和超时"]
  C -->|"capturePage / hide / presentWindow"| W["真实 BrowserWindow<br/>YouTube 或本地页"]
  W -->|"NativeImage，仅当前内容区"| C
  C -->|"一次位图 + 位置 + 方向"| O["透明 BrowserWindow<br/>只加载本地 transition.html"]
  O --> R["隔离世界 Three.js<br/>一张纹理 + 六个效果 + 透明画布"]
  R -->|"准备完成 / 已绘制 / 结束或失败"| C
  B["老板键、退出、锁屏、显示器变化"] -->|"取消"| C
```

`transparent` 是创建窗口时的选项。当前 `createMainWindow()` 用 `titleBarStyle: 'hidden'`、主题底色和 macOS 原生交通灯。仅把网页或 `setBackgroundColor()` 设为透明，无法可靠地把已有的不透明原生窗口切成逐像素透明。`setOpacity(0)` 又会把同窗里的截图一并隐去。

因此把“隐藏页面、背景透明、临时铺屏”分给两扇窗口。真窗继续承载网页，调用 `hide()` 一次性移走页面、原生控件和边框。转场窗从创建起就透明，在不可见时直接设到最终范围，通过截图坐标让截图看起来仍在原位。无需逐帧 `setBounds()`，也不调用 `setFullScreen(true)`，避免 macOS 切换桌面空间。

| 转场窗设置 | 用意 |
| --- | --- |
| `show: false`、`frame: false`、`transparent: true`、`backgroundColor: '#00000000'`、`hasShadow: false`、`resizable: false` | 透明无边框，窗口和页面都不绘制底板。Windows 透明窗需要无边框。按目标区域创建，屏幕变化时在隐藏状态下重建 |
| `focusable: false`、`skipTaskbar: true`、macOS `hiddenInMissionControl: true`、`setIgnoreMouseEvents(true)` | 显示前就配置鼠标穿透，隐藏或缩小时桌面仍能操作。只调用 `showInactive()`，不取键盘焦点 |
| 独立顶层窗口，不设置 `parent`、全局置顶或跨桌面显示 | 父窗口隐藏可能连带隐藏子窗。前台交接时用 `overlay.moveAbove(win.getMediaSourceId())` 控制相对层级，调用失败就直接完成显隐。用户切走后立即撤掉截图 |
| 本地页面固定缩放 1，`backgroundThrottling: false`，WebGL2 只在这里启用 | 隐藏时可以出首帧。独立合成表面，不改内置浏览器内容页的 `webgl: false`。项目此前遇到过移除带 WebGL 的子视图后主窗口黑屏（窗口方案 17.8） |

### 2.2 每个阶段由谁负责显示

```text
                 截图、准备         交接点          退出动画         隐藏期间
原窗口           可见，原位不动  ── hide() ──────── 隐藏 ────────── 隐藏
透明特效窗       隐藏预绘 ──────── 原位完整截图 ── 形变至透明 ──── 隐藏并清图
桌面             原窗口外可见       无空隙          从透明处露出     正常显示

                 重新取图           出现动画         交接点           恢复后
原窗口           隐藏、请求重绘 ── 隐藏 ────────── 原位显示并重绘 ── 可交互
透明特效窗       全透明起点 ────── 反向形变 ────── 保持完整截图 ─── 隐藏并清图
```

全应用按需复用一扇顶层特效窗。空闲时只保留清空后的画布和预编译程序，业务窗口不登记为它的父窗口。特效窗不加入 `WindowStateKeeper`、B / Ctrl+Tab 切换顺序、老板键窗口列表或正常的显示恢复逻辑。上次任务尚未确认清空时，下一次操作直接完成，避免出现上一张截图。

只有跨出真窗边界的效果需要桌面坐标。单窗口内的封面、悬浮窗和两个窗口的重叠区域可以使用业务窗口内的本地视图，优先用 CSS 和 Web Animations API。这样普通切页不需要创建铺屏窗口。

## 3. 技术选型与实测

### 3.1 为什么保留两种动画方式

单窗口下主页在 `BrowserWindow.webContents`，播放页在独立的 `WebContentsView`。多窗口下则分别由两扇 `BrowserWindow` 承载。即使都来自 youtube.com，它们仍有独立的文档、渲染表面和会话。技术选择取决于要画的内容在哪里。

| 技术 | 验证结果与适用范围 |
| --- | --- |
| Electron 截图 + Three.js | 能让截图离开原窗口边界，适合一次性整窗形变。画面冻结在截图时刻，动画期间不逐帧采集 |
| CSS Transform / Web Animations API | 同一个播放文档内可以变换现有播放器容器，保留实际视频节点。跨页面共享的封面或静帧只能放在受控的本地层，不能将截图发给远程页面 |
| HTML-in-Canvas | 在 Electron 45.6.1 / Chromium 156 的本地测试页，默认没有 `drawElementImage`、`captureElementImage` 或 `texElementImage2D`。仅在实验环境开启特性后，能绘制画布内的直接子元素，绘制外部兄弟元素抛出 `InvalidStateError`。无法把另一扇窗口或另一份文档直接当作纹理，产品不启用实验开关 |
| View Transitions API | 本地测试页有 `document.startViewTransition`。可用于受控文档内的界面变化，无法把两个独立 `webContents` 作为同一次页面转场的两端 |
| 原生 `View.setBounds(bounds, { animate })` | 220 ms 测试中，平移没有触发页面 `resize`，缩小在结尾、放大在开头各触发一次。结合 [45.6.1 的实现](https://github.com/electron/electron/blob/v45.6.1/shell/browser/api/electron_api_view.cc#L325-L418)，变尺寸时使用图层裁切，适合等尺寸滑入或揭幕。它不能代替视频的等比缩放，也不能直接用于两个顶层 `BrowserWindow` |

### 3.2 截图与透明窗

2026-12-31，macOS 27.3.1 arm64，Electron 45.6.1，2× 显示器，硬件加速开启。以下是独立窗口的观测值。Windows、Linux、真实 YouTube 播放和系统合成器的跨窗口交接尚未验证。

| 实验 | 观察 | 对设计的影响 |
| --- | --- | --- |
| 320×200 DIP 红色主页，中心加 160×100 DIP 蓝色 `WebContentsView` | 子视图单独截到蓝色，`win.capturePage()` 和 `win.webContents.capturePage()` 的中心都为红色。`contentView.children.length` 从 0 变 1 | 只截主页面会暴露被覆盖的内容，必须先判断视图组成 |
| 隐藏后把红色改绿，等待 100 ms，再用 `stayHidden: true` 截图 | 不同轮次出现过旧的红色和新的绿色。关闭后台节流、`invalidate()` 并等两次 rAF 后，测试中得到绿色 | `stayHidden` 控制可见性，不能保证新帧。恢复前安排重绘并限定等待时间 |
| 上述重绘时的可见性 | `win.isVisible() === false`，同时 `document.visibilityState === 'visible'` | 页面可能提前响应可见性变化，避开媒体页，回归版本提示与页面自动播放 |
| 2× 截图 | `getSize()` 为 640×400，图片表示的倍率为 1。PNG 宽高也为 640×400，红色原始字节为 `00 00 ff ff` | 布局按 DIP，纹理按实际像素，不能再乘一次 2。当前机器读到 BGRA |
| 透明 WebGL2 页，中央红块 | 隐藏预绘和 `showInactive()` 后的截图角落均为全零，中心为红色，转场窗未获焦点 | 可以在隐藏状态下预绘。截图无法验证其他应用上方的真实合成层级 |
| 两个独立顶层窗口 | `overlay.moveAbove(win.getMediaSourceId())` 正常返回。隐藏源窗口 50 ms 后转场窗的 `isVisible()` 仍为真 | 隐藏真窗后可以继续保留转场窗，仍须逐帧检查交接 |

色块实验可以在仓库根目录运行 `node .claude/skills/probe-window-capture/run.cjs`。判读和限制见 [probe-window-capture](../.claude/skills/probe-window-capture/SKILL.md)。

早期为选定传输路径，做了两轮 Three.js 样片实验。用本地示例图做 1248×772 DIP 测试页，以 `capturePage → toBitmap → webContents.send → DataTexture` 把截图送入独立透明窗口的沙箱 preload。使用 64×40 段网格，分别取 33 个进度点，检查原位、变形和全透明终点。每轮对同一帧尺寸采样三次，2496×1544 像素，原始数据每张 15,415,296 字节。

| 耗时项 | 观测范围 |
| --- | --- |
| `capturePage()` | 4–13 ms |
| `toBitmap()` | 23–25 ms |
| `toPNG()` | 163–168 ms |
| 发位图到首次 `renderer.render()` 返回并回执，含 IPC 和首次创建纹理，每轮一次 | 24 ms、91 ms |

这些数据只用于选传输格式和设计预热。每次都在取图后依次测两种转换，未计入操作系统真正显示帧的时间，不能据此推算帧率或承诺生产延迟。

本版另将交互原型的六套片元着色器放进 Three.js r180 的 `RawShaderMaterial`，用同一张静态示例图分别采样 25 个进度点，共 150 帧。逐套核对首帧像素一致、尾帧 alpha 全零，生成[慢放对比](assets/window-transition.webp)。在独立原型中连续抽取了 48 次，8 组都覆盖全部六种效果且没有相邻重复。这组实验只验证画面和选择逻辑，未测试客户端真实窗口的交接。

## 4. 截图与放行条件

### 4.1 第一期只截单层主页面

主进程在请求进入时、截图返回时和真窗交接前检查以下条件。任一不满足就走现有显隐路径，**不能先拆掉覆盖层再截底下的主页**。

- 设置值不为 `off`，`systemPreferences.getAnimationSettings()` 的结果满足 `!prefersReducedMotion && shouldRenderRichAnimation`，本次启动未禁用 GPU，`app.isHardwareAccelerationEnabled()` 为真，转场页已预热且 WebGL2 可用。系统要求减少动态效果时连截图和预热也跳过。
- 主窗口和主框架存活，未退出、未锁屏、未被老板键隐藏、未切换承载模式。退出动画只给前台可见窗口，进场需要本控制器记录的 `hiddenToTray`。拒绝最小化、全屏及进出全屏中、置顶、受内容保护、开发者工具打开、原生对话框或子窗口活跃等状态。
- 只放行已就绪且稳定的主页面。主进程复核 `roleOf(wc) === 'main'`、`classify(wc.getURL()).kind === 'site'` 和 YouTube 页面来源。跳过登录、Shorts、启动或错误页、导航中、设置或下载管理弹窗、账号流程和可检测的媒体播放。受保护内容一律跳过，禁止通过桌面采集补帧。
- 检查单窗口宿主状态和 `win.contentView.children`，包含悬浮窗、加载图或未知子视图都跳过。仅判断 `mainCovered` 会漏掉右下角悬浮窗。单窗口内已打开但暂时收起的浏览器页也要识别，它仍有关闭回调。隐藏或显示期间发生视图挂载、主框架导航、账号切换或页面版本变化，立即作废当前截图。
- 只在单块屏幕能完整承载该内容区、且几何数据稳定时使用动画。跨屏、缩放切换、窗口移动中、屏幕拔插或检测到系统裁剪时直接显隐。

### 4.2 获取一张可用的贴图

1. 从 `win.getContentBounds()` 读取截图应该占据的 DIP 矩形。调用 `wc.capturePage(undefined, { stayHidden: true, stayAwake: false })`，只取当前可视内容区。实现中禁止使用 `desktopCapturer`、系统录屏和采集其他应用的窗口。正常隐藏只截一次，动画期间没有第二条实时视频流。
2. 进场取**新图**。若主页面开启了后台节流，临时 `wc.setBackgroundThrottling(false)`，再 `wc.invalidate()`，通过主页面隔离世界等两次 `requestAnimationFrame`（rAF）并回执，再截图。保留原节流值，结束、取消或失败时按所有权恢复。`setMainCovered(true)` 会持续关闭节流，若中途接管，旧请求不能把它重新打开。隐藏期间不保存退出截图，避免重新登录、换主题或导航后看到旧画面。
3. 校验 `!image.isEmpty()`、宽高、比例和字节数。通过 `getScaleFactors()` 选择实际的图像表示 `s`，读取 `getSize(s)` 和 `toBitmap({ scaleFactor: s })`。按已验证的平台解释尺寸，用 `byteLength === widthPx × heightPx × 4` 和内容区宽高比校验。尺寸或格式不确定就跳过。第 3 节用 PNG 头核对尺寸的步骤只在实验中执行。
4. 一次发送精确长度的 `Uint8Array`，避免将含其他数据的底层 Buffer 池传给渲染进程。Electron 普通 IPC 会复制数据，纳入内存和耗时预算。首期只对已用红、绿、蓝及上下方向色块校准的 32 位像素布局放行，不在 JS 中逐像素交换通道。
5. `capturePage` 不提供整扇系统窗口的像素保证。系统阴影、圆角、macOS 交通灯和 Windows 非客户区都要单独处理。用局部圆角遮罩和随效果衰减的软阴影，macOS 可按 `traffic-light.ts` 的位置与尺寸补画静态圆点。只在确认原图没有原生按钮时绘制，避免双份按钮。实际交通灯可见性和位置保持原状。

### 4.3 多视图合成的边界

由 `PlayerHost`、`BrowserHost`、`LoadingView` 提供可见图层清单，包括 `webContents`、相对内容区的矩形、裁剪、圆角和叠放次序。所有操作都在主进程发起。全尺寸不透明播放页只取顶层，悬浮窗按“底图 + 右下角圆角图层”绘制，浏览器按“壳的 header + 下方内容”绘制。先在本地转场页合成一张纹理，再对整张纹理应用选定效果。

跨多个 `webContents` 不能保证同一时刻取图。多层合成作为后续独立验证项，三期均不依赖它。任何一层受保护、不可用、变更或超时，整次降级。登录、站外内容仍跳过。以后若支持带子视图的整窗显隐，先采集当前可见图层，完成交接后再执行原有关闭回调。恢复时以届时真实可见的图层重新取图。

## 5. 整窗显隐

### 5.1 隐藏时在首帧交接

**`capturePage()` 完成表示拿到像素。`painted(seq)` 才是原窗口执行 `hide()` 的时机。** 两者之间还有位图转换、IPC、纹理上传和绘制。如果先隐藏再等这些工作完成，用户可能先看到桌面，随后又看到原窗口的截图。正常路径只等到特效窗原位覆盖，准备预算暂定 150 ms，超时直接隐藏。老板键始终同步撤图，跳过准备。

```mermaid
sequenceDiagram
  participant W as 真实主窗口
  participant C as 主进程
  participant T as 透明转场窗
  W->>C: close，符合托盘隐藏条件
  C-->>W: 同步 preventDefault，真窗继续显示
  C->>W: 读取位置，确认本轮效果，再 capturePage
  W-->>C: NativeImage
  C->>T: prepare(seq, hide, 效果和种子, 位图, 几何)
  T->>T: 隐藏预绘，进度 0，原位置不变
  T-->>C: prepared(seq)
  C->>T: showInactive，移到真窗上方，要求重绘
  T-->>C: painted(seq)，保持原位
  C->>W: hide，写入 hiddenToTray
  C->>T: play(seq)，0 → 1，消费本轮效果和种子
  T-->>C: done(seq)，画面全透明
  C->>T: hide，释放截图和纹理
```

接入点是 [主窗口的 close 监听](../src/main/windows/main-window.ts) 与 [onMainCloseRequest()](../src/main/index.ts)。保持同步返回值，让监听器能在本次事件中调用 `preventDefault()`。

1. `appState.quitting` 为真时放行。先记录关闭来源及宿主状态，再决定能否执行特效。判定发生在两个宿主的 `onMainWindowClose()` **之前**。播放页、浏览器的 `handleWindowClose()` 可能已经调用 `closePage()`，因此传给它们的 `closeMainWindow` 回调要附上子页面来源，不能仅凭此时的视图数量放行动画。
2. 非主页面关闭、单窗口带子页面、退出、全屏等情况完整走原有分支，保留播放页和浏览器页各自的清理动作。纯主页面且配置为托盘时先确认 `ensureTray()` 成功，再接受隐藏。失败的返回语义见 1.4。
3. 接受后同步返回 `true`。异步准备只持有本次窗口和请求序号。首帧就绪、准备失败、超时共用一次性隐藏操作，先核对最新意图，再调用 `win.hide()`。不得再次调用 `win.close()`，也不重放宿主回调。若已转为显示请求，只撤图，旧任务不能再隐藏新页面。

全屏沿用先退出全屏再隐藏的顺序。把等待 `leave-full-screen` 的监听与当前请求绑定，用户在这时要求显示就移除旧监听，防止迟到的事件再次隐藏窗口。`closeMainWindow === 'quit'` 沿用 `app.quit()` 和现有下载退出确认。

### 5.2 显示

```mermaid
sequenceDiagram
  participant E as 托盘或 Dock
  participant C as 主进程
  participant W as 仍隐藏的主窗口
  participant T as 透明转场窗
  E->>C: 请求恢复主窗口，沿用配对效果
  C->>W: 按需关闭节流，invalidate，frame(seq, capture)
  W-->>C: frame-ready(seq, capture)
  C->>W: capturePage(stayHidden)
  W-->>C: 新 NativeImage
  C->>T: prepare(seq, show, 同一效果和种子, 新位图, 几何)
  T-->>C: prepared(seq)，起点全透明
  C->>T: showInactive，play(seq)，1 → 0
  T-->>C: done(seq)，维持原位的完整截图
  C->>W: showInactive，invalidate，frame(seq, handoff)
  C->>T: moveAbove，保持覆盖
  W-->>C: frame-ready(seq, handoff)，页面已等待两帧
  C->>T: hide，清空并释放纹理
  C->>W: presentWindow，恢复原有焦点策略
```

`showMainWindow(reason = 'direct')` 仍为同步入口。只有托盘展示、Dock、菜单明确带来源，其他调用维持立即显示。已可见时避免再显示一遍截图。切回真实窗口由现有 `presentWindow()` 负责，保留 `YTDC_INACTIVE=1` 时不聚焦的约定。用户在进场期间切到别的应用时，结束动画并用 `showInactive()` 完成显示，不再追抢焦点。

**帧回执的边界**。转场页等待尺寸稳定、纹理已上传、调用 `renderer.render`，跨两次 rAF 才回报。进场起点全透明时也要完成纹理上传和着色器预编译。`ready-to-show` 只表示初次装载达到可显示状态。两次 rAF 同样无法证明系统合成器已提交这两扇窗口。交接若出现一帧桌面、白底或双影，该平台保持直接显隐，按第 12 节验收。

## 6. Three.js 动画与坐标

### 6.1 把截图精确贴回原位

主进程只传转场窗局部坐标。`R` 是真窗 `getContentBounds()`，`D = screen.getDisplayMatching(R)`。默认按 `D.workArea` 创建无边框转场窗，让动画可以伸到原窗口外。在需要完整屏幕、平台允许且不遮住系统 UI 时，范围可扩至 `D.bounds`。macOS 会约束菜单栏附近的 Y 坐标，必须回读转场窗实际的 `getContentBounds()` 作为 `O`。若 `R` 不能完整落在 `O` 内则跳过。

```text
全局屏幕坐标（DIP）                      转场窗坐标（DIP）
O = (-1920, 32, 1920, 1048)             左上角为 (0, 0)
R = (-1660, 96, 1280, 800)       →      截图左上角为 (260, 64)，宽高 1280 × 800
2× 下原图可为 2560 × 1600 px             贴图像素数不影响其 DIP 宽高
```

- 转场页固定 `zoomFactor = 1`。令 `W = O.width`、`H = O.height`，`OrthographicCamera(0, W, H, 0, 0.1, 1000)` 位于 `z = 500`，朝向 −Z。左上角坐标 `(x,y)` 对应场景里的 `(x,H-y)`。画布 CSS 尺寸为 `W × H`，绘图缓冲按该屏 DPR 设置，忽略业务页 75% / 125% 等页面缩放。
- 动画中心固定为 `(R.x - O.x + R.width / 2, R.y - O.y + R.height / 2)`。即使主窗口在左侧副屏、托盘在右侧主屏，所有计算都在窗口所在屏幕内。禁止把多块显示器拼成一个巨型窗口。
- 拖动、DPI 或 `display-metrics-changed` 等事件使坐标失效时取消该次特效。恢复前重新计算位置，外接屏已拔掉且真窗不可达时，先按现有 `WindowStateKeeper.bounds()` 的可见性规则恢复到可见范围，再直接显示。

### 6.2 六个效果共用一个渲染器

只建一个透明 `WebGLRenderer` 和一张截图纹理，使用覆盖绘图区域的平面和 `RawShaderMaterial`。六种效果均可通过片元着色器反向采样。对屏幕上的每个像素计算它对应的原图坐标和透明度。百叶窗和风琴折可用投影公式模拟折面，不需要为每片单独创建纹理或发送 IPC。

- `WebGLRenderer({ alpha: true, premultipliedAlpha: true })` 每帧清透明黑。`DataTexture` 使用原始字节、`flipY = false`、`LinearFilter`，不生成 mipmap。材质 `transparent: true`、`premultipliedAlpha: false`，关闭深度写入和测试。片元输出直通 RGB 和 alpha，由混合阶段完成预乘。原始位图按校准结果处理 BGRA / RGBA，只翻转一次 Y 轴。检查浅色背景黑边、深色背景白边和广色域显示器的色差。
- GLSL 用 `gl_FragCoord` 时先按绘图缓冲与内容区之比换算到 DIP，再转换为左上角原点。令 `p` 为相对截图中心的二维向量，`S` 为截图宽高，`uv = p / S + 0.5`。原型的示例窗口放在画布正中，接入客户端时要把 `viewport * 0.5` 替换成 6.1 的实际局部中心。出界片元输出透明，禁止把边缘像素拉到整个画布。
- `t = 0` 是未经变形的截图，`t = 1` 是完全透明。两个端点走所有效果的公共分支，防止叶片接缝、除零和残留亮点。`q = smoothstep(0, 1, t)`。隐藏时 `t = clamp(elapsed / hideMs, 0, 1)`，显示时 `t = 1 - clamp(elapsed / showMs, 0, 1)`。
- rAF 按单调时间推进，每帧只更新进度。强制绘制两个端点，进场结束保持原位画面等真窗接手。原型中隐藏与恢复之间有 180 ms 停顿，仅用于对比，产品等待用户实际发起恢复。

### 6.3 形变算法

[离线预览源码](window-transition-preview.html)的 `fragment` 字符串包含六个完整的 GLSL 分支。预览用 WebGL2 直接运行，Three.js 可把相同片元源码交给 `RawShaderMaterial`，设置 `glslVersion: THREE.GLSL3` 时移除源码首行版本指令。下方参数与样片一致。

| 效果 | 每像素的计算 |
| --- | --- |
| 螺旋 | 缩放 `s = 1 - q`。按窗口半对角线归一化半径 `r = length(p) / (0.5 × s × length(S))`，采样位置为 `rotate(p, -a) / s`，`a = q × (2.2 + 6.28 × (1 - smoothstep(0,1,r)))` 弧度。末段从 `t = 0.78` 淡出。保持宽高比，长方形旋转时允许伸出原窗口 |
| 百叶窗 | 第 `i` 条的延迟为 `0.32 × i / 9`。剩余 68% 时间内局部角度由 0 转至 90°。相对各自中心线将采样纵坐标除以 `cos(angle)`，超出条带处透明。按角度和距轴距离调暗，接近侧立时淡出，按行索引裁掉窗口外的叶片 |
| 风琴折 | 横向八等分。按 `cos(q × π / 2)` 压缩总宽度。单个折面的局部横坐标构成连续三角波，模拟折痕深度，投影高度随深度收缩。相邻面用不同明暗表现朝向，同一条折痕共享边界 |
| 像素消散 | 样片使用 40×25 网格。每块延迟为 `0.44 × 对角线距离 + 0.30 × hash(格坐标, seed)`，两项均归一化。随后用 26% 的总时长将方块旋转最多 0.62 弧度并缩至零。格子索引必须在有效范围内。其他宽高比按接近正方形的格宽调整行数 |
| 镜头光圈 | 以窗口中心为原点，把极角按 45° 分段并偏移 `0.37π × q`。用 `length(p) × cos(段内角)` 到八边形边界的距离做平滑裁切，开口半径从半对角线降至 0，图文 UV 不变 |
| 显像管 | 前 66% 将高度压到原高的 0.9%，从 57% 到 97% 将宽度压到 0.5%。按到中线的距离指数衰减柔光，最后 10% 淡出。亮度变化限于窄带，无全屏反色 |

螺旋的旋转范围最大。按中心到可绘制区域四边的距离检查路径。靠边或最大化场景，可先等比缩至旋转能完整容纳的尺寸，再在余下时间旋转，进场倒放。空间不足且不能保证交接质量时跳过本轮，不能改成向任务栏移动。所有分母设正数下限，检查极端长宽比和亚像素裁切。

### 6.4 配置与运行时状态

```ts
export const TRANSITION_EFFECTS = ['spiral', 'blinds', 'fold', 'pixels', 'iris', 'crt'] as const
export type TransitionEffect = (typeof TRANSITION_EFFECTS)[number]
export type WindowTransition = 'off' | 'random' | TransitionEffect

// 第二、三期各自接入后再加入 Settings
export type PageTransition = 'off' | 'continuous' | 'fade'
export type WindowSwitchTransition = 'off' | 'auto' | 'focus'

export interface TransitionPair {
  effect: TransitionEffect
  seed: number
}
```

三项设置分别存为 `windowTransition`、`pageTransition` 和 `windowSwitchTransition`，建议新增时都默认 `'off'`。页面切换可选“视频连续变换”或“淡入”，多窗口可选“智能选择”或“仅提示焦点”。“智能选择”根据第 8 节的窗口关系决定，和第 1 节的随机抽取互不影响。关闭某一项不改变 `windowMode` 或 `closeMainWindow`。

每期只加入当期可用字段，同步 `Settings`、`DEFAULT_SETTINGS`、`SettingsPatch`、`normalizeSettings`、`applySettingsPatch`。缺失用默认值，非法旧值回退并写入 `fixed`，非法补丁拒绝整次修改。新增可缺省字段，已有字段含义不变，保持当前版本号。时长和效果名词表 key 用 `Record<TransitionEffect, ...>` 管理，页面不能自由传 shader 源码、资产路径或时长。

`TransitionPair` 与预览状态都不写入配置。主进程把 `off / random` 解析成直接显隐或明确的 `effect` 后，才决定是否取图。种子为 0–255 的整数，用于方块排序，同一轮内固定。预热和真实播放使用同一套源码，避免首次切换效果时同步编译。

## 7. 单窗口切页

第二期从 [SingleWindowHost](../src/main/windows/player-host.ts)、[播放页外壳](../src/render/player/shell.ts) 和 [LoadingView](../src/main/windows/loading-view.ts) 接入。主页保留滚动位置，播放视图保留同一个 `webContents`。本节的“悬浮窗”是主窗口里的子视图。S 键进入的“小窗”会缩小整个原生窗口，仍按原流程处理。

### 7.1 打开新视频

```text
主页面封面               本地转场层               播放视图
┌─────────────────┐      ┌─────────────────┐      ┌─────────────────┐
│ ┌────┐ ┌────┐   │      │  ┌────────┐     │      │ ┌──────────┐ ▤  │
│ │ ▶  │ │    │   │      │  │        │     │      │ │          │ ▤  │
│ └────┘ └────┘   │  →   │  │   ▶    │     │  →   │ │    ▶     │ ▤  │
│ ┌────┐ ┌────┐   │      │  └────────┘     │      │ └──────────┘ ▤  │
│ └────┘ └────┘   │      │                 │      │  标题与评论     │
└─────────────────┘      └─────────────────┘      └─────────────────┘
```

1. 在 [video-intercept.ts](../src/render/main/video-intercept.ts) 所在的隔离世界关联最近一次可信点击、可见封面矩形和同一视频。只为匹配的 `video:open` 附上可选的几何提示。键盘、外链、下载列表、Shorts、卡片被遮挡、页面已滚动或无法匹配时，直接走加载图。不得因缺失封面影响打开视频。
2. 主进程照常用 `classify()` 验证 URL。在播放视图和加载图挂上去**之前**，尝试截取主页封面一次，和 `syncPlayerSession()` 并行，不因等截图推迟 `loadURL()`。若挂载时截图尚未就绪就丢弃，不能事后从被覆盖的主页补截。
3. 调整现有挂载顺序。让可信本地转场视图覆盖主页，原位封面向播放器预留区展开，背景由透明淡入主题色，约 240 ms。播放视图按最终尺寸准备，等转场背景完全覆盖主页后，再把播放视图及需要的加载图放到转场层下方。动画交接前保持转场层在最上面。没有可靠目标位置就用普通淡入。
4. 播放页布局就绪且有可显示的画面后交接。新视频可参考 `requestVideoFrameCallback`，暂停、未起播和加载失败不能无限等帧。动画到点仍无画面就释放截图，交回原加载页或错误页。保持 `loadingSeq` 及原加载超时，不能让上一次动画收起下一次导航的加载图。

### 7.2 播放页与悬浮窗互转

优先在当前播放文档内变换播放器容器。用 `transform`、裁切和圆角让同一个视频节点在两个矩形之间过渡，建议 200–240 ms。宽高比不同时保持画面比例，允许黑边。动画不主动调用 `pause()`、`play()` 或跳转时间。真实视频能否在 GPU 合成、透明背景和重挂视图期间持续出帧，需要实机验收。

| 动作 | 动画与真实布局的衔接 |
| --- | --- |
| 播放页 → 主界面，`goMain()` | 在切换 `ytdc-float` 前记录视频矩形。播放视图暂时铺满，视图和页面背景透明，淡出评论、推荐和控制栏，视频缩到 `floatBounds()` 返回的位置。最后再提交悬浮布局、真实视图尺寸和 8 DIP 圆角。默认 368 × 207 DIP，以用户拖动后的位置为准 |
| 悬浮窗 → 播放页，`restore()` / `openPageFromMain()` | 记录悬浮矩形。沿用 `showFromFloat()` 的透明准备和一次放大，在完整布局下测出目标位置，先把播放器反向变换到旧矩形，再展开并淡入周边内容。新布局可见前由局部静帧或加载层遮住交接，不露出左上角旧画面 |
| 关闭播放页、用户切换到另一个视频、打开设置或下载管理 | 取消当前效果，按原意关闭、导航或打开弹窗。不得把 `closePage()` 解释成返回悬浮窗，也不得让上个视频的画面滑向下个视频 |

**现有防闪帧逻辑继续有效。** 当前 `enterFloat()` 在 macOS 会移除视图，等 50 ms 再挂回。`showFromFloat()` 则通过 `ytdc-float-exiting` 把整个 body 设为透明，等 `player:float-exit-ready`，超时 500 ms。不能在整个 body 透明或不透明加载图覆盖期间直接播放容器动画。新路径要区分“局部遮挡”和“完全隐藏”，在重挂前后保留最后一帧或退回加载图。保留 `setMainCovered()`、拖拽区域、交通灯、焦点及 1 px 重绘兜底。旧的 `floatExitSeq`、新动画序号和回执必须属于同一轮，快速反向时清除临时样式并恢复正确底色。

如果真实播放器变换不稳定，仅在可采集的情况下从 **播放视图自己的** `webContents` 截一次视频区域，在本地层上缩放。画面会短暂停住，声音仍由真实播放器控制。受保护、黑帧、没有合适的视频节点或超出预算时沿用原加载图和布局握手。不要把视频节点移动到另一个文档。

## 8. 多窗口切换

第三期只增强应用主动发起的主窗口与播放窗口切换。[switchWindow()](../src/main/index.ts) 和 [nextWindow()](../src/shared/window-switch.ts) 继续决定目标。切换时保留两扇真窗及播放会话，只改变原本应改变的焦点和层级。不要对失焦窗口调用 `hide()`、`closePage()` 或整窗淡出。

### 8.1 按场景选择效果

| 场景 | 建议行为 |
| --- | --- |
| 首页点击封面，播放窗尚未显示 | 先确定播放窗记忆位置和最终尺寸。若同屏、有可信起点且终点已知，可借用第 2 节的透明窗，只让封面飞入播放区，约 240–300 ms。网络未就绪交回加载图。恢复为小窗、跨屏或缺失端点时直接显示 |
| 两窗已显示，同屏且内容区重叠 | 只截取旧前窗与目标窗相交的部分。从靠近目标窗的一边开始揭开，例如目标窗偏右时从右向左揭开，约 160–200 ms。中心重合时均匀淡出。两窗未重叠的区域不参与动效 |
| 并排、独立显示器或交集太小 | 直接切换焦点，不截图。可在目标窗的客户端区域内短暂显示边缘高光，约 140 ms，不改系统阴影和窗口大小 |
| 目标最小化、在另一个桌面空间、切换全屏、系统切换应用、鼠标直接点另一扇窗口 | 沿用操作系统和已有的 `restore()` / 聚焦逻辑，不拦截 `focus` 反向触发特效 |
| 置顶、小窗、包含内置浏览器或未知视图、正在导航、目标已经获得焦点 | 保留原动作。普通播放窗返回主页时仍由 `yieldFront()` 解除置顶，小窗保留置顶。内置浏览器继续参与 B / Ctrl+Tab 的原有顺序，不采集站外内容 |

### 8.2 只在两个窗口的交集上绘制

设 A 为当前前窗，B 为目标窗，两个矩形均取各自的 `getContentBounds()`，单位为全局 DIP。交集 I 只描述内容区重叠，不包含阴影和原生标题栏。

```text
          A 在前                         B 在前
┌────────────────┐             ┌────────────────┐
│ A              │             │ A              │
│       ┌────────┼──────┐      │       ┌────────┴──────┐
│       │I 显示 A│      │      │       │ I 渐露 B      │
└───────┴────────┘      │  →   └───────┤               │
        │             B │              │             B │
        └───────────────┘              └───────────────┘

I.left = max(A.left, B.left)           I.top = max(A.top, B.top)
I.right = min(A.right, B.right)        I.bottom = min(A.bottom, B.bottom)
源裁剪原点 = I.origin - A.origin       目标贴图原点 = I.origin - B.origin
```

例如 A 为 `(100, 80, 1000, 700)`，B 为 `(700, 280, 900, 600)`，交集为 `(700, 280, 400, 500)`。从 A 的 `(600, 200)` 截 400 × 500 DIP，贴在 B 的 `(0, 0)`。在 2× 屏幕上，800 × 1000 像素的单份位图约 3.05 MiB。宽或高不为正时不取图。

```mermaid
sequenceDiagram
  participant A as 当前前窗 A
  participant C as 主进程
  participant B as 目标窗 B
  participant L as B 内的本地转场层
  C->>C: 确定切换目标，检查交集和窗口层级
  C->>A: capturePage，裁剪到交集
  A-->>C: 一张局部位图
  C->>L: 在 B 的交集位置绘制 A 的截图
  alt 首帧及时就绪，几何和焦点仍有效
    L-->>C: painted(seq)
    C->>B: 执行一次原切换操作
    C->>L: 渐变揭开，显示真实的 B
    L-->>C: done(seq)
    C->>L: 移除并清图
  else 准备失败或超时
    C->>L: 作废并撤层
    C->>B: 请求仍有效时直接切换
  end
```

**先在 B 上铺好交集图，再把 B 提到前面。** 这样可以避免两扇顶层窗口争抢前后位置。局部层用独立可信的 `WebContentsView` 和 Canvas 2D / CSS Mask，严格限制在交集内，避免给业务页注入 WebGL。它也会参与命中测试。必须实测键盘焦点、鼠标点击、拖拽和移除后的黑帧，不能假设透明像素会穿透。若平台无法保证交互，直接切窗，保留焦点提示。

只有窗口前后关系可靠、A 为当前活动窗口、交集没有第三扇窗口遮挡且两端内容稳定时才采用局部截图。单靠矩形不能证明实际遮挡关系。无法确定时走无截图路径。圆角、原生按钮或系统边框覆盖交集时需要裁掉相应区域，做不到就跳过。禁止用截取桌面来推断遮挡。

### 8.3 切换请求只提交一次

保留 [MultiWindowHost](../src/main/windows/player-host.ts) 的 `open()`、`goMain()`、`openPageFromMain()` 和 [presentWindow()](../src/main/env.ts) 语义。通过显式来源区分用户切页与设置、下载、启动参数等内部调用。同一次点击只在入口安排一次转场，宿主内部不再嵌套启动。连续按键时以最新逻辑目标计算下一站，清掉旧截图。若用户已切出应用，迟到的回执不得抢回焦点。

卡片换位、景深、翻页、波纹和百叶交替保留为后续视觉探索。首轮只验证局部揭幕、焦点高光和封面飞入，避免同时冻结两扇窗口的画面。

## 9. 状态、中断与回收

主进程的 `WindowTransitionManager` 只允许一个截图任务占用特效窗。同一业务窗口的显隐和切换请求互斥，优先级为老板键 / 锁屏 / 退出、显隐、应用内切换。新请求取消旧动画，保留最新业务意图，切换操作不得唤回正隐藏的窗口。原生窗口操作由主进程执行，本地绘制层只报告阶段，不决定最终显示谁。

整窗显隐记录 `seq`、期望终态、`hiddenToTray`、当前阶段、配对效果和洗牌顺序、窗口与文档身份、计时器和节流恢复函数。`hiddenToTray` 在实际托盘隐藏后置位，真窗再次显示就清除。只有成功播放过退出动画才有恢复配对。隐藏完成后若用户换账号、导航、切换模式或更改效果，清除配对。下图只描述整窗显隐。

```mermaid
stateDiagram-v2
  [*] --> Visible
  Visible --> PreparingHide: 请求隐藏
  PreparingHide --> Hiding: 原位截图已绘制，隐藏真窗并记录效果
  Hiding --> Hidden: 画面透明，释放纹理
  Hidden --> PreparingShow: 请求显示
  PreparingShow --> Showing: 新截图和转场窗就绪
  Showing --> Handoff: 已展开，显示真窗
  Handoff --> Visible: 真窗重绘，撤掉转场窗
  PreparingHide --> Visible: 撤销隐藏
  PreparingHide --> Hidden: 准备失败或超时，直接隐藏
  Hiding --> Visible: 收到显示，立即恢复
  PreparingShow --> Hidden: 撤销显示
  PreparingShow --> Visible: 新帧不可用，直接显示
  Showing --> Hidden: 再次隐藏
  Handoff --> Hidden: 再次隐藏
```

| 情况 | 处理 |
| --- | --- |
| 连续同向请求 | 合并，不重新截图或重复执行关闭回调。带刷新或导航的直接显示请求优先 |
| 反向请求 | 首期立即去掉截图，按最后一次请求落到稳定终态。每次撤销先增加 `seq`，旧 capture Promise、rAF、回执、超时及全屏监听均不得触碰新请求 |
| 老板键 | 在 `toggleBossKey()` 判断可见窗口前，记录是否有在途显隐，再同步撤掉转场窗和局部层，作废任务与配对，不等清理回执。真窗仍可见就照常暂停并隐藏。若显隐在途且真窗均已隐藏，本次保持隐藏，避免掉进 `summonMain()` 反而露出主页。无在途任务时保留老板键原有的召回行为 |
| 隐藏会话 | 从 `hasShownWindow()`、`conceal()` 的 `BrowserWindow.getAllWindows()` 和 `browser-window-focus` 恢复判断排除转场窗。`hiddenByBossKey` 为真时跳过动画，继续由原逻辑负责 `app.hide/show` 和音视频恢复 |
| 锁屏、休眠、退出、重启 | 先同步撤图，停止新请求，不为清理截图而显示主窗口。`before-quit` 在下载退出确认前就撤图，取消退出时恢复接收请求，确认后销毁辅助窗。`restartApp()` 的 `app.exit(0)` 不走 `before-quit`，单独清理 |
| 页面或 GPU 异常、几何变化、透明失效、超时 | 主窗口仍有效且尚未执行原操作时，根据最后有效意图调用原始 `hide()` 或 `presentWindow()`。已提交的操作只清理动画。崩溃或未响应的转场窗由主进程直接销毁。真窗已销毁时只回收，不重新创建 |
| 用户切到其他应用 | 撤掉正在显示的截图，不把应用抢回前台。区分用户主动切换和业务调用 `win.hide()` 产生的正常失焦，避免退出动画刚启动就被取消 |

清理入口幂等。先隐藏转场窗，撤销相关监听和计时器，按所有权归还后台节流。转场页停止 rAF，清透明帧，解绑纹理，`texture.dispose()` 并丢弃像素引用。空闲只允许保留一套无截图的着色器、网格和小画布。清空回执超时就销毁窗口。关闭功能、真窗销毁或应用退出时释放几何、材质和渲染器，销毁辅助窗，防止其阻止 `window-all-closed`。

取消后只接受原任务的清空确认，不能再接受它的 `painted` 或 `done`。即使新请求已更新 `seq`，仍用原窗口实例和原序号核对 `cleared`。显示交接时 `showInactive()` 只负责接回画面，若等待重绘超时，撤图后仍按最新焦点意图完成 `presentWindow()`。老板键、锁屏和用户已切出应用时不得抢回焦点。

## 10. 本地页面与 IPC

### 10.1 隔离边界

- 增加 `transition` 角色，由 `webPreferences('transition')` 使用专用内存分区、`contextIsolation: true`、`sandbox: true`、`nodeIntegration: false`、`webSecurity: true`、`devTools: false`。不复用 YouTube 分区、登录信息或 `ytdc-media` 协议。当前入口有全局 `--no-sandbox`，不能依赖 Chromium 系统级沙箱保护截图。
- 仅加载随包发布的 `resources/transition.html`。CSP 采用 `default-src 'none'`，样式只允许本地固定样式表或带哈希的静态样式。渲染逻辑由 preload 在隔离世界启动。拒绝外部请求、权限、导航、重定向和新窗口。既不向主世界暴露对象，也不把截图送回 YouTube。
- `src/shared/ipc.ts` 的 `Role` 增加角色，现有 `ALL` 仍只包括 `main/player/browser`，`SWITCH_ORDER` 不变。`registerContents`、`allowLocalPage` 登记精确本地页。`ipc-router.ts` 当前也允许 YouTube 来源，对 `transition` 加专门分支，只允许受控窗口、当前顶层 frame 和完全匹配的本地文件 URL。发截图前也要核验同一组条件，换文档直接销毁。
- `src/main/zoom.ts` 在 `web-contents-created` 就注册，此时可能尚未登记角色。按专用分区的 session 身份提前排除转场页，同时排除 `zoom:changed` 和其他业务广播。不要让 125% 的业务缩放再放大一次转场画布。

### 10.2 第一期的通道

| 通道 | 方向及权限 | 载荷和用途 |
| --- | --- | --- |
| `transition:frame` | 主进程 → 指定的 `main` | `{ seq, phase: 'capture' / 'handoff' }`，要求等待两帧 |
| `transition:frame-ready` | 仅 `main` → 主进程 | 回传 `seq, phase`。只认可当前主窗口文档，无权指定目标或要求截图 |
| `transition:prepare` | 主进程 → 指定的 `transition` | `{ seq, direction, viewport, rect, effect, seed, widthPx, heightPx, format, pixels, durationMs }`。只传局部 DIP、具体效果参数和一次性像素 |
| `transition:command` | 主进程 → 指定的 `transition` | `{ seq, op }`，`op` 取 `paint / play / clear` |
| `transition:status` | 仅 `transition` → 主进程 | 预热完成 `ready` 携带能力上限。任务回执带 `seq` 和 `prepared / painted / done / cleared / failed`，失败仅允许枚举原因 |

页面没有“截任意窗口”“按 ID 读图”或“控制原生窗口位置”的通道。新增的两个上行通道在 `SEND_ROLES` 明确列举，在 `registerIpc()` 注册。除路由校验外，还校验载荷类型、请求序号、发送方实例、阶段顺序和文档是否变化。转场进程故障走主进程超时，不能依赖最后一条消息必达。

### 10.3 单窗口与多窗口的扩展

- **应用内绘制层**。第 7、8 节的局部截图仅发给经登记的本地转场页。用同一个受控本地入口创建短期 `WebContentsView`，为其单独绑定 `seq`、宿主、允许的矩形和绘制类型，使用 Canvas 2D / CSS，不创建 WebGL 上下文。加载图已有自己的超时、底色、位置和层级，继续由原 `LoadingView` 管理。局部层单独管理生命周期，不给浏览器共用的 `loading.html` 新增收取截图的权限。
- **动作与回执**。将 `transition:prepare` 扩展为有判别字段的载荷。整窗只收六种显隐效果，局部层只收固定的封面、静帧或揭幕参数，封面飞入由顶层特效窗处理。新增 `transition:layout` 由主进程向指定播放器发出测量、缩放或撤销请求，`transition:layout-ready` 仅 `player` 回传序号、阶段及可选的播放器矩形。若扩展 `player:float-exit-ready`，同步改发送端、IPC 契约和等待者，拒绝过期序号。焦点提示只发送固定动作，不传截图。
- **坐标来源**。主页面通过 `video:open` 附上可选的封面矩形，沿用原有主世界消息的 `source`、`origin`、token 和主进程 URL 分类校验。页面只报告当前视口内的 CSS 像素，不接受屏幕坐标、任意窗口 ID、贴图 URL 或路径。主进程使用本次 `wc.getZoomFactor()` 将矩形边缘换为 DIP，左上向下取整、右下向上取整，再按宿主视图偏移换算。检查有限数、正面积、视口范围、尺寸上限、当前文档和匹配的视频。无效几何只取消特效，视频按原规则打开。捕获像素倍率只用于位图校验。
- **撤销与回收**。遇到导航、缩放、几何变化或宿主销毁，撤销所有临时层与样式。移除 `WebContentsView` 后显式关闭不再复用的 `webContents`。局部图层清空和销毁不能影响正常播放页、浏览器或正在使用的加载图。

### 10.4 构建与文件分工

| 落点 | 计划改动 |
| --- | --- |
| `src/main/index.ts`、`windows/main-window.ts`、`tray.ts`、`menu.ts`、`boss-key.ts` | 关闭前判断，召回来源，老板键排除辅助窗，组合根绑定退出和设置联动 |
| `src/main/windows/window-transition.ts`、`transition-window.ts` | 分别负责请求生命周期、截图与交接，以及透明窗的创建、预热、权限和销毁 |
| `src/main/windows/web-preferences.ts`、`src/main/ipc-router.ts`、`src/main/zoom.ts` | 专用分区、角色检查、固定缩放，跳过转场页的全局广播 |
| `src/main/windows/player-host.ts`、`browser-host.ts`、`loading-view.ts` | 第一期补齐关闭来源和状态查询。后续在播放宿主协调动画、视图挂载与原加载图，维持浏览器原切换行为 |
| `src/shared/window-transition.ts`、`src/shared/ipc.ts` | 纯函数计算局部坐标、时间进度、资源预算、状态迁移和洗牌顺序，随机数作为入参。声明通道和载荷类型 |
| `resources/transition.html`、`src/preload/transition.ts`、`src/render/transition/` | 静态空壳。preload 只安装 jsb 并调用启动函数。render 负责画布、着色器、时间轴、释放和丢失上下文处理 |
| `src/render/main/index.ts`、`main/video-intercept.ts`、`player/shell.ts`、`shared/css/player.css` | 主页隔离世界两帧回执。后续由页面层测量封面和播放器，执行或撤销临时样式，主进程不读 YouTube DOM |
| `package.json`、`pnpm-lock.yaml`、`electron.vite.config.ts` | 开发依赖加入经核验的 `three` 和匹配的 `@types/three`，只在新 preload 入口静态按需导入。保持 `isolatedEntries: true`、`externalizeDeps: false`，产物为独立 `transition.cjs`。不影响其他页面包，不从 CDN 加载 |
| `src/shared/settings.ts`、`src/render/settings/App.vue`、`settings.css`、`src/shared/i18n/{zh,zh-TW,en}.json` | 补齐枚举、默认值、读取和写入校验、单选组、示例预览、状态提示和三语文案。由 `settings().onChange` 更新主进程策略 |
| `tests/unit/window-transition.spec.ts`、`tests/unit/settings.spec.ts` | 状态、几何、预算、设置校验。应用接入后补端到端验证 |

不修改 Electron 版本、`src/index.ts` 或更新协议，不引入原生模块。实现时检查打包产物可以离线加载，增量包和安装包从各自位置解析资源。

## 11. 性能预算与降级

以下为首轮验证阈值，按实测分布调整。**特效失败只影响这一段动画，不能让用户失去窗口。**

| 项目 | 预算与措施 |
| --- | --- |
| 预热 | 功能允许且主页面稳定后，空闲时准备一个隐藏转场窗，用小纹理预编译同款 shader。首次请求若未就绪直接显隐，不阻塞启动。只复用清空过的窗口 |
| 输入贴图 | 建议首期不超过 4,194,304 像素（RGBA8 为 16 MiB）。先用 DIP 和显示器倍率预判，取图后再复核。超限跳过，避免为缩图额外同步编码 |
| 绘图缓冲 | 上限暂定 8,388,608 像素，检查 `MAX_TEXTURE_SIZE`、`MAX_RENDERBUFFER_SIZE` 和 `MAX_VIEWPORT_DIMS`。超限可把画布 DPR 调低，几何不变，若交接时文字明显变糊则直接跳过 |
| 内存 | 1280×800 DIP 在 2× 下，仅一份位图就占 15.625 MiB。另有 NativeImage、IPC 副本、GPU 纹理、透明缓冲及多重采样开销。4K 单个 RGBA8 缓冲约 31.6 MiB。空闲时缩小绘图缓冲，停掉所有 rAF，压力大或长时间空闲就销毁转场窗 |
| 整窗显隐等待 | 从用户请求到开播，隐藏最多 150 ms、显示最多 180 ms，包括截图、传输、绘制和回执。显示后交接最多再等 80 ms。主进程总超时 750 ms（最长路径 180 + 380 + 80 ms，另留调度余量），不能按步骤无限续期。同步位图转换不可被定时器抢占，返回时再次检查截止时间 |
| 切页与切窗等待 | 不让截图阻塞导航或起播。多窗口交集图的准备预算先定为 50 ms，超时直接执行切换。连续按键时不等待上一段动画完成。任一画面失效都撤掉临时层，不能更改播放进度、音量或用户手动暂停的状态 |
| 帧率 | 60 Hz 下帧间隔目标约 16.7 ms。热态准备耗时 P95 目标 ≤100 ms，动画帧间隔 P95 ≤25 ms。使用时间推进，严重卡顿或 `webglcontextlost` 立即完成原始操作，GPU 进程异常后本次会话停用 |
| 隐私和诊断 | 截图只在内存中短暂存在，不写文件、剪贴板、配置或统计。`[transition]` 只记录方向、效果 ID、阶段、耗时、像素尺寸和降级原因，禁止页面标题、URL、账号及图像内容 |

## 12. 落地顺序与验收

1. **原型验证**。在未打包环境用开发开关接入。先做静止截图替换，保持 300 ms 后撤掉，让位置误差、黑边和前后景问题容易观察。通过后再启用第 6 节形变。独立实验已经验证取图、纹理上传和透明背景，真窗与转场窗的交接仍是首个待验收项。
2. **第一期，主窗口显隐**。按 1.2、1.3 和 6.4 接入设置选择、随机配对和六种效果。业务入口见 1.4。通过 `settings:set` 保存，下次显隐立即生效，设置修改无需重启。
3. **第二期，单窗口切页**。先验收封面与加载图的交接，再验证同一视频节点连续缩放。若平台上存在黑帧，先保留原布局握手，只有通过验收的路径才展示对应选项。
4. **第三期，多窗口切换**。先只做焦点提示，再验证重叠区域揭幕，最后验证跨窗口封面飞入。每项独立降级。两窗截图做三维换位不在这三期范围内。

各期分别验证平台。先测 macOS，再测 Windows。Linux X11 需要桌面合成器和层级验证。Wayland 缺少可靠的全局定位与层级控制，跨窗动画默认跳过。平台未验证时，真实窗口沿用原动作。

| 验收项 | 方法与通过标准 |
| --- | --- |
| 纯函数 | `pnpm typecheck`、`pnpm test`。覆盖负坐标、混合 DPI、同屏定位、六种效果的两个端点、过期回执、反向请求和超时幂等 |
| 选择与预览 | 固定六种效果逐个试选并重启验证，检查关闭、随机、减少动态效果、非法设置、保存失败、键盘、窄面板和三语显示。预览不截当前窗口，不影响正式抽取顺序 |
| 随机与中断 | 注入固定随机数验证一组六个 ID 不重复、跨组不连抽、零或单候选、隐藏和恢复使用同一个效果和种子、重复消息只消费一次。隐藏后切换配置或恢复失败时清掉配对状态 |
| 逐帧检查 | 首尾像素一致或全透明，中间无采样越界。螺旋四角不切边，百叶窗无残缝，风琴折折痕相接，像素消散无闪烁，光圈内文字不移动，显像管无整屏闪光 |
| 真机交接 | `pnpm build:vite` 后用临时 `YTDC_USER_DATA` 验证。以静态网格和真实主页分别观察，录制测试桌面逐帧检查。原位边缘偏差 ≤1 DIP，无空白间隙、旧帧、整屏底色或可见双影。禁用动画时完全不创建转场窗 |
| 几何与系统 | 窗口化、最大化、1× / 2×、Windows 125% / 150%、业务缩放 75% / 100% / 125%、双屏负原点、屏幕拔插。真窗无临时铺屏尺寸写入，外接屏移除后仍可找回 |
| 焦点与输入 | 借助 `YTDC_INACTIVE=1` 验证后台路径，再用正常模式实测鼠标穿透、Dock、任务栏、系统切换和托盘。转场窗不抢焦点、不留任务栏按钮，真窗恢复后能立刻交互 |
| 内容与隐私 | 在隐藏期间刷新、切换主题或账号。确认显示用新帧或直接显示。验证版本更新提示、Shorts、设置、下载、登录、加载图、站外内容、单窗口悬浮窗均无误截、误播放或底页泄露 |
| 中断 | 在准备、播放、交接各阶段触发老板键、锁屏、快速反向、退出确认取消、重启、切换模式和主窗口销毁。不能残留截图、唤回本应隐藏的窗口或延迟暂停音频 |
| 关闭语义 | 逐一测试系统关闭、Windows 三键、单窗口播放页 / 浏览器发起关闭、托盘创建失败、退出下载确认取消。每次请求只提交一次，首帧超时直接隐藏，旧回执不能再次关闭或恢复 |
| 单窗口切页 | 卡片、无封面入口、换视频、慢网、暂停、竖屏、剧场模式、拖动后的悬浮窗、快速往返及打开设置。保持同一视频的时间与播放状态，目标位置正确，无左上角旧帧、全窗黑屏、悬空加载图或残余透明样式 |
| 多窗口切换 | 交集为空、部分重叠、完全重叠、第三窗遮挡、跨屏、小窗置顶、快捷键连按及浏览器参与轮换。用 8.2 的矩形作单测。未重叠区域不变暗，焦点仅交给最终目标，切换后两窗坐标不变，检查点击不丢失 |
| IPC 与清理 | 伪造来源、角色错误、过期请求、越界矩形、文档中途跳转时拒绝交付像素。检查特效窗从窗口枚举的业务消费者、缩放同步和切换顺序中排除，首次创建、复用和销毁后均无旧图 |
| 故障与资源 | 模拟空图、GPU 禁用、WebGL2 不可用、渲染崩溃、回执丢失、超大屏。连续 100 次显隐，最后请求生效，辅助窗最多一个，空闲无动画循环，CPU / GPU 内存无持续增长。分别统计冷启动、热态和回退次数 |

功能落地后再同步 [架构文档](../docs/architecture.md)、`CHANGELOG.md`、三份 README 和 `2026-12-31-window-visibility-transition_changes.md`。本文和样片只描述方案，当前客户端行为不变。

### API 参考

- Electron [透明窗口限制与鼠标穿透](https://www.electronjs.org/docs/latest/tutorial/custom-window-styles) · [BrowserWindow](https://www.electronjs.org/docs/latest/api/browser-window) · [WebContents.capturePage](https://www.electronjs.org/docs/latest/api/web-contents#contentscapturepagerect-opts) · [NativeImage](https://www.electronjs.org/docs/latest/api/native-image)
- Electron [Screen](https://www.electronjs.org/docs/latest/api/screen) · [Tray](https://www.electronjs.org/docs/latest/api/tray) · [SystemPreferences](https://www.electronjs.org/docs/latest/api/system-preferences)。版本差异以仓库锁定的 `electron.d.ts` 和实机结果为准。
- Electron [View](https://github.com/electron/electron/blob/v45.6.1/docs/api/view.md) · [WebContentsView](https://github.com/electron/electron/blob/v45.6.1/docs/api/web-contents-view.md) · MDN [Web Animations API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Animations_API) · [View Transition API](https://developer.mozilla.org/en-US/docs/Web/API/View_Transition_API)
- Three.js [WebGLRenderer](https://threejs.org/docs/#WebGLRenderer) · [DataTexture](https://threejs.org/docs/#DataTexture) · [ShaderMaterial](https://threejs.org/docs/#ShaderMaterial) · [资源释放](https://threejs.org/manual/en/cleanup.html)
