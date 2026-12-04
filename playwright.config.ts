import { defineConfig } from '@playwright/test'

/**
 * 目前只有纯函数的单元测试（URL 分类、设置校验），不启动 Electron。
 * docs 14.1 的固定页面用例、线上冒烟用例还没有写。
 */
export default defineConfig({
  testDir: './tests',
  reporter: 'list',
})
