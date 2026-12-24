#!/usr/bin/env node
// 全量 lint 链的单进程编排：各步由 node 直接拉起 node 入口（不经 cmd 壳与 .cmd 垫片，子进程带
// windowsHide）——`pnpm lint` 只剩脚本壳自身一层。单项脚本（lint:ox、lint:types …）保留供定向调用。
// 步骤顺序与逐项口径不变：git-head → ox → fmt → imports → shell-spawn → weak-assertions → tool-schema → expert-archives →
// package-json → comment-density → comment-task-id → type-escape → long-function → selftest → platform →
// baseline → types → test-types。git-head 排首位：HEAD 游离时其后的门全部不可信
// （游离 worktree 上的提交不属于任何分支）。
// fmt（prettier --check）范围由步骤内显式 glob 限定为 ts、tsx、mjs、css 四类扩展名；
// prettier 的 overrides 只按文件类型改配置、不限定检查面，范围由这里与 .prettierignore 共同确定。
// `--test-types-only` 只执行测试类型步骤（复用 TEST_TYPE_PROJECTS 清单与下方同一执行循环）。
// 全程日志落盘（事后回溯不必重跑）：`.forge/tmp/lint-all/lint-all-<时间戳>.log`，每步先写步骤头再写
// 合并输出，控制台照常同步显示；结束行（通过与否）打印日志绝对路径。只保留最近 20 份。
// 互斥：全程持有 lint 链锁（lints/lint-chain-lock.mjs），与单独运行的 lint-selftest 互斥——后者把负样例
// 种在真实工作树，并发时本链会扫到样例而假红（bugs ae6f9b0a / d215d295 / 207c69b2）。
// 子步骤带 LINT_CHAIN_LOCK_HELD=1（锁由本进程持有），不重复取锁。
import { spawnSync } from 'node:child_process'
import {
  appendFileSync,
  mkdirSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { acquireChainLock } from './lint-chain-lock.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const node = process.execPath

// 取锁失败（被并发的 lint 链占用超时）即抛错退出：不与并发链抢写真实工作树
const releaseChainLock = acquireChainLock(ROOT, 'lint-all')
process.on('exit', releaseChainLock)

const LOG_DIR = join(ROOT, '.forge', 'tmp', 'lint-all')
const LOG_KEEP = 20

function createLogFile() {
  mkdirSync(LOG_DIR, { recursive: true })
  const stamp = new Date()
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d+Z$/, '')
    .replace('T', '-')
  const file = join(LOG_DIR, `lint-all-${stamp}-${process.pid}.log`)
  writeFileSync(
    file,
    `# node lints/lint-all.mjs${process.argv.slice(2).join(' ') ? ` ${process.argv.slice(2).join(' ')}` : ''}\n# cwd: ${process.cwd()}\n# started: ${new Date().toISOString()}\n`,
  )
  return file
}

function pruneOldLogs(current) {
  let names
  try {
    names = readdirSync(LOG_DIR)
      .filter((name) => name.startsWith('lint-all-'))
      .sort()
  } catch {
    return
  }
  for (const name of names.slice(0, Math.max(0, names.length - LOG_KEEP))) {
    if (join(LOG_DIR, name) === current) continue
    try {
      rmSync(join(LOG_DIR, name), { force: true })
    } catch {
      // 旧日志清理失败不影响质量门
    }
  }
}

/** lib/* 与 apps/* 的测试类型工程（tsc -p）——与 lint:test-types 逐项口径一致 */
const TEST_TYPE_PROJECTS = [
  'lib/util/tsconfig.test.json',
  'lib/diag/tsconfig.test.json',
  'lib/path/tsconfig.test.json',
  'lib/git/tsconfig.test.json',
  'lib/api/tsconfig.test.json',
  'lib/session-log/tsconfig.test.json',
  'plugins/knowledge/tsconfig.test.json',
  'plugins/expert-squad/tsconfig.test.json',
  'plugins/forge/tsconfig.test.json',
  'plugins/task-loop/tsconfig.test.json',
  'plugins/spec/tsconfig.tests.json',
  'plugins/project/tsconfig.tests.json',
  'plugins/project/tsconfig.client.tests.json',
  'tests/tsconfig.json',
]

const STEPS_ALL = [
  { name: 'lint:git-head', args: [join(ROOT, 'lints/lint-git-head.mjs')] },
  {
    name: 'lint:ox',
    args: [
      join(ROOT, 'node_modules/oxlint/bin/oxlint'),
      '-c',
      'oxlint.config.ts',
      '.',
    ],
  },
  {
    name: 'lint:fmt',
    args: [
      join(ROOT, 'node_modules/prettier/bin/prettier.cjs'),
      '--check',
      '**/*.ts',
      '**/*.tsx',
      '**/*.mjs',
      '**/*.css',
    ],
  },
  { name: 'lint:imports', args: [join(ROOT, 'lints/lint-imports.mjs')] },
  {
    name: 'lint:optional-service-access',
    args: [join(ROOT, 'lints/lint-optional-service-access.mjs')],
  },
  {
    name: 'lint:shell-spawn',
    args: [join(ROOT, 'lints/lint-shell-spawn.mjs')],
  },
  {
    name: 'lint:weak-assertions',
    args: [join(ROOT, 'lints/lint-weak-assertions.mjs')],
  },
  {
    name: 'lint:tool-schema',
    args: [join(ROOT, 'lints/lint-tool-schema.mjs')],
  },
  {
    name: 'lint:expert-archives',
    args: [join(ROOT, 'lints/lint-expert-archives.mjs')],
  },
  {
    name: 'lint:package-json',
    args: [join(ROOT, 'lints/lint-package-json.mjs')],
  },
  {
    name: 'lint:comment-density',
    args: [join(ROOT, 'lints/lint-comment-density.mjs')],
  },
  {
    name: 'lint:comment-task-id',
    args: [join(ROOT, 'lints/lint-comment-task-id.mjs')],
  },
  {
    name: 'lint:type-escape',
    args: [join(ROOT, 'lints/lint-type-escape.mjs')],
  },
  {
    name: 'lint:long-function',
    args: [join(ROOT, 'lints/lint-long-function.mjs')],
  },
  { name: 'lint:selftest', args: [join(ROOT, 'lints/lint-selftest.mjs')] },
  {
    name: 'lint:platform',
    args: [join(ROOT, 'lints/lint-platform.mjs')],
  },
  {
    name: 'lint:baseline',
    args: [join(ROOT, 'lints/lint-baseline.mjs')],
  },
  {
    name: 'lint:types',
    args: [join(ROOT, 'node_modules/typescript/bin/tsc'), '-b'],
  },
  ...TEST_TYPE_PROJECTS.map((project) => ({
    name: `lint:test-types ${project}`,
    args: [join(ROOT, 'node_modules/typescript/bin/tsc'), '-p', project],
  })),
]

const testTypesOnly = process.argv.includes('--test-types-only')
const STEPS = testTypesOnly
  ? STEPS_ALL.filter((step) => step.name.startsWith('lint:test-types'))
  : STEPS_ALL

const LOG_FILE = createLogFile()
pruneOldLogs(LOG_FILE)

let failed = 0
for (const step of STEPS) {
  const header = `\n[lint-all] ${step.name}`
  if (process.env.LINT_ALL_QUIET !== '1') console.log(header)
  // 输出经管道捕获：先落盘再原样转给控制台（顺序 = 先 stdout 后 stderr；合并口径与落盘一致）
  const result = spawnSync(node, step.args, {
    cwd: ROOT,
    env: { ...process.env, LINT_CHAIN_LOCK_HELD: '1' },
    stdio: ['inherit', 'pipe', 'pipe'],
    windowsHide: true,
    maxBuffer: 256 * 1024 * 1024,
  })
  const out = result.stdout ?? Buffer.alloc(0)
  const err = result.stderr ?? Buffer.alloc(0)
  const failedStep = result.error !== undefined || result.status !== 0
  appendFileSync(
    LOG_FILE,
    `${header}${failedStep ? '  ← 失败' : ''}\n${out.toString('utf8')}${err.toString('utf8')}\n`,
  )
  if (out.length > 0) process.stdout.write(out)
  if (err.length > 0) process.stderr.write(err)
  if (result.error !== undefined) {
    const line = `[lint-all] ${step.name} 无法启动：${String(result.error)}`
    console.error(line)
    appendFileSync(LOG_FILE, `${line}\n`)
    failed++
    continue
  }
  if (result.status !== 0) failed++
}
const tail = `\n[lint-all] ${failed > 0 ? `${failed} 步失败` : '全部通过'}（日志：${LOG_FILE}）`
appendFileSync(LOG_FILE, `# finished: ${new Date().toISOString()}\n${tail}\n`)
if (failed > 0) {
  console.error(tail)
  process.exit(1)
}
console.log(tail)
