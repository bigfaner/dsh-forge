// claimTask 域派发动词随迁测试（plugin-task-loop 1.7——slug 化改造面：scope 单键、
// exclusivityGuard slug 键面、阶段门、幂等重入、Z1 出口、简报 CONTEXT 行）。
import { beforeEach, describe, expect, it } from 'vitest'
import { addTask } from '../../host/domain/tasks/add.js'
import { claimTask } from '../../host/domain/tasks/claim.js'
import {
  createTasksHarness,
  seedEdge,
  seedLink,
  seedTask,
  type TasksHarness,
} from './harness.js'

let h: TasksHarness
beforeEach(() => {
  h = createTasksHarness()
})

const claim = (input: Partial<Parameters<typeof claimTask>[1]> = {}) =>
  claimTask(h.verbDeps, {
    projectKey: h.projectKey,
    sessionId: 'sess-1',
    ...input,
  })

describe('就绪选择（仅扫 pending 池）', () => {
  it('Z1 出口：无就绪任务 → { task: null, reclaimed: false }，零事件', async () => {
    const r = await claim()
    expect(r.task).toBeNull()
    expect(h.events.emitted).toHaveLength(0)
  })

  it('priority 序：P0 先于无 priority；创建序决胜', async () => {
    await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'B',
      type: 'coding-feature',
    })
    await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'A',
      type: 'coding-feature',
      priority: 'P0',
    })
    const r = await claim({ source: { slug: 'alpha' } })
    expect(r.task?.title).toBe('A')
    expect(r.reclaimed).toBe(false)
    expect(r.task?.taskStatus).toBe('in_progress')
    expect(h.events.emitted.at(-1)).toBe(h.projectKey)
  })

  it('fix 优先键：fix 链任务与普通任务同轮就绪时 fix 赢', async () => {
    const src = await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'S',
      type: 'coding-feature',
    })
    await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'F',
      type: 'coding-fix',
      sourceTask: { slug: 'alpha', localId: src.localId },
      blockSource: true,
    })
    const r = await claim({ source: { slug: 'alpha' } })
    expect(r.task?.localId).toBe('fix-1')
  })

  it('容器限定（slug 单键）：他容器 pending 不入本容器盲选池', async () => {
    await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'beta',
      title: 'X',
      type: 'coding-feature',
    })
    const r = await claim({ source: { slug: 'alpha' } })
    expect(r.task).toBeNull()
    const r2 = await claim()
    expect(r2.task?.slug).toBe('beta')
  })

  it('依赖未满足 → ERR_DEPENDENCIES_UNMET（data 带未满足清单）', async () => {
    const a = await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'A',
      type: 'coding-feature',
    })
    await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'B',
      type: 'coding-feature',
      dependsOn: [a.localId],
    })
    const r = await claim({ source: { slug: 'alpha' } })
    expect(r.task?.localId).toBe(a.localId) // A 可领
    // 盲选跳过未就绪卡（Z1）；显式 taskRef 指名领取 → 守卫拒绝带未满足清单
    const z1 = await claimTask(h.verbDeps, {
      projectKey: h.projectKey,
      sessionId: 'sess-2',
      source: { slug: 'alpha' },
    })
    expect(z1.task).toBeNull()
    await expect(
      claimTask(h.verbDeps, {
        projectKey: h.projectKey,
        sessionId: 'sess-2',
        taskRef: { slug: 'alpha', localId: '1.2' },
      }),
    ).rejects.toMatchObject({ code: 'ERR_DEPENDENCIES_UNMET' })
  })
})

describe('source 盲选只取就绪待处理（逐状态负例——spec-start-on-first-dispatch 1.6）', () => {
  it.each([
    'completed',
    'skipped',
    'blocked',
    'suspended',
    'interrupted',
    'rejected',
    'in_progress',
  ] as const)(
    '状态 %s 不入容器盲选池：容器仅此状态 → Z1 null 零事件',
    async (status) => {
      seedTask(h, 'alpha', '1.1', { status })
      const r = await claim({ source: { slug: 'alpha' } })
      expect(r.task).toBeNull()
      expect(h.events.emitted).toHaveLength(0)
    },
  )

  it('非就绪状态不遮挡：前置为 blocked 等状态时，同容器就绪 pending 仍被选中', async () => {
    seedTask(h, 'alpha', '1.1', { status: 'blocked' })
    seedTask(h, 'alpha', '1.2', { status: 'suspended' })
    const ok = seedTask(h, 'alpha', '1.3', { status: 'pending' })
    const r = await claim({ source: { slug: 'alpha' } })
    expect(r.task?.taskId).toBe(ok)
    expect(r.task?.taskStatus).toBe('in_progress')
  })

  it('跨容器状态隔离：他容器终态/非就绪不影响本容器盲选；本容器无非就绪不领他容器', async () => {
    seedTask(h, 'beta', '1.1', { status: 'completed' })
    seedTask(h, 'beta', '1.2', { status: 'blocked' })
    const ok = seedTask(h, 'alpha', '1.1', { status: 'pending' })
    const r = await claim({ source: { slug: 'alpha' } })
    expect(r.task?.taskId).toBe(ok)
    // 本容器（gamma）只有非就绪 → null，不落入 beta 的任何行
    seedTask(h, 'gamma', '1.1', { status: 'suspended' })
    const r2 = await claimTask(h.verbDeps, {
      projectKey: h.projectKey,
      sessionId: 'sess-2',
      source: { slug: 'gamma' },
    })
    expect(r2.task).toBeNull()
  })

  it('依赖边未满足的 pending（非就绪待处理）不入盲选池', async () => {
    const pre = seedTask(h, 'alpha', '1.1', { status: 'pending' })
    const dep = seedTask(h, 'alpha', '1.2', { status: 'pending' })
    seedEdge(h, dep, pre)
    const r = await claim({ source: { slug: 'alpha' } })
    expect(r.task?.taskId).toBe(pre) // 只取就绪的 1.1，不取被边挡住的 1.2
  })
})

describe('专家指派取用（task-loop-expert-carried-tasks——专家键单源 expert 列）', () => {
  it('expert 列在场 → expertKey 单源取列值（列压倒 context.expert 变量）', async () => {
    await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'T',
      expert: 'ui-craftsman',
      context: { expert: 'stale-from-context' },
    })
    const r = await claim()
    expect(r.expertKey).toBe('ui-craftsman')
  })

  it('旧任务（expert 列缺席）：context.expert 变量不再路由——按无 expert 处理（程序段形态兼容）；expert 列缺席零键', async () => {
    await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'T1',
      context: { expert: 'legacy-key' },
    })
    await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'T2',
    })
    const r1 = await claim()
    expect(r1.expertKey).toBeUndefined() // context.expert 路由退役（task-loop-expert-carried-tasks Goal #2）
    const r2 = await claimTask(h.verbDeps, {
      projectKey: h.projectKey,
      sessionId: 'sess-2',
      taskRef: { slug: 'alpha', localId: '1.2' },
    })
    expect(r2.expertKey).toBeUndefined()
  })
})

describe('阶段门退役 + 独占守卫 + 幂等重入', () => {
  it('阶段门退役（task-loop-expert-carried-tasks Goal #3）：容器内有未终态实现类旧任务时，依赖边已满足的验证类旧任务仍可被领取', async () => {
    const impl = await addTask(h.verbDeps, {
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
    void impl
    // 实现类任务仍 pending（未终态）——验证类卡不再被门持有：显式 taskRef 指名领取放行
    const r = await claimTask(h.verbDeps, {
      projectKey: h.projectKey,
      sessionId: 'sess-2',
      taskRef: { slug: 'alpha', localId: '1.2' },
    })
    expect(r.task?.localId).toBe('1.2')
    // 盲选同样不再按类型排除验证类（validation 族出局延续退役）：P0 验证类卡在实现类 pending 时盲选即中
    const t2 = await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'V2',
      type: 'validation-code',
      priority: 'P0',
    })
    const r2 = await claimTask(h.verbDeps, {
      projectKey: h.projectKey,
      sessionId: 'sess-3',
      source: { slug: 'alpha' },
    })
    expect(r2.task?.taskId).toBe(t2.taskId)
  })

  it('exclusivityGuard（slug 化键面）：收到 { slug, localId, taskStatus }，抛错即整体拒绝零残留', async () => {
    const t = await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'A',
      type: 'coding-feature',
    })
    let seen: { slug: string; localId: string; taskStatus: string } | undefined
    await claim({
      source: { slug: 'alpha' },
      exclusivityGuard: (target) => {
        seen = target
      },
    })
    expect(seen).toEqual({
      slug: 'alpha',
      localId: t.localId,
      taskStatus: 'pending',
    })

    h.db
      .prepare(`UPDATE task_tasks SET task_status = 'pending' WHERE id = ?`)
      .run(t.taskId)
    await expect(
      claim({
        source: { slug: 'alpha' },
        exclusivityGuard: () => {
          throw new Error('exclusive')
        },
      }),
    ).rejects.toThrow('exclusive')
    expect(
      h.db
        .prepare(`SELECT task_status FROM task_tasks WHERE id = ?`)
        .get(t.taskId),
    ).toMatchObject({ task_status: 'pending' })
  })

  it('幂等重入：in_progress + 本会话 links → reclaimed=true 无状态转移零新转移记录', async () => {
    const t = await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'A',
      type: 'coding-feature',
    })
    const r1 = await claim({ source: { slug: 'alpha' } })
    expect(r1.reclaimed).toBe(false)
    const r2 = await claim({ source: { slug: 'alpha' } })
    expect(r2.reclaimed).toBe(true)
    expect(r2.task?.taskId).toBe(t.taskId)
  })

  it('他会话 in_progress 不可盲选劫持（双 dispatcher 不双派发）', async () => {
    const t = await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'A',
      type: 'coding-feature',
    })
    seedLink(h, t.taskId, 'other-session')
    h.db
      .prepare(`UPDATE task_tasks SET task_status = 'in_progress' WHERE id = ?`)
      .run(t.taskId)
    const r = await claim({ source: { slug: 'alpha' } })
    expect(r.task).toBeNull()
  })

  it('显式 taskRef 指名领取 + adopt 定向接管 interrupted（矩阵新边）', async () => {
    const t = await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'A',
      type: 'coding-feature',
    })
    h.db
      .prepare(`UPDATE task_tasks SET task_status = 'interrupted' WHERE id = ?`)
      .run(t.taskId)
    const r = await claim({ adopt: { slug: 'alpha', localId: t.localId } })
    expect(r.task?.taskStatus).toBe('in_progress')
  })
})

describe('dispatchPrompt 合成（新简报形态）+ digest', () => {
  it('简报 = 元数据表格（TASK_ID/FLAGS/BLOCKERS/CONTEXT）+ 正文段；SOURCE/PHASE_SUMMARY 行退役', async () => {
    const a = await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'A 标题',
      type: 'coding-feature',
      brief: '正文目标',
      priority: 'P1',
      context: { SKIP_EVAL_GATE: '1' },
    })
    const r = await claim({ source: { slug: 'alpha' } })
    const p = r.dispatchPrompt
    expect(p).toContain('| TASK_ID | alpha/1.1 |')
    expect(p).toContain('| FLAGS | P1 |')
    expect(p).not.toContain('| COVERAGE') // 覆盖率阈值退役（v2 三列删除）
    expect(p).toContain('| CONTEXT | SKIP_EVAL_GATE=1 |')
    expect(p).toContain('## 任务目标')
    expect(p).toContain('正文目标')
    expect(p).not.toContain('SOURCE:')
    expect(p).not.toContain('PHASE_SUMMARY:')
    expect(a.taskId).toBeDefined()
    expect(r.digest).toHaveLength(12)
  })

  it('BLOCKERS 行 = 前置快照（领取瞬间取数）', async () => {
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
    void b
    h.db
      .prepare(`UPDATE task_tasks SET task_status = 'completed' WHERE id = ?`)
      .run(a.taskId)
    const c = await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'C',
      type: 'coding-feature',
    })
    void c
    const r = await claim({ source: { slug: 'alpha' } })
    expect(r.dispatchPrompt).toContain('| BLOCKERS |')
  })

  it('重入简报注入 <resume> 段（resolveEvidencePointer 注入面）', async () => {
    await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'A',
      type: 'coding-feature',
    })
    const deps = {
      db: h.db,
      events: h.events,
      resolveEvidencePointer: () => ({
        pointer: 'logs/alpha/1.1/resume.md',
        stale: false,
      }),
    }
    const r = await claimTask(deps, {
      projectKey: h.projectKey,
      sessionId: 's',
      source: { slug: 'alpha' },
    })
    expect(r.dispatchPrompt).toContain('<resume>')
    expect(r.dispatchPrompt).toContain('{task_loop.task_dir}/resume.md')
  })
})
