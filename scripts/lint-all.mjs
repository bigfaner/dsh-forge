#!/usr/bin/env node
// 全量 lint 链的单进程编排：八步由 node 直接拉起 node 入口（不经 cmd 壳与 .cmd 垫片，子进程带
// windowsHide）——`pnpm lint` 只剩脚本壳自身一层。单项脚本（lint:ox、lint:types …）保留供定向调用。
// 步骤顺序与逐项口径不变：ox → imports → tokens → shell-spawn → tool-schema → selftest → types → test-types。
// `--test-types-only` 只执行测试类型步骤（复用 TEST_TYPE_PROJECTS 清单与下方同一执行循环）。
import { spawnSync } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const node = process.execPath

/** lib/* 与 apps/* 的测试类型工程（tsc -p）——与 lint:test-types 逐项口径一致 */
const TEST_TYPE_PROJECTS = [
  'lib/util/tsconfig.test.json',
  'lib/diag/tsconfig.test.json',
  'lib/path/tsconfig.test.json',
  'lib/git/tsconfig.test.json',
  'lib/api/tsconfig.test.json',
  'lib/session-log/tsconfig.test.json',
  'packages/core/tsconfig.test.json',
  'plugins/knowledge/tsconfig.test.json',
  'plugins/expert-squad/tsconfig.test.json',
  'plugins/forge/tsconfig.test.json',
  'plugins/task-loop/tsconfig.test.json',
  'apps/host/tsconfig.test.json',
  'apps/web/tsconfig.test.json',
  'apps/mobile/tsconfig.json',
  'apps/mobile/tsconfig.test.json',
  'tests/tsconfig.json',
]

const STEPS_ALL = [
  { name: 'lint:ox', args: [join(ROOT, 'node_modules/oxlint/bin/oxlint'), '-c', 'oxlint.config.ts', '.'] },
  { name: 'lint:imports', args: [join(ROOT, 'lints/lint-imports.mjs')] },
  { name: 'lint:tokens', args: [join(ROOT, 'lints/lint-tokens.mjs')] },
  { name: 'lint:shell-spawn', args: [join(ROOT, 'lints/lint-shell-spawn.mjs')] },
  { name: 'lint:tool-schema', args: [join(ROOT, 'lints/lint-tool-schema.mjs')] },
  { name: 'lint:selftest', args: [join(ROOT, 'lints/lint-selftest.mjs')] },
  { name: 'lint:types', args: [join(ROOT, 'node_modules/typescript/bin/tsc'), '-b'] },
  ...TEST_TYPE_PROJECTS.map((project) => ({
    name: `lint:test-types ${project}`,
    args: [join(ROOT, 'node_modules/typescript/bin/tsc'), '-p', project],
  })),
]

const testTypesOnly = process.argv.includes('--test-types-only')
const STEPS = testTypesOnly
  ? STEPS_ALL.filter((step) => step.name.startsWith('lint:test-types'))
  : STEPS_ALL

let failed = 0
for (const step of STEPS) {
  if (process.env.LINT_ALL_QUIET !== '1') console.log(`\n[lint-all] ${step.name}`)
  const result = spawnSync(node, step.args, { cwd: ROOT, stdio: 'inherit', windowsHide: true })
  if (result.error !== undefined) {
    console.error(`[lint-all] ${step.name} 无法启动：${String(result.error)}`)
    failed++
    continue
  }
  if (result.status !== 0) failed++
}
if (failed > 0) {
  console.error(`\n[lint-all] ${failed} 步失败`)
  process.exit(1)
}
console.log('\n[lint-all] 全部通过')
