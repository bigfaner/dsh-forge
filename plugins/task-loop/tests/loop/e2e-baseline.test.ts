// 改进7（dispatch-loop-hardening · e2e 取证债）· 红灯基线门单测：
// parseE2eRedCases（FAIL/✘ 行解析/去重/排序/噪音滤除）、runE2eBaseline（成功 + 执行故障
// fail-soft + 超时 fail-soft）、baselineForHead（HEAD 键控缓存）、attributionTaskInput
// （三分流归因卡载荷形状）、createE2eBaselineFace（真子进程装配面）。
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { hostOwnedPidsSnapshot } from '../../host/spawn/job-tree.js'
import {
  attributionTaskInput,
  baselineForHead,
  createE2eBaselineFace,
  issueAttributionCard,
  loadPersistedBaseline,
  parseE2eRedCases,
  runE2eBaseline,
} from '../../host/loop/e2e-baseline.js'
import type { TasksService } from '../../host/domain/tasks/service.js'
import { addTask } from '../../host/domain/tasks/add.js'
import { claimTask } from '../../host/domain/tasks/claim.js'
import { submitTask } from '../../host/domain/tasks/submit.js'
import { TestEvidenceRequiredError } from '../../host/domain/tasks/errors.js'
import {
  createTasksHarness,
  type TasksHarness,
} from '../domain-tasks/harness.js'

describe('parseE2eRedCases（套件输出 → 红灯用例清单）', () => {
  it('FAIL 行用例级提取（路径 + 用例链）+ 去重 + 字母序', () => {
    const output = [
      'FAIL  e2e/specs/b.spec.ts > suite > case',
      'PASS  e2e/specs/green.spec.ts > suite > case',
      'FAIL e2e/specs/a.spec.ts > suite > case',
      'FAIL  e2e/specs/b.spec.ts > suite > case-2',
    ].join('\n')
    expect(parseE2eRedCases(output)).toEqual([
      'e2e/specs/a.spec.ts > suite > case',
      'e2e/specs/b.spec.ts > suite > case',
      'e2e/specs/b.spec.ts > suite > case-2',
    ])
  })

  it('非 spec 路径滤除 + 空输出零清单', () => {
    expect(
      parseE2eRedCases('FAIL packages/core/src/x.ts\n✗ something else'),
    ).toEqual([])
    expect(parseE2eRedCases('')).toEqual([])
  })

  it('playwright list reporter ✘ 行用例级（[project] › path:12:5 › title）+ 尾部时长/重试标注归一去重', () => {
    const output = [
      'Running 128 tests using 4 workers',
      '',
      '  ✘  1 [chromium] › e2e/specs/m2/dogfood.spec.ts:12:5 › chain › seed (302ms)',
      '  -  2 skipped',
      '  ✘  2 [chromium] › e2e\\specs\\m3\\blitz.spec.ts:8:3 › direct (1.2s)',
      '  ✘  1 [chromium] › e2e/specs/m2/dogfood.spec.ts:12:5 › chain › seed (retry #1)',
      '',
      '  2 failed',
      '  1 skipped',
      '  125 passed',
    ].join('\n')
    expect(parseE2eRedCases(output)).toEqual([
      'e2e/specs/m2/dogfood.spec.ts:12:5 › chain › seed',
      'e2e\\specs\\m3\\blitz.spec.ts:8:3 › direct',
    ])
  })

  it('vitest default reporter：❯ 汇总行（带 failed）计红（文件级——无链可取）；❯ 运行指示行不计', () => {
    const output = [
      ' RUN  v5.0.3 Z:/repo',
      '',
      ' ❯ |task-loop| plugins/task-loop/tests/__probe__/red.test.ts (1 test | 1 failed) 7ms',
      '   ❯ probe-red (1)',
      '     × fails for baseline probe 6ms',
      '',
      ' Test Files  1 failed (1)',
    ].join('\n')
    expect(parseE2eRedCases(output)).toEqual([
      'plugins/task-loop/tests/__probe__/red.test.ts',
    ])
  })
})

describe('runE2eBaseline（基线跑批）', () => {
  it('成功：ranAt + 红灯清单', async () => {
    const r = await runE2eBaseline(async () => 'FAIL e2e/specs/x.spec.ts > s')
    expect(r.redCases).toEqual(['e2e/specs/x.spec.ts > s'])
    expect(r.error).toBeUndefined()
    expect(Number.isNaN(Date.parse(r.ranAt))).toBe(false)
  })

  it('套件执行故障：fail-soft 空清单 + error 留痕（不阻循环）', async () => {
    const r = await runE2eBaseline(async () => {
      throw new Error('harness missing')
    })
    expect(r.redCases).toEqual([])
    expect(r.error).toBe('harness missing')
  })

  it('套件挂死超时包裹：fail-soft 空清单 + 超时 error 留痕（不拖循环入场）', async () => {
    const r = await runE2eBaseline(() => new Promise<string>(() => {}), {
      timeoutMs: 20,
    })
    expect(r.redCases).toEqual([])
    expect(r.error).toContain('超时')
  })
})

describe('createE2eBaselineFace（宿主装配面——真子进程）', () => {
  const dir = mkdtempSync(join(tmpdir(), 'forge-e2e-baseline-'))
  // 临时目录收尾（best-effort + 非静默留痕）：真子进程句柄释放呈秒级迟滞——rmSync 重试
  // 耗尽后 EPERM 残留不作为测试失败（临时目录机器级可弃），但清理失败必须留痕不静默吞掉。
  afterAll(() => {
    try {
      rmSync(dir, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 100,
      })
    } catch (error) {
      console.warn(
        `[e2e-baseline] 临时目录清理失败（子进程句柄迟滞残留，可弃）：${dir} — ${String(error)}`,
      )
    }
  })

  it('runSuite：真子进程 reporter 输出 → 红灯清单（非零退出输出照常解析）', async () => {
    const face = createE2eBaselineFace({
      cwd: dir,
      command: process.execPath,
      args: [
        '-e',
        'process.stdout.write("  ✘  1 [chromium] › e2e/specs/probe.spec.ts:10:5 › t"); process.exitCode = 1',
      ],
      shell: false,
    })
    const r = await runE2eBaseline(face.runSuite, { timeoutMs: 30_000 })
    expect(r.error).toBeUndefined()
    expect(r.redCases).toEqual(['e2e/specs/probe.spec.ts:10:5 › t'])
  })

  it('runSuite：命令缺席/零输出 → fail-soft error 留痕', async () => {
    const face = createE2eBaselineFace({
      cwd: dir,
      command: process.execPath,
      args: ['-e', 'process.exitCode = 1'],
      shell: false,
      timeoutMs: 30_000,
    })
    const r = await runE2eBaseline(face.runSuite, { timeoutMs: 30_000 })
    expect(r.redCases).toEqual([])
    expect(r.error).toBeDefined()
  })

  it('bug 637fcb9e：套件崩溃形态（stderr 堆栈零红灯行）→ 基线「不可得」（error 在场），与全绿不同形', async () => {
    const face = createE2eBaselineFace({
      cwd: dir,
      command: process.execPath,
      args: [
        '-e',
        'console.error("Error: harness config boom"); console.error("    at Object.<anonymous> (config.ts:3:9)"); process.exitCode = 1',
      ],
      shell: false,
      timeoutMs: 30_000,
    })
    const r = await runE2eBaseline(face.runSuite, { timeoutMs: 30_000 })
    expect(r.redCases).toEqual([])
    expect(r.error).toBeDefined() // 修复前：error 缺席 = 崩溃被记「基线全绿」（漏报）
  })

  it('face cwd 锚定：runSuite 按传入 worktree 定 cwd（与 readHead 缓存键同源——多 worktree 不错位）', async () => {
    const d1 = mkdtempSync(join(tmpdir(), 'forge-baseline-wt1-'))
    const d2 = mkdtempSync(join(tmpdir(), 'forge-baseline-wt2-'))
    writeFileSync(join(d1, 'marker.txt'), 'x')
    try {
      const face = createE2eBaselineFace({
        cwd: d2,
        command: process.execPath,
        args: [
          '-e',
          "process.stdout.write(String(require('fs').existsSync('marker.txt')))",
        ],
        shell: false,
        timeoutMs: 30_000,
      })
      expect(await face.runSuite(d1)).toBe('true') // 修复前：恒落 deps.cwd（d2）= 'false'
      expect(await face.runSuite(d2)).toBe('false')
    } finally {
      rmSync(d1, { recursive: true, force: true })
      rmSync(d2, { recursive: true, force: true })
    }
  })

  it('timeout 整树回收：孙进程不残留（shell 层 kill 孤儿收口——真机形态）', async () => {
    const innerPidFile = join(dir, 'inner.pid')
    const bootstrap = `require('node:fs').writeFileSync(${JSON.stringify(innerPidFile)},String(process.pid));setInterval(()=>{},1000)` // audit-allow：测试夹具子进程保活心跳（timeout 整树回收用例的被回收对象），非 forge 状态投影轮询——dispatch-loop-hardening 面既有基线红灯豁免（app-observability fix-6）
    const script = `require('node:child_process').spawn(process.execPath,['-e',${JSON.stringify(bootstrap)}],{stdio:'ignore'});setInterval(()=>{},1000)` // audit-allow：同上——夹具外层保活，等 kill 验证整树回收
    const face = createE2eBaselineFace({
      cwd: dir,
      command: process.execPath,
      args: ['-e', script],
      shell: false,
      timeoutMs: 1_500,
    })
    const r = await runE2eBaseline(face.runSuite, { timeoutMs: 30_000 })
    expect(r.error).toContain('超时')
    // 等孙进程 pid 落盘（spawn 竞态宽限），随后断言其被整树回收
    for (let i = 0; i < 50 && !existsSync(innerPidFile); i++)
      await new Promise((r2) => setTimeout(r2, 100))
    expect(existsSync(innerPidFile)).toBe(true)
    const innerPid = Number(readFileSync(innerPidFile, 'utf8').trim())
    const alive = (pid: number): boolean => {
      try {
        process.kill(pid, 0)
        return true
      } catch {
        return false
      }
    }
    // 回收宽限上界 10s——超时仍未回收即孤儿在场（修复前形态）
    let reaped = false
    for (let i = 0; i < 100 && !reaped; i++) {
      reaped = !alive(innerPid)
      if (!reaped) await new Promise((r2) => setTimeout(r2, 100))
    }
    expect(reaped).toBe(true)
  })

  it('readHead：真 git 仓库 → HEAD；非 git 目录 → undefined（键不可得）', async () => {
    execFileSync('git', ['init'], { cwd: dir, stdio: 'pipe' })
    execFileSync(
      'git',
      ['-C', dir, 'config', 'user.email', 'probe@example.invalid'],
      { stdio: 'pipe' },
    )
    execFileSync('git', ['-C', dir, 'config', 'user.name', 'probe'], {
      stdio: 'pipe',
    })
    execFileSync('git', ['-C', dir, 'commit', '--allow-empty', '-m', 'base'], {
      cwd: dir,
      stdio: 'pipe',
    })
    const face = createE2eBaselineFace({ cwd: dir })
    const head = await face.readHead(dir)
    expect(head).toMatch(/^[0-9a-f]{40}$/)
    const outside = await face.readHead(join(dir, 'no-such-wt'))
    expect(outside).toBeUndefined()
  })

  it('readHead git 子进程出生即登记 hostOwned（在世 keeper 不误收编——登记先于任何 await，同步可断言）', () => {
    const face = createE2eBaselineFace({ cwd: dir })
    const pending = face.readHead(dir) // new Promise executor 同步跑——execFile 返回即已 noteHostOwnedChild
    expect(hostOwnedPidsSnapshot().length).toBeGreaterThan(0)
    return pending.then((head) => expect(head).toMatch(/^[0-9a-f]{40}$/))
  })
})

describe('baselineForHead（disc-2 · HEAD 键控基线缓存）', () => {
  it('HEAD 一致：复用缓存（零套件执行——成本约束）', async () => {
    const cache = { commit: 'c1', redCases: ['e2e/specs/a.spec.ts'] }
    let runs = 0
    const r = await baselineForHead('c1', cache, async () => {
      runs += 1
      return ''
    })
    expect(runs).toBe(0)
    expect(r).toBe(cache)
  })

  it('commit 落地漂移：重算并更新缓存键（简报不再烤死于循环启动时点）', async () => {
    const cache = { commit: 'c1', redCases: ['e2e/specs/old.spec.ts'] }
    const r = await baselineForHead(
      'c2',
      cache,
      async () => 'FAIL e2e/specs/new.spec.ts',
    )
    expect(r).toEqual({ commit: 'c2', redCases: ['e2e/specs/new.spec.ts'] })
  })

  it('重算故障 fail-soft：空清单 + error 留痕，键仍记当前 HEAD（不阻循环）', async () => {
    const r = await baselineForHead('c2', undefined, async () => {
      throw new Error('boom')
    })
    expect(r).toEqual({ commit: 'c2', redCases: [], error: 'boom' })
  })

  it('HEAD 不可得（两侧 undefined）：首算一次后恒复用（无 worktree = 无漂移可判）', async () => {
    let runs = 0
    const first = await baselineForHead(undefined, undefined, async () => {
      runs += 1
      return 'FAIL x.spec.ts'
    })
    const second = await baselineForHead(undefined, first, async () => {
      runs += 1
      return ''
    })
    expect(runs).toBe(1)
    expect(second).toBe(first)
  })
})

describe('attributionTaskInput（三分流归因卡载荷）', () => {
  const SPEC = 'e2e/specs/a.spec.ts'
  const TEMPLATE_AC = `执行 ${SPEC} 并给出三类归因结论之一（环境 / 陈旧断言 / 真回归），结论与证据路径写入完成摘要`

  it('test-run 卡 + 三分流指示 + BASELINE_SPEC context', () => {
    const input = attributionTaskInput({ slug: 'feat-x' }, SPEC, {
      projectId: 'p-1',
    })
    expect(input).toMatchObject({
      projectKey: 'p-1',
      slug: 'feat-x',
      title: 'e2e 基线红灯排查：e2e/specs/a.spec.ts',
      type: 'test-run',
      priority: 'P1',
      context: { BASELINE_SPEC: 'e2e/specs/a.spec.ts' },
    })
    expect(input.brief).toContain('环境')
    expect(input.brief).toContain('陈旧断言')
    expect(input.brief).toContain('真回归')
    expect(input.brief).toContain('recordBug')
  })

  it('建卡门 AC：ac_json = 宿主模板判据（非空，<spec> 逐字内插）', () => {
    const input = attributionTaskInput({ slug: 'feat-x' }, SPEC, {
      projectId: 'p-1',
    })
    expect(input.acceptanceCriteria).toEqual([TEMPLATE_AC])
  })

  it('brief 含结算口径：预期失败 + gate.test=true 语义 + ac_results 对齐判据原文', () => {
    const input = attributionTaskInput({ slug: 'feat-x' }, SPEC, {
      projectId: 'p-1',
    })
    expect(input.brief).toContain('该 spec 预期失败')
    expect(input.brief).toContain('gate.test=true')
    expect(input.brief).toContain('spec 已实际运行并留取证产物')
    expect(input.brief).toContain('acceptanceCriteria 逐条对齐')
  })
})

describe('归因卡按 brief 结算口径提交 success（建卡门闭环）', () => {
  const SPEC = 'e2e/specs/red.spec.ts'

  let h: TasksHarness
  beforeEach(() => {
    h = createTasksHarness()
  })

  async function inFlightAttributionCard() {
    const input = attributionTaskInput({ slug: 'feat-x' }, SPEC, {
      projectId: h.projectKey,
    })
    const t = await addTask(h.verbDeps, input)
    await claimTask(h.verbDeps, {
      projectKey: h.projectKey,
      sessionId: 'sess-1',
      source: { slug: 'feat-x' },
    })
    return t
  }

  it('gate.test=true + ac_results 逐条对齐判据原文 → success 不被 TestEvidenceRequiredError 拒', async () => {
    const t = await inFlightAttributionCard()
    await expect(
      submitTask(h.verbDeps, {
        projectKey: h.projectKey,
        taskRef: { slug: 'feat-x', localId: t.localId },
        result: 'success',
        summary: '结论：环境问题（超时抖动）；证据 e2e-artifacts/red-run.log',
        gate: { compile: true, fmt: true, lint: true, test: true },
        acceptanceCriteria: [
          {
            criterion: `执行 ${SPEC} 并给出三类归因结论之一（环境 / 陈旧断言 / 真回归），结论与证据路径写入完成摘要`,
            met: true,
            evidence:
              'spec 已实际运行，红灯复现 + 证据落 e2e-artifacts/red-run.log',
          },
        ],
      }),
    ).resolves.toBeDefined()
  })

  it('gate.test 缺席 → TestEvidenceRequiredError（AC 非空后证据门生效——建卡门不再直通）', async () => {
    const t = await inFlightAttributionCard()
    await expect(
      submitTask(h.verbDeps, {
        projectKey: h.projectKey,
        taskRef: { slug: 'feat-x', localId: t.localId },
        result: 'success',
        summary: '无证据结算',
        acceptanceCriteria: [
          {
            criterion: `执行 ${SPEC} 并给出三类归因结论之一（环境 / 陈旧断言 / 真回归），结论与证据路径写入完成摘要`,
            met: true,
          },
        ],
      }),
    ).rejects.toThrow(TestEvidenceRequiredError)
  })
})

describe('issueAttributionCard 生成侧标记（loop-phase-gate §2.9——CE-6 方案 A 写入径，T16）', () => {
  const SOURCE = { slug: 'feat-x' } as const

  function tasksStub(over: { markMiss?: boolean; markFace?: boolean } = {}) {
    const calls: {
      addTask: number
      marks: Array<{ projectKey: string; slug: string; localId: string }>
    } = { addTask: 0, marks: [] }
    const tasks = {
      addTask: async () => {
        calls.addTask += 1
        return {
          taskId: 't-1',
          slug: 'feat-x',
          localId: 'attr-1',
          reused: false,
        }
      },
      ...(over.markFace === false
        ? {}
        : {
            markE2eAttribution: async (input: {
              projectKey: string
              slug: string
              localId: string
            }) => {
              if (over.markMiss === true) throw new Error('ERR_TASK_NOT_FOUND')
              calls.marks.push(input)
            },
          }),
    }
    // 桩只持被测窄面（addTask/markE2eAttribution）——替身窄面直落真实服务类型
    return {
      tasks: Object.assign(Object.create(null) as TasksService, tasks),
      calls,
    }
  }

  it('产卡后 tasks 行标记 = 1：addTask 返回体回填 localId 后置 UPDATE（生成侧单点写）', async () => {
    const { tasks, calls } = tasksStub()
    await issueAttributionCard({ tasks }, SOURCE, 'p-1', 'e2e/specs/a.spec.ts')
    expect(calls.addTask).toBe(1)
    expect(calls.marks).toEqual([
      { projectKey: 'p-1', slug: 'feat-x', localId: 'attr-1' },
    ])
  })

  it('UPDATE 未命中 fail-loud：markE2eAttribution 抛错原样上抛（归因卡无标记等于无豁免）', async () => {
    const { tasks } = tasksStub({ markMiss: true })
    await expect(
      issueAttributionCard({ tasks }, SOURCE, 'p-1', 'e2e/specs/a.spec.ts'),
    ).rejects.toThrow('ERR_TASK_NOT_FOUND')
  })

  it('markE2eAttribution 面缺席 fail-loud：直接调用抛 TypeError（tasks 服务面必选——零可选链软化，bug 834d975d）', async () => {
    const { tasks, calls } = tasksStub({ markFace: false })
    await expect(
      issueAttributionCard({ tasks }, SOURCE, 'p-1', 'e2e/specs/a.spec.ts'),
    ).rejects.toThrow(TypeError)
    expect(calls.addTask).toBe(1)
    expect(calls.marks).toHaveLength(0)
  })
})

describe('loadPersistedBaseline 豁免补点 debug emit（diag-milestone-coverage）', () => {
  const dir = mkdtempSync(join(tmpdir(), 'forge-e2e-baseline-diag-'))
  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  it('缓存文件损坏 → undefined + debug 级 emit（event e2e-baseline，级别门由订阅侧过滤）', () => {
    const cachePath = join(dir, 'corrupt.json')
    writeFileSync(cachePath, '{not-json')
    const diags: Array<{ level: string; event: string; message: string }> = []
    const result = loadPersistedBaseline(cachePath, 'head-1', (p) =>
      diags.push(p),
    )
    expect(result).toBeUndefined()
    expect(diags).toHaveLength(1)
    expect(diags[0]).toMatchObject({ level: 'debug', event: 'e2e-baseline' })
    expect(diags[0]!.message).toContain(cachePath)
  })

  it('缝缺席（onDiag 未传）→ undefined 零 emit 零抛（debug 免 console 兜底）', () => {
    expect(
      loadPersistedBaseline(join(dir, 'absent.json'), 'head-1'),
    ).toBeUndefined()
  })

  it('head 键不匹配（正常 miss 径，非异常）→ undefined 零 emit', () => {
    const cachePath = join(dir, 'ok.json')
    writeFileSync(cachePath, JSON.stringify({ head: 'head-9', redCases: [] }))
    const diags: Array<{ level: string; event: string; message: string }> = []
    expect(
      loadPersistedBaseline(cachePath, 'head-1', (p) => diags.push(p)),
    ).toBeUndefined()
    expect(diags).toHaveLength(0)
  })
})
