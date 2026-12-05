let electron = require("electron");
// src/render/shared/dom.ts
/**
* DOM 工具。YouTube 的 CSP 带 require-trusted-types-for 'script'，innerHTML / DOMParser 会被拦截，
* 所有节点都用 createElement / createElementNS 创建（docs 3 第 2 条）。
*/
var SVG_NS = "http://www.w3.org/2000/svg";
function h(tag, attrs = {}, ...children) {
	const el = document.createElement(tag);
	for (const [k, v] of Object.entries(attrs)) {
		if (v === void 0 || v === false) continue;
		if (k === "class") el.className = String(v);
		else el.setAttribute(k, v === true ? "" : String(v));
	}
	for (const c of children) {
		if (c === null || c === void 0 || c === false) continue;
		el.append(c);
	}
	return el;
}
function icon(d, size = 24) {
	const svg = document.createElementNS(SVG_NS, "svg");
	svg.setAttribute("viewBox", "0 0 24 24");
	svg.setAttribute("width", String(size));
	svg.setAttribute("height", String(size));
	svg.setAttribute("aria-hidden", "true");
	svg.setAttribute("focusable", "false");
	const path = document.createElementNS(SVG_NS, "path");
	path.setAttribute("d", d);
	path.setAttribute("fill", "currentColor");
	svg.append(path);
	return svg;
}
function iconButton(opts) {
	const btn = h("button", {
		class: opts.cls,
		type: "button",
		title: opts.title,
		"aria-label": opts.title
	});
	if (opts.action) btn.dataset.action = opts.action;
	btn.append(icon(opts.path, opts.size));
	return btn;
}
var rootCallbacks = [];
/**
* <html> 出现后执行。Electron 45 的 preload 顶层执行时 document.documentElement 还是 null，
* 用 MutationObserver 等 <html> 插入（回调在微任务里执行，早于首帧渲染，也早于 <head> 里的脚本）。
*/
function whenRoot(fn) {
	if (document.documentElement) {
		fn();
		return;
	}
	rootCallbacks.push(fn);
	if (rootCallbacks.length > 1) return;
	const mo = new MutationObserver(() => {
		if (!document.documentElement) return;
		mo.disconnect();
		for (const cb of rootCallbacks.splice(0)) cb();
	});
	mo.observe(document, { childList: true });
}
// src/shared/i18n/index.ts
var MESSAGES = {
	zh: {
		tabGeneral: "通用",
		tabAppearance: "外观",
		tabNetwork: "网络",
		tabAbout: "关于",
		settingsTitle: "客户端设置",
		applied: "已应用",
		settingsSections: "设置分区",
		confirmSwitch: "确认切换",
		customProxyAddress: "自定义代理地址",
		startup: "启动",
		launchAtLogin: "开机自启",
		launchAtLoginDesc: "登录系统后自动启动客户端。",
		whenClosingMain: "关闭主窗口时",
		whenClosingMainDesc: "关闭主窗口后隐藏到托盘继续运行，或退出客户端。",
		hideToTray: "隐藏到托盘",
		quitClient: "退出客户端",
		graphics: "图形",
		disableGpu: "禁用GPU加速",
		disableGpuDesc: "关闭硬件加速，重启客户端后生效；可用于排查花屏、黑屏等问题。",
		language: "语言",
		clientLanguage: "客户端语言",
		theme: "主题",
		mainTheme: "主界面主题",
		mainThemeDesc: "跟随系统，或固定使用浅色 / 深色。",
		followSystem: "跟随系统",
		light: "浅色",
		dark: "深色",
		playerWindowTheme: "播放窗口主题",
		playerWindowThemeDesc: "播放窗口可以单独使用浅色或深色，默认跟随主窗口。",
		followMainWindow: "跟随主窗口",
		window: "窗口",
		windowZoom: "窗口缩放",
		resetZoom: "恢复 100%",
		zoomDefaultSuffix: "（默认）",
		windowZoomDesc: "调整窗口文字和界面大小，快捷键 {mod} +",
		zoomShortcutKeys: "- / + / 0",
		windowMode: "窗口模式",
		windowModeNote: "切换后立即生效，正在播放的视频会重新打开。",
		multiWindow: "多窗口模式",
		multiWindowDesc: "播放页使用独立窗口，可与主窗口分开摆放。",
		singleWindow: "单窗口模式",
		singleWindowDesc: "播放页铺满主窗口，回到主界面时缩为右下角悬浮窗。",
		cancel: "取消",
		"switch": "切换",
		switching: "切换中…",
		switchConfirm: "切换后将重新打开当前视频，从当前进度继续播放。",
		proxy: "代理",
		useSystemProxy: "使用系统代理设置",
		noProxy: "不使用代理",
		noProxyDesc: "直连网络",
		custom: "自定义",
		manualProxy: "手动填写代理地址",
		apply: "应用",
		proxyNote: "修改后立即生效，已打开的页面会重新加载。支持 http://、https://、socks5:// 地址。",
		version: "版本",
		checkForUpdates: "检查更新",
		checking: "正在检查…",
		upToDate: "已是最新版本",
		restartAndUpdate: "重启并更新",
		licenses: "开源许可",
		electronLicense: "Electron 许可",
		licenseText: "本应用使用了 Electron（MIT）、Vue（MIT）、electron-store（MIT）、electron-log（MIT）、electron-updater（MIT）、Material Icons（Apache License 2.0）。",
		trademark: "本应用是 YouTube 网页的第三方桌面外壳，与 YouTube、Google 没有关联。",
		done: "完成",
		close: "关闭",
		clientNavigation: "客户端导航",
		back: "后退",
		forward: "前进",
		reload: "刷新",
		clientSettings: "客户端设置",
		switchToDarkTheme: "切换到深色主题",
		switchToLightTheme: "切换到浅色主题",
		openPlayerPage: "打开播放页",
		openInDefaultBrowser: "在默认浏览器打开",
		openPlayerPageShortcut: "打开播放页 (B)",
		backToTop: "回到顶部",
		backToMain: "打开主页面",
		backToMainShortcut: "回到主界面 (A / B)",
		closeCurrentPage: "关闭当前页",
		pin: "固定",
		unpin: "取消固定",
		miniPlayerShortcut: "小窗播放 (S)",
		exitMiniPlayerShortcut: "退出小窗 (S)",
		restore: "恢复",
		minimize: "最小化",
		maximize: "最大化",
		restoreWindow: "还原",
		showMainWindow: "显示主界面",
		singleWindowSubtitle: "单窗口模式 · 播放页在主窗口内打开",
		multiWindowSubtitle: "多窗口模式 · 播放页使用独立窗口",
		switchingWindowMode: "正在切换窗口模式…",
		switchingPleaseWait: "正在切换，请稍候",
		switchFailed: "切换失败，请重试",
		invalidProxy: "地址格式不正确，示例：http://127.0.0.1:7890 或 socks5://127.0.0.1:7890",
		updateDisabled: "不检查更新",
		unknownError: "未知错误",
		menuSettings: "设置…",
		menuHideOthers: "隐藏其他",
		menuShowAll: "全部显示",
		menuEdit: "编辑",
		menuUndo: "撤销",
		menuRedo: "重做",
		menuCut: "剪切",
		menuCopy: "拷贝",
		menuPaste: "粘贴",
		menuSelectAll: "全选",
		menuNavigation: "导航",
		menuView: "显示",
		menuActualSize: "实际大小",
		menuZoomIn: "放大",
		menuZoomOut: "缩小",
		menuToggleFullScreen: "切换全屏",
		menuDeveloperTools: "开发者工具",
		menuWindow: "窗口",
		menuZoom: "缩放",
		menuCloseWindow: "关闭窗口",
		menuMainWindow: "主界面",
		menuBringAllToFront: "前置全部窗口",
		updateNoSource: "未配置更新源",
		updateDisabledDev: "开发模式不检查更新",
		loginRejectedTitle: "无法在应用内登录",
		loginRejectedMessage: "Google 拒绝在本应用内登录",
		loginRejectedDetail: "Google 不允许在内嵌浏览器中登录账号（提示“此浏览器或应用可能不安全”）。\n\n你可以继续在未登录状态下浏览和播放视频；订阅、历史记录、会员等需要账号的功能请在浏览器中使用。",
		continueWithoutSignin: "继续未登录使用",
		openYouTubeInBrowser: "在浏览器中打开 YouTube",
		loginTitle: "登录",
		languageChinese: "中文",
		languageEnglish: "英语",
		downloadingVersion: "发现新版本 {version}，正在下载…",
		downloadedVersion: "新版本 {version} 已下载，重启后生效",
		updateFailed: "检查失败：{error}",
		restartApp: "重启客户端",
		restartAppTitle: "重启以应用禁用 GPU 加速设置",
		languageReload: "切换后自动重新加载页面。",
		openInPlayerPage: "在播放页中打开",
		openInPlayerPageHint: "用播放页打开当前 Shorts",
		tabShortcuts: "快捷键",
		playerShortcuts: "播放页",
		shortcutSwitchWindow: "主窗口与播放页切换",
		shortcutBackForward: "后退 / 前进",
		shortcutReload: "刷新页面",
		shortcutOpenSettings: "打开设置",
		shortcutZoomIn: "放大窗口",
		shortcutZoomOut: "缩小窗口",
		shortcutZoomReset: "恢复默认缩放",
		shortcutBackToMain: "回到主界面",
		shortcutMiniPlayer: "小窗播放 / 恢复",
		shortcutExitMini: "退出小窗",
		shortcutNote: "输入框、搜索框内不响应单字母快捷键；播放器全屏时 Esc 交给 YouTube。",
		mainShortcuts: "主界面",
		settingsAutoApplyHint: "设置会立即生效",
		gpuRestartHint: "禁用 GPU 加速修改后需要重启客户端",
		disclaimer: "免责声明",
		disclaimerLicense: "License 仅对本项目生效，不针对其产物。",
		disclaimerCopyright: "YouTube 及相关内容的版权归 Google LLC 所有。",
		disclaimerRisk: "对于使用本项目产生的额外问题，如账户封禁、被盗等，维护者不对此负责，请谨慎使用。",
		disclaimerContact: "如有不当之处，请联系本人，邮箱：",
		loadingYouTube: "正在加载 YouTube",
		zoomTip: "缩放 {scale}%",
		zoomTipDefault: "缩放 100%（默认）",
		zoomTipMax: "已是最大缩放",
		zoomTipMin: "已是最小缩放"
	},
	en: {
		tabGeneral: "General",
		tabAppearance: "Appearance",
		tabNetwork: "Network",
		tabAbout: "About",
		settingsTitle: "Client settings",
		applied: "Applied",
		settingsSections: "Settings sections",
		confirmSwitch: "Confirm switch",
		customProxyAddress: "Custom proxy address",
		startup: "Startup",
		launchAtLogin: "Launch at login",
		launchAtLoginDesc: "Launch the client automatically after you sign in.",
		whenClosingMain: "When closing the main window",
		whenClosingMainDesc: "Hide to the tray and keep running, or quit the client.",
		hideToTray: "Hide to tray",
		quitClient: "Quit client",
		graphics: "Graphics",
		disableGpu: "Disable GPU acceleration",
		disableGpuDesc: "Turn off hardware acceleration. Takes effect after restart; useful for troubleshooting graphics glitches or black screens.",
		language: "Language",
		clientLanguage: "Client language",
		theme: "Theme",
		mainTheme: "Main interface theme",
		mainThemeDesc: "Follow the system, or use light / dark.",
		followSystem: "Follow system",
		light: "Light",
		dark: "Dark",
		playerWindowTheme: "Player window theme",
		playerWindowThemeDesc: "The player window can use light or dark independently; it follows the main window by default.",
		followMainWindow: "Follow main window",
		window: "Window",
		windowZoom: "Window zoom",
		resetZoom: "Reset to 100%",
		zoomDefaultSuffix: " (default)",
		windowZoomDesc: "Adjust text and UI size. Shortcuts: {mod} +",
		zoomShortcutKeys: "- / + / 0",
		windowMode: "Window mode",
		windowModeNote: "Applies immediately; the current video will reopen.",
		multiWindow: "Multi-window",
		multiWindowDesc: "The player uses a separate window, independent of the main window.",
		singleWindow: "Single window",
		singleWindowDesc: "The player fills the main window and shrinks to a floating window in the bottom-right when returning to the main interface.",
		cancel: "Cancel",
		"switch": "Switch",
		switching: "Switching…",
		switchConfirm: "The current video will reopen and resume from the current position.",
		proxy: "Proxy",
		useSystemProxy: "Use system proxy settings",
		noProxy: "No proxy",
		noProxyDesc: "Connect directly",
		custom: "Custom",
		manualProxy: "Enter the proxy address manually",
		apply: "Apply",
		proxyNote: "Applies immediately; open pages will reload. Supports http://, https:// and socks5:// addresses.",
		version: "Version",
		checkForUpdates: "Check for updates",
		checking: "Checking…",
		upToDate: "You're up to date",
		restartAndUpdate: "Restart and update",
		licenses: "Open-source licenses",
		electronLicense: "Electron license",
		licenseText: "This app uses Electron (MIT), Vue (MIT), electron-store (MIT), electron-log (MIT), electron-updater (MIT), and Material Icons (Apache License 2.0).",
		trademark: "This app is a third-party desktop wrapper for the YouTube website and is not affiliated with YouTube or Google.",
		done: "Done",
		close: "Close",
		clientNavigation: "Client navigation",
		back: "Back",
		forward: "Forward",
		reload: "Reload",
		clientSettings: "Client settings",
		switchToDarkTheme: "Switch to dark theme",
		switchToLightTheme: "Switch to light theme",
		openPlayerPage: "Open player page",
		openInDefaultBrowser: "Open in default browser",
		openPlayerPageShortcut: "Open player page (B)",
		backToTop: "Back to top",
		backToMain: "Back to home",
		backToMainShortcut: "Back to home (A / B)",
		closeCurrentPage: "Close current page",
		pin: "Pin",
		unpin: "Unpin",
		miniPlayerShortcut: "Mini player (S)",
		exitMiniPlayerShortcut: "Exit mini player (S)",
		restore: "Restore",
		minimize: "Minimize",
		maximize: "Maximize",
		restoreWindow: "Restore",
		showMainWindow: "Show main window",
		singleWindowSubtitle: "Single window · Player opens inside the main window",
		multiWindowSubtitle: "Multi-window · Player uses a separate window",
		switchingWindowMode: "Switching window mode…",
		switchingPleaseWait: "Switching, please wait",
		switchFailed: "Switch failed, please try again",
		invalidProxy: "Invalid address. Example: http://127.0.0.1:7890 or socks5://127.0.0.1:7890",
		updateDisabled: "Update checks disabled",
		unknownError: "Unknown error",
		menuSettings: "Settings…",
		menuHideOthers: "Hide Others",
		menuShowAll: "Show All",
		menuEdit: "Edit",
		menuUndo: "Undo",
		menuRedo: "Redo",
		menuCut: "Cut",
		menuCopy: "Copy",
		menuPaste: "Paste",
		menuSelectAll: "Select All",
		menuNavigation: "Navigation",
		menuView: "View",
		menuActualSize: "Actual Size",
		menuZoomIn: "Zoom In",
		menuZoomOut: "Zoom Out",
		menuToggleFullScreen: "Toggle Full Screen",
		menuDeveloperTools: "Developer Tools",
		menuWindow: "Window",
		menuZoom: "Zoom",
		menuCloseWindow: "Close Window",
		menuMainWindow: "Main Window",
		menuBringAllToFront: "Bring All to Front",
		updateNoSource: "No update source configured",
		updateDisabledDev: "Update checks are disabled in development mode",
		loginRejectedTitle: "Cannot sign in inside the app",
		loginRejectedMessage: "Google blocked sign-in inside this app",
		loginRejectedDetail: "Google does not allow signing in with an embedded browser (it reports that the browser or app may not be secure).\n\nYou can keep browsing and watching videos without signing in. For subscriptions, history, memberships and other account features, please use a browser.",
		continueWithoutSignin: "Continue without signing in",
		openYouTubeInBrowser: "Open YouTube in browser",
		loginTitle: "Sign in",
		languageChinese: "Chinese",
		languageEnglish: "English",
		downloadingVersion: "New version {version} found, downloading…",
		downloadedVersion: "New version {version} has been downloaded; it will take effect after restart",
		updateFailed: "Check failed: {error}",
		restartApp: "Restart client",
		restartAppTitle: "Restart to apply the GPU acceleration setting",
		languageReload: "The page reloads automatically after switching.",
		openInPlayerPage: "Open in player page",
		openInPlayerPageHint: "Open this Short in the player page",
		tabShortcuts: "Shortcuts",
		playerShortcuts: "Player page",
		shortcutSwitchWindow: "Switch main window / player",
		shortcutBackForward: "Back / forward",
		shortcutReload: "Reload page",
		shortcutOpenSettings: "Open settings",
		shortcutZoomIn: "Zoom in",
		shortcutZoomOut: "Zoom out",
		shortcutZoomReset: "Reset zoom",
		shortcutBackToMain: "Back to home",
		shortcutMiniPlayer: "Mini player / restore",
		shortcutExitMini: "Exit mini player",
		shortcutNote: "Single-letter shortcuts are disabled while typing; Esc is handled by YouTube when the player is fullscreen.",
		mainShortcuts: "Main interface",
		settingsAutoApplyHint: "Settings apply immediately",
		gpuRestartHint: "Restart the client to apply the GPU acceleration change",
		disclaimer: "Disclaimer",
		disclaimerLicense: "The license applies only to this project, not to its artifacts.",
		disclaimerCopyright: "YouTube and its related content are copyright Google LLC.",
		disclaimerRisk: "The maintainers are not responsible for any additional issues arising from using this project, such as account suspension or compromise. Use at your own risk.",
		disclaimerContact: "If anything is inappropriate, please contact me at",
		loadingYouTube: "Loading YouTube",
		zoomTip: "Zoom {scale}%",
		zoomTipDefault: "Zoom 100% (default)",
		zoomTipMax: "Maximum zoom reached.",
		zoomTipMin: "Minimum zoom reached."
	}
};
function isLanguage(v) {
	return v === "zh" || v === "en";
}
/** 取文案：支持 {name} 占位符；词表缺少的 key 回退中文，再回退 key 本身 */
function translate(lang, key, params) {
	const template = (MESSAGES[lang] ?? MESSAGES.zh)[key] ?? MESSAGES.zh[key] ?? key;
	if (!params) return template;
	return template.replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? ""));
}
// src/render/shared/jsb.ts
var impl = null;
/** 由 preload 在页面脚本执行前调用 */
function installJsb(next) {
	impl = next;
}
function current$1() {
	if (!impl) throw new Error("[ytdc] jsb 尚未安装");
	return impl;
}
/**
* 渲染进程看到的 jsb 对象。preload 安装之前不做任何访问；
* 安装后代理到真实的 IPC 实现，方法保持 this 绑定。
*/
var jsb = new Proxy({}, { get(_target, prop) {
	const target = current$1();
	const value = Reflect.get(target, prop, target);
	return typeof value === "function" ? value.bind(target) : value;
} });
// src/render/shared/i18n.ts
var current = null;
/** 本次页面加载使用的客户端语言（启动参数，切换后重启生效） */
function language() {
	return current ??= jsb.platform.language;
}
/** 客户端 UI 文案：key 为英文 camelCase，词表见 src/shared/i18n/*.json */
function t(key, params) {
	return translate(language(), key, params);
}
// src/render/shared/icons.ts
/** 图标 path 数据（Material Icons，Apache License 2.0），24×24 viewBox */
var ICONS = {
	back: "M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z",
	forward: "M12 4l-1.41 1.41L16.17 11H4v2h12.17l-5.58 5.59L12 20l8-8z",
	reload: "M17.65 6.35A7.958 7.958 0 0 0 12 4c-4.42 0-7.99 3.58-7.99 8s3.57 8 7.99 8c3.73 0 6.84-2.55 7.73-6h-2.08A5.99 5.99 0 0 1 12 18c-3.31 0-6-2.69-6-6s2.69-6 6-6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z",
	settings: "M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.488.488 0 0 0-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.484.484 0 0 0-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z",
	home: "M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z",
	window: "M23 19V4.98C23 3.88 22.1 3 21 3H3c-1.1 0-2 .88-2 1.98V19c0 1.1.9 2 2 2h18c1.1 0 2-.9 2-2zm-2 .02H3V4.97h18v14.05zM4 6h16v2H4z",
	arrowUp: "M4 12l1.41 1.41L11 7.83V20h2V7.83l5.58 5.59L20 12l-8-8-8 8z",
	close: "M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z",
	openInBrowser: "M19 4H5c-1.11 0-2 .9-2 2v12c0 1.1.89 2 2 2h4v-2H5V8h14v10h-4v2h4c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm-7 6-4 4h3v6h2v-6h3l-4-4z",
	moon: "M12 3c-4.97 0-9 4.03-9 9s4.03 9 9 9 9-4.03 9-9c0-.46-.04-.92-.1-1.36-.98 1.37-2.58 2.26-4.4 2.26-3.03 0-5.5-2.47-5.5-5.5 0-1.82.89-3.42 2.26-4.4-.44-.06-.9-.1-1.36-.1z",
	sun: "M12 7c-2.76 0-5 2.24-5 5s2.24 5 5 5 5-2.24 5-5-2.24-5-5-5zM2 13h2c.55 0 1-.45 1-1s-.45-1-1-1H2c-.55 0-1 .45-1 1s.45 1 1 1zm18 0h2c.55 0 1-.45 1-1s-.45-1-1-1h-2c-.55 0-1 .45-1 1s.45 1 1 1zM11 2v2c0 .55.45 1 1 1s1-.45 1-1V2c0-.55-.45-1-1-1s-1 .45-1 1zm0 18v2c0 .55.45 1 1 1s1-.45 1-1v-2c0-.55-.45-1-1-1s-1 .45-1 1zM5.99 4.58c-.39-.39-1.03-.39-1.41 0-.39.39-.39 1.03 0 1.41l1.06 1.06c.39.39 1.03.39 1.41 0s.39-1.03 0-1.41L5.99 4.58zm12.37 12.37c-.39-.39-1.03-.39-1.41 0-.39.39-.39 1.03 0 1.41l1.06 1.06c.39.39 1.03.39 1.41 0 .39-.39.39-1.03 0-1.41l-1.06-1.06zm1.06-10.96c.39-.39.39-1.03 0-1.41-.39-.39-1.03-.39-1.41 0l-1.06 1.06c-.39.39-.39 1.03 0 1.41s1.03.39 1.41 0l1.06-1.06zM7.05 18.36c.39-.39.39-1.03 0-1.41-.39-.39-1.03-.39-1.41 0l-1.06 1.06c-.39.39-.39 1.03 0 1.41s1.03.39 1.41 0l1.06-1.06z",
	pin: "M16 9V4h1c.55 0 1-.45 1-1s-.45-1-1-1H7c-.55 0-1 .45-1 1s.45 1 1 1h1v5c0 1.66-1.34 3-3 3v2h5.97v7l1 1 1-1v-7H19v-2c-1.66 0-3-1.34-3-3z",
	mini: "M19 11h-8v6h8v-6zm4 8V4.98C23 3.88 22.1 3 21 3H3c-1.1 0-2 .88-2 1.98V19c0 1.1.9 2 2 2h18c1.1 0 2-.9 2-2zm-2 .02H3V4.97h18v14.05z",
	expand: "M21 11V3h-8l3.29 3.29-10 10L3 13v8h8l-3.29-3.29 10-10z",
	winMinimize: "M4 11.5h16v1H4z",
	winMaximize: "M5 5h14v14H5V5zm1 1v12h12V6H6z",
	winRestore: "M7 4h13v13h-3v3H4V7h3V4zm1 3h9v9h2V5H8v2zM5 8v11h11V8H5z",
	winClose: "M5.7 5 12 11.3 18.3 5l.7.7-6.3 6.3 6.3 6.3-.7.7-6.3-6.3L5.7 19l-.7-.7 6.3-6.3L5 5.7z"
};
// src/render/shared/window-controls.ts
/** Segoe Fluent Icons（Windows 11）/ Segoe MDL2 Assets（Windows 10）字形（docs 7.4） */
var GLYPH = {
	minimize: "",
	maximize: "",
	restore: "",
	close: ""
};
function hasIconFont() {
	try {
		return document.fonts.check("10px \"Segoe Fluent Icons\"") || document.fonts.check("10px \"Segoe MDL2 Assets\"");
	} catch {
		return false;
	}
}
/**
* Windows 三键：主窗口挂在 body 下固定定位（variant 'fixed'），播放页放进 header 右侧（variant 'inline'）。
* 最大化状态来自主进程推送的 window:state。
*/
function buildWindowControls(variant) {
	const useFont = hasIconFont() && navigator.userAgent.includes("Windows");
	const glyph = (key, svgPath, btn) => {
		btn.replaceChildren(useFont ? document.createTextNode(GLYPH[key]) : icon(svgPath, 16));
	};
	const mk = (cls, title) => h("button", {
		class: `ytdc-wc-btn ${cls}`,
		type: "button",
		title,
		"aria-label": title,
		tabindex: -1
	});
	const min = mk("ytdc-wc-min", t("minimize"));
	const max = mk("ytdc-wc-max", t("maximize"));
	const close = mk("ytdc-wc-close", t("close"));
	glyph("minimize", ICONS.winMinimize, min);
	glyph("maximize", ICONS.winMaximize, max);
	glyph("close", ICONS.winClose, close);
	min.addEventListener("click", (e) => {
		e.stopPropagation();
		jsb.send("window:minimize");
	});
	max.addEventListener("click", (e) => {
		e.stopPropagation();
		jsb.send("window:toggle-maximize");
	});
	close.addEventListener("click", (e) => {
		e.stopPropagation();
		jsb.send("window:close");
	});
	jsb.on("window:state", (s) => {
		const title = t(s.maximized ? "restoreWindow" : "maximize");
		max.title = title;
		max.setAttribute("aria-label", title);
		if (s.maximized) glyph("restore", ICONS.winRestore, max);
		else glyph("maximize", ICONS.winMaximize, max);
	});
	const root = h("div", {
		id: "ytdc-window-controls",
		class: variant === "fixed" ? "ytdc-wc-fixed" : "ytdc-wc-inline"
	}, min, max, close);
	root.addEventListener("dblclick", (e) => e.stopPropagation());
	return root;
}
// src/render/shared/css/controls.css?inline
var controls_default = "#ytdc-window-controls{height:var(--ytdc-wc-height,56px);-webkit-app-region:no-drag;user-select:none;align-items:stretch;display:flex}#ytdc-window-controls.ytdc-wc-fixed{z-index:2147483000;position:fixed;top:0;right:0}#ytdc-window-controls.ytdc-wc-fixed:before{content:\"\";background:#0000001a;align-self:center;width:1px;height:16px;margin-right:8px}html[dark] #ytdc-window-controls.ytdc-wc-fixed:before{background:#ffffff1a}.ytdc-wc-btn{width:46px;height:100%;color:var(--ytdc-wc-fg,#0f0f0f);cursor:default;-webkit-app-region:no-drag;background:0 0;border:0;border-radius:0;outline:none;justify-content:center;align-items:center;margin:0;padding:0;font-family:Segoe Fluent Icons,Segoe MDL2 Assets;font-size:10px;line-height:1;display:flex}html[dark] .ytdc-wc-btn{--ytdc-wc-fg:#f1f1f1}.ytdc-wc-btn svg{width:16px;height:16px}.ytdc-wc-btn:hover{background:#0000000f}html[dark] .ytdc-wc-btn:hover{background:#ffffff14}.ytdc-wc-btn.ytdc-wc-close:hover{color:#fff;background:#c42b1c}.ytdc-wc-btn:active{opacity:.8}";
// src/render/shared/css/browser.css?inline
var browser_default = "#ytdc-browser-header{--ytdc-bg:#f8f8f8;--ytdc-fg:#0f0f0f;--ytdc-line:#0000000f;--ytdc-hover:#0000000d;--ytdc-wc-height:48px;box-sizing:border-box;background:var(--ytdc-bg);height:48px;color:var(--ytdc-fg);border-bottom:1px solid var(--ytdc-line);z-index:1;user-select:none;-webkit-app-region:drag;align-items:center;padding:0 12px;font-family:Roboto,Arial,-apple-system,BlinkMacSystemFont,PingFang SC,Microsoft YaHei,sans-serif;font-size:14px;display:flex;position:fixed;top:0;left:0;right:0}html[dark] #ytdc-browser-header{--ytdc-bg:#1a1a1a;--ytdc-fg:#f1f1f1;--ytdc-line:#ffffff0f;--ytdc-hover:#ffffff1a}html.ytdc-mac #ytdc-browser-header{padding-left:max(calc(12px + var(--ytdc-tl-width,52px) + 8px), calc((12px + var(--ytdc-tl-width,52px) + 8px) / var(--ytdc-zoom,1)))}html.ytdc-win #ytdc-browser-header{padding-right:0}.ytdc-bh-left,.ytdc-bh-right{z-index:1;flex:none;align-items:center;display:flex;position:relative}.ytdc-bh-right{margin-left:auto}.ytdc-bh-title{max-width:calc(100% - 2 * var(--ytdc-title-side,220px));text-align:center;white-space:nowrap;text-overflow:ellipsis;pointer-events:none;margin:0 auto;font-size:14px;font-weight:500;position:absolute;left:0;right:0;overflow:hidden}.ytdc-bh-btn{width:36px;height:36px;color:inherit;cursor:pointer;-webkit-app-region:no-drag;background:0 0;border:0;border-radius:4px;justify-content:center;align-items:center;margin:0 0 0 10px;padding:0;display:inline-flex}.ytdc-bh-home{background:var(--ytdc-hover);height:34px;color:inherit;font:inherit;cursor:pointer;-webkit-app-region:no-drag;border:0;border-radius:4px;align-items:center;gap:8px;padding:0 14px;font-size:14px;display:inline-flex}.ytdc-bh-home svg{width:22px;height:22px}.ytdc-bh-home:hover{filter:brightness(.95)}html[dark] .ytdc-bh-home:hover{filter:brightness(1.3)}.ytdc-bh-home:focus-visible{box-shadow:none;outline:none}#ytdc-browser-header .ytdc-bh-close{margin-left:4px;display:none}html.ytdc-browser-embedded #ytdc-browser-header .ytdc-bh-close{display:inline-flex}.ytdc-bh-btn svg{width:22px;height:22px;transition:transform .15s}.ytdc-bh-btn:hover{background:var(--ytdc-hover)}.ytdc-bh-nav{margin-left:4px}.ytdc-bh-btn:disabled{opacity:.35;cursor:default}.ytdc-bh-btn.ytdc-loading svg{animation:.9s linear infinite ytdc-spin}@keyframes ytdc-spin{to{transform:rotate(360deg)}}.ytdc-bh-btn:focus-visible{box-shadow:none;outline:none}.ytdc-bh-sep{background:var(--ytdc-line);width:1px;height:16px;margin-left:20px}#ytdc-browser-header #ytdc-window-controls{height:48px}";
// src/render/shared/css/zoom-tip.css?inline
var zoom_tip_default = "#ytdc-zoom-tip{z-index:2147483100;box-sizing:border-box;color:#fff;white-space:nowrap;text-overflow:ellipsis;pointer-events:none;opacity:0;-webkit-app-region:no-drag;background:#000000d1;border-radius:8px;max-width:calc(100vw - 48px);padding:8px 16px;font-family:Roboto,Arial,-apple-system,BlinkMacSystemFont,PingFang SC,Microsoft YaHei,sans-serif;font-size:13px;line-height:1.4;transition:opacity .15s,transform .15s;position:fixed;bottom:40px;left:50%;overflow:hidden;transform:translate(-50%,8px)}#ytdc-zoom-tip.ytdc-zoom-tip-visible{opacity:1;transform:translate(-50%)}html.ytdc-browser-shell #ytdc-zoom-tip{top:9px;bottom:auto}html.ytdc-mini #ytdc-zoom-tip,html.ytdc-float #ytdc-zoom-tip{display:none!important}";
// src/render/shared/zoom.ts
/**
* 维护 `<html>` 上的 `--ytdc-zoom`（缩放系数）：macOS 交通灯按 DIP 定位、页面 header 按 CSS 缩放，
* 缩小时 header 里的预留空间要按 DIP 下限保留（docs 17.7）。首页用启动参数，之后跟随主进程推送。
*/
function initZoom() {
	const apply = (percent) => {
		const value = Number.isFinite(percent) && percent > 0 ? percent / 100 : 1;
		whenRoot(() => document.documentElement.style.setProperty("--ytdc-zoom", String(value)));
	};
	apply(jsb.platform.zoom);
	jsb.on("zoom:changed", apply);
}
// src/render/shared/zoom-tip.ts
var DURATION = 1500;
/**
* 快捷键调整缩放后的轻提示（docs 17.7）：窗口下方居中，连续按键时替换文案并重新计时，不叠加多条。
* 主界面和播放页都挂载，提示显示在按下快捷键的页面上。
*/
function initZoomTip() {
	const el = h("div", {
		id: "ytdc-zoom-tip",
		role: "status",
		"aria-live": "polite"
	});
	let timer = 0;
	const show = (tip) => {
		el.textContent = tip.limit === "max" ? t("zoomTipMax") : tip.limit === "min" ? t("zoomTipMin") : tip.scale === 100 ? t("zoomTipDefault") : t("zoomTip", { scale: tip.scale });
		el.classList.add("ytdc-zoom-tip-visible");
		window.clearTimeout(timer);
		timer = window.setTimeout(() => el.classList.remove("ytdc-zoom-tip-visible"), DURATION);
	};
	jsb.on("zoom:tip", show);
	whenRoot(() => (document.body ?? document.documentElement).append(el));
}
// src/render/browser/index.ts
var TITLE_GAP = 80;
/**
* 内置浏览器壳页面（docs 17.8）：只负责 48px header。
* 网页内容在单独的 WebContentsView 里，不加载这个 preload。
*/
function startBrowserPage() {
	const platform = jsb.platform;
	jsb.insertCSS(browser_default);
	jsb.insertCSS(zoom_tip_default);
	jsb.insertCSS(platform.css);
	if (platform.hasWindowControls) jsb.insertCSS(controls_default);
	const applyTheme = (theme) => {
		whenRoot(() => document.documentElement.toggleAttribute("dark", theme === "dark"));
	};
	whenRoot(() => {
		document.documentElement.classList.add(platform.isMacUi ? "ytdc-mac" : "ytdc-win");
		document.documentElement.classList.add("ytdc-browser-shell");
	});
	applyTheme(platform.theme);
	initZoom();
	initZoomTip();
	const home = h("button", {
		class: "ytdc-bh-home",
		type: "button",
		title: t("backToMain"),
		"aria-label": t("backToMain")
	}, icon(ICONS.home, 22), t("backToMain"));
	const close = iconButton({
		cls: "ytdc-bh-btn ytdc-bh-close",
		title: t("closeCurrentPage"),
		path: ICONS.close
	});
	const back = iconButton({
		cls: "ytdc-bh-btn ytdc-bh-nav",
		title: t("back"),
		path: ICONS.back
	});
	const forward = iconButton({
		cls: "ytdc-bh-btn ytdc-bh-nav",
		title: t("forward"),
		path: ICONS.forward
	});
	const reload = iconButton({
		cls: "ytdc-bh-btn ytdc-bh-nav",
		title: t("reload"),
		path: ICONS.reload
	});
	const external = iconButton({
		cls: "ytdc-bh-btn",
		title: t("openInDefaultBrowser"),
		path: ICONS.openInBrowser
	});
	const settings = iconButton({
		cls: "ytdc-bh-btn",
		title: t("clientSettings"),
		path: ICONS.settings
	});
	const title = h("div", { class: "ytdc-bh-title" });
	const left = h("div", { class: "ytdc-bh-left" }, home, close, back, forward, reload);
	const right = h("div", { class: "ytdc-bh-right" }, external, settings);
	if (platform.hasWindowControls) right.append(h("div", { class: "ytdc-bh-sep" }), buildWindowControls("inline"));
	const header = h("div", { id: "ytdc-browser-header" }, left, title, right);
	const bind = (el, fn) => {
		el.addEventListener("click", (e) => {
			e.stopPropagation();
			fn();
		});
	};
	bind(home, () => jsb.send("browser:go-main"));
	bind(close, () => jsb.send("browser:close"));
	bind(back, () => jsb.send("browser:back"));
	bind(forward, () => jsb.send("browser:forward"));
	bind(reload, () => jsb.send("browser:reload"));
	bind(external, () => jsb.send("browser:open-external"));
	bind(settings, () => jsb.send("browser:open-settings"));
	header.addEventListener("dblclick", (e) => {
		if (!platform.isMacUi) return;
		if (e.target.closest("button, #ytdc-window-controls")) return;
		jsb.send("window:titlebar-dblclick");
	});
	const layoutTitle = () => {
		const w = header.clientWidth;
		const leftEnd = left.offsetLeft + left.offsetWidth;
		const rightStart = right.offsetLeft;
		const side = Math.max(leftEnd, w - rightStart) + TITLE_GAP;
		header.style.setProperty("--ytdc-title-side", `${Math.min(side, w / 2)}px`);
	};
	new ResizeObserver(layoutTitle).observe(header);
	const applyState = (s) => {
		back.disabled = !s.canGoBack;
		forward.disabled = !s.canGoForward;
		reload.classList.toggle("ytdc-loading", s.loading);
		const text = s.title || s.url;
		title.textContent = text;
		title.title = text;
		document.documentElement.classList.toggle("ytdc-browser-embedded", s.embedded);
		requestAnimationFrame(layoutTitle);
	};
	jsb.on("browser:state", applyState);
	jsb.on("browser:theme", applyTheme);
	whenRoot(() => {
		(document.body ?? document.documentElement).append(header);
		layoutTitle();
	});
}
// src/shared/ipc.ts
/** preload 通过 additionalArguments 拿到的启动参数前缀 */
var ARG_PLATFORM = "--ytdc-platform=";
/** macOS 交通灯三个按钮的总宽（pt） */
var ARG_TL_WIDTH = "--ytdc-tl-width=";
/** 窗口创建时的主题，本地页面（启动页、网络错误提示页）按它取色 */
var ARG_THEME = "--ytdc-theme=";
/** preload 在页面加载时同步读取当前客户端语言（刷新即可切换语言） */
var LANGUAGE_CHANNEL = "app:language";
/** preload 在页面加载时同步读取当前窗口缩放比例；完整导航后窗口的 additionalArguments 是旧值，不能用来初始化 */
var ZOOM_CHANNEL = "app:zoom";
// src/preload/jsb.ts
/** 平台参数由主进程通过 additionalArguments 传入（开发时可在 mac 上预览 Windows 布局） */
function readPlatform() {
	const v = process.argv.find((a) => a.startsWith(ARG_PLATFORM))?.slice(ARG_PLATFORM.length);
	const name = v === "darwin" || v === "win32" || v === "linux" ? v : process.platform === "darwin" ? "darwin" : process.platform === "win32" ? "win32" : "linux";
	const tl = Number(process.argv.find((a) => a.startsWith(ARG_TL_WIDTH))?.slice(ARG_TL_WIDTH.length));
	const trafficLightWidth = Number.isFinite(tl) && tl > 0 && tl < 200 ? tl : 52;
	const themeArg = process.argv.find((a) => a.startsWith(ARG_THEME))?.slice(ARG_THEME.length);
	const prefersDark = typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-color-scheme: dark)").matches;
	const theme = themeArg === "dark" || themeArg === "light" ? themeArg : prefersDark ? "dark" : "light";
	let language = "zh";
	try {
		const value = electron.ipcRenderer.sendSync(LANGUAGE_CHANNEL);
		if (isLanguage(value)) language = value;
	} catch {}
	let zoom = 100;
	try {
		const value = Number(electron.ipcRenderer.sendSync(ZOOM_CHANNEL));
		if (Number.isFinite(value) && value >= 50 && value <= 200) zoom = value;
	} catch {}
	return {
		name,
		isMacUi: name === "darwin",
		hasWindowControls: name !== "darwin",
		trafficLightWidth,
		theme,
		language,
		zoom,
		css: `html.ytdc-mac { --ytdc-tl-width: ${trafficLightWidth}px; }`
	};
}
/**
* preload 的全部职责：创建 IPC jsb 对象，交给 src/render 的页面代码使用。
* 页面上的改动、YouTube 适配和设置 UI 都在 render 目录，不放在 preload。
*/
function createJsb(role) {
	function send(channel, ...payload) {
		electron.ipcRenderer.send(channel, ...payload);
	}
	function invoke(channel, ...args) {
		return electron.ipcRenderer.invoke(channel, ...args);
	}
	function on(channel, fn) {
		const listener = (_e, payload) => {
			try {
				fn(payload);
			} catch (e) {
				electron.ipcRenderer.send("app:log", {
					level: "error",
					message: `${channel} handler failed: ${e?.message}`
				});
			}
		};
		electron.ipcRenderer.on(channel, listener);
		return () => electron.ipcRenderer.off(channel, listener);
	}
	return {
		role,
		platform: readPlatform(),
		send,
		invoke,
		on,
		log(level, message) {
			electron.ipcRenderer.send("app:log", {
				level,
				message
			});
		},
		insertCSS(css) {
			electron.webFrame.insertCSS(css);
		},
		executeInMainWorld(script) {
			return electron.contextBridge.executeInMainWorld(script);
		}
	};
}
// src/preload/browser.ts
/**
* 内置浏览器壳页面 preload（docs 17.8）：创建 IPC jsb 对象，header 在 src/render/browser。
* 网页内容视图不加载这个 preload。
*/
installJsb(createJsb("browser"));
startBrowserPage();
