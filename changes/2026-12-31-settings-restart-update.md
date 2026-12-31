# 设置弹窗顶部“重启更新”按钮：改动说明

| 项目 | 内容 |
| --- | --- |
| 状态 | 已实现，2026-12-31。macOS 实测通过；Windows、Linux 未测 |
| 关联方案 | 无 |

## 1. 背景

增量包下载好、下次启动生效时，主界面 header 设置按钮有小红点和 popover 提示，设置“关于”里有“立即重启”。设置弹窗打开后，其它分组看不到更新入口，要切到“关于”才能重启；设置打开着时又不再弹主界面提示，容易不知道已经可以更新。

## 2. 改动说明

- 设置弹窗标题栏居中新增“重启更新”按钮（`src/render/settings/App.vue`）：增量更新就绪（`patch.ready`）时显示，所有分组顶部都能看到，点击走 `app:restart`，和“关于”里的“立即重启”、主界面 popover 的重启按钮是同一条 IPC。
- 按钮带 Material Icons 的升级图标（向上箭头 + 底部横条）和“重启更新(vx)”文字（版本号来自增量包的 `patch.version`），样式为空心主色按钮（`btn` + `.btn.head-update`：透明底、主色边框和文字，hover 用 `--accent-soft`）；图标 path 收在 `src/render/shared/icons.ts` 的 `ICONS.upgrade`。
- 三份词表新增 `restartUpdate`（无版本号兜底）和 `restartUpdateVersion`（含 `{version}` 占位符）：简体“重启更新”/“重启更新(v{version})”、繁体“重新啟動以更新”/“重新啟動以更新(v{version})”、英文“Restart to update”/“Restart to update (v{version})”。
- 状态跟随时时更新：设置弹窗挂着时收到的 `patch:status` 推送会直接显示或隐藏按钮；弹窗每次打开也通过 `app:patch-status` 重新读取。
- 主界面更新 popover 里的“重启”按钮改用主色（`src/render/shared/css/main.css`）：浅色 `#ff0033`、深色 `#ff4d68`，hover 分别是 `#e6002e`、`#ff3355`，和设置里的主按钮同一套颜色；原来是浅色近黑、深色近白。
- 不新增 IPC 通道，不改主进程更新逻辑，不改“关于”里的“立即重启”。

## 3. 改动清单

| 文件 | 改动 |
| --- | --- |
| `src/render/settings/App.vue` | 标题栏改为三栏 grid，中间显示带升级图标和版本号的“重启更新(vx)”按钮，点击调用 `restartApp()` |
| `src/render/settings/settings.css` | 标题栏三栏布局；新增 `.head-update`、`.head-close` 样式 |
| `src/render/shared/icons.ts` | 新增 `ICONS.upgrade` 图标 path |
| `src/render/shared/css/main.css` | 更新 popover 的“重启”按钮改用主色（浅色 `#ff0033`、深色 `#ff4d68`） |
| `src/shared/i18n/zh.json`、`zh-TW.json`、`en.json` | 新增 `restartUpdate` 和带 `{version}` 占位符的 `restartUpdateVersion` |
| `src/main/update/index.ts` | 注释补充设置弹窗顶部的提示 |
| `docs/updater-patch.md` | “界面提示”表增加“设置弹窗顶部”一行，流程和时序图同步 |
| `README.md`、`README_zh-tw.md`、`README_en-us.md` | 更新说明补充设置弹窗顶部的“重启更新”按钮 |
| `CHANGELOG.md` | v1.0.6 新增功能加一条 |
| `.claude/skills/verify-patch-update-tip/SKILL.md`、`run.mjs` | 覆盖设置弹窗顶部按钮；顺手修正主界面按钮数从 5 个变成 6 个后的过期断言 |
| `changes/2026-12-31-settings-restart-update.md`（本文件） | 改动说明 |

## 4. 验证

- `pnpm typecheck` 通过；`pnpm test` 207 个用例全部通过（三份词表 key 一致性检查包含新增 key）。
- `pnpm build:vite` 后用 `verify-patch-update-tip` 脚本在 macOS 上验证（浅色、深色主题）：预置就绪状态后打开设置，CDP 读取 closed Shadow DOM，确认顶部有居中的空心主色“重启更新(v9.9.9)”按钮、升级图标 path 正确（透明背景、1px 主色边框、主色文字：浅色 `rgb(255, 0, 51)`，深色 `rgb(255, 77, 104)`）；推送就绪 / 撤回后按钮随之显示、消失；主界面小红点、popover、设置“关于”提示照常；popover“重启”按钮的背景色浅色为 `rgb(255, 0, 51)`、深色为 `rgb(255, 77, 104)`，文字为白色。脚本全部通过。
- 截图 `3-settings-general`、`4-settings-about`、`5-settings-about-cleared` 用于人工核对布局。
- 未在 Windows、Linux 上验证；未实际点击按钮触发重启（点击走已有的 `app:restart`，主进程逻辑未改）。
