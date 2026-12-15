// 安装链单测（fix-2——remove 清场改为按 profile package.json 在场跳过，不解析 stderr）。
// AC 一（调用序）：克隆 → 清理克隆来的 node_modules → 隔离 profile 目录 pnpm install
// → remove dependencies 在场条目 → file: add——execFile 替身逐条记账 + 记账时点文件系统
// 探针断言。AC 二（remove 在场过滤）：dependencies 不含某包 → 该包零 remove（清场目的
// 已达成）；remove 非零一律中止、不 add、完整 stderr 在账。
// 外部依赖（fs / env / execFile / platform）经 deps 注入替身，不起真宿主、零真 pnpm。
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import {
  installPackages,
  pickFreePort,
  profileDepKeys,
  provisionIsolatedProfile,
  readState,
  realDeps,
  resolvePnpmBin,
  upOne,
  verifyStartup,
} from '../../../scripts/test-host.mjs'

const tempRoots: string[] = []

afterAll(() => {
  for (const root of tempRoots) rmSync(root, { recursive: true, force: true })
})

/** execFile 替身契约面（回调形态——生产闭包 promisify 包装承接；null = 不触 execFile 的用例位） */
type ExecFileFake = (
  bin: string,
  args: readonly string[],
  opts: { cwd?: string; env?: Record<string, string> },
  cb: (
    err: (Error & { code: number; stderr: string }) | null,
    value?: { stdout: string; stderr: string },
  ) => void,
) => void

/** deps 替身 → HostDeps 注入位（替身按消费面构造——观察面成员与真实句柄单向断言桥，
 *  免 unknown 双跳；真实运行期行为沿 spread 的 realDeps 句柄保留） */
function asHostDeps<D>(deps: D): typeof realDeps {
  return deps as typeof realDeps
}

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
  const fn = (
    bin: string,
    args: readonly string[],
    opts: { cwd?: string; env?: Record<string, string> },
    cb: (
      err: (Error & { code: number; stderr: string }) | null,
      value?: { stdout: string; stderr: string },
    ) => void,
  ): void => {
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
): (
  bin: string,
  args: readonly string[],
  opts: { cwd?: string; env?: Record<string, string> },
  cb: (
    err: (Error & { code: number; stderr: string }) | null,
    value?: { stdout: string; stderr: string },
  ) => void,
) => void {
  return (bin, args, _opts, cb) => {
    calls.push([bin, ...args])
    if (!args.includes('remove')) {
      cb(null, { stdout: '', stderr: '' })
      return
    }
    const err = new Error('spawn failed') as Error & {
      code: number
      stderr: string
    }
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
  writeFileSync(
    join(profile, 'package.json'),
    `${JSON.stringify({ dependencies: Object.fromEntries(SIX_PKGS.map((pkg) => [pkg, '0.0.0'])) })}\n`,
    'utf8',
  )
  writeFileSync(
    join(profile, 'node_modules', '.modules.yaml'),
    'virtualStoreDir: Z:\\elsewhere\n',
    'utf8',
  )
  return { sourceHome, dshHome }
}

/** 注入 deps：真实 fs + env 覆盖 + execFile 替身（win32 形态与真机一致） */
function depsWith(env: Record<string, string>, execFile: ExecFileFake | null) {
  return asHostDeps({
    ...realDeps,
    fs: realDeps.fs,
    env: { ...realDeps.env, ...env },
    platform: 'win32' as NodeJS.Platform,
    execFile,
  })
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
      {
        TEST_HOST_SOURCE_HOME: sourceHome,
        TEST_HOST_DSH_BIN: 'dsh-fake',
        TEST_HOST_PNPM_BIN: 'pnpm-fake',
      },
      fake.fn,
    )
    const res = await provisionIsolatedProfile(deps, {
      dshHome,
      bin: 'dsh-fake',
      pnpmBin: 'pnpm-fake',
      bundleDir,
    })
    expect(res.installed, '六包未装 → 执行安装').toBe(true)
    // 账面：1 install + 6 remove + 1 add
    expect(fake.calls, '账面 8 条').toHaveLength(8)
    const [installCall, ...removes] = fake.calls.slice(0, -1) // 末条为 add，单列断言
    expect(installCall!.bin, 'install 走 pnpm 入口').toBe('pnpm-fake')
    expect(installCall!.args, 'install 参数').toEqual(['install'])
    expect(installCall!.cwd, 'install 以隔离 profile 目录为工作目录').toBe(
      profileDir,
    )
    expect(installCall!.dshHome, 'install env 定向隔离 home').toBe(dshHome)
    expect(installCall!.cloned, '克隆已先于 install 落位').toBe(true)
    expect(
      installCall!.nodeModulesCleaned,
      '克隆来的 node_modules 已在 install 前清理',
    ).toBe(true)
    expect(
      removes.map((c) => [c.bin, ...c.args]),
      'remove 六包按序',
    ).toEqual(
      SIX_PKGS.map((pkg) => [
        'dsh-fake',
        'plugin',
        '--profile',
        'web',
        'remove',
        pkg,
      ]),
    )
    const add = fake.calls.at(-1)!
    expect([add.bin, ...add.args], 'add 以 file: 前缀指向 bundle 目录').toEqual(
      ['dsh-fake', 'plugin', '--profile', 'web', 'add', `file:${bundleDir}`],
    )
    for (const call of fake.calls.slice(1)) {
      expect(call.dshHome, 'dsh 命令 env 定向隔离 home').toBe(dshHome)
    }
  })

  it('隔离 home 在场（非新克隆）→ 不执行 pnpm install，直接安装', async () => {
    const { sourceHome, dshHome } = makeSourceHome()
    const fake = fakeExecFile()
    const deps = depsWith(
      {
        TEST_HOST_SOURCE_HOME: sourceHome,
        TEST_HOST_DSH_BIN: 'dsh-fake',
        TEST_HOST_PNPM_BIN: 'pnpm-fake',
      },
      fake.fn,
    )
    // 首跑建 home（install 被记账），次跑 home 在场——install 不再出现
    await provisionIsolatedProfile(deps, {
      dshHome,
      bin: 'dsh-fake',
      pnpmBin: 'pnpm-fake',
      bundleDir: 'b',
    })
    expect(
      fake.calls.some((c) => c.bin === 'pnpm-fake'),
      '首跑 install 在账',
    ).toBe(true)
    const second = fakeExecFile()
    await provisionIsolatedProfile(
      depsWith(
        { TEST_HOST_DSH_BIN: 'dsh-fake', TEST_HOST_PNPM_BIN: 'pnpm-fake' },
        second.fn,
      ),
      {
        dshHome,
        bin: 'dsh-fake',
        pnpmBin: 'pnpm-fake',
        bundleDir: 'b',
      },
    )
    expect(
      second.calls.some((c) => c.bin === 'pnpm-fake'),
      'home 在场不再重建（install 零记账）',
    ).toBe(false)
  })
})

describe('remove 失败分类（AC 二）', () => {
  it('remove 非零退出 → 中止、不执行 add、完整 stderr 在账', async () => {
    const { sourceHome, dshHome } = makeSourceHome()
    const virtualStoreErr =
      'ERR_PNPM_UNEXPECTED_VIRTUAL_STORE: node_modules currently symlinked from ...source-home\\profiles\\web\\node_modules\\.pnpm, pnpm now wants to use ...home\\profiles\\web\\node_modules\\.pnpm'
    const recorded: string[][] = []
    const deps = depsWith(
      { TEST_HOST_SOURCE_HOME: sourceHome, TEST_HOST_PNPM_BIN: 'pnpm-fake' },
      execFileReplaying(virtualStoreErr, recorded),
    )
    await expect(
      installPackages(deps, {
        bin: 'dsh-fake',
        dshHome,
        bundleDir: 'b',
        profileDir: join(sourceHome, 'profiles', 'web'),
      }),
    ).rejects.toThrow(/ERR_PNPM_UNEXPECTED_VIRTUAL_STORE/)
    expect(
      recorded.filter((a) => a.includes('add')),
      '中止：零 add 调用',
    ).toHaveLength(0)
    expect(
      recorded.filter((a) => a.includes('remove')).length,
      '首个 remove 即中止（不继续五件）',
    ).toBe(1)
  })
})

describe('remove 在场过滤（AC 二）', () => {
  /** 造在场夹具：克隆好的隔离 home，profile package.json dependencies 键集由入参指定 */
  function makeClonedHome(depKeys: string[]): {
    dshHome: string
    profileDir: string
  } {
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
    const res = await installPackages(deps, {
      bin: 'dsh-fake',
      dshHome,
      bundleDir: 'b',
      profileDir,
    })
    expect(res.installed).toBe(true)
    const removes = fake.calls.filter((c) => c.args.includes('remove'))
    expect(
      removes.map((c) => [c.bin, ...c.args]),
      '仅对 dependencies 在场的 forge 调用 remove',
    ).toEqual([
      ['dsh-fake', 'plugin', '--profile', 'web', 'remove', '@dsh-forge/forge'],
    ])
    expect(
      fake.calls.filter((c) => c.args.includes('add')),
      'remove 后执行 add',
    ).toHaveLength(1)
  })

  it('dependencies 不含的包跳过 remove（零 remove，仍 add 完整 bundle）', async () => {
    const { dshHome, profileDir } = makeClonedHome([])
    const fake = fakeExecFile()
    const deps = depsWith({ TEST_HOST_DSH_BIN: 'dsh-fake' }, fake.fn)
    const res = await installPackages(deps, {
      bin: 'dsh-fake',
      dshHome,
      bundleDir: 'b',
      profileDir,
    })
    expect(res.installed).toBe(true)
    expect(
      fake.calls.filter((c) => c.args.includes('remove')),
      '不在场条目零 remove（清场目的已达成）',
    ).toHaveLength(0)
    expect(
      fake.calls.filter((c) => c.args.includes('add')),
      'add 在账',
    ).toHaveLength(1)
  })

  it('profileDepKeys 判定面（package.json 缺席 / 无 dependencies → 空集）', () => {
    const absent = mkdtempSync(join(tmpdir(), 'test-host-depkeys-'))
    tempRoots.push(absent)
    expect(
      profileDepKeys(realDeps, absent),
      'package.json 缺席 → 空集',
    ).toEqual(new Set())
    writeFileSync(join(absent, 'package.json'), '{}\n', 'utf8')
    expect(
      profileDepKeys(realDeps, absent),
      '无 dependencies 字段 → 空集',
    ).toEqual(new Set())
  })
})

describe('跳过安装判定（spec 一.16——锚内容哈希，不以解析路径在出包目录为前提）', () => {
  /** 造已装夹具：隔离 profile dependencies 六包 + node_modules 内六包已装实体副本 + 出包 bundle 同内容 */
  function makeInstalledFixture(): {
    dshHome: string
    profileDir: string
    bundleDir: string
    installedDirOf: (pkg: string) => string
  } {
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
      const bundlePkg =
        pkg === '@dsh-forge/forge'
          ? bundleDir
          : join(bundleDir, 'members', short)
      for (const dir of [
        bundlePkg,
        join(profileDir, 'node_modules', '@dsh-forge', short),
      ]) {
        mkdirSync(join(dir, 'dist'), { recursive: true })
        writeFileSync(
          join(dir, 'package.json'),
          `${JSON.stringify({ version: '0.0.0', exports: { '.': './dist/index.js' } })}\n`,
          'utf8',
        )
        writeFileSync(join(dir, 'dist', 'index.js'), `content:${pkg}`, 'utf8')
      }
    }
    return {
      dshHome,
      profileDir,
      bundleDir,
      installedDirOf: (pkg) =>
        join(
          profileDir,
          'node_modules',
          '@dsh-forge',
          pkg.slice('@dsh-forge/'.length),
        ),
    }
  }

  it('六包已装物内容哈希与出包逐包一致 → 零安装命令（installed=false）', async () => {
    const { dshHome, profileDir, bundleDir } = makeInstalledFixture()
    const fake = fakeExecFile()
    const deps = depsWith({ TEST_HOST_DSH_BIN: 'dsh-fake' }, fake.fn)
    const res = await installPackages(deps, {
      bin: 'dsh-fake',
      dshHome,
      bundleDir,
      profileDir,
    })
    expect(res.installed, '全一致 → 跳过安装').toBe(false)
    expect(fake.calls, '零安装命令（零 remove 零 add）').toHaveLength(0)
  })

  it('任一包已装物与出包不一致 → 执行安装（remove + add 在账）', async () => {
    const { dshHome, profileDir, bundleDir, installedDirOf } =
      makeInstalledFixture()
    writeFileSync(
      join(installedDirOf('@dsh-forge/knowledge'), 'dist', 'index.js'),
      'drifted:knowledge',
      'utf8',
    )
    const fake = fakeExecFile()
    const deps = depsWith({ TEST_HOST_DSH_BIN: 'dsh-fake' }, fake.fn)
    const res = await installPackages(deps, {
      bin: 'dsh-fake',
      dshHome,
      bundleDir,
      profileDir,
    })
    expect(res.installed, '一包不一致 → 执行安装').toBe(true)
    expect(
      fake.calls.filter((c) => c.args.includes('remove')).length,
      '六包 remove 在账',
    ).toBe(6)
    expect(
      fake.calls.filter((c) => c.args.includes('add')),
      'add 在账',
    ).toHaveLength(1)
  })
})

describe('resolvePnpmBin', () => {
  it('TEST_HOST_PNPM_BIN 置位即取该值', () => {
    expect(
      resolvePnpmBin(
        depsWith({ TEST_HOST_PNPM_BIN: 'C:\\tools\\pnpm.cmd' }, null),
      ),
    ).toBe('C:\\tools\\pnpm.cmd')
  })
  it('PATH 上按 PATHEXT 垫片解析命中', () => {
    const root = mkdtempSync(join(tmpdir(), 'test-host-pnpm-bin-'))
    tempRoots.push(root)
    writeFileSync(join(root, 'pnpm.cmd'), '@echo off\r\n', 'utf8')
    const hit = resolvePnpmBin(
      depsWith({ PATH: root, PATHEXT: '.COM;.EXE;.BAT;.CMD' }, null),
    )
    expect(
      hit.toLowerCase(),
      'PATH 上按 PATHEXT 垫片解析命中（大小写不敏感比较）',
    ).toBe(join(root, 'pnpm.cmd').toLowerCase())
  })
  it('全程未命中 → 抛错并提示 TEST_HOST_PNPM_BIN', () => {
    expect(() => resolvePnpmBin(depsWith({ PATH: '' }, null))).toThrow(
      /TEST_HOST_PNPM_BIN/,
    )
  })
})

// ── up 状态机（fix-5 缺陷 B：宿主 stdio 直写日志文件 + unref，upOne 打印 JSON 后自返） ────

const MEMBER_SHORTS = [
  'project',
  'spec',
  'task-loop',
  'expert-squad',
  'knowledge',
]

describe('up 状态机（替身装配——零真宿主、零真 pnpm、零真 dsh）', () => {
  /** 造夹具：最小源仓（六包）+ 源 home（profiles/web 在场） */
  function makeUpFixture(): {
    root: string
    worktreeRoot: string
    sourceHome: string
  } {
    const root = mkdtempSync(join(tmpdir(), 'test-host-upone-'))
    tempRoots.push(root)
    const worktreeRoot = join(root, 'worktree')
    const forgeDir = join(worktreeRoot, 'plugins', 'forge')
    mkdirSync(join(forgeDir, 'dist'), { recursive: true })
    writeFileSync(
      join(forgeDir, 'dist', 'index.js'),
      'export const forge = 1\n',
    )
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
      writeFileSync(
        join(dir, 'dist', 'index.js'),
        `export const ${short} = 1\n`,
      )
      writeFileSync(
        join(dir, 'package.json'),
        `${JSON.stringify({ name: `@dsh-forge/${short}`, version: '0.1.0', main: './dist/index.js' }, null, 2)}\n`,
      )
    }
    const sourceHome = join(root, 'source-home')
    const profileDir = join(sourceHome, 'profiles', 'web')
    mkdirSync(profileDir, { recursive: true })
    writeFileSync(
      join(profileDir, 'package.json'),
      `${JSON.stringify({ dependencies: Object.fromEntries(['@dsh-forge/forge', ...MEMBER_SHORTS].map((s) => [`@dsh-forge/${s}`, '0.0.0'])) })}\n`,
    )
    return { root, worktreeRoot, sourceHome }
  }

  /** 出包替身：产出 manifest.json + bundle 布局（forge 壳在 bundleDir 根、五件在 members/） */
  function fakeAssemble() {
    const builtInto: string[] = []
    /** 出包替身返回面（assembleRelease deps 契约子面） */
    interface AssembleResult {
      treeDir: string
      bundleDir: string
      manifestPath: string
      tarballPath?: string
      warnings: string[]
    }
    const assemble = ({ outDir }: { outDir: string }): AssembleResult => {
      builtInto.push(outDir)
      mkdirSync(join(outDir, 'bundle', 'members'), { recursive: true })
      const manifest = { packages: {} as Record<string, { version: string }> }
      for (const short of ['forge', ...MEMBER_SHORTS]) {
        const pkgDir =
          short === 'forge'
            ? join(outDir, 'bundle')
            : join(outDir, 'bundle', 'members', short)
        mkdirSync(join(pkgDir, 'dist'), { recursive: true })
        writeFileSync(
          join(pkgDir, 'package.json'),
          `${JSON.stringify({ name: `@dsh-forge/${short}`, version: '0.1.0', main: './dist/index.js' })}\n`,
        )
        writeFileSync(join(pkgDir, 'dist', 'index.js'), `bundle:${short}\n`)
        manifest.packages[`@dsh-forge/${short}`] = { version: '0.1.0' }
      }
      writeFileSync(
        join(outDir, 'manifest.json'),
        `${JSON.stringify(manifest, null, 2)}\n`,
      )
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

  /** execFile 替身：记账；add 调用时把 bundle 物化为隔离 profile 的 node_modules 安装件 */
  function execFileMaterializing() {
    const calls: string[][] = []
    const fn = (
      bin: string,
      args: readonly string[],
      opts: { cwd?: string; env?: { DSH_HOME?: string } },
      cb: (
        err: (Error & { code: number; stderr: string }) | null,
        value?: { stdout: string; stderr: string },
      ) => void,
    ): void => {
      calls.push([bin, ...args])
      const fileSpec = args.find((a) => a.startsWith('file:'))
      const cwd =
        opts.cwd ??
        (opts.env?.DSH_HOME !== undefined
          ? join(opts.env.DSH_HOME, 'profiles', 'web')
          : undefined)
      if (fileSpec !== undefined && cwd !== undefined) {
        const bundleDir = fileSpec.slice('file:'.length)
        for (const short of ['forge', ...MEMBER_SHORTS]) {
          const src =
            short === 'forge' ? bundleDir : join(bundleDir, 'members', short)
          const dst = join(cwd, 'node_modules', '@dsh-forge', short)
          mkdirSync(dirname(dst), { recursive: true })
          cpSync(src, dst, { recursive: true })
        }
      }
      cb(null, { stdout: '', stderr: '' })
    }
    return { calls, fn }
  }

  it('替身子进程不触发 exit 事件，upOne 仍返回 code 0；state 记长命宿主后代 pid（fix-7）；启动 stdio 直写日志文件（非管道）且 unref', async () => {
    const { root, worktreeRoot, sourceHome } = makeUpFixture()
    const fakePack = fakeAssemble()
    const fakeExec = execFileMaterializing()
    const spawnCalls: {
      bin: string
      args: string[]
      opts: { stdio?: readonly (string | number)[] }
    }[] = []
    let unrefCount = 0
    const fakeSpawn = ((
      bin: string,
      args: readonly string[],
      opts: { stdio?: readonly (string | number)[] },
    ) => {
      spawnCalls.push({
        bin,
        args: [...args],
        opts,
      })
      return {
        pid: 424242,
        unref: () => {
          unrefCount += 1
        },
        stdout: null,
        stderr: null,
      }
    }) as typeof realDeps.spawn
    // fix-7 缺陷 A：进程快照替身——启动器 424242 已亡，其宿主后代 424999 存活且命令行
    // 含 --profile web 与端口；state/payload 记的是后代 pid 而非启动器
    const fakeChildProcesses = (): {
      pid: number
      name: string
      commandLine: string
    }[] => [
      {
        pid: 424999,
        name: 'DSH Desktop.exe',
        commandLine: `"DSH Desktop.exe" bin.js --profile web --no-open --port ${String(FIXED_PORT)}`,
      },
    ]
    // net 替身：固定端口取号（fix-6——listen(0, '127.0.0.1') 后即取 address().port 关服务器）
    const FIXED_PORT = 4321
    const fakeNet = {
      createServer: () => ({
        once: (_evt: string, cb: () => void) => {
          void cb
        },
        listen: (_port: number, _host: string, cb: () => void) => {
          cb()
        },
        address: (): { port: number } => ({ port: FIXED_PORT }),
        close: () => {},
      }),
    }
    // 替身时钟 + 校验窗节拍：首个 sleep 拍向启动日志写上线行（宿主 stdout 直写文件的替身形态）
    let clock = 0
    let seeded = false
    const bootLog = join(
      root,
      'worktree',
      '.forge',
      'tmp',
      'test-host',
      'logs',
      'boot-0.log',
    )
    const sleep = async (): Promise<void> => {
      clock += 1000
      if (!seeded) {
        seeded = true
        appendFileSync(
          bootLog,
          `dsh web: http://127.0.0.1:${String(FIXED_PORT)}/?token=tok123\n`,
          'utf8',
        )
      }
    }
    const deps = asHostDeps({
      ...realDeps,
      env: {
        ...realDeps.env,
        TEST_HOST_SOURCE_HOME: sourceHome,
        TEST_HOST_DSH_BIN: 'dsh-fake',
        TEST_HOST_PNPM_BIN: 'pnpm-fake',
      },
      now: () => clock,
      sleep,
      spawn: fakeSpawn,
      childProcesses: fakeChildProcesses,
      pidAlive: (pid: number): boolean => pid === 424242 || pid === 424999,
      net: fakeNet,
      execFile: fakeExec.fn,
      assembleRelease: fakePack.assemble,
      platform: 'win32' as NodeJS.Platform,
    })

    const res = await upOne(deps, worktreeRoot)

    expect(
      res.code,
      `upOne 应自返 code 0（error=${res.error instanceof Error ? res.error.message : ''}）`,
    ).toBe(0)
    const payload = res.payload as {
      pid: number
      port: number
      url: string
      outDir: string
      contentHash: string
    }
    expect(
      payload.pid,
      '实例 pid = 宿主后代（非启动器 pid 424242——fix-7 缺陷 A）',
    ).toBe(424999)
    expect(payload.port, 'state 端口 = 自选固定端口（fix-6）').toBe(FIXED_PORT)
    // 启动 argv 含自选端口（身份核销判据：命令行含实例端口）
    expect(spawnCalls).toHaveLength(1)
    expect(
      spawnCalls[0]!.args,
      '启动命令形为 --profile web --no-open --port <自选端口>',
    ).toEqual(['--profile', 'web', '--no-open', '--port', String(FIXED_PORT)])
    // 启动子进程 stdio：stdout/stderr 直写日志文件 fd（非 'pipe'——管道会握住父进程事件循环）
    const stdio = spawnCalls[0]!.opts.stdio!
    expect(stdio[0]).toBe('ignore')
    expect(typeof stdio[1]).toBe('number')
    expect(typeof stdio[2]).toBe('number')
    expect(stdio.includes('pipe'), '零管道').toBe(false)
    expect(unrefCount, '子进程 unref——CLI 打印末行 JSON 后自然退出').toBe(1)
    // 出包布局：out/<哈希前 12 位>，零暂存残留
    const outRoot = join(root, 'worktree', '.forge', 'tmp', 'test-host', 'out')
    expect(readdirSync(outRoot)).toEqual([payload.contentHash.slice(0, 12)])
    expect(payload.outDir).toBe(join(outRoot, payload.contentHash.slice(0, 12)))
    // state 落盘与 payload 一致
    const stateFile = join(
      root,
      'worktree',
      '.forge',
      'tmp',
      'test-host',
      'state.json',
    )
    const state = readState(deps, stateFile)
    expect(state?.pid, 'state.json pid = 宿主后代（fix-7）').toBe(424999)
    expect(state?.port, 'state.json 端口 = 自选端口（与启动 argv 同值）').toBe(
      FIXED_PORT,
    )
    expect(state?.contentHash).toBe(payload.contentHash)
  })

  it('spec 二.6：state.json 在场而记录进程已不存在 → upOne 清掉陈旧状态后照常启动新实例', async () => {
    const { root, worktreeRoot, sourceHome } = makeUpFixture()
    const fakePack = fakeAssemble()
    const fakeExec = execFileMaterializing()
    const spawnCalls: { bin: string; args: string[] }[] = []
    const fakeSpawn = ((bin: string, args: readonly string[]) => {
      spawnCalls.push({ bin, args: [...args] })
      return { pid: 424242, unref: () => {}, stdout: null, stderr: null }
    }) as typeof realDeps.spawn
    const FIXED_PORT = 4323
    const fakeNet = {
      createServer: () => ({
        once: (_evt: string, cb: () => void) => {
          void cb
        },
        listen: (_port: number, _host: string, cb: () => void) => {
          cb()
        },
        address: (): { port: number } => ({ port: FIXED_PORT }),
        close: () => {},
      }),
    }
    let clock = 0
    let seeded = false
    const bootLog = join(
      root,
      'worktree',
      '.forge',
      'tmp',
      'test-host',
      'logs',
      'boot-0.log',
    )
    const sleep = async (): Promise<void> => {
      clock += 1000
      if (!seeded) {
        seeded = true
        appendFileSync(
          bootLog,
          `dsh web: http://127.0.0.1:${String(FIXED_PORT)}/?token=tok456\n`,
          'utf8',
        )
      }
    }
    const stateFile = join(
      root,
      'worktree',
      '.forge',
      'tmp',
      'test-host',
      'state.json',
    )
    const DEAD_PID = 777777 // 陈旧状态记录的进程——pidAlive 对它恒假
    const deps = asHostDeps({
      ...realDeps,
      env: {
        ...realDeps.env,
        TEST_HOST_SOURCE_HOME: sourceHome,
        TEST_HOST_DSH_BIN: 'dsh-fake',
        TEST_HOST_PNPM_BIN: 'pnpm-fake',
      },
      now: () => clock,
      sleep,
      spawn: fakeSpawn,
      childProcesses: (): {
        pid: number
        name: string
        commandLine: string
      }[] => [
        {
          pid: 424999,
          name: 'DSH Desktop.exe',
          commandLine: `"DSH Desktop.exe" bin.js --profile web --no-open --port ${String(FIXED_PORT)}`,
        },
      ],
      // 只有本次启动的启动器与宿主后代存活——陈旧 pid 判死
      pidAlive: (pid: number): boolean => pid === 424242 || pid === 424999,
      net: fakeNet,
      execFile: fakeExec.fn,
      assembleRelease: fakePack.assemble,
      platform: 'win32' as NodeJS.Platform,
    })
    mkdirSync(dirname(stateFile), { recursive: true })
    writeFileSync(
      stateFile,
      JSON.stringify({
        pid: DEAD_PID,
        port: 1,
        token: 'stale',
        contentHash: 'stale',
        versions: {},
        startedAt: '',
        isolatedHome: '',
        outDir: '',
        logFile: '',
      }),
      'utf8',
    )

    const res = await upOne(deps, worktreeRoot)

    expect(
      res.code,
      `陈旧状态不阻启动（error=${res.error instanceof Error ? res.error.message : ''}）`,
    ).toBe(0)
    expect(
      spawnCalls.filter((c) => c.args.includes('--profile')),
      '照常启动新实例',
    ).toHaveLength(1)
    const state = readState(deps, stateFile)
    expect(state?.pid, 'state 已被新实例覆盖（不再指向已亡进程）').toBe(424999)
    expect(state?.port).toBe(FIXED_PORT)
  })

  it('fix-7 缺陷 A 反例：启动器无存活后代 → upOne 非零退出、说明原因、不写 state，且回收本次启动的进程树', async () => {
    const { root, worktreeRoot, sourceHome } = makeUpFixture()
    const fakePack = fakeAssemble()
    const fakeExec = execFileMaterializing()
    const killCalls: string[][] = []
    const FIXED_PORT = 4322
    const fakeNet = {
      createServer: () => ({
        once: (_evt: string, cb: () => void) => {
          void cb
        },
        listen: (_port: number, _host: string, cb: () => void) => {
          cb()
        },
        address: (): { port: number } => ({ port: FIXED_PORT }),
        close: () => {},
      }),
    }
    let clock = 0
    let seeded = false
    const bootLog = join(
      root,
      'worktree',
      '.forge',
      'tmp',
      'test-host',
      'logs',
      'boot-0.log',
    )
    const sleep = async (): Promise<void> => {
      clock += 1000
      if (!seeded) {
        seeded = true
        appendFileSync(
          bootLog,
          `dsh web: http://127.0.0.1:${String(FIXED_PORT)}/?token=tok123\n`,
          'utf8',
        )
      }
    }
    // kill 观察面：killProcessTree 走 spawn('taskkill', ['/PID', pid, '/T', '/F'])——记录每次回收的目标
    const fakeSpawnFn = (
      bin: string,
      args: readonly string[],
      opts: { stdio?: readonly (string | number)[] },
    ) => {
      void bin
      void args
      void opts
      return { pid: 424242, unref: () => {}, stdout: null, stderr: null }
    }
    const spawnRecordingKills = (
      bin: string,
      args: readonly string[],
      opts: { stdio?: readonly (string | number)[] },
    ) => {
      if (bin === 'taskkill') {
        killCalls.push([...args])
        return { pid: 999999, unref: () => {}, stdout: null, stderr: null }
      }
      return fakeSpawnFn(bin, args, opts)
    }
    const deps = asHostDeps({
      ...realDeps,
      env: {
        ...realDeps.env,
        TEST_HOST_SOURCE_HOME: sourceHome,
        TEST_HOST_DSH_BIN: 'dsh-fake',
        TEST_HOST_PNPM_BIN: 'pnpm-fake',
      },
      now: () => clock,
      sleep,
      spawn: spawnRecordingKills,
      childProcesses: (): {
        pid: number
        name: string
        commandLine: string
      }[] => [],
      pidAlive: (): boolean => false,
      net: fakeNet,
      execFile: fakeExec.fn,
      assembleRelease: fakePack.assemble,
      platform: 'win32' as NodeJS.Platform,
    })

    const res = await upOne(deps, worktreeRoot)

    expect(res.code, 'upOne 非零退出（后代查找失败）').not.toBe(0)
    expect(res.error?.message ?? '', '错误报文说明原因').toMatch(
      /长命宿主进程定位失败/,
    )
    expect(
      existsSync(
        join(root, 'worktree', '.forge', 'tmp', 'test-host', 'state.json'),
      ),
      '不写指向已亡进程的状态',
    ).toBe(false)
    // 评审阻塞项：启动之后的失败出口必须回收本次启动的进程树——定位缺席时回退启动器 pid（424242）
    expect(
      killCalls.some(
        (a) => a.includes('/PID') && a.includes('424242') && a.includes('/T'),
      ),
      '回收本次启动的进程树（回退启动器 pid）',
    ).toBe(true)
  })

  it('verifyStartup 读日志文件判「未装载」——不依赖内存累积与子进程 data 事件', async () => {
    const root = mkdtempSync(join(tmpdir(), 'test-host-verify-'))
    tempRoots.push(root)
    const logFile = join(root, 'boot.log')
    writeFileSync(
      logFile,
      '未装载条目: stub @dsh-forge/manifest-missing\n',
      'utf8',
    )
    const deps = { ...realDeps } as typeof realDeps
    const verified = await verifyStartup(deps, {
      manifest: {},
      logFile,
      profileDir: join(root, 'p'),
      outDir: join(root, 'o'),
    })
    expect(verified.ok).toBe(false)
    expect(verified.violations[0]?.kind).toBe('unloaded')
  })
})

describe('pickFreePort（fix-6——net 注入替身，启动前自选空闲端口）', () => {
  it('net 替身返回固定端口 → 取号后关闭服务器', async () => {
    let closed = false
    const fakeNet = {
      createServer: () => ({
        once: (_evt: string, cb: () => void) => {
          void cb
        },
        listen: (port: number, host: string, cb: () => void) => {
          expect([port, host]).toEqual([0, '127.0.0.1'])
          cb()
        },
        address: (): { port: number } => ({ port: 56789 }),
        close: () => {
          closed = true
        },
      }),
    }
    const deps = asHostDeps({ ...realDeps, net: fakeNet })
    await expect(pickFreePort(deps)).resolves.toBe(56789)
    expect(closed, '取号后关服务器').toBe(true)
  })

  it('listen 失败（EADDRINUSE 形态）→ 抛错（不重试，按失败径退出）', async () => {
    const fakeNet = {
      createServer: () => ({
        once: (evt: string, cb: (err?: Error) => void) => {
          if (evt === 'error') cb(new Error('listen EADDRINUSE'))
        },
        listen: () => {},
        address: (): null => null,
        close: () => {},
      }),
    }
    const deps = asHostDeps({ ...realDeps, net: fakeNet })
    await expect(pickFreePort(deps)).rejects.toThrow(/EADDRINUSE/)
  })

  it('真实 net 注入（realDeps）→ 返回 1–65535 端口数字', async () => {
    const port = await pickFreePort(realDeps)
    expect(Number.isInteger(port)).toBe(true)
    expect(port).toBeGreaterThanOrEqual(1)
    expect(port).toBeLessThanOrEqual(65535)
  })
})
