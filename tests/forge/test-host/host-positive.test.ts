// 真机正向链（test-host-toolchain——host-positive.test.ts，§4.2 五步 + reclone 收口）。
// 黑盒：经 node 子进程驱动 scripts/test-host.mjs CLI，断言面 = 退出码 + 末行 JSON + 盘面。
// 门控 = vitest --mode test-host（缺省整文件 skip 留痕，不真跑——AC 一.26/一.28）。
// 出包共享：beforeAll 单次 up（首跑前删隔离 home 保克隆分支在场）；down 后状态清零，
// afterAll 收尾 down + 源 home / release 前后快照一致断言（二.15 / 一.3）。
// 映射：一.1/2/3/6/7/11–15/18（step1）、一.16/二.1/2（step2）、二.5/12（step3）、
// 二.8/10/11（step4）、二.13（step5）、一.10（reclone）。
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  HOME_DIR,
  OUT_ROOT,
  PROFILE_DIR,
  REAL_MACHINE,
  STATE_FILE,
  SIX_PKGS,
  TEST_HOST_DIR,
  WORKTREE_ROOT,
  emptySnapshot,
  parseLastJson,
  isInstanceInfo,
  pidAlive,
  preflightCommitCharge,
  resolveTestSourceHome,
  runCli,
  scanForeignJunctions,
  realDeps,
  resolveInstalledPkgDir,
  snapshotSourceHome,
  snapshotTree,
  sourceHomeDiff,
  treeDiff,
  waitPidGone,
  writeForensics,
  type ArgvLine,
  type InstanceInfo,
  type SourceHomeSnapshot,
  type TreeSnapshot,
} from './support.js'
import { packageContentHash } from '../../../scripts/test-host.mjs'

// ── 安装账筛选契约（缺省模式单测面 + 真机断言共用） ─────────────────────────
// 账本行形如 ['plugin', '--profile', 'web', 'remove', '<包>']——verb 判 argv[3]，包名取 argv[4]
const pluginLinesOf = (account: ArgvLine[]): ArgvLine[] =>
  account.filter((l) => l.argv[0] === 'plugin')
const verbLinesOf = (lines: ArgvLine[], verb: string): ArgvLine[] =>
  lines.filter((l) => l.argv[3] === verb)

describe('安装账筛选：argv 下标契约（plugin --profile web <verb> <pkg>）', () => {
  it('remove / add 判 argv[3]，包名与路径取 argv[4]（真实账本行形态）', () => {
    const account: ArgvLine[] = [
      {
        argv: ['plugin', '--profile', 'web', 'remove', '@dsh-forge/forge'],
        dshHome: null,
      },
      {
        argv: ['plugin', '--profile', 'web', 'remove', '@dsh-forge/task-loop'],
        dshHome: null,
      },
      {
        argv: [
          'plugin',
          '--profile',
          'web',
          'add',
          'file:Z:\\x\\out\\abc123\\bundle',
        ],
        dshHome: null,
      },
      {
        argv: ['--profile', 'web', '--no-open', '--port', '3456'],
        dshHome: 'Z:\\h',
      },
    ]
    const plugin = pluginLinesOf(account)
    expect(
      plugin.map((l) => l.argv).length,
      'plugin 行恰三条（两 remove 一 add）',
    ).toBe(3)
    expect(
      verbLinesOf(plugin, 'remove').map((l) => l.argv[4]),
      'remove 包名 = argv[4]',
    ).toEqual(['@dsh-forge/forge', '@dsh-forge/task-loop'])
    expect(
      verbLinesOf(plugin, 'add').map((l) => l.argv[4]),
      'add 源 = argv[4]',
    ).toEqual(['file:Z:\\x\\out\\abc123\\bundle'])
    // 反例锚：argv[1] 是 --profile 而非 verb——下标用错必然筛空（断言可红性锚）
    expect(
      verbLinesOf(plugin, 'remove').map((l) => l.argv[1]),
      'argv[1] 恒为 --profile',
    ).toEqual(['--profile', '--profile'])
  })
  it('零 dsh 调用的运行账本为空——本步筛出零安装命令', () => {
    expect(pluginLinesOf([]), '空账本筛空').toEqual([])
    expect(
      pluginLinesOf([
        {
          argv: ['--profile', 'web', '--no-open', '--port', '1'],
          dshHome: null,
        },
      ]),
      '仅启动无安装行',
    ).toEqual([])
  })
})

describe.skipIf(!REAL_MACHINE)(
  '真机正向链：up → 再次 up → status → down → status',
  () => {
    let firstUp: InstanceInfo | null = null
    /** step1（beforeAll）那次 up 自身的 dsh 调用账——只读本步运行 */
    let step1ArgvLog: ArgvLine[] = []
    let sourceHomeSnapshot: SourceHomeSnapshot | null = null
    let releaseSnapshot: TreeSnapshot = emptySnapshot()
    let sourceHome: string | null = null
    /** 安装前隔离 profile dependencies 键集（克隆源即安装前面——remove 在场过滤的判据面） */
    let preInstallDepKeys: string[] = []

    beforeAll(async () => {
      preflightCommitCharge()
      // 首跑克隆分支前提（一.6）：清残留实例态与隔离 home，克隆分支必然在场
      runCli(['down'])
      rmSync(HOME_DIR, { recursive: true, force: true })
      rmSync(STATE_FILE, { force: true })
      sourceHome = resolveTestSourceHome()
      if (sourceHome !== null) {
        preInstallDepKeys = Object.keys(
          (
            JSON.parse(
              readFileSync(
                join(sourceHome, 'profiles', 'web', 'package.json'),
                'utf8',
              ),
            ) as { dependencies?: Record<string, string> }
          ).dependencies ?? {},
        )
      }
      // 二-15（fix-6）：采集面 = profiles/web 清单+mtime、forge.db 主文件 mtime、顶层目录清单
      sourceHomeSnapshot =
        sourceHome !== null ? snapshotSourceHome(sourceHome) : null
      releaseSnapshot = snapshotTree(join(WORKTREE_ROOT, 'release'))
      // ① up（首跑：克隆 + 安装 + 启动 + 校验）
      const res = runCli(['up'])
      if (res.code !== 0) {
        const pointer = writeForensics('positive-up1', res.stdout, res.stderr)
        throw new Error(
          `step1 up 非零退出（exit=${String(res.code)}）——取证 ${pointer}\n${res.stderr.slice(-2000)}`,
        )
      }
      const parsed = parseLastJson(res.stdout, 'step1 up')
      if (!isInstanceInfo(parsed)) throw new Error('step1 up 末行不是实例 JSON')
      firstUp = parsed
      step1ArgvLog = res.argvLog
      mkdirSync(TEST_HOST_DIR, { recursive: true })
    }, 20 * 60_000)

    it('step1：末行 JSON 九字段齐全（入口地址含令牌、日志、pid、隔离 home、出包目录、哈希、六包版本）', () => {
      const info = firstUp!
      expect(info.url, '入口地址含令牌').toMatch(/token=/)
      expect(existsSync(info.logFile), '日志绝对路径在盘').toBe(true)
      expect(info.pid, 'pid 在场').toBeGreaterThan(0)
      expect(info.isolatedHome, '隔离 home 即约定落点').toBe(HOME_DIR)
      expect(info.outDir, '出包目录按哈希前 12 位分子目录').toBe(
        join(OUT_ROOT, info.contentHash.slice(0, 12)),
      )
      expect(info.contentHash, '内容哈希 64 位 hex').toMatch(/^[0-9a-f]{64}$/)
      expect(Object.keys(info.versions).sort(), '六包版本清单').toEqual(
        [...SIX_PKGS].sort(),
      )
      for (const pkg of SIX_PKGS) {
        expect(info.versions[pkg]!.packed, `出包版本在场 ${pkg}`).not.toBe('')
        expect(info.versions[pkg]!.loaded, `装载版本在场 ${pkg}`).not.toBe('')
      }
      expect(info.startedAt, '启动时点在场').not.toBe('')
      expect(existsSync(info.outDir), '出包目录在盘（一.2）').toBe(true)
      expect(existsSync(join(info.outDir, 'bundle')), 'bundle 目录在盘').toBe(
        true,
      )
    }, 30_000)

    it('step1：release/ 前后零触碰 + 首跑克隆物化 + 零外指联接（一.3/一.6/一.7）', () => {
      expect(
        existsSync(join(HOME_DIR, 'profiles', 'web')),
        '隔离 home/profiles/web 在场（克隆分支）',
      ).toBe(true)
      expect(
        scanForeignJunctions(realDeps, PROFILE_DIR, HOME_DIR),
        '隔离 profile 零外指联接',
      ).toEqual([])
      const after = snapshotTree(join(WORKTREE_ROOT, 'release'))
      expect(
        treeDiff(releaseSnapshot, after),
        'release/ 版本目录与 tgz mtime 前后一致',
      ).toEqual([])
    }, 120_000)

    it('step1：安装账——在场六包条目逐个 remove + 一 add（file: 指向出包 bundle）+ 启动账 argv/env（一.11/12/18）', () => {
      const account = step1ArgvLog
      const pluginLines = pluginLinesOf(account)
      const removes = verbLinesOf(pluginLines, 'remove')
      const adds = verbLinesOf(pluginLines, 'add')
      // 一.12（fix-7 缺陷 B-1）：spec 原文 = 移除隔离 profile 内「既有的」六包条目——
      // 干净克隆的 profile 只在场其源 dependencies 所含条目，remove 集合 = 在场 ∩ 六包
      const presentSix = SIX_PKGS.filter((pkg) =>
        preInstallDepKeys.includes(pkg),
      )
      expect(
        removes.map((l) => l.argv[4]),
        'remove = 安装前 dependencies 内在场的六包条目',
      ).toEqual([...presentSix])
      expect(pluginLines.length, '安装账恰 = remove 数 + 一 add').toBe(
        presentSix.length + 1,
      )
      expect(adds.length, 'add 恰一条').toBe(1)
      expect(adds[0]!.argv[4], 'add 以 file: 前缀指向出包 bundle').toMatch(
        /^file:/,
      )
      expect(
        adds[0]!.argv[4]!.slice('file:'.length),
        'add 源指向本 up 的 out 目录',
      ).toBe(join(firstUp!.outDir, 'bundle'))
      const launch = account.filter((l) => l.argv[0] !== 'plugin').at(-1)
      expect(launch, '启动账在场').toBeInstanceOf(Object)
      // 一.18（fix-6）：--port = 启动前自选的空闲端口，且与 state.json 记录端口一致
      const state = JSON.parse(readFileSync(STATE_FILE, 'utf8')) as {
        port: number
      }
      expect(
        launch!.argv,
        '启动命令形为 --profile web --no-open --port <自选端口>',
      ).toEqual(['--profile', 'web', '--no-open', '--port', String(state.port)])
      expect(firstUp!.port, 'up 末行 JSON 端口 = state.json 端口').toBe(
        state.port,
      )
      expect(launch!.dshHome, '子进程 DSH_HOME = 隔离 home').toBe(HOME_DIR)
    }, 30_000)

    it('step1 盘面：profile package.json @dsh-forge file: 全指出包目录 + 六包实体拷贝 + 解析落 node_modules 内且内容哈希逐包一致（一.13/14/15）', () => {
      const pkgJson = JSON.parse(
        readFileSync(join(PROFILE_DIR, 'package.json'), 'utf8'),
      ) as {
        dependencies?: Record<string, string>
      }
      const forgeEntries = Object.entries(pkgJson.dependencies ?? {}).filter(
        ([k]) => k.startsWith('@dsh-forge'),
      )
      // 一.13（fix-7 缺陷 B-2）：spec 原文 = 不含指向 out/ 以外的 @dsh-forge file: 条目——
      // 直接条目只有 forge 一条（五件经 forge 的 file:./members/<pkg> 间接引入），判据 =
      // 至少一条在场且无一条指向出包目录之外
      expect(
        forgeEntries.length,
        '@dsh-forge file: 条目在场（至少一条）',
      ).toBeGreaterThanOrEqual(1)
      for (const [name, spec] of forgeEntries) {
        expect(spec.startsWith('file:'), `条目 ${name} 为 file:`).toBe(true)
        const target = resolve(PROFILE_DIR, spec.slice('file:'.length))
        expect(
          target.startsWith(firstUp!.outDir),
          `条目 ${name} 指向出包目录内（无一条在外）`,
        ).toBe(true)
      }
      for (const pkg of SIX_PKGS) {
        const short = pkg.slice('@dsh-forge/'.length)
        const dir = join(PROFILE_DIR, 'node_modules', '@dsh-forge', short)
        expect(
          existsSync(dir) && readdirSync(dir).length > 0,
          `六包安装目录在场且非空 ${pkg}`,
        ).toBe(true)
        expect(
          lstatSync(dir).isSymbolicLink(),
          `实体拷贝（LinkType 空）${pkg}`,
        ).toBe(false)
      }
      // 一.15（bug 943ac1a9 裁决后判据）：解析路径落在隔离 profile 的 node_modules 内 +
      // 已装物内容哈希与出包目录同包逐包一致（pnpm 11 实体副本解析路径必然在出包目录之外）
      const bundleDir = join(firstUp!.outDir, 'bundle')
      for (const pkg of SIX_PKGS) {
        const dir = resolveInstalledPkgDir(
          { fs: realDeps.fs },
          [PROFILE_DIR],
          pkg,
        )
        expect(dir, `冷启动解析命中 ${pkg}`).toBeTypeOf('string')
        expect(
          dir!.startsWith(join(PROFILE_DIR, 'node_modules')),
          `解析路径落在隔离 profile 的 node_modules 内 ${pkg}`,
        ).toBe(true)
        const packedDir =
          pkg === '@dsh-forge/forge'
            ? bundleDir
            : join(bundleDir, 'members', pkg.slice('@dsh-forge/'.length))
        expect(
          packageContentHash(realDeps, dir!),
          `已装内容哈希 ≡ 出包同包 ${pkg}`,
        ).toBe(packageContentHash(realDeps, packedDir))
      }
    }, 60_000)

    it('step2：再次 up 复用——pid 不变、同 JSON 含令牌、六包已装物内容哈希逐包一致且安装账零命令（一.16/二.1/2）', () => {
      // 一.16（bug 943ac1a9 裁决后判据）：跳过安装前提 = 六包已装物内容哈希与出包逐包一致，
      // 不再以解析路径落在出包目录为前提
      const bundleDir = join(firstUp!.outDir, 'bundle')
      for (const pkg of SIX_PKGS) {
        const dir = resolveInstalledPkgDir(
          { fs: realDeps.fs },
          [PROFILE_DIR],
          pkg,
        )
        const packedDir =
          pkg === '@dsh-forge/forge'
            ? bundleDir
            : join(bundleDir, 'members', pkg.slice('@dsh-forge/'.length))
        expect(
          packageContentHash(realDeps, dir ?? ''),
          `跳过安装前提：已装哈希 ≡ 出包 ${pkg}`,
        ).toBe(packageContentHash(realDeps, packedDir))
      }
      const res = runCli(['up'])
      expect(res.code, `再次 up 复用退出 0\n${res.stderr.slice(-800)}`).toBe(0)
      const parsed = parseLastJson(res.stdout, 'step2 up')
      expect(isInstanceInfo(parsed), '复用输出实例 JSON').toBe(true)
      const info = parsed as InstanceInfo
      expect(info.pid, '零新进程（pid 不变）').toBe(firstUp!.pid)
      expect(info.url, '入口地址一致且含令牌').toBe(firstUp!.url)
      // fix-8：账本 = 本步 runCli 自己的 argvLog（复用 up 零 dsh 调用 → 账本为空），
      // 不按 mtime 猜「最新文件」——第二次 up 不产生新账本，mtime 取法会读到首次 up 的账
      expect(
        pluginLinesOf(res.argvLog),
        '复用跳过安装（零安装命令——本步账本）',
      ).toEqual([])
    }, 120_000)

    it('step3：status（有实例）同形 JSON + state.json 盘面（二.5/12）', () => {
      const res = runCli(['status'])
      expect(res.code, `status 退出 0\n${res.stderr.slice(-800)}`).toBe(0)
      const parsed = parseLastJson(res.stdout, 'step3 status')
      expect(isInstanceInfo(parsed), '有实例输出实例 JSON').toBe(true)
      const info = parsed as InstanceInfo
      expect(info.pid).toBe(firstUp!.pid)
      expect(info.port).toBe(firstUp!.port)
      expect(Object.keys(info.versions).sort(), '版本清单与 up 同形').toEqual(
        [...SIX_PKGS].sort(),
      )
      expect(existsSync(STATE_FILE), 'state.json 在盘').toBe(true)
      const state = JSON.parse(readFileSync(STATE_FILE, 'utf8')) as {
        pid: number
        port: number
        contentHash: string
        startedAt: string
        versions: Record<string, string>
      }
      expect(typeof state.pid).toBe('number')
      expect(typeof state.port).toBe('number')
      expect(state.contentHash, 'state 含内容哈希').toBe(firstUp!.contentHash)
      expect(typeof state.startedAt).toBe('string')
      expect(
        Object.keys(state.versions).sort(),
        'state 含六包版本清单',
      ).toEqual([...SIX_PKGS].sort())
    }, 60_000)

    it('step4：down——进程树消失 + 隔离 home 保留 + 六包安装面零改动（二.8/10/11）', async () => {
      // 六包目录 + manifest 快照（down 前后不变）
      const nm = join(PROFILE_DIR, 'node_modules')
      const snaps: { dir: string; files: string[]; manifest: string }[] = []
      for (const pkg of SIX_PKGS) {
        const dir = join(nm, '@dsh-forge', pkg.slice('@dsh-forge/'.length))
        snaps.push({
          dir,
          files: Array.from(snapshotTree(dir).entries.keys()).sort(),
          manifest: readFileSync(join(dir, 'package.json'), 'utf8'),
        })
      }
      const res = runCli(['down'])
      expect(res.code, `down 退出 0\n${res.stderr.slice(-800)}`).toBe(0)
      await waitPidGone(firstUp!.pid)
      expect(pidAlive(firstUp!.pid), 'down 后记录进程消失').toBe(false)
      expect(existsSync(HOME_DIR), '隔离 home 在盘未删').toBe(true)
      for (const snap of snaps) {
        const after = Array.from(snapshotTree(snap.dir).entries.keys()).sort()
        expect(after, `六包目录零改动 ${snap.dir}`).toEqual(snap.files)
        expect(
          readFileSync(join(snap.dir, 'package.json'), 'utf8'),
          `manifest 零改动 ${snap.dir}`,
        ).toBe(snap.manifest)
      }
    }, 120_000)

    it('step5：status（无实例）恰输出 {"running": false}（二.13）', () => {
      const res = runCli(['status'])
      expect(res.code, `status 退出 0\n${res.stderr.slice(-800)}`).toBe(0)
      const last = res.stdout
        .split(/\r?\n/)
        .filter((l) => l.trim() !== '')
        .at(-1)
      // 二.13（fix-7 缺陷 B-3）：spec 文中空格只是排版——工具输出紧凑 JSON，判据 = 解析
      // 后 deep-equal {"running": false}
      expect(last, '末行 JSON 在场').toBeTypeOf('string')
      expect(
        JSON.parse(last!) as { running: boolean },
        '恰为 {"running": false}（解析后 deep-equal）',
      ).toEqual({ running: false })
    }, 60_000)

    it(
      'reclone 分支：停实例 + 重建隔离 home + 末行 JSON 正常（一.10）',
      async () => {
        // 先复用 up 回到运行态，再 reclone
        const pre = runCli(['up'])
        expect(pre.code, `reclone 前 up 复绿\n${pre.stderr.slice(-800)}`).toBe(
          0,
        )
        const preParsed = parseLastJson(pre.stdout, 'reclone 前 up')
        expect(isInstanceInfo(preParsed), 'reclone 前实例在场').toBe(true)
        const oldPid = (preParsed as InstanceInfo).pid
        const res = runCli(['up', '--reclone'])
        expect(
          res.code,
          `up --reclone 退出 0\n${res.stderr.slice(-2000)}`,
        ).toBe(0)
        const parsed = parseLastJson(res.stdout, 'up --reclone')
        expect(isInstanceInfo(parsed), 'reclone 末行实例 JSON').toBe(true)
        const info = parsed as InstanceInfo
        expect(info.url, '入口地址含令牌').toMatch(/token=/)
        await waitPidGone(oldPid)
        expect(pidAlive(oldPid), '旧实例进程消失').toBe(false)
        expect(
          existsSync(join(HOME_DIR, 'profiles', 'web')),
          '隔离 home 重建',
        ).toBe(true)
        expect(
          scanForeignJunctions(realDeps, PROFILE_DIR, HOME_DIR),
          '重建后仍零外指联接',
        ).toEqual([])
        firstUp = info
      },
      20 * 60_000,
    )

    afterAll(() => {
      // 收尾：down 清实例；源 home 三块采集面前后一致（二-15——profiles/web 清单+mtime、
      // forge.db 主文件 mtime、顶层目录清单；-wal/-shm/-journal 旁车与范围外路径不计）
      runCli(['down'])
      if (sourceHome !== null && sourceHomeSnapshot !== null) {
        const after = snapshotSourceHome(sourceHome)
        expect(
          sourceHomeDiff(sourceHomeSnapshot, after),
          '源 home 三块采集面前后一致（二-15）',
        ).toEqual([])
      }
      const afterRelease = snapshotTree(join(WORKTREE_ROOT, 'release'))
      expect(
        treeDiff(releaseSnapshot, afterRelease),
        'release/ 收尾后仍零触碰',
      ).toEqual([])
    }, 10 * 60_000)
  },
)
