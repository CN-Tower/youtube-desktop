# 用 app.hash 判断覆盖安装：改动说明

| 项目 | 内容 |
| --- | --- |
| 状态 | 已实现，2026-12-26。Windows x64 打包版验证通过；macOS、Linux 未测 |
| 关联方案 | 无 |

## 1. 背景

部分用户的电脑上，软件管家或系统会修改 `app.asar` 的 ctime，即使安装包没有被重装。入口 `src/index.ts` 原来用"安装包版本 + `app.asar` ctime"判断是否覆盖安装，ctime 一变就误以为重新安装了：写入新的 `.install`、删除 `version`，增量更新被回退到内置版本。

## 2. 改动说明

- electron-builder 的 `afterPack` 钩子在每个平台打包目录的 `app.asar` 同目录写 `app.hash`，内容为 `app.asar` 的 SHA-256 加换行。放在 `afterPack` 而不是已有的 `afterAllArtifactBuild`：后者在安装包打完后才执行，这时写不进安装包。
- `src/index.ts` 的 `.install` 从"安装包版本 + ctime"改为"安装包版本 + `app.asar` 的 SHA-256"。正常启动直接读同目录的 `app.hash`，不重新计算整个归档；`app.hash` 缺失或不是 64 个十六进制字符时，用 `original-fs` 读取 `app.asar` 现算（之前实测热缓存约 10 ms）。
- 覆盖安装、electron-updater 全量更新、降级安装会同时替换 `app.asar` 和 `app.hash`，`.install` 对不上，仍然写入新的 `.install`、回到安装包代码。入口还会删除 `version` 指向的 `app-<版本>.asar` 和 `.download` 再回退；以前只删 `version`，增量 asar 等主进程启动后的清理逻辑再删。
- 版本号不变、安装包内容也相同的覆盖安装不会丢弃增量包：`app.hash` 没变，安装包代码也确实没变。只改 ctime 不再影响判断。`app.hash` 只描述安装包自己的 `app.asar`，不随增量包更新。
- 这个入口改动只能随安装包发布，旧安装版上的 `app/index.js` 还是旧逻辑，需要装上带此改动的完整安装包后才生效。

## 3. 改动清单

| 文件 | 改动 |
| --- | --- |
| `scripts/after-build.js` | 新增 `afterPack` 钩子，在 `app.asar` 旁生成 `app.hash` |
| `electron-builder.js` | 配置 `afterPack` 钩子 |
| `src/index.ts` | `.install` 使用安装包版本 + `app.asar` 的 SHA-256；读取 `app.hash`，缺失时现算；覆盖安装时删除 `version` 指向的增量包及其 `.download` |
| `src/main/update/index.ts` | 注释补充 `.install` 的约定 |
| `tests/unit/patch.spec.ts` | 新增 `afterPack` 生成 `app.hash` 的单元测试 |
| `docs/updater-patch.md`、`docs/updater-app.md`、`docs/architecture.md` | 更新覆盖安装判断、文件说明和构建流程 |
| `CHANGELOG.md` | 当前版本 Bug 修复加一条 |
| `changes/2026-12-26-app-asar-hash-reinstall.md`（本文件） | 改动说明 |

## 4. 验证

- `pnpm typecheck` 通过；`pnpm test` 207 个用例全部通过（新增 1 个 `afterPack` 生成 `app.hash` 的用例）。
- 用 electron-builder 重新打包 Windows x64、arm64 并同步到 `dist`：两边的 `resources/app.hash` 都为 65 字节（SHA-256 加换行），内容与同目录 `app.asar` 的 SHA-256 一致；`pnpm exec electron-builder --win nsis --x64` 打出的 NSIS 安装包里也有 `resources/app.hash`，内容一致。
- 用临时 `userData` 启动打包版，依次验证：
  1. 首次启动写入 `.install`，内容为 `1.0.5 <app.asar 的 SHA-256>`。
  2. 放入 `version=9.9.9` 和增量包 `app-9.9.9.asar`，用 `fs.utimesSync` 修改安装包 `app.asar` 的 ctime 后重启：日志有 `[entry] run patch v9.9.9 (base v1.0.5)`，补丁没有被丢弃，`version` 和增量包仍在。
  3. 用另一个构建的 `app.asar` 和配套 `app.hash` 同时替换（模拟同版本的覆盖安装）后重启：日志有 `[entry] app reinstalled, drop patch`，运行为内置 `v1.0.5`，`version`、`app-9.9.9.asar` 已删除，`.install` 更新为新的摘要。
  4. 删除 `app.hash` 后重启：现算出的摘要与 `.install` 一致，仍能运行增量包。
- 未在 macOS、Linux 上打包验证；没有实际执行 NSIS 安装流程，只核对了安装包内的文件。
