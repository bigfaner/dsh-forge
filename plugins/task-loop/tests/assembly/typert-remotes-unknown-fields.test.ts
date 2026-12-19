// forgeTasks 读面未知嵌套字段 typed 拒绝（宿主健壮性——官方 gateway src-json codec
// 放行一切 JSON，嵌套未知键静默穿透；本缝在方法入口按声明键集拒绝并列举合法键集）。
import { beforeEach, describe, expect, it } from 'vitest'
import { remoteErrorOf } from '@deepseek-ai/dsh-typert-protocol'
import { Context } from '@deepseek-ai/cordis'
import { createTasksService } from '../../host/domain/tasks/service.js'
import { ForgeTasksRemote } from '../../host/assembly/typert-remotes.js'
import { addTask } from '../../host/domain/tasks/add.js'
import {
  createTasksHarness,
  type TasksHarness,
} from '../domain-tasks/harness.js'

let h: TasksHarness
beforeEach(() => {
  h = createTasksHarness()
})

function remote(): ForgeTasksRemote {
  const svc = createTasksService({
    db: h.db,
    events: h.events,
    resolveWsPath: () => 'Z:\\ws\\domain-tasks',
  })
  return new ForgeTasksRemote(new Context(), {
    tasks: () => svc,
    projects: () => ({
      getProject: async () => ({ wsPath: 'Z:\\ws\\domain-tasks' }),
    }),
  })
}

/** wire 级多余键构造（Object.assign 交并型——绕开字面量多余键编译错，wire 同形） */
function withExtra<T extends object, U extends object>(q: T, extra: U): T & U {
  return Object.assign({}, q, extra)
}

async function codeOf<T>(run: () => Promise<T>): Promise<string> {
  try {
    await run()
  } catch (cause) {
    const failure = remoteErrorOf(cause)
    if (failure === undefined) {
      throw new Error(`期望 typed RemoteError，实得：${String(cause)}`)
    }
    return failure.code
  }
  throw new Error('期望未知字段拒绝，实得成功返回')
}

describe('forgeTasks 读面未知嵌套字段拒绝', () => {
  it('list：根级未知键拒绝；source 嵌套未知键拒绝', async () => {
    const r = remote()
    expect(
      await codeOf(() =>
        r.list(withExtra({ projectId: h.projectKey }, { rogue: 1 })),
      ),
    ).toBe('ERR_FORGE_TASKS_UNKNOWN_FIELD')
    expect(
      await codeOf(() =>
        r.list(
          withExtra({ projectId: h.projectKey }, {
            source: { kind: 'feature', slug: 'alpha', extra: true },
          } as const),
        ),
      ),
    ).toBe('ERR_FORGE_TASKS_UNKNOWN_FIELD')
  })

  it('stats/graph/detail/query/sessionLinks/reviewTimeline/checkpointRead/follow 全读面拒绝', async () => {
    const r = remote()
    expect(
      await codeOf(() =>
        r.stats(withExtra({ projectId: h.projectKey }, { rogue: 1 })),
      ),
    ).toBe('ERR_FORGE_TASKS_UNKNOWN_FIELD')
    expect(
      await codeOf(() =>
        r.graph(
          withExtra({ projectId: h.projectKey }, {
            source: { kind: 'feature', slug: 'alpha', rogue: 1 },
          } as const),
        ),
      ),
    ).toBe('ERR_FORGE_TASKS_UNKNOWN_FIELD')
    expect(
      await codeOf(() =>
        r.detail(
          withExtra({ projectId: h.projectKey, taskId: 't-1' }, { rogue: 1 }),
        ),
      ),
    ).toBe('ERR_FORGE_TASKS_UNKNOWN_FIELD')
    expect(
      await codeOf(() =>
        r.query(
          withExtra(
            {
              projectId: h.projectKey,
              taskRef: { slug: 'alpha', localId: '1' },
            },
            {
              include: Object.assign({ sessions: undefined }, { rogue: true }),
            },
          ),
        ),
      ),
    ).toBe('ERR_FORGE_TASKS_UNKNOWN_FIELD')
    expect(
      await codeOf(() =>
        r.query(
          withExtra(
            { projectId: h.projectKey },
            { taskRef: { slug: 'alpha', localId: '1', rogue: 1 } },
          ),
        ),
      ),
    ).toBe('ERR_FORGE_TASKS_UNKNOWN_FIELD')
    expect(
      await codeOf(() =>
        r.sessionLinks(
          withExtra(
            { projectId: h.projectKey, sessionId: 's-1' },
            { rogue: 1 },
          ),
        ),
      ),
    ).toBe('ERR_FORGE_TASKS_UNKNOWN_FIELD')
    expect(
      await codeOf(() =>
        r.reviewTimeline(
          withExtra({ projectId: h.projectKey, slug: 'alpha' }, { rogue: 1 }),
        ),
      ),
    ).toBe('ERR_FORGE_TASKS_UNKNOWN_FIELD')
    expect(
      await codeOf(() =>
        r.checkpointRead(
          withExtra({ projectId: h.projectKey, slug: 'alpha' }, { rogue: 1 }),
        ),
      ),
    ).toBe('ERR_FORGE_TASKS_UNKNOWN_FIELD')
    await expect(async () => {
      for await (const frame of r.follow(
        withExtra({ projectId: h.projectKey }, { rogue: 1 }),
      )) {
        void frame
      }
    }).rejects.toMatchObject({ code: 'ERR_FORGE_TASKS_UNKNOWN_FIELD' })
  })

  it('合法键集调用不受影响（根级全键 + source 双键通过）', async () => {
    await addTask(h.verbDeps, {
      acceptanceCriteria: ['判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'A',
      type: 'coding-feature',
    })
    const r = remote()
    const cards = await r.list({
      projectId: h.projectKey,
      source: { kind: 'feature', slug: 'alpha' },
      statusFilter: ['pending'],
      search: 'A',
      sort: 'active',
    })
    expect(cards.map((c) => c.title)).toEqual(['A'])
  })
})
