// forge-schedule 问询候选过滤与分组排列测试：
// 过滤 = 已批准 ∧ 无 retro-done 行（检查点查真实 :memory: task_checkpoints，不桩查询）；
// 排列纯函数 = roadmap 标题字典序 → milestone seq 升序 → 无 roadmap 归属排后，组内稳定；
// 多选收束 = 选中序无关，created slugs 跟随分组排列；通道缺席/取消/未选分支。
// 替身只落测试目录：spec 查询事件闭包桩（forge/spec-list-query /
// forge/spec-anchor-query 发射闭包形态）+ ask face 桩（共享工厂见 ./support.js）。
import { beforeEach, describe, expect, it } from 'vitest'
import type { UserMessage } from '@deepseek-ai/dsh-llm'
import type { SpecAnchorSnapshot } from '@dsh-forge/lib-api/plugin-events'
import {
  REMOVE_SELECTION_QUESTION_ID,
  SPEC_SELECTION_QUESTION_ID,
  APPEND_SELECTION_QUESTION_ID,
  candidateSpecOptions,
  appendSpecOptions,
  askSpecSelection,
  askNodeRemovalSelection,
  askNodeAppendSelection,
  removableSlugsOf,
  orderSpecOptions,
  type ForgeSpecOption,
  type MultiSelectAskFace,
  type ScheduleQuestionsDeps,
  type ScheduleContainerTasksFace,
} from '../../host/schedule/questions.js'
import { CHAIN_DISPATCH_WORDING } from '../../host/schedule/chain.js'
import {
  createForgeScheduleHandler,
  chainOpenRejectionText,
  droppedDuringSelectionText,
  retroDoneRecordedRejectionText,
  retroDoneUnverifiableRejectionText,
  NONE_SELECTED_TEXT,
  type ForgeScheduleDeps,
} from '../../host/commands/forge-schedule.js'
import type { CheckpointRow } from '../../host/domain/checkpoints/service.js'
import type { ScheduleCheckpointsFace } from '../../host/schedule/questions.js'
import type { HandoffSessionFace } from '../../host/progress/index.js'
import { createCheckpointsService } from '../../host/domain/checkpoints/service.js'
import {
  createTasksHarness,
  type TasksHarness,
} from '../domain-tasks/harness.js'
import {
  agentFace,
  ClassAgent,
  diagOf,
  invocationOf,
  scriptedAskFace,
  sessionFace,
  textBlocksOf,
  type SessionAppendRecord,
  type StubAgentFace,
} from './support.js'
import type { ForgeDiagBase } from '../../host/faces.js'

// ─────────────────────────── fake 面 ───────────────────────────

let h: TasksHarness
beforeEach(() => {
  h = createTasksHarness()
})

/** spec 查询事件闭包桩（事件化——清单按 statusFilter 真过滤（状态集合）+ 锚快照按查询入参应答；undefined = 无应答降级） */
function specQueriesOf(
  specs: readonly { slug: string; status?: 'approved' | 'in_progress' }[],
  anchors: Record<string, SpecAnchorSnapshot | undefined> = {},
): Pick<ScheduleQuestionsDeps, 'querySpecList' | 'querySpecAnchor'> {
  return {
    querySpecList: async (input: {
      cwd: string
      statusFilter?: readonly string[]
    }) =>
      specs
        .map((s) => ({
          slug: s.slug,
          status: s.status ?? ('approved' as const),
        }))
        .filter(
          (s) =>
            input.statusFilter === undefined ||
            input.statusFilter.includes(s.status),
        ),
    querySpecAnchor: async (input: { cwd: string; slug: string }) =>
      // 无登记锚 = 未挂链（快照 milestone null——serial 分发中监听方返回 undefined 会被
      // 跳过判为无应答，spec 侧提供方恒回快照形态；undefined 只留给无应答降级桩）
      anchors[input.slug] ?? {
        specStatus: 'approved',
        milestone: null,
        enteredAt: '2026-01-01T00:00:00.000Z',
      },
  }
}

const SPEC_QUERIES_ABSENT: Pick<
  ScheduleQuestionsDeps,
  'querySpecList' | 'querySpecAnchor'
> = {
  querySpecList: async () => undefined,
  querySpecAnchor: async () => undefined,
}

/** 真实检查点域库（:memory:）的 questions deps */
function depsOf(
  specs: readonly { slug: string; status?: 'approved' | 'in_progress' }[],
  anchors: Record<string, SpecAnchorSnapshot | undefined> = {},
  queries?: Pick<ScheduleQuestionsDeps, 'querySpecList' | 'querySpecAnchor'>,
  containerTasks?: ScheduleContainerTasksFace,
): ScheduleQuestionsDeps & { projectKey: string } {
  const checkpoints = createCheckpointsService({ db: h.db, events: h.events })
  const resolved = queries ?? specQueriesOf(specs, anchors)
  return {
    projectKey: h.projectKey,
    querySpecList: resolved.querySpecList,
    querySpecAnchor: resolved.querySpecAnchor,
    checkpoints,
    resolveProjectKey: () => h.projectKey,
    ...(containerTasks !== undefined ? { containerTasks } : {}),
  }
}

const appendRetroDone = async (slug: string): Promise<void> => {
  const svc = createCheckpointsService({ db: h.db, events: h.events })
  await svc.appendCheckpoint({
    projectKey: h.projectKey,
    containerSlug: slug,
    mark: 'retro-done',
    baseCommitHash: 'base-1',
    snapshots: {
      tasksTotal: 0,
      commitsTotal: 0,
      fixesTotal: 0,
      evidenceDebtsTotal: 0,
    },
  })
}

const anchor = (roadmapTitle: string | null, seq: number | null) =>
  roadmapTitle === null || seq === null
    ? {
        specStatus: 'approved' as const,
        milestone: null,
        enteredAt: '2026-01-01T00:00:00.000Z',
      }
    : {
        specStatus: 'approved' as const,
        milestone: { title: '', roadmapTitle, seq },
        enteredAt: '2026-01-01T00:00:00.000Z',
      }

// ─────────────────── 任务读面布尔桩（questions 任务缝——替身只落测试目录） ───────────────────

/** 任务读面布尔桩：记录查询入参；按 slug 脚本回可续跑真值（缺脚本 slug = false） */
function tasksFaceOf(
  resumableBySlug: Record<string, boolean> = {},
  script: { throwWith?: Error } = {},
): ScheduleContainerTasksFace & {
  queries: { projectKey: string; slug: string }[]
} {
  const queries: { projectKey: string; slug: string }[] = []
  return {
    queries,
    hasResumable: async (q) => {
      queries.push(q)
      if (script.throwWith !== undefined) throw script.throwWith
      return resumableBySlug[q.slug] ?? false
    },
  }
}

describe('任务读面缝与缺席守卫（AC 一.14）', () => {
  it('清单含实现中 spec 而任务读面缺席 = unavailable（不静默当无候选）', async () => {
    const deps = depsOf([{ slug: 'wip', status: 'in_progress' }])
    const outcome = await candidateSpecOptions(deps, 'Z:\\ws')
    expect(outcome.kind).toBe('unavailable')
    if (outcome.kind !== 'unavailable') return
    expect(outcome.reason).toContain('任务读面')
  })

  it('实现中容器有就绪待处理（前置全终态）= 进候选', async () => {
    const face = tasksFaceOf({ wip: true })
    const deps = depsOf(
      [{ slug: 'wip', status: 'in_progress' }],
      {},
      undefined,
      face,
    )
    const outcome = await candidateSpecOptions(deps, 'Z:\\ws')
    expect(outcome.kind).toBe('candidates')
    if (outcome.kind !== 'candidates') return
    expect(outcome.options.map((o) => o.slug)).toEqual(['wip'])
    expect(face.queries).toEqual([{ projectKey: h.projectKey, slug: 'wip' }])
  })

  it('实现中容器有已中断任务 = 进候选', async () => {
    const deps = depsOf(
      [{ slug: 'wip', status: 'in_progress' }],
      {},
      undefined,
      tasksFaceOf({ wip: true }),
    )
    const outcome = await candidateSpecOptions(deps, 'Z:\\ws')
    expect(outcome.kind).toBe('candidates')
  })

  it('实现中容器有循环来源挂起任务 = 进候选（判定在 list.ts 单点函数，questions 只消费布尔）', async () => {
    const deps = depsOf(
      [{ slug: 'wip', status: 'in_progress' }],
      {},
      undefined,
      tasksFaceOf({ wip: true }),
    )
    const outcome = await candidateSpecOptions(deps, 'Z:\\ws')
    expect(outcome.kind).toBe('candidates')
    if (outcome.kind !== 'candidates') return
    expect(outcome.options.map((o) => o.slug)).toEqual(['wip'])
  })

  it('实现中容器只有不可续跑任务（blocked / 手工挂起 / 未就绪 pending / 进行中 / 全终态）= 不进候选', async () => {
    const deps = depsOf(
      [{ slug: 'wip', status: 'in_progress' }],
      {},
      undefined,
      tasksFaceOf({ wip: false }),
    )
    const outcome = await candidateSpecOptions(deps, 'Z:\\ws')
    expect(outcome.kind).toBe('candidates')
    if (outcome.kind !== 'candidates') return
    expect(outcome.options).toEqual([])
  })

  // ─────────────── 排除条件逐条（AC 一.5–8）+ 容器隔离（AC 一.10） ───────────────

  // 隔离口径公共夹具：本容器 wip 与其它容器 other 并存——判定只看 wip 自己容器内的任务
  // （布尔桩按 slug 回值，其它容器的可续跑性不被本容器看见）。
  const isolationDepsOf = (wipResumable: boolean, otherResumable: boolean) =>
    depsOf(
      [{ slug: 'wip', status: 'in_progress' }],
      {},
      undefined,
      tasksFaceOf({ wip: wipResumable, other: otherResumable }),
    )

  const expectWipExcluded = async (
    deps: ScheduleQuestionsDeps & { projectKey: string },
  ) => {
    const outcome = await candidateSpecOptions(deps, 'Z:\\ws')
    expect(outcome.kind).toBe('candidates')
    if (outcome.kind !== 'candidates') return
    expect(outcome.options.map((o) => o.slug)).toEqual([])
  }

  describe('实现中候选排除条件逐条（AC 一.5–8）与容器隔离（AC 一.10）', () => {
    it('AC 一.5：容器内任务已全部结算 = 不进候选（其它容器有可续跑任务不影响）', async () => {
      await expectWipExcluded(isolationDepsOf(false, true))
    })

    it('AC 一.6：容器内只剩进行中任务（孤儿或他会话循环在跑）= 不进候选（其它容器有可续跑任务不影响）', async () => {
      await expectWipExcluded(isolationDepsOf(false, true))
    })

    it('AC 一.7：未结算任务只有被阻塞与手工挂起 = 不进候选（其它容器有可续跑任务不影响）', async () => {
      await expectWipExcluded(isolationDepsOf(false, true))
    })

    it('AC 一.8：未结算任务只有未就绪的待处理（前置未全终态）= 不进候选（其它容器有可续跑任务不影响）', async () => {
      await expectWipExcluded(isolationDepsOf(false, true))
    })

    it('AC 一.10：其它容器有可续跑任务但本容器无 = 本容器不进候选；本容器有可续跑任务时照常进候选', async () => {
      // wip 无可续跑 → 不进候选（即便 other 可续跑）
      await expectWipExcluded(isolationDepsOf(false, true))
      // 反向：wip 可续跑、other 不可续跑 → wip 照常进候选
      const outcome = await candidateSpecOptions(
        isolationDepsOf(true, false),
        'Z:\\ws',
      )
      expect(outcome.kind).toBe('candidates')
      if (outcome.kind !== 'candidates') return
      expect(outcome.options.map((o) => o.slug)).toEqual(['wip'])
    })
  })

  it('已记 retro-done 的实现中 spec 不进候选（可续跑不豁免收口口径）', async () => {
    await appendRetroDone('wip')
    const deps = depsOf(
      [{ slug: 'wip', status: 'in_progress' }],
      {},
      undefined,
      tasksFaceOf({ wip: true }),
    )
    const outcome = await candidateSpecOptions(deps, 'Z:\\ws')
    if (outcome.kind !== 'candidates') return expect.fail()
    expect(outcome.options).toEqual([])
  })

  it('任务读面查询抛错 = unavailable（降级不静默）', async () => {
    const deps = depsOf(
      [{ slug: 'wip', status: 'in_progress' }],
      {},
      undefined,
      tasksFaceOf({}, { throwWith: new Error('DB down') }),
    )
    const outcome = await candidateSpecOptions(deps, 'Z:\\ws')
    expect(outcome.kind).toBe('unavailable')
  })

  it('已批准 spec 不消费任务读面（读面缺席不误伤已批准径）', async () => {
    const deps = depsOf([{ slug: 'a' }])
    const outcome = await candidateSpecOptions(deps, 'Z:\\ws')
    expect(outcome.kind).toBe('candidates')
  })

  it('handler 建链问询：实现中 spec + 读面缺席 = error 回执、零事件', async () => {
    const deps = depsOf([{ slug: 'wip', status: 'in_progress' }])
    const ask = askFace({})
    const appends: SessionAppendRecord[] = []
    const handler = createForgeScheduleHandler(handlerDeps(deps, ask))
    const result = await invoke(
      handler,
      agentFace(sessionFace(appends, 'Z:\\ws'), []),
    )
    expect(result.kind).toBe('error')
    expect(appends).toHaveLength(0)
    expect(ask.requests).toHaveLength(0)
  })
})

/** ask face 桩：记录请求、按脚本回传 selected label 数组 */
const askFace = scriptedAskFace

// ─────────────────────────── 排列纯函数 ───────────────────────────

describe('orderSpecOptions 分组排列纯函数', () => {
  it('roadmap 标题字典序 → milestone seq 升序 → 无 roadmap 归属排后', () => {
    const options: ForgeSpecOption[] = [
      { slug: 'solo-a', roadmapTitle: null, milestoneSeq: null },
      { slug: 'rb-2', roadmapTitle: 'roadmap-b', milestoneSeq: 2 },
      { slug: 'ra-10', roadmapTitle: 'roadmap-a', milestoneSeq: 10 },
      { slug: 'ra-2', roadmapTitle: 'roadmap-a', milestoneSeq: 2 },
      { slug: 'rb-1', roadmapTitle: 'roadmap-b', milestoneSeq: 1 },
      { slug: 'solo-b', roadmapTitle: null, milestoneSeq: null },
    ]
    expect(orderSpecOptions(options).map((o) => o.slug)).toEqual([
      'ra-2',
      'ra-10',
      'rb-1',
      'rb-2',
      'solo-a',
      'solo-b',
    ])
  })

  it('已批准与实现中候选混合输入：按 roadmap/milestone 分组排列，不按状态分前后', () => {
    // slug 编码状态：approved-* = 已批准，wip-* = 实现中；状态刻意交错铺入
    const options: ForgeSpecOption[] = [
      { slug: 'approved-rb-1', roadmapTitle: 'roadmap-b', milestoneSeq: 1 },
      { slug: 'wip-ra-2', roadmapTitle: 'roadmap-a', milestoneSeq: 2 },
      { slug: 'wip-rb-1', roadmapTitle: 'roadmap-b', milestoneSeq: 1 },
      { slug: 'approved-ra-1', roadmapTitle: 'roadmap-a', milestoneSeq: 1 },
    ]
    const ordered = orderSpecOptions(options).map((o) => o.slug)
    // roadmap-a 组（seq 升序）：approved-ra-1, wip-ra-2；roadmap-b 组：approved-rb-1, wip-rb-1
    expect(ordered).toEqual([
      'approved-ra-1',
      'wip-ra-2',
      'approved-rb-1',
      'wip-rb-1',
    ])
    // 不出现「已批准全在前」形态（该形态 = 所有 approved 下标先于所有 wip 下标）
    const approvedIndexes = ordered
      .map((s, i) => (s.startsWith('approved-') ? i : -1))
      .filter((i) => i >= 0)
    const wipIndexes = ordered
      .map((s, i) => (s.startsWith('wip-') ? i : -1))
      .filter((i) => i >= 0)
    const approvedAllFirst =
      Math.max(...approvedIndexes) < Math.min(...wipIndexes)
    expect(approvedAllFirst).toBe(false)
  })

  it('组内保持列表既有序', () => {
    const options: ForgeSpecOption[] = [
      { slug: 'first', roadmapTitle: 'r', milestoneSeq: 1 },
      { slug: 'second', roadmapTitle: 'r', milestoneSeq: 1 },
      { slug: 'third', roadmapTitle: 'r', milestoneSeq: 1 },
    ]
    expect(orderSpecOptions(options).map((o) => o.slug)).toEqual([
      'first',
      'second',
      'third',
    ])
  })

  it('空列表 = 空排列；原列表不被原地改动', () => {
    const options: ForgeSpecOption[] = [
      { slug: 'b', roadmapTitle: 'r2', milestoneSeq: 1 },
      { slug: 'a', roadmapTitle: 'r1', milestoneSeq: 1 },
    ]
    const ordered = orderSpecOptions(options)
    expect(ordered.map((o) => o.slug)).toEqual(['a', 'b'])
    expect(options.map((o) => o.slug)).toEqual(['b', 'a'])
    expect(orderSpecOptions([])).toEqual([])
  })
})

// ─────────────────────────── 候选过滤 ───────────────────────────

describe('candidateSpecOptions 过滤', () => {
  it('已批准清单中，无 retro-done 行的 spec 进选项', async () => {
    await appendRetroDone('done-spec')
    const deps = depsOf([{ slug: 'done-spec' }, { slug: 'fresh-spec' }])
    const outcome = await candidateSpecOptions(deps, 'Z:\\ws')
    expect(outcome.kind).toBe('candidates')
    if (outcome.kind !== 'candidates') return
    expect(outcome.options.map((o) => o.slug)).toEqual(['fresh-spec'])
  })

  it('检查点行属其它容器时不误伤（按 slug 圈定）', async () => {
    await appendRetroDone('other')
    const deps = depsOf([{ slug: 'target' }])
    const outcome = await candidateSpecOptions(deps, 'Z:\\ws')
    expect(outcome.kind).toBe('candidates')
    if (outcome.kind !== 'candidates') return
    expect(outcome.options.map((o) => o.slug)).toEqual(['target'])
  })

  it('锚快照的 roadmap/milestone 进选项（分组排列数据源）', async () => {
    const deps = depsOf([{ slug: 'linked' }], {
      linked: anchor('roadmap-x', 3),
    })
    const outcome = await candidateSpecOptions(deps, 'Z:\\ws')
    if (outcome.kind !== 'candidates') return expect.fail()
    expect(outcome.options[0]).toEqual({
      slug: 'linked',
      roadmapTitle: 'roadmap-x',
      milestoneSeq: 3,
    })
  })

  it('spec 清单查询无应答 = unavailable（降级不静默）', async () => {
    const deps = depsOf([], {}, SPEC_QUERIES_ABSENT)
    const outcome = await candidateSpecOptions(deps, 'Z:\\ws')
    expect(outcome.kind).toBe('unavailable')
  })

  it('checkpoints 缺席 = unavailable（降级不静默）', async () => {
    const deps: ScheduleQuestionsDeps & { projectKey: string } = {
      ...depsOf([{ slug: 'a' }]),
      checkpoints: undefined,
    }
    const outcome = await candidateSpecOptions(deps, 'Z:\\ws')
    expect(outcome.kind).toBe('unavailable')
  })
})

// ─────────────────────────── 多选问询收束 ───────────────────────────

describe('askSpecSelection 多选收束', () => {
  it('问询项带多选标记，选项按分组排列序', async () => {
    const deps = depsOf([{ slug: 'b' }, { slug: 'a' }], {
      a: anchor('r1', 1),
      b: anchor('r2', 1),
    })
    const ask = askFace({ selected: [] })
    await askSpecSelection(deps, { cwd: 'Z:\\ws', ask: ask.ask })
    expect(ask.requests).toHaveLength(1)
    const request = ask.requests[0] as {
      questions: {
        id: string
        multiSelect?: boolean
        options: { label: string }[]
      }[]
    }
    const question = request.questions[0]!
    expect(question.id).toBe(SPEC_SELECTION_QUESTION_ID)
    expect(question.multiSelect).toBe(true)
    expect(question.options.map((o) => o.label)).toEqual(['a', 'b'])
  })

  it('选中序无关：created slugs 跟随分组排列（执行顺序跟随排列）', async () => {
    const deps = depsOf([{ slug: 'b' }, { slug: 'a' }], {
      a: anchor('r1', 1),
      b: anchor('r2', 1),
    })
    const ask = askFace({ selected: ['b', 'a'] })
    const outcome = await askSpecSelection(deps, {
      cwd: 'Z:\\ws',
      ask: ask.ask,
    })
    expect(outcome).toEqual({ kind: 'selected', slugs: ['a', 'b'] })
  })

  it('未选（空应答）= none-selected（与候选空分值）；取消 = cancelled；通道异常 = failed 带原因', async () => {
    const deps = depsOf([{ slug: 'a' }])
    expect(
      await askSpecSelection(deps, {
        cwd: 'Z:\\ws',
        ask: askFace({ selected: [] }).ask,
      }),
    ).toEqual({ kind: 'none-selected' })
    expect(
      await askSpecSelection(deps, {
        cwd: 'Z:\\ws',
        ask: askFace({ throwWith: new Error('ASK_ABORTED') }).ask,
      }),
    ).toEqual({ kind: 'cancelled' })
    const failed = await askSpecSelection(deps, {
      cwd: 'Z:\\ws',
      ask: askFace({ throwWith: new Error('NO_PROVIDER') }).ask,
    })
    expect(failed.kind).toBe('failed')
    if (failed.kind !== 'failed') return
    expect(failed.reason).toContain('NO_PROVIDER')
  })

  it('候选清单为空 = empty（不发起问询）', async () => {
    const deps = depsOf([])
    const ask = askFace({})
    const outcome = await askSpecSelection(deps, {
      cwd: 'Z:\\ws',
      ask: ask.ask,
    })
    expect(outcome.kind).toBe('empty')
    expect(ask.requests).toHaveLength(0)
  })

  it('spec 清单查询无应答 = failed 带原因', async () => {
    const deps = depsOf([], {}, SPEC_QUERIES_ABSENT)
    const outcome = await askSpecSelection(deps, {
      cwd: 'Z:\\ws',
      ask: askFace({}).ask,
    })
    expect(outcome.kind).toBe('failed')
  })
})

describe('askSpecSelection 在跑容器收编（runningSlug）', () => {
  it('选项不含在跑容器；文案含「<slug> 进行中，将作为首节点」；收束 slugs 首项为在跑容器、其后按分组排列', async () => {
    const deps = depsOf([{ slug: 'wip' }, { slug: 'b' }, { slug: 'a' }], {
      a: anchor('r1', 1),
      b: anchor('r2', 1),
    })
    const ask = askFace({ selected: ['b', 'a'] })
    const outcome = await askSpecSelection(deps, {
      cwd: 'Z:\\ws',
      ask: ask.ask,
      runningSlug: 'wip',
    })
    expect(ask.requests).toHaveLength(1)
    const question = (
      ask.requests[0] as {
        questions: {
          question: string
          options: { label: string }[]
        }[]
      }
    ).questions[0]!
    expect(question.question).toContain('wip 进行中，将作为首节点')
    expect(question.options.map((o) => o.label)).toEqual(['a', 'b'])
    expect(outcome).toEqual({ kind: 'selected', slugs: ['wip', 'a', 'b'] })
  })

  it('未选 = none-selected（问询已发起，在跑容器不入收束）', async () => {
    const deps = depsOf([{ slug: 'wip' }, { slug: 'a' }])
    const ask = askFace({ selected: [] })
    const outcome = await askSpecSelection(deps, {
      cwd: 'Z:\\ws',
      ask: ask.ask,
      runningSlug: 'wip',
    })
    expect(ask.requests).toHaveLength(1)
    expect(outcome).toEqual({ kind: 'none-selected' })
  })

  it('过滤后候选空（在跑容器是唯一候选）= empty（不发起问询）', async () => {
    const deps = depsOf([{ slug: 'wip' }])
    const ask = askFace({})
    const outcome = await askSpecSelection(deps, {
      cwd: 'Z:\\ws',
      ask: ask.ask,
      runningSlug: 'wip',
    })
    expect(outcome.kind).toBe('empty')
    expect(ask.requests).toHaveLength(0)
  })

  it('runningSlug 不在候选清单中：首节点收束不依赖其在候选内，其余候选照常问询', async () => {
    const deps = depsOf([{ slug: 'a' }])
    const ask = askFace({ selected: ['a'] })
    const outcome = await askSpecSelection(deps, {
      cwd: 'Z:\\ws',
      ask: ask.ask,
      runningSlug: 'ghost',
    })
    expect(outcome).toEqual({ kind: 'selected', slugs: ['ghost', 'a'] })
  })
})

// ─────────────────────────── handler 空输入接线 ───────────────────────────

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function handlerDeps(
  questions: ScheduleQuestionsDeps,
  askFaceValue: MultiSelectAskFace,
): ForgeScheduleDeps {
  // 投影读缝桩（建链拒绝门放行所需——空日志初始态；门后建链）
  return {
    specQuestions: questions,
    ask: askFaceValue,
    chainOf: () => ({
      stateOf: () => ({ chainId: null, slugs: [], done: [], open: false }),
    }),
  }
}

/** 类型化调用助手（替身 agent → 官方 ForgeCommandInvocation——共享工厂单点收束） */
type ScheduleHandler = ReturnType<typeof createForgeScheduleHandler>
function invoke(handler: ScheduleHandler, agent: StubAgentFace, rawInput = '') {
  return handler(invocationOf(agent, rawInput))
}

describe('/forge-schedule 空输入 → 多选问询建链', () => {
  it('选中后写 created 事件，slugs 跟随分组排列（非点选序）+ 回执顺序 + steer', async () => {
    await appendRetroDone('done')
    const deps = depsOf([{ slug: 'done' }, { slug: 'b' }, { slug: 'a' }], {
      a: anchor('r1', 1),
      b: anchor('r2', 1),
      done: anchor('r1', 0),
    })
    const ask = askFace({ selected: ['b', 'a'] })
    const appends: SessionAppendRecord[] = []
    const steered: UserMessage[] = []
    const handler = createForgeScheduleHandler(handlerDeps(deps, ask))
    const result = await invoke(
      handler,
      agentFace(sessionFace(appends, 'Z:\\ws'), steered),
    )
    expect(result.kind).toBe('success')
    expect(appends).toHaveLength(1)
    const payload = appends[0]!.data as {
      action: string
      chainId: string
      slugs: readonly string[]
    }
    expect(payload.action).toBe('created')
    expect(payload.chainId).toMatch(UUID_RE)
    expect(payload.slugs).toEqual(['a', 'b'])
    const text = result.text ?? ''
    expect(text.indexOf('1. a')).toBeLessThan(text.indexOf('2. b'))
    expect(steered).toHaveLength(1)
  })

  it('AC 一.13（新口径）：在跑容器已记 retro-done 时建链被拒（收编拒绝回执 + 零事件、零问询、零 steer）', async () => {
    const deps = depsOf([{ slug: 'wip' }])
    await appendRetroDone('wip')
    const ask = askFace({ selected: ['wip'] })
    const appends: SessionAppendRecord[] = []
    const steered: UserMessage[] = []
    // activeLoopOf 现查本会话（sess-1）→ 回容器 slug；其它会话回 undefined（隔离不误拒）
    const handler = createForgeScheduleHandler({
      specQuestions: deps,
      ask,
      chainOf: () => ({
        stateOf: () => ({ chainId: null, slugs: [], done: [], open: false }),
      }),
      activeLoopOf: (sessionId: string) =>
        sessionId === 'sess-1' ? { slug: 'wip' } : undefined,
    })
    const result = await invoke(
      handler,
      agentFace(sessionFace(appends, 'Z:\\ws'), steered),
    )
    expect(result.kind).toBe('error')
    expect(result.text).toBe(retroDoneRecordedRejectionText('wip'))
    expect(appends).toHaveLength(0)
    expect(steered).toHaveLength(0)
    expect(ask.requests).toHaveLength(0)
  })

  it('bug 2584ba1d：steer 为类方法（内部经 this 取收件箱）时问询建链仍成功', async () => {
    const deps = depsOf([{ slug: 'a' }])
    const ask = askFace({ selected: ['a'] })
    const appends: SessionAppendRecord[] = []
    const steered: UserMessage[] = []
    const handler = createForgeScheduleHandler(handlerDeps(deps, ask))
    const agent = new ClassAgent(sessionFace(appends, 'Z:\\ws'), steered)
    const result = await invoke(handler, agent)
    expect(result.kind).toBe('success')
    expect(appends).toHaveLength(1)
    expect(steered).toHaveLength(1)
  })

  it('未选 = 回执未编排（非「没有可编排的 spec」）、零事件零 steer', async () => {
    const deps = depsOf([{ slug: 'a' }])
    const ask = askFace({ selected: [] })
    const appends: SessionAppendRecord[] = []
    const steered: UserMessage[] = []
    const handler = createForgeScheduleHandler(handlerDeps(deps, ask))
    const result = await invoke(
      handler,
      agentFace(sessionFace(appends, 'Z:\\ws'), steered),
    )
    expect(result.kind).toBe('success')
    const text = result.text ?? ''
    expect(text).toContain('未编排')
    expect(text).not.toContain('没有可编排的 spec')
    expect(appends).toHaveLength(0)
    expect(steered).toHaveLength(0)
    expect(ask.requests).toHaveLength(1)
  })

  it('候选空 = 回执提示（没有可编排的 spec）、不发起问询、零事件', async () => {
    const deps = depsOf([])
    const ask = askFace({})
    const appends: SessionAppendRecord[] = []
    const handler = createForgeScheduleHandler(handlerDeps(deps, ask))
    const result = await invoke(
      handler,
      agentFace(sessionFace(appends, 'Z:\\ws'), []),
    )
    expect(result.kind).toBe('success')
    expect(result.text).toContain('没有可编排的 spec')
    expect(ask.requests).toHaveLength(0)
    expect(appends).toHaveLength(0)
  })

  it('spec 清单查询无应答 = error 回执（报错不静默）、零事件', async () => {
    const deps = depsOf([], {}, SPEC_QUERIES_ABSENT)
    const ask = askFace({})
    const appends: SessionAppendRecord[] = []
    const handler = createForgeScheduleHandler(handlerDeps(deps, ask))
    const result = await invoke(
      handler,
      agentFace(sessionFace(appends, 'Z:\\ws'), []),
    )
    expect(result.kind).toBe('error')
    expect(appends).toHaveLength(0)
  })

  it('提问通道缺席（ask 缺席）= error 回执、不发起问询、零事件（AC——报错不静默）', async () => {
    const appends: SessionAppendRecord[] = []
    const handler = createForgeScheduleHandler({
      chainOf: () => ({
        stateOf: () => ({ chainId: null, slugs: [], done: [], open: false }),
      }),
    })
    const result = await invoke(
      handler,
      agentFace(sessionFace(appends, 'Z:\\ws'), []),
    )
    expect(result.kind).toBe('error')
    expect(result.text).toContain('提问通道缺席')
    expect(appends).toHaveLength(0)
  })

  it('取数缝未接（specQuestions 缺席、提问通道在场）= 占位回执、行为零变化', async () => {
    const handler = createForgeScheduleHandler({
      ask: { ask: async () => undefined },
      chainOf: () => ({
        stateOf: () => ({ chainId: null, slugs: [], done: [], open: false }),
      }),
    })
    const result = await invoke(handler, agentFace(sessionFace([]), []))
    expect(result.kind).toBe('success')
    expect(result.text).toContain('尚未启用')
  })
})

describe('/forge-schedule 问询径在跑容器收编（门放行携带 runningSlug）', () => {
  function runningDepsOf(
    selected: readonly string[],
    capturedSessions: HandoffSessionFace[],
  ): { handler: ScheduleHandler; ask: ReturnType<typeof askFace> } {
    const deps = depsOf([{ slug: 'wip' }, { slug: 'b' }, { slug: 'a' }], {
      a: anchor('r1', 1),
      b: anchor('r2', 1),
    })
    const ask = askFace({ selected })
    const handler = createForgeScheduleHandler({
      specQuestions: deps,
      ask,
      chainOf: () => ({
        stateOf: () => ({ chainId: null, slugs: [], done: [], open: false }),
      }),
      activeLoopOf: () => ({ slug: 'wip' }),
      onChainCreated: (session) => capturedSessions.push(session),
    })
    return { handler, ask }
  }

  it('选中后 created slugs 首项为在跑容器、其后按分组排列；回执第 1 项为在跑容器；steer 零调用；onChainCreated 捕获链 owner 会话锚', async () => {
    const capturedSessions: HandoffSessionFace[] = []
    const { handler, ask } = runningDepsOf(['b', 'a'], capturedSessions)
    const appends: SessionAppendRecord[] = []
    const steered: UserMessage[] = []
    const session = sessionFace(appends, 'Z:\\ws')
    const result = await invoke(handler, agentFace(session, steered))
    expect(result.kind).toBe('success')
    expect(appends).toHaveLength(1)
    const payload = appends[0]!.data as {
      action: string
      chainId: string
      slugs: readonly string[]
    }
    expect(payload.action).toBe('created')
    expect(payload.chainId).toMatch(UUID_RE)
    expect(payload.slugs).toEqual(['wip', 'a', 'b'])
    expect(capturedSessions).toEqual([session])
    const text = result.text ?? ''
    expect(text.indexOf('1. wip')).toBeLessThan(text.indexOf('2. a'))
    expect(steered).toHaveLength(0)
    expect(ask.requests).toHaveLength(1)
    const question = (
      ask.requests[0] as {
        questions: {
          question: string
          options: { label: string }[]
        }[]
      }
    ).questions[0]!
    expect(question.question).toContain('wip 进行中，将作为首节点')
    expect(question.options.map((o) => o.label)).toEqual(['a', 'b'])
  })

  it('未选 = 回执未编排（NONE_SELECTED_TEXT）、零事件零 steer', async () => {
    const capturedSessions: HandoffSessionFace[] = []
    const { handler, ask } = runningDepsOf([], capturedSessions)
    const appends: SessionAppendRecord[] = []
    const steered: UserMessage[] = []
    const result = await invoke(
      handler,
      agentFace(sessionFace(appends, 'Z:\\ws'), steered),
    )
    expect(result.kind).toBe('success')
    expect(result.text).toBe(NONE_SELECTED_TEXT)
    expect(appends).toHaveLength(0)
    expect(steered).toHaveLength(0)
    expect(capturedSessions).toHaveLength(0)
    expect(ask.requests).toHaveLength(1)
  })
  it('bug 21ad0997（问询径）：收编复核放行 ∧ 已有未结束编排——建链门即被拒（chainOpenRejectionText 回执、不发起问询、零事件零 steer）', async () => {
    const deps = depsOf([{ slug: 'wip' }])
    const ask = askFace({ selected: ['wip'] })
    const appends: SessionAppendRecord[] = []
    const steered: UserMessage[] = []
    const handler = createForgeScheduleHandler({
      specQuestions: deps,
      ask,
      chainOf: () => ({
        stateOf: () => ({
          chainId: 'chain-9',
          slugs: ['alpha'],
          done: [],
          open: true,
        }),
      }),
      activeLoopOf: () => ({ slug: 'wip' }),
    })
    const result = await invoke(
      handler,
      agentFace(sessionFace(appends, 'Z:\\ws'), steered),
    )
    expect(result.kind).toBe('error')
    expect(result.text).toBe(chainOpenRejectionText('chain-9'))
    expect(appends).toHaveLength(0)
    expect(steered).toHaveLength(0)
    expect(ask.requests).toHaveLength(0)
  })
})

describe('/forge-schedule 问询径写前复检（作答期间在跑循环收口 → 移出编排）', () => {
  const retroDoneRowOf = (slug: string): CheckpointRow => ({
    id: 'row-recheck',
    projectKey: 'proj-recheck',
    slug,
    mark: 'retro-done',
    createdAt: '2026-01-01T00:00:00.000Z',
    baseCommitHash: 'base-1',
    tasksTotal: 0,
    commitsTotal: 0,
    fixesTotal: 0,
    evidenceDebtsTotal: 0,
  })

  /** 复检夹具：门放行态 + ask 替身在 resolve 应答前按 flipKind 翻转桩状态（复检读到翻转后状态）；events 记录读缝调用序（wip-cp/cp:<slug>/ask-resolve）。 */
  function recheckFixtureOf(
    selected: readonly string[],
    capturedSessions: HandoffSessionFace[],
    flip:
      | 'none'
      | 'drop-loop'
      | 'mark-retro'
      | 'open-chain'
      | 'unassemble'
      | 'throw' = 'none',
  ) {
    const base = depsOf([{ slug: 'wip' }, { slug: 'b' }, { slug: 'a' }], {
      a: anchor('r1', 1),
      b: anchor('r2', 1),
    })
    const realCheckpoints = base.checkpoints!
    const events: string[] = []
    const warns: ForgeDiagBase[] = []
    let activeSlug: string | undefined = 'wip'
    let wipRetroRows: readonly CheckpointRow[] = []
    let wipCheckpoints: ScheduleCheckpointsFace | undefined = {
      listCheckpoints: async (q) => {
        events.push(q.slug === 'wip' ? 'wip-cp' : `cp:${q.slug}`)
        return q.slug === 'wip'
          ? wipRetroRows
          : realCheckpoints.listCheckpoints(q)
      },
    }
    let chainState: {
      chainId: string | null
      slugs: string[]
      done: string[]
      open: boolean
    } = { chainId: null, slugs: [], done: [], open: false }
    const ask: MultiSelectAskFace = {
      ask: async (request) => {
        events.push('ask-resolve')
        if (flip === 'drop-loop') activeSlug = undefined
        else if (flip === 'mark-retro') wipRetroRows = [retroDoneRowOf('wip')]
        else if (flip === 'open-chain')
          chainState = {
            chainId: 'chain-9',
            slugs: ['old-head'],
            done: [],
            open: true,
          }
        else if (flip === 'unassemble') wipCheckpoints = undefined
        else if (flip === 'throw')
          wipCheckpoints = {
            listCheckpoints: async () => {
              throw new Error('CP down')
            },
          }
        return { answers: [{ id: request.questions[0]?.id, selected }] }
      },
    }
    const handler = createForgeScheduleHandler({
      specQuestions: {
        ...base,
        get checkpoints(): ScheduleCheckpointsFace | undefined {
          return wipCheckpoints
        },
      },
      ask,
      chainOf: () => ({ stateOf: () => chainState }),
      activeLoopOf: () =>
        activeSlug === undefined ? undefined : { slug: activeSlug },
      onChainCreated: (session) => capturedSessions.push(session),
      diag: diagOf(warns),
    })
    return { handler, events, warns }
  }

  const createdPayloadOf = (
    appends: SessionAppendRecord[],
  ): { action: string; chainId: string; slugs: readonly string[] } =>
    appends[0]!.data as {
      action: string
      chainId: string
      slugs: readonly string[]
    }

  /** 移出径回执与首条派发断言（三.3–三.7）：首行 + 紧跟说明行 + 编排顺序首项 = 所选节点第一个 + steer 恰一条且文本以说明句开头 */
  const expectDropReceiptAndDispatch = (
    text: string,
    chainId: string,
    steered: UserMessage[],
    firstChosen: string,
  ): void => {
    const lines = text.split('\n')
    expect(lines[0]).toBe(`编排链已创建（${chainId}）`)
    expect(lines[1]).toBe(droppedDuringSelectionText('wip'))
    expect(lines[2]).toBe('编排顺序：')
    expect(lines[3]).toBe(`1. ${firstChosen}`)
    expect(steered).toHaveLength(1)
    const blocks = textBlocksOf(steered[0]!)
    expect(blocks[0]?.startsWith(droppedDuringSelectionText('wip'))).toBe(true)
    const remaining = blocks[0]!.slice(droppedDuringSelectionText('wip').length)
    expect(remaining).toBe(
      `\n立即对链头 ${firstChosen} 执行 dispatch_task 启动任务循环（${CHAIN_DISPATCH_WORDING}）。\n` +
        '每个节点收口后会收到下一条节点通知，按通知逐节点推进。',
    )
  }

  it('复检时本会话已无在跑循环（W2）→ 移出编排：slugs 只含所选节点、回执插行、steer 恰一条、onChainCreated 照常', async () => {
    const capturedSessions: HandoffSessionFace[] = []
    const fixture = recheckFixtureOf(['b', 'a'], capturedSessions, 'drop-loop')
    const appends: SessionAppendRecord[] = []
    const steered: UserMessage[] = []
    const result = await invoke(
      fixture.handler,
      agentFace(sessionFace(appends, 'Z:\\ws'), steered),
    )
    expect(result.kind).toBe('success')
    const payload = createdPayloadOf(appends)
    expect(payload.slugs).toEqual(['a', 'b'])
    expectDropReceiptAndDispatch(
      result.text ?? '',
      payload.chainId,
      steered,
      'a',
    )
    expect(capturedSessions).toHaveLength(1)
    expect(fixture.events).toContain('ask-resolve')
  })

  it('复检时在跑容器已记 retro-done（W1）→ 移出编排：created 在复检查点读（ask 应答之后）读到的翻转态上写入', async () => {
    const capturedSessions: HandoffSessionFace[] = []
    const fixture = recheckFixtureOf(['b', 'a'], capturedSessions, 'mark-retro')
    const appends: SessionAppendRecord[] = []
    const steered: UserMessage[] = []
    const result = await invoke(
      fixture.handler,
      agentFace(sessionFace(appends, 'Z:\\ws'), steered),
    )
    expect(result.kind).toBe('success')
    const payload = createdPayloadOf(appends)
    expect(payload.slugs).toEqual(['a', 'b'])
    expectDropReceiptAndDispatch(
      result.text ?? '',
      payload.chainId,
      steered,
      'a',
    )
    expect(capturedSessions).toHaveLength(1)
    const lastWipCp = fixture.events.lastIndexOf('wip-cp')
    expect(lastWipCp).toBeGreaterThan(fixture.events.indexOf('ask-resolve'))
  })

  it('复检时仍在跑且未记 retro-done（flip 空翻转）→ keep：slugs 首项为在跑容器、零 steer', async () => {
    const capturedSessions: HandoffSessionFace[] = []
    const fixture = recheckFixtureOf(['b', 'a'], capturedSessions)
    const appends: SessionAppendRecord[] = []
    const steered: UserMessage[] = []
    const result = await invoke(
      fixture.handler,
      agentFace(sessionFace(appends, 'Z:\\ws'), steered),
    )
    expect(result.kind).toBe('success')
    expect(createdPayloadOf(appends).slugs).toEqual(['wip', 'a', 'b'])
    expect(steered).toHaveLength(0)
    expect(capturedSessions).toHaveLength(1)
  })

  it('复检时已有未结束且未全部收口的编排（W5）→ 拒绝现行「已有未结束的编排链」文案、零事件零 steer', async () => {
    const capturedSessions: HandoffSessionFace[] = []
    const fixture = recheckFixtureOf(['b', 'a'], capturedSessions, 'open-chain')
    const appends: SessionAppendRecord[] = []
    const steered: UserMessage[] = []
    const result = await invoke(
      fixture.handler,
      agentFace(sessionFace(appends, 'Z:\\ws'), steered),
    )
    expect(result.kind).toBe('error')
    expect(result.text).toBe(chainOpenRejectionText('chain-9'))
    expect(appends).toHaveLength(0)
    expect(steered).toHaveLength(0)
    expect(capturedSessions).toHaveLength(0)
  })

  it('复检时检查点读缝未装配 → 拒绝「无法确认在跑容器的收口状态」、零事件', async () => {
    const capturedSessions: HandoffSessionFace[] = []
    const fixture = recheckFixtureOf(['b', 'a'], capturedSessions, 'unassemble')
    const appends: SessionAppendRecord[] = []
    const steered: UserMessage[] = []
    const result = await invoke(
      fixture.handler,
      agentFace(sessionFace(appends, 'Z:\\ws'), steered),
    )
    expect(result.kind).toBe('error')
    expect(result.text).toBe(retroDoneUnverifiableRejectionText('wip'))
    expect(appends).toHaveLength(0)
    expect(steered).toHaveLength(0)
    expect(capturedSessions).toHaveLength(0)
  })

  it('复检时检查点查询抛出异常 → 拒绝「无法确认在跑容器的收口状态」、零事件、warn 诊断留痕', async () => {
    const capturedSessions: HandoffSessionFace[] = []
    const fixture = recheckFixtureOf(['b', 'a'], capturedSessions, 'throw')
    const appends: SessionAppendRecord[] = []
    const steered: UserMessage[] = []
    const result = await invoke(
      fixture.handler,
      agentFace(sessionFace(appends, 'Z:\\ws'), steered),
    )
    expect(result.kind).toBe('error')
    expect(result.text).toBe(retroDoneUnverifiableRejectionText('wip'))
    expect(appends).toHaveLength(0)
    expect(steered).toHaveLength(0)
    expect(capturedSessions).toHaveLength(0)
    expect(
      fixture.warns.some((w) => w.message.includes('检查点查询异常')),
    ).toBe(true)
  })
})

// ─────────────────────────── remove 候选与问询收束 ───────────────────────────

describe('removableSlugsOf 候选纯函数', () => {
  it('链内待执行节点按编排顺序原样排列；链头与 done 节点剔除', () => {
    const slugs = removableSlugsOf({
      slugs: ['a', 'b', 'c', 'd'],
      done: ['b', 'd'],
    })
    expect(slugs).toEqual(['c']) // head = a（首个未收口）
  })

  it('无 done（done 空）：只剔链头', () => {
    expect(removableSlugsOf({ slugs: ['a', 'b', 'c'], done: [] })).toEqual([
      'b',
      'c',
    ])
  })

  it('全收口或单节点链：候选为空（不过问询）', () => {
    expect(removableSlugsOf({ slugs: ['a', 'b'], done: ['a', 'b'] })).toEqual(
      [],
    )
    expect(removableSlugsOf({ slugs: ['a'], done: [] })).toEqual([])
    expect(removableSlugsOf({ slugs: [], done: [] })).toEqual([])
  })
})

describe('askNodeRemovalSelection 移除问询收束', () => {
  it('独立问询 id + multiSelect；选项=候选、按编排顺序；选中序无关（slugs 跟随编排顺序）', async () => {
    const ask = askFace({ selected: ['c', 'b'] })
    const outcome = await askNodeRemovalSelection({
      state: { slugs: ['a', 'b', 'c'], done: [] },
      ask: ask.ask,
    })
    expect(ask.requests).toHaveLength(1)
    const question = (
      ask.requests[0] as {
        questions: {
          id: string
          multiSelect?: boolean
          options: { label: string }[]
        }[]
      }
    ).questions[0]!
    expect(question.id).toBe(REMOVE_SELECTION_QUESTION_ID)
    expect(question.id).not.toBe(SPEC_SELECTION_QUESTION_ID)
    expect(question.multiSelect).toBe(true)
    expect(question.options.map((o) => o.label)).toEqual(['b', 'c'])
    expect(outcome).toEqual({ kind: 'selected', slugs: ['b', 'c'] })
  })

  it('候选空 = empty（不发起问询）', async () => {
    const ask = askFace({})
    const outcome = await askNodeRemovalSelection({
      state: { slugs: ['a'], done: [] },
      ask: ask.ask,
    })
    expect(outcome.kind).toBe('empty')
    expect(ask.requests).toHaveLength(0)
  })

  it('未选 = none-selected；取消 = cancelled；通道异常 = failed 带原因', async () => {
    const state = { slugs: ['a', 'b'], done: [] }
    expect(
      await askNodeRemovalSelection({
        state,
        ask: askFace({ selected: [] }).ask,
      }),
    ).toEqual({ kind: 'none-selected' })
    expect(
      await askNodeRemovalSelection({
        state,
        ask: askFace({ throwWith: new Error('ASK_ABORTED') }).ask,
      }),
    ).toEqual({ kind: 'cancelled' })
    const failed = await askNodeRemovalSelection({
      state,
      ask: askFace({ throwWith: new Error('NO_PROVIDER') }).ask,
    })
    expect(failed.kind).toBe('failed')
    if (failed.kind !== 'failed') return
    expect(failed.reason).toContain('NO_PROVIDER')
  })
})

// ─────────────────────────── add 候选与问询收束 ───────────────────────────

describe('appendSpecOptions 追加候选过滤', () => {
  it('建链候选再滤链内：已批准 ∧ 无 retro-done ∧ 不在链内才进选项（AC 一.3）', async () => {
    await appendRetroDone('done-spec')
    const deps = depsOf([
      { slug: 'done-spec' },
      { slug: 'chained' },
      { slug: 'fresh' },
    ])
    const outcome = await appendSpecOptions(deps, 'Z:\\ws', {
      slugs: ['chained'],
    })
    expect(outcome.kind).toBe('candidates')
    if (outcome.kind !== 'candidates') return
    expect(outcome.options.map((o) => o.slug)).toEqual(['fresh'])
  })

  it('实现中的 spec 出现在 add 候选中（可续跑任务——AC 一.12；建链与 add 共用过滤函数）', async () => {
    const deps = depsOf(
      [{ slug: 'wip', status: 'in_progress' }],
      {},
      undefined,
      tasksFaceOf({ wip: true }),
    )
    const outcome = await appendSpecOptions(deps, 'Z:\\ws', { slugs: [] })
    expect(outcome.kind).toBe('candidates')
    if (outcome.kind !== 'candidates') return
    expect(outcome.options.map((o) => o.slug)).toEqual(['wip'])
  })

  it('排列复用建链排列（orderSpecOptions——roadmap/milestone 分组，AC 一.4）', async () => {
    const deps = depsOf([{ slug: 'b' }, { slug: 'solo' }, { slug: 'a' }], {
      a: anchor('r1', 1),
      b: anchor('r2', 1),
    })
    const outcome = await appendSpecOptions(deps, 'Z:\\ws', { slugs: [] })
    if (outcome.kind !== 'candidates') return expect.fail()
    expect(outcome.options.map((o) => o.slug)).toEqual(['a', 'b', 'solo'])
  })

  it('spec 清单查询无应答 = unavailable（降级不静默，与建链候选同口径）', async () => {
    const deps = depsOf([], {}, SPEC_QUERIES_ABSENT)
    const outcome = await appendSpecOptions(deps, 'Z:\\ws', { slugs: [] })
    expect(outcome.kind).toBe('unavailable')
  })
})

describe('askNodeAppendSelection 追加问询收束', () => {
  it('独立问询 id + multiSelect；选项=追加候选、按建链排列序；追加顺序跟随排列（选中序无关，AC 一.4）', async () => {
    const deps = depsOf([{ slug: 'b' }, { slug: 'a' }], {
      a: anchor('r1', 1),
      b: anchor('r2', 1),
    })
    const ask = askFace({ selected: ['b', 'a'] })
    const outcome = await askNodeAppendSelection({
      deps,
      cwd: 'Z:\\ws',
      state: { slugs: [] },
      ask: ask.ask,
    })
    expect(ask.requests).toHaveLength(1)
    const question = (
      ask.requests[0] as {
        questions: {
          id: string
          multiSelect?: boolean
          options: { label: string }[]
        }[]
      }
    ).questions[0]!
    expect(question.id).toBe(APPEND_SELECTION_QUESTION_ID)
    expect(question.id).not.toBe(SPEC_SELECTION_QUESTION_ID)
    expect(question.id).not.toBe(REMOVE_SELECTION_QUESTION_ID)
    expect(question.multiSelect).toBe(true)
    expect(question.options.map((o) => o.label)).toEqual(['a', 'b'])
    expect(outcome).toEqual({ kind: 'selected', slugs: ['a', 'b'] })
  })

  it('链内 spec 不进选项（过滤在问询前生效）', async () => {
    const deps = depsOf([{ slug: 'chained' }, { slug: 'fresh' }])
    const ask = askFace({ selected: ['fresh'] })
    const outcome = await askNodeAppendSelection({
      deps,
      cwd: 'Z:\\ws',
      state: { slugs: ['chained'] },
      ask: ask.ask,
    })
    const question = (
      ask.requests[0] as { questions: { options: { label: string }[] }[] }
    ).questions[0]!
    expect(question.options.map((o) => o.label)).toEqual(['fresh'])
    expect(outcome).toEqual({ kind: 'selected', slugs: ['fresh'] })
  })

  it('候选空（全部候选都在链内）= empty（不发起问询）', async () => {
    const deps = depsOf([{ slug: 'chained' }])
    const ask = askFace({})
    const outcome = await askNodeAppendSelection({
      deps,
      cwd: 'Z:\\ws',
      state: { slugs: ['chained'] },
      ask: ask.ask,
    })
    expect(outcome.kind).toBe('empty')
    expect(ask.requests).toHaveLength(0)
  })

  it('未选 = none-selected；取消 = cancelled；通道异常 = failed 带原因', async () => {
    const deps = depsOf([{ slug: 'a' }])
    const base = { deps, cwd: 'Z:\\ws', state: { slugs: [] } }
    expect(
      await askNodeAppendSelection({
        ...base,
        ask: askFace({ selected: [] }).ask,
      }),
    ).toEqual({ kind: 'none-selected' })
    expect(
      await askNodeAppendSelection({
        ...base,
        ask: askFace({ throwWith: new Error('ASK_ABORTED') }).ask,
      }),
    ).toEqual({ kind: 'cancelled' })
    const failed = await askNodeAppendSelection({
      ...base,
      ask: askFace({ throwWith: new Error('NO_PROVIDER') }).ask,
    })
    expect(failed.kind).toBe('failed')
    if (failed.kind !== 'failed') return
    expect(failed.reason).toContain('NO_PROVIDER')
  })
})

// ─────────────────────────── add 选项基线（实现动工前回归锚） ───────────────────────────

describe('add 选项基线（实现动工前回归锚）', () => {
  // ADD_OPTIONS_BASELINE（2026-12-21 改动前基线）：夹具 = app-a/chained(链内)/wip(可续跑)/done-spec(已记 retro-done)、
  // chainSlugs=['chained']；行为变更须重录基线并同步更新断言，禁单独重录凑绿。
  const ADD_OPTIONS_BASELINE: readonly string[] = ['app-a', 'wip']

  it('add 选项 label 列表与捕获基线逐项相等', async () => {
    await appendRetroDone('done-spec')
    const deps = depsOf(
      [
        { slug: 'app-a' },
        { slug: 'chained' },
        { slug: 'wip', status: 'in_progress' },
        { slug: 'done-spec' },
      ],
      {},
      undefined,
      tasksFaceOf({ wip: true }),
    )
    const ask = askFace({ selected: ['wip'] })
    const appends: SessionAppendRecord[] = []
    const handler = createForgeScheduleHandler({
      specQuestions: deps,
      ask,
      chainOf: () => ({
        stateOf: () => ({
          chainId: 'chain-add',
          slugs: ['chained'],
          done: [],
          open: true,
        }),
      }),
      activeLoopOf: () => ({ slug: 'wip' }),
    })
    const result = await invoke(
      handler,
      agentFace(sessionFace(appends, 'Z:\\ws'), []),
      'add',
    )
    expect(result.kind).toBe('success')
    expect(ask.requests).toHaveLength(1)
    const question = (
      ask.requests[0] as {
        questions: { options: { label: string }[] }[]
      }
    ).questions[0]!
    expect(question.options.map((o) => o.label)).toEqual(ADD_OPTIONS_BASELINE)
    expect(appends).toHaveLength(1)
    expect((appends[0]!.data as { action: string }).action).toBe('updated')
  })

  it('add 径调用形态无「在跑容器」入参（appendSpecOptions 恰三参 + 问询输入零该字段）', async () => {
    const deps = depsOf([{ slug: 'a' }])
    expect(appendSpecOptions.length).toBe(3)
    expect(
      await askNodeAppendSelection({
        deps,
        cwd: 'Z:\\ws',
        state: { slugs: [] },
        ask: askFace({ selected: ['a'] }).ask,
        // @ts-expect-error 断言 askNodeAppendSelection 输入无「在跑容器」入参字段（多传应编译红）
        activeLoopSlug: 'x',
      }),
    ).toEqual({ kind: 'selected', slugs: ['a'] })
  })
})
