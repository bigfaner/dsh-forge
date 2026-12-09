// @dsh-forge/plugin-dep-watcher bundle 配置（plugin-required-dependency-failure 2-watch-core）。
// 纯 host 包：单入口 src/index.ts → dist/index.js（emitDeclarationOnly tsc 只出类型面，
// JS 权威 = 本 bundle 产物）。@dsh-forge/lib-*（lib-diag → lib-api）内联进 dist；
// cordis peer 单例外置（由宿主注入，禁内联）；官方 cordis-plugin-loader 仅 type-only
// augmentation 引入，构建期已擦除，不在 external 面。
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const pkgDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')

export default {
  id: '@dsh-forge/plugin-dep-watcher',
  host: {
    entries: [resolve(pkgDir, 'src/index.ts')],
    external: ['@deepseek-ai/cordis'],
    outdir: 'dist',
    keep: [resolve(pkgDir, 'dist/index.js')],
  },
}
