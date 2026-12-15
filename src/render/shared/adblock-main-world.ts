/**
 * L1 响应裁剪（ad-block 5.1）：在 YouTube 脚本之前包装主世界的 JSON.parse、Response.prototype.json、
 * XHR 的 json 响应，以及冷启动的 ytInitialPlayerResponse / ytInitialData，删掉里面的广告字段。
 * 服务器照常返回广告数据，播放器拿到的数据里没有广告，就不会播放。
 * 规则带 guard 的只删真实响应里的字段：YouTube 会把假的 player 响应送进 JSON.parse 等函数，
 * 广告字段被删了就判定装了拦截器，正片一直转圈不播放（ad-block 5.1.3、附录 D）。
 *
 * 这个函数会被 contextBridge.executeInMainWorld 序列化后在主世界执行，所以：
 * - 不能引用函数外的任何变量，不能 import，规则通过参数传入；
 * - 不写 DOM 类型名，单元测试在 node:vm 的新上下文里执行它的源码（tests/unit/adblock-main-world.spec.ts）；
 * - 不向主世界暴露任何对象，不 postMessage（页面脚本能收到 message，等于告诉 YouTube 装了拦截器）。
 * 裁剪出错时返回原数据，不影响页面。
 */
export function adblockMainWorld(
  rules: readonly { path: string; guard?: string }[],
  initialVars: readonly string[],
  debug: boolean,
) {
  const g: any = globalThis
  type Rule = { path: string; segs: string[]; guard: string[] | null }
  const RULES: Rule[] = rules.map((r) => ({ path: r.path, segs: r.path.split('.'), guard: r.guard ? r.guard.split('.') : null }))

  // 从第 i 段开始的路径在 node 上是否存在且值为真（[-] 的删除条件、guard）
  const matches = (node: any, segs: string[], i: number): boolean => {
    for (; i < segs.length; i++) {
      if (node === null || typeof node !== 'object' || !(segs[i] in node)) return false
      node = node[segs[i]]
    }
    return !!node
  }
  // 返回删掉的字段 / 元素个数
  const pruneAt = (node: any, rule: Rule, i: number): number => {
    if (node === null || typeof node !== 'object') return 0
    const segs = rule.segs
    const seg = segs[i]
    if (seg === '[]' || seg === '[-]') {
      if (!Array.isArray(node)) return 0
      let n = 0
      for (let k = node.length - 1; k >= 0; k--) {
        if (seg === '[]') n += pruneAt(node[k], rule, i + 1)
        else if (matches(node[k], segs, i + 1)) {
          node.splice(k, 1)
          n++
        }
      }
      return n
    }
    if (!(seg in node)) return 0
    if (i === segs.length - 1) {
      // 只删真实响应里的字段：YouTube 会用不带 guard 特征的假响应检测拦截器（ad-block 5.1.3）
      if (rule.guard && !matches(node, rule.guard, 0)) return 0
      return delete node[seg] ? 1 : 0
    }
    return pruneAt(node[seg], rule, i + 1)
  }
  // 原地裁剪，返回同一个对象：调用方拿到的对象身份不变
  const prune = (obj: any, via: string) => {
    if (obj === null || typeof obj !== 'object') return obj
    for (const rule of RULES) {
      try {
        const n = pruneAt(obj, rule, 0)
        if (n && debug) console.debug('[ytdc-adblock]', via, rule.path, n)
      } catch {
        // 单条路径出错时跳过，保留原数据
      }
    }
    return obj
  }

  // 每个 hook 点单独 try：某个属性已被冻结或不存在时跳过它，其它照常安装，整个函数不抛错
  const attempt = (fn: () => void) => {
    try {
      fn()
    } catch {
      // 跳过这个 hook 点
    }
  }

  const patched = new WeakSet<object>()
  const install = (w: any) => {
    if (!w || patched.has(w)) return
    patched.add(w)
    // 一层 Proxy 处理全部路径，不按规则分别包装：叠加包装会让每次调用的开销成倍增加（ad-block 5.1.5）
    attempt(() => {
      w.JSON.parse = new Proxy(w.JSON.parse, {
        apply: (target, self, args) => prune(Reflect.apply(target, self, args), 'parse'),
      })
    })
    // fetch(...).then(r => r.json()) 不经过 JSON.parse；在返回的 Promise 上裁剪，不用重建 Response
    attempt(() => {
      const rp = w.Response.prototype
      rp.json = new Proxy(rp.json, {
        apply: (target, self, args) => (Reflect.apply(target, self, args) as Promise<unknown>).then((o) => prune(o, 'json')),
      })
    })
    // responseType 为 json 时浏览器直接给出对象，也不经过 JSON.parse
    attempt(() => {
      const xp = w.XMLHttpRequest.prototype
      const d = Object.getOwnPropertyDescriptor(xp, 'response')
      const get = d?.get
      if (!get) return
      Object.defineProperty(xp, 'response', {
        ...d,
        get(this: any) {
          const v = get.call(this)
          return this.responseType === 'json' ? prune(v, 'xhr') : v
        },
      })
    })
    // YouTube 会新建 about:blank iframe 取原生的 fetch 等函数绕开 hook（ad-block 2.2）：
    // 第一次访问同源 iframe 的窗口时给它装同一套 hook；跨源 iframe 访问属性会抛错，由 attempt 跳过
    for (const prop of ['contentWindow', 'contentDocument']) {
      attempt(() => {
        const fp = w.HTMLIFrameElement.prototype
        const d = Object.getOwnPropertyDescriptor(fp, prop)
        const get = d?.get
        if (!get) return
        Object.defineProperty(fp, prop, {
          ...d,
          get(this: any) {
            const v = get.call(this)
            attempt(() => install(prop === 'contentWindow' ? v : v?.defaultView))
            return v
          },
        })
      })
    }
  }
  install(g)

  // 冷启动的数据是内联脚本里的对象字面量（var ytInitialPlayerResponse = {...}），不经过 JSON.parse。
  // 先定义成 accessor：顶层 var 声明遇到已有属性时不重新定义，之后的赋值走 setter（和 uBO 的 set scriptlet 同理）
  for (const name of initialVars) {
    let value: unknown
    attempt(() =>
      Object.defineProperty(g, name, {
        configurable: true,
        enumerable: true,
        get: () => value,
        set: (v: unknown) => {
          value = prune(v, 'init')
        },
      }),
    )
  }
}
