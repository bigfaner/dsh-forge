// 改进7（dispatch-loop-hardening · e2e 取证债）定向单测：
// ① settleWorkerRun 欠账任务生成——success 结算携带 evidenceDebt（实现态部分结算）→
//    自动生成同容器 test-run 欠账任务（dependsOn 实现卡 localId）；
// ② fail-soft——addTask 落库故障不回滚已定结算（result 零 evidenceDebt）；
// ③ blocked / 无欠账 → 零 addTask；
// ④ claimForDispatch e2eBaselineRedCases 透传 claimTask（简报红灯清单载体）。
// v1 列面适配：evidenceDebt 经 settlements 读缝（LastSettlementView evidence.gates）。
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { TaskSnapshot } from '../../host/domain/tasks/types.js'
import type { TasksService } from '../../host/domain/tasks/service.js'
import { claimForDispatch } from '../../host/dispatch-core/core.js'
import { settleWorkerRun } from '../../host/dispatch-core/settle.js'
import type {
  LastSettlementView,
  SettleSettlementsFace,
} from '../../host/dispatch-core/settle.js'
import type {
  DispatchCoreArgs,
  DispatchCoreDeps,
  DispatchCoreExec,
} from '../../host/dispatch-core/core.js'
import type { SpawnWorkerHandle } from '../../host/dispatch-core/spawn.js'
import { submitTask } from '../../host/domain/tasks/submit.js'
import { createSettlementRepo } from '../../host/db/repositories/settlement-repo.js'
import { createTasksHarness, seedTask } from '../domain-tasks/harness.js'

function snapshot(over: Partial<TaskSnapshot> = {}): TaskSnapshot {
  return {
    taskId: 't-1',
    slug: 'feat-x',
    localId: '2.5',
    title: 'Implement the thing',
    taskType: 'coding-feature',
    taskStatus: 'in_progress',
    breaking: false,
    complexity: 'high',
    createdAt: '2026-10-11T00:00:00.000Z',
    updatedAt: '2026-10-11T00:00:00.000Z',
    ...over,
  }
}

function handle(): SpawnWorkerHandle {
  return {
    workerSessionId: 'worker-1',
    result: Promise.resolve({ stopReason: 'completed', output: '' }),
    dispose: async () => {},
  }
}

interface Harness {
  tasks: TasksService
  settlements: SettleSettlementsFace
  addTaskInputs: unknown[]
  setSettlement: (v: LastSettlementView | undefined) => void
  setAddTaskError: (e: Error | undefined) => void
}

function harness(
  initial: LastSettlementView | undefined,
  queryStatus: TaskSnapshot['taskStatus'] = 'completed',
): Harness {
  const addTaskInputs: unknown[] = []
  let settlement = initial
  let addTaskError: Error | undefined
  const settlements: SettleSettlementsFace = {
    lastByTask: async () => settlement,
  }
  const tasks = {
    queryTask: async () => ({
      task: snapshot({ taskStatus: queryStatus }),
      container: { slug: 'feat-x' },
      records: [],
    }),
    taskStats: async () => ({
      total: 1,
      byStatus: {
        pending: 0,
        in_progress: 0,
        blocked: 0,
        completed: 1,
        skipped: 0,
        rejected: 0,
        suspended: 0,
        interrupted: 0,
      },
      unmetPending: 0,
      gatedPending: 0,
    }),
    listTasks: async () => [],
    addTask: async (input: unknown) => {
      if (addTaskError !== undefined) throw addTaskError
      addTaskInputs.push(input)
      return {
        taskId: 'debt-uuid',
        slug: (input as { slug: string }).slug,
        localId: '2.6',
        reused: false,
      }
    },
  } as unknown as TasksService
  return {
    tasks,
    settlements,
    addTaskInputs,
    setSettlement: (v) => {
      settlement = v
    },
    setAddTaskError: (e) => {
      addTaskError = e
    },
  }
}

function ctxOf(over: Partial<TaskSnapshot> = {}): {
  projectId: string
  task: TaskSnapshot
  digest: string
  handle: SpawnWorkerHandle
  spawnStartedAt: number
} {
  return {
    projectId: 'p-1',
    task: snapshot(over),
    digest: 'digestabc123',
    handle: handle(),
    spawnStartedAt: Date.now(),
  }
}

const DEBT = {
  suite: 'e2e',
  specs: ['e2e/specs/race-window.spec.ts'],
  note: '竞速窗断言待真机取证',
}

function successSettlement(withDebt: boolean): LastSettlementView {
  return {
    result: 'success',
    commitHash: 'abc1234',
    evidence: {
      summary: '实现+单测绿',
      ...(withDebt ? { gates: { evidenceDebt: DEBT } } : {}),
    },
  }
}

describe('改进7 · e2e 取证债（settleWorkerRun 欠账任务生成）', () => {
  it('success + evidenceDebt：自动生成同容器 test-run 欠账任务（dependsOn 实现卡）+ spawned 结果携带 evidenceDebt', async () => {
    const h = harness(successSettlement(true))
    const settlement = await settleWorkerRun(
      { tasks: h.tasks, settlements: h.settlements },
      ctxOf(),
    )
    expect(settlement.case).toBe('settled')
    if (settlement.case !== 'settled') return
    expect(h.addTaskInputs).toHaveLength(1)
    expect(h.addTaskInputs[0]).toMatchObject({
      projectKey: 'p-1',
      slug: 'feat-x',
      type: 'test-run',
      priority: 'P1',
      dependsOn: ['2.5'],
      context: {
        E2E_DEBT_SOURCE: 'feat-x/2.5',
        E2E_DEBT_SPECS: 'e2e/specs/race-window.spec.ts',
      },
    })
    expect((h.addTaskInputs[0] as { brief: string }).brief).toContain(
      'e2e/specs/race-window.spec.ts',
    )
    expect(settlement.result.evidenceDebt).toEqual({
      taskRef: { slug: 'feat-x', localId: '2.6' },
      suite: 'e2e',
      specs: DEBT.specs,
    })
  })

  it('欠账卡带可判定验收判据且证据形态写真机（bug 82e26739）', async () => {
    const h = harness(successSettlement(true))
    await settleWorkerRun(
      { tasks: h.tasks, settlements: h.settlements },
      ctxOf(),
    )
    const input = h.addTaskInputs[0] as {
      acceptanceCriteria?: string[]
      brief: string
    }
    expect(input.acceptanceCriteria).toBeDefined()
    expect(input.acceptanceCriteria?.length).toBeGreaterThan(0)
    expect(input.acceptanceCriteria?.join('\n')).toContain(
      '在官方宿主内实际执行被测路径',
    )
    // 形态②封堵：简报写明欠账声明不构成结算门——真机取证才是
    expect(input.brief).toContain('欠账声明不构成本卡的完成证据')
  })

  it('欠账 test-run 任务只继承源卡的 ui / public-api 档（bug 5e255d63——非 e2e 档不入债务卡）', async () => {
    const mixed = harness(successSettlement(true))
    await settleWorkerRun(
      { tasks: mixed.tasks, settlements: mixed.settlements },
      ctxOf({ tiers: ['ui', 'function'] }),
    )
    expect((mixed.addTaskInputs[0] as { tiers?: string[] }).tiers).toEqual([
      'ui',
    ])

    const pureUi = harness(successSettlement(true))
    await settleWorkerRun(
      { tasks: pureUi.tasks, settlements: pureUi.settlements },
      ctxOf({ tiers: ['ui'] }),
    )
    expect((pureUi.addTaskInputs[0] as { tiers?: string[] }).tiers).toEqual([
      'ui',
    ])

    // 未声明档位（存量卡 NULL）→ 派生行为保持，tiers 键缺席
    const withoutTiers = harness(successSettlement(true))
    await settleWorkerRun(
      { tasks: withoutTiers.tasks, settlements: withoutTiers.settlements },
      ctxOf(),
    )
    expect(
      (withoutTiers.addTaskInputs[0] as { tiers?: string[] }).tiers,
    ).toBeUndefined()
  })

  it('bug 5e255d63 · 兜底：源卡无任何 e2e 档（internal-api / function）→ 不派生债务卡（零 addTask）+ warn diag 留痕', async () => {
    const h = harness(successSettlement(true))
    const diags: { level: string; event: string; message: string }[] = []
    const settlement = await settleWorkerRun(
      {
        tasks: h.tasks,
        settlements: h.settlements,
        diag: (p) => diags.push(p as (typeof diags)[number]),
      },
      ctxOf({ tiers: ['internal-api'] }),
    )
    expect(settlement.case).toBe('settled')
    if (settlement.case !== 'settled') return
    expect(settlement.result.outcome).toBe('success')
    expect(h.addTaskInputs).toHaveLength(0)
    expect(settlement.result.evidenceDebt).toBeUndefined()
    expect(diags).toHaveLength(1)
    expect(diags[0]).toMatchObject({ level: 'warn', event: 'forge-settle' })
    expect(diags[0]?.message).toContain('feat-x/2.5')
    // function 档（豁免档而非集成档）同样不派生——欠账只对 ui / public-api 开放
    const exempt = harness(successSettlement(true))
    const settlement2 = await settleWorkerRun(
      {
        tasks: exempt.tasks,
        settlements: exempt.settlements,
        diag: (p) => diags.push(p as (typeof diags)[number]),
      },
      ctxOf({ tiers: ['function'] }),
    )
    expect(settlement2.case).toBe('settled')
    if (settlement2.case !== 'settled') return
    expect(exempt.addTaskInputs).toHaveLength(0)
    expect(diags).toHaveLength(2)
  })

  it('addTask 落库故障 fail-soft：结算保持 success（不回滚），result 零 evidenceDebt', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const h = harness(successSettlement(true))
      h.setAddTaskError(new Error('db locked'))
      const settlement = await settleWorkerRun(
        { tasks: h.tasks, settlements: h.settlements },
        ctxOf(),
      )
      expect(settlement.case).toBe('settled')
      if (settlement.case !== 'settled') return
      expect(settlement.result.outcome).toBe('success')
      expect(settlement.result.evidenceDebt).toBeUndefined()
    } finally {
      warn.mockRestore()
    }
  })

  it('success 无欠账 / blocked：零 addTask（欠账任务只由欠账声明触发）', async () => {
    const plain = harness(successSettlement(false))
    const s1 = await settleWorkerRun(
      { tasks: plain.tasks, settlements: plain.settlements },
      ctxOf(),
    )
    expect(s1.case).toBe('settled')
    expect(plain.addTaskInputs).toHaveLength(0)

    const blocked = harness(
      { result: 'blocked', evidence: { reason: 'e2e red' } },
      'blocked',
    )
    const s2 = await settleWorkerRun(
      { tasks: blocked.tasks, settlements: blocked.settlements },
      ctxOf(),
    )
    expect(s2.case).toBe('settled')
    if (s2.case !== 'settled') return
    expect(s2.result.outcome).toBe('blocked')
    expect(blocked.addTaskInputs).toHaveLength(0)
  })

  it('欠账卡文案与简报行存在性一致（bug ca061ef6）：简报红灯在场 → 指示比对行；缺席 → 兜底文案', async () => {
    const withRed = harness(successSettlement(true))
    await settleWorkerRun(
      { tasks: withRed.tasks, settlements: withRed.settlements },
      { ...ctxOf(), e2eBaselineRedCases: ['e2e/specs/a.spec.ts'] },
    )
    expect((withRed.addTaskInputs[0] as { brief: string }).brief).toContain(
      '先比对任务说明中的 E2E_BASELINE_RED 行',
    )
    // 双轨基线优先级裁决句（提案 forge-test-pipeline-hardening 7）：两行并存以用例级清单优先
    expect((withRed.addTaskInputs[0] as { brief: string }).brief).toContain(
      '双轨基线并存时以 E2E_BASELINE_RED 用例级清单优先，TEST_BASELINE 文档基线作补充归因参考',
    )

    const withoutRed = harness(successSettlement(true))
    await settleWorkerRun(
      { tasks: withoutRed.tasks, settlements: withoutRed.settlements },
      ctxOf(),
    )
    expect((withoutRed.addTaskInputs[0] as { brief: string }).brief).toContain(
      '说明中没有 E2E_BASELINE_RED 行',
    )
    expect(
      (withoutRed.addTaskInputs[0] as { brief: string }).brief,
    ).not.toContain('先比对任务说明中的 E2E_BASELINE_RED 行')
    expect((withoutRed.addTaskInputs[0] as { brief: string }).brief).toContain(
      '双轨基线并存时以 E2E_BASELINE_RED 用例级清单优先，TEST_BASELINE 文档基线作补充归因参考',
    )

    const emptyRed = harness(successSettlement(true))
    await settleWorkerRun(
      { tasks: emptyRed.tasks, settlements: emptyRed.settlements },
      { ...ctxOf(), e2eBaselineRedCases: [] },
    )
    expect((emptyRed.addTaskInputs[0] as { brief: string }).brief).toContain(
      '说明中没有 E2E_BASELINE_RED 行',
    )
  })
})

// loop-mechanics-followups 一.5/一.6 + 分隔符变体（test-strategy.md §二）：
// 检出根注入缝指向临时目录、盘上真建 e2e/specs/<slug>/xxx.spec.ts，欠账声明全过校验
// （真 submitTask 过欠账声明门）→ 结算行经 settlement-repo 读回（LastSettlementView
// 单源投影，settle.ts 结构兼容注释的装配侧派生）→ settleWorkerRun 照常派生债务卡。
// 期望路径一律以声明 specs 原文断言（含其分隔符形态），不写死宿主分隔符——两平台皆可红。
describe('欠账声明全过校验 → 照常派生（一.5/一.6 + 分隔符变体）', () => {
  const SPEC_ON_DISK = 'e2e/specs/feat-x/race-window.spec.ts'
  const NOTE = '竞速窗断言待真机取证'

  /** 真链路夹具：临时检出根真建 spec 文件 → submitTask 过欠账声明门 → 结算行读回 → 派生断言面 */
  async function settleAfterPassingGate(o: {
    specsDecl: readonly string[]
    tiers?: readonly string[]
    note?: string
  }): Promise<unknown[]> {
    const h = createTasksHarness()
    try {
      const root = mkdtempSync(join(tmpdir(), 'debt-specs-pass-'))
      const abs = join(root, ...SPEC_ON_DISK.split('/'))
      mkdirSync(dirname(abs), { recursive: true })
      writeFileSync(abs, '')
      const taskId = seedTask(h, 'feat-x', '2.5', {
        status: 'in_progress',
        type: 'coding-feature',
      })
      const submit = await submitTask(
        { ...h.verbDeps, resolveCheckoutRoot: async () => root },
        {
          projectKey: h.projectKey,
          taskRef: { slug: 'feat-x', localId: '2.5' },
          result: 'success',
          summary: '实现完成，真机 e2e 欠账',
          gate: { test: true },
          evidenceDebt: {
            suite: 'e2e',
            specs: o.specsDecl,
            ...(o.note !== undefined ? { note: o.note } : {}),
          },
        },
      )
      expect(submit.status).toBe('completed') // 欠账声明门全过——文件在场 + 段命中，校验不拦结算

      const row = createSettlementRepo(h.db).listByTask(taskId).at(-1)
      if (row === undefined)
        throw new Error('结算行缺席（不可达）：欠账声明门放行后必有结算行')
      const view: LastSettlementView = {
        result: row.result,
        ...(row.commit_hash !== null && row.commit_hash !== ''
          ? { commitHash: row.commit_hash }
          : {}),
        evidence: JSON.parse(
          row.evidence_json ?? '',
        ) as LastSettlementView['evidence'],
      }
      const over: Partial<TaskSnapshot> =
        o.tiers !== undefined ? { tiers: [...o.tiers] } : {}
      const settleHarness = harness(view)
      await settleWorkerRun(
        { tasks: settleHarness.tasks, settlements: settleHarness.settlements },
        ctxOf(over),
      )
      return settleHarness.addTaskInputs
    } finally {
      h.dispose()
    }
  }

  it('#5 POSIX 正斜杠声明全过校验 → 照常派生（title/brief/AC/dependsOn/priority/context 与现状一致）', async () => {
    const decl = 'e2e/specs/feat-x/race-window.spec.ts'
    const inputs = await settleAfterPassingGate({ specsDecl: [decl] })
    expect(inputs).toHaveLength(1)
    const input = inputs[0] as {
      title: string
      brief: string
      acceptanceCriteria?: string[]
      dependsOn: string[]
      priority: string
      context: Record<string, string>
    }
    expect(input.title).toBe('e2e 补充验证：Implement the thing')
    expect(input.brief).toContain(decl) // 声明原文（含其分隔符形态）进简报
    expect(input.acceptanceCriteria).toBeDefined()
    expect(input.acceptanceCriteria?.length).toBeGreaterThan(0)
    expect(input.acceptanceCriteria?.join('\n')).toContain(
      '在官方宿主内实际执行被测路径',
    )
    expect(input.dependsOn).toEqual(['2.5'])
    expect(input.priority).toBe('P1')
    expect(input.context.E2E_DEBT_SOURCE).toBe('feat-x/2.5')
    expect(input.context.E2E_DEBT_SPECS).toBe(decl)
  })

  it('#5 Windows 反斜杠声明变体：归一校验段命中 → 照常派生，声明原文进简报与 context', async () => {
    const decl = 'e2e\\specs\\feat-x\\race-window.spec.ts'
    const inputs = await settleAfterPassingGate({ specsDecl: [decl] })
    expect(inputs).toHaveLength(1) // 归一后段 feat-x 命中，不因分隔符形态被拒、不因分隔符翻转派生
    const input = inputs[0] as {
      brief: string
      context: Record<string, string>
    }
    expect(input.brief).toContain(decl)
    expect(input.context.E2E_DEBT_SPECS).toBe(decl)
  })

  it('#6 源卡 ui/function 混档 + 欠账 note 非空 → 派生卡只继承 ui 档、note 进简报（与现状一致）', async () => {
    const decl = 'e2e/specs/feat-x/race-window.spec.ts'
    const inputs = await settleAfterPassingGate({
      specsDecl: [decl],
      tiers: ['ui', 'function'],
      note: NOTE,
    })
    expect(inputs).toHaveLength(1)
    const input = inputs[0] as { tiers?: string[]; brief: string }
    expect(input.tiers).toEqual(['ui']) // bug 5e255d63：派生卡只继承源卡 ui / public-api 档
    expect(input.brief).toContain(NOTE)
    expect(input.brief).toContain('欠账声明不构成本卡的完成证据')
  })
})

describe('改进7 · e2e 红灯基线清单透传（claimForDispatch → claimTask）', () => {
  it('args.e2eBaselineRedCases 随 claimTask 入参递达（简报 E2E_BASELINE_RED 行载体）', async () => {
    const claimInputs: unknown[] = []
    const claim = {
      task: snapshot(),
      dispatchPrompt: 'P',
      persona: 'PERSONA',
      digest: 'digestabc123',
      reclaimed: false,
    }
    const tasks = {
      claimTask: async (input: unknown) => {
        claimInputs.push(input)
        return claim
      },
      taskStats: async () => ({
        total: 1,
        byStatus: {
          pending: 0,
          in_progress: 1,
          blocked: 0,
          completed: 0,
          skipped: 0,
          rejected: 0,
          suspended: 0,
          interrupted: 0,
        },
        unmetPending: 0,
        gatedPending: 0,
      }),
    } as unknown as TasksService
    const deps: DispatchCoreDeps = { tasks, spawn: async () => handle() }
    const attribution: { slug?: string } = {}
    const exec: DispatchCoreExec = {
      attribution,
      parent: {},
      signal: undefined,
      verb: 'run-dag-tasks',
    }
    const args: DispatchCoreArgs = {
      identity: { sessionId: 'owner-1', loopSourced: true },
      guardKey: 'loop-1',
      projectId: 'p-1',
      source: { slug: 'feat-x' },
      e2eBaselineRedCases: ['e2e/specs/a.spec.ts'],
    }
    const result = await claimForDispatch(deps, exec, args)
    expect(result.kind).toBe('claimed')
    expect(claimInputs[0]).toMatchObject({
      e2eBaselineRedCases: ['e2e/specs/a.spec.ts'],
    })
  })
})
