# 启动时加上 `--no-sandbox`：改动说明

| 项目 | 内容 |
| --- | --- |
| 状态 | 已实现，2026-12-26。Windows 开发版启动验证通过；打包安装版、macOS、Linux 未测 |
| 关联方案 | 无 |

## 1. 背景

部分用户把客户端装在 D 盘时打不开，启动时带上 `--no-sandbox` 才能启动（2026-12 用户反馈）。根因未确认；推测和 Chromium 沙箱在非系统盘安装环境下的启动有关，没有在本机复现 D 盘安装的场景。

## 2. 改动说明

- `src/main/index.ts` 顶层、app ready 之前调用 `app.commandLine.appendSwitch('no-sandbox')`，所有平台、所有安装位置统一加。
- 放在 `src/main/index.ts` 而不是入口 `src/index.ts`：可以和主进程代码一起随增量包下发。D 盘打不开的用户需要安装新安装包，能正常启动的增量版用户重启后也会带上这个参数。
- `webPreferences` 的 `contextIsolation`、`sandbox`、`nodeIntegration: false`、IPC 校验都不变：页面仍然拿不到 Node.js / Electron 接口，失去的是 Chromium 的操作系统级沙箱保护。
- README 的"安全与隐私"不再写网页运行在 `sandbox` 中，改为说明 `contextIsolation` 和 `--no-sandbox` 的实际状态。

## 3. 改动清单

| 文件 | 改动 |
| --- | --- |
| `src/main/index.ts` | 顶层追加 `no-sandbox` 启动开关和原因注释 |
| `docs/architecture.md` | 6.1 启动顺序的约束加一条；第 8 节记录关闭系统级沙箱的取舍 |
| `CHANGELOG.md` | "未发布 → Bug 修复"加一条 |
| `README.md`、`README_zh-tw.md`、`README_en-us.md` | "安全与隐私"同步说明 |
| `changes/2026-12-26-no-sandbox.md`（本文件） | 改动说明 |

## 4. 验证

- `pnpm typecheck`：通过。
- `pnpm test`：206 个用例全部通过。
- `pnpm build:vite` 后按项目惯例用 Playwright 启动 Windows 开发版（`YTDC_INACTIVE=1`、临时数据目录）：
  - 主进程 `app.commandLine.hasSwitch('no-sandbox')` 为 `true`；
  - 主进程创建的子进程（渲染进程、GPU 等）命令行里都带 `--no-sandbox`；
  - 主窗口正常加载到 `https://www.youtube.com/`。
- 主进程自己的操作系统命令行是启动时的参数，`appendSwitch` 不会改它；它把这个开关带给之后启动的子进程。
- 未在 D 盘安装的打包版上复现原问题并验证修复。
