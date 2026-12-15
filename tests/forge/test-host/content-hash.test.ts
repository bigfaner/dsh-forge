// computeContentHash / packageContentHash 单测（test-host-toolchain——内容哈希积木）。
// fixture = 临时目录最小合成仓：forge 壳 + 五件成员（package.json 相对 file: 声明，
// 与 scripts/package-release.mjs discoverPackages 同构）。正例断言聚合域（六包 dist +
// 各 package.json + forge cordis.patch.yml）与确定性；变动敏感断言任一参与文件内容
// 变动即哈希变动；反例断言仅 mtime 变动哈希不变（内容字节面哈希、零时间戳参与）。
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import {
  computeContentHash,
  packageContentHash,
  packReleaseHashed,
  realDeps,
} from '../../../scripts/test-host.mjs'

const MEMBER_SHORTS = [
  'spec',
  'task-loop',
  'project',
  'knowledge',
  'expert-squad',
]
const tempRoots: string[] = []

afterAll(() => {
  for (const root of tempRoots) rmSync(root, { recursive: true, force: true })
})

/** 造合成仓：plugins/forge（壳 + patch + dist）+ 五件成员（dist + package.json） */
function makeFixture(): string {
  const root = mkdtempSync(join(tmpdir(), 'test-host-hash-'))
  tempRoots.push(root)
  const forgeDir = join(root, 'plugins', 'forge')
  mkdirSync(join(forgeDir, 'dist', 'host'), { recursive: true })
  writeFileSync(
    join(forgeDir, 'dist', 'host', 'index.js'),
    'export const forge = 1\n',
  )
  writeFileSync(
    join(forgeDir, 'cordis.patch.yml'),
    '- insert:\n    - id: demo\n',
  )
  writeFileSync(
    join(forgeDir, 'package.json'),
    JSON.stringify(
      {
        name: '@dsh-forge/forge',
        version: '0.1.0',
        dsh: { bundle: { patch: './cordis.patch.yml' } },
        dependencies: Object.fromEntries(
          MEMBER_SHORTS.map((s) => [`@dsh-forge/${s}`, `file:../${s}`]),
        ),
      },
      null,
      2,
    ) + '\n',
  )
  for (const short of MEMBER_SHORTS) {
    const dir = join(root, 'plugins', short)
    mkdirSync(join(dir, 'dist'), { recursive: true })
    writeFileSync(join(dir, 'dist', 'index.js'), `export const ${short} = 1\n`)
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify(
        { name: `@dsh-forge/${short}`, version: '0.1.0' },
        null,
        2,
      ) + '\n',
    )
  }
  return root
}

describe('packageContentHash（逐包读面）', () => {
  it('聚合 dist 子树、package.json 与声明的 cordis.patch.yml；独立手工复算同值', () => {
    const root = makeFixture()
    const forgeDir = join(root, 'plugins', 'forge')
    const fileHash = (rel: string) =>
      createHash('sha256')
        .update(readFileSync(join(forgeDir, rel)))
        .digest('hex')
    const lines = ['cordis.patch.yml', 'dist/host/index.js', 'package.json']
      .map((rel) => `sha256:${rel}:${fileHash(rel)}`)
      .sort()
    const expected = createHash('sha256').update(lines.join('\n')).digest('hex')
    expect(packageContentHash(realDeps, forgeDir)).toBe(expected)
  })

  it('成员包（无 patch 声明）参与面不含 cordis.patch.yml', () => {
    const root = makeFixture()
    const memberDir = join(root, 'plugins', 'spec')
    const withPatch = packageContentHash(realDeps, memberDir)
    writeFileSync(
      join(memberDir, 'cordis.patch.yml'),
      '- insert:\n    - id: stray\n',
    )
    expect(packageContentHash(realDeps, memberDir)).toBe(withPatch)
  })

  it('dist 任一文件内容变动 → 哈希变动', () => {
    const root = makeFixture()
    const dir = join(root, 'plugins', 'task-loop')
    const before = packageContentHash(realDeps, dir)
    writeFileSync(join(dir, 'dist', 'index.js'), 'export const taskLoop = 2\n')
    expect(packageContentHash(realDeps, dir)).not.toBe(before)
  })
})

describe('computeContentHash（六包聚合）', () => {
  it('返回 64 位 hex 与六包清单（forge 在前，五件成员随序）', () => {
    const root = makeFixture()
    const { hash, packages } = computeContentHash(realDeps, root)
    expect(hash).toMatch(/^[0-9a-f]{64}$/)
    expect(packages.map((p) => p.name)).toEqual([
      '@dsh-forge/forge',
      ...MEMBER_SHORTS.map((s) => `@dsh-forge/${s}`),
    ])
  })

  it('确定性：重复计算同值', () => {
    const root = makeFixture()
    expect(computeContentHash(realDeps, root).hash).toBe(
      computeContentHash(realDeps, root).hash,
    )
  })

  it('变动敏感：任一参与文件内容变动（dist / package.json / forge patch）→ 聚合哈希变动', () => {
    for (const target of [
      join('plugins', 'forge', 'dist', 'host', 'index.js'),
      join('plugins', 'spec', 'package.json'),
      join('plugins', 'forge', 'cordis.patch.yml'),
      join('plugins', 'knowledge', 'dist', 'index.js'),
    ] as const) {
      const root = makeFixture()
      const before = computeContentHash(realDeps, root).hash
      if (target.endsWith('package.json')) {
        writeFileSync(
          join(root, target),
          JSON.stringify({ name: '@dsh-forge/spec', version: '0.2.0' }) + '\n',
        )
      } else {
        writeFileSync(join(root, target), 'changed\n')
      }
      expect(computeContentHash(realDeps, root).hash, target).not.toBe(before)
    }
  })

  it('反例：仅 mtime 变动（内容逐字节不变）→ 聚合哈希不变', () => {
    const root = makeFixture()
    const before = computeContentHash(realDeps, root).hash
    const target = join(root, 'plugins', 'spec', 'dist', 'index.js')
    utimesSync(target, new Date(0), new Date(0))
    expect(computeContentHash(realDeps, root).hash).toBe(before)
  })
})

// ── packReleaseHashed（fix-5 缺陷 A：构建后哈希 + 暂存改名落位） ─────────────────────────

/** 出包替身：模拟 freshness 构建——确定性改写各包 dist（构建会改写 dist 的替身场景），
 * 并把各包镜像拷进出包目录（供「对出包目录逐包重算」比对）；记账出包目录清单。 */
function fakeAssemble(root: string) {
  const builtInto: string[] = []
  /** 出包替身返回面（assembleRelease deps 契约子面） */
  const assemble = ({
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
    builtInto.push(outDir)
    mkdirSync(outDir, { recursive: true })
    writeFileSync(join(outDir, 'manifest.json'), '{}\n')
    for (const short of ['forge', ...MEMBER_SHORTS]) {
      const dir = join(root, 'plugins', short)
      writeFileSync(join(dir, 'dist', 'built.js'), `built:${short}\n`)
      cpSync(dir, join(outDir, short), { recursive: true })
    }
    return {
      treeDir: outDir,
      bundleDir: join(outDir, 'bundle'),
      manifestPath: join(outDir, 'manifest.json'),
      tarballPath: undefined,
      warnings: [],
    }
  }
  return { builtInto, assemble }
}

describe('packReleaseHashed（构建后哈希 + 暂存落位）', () => {
  it('构建改写 dist 后哈希稳定：连续两次出包同哈希同目录，且等于构建后源仓与出包目录逐包重算值', () => {
    const root = makeFixture()
    const outRoot = join(root, 'out')
    const fake = fakeAssemble(root)
    const deps = {
      ...realDeps,
      assembleRelease: fake.assemble,
    } as typeof realDeps
    const r1 = packReleaseHashed(deps, { worktreeRoot: root, outRoot })
    const r2 = packReleaseHashed(deps, { worktreeRoot: root, outRoot })
    expect(fake.builtInto.length).toBe(2) // 两次都真实走构建（freshness）
    expect(fake.builtInto[0]).not.toBe(fake.builtInto[1]) // 各自独立暂存目录
    expect(r1.hash).toBe(r2.hash)
    expect(r1.outDir).toBe(r2.outDir)
    // 哈希 = 构建后（dist 已被改写）源仓聚合
    expect(r1.hash).toBe(computeContentHash(realDeps, root).hash)
    // 等于对出包目录逐包重算的值
    for (const { name, hash } of computeContentHash(realDeps, root).packages) {
      expect(
        packageContentHash(
          realDeps,
          join(r1.outDir, name.slice('@dsh-forge/'.length)),
        ),
        name,
      ).toBe(hash)
    }
  })

  it('目录布局：out/<哈希前 12 位>，零暂存残留；同哈希目标已存在时复用既有目录（不重复出包）', () => {
    const root = makeFixture()
    const outRoot = join(root, 'out')
    const fake = fakeAssemble(root)
    const deps = {
      ...realDeps,
      assembleRelease: fake.assemble,
    } as typeof realDeps
    const r1 = packReleaseHashed(deps, { worktreeRoot: root, outRoot })
    expect(readdirSync(outRoot)).toEqual([r1.hash.slice(0, 12)])
    // 首次出包后既有目录快照（mtime 级）——复用分支不得触碰
    const before = new Map(
      readdirSync(r1.outDir).map((name) => [
        name,
        statSync(join(r1.outDir, name)).mtimeMs,
      ]),
    )
    const r2 = packReleaseHashed(deps, { worktreeRoot: root, outRoot })
    expect(r2.outDir).toBe(r1.outDir)
    for (const [name, mtime] of before) {
      expect(statSync(join(r2.outDir, name)).mtimeMs, name).toBe(mtime)
    }
    expect(readdirSync(outRoot)).toEqual([r1.hash.slice(0, 12)]) // 暂存已删、零残留
  })
})
