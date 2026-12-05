let electron = require("electron");
// src/shared/urls.ts
var YOUTUBE_ORIGIN = "https://www.youtube.com";
var YOUTUBE_HOME = "https://www.youtube.com/";
var YT_HOSTS = /* @__PURE__ */ new Set([
	"www.youtube.com",
	"youtube.com",
	"m.youtube.com"
]);
var SHORT_HOSTS = /* @__PURE__ */ new Set(["youtu.be", "www.youtu.be"]);
/** 登录流程会经过的域名。accounts.google.<国家域名> 也算。 */
var LOGIN_HOST_RE = /^(accounts\.google\.[a-z.]+|accounts\.youtube\.com|consent\.youtube\.com|consent\.google\.[a-z.]+)$/;
var VIDEO_ID_RE = /^[\w-]{6,20}$/;
/** 视频页需要保留的查询参数 */
var KEEP_PARAMS = [
	"list",
	"index",
	"t",
	"start",
	"pp"
];
/**
* 站内只做客户端跳转（meta refresh + `location.href`）到站外的页面（按路径第一段），按站外地址处理。
* 例：左侧导航底部的"广告"（`/ads/`）返回 200 的空白页，再由脚本跳到 business.google.com。
* 服务器端没有重定向，`will-redirect` 拦不到；如果按站内页面放行，主窗口会先提交这个空白文档，
* 之后的站外跳转虽然被拦下交给内置浏览器，主窗口却停在空白页上（关闭浏览器页后看到黑屏，docs 17.8）。
*/
var EXTERNAL_STUB_SEGMENTS = /* @__PURE__ */ new Set(["ads"]);
/** Shorts 播放地址（/shorts/<id>）。Shorts 默认留在主窗口，不自动交给播放页（7.14）。 */
function isShortsUrl(raw) {
	try {
		const u = new URL(raw);
		if (!YT_HOSTS.has(u.hostname.toLowerCase())) return false;
		const seg = u.pathname.split("/").filter(Boolean);
		return seg[0] === "shorts" && !!seg[1] && VIDEO_ID_RE.test(seg[1]);
	} catch {
		return false;
	}
}
function isYouTubeHost(host) {
	return YT_HOSTS.has(host.toLowerCase());
}
function buildWatch(id, src) {
	const out = new URLSearchParams();
	out.set("v", id);
	for (const k of KEEP_PARAMS) {
		const v = src.get(k);
		if (v) out.set(k, v);
	}
	return `${YOUTUBE_ORIGIN}/watch?${out.toString()}`;
}
function classify$1(raw) {
	let u;
	try {
		u = new URL(raw);
	} catch {
		return {
			kind: "invalid",
			url: raw
		};
	}
	if (u.href === "about:blank") return {
		kind: "blank",
		url: u.href
	};
	if (u.protocol === "mailto:") return {
		kind: "external",
		url: u.href
	};
	if (u.protocol !== "https:" && u.protocol !== "http:") return {
		kind: "invalid",
		url: u.href
	};
	const host = u.hostname.toLowerCase();
	if (SHORT_HOSTS.has(host)) {
		const id = u.pathname.slice(1).split("/")[0] ?? "";
		if (VIDEO_ID_RE.test(id)) return {
			kind: "video",
			url: buildWatch(id, u.searchParams)
		};
		return {
			kind: "site",
			url: YOUTUBE_HOME
		};
	}
	if (LOGIN_HOST_RE.test(host)) return {
		kind: "login",
		url: u.href
	};
	if (!YT_HOSTS.has(host)) return {
		kind: "external",
		url: u.href
	};
	const path = u.pathname;
	const seg = path.split("/").filter(Boolean);
	if (seg[0] && EXTERNAL_STUB_SEGMENTS.has(seg[0].toLowerCase())) return {
		kind: "external",
		url: u.href
	};
	if (path === "/watch") {
		const id = u.searchParams.get("v");
		if (id && VIDEO_ID_RE.test(id)) return {
			kind: "video",
			url: buildWatch(id, u.searchParams)
		};
		const list = u.searchParams.get("list");
		if (list && /^[\w-]{2,64}$/.test(list)) return {
			kind: "video",
			url: `${YOUTUBE_ORIGIN}/watch?list=${encodeURIComponent(list)}`
		};
	}
	if ((seg[0] === "shorts" || seg[0] === "live") && seg[1] && VIDEO_ID_RE.test(seg[1])) return {
		kind: "video",
		url: `${YOUTUBE_ORIGIN}/${seg[0]}/${seg[1]}${u.search}`
	};
	if (seg[0] === "embed" && seg[1] && VIDEO_ID_RE.test(seg[1])) return {
		kind: "video",
		url: buildWatch(seg[1], u.searchParams)
	};
	return {
		kind: "site",
		url: `${YOUTUBE_ORIGIN}${path}${u.search}${u.hash}`
	};
}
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
function onReady(fn) {
	if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", fn, { once: true });
	else fn();
}
/** 焦点在输入框、文本域、contenteditable（评论框）时不处理快捷键 */
function isEditable(target) {
	const el = target;
	if (!el || !(el instanceof HTMLElement)) return false;
	if (el.isContentEditable) return true;
	const tag = el.tagName;
	return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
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
/** 切换 <html> 上的类名，<html> 还没有时等它出现 */
function htmlClass(name, on) {
	whenRoot(() => document.documentElement.classList.toggle(name, on));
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
var logged = /* @__PURE__ */ new Set();
/** 选择器找不到节点等问题写到主进程日志（docs 13.6），同一条消息只发一次。不要传入账号信息。 */
function logToMain(level, message) {
	if (logged.has(message)) return;
	logged.add(message);
	if (level === "error") console.error("[ytdc]", message);
	else console.warn("[ytdc]", message);
	jsb.log(level, message);
}
// src/render/shared/main-world-hook.ts
/**
* 主世界 hook（docs 7.8 第一层）：隔离世界读不到 yt-navigate 的 detail，监听装在主世界。
* 主窗口拦截视频跳转，播放页拦截非视频跳转；拦截后用 postMessage 把地址交给隔离世界。
* 必须在 YouTube 脚本执行前安装，所以在 preload 顶层调用。
*/
function installNavHook(token, role) {
	jsb.executeInMainWorld({
		func: (token, role) => {
			document.addEventListener("yt-navigate", (e) => {
				const ep = e.detail?.endpoint;
				const url = ep?.commandMetadata?.webCommandMetadata?.url;
				if (!url || typeof url !== "string") return;
				const isVideo = !!(ep.watchEndpoint || ep.reelWatchEndpoint) && /^\/(watch\b|shorts\/|live\/)/.test(url);
				const isShorts = /^\/shorts\//.test(url);
				if (role === "main" ? !isVideo || isShorts : isVideo || !url.startsWith("/")) return;
				e.stopImmediatePropagation();
				e.preventDefault();
				window.postMessage({
					__ytdc: token,
					type: "nav",
					url,
					isVideo
				}, location.origin);
			}, true);
		},
		args: [token, role]
	});
}
/** 隔离世界接收 hook 消息：校验来源和 token */
function onHookMessage(token, fn) {
	window.addEventListener("message", (e) => {
		if (e.source !== window || e.origin !== location.origin) return;
		const d = e.data;
		if (!d || d.__ytdc !== token || d.type !== "nav" || typeof d.url !== "string") return;
		fn(d);
	});
}
function randomToken() {
	const a = /* @__PURE__ */ new Uint8Array(16);
	crypto.getRandomValues(a);
	return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
}
/** hook 给的是站内相对地址，补成绝对地址 */
function absUrl(url) {
	try {
		return new URL(url, location.origin).toString();
	} catch {
		return "";
	}
}
// src/render/shared/theme.ts
function currentTheme() {
	return document.documentElement.hasAttribute("dark") ? "dark" : "light";
}
/**
* YouTube 暗色主题由 html[dark] 表示（docs 3 第 12 条）。变化时回调，并通知主进程更新窗口背景色。
*/
function watchTheme(fn) {
	let last = null;
	const check = () => {
		if (!document.documentElement) return;
		const t = currentTheme();
		if (t === last) return;
		last = t;
		fn(t);
		jsb.send("app:theme", t);
	};
	new MutationObserver(check).observe(document.documentElement, {
		attributes: true,
		attributeFilter: ["dark"]
	});
	check();
}
var en_default = {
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
};
var zh_default = {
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
};
// src/shared/i18n/index.ts
var LANGUAGES = [{
	id: "zh",
	labelKey: "languageChinese",
	accept: "zh-CN,zh;q=0.9,en;q=0.8",
	hl: "zh-CN"
}, {
	id: "en",
	labelKey: "languageEnglish",
	accept: "en-US,en;q=0.9",
	hl: "en"
}];
var MESSAGES = {
	zh: zh_default,
	en: en_default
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
// src/render/shared/css/fixed-buttons.css?inline
var fixed_buttons_default = "#ytdc-fixed-buttons{z-index:2147482000;pointer-events:none;-webkit-app-region:no-drag;width:0;height:0;position:fixed;bottom:24px;right:24px}.ytdc-fixed-btn{box-sizing:border-box;color:#0f0f0f;cursor:pointer;pointer-events:auto;-webkit-app-region:no-drag;background:#fff;border:0;border-radius:50%;justify-content:center;align-items:center;width:44px;height:44px;margin:0;padding:0;transition:background-color .15s;display:inline-flex;position:absolute;right:0;box-shadow:0 2px 10px #0000002e}.ytdc-fixed-btn[hidden]{display:none}html[dark] .ytdc-fixed-btn{color:#f1f1f1;background:#272727}.ytdc-fixed-btn:hover{background:#f2f2f2}html[dark] .ytdc-fixed-btn:hover{background:#3f3f3f}.ytdc-fixed-btn:active{transform:scale(.97)}.ytdc-fixed-btn:focus-visible{outline:none}.ytdc-fixed-btn svg{pointer-events:none;flex:none;width:20px;height:20px}.ytdc-fixed-to-top{bottom:0}";
// src/render/shared/css/main.css?inline
var main_default = "html{--ytdc-masthead-pad:8px;--ytd-toolbar-height:calc(56px + var(--ytdc-masthead-pad))!important}ytd-masthead{-webkit-app-region:drag;padding-top:var(--ytdc-masthead-pad)!important}ytd-masthead,ytd-masthead.shell{background-color:var(--yt-spec-base-background,#fff)!important}html[dark] ytd-masthead,html[dark] ytd-masthead.shell{background-color:var(--yt-spec-base-background,#0f0f0f)!important}html.ytdc-mac{--ytdc-tl-space:max(calc(var(--ytdc-tl-width,52px) + 16px), calc((var(--ytdc-tl-width,52px) + 16px) / var(--ytdc-zoom,1)))}html.ytdc-mac ytd-masthead #start{padding-left:var(--ytdc-tl-space)!important}html.ytdc-mac tp-yt-app-drawer#guide #header{padding-left:calc(16px + var(--ytdc-tl-space))!important}html.ytdc-mac tp-yt-app-drawer#guide:not([persistent]){--app-drawer-width:calc(240px + var(--ytdc-tl-space))!important}html.ytdc-mac tp-yt-app-drawer#guide:not([persistent]) #contentContainer{width:calc(240px + var(--ytdc-tl-space))!important}html.ytdc-mac tp-yt-app-drawer#guide:not([persistent]) ytd-guide-renderer#guide-renderer{width:100%!important}html.ytdc-mac.ytdc-fullscreen ytd-masthead #start{padding-left:0!important}html.ytdc-mac.ytdc-fullscreen tp-yt-app-drawer#guide #header{padding-left:16px!important}html.ytdc-win{--ytdc-wc-space:147px}html.ytdc-win ytd-masthead #container{padding-right:calc(16px + var(--ytdc-wc-space))!important}ytd-masthead #container{-webkit-app-region:drag}ytd-masthead #guide-button,ytd-masthead #back-button,ytd-masthead #center>:not(yt-searchbox),ytd-masthead #buttons>*,ytd-masthead yt-icon-button,ytd-masthead ytd-button-renderer,ytd-masthead ytd-topbar-menu-button-renderer,ytd-masthead button,ytd-masthead a,ytd-masthead input,tp-yt-app-drawer#guide,ytd-popup-container,tp-yt-iron-dropdown,tp-yt-paper-dialog,#ytdc-nav,#ytdc-window-controls{-webkit-app-region:no-drag}ytd-masthead a,ytd-masthead img,ytd-masthead #logo,ytd-masthead #logo *{-webkit-user-drag:none}ytd-masthead #logo,ytd-masthead #logo a,ytd-masthead #logo *{-webkit-app-region:drag}ytd-masthead yt-searchbox .ytSearchboxComponentInputBox,ytd-masthead yt-searchbox .ytSearchboxComponentInputBox *,ytd-masthead yt-searchbox .ytSearchboxComponentSearchButton,ytd-masthead yt-searchbox button,ytd-masthead yt-searchbox input,ytd-masthead yt-searchbox form,ytd-masthead yt-searchbox .ytSearchboxComponentSuggestionsContainer,ytd-masthead yt-searchbox .ytSearchboxComponentSuggestionsContainer *{-webkit-app-region:no-drag}html.ytdc-modal-open :not(#ytdc-window-controls):not(#ytdc-window-controls *){-webkit-app-region:no-drag!important}html.ytdc-modal-open,html.ytdc-modal-open body{overflow:hidden!important}html.ytdc-main-covered *{-webkit-app-region:no-drag!important}html.ytdc-mac ytd-masthead.shell{padding-left:var(--ytdc-tl-space)!important}html.ytdc-mac.ytdc-fullscreen ytd-masthead.shell{padding-left:0!important}html.ytdc-win ytd-masthead.shell{padding-right:var(--ytdc-wc-space)!important}html{--ytdc-header-start:0px}html.ytdc-mac{--ytdc-header-start:var(--ytdc-tl-space)}html.ytdc-mac.ytdc-fullscreen{--ytdc-header-start:0px}#ytdc-header{height:calc(56px + var(--ytdc-masthead-pad));padding-top:var(--ytdc-masthead-pad);box-sizing:border-box;padding-left:calc(16px + var(--ytdc-header-start) + 40px + 129px);z-index:2147482000;-webkit-app-region:drag;align-items:center;display:flex;position:fixed;top:0;left:0;right:0}#ytdc-header.ytdc-header-overlay{pointer-events:none;-webkit-app-region:no-drag}#ytdc-header.ytdc-header-overlay #ytdc-nav{pointer-events:auto}ytd-masthead.shell{-webkit-app-region:drag}#ytdc-nav{flex:none;align-items:center;gap:4px;margin-left:12px;display:flex}.ytdc-nav-btn{color:#0f0f0f;cursor:pointer;-webkit-app-region:no-drag;background:0 0;border:0;border-radius:50%;outline:none;justify-content:center;align-items:center;width:40px;height:40px;margin:0;padding:8px;display:inline-flex}html[dark] .ytdc-nav-btn{color:#f1f1f1}.ytdc-nav-btn:hover:not(:disabled),.ytdc-nav-btn.ytdc-pressed{background:#0000001a}html[dark] .ytdc-nav-btn:hover:not(:disabled),html[dark] .ytdc-nav-btn.ytdc-pressed{background:#ffffff1a}.ytdc-nav-btn:disabled{opacity:.3;cursor:default}.ytdc-nav-btn svg{pointer-events:none;width:24px;height:24px}.ytdc-nav-btn.ytdc-loading svg{animation:.9s linear infinite ytdc-spin}@keyframes ytdc-spin{to{transform:rotate(360deg)}}ytd-video-preview,#video-preview,ytd-miniplayer{display:none!important}#ytdc-loading{z-index:2147481000;pointer-events:none;justify-content:center;align-items:center;display:flex;position:fixed;inset:0}.ytdc-loading-img{user-select:none;-webkit-user-drag:none;transform-origin:50%;width:220px;height:auto;animation:1.6s ease-in-out infinite ytdc-loading-pulse}@keyframes ytdc-loading-pulse{0%,to{opacity:1;transform:scale(1)}50%{opacity:.55;transform:scale(.9)}}@media (prefers-reduced-motion:reduce){.ytdc-loading-img{animation:none}}html.ytdc-main-covered #ytdc-fixed-buttons,html.ytdc-modal-open #ytdc-fixed-buttons{display:none!important}.ytdc-fixed-player{bottom:54px}.ytdc-playing{pointer-events:none;justify-content:center;align-items:flex-end;gap:3px;width:20px;height:18px;display:flex}.ytdc-playing i{transform-origin:50% 100%;background:currentColor;border-radius:1.5px;width:3px;height:100%;animation:.9s ease-in-out infinite ytdc-equalizer;display:block}.ytdc-playing i:first-child{animation-delay:-.6s}.ytdc-playing i:nth-child(2){animation-delay:-.3s}.ytdc-playing i:nth-child(3){animation-delay:-.9s}@keyframes ytdc-equalizer{0%,to{transform:scaleY(.35)}50%{transform:scaleY(1)}}@media (prefers-reduced-motion:reduce){.ytdc-playing i{animation:none;transform:scaleY(.7)}}#ytdc-shorts-open{top:calc(56px + var(--ytdc-masthead-pad) + 10px);z-index:2147482000;color:#0f0f0f;height:36px;font:inherit;cursor:pointer;-webkit-app-region:no-drag;background:#fff;border:1px solid #0000001f;border-radius:18px;outline:none;align-items:center;gap:7px;padding:0 14px;font-size:13px;font-weight:550;line-height:1;display:inline-flex;position:fixed;right:24px;box-shadow:0 2px 8px #0000001f}#ytdc-shorts-open[hidden]{display:none}#ytdc-shorts-open:hover{background:#f2f2f2}#ytdc-shorts-open:active{transform:scale(.98)}#ytdc-shorts-open svg{flex:none;width:16px;height:16px}html[dark] #ytdc-shorts-open{color:#f1f1f1;background:#272727;border-color:#ffffff29;box-shadow:0 2px 10px #0006}html[dark] #ytdc-shorts-open:hover{background:#3f3f3f}";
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
// src/render/main/fixed-buttons.ts
/** 页面下滑超过这个距离后显示"回到顶部"（与参考项目一致） */
var TO_TOP_THRESHOLD = 100;
/**
* 主界面右下角的悬浮按钮（docs 7.10）：
* - "打开播放页"：播放页打开时显示，播放中的动态图标（音量条动画），点击把播放页显示到前面；
*   位置固定在"回到顶部"按钮上方，回到顶部隐藏时也不下移；
* - "回到顶部"：页面下滑超过 100px 时显示。
*
* preload 顶层调用。状态监听先注册，按钮节点等 `<html>` 出现后再挂上（7.2 第 4 步）。
*/
function initFixedButtons() {
	const equalizer = h("span", {
		class: "ytdc-playing",
		"aria-hidden": "true"
	}, h("i"), h("i"), h("i"));
	const playerBtn = h("button", {
		class: "ytdc-fixed-btn ytdc-fixed-player",
		type: "button",
		title: t("openPlayerPageShortcut"),
		"aria-label": t("openPlayerPage"),
		hidden: true
	}, equalizer);
	const toTopBtn = h("button", {
		class: "ytdc-fixed-btn ytdc-fixed-to-top",
		type: "button",
		title: t("backToTop"),
		"aria-label": t("backToTop"),
		hidden: true
	}, icon(ICONS.arrowUp, 20));
	const box = h("div", { id: "ytdc-fixed-buttons" }, playerBtn, toTopBtn);
	let mainState = { opened: false };
	const applyMainState = (s) => {
		mainState = s;
		playerBtn.hidden = !s.opened;
	};
	const updateToTop = () => {
		const top = window.scrollY || document.scrollingElement?.scrollTop || 0;
		toTopBtn.hidden = top <= TO_TOP_THRESHOLD;
	};
	playerBtn.addEventListener("click", (e) => {
		e.stopPropagation();
		jsb.send("player:open-page");
	});
	toTopBtn.addEventListener("click", (e) => {
		e.stopPropagation();
		window.scrollTo({
			top: 0,
			behavior: "smooth"
		});
	});
	for (const btn of [playerBtn, toTopBtn]) btn.addEventListener("keydown", (e) => e.stopPropagation());
	jsb.on("player:main-state", applyMainState);
	whenRoot(() => {
		(document.body ?? document.documentElement).append(box);
		applyMainState(mainState);
		window.addEventListener("scroll", updateToTop, {
			passive: true,
			capture: true
		});
		document.addEventListener("yt-navigate-finish", updateToTop);
		updateToTop();
	});
}
// src/render/shared/selectors.ts
/** YouTube 选择器集中定义（docs 附录 A）。YouTube 改版时只改这里。 */
var SEL = {
	mastheadContainer: "#masthead-container",
	masthead: "ytd-masthead",
	mastheadStart: "ytd-masthead #start",
	logo: "ytd-masthead #start #logo",
	guideButton: "ytd-masthead #guide-button",
	drawer: "tp-yt-app-drawer#guide",
	pageManager: "ytd-page-manager#page-manager",
	watchFlexy: "ytd-watch-flexy",
	/** 播放器：普通播放页 / Shorts（docs 8.6，M0 确认） */
	player: "#movie_player",
	shortsPlayer: "#shorts-player",
	playerVideo: "#movie_player video",
	shortsVideo: "#shorts-player video",
	watchTitle: "ytd-watch-metadata h1",
	channelTrailer: "ytd-channel-video-player-renderer"
};
// src/render/main/masthead.ts
var NAV_BUTTONS = [
	{
		id: "back",
		title: "back",
		path: ICONS.back
	},
	{
		id: "forward",
		title: "forward",
		path: ICONS.forward
	},
	{
		id: "reload",
		title: "reload",
		path: ICONS.reload
	},
	{
		id: "settings",
		title: "clientSettings",
		path: ICONS.settings
	},
	{
		id: "theme",
		title: "switchToDarkTheme",
		path: ICONS.moon
	}
];
/**
* 后退、前进、刷新、设置四个按钮（docs 7.5）。
*
* preload 顶层创建，`<html>` 一出现就放进浮动 header（#ytdc-header，位置与正式 header 里的按钮组相同），
* 页面加载中、本地页面（启动页、网络错误提示页）、没有 masthead 的页面上按钮也一直可用。
* dock 为 true 时（YouTube 页面）等 logo 出现后挪进 masthead，YouTube 重新渲染 masthead 后重挂载（docs 7.2 第 4、5 步）。
*/
function initNav(opts) {
	const buttons = /* @__PURE__ */ new Map();
	const nav = h("div", {
		id: "ytdc-nav",
		role: "toolbar",
		"aria-label": t("clientNavigation")
	});
	for (const def of NAV_BUTTONS) {
		const btn = iconButton({
			cls: "ytdc-nav-btn",
			title: t(def.title),
			path: def.path,
			action: def.id
		});
		btn.addEventListener("click", (e) => {
			e.stopPropagation();
			e.preventDefault();
			if (def.id === "settings") opts.onSettings();
			else if (def.id === "theme") opts.onTheme();
			else jsb.send(`nav:${def.id}`);
		});
		buttons.set(def.id, btn);
		nav.append(btn);
	}
	nav.addEventListener("dblclick", (e) => e.stopPropagation());
	let state = {
		canGoBack: false,
		canGoForward: false,
		loading: true
	};
	const applyState = () => {
		buttons.get("back").disabled = !state.canGoBack;
		buttons.get("forward").disabled = !state.canGoForward;
		buttons.get("reload").classList.toggle("ytdc-loading", state.loading);
	};
	applyState();
	jsb.on("nav:state", (s) => {
		state = s;
		applyState();
	});
	/**
	* 浮动 header：按钮组在正式 header 中的位置（main.css）。本地页面上它是 56px 拖拽区域；
	* YouTube 页面上只是覆盖层（不拦截点击、不作拖拽区域，拖拽由骨架或正式 masthead 提供），
	* 选择器失效、按钮挪不进 masthead 时也不会挡住搜索框等控件。
	*/
	const header = h("div", {
		id: "ytdc-header",
		class: opts.dock ? "ytdc-header-overlay" : void 0
	});
	let observed = null;
	const startObserver = new MutationObserver(() => ensure());
	/** logo 在就把按钮组放到 logo 之后；没有 logo 且按钮不在页面上时放回浮动 header */
	function ensure() {
		const logo = opts.dock ? document.querySelector(SEL.logo) : null;
		if (logo) {
			if (logo.nextElementSibling !== nav) logo.after(nav);
			header.remove();
			const start = logo.parentElement;
			if (start && start !== observed) {
				startObserver.disconnect();
				startObserver.observe(start, { childList: true });
				observed = start;
			}
			return true;
		}
		if (!nav.isConnected || nav.parentElement === header) {
			if (nav.parentElement !== header) header.append(nav);
			if (!header.isConnected) document.documentElement?.append(header);
		}
		return false;
	}
	whenRoot(() => ensure());
	if (opts.dock) {
		let docked = false;
		const fast = setInterval(() => {
			if (ensure()) {
				docked = true;
				clearInterval(fast);
			}
		}, 100);
		onReady(() => setTimeout(() => {
			if (docked) return;
			clearInterval(fast);
			logToMain("warn", `selector not found: ${SEL.logo}`);
		}, 15e3));
		setInterval(ensure, 2e3);
		document.addEventListener("yt-navigate-finish", () => ensure());
	}
	return {
		setSettingsPressed(pressed) {
			const btn = buttons.get("settings");
			btn.classList.toggle("ytdc-pressed", pressed);
			btn.setAttribute("aria-pressed", String(pressed));
		},
		setTheme(theme) {
			const btn = buttons.get("theme");
			const toLight = theme === "dark";
			btn.replaceChildren(icon(toLight ? ICONS.sun : ICONS.moon));
			const title = t(toLight ? "switchToLightTheme" : "switchToDarkTheme");
			btn.title = title;
			btn.setAttribute("aria-label", title);
		},
		settingsButton: () => buttons.get("settings")
	};
}
// src/render/main/media-block.ts
/**
* 主窗口不播放（docs 7.9）：悬停预览已用 CSS 隐藏；任何 <video> 开始播放就暂停（媒体事件不冒泡，
* 但捕获阶段能收到）；主进程另外把主窗口静音。频道首页预告片：点击画面时交给播放页。
*/
function initMediaBlock() {
	const pause = (e) => {
		if (location.pathname.startsWith("/shorts/")) return;
		const v = e.target;
		if (v instanceof HTMLMediaElement && !v.paused) v.pause();
	};
	document.addEventListener("play", pause, true);
	document.addEventListener("playing", pause, true);
	document.addEventListener("click", (e) => {
		const target = e.target;
		const trailer = target?.closest?.(SEL.channelTrailer);
		if (!trailer) return;
		if (!target?.closest(".html5-video-player")) return;
		const link = trailer.querySelector("a[href*=\"/watch\"]");
		const c = link ? classify$1(link.href) : null;
		if (!c || c.kind !== "video") return;
		e.preventDefault();
		e.stopPropagation();
		jsb.send("video:open", { url: c.url });
	}, true);
}
// node_modules/@vue/shared/dist/shared.esm-bundler.js
/**
* @vue/shared v3.5.47
* (c) 2018-present Yuxi (Evan) You and Vue contributors
* @license MIT
**/
// @__NO_SIDE_EFFECTS__
function makeMap(str) {
	const map = /* @__PURE__ */ Object.create(null);
	for (const key of str.split(",")) map[key] = 1;
	return (val) => val in map;
}
var EMPTY_OBJ = Object.freeze({});
var EMPTY_ARR = Object.freeze([]);
var NOOP = () => {};
var NO = () => false;
var isOn = (key) => key.charCodeAt(0) === 111 && key.charCodeAt(1) === 110 && (key.charCodeAt(2) > 122 || key.charCodeAt(2) < 97);
var isModelListener = (key) => key.startsWith("onUpdate:");
var extend = Object.assign;
var remove = (arr, el) => {
	const i = arr.indexOf(el);
	if (i > -1) arr.splice(i, 1);
};
var hasOwnProperty$1 = Object.prototype.hasOwnProperty;
var hasOwn = (val, key) => hasOwnProperty$1.call(val, key);
var isArray = Array.isArray;
var isMap = (val) => toTypeString(val) === "[object Map]";
var isSet = (val) => toTypeString(val) === "[object Set]";
var isDate = (val) => toTypeString(val) === "[object Date]";
var isFunction = (val) => typeof val === "function";
var isString = (val) => typeof val === "string";
var isSymbol = (val) => typeof val === "symbol";
var isObject = (val) => val !== null && typeof val === "object";
var isPromise = (val) => {
	return (isObject(val) || isFunction(val)) && isFunction(val.then) && isFunction(val.catch);
};
var objectToString = Object.prototype.toString;
var toTypeString = (value) => objectToString.call(value);
var toRawType = (value) => {
	return toTypeString(value).slice(8, -1);
};
var isPlainObject = (val) => toTypeString(val) === "[object Object]";
var isIntegerKey = (key) => isString(key) && key !== "NaN" && key[0] !== "-" && "" + parseInt(key, 10) === key;
var isReservedProp = /* @__PURE__ */ makeMap(",key,ref,ref_for,ref_key,onVnodeBeforeMount,onVnodeMounted,onVnodeBeforeUpdate,onVnodeUpdated,onVnodeBeforeUnmount,onVnodeUnmounted");
var isBuiltInDirective = /* @__PURE__ */ makeMap("bind,cloak,else-if,else,for,html,if,model,on,once,pre,show,slot,text,memo");
var STRING_CACHE_MAX_SIZE = 1e4;
var cacheStringFunction = (fn) => {
	let cache = /* @__PURE__ */ Object.create(null);
	let size = 0;
	return ((str) => {
		const hit = cache[str];
		if (hit !== void 0) return hit;
		if (++size > STRING_CACHE_MAX_SIZE) {
			cache = /* @__PURE__ */ Object.create(null);
			size = 1;
		}
		return cache[str] = fn(str);
	});
};
var camelizeRE = /-\w/g;
var camelize = /* @__PURE__ */ cacheStringFunction((str) => {
	return str.replace(camelizeRE, (c) => c.slice(1).toUpperCase());
});
var hyphenateRE = /\B([A-Z])/g;
var hyphenate = /* @__PURE__ */ cacheStringFunction((str) => str.replace(hyphenateRE, "-$1").toLowerCase());
var capitalize = /* @__PURE__ */ cacheStringFunction((str) => {
	return str.charAt(0).toUpperCase() + str.slice(1);
});
var toHandlerKey = /* @__PURE__ */ cacheStringFunction((str) => {
	return str ? `on${capitalize(str)}` : ``;
});
var hasChanged = (value, oldValue) => !Object.is(value, oldValue);
var invokeArrayFns = (fns, ...arg) => {
	for (let i = 0; i < fns.length; i++) fns[i](...arg);
};
var def = (obj, key, value, writable = false) => {
	Object.defineProperty(obj, key, {
		configurable: true,
		enumerable: false,
		writable,
		value
	});
};
var looseToNumber = (val) => {
	const n = parseFloat(val);
	return isNaN(n) ? val : n;
};
var _globalThis;
var getGlobalThis = () => {
	return _globalThis || (_globalThis = typeof globalThis !== "undefined" ? globalThis : typeof self !== "undefined" ? self : typeof window !== "undefined" ? window : typeof global !== "undefined" ? global : {});
};
function normalizeStyle(value) {
	if (isArray(value)) {
		const res = {};
		for (let i = 0; i < value.length; i++) {
			const item = value[i];
			const normalized = isString(item) ? parseStringStyle(item) : normalizeStyle(item);
			if (normalized) for (const key in normalized) res[key] = normalized[key];
		}
		return res;
	} else if (isString(value) || isObject(value)) return value;
}
var listDelimiterRE = /;(?![^(]*\))/g;
var propertyDelimiterRE = /:([^]+)/;
var styleCommentRE = /"(?:[^"\\]|\\[^])*"|'(?:[^'\\]|\\[^])*'|\\[^]|\/\*[^]*?\*\//g;
function parseStringStyle(cssText) {
	const ret = {};
	cssText.replace(styleCommentRE, (match) => match.startsWith("/*") ? "" : match).split(listDelimiterRE).forEach((item) => {
		if (item) {
			const tmp = item.split(propertyDelimiterRE);
			tmp.length > 1 && (ret[tmp[0].trim()] = tmp[1].trim());
		}
	});
	return ret;
}
function normalizeClass(value) {
	let res = "";
	if (isString(value)) res = value;
	else if (isArray(value)) for (let i = 0; i < value.length; i++) {
		const normalized = normalizeClass(value[i]);
		if (normalized) res += normalized + " ";
	}
	else if (isObject(value)) {
		for (const name in value) if (value[name]) res += name + " ";
	}
	return res.trim();
}
var HTML_TAGS = "html,body,base,head,link,meta,style,title,address,article,aside,footer,header,hgroup,h1,h2,h3,h4,h5,h6,nav,section,div,dd,dl,dt,figcaption,figure,picture,hr,img,li,main,ol,p,pre,ul,a,b,abbr,bdi,bdo,br,cite,code,data,dfn,em,i,kbd,mark,q,rp,rt,ruby,s,samp,small,span,strong,sub,sup,time,u,var,wbr,area,audio,map,track,video,embed,object,param,source,canvas,script,noscript,del,ins,caption,col,colgroup,table,thead,tbody,td,th,tr,button,datalist,fieldset,form,input,label,legend,meter,optgroup,option,output,progress,select,textarea,details,dialog,menu,summary,template,blockquote,iframe,tfoot";
var SVG_TAGS = "svg,animate,animateMotion,animateTransform,circle,clipPath,color-profile,defs,desc,discard,ellipse,feBlend,feColorMatrix,feComponentTransfer,feComposite,feConvolveMatrix,feDiffuseLighting,feDisplacementMap,feDistantLight,feDropShadow,feFlood,feFuncA,feFuncB,feFuncG,feFuncR,feGaussianBlur,feImage,feMerge,feMergeNode,feMorphology,feOffset,fePointLight,feSpecularLighting,feSpotLight,feTile,feTurbulence,filter,foreignObject,g,hatch,hatchpath,image,line,linearGradient,marker,mask,mesh,meshgradient,meshpatch,meshrow,metadata,mpath,path,pattern,polygon,polyline,radialGradient,rect,set,solidcolor,stop,switch,symbol,text,textPath,title,tspan,unknown,use,view";
var MATH_TAGS = "annotation,annotation-xml,maction,maligngroup,malignmark,math,menclose,merror,mfenced,mfrac,mfraction,mglyph,mi,mlabeledtr,mlongdiv,mmultiscripts,mn,mo,mover,mpadded,mphantom,mprescripts,mroot,mrow,ms,mscarries,mscarry,msgroup,msline,mspace,msqrt,msrow,mstack,mstyle,msub,msubsup,msup,mtable,mtd,mtext,mtr,munder,munderover,none,semantics";
var isHTMLTag = /* @__PURE__ */ makeMap(HTML_TAGS);
var isSVGTag = /* @__PURE__ */ makeMap(SVG_TAGS);
var isMathMLTag = /* @__PURE__ */ makeMap(MATH_TAGS);
var specialBooleanAttrs = `itemscope,allowfullscreen,disablepictureinpicture,disableremoteplayback,formnovalidate,ismap,nomodule,novalidate,playsinline,readonly`;
var isSpecialBooleanAttr = /* @__PURE__ */ makeMap(specialBooleanAttrs);
specialBooleanAttrs + "";
function includeBooleanAttr(value) {
	return !!value || value === "";
}
function looseCompareArrays(a, b, seen) {
	if (a.length !== b.length) return false;
	let equal = true;
	for (let i = 0; equal && i < a.length; i++) equal = looseEqual(a[i], b[i], seen);
	return equal;
}
function looseCompareCollections(a, b, seen) {
	if (a.size !== b.size) return false;
	const candidates = Array.from(b);
	const matched = new Uint8Array(candidates.length);
	for (const item of a) {
		let index = -1;
		for (let i = 0; i < candidates.length; i++) if (!matched[i] && looseEqual(item, candidates[i], seen)) {
			index = i;
			break;
		}
		if (index < 0) return false;
		matched[index] = 1;
	}
	return true;
}
function looseCompareObjects(a, b, seen) {
	let aValidType = isMap(a);
	let bValidType = isMap(b);
	if (aValidType || bValidType) return aValidType && bValidType ? looseCompareCollections(a, b, seen) : false;
	aValidType = isSet(a);
	bValidType = isSet(b);
	if (aValidType || bValidType) return aValidType && bValidType ? looseCompareCollections(a, b, seen) : false;
	if (Object.keys(a).length !== Object.keys(b).length) return false;
	for (const key in a) {
		const aHasKey = hasOwn(a, key);
		const bHasKey = hasOwn(b, key);
		if (aHasKey && !bHasKey || !aHasKey && bHasKey || !looseEqual(a[key], b[key], seen)) return false;
	}
	return toComparableString(a) === toComparableString(b);
}
function looseCompareNested(a, b, seen, compare) {
	if (!seen) seen = [/* @__PURE__ */ new Map(), /* @__PURE__ */ new Map()];
	const [seenA, seenB] = seen;
	if (seenA.has(a) || seenB.has(b)) return seenA.get(a) === b && seenB.get(b) === a;
	seenA.set(a, b);
	seenB.set(b, a);
	const equal = compare(a, b, seen);
	seenA.delete(a);
	seenB.delete(b);
	return equal;
}
function looseEqual(a, b, seen) {
	if (a === b) return true;
	let aValidType = isDate(a);
	let bValidType = isDate(b);
	if (aValidType || bValidType) return aValidType && bValidType ? a.getTime() === b.getTime() : false;
	aValidType = isSymbol(a);
	bValidType = isSymbol(b);
	if (aValidType || bValidType) return a === b;
	aValidType = isArray(a);
	bValidType = isArray(b);
	if (aValidType || bValidType) return aValidType && bValidType ? looseCompareNested(a, b, seen, looseCompareArrays) : false;
	aValidType = isObject(a);
	bValidType = isObject(b);
	if (aValidType || bValidType) {
		if (!aValidType || !bValidType) return false;
		return looseCompareNested(a, b, seen, looseCompareObjects);
	}
	return String(a) === String(b);
}
function toComparableString(value) {
	return Object.getPrototypeOf(value) === null && value[Symbol.toPrimitive] == null && typeof value.toString !== "function" && typeof value.valueOf !== "function" ? toTypeString(value) : String(value);
}
var isRef$1 = (val) => {
	return !!(val && val["__v_isRef"] === true);
};
var toDisplayString = (val) => {
	return isString(val) ? val : val == null ? "" : isArray(val) || isObject(val) && (val.toString === objectToString || !isFunction(val.toString)) ? isRef$1(val) ? toDisplayString(val.value) : JSON.stringify(val, replacer, 2) : String(val);
};
var replacer = (_key, val) => {
	if (isRef$1(val)) return replacer(_key, val.value);
	else if (isMap(val)) return { [`Map(${val.size})`]: [...val.entries()].reduce((entries, [key, val2], i) => {
		entries[stringifySymbol(key, i) + " =>"] = val2;
		return entries;
	}, {}) };
	else if (isSet(val)) return { [`Set(${val.size})`]: [...val.values()].map((v) => stringifySymbol(v)) };
	else if (isSymbol(val)) return stringifySymbol(val);
	else if (isObject(val) && !isArray(val) && !isPlainObject(val)) return String(val);
	return val;
};
var stringifySymbol = (v, i = "") => {
	var _a;
	return isSymbol(v) ? `Symbol(${(_a = v.description) != null ? _a : i})` : v;
};
// node_modules/@vue/reactivity/dist/reactivity.esm-bundler.js
/**
* @vue/reactivity v3.5.47
* (c) 2018-present Yuxi (Evan) You and Vue contributors
* @license MIT
**/
function warn$2(msg, ...args) {
	console.warn(`[Vue warn] ${msg}`, ...args);
}
var activeEffectScope;
var EffectScope = class {
	constructor(detached = false) {
		this.detached = detached;
		/**
		* @internal
		*/
		this._active = true;
		/**
		* @internal track `on` calls, allow `on` call multiple times
		*/
		this._on = 0;
		/**
		* @internal
		*/
		this.effects = [];
		/**
		* @internal
		*/
		this.cleanups = [];
		this._isPaused = false;
		this._warnOnRun = true;
		this.__v_skip = true;
		if (!detached && activeEffectScope) {
			if (activeEffectScope.active) {
				this.parent = activeEffectScope;
				this.index = (activeEffectScope.scopes || (activeEffectScope.scopes = [])).push(this) - 1;
			} else {
				this._active = false;
				this._warnOnRun = false;
			}
		}
	}
	get active() {
		return this._active;
	}
	pause() {
		if (this._active) {
			this._isPaused = true;
			let i, l;
			if (this.scopes) {
				const scopes = this.scopes.slice();
				for (i = 0, l = scopes.length; i < l; i++) scopes[i].pause();
			}
			for (i = 0, l = this.effects.length; i < l; i++) this.effects[i].pause();
		}
	}
	/**
	* Resumes the effect scope, including all child scopes and effects.
	*/
	resume() {
		if (this._active) {
			if (this._isPaused) {
				this._isPaused = false;
				let i, l;
				if (this.scopes) {
					const scopes = this.scopes.slice();
					for (i = 0, l = scopes.length; i < l; i++) scopes[i].resume();
				}
				const effects = this.effects.slice();
				for (i = 0, l = effects.length; i < l; i++) effects[i].resume();
			}
		}
	}
	run(fn) {
		if (this._active) {
			const currentEffectScope = activeEffectScope;
			try {
				activeEffectScope = this;
				return fn();
			} finally {
				activeEffectScope = currentEffectScope;
			}
		} else if (this._warnOnRun) warn$2(`cannot run an inactive effect scope.`);
	}
	/**
	* This should only be called on non-detached scopes
	* @internal
	*/
	on() {
		if (++this._on === 1) {
			this.prevScope = activeEffectScope;
			activeEffectScope = this;
		}
	}
	/**
	* This should only be called on non-detached scopes
	* @internal
	*/
	off() {
		if (this._on > 0 && --this._on === 0) {
			if (activeEffectScope === this) activeEffectScope = this.prevScope;
			else {
				let current = activeEffectScope;
				while (current) {
					if (current.prevScope === this) {
						current.prevScope = this.prevScope;
						break;
					}
					current = current.prevScope;
				}
			}
			this.prevScope = void 0;
		}
	}
	stop(fromParent) {
		if (this._active) {
			this._active = false;
			let i, l;
			for (i = 0, l = this.effects.length; i < l; i++) this.effects[i].stop();
			this.effects.length = 0;
			for (i = 0, l = this.cleanups.length; i < l; i++) this.cleanups[i]();
			this.cleanups.length = 0;
			if (this.scopes) {
				const scopes = this.scopes.slice();
				for (i = 0, l = scopes.length; i < l; i++) scopes[i].stop(true);
				this.scopes.length = 0;
			}
			if (!this.detached && this.parent && !fromParent) {
				const last = this.parent.scopes.pop();
				if (last && last !== this) {
					this.parent.scopes[this.index] = last;
					last.index = this.index;
				}
			}
			this.parent = void 0;
		}
	}
};
function getCurrentScope() {
	return activeEffectScope;
}
function onScopeDispose(fn, failSilently = false) {
	if (activeEffectScope) {
		if (activeEffectScope.active) activeEffectScope.cleanups.push(fn);
		else fn();
	} else if (!failSilently) warn$2(`onScopeDispose() is called when there is no active effect scope to be associated with.`);
}
var activeSub;
var pausedQueueEffects = /* @__PURE__ */ new WeakSet();
var ReactiveEffect = class {
	constructor(fn) {
		this.fn = fn;
		/**
		* @internal
		*/
		this.deps = void 0;
		/**
		* @internal
		*/
		this.depsTail = void 0;
		/**
		* @internal
		*/
		this.flags = 5;
		/**
		* @internal
		*/
		this.next = void 0;
		/**
		* @internal
		*/
		this.cleanup = void 0;
		this.scheduler = void 0;
		if (activeEffectScope) {
			if (activeEffectScope.active) activeEffectScope.effects.push(this);
			else this.flags &= -2;
		}
	}
	pause() {
		this.flags |= 64;
	}
	resume() {
		if (this.flags & 64) {
			this.flags &= -65;
			if (pausedQueueEffects.has(this)) {
				pausedQueueEffects.delete(this);
				this.trigger();
			}
		}
	}
	/**
	* @internal
	*/
	notify() {
		if (this.flags & 2 && !(this.flags & 32)) return;
		if (!(this.flags & 8)) batch(this);
	}
	run() {
		if (!(this.flags & 1)) return this.fn();
		this.flags |= 2;
		cleanupEffect(this);
		prepareDeps(this);
		const prevEffect = activeSub;
		const prevShouldTrack = shouldTrack;
		activeSub = this;
		shouldTrack = true;
		try {
			return this.fn();
		} finally {
			if (activeSub !== this) warn$2("Active effect was not restored correctly - this is likely a Vue internal bug.");
			cleanupDeps(this);
			activeSub = prevEffect;
			shouldTrack = prevShouldTrack;
			this.flags &= -3;
		}
	}
	stop() {
		if (this.flags & 1) {
			for (let link = this.deps; link; link = link.nextDep) removeSub(link);
			this.deps = this.depsTail = void 0;
			cleanupEffect(this);
			this.onStop && this.onStop();
			this.flags &= -2;
		}
	}
	trigger() {
		if (this.flags & 64) pausedQueueEffects.add(this);
		else if (this.scheduler) this.scheduler();
		else this.runIfDirty();
	}
	/**
	* @internal
	*/
	runIfDirty() {
		if (isDirty(this)) this.run();
	}
	get dirty() {
		return isDirty(this);
	}
};
var batchDepth = 0;
var batchedSub;
var batchedComputed;
function batch(sub, isComputed = false) {
	sub.flags |= 8;
	if (isComputed) {
		sub.next = batchedComputed;
		batchedComputed = sub;
		return;
	}
	sub.next = batchedSub;
	batchedSub = sub;
}
function startBatch() {
	batchDepth++;
}
function endBatch() {
	if (--batchDepth > 0) return;
	if (batchedComputed) {
		let e = batchedComputed;
		batchedComputed = void 0;
		while (e) {
			const next = e.next;
			e.next = void 0;
			e.flags &= -9;
			e = next;
		}
	}
	let error;
	while (batchedSub) {
		let e = batchedSub;
		batchedSub = void 0;
		while (e) {
			const next = e.next;
			e.next = void 0;
			e.flags &= -9;
			if (e.flags & 1) try {
				e.trigger();
			} catch (err) {
				if (!error) error = err;
			}
			e = next;
		}
	}
	if (error) throw error;
}
function prepareDeps(sub) {
	for (let link = sub.deps; link; link = link.nextDep) {
		link.version = -1;
		link.prevActiveLink = link.dep.activeLink;
		link.dep.activeLink = link;
	}
}
function cleanupDeps(sub) {
	let head;
	let tail = sub.depsTail;
	let link = tail;
	while (link) {
		const prev = link.prevDep;
		if (link.version === -1) {
			if (link === tail) tail = prev;
			removeSub(link);
			removeDep(link);
		} else head = link;
		link.dep.activeLink = link.prevActiveLink;
		link.prevActiveLink = void 0;
		link = prev;
	}
	sub.deps = head;
	sub.depsTail = tail;
}
function isDirty(sub) {
	for (let link = sub.deps; link; link = link.nextDep) if (link.dep.version !== link.version || link.dep.computed && (refreshComputed(link.dep.computed) || link.dep.version !== link.version)) return true;
	if (sub._dirty) return true;
	return false;
}
function refreshComputed(computed) {
	if (computed.flags & 4 && !(computed.flags & 16)) return;
	computed.flags &= -17;
	if (computed.globalVersion === globalVersion) return;
	computed.globalVersion = globalVersion;
	if (!computed.isSSR && computed.flags & 128 && (!computed.deps && !computed._dirty || !isDirty(computed))) return;
	computed.flags |= 2;
	const dep = computed.dep;
	const prevSub = activeSub;
	const prevShouldTrack = shouldTrack;
	activeSub = computed;
	shouldTrack = true;
	try {
		prepareDeps(computed);
		const value = computed.fn(computed._value);
		if (dep.version === 0 || hasChanged(value, computed._value)) {
			computed.flags |= 128;
			computed._value = value;
			dep.version++;
		}
	} catch (err) {
		dep.version++;
		throw err;
	} finally {
		activeSub = prevSub;
		shouldTrack = prevShouldTrack;
		cleanupDeps(computed);
		computed.flags &= -3;
	}
}
function removeSub(link, soft = false) {
	const { dep, prevSub, nextSub } = link;
	if (prevSub) {
		prevSub.nextSub = nextSub;
		link.prevSub = void 0;
	}
	if (nextSub) {
		nextSub.prevSub = prevSub;
		link.nextSub = void 0;
	}
	if (dep.subsHead === link) dep.subsHead = nextSub;
	if (dep.subs === link) {
		dep.subs = prevSub;
		if (!prevSub && dep.computed) {
			dep.computed.flags &= -5;
			for (let l = dep.computed.deps; l; l = l.nextDep) removeSub(l, true);
		}
	}
	if (!soft && !--dep.sc && dep.map) dep.map.delete(dep.key);
}
function removeDep(link) {
	const { prevDep, nextDep } = link;
	if (prevDep) {
		prevDep.nextDep = nextDep;
		link.prevDep = void 0;
	}
	if (nextDep) {
		nextDep.prevDep = prevDep;
		link.nextDep = void 0;
	}
}
var shouldTrack = true;
var trackStack = [];
function pauseTracking() {
	trackStack.push(shouldTrack);
	shouldTrack = false;
}
function resetTracking() {
	const last = trackStack.pop();
	shouldTrack = last === void 0 ? true : last;
}
function cleanupEffect(e) {
	const { cleanup } = e;
	e.cleanup = void 0;
	if (cleanup) {
		const prevSub = activeSub;
		activeSub = void 0;
		try {
			cleanup();
		} finally {
			activeSub = prevSub;
		}
	}
}
var globalVersion = 0;
var Link = class {
	constructor(sub, dep) {
		this.sub = sub;
		this.dep = dep;
		this.version = dep.version;
		this.nextDep = this.prevDep = this.nextSub = this.prevSub = this.prevActiveLink = void 0;
	}
};
var Dep = class {
	constructor(computed) {
		this.computed = computed;
		this.version = 0;
		/**
		* Link between this dep and the current active effect
		*/
		this.activeLink = void 0;
		/**
		* Doubly linked list representing the subscribing effects (tail)
		*/
		this.subs = void 0;
		/**
		* For object property deps cleanup
		*/
		this.map = void 0;
		this.key = void 0;
		/**
		* Subscriber counter
		*/
		this.sc = 0;
		/**
		* @internal
		*/
		this.__v_skip = true;
		this.subsHead = void 0;
	}
	track(debugInfo) {
		if (!activeSub || !shouldTrack || activeSub === this.computed) return;
		let link = this.activeLink;
		if (link === void 0 || link.sub !== activeSub) {
			link = this.activeLink = new Link(activeSub, this);
			if (!activeSub.deps) activeSub.deps = activeSub.depsTail = link;
			else {
				link.prevDep = activeSub.depsTail;
				activeSub.depsTail.nextDep = link;
				activeSub.depsTail = link;
			}
			addSub(link);
		} else if (link.version === -1) {
			link.version = this.version;
			if (link.nextDep) {
				const next = link.nextDep;
				next.prevDep = link.prevDep;
				if (link.prevDep) link.prevDep.nextDep = next;
				link.prevDep = activeSub.depsTail;
				link.nextDep = void 0;
				activeSub.depsTail.nextDep = link;
				activeSub.depsTail = link;
				if (activeSub.deps === link) activeSub.deps = next;
			}
		}
		if (activeSub.onTrack) activeSub.onTrack(extend({ effect: activeSub }, debugInfo));
		return link;
	}
	trigger(debugInfo) {
		this.version++;
		globalVersion++;
		this.notify(debugInfo);
	}
	notify(debugInfo) {
		startBatch();
		try {
			for (let head = this.subsHead; head; head = head.nextSub) if (head.sub.onTrigger && !(head.sub.flags & 8)) head.sub.onTrigger(extend({ effect: head.sub }, debugInfo));
			for (let link = this.subs; link; link = link.prevSub) if (link.sub.notify()) link.sub.dep.notify();
		} finally {
			endBatch();
		}
	}
};
function addSub(link) {
	link.dep.sc++;
	if (link.sub.flags & 4) {
		const computed = link.dep.computed;
		if (computed && !link.dep.subs) {
			computed.flags |= 20;
			for (let l = computed.deps; l; l = l.nextDep) addSub(l);
		}
		const currentTail = link.dep.subs;
		if (currentTail !== link) {
			link.prevSub = currentTail;
			if (currentTail) currentTail.nextSub = link;
		}
		if (link.dep.subsHead === void 0) link.dep.subsHead = link;
		link.dep.subs = link;
	}
}
var targetMap = /* @__PURE__ */ new WeakMap();
var ITERATE_KEY = /* @__PURE__ */ Symbol("Object iterate");
var MAP_KEY_ITERATE_KEY = /* @__PURE__ */ Symbol("Map keys iterate");
var ARRAY_ITERATE_KEY = /* @__PURE__ */ Symbol("Array iterate");
function track(target, type, key) {
	if (shouldTrack && activeSub) {
		let depsMap = targetMap.get(target);
		if (!depsMap) targetMap.set(target, depsMap = /* @__PURE__ */ new Map());
		let dep = depsMap.get(key);
		if (!dep) {
			depsMap.set(key, dep = new Dep());
			dep.map = depsMap;
			dep.key = key;
		}
		dep.track({
			target,
			type,
			key
		});
	}
}
function trigger(target, type, key, newValue, oldValue, oldTarget) {
	const depsMap = targetMap.get(target);
	if (!depsMap) {
		globalVersion++;
		return;
	}
	const run = (dep) => {
		if (dep) dep.trigger({
			target,
			type,
			key,
			newValue,
			oldValue,
			oldTarget
		});
	};
	startBatch();
	if (type === "clear") depsMap.forEach(run);
	else {
		const targetIsArray = isArray(target);
		const isArrayIndex = targetIsArray && isIntegerKey(key);
		if (targetIsArray && key === "length") {
			const newLength = Number(newValue);
			depsMap.forEach((dep, key2) => {
				if (key2 === "length" || key2 === ARRAY_ITERATE_KEY || !isSymbol(key2) && key2 >= newLength) run(dep);
			});
		} else {
			if (key !== void 0 || depsMap.has(void 0)) run(depsMap.get(key));
			if (isArrayIndex) run(depsMap.get(ARRAY_ITERATE_KEY));
			switch (type) {
				case "add":
					if (!targetIsArray) {
						run(depsMap.get(ITERATE_KEY));
						if (isMap(target)) run(depsMap.get(MAP_KEY_ITERATE_KEY));
					} else if (isArrayIndex) run(depsMap.get("length"));
					break;
				case "delete":
					if (!targetIsArray) {
						run(depsMap.get(ITERATE_KEY));
						if (isMap(target)) run(depsMap.get(MAP_KEY_ITERATE_KEY));
					}
					break;
				case "set": if (isMap(target)) run(depsMap.get(ITERATE_KEY));
			}
		}
	}
	endBatch();
}
function reactiveReadArray(array) {
	const raw = /* @__PURE__ */ toRaw(array);
	if (raw === array) return raw;
	track(raw, "iterate", ARRAY_ITERATE_KEY);
	if (/* @__PURE__ */ isShallow(array)) return raw;
	if (!/* @__PURE__ */ isReadonly(array)) return raw.map(toReactive);
	return /* @__PURE__ */ isReactive(array) ? raw.map((item) => toReadonly(toReactive(item))) : raw.map(toReadonly);
}
function shallowReadArray(arr) {
	track(arr = /* @__PURE__ */ toRaw(arr), "iterate", ARRAY_ITERATE_KEY);
	return arr;
}
var toReadonlyReactive = (item) => toReadonly(toReactive(item));
function getWrapper(target) {
	if (/* @__PURE__ */ isReadonly(target)) return /* @__PURE__ */ isReactive(target) ? toReadonlyReactive : toReadonly;
	return toReactive;
}
var arrayInstrumentations = {
	__proto__: null,
	[Symbol.iterator]() {
		return iterator(this, Symbol.iterator, getWrapper(this));
	},
	concat(...args) {
		return reactiveReadArray(this).concat(...args.map((x) => isArray(x) ? reactiveReadArray(x) : x));
	},
	entries() {
		const wrap = getWrapper(this);
		return iterator(this, "entries", (value) => {
			value[1] = wrap(value[1]);
			return value;
		});
	},
	every(fn, thisArg) {
		return apply(this, "every", fn, thisArg, void 0, arguments);
	},
	filter(fn, thisArg) {
		return apply(this, "filter", fn, thisArg, (v) => v.map(getWrapper(this)), arguments);
	},
	find(fn, thisArg) {
		return apply(this, "find", fn, thisArg, (item) => getWrapper(this)(item), arguments);
	},
	findIndex(fn, thisArg) {
		return apply(this, "findIndex", fn, thisArg, void 0, arguments);
	},
	findLast(fn, thisArg) {
		return apply(this, "findLast", fn, thisArg, (item) => getWrapper(this)(item), arguments);
	},
	findLastIndex(fn, thisArg) {
		return apply(this, "findLastIndex", fn, thisArg, void 0, arguments);
	},
	forEach(fn, thisArg) {
		return apply(this, "forEach", fn, thisArg, void 0, arguments);
	},
	includes(...args) {
		return searchProxy(this, "includes", args);
	},
	indexOf(...args) {
		return searchProxy(this, "indexOf", args);
	},
	join(separator) {
		return reactiveReadArray(this).join(separator);
	},
	lastIndexOf(...args) {
		return searchProxy(this, "lastIndexOf", args);
	},
	map(fn, thisArg) {
		return apply(this, "map", fn, thisArg, void 0, arguments);
	},
	pop() {
		return noTracking(this, "pop");
	},
	push(...args) {
		return noTracking(this, "push", args);
	},
	reduce(fn, ...args) {
		return reduce(this, "reduce", fn, args);
	},
	reduceRight(fn, ...args) {
		return reduce(this, "reduceRight", fn, args);
	},
	shift() {
		return noTracking(this, "shift");
	},
	some(fn, thisArg) {
		return apply(this, "some", fn, thisArg, void 0, arguments);
	},
	splice(...args) {
		return noTracking(this, "splice", args);
	},
	toReversed() {
		return reactiveReadArray(this).toReversed();
	},
	toSorted(comparer) {
		return reactiveReadArray(this).toSorted(comparer);
	},
	toSpliced(...args) {
		return reactiveReadArray(this).toSpliced(...args);
	},
	unshift(...args) {
		return noTracking(this, "unshift", args);
	},
	values() {
		return iterator(this, "values", getWrapper(this));
	}
};
function iterator(self, method, wrapValue) {
	const arr = shallowReadArray(self);
	const methodFn = arr[method];
	const iter = methodFn.call(arr);
	if (arr !== self && !/* @__PURE__ */ isShallow(self)) {
		if (iter[Symbol.toStringTag] === "Array Iterator") {
			const wrapped = Object.create(Object.getPrototypeOf(iter));
			wrapped.next = () => wrapResult(iter.next(), wrapValue);
			if (methodFn !== arrayProto[method]) Object.defineProperties(wrapped, {
				return: { get() {
					const fn = iter.return;
					return typeof fn === "function" ? fn.bind(iter) : fn;
				} },
				throw: { get() {
					const fn = iter.throw;
					return typeof fn === "function" ? fn.bind(iter) : fn;
				} }
			});
			return wrapped;
		}
		iter._next = iter.next;
		iter.next = () => wrapResult(iter._next(), wrapValue);
	}
	return iter;
}
function wrapResult(result, wrapValue) {
	if (!result.done) result.value = wrapValue(result.value);
	return result;
}
var arrayProto = Array.prototype;
function apply(self, method, fn, thisArg, wrappedRetFn, args) {
	const arr = shallowReadArray(self);
	const needsWrap = arr !== self && !/* @__PURE__ */ isShallow(self);
	const methodFn = arr[method];
	if (methodFn !== arrayProto[method]) {
		const result2 = methodFn.apply(self, args);
		return needsWrap ? toReactive(result2) : result2;
	}
	let wrappedFn = fn;
	if (arr !== self) {
		if (needsWrap) {
			const wrap = getWrapper(self);
			wrappedFn = function(item, index) {
				return fn.call(this, wrap(item), index, self);
			};
		} else if (fn.length > 2) wrappedFn = function(item, index) {
			return fn.call(this, item, index, self);
		};
	}
	const result = methodFn.call(arr, wrappedFn, thisArg);
	return needsWrap && wrappedRetFn ? wrappedRetFn(result) : result;
}
function reduce(self, method, fn, args) {
	const arr = shallowReadArray(self);
	const needsWrap = arr !== self && !/* @__PURE__ */ isShallow(self);
	let wrappedFn = fn;
	let wrapInitialAccumulator = false;
	if (arr !== self) {
		if (needsWrap) {
			const wrap = getWrapper(self);
			wrapInitialAccumulator = args.length === 0;
			wrappedFn = function(acc, item, index) {
				if (wrapInitialAccumulator) {
					wrapInitialAccumulator = false;
					acc = wrap(acc);
				}
				return fn.call(this, acc, wrap(item), index, self);
			};
		} else if (fn.length > 3) wrappedFn = function(acc, item, index) {
			return fn.call(this, acc, item, index, self);
		};
	}
	const result = arr[method](wrappedFn, ...args);
	return wrapInitialAccumulator ? getWrapper(self)(result) : result;
}
function searchProxy(self, method, args) {
	const arr = /* @__PURE__ */ toRaw(self);
	track(arr, "iterate", ARRAY_ITERATE_KEY);
	const res = arr[method](...args);
	if ((res === -1 || res === false) && /* @__PURE__ */ isProxy(args[0])) {
		args[0] = /* @__PURE__ */ toRaw(args[0]);
		return arr[method](...args);
	}
	return res;
}
function noTracking(self, method, args = []) {
	pauseTracking();
	startBatch();
	const res = (/* @__PURE__ */ toRaw(self))[method].apply(self, args);
	endBatch();
	resetTracking();
	return res;
}
var isNonTrackableKeys = /* @__PURE__ */ makeMap(`__proto__,__v_isRef,__isVue`);
var builtInSymbols = /* @__PURE__ */ new Set(/* @__PURE__ */ Object.getOwnPropertyNames(Symbol).filter((key) => key !== "arguments" && key !== "caller").map((key) => Symbol[key]).filter(isSymbol));
function hasOwnProperty(key) {
	if (!isSymbol(key)) key = String(key);
	const obj = /* @__PURE__ */ toRaw(this);
	track(obj, "has", key);
	return obj.hasOwnProperty(key);
}
var BaseReactiveHandler = class {
	constructor(_isReadonly = false, _isShallow = false) {
		this._isReadonly = _isReadonly;
		this._isShallow = _isShallow;
	}
	get(target, key, receiver) {
		if (key === "__v_skip") return target["__v_skip"];
		const isReadonly2 = this._isReadonly, isShallow2 = this._isShallow;
		if (key === "__v_isReactive") return !isReadonly2;
		else if (key === "__v_isReadonly") return isReadonly2;
		else if (key === "__v_isShallow") return isShallow2;
		else if (key === "__v_raw") {
			if (receiver === (isReadonly2 ? isShallow2 ? shallowReadonlyMap : readonlyMap : isShallow2 ? shallowReactiveMap : reactiveMap).get(target) || Object.getPrototypeOf(target) === Object.getPrototypeOf(receiver)) return target;
			return;
		}
		const targetIsArray = isArray(target);
		if (!isReadonly2) {
			let fn;
			if (targetIsArray && (fn = arrayInstrumentations[key])) return fn;
			if (key === "hasOwnProperty") return hasOwnProperty;
		}
		const res = Reflect.get(target, key, /* @__PURE__ */ isRef(target) ? target : receiver);
		if (isSymbol(key) ? builtInSymbols.has(key) : isNonTrackableKeys(key)) return res;
		if (!isReadonly2) track(target, "get", key);
		if (isShallow2) return res;
		if (/* @__PURE__ */ isRef(res)) {
			const value = targetIsArray && isIntegerKey(key) ? res : res.value;
			return isReadonly2 && isObject(value) ? /* @__PURE__ */ readonly(value) : value;
		}
		if (isObject(res)) return isReadonly2 ? /* @__PURE__ */ readonly(res) : /* @__PURE__ */ reactive(res);
		return res;
	}
};
var MutableReactiveHandler = class extends BaseReactiveHandler {
	constructor(isShallow2 = false) {
		super(false, isShallow2);
	}
	set(target, key, value, receiver) {
		let oldValue = target[key];
		const isArrayWithIntegerKey = isArray(target) && isIntegerKey(key);
		if (!this._isShallow) {
			const isOldValueReadonly = /* @__PURE__ */ isReadonly(oldValue);
			if (!/* @__PURE__ */ isShallow(value) && !/* @__PURE__ */ isReadonly(value)) {
				oldValue = /* @__PURE__ */ toRaw(oldValue);
				value = /* @__PURE__ */ toRaw(value);
			}
			if (!isArrayWithIntegerKey && /* @__PURE__ */ isRef(oldValue) && !/* @__PURE__ */ isRef(value)) {
				if (isOldValueReadonly) {
					warn$2(`Set operation on key "${String(key)}" failed: target is readonly.`, target[key]);
					return true;
				} else {
					oldValue.value = value;
					return true;
				}
			}
		}
		const hadKey = isArrayWithIntegerKey ? Number(key) < target.length : hasOwn(target, key);
		const result = Reflect.set(target, key, value, /* @__PURE__ */ isRef(target) ? target : receiver);
		if (target === /* @__PURE__ */ toRaw(receiver) && result) {
			if (!hadKey) trigger(target, "add", key, value);
			else if (hasChanged(value, oldValue)) trigger(target, "set", key, value, oldValue);
		}
		return result;
	}
	deleteProperty(target, key) {
		const hadKey = hasOwn(target, key);
		const oldValue = target[key];
		const result = Reflect.deleteProperty(target, key);
		if (result && hadKey) trigger(target, "delete", key, void 0, oldValue);
		return result;
	}
	has(target, key) {
		const result = Reflect.has(target, key);
		if (!isSymbol(key) || !builtInSymbols.has(key)) track(target, "has", key);
		return result;
	}
	ownKeys(target) {
		track(target, "iterate", isArray(target) ? "length" : ITERATE_KEY);
		return Reflect.ownKeys(target);
	}
};
var ReadonlyReactiveHandler = class extends BaseReactiveHandler {
	constructor(isShallow2 = false) {
		super(true, isShallow2);
	}
	set(target, key) {
		warn$2(`Set operation on key "${String(key)}" failed: target is readonly.`, target);
		return true;
	}
	deleteProperty(target, key) {
		warn$2(`Delete operation on key "${String(key)}" failed: target is readonly.`, target);
		return true;
	}
};
var mutableHandlers = /* @__PURE__ */ new MutableReactiveHandler();
var readonlyHandlers = /* @__PURE__ */ new ReadonlyReactiveHandler();
var shallowReactiveHandlers = /* @__PURE__ */ new MutableReactiveHandler(true);
var shallowReadonlyHandlers = /* @__PURE__ */ new ReadonlyReactiveHandler(true);
var toShallow = (value) => value;
var getProto = (v) => Reflect.getPrototypeOf(v);
function createIterableMethod(method, isReadonly2, isShallow2) {
	return function(...args) {
		const target = this["__v_raw"];
		const rawTarget = /* @__PURE__ */ toRaw(target);
		const targetIsMap = isMap(rawTarget);
		const isPair = method === "entries" || method === Symbol.iterator && targetIsMap;
		const isKeyOnly = method === "keys" && targetIsMap;
		const innerIterator = target[method](...args);
		const wrap = isShallow2 ? toShallow : isReadonly2 ? toReadonly : toReactive;
		!isReadonly2 && track(rawTarget, "iterate", isKeyOnly ? MAP_KEY_ITERATE_KEY : ITERATE_KEY);
		return extend(Object.create(innerIterator), { next() {
			const { value, done } = innerIterator.next();
			return done ? {
				value,
				done
			} : {
				value: isPair ? [wrap(value[0]), wrap(value[1])] : wrap(value),
				done
			};
		} });
	};
}
function createReadonlyMethod(type) {
	return function(...args) {
		{
			const key = args[0] ? `on key "${args[0]}" ` : ``;
			warn$2(`${capitalize(type)} operation ${key}failed: target is readonly.`, /* @__PURE__ */ toRaw(this));
		}
		return type === "delete" ? false : type === "clear" ? void 0 : this;
	};
}
function createInstrumentations(readonly, shallow) {
	const instrumentations = {
		get(key) {
			const target = this["__v_raw"];
			const rawTarget = /* @__PURE__ */ toRaw(target);
			const rawKey = /* @__PURE__ */ toRaw(key);
			if (!readonly) {
				if (hasChanged(key, rawKey)) track(rawTarget, "get", key);
				track(rawTarget, "get", rawKey);
			}
			const { has } = getProto(rawTarget);
			const wrap = shallow ? toShallow : readonly ? toReadonly : toReactive;
			if (has.call(rawTarget, key)) return wrap(target.get(key));
			else if (has.call(rawTarget, rawKey)) return wrap(target.get(rawKey));
			else if (target !== rawTarget) target.get(key);
		},
		get size() {
			const target = this["__v_raw"];
			!readonly && track(/* @__PURE__ */ toRaw(target), "iterate", ITERATE_KEY);
			return target.size;
		},
		has(key) {
			const target = this["__v_raw"];
			const rawTarget = /* @__PURE__ */ toRaw(target);
			const rawKey = /* @__PURE__ */ toRaw(key);
			if (!readonly) {
				if (hasChanged(key, rawKey)) track(rawTarget, "has", key);
				track(rawTarget, "has", rawKey);
			}
			return key === rawKey ? target.has(key) : target.has(key) || target.has(rawKey);
		},
		forEach(callback, thisArg) {
			const observed = this;
			const target = observed["__v_raw"];
			const rawTarget = /* @__PURE__ */ toRaw(target);
			const wrap = shallow ? toShallow : readonly ? toReadonly : toReactive;
			!readonly && track(rawTarget, "iterate", ITERATE_KEY);
			return target.forEach((value, key) => {
				return callback.call(thisArg, wrap(value), wrap(key), observed);
			});
		}
	};
	extend(instrumentations, readonly ? {
		add: createReadonlyMethod("add"),
		set: createReadonlyMethod("set"),
		delete: createReadonlyMethod("delete"),
		clear: createReadonlyMethod("clear")
	} : {
		add(value) {
			const target = /* @__PURE__ */ toRaw(this);
			const proto = getProto(target);
			const rawValue = /* @__PURE__ */ toRaw(value);
			const valueToAdd = !shallow && !/* @__PURE__ */ isShallow(value) && !/* @__PURE__ */ isReadonly(value) ? rawValue : value;
			if (!(proto.has.call(target, valueToAdd) || hasChanged(value, valueToAdd) && proto.has.call(target, value) || hasChanged(rawValue, valueToAdd) && proto.has.call(target, rawValue))) {
				target.add(valueToAdd);
				trigger(target, "add", valueToAdd, valueToAdd);
			}
			return this;
		},
		set(key, value) {
			if (!shallow && !/* @__PURE__ */ isShallow(value) && !/* @__PURE__ */ isReadonly(value)) value = /* @__PURE__ */ toRaw(value);
			const target = /* @__PURE__ */ toRaw(this);
			const { has, get } = getProto(target);
			let hadKey = has.call(target, key);
			if (!hadKey) {
				key = /* @__PURE__ */ toRaw(key);
				hadKey = has.call(target, key);
			} else checkIdentityKeys(target, has, key);
			const oldValue = get.call(target, key);
			target.set(key, value);
			if (!hadKey) trigger(target, "add", key, value);
			else if (hasChanged(value, oldValue)) trigger(target, "set", key, value, oldValue);
			return this;
		},
		delete(key) {
			const target = /* @__PURE__ */ toRaw(this);
			const { has, get } = getProto(target);
			let hadKey = has.call(target, key);
			if (!hadKey) {
				key = /* @__PURE__ */ toRaw(key);
				hadKey = has.call(target, key);
			} else checkIdentityKeys(target, has, key);
			const oldValue = get ? get.call(target, key) : void 0;
			const result = target.delete(key);
			if (hadKey) trigger(target, "delete", key, void 0, oldValue);
			return result;
		},
		clear() {
			const target = /* @__PURE__ */ toRaw(this);
			const hadItems = target.size !== 0;
			const oldTarget = isMap(target) ? new Map(target) : new Set(target);
			const result = target.clear();
			if (hadItems) trigger(target, "clear", void 0, void 0, oldTarget);
			return result;
		}
	});
	[
		"keys",
		"values",
		"entries",
		Symbol.iterator
	].forEach((method) => {
		instrumentations[method] = createIterableMethod(method, readonly, shallow);
	});
	return instrumentations;
}
function createInstrumentationGetter(isReadonly2, shallow) {
	const instrumentations = createInstrumentations(isReadonly2, shallow);
	return (target, key, receiver) => {
		if (key === "__v_isReactive") return !isReadonly2;
		else if (key === "__v_isReadonly") return isReadonly2;
		else if (key === "__v_isShallow") return shallow;
		else if (key === "__v_raw") return target;
		return Reflect.get(hasOwn(instrumentations, key) && key in target ? instrumentations : target, key, receiver);
	};
}
var mutableCollectionHandlers = { get: /* @__PURE__ */ createInstrumentationGetter(false, false) };
var shallowCollectionHandlers = { get: /* @__PURE__ */ createInstrumentationGetter(false, true) };
var readonlyCollectionHandlers = { get: /* @__PURE__ */ createInstrumentationGetter(true, false) };
var shallowReadonlyCollectionHandlers = { get: /* @__PURE__ */ createInstrumentationGetter(true, true) };
function checkIdentityKeys(target, has, key) {
	const rawKey = /* @__PURE__ */ toRaw(key);
	if (rawKey !== key && has.call(target, rawKey)) {
		const type = toRawType(target);
		warn$2(`Reactive ${type} contains both the raw and reactive versions of the same object${type === `Map` ? ` as keys` : ``}, which can lead to inconsistencies. Avoid differentiating between the raw and reactive versions of an object and only use the reactive version if possible.`);
	}
}
var reactiveMap = /* @__PURE__ */ new WeakMap();
var shallowReactiveMap = /* @__PURE__ */ new WeakMap();
var readonlyMap = /* @__PURE__ */ new WeakMap();
var shallowReadonlyMap = /* @__PURE__ */ new WeakMap();
function targetTypeMap(rawType) {
	switch (rawType) {
		case "Object":
		case "Array": return 1;
		case "Map":
		case "Set":
		case "WeakMap":
		case "WeakSet": return 2;
		default: return 0;
	}
}
// @__NO_SIDE_EFFECTS__
function reactive(target) {
	if (/* @__PURE__ */ isReadonly(target)) return target;
	return createReactiveObject(target, false, mutableHandlers, mutableCollectionHandlers, reactiveMap);
}
// @__NO_SIDE_EFFECTS__
function shallowReactive(target) {
	return createReactiveObject(target, false, shallowReactiveHandlers, shallowCollectionHandlers, shallowReactiveMap);
}
// @__NO_SIDE_EFFECTS__
function readonly(target) {
	return createReactiveObject(target, true, readonlyHandlers, readonlyCollectionHandlers, readonlyMap);
}
// @__NO_SIDE_EFFECTS__
function shallowReadonly(target) {
	return createReactiveObject(target, true, shallowReadonlyHandlers, shallowReadonlyCollectionHandlers, shallowReadonlyMap);
}
function createReactiveObject(target, isReadonly2, baseHandlers, collectionHandlers, proxyMap) {
	if (!isObject(target)) {
		warn$2(`value cannot be made ${isReadonly2 ? "readonly" : "reactive"}: ${String(target)}`);
		return target;
	}
	if (target["__v_raw"] && !(isReadonly2 && target["__v_isReactive"])) return target;
	if (target["__v_skip"] || !Object.isExtensible(target)) return target;
	const existingProxy = proxyMap.get(target);
	if (existingProxy) return existingProxy;
	const targetType = targetTypeMap(toRawType(target));
	if (targetType === 0) return target;
	const proxy = new Proxy(target, targetType === 2 ? collectionHandlers : baseHandlers);
	proxyMap.set(target, proxy);
	return proxy;
}
// @__NO_SIDE_EFFECTS__
function isReactive(value) {
	if (/* @__PURE__ */ isReadonly(value)) return /* @__PURE__ */ isReactive(value["__v_raw"]);
	return !!(value && value["__v_isReactive"]);
}
// @__NO_SIDE_EFFECTS__
function isReadonly(value) {
	return !!(value && value["__v_isReadonly"]);
}
// @__NO_SIDE_EFFECTS__
function isShallow(value) {
	return !!(value && value["__v_isShallow"]);
}
// @__NO_SIDE_EFFECTS__
function isProxy(value) {
	return value ? !!value["__v_raw"] : false;
}
// @__NO_SIDE_EFFECTS__
function toRaw(observed) {
	const raw = observed && observed["__v_raw"];
	return raw ? /* @__PURE__ */ toRaw(raw) : observed;
}
function markRaw(value) {
	if (!hasOwn(value, "__v_skip") && Object.isExtensible(value)) def(value, "__v_skip", true);
	return value;
}
var toReactive = (value) => isObject(value) ? /* @__PURE__ */ reactive(value) : value;
var toReadonly = (value) => isObject(value) ? /* @__PURE__ */ readonly(value) : value;
// @__NO_SIDE_EFFECTS__
function isRef(r) {
	return r ? r["__v_isRef"] === true : false;
}
// @__NO_SIDE_EFFECTS__
function ref(value) {
	return createRef(value, false);
}
function createRef(rawValue, shallow) {
	if (/* @__PURE__ */ isRef(rawValue)) return rawValue;
	return new RefImpl(rawValue, shallow);
}
var RefImpl = class {
	constructor(value, isShallow2) {
		this.dep = new Dep();
		this["__v_isRef"] = true;
		this["__v_isShallow"] = false;
		this._rawValue = isShallow2 ? value : /* @__PURE__ */ toRaw(value);
		this._value = isShallow2 ? value : toReactive(value);
		this["__v_isShallow"] = isShallow2;
	}
	get value() {
		this.dep.track({
			target: this,
			type: "get",
			key: "value"
		});
		return this._value;
	}
	set value(newValue) {
		const oldValue = this._rawValue;
		const useDirectValue = this["__v_isShallow"] || /* @__PURE__ */ isShallow(newValue) || /* @__PURE__ */ isReadonly(newValue);
		newValue = useDirectValue ? newValue : /* @__PURE__ */ toRaw(newValue);
		if (hasChanged(newValue, oldValue)) {
			this._rawValue = newValue;
			this._value = useDirectValue ? newValue : toReactive(newValue);
			this.dep.trigger({
				target: this,
				type: "set",
				key: "value",
				newValue,
				oldValue
			});
		}
	}
};
function unref(ref2) {
	return /* @__PURE__ */ isRef(ref2) ? ref2.value : ref2;
}
var shallowUnwrapHandlers = {
	get: (target, key, receiver) => key === "__v_raw" ? target : unref(Reflect.get(target, key, receiver)),
	set: (target, key, value, receiver) => {
		const oldValue = target[key];
		if (/* @__PURE__ */ isRef(oldValue) && !/* @__PURE__ */ isRef(value)) {
			oldValue.value = value;
			return true;
		} else return Reflect.set(target, key, value, receiver);
	}
};
function proxyRefs(objectWithRefs) {
	return /* @__PURE__ */ isReactive(objectWithRefs) ? objectWithRefs : new Proxy(objectWithRefs, shallowUnwrapHandlers);
}
var ComputedRefImpl = class {
	constructor(fn, setter, isSSR) {
		this.fn = fn;
		this.setter = setter;
		/**
		* @internal
		*/
		this._value = void 0;
		/**
		* @internal
		*/
		this.dep = new Dep(this);
		/**
		* @internal
		*/
		this.__v_isRef = true;
		/**
		* @internal
		*/
		this.deps = void 0;
		/**
		* @internal
		*/
		this.depsTail = void 0;
		/**
		* @internal
		*/
		this.flags = 16;
		/**
		* @internal
		*/
		this.globalVersion = globalVersion - 1;
		/**
		* @internal
		*/
		this.next = void 0;
		this.effect = this;
		this["__v_isReadonly"] = !setter;
		this.isSSR = isSSR;
	}
	/**
	* @internal
	*/
	notify() {
		this.flags |= 16;
		if (!(this.flags & 8) && activeSub !== this) {
			batch(this, true);
			return true;
		}
	}
	get value() {
		const link = this.dep.track({
			target: this,
			type: "get",
			key: "value"
		});
		refreshComputed(this);
		if (link) link.version = this.dep.version;
		return this._value;
	}
	set value(newValue) {
		if (this.setter) this.setter(newValue);
		else warn$2("Write operation failed: computed value is readonly");
	}
};
// @__NO_SIDE_EFFECTS__
function computed$1(getterOrOptions, debugOptions, isSSR = false) {
	let getter;
	let setter;
	if (isFunction(getterOrOptions)) getter = getterOrOptions;
	else {
		getter = getterOrOptions.get;
		setter = getterOrOptions.set;
	}
	const cRef = new ComputedRefImpl(getter, setter, isSSR);
	if (debugOptions && !isSSR) {
		cRef.onTrack = debugOptions.onTrack;
		cRef.onTrigger = debugOptions.onTrigger;
	}
	return cRef;
}
var INITIAL_WATCHER_VALUE = {};
var cleanupMap = /* @__PURE__ */ new WeakMap();
var activeWatcher = void 0;
function onWatcherCleanup(cleanupFn, failSilently = false, owner = activeWatcher) {
	if (owner) {
		let cleanups = cleanupMap.get(owner);
		if (!cleanups) cleanupMap.set(owner, cleanups = []);
		cleanups.push(cleanupFn);
	} else if (!failSilently) warn$2(`onWatcherCleanup() was called when there was no active watcher to associate with.`);
}
function watch$1(source, cb, options = EMPTY_OBJ) {
	const { immediate, deep, once, scheduler, augmentJob, call, onStop } = options;
	const warnInvalidSource = (s) => {
		(options.onWarn || warn$2)(`Invalid watch source: `, s, `A watch source can only be a getter/effect function, a ref, a reactive object, or an array of these types.`);
	};
	const reactiveGetter = (source2) => {
		if (deep) return source2;
		if (/* @__PURE__ */ isShallow(source2) || deep === false || deep === 0) return traverse(source2, 1);
		return traverse(source2);
	};
	let effect;
	let getter;
	let cleanup;
	let boundCleanup;
	let forceTrigger = false;
	let isMultiSource = false;
	if (/* @__PURE__ */ isRef(source)) {
		getter = () => source.value;
		forceTrigger = /* @__PURE__ */ isShallow(source);
	} else if (/* @__PURE__ */ isReactive(source)) {
		getter = () => reactiveGetter(source);
		forceTrigger = true;
	} else if (isArray(source)) {
		isMultiSource = true;
		forceTrigger = source.some((s) => /* @__PURE__ */ isReactive(s) || /* @__PURE__ */ isShallow(s));
		getter = () => source.map((s) => {
			if (/* @__PURE__ */ isRef(s)) return s.value;
			else if (/* @__PURE__ */ isReactive(s)) return reactiveGetter(s);
			else if (isFunction(s)) return call ? call(s, 2) : s();
			else warnInvalidSource(s);
		});
	} else if (isFunction(source)) {
		if (cb) getter = call ? () => call(source, 2) : source;
		else getter = () => {
			if (cleanup) {
				pauseTracking();
				try {
					cleanup();
				} finally {
					resetTracking();
				}
			}
			const currentEffect = activeWatcher;
			activeWatcher = effect;
			try {
				return call ? call(source, 3, [boundCleanup]) : source(boundCleanup);
			} finally {
				activeWatcher = currentEffect;
			}
		};
	} else {
		getter = NOOP;
		warnInvalidSource(source);
	}
	if (cb && deep) {
		const baseGetter = getter;
		const depth = deep === true ? 1e400 : deep;
		getter = () => traverse(baseGetter(), isMultiSource ? depth + 1 : depth);
	}
	const scope = getCurrentScope();
	const watchHandle = () => {
		effect.stop();
		if (scope && scope.active) remove(scope.effects, effect);
	};
	let onceCallbackInvoked = false;
	if (once && cb) {
		const _cb = cb;
		cb = (...args) => {
			onceCallbackInvoked = true;
			try {
				return _cb(...args);
			} finally {
				watchHandle();
			}
		};
	}
	let oldValue = isMultiSource ? new Array(source.length).fill(INITIAL_WATCHER_VALUE) : INITIAL_WATCHER_VALUE;
	const job = (immediateFirstRun) => {
		if (onceCallbackInvoked || !(effect.flags & 1) || !effect.dirty && !immediateFirstRun) return;
		if (cb) {
			const newValue = effect.run();
			if (immediateFirstRun || deep || forceTrigger || (isMultiSource ? newValue.some((v, i) => hasChanged(v, oldValue[i])) : hasChanged(newValue, oldValue))) {
				const currentWatcher = activeWatcher;
				pauseTracking();
				try {
					if (cleanup) cleanup();
					activeWatcher = effect;
					const args = [
						newValue,
						oldValue === INITIAL_WATCHER_VALUE ? void 0 : isMultiSource && oldValue[0] === INITIAL_WATCHER_VALUE ? [] : oldValue,
						boundCleanup
					];
					oldValue = newValue;
					call ? call(cb, 3, args) : cb(...args);
				} finally {
					activeWatcher = currentWatcher;
					resetTracking();
				}
			}
		} else effect.run();
	};
	if (augmentJob) augmentJob(job);
	effect = new ReactiveEffect(getter);
	effect.scheduler = scheduler ? () => scheduler(job, false) : job;
	boundCleanup = (fn) => onWatcherCleanup(fn, false, effect);
	cleanup = effect.onStop = () => {
		const cleanups = cleanupMap.get(effect);
		if (cleanups) {
			if (call) call(cleanups, 4);
			else for (const cleanup2 of cleanups) cleanup2();
			cleanupMap.delete(effect);
		}
	};
	if (onStop) effect.onStop = () => {
		cleanup();
		onStop();
	};
	effect.onTrack = options.onTrack;
	effect.onTrigger = options.onTrigger;
	if (cb) {
		if (immediate) job(true);
		else oldValue = effect.run();
	} else if (scheduler) scheduler(job.bind(null, true), true);
	else effect.run();
	watchHandle.pause = effect.pause.bind(effect);
	watchHandle.resume = effect.resume.bind(effect);
	watchHandle.stop = watchHandle;
	return watchHandle;
}
function traverse(value, depth = 1e400, seen) {
	if (depth <= 0 || !isObject(value) || value["__v_skip"]) return value;
	seen = seen || /* @__PURE__ */ new Map();
	if ((seen.get(value) || 0) >= depth) return value;
	seen.set(value, depth);
	depth--;
	if (/* @__PURE__ */ isRef(value)) traverse(value.value, depth, seen);
	else if (isArray(value)) {
		if (/* @__PURE__ */ isReactive(value) && !/* @__PURE__ */ isReadonly(value) && !/* @__PURE__ */ isShallow(value)) {
			const raw = /* @__PURE__ */ toRaw(value);
			track(raw, "iterate", ARRAY_ITERATE_KEY);
			for (let i = 0; i < raw.length; i++) {
				const item = raw[i];
				traverse(/* @__PURE__ */ isRef(item) ? item : toReactive(item), depth, seen);
			}
		} else for (let i = 0; i < value.length; i++) traverse(value[i], depth, seen);
	} else if (isSet(value) || isMap(value)) value.forEach((v) => {
		traverse(v, depth, seen);
	});
	else if (isPlainObject(value)) {
		for (const key in value) traverse(value[key], depth, seen);
		const raw = /* @__PURE__ */ toRaw(value);
		for (const key of Object.getOwnPropertySymbols(raw)) if (Object.prototype.propertyIsEnumerable.call(raw, key)) traverse(value[key], depth, seen);
	}
	return value;
}
// node_modules/@vue/runtime-core/dist/runtime-core.esm-bundler.js
/**
* @vue/runtime-core v3.5.47
* (c) 2018-present Yuxi (Evan) You and Vue contributors
* @license MIT
**/
var stack = [];
function pushWarningContext(vnode) {
	stack.push(vnode);
}
function popWarningContext() {
	stack.pop();
}
var isWarning = false;
function warn$1(msg, ...args) {
	if (isWarning) return;
	isWarning = true;
	pauseTracking();
	const instance = stack.length ? stack[stack.length - 1].component : null;
	const appWarnHandler = instance && instance.appContext.config.warnHandler;
	const trace = getComponentTrace();
	if (appWarnHandler) callWithErrorHandling(appWarnHandler, instance, 11, [
		msg + args.map((a) => {
			var _a, _b;
			return (_b = (_a = a.toString) == null ? void 0 : _a.call(a)) != null ? _b : JSON.stringify(a);
		}).join(""),
		instance && instance.proxy,
		trace.map(({ vnode }) => `at <${formatComponentName(instance, vnode.type)}>`).join("\n"),
		trace
	]);
	else {
		const warnArgs = [`[Vue warn]: ${msg}`, ...args];
		if (trace.length && true) warnArgs.push(`
`, ...formatTrace(trace));
		console.warn(...warnArgs);
	}
	resetTracking();
	isWarning = false;
}
function getComponentTrace() {
	let currentVNode = stack[stack.length - 1];
	if (!currentVNode) return [];
	const normalizedStack = [];
	while (currentVNode) {
		const last = normalizedStack[0];
		if (last && last.vnode === currentVNode) last.recurseCount++;
		else normalizedStack.push({
			vnode: currentVNode,
			recurseCount: 0
		});
		const parentInstance = currentVNode.component && currentVNode.component.parent;
		currentVNode = parentInstance && parentInstance.vnode;
	}
	return normalizedStack;
}
function formatTrace(trace) {
	const logs = [];
	trace.forEach((entry, i) => {
		logs.push(...i === 0 ? [] : [`
`], ...formatTraceEntry(entry));
	});
	return logs;
}
function formatTraceEntry({ vnode, recurseCount }) {
	const postfix = recurseCount > 0 ? `... (${recurseCount} recursive calls)` : ``;
	const isRoot = vnode.component ? vnode.component.parent == null : false;
	const open = ` at <${formatComponentName(vnode.component, vnode.type, isRoot)}`;
	const close = `>` + postfix;
	return vnode.props ? [
		open,
		...formatProps(vnode.props),
		close
	] : [open + close];
}
function formatProps(props) {
	const res = [];
	const keys = Object.keys(props);
	keys.slice(0, 3).forEach((key) => {
		res.push(...formatProp(key, props[key]));
	});
	if (keys.length > 3) res.push(` ...`);
	return res;
}
function formatProp(key, value, raw) {
	if (isString(value)) {
		value = JSON.stringify(value);
		return raw ? value : [`${key}=${value}`];
	} else if (typeof value === "number" || typeof value === "boolean" || value == null) return raw ? value : [`${key}=${value}`];
	else if (/* @__PURE__ */ isRef(value)) {
		value = formatProp(key, /* @__PURE__ */ toRaw(value.value), true);
		return raw ? value : [
			`${key}=Ref<`,
			value,
			`>`
		];
	} else if (isFunction(value)) return [`${key}=fn${value.name ? `<${value.name}>` : ``}`];
	else {
		value = /* @__PURE__ */ toRaw(value);
		return raw ? value : [`${key}=`, value];
	}
}
var ErrorTypeStrings$1 = {
	["sp"]: "serverPrefetch hook",
	["bc"]: "beforeCreate hook",
	["c"]: "created hook",
	["bm"]: "beforeMount hook",
	["m"]: "mounted hook",
	["bu"]: "beforeUpdate hook",
	["u"]: "updated",
	["bum"]: "beforeUnmount hook",
	["um"]: "unmounted hook",
	["a"]: "activated hook",
	["da"]: "deactivated hook",
	["ec"]: "errorCaptured hook",
	["rtc"]: "renderTracked hook",
	["rtg"]: "renderTriggered hook",
	[0]: "setup function",
	[1]: "render function",
	[2]: "watcher getter",
	[3]: "watcher callback",
	[4]: "watcher cleanup function",
	[5]: "native event handler",
	[6]: "component event handler",
	[7]: "vnode hook",
	[8]: "directive hook",
	[9]: "transition hook",
	[10]: "app errorHandler",
	[11]: "app warnHandler",
	[12]: "ref function",
	[13]: "async component loader",
	[14]: "scheduler flush",
	[15]: "component update",
	[16]: "app unmount cleanup function"
};
function callWithErrorHandling(fn, instance, type, args) {
	try {
		return args ? fn(...args) : fn();
	} catch (err) {
		handleError(err, instance, type);
	}
}
function callWithAsyncErrorHandling(fn, instance, type, args) {
	if (isFunction(fn)) {
		const res = callWithErrorHandling(fn, instance, type, args);
		if (res && isPromise(res)) res.catch((err) => {
			handleError(err, instance, type, void 0, true);
		});
		return res;
	}
	if (isArray(fn)) {
		const values = [];
		for (let i = 0; i < fn.length; i++) values.push(callWithAsyncErrorHandling(fn[i], instance, type, args));
		return values;
	} else warn$1(`Invalid value type passed to callWithAsyncErrorHandling(): ${typeof fn}`);
}
function handleError(err, instance, type, throwInDev = true, isAsyncError = false) {
	const contextVNode = instance ? instance.vnode : null;
	const { errorHandler, throwUnhandledErrorInProduction } = instance && instance.appContext.config || EMPTY_OBJ;
	if (instance) {
		let cur = instance.parent;
		const exposedInstance = instance.proxy;
		const errorInfo = ErrorTypeStrings$1[type];
		while (cur) {
			const errorCapturedHooks = cur.ec;
			if (errorCapturedHooks && !cur.isUnmounted && (!isAsyncError || cur.scope.active)) {
				for (let i = 0; i < errorCapturedHooks.length; i++) if (errorCapturedHooks[i](err, exposedInstance, errorInfo) === false) return;
			}
			cur = cur.parent;
		}
		if (errorHandler) {
			pauseTracking();
			callWithErrorHandling(errorHandler, null, 10, [
				err,
				exposedInstance,
				errorInfo
			]);
			resetTracking();
			return;
		}
	}
	logError(err, type, contextVNode, throwInDev, throwUnhandledErrorInProduction);
}
function logError(err, type, contextVNode, throwInDev = true, throwInProd = false) {
	{
		const info = ErrorTypeStrings$1[type];
		if (contextVNode) pushWarningContext(contextVNode);
		warn$1(`Unhandled error${info ? ` during execution of ${info}` : ``}`);
		if (contextVNode) popWarningContext();
		if (throwInDev) throw err;
		else console.error(err);
	}
}
var queue = [];
var flushIndex = -1;
var pendingPostFlushCbs = [];
var activePostFlushCbs = null;
var postFlushIndex = 0;
var resolvedPromise = /* @__PURE__ */ Promise.resolve();
var currentFlushPromise = null;
var RECURSION_LIMIT = 100;
function nextTick(fn) {
	const p = currentFlushPromise || resolvedPromise;
	return fn ? p.then(this ? fn.bind(this) : fn) : p;
}
function findInsertionIndex(id) {
	let start = flushIndex + 1;
	let end = queue.length;
	while (start < end) {
		const middle = start + end >>> 1;
		const middleJob = queue[middle];
		const middleJobId = getId(middleJob);
		if (middleJobId < id || middleJobId === id && middleJob.flags & 2) start = middle + 1;
		else end = middle;
	}
	return start;
}
function queueJob(job) {
	if (!(job.flags & 1)) {
		const jobId = getId(job);
		const lastJob = queue[queue.length - 1];
		if (!lastJob || !(job.flags & 2) && jobId >= getId(lastJob)) queue.push(job);
		else queue.splice(findInsertionIndex(jobId), 0, job);
		job.flags |= 1;
		queueFlush();
	}
}
function queueFlush() {
	if (!currentFlushPromise) currentFlushPromise = resolvedPromise.then(flushJobs);
}
function queuePostFlushCb(cb) {
	if (!isArray(cb)) {
		if (activePostFlushCbs && cb.id === -1) activePostFlushCbs.splice(postFlushIndex + 1, 0, cb);
		else if (!(cb.flags & 1)) {
			pendingPostFlushCbs.push(cb);
			cb.flags |= 1;
		}
	} else for (let i = 0; i < cb.length; i++) pendingPostFlushCbs.push(cb[i]);
	queueFlush();
}
function flushPreFlushCbs(instance, minUid, seen, i = flushIndex + 1) {
	seen = seen || /* @__PURE__ */ new Map();
	for (; i < queue.length; i++) {
		const cb = queue[i];
		if (cb && cb.flags & 2) {
			if (instance && cb.id !== instance.uid || minUid !== void 0 && !(cb.id >= minUid)) continue;
			if (checkRecursiveUpdates(seen, cb)) continue;
			queue.splice(i, 1);
			i = instance ? i - 1 : flushIndex;
			if (cb.flags & 4) cb.flags &= -2;
			cb();
			if (!(cb.flags & 4)) cb.flags &= -2;
		}
	}
}
function flushPostFlushCbs(seen, skip, minUid = 0) {
	if (pendingPostFlushCbs.length) {
		let cbs = pendingPostFlushCbs;
		let kept = 0;
		if (skip) {
			cbs = [];
			for (let i = 0; i < pendingPostFlushCbs.length; i++) {
				const cb = pendingPostFlushCbs[i];
				if (cb.i !== void 0 ? !cb.i || cb.i.uid < minUid : skip.has(cb)) pendingPostFlushCbs[kept++] = cb;
				else cbs.push(cb);
			}
		}
		const deduped = [...new Set(cbs)].sort((a, b) => getId(a) - getId(b));
		pendingPostFlushCbs.length = kept;
		if (activePostFlushCbs) {
			for (let i = 0; i < deduped.length; i++) activePostFlushCbs.push(deduped[i]);
			return;
		}
		activePostFlushCbs = deduped;
		seen = seen || /* @__PURE__ */ new Map();
		for (postFlushIndex = 0; postFlushIndex < activePostFlushCbs.length; postFlushIndex++) {
			const cb = activePostFlushCbs[postFlushIndex];
			if (checkRecursiveUpdates(seen, cb)) continue;
			if (cb.flags & 4) cb.flags &= -2;
			if (!(cb.flags & 8)) cb();
			cb.flags &= -2;
		}
		activePostFlushCbs = null;
		postFlushIndex = 0;
	}
}
var isFlushing = false;
function flushOnAppMount(fn, minUid) {
	if (isFlushing) {
		fn();
		return;
	}
	const queued = minUid === void 0 ? void 0 : new Set(pendingPostFlushCbs);
	fn();
	isFlushing = true;
	try {
		flushPreFlushCbs(void 0, minUid);
		flushPostFlushCbs(void 0, queued, minUid);
	} finally {
		isFlushing = false;
	}
}
var getId = (job) => job.id == null ? job.flags & 2 ? -1 : 1e400 : job.id;
function flushJobs(seen) {
	seen = seen || /* @__PURE__ */ new Map();
	const check = (job) => checkRecursiveUpdates(seen, job);
	try {
		for (flushIndex = 0; flushIndex < queue.length; flushIndex++) {
			const job = queue[flushIndex];
			if (job && !(job.flags & 8)) {
				if (check(job)) continue;
				if (job.flags & 4) job.flags &= -2;
				callWithErrorHandling(job, job.i, job.i ? 15 : 14);
				if (!(job.flags & 4)) job.flags &= -2;
			}
		}
	} finally {
		for (; flushIndex < queue.length; flushIndex++) {
			const job = queue[flushIndex];
			if (job) job.flags &= -2;
		}
		flushIndex = -1;
		queue.length = 0;
		flushPostFlushCbs(seen);
		currentFlushPromise = null;
		if (queue.length || pendingPostFlushCbs.length) flushJobs(seen);
	}
}
function checkRecursiveUpdates(seen, fn) {
	const count = seen.get(fn) || 0;
	if (count > RECURSION_LIMIT) {
		const instance = fn.i;
		const componentName = instance && getComponentName(instance.type);
		handleError(`Maximum recursive updates exceeded${componentName ? ` in component <${componentName}>` : ``}. This means you have a reactive effect that is mutating its own dependencies and thus recursively triggering itself. Possible sources include component template, render function, updated hook or watcher source function.`, null, 10);
		return true;
	}
	seen.set(fn, count + 1);
	return false;
}
var isHmrUpdating = false;
var setHmrUpdating = (v) => {
	try {
		return isHmrUpdating;
	} finally {
		isHmrUpdating = v;
	}
};
var hmrDirtyComponents = /* @__PURE__ */ new Map();
getGlobalThis().__VUE_HMR_RUNTIME__ = {
	createRecord: tryWrap(createRecord),
	rerender: tryWrap(rerender),
	reload: tryWrap(reload)
};
var map = /* @__PURE__ */ new Map();
function registerHMR(instance) {
	const id = instance.type.__hmrId;
	let record = map.get(id);
	if (!record) {
		createRecord(id, instance.type);
		record = map.get(id);
	}
	record.instances.add(instance);
}
function unregisterHMR(instance) {
	map.get(instance.type.__hmrId).instances.delete(instance);
}
function createRecord(id, initialDef) {
	if (map.has(id)) return false;
	map.set(id, {
		initialDef: normalizeClassComponent(initialDef),
		instances: /* @__PURE__ */ new Set()
	});
	return true;
}
function normalizeClassComponent(component) {
	return isClassComponent(component) ? component.__vccOpts : component;
}
function rerender(id, newRender) {
	const record = map.get(id);
	if (!record) return;
	record.initialDef.render = newRender;
	[...record.instances].forEach((instance) => {
		if (newRender) {
			instance.render = newRender;
			normalizeClassComponent(instance.type).render = newRender;
		}
		instance.renderCache = [];
		isHmrUpdating = true;
		if (!(instance.job.flags & 8)) instance.update();
		isHmrUpdating = false;
	});
}
function reload(id, newComp) {
	const record = map.get(id);
	if (!record) return;
	newComp = normalizeClassComponent(newComp);
	updateComponentDef(record.initialDef, newComp);
	const instances = [...record.instances];
	for (let i = 0; i < instances.length; i++) {
		const instance = instances[i];
		const oldComp = normalizeClassComponent(instance.type);
		let dirtyInstances = hmrDirtyComponents.get(oldComp);
		if (!dirtyInstances) {
			if (oldComp !== record.initialDef) updateComponentDef(oldComp, newComp);
			hmrDirtyComponents.set(oldComp, dirtyInstances = /* @__PURE__ */ new Set());
		}
		dirtyInstances.add(instance);
		instance.appContext.propsCache.delete(instance.type);
		instance.appContext.emitsCache.delete(instance.type);
		instance.appContext.optionsCache.delete(instance.type);
		if (instance.ceReload) {
			dirtyInstances.add(instance);
			instance.ceReload(newComp.styles);
			dirtyInstances.delete(instance);
		} else if (instance.parent) {
			const update = () => {
				if (!instance.scope.active) return;
				const pending = instance.asyncDep && !instance.asyncResolved ? instance : locateUnresolvedAsyncRoot(instance.parent);
				if (pending) {
					pending.asyncDep.catch(NOOP).then(() => {
						if (instance.scope.active && (pending.asyncResolved || !pending.scope.active)) queueJob(update);
					});
					return;
				}
				dirtyInstances = hmrDirtyComponents.get(oldComp);
				if (!dirtyInstances) hmrDirtyComponents.set(oldComp, dirtyInstances = /* @__PURE__ */ new Set());
				dirtyInstances.add(instance);
				isHmrUpdating = true;
				try {
					instance.parent.update();
				} finally {
					isHmrUpdating = false;
					dirtyInstances.delete(instance);
					queuePostFlushCb(() => hmrDirtyComponents.clear());
				}
			};
			queueJob(update);
		} else if (instance.appContext.reload) instance.appContext.reload();
		else if (typeof window !== "undefined") window.location.reload();
		else console.warn("[HMR] Root or manually mounted instance modified. Full reload required.");
		if (instance.root.ce && instance !== instance.root) instance.root.ce._removeChildStyle(oldComp);
	}
	queuePostFlushCb(() => {
		hmrDirtyComponents.clear();
	});
}
function updateComponentDef(oldComp, newComp) {
	extend(oldComp, newComp);
	for (const key in oldComp) if (key !== "__file" && !(key in newComp)) delete oldComp[key];
}
function tryWrap(fn) {
	return (id, arg) => {
		try {
			return fn(id, arg);
		} catch (e) {
			console.error(e);
			console.warn(`[HMR] Something went wrong during Vue component hot-reload. Full reload required.`);
		}
	};
}
var devtools$1;
var buffer = [];
var devtoolsNotInstalled = false;
function emit$1(event, ...args) {
	if (devtools$1) devtools$1.emit(event, ...args);
	else if (!devtoolsNotInstalled) buffer.push({
		event,
		args
	});
}
function setDevtoolsHook$1(hook, target) {
	var _a, _b;
	devtools$1 = hook;
	if (devtools$1) {
		devtools$1.enabled = true;
		buffer.forEach(({ event, args }) => devtools$1.emit(event, ...args));
		buffer = [];
	} else if (typeof window !== "undefined" && window.HTMLElement && !((_b = (_a = window.navigator) == null ? void 0 : _a.userAgent) == null ? void 0 : _b.includes("jsdom"))) {
		(target.__VUE_DEVTOOLS_HOOK_REPLAY__ = target.__VUE_DEVTOOLS_HOOK_REPLAY__ || []).push((newHook) => {
			setDevtoolsHook$1(newHook, target);
		});
		setTimeout(() => {
			if (!devtools$1) {
				target.__VUE_DEVTOOLS_HOOK_REPLAY__ = null;
				devtoolsNotInstalled = true;
				buffer = [];
			}
		}, 3e3);
	} else {
		devtoolsNotInstalled = true;
		buffer = [];
	}
}
function devtoolsInitApp(app, version) {
	emit$1("app:init", app, version, {
		Fragment,
		Text,
		Comment,
		Static
	});
}
function devtoolsUnmountApp(app) {
	emit$1("app:unmount", app);
}
var devtoolsComponentAdded = /* @__PURE__ */ createDevtoolsComponentHook("component:added");
var devtoolsComponentUpdated = /* @__PURE__ */ createDevtoolsComponentHook("component:updated");
var _devtoolsComponentRemoved = /* @__PURE__ */ createDevtoolsComponentHook("component:removed");
var devtoolsComponentRemoved = (component) => {
	if (devtools$1 && typeof devtools$1.cleanupBuffer === "function" && !devtools$1.cleanupBuffer(component)) _devtoolsComponentRemoved(component);
};
// @__NO_SIDE_EFFECTS__
function createDevtoolsComponentHook(hook) {
	return (component) => {
		emit$1(hook, component.appContext.app, component.uid, component.parent ? component.parent.uid : void 0, component);
	};
}
var devtoolsPerfStart = /* @__PURE__ */ createDevtoolsPerformanceHook("perf:start");
var devtoolsPerfEnd = /* @__PURE__ */ createDevtoolsPerformanceHook("perf:end");
function createDevtoolsPerformanceHook(hook) {
	return (component, type, time) => {
		emit$1(hook, component.appContext.app, component.uid, component, type, time);
	};
}
function devtoolsComponentEmit(component, event, params) {
	emit$1("component:emit", component.appContext.app, component, event, params);
}
var currentRenderingInstance = null;
var currentScopeId = null;
function setCurrentRenderingInstance(instance) {
	const prev = currentRenderingInstance;
	currentRenderingInstance = instance;
	currentScopeId = instance && instance.type.__scopeId || null;
	return prev;
}
function withCtx(fn, ctx = currentRenderingInstance, isNonScopedSlot) {
	if (!ctx) return fn;
	if (fn._n) return fn;
	const renderFnWithContext = (...args) => {
		if (renderFnWithContext._d) setBlockTracking(-1);
		const prevInstance = setCurrentRenderingInstance(ctx);
		const prevStackSize = blockStack.length;
		let res;
		try {
			res = fn(...args);
		} finally {
			for (let i = blockStack.length; i > prevStackSize; i--) closeBlock();
			setCurrentRenderingInstance(prevInstance);
			if (renderFnWithContext._d) setBlockTracking(1);
		}
		devtoolsComponentUpdated(ctx);
		return res;
	};
	renderFnWithContext._n = true;
	renderFnWithContext._c = true;
	renderFnWithContext._d = true;
	return renderFnWithContext;
}
function validateDirectiveName(name) {
	if (isBuiltInDirective(name)) warn$1("Do not use built-in directive ids as custom directive id: " + name);
}
function withDirectives(vnode, directives) {
	if (currentRenderingInstance === null) {
		warn$1(`withDirectives can only be used inside render functions.`);
		return vnode;
	}
	const instance = getComponentPublicInstance(currentRenderingInstance);
	const bindings = vnode.dirs || (vnode.dirs = []);
	for (let i = 0; i < directives.length; i++) {
		let [dir, value, arg, modifiers = EMPTY_OBJ] = directives[i];
		if (dir) {
			if (isFunction(dir)) dir = {
				mounted: dir,
				updated: dir
			};
			if (dir.deep) traverse(value);
			bindings.push({
				dir,
				instance,
				value,
				oldValue: void 0,
				arg,
				modifiers
			});
		}
	}
	return vnode;
}
function invokeDirectiveHook(vnode, prevVNode, instance, name) {
	let hookVNode = vnode;
	if (name === "beforeMount") vnode._mount = vnode;
	else if (name === "beforeUpdate") {
		const mount = prevVNode && prevVNode._mount;
		if (mount) {
			mount._latest = vnode;
			vnode._mount = mount;
		}
	} else if (name === "mounted") {
		const latest = vnode._latest;
		vnode._mount = vnode._latest = void 0;
		if (latest) {
			hookVNode = latest;
			latest._mount = void 0;
		}
	}
	const bindings = hookVNode.dirs;
	const oldBindings = prevVNode && prevVNode.dirs;
	for (let i = 0; i < bindings.length; i++) {
		let binding = bindings[i];
		if (oldBindings) binding.oldValue = oldBindings[i].value;
		else if (name === "mounted" && binding.oldValue !== void 0) binding = extend({}, binding, { oldValue: void 0 });
		let hook = binding.dir[name];
		if (hook) {
			pauseTracking();
			callWithAsyncErrorHandling(hook, instance, 8, [
				vnode.el,
				binding,
				hookVNode,
				prevVNode
			]);
			resetTracking();
		}
	}
}
function inject(key, defaultValue, treatDefaultAsFactory = false) {
	const instance = getCurrentInstance();
	if (instance || currentApp) {
		let provides = currentApp ? currentApp._context.provides : instance ? instance.parent == null || instance.ce ? instance.vnode.appContext && instance.vnode.appContext.provides : instance.parent.provides : void 0;
		if (provides && key in provides) return provides[key];
		else if (arguments.length > 1) return treatDefaultAsFactory && isFunction(defaultValue) ? defaultValue.call(instance && instance.proxy) : defaultValue;
		else warn$1(`injection "${String(key)}" not found.`);
	} else warn$1(`inject() can only be used inside setup() or functional components.`);
}
var ssrContextKey = /* @__PURE__ */ Symbol.for("v-scx");
var useSSRContext = () => {
	{
		const ctx = inject(ssrContextKey);
		if (!ctx) warn$1(`Server rendering context not provided. Make sure to only call useSSRContext() conditionally in the server build.`);
		return ctx;
	}
};
function watch(source, cb, options) {
	if (!isFunction(cb)) warn$1(`\`watch(fn, options?)\` signature has been moved to a separate API. Use \`watchEffect(fn, options?)\` instead. \`watch\` now only supports \`watch(source, cb, options?) signature.`);
	return doWatch(source, cb, options);
}
function doWatch(source, cb, options = EMPTY_OBJ) {
	const { immediate, deep, flush, once } = options;
	if (!cb) {
		if (immediate !== void 0) warn$1(`watch() "immediate" option is only respected when using the watch(source, callback, options?) signature.`);
		if (deep !== void 0) warn$1(`watch() "deep" option is only respected when using the watch(source, callback, options?) signature.`);
		if (once !== void 0) warn$1(`watch() "once" option is only respected when using the watch(source, callback, options?) signature.`);
	}
	const baseWatchOptions = extend({}, options);
	baseWatchOptions.onWarn = warn$1;
	const runsImmediately = cb && immediate || !cb && flush !== "post";
	let ssrCleanup;
	if (isInSSRComponentSetup) {
		if (flush === "sync") {
			const ctx = useSSRContext();
			ssrCleanup = ctx.__watcherHandles || (ctx.__watcherHandles = []);
		} else if (!runsImmediately) {
			const watchStopHandle = () => {};
			watchStopHandle.stop = NOOP;
			watchStopHandle.resume = NOOP;
			watchStopHandle.pause = NOOP;
			return watchStopHandle;
		}
	}
	let instance = currentInstance;
	let watcherJob;
	if (instance && getCurrentScope() !== instance.scope) {
		if (instance.scope.active) {
			const ownerScope = instance.scope.run(() => new EffectScope());
			ownerScope.run(() => onScopeDispose(() => Promise.resolve().then(() => {
				instance = null;
				if (watcherJob) watcherJob.i = null;
			})));
			baseWatchOptions.onStop = () => ownerScope.stop();
		} else instance = null;
	}
	baseWatchOptions.call = (fn, type, args) => callWithAsyncErrorHandling(fn, instance, type, args);
	let isPre = false;
	if (flush === "post") baseWatchOptions.scheduler = (job) => {
		job.i = instance;
		queuePostRenderEffect(job, instance && instance.suspense);
	};
	else if (flush !== "sync") {
		isPre = true;
		baseWatchOptions.scheduler = (job, isFirstRun) => {
			if (isFirstRun) job();
			else queueJob(job);
		};
	}
	baseWatchOptions.augmentJob = (job) => {
		watcherJob = job;
		if (cb) job.flags |= 4;
		if (isPre) {
			job.flags |= 2;
			if (instance) {
				job.id = instance.uid;
				job.i = instance;
			}
		}
	};
	const watchHandle = watch$1(source, cb, baseWatchOptions);
	if (isInSSRComponentSetup) {
		if (ssrCleanup) ssrCleanup.push(watchHandle);
		else if (runsImmediately) watchHandle();
	}
	return watchHandle;
}
var TeleportEndKey = /* @__PURE__ */ Symbol("_vte");
var isTeleport = (type) => type.__isTeleport;
var leaveCbKey = /* @__PURE__ */ Symbol("_leaveCb");
function findNonCommentChild(children) {
	let child = children[0];
	if (children.length > 1) {
		let hasFound = false;
		for (const c of children) if (c.type !== Comment) {
			if (hasFound) {
				warn$1("<transition> can only be used on a single element or component. Use <transition-group> for lists.");
				break;
			}
			child = c;
			hasFound = true;
		}
	}
	return child;
}
function getInnerChild$1(vnode) {
	if (!isKeepAlive(vnode)) {
		if (isTeleport(vnode.type) && vnode.children) return findNonCommentChild(vnode.children);
		return vnode;
	}
	if (vnode.component) return vnode.component.subTree;
	const { shapeFlag, children } = vnode;
	if (children) {
		if (shapeFlag & 16) return children[0];
		if (shapeFlag & 32 && isFunction(children.default)) return children.default();
	}
}
function setTransitionHooks(vnode, hooks) {
	if (vnode.shapeFlag & 6 && vnode.component) {
		vnode.transition = hooks;
		const subTree = vnode.component.subTree;
		setTransitionHooks(isTeleport(subTree.type) ? getInnerChild$1(subTree) || subTree : subTree, hooks);
	} else if (vnode.shapeFlag & 128) {
		const suspense = vnode.suspense;
		if (suspense) {
			const branch = suspense.isHydrating ? suspense.pendingBranch : suspense.activeBranch;
			if (branch) setTransitionHooks(branch, hooks.clone(branch));
		} else {
			vnode.ssContent.transition = hooks.clone(vnode.ssContent);
			vnode.ssFallback.transition = hooks.clone(vnode.ssFallback);
		}
	} else {
		vnode.transition = hooks;
		if (vnode.type === Fragment && isArray(vnode.children)) {
			const child = filterSingleRoot(vnode.children, false);
			if (child) setTransitionHooks(child, hooks);
		}
	}
}
function getTransitionRoot(vnode) {
	if (vnode.component) return getTransitionRoot(vnode.component.subTree);
	if (vnode.type === Fragment) {
		const child = isArray(vnode.children) && filterSingleRoot(vnode.children, false);
		return child ? getTransitionRoot(child) : void 0;
	}
	if (vnode.type !== Comment) return vnode;
}
// @__NO_SIDE_EFFECTS__
function defineComponent(options, extraOptions) {
	return isFunction(options) ? /* @__PURE__ */ (() => extend({ name: options.name }, extraOptions, { setup: options }))() : options;
}
function markAsyncBoundary(instance) {
	instance.ids = [
		instance.ids[0] + instance.ids[2]++ + "-",
		0,
		0
	];
}
var knownTemplateRefs = /* @__PURE__ */ new WeakSet();
function isTemplateRefKey(refs, key) {
	let desc;
	return !!((desc = Object.getOwnPropertyDescriptor(refs, key)) && !desc.configurable);
}
var pendingSetRefMap = /* @__PURE__ */ new WeakMap();
function setRef(rawRef, oldRawRef, parentSuspense, vnode, isUnmount = false) {
	if (isArray(rawRef)) {
		rawRef.forEach((r, i) => setRef(r, oldRawRef && (isArray(oldRawRef) ? oldRawRef[i] : oldRawRef), parentSuspense, vnode, isUnmount));
		return;
	}
	if (isAsyncWrapper(vnode) && !isUnmount) {
		if (vnode.shapeFlag & 512 && vnode.type.__asyncResolved && vnode.component.subTree.component) setRef(rawRef, oldRawRef, parentSuspense, vnode.component.subTree);
		return;
	}
	const refValue = vnode.shapeFlag & 4 ? getComponentPublicInstance(vnode.component) : vnode.el;
	const value = isUnmount ? null : refValue;
	const { i: owner, r: ref } = rawRef;
	if (!owner) {
		warn$1(`Missing ref owner context. ref cannot be used on hoisted vnodes. A vnode with ref must be created inside the render function.`);
		return;
	}
	const oldRef = oldRawRef && oldRawRef.r;
	const refs = owner.refs === EMPTY_OBJ ? owner.refs = {} : owner.refs;
	const setupState = owner.setupState;
	const rawSetupState = /* @__PURE__ */ toRaw(setupState);
	const canSetSetupRef = setupState === EMPTY_OBJ ? NO : (key) => {
		if (hasOwn(rawSetupState, key) && !/* @__PURE__ */ isRef(rawSetupState[key])) warn$1(`Template ref "${key}" used on a non-ref value. It will not work in the production build.`);
		if (knownTemplateRefs.has(rawSetupState[key])) return false;
		if (isTemplateRefKey(refs, key)) return false;
		return hasOwn(rawSetupState, key);
	};
	const canSetRef = (ref2, key) => {
		if (knownTemplateRefs.has(ref2)) return false;
		if (key && isTemplateRefKey(refs, key)) return false;
		return true;
	};
	if (oldRef != null && oldRef !== ref) {
		invalidatePendingSetRef(oldRawRef);
		if (isString(oldRef)) {
			refs[oldRef] = null;
			if (canSetSetupRef(oldRef)) setupState[oldRef] = null;
		} else if (/* @__PURE__ */ isRef(oldRef)) {
			const oldRawRefAtom = oldRawRef;
			if (canSetRef(oldRef, oldRawRefAtom.k)) oldRef.value = null;
			if (oldRawRefAtom.k) refs[oldRawRefAtom.k] = null;
		}
	}
	if (isFunction(ref)) callWithErrorHandling(ref, owner, 12, [value, refs]);
	else {
		const _isString = isString(ref);
		const _isRef = /* @__PURE__ */ isRef(ref);
		if (_isString || _isRef) {
			const doSet = () => {
				if (rawRef.f) {
					const existing = _isString ? canSetSetupRef(ref) ? setupState[ref] : refs[ref] : canSetRef(ref) || !rawRef.k ? ref.value : refs[rawRef.k];
					if (isUnmount) isArray(existing) && remove(existing, refValue);
					else if (!isArray(existing)) {
						if (_isString) {
							refs[ref] = [refValue];
							if (canSetSetupRef(ref)) setupState[ref] = refs[ref];
						} else {
							const newVal = [refValue];
							if (canSetRef(ref, rawRef.k)) ref.value = newVal;
							if (rawRef.k) refs[rawRef.k] = newVal;
						}
					} else if (!existing.includes(refValue)) existing.push(refValue);
				} else if (_isString) {
					refs[ref] = value;
					if (canSetSetupRef(ref)) setupState[ref] = value;
				} else if (_isRef) {
					if (canSetRef(ref, rawRef.k)) ref.value = value;
					if (rawRef.k) refs[rawRef.k] = value;
				} else warn$1("Invalid template ref type:", ref, `(${typeof ref})`);
			};
			if (value) {
				const job = () => {
					doSet();
					pendingSetRefMap.delete(rawRef);
				};
				job.id = -1;
				pendingSetRefMap.set(rawRef, job);
				queuePostRenderEffect(job, parentSuspense);
			} else {
				invalidatePendingSetRef(rawRef);
				doSet();
			}
		} else warn$1("Invalid template ref type:", ref, `(${typeof ref})`);
	}
}
function invalidatePendingSetRef(rawRef) {
	const pendingSetRef = pendingSetRefMap.get(rawRef);
	if (pendingSetRef) {
		pendingSetRef.flags |= 8;
		pendingSetRefMap.delete(rawRef);
	}
}
getGlobalThis().requestIdleCallback;
getGlobalThis().cancelIdleCallback;
var isAsyncWrapper = (i) => !!i.type.__asyncLoader;
var isKeepAlive = (vnode) => vnode.type.__isKeepAlive;
function injectHook(type, hook, target = currentInstance, prepend = false) {
	if (target) {
		const hooks = target[type] || (target[type] = []);
		const wrappedHook = hook.__weh || (hook.__weh = (...args) => {
			pauseTracking();
			const reset = setCurrentInstance(target);
			const res = callWithAsyncErrorHandling(hook, target, type, args);
			reset();
			resetTracking();
			return res;
		});
		if (prepend) hooks.unshift(wrappedHook);
		else hooks.push(wrappedHook);
		return wrappedHook;
	} else warn$1(`${toHandlerKey(ErrorTypeStrings$1[type].replace(/ hook$/, ""))} is called when there is no active component instance to be associated with. Lifecycle injection APIs can only be used during execution of setup(). If you are using async setup(), make sure to register lifecycle hooks before the first await statement.`);
}
var createHook = (lifecycle) => (hook, target = currentInstance) => {
	if (!isInSSRComponentSetup || lifecycle === "sp") injectHook(lifecycle, (...args) => hook(...args), target);
};
var onMounted = createHook("m");
var onBeforeUnmount = createHook("bum");
var NULL_DYNAMIC_COMPONENT = /* @__PURE__ */ Symbol.for("v-ndc");
function renderList(source, renderItem, cache, index) {
	let ret;
	const cached = cache && cache[index];
	const sourceIsArray = isArray(source);
	if (sourceIsArray || isString(source)) {
		const sourceIsReactiveArray = sourceIsArray && /* @__PURE__ */ isReactive(source);
		let needsWrap = false;
		let isReadonlySource = false;
		if (sourceIsReactiveArray) {
			needsWrap = !/* @__PURE__ */ isShallow(source);
			isReadonlySource = /* @__PURE__ */ isReadonly(source);
			source = shallowReadArray(source);
		}
		ret = new Array(source.length);
		for (let i = 0, l = source.length; i < l; i++) ret[i] = renderItem(needsWrap ? isReadonlySource ? toReadonly(toReactive(source[i])) : toReactive(source[i]) : source[i], i, void 0, cached && cached[i]);
	} else if (typeof source === "number") {
		if (!Number.isInteger(source) || source < 0) {
			warn$1(`The v-for range expects a positive integer value but got ${source}.`);
			ret = [];
		} else {
			ret = new Array(source);
			for (let i = 0; i < source; i++) ret[i] = renderItem(i + 1, i, void 0, cached && cached[i]);
		}
	} else if (isObject(source)) {
		if (source[Symbol.iterator]) ret = Array.from(source, (item, i) => renderItem(item, i, void 0, cached && cached[i]));
		else {
			const keys = Object.keys(source);
			ret = new Array(keys.length);
			for (let i = 0, l = keys.length; i < l; i++) {
				const key = keys[i];
				ret[i] = renderItem(source[key], key, i, cached && cached[i]);
			}
		}
	} else ret = [];
	if (cache) cache[index] = ret;
	return ret;
}
var getPublicInstance = (i) => {
	if (!i) return null;
	if (isStatefulComponent(i)) return getComponentPublicInstance(i);
	return getPublicInstance(i.parent);
};
var resolveDevRootEl = (vnode) => {
	let found = false;
	while (true) {
		if (vnode.patchFlag > 0 && vnode.patchFlag & 2048) {
			const root = filterSingleRoot(vnode.children);
			if (!root) return;
			vnode = root;
			found = true;
			continue;
		}
		const component = vnode.component;
		if (component && component.subTree) {
			vnode = component.subTree;
			continue;
		}
		const suspense = vnode.suspense;
		if (suspense && suspense.activeBranch) {
			vnode = suspense.activeBranch;
			continue;
		}
		return found ? vnode.el : void 0;
	}
};
var getDevRootFragmentEl = (i) => {
	const el = i.subTree && resolveDevRootEl(i.subTree);
	return el === void 0 ? i.vnode.el : el;
};
var publicPropertiesMap = /* @__PURE__ */ extend(/* @__PURE__ */ Object.create(null), {
	$: (i) => i,
	$el: (i) => getDevRootFragmentEl(i),
	$data: (i) => i.data,
	$props: (i) => /* @__PURE__ */ shallowReadonly(i.props),
	$attrs: (i) => /* @__PURE__ */ shallowReadonly(i.attrs),
	$slots: (i) => /* @__PURE__ */ shallowReadonly(i.slots),
	$refs: (i) => /* @__PURE__ */ shallowReadonly(i.refs),
	$parent: (i) => getPublicInstance(i.parent),
	$root: (i) => getPublicInstance(i.root),
	$host: (i) => i.ce,
	$emit: (i) => i.emit,
	$options: (i) => i.type,
	$forceUpdate: (i) => i.f || (i.f = () => {
		queueJob(i.update);
	}),
	$nextTick: (i) => i.n || (i.n = nextTick.bind(i.proxy)),
	$watch: (i) => NOOP
});
var isReservedPrefix = (key) => key === "_" || key === "$";
var hasSetupBinding = (state, key) => state !== EMPTY_OBJ && !state.__isScriptSetup && hasOwn(state, key);
var PublicInstanceProxyHandlers = {
	get({ _: instance }, key) {
		if (key === "__v_skip") return true;
		const { ctx, setupState, data, props, accessCache, type, appContext } = instance;
		if (key === "__isVue") return true;
		if (key[0] !== "$") {
			const n = accessCache[key];
			if (n !== void 0) switch (n) {
				case 1: return setupState[key];
				case 2: return data[key];
				case 4: return ctx[key];
				case 3: return props[key];
			}
			else if (hasSetupBinding(setupState, key)) {
				accessCache[key] = 1;
				return setupState[key];
			} else if (hasOwn(props, key)) {
				accessCache[key] = 3;
				return props[key];
			} else if (ctx !== EMPTY_OBJ && hasOwn(ctx, key)) {
				accessCache[key] = 4;
				return ctx[key];
			} else accessCache[key] = 0;
		}
		const publicGetter = publicPropertiesMap[key];
		let cssModule, globalProperties;
		if (publicGetter) {
			if (key === "$attrs") {
				track(instance.attrs, "get", "");
				markAttrsAccessed();
			} else if (key === "$slots") track(instance, "get", key);
			return publicGetter(instance);
		} else if ((cssModule = type.__cssModules) && (cssModule = cssModule[key])) return cssModule;
		else if (ctx !== EMPTY_OBJ && hasOwn(ctx, key)) {
			accessCache[key] = 4;
			return ctx[key];
		} else if (globalProperties = appContext.config.globalProperties, hasOwn(globalProperties, key)) return globalProperties[key];
		else if (currentRenderingInstance && (!isString(key) || key.indexOf("__v") !== 0)) {
			if (data !== EMPTY_OBJ && isReservedPrefix(key[0]) && hasOwn(data, key)) warn$1(`Property ${JSON.stringify(key)} must be accessed via $data because it starts with a reserved character ("$" or "_") and is not proxied on the render context.`);
			else if (instance === currentRenderingInstance) warn$1(`Property ${JSON.stringify(key)} was accessed during render but is not defined on instance.`);
		}
	},
	set({ _: instance }, key, value) {
		const { data, setupState, ctx } = instance;
		if (hasSetupBinding(setupState, key)) {
			setupState[key] = value;
			return true;
		} else if (setupState.__isScriptSetup && hasOwn(setupState, key)) {
			warn$1(`Cannot mutate <script setup> binding "${key}" from Options API.`);
			return false;
		} else if (hasOwn(instance.props, key)) {
			warn$1(`Attempting to mutate prop "${key}". Props are readonly.`);
			return false;
		}
		if (key[0] === "$" && key.slice(1) in instance) {
			warn$1(`Attempting to mutate public property "${key}". Properties starting with $ are reserved and readonly.`);
			return false;
		} else if (key in instance.appContext.config.globalProperties) Object.defineProperty(ctx, key, {
			enumerable: true,
			configurable: true,
			value
		});
		else ctx[key] = value;
		return true;
	},
	has({ _: { data, setupState, accessCache, ctx, appContext, props, type } }, key) {
		let cssModules;
		return !!(accessCache[key] || hasSetupBinding(setupState, key) || hasOwn(props, key) || hasOwn(ctx, key) || hasOwn(publicPropertiesMap, key) || hasOwn(appContext.config.globalProperties, key) || (cssModules = type.__cssModules) && cssModules[key]);
	},
	defineProperty(target, key, descriptor) {
		if (descriptor.get != null) target._.accessCache[key] = 0;
		else if (hasOwn(descriptor, "value")) this.set(target, key, descriptor.value, null);
		return Reflect.defineProperty(target, key, descriptor);
	}
};
PublicInstanceProxyHandlers.ownKeys = (target) => {
	warn$1(`Avoid app logic that relies on enumerating keys on a component instance. The keys will be empty in production mode to avoid performance overhead.`);
	return Reflect.ownKeys(target);
};
function createDevRenderContext(instance) {
	const target = {};
	Object.defineProperty(target, `_`, {
		configurable: true,
		enumerable: false,
		get: () => instance
	});
	Object.keys(publicPropertiesMap).forEach((key) => {
		Object.defineProperty(target, key, {
			configurable: true,
			enumerable: false,
			get: () => publicPropertiesMap[key](instance),
			set: NOOP
		});
	});
	return target;
}
function exposePropsOnRenderContext(instance) {
	const { ctx, propsOptions: [propsOptions] } = instance;
	if (propsOptions) Object.keys(propsOptions).forEach((key) => {
		Object.defineProperty(ctx, key, {
			enumerable: true,
			configurable: true,
			get: () => instance.props[key],
			set: NOOP
		});
	});
}
function exposeSetupStateOnRenderContext(instance) {
	const { ctx, setupState } = instance;
	Object.keys(/* @__PURE__ */ toRaw(setupState)).forEach((key) => {
		if (!setupState.__isScriptSetup) {
			if (isReservedPrefix(key[0])) {
				warn$1(`setup() return property ${JSON.stringify(key)} should not start with "$" or "_" which are reserved prefixes for Vue internals.`);
				return;
			}
			Object.defineProperty(ctx, key, {
				enumerable: true,
				configurable: true,
				get: () => setupState[key],
				set: NOOP
			});
		}
	});
}
function createAppContext() {
	return {
		app: null,
		config: {
			isNativeTag: NO,
			performance: false,
			globalProperties: {},
			optionMergeStrategies: {},
			errorHandler: void 0,
			warnHandler: void 0,
			compilerOptions: {}
		},
		mixins: [],
		components: {},
		directives: {},
		provides: /* @__PURE__ */ Object.create(null),
		optionsCache: /* @__PURE__ */ new WeakMap(),
		propsCache: /* @__PURE__ */ new WeakMap(),
		emitsCache: /* @__PURE__ */ new WeakMap()
	};
}
var uid$1 = 0;
function createAppAPI(render, hydrate) {
	return function createApp(rootComponent, rootProps = null) {
		if (!isFunction(rootComponent)) rootComponent = extend({}, rootComponent);
		if (rootProps != null && !isObject(rootProps)) {
			warn$1(`root props passed to app.mount() must be an object.`);
			rootProps = null;
		}
		const context = createAppContext();
		const installedPlugins = /* @__PURE__ */ new WeakSet();
		const pluginCleanupFns = [];
		let isMounted = false;
		const app = context.app = {
			_uid: uid$1++,
			_component: rootComponent,
			_props: rootProps,
			_container: null,
			_context: context,
			_instance: null,
			version,
			get config() {
				return context.config;
			},
			set config(v) {
				warn$1(`app.config cannot be replaced. Modify individual options instead.`);
			},
			use(plugin, ...options) {
				if (installedPlugins.has(plugin)) warn$1(`Plugin has already been applied to target app.`);
				else if (plugin && isFunction(plugin.install)) {
					installedPlugins.add(plugin);
					plugin.install(app, ...options);
				} else if (isFunction(plugin)) {
					installedPlugins.add(plugin);
					plugin(app, ...options);
				} else warn$1(`A plugin must either be a function or an object with an "install" function.`);
				return app;
			},
			mixin(mixin) {
				warn$1("Mixins are only available in builds supporting Options API");
				return app;
			},
			component(name, component) {
				validateComponentName(name, context.config);
				if (!component) return context.components[name];
				if (context.components[name]) warn$1(`Component "${name}" has already been registered in target app.`);
				context.components[name] = component;
				return app;
			},
			directive(name, directive) {
				validateDirectiveName(name);
				if (!directive) return context.directives[name];
				if (context.directives[name]) warn$1(`Directive "${name}" has already been registered in target app.`);
				context.directives[name] = directive;
				return app;
			},
			mount(rootContainer, isHydrate, namespace) {
				if (!isMounted) {
					if (rootContainer.__vue_app__) warn$1(`There is already an app instance mounted on the host container.
 If you want to mount another app on the same host container, you need to unmount the previous app by calling \`app.unmount()\` first.`);
					const vnode = app._ceVNode || createVNode(rootComponent, rootProps);
					vnode.appContext = context;
					if (namespace === true) namespace = "svg";
					else if (namespace === false) namespace = void 0;
					context.reload = () => {
						const cloned = cloneVNode(vnode);
						cloned.el = null;
						render(cloned, rootContainer, namespace);
					};
					if (isHydrate && hydrate) hydrate(vnode, rootContainer);
					else render(vnode, rootContainer, namespace);
					isMounted = true;
					app._container = rootContainer;
					rootContainer.__vue_app__ = app;
					app._instance = vnode.component;
					devtoolsInitApp(app, version);
					return getComponentPublicInstance(vnode.component);
				} else warn$1(`App has already been mounted.
If you want to remount the same app, move your app creation logic into a factory function and create fresh app instances for each mount - e.g. \`const createMyApp = () => createApp(App)\``);
			},
			onUnmount(cleanupFn) {
				if (typeof cleanupFn !== "function") warn$1(`Expected function as first argument to app.onUnmount(), but got ${typeof cleanupFn}`);
				pluginCleanupFns.push(cleanupFn);
			},
			unmount() {
				if (isMounted) {
					callWithAsyncErrorHandling(pluginCleanupFns, app._instance, 16);
					render(null, app._container);
					app._instance = null;
					devtoolsUnmountApp(app);
					delete app._container.__vue_app__;
				} else warn$1(`Cannot unmount an app that is not mounted.`);
			},
			provide(key, value) {
				if (key in context.provides) {
					if (hasOwn(context.provides, key)) warn$1(`App already provides property with key "${String(key)}". It will be overwritten with the new value.`);
					else warn$1(`App already provides property with key "${String(key)}" inherited from its parent element. It will be overwritten with the new value.`);
				}
				context.provides[key] = value;
				return app;
			},
			runWithContext(fn) {
				const lastApp = currentApp;
				currentApp = app;
				try {
					return fn();
				} finally {
					currentApp = lastApp;
				}
			}
		};
		return app;
	};
}
var currentApp = null;
var getModelModifiers = (props, modelName) => {
	return modelName === "modelValue" || modelName === "model-value" ? props.modelModifiers : props[`${modelName}Modifiers`] || props[`${camelize(modelName)}Modifiers`] || props[`${hyphenate(modelName)}Modifiers`];
};
function emit(instance, event, ...rawArgs) {
	if (instance.isUnmounted) return;
	const props = instance.vnode.props || EMPTY_OBJ;
	{
		const { emitsOptions, propsOptions: [propsOptions] } = instance;
		if (emitsOptions) {
			if (!(event in emitsOptions) && true) {
				if (!propsOptions || !(toHandlerKey(camelize(event)) in propsOptions)) warn$1(`Component emitted event "${event}" but it is neither declared in the emits option nor as an "${toHandlerKey(camelize(event))}" prop.`);
			} else {
				const validator = emitsOptions[event];
				if (isFunction(validator)) {
					if (!validator(...rawArgs)) warn$1(`Invalid event arguments: event validation failed for event "${event}".`);
				}
			}
		}
	}
	let args = rawArgs;
	const isModelListener = event.startsWith("update:");
	const modifiers = isModelListener && getModelModifiers(props, event.slice(7));
	if (modifiers) {
		if (modifiers.trim) args = rawArgs.map((a) => isString(a) ? a.trim() : a);
		if (modifiers.number) args = args.map(looseToNumber);
	}
	devtoolsComponentEmit(instance, event, args);
	{
		const lowerCaseEvent = event.toLowerCase();
		if (lowerCaseEvent !== event && props[toHandlerKey(lowerCaseEvent)]) warn$1(`Event "${lowerCaseEvent}" is emitted in component ${formatComponentName(instance, instance.type)} but the handler is registered for "${event}". Note that HTML attributes are case-insensitive and you cannot use v-on to listen to camelCase events when using in-DOM templates. You should probably use "${hyphenate(event)}" instead of "${event}".`);
	}
	let handlerName;
	let handler = props[handlerName = toHandlerKey(event)] || props[handlerName = toHandlerKey(camelize(event))];
	if (!handler && isModelListener) handler = props[handlerName = toHandlerKey(hyphenate(event))];
	if (handler) callWithAsyncErrorHandling(handler, instance, 6, args);
	const onceHandler = props[handlerName + `Once`];
	if (onceHandler) {
		if (!instance.emitted) instance.emitted = {};
		else if (instance.emitted[handlerName]) return;
		instance.emitted[handlerName] = true;
		callWithAsyncErrorHandling(onceHandler, instance, 6, args);
	}
}
function normalizeEmitsOptions(comp, appContext, asMixin = false) {
	const cache = appContext.emitsCache;
	const cached = cache.get(comp);
	if (cached !== void 0) return cached;
	const raw = comp.emits;
	let normalized = {};
	if (!raw && true) {
		if (isObject(comp)) cache.set(comp, null);
		return null;
	}
	if (isArray(raw)) raw.forEach((key) => normalized[key] = null);
	else extend(normalized, raw);
	if (isObject(comp)) cache.set(comp, normalized);
	return normalized;
}
function isEmitListener(options, key) {
	if (!options || !isOn(key)) return false;
	key = key.slice(2);
	key = key === "Once" ? key : key.replace(/Once$/, "");
	return hasOwn(options, key[0].toLowerCase() + key.slice(1)) || hasOwn(options, hyphenate(key)) || hasOwn(options, key);
}
var accessedAttrs = false;
function markAttrsAccessed() {
	accessedAttrs = true;
}
function renderComponentRoot(instance) {
	const { type: Component, vnode, proxy, withProxy, propsOptions: [propsOptions], slots, attrs, emit, render, renderCache, props, data, setupState, ctx, inheritAttrs } = instance;
	const prev = setCurrentRenderingInstance(instance);
	let result;
	let fallthroughAttrs;
	accessedAttrs = false;
	try {
		if (vnode.shapeFlag & 4) {
			const proxyToUse = withProxy || proxy;
			const thisProxy = setupState.__isScriptSetup ? new Proxy(proxyToUse, { get(target, key, receiver) {
				warn$1(`Property '${String(key)}' was accessed via 'this'. Avoid using 'this' in templates.`);
				return Reflect.get(target, key, receiver);
			} }) : proxyToUse;
			result = normalizeVNode(render.call(thisProxy, proxyToUse, renderCache, /* @__PURE__ */ shallowReadonly(props), setupState, data, ctx));
			fallthroughAttrs = attrs;
		} else {
			const render2 = Component;
			if (attrs === props) markAttrsAccessed();
			result = normalizeVNode(render2.length > 1 ? render2(/* @__PURE__ */ shallowReadonly(props), {
				get attrs() {
					markAttrsAccessed();
					return /* @__PURE__ */ shallowReadonly(attrs);
				},
				slots,
				emit
			}) : render2(/* @__PURE__ */ shallowReadonly(props), null));
			fallthroughAttrs = Component.props ? attrs : getFunctionalFallthrough(attrs);
		}
	} catch (err) {
		blockStack.length = 0;
		handleError(err, instance, 1);
		result = createVNode(Comment);
	}
	let root = result;
	let setRoot = void 0;
	if (result.patchFlag > 0 && result.patchFlag & 2048) [root, setRoot] = getChildRoot(result);
	if (fallthroughAttrs && inheritAttrs !== false) {
		const keys = Object.keys(fallthroughAttrs);
		const { shapeFlag } = root;
		if (keys.length) {
			if (shapeFlag & 7) {
				if (propsOptions && keys.some(isModelListener)) fallthroughAttrs = filterModelListeners(fallthroughAttrs, propsOptions);
				root = cloneVNode(root, fallthroughAttrs, false, true);
			} else if (!accessedAttrs && root.type !== Comment) {
				const allAttrs = Object.keys(attrs);
				const eventAttrs = [];
				const extraAttrs = [];
				for (let i = 0, l = allAttrs.length; i < l; i++) {
					const key = allAttrs[i];
					if (isOn(key)) {
						if (!isModelListener(key)) eventAttrs.push(key[2].toLowerCase() + key.slice(3));
					} else extraAttrs.push(key);
				}
				if (extraAttrs.length) warn$1(`Extraneous non-props attributes (${extraAttrs.join(", ")}) were passed to component but could not be automatically inherited because component renders fragment or text or teleport root nodes.`);
				if (eventAttrs.length) warn$1(`Extraneous non-emits event listeners (${eventAttrs.join(", ")}) were passed to component but could not be automatically inherited because component renders fragment or text root nodes. If the listener is intended to be a component custom event listener only, declare it using the "emits" option.`);
			}
		}
	}
	if (vnode.dirs) {
		if (!isElementRoot(root)) warn$1(`Runtime directive used on component with non-element root node. The directives will not function as intended.`);
		root = cloneVNode(root, null, false, true);
		root.dirs = root.dirs ? root.dirs.concat(vnode.dirs) : vnode.dirs;
	}
	if (vnode.transition) {
		const child = isTeleport(root.type) ? getInnerChild$1(root) || root : root;
		if (!isElementRoot(child)) warn$1(`Component inside <Transition> renders non-element root node that cannot be animated.`);
		setTransitionHooks(child, vnode.transition);
	}
	if (setRoot) setRoot(root);
	else result = root;
	setCurrentRenderingInstance(prev);
	return result;
}
var getChildRoot = (vnode) => {
	const rawChildren = vnode.children;
	const dynamicChildren = vnode.dynamicChildren;
	const childRoot = filterSingleRoot(rawChildren, false);
	if (!childRoot) return [vnode, void 0];
	else if (childRoot.patchFlag > 0 && childRoot.patchFlag & 2048) return getChildRoot(childRoot);
	const index = rawChildren.indexOf(childRoot);
	const dynamicIndex = dynamicChildren ? dynamicChildren.indexOf(childRoot) : -1;
	const setRoot = (updatedRoot) => {
		rawChildren[index] = updatedRoot;
		if (dynamicChildren) {
			if (dynamicIndex > -1) dynamicChildren[dynamicIndex] = updatedRoot;
			else if (updatedRoot.patchFlag > 0) vnode.dynamicChildren = [...dynamicChildren, updatedRoot];
		}
	};
	return [normalizeVNode(childRoot), setRoot];
};
function filterSingleRoot(children, recurse = true) {
	let singleRoot;
	for (let i = 0; i < children.length; i++) {
		const child = children[i];
		if (isVNode(child)) {
			if (child.type !== Comment || child.children === "v-if") {
				if (singleRoot) return;
				else {
					singleRoot = child;
					if (recurse && singleRoot.patchFlag > 0 && singleRoot.patchFlag & 2048) return filterSingleRoot(singleRoot.children);
				}
			}
		} else return;
	}
	return singleRoot;
}
var getFunctionalFallthrough = (attrs) => {
	let res;
	for (const key in attrs) if (key === "class" || key === "style" || isOn(key)) (res || (res = {}))[key] = attrs[key];
	return res;
};
var filterModelListeners = (attrs, props) => {
	const res = {};
	for (const key in attrs) if (!isModelListener(key) || !(key.slice(9) in props)) res[key] = attrs[key];
	return res;
};
var isElementRoot = (vnode) => {
	return vnode.shapeFlag & 7 || vnode.type === Comment;
};
function shouldUpdateComponent(prevVNode, nextVNode, optimized) {
	const { props: prevProps, children: prevChildren, component } = prevVNode;
	const { props: nextProps, children: nextChildren, patchFlag } = nextVNode;
	const emits = component.emitsOptions;
	if ((prevChildren || nextChildren) && isHmrUpdating) return true;
	if (nextVNode.dirs || nextVNode.transition) return true;
	if (optimized && patchFlag >= 0) {
		if (patchFlag & 1024) return true;
		if (patchFlag & 16) {
			if (!prevProps) return !!nextProps;
			return hasPropsChanged(prevProps, nextProps, emits);
		} else if (patchFlag & 8) {
			const dynamicProps = nextVNode.dynamicProps;
			for (let i = 0; i < dynamicProps.length; i++) {
				const key = dynamicProps[i];
				if (hasPropValueChanged(nextProps, prevProps, key) && !isEmitListener(emits, key)) return true;
			}
		}
	} else {
		if (prevChildren || nextChildren) {
			if (!nextChildren || !nextChildren.$stable) return true;
		}
		if (prevProps === nextProps) return false;
		if (!prevProps) return !!nextProps;
		if (!nextProps) return true;
		return hasPropsChanged(prevProps, nextProps, emits);
	}
	return false;
}
function hasPropsChanged(prevProps, nextProps, emitsOptions) {
	const nextKeys = Object.keys(nextProps);
	if (nextKeys.length !== Object.keys(prevProps).length) return true;
	for (let i = 0; i < nextKeys.length; i++) {
		const key = nextKeys[i];
		if (!hasOwn(prevProps, key) || hasPropValueChanged(nextProps, prevProps, key) && !isEmitListener(emitsOptions, key)) return true;
	}
	return false;
}
function hasPropValueChanged(nextProps, prevProps, key) {
	const nextProp = nextProps[key];
	const prevProp = prevProps[key];
	if (key === "style" && isObject(nextProp) && isObject(prevProp)) return !looseEqual(nextProp, prevProp);
	return nextProp !== prevProp;
}
function updateHOCHostEl({ vnode, parent, suspense }, el) {
	while (parent) {
		const root = parent.subTree;
		if (root.suspense && root.suspense.activeBranch === vnode) {
			root.suspense.vnode.el = root.el = el;
			vnode = root;
		}
		if (root === vnode) {
			(vnode = parent.vnode).el = el;
			parent = parent.parent;
		} else break;
	}
	if (suspense && suspense.activeBranch === vnode) suspense.vnode.el = el;
}
var internalObjectProto = {};
var createInternalObject = () => Object.create(internalObjectProto);
var isInternalObject = (obj) => Object.getPrototypeOf(obj) === internalObjectProto;
function initProps(instance, rawProps, isStateful, isSSR = false) {
	const props = {};
	const attrs = createInternalObject();
	instance.propsDefaults = /* @__PURE__ */ Object.create(null);
	setFullProps(instance, rawProps, props, attrs);
	for (const key in instance.propsOptions[0]) if (!(key in props)) props[key] = void 0;
	validateProps(rawProps || {}, props, instance);
	if (isStateful) instance.props = isSSR ? props : /* @__PURE__ */ shallowReactive(props);
	else if (!instance.type.props) instance.props = attrs;
	else instance.props = props;
	instance.attrs = attrs;
}
function isInHmrContext(instance) {
	while (instance) {
		if (instance.type.__hmrId) return true;
		instance = instance.parent;
	}
}
function updateProps(instance, rawProps, rawPrevProps, optimized) {
	const { props, attrs, vnode: { patchFlag } } = instance;
	const rawCurrentProps = /* @__PURE__ */ toRaw(props);
	const [options] = instance.propsOptions;
	let hasAttrsChanged = false;
	if (!isInHmrContext(instance) && (optimized || patchFlag > 0) && !(patchFlag & 16)) {
		if (patchFlag & 8) {
			const propsToUpdate = instance.vnode.dynamicProps;
			for (let i = 0; i < propsToUpdate.length; i++) {
				let key = propsToUpdate[i];
				if (isEmitListener(instance.emitsOptions, key)) continue;
				const value = rawProps[key];
				if (options) {
					if (hasOwn(attrs, key)) {
						if (value !== attrs[key]) {
							attrs[key] = value;
							hasAttrsChanged = true;
						}
					} else {
						const camelizedKey = camelize(key);
						props[camelizedKey] = resolvePropValue(options, rawCurrentProps, camelizedKey, value, instance, false);
					}
				} else if (value !== attrs[key]) {
					attrs[key] = value;
					hasAttrsChanged = true;
				}
			}
		}
	} else {
		if (setFullProps(instance, rawProps, props, attrs)) hasAttrsChanged = true;
		let kebabKey;
		for (const key in rawCurrentProps) if (!rawProps || !hasOwn(rawProps, key) && ((kebabKey = hyphenate(key)) === key || !hasOwn(rawProps, kebabKey))) {
			if (options) {
				if (rawPrevProps && (rawPrevProps[key] !== void 0 || rawPrevProps[kebabKey] !== void 0)) props[key] = resolvePropValue(options, rawCurrentProps, key, void 0, instance, true);
			} else delete props[key];
		}
		if (attrs !== rawCurrentProps) {
			for (const key in attrs) if (!rawProps || !hasOwn(rawProps, key) && true) {
				delete attrs[key];
				hasAttrsChanged = true;
			}
		}
	}
	if (hasAttrsChanged) trigger(instance.attrs, "set", "");
	validateProps(rawProps || {}, props, instance);
}
function setFullProps(instance, rawProps, props, attrs) {
	const [options, needCastKeys] = instance.propsOptions;
	let hasAttrsChanged = false;
	let rawCastValues;
	if (rawProps) for (let key in rawProps) {
		if (isReservedProp(key)) continue;
		const value = rawProps[key];
		let camelKey;
		if (options && hasOwn(options, camelKey = camelize(key))) {
			if (!needCastKeys || !needCastKeys.includes(camelKey)) props[camelKey] = value;
			else (rawCastValues || (rawCastValues = {}))[camelKey] = value;
		} else if (!isEmitListener(instance.emitsOptions, key)) {
			if (!(key in attrs) || value !== attrs[key]) {
				attrs[key] = value;
				hasAttrsChanged = true;
			}
		}
	}
	if (needCastKeys) {
		const rawCurrentProps = /* @__PURE__ */ toRaw(props);
		const castValues = rawCastValues || EMPTY_OBJ;
		for (let i = 0; i < needCastKeys.length; i++) {
			const key = needCastKeys[i];
			props[key] = resolvePropValue(options, rawCurrentProps, key, castValues[key], instance, !hasOwn(castValues, key));
		}
	}
	return hasAttrsChanged;
}
function resolvePropValue(options, props, key, value, instance, isAbsent) {
	const opt = options[key];
	if (opt != null) {
		const hasDefault = hasOwn(opt, "default");
		if (hasDefault && value === void 0) {
			const defaultValue = opt.default;
			if (opt.type !== Function && !opt.skipFactory && isFunction(defaultValue)) {
				const { propsDefaults } = instance;
				if (key in propsDefaults) value = propsDefaults[key];
				else {
					const reset = setCurrentInstance(instance);
					value = propsDefaults[key] = defaultValue.call(null, props);
					reset();
				}
			} else value = defaultValue;
			if (instance.ce) instance.ce._setProp(key, value);
		}
		if (opt[0]) {
			if (isAbsent && !hasDefault) value = false;
			else if (opt[1] && (value === "" || value === hyphenate(key))) value = true;
		}
	}
	return value;
}
function normalizePropsOptions(comp, appContext, asMixin = false) {
	const cache = appContext.propsCache;
	const cached = cache.get(comp);
	if (cached) return cached;
	const raw = comp.props;
	const normalized = {};
	const needCastKeys = [];
	if (!raw && true) {
		if (isObject(comp)) cache.set(comp, EMPTY_ARR);
		return EMPTY_ARR;
	}
	if (isArray(raw)) for (let i = 0; i < raw.length; i++) {
		if (!isString(raw[i])) warn$1(`props must be strings when using array syntax.`, raw[i]);
		const normalizedKey = camelize(raw[i]);
		if (validatePropName(normalizedKey)) normalized[normalizedKey] = EMPTY_OBJ;
	}
	else if (raw) {
		if (!isObject(raw)) warn$1(`invalid props options`, raw);
		for (const key in raw) {
			const normalizedKey = camelize(key);
			if (validatePropName(normalizedKey)) {
				const opt = raw[key];
				const prop = normalized[normalizedKey] = isArray(opt) || isFunction(opt) ? { type: opt } : extend({}, opt);
				const propType = prop.type;
				let shouldCast = false;
				let shouldCastTrue = true;
				if (isArray(propType)) for (let index = 0; index < propType.length; ++index) {
					const type = propType[index];
					const typeName = isFunction(type) && type.name;
					if (typeName === "Boolean") {
						shouldCast = true;
						break;
					} else if (typeName === "String") shouldCastTrue = false;
				}
				else shouldCast = isFunction(propType) && propType.name === "Boolean";
				prop[0] = shouldCast;
				prop[1] = shouldCastTrue;
				if (shouldCast || hasOwn(prop, "default")) needCastKeys.push(normalizedKey);
			}
		}
	}
	const res = [normalized, needCastKeys];
	if (isObject(comp)) cache.set(comp, res);
	return res;
}
function validatePropName(key) {
	if (key[0] !== "$" && !isReservedProp(key)) return true;
	else warn$1(`Invalid prop name: "${key}" is a reserved property.`);
	return false;
}
function getType(ctor) {
	if (ctor === null) return "null";
	if (typeof ctor === "function") return ctor.name || "";
	else if (typeof ctor === "object") return ctor.constructor && ctor.constructor.name || "";
	return "";
}
function validateProps(rawProps, props, instance) {
	const resolvedValues = /* @__PURE__ */ toRaw(props);
	const options = instance.propsOptions[0];
	const camelizePropsKey = Object.keys(rawProps).map((key) => camelize(key));
	for (const key in options) {
		let opt = options[key];
		if (opt == null) continue;
		validateProp(key, resolvedValues[key], opt, /* @__PURE__ */ shallowReadonly(resolvedValues), !camelizePropsKey.includes(key));
	}
}
function validateProp(name, value, prop, props, isAbsent) {
	const { type, required, validator, skipCheck } = prop;
	if (required && isAbsent) {
		warn$1("Missing required prop: \"" + name + "\"");
		return;
	}
	if (value == null && !required) return;
	if (type != null && type !== true && !skipCheck) {
		let isValid = false;
		const types = isArray(type) ? type : [type];
		const expectedTypes = [];
		for (let i = 0; i < types.length && !isValid; i++) {
			const { valid, expectedType } = assertType(value, types[i]);
			expectedTypes.push(expectedType || "");
			isValid = valid;
		}
		if (!isValid) {
			warn$1(getInvalidTypeMessage(name, value, expectedTypes));
			return;
		}
	}
	if (validator && !validator(value, props)) warn$1("Invalid prop: custom validator check failed for prop \"" + name + "\".");
}
var isSimpleType = /* @__PURE__ */ makeMap("String,Number,Boolean,Function,Symbol,BigInt");
function assertType(value, type) {
	let valid;
	const expectedType = getType(type);
	if (expectedType === "null") valid = value === null;
	else if (isSimpleType(expectedType)) {
		const t = typeof value;
		valid = t === expectedType.toLowerCase();
		if (!valid && t === "object") valid = value instanceof type;
	} else if (expectedType === "Object") valid = isObject(value);
	else if (expectedType === "Array") valid = isArray(value);
	else valid = value instanceof type;
	return {
		valid,
		expectedType
	};
}
function getInvalidTypeMessage(name, value, expectedTypes) {
	if (expectedTypes.length === 0) return `Prop type [] for prop "${name}" won't match anything. Did you mean to use type Array instead?`;
	let message = `Invalid prop: type check failed for prop "${name}". Expected ${expectedTypes.map(capitalize).join(" | ")}`;
	const expectedType = expectedTypes[0];
	const receivedType = toRawType(value);
	const expectedValue = styleValue(value, expectedType);
	const receivedValue = styleValue(value, receivedType);
	if (expectedTypes.length === 1 && isExplicable(expectedType) && isCoercible(expectedType, receivedType)) message += ` with value ${expectedValue}`;
	message += `, got ${receivedType} `;
	if (isExplicable(receivedType)) message += `with value ${receivedValue}.`;
	return message;
}
function styleValue(value, type) {
	if (isSymbol(value)) return value.toString();
	else if (type === "String") return `"${value}"`;
	else if (type === "Number") return `${Number(value)}`;
	else return `${value}`;
}
function isExplicable(type) {
	return [
		"string",
		"number",
		"boolean"
	].some((elem) => type.toLowerCase() === elem);
}
function isCoercible(...args) {
	return args.every((elem) => {
		const value = elem.toLowerCase();
		return value !== "boolean" && value !== "symbol";
	});
}
var isInternalKey = (key) => key === "_" || key === "_ctx" || key === "$stable";
var normalizeSlotValue = (value) => isArray(value) ? value.map(normalizeVNode) : [normalizeVNode(value)];
var normalizeSlot = (key, rawSlot, ctx) => {
	if (rawSlot._n) return rawSlot;
	const normalized = withCtx((...args) => {
		if (currentInstance && !(ctx === null && currentRenderingInstance) && !(ctx && ctx.root !== currentInstance.root)) warn$1(`Slot "${key}" invoked outside of the render function: this will not track dependencies used in the slot. Invoke the slot function inside the render function instead.`);
		return normalizeSlotValue(rawSlot(...args));
	}, ctx);
	normalized._c = false;
	return normalized;
};
var normalizeObjectSlots = (rawSlots, slots, instance) => {
	const ctx = rawSlots._ctx;
	for (const key in rawSlots) {
		if (isInternalKey(key)) continue;
		const value = rawSlots[key];
		if (isFunction(value)) slots[key] = normalizeSlot(key, value, ctx);
		else if (value != null) {
			warn$1(`Non-function value encountered for slot "${key}". Prefer function slots for better performance.`);
			const normalized = normalizeSlotValue(value);
			slots[key] = () => normalized;
		}
	}
};
var normalizeVNodeSlots = (instance, children) => {
	if (!isKeepAlive(instance.vnode) && true) warn$1(`Non-function value encountered for default slot. Prefer function slots for better performance.`);
	const normalized = normalizeSlotValue(children);
	instance.slots.default = () => normalized;
};
var assignSlots = (slots, children, optimized) => {
	for (const key in children) if (optimized || !isInternalKey(key)) slots[key] = children[key];
};
var initSlots = (instance, children, optimized) => {
	const slots = instance.slots = createInternalObject();
	if (instance.vnode.shapeFlag & 32) {
		const type = children._;
		if (type) {
			assignSlots(slots, children, optimized);
			if (optimized) def(slots, "_", type, true);
		} else normalizeObjectSlots(children, slots);
	} else if (children) normalizeVNodeSlots(instance, children);
};
var updateSlots = (instance, children, optimized) => {
	const { vnode, slots } = instance;
	let needDeletionCheck = true;
	let deletionComparisonTarget = EMPTY_OBJ;
	if (vnode.shapeFlag & 32) {
		const type = children._;
		if (type) {
			if (isHmrUpdating) {
				assignSlots(slots, children, optimized);
				trigger(instance, "set", "$slots");
			} else if (optimized && type === 1) needDeletionCheck = false;
			else assignSlots(slots, children, optimized);
		} else {
			needDeletionCheck = !children.$stable;
			normalizeObjectSlots(children, slots);
		}
		deletionComparisonTarget = children;
	} else if (children) {
		normalizeVNodeSlots(instance, children);
		deletionComparisonTarget = { default: 1 };
	}
	if (needDeletionCheck) {
		for (const key in slots) if (!isInternalKey(key) && deletionComparisonTarget[key] == null) delete slots[key];
	}
};
var supported;
var perf;
function startMeasure(instance, type) {
	if (instance.appContext.config.performance && isSupported()) perf.mark(`vue-${type}-${instance.uid}`);
	devtoolsPerfStart(instance, type, isSupported() ? perf.now() : Date.now());
}
function endMeasure(instance, type) {
	if (instance.appContext.config.performance && isSupported()) {
		const startTag = `vue-${type}-${instance.uid}`;
		const endTag = startTag + `:end`;
		const measureName = `<${formatComponentName(instance, instance.type)}> ${type}`;
		perf.mark(endTag);
		perf.measure(measureName, startTag, endTag);
		perf.clearMeasures(measureName);
		perf.clearMarks(startTag);
		perf.clearMarks(endTag);
	}
	devtoolsPerfEnd(instance, type, isSupported() ? perf.now() : Date.now());
}
function isSupported() {
	if (supported !== void 0) return supported;
	if (typeof window !== "undefined" && window.performance) {
		supported = true;
		perf = window.performance;
	} else supported = false;
	return supported;
}
function initFeatureFlags() {
	const needWarn = [];
	if (needWarn.length) {
		const multi = needWarn.length > 1;
		console.warn(`Feature flag${multi ? `s` : ``} ${needWarn.join(", ")} ${multi ? `are` : `is`} not explicitly defined. You are running the esm-bundler build of Vue, which expects these compile-time feature flags to be globally injected via the bundler config in order to get better tree-shaking in the production bundle.

For more details, see https://link.vuejs.org/feature-flags.`);
	}
}
var queuePostRenderEffect = queueEffectWithSuspense;
function createRenderer(options) {
	return baseCreateRenderer(options);
}
function baseCreateRenderer(options, createHydrationFns) {
	initFeatureFlags();
	const target = getGlobalThis();
	target.__VUE__ = true;
	setDevtoolsHook$1(target.__VUE_DEVTOOLS_GLOBAL_HOOK__, target);
	const { insert: hostInsert, remove: hostRemove, patchProp: hostPatchProp, createElement: hostCreateElement, createText: hostCreateText, createComment: hostCreateComment, setText: hostSetText, setElementText: hostSetElementText, parentNode: hostParentNode, nextSibling: hostNextSibling, setScopeId: hostSetScopeId = NOOP, insertStaticContent: hostInsertStaticContent } = options;
	const patch = (n1, n2, container, anchor = null, parentComponent = null, parentSuspense = null, namespace = void 0, slotScopeIds = null, optimized = isHmrUpdating ? false : !!n2.dynamicChildren) => {
		if (n1 === n2) return;
		if (n1 && !isSameVNodeType(n1, n2)) {
			anchor = getNextHostNode(n1);
			unmount(n1, parentComponent, parentSuspense, true);
			n1 = null;
		}
		if (n2.patchFlag === -2) {
			optimized = false;
			n2.dynamicChildren = null;
		}
		if (n2.dynamicChildren && n1 && n1.dynamicChildren && n1.dynamicChildren.hasOnce) {
			if (n2.dynamicChildren === EMPTY_ARR) n2.dynamicChildren = [];
			n2.dynamicChildren.hasOnce = true;
		}
		const { type, ref, shapeFlag } = n2;
		switch (type) {
			case Text:
				processText(n1, n2, container, anchor);
				break;
			case Comment:
				processCommentNode(n1, n2, container, anchor);
				break;
			case Static:
				if (n1 == null) mountStaticNode(n2, container, anchor, namespace);
				else patchStaticNode(n1, n2, container, namespace);
				break;
			case Fragment:
				processFragment(n1, n2, container, anchor, parentComponent, parentSuspense, namespace, slotScopeIds, optimized);
				break;
			default: if (shapeFlag & 1) processElement(n1, n2, container, anchor, parentComponent, parentSuspense, namespace, slotScopeIds, optimized);
			else if (shapeFlag & 6) processComponent(n1, n2, container, anchor, parentComponent, parentSuspense, namespace, slotScopeIds, optimized);
			else if (shapeFlag & 64) type.process(n1, n2, container, anchor, parentComponent, parentSuspense, namespace, slotScopeIds, optimized, internals);
			else if (shapeFlag & 128) type.process(n1, n2, container, anchor, parentComponent, parentSuspense, namespace, slotScopeIds, optimized, internals);
			else warn$1("Invalid VNode type:", type, `(${typeof type})`);
		}
		if (ref != null && parentComponent) setRef(ref, n1 && n1.ref, parentSuspense, n2 || n1, !n2);
		else if (ref == null && n1 && n1.ref != null) setRef(n1.ref, null, parentSuspense, n1, true);
	};
	const processText = (n1, n2, container, anchor) => {
		if (n1 == null) hostInsert(n2.el = hostCreateText(n2.children), container, anchor);
		else {
			const el = n2.el = n1.el;
			if (n2.children !== n1.children) hostSetText(el, n2.children);
		}
	};
	const processCommentNode = (n1, n2, container, anchor) => {
		if (n1 == null) hostInsert(n2.el = hostCreateComment(n2.children || ""), container, anchor);
		else n2.el = n1.el;
	};
	const mountStaticNode = (n2, container, anchor, namespace) => {
		[n2.el, n2.anchor] = hostInsertStaticContent(n2.children, container, anchor, namespace, n2.el, n2.anchor);
	};
	const patchStaticNode = (n1, n2, container, namespace) => {
		if (n2.children !== n1.children) {
			const anchor = hostNextSibling(n1.anchor);
			removeStaticNode(n1);
			[n2.el, n2.anchor] = hostInsertStaticContent(n2.children, container, anchor, namespace);
		} else {
			n2.el = n1.el;
			n2.anchor = n1.anchor;
		}
	};
	const moveStaticNode = ({ el, anchor }, container, nextSibling) => {
		let next;
		while (el && el !== anchor) {
			next = hostNextSibling(el);
			hostInsert(el, container, nextSibling);
			el = next;
		}
		hostInsert(anchor, container, nextSibling);
	};
	const removeStaticNode = ({ el, anchor }) => {
		let next;
		while (el && el !== anchor) {
			next = hostNextSibling(el);
			hostRemove(el);
			el = next;
		}
		hostRemove(anchor);
	};
	const processElement = (n1, n2, container, anchor, parentComponent, parentSuspense, namespace, slotScopeIds, optimized) => {
		if (n2.type === "svg") namespace = "svg";
		else if (n2.type === "math") namespace = "mathml";
		if (n1 == null) mountElement(n2, container, anchor, parentComponent, parentSuspense, namespace, slotScopeIds, optimized);
		else {
			const customElement = n1.el && n1.el._isVueCE ? n1.el : null;
			try {
				if (customElement) customElement._beginPatch();
				patchElement(n1, n2, parentComponent, parentSuspense, namespace, slotScopeIds, optimized);
			} finally {
				if (customElement) customElement._endPatch();
			}
		}
	};
	const mountElement = (vnode, container, anchor, parentComponent, parentSuspense, namespace, slotScopeIds, optimized) => {
		let el;
		let vnodeHook;
		const { props, shapeFlag, transition, dirs } = vnode;
		el = vnode.el = hostCreateElement(vnode.type, namespace, props && props.is, props);
		if (shapeFlag & 8) hostSetElementText(el, vnode.children);
		else if (shapeFlag & 16) mountChildren(vnode.children, el, null, parentComponent, parentSuspense, resolveChildrenNamespace(vnode, namespace), slotScopeIds, optimized);
		if (dirs) invokeDirectiveHook(vnode, null, parentComponent, "created");
		setScopeId(el, vnode, vnode.scopeId, slotScopeIds, parentComponent);
		if (props) {
			for (const key in props) if (key !== "value" && !isReservedProp(key)) hostPatchProp(el, key, null, props[key], namespace, parentComponent);
			if ("value" in props) hostPatchProp(el, "value", null, props.value, namespace);
			if (vnodeHook = props.onVnodeBeforeMount) invokeVNodeHook(vnodeHook, parentComponent, vnode);
		}
		def(el, "__vnode", vnode, true);
		def(el, "__vueParentComponent", parentComponent, true);
		if (dirs) invokeDirectiveHook(vnode, null, parentComponent, "beforeMount");
		const needCallTransitionHooks = needTransition(parentSuspense, transition);
		if (needCallTransitionHooks) transition.beforeEnter(el);
		else if (transition && !transition.persisted) el[deferredEnterKey] = true;
		hostInsert(el, container, anchor);
		if ((vnodeHook = props && props.onVnodeMounted) || needCallTransitionHooks || dirs) {
			const isHmr = isHmrUpdating;
			queuePostRenderEffect(() => {
				let prev;
				prev = setHmrUpdating(isHmr);
				try {
					vnodeHook && invokeVNodeHook(vnodeHook, parentComponent, vnode);
					needCallTransitionHooks && transition.enter(el);
					dirs && invokeDirectiveHook(vnode, null, parentComponent, "mounted");
				} finally {
					setHmrUpdating(prev);
				}
			}, parentSuspense);
		}
	};
	const setScopeId = (el, vnode, scopeId, slotScopeIds, parentComponent) => {
		if (scopeId) hostSetScopeId(el, scopeId);
		if (slotScopeIds) for (let i = 0; i < slotScopeIds.length; i++) hostSetScopeId(el, slotScopeIds[i]);
		if (parentComponent) {
			let subTree = parentComponent.subTree;
			if (subTree.patchFlag > 0 && subTree.patchFlag & 2048) subTree = filterSingleRoot(subTree.children) || subTree;
			if (vnode === subTree || isSuspense(subTree.type) && (subTree.ssContent === vnode || subTree.ssFallback === vnode)) {
				const parentVNode = parentComponent.vnode;
				setScopeId(el, parentVNode, parentVNode.scopeId, parentVNode.slotScopeIds, parentComponent.parent);
			}
		}
	};
	const mountChildren = (children, container, anchor, parentComponent, parentSuspense, namespace, slotScopeIds, optimized, start = 0) => {
		for (let i = start; i < children.length; i++) {
			const child = children[i] = optimized ? cloneIfMounted(children[i]) : normalizeVNode(children[i]);
			patch(null, child, container, anchor, parentComponent, parentSuspense, namespace, slotScopeIds, optimized);
		}
	};
	const patchElement = (n1, n2, parentComponent, parentSuspense, namespace, slotScopeIds, optimized) => {
		const el = n2.el = n1.el;
		el.__vnode = n2;
		let { patchFlag, dynamicChildren, dirs } = n2;
		patchFlag |= n1.patchFlag & 16;
		const oldProps = n1.props || EMPTY_OBJ;
		const newProps = n2.props || EMPTY_OBJ;
		let vnodeHook;
		parentComponent && toggleRecurse(parentComponent, false);
		if (vnodeHook = newProps.onVnodeBeforeUpdate) invokeVNodeHook(vnodeHook, parentComponent, n2, n1);
		if (dirs) invokeDirectiveHook(n2, n1, parentComponent, "beforeUpdate");
		parentComponent && toggleRecurse(parentComponent, true);
		if (isHmrUpdating || dynamicChildren && (!n1.dynamicChildren || n1.dynamicChildren.length !== dynamicChildren.length)) {
			patchFlag = 0;
			optimized = false;
			dynamicChildren = null;
		}
		if (oldProps.innerHTML && newProps.innerHTML == null || oldProps.textContent && newProps.textContent == null) hostSetElementText(el, "");
		if (dynamicChildren) {
			patchBlockChildren(n1.dynamicChildren, dynamicChildren, el, parentComponent, parentSuspense, resolveChildrenNamespace(n2, namespace), slotScopeIds);
			traverseStaticChildren(n1, n2);
		} else if (!optimized) patchChildren(n1, n2, el, null, parentComponent, parentSuspense, resolveChildrenNamespace(n2, namespace), slotScopeIds, false);
		if (patchFlag > 0) {
			if (patchFlag & 16) patchProps(el, oldProps, newProps, parentComponent, namespace);
			else {
				if (patchFlag & 2) {
					if (oldProps.class !== newProps.class) hostPatchProp(el, "class", null, newProps.class, namespace);
				}
				if (patchFlag & 4) hostPatchProp(el, "style", oldProps.style, newProps.style, namespace);
				if (patchFlag & 8) {
					const propsToUpdate = n2.dynamicProps;
					for (let i = 0; i < propsToUpdate.length; i++) {
						const key = propsToUpdate[i];
						const prev = oldProps[key];
						const next = newProps[key];
						if (next !== prev || key === "value") hostPatchProp(el, key, prev, next, namespace, parentComponent);
					}
				}
			}
			if (patchFlag & 1) {
				if (n1.children !== n2.children) hostSetElementText(el, n2.children);
			}
		} else if (!optimized && dynamicChildren == null) patchProps(el, oldProps, newProps, parentComponent, namespace);
		if ((vnodeHook = newProps.onVnodeUpdated) || dirs) queuePostRenderEffect(() => {
			vnodeHook && invokeVNodeHook(vnodeHook, parentComponent, n2, n1);
			dirs && invokeDirectiveHook(n2, n1, parentComponent, "updated");
		}, parentSuspense);
	};
	const patchBlockChildren = (oldChildren, newChildren, fallbackContainer, parentComponent, parentSuspense, namespace, slotScopeIds) => {
		for (let i = 0; i < newChildren.length; i++) {
			const oldVNode = oldChildren[i];
			const newVNode = newChildren[i];
			const oldEl = oldVNode.el || resolveAsyncComponentPlaceholder(oldVNode);
			const container = oldEl && (oldVNode.type === Fragment || !isSameVNodeType(oldVNode, newVNode) || oldVNode.shapeFlag & 198) ? hostParentNode(oldEl) : fallbackContainer;
			patch(oldVNode, newVNode, container, null, parentComponent, parentSuspense, namespace, slotScopeIds, true);
		}
	};
	const patchProps = (el, oldProps, newProps, parentComponent, namespace) => {
		if (oldProps !== newProps) {
			if (oldProps !== EMPTY_OBJ) {
				for (const key in oldProps) if (!isReservedProp(key) && !(key in newProps)) hostPatchProp(el, key, oldProps[key], null, namespace, parentComponent);
			}
			for (const key in newProps) {
				if (isReservedProp(key)) continue;
				const next = newProps[key];
				const prev = oldProps[key];
				if (next !== prev && key !== "value") hostPatchProp(el, key, prev, next, namespace, parentComponent);
			}
			if ("value" in newProps) hostPatchProp(el, "value", oldProps.value, newProps.value, namespace);
		}
	};
	const processFragment = (n1, n2, container, anchor, parentComponent, parentSuspense, namespace, slotScopeIds, optimized) => {
		const fragmentStartAnchor = n2.el = n1 ? n1.el : hostCreateText("");
		const fragmentEndAnchor = n2.anchor = n1 ? n1.anchor : hostCreateText("");
		let { patchFlag, dynamicChildren, slotScopeIds: fragmentSlotScopeIds } = n2;
		if (isHmrUpdating || patchFlag & 2048) {
			patchFlag = 0;
			optimized = false;
			dynamicChildren = null;
		}
		if (fragmentSlotScopeIds) slotScopeIds = slotScopeIds ? slotScopeIds.concat(fragmentSlotScopeIds) : fragmentSlotScopeIds;
		if (n1 == null) {
			hostInsert(fragmentStartAnchor, container, anchor);
			hostInsert(fragmentEndAnchor, container, anchor);
			mountChildren(n2.children || [], container, fragmentEndAnchor, parentComponent, parentSuspense, namespace, slotScopeIds, optimized);
		} else if (patchFlag > 0 && patchFlag & 64 && dynamicChildren && n1.dynamicChildren && n1.dynamicChildren.length === dynamicChildren.length) {
			patchBlockChildren(n1.dynamicChildren, dynamicChildren, container, parentComponent, parentSuspense, namespace, slotScopeIds);
			traverseStaticChildren(n1, n2);
		} else patchChildren(n1, n2, container, fragmentEndAnchor, parentComponent, parentSuspense, namespace, slotScopeIds, optimized);
	};
	const processComponent = (n1, n2, container, anchor, parentComponent, parentSuspense, namespace, slotScopeIds, optimized) => {
		n2.slotScopeIds = slotScopeIds;
		if (n1 == null) {
			if (n2.shapeFlag & 512) parentComponent.ctx.activate(n2, container, anchor, namespace, optimized);
			else mountComponent(n2, container, anchor, parentComponent, parentSuspense, namespace, optimized);
		} else updateComponent(n1, n2, optimized);
	};
	const mountComponent = (initialVNode, container, anchor, parentComponent, parentSuspense, namespace, optimized) => {
		const instance = initialVNode.component = createComponentInstance(initialVNode, parentComponent, parentSuspense);
		if (instance.type.__hmrId) registerHMR(instance);
		pushWarningContext(initialVNode);
		startMeasure(instance, `mount`);
		if (isKeepAlive(initialVNode)) instance.ctx.renderer = internals;
		startMeasure(instance, `init`);
		setupComponent(instance, false, optimized);
		endMeasure(instance, `init`);
		if (isHmrUpdating) initialVNode.el = null;
		if (instance.asyncDep) {
			parentSuspense && parentSuspense.registerDep(instance, setupRenderEffect, optimized, namespace);
			if (!initialVNode.el) {
				const placeholder = instance.subTree = createVNode(Comment);
				processCommentNode(null, placeholder, container, anchor);
				initialVNode.placeholder = placeholder.el;
			}
		} else setupRenderEffect(instance, initialVNode, container, anchor, parentSuspense, namespace, optimized);
		popWarningContext();
		endMeasure(instance, `mount`);
	};
	const updateComponent = (n1, n2, optimized) => {
		const instance = n2.component = n1.component;
		if (shouldUpdateComponent(n1, n2, optimized)) {
			if (instance.asyncDep && !instance.asyncResolved) {
				pushWarningContext(n2);
				n2.el = n1.el;
				n2.placeholder = n1.placeholder;
				updateComponentPreRender(instance, n2, optimized);
				popWarningContext();
				return;
			} else {
				instance.next = n2;
				instance.update();
			}
		} else {
			n2.el = n1.el;
			n2.placeholder = n1.placeholder;
			instance.vnode = n2;
		}
	};
	const setupRenderEffect = (instance, initialVNode, container, anchor, parentSuspense, namespace, optimized) => {
		const componentUpdateFn = () => {
			if (!instance.isMounted) {
				let vnodeHook;
				const { el, props } = initialVNode;
				const { bm, m, parent, root, type } = instance;
				const isAsyncWrapperVNode = isAsyncWrapper(initialVNode);
				toggleRecurse(instance, false);
				if (bm) invokeArrayFns(bm);
				if (!isAsyncWrapperVNode && (vnodeHook = props && props.onVnodeBeforeMount)) invokeVNodeHook(vnodeHook, parent, initialVNode);
				toggleRecurse(instance, true);
				if (el && hydrateNode) {
					const hydrateSubTree = () => {
						startMeasure(instance, `render`);
						instance.subTree = renderComponentRoot(instance);
						endMeasure(instance, `render`);
						startMeasure(instance, `hydrate`);
						hydrateNode(el, instance.subTree, instance, parentSuspense, null);
						endMeasure(instance, `hydrate`);
					};
					if (isAsyncWrapperVNode && type.__asyncHydrate) type.__asyncHydrate(el, instance, hydrateSubTree);
					else hydrateSubTree();
				} else {
					if (root.ce && root.ce._hasShadowRoot()) root.ce._injectChildStyle(type, instance.parent ? instance.parent.type : void 0);
					startMeasure(instance, `render`);
					const subTree = instance.subTree = renderComponentRoot(instance);
					endMeasure(instance, `render`);
					startMeasure(instance, `patch`);
					patch(null, subTree, container, anchor, instance, parentSuspense, namespace);
					endMeasure(instance, `patch`);
					initialVNode.el = subTree.el;
				}
				if (m) queuePostRenderEffect(m, parentSuspense);
				if (!isAsyncWrapperVNode && (vnodeHook = props && props.onVnodeMounted)) {
					const scopedInitialVNode = initialVNode;
					queuePostRenderEffect(() => invokeVNodeHook(vnodeHook, parent, scopedInitialVNode), parentSuspense);
				}
				if (initialVNode.shapeFlag & 256 || parent && isAsyncWrapper(parent.vnode) && parent.vnode.shapeFlag & 256) instance.a && queuePostRenderEffect(instance.a, parentSuspense);
				instance.isMounted = true;
				devtoolsComponentAdded(instance);
				initialVNode = container = anchor = null;
			} else {
				let { next, bu, u, parent, vnode } = instance;
				{
					const unresolvedAsyncRoot = locateUnresolvedAsyncRoot(instance);
					if (unresolvedAsyncRoot) {
						if (next) {
							next.el = vnode.el;
							updateComponentPreRender(instance, next, optimized);
						}
						unresolvedAsyncRoot.asyncDep.then(() => {
							const retry = () => {
								if (instance.job.flags & 8) return;
								if (parentSuspense && parentSuspense.pendingBranch) queuePostRenderEffect(retry, parentSuspense);
								else update();
							};
							retry.flags = 48;
							queuePostRenderEffect(retry, parentSuspense);
						});
						return;
					}
				}
				let originNext = next;
				let vnodeHook;
				pushWarningContext(next || instance.vnode);
				toggleRecurse(instance, false);
				if (next) {
					next.el = vnode.el;
					updateComponentPreRender(instance, next, optimized);
				} else next = vnode;
				if (bu) invokeArrayFns(bu);
				if (vnodeHook = next.props && next.props.onVnodeBeforeUpdate) invokeVNodeHook(vnodeHook, parent, next, vnode);
				toggleRecurse(instance, true);
				startMeasure(instance, `render`);
				const nextTree = renderComponentRoot(instance);
				endMeasure(instance, `render`);
				const prevTree = instance.subTree;
				instance.subTree = nextTree;
				startMeasure(instance, `patch`);
				patch(prevTree, nextTree, hostParentNode(prevTree.el || resolveAsyncComponentPlaceholder(prevTree)), getNextHostNode(prevTree), instance, parentSuspense, namespace);
				endMeasure(instance, `patch`);
				next.el = nextTree.el;
				if (originNext === null) updateHOCHostEl(instance, nextTree.el);
				if (u) queuePostRenderEffect(u, parentSuspense);
				if (vnodeHook = next.props && next.props.onVnodeUpdated) queuePostRenderEffect(() => invokeVNodeHook(vnodeHook, parent, next, vnode), parentSuspense);
				devtoolsComponentUpdated(instance);
				popWarningContext();
			}
		};
		instance.scope.on();
		const effect = instance.effect = new ReactiveEffect(componentUpdateFn);
		instance.scope.off();
		const update = instance.update = effect.run.bind(effect);
		const job = instance.job = effect.runIfDirty.bind(effect);
		job.i = instance;
		job.id = instance.uid;
		effect.scheduler = () => queueJob(job);
		toggleRecurse(instance, true);
		effect.onTrack = instance.rtc ? (e) => invokeArrayFns(instance.rtc, e) : void 0;
		effect.onTrigger = instance.rtg ? (e) => invokeArrayFns(instance.rtg, e) : void 0;
		update();
	};
	const updateComponentPreRender = (instance, nextVNode, optimized) => {
		nextVNode.component = instance;
		const prevProps = instance.vnode.props;
		instance.vnode = nextVNode;
		instance.next = null;
		updateProps(instance, nextVNode.props, prevProps, optimized);
		updateSlots(instance, nextVNode.children, optimized);
		pauseTracking();
		flushPreFlushCbs(instance);
		resetTracking();
	};
	const patchChildren = (n1, n2, container, anchor, parentComponent, parentSuspense, namespace, slotScopeIds, optimized = false) => {
		const c1 = n1 && n1.children;
		const prevShapeFlag = n1 ? n1.shapeFlag : 0;
		const c2 = n2.children;
		const { patchFlag, shapeFlag } = n2;
		if (patchFlag > 0) {
			if (patchFlag & 128) {
				patchKeyedChildren(c1, c2, container, anchor, parentComponent, parentSuspense, namespace, slotScopeIds, optimized);
				return;
			} else if (patchFlag & 256) {
				patchUnkeyedChildren(c1, c2, container, anchor, parentComponent, parentSuspense, namespace, slotScopeIds, optimized);
				return;
			}
		}
		if (shapeFlag & 8) {
			if (prevShapeFlag & 16) unmountChildren(c1, parentComponent, parentSuspense);
			if (c2 !== c1) hostSetElementText(container, c2);
		} else if (prevShapeFlag & 16) {
			if (shapeFlag & 16) patchKeyedChildren(c1, c2, container, anchor, parentComponent, parentSuspense, namespace, slotScopeIds, optimized);
			else unmountChildren(c1, parentComponent, parentSuspense, true);
		} else {
			if (prevShapeFlag & 8) hostSetElementText(container, "");
			if (shapeFlag & 16) mountChildren(c2, container, anchor, parentComponent, parentSuspense, namespace, slotScopeIds, optimized);
		}
	};
	const patchUnkeyedChildren = (c1, c2, container, anchor, parentComponent, parentSuspense, namespace, slotScopeIds, optimized) => {
		c1 = c1 || EMPTY_ARR;
		c2 = c2 || EMPTY_ARR;
		const oldLength = c1.length;
		const newLength = c2.length;
		const commonLength = Math.min(oldLength, newLength);
		let i = 0;
		for (; i < commonLength; i++) {
			const nextChild = c2[i] = optimized ? cloneIfMounted(c2[i]) : normalizeVNode(c2[i]);
			patch(c1[i], nextChild, container, null, parentComponent, parentSuspense, namespace, slotScopeIds, optimized);
		}
		if (oldLength > newLength) unmountChildren(c1, parentComponent, parentSuspense, true, false, commonLength);
		else mountChildren(c2, container, anchor, parentComponent, parentSuspense, namespace, slotScopeIds, optimized, commonLength);
	};
	const patchKeyedChildren = (c1, c2, container, parentAnchor, parentComponent, parentSuspense, namespace, slotScopeIds, optimized) => {
		let i = 0;
		const l2 = c2.length;
		let e1 = c1.length - 1;
		let e2 = l2 - 1;
		while (i <= e1 && i <= e2) {
			const n1 = c1[i];
			const n2 = c2[i] = optimized ? cloneIfMounted(c2[i]) : normalizeVNode(c2[i]);
			if (isSameVNodeType(n1, n2)) patch(n1, n2, container, null, parentComponent, parentSuspense, namespace, slotScopeIds, optimized);
			else break;
			i++;
		}
		while (i <= e1 && i <= e2) {
			const n1 = c1[e1];
			const n2 = c2[e2] = optimized ? cloneIfMounted(c2[e2]) : normalizeVNode(c2[e2]);
			if (isSameVNodeType(n1, n2)) patch(n1, n2, container, null, parentComponent, parentSuspense, namespace, slotScopeIds, optimized);
			else break;
			e1--;
			e2--;
		}
		if (i > e1) {
			if (i <= e2) {
				const nextPos = e2 + 1;
				const anchor = nextPos < l2 ? c2[nextPos].el : parentAnchor;
				while (i <= e2) {
					patch(null, c2[i] = optimized ? cloneIfMounted(c2[i]) : normalizeVNode(c2[i]), container, anchor, parentComponent, parentSuspense, namespace, slotScopeIds, optimized);
					i++;
				}
			}
		} else if (i > e2) while (i <= e1) {
			unmount(c1[i], parentComponent, parentSuspense, true);
			i++;
		}
		else {
			const s1 = i;
			const s2 = i;
			const keyToNewIndexMap = /* @__PURE__ */ new Map();
			for (i = s2; i <= e2; i++) {
				const nextChild = c2[i] = optimized ? cloneIfMounted(c2[i]) : normalizeVNode(c2[i]);
				if (nextChild.key != null) {
					if (keyToNewIndexMap.has(nextChild.key)) warn$1(`Duplicate keys found during update:`, JSON.stringify(nextChild.key), `Make sure keys are unique.`);
					keyToNewIndexMap.set(nextChild.key, i);
				}
			}
			let j;
			let patched = 0;
			const toBePatched = e2 - s2 + 1;
			let moved = false;
			let maxNewIndexSoFar = 0;
			const newIndexToOldIndexMap = new Array(toBePatched);
			for (i = 0; i < toBePatched; i++) newIndexToOldIndexMap[i] = 0;
			for (i = s1; i <= e1; i++) {
				const prevChild = c1[i];
				if (patched >= toBePatched) {
					unmount(prevChild, parentComponent, parentSuspense, true);
					continue;
				}
				let newIndex;
				if (prevChild.key != null) newIndex = keyToNewIndexMap.get(prevChild.key);
				else for (j = s2; j <= e2; j++) if (newIndexToOldIndexMap[j - s2] === 0 && isSameVNodeType(prevChild, c2[j])) {
					newIndex = j;
					break;
				}
				if (newIndex === void 0) unmount(prevChild, parentComponent, parentSuspense, true);
				else {
					newIndexToOldIndexMap[newIndex - s2] = i + 1;
					if (newIndex >= maxNewIndexSoFar) maxNewIndexSoFar = newIndex;
					else moved = true;
					patch(prevChild, c2[newIndex], container, null, parentComponent, parentSuspense, namespace, slotScopeIds, optimized);
					patched++;
				}
			}
			const increasingNewIndexSequence = moved ? getSequence(newIndexToOldIndexMap) : EMPTY_ARR;
			j = increasingNewIndexSequence.length - 1;
			for (i = toBePatched - 1; i >= 0; i--) {
				const nextIndex = s2 + i;
				const nextChild = c2[nextIndex];
				const anchorVNode = c2[nextIndex + 1];
				const anchor = nextIndex + 1 < l2 ? anchorVNode.el || resolveAsyncComponentPlaceholder(anchorVNode) : parentAnchor;
				if (newIndexToOldIndexMap[i] === 0) patch(null, nextChild, container, anchor, parentComponent, parentSuspense, namespace, slotScopeIds, optimized);
				else if (moved) {
					if (j < 0 || i !== increasingNewIndexSequence[j]) move(nextChild, container, anchor, 2);
					else j--;
				}
			}
		}
	};
	const move = (vnode, container, anchor, moveType, parentSuspense = null) => {
		const { el, type, transition, children, shapeFlag } = vnode;
		if (shapeFlag & 6) {
			move(vnode.component.subTree, container, anchor, moveType);
			return;
		}
		if (shapeFlag & 128) {
			vnode.suspense.move(container, anchor, moveType);
			return;
		}
		if (shapeFlag & 64) {
			type.move(vnode, container, anchor, internals);
			return;
		}
		if (type === Fragment) {
			hostInsert(el, container, anchor);
			for (let i = 0; i < children.length; i++) move(children[i], container, anchor, moveType);
			hostInsert(vnode.anchor, container, anchor);
			return;
		}
		if (type === Static) {
			moveStaticNode(vnode, container, anchor);
			return;
		}
		if (moveType !== 2 && shapeFlag & 1 && transition) {
			if (moveType === 0) {
				if (transition.persisted && !el[leaveCbKey]) hostInsert(el, container, anchor);
				else {
					transition.beforeEnter(el);
					hostInsert(el, container, anchor);
					queuePostRenderEffect(() => transition.enter(el), parentSuspense);
				}
			} else {
				const { leave, delayLeave, afterLeave } = transition;
				const remove2 = () => {
					if (vnode.ctx.isUnmounted) hostRemove(el);
					else hostInsert(el, container, anchor);
				};
				const performLeave = () => {
					const wasLeaving = el._isLeaving || !!el[leaveCbKey];
					if (el._isLeaving) el[leaveCbKey](true);
					if (transition.persisted && !wasLeaving) remove2();
					else leave(el, () => {
						remove2();
						afterLeave && afterLeave();
					});
				};
				if (delayLeave) delayLeave(el, remove2, performLeave);
				else performLeave();
			}
		} else hostInsert(el, container, anchor);
	};
	const unmount = (vnode, parentComponent, parentSuspense, doRemove = false, optimized = false) => {
		const { type, props, ref, children, dynamicChildren, shapeFlag, patchFlag, dirs, cacheIndex, memo } = vnode;
		if (patchFlag === -2 || dynamicChildren && dynamicChildren.hasOnce) optimized = false;
		if (ref != null) {
			pauseTracking();
			setRef(ref, null, parentSuspense, vnode, true);
			resetTracking();
		}
		if (cacheIndex != null && (!vnode.ctx || vnode.ctx === parentComponent)) parentComponent.renderCache[cacheIndex] = void 0;
		if (shapeFlag & 256 && parentComponent.ctx.deactivate(vnode)) return;
		const shouldInvokeDirs = shapeFlag & 1 && dirs;
		const shouldInvokeVnodeHook = !isAsyncWrapper(vnode);
		let vnodeHook;
		if (shouldInvokeVnodeHook && (vnodeHook = props && props.onVnodeBeforeUnmount)) invokeVNodeHook(vnodeHook, parentComponent, vnode);
		if (shapeFlag & 6) unmountComponent(vnode.component, parentSuspense, doRemove);
		else {
			if (shapeFlag & 128) {
				vnode.suspense.unmount(parentSuspense, doRemove);
				return;
			}
			if (shouldInvokeDirs) invokeDirectiveHook(vnode, null, parentComponent, "beforeUnmount");
			if (shapeFlag & 64) vnode.type.remove(vnode, parentComponent, parentSuspense, internals, doRemove);
			else if (dynamicChildren && !dynamicChildren.hasOnce && (type !== Fragment || patchFlag > 0 && patchFlag & 64)) unmountChildren(dynamicChildren, parentComponent, parentSuspense, false, true);
			else if (type === Fragment && patchFlag & 384 || !optimized && shapeFlag & 16) unmountChildren(children, parentComponent, parentSuspense);
			if (doRemove) remove(vnode);
		}
		const shouldInvalidateMemo = memo != null && cacheIndex == null;
		if (shouldInvokeVnodeHook && (vnodeHook = props && props.onVnodeUnmounted) || shouldInvokeDirs || shouldInvalidateMemo) queuePostRenderEffect(() => {
			vnodeHook && invokeVNodeHook(vnodeHook, parentComponent, vnode);
			shouldInvokeDirs && invokeDirectiveHook(vnode, null, parentComponent, "unmounted");
			if (shouldInvalidateMemo) vnode.el = null;
		}, parentSuspense);
	};
	const remove = (vnode) => {
		const { type, el, anchor, transition } = vnode;
		const isFragment = type === Fragment;
		if (isFragment && !transition) {
			removeFragment(el, anchor);
			return;
		}
		if (type === Static) {
			removeStaticNode(vnode);
			if (transition && !transition.persisted && transition.afterLeave) transition.afterLeave();
			return;
		}
		const leavingNode = isFragment ? getTransitionRoot(vnode) : vnode;
		const performRemove = () => {
			if (isFragment) {
				if (hostParentNode(el)) removeFragment(el, anchor);
			} else hostRemove(el);
			if (transition && !transition.persisted && transition.afterLeave) transition.afterLeave();
		};
		if (leavingNode && leavingNode.shapeFlag & 1 && transition && !transition.persisted) {
			const { leave, delayLeave } = transition;
			const leavingEl = leavingNode.el;
			const performLeave = () => leave(leavingEl, performRemove);
			if (delayLeave) delayLeave(leavingEl, performRemove, performLeave);
			else performLeave();
		} else performRemove();
	};
	const removeFragment = (cur, end) => {
		let next;
		while (cur !== end) {
			next = hostNextSibling(cur);
			hostRemove(cur);
			cur = next;
		}
		hostRemove(end);
	};
	const unmountComponent = (instance, parentSuspense, doRemove) => {
		if (instance.type.__hmrId) unregisterHMR(instance);
		const { bum, scope, job, subTree, um, m, a } = instance;
		invalidateMount(m);
		invalidateMount(a);
		if (bum) invokeArrayFns(bum);
		scope.stop();
		if (job) {
			job.flags |= 8;
			unmount(subTree, instance, parentSuspense, doRemove);
		} else if (subTree) {
			subTree.transition = instance.vnode.transition;
			unmount(subTree, instance, parentSuspense, doRemove);
		}
		if (um) queuePostRenderEffect(um, parentSuspense);
		const markUnmounted = () => {
			instance.isUnmounted = true;
		};
		markUnmounted.flags = 16;
		queuePostRenderEffect(markUnmounted, parentSuspense);
		devtoolsComponentRemoved(instance);
	};
	const unmountChildren = (children, parentComponent, parentSuspense, doRemove = false, optimized = false, start = 0) => {
		for (let i = start; i < children.length; i++) unmount(children[i], parentComponent, parentSuspense, doRemove, optimized);
	};
	const getNextHostNode = (vnode) => {
		if (vnode.shapeFlag & 6) return getNextHostNode(vnode.component.subTree);
		if (vnode.shapeFlag & 128) return vnode.suspense.next();
		const el = hostNextSibling(vnode.anchor || vnode.el);
		const teleportEnd = el && el[TeleportEndKey];
		return teleportEnd ? hostNextSibling(teleportEnd) : el;
	};
	const render = (vnode, container, namespace) => {
		flushOnAppMount(() => {
			if (vnode == null) {
				if (container._vnode) unmount(container._vnode, null, null, true);
			} else patch(container._vnode || null, vnode, container, null, null, null, namespace);
			container._vnode = vnode;
		}, vnode && container._vnode ? void 0 : vnode && vnode.component ? vnode.component.uid : getNextUid());
	};
	const internals = {
		p: patch,
		um: unmount,
		m: move,
		r: remove,
		mt: mountComponent,
		mc: mountChildren,
		pc: patchChildren,
		pbc: patchBlockChildren,
		n: getNextHostNode,
		o: options
	};
	let hydrate;
	let hydrateNode;
	if (createHydrationFns) [hydrate, hydrateNode] = createHydrationFns(internals);
	return {
		render,
		hydrate,
		createApp: createAppAPI(render, hydrate)
	};
}
function resolveChildrenNamespace({ type, props }, currentNamespace) {
	return currentNamespace === "svg" && type === "foreignObject" || currentNamespace === "mathml" && type === "annotation-xml" && props && props.encoding && props.encoding.includes("html") ? void 0 : currentNamespace;
}
function toggleRecurse({ effect, job }, allowed) {
	if (allowed) {
		effect.flags |= 32;
		job.flags |= 4;
	} else {
		effect.flags &= -33;
		job.flags &= -5;
	}
}
function needTransition(parentSuspense, transition) {
	return (!parentSuspense || parentSuspense && !parentSuspense.pendingBranch) && transition && !transition.persisted;
}
function traverseStaticChildren(n1, n2, shallow = false) {
	const ch1 = n1.children;
	const ch2 = n2.children;
	if (isArray(ch1) && isArray(ch2)) for (let i = 0; i < ch1.length; i++) {
		const c1 = ch1[i];
		let c2 = ch2[i];
		if (c2.shapeFlag & 1 && !c2.dynamicChildren) {
			if (c2.patchFlag <= 0 || c2.patchFlag === 32) {
				c2 = ch2[i] = cloneIfMounted(ch2[i]);
				c2.el = c1.el;
			}
			if (!shallow && c2.patchFlag !== -2) traverseStaticChildren(c1, c2);
		}
		if (c2.type === Text) {
			if (c2.patchFlag === -1) c2 = ch2[i] = cloneIfMounted(c2);
			c2.el = c1.el;
		}
		if (c2.type === Comment && !c2.el) c2.el = c1.el;
		c2.el && (c2.el.__vnode = c2);
	}
}
function getSequence(arr) {
	const p = arr.slice();
	const result = [0];
	let i, j, u, v, c;
	const len = arr.length;
	for (i = 0; i < len; i++) {
		const arrI = arr[i];
		if (arrI !== 0) {
			j = result[result.length - 1];
			if (arr[j] < arrI) {
				p[i] = j;
				result.push(i);
				continue;
			}
			u = 0;
			v = result.length - 1;
			while (u < v) {
				c = u + v >> 1;
				if (arr[result[c]] < arrI) u = c + 1;
				else v = c;
			}
			if (arrI < arr[result[u]]) {
				if (u > 0) p[i] = result[u - 1];
				result[u] = i;
			}
		}
	}
	u = result.length;
	v = result[u - 1];
	while (u-- > 0) {
		result[u] = v;
		v = p[v];
	}
	return result;
}
function locateUnresolvedAsyncRoot(instance) {
	const subComponent = instance.subTree.component;
	if (subComponent) {
		if (subComponent.asyncDep && !subComponent.asyncResolved) return subComponent;
		else return locateUnresolvedAsyncRoot(subComponent);
	}
}
function invalidateMount(hooks) {
	if (hooks) for (let i = 0; i < hooks.length; i++) hooks[i].flags |= 8;
}
function resolveAsyncComponentPlaceholder(anchorVnode) {
	if (anchorVnode.placeholder) return anchorVnode.placeholder;
	const instance = anchorVnode.component;
	if (instance) return resolveAsyncComponentPlaceholder(instance.subTree);
	const suspense = anchorVnode.suspense;
	if (suspense && suspense.activeBranch) return resolveAsyncComponentPlaceholder(suspense.activeBranch);
	return null;
}
var isSuspense = (type) => type.__isSuspense;
var deferredEnterKey = /* @__PURE__ */ Symbol("_deferredEnter");
function queueEffectWithSuspense(fn, suspense) {
	if (suspense && suspense.pendingBranch) {
		if (isArray(fn)) suspense.effects.push(...fn);
		else suspense.effects.push(fn);
	} else queuePostFlushCb(fn);
}
var Fragment = /* @__PURE__ */ Symbol.for("v-fgt");
var Text = /* @__PURE__ */ Symbol.for("v-txt");
var Comment = /* @__PURE__ */ Symbol.for("v-cmt");
var Static = /* @__PURE__ */ Symbol.for("v-stc");
var blockStack = [];
var currentBlock = null;
function openBlock(disableTracking = false) {
	blockStack.push(currentBlock = disableTracking ? null : []);
}
function closeBlock() {
	blockStack.pop();
	currentBlock = blockStack[blockStack.length - 1] || null;
}
var isBlockTreeEnabled = 1;
function setBlockTracking(value, inVOnce = false) {
	isBlockTreeEnabled += value;
	if (value < 0 && currentBlock && inVOnce) currentBlock.hasOnce = true;
}
function setupBlock(vnode) {
	vnode.dynamicChildren = isBlockTreeEnabled > 0 ? currentBlock || EMPTY_ARR : null;
	closeBlock();
	if (isBlockTreeEnabled > 0 && currentBlock) currentBlock.push(vnode);
	return vnode;
}
function createElementBlock(type, props, children, patchFlag, dynamicProps, shapeFlag) {
	return setupBlock(createBaseVNode(type, props, children, patchFlag, dynamicProps, shapeFlag, true));
}
function createBlock(type, props, children, patchFlag, dynamicProps) {
	return setupBlock(createVNode(type, props, children, patchFlag, dynamicProps, true));
}
function isVNode(value) {
	return value ? value.__v_isVNode === true : false;
}
function isSameVNodeType(n1, n2) {
	if (n2.shapeFlag & 6 && n1.component) {
		const dirtyInstances = hmrDirtyComponents.get(n2.type);
		if (dirtyInstances && dirtyInstances.has(n1.component)) {
			n1.shapeFlag &= -257;
			n2.shapeFlag &= -513;
			return false;
		}
	}
	return n1.type === n2.type && n1.key === n2.key;
}
var vnodeArgsTransformer;
var createVNodeWithArgsTransform = (...args) => {
	return _createVNode(...vnodeArgsTransformer ? vnodeArgsTransformer(args, currentRenderingInstance) : args);
};
var normalizeKey = ({ key }) => key != null ? key : null;
var normalizeRef = ({ ref, ref_key, ref_for }) => {
	if (typeof ref === "number") ref = "" + ref;
	return ref != null ? isString(ref) || /* @__PURE__ */ isRef(ref) || isFunction(ref) ? {
		i: currentRenderingInstance,
		r: ref,
		k: ref_key,
		f: !!ref_for
	} : ref : null;
};
function createBaseVNode(type, props = null, children = null, patchFlag = 0, dynamicProps = null, shapeFlag = type === Fragment ? 0 : 1, isBlockNode = false, needFullChildrenNormalization = false) {
	const vnode = {
		__v_isVNode: true,
		__v_skip: true,
		type,
		props,
		key: props && normalizeKey(props),
		ref: props && normalizeRef(props),
		scopeId: currentScopeId,
		slotScopeIds: null,
		children,
		component: null,
		suspense: null,
		ssContent: null,
		ssFallback: null,
		dirs: null,
		transition: null,
		el: null,
		anchor: null,
		target: null,
		targetStart: null,
		targetAnchor: null,
		staticCount: 0,
		shapeFlag,
		patchFlag,
		dynamicProps,
		dynamicChildren: null,
		appContext: null,
		ctx: currentRenderingInstance
	};
	if (needFullChildrenNormalization) {
		normalizeChildren(vnode, children);
		if (shapeFlag & 128) type.normalize(vnode);
	} else if (children) vnode.shapeFlag |= isString(children) ? 8 : 16;
	if (vnode.key !== vnode.key) warn$1(`VNode created with invalid key (NaN). VNode type:`, vnode.type);
	if (props && vnode.shapeFlag & 1) {
		const overwritingProp = props.innerHTML != null ? "innerHTML" : props.textContent != null ? "textContent" : null;
		if (overwritingProp && hasContentChildren(vnode.children)) warn$1(`The \`${overwritingProp}\` prop on <${vnode.type}> will override its children. Remove either the \`${overwritingProp}\` prop or the children.`);
	}
	if (isBlockTreeEnabled > 0 && !isBlockNode && currentBlock && (vnode.patchFlag > 0 || shapeFlag & 6) && vnode.patchFlag !== 32) currentBlock.push(vnode);
	return vnode;
}
function hasContentChildren(children) {
	if (isString(children)) return children !== "";
	if (isArray(children)) return children.length > 0;
	return false;
}
var createVNode = createVNodeWithArgsTransform;
function _createVNode(type, props = null, children = null, patchFlag = 0, dynamicProps = null, isBlockNode = false) {
	if (!type || type === NULL_DYNAMIC_COMPONENT) {
		if (!type) warn$1(`Invalid vnode type when creating vnode: ${type}.`);
		type = Comment;
	}
	if (isVNode(type)) {
		const cloned = cloneVNode(type, props, true);
		if (children) normalizeChildren(cloned, children);
		if (isBlockTreeEnabled > 0 && !isBlockNode && currentBlock) {
			if (cloned.shapeFlag & 6) currentBlock[currentBlock.indexOf(type)] = cloned;
			else currentBlock.push(cloned);
		}
		cloned.patchFlag = -2;
		return cloned;
	}
	if (isClassComponent(type)) type = type.__vccOpts;
	if (props) {
		props = guardReactiveProps(props);
		let { class: klass, style } = props;
		if (klass && !isString(klass)) props.class = normalizeClass(klass);
		if (isObject(style)) {
			if (/* @__PURE__ */ isProxy(style) && !isArray(style)) style = extend({}, style);
			props.style = normalizeStyle(style);
		}
	}
	const shapeFlag = isString(type) ? 1 : isSuspense(type) ? 128 : isTeleport(type) ? 64 : isObject(type) ? 4 : isFunction(type) ? 2 : 0;
	if (shapeFlag & 4 && /* @__PURE__ */ isProxy(type)) {
		type = /* @__PURE__ */ toRaw(type);
		warn$1(`Vue received a Component that was made a reactive object. This can lead to unnecessary performance overhead and should be avoided by marking the component with \`markRaw\` or using \`shallowRef\` instead of \`ref\`.`, `
Component that was made reactive: `, type);
	}
	return createBaseVNode(type, props, children, patchFlag, dynamicProps, shapeFlag, isBlockNode, true);
}
function guardReactiveProps(props) {
	if (!props) return null;
	if (/* @__PURE__ */ isProxy(props)) return extend({}, props);
	return isInternalObject(props) ? extend({}, props[rawAttrsKey] || props) : props;
}
function cloneVNode(vnode, extraProps, mergeRef = false, cloneTransition = false) {
	const { props, ref, patchFlag, children, transition } = vnode;
	const mergedProps = extraProps ? mergeProps(props || {}, extraProps) : props;
	const cloned = {
		__v_isVNode: true,
		__v_skip: true,
		type: vnode.type,
		props: mergedProps,
		key: mergedProps && normalizeKey(mergedProps),
		ref: extraProps && extraProps.ref ? mergeRef && ref ? isArray(ref) ? ref.concat(normalizeRef(extraProps)) : [ref, normalizeRef(extraProps)] : normalizeRef(extraProps) : ref,
		scopeId: vnode.scopeId,
		slotScopeIds: vnode.slotScopeIds,
		children: patchFlag === -1 && isArray(children) ? children.map(deepCloneVNode) : children,
		target: vnode.target,
		targetStart: vnode.targetStart,
		targetAnchor: vnode.targetAnchor,
		staticCount: vnode.staticCount,
		shapeFlag: vnode.shapeFlag,
		patchFlag: extraProps && vnode.type !== Fragment ? patchFlag === -1 ? 16 : patchFlag | 16 : patchFlag,
		dynamicProps: vnode.dynamicProps,
		dynamicChildren: vnode.dynamicChildren,
		appContext: vnode.appContext,
		dirs: vnode.dirs,
		transition,
		component: vnode.component,
		suspense: vnode.suspense,
		ssContent: vnode.ssContent && cloneVNode(vnode.ssContent),
		ssFallback: vnode.ssFallback && cloneVNode(vnode.ssFallback),
		placeholder: vnode.placeholder,
		el: vnode.el,
		anchor: vnode.anchor,
		ctx: vnode.ctx,
		ce: vnode.ce,
		cacheIndex: vnode.cacheIndex
	};
	if (transition && cloneTransition) setTransitionHooks(cloned, transition.clone(cloned));
	return cloned;
}
function deepCloneVNode(vnode) {
	const cloned = cloneVNode(vnode);
	if (isArray(vnode.children)) cloned.children = vnode.children.map(deepCloneVNode);
	return cloned;
}
function createTextVNode(text = " ", flag = 0) {
	return createVNode(Text, null, text, flag);
}
function createStaticVNode(content, numberOfNodes) {
	const vnode = createVNode(Static, null, content);
	vnode.staticCount = numberOfNodes;
	return vnode;
}
function createCommentVNode(text = "", asBlock = false) {
	return asBlock ? (openBlock(), createBlock(Comment, null, text)) : createVNode(Comment, null, text);
}
function normalizeVNode(child) {
	if (child == null || typeof child === "boolean") return createVNode(Comment);
	else if (isArray(child)) return createVNode(Fragment, null, child.slice());
	else if (isVNode(child)) return cloneIfMounted(child);
	else return createVNode(Text, null, String(child));
}
function cloneIfMounted(child) {
	return child.el === null && child.patchFlag !== -1 || child.memo ? child : cloneVNode(child);
}
function normalizeChildren(vnode, children) {
	let type = 0;
	const { shapeFlag } = vnode;
	if (children == null) children = null;
	else if (isArray(children)) type = 16;
	else if (typeof children === "object") {
		if (shapeFlag & 65) {
			const slot = children.default;
			if (slot) {
				slot._c && (slot._d = false);
				normalizeChildren(vnode, slot());
				slot._c && (slot._d = true);
			}
			return;
		} else {
			type = 32;
			const slotFlag = children._;
			if (!slotFlag && !isInternalObject(children)) children._ctx = currentRenderingInstance;
			else if (slotFlag === 3 && currentRenderingInstance) {
				if (currentRenderingInstance.slots._ === 1) children._ = 1;
				else {
					children._ = 2;
					vnode.patchFlag |= 1024;
				}
			}
		}
	} else if (isFunction(children)) {
		if (shapeFlag & 65) {
			normalizeChildren(vnode, { default: children });
			return;
		}
		children = {
			default: children,
			_ctx: currentRenderingInstance
		};
		type = 32;
	} else {
		children = String(children);
		if (shapeFlag & 64) {
			type = 16;
			children = [createTextVNode(children)];
		} else type = 8;
	}
	vnode.children = children;
	vnode.shapeFlag |= type;
}
function mergeProps(...args) {
	const ret = {};
	for (let i = 0; i < args.length; i++) {
		const toMerge = args[i];
		for (const key in toMerge) if (key === "class") {
			if (ret.class !== toMerge.class) ret.class = normalizeClass([ret.class, toMerge.class]);
		} else if (key === "style") ret.style = normalizeStyle([ret.style, toMerge.style]);
		else if (isOn(key)) {
			const existing = ret[key];
			const incoming = toMerge[key];
			if (incoming && existing !== incoming && !(isArray(existing) && existing.includes(incoming))) ret[key] = existing ? [].concat(existing, incoming) : incoming;
			else if (incoming == null && existing == null && !isModelListener(key)) ret[key] = incoming;
		} else if (key !== "") ret[key] = toMerge[key];
	}
	return ret;
}
function invokeVNodeHook(hook, instance, vnode, prevVNode = null) {
	callWithAsyncErrorHandling(hook, instance, 7, [vnode, prevVNode]);
}
var emptyAppContext = /* @__PURE__ */ createAppContext();
var uid = 0;
function getNextUid() {
	return uid;
}
function createComponentInstance(vnode, parent, suspense) {
	const type = vnode.type;
	const appContext = (parent ? parent.appContext : vnode.appContext) || emptyAppContext;
	const instance = {
		uid: uid++,
		vnode,
		type,
		parent,
		appContext,
		root: null,
		next: null,
		subTree: null,
		effect: null,
		update: null,
		job: null,
		scope: new EffectScope(true),
		render: null,
		proxy: null,
		exposed: null,
		exposeProxy: null,
		withProxy: null,
		provides: parent ? parent.provides : Object.create(appContext.provides),
		ids: parent ? parent.ids : [
			"",
			0,
			0
		],
		accessCache: null,
		renderCache: [],
		components: null,
		directives: null,
		propsOptions: normalizePropsOptions(type, appContext),
		emitsOptions: normalizeEmitsOptions(type, appContext),
		emit: null,
		emitted: null,
		propsDefaults: EMPTY_OBJ,
		inheritAttrs: type.inheritAttrs,
		ctx: EMPTY_OBJ,
		data: EMPTY_OBJ,
		props: EMPTY_OBJ,
		attrs: EMPTY_OBJ,
		slots: EMPTY_OBJ,
		refs: EMPTY_OBJ,
		setupState: EMPTY_OBJ,
		setupContext: null,
		suspense,
		suspenseId: suspense ? suspense.pendingId : 0,
		asyncDep: null,
		asyncResolved: false,
		isMounted: false,
		isUnmounted: false,
		isDeactivated: false,
		bc: null,
		c: null,
		bm: null,
		m: null,
		bu: null,
		u: null,
		um: null,
		bum: null,
		da: null,
		a: null,
		rtg: null,
		rtc: null,
		ec: null,
		sp: null
	};
	instance.ctx = createDevRenderContext(instance);
	instance.root = parent ? parent.root : instance;
	instance.emit = emit.bind(null, instance);
	if (vnode.ce) vnode.ce(instance);
	return instance;
}
var currentInstance = null;
var getCurrentInstance = () => currentInstance || currentRenderingInstance;
var internalSetCurrentInstance;
var setInSSRSetupState;
{
	const g = getGlobalThis();
	const registerGlobalSetter = (key, setter) => {
		let setters;
		if (!(setters = g[key])) setters = g[key] = [];
		setters.push(setter);
		return (v) => {
			if (setters.length > 1) setters.forEach((set) => set(v));
			else setters[0](v);
		};
	};
	internalSetCurrentInstance = registerGlobalSetter(`__VUE_INSTANCE_SETTERS__`, (v) => currentInstance = v);
	setInSSRSetupState = registerGlobalSetter(`__VUE_SSR_SETTERS__`, (v) => isInSSRComponentSetup = v);
}
var setCurrentInstance = (instance) => {
	const prev = currentInstance;
	internalSetCurrentInstance(instance);
	instance.scope.on();
	return () => {
		instance.scope.off();
		internalSetCurrentInstance(prev);
	};
};
var unsetCurrentInstance = () => {
	currentInstance && currentInstance.scope.off();
	internalSetCurrentInstance(null);
};
var isBuiltInTag = /* @__PURE__ */ makeMap("slot,component");
function validateComponentName(name, { isNativeTag }) {
	if (isBuiltInTag(name) || isNativeTag(name)) warn$1("Do not use built-in or reserved HTML elements as component id: " + name);
}
function isStatefulComponent(instance) {
	return instance.vnode.shapeFlag & 4;
}
var isInSSRComponentSetup = false;
function setupComponent(instance, isSSR = false, optimized = false) {
	isSSR && setInSSRSetupState(isSSR);
	const { props, children } = instance.vnode;
	const isStateful = isStatefulComponent(instance);
	initProps(instance, props, isStateful, isSSR);
	initSlots(instance, children, optimized || isSSR);
	const setupResult = isStateful ? setupStatefulComponent(instance, isSSR) : void 0;
	isSSR && setInSSRSetupState(false);
	return setupResult;
}
function setupStatefulComponent(instance, isSSR) {
	const Component = instance.type;
	if (Component.name) validateComponentName(Component.name, instance.appContext.config);
	if (Component.components) {
		const names = Object.keys(Component.components);
		for (let i = 0; i < names.length; i++) validateComponentName(names[i], instance.appContext.config);
	}
	if (Component.directives) {
		const names = Object.keys(Component.directives);
		for (let i = 0; i < names.length; i++) validateDirectiveName(names[i]);
	}
	if (Component.compilerOptions && isRuntimeOnly()) warn$1(`"compilerOptions" is only supported when using a build of Vue that includes the runtime compiler. Since you are using a runtime-only build, the options should be passed via your build tool config instead.`);
	instance.accessCache = /* @__PURE__ */ Object.create(null);
	instance.proxy = new Proxy(instance.ctx, PublicInstanceProxyHandlers);
	exposePropsOnRenderContext(instance);
	const { setup } = Component;
	if (setup) {
		pauseTracking();
		const setupContext = instance.setupContext = setup.length > 1 ? createSetupContext(instance) : null;
		const reset = setCurrentInstance(instance);
		const setupResult = callWithErrorHandling(setup, instance, 0, [/* @__PURE__ */ shallowReadonly(instance.props), setupContext]);
		const isAsyncSetup = isPromise(setupResult);
		resetTracking();
		reset();
		if ((isAsyncSetup || instance.sp) && !isAsyncWrapper(instance)) markAsyncBoundary(instance);
		if (isAsyncSetup) {
			setupResult.then(unsetCurrentInstance, unsetCurrentInstance);
			if (isSSR) return setupResult.then((resolvedResult) => {
				setInSSRSetupState(true);
				try {
					handleSetupResult(instance, resolvedResult, isSSR);
				} finally {
					setInSSRSetupState(false);
				}
			}).catch((e) => {
				handleError(e, instance, 0, void 0, true);
				instance.ssrRender = (_, push) => push("<!---->");
			});
			else {
				instance.asyncDep = setupResult;
				if (!instance.suspense) warn$1(`Component <${formatComponentName(instance, Component)}>: setup function returned a promise, but no <Suspense> boundary was found in the parent component tree. A component with async setup() must be nested in a <Suspense> in order to be rendered.`);
			}
		} else handleSetupResult(instance, setupResult, isSSR);
	} else finishComponentSetup(instance, isSSR);
}
function handleSetupResult(instance, setupResult, isSSR) {
	if (isFunction(setupResult)) {
		if (instance.type.__ssrInlineRender) instance.ssrRender = setupResult;
		else instance.render = setupResult;
	} else if (isObject(setupResult)) {
		if (isVNode(setupResult)) warn$1(`setup() should not return VNodes directly - return a render function instead.`);
		instance.devtoolsRawSetupState = setupResult;
		instance.setupState = proxyRefs(setupResult);
		exposeSetupStateOnRenderContext(instance);
	} else if (setupResult !== void 0) warn$1(`setup() should return an object. Received: ${setupResult === null ? "null" : typeof setupResult}`);
	finishComponentSetup(instance, isSSR);
}
var compile;
var installWithProxy;
var isRuntimeOnly = () => !compile;
function finishComponentSetup(instance, isSSR, skipOptions) {
	const Component = instance.type;
	if (!instance.render) {
		if (!isSSR && compile && !Component.render) {
			const template = Component.template || false;
			if (template) {
				startMeasure(instance, `compile`);
				const { isCustomElement, compilerOptions } = instance.appContext.config;
				const { delimiters, compilerOptions: componentCompilerOptions } = Component;
				Component.render = compile(template, extend(extend({
					isCustomElement,
					delimiters
				}, compilerOptions), componentCompilerOptions));
				endMeasure(instance, `compile`);
			}
		}
		instance.render = Component.render || NOOP;
		if (installWithProxy) installWithProxy(instance);
	}
	if (!Component.render && instance.render === NOOP && !isSSR) {
		if (!compile && Component.template) warn$1("Component provided template option but runtime compilation is not supported in this build of Vue. Configure your bundler to alias \"vue\" to \"vue/dist/vue.esm-bundler.js\".");
		else warn$1(`Component is missing template or render function: `, Component);
	}
}
var rawAttrsKey = /* @__PURE__ */ Symbol();
var attrsProxyHandlers = {
	get(target, key) {
		markAttrsAccessed();
		track(target, "get", "");
		return key === rawAttrsKey ? target : target[key];
	},
	set() {
		warn$1(`setupContext.attrs is readonly.`);
		return false;
	},
	deleteProperty() {
		warn$1(`setupContext.attrs is readonly.`);
		return false;
	}
};
function getSlotsProxy(instance) {
	return new Proxy(instance.slots, { get(target, key) {
		track(instance, "get", "$slots");
		return target[key];
	} });
}
function createSetupContext(instance) {
	const expose = (exposed) => {
		if (instance.exposed) warn$1(`expose() should be called only once per setup().`);
		if (exposed != null) {
			let exposedType = typeof exposed;
			if (exposedType === "object") {
				if (isArray(exposed)) exposedType = "array";
				else if (/* @__PURE__ */ isRef(exposed)) exposedType = "ref";
			}
			if (exposedType !== "object") warn$1(`expose() should be passed a plain object, received ${exposedType}.`);
		}
		instance.exposed = exposed || {};
	};
	{
		let attrsProxy;
		let slotsProxy;
		return Object.freeze({
			get attrs() {
				return attrsProxy || (attrsProxy = new Proxy(instance.attrs, attrsProxyHandlers));
			},
			get slots() {
				return slotsProxy || (slotsProxy = getSlotsProxy(instance));
			},
			get emit() {
				return (event, ...args) => instance.emit(event, ...args);
			},
			expose
		});
	}
}
function getComponentPublicInstance(instance) {
	if (instance.exposed) return instance.exposeProxy || (instance.exposeProxy = new Proxy(proxyRefs(markRaw(instance.exposed)), {
		get(target, key) {
			if (key in target) return target[key];
			else if (key in publicPropertiesMap) return publicPropertiesMap[key](instance);
		},
		has(target, key) {
			return key in target || key in publicPropertiesMap;
		}
	}));
	else return instance.proxy;
}
var classifyRE = /(?:^|[-_])\w/g;
var classify = (str) => str.replace(classifyRE, (c) => c.toUpperCase()).replace(/[-_]/g, "");
function getComponentName(Component, includeInferred = true) {
	return isFunction(Component) ? Component.displayName || Component.name : Component.name || includeInferred && Component.__name;
}
function formatComponentName(instance, Component, isRoot = false) {
	let name = getComponentName(Component);
	if (!name && Component.__file) {
		const match = Component.__file.match(/([^/\\]+)\.\w+$/);
		if (match) name = match[1];
	}
	if (!name && instance) {
		const inferFromRegistry = (registry) => {
			for (const key in registry) if (registry[key] === Component) return key;
		};
		name = inferFromRegistry(instance.components) || instance.parent && inferFromRegistry(instance.parent.type.components) || inferFromRegistry(instance.appContext.components);
	}
	return name ? classify(name) : isRoot ? `App` : `Anonymous`;
}
function isClassComponent(value) {
	return isFunction(value) && "__vccOpts" in value;
}
var computed = (getterOrOptions, debugOptions) => {
	const c = /* @__PURE__ */ computed$1(getterOrOptions, debugOptions, isInSSRComponentSetup);
	{
		const i = getCurrentInstance();
		if (i && i.appContext.config.warnRecursiveComputed) c._warnRecursive = true;
	}
	return c;
};
function initCustomFormatter() {
	if (typeof window === "undefined") return;
	const vueStyle = { style: "color:#3ba776" };
	const numberStyle = { style: "color:#1677ff" };
	const stringStyle = { style: "color:#f5222d" };
	const keywordStyle = { style: "color:#eb2f96" };
	const formatter = {
		__vue_custom_formatter: true,
		header(obj) {
			if (!isObject(obj)) return null;
			if (obj.__isVue) return [
				"div",
				vueStyle,
				`VueInstance`
			];
			else if (/* @__PURE__ */ isRef(obj)) {
				pauseTracking();
				const value = obj.value;
				resetTracking();
				return [
					"div",
					{},
					[
						"span",
						vueStyle,
						genRefFlag(obj)
					],
					"<",
					formatValue(value),
					`>`
				];
			} else if (/* @__PURE__ */ isReactive(obj)) return [
				"div",
				{},
				[
					"span",
					vueStyle,
					/* @__PURE__ */ isShallow(obj) ? "ShallowReactive" : "Reactive"
				],
				"<",
				formatValue(obj),
				`>${/* @__PURE__ */ isReadonly(obj) ? ` (readonly)` : ``}`
			];
			else if (/* @__PURE__ */ isReadonly(obj)) return [
				"div",
				{},
				[
					"span",
					vueStyle,
					/* @__PURE__ */ isShallow(obj) ? "ShallowReadonly" : "Readonly"
				],
				"<",
				formatValue(obj),
				">"
			];
			return null;
		},
		hasBody(obj) {
			return obj && obj.__isVue;
		},
		body(obj) {
			if (obj && obj.__isVue) return [
				"div",
				{},
				...formatInstance(obj.$)
			];
		}
	};
	function formatInstance(instance) {
		const blocks = [];
		if (instance.type.props && instance.props) blocks.push(createInstanceBlock("props", /* @__PURE__ */ toRaw(instance.props)));
		if (instance.setupState !== EMPTY_OBJ) blocks.push(createInstanceBlock("setup", instance.setupState));
		if (instance.data !== EMPTY_OBJ) blocks.push(createInstanceBlock("data", /* @__PURE__ */ toRaw(instance.data)));
		const computed = extractKeys(instance, "computed");
		if (computed) blocks.push(createInstanceBlock("computed", computed));
		const injected = extractKeys(instance, "inject");
		if (injected) blocks.push(createInstanceBlock("injected", injected));
		blocks.push([
			"div",
			{},
			[
				"span",
				{ style: keywordStyle.style + ";opacity:0.66" },
				"$ (internal): "
			],
			["object", { object: instance }]
		]);
		return blocks;
	}
	function createInstanceBlock(type, target) {
		target = extend({}, target);
		if (!Object.keys(target).length) return ["span", {}];
		return [
			"div",
			{ style: "line-height:1.25em;margin-bottom:0.6em" },
			[
				"div",
				{ style: "color:#476582" },
				type
			],
			[
				"div",
				{ style: "padding-left:1.25em" },
				...Object.keys(target).map((key) => {
					return [
						"div",
						{},
						[
							"span",
							keywordStyle,
							key + ": "
						],
						formatValue(target[key], false)
					];
				})
			]
		];
	}
	function formatValue(v, asRaw = true) {
		if (typeof v === "number") return [
			"span",
			numberStyle,
			v
		];
		else if (typeof v === "string") return [
			"span",
			stringStyle,
			JSON.stringify(v)
		];
		else if (typeof v === "boolean") return [
			"span",
			keywordStyle,
			v
		];
		else if (isObject(v)) return ["object", { object: asRaw ? /* @__PURE__ */ toRaw(v) : v }];
		else return [
			"span",
			stringStyle,
			String(v)
		];
	}
	function extractKeys(instance, type) {
		const Comp = instance.type;
		if (isFunction(Comp)) return;
		const extracted = {};
		for (const key in instance.ctx) if (isKeyOfType(Comp, key, type)) extracted[key] = instance.ctx[key];
		return extracted;
	}
	function isKeyOfType(Comp, key, type) {
		const opts = Comp[type];
		if (isArray(opts) && opts.includes(key) || isObject(opts) && key in opts) return true;
		if (Comp.extends && isKeyOfType(Comp.extends, key, type)) return true;
		if (Comp.mixins && Comp.mixins.some((m) => isKeyOfType(m, key, type))) return true;
	}
	function genRefFlag(v) {
		if (/* @__PURE__ */ isShallow(v)) return `ShallowRef`;
		if (v.effect) return `ComputedRef`;
		return `Ref`;
	}
	if (window.devtoolsFormatters) window.devtoolsFormatters.push(formatter);
	else window.devtoolsFormatters = [formatter];
}
var version = "3.5.47";
var warn = warn$1;
// node_modules/@vue/runtime-dom/dist/runtime-dom.esm-bundler.js
/**
* @vue/runtime-dom v3.5.47
* (c) 2018-present Yuxi (Evan) You and Vue contributors
* @license MIT
**/
var policy = void 0;
var tt = typeof window !== "undefined" && window.trustedTypes;
if (tt) try {
	policy = /* @__PURE__ */ tt.createPolicy("vue", { createHTML: (val) => val });
} catch (e) {
	warn(`Error creating trusted types policy: ${e}`);
}
var unsafeToTrustedHTML = policy ? (val) => policy.createHTML(val) : (val) => val;
var svgNS = "http://www.w3.org/2000/svg";
var mathmlNS = "http://www.w3.org/1998/Math/MathML";
var doc = typeof document !== "undefined" ? document : null;
var templateContainer = doc && /* @__PURE__ */ doc.createElement("template");
var nodeOps = {
	insert: (child, parent, anchor) => {
		parent.insertBefore(child, anchor || null);
	},
	remove: (child) => {
		const parent = child.parentNode;
		if (parent) parent.removeChild(child);
	},
	createElement: (tag, namespace, is, props) => {
		const el = namespace === "svg" ? doc.createElementNS(svgNS, tag) : namespace === "mathml" ? doc.createElementNS(mathmlNS, tag) : is ? doc.createElement(tag, { is }) : doc.createElement(tag);
		if (tag === "select" && props && props.multiple != null) el.setAttribute("multiple", props.multiple);
		return el;
	},
	createText: (text) => doc.createTextNode(text),
	createComment: (text) => doc.createComment(text),
	setText: (node, text) => {
		node.nodeValue = text;
	},
	setElementText: (el, text) => {
		el.textContent = text;
	},
	parentNode: (node) => node.parentNode,
	nextSibling: (node) => node.nextSibling,
	querySelector: (selector) => doc.querySelector(selector),
	setScopeId(el, id) {
		el.setAttribute(id, "");
	},
	insertStaticContent(content, parent, anchor, namespace, start, end) {
		const before = anchor ? anchor.previousSibling : parent.lastChild;
		if (start && (start === end || start.nextSibling)) while (true) {
			parent.insertBefore(start.cloneNode(true), anchor);
			if (start === end || !(start = start.nextSibling)) break;
		}
		else {
			templateContainer.innerHTML = unsafeToTrustedHTML(namespace === "svg" ? `<svg>${content}</svg>` : namespace === "mathml" ? `<math>${content}</math>` : content);
			const template = templateContainer.content;
			if (namespace === "svg" || namespace === "mathml") {
				const wrapper = template.firstChild;
				while (wrapper.firstChild) template.appendChild(wrapper.firstChild);
				template.removeChild(wrapper);
			}
			parent.insertBefore(template, anchor);
		}
		return [before ? before.nextSibling : parent.firstChild, anchor ? anchor.previousSibling : parent.lastChild];
	}
};
var vtcKey = /* @__PURE__ */ Symbol("_vtc");
function patchClass(el, value, isSVG) {
	const transitionClasses = el[vtcKey];
	if (transitionClasses) value = (value ? [value, ...transitionClasses] : [...transitionClasses]).join(" ");
	if (value == null) el.removeAttribute("class");
	else if (isSVG) el.setAttribute("class", value);
	else el.className = value;
}
var vShowOriginalDisplay = /* @__PURE__ */ Symbol("_vod");
var vShowHidden = /* @__PURE__ */ Symbol("_vsh");
var CSS_VAR_TEXT = /* @__PURE__ */ Symbol("CSS_VAR_TEXT");
var displayRE = /(?:^|;)\s*display\s*:/;
function patchStyle(el, prev, next) {
	const style = el.style;
	const isCssString = isString(next);
	let hasControlledDisplay = false;
	if (next && !isCssString) {
		if (prev) {
			if (!isString(prev)) {
				for (const key in prev) if (next[key] == null) setStyle(style, key, "");
			} else for (const prevStyle of prev.split(";")) {
				const key = prevStyle.slice(0, prevStyle.indexOf(":")).trim();
				if (next[key] == null) setStyle(style, key, "");
			}
		}
		for (const key in next) {
			if (key === "display") hasControlledDisplay = true;
			const value = next[key];
			if (value != null) {
				if (!shouldPreserveTextareaResizeStyle(el, key, !isString(prev) && prev ? prev[key] : void 0, value)) setStyle(style, key, value);
			} else setStyle(style, key, "");
		}
	} else if (isCssString) {
		if (prev !== next) {
			const cssVarText = style[CSS_VAR_TEXT];
			if (cssVarText) next += ";" + cssVarText;
			style.cssText = next;
			hasControlledDisplay = displayRE.test(next);
		}
	} else if (prev) el.removeAttribute("style");
	if (vShowOriginalDisplay in el) {
		if (!isCssString || prev !== next) el[vShowOriginalDisplay] = hasControlledDisplay ? style.display : "";
		if (el[vShowHidden]) style.display = "none";
	}
}
var semicolonRE = /[^\\];\s*$/;
var importantRE = /\s*!important$/;
function setStyle(style, name, val) {
	if (isArray(val)) val.forEach((v) => setStyle(style, name, v));
	else {
		if (val == null) val = "";
		if (semicolonRE.test(val)) warn(`Unexpected semicolon at the end of '${name}' style value: '${val}'`);
		if (name.startsWith("--")) {
			if (importantRE.test(val)) style.setProperty(name, val.replace(importantRE, ""), "important");
			else style.setProperty(name, val);
		} else {
			const prefixed = autoPrefix(style, name);
			if (importantRE.test(val)) style.setProperty(hyphenate(prefixed), val.replace(importantRE, ""), "important");
			else style[prefixed] = val;
		}
	}
}
var prefixes = [
	"Webkit",
	"Moz",
	"ms"
];
var prefixCache = {};
function autoPrefix(style, rawName) {
	const cached = prefixCache[rawName];
	if (cached) return cached;
	let name = camelize(rawName);
	if (name !== "filter" && name in style) return prefixCache[rawName] = name;
	name = capitalize(name);
	for (let i = 0; i < prefixes.length; i++) {
		const prefixed = prefixes[i] + name;
		if (prefixed in style) return prefixCache[rawName] = prefixed;
	}
	return rawName;
}
function shouldPreserveTextareaResizeStyle(el, key, prev, next) {
	return el.tagName === "TEXTAREA" && (key === "width" || key === "height") && isString(next) && prev === next;
}
var xlinkNS = "http://www.w3.org/1999/xlink";
function patchAttr(el, key, value, isSVG, instance, isBoolean = isSpecialBooleanAttr(key)) {
	if (isSVG && key.startsWith("xlink:")) {
		if (value == null) el.removeAttributeNS(xlinkNS, key.slice(6, key.length));
		else el.setAttributeNS(xlinkNS, key, value);
	} else if (value == null || isBoolean && !includeBooleanAttr(value)) el.removeAttribute(key);
	else el.setAttribute(key, isBoolean ? "" : isSymbol(value) ? String(value) : value);
}
function patchDOMProp(el, key, value, parentComponent, attrName) {
	if (key === "innerHTML" || key === "textContent") {
		if (value != null) el[key] = key === "innerHTML" ? unsafeToTrustedHTML(value) : value;
		return;
	}
	const tag = el.tagName;
	if (key === "value" && tag !== "PROGRESS" && !tag.includes("-")) {
		const oldValue = tag === "OPTION" ? el.getAttribute("value") || "" : el.value;
		const newValue = value == null ? el.type === "checkbox" ? "on" : "" : String(value);
		if (oldValue !== newValue || !("_value" in el)) el.value = newValue;
		if (value == null) el.removeAttribute(key);
		el._value = value;
		return;
	}
	let needRemove = false;
	if (value === "" || value == null) {
		const type = typeof el[key];
		if (type === "boolean") value = includeBooleanAttr(value);
		else if (value == null && type === "string") {
			value = "";
			needRemove = true;
		} else if (type === "number") {
			value = 0;
			needRemove = true;
		}
	}
	try {
		el[key] = value;
	} catch (e) {
		if (!needRemove) warn(`Failed setting prop "${key}" on <${tag.toLowerCase()}>: value ${value} is invalid.`, e);
	}
	needRemove && el.removeAttribute(attrName || key);
}
function addEventListener(el, event, handler, options) {
	el.addEventListener(event, handler, options);
}
function removeEventListener(el, event, handler, options) {
	el.removeEventListener(event, handler, options);
}
var veiKey = /* @__PURE__ */ Symbol("_vei");
function patchEvent(el, rawName, prevValue, nextValue, instance = null) {
	const invokers = el[veiKey] || (el[veiKey] = {});
	const existingInvoker = invokers[rawName];
	if (nextValue && existingInvoker) existingInvoker.value = sanitizeEventValue(nextValue, rawName);
	else {
		const [name, options] = parseName(rawName);
		if (nextValue) addEventListener(el, name, invokers[rawName] = createInvoker(sanitizeEventValue(nextValue, rawName), instance), options);
		else if (existingInvoker) {
			removeEventListener(el, name, existingInvoker, options);
			invokers[rawName] = void 0;
		}
	}
}
var optionsModifierRE = /(Once|Passive|Capture)$/;
var optionsModifierEventRE = /^on:?(?:Once|Passive|Capture)$/;
function parseName(name) {
	let options;
	let m;
	while ((m = name.match(optionsModifierRE)) && !optionsModifierEventRE.test(name)) {
		if (!options) options = {};
		name = name.slice(0, name.length - m[1].length);
		options[m[1].toLowerCase()] = true;
	}
	return [name[2] === ":" ? name.slice(3) : hyphenate(name.slice(2)), options];
}
var cachedNow = 0;
var p = /* @__PURE__ */ Promise.resolve();
var getNow = () => cachedNow || (p.then(() => cachedNow = 0), cachedNow = Date.now());
function createInvoker(initialValue, instance) {
	const invoker = (e) => {
		if (!e._vts) e._vts = Date.now();
		else if (e._vts <= invoker.attached) return;
		const value = invoker.value;
		if (isArray(value)) {
			const originalStop = e.stopImmediatePropagation;
			e.stopImmediatePropagation = () => {
				originalStop.call(e);
				e._stopped = true;
			};
			const handlers = value.slice();
			const args = [e];
			for (let i = 0; i < handlers.length; i++) {
				if (e._stopped) break;
				const handler = handlers[i];
				if (handler) callWithAsyncErrorHandling(handler, instance, 5, args);
			}
		} else callWithAsyncErrorHandling(value, instance, 5, [e]);
	};
	invoker.value = initialValue;
	invoker.attached = getNow();
	return invoker;
}
function sanitizeEventValue(value, propName) {
	if (isFunction(value) || isArray(value)) return value;
	warn(`Wrong type passed as event handler to ${propName} - did you forget @ or : in front of your prop?
Expected function or array of functions, received type ${typeof value}.`);
	return NOOP;
}
var isNativeOn = (key) => key.charCodeAt(0) === 111 && key.charCodeAt(1) === 110 && key.charCodeAt(2) > 96 && key.charCodeAt(2) < 123;
var patchProp = (el, key, prevValue, nextValue, namespace, parentComponent) => {
	const isSVG = namespace === "svg";
	if (key === "class") patchClass(el, nextValue, isSVG);
	else if (key === "style") patchStyle(el, prevValue, nextValue);
	else if (isOn(key)) {
		if (!isModelListener(key)) patchEvent(el, key, prevValue, nextValue, parentComponent);
	} else if (key[0] === "." ? (key = key.slice(1), true) : key[0] === "^" ? (key = key.slice(1), false) : shouldSetAsProp(el, key, nextValue, isSVG)) {
		patchDOMProp(el, key, nextValue);
		if (!el.tagName.includes("-") && (key === "value" || key === "checked" || key === "selected")) patchAttr(el, key, nextValue, isSVG, parentComponent, key !== "value");
	} else if (el._isVueCE && (shouldSetAsPropForVueCE(el, key) || el._def.__asyncLoader && (/[A-Z]/.test(key) || !isString(nextValue)))) patchDOMProp(el, camelize(key), nextValue, parentComponent, key);
	else {
		if (key === "true-value") el._trueValue = nextValue;
		else if (key === "false-value") el._falseValue = nextValue;
		patchAttr(el, key, nextValue, isSVG);
	}
};
function shouldSetAsProp(el, key, value, isSVG) {
	if (isSVG) {
		if (key === "innerHTML" || key === "textContent") return true;
		if (key in el && isNativeOn(key) && isFunction(value)) return true;
		return false;
	}
	if (key === "spellcheck" || key === "draggable" || key === "translate" || key === "autocorrect") return false;
	if (key === "sandbox" && el.tagName === "IFRAME") return false;
	if (key === "form") return false;
	if (key === "list" && el.tagName === "INPUT") return false;
	if (key === "type" && el.tagName === "TEXTAREA") return false;
	if (key === "width" || key === "height") {
		const tag = el.tagName;
		if (tag === "IMG" || tag === "VIDEO" || tag === "CANVAS" || tag === "SOURCE") return false;
	}
	if (isNativeOn(key) && isString(value)) return false;
	return key in el;
}
function shouldSetAsPropForVueCE(el, key) {
	const props = el._def.props;
	if (!props) return false;
	const camelKey = camelize(key);
	return Array.isArray(props) ? props.some((prop) => camelize(prop) === camelKey) : Object.keys(props).some((prop) => camelize(prop) === camelKey);
}
var getModelAssigner = (vnode) => {
	const fn = vnode.props["onUpdate:modelValue"] || false;
	return isArray(fn) ? (value) => invokeArrayFns(fn, value) : fn;
};
function onCompositionStart(e) {
	e.target.composing = true;
}
function onCompositionEnd(e) {
	const target = e.target;
	if (target.composing) {
		target.composing = false;
		target.dispatchEvent(new Event("input"));
	}
}
var assignKey = /* @__PURE__ */ Symbol("_assign");
var initialValueKey = /* @__PURE__ */ Symbol("_initialValue");
function castValue(value, trim, number) {
	if (trim) value = value.trim();
	if (number) value = looseToNumber(value);
	return value;
}
var vModelText = {
	created(el, { modifiers: { lazy, trim, number } }, vnode) {
		if (el.parentNode) {
			if (el.type === "text") el[initialValueKey] = el.defaultValue.replace(/[\r\n]/g, "");
			else if (el.type === "textarea") el[initialValueKey] = el.defaultValue.replace(/\r\n?/g, "\n");
		}
		el[assignKey] = getModelAssigner(vnode);
		const castToNumber = number || vnode.props && vnode.props.type === "number";
		addEventListener(el, lazy ? "change" : "input", (e) => {
			if (e.target.composing) return;
			el[assignKey](castValue(el.value, trim, castToNumber));
		});
		if (trim || castToNumber) addEventListener(el, "change", () => {
			el.value = castValue(el.value, trim, castToNumber);
		});
		if (!lazy) {
			addEventListener(el, "compositionstart", onCompositionStart);
			addEventListener(el, "compositionend", onCompositionEnd);
			addEventListener(el, "change", onCompositionEnd);
		}
	},
	mounted(el, { value, modifiers: { trim, number } }) {
		const newValue = value == null ? "" : value;
		const initialValue = el[initialValueKey];
		delete el[initialValueKey];
		if (initialValue !== void 0 && (el.type === "text" || el.type === "textarea") && el.value !== initialValue) el[assignKey](castValue(el.value, trim, number));
		else el.value = newValue;
	},
	beforeUpdate(el, { value, oldValue, modifiers: { lazy, trim, number } }, vnode) {
		el[assignKey] = getModelAssigner(vnode);
		if (el.composing) return;
		const elValue = (number || el.type === "number") && !/^0\d/.test(el.value) ? looseToNumber(el.value) : el.value;
		const newValue = value == null ? "" : value;
		if (elValue === newValue) return;
		const rootNode = el.getRootNode();
		if ((rootNode instanceof Document || rootNode instanceof ShadowRoot) && rootNode.activeElement === el && el.type !== "range") {
			if (lazy && value === oldValue) return;
			if (trim && el.value.trim() === newValue) return;
		}
		el.value = newValue;
	}
};
var systemModifiers = [
	"ctrl",
	"shift",
	"alt",
	"meta"
];
var modifierGuards = {
	stop: (e) => e.stopPropagation(),
	prevent: (e) => e.preventDefault(),
	self: (e) => e.target !== e.currentTarget,
	ctrl: (e) => !e.ctrlKey,
	shift: (e) => !e.shiftKey,
	alt: (e) => !e.altKey,
	meta: (e) => !e.metaKey,
	left: (e) => "button" in e && e.button !== 0,
	middle: (e) => "button" in e && e.button !== 1,
	right: (e) => "button" in e && e.button !== 2,
	exact: (e, modifiers) => systemModifiers.some((m) => e[`${m}Key`] && !modifiers.includes(m))
};
var withModifiers = (fn, modifiers) => {
	if (!fn) return fn;
	const cache = fn._withMods || (fn._withMods = {});
	const cacheKey = modifiers.join(".");
	return cache[cacheKey] || (cache[cacheKey] = ((event, ...args) => {
		for (let i = 0; i < modifiers.length; i++) {
			const guard = modifierGuards[modifiers[i]];
			if (guard && guard(event, modifiers)) return;
		}
		return fn(event, ...args);
	}));
};
var rendererOptions = /* @__PURE__ */ extend({ patchProp }, nodeOps);
var renderer;
function ensureRenderer() {
	return renderer || (renderer = createRenderer(rendererOptions));
}
var createApp = ((...args) => {
	const app = ensureRenderer().createApp(...args);
	injectNativeTagCheck(app);
	injectCompilerOptionsCheck(app);
	const { mount } = app;
	app.mount = (containerOrSelector) => {
		const container = normalizeContainer(containerOrSelector);
		if (!container) return;
		const component = app._component;
		if (!isFunction(component) && !component.render && !component.template) component.template = container.innerHTML;
		if (container.nodeType === 1) container.textContent = "";
		const proxy = mount(container, false, resolveRootNamespace(container));
		if (container instanceof Element) {
			container.removeAttribute("v-cloak");
			container.setAttribute("data-v-app", "");
		}
		return proxy;
	};
	return app;
});
function resolveRootNamespace(container) {
	if (container instanceof SVGElement) return "svg";
	if (typeof MathMLElement === "function" && container instanceof MathMLElement) return "mathml";
}
function injectNativeTagCheck(app) {
	Object.defineProperty(app.config, "isNativeTag", {
		value: (tag) => isHTMLTag(tag) || isSVGTag(tag) || isMathMLTag(tag),
		writable: false
	});
}
function injectCompilerOptionsCheck(app) {
	if (isRuntimeOnly()) {
		const isCustomElement = app.config.isCustomElement;
		Object.defineProperty(app.config, "isCustomElement", {
			get() {
				return isCustomElement;
			},
			set() {
				warn(`The \`isCustomElement\` config option is deprecated. Use \`compilerOptions.isCustomElement\` instead.`);
			}
		});
		const compilerOptions = app.config.compilerOptions;
		const msg = `The \`compilerOptions\` config option is only respected when using a build of Vue.js that includes the runtime compiler (aka "full build"). Since you are using the runtime-only build, \`compilerOptions\` must be passed to \`@vue/compiler-dom\` in the build setup instead.
- For vue-loader: pass it via vue-loader's \`compilerOptions\` loader option.
- For vue-cli: see https://cli.vuejs.org/guide/webpack.html#modifying-options-of-a-loader
- For vite: pass it via @vitejs/plugin-vue options. See https://github.com/vitejs/vite-plugin-vue/tree/main/packages/plugin-vue#example-for-passing-options-to-vuecompiler-sfc`;
		Object.defineProperty(app.config, "compilerOptions", {
			get() {
				warn(msg);
				return compilerOptions;
			},
			set() {
				warn(msg);
			}
		});
	}
}
function normalizeContainer(container) {
	if (isString(container)) {
		const res = document.querySelector(container);
		if (!res) warn(`Failed to mount app: mount target selector "${container}" returned null.`);
		return res;
	}
	if (window.ShadowRoot && container instanceof window.ShadowRoot && container.mode === "closed") warn(`mounting on a ShadowRoot with \`{mode: "closed"}\` may lead to unpredictable bugs`);
	return container;
}
// node_modules/vue/dist/vue.runtime.esm-bundler.js
/**
* vue v3.5.47
* (c) 2018-present Yuxi (Evan) You and Vue contributors
* @license MIT
**/
function initDev() {
	initCustomFormatter();
}
initDev();
// src/render/settings/settings.css?inline
var settings_default = ":host{--panel:#fff;--panel-2:#f7f7f7;--text:#0f0f0f;--muted:#606060;--faint:#909090;--line:#e7e7e7;--hover:#f2f2f2;--accent:#f03;--accent-hover:#e6002e;--accent-soft:#ffe9ee;--danger:#e81123;--shadow:0 32px 80px #00000047, 0 4px 18px #00000029;--chev:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6'%3E%3Cpath d='M1 1l4 4 4-4' stroke='%23606060' fill='none' stroke-width='1.6' stroke-linecap='round'/%3E%3C/svg%3E\");all:initial;color:var(--text);-webkit-font-smoothing:antialiased;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Helvetica Neue,PingFang SC,Hiragino Sans GB,Microsoft YaHei,sans-serif;font-size:13px;line-height:1.5}:host([data-theme=dark]){--panel:#181818;--panel-2:#202020;--text:#f1f1f1;--muted:#aaa;--faint:#7d7d7d;--line:#303030;--hover:#262626;--accent:#ff4d68;--accent-hover:#f35;--accent-soft:#ff4d6829;--shadow:0 32px 90px #000000b3, 0 4px 18px #00000080;--chev:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6'%3E%3Cpath d='M1 1l4 4 4-4' stroke='%23aaaaaa' fill='none' stroke-width='1.6' stroke-linecap='round'/%3E%3C/svg%3E\")}*{box-sizing:border-box}.mask{backdrop-filter:blur(9px)saturate(120%);background:#0000006b;justify-content:center;align-items:center;animation:.16s ease-out fade-in;display:flex;position:fixed;inset:0}.dialog{background:var(--panel);width:min(780px,92vw);height:min(620px,88vh);color:var(--text);box-shadow:var(--shadow);border-radius:16px;flex-direction:column;animation:.2s cubic-bezier(.2,.9,.3,1.1) pop-in;display:flex;overflow:hidden}.head{border-bottom:1px solid var(--line);background:var(--panel);flex:none;justify-content:space-between;align-items:center;height:68px;padding:0 20px 0 22px;display:flex}.brand{align-items:center;gap:12px;min-width:0;display:flex}.brand-mark{color:#fff;background:linear-gradient(145deg,#ff2b4d,#e6002e);border-radius:10px;flex:none;justify-content:center;align-items:center;width:34px;height:34px;display:inline-flex;box-shadow:0 4px 12px #ff003352}.brand-text{min-width:0}.brand-text h2{letter-spacing:-.01em;white-space:nowrap;text-overflow:ellipsis;margin:0;font-size:15px;font-weight:650;overflow:hidden}.brand-text p{color:var(--muted);white-space:nowrap;text-overflow:ellipsis;margin:1px 0 0;font-size:11.5px;overflow:hidden}.icon-btn{width:34px;height:34px;color:var(--muted);cursor:pointer;background:0 0;border:0;border-radius:9px;flex:none;justify-content:center;align-items:center;padding:0;transition:background-color .12s,color .12s;display:inline-flex}.icon-btn:hover{background:var(--hover);color:var(--text)}.body{flex:auto;min-height:0;display:flex}.tabs{border-right:1px solid var(--line);background:var(--panel-2);flex-direction:column;flex:0 0 164px;gap:2px;padding:16px 10px;display:flex}.tab{height:38px;color:var(--muted);font:inherit;text-align:left;cursor:pointer;background:0 0;border:0;border-radius:9px;align-items:center;gap:9px;padding:0 12px;font-size:13px;font-weight:520;transition:background-color .12s,color .12s;display:flex}.tab:hover{background:var(--hover);color:var(--text)}.tab.active{background:var(--accent-soft);color:var(--accent);font-weight:650}.tab-icon{flex:none;justify-content:center;align-items:center;width:16px;height:16px;display:inline-flex}.tab-icon svg{width:16px;height:16px}.tabs-foot{color:var(--faint);align-items:center;gap:6px;margin-top:auto;padding:10px 12px 2px;font-size:10.5px;display:flex}.dot{background:var(--line);border-radius:50%;width:6px;height:6px}.dot.on{background:var(--accent);box-shadow:0 0 0 3px var(--accent-soft)}.panel{scrollbar-width:thin;scrollbar-color:var(--line) transparent;flex:auto;min-width:0;padding:20px 26px 26px;overflow-y:auto}.panel::-webkit-scrollbar{width:10px}.panel::-webkit-scrollbar-thumb{background-clip:content-box;background-color:var(--line);border:3px solid #0000;border-radius:8px}.section+.section{margin-top:22px}.section h3,.panel>h3{letter-spacing:.09em;text-transform:uppercase;color:var(--faint);margin:0 0 4px;font-size:10.5px;font-weight:700}.row{border-bottom:1px solid var(--line);justify-content:space-between;align-items:center;gap:22px;padding:13px 0;display:flex}.row:last-child{border-bottom:0;padding-bottom:0}.row-sub{border-bottom:0}.sub-title{color:var(--text);margin:14px 0 0;font-size:13px;font-weight:600}.row-actions{flex:none;align-items:center;gap:10px;display:flex}.zoom-row{border-top:1px solid var(--line);margin-top:16px}.row-text{flex-direction:column;gap:2px;min-width:0;display:flex}.row-title{font-size:13px;font-weight:560}.row-desc{color:var(--muted);font-size:11.5px;line-height:1.45}.radio-row{cursor:pointer}.radio-input{width:20px;height:20px;accent-color:var(--accent);cursor:pointer;flex:none;margin:0}.switch-row{cursor:pointer}.switch{cursor:pointer;flex:none;width:42px;height:24px;display:inline-flex;position:relative}.switch input{opacity:0;pointer-events:none;width:1px;height:1px;position:absolute}.switch-track{background:var(--line);border-radius:999px;width:42px;height:24px;transition:background-color .16s;position:relative}.switch-track:after{content:\"\";background:#fff;border-radius:50%;width:20px;height:20px;transition:transform .18s cubic-bezier(.3,.9,.4,1.2);position:absolute;top:2px;left:2px;box-shadow:0 1px 3px #00000047}.switch input:checked+.switch-track{background:var(--accent)}.switch input:checked+.switch-track:after{transform:translate(18px)}.switch input:focus-visible+.switch-track{outline:none}.mode-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin:10px 0 6px;display:grid}.mode-card{border:1.5px solid var(--line);background:var(--panel);cursor:pointer;border-radius:12px;flex-direction:column;gap:6px;padding:13px 14px 15px;transition:border-color .14s,background-color .14s;display:flex;position:relative}.mode-card:hover{border-color:var(--faint)}.mode-card input{opacity:0;pointer-events:none;position:absolute}.mode-card.selected{border-color:var(--accent);background:var(--accent-soft)}.mode-card.disabled{opacity:.55;cursor:default}.mode-card:focus-within{outline:none}.mode-head{justify-content:space-between;align-items:center;gap:8px;display:flex}.mode-head strong{font-size:13px;font-weight:650}.mode-desc{color:var(--muted);font-size:11.5px;line-height:1.5}.check{background:var(--accent);color:#fff;opacity:0;border-radius:50%;flex:none;justify-content:center;align-items:center;width:18px;height:18px;transition:opacity .14s,transform .14s;display:inline-flex;transform:scale(.6)}.check svg{width:13px;height:13px}.mode-card.selected .check{opacity:1;transform:scale(1)}.setting-block{border-bottom:1px solid var(--line);padding:13px 0}.theme-grid{grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin:10px 0 0;display:grid}.theme-card{border:1.5px solid var(--line);background:var(--panel);cursor:pointer;border-radius:12px;flex-direction:column;gap:8px;padding:9px;transition:border-color .14s,background-color .14s;display:flex;position:relative}.theme-card:hover{border-color:var(--faint)}.theme-card input{opacity:0;pointer-events:none;position:absolute}.theme-card.selected{border-color:var(--accent);background:var(--accent-soft)}.theme-card:focus-within{outline:none}.theme-card .check{opacity:0;width:16px;height:16px;position:absolute;top:7px;right:7px;transform:scale(.6)}.theme-card .check svg{width:11px;height:11px}.theme-card.selected .check{opacity:1;transform:scale(1)}.theme-name{font-size:12px;font-weight:560}.theme-preview{border:1px solid var(--line);background:#f4f4f4;border-radius:8px;height:62px;display:flex;overflow:hidden}.theme-preview.dark{background:#181818;border-color:#333}.tp-half{background:#f4f4f4;flex:1;min-width:0;display:flex}.tp-half.dark{background:#181818}.tp-side{background:#0000000d;border-right:1px solid #0000000f;flex:none;width:24%;height:100%}.tp-half.dark .tp-side{background:#ffffff0f;border-color:#ffffff14}.tp-main{flex-direction:column;flex:1;gap:4px;min-width:0;padding:8px 7px;display:flex}.tp-line{background:#00000024;border-radius:2px;height:3px;display:block}.tp-line.w1{width:70%}.tp-line.w2{width:90%}.tp-line.accent{background:#2f6fed;width:55%}.theme-preview.dark .tp-line,.tp-half.dark .tp-line{background:#ffffff38}.theme-preview.dark .tp-line.accent,.tp-half.dark .tp-line.accent{background:#4f86ff}.tp-pill{border:1px solid #00000029;border-radius:4px;height:8px;margin-top:auto;display:block}.theme-preview.dark .tp-pill,.tp-half.dark .tp-pill{border-color:#fff3}.note{background:var(--panel-2);color:var(--muted);border-radius:9px;margin:10px 0 0;padding:9px 12px 9px 15px;font-size:11.5px;line-height:1.5;position:relative}.note:before{content:\"\";background:var(--accent);border-radius:3px;width:3px;position:absolute;top:7px;bottom:7px;left:0}.note a{color:var(--accent)}.status{color:var(--muted);margin:10px 0 0;font-size:11.5px}.error{color:var(--danger);margin:10px 0 0;font-size:11.5px}.confirm{border:1px solid var(--line);background:var(--panel-2);border-radius:11px;align-items:center;gap:12px;margin-top:12px;padding:12px 14px;font-size:12px;display:flex}.confirm-actions{flex:none;gap:8px;margin-left:auto;display:flex}.select,.input{border:1px solid var(--line);background:var(--panel);height:34px;color:var(--text);font:inherit;border-radius:9px;font-size:12.5px;transition:border-color .12s,box-shadow .12s}.select{appearance:none;background-image:var(--chev);cursor:pointer;background-position:right 11px center;background-repeat:no-repeat;flex:none;min-width:170px;padding:0 30px 0 11px}.input{flex:1;min-width:0;padding:0 11px}.input::placeholder{color:var(--faint)}.select:hover,.input:hover{border-color:var(--faint)}.select:focus,.input:focus{border-color:var(--accent);box-shadow:0 0 0 3px var(--accent-soft);outline:none}.btn{height:34px;color:var(--text);font:inherit;white-space:nowrap;cursor:pointer;background:0 0;border:1px solid #0000;border-radius:9px;flex:none;justify-content:center;align-items:center;padding:0 16px;font-size:12.5px;font-weight:600;transition:background-color .12s,border-color .12s,opacity .12s;display:inline-flex}.btn:disabled{opacity:.42;cursor:default}.btn.primary{background:var(--accent);color:#fff}.btn.primary:not(:disabled):hover{background:var(--accent-hover)}.btn.secondary{border-color:var(--line);background:0 0}.btn.secondary:not(:disabled):hover{background:var(--hover)}.hero{border:1px solid var(--line);background:linear-gradient(135deg, var(--accent-soft), transparent 70%), var(--panel-2);border-radius:14px;align-items:center;gap:14px;padding:16px;display:flex}.hero-mark{color:#fff;background:linear-gradient(145deg,#ff2b4d,#d9002b);border-radius:14px;flex:none;justify-content:center;align-items:center;width:50px;height:50px;display:inline-flex;box-shadow:0 6px 18px #ff003347}.hero h3{letter-spacing:-.01em;color:var(--text);text-transform:none;margin:0;font-size:15px;font-weight:700}.hero p{color:var(--muted);margin:2px 0 0;font-size:11.5px}.meta-grid{border:1px solid var(--line);border-radius:11px;grid-template-columns:92px 1fr;gap:7px 12px;margin-top:12px;padding:13px 14px;font-size:12px;display:grid}.meta-grid>span{color:var(--muted)}.meta-grid>strong{font-variant-numeric:tabular-nums;font-weight:560}.update-row{flex-wrap:wrap;align-items:center;gap:10px;margin-top:12px;display:flex}.update-row .status{margin:0}.fineprint{color:var(--faint);margin:14px 0 0;font-size:10.5px;line-height:1.55}.footer{border-top:1px solid var(--line);background:var(--panel);flex:none;justify-content:space-between;align-items:center;gap:16px;height:66px;padding:0 20px 0 26px;display:flex}.footer-hint{color:var(--faint);font-size:11.5px}.footer-actions{gap:8px;display:flex}button:focus,button:focus-visible,input:focus,input:focus-visible,select:focus,select:focus-visible,a:focus,a:focus-visible{outline:none}@keyframes fade-in{0%{opacity:0}}@keyframes pop-in{0%{opacity:0;transform:scale(.97)}to{opacity:1;transform:scale(1)}}@media (width<=720px){.dialog{width:96vw;height:92vh}.tabs{flex-basis:118px;padding:12px 6px}.tab{padding:0 9px;font-size:12px}.panel{padding:16px}.mode-grid{grid-template-columns:1fr}.input{width:170px}}.shortcut-list{flex-direction:column;display:flex}.shortcut-row{border-bottom:1px solid var(--line);justify-content:space-between;align-items:center;gap:18px;padding:9px 0;display:flex}.shortcut-row:last-child{border-bottom:0}.shortcut-desc{color:var(--text);font-size:12.5px}.shortcut-keys{flex-wrap:wrap;justify-content:flex-end;gap:6px;display:flex}.shortcut-keys kbd{border:1px solid var(--line);background:var(--panel-2);min-width:24px;height:24px;color:var(--muted);white-space:nowrap;border-bottom-width:2px;border-radius:6px;justify-content:center;align-items:center;padding:0 7px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;line-height:1;display:inline-flex}.license-section{margin-top:18px}.disclaimer ul{flex-direction:column;gap:6px;margin:0;padding-left:16px;display:flex}.disclaimer li{line-height:1.55}.disclaimer a{color:var(--accent);text-decoration:none}.disclaimer a:hover{text-decoration:underline}";
// src/shared/settings.ts
/** 窗口缩放档位（百分比），100 为默认 */
var ZOOM_STEPS = [
	50,
	67,
	75,
	80,
	90,
	100,
	110,
	125,
	175,
	200
];
var PROXY_RE = /^(https?|socks5?):\/\/(\[[0-9a-fA-F:]+\]|[A-Za-z0-9.-]+):(\d{1,5})$/;
/** 校验自定义代理地址：http://host:port、https://host:port、socks5://host:port */
function isValidProxyUrl(url) {
	const m = PROXY_RE.exec(url.trim());
	if (!m) return false;
	const port = Number(m[3]);
	return port > 0 && port < 65536;
}
// src/render/settings/api.ts
var MODAL_API = Symbol("ytdc-modal-api");
// src/render/settings/App.vue?vue&type=script&setup=true&lang.ts
var App_vue_vue_type_script_setup_true_lang_default = /*@__PURE__*/ defineComponent({
	__name: "App",
	setup(__props, { expose: __expose }) {
		__expose();
		const api = inject(MODAL_API);
		const tabs = [
			{
				id: "general",
				label: "tabGeneral"
			},
			{
				id: "window",
				label: "tabAppearance"
			},
			{
				id: "network",
				label: "tabNetwork"
			},
			{
				id: "shortcuts",
				label: "tabShortcuts"
			},
			{
				id: "about",
				label: "tabAbout"
			}
		];
		const tab = /* @__PURE__ */ ref(api.requestedTab.value ?? "general");
		watch(api.requestedTab, (t) => {
			if (!t) return;
			tab.value = t;
			api.requestedTab.value = null;
		});
		api.requestedTab.value = null;
		const isMacUi = jsb.platform.isMacUi;
		const mainShortcuts = [
			{
				label: t("shortcutSwitchWindow"),
				keys: ["B", "Ctrl+Tab"]
			},
			{
				label: t("shortcutBackForward"),
				keys: isMacUi ? ["⌘[", "⌘]"] : ["Alt+←", "Alt+→"]
			},
			{
				label: t("shortcutReload"),
				keys: isMacUi ? ["⌘R"] : ["Ctrl+R", "F5"]
			},
			{
				label: t("shortcutZoomOut"),
				keys: isMacUi ? ["⌘ + -"] : ["Ctrl + -"]
			},
			{
				label: t("shortcutZoomIn"),
				keys: isMacUi ? ["⌘ + +"] : ["Ctrl + +"]
			},
			{
				label: t("shortcutZoomReset"),
				keys: isMacUi ? ["⌘ + 0"] : ["Ctrl + 0"]
			},
			...isMacUi ? [{
				label: t("shortcutOpenSettings"),
				keys: ["⌘,"]
			}] : []
		];
		const playerShortcuts = [
			{
				label: t("shortcutBackToMain"),
				keys: [
					"A",
					"B",
					"Ctrl+Tab"
				]
			},
			{
				label: t("shortcutMiniPlayer"),
				keys: ["S"]
			},
			{
				label: t("shortcutExitMini"),
				keys: ["Esc"]
			}
		];
		const settings = /* @__PURE__ */ ref(null);
		const info = /* @__PURE__ */ ref(null);
		const switching = /* @__PURE__ */ ref(false);
		const pendingMode = /* @__PURE__ */ ref(null);
		const modeError = /* @__PURE__ */ ref("");
		const proxyMode = /* @__PURE__ */ ref("system");
		const proxyUrl = /* @__PURE__ */ ref("");
		const proxyError = /* @__PURE__ */ ref("");
		const proxySaved = /* @__PURE__ */ ref(false);
		const update = /* @__PURE__ */ ref({ state: "idle" });
		const needsRestart = computed(() => !!settings.value && !!info.value && settings.value.disableGpu !== info.value.disableGpuApplied);
		const offs = [];
		function applySettings(s) {
			settings.value = s;
			proxyMode.value = s.proxy.mode;
			proxyUrl.value = s.proxy.url;
		}
		onMounted(async () => {
			offs.push(jsb.on("settings:changed", applySettings));
			offs.push(jsb.on("window-mode:switching", (v) => switching.value = v));
			offs.push(jsb.on("update:status", (s) => update.value = s));
			offs.push(jsb.on("settings:open", () => refresh()));
			await refresh();
		});
		onBeforeUnmount(() => offs.forEach((off) => off()));
		async function refresh() {
			const [s, i] = await Promise.all([jsb.invoke("settings:get"), jsb.invoke("app:info")]);
			applySettings(s);
			info.value = i;
		}
		async function chooseMode(mode) {
			if (!settings.value || switching.value || mode === settings.value.windowMode) return;
			modeError.value = "";
			info.value = await jsb.invoke("app:info");
			if (info.value.playerOpened) {
				pendingMode.value = mode;
				return;
			}
			await doSwitch(mode);
		}
		async function doSwitch(mode) {
			pendingMode.value = null;
			switching.value = true;
			try {
				const r = await jsb.invoke("window-mode:set", mode);
				if (!r.ok) modeError.value = r.reason === "busy" ? t("switchingPleaseWait") : t("switchFailed");
			} finally {
				switching.value = false;
				await refresh();
			}
		}
		const shownMode = computed(() => pendingMode.value ?? settings.value?.windowMode ?? "multi");
		const subtitle = computed(() => {
			if (switching.value) return t("switchingWindowMode");
			return shownMode.value === "single" ? t("singleWindowSubtitle") : t("multiWindowSubtitle");
		});
		async function setMainTheme(mode) {
			if (!settings.value || (settings.value.mainTheme ?? "system") === mode) return;
			const r = await jsb.invoke("settings:set", { mainTheme: mode });
			if (r.ok) applySettings(r.settings);
		}
		async function setPlayerTheme(mode) {
			if (!settings.value || settings.value.playerTheme === mode) return;
			const r = await jsb.invoke("settings:set", { playerTheme: mode });
			if (r.ok) applySettings(r.settings);
		}
		function onPlayerThemeChange(e) {
			const v = e.target.value;
			if (v === "follow" || v === "light" || v === "dark") setPlayerTheme(v);
		}
		async function setZoom(scale) {
			if (!settings.value || settings.value.zoom === scale) return;
			const r = await jsb.invoke("settings:set", { zoom: scale });
			if (r.ok) applySettings(r.settings);
		}
		async function setCloseMain(v) {
			if (v !== "quit" && v !== "tray") return;
			const r = await jsb.invoke("settings:set", { closeMainWindow: v });
			if (r.ok) applySettings(r.settings);
		}
		async function setLaunchAtLogin(v) {
			if (!settings.value || settings.value.launchAtLogin === v) return;
			const r = await jsb.invoke("settings:set", { launchAtLogin: v });
			if (r.ok) applySettings(r.settings);
		}
		async function setDisableGpu(v) {
			if (!settings.value || settings.value.disableGpu === v) return;
			const r = await jsb.invoke("settings:set", { disableGpu: v });
			if (r.ok) applySettings(r.settings);
		}
		async function setLanguage(v) {
			if (!isLanguage(v) || !settings.value || settings.value.language === v) return;
			const r = await jsb.invoke("settings:set", { language: v });
			if (r.ok) applySettings(r.settings);
		}
		async function setProxyMode(mode) {
			proxyMode.value = mode;
			proxyError.value = "";
			proxySaved.value = false;
			if (mode === "custom") {
				if (!isValidProxyUrl(proxyUrl.value)) return;
			}
			await saveProxy();
		}
		async function saveProxy() {
			proxyError.value = "";
			proxySaved.value = false;
			if (proxyMode.value === "custom" && !isValidProxyUrl(proxyUrl.value)) {
				proxyError.value = t("invalidProxy");
				return;
			}
			const r = await jsb.invoke("settings:set", { proxy: {
				mode: proxyMode.value,
				url: proxyUrl.value.trim()
			} });
			if (r.ok) {
				applySettings(r.settings);
				proxySaved.value = true;
			} else proxyError.value = r.error;
		}
		async function checkUpdate() {
			update.value = { state: "checking" };
			update.value = await jsb.invoke("app:check-update");
		}
		const updateText = computed(() => {
			const u = update.value;
			switch (u.state) {
				case "idle": return "";
				case "disabled": return u.message || t("updateDisabled");
				case "checking": return t("checking");
				case "available":
				case "downloading": return t("downloadingVersion", { version: u.version ?? "" });
				case "downloaded": return t("downloadedVersion", { version: u.version ?? "" });
				case "not-available": return t("upToDate");
				case "error": return t("updateFailed", { error: u.message ?? t("unknownError") });
				default: return "";
			}
		});
		function restartApp() {
			jsb.invoke("app:restart").catch(() => {});
		}
		function openLink(url) {
			jsb.invoke("app:open-external", { url });
		}
		const __returned__ = {
			api,
			tabs,
			tab,
			isMacUi,
			mainShortcuts,
			playerShortcuts,
			settings,
			info,
			switching,
			pendingMode,
			modeError,
			proxyMode,
			proxyUrl,
			proxyError,
			proxySaved,
			update,
			needsRestart,
			offs,
			applySettings,
			refresh,
			chooseMode,
			doSwitch,
			shownMode,
			subtitle,
			setMainTheme,
			setPlayerTheme,
			onPlayerThemeChange,
			setZoom,
			setCloseMain,
			setLaunchAtLogin,
			setDisableGpu,
			setLanguage,
			setProxyMode,
			saveProxy,
			checkUpdate,
			updateText,
			restartApp,
			openLink,
			get LANGUAGES() {
				return LANGUAGES;
			},
			get ZOOM_STEPS() {
				return ZOOM_STEPS;
			},
			get t() {
				return t;
			},
			get jsb() {
				return jsb;
			}
		};
		Object.defineProperty(__returned__, "__isScriptSetup", {
			enumerable: false,
			value: true
		});
		return __returned__;
	}
});
// \0plugin-vue:export-helper
var _plugin_vue_export_helper_default = (sfc, props) => {
	const target = sfc.__vccOpts || sfc;
	for (const [key, val] of props) target[key] = val;
	return target;
};
// src/render/settings/App.vue
var _hoisted_1 = {
	class: "dialog",
	role: "dialog",
	"aria-modal": "true",
	"aria-labelledby": "ytdc-st-title"
};
var _hoisted_2 = { class: "head" };
var _hoisted_3 = { class: "brand" };
var _hoisted_4 = { class: "brand-text" };
var _hoisted_5 = { id: "ytdc-st-title" };
var _hoisted_6 = ["title", "aria-label"];
var _hoisted_7 = { class: "body" };
var _hoisted_8 = ["aria-label"];
var _hoisted_9 = [
	"aria-selected",
	"data-autofocus",
	"onClick"
];
var _hoisted_10 = {
	class: "tab-icon",
	"aria-hidden": "true"
};
var _hoisted_11 = {
	key: 0,
	viewBox: "0 0 24 24",
	fill: "none",
	stroke: "currentColor",
	"stroke-width": "1.8"
};
var _hoisted_12 = {
	key: 1,
	viewBox: "0 0 24 24",
	fill: "none",
	stroke: "currentColor",
	"stroke-width": "1.8"
};
var _hoisted_13 = {
	key: 2,
	viewBox: "0 0 24 24",
	fill: "none",
	stroke: "currentColor",
	"stroke-width": "1.8"
};
var _hoisted_14 = {
	key: 3,
	viewBox: "0 0 24 24",
	fill: "none",
	stroke: "currentColor",
	"stroke-width": "1.8"
};
var _hoisted_15 = {
	key: 4,
	viewBox: "0 0 24 24",
	fill: "none",
	stroke: "currentColor",
	"stroke-width": "1.8"
};
var _hoisted_16 = { class: "tabs-foot" };
var _hoisted_17 = {
	key: 0,
	class: "panel",
	role: "tabpanel"
};
var _hoisted_18 = { class: "section" };
var _hoisted_19 = { class: "row" };
var _hoisted_20 = { class: "row-text" };
var _hoisted_21 = { class: "row-title" };
var _hoisted_22 = { class: "row-desc" };
var _hoisted_23 = ["value", "aria-label"];
var _hoisted_24 = ["value"];
var _hoisted_25 = { class: "section" };
var _hoisted_26 = { class: "row switch-row" };
var _hoisted_27 = { class: "row-text" };
var _hoisted_28 = { class: "row-title" };
var _hoisted_29 = { class: "row-desc" };
var _hoisted_30 = { class: "switch" };
var _hoisted_31 = ["checked"];
var _hoisted_32 = { class: "row" };
var _hoisted_33 = { class: "row-text" };
var _hoisted_34 = { class: "row-title" };
var _hoisted_35 = { class: "row-desc" };
var _hoisted_36 = ["value", "aria-label"];
var _hoisted_37 = { value: "tray" };
var _hoisted_38 = { value: "quit" };
var _hoisted_39 = { class: "section" };
var _hoisted_40 = { class: "row switch-row" };
var _hoisted_41 = { class: "row-text" };
var _hoisted_42 = { class: "row-title" };
var _hoisted_43 = { class: "row-desc" };
var _hoisted_44 = { class: "switch" };
var _hoisted_45 = ["checked"];
var _hoisted_46 = {
	key: 1,
	class: "panel",
	role: "tabpanel"
};
var _hoisted_47 = { class: "section" };
var _hoisted_48 = { class: "setting-block" };
var _hoisted_49 = { class: "row-text" };
var _hoisted_50 = { class: "row-title" };
var _hoisted_51 = { class: "row-desc" };
var _hoisted_52 = ["aria-label"];
var _hoisted_53 = ["checked"];
var _hoisted_54 = { class: "theme-name" };
var _hoisted_55 = ["checked"];
var _hoisted_56 = { class: "theme-name" };
var _hoisted_57 = ["checked"];
var _hoisted_58 = { class: "theme-name" };
var _hoisted_59 = { class: "row" };
var _hoisted_60 = { class: "row-text" };
var _hoisted_61 = { class: "row-title" };
var _hoisted_62 = { class: "row-desc" };
var _hoisted_63 = ["value", "aria-label"];
var _hoisted_64 = { value: "follow" };
var _hoisted_65 = { value: "light" };
var _hoisted_66 = { value: "dark" };
var _hoisted_67 = { class: "section" };
var _hoisted_68 = { class: "sub-title" };
var _hoisted_69 = { class: "note" };
var _hoisted_70 = { class: "mode-grid" };
var _hoisted_71 = ["checked", "disabled"];
var _hoisted_72 = { class: "mode-head" };
var _hoisted_73 = { class: "mode-desc" };
var _hoisted_74 = ["checked", "disabled"];
var _hoisted_75 = { class: "mode-head" };
var _hoisted_76 = { class: "mode-desc" };
var _hoisted_77 = ["aria-label"];
var _hoisted_78 = { class: "confirm-actions" };
var _hoisted_79 = {
	key: 1,
	class: "status"
};
var _hoisted_80 = {
	key: 2,
	class: "error"
};
var _hoisted_81 = { class: "row zoom-row" };
var _hoisted_82 = { class: "row-text" };
var _hoisted_83 = { class: "row-title" };
var _hoisted_84 = { class: "row-desc" };
var _hoisted_85 = { class: "row-actions" };
var _hoisted_86 = ["value", "aria-label"];
var _hoisted_87 = ["value"];
var _hoisted_88 = ["disabled"];
var _hoisted_89 = {
	key: 2,
	class: "panel",
	role: "tabpanel"
};
var _hoisted_90 = { class: "section" };
var _hoisted_91 = { class: "row radio-row" };
var _hoisted_92 = { class: "row-text" };
var _hoisted_93 = { class: "row-title" };
var _hoisted_94 = { class: "row-desc" };
var _hoisted_95 = ["checked"];
var _hoisted_96 = { class: "row radio-row" };
var _hoisted_97 = { class: "row-text" };
var _hoisted_98 = { class: "row-title" };
var _hoisted_99 = { class: "row-desc" };
var _hoisted_100 = ["checked"];
var _hoisted_101 = { class: "row radio-row" };
var _hoisted_102 = { class: "row-text" };
var _hoisted_103 = { class: "row-title" };
var _hoisted_104 = { class: "row-desc" };
var _hoisted_105 = ["checked"];
var _hoisted_106 = {
	key: 0,
	class: "row row-sub"
};
var _hoisted_107 = ["aria-label"];
var _hoisted_108 = { class: "note" };
var _hoisted_109 = {
	key: 1,
	class: "error"
};
var _hoisted_110 = {
	key: 2,
	class: "status"
};
var _hoisted_111 = {
	key: 3,
	class: "panel",
	role: "tabpanel"
};
var _hoisted_112 = { class: "section" };
var _hoisted_113 = { class: "shortcut-list" };
var _hoisted_114 = { class: "shortcut-desc" };
var _hoisted_115 = { class: "shortcut-keys" };
var _hoisted_116 = { class: "section" };
var _hoisted_117 = { class: "shortcut-list" };
var _hoisted_118 = { class: "shortcut-desc" };
var _hoisted_119 = { class: "shortcut-keys" };
var _hoisted_120 = { class: "note" };
var _hoisted_121 = {
	key: 4,
	class: "panel",
	role: "tabpanel"
};
var _hoisted_122 = { class: "hero" };
var _hoisted_123 = { class: "meta-grid" };
var _hoisted_124 = { class: "update-row" };
var _hoisted_125 = ["disabled"];
var _hoisted_126 = { class: "status" };
var _hoisted_127 = { class: "section license-section" };
var _hoisted_128 = { class: "note" };
var _hoisted_129 = { class: "fineprint" };
var _hoisted_130 = { class: "section" };
var _hoisted_131 = { class: "note disclaimer" };
var _hoisted_132 = { class: "footer" };
var _hoisted_133 = { class: "footer-hint" };
var _hoisted_134 = { class: "footer-actions" };
var _hoisted_135 = ["title"];
function _sfc_render(_ctx, _cache, $props, $setup, $data, $options) {
	return openBlock(), createElementBlock("div", {
		class: "mask",
		onMousedown: _cache[26] || (_cache[26] = withModifiers(($event) => $setup.api.close(), ["self"]))
	}, [createBaseVNode("div", _hoisted_1, [
		createBaseVNode("header", _hoisted_2, [createBaseVNode("div", _hoisted_3, [_cache[27] || (_cache[27] = createBaseVNode("span", {
			class: "brand-mark",
			"aria-hidden": "true"
		}, [createBaseVNode("svg", {
			viewBox: "0 0 24 24",
			width: "18",
			height: "18",
			fill: "currentColor"
		}, [createBaseVNode("path", { d: "M21.6 7.2a2.8 2.8 0 0 0-2-2C17.9 4.8 12 4.8 12 4.8s-5.9 0-7.6.4a2.8 2.8 0 0 0-2 2A29 29 0 0 0 2 12a29 29 0 0 0 .4 4.8 2.8 2.8 0 0 0 2 2c1.7.4 7.6.4 7.6.4s5.9 0 7.6-.4a2.8 2.8 0 0 0 2-2A29 29 0 0 0 22 12a29 29 0 0 0-.4-4.8ZM9.8 15.3V8.7l6.3 3.3-6.3 3.3Z" })])], -1)), createBaseVNode("div", _hoisted_4, [createBaseVNode("h2", _hoisted_5, toDisplayString($setup.t("settingsTitle")), 1), createBaseVNode("p", null, toDisplayString($setup.subtitle), 1)])]), createBaseVNode("button", {
			class: "icon-btn",
			type: "button",
			title: $setup.t("close"),
			"aria-label": $setup.t("close"),
			onClick: _cache[0] || (_cache[0] = ($event) => $setup.api.close())
		}, [..._cache[28] || (_cache[28] = [createBaseVNode("svg", {
			viewBox: "0 0 24 24",
			width: "20",
			height: "20",
			"aria-hidden": "true"
		}, [createBaseVNode("path", {
			fill: "currentColor",
			d: "M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"
		})], -1)])], 8, _hoisted_6)]),
		createBaseVNode("div", _hoisted_7, [createBaseVNode("nav", {
			class: "tabs",
			role: "tablist",
			"aria-orientation": "vertical",
			"aria-label": $setup.t("settingsSections")
		}, [(openBlock(), createElementBlock(Fragment, null, renderList($setup.tabs, (tabDef) => {
			return createBaseVNode("button", {
				key: tabDef.id,
				type: "button",
				role: "tab",
				class: normalizeClass(["tab", { active: $setup.tab === tabDef.id }]),
				"aria-selected": $setup.tab === tabDef.id,
				"data-autofocus": tabDef.id === "general" ? "" : void 0,
				onClick: ($event) => $setup.tab = tabDef.id
			}, [createBaseVNode("span", _hoisted_10, [tabDef.id === "general" ? (openBlock(), createElementBlock("svg", _hoisted_11, [..._cache[29] || (_cache[29] = [
				createBaseVNode("path", { d: "M4 7h10M18 7h2M4 17h2M10 17h10" }, null, -1),
				createBaseVNode("circle", {
					cx: "16",
					cy: "7",
					r: "2"
				}, null, -1),
				createBaseVNode("circle", {
					cx: "8",
					cy: "17",
					r: "2"
				}, null, -1)
			])])) : tabDef.id === "window" ? (openBlock(), createElementBlock("svg", _hoisted_12, [..._cache[30] || (_cache[30] = [createBaseVNode("rect", {
				x: "3",
				y: "4",
				width: "18",
				height: "16",
				rx: "2"
			}, null, -1), createBaseVNode("path", { d: "M3 9h18M8 9v11" }, null, -1)])])) : tabDef.id === "network" ? (openBlock(), createElementBlock("svg", _hoisted_13, [..._cache[31] || (_cache[31] = [createBaseVNode("circle", {
				cx: "12",
				cy: "12",
				r: "9"
			}, null, -1), createBaseVNode("path", { d: "M3 12h18M12 3c2.5 2.6 3.8 5.7 3.8 9S14.5 18.4 12 21c-2.5-2.6-3.8-5.7-3.8-9S9.5 5.6 12 3Z" }, null, -1)])])) : tabDef.id === "shortcuts" ? (openBlock(), createElementBlock("svg", _hoisted_14, [..._cache[32] || (_cache[32] = [createBaseVNode("rect", {
				x: "3",
				y: "6",
				width: "18",
				height: "12",
				rx: "2"
			}, null, -1), createBaseVNode("path", { d: "M7 10h1M11 10h1M15 10h1M19 10h1M7 14h10" }, null, -1)])])) : (openBlock(), createElementBlock("svg", _hoisted_15, [..._cache[33] || (_cache[33] = [
				createBaseVNode("circle", {
					cx: "12",
					cy: "12",
					r: "9"
				}, null, -1),
				createBaseVNode("path", { d: "M12 11v5" }, null, -1),
				createBaseVNode("circle", {
					cx: "12",
					cy: "8",
					r: "1",
					fill: "currentColor",
					stroke: "none"
				}, null, -1)
			])]))]), createTextVNode(" " + toDisplayString($setup.t(tabDef.label)), 1)], 10, _hoisted_9);
		}), 64)), createBaseVNode("div", _hoisted_16, [_cache[34] || (_cache[34] = createBaseVNode("span", { class: "dot on" }, null, -1)), createTextVNode(toDisplayString($setup.t("applied")), 1)])], 8, _hoisted_8), $setup.tab === "general" ? (openBlock(), createElementBlock("section", _hoisted_17, [
			createBaseVNode("section", _hoisted_18, [createBaseVNode("h3", null, toDisplayString($setup.t("language")), 1), createBaseVNode("div", _hoisted_19, [createBaseVNode("div", _hoisted_20, [createBaseVNode("span", _hoisted_21, toDisplayString($setup.t("clientLanguage")), 1), createBaseVNode("span", _hoisted_22, toDisplayString($setup.t("languageReload")), 1)]), createBaseVNode("select", {
				class: "select",
				value: $setup.settings?.language ?? "zh",
				"aria-label": $setup.t("clientLanguage"),
				onChange: _cache[1] || (_cache[1] = ($event) => $setup.setLanguage($event.target.value))
			}, [(openBlock(true), createElementBlock(Fragment, null, renderList($setup.LANGUAGES, (l) => {
				return openBlock(), createElementBlock("option", {
					key: l.id,
					value: l.id
				}, toDisplayString($setup.t(l.labelKey)), 9, _hoisted_24);
			}), 128))], 40, _hoisted_23)])]),
			createBaseVNode("section", _hoisted_25, [
				createBaseVNode("h3", null, toDisplayString($setup.t("startup")), 1),
				createBaseVNode("label", _hoisted_26, [createBaseVNode("span", _hoisted_27, [createBaseVNode("span", _hoisted_28, toDisplayString($setup.t("launchAtLogin")), 1), createBaseVNode("span", _hoisted_29, toDisplayString($setup.t("launchAtLoginDesc")), 1)]), createBaseVNode("span", _hoisted_30, [createBaseVNode("input", {
					type: "checkbox",
					checked: $setup.settings?.launchAtLogin ?? false,
					onChange: _cache[2] || (_cache[2] = ($event) => $setup.setLaunchAtLogin($event.target.checked))
				}, null, 40, _hoisted_31), _cache[35] || (_cache[35] = createBaseVNode("span", {
					class: "switch-track",
					"aria-hidden": "true"
				}, null, -1))])]),
				createBaseVNode("div", _hoisted_32, [createBaseVNode("div", _hoisted_33, [createBaseVNode("span", _hoisted_34, toDisplayString($setup.t("whenClosingMain")), 1), createBaseVNode("span", _hoisted_35, toDisplayString($setup.t("whenClosingMainDesc")), 1)]), createBaseVNode("select", {
					class: "select",
					value: $setup.settings?.closeMainWindow ?? "quit",
					"aria-label": $setup.t("whenClosingMain"),
					onChange: _cache[3] || (_cache[3] = ($event) => $setup.setCloseMain($event.target.value))
				}, [createBaseVNode("option", _hoisted_37, toDisplayString($setup.t("hideToTray")), 1), createBaseVNode("option", _hoisted_38, toDisplayString($setup.t("quitClient")), 1)], 40, _hoisted_36)])
			]),
			createBaseVNode("section", _hoisted_39, [createBaseVNode("h3", null, toDisplayString($setup.t("graphics")), 1), createBaseVNode("label", _hoisted_40, [createBaseVNode("span", _hoisted_41, [createBaseVNode("span", _hoisted_42, toDisplayString($setup.t("disableGpu")), 1), createBaseVNode("span", _hoisted_43, toDisplayString($setup.t("disableGpuDesc")), 1)]), createBaseVNode("span", _hoisted_44, [createBaseVNode("input", {
				type: "checkbox",
				checked: $setup.settings?.disableGpu ?? false,
				onChange: _cache[4] || (_cache[4] = ($event) => $setup.setDisableGpu($event.target.checked))
			}, null, 40, _hoisted_45), _cache[36] || (_cache[36] = createBaseVNode("span", {
				class: "switch-track",
				"aria-hidden": "true"
			}, null, -1))])])])
		])) : $setup.tab === "window" ? (openBlock(), createElementBlock("section", _hoisted_46, [createBaseVNode("section", _hoisted_47, [
			createBaseVNode("h3", null, toDisplayString($setup.t("theme")), 1),
			createBaseVNode("div", _hoisted_48, [createBaseVNode("div", _hoisted_49, [createBaseVNode("span", _hoisted_50, toDisplayString($setup.t("mainTheme")), 1), createBaseVNode("span", _hoisted_51, toDisplayString($setup.t("mainThemeDesc")), 1)]), createBaseVNode("div", {
				class: "theme-grid",
				role: "radiogroup",
				"aria-label": $setup.t("mainTheme")
			}, [
				createBaseVNode("label", { class: normalizeClass(["theme-card", { selected: $setup.settings?.mainTheme === "light" }]) }, [
					createBaseVNode("input", {
						type: "radio",
						name: "ytdc-main-theme",
						value: "light",
						checked: $setup.settings?.mainTheme === "light",
						onChange: _cache[5] || (_cache[5] = ($event) => $setup.setMainTheme("light"))
					}, null, 40, _hoisted_53),
					_cache[37] || (_cache[37] = createStaticVNode("<span class=\"theme-preview light\" aria-hidden=\"true\"><span class=\"tp-side\"></span><span class=\"tp-main\"><i class=\"tp-line w1\"></i><i class=\"tp-line w2\"></i><i class=\"tp-line accent\"></i><i class=\"tp-pill\"></i></span></span>", 1)),
					createBaseVNode("span", _hoisted_54, toDisplayString($setup.t("light")), 1),
					_cache[38] || (_cache[38] = createBaseVNode("span", { class: "check" }, [createBaseVNode("svg", {
						viewBox: "0 0 24 24",
						fill: "none",
						stroke: "currentColor",
						"stroke-width": "3"
					}, [createBaseVNode("path", { d: "m5 12 5 5 9-10" })])], -1))
				], 2),
				createBaseVNode("label", { class: normalizeClass(["theme-card", { selected: $setup.settings?.mainTheme === "dark" }]) }, [
					createBaseVNode("input", {
						type: "radio",
						name: "ytdc-main-theme",
						value: "dark",
						checked: $setup.settings?.mainTheme === "dark",
						onChange: _cache[6] || (_cache[6] = ($event) => $setup.setMainTheme("dark"))
					}, null, 40, _hoisted_55),
					_cache[39] || (_cache[39] = createStaticVNode("<span class=\"theme-preview dark\" aria-hidden=\"true\"><span class=\"tp-side\"></span><span class=\"tp-main\"><i class=\"tp-line w1\"></i><i class=\"tp-line w2\"></i><i class=\"tp-line accent\"></i><i class=\"tp-pill\"></i></span></span>", 1)),
					createBaseVNode("span", _hoisted_56, toDisplayString($setup.t("dark")), 1),
					_cache[40] || (_cache[40] = createBaseVNode("span", { class: "check" }, [createBaseVNode("svg", {
						viewBox: "0 0 24 24",
						fill: "none",
						stroke: "currentColor",
						"stroke-width": "3"
					}, [createBaseVNode("path", { d: "m5 12 5 5 9-10" })])], -1))
				], 2),
				createBaseVNode("label", { class: normalizeClass(["theme-card", { selected: ($setup.settings?.mainTheme ?? "system") === "system" }]) }, [
					createBaseVNode("input", {
						type: "radio",
						name: "ytdc-main-theme",
						value: "system",
						checked: ($setup.settings?.mainTheme ?? "system") === "system",
						onChange: _cache[7] || (_cache[7] = ($event) => $setup.setMainTheme("system"))
					}, null, 40, _hoisted_57),
					_cache[41] || (_cache[41] = createStaticVNode("<span class=\"theme-preview system\" aria-hidden=\"true\"><span class=\"tp-half light\"><span class=\"tp-side\"></span><span class=\"tp-main\"><i class=\"tp-line w1\"></i><i class=\"tp-line w2\"></i><i class=\"tp-line accent\"></i><i class=\"tp-pill\"></i></span></span><span class=\"tp-half dark\"><span class=\"tp-side\"></span><span class=\"tp-main\"><i class=\"tp-line w1\"></i><i class=\"tp-line w2\"></i><i class=\"tp-line accent\"></i><i class=\"tp-pill\"></i></span></span></span>", 1)),
					createBaseVNode("span", _hoisted_58, toDisplayString($setup.t("followSystem")), 1),
					_cache[42] || (_cache[42] = createBaseVNode("span", { class: "check" }, [createBaseVNode("svg", {
						viewBox: "0 0 24 24",
						fill: "none",
						stroke: "currentColor",
						"stroke-width": "3"
					}, [createBaseVNode("path", { d: "m5 12 5 5 9-10" })])], -1))
				], 2)
			], 8, _hoisted_52)]),
			createBaseVNode("div", _hoisted_59, [createBaseVNode("div", _hoisted_60, [createBaseVNode("span", _hoisted_61, toDisplayString($setup.t("playerWindowTheme")), 1), createBaseVNode("span", _hoisted_62, toDisplayString($setup.t("playerWindowThemeDesc")), 1)]), createBaseVNode("select", {
				class: "select",
				value: $setup.settings?.playerTheme ?? "follow",
				"aria-label": $setup.t("playerWindowTheme"),
				onChange: $setup.onPlayerThemeChange
			}, [
				createBaseVNode("option", _hoisted_64, toDisplayString($setup.t("followMainWindow")), 1),
				createBaseVNode("option", _hoisted_65, toDisplayString($setup.t("light")), 1),
				createBaseVNode("option", _hoisted_66, toDisplayString($setup.t("dark")), 1)
			], 40, _hoisted_63)])
		]), createBaseVNode("section", _hoisted_67, [
			createBaseVNode("h3", null, toDisplayString($setup.t("window")), 1),
			createBaseVNode("h4", _hoisted_68, toDisplayString($setup.t("windowMode")), 1),
			createBaseVNode("p", _hoisted_69, toDisplayString($setup.t("windowModeNote")), 1),
			createBaseVNode("div", _hoisted_70, [createBaseVNode("label", { class: normalizeClass(["mode-card", {
				selected: $setup.shownMode === "single",
				disabled: $setup.switching
			}]) }, [
				createBaseVNode("input", {
					type: "radio",
					name: "ytdc-mode",
					value: "single",
					checked: $setup.shownMode === "single",
					disabled: $setup.switching,
					onChange: _cache[8] || (_cache[8] = ($event) => $setup.chooseMode("single"))
				}, null, 40, _hoisted_71),
				createBaseVNode("span", _hoisted_72, [createBaseVNode("strong", null, toDisplayString($setup.t("singleWindow")), 1), _cache[43] || (_cache[43] = createBaseVNode("span", {
					class: "check",
					"aria-hidden": "true"
				}, [createBaseVNode("svg", {
					viewBox: "0 0 24 24",
					fill: "none",
					stroke: "currentColor",
					"stroke-width": "3"
				}, [createBaseVNode("path", { d: "m5 12 5 5 9-10" })])], -1))]),
				createBaseVNode("span", _hoisted_73, toDisplayString($setup.t("singleWindowDesc")), 1)
			], 2), createBaseVNode("label", { class: normalizeClass(["mode-card", {
				selected: $setup.shownMode === "multi",
				disabled: $setup.switching
			}]) }, [
				createBaseVNode("input", {
					type: "radio",
					name: "ytdc-mode",
					value: "multi",
					checked: $setup.shownMode === "multi",
					disabled: $setup.switching,
					onChange: _cache[9] || (_cache[9] = ($event) => $setup.chooseMode("multi"))
				}, null, 40, _hoisted_74),
				createBaseVNode("span", _hoisted_75, [createBaseVNode("strong", null, toDisplayString($setup.t("multiWindow")), 1), _cache[44] || (_cache[44] = createBaseVNode("span", {
					class: "check",
					"aria-hidden": "true"
				}, [createBaseVNode("svg", {
					viewBox: "0 0 24 24",
					fill: "none",
					stroke: "currentColor",
					"stroke-width": "3"
				}, [createBaseVNode("path", { d: "m5 12 5 5 9-10" })])], -1))]),
				createBaseVNode("span", _hoisted_76, toDisplayString($setup.t("multiWindowDesc")), 1)
			], 2)]),
			$setup.pendingMode ? (openBlock(), createElementBlock("div", {
				key: 0,
				class: "confirm",
				role: "alertdialog",
				"aria-label": $setup.t("confirmSwitch")
			}, [createBaseVNode("span", null, toDisplayString($setup.t("switchConfirm")), 1), createBaseVNode("span", _hoisted_78, [createBaseVNode("button", {
				type: "button",
				class: "btn secondary",
				onClick: _cache[10] || (_cache[10] = ($event) => $setup.pendingMode = null)
			}, toDisplayString($setup.t("cancel")), 1), createBaseVNode("button", {
				type: "button",
				class: "btn primary",
				onClick: _cache[11] || (_cache[11] = ($event) => $setup.doSwitch($setup.pendingMode))
			}, toDisplayString($setup.t("switch")), 1)])], 8, _hoisted_77)) : createCommentVNode("v-if", true),
			$setup.switching ? (openBlock(), createElementBlock("p", _hoisted_79, toDisplayString($setup.t("switching")), 1)) : createCommentVNode("v-if", true),
			$setup.modeError ? (openBlock(), createElementBlock("p", _hoisted_80, toDisplayString($setup.modeError), 1)) : createCommentVNode("v-if", true),
			createBaseVNode("div", _hoisted_81, [createBaseVNode("div", _hoisted_82, [createBaseVNode("span", _hoisted_83, toDisplayString($setup.t("windowZoom")), 1), createBaseVNode("span", _hoisted_84, [createTextVNode(toDisplayString($setup.t("windowZoomDesc", { mod: $setup.isMacUi ? "⌘" : "Ctrl" })) + " ", 1), createBaseVNode("strong", null, toDisplayString($setup.t("zoomShortcutKeys")), 1)])]), createBaseVNode("div", _hoisted_85, [createBaseVNode("select", {
				class: "select",
				value: String($setup.settings?.zoom ?? 100),
				"aria-label": $setup.t("windowZoom"),
				onChange: _cache[12] || (_cache[12] = ($event) => $setup.setZoom(Number($event.target.value)))
			}, [(openBlock(true), createElementBlock(Fragment, null, renderList($setup.ZOOM_STEPS, (n) => {
				return openBlock(), createElementBlock("option", {
					key: n,
					value: String(n)
				}, toDisplayString(n) + "%" + toDisplayString(n === 100 ? $setup.t("zoomDefaultSuffix") : ""), 9, _hoisted_87);
			}), 128))], 40, _hoisted_86), createBaseVNode("button", {
				type: "button",
				class: "btn secondary",
				disabled: ($setup.settings?.zoom ?? 100) === 100,
				onClick: _cache[13] || (_cache[13] = ($event) => $setup.setZoom(100))
			}, toDisplayString($setup.t("resetZoom")), 9, _hoisted_88)])])
		])])) : $setup.tab === "network" ? (openBlock(), createElementBlock("section", _hoisted_89, [createBaseVNode("section", _hoisted_90, [
			createBaseVNode("h3", null, toDisplayString($setup.t("proxy")), 1),
			createBaseVNode("label", _hoisted_91, [createBaseVNode("span", _hoisted_92, [createBaseVNode("span", _hoisted_93, toDisplayString($setup.t("followSystem")), 1), createBaseVNode("span", _hoisted_94, toDisplayString($setup.t("useSystemProxy")), 1)]), createBaseVNode("input", {
				class: "radio-input",
				type: "radio",
				name: "ytdc-proxy",
				checked: $setup.proxyMode === "system",
				onChange: _cache[14] || (_cache[14] = ($event) => $setup.setProxyMode("system"))
			}, null, 40, _hoisted_95)]),
			createBaseVNode("label", _hoisted_96, [createBaseVNode("span", _hoisted_97, [createBaseVNode("span", _hoisted_98, toDisplayString($setup.t("noProxy")), 1), createBaseVNode("span", _hoisted_99, toDisplayString($setup.t("noProxyDesc")), 1)]), createBaseVNode("input", {
				class: "radio-input",
				type: "radio",
				name: "ytdc-proxy",
				checked: $setup.proxyMode === "direct",
				onChange: _cache[15] || (_cache[15] = ($event) => $setup.setProxyMode("direct"))
			}, null, 40, _hoisted_100)]),
			createBaseVNode("label", _hoisted_101, [createBaseVNode("span", _hoisted_102, [createBaseVNode("span", _hoisted_103, toDisplayString($setup.t("custom")), 1), createBaseVNode("span", _hoisted_104, toDisplayString($setup.t("manualProxy")), 1)]), createBaseVNode("input", {
				class: "radio-input",
				type: "radio",
				name: "ytdc-proxy",
				checked: $setup.proxyMode === "custom",
				onChange: _cache[16] || (_cache[16] = ($event) => $setup.setProxyMode("custom"))
			}, null, 40, _hoisted_105)]),
			$setup.proxyMode === "custom" ? (openBlock(), createElementBlock("div", _hoisted_106, [withDirectives(createBaseVNode("input", {
				"onUpdate:modelValue": _cache[17] || (_cache[17] = ($event) => $setup.proxyUrl = $event),
				class: "input",
				type: "text",
				spellcheck: "false",
				placeholder: "http://127.0.0.1:7890",
				"aria-label": $setup.t("customProxyAddress"),
				onInput: _cache[18] || (_cache[18] = ($event) => $setup.proxyError = "")
			}, null, 40, _hoisted_107), [[vModelText, $setup.proxyUrl]]), createBaseVNode("button", {
				type: "button",
				class: "btn secondary",
				onClick: _cache[19] || (_cache[19] = ($event) => $setup.saveProxy())
			}, toDisplayString($setup.t("apply")), 1)])) : createCommentVNode("v-if", true),
			createBaseVNode("p", _hoisted_108, toDisplayString($setup.t("proxyNote")), 1),
			$setup.proxyError ? (openBlock(), createElementBlock("p", _hoisted_109, toDisplayString($setup.proxyError), 1)) : $setup.proxySaved ? (openBlock(), createElementBlock("p", _hoisted_110, toDisplayString($setup.t("applied")), 1)) : createCommentVNode("v-if", true)
		])])) : $setup.tab === "shortcuts" ? (openBlock(), createElementBlock("section", _hoisted_111, [
			createBaseVNode("section", _hoisted_112, [createBaseVNode("h3", null, toDisplayString($setup.t("mainShortcuts")), 1), createBaseVNode("div", _hoisted_113, [(openBlock(), createElementBlock(Fragment, null, renderList($setup.mainShortcuts, (item) => {
				return createBaseVNode("div", {
					key: item.label,
					class: "shortcut-row"
				}, [createBaseVNode("span", _hoisted_114, toDisplayString(item.label), 1), createBaseVNode("span", _hoisted_115, [(openBlock(true), createElementBlock(Fragment, null, renderList(item.keys, (key) => {
					return openBlock(), createElementBlock("kbd", { key }, toDisplayString(key), 1);
				}), 128))])]);
			}), 64))])]),
			createBaseVNode("section", _hoisted_116, [createBaseVNode("h3", null, toDisplayString($setup.t("playerShortcuts")), 1), createBaseVNode("div", _hoisted_117, [(openBlock(), createElementBlock(Fragment, null, renderList($setup.playerShortcuts, (item) => {
				return createBaseVNode("div", {
					key: item.label,
					class: "shortcut-row"
				}, [createBaseVNode("span", _hoisted_118, toDisplayString(item.label), 1), createBaseVNode("span", _hoisted_119, [(openBlock(true), createElementBlock(Fragment, null, renderList(item.keys, (key) => {
					return openBlock(), createElementBlock("kbd", { key }, toDisplayString(key), 1);
				}), 128))])]);
			}), 64))])]),
			createBaseVNode("p", _hoisted_120, toDisplayString($setup.t("shortcutNote")), 1)
		])) : (openBlock(), createElementBlock("section", _hoisted_121, [
			createBaseVNode("div", _hoisted_122, [_cache[45] || (_cache[45] = createBaseVNode("span", {
				class: "hero-mark",
				"aria-hidden": "true"
			}, [createBaseVNode("svg", {
				viewBox: "0 0 24 24",
				width: "28",
				height: "28",
				fill: "currentColor"
			}, [createBaseVNode("path", { d: "M8 5.5v13l11-6.5-11-6.5Z" })])], -1)), createBaseVNode("div", null, [createBaseVNode("h3", null, toDisplayString($setup.info?.name ?? "Tube Desktop"), 1), createBaseVNode("p", null, toDisplayString($setup.t("version")) + " " + toDisplayString($setup.info?.version ?? "-"), 1)])]),
			createBaseVNode("div", _hoisted_123, [
				createBaseVNode("span", null, toDisplayString($setup.t("version")), 1),
				createBaseVNode("strong", null, toDisplayString($setup.info?.version), 1),
				_cache[46] || (_cache[46] = createBaseVNode("span", null, "Electron", -1)),
				createBaseVNode("strong", null, toDisplayString($setup.info?.electron), 1),
				_cache[47] || (_cache[47] = createBaseVNode("span", null, "Chromium", -1)),
				createBaseVNode("strong", null, toDisplayString($setup.info?.chrome), 1)
			]),
			createBaseVNode("div", _hoisted_124, [
				createBaseVNode("button", {
					type: "button",
					class: "btn secondary",
					disabled: $setup.update.state === "checking",
					onClick: _cache[20] || (_cache[20] = ($event) => $setup.checkUpdate())
				}, toDisplayString($setup.t("checkForUpdates")), 9, _hoisted_125),
				$setup.update.state === "downloaded" ? (openBlock(), createElementBlock("button", {
					key: 0,
					type: "button",
					class: "btn primary",
					onClick: _cache[21] || (_cache[21] = ($event) => $setup.jsb.invoke("app:install-update"))
				}, toDisplayString($setup.t("restartAndUpdate")), 1)) : createCommentVNode("v-if", true),
				createBaseVNode("span", _hoisted_126, toDisplayString($setup.updateText), 1)
			]),
			createBaseVNode("section", _hoisted_127, [
				createBaseVNode("h3", null, toDisplayString($setup.t("licenses")), 1),
				createBaseVNode("p", _hoisted_128, [createTextVNode(toDisplayString($setup.t("licenseText")) + " ", 1), createBaseVNode("a", {
					href: "#",
					onClick: _cache[22] || (_cache[22] = withModifiers(($event) => $setup.openLink("https://github.com/electron/electron/blob/main/LICENSE"), ["prevent"]))
				}, toDisplayString($setup.t("electronLicense")), 1)]),
				createBaseVNode("p", _hoisted_129, toDisplayString($setup.t("trademark")), 1)
			]),
			createBaseVNode("section", _hoisted_130, [createBaseVNode("h3", null, toDisplayString($setup.t("disclaimer")), 1), createBaseVNode("div", _hoisted_131, [createBaseVNode("ul", null, [
				createBaseVNode("li", null, toDisplayString($setup.t("disclaimerLicense")), 1),
				createBaseVNode("li", null, toDisplayString($setup.t("disclaimerCopyright")), 1),
				createBaseVNode("li", null, toDisplayString($setup.t("disclaimerRisk")), 1),
				createBaseVNode("li", null, [createTextVNode(toDisplayString($setup.t("disclaimerContact")) + " ", 1), createBaseVNode("a", {
					href: "#",
					onClick: _cache[23] || (_cache[23] = withModifiers(($event) => $setup.openLink("mailto:cntower001@qq.com"), ["prevent"]))
				}, "cntower001@qq.com")])
			])])])
		]))]),
		createBaseVNode("footer", _hoisted_132, [createBaseVNode("span", _hoisted_133, toDisplayString($setup.t($setup.needsRestart ? "gpuRestartHint" : "settingsAutoApplyHint")), 1), createBaseVNode("div", _hoisted_134, [$setup.needsRestart ? (openBlock(), createElementBlock("button", {
			key: 0,
			type: "button",
			class: "btn secondary",
			title: $setup.t("restartAppTitle"),
			onClick: _cache[24] || (_cache[24] = ($event) => $setup.restartApp())
		}, toDisplayString($setup.t("restartApp")), 9, _hoisted_135)) : createCommentVNode("v-if", true), createBaseVNode("button", {
			type: "button",
			class: "btn primary",
			onClick: _cache[25] || (_cache[25] = ($event) => $setup.api.close())
		}, toDisplayString($setup.t("done")), 1)])])
	])], 32);
}
var App_default = /*#__PURE__*/ _plugin_vue_export_helper_default(App_vue_vue_type_script_setup_true_lang_default, [["render", _sfc_render], ["__file", "/Users/cntower/code/cntower/youtube-desktop/src/render/settings/App.vue"]]);
// src/render/settings/mount.ts
var FOCUSABLE = "button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex=\"-1\"])";
/**
* 设置 modal（docs 7.7）：document.body 下的挂载点 + closed Shadow DOM，页面脚本拿不到内部节点。
* 样式以 ?inline 导入后放进 adoptedStyleSheets。首次打开时才挂载 Vue 应用。
*/
function createSettingsModal(opts) {
	let host = null;
	let root = null;
	let app = null;
	let opened = false;
	const requestedTab = /* @__PURE__ */ ref(null);
	const ensureHost = () => {
		if (host && host.isConnected) return;
		if (!host) {
			host = document.createElement("div");
			host.id = "ytdc-settings-host";
			host.style.cssText = "position:fixed;inset:0;z-index:2147482500;display:none;";
			root = host.attachShadow({ mode: "closed" });
			const sheet = new CSSStyleSheet();
			sheet.replaceSync(settings_default);
			root.adoptedStyleSheets = [sheet];
			watchTheme((t) => host?.setAttribute("data-theme", t));
		}
		(document.body ?? document.documentElement).append(host);
	};
	const focusables = () => root ? Array.from(root.querySelectorAll(FOCUSABLE)) : [];
	/** 焦点是否在文本输入位置（closed shadow root 里要用 root.activeElement 判断） */
	const NON_TEXT_INPUTS = /* @__PURE__ */ new Set([
		"button",
		"checkbox",
		"color",
		"file",
		"hidden",
		"image",
		"radio",
		"range",
		"reset",
		"submit"
	]);
	const isTextEditing = () => {
		const el = root?.activeElement;
		if (!el) return false;
		if (el.isContentEditable) return true;
		if (el.tagName === "TEXTAREA") return true;
		if (el instanceof HTMLInputElement) return !NON_TEXT_INPUTS.has(el.type);
		return false;
	};
	const onKey = (e) => {
		if (!opened) return;
		if (e.type === "keydown" && e.key === "Escape") {
			e.preventDefault();
			close();
		} else if (e.type === "keydown" && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && (e.key === "b" || e.key === "B") && !isTextEditing()) {
			e.preventDefault();
			opts.onSwitchWindow();
		} else if (e.type === "keydown" && e.key === "Tab") {
			const list = focusables();
			if (list.length) {
				const active = root?.activeElement;
				const i = active ? list.indexOf(active) : -1;
				const next = e.shiftKey ? i <= 0 ? list.length - 1 : i - 1 : i === -1 || i === list.length - 1 ? 0 : i + 1;
				e.preventDefault();
				list[next]?.focus();
			}
		}
		e.stopImmediatePropagation();
	};
	for (const type of [
		"keydown",
		"keyup",
		"keypress"
	]) window.addEventListener(type, onKey, true);
	function open(tab) {
		if (tab) requestedTab.value = tab;
		if (opened) return;
		ensureHost();
		if (!app && root) {
			const mountPoint = document.createElement("div");
			mountPoint.className = "ytdc-root";
			root.append(mountPoint);
			app = createApp(App_default);
			app.provide(MODAL_API, {
				close,
				platform: jsb.platform.name,
				requestedTab
			});
			app.mount(mountPoint);
		}
		host.setAttribute("data-theme", currentTheme());
		host.style.display = "block";
		opened = true;
		htmlClass("ytdc-modal-open", true);
		opts.onOpenChange(true);
		requestAnimationFrame(() => {
			(root?.querySelector("[data-autofocus]") ?? focusables()[0])?.focus();
		});
	}
	function close() {
		if (!opened) return;
		opened = false;
		if (host) host.style.display = "none";
		htmlClass("ytdc-modal-open", false);
		opts.onOpenChange(false);
		opts.returnFocus()?.focus();
	}
	return {
		open,
		close,
		toggle: () => opened ? close() : open(),
		isOpen: () => opened
	};
}
// src/render/main/video-intercept.ts
/**
* 视频拦截的隔离世界部分（docs 7.8）：
* - 第一层：接收主世界 hook 拦下的 yt-navigate 视频跳转；
* - 第二层：不经过 YouTube 路由的普通链接。在 window 冒泡阶段检查，YouTube 自己路由的链接会先 preventDefault，
*   这类交给第一层；没有被处理、即将整页跳转的视频链接在这里拦下。
*/
function initVideoIntercept(token) {
	onHookMessage(token, (msg) => {
		if (!msg.isVideo) return;
		const url = absUrl(msg.url);
		if (url && !isShortsUrl(url)) jsb.send("video:open", { url });
	});
	window.addEventListener("click", (e) => {
		if (e.defaultPrevented || e.button !== 0) return;
		if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
		const a = e.target?.closest?.("a[href]");
		if (!a) return;
		const c = classify$1(a.href);
		if (c.kind !== "video" || isShortsUrl(c.url)) return;
		e.preventDefault();
		e.stopPropagation();
		jsb.send("video:open", { url: c.url });
	});
}
// src/render/assets/img/youtube.png?inline
var youtube_default = "data:image/png;base64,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";
// src/render/main/offline.ts
function isOfflinePage() {
	return location.protocol === "file:" && location.pathname.endsWith("/offline.html");
}
/** 启动页：YouTube 页面提交之前，窗口中心显示 loading 图，避免白屏（docs 17.4） */
function showLoading() {
	const img = document.createElement("img");
	img.className = "ytdc-loading-img";
	img.src = youtube_default;
	img.alt = "";
	img.draggable = false;
	const overlay = document.createElement("div");
	overlay.id = "ytdc-loading";
	overlay.setAttribute("role", "status");
	overlay.setAttribute("aria-label", t("loadingYouTube"));
	overlay.append(img);
	whenRoot(() => (document.body ?? document.documentElement).append(overlay));
}
/**
* 本地页面 resources/offline.html（docs 17.4）。主窗口在 YouTube 页面提交之前显示它，header 和四个按钮由主窗口 preload 挂上：
* - 启动页（state=loading）：只有 header 和窗口中心的 loading 图。主进程接着加载 YouTube，YouTube 返回响应之前窗口里一直是这个页面；
* - 网络错误提示页：按代理模式填写提示，"打开网络设置"打开设置 modal 的网络分组，"重试"重新加载失败的地址。
*/
function initOfflinePage(openSettings) {
	const q = new URLSearchParams(location.search);
	if (q.get("state") === "loading") {
		showLoading();
		return;
	}
	const target = classify$1(q.get("url") ?? "");
	const retryUrl = target.kind === "site" ? target.url : YOUTUBE_HOME;
	const mode = q.get("mode") ?? "system";
	onReady(() => {
		const $ = (id) => document.getElementById(id);
		const desc = q.get("desc") || "网络错误";
		const code = q.get("code") ?? "";
		$("ytdc-reason").textContent = code === "TIMEOUT" ? "连接 YouTube 超时。" : `网络连接失败（${desc}）。`;
		$("ytdc-error").textContent = code ? `${desc} (${code})` : desc;
		$(`ytdc-hint-${mode === "custom" ? "custom" : mode === "direct" ? "direct" : "system"}`)?.removeAttribute("hidden");
		const proxyEl = $("ytdc-proxy-url");
		if (proxyEl) proxyEl.textContent = q.get("proxy") ?? "";
		const networkBtn = $("ytdc-open-network");
		networkBtn?.addEventListener("click", () => openSettings("network", networkBtn));
		$("ytdc-retry")?.addEventListener("click", () => {
			location.href = retryUrl;
		});
		$("ytdc-card")?.removeAttribute("hidden");
	});
}
// src/render/main/shorts-open.ts
var SHORTS_PATH = /^\/shorts\/[\w-]{6,20}\/?$/;
function onShortsPage() {
	return SHORTS_PATH.test(location.pathname);
}
/**
* Shorts 默认在主窗口内浏览（7.14）；右上角 header 下方提供"在播放页中打开"入口。
* 点击时暂停主窗口里的 Shorts（避免播放页打开后两边同时出声），再把当前地址交给播放页。
*/
function initShortsOpen() {
	const label = t("openInPlayerPage");
	const btn = h("button", {
		id: "ytdc-shorts-open",
		type: "button",
		title: t("openInPlayerPageHint"),
		"aria-label": label,
		hidden: true
	}, icon(ICONS.window, 16), h("span", {}, label));
	const update = () => {
		btn.hidden = !onShortsPage();
	};
	btn.addEventListener("click", (e) => {
		e.preventDefault();
		e.stopPropagation();
		if (!onShortsPage()) return;
		(document.querySelector("#shorts-player video") ?? document.querySelector("video"))?.pause();
		jsb.send("video:open", { url: location.href });
	});
	btn.addEventListener("dblclick", (e) => e.stopPropagation());
	btn.addEventListener("keydown", (e) => e.stopPropagation());
	whenRoot(() => {
		(document.body ?? document.documentElement).append(btn);
		update();
		document.addEventListener("yt-navigate-finish", update);
		window.addEventListener("popstate", update);
	});
}
// src/render/main/index.ts
/**
* 主窗口页面（docs 7.2）。由 src/preload/main.ts 在 jsb 安装后调用。
* 在 YouTube 页面和本地页面（启动页、网络错误提示页）上生效；登录页（accounts.google.com 等）不注入任何东西。
*/
function startMainPage() {
	const platform = jsb.platform;
	const onYouTube = isYouTubeHost(location.hostname);
	const onLocalPage = !onYouTube && isOfflinePage();
	if (!onYouTube && !onLocalPage) return;
	const token = onYouTube ? randomToken() : "";
	if (onYouTube) installNavHook(token, "main");
	jsb.insertCSS(main_default);
	jsb.insertCSS(fixed_buttons_default);
	jsb.insertCSS(zoom_tip_default);
	jsb.insertCSS(platform.css);
	if (platform.hasWindowControls) jsb.insertCSS(controls_default);
	htmlClass(platform.isMacUi ? "ytdc-mac" : "ytdc-win", true);
	initZoom();
	initZoomTip();
	jsb.on("window:state", (s) => htmlClass("ytdc-fullscreen", s.fullscreen));
	jsb.on("main:covered", (covered) => htmlClass("ytdc-main-covered", covered));
	let returnTo = null;
	const modal = createSettingsModal({
		onOpenChange: (open) => {
			nav.setSettingsPressed(open);
			jsb.send("settings:visible", open);
		},
		returnFocus: () => returnTo ?? nav.settingsButton(),
		onSwitchWindow: () => jsb.send("window:switch")
	});
	const nav = initNav({
		dock: onYouTube,
		onSettings: () => {
			returnTo = null;
			modal.toggle();
		},
		onTheme: () => {
			const next = currentTheme() === "dark" ? "light" : "dark";
			jsb.invoke("settings:set", { mainTheme: next });
		}
	});
	initFixedButtons();
	if (onYouTube) initShortsOpen();
	jsb.on("settings:open", (p) => {
		returnTo = null;
		modal.open(p?.tab);
	});
	window.addEventListener("keydown", (e) => {
		if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
		if (e.key !== "b" && e.key !== "B") return;
		if (isEditable(e.target)) return;
		e.stopImmediatePropagation();
		e.preventDefault();
		jsb.send("window:switch");
	}, true);
	whenRoot(() => {
		if (onLocalPage) document.documentElement.toggleAttribute("dark", platform.theme === "dark");
		if (platform.hasWindowControls) document.documentElement.append(buildWindowControls("fixed"));
		watchTheme((t) => nav.setTheme(t));
		nav.setTheme(currentTheme());
	});
	if (platform.isMacUi) document.addEventListener("dblclick", (e) => {
		const t = e.target;
		if (!t) return;
		if (!t.closest("ytd-masthead #container, #ytdc-header")) return;
		if (!!!t.closest("#logo") && t.closest("#guide-button, yt-searchbox, #voice-search-button, #ytdc-nav, button, a, input, ytd-topbar-menu-button-renderer, ytd-button-renderer, ytd-notification-topbar-button-renderer")) return;
		jsb.send("window:titlebar-dblclick");
	});
	if (onLocalPage) initOfflinePage((tab, from) => {
		modal.open(tab);
		returnTo = from;
	});
	else onReady(() => {
		initVideoIntercept(token);
		initMediaBlock();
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
// src/preload/main.ts
/**
* 主窗口 preload：创建 IPC jsb 对象，页面改动全部在 src/render/main（docs 7.2）。
* 顶层同步执行：主世界 hook 要在 YouTube 脚本执行前安装。
*/
installJsb(createJsb("main"));
startMainPage();
