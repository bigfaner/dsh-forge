// 静态校验单测（fix-4——闭包判定改锚内容哈希，bug 943ac1a9）：判据 = spec 一.15——
// 六包冷启动解析路径均落在隔离 profile 的 node_modules 内，且各包已装物内容哈希与出包
// 目录逐包一致（同一 packageContentHash 口径）。pnpm 11 把 file: 依赖物化为隔离 profile
// 内实体副本，解析路径必然在出包目录之外——出包目录不再作为闭包域。
// 正反例：全一致通过；改动已装副本一个文件 → 内容违例（报文含包名与两侧哈希）；
// 已装目录经联接落在 node_modules 之外 → 路径违例。外部依赖走真实 fs 临时目录夹具。
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import {
  packageContentHash,
  realDeps,
  staticVerify,
} from '../../../scripts/test-host.mjs'

const tempRoots: string[] = []

afterAll(() => {
  for (const root of tempRoots) rmSync(root, { recursive: true, force: true })
})

const SIX_PKGS = [
  '@dsh-forge/forge',
  '@dsh-forge/project',
  '@dsh-forge/spec',
  '@dsh-forge/task-loop',
  '@dsh-forge/expert-squad',
  '@dsh-forge/knowledge',
]

const PKG_VERSION = '1.2.3'

/** 造一个可冷启动解析的最小包（exports["."] 指向 dist/index.js，内容哈希参与面 = dist + package.json） */
function makePkg(dir: string, marker: string): void {
  mkdirSync(join(dir, 'dist'), { recursive: true })
  writeFileSync(
    join(dir, 'package.json'),
    `${JSON.stringify({ version: PKG_VERSION, exports: { '.': './dist/index.js' } })}\n`,
    'utf8',
  )
  writeFileSync(join(dir, 'dist', 'index.js'), marker, 'utf8')
}

/** 包出包目录：forge 壳在 bundle 根、五件在 members/（package-release.mjs BUNDLE_REL 布局） */
function bundlePkgDir(bundleDir: string, pkg: string): string {
  return pkg === '@dsh-forge/forge'
    ? bundleDir
    : join(bundleDir, 'members', pkg.slice('@dsh-forge/'.length))
}

/** 夹具：出包 bundle（六包 marker 内容一致）+ 隔离 profile（六包已装实体副本，同内容） */
function makeFixture(): {
  profileDir: string
  outDir: string
  installedDirOf: (pkg: string) => string
} {
  const root = mkdtempSync(join(tmpdir(), 'test-host-static-verify-'))
  tempRoots.push(root)
  const profileDir = join(root, 'home', 'profiles', 'web')
  const outDir = join(root, 'out', 'abc123def456')
  for (const pkg of SIX_PKGS) {
    makePkg(bundlePkgDir(join(outDir, 'bundle'), pkg), `bundle:${pkg}`)
    makePkg(
      join(
        profileDir,
        'node_modules',
        '@dsh-forge',
        pkg.slice('@dsh-forge/'.length),
      ),
      `bundle:${pkg}`,
    )
  }
  return {
    profileDir,
    outDir,
    installedDirOf: (pkg) =>
      join(
        profileDir,
        'node_modules',
        '@dsh-forge',
        pkg.slice('@dsh-forge/'.length),
      ),
  }
}

const manifestOf = {
  packages: Object.fromEntries(
    SIX_PKGS.map((pkg) => [pkg, { version: PKG_VERSION }]),
  ),
}

describe('staticVerify（spec 一.15——闭包判定锚内容哈希）', () => {
  it('六包解析路径在隔离 profile node_modules 内且内容哈希逐包一致 → 零违例', () => {
    const { profileDir, outDir } = makeFixture()
    expect(
      staticVerify(realDeps, { manifest: manifestOf, profileDir, outDir }),
    ).toEqual([])
  })

  it('改动已装副本一个文件 → 内容违例，报文含包名与两侧哈希前 12 位', () => {
    const { profileDir, outDir, installedDirOf } = makeFixture()
    const mutated = installedDirOf('@dsh-forge/project')
    writeFileSync(join(mutated, 'dist', 'index.js'), 'drifted:project', 'utf8')
    const violations = staticVerify(realDeps, {
      manifest: manifestOf,
      profileDir,
      outDir,
    })
    expect(violations, '恰一条内容违例（其余五包通过）').toHaveLength(1)
    const v = violations[0]!
    expect(v.pkg).toBe('@dsh-forge/project')
    expect(v.kind).toBe('content')
    const bundleHash = packageContentHash(
      realDeps,
      bundlePkgDir(join(outDir, 'bundle'), '@dsh-forge/project'),
    )
    const installedHash = packageContentHash(realDeps, mutated)
    expect(v.detail).toContain('@dsh-forge/project')
    expect(v.detail).toContain(installedHash.slice(0, 12))
    expect(v.detail).toContain(bundleHash.slice(0, 12))
    expect(v.detail).toMatch(/已装 [0-9a-f]{12} ≠ 出包 [0-9a-f]{12}/)
  })

  it('已装目录经联接落在隔离 profile node_modules 之外 → 路径违例', () => {
    const root = mkdtempSync(join(tmpdir(), 'test-host-static-verify-outside-'))
    tempRoots.push(root)
    const profileDir = join(root, 'home', 'profiles', 'web')
    const outDir = join(root, 'out', 'abc123def456')
    for (const pkg of SIX_PKGS)
      makePkg(bundlePkgDir(join(outDir, 'bundle'), pkg), `bundle:${pkg}`)
    // forge 已装物实体在 node_modules 之外，profile node_modules 内只留联接（require.resolve
    // 默认取 realpath——解析路径即实体目录，落在 node_modules 之外）
    const realDir = join(root, 'elsewhere', '@dsh-forge', 'forge')
    makePkg(realDir, `bundle:@dsh-forge/forge`)
    for (const pkg of SIX_PKGS.slice(1)) {
      makePkg(
        join(
          profileDir,
          'node_modules',
          '@dsh-forge',
          pkg.slice('@dsh-forge/'.length),
        ),
        `bundle:${pkg}`,
      )
    }
    mkdirSync(join(profileDir, 'node_modules', '@dsh-forge'), {
      recursive: true,
    })
    symlinkSync(
      realDir,
      join(profileDir, 'node_modules', '@dsh-forge', 'forge'),
      'junction',
    )
    const violations = staticVerify(realDeps, {
      manifest: manifestOf,
      profileDir,
      outDir,
    })
    expect(violations, '恰 forge 一条路径违例').toHaveLength(1)
    expect(violations[0]!.pkg).toBe('@dsh-forge/forge')
    expect(violations[0]!.kind).toBe('resolve')
    expect(violations[0]!.detail).toMatch(/落在隔离 profile 的 node_modules/)
  })
})
