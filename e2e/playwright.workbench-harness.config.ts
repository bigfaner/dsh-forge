// workbench-harness 独立 Playwright 配置（fixture 模式：秒级快门，不挂 FORGE_COMBO_E2E=1 环境门，
// 不混入 bundle 串行组）。webServer 起 tests/workbench-harness 的 vite 独立壳（run-once，随批次启停）。
// testMatch 严格限定 tests/workbench-harness——其它任何配置入口不会把 harness 套件拉进并行分派。
import { defineConfig } from '@playwright/test'
import { applyE2eTmpRedirect } from './global-setup.js'

applyE2eTmpRedirect()

export default defineConfig({
  testDir: '../tests/workbench-harness',
  testMatch: /tests[\\/]workbench-harness[\\/].+\.spec\.ts$/,
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  outputDir: './test-results-workbench-harness',
  use: { trace: 'retain-on-failure', baseURL: 'http://127.0.0.1:4199' },
  webServer: {
    command:
      'node ../node_modules/vite/bin/vite.js ../tests/workbench-harness --config ../tests/workbench-harness/vite.config.ts',
    url: 'http://127.0.0.1:4199/',
    reuseExistingServer: false,
    timeout: 60_000,
  },
})
