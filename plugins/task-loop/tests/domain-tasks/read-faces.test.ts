// 读面（list/query/stats/graph/detail/session-links）+ phase-gate 测试（plugin-task-loop）。
import { beforeEach, describe, expect, it } from 'vitest'
import { TASK_STATUS_LABELS } from '@dsh-forge/lib-api/labels'
import { addTask } from '../../host/domain/tasks/add.js'
import { claimTask } from '../../host/domain/tasks/claim.js'
import {
  countGatedPending,
  readUnsettledChain as readUnsettledChainRows,
} from '../../host/domain/tasks/phase-gate.js'
import {
  containerHasResumableTasks,
  listTasks,
  taskGraph,
  taskSettlements,
  taskStats,
} from '../../host/domain/tasks/list.js'
import { markE2eAttribution } from '../../host/domain/tasks/mark-e2e-attribution.js'
import { queryTask } from '../../host/domain/tasks/query.js'
import { readUnsettledChain } from '../../host/domain/tasks/read-unsettled-chain.js'
import { sessionLinks } from '../../host/domain/tasks/session-links.js'
import { submitTask } from '../../host/domain/tasks/submit.js'
import { taskDetail } from '../../host/domain/tasks/detail.js'
import {
  createTasksHarness,
  seedEdge,
  seedLink,
  seedRecord,
  seedTask,
  type TasksHarness,
} from './harness.js'

let h: TasksHarness
beforeEach(() => {
  h = createTasksHarness()
})

const claim = () =>
  claimTask(h.verbDeps, {
    projectKey: h.projectKey,
    sessionId: 'sess-1',
    source: { slug: 'alpha' },
  })

describe('listTasks search（关键词筛选——大小写不敏感子串；匹配键 = 标题/slug/localId/复合键 + 类型/状态中英标签）', () => {
  let gateway = ''
  let docs = ''
  let other = ''

  beforeEach(async () => {
    gateway = (
      await addTask(h.verbDeps, {
        acceptanceCriteria: ['验收判据'],
        projectKey: h.projectKey,
        slug: 'spec-pay',
        title: '网关重试 Gateway Retry',
        type: 'coding-fix',
        expert: 'bug-hunter',
      })
    ).localId
    docs = (
      await addTask(h.verbDeps, {
        acceptanceCriteria: ['验收判据'],
        projectKey: h.projectKey,
        slug: 'spec-pay',
        title: '文档补全',
        type: 'doc',
      })
    ).localId
    other = (
      await addTask(h.verbDeps, {
        acceptanceCriteria: ['验收判据'],
        projectKey: h.projectKey,
        slug: 'spec-search',
        title: '另一个 spec 的任务',
        type: 'coding-feature',
      })
    ).localId
  })

  const search = (q: string | undefined) =>
    listTasks(h.verbDeps, {
      projectKey: h.projectKey,
      ...(q === undefined ? {} : { search: q }),
    })
  const byLocalId = async (q: string | undefined) =>
    (await search(q)).map((c) => c.localId).sort()

  it('标题子串（中/英、大小写不敏感）', async () => {
    expect((await search('网关')).map((c) => c.title)).toEqual([
      '网关重试 Gateway Retry',
    ])
    expect((await search('GATEWAY')).map((c) => c.title)).toEqual([
      '网关重试 Gateway Retry',
    ])
  })

  it('slug / localId / 复合键 / 类型标签位与状态中英标签', async () => {
    expect(await byLocalId('spec-pay')).toEqual([docs, gateway].sort())
    // localId 跨容器可重号——裸 localId 命中多容器，复合键 slug/localId 才唯一
    expect(await byLocalId(gateway)).toEqual([gateway, other].sort())
    expect(await byLocalId(`spec-pay/${gateway}`)).toEqual([gateway])
    // 类型标签位口径：有 expert 取 expert 键（可搜）；无 expert 新任务类型码退役不写列
    expect((await search('bug-hunter')).map((c) => c.localId)).toEqual([
      gateway,
    ])
    expect(await byLocalId(TASK_STATUS_LABELS.pending.en)).toEqual(
      [docs, gateway, other].sort(),
    )
    expect(await byLocalId(TASK_STATUS_LABELS.pending.zh)).toEqual(
      [docs, gateway, other].sort(),
    )
  })

  it('空/纯空白 = 全量放行；无命中 = 空；与容器 slug 作用域正交叠加', async () => {
    expect(await search(undefined)).toHaveLength(3)
    expect(await search('   ')).toHaveLength(3)
    expect(await search('不存在词')).toEqual([])
    const scoped = await listTasks(h.verbDeps, {
      projectKey: h.projectKey,
      slug: 'spec-pay',
      search: '文档',
    })
    expect(scoped.map((c) => c.localId)).toEqual([docs])
  })
})

describe('listTasks / taskStats / taskGraph', () => {
  it('TaskCard 水化：prerequisites/sessionCount/sourceTask/containerSlug（run-dag 判别面 slug 化）', async () => {
    const a = await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'A',
      type: 'coding-feature',
    })
    const b = await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'B',
      type: 'coding-feature',
      dependsOn: [a.localId],
    })
    seedLink(h, b.taskId, 'sess-1')
    const cards = await listTasks(h.verbDeps, {
      projectKey: h.projectKey,
      slug: 'alpha',
    })
    expect(cards).toHaveLength(2)
    const cardB = cards.find((c) => c.localId === b.localId)!
    expect(cardB.containerSlug).toBe('alpha')
    expect(cardB.prerequisites).toEqual([
      { slug: 'alpha', localId: a.localId, taskStatus: 'pending' },
    ])
    expect(cardB.sessionCount).toBe(1)
    // active 序：pending 在前，completed 殿后
    h.db
      .prepare(`UPDATE task_tasks SET task_status = 'completed' WHERE id = ?`)
      .run(a.taskId)
    const cards2 = await listTasks(h.verbDeps, { projectKey: h.projectKey })
    expect(cards2[0]!.localId).toBe(b.localId)
  })

  it('TaskCard 扩面：list/graph 卡带 acceptanceCriteria 与 sessionIds——与 detail 顶层同源同形；无会话键缺席', async () => {
    const t = await addTask(h.verbDeps, {
      acceptanceCriteria: ['判据一', '判据二'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'A',
      type: 'coding-feature',
    })
    const silent = await addTask(h.verbDeps, {
      acceptanceCriteria: ['判据三'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'B',
      type: 'coding-feature',
    })
    seedLink(h, t.taskId, 'link-sess')
    seedRecord(h, t.taskId, { verb: 'submit', sessionId: 'rec-sess' })
    const detail = await taskDetail(
      { db: h.db, resolveWsPath: () => '.' },
      { projectKey: h.projectKey, taskId: t.taskId },
    )
    const cards = await listTasks(h.verbDeps, {
      projectKey: h.projectKey,
      slug: 'alpha',
    })
    const card = cards.find((c) => c.localId === t.localId)!
    expect(card.acceptanceCriteria).toEqual(detail.acceptanceCriteria)
    const cardSessionIds = card.sessionIds ?? []
    expect([...cardSessionIds].sort()).toEqual(
      [...new Set(detail.sessions.map((s) => s.sessionId))].sort(),
    )
    const silentCard = cards.find((c) => c.localId === silent.localId)!
    expect(silentCard.acceptanceCriteria).toEqual(['判据三'])
    // 无会话任务（无 links 无 records.session_id）——sessionIds 键缺席
    expect('sessionIds' in silentCard).toBe(false)
    const graph = await taskGraph(h.verbDeps, {
      projectKey: h.projectKey,
      slug: 'alpha',
    })
    const graphCard = graph.tasks.find((c) => c.localId === t.localId)!
    expect(graphCard.acceptanceCriteria).toEqual(detail.acceptanceCriteria)
    expect([...(graphCard.sessionIds ?? [])].sort()).toEqual(
      [...cardSessionIds].sort(),
    )
  })

  it('taskStats：total/byStatus 零计数态含 0 键 + unmetPending/gatedPending 同 scope 口径', async () => {
    await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'A',
      type: 'coding-feature',
    })
    const stats = await taskStats(h.verbDeps, {
      projectKey: h.projectKey,
      slug: 'alpha',
    })
    expect(stats.total).toBe(1)
    expect(stats.byStatus.pending).toBe(1)
    expect(stats.byStatus.completed).toBe(0)
    expect(stats.unmetPending).toBe(0)
    expect(stats.gatedPending).toBe(0)
    expect(
      (await taskStats(h.verbDeps, { projectKey: h.projectKey, slug: 'ghost' }))
        .total,
    ).toBe(0)
  })

  it('taskGraph：容器子图边三元组；未命中容器 → 空图', async () => {
    const a = await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'A',
      type: 'coding-feature',
    })
    const b = await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'B',
      type: 'coding-feature',
      dependsOn: [a.localId],
    })
    const g = await taskGraph(h.verbDeps, {
      projectKey: h.projectKey,
      slug: 'alpha',
    })
    expect(g.tasks).toHaveLength(2)
    expect(g.edges).toContainEqual({
      taskId: b.taskId,
      prerequisiteId: a.taskId,
      origin: 'manual',
    })
    expect(
      (await taskGraph(h.verbDeps, { projectKey: h.projectKey, slug: 'ghost' }))
        .tasks,
    ).toEqual([])
  })

  it('taskSettlements：读源 task_settlements（success commit_hash）；fixDerived = fix_of_task_id', async () => {
    const a = await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'A',
      type: 'coding-feature',
    })
    h.db
      .prepare(`UPDATE task_tasks SET task_status = 'completed' WHERE id = ?`)
      .run(a.taskId)
    h.db
      .prepare(
        `INSERT INTO task_settlements (id, task_id, seq, fix_root_id, result, ac_results_json, commit_hash, evidence_json, created_at)
         VALUES ('s-1', ?, 1, NULL, 'success', '[]', 'abc123', NULL, '2026-01-01T00:00:00.000Z')`,
      )
      .run(a.taskId)
    const rows = await taskSettlements(h.verbDeps, {
      projectKey: h.projectKey,
      slug: 'alpha',
    })
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      localId: a.localId,
      fixDerived: false,
      commitHashes: ['abc123'],
      evidenceDebtCount: 0,
    })
  })
})

describe('queryTask / taskDetail / sessionLinks', () => {
  it('queryTask：快照键缺席形态 + include 四节门控 + 容器摘要 slug 单键', async () => {
    const a = await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'A',
      type: 'coding-feature',
      context: { K: 'V' },
      brief: '正文',
    })
    const r = await queryTask(h.verbDeps, {
      projectKey: h.projectKey,
      taskRef: { slug: 'alpha', localId: a.localId },
      include: { records: true, sessions: true },
    })
    expect(r.container).toEqual({ slug: 'alpha' })
    expect(r.task.brief).toBe('正文')
    expect(r.task.context).toEqual({ K: 'V' })
    expect('priority' in r.task).toBe(false) // NULL → 键缺席
    expect(r.records?.length).toBeGreaterThan(0)
    await expect(
      queryTask(h.verbDeps, {
        projectKey: h.projectKey,
        taskRef: { slug: 'alpha', localId: '9.9' },
      }),
    ).rejects.toMatchObject({
      code: 'ERR_TASK_NOT_FOUND',
    })
  })

  it('queryTask latestSettlement：结算史在场带出逐条 AC 状态（1.18-b 判例——读面缺口）；无结算键缺席', async () => {
    const a = await addTask(h.verbDeps, {
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'A',
      type: 'coding-feature',
      acceptanceCriteria: ['AC1 判据', 'AC2 判据'],
    })
    await claimTask(h.verbDeps, {
      projectKey: h.projectKey,
      sessionId: 'sess-1',
      source: { slug: 'alpha' },
    })
    const noSettle = await queryTask(h.verbDeps, {
      projectKey: h.projectKey,
      taskRef: { slug: 'alpha', localId: a.localId },
    })
    expect('latestSettlement' in noSettle).toBe(false) // 无结算史 = 键缺席
    await submitTask(h.verbDeps, {
      projectKey: h.projectKey,
      taskRef: { slug: 'alpha', localId: a.localId },
      result: 'success',
      summary: '完成',
      gate: { compile: true, fmt: true, lint: true, test: true },
      acceptanceCriteria: [
        { criterion: 'AC1 判据', met: true, evidence: 'e1' },
        { criterion: 'AC2 判据', met: true, evidence: 'e2' },
      ],
    })
    const r = await queryTask(h.verbDeps, {
      projectKey: h.projectKey,
      taskRef: { slug: 'alpha', localId: a.localId },
    })
    expect(r.latestSettlement?.seq).toBe(1)
    expect(r.latestSettlement?.result).toBe('success')
    expect(r.latestSettlement?.acResults).toEqual([
      { criterion: 'AC1 判据', met: true, evidence: 'e1' },
      { criterion: 'AC2 判据', met: true, evidence: 'e2' },
    ])
  })

  it('taskDetail：全量水化（allowedTransitions human 面 + records + actualFiles 双缺省 [] + refs 置灰）', async () => {
    const a = await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'A',
      type: 'coding-feature',
    })
    const d = await taskDetail(
      { db: h.db, resolveWsPath: () => '.' },
      { projectKey: h.projectKey, taskId: a.taskId },
    )
    expect(d.container).toEqual({ slug: 'alpha' })
    expect(d.allowedTransitions).not.toContain('pending') // human 面 = 八态 − 当前态
    expect(d.allowedTransitions).toContain('completed')
    expect(d.actualFiles).toEqual([])
    expect(d.refs).toEqual([])
  })

  it('sessionLinks：双源分型（link 在前 record 在后）+ claimedAt 加性列', async () => {
    const t = await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'A',
      type: 'coding-feature',
    })
    seedLink(h, t.taskId, 'link-sess')
    seedRecord(h, t.taskId, { verb: 'submit', sessionId: 'rec-sess' })
    const cards = await sessionLinks(
      { db: h.db },
      { projectKey: h.projectKey, sessionId: 'link-sess' },
    )
    expect(cards).toHaveLength(1)
    expect(cards[0]).toMatchObject({
      sessionId: 'link-sess',
      source: 'link',
      claimedAt: expect.any(String),
    })
    const cards2 = await sessionLinks(
      { db: h.db },
      { projectKey: h.projectKey, sessionId: 'rec-sess' },
    )
    expect(cards2).toHaveLength(1)
    expect(cards2[0]!.source).toBe('record')
  })
})

describe('退役字段读取面取值（task-tools-card-query#5——spec 取值表）', () => {
  it('TaskCard：estimatedTime 键缺席', async () => {
    const a = await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'A',
      type: 'coding-feature',
    })
    const cards = await listTasks(h.verbDeps, {
      projectKey: h.projectKey,
      slug: 'alpha',
    })
    const card = cards.find((c) => c.localId === a.localId)!
    expect('estimatedTime' in card).toBe(false)
  })

  it('TaskSnapshot：estimatedTime/coverageThreshold 键缺席、breaking 恒 false', async () => {
    const a = await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'A',
      type: 'coding-feature',
    })
    const r = await queryTask(h.verbDeps, {
      projectKey: h.projectKey,
      taskRef: { slug: 'alpha', localId: a.localId },
    })
    expect('estimatedTime' in r.task).toBe(false)
    expect('coverageThreshold' in r.task).toBe(false)
    expect(r.task.breaking).toBe(false)
  })

  it('TaskDetail：estimatedTime/coverage 键缺席、breaking 恒 false', async () => {
    const a = await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'A',
      type: 'coding-feature',
    })
    const d = await taskDetail(
      { db: h.db, resolveWsPath: () => '.' },
      { projectKey: h.projectKey, taskId: a.taskId },
    )
    expect('estimatedTime' in d).toBe(false)
    expect('coverage' in d).toBe(false)
    expect(d.breaking).toBe(false)
  })
})

describe('phase-gate / readUnsettledChain / markE2eAttribution', () => {
  it('readUnsettledChain：链集合 = 非 fix（fix_of IS NULL）未终态清单；slug 作用域（类型维度随阶段门退役——Goal #3）', async () => {
    const impl = await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'I',
      type: 'coding-feature',
    })
    const fix = await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'F',
      type: 'coding-fix',
      sourceTask: { slug: 'alpha', localId: impl.localId },
      blockSource: true,
    })
    void fix
    const rows = readUnsettledChainRows(h.db, {
      projectKey: h.projectKey,
      slug: 'alpha',
    })
    expect(rows).toEqual([
      { slug: 'alpha', localId: '1.1', taskStatus: 'blocked' },
    ])
    const verb = await readUnsettledChain(h.verbDeps, {
      projectKey: h.projectKey,
      source: { slug: 'alpha' },
    })
    expect(verb.unsettled).toHaveLength(1)
  })

  it('countGatedPending：阶段门退役（Goal #3）——恒 0，验证类 pending 不再被门持有', async () => {
    await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'I',
      type: 'coding-feature',
    })
    await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'V',
      type: 'validation-code',
    })
    expect(countGatedPending(h.db, h.projectKey, { slug: 'alpha' })).toBe(0)
  })

  it('markE2eAttribution：未命中 fail-loud；命中后零抛错 + 事件（v1 列面零标记列）', async () => {
    await expect(
      markE2eAttribution(h.verbDeps, {
        projectKey: h.projectKey,
        slug: 'alpha',
        localId: '9.9',
      }),
    ).rejects.toMatchObject({ code: 'ERR_TASK_NOT_FOUND' })
    const t = await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'A',
      type: 'coding-feature',
    })
    const before = h.events.emitted.length
    await markE2eAttribution(h.verbDeps, {
      projectKey: h.projectKey,
      slug: 'alpha',
      localId: t.localId,
    })
    expect(h.events.emitted.length).toBe(before + 1)
  })
})

describe('submit → settlement 单事务两写（模块②落位）→ taskSettlements 读面', () => {
  it('success 结算落 settlement 行（单事务两写）→ taskSettlements 消费 commit_hash', async () => {
    const t = await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'A',
      type: 'coding-feature',
    })
    await claim()
    await submitTask(h.verbDeps, {
      projectKey: h.projectKey,
      taskRef: { slug: 'alpha', localId: t.localId },
      result: 'success',
      summary: 'S',
      gate: { test: true },
      acceptanceCriteria: [],
      commitHash: 'abc123',
    })
    const rows = await taskSettlements(h.verbDeps, {
      projectKey: h.projectKey,
      slug: 'alpha',
    })
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      localId: t.localId,
      commitHashes: ['abc123'],
    })
  })
})

describe('containerHasResumableTasks 单点判定（三支 EXISTS 真值表——实现中候选准入谓词）', () => {
  it('三支命中：就绪 pending（READY_PREDICATE 单源）/ 已中断 / 循环来源挂起（loop_sourced 判据）各自为真', async () => {
    const resumableOf = (slug: string): Promise<boolean> =>
      containerHasResumableTasks(h.verbDeps, {
        projectKey: h.projectKey,
        slug,
      })
    // ① 就绪 pending：无前置的 pending
    seedTask(h, 'c', 'ready', { status: 'pending' })
    await expect(resumableOf('c')).resolves.toBe(true)
    // ② 已中断
    seedTask(h, 'c', 'stop', { status: 'interrupted' })
    await expect(resumableOf('c')).resolves.toBe(true)
    // ③ 循环来源挂起：suspended ∧ 最新 claim 行 loop_sourced=1
    const loop = seedTask(h, 'c', 'loop', { status: 'suspended' })
    seedRecord(h, loop, { verb: 'claim', loopSourced: true })
    await expect(resumableOf('c')).resolves.toBe(true)
  })

  it('不可续跑态不命中：被阻塞 / 手工挂起（无 claim 行）/ 未就绪 pending / 进行中 / 全终态', async () => {
    const resumableOf = (slug: string): Promise<boolean> =>
      containerHasResumableTasks(h.verbDeps, {
        projectKey: h.projectKey,
        slug,
      })
    const done = seedTask(h, 'c', 'done', { status: 'completed' })
    // 未就绪 pending（前置 completed 之外的态——blocked 前置）
    const unmet = seedTask(h, 'c', 'u', { status: 'pending' })
    const blocker = seedTask(h, 'c', 'b0', { status: 'blocked' })
    seedEdge(h, unmet, blocker)
    seedTask(h, 'c', 'm', { status: 'suspended' }) // 手工挂起（无 claim 行）
    const manualClaim = seedTask(h, 'c', 'm2', { status: 'suspended' })
    seedRecord(h, manualClaim, { verb: 'claim', loopSourced: false }) // 最新 claim 无循环标记
    seedTask(h, 'c', 'r', { status: 'in_progress' })
    await expect(resumableOf('c')).resolves.toBe(false)
    // 反证夹具自检：挂起 + loop_sourced claim 命中（判据在读 claim 行）
    const loop = seedTask(h, 'c', 'loop', { status: 'suspended' })
    seedRecord(h, loop, { verb: 'claim', loopSourced: true })
    await expect(resumableOf('c')).resolves.toBe(true)
    expect(done).not.toBeNull()
  })

  it('容器隔离：判定只看查询容器；空容器 / 终态容器为假', async () => {
    seedTask(h, 'c', 'stop', { status: 'interrupted' })
    await expect(
      containerHasResumableTasks(h.verbDeps, {
        projectKey: h.projectKey,
        slug: 'c',
      }),
    ).resolves.toBe(true)
    await expect(
      containerHasResumableTasks(h.verbDeps, {
        projectKey: h.projectKey,
        slug: 'empty',
      }),
    ).resolves.toBe(false)
    seedTask(h, 'other', 'd', { status: 'interrupted' })
    await expect(
      containerHasResumableTasks(h.verbDeps, {
        projectKey: h.projectKey,
        slug: 'c',
      }),
    ).resolves.toBe(true)
  })
})
