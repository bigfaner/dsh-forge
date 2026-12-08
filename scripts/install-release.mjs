// forge 安装器（run-once）：把发布树 bundle 目录以 file: 装法装进 dsh profile，并校验五件成员可解析。
// 为什么需要它：成员是 forge 的 file:./members/<pkg> 依赖——只有 file: 装法会把成员物化进
// profile；裸目录被 pnpm 记成 link:（link 目标的依赖不安装），tgz 内的 file: 依赖按安装方
// 根目录解析而失败。本脚本固定走 file:，并清掉 link: 装法遗留的联接（联接残留会让后续
// remove/add 失效或指回旧目录）。
// 用法：node scripts/install-release.mjs [--version <版本>] [--bundle <bundle 目录>]
//       [--profile <名称>] [--dsh <dsh 可执行>] [--dry-run]
//   bundle 目录缺省 = release/forge-bundle/<版本>/bundle（版本取 --version，否则取最高语义化版本）
//   profile 缺省 desktop，落点 $DSH_HOME/profiles/<名称>（DSH_HOME 缺省 ~/.dsh）
// 装完须重启 dsh 才生效。
// @ts-check
import { spawnSync } from 'node:child_process'
import {
  existsSync,
  lstatSync,
  readFileSync,
  readdirSync,
  rmdirSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { createRequire } from 'node:module'
import { join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO_ROOT = resolve(fileURLToPath(import.meta.url), '..', '..')
const FORGE_NAME = '@dsh-forge/forge'
const MEMBERS = ['expert-squad', 'knowledge', 'project', 'spec', 'task-loop']

/** 读 JSON 文件；缺席返回 null（损坏照常抛错） */
function readJsonOrNull(file) {
  if (!existsSync(file)) return null
  return JSON.parse(readFileSync(file, 'utf8'))
}

/** 语义化版本比较（仅 x.y.z 数字段；不可解析者排最后） */
function compareVersion(a, b) {
  const pa = /^(\d+)\.(\d+)\.(\d+)$/.exec(a)
  const pb = /^(\d+)\.(\d+)\.(\d+)$/.exec(b)
  if (pa === null || pb === null)
    return pa === null ? (pb === null ? 0 : 1) : -1
  for (let i = 1; i <= 3; i++) {
    if (Number(pa[i]) !== Number(pb[i])) return Number(pa[i]) - Number(pb[i])
  }
  return 0
}

/** 缺省 bundle 目录：release/forge-bundle 下最高版本目录内的 bundle */
function latestBundleDir(releaseRoot) {
  if (!existsSync(releaseRoot))
    throw new Error(
      `发布树缺席：${releaseRoot}——先执行 node scripts/package-release.mjs`,
    )
  const versions = readdirSync(releaseRoot, { withFileTypes: true })
    .filter(
      (e) =>
        e.isDirectory() &&
        existsSync(join(releaseRoot, e.name, 'bundle', 'package.json')),
    )
    .map((e) => e.name)
    .sort(compareVersion)
  const latest = versions.at(-1)
  if (latest === undefined)
    throw new Error(`发布树下没有带 bundle/ 的版本目录：${releaseRoot}`)
  return join(releaseRoot, latest, 'bundle')
}

/** file: 装法的目录比对键：相对形态按 profile 根解析，分隔符与大小写（win32）归一 */
function fileSpecDirKey(raw, profileDir) {
  const dir = resolve(profileDir, raw.replaceAll('/', sep))
  const key = process.platform === 'win32' ? dir.toLowerCase() : dir
  return key.endsWith(sep) ? key.slice(0, -1) : key
}

/** 解析 CLI 旗标（--name value 形态；未知旗标抛错） */
function parseArgs(argv) {
  const known = new Set(['--version', '--bundle', '--profile', '--dsh'])
  const flags = {
    version: undefined,
    bundle: undefined,
    profile: undefined,
    dsh: undefined,
    dryRun: false,
  }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--dry-run') {
      flags.dryRun = true
      continue
    }
    if (!known.has(arg)) throw new Error(`未知参数：${arg}`)
    const value = argv[i + 1]
    if (value === undefined || value.startsWith('--'))
      throw new Error(`${arg} 缺少取值`)
    flags[arg.slice(2)] = value
    i++
  }
  return flags
}

/** 跑 dsh 子进程（输出透传）；非零退出即抛错并带上退出码。
 * dsh 入口是 .js/.mjs/.cjs 文件时经当前 node 执行——否则 shell 包装会按文件关联打开它，
 * 什么都没装却返回 0（装后校验兜底）。 */
function runDsh(dsh, args, platform) {
  const script = /\.(?:js|mjs|cjs)$/i.test(dsh)
  const r = spawnSync(
    script ? process.execPath : dsh,
    script ? [dsh, ...args] : args,
    {
      stdio: 'inherit',
      windowsHide: true,
      shell: platform === 'win32' && !script, // shell-spawn-exempt: Windows 上 dsh 经 .cmd 垫片分发，须 shell 包装（windowsHide 隐藏窗口）
    },
  )
  if (r.error !== undefined) throw r.error
  if (r.status !== 0)
    throw new Error(
      `dsh ${args.join(' ')} 失败（exit ${r.status}）——诊断见 profile 下 .plugin-manager/logs`,
    )
}

function main(argv) {
  const flags = parseArgs(argv)
  const dry = flags.dryRun
  const log = (message) => console.log(`[install-release] ${message}`)

  // ① 定位 bundle 目录并核对是 forge 发布物
  const bundleDir = resolve(
    flags.bundle !== undefined
      ? flags.bundle
      : flags.version !== undefined
        ? join(REPO_ROOT, 'release', 'forge-bundle', flags.version, 'bundle')
        : latestBundleDir(join(REPO_ROOT, 'release', 'forge-bundle')),
  )
  const bundlePkg = readJsonOrNull(join(bundleDir, 'package.json'))
  if (bundlePkg?.name !== FORGE_NAME)
    throw new Error(
      `不是 forge 发布物目录（package.json name 不符或缺席）：${bundleDir}`,
    )
  if (!existsSync(join(bundleDir, 'cordis.patch.yml')))
    throw new Error(`bundle 目录缺 cordis.patch.yml：${bundleDir}`)
  log(`bundle 目录：${bundleDir}（${bundlePkg.version}）`)

  // ② 定位 profile（须已初始化——首次由 dsh 启动或 plugin 命令按模板创建）
  const profileName = flags.profile ?? 'desktop'
  const dshHome = process.env.DSH_HOME || join(homedir(), '.dsh')
  const profileDir = join(dshHome, 'profiles', profileName)
  const profileManifestPath = join(profileDir, 'package.json')
  if (readJsonOrNull(profileManifestPath) === null)
    throw new Error(`profile 未初始化：${profileDir}——先启动一次 dsh 再装`)
  log(`profile：${profileDir}`)

  // ③ 已装形态判定：已是 file: 装法且指向本 bundle 目录则不重装，只做校验（⑥ 之后的校验
  //    同一函数）；file: 但指向别的目录（上一版发布树）= 升级，照常走卸载重装——只看
  //    前缀会把旧版当「已装」，--version 换版静默不生效。
  const spec = `file:${bundleDir.replaceAll(sep, '/')}`
  const bundleDirKey = fileSpecDirKey(bundleDir, profileDir)
  const installed =
    readJsonOrNull(profileManifestPath)?.dependencies?.[FORGE_NAME]
  const verify = () => {
    const after =
      readJsonOrNull(profileManifestPath)?.dependencies?.[FORGE_NAME]
    if (typeof after !== 'string' || !after.startsWith('file:'))
      throw new Error(`依赖行不是 file: 形态：${String(after)}`)
    const profileRequire = createRequire(profileManifestPath)
    const missing = MEMBERS.filter((member) => {
      try {
        profileRequire.resolve(`@dsh-forge/${member}/package.json`)
        return false
      } catch {
        return true
      }
    })
    if (missing.length > 0)
      throw new Error(
        `成员不可解析：${missing.join('、')}——profile 侧 pnpm 未物化成员，请保留完整输出反馈`,
      )
    log(`校验通过：${FORGE_NAME} 为 file: 装法，五件成员均可解析`)
  }
  if (typeof installed === 'string' && installed.startsWith('file:')) {
    if (
      fileSpecDirKey(installed.slice('file:'.length), profileDir) ===
      bundleDirKey
    ) {
      log(`已是本 bundle 目录的 file: 装法（${installed}），不重装，仅校验`)
      verify()
      return
    }
    log(`现装 ${installed} 指向别的发布目录（不是 ${bundleDir}）——按升级处理`)
  }
  const dsh = flags.dsh ?? 'dsh'
  if (dry) {
    log(
      `[dry-run] 将执行：dsh plugin --profile ${profileName} remove ${FORGE_NAME}（当前 ${installed ?? '未安装'}）`,
    )
    log(`[dry-run] 将执行：dsh plugin --profile ${profileName} add ${spec}`)
    return
  }

  // ④ 非 file: 装法（link: 等）先卸载——成员不会随 link 装法进 profile
  if (installed !== undefined) {
    log(`现装法 ${installed} 不是 file:，先卸载`)
    runDsh(
      dsh,
      ['plugin', '--profile', profileName, 'remove', FORGE_NAME],
      process.platform,
    )
  }

  // ⑤ 清 link: 装法遗留的联接：pnpm remove 可能留下指回源目录的 junction/符号链接
  const forgeEntry = join(profileDir, 'node_modules', ...FORGE_NAME.split('/'))
  if (existsSync(forgeEntry)) {
    const stat = lstatSync(forgeEntry)
    if (stat.isSymbolicLink()) {
      rmdirSync(forgeEntry) // 非递归：只摘链接本身，不触达链接目标
      log('已清除遗留的 forge 联接')
    } else if (!stat.isDirectory()) {
      throw new Error(`profile 下 ${forgeEntry} 不是目录，请手工检查`)
    }
  }

  // ⑥ file: 装法安装
  log(`安装：dsh plugin --profile ${profileName} add ${spec}`)
  runDsh(
    dsh,
    ['plugin', '--profile', profileName, 'add', spec],
    process.platform,
  )

  // ⑦ 校验
  verify()
  log('请重启 dsh 生效')
}

try {
  main(process.argv.slice(2))
} catch (error) {
  console.error(
    `[install-release] ${error instanceof Error ? error.message : String(error)}`,
  )
  process.exitCode = 1
}
