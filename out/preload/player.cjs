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
// src/render/shared/css/controls.css?inline
var controls_default = "#ytdc-window-controls{height:var(--ytdc-wc-height,56px);-webkit-app-region:no-drag;user-select:none;align-items:stretch;display:flex}#ytdc-window-controls.ytdc-wc-fixed{z-index:2147483000;position:fixed;top:0;right:0}#ytdc-window-controls.ytdc-wc-fixed:before{content:\"\";background:#0000001a;align-self:center;width:1px;height:16px;margin-right:8px}html[dark] #ytdc-window-controls.ytdc-wc-fixed:before{background:#ffffff1a}.ytdc-wc-btn{width:46px;height:100%;color:var(--ytdc-wc-fg,#0f0f0f);cursor:default;-webkit-app-region:no-drag;background:0 0;border:0;border-radius:0;outline:none;justify-content:center;align-items:center;margin:0;padding:0;font-family:Segoe Fluent Icons,Segoe MDL2 Assets;font-size:10px;line-height:1;display:flex}html[dark] .ytdc-wc-btn{--ytdc-wc-fg:#f1f1f1}.ytdc-wc-btn svg{width:16px;height:16px}.ytdc-wc-btn:hover{background:#0000000f}html[dark] .ytdc-wc-btn:hover{background:#ffffff14}.ytdc-wc-btn.ytdc-wc-close:hover{color:#fff;background:#c42b1c}.ytdc-wc-btn:active{opacity:.8}";
// src/render/shared/css/fixed-buttons.css?inline
var fixed_buttons_default = "#ytdc-fixed-buttons{z-index:2147482000;pointer-events:none;-webkit-app-region:no-drag;width:0;height:0;position:fixed;bottom:24px;right:24px}.ytdc-fixed-btn{box-sizing:border-box;color:#0f0f0f;cursor:pointer;pointer-events:auto;-webkit-app-region:no-drag;background:#fff;border:0;border-radius:50%;justify-content:center;align-items:center;width:44px;height:44px;margin:0;padding:0;transition:background-color .15s;display:inline-flex;position:absolute;right:0;box-shadow:0 2px 10px #0000002e}.ytdc-fixed-btn[hidden]{display:none}html[dark] .ytdc-fixed-btn{color:#f1f1f1;background:#272727}.ytdc-fixed-btn:hover{background:#f2f2f2}html[dark] .ytdc-fixed-btn:hover{background:#3f3f3f}.ytdc-fixed-btn:active{transform:scale(.97)}.ytdc-fixed-btn:focus-visible{outline:none}.ytdc-fixed-btn svg{pointer-events:none;flex:none;width:20px;height:20px}.ytdc-fixed-to-top{bottom:0}";
// src/render/shared/css/player.css?inline
var player_default = "#masthead-container,ytd-miniplayer,.ytp-miniplayer-button,ytd-mini-guide-renderer{display:none!important}#player.skeleton.shorts{padding-left:0!important}ytd-app{--ytd-masthead-height:48px!important}ytd-watch-flexy{--ytd-watch-flexy-masthead-height:48px!important}ytd-shorts{--ytd-shorts-masthead-height:48px!important}html:not(.ytdc-html-fullscreen) ytd-page-manager#page-manager{margin-top:48px!important}#ytdc-player-header{--ytdc-bg:#f8f8f8;--ytdc-fg:#0f0f0f;--ytdc-line:#0000000f;--ytdc-hover:#0000000d;--ytdc-wc-height:48px;box-sizing:border-box;background:var(--ytdc-bg);height:48px;color:var(--ytdc-fg);border-bottom:1px solid var(--ytdc-line);z-index:2147483000;user-select:none;-webkit-app-region:drag;align-items:center;padding:0 12px;font-family:Roboto,Arial,-apple-system,BlinkMacSystemFont,PingFang SC,Microsoft YaHei,sans-serif;font-size:14px;display:flex;position:fixed;top:0;left:0;right:0}html[dark] #ytdc-player-header{--ytdc-bg:#1a1a1a;--ytdc-fg:#f1f1f1;--ytdc-line:#ffffff0f;--ytdc-hover:#ffffff1a}html.ytdc-mac #ytdc-player-header{padding-left:max(calc(12px + var(--ytdc-tl-width,52px) + 8px), calc((12px + var(--ytdc-tl-width,52px) + 8px) / var(--ytdc-zoom,1)))}html.ytdc-mac.ytdc-fullscreen #ytdc-player-header{padding-left:12px}html.ytdc-win #ytdc-player-header{padding-right:0}.ytdc-ph-left,.ytdc-ph-right{z-index:1;flex:none;align-items:center;display:flex;position:relative}.ytdc-ph-right{margin-left:auto}.ytdc-ph-title{max-width:calc(100% - 2 * var(--ytdc-title-side,260px));text-align:center;white-space:nowrap;text-overflow:ellipsis;pointer-events:none;margin:0 auto;font-size:14px;font-weight:500;position:absolute;left:0;right:0;overflow:hidden}.ytdc-ph-home{background:var(--ytdc-hover);height:32px;color:inherit;font:inherit;cursor:pointer;-webkit-app-region:no-drag;border:0;border-radius:4px;align-items:center;gap:8px;padding:0 14px;font-size:14px;display:inline-flex}.ytdc-ph-home svg{width:22px;height:22px}.ytdc-ph-home:hover{filter:brightness(.95)}html[dark] .ytdc-ph-home:hover{filter:brightness(1.3)}.ytdc-ph-btn{width:36px;height:36px;color:inherit;cursor:pointer;-webkit-app-region:no-drag;background:0 0;border:0;border-radius:4px;justify-content:center;align-items:center;margin:0 0 0 10px;padding:0;display:inline-flex}.ytdc-ph-btn svg{width:22px;height:22px;transition:transform .15s}.ytdc-ph-btn:hover,.ytdc-ph-btn.ytdc-active{background:var(--ytdc-hover)}.ytdc-ph-pin svg{transform:rotate(45deg)}.ytdc-ph-pin.ytdc-pinned svg{transform:none}.ytdc-ph-nav{margin-left:4px}.ytdc-ph-btn:disabled{opacity:.35;cursor:default}.ytdc-ph-btn.ytdc-loading svg{animation:.9s linear infinite ytdc-spin}@keyframes ytdc-spin{to{transform:rotate(360deg)}}.ytdc-ph-home:focus-visible,.ytdc-ph-btn:focus-visible,.ytdc-mb-btn:focus-visible{box-shadow:none;outline:none}.ytdc-ph-close-page{margin-left:4px;display:none}html.ytdc-embedded .ytdc-ph-close-page{display:inline-flex}.ytdc-ph-sep{background:var(--ytdc-line);width:1px;height:16px;margin-left:20px}.ytdc-ph-right #ytdc-window-controls{height:48px}html.ytdc-html-fullscreen #ytdc-player-header,html.ytdc-mini #ytdc-fixed-buttons,html.ytdc-float #ytdc-fixed-buttons,html.ytdc-html-fullscreen #ytdc-fixed-buttons{display:none!important}html.ytdc-mini,html.ytdc-mini body,html.ytdc-float,html.ytdc-float body{overflow:hidden!important}html.ytdc-mini ytd-app,html.ytdc-float ytd-app{visibility:hidden!important}html.ytdc-mini ytd-page-manager#page-manager,html.ytdc-float ytd-page-manager#page-manager{margin-top:0!important}html.ytdc-mini ytd-shorts,html.ytdc-float ytd-shorts{width:100vw!important;min-width:0!important;margin-top:0!important}html.ytdc-mini #shorts-container,html.ytdc-float #shorts-container{overflow:clip!important}html.ytdc-mini .reel-video-in-sequence-new,html.ytdc-float .reel-video-in-sequence-new{contain:none!important}html.ytdc-mini #ytdc-player-header,html.ytdc-float #ytdc-player-header{display:none!important}html.ytdc-mini .ytdc-fill-player,html.ytdc-float .ytdc-fill-player{visibility:visible!important;z-index:2147482000!important;border-radius:0!important;width:100vw!important;max-width:none!important;height:100vh!important;max-height:none!important;margin:0!important;position:fixed!important;inset:0!important}html.ytdc-mini .ytdc-fill-player video,html.ytdc-float .ytdc-fill-player video{visibility:visible!important}html.ytdc-float-exiting,html.ytdc-float-exiting body{background:0 0!important}html.ytdc-float-exiting body{opacity:0!important}#ytdc-mini-bar{box-sizing:border-box;color:#fff;z-index:2147483000;user-select:none;opacity:0;pointer-events:none;background:linear-gradient(#000c,#0000);align-items:center;gap:4px;height:48px;padding:0 8px 0 12px;font-family:Roboto,Arial,-apple-system,BlinkMacSystemFont,PingFang SC,Microsoft YaHei,sans-serif;font-size:13px;transition:opacity .15s;display:none;position:fixed;top:0;left:0;right:0}html.ytdc-mini #ytdc-mini-bar,html.ytdc-float #ytdc-mini-bar{display:flex}html.ytdc-mini #ytdc-mini-bar{-webkit-app-region:drag}html.ytdc-mac.ytdc-mini #ytdc-mini-bar{padding-left:max(calc(12px + var(--ytdc-tl-width,52px) + 16px), calc((12px + var(--ytdc-tl-width,52px) + 16px) / var(--ytdc-zoom,1)))}#ytdc-mini-bar.ytdc-visible{opacity:1;pointer-events:auto}html.ytdc-mini #ytdc-mini-bar:not(.ytdc-visible){-webkit-app-region:no-drag}.ytdc-mb-title{white-space:nowrap;text-overflow:ellipsis;text-shadow:0 0 2px #00000080;flex:1;min-width:0;padding:0 6px;font-weight:500;overflow:hidden}.ytdc-mb-btn{color:#fff;cursor:pointer;-webkit-app-region:no-drag;background:0 0;border:0;border-radius:4px;flex:none;justify-content:center;align-items:center;width:32px;height:32px;margin:0;padding:0;display:inline-flex}.ytdc-mb-btn svg{filter:drop-shadow(0 0 1px #0009);width:20px;height:20px;transition:transform .15s}.ytdc-mb-btn:hover{background:#ffffff26}.ytdc-mb-pin svg{transform:rotate(45deg)}.ytdc-mb-pin.ytdc-pinned svg{transform:none}.ytdc-mb-mini-only,.ytdc-mb-float-only,.ytdc-mb-win-only{display:none}html.ytdc-mini .ytdc-mb-mini-only,html.ytdc-float .ytdc-mb-float-only,html.ytdc-win.ytdc-mini .ytdc-mb-win-only{display:inline-flex}html.ytdc-float #ytdc-mini-bar{cursor:grab}html.ytdc-float.ytdc-float-dragging #ytdc-mini-bar{cursor:grabbing}";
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
// src/render/player/bar.ts
/**
* 小窗悬浮条（docs 8.6）与单窗口悬浮窗的顶部条（docs 9.4）：
* - 小窗：回到主界面、标题、固定、退出小窗，Windows 再加关闭；鼠标位置由主进程轮询推送；
* - 悬浮窗：标题、恢复、关闭；拖动时只向主进程报告阶段，位置由主进程按鼠标屏幕坐标计算。
* 显示条件：鼠标在窗口内，并且 YouTube 控制栏可见（播放器没有 ytp-autohide）或鼠标在条上。
*/
function initBar() {
	const home = iconButton({
		cls: "ytdc-mb-btn ytdc-mb-mini-only",
		title: t("backToMainShortcut"),
		path: ICONS.home,
		size: 20
	});
	const title = h("div", { class: "ytdc-mb-title" });
	const pin = iconButton({
		cls: "ytdc-mb-btn ytdc-mb-mini-only ytdc-mb-pin",
		title: t("pin"),
		path: ICONS.pin,
		size: 20
	});
	const exit = iconButton({
		cls: "ytdc-mb-btn ytdc-mb-mini-only",
		title: t("exitMiniPlayerShortcut"),
		path: ICONS.expand,
		size: 20
	});
	const restore = iconButton({
		cls: "ytdc-mb-btn ytdc-mb-float-only",
		title: t("restore"),
		path: ICONS.expand,
		size: 20
	});
	const closeFloat = iconButton({
		cls: "ytdc-mb-btn ytdc-mb-float-only",
		title: t("close"),
		path: ICONS.close,
		size: 20
	});
	const closeWin = iconButton({
		cls: "ytdc-mb-btn ytdc-mb-win-only",
		title: t("close"),
		path: ICONS.close,
		size: 20
	});
	const bar = h("div", { id: "ytdc-mini-bar" }, home, title, pin, exit, restore, closeFloat, closeWin);
	const bind = (el, fn) => {
		el.addEventListener("click", (e) => {
			e.stopPropagation();
			fn();
		});
		el.addEventListener("pointerdown", (e) => e.stopPropagation());
	};
	bind(home, () => jsb.send("player:go-main"));
	bind(pin, () => jsb.send("player:toggle-pin"));
	bind(exit, () => jsb.send("player:exit-mini"));
	bind(restore, () => jsb.send("player:restore"));
	bind(closeFloat, () => jsb.send("player:close"));
	bind(closeWin, () => jsb.send("window:close"));
	bar.addEventListener("dblclick", (e) => e.stopPropagation());
	let mode = "none";
	let hover = {
		inWindow: false,
		inBar: false
	};
	let controlsVisible = true;
	let dragging = false;
	let lastVisible = null;
	const update = () => {
		let visible = false;
		if (mode !== "none") visible = dragging || hover.inWindow && (controlsVisible || hover.inBar);
		bar.classList.toggle("ytdc-visible", visible);
		if (mode === "mini" && visible !== lastVisible) jsb.send("player:bar-visible", visible);
		lastVisible = visible;
	};
	let observedPlayer = null;
	const classMo = new MutationObserver(() => {
		controlsVisible = !observedPlayer?.classList.contains("ytp-autohide");
		update();
	});
	const observePlayer = (player) => {
		if (player === observedPlayer) return;
		classMo.disconnect();
		observedPlayer = player;
		if (player) classMo.observe(player, {
			attributes: true,
			attributeFilter: ["class"]
		});
		controlsVisible = !player?.classList.contains("ytp-autohide");
	};
	document.addEventListener("mousemove", (e) => {
		if (mode !== "float") return;
		hover = {
			inWindow: true,
			inBar: e.clientY < 48
		};
		update();
	});
	document.documentElement.addEventListener("mouseleave", () => {
		if (mode !== "float") return;
		hover = {
			inWindow: false,
			inBar: false
		};
		update();
	});
	let down = null;
	let raf = 0;
	bar.addEventListener("pointerdown", (e) => {
		if (mode !== "float" || e.button !== 0) return;
		down = {
			x: e.screenX,
			y: e.screenY,
			id: e.pointerId
		};
		bar.setPointerCapture(e.pointerId);
	});
	bar.addEventListener("pointermove", (e) => {
		if (!down || e.pointerId !== down.id) return;
		if (!dragging) {
			if (Math.hypot(e.screenX - down.x, e.screenY - down.y) < 3) return;
			dragging = true;
			document.documentElement.classList.add("ytdc-float-dragging");
			jsb.send("player:float-drag", { phase: "start" });
			return;
		}
		if (raf) return;
		raf = requestAnimationFrame(() => {
			raf = 0;
			if (dragging) jsb.send("player:float-drag", { phase: "move" });
		});
	});
	const endDrag = (e) => {
		if (!down || e.pointerId !== down.id) return;
		down = null;
		if (bar.hasPointerCapture(e.pointerId)) bar.releasePointerCapture(e.pointerId);
		if (!dragging) return;
		dragging = false;
		document.documentElement.classList.remove("ytdc-float-dragging");
		jsb.send("player:float-drag", { phase: "end" });
		update();
	};
	bar.addEventListener("pointerup", endDrag);
	bar.addEventListener("pointercancel", endDrag);
	document.body.append(bar);
	return {
		setTitle(text) {
			title.textContent = text;
			title.title = text;
		},
		setHover(h) {
			if (mode !== "mini") return;
			hover = h;
			update();
		},
		setState(s) {
			const next = s.mini ? "mini" : s.float ? "float" : "none";
			if (next !== mode) {
				mode = next;
				lastVisible = null;
				hover = {
					inWindow: mode === "float",
					inBar: false
				};
				observePlayer(document.querySelector(".ytdc-fill-player") ?? document.querySelector(SEL.player) ?? document.querySelector(SEL.shortsPlayer));
			}
			pin.classList.toggle("ytdc-pinned", s.pinned);
			pin.title = t(s.pinned ? "unpin" : "pin");
			update();
		}
	};
}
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
// src/render/player/header.ts
var TITLE_GAP = 80;
/**
* 播放页 48px header（docs 8.3）：左侧回到主界面、后退 / 前进 / 刷新（单窗口模式在"关闭当前页"右边），中间标题，右侧固定、小窗，Windows 再加三键。
*/
function initPlayerHeader() {
	const home = h("button", {
		class: "ytdc-ph-home",
		type: "button",
		title: t("backToMainShortcut"),
		"aria-label": t("backToMain")
	}, icon(ICONS.home, 20), t("backToMain"));
	const closePage = iconButton({
		cls: "ytdc-ph-btn ytdc-ph-close-page",
		title: t("closeCurrentPage"),
		path: ICONS.close,
		size: 20
	});
	const back = iconButton({
		cls: "ytdc-ph-btn ytdc-ph-nav",
		title: t("back"),
		path: ICONS.back,
		size: 20
	});
	const forward = iconButton({
		cls: "ytdc-ph-btn ytdc-ph-nav",
		title: t("forward"),
		path: ICONS.forward,
		size: 20
	});
	const reload = iconButton({
		cls: "ytdc-ph-btn ytdc-ph-nav",
		title: t("reload"),
		path: ICONS.reload,
		size: 20
	});
	const pin = iconButton({
		cls: "ytdc-ph-btn ytdc-ph-pin",
		title: t("pin"),
		path: ICONS.pin,
		size: 20
	});
	const mini = iconButton({
		cls: "ytdc-ph-btn ytdc-ph-mini",
		title: t("miniPlayerShortcut"),
		path: ICONS.mini,
		size: 20
	});
	const settings = iconButton({
		cls: "ytdc-ph-btn ytdc-ph-settings",
		title: t("clientSettings"),
		path: ICONS.settings,
		size: 20
	});
	const title = h("div", { class: "ytdc-ph-title" });
	const left = h("div", { class: "ytdc-ph-left" }, home, closePage, back, forward, reload);
	const right = h("div", { class: "ytdc-ph-right" }, pin, mini, settings);
	if (jsb.platform.hasWindowControls) right.append(h("div", { class: "ytdc-ph-sep" }), buildWindowControls("inline"));
	const header = h("div", { id: "ytdc-player-header" }, left, title, right);
	const bind = (el, fn) => el.addEventListener("click", (e) => {
		e.stopPropagation();
		fn();
	});
	bind(home, () => jsb.send("player:go-main"));
	bind(closePage, () => jsb.send("player:close"));
	bind(back, () => jsb.send("nav:back"));
	bind(forward, () => jsb.send("nav:forward"));
	bind(reload, () => jsb.send("nav:reload"));
	bind(pin, () => jsb.send("player:toggle-pin"));
	bind(mini, () => jsb.send("player:enter-mini"));
	bind(settings, () => jsb.send("player:open-settings"));
	header.addEventListener("dblclick", (e) => {
		if (!jsb.platform.isMacUi) return;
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
	document.body.append(header);
	layoutTitle();
	let navState = {
		canGoBack: false,
		canGoForward: false,
		loading: true
	};
	const applyNavState = () => {
		back.disabled = !navState.canGoBack;
		forward.disabled = !navState.canGoForward;
		reload.classList.toggle("ytdc-loading", navState.loading);
	};
	jsb.on("nav:state", (s) => {
		navState = s;
		applyNavState();
	});
	applyNavState();
	return {
		setTitle(text) {
			title.textContent = text;
			title.title = text;
		},
		setState(s) {
			pin.classList.toggle("ytdc-pinned", s.pinned);
			pin.classList.toggle("ytdc-active", s.pinned);
			const pinTitle = t(s.pinned ? "unpin" : "pin");
			pin.title = pinTitle;
			pin.setAttribute("aria-label", pinTitle);
			pin.setAttribute("aria-pressed", String(s.pinned));
			requestAnimationFrame(layoutTitle);
		}
	};
}
// src/render/player/nav-split.ts
/**
* 播放页内的跳转分流（docs 8.7）：推荐视频、播放列表、自动连播在当前播放页切换；
* 频道、话题、搜索等非视频页面交给主窗口，播放页继续播放。
*/
function initNavSplit(token) {
	onHookMessage(token, (msg) => {
		if (msg.isVideo) return;
		const url = absUrl(msg.url);
		if (url) jsb.send("main:open-url", { url });
	});
	window.addEventListener("click", (e) => {
		if (e.defaultPrevented || e.button !== 0) return;
		if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
		const a = e.target?.closest?.("a[href]");
		if (!a) return;
		const c = classify(a.href);
		if (c.kind !== "site" && c.kind !== "login") return;
		e.preventDefault();
		e.stopPropagation();
		jsb.send("main:open-url", { url: c.url });
	});
}
// src/render/player/title.ts
/** 去掉前缀的未读数 "(3) " 和后缀 " - YouTube"（docs 8.3） */
function cleanTitle(raw) {
	return raw.replace(/^\(\d+\+?\)\s*/, "").replace(/\s+-\s+YouTube$/, "").trim();
}
/** 监听 <title> 变化。YouTube 页内切换视频时标题随之更新。 */
function watchTitle(fn) {
	let last = "";
	let observed = null;
	const mo = new MutationObserver(() => check());
	function check() {
		const el = document.querySelector("title");
		if (el && el !== observed) {
			mo.disconnect();
			mo.observe(el, {
				childList: true,
				characterData: true,
				subtree: true
			});
			if (document.head) mo.observe(document.head, { childList: true });
			observed = el;
		}
		const t = cleanTitle(document.title);
		if (t !== last) {
			last = t;
			fn(t);
		}
	}
	check();
	document.addEventListener("yt-navigate-finish", check);
	setInterval(check, 2e3);
}
// src/render/player/to-top.ts
/** 页面下滑超过这个距离后显示"回到顶部"（与主界面一致，docs 7.10） */
var TO_TOP_THRESHOLD = 100;
/**
* 播放页右下角"回到顶部"（docs 8.11）：页面下滑超过 100px 时显示，点击平滑回到顶部。
* 小窗、悬浮窗、播放器全屏时由 player.css 隐藏。preload 顶层调用。
*/
function initPlayerToTop() {
	const btn = h("button", {
		class: "ytdc-fixed-btn ytdc-fixed-to-top",
		type: "button",
		title: t("backToTop"),
		"aria-label": t("backToTop"),
		hidden: true
	}, icon(ICONS.arrowUp, 20));
	const box = h("div", { id: "ytdc-fixed-buttons" }, btn);
	const update = () => {
		const top = window.scrollY || document.scrollingElement?.scrollTop || 0;
		btn.hidden = top <= TO_TOP_THRESHOLD;
	};
	btn.addEventListener("click", (e) => {
		e.stopPropagation();
		window.scrollTo({
			top: 0,
			behavior: "smooth"
		});
	});
	btn.addEventListener("keydown", (e) => e.stopPropagation());
	whenRoot(() => {
		(document.body ?? document.documentElement).append(box);
		window.addEventListener("scroll", update, {
			passive: true,
			capture: true
		});
		document.addEventListener("yt-navigate-finish", update);
		update();
	});
}
// src/render/player/index.ts
/**
* 播放页（docs 8）。由 src/preload/player.ts 在 jsb 安装后调用。
* about:blank（关闭后的播放页）和非 YouTube 页面不注入。
*/
function startPlayerPage() {
	if (!isYouTubeHost(location.hostname)) return;
	const platform = jsb.platform;
	const token = randomToken();
	installNavHook(token, "player");
	jsb.insertCSS(player_default);
	jsb.insertCSS(fixed_buttons_default);
	jsb.insertCSS(zoom_tip_default);
	jsb.insertCSS(platform.css);
	if (platform.hasWindowControls) jsb.insertCSS(controls_default);
	htmlClass(platform.isMacUi ? "ytdc-mac" : "ytdc-win", true);
	initZoom();
	initZoomTip();
	initPlayerToTop();
	let state = {
		embedded: false,
		pinned: false,
		mini: false,
		float: false,
		startPaused: false
	};
	let header = null;
	let bar = null;
	let startPausedConsumed = false;
	const isShorts = () => location.pathname.startsWith("/shorts/");
	const mainPlayer = () => isShorts() ? document.querySelector(SEL.shortsPlayer) ?? document.querySelector(SEL.player) : document.querySelector(SEL.player) ?? document.querySelector(SEL.shortsPlayer);
	const mainVideo = () => isShorts() ? document.querySelector(SEL.shortsVideo) ?? document.querySelector(SEL.playerVideo) : document.querySelector(SEL.playerVideo) ?? document.querySelector(SEL.shortsVideo);
	/** 小窗、悬浮窗：给播放器加铺满类名，再派发一次 resize 让播放器按新尺寸布局（docs 3 第 11 条） */
	let filled = null;
	const applyLayout = () => {
		const fill = state.mini || state.float;
		htmlClass("ytdc-mini", state.mini);
		htmlClass("ytdc-float", state.float);
		const player = fill ? mainPlayer() : null;
		if (filled && filled !== player) filled.classList.remove("ytdc-fill-player");
		if (player) player.classList.add("ytdc-fill-player");
		filled = player;
		window.dispatchEvent(new Event("resize"));
		if (fill) {
			const reset = () => {
				window.scrollTo(0, 0);
				const scroller = document.querySelector("#shorts-container");
				if (scroller) scroller.scrollLeft = 0;
			};
			reset();
			requestAnimationFrame(reset);
		}
	};
	const applyState = (next) => {
		const floatExited = state.float && !next.float;
		const layoutChanged = next.mini !== state.mini || next.float !== state.float;
		state = next;
		htmlClass("ytdc-embedded", state.embedded);
		header?.setState(state);
		bar?.setState(state);
		if (layoutChanged) applyLayout();
		if (floatExited) {
			const ready = () => jsb.send("player:float-exit-ready");
			if (document.visibilityState === "visible") requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(ready, 120)));
			else ready();
		}
		if (state.startPaused && !startPausedConsumed) {
			startPausedConsumed = true;
			armStartPaused();
		}
	};
	/**
	* 窗口模式切换后恢复：原来是暂停的，页面开始播放时立即暂停（docs 9.1 第 6 步）。
	* 实测 YouTube 起播阶段被暂停后会再次自动播放，所以在 8s 内、用户没有操作过页面时，每次开始播放都暂停。
	*/
	function armStartPaused() {
		const until = Date.now() + 8e3;
		let userActed = false;
		const onUser = () => userActed = true;
		const onPlaying = (e) => {
			const v = e.target;
			if (!(v instanceof HTMLVideoElement) || v !== mainVideo()) return;
			if (userActed || Date.now() > until) return cleanup();
			v.pause();
		};
		const cleanup = () => {
			document.removeEventListener("playing", onPlaying, true);
			window.removeEventListener("pointerdown", onUser, true);
			window.removeEventListener("keydown", onUser, true);
		};
		document.addEventListener("playing", onPlaying, true);
		window.addEventListener("pointerdown", onUser, true);
		window.addEventListener("keydown", onUser, true);
		setTimeout(cleanup, 8e3);
		const v = mainVideo();
		if (v && !v.paused) v.pause();
	}
	jsb.on("player:state", applyState);
	jsb.on("player:hover", (h) => bar?.setHover(h));
	jsb.on("window:state", (s) => htmlClass("ytdc-fullscreen", s.fullscreen));
	document.addEventListener("fullscreenchange", () => htmlClass("ytdc-html-fullscreen", !!document.fullscreenElement));
	document.addEventListener("loadedmetadata", (e) => {
		const v = e.target;
		if (!(v instanceof HTMLVideoElement) || v !== mainVideo()) return;
		if (v.videoWidth > 0 && v.videoHeight > 0) jsb.send("player:video-ratio", v.videoWidth / v.videoHeight);
	}, true);
	window.addEventListener("keydown", (e) => {
		if (e.metaKey || e.ctrlKey || e.altKey || isEditable(e.target)) return;
		const k = e.key;
		let handled = true;
		if (k === "a" || k === "A" || k === "b" || k === "B") jsb.send("player:go-main");
		else if (k === "s" || k === "S") jsb.send("player:toggle-mini");
		else if (k === "Escape" && state.mini && !document.fullscreenElement) jsb.send("player:exit-mini");
		else if (k === "i" || k === "I") {} else handled = false;
		if (handled) {
			e.stopImmediatePropagation();
			e.preventDefault();
		}
	}, true);
	onReady(() => {
		header = initPlayerHeader();
		bar = initBar();
		header.setState(state);
		bar.setState(state);
		watchTitle((t) => {
			header?.setTitle(t);
			bar?.setTitle(t);
		});
		initNavSplit(token);
		watchTheme(() => {});
		let reported = "";
		setInterval(() => {
			const err = document.querySelector(`${SEL.player} .ytp-error`);
			if (!err || err.offsetParent === null) return;
			const key = `${location.pathname}${location.search}`;
			if (key === reported) return;
			reported = key;
			const v = mainVideo();
			logToMain("warn", `youtube player error at t=${Math.round(v?.currentTime ?? 0)}s: ${err.innerText.split("\n")[0]?.slice(0, 80)}`);
		}, 3e3);
		document.addEventListener("yt-navigate-finish", () => {
			if (state.mini || state.float) applyLayout();
		});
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
// src/preload/player.ts
/**
* 播放页 preload：创建 IPC jsb 对象，页面改动全部在 src/render/player（docs 8）。
* 顶层同步执行：主世界 hook 要在 YouTube 脚本执行前安装。
*/
installJsb(createJsb("player"));
startPlayerPage();
