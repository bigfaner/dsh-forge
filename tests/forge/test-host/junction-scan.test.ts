// 联接扫描单测（spec 一.17）：外指 junction 与目录符号链接均被列出（报文含联接路径与越界目标）；
// 指向隔离 home 内部的联接不报（win32 不 skip）；外指联接在场时 upOne 非零退出且安装账零 plugin 调用。
// 判定单源 = isInsideDir（规范化绝对路径前缀 + 分隔符）。判例 bug c1d7c8c4：旧判据看 `relative(home, target)`
// 是否以 `..` 开头，root 与目标分属不同盘符时 relative 原样返回目标绝对路径——跨盘的外指联接恒漏检
// （真机 home 在 Z 盘、变异目标在 D 盘）。本文件的同盘夹具拦不住它，故另有跨盘纯函数用例。
// 外部依赖：扫描走 realDeps（真实 fs 临时目录夹具）；upOne 的子进程依赖经 deps 注入替身。
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import {
  isInsideDir,
  realDeps,
  scanForeignJunctions,
  upOne,
} from '../../../scripts/test-host.mjs'

/** 检出根（tests/forge/test-host/ 上溯三级）——跨盘夹具的 home 建在仓库所在盘 */
const REPO_ROOT = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..',
)

const tempRoots: string[] = []

afterAll(() => {
  for (const root of tempRoots) rmSync(root, { recursive: true, force: true })
})

const IS_WIN32 = process.platform === 'win32'

/** 造夹具：隔离 home + profile；返回 home 内合法目标目录与 home 外目标目录 */
function makeFixture(): {
  dshHome: string
  profileDir: string
  insideTarget: string
  outsideTarget: string
} {
  const root = mkdtempSync(join(tmpdir(), 'test-host-junction-scan-'))
  tempRoots.push(root)
  const dshHome = join(root, 'home')
  const profileDir = join(dshHome, 'profiles', 'web')
  const insideTarget = join(dshHome, 'inside-target')
  const outsideTarget = join(root, 'outside-target')
  mkdirSync(profileDir, { recursive: true })
  mkdirSync(insideTarget, { recursive: true })
  mkdirSync(outsideTarget, { recursive: true })
  return { dshHome, profileDir, insideTarget, outsideTarget }
}

/** 建联接：win32 用真 junction（symlinkSync 'junction'）；其它平台目录符号链接 */
function makeLink(
  target: string,
  linkPath: string,
  type: 'junction' | 'dir' = IS_WIN32 ? 'junction' : 'dir',
): void {
  symlinkSync(target, linkPath, type)
}

describe('isInsideDir（越界判定单源——跨盘符与同形前缀）', () => {
  it('win32：跨盘符的目标不在 root 内（relative 形态判在此失效的判例）', () => {
    expect(isInsideDir('Z:\\home', 'D:\\dev-temp\\outside', 'win32')).toBe(
      false,
    )
    expect(isInsideDir('Z:\\home', 'Z:\\home\\profiles\\web', 'win32')).toBe(
      true,
    )
    expect(isInsideDir('Z:\\home', 'Z:\\home', 'win32')).toBe(true)
  })

  it('win32：大小写不敏感、尾分隔符与相对输入均归一', () => {
    expect(isInsideDir('z:\\HOME\\', 'Z:\\home\\Profiles', 'win32')).toBe(true)
    expect(isInsideDir('Z:\\home', '..\\outside', 'win32')).toBe(false)
  })

  it('前缀后必须跟分隔符：<root>2 不算在 <root> 内', () => {
    expect(isInsideDir('Z:\\home', 'Z:\\home2\\x', 'win32')).toBe(false)
    expect(isInsideDir('/a/b', '/a/bc', 'linux')).toBe(false)
    expect(isInsideDir('/a/b', '/a/b/c', 'linux')).toBe(true)
    expect(isInsideDir('/a/b', '/x', 'linux')).toBe(false)
  })
})

describe('scanForeignJunctions（spec 一.17）', () => {
  it.skipIf(
    !IS_WIN32 ||
      !existsSync('D:\\') ||
      REPO_ROOT.toUpperCase().startsWith('D:'),
  )('跨盘符：junction 指向另一盘符的目录仍被列出（真机判例形态）', () => {
    // home 建在仓库所在盘（工作区临时区），目标建在 D 盘——与真机（Z 盘 home / D 盘 %TEMP%）同形。
    // 注意不能把 home 建在 %TEMP%：本机 %TEMP% 就在 D 盘，那样又同盘了。仓库本身在 D 盘的环境跳过。
    mkdirSync(join(REPO_ROOT, '.forge', 'tmp'), { recursive: true })
    const sysRoot = mkdtempSync(
      join(REPO_ROOT, '.forge', 'tmp', 'test-host-junction-home-'),
    )
    tempRoots.push(sysRoot)
    const dshHome = join(sysRoot, 'home')
    const profileDir = join(dshHome, 'profiles', 'web')
    mkdirSync(profileDir, { recursive: true })
    const dRoot = mkdtempSync('D:\\test-host-junction-cross-')
    tempRoots.push(dRoot)
    const outsideTarget = join(dRoot, 'outside-target')
    mkdirSync(outsideTarget, { recursive: true })
    makeLink(outsideTarget, join(profileDir, 'mutant-cross-drive'))
    const hits = scanForeignJunctions(realDeps, profileDir, dshHome)
    expect(hits, '跨盘外指联接恰一条').toHaveLength(1)
    expect(hits[0], '报文含越界目标').toContain('outside-target')
  })

  it('指向隔离 home 之外的 junction 被列出，报文含联接路径与越界目标', () => {
    const { dshHome, profileDir, outsideTarget } = makeFixture()
    const linkPath = join(profileDir, 'node_modules', 'mutant-junction')
    mkdirSync(join(profileDir, 'node_modules'), { recursive: true })
    makeLink(outsideTarget, linkPath)
    const hits = scanForeignJunctions(realDeps, profileDir, dshHome)
    expect(hits, '恰一条外指联接').toHaveLength(1)
    expect(hits[0], '报文含联接路径').toContain('mutant-junction')
    expect(hits[0], '报文含越界目标').toContain('outside-target')
  })

  it('指向隔离 home 之外的目录符号链接同样被列出', () => {
    const { dshHome, profileDir, outsideTarget } = makeFixture()
    const linkPath = join(profileDir, 'mutant-symlink')
    // win32 目录符号链接需特权（SeCreateSymbolicLink）；环境无特权时降级为第二个 junction——
    // 被测面是 lstat 的 symlink 分类，junction 与 dir symlink 在该判定面同象
    try {
      symlinkSync(outsideTarget, linkPath, 'dir')
    } catch {
      makeLink(outsideTarget, linkPath, 'junction')
    }
    const hits = scanForeignJunctions(realDeps, profileDir, dshHome)
    expect(hits, '恰一条外指联接').toHaveLength(1)
    expect(hits[0], '报文含联接路径').toContain('mutant-symlink')
  })

  it('嵌套目录下的外指联接被递归命中；指向隔离 home 内部的联接不报', () => {
    const { dshHome, profileDir, insideTarget, outsideTarget } = makeFixture()
    const nested = join(profileDir, 'deep', 'nested')
    mkdirSync(nested, { recursive: true })
    makeLink(outsideTarget, join(nested, 'foreign'))
    makeLink(insideTarget, join(profileDir, 'internal'))
    const hits = scanForeignJunctions(realDeps, profileDir, dshHome)
    expect(hits, '只报嵌套外指联接，内指联接不报').toHaveLength(1)
    expect(hits[0]).toContain('foreign')
    expect(hits[0]).toContain(join('deep', 'nested'))
  })
})

// ── upOne 级：外指联接在场 → 非零、安装账零 plugin 调用 ──────────────────────────────

const MEMBER_SHORTS = [
  'project',
  'spec',
  'task-loop',
  'expert-squad',
  'knowledge',
]

/** 最小源仓夹具（六包 dist + package.json——computeContentHash 读面） */
function makeWorktree(worktreeRoot: string): void {
  const forgeDir = join(worktreeRoot, 'plugins', 'forge')
  mkdirSync(join(forgeDir, 'dist'), { recursive: true })
  writeFileSync(join(forgeDir, 'dist', 'index.js'), 'export const forge = 1\n')
  writeFileSync(
    join(forgeDir, 'package.json'),
    `${JSON.stringify(
      {
        name: '@dsh-forge/forge',
        version: '0.1.0',
        main: './dist/index.js',
        dependencies: Object.fromEntries(
          MEMBER_SHORTS.map((s) => [`@dsh-forge/${s}`, `file:../${s}`]),
        ),
      },
      null,
      2,
    )}\n`,
  )
  for (const short of MEMBER_SHORTS) {
    const dir = join(worktreeRoot, 'plugins', short)
    mkdirSync(join(dir, 'dist'), { recursive: true })
    writeFileSync(join(dir, 'dist', 'index.js'), `export const ${short} = 1\n`)
    writeFileSync(
      join(dir, 'package.json'),
      `${JSON.stringify({ name: `@dsh-forge/${short}`, version: '0.1.0', main: './dist/index.js' }, null, 2)}\n`,
    )
  }
}

describe('upOne 联接中止（spec 一.17——中止并报告，不执行任何移除）', () => {
  it('隔离 profile 全树外指联接在场 → upOne 非零退出、报文含联接，安装账零 plugin 调用', async () => {
    const root = mkdtempSync(join(tmpdir(), 'test-host-upone-junction-'))
    tempRoots.push(root)
    const worktreeRoot = join(root, 'worktree')
    makeWorktree(worktreeRoot)
    // 隔离 home 预置在场（跳过克隆分支，直达安装前的联接中止判）
    const dshHome = join(worktreeRoot, '.forge', 'tmp', 'test-host', 'home')
    const profileDir = join(dshHome, 'profiles', 'web')
    const outsideTarget = join(root, 'outside-target')
    mkdirSync(profileDir, { recursive: true })
    mkdirSync(outsideTarget, { recursive: true })
    makeLink(outsideTarget, join(profileDir, 'mutant-junction'))
    // execFile 替身：只记账——若联接判失效，remove/add 会出现在账上
    const calls: string[][] = []
    const fakeExecFile = (
      bin: string,
      args: readonly string[],
      _opts: { cwd?: string; env?: Record<string, string> },
      cb: (
        err: (Error & { code: number; stderr: string }) | null,
        value?: { stdout: string; stderr: string },
      ) => void,
    ): void => {
      calls.push([bin, ...args])
      cb(null, { stdout: '', stderr: '' })
    }
    /** 出包替身返回面（assembleRelease deps 契约子面） */
    const fakeAssemble = ({
      outDir,
    }: {
      outDir: string
    }): {
      treeDir: string
      bundleDir: string
      manifestPath: string
      tarballPath?: string
      warnings: string[]
    } => {
      mkdirSync(outDir, { recursive: true })
      writeFileSync(join(outDir, 'manifest.json'), '{"packages":{}}\n')
      return {
        treeDir: outDir,
        bundleDir: join(outDir, 'bundle'),
        manifestPath: join(outDir, 'manifest.json'),
        tarballPath: undefined,
        warnings: [],
      }
    }
    /** deps 替身 → HostDeps 注入位（替身按消费面构造——观察面成员与真实句柄单向断言桥） */
    function asHostDeps<D>(deps: D): typeof realDeps {
      return deps as typeof realDeps
    }
    const deps = asHostDeps({
      ...realDeps,
      env: {
        ...realDeps.env,
        TEST_HOST_DSH_BIN: 'dsh-fake',
        TEST_HOST_PNPM_BIN: 'pnpm-fake',
      },
      execFile: fakeExecFile,
      assembleRelease: fakeAssemble,
      platform: 'win32' as NodeJS.Platform,
    })

    const res = await upOne(deps, worktreeRoot)

    expect(res.code, '外指联接在场 → 非零退出').toBe(1)
    expect(res.error?.message ?? '', '报文含联接中止').toMatch(/联接/)
    expect(res.error?.message ?? '', '报文含联接路径').toContain(
      'mutant-junction',
    )
    expect(
      calls.filter((a) => a[0] === 'plugin'),
      '安装账零 plugin 命令（未执行任何移除/安装）',
    ).toHaveLength(0)
  })
})
