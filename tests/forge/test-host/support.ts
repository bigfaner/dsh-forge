// 真机共享支撑（test-host-toolchain 任务 7——host-positive / host-negative 两真机文件共用）。
//
// 被测物 = scripts/test-host.mjs 的 CLI 公开面（up / down / status——黑盒，经 node 子进程
// 驱动，进程内零拦截）。本文件只承载：
// - 真机总门判定（vitest --mode test-host——不引入 cross-env，GATE_NOTE 裁决）；
// - preflightCommitCharge 跑批前置预检（移植 tests/forge/bundle/support.ts 判例配方）；
// - CLI 驱动（run-once node 子进程）+ 末行 JSON 解析 + 安装账（TEST_HOST_DSH_BIN 缝挂
//   转发代理，逐条记 argv 与 DSH_HOME——进程外协议级观察面）；
// - 失败取证落盘（.forge/tmp/test-host/forensics/，AGENTS §1.8 tmp 豁免子树）；
// - 有界等待 / 联接注入 / dsh 输出桩（未装载档 / 常驻档）等变异配方积木。
// 本任务只落脚本不执行真机（任务 8、9 执行）；缺省 vitest 跑批整文件 skip 留痕。
import { spawn, spawnSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  realDeps,
  resolveDshBin,
  resolveInstalledPkgDir,
  scanForeignJunctions,
} from '../../../scripts/test-host.mjs'

export {
  realDeps,
  resolveDshBin,
  resolveInstalledPkgDir,
  scanForeignJunctions,
  tmpdir,
}

// ── 路径锚 ──────────────────────────────────────────────────────────────────
/** 检出根（tests/forge/test-host/ 上溯三级） */
export const WORKTREE_ROOT = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..',
)
/** 被测 CLI 脚本 */
export const TEST_HOST_SCRIPT = join(WORKTREE_ROOT, 'scripts', 'test-host.mjs')
/** worktree 级测试宿主目录（AGENTS §1.8——.forge/tmp/test-host/ 豁免用完即清） */
export const TEST_HOST_DIR = join(WORKTREE_ROOT, '.forge', 'tmp', 'test-host')
export const STATE_FILE = join(TEST_HOST_DIR, 'state.json')
export const HOME_DIR = join(TEST_HOST_DIR, 'home')
export const PROFILE_DIR = join(HOME_DIR, 'profiles', 'web')
export const OUT_ROOT = join(TEST_HOST_DIR, 'out')
export const FORENSICS_DIR = join(TEST_HOST_DIR, 'forensics')
const STUBS_DIR = join(TEST_HOST_DIR, 'stubs')

/** 六包清单（scripts/test-host.mjs SIX_PKGS 同 literal 契约——漂移即红） */
export const SIX_PKGS = [
  '@dsh-forge/forge',
  '@dsh-forge/project',
  '@dsh-forge/spec',
  '@dsh-forge/task-loop',
  '@dsh-forge/expert-squad',
  '@dsh-forge/knowledge',
] as const
/** instance JSON 行形态（scripts/test-host.mjs InstanceInfo 同构） */
export interface InstanceInfo {
  url: string
  port: number
  pid: number
  logFile: string
  isolatedHome: string
  outDir: string
  contentHash: string
  versions: Record<string, { packed: string; loaded: string }>
  startedAt: string
}

/** vitest mode 门面（import.meta.env 未纳入类型面——窄化读取） */
const viteMode = (): string | undefined =>
  (import.meta as { env?: { MODE?: string } }).env?.MODE

// ── 真机总门（vitest --mode test-host——缺省整文件 skip 留痕） ────────────────
export const REAL_MACHINE = viteMode() === 'test-host'

// ── commit charge 跑批前置预检（bundle/support.ts 判例配方移植） ─────────────
const COMMIT_CHARGE_LIMIT_RATIO = 0.9

/** commit charge ≥90% 即拒跑（环境级耗尽症状随机落进程，防误判为测试回归） */
export function preflightCommitCharge(): void {
  if (process.platform !== 'win32') return
  const res = spawnSync(
    'powershell',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      '$os = Get-CimInstance Win32_OperatingSystem; "$($os.TotalVirtualMemorySize) $($os.FreeVirtualMemory)"',
    ],
    { encoding: 'utf8', windowsHide: true, timeout: 30_000 },
  )
  const nums = (res.stdout ?? '')
    .trim()
    .split(/\s+/)
    .map(Number)
    .filter((n) => Number.isFinite(n) && n > 0)
  if (res.status !== 0 || nums.length < 2) {
    throw new Error(
      `commit charge 预检失败（无法读取，exit=${String(res.status)}）——按 docs/conventions/windows-commit-exhaustion.md 手工核查后再跑批`,
    )
  }
  const ratio = (nums[0]! - nums[1]!) / nums[0]!
  if (ratio >= COMMIT_CHARGE_LIMIT_RATIO) {
    throw new Error(
      `commit charge ${Math.round(ratio * 100)}% ≥ ${Math.round(COMMIT_CHARGE_LIMIT_RATIO * 100)}%——环境级资源耗尽风险，拒跑（先清理孤儿 --watch 子进程，见 windows-commit-exhaustion 判例）`,
    )
  }
}

// ── CLI 驱动 + 安装账代理（TEST_HOST_DSH_BIN 官方缝——进程外转发观察面） ───────
/** 安装账一行（代理逐命令记录） */
export interface ArgvLine {
  argv: string[]
  dshHome: string | null
}
export interface CliResult {
  code: number
  stdout: string
  stderr: string
  /** 本次 CLI 运行期间经代理的 dsh 调用账（argv 序；未走代理的桩调用不在此列） */
  argvLog: ArgvLine[]
}

const PROXY_MJS = `import { spawnSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
const realBin = process.env.TEST_HOST_PROXY_REAL_BIN
const log = process.env.TEST_HOST_PROXY_LOG
const argv = process.argv.slice(2)
if (log) appendFileSync(log, JSON.stringify({ argv, dshHome: process.env.DSH_HOME ?? null }) + '\\n')
const r = spawnSync(realBin, argv, { stdio: 'inherit', shell: process.platform === 'win32', windowsHide: true })
process.exit(r.status ?? 1)
`

let proxyShim: string | null = null
let realDshBin = ''

/** 装配 dsh 转发代理（幂等单次）：shim.cmd → node proxy.mjs（记账后原样转发真实 dsh） */
function ensureProxy(): string {
  if (proxyShim !== null) return proxyShim
  realDshBin = resolveDshBin({
    fs: realDeps.fs,
    env: process.env,
    platform: process.platform,
  })
  mkdirSync(STUBS_DIR, { recursive: true })
  const mjs = join(STUBS_DIR, 'dsh-proxy.mjs')
  writeFileSync(mjs, PROXY_MJS, 'utf8')
  const cmd = join(STUBS_DIR, 'dsh-proxy.cmd')
  writeFileSync(cmd, `@echo off\r\nnode "%~dp0dsh-proxy.mjs" %*\r\n`, 'utf8')
  proxyShim = cmd
  return cmd
}

function cliEnv(opts: { env?: Record<string, string> }): {
  env: Record<string, string>
  argvLogPath: string
} {
  mkdirSync(FORENSICS_DIR, { recursive: true })
  const argvLogPath = join(
    FORENSICS_DIR,
    `argv-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jsonl`,
  )
  const shim = ensureProxy()
  const env = {
    ...process.env,
    TEST_HOST_DSH_BIN: shim,
    TEST_HOST_PROXY_REAL_BIN: realDshBin,
    TEST_HOST_PROXY_LOG: argvLogPath,
    ...opts.env,
  } as Record<string, string>
  return { env, argvLogPath }
}

function readArgvLog(argvLogPath: string): ArgvLine[] {
  try {
    return existsSync(argvLogPath)
      ? readFileSync(argvLogPath, 'utf8')
          .split('\n')
          .filter((l) => l.trim() !== '')
          .map((l) => JSON.parse(l) as ArgvLine)
      : []
  } catch {
    return [] // 账文件残缺不阻断主断言面
  }
}

/**
 * 驱动被测 CLI（run-once node 子进程，黑盒——stdout/stderr/退出码）。
 * 缺省经 TEST_HOST_DSH_BIN 挂转发代理记安装账；opts.env 可整体覆盖（dsh 输出桩用例）。
 */
export function runCli(
  args: readonly string[],
  opts: { env?: Record<string, string>; timeoutMs?: number } = {},
): CliResult {
  const { env, argvLogPath } = cliEnv(opts)
  const res = spawnSync(process.execPath, [TEST_HOST_SCRIPT, ...args], {
    encoding: 'utf8',
    windowsHide: true,
    env,
    maxBuffer: 64 * 1024 * 1024,
    timeout: opts.timeoutMs ?? 15 * 60_000,
  })
  return {
    code: res.status ?? 1,
    stdout: res.stdout ?? '',
    stderr: res.stderr ?? '',
    argvLog: readArgvLog(argvLogPath),
  }
}

/** runCli 异步形态（并发 up 用例——两 CLI 进程真并发，锁配方串行化由被测物承载） */
export function runCliAsync(
  args: readonly string[],
  opts: { env?: Record<string, string> } = {},
): Promise<CliResult> {
  const { env, argvLogPath } = cliEnv(opts)
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(process.execPath, [TEST_HOST_SCRIPT, ...args], {
      env,
      windowsHide: true,
    })
    let stdout = ''
    let stderr = ''
    child.stdout?.on('data', (c: Buffer) => {
      stdout += String(c)
    })
    child.stderr?.on('data', (c: Buffer) => {
      stderr += String(c)
    })
    child.once('error', rejectPromise)
    child.once('exit', (code) => {
      resolvePromise({
        code: code ?? 1,
        stdout,
        stderr,
        argvLog: readArgvLog(argvLogPath),
      })
    })
  })
}

/** 末行一行 JSON 解析（末行不可解析即抛，携带 stdout 尾部取证） */
export function parseLastJson(
  stdout: string,
  ctx: string,
): InstanceInfo | { running: boolean } {
  const lines = stdout.split(/\r?\n/).filter((l) => l.trim() !== '')
  const last = lines.at(-1) ?? ''
  try {
    return JSON.parse(last) as InstanceInfo | { running: boolean }
  } catch {
    throw new Error(
      `${ctx}：末行不是一行 JSON（末行=${last.slice(-300)}，stdout 尾部=${stdout.slice(-600)}）`,
    )
  }
}

export const isInstanceInfo = (
  v: InstanceInfo | { running: boolean },
): v is InstanceInfo =>
  typeof (v as InstanceInfo).pid === 'number' &&
  typeof (v as InstanceInfo).url === 'string'

// ── 取证落盘（失败路径统一指针） ────────────────────────────────────────────
/** 失败取证落盘（stdout+stderr 全文），返回指针路径供断言消息携带 */
export function writeForensics(
  name: string,
  stdout: string,
  stderr: string,
): string {
  mkdirSync(FORENSICS_DIR, { recursive: true })
  const file = join(
    FORENSICS_DIR,
    `${name}-${new Date().toISOString().replace(/[:.]/g, '-')}.log`,
  )
  writeFileSync(file, `# stdout\n${stdout}\n# stderr\n${stderr}\n`, 'utf8')
  return file
}

// ── 进程存活 / 有界等待 ────────────────────────────────────────────────────
export function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/** 有界等待 pid 消失（deadline 循环，超时抛——零无限等待） */
export async function waitPidGone(
  pid: number,
  timeoutMs = 30_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (!pidAlive(pid)) return
    await new Promise((r) => setTimeout(r, 500))
  }
  throw new Error(`进程 ${String(pid)} 在 ${String(timeoutMs)}ms 内未退出`)
}

/** 命令行含 substr 的 node 进程数（PowerShell Win32_Process 枚举——进程树残留复核面） */
export function countProcessesMatching(substr: string): number {
  const res = spawnSync(
    'powershell',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `(Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like '*${substr.replace(/'/g, "''")}*' }).Count`,
    ],
    { encoding: 'utf8', windowsHide: true, timeout: 30_000 },
  )
  const n = Number((res.stdout ?? '').trim())
  return Number.isFinite(n) ? n : -1
}

/** 有界等待条件满足（deadline 循环；超窗抛——零无限等待） */
export async function waitBounded(
  what: string,
  probe: () => boolean,
  timeoutMs = 30_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (probe()) return
    await new Promise((r) => setTimeout(r, 500))
  }
  throw new Error(`${what} 在 ${String(timeoutMs)}ms 内未满足`)
}

// ── 变异配方积木 ───────────────────────────────────────────────────────────
/** 建联接（目录 junction——落点在隔离 profile、目标在隔离 home 之外） */
export function createJunction(target: string, linkPath: string): void {
  symlinkSync(target, linkPath, 'junction')
}

/** 字节级备份 / 还原（负向变异「备份原字节 + 断言后写回」配方） */
export function backupFile(file: string): string {
  const bak = `${file}.bak-${Date.now()}`
  copyFileSync(file, bak)
  return bak
}
export function restoreFile(bak: string, file: string): void {
  copyFileSync(bak, file)
  rmSync(bak, { force: true })
}

/** 目录挂起（隔离 home 暂离盘面——rename 原子，还原零成本） */
export function suspendDir(dir: string): string {
  const suspended = `${dir}.suspended-${Date.now()}`
  renameSync(dir, suspended)
  return suspended
}

// ── dsh 输出桩（§4.4 进程外协议级替身——TEST_HOST_DSH_BIN 官方缝） ────────────
/** 「未装载」档：吐一行含「未装载」条目后退出。返回 TEST_HOST_DSH_BIN 取值（.cmd 垫片） */
export function writeUnloadedStub(): string {
  mkdirSync(STUBS_DIR, { recursive: true })
  const mjs = join(STUBS_DIR, 'stub-unloaded.mjs')
  writeFileSync(
    mjs,
    `console.log('未装载条目: stub @dsh-forge/manifest-missing')\nprocess.exit(0)\n`,
    'utf8',
  )
  const cmd = join(STUBS_DIR, 'stub-unloaded.cmd')
  writeFileSync(
    cmd,
    `@echo off\r\nnode "%~dp0stub-unloaded.mjs" %*\r\n`,
    'utf8',
  )
  return cmd
}

const RESIDENT_BODY = `setInterval(() => {}, 1 << 30)\n`

/** 常驻桩脚本与垫片（零上线行档 / 身份桩共用本体——常驻不吐上线行） */
export function writeResidentStub(): { cmd: string; mjs: string } {
  mkdirSync(STUBS_DIR, { recursive: true })
  const mjs = join(STUBS_DIR, 'stub-resident.mjs')
  writeFileSync(mjs, RESIDENT_BODY, 'utf8')
  const cmd = join(STUBS_DIR, 'stub-resident.cmd')
  writeFileSync(
    cmd,
    `@echo off\r\nnode "%~dp0stub-resident.mjs" %*\r\n`,
    'utf8',
  )
  return { cmd, mjs }
}

/**
 * 拉起身份桩（真实常驻进程——cmdline 含 dsh 字样与 --port <port>，verifyIdentity 可过）。
 * argv 显式携带 'dsh-stub' 与 --port 保证命令行含 'dsh' 与端口字样（身份核销判据）。
 */
export function spawnIdentityStub(port: number): number {
  const { mjs } = writeResidentStub()
  const child = spawn(
    process.execPath,
    [mjs, 'dsh-stub', '--port', String(port)],
    { windowsHide: true, stdio: 'ignore' },
  )
  if (child.pid === undefined) throw new Error('身份桩拉起失败（无 pid）')
  return child.pid
}

/** 树杀（taskkill /T /F，Windows；POSIX SIGKILL） */
export function killTree(pid: number): void {
  if (process.platform === 'win32') {
    spawn('taskkill', ['/PID', String(pid), '/T', '/F'], {
      stdio: 'ignore',
      windowsHide: true,
    })
  } else {
    try {
      process.kill(pid, 'SIGKILL')
    } catch {
      // 已退出——幂等
    }
  }
}

// ── 快照（源 home / release 盘面前后一致判定） ─────────────────────────────
export interface TreeSnapshot {
  entries: Map<string, number>
}

/** 递归清单 + mtime 快照（rel → mtimeMs） */
export function snapshotTree(dir: string): TreeSnapshot {
  const entries = new Map<string, number>()
  const walk = (rel: string): void => {
    const abs = rel === '' ? dir : join(dir, rel)
    const st = statSync(abs)
    if (st.isDirectory()) {
      for (const name of readdirSync(abs))
        walk(rel === '' ? name : `${rel}/${name}`)
    } else {
      entries.set(rel.split('\\').join('/'), st.mtimeMs)
    }
  }
  if (existsSync(dir)) walk('')
  return { entries }
}

/** 前后快照逐项一致判定：返回差异清单（空数组 = 前后一致） */
export function treeDiff(before: TreeSnapshot, after: TreeSnapshot): string[] {
  const diff: string[] = []
  for (const [rel, mtime] of before.entries) {
    const now = after.entries.get(rel)
    if (now === undefined) diff.push(`缺席: ${rel}`)
    else if (now !== mtime) diff.push(`mtime 变动: ${rel}`)
  }
  for (const rel of after.entries.keys()) {
    if (!before.entries.has(rel)) diff.push(`新增: ${rel}`)
  }
  return diff
}

/** 空树快照（release/ 缺席形态） */
export const emptySnapshot = (): TreeSnapshot => ({ entries: new Map() })

// ── 源 home 快照（二-15——三块采集面，替代全树快照） ─────────────────────────
/** forge 数据库主文件（源 home 内相对 POSIX 路径；盘面实锚 forge/db/forge/forge.db） */
export const FORGE_DB_MAIN_REL = 'forge/db/forge/forge.db'

/** forge 数据库旁车后缀（二-15 明文不计——快照采集面天然不含，列存作口径自证） */
export const FORGE_DB_SIDECAR_SUFFIXES = [
  'forge.db-wal',
  'forge.db-shm',
  'forge.db-journal',
] as const

/** 源 home 三块采集面快照（二-15 判据的比对载体） */
export interface SourceHomeSnapshot {
  /** 块一：源 profiles/web 递归清单 + mtime（rel POSIX → mtimeMs） */
  profileEntries: Map<string, number>
  /** 块二：forge 数据库主文件 mtime（缺席 = null） */
  forgeDbMtimeMs: number | null
  /** 块三：源 home 顶层目录名字集（排序后） */
  topLevelDirs: string[]
}

/** 采集源 home 三块：profiles/web 递归清单+mtime、forge.db 主文件 mtime（旁车不计）、顶层目录清单 */
export function snapshotSourceHome(home: string): SourceHomeSnapshot {
  const profileDir = join(home, 'profiles', 'web')
  const dbPath = join(home, ...FORGE_DB_MAIN_REL.split('/'))
  return {
    profileEntries: existsSync(profileDir)
      ? snapshotTree(profileDir).entries
      : new Map(),
    forgeDbMtimeMs: existsSync(dbPath) ? statSync(dbPath).mtimeMs : null,
    topLevelDirs: existsSync(home)
      ? readdirSync(home, { withFileTypes: true })
          .filter((e) => e.isDirectory())
          .map((e) => e.name)
          .sort()
      : [],
  }
}

/** 源 home 三块前后比对：范围内差异逐条报（范围外路径不在快照内，天然不报） */
export function sourceHomeDiff(
  before: SourceHomeSnapshot,
  after: SourceHomeSnapshot,
): string[] {
  const diff: string[] = []
  for (const [rel, mtime] of before.profileEntries) {
    const now = after.profileEntries.get(rel)
    if (now === undefined) diff.push(`缺席: profiles/web/${rel}`)
    else if (now !== mtime) diff.push(`mtime 变动: profiles/web/${rel}`)
  }
  for (const rel of after.profileEntries.keys()) {
    if (!before.profileEntries.has(rel)) diff.push(`新增: profiles/web/${rel}`)
  }
  if (before.forgeDbMtimeMs !== after.forgeDbMtimeMs)
    diff.push(`forge 数据库主文件 mtime 变动: ${FORGE_DB_MAIN_REL}`)
  for (const name of before.topLevelDirs) {
    if (!after.topLevelDirs.includes(name)) diff.push(`顶层目录缺席: ${name}`)
  }
  for (const name of after.topLevelDirs) {
    if (!before.topLevelDirs.includes(name)) diff.push(`顶层目录新增: ${name}`)
  }
  return diff
}

/** 源 home 解析（TEST_HOST_SOURCE_HOME > DSH_HOME > ~/.dsh——与产品同序，测试侧只读面） */
export function resolveTestSourceHome(): string | null {
  const candidates = [
    process.env.TEST_HOST_SOURCE_HOME,
    process.env.DSH_HOME,
    join(process.env.USERPROFILE ?? process.env.HOME ?? '', '.dsh'),
  ]
  for (const home of candidates) {
    if (
      typeof home === 'string' &&
      home !== '' &&
      existsSync(join(home, 'profiles', 'web'))
    )
      return home
  }
  return null
}
