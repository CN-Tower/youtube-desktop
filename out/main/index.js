import { BrowserWindow, Menu, Tray, WebContentsView, app, dialog, ipcMain, nativeImage, nativeTheme, screen, session, shell, systemPreferences, webContents } from "electron";
import { join } from "node:path";
import log from "electron-log/main";
import Store from "electron-store";
import { pathToFileURL } from "node:url";
import { existsSync } from "node:fs";
import electronUpdater from "electron-updater";
// src/shared/ipc.ts
var ALL = [
	"main",
	"player",
	"browser"
];
var BOTH = ["main", "player"];
var MAIN = ["main"];
var PLAYER = ["player"];
var BROWSER = ["browser"];
/** 每个通道允许的调用方（docs 10 "调用方" 列） */
var SEND_ROLES = {
	"window:minimize": ALL,
	"window:toggle-maximize": ALL,
	"window:close": ALL,
	"window:titlebar-dblclick": ALL,
	"window:switch": ["main", "player"],
	"settings:visible": MAIN,
	"nav:back": BOTH,
	"nav:forward": BOTH,
	"nav:reload": BOTH,
	"video:open": MAIN,
	"main:open-url": PLAYER,
	"player:go-main": PLAYER,
	"player:toggle-pin": PLAYER,
	"player:enter-mini": PLAYER,
	"player:exit-mini": PLAYER,
	"player:toggle-mini": PLAYER,
	"player:close": PLAYER,
	"player:open-page": MAIN,
	"player:restore": PLAYER,
	"player:open-settings": PLAYER,
	"player:float-exit-ready": PLAYER,
	"player:video-ratio": PLAYER,
	"player:float-drag": PLAYER,
	"player:bar-visible": PLAYER,
	"browser:go-main": BROWSER,
	"browser:back": BROWSER,
	"browser:forward": BROWSER,
	"browser:reload": BROWSER,
	"browser:close": BROWSER,
	"browser:open-external": BROWSER,
	"browser:open-settings": BROWSER,
	"app:theme": BOTH,
	"app:log": ALL
};
var INVOKE_ROLES = {
	"settings:get": MAIN,
	"settings:set": MAIN,
	"window-mode:set": MAIN,
	"app:check-update": MAIN,
	"app:install-update": MAIN,
	"app:restart": MAIN,
	"app:info": MAIN,
	"app:open-external": MAIN
};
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
/** 页面 URL 是否属于 YouTube（用于 IPC 调用方校验，6.3） */
function isYouTubePageUrl(url) {
	try {
		const u = new URL(url);
		return u.protocol === "https:" && (u.hostname === "www.youtube.com" || u.hostname === "m.youtube.com");
	} catch {
		return false;
	}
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
function classify(raw) {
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
/**
* YouTube 的站内跳转端点 `/redirect?q=…` 里的站外目标。
* 主窗口 / 播放页的页面内链接（如左侧导航底部的条款、隐私政策）会先跳到这里再 302 到目标站，
* 这些目标应交给内置浏览器，而不是让 YouTube 页面跟随重定向离开（docs 17.8）。
*/
function externalRedirectTarget(raw) {
	try {
		const u = new URL(raw);
		if (!YT_HOSTS.has(u.hostname.toLowerCase()) || u.pathname !== "/redirect") return null;
		const q = u.searchParams.get("q");
		if (!q) return null;
		const target = new URL(q);
		if (target.protocol !== "https:" && target.protocol !== "http:") return null;
		if (YT_HOSTS.has(target.hostname.toLowerCase())) return null;
		return target.toString();
	} catch {
		return null;
	}
}
/** 给视频地址设置起播时间（窗口模式切换时恢复进度，9.1 第 6 步） */
function withStartTime(url, seconds) {
	try {
		const u = new URL(url);
		u.searchParams.delete("t");
		u.searchParams.delete("start");
		if (seconds > 0) u.searchParams.set("t", `${Math.floor(seconds)}s`);
		return u.toString();
	} catch {
		return url;
	}
}
// src/main/app-state.ts
/** 进程级状态，避免模块间循环引用 */
var appState = { 
/** before-quit 之后为 true：窗口的 close 拦截全部放开 */
quitting: false };
// src/main/log.ts
/** 日志写到 userData/logs/main.log（docs 13.6）。不记录 Cookie、账号信息和完整请求头。 */
function initLog() {
	log.transports.file.resolvePathFn = () => join(app.getPath("userData"), "logs", "main.log");
	log.transports.file.maxSize = 5242880;
	log.transports.console.level = app.isPackaged ? "warn" : "info";
	log.errorHandler.startCatching({ showDialog: false });
}
// src/main/autostart.ts
/**
* 开机自启（docs 11.1）：开发模式下不注册，否则会把 Electron 二进制本身写进登录项；
* 打包后通过 app.setLoginItemSettings 注册当前应用。
*/
function configureLoginItem(enabled) {
	if (!app.isPackaged) {
		log.info(`[autostart] ${enabled ? "enable" : "disable"} skipped in dev`);
		return;
	}
	try {
		app.setLoginItemSettings({ openAtLogin: enabled });
		log.info(`[autostart] ${enabled ? "enabled" : "disabled"}`);
	} catch (e) {
		log.warn("[autostart] failed:", e.message);
	}
}
// src/main/env.ts
/** 是否为开发环境（未打包）。开发专用的环境变量只在这里生效。 */
var IS_DEV = !app.isPackaged;
var IS_MAC = process.platform === "darwin";
var IS_WIN = process.platform === "win32";
/**
* 注入 UI 使用的平台。开发时可用 YTDC_UI_PLATFORM=win32 在 mac 上预览 Windows 的 header 布局
* （只影响页面注入的 UI，窗口行为仍按真实平台）。
*/
var UI_PLATFORM = (() => {
	const fake = IS_DEV ? process.env.YTDC_UI_PLATFORM : void 0;
	if (fake === "darwin" || fake === "win32" || fake === "linux") return fake;
	return process.platform === "darwin" || process.platform === "win32" ? process.platform : "linux";
})();
var UI_MAC = UI_PLATFORM === "darwin";
/**
* 开发时 YTDC_INACTIVE=1：窗口一律 showInactive，不调用 focus，不抢前台。
* 用于在别人正在使用电脑时跑自动化验证（测试实例只通过 CDP 操作）。
*/
var INACTIVE = IS_DEV && process.env.YTDC_INACTIVE === "1";
/** 显示并聚焦窗口（INACTIVE 时只显示） */
function presentWindow(win) {
	if (win.isDestroyed()) return;
	if (win.isMinimized()) win.restore();
	if (INACTIVE) {
		if (!win.isVisible()) win.showInactive();
		return;
	}
	win.show();
	win.focus();
}
// src/main/ipc-router.ts
var registry = /* @__PURE__ */ new Map();
/** 本地页面（网络错误提示页）的 file:// 地址：主窗口角色在这个页面上也可以调用 IPC */
var localPages = /* @__PURE__ */ new Set();
function allowLocalPage(fileUrl) {
	localPages.add(fileUrl);
}
function isAllowedLocalPage(url) {
	try {
		const u = new URL(url);
		return u.protocol === "file:" && localPages.has(`${u.origin === "null" ? "file://" : u.origin}${u.pathname}`);
	} catch {
		return false;
	}
}
/** webContents 创建时登记角色和宿主窗口（docs 6.3） */
function registerContents(wc, role, host) {
	const id = wc.id;
	registry.set(id, {
		role,
		host
	});
	wc.once("destroyed", () => registry.delete(id));
}
function roleOf(wc) {
	return registry.get(wc.id)?.role;
}
function check(channel, allowed, event) {
	const wc = event.sender;
	const entry = registry.get(wc.id);
	const frame = event.senderFrame;
	const deny = (why) => {
		log.warn(`[ipc] rejected ${channel} from wc#${wc.id}: ${why}`);
		return null;
	};
	if (!entry) return deny("unregistered sender");
	if (!allowed.includes(entry.role)) return deny(`role ${entry.role} not allowed`);
	if (!frame || frame.parent) return deny("not top-level frame");
	if (!(isYouTubePageUrl(frame.url) || (entry.role === "main" || entry.role === "browser") && isAllowedLocalPage(frame.url))) return deny(`sender url not allowed (${safeOrigin(frame.url)})`);
	return {
		wc,
		role: entry.role,
		host: entry.host()
	};
}
function safeOrigin(url) {
	try {
		return new URL(url).origin;
	} catch {
		return "invalid";
	}
}
function onSend(channel, handler) {
	ipcMain.on(channel, (event, payload) => {
		const caller = check(channel, SEND_ROLES[channel], event);
		if (!caller) return;
		try {
			handler(payload, caller);
		} catch (e) {
			log.error(`[ipc] ${channel} handler failed`, e);
		}
	});
}
function onInvoke(channel, handler) {
	ipcMain.handle(channel, async (event, args) => {
		const caller = check(channel, INVOKE_ROLES[channel], event);
		if (!caller) throw new Error("forbidden");
		return handler(args, caller);
	});
}
function push(wc, channel, payload) {
	if (!wc || wc.isDestroyed()) return;
	wc.send(channel, payload);
}
/** 页面加载 / 导航状态：主窗口和播放页共用（docs 7.5、8.3） */
function pushNavState(wc) {
	push(wc, "nav:state", {
		canGoBack: wc.navigationHistory.canGoBack(),
		canGoForward: wc.navigationHistory.canGoForward(),
		loading: wc.isLoading()
	});
}
/** 宿主窗口为 win 的所有页面（单窗口模式下主窗口同时承载主页面和播放视图） */
function contentsHostedBy(win) {
	const out = [];
	for (const [id, entry] of registry) {
		if (entry.host() !== win) continue;
		const wc = webContents.fromId(id);
		if (wc && !wc.isDestroyed()) out.push(wc);
	}
	return out;
}
/** window:state：变化时推送给该窗口承载的页面，页面加载完成后推送一次（docs 10） */
function pushWindowState(win) {
	if (win.isDestroyed()) return;
	const state = {
		maximized: win.isMaximized(),
		fullscreen: win.isFullScreen(),
		focused: win.isFocused()
	};
	for (const wc of contentsHostedBy(win)) push(wc, "window:state", state);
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
function languageDef(id) {
	return LANGUAGES.find((l) => l.id === id) ?? LANGUAGES[0];
}
/** 修改 PREF 里的 hl 字段（界面语言） */
function prefValueWithLanguage(value, language) {
	const hl = languageDef(language).hl;
	return /(^|&)hl=/.test(value) ? value.replace(/(^|&)hl=[^&]*/, `$1hl=${hl}`) : `${value}${value ? "&" : ""}hl=${hl}`;
}
/** 取文案：支持 {name} 占位符；词表缺少的 key 回退中文，再回退 key 本身 */
function translate(lang, key, params) {
	const template = (MESSAGES[lang] ?? MESSAGES.zh)[key] ?? MESSAGES.zh[key] ?? key;
	if (!params) return template;
	return template.replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? ""));
}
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
function isZoomPercent(v) {
	return typeof v === "number" && ZOOM_STEPS.includes(v);
}
var DEFAULT_SETTINGS = {
	version: 2,
	windowMode: "single",
	closeMainWindow: "quit",
	mainTheme: "system",
	playerTheme: "follow",
	zoom: 100,
	launchAtLogin: false,
	disableGpu: false,
	language: "zh",
	proxy: {
		mode: "system",
		url: ""
	}
};
var PROXY_RE = /^(https?|socks5?):\/\/(\[[0-9a-fA-F:]+\]|[A-Za-z0-9.-]+):(\d{1,5})$/;
/** 校验自定义代理地址：http://host:port、https://host:port、socks5://host:port */
function isValidProxyUrl(url) {
	const m = PROXY_RE.exec(url.trim());
	if (!m) return false;
	const port = Number(m[3]);
	return port > 0 && port < 65536;
}
/**
* 按白名单合并 patch，未知字段丢弃，非法取值返回错误（docs 10 settings:set）。
* 主进程使用；preload 也可以用来提前提示。
*/
function applySettingsPatch(current, patch) {
	if (!patch || typeof patch !== "object") return {
		ok: false,
		error: "参数格式不正确"
	};
	const p = patch;
	const next = {
		...current,
		proxy: { ...current.proxy }
	};
	if ("closeMainWindow" in p) {
		if (p.closeMainWindow !== "quit" && p.closeMainWindow !== "tray") return {
			ok: false,
			error: "关闭主窗口选项不正确"
		};
		next.closeMainWindow = p.closeMainWindow;
	}
	if ("mainTheme" in p) {
		if (p.mainTheme !== "system" && p.mainTheme !== "light" && p.mainTheme !== "dark") return {
			ok: false,
			error: "主界面主题选项不正确"
		};
		next.mainTheme = p.mainTheme;
	}
	if ("playerTheme" in p) {
		if (p.playerTheme !== "follow" && p.playerTheme !== "light" && p.playerTheme !== "dark") return {
			ok: false,
			error: "播放页主题选项不正确"
		};
		next.playerTheme = p.playerTheme;
	}
	if ("zoom" in p) {
		if (!isZoomPercent(p.zoom)) return {
			ok: false,
			error: "窗口缩放选项不正确"
		};
		next.zoom = p.zoom;
	}
	if ("launchAtLogin" in p) {
		if (typeof p.launchAtLogin !== "boolean") return {
			ok: false,
			error: "开机自启选项不正确"
		};
		next.launchAtLogin = p.launchAtLogin;
	}
	if ("disableGpu" in p) {
		if (typeof p.disableGpu !== "boolean") return {
			ok: false,
			error: "GPU 选项不正确"
		};
		next.disableGpu = p.disableGpu;
	}
	if ("language" in p) {
		if (!isLanguage(p.language)) return {
			ok: false,
			error: "语言选项不正确"
		};
		next.language = p.language;
	}
	if ("proxy" in p) {
		const proxy = p.proxy;
		if (!proxy || typeof proxy !== "object") return {
			ok: false,
			error: "代理设置格式不正确"
		};
		const mode = proxy.mode ?? next.proxy.mode;
		if (mode !== "system" && mode !== "direct" && mode !== "custom") return {
			ok: false,
			error: "代理模式不正确"
		};
		const url = typeof proxy.url === "string" ? proxy.url.trim() : next.proxy.url;
		if (mode === "custom" && !isValidProxyUrl(url)) return {
			ok: false,
			error: "代理地址格式不正确，示例：http://127.0.0.1:7890 或 socks5://127.0.0.1:7890"
		};
		next.proxy = {
			mode,
			url
		};
	}
	return {
		ok: true,
		settings: next
	};
}
/** 读取持久化数据时使用：任何字段非法都回退到默认值（docs 11.1） */
function normalizeSettings(raw) {
	const fixed = [];
	const r = raw && typeof raw === "object" ? raw : {};
	const s = {
		...DEFAULT_SETTINGS,
		proxy: { ...DEFAULT_SETTINGS.proxy }
	};
	if (r.windowMode === "multi" || r.windowMode === "single") s.windowMode = r.windowMode;
	else if (r.windowMode !== void 0) fixed.push("windowMode");
	if (r.closeMainWindow === "quit" || r.closeMainWindow === "tray") s.closeMainWindow = r.closeMainWindow;
	else if (r.closeMainWindow !== void 0) fixed.push("closeMainWindow");
	if (r.mainTheme === "system" || r.mainTheme === "light" || r.mainTheme === "dark") s.mainTheme = r.mainTheme;
	else if (r.mainTheme !== void 0) fixed.push("mainTheme");
	if (r.playerTheme === "follow" || r.playerTheme === "light" || r.playerTheme === "dark") s.playerTheme = r.playerTheme;
	else if (r.playerTheme !== void 0) fixed.push("playerTheme");
	if (isZoomPercent(r.zoom)) s.zoom = r.zoom;
	else if (r.zoom !== void 0) fixed.push("zoom");
	if (typeof r.launchAtLogin === "boolean") s.launchAtLogin = r.launchAtLogin;
	else if (r.launchAtLogin !== void 0) fixed.push("launchAtLogin");
	if (typeof r.disableGpu === "boolean") s.disableGpu = r.disableGpu;
	else if (r.disableGpu !== void 0) fixed.push("disableGpu");
	if (isLanguage(r.language)) s.language = r.language;
	else if (r.language !== void 0) fixed.push("language");
	const proxy = r.proxy;
	if (proxy && typeof proxy === "object") {
		const mode = proxy.mode;
		const url = typeof proxy.url === "string" ? proxy.url : "";
		if (mode === "system" || mode === "direct" || mode === "custom" && isValidProxyUrl(url)) s.proxy = {
			mode,
			url
		};
		else fixed.push("proxy");
	} else if (proxy !== void 0) fixed.push("proxy");
	return {
		settings: s,
		fixed
	};
}
// src/main/store.ts
var store = null;
/**
* 不使用 electron-store 的 schema：schema 校验失败时构造函数直接抛错，应用起不来。
* 改为读出后由 normalizeSettings 逐字段校验、非法值回退默认（docs 11.1）。
* JSON 本身损坏时 clearInvalidConfig 会清空重建。
*/
function getStore() {
	if (!store) store = new Store({
		name: "config",
		clearInvalidConfig: true,
		defaults: {
			settings: {},
			windowState: {}
		}
	});
	return store;
}
// src/main/settings.ts
var SettingsService = class {
	current;
	listeners = /* @__PURE__ */ new Set();
	constructor() {
		const raw = getStore().get("settings");
		const { settings, fixed } = normalizeSettings(raw);
		if (fixed.length) log.warn("[settings] invalid values reset to default:", fixed.join(", "));
		if (IS_MAC && (!raw || raw.version !== 2) && settings.closeMainWindow === "quit") {
			settings.closeMainWindow = "tray";
			log.info("[settings] migrated macOS closeMainWindow to tray");
		}
		this.current = settings;
		getStore().set("settings", settings);
	}
	get() {
		return structuredClone(this.current);
	}
	/** settings:set：白名单字段，校验失败不保存 */
	set(patch) {
		const result = applySettingsPatch(this.current, patch);
		if (!result.ok) return result;
		this.commit(result.settings);
		return {
			ok: true,
			settings: this.get()
		};
	}
	/** 只给窗口模式切换流程使用（docs 9.1 第 5 步） */
	setWindowMode(mode) {
		this.commit({
			...this.current,
			windowMode: mode
		});
	}
	onChange(fn) {
		this.listeners.add(fn);
		return () => this.listeners.delete(fn);
	}
	commit(next) {
		const prev = this.current;
		this.current = next;
		getStore().set("settings", next);
		for (const fn of this.listeners) try {
			fn(this.get(), prev);
		} catch (e) {
			log.error("[settings] listener failed", e);
		}
	}
};
var instance = null;
function settings() {
	instance ??= new SettingsService();
	return instance;
}
// src/main/nav-guard.ts
/** 站外地址中交给内置浏览器还是系统浏览器：http(s) 进内置浏览器，mailto 等交给系统 */
function isBrowserPage(raw) {
	try {
		const u = new URL(raw);
		return u.protocol === "https:" || u.protocol === "http:";
	} catch {
		return false;
	}
}
var EXTERNAL_PROTOCOLS = /* @__PURE__ */ new Set([
	"https:",
	"http:",
	"mailto:"
]);
/** shell.openExternal 只允许 https / http / mailto（docs 6.4） */
function openExternal(url) {
	try {
		const u = new URL(url);
		if (!EXTERNAL_PROTOCOLS.has(u.protocol)) {
			log.warn("[nav] blocked external protocol", u.protocol);
			return;
		}
		shell.openExternal(u.toString());
	} catch {
		log.warn("[nav] invalid external url");
	}
}
/**
* 导航与外链（docs 6.4）：
* - 主窗口：视频交给播放页（第三层兜底），站内放行，站外用系统浏览器；
* - 播放页：视频放行（在当前播放页切换），站内其它页面交给主窗口，站外用系统浏览器；
* - 两者的 Google 登录页（含服务器重定向过去的）都在独立登录窗口打开；
* - window.open / target=_blank / 修饰键点击：一律 deny，再按地址分流。
*/
function attachNavGuard(wc, role, targets) {
	wc.on("will-navigate", (e) => {
		const redirected = externalRedirectTarget(e.url);
		if (redirected) {
			e.preventDefault();
			targets.openInBrowser(redirected);
			return;
		}
		const { kind, url } = classify(e.url);
		switch (kind) {
			case "video":
				if (role === "main") {
					if (isShortsUrl(url)) return;
					e.preventDefault();
					log.warn("[nav] fallback will-navigate hit (main → video)");
					targets.openVideo(url, "fallback-will-navigate");
				}
				return;
			case "site":
				if (role === "player") {
					e.preventDefault();
					targets.openInMain(url);
				}
				return;
			case "login":
				e.preventDefault();
				targets.openLogin(url);
				return;
			case "blank": return;
			case "external":
				e.preventDefault();
				if (isBrowserPage(url)) targets.openInBrowser(url);
				else openExternal(url);
				return;
			default: e.preventDefault();
		}
	});
	wc.on("will-redirect", (e) => {
		if (!e.isMainFrame) return;
		const c = classify(e.url);
		if (c.kind === "login") {
			e.preventDefault();
			targets.openLogin(c.url);
			return;
		}
		if (c.kind === "external") {
			e.preventDefault();
			if (isBrowserPage(c.url)) targets.openInBrowser(c.url);
			else openExternal(c.url);
		}
	});
	wc.setWindowOpenHandler(({ url: raw }) => {
		const redirected = externalRedirectTarget(raw);
		if (redirected) {
			targets.openInBrowser(redirected);
			return { action: "deny" };
		}
		const { kind, url } = classify(raw);
		if (kind === "video") {
			if (isShortsUrl(url)) {
				if (role === "main") wc.loadURL(url);
				else targets.openInMain(url);
			} else targets.openVideo(url, "window-open");
		} else if (kind === "login") targets.openLogin(url);
		else if (kind === "site") {
			if (role === "main") wc.loadURL(url);
			else targets.openInMain(url);
		} else if (kind === "external") {
			if (isBrowserPage(url)) targets.openInBrowser(url);
			else openExternal(url);
		}
		return { action: "deny" };
	});
}
// src/main/cookies.ts
/** 用 cookie 自己的域名 / 路径构造校验用的 URL */
function cookieUrl(c) {
	return `https://${(c.domain || "www.youtube.com").replace(/^\./, "")}${c.path || "/"}`;
}
/** 写回一个 cookie：hostOnly 时不能带 domain，否则会生成另一个 cookie（PREF 会出现两份） */
async function setSessionCookie(ses, c, value = c.value) {
	const opts = {
		url: cookieUrl(c),
		name: c.name,
		value,
		path: c.path || "/",
		secure: c.secure,
		httpOnly: c.httpOnly,
		expirationDate: c.expirationDate,
		sameSite: c.sameSite
	};
	if (!c.hostOnly && c.domain) opts.domain = c.domain;
	await ses.cookies.set(opts);
}
// src/main/theme.ts
/** 最近一次页面上报的主题（app:theme）；启动时从 electron-store 恢复，还没有记录时按系统主题 */
var current = null;
/** 应用启动、创建窗口之前调用：按主界面主题设置（固定或跟随系统）初始化 */
function initTheme() {
	const resolved = resolveMainTheme();
	current = resolved;
	getStore().set("theme", resolved);
	return true;
}
function currentTheme() {
	return current ?? (nativeTheme.shouldUseDarkColors ? "dark" : "light");
}
function setCurrentTheme(theme) {
	if (current === theme) return;
	current = theme;
	getStore().set("theme", theme);
}
/** 窗口 / 播放视图的底色：页面加载出来之前显示，避免浅色主题下黑屏 */
function themeBackground(theme = currentTheme()) {
	return theme === "dark" ? "#0f0f0f" : "#ffffff";
}
/** 主界面实际使用的主题：固定浅色 / 深色优先，否则跟随系统 */
function resolveMainTheme() {
	const mode = settings().get().mainTheme;
	if (mode === "light" || mode === "dark") return mode;
	return nativeTheme.shouldUseDarkColors ? "dark" : "light";
}
/** 播放页实际使用的主题：设置里的浅色 / 深色优先，否则跟随主界面主题 */
function effectivePlayerTheme() {
	const mode = settings().get().playerTheme;
	return mode === "light" || mode === "dark" ? mode : resolveMainTheme();
}
/** 把 PREF 的 f6 字段改成主题对应值：深色 400、浅色 80000 */
function prefValueWithTheme(value, theme) {
	const f6 = theme === "dark" ? "400" : "80000";
	return /(^|&)f6=/.test(value) ? value.replace(/(^|&)f6=[^&]*/, `$1f6=${f6}`) : `${value}${value ? "&" : ""}f6=${f6}`;
}
/**
* 启动时把记住的主题写回 YouTube 的 PREF cookie（只改 f6，保留其它字段和过期时间）。
* 上一次切换时 YouTube 的 cookie 可能没有落盘，或者页面自己的设置不同；不写回的话打开后会又变回旧主题。
* 可能有 hostOnly 和 domain 两份 PREF，全部更新，避免请求里取到旧值。
*/
async function applyThemeCookie(ses, theme = currentTheme()) {
	try {
		const cookies = await ses.cookies.get({ name: "PREF" });
		if (!cookies.length) {
			const value = prefValueWithTheme("", theme);
			await ses.cookies.set({
				url: "https://www.youtube.com/",
				name: "PREF",
				value,
				path: "/",
				secure: true
			});
			log.info(`[theme] PREF created (${theme})`);
			return;
		}
		let changed = false;
		for (const c of cookies) {
			const value = prefValueWithTheme(c.value, theme);
			if (value === c.value) continue;
			await setSessionCookie(ses, c, value);
			changed = true;
		}
		if (changed) log.info(`[theme] PREF updated to ${theme}`);
	} catch (e) {
		log.warn("[theme] failed to update PREF cookie:", e.message);
	}
}
// src/main/zoom.ts
/**
* 窗口缩放（docs 17.7）：全局统一比例，作用于主窗口、播放窗口 / 播放视图和登录窗口。
* 用 Chromium 的页面缩放（webContents.setZoomFactor），不改页面 CSS；页面 CSS 视口变为窗口 DIP / 比例。
* 按 DIP 写死、对应页面 CSS 尺寸的数值（窗口最小尺寸、macOS 交通灯位置）由调用方用本文件的函数换算。
*/
var percent = 100;
var tracked = /* @__PURE__ */ new WeakSet();
var listeners = /* @__PURE__ */ new Set();
/** 提示目标：内置浏览器的网页视图没有 preload，提示改发到同一窗口的壳页面（docs 17.8） */
var tipTargets = /* @__PURE__ */ new WeakMap();
var started = false;
/** 登记某个页面的缩放提示改由另一个页面显示（target 为 null 时取消） */
function setZoomTipTarget(origin, target) {
	if (target && !target.isDestroyed()) tipTargets.set(origin, target);
	else tipTargets.delete(origin);
}
function zoomPercent() {
	return percent;
}
function zoomFactor() {
	return percent / 100;
}
/** 最小尺寸向上取整，保证页面 CSS 尺寸不小于设计值 */
function scaleMinByZoom(value) {
	return Math.ceil(value * zoomFactor() - .001);
}
/**
* 按比例换算窗口最小尺寸，按所在屏幕工作区收窄（不小于 100% 时的值）：
* 放大后窗口最小尺寸也不会超出屏幕，代价是页面的 CSS 视口小于设计值（docs 17.7）。
*/
function scaleMinSize(width, height, bounds) {
	const area = (bounds ? screen.getDisplayMatching(bounds) : screen.getPrimaryDisplay()).workAreaSize;
	const clamp = (value, base, limit) => Math.min(value, Math.max(limit, base));
	return [clamp(scaleMinByZoom(width), width, area.width), clamp(scaleMinByZoom(height), height, area.height)];
}
/**
* macOS 交通灯按 DIP 定位，页面 header 按 CSS 缩放：以按钮组（约 52×14）的中心为基准换算，
* 放大时保持在 header 中垂直居中、随预留区域右移；缩小时水平位置不变，由页面按 DIP 下限预留空间（docs 17.7）。
*/
function scaleTrafficLight(pos) {
	const z = zoomFactor();
	return {
		x: z > 1 ? Math.round((pos.x + 26) * z - 26) : pos.x,
		y: Math.max(4, Math.round((pos.y + 7) * z - 7))
	};
}
/** 缩放比例应用后（窗口最小尺寸、交通灯由宿主窗口重新计算） */
function onZoomApplied(fn) {
	listeners.add(fn);
	return () => listeners.delete(fn);
}
/**
* 启动时读取保存的比例，并接管之后所有 webContents（窗口、WebContentsView）的缩放校正和快捷键。
* 必须在创建窗口前调用，窗口创建参数里的最小尺寸、交通灯位置才按当前比例。
*/
function initZoom() {
	if (started) return;
	started = true;
	percent = settings().get().zoom;
	app.on("web-contents-created", (_e, wc) => register(wc));
	for (const wc of webContents.getAllWebContents()) register(wc);
	settings().onChange((next, prev) => {
		if (next.zoom !== prev.zoom) applyZoom(next.zoom);
	});
	log.info(`[zoom] init ${percent}%`);
}
/** 设置 modal 修改比例（settings:set 已在 settings 服务里保存，这里只应用） */
function applyZoom(scale) {
	if (!isZoomPercent(scale)) return;
	percent = scale;
	for (const wc of webContents.getAllWebContents()) if (!tracked.has(wc)) register(wc);
	else sync(wc);
	for (const wc of webContents.getAllWebContents()) if (roleOf(wc)) push(wc, "zoom:changed", percent);
	for (const fn of listeners) try {
		fn();
	} catch (e) {
		log.error("[zoom] listener failed", e);
	}
	log.info(`[zoom] ${scale}%`);
}
/**
* 放大 / 缩小一档、恢复 100%。由快捷键、应用菜单和设置页调用；
* origin 是按下快捷键的页面，变化或到达上下限时在它上面显示提示。
*/
function stepZoom(direction, origin) {
	const current = percent;
	let target = current;
	let limit;
	if (direction === 0) target = 100;
	else {
		const next = ZOOM_STEPS[ZOOM_STEPS.indexOf(current) + direction];
		if (next === void 0) limit = direction > 0 ? "max" : "min";
		else target = next;
	}
	if (target !== current) settings().set({ zoom: target });
	const tip = origin ? tipTargets.get(origin) ?? origin : null;
	if (tip && !tip.isDestroyed()) push(tip, "zoom:tip", {
		scale: target,
		limit
	});
	return target;
}
/** 需要设置缩放的页面：窗口、WebContentsView，不含开发者工具 */
function isManaged(wc) {
	if (wc.isDestroyed()) return false;
	const type = wc.getType();
	if (type !== "window" && type !== "browserView" && type !== "webview") return false;
	return !wc.getURL().startsWith("devtools://");
}
function register(wc) {
	if (tracked.has(wc)) return;
	tracked.add(wc);
	wc.on("did-navigate", () => sync(wc));
	wc.on("did-navigate-in-page", (_e, _url, isMainFrame) => {
		if (isMainFrame) sync(wc);
	});
	wc.on("before-input-event", (e, input) => {
		if (handleShortcut(wc, input)) e.preventDefault();
	});
	sync(wc);
}
/** 导航后 Chromium 可能恢复 host 的记录值，校正为当前比例 */
function sync(wc) {
	if (!isManaged(wc)) return;
	const z = zoomFactor();
	if (Math.abs(wc.getZoomFactor() - z) > .001) wc.setZoomFactor(z);
}
/** Ctrl（macOS 为 Cmd）+ = / - / 0；同时匹配 key 和 code，兼容非美式键盘、Shift 组合和小键盘 */
function shortcutDirection({ key, code, shift }) {
	if (key === "=" || key === "+" || code === "Equal" || code === "NumpadAdd") return 1;
	if (key === "-" || key === "_" || code === "Minus" || code === "NumpadSubtract") return -1;
	if (!shift && (key === "0" || code === "Digit0" || code === "Numpad0")) return 0;
	return null;
}
function handleShortcut(wc, input) {
	if (input.type !== "keyDown" || input.alt || input.isComposing) return false;
	if (!(IS_MAC ? input.meta && !input.control : input.control && !input.meta) || !isManaged(wc)) return false;
	const direction = shortcutDirection(input);
	if (direction === null) return false;
	if (!input.isAutoRepeat) stepZoom(direction, wc);
	return true;
}
// src/main/windows/traffic-light.ts
var LARGE_BUTTONS = (IS_MAC ? Number(process.getSystemVersion().split(".")[0]) || 0 : 0) >= 26;
/** 三个按钮的总宽（pt），preload 用它计算让位宽度 */
var TRAFFIC_LIGHT_WIDTH = LARGE_BUTTONS ? 60 : 52;
/**
* 主窗口：56px header；x 与 YouTube #container 的 16px 左内边距对齐（docs 7.3）。
* y 按用户要求固定为 28（2026-12-05），不再随按钮大小区分。
*/
var MAIN_TRAFFIC_LIGHT = {
	x: 16,
	y: 28
};
/** 播放页：48px header（docs 8.1）。圆心落在 24pt。 */
var PLAYER_TRAFFIC_LIGHT = {
	x: 12,
	y: LARGE_BUTTONS ? 17 : 16
};
/** 内置浏览器：同样是 48px header（docs 17.8）。 */
var BROWSER_TRAFFIC_LIGHT = {
	x: 12,
	y: LARGE_BUTTONS ? 17 : 16
};
/** 每个窗口当前应有的交通灯位置 */
var positions = /* @__PURE__ */ new WeakMap();
/** 创建窗口时登记初始位置（与 trafficLightPosition 一致） */
function initTrafficLight(win, pos) {
	positions.set(win, pos);
}
function setTrafficLight(win, pos) {
	positions.set(win, pos);
	applyPosition(win);
}
/** 窗口缩放变化后按新比例重新摆放交通灯 */
function reapplyTrafficLight(win) {
	applyPosition(win);
}
function applyPosition(win) {
	if (!IS_MAC || win.isDestroyed()) return;
	const pos = positions.get(win);
	if (pos) win.setWindowButtonPosition(scaleTrafficLight(pos));
}
/**
* 显示 / 隐藏交通灯。实测 Electron 45 的 setWindowButtonVisibility(true) 会把交通灯放回系统默认位置，
* 所以显示后重新设置一次位置（17.5）。
*/
function setTrafficLightVisible(win, visible) {
	if (!IS_MAC || win.isDestroyed()) return;
	const show = UI_MAC ? visible : false;
	win.setWindowButtonVisibility(show);
	if (show) applyPosition(win);
}
// src/main/windows/window-state.ts
var SAVE_DELAY = 500;
function visibleOnSomeDisplay(r) {
	const cx = r.x + r.width / 2;
	const top = r.y + 10;
	return screen.getAllDisplays().some(({ workArea: a }) => {
		return cx >= a.x && cx <= a.x + a.width && top >= a.y && top <= a.y + a.height && r.width <= a.width + 8 && r.height <= a.height + 8;
	});
}
function centeredOnPrimary(width, height) {
	const a = screen.getPrimaryDisplay().workArea;
	const w = Math.min(width, a.width);
	const h = Math.min(height, a.height);
	return {
		x: Math.round(a.x + (a.width - w) / 2),
		y: Math.round(a.y + (a.height - h) / 2),
		width: w,
		height: h
	};
}
/**
* 窗口位置、尺寸、最大化记忆（docs 11.2）。移动、缩放时防抖 500ms 写入。
* 恢复时校验位置是否落在某块屏幕的工作区内（拔掉外接显示器后），不在就居中到主屏。
*/
var WindowStateKeeper = class {
	key;
	defaults;
	trackMaximized;
	win = null;
	timer = null;
	onChange = () => this.scheduleSave();
	onClose = () => this.saveNow();
	constructor(key, defaults, trackMaximized = true) {
		this.key = key;
		this.defaults = defaults;
		this.trackMaximized = trackMaximized;
	}
	saved() {
		return getStore().get(`windowState.${this.key}`);
	}
	bounds() {
		const s = this.saved();
		if (s && Number.isFinite(s.x) && Number.isFinite(s.y) && s.width > 0 && s.height > 0 && visibleOnSomeDisplay(s)) return {
			x: s.x,
			y: s.y,
			width: s.width,
			height: s.height
		};
		return centeredOnPrimary(this.defaults.width, this.defaults.height);
	}
	isMaximized() {
		return this.trackMaximized && !!this.saved()?.maximized;
	}
	manage(win) {
		this.unmanage();
		this.win = win;
		for (const evt of [
			"resize",
			"move",
			"maximize",
			"unmaximize"
		]) win.on(evt, this.onChange);
		win.on("close", this.onClose);
	}
	/** 停止跟踪前先保存一次，之后窗口的变化（如进入小窗）不会覆盖已保存的尺寸 */
	unmanage() {
		if (!this.win) return;
		this.saveNow();
		const win = this.win;
		if (!win.isDestroyed()) {
			for (const evt of [
				"resize",
				"move",
				"maximize",
				"unmaximize"
			]) win.off(evt, this.onChange);
			win.off("close", this.onClose);
		}
		this.win = null;
	}
	scheduleSave() {
		if (this.timer) clearTimeout(this.timer);
		this.timer = setTimeout(() => this.saveNow(), SAVE_DELAY);
	}
	saveNow() {
		if (this.timer) {
			clearTimeout(this.timer);
			this.timer = null;
		}
		const win = this.win;
		if (!win || win.isDestroyed() || win.isFullScreen() || win.isMinimized()) return;
		const maximized = win.isMaximized();
		const value = {
			...maximized ? win.getNormalBounds() : win.getBounds(),
			...this.trackMaximized ? { maximized } : {}
		};
		getStore().set(`windowState.${this.key}`, value);
	}
};
var MINI = {
	longSide: 480,
	margin: 24,
	shortMin: 162,
	longMin: 288
};
/** 小窗最小尺寸：横屏 288×162，竖屏（Shorts）162×288 */
function miniMinSize(ratio) {
	return ratio >= 1 ? [MINI.longMin, MINI.shortMin] : [MINI.shortMin, MINI.longMin];
}
/** 按视频比例计算小窗尺寸。长边沿用上次小窗的长边，首次为 480px（docs 8.6） */
function miniSize(ratio, longSide = MINI.longSide) {
	return ratio >= 1 ? {
		width: Math.round(longSide),
		height: Math.round(longSide / ratio)
	} : {
		width: Math.round(longSide * ratio),
		height: Math.round(longSide)
	};
}
var MiniStateKeeper = class extends WindowStateKeeper {
	constructor() {
		super("mini", {
			width: 480,
			height: 270
		}, false);
	}
	/** 上次的小窗位置；首次为当前屏幕工作区右下角，边距 24px */
	boundsFor(ratio, win) {
		const s = this.saved();
		const longSide = s ? Math.max(s.width, s.height) : MINI.longSide;
		const size = miniSize(ratio, Math.max(MINI.longMin, Math.min(longSide, 1200)));
		if (s && visibleOnSomeDisplay({
			...s,
			...size
		})) {
			const a = screen.getDisplayMatching({
				...s,
				...size
			}).workArea;
			return {
				x: Math.min(Math.max(s.x, a.x), a.x + a.width - size.width),
				y: Math.min(Math.max(s.y, a.y), a.y + a.height - size.height),
				...size
			};
		}
		const a = screen.getDisplayMatching(win.getBounds()).workArea;
		return {
			x: a.x + a.width - size.width - MINI.margin,
			y: a.y + a.height - size.height - MINI.margin,
			...size
		};
	}
};
var MAIN_WINDOW = {
	defaultWidth: 1280,
	defaultHeight: 800,
	minWidth: 1e3,
	minHeight: 640
};
var PLAYER_WINDOW = {
	defaultWidth: 1086,
	defaultHeight: 660,
	minWidth: 640,
	minHeight: 400
};
/** 内置浏览器窗口（多窗口模式），内容区比主窗口更宽裕 */
var BROWSER_WINDOW = {
	defaultWidth: 1100,
	defaultHeight: 720,
	minWidth: 720,
	minHeight: 480
};
var mainWindowState = new WindowStateKeeper("main", {
	width: MAIN_WINDOW.defaultWidth,
	height: MAIN_WINDOW.defaultHeight
});
var playerWindowState = new WindowStateKeeper("player", {
	width: PLAYER_WINDOW.defaultWidth,
	height: PLAYER_WINDOW.defaultHeight
});
var browserWindowState = new WindowStateKeeper("browser", {
	width: BROWSER_WINDOW.defaultWidth,
	height: BROWSER_WINDOW.defaultHeight
});
var miniWindowState = new MiniStateKeeper();
// src/main/session.ts
var PARTITION = "persist:youtube";
/** 播放页使用独立分区，PREF 主题可以和主窗口不同；打开前从主分区同步 Cookie（docs 8.10） */
var PARTITION_PLAYER = "persist:youtube-player";
/**
* UA：使用 Electron 默认的 UA（Chromium 实际版本 + Electron 标识），与 Client Hints（Chromium 品牌）一致。
*
* 文档原方案是伪装成 Chrome（去掉 Electron 标识），实测（docs 17.2）伪装后 YouTube 在播放约 45s 时拒绝视频流
* （ump.spsrejectfailure，"出了点问题"），保留 Electron 标识则正常；伪装对 Google 登录也没有帮助（仍被拒绝）。
* 这里只去掉应用名那一段（产品名不进 UA），其余保持原样，不做任何伪装。
*/
function setupUserAgent() {
	app.userAgentFallback = app.userAgentFallback.replace(/(\(KHTML, like Gecko\)) .*? (Chrome\/)/, "$1 $2");
}
var ALLOWED_PERMISSIONS = /* @__PURE__ */ new Set([
	"fullscreen",
	"clipboard-sanitized-write",
	"mediaKeySystem"
]);
function youtubeSession() {
	return session.fromPartition(PARTITION);
}
function playerSession() {
	return session.fromPartition(PARTITION_PLAYER);
}
function setupPermissions(ses) {
	ses.setPermissionRequestHandler((_wc, permission, cb) => {
		const ok = ALLOWED_PERMISSIONS.has(permission);
		if (!ok) log.info("[session] permission denied:", permission);
		cb(ok);
	});
	ses.setPermissionCheckHandler((_wc, permission) => ALLOWED_PERMISSIONS.has(permission));
}
async function setupSession(proxy, language) {
	log.info("[session] user agent:", app.userAgentFallback);
	applySessionLanguage(language);
	setupPermissions(youtubeSession());
	setupPermissions(playerSession());
	await applyProxy(proxy);
}
/** 运行时切换语言：更新两个分区的 Accept-Language，下次加载生效 */
function applySessionLanguage(language) {
	const accept = languageDef(language).accept;
	for (const ses of [youtubeSession(), playerSession()]) ses.setUserAgent(app.userAgentFallback, accept);
}
/** 把界面语言写进 PREF 的 hl 字段（Accept-Language 在 setupSession 里设置） */
async function applyLanguageCookie(ses, language) {
	try {
		const cookies = await ses.cookies.get({ name: "PREF" });
		let changed = false;
		for (const c of cookies) {
			const value = prefValueWithLanguage(c.value, language);
			if (value === c.value) continue;
			await setSessionCookie(ses, c, value);
			changed = true;
		}
		if (changed) log.info("[session] language:", language);
	} catch (e) {
		log.warn("[session] failed to update language cookie:", e.message);
	}
}
/** 实际生效的代理设置（开发时 YTDC_PROXY 覆盖用户设置），网络错误提示页用来给出对应的提示 */
function effectiveProxy(proxy) {
	const devProxy = IS_DEV ? process.env.YTDC_PROXY : void 0;
	return devProxy ? {
		mode: "custom",
		url: devProxy
	} : proxy;
}
async function applyProxy(proxy) {
	const devProxy = IS_DEV ? process.env.YTDC_PROXY : void 0;
	for (const ses of [youtubeSession(), playerSession()]) {
		if (devProxy) await ses.setProxy({
			mode: "fixed_servers",
			proxyRules: devProxy,
			proxyBypassRules: "<local>"
		});
		else if (proxy.mode === "system") await ses.setProxy({ mode: "system" });
		else if (proxy.mode === "direct") await ses.setProxy({ mode: "direct" });
		else await ses.setProxy({
			mode: "fixed_servers",
			proxyRules: proxy.url,
			proxyBypassRules: "<local>"
		});
		await ses.closeAllConnections();
	}
	log.info("[session] proxy mode:", devProxy ? "dev-env" : proxy.mode);
}
// src/main/windows/web-preferences.ts
/** YouTube 是远程页面：隔离、沙箱、无 Node（docs 6.1） */
function webPreferences(role) {
	return {
		partition: role === "player" ? PARTITION_PLAYER : PARTITION,
		contextIsolation: true,
		sandbox: true,
		nodeIntegration: false,
		webSecurity: true,
		spellcheck: false,
		preload: join(import.meta.dirname, `../preload/${role}.cjs`),
		additionalArguments: [
			`${ARG_PLATFORM}${UI_PLATFORM}`,
			`${ARG_TL_WIDTH}${TRAFFIC_LIGHT_WIDTH}`,
			`${ARG_THEME}${resolveMainTheme()}`
		],
		backgroundThrottling: role === "main"
	};
}
// src/main/windows/login-window.ts
var loginWindow = null;
/** 登录页里的帮助、隐私政策等站外链接交给内置浏览器（docs 17.8） */
var openInBrowser = null;
function setLoginBrowserHandler(fn) {
	openInBrowser = fn;
}
function isBrowserLink(url) {
	try {
		const u = new URL(url);
		return u.protocol === "https:" || u.protocol === "http:";
	} catch {
		return false;
	}
}
/** Google 判定为不安全的浏览器时跳到的页面：accounts.google.com/v3/signin/rejected、/signin/rejected */
function isRejectedPage(url) {
	try {
		const u = new URL(url);
		return /^accounts\.google\./.test(u.hostname) && /\/signin\/rejected/.test(u.pathname);
	} catch {
		return false;
	}
}
/**
* 登录被拒绝时的降级（docs 16.1）：关闭登录窗口，说明原因，客户端在未登录状态下继续使用；
* 需要账号功能时可以在系统浏览器里打开 YouTube。
*/
async function explainRejected(win) {
	const parent = getMainWindow();
	const lang = settings().get().language;
	const t = (text) => translate(lang, text);
	win.hide();
	const opts = {
		type: "info",
		title: t("loginRejectedTitle"),
		message: t("loginRejectedMessage"),
		detail: t("loginRejectedDetail"),
		buttons: [t("continueWithoutSignin"), t("openYouTubeInBrowser")],
		defaultId: 0,
		cancelId: 0
	};
	const { response } = parent ? await dialog.showMessageBox(parent, opts) : await dialog.showMessageBox(opts);
	if (response === 1) openExternal(YOUTUBE_HOME);
	if (!win.isDestroyed()) win.close();
	showMainWindow();
}
/**
* Google 登录窗口（docs 6.4 补充）：主窗口、播放页是无边框窗口，登录页没有 YouTube header，
* 在里面打开会没有返回入口、没有拖拽区域。登录改为独立的普通窗口：系统标题栏、不加载 preload、
* 与主窗口共用 persist:youtube 分区。登录完成回到 youtube.com 后关闭登录窗口，主窗口重新加载。
*/
function openLoginWindow(url) {
	const c = classify(url);
	if (c.kind !== "login") return;
	if (loginWindow && !loginWindow.isDestroyed()) {
		loginWindow.loadURL(c.url);
		presentWindow(loginWindow);
		return;
	}
	const parent = getMainWindow();
	const win = new BrowserWindow({
		width: 520,
		height: 720,
		minWidth: 400,
		minHeight: 560,
		title: translate(settings().get().language, "loginTitle"),
		show: false,
		autoHideMenuBar: true,
		...parent ? {
			x: Math.round(parent.getBounds().x + (parent.getBounds().width - 520) / 2),
			y: parent.getBounds().y + 40
		} : {},
		webPreferences: {
			partition: PARTITION,
			contextIsolation: true,
			sandbox: true,
			nodeIntegration: false,
			webSecurity: true,
			spellcheck: false
		}
	});
	loginWindow = win;
	const wc = win.webContents;
	let finished = false;
	const finish = (target) => {
		if (finished) return;
		finished = true;
		const next = classify(target);
		const main = getMainWindow();
		if (main) main.webContents.loadURL(next.kind === "site" ? next.url : YOUTUBE_HOME);
		showMainWindow();
		win.close();
		log.info("[login] returned to youtube, login window closed");
	};
	wc.on("did-navigate", (_e, url) => {
		if (isRejectedPage(url)) {
			log.warn("[login] rejected by Google (embedded browser not allowed)");
			explainRejected(win);
			return;
		}
		try {
			const u = new URL(url);
			if (isYouTubeHost(u.hostname) && !u.pathname.startsWith("/signin")) finish(url);
		} catch {}
	});
	wc.on("will-navigate", (e) => {
		const c = classify(e.url);
		if (c.kind === "login" || c.kind === "site" || c.kind === "blank") return;
		e.preventDefault();
		if (c.kind === "external" && isBrowserLink(c.url)) openInBrowser?.(c.url);
		else if (c.kind === "external") openExternal(c.url);
	});
	wc.setWindowOpenHandler(({ url }) => {
		if (isBrowserLink(url)) openInBrowser?.(url);
		else openExternal(url);
		return { action: "deny" };
	});
	win.once("ready-to-show", () => INACTIVE ? win.showInactive() : win.show());
	win.on("closed", () => {
		if (loginWindow === win) loginWindow = null;
	});
	wc.loadURL(c.url);
	log.info("[login] login window opened");
}
// src/main/windows/main-window.ts
/**
* 本地页面（17.4）：启动页（state=loading）和网络错误提示页。主窗口 preload 在这个页面上挂 header、四个按钮和设置 modal，
* YouTube 页面提交之前窗口里显示的是它，连不上 YouTube 时也能刷新、打开设置。
*/
var OFFLINE_FILE = join(import.meta.dirname, "../../resources/offline.html");
var OFFLINE_URL = pathToFileURL(OFFLINE_FILE).href;
allowLocalPage(OFFLINE_URL);
/** 主框架导航开始后这么久还没有收到响应（未提交），按连接失败处理 */
var COMMIT_TIMEOUT = 2e4;
function isOfflinePage(url) {
	return url.split(/[?#]/)[0] === OFFLINE_URL;
}
var mainWindow = null;
function getMainWindow() {
	return mainWindow && !mainWindow.isDestroyed() ? mainWindow : null;
}
function mainContents() {
	return getMainWindow()?.webContents ?? null;
}
/** 主页面当前是否被嵌入视图盖住，用来只在真正恢复时做一次重绘兜底 */
var mainCoveredState = false;
/**
* macOS 的合成器在移除 WebContentsView 后可能保留旧的 surface，窗口会黑屏，
* 直到窗口尺寸变化重新分配 surface。用 1px 的尺寸变化强制重新合成（最大化 / 全屏时触发一次 resize）。
*/
function nudgeMainWindowRepaint() {
	const win = getMainWindow();
	if (!win || win.isDestroyed() || win.isMinimized()) return;
	const wc = win.webContents;
	if (wc.isDestroyed()) return;
	wc.invalidate();
	wc.executeJavaScript("window.dispatchEvent(new Event(\"resize\"))").catch(() => {});
	if (win.isFullScreen()) {
		const { width, height } = win.getContentBounds();
		win.setContentSize(width, height);
		return;
	}
	const { width, height } = win.getContentBounds();
	const delta = win.isMaximized() ? -1 : 1;
	win.setContentSize(width, height + delta);
	setTimeout(() => {
		if (win.isDestroyed()) return;
		win.setContentSize(width, height);
		if (!wc.isDestroyed()) wc.invalidate();
	}, 60);
}
/**
* 主页面被播放视图 / 内置浏览器视图盖住时：清掉拖拽区域（docs 9.3、9.7 第 1、2 条）。
* 单窗口模式的两个宿主共用。
*
* 覆盖期间关闭主页面后台节流，保持渲染；恢复时**不重新打开节流**，否则被盖住期间停止出帧的
* 页面会丢掉最后一张画面。恢复时再做一次窗口级重绘（移除 WebContentsView 后 macOS 合成器
* 可能停留在黑帧）。
*/
function setMainCovered(covered) {
	const wasCovered = mainCoveredState;
	mainCoveredState = covered;
	const wc = mainContents();
	if (!wc) return;
	push(wc, "main:covered", covered);
	if (covered) {
		wc.setBackgroundThrottling(false);
		return;
	}
	if (wasCovered) nudgeMainWindowRepaint();
}
/** 主窗口被隐藏（macOS 关闭、Windows 托盘）时重新显示；最小化时 restore（docs 8.4） */
function showMainWindow() {
	const win = getMainWindow();
	if (win) presentWindow(win);
}
/** 停在本地页面时要打开的 YouTube 地址：启动时为首页，加载失败后为失败的地址 */
var targetUrl = YOUTUBE_HOME;
/** 启动页还在加载，加载完后再打开 targetUrl */
var startPending = false;
/** 刷新主窗口：停在本地页面时重新加载 targetUrl（getURL 是已提交的地址，YouTube 还没响应时也是本地页面） */
function reloadMain() {
	const wc = mainContents();
	if (!wc) return;
	if (isOfflinePage(wc.getURL())) {
		startPending = false;
		wc.loadURL(targetUrl);
	} else wc.reload();
}
/** 播放页里点击频道、话题等：主窗口加载该地址并显示（docs 8.7） */
function loadInMain(url) {
	const win = getMainWindow();
	if (!win) return;
	if (classify(url).kind === "login") return openLoginWindow(url);
	if (startPending) targetUrl = url;
	else win.webContents.loadURL(url);
	showMainWindow();
}
/**
* 按当前缩放比例设置主窗口最小尺寸（页面 CSS 视口不小于设计尺寸），
* 当前尺寸小于最小尺寸时同步放大；最大化、全屏时不处理。
*/
function applyZoomToMainWindow() {
	const win = getMainWindow();
	if (!win) return;
	const [minWidth, minHeight] = scaleMinSize(MAIN_WINDOW.minWidth, MAIN_WINDOW.minHeight, win.getBounds());
	win.setMinimumSize(minWidth, minHeight);
	if (win.isMaximized() || win.isFullScreen()) return;
	const [width, height] = win.getSize();
	if (width < minWidth || height < minHeight) win.setSize(Math.max(width, minWidth), Math.max(height, minHeight));
}
function createMainWindow(hooks) {
	const bounds = mainWindowState.bounds();
	const [minWidth, minHeight] = scaleMinSize(MAIN_WINDOW.minWidth, MAIN_WINDOW.minHeight, bounds);
	const win = new BrowserWindow({
		...bounds,
		width: Math.max(bounds.width, minWidth),
		height: Math.max(bounds.height, minHeight),
		minWidth,
		minHeight,
		show: false,
		title: "Tube Desktop",
		titleBarStyle: "hidden",
		...IS_MAC ? { trafficLightPosition: scaleTrafficLight(MAIN_TRAFFIC_LIGHT) } : {},
		backgroundColor: themeBackground(resolveMainTheme()),
		webPreferences: webPreferences("main")
	});
	mainWindow = win;
	initTrafficLight(win, MAIN_TRAFFIC_LIGHT);
	if (!UI_MAC) setTrafficLightVisible(win, false);
	if (mainWindowState.isMaximized()) win.maximize();
	mainWindowState.manage(win);
	const wc = win.webContents;
	registerContents(wc, "main", () => getMainWindow());
	wc.setAudioMuted(true);
	attachNavGuard(wc, "main", {
		openVideo: (url, reason) => hooks.openVideo(url, reason),
		openInMain: (url) => void wc.loadURL(url),
		openLogin: (url) => openLoginWindow(url),
		openInBrowser: (url) => hooks.openInBrowser(url, "main-link")
	});
	wc.on("did-navigate-in-page", (_e, url, isMainFrame) => {
		if (!isMainFrame) return;
		const c = classify(url);
		wc.setAudioMuted(INACTIVE || !isShortsUrl(c.url));
		if (c.kind === "video" && !isShortsUrl(c.url)) {
			log.warn("[nav] fallback did-navigate-in-page hit (main → video)");
			hooks.openVideo(c.url, "fallback-in-page");
			if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
			else wc.loadURL(YOUTUBE_HOME);
		}
	});
	wc.on("did-navigate", (_e, url) => {
		const c = classify(url);
		wc.setAudioMuted(INACTIVE || !isShortsUrl(c.url));
		if (c.kind === "login") {
			log.warn("[nav] main window landed on login page, moving to login window");
			openLoginWindow(c.url);
			wc.loadURL(YOUTUBE_HOME);
		} else if (c.kind === "video" && !isShortsUrl(c.url)) {
			log.warn("[nav] fallback did-navigate hit (main → video)");
			hooks.openVideo(c.url, "fallback-load");
			wc.loadURL(YOUTUBE_HOME);
		} else if (c.kind === "external") {
			log.warn("[nav] fallback did-navigate hit (main → external)");
			hooks.openInBrowser(c.url, "fallback-did-navigate");
			if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
			else wc.loadURL(YOUTUBE_HOME);
		}
	});
	let commitTimer = null;
	/** 打开过本地页面（启动页、提示页），之后的每次导航都要把它们从历史里去掉，直到 YouTube 页面提交 */
	let localShown = false;
	const clearCommitTimer = () => {
		if (commitTimer) clearTimeout(commitTimer);
		commitTimer = null;
	};
	const showOffline = (url, code, desc) => {
		clearCommitTimer();
		const c = classify(url);
		targetUrl = c.kind === "site" || c.kind === "video" && isShortsUrl(c.url) ? c.url : YOUTUBE_HOME;
		localShown = true;
		const proxy = hooks.proxyInfo();
		log.warn(`[net] main frame load failed (${code} ${desc}), proxy=${proxy.mode}; showing offline page`);
		wc.loadFile(OFFLINE_FILE, { query: {
			url: targetUrl,
			code: String(code),
			desc,
			mode: proxy.mode,
			proxy: proxy.url
		} });
	};
	wc.on("did-start-navigation", (details) => {
		if (!details.isMainFrame || details.isSameDocument) return;
		const kind = classify(details.url).kind;
		if (kind !== "site" && kind !== "video") return;
		clearCommitTimer();
		commitTimer = setTimeout(() => {
			commitTimer = null;
			wc.stop();
			showOffline(details.url, "TIMEOUT", "连接超时");
		}, COMMIT_TIMEOUT);
	});
	/**
	* 去掉历史里的本地页面（启动页、提示页），后退、前进不会回到它们，YouTube 页面的历史保留。
	* did-navigate 时新条目还没写入历史，放到下一轮事件循环（实测此时已写入）。
	*/
	const dropLocalEntries = () => {
		setImmediate(() => {
			if (wc.isDestroyed()) return;
			const nav = wc.navigationHistory;
			for (let i = nav.length() - 1; i >= 0; i--) if (i !== nav.getActiveIndex() && isOfflinePage(nav.getEntryAtIndex(i).url)) nav.removeEntryAtIndex(i);
			pushNavState(wc);
		});
	};
	wc.on("did-navigate", (_e, url) => {
		clearCommitTimer();
		if (localShown) dropLocalEntries();
		if (isYouTubePageUrl(url)) localShown = false;
	});
	wc.on("did-fail-load", (_e, code, desc, url, isMainFrame) => {
		if (!isMainFrame || code === -3) return;
		const kind = classify(url).kind;
		if (kind !== "site" && kind !== "video") return;
		showOffline(url, code, desc);
	});
	for (const evt of [
		"did-navigate",
		"did-navigate-in-page",
		"did-start-loading",
		"did-stop-loading"
	]) wc.on(evt, () => pushNavState(wc));
	wc.on("dom-ready", () => {
		pushNavState(wc);
		pushWindowState(win);
		push(wc, "player:main-state", hooks.playerMainState());
		setMainCovered(hooks.mainCovered());
		hooks.onDomReady();
	});
	wc.on("before-input-event", (e, input) => {
		if (input.type === "keyDown" && input.key === "Tab" && input.control && !input.alt && !input.meta && !input.shift) {
			e.preventDefault();
			hooks.switchToPlayer();
		}
	});
	if (IS_WIN) wc.on("before-input-event", (e, input) => {
		if (input.type !== "keyDown") return;
		const nav = wc.navigationHistory;
		if (input.alt && !input.control && input.key === "ArrowLeft") {
			if (nav.canGoBack()) nav.goBack();
			e.preventDefault();
		} else if (input.alt && !input.control && input.key === "ArrowRight") {
			if (nav.canGoForward()) nav.goForward();
			e.preventDefault();
		} else if (input.control && !input.alt && input.key.toLowerCase() === "r" || input.key === "F5") {
			reloadMain();
			e.preventDefault();
		}
	});
	for (const evt of [
		"maximize",
		"unmaximize",
		"enter-full-screen",
		"leave-full-screen",
		"focus",
		"blur"
	]) win.on(evt, () => pushWindowState(win));
	win.on("focus", () => hooks.onFocus());
	win.on("close", (e) => {
		if (hooks.onCloseRequest()) e.preventDefault();
	});
	win.on("closed", () => {
		mainWindow = null;
	});
	win.once("ready-to-show", () => INACTIVE ? win.showInactive() : win.show());
	targetUrl = YOUTUBE_HOME;
	startPending = true;
	localShown = true;
	wc.loadFile(OFFLINE_FILE, { query: { state: "loading" } }).catch(() => {}).finally(() => {
		if (!startPending || wc.isDestroyed()) return;
		startPending = false;
		wc.loadURL(targetUrl);
	});
	return win;
}
// src/main/menu.ts
/**
* 应用菜单。macOS 的后退 / 前进 / 刷新快捷键放在这里（Cmd+[、Cmd+]、Cmd+R，docs 7.5）；
* 同时提供 macOS 输入框需要的编辑菜单。Windows 不显示菜单栏，快捷键在 before-input-event 里处理。
*/
function buildMenu() {
	if (!IS_MAC) {
		Menu.setApplicationMenu(null);
		return;
	}
	const lang = settings().get().language;
	const t = (text) => translate(lang, text);
	const en = lang === "en";
	const mainNav = (fn) => () => {
		const win = getMainWindow();
		if (win && BrowserWindow.getFocusedWindow() === win) fn(win.webContents);
	};
	const template = [
		{
			label: app.name,
			submenu: [
				{
					role: "about",
					label: en ? `About ${app.name}` : `关于 ${app.name}`
				},
				{ type: "separator" },
				{
					label: t("menuSettings"),
					accelerator: "Cmd+,",
					click: () => {
						showMainWindow();
						push(getMainWindow()?.webContents, "settings:open", { tab: "general" });
					}
				},
				{ type: "separator" },
				{
					role: "hide",
					label: en ? `Hide ${app.name}` : `隐藏 ${app.name}`
				},
				{
					role: "hideOthers",
					label: t("menuHideOthers")
				},
				{
					role: "unhide",
					label: t("menuShowAll")
				},
				{ type: "separator" },
				{
					role: "quit",
					label: en ? `Quit ${app.name}` : `退出 ${app.name}`
				}
			]
		},
		{
			label: t("menuEdit"),
			submenu: [
				{
					role: "undo",
					label: t("menuUndo")
				},
				{
					role: "redo",
					label: t("menuRedo")
				},
				{ type: "separator" },
				{
					role: "cut",
					label: t("menuCut")
				},
				{
					role: "copy",
					label: t("menuCopy")
				},
				{
					role: "paste",
					label: t("menuPaste")
				},
				{
					role: "selectAll",
					label: t("menuSelectAll")
				}
			]
		},
		{
			label: t("menuNavigation"),
			submenu: [
				{
					label: t("back"),
					accelerator: "Cmd+[",
					click: mainNav((wc) => wc.navigationHistory.canGoBack() && wc.navigationHistory.goBack())
				},
				{
					label: t("forward"),
					accelerator: "Cmd+]",
					click: mainNav((wc) => wc.navigationHistory.canGoForward() && wc.navigationHistory.goForward())
				},
				{
					label: t("reload"),
					accelerator: "Cmd+R",
					click: mainNav(() => reloadMain())
				}
			]
		},
		{
			label: t("menuView"),
			submenu: [
				{
					label: t("menuActualSize"),
					accelerator: "CmdOrCtrl+0",
					registerAccelerator: false,
					click: () => stepZoom(0)
				},
				{
					label: t("menuZoomIn"),
					accelerator: "CmdOrCtrl+=",
					registerAccelerator: false,
					click: () => stepZoom(1)
				},
				{
					label: t("menuZoomOut"),
					accelerator: "CmdOrCtrl+-",
					registerAccelerator: false,
					click: () => stepZoom(-1)
				},
				{ type: "separator" },
				{
					role: "togglefullscreen",
					label: t("menuToggleFullScreen")
				},
				...IS_DEV ? [{ type: "separator" }, {
					role: "toggleDevTools",
					label: t("menuDeveloperTools")
				}] : []
			]
		},
		{
			label: t("menuWindow"),
			submenu: [
				{
					role: "minimize",
					label: t("minimize")
				},
				{
					role: "zoom",
					label: t("menuZoom")
				},
				{
					role: "close",
					label: t("menuCloseWindow")
				},
				{ type: "separator" },
				{
					label: t("menuMainWindow"),
					click: () => showMainWindow()
				},
				{
					role: "front",
					label: t("menuBringAllToFront")
				}
			]
		}
	];
	Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
// src/main/player-session.ts
/**
* 播放页使用独立分区（PREF 主题可以和主窗口不同）。打开播放页前把主分区的 Cookie 复制过去，
* 保留登录态；PREF 的 f6 改成播放页主题。清空再复制，避免旧的 PREF / 账号状态残留。
*/
function prefTheme(value) {
	const m = value?.match(/(?:^|&)f6=([^&]*)/);
	if (m?.[1] === "400") return "dark";
	if (m?.[1] === "80000") return "light";
	return null;
}
async function syncPlayerSession() {
	const from = youtubeSession();
	const to = playerSession();
	let cookies;
	try {
		cookies = await from.cookies.get({});
	} catch (e) {
		log.warn("[player-session] read cookies failed:", e.message);
		return;
	}
	if (!cookies.length) return;
	const theme = effectivePlayerTheme();
	if (prefTheme((await to.cookies.get({ name: "PREF" }).catch(() => []))[0]?.value) !== theme) await to.clearCache().catch(() => {});
	await to.clearStorageData({ storages: ["cookies"] }).catch(() => {});
	let ok = 0;
	let fail = 0;
	for (const c of cookies) {
		const value = c.name === "PREF" ? prefValueWithTheme(c.value, theme) : c.value;
		try {
			await setSessionCookie(to, c, value);
			ok++;
		} catch {
			fail++;
		}
	}
	await to.cookies.flushStore().catch(() => {});
	log.info(`[player-session] synced ${ok} cookies${fail ? `, ${fail} failed` : ""} (theme=${theme})`);
}
// src/main/tray.ts
var tray = null;
function iconPath() {
	return app.isPackaged ? join(process.resourcesPath, "tray.png") : join(import.meta.dirname, "../../build/tray.png");
}
function trayMenu() {
	return Menu.buildFromTemplate([
		{
			label: translate(settings().get().language, "showMainWindow"),
			click: () => showMainWindow()
		},
		{ type: "separator" },
		{
			label: translate(settings().get().language, "quitClient"),
			click: () => app.quit()
		}
	]);
}
/** 设置"关闭主窗口时 = 隐藏到托盘"后创建托盘图标（Windows 通知区域 / macOS 菜单栏，docs 11.1） */
function ensureTray() {
	if (tray) return;
	const image = nativeImage.createFromPath(iconPath()).resize({
		width: 16,
		height: 16
	});
	tray = new Tray(image);
	tray.setToolTip(app.name);
	tray.setContextMenu(trayMenu());
	tray.on("click", () => showMainWindow());
}
/** 语言切换后更新托盘菜单 */
function refreshTray() {
	tray?.setContextMenu(trayMenu());
}
function destroyTray() {
	tray?.destroy();
	tray = null;
}
// src/main/updater.ts
var { autoUpdater } = electronUpdater;
var FIRST_CHECK_DELAY = 1e4;
var CHECK_INTERVAL = 216e5;
var status = { state: "idle" };
var notify = () => {};
function set(next) {
	status = next;
	notify(status);
}
/** electron-builder 打包时只有配置了 publish 才会生成 app-update.yml；没有就不检查更新 */
function updaterConfigured() {
	return app.isPackaged && existsSync(join(process.resourcesPath, "app-update.yml"));
}
/** electron-updater，全量更新；启动 10s 后检查一次，之后每 6 小时一次；不强制更新（docs 13.4） */
function startUpdater(onStatus) {
	notify = onStatus;
	if (!updaterConfigured()) {
		status = {
			state: "disabled",
			message: translate(settings().get().language, app.isPackaged ? "updateNoSource" : "updateDisabledDev")
		};
		return;
	}
	autoUpdater.logger = log;
	autoUpdater.autoDownload = true;
	autoUpdater.autoInstallOnAppQuit = true;
	autoUpdater.on("checking-for-update", () => set({ state: "checking" }));
	autoUpdater.on("update-available", (i) => set({
		state: "downloading",
		version: i.version
	}));
	autoUpdater.on("update-not-available", () => set({ state: "not-available" }));
	autoUpdater.on("update-downloaded", (i) => set({
		state: "downloaded",
		version: i.version
	}));
	autoUpdater.on("error", (e) => set({
		state: "error",
		message: e?.message ?? String(e)
	}));
	setTimeout(() => void checkForUpdates(), FIRST_CHECK_DELAY);
	setInterval(() => void checkForUpdates(), CHECK_INTERVAL);
}
async function checkForUpdates() {
	if (status.state === "disabled") return status;
	try {
		await autoUpdater.checkForUpdates();
	} catch (e) {
		set({
			state: "error",
			message: e.message
		});
	}
	return status;
}
function installUpdate() {
	if (status.state === "downloaded") autoUpdater.quitAndInstall();
}
// src/main/windows/loading-view.ts
var LOADING_FILE = join(import.meta.dirname, "../../resources/loading.html");
var TIMEOUT = 15e3;
/**
* 播放页加载图（docs 8.2）：独立 WebContentsView 覆盖在播放页上，不注入播放页 DOM。
* 打开 / 刷新时显示，播放页 DOM 就绪并渲染首帧后由 PlayerHost 移除。
*/
var LoadingView = class {
	theme;
	view = null;
	parent = null;
	attached = false;
	timer = null;
	/** theme：加载页底色（播放页默认跟随播放页主题，内置浏览器使用主界面主题） */
	constructor(theme = effectivePlayerTheme) {
		this.theme = theme;
	}
	ensureView() {
		if (this.view && !this.view.webContents.isDestroyed()) return this.view;
		const view = new WebContentsView({ webPreferences: {
			sandbox: true,
			contextIsolation: true,
			nodeIntegration: false
		} });
		view.setBackgroundColor(themeBackground(this.theme()));
		view.webContents.on("render-process-gone", (_e, d) => {
			log.warn("[player] loading page gone:", d.reason);
		});
		view.webContents.loadFile(LOADING_FILE).catch((e) => {
			log.warn("[player] loading page failed:", e.message);
		});
		this.view = view;
		return view;
	}
	show(win, bounds) {
		if (win.isDestroyed()) return;
		const view = this.ensureView();
		if (this.attached && this.parent && this.parent !== win) this.hide();
		this.parent = win;
		if (!this.attached) try {
			win.contentView.addChildView(view);
			this.attached = true;
		} catch (e) {
			log.warn("[player] add loading view failed:", e.message);
			return;
		}
		view.setBounds(bounds);
		view.setBackgroundColor(themeBackground(this.theme()));
		this.restartTimer();
	}
	/** 播放视图重新挂载（单窗口悬浮窗恢复）后由宿主调用，保证加载图仍在上层 */
	raise() {
		if (!this.attached || !this.parent || !this.view || this.parent.isDestroyed()) return;
		this.parent.contentView.removeChildView(this.view);
		this.parent.contentView.addChildView(this.view);
	}
	hide() {
		this.clearTimer();
		if (this.attached && this.parent && !this.parent.isDestroyed() && this.view && !this.view.webContents.isDestroyed()) try {
			this.parent.contentView.removeChildView(this.view);
		} catch {}
		this.attached = false;
		this.parent = null;
	}
	setBounds(bounds) {
		if (this.attached && this.view && !this.view.webContents.isDestroyed()) this.view.setBounds(bounds);
	}
	setBorderRadius(radius) {
		if (this.view && !this.view.webContents.isDestroyed()) this.view.setBorderRadius(radius);
	}
	setTheme() {
		if (this.view && !this.view.webContents.isDestroyed()) this.view.setBackgroundColor(themeBackground(this.theme()));
	}
	destroy() {
		this.hide();
		try {
			if (this.view && !this.view.webContents.isDestroyed()) this.view.webContents.close();
		} catch {}
		this.view = null;
	}
	restartTimer() {
		this.clearTimer();
		this.timer = setTimeout(() => {
			log.warn("[player] loading view timeout");
			this.hide();
		}, TIMEOUT);
	}
	clearTimer() {
		if (!this.timer) return;
		clearTimeout(this.timer);
		this.timer = null;
	}
};
// src/main/windows/browser-host.ts
var SHELL_FILE = join(import.meta.dirname, "../../resources/browser.html");
allowLocalPage(pathToFileURL(SHELL_FILE).href);
/** 内置浏览器 header 高度（CSS px），内容视图从它下面开始（docs 17.8） */
var HEADER_HEIGHT = 48;
/**
* 内容视图和主界面共用分区，共享 YouTube 登录态；网页本身不注入客户端 preload。
* 按用户要求不做 bilibili-electron 的多 partition / 安全域隔离。
*/
function contentPreferences() {
	return {
		partition: PARTITION,
		contextIsolation: true,
		sandbox: true,
		nodeIntegration: false,
		webSecurity: true,
		spellcheck: false,
		backgroundThrottling: false,
		webgl: false
	};
}
function isHttpUrl(raw) {
	try {
		const u = new URL(raw);
		return u.protocol === "https:" || u.protocol === "http:";
	} catch {
		return false;
	}
}
/**
* 内置浏览器（docs 17.8）：非 YouTube 页面在这里打开。
* - 多窗口模式：独立 BrowserWindow，窗口页面是 header，内容用 WebContentsView 放在 header 下方；
* - 单窗口模式：header 和内容都是主窗口上的 WebContentsView，关闭按钮显示在 header 左侧；
* - 单实例复用；打开时显示加载图，内容页首次渲染后隐藏；跟随窗口缩放。
*/
var BrowserHost = class {
	mode;
	cb;
	win = null;
	/** 单窗口模式下的 header 视图（多窗口模式用窗口自己的页面） */
	shell = null;
	content = null;
	loading = new LoadingView(resolveMainTheme);
	opened = false;
	shown = false;
	title = "";
	url = "";
	loadingToken = 0;
	detachMain = null;
	constructor(mode, cb) {
		this.mode = mode;
		this.cb = cb;
		if (mode === "single") this.watchMainWindow();
	}
	isOpen() {
		return this.opened;
	}
	/** 浏览器页当前是否盖在主窗口上（单窗口模式）；主窗口的焦点钩子用它判断要不要抢焦点 */
	isShownInMain() {
		return this.mode === "single" && this.opened && this.shown;
	}
	contents() {
		const wc = this.content?.webContents;
		return wc && !wc.isDestroyed() ? wc : null;
	}
	shellContents() {
		const wc = this.mode === "multi" ? this.win?.webContents : this.shell?.webContents;
		return wc && !wc.isDestroyed() ? wc : null;
	}
	hostWindow() {
		if (this.mode === "multi") return this.win && !this.win.isDestroyed() ? this.win : null;
		return getMainWindow();
	}
	watchMainWindow() {
		const main = getMainWindow();
		if (!main) return;
		const relayout = () => this.layout();
		const events = [
			"resize",
			"maximize",
			"unmaximize",
			"enter-full-screen",
			"leave-full-screen",
			"restore"
		];
		for (const evt of events) main.on(evt, relayout);
		this.detachMain = () => {
			if (main.isDestroyed()) return;
			for (const evt of events) main.off(evt, relayout);
		};
	}
	async open(raw, reason) {
		if (!isHttpUrl(raw)) {
			log.warn(`[browser] rejected non-http url (${reason})`);
			return;
		}
		if (this.mode === "multi") this.openMulti(raw, reason);
		else this.openSingle(raw, reason);
	}
	openMulti(url, reason) {
		const win = this.ensureWindow();
		const view = this.ensureContent();
		this.opened = true;
		this.url = url;
		this.title = "";
		this.attach(win, view);
		this.beginLoading();
		this.layout();
		view.webContents.loadURL(url);
		presentWindow(win);
		view.webContents.focus();
		this.pushState();
		log.info(`[browser] open (multi, ${reason})`);
	}
	ensureWindow() {
		const existing = this.win && !this.win.isDestroyed() ? this.win : null;
		if (existing) return existing;
		const bounds = browserWindowState.bounds();
		const [minWidth, minHeight] = scaleMinSize(BROWSER_WINDOW.minWidth, BROWSER_WINDOW.minHeight, bounds);
		const win = new BrowserWindow({
			...bounds,
			width: Math.max(bounds.width, minWidth),
			height: Math.max(bounds.height, minHeight),
			minWidth,
			minHeight,
			show: false,
			titleBarStyle: "hidden",
			...IS_MAC ? { trafficLightPosition: scaleTrafficLight(BROWSER_TRAFFIC_LIGHT) } : {},
			backgroundColor: themeBackground(resolveMainTheme()),
			webPreferences: webPreferences("browser")
		});
		this.win = win;
		initTrafficLight(win, BROWSER_TRAFFIC_LIGHT);
		if (!UI_MAC) setTrafficLightVisible(win, false);
		if (browserWindowState.isMaximized()) win.maximize();
		browserWindowState.manage(win);
		registerContents(win.webContents, "browser", () => this.hostWindow());
		this.setupShell(win.webContents);
		win.loadFile(SHELL_FILE).catch(() => {});
		for (const evt of [
			"maximize",
			"unmaximize",
			"enter-full-screen",
			"leave-full-screen",
			"focus",
			"blur"
		]) win.on(evt, () => pushWindowState(win));
		for (const evt of [
			"resize",
			"maximize",
			"unmaximize",
			"enter-full-screen",
			"leave-full-screen",
			"restore"
		]) win.on(evt, () => this.layout());
		win.on("close", (e) => {
			if (appState.quitting) return;
			e.preventDefault();
			this.closePage();
		});
		win.on("closed", () => this.onWindowClosed());
		return win;
	}
	closeMulti() {
		this.endLoading();
		this.disposeContent();
		const win = this.win;
		if (win && !win.isDestroyed()) win.hide();
		this.reset();
		log.info("[browser] closed (multi)");
	}
	openSingle(url, reason) {
		const main = getMainWindow();
		if (!main) return;
		const shellView = this.ensureShell();
		const view = this.ensureContent();
		this.opened = true;
		this.shown = true;
		this.url = url;
		this.title = "";
		this.attach(main, shellView);
		this.attach(main, view);
		setMainCovered(true);
		setTrafficLight(main, BROWSER_TRAFFIC_LIGHT);
		showMainWindow();
		this.beginLoading();
		this.layout();
		view.webContents.loadURL(url);
		view.webContents.focus();
		this.pushState();
		log.info(`[browser] open (single, ${reason})`);
	}
	ensureShell() {
		if (this.shell && !this.shell.webContents.isDestroyed()) return this.shell;
		const view = new WebContentsView({ webPreferences: webPreferences("browser") });
		view.setBackgroundColor(themeBackground(resolveMainTheme()));
		this.shell = view;
		registerContents(view.webContents, "browser", () => getMainWindow());
		this.setupShell(view.webContents);
		view.webContents.loadFile(SHELL_FILE).catch(() => {});
		const content = this.contents();
		if (content) setZoomTipTarget(content, view.webContents);
		return view;
	}
	closeSingle() {
		const main = getMainWindow();
		this.endLoading();
		if (main && this.shell) try {
			main.contentView.removeChildView(this.shell);
		} catch {}
		this.disposeContent();
		this.reset();
		this.cb.restoreMain();
		log.info("[browser] closed (single)");
	}
	/** 从宿主窗口移除并销毁内容视图（下次打开重新创建） */
	disposeContent() {
		const view = this.content;
		if (!view) return;
		const win = this.mode === "multi" ? this.win : getMainWindow();
		if (win && !win.isDestroyed()) try {
			win.contentView.removeChildView(view);
		} catch {}
		if (!view.webContents.isDestroyed()) view.webContents.close();
		this.content = null;
	}
	ensureContent() {
		if (this.content && !this.content.webContents.isDestroyed()) return this.content;
		const view = new WebContentsView({ webPreferences: contentPreferences() });
		view.setBackgroundColor("#ffffff");
		this.content = view;
		this.setupContent(view.webContents);
		const shellWc = this.shellContents();
		if (shellWc) setZoomTipTarget(view.webContents, shellWc);
		return view;
	}
	attach(win, view) {
		try {
			win.contentView.removeChildView(view);
		} catch {}
		win.contentView.addChildView(view);
	}
	setupShell(wc) {
		wc.on("dom-ready", () => {
			this.pushState();
			this.pushTheme();
			const win = this.hostWindow();
			if (win) pushWindowState(win);
		});
		wc.setWindowOpenHandler(() => ({ action: "deny" }));
	}
	setupContent(wc) {
		wc.on("did-start-loading", () => this.pushState());
		wc.on("did-stop-loading", () => this.pushState());
		wc.on("did-start-navigation", (details) => {
			if (!details.isMainFrame || details.isSameDocument || details.url === "about:blank") return;
			this.url = details.url;
		});
		wc.on("did-navigate", (_e, url) => {
			if (url === "about:blank") return;
			this.url = url;
			this.pushState();
		});
		wc.on("did-navigate-in-page", (_e, url, isMainFrame) => {
			if (!isMainFrame) return;
			this.url = url;
			this.pushState();
		});
		wc.on("page-title-updated", (_e, title) => {
			this.title = title;
			this.applyWindowTitle();
			this.pushState();
		});
		wc.on("dom-ready", () => {
			if (wc.getURL() === "about:blank") return;
			this.title = wc.getTitle();
			this.applyWindowTitle();
			this.endLoadingSoon();
			this.pushState();
		});
		wc.on("did-fail-load", (_e, code, _desc, _url, isMainFrame) => {
			if (!isMainFrame || code === -3) return;
			this.endLoading();
			this.pushState();
		});
		wc.on("will-navigate", (e) => {
			if (isHttpUrl(e.url)) return;
			e.preventDefault();
			if (e.url.startsWith("mailto:")) openExternal(e.url);
		});
		wc.setWindowOpenHandler(({ url }) => {
			if (isHttpUrl(url)) wc.loadURL(url);
			else if (url.startsWith("mailto:")) openExternal(url);
			return { action: "deny" };
		});
	}
	contentBounds() {
		const win = this.hostWindow();
		if (!win) return {
			x: 0,
			y: 0,
			width: 0,
			height: 0
		};
		const { width, height } = win.getContentBounds();
		const y = Math.round(HEADER_HEIGHT * zoomFactor());
		return {
			x: 0,
			y,
			width,
			height: Math.max(0, height - y)
		};
	}
	layout() {
		const win = this.hostWindow();
		if (!win) return;
		const { width, height } = win.getContentBounds();
		if (this.mode === "single" && this.shell) this.shell.setBounds({
			x: 0,
			y: 0,
			width,
			height
		});
		const bounds = this.contentBounds();
		this.content?.setBounds(bounds);
		this.loading.setBounds(bounds);
	}
	beginLoading() {
		this.loadingToken++;
		const win = this.hostWindow();
		if (!win || !this.opened) return;
		this.loading.show(win, this.contentBounds());
		this.loading.raise();
	}
	endLoading() {
		this.loadingToken++;
		this.loading.hide();
	}
	/** 内容页 dom-ready 后等两帧（首帧渲染）再移除；期间又打开了新页面则作废 */
	endLoadingSoon() {
		const token = this.loadingToken;
		const wc = this.contents();
		const finish = () => {
			if (token === this.loadingToken) this.loading.hide();
		};
		const timer = setTimeout(finish, 1e3);
		if (!wc) {
			clearTimeout(timer);
			finish();
			return;
		}
		wc.executeJavaScript("new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))", true).catch(() => {}).finally(() => {
			clearTimeout(timer);
			finish();
		});
	}
	pushState() {
		const shellWc = this.shellContents();
		if (!shellWc) return;
		const wc = this.contents();
		push(shellWc, "browser:state", {
			embedded: this.mode === "single",
			canGoBack: !!wc && wc.navigationHistory.canGoBack(),
			canGoForward: !!wc && wc.navigationHistory.canGoForward(),
			loading: !!wc && wc.isLoading(),
			title: this.title,
			url: this.url
		});
	}
	pushTheme() {
		const shellWc = this.shellContents();
		if (shellWc) push(shellWc, "browser:theme", resolveMainTheme());
	}
	applyWindowTitle() {
		if (this.win && !this.win.isDestroyed()) this.win.setTitle(this.title || "Tube Desktop");
	}
	reset() {
		this.opened = false;
		this.shown = false;
		this.title = "";
		this.url = "";
		this.pushState();
	}
	closePage() {
		if (!this.opened) {
			if (this.mode === "multi") this.win?.hide();
			return;
		}
		if (this.mode === "multi") this.closeMulti();
		else this.closeSingle();
	}
	/**
	* header 的"打开主页面"：多窗口模式把主窗口显示到前面（浏览器窗口保留）；
	* 单窗口模式浏览器页盖住主窗口，关闭浏览器页回到主页面。
	*/
	goMain() {
		if (this.mode === "multi") {
			showMainWindow();
			return;
		}
		this.closePage();
	}
	back() {
		const wc = this.contents();
		if (wc?.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
	}
	forward() {
		const wc = this.contents();
		if (wc?.navigationHistory.canGoForward()) wc.navigationHistory.goForward();
	}
	reload() {
		this.contents()?.reload();
	}
	/** 在默认浏览器中打开当前页面 */
	openInDefaultBrowser() {
		const url = this.contents()?.getURL() ?? "";
		if (isHttpUrl(url)) shell.openExternal(url);
	}
	/** header 的设置按钮：单窗口模式先关闭浏览器页，再切到主界面打开设置 */
	openSettings() {
		if (this.mode === "single") {
			this.closePage();
			const main = getMainWindow();
			if (main) {
				if (this.shell) try {
					main.contentView.removeChildView(this.shell);
				} catch {}
				if (this.content) try {
					main.contentView.removeChildView(this.content);
				} catch {}
			}
			this.endLoading();
			const wc = this.contents();
			if (wc) wc.loadURL("about:blank");
		}
		this.cb.openSettings();
	}
	focus() {
		(this.contents() ?? this.shellContents())?.focus();
	}
	/** header 的 Windows ✕（多窗口关窗口，单窗口关闭浏览器页后按"关闭主窗口时"处理） */
	handleWindowClose() {
		if (this.mode === "multi") {
			this.win?.close();
			return;
		}
		this.closePage();
		this.cb.closeMainWindow();
	}
	/** 主窗口 close：单窗口模式下先关闭浏览器页（和播放页的关闭方式一致） */
	onMainWindowClose() {
		if (this.mode === "single" && this.opened) this.closePage();
	}
	/** 主窗口获得焦点：浏览器页盖在主窗口上时把焦点还给网页 */
	onMainFocus() {
		if (this.isShownInMain()) this.focus();
	}
	setTheme(theme) {
		if (this.win && !this.win.isDestroyed()) this.win.setBackgroundColor(themeBackground(theme));
		this.loading.setTheme();
		this.pushTheme();
	}
	onZoomChanged() {
		const win = this.hostWindow();
		if (!win) return;
		reapplyTrafficLight(win);
		if (this.mode === "multi") {
			const [minWidth, minHeight] = scaleMinSize(BROWSER_WINDOW.minWidth, BROWSER_WINDOW.minHeight, win.getBounds());
			win.setMinimumSize(minWidth, minHeight);
			if (!win.isMaximized() && !win.isFullScreen()) {
				const [width, height] = win.getSize();
				if (width < minWidth || height < minHeight) win.setSize(Math.max(width, minWidth), Math.max(height, minHeight));
			}
		} else if (this.shown) setTrafficLight(win, BROWSER_TRAFFIC_LIGHT);
		this.layout();
	}
	destroy() {
		this.endLoading();
		this.loading.destroy();
		if (this.mode === "multi") {
			const win = this.win;
			const wasOpen = this.opened;
			this.win = null;
			this.closeViews();
			browserWindowState.unmanage();
			if (win && !win.isDestroyed()) win.destroy();
			this.reset();
			if (wasOpen) log.info("[browser] destroyed (multi)");
			return;
		}
		const main = getMainWindow();
		if (main) {
			if (this.shell) try {
				main.contentView.removeChildView(this.shell);
			} catch {}
			if (this.content) try {
				main.contentView.removeChildView(this.content);
			} catch {}
		}
		const wasShown = this.isShownInMain();
		this.closeViews();
		this.detachMain?.();
		this.detachMain = null;
		this.reset();
		if (wasShown) this.cb.restoreMain();
	}
	closeViews() {
		const content = this.content?.webContents;
		if (content && !content.isDestroyed()) content.close();
		const shellWc = this.mode === "single" ? this.shell?.webContents : null;
		if (shellWc && !shellWc.isDestroyed()) shellWc.close();
		this.content = null;
		this.shell = null;
	}
	onWindowClosed() {
		this.endLoading();
		this.loading.destroy();
		this.closeViews();
		this.win = null;
		this.reset();
	}
};
/** 单实例的内置浏览器：窗口模式切换时按新模式重建（打开的页面会关闭） */
var BrowserManager = class {
	cb;
	host;
	constructor(mode, cb) {
		this.cb = cb;
		this.host = new BrowserHost(mode, cb);
	}
	get current() {
		return this.host;
	}
	open(url, reason) {
		this.host.open(url, reason);
	}
	switchMode(mode) {
		if (mode === this.host.mode) return;
		if (this.host.isOpen()) log.info("[browser] closed on window mode switch");
		this.host.destroy();
		this.host = new BrowserHost(mode, this.cb);
	}
};
// src/main/windows/player-host.ts
var FLOAT = {
	width: 368,
	height: 207,
	margin: 24,
	minTop: 64
};
/** 主界面右下角悬浮按钮的宽度和间距：悬浮窗默认位置让出这一块，不盖住按钮（docs 9.4） */
var FLOAT_BUTTON = {
	width: 44,
	gap: 12
};
var BAR_HEIGHT = 48;
function sameVideo(a, b) {
	const ca = classify(a);
	const cb = classify(b);
	if (ca.kind !== "video" || cb.kind !== "video") return false;
	const id = (u) => {
		const x = new URL(u);
		return x.pathname === "/watch" ? x.searchParams.get("v") : x.pathname;
	};
	return id(ca.url) === id(cb.url);
}
function waitEvent(win, evt, timeout = 1500) {
	return new Promise((resolve) => {
		const t = setTimeout(done, timeout);
		function done() {
			clearTimeout(t);
			win.off(evt, done);
			resolve();
		}
		win.once(evt, done);
	});
}
/** 在页面主世界执行脚本，带超时（页面不可见等情况下 rAF 不会执行） */
function runScript(wc, script, timeout) {
	return Promise.race([wc.executeJavaScript(script, true).catch(() => void 0), new Promise((resolve) => setTimeout(resolve, timeout))]).then(() => void 0);
}
/**
* 播放页承载（docs 5.1 PlayerHost）：对外提供 open、goMain、togglePin、enterMini、exitMini、close，
* 多窗口用独立播放窗口，单窗口用主窗口上的 WebContentsView。
*/
var PlayerHost = class {
	cb;
	state = {
		opened: false,
		shown: false,
		pinned: false,
		mini: false,
		float: false,
		videoRatio: 16 / 9,
		startPaused: false
	};
	preMini = null;
	cursorTimer = null;
	lastHover = "";
	/** 上一次发给主页面的悬浮按钮状态，避免重复推送 */
	lastMainState = "";
	constructor(cb) {
		this.cb = cb;
	}
	restore() {}
	loadingSeq = 0;
	/** 显示加载图，返回本次的序号：期间有新的导航时序号会被覆盖，用于只隐藏自己触发的那一次 */
	beginLoading() {
		this.loadingSeq++;
		this.showLoading();
		return this.loadingSeq;
	}
	endLoading() {
		this.loadingSeq++;
		this.hideLoading();
	}
	/** DOM 就绪后等两帧（首帧渲染）再移除，期间来了新的导航则不隐藏 */
	endLoadingSoon() {
		const seq = this.loadingSeq;
		const wc = this.contents();
		let done = false;
		const finish = () => {
			if (done) return;
			done = true;
			if (seq === this.loadingSeq) this.hideLoading();
		};
		const timer = setTimeout(finish, 1e3);
		if (!wc) {
			clearTimeout(timer);
			finish();
			return;
		}
		wc.executeJavaScript("new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))", true).catch(() => {}).finally(() => {
			clearTimeout(timer);
			finish();
		});
	}
	floatDrag(_phase) {}
	onMainFocus() {}
	/** 主界面"打开播放页"按钮：多窗口把播放窗口显示到前面，单窗口把悬浮窗恢复铺满 */
	openPageFromMain() {}
	/** 单窗口悬浮窗恢复铺满：页面已完成完整布局的渲染（docs 9.7 第 4 条） */
	floatExitReady() {}
	/** 内置浏览器页关闭 / 设置切回主界面后，按当前播放状态恢复主窗口交通灯 */
	restoreTrafficLight() {
		if (this.mode !== "single") return;
		const win = this.hostWindow();
		if (!win) return;
		setTrafficLight(win, this.state.shown || this.state.mini ? PLAYER_TRAFFIC_LIGHT : MAIN_TRAFFIC_LIGHT);
	}
	/** 主题变化：单窗口更新播放视图底色，避免浅色主题下页面加载前是黑屏 */
	setTheme(_theme) {}
	/** 窗口缩放变化：交通灯按新比例摆放，正常尺寸的最小尺寸重新换算（小窗退出时再应用） */
	onZoomChanged() {
		const win = this.hostWindow();
		if (!win) return;
		reapplyTrafficLight(win);
		if (this.state.mini) return;
		const [minWidth, minHeight] = this.normalMinSize();
		win.setMinimumSize(minWidth, minHeight);
		if (win.isMaximized() || win.isFullScreen()) return;
		const [width, height] = win.getSize();
		if (width < minWidth || height < minHeight) win.setSize(Math.max(width, minWidth), Math.max(height, minHeight));
	}
	/**
	* 播放页主题变化（设置切换、跟随模式下主窗口变化）：同步播放页分区的 PREF 后按当前进度重新加载。
	* 播放页主题由它自己的 PREF 决定，不能只改 html[dark]，否则 YouTube 的组件样式会不一致。
	*/
	async reloadForTheme() {
		await syncPlayerSession();
		if (!this.state.opened) return;
		this.setTheme(effectivePlayerTheme());
		const wc = this.contents();
		if (!wc) return;
		const resume = await this.readResume();
		if (resume) {
			this.state.startPaused = resume.paused;
			wc.loadURL(withStartTime(resume.url, resume.t));
		} else wc.reload();
	}
	pageState() {
		const s = this.state;
		return {
			embedded: this.mode === "single",
			pinned: s.pinned,
			mini: s.mini,
			float: s.float,
			startPaused: s.startPaused
		};
	}
	pushState() {
		push(this.contents(), "player:state", this.pageState());
		this.syncMainState();
	}
	/**
	* 主界面的悬浮按钮（docs 7.10）：播放页打开 / 关闭时推送。
	* 主页面重新加载后由 main-window.ts 在 dom-ready 时补发一次。
	*/
	syncMainState() {
		const key = String(this.state.opened);
		if (key === this.lastMainState) return;
		this.lastMainState = key;
		push(mainContents(), "player:main-state", { opened: this.state.opened });
	}
	/** 播放页 webContents 的公共初始化：角色登记、导航守卫、状态推送、兜底分流 */
	setupContents(wc) {
		registerContents(wc, "player", () => this.hostWindow());
		attachNavGuard(wc, "player", {
			openVideo: (url) => void wc.loadURL(url),
			openInMain: (url) => loadInMain(url),
			openLogin: (url) => openLoginWindow(url),
			openInBrowser: (url) => this.cb.openInBrowser(url)
		});
		wc.on("before-input-event", (e, input) => {
			if (input.type === "keyDown" && input.key === "Tab" && input.control && !input.alt && !input.meta && !input.shift) {
				e.preventDefault();
				this.goMain();
			}
		});
		wc.on("did-start-navigation", (details) => {
			if (!details.isMainFrame || details.isSameDocument || details.url === "about:blank") return;
			if (this.state.opened) this.beginLoading();
		});
		wc.on("did-fail-load", (_e, code, _desc, _url, isMainFrame) => {
			if (!isMainFrame || code === -3) return;
			this.endLoading();
		});
		wc.on("dom-ready", () => {
			pushNavState(wc);
			if (wc.getURL() !== "about:blank") this.endLoadingSoon();
			if (wc.getURL() === "about:blank") return;
			this.pushState();
			const host = this.hostWindow();
			if (host) pushWindowState(host);
			this.state.startPaused = false;
		});
		for (const evt of [
			"did-navigate",
			"did-start-loading",
			"did-stop-loading"
		]) wc.on(evt, () => pushNavState(wc));
		wc.on("did-navigate", (_e, url) => {
			if (!this.state.opened) return;
			const c = classify(url);
			if (c.kind !== "external") return;
			log.warn("[nav] fallback did-navigate hit (player → external)");
			this.cb.openInBrowser(c.url);
			if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
		});
		wc.on("did-navigate-in-page", (_e, url, isMainFrame) => {
			if (!isMainFrame) return;
			pushNavState(wc);
			const c = classify(url);
			if (c.kind === "site") {
				log.warn("[nav] fallback did-navigate-in-page hit (player → site)");
				loadInMain(c.url);
				if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
			}
		});
	}
	setPinned(pinned, silent = false) {
		const win = this.hostWindow();
		if (!win) return;
		win.setAlwaysOnTop(pinned, "floating");
		this.state.pinned = pinned;
		if (!silent) this.pushState();
	}
	togglePin() {
		if (!this.state.opened) return;
		this.setPinned(!this.state.pinned);
	}
	canEnterMini() {
		return this.state.opened;
	}
	async enterMini() {
		const win = this.hostWindow();
		if (!win || this.state.mini || !this.canEnterMini()) return;
		if (win.isFullScreen()) {
			win.setFullScreen(false);
			await waitEvent(win, "leave-full-screen");
		}
		this.preMini = {
			maximized: win.isMaximized(),
			pinned: this.state.pinned
		};
		this.normalState().unmanage();
		if (this.preMini.maximized) win.unmaximize();
		win.setMaximizable(false);
		win.setFullScreenable(false);
		const ratio = this.state.videoRatio;
		const [mw, mh] = miniMinSize(ratio);
		win.setMinimumSize(mw, mh);
		win.setBounds(miniWindowState.boundsFor(ratio, win), IS_MAC && win.isVisible());
		win.setAspectRatio(ratio);
		miniWindowState.manage(win);
		this.setPinned(true, true);
		setTrafficLightVisible(win, false);
		this.state.mini = true;
		this.pushState();
		this.startCursorWatch(win);
		log.info(`[player] enter mini (${this.mode})`);
	}
	exitMini() {
		const win = this.hostWindow();
		if (!win || !this.state.mini) return;
		this.stopCursorWatch();
		miniWindowState.unmanage();
		win.setAspectRatio(0);
		win.setMaximizable(true);
		win.setFullScreenable(true);
		const [mw, mh] = this.normalMinSize();
		win.setMinimumSize(mw, mh);
		win.setBounds(this.normalState().bounds(), IS_MAC && win.isVisible());
		this.normalState().manage(win);
		if (this.preMini?.maximized) win.maximize();
		this.state.mini = false;
		this.setPinned(this.preMini?.pinned ?? false, true);
		setTrafficLightVisible(win, true);
		this.preMini = null;
		this.pushState();
		log.info(`[player] exit mini (${this.mode})`);
	}
	toggleMini() {
		if (this.state.mini) this.exitMini();
		else this.enterMini();
	}
	/**
	* 页面在 loadedmetadata 时上报视频宽高比。小窗中换了比例不同的视频：docs 8.6 原为保持宽度重算高度，
	* 横屏 480 宽切到竖屏会变成 480×853，所以改为保持长边、右下角不动（docs 17.1）。
	*/
	setVideoRatio(ratio) {
		if (!Number.isFinite(ratio) || ratio < .2 || ratio > 5) return;
		if (Math.abs(ratio - this.state.videoRatio) < .01) return;
		this.state.videoRatio = ratio;
		const win = this.hostWindow();
		if (!win || !this.state.mini) return;
		const b = win.getBounds();
		const size = miniSize(ratio, Math.max(b.width, b.height));
		const [mw, mh] = miniMinSize(ratio);
		win.setAspectRatio(0);
		win.setMinimumSize(mw, mh);
		win.setBounds({
			x: b.x + b.width - size.width,
			y: b.y + b.height - size.height,
			...size
		});
		win.setAspectRatio(ratio);
	}
	/** 小窗悬浮条显示时 macOS 交通灯一起显示（docs 8.6） */
	setBarVisible(visible) {
		const win = this.hostWindow();
		if (win && this.state.mini) setTrafficLightVisible(win, visible);
	}
	/** Windows 下拖拽区域属于非客户区，页面收不到鼠标事件，小窗期间由主进程每 100ms 轮询鼠标位置 */
	startCursorWatch(win) {
		this.stopCursorWatch();
		this.lastHover = "";
		this.cursorTimer = setInterval(() => {
			if (win.isDestroyed()) return this.stopCursorWatch();
			const p = screen.getCursorScreenPoint();
			const b = win.getContentBounds();
			const inWindow = win.isVisible() && p.x >= b.x && p.x < b.x + b.width && p.y >= b.y && p.y < b.y + b.height;
			const inBar = inWindow && p.y < b.y + BAR_HEIGHT;
			const key = `${inWindow}|${inBar}`;
			if (key === this.lastHover) return;
			this.lastHover = key;
			push(this.contents(), "player:hover", {
				inWindow,
				inBar
			});
		}, 100);
	}
	stopCursorWatch() {
		if (this.cursorTimer) clearInterval(this.cursorTimer);
		this.cursorTimer = null;
	}
	resetState() {
		this.stopCursorWatch();
		Object.assign(this.state, {
			opened: false,
			shown: false,
			pinned: false,
			mini: false,
			float: false,
			startPaused: false
		});
		this.preMini = null;
		this.endLoading();
		this.syncMainState();
	}
	/** 窗口模式切换第 3 步：读取恢复信息（在播放页主世界执行，超时 1s，失败时只恢复地址） */
	async readResume() {
		const wc = this.contents();
		if (!this.state.opened || !wc || wc.isDestroyed()) return null;
		const url = wc.getURL();
		if (classify(url).kind !== "video") return null;
		const script = `(() => {
      const v = document.querySelector('#movie_player video') || document.querySelector('#shorts-player video') || document.querySelector('video')
      return { url: location.href, t: Math.floor(v ? v.currentTime : 0), paused: v ? v.paused : false }
    })()`;
		try {
			const r = await Promise.race([wc.executeJavaScript(script, true), new Promise((_, reject) => setTimeout(() => reject(/* @__PURE__ */ new Error("timeout")), 1e3))]);
			return {
				url: classify(r.url).url,
				t: Number(r.t) || 0,
				paused: !!r.paused
			};
		} catch (e) {
			log.warn("[player] read resume failed, only url restored:", e.message);
			return {
				url: classify(url).url,
				t: 0,
				paused: false
			};
		}
	}
};
var MultiWindowHost = class extends PlayerHost {
	mode = "multi";
	win = null;
	loading = new LoadingView();
	showLoading() {
		const win = this.hostWindow();
		if (!win) return;
		const { width, height } = win.getContentBounds();
		this.loading.show(win, {
			x: 0,
			y: 0,
			width,
			height
		});
	}
	hideLoading() {
		this.loading.hide();
	}
	layoutLoading() {
		const win = this.hostWindow();
		if (!win) return;
		const { width, height } = win.getContentBounds();
		this.loading.setBounds({
			x: 0,
			y: 0,
			width,
			height
		});
	}
	raiseLoading() {
		this.loading.raise();
	}
	hostWindow() {
		return this.win && !this.win.isDestroyed() ? this.win : null;
	}
	contents() {
		return this.hostWindow()?.webContents ?? null;
	}
	normalState() {
		return playerWindowState;
	}
	normalMinSize() {
		return scaleMinSize(PLAYER_WINDOW.minWidth, PLAYER_WINDOW.minHeight, this.hostWindow()?.getBounds());
	}
	ensureWindow() {
		const existing = this.hostWindow();
		if (existing) return existing;
		const bounds = playerWindowState.bounds();
		const [minWidth, minHeight] = scaleMinSize(PLAYER_WINDOW.minWidth, PLAYER_WINDOW.minHeight, bounds);
		const win = new BrowserWindow({
			...bounds,
			width: Math.max(bounds.width, minWidth),
			height: Math.max(bounds.height, minHeight),
			minWidth,
			minHeight,
			show: false,
			titleBarStyle: "hidden",
			...IS_MAC ? { trafficLightPosition: scaleTrafficLight(PLAYER_TRAFFIC_LIGHT) } : {},
			backgroundColor: themeBackground(effectivePlayerTheme()),
			webPreferences: webPreferences("player")
		});
		this.win = win;
		initTrafficLight(win, PLAYER_TRAFFIC_LIGHT);
		if (!UI_MAC) setTrafficLightVisible(win, false);
		if (playerWindowState.isMaximized()) win.maximize();
		playerWindowState.manage(win);
		this.setupContents(win.webContents);
		for (const evt of [
			"maximize",
			"unmaximize",
			"enter-full-screen",
			"leave-full-screen",
			"focus",
			"blur"
		]) win.on(evt, () => pushWindowState(win));
		for (const evt of [
			"resize",
			"maximize",
			"unmaximize",
			"enter-full-screen",
			"leave-full-screen",
			"restore"
		]) win.on(evt, () => this.layoutLoading());
		win.on("close", (e) => {
			if (appState.quitting) return;
			e.preventDefault();
			this.closePage();
		});
		win.on("closed", () => {
			this.loading.destroy();
			this.win = null;
			this.resetState();
		});
		return win;
	}
	async open(url, opts) {
		const win = this.ensureWindow();
		const wc = win.webContents;
		this.state.startPaused = !!opts.startPaused;
		const already = this.state.opened && sameVideo(wc.getURL(), url);
		if (!already) await syncPlayerSession();
		if (!already) {
			this.beginLoading();
			wc.loadURL(url);
		}
		const wasHidden = !win.isVisible();
		this.state.opened = true;
		this.state.shown = true;
		if (wasHidden && !opts.noMini && getStore().get("windowState.playerWasMini")) await this.enterMini();
		presentWindow(win);
		this.pushState();
		log.info(`[player] open (multi, ${opts.reason})${already ? " same video" : ""}`);
	}
	goMain() {
		log.info("[player] go main (multi)");
		if (this.state.pinned && !this.state.mini) this.setPinned(false);
		showMainWindow();
	}
	openPageFromMain() {
		const win = this.hostWindow();
		if (win && this.state.opened) presentWindow(win);
	}
	/** 播放页主题变化：多窗口更新播放窗口底色 */
	setTheme(theme) {
		this.hostWindow()?.setBackgroundColor(themeBackground(theme));
		this.loading.setTheme();
	}
	async closePage() {
		const win = this.hostWindow();
		if (!win || !this.state.opened) {
			win?.hide();
			return;
		}
		if (win.isFullScreen()) {
			win.setFullScreen(false);
			await waitEvent(win, "leave-full-screen");
		}
		const wasMini = this.state.mini;
		getStore().set("windowState.playerWasMini", wasMini);
		win.hide();
		if (wasMini) this.exitMini();
		if (this.state.pinned) this.setPinned(false, true);
		this.endLoading();
		win.webContents.loadURL("about:blank");
		this.state.opened = false;
		this.state.shown = false;
		this.syncMainState();
		log.info("[player] closed (multi)");
	}
	handleWindowClose() {
		this.hostWindow()?.close();
	}
	onMainWindowClose() {
		return false;
	}
	async destroy() {
		const win = this.hostWindow();
		if (!win) return this.resetState();
		if (this.state.mini) this.exitMini();
		if (this.state.pinned) this.setPinned(false, true);
		playerWindowState.unmanage();
		this.loading.destroy();
		win.destroy();
		this.win = null;
		this.resetState();
	}
};
var SingleWindowHost = class extends PlayerHost {
	mode = "single";
	view = null;
	loading = new LoadingView();
	/** 悬浮窗位置按到内容区右、下边缘的距离记录，只保存在内存；默认在按钮左侧（docs 9.4） */
	floatPos = {
		right: FLOAT.margin + FLOAT_BUTTON.width + FLOAT_BUTTON.gap,
		bottom: FLOAT.margin
	};
	drag = null;
	detach = null;
	/** 悬浮窗恢复铺满的过渡序号：状态变化时递增，作废进行中的过渡 */
	floatExitSeq = 0;
	floatExitWaiter = null;
	/** 过渡期间视图背景是透明的，主题变化不能覆盖 */
	floatExitPending = false;
	constructor(cb) {
		super(cb);
		const main = getMainWindow();
		if (main) {
			const relayout = () => this.layout();
			const events = [
				"resize",
				"maximize",
				"unmaximize",
				"enter-full-screen",
				"leave-full-screen",
				"restore"
			];
			for (const evt of events) main.on(evt, relayout);
			this.detach = () => {
				if (main.isDestroyed()) return;
				for (const evt of events) main.off(evt, relayout);
			};
		}
	}
	hostWindow() {
		return getMainWindow();
	}
	contents() {
		const wc = this.view?.webContents;
		return wc && !wc.isDestroyed() ? wc : null;
	}
	loadingBounds() {
		const main = getMainWindow();
		if (!main) return {
			x: 0,
			y: 0,
			width: 0,
			height: 0
		};
		if (this.state.float) {
			const b = this.floatBounds();
			if (b) return b;
		}
		const { width, height } = main.getContentBounds();
		return {
			x: 0,
			y: 0,
			width,
			height
		};
	}
	showLoading() {
		const main = getMainWindow();
		if (!main) return;
		this.loading.show(main, this.loadingBounds());
		this.loading.setBorderRadius(this.state.float ? 8 : 0);
	}
	hideLoading() {
		this.loading.hide();
	}
	layoutLoading() {
		this.loading.setBounds(this.loadingBounds());
		this.loading.setBorderRadius(this.state.float ? 8 : 0);
	}
	raiseLoading() {
		this.loading.raise();
	}
	normalState() {
		return mainWindowState;
	}
	normalMinSize() {
		return scaleMinSize(MAIN_WINDOW.minWidth, MAIN_WINDOW.minHeight, this.hostWindow()?.getBounds());
	}
	canEnterMini() {
		return this.state.opened && this.state.shown;
	}
	ensureView() {
		if (this.view && !this.view.webContents.isDestroyed()) return this.view;
		const view = new WebContentsView({ webPreferences: webPreferences("player") });
		view.setBackgroundColor(themeBackground(effectivePlayerTheme()));
		this.view = view;
		this.setupContents(view.webContents);
		return view;
	}
	/** coverMain：主页面清掉拖拽区域、保持渲染（docs 9.3、9.7 第 1、2 条） */
	coverMain(covered) {
		setMainCovered(covered);
	}
	async open(url, opts) {
		const wc = this.ensureView().webContents;
		this.state.startPaused = !!opts.startPaused;
		const already = this.state.opened && sameVideo(wc.getURL(), url);
		if (!already) await syncPlayerSession();
		if (!already) {
			this.beginLoading();
			wc.loadURL(url);
		}
		this.state.opened = true;
		showMainWindow();
		this.show();
		log.info(`[player] open (single, ${opts.reason})${already ? " same video" : ""}`);
	}
	/** 播放页铺满主窗口：打开视频、悬浮窗"恢复" */
	show() {
		const main = getMainWindow();
		const view = this.view;
		if (!main || !view) return;
		if (this.state.shown) {
			this.pushState();
			view.webContents.focus();
			return;
		}
		this.coverMain(true);
		if (this.state.float) {
			this.showFromFloat(main, view);
			return;
		}
		main.contentView.addChildView(view);
		view.setBorderRadius(0);
		this.state.shown = true;
		this.layout();
		this.raiseLoading();
		setTrafficLight(main, PLAYER_TRAFFIC_LIGHT);
		this.pushState();
		view.webContents.focus();
	}
	/**
	* 悬浮窗 → 铺满（docs 9.7 第 4 条）：视图放大后、页面按新尺寸出第一帧之前，显示的仍是悬浮窗的旧画面，
	* 放大后会闪在左上角。先把页面内容隐藏为透明（视图背景也设为透明），等悬浮窗尺寸的画面变空白后再放大；
	* 页面按完整布局渲染后发 `player:float-exit-ready`，再恢复显示。
	*/
	async showFromFloat(main, view) {
		const seq = ++this.floatExitSeq;
		const wc = view.webContents;
		this.floatExitPending = true;
		const loadingToken = this.beginLoading();
		try {
			view.setBackgroundColor("#00000000");
			await runScript(wc, `(async () => {
          document.documentElement.classList.add('ytdc-float-exiting')
          await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
          return true
        })()`, 300);
			if (seq !== this.floatExitSeq || !this.state.float || wc.isDestroyed()) return;
			this.state.float = false;
			this.state.shown = true;
			view.setBorderRadius(0);
			this.layout();
			setTrafficLight(main, PLAYER_TRAFFIC_LIGHT);
			this.pushState();
			await this.waitFloatExitReady(500);
			if (seq !== this.floatExitSeq || wc.isDestroyed()) return;
			view.setBackgroundColor(themeBackground(effectivePlayerTheme()));
			await runScript(wc, `document.documentElement.classList.remove('ytdc-float-exiting')`, 300);
			if (!wc.isDestroyed()) wc.focus();
		} finally {
			if (seq === this.floatExitSeq) this.floatExitPending = false;
			if (this.loadingSeq === loadingToken && !wc.isDestroyed() && !wc.isLoading()) this.endLoading();
		}
	}
	/** 页面完成完整布局渲染的通知（docs 9.7 第 4 条） */
	floatExitReady() {
		const waiter = this.floatExitWaiter;
		this.floatExitWaiter = null;
		waiter?.();
	}
	/** 等待页面的完整布局渲染通知，超时兜底 */
	waitFloatExitReady(timeout) {
		return new Promise((resolve) => {
			const timer = setTimeout(() => {
				this.floatExitWaiter = null;
				resolve();
			}, timeout);
			this.floatExitWaiter = () => {
				clearTimeout(timer);
				resolve();
			};
		});
	}
	/** 打断悬浮窗恢复铺满的过渡（回到悬浮窗、关闭、销毁） */
	cancelFloatExit() {
		this.floatExitSeq++;
		this.floatExitPending = false;
		const waiter = this.floatExitWaiter;
		this.floatExitWaiter = null;
		waiter?.();
		const wc = this.contents();
		if (wc) wc.executeJavaScript(`document.documentElement.classList.remove('ytdc-float-exiting')`).catch(() => {});
		this.view?.setBackgroundColor(themeBackground(effectivePlayerTheme()));
	}
	/** 主题变化：更新播放视图底色（过渡中保持透明） */
	setTheme(theme) {
		if (this.floatExitPending) return;
		this.view?.setBackgroundColor(themeBackground(theme));
		this.loading.setTheme();
	}
	restore() {
		if (this.state.float) this.show();
	}
	openPageFromMain() {
		if (!this.state.opened) return;
		if (this.state.float) this.show();
		else this.view?.webContents.focus();
	}
	goMain() {
		const main = getMainWindow();
		if (!main || !this.state.shown) return;
		this.cancelFloatExit();
		log.info("[player] go main (single → float)");
		if (this.state.mini) this.exitMini();
		if (this.state.pinned) this.setPinned(false, true);
		this.state.shown = false;
		this.coverMain(false);
		setTrafficLight(main, MAIN_TRAFFIC_LIGHT);
		this.enterFloat();
		this.pushState();
		main.webContents.focus();
	}
	enterFloat() {
		const main = getMainWindow();
		const view = this.view;
		if (!main || !view) return;
		this.state.float = true;
		if (IS_MAC) {
			main.contentView.removeChildView(view);
			setTimeout(() => {
				if (!this.state.float || this.view !== view || main.isDestroyed()) return;
				this.layout();
				view.setBorderRadius(8);
				main.contentView.addChildView(view);
				this.raiseLoading();
			}, 50);
		} else {
			this.layout();
			view.setBorderRadius(8);
		}
	}
	async closePage() {
		const main = getMainWindow();
		const view = this.view;
		if (!main || !view || !this.state.opened) return;
		this.cancelFloatExit();
		if (this.state.mini) this.exitMini();
		if (this.state.pinned) this.setPinned(false, true);
		main.contentView.removeChildView(view);
		this.endLoading();
		view.webContents.loadURL("about:blank");
		Object.assign(this.state, {
			opened: false,
			shown: false,
			float: false
		});
		this.coverMain(false);
		setTrafficLight(main, MAIN_TRAFFIC_LIGHT);
		main.webContents.focus();
		main.webContents.invalidate();
		this.syncMainState();
		log.info("[player] closed (single)");
	}
	handleWindowClose() {
		this.closePage();
		this.cb.closeMainWindow();
	}
	/** macOS 红灯、Cmd+W：播放页铺满时先关闭播放页，主窗口照常按平台规则处理（docs 9.6） */
	onMainWindowClose() {
		if (this.state.opened && (this.state.shown || this.state.mini)) this.closePage();
		return false;
	}
	/** 切到其它应用再切回来，焦点回到主页面；播放页铺满时还给播放视图（docs 9.7 第 3 条） */
	onMainFocus() {
		setImmediate(() => {
			if (this.state.shown && this.view && !this.view.webContents.isDestroyed()) this.view.webContents.focus();
		});
	}
	floatBounds() {
		const main = getMainWindow();
		if (!main) return null;
		const { width, height } = main.getContentBounds();
		const w = FLOAT.width;
		const h = FLOAT.height;
		const x = Math.max(0, Math.min(width - w, width - w - this.floatPos.right));
		const y = Math.max(FLOAT.minTop, Math.min(height - h, height - h - this.floatPos.bottom));
		return {
			x: Math.round(x),
			y: Math.round(y),
			width: w,
			height: h
		};
	}
	/** 按 getContentBounds 重算，不用自动缩放（docs 9.2） */
	layout() {
		const main = getMainWindow();
		const view = this.view;
		if (!main || !view) return;
		if (this.state.float) {
			const b = this.floatBounds();
			if (b) view.setBounds(b);
		} else if (this.state.shown) {
			const { width, height } = main.getContentBounds();
			view.setBounds({
				x: 0,
				y: 0,
				width,
				height
			});
		}
		this.layoutLoading();
	}
	/** 悬浮窗拖动：页面只报告阶段，位置由主进程按鼠标屏幕坐标计算（docs 9.4） */
	floatDrag(phase) {
		const main = getMainWindow();
		const view = this.view;
		if (!main || !view || !this.state.float) return;
		if (phase === "start") {
			this.drag = {
				cursor: screen.getCursorScreenPoint(),
				bounds: view.getBounds()
			};
			return;
		}
		if (!this.drag) return;
		const p = screen.getCursorScreenPoint();
		const { width, height } = main.getContentBounds();
		const b = this.drag.bounds;
		const x = Math.max(0, Math.min(width - b.width, b.x + p.x - this.drag.cursor.x));
		const y = Math.max(FLOAT.minTop, Math.min(height - b.height, b.y + p.y - this.drag.cursor.y));
		this.floatPos = {
			right: width - b.width - x,
			bottom: height - b.height - y
		};
		view.setBounds({
			x: Math.round(x),
			y: Math.round(y),
			width: b.width,
			height: b.height
		});
		this.layoutLoading();
		if (phase === "end") this.drag = null;
	}
	async destroy() {
		const main = getMainWindow();
		const view = this.view;
		this.cancelFloatExit();
		if (this.state.mini) this.exitMini();
		if (this.state.pinned) this.setPinned(false, true);
		if (main && view) {
			main.contentView.removeChildView(view);
			setTrafficLight(main, MAIN_TRAFFIC_LIGHT);
		}
		this.coverMain(false);
		this.loading.destroy();
		view?.webContents.close();
		this.view = null;
		this.detach?.();
		this.detach = null;
		this.resetState();
	}
};
var PlayerManager = class {
	cb;
	persistMode;
	host;
	switching = false;
	listeners = /* @__PURE__ */ new Set();
	constructor(mode, cb, persistMode) {
		this.cb = cb;
		this.persistMode = persistMode;
		this.host = this.create(mode);
	}
	create(mode) {
		return mode === "single" ? new SingleWindowHost(this.cb) : new MultiWindowHost(this.cb);
	}
	get current() {
		return this.host;
	}
	get isSwitching() {
		return this.switching;
	}
	openPageFromMain() {
		this.host.openPageFromMain();
	}
	floatExitReady() {
		this.host.floatExitReady();
	}
	setTheme(theme) {
		this.host.setTheme(theme);
	}
	onZoomChanged() {
		this.host.onZoomChanged();
	}
	/** 单窗口模式：内置浏览器页关闭后恢复主窗口的遮罩、交通灯和焦点（docs 17.8） */
	restoreAfterBrowser() {
		if (this.host.mode !== "single") return;
		const main = getMainWindow();
		if (!main) return;
		this.host.restoreTrafficLight();
		setMainCovered(this.host.state.shown);
		this.host.onMainFocus();
		const revealed = this.host.state.shown ? this.host.contents() ?? main.webContents : main.webContents;
		if (!this.host.state.shown) revealed.focus();
		revealed.invalidate();
		setTimeout(() => {
			if (!revealed.isDestroyed()) revealed.invalidate();
		}, 50);
	}
	onSwitching(fn) {
		this.listeners.add(fn);
	}
	emit(v) {
		for (const fn of this.listeners) fn(v);
	}
	/** 关闭后按新模式重新打开，不在两种承载方式之间迁移 webContents */
	async switchMode(mode) {
		if (mode !== "multi" && mode !== "single") return {
			ok: false,
			reason: "invalid"
		};
		if (this.switching) return {
			ok: false,
			reason: "busy"
		};
		if (mode === this.host.mode) return { ok: true };
		this.switching = true;
		this.emit(true);
		const from = this.host.mode;
		try {
			const resume = await this.host.readResume();
			await this.host.destroy();
			this.host = this.create(mode);
			this.persistMode(mode);
			if (resume) try {
				await this.host.open(withStartTime(resume.url, resume.t), {
					reason: "mode-switch",
					startPaused: resume.paused,
					noMini: true
				});
			} catch (e) {
				log.error("[mode] reopen failed", e);
			}
			log.info(`[mode] switched ${from} → ${mode}${resume ? ` (resume t=${resume.t}s paused=${resume.paused})` : ""}`);
			return { ok: true };
		} catch (e) {
			log.error("[mode] switch failed", e);
			return {
				ok: false,
				reason: "error"
			};
		} finally {
			this.switching = false;
			this.emit(false);
		}
	}
};
// src/main/index.ts
if (IS_DEV && process.env.YTDC_USER_DATA) app.setPath("userData", process.env.YTDC_USER_DATA);
if (IS_DEV && process.env.YTDC_DEBUG_PORT) app.commandLine.appendSwitch("remote-debugging-port", process.env.YTDC_DEBUG_PORT);
if (INACTIVE) {
	app.commandLine.appendSwitch("disable-backgrounding-occluded-windows");
	app.commandLine.appendSwitch("disable-renderer-backgrounding");
}
initLog();
if (!app.requestSingleInstanceLock()) {
	app.quit();
	process.exit(0);
}
setupUserAgent();
var disableGpuApplied = false;
try {
	disableGpuApplied = settings().get().disableGpu;
	if (disableGpuApplied) {
		app.disableHardwareAcceleration();
		log.info("[app] hardware acceleration disabled");
	}
} catch (e) {
	log.warn("[app] read disableGpu failed:", e.message);
}
var players;
var browsers = null;
var mainHooks = null;
/** 启动参数、第二个实例的参数里的 YouTube 地址：视频交给播放页，其它在主窗口打开（docs 13.5） */
function handleArgv(argv) {
	for (const arg of argv) {
		if (!/^https?:\/\//i.test(arg)) continue;
		const c = classify(arg);
		if (c.kind === "video" && !isShortsUrl(c.url)) players.current.open(c.url, { reason: "argv" });
		else if (c.kind === "site" || c.kind === "video" && isShortsUrl(c.url)) loadInMain(c.url);
		else if (c.kind === "external" && /^https?:/i.test(c.url)) browsers?.current.open(c.url, "argv");
	}
}
/** 主窗口关闭：macOS 隐藏（应用不退出）；Windows 按"关闭主窗口时"退出或最小化到托盘（docs 9.6、11.1） */
function onMainCloseRequest() {
	if (appState.quitting) return false;
	browsers?.current.onMainWindowClose();
	players.current.onMainWindowClose();
	const win = getMainWindow();
	if (!win) return false;
	if (settings().get().closeMainWindow === "tray") {
		ensureTray();
		if (win.isFullScreen()) {
			win.once("leave-full-screen", () => win.hide());
			win.setFullScreen(false);
		} else win.hide();
		return true;
	}
	app.quit();
	return true;
}
function closeMainWindowByUser() {
	getMainWindow()?.close();
}
/** 只记录路径，不记录查询参数 */
function safePath(url) {
	try {
		return new URL(url).pathname.slice(0, 80);
	} catch {
		return "invalid";
	}
}
/**
* macOS 双击标题栏：按系统设置"连按窗口标题栏以…"缩放或最小化（docs 7.6）。
* Electron 45 内置的 Chromium（native_widget_mac_nswindow.mm）也会读取 AppleActionOnDoubleClick，
* 拖拽区域上的双击可能已经由系统处理。为了不处理两次（缩放两次等于没变），页面报告双击后等 250ms：
* 这段时间里窗口已经开始缩放或最小化，就认为系统处理了，不再重复。
*/
function titlebarDoubleClick(win) {
	if (!win || !IS_MAC) return;
	let nativeHandled = false;
	const mark = () => nativeHandled = true;
	const events = [
		"resize",
		"maximize",
		"unmaximize",
		"minimize"
	];
	for (const evt of events) win.on(evt, mark);
	setTimeout(() => {
		if (win.isDestroyed()) return;
		for (const evt of events) win.off(evt, mark);
		const action = systemPreferences.getUserDefault("AppleActionOnDoubleClick", "string");
		if (nativeHandled) return log.info("[window] titlebar dblclick handled natively");
		log.info(`[window] titlebar dblclick fallback, action=${action || "default"}`);
		if (action === "None") return;
		if (action === "Minimize") return win.minimize();
		if (win.isMaximized()) win.unmaximize();
		else win.maximize();
	}, 250);
}
function setThemeBackground(wc, host, theme) {
	if (host && host.webContents === wc) host.setBackgroundColor(themeBackground(theme));
}
/** 主界面主题：跟随系统、固定浅色 / 深色，控制主窗口页面、客户端 UI、窗口底色和本地页面 */
var lastMainTheme = "light";
var settingsModalVisible = false;
var reopenSettingsTab = null;
/**
* 显示主窗口并打开设置 modal。
* 单窗口模式刚移除浏览器 / 播放视图，或主窗口刚从隐藏状态显示时，等 modal 挂载后再重绘一次，
* 避免窗口停在旧画面 / 黑帧。
*/
function openSettingsInMain(tab) {
	showMainWindow();
	reopenSettingsTab = tab;
	let tries = 0;
	const send = () => {
		push(mainContents(), "settings:open", { tab });
		tries++;
		if (tries < 3) setTimeout(() => {
			if (!settingsModalVisible) send();
		}, 300);
	};
	send();
	setTimeout(() => mainContents()?.invalidate(), 120);
}
async function applyMainTheme() {
	const next = resolveMainTheme();
	if (next === lastMainTheme) return;
	lastMainTheme = next;
	setCurrentTheme(next);
	await applyThemeCookie(youtubeSession(), next);
	await youtubeSession().clearCache().catch(() => {});
	getMainWindow()?.setBackgroundColor(themeBackground(next));
	browsers?.current.setTheme(next);
	if (settingsModalVisible) reopenSettingsTab = "window";
	reloadMain();
	if (settings().get().playerTheme === "follow") players?.current.reloadForTheme();
}
/** 语言切换：更新两个分区的 Accept-Language / PREF hl，然后刷新页面（不需要重启客户端） */
async function applyLanguage(language) {
	applySessionLanguage(language);
	await applyLanguageCookie(youtubeSession(), language);
	await youtubeSession().clearCache().catch(() => {});
	await syncPlayerSession();
	await playerSession().clearCache().catch(() => {});
	buildMenu();
	refreshTray();
	if (settingsModalVisible) reopenSettingsTab = "general";
	reloadMain();
	if (players.current.state.opened) players.current.reloadForTheme();
}
function registerIpc() {
	onSend("window:minimize", (_p, { host }) => host?.minimize());
	onSend("window:toggle-maximize", (_p, { host }) => {
		if (!host) return;
		if (host.isMaximized()) host.unmaximize();
		else host.maximize();
	});
	onSend("window:close", (_p, { role }) => {
		if (role === "player") players.current.handleWindowClose();
		else if (role === "browser") browsers?.current.handleWindowClose();
		else closeMainWindowByUser();
	});
	onSend("window:titlebar-dblclick", (_p, { host }) => titlebarDoubleClick(host));
	onSend("window:switch", (_p, { role }) => {
		if (role === "player") players.current.goMain();
		else players.current.openPageFromMain();
	});
	onSend("settings:visible", (v) => {
		settingsModalVisible = !!v;
		if (!v) reopenSettingsTab = null;
		if (v) setTimeout(() => mainContents()?.invalidate(), 30);
	});
	onSend("nav:back", (_p, { wc }) => wc.navigationHistory.canGoBack() && wc.navigationHistory.goBack());
	onSend("nav:forward", (_p, { wc }) => wc.navigationHistory.canGoForward() && wc.navigationHistory.goForward());
	onSend("nav:reload", (_p, { wc, role }) => {
		if (role === "player") wc.reload();
		else reloadMain();
	});
	onSend("video:open", (p) => {
		const raw = String(p?.url ?? "");
		const c = classify(raw);
		if (c.kind !== "video") return log.warn(`[ipc] video:open rejected non-video url (path ${safePath(raw)})`);
		players.current.open(c.url, { reason: "intercept" });
	});
	onSend("main:open-url", (p) => {
		const c = classify(String(p?.url ?? ""));
		const redirected = externalRedirectTarget(c.url);
		if (redirected) {
			browsers?.current.open(redirected, "player-link");
			return;
		}
		if (c.kind === "site" || c.kind === "login") loadInMain(c.url);
		else if (c.kind === "video") players.current.open(c.url, { reason: "player-link" });
		else if (c.kind === "external") {
			if (/^https?:/i.test(c.url)) browsers?.current.open(c.url, "player-link");
			else openExternal(c.url);
		}
	});
	onSend("player:go-main", () => players.current.goMain());
	onSend("player:toggle-pin", () => players.current.togglePin());
	onSend("player:enter-mini", () => void players.current.enterMini());
	onSend("player:exit-mini", () => players.current.exitMini());
	onSend("player:toggle-mini", () => players.current.toggleMini());
	onSend("player:close", () => void players.current.closePage());
	onSend("player:open-page", () => players.current.openPageFromMain());
	onSend("player:restore", () => players.current.restore());
	onSend("player:open-settings", () => {
		players.current.goMain();
		openSettingsInMain("window");
	});
	onSend("player:float-exit-ready", () => players.current.floatExitReady());
	onSend("player:video-ratio", (ratio) => players.current.setVideoRatio(Number(ratio)));
	onSend("player:float-drag", (p) => {
		if (p && (p.phase === "start" || p.phase === "move" || p.phase === "end")) players.current.floatDrag(p.phase);
	});
	onSend("player:bar-visible", (v) => players.current.setBarVisible(!!v));
	onSend("browser:go-main", () => browsers?.current.goMain());
	onSend("browser:back", () => browsers?.current.back());
	onSend("browser:forward", () => browsers?.current.forward());
	onSend("browser:reload", () => browsers?.current.reload());
	onSend("browser:close", () => void browsers?.current.closePage());
	onSend("browser:open-external", () => browsers?.current.openInDefaultBrowser());
	onSend("browser:open-settings", () => browsers?.current.openSettings());
	onSend("app:theme", (theme, { wc, host, role }) => {
		if (theme !== "dark" && theme !== "light") return;
		if (role === "main") setCurrentTheme(theme);
		else {
			setThemeBackground(wc, host, theme);
			players.current.setTheme(theme);
		}
	});
	onSend("app:log", (p, { role }) => {
		if (!p || typeof p.message !== "string") return;
		const msg = `[page:${role}] ${p.message.slice(0, 500)}`;
		if (p.level === "error") log.error(msg);
		else if (p.level === "warn") log.warn(msg);
		else log.info(msg);
	});
	onInvoke("settings:get", () => settings().get());
	onInvoke("settings:set", (patch) => settings().set(patch));
	onInvoke("window-mode:set", async (mode) => {
		const result = await players.switchMode(mode);
		if (result.ok) browsers?.switchMode(mode);
		return result;
	});
	onInvoke("app:check-update", () => checkForUpdates());
	onInvoke("app:install-update", () => installUpdate());
	onInvoke("app:restart", () => {
		log.info("[app] restart requested");
		app.relaunch();
		app.exit(0);
	});
	onInvoke("app:info", () => ({
		name: app.name,
		version: app.getVersion(),
		electron: process.versions.electron,
		chrome: process.versions.chrome,
		platform: UI_PLATFORM,
		playerOpened: players.current.state.opened,
		disableGpuApplied
	}));
	onInvoke("app:open-external", (p) => {
		const url = String(p?.url ?? "");
		if (/^https?:/i.test(url)) browsers?.current.open(url, "settings-link");
		else openExternal(url);
	});
}
app.on("second-instance", (_e, argv) => {
	showMainWindow();
	if (players) handleArgv(argv.slice(1));
});
app.on("before-quit", () => {
	appState.quitting = true;
});
app.on("window-all-closed", () => {
	if (!IS_MAC) app.quit();
});
app.on("activate", () => {
	if (getMainWindow()) showMainWindow();
	else if (mainHooks && app.isReady()) createMainWindow(mainHooks);
});
app.on("will-quit", () => destroyTray());
app.on("child-process-gone", (_e, details) => {
	log.error(`[process] ${details.type} gone: ${details.reason} (exit ${details.exitCode})`);
});
app.on("web-contents-created", (_e, wc) => {
	wc.on("will-attach-webview", (e) => e.preventDefault());
	if (INACTIVE) wc.setAudioMuted(true);
	wc.on("preload-error", (_e, path, error) => log.error(`[preload] ${path} failed:`, error));
	wc.on("render-process-gone", (_e, d) => log.error(`[render] wc#${wc.id} gone: ${d.reason}`));
});
app.whenReady().then(async () => {
	const s = settings().get();
	initZoom();
	await setupSession(s.proxy, s.language);
	if (initTheme()) await applyThemeCookie(youtubeSession());
	await applyLanguageCookie(youtubeSession(), s.language);
	configureLoginItem(s.launchAtLogin);
	await syncPlayerSession();
	lastMainTheme = resolveMainTheme();
	nativeTheme.on("updated", () => void applyMainTheme());
	mainHooks = {
		proxyInfo: () => effectiveProxy(settings().get().proxy),
		openVideo: (url, reason) => void players.current.open(url, { reason }),
		onCloseRequest: onMainCloseRequest,
		onFocus: () => {
			if (browsers?.current.isShownInMain()) browsers.current.focus();
			else players?.current.onMainFocus();
		},
		playerMainState: () => ({ opened: players?.current.state.opened ?? false }),
		switchToPlayer: () => players?.current.openPageFromMain(),
		openInBrowser: (url) => browsers?.current.open(url, "main-link"),
		mainCovered: () => !!browsers?.current.isShownInMain() || players?.current.mode === "single" && !!players.current.state.shown,
		onDomReady: () => {
			if (!reopenSettingsTab) return;
			const tab = reopenSettingsTab;
			reopenSettingsTab = null;
			push(mainContents(), "settings:open", { tab });
		}
	};
	ipcMain.on(LANGUAGE_CHANNEL, (event) => {
		event.returnValue = settings().get().language;
	});
	ipcMain.on(ZOOM_CHANNEL, (event) => {
		event.returnValue = zoomPercent();
	});
	createMainWindow(mainHooks);
	players = new PlayerManager(s.windowMode, {
		closeMainWindow: closeMainWindowByUser,
		openInBrowser: (url) => browsers?.current.open(url, "player-link")
	}, (mode) => settings().setWindowMode(mode));
	players.onSwitching((v) => push(mainContents(), "window-mode:switching", v));
	setLoginBrowserHandler((url) => browsers?.current.open(url, "login-link"));
	browsers = new BrowserManager(s.windowMode, {
		restoreMain: () => players.restoreAfterBrowser(),
		openSettings: () => {
			players.current.goMain();
			openSettingsInMain("window");
		},
		closeMainWindow: closeMainWindowByUser
	});
	onZoomApplied(() => {
		applyZoomToMainWindow();
		players.current.onZoomChanged();
		browsers?.current.onZoomChanged();
	});
	settings().onChange((next, prev) => {
		push(mainContents(), "settings:changed", next);
		if (next.mainTheme !== prev.mainTheme) applyMainTheme();
		if (next.playerTheme !== prev.playerTheme) players.current.reloadForTheme();
		if (next.launchAtLogin !== prev.launchAtLogin) configureLoginItem(next.launchAtLogin);
		if (next.language !== prev.language) applyLanguage(next.language);
		if (JSON.stringify(next.proxy) !== JSON.stringify(prev.proxy)) applyProxy(next.proxy).then(() => {
			reloadMain();
			const pwc = players.current.contents();
			if (pwc && players.current.state.opened) pwc.reload();
		});
		if (next.closeMainWindow === "quit" && prev.closeMainWindow === "tray") destroyTray();
	});
	registerIpc();
	buildMenu();
	startUpdater((st) => push(mainContents(), "update:status", st));
	handleArgv(process.argv.slice(1));
	log.info(`[app] ready v${app.getVersion()} electron ${process.versions.electron} mode=${s.windowMode}${IS_DEV ? " (dev)" : ""}`);
});
export {};
