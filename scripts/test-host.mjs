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
import { createHash as nodeCreateHash } from 'node:crypto'
import * as nodeFs from 'node:fs'
import { homedir as nodeHomedir } from 'node:os'
import { delimiter, join, relative, sep } from 'node:path'
import { discoverPackages } from './package-release.mjs'

/** 目录下全文件清单（返回 POSIX 形态的相对路径，递归；顺序不定——调用方负责排序） */
function listFilesRelPosix(fs, baseDir, rel = '') {
  const out = []
  for (const name of fs.readdirSync(join(baseDir, rel), { withFileTypes: true })) {
    const child = rel === '' ? name.name : `${rel}/${name.name}`
    if (name.isDirectory()) out.push(...listFilesRelPosix(fs, baseDir, child))
    else out.push(child)
  }
  return out
}

/** absPath 相对 baseDir 的 POSIX 形态相对路径 */
function posixRel(baseDir, absPath) {
  return relative(baseDir, absPath).split(sep).join('/')
}

/**
 * 逐包参与哈希的文件清单：`{ rel, hash }`（rel = 包内 POSIX 相对路径，已按字典序排列）。
 * 参与面 = dist/ 子树 + package.json +（声明时）dsh.bundle.patch 文件；不含 manifest.json。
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

/** PATH 目录清单（按平台分隔符切分，缺失/空段剔除） */
function pathDirs(env, platform) {
  return typeof env.PATH === 'string'
    ? env.PATH.split(platform === 'win32' ? ';' : delimiter).filter((dir) => dir !== '')
    : []
}

/** PATH 上查找 name 的首个可执行命中（win32 按 PATHEXT 垫片解析），未命中返回 null */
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

const realDeps = { fs: nodeFs, createHash: nodeCreateHash, env: process.env, homedir: nodeHomedir, platform: process.platform }
export { realDeps }
