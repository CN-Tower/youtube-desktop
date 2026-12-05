// 产品名、图标为中性占位（不使用 YouTube 的名称和 logo，见 docs 13.3 / 16.1）
// package.json 为 "type": "module"，这里按 ESM 导出

/** @type {import('electron-builder').Configuration} */
export default {
  appId: 'dev.tubedesktop.app',
  productName: 'Tube Desktop',
  copyright: 'Copyright © 2026',
  directories: {
    output: 'dist',
    buildResources: 'build',
  },
  // app/ 是 electron-vite 的构建输出（主进程、preload）
  files: ['app/**', 'resources/**', 'package.json', '!**/*.map'],
  extraResources: [{ from: 'build/tray.png', to: 'tray.png' }],
  asarUnpack: [],
  mac: {
    category: 'public.app-category.video',
    icon: 'build/icon.png',
    hardenedRuntime: true,
    target: [
      { target: 'dmg', arch: ['arm64', 'x64'] },
      { target: 'zip', arch: ['arm64', 'x64'] },
    ],
    // 签名、公证在 CI 中通过环境变量（CSC_LINK、APPLE_ID…）提供
    notarize: false,
  },
  win: {
    icon: 'build/icon.png',
    target: [{ target: 'nsis', arch: ['x64'] }],
  },
  nsis: {
    oneClick: false,
    perMachine: false,
    allowToChangeInstallationDirectory: true,
  },
  // 更新源在立项时确定；没有 publish 配置时 electron-updater 不检查更新
  publish: null,
}
