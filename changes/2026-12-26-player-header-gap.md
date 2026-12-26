# 播放页页面与 header 之间加 15px 边距：改动说明

| 项目 | 内容 |
| --- | --- |
| 状态 | 已实现，2026-12-26。Windows 开发版用真实 YouTube 验证了播放页、Shorts 和剧场模式；本地播放页未实测 |
| 关联方案 | 无（界面调整） |

## 1. 背景

播放页页面原来从 48px 开始、紧贴客户端 header。按需求在页面和 header 之间加 15px 边距：页面从 63px 开始（48 + 15）。单窗口的 YouTube 播放器自己还有 12px 上边距，视频离 header 是 27px；多窗口实测播放器顶边就是 63px。Shorts 自己的 8px 间距同样保留。

## 2. 改动说明

- header 高度不变，仍是 48px。
- YouTube 播放页和 Shorts 用 `--ytd-masthead-height` / `--ytd-watch-flexy-masthead-height` / `--ytd-shorts-masthead-height` 计算布局，三个变量和 `#page-manager` 的 `margin-top` 从 48px 改为 63px，页面整体下移 15px。
- 剧场模式不留上边距：`ytd-watch-flexy[theater]` 时 `--ytd-masthead-height`、`--ytd-watch-flexy-masthead-height` 和 `#page-manager` 的 `margin-top` 恢复为 48px，`#full-bleed-container` 高度仍是 `100vh - 48px`，铺满 header 以下整块窗口（YouTube 的 `[fullscreen]` 和 `[full-window-mode_]` 不改）。
- 本地播放页 `#ytdc-local` 的 `top` 从 48px 改为 63px，下载的视频同样和 header 留 15px。
- 不动的地方：滚动条轨道仍从 48px header 下沿开始（它属于视口，不属于页面内容）；右下角小播放器的显示阈值和宽度公式仍按可见区上沿 48px 算（固定浮层不占页面边距）；小窗、悬浮窗、播放器全屏仍是 0 边距。
- 更新了 `scenario-theater.mjs` 里的页面/剧场几何断言（显示阈值和尺寸公式仍用 48），以及 `SKILL.md` 的说明。

## 3. 改动清单

| 文件 | 改动 |
| --- | --- |
| `src/render/shared/css/player.css` | YouTube 播放页 / Shorts 的 masthead 高度变量和 `#page-manager` 上边距改为 63px；剧场模式恢复为 48px，剧场容器高度仍为 `100vh - 48px` |
| `src/render/shared/css/local-player.css` | 本地播放页 `#ytdc-local` 的 `top` 改为 63px |
| `.claude/skills/drive-player-page/scenario-theater.mjs` | 默认页面从 63px 开始；剧场容器仍按 y=48、窗口减 48px 断言；小播放器阈值保留 48px |
| `.claude/skills/drive-player-page/SKILL.md` | 说明默认页面从 y=63 开始、剧场模式不留边距、小播放器仍按 48 算 |
| `docs/youtube-desktop.md` | 8.2 的 CSS 和说明改为 63px；注明剧场模式恢复 48px；Shorts 小窗说明里的上边距改为 63px |
| `docs/architecture.md` | 本地播放页的说明改为 header 下方 15px 边距以后铺满 |
| `CHANGELOG.md` | "未发布 → 变更"加一条 |
| `changes/2026-12-26-player-header-gap.md`（本文件） | 改动说明 |

## 4. 验证

- `pnpm typecheck` 通过；`pnpm test` 206 个用例全部通过；`pnpm build:vite` 通过。
- Windows 开发版 + 真实 YouTube，`drive-player-page` 的 `scenario-theater.mjs`：
  - 单窗口 1200×800：默认模式 header 底边 48，`#page-manager` 顶边 63，播放器顶边 75（YouTube 自己加 12px）；剧场模式 `#page-manager` 顶边和剧场容器 y 都是 48、容器高 752（800 - 48）；全部通过。首次运行有一项小窗退出过渡的帧采样未通过，重跑通过（该检查与页面边距无关）。
  - 多窗口 1200×800：默认模式播放器顶边 63px，剧场容器 y=48、高 752；全部通过。
  - 单窗口 125% 缩放 + 深色主题 1400×900：全部通过。
- 在播放页里跳到 Shorts（1200×800）：`#page-manager` 顶边 63，`ytd-shorts` 顶边 71（YouTube 自己加 8px），高度 737；截图确认视频和 header 之间有空隙。
- 本地播放页的 15px 只改了 `top` 的字面量，未用下载好的文件实际打开验证。
