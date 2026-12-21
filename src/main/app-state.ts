/** 进程级状态，避免模块间循环引用 */
export const appState = {
  /** before-quit 之后为 true：窗口的 close 拦截全部放开 */
  quitting: false,
  /** 老板键隐藏了窗口（specs/2026-12-15-boss-key.md）：页面据此暂停播放，播放页、主页面重新加载后也按它下发 */
  hiddenByBossKey: false,
}
