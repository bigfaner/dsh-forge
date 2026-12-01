// 任务 2.6 测试 —— listTasks/taskStats/taskGraph（tech-design §Interface 1 读面五法列表族 +
// TaskCard 副行承重字段表）：search 中英双语标签常量匹配 / sort(active|created|interrupted) /
// 副行水化四件（实际耗时[completed 首 claim→末 submit]/前置摘要[自然键+状态]/挂接计数/fix 源标）+
// EQP 四查询命中索引断言 + @500 任务直读核心侧基准（SC2 数据面 ≤2s）。
// 读面直读 Hard Rule（即时判据 = 单次重取见新值）单列断言。
// M3 2.5 读面泛化：source 容器作用域 feature/proposal 双轨（成链撞键判别）+
// taskStats.unmetPending（池快照派生——含 fix 链边形态）。
// S3（run-tasks-host-command）：sort +interrupted（中断序——updated_at 升序恢复取数序）。
import { afterEach, describe, expect, it } from 'vitest'
import type { TaskStatus } from '@dsh-forge/lib-api/labels'
import { LINKS_BY_SESSION_SQL } from './session-links.js'
import { listTasks, SQL_STATS_BY_CONTAINER, SQL_TASKS_BY_CONTAINER, taskGraph, taskSettlements, taskStats } from './list.js'
import { RECORDS_BY_TASK_SQL } from './query.js'
import {
  createTasksHarness,
  seedEdge,
  seedFeature,
  seedLink,
  seedProposal,
  seedRecord,
  seedTask,
  type TasksHarness,
} from './harness.js'

let h: TasksHarness | undefined
afterEach(() => {
  h?.dispose()
  h = undefined
})

function db() {
  h ??= createTasksHarness()
  return h.db
}
const P = () => h!.projectId

/** 受控时间序列（创建序断言基准） */
const TS = (n: number): string => `2026-10-06T0${n}:00:00.000Z`

/** 七态 + 跨类型夹具（f1 七任务 + f2 一任务）——返回 id 锚 */
function seedSevenStatuses(): Record<string, string> {
  const d = db()
  seedFeature(d, { slug: 'f1', status: 'in-progress' })
  seedFeature(d, { slug: 'f2' })
  const id: Record<string, string> = {
    pending: seedTask(d, 'f1', '1.1', { status: 'pending', type: 'coding-feature', createdAt: TS(1) }),
    inProgress: seedTask(d, 'f1', '1.2', { status: 'in_progress', type: 'doc', createdAt: TS(2) }),
    blocked: seedTask(d, 'f1', '1.3', { status: 'blocked', type: 'coding-fix', createdAt: TS(3) }),
    completed: seedTask(d, 'f1', '1.4', { status: 'completed', createdAt: TS(4) }),
    suspended: seedTask(d, 'f1', '1.5', { status: 'suspended', createdAt: TS(5) }),
    skipped: seedTask(d, 'f1', '1.6', { status: 'skipped', createdAt: TS(6) }),
    rejected: seedTask(d, 'f1', '1.7', { status: 'rejected', createdAt: TS(7) }),
    other: seedTask(d, 'f2', '2.1', { status: 'completed', createdAt: TS(8) }),
  }
  // 历史 gate 行（词表外值）不经 TaskKind 类型入口——种后直写改型（同 update-gate-migration 先例）
  d.prepare(`UPDATE tasks SET task_type = 'gate' WHERE id = ?`).run(id.completed)
  return id
}

describe('AC1 listTasks：search 服务端中英双语过滤（标签常量匹配）', () => {
  it.each([
    ['待处理', ['1.1']], // 状态中文标签（TASK_STATUS_LABELS.zh）
    ['Pending', ['1.1']], // 状态英文标签
    ['in progress', ['1.2']], // 状态值本词（大小写不敏感）
    ['进行中', ['1.2']],
    ['文档', ['1.2']], // 类型中文标签（TASK_TYPE_LABELS.zh——doc = 文档）
    ['Gate', ['1.4']], // 类型英文标签
    ['缺陷修复', ['1.3']], // 类型中文标签（coding-fix）
    ['任务 1.3', ['1.3']], // 标题子串（seedTask 标题 = 任务 <localId>）
    ['1.4', ['1.4']], // localId 自然键
    ['f2', ['2.1']], // slug 自然键（仅 f2 任务命中）
    ['f1/1.2', ['1.2']], // 复合自然键 'slug/localId'
    ['不存在的词', []],
  ])('search %s → [%s]', async (needle, want) => {
    seedSevenStatuses()
    const cards = await listTasks({ store: h!.store }, { projectId: P(), search: needle })
    expect(cards.map((c) => c.localId)).toEqual(want)
  })

  it('search 空/纯空白 = 全量放行；trim 生效', async () => {
    seedSevenStatuses()
    for (const blank of [undefined, '', '   ']) {
      const cards = await listTasks({ store: h!.store }, { projectId: P(), search: blank })
      expect(cards).toHaveLength(8)
    }
    const trimmed = await listTasks({ store: h!.store }, { projectId: P(), search: ' 待处理 ' })
    expect(trimmed.map((c) => c.localId)).toEqual(['1.1'])
  })
})

describe('AC1 listTasks：statusFilter 七态 chips + source 容器作用域（feature/proposal 双轨）', () => {
  it('statusFilter = [pending, blocked] → 仅命中两态；空数组 = 全部（chips 缺省语义）', async () => {
    seedSevenStatuses()
    const filtered = await listTasks({ store: h!.store }, {
      projectId: P(),
      statusFilter: ['pending', 'blocked'],
    })
    expect(filtered.map((c) => c.localId).sort()).toEqual(['1.1', '1.3'])
    const all = await listTasks({ store: h!.store }, { projectId: P(), statusFilter: [] })
    expect(all).toHaveLength(8)
  })

  it('feature 容器限定单 feature 子图；未命中 feature → 空数组（读面零 404）', async () => {
    seedSevenStatuses()
    const f1 = await listTasks({ store: h!.store }, { projectId: P(), source: { kind: 'feature', slug: 'f1' } })
    expect(f1).toHaveLength(7)
    expect(f1.every((c) => c.slug === 'f1')).toBe(true)
    await expect(
      listTasks({ store: h!.store }, { projectId: P(), source: { kind: 'feature', slug: 'nope' } }),
    ).resolves.toEqual([])
  })

  it('M3 2.5 proposal 容器限定直挂任务子集；未命中 proposal → 空数组（读面零 404）', async () => {
    const d = db()
    seedSevenStatuses() // 跨容器噪声（feature 侧）
    seedProposal(d, { slug: 'p1', mode: 'blitz' })
    seedTask(d, 'p1', '1.1', { kind: 'proposal', status: 'pending', createdAt: TS(9) })
    seedTask(d, 'p1', 'fix-1', { kind: 'proposal', status: 'blocked', createdAt: TS(10) })
    const cards = await listTasks({ store: h!.store }, { projectId: P(), source: { kind: 'proposal', slug: 'p1' } })
    expect(cards.map((c) => c.localId)).toEqual(['fix-1', '1.1']) // active 序：blocked → pending
    expect(cards.every((c) => c.slug === 'p1')).toBe(true)
    await expect(
      listTasks({ store: h!.store }, { projectId: P(), source: { kind: 'proposal', slug: 'nope' } }),
    ).resolves.toEqual([])
  })

  it('M3 2.5 成链撞键：同 slug feature 与 proposal 并存 → kind 双列判别（UNIQUE(slug, local_id) 键空间共享）', async () => {
    const d = db()
    seedFeature(d, { slug: 'dup' }) // 成链形态：proposal accepted·expedition → 同名 feature
    seedProposal(d, { slug: 'dup', mode: 'expedition' })
    seedTask(d, 'dup', '1.1', { kind: 'feature' }) // 成链后任务挂 feature
    seedTask(d, 'dup', '2.1', { kind: 'proposal' }) // 成链前直挂任务留 proposal
    const feats = await listTasks({ store: h!.store }, { projectId: P(), source: { kind: 'feature', slug: 'dup' } })
    expect(feats.map((c) => c.localId)).toEqual(['1.1'])
    const props = await listTasks({ store: h!.store }, { projectId: P(), source: { kind: 'proposal', slug: 'dup' } })
    expect(props.map((c) => c.localId)).toEqual(['2.1'])
  })

  it('S2 TaskCard.source 水化（run-tasks-host-command 无参 /run-dag-tasks 单查询枚举判别面）：kind = 行 source_kind、slug ≡ 任务 slug——双轨 + 成链撞键', async () => {
    const d = db()
    seedFeature(d, { slug: 'dup' })
    seedProposal(d, { slug: 'dup', mode: 'blitz' })
    seedTask(d, 'dup', '1.1', { kind: 'feature', status: 'pending' })
    seedTask(d, 'dup', '2.1', { kind: 'proposal', status: 'blocked' })
    const cards = await listTasks({ store: h!.store }, { projectId: P() }) // 无 source = 全库单查询
    expect(cards.map((c) => c.source)).toEqual([
      { kind: 'proposal', slug: 'dup' }, // active 序：blocked（权重 1）在前
      { kind: 'feature', slug: 'dup' },
    ])
  })
})

describe('AC1 listTasks：sort（active 活跃优先 | created 最新创建）', () => {
  it("active（默认）= 活跃度权重序 in_progress → blocked → pending → suspended → skipped → rejected → completed（PRD '…' 展开）", async () => {
    const id = seedSevenStatuses()
    const cards = await listTasks({ store: h!.store }, { projectId: P(), source: { kind: 'feature', slug: 'f1' } })
    expect(cards.map((c) => c.taskStatus)).toEqual([
      'in_progress',
      'blocked',
      'pending',
      'suspended',
      'skipped',
      'rejected',
      'completed',
    ])
    expect(cards.at(-1)?.taskId).toBe(id.completed)
  })

  it('created = created_at 降序（组内 id 升序决胜——跨 feature 同库）', async () => {
    seedSevenStatuses()
    const cards = await listTasks({ store: h!.store }, { projectId: P(), sort: 'created' })
    expect(cards.map((c) => c.localId)).toEqual(['2.1', '1.7', '1.6', '1.5', '1.4', '1.3', '1.2', '1.1'])
  })

  it('active 组内同权重按 created 降序（三 pending 任务最新在前）', async () => {
    const d = db()
    seedFeature(d, { slug: 'f1' })
    seedTask(d, 'f1', '1.1', { status: 'pending', createdAt: TS(1) })
    seedTask(d, 'f1', '1.2', { status: 'pending', createdAt: TS(3) })
    seedTask(d, 'f1', '1.3', { status: 'pending', createdAt: TS(2) })
    const cards = await listTasks({ store: h!.store }, { projectId: P() })
    expect(cards.map((c) => c.localId)).toEqual(['1.2', '1.3', '1.1'])
  })
})

describe('AC1 TaskCard 副行水化四件（承重字段表逐项）', () => {
  it('实际耗时（仅 completed；core 水化 = 首 claim → 末 submit 时差）', async () => {
    const d = db()
    seedFeature(d, { slug: 'f1' })
    const done = seedTask(d, 'f1', '1.4', { status: 'completed', createdAt: TS(1) })
    // 两轮 claim→submit（blocked 再成功）——首 claim 08:00，末 submit 10:30 → 2h30m = 9000000ms
    seedRecord(d, done, { verb: 'claim', createdAt: '2026-10-06T08:00:00.000Z' })
    seedRecord(d, done, { verb: 'submit', createdAt: '2026-10-06T09:00:00.000Z' })
    seedRecord(d, done, { verb: 'claim', createdAt: '2026-10-06T09:10:00.000Z' })
    seedRecord(d, done, { verb: 'submit', createdAt: '2026-10-06T10:30:00.000Z' })
    const active = seedTask(d, 'f1', '1.1', { status: 'in_progress', createdAt: TS(2) })
    seedRecord(d, active, { verb: 'claim', createdAt: '2026-10-06T08:00:00.000Z' }) // 非 completed 不显示
    seedRecord(d, active, { verb: 'submit', createdAt: '2026-10-06T10:00:00.000Z' })
    const noClaim = seedTask(d, 'f1', '1.2', { status: 'completed', createdAt: TS(3) })
    seedRecord(d, noClaim, { verb: 'submit', createdAt: '2026-10-06T10:00:00.000Z' }) // 缺 claim 记录
    const inverted = seedTask(d, 'f1', '1.3', { status: 'completed', createdAt: TS(4) })
    seedRecord(d, inverted, { verb: 'claim', createdAt: '2026-10-06T10:00:00.000Z' })
    seedRecord(d, inverted, { verb: 'submit', createdAt: '2026-10-06T08:00:00.000Z' }) // 时差 ≤0 不显示

    const byLocal = new Map(
      (await listTasks({ store: h!.store }, { projectId: P() })).map((c) => [c.localId, c]),
    )
    expect(byLocal.get('1.4')?.actualDurationMs).toBe(9_000_000)
    expect(byLocal.get('1.1')?.actualDurationMs).toBeUndefined()
    expect(byLocal.get('1.2')?.actualDurationMs).toBeUndefined()
    expect(byLocal.get('1.3')?.actualDurationMs).toBeUndefined()
  })

  it('前置摘要（自然键 + 当前状态）+ 挂接计数（links ∪ records 双源去重）+ fix 源标（TaskRef）', async () => {
    const d = db()
    seedFeature(d, { slug: 'f1' })
    const first = seedTask(d, 'f1', '1.1', { status: 'pending', createdAt: TS(1) })
    const waiter = seedTask(d, 'f1', '1.2', { status: 'pending', createdAt: TS(2) })
    const fix = seedTask(d, 'f1', 'fix-1', { status: 'pending', sourceTaskId: first, createdAt: TS(3) })
    seedEdge(d, waiter, first, 'manual')
    // 1.1 挂接：link s1 + records s1/s2（s1 双源同会话去重）→ 2；1.2 无挂接 → 0
    seedLink(d, first, 's1')
    seedRecord(d, first, { verb: 'submit', sessionId: 's1' })
    seedRecord(d, first, { verb: 'transition', sessionId: 's2' })

    const byLocal = new Map(
      (await listTasks({ store: h!.store }, { projectId: P(), sort: 'created' })).map((c) => [
        c.localId,
        c,
      ]),
    )
    expect(byLocal.get('1.2')?.prerequisites).toEqual([
      { slug: 'f1', localId: '1.1', taskStatus: 'pending' },
    ])
    expect(byLocal.get('1.1')?.prerequisites).toEqual([])
    expect(byLocal.get('1.1')?.sessionCount).toBe(2)
    expect(byLocal.get('1.2')?.sessionCount).toBe(0)
    expect(byLocal.get('fix-1')?.sourceTask).toEqual({ slug: 'f1', localId: '1.1' })
    expect(byLocal.get('1.1')?.sourceTask).toBeUndefined()
    expect(fix).toBe('t-f1-fix-1')
  })
})

describe('读面直读 Hard Rule（即时判据 = 单次重取见新值——禁 watch/回流/快照同步）', () => {
  it('写后单次重取即见新值（无事件/无快照依赖）', async () => {
    const d = db()
    seedFeature(d, { slug: 'f1' })
    await expect(listTasks({ store: h!.store }, { projectId: P() })).resolves.toHaveLength(0)
    seedTask(d, 'f1', '1.1')
    await expect(listTasks({ store: h!.store }, { projectId: P() })).resolves.toHaveLength(1)
    const [stats1] = [await taskStats({ store: h!.store }, { projectId: P() })]
    expect(stats1.total).toBe(1)
  })
})

describe('taskSettlements：容器 completed 任务结算面批量读（1.16 wave 快照单批数据源）', () => {
  it('单查询聚合：commit 集记录序 / fix 派生判别 / evidenceDebt 计数 / 非 completed 不入', async () => {
    const d = db()
    seedFeature(d, { slug: 'f1' })
    const c1 = seedTask(d, 'f1', '1.1', { status: 'completed', type: 'coding-enhancement', createdAt: TS(1) })
    const fix = seedTask(d, 'f1', '1.2', { status: 'completed', type: 'coding-fix', createdAt: TS(2) })
    const derived = seedTask(d, 'f1', '1.3', { status: 'completed', sourceTaskId: c1, createdAt: TS(3) })
    const pending = seedTask(d, 'f1', '1.4', { status: 'pending', createdAt: TS(4) })
    seedRecord(d, c1, { verb: 'submit', commitHash: 'c1', createdAt: TS(5) })
    seedRecord(d, c1, { verb: 'submit', commitHash: 'c1', createdAt: TS(6) }) // 任务内重复保留——去重归消费面
    seedRecord(d, c1, { verb: 'add', createdAt: TS(7) })
    seedRecord(d, fix, {
      verb: 'submit',
      commitHash: '',
      recordFieldsJson: JSON.stringify({ evidenceDebt: { suite: 'e2e', specs: ['a.spec.ts'] } }),
      createdAt: TS(8),
    })
    seedRecord(d, fix, {
      verb: 'submit',
      commitHash: 'c2',
      recordFieldsJson: JSON.stringify({ evidenceDebt: { suite: 'e2e', specs: ['b.spec.ts'] } }),
      createdAt: TS(9),
    })
    seedRecord(d, derived, { verb: 'submit', recordFieldsJson: 'not-json', createdAt: TS(10) }) // 畸形负载计 0
    seedRecord(d, pending, { verb: 'submit', commitHash: 'cx', createdAt: TS(11) }) // 非 completed 不入
    await expect(
      taskSettlements({ store: h!.store }, { projectId: P(), source: { kind: 'feature', slug: 'f1' } }),
    ).resolves.toEqual([
      { slug: 'f1', localId: '1.1', taskType: 'coding-enhancement', fixDerived: false, commitHashes: ['c1', 'c1'], evidenceDebtCount: 0 },
      { slug: 'f1', localId: '1.2', taskType: 'coding-fix', fixDerived: false, commitHashes: ['c2'], evidenceDebtCount: 2 },
      { slug: 'f1', localId: '1.3', taskType: 'coding-feature', fixDerived: true, commitHashes: [], evidenceDebtCount: 0 },
    ])
  })

  it('proposal 容器双轨同形 + 未命中容器 → 空集（读面零 404）', async () => {
    const d = db()
    seedProposal(d, { slug: 'p1' })
    const src = seedTask(d, 'p1', '1.0', { status: 'completed', kind: 'proposal', createdAt: TS(1) })
    const t = seedTask(d, 'p1', '1.1', { status: 'completed', kind: 'proposal', sourceTaskId: src, createdAt: TS(2) })
    seedRecord(d, t, { verb: 'submit', commitHash: 'cp' })
    await expect(
      taskSettlements({ store: h!.store }, { projectId: P(), source: { kind: 'proposal', slug: 'p1' } }),
    ).resolves.toEqual([
      { slug: 'p1', localId: '1.0', taskType: 'coding-feature', fixDerived: false, commitHashes: [], evidenceDebtCount: 0 },
      { slug: 'p1', localId: '1.1', taskType: 'coding-feature', fixDerived: true, commitHashes: ['cp'], evidenceDebtCount: 0 },
    ])
    await expect(
      taskSettlements({ store: h!.store }, { projectId: P(), source: { kind: 'feature', slug: 'nope' } }),
    ).resolves.toEqual([])
  })
})

describe('AC2 taskStats（total + byStatus 八态分布）', () => {
  it('全库八态分布（零计数态含 0 键）+ feature 作用域', async () => {
    seedSevenStatuses()
    const all = await taskStats({ store: h!.store }, { projectId: P() })
    expect(all.total).toBe(8)
    expect(all.byStatus).toEqual({
      pending: 1,
      in_progress: 1,
      completed: 2,
      blocked: 1,
      suspended: 1,
      interrupted: 0,
      skipped: 1,
      rejected: 1,
    })
    expect(Object.keys(all.byStatus)).toEqual([
      'pending',
      'in_progress',
      'completed',
      'blocked',
      'suspended',
      'interrupted',
      'skipped',
      'rejected',
    ])
    const f1 = await taskStats({ store: h!.store }, { projectId: P(), source: { kind: 'feature', slug: 'f1' } })
    expect(f1.total).toBe(7)
    expect(f1.byStatus.pending).toBe(1)
  })

  it('空库 → 全零八态 + unmetPending 0（M3 池快照派生）', async () => {
    db() // 起夹具（空库）
    const stats = await taskStats({ store: h!.store }, { projectId: P() })
    expect(stats).toEqual({
      total: 0,
      byStatus: {
        pending: 0,
        in_progress: 0,
        completed: 0,
        blocked: 0,
        suspended: 0,
        interrupted: 0,
        skipped: 0,
        rejected: 0,
      },
      unmetPending: 0,
      gatedPending: 0, // 空库全零（GATE_SQL 同源计数——B4 起）
    })
  })

  it('M3 2.5 proposal 容器作用域（八态分布 + unmetPending 同 scope 口径）；未命中 → 全零（零 404）', async () => {
    const d = db()
    seedSevenStatuses() // 跨容器噪声（feature 侧——不计入 proposal scope）
    seedProposal(d, { slug: 'p1', mode: 'blitz' })
    seedTask(d, 'p1', '1.1', { kind: 'proposal', status: 'pending', createdAt: TS(9) })
    const blocker = seedTask(d, 'p1', '1.2', { kind: 'proposal', status: 'blocked', createdAt: TS(10) })
    seedTask(d, 'p1', '1.3', { kind: 'proposal', status: 'completed', createdAt: TS(11) })
    seedEdge(d, 't-p1-1.1', blocker, 'manual')
    const scoped = await taskStats({ store: h!.store }, { projectId: P(), source: { kind: 'proposal', slug: 'p1' } })
    expect(scoped).toEqual({
      total: 3,
      byStatus: {
        pending: 1,
        in_progress: 0,
        completed: 1,
        blocked: 1,
        suspended: 0,
        interrupted: 0,
        skipped: 0,
        rejected: 0,
      },
      unmetPending: 1, // 1.1 pending ∧ 前置 1.2 blocked 未满足
      gatedPending: 0,
    })
    const missed = await taskStats({ store: h!.store }, { projectId: P(), source: { kind: 'proposal', slug: 'nope' } })
    expect(missed).toEqual({
      total: 0,
      byStatus: {
        pending: 0,
        in_progress: 0,
        completed: 0,
        blocked: 0,
        suspended: 0,
        interrupted: 0,
        skipped: 0,
        rejected: 0,
      },
      unmetPending: 0,
      gatedPending: 0,
    })
  })
})

// ── S3（run-tasks-host-command）：interrupted 读面（chips 过滤 / 双语搜索 / 中断序 / active 权重位） ──

describe('S3 listTasks interrupted：statusFilter + 中英搜索 + 中断序（恢复取数序）', () => {
  /** interrupted 夹具：三任务 interrupted，updated_at 受控（= 对账真化时刻锚） */
  function seedInterrupted(): void {
    const d = db()
    seedFeature(d, { slug: 'f1', status: 'in-progress' })
    seedTask(d, 'f1', '2.1', { status: 'interrupted', createdAt: TS(1) })
    seedTask(d, 'f1', '2.2', { status: 'interrupted', createdAt: TS(2) })
    seedTask(d, 'f1', '2.3', { status: 'pending', createdAt: TS(3) })
    d.prepare(`UPDATE tasks SET updated_at = ? WHERE local_id = ?`).run(TS(9), '2.1') // 最晚中断
    d.prepare(`UPDATE tasks SET updated_at = ? WHERE local_id = ?`).run(TS(5), '2.2') // 最早中断
  }

  it('statusFilter = [interrupted] → 仅中断任务（chips 过滤表驱动覆盖新态）', async () => {
    seedInterrupted()
    const cards = await listTasks({ store: h!.store }, { projectId: P(), statusFilter: ['interrupted'] })
    expect(cards.map((c) => c.localId).sort()).toEqual(['2.1', '2.2'])
  })

  it('search 双语标签：已中断 / Interrupted 命中中断任务（TASK_STATUS_LABELS 新行）', async () => {
    seedInterrupted()
    for (const needle of ['已中断', 'Interrupted']) {
      const cards = await listTasks({ store: h!.store }, { projectId: P(), search: needle })
      expect(cards.map((c) => c.localId).sort()).toEqual(['2.1', '2.2'])
    }
  })

  it("sort = 'interrupted' → updated_at 升序（最早中断优先——循环逐个恢复取数序）", async () => {
    seedInterrupted()
    const cards = await listTasks({ store: h!.store }, {
      projectId: P(),
      statusFilter: ['interrupted'],
      sort: 'interrupted',
    })
    expect(cards.map((c) => c.localId)).toEqual(['2.2', '2.1'])
  })

  it('active 序：interrupted 权重居 blocked 与 pending 之间（恢复优先——既有相对序不变）', async () => {
    seedInterrupted()
    const cards = await listTasks({ store: h!.store }, { projectId: P(), sort: 'active' })
    expect(cards.map((c) => c.localId)).toEqual(['2.2', '2.1', '2.3'])
  })
})

describe('AC1 taskStats.unmetPending（M3 2.5 池快照派生：pending ∧ 前置未全 ∈ {completed, skipped}——单查询计数）', () => {
  /** unmetPending 判定矩阵夹具：f1 内六任务 + p1 内一任务（跨容器隔离断言基准） */
  function seedUnmetMatrix(): void {
    const d = db()
    seedFeature(d, { slug: 'f1' })
    const unmetManual = seedTask(d, 'f1', '1.1', { status: 'pending', createdAt: TS(1) }) // 前置 pending → 计
    const pend = seedTask(d, 'f1', '1.2', { status: 'pending', createdAt: TS(2) })
    const metCompleted = seedTask(d, 'f1', '2.1', { status: 'pending', createdAt: TS(3) }) // 前置 completed → 不计
    const done = seedTask(d, 'f1', '2.2', { status: 'completed', createdAt: TS(4) })
    const metSkipped = seedTask(d, 'f1', '2.3', { status: 'pending', createdAt: TS(5) }) // 前置 skipped → 不计
    const skipped = seedTask(d, 'f1', '2.4', { status: 'skipped', createdAt: TS(6) })
    const nonPending = seedTask(d, 'f1', '3.1', { status: 'in_progress', createdAt: TS(7) }) // 非 pending → 不计
    const blockedPre = seedTask(d, 'f1', '3.2', { status: 'blocked', createdAt: TS(8) })
    const fixWaiter = seedTask(d, 'f1', 'fix-1', { status: 'pending', createdAt: TS(9) }) // fix 链边形态 → 计
    const fixRejected = seedTask(d, 'f1', '1.0', { status: 'rejected', createdAt: TS(10) })
    seedEdge(d, unmetManual, pend, 'manual')
    seedEdge(d, metCompleted, done, 'manual')
    seedEdge(d, metSkipped, skipped, 'manual')
    seedEdge(d, nonPending, blockedPre, 'manual')
    seedEdge(d, fixWaiter, fixRejected, 'fix-chain')
    seedProposal(d, { slug: 'p1', mode: 'blitz' })
    const crossProp = seedTask(d, 'p1', '1.1', { kind: 'proposal', status: 'pending', createdAt: TS(11) })
    const crossBlocker = seedTask(d, 'p1', '1.2', { kind: 'proposal', status: 'pending', createdAt: TS(12) })
    seedEdge(d, crossProp, crossBlocker, 'manual')
  }

  it('全库计数：未满足前置的 pending（manual 边）+ fix 链边（fix-chain origin 同判定）+ proposal 直挂任务均计；满足/非 pending 不计', async () => {
    seedUnmetMatrix()
    const all = await taskStats({ store: h!.store }, { projectId: P() })
    expect(all.unmetPending).toBe(3) // f1/1.1（manual）+ f1/fix-1（fix-chain·源 rejected）+ p1/1.1（proposal 容器）
    expect(all.total).toBe(12)
  })

  it('容器作用域隔离：feature f1 → 本容器 unmet 计数；proposal p1 → 仅直挂任务计数', async () => {
    seedUnmetMatrix()
    const f1 = await taskStats({ store: h!.store }, { projectId: P(), source: { kind: 'feature', slug: 'f1' } })
    expect(f1.unmetPending).toBe(2) // 1.1 + fix-1（p1 侧不计入）
    const p1 = await taskStats({ store: h!.store }, { projectId: P(), source: { kind: 'proposal', slug: 'p1' } })
    expect(p1.unmetPending).toBe(1)
    expect(p1.total).toBe(2)
  })
})

// ── loop-phase-gate T9：taskStats.gatedPending（pending ∧ GATE_SQL 命中——phase-gate.countGatedPending 同源计数） ──

describe('AC2 taskStats.gatedPending（loop-phase-gate T9：pending ∧ 门持有——复用 GATE_SQL 同判据）', () => {
  /** gatedPending 判定矩阵夹具：f1 四类 pending + f2 链未终态 V（scope 隔离断言基准） */
  function seedGatedMatrix(): { f2ChainI: string } {
    const d = db()
    seedFeature(d, { slug: 'f1' })
    seedFeature(d, { slug: 'f2' })
    // f1/1.1 验证卡 pending、无入边、无标记 → 被门持有（计入）
    seedTask(d, 'f1', '1.1', { status: 'pending', type: 'test-run', createdAt: TS(1) })
    // f1/1.2 实现 I 卡 in_progress → 链非终态的成因；自身非 pending 不计
    const f2ChainI = seedTask(d, 'f2', '1.1', { status: 'in_progress', type: 'coding-feature', createdAt: TS(2) })
    seedTask(d, 'f2', '1.2', { status: 'pending', type: 'validation-code', createdAt: TS(3) })
    // 非计项：非 V pending / gate 卡 pending（类型天然豁免）/ proposal 容器 V pending（律四豁免）
    seedTask(d, 'f1', '2.1', { status: 'pending', type: 'coding-feature', createdAt: TS(4) })
    const legacyGate = seedTask(d, 'f1', '2.2', { status: 'pending', createdAt: TS(5) })
    d.prepare(`UPDATE tasks SET task_type = 'gate' WHERE id = ?`).run(legacyGate)
    seedProposal(d, { slug: 'p1', mode: 'blitz' })
    seedTask(d, 'p1', '1.1', { kind: 'proposal', status: 'pending', type: 'test-run', createdAt: TS(6) })
    // E2E 归因豁免（无入边 ∧ 标记=1）→ 不计；有入边 ∧ 标记=1 → 双条件缺一 → 计
    seedTask(d, 'f1', '3.1', { status: 'pending', type: 'test-run', createdAt: TS(7) })
    d.prepare(`UPDATE tasks SET e2e_attribution = 1 WHERE slug = 'f1' AND local_id = '3.1'`).run()
    const edgedAttribution = seedTask(d, 'f1', '3.2', { status: 'pending', type: 'eval-contract', createdAt: TS(8) })
    d.prepare(`UPDATE tasks SET e2e_attribution = 1 WHERE slug = 'f1' AND local_id = '3.2'`).run()
    const pre = seedTask(d, 'f1', '3.3', { status: 'pending', type: 'coding-feature', createdAt: TS(9) })
    seedEdge(d, edgedAttribution, pre, 'manual')
    return { f2ChainI }
  }

  it('T9 全库计数：被门 V pending 计入；非 V/gate/proposal/归因豁免不计；有入边带标记仍计', async () => {
    seedGatedMatrix()
    const all = await taskStats({ store: h!.store }, { projectId: P() })
    // 计入：f1/1.1（裸 V）+ f2/1.2（链未终态 V）+ f1/3.2（带标记但有入边）；非计 5 项
    expect(all.gatedPending).toBe(3)
    expect(all.byStatus.pending).toBe(8) // 计数不改变 pending 分布口径
  })

  it('T9 scope 口径：feature 容器限定（f1 → 仅本容器门持有；f2 → 仅 f2 门持有）', async () => {
    seedGatedMatrix()
    const f1 = await taskStats({ store: h!.store }, { projectId: P(), source: { kind: 'feature', slug: 'f1' } })
    expect(f1.gatedPending).toBe(2) // 1.1 + 3.2（f2/1.2 不跨容器）
    const f2 = await taskStats({ store: h!.store }, { projectId: P(), source: { kind: 'feature', slug: 'f2' } })
    expect(f2.gatedPending).toBe(1) // 1.2
    const p1 = await taskStats({ store: h!.store }, { projectId: P(), source: { kind: 'proposal', slug: 'p1' } })
    expect(p1.gatedPending).toBe(0) // proposal 容器律四豁免
  })

  it('T9 链终态后归零：I 卡 completed → 门透明，gatedPending 归 0', async () => {
    const { f2ChainI } = seedGatedMatrix()
    h!.db.prepare(`UPDATE tasks SET task_status = 'completed' WHERE id = ?`).run(f2ChainI)
    const f2 = await taskStats({ store: h!.store }, { projectId: P(), source: { kind: 'feature', slug: 'f2' } })
    expect(f2.gatedPending).toBe(0)
    expect(f2.byStatus.pending).toBe(1) // V 卡仍在 pending 分布中——只是不再被门持有
  })
})

describe('AC2 taskGraph（tasks + edges{taskId, prerequisiteId, origin}——DAG 数据）', () => {
  it('feature 子图：TaskCard 全量水化 + 边三元组（origin 透传）', async () => {
    const d = db()
    seedFeature(d, { slug: 'f1' })
    seedFeature(d, { slug: 'f2' })
    const a = seedTask(d, 'f1', '1.1', { status: 'completed', createdAt: TS(1) })
    const b = seedTask(d, 'f1', '1.2', { createdAt: TS(2) })
    const c = seedTask(d, 'f1', 'fix-1', { sourceTaskId: a, createdAt: TS(3) })
    seedTask(d, 'f2', '2.1', { createdAt: TS(4) })
    seedEdge(d, b, a, 'manual')
    seedEdge(d, c, a, 'fix-chain')
    seedEdge(d, b, c, 'autoconfig')

    const graph = await taskGraph({ store: h!.store }, { projectId: P(), source: { kind: 'feature', slug: 'f1' } })
    expect(graph.tasks.map((t) => t.localId)).toEqual(['fix-1', '1.2', '1.1']) // created 降序（渲染稳定序）
    expect(graph.tasks.every((t) => t.slug === 'f1' && Array.isArray(t.prerequisites))).toBe(true)
    expect(graph.edges).toEqual([
      { taskId: b, prerequisiteId: a, origin: 'manual' },
      { taskId: b, prerequisiteId: c, origin: 'autoconfig' },
      { taskId: c, prerequisiteId: a, origin: 'fix-chain' },
    ])
  })

  it('未命中 feature → 空图（读面零 404）', async () => {
    const d = db()
    seedFeature(d, { slug: 'f1' })
    seedTask(d, 'f1', '1.1')
    await expect(
      taskGraph({ store: h!.store }, { projectId: P(), source: { kind: 'feature', slug: 'nope' } }),
    ).resolves.toEqual({ tasks: [], edges: [] })
  })

  it('M3 2.5 proposal 容器子图：直挂任务 + 边三元组（跨容器边不外溢）；未命中 → 空图（读面零 404）', async () => {
    const d = db()
    seedFeature(d, { slug: 'f1' }) // 跨容器噪声
    seedProposal(d, { slug: 'p1', mode: 'blitz' })
    const a = seedTask(d, 'p1', '1.1', { kind: 'proposal', status: 'completed', createdAt: TS(1) })
    const b = seedTask(d, 'p1', 'fix-1', { kind: 'proposal', sourceTaskId: a, createdAt: TS(2) })
    const outside = seedTask(d, 'f1', '2.1', { createdAt: TS(3) })
    seedEdge(d, b, a, 'fix-chain')
    seedEdge(d, outside, a, 'manual') // 跨容器边（f1 任务等待 p1 任务——同容器边约束外的直写噪声）
    const graph = await taskGraph({ store: h!.store }, { projectId: P(), source: { kind: 'proposal', slug: 'p1' } })
    expect(graph.tasks.map((t) => t.localId)).toEqual(['fix-1', '1.1']) // created 降序
    expect(graph.tasks.every((t) => t.slug === 'p1')).toBe(true)
    expect(graph.edges).toEqual([{ taskId: b, prerequisiteId: a, origin: 'fix-chain' }]) // f1 侧边不外溢
    await expect(
      taskGraph({ store: h!.store }, { projectId: P(), source: { kind: 'proposal', slug: 'nope' } }),
    ).resolves.toEqual({ tasks: [], edges: [] })
  })
})

describe('AC4/AC6 EQP 四查询命中索引（EXPLAIN QUERY PLAN 断言——SC2 数据面）', () => {
  /** 计划详情拼接（多行 plan 合一断言面） */
  function plan(sql: string, ...params: unknown[]): string {
    return db()
      .prepare<unknown[], { detail: string }>(`EXPLAIN QUERY PLAN ${sql}`)
      .all(...params)
      .map((r) => r.detail)
      .join(' | ')
  }

  it('① 容器作用域任务扫描（kind 参数化双绑定）→ idx_tasks_source_status（M3 2.5 读面泛化——索引更名后前缀命中）', () => {
    seedSevenStatuses()
    for (const kind of ['feature', 'proposal'] as const) {
      const detail = plan(SQL_TASKS_BY_CONTAINER, kind, 'f-f1')
      expect(detail).toContain('idx_tasks_source_status')
      expect(detail).not.toContain('SCAN tasks')
    }
  })

  it('①b 容器作用域 chips 七态分布（taskStats scoped）→ idx_tasks_source_status', () => {
    seedSevenStatuses()
    const detail = plan(SQL_STATS_BY_CONTAINER, 'feature', 'f-f1')
    expect(detail).toContain('idx_tasks_source_status')
    expect(detail).not.toContain('SCAN tasks')
  })

  it('② 记录时间线（task_id 定位 + id 序）→ idx_records_task', () => {
    seedSevenStatuses()
    const detail = plan(RECORDS_BY_TASK_SQL, 't-f1-1.1')
    expect(detail).toContain('idx_records_task')
    expect(detail).not.toContain('SCAN task_records')
  })

  it('③ 会话挂接查询（session_id 定位）→ idx_tsl_session', () => {
    seedSevenStatuses()
    const detail = plan(LINKS_BY_SESSION_SQL, 's1')
    expect(detail).toContain('idx_tsl_session')
    expect(detail).not.toContain('SCAN task_session_links')
  })
})

describe('AC6 @500 任务直读核心侧基准（SC2 数据面 ≤2s——直读无 watch/回流）', () => {
  it('500 任务 + 499 边 + 抽样记录：listTasks 与 taskGraph 各 ≤ 2000ms', async () => {
    const d = db()
    seedFeature(d, { slug: 'big' })
    const statuses: TaskStatus[] = [
      'pending',
      'in_progress',
      'completed',
      'blocked',
      'suspended',
      'skipped',
      'rejected',
    ]
    const ids: string[] = []
    d.transaction(() => {
      for (let i = 0; i < 500; i++) {
        const localId = String(i + 1)
        const id = `t-big-${localId}`
        ids.push(id)
        d.prepare(
          `INSERT INTO tasks (id, slug, local_id, title, task_type, task_status, source_kind, source_id, mode, created_at, updated_at)
           VALUES (?, 'big', ?, ?, 'coding-feature', ?, 'feature', 'f-big', 'expedition', ?, ?)`,
        ).run(
          id,
          localId,
          `任务 ${localId}`,
          statuses[i % statuses.length]!,
          new Date(Date.parse('2026-10-06T00:00:00.000Z') + i * 1000).toISOString(),
          '2026-10-06T00:00:00.000Z',
        )
      }
      for (let i = 1; i < 500; i++) {
        d.prepare(
          `INSERT INTO task_edges (task_id, prerequisite_id, origin, created_at, updated_at)
           VALUES (?, ?, 'manual', '2026-10-06T00:00:00.000Z', '2026-10-06T00:00:00.000Z')`,
        ).run(ids[i], ids[i - 1])
      }
      for (let i = 0; i < 500; i += 10) {
        d.prepare(
          `INSERT INTO task_records (task_id, verb, from_status, to_status, reason, summary, files_json,
             gate_json, commit_hash, dispatch_digest, actor, session_id, created_at, updated_at)
           VALUES (?, 'claim', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'plugin-tool', ?, ?, ?)`,
        ).run(ids[i], `s-${i}`, '2026-10-06T01:00:00.000Z', '2026-10-06T01:00:00.000Z')
      }
    })()

    const t0 = Date.now()
    const cards = await listTasks({ store: h!.store }, { projectId: P(), source: { kind: 'feature', slug: 'big' } })
    const t1 = Date.now()
    const graph = await taskGraph({ store: h!.store }, { projectId: P(), source: { kind: 'feature', slug: 'big' } })
    const t2 = Date.now()
    expect(cards).toHaveLength(500)
    expect(graph.tasks).toHaveLength(500)
    expect(graph.edges).toHaveLength(499)
    expect(t1 - t0).toBeLessThan(2000)
    expect(t2 - t1).toBeLessThan(2000)
  })
})
