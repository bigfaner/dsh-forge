// 真机负向链（test-host-toolchain——host-negative.test.ts，§4.3 六项变异 + §4.4 dsh 输出桩）。
// 黑盒：经 node 子进程驱动 scripts/test-host.mjs CLI；配方 = 「down → 变异 → up → 断言 →
// 还原 → up 复绿」闭环（备份原字节写回，复绿断言保证变异零残留进入下一项）。
// 门控 = vitest --mode test-host（缺省整文件 skip 留痕，不真跑——AC 一.27）。
// 裁决注记（§4.3）：配方 2「成员包目录缺失」非零退出不可达——解析缺席视为不一致 → 重装
// 自愈分支，断言面收窄为「重装自愈被触发、终态绿色」（NEGATIVE_NOTE 已裁决）。
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  HOME_DIR,
  PROFILE_DIR,
  REAL_MACHINE,
  STATE_FILE,
  TEST_HOST_DIR,
  backupFile,
  countProcessesMatching,
  createJunction,
  isInstanceInfo,
  killTree,
  parseLastJson,
  pidAlive,
  preflightCommitCharge,
  restoreFile,
  runCli,
  runCliAsync,
  spawnIdentityStub,
  suspendDir,
  tmpdir,
  waitBounded,
  waitPidGone,
  writeForensics,
  writeResidentStub,
  writeUnloadedStub,
  type CliResult,
  type InstanceInfo,
} from './support.js'

/** 手写 state.json 行（最小真实形态——pid/port/token 必填字段） */
function writeStateFile(state: {
  pid: number
  port: number
  token: string
  contentHash?: string
  versions?: Record<string, string>
  startedAt?: string
  isolatedHome?: string
  outDir?: string
  logFile?: string
}): void {
  mkdirSync(TEST_HOST_DIR, { recursive: true })
  writeFileSync(STATE_FILE, `${JSON.stringify(state, null, 2)}\n`, 'utf8')
}

describe.skipIf(!REAL_MACHINE)('真机负向链：六项隔离变异 + dsh 输出桩', () => {
  /** 基线出包目录（beforeAll 基线 up 记账——变异报文双版本断言的出包版本读面） */
  let outDir = ''

  beforeAll(() => {
    preflightCommitCharge()
    // 基线：清残留实例 → up 绿（安装面在场，变异配方前提）→ down（各项配方的起点）
    runCli(['down'])
    rmSync(STATE_FILE, { force: true })
    const res = runCli(['up'])
    if (res.code !== 0) {
      const pointer = writeForensics(
        'negative-baseline-up',
        res.stdout,
        res.stderr,
      )
      throw new Error(
        `基线 up 非零退出（exit=${String(res.code)}）——取证 ${pointer}\n${res.stderr.slice(-2000)}`,
      )
    }
    const parsed = parseLastJson(res.stdout, '基线 up')
    if (!isInstanceInfo(parsed)) throw new Error('基线 up 末行不是实例 JSON')
    outDir = (parsed as InstanceInfo).outDir
    runCli(['down'])
  }, 20 * 60_000)

  it(
    '变异 1：manifest 版本变异 → 非零 + 报文含包名与双版本 + 实例未残留（一.20/21/22/23，G3）',
    () => {
      const memberPkg = join(
        PROFILE_DIR,
        'node_modules',
        '@dsh-forge',
        'spec',
        'package.json',
      )
      const bak = backupFile(memberPkg)
      try {
        const orig = JSON.parse(readFileSync(memberPkg, 'utf8')) as {
          version: string
        }
        writeFileSync(
          memberPkg,
          `${JSON.stringify({ ...orig, version: '0.0.0-test-mutant' }, null, 2)}\n`,
          'utf8',
        )
        const res = runCli(['up'])
        const pointer = writeForensics(
          'negative-mutant-version',
          res.stdout,
          res.stderr,
        )
        expect(
          res.code,
          `变异后 up 非零退出（取证 ${pointer}）\n${res.stderr.slice(-2000)}`,
        ).toBe(1)
        expect(res.stderr.trim(), 'stderr 含该步错误原文（一.23）').not.toBe('')
        expect(res.stderr, '报文含不一致包名').toContain('@dsh-forge/spec')
        expect(res.stderr, '报文含装载版本（变异值）').toContain(
          '0.0.0-test-mutant',
        )
        const packed = (
          JSON.parse(
            readFileSync(
              join(outDir, 'bundle', 'members', 'spec', 'package.json'),
              'utf8',
            ),
          ) as { version: string }
        ).version
        expect(res.stderr, '报文含出包版本').toContain(packed)
        // 一.22 黑盒复核：失败后无实例残留（state 未写 + status 报无实例）
        expect(existsSync(STATE_FILE), '失败后 state 未写').toBe(false)
        const status = runCli(['status'])
        // 工具输出紧凑 JSON——解析后比对象，不比字符串字面量
        const last = status.stdout
          .split(/\r?\n/)
          .filter((l) => l.trim() !== '')
          .at(-1)
        expect(JSON.parse(last!), '启动树已消失（status 无实例）').toEqual({
          running: false,
        })
      } finally {
        restoreFile(bak, memberPkg)
      }
      // 复绿：变异零残留进入下一项
      const green = runCli(['up'])
      const gPointer = writeForensics(
        'negative-mutant-version-restore',
        green.stdout,
        green.stderr,
      )
      expect(
        green.code,
        `还原后 up 复绿（取证 ${gPointer}）\n${green.stderr.slice(-1200)}`,
      ).toBe(0)
      runCli(['down'])
    },
    20 * 60_000,
  )

  it(
    '变异 2：成员包目录缺失 → 重装自愈分支被触发（remove+add 在账）、终态绿色（§4.3 裁决注记）',
    () => {
      const memberDir = join(PROFILE_DIR, 'node_modules', '@dsh-forge', 'spec')
      runCli(['down'])
      rmSync(memberDir, { recursive: true, force: true })
      const res = runCli(['up'])
      const pointer = writeForensics(
        'negative-missing-member',
        res.stdout,
        res.stderr,
      )
      expect(
        res.code,
        `自愈 up 退出 0（取证 ${pointer}）\n${res.stderr.slice(-2000)}`,
      ).toBe(0)
      // 账本行形为 `plugin --profile web remove|add <…>`——argv[1] 是 --profile，动词在 argv[3]
      expect(
        res.argvLog.filter(
          (l) => l.argv[0] === 'plugin' && l.argv[3] === 'remove',
        ).length,
        '重装分支被触发（remove 在账）',
      ).toBeGreaterThanOrEqual(1)
      expect(
        res.argvLog.some((l) => l.argv[0] === 'plugin' && l.argv[3] === 'add'),
        '重装分支被触发（add 在账）',
      ).toBe(true)
      const parsed = parseLastJson(res.stdout, '自愈 up')
      expect(isInstanceInfo(parsed), '末行实例 JSON').toBe(true)
      const info = parsed as InstanceInfo
      for (const pkg of Object.keys(info.versions)) {
        expect(
          info.versions[pkg]!.loaded,
          `装载版本齐备（非缺）${pkg}`,
        ).not.toBe('(缺)')
      }
      runCli(['down'])
    },
    20 * 60_000,
  )

  it(
    '变异 3：联接注入 → 非零 + 报文含联接与越界目标 + 安装账零 remove；还原后复绿（一.17，G4）',
    () => {
      const linkPath = join(PROFILE_DIR, '.mutant-outside-junction')
      const outsideTarget = join(tmpdir(), 'test-host-mutant-outside')
      mkdirSync(outsideTarget, { recursive: true })
      runCli(['down'])
      createJunction(outsideTarget, linkPath)
      try {
        const res = runCli(['up'])
        const pointer = writeForensics(
          'negative-junction',
          res.stdout,
          res.stderr,
        )
        expect(
          res.code,
          `注入后 up 非零退出（取证 ${pointer}）\n${res.stderr.slice(-2000)}`,
        ).toBe(1)
        expect(res.stderr.trim(), 'stderr 含该步错误原文（一.23）').not.toBe('')
        expect(res.stderr, '报文含联接路径').toContain(
          '.mutant-outside-junction',
        )
        expect(res.stderr, '报文含越界目标').toContain(
          'test-host-mutant-outside',
        )
        expect(
          res.argvLog.filter((l) => l.argv[0] === 'plugin').length,
          '安装账零 plugin 命令（未执行任何移除）',
        ).toBe(0)
      } finally {
        rmSync(linkPath, { force: true, recursive: true })
      }
      const green = runCli(['up'])
      const gPointer = writeForensics(
        'negative-junction-restore',
        green.stdout,
        green.stderr,
      )
      expect(
        green.code,
        `还原后 up 复绿（取证 ${gPointer}）\n${green.stderr.slice(-1200)}`,
      ).toBe(0)
      runCli(['down'])
    },
    20 * 60_000,
  )

  it(
    '变异 4：内容哈希不一致 → 非零 + 报文提示先执行 down；写回后复用复绿（二.3/4，G5）',
    () => {
      // 实例存活（复用分支起点）
      const pre = runCli(['up'])
      const pPointer = writeForensics(
        'negative-hash-pre',
        pre.stdout,
        pre.stderr,
      )
      expect(
        pre.code,
        `变异前 up 存活实例（取证 ${pPointer}）\n${pre.stderr.slice(-1200)}`,
      ).toBe(0)
      const preParsed = parseLastJson(pre.stdout, '变异前 up')
      expect(isInstanceInfo(preParsed), '存活实例 JSON').toBe(true)
      const alive = preParsed as InstanceInfo
      const bak = backupFile(STATE_FILE)
      try {
        writeStateFile({
          ...(JSON.parse(readFileSync(STATE_FILE, 'utf8')) as {
            pid: number
            port: number
            token: string
          }),
          contentHash: 'f'.repeat(64),
        })
        const res = runCli(['up'])
        const pointer = writeForensics(
          'negative-hash-mismatch',
          res.stdout,
          res.stderr,
        )
        expect(
          res.code,
          `哈希失配 up 非零退出（取证 ${pointer}）\n${res.stderr.slice(-2000)}`,
        ).toBe(1)
        expect(res.stderr.trim(), 'stderr 含该步错误原文（一.23）').not.toBe('')
        expect(res.stderr, '报文含先执行 down 提示').toContain('先执行')
        expect(res.stderr, '报文含 down 指引').toContain('down')
      } finally {
        restoreFile(bak, STATE_FILE)
      }
      const green = runCli(['up'])
      const gPointer = writeForensics(
        'negative-hash-restore',
        green.stdout,
        green.stderr,
      )
      expect(
        green.code,
        `写回后 up 复用复绿（取证 ${gPointer}）\n${green.stderr.slice(-1200)}`,
      ).toBe(0)
      const greenParsed = parseLastJson(green.stdout, '写回后 up')
      expect(
        isInstanceInfo(greenParsed) &&
          (greenParsed as InstanceInfo).pid === alive.pid,
        '复用同一实例（pid 不变）',
      ).toBe(true)
      runCli(['down'])
    },
    15 * 60_000,
  )

  it(
    '变异 5：state 在场（身份桩可核销）而隔离 home 缺席 → 非零 fail-loud（二.7）',
    async () => {
      runCli(['down'])
      const stubPid = spawnIdentityStub(50123)
      const suspended = suspendDir(HOME_DIR)
      try {
        writeStateFile({
          pid: stubPid,
          port: 50123,
          token: 'stub-token',
          contentHash: '0'.repeat(64),
          versions: {},
          startedAt: new Date().toISOString(),
          isolatedHome: HOME_DIR,
          outDir,
          logFile: '',
        })
        const res = runCli(['up'])
        const pointer = writeForensics(
          'negative-state-no-home',
          res.stdout,
          res.stderr,
        )
        expect(
          res.code,
          `up 非零退出（取证 ${pointer}）\n${res.stderr.slice(-2000)}`,
        ).toBe(1)
        expect(res.stderr.trim(), 'stderr 含该步错误原文（一.23）').not.toBe('')
        expect(res.stderr, '报文含隔离 home 缺席').toContain('隔离 home 缺席')
      } finally {
        killTree(stubPid)
        await waitPidGone(stubPid)
        // 目录还原（挂起态回位——零成本原子 rename）
        if (!existsSync(HOME_DIR) && existsSync(suspended))
          renameSync(suspended, HOME_DIR)
        rmSync(STATE_FILE, { force: true })
      }
    },
    10 * 60_000,
  )

  it(
    '变异 5b：state 在场而记录进程已不存在 → up 清掉陈旧状态后照常启动新实例（二.6）',
    async () => {
      runCli(['down'])
      // 陈旧状态：pid 指向一个确已退出的进程（命令行曾含端口——核销败在「进程不存活」这一项）
      const deadPid = spawnIdentityStub(50125)
      killTree(deadPid)
      await waitPidGone(deadPid)
      expect(pidAlive(deadPid), '前提：记录进程确已不存在').toBe(false)
      writeStateFile({
        pid: deadPid,
        port: 50125,
        token: 'stale-token',
        contentHash: '0'.repeat(64),
        versions: {},
        startedAt: new Date().toISOString(),
        isolatedHome: HOME_DIR,
        outDir,
        logFile: '',
      })
      const res = runCli(['up'])
      const pointer = writeForensics(
        'negative-state-dead-pid',
        res.stdout,
        res.stderr,
      )
      expect(
        res.code,
        `陈旧状态不阻启动（取证 ${pointer}）\n${res.stderr.slice(-2000)}`,
      ).toBe(0)
      const parsed = parseLastJson(res.stdout, '陈旧状态 up')
      expect(isInstanceInfo(parsed), '照常启动新实例——末行为实例 JSON').toBe(
        true,
      )
      const info = parsed as InstanceInfo
      expect(info.pid, '新实例 pid ≠ 陈旧记录的已亡进程').not.toBe(deadPid)
      expect(pidAlive(info.pid), '新实例进程存活').toBe(true)
      const state = JSON.parse(readFileSync(STATE_FILE, 'utf8')) as {
        pid: number
      }
      expect(state.pid, 'state.json 已被新实例覆盖').toBe(info.pid)
      runCli(['down'])
    },
    10 * 60_000,
  )

  it('变异 6：pid 身份不符（真机复核）——down 不杀该进程、只清状态文件（二.9）', () => {
    rmSync(STATE_FILE, { force: true })
    // state pid 指向真实无关存活进程（本测试进程自身——命令行不含该端口字样，核销必败）
    writeStateFile({
      pid: process.pid,
      port: 59999,
      token: 'unrelated',
      contentHash: '0'.repeat(64),
      versions: {},
      startedAt: new Date().toISOString(),
      isolatedHome: HOME_DIR,
      outDir,
      logFile: '',
    })
    const res = runCli(['down'])
    expect(res.code, `down 退出 0\n${res.stderr.slice(-800)}`).toBe(0)
    expect(existsSync(STATE_FILE), '状态文件已清').toBe(false)
    expect(pidAlive(process.pid), '该进程未被杀（仍存活）').toBe(true)
  }, 60_000)

  it(
    'dsh 输出桩·未装载档：TEST_HOST_DSH_BIN 缝 → 非零 + 报文含未装载条目（一.19）',
    () => {
      rmSync(STATE_FILE, { force: true })
      const stub = writeUnloadedStub()
      const res = runCli(['up'], { env: { TEST_HOST_DSH_BIN: stub } })
      const pointer = writeForensics(
        'negative-stub-unloaded',
        res.stdout,
        res.stderr,
      )
      expect(
        res.code,
        `up 非零退出（取证 ${pointer}）\n${res.stderr.slice(-2000)}`,
      ).toBe(1)
      expect(res.stderr.trim(), 'stderr 含该步错误原文（一.23）').not.toBe('')
      expect(res.stderr, '报文含未装载条目').toContain('未装载')
      expect(existsSync(STATE_FILE), '失败后 state 未写（树已停收尾）').toBe(
        false,
      )
    },
    10 * 60_000,
  )

  it(
    'dsh 输出桩·零上线行档：常驻桩不吐上线行 → up 有界窗尽非零、桩进程树被收尾（一.24）',
    async () => {
      rmSync(STATE_FILE, { force: true })
      const { cmd } = writeResidentStub()
      const res = runCli(['up'], {
        env: { TEST_HOST_DSH_BIN: cmd },
        timeoutMs: 6 * 60_000,
      })
      const pointer = writeForensics(
        'negative-stub-silent',
        res.stdout,
        res.stderr,
      )
      expect(
        res.code,
        `up 在有界窗尽非零退出（取证 ${pointer}）\n${res.stderr.slice(-2000)}`,
      ).toBe(1)
      expect(res.stderr, '报文含上线行缺席').toContain('未出现上线行')
      expect(existsSync(STATE_FILE), '失败后 state 未写').toBe(false)
      await waitBounded(
        '桩进程树收尾',
        () => countProcessesMatching('stub-resident.mjs') === 0,
      )
    },
    10 * 60_000,
  )

  it(
    '并发 up：两 CLI 真并发 → 终态恰一实例、后到者复用同 JSON（二.14）',
    async () => {
      rmSync(STATE_FILE, { force: true })
      const results: CliResult[] = await Promise.all([
        runCliAsync(['up']),
        runCliAsync(['up']),
      ])
      const pointer = writeForensics(
        'negative-concurrent-up',
        results.map((r) => r.stdout).join('\n====\n'),
        results.map((r) => r.stderr).join('\n====\n'),
      )
      for (const [i, res] of results.entries()) {
        expect(
          res.code,
          `并发 up#${String(i)} 退出 0（取证 ${pointer}）\n${res.stderr.slice(-1200)}`,
        ).toBe(0)
      }
      const infos = results.map((r) => parseLastJson(r.stdout, '并发 up'))
      expect(infos.every(isInstanceInfo), '两路均输出实例 JSON').toBe(true)
      const pids = (infos as InstanceInfo[]).map((v) => v.pid)
      expect(new Set(pids).size, '终态恰一实例（同 pid 复用）').toBe(1)
      expect(existsSync(STATE_FILE), 'state 在盘').toBe(true)
      runCli(['down'])
    },
    20 * 60_000,
  )

  afterAll(() => {
    // 收尾：清实例态（变异配方各自还原，此处兜底）——不删隔离 home（tmp 豁免子树，清理前先 down）
    runCli(['down'])
    rmSync(STATE_FILE, { force: true })
  }, 5 * 60_000)
})
