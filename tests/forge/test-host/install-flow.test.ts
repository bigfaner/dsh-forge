// 安装链单测（fix-2——remove 清场改为按 profile package.json 在场跳过，不解析 stderr）。
// AC 一（调用序）：克隆 → 清理克隆来的 node_modules → 隔离 profile 目录 pnpm install
// → remove dependencies 在场条目 → file: add——execFile 替身逐条记账 + 记账时点文件系统
// 探针断言。AC 二（remove 在场过滤）：dependencies 不含某包 → 该包零 remove（清场目的
// 已达成）；remove 非零一律中止、不 add、完整 stderr 在账。
// 外部依赖（fs / env / execFile / platform）经 deps 注入替身，不起真宿主、零真 pnpm。
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import {
  installPackages,
  profileDepKeys,
  provisionIsolatedProfile,
  realDeps,
  resolvePnpmBin,
} from '../../../scripts/test-host.mjs'

const tempRoots: string[] = []

afterAll(() => {
  for (const root of tempRoots) rmSync(root, { recursive: true, force: true })
})

/** 记账行（execFile 替身逐调用记录） */
interface ExecCall {
  bin: string
  args: string[]
  cwd: string | undefined
  dshHome: string | undefined
  /** pnpm install 调用时点探针：克隆已落位（profile package.json 在场） */
  cloned: boolean
  /** pnpm install 调用时点探针：克隆来的 node_modules 已清理 */
  nodeModulesCleaned: boolean
}

/** execFile 替身：记账 + 回放既定结果（node 回调形态——promisify 包装的契约面），缺省 exit 0 */
function fakeExecFile() {
  const calls: ExecCall[] = []
  const fn = (bin: string, args: readonly string[], opts: { cwd?: string; env?: Record<string, string> }, cb: (err: null, value: { stdout: string; stderr: string }) => void): void => {
    calls.push({
      bin,
      args: [...args],
      cwd: opts.cwd,
      dshHome: opts.env?.DSH_HOME,
      cloned: existsSync(join(opts.cwd ?? '', 'package.json')),
      nodeModulesCleaned: !existsSync(join(opts.cwd ?? '', 'node_modules')),
    })
    cb(null, { stdout: '', stderr: '' })
  }
  return { calls, fn }
}

/** 记账型失败回放替身（仅 remove 调用回放非零——完整 stderr 经回调 err 携带；其余 exit 0） */
function execFileReplaying(
  stderr: string,
  calls: string[][],
): (bin: string, args: readonly string[], opts: unknown, cb: (err: Error & { code: number; stderr: string } | null, value?: { stdout: string; stderr: string }) => void) => void {
  return (bin, args, _opts, cb) => {
    calls.push([bin, ...args])
    if (!args.includes('remove')) {
      cb(null, { stdout: '', stderr: '' })
      return
    }
    const err = new Error('spawn failed') as Error & { code: number; stderr: string }
    err.code = 1
    err.stderr = stderr
    cb(err)
  }
}

/** 造源 home 夹具：profiles/web 带克隆来的 node_modules（携带源虚拟仓库残留物）+ 六包全在场的 dependencies */
function makeSourceHome(): { sourceHome: string; dshHome: string } {
  const root = mkdtempSync(join(tmpdir(), 'test-host-install-'))
  tempRoots.push(root)
  const sourceHome = join(root, 'source-home')
  const dshHome = join(root, 'home')
  const profile = join(sourceHome, 'profiles', 'web')
  mkdirSync(join(profile, 'node_modules'), { recursive: true })
  writeFileSync(join(profile, 'package.json'), `${JSON.stringify({ dependencies: Object.fromEntries(SIX_PKGS.map((pkg) => [pkg, '0.0.0'])) })}\n`, 'utf8')
  writeFileSync(join(profile, 'node_modules', '.modules.yaml'), 'virtualStoreDir: Z:\\elsewhere\n', 'utf8')
  return { sourceHome, dshHome }
}

/** 注入 deps：真实 fs + env 覆盖 + execFile 替身（win32 形态与真机一致） */
function depsWith(env: Record<string, string>, execFile: unknown) {
  return { ...realDeps, fs: realDeps.fs, env: { ...realDeps.env, ...env }, platform: 'win32' as NodeJS.Platform, execFile } as typeof realDeps
}

const SIX_PKGS = [
  '@dsh-forge/forge',
  '@dsh-forge/project',
  '@dsh-forge/spec',
  '@dsh-forge/task-loop',
  '@dsh-forge/expert-squad',
  '@dsh-forge/knowledge',
]

describe('provisionIsolatedProfile 调用序（AC 一）', () => {
  it('克隆 → 清理克隆来的 node_modules → 隔离 profile 目录 install → remove 六包 → add', async () => {
    const { sourceHome, dshHome } = makeSourceHome()
    const profileDir = join(dshHome, 'profiles', 'web')
    const bundleDir = join(tmpdir(), 'test-host-install-bundle-fixture')
    const fake = fakeExecFile()
    const deps = depsWith(
      { TEST_HOST_SOURCE_HOME: sourceHome, TEST_HOST_DSH_BIN: 'dsh-fake', TEST_HOST_PNPM_BIN: 'pnpm-fake' },
      fake.fn,
    )
    const res = await provisionIsolatedProfile(deps, { dshHome, bin: 'dsh-fake', pnpmBin: 'pnpm-fake', bundleDir })
    expect(res.installed, '六包未装 → 执行安装').toBe(true)
    // 账面：1 install + 6 remove + 1 add
    expect(fake.calls, '账面 8 条').toHaveLength(8)
    const [installCall, ...removes] = fake.calls.slice(0, -1) // 末条为 add，单列断言
    expect(installCall!.bin, 'install 走 pnpm 入口').toBe('pnpm-fake')
    expect(installCall!.args, 'install 参数').toEqual(['install'])
    expect(installCall!.cwd, 'install 以隔离 profile 目录为工作目录').toBe(profileDir)
    expect(installCall!.dshHome, 'install env 定向隔离 home').toBe(dshHome)
    expect(installCall!.cloned, '克隆已先于 install 落位').toBe(true)
    expect(installCall!.nodeModulesCleaned, '克隆来的 node_modules 已在 install 前清理').toBe(true)
    expect(removes.map((c) => [c.bin, ...c.args]), 'remove 六包按序').toEqual(
      SIX_PKGS.map((pkg) => ['dsh-fake', 'plugin', '--profile', 'web', 'remove', pkg]),
    )
    const add = fake.calls.at(-1)!
    expect([add.bin, ...add.args], 'add 以 file: 前缀指向 bundle 目录').toEqual(['dsh-fake', 'plugin', '--profile', 'web', 'add', `file:${bundleDir}`])
    for (const call of fake.calls.slice(1)) {
      expect(call.dshHome, 'dsh 命令 env 定向隔离 home').toBe(dshHome)
    }
  })

  it('隔离 home 在场（非新克隆）→ 不执行 pnpm install，直接安装', async () => {
    const { sourceHome, dshHome } = makeSourceHome()
    const fake = fakeExecFile()
    const deps = depsWith(
      { TEST_HOST_SOURCE_HOME: sourceHome, TEST_HOST_DSH_BIN: 'dsh-fake', TEST_HOST_PNPM_BIN: 'pnpm-fake' },
      fake.fn,
    )
    // 首跑建 home（install 被记账），次跑 home 在场——install 不再出现
    await provisionIsolatedProfile(deps, { dshHome, bin: 'dsh-fake', pnpmBin: 'pnpm-fake', bundleDir: 'b' })
    expect(fake.calls.some((c) => c.bin === 'pnpm-fake'), '首跑 install 在账').toBe(true)
    const second = fakeExecFile()
    await provisionIsolatedProfile(depsWith({ TEST_HOST_DSH_BIN: 'dsh-fake', TEST_HOST_PNPM_BIN: 'pnpm-fake' }, second.fn), {
      dshHome,
      bin: 'dsh-fake',
      pnpmBin: 'pnpm-fake',
      bundleDir: 'b',
    })
    expect(second.calls.some((c) => c.bin === 'pnpm-fake'), 'home 在场不再重建（install 零记账）').toBe(false)
  })
})

describe('remove 失败分类（AC 二）', () => {
  it('remove 非零退出 → 中止、不执行 add、完整 stderr 在账', async () => {
    const { sourceHome, dshHome } = makeSourceHome()
    const virtualStoreErr =
      'ERR_PNPM_UNEXPECTED_VIRTUAL_STORE: node_modules currently symlinked from ...source-home\\profiles\\web\\node_modules\\.pnpm, pnpm now wants to use ...home\\profiles\\web\\node_modules\\.pnpm'
    const recorded: string[][] = []
    const deps = depsWith({ TEST_HOST_SOURCE_HOME: sourceHome, TEST_HOST_PNPM_BIN: 'pnpm-fake' }, execFileReplaying(virtualStoreErr, recorded))
    await expect(installPackages(deps, { bin: 'dsh-fake', dshHome, bundleDir: 'b', profileDir: join(sourceHome, 'profiles', 'web') })).rejects.toThrow(
      /ERR_PNPM_UNEXPECTED_VIRTUAL_STORE/,
    )
    expect(recorded.filter((a) => a.includes('add')), '中止：零 add 调用').toHaveLength(0)
    expect(recorded.filter((a) => a.includes('remove')).length, '首个 remove 即中止（不继续五件）').toBe(1)
  })
})

describe('remove 在场过滤（AC 二）', () => {
  /** 造在场夹具：克隆好的隔离 home，profile package.json dependencies 键集由入参指定 */
  function makeClonedHome(depKeys: string[]): { dshHome: string; profileDir: string } {
    const root = mkdtempSync(join(tmpdir(), 'test-host-remove-skip-'))
    tempRoots.push(root)
    const dshHome = join(root, 'home')
    const profileDir = join(dshHome, 'profiles', 'web')
    mkdirSync(profileDir, { recursive: true })
    writeFileSync(
      join(profileDir, 'package.json'),
      `${JSON.stringify({ dependencies: Object.fromEntries(depKeys.map((pkg) => [pkg, '0.0.0'])) })}\n`,
      'utf8',
    )
    return { dshHome, profileDir }
  }

  it('dependencies 内在场的包才 remove（仅 forge 在场 → 恰一次 remove，随后 add）', async () => {
    const { dshHome, profileDir } = makeClonedHome(['@dsh-forge/forge'])
    const fake = fakeExecFile()
    const deps = depsWith({ TEST_HOST_DSH_BIN: 'dsh-fake' }, fake.fn)
    const res = await installPackages(deps, { bin: 'dsh-fake', dshHome, bundleDir: 'b', profileDir })
    expect(res.installed).toBe(true)
    const removes = fake.calls.filter((c) => c.args.includes('remove'))
    expect(removes.map((c) => [c.bin, ...c.args]), '仅对 dependencies 在场的 forge 调用 remove').toEqual([
      ['dsh-fake', 'plugin', '--profile', 'web', 'remove', '@dsh-forge/forge'],
    ])
    expect(fake.calls.filter((c) => c.args.includes('add')), 'remove 后执行 add').toHaveLength(1)
  })

  it('dependencies 不含的包跳过 remove（零 remove，仍 add 完整 bundle）', async () => {
    const { dshHome, profileDir } = makeClonedHome([])
    const fake = fakeExecFile()
    const deps = depsWith({ TEST_HOST_DSH_BIN: 'dsh-fake' }, fake.fn)
    const res = await installPackages(deps, { bin: 'dsh-fake', dshHome, bundleDir: 'b', profileDir })
    expect(res.installed).toBe(true)
    expect(fake.calls.filter((c) => c.args.includes('remove')), '不在场条目零 remove（清场目的已达成）').toHaveLength(0)
    expect(fake.calls.filter((c) => c.args.includes('add')), 'add 在账').toHaveLength(1)
  })

  it('profileDepKeys 判定面（package.json 缺席 / 无 dependencies → 空集）', () => {
    const absent = mkdtempSync(join(tmpdir(), 'test-host-depkeys-'))
    tempRoots.push(absent)
    expect(profileDepKeys(realDeps, absent), 'package.json 缺席 → 空集').toEqual(new Set())
    writeFileSync(join(absent, 'package.json'), '{}\n', 'utf8')
    expect(profileDepKeys(realDeps, absent), '无 dependencies 字段 → 空集').toEqual(new Set())
  })
})

describe('跳过安装判定（spec 一.16——锚内容哈希，不以解析路径在出包目录为前提）', () => {
  /** 造已装夹具：隔离 profile dependencies 六包 + node_modules 内六包已装实体副本 + 出包 bundle 同内容 */
  function makeInstalledFixture(): { dshHome: string; profileDir: string; bundleDir: string; installedDirOf: (pkg: string) => string } {
    const root = mkdtempSync(join(tmpdir(), 'test-host-skip-install-'))
    tempRoots.push(root)
    const dshHome = join(root, 'home')
    const profileDir = join(dshHome, 'profiles', 'web')
    const bundleDir = join(root, 'out', 'abc123def456', 'bundle')
    mkdirSync(profileDir, { recursive: true })
    writeFileSync(
      join(profileDir, 'package.json'),
      `${JSON.stringify({ dependencies: Object.fromEntries(SIX_PKGS.map((pkg) => [pkg, '0.0.0'])) })}\n`,
      'utf8',
    )
    for (const pkg of SIX_PKGS) {
      const short = pkg.slice('@dsh-forge/'.length)
      const bundlePkg = pkg === '@dsh-forge/forge' ? bundleDir : join(bundleDir, 'members', short)
      for (const dir of [bundlePkg, join(profileDir, 'node_modules', '@dsh-forge', short)]) {
        mkdirSync(join(dir, 'dist'), { recursive: true })
        writeFileSync(join(dir, 'package.json'), `${JSON.stringify({ version: '0.0.0', exports: { '.': './dist/index.js' } })}\n`, 'utf8')
        writeFileSync(join(dir, 'dist', 'index.js'), `content:${pkg}`, 'utf8')
      }
    }
    return { dshHome, profileDir, bundleDir, installedDirOf: (pkg) => join(profileDir, 'node_modules', '@dsh-forge', pkg.slice('@dsh-forge/'.length)) }
  }

  it('六包已装物内容哈希与出包逐包一致 → 零安装命令（installed=false）', async () => {
    const { dshHome, profileDir, bundleDir } = makeInstalledFixture()
    const fake = fakeExecFile()
    const deps = depsWith({ TEST_HOST_DSH_BIN: 'dsh-fake' }, fake.fn)
    const res = await installPackages(deps, { bin: 'dsh-fake', dshHome, bundleDir, profileDir })
    expect(res.installed, '全一致 → 跳过安装').toBe(false)
    expect(fake.calls, '零安装命令（零 remove 零 add）').toHaveLength(0)
  })

  it('任一包已装物与出包不一致 → 执行安装（remove + add 在账）', async () => {
    const { dshHome, profileDir, bundleDir, installedDirOf } = makeInstalledFixture()
    writeFileSync(join(installedDirOf('@dsh-forge/knowledge'), 'dist', 'index.js'), 'drifted:knowledge', 'utf8')
    const fake = fakeExecFile()
    const deps = depsWith({ TEST_HOST_DSH_BIN: 'dsh-fake' }, fake.fn)
    const res = await installPackages(deps, { bin: 'dsh-fake', dshHome, bundleDir, profileDir })
    expect(res.installed, '一包不一致 → 执行安装').toBe(true)
    expect(fake.calls.filter((c) => c.args.includes('remove')).length, '六包 remove 在账').toBe(6)
    expect(fake.calls.filter((c) => c.args.includes('add')), 'add 在账').toHaveLength(1)
  })
})

describe('resolvePnpmBin', () => {
  it('TEST_HOST_PNPM_BIN 置位即取该值', () => {
    expect(resolvePnpmBin(depsWith({ TEST_HOST_PNPM_BIN: 'C:\\tools\\pnpm.cmd' }, null))).toBe('C:\\tools\\pnpm.cmd')
  })
  it('PATH 上按 PATHEXT 垫片解析命中', () => {
    const root = mkdtempSync(join(tmpdir(), 'test-host-pnpm-bin-'))
    tempRoots.push(root)
    writeFileSync(join(root, 'pnpm.cmd'), '@echo off\r\n', 'utf8')
    const hit = resolvePnpmBin(depsWith({ PATH: root, PATHEXT: '.COM;.EXE;.BAT;.CMD' }, null))
    expect(hit.toLowerCase(), 'PATH 上按 PATHEXT 垫片解析命中（大小写不敏感比较）').toBe(join(root, 'pnpm.cmd').toLowerCase())
  })
  it('全程未命中 → 抛错并提示 TEST_HOST_PNPM_BIN', () => {
    expect(() => resolvePnpmBin(depsWith({ PATH: '' }, null))).toThrow(/TEST_HOST_PNPM_BIN/)
  })
})
