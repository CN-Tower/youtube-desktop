// 产品名为 YouTube Desktop（见 docs 13.3 / 16.1）
// package.json 为 "type": "module"，这里按 ESM 导出
//
// 打包资源：
// - 应用图标在 build/：icon.icns（macOS，make-icns.sh 生成）、icon.ico（Windows，make-ico.sh 用 logo.png 生成）
// - 托盘图标等主进程图片在 src/main/assets，构建时复制到 app/main/assets（electron.vite.config.ts 的 copyMainAssets），
//   随 app/** 打进 asar，不再单独放 extraResources
// - dmg 背景：build/ 下没有 background.tiff / background.png 时用 electron-builder 自带的 540×380 模板（中间一个箭头），
//   下面 dmg 的 window、contents 按这个模板对齐；换成自绘背景后按背景尺寸调整

// Electron fuses：有意不配置 electronFuses，runAsNode 保持默认的开启状态。
// 视频下载把客户端自己的可执行文件（macOS 是 "<App> Helper"）带 ELECTRON_RUN_AS_NODE=1 交给 yt-dlp 当 JS 运行时，
// 用来执行 YouTube 播放器脚本求签名（specs/2026-12-17-download-videos.md 7.2，src/main/download/runtime.ts）。
// 关闭 runAsNode fuse 后下载会失效；真要加固，要先多加一个 QuickJS-ng 下载来源，改用它当 JS 运行时。

// 产物文件名不带空格（productName 有空格）；mac 的 arm64、x64 分别打包，文件名要带 ${arch} 才不会互相覆盖。
// 平台名手写：electron-builder 的 ${os} 宏是 mac / win / linux，这里要 macos / windows / linux
const artifactName = (platform) =>
  "YouTubeDesktop-" + platform + "-v${version}-${arch}.${ext}";

/** @type {import('electron-builder').Configuration} */
export default {
  appId: "dev.youtubedesktop.app",
  productName: "YouTube Desktop",
  copyright: "Copyright © 2026",
  directories: {
    output: "dist",
    buildResources: "build",
  },
  // app/ 是 electron-vite 的构建输出（主进程、主进程 assets、preload）；resources/ 是本地页面（加载页、离线页等）
  files: [
    "app/**",
    "resources/**",
    "package.json",
    "!**/*.map",
    "!**/.DS_Store",
  ],
  asarUnpack: [],
  mac: {
    category: "public.app-category.video",
    icon: "build/icon.icns",
    hardenedRuntime: true,
    // universal 只打 dmg，给不确定自己芯片的新用户手动下载。zip 不打 universal：zip 会写进 latest-mac.yml，
    // electron-updater 在 Intel Mac 上取第一个文件名不带 arm64 的 zip，可能选中体积翻倍的 universal 包（docs/updater-app.md）
    target: [{ target: "dmg", arch: ["arm64", "x64", "universal"] }],
    artifactName: artifactName("macos"),
    // 不签名。不设 identity 时 electron-builder 会自动用钥匙串里找到的证书签名，签名失败会中断打包；
    // 设为 null 时跳过签名，CSC_LINK、CSC_NAME 也不再生效。以后要签名、公证时删掉这一行，并打开 notarize
    identity: null,
    notarize: false,
  },
  dmg: {
    // 卷名（挂载后 Finder 侧栏显示的名字），默认带版本号
    title: "${productName}",
    window: { width: 540, height: 380 },
    iconSize: 80,
    contents: [
      { x: 130, y: 220, type: "file" },
      { x: 410, y: 220, type: "link", path: "/Applications" },
    ],
  },
  win: {
    icon: "build/icon.ico",
    target: [
      { target: "nsis", arch: ["x64"] },
      { target: "nsis", arch: ["arm64"] },
    ],
    artifactName: artifactName("windows"),
  },
  nsis: {
    oneClick: false,
    perMachine: false,
    allowToChangeInstallationDirectory: true,
    // 安装界面按系统语言显示；系统语言不在内置列表时回退到简体中文（与客户端默认语言 zh 一致）
    language: "2052",
    // 控制面板"程序和功能"里显示的名字，默认带版本号（版本号已有单独一列）
    uninstallDisplayName: "${productName}",
  },
  // 可执行文件名默认取 package.json 的 name（youtube-desktop）；.desktop 的 Categories 由 mac.category 映射为 Video;AudioVideo
  linux: {
    // 从 icns 拆出 16~1024 各尺寸装到 hicolor/<N>x<N>；单张 PNG 不会缩放，2048 的 logo.png 只装到 hicolor 不认的 2048x2048 目录
    icon: "build/icon.icns",
    target: [
      { target: "AppImage", arch: ["x64", "arm64"] },
      { target: "deb", arch: ["x64", "arm64"] },
    ],
    artifactName: artifactName("linux"),
    synopsis: "YouTube Desktop",
    // deb 必填。package.json 没有 author.email，先填产品名；发布前换成 "名字 <邮箱>"
    maintainer: "YouTube Desktop",
    // .desktop 文件名取 package.json 的 desktopName，和 Electron 的 app_id / WM_CLASS 一致，
    // 否则 Wayland 下运行中的窗口关联不到启动器图标
    syncDesktopName: true,
  },
  deb: {
    // 默认 xz 要调用系统的 xz 命令，macOS 没装（electron-builder 自带的 linux-tools 里也没有）会失败；gz 在 macOS、Linux 上都能打
    compression: "gz",
  },
  // 更新源在立项时确定；没有 publish 配置时 electron-updater 不检查更新
  publish: null,
  // 打包时在 app.asar 同目录写 app.hash（SHA-256），供入口判断安装包是否被覆盖安装（docs/updater-patch.md）
  afterPack: "./scripts/after-build.js",
  // 安装包全部打完后，用 app.asar 生成 dist/update-<平台>-v<版本>.zip（内含 update.asar），如 update-mac-v0.1.0.zip
  afterAllArtifactBuild: "./scripts/after-build.js",
};
