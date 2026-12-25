# YouTube Desktop 首页视频列表按窗口宽度调整列数技术方案

| 项目 | 内容 |
| --- | --- |
| 状态 | 已实现，2026-12-14。机制和数据来自在应用里的原型实测（macOS，Electron 45.6.1，未登录，缩放 100%）；实现后复测时补上了首页加载骨架的列数（5.6）；2026-12-18 补了首页视频栏目（"重大新闻"等）的列数（5.7） |
| 读者 | YouTube Desktop 的开发和评审者。默认已读过 [docs/architecture.md](../docs/architecture.md) |
| 关联文档 | [docs/youtube-desktop.md](../docs/youtube-desktop.md)（文中"方案 x.y"）、[docs/architecture.md](../docs/architecture.md) |
| 本文编号 | 代码注释引用本文时写"home-grid x.y" |

**结论**：首页每行的视频数由 YouTube 的网格组件 `ytd-rich-grid-renderer` 在 JS 里计算，并据此把 Shorts 栏插在行与行之间，只改 CSS 变量会让第一行只剩 3 张卡片、右侧空出两格（2.3）。方案在主世界改写网格控制器的 `refreshGridLayout`：YouTube 算完之后，按"判断宽度"重新指定列数并让它自己重排。判断宽度是窗口宽度，左侧菜单常驻展开时减去菜单宽度（240px）。判断宽度小于 1200px 显示 3 列，1200 到 1499px 显示 4 列，1500px 及以上显示 5 列。只作用于首页，不加设置项，不改 IPC。YouTube 改版导致 hook 失效时自动退回 YouTube 默认列数，并在日志里告警。

首屏加载骨架不经过网格控制器，列数写在 YouTube 自己的 CSS container query 里（固定 3 列），和规则对不上（5.6）。实现时在隔离世界按同一规则算好列数写到 CSS 变量，只覆盖骨架的 `grid-template-columns`；正式网格仍由主世界 hook 重排。

首页里的视频栏目（"重大新闻"等 `ytd-rich-shelf-renderer`）有自己的一套控制器，默认固定 3 列，和推荐视频对不上（5.7）。同一个主世界 hook 改写栏目的 `refreshGridLayoutNew`，按同一规则改列数；Shorts 栏另算，不受影响。

---

## 0. 需要先拍板的事

| # | 决定 | 建议 | 说明 |
| --- | --- | --- | --- |
| 1 | "窗口宽 1200px"用页面 CSS 像素还是窗口 DIP | 页面 CSS 像素（`innerWidth`） | 缩放 100%（默认）时两者相等。缩放后页面 CSS 视口是"窗口 DIP / 比例"（方案 17.7），按 CSS 像素判断，列数跟着内容一起缩放，和 YouTube 自己的断点（如 1313px 展开菜单）是同一个单位。按 DIP 判断的话，150% 缩放下 1500 DIP 的窗口只有 1000 CSS px，仍要塞 5 列，卡片约 160px 宽 |
| 2 | 确认常驻菜单减宽带来的跳变 | 按需求执行 | YouTube 在窗口宽度达到 1313px 时自动把左侧菜单从 72px 迷你导航切为 240px 常驻菜单。按"减去菜单宽度"的规则，窗口从 1312px 拉到 1313px 时判断宽度从 1312 降到 1073，列数从 4 变为 3；1313 到 1439px 一直是 3 列，1440px 起恢复 4 列（5.1 的表）。这一段的内容区是 1041 到 1167px，如果显示 4 列，卡片约 244 ~ 276px，和 1200 ~ 1312px 迷你导航下的 4 列（258 ~ 286px）相近。需要确认这一段显示 3 列符合预期 |

---

## 1. 背景与目标

### 1.1 现状

YouTube 首页（`/`，`ytd-browse[page-subtype="home"]`）在常见窗口宽度下每行只有 3 个视频。实测（未登录，有观看记录，缩放 100%）：

| 窗口宽度 | 左侧菜单 | 每行视频数 | 卡片宽度 |
| --- | --- | --- | --- |
| 1000 | 迷你导航 72px | 3 | 283 |
| 1200 | 迷你导航 72px | 3 | 349 |
| 1350 | 常驻菜单 240px | 3 | 343 |
| 1500 | 常驻菜单 240px | 3 | 393 |
| 1800 | 常驻菜单 240px | 3 | 493 |
| 2200 | 常驻菜单 240px | 4 | 466 |

主窗口最小宽度是 1000 DIP（`MAIN_WINDOW.minWidth`，放大时按比例增大，见 `src/main/zoom.ts` 的 `scaleMinSize`），所以页面 CSS 视口一般不小于 1000px。

### 1.2 目标

判断宽度 = 页面视口宽度（`innerWidth`），左侧菜单常驻展开时再减去菜单宽度（`--app-drawer-width`，240px）。悬浮展开的抽屉盖在内容上、不占布局，72px 迷你导航不算"展开"，两者都不减。

| 判断宽度 | 每行视频数 |
| --- | --- |
| < 1200 | 3 |
| 1200 ~ 1499 | 4 |
| ≥ 1500 | 5 |

以下场景都要保持这个规则：拖动窗口改变宽度、手动收起或展开常驻菜单、改变缩放比例、滚动加载更多、切换顶部筛选标签（全部 / 音乐 / …）、从其他页面站内跳回首页、冷启动首屏。

### 1.3 非目标

- 只改首页。订阅（`/feed/subscriptions`）、频道"视频"标签页、搜索结果、播放页推荐不变。它们用的是同一个组件，以后要扩展时只需放宽 5.2 的页面判断。
- 不改首页 Shorts 栏每行的个数（YouTube 按宽度另算，1500px 时为 5 个）。
- 不做设置项，规则固定。
- 不改卡片的最小 / 最大宽度、间距和缩略图比例。

---

## 2. YouTube 首页网格的实现（实测）

以下结构和方法名来自 2026-12-14 线上页面，属于 YouTube 的非公开实现，随时可能变化（9.1）。

### 2.1 DOM 结构

```text
ytd-browse[page-subtype="home"]
└─ ytd-rich-grid-renderer[elements-per-row="3"]   行内 style 写着 --ytd-rich-grid-items-per-row: 3 等变量
   └─ #contents                                   display: flex; flex-wrap: wrap
      ├─ ytd-rich-item-renderer × 3               视频卡片（第 1 行）
      ├─ ytd-rich-section-renderer                Shorts 栏，独占一行
      ├─ ytd-rich-item-renderer × 3               第 2 行
      ├─ ytd-rich-section-renderer                第二个栏目
      ├─ ytd-rich-item-renderer × 15              之后每行 3 个
      └─ ytd-continuation-item-renderer           滚动到这里加载下一批
```

卡片是扁平排列的，旧版的 `ytd-rich-grid-row` 已经不存在。卡片宽度由 CSS 变量决定：

```css
ytd-rich-item-renderer[rendered-from-rich-grid] {
  width: calc(100% / var(--ytd-rich-grid-items-per-row) - var(--ytd-rich-grid-item-margin));
}
```

### 2.2 列数怎么算出来

网格元素的控制器（`el.polymerController`，只能在主世界读到）负责排版：

```mermaid
flowchart TD
    T1["宿主元素尺寸变化<br/>（ResizeObserver，节流）"] --> R
    T2["数据变化 dataChanged<br/>（首屏、切换筛选）"] --> R
    R["refreshGridLayout()"] --> W["containerWidth = 宿主宽度<br/>− 常驻菜单 / 迷你导航宽度 − 32px"]
    W --> N["sizing = STANDARD 时走 refreshGridLayoutNew()<br/>由内部函数算出 numItems、gutter、itemWidth、typographyBump"]
    N --> C{"numItems 和当前<br/>elementsPerRow 不同？"}
    C -- 是 --> S["elementsPerRow = numItems（反射到 elements-per-row 属性）"]
    S --> F["reflowContent()：按每行个数给卡片编 rowIndex / colIndex，<br/>把栏目插到行边界"]
    F --> V["在宿主上写 --ytd-rich-grid-items-per-row 等变量"]
    V --> U["updateElementsPerRow()：派发 SET_RICH_GRID_ITEMS_PER_ROW"]
    C -- 否 --> E["不变"]
```

几个要点：

- 栏目插在哪一行之后、卡片是不是第一列（`is-in-first-column`，等于 `data.colIndex === 0`），都在 `reflowContent()` 里按 `elementsPerRow` 计算。
- 滚动加载更多时走 `contentLengthChanged()` → `reflowContent()`，每行个数取 `getItemsPerRow()`，也就是当前的 `elementsPerRow`。
- 实验参数 `rich_grid_min_item_width`（310）、`rich_grid_default_max_items_per_row`（6）只在旧的计算路径里用。首页的 `sizing` 是 `STANDARD`，列数由内部函数决定，外部改不了。
- 窗口宽度达到 1313px 时，YouTube 自动显示常驻菜单（`ytd-app[guide-persistent-and-visible]`），1312px 时还是迷你导航。
- 每次窗口尺寸变化，`refreshGridLayout()` 会被调用两次（ResizeObserver 的两次回调）。

### 2.3 只改 CSS 为什么不行

在页面上插入媒体查询，用 `!important` 覆盖 `--ytd-rich-grid-items-per-row`，实测：

- 首页 1500px：卡片宽度变为 230px（5 列的宽度），但 YouTube 仍按 3 列把 Shorts 栏插在第 3 张卡片之后，第一行只有 3 张，右边空出两格：

```text
┌────────┬──────────────────────────────────────────────────────────┐
│ 菜单   │ ┌────┐ ┌────┐ ┌────┐                                     │
│ 240px  │ │视频│ │视频│ │视频│     （空）       （空）             │
│        │ └────┘ └────┘ └────┘                                     │
│        │ Shorts                                                   │
│        │ ┌───┐ ┌───┐ ┌───┐ ┌───┐ ┌───┐                            │
│        │ └───┘ └───┘ └───┘ └───┘ └───┘                            │
└────────┴──────────────────────────────────────────────────────────┘
```

- 频道"视频"页（没有栏目）：每行变成 5 张，但 `is-in-first-column` 仍按 3 列标记，第 2 行起第一张卡片的左边距不对，比第 1 行右移 8px（325 → 333）。

所以必须让 YouTube 自己按新的列数重排。

---

## 3. 方案选型

| 方案 | 做法 | 结论 |
| --- | --- | --- |
| A. CSS 覆盖变量 | `insertCSS` 写媒体查询覆盖 `--ytd-rich-grid-items-per-row` | 不可行，见 2.3 |
| B. 改实验参数 | 在 `ytcfg` 里改 `rich_grid_min_item_width` 等参数 | 不可行。首页走 `STANDARD` 路径，不读这些参数；而且只能间接影响列数，凑不出指定的断点，还会影响所有用这个组件的页面 |
| C. 隔离世界自己重排 DOM | 在 preload 里移动卡片、改宽度 | 不选。和 YouTube 的续加载、筛选切换、重排互相覆盖，要追着它改 |
| **D. 主世界改写 `refreshGridLayout`** | 原方法执行完后，按规则改 `elementsPerRow` 并调用 YouTube 自己的 `reflowContent()` | **选用**。行边界、栏目位置、第一列标记、续加载全部由 YouTube 按新列数处理；原型实测通过（8.2） |

---

## 4. 总体设计

### 4.1 模块

```mermaid
flowchart LR
    subgraph Preload["src/preload/main.ts"]
        P["installJsb → startMainPage"]
    end
    subgraph Render["src/render/main/"]
        I["index.ts<br/>顶层调用 installHomeGridHook()<br/>顶层调用 initHomeSkeletonColumns()<br/>DOMContentLoaded 后调用 initHomeGridCheck()"]
        H["home-grid.ts"]
        C["shared/css/home-grid.css<br/>覆盖骨架的 grid-template-columns"]
    end
    subgraph Shared["src/shared/"]
        G["home-grid.ts<br/>HOME_GRID_BREAKPOINTS<br/>homeGridColumns()"]
    end
    subgraph MW["YouTube 主世界"]
        Hook["改写后的 refreshGridLayout"]
    end
    P --> I --> H
    H -- "executeInMainWorld（断点表作为参数）" --> Hook
    H -- "隔离世界核对 elements-per-row" --> G
    H -- "写 --ytdc-home-columns" --> C
    H -. "列数没有生效：logToMain('[grid] …')" .-> Log["main.log"]
```

主世界 hook 不和隔离世界通信，也不读写客户端的任何对象。隔离世界只读 DOM 属性 `elements-per-row` 来核对 hook 是否生效。

### 4.2 改动清单

| 文件 | 改动 |
| --- | --- |
| `src/shared/home-grid.ts`（新增） | 断点表、最小列数、`homeGridColumns(viewportWidth, persistentGuideWidth)` |
| `tests/unit/home-grid.spec.ts`（新增） | 断点边界、减去菜单宽度、异常输入 |
| `src/render/main/home-grid.ts`（新增） | `installHomeGridHook()`：主世界 hook；`initHomeSkeletonColumns()`：隔离世界算骨架列数；`initHomeGridCheck()`：隔离世界核对并告警 |
| `src/render/shared/css/home-grid.css`（新增） | 只覆盖首页加载骨架的 `grid-template-columns`（5.6） |
| `src/render/main/index.ts` | 在 YouTube 页面上，顶层调用 `installHomeGridHook()`、`initHomeSkeletonColumns()`（和 `installNavHook` 放在一起）；插入 `home-grid.css`；`onReady` 里调用 `initHomeGridCheck()` |
| `src/render/shared/selectors.ts` | 加 `homeGrid`、`guidePersistent` 两个选择器 |

不改主进程、IPC 契约、设置和文案。CSS 只新增骨架覆盖，不动正式网格的变量。

### 4.3 一次重排的时序

```mermaid
sequenceDiagram
    participant RO as ResizeObserver
    participant G as 网格控制器（主世界）
    participant Hk as hook 包装层
    participant DOM as #contents

    RO->>G: refreshGridLayout()
    G->>G: 原方法：算出 3 列，elementsPerRow = 3
    G->>DOM: reflowContent()，按 3 列排
    G-->>Hk: 返回
    Hk->>Hk: 首页？算判断宽度 → 5 列
    Hk->>G: elementsPerRow = 5，itemWidth、typographyBump 按 5 列重算
    Hk->>DOM: reflowContent()，按 5 列排
    Hk->>G: 写 --ytd-rich-grid-items-per-row: 5，updateElementsPerRow()
    Note over G,DOM: 以上在同一个任务里同步完成，中间不会绘制，看不到 3 列闪一下
```

因为 YouTube 每次都会先算回 3 列，窗口每次变化都会重排两遍。实测 44 次重排，hook 部分平均 0.8ms，最长 10.5ms（140 张卡片时）。

> 2026-12-25 更正：两遍重排会改变网格高度，触发 ResizeObserver 进入下一轮，窗口不动也会约 120ms 循环一次，主线程不空闲导致图标不显示。现在原方法里的 `reflowContent()` 和 `updateElementsPerRow()` 先按住不执行，hook 改完列数后最多重排一次，排版参数不变时不重排，见 [_changes 第 7 节](2026-12-14-home-grid-columns_changes.md)。

### 4.4 效果线框图

窗口 1300px，迷你导航，判断宽度 1300 → 4 列：

```text
┌──────────────────────────────────────────────────────────────────┐
│ ☰ Logo  ← → ⟳ ⚙ ☾        [ 搜索                    ]🔍  ⋮  登录 │
├────┬─────────────────────────────────────────────────────────────┤
│ 首 │ [全部] [音乐] [播客] [直播] …                               │
│ 页 │ ┌─────────┐ ┌─────────┐ ┌─────────┐ ┌─────────┐             │
│    │ │  视频   │ │  视频   │ │  视频   │ │  视频   │             │
│ 订 │ └─────────┘ └─────────┘ └─────────┘ └─────────┘             │
│ 阅 │ Shorts                                                      │
│    │ ┌────┐ ┌────┐ ┌────┐ ┌────┐ ┌────┐                          │
│ 72 │ └────┘ └────┘ └────┘ └────┘ └────┘                          │
│ px │ ┌─────────┐ ┌─────────┐ ┌─────────┐ ┌─────────┐             │
└────┴─────────────────────────────────────────────────────────────┘
```

窗口 1400px，常驻菜单，判断宽度 1400 − 240 = 1160 → 3 列：

```text
┌──────────────────────────────────────────────────────────────────┐
│ ☰ Logo  ← → ⟳ ⚙ ☾        [ 搜索                    ]🔍  ⋮  登录 │
├──────────┬───────────────────────────────────────────────────────┤
│ 首页     │ [全部] [音乐] [播客] [直播] …                         │
│ Shorts   │ ┌─────────────┐ ┌─────────────┐ ┌─────────────┐       │
│ 订阅     │ │    视频     │ │    视频     │ │    视频     │       │
│ 我       │ │             │ │             │ │             │       │
│ 历史记录 │ └─────────────┘ └─────────────┘ └─────────────┘       │
│          │ Shorts                                                │
│ 240px    │ ┌────┐ ┌────┐ ┌────┐ ┌────┐ ┌────┐                    │
└──────────┴───────────────────────────────────────────────────────┘
```

窗口 1800px，常驻菜单，判断宽度 1800 − 240 = 1560 → 5 列：

```text
┌──────────────────────────────────────────────────────────────────────────┐
│ ☰ Logo  ← → ⟳ ⚙ ☾            [ 搜索                        ]🔍  ⋮  登录 │
├──────────┬───────────────────────────────────────────────────────────────┤
│ 首页     │ [全部] [音乐] [播客] [直播] …                                 │
│ Shorts   │ ┌────────┐ ┌────────┐ ┌────────┐ ┌────────┐ ┌────────┐        │
│ 订阅     │ │  视频  │ │  视频  │ │  视频  │ │  视频  │ │  视频  │        │
│ 我       │ └────────┘ └────────┘ └────────┘ └────────┘ └────────┘        │
│          │ Shorts                                                        │
│ 240px    │ ┌────┐ ┌────┐ ┌────┐ ┌────┐ ┌────┐ ┌────┐                     │
└──────────┴───────────────────────────────────────────────────────────────┘
```

---

## 5. 详细设计

### 5.1 列数规则（`src/shared/home-grid.ts`）

```ts
/** 首页每行视频数的断点（home-grid 1.2）：从大到小排列，判断宽度不小于 minWidth 时取对应列数 */
export const HOME_GRID_BREAKPOINTS: ReadonlyArray<readonly [minWidth: number, columns: number]> = [
  [1500, 5],
  [1200, 4],
]
/** 判断宽度小于所有断点时的列数 */
export const HOME_GRID_MIN_COLUMNS = 3

/**
 * 首页每行视频数。viewportWidth 是页面 CSS 视口宽度；persistentGuideWidth 是常驻菜单宽度，
 * 没有常驻菜单（迷你导航、悬浮抽屉）时传 0。
 */
export function homeGridColumns(viewportWidth: number, persistentGuideWidth: number): number {
  const guide = Number.isFinite(persistentGuideWidth) && persistentGuideWidth > 0 ? persistentGuideWidth : 0
  const width = viewportWidth - guide
  for (const [min, columns] of HOME_GRID_BREAKPOINTS) if (width >= min) return columns
  return HOME_GRID_MIN_COLUMNS
}
```

缩放 100% 时窗口宽度和列数的对应（原型实测）：

| 窗口宽度 | 左侧菜单 | 判断宽度 | 每行视频数 | 卡片宽度 |
| --- | --- | --- | --- | --- |
| 1000 ~ 1199 | 迷你导航 | 1000 ~ 1199 | 3 | 283 ~ 349 |
| 1200 ~ 1312 | 迷你导航 | 1200 ~ 1312 | 4 | 258 ~ 286 |
| 1313 ~ 1439 | 常驻菜单 | 1073 ~ 1199 | 3 | 331 ~ 373 |
| 1440 ~ 1739 | 常驻菜单 | 1200 ~ 1499 | 4 | 276 ~ 351 |
| ≥ 1740 | 常驻菜单 | ≥ 1500 | 5 | 278 起 |
| 1600，手动收起常驻菜单 | 迷你导航 | 1600 | 5 | 283 |

主世界的函数会被序列化后执行，不能引用 `homeGridColumns`，只能接收断点表作为参数，在里面写一份同样的循环（5.2）。两处逻辑只有一个循环，单元测试覆盖共享版本，真实应用验证覆盖主世界版本（8.2）。

### 5.2 主世界 hook（`src/render/main/home-grid.ts`）

安装时机和 `installNavHook` 一样，在 preload 顶层调用，抢在 YouTube 脚本之前。网格控制器的类只能从实例拿到，所以先用 MutationObserver 等第一个 `ytd-rich-grid-renderer` 出现，改写它控制器原型上的方法，之后同一个类的实例都生效。

```ts
import { HOME_GRID_BREAKPOINTS, HOME_GRID_MIN_COLUMNS } from '../../shared/home-grid'
import { jsb } from '../shared/jsb'

/** YouTube 按卡片宽度决定是否加大标题字号，阈值约 400px（home-grid 5.3） */
const TYPOGRAPHY_BUMP_MIN_WIDTH = 400

/** 首页列数（home-grid 5.2）：改写 rich grid 控制器的 refreshGridLayout，YouTube 算完后按断点重新指定列数 */
export function installHomeGridHook() {
  jsb.executeInMainWorld({
    // func 会被序列化后在主世界执行，不能引用外部变量，参数通过 args 传入
    func: (breakpoints: ReadonlyArray<readonly [number, number]>, minColumns: number, bumpMin: number) => {
      const columns = (width: number) => {
        for (const [min, n] of breakpoints) if (width >= min) return n
        return minColumns
      }
      // 判断宽度：视口宽度，常驻菜单展开时减去菜单宽度；迷你导航、悬浮抽屉不减（home-grid 1.2）
      const effectiveWidth = (host: HTMLElement) => {
        let width = innerWidth
        if (document.querySelector('ytd-app')?.hasAttribute('guide-persistent-and-visible')) {
          const guide = parseFloat(getComputedStyle(host).getPropertyValue('--app-drawer-width'))
          width -= guide > 0 ? guide : 240
        }
        return width
      }
      const isHomeGrid = (host: HTMLElement) =>
        host.closest('ytd-browse')?.getAttribute('page-subtype') === 'home' &&
        !host.parentElement?.closest('ytd-rich-grid-renderer')

      const patched = new WeakSet<object>()
      const patch = (el: any): boolean => {
        const ctrl = el.polymerController ?? el
        const proto = Object.getPrototypeOf(ctrl)
        if (patched.has(proto)) return true
        // 方法不全说明 YouTube 改版了：不改写，保持 YouTube 默认列数，由隔离世界的核对告警（5.4）
        if (typeof proto.refreshGridLayout !== 'function' || typeof proto.reflowContent !== 'function') return false
        patched.add(proto)
        const original = proto.refreshGridLayout
        proto.refreshGridLayout = function (this: any, ...args: unknown[]) {
          const changed = original.apply(this, args)
          try {
            const host: HTMLElement = this.hostElement ?? this
            if (!this.data?.contents || !this.containerWidth) return changed
            if (this.isShortsGrid || this.isCompactGrid || this.isShortsPanel || !isHomeGrid(host)) return changed
            const n = columns(effectiveWidth(host))
            if (this.elementsPerRow === n) return changed
            const gutter = parseFloat(getComputedStyle(host).getPropertyValue('--ytd-rich-grid-item-margin')) || 16
            this.elementsPerRow = n
            // 卡片宽度和字号按新列数重算，公式与 YouTube 一致：(容器宽度 − 列间距 × (n − 1)) / n
            this.itemWidth = (this.containerWidth - gutter * (n - 1)) / n
            this.typographyBump = this.itemWidth >= bumpMin
            // 首屏第一次排版时 isReflowing 要到下一帧才复位，这次重排会被跳过，下一帧补一次
            const skipped = this.isReflowing
            this.reflowContent()
            if (skipped) requestAnimationFrame(() => this.elementsPerRow === n && this.reflowContent())
            host.style.setProperty('--ytd-rich-grid-items-per-row', String(n))
            this.updateElementsPerRow?.()
            return true
          } catch {
            return changed
          }
        }
        // 已经排过版的实例重排一次
        for (const g of document.querySelectorAll('ytd-rich-grid-renderer')) (g as any).polymerController?.refreshGridLayout?.(true)
        return true
      }
      const scan = () => {
        for (const g of document.querySelectorAll('ytd-rich-grid-renderer')) patch(g)
      }

      // 等第一个网格出现，改写后断开，不长期监听整页的 DOM 变化
      const observer = new MutationObserver((records) => {
        for (const r of records)
          for (const node of r.addedNodes)
            if (node instanceof HTMLElement && node.localName === 'ytd-rich-grid-renderer' && patch(node)) {
              observer.disconnect()
              return
            }
      })
      observer.observe(document, { childList: true, subtree: true })
      // 其他页面的网格如果是另一个类，首页网格的类就没有改写到：每次站内跳转完成后补扫一次
      document.addEventListener('yt-navigate-finish', scan)
    },
    args: [HOME_GRID_BREAKPOINTS, HOME_GRID_MIN_COLUMNS, TYPOGRAPHY_BUMP_MIN_WIDTH],
  })
}
```

说明：

- **返回值**：改写了列数就返回 `true`。`resizeObserved()` 在返回 `true` 时调用 `updateRichItemGridPositions()`，派发卡片序号更新，和 YouTube 自己改列数时的流程一致（原型按这个写法验证）。
- **页面判断**：第一个网格可能不在首页（例如从订阅页启动）。原型方法只改写一次，每次调用时再按 `page-subtype` 判断，非首页直接返回原方法的结果。
- **Shorts、紧凑网格**：`isShortsGrid`、`isCompactGrid`、`isShortsPanel` 为真的网格每行个数另算，不处理。
- **MutationObserver**：第一次改写成功后断开。如果其他页面的网格是另一个类，靠 `yt-navigate-finish` 补扫，已改写过的类直接跳过，代价是每次跳转查一次 `querySelectorAll`。
- **首屏重排被跳过**：`reflowContent()` 在 `isReflowing` 为真时直接返回，首屏第一次排版时这个标记要到下一帧才复位。原型冷启动没有出现问题（后续几次 ResizeObserver 回调会再排），下一帧补排是防御性的处理，原型没有覆盖。
- **原型的覆盖范围**：原型只在首页上验证过改写。订阅页、频道"视频"页的网格是否同一个类，P0 要确认；不是同一个类也不影响首页，见上一条。

### 5.3 卡片宽度与字号

YouTube 按算出来的 `itemWidth` 决定 `typographyBump`，为真时卡片的标题元信息带 `ytLockupMetadataViewModelTypographyBump` 类，字号加大。只改列数不改它，卡片变窄了字号仍是 3 列时的大字号：窗口 1739px 改成 4 列后卡片 351px，仍带这个类。

实测 `itemWidth` 为 398.67 时 `typographyBump` 为 `false`，403 时为 `true`，阈值约 400。hook 里按新列数重算 `itemWidth`，再按 400 判断。公式 `(containerWidth − gutter × (n − 1)) / n` 代入 1500px 时的 3 列（1228px、16px）得到 398.67，与 YouTube 的值相同。原型在 2000px、5 列时打开重算，加大字号的类随即去掉。P0 要从 YouTube 的布局计算函数里确认准确阈值。

`itemWidth` 还会通过绑定传给每张卡片（`ytd-rich-item-renderer` 的 `itemWidth` 属性），重算后与实际宽度一致，不会让卡片按 3 列的宽度去选缩略图尺寸。

### 5.4 隔离世界核对与告警

hook 失效时首页会退回 YouTube 默认列数，用户看不出是功能坏了还是没生效。`initHomeGridCheck()` 在隔离世界做轻量核对：

- 触发：`yt-navigate-finish`（站内跳转完成）和窗口 `resize`，防抖 1s（YouTube 的 ResizeObserver 有节流，要等它排完）。
- 只在首页、网格可见时检查：读 `ytd-browse[page-subtype="home"] ytd-rich-grid-renderer` 的 `elements-per-row` 属性（YouTube 把 `elementsPerRow` 反射到这个属性上，隔离世界能读到），和 `homeGridColumns(innerWidth, 常驻菜单宽度)` 比较。常驻菜单宽度从 `ytd-app[guide-persistent-and-visible]` 是否存在、网格计算样式里的 `--app-drawer-width` 得到。
- 网格列数一致后，再核对首页视频栏目（5.7）：`SEL.homeShelf` 匹配的每个可见栏目，`elements-per-row` 也要等于同一个列数。
- 不一致时写一次日志：`[grid] 首页列数未生效，hook 可能因 YouTube 改版失效`（栏目是 `[grid] 首页栏目列数未生效…`），附期望值、实际值和判断宽度。同一次页面生命周期只写一次，不因为拖动窗口重复刷日志。

### 5.5 选择器

`src/render/shared/selectors.ts` 增加：

```ts
  /** 首页视频网格（home-grid 2.1） */
  homeGrid: 'ytd-browse[page-subtype="home"] ytd-rich-grid-renderer',
  /** 首页视频栏目（"重大新闻"等带展开按钮的 rich shelf，home-grid 5.7） */
  homeShelf: 'ytd-browse[page-subtype="home"] ytd-rich-shelf-renderer:not([is-shorts])[has-expansion-button]',
  /** 左侧菜单常驻展开（非悬浮）时 ytd-app 带这个属性 */
  guidePersistent: 'ytd-app[guide-persistent-and-visible]',
```

主世界 hook 里的选择器无法引用 `SEL`（函数会被序列化），按现有 `installNavHook` 的做法直接写在函数里，注释标明与 `selectors.ts` 对应。

### 5.6 加载骨架的列数

首页首屏先显示 YouTube 服务器渲染的加载骨架（`body > #home-page-skeleton`），它不经过 `ytd-rich-grid-renderer` 控制器，列数由 CSS 写死：

```css
#home-container-skeleton { container-type: inline-size }
#home-container-media {
  display: grid;
  grid-template-columns: repeat(1, 1fr);
}
@container (min-width: 604px)  { #home-container-media { grid-template-columns: repeat(2, 1fr) } }
@container (min-width: 890px)  { #home-container-media { grid-template-columns: repeat(3, 1fr) } }
@container (min-width: 1752px) { #home-container-media { grid-template-columns: repeat(4, 1fr) } }
```

`#home-container-skeleton` 的宽度是视口减去骨架菜单（常驻 240px / 迷你 72px），所以窗口 1200 ~ 1751px 都显示 3 列，和 1.2 的规则对不上（1200 ~ 1499px 应为 4 列）。骨架里的卡片没有 Shorts 栏、行边界，完全由 CSS grid 排版，可以直接覆盖列数，不需要走 2.3 的主世界重排。

实现：

- `initHomeSkeletonColumns()` 在隔离世界按 `homeGridColumns(innerWidth, 常驻菜单宽度)` 算列数，写到 `<html>` 的 `--ytdc-home-columns`。
- `src/render/shared/css/home-grid.css` 只覆盖骨架：
  ```css
  #home-page-skeleton #home-container-media {
    grid-template-columns: repeat(var(--ytdc-home-columns, 3), minmax(0, 1fr)) !important;
  }
  ```
  另有一组媒体查询兜底（1200 ~ 1312px、1440 ~ 1739px 为 4 列，≥1740px 为 5 列）写在同一个变量链里，用于 `--ytdc-home-columns` 还没写入的首帧；变量写入后优先用变量。
- 常驻菜单的取值和 5.4 一致：`ytd-app[guide-persistent-and-visible]` 存在时读 `--app-drawer-width`；骨架阶段正式菜单还没渲染，按窗口宽度默认断点（1313px 起展开）判断；`mini-guide-visible` 出现时按迷你导航处理。窗口 `resize` 和 `ytd-app` 的菜单属性变化都会重算。
- 骨架出现前 `--ytdc-home-columns` 已经写在 `<html>` 上（preload 顶层 + `whenRoot`），首帧就是规则列数。骨架消失后这个变量不再有作用，正式网格仍由主世界 hook 排版。

骨架的列数不影响 5.4 的核对：核对只读正式网格的 `elements-per-row`。

### 5.7 首页视频栏目（"重大新闻"等 rich shelf）

2026-12-18 起 YouTube 首页出现了"重大新闻"模块，结构是顶层网格里的一个 `ytd-rich-section-renderer`，里面再用一个 `ytd-rich-shelf-renderer` 排视频：

```text
ytd-rich-grid-renderer
└─ #contents
   └─ ytd-rich-section-renderer
      └─ ytd-rich-shelf-renderer[elements-per-row="3"][has-expansion-button]
         ├─ #contents（display: flex; flex-wrap: wrap）
         │  └─ ytd-rich-item-renderer × currentElementsPerRow（收起时只渲染第一行）
         └─ 展开 / 收起按钮
```

它不经过顶层网格控制器，有自己的一套字段和方法（2026-12-18 实测）：

- `refreshGridLayoutNew()` 读取 `data.responsiveContainerConfiguration`（这个栏目只有 `enableContentSpecificAspectRatio`），回退算出 `elementsPerRow`（这个栏目是 3）、`gutter`、`itemWidth`、`typographyBump`，写 `--ytd-rich-grid-items-per-row` 等变量。`elementsPerRow` 反射到宿主元素的 `elements-per-row` 属性，只在列数或 gutter 变化时更新这些字段。
- `currentElementsPerRow` 在 `useResponsiveGrid` 为真时取 `elementsPerRow`；`displayedContents` 收起时取前 `currentElementsPerRow` 条，展开时取全部。所以改列数会自动改变收起时显示几张卡片，展开后按新列数换行。
- `sizing` 为 `STANDARD` 的是普通视频栏目；Shorts 栏带 `is-shorts` 属性、`sizing` 是 `EXTRA_COMPACT`，列数由它自己的尺寸算（1500px 时 5 个），不能套首页列数规则。Lumiere 等栏目 `useResponsiveGrid` 为假，不走这个方法。

处理方式：

- 和 5.2 同一个主世界 hook：用 MutationObserver 等第一个 `ytd-rich-shelf-renderer`，改写控制器原型的 `refreshGridLayoutNew`。原方法执行完后，若宿主在首页的 `ytd-rich-grid-renderer` 里、`useResponsiveGrid` 为真、`sizing === 'STANDARD'` 且不带 `is-shorts`，就按 5.1 的规则算出列数；和当前不同时改 `elementsPerRow`、按同一公式重算 `itemWidth` 和 `typographyBump`，写 `--ytd-rich-grid-items-per-row`。不调用 `updateItemVisibility()`，卡片数量、展开按钮状态由 YouTube 的 Polymer 计算属性自己更新，父网格和 ResizeObserver 也会在之后调用它。
- 已经排过版的栏目在改写原型后调用一次 `refreshGridLayoutNew()`；站内跳转完成时和网格一起补扫。
- 5.4 的核对增加栏目：`SEL.homeShelf` 只匹配带展开按钮、非 Shorts 的栏目，读它的 `elements-per-row` 属性和 `homeGridColumns()` 比较，不一致时写一次 `[grid] 首页栏目列数未生效…`。

实测（缩放 100%，未登录预热观看记录，窗口 1500px 时推荐视频 4 列）：栏目也是 4 列，卡片宽度 287px，和推荐视频一致；1200 / 1313 / 1440 / 1500 / 1740 / 1800px 下栏目列数都等于顶层网格列数，Shorts 栏保持 5 个。点"展开"后 8 条按 4 列显示两行；展开时把窗口改到 1800px 显示 5 + 3 两行，改到 1200px 恢复 4 + 4。

依赖 YouTube 非公开实现的风险和 5.2 相同：`refreshGridLayoutNew` 改名或字段变化时 hook 不生效，栏目退回 YouTube 默认的 3 列，并由 5.4 的核对写告警。

---

## 6. 安全评估

| 项 | 结论 |
| --- | --- |
| 向主世界暴露对象 | 无。`executeInMainWorld` 只传断点表等数字参数，hook 不持有 `jsb`、token 或任何客户端对象 |
| 主世界和隔离世界通信 | 无。隔离世界只读 DOM 属性核对结果，不新增 `postMessage` 消息类型 |
| IPC、会话权限、导航 | 不变 |
| Trusted Types / CSP | 不涉及，没有创建 HTML 或脚本 |
| 日志 | 只记录列数和宽度，不涉及 Cookie、账号和地址 |

和现有主世界 hook 的区别：`installNavHook` 只监听事件再 `postMessage`，这个 hook 会改写 YouTube 组件的方法。它改的是页面自己的对象，失败时 `try/catch` 退回原方法的返回值，不影响 YouTube 本身的排版。[docs/architecture.md](../docs/architecture.md) 第 8 节"主世界 hook 只能 `postMessage`"的表述要补上这一类（11 节）。

---

## 7. 可观测性

- 日志前缀 `[grid]`，经 `logToMain` 写入，在 main.log 里显示为 `[page:main] [grid] …`。
- 排查时在开发者工具（开发模式，方案 17.10）里看 `ytd-browse[page-subtype="home"] ytd-rich-grid-renderer` 的 `elements-per-row` 属性和行内 `--ytd-rich-grid-items-per-row`：两者等于规则算出的列数说明 hook 生效；等于 YouTube 默认值（多数宽度下是 3）说明 hook 没装上或被改版绕过。

---

## 8. 测试与验收

### 8.1 单元测试（`tests/unit/home-grid.spec.ts`）

| 用例 | 期望 |
| --- | --- |
| `homeGridColumns(1199, 0)` / `(1200, 0)` | 3 / 4 |
| `homeGridColumns(1499, 0)` / `(1500, 0)` | 4 / 5 |
| `homeGridColumns(1000, 0)`、`(2560, 0)` | 3、5 |
| `homeGridColumns(1439, 240)` / `(1440, 240)` | 3 / 4 |
| `homeGridColumns(1739, 240)` / `(1740, 240)` | 4 / 5 |
| 菜单宽度为 `NaN`、负数 | 按 0 处理 |

### 8.2 在真实应用里验证

用 [.claude/skills/probe-youtube-layout](../.claude/skills/probe-youtube-layout/SKILL.md) 的脚本启动应用（独立数据目录、后台运行），新数据目录的首页没有推荐，要先用 `--warm` 预热观看记录。

原型用会话 preload 在页面脚本之前把 hook 注入主世界，核心逻辑和 5.2 相同：原方法执行后改 `elementsPerRow`、`reflowContent()`、写变量、`updateElementsPerRow()`。5.2 比原型多了三处：`itemWidth` 按 YouTube 的公式重算（原型用的是卡片的 CSS 宽度公式，只在字号测试里打开），首屏的下一帧补排，`yt-navigate-finish` 补扫。原型分两轮跑：第一轮不减菜单宽度，检查排版是否完整（排满、对齐、续加载、跳转）；第二轮按 1.2 的规则检查各宽度的列数，并在 1200、1440、1740px 三个断点上复查了排版完整性。结果：

| 场景 | 结果 |
| --- | --- |
| 1000 ~ 2200px 各断点（5.1 的表） | 列数符合规则；每个视频行都排满；每行第一张卡片 `is-in-first-column` 正确、左边缘对齐；Shorts 栏按新列数插在行边界 |
| 冷启动首屏 | 网格插入页面后 1ms 内按规则重排；窗口 1600px（常驻菜单）时首屏即为 4 列 |
| 滚动加载到 140 张卡片 | 新加载的卡片同样每行 5 张 |
| 滚动到 6918px 处把窗口从 1500 缩到 1300 | 重排为 4 列，没有错位 |
| 切换顶部筛选标签 | 仍为规则列数 |
| 站内跳到其他页面再回首页 | 仍为规则列数 |
| 1600px 手动收起 / 展开常驻菜单 | 5 列 / 4 列 |

实现后按同样的场景复测，另外补测：

1. 登录状态下的首页（原型只测了未登录）。
2. 缩放 125%、150%：列数按 CSS 视口宽度变化（决定 0.1）。
3. 冷启动加载骨架按规则列数排版（5.6），正式网格出现后列数不跳变。
4. 单窗口模式下播放视图铺满或悬浮时，首页列数不变。
5. 加大字号的类按 5.3 的阈值出现和消失。
6. 订阅页、频道"视频"页的列数和改动前一致。
7. 人为让 hook 失效（例如改名 `refreshGridLayout`），首页退回 YouTube 默认列数，main.log 出现 `[grid]` 告警。
8. 加载骨架阶段（挡住主脚本）在 1000、1200、1313、1440、1500、1740px 下的列数。
9. 首页视频栏目（"重大新闻"等）的列数和推荐视频一致，展开后按新列数换行；Shorts 栏不变（5.7）。

Windows、Linux 未实测。逻辑只依赖页面宽度，没有平台分支，但 Windows 的经典滚动条会占用视口宽度，要在 Windows 上确认断点附近的表现。

---

## 9. 风险与已知限制

### 9.1 风险

| 风险 | 影响 | 应对 |
| --- | --- | --- |
| 依赖 YouTube 非公开实现：`polymerController`、`refreshGridLayout`、`reflowContent`、`elementsPerRow`、`containerWidth`、`itemWidth`、`typographyBump`、`updateElementsPerRow`、`guide-persistent-and-visible` | 改版后 hook 不生效 | 方法缺失时不改写，首页退回 YouTube 默认列数，功能降级但不出错；隔离世界核对后写 `[grid]` 告警（5.4），按 13.3 的流程修 |
| 依赖栏目的非公开实现：`ytd-rich-shelf-renderer`、`refreshGridLayoutNew`、`useResponsiveGrid`、`sizing`、`is-shorts`、`has-expansion-button`（5.7） | 栏目退回 YouTube 默认 3 列 | 方法缺失时不改写；隔离世界读 `elements-per-row` 核对后写 `[grid] 首页栏目列数未生效…` 告警（5.4、5.7） |
| YouTube 改了 `reflowContent` 的语义（例如不再读 `elementsPerRow`） | 列数和行边界不一致，可能出现 2.3 的空格 | P0 和每次改版排查时按 8.2 复测；`try/catch` 只能兜住异常，兜不住语义变化 |
| 加载骨架的 DOM / CSS 变化：`#home-page-skeleton`、`#home-container-media`、container query（5.6） | 骨架的列数覆盖失效，退回 YouTube 默认 1/2/3/4 列 | 选择器不匹配时 CSS 不生效，只是加载阶段列数和规则不一致；正式网格不受影响。改版时更新 `home-grid.css` 和 `initHomeSkeletonColumns()` |
| 每次尺寸变化重排两遍 | 网格高度变化又触发 ResizeObserver，循环重排，主线程不空闲、图标不显示（2026-12-25 实测） | 已改为最多重排一次，参数不变不重排（见 4.3 的更正和 _changes 第 7 节）；用 `probe-youtube-layout` 的 `measure-main-idle.mjs` 核对调用次数 |

### 9.2 已知限制

- 窗口宽度 1313 ~ 1439px 时是 3 列，比 1200 ~ 1312px 少一列（决定 0.2）。
- 首页 Shorts 栏每行的个数不受影响。
- 屏幕太小、放大比例又高时，窗口最小宽度被屏幕工作区收窄（`scaleMinSize`），CSS 视口可能小于 1000px，此时仍显示 3 列，卡片偏窄。
- 加载骨架的菜单占位总是按 YouTube 默认展开（≥1313px 时 240px），用户手动收起常驻菜单时骨架和正式网格的卡片宽度会略有差别；骨架只在加载阶段显示，正式网格由主世界 hook 按实际菜单状态排版。

---

## 10. 实施步骤

1. `src/shared/home-grid.ts` 和单元测试。
2. `src/render/main/home-grid.ts`：主世界 hook 和隔离世界核对；`index.ts` 接入；`selectors.ts` 加选择器。
3. `pnpm typecheck`、`pnpm test`，再按 8.2 在真实应用里复测，确认 5.3 的字号阈值。
4. 同步文档（第 11 节），把改动说明写到 `specs/2026-12-14-home-grid-columns_changes.md`。

---

## 11. 需要同步修改的文档

| 文档 | 修改 |
| --- | --- |
| [docs/architecture.md](../docs/architecture.md) | 4.2 页面代码 `main/` 一行加"首页网格列数（含加载骨架）"；第 8 节补充"主世界 hook 可以改写 YouTube 组件的方法，但不接收客户端对象"；15 节"依赖 YouTube 非公开实现"一行加上网格控制器 |
| [docs/youtube-desktop.md](../docs/youtube-desktop.md) 附录 A | 加 `ytd-browse[page-subtype="home"] ytd-rich-grid-renderer`、`ytd-app[guide-persistent-and-visible]`、`#home-page-skeleton` / `#home-container-media`、首页栏目 `ytd-rich-shelf-renderer` |
| `CHANGELOG.md` | 新增功能：首页视频列表按窗口宽度显示 3 / 4 / 5 列（含加载骨架） |
| `README.md`、`README_zh-tw.md`、`README_en-us.md`，必要时 `app/README.md` | 功能列表加一条 |
| `specs/2026-12-14-home-grid-columns_changes.md`（新增） | 实现后的改动说明和清单 |

---

## 附录 A：原型实测数据

环境：macOS，Electron 45.6.1，未登录（预热过观看记录），缩放 100%，浅色主题，2026-12-14。

YouTube 默认（无改动）与 hook 后对比：

| 窗口宽度 | 左侧菜单 | 默认列数 | 默认卡片宽度 | hook 后列数 | hook 后卡片宽度 |
| --- | --- | --- | --- | --- | --- |
| 1000 | 迷你导航 | 3 | 283 | 3 | 283 |
| 1199 | 迷你导航 | 3 | 349 | 3 | 349 |
| 1200 | 迷你导航 | 3 | 349 | 4 | 258 |
| 1312 | 迷你导航 | 3 | — | 4 | 286 |
| 1313 | 常驻菜单 | 3 | — | 3 | 331 |
| 1439 | 常驻菜单 | 3 | — | 3 | 373 |
| 1440 | 常驻菜单 | 3 | — | 4 | 276 |
| 1500 | 常驻菜单 | 3 | 393 | 4 | 291 |
| 1739 | 常驻菜单 | 3 | — | 4 | 351 |
| 1740 | 常驻菜单 | 3 | — | 5 | 278 |
| 1800 | 常驻菜单 | 3 | 493 | 5 | 290 |
| 2200 | 常驻菜单 | 4 | 466 | 5 | 370 |

"—"表示默认状态下没有单独测这个宽度。

网格宿主的行内变量（1500px，默认）：`--ytd-rich-grid-item-max-width: 700px; --ytd-rich-grid-item-min-width: 326px; --ytd-rich-grid-items-per-row: 3; --ytd-rich-grid-posts-per-row: 3; --ytd-rich-grid-slim-items-per-row: 5`。控制器字段：`containerWidth = 1228`（1500 − 240 − 32），`itemWidth = 398.67`，`sizing = "STANDARD"`，`data.reflowOptions = { minimumRowsOfVideosAtStart: 1, minimumRowsOfVideosBetweenSections: 1 }`。
