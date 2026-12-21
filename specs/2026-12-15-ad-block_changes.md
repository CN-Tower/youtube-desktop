# 屏蔽广告：实现说明

| 项目 | 内容 |
| --- | --- |
| 状态 | 已实现，2026-12-15。macOS、Electron 45.6.1 下实测；未登录，代理出口地区 `gl=US`；Windows / Linux 未测 |
| 对应方案 | [2026-12-15-ad-block.md](2026-12-15-ad-block.md)（下文"方案 x.y"） |
| 代码编号 | 注释里的"ad-block x.y"指方案章节 |

设置"通用"分组新增"广告 → 屏蔽广告"，**默认打开**（方案第 0 节的决定）。实现按方案的四层：L1 主世界响应裁剪、L2 样式隐藏、L3 播放兜底、L4 网络拦截。和方案草案相比，最大的变化是 player 响应的裁剪规则加了 guard（第 2 节第 1 条），否则开关打开时正片不起播。

---

## 1. 改动清单

| 文件 | 改动 |
| --- | --- |
| `src/shared/adblock.ts`（新增） | 裁剪规则 `AD_PRUNE_RULES`（路径 + guard）、`AD_INITIAL_VARS`、网络规则 `AD_NETWORK_URL_PATTERNS`、`isBlockedAdRequest()`（含永不拦截的诱饵地址）、`AdblockConfig` |
| `src/render/shared/adblock-main-world.ts`（新增） | 主世界函数 `adblockMainWorld`：包装 `JSON.parse`、`Response.prototype.json`、XHR `response`、iframe 的 `contentWindow` / `contentDocument`，把 `ytInitialPlayerResponse` / `ytInitialData` 定义成 setter。自包含，不写 DOM 类型名 |
| `src/render/shared/adblock.ts`（新增） | `installAdblock()`：开关打开时 `executeInMainWorld` + `insertCSS` |
| `src/render/shared/css/adblock.css`（新增） | L2：首页、搜索、推荐栏的广告位，商品栏、商品贴纸、广告面板、Shorts 广告条目 |
| `src/render/player/ad-fallback.ts`（新增） | L3：`#movie_player.ad-showing` 时把广告拖到结尾，写 `[adblock] fallback` 告警 |
| `src/render/main/index.ts`、`src/render/player/index.ts` | 顶层调用 `installAdblock()`；播放页调用 `initAdFallback()`，播放器报错日志带 `(adBlock on/off)` |
| `src/render/shared/selectors.ts` | `playerAdShowing` |
| `src/render/shared/jsb.ts`、`src/preload/jsb.ts` | `JsbPlatform.adBlock`：preload 加载时 `sendSync('app:adblock')`，读不到按关闭处理 |
| `src/shared/ipc.ts` | 同步通道 `ADBLOCK_CHANNEL = 'app:adblock'` |
| `src/main/adblock.ts`（新增） | L4：`applyAdblockNetwork()` 给两个 YouTube 分区挂 `onBeforeRequest`，只拦 `main`、`player` 角色的请求 |
| `src/main/index.ts` | 注册 `app:adblock`；启动时挂 L4；`adBlock` 变化时 `applyAdblock()`：重新挂 L4、重新加载主页面、播放页按原进度重新打开、设置 modal 重新打开到"通用" |
| `src/shared/settings.ts` | `adBlock: boolean`，默认 `true`；patch 校验、读取时校验。不提升 `version`，旧配置没有这个字段时读出来是打开 |
| `src/render/settings/App.vue`、`src/shared/i18n/{zh,zh-TW,en}.json` | "通用"分组在"启动"和"图形"之间加"广告"一节和开关；4 个 key |
| `tests/unit/adblock.spec.ts`、`tests/unit/adblock-main-world.spec.ts`（新增）、`tests/unit/settings.spec.ts` | 网络规则、规则语法、guard；主世界函数在 `node:vm` 里执行；设置默认值和校验 |
| `tsconfig.node.json` | `include` 加 `src/render/shared/adblock-main-world.ts`，测试 import 它 |
| `.claude/skills/drive-player-page/`（更新） | `run.mjs` 加 `--settings`；新增 `scenario-adblock.mjs`；`SKILL.md` 写用法和坑 |
| `docs/architecture.md` | 1、4.2、5.3、新增 5.5、6.6、7.3、8、11、12、14、15 |
| `docs/youtube-desktop.md` | 2.4 非目标、11.1 设置结构、16.1 风险表、新增 17.11 |
| `CHANGELOG.md`、`README.md`、`README_zh-tw.md`、`README_en-us.md`、`app/README.md` | 新功能、FAQ "会去广告吗"、设置一览、遇到问题 |
| `specs/2026-12-15-ad-block.md`、`specs/2026-12-15-ad-block_changes.md`（本文件） | 方案按实现修订、附录 D 填 P0 结论；实现说明 |

没有改：`docs/release-notes.md`（已发布版本的说明，"不去广告"在当时属实）、`docs/starts-width-ai.md`（开发过程的文章，方案第 13 节建议由负责人决定）。

## 2. 过程中的调整

1. **player 响应的规则加 guard**（方案 5.1.3）。第一版按 uBO 的方式无条件删字段，单独跑 8 个视频时全部起播；和对照组同时跑的一轮里，8 个视频全部停在缓冲状态 15 秒不起播（`ad-showing` 0 次，`playabilityStatus` 为 `OK`）。在开关关闭的实例里包装 `JSON.parse` / `Response.json` 记录带广告字段的对象，发现 YouTube 每次跳转都构造几个假 player 响应送进这两个函数：`{"adPlacements":true,"playerAds":true,"playerResponse":{...}}`，以及 `videoId` 为 `ux`、`playabilityStatus.status` 为 `by` 的完整假响应。真实响应都带 `streamingData.serverAbrStreamingUrl`，假响应都没有。改成只在带这个地址的对象上删，和 AdGuard 的条件一致。
2. **L3 不静音**（方案 5.3）。广告时长一确定就拖到结尾，来不及出声；直接改 `video.muted` 会被 YouTube 记成用户的音量设置。
3. **开发时的命中统计走 `console.debug`，不 `postMessage`**（方案 5.1.4、8）。主世界不和隔离世界通信，就不需要 token；验证脚本从 Playwright 的 `console` 事件统计。
4. **没做强制弹窗提示和起播耗时日志**（方案 5.5）。实测没有出现弹窗，选择器无法核实；起播时间开关前后没有差别。设置说明里写明了遇到无法播放时可以关闭。
5. **主世界函数单独成文件**（方案 4.2）。`adblock-main-world.ts` 不 import 任何东西、不写 DOM 类型名，测试可以直接 import 它，在 `node:vm` 里执行源码，确认它不依赖外部变量。

## 3. 验证结果

### 3.1 静态检查

- `pnpm typecheck`：通过（tsc + vue-tsc）。
- `pnpm test`：90 个用例全部通过（新增 `adblock.spec.ts` 6 个、`adblock-main-world.spec.ts` 11 个，`settings.spec.ts` 1 个）。
- `pnpm build:vite` 后检查 `app/preload/player.cjs`：`adblockMainWorld` 函数体原样保留，没有打包器注入的 helper。

### 3.2 真实应用

`pnpm build:vite` 后用 `drive-player-page` 的 `scenario-adblock.mjs` 跑（单窗口，1200×800，未登录，代理出口 `gl=US`）。加 guard 之后跑了 3 轮，三个实例同时运行：

| 轮次 | 视频 | 结果 | 起播时间 |
| --- | --- | --- | --- |
| 开关打开 A | 默认 8 个 + 1 次站内跳转 | 全部通过：`ad-showing` 0 次，播放器数据里没有广告字段，正片全部起播，L3 没有命中 | 中位数 2.2s，最长 10.5s |
| 开关打开 B | 另外 8 个 + 1 次站内跳转 | 全部通过 | 中位数 5.4s，最长 11.4s |
| 开关关闭（对照） | 默认 8 个 | 页面里没有 hook 和样式；**8 个视频都没有排广告**：数据里只有 `adBreakHeartbeatParams`，没有 `adPlacements` / `playerAds`，`ad-showing` 0 次 | 中位数 5.6s，最长 11.7s |

设置开关：截图确认"通用 → 广告 → 屏蔽广告"默认打开；真实点击关闭后，`config.json` 写入 `adBlock: false`，日志 `[adblock] network off`，主页面和播放页重新加载后 `JSON.parse` 是原生函数，播放页按原进度重新打开（`…&t=10s`），设置 modal 重新打开到"通用"，开关显示为关闭。

结论和限制：

- **这几轮证明了 hook 能装上、不破坏播放，没有证明能拦住一条真实的前贴片广告**。对照组同样的会话里 YouTube 根本没有排广告（未登录、这个出口地区），开关打开时实际删掉的只有 `adBreakHeartbeatParams`。要验证拦截效果，需要换一个会排广告的会话再跑（导入 Cookie 的已登录数据目录，或别的地区的出口），见 `SKILL.md` 的"广告场景的坑"。
- **起播时间开关前后没有差别**：两组都在 1.5 ~ 12s 之间，慢的那几次在两组里都有，是代理网络的波动，不是假缓冲。
- **guard 修复的证据**：加 guard 之前，同样三个实例同时跑时，开关打开的一轮 8 个视频全部不起播（单独跑时能起播）；加 guard 之后同时跑的 3 轮都起播。问题是间歇出现的，3 轮通过说明修复有效，但样本不大。
- 首页、搜索的广告卡片：这些会话里没有出现广告卡片，L2 的选择器只确认了样式已注入（探针元素被隐藏），没有在真实广告位上确认。
- L4 在这几轮里没有拦到请求：页面没有发 `/pagead/`、`/api/stats/ads` 这类请求（没有广告就没有展示上报）。`static.doubleclick.net/instream/ad_status.js` 每个视频都请求一次，按设计放行。
- Windows、Linux 未测。
