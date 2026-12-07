// @ts-check
// 测试宿主工具链（scripts/test-host.mjs）——积木层：内容哈希、源 home / dsh 入口解析。
// 规则见 .forge/specs/test-host-toolchain/design/architecture.md §5：
// - 包集合 = scripts/package-release.mjs discoverPackages 的六包（forge 壳在前、五件
//   随 forge dependencies 相对 file: 序）；
// - 每包参与哈希 = dist/ 子树全部文件 + package.json +（dsh.bundle.patch 声明路径，
//   六包仅 forge 一份 cordis.patch.yml）；
// - 不含 manifest.json / generatedAt——manifest.json 在参与清单之外，哈希对重复出包稳定；
// - 归一化：相对路径 POSIX 形态、文件内容按原始字节 sha256（零文本归一）、聚合记录
//   = 逐行 `sha256:<rel>:<file-hash>`（按相对路径字典序）后整体 sha256。
// 外部依赖经 deps 参数对象注入（fs / createHash），积木函数体内零 process.* 直取；
// up/down/status 状态机与其它积木函数按 architecture.md 后续块逐步落位于本文件。
import {
  execFile as nodeExecFile,
  spawn as nodeSpawn,
  spawnSync as nodeSpawnSync,
} from 'node:child_process'
import { createHash as nodeCreateHash } from 'node:crypto'
import * as nodeFs from 'node:fs'
import { homedir as nodeHomedir } from 'node:os'
import * as nodeNet from 'node:net'
import { createRequire } from 'node:module'
import {
  basename,
  delimiter,
  dirname,
  join,
  relative,
  resolve as resolvePath,
  sep,
} from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  assembleRelease as assembleReleaseReal,
  discoverPackages,
} from './package-release.mjs'

/** 壳进程可执行名集合（fix-7——启动链中的包装壳只穿透不匹配，其子代继续探查） */
const SHELL_PROC_TOKENS = new Set([
  'cmd.exe', // platform-exempt: 顶层进程名名单常量，唯一消费点 resolveHostPid 内有 win32 平台门控
  'conhost.exe', // platform-exempt: 同上
  'powershell.exe', // platform-exempt: 同上
  'pwsh.exe', // platform-exempt: 同上
])

/** 进程行壳判定键：优先枚举名，缺席时自命令行首 token 取 basename
 * @param {{ name: string, commandLine: string }} proc 进程快照行
 * @returns {string} 小写可执行名
 */
function shellTokenOf(proc) {
  if (proc.name !== '') return basename(proc.name).toLowerCase() // platform-exempt: 进程可执行名归一，非路径比较
  const m = proc.commandLine.startsWith('"')
    ? /^"([^"]+)"/.exec(proc.commandLine)
    : /^(\S+)/.exec(proc.commandLine)
  return basename(m?.[1] ?? '').toLowerCase() // platform-exempt: 进程可执行名归一，非路径比较
}

/**
 * Win32 直系子进程快照：`Get-CimInstance Win32_Process -Filter "ParentProcessId=<pid>"`
 * 以 JSON 回读（命令行可含任意分隔符，不用文本列切分）。命令行缺席（权限/已退）记空串。
 *
 * @param {typeof nodeSpawnSync} spawnSync 注入同步子进程通道
 * @param {number} pid 父进程号
 * @returns {{ pid: number, name: string, commandLine: string }[]}
 */
function childProcessesWin32(spawnSync, pid) {
  const res = spawnSync(
    'powershell', // platform-exempt: 本函数体仅在 deps.childProcesses 装配的 win32 三元 a 支中被调用，静态不可见
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `Get-CimInstance Win32_Process -Filter "ParentProcessId=${String(pid)}" | Select-Object ProcessId,Name,CommandLine | ConvertTo-Json -Compress`, // platform-exempt: 仅经 win32 三元进入（同上）
    ],
    { encoding: 'utf8', windowsHide: true, timeout: 30_000 },
  )
  if (res.status !== 0) return []
  try {
    const parsed = /** @type {any} */ (JSON.parse(String(res.stdout ?? '[]')))
    const rows = Array.isArray(parsed) ? parsed : [parsed]
    return rows
      .filter(
        (r) =>
          r !== null &&
          typeof r === 'object' &&
          Number.isFinite(Number(r.ProcessId)),
      )
      .map((r) => ({
        pid: Number(r.ProcessId),
        name: String(r.Name ?? ''),
        commandLine: String(r.CommandLine ?? ''),
      }))
  } catch {
    return []
  }
}

/**
 * POSIX 直系子进程快照：`ps -o pid= --ppid <pid>` 取子 pid，逐个 `ps -p <pid> -o command=`
 * 回读命令行（name 面缺省为空串，壳判定走命令行首 token）。
 *
 * @param {typeof nodeSpawnSync} spawnSync 注入同步子进程通道
 * @param {number} pid 父进程号
 * @returns {{ pid: number, name: string, commandLine: string }[]}
 */
function childProcessesPosix(spawnSync, pid) {
  const res = spawnSync('ps', ['-o', 'pid=', '--ppid', String(pid)], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 30_000,
  })
  if (res.status !== 0) return []
  const pids = String(res.stdout ?? '')
    .split(/\s+/)
    .map(Number)
    .filter((n) => Number.isFinite(n) && n > 0)
  return pids.map((childPid) => {
    const cmd = spawnSync('ps', ['-p', String(childPid), '-o', 'command='], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 30_000,
    })
    return {
      pid: childPid,
      name: '',
      commandLine: cmd.status === 0 ? String(cmd.stdout ?? '').trim() : '',
    }
  })
}

/**
 * 编排层 / 新增积木的注入依赖（architecture.md §2——CLI 入口组装一次，测试侧注入替身）。
 *
 * @typedef {Object} HostDeps
 * @property {typeof nodeFs} fs fs 命名空间读面
 * @property {typeof nodeCreateHash} createHash sha256 聚合
 * @property {typeof nodeSpawn} spawn 子进程启动（launchDshWeb / killProcessTree）
 * @property {typeof nodeSpawnSync} spawnSync 同步子进程（身份核销命令行读取）
 * @property {Record<string, string | undefined>} env 环境变量读面
 * @property {() => number} now 时钟（毫秒）——锁 deadline、校验窗 deadline
 * @property {(ms: number) => Promise<void>} sleep 有界等待轮询节拍
 * @property {(pid: number) => boolean} pidAlive 进程存活探针
 * @property {(pid: number) => { pid: number, name: string, commandLine: string }[]} childProcesses 直系子进程快照（fix-7——长命宿主后代解析）
 * @property {number} pid 本进程号（锁 token 组成）
 * @property {NodeJS.Platform} platform 运行平台
 * @property {typeof nodeHomedir} homedir 用户目录读面
 * @property {typeof nodeNet} net 空闲端口取号（pickFreePort——net.createServer 注入缝）
 * @property {typeof nodeExecFile} execFile run-once CLI 执行通道
 * @property {typeof import('./package-release.mjs').assembleRelease} assembleRelease 出包（up S1——可注入替身以测「构建后哈希」序）
 */

/**
 * @param {typeof nodeFs} fs 注入 fs 依赖
 * @param {string} baseDir 基目录
 * @param {string} [rel] 递归携带的相对前缀
 * @returns {string[]}
 */
function listFilesRelPosix(fs, baseDir, rel = '') {
  const out = []
  for (const name of fs.readdirSync(join(baseDir, rel), {
    withFileTypes: true,
  })) {
    const child = rel === '' ? name.name : `${rel}/${name.name}`
    if (name.isDirectory()) out.push(...listFilesRelPosix(fs, baseDir, child))
    else out.push(child)
  }
  return out
}

/** absPath 相对 baseDir 的 POSIX 形态相对路径
 * @param {string} baseDir 基目录
 * @param {string} absPath 绝对路径
 */
function posixRel(baseDir, absPath) {
  return relative(baseDir, absPath).split(sep).join('/')
}

/**
 * 逐包参与哈希的文件清单：`{ rel, hash }`（rel = 包内 POSIX 相对路径，已按字典序排列）。
 * 参与面 = dist/ 子树 + package.json +（声明时）dsh.bundle.patch 文件；不含 manifest.json。
 *
 * @param {{ fs: typeof nodeFs, createHash: typeof nodeCreateHash }} deps 注入依赖
 * @param {string} pkgDir 包目录
 * @returns {{ rel: string, hash: string }[]}
 */
function collectPackageFileHashes(deps, pkgDir) {
  const { fs, createHash } = deps
  const manifest = JSON.parse(
    fs.readFileSync(join(pkgDir, 'package.json'), 'utf8'),
  )
  const entries = []
  const distDir = join(pkgDir, 'dist')
  for (const rel of listFilesRelPosix(fs, distDir)) {
    entries.push({ rel: `dist/${rel}`, abs: join(distDir, rel) })
  }
  entries.push({ rel: 'package.json', abs: join(pkgDir, 'package.json') })
  const patchRel = manifest.dsh?.bundle?.patch
  if (typeof patchRel === 'string') {
    const rel = patchRel.split(sep).join('/').replace(/^\.\//, '')
    entries.push({ rel, abs: join(pkgDir, patchRel) })
  }
  return entries
    .map(({ rel, abs }) => ({
      rel,
      hash: createHash('sha256').update(fs.readFileSync(abs)).digest('hex'),
    }))
    .sort((a, b) => (a.rel < b.rel ? -1 : 1))
}

/**
 * 逐包内容哈希读面：dist/ 子树 + package.json +（声明时）dsh.bundle.patch 文件的聚合 sha256。
 * 出包侧与已装物侧共用同一函数（architecture.md §5.2——只换根目录，避免两套口径漂移）。
 *
 * @param {{ fs: typeof nodeFs, createHash: typeof nodeCreateHash }} deps 注入依赖
 * @param {string} pkgDir 包目录（出包目录或已装物目录）
 * @returns {string} 64 位 hex 聚合哈希
 */
export function packageContentHash(deps, pkgDir) {
  const { createHash } = deps
  const lines = collectPackageFileHashes(deps, pkgDir).map(
    ({ rel, hash }) => `sha256:${rel}:${hash}`,
  )
  return createHash('sha256').update(lines.join('\n')).digest('hex')
}

/**
 * 六包内容哈希：discoverPackages 包集合逐文件聚合（跨包文件带包相对路径前缀互不碰撞，
 * 全局按路径字典序），返回聚合哈希与逐包清单。
 *
 * @param {{ fs: typeof nodeFs, createHash: typeof nodeCreateHash }} deps 注入依赖
 * @param {string} repoRoot 仓根（检出根）
 * @returns {{ hash: string, packages: { name: string, dir: string, hash: string }[] }}
 */
export function computeContentHash(deps, repoRoot) {
  const { createHash } = deps
  const packages = []
  const lines = []
  for (const pkg of discoverPackages(repoRoot)) {
    packages.push({
      name: pkg.name,
      dir: pkg.sourceDir,
      hash: packageContentHash(deps, pkg.sourceDir),
    })
    for (const { rel, hash } of collectPackageFileHashes(deps, pkg.sourceDir)) {
      lines.push(
        `sha256:${posixRel(repoRoot, join(pkg.sourceDir, rel))}:${hash}`,
      )
    }
  }
  lines.sort()
  return {
    hash: createHash('sha256').update(lines.join('\n')).digest('hex'),
    packages,
  }
}

/**
 * 源 home 解析：`TEST_HOST_SOURCE_HOME` > `$DSH_HOME` > `~/.dsh` 逐级验 `profiles/web`
 * 在场——未置位或 web profile 缺席的级跳过并记录原因，三级皆不可用即抛错并逐级说明。
 *
 * @param {{ fs: typeof nodeFs, env: Record<string, string | undefined>, homedir: typeof nodeHomedir }} deps 注入依赖
 * @returns {string} 源 home 绝对路径
 */
export function resolveSourceHome(deps) {
  const { fs, env, homedir } = deps
  const candidates = [
    { label: 'TEST_HOST_SOURCE_HOME', home: env.TEST_HOST_SOURCE_HOME },
    { label: 'DSH_HOME', home: env.DSH_HOME },
    { label: '~/.dsh', home: join(homedir(), '.dsh') },
  ]
  const misses = []
  for (const { label, home } of candidates) {
    if (typeof home !== 'string' || home === '') {
      misses.push(`${label}: 未置位`)
      continue
    }
    if (!fs.existsSync(home)) {
      misses.push(`${label} (${home}): 目录缺席`)
      continue
    }
    if (!fs.existsSync(join(home, 'profiles', 'web'))) {
      misses.push(`${label} (${home}): profiles/web 缺席`)
      continue
    }
    return home
  }
  throw new Error(
    `源 home 解析失败——TEST_HOST_SOURCE_HOME > DSH_HOME > ~/.dsh 三级皆无可用 web profile：\n` +
      misses.map((m) => `  - ${m}`).join('\n'),
  )
}

/** PATH 目录清单（按平台分隔符切分，缺失/空段剔除）
 * @param {Record<string, string | undefined>} env 环境面
 * @param {NodeJS.Platform} platform 运行平台
 * @returns {string[]}
 */
function pathDirs(env, platform) {
  return typeof env.PATH === 'string'
    ? env.PATH.split(platform === 'win32' ? ';' : delimiter).filter(
        (dir) => dir !== '',
      )
    : []
}

/** PATH 上查找 name 的首个可执行命中（win32 按 PATHEXT 垫片解析），未命中返回 null
 * @param {{ fs: { existsSync: (path: string) => boolean }, env: Record<string, string | undefined>, platform: NodeJS.Platform }} deps 注入依赖
 * @param {string} name 可执行名
 * @returns {string | null}
 */
function findOnPath(deps, name) {
  const { fs, env, platform } = deps
  const exts =
    platform === 'win32'
      ? (typeof env.PATHEXT === 'string' && env.PATHEXT !== ''
          ? env.PATHEXT
          : '.COM;.EXE;.BAT;.CMD'
        ).split(';')
      : ['']
  for (const dir of pathDirs(env, platform)) {
    for (const ext of exts) {
      const candidate = join(dir, name + ext)
      if (fs.existsSync(candidate)) return candidate
    }
  }
  return null
}

/**
 * dsh 入口解析：`TEST_HOST_DSH_BIN` 置位即取该值；否则取 PATH 上的 `dsh`
 * （Windows 按 PATHEXT 垫片解析，命中绝对路径）。PATH 全程未命中即抛错。
 *
 * @param {{ fs: typeof nodeFs, env: Record<string, string | undefined>, platform: NodeJS.Platform }} deps 注入依赖
 * @returns {string} dsh 可执行入口路径
 */
export function resolveDshBin(deps) {
  const override = deps.env.TEST_HOST_DSH_BIN
  if (typeof override === 'string' && override !== '') return override
  const hit = findOnPath(deps, 'dsh')
  if (hit === null) {
    throw new Error(
      `PATH 上未找到 dsh 可执行（platform=${deps.platform}）——可用 TEST_HOST_DSH_BIN 显式指定`,
    )
  }
  return hit
}

/** @type {HostDeps} */
const realDeps = {
  fs: nodeFs,
  createHash: nodeCreateHash,
  spawn: nodeSpawn,
  spawnSync: nodeSpawnSync,
  env: process.env,
  now: () => Date.now(),
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  pidAlive: (pid) => {
    try {
      process.kill(pid, 0)
      return true
    } catch {
      return false
    }
  },
  childProcesses: (pid) =>
    process.platform === 'win32'
      ? childProcessesWin32(nodeSpawnSync, pid)
      : childProcessesPosix(nodeSpawnSync, pid),
  pid: process.pid,
  platform: process.platform,
  homedir: nodeHomedir,
  net: nodeNet,
  execFile: nodeExecFile,
  assembleRelease: assembleReleaseReal,
}
export { realDeps }

// ── e2e 支撑层五类函数（仓内唯一实现站点——e2e/support/forge-combo.ts 与
// e2e/support/web-boot-auth.ts 原位转出消费本节；方向只能是 TS 引 mjs）──────────────
// 约束：本节零 @dsh-forge/lib-db 与 apps/host import；外部依赖（fs / env / execFile /
// platform）经 deps 首参注入，转出层以真实依赖包装保持既有签名。fs 依赖按最小
// 结构面声明（existsSync / readFileSync；path/encoding 取宽型以兼容 node fs 重载），
// 转出层只传所需面。

/** 六包 = forge + 五件闭包（版本比对缺省集合——与 forge-combo SIX_PKGS 同 literal 契约） */
const SIX_PKGS = [
  '@dsh-forge/forge',
  '@dsh-forge/project',
  '@dsh-forge/spec',
  '@dsh-forge/task-loop',
  '@dsh-forge/expert-squad',
  '@dsh-forge/knowledge',
]

/** 五件裸闭包（代际漂移探针集合） */
const BARE_BUNDLES = SIX_PKGS.slice(1)

/** boot stdout 中宿主上线行（dsh web URL + token）匹配形状 */
export const BOOT_URL_LINE =
  /dsh web: (https?:\/\/127\.0\.0\.1:(\d+)\/\?token=([A-Za-z0-9._~-]+))/gu

/**
 * CLI 子进程环境消毒：剥离宿主会话可能携带的 dsh profile 定向覆盖与解析面泄漏变量
 * （DSH_PROFILE / DSH_PROFILE_DIR / NODE_PATH / INIT_CWD / npm_config_registry /
 * ELECTRON_RUN_AS_NODE），隔离 home 单点由 DSH_HOME 承载；extraEnv 在消毒删除之后
 * 合并——显式注入对冲消毒语义（desktop 通道 packaged invocation 复注入）。
 *
 * @param {{ env: Record<string, string | undefined> }} deps 注入依赖
 * @param {string} dshHome 隔离 dsh home
 * @param {Record<string, string>} [extraEnv] 消毒后合并的显式覆盖
 * @returns {Record<string, string>} 消毒后的子进程 env
 */
export function sanitizedCliEnv(deps, dshHome, extraEnv = {}) {
  /** @type {Record<string, string | undefined>} */
  const env = { ...deps.env, DSH_HOME: dshHome }
  delete env.DSH_PROFILE
  delete env.DSH_PROFILE_DIR
  delete env.NODE_PATH
  delete env.INIT_CWD
  delete env.npm_config_registry
  delete env.ELECTRON_RUN_AS_NODE
  return Object.assign(env, extraEnv)
}

/**
 * CLI 子进程执行内核（runDsh / pnpm install 共用——同一消毒 env、垫片 shell 与
 * windowsHide 口径；cwd 可选，pnpm install 以隔离 profile 目录为工作目录）。
 *
 * @param {{ env: Record<string, string | undefined>, execFile: typeof nodeExecFile, platform: NodeJS.Platform }} deps 注入依赖（窄面——与 runDsh 转出层包装同构）
 * @param {string} bin CLI 可执行入口
 * @param {readonly string[]} args 参数
 * @param {string} dshHome 隔离 dsh home
 * @param {Record<string, string>} extraEnv 消毒后合并的显式覆盖
 * @param {string} [cwd] 工作目录（缺席 = 继承本进程）
 * @returns {Promise<{ code: number, stdout: string, stderr: string }>}
 */
async function runCliProc(deps, bin, args, dshHome, extraEnv = {}, cwd) {
  const env = sanitizedCliEnv(deps, dshHome, extraEnv)
  // callback 形态自包 Promise（bug 36064ba7，同族先例 bug 779422b0）：不用 promisify(execFile)——
  // windows-hide-console 预载（本仓与官方 desktop 同形）替换 execFile 后不透传
  // util.promisify.custom，promisify 结果退化为裸 stdout 字符串，{ stdout, stderr } 解构得 undefined。
  return new Promise((resolveRun) => {
    deps.execFile(
      bin,
      [...args],
      {
        env,
        cwd,
        encoding: 'utf8',
        windowsHide: true,
        maxBuffer: 16 * 1024 * 1024,
        shell: deps.platform === 'win32',
      },
      (err, stdout, stderr) => {
        // shell-spawn-exempt: Windows 上 dsh/pnpm 经 .cmd 垫片解析须 shell 包装（windowsHide 隐藏窗口）
        const text = /** @type {(value: unknown) => string} */ (value) =>
          typeof value === 'string'
            ? value
            : value === undefined || value === null
              ? ''
              : String(value)
        if (err === null || err === undefined) {
          resolveRun({ code: 0, stdout: text(stdout), stderr: text(stderr) })
          return
        }
        const e =
          /** @type {{ code?: unknown, stdout?: unknown, stderr?: unknown, message?: unknown }} */ (
            err
          )
        resolveRun({
          code: typeof e?.code === 'number' ? e.code : 1,
          stdout: text(e?.stdout ?? stdout),
          stderr: text(e?.stderr ?? stderr) || text(e?.message) || String(err),
        })
      },
    )
  })
}

/**
 * run-once CLI 执行（DSH_HOME 定向隔离 home；extraEnv 补充 desktop 通道 userData 面等；
 * 非零退出码捕获不抛——失败面断言用）。
 *
 * @param {{ env: Record<string, string | undefined>, execFile: typeof nodeExecFile, platform: NodeJS.Platform }} deps 注入依赖
 * @param {string} bin CLI 可执行入口
 * @param {readonly string[]} args 参数
 * @param {string} dshHome 隔离 dsh home
 * @param {Record<string, string>} [extraEnv] 消毒后合并的显式覆盖
 * @returns {Promise<{ code: number, stdout: string, stderr: string }>}
 */
export async function runDsh(deps, bin, args, dshHome, extraEnv = {}) {
  return runCliProc(deps, bin, args, dshHome, extraEnv)
}

/**
 * npm 通道 `file:` add 的安装物源目录（三态：FORGE_COMBO_NPM_SOURCE_DIR 闭包物化源
 * 优先 → FORGE_COMBO_RELEASE_TREE 发布树次优 → env.forgeDir 回落；前两态源 forge
 * 目录缺席即 fail-loud）。
 *
 * @param {{ fs: { existsSync: (path: string) => boolean } }} deps 注入依赖
 * @param {{ forgeDir: string, releaseTree?: string, npmSourceDir?: string }} env 隔离环境面
 * @returns {string} 安装源目录
 */
export function forgeInstallSource(deps, env) {
  if (env.npmSourceDir !== undefined && env.npmSourceDir !== '') {
    if (!deps.fs.existsSync(join(env.npmSourceDir, 'package.json'))) {
      throw new Error(
        `npm 通道闭包物化安装源 forge 目录缺席（${env.npmSourceDir}）——FORGE_COMBO_NPM_SOURCE_DIR 形漂移 fail-loud（bug 8c4b8e35）`,
      )
    }
    return env.npmSourceDir
  }
  if (env.releaseTree !== undefined && env.releaseTree !== '') {
    const releaseForge = join(env.releaseTree, 'forge')
    if (!deps.fs.existsSync(join(releaseForge, 'package.json'))) {
      throw new Error(
        `发布树 forge 目录缺席（${releaseForge}）——FORGE_COMBO_RELEASE_TREE 形漂移 fail-loud（fix-24）`,
      )
    }
    return releaseForge
  }
  return env.forgeDir
}

/** profile 侧 @dsh-forge 包条目目录
 * @param {string} nodeModules profile 侧 node_modules
 * @param {string} pkg 包名
 */
function installedPkgDirOf(nodeModules, pkg) {
  return join(nodeModules, '@dsh-forge', pkg.slice('@dsh-forge/'.length))
}

/** 读包目录 manifest version（缺席 '(缺)'）
 * @param {{ readFileSync: (path: any, options?: any) => any }} fs 注入 fs 依赖（宽型读面——narrow 夹具与 node fs 均可传入）
 * @param {string} dir 包目录
 */
function readVersionOf(fs, dir) {
  return (
    JSON.parse(fs.readFileSync(join(dir, 'package.json'), 'utf8')).version ??
    '(缺)'
  )
}

/**
 * 版本双校验：安装 manifest 版本 == 仓内源版本（不符调用侧即停取证）。pkgs 缺省六包，
 * 可选收窄（卸载段相位只校验残留件）。
 *
 * @param {{ fs: { readFileSync: (path: string, encoding?: string) => string }, pluginsRoot: string }} deps 注入依赖（pluginsRoot = 仓内源包根）
 * @param {string} nodeModules profile 侧 node_modules
 * @param {readonly string[]} [pkgs] 校验包集合
 * @returns {{ pkg: string, installed: string, source: string }[]}
 */
export function versionPairs(deps, nodeModules, pkgs) {
  return (pkgs ?? SIX_PKGS).map((pkg) => ({
    pkg,
    installed: readVersionOf(deps.fs, installedPkgDirOf(nodeModules, pkg)),
    source: readVersionOf(
      deps.fs,
      join(deps.pluginsRoot, pkg.slice('@dsh-forge/'.length)),
    ),
  }))
}

/**
 * 代际戳标记（服务面特有标记——bundle banner 构建期单点写入，随安装世代快照拷贝；
 * manifest 版本一致 ≠ 服务面 bundle 同代，服务面文件必须自证其代际）。
 *
 * @param {string} pkg 包名
 * @param {string} version 版本号
 * @returns {string} 代际标记行
 */
export function generationMarker(pkg, version) {
  return `@dsh-forge-generation:${pkg}@${version}`
}

/** 装载面入口读面：exports["./client"].default（manifest 声明的服务面 bundle 文件）
 * @param {{ existsSync: (path: string) => boolean, readFileSync: (path: string, encoding?: string) => string }} fs 注入 fs 依赖
 * @param {string} dir 包目录
 * @returns {string | undefined}
 */
function clientFaceRel(fs, dir) {
  const pkg = JSON.parse(fs.readFileSync(join(dir, 'package.json'), 'utf8'))
  const rel = pkg.exports?.['./client']?.default
  return typeof rel === 'string' && rel !== '' ? rel : undefined
}

/** 解析命中后自入口文件上溯定位包目录（package.json 所在层，至多五层）
 * @param {{ existsSync: (path: string) => boolean }} fs 注入 fs 依赖
 * @param {string} entry 入口文件绝对路径
 * @returns {string | undefined}
 */
function pkgDirFromEntry(fs, entry) {
  let dir = dirname(entry)
  for (let depth = 0; depth < 5; depth++) {
    if (fs.existsSync(join(dir, 'package.json'))) return dir
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  return undefined
}

/** 解析基下的包目录候选（解析基本身已名 node_modules 时不叠层）
 * @param {string} root 解析基
 * @param {string} pkg 包名
 * @returns {string[]}
 */
function pkgDirCandidates(root, pkg) {
  const segments = pkg.split('/')
  return basename(root) === 'node_modules'
    ? [join(root, ...segments)]
    : [join(root, 'node_modules', ...segments)]
}

/** ESM-only 解析回落：exports["."] 声明物（import/default 条件）存在性探针
 * @param {{ existsSync: (path: string) => boolean, readFileSync: (path: string, encoding?: string) => string }} fs 注入 fs 依赖
 * @param {string} root 解析基
 * @param {string} pkg 包名
 * @returns {string | undefined}
 */
function esmEntryPkgDir(fs, root, pkg) {
  for (const dir of pkgDirCandidates(root, pkg)) {
    const pkgFile = join(dir, 'package.json')
    if (!fs.existsSync(pkgFile)) continue
    const manifest = JSON.parse(fs.readFileSync(pkgFile, 'utf8'))
    const entry = manifest.exports?.['.']
    const rel =
      typeof entry === 'string'
        ? entry
        : typeof entry?.import === 'string'
          ? entry.import
          : typeof entry?.default === 'string'
            ? entry.default
            : undefined
    if (rel === undefined) continue
    const faceFile = join(dir, ...rel.replace(/^\.\//, '').split('/'))
    if (fs.existsSync(faceFile)) return dir
  }
  return undefined
}

/** 仓根 package.json 锚定的 require（CJS require.resolve 冷启动解析面） */
const anchorRequire = createRequire(
  join(import.meta.dirname, '..', 'package.json'),
)

/**
 * 冷启动解析读面：从解析基 roots 逐个以 Node 解析 <pkg> 入口，命中后上溯定位包目录
 * （package.json 所在层）。形态① CJS require.resolve；形态② ESM-only exports["."]
 * 声明物存在性探针（真实五件 types+import 双条件、无 require/default）。判据 = 装载
 * 行为面而非物化布局；全 roots 解析缺席 → undefined（调用侧 fail-loud）。
 *
 * @param {{ fs: { existsSync: (path: string) => boolean, readFileSync: (path: any, options?: any) => any } }} deps 注入依赖
 * @param {readonly string[]} resolutionRoots 解析基清单
 * @param {string} pkg 包名
 * @returns {string | undefined} 包目录
 */
export function resolveInstalledPkgDir(deps, resolutionRoots, pkg) {
  const { fs } = deps
  for (const root of resolutionRoots) {
    try {
      const entry = anchorRequire.resolve(pkg, { paths: [root] })
      const dir = pkgDirFromEntry(fs, entry)
      if (dir !== undefined) return dir
    } catch {
      // 该解析基解析缺席——下一解析基（不锁单一物化位置）
    }
  }
  for (const root of resolutionRoots) {
    const dir = esmEntryPkgDir(fs, root, pkg)
    if (dir !== undefined) return dir
  }
  return undefined
}

/** 代际探针解析基：profile 目录解析基 + forge 条目嵌套 node_modules 候选
 * @param {{ existsSync: (path: string) => boolean }} fs 注入 fs 依赖
 * @param {string} nodeModules profile 侧 node_modules
 * @returns {string[]}
 */
function generationResolutionRoots(fs, nodeModules) {
  const roots = [dirname(nodeModules)]
  const nested = join(nodeModules, '@dsh-forge', 'forge', 'node_modules')
  if (fs.existsSync(nested)) roots.push(nested)
  return roots
}

/**
 * 五件裸包代际漂移探针——安装/装载后逐件双校验，任一件代际陈旧即违例（调用侧
 * expect 违例清单 == [] 即 fail-loud）：① manifest 冷启动解析安装件版本 == 仓内源
 * 版本；② 服务面 exports["./client"] 指向物含现行代际标记。
 *
 * @param {{ fs: { existsSync: (path: string) => boolean, readFileSync: (path: string, encoding?: string) => string }, pluginsRoot: string }} deps 注入依赖（pluginsRoot = 仓内源包根缺省）
 * @param {string} nodeModules profile 侧 node_modules
 * @param {{ sourcePluginsRoot?: string }} [opts] 源包根覆盖（单测夹具注入隔离目录）
 * @returns {{ pkg: string, kind: 'manifest' | 'service-face', detail: string }[]}
 */
export function generationDriftViolations(deps, nodeModules, opts = {}) {
  const { fs } = deps
  const sourceRoot = opts.sourcePluginsRoot ?? deps.pluginsRoot
  const resolutionRoots = generationResolutionRoots(fs, nodeModules)
  /** @type {{ pkg: string, kind: 'manifest' | 'service-face', detail: string }[]} */
  const violations = []
  for (const pkg of BARE_BUNDLES) {
    const short = pkg.slice('@dsh-forge/'.length)
    const sourceVersion = readVersionOf(fs, join(sourceRoot, short))
    const installedDir = resolveInstalledPkgDir(deps, resolutionRoots, pkg)
    if (installedDir === undefined) {
      violations.push({
        pkg,
        kind: 'manifest',
        detail: `冷启动解析缺席（解析基均无法解析 ${pkg} 入口——装载闭包断裂）`,
      })
      continue
    }
    const installedVersion = readVersionOf(fs, installedDir)
    if (installedVersion !== sourceVersion) {
      violations.push({
        pkg,
        kind: 'manifest',
        detail: `安装 manifest ${installedVersion} ≠ 仓内源 ${sourceVersion}（代际陈旧）`,
      })
    }
    const rel = clientFaceRel(fs, installedDir)
    if (rel === undefined) {
      violations.push({
        pkg,
        kind: 'service-face',
        detail: 'exports["./client"] 服务面入口未声明',
      })
      continue
    }
    const faceFile = join(installedDir, ...rel.replace(/^\.\//, '').split('/'))
    if (!fs.existsSync(faceFile)) {
      violations.push({
        pkg,
        kind: 'service-face',
        detail: `服务面 bundle 缺席 ${faceFile}`,
      })
      continue
    }
    const marker = generationMarker(pkg, sourceVersion)
    if (!fs.readFileSync(faceFile, 'utf8').includes(marker)) {
      violations.push({
        pkg,
        kind: 'service-face',
        detail: `服务面缺现行代际标记 ${marker}（陈旧 bundle）`,
      })
    }
  }
  return violations
}

/**
 * 自宿主 boot stdout 提取 boot token（指定端口定向——多实例/陈旧行容错）。
 * 行缺席（宿主未上线/旧代宿主）或端口不匹配 → undefined（调用侧不上线，不假绿）。
 *
 * @param {string} stdout 宿主 boot stdout
 * @param {number} port 期望端口
 * @returns {string | undefined} boot token
 */
export function extractBootToken(stdout, port) {
  for (const m of stdout.matchAll(BOOT_URL_LINE)) {
    if (Number(m[2]) === port) return m[3]
  }
  return undefined
}

// ── 宿主实例积木层：目录 / 锁 / 状态 / 身份核销 / 克隆 / 安装 / 启动 / 校验 ──────────────
// 外部依赖一律经 HostDeps 注入（spawn / spawnSync / fs / env / 时钟 / 存活探针），
// 函数体内零 process.* 直取；替身只在测试侧组合根装配。

/** worktree 级测试宿主目录约定落点（AGENTS §1.8——.forge/tmp/test-host/ 子树豁免用完即清）
 * @param {string} worktreeRoot worktree 根
 */
function testHostPaths(worktreeRoot) {
  const root = join(worktreeRoot, '.forge', 'tmp', 'test-host')
  return {
    root,
    stateFile: join(root, 'state.json'),
    lockFile: join(root, 'lock'),
    home: join(root, 'home'),
    outRoot: join(root, 'out'),
    logsDir: join(root, 'logs'),
  }
}

/** instance state.json 行形态（architecture.md §4.1）
 * @typedef {Object} InstanceState
 * @property {number} pid dsh web 进程号
 * @property {number} port 上线端口
 * @property {string} token 上线令牌
 * @property {string} contentHash 出包内容哈希
 * @property {Record<string, { packed: string, loaded: string }>} versions 六包出包/装载版本
 * @property {string} startedAt 启动时点（ISO）
 * @property {string} isolatedHome 隔离 home 绝对路径
 * @property {string} outDir 出包目录绝对路径
 * @property {string} logFile 启动日志绝对路径
 */

/** 对外实例 JSON（api-usage.md §2——末行一行 JSON 九字段）
 * @typedef {Object} InstanceInfo
 * @property {string} url 入口地址（含令牌）
 * @property {number} port 上线端口
 * @property {number} pid 进程号
 * @property {string} logFile 启动日志绝对路径
 * @property {string} isolatedHome 隔离 home 绝对路径
 * @property {string} outDir 出包目录绝对路径
 * @property {string} contentHash 内容哈希
 * @property {Record<string, { packed: string, loaded: string }>} versions 六包版本清单
 * @property {string} startedAt 启动时点
 */

/** 校验违例行
 * @typedef {{ kind: 'unloaded' | 'boot' | 'resolve' | 'content' | 'version', detail: string, pkg?: string }} StartupViolation
 */

/**
 * state.json 读面：不可解析或关键字段缺失 = 视为缺席返回 null（fail-soft 读，写面才 fail-loud）。
 *
 * @param {HostDeps} deps 注入依赖
 * @param {string} stateFile state.json 路径
 * @returns {InstanceState | null}
 */
export function readState(deps, stateFile) {
  try {
    const state = /** @type {any} */ (
      JSON.parse(deps.fs.readFileSync(stateFile, 'utf8'))
    )
    if (
      typeof state?.pid === 'number' &&
      typeof state?.port === 'number' &&
      typeof state?.token === 'string'
    ) {
      return /** @type {InstanceState} */ (state)
    }
    return null
  } catch {
    return null
  }
}

/**
 * state.json 写面（全程持锁调用）。
 *
 * @param {HostDeps} deps 注入依赖
 * @param {string} stateFile state.json 路径
 * @param {InstanceState} state 实例状态
 * @returns {void}
 */
export function writeState(deps, stateFile, state) {
  deps.fs.mkdirSync(dirname(stateFile), { recursive: true })
  deps.fs.writeFileSync(
    stateFile,
    `${JSON.stringify(state, null, 2)}\n`,
    'utf8',
  )
}

/** 锁文件 token 读面（不可解析 = null）
 * @param {HostDeps} deps 注入依赖
 * @param {string} lockFile 锁路径
 * @returns {string | null}
 */
function readLockToken(deps, lockFile) {
  try {
    const row = /** @type {any} */ (
      JSON.parse(deps.fs.readFileSync(lockFile, 'utf8'))
    )
    return typeof row?.token === 'string' && row.token !== '' ? row.token : null
  } catch {
    return null
  }
}

/** token `<子命令>@<pid>@<ts>` 中段 pid（不可解析 = NaN → 视为持有者已死）
 * @param {string} token 持有者 token
 */
function tokenPid(token) {
  return Number(token.split('@')[1])
}

/**
 * 文件锁获取（配方移植 tests/forge/bundle/support.ts acquireSuiteLock）：写后复验自身
 * token（双写竞态退避重试）、持有者 pid 不存活即陈旧锁强夺、有界等待 1s 节拍轮询，
 * 超时 fail-loud 并报告当前持有者 token。
 *
 * @param {HostDeps} deps 注入依赖
 * @param {string} lockFile 锁路径
 * @param {string} holderId 持有者 token `<子命令>@<pid>@<ts>`
 * @param {number} timeoutMs 等待上界（毫秒）
 * @returns {Promise<void>}
 */
export async function acquireLock(deps, lockFile, holderId, timeoutMs) {
  deps.fs.mkdirSync(dirname(lockFile), { recursive: true })
  const deadline = deps.now() + timeoutMs
  while (deps.now() < deadline) {
    const holder = readLockToken(deps, lockFile)
    const holderAlive = holder !== null && deps.pidAlive(tokenPid(holder))
    if (holder === null || !holderAlive) {
      deps.fs.writeFileSync(
        lockFile,
        JSON.stringify({ token: holderId }),
        'utf8',
      )
      if (readLockToken(deps, lockFile) === holderId) return
    }
    await deps.sleep(1000)
  }
  throw new Error(
    `锁等待超时（${String(timeoutMs)}ms）——当前持有者 ${String(readLockToken(deps, lockFile))}，锁文件 ${lockFile}`,
  )
}

/**
 * 文件锁释放：仅持有者本人 token 命中才删（防误删后继持有者）；幂等。
 *
 * @param {HostDeps} deps 注入依赖
 * @param {string} lockFile 锁路径
 * @param {string} holderId 持有者 token
 * @returns {void}
 */
export function releaseLock(deps, lockFile, holderId) {
  if (readLockToken(deps, lockFile) === holderId) {
    try {
      deps.fs.rmSync(lockFile, { force: true })
    } catch {
      // 幂等——并发释放竞态零危害
    }
  }
}

/**
 * 身份核销：state.json 记录的 pid 存活，且其命令行含 dsh 与该实例端口。
 * 命令行读取经注入 spawnSync（win32 走 Get-CimInstance，POSIX 走 ps）；读取失败
 * 一律判核销失败（调用侧「失败只清状态不杀进程」，不误伤非本工具起的进程）。
 *
 * @param {HostDeps} deps 注入依赖
 * @param {{ pid: number, port: number }} state 待核销实例（只取 pid 与端口最小面）
 * @returns {boolean}
 */
export function verifyIdentity(deps, state) {
  if (!deps.pidAlive(state.pid)) return false
  const portText = String(state.port)
  let commandLine = ''
  if (deps.platform === 'win32') {
    const res = deps.spawnSync(
      'powershell',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `(Get-CimInstance Win32_Process -Filter "ProcessId=${String(state.pid)}").CommandLine`,
      ],
      { encoding: 'utf8', windowsHide: true, timeout: 30_000 },
    )
    if (res.status !== 0) return false
    commandLine = String(res.stdout ?? '')
  } else {
    const res = deps.spawnSync(
      'ps',
      ['-p', String(state.pid), '-o', 'command='],
      { encoding: 'utf8', windowsHide: true, timeout: 30_000 },
    )
    if (res.status !== 0) return false
    commandLine = String(res.stdout ?? '')
  }
  return (
    commandLine.toLowerCase().includes('dsh') && commandLine.includes(portText) // platform-exempt: 命令行内容匹配，非路径比较
  )
}

/**
 * 停进程树：`taskkill /T /F`（Windows）/ `kill -9`（POSIX）+ 有界等待退出
 * （bundle/support.ts killTree 配方移植；等待由注入 sleep/时钟驱动，替身时钟零真等）。
 *
 * @param {HostDeps} deps 注入依赖
 * @param {number} pid 目标进程号
 * @returns {Promise<void>}
 */
export async function killProcessTree(deps, pid) {
  if (deps.platform === 'win32') {
    deps.spawn('taskkill', ['/PID', String(pid), '/T', '/F'], {
      stdio: 'ignore',
      windowsHide: true,
    })
  } else {
    deps.spawn('kill', ['-9', String(pid)], {
      stdio: 'ignore',
      windowsHide: true,
    })
  }
  const deadline = deps.now() + 10_000
  while (deps.now() < deadline && deps.pidAlive(pid)) await deps.sleep(100)
}

/**
 * 长命宿主进程定位（fix-7 缺陷 A——dsh CLI 是 Electron 启动器：拉起宿主后自身退出，
 * state 记启动器 pid 会导致身份核销判死）。从启动器 pid 出发 breadth-first 三层（深度
 * 上限 3），壳进程（cmd / conhost / powershell / pwsh）穿透不匹配，取第一个「存活 +
 * 命令行含 --profile web 且含该端口」的后代。找不到返回 null——调用侧不写状态、非零退出。
 *
 * @param {HostDeps} deps 注入依赖（childProcesses / pidAlive 注入缝）
 * @param {number} launcherPid 启动器进程号
 * @param {number} port 实例端口
 * @returns {number | null} 长命宿主 pid；无命中为 null
 */
export function resolveHostPid(deps, launcherPid, port) {
  const portText = String(port)
  let frontier = [launcherPid]
  for (let depth = 0; depth < 3 && frontier.length > 0; depth++) {
    /** @type {number[]} */
    const next = []
    for (const parentPid of frontier) {
      for (const proc of deps.childProcesses(parentPid)) {
        if (!deps.pidAlive(proc.pid)) continue
        const isShell =
          deps.platform === 'win32' && SHELL_PROC_TOKENS.has(shellTokenOf(proc))
        if (
          !isShell &&
          proc.commandLine.includes('--profile web') &&
          proc.commandLine.includes(portText)
        )
          return proc.pid
        next.push(proc.pid)
      }
    }
    frontier = next
  }
  return null
}

/**
 * dir 是否落在 root 内（含相等）。判据 = 规范化绝对路径的前缀 + 分隔符，win32 大小写不敏感。
 * 不用 `relative(root, dir)` 的字符串形态判：root 与 dir 分属不同盘符时它原样返回 dir 的绝对路径
 * （不以 `..` 开头），跨盘的外指目标会被误判为「在内」（bug c1d7c8c4——真机 home 在 Z 盘、
 * 变异目标在 D 盘，联接扫描恒漏检）。前缀后必须跟分隔符：`<root>2` 不算在 `<root>` 内。
 * @param {string} root 根目录
 * @param {string} dir 待判目录
 * @param {NodeJS.Platform} [platform] 平台（缺省取当前进程；经 deps.platform 注入供测试）
 */
export function isInsideDir(root, dir, platform = process.platform) {
  const norm = (/** @type {string} */ p) => {
    const r = resolvePath(p)
    return platform === 'win32' ? r.toLowerCase() : r
  }
  const a = norm(root)
  const b = norm(dir)
  return b === a || b.startsWith(a.endsWith(sep) ? a : a + sep)
}

/** dir 是否落在 root 内（既有调用面保留——判定单源见 isInsideDir）
 * @param {string} root 根目录
 * @param {string} dir 待判目录
 */
function insideDir(root, dir) {
  return isInsideDir(root, dir)
}

/**
 * 隔离 home 克隆：源 home 的 profiles/web 以 `cpSync dereference: true` 全物化解引用
 * 克隆到临时目录，再原子改名落位（克隆中途失败不落半成品）。fs.cpSync 缺省保留
 * junction 绝对目标，解引用是判据 7「克隆后零外指联接」的前提。
 *
 * @param {HostDeps} deps 注入依赖
 * @param {string} sourceHome 源 home（DSH_HOME 形态）
 * @param {string} targetDir 隔离 home 落位目录
 * @returns {void}
 */
export function cloneIsolatedHome(deps, sourceHome, targetDir) {
  const tmp = `${targetDir}.cloning`
  deps.fs.rmSync(tmp, { recursive: true, force: true })
  deps.fs.mkdirSync(join(tmp, 'profiles'), { recursive: true })
  deps.fs.cpSync(
    join(sourceHome, 'profiles', 'web'),
    join(tmp, 'profiles', 'web'),
    {
      recursive: true,
      dereference: true,
      force: true,
    },
  )
  deps.fs.rmSync(targetDir, { recursive: true, force: true })
  deps.fs.renameSync(tmp, targetDir)
}

/** profile 子树联接扫描（递归；符号链/junction 本体不深入）
 * @param {HostDeps} deps 注入依赖
 * @param {string} dir 当前目录
 * @param {string} homeRoot 隔离 home 根（联接目标的合法域）
 * @param {string[]} out 命中外指联接清单（就地累积）
 */ function walkForeignLinks(deps, dir, homeRoot, out) {
  for (const entry of deps.fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = join(dir, entry.name)
    // 联接判定走 lstat（junction / 符号链接对 lstat 呈 symlink）；命中即解析目标判越界，
    // 不递归穿入其外部目标。越界判定走 isInsideDir——relative 形态判在跨盘符时失效（bug c1d7c8c4）。
    if (deps.fs.lstatSync(abs).isSymbolicLink()) {
      const target = deps.fs.readlinkSync(abs)
      const resolved = resolvePath(dirname(abs), target)
      const inRoot = isInsideDir(homeRoot, resolved, deps.platform)
      if (!inRoot) out.push(`${abs} -> ${target}`)
    } else if (entry.isDirectory()) {
      walkForeignLinks(deps, abs, homeRoot, out)
    }
  }
}

/**
 * 全树收集 profile 内指向隔离 home 之外的联接/符号链路径清单（判据 17——中止而不移除）。
 *
 * @param {HostDeps} deps 注入依赖
 * @param {string} profileDir 隔离 profile 目录
 * @param {string} homeRoot 隔离 home 根
 * @returns {string[]} 外指联接清单（`link -> target` 行）
 */
export function scanForeignJunctions(deps, profileDir, homeRoot) {
  /** @type {string[]} */
  const out = []
  if (deps.fs.existsSync(profileDir))
    walkForeignLinks(deps, profileDir, homeRoot, out)
  return out
}

/** 出包 bundle 内单包目录（forge 壳在 bundleDir 根、五件在 members/）
 * @param {string} bundleDir 出包 bundle 目录
 * @param {string} pkg 包名
 */
function bundlePkgDir(bundleDir, pkg) {
  return pkg === '@dsh-forge/forge'
    ? bundleDir
    : join(bundleDir, 'members', pkg.slice('@dsh-forge/'.length))
}

/** 出包 bundle 内逐包目录清单
 * @param {string} bundleDir 出包 bundle 目录
 * @returns {{ pkg: string, dir: string }[]}
 */
function bundlePkgDirs(bundleDir) {
  return SIX_PKGS.map((pkg) => ({ pkg, dir: bundlePkgDir(bundleDir, pkg) }))
}

/**
 * 隔离 profile package.json 的 dependencies 键集（package.json 缺席或无 dependencies 字段
 * → 空集）。remove 清场按事实跳过的唯一依据：不在键集内的条目本就缺席，清场目的已达成。
 *
 * @param {HostDeps} deps 注入依赖
 * @param {string} profileDir 隔离 profile 目录
 * @returns {Set<string>} dependencies 键集
 */
export function profileDepKeys(deps, profileDir) {
  const pkgJsonPath = join(profileDir, 'package.json')
  if (!deps.fs.existsSync(pkgJsonPath)) return new Set()
  const pkgJson = JSON.parse(deps.fs.readFileSync(pkgJsonPath, 'utf8'))
  return new Set(Object.keys(pkgJson?.dependencies ?? {}))
}

/**
 * pnpm 入口解析：`TEST_HOST_PNPM_BIN` 置位即取该值；否则取 PATH 上的 `pnpm`
 * （Windows 按 PATHEXT 垫片解析）。全程未命中即抛错。
 *
 * @param {{ fs: typeof nodeFs, env: Record<string, string | undefined>, platform: NodeJS.Platform }} deps 注入依赖
 * @returns {string} pnpm 可执行入口路径
 */
export function resolvePnpmBin(deps) {
  const override = deps.env.TEST_HOST_PNPM_BIN
  if (typeof override === 'string' && override !== '') return override
  const hit = findOnPath(deps, 'pnpm')
  if (hit === null) {
    throw new Error(
      `PATH 上未找到 pnpm 可执行（platform=${deps.platform}）——可用 TEST_HOST_PNPM_BIN 显式指定`,
    )
  }
  return hit
}

/**
 * 隔离 profile node_modules 重建（克隆修法——克隆来的 node_modules 携带源 home 的虚拟
 * 仓库位置记录（node_modules/.modules.yaml），路径漂移后 pnpm 拒绝一切操作：
 * ERR_PNPM_UNEXPECTED_VIRTUAL_STORE）。删除克隆来的 node_modules 后在隔离 profile 目录
 * 执行一次 `pnpm install`（全走本地仓库），使 node_modules 重建为指向隔离 home 内的
 * 虚拟仓库。install 非零即抛并携带完整 stderr。
 *
 * @param {HostDeps} deps 注入依赖
 * @param {{ pnpmBin: string, dshHome: string, profileDir: string }} input 重建输入
 * @returns {Promise<void>}
 */
export async function rebuildProfileNodeModules(
  deps,
  { pnpmBin, dshHome, profileDir },
) {
  deps.fs.rmSync(join(profileDir, 'node_modules'), {
    recursive: true,
    force: true,
  })
  const res = await runCliProc(
    deps,
    pnpmBin,
    ['install'],
    dshHome,
    {},
    profileDir,
  )
  if (res.code !== 0) {
    throw new Error(
      `隔离 profile node_modules 重建失败（pnpm install exit ${String(res.code)}，cwd ${profileDir}）\n${res.stderr}`,
    )
  }
}

/**
 * 隔离 profile 就绪 + 安装编排（up 状态机 S6–S8 单点）：隔离 home 缺席时解析源 home →
 * 克隆 → 联接中止判 → node_modules 重建；随后安装六包。调用序（AC 契约）：克隆 →
 * 清理克隆来的 node_modules → 隔离 profile 目录 pnpm install → remove → add。
 *
 * @param {HostDeps} deps 注入依赖
 * @param {{ dshHome: string, bin: string, pnpmBin: string, bundleDir: string }} input 就绪输入
 * @returns {Promise<{ installed: boolean }>}
 */
export async function provisionIsolatedProfile(
  deps,
  { dshHome, bin, pnpmBin, bundleDir },
) {
  const profileDir = join(dshHome, 'profiles', 'web')
  if (!deps.fs.existsSync(dshHome)) {
    const sourceHome = resolveSourceHome(deps)
    cloneIsolatedHome(deps, sourceHome, dshHome)
    const foreign = scanForeignJunctions(deps, profileDir, dshHome)
    if (foreign.length > 0) {
      throw new Error(
        `克隆后隔离 profile 全树存在指向隔离 home 之外的联接，中止：\n${foreign.map((f) => `  - ${f}`).join('\n')}`,
      )
    }
    await rebuildProfileNodeModules(deps, { pnpmBin, dshHome, profileDir })
  }
  return installPackages(deps, { bin, dshHome, bundleDir, profileDir })
}

/**
 * 安装六包：先全树联接中止判（外指联接在场即抛，零移除动作），再逐包冷启动解析 +
 * 同一哈希函数比对——全一致跳过；否则按 profile package.json dependencies 键集清场：
 * 只对在场的条目 `remove`（不在场即事实跳过，清场目的已达成）；remove 非零一律中止并
 * 携带完整 stderr——虚拟仓库漂移类错误绝不静默吞掉。随后 `file:` `add` bundle 目录
 * （file: 虚拟 store 键按源路径编码，出包目录按内容哈希分子目录规避陈旧 CAS 副本）。
 * add 非零即抛并携带完整 stderr。
 *
 * @param {HostDeps} deps 注入依赖
 * @param {{ bin: string, dshHome: string, bundleDir: string, profileDir: string }} input 安装输入
 * @returns {Promise<{ installed: boolean }>}
 */
export async function installPackages(
  deps,
  { bin, dshHome, bundleDir, profileDir },
) {
  const foreign = scanForeignJunctions(deps, profileDir, dshHome)
  if (foreign.length > 0) {
    throw new Error(
      `隔离 profile 全树存在指向隔离 home 之外的联接，中止（未执行移除）：\n${foreign.map((f) => `  - ${f}`).join('\n')}`,
    )
  }
  const allMatch = bundlePkgDirs(bundleDir).every(({ pkg, dir }) => {
    const installed = resolveInstalledPkgDir(deps, [profileDir], pkg)
    return (
      installed !== undefined &&
      packageContentHash(deps, installed) === packageContentHash(deps, dir)
    )
  })
  if (allMatch) return { installed: false }
  const depKeys = profileDepKeys(deps, profileDir)
  for (const pkg of SIX_PKGS) {
    if (!depKeys.has(pkg)) continue // 不在 dependencies 键集内——条目本就缺席，跳过 remove
    const rem = await runDsh(
      deps,
      bin,
      ['plugin', '--profile', 'web', 'remove', pkg],
      dshHome,
    )
    if (rem.code !== 0) {
      throw new Error(
        `插件移除失败（dsh plugin remove ${pkg} exit ${String(rem.code)}）\n${rem.stderr}`,
      )
    }
  }
  const add = await runDsh(
    deps,
    bin,
    ['plugin', '--profile', 'web', 'add', `file:${bundleDir}`],
    dshHome,
  )
  if (add.code !== 0) {
    throw new Error(
      `插件安装失败（dsh plugin add exit ${String(add.code)}）\n${add.stderr}`,
    )
  }
  return { installed: true }
}

/**
 * 启动前自选空闲端口（fix-6——身份核销要求命令行含实例端口，`--port 0` 永远只写
 * 字面 0）：listen(0, '127.0.0.1') 由系统分配，拿到端口即关服务器。net 经 deps 注入。
 * 取号与启动之间的端口被占属极小竞态，不做重试——宿主绑定失败按现有失败径非零退出。
 *
 * @param {HostDeps} deps 注入依赖
 * @returns {Promise<number>} 空闲端口
 */
export async function pickFreePort(deps) {
  const server = deps.net.createServer()
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => resolve(undefined))
    })
    const address = server.address()
    if (address === null || typeof address === 'string') {
      throw new Error(
        `空闲端口取号失败（server.address() = ${String(address)}）`,
      )
    }
    return address.port
  } finally {
    server.close()
  }
}

/**
 * 起 dsh web：`dsh --profile web --no-open --port <自选空闲端口>`，env 走 sanitizedCliEnv 定向隔离
 * home；Windows 垫片 shell 解析 + windowsHide；stdout/stderr 直接指向日志文件描述符
 * （fix-5 缺陷 B：不经管道——管道握在父进程事件循环上，CLI 永不退出），末行 JSON 打印
 * 后 unref 让 CLI 自然退出；「未装载」判定由 verifyStartup 读日志文件承担。
 *
 * @param {HostDeps} deps 注入依赖
 * @param {{ bin: string, port: number, dshHome: string, logFile: string }} input 启动输入
 * @returns {{ child: { pid?: number, unref?: () => void } }}
 */
export function launchDshWeb(deps, { bin, port, dshHome, logFile }) {
  const logFd = deps.fs.openSync(logFile, 'a')
  const child = /** @type {any} */ (
    deps.spawn(bin, ['--profile', 'web', '--no-open', '--port', String(port)], {
      env: sanitizedCliEnv(deps, dshHome),
      stdio: ['ignore', logFd, logFd],
      windowsHide: true,
      shell: deps.platform === 'win32', // shell-spawn-exempt: Windows 上 dsh 经 .cmd 垫片解析须 shell 包装（windowsHide 隐藏窗口）
    })
  )
  // 父进程侧 fd 用毕即关——子进程已继承复制句柄，父进程不握日志文件（Windows 上不关会
  // 阻塞目录清理，且事件循环上无管道可悬）
  deps.fs.closeSync(logFd)
  child.unref?.()
  return { child }
}

/**
 * 静态校验（判据 = spec 一.15，bug 943ac1a9 裁决后改锚内容哈希）：六包冷启动解析路径均落
 * 在隔离 profile 的 node_modules 内（pnpm 11 把 file: 依赖物化为隔离 profile 内的实体副本，
 * 解析路径必然在出包目录之外——不再以出包目录为闭包域），且各包已装物内容哈希与出包目录
 * 同包逐包一致（与出包同一哈希函数 packageContentHash）。违例逐包列报文：路径违例与
 * 内容违例分列，内容违例行含包名与两侧哈希前 12 位。
 *
 * @param {HostDeps} deps 注入依赖
 * @param {{ manifest: { packages?: Record<string, { version?: string }> }, profileDir: string, outDir: string }} input
 * @returns {StartupViolation[]}
 */
export function staticVerify(deps, { manifest, profileDir, outDir }) {
  const nodeModules = join(profileDir, 'node_modules')
  const bundleDir = join(outDir, 'bundle')
  /** @type {StartupViolation[]} */
  const violations = []
  for (const pkg of SIX_PKGS) {
    const dir = resolveInstalledPkgDir(deps, [profileDir], pkg)
    if (dir === undefined) {
      violations.push({
        pkg,
        kind: 'resolve',
        detail: `${pkg}: 冷启动解析缺席（解析基 ${profileDir}）`,
      })
      continue
    }
    if (!insideDir(nodeModules, dir)) {
      violations.push({
        pkg,
        kind: 'resolve',
        detail: `${pkg}: 解析路径 ${dir} 落在隔离 profile 的 node_modules ${nodeModules} 之外`,
      })
    }
    const installedHash = packageContentHash(deps, dir)
    const packedHash = packageContentHash(deps, bundlePkgDir(bundleDir, pkg))
    if (installedHash !== packedHash) {
      violations.push({
        pkg,
        kind: 'content',
        detail: `${pkg}: 已装 ${installedHash.slice(0, 12)} ≠ 出包 ${packedHash.slice(0, 12)}`,
      })
    }
    const loaded = readVersionOf(deps.fs, dir)
    const packed = manifest.packages?.[pkg]?.version
    if (typeof packed === 'string' && loaded !== packed) {
      violations.push({
        pkg,
        kind: 'version',
        detail: `${pkg}: 装载 ${loaded} ≠ 出包 ${packed}`,
      })
    }
  }
  return violations
}

/**
 * 120s 校验窗判定（architecture.md §6）：全程扫描「未装载」条目（命中立即失败，不等
 * 满窗）与上线行；上线行出现后静默 10s 且累计 ≥30s 才做静态校验（解析路径 + 内容哈希 +
 * 版本比对——避免宿主装载中读到半物化状态）；上线行缺席到 deadline 即失败，不回落不假绿。
 *
 * @param {HostDeps} deps 注入依赖
 * @param {{ manifest: { packages?: Record<string, { version?: string }> }, logFile: string, profileDir: string, outDir: string, bootDeadlineMs?: number }} input
 * @returns {Promise<{ ok: boolean, violations: StartupViolation[], output: string }>}
 */
export async function verifyStartup(
  deps,
  { manifest, logFile, profileDir, outDir, bootDeadlineMs = 120_000 },
) {
  const deadline = deps.now() + bootDeadlineMs
  let bootAt = null
  let lastLen = 0
  let lastChangeAt = deps.now()
  while (deps.now() < deadline) {
    // 校验窗读面 = 日志文件全文（宿主 stdout/stderr 直写该文件，无内存累积面可依赖）
    const output = deps.fs.existsSync(logFile)
      ? deps.fs.readFileSync(logFile, 'utf8')
      : ''
    const unloaded = output
      .split(/\r?\n/)
      .find((line) => line.includes('未装载'))
    if (unloaded !== undefined) {
      return {
        ok: false,
        violations: [{ kind: 'unloaded', detail: unloaded }],
        output,
      }
    }
    if (bootAt === null) {
      for (const _ of output.matchAll(BOOT_URL_LINE)) {
        bootAt = deps.now()
        break
      }
    }
    if (bootAt !== null) {
      if (output.length !== lastLen) {
        lastLen = output.length
        lastChangeAt = deps.now()
      }
      if (
        deps.now() - lastChangeAt >= 10_000 &&
        deps.now() - bootAt >= 30_000
      ) {
        const violations = staticVerify(deps, { manifest, profileDir, outDir })
        return { ok: violations.length === 0, violations, output }
      }
    }
    await deps.sleep(200)
  }
  return {
    ok: false,
    violations: [
      {
        kind: 'boot',
        detail: `${String(bootDeadlineMs)}ms 内未出现上线行（dsh web: http://127.0.0.1:<port>/?token=…）`,
      },
    ],
    output: deps.fs.existsSync(logFile)
      ? deps.fs.readFileSync(logFile, 'utf8')
      : '',
  }
}

/**
 * 供 official-host.ts 消费的只读实例读面（无锁——status 语义，读后由调用方自证；
 * state 不可解析/关键字段缺失 = null）。
 *
 * @param {string} worktreeRoot worktree 根
 * @returns {InstanceState | null}
 */
export function readInstanceState(worktreeRoot) {
  return readState(realDeps, testHostPaths(worktreeRoot).stateFile)
}

// ── 编排层：upOne / downOne / statusOne（只做状态机推进与失败收尾） ─────────────────────

/** 实例 state → 对外 JSON（url 由 port + token 重建）
 * @param {InstanceState} state 实例状态
 * @returns {InstanceInfo}
 */
function instanceInfo(state) {
  return {
    url: `http://127.0.0.1:${String(state.port)}/?token=${state.token}`,
    port: state.port,
    pid: state.pid,
    logFile: state.logFile,
    isolatedHome: state.isolatedHome,
    outDir: state.outDir,
    contentHash: state.contentHash,
    versions: state.versions,
    startedAt: state.startedAt,
  }
}

/** 编排结算行
 * @typedef {{ code: number, payload?: InstanceInfo | { running: boolean }, error?: Error }} OrchestrationResult
 */

/** 失败收尾公共包裹：错误转结算行（完整错误原文留在 error.message / stack 供 stderr）
 * @param {Error} err 失败原因
 * @returns {OrchestrationResult}
 */
function failureOf(err) {
  return { code: 1, error: err instanceof Error ? err : new Error(String(err)) }
}

/**
 * up S1 出包单点（fix-5 缺陷 A——哈希序）：先出包到暂存目录 `out/.staging-<pid>-<now>`
 * （assembleRelease 含 freshness 逐包构建，会改写 dist），构建完成后才计算内容哈希，
 * 再把暂存目录改名为 `out/<哈希前 12 位>`——哈希永远取自实际出包内容，源码刚改过的
 * 首次 up 不再失准。目标目录已存在 = 同内容重复 up：删除暂存、复用既有目录（不重复
 * 出包、零暂存残留）。出包目录命名与布局不变。
 *
 * @param {HostDeps} deps 注入依赖（assembleRelease 可注入替身）
 * @param {{ worktreeRoot: string, outRoot: string }} input 出包输入
 * @returns {{ hash: string, outDir: string, bundleDir: string, manifestPath: string }}
 */
export function packReleaseHashed(deps, { worktreeRoot, outRoot }) {
  const stagingDir = join(
    outRoot,
    `.staging-${String(deps.pid)}-${String(deps.now())}`,
  )
  deps.assembleRelease({
    repoRoot: worktreeRoot,
    outDir: stagingDir,
    tarball: false,
  })
  const { hash } = computeContentHash(deps, worktreeRoot)
  const outDir = join(outRoot, hash.slice(0, 12))
  if (deps.fs.existsSync(outDir)) {
    deps.fs.rmSync(stagingDir, { recursive: true, force: true })
  } else {
    deps.fs.renameSync(stagingDir, outDir)
  }
  // bundleDir / manifestPath 相对布局在暂存改名后不变（暂存与正式目录同构）
  return {
    hash,
    outDir,
    bundleDir: join(outDir, 'bundle'),
    manifestPath: join(outDir, 'manifest.json'),
  }
}

/**
 * up 状态机（architecture.md §3.1）：取锁 → 出包 + 内容哈希 → 单实例判定（核销失败只清
 * 状态不杀）→ 复用或重建（--reclone 停实例删 home 重克隆）→ 安装 → 启动 → 120s 校验 →
 * 写 state → 末行 JSON。任何出口都释放锁；校验失败核销身份后只停本次进程树。
 *
 * @param {HostDeps} deps 注入依赖
 * @param {string} worktreeRoot worktree 根
 * @param {{ reclone?: boolean }} [opts] up 旗标
 * @returns {Promise<OrchestrationResult>}
 */
export async function upOne(deps, worktreeRoot, { reclone = false } = {}) {
  const paths = testHostPaths(worktreeRoot)
  const token = `up@${String(deps.pid)}@${String(deps.now())}`
  const timeoutMs =
    Number.parseInt(deps.env.TEST_HOST_LOCK_TIMEOUT_MS ?? '', 10) || 120_000
  try {
    await acquireLock(deps, paths.lockFile, token, timeoutMs)
  } catch (err) {
    return failureOf(/** @type {Error} */ (err))
  }
  let logFile = ''
  try {
    // S1：出包（显式 outRoot——release/ 全程零触碰）+ 构建后内容哈希命名子目录
    const { hash, outDir, bundleDir, manifestPath } = packReleaseHashed(deps, {
      worktreeRoot,
      outRoot: paths.outRoot,
    })
    const manifest =
      /** @type {{ packages?: Record<string, { version?: string }> }} */ (
        JSON.parse(deps.fs.readFileSync(manifestPath, 'utf8'))
      )
    // S2/S3：单实例判定——核销失败只清状态文件，不杀进程
    let state = readState(deps, paths.stateFile)
    if (state !== null && !verifyIdentity(deps, state)) {
      deps.fs.rmSync(paths.stateFile, { force: true })
      state = null
    }
    if (reclone) {
      if (state !== null) {
        await killProcessTree(deps, state.pid)
        deps.fs.rmSync(paths.stateFile, { force: true })
        state = null
      }
      deps.fs.rmSync(paths.home, { recursive: true, force: true })
    }
    if (state !== null) {
      if (!deps.fs.existsSync(paths.home)) {
        throw new Error(
          `state.json 在场而隔离 home 缺席（${paths.home}）——fail-loud，请先 down 清状态`,
        )
      }
      if (state.contentHash !== hash) {
        throw new Error(
          `存活实例内容哈希 ${state.contentHash} ≠ 当前 ${hash}——跨任务共享实例不自动重启，请先执行 node scripts/test-host.mjs down`,
        )
      }
      return { code: 0, payload: instanceInfo(state) } // 复用分支——从不杀任何进程
    }
    // S6–S8：隔离 home 就绪（缺席时克隆 → 联接中止判 → node_modules 重建）+ 安装
    // （全一致跳过；否则按 dependencies 键集 remove 在场条目 → file: add bundle）
    const profileDir = join(paths.home, 'profiles', 'web')
    const bin = resolveDshBin(deps)
    const pnpmBin = resolvePnpmBin(deps)
    await provisionIsolatedProfile(deps, {
      dshHome: paths.home,
      bin,
      pnpmBin,
      bundleDir,
    })
    // S9：启动 + 120s 校验窗（fix-6——启动前自选空闲端口，--port 写真实值，state 同值）
    deps.fs.mkdirSync(paths.logsDir, { recursive: true })
    logFile = join(paths.logsDir, `boot-${String(deps.now())}.log`)
    const port = await pickFreePort(deps)
    const launched = launchDshWeb(deps, {
      bin,
      port,
      dshHome: paths.home,
      logFile,
    })
    const verified = await verifyStartup(deps, {
      manifest,
      logFile,
      profileDir,
      outDir,
    })
    /**
     * 本次启动的回收目标：优先长命宿主后代（启动器壳数秒内自退，杀已亡启动器 pid 停不掉
     * 真宿主），定位缺席回退启动器 pid。
     * @returns {number | undefined}
     */
    const victimPidOfLaunch = () =>
      (launched.child.pid !== undefined
        ? resolveHostPid(deps, launched.child.pid, port)
        : null) ?? launched.child.pid
    /**
     * 启动之后任何失败出口的统一收尾（评审阻塞项——S10 段三处 throw 曾直接抛出，不回收已
     * 成功启动的宿主：留下占着端口、state 又无记录的孤儿）：先停本次启动的进程树，再携带
     * 日志落点抛出。
     * @param {string} message 失败说明
     * @returns {Promise<never>}
     */
    const failAfterLaunch = async (message) => {
      const victimPid = victimPidOfLaunch()
      if (victimPid !== undefined) await killProcessTree(deps, victimPid)
      throw new Error(`${message}\n日志已落盘: ${logFile}`)
    }
    if (!verified.ok) {
      await failAfterLaunch(
        `校验失败：\n${verified.violations.map((v) => v.detail).join('\n')}`,
      )
    }
    // S10：提取上线行 → 定位长命宿主 pid（fix-7 缺陷 A——state 不记短命启动器壳）→
    // 写 state → 末行 JSON。任何失败都先回收本次启动的进程树，不写指向已亡进程的状态。
    let bootMatch = null
    for (const m of verified.output.matchAll(BOOT_URL_LINE)) bootMatch = m
    if (bootMatch === null) {
      await failAfterLaunch('上线行解析缺席（输出已收敛但无 dsh web 上线行）')
    }
    const launcherPid = launched.child.pid
    if (launcherPid === undefined) {
      await failAfterLaunch(
        '启动子进程无 pid（spawn 替身/异常形态）——无法定位长命宿主，不写状态',
      )
    }
    const locatedPid = resolveHostPid(
      deps,
      /** @type {number} */ (launcherPid),
      port,
    )
    if (locatedPid === null) {
      await failAfterLaunch(
        `长命宿主进程定位失败：启动器 pid ${String(launcherPid)} 三代内无「存活且命令行含 --profile web 与端口 ${String(port)}」的后代——` +
          '不写状态（state 不指向短命启动器壳）',
      )
    }
    // await 后 TypeScript 不沿「必抛」路径收窄——显式落定类型再写状态
    const hostPid = /** @type {number} */ (locatedPid)
    const bootToken = /** @type {string} */ (
      /** @type {RegExpMatchArray} */ (bootMatch)[3]
    )
    /** @type {Record<string, { packed: string, loaded: string }>} */
    const versions = {}
    for (const pkg of SIX_PKGS) {
      const dir = resolveInstalledPkgDir(deps, [profileDir], pkg)
      versions[pkg] = {
        packed: manifest.packages?.[pkg]?.version ?? '(缺)',
        loaded: dir !== undefined ? readVersionOf(deps.fs, dir) : '(缺)',
      }
    }
    /** @type {InstanceState} */
    const launchedState = {
      pid: hostPid,
      port,
      token: bootToken,
      contentHash: hash,
      versions,
      startedAt: new Date(deps.now()).toISOString(),
      isolatedHome: paths.home,
      outDir,
      logFile,
    }
    state = launchedState
    writeState(deps, paths.stateFile, launchedState)
    return { code: 0, payload: instanceInfo(launchedState) }
  } catch (err) {
    return failureOf(/** @type {Error} */ (err))
  } finally {
    releaseLock(deps, paths.lockFile, token)
  }
}

/**
 * down 状态机（architecture.md §3.2）：取锁 → state 在场则身份核销——通过即停进程树；
 * 不通过只清状态文件、不杀进程。不卸载插件、不删隔离 home。任何出口释放锁。
 *
 * @param {HostDeps} deps 注入依赖
 * @param {string} worktreeRoot worktree 根
 * @returns {Promise<OrchestrationResult>}
 */
export async function downOne(deps, worktreeRoot) {
  const paths = testHostPaths(worktreeRoot)
  const token = `down@${String(deps.pid)}@${String(deps.now())}`
  const timeoutMs =
    Number.parseInt(deps.env.TEST_HOST_LOCK_TIMEOUT_MS ?? '', 10) || 120_000
  try {
    await acquireLock(deps, paths.lockFile, token, timeoutMs)
  } catch (err) {
    return failureOf(/** @type {Error} */ (err))
  }
  try {
    const state = readState(deps, paths.stateFile)
    if (state !== null) {
      if (verifyIdentity(deps, state)) await killProcessTree(deps, state.pid)
      deps.fs.rmSync(paths.stateFile, { force: true })
    }
    return { code: 0, payload: { running: false } }
  } catch (err) {
    return failureOf(/** @type {Error} */ (err))
  } finally {
    releaseLock(deps, paths.lockFile, token)
  }
}

/**
 * status 状态机（architecture.md §3.3）：只读语义——核销通过输出实例 JSON；失败顺手清
 * 状态文件并输出 {"running": false}。state 不可解析 = 无实例。任何出口释放锁。
 *
 * @param {HostDeps} deps 注入依赖
 * @param {string} worktreeRoot worktree 根
 * @returns {Promise<OrchestrationResult>}
 */
export async function statusOne(deps, worktreeRoot) {
  const paths = testHostPaths(worktreeRoot)
  const token = `status@${String(deps.pid)}@${String(deps.now())}`
  const timeoutMs =
    Number.parseInt(deps.env.TEST_HOST_LOCK_TIMEOUT_MS ?? '', 10) || 120_000
  try {
    await acquireLock(deps, paths.lockFile, token, timeoutMs)
  } catch (err) {
    return failureOf(/** @type {Error} */ (err))
  }
  try {
    const state = readState(deps, paths.stateFile)
    if (state === null) return { code: 0, payload: { running: false } }
    if (verifyIdentity(deps, state))
      return { code: 0, payload: instanceInfo(state) }
    deps.fs.rmSync(paths.stateFile, { force: true })
    return { code: 0, payload: { running: false } }
  } catch (err) {
    return failureOf(/** @type {Error} */ (err))
  } finally {
    releaseLock(deps, paths.lockFile, token)
  }
}

// ── CLI 入口层：解析 argv、组装真实依赖、按子命令分发 ────────────────────────────────────

const USAGE = `用法：node scripts/test-host.mjs <子命令> [旗标]
  up [--reclone]   出包 → 单实例判定 → 隔离 home → 安装 → 启动 → 校验 → 末行实例 JSON
  down             身份核销后停 state 记录的进程树，清状态文件
  status           有存活实例输出实例 JSON；无实例输出 {"running": false}
  env：TEST_HOST_SOURCE_HOME / TEST_HOST_DSH_BIN / TEST_HOST_LOCK_TIMEOUT_MS`

/** 子命令结算：stderr 报文（test-host: 场景摘要 + 完整原文）→ 末行 JSON → 退出码
 * @param {OrchestrationResult} result 编排结算行
 * @returns {number} 退出码
 */
function finish(result) {
  if (result.error !== undefined) {
    console.error(
      `test-host: ${result.error.message}\n${result.error.stack ?? ''}`,
    )
  }
  if (result.payload !== undefined) console.log(JSON.stringify(result.payload))
  return result.code
}

/**
 * CLI 主入口（api-usage.md §1——未知子命令/未知旗标退出码 2）。
 *
 * @param {string[]} argv 子命令与旗标
 * @returns {Promise<number>} 退出码
 */
export async function main(argv) {
  const [cmd, ...flags] = argv
  const worktreeRoot = resolvePath(
    dirname(fileURLToPath(import.meta.url)),
    '..',
  )
  if (cmd === 'up' && flags.every((f) => f === '--reclone')) {
    return finish(
      await upOne(realDeps, worktreeRoot, {
        reclone: flags.includes('--reclone'),
      }),
    )
  }
  if ((cmd === 'down' || cmd === 'status') && flags.length === 0) {
    return finish(
      await (cmd === 'down'
        ? downOne(realDeps, worktreeRoot)
        : statusOne(realDeps, worktreeRoot)),
    )
  }
  console.error(USAGE)
  return 2
}

const isCli =
  process.argv[1] !== undefined &&
  resolvePath(process.argv[1]) === fileURLToPath(import.meta.url)
if (isCli)
  main(process.argv.slice(2)).then((code) => {
    process.exitCode = code
  })
