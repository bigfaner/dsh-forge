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
import { execFile as nodeExecFile } from 'node:child_process'
import { createHash as nodeCreateHash } from 'node:crypto'
import * as nodeFs from 'node:fs'
import { homedir as nodeHomedir } from 'node:os'
import { createRequire } from 'node:module'
import { basename, delimiter, dirname, join, relative, sep } from 'node:path'
import { promisify } from 'node:util'
import { discoverPackages } from './package-release.mjs'

/**
 * @param {typeof nodeFs} fs 注入 fs 依赖
 * @param {string} baseDir 基目录
 * @param {string} [rel] 递归携带的相对前缀
 * @returns {string[]}
 */
function listFilesRelPosix(fs, baseDir, rel = '') {
  const out = []
  for (const name of fs.readdirSync(join(baseDir, rel), { withFileTypes: true })) {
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
  const manifest = JSON.parse(fs.readFileSync(join(pkgDir, 'package.json'), 'utf8'))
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
    .map(({ rel, abs }) => ({ rel, hash: createHash('sha256').update(fs.readFileSync(abs)).digest('hex') }))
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
  const lines = collectPackageFileHashes(deps, pkgDir).map(({ rel, hash }) => `sha256:${rel}:${hash}`)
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
    packages.push({ name: pkg.name, dir: pkg.sourceDir, hash: packageContentHash(deps, pkg.sourceDir) })
    for (const { rel, hash } of collectPackageFileHashes(deps, pkg.sourceDir)) {
      lines.push(`sha256:${posixRel(repoRoot, join(pkg.sourceDir, rel))}:${hash}`)
    }
  }
  lines.sort()
  return { hash: createHash('sha256').update(lines.join('\n')).digest('hex'), packages }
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
    ? env.PATH.split(platform === 'win32' ? ';' : delimiter).filter((dir) => dir !== '')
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
      ? (typeof env.PATHEXT === 'string' && env.PATHEXT !== '' ? env.PATHEXT : '.COM;.EXE;.BAT;.CMD').split(';')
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
    throw new Error(`PATH 上未找到 dsh 可执行（platform=${deps.platform}）——可用 TEST_HOST_DSH_BIN 显式指定`)
  }
  return hit
}

const realDeps = { fs: nodeFs, createHash: nodeCreateHash, env: process.env, homedir: nodeHomedir, platform: process.platform, execFile: nodeExecFile }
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
export const BOOT_URL_LINE = /dsh web: (https?:\/\/127\.0\.0\.1:(\d+)\/\?token=([A-Za-z0-9._~-]+))/gu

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
  const env = sanitizedCliEnv(deps, dshHome, extraEnv)
  try {
    const { stdout, stderr } = await promisify(deps.execFile)(bin, [...args], { env, encoding: 'utf8', windowsHide: true, maxBuffer: 16 * 1024 * 1024, shell: deps.platform === 'win32' }) // shell-spawn-exempt: Windows 上 dsh/pnpm 经 .cmd 垫片解析须 shell 包装（windowsHide 隐藏窗口）
    return { code: 0, stdout, stderr }
  } catch (err) {
    const e = /** @type {{ code?: number, stdout?: string, stderr?: string }} */ (err)
    return { code: e?.code ?? 1, stdout: e?.stdout ?? '', stderr: e?.stderr ?? String(err) }
  }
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
      throw new Error(`npm 通道闭包物化安装源 forge 目录缺席（${env.npmSourceDir}）——FORGE_COMBO_NPM_SOURCE_DIR 形漂移 fail-loud（bug 8c4b8e35）`)
    }
    return env.npmSourceDir
  }
  if (env.releaseTree !== undefined && env.releaseTree !== '') {
    const releaseForge = join(env.releaseTree, 'forge')
    if (!deps.fs.existsSync(join(releaseForge, 'package.json'))) {
      throw new Error(`发布树 forge 目录缺席（${releaseForge}）——FORGE_COMBO_RELEASE_TREE 形漂移 fail-loud（fix-24）`)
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
 * @param {{ readFileSync: (path: string, encoding?: string) => string }} fs 注入 fs 依赖
 * @param {string} dir 包目录
 */
function readVersionOf(fs, dir) {
  return JSON.parse(fs.readFileSync(join(dir, 'package.json'), 'utf8')).version ?? '(缺)'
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
    source: readVersionOf(deps.fs, join(deps.pluginsRoot, pkg.slice('@dsh-forge/'.length))),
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
  return basename(root) === 'node_modules' ? [join(root, ...segments)] : [join(root, 'node_modules', ...segments)]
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
const anchorRequire = createRequire(join(import.meta.dirname, '..', 'package.json'))

/**
 * 冷启动解析读面：从解析基 roots 逐个以 Node 解析 <pkg> 入口，命中后上溯定位包目录
 * （package.json 所在层）。形态① CJS require.resolve；形态② ESM-only exports["."]
 * 声明物存在性探针（真实五件 types+import 双条件、无 require/default）。判据 = 装载
 * 行为面而非物化布局；全 roots 解析缺席 → undefined（调用侧 fail-loud）。
 *
 * @param {{ fs: { existsSync: (path: string) => boolean, readFileSync: (path: string, encoding?: string) => string } }} deps 注入依赖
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
      violations.push({ pkg, kind: 'manifest', detail: `冷启动解析缺席（解析基均无法解析 ${pkg} 入口——装载闭包断裂）` })
      continue
    }
    const installedVersion = readVersionOf(fs, installedDir)
    if (installedVersion !== sourceVersion) {
      violations.push({ pkg, kind: 'manifest', detail: `安装 manifest ${installedVersion} ≠ 仓内源 ${sourceVersion}（代际陈旧）` })
    }
    const rel = clientFaceRel(fs, installedDir)
    if (rel === undefined) {
      violations.push({ pkg, kind: 'service-face', detail: 'exports["./client"] 服务面入口未声明' })
      continue
    }
    const faceFile = join(installedDir, ...rel.replace(/^\.\//, '').split('/'))
    if (!fs.existsSync(faceFile)) {
      violations.push({ pkg, kind: 'service-face', detail: `服务面 bundle 缺席 ${faceFile}` })
      continue
    }
    const marker = generationMarker(pkg, sourceVersion)
    if (!fs.readFileSync(faceFile, 'utf8').includes(marker)) {
      violations.push({ pkg, kind: 'service-face', detail: `服务面缺现行代际标记 ${marker}（陈旧 bundle）` })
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
