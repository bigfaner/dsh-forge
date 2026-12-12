// @dsh-forge/quote-reference bundle 配置 —— 原 scripts/bundle-client.mjs 收敛（共享脚本 = 根 scripts/plugin-bundle.mjs）。
import { resolve } from 'node:path'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const pkgDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const PLATFORM_MODULES = [
  'react',
  'react/jsx-runtime',
  'react-dom',
  'react-dom/client',
  '@deepseek-ai/dsh-client-ui-primitives',
]

export default {
  id: '@dsh-forge/quote-reference',
  client: {
    entries: [resolve(pkgDir, 'dist/client/index.js')],
    external: PLATFORM_MODULES,
    banner: `window.__ModuleLoader__.load({ id: ${JSON.stringify('@dsh-forge/quote-reference')}, factory: (require) => {\nvar module = { exports: {} }; var exports = module.exports;`,
  },
}
