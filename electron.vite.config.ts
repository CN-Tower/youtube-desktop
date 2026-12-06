import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import vue from '@vitejs/plugin-vue'
import { transformWithOxc, type Plugin } from 'vite'

const r = (p: string) => resolve(import.meta.dirname, p)

// 有的宿主（Electron 写的终端 / IDE 扩展）会往下传 ELECTRON_RUN_AS_NODE=1。
// 带着它启动的 electron 会退化成纯 Node，主进程 `import { BrowserWindow } from 'electron'`
// 会报 "does not provide an export named 'BrowserWindow'"。这个配置文件在 electron-vite
// 进程里求值，清掉后它 spawn 出的 electron 就能正常拿到 Electron 内置模块。
delete process.env.ELECTRON_RUN_AS_NODE

type Handler = (this: unknown, ...args: unknown[]) => unknown

/**
 * electron-vite 用 SSR 模式构建 preload（build.ssr = true），plugin-vue 会因此把 SFC 模板编译成
 * ssrRender，在页面里挂载时没有 render 函数。preload 实际运行在浏览器环境，这里强制按客户端编译。
 */
function vueForPreload(): Plugin {
  const plugin = vue() as Plugin
  const patch = (hook: unknown, optIndex: number) => {
    if (!hook || typeof hook !== 'object' || typeof (hook as { handler?: unknown }).handler !== 'function') {
      throw new Error('@vitejs/plugin-vue hook shape changed, update vueForPreload()')
    }
    const h = hook as { handler: Handler }
    const original = h.handler
    h.handler = function (this: unknown, ...args: unknown[]) {
      args[optIndex] = { ...(args[optIndex] as object | undefined), ssr: false }
      return original.apply(this, args)
    }
  }
  patch(plugin.load, 1) // load(id, opt)
  patch(plugin.transform, 2) // transform(code, id, opt)
  return plugin
}

/**
 * 主进程静态资源（托盘图标等）原样复制到 app/main/assets，主进程用 import.meta.dirname 定位，开发和打包后路径一致。
 * 不用 electron-vite 的 `?asset` 导入：它输出的文件名带 hash，macOS 的 `Template` 后缀和 `@2x` 查找都会失效。
 */
function copyMainAssets(): Plugin {
  return {
    name: 'copy-main-assets',
    writeBundle() {
      const dest = r('app/main/assets')
      rmSync(dest, { recursive: true, force: true })
      cpSync(r('src/main/assets'), dest, {
        recursive: true,
        filter: (src) => !src.endsWith('.DS_Store'),
      })
    },
  }
}

/**
 * 主进程入口 src/index.ts → app/index.js（package.json 的 main）。
 * 入口只去掉类型、不打包：它决定加载安装包的 app/main/index.js 还是增量包，依赖和相对路径都要留到运行时解析。
 * 用 Vite 自带的 Oxc 转换（和 .ts 模块是同一套）；挂在主进程构建上，dev、dev:watch、start、build:vite 都会生成，
 * watch 模式下改 src/index.ts 也会重新生成并重启。
 */
function appEntry(): Plugin {
  const source = r('src/index.ts')
  return {
    name: 'app-entry',
    buildStart() {
      this.addWatchFile(source)
    },
    async writeBundle() {
      const { code } = await transformWithOxc(readFileSync(source, 'utf8'), source, { lang: 'ts', target: 'esnext' })
      writeFileSync(r('app/index.js'), `// 由 src/index.ts 生成（electron.vite.config.ts 的 appEntry），不要手动修改\n${code}`)
    },
  }
}

export default defineConfig(({ mode }) => ({
  // 构建输出放在 app/（默认是 out/），package.json 的 main 和 electron-builder.js 的 files 跟着改。
  // 主进程：package.json 为 "type": "module"，electron-vite 默认输出 ESM（app/main/index.js）。
  // electron-store 12 只提供 ESM，所以主进程必须是 ESM；dependencies 默认外置，运行时从 node_modules 加载。
  main: {
    plugins: [copyMainAssets(), appEntry()],
    build: {
      outDir: 'app/main',
      rolldownOptions: {
        input: { index: r('src/main/index.ts') },
        // original-fs 是 Electron 内置的、不带 asar 补丁的 fs（增量更新读写 .asar 文件用），不在 Node 内置模块列表里，
        // 要手动外置。electron-vite 用 mergeConfig 合并，数组会和它默认的外置列表（electron、Node 内置模块）拼接
        external: ['original-fs'],
      },
    },
  },
  // preload：sandbox 下 preload 不能是 ESM，也不能 require 本地文件，所以每个入口打成一个独立的 CJS 文件，
  // 依赖（vue）全部打进去：isolatedEntries 开、externalizeDeps 关。
  preload: {
    plugins: [vueForPreload()],
    resolve: {
      alias: {
        // SSR 构建下默认会解析到 vue 的 node 版本，显式指向浏览器用的 runtime esm-bundler 版本
        vue: r('node_modules/vue/dist/vue.runtime.esm-bundler.js'),
      },
    },
    define: {
      'process.env.NODE_ENV': JSON.stringify(mode === 'development' ? 'development' : 'production'),
      __VUE_OPTIONS_API__: 'false',
      __VUE_PROD_DEVTOOLS__: 'false',
      __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false',
    },
    build: {
      outDir: 'app/preload',
      isolatedEntries: true,
      externalizeDeps: false,
      rolldownOptions: {
        input: {
          main: r('src/preload/main.ts'),
          player: r('src/preload/player.ts'),
          browser: r('src/preload/browser.ts'),
        },
        output: {
          format: 'cjs',
          entryFileNames: '[name].cjs',
        },
      },
    },
  },
}))
