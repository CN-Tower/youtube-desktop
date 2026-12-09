import Store from 'electron-store'
import type { Rectangle } from 'electron'

export interface SavedBounds extends Rectangle {
  maximized?: boolean
}

export interface StoreShape {
  settings: unknown
  windowState: {
    main?: SavedBounds
    player?: SavedBounds
    browser?: SavedBounds
    mini?: SavedBounds
    playerWasMini?: boolean
  }
  /** 最近一次页面（YouTube）的主题，窗口创建时用它设置底色和本地启动页（docs 11.3） */
  theme?: 'dark' | 'light'
  /** 随机生成的设备 ID，只在本地用于增量更新的分桶和黑白名单（src/main/update） */
  deviceId?: string
  /** 上次运行的版本，判断是否刚完成增量更新、主页面提示"版本已更新到 vx"（src/main/update） */
  lastVersion?: string
}

let store: Store<StoreShape> | null = null

/**
 * 不使用 electron-store 的 schema：schema 校验失败时构造函数直接抛错，应用起不来。
 * 改为读出后由 normalizeSettings 逐字段校验、非法值回退默认（docs 11.1）。
 * JSON 本身损坏时 clearInvalidConfig 会清空重建。
 */
export function getStore(): Store<StoreShape> {
  if (!store) {
    store = new Store<StoreShape>({
      name: 'config',
      clearInvalidConfig: true,
      defaults: { settings: {}, windowState: {} },
    })
  }
  return store
}
