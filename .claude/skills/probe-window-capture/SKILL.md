---
name: probe-window-capture
description: 用仓库锁定的 Electron 和本地色块窗口检查 capturePage 是否包含 WebContentsView、隐藏后取到新帧的条件、位图尺寸及透明 WebGL2 画布。适合排查窗口转场的漏层、旧帧、黑底或跨平台差异。
---

# 检查窗口截图与透明画布

在有图形桌面且已安装项目依赖的环境中，从仓库根目录运行。

```bash
node .claude/skills/probe-window-capture/run.cjs
```

脚本用独立的临时用户目录启动 Electron，短暂显示不接收鼠标的 320×200 色块窗口。无需构建客户端、登录或连接 YouTube。只截脚本自己的页面，不读取桌面，退出时删除临时目录。

## 怎样读结果

1. 红色主页面上叠蓝色子视图。先确认 `children` 从 0 变成 1，`child` 和 `base` 中心像素不同。看 `BrowserWindow` 和 `webContents` 两行的判定。`base only` 表示截图漏掉子视图。需要按实际层级分别采集，或跳过有子视图的窗口。
2. 隐藏窗口，把红底改成绿底。对比 `matches new frame` 的两项。第一项是直接用 `stayHidden: true` 截图，第二项是关闭后台节流、`invalidate()` 并等两次 rAF 后再截。以重新显示时的绿色为基准。若 `two frames` 为 false，等待已超时，不能把第二项当作正常握手结果。
3. 对照 `visible after capture` 和 `visibilityState`。原生窗口仍隐藏时，临时关闭节流可能已经让页面认为自己可见。把依赖页面可见性的逻辑单独回归。
4. `webgl2` 为 null 时没有拿到上下文。否则查看透明窗口显示前后的角落及中心，正常时角落全零、中心与红色基准相同，`overlay focused` 为 false。确认 `moveAbove` 是否抛错，以及源窗口隐藏后 `overlay visible after hiding source` 是否为 true。系统合成后的层级、闪帧、原生边框及点击穿透仍要在真机观察。
5. 对照显示器 `scale`、截图 `scaleFactor`、`size` 和 PNG 头中的 `width / height`。截图可能已经按物理像素给出，重复乘屏幕倍率会读错行。原始字节按同机色块对比，避免假定各平台的通道顺序。

退出码 0 表示完成采样。跨版本或跨平台跑时，保留 `environment` 和上面的判定一起比较。这个独立实验不包含应用启动参数、业务页面和 Three.js，不能替代转场端到端验收。
