// 安装链单测（fix-1——克隆的隔离 profile 内 pnpm 拒绝操作）。
// AC 一（调用序）：克隆 → 清理克隆来的 node_modules → 隔离 profile 目录 pnpm install
// → remove 六包 → file: add——execFile 替身逐条记账 + 记账时点文件系统探针断言。
// AC 二（remove 分类）：虚拟仓库错误（ERR_PNPM_UNEXPECTED_VIRTUAL_STORE）→ 中止且不 add、
// 完整 stderr 在账；「依赖不存在」（ERR_PNPM_CANNOT_REMOVE_MISSING_DEPS）→ 继续到 add。
// 外部依赖（fs / env / execFile / platform）经 deps 注入替身，不起真宿主、零真 pnpm。
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import {
  MISSING_DEPS_ERROR,
  installPackages,
  isMissingDepsRemoveError,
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

/** 记账型失败回放替身（remove 每次非零——完整 stderr 经回调 err 携带） */
function execFileReplaying(
  stderr: string,
  calls: string[][],
): (bin: string, args: readonly string[], opts: unknown, cb: (err: Error & { code: number; stderr: string } | null) => void) => void {
  return (bin, args, _opts, cb) => {
    calls.push([bin, ...args])
    const err = new Error('spawn failed') as Error & { code: number; stderr: string }
    err.code = 1
    err.stderr = stderr
    cb(err)
  }
}

/** 造源 home 夹具：profiles/web 带克隆来的 node_modules（携带源虚拟仓库残留物） */
function makeSourceHome(): { sourceHome: string; dshHome: string } {
  const root = mkdtempSync(join(tmpdir(), 'test-host-install-'))
  tempRoots.push(root)
  const sourceHome = join(root, 'source-home')
  const dshHome = join(root, 'home')
  const profile = join(sourceHome, 'profiles', 'web')
  mkdirSync(join(profile, 'node_modules'), { recursive: true })
  writeFileSync(join(profile, 'package.json'), '{}\n', 'utf8')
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
  it('remove 报虚拟仓库错误 → 中止、不执行 add、完整 stderr 在账', async () => {
    const { sourceHome, dshHome } = makeSourceHome()
    const virtualStoreErr =
      'ERR_PNPM_UNEXPECTED_VIRTUAL_STORE: node_modules currently symlinked from ...source-home\\profiles\\web\\node_modules\\.pnpm, pnpm now wants to use ...home\\profiles\\web\\node_modules\\.pnpm'
    const recorded: string[][] = []
    const deps = depsWith({ TEST_HOST_SOURCE_HOME: sourceHome, TEST_HOST_PNPM_BIN: 'pnpm-fake' }, execFileReplaying(virtualStoreErr, recorded))
    await expect(installPackages(deps, { bin: 'dsh-fake', dshHome, bundleDir: 'b', profileDir: join(dshHome, 'profiles', 'web') })).rejects.toThrow(
      /ERR_PNPM_UNEXPECTED_VIRTUAL_STORE/,
    )
    expect(recorded.filter((a) => a.includes('add')), '中止：零 add 调用').toHaveLength(0)
    expect(recorded.filter((a) => a.includes('remove')).length, '首个 remove 即中止（不继续五件）').toBe(1)
  })

  it('remove 报依赖不存在 → 视为已达成，继续到 add', async () => {
    const { sourceHome, dshHome } = makeSourceHome()
    const recorded: string[][] = []
    const missingDepsErr = `${MISSING_DEPS_ERROR}: Cannot remove ... it does not exist`
    const exec = (bin: string, args: readonly string[], opts: unknown, cb: (err: Error & { code: number; stderr: string } | null, value?: { stdout: string; stderr: string }) => void): void => {
      recorded.push([bin, ...args])
      if (!args.includes('remove')) {
        cb(null, { stdout: '', stderr: '' })
        return
      }
      const err = new Error('spawn failed') as Error & { code: number; stderr: string }
      err.code = 1
      err.stderr = missingDepsErr
      cb(err)
    }
    const deps = depsWith({ TEST_HOST_SOURCE_HOME: sourceHome, TEST_HOST_PNPM_BIN: 'pnpm-fake' }, exec)
    const res = await installPackages(deps, { bin: 'dsh-fake', dshHome, bundleDir: 'b', profileDir: join(dshHome, 'profiles', 'web') })
    expect(res.installed, 'missing-deps 容忍 → 安装完成').toBe(true)
    expect(recorded.filter((a) => a.includes('add')), 'add 在账').toHaveLength(1)
  })

  it('isMissingDepsRemoveError 判定面', () => {
    expect(isMissingDepsRemoveError(`boom\n${MISSING_DEPS_ERROR}: x`)).toBe(true)
    expect(isMissingDepsRemoveError('ERR_PNPM_UNEXPECTED_VIRTUAL_STORE: ...')).toBe(false)
    expect(isMissingDepsRemoveError('')).toBe(false)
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
