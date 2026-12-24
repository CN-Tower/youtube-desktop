# 手柄操作：实现说明

| 项目 | 内容 |
| --- | --- |
| 状态 | 已实现 M1~M4 的代码，2026-12-23。macOS、Electron 45.6.1 下用假手柄（方案 16.2）在本地夹具页面上跑通单窗口、多窗口、125% 缩放三轮；没有接真实手柄（M0、16.3 未做），没有连真实 YouTube（本机连不上），Windows / Linux 未测 |
| 对应方案 | [2026-12-17-gamepad.md](2026-12-17-gamepad.md)（下文"方案 x.y"） |
| 代码编号 | 注释里的"gamepad x.y"指方案章节 |

实现按方案的结构走：页面隔离世界里用 Gamepad API 读手柄，`PadTracker` 换成逻辑按钮，按"页面 × 场景"查映射表；焦点移动、滚动、手柄菜单在页面里完成；点击和 YouTube 快捷键由主进程 `sendInputEvent` 发成可信输入；主进程按前台窗口和 `frontRole()` 指定唯一的响应页面。和方案不同或方案没写清的地方见第 2 节，没有验证的事项见第 3 节。

---

## 1. 改动清单

| 文件 | 改动 |
| --- | --- |
| `src/shared/gamepad.ts`（新增） | 逻辑按钮、摇杆 / 扳机阈值和滞回、`PadTracker`（边沿、按住重复、基线、多手柄"或"合并、确认键对调）、右摇杆速度、映射表 `GAMEPAD_MAP` + `SCENE_FALLBACK` + `bindingFor()`、`GamepadKey` 白名单和 `GAMEPAD_KEYS`、`parseGamepadInput()`、假手柄 `devPadToRaw()` |
| `src/shared/spatial-nav.ts`（新增） | `pickNext()`（方向过滤、同行同列优先、`major² × 13 + minor²`、同区域优先）、`nearest()` |
| `src/shared/window-switch.ts` | 新增 `frontRole()`，`switchWindow` 和手柄共用 |
| `src/shared/settings.ts` | `gamepad: { enabled, confirm }`，默认 `{ true, 'south' }`；patch 可以只改一项；`normalizeSettings` 两项分别校验；`version` 不变 |
| `src/shared/ipc.ts` | `gamepad:input`（Send，ALL）、`gamepad:state`、`gamepad:dev-pad`（Push）；`window:switch` 的角色加 browser |
| `src/shared/i18n/{zh,zh-TW,en}.json` | 设置项、确认键、已连接列表、按键说明、手柄菜单、底部提示，共 42 个 key |
| `src/main/gamepad.ts`（新增） | 响应页面的计算和推送（同一轮事件循环合并）、`gamepad:input` 的校验和 `sendInputEvent`、拒绝日志（每页每个原因一次）、每秒 120 次限流；未打包时的 `__ytdcGamepad`、`__ytdcGamepadFocus`、`__ytdcGamepadResponder` |
| `src/main/index.ts` | `initGamepad()`；注册 `gamepad:input`；`switchWindow` 用 `frontRole()`；`stateChanged` 回调、设置变化、老板键显隐时 `refreshGamepad()`；未打包时多挂 `__ytdcBrowsers` |
| `src/main/windows/main-window.ts` | `onMainCoveredChange()`：`setMainCovered` 被调用时回调 |
| `src/main/windows/player-host.ts` | `HostCallbacks.stateChanged()`，`pushState()` 末尾调用 |
| `src/main/windows/browser-host.ts` | `shellContents()`、`hostWindow()` 改为公开；新增 `scrollContent(dx, dy)`（内容视图中心先 `mouseMove` 再 `mouseWheel`） |
| `src/render/gamepad/`（新增） | `index.ts` 调度（轮询、场景、导航层压栈 / 出栈、初始目标、到头滚一屏、翻页、确认 / 返回 / 菜单、右摇杆、键鼠共存、站内跳转重置）；`layers.ts`；`targets.ts`；`scroll.ts`；`ring.ts`；`menu.ts`；`main.ts` / `player.ts` / `browser.ts` 三个 profile |
| `src/render/shared/css/gamepad.css`（新增） | 焦点框（light DOM）和手柄菜单（shadow root）共用一份 |
| `src/render/shared/selectors.ts` | `gamepadPlayers`、`gamepadCards`、`gamepadCardLink`、`gamepadCardMenu`、`gamepadPopups`、`gamepadSearch`、三个区域选择器 |
| `src/render/main/index.ts`、`player/index.ts`、`browser/index.ts` | 各加一行 `initGamepad(profile)`；主页面在设置 modal 之前初始化 |
| `src/render/settings/mount.ts`、`src/render/downloads/index.ts` | `registerLayer()`：交出 closed shadow root、`close`、初始目标；设置 modal 另有 `switchTab(±1)` |
| `src/render/settings/App.vue`、`settings.css` | 设置 → 快捷键加"手柄"和"手柄按键"两节（方案 12.2） |
| `tests/unit/gamepad.spec.ts`、`spatial-nav.spec.ts`（新增）；`settings.spec.ts`、`window-switch.spec.ts` | 方案 16.1 的用例 |
| `.claude/skills/drive-player-page/scenario-gamepad.mjs`、`gamepad-fixture.mjs`（新增）、`SKILL.md` | 假手柄场景；离线夹具启动器；用法和坑 |
| `docs/architecture.md` | 模块地图、`src/shared` 说明、5.3 通道、新增 6.11 手柄、安全表、日志前缀、开发用全局函数 |
| `docs/youtube-desktop.md` | 7.15 加手柄一组 |
| `CHANGELOG.md`、三份 README、`app/README.md` | 新功能，注明 Windows、Linux 未实测 |

## 2. 过程中的决定

1. **假手柄发给全部页面，不只发给响应页面**（方案 16.2 写的是"发给响应页面"）。真实手柄每个可见页面都能读到，只是只有响应页面轮询。只发给响应页面的话，按选择键切到播放页后，松开的状态到不了新页面，新页面的基线也记不上。
2. **`__ytdcGamepadFocus` 模拟前台窗口**。`YTDC_INACTIVE` 的窗口不抢前台，`getFocusedWindow()` 一直为空，没有它场景跑不起来。只在未打包时存在，打包后 `focusedWindow()` 只看真实焦点。
3. **找元素的结果缓存 200ms，位置每次重新量**（方案 8.2 写的是"结果缓存 200ms"）。按住方向键时 120ms 重复一次，期间页面在平滑滚动，用缓存里的旧矩形会选错。`querySelectorAll` 和祖先检查是开销大的部分，`getBoundingClientRect` 每次量。
4. **通用元素里比半个视口还大的不算目标**。带 `tabindex` 的大容器按"嵌套取外层"会吞掉里面所有的按钮；方案没提，加这一条兜住。
5. **包住当前目标、或被它包住的元素不参与方向选择**。方案 8.3 第 1 步的"候选下沿低于当前下沿"排除不了包住当前目标的大元素（它的下沿也更低），单元测试发现后补了显式的包含判断。
6. **确认键在焦点框隐藏时只显示焦点框**，和方向键一样。动过鼠标后焦点框藏起来了，A 直接点一个看不见的目标容易误操作。
7. **焦点框显示期间每 150ms 检查一次导航层**。X 打开卡片菜单、B 发 Esc 关闭弹层都是异步的，这样弹层一出现焦点就进去，关掉后回到原来的卡片，不用等下一次按键。
8. **下载管理 modal 也注册成导航层**。方案只要求设置 modal，但下载管理同样是主页面上的 closed Shadow DOM modal，不注册的话焦点会跑到它后面的页面上。
9. **通用可点元素的选择器留在 `targets.ts`**（方案 8.2 写"写进 `SEL`"）。它们是 HTML / ARIA 的通用写法，不是 YouTube 的结构，YouTube 改版不会改它们；`SEL` 只放 YouTube 的选择器。
10. **焦点框只有一圈蓝色实线，紧贴目标外沿**（2026-12-24 按反馈修改）。最初按方案 8.5 加了一圈半透明黑描边和 1px 间隙，和目标自己的边框叠在一起像两层边框。框画在目标外面（卡片、播放器、按钮的外侧），底下是页面底色，不需要描边。
11. **焦点框颜色直接用 `html[dark]` 选择器**，不用 `watchTheme`：`watchTheme` 会顺带发 `app:theme`，浏览器壳页的 browser 角色不允许发这个通道。
12. **主界面菜单的"后退 / 前进 / 刷新"放在同一行**，三个按钮平分；方案 11 的线框图没画主界面菜单。
13. **播放页的 ↑ / ↓（Shorts）发之前让 DOM 焦点离开按钮**，其它播放器按键发之前把焦点给播放器（方案 9.4）。主界面 Shorts 同样处理。

## 3. 没有验证的事项

| 项 | 现状 | 怎么验证 |
| --- | --- | --- |
| 方案 3.2 的 7 项（M0） | 没有真实手柄，全部未做：数据发给哪些页面、手柄何时出现、各品牌的布局和序号、主页键、125% / 75% 下真实点击、`mouseLeave` 能否清掉悬停、Shorts 上的 ↑ / ↓ 和 `>` / `<` 的写法 | 接真实手柄按方案 16.3 测，结论补进方案第 3 节 |
| 真实 YouTube 页面 | 本机连不上 YouTube，场景跑在本地夹具上。夹具只模仿 `SEL` 里的结构，卡片 ⋮ 按钮、弹层、搜索框选择器在真实页面上是否命中没有确认 | 有代理时 `run.mjs --scenario scenario-gamepad.mjs` 单窗口、多窗口各跑一次 |
| 用户激活下的全屏 | 场景确认了 X 发出的 k 是可信按键、带用户激活；Y 进全屏没有测（会切换桌面空间） | 手工按 Y |
| Windows、Linux | 未实测 | 方案 16.3 |

## 4. 验证结果

- `pnpm typecheck`、`pnpm test`（240 项）通过。
- `gamepad-fixture.mjs --mode single`：36 项全部通过；`--mode multi`：35 项全部通过；`--mode single --zoom 125 --size 1500x950`：36 项全部通过。`main.log` 里没有 `[gamepad] rejected`；`[page:player] [gamepad] k 键没有切换播放状态` 是夹具播放器没有 YouTube 快捷键造成的，接真实 YouTube 时不应出现。
- 截图看过焦点框（播放器、卡片）、手柄菜单（行内两个按钮、底部提示）、设置 → 快捷键的"手柄"一节。
