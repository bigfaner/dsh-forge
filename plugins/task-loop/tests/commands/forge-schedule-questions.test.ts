// /forge-schedule 问询候选过滤与分组排列测试（forge-schedule-command/5）：
// 过滤 = 已批准 ∧ 无 retro-done 行（检查点查真实 :memory: task_checkpoints，不桩查询）；
// 排列纯函数 = roadmap 标题字典序 → milestone seq 升序 → 无 roadmap 归属排后，组内稳定；
// 多选收束 = 选中序无关，created slugs 跟随分组排列；通道缺席/取消/未选分支。
// 替身只落测试目录：spec 查询事件闭包桩（M1——forge/spec-list-query /
// forge/spec-anchor-query 发射闭包形态）+ ask face 桩。
import { beforeEach, describe, expect, it } from 'vitest'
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
  hasResumableTask,
  resumableViewOf,
  type ForgeSpecOption,
  type ScheduleQuestionsDeps,
  type ScheduleTasksFace,
  type TaskCardLike,
} from '../../host/schedule/questions.js'
import type { TaskStatus } from '../../host/domain/tasks/types.js'
import {
  createForgeScheduleHandler,
  loopRunningRejectionText,
} from '../../host/commands/forge-schedule.js'
import { createCheckpointsService } from '../../host/domain/checkpoints/service.js'
import {
  createTasksHarness,
  type TasksHarness,
} from '../domain-tasks/harness.js'

// ─────────────────────────── fake 面 ───────────────────────────

let h: TasksHarness
beforeEach(() => {
  h = createTasksHarness()
})

/** spec 查询事件闭包桩（M1 事件化——清单按 statusFilter 真过滤（状态集合）+ 锚快照按查询入参应答；undefined = 无应答降级） */
function specQueriesOf(
  specs: readonly { slug: string; status?: 'approved' | 'in_progress' }[],
  anchors: Record<
    string,
    { milestone: { seq: number; roadmapTitle: string } | null } | undefined
  > = {},
) {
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
      anchors[input.slug] ?? { milestone: null },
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
  anchors: Record<
    string,
    { milestone: { seq: number; roadmapTitle: string } | null } | undefined
  > = {},
  queries?: Pick<ScheduleQuestionsDeps, 'querySpecList' | 'querySpecAnchor'>,
  tasks?: ScheduleTasksFace,
): ScheduleQuestionsDeps & { projectKey: string } {
  const checkpoints = createCheckpointsService({ db: h.db, events: h.events })
  const resolved = queries ?? specQueriesOf(specs, anchors)
  return {
    projectKey: h.projectKey,
    querySpecList: resolved.querySpecList,
    querySpecAnchor: resolved.querySpecAnchor,
    checkpoints,
    resolveProjectKey: () => h.projectKey,
    ...(tasks !== undefined ? { tasks } : {}),
  } as unknown as ScheduleQuestionsDeps & { projectKey: string }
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
    ? { milestone: null }
    : { milestone: { roadmapTitle, seq } }

// ─────────────────── 任务读面桩（questions 任务缝——替身只落测试目录） ───────────────────

/** 最小 TaskCard 形（鸭子面桩——questions 消费面只读 taskStatus/prerequisites/taskId） */
function cardOf(
  overrides: Partial<
    Pick<TaskCardLike, 'taskStatus' | 'prerequisites' | 'taskId' | 'localId'>
  > & { readonly slug?: string } = {},
): TaskCardLike {
  const localId = overrides.localId ?? 't1'
  return {
    taskId: overrides.taskId ?? `task-${localId}`,
    slug: overrides.slug ?? 'c',
    localId,
    title: '任务',
    taskType: 'feature',
    taskStatus: overrides.taskStatus ?? 'pending',
    prerequisites: overrides.prerequisites ?? [],
    sessionCount: 0,
    containerSlug: overrides.slug ?? 'c',
  }
}

/** 任务读面桩：记录查询入参；latestClaimLoopSourced 查询回挂起子集，其余回全量卡 */
function tasksFaceOf(
  cards: readonly TaskCardLike[],
  loopSuspendedCards: readonly TaskCardLike[] = [],
  script: { throwWith?: unknown } = {},
): ScheduleTasksFace & { queries: unknown[] } {
  const queries: unknown[] = []
  return {
    queries,
    listTasks: async (q) => {
      queries.push(q)
      if (script.throwWith !== undefined) throw script.throwWith
      return q.latestClaimLoopSourced === true ? loopSuspendedCards : cards
    },
  }
}

/** slug 感知的任务读面桩：按容器 slug 过滤回卡（隔离用例——其它容器有可续跑任务不被本容器看见）；
 * 循环来源挂起子集查询同样按 slug 过滤 */
function tasksFaceBySlugOf(
  cardsBySlug: Record<string, readonly TaskCardLike[]>,
  loopSuspendedBySlug: Record<string, readonly TaskCardLike[]> = {},
  script: { throwWith?: unknown } = {},
): ScheduleTasksFace & { queries: unknown[] } {
  const queries: unknown[] = []
  return {
    queries,
    listTasks: async (q) => {
      queries.push(q)
      if (script.throwWith !== undefined) throw script.throwWith
      if (q.latestClaimLoopSourced === true)
        return loopSuspendedBySlug[q.slug] ?? []
      return cardsBySlug[q.slug] ?? []
    },
  }
}

const prereqOf = (status: TaskStatus) => ({
  slug: 'c',
  localId: 'p1',
  taskStatus: status,
})

describe('resumableViewOf 容器可续跑判定纯函数', () => {
  it('四类分桶：就绪待处理 / 已中断 / 循环来源挂起 / 其它；hasResumableTask 三类任一在场即真', () => {
    const cards = [
      cardOf({ localId: 'ready', taskStatus: 'pending' }),
      cardOf({
        localId: 'unready',
        taskStatus: 'pending',
        prerequisites: [prereqOf('in_progress')],
      }),
      cardOf({ localId: 'stop', taskStatus: 'interrupted' }),
      cardOf({ localId: 'loop', taskStatus: 'suspended' }),
      cardOf({ localId: 'manual', taskStatus: 'suspended' }),
      cardOf({ localId: 'blocked', taskStatus: 'blocked' }),
    ]
    const view = resumableViewOf(cards, new Set(['task-loop']))
    expect(view.readyPending.map((c) => c.localId)).toEqual(['ready'])
    expect(view.interrupted.map((c) => c.localId)).toEqual(['stop'])
    expect(view.loopSourcedSuspended.map((c) => c.localId)).toEqual(['loop'])
    expect(view.other.map((c) => c.localId)).toEqual([
      'unready',
      'manual',
      'blocked',
    ])
    expect(hasResumableTask(view)).toBe(true)
    expect(
      hasResumableTask({
        readyPending: [],
        interrupted: [],
        loopSourcedSuspended: [],
        other: cards,
      }),
    ).toBe(false)
  })
})

describe('任务读面缝与缺席守卫（AC 一.14）', () => {
  it('清单含实现中 spec 而任务读面缺席 = unavailable（不静默当无候选）', async () => {
    const deps = depsOf([{ slug: 'wip', status: 'in_progress' }])
    const outcome = await candidateSpecOptions(deps, 'Z:\\ws')
    expect(outcome.kind).toBe('unavailable')
    if (outcome.kind !== 'unavailable') return
    expect(outcome.reason).toContain('任务读面')
  })

  it('实现中容器有就绪待处理（前置全终态）= 进候选', async () => {
    const face = tasksFaceOf([
      cardOf({
        localId: 'ready',
        taskStatus: 'pending',
        prerequisites: [prereqOf('completed')],
      }),
    ])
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
    expect(face.queries).toHaveLength(2) // 全量卡 + 循环来源挂起子集
  })

  it('实现中容器有已中断任务 = 进候选', async () => {
    const deps = depsOf(
      [{ slug: 'wip', status: 'in_progress' }],
      {},
      undefined,
      tasksFaceOf([cardOf({ localId: 'stop', taskStatus: 'interrupted' })]),
    )
    const outcome = await candidateSpecOptions(deps, 'Z:\\ws')
    expect(outcome.kind).toBe('candidates')
  })

  it('实现中容器有循环来源挂起任务 = 进候选（latestClaimLoopSourced 子集判定）', async () => {
    const deps = depsOf(
      [{ slug: 'wip', status: 'in_progress' }],
      {},
      undefined,
      tasksFaceOf(
        [
          cardOf({ localId: 'manual', taskStatus: 'suspended' }),
          cardOf({ localId: 'loop', taskStatus: 'suspended' }),
        ],
        [cardOf({ localId: 'loop', taskStatus: 'suspended' })],
      ),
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
      tasksFaceOf([
        cardOf({ localId: 'b', taskStatus: 'blocked' }),
        cardOf({ localId: 'm', taskStatus: 'suspended' }),
        cardOf({
          localId: 'u',
          taskStatus: 'pending',
          prerequisites: [prereqOf('blocked')],
        }),
        cardOf({ localId: 'r', taskStatus: 'in_progress' }),
        cardOf({ localId: 'd', taskStatus: 'completed' }),
      ]),
    )
    const outcome = await candidateSpecOptions(deps, 'Z:\\ws')
    expect(outcome.kind).toBe('candidates')
    if (outcome.kind !== 'candidates') return
    expect(outcome.options).toEqual([])
  })

  // ─────────────── 排除条件逐条（AC 一.5–8）+ 容器隔离（AC 一.10） ───────────────

  // 隔离口径公共夹具：本容器 wip 与其它容器 other 并存——判定只看 wip 自己容器内的卡。
  // face 桩按 slug 真过滤，其它容器的卡不在 wip 查询应答内。
  const isolationDepsOf = (
    wipCards: readonly TaskCardLike[],
    otherCards: readonly TaskCardLike[],
    loopSuspendedBySlug: Record<string, readonly TaskCardLike[]> = {},
  ) =>
    depsOf(
      [{ slug: 'wip', status: 'in_progress' }],
      {},
      undefined,
      tasksFaceBySlugOf(
        { wip: wipCards, other: otherCards },
        loopSuspendedBySlug,
      ),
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
      await expectWipExcluded(
        isolationDepsOf(
          [cardOf({ localId: 'd', taskStatus: 'completed', slug: 'wip' })],
          [cardOf({ localId: 'ready', taskStatus: 'pending', slug: 'other' })],
        ),
      )
    })

    it('AC 一.6：容器内只剩进行中任务（孤儿或他会话循环在跑）= 不进候选（其它容器有可续跑任务不影响）', async () => {
      await expectWipExcluded(
        isolationDepsOf(
          [cardOf({ localId: 'r', taskStatus: 'in_progress', slug: 'wip' })],
          [
            cardOf({
              localId: 'stop',
              taskStatus: 'interrupted',
              slug: 'other',
            }),
          ],
        ),
      )
    })

    it('AC 一.7：未结算任务只有被阻塞与手工挂起 = 不进候选（其它容器有可续跑任务不影响）', async () => {
      await expectWipExcluded(
        isolationDepsOf(
          [
            cardOf({ localId: 'b', taskStatus: 'blocked', slug: 'wip' }),
            cardOf({ localId: 'm', taskStatus: 'suspended', slug: 'wip' }),
          ],
          [cardOf({ localId: 'ready', taskStatus: 'pending', slug: 'other' })],
        ),
      )
    })

    it('AC 一.8：未结算任务只有未就绪的待处理（前置未全终态）= 不进候选（其它容器有可续跑任务不影响）', async () => {
      await expectWipExcluded(
        isolationDepsOf(
          [
            cardOf({
              localId: 'u',
              taskStatus: 'pending',
              prerequisites: [prereqOf('blocked')],
              slug: 'wip',
            }),
          ],
          [cardOf({ localId: 'ready', taskStatus: 'pending', slug: 'other' })],
        ),
      )
    })

    it('AC 一.10：其它容器有可续跑任务但本容器无 = 本容器不进候选；本容器有可续跑任务时照常进候选', async () => {
      const face = tasksFaceBySlugOf(
        {
          wip: [
            cardOf({ localId: 'r', taskStatus: 'in_progress', slug: 'wip' }),
          ],
          other: [
            cardOf({ localId: 'ready', taskStatus: 'pending', slug: 'other' }),
          ],
        },
        {
          other: [
            cardOf({ localId: 'ls', taskStatus: 'suspended', slug: 'other' }),
          ],
        },
      )
      // wip 无可续跑 → 不进候选（即便 other 有就绪待处理与循环来源挂起）
      await expectWipExcluded(
        depsOf([{ slug: 'wip', status: 'in_progress' }], {}, undefined, face),
      )
      // 反向：wip 有可续跑、other 不可续跑 → wip 照常进候选
      const faceB = tasksFaceBySlugOf({
        wip: [
          cardOf({ localId: 'stop', taskStatus: 'interrupted', slug: 'wip' }),
        ],
        other: [
          cardOf({ localId: 'r', taskStatus: 'in_progress', slug: 'other' }),
        ],
      })
      const outcome = await candidateSpecOptions(
        depsOf([{ slug: 'wip', status: 'in_progress' }], {}, undefined, faceB),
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
      tasksFaceOf([cardOf({ localId: 'ready', taskStatus: 'pending' })]),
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
      tasksFaceOf([], [], { throwWith: new Error('DB down') }),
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
    const appends: { type: string; data: unknown }[] = []
    const handler = createForgeScheduleHandler(handlerDeps(deps, ask))
    const result = await invoke(handler, agentFace(sessionFace(appends), []))
    expect(result.kind).toBe('error')
    expect(appends).toHaveLength(0)
    expect(ask.requests).toHaveLength(0)
  })
})

/** ask face 桩：记录请求、按脚本回传 selected label 数组 */
function askFace(
  script: { selected?: readonly string[]; throwWith?: unknown } = {},
) {
  const requests: unknown[] = []
  return {
    requests,
    ask: async (request: unknown) => {
      requests.push(request)
      if (script.throwWith !== undefined) throw script.throwWith
      const selected = script.selected ?? []
      return {
        answers: [
          {
            id: (request as { questions: { id: string }[] }).questions[0]?.id,
            selected,
          },
        ],
      }
    },
  }
}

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
    const deps = {
      ...depsOf([{ slug: 'a' }]),
      checkpoints: undefined,
    } as unknown as ScheduleQuestionsDeps & { projectKey: string }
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

// ─────────────────────────── handler 空输入接线 ───────────────────────────

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function handlerDeps(questions: ScheduleQuestionsDeps, askFaceValue: unknown) {
  // 投影读缝桩（建链拒绝门放行所需——空日志初始态；forge-schedule-command/7 门后建链）
  return {
    specQuestions: questions,
    ask: askFaceValue,
    chainOf: () => ({
      stateOf: () => ({ chainId: null, slugs: [], open: false }),
    }),
  } as never
}

function agentFace(session: unknown, steered: unknown[]): unknown {
  return { session, steer: (message: unknown) => void steered.push(message) }
}

/**
 * 类方法形态的 agent：steer 内部经 this 取收件箱——与官方 Agent 同形态。方法一旦被摘下接收者
 * 裸调，this 为 undefined 即抛（真机判例 bug 2584ba1d：undefined.send）。
 */
class ClassAgent {
  readonly session: unknown
  readonly inbox: { send(message: unknown): void }
  constructor(session: unknown, steered: unknown[]) {
    this.session = session
    this.inbox = { send: (message: unknown) => void steered.push(message) }
  }
  steer(message: unknown): void {
    this.inbox.send(message)
  }
}

function sessionFace(appends: { type: string; data: unknown }[]): unknown {
  return {
    id: 'sess-1',
    header: { cwd: 'Z:\\ws' },
    append: (type: string, data: unknown) => void appends.push({ type, data }),
  }
}

/** 类型化调用助手（鸭子面桩 → ForgeCommandInvocation 收窄——替身只落测试目录） */
type ScheduleHandler = ReturnType<typeof createForgeScheduleHandler>
function invoke(handler: ScheduleHandler, agent: unknown, rawInput = '') {
  return handler({
    agent,
    rawInput,
  } as unknown as Parameters<ScheduleHandler>[0])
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
    const appends: { type: string; data: unknown }[] = []
    const steered: unknown[] = []
    const handler = createForgeScheduleHandler(handlerDeps(deps, ask))
    const result = await invoke(
      handler,
      agentFace(sessionFace(appends), steered),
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

  it('AC 一.13：本会话有任务循环在跑时建链仍被拒（拒绝回执 + 零事件、零问询、零 steer）', async () => {
    const deps = depsOf([{ slug: 'wip' }])
    const ask = askFace({ selected: ['wip'] })
    const appends: { type: string; data: unknown }[] = []
    const steered: unknown[] = []
    // activeLoopOf 现查本会话（sess-1）→ 回容器 slug；其它会话回 undefined（隔离不误拒）
    const handler = createForgeScheduleHandler({
      specQuestions: deps,
      ask,
      chainOf: () => ({
        stateOf: () => ({ chainId: null, slugs: [], open: false }),
      }),
      activeLoopOf: (sessionId: string) =>
        sessionId === 'sess-1' ? { slug: 'wip' } : undefined,
    } as never)
    const result = await invoke(
      handler,
      agentFace(sessionFace(appends), steered),
    )
    expect(result.kind).toBe('error')
    expect(result.text).toBe(loopRunningRejectionText('wip'))
    expect(appends).toHaveLength(0)
    expect(steered).toHaveLength(0)
    expect(ask.requests).toHaveLength(0)
  })

  it('bug 2584ba1d：steer 为类方法（内部经 this 取收件箱）时问询建链仍成功', async () => {
    const deps = depsOf([{ slug: 'a' }])
    const ask = askFace({ selected: ['a'] })
    const appends: { type: string; data: unknown }[] = []
    const steered: unknown[] = []
    const handler = createForgeScheduleHandler(handlerDeps(deps, ask))
    const agent = new ClassAgent(sessionFace(appends), steered)
    const result = await invoke(handler, agent)
    expect(result.kind).toBe('success')
    expect(appends).toHaveLength(1)
    expect(steered).toHaveLength(1)
  })

  it('未选 = 回执未编排（非「没有可编排的 spec」）、零事件零 steer', async () => {
    const deps = depsOf([{ slug: 'a' }])
    const ask = askFace({ selected: [] })
    const appends: { type: string; data: unknown }[] = []
    const steered: unknown[] = []
    const handler = createForgeScheduleHandler(handlerDeps(deps, ask))
    const result = await invoke(
      handler,
      agentFace(sessionFace(appends), steered),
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
    const appends: { type: string; data: unknown }[] = []
    const handler = createForgeScheduleHandler(handlerDeps(deps, ask))
    const result = await invoke(handler, agentFace(sessionFace(appends), []))
    expect(result.kind).toBe('success')
    expect(result.text).toContain('没有可编排的 spec')
    expect(ask.requests).toHaveLength(0)
    expect(appends).toHaveLength(0)
  })

  it('spec 清单查询无应答 = error 回执（报错不静默）、零事件', async () => {
    const deps = depsOf([], {}, SPEC_QUERIES_ABSENT)
    const ask = askFace({})
    const appends: { type: string; data: unknown }[] = []
    const handler = createForgeScheduleHandler(handlerDeps(deps, ask))
    const result = await invoke(handler, agentFace(sessionFace(appends), []))
    expect(result.kind).toBe('error')
    expect(appends).toHaveLength(0)
  })

  it('提问通道缺席（ask 缺席）= error 回执、不发起问询、零事件（AC——报错不静默）', async () => {
    const appends: { type: string; data: unknown }[] = []
    const handler = createForgeScheduleHandler({
      chainOf: () => ({
        stateOf: () => ({ chainId: null, slugs: [], open: false }),
      }),
    } as never)
    const result = await invoke(handler, agentFace(sessionFace(appends), []))
    expect(result.kind).toBe('error')
    expect(result.text).toContain('提问通道缺席')
    expect(appends).toHaveLength(0)
  })

  it('取数缝未接（specQuestions 缺席、提问通道在场）= 占位回执、行为零变化', async () => {
    const handler = createForgeScheduleHandler({
      ask: { ask: async () => undefined },
      chainOf: () => ({
        stateOf: () => ({ chainId: null, slugs: [], open: false }),
      }),
    } as never)
    const result = await invoke(handler, agentFace(sessionFace([]), []))
    expect(result.kind).toBe('success')
    expect(result.text).toContain('尚未启用')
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
      tasksFaceOf([cardOf({ localId: 'stop', taskStatus: 'interrupted' })]),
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
