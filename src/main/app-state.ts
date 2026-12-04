/** 进程级状态，避免模块间循环引用 */
export const appState = {
  /** before-quit 之后为 true：窗口的 close 拦截全部放开 */
  quitting: false,
}
