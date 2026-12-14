// forge 事件缝装配锚（plugin-interaction-contract M1——真实 cordis Context，硬要求）：
// 每个新发射/监听缝配一条锚——在真实 Context 上装上真插件或其装配面，断言发射/监听接上了；
// 临时拆掉注入必红（本文件全部锚都经真实 ctx.emit / ctx.serial / ctx.on 走完整分发链，
// 装配行删除 = 监听零命中，锚即红——假 ctx 会把注入语义遮住，bug ef93a72c 判例）。
// 配方逐字借用探针 .forge/probes/cordis-sibling-plugin-event-reach/probe.mjs 的 world()。
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import {
  FORGE_LOOP_STARTED,
  FORGE_SPEC_ANCHOR_QUERY,
  FORGE_SPEC_LIST_QUERY,
  FORGE_TASK_SETTLED,
  FORGE_TASK_SETTLEMENTS_QUERY,
} from '@dsh-forge/lib-api/plugin-events'
import type { LoopStartedPayload } from '@dsh-forge/lib-api/plugin-events'
import type { ScheduleQuestionsDeps } from '../../host/schedule/questions.js'
import type { TaskSnapshot } from '../../host/domain/tasks/types.js'
import type { SpawnWorkerHandle } from '../../host/dispatch-core/spawn.js'
import { assembleTaskLoopServices } from '../../host/assembly/default-assembly.js'
import { assembleTaskLoopToolFamily } from '../../host/assembly/tool-family.js'
import taskLoopPlugin from '../../host/index.js'

// worker spawn 替身（模块级 mock——请求录制 + submit 后 end_turn 终态；spawn 是进程外装配面）
const fakeSpawnState = vi.hoisted(() => ({
  requests: [] as Array<{ label?: string }>,
  submit: undefined as undefined | (() => Promise<unknown>),
}))
vi.mock('../../host/spawn/in-process-driver.js', () => ({
  createInProcessDriverSpawn: () => async (request: { label?: string }) => {
    fakeSpawnState.requests.push(request)
    const result = (async () => {
      await fakeSpawnState.submit?.()
      return { stopReason: 'end_turn' as const, output: 'done' }
    })()
    return { workerSessionId: 'worker-1', result, dispose: async () => {} }
  },
}))

const dirs: string[] = []
afterEach(() => {
  fakeSpawnState.submit = undefined
  fakeSpawnState.requests = []
  for (const dir of dirs.splice(0))
    rmSync(dir, {
      recursive: true,
      force: true,
      maxRetries: 3,
      retryDelay: 200,
    })
})

function tmpHome(): string {
  const dir = mkdtempSync(join(tmpdir(), 'task-loop-seams-'))
  dirs.push(dir)
  return dir
}

const tick = () => new Promise((r) => setTimeout(r, 0))

/** 装 task-loop 装配面到真实 cordis Context 的插件作用域 ctx（mini plugin 捕获作用域） */
async function mountFamilyOnRealContext(): Promise<{
  root: Context
  pluginCtx: unknown
  services: NonNullable<ReturnType<typeof assembleTaskLoopServices>>
  family: ReturnType<typeof assembleTaskLoopToolFamily>
  projectKey: string
  ws: string
}> {
  const root = new Context()
  const ws = tmpHome()
  // tools 缝 provide（真实 ctx 未声明 inject 的属性访问会抛——globalToolNames 探针经 inject 取）
  root.reflect.provide('tools', { register: () => () => {}, schemas: () => [] })
  let pluginCtx: unknown
  await root.plugin({
    name: 'tl-capture',
    inject: ['tools'],
    apply(ctx: unknown) {
      pluginCtx = ctx
    },
  })
  await tick()
  const services = assembleTaskLoopServices({ home: ws, dbFile: ':memory:' })
  if (services === undefined)
    throw new Error('expected task-loop services assembly')
  const family = assembleTaskLoopToolFamily({
    services,
    ctx: pluginCtx as never,
    diag: () => {},
  })
  return {
    root,
    pluginCtx,
    services,
    family,
    projectKey: services.db.projectKeyOf(ws),
    ws,
  }
}

describe('forge/loop-started 发射缝装配锚（真实 Context——tool-family 注入 driver）', () => {
  it('真实循环首轮认领成功：emit 经真实 ctx.emit 到达根监听方，载荷三字段齐（拆掉注入本锚即红）', async () => {
    const { root, services, family, projectKey } =
      await mountFamilyOnRealContext()
    const got: LoopStartedPayload[] = []
    root.on(FORGE_LOOP_STARTED, (payload) => {
      got.push(payload as LoopStartedPayload)
    })
    try {
      // 真实任务域：add（不预领——由循环驱动器自己 claim）
      await services.tasks.addTask({
        acceptanceCriteria: ['验收判据'],
        projectKey,
        slug: 'alpha',
        title: 'T',
        type: 'doc',
      })
      const cards = await services.tasks.listTasks({
        projectKey,
        slug: 'alpha',
      })
      const firstCard = cards.at(0)
      if (firstCard === undefined)
        throw new Error('expected at least one task card listed')
      fakeSpawnState.submit = () =>
        services.tasks.submitTask({
          gate: { test: true },
          projectKey,
          taskRef: { slug: 'alpha', localId: firstCard.localId },
          result: 'success',
          summary: 'done',
        })
      const start = await family.driver.start({
        source: { slug: 'alpha' },
        ownerSessionId: 's-1',
        parent: {},
        projectId: projectKey,
      })
      expect(start).toEqual({ ok: true, loopId: expect.any(String) })
      // 先等派发（spawn 替身被调用——发射点在派发前，先等派发再断发射计数不竞态）
      await vi.waitFor(
        () => {
          expect(fakeSpawnState.requests).toHaveLength(1)
        },
        { timeout: 8000, interval: 10 },
      )
      expect(got).toHaveLength(1)
      expect(got[0]).toEqual({
        projectKey,
        containerSlug: 'alpha',
        sessionId: 's-1',
      })
      await family.driver.stop({ ownerSessionId: 's-1' })
    } finally {
      family.disposeLoop()
      services.dispose()
    }
  }, 20_000)

  it('spec 插件缺席（零监听方）：循环照常成功且不抛错（告知事件丢弃——探针 #2 语义）', async () => {
    const { services, family, projectKey } = await mountFamilyOnRealContext()
    try {
      await services.tasks.addTask({
        acceptanceCriteria: ['验收判据'],
        projectKey,
        slug: 'alpha',
        title: 'T',
        type: 'doc',
      })
      const cards = await services.tasks.listTasks({
        projectKey,
        slug: 'alpha',
      })
      const firstCard = cards.at(0)
      if (firstCard === undefined)
        throw new Error('expected at least one task card listed')
      fakeSpawnState.submit = () =>
        services.tasks.submitTask({
          gate: { test: true },
          projectKey,
          taskRef: { slug: 'alpha', localId: firstCard.localId },
          result: 'success',
          summary: 'done',
        })
      const start = await family.driver.start({
        source: { slug: 'alpha' },
        ownerSessionId: 's-2',
        parent: {},
        projectId: projectKey,
      })
      expect(start).toEqual({ ok: true, loopId: expect.any(String) })
      await vi.waitFor(
        () => {
          expect(fakeSpawnState.requests).toHaveLength(1)
        },
        { timeout: 8000, interval: 10 },
      )
      await family.driver.stop({ ownerSessionId: 's-2' })
    } finally {
      family.disposeLoop()
      services.dispose()
    }
  }, 20_000)
})

describe('forge/task-settled 发射缝装配锚（真实 Context——submit_task 工具 success 结算）', () => {
  /** 种 in_progress 任务（真实 :memory: 域库直插——submit-task.test seedInProgress 同构） */
  function seedInProgress(
    services: NonNullable<ReturnType<typeof assembleTaskLoopServices>>,
    projectKey: string,
    localId: string,
  ): void {
    const now = '2026-01-01T00:00:00.000Z'
    services.db.db
      .prepare(
        `INSERT INTO task_tasks (id, slug, local_id, title, task_type, task_status, brief, ac_json, priority,
           scope_json, context_json, tiers, fix_of_task_id, complexity, project_key, created_at, updated_at)
         VALUES (?, 'alpha', ?, 'T1', 'coding-feature', 'in_progress', NULL, NULL, NULL, NULL, ?, NULL, NULL, 'medium', ?, ?, ?)`,
      )
      .run(`t-alpha-${localId}`, localId, null, projectKey, now, now)
  }

  it('success 结算：emit 经真实 ctx.emit 到达根监听方，载荷 = 定位键 + success', async () => {
    const { root, services, family, projectKey, ws } =
      await mountFamilyOnRealContext()
    const got: unknown[] = []
    root.on(FORGE_TASK_SETTLED, (payload) => {
      got.push(payload)
    })
    try {
      seedInProgress(services, projectKey, '1')
      const submitTask = family.tools.find((t) => t.name === 'submit_task')
      if (submitTask === undefined)
        throw new Error('expected submit_task tool registered')
      const out = (await submitTask.execute(
        {
          slug: 'alpha',
          local_id: '1',
          result: 'success',
          summary: 'done',
          gate: { compile: true, fmt: true, lint: true, test: true },
        },
        {
          agent: { session: { id: 's-1', header: { cwd: ws } } },
        } as never,
      )) as { status: string }
      expect(out.status).toBe('completed')
      expect(got).toEqual([
        {
          projectKey,
          containerSlug: 'alpha',
          taskLocalId: '1',
          result: 'success',
        },
      ])
    } finally {
      family.disposeLoop()
      services.dispose()
    }
  }, 20_000)

  it('blocked 结算：不发射（监听方零命中）', async () => {
    const { root, services, family, projectKey, ws } =
      await mountFamilyOnRealContext()
    const got: unknown[] = []
    root.on(FORGE_TASK_SETTLED, (payload) => {
      got.push(payload)
    })
    try {
      seedInProgress(services, projectKey, '2')
      const blockedSubmitTask = family.tools.find(
        (t) => t.name === 'submit_task',
      )
      if (blockedSubmitTask === undefined)
        throw new Error('expected submit_task tool registered')
      const out = (await blockedSubmitTask.execute(
        {
          slug: 'alpha',
          local_id: '2',
          result: 'blocked',
          blocked: { reason: '缺依赖', kind: 'new-problem' },
        },
        {
          agent: { session: { id: 's-1', header: { cwd: ws } } },
        } as never,
      )) as { status: string }
      expect(out.status).toBe('blocked')
      await tick()
      expect(got).toEqual([])
    } finally {
      family.disposeLoop()
      services.dispose()
    }
  }, 20_000)
})

describe('forge/task-settlements-query 监听缝装配锚（真实 Context——tool-family ctx.on 挂接）', () => {
  it('真实 serial 分发：根侧查询经插件作用域监听返回 AC 结算聚合（拆掉挂接本锚即红）', async () => {
    const { root, pluginCtx, services, family, projectKey } =
      await mountFamilyOnRealContext()
    try {
      const serial = (pluginCtx as { serial?: unknown }).serial as
        | ((event: string, payload: unknown) => Promise<unknown>)
        | undefined
      expect(typeof serial).toBe('function')
      if (serial === undefined)
        throw new Error('expected serial emit face present')
      const aggregate = (await serial(FORGE_TASK_SETTLEMENTS_QUERY, {
        projectKey,
        criteria: ['判据甲', '判据乙'],
      })) as { matches: unknown[]; unmatched: string[] }
      // 无结算行 → 判据全未达成（聚合面真实回查 services.tasks.matchAcSettlements）
      expect(aggregate.unmatched).toEqual(['判据甲', '判据乙'])
      expect(aggregate.matches).toHaveLength(2)
      // 提供方缺席口径：卸载插件（disposeLoop 撤活循环不撤监听——cordis 卸载径）后
      // serial 无监听方返回 undefined（探针 #5 语义；此处只验在场正向）
      expect(projectKey).toBeTruthy()
    } finally {
      family.disposeLoop()
      services.dispose()
      await (root as unknown as { destroy?: () => Promise<void> }).destroy?.()
    }
  }, 20_000)
})

// /forge-schedule 定义工厂捕获（生产装配形态——经 taskLoopPlugin 正式入口驱动后取同一
// specQuestions 闭包，锚定 host/index.ts 装配段注入的两个查询发射闭包）
const scheduleDepsCapture = vi.hoisted(() => ({
  deps: undefined as unknown,
}))
vi.mock('../../host/commands/forge-schedule.js', async (importOriginal) => {
  const mod =
    await importOriginal<
      typeof import('../../host/commands/forge-schedule.js')
    >()
  return {
    ...mod,
    createForgeScheduleDefinition: (deps: unknown) => {
      scheduleDepsCapture.deps = deps
      return mod.createForgeScheduleDefinition(
        deps as Parameters<typeof mod.createForgeScheduleDefinition>[0],
      )
    },
  }
})

describe('forge/spec-list-query / forge/spec-anchor-query 发射缝装配锚（真实 Context——/forge-schedule 问询闭包）', () => {
  type ScheduleQuestions = Pick<
    ScheduleQuestionsDeps,
    'querySpecList' | 'querySpecAnchor'
  >

  /** 全插件真装：inject 服务全 provide + commands 缝注册；从捕获的问询闭包取发射缝 */
  async function mountFullPlugin(): Promise<{
    root: Context
    questions: ScheduleQuestions
    dispose: () => void
  }> {
    const root = new Context()
    const commandsFace = {
      layers: {},
      register(this: unknown) {
        if ((this as { layers?: unknown } | undefined)?.layers === undefined)
          throw new TypeError('receiver lost')
        return () => {}
      },
    }
    root.reflect.provide('tools', {
      register: () => () => {},
      schemas: () => [],
    })
    root.reflect.provide('systemPrompt', { section: () => [] })
    root.reflect.provide('sessionProjections', {
      register: async () => ({
        stateOf: () => ({ chainId: null, slugs: [], done: [], open: false }),
      }),
    })
    root.reflect.provide('commands', commandsFace)
    const home = tmpHome()
    await root.plugin(
      taskLoopPlugin as (
        ctx: Context,
        config?: Parameters<typeof taskLoopPlugin>[1],
      ) => () => void,
      { home, dbFile: ':memory:' },
    )
    await tick()
    const deps = scheduleDepsCapture.deps as {
      specQuestions?: ScheduleQuestions
    }
    if (deps.specQuestions === undefined)
      throw new Error('specQuestions 未注入——/forge-schedule 问询装配缺失')
    return {
      root,
      questions: deps.specQuestions,
      dispose: () => {
        try {
          ;(root as unknown as { destroy?: () => void }).destroy?.()
        } catch {
          // 卸载 fail-soft
        }
      },
    }
  }

  it('specQuestions 闭包经真实 ctx.serial 取数：spec 清单与锚点往返成值（拆掉发射闭包本锚即红）', async () => {
    const { root, questions, dispose } = await mountFullPlugin()
    try {
      // 根侧监听（模拟 spec 插件提供方——真实 serial 分发面）
      root.on(FORGE_SPEC_LIST_QUERY, async () => [
        { slug: 'a', status: 'approved' as const },
      ])
      root.on(FORGE_SPEC_ANCHOR_QUERY, async (input) => ({
        specStatus: 'approved' as const,
        milestone:
          (input as { slug: string }).slug === 'a'
            ? { title: 'M1', seq: 1, roadmapTitle: 'R' }
            : null,
        enteredAt: '2026-01-01T00:00:00.000Z',
      }))
      const rows = (await questions.querySpecList({
        cwd: tmpHome(),
        statusFilter: ['approved'],
      })) as readonly { slug: string; status: string }[]
      expect(rows).toEqual([{ slug: 'a', status: 'approved' }])
      const anchor = (await questions.querySpecAnchor({
        cwd: tmpHome(),
        slug: 'a',
      })) as { milestone: { seq: number; roadmapTitle: string } }
      expect(anchor.milestone).toEqual({
        title: 'M1',
        seq: 1,
        roadmapTitle: 'R',
      })
    } finally {
      dispose()
    }
  }, 20_000)

  it('提供方缺席：闭包按 undefined 降级（serial 无监听方——消费侧 unavailable 口径的数据源）', async () => {
    const { questions, dispose } = await mountFullPlugin()
    try {
      const rows = await questions.querySpecList({
        cwd: tmpHome(),
        statusFilter: ['approved'],
      })
      expect(rows).toBeUndefined()
    } finally {
      dispose()
    }
  }, 20_000)
})

// TaskSnapshot / SpawnWorkerHandle 仅作桩形引用（类型面锚——漂移在类型层可见）
export type __ShapeProbe = { s: TaskSnapshot; h: SpawnWorkerHandle }
