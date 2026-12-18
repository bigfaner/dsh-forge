#!/usr/bin/env node
// 版本 bump 唯一正道（写入面规范——bug 家族 eaea8cea：文本替换重写清单多字节截断
// 六度复发，禁一切非 JSON 往返写法）。用法：
//   node scripts/bump-version.mjs <package.json 路径或包目录> <新版本> [--release <发版理由>]
// 行为：JSON.parse 往返改写（UTF-8 无 BOM）→ 写后即刻机检（lint-package-json）→ 失败
// 非零退出。bump 后请跑 tests/contract/pin-19-package-json-encoding.test.ts 复核全仓。
//
// 发版守卫：dsh agent shell 环境（harness 注入 DSH_SESSION_ID / DSH_SHELL——实测任务
// 循环 worker 的命令 shell 恒携带，普通终端无）下拒绝 bump，除非显式授权——环境变量
// FORGE_RELEASE_BUMP=1 且同时给 --release <发版理由>。发版授权由发版卡经主会话下发；
// 正常人在仓外普通终端手工 bump 不受影响。
// 自测：node scripts/bump-version.mjs --selftest（守卫判定正负样例仓内自证）。
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expectValidPackageJson } from '../lints/lint-package-json.mjs'

/** dsh agent shell 判据（harness 注入面——DSH_SESSION_ID 非空即在场） */
export function inDshAgentShell(env) {
  return env.DSH_SESSION_ID !== undefined && env.DSH_SESSION_ID !== ''
}

/**
 * 发版守卫判定（纯函数——CLI 与 --selftest 共用单源）。
 * 返回 null = 放行；否则返回拒绝理由（可读文本）。
 */
export function guardDecision({
  inDshShell,
  releaseAuthorized,
  releaseReason,
}) {
  if (!inDshShell) return null
  if (!releaseAuthorized) {
    return (
      '发版守卫：当前处于 dsh agent shell 环境（DSH_SESSION_ID 在场），任务循环 worker ' +
      '不得擅自 bump 版本。发版须由发版卡显式授权：设环境变量 FORGE_RELEASE_BUMP=1 ' +
      '并同时传 --release "<发版理由>"。正常人在仓外普通终端手工 bump 不受本守卫影响。'
    )
  }
  if (releaseReason === undefined || releaseReason.trim() === '') {
    return '发版守卫：FORGE_RELEASE_BUMP=1 已授权，但缺 --release <发版理由>——授权必须同时给出可读理由。'
  }
  return null
}

/** 解析 --release <理由> / --release=<理由>；其余位置参数按序为 target、version。 */
export function parseArgs(argv) {
  const positional = []
  let releaseReason
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--release') {
      releaseReason = argv[i + 1]
      i++
    } else if (arg.startsWith('--release=')) {
      releaseReason = arg.slice('--release='.length)
    } else {
      positional.push(arg)
    }
  }
  return { positional, releaseReason }
}

function selftest() {
  const assert = (label, actual, expected) => {
    if (actual !== expected) {
      console.error(`[selftest] FAIL ${label}`)
      process.exit(1)
    }
    console.log(`[selftest] ok ${label}`)
  }
  const worker = {
    inDshShell: true,
    releaseAuthorized: false,
    releaseReason: undefined,
  }
  const workerAuthorized = {
    inDshShell: true,
    releaseAuthorized: true,
    releaseReason: '回退版本到批前+1 minor',
  }
  const workerNoReason = {
    inDshShell: true,
    releaseAuthorized: true,
    releaseReason: '  ',
  }
  const plainShell = {
    inDshShell: false,
    releaseAuthorized: false,
    releaseReason: undefined,
  }
  assert('worker 无授权 → 拒绝', guardDecision(worker) !== null, true)
  assert('worker 授权带理由 → 放行', guardDecision(workerAuthorized), null)
  assert(
    'worker 授权缺理由 → 拒绝',
    guardDecision(workerNoReason) !== null,
    true,
  )
  assert('普通终端无授权 → 放行', guardDecision(plainShell), null)
  assert(
    'dsh shell 判据：DSH_SESSION_ID 在场',
    inDshAgentShell({ DSH_SESSION_ID: 'abc' }),
    true,
  )
  assert(
    'dsh shell 判据：空值不算在场',
    inDshAgentShell({ DSH_SESSION_ID: '' }),
    false,
  )
  assert('dsh shell 判据：缺席', inDshAgentShell({}), false)
  console.log('[selftest] 全部通过')
}

const argv = process.argv.slice(2)
if (argv[0] === '--selftest') {
  selftest()
  process.exit(0)
}

const env = process.env
const { positional, releaseReason } = parseArgs(argv)
const [targetArg, versionArg] = positional
const rejection = guardDecision({
  inDshShell: inDshAgentShell(env),
  releaseAuthorized: env.FORGE_RELEASE_BUMP === '1',
  releaseReason,
})
if (rejection !== null) {
  console.error(rejection)
  process.exit(3)
}
if (targetArg === undefined || versionArg === undefined) {
  console.error(
    '用法: node scripts/bump-version.mjs <package.json 路径或包目录> <新版本> [--release <发版理由>]',
  )
  process.exit(2)
}
if (!/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(versionArg)) {
  console.error(`非法 semver: ${versionArg}`)
  process.exit(2)
}
const target = resolve(dirname(fileURLToPath(import.meta.url)), '..', targetArg)
const pkgPath = target.endsWith('package.json')
  ? target
  : `${target}/package.json`

const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) // 语法先验：坏清单进不来
const previous = pkg.version
pkg.version = versionArg
writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8') // 无 BOM UTF-8

try {
  expectValidPackageJson(pkgPath)
} catch (err) {
  console.error(
    `[bump] 写后机检失败（清单已损坏，请从 git 父提交回写）: ${err.message}`,
  )
  process.exit(1)
}
console.log(
  `[bump] ${pkg.name ?? pkgPath}: ${previous} -> ${versionArg}（写后机检通过）`,
)
