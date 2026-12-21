# 播放页剧场模式与右下角小播放器：实现说明

| 项目 | 内容 |
| --- | --- |
| 状态 | 已实现，2026-12-14。macOS、Electron 45.6.1 下按方案第 7 节实测；未登录；Windows / Linux 未测 |
| 对应方案 | [2026-12-14-theater-mode.md](2026-12-14-theater-mode.md)（下文"方案 x.y"） |
| 代码编号 | 注释里的"theater x.y"指方案章节 |

实现和方案一致：剧场模式铺满只改一条 CSS；右下角小播放器把 `#movie_player` fixed 到右下角，默认模式和剧场模式共用一条判断规则；X 键在原按键目标上派发 `t` 键。没有改主进程、IPC 契约和设置。

---

## 1. 改动清单

| 文件 | 改动 |
| --- | --- |
| `src/render/player/corner-player.ts`（新增） | `initCornerPlayer()`：监听滚动、`ytd-watch-flexy` 属性、全屏、页内跳转，播放器占位容器滚到 header 下面时切换 `ytdc-corner` / `ytdc-corner-player`，并派发 `resize` |
| `src/render/player/theater.ts`（新增） | `toggleTheater(e)`：X 键转发成 T；1s 后没切换且剧场按钮可见时写 `[theater]` 告警 |
| `src/render/player/index.ts` | 顶层创建 `corner`；`applyState` 里在 `applyLayout()` 之前调 `corner.setState()`；keydown 加 X（不处理按住重复、小窗、悬浮窗、Shorts） |
| `src/render/shared/css/player.css` | 剧场容器 `calc(100vh - 48px)`；右下角位置、尺寸、圆角；三层祖先容器 `z-index: 2100` |
| `src/render/shared/selectors.ts` | 新增 `theaterContainer`、`playerContainer`、`theaterButton` |
| `src/render/settings/App.vue`、`src/shared/i18n/{zh,zh-TW,en}.json` | 快捷键列表加"剧场模式 / 恢复：X、T"（`shortcutTheater`） |
| `.claude/skills/drive-player-page/`（新增） | `run.mjs` 启动应用并打开播放页，`scenario-theater.mjs` 是方案第 7 节的验证场景，`SKILL.md` 写用法和坑 |
| `docs/architecture.md` | 4.2 `player/` 模块说明；第 11 节 `[theater]` 日志；第 15 节依赖的 YouTube 非公开实现、自动化测试现状 |
| `docs/youtube-desktop.md` | 8.9 快捷键表加 X、Esc 说明；8.11 回到顶部和小播放器的位置关系；附录 A 加剧场容器、剧场按钮 |
| `CHANGELOG.md`、`README.md`、`README_zh-tw.md`、`README_en-us.md`、`app/README.md` | 新功能和快捷键 |
| `specs/2026-12-14-theater-mode.md`、`specs/2026-12-14-theater-mode_changes.md`（本文件） | 方案和实现说明 |

## 2. 过程中的调整

1. **右下角小播放器扩展到默认模式**。最初按"剧场模式下滚过一屏"实现，判断剧场容器 `#full-bleed-container`。按补充需求改为两种模式都显示，判断对象换成两种模式共有的占位容器 `#player-container`（方案 2.1），逻辑从 `theater.ts` 拆到 `corner-player.ts`。默认模式的播放器不到一屏高，按"整块滚出可视区"判断，不等滚满一屏（方案 4.2）。
2. **层级多抬一层**。默认模式下带 `view-transition-name` 的是 `#player-container`，剧场模式下是 `#player-full-bleed-container`，两者都要抬到 2100，否则小播放器被推荐列表盖住、点不到（实测 `elementFromPoint` 命中缩略图）。
3. **X 键不点剧场按钮兜底**。合成 T 键和点按钮都能切换，但 YouTube 的切换是异步的，兜底点击可能和迟到的切换叠加成"没切"，所以只告警不补救（方案 3.3）。

## 3. 验证结果

### 3.1 静态检查

- `pnpm typecheck`：通过（tsc + vue-tsc）。
- `pnpm test`：72 个用例全部通过（本次没有新增 `src/shared` 逻辑，没有新增单元测试；新增的 i18n key 由 `i18n.spec.ts` 检查三份一致）。

### 3.2 真实应用

`pnpm build:vite` 后用 `drive-player-page` 跑 `scenario-theater.mjs`：

| 配置 | 结果 |
| --- | --- |
| 单窗口，1200×800，浅色，缩放 100% | 35 项全部通过 |
| 多窗口，1200×800，浅色，缩放 100% | 34 项通过；"页内切换视频"一项因推荐列表未加载 `SKIP` |
| 单窗口，1400×900，深色，缩放 125%（视口 1120×720） | 35 项全部通过 |

关键测量（单窗口 1200×800）：

| 项 | 结果 |
| --- | --- |
| 剧场容器 | y=48，1200×752（窗口 800 - 48）；标题从 y=812 开始，在第一屏之外 |
| 默认模式显示时机 | 播放器 822×462（y=60）；滚动 444px（还露出 30px）不显示，475px 显示 |
| 剧场模式显示时机 | 滚动 692px 不显示，800px 显示 |
| 右下角位置 | 400×225，右边缘 1176（窗口 - 24），下边缘 716（窗口 - 84） |
| 回到顶部按钮 | y=732 ~ 776，在小播放器下边缘 716 之下，不被遮挡 |
| 画面与控制栏 | 视频 400×225，控制栏收窄到 376px |
| 层级 | 小播放器中心点命中 `#movie_player`；header 在最上层；YouTube 菜单 `tp-yt-iron-dropdown` 层级 2202，盖在小播放器上 |
| 窄窗口（多窗口 700×520） | 小播放器 280×158（40vw），剧场容器 472（520 - 48） |
| 与客户端小窗 | 小播放器状态下按 S，铺满由 `ytdc-fill-player` 接管（480×270 小窗，播放器 0,0 铺满）；Esc 退出后页面回到顶部，剧场铺满正常 |
| 页内切换视频 | 滚动归零，小播放器撤掉，剧场模式保留 |

`main.log` 里只有一条 `[nav] fallback will-navigate hit (main → video)`，是验证脚本在主页面用 `location.href` 整页跳转造成的，和本次改动无关；没有 `[theater]` 告警。

## 4. 未验证 / 已知限制

- **Windows / Linux 未测**。没有平台分支；Windows 的经典滚动条占视口宽度，`right: 24px` 以视口为准。
- **登录状态、直播聊天室、播放列表面板未测**。播放列表面板和聊天室在默认模式下位于 `#secondary` 顶部，不影响 `#player-container` 的判断，但没有实测。
- **从主界面打开下一个视频不保留剧场模式**：`syncPlayerSession()` 清掉了播放页分区的 `wide` Cookie（方案 8.1）。这是原有行为，T 键同样受影响，本次没有改。
- **Esc 会退出剧场模式**：YouTube 自己的行为（方案 2.4），客户端不拦截。
- 小播放器会盖住右下角 400×225 范围内的推荐卡片和评论。

## 5. 复测方法

```bash
pnpm typecheck && pnpm test
pnpm build:vite
for mode in single multi; do
  YTDC_PROXY=<代理地址> node .claude/skills/drive-player-page/run.mjs --mode $mode | grep -v '^PASS'
done
YTDC_PROXY=<代理地址> node .claude/skills/drive-player-page/run.mjs --zoom 125 --theme dark --size 1400x900 | grep -v '^PASS'
```
