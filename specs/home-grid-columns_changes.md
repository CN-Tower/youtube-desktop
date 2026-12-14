# 首页视频列表按窗口宽度调整列数：实现说明

| 项目 | 内容 |
| --- | --- |
| 状态 | 已实现，2026-12-14。macOS、Electron 45.6.1、缩放 100% 下按方案 8.2 复测；未登录；Windows / Linux 和登录状态未测 |
| 对应方案 | [home-grid-columns.md](home-grid-columns.md)（下文"方案 x.y"） |
| 代码编号 | 注释里的"home-grid x.y"指方案章节 |

实现与方案基本一致：共享层算列数，主世界改写 `ytd-rich-grid-renderer` 控制器的 `refreshGridLayout`，隔离世界只读 `elements-per-row` 属性核对并告警。没有改主进程、IPC 契约、设置、文案和 CSS。

---

## 1. 改动清单

| 文件 | 改动 |
| --- | --- |
| `src/shared/home-grid.ts`（新增） | `HOME_GRID_BREAKPOINTS`（1500→5、1200→4）、`HOME_GRID_MIN_COLUMNS`（3）、`homeGridColumns(viewportWidth, persistentGuideWidth)` |
| `tests/unit/home-grid.spec.ts`（新增） | 断点边界、减去常驻菜单宽度、菜单宽度为 `NaN` / 负数 / `Infinity`、最小列数 |
| `src/render/main/home-grid.ts`（新增） | `installHomeGridHook()`：主世界改写网格控制器；`initHomeGridCheck()`：隔离世界核对列数并写 `[grid]` 告警 |
| `src/render/main/index.ts` | 顶层在 `installNavHook` 之后调用 `installHomeGridHook()`；`onReady` 里调用 `initHomeGridCheck()` |
| `src/render/shared/selectors.ts` | 新增 `homeGrid`、`guidePersistent` |
| `docs/architecture.md` | 4.2 页面代码 `main/` 补充首页网格；第 8 节补充"网格 hook 改写 YouTube 组件方法但不接收客户端对象"；第 11 节加 `[grid]` 日志；第 15 节补充对网格控制器字段的依赖 |
| `docs/youtube-desktop.md` | 附录 A 加首页网格、左侧菜单常驻展开两个选择器 |
| `CHANGELOG.md` | 新增功能：首页 3 / 4 / 5 列 |
| `README.md`、`README_zh-tw.md`、`README_en-us.md`、`app/README.md` | 功能列表加一条 |
| `.claude/skills/probe-youtube-layout/SKILL.md` | 补充"验证正式实现"的步骤，以及 `ELECTRON_RUN_AS_NODE`、启动后等窗口状态恢复再 `setSize`、缩放档位三个坑 |
| `specs/home-grid-columns_changes.md`（本文件） | 实现说明、实测结果和限制 |

## 2. 和方案的差异

方案 5.2 的 hook 代码基本照搬，另加了两处防御性处理，均未改变行为：

1. **MutationObserver 的 `addedNodes` 也查后代节点**（`gridIn()`）。`addedNodes` 只给最外层新增节点，YouTube 如果把网格整块插在 `ytd-browse` 下面，只判断节点自身会漏掉第一块网格。找到网格后仍然断开 observer，不长期监听整页。
2. **隔离世界核对在冷启动时重试，并且只核对可见的首页网格**。方案只写"`yt-navigate-finish` 和 `resize` 后防抖 1s"，但冷启动时网格可能还没挂上；`initHomeGridCheck()` 在网格或卡片不存在时每 1s 再看一次、最多 10 次。另外检查条件加了"网格里已经有 `ytd-rich-item-renderer`"和"`grid.getClientRects()` 非空"：前者避免骨架屏阶段读到默认列数就误报，后者避免站内跳到订阅页等页面后、缓存成 `hidden` 的首页网格被误判 —— 实测不加这条会写一条假的 `[grid]` 告警（见 3.5），已修正。

方案里的 `itemWidth` / `typographyBump` 重算、首屏 `isReflowing` 的下一帧补排、`yt-navigate-finish` 补扫都按原样实现。

## 3. 验证结果

### 3.1 静态检查

- `pnpm typecheck`：通过（tsc + vue-tsc）。
- `pnpm test`：72 个用例全部通过，其中 `tests/unit/home-grid.spec.ts` 新增 4 个。

### 3.2 真实应用：各宽度列数（方案 8.2 第 1 项）

`pnpm build:vite` 后用 `probe-youtube-layout` 的脚本启动构建产物，独立数据目录并预热观看记录。每行都排满、每行第一张 `is-in-first-column` 正确且左边缘对齐、Shorts 栏插在行边界；`elements-per-row` 属性和行内 `--ytd-rich-grid-items-per-row` 都等于规则值。

| 窗口宽度 | 左侧菜单 | 判断宽度 | 列数 | 卡片宽度 |
| --- | --- | --- | --- | --- |
| 1000 | 迷你导航 | 1000 | 3 | 283 |
| 1199 | 迷你导航 | 1199 | 3 | 349 |
| 1200 | 迷你导航 | 1200 | 4 | 258 |
| 1312 | 迷你导航 | 1312 | 4 | 286 |
| 1313 | 常驻菜单 | 1073 | 3 | 331 |
| 1439 | 常驻菜单 | 1199 | 3 | 373 |
| 1440 | 常驻菜单 | 1200 | 4 | 276 |
| 1500 | 常驻菜单 | 1260 | 4 | 291 |
| 1739 | 常驻菜单 | 1499 | 4 | 351 |
| 1740 | 常驻菜单 | 1500 | 5 | 278 |
| 1800 | 常驻菜单 | 1560 | 5 | 290 |
| 2200 | 常驻菜单 | 1960 | 5 | 370 |

和方案附录 A 的原型数据一致。实际值和方案 5.1 表的差别只是方案表按窗口宽度区间取整，判断宽度本身连续。

### 3.3 真实应用：动态场景（方案 8.2 第 2~5 项）

| 场景 | 结果 |
| --- | --- |
| 1600px 常驻菜单 / 手动收起 / 再展开 | 4 列 / 5 列（迷你导航，卡片 266）/ 4 列 |
| 滚动加载到 116 张卡片（scrollY 4934） | 新加载的行仍按 4 列排，行都排满 |
| 深度滚动后把窗口缩到 1300px | 重排为 4 列，第一列对齐，没有错位 |
| 切换顶部筛选标签（全部 ↔ 音乐，用真实鼠标点击） | 内容变了（30→26→30 张），仍为 5 列，Shorts 位置正常 |
| 站内跳到订阅页再回首页 | 回到首页仍为 4 列；订阅页的网格没有被改写 |
| 单窗口模式打开播放页（`ytdc-main-covered`） | 主页面网格仍是 5 列，关闭播放页前后一致 |
| 加大字号类（方案 5.3） | 1739px 4 列时 `typographyBump=false`、页面里 0 个带 `TypographyBump` 的节点；2560px 5 列时 `itemWidth=444.8`，`typographyBump=true`、115 个节点带该类 |
| 冷启动首屏（1740px） | 第一块网格出现时已经按 5 列排版，截图里骨架屏和内容都是 5 列；DOM 里能抓到一帧默认 3 列的几何（卡片 473px，持续不到 100ms），没有绘制出来（方案 8.2 第 3 项） |

缩放（方案 8.2 第 2 项）：设置里的档位是 `ZOOM_STEPS`，没有 150%，用 125% 和 175%（更高缩放）验证。列数按 CSS 视口宽度计算：

| 缩放 | 窗口宽度 | CSS 视口 | 菜单 | 判断宽度 | 列数 |
| --- | --- | --- | --- | --- | --- |
| 125% | 1500 | 1200 | 迷你 | 1200 | 4 |
| 125% | 1740 | 1392 | 常驻 | 1152 | 3 |
| 125% | 2000 | 1600 | 常驻 | 1360 | 4 |
| 125% | 2200 | 1760 | 常驻 | 1520 | 5 |
| 175% | 2000 | 1143 | 迷你 | 1143 | 3 |
| 175% | 2400 | 1371 | 常驻 | 1131 | 3 |
| 175% | 2800 | 1600 | 常驻 | 1360 | 4 |
| 175% | 3100 | 1771 | 常驻 | 1531 | 5 |

### 3.4 非首页不受影响（方案 8.2 第 6 项）

频道"视频"页（`/@YouTube/videos`）在窗口 1200 / 1312 / 1500 / 1740 / 2200px 下都保持 YouTube 默认 3 列，`is-in-first-column` 和左边缘正常，没有被 hook 改写。订阅页、搜索结果页走同一个页面判断（`page-subtype` 不是 `home`），未另外构造登录页面测。

### 3.5 hook 失效告警（方案 8.2 第 7 项）

验证过以下几点：

- **模拟 YouTube 改版**：临时把 `src/render/main/home-grid.ts` 里判断的方法名改成不存在的 `refreshGridLayoutV2`，重新构建后 1740px 启动。首页退回 YouTube 默认 3 列，`main.log` 出现 `[warn] [page:main] [grid] 首页列数未生效，hook 可能因 YouTube 改版失效（期望 5 列，实际 3 列，判断宽度 1500）`。同一次页面生命周期里缩到 1200px 没有再写第二条。验证后已改回并重新构建，1740px 恢复 5 列。
- **最终构建**：正常状态 1500px 为 4 列，没有告警；在页面里把这个网格实例的 `refreshGridLayout` 换成空函数（列数停在 4 列），再把窗口调到 1740px，`main.log` 出现"期望 5 列，实际 4 列，判断宽度 1500"。
- **误报检查**：站内跳到订阅页（首页 `ytd-browse` 变成 `hidden`，`getClientRects()` 为空）后改窗口宽度，最终构建没有写 `[grid]`。修正前这里会误报一次，核对已加上可见性条件。

## 4. 未验证 / 已知限制

- **登录状态未测**：没有可用账号，所有真实应用验证都是未登录 + 预热观看记录。登录后首页多了推荐区和订阅内容，网格结构和控制器是同一个，但方案 8.2 第 1 项仍未覆盖。
- **Windows / Linux 未测**：逻辑只依赖 `innerWidth`，没有平台分支；Windows 的经典滚动条占视口宽度，断点附近的表现需要在 Windows 上确认。
- **150% 缩放未测**：设置里没有这一档，用 175% 代替。缩放判断依赖 CSS 像素，和方案决定 0.1 一致。
- **1313 ~ 1439px 只有 3 列**：判断宽度减掉了 240px 常驻菜单，是方案决定 0.2 预期的行为。
- **冷启动的瞬时默认几何**：网格插入后有一帧按 YouTube 默认 3 列算出的卡片宽度，随后在同一个任务和下一帧内按规则列数重排；实测没有绘制出来。如果以后 YouTube 改变首屏排版顺序，可能出现一次可见跳变，按这一项复测。
- 首页 Shorts 栏每行的个数仍由 YouTube 自己按宽度计算（方案 1.3）。

## 5. 复测方法

```bash
pnpm typecheck && pnpm test
pnpm build:vite
YTDC_PROXY=<代理地址> node .claude/skills/probe-youtube-layout/probe.mjs \
  --widths 1000,1200,1313,1440,1500,1740 --warm --data /tmp/ytdc-home-grid
```

再看 `userData/logs/main.log` 有没有 `[grid]`：没有说明 hook 生效；在规则列数不是 3 的宽度上出现告警，说明 hook 没装上。开发模式开发者工具里也可以看首页网格的 `elements-per-row` 和行内 `--ytd-rich-grid-items-per-row`。
