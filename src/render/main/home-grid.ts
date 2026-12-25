import { HOME_GRID_BREAKPOINTS, HOME_GRID_MIN_COLUMNS, homeGridColumns } from '../../shared/home-grid'
import { whenRoot } from '../shared/dom'
import { jsb, logToMain } from '../shared/jsb'
import { SEL } from '../shared/selectors'

/** YouTube 按卡片宽度决定是否加大标题字号，阈值约 400px（home-grid 5.3） */
const TYPOGRAPHY_BUMP_MIN_WIDTH = 400
/** 读不到 --app-drawer-width 时的常驻菜单宽度（home-grid 5.2） */
const GUIDE_FALLBACK_WIDTH = 240
/** 窗口宽度达到它时 YouTube 默认显示常驻菜单（home-grid 2.2） */
const PERSISTENT_GUIDE_MIN_WIDTH = 1313
/** 核对前等 YouTube 的 ResizeObserver 排完，拖动窗口时合并成一次（home-grid 5.4） */
const CHECK_DELAY = 1000
/** 冷启动时网格还没挂上，隔 1s 再看，最多看这么多次（home-grid 5.4） */
const CHECK_RETRIES = 10

/**
 * 首页列数（home-grid 5.2）：改写 rich grid 控制器的 refreshGridLayout，YouTube 算完后按断点重新指定列数。
 *
 * 只能改主世界：列数是 YouTube 在 JS 里算的，只覆盖 CSS 变量会让行边界（Shorts 栏插在哪）和第一列标记
 * 仍按旧列数排（home-grid 2.3）。和 installNavHook 一样在 preload 顶层调用，抢在 YouTube 脚本之前。
 * hook 不和隔离世界通信，失败时保持 YouTube 默认列数，由 initHomeGridCheck 核对告警。
 */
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
        // ytd-app 上的属性与 selectors.ts 的 guidePersistent 对应（主世界拿不到 SEL）
        if (document.querySelector('ytd-app')?.hasAttribute('guide-persistent-and-visible')) {
          const guide = parseFloat(getComputedStyle(host).getPropertyValue('--app-drawer-width'))
          width -= guide > 0 ? guide : 240
        }
        return width
      }
      // 与 selectors.ts 的 homeGrid 对应：只处理首页的顶层网格
      const isHomeGrid = (host: HTMLElement) =>
        host.closest('ytd-browse')?.getAttribute('page-subtype') === 'home' &&
        !host.parentElement?.closest('ytd-rich-grid-renderer')
      // 与 selectors.ts 的 homeShelf 对应：首页网格里的视频栏目（"重大新闻"等）
      const isHomeShelf = (host: HTMLElement) =>
        host.closest('ytd-browse')?.getAttribute('page-subtype') === 'home' &&
        !!host.closest('ytd-rich-grid-renderer')

      // 排版参数：YouTube 只在它们变化或强制刷新时重排，hook 用同一个条件判断要不要重排（home-grid 5.2）
      const layoutKey = (c: any) =>
        [c.elementsPerRow, c.postsPerRow, c.slimItemsPerRow, c.channelItemsPerRow, c.gameCardsPerRow, c.miniGameCardsPerRow, c.gutter].join()
      const HELD = ['reflowContent', 'updateElementsPerRow'] as const
      /**
       * 执行 run（原方法），期间它对 reflowContent / updateElementsPerRow 的调用只记下来不执行，由调用方决定要不要补。
       * 做法是临时在实例上定义同名属性盖住原型方法，结束后删掉。盖不住时（属性被冻结等）直接执行，held 为 null。
       */
      const holdLayout = (ctrl: any, run: () => unknown) => {
        const held = { reflow: null as unknown[] | null, update: false }
        const saved = HELD.map((name) => Object.getOwnPropertyDescriptor(ctrl, name))
        const restore = () =>
          HELD.forEach((name, i) => (saved[i] ? Object.defineProperty(ctrl, name, saved[i]) : delete ctrl[name]))
        try {
          const stub = (value: unknown) => ({ configurable: true, writable: true, value })
          Object.defineProperty(ctrl, 'reflowContent', stub((...a: unknown[]) => void (held.reflow = a)))
          Object.defineProperty(ctrl, 'updateElementsPerRow', stub(() => void (held.update = true)))
        } catch {
          restore()
          return { result: run(), held: null }
        }
        try {
          return { result: run(), held }
        } finally {
          restore()
        }
      }

      const patchedGrids = new WeakSet<object>()
      const patchGrid = (el: any): boolean => {
        const ctrl = el.polymerController ?? el
        const proto = Object.getPrototypeOf(ctrl)
        if (patchedGrids.has(proto)) return true
        // 方法不全说明 YouTube 改版了：不改写，保持 YouTube 默认列数，由隔离世界的核对告警（home-grid 5.4）
        if (typeof proto.refreshGridLayout !== 'function' || typeof proto.reflowContent !== 'function') return false
        patchedGrids.add(proto)
        const original = proto.refreshGridLayout
        proto.refreshGridLayout = function (this: any, ...args: unknown[]) {
          let host: HTMLElement
          try {
            host = this.hostElement ?? this
            if (this.isShortsGrid || this.isCompactGrid || this.isShortsPanel || !isHomeGrid(host)) return original.apply(this, args)
          } catch {
            return original.apply(this, args)
          }
          // YouTube 算出的列数和规则不同时（如 1280px 窗口、部分账号的首页数据），原方法每次都会先按自己的列数重排，
          // hook 再按规则重排。两次重排会重建卡片，网格高度变化触发 ResizeObserver，又调回这里：实测约 120ms 一轮，
          // 主线程一直不空闲，YouTube 空闲时才渲染的图标（实验 wil_icon_render_when_idle：左侧菜单、header、
          // 页面里的图标）一直画不出来（2026-12-25 修复）。所以先按住原方法里的重排和列数派发，改完列数后
          // 按 YouTube 自己的条件判断：参数没变且不是强制刷新就不重排，否则只按规则列数重排一次。
          const before = layoutKey(this)
          const beforeColumns = this.elementsPerRow
          const forced = !!args[0] || !!this.pendingForceReflow
          const { result: changed, held } = holdLayout(this, () => original.apply(this, args))
          const replay = () => {
            if (held?.reflow) this.reflowContent(...held.reflow)
            if (held?.update) this.updateElementsPerRow?.()
          }
          try {
            if (!this.data?.contents || !this.containerWidth) {
              replay()
              return changed
            }
            const n = columns(effectiveWidth(host))
            if (this.elementsPerRow !== n) {
              // 原方法刚写过 gutter（即 --ytd-rich-grid-item-margin），优先用它，不读计算样式
              const gutter =
                this.gutter > 0 ? this.gutter : parseFloat(getComputedStyle(host).getPropertyValue('--ytd-rich-grid-item-margin')) || 16
              this.elementsPerRow = n
              // 卡片宽度和字号按新列数重算，公式与 YouTube 一致：(容器宽度 − 列间距 × (n − 1)) / n
              this.itemWidth = (this.containerWidth - gutter * (n - 1)) / n
              this.typographyBump = this.itemWidth >= bumpMin
              host.style.setProperty('--ytd-rich-grid-items-per-row', String(n))
            } else if (!held) return changed
            if (held && !forced && layoutKey(this) === before) return false
            // 首屏第一次排版时 YouTube 先只排第一行，isReflowing 要等它的渲染回调才复位（实测晚于下一帧），
            // 这次重排会被跳过，栈栏按 YouTube 的列数插在行中间。每帧看一次，复位后补排（最多等约 1s）
            const skipped = this.isReflowing
            this.reflowContent(...(held?.reflow ?? []))
            if (skipped) {
              const retry = (frames: number) =>
                requestAnimationFrame(() => {
                  if (this.elementsPerRow !== n) return
                  if (this.isReflowing) return void (frames > 0 && retry(frames - 1))
                  this.reflowContent()
                })
              retry(60)
            }
            this.updateElementsPerRow?.()
            // 和 YouTube 一样只在列数变了时返回 true：resizeObserved() 据此派发卡片序号更新
            return this.elementsPerRow !== beforeColumns
          } catch {
            replay()
            return changed
          }
        }
        // 已经排过版的实例重排一次
        for (const g of document.querySelectorAll('ytd-rich-grid-renderer')) (g as any).polymerController?.refreshGridLayout?.(true)
        return true
      }
      const patchedShelves = new WeakSet<object>()
      const patchShelf = (el: any): boolean => {
        const ctrl = el.polymerController ?? el
        const proto = Object.getPrototypeOf(ctrl)
        if (patchedShelves.has(proto)) return true
        // 方法不存在说明 YouTube 改版了：不改写，栏目保持默认列数，由隔离世界的核对告警（home-grid 5.7）
        if (typeof proto.refreshGridLayoutNew !== 'function') return false
        patchedShelves.add(proto)
        const original = proto.refreshGridLayoutNew
        proto.refreshGridLayoutNew = function (this: any, ...args: unknown[]) {
          const changed = original.apply(this, args)
          try {
            const host: HTMLElement = this.hostElement ?? this
            if (!this.data?.contents || !this.containerWidth || !isHomeShelf(host)) return changed
            // 只处理按列宽排版的标准栏目：Shorts 等 EXTRA_COMPACT 栏目、Lumiere 栏目另算（home-grid 5.7）
            if (!this.useResponsiveGrid || this.sizing !== 'STANDARD' || host.hasAttribute('is-shorts')) return changed
            const n = columns(effectiveWidth(host))
            if (this.elementsPerRow === n) return changed
            const gutter =
              this.gutter || parseFloat(getComputedStyle(host).getPropertyValue('--ytd-rich-grid-item-margin')) || 16
            this.elementsPerRow = n
            this.itemWidth = (this.containerWidth - gutter * (n - 1)) / n
            this.typographyBump = this.itemWidth >= bumpMin
            host.style.setProperty('--ytd-rich-grid-items-per-row', String(n))
            return changed
          } catch {
            return changed
          }
        }
        // 已经排过版的栏目重排一次
        for (const s of document.querySelectorAll('ytd-rich-shelf-renderer')) (s as any).polymerController?.refreshGridLayoutNew?.()
        return true
      }
      const scan = () => {
        for (const g of document.querySelectorAll('ytd-rich-grid-renderer')) patchGrid(g)
        for (const s of document.querySelectorAll('ytd-rich-shelf-renderer')) patchShelf(s)
      }
      // 新增节点可能是组件本身，也可能是包着它的容器（addedNodes 只给最外层节点）
      const watchFirst = (tag: string, patchElement: (el: Element) => boolean) => {
        const find = (node: Node): Element | null => {
          if (!(node instanceof Element)) return null
          if (node.localName === tag) return node
          return node.querySelector(tag)
        }
        // 等第一个组件出现，改写后断开，不长期监听整页的 DOM 变化
        const observer = new MutationObserver((records) => {
          for (const r of records)
            for (const node of r.addedNodes) {
              const el = find(node)
              if (el && patchElement(el)) {
                observer.disconnect()
                return
              }
            }
        })
        observer.observe(document, { childList: true, subtree: true })
      }
      watchFirst('ytd-rich-grid-renderer', patchGrid)
      watchFirst('ytd-rich-shelf-renderer', patchShelf)
      // 其他页面的组件如果是另一个类，首页用的类就没有改写到：每次站内跳转完成后补扫一次
      document.addEventListener('yt-navigate-finish', scan)
    },
    args: [HOME_GRID_BREAKPOINTS, HOME_GRID_MIN_COLUMNS, TYPOGRAPHY_BUMP_MIN_WIDTH],
  })
}

/**
 * 首页加载骨架的列数（home-grid 5.6）：骨架是 YouTube 服务器渲染的，不经过网格控制器，
 * 列数写在 CSS 的 container query 里（固定 1/2/3/4），和规则对不上。这里按同一规则算好列数写到
 * `--ytdc-home-columns`，由 home-grid.css 覆盖骨架的 grid-template-columns。
 * 和正式网格分开处理，不动 `--ytd-rich-grid-items-per-row`（行边界和 Shorts 位置要由 YouTube 自己排）。
 */
export function initHomeSkeletonColumns() {
  let applied = 0

  /** 判断宽度要减掉的常驻菜单宽度；骨架阶段正式菜单还没渲染，按 YouTube 的默认断点判断 */
  const persistentGuideWidth = () => {
    const app = document.querySelector(SEL.app)
    if (app?.hasAttribute('guide-persistent-and-visible')) {
      const width = parseFloat(getComputedStyle(app).getPropertyValue('--app-drawer-width'))
      return width > 0 ? width : GUIDE_FALLBACK_WIDTH
    }
    if (app?.hasAttribute('mini-guide-visible')) return 0
    return innerWidth >= PERSISTENT_GUIDE_MIN_WIDTH ? GUIDE_FALLBACK_WIDTH : 0
  }

  const apply = () => {
    const columns = homeGridColumns(innerWidth, persistentGuideWidth())
    if (columns === applied) return
    applied = columns
    document.documentElement.style.setProperty('--ytdc-home-columns', String(columns))
  }

  // 常驻菜单收起 / 展开不改变窗口宽度，要跟着 ytd-app 上的菜单状态重算（用户手动收起时骨架可能还在）
  const watchGuide = () => {
    const app = document.querySelector(SEL.app)
    if (!app) return false
    new MutationObserver(apply).observe(app, {
      attributes: true,
      attributeFilter: ['guide-persistent-and-visible', 'mini-guide-visible'],
    })
    return true
  }

  whenRoot(apply)
  window.addEventListener('resize', apply)
  if (!watchGuide()) {
    const findGuide = new MutationObserver(() => {
      if (watchGuide()) findGuide.disconnect()
    })
    findGuide.observe(document, { childList: true, subtree: true })
  }
}

/**
 * 隔离世界核对（home-grid 5.4）：hook 失效时首页会退回 YouTube 默认列数，用户看不出是功能坏了还是没生效。
 * 读网格反射到 DOM 的 elements-per-row 属性和规则算出的列数比较，不一致时写一次 [grid] 告警。
 * 同一次页面生命周期只写一次，拖动窗口不会重复刷日志。
 */
export function initHomeGridCheck() {
  let warned = false
  let timer = 0
  let retries = 0

  const check = () => {
    if (warned) return
    // 只在首页、网格可见时检查：
    // - 冷启动时网格还没挂上，隔 1s 再看
    // - 站内跳到其他页面后，首页会缓存成 hidden（getClientRects 为空），不能拿旧列数误报
    const grid = document.querySelector<HTMLElement>(SEL.homeGrid)
    if (!grid || !grid.getClientRects().length || !grid.querySelector('ytd-rich-item-renderer')) {
      if (retries++ < CHECK_RETRIES) timer = window.setTimeout(check, CHECK_DELAY)
      return
    }
    const actual = Number(grid.getAttribute('elements-per-row'))
    if (!Number.isFinite(actual) || actual <= 0) return
    const guide = document.querySelector(SEL.guidePersistent)
      ? parseFloat(getComputedStyle(grid).getPropertyValue('--app-drawer-width')) || GUIDE_FALLBACK_WIDTH
      : 0
    const expected = homeGridColumns(innerWidth, guide)
    const width = Math.round(innerWidth - guide)
    if (actual !== expected) {
      warned = true
      logToMain(
        'warn',
        `[grid] 首页列数未生效，hook 可能因 YouTube 改版失效（期望 ${expected} 列，实际 ${actual} 列，判断宽度 ${width}）`,
      )
      return
    }
    // 首页栏目（"重大新闻"等）也要跟随同一规则（home-grid 5.7），只核对带展开按钮的视频栏目
    for (const shelf of document.querySelectorAll<HTMLElement>(SEL.homeShelf)) {
      if (!shelf.getClientRects().length) continue
      const shelfActual = Number(shelf.getAttribute('elements-per-row'))
      if (!Number.isFinite(shelfActual) || shelfActual <= 0 || shelfActual === expected) continue
      warned = true
      logToMain(
        'warn',
        `[grid] 首页栏目列数未生效，hook 可能因 YouTube 改版失效（期望 ${expected} 列，实际 ${shelfActual} 列，判断宽度 ${width}）`,
      )
      return
    }
  }

  const schedule = () => {
    retries = 0
    clearTimeout(timer)
    timer = window.setTimeout(check, CHECK_DELAY)
  }

  document.addEventListener('yt-navigate-finish', schedule)
  window.addEventListener('resize', schedule)
  // 冷启动的 yt-navigate-finish 不一定晚于 DOMContentLoaded，先排一次
  schedule()
}
