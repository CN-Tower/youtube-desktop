# 首页视频列表按窗口宽度调整列数：实现说明

| 项目 | 内容 |
| --- | --- |
| 状态 | 已实现，2026-12-14。macOS、Electron 45.6.1、缩放 100% 下按方案 8.2 复测；未登录；Windows / Linux 和登录状态未测。同日补上了首屏加载骨架的列数（5.6）；2026-12-18 补了首页视频栏目（"重大新闻"等）的列数（方案 5.7，见第 6 节） |
| 对应方案 | [2026-12-14-home-grid-columns.md](2026-12-14-home-grid-columns.md)（下文"方案 x.y"） |
| 代码编号 | 注释里的"home-grid x.y"指方案章节 |

正式网格：共享层算列数，主世界改写 `ytd-rich-grid-renderer` 控制器的 `refreshGridLayout`，隔离世界只读 `elements-per-row` 属性核对并告警。

加载骨架：骨架是 YouTube 服务器渲染的，不经过网格控制器，列数写死在 CSS container query 里（窗口 1200 ~ 1751px 都是 3 列）。隔离世界按同一规则算列数写到 `--ytdc-home-columns`，用 `home-grid.css` 只覆盖骨架的 `grid-template-columns`。没有改主进程、IPC 契约、设置和文案。

---

## 1. 改动清单

| 文件 | 改动 |
| --- | --- |
| `src/shared/home-grid.ts`（新增） | `HOME_GRID_BREAKPOINTS`（1500→5、1200→4）、`HOME_GRID_MIN_COLUMNS`（3）、`homeGridColumns(viewportWidth, persistentGuideWidth)` |
| `tests/unit/home-grid.spec.ts`（新增） | 断点边界、减去常驻菜单宽度、菜单宽度为 `NaN` / 负数 / `Infinity`、最小列数 |
| `src/render/main/home-grid.ts`（新增） | `installHomeGridHook()`：主世界改写网格控制器；`initHomeSkeletonColumns()`：隔离世界算加载骨架的列数；`initHomeGridCheck()`：隔离世界核对列数并写 `[grid]` 告警 |
| `src/render/shared/css/home-grid.css`（新增） | 只覆盖首页加载骨架 `#home-page-skeleton #home-container-media` 的 `grid-template-columns` |
| `src/render/main/index.ts` | 顶层在 `installNavHook` 之后调用 `installHomeGridHook()`、`initHomeSkeletonColumns()`；插入 `home-grid.css`；`onReady` 里调用 `initHomeGridCheck()` |
| `src/render/shared/selectors.ts` | 新增 `homeGrid`、`guidePersistent` |
| `docs/architecture.md` | 4.2 页面代码 `main/` 补充首页网格（含加载骨架）；第 8 节补充"网格 hook 改写 YouTube 组件方法但不接收客户端对象"；第 11 节加 `[grid]` 日志；第 15 节补充对网格控制器字段的依赖 |
| `docs/youtube-desktop.md` | 附录 A 加首页网格、左侧菜单常驻展开、首页加载骨架三组选择器 |
| `CHANGELOG.md` | 新增功能：首页 3 / 4 / 5 列（含加载骨架） |
| `README.md`、`README_zh-tw.md`、`README_en-us.md`、`app/README.md` | 功能列表加一条 |
| `.claude/skills/probe-youtube-layout/SKILL.md` | 补充"验证正式实现"的步骤，以及 `ELECTRON_RUN_AS_NODE`、启动后等窗口状态恢复再 `setSize`、缩放档位三个坑 |
| `specs/2026-12-14-home-grid-columns_changes.md`（本文件） | 实现说明、实测结果和限制 |

## 2. 和方案的差异

方案 5.2 的 hook 代码基本照搬，另加了三处处理：

1. **MutationObserver 的 `addedNodes` 也查后代节点**（`gridIn()`）。`addedNodes` 只给最外层新增节点，YouTube 如果把网格整块插在 `ytd-browse` 下面，只判断节点自身会漏掉第一块网格。找到网格后仍然断开 observer，不长期监听整页。
2. **隔离世界核对在冷启动时重试，并且只核对可见的首页网格**。方案只写"`yt-navigate-finish` 和 `resize` 后防抖 1s"，但冷启动时网格可能还没挂上；`initHomeGridCheck()` 在网格或卡片不存在时每 1s 再看一次、最多 10 次。另外检查条件加了"网格里已经有 `ytd-rich-item-renderer`"和"`grid.getClientRects()` 非空"：前者避免骨架屏阶段读到默认列数就误报，后者避免站内跳到订阅页等页面后、缓存成 `hidden` 的首页网格被误判 —— 实测不加这条会写一条假的 `[grid]` 告警（见 3.5），已修正。
3. **新增加载骨架的列数覆盖（方案 5.6）**。方案原来说"不改 CSS"，但骨架是服务器渲染的，主世界 hook 拿不到它，列数由 `#home-container-media` 的 container query 固定为 3 列（1200 ~ 1751px），和正式网格对不上。骨架没有 Shorts 栏和行边界，只要覆盖它的 `grid-template-columns` 就够，不会出现 2.3 的问题；正式网格仍走主世界 hook，`--ytd-rich-grid-items-per-row` 没有被覆盖。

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
| 冷启动首屏（1740px） | 正式网格第一块出现时已按 5 列排版，DOM 里能抓到一帧默认 3 列的几何（卡片 473px，持续不到 100ms），没有绘制出来；服务器加载骨架见 3.6（方案 8.2 第 3 项） |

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

### 3.6 加载骨架的列数（方案 8.2 第 3、8 项，方案 5.6）

用 probe 的 `--block '*ytmainappweb*/js/*'` 挡住 YouTube 主脚本，页面停在服务器渲染的加载骨架（`skeleton: true`），在多个宽度下读 `#home-container-media` 的 `grid-template-columns`：

| 窗口宽度 | 骨架菜单占位 | 判断宽度 | 规则列数 | 骨架列数 | 正式网格列数 |
| --- | --- | --- | --- | --- | --- |
| 1000 | 72 | 1000 | 3 | 3 | 3 |
| 1199 | 72 | 1199 | 3 | 3 | 3 |
| 1200 | 72 | 1200 | 4 | 4 | 4 |
| 1312 | 240 | 1312 | 4 | 4 | 4 |
| 1313 | 240 | 1073 | 3 | 3 | 3 |
| 1440 | 240 | 1200 | 4 | 4 | 4 |
| 1499 | 240 | 1259 | 4 | 4 | 4 |
| 1500 | 240 | 1260 | 4 | 4 | 4 |
| 1740 | 240 | 1500 | 5 | 5 | 5 |

修正前骨架在 1200 ~ 1751px 全是 3 列：1200 ~ 1312px 和 1440px 及以上都和正式网格对不上，只有 1313 ~ 1439px 恰好一致（正式网格这段也是 3 列）。修正后截图确认 1200px 是 4 列、1740px 是 5 列，卡片铺满内容区。首帧兜底也验证过：去掉 `<html>` 上的内联 `--ytdc-home-columns` 后，1200 / 1440px 仍是 4 列、1740px 仍是 5 列（媒体查询兜底生效）。

1312px 是 YouTube 自己的边界：骨架菜单按 CSS 占 240px，正式页面到 1313px 才切常驻菜单，所以这一像素上骨架的卡片比正式网格窄，但列数一致（都是 4）。骨架的菜单占位总是按默认展开，用户手动收起常驻菜单时骨架和正式网格的卡片宽度会略有差别，只影响加载阶段。

骨架阶段手动切换常驻菜单也验证过：1600px、JS 被挡住时给 `ytd-app` 加 `mini-guide-visible`、去掉 `guide-persistent-and-visible`，骨架从 4 列变为 5 列；再改回来恢复 4 列（`MutationObserver` 生效）。

### 3.7 正式网格没有回归

补骨架覆盖后重跑各宽度：1000 / 1200 / 1313 / 1440 / 1500 / 1740 / 2200px 的 `elementsPerRow`、行布局、第一列对齐、Shorts 位置都和 3.2 一致；`main.log` 没有 `[grid]` 告警。

## 4. 未验证 / 已知限制

- **登录状态未测**：没有可用账号，所有真实应用验证都是未登录 + 预热观看记录。登录后首页多了推荐区和订阅内容，网格结构和控制器是同一个，但方案 8.2 第 1 项仍未覆盖。
- **Windows / Linux 未测**：逻辑只依赖 `innerWidth`，没有平台分支；Windows 的经典滚动条占视口宽度，断点附近的表现需要在 Windows 上确认。
- **150% 缩放未测**：设置里没有这一档，用 175% 代替。缩放判断依赖 CSS 像素，和方案决定 0.1 一致。
- **1313 ~ 1439px 只有 3 列**：判断宽度减掉了 240px 常驻菜单，是方案决定 0.2 预期的行为。
- **冷启动的瞬时默认几何**：正式网格插入后有一帧按 YouTube 默认 3 列算出的卡片宽度，随后在同一个任务和下一帧内按规则列数重排；实测没有绘制出来。加载骨架已经按规则列数排版，不经过这个阶段。如果以后 YouTube 改变首屏排版顺序，可能出现一次可见跳变，按这一项复测。
- **骨架的菜单占位**：骨架菜单总是按默认展开（≥1313px 时 240px），用户手动收起常驻菜单时骨架和正式网格的卡片宽度略有差别，列数不受影响。
- 首页 Shorts 栏每行的个数仍由 YouTube 自己按宽度计算（方案 1.3）。

## 5. 复测方法

```bash
pnpm typecheck && pnpm test
pnpm build:vite
YTDC_PROXY=<代理地址> node .claude/skills/probe-youtube-layout/probe.mjs \
  --widths 1000,1200,1313,1440,1500,1740 --warm --data /tmp/ytdc-home-grid
```

再看 `userData/logs/main.log` 有没有 `[grid]`：没有说明 hook 生效；在规则列数不是 3 的宽度上出现告警，说明 hook 没装上。开发模式开发者工具里也可以看首页网格的 `elements-per-row` 和行内 `--ytd-rich-grid-items-per-row`。

单独看加载骨架（挡住主脚本，页面停在骨架阶段）：

```bash
YTDC_PROXY=<代理地址> node .claude/skills/probe-youtube-layout/probe.mjs \
  --widths 1200,1313,1440,1500,1740 \
  --block '*ytmainappweb*/js/*' \
  --measure .claude/skills/probe-youtube-layout/measure-home-grid-skeleton.mjs \
  --data /tmp/ytdc-home-grid
```

输出里的 `columns` 是骨架每行几个，和 5.1 的规则对照。

---

## 6. 2026-12-18 补丁：首页视频栏目（"重大新闻"等）

YouTube 首页在推荐视频之间插入了"重大新闻"栏目（`ytd-rich-section-renderer` 里的 `ytd-rich-shelf-renderer`）。它不经过顶层网格控制器，而是由自己的控制器 `refreshGridLayoutNew()` 读取服务器给的 `responsiveContainerConfiguration` 算列数；这个栏目默认固定 3 列。窗口 1500px、推荐视频按规则排成 4 列时，栏目仍然是 3 列。该模块在未登录、预热过观看记录的首页也能复现，不依赖账号；按栏目组件处理，登录后的同类栏目同样生效。

### 6.1 改动清单

| 文件 | 改动 |
| --- | --- |
| `src/render/main/home-grid.ts` | 主世界 hook 增加 `ytd-rich-shelf-renderer`：改写 `refreshGridLayoutNew`，首页的 `STANDARD` 栏目按 5.1 规则改 `elementsPerRow`、`itemWidth`、`typographyBump` 和 `--ytd-rich-grid-items-per-row`，跳过 Shorts（`is-shorts` / `EXTRA_COMPACT`）和 `useResponsiveGrid` 为假的栏目；隔离世界核对增加 `[grid] 首页栏目列数未生效…` 告警 |
| `src/render/shared/selectors.ts` | 新增 `homeShelf` 选择器（首页带展开按钮、非 Shorts 的 rich shelf） |
| `specs/2026-12-14-home-grid-columns.md` | 新增 5.7，补充 5.4、5.5、8.2、9.1、11 |
| `docs/architecture.md` | 主页面模块说明、主世界 hook 和 `[grid]` 日志补充首页栏目 |
| `docs/youtube-desktop.md` | 附录 A 增加首页栏目选择器 |
| `CHANGELOG.md` | Bug 修复加一条 |
| `README.md`、`README_zh-tw.md`、`README_en-us.md`、`app/README.md` | 首页多列网格说明补充视频栏目 |
| `specs/2026-12-14-home-grid-columns_changes.md`（本文件） | 本节 |
| `.claude/skills/probe-youtube-layout/` | 新增 `measure-home-shelves.mjs` 和测量说明 |

没有改共享列数规则、单元测试、主进程、IPC、设置和文案；`homeGridColumns()` 继续是唯一的断点来源。

### 6.2 验证结果

- `pnpm typecheck`：通过（tsc + vue-tsc）。
- `pnpm test`：205 个用例全部通过。
- 真实应用（`pnpm build:vite` 后的构建产物，独立数据目录，未登录 + 预热观看记录，缩放 100%，窗口 900px 高）：

| 窗口宽度 | 推荐视频列数 | 栏目列数 | 栏目卡片宽度 | 收起时显示条数 |
| --- | --- | --- | --- | --- |
| 1000 | 3 | 3 | 277 | 3 |
| 1200 | 4 | 4 | 254 | 4 |
| 1313 | 3 | 3 | 326 | 3 |
| 1440 | 4 | 4 | 272 | 4 |
| 1500 | 4 | 4 | 287 | 4 |
| 1740 | 5 | 5 | 274 | 5 |
| 1800 | 5 | 5 | 286 | 5 |

  栏目每张卡片宽度和同宽度的推荐视频一致。Shorts 栏在同样宽度下仍是 5 个（1000px 时 160px、1500px 时 226px），没有受 hook 影响。
- 展开 / 收起：1500px 点"展开"后 8 条按 4 列显示两行（8 条全部渲染）；展开时把窗口改到 1800px 显示 5 + 3 两行，改到 1200px 恢复 4 + 4；按钮从"展开"变为"收起"。
- 告警：在页面里把栏目实例的 `elements-per-row` 改成 3、触发 `resize` 事件，`main.log` 出现 `[warn] [page:main] [grid] 首页栏目列数未生效，hook 可能因 YouTube 改版失效（期望 4 列，实际 3 列，判断宽度 1260）`；正常启动和改窗口宽度没有 `[grid]` 告警。
- 登录状态未测（没有可用账号）。用户提供的登录后截图里同样是"推荐视频 4 列、重大新闻 3 列"，模块的 DOM 在未登录环境已复现，处理按组件类型匹配，不依赖登录状态。

### 6.3 已知限制

- 依赖栏目的非公开方法和字段：`refreshGridLayoutNew`、`useResponsiveGrid`、`sizing`、`is-shorts`、`has-expansion-button`。改为其他名字时 hook 不生效，栏目退回 3 列，由核对写 `[grid]` 告警。
- 核对只覆盖带展开按钮、非 Shorts 的栏目；没有展开按钮的栏目（内容条数不超过列数）不会被核对。
- 展开按钮状态、收起时渲染张数由 YouTube 自己的计算属性更新，hook 不调用 `updateItemVisibility()`；展开/收起和改宽度的实测都正常。
