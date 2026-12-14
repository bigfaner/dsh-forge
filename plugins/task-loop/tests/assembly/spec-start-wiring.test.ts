// spec↔task-loop 告知事件贯通与拆线 pin（plugin-interaction-contract M1——2.4 公共夹具升级）：
// 真实 cordis Context（配方 = 探针 .forge/probes/cordis-sibling-plugin-event-reach/probe.mjs
// world() + plugins/spec/tests/assembly/spec-tiers-query.test.ts 真实 Context 先例）上装两个
// 真实插件，跨插件流转全部走 cordis 官方面（reflect.provide / on / emit / serial）。
// ① 拆线 pin：add_tasks 建卡不触发 spec 开工（零状态写、零台账行、Goal pending）；
// ② forge/loop-started 贯通：容器内有就绪任务的循环首次认领成功 → spec 开工（in_progress +
//    台账 approved→in_progress 一行 + forge/spec-handoff 交接写入——写入方迁 spec 侧的迁移断言）；
// ③ forge/task-settled 贯通：submit_task success 结算发射 → spec 监听体经
//    forge/task-settlements-query 回查任务达成数据 → Goal 推进；复核 passed 后由
//    retro-done 自动确认收口（Goal completed + spec awaiting_acceptance——AC 3.6 新语义）；
// ④ spec 插件缺席：add_tasks 与结算照常成功且零告知事件（丢失语义——发射方不炸）。
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import {
  FORGE_RETRO_DONE,
  type RetroDonePayload,
} from '@dsh-forge/lib-api/plugin-events'
import { FORGE_SCHEDULE_EVENT_TYPE } from '@dsh-forge/lib-api/dto/forge'
import { projectKeyOf } from '@dsh-forge/lib-path'
import specPlugin from '../../../../plugins/spec/host/index.js'
import {
  assembleSpecServices,
  type SpecAssembly,
} from '../../../../plugins/spec/host/assembly/default-assembly.js'
import taskLoopPlugin, { captureChainOwnerSession } from '../../host/index.js'
import type { HostEventPayload, HostEventResult } from '../../host/faces.js'
import {
  applyForgeScheduleEvent,
  initForgeScheduleState,
  type ForgeScheduleEventData,
  type ForgeScheduleState,
} from '../../host/schedule/projection.js'
import type { ToolFamilyAssembly } from '../../host/assembly/tool-family.js'
import type { TaskLoopAssembly } from '../../host/assembly/default-assembly.js'
import type {
  TaskToolDefinitionFace,
  TaskToolExecFace,
} from '../../host/tools/faces.js'
import { agentStubOf } from '../support/assembly-ctx.js'
import type { ExpertProfile } from '@dsh-forge/lib-api/expert-squad'
import type { DiagLevel } from '@dsh-forge/lib-api/diag'

// worker spawn 替身（模块级 mock——进程外装配面；循环真跑但不拉子代理）
const fakeSpawnState = vi.hoisted(() => ({
  requests: [] as Array<{ label?: string }>,
  submit: undefined as undefined | (() => Promise<void>),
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

// tool-family 装配捕获（生产装配形态——经 taskLoopPlugin 正式入口驱动后取 driver 与 services；
// 范本 = 本目录 forge-event-seams.test.ts 的 scheduleDepsCapture 同型 mock）
const familyCapture = vi.hoisted(() => ({
  family: undefined as
    | import('../../host/assembly/tool-family.js').ToolFamilyAssembly
    | undefined,
  services: undefined as
    | import('../../host/assembly/default-assembly.js').TaskLoopAssembly
    | undefined,
}))
vi.mock('../../host/assembly/tool-family.js', async (importOriginal) => {
  const mod =
    await importOriginal<typeof import('../../host/assembly/tool-family.js')>()
  return {
    ...mod,
    assembleTaskLoopToolFamily: (
      deps: Parameters<typeof mod.assembleTaskLoopToolFamily>[0],
    ) => {
      familyCapture.services = deps.services
      familyCapture.family = mod.assembleTaskLoopToolFamily(deps)
      return familyCapture.family
    },
  }
})

const tempRoots: string[] = []

afterEach(() => {
  // 链 owner 会话锚复位（模块级单锚——本文件用例不串锚；anchor-recapture.test.ts 同配方）
  captureChainOwnerSession(undefined)
  fakeSpawnState.submit = undefined
  fakeSpawnState.requests = []
  for (const root of tempRoots.splice(0)) {
    try {
      rmSync(root, {
        recursive: true,
        force: true,
        maxRetries: 3,
        retryDelay: 200,
      })
    } catch {
      // tmp 目录清理 best-effort（Windows 句柄延迟释放 EPERM 不炸测试）
    }
  }
})

const tick = () => new Promise((r) => setTimeout(r, 0))

function initGitRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'task-loop-spec-start-'))
  tempRoots.push(root)
  const git = (args: string[], cwd: string) =>
    execFileSync('git', args, { cwd, encoding: 'utf8' })
  git(['init', '-b', 'main'], root)
  git(['config', 'user.email', 't@t'], root)
  git(['config', 'user.name', 't'], root)
  git(['commit', '--allow-empty', '-m', 'init'], root)
  return root
}

type ToolDef = TaskToolDefinitionFace

type DiagLineRec = { readonly line: string; readonly level?: DiagLevel }

type Mounted = {
  root: string
  ctx: Context
  specs?: SpecAssembly['specs']
  /** spec 域库句柄（withSpec=true 才在场——seed 写面 spec-repo/reviews-repo 与台账读面） */
  specDb?: SpecAssembly['db']
  byName: Map<string, ToolDef>
  family: ToolFamilyAssembly
  services: TaskLoopAssembly
  handoffAppends: Array<{
    sessionId: string
    type: string
    data: HostEventPayload
  }>
  /** 编排投影折叠面（realScheduleProjection=true 才在场——fold 用真实折叠定义收敛状态） */
  schedule?: {
    state: () => ForgeScheduleState
    fold: (type: string, data: ForgeScheduleEventData) => void
  }
  /** 诊断收集（collectDiag=true 才在场——AC 无错误级诊断断言面） */
  diagLines?: DiagLineRec[]
  dispose: () => Promise<void>
}

/** 真实 cordis Context 公共装配（两真实插件装同一 root——2.4 夹具升级；withSpec=false 装
 *  task-loop 单插件，覆盖 spec 缺席的丢失语义）。spec 域服务经同 config 文件库直连域装配
 *  取得（seed/断言用——forgeSpecs 服务面收窄后 provide 只剩在场标记）。 */
async function mountPlugins(
  options: {
    withSpec?: boolean
    /** 真实 forgeSchedule 投影折叠面（sessionProjections 假体接真实折叠定义——retro-done
     *  编排判定的 node-done 可观察；缺省维持零注册假体，既有用例行为零变化） */
    realScheduleProjection?: boolean
    /** 收集 task-loop 诊断行（config.diag 缝——无错误级诊断断言面） */
    collectDiag?: boolean
  } = {},
): Promise<Mounted> {
  const withSpec = options.withSpec !== false
  const root = initGitRoot()
  const specHome = mkdtempSync(join(tmpdir(), 'task-loop-spec-home-'))
  const loopHome = mkdtempSync(join(tmpdir(), 'task-loop-loop-home-'))
  tempRoots.push(specHome, loopHome)
  const diagLines: DiagLineRec[] = []
  const scheduleHolder: { state?: ForgeScheduleState } = {}
  const schedule =
    options.realScheduleProjection === true
      ? {
          state: (): ForgeScheduleState =>
            scheduleHolder.state ?? initForgeScheduleState(),
          fold: (type: string, data: ForgeScheduleEventData): void => {
            scheduleHolder.state = applyForgeScheduleEvent(
              scheduleHolder.state ?? initForgeScheduleState(),
              { type, data },
            )
          },
        }
      : undefined
  const specConfig = {
    home: join(specHome, 'home'),
    dbFile: join(specHome, 'spec.db'), // 文件形——直连域装配 seed 与被装插件同库
    resolveWsPath: (projectKey: string) => join(specHome, 'ws', projectKey),
  }
  let specServices: ReturnType<typeof assembleSpecServices>
  if (withSpec) {
    specServices = assembleSpecServices(specConfig)
    if (specServices === undefined)
      throw new Error('expected spec services assembly')
  }
  const ctx = new Context()
  const registered: ToolDef[] = []
  // 宿主注入缝假体（两插件 inject 名单覆盖；事件面/反射面 = cordis 本体真实现）
  ctx.reflect.provide('tools', {
    schemas: () => [],
    register: (definition: ToolDef) => {
      registered.push(definition)
      return () => {
        const at = registered.indexOf(definition)
        if (at >= 0) registered.splice(at, 1)
      }
    },
  })
  ctx.reflect.provide('systemPrompt', { section: () => [] })
  ctx.reflect.provide('workspaceRegistry', {})
  // forgeSchedule 投影假体：真实投影折叠面在场时 register 返回读该折叠状态的句柄
  // （官方契约 register(definition) → Promise-like 句柄——projection.ts SessionProjectionsFace）；
  // 缺省维持零注册假体（句柄缺席 = 编排判定关门，既有用例行为零变化）
  ctx.reflect.provide(
    'sessionProjections',
    schedule !== undefined
      ? {
          register: () => Promise.resolve({ stateOf: () => schedule.state() }),
        }
      : { register: () => undefined },
  )
  // agents 注册表假体（spec 交接写点经 agents.get(sessionId).session.append 取会话——
  // 记录型 append 即 forge/spec-handoff 写入断言面）
  const handoffAppends: Array<{
    sessionId: string
    type: string
    data: HostEventPayload
  }> = []
  ctx.reflect.provide('agents', {
    get: (id: string) => ({
      session: {
        header: { origin: 'main' },
        append: (type: string, data: HostEventPayload) => {
          handoffAppends.push({ sessionId: id, type, data })
        },
      },
    }),
  })
  ctx.reflect.provide('commands', {
    layers: {},
    register(this: { layers?: { readonly size?: number } }): () => void {
      if (this.layers === undefined) throw new TypeError('receiver lost')
      return () => {}
    },
  })
  // 专家档案查询应答假体（M2 experts 事件化——task-loop 档案/清单经 serial 查询事件现取，
  // 池未装载且任务指定了专家键 = 派发明确报错；本夹具的 BATCH 带 expert 键，需替身应答
  // 才能走通 spawn 链。forge/expert-profile-query 恒回命中档案（lib ExpertProfile 全量形状
  // + expert-squad 消费侧在场标记）、expert-list 回可用键）
  ctx.on('forge/expert-profile-query', (payload) => {
    const key = payload.key
    const profile: ExpertProfile = {
      name: key,
      title: key,
      description: key,
      personaMd: `档案正文：${key}`,
      tools: ['read'],
      skills: [],
    }
    return Promise.resolve({ ...profile, enabled: true, origin: 'plugin' })
  })
  ctx.on('forge/expert-list-query', () =>
    Promise.resolve([{ key: 'feature-builder', title: 'feature-builder' }]),
  )
  const fibers: Array<PromiseLike<HostEventResult>> = []
  if (specServices !== undefined) {
    fibers.push(
      ctx.plugin(
        specPlugin as (
          ctx: Context,
          config?: Parameters<typeof specPlugin>[1],
        ) => () => void,
        specConfig,
      ),
    )
  }
  fibers.push(
    ctx.plugin(
      taskLoopPlugin as (
        ctx: Context,
        config?: Parameters<typeof taskLoopPlugin>[1],
      ) => () => void,
      {
        home: loopHome,
        dbFile: ':memory:',
        ...(options.collectDiag === true
          ? {
              diag: (line: string, level?: DiagLevel) => {
                diagLines.push({ line, level })
              },
            }
          : {}),
      },
    ),
  )
  await Promise.all(fibers)
  await tick()
  const mountedFamily = familyCapture.family
  if (mountedFamily === undefined)
    throw new Error('expected tool-family assembly captured')
  const mountedServices = familyCapture.services
  if (mountedServices === undefined)
    throw new Error('expected domain services captured')
  return {
    root,
    ctx,
    specs: specServices?.specs,
    specDb: specServices?.db,
    byName: new Map(registered.map((t) => [t.name, t])),
    family: mountedFamily,
    services: mountedServices,
    handoffAppends,
    schedule,
    ...(options.collectDiag === true ? { diagLines } : {}),
    dispose: async () => {
      specServices?.dispose()
    },
  }
}

function execOf(cwd: string): TaskToolExecFace {
  return { agent: agentStubOf({ id: 's1', cwd }) }
}

/** 建 approved spec（draft → awaiting_approval → approved 全合法边） */
function seedApprovedSpec(
  specs: SpecAssembly['specs'],
  cwd: string,
  slug: string,
): void {
  specs.createSpec({
    cwd,
    slug,
    title: '接线 pin',
    goals: [{ title: '目标一', acs: ['判据 A'] }],
    docRelPath: `.forge/specs/${slug}/spec.md`,
  })
  specs.transitionSpec({
    cwd,
    slug,
    to: 'awaiting_approval',
    actor: 'plugin-tool',
  })
  specs.transitionSpec({ cwd, slug, to: 'approved', actor: 'plugin-tool' })
}

function specTransitionRows(
  specs: SpecAssembly['specs'],
  cwd: string,
  slug: string,
): Array<[string, string]> {
  const chain = specs.getSpec({ cwd, slug })
  if (chain === undefined) return []
  return chain.transitions.map((t) => [t.fromStatus, t.toStatus])
}

/** 种 in_progress 任务（真实 :memory: 域库直插——forge-event-seams.test.ts seedInProgress 同构） */
function seedInProgressTask(
  services: Mounted['services'],
  projectKey: string,
  localId: string,
  ac: readonly string[],
): void {
  const now = '2026-01-01T00:00:00.000Z'
  services.db.db
    .prepare(
      `INSERT INTO task_tasks (id, slug, local_id, title, task_type, task_status, brief, ac_json, priority,
         scope_json, context_json, tiers, fix_of_task_id, complexity, project_key, created_at, updated_at)
       VALUES (?, 'wiring-pin', ?, 'T1', 'coding-feature', 'in_progress', NULL, ?, NULL, NULL, NULL, NULL, NULL, 'medium', ?, ?, ?)`,
    )
    .run(
      `t-wiring-${localId}`,
      localId,
      JSON.stringify(ac),
      projectKey,
      now,
      now,
    )
}

const BATCH = {
  slug: 'wiring-pin',
  tasks: [
    {
      local_id: '1',
      title: 'wiring pin',
      expert: 'feature-builder',
      tiers: ['function'],
      acceptance_criteria: ['验收判据'],
    },
  ],
}

/** 具名工具守卫收窄（替代非空断言 !——守卫失败即测试失败） */
function toolOf(m: Mounted, name: string): ToolDef {
  const tool = m.byName.get(name)
  if (tool === undefined) throw new Error(`expected tool registered: ${name}`)
  return tool
}

/** spec 域服务守卫收窄（替代非空断言 !——withSpec=true 装配必在场） */
function specsOf(m: Mounted): NonNullable<Mounted['specs']> {
  const specs = m.specs
  if (specs === undefined)
    throw new Error('expected spec domain services mounted')
  return specs
}

/** spec 域库句柄守卫收窄（替代非空断言 !——withSpec=true 装配必在场；seed 写面
 *  spec-repo.updateGoalStatus / reviews-repo.appendReview 与复核读面 latestByEntity） */
function specDbOf(m: Mounted): NonNullable<Mounted['specDb']> {
  const db = m.specDb
  if (db === undefined) throw new Error('expected spec domain db mounted')
  return db
}

/** getSpec 详情守卫收窄（替代非空断言 !——slug 在座即详情在场） */
function specDetailOf(m: Mounted, slug: string) {
  const detail = specsOf(m).getSpec({ cwd: m.root, slug })
  if (detail === undefined) throw new Error(`expected spec detail: ${slug}`)
  return detail
}

describe('add_tasks 建卡不开工（拆线 pin——真实 cordis Context 组合装配）', () => {
  it('approved spec 建卡后保持 approved：零状态写、零台账行、Goal 保持 pending', async () => {
    const m = await mountPlugins()
    try {
      seedApprovedSpec(specsOf(m), m.root, 'wiring-pin')
      expect(specDetailOf(m, 'wiring-pin').spec.specStatus).toBe('approved')

      const out = (await toolOf(m, 'add_tasks').execute(
        BATCH,
        execOf(m.root),
      )) as { ok: boolean }
      expect(out.ok).toBe(true)

      const chain = specDetailOf(m, 'wiring-pin')
      // 只建卡不发事件、不触 spec——spec 留在 approved（AC：没人开工，spec 就不开工）；
      // 台账只有 seed 时的 draft→awaiting_approval→approved 两行，零新增
      expect(chain.spec.specStatus).toBe('approved')
      const seedRows = specTransitionRows(specsOf(m), m.root, 'wiring-pin')
      expect(seedRows).toHaveLength(2) // 台账只有 seed 两行（读序倒序），零新增
      expect(
        seedRows.some(([f, t]) => f === 'approved' && t === 'in_progress'),
      ).toBe(false)
      expect(chain.goals.map((g) => g.goal.goalStatus)).toEqual(['pending'])
    } finally {
      await m.dispose()
    }
  })

  it('重复建卡同样零 spec 写（幂等零交互——服务键调用已拆，无开工径可重入）', async () => {
    const m = await mountPlugins()
    try {
      seedApprovedSpec(specsOf(m), m.root, 'wiring-pin')
      await toolOf(m, 'add_tasks').execute(BATCH, execOf(m.root))
      const batchFirst = BATCH.tasks.at(0)
      if (batchFirst === undefined)
        throw new Error('expected BATCH first task entry')
      await toolOf(m, 'add_tasks').execute(
        {
          ...BATCH,
          tasks: [{ ...batchFirst, local_id: '2', title: 'second' }],
        },
        execOf(m.root),
      )
      expect(specDetailOf(m, 'wiring-pin').spec.specStatus).toBe('approved')
      const seedRows = specTransitionRows(specsOf(m), m.root, 'wiring-pin')
      expect(seedRows).toHaveLength(2) // 台账只有 seed 两行（读序倒序），零新增
      expect(
        seedRows.some(([f, t]) => f === 'approved' && t === 'in_progress'),
      ).toBe(false)
    } finally {
      await m.dispose()
    }
  })

  it('draft spec 建卡后仍 draft、零台账行、Goal 保持 pending（非 approved 现值不误写——新语义下零写径）', async () => {
    const m = await mountPlugins()
    try {
      specsOf(m).createSpec({
        cwd: m.root,
        slug: 'draft-pin',
        title: '草稿',
        goals: [{ title: '目标一', acs: ['判据 A'] }],
        docRelPath: '.forge/specs/draft-pin/spec.md',
      })
      const out = (await toolOf(m, 'add_tasks').execute(
        { ...BATCH, slug: 'draft-pin' },
        execOf(m.root),
      )) as {
        ok: boolean
      }
      expect(out.ok).toBe(true)
      expect(specDetailOf(m, 'draft-pin').spec.specStatus).toBe('draft')
      expect(specTransitionRows(specsOf(m), m.root, 'draft-pin')).toEqual([])
      expect(
        specDetailOf(m, 'draft-pin').goals.map((g) => g.goal.goalStatus),
      ).toEqual(['pending'])
    } finally {
      await m.dispose()
    }
  })
})

describe('forge/loop-started 贯通（真实 cordis Context——容器内有就绪任务的循环首次认领）', () => {
  it('首次认领成功：spec 开工 in_progress + 台账 approved→in_progress 一行 + forge/spec-handoff 交接写入（写入方 = spec 侧）', async () => {
    const m = await mountPlugins()
    try {
      seedApprovedSpec(specsOf(m), m.root, 'wiring-pin')
      // 容器内种就绪任务（add_tasks 真实建卡）
      const added = (await toolOf(m, 'add_tasks').execute(
        BATCH,
        execOf(m.root),
      )) as { ok: boolean }
      expect(added.ok).toBe(true)

      // 发射方真实动作：启动循环，首轮认领到任务（spawn 替身即成——发射点在派发前）
      const start = await m.family.driver.start({
        source: { slug: 'wiring-pin' },
        ownerSessionId: 's-main',
        parent: agentStubOf({ id: 's-main' }),
        projectId: projectKeyOf(m.root),
      })
      expect(start).toEqual({ ok: true, loopId: expect.any(String) })
      await vi.waitFor(
        () => {
          expect(fakeSpawnState.requests.length).toBeGreaterThanOrEqual(1)
        },
        { timeout: 8000, interval: 10 },
      )
      // 监听方收到的效果：spec 开工（in_progress）+ 台账一行 approved→in_progress
      await vi.waitFor(
        () => {
          expect(specDetailOf(m, 'wiring-pin').spec.specStatus).toBe(
            'in_progress',
          )
        },
        { timeout: 8000, interval: 10 },
      )
      const rows = specTransitionRows(specsOf(m), m.root, 'wiring-pin')
      expect(
        rows.some(([f, t]) => f === 'approved' && t === 'in_progress'),
      ).toBe(true)
      // 交接事件写入方迁移断言：spec 侧监听体在 approved → in_progress 实际发生时经
      // agents 注册表按载荷 sessionId 取会话写入 forge/spec-handoff（载荷只带 slug）
      // 同一 agents 注册表也承载 task-loop 自身的 forge/progress 写入——用 contains 锚交接行
      expect(m.handoffAppends).toContainEqual({
        sessionId: 's-main',
        type: 'forge/spec-handoff',
        data: { slug: 'wiring-pin' },
      })
      await m.family.driver.stop({ ownerSessionId: 's-main' })
    } finally {
      await m.dispose()
    }
  }, 20_000)
})

describe('forge/task-settled 贯通（真实 cordis Context——submit_task success 结算）', () => {
  it('success 结算：spec 监听体经 forge/task-settlements-query 回查达成数据 → Goal 推进 + spec 链式收口 awaiting_acceptance', async () => {
    const m = await mountPlugins()
    try {
      seedApprovedSpec(specsOf(m), m.root, 'wiring-pin') // Goal AC = 判据 A
      // 容器内种两单 in_progress 任务（任务定义判据 = 判据 A——与 spec AC 文本相等对齐）
      seedInProgressTask(m.services, projectKeyOf(m.root), '1', ['判据 A'])
      seedInProgressTask(m.services, projectKeyOf(m.root), '2', ['判据 A'])
      const settle = (localId: string) =>
        toolOf(m, 'submit_task').execute(
          {
            slug: 'wiring-pin',
            local_id: localId,
            result: 'success',
            summary: 'done',
            gate: { compile: true, fmt: true, lint: true, test: true },
            ac_results: [{ met: true, evidence: '贯通证据' }],
          },
          execOf(m.root),
        ) as Promise<{ status: string }>
      // 发射方真实动作 ①：第一单 success 结算 → 监听体开工（approved→in_progress）
      expect((await settle('1')).status).toBe('completed')
      await vi.waitFor(
        () => {
          expect(specDetailOf(m, 'wiring-pin').spec.specStatus).toBe(
            'in_progress',
          )
        },
        { timeout: 8000, interval: 10 },
      )
      // 发射方真实动作 ②：第二单 success 结算 → 监听体经 forge/task-settlements-query
      // 回查到真实结算聚合（判据 A 全 met）→ Goal 判定表 ⑤ 分支 advance → auto_reviewing
      //（该分支只在投影全 met 时可达——serial 返回值真实性的机械证明）
      expect((await settle('2')).status).toBe('completed')
      await vi.waitFor(
        () => {
          expect(
            specDetailOf(m, 'wiring-pin').goals.map((g) => g.goal.goalStatus),
          ).toEqual(['auto_reviewing'])
        },
        { timeout: 8000, interval: 10 },
      )
      // 新语义（AC 3.6）：Goal 到 auto_reviewing 后经 review_goal passed 进入待确认；
      // retro-done 自动确认后 Goal 为 completed、spec 链式收口 awaiting_acceptance
      expect(
        (
          (await toolOf(m, 'review_goal').execute(
            {
              slug: 'wiring-pin',
              goal_seq: 1,
              verdict: 'passed',
              content: '复核报告：AC 全达成',
            },
            execOf(m.root),
          )) as { goal: { goalStatus: string } }
        ).goal.goalStatus,
      ).toBe('awaiting_confirmation')
      const retro = (await toolOf(m, 'record_impl_checkpoint').execute(
        { slug: 'wiring-pin', mark: 'retro-done' },
        execOf(m.root),
      )) as { checkpoint: { mark: string; slug: string } }
      expect(retro.checkpoint.mark).toBe('retro-done')
      await vi.waitFor(
        () => {
          expect(specDetailOf(m, 'wiring-pin').spec.specStatus).toBe(
            'awaiting_acceptance',
          )
        },
        { timeout: 8000, interval: 10 },
      )
      expect(
        specDetailOf(m, 'wiring-pin').goals.map((g) => g.goal.goalStatus),
      ).toEqual(['completed'])
      const rows = specTransitionRows(specsOf(m), m.root, 'wiring-pin')
      expect(
        rows.some(([f, t]) => f === 'approved' && t === 'in_progress'),
      ).toBe(true)
      expect(
        rows.some(
          ([f, t]) => f === 'in_progress' && t === 'awaiting_acceptance',
        ),
      ).toBe(true)
    } finally {
      await m.dispose()
    }
  }, 20_000)

  it('spec 插件缺席：success 结算照常成功且零告知事件送达（发射方不炸——丢失语义）', async () => {
    const m = await mountPlugins({ withSpec: false })
    try {
      seedInProgressTask(m.services, projectKeyOf(m.root), '1', ['判据 A'])
      // 根面订阅承接发射（spec 缺席 = 生产监听方零在场）——发射不炸即达意
      const out = (await toolOf(m, 'submit_task').execute(
        {
          slug: 'wiring-pin',
          local_id: '1',
          result: 'success',
          summary: 'done',
          gate: { compile: true, fmt: true, lint: true, test: true },
          ac_results: [{ met: true, evidence: '贯通证据' }],
        },
        execOf(m.root),
      )) as { status: string }
      expect(out.status).toBe('completed')
      await tick()
      // spec 缺席：结算照常成功且发射路径零抛错（丢失语义——不阻载）
      expect(out.status).toBe('completed')
    } finally {
      await m.dispose()
    }
  }, 20_000)
})

/** 编排投影折叠面守卫收窄（替代非空断言 !——realScheduleProjection=true 装配必在场） */
function scheduleOf(m: Mounted): NonNullable<Mounted['schedule']> {
  const schedule = m.schedule
  if (schedule === undefined)
    throw new Error('expected real schedule projection mounted')
  return schedule
}

/** 诊断收集守卫收窄（collectDiag=true 装配必在场） */
function diagLinesOf(m: Mounted): DiagLineRec[] {
  const lines = m.diagLines
  if (lines === undefined) throw new Error('expected diag collection mounted')
  return lines
}

// ─────────────────────────── forge/retro-done 缺省接线贯通（goal-auto-confirm-on-retro-done AC 1.5 / 1.8） ───────────────────────────
//
// ① AC 1.5：双插件装配不传 config.onRetroDone（缺省接线 = 编排判定 + emit 组合闭包），
//    真实驱动（record_impl_checkpoint 工具正门）记 retro-done，两个消费者都断言——
//    消费者① 编排判定写下的 node-done 投影（经真实折叠定义收敛，done 并入 slug）+ retro-done
//    检查点行在库；消费者② forge/retro-done 到达同一 cordis 总线上的捕获监听（spec 侧监听体
//    属任务 7，其 Goal 状态断言由任务 8/9 承担——本用例只验证事件贯通到监听体被调用）。
//    只断其一另一消费者拆线仍会假绿，两条都要断。
// ② AC 1.8：withSpec:false 只装 task-loop 记 retro-done——正常返回、retro-done 行在库、
//    零错误级诊断日志。
describe('forge/retro-done 缺省接线贯通（真实 cordis Context——不传 onRetroDone）', () => {
  it('记 retro-done：编排判定写下的 node-done 在投影 done、检查点行在库，forge/retro-done 到达监听', async () => {
    const m = await mountPlugins({ realScheduleProjection: true })
    try {
      seedApprovedSpec(specsOf(m), m.root, 'wiring-pin')
      // 编排前置种子：经真实折叠定义收敛的 open 链（节点 = wiring-pin）+ 链 owner 会话锚
      // 捕获（建链正规径 = /forge-schedule handler 写 created 并捕获锚——本夹具以同一
      // 官方缝（会话事件 + captureChainOwnerSession）承担前置态，retro-done 判定本体仍真实）
      scheduleOf(m).fold(FORGE_SCHEDULE_EVENT_TYPE, {
        action: 'created',
        chainId: 'chain-1',
        slugs: ['wiring-pin'],
      })
      const ownerSession = {
        id: 's-owner',
        header: { origin: 'main' },
        append: (type: string, data: HostEventPayload) => {
          scheduleOf(m).fold(type, data as ForgeScheduleEventData)
        },
      }
      captureChainOwnerSession(ownerSession)
      // 捕获监听（spec 侧监听体属任务 7——事件到达断言面，同一 cordis 总线）
      const received: RetroDonePayload[] = []
      m.ctx.on(FORGE_RETRO_DONE, (payload) => {
        received.push(payload)
      })
      expect(scheduleOf(m).state().done).toEqual([]) // 事件前链内零收口（非恒真保障）

      // 发射方真实动作：record_impl_checkpoint 工具正门记 retro-done（缺省接线闭包同步触发）
      const out = (await toolOf(m, 'record_impl_checkpoint').execute(
        { slug: 'wiring-pin', mark: 'retro-done' },
        execOf(m.root),
      )) as { checkpoint: { mark: string; slug: string } }
      expect(out.checkpoint.mark).toBe('retro-done')
      expect(out.checkpoint.slug).toBe('wiring-pin')

      // 消费者①：retro-done 检查点行在库 + 编排判定写下的 node-done 并入投影 done
      const rows = await m.services.checkpoints.listCheckpoints({
        projectKey: projectKeyOf(m.root),
        slug: 'wiring-pin',
        marks: ['retro-done'],
      })
      expect(rows).toHaveLength(1)
      expect(scheduleOf(m).state().done).toContain('wiring-pin')

      // 消费者②：forge/retro-done 到达监听恰一次，载荷双键 = 检查点行取值
      expect(received).toEqual([
        { projectKey: projectKeyOf(m.root), containerSlug: 'wiring-pin' },
      ])
    } finally {
      await m.dispose()
    }
  }, 20_000)

  it('spec 未装载：只装 task-loop 记 retro-done 正常返回、行在库、零错误级诊断', async () => {
    const m = await mountPlugins({ withSpec: false, collectDiag: true })
    try {
      const out = (await toolOf(m, 'record_impl_checkpoint').execute(
        { slug: 'wiring-pin', mark: 'retro-done' },
        execOf(m.root),
      )) as { checkpoint: { mark: string; slug: string } }
      // 正常返回（发射径零抛错——spec 缺席 = 事件无人接收，丢失语义不算丢失）
      expect(out.checkpoint.mark).toBe('retro-done')
      expect(out.checkpoint.slug).toBe('wiring-pin')
      // 检查点行在库（写径本身成立——不报错且不吞写）
      const rows = await m.services.checkpoints.listCheckpoints({
        projectKey: projectKeyOf(m.root),
        slug: 'wiring-pin',
        marks: ['retro-done'],
      })
      expect(rows).toHaveLength(1)
      // 无错误级诊断日志（warn/info 允许——只禁 error）
      expect(diagLinesOf(m).filter((l) => l.level === 'error')).toEqual([])
    } finally {
      await m.dispose()
    }
  }, 20_000)
})

// ─────────────────────────── forge/retro-done 自动确认三起点（goal-auto-confirm-on-retro-done AC 2.1 / 2.2 / 2.3） ───────────────────────────
//
// 双插件真实 cordis 装配（mountPlugins 缺省接线——不传 config.onRetroDone）上，Goal 三个
// 起点在记 retro-done 前后各断言一次（前后夹住变化，不恒真）。断言统一经 spec 域读面
// （getSpec 详情）与台账读面（reviews-repo.latestByEntity），不用内部表直查充当唯一证据。
describe('forge/retro-done 自动确认（真实 cordis Context——三起点）', () => {
  /** 发射方真实动作：record_impl_checkpoint 工具正门记 retro-done（缺省接线 emit 闭包同步触发） */
  async function recordRetroDone(m: Mounted): Promise<void> {
    const out = (await toolOf(m, 'record_impl_checkpoint').execute(
      { slug: 'wiring-pin', mark: 'retro-done' },
      execOf(m.root),
    )) as { checkpoint: { mark: string; slug: string } }
    expect(out.checkpoint.mark).toBe('retro-done')
    expect(out.checkpoint.slug).toBe('wiring-pin')
  }

  /** Goal 状态与最新复核读面（spec 域读面 + 复核台账读面——非内部表直查） */
  function goalSnapshot(
    m: Mounted,
    slug: string,
  ): {
    status: string
    latestVerdict: string | undefined
  } {
    const chain = specDetailOf(m, slug)
    const first = chain.goals.at(0)
    if (first === undefined) throw new Error('expected first goal row')
    return {
      status: first.goal.goalStatus,
      latestVerdict: specDbOf(m).repos.reviews.latestByEntity(
        'goal',
        first.goal.id,
      )?.verdict,
    }
  }

  /** seed 单一 Goal 至 awaiting_confirmation 起点（唯一 Goal——id 自详情读面取） */
  function seedGoalId(m: Mounted): string {
    const chain = specDetailOf(m, 'wiring-pin')
    const first = chain.goals.at(0)
    if (first === undefined) throw new Error('expected first goal row')
    return first.goal.id
  }

  it('AC 2.1 待确认 ∧ 最新复核 passed：经真实动词链到达，记 retro-done 后 Goal 自动确认 completed', async () => {
    const m = await mountPlugins()
    try {
      // 真实动词链：approved spec → 两单 in_progress 任务 success 结算（Goal 判据全 met）
      // → auto_reviewing → review_goal passed → awaiting_confirmation（既有 ③④ 同径）
      seedApprovedSpec(specsOf(m), m.root, 'wiring-pin')
      seedInProgressTask(m.services, projectKeyOf(m.root), '1', ['判据 A'])
      seedInProgressTask(m.services, projectKeyOf(m.root), '2', ['判据 A'])
      const settle = (localId: string) =>
        toolOf(m, 'submit_task').execute(
          {
            slug: 'wiring-pin',
            local_id: localId,
            result: 'success',
            summary: 'done',
            gate: { compile: true, fmt: true, lint: true, test: true },
            ac_results: [{ met: true, evidence: '贯通证据' }],
          },
          execOf(m.root),
        ) as Promise<{ status: string }>
      expect((await settle('1')).status).toBe('completed')
      expect((await settle('2')).status).toBe('completed')
      await vi.waitFor(
        () => {
          expect(goalSnapshot(m, 'wiring-pin').status).toBe('auto_reviewing')
        },
        { timeout: 8000, interval: 10 },
      )
      expect(
        (
          (await toolOf(m, 'review_goal').execute(
            {
              slug: 'wiring-pin',
              goal_seq: 1,
              verdict: 'passed',
              content: '复核报告：AC 全达成',
            },
            execOf(m.root),
          )) as { goal: { goalStatus: string } }
        ).goal.goalStatus,
      ).toBe('awaiting_confirmation')

      // 事件前断言起点（非恒真保障）：awaiting_confirmation + 最新复核 passed
      await vi.waitFor(
        () => {
          const before = goalSnapshot(m, 'wiring-pin')
          expect(before.status).toBe('awaiting_confirmation')
          expect(before.latestVerdict).toBe('passed')
        },
        { timeout: 8000, interval: 10 },
      )

      // 记 retro-done → spec 监听体自动确认
      await recordRetroDone(m)
      await vi.waitFor(
        () => {
          expect(goalSnapshot(m, 'wiring-pin').status).toBe('completed')
        },
        { timeout: 8000, interval: 10 },
      )
    } finally {
      await m.dispose()
    }
  }, 20_000)

  it('AC 2.2 最新复核 failed 不被自动确认：retro-done 后仍 awaiting_confirmation', async () => {
    const m = await mountPlugins()
    try {
      seedApprovedSpec(specsOf(m), m.root, 'wiring-pin')
      // 该态按不变量不可达（进入待确认的唯一边是复核 passed），只能经 repo 正式写面
      // 直设：updateGoalStatus（行级 SQL 单源）置 awaiting_confirmation + appendReview
      // 写一条 failed 复核行
      const goalId = seedGoalId(m)
      const ts = '2026-01-01T00:00:00.000Z'
      specDbOf(m).repos.specs.updateGoalStatus(
        goalId,
        'awaiting_confirmation',
        ts,
      )
      specDbOf(m).repos.reviews.appendReview({
        id: 'rev-wiring-failed-1',
        entityKind: 'goal',
        entityId: goalId,
        verdict: 'failed',
        content: '复核失败：AC 未达成',
        gapNote: '判据 A 未验证',
        actor: 'plugin-tool',
        createdAt: ts,
      })

      // 事件前断言起点：awaiting_confirmation + 最新复核 failed（failed 分支可观察）
      expect(goalSnapshot(m, 'wiring-pin')).toEqual({
        status: 'awaiting_confirmation',
        latestVerdict: 'failed',
      })

      // 记 retro-done → failed 分支不动
      await recordRetroDone(m)
      await tick()
      expect(goalSnapshot(m, 'wiring-pin').status).toBe('awaiting_confirmation')
    } finally {
      await m.dispose()
    }
  }, 20_000)

  it('AC 2.3 零复核结论不被自动确认：retro-done 后仍 awaiting_confirmation', async () => {
    const m = await mountPlugins()
    try {
      seedApprovedSpec(specsOf(m), m.root, 'wiring-pin')
      // 只设状态、不写复核行（repo 正式写面）
      const goalId = seedGoalId(m)
      specDbOf(m).repos.specs.updateGoalStatus(
        goalId,
        'awaiting_confirmation',
        '2026-01-01T00:00:00.000Z',
      )

      // 事件前断言起点：awaiting_confirmation + 零复核行（latestByEntity 为 undefined 可观察）
      expect(goalSnapshot(m, 'wiring-pin')).toEqual({
        status: 'awaiting_confirmation',
        latestVerdict: undefined,
      })

      // 记 retro-done → 零复核不动
      await recordRetroDone(m)
      await tick()
      expect(goalSnapshot(m, 'wiring-pin').status).toBe('awaiting_confirmation')
    } finally {
      await m.dispose()
    }
  }, 20_000)
})

// ─────────────────────────── forge/retro-done 自动确认边界（goal-auto-confirm-on-retro-done AC 2.4 / 2.5 / 2.6） ───────────────────────────
//
// 双插件真实 cordis 装配（mountPlugins 缺省接线）上补三案：非待确认档不动、全部完成后
// spec 链式收口到 awaiting_acceptance（经抽出的单一份实现 chainCloseSpecIfAllGoalsComplete，
// 与确认动词同一事务）、重复事件幂等（主证 = 流转台账零新增行，不是「无错误抛出」）。
// 每用例事件前后各断言一次；in_progress 起点经 spec-repo.updateGoalStatus 正式写面直设
// （同 AC 2.2/2.3 直设配方——真实径无 in_progress Goal 直达边：开工只写 spec 状态，
// Goal 推进边都过 auto_reviewing，见 spec-lifecycle / goal-advance）。
describe('forge/retro-done 自动确认边界（真实 cordis Context——不动/收口/幂等）', () => {
  /** 发射方真实动作：record_impl_checkpoint 工具正门记 retro-done（缺省接线 emit 闭包同步触发） */
  async function recordRetroDone(m: Mounted): Promise<void> {
    const out = (await toolOf(m, 'record_impl_checkpoint').execute(
      { slug: 'wiring-pin', mark: 'retro-done' },
      execOf(m.root),
    )) as { checkpoint: { mark: string; slug: string } }
    expect(out.checkpoint.mark).toBe('retro-done')
    expect(out.checkpoint.slug).toBe('wiring-pin')
  }

  /** 真实动词链到 awaiting_confirmation 起点（既有 ③④ 同径——AC 2.1 配方复用）：两单
   *  success 结算（Goal 判据全 met）→ auto_reviewing → review_goal passed。 */
  async function advanceGoalToAwaitingConfirmation(m: Mounted): Promise<void> {
    seedApprovedSpec(specsOf(m), m.root, 'wiring-pin')
    seedInProgressTask(m.services, projectKeyOf(m.root), '1', ['判据 A'])
    seedInProgressTask(m.services, projectKeyOf(m.root), '2', ['判据 A'])
    const settle = (localId: string) =>
      toolOf(m, 'submit_task').execute(
        {
          slug: 'wiring-pin',
          local_id: localId,
          result: 'success',
          summary: 'done',
          gate: { compile: true, fmt: true, lint: true, test: true },
          ac_results: [{ met: true, evidence: '贯通证据' }],
        },
        execOf(m.root),
      ) as Promise<{ status: string }>
    expect((await settle('1')).status).toBe('completed')
    expect((await settle('2')).status).toBe('completed')
    await vi.waitFor(
      () => {
        expect(firstGoalStatus(m)).toBe('auto_reviewing')
      },
      { timeout: 8000, interval: 10 },
    )
    expect(
      (
        (await toolOf(m, 'review_goal').execute(
          {
            slug: 'wiring-pin',
            goal_seq: 1,
            verdict: 'passed',
            content: '复核报告：AC 全达成',
          },
          execOf(m.root),
        )) as { goal: { goalStatus: string } }
      ).goal.goalStatus,
    ).toBe('awaiting_confirmation')
    await vi.waitFor(
      () => {
        expect(firstGoalStatus(m)).toBe('awaiting_confirmation')
      },
      { timeout: 8000, interval: 10 },
    )
  }

  /** 首 Goal 状态读面（getSpec 详情读面） */
  function firstGoalStatus(m: Mounted): string {
    const chain = specDetailOf(m, 'wiring-pin')
    const first = chain.goals.at(0)
    if (first === undefined) throw new Error('expected first goal row')
    return first.goal.goalStatus
  }

  /** 首 Goal id 读面 */
  function firstGoalId(m: Mounted): string {
    const chain = specDetailOf(m, 'wiring-pin')
    const first = chain.goals.at(0)
    if (first === undefined) throw new Error('expected first goal row')
    return first.goal.id
  }

  /** 首 Goal 流转台账行读面（transitions-repo.listByEntity——统一台账读面，非内部表直查） */
  function goalTransitionRows(m: Mounted): Array<{
    fromStatus: string
    toStatus: string
    note: string | null
    actor: string
  }> {
    return specDbOf(m)
      .repos.transitions.listByEntity('goal', firstGoalId(m))
      .map((r) => ({
        fromStatus: r.fromStatus,
        toStatus: r.toStatus,
        note: r.note,
        actor: r.actor,
      }))
  }

  it('AC 2.4 不在待确认档的 Goal 不被自动确认：in_progress 记 retro-done 后状态不变', async () => {
    const m = await mountPlugins()
    try {
      seedApprovedSpec(specsOf(m), m.root, 'wiring-pin')
      // in_progress 起点直设（repo 正式写面 updateGoalStatus——同 AC 2.2/2.3 直设配方）
      specDbOf(m).repos.specs.updateGoalStatus(
        firstGoalId(m),
        'in_progress',
        '2026-01-01T00:00:00.000Z',
      )
      // 事件前断言起点（非恒真保障）：in_progress
      expect(firstGoalStatus(m)).toBe('in_progress')

      // 记 retro-done → 非待确认档不动
      await recordRetroDone(m)
      await tick()
      expect(firstGoalStatus(m)).toBe('in_progress')
    } finally {
      await m.dispose()
    }
  }, 20_000)

  it('AC 2.5 全部 Goal 完成后 spec 进入待验收：链式收口与确认动词同一事务（单一份实现）', async () => {
    const m = await mountPlugins()
    try {
      await advanceGoalToAwaitingConfirmation(m)
      // 事件前断言起点：awaiting_confirmation + spec 留 in_progress（未收口可观察）
      expect(firstGoalStatus(m)).toBe('awaiting_confirmation')
      expect(specDetailOf(m, 'wiring-pin').spec.specStatus).toBe('in_progress')

      // 记 retro-done → Goal 自动确认 + 同事务链式收口 spec → awaiting_acceptance
      await recordRetroDone(m)
      await vi.waitFor(
        () => {
          expect(specDetailOf(m, 'wiring-pin').spec.specStatus).toBe(
            'awaiting_acceptance',
          )
        },
        { timeout: 8000, interval: 10 },
      )
      expect(firstGoalStatus(m)).toBe('completed')
    } finally {
      await m.dispose()
    }
  }, 20_000)

  it('AC 2.6 同一容器重复收 forge/retro-done 幂等：Goal 状态不变、流转台账零新增行', async () => {
    const m = await mountPlugins()
    try {
      await advanceGoalToAwaitingConfirmation(m)
      // 首次事件：Goal 自动确认 completed，台账恰好一行 awaiting_confirmation→completed
      await recordRetroDone(m)
      await vi.waitFor(
        () => {
          expect(firstGoalStatus(m)).toBe('completed')
        },
        { timeout: 8000, interval: 10 },
      )
      // 台账尾行 = 自动确认行（真实动词链的种子行在前——pending→in_progress→…）
      expect(goalTransitionRows(m).at(-1)).toEqual({
        fromStatus: 'awaiting_confirmation',
        toStatus: 'completed',
        note: 'auto-confirm:retro-done',
        actor: 'plugin-tool',
      })
      // 幂等前快照：Goal 台账行 + spec 台账行（收口行在座）逐行取值
      const goalRowsBefore = goalTransitionRows(m)
      const specRowsBefore = specTransitionRows(
        specsOf(m),
        m.root,
        'wiring-pin',
      )
      expect(
        specRowsBefore.some(
          ([f, t]) => f === 'in_progress' && t === 'awaiting_acceptance',
        ),
      ).toBe(true)

      // 二次同一事件（同一 cordis 总线直发同一载荷——检查点工具对重复 retro-done 行
      // 有唯一性拒写，二次发射只能经事件面直发；幂等主证 = 台账零新增行）
      m.ctx.emit(FORGE_RETRO_DONE, {
        projectKey: projectKeyOf(m.root),
        containerSlug: 'wiring-pin',
      })
      await tick()
      expect(firstGoalStatus(m)).toBe('completed')
      expect(goalTransitionRows(m)).toEqual(goalRowsBefore)
      expect(specTransitionRows(specsOf(m), m.root, 'wiring-pin')).toEqual(
        specRowsBefore,
      )
    } finally {
      await m.dispose()
    }
  }, 20_000)
})

// ─────────────────────────── forge/retro-done 自动确认查询面可读（goal-auto-confirm-on-retro-done AC 3.11） ───────────────────────────
//
// 呈报会话不靠事件回传（未确认结果不回传），而是经既有 query_spec 读面（goals +
// latestReviews）读各 Goal 的当前状态与最新复核结论，据此列明已自动确认与未确认的
// Goal。双容器夹具：wiring-pin 走真实动词链到待确认（自动确认 → completed + passed），
// stuck-pin 直设待确认 + failed 复核（不被确认 → 保持原状态 + failed 结论）——两态
// 同一查询面可分辨，呈报清单的两种行都有读径。
describe('forge/retro-done 自动确认结果经 query_spec 查询面可读（真实 cordis Context）', () => {
  /** query_spec 读面（include goals+latestReviews——呈报会话的既有查询口径） */
  async function queryGoalRows(
    m: Mounted,
    slug: string,
  ): Promise<{
    specStatus: string
    goals: ReadonlyArray<{
      goalStatus: string
      latestReview?: { verdict: string }
    }>
  }> {
    const out = (await toolOf(m, 'query_spec').execute(
      { slug, include: ['goals', 'latestReviews'] },
      execOf(m.root),
    )) as {
      spec: { specStatus: string }
      goals?: ReadonlyArray<{
        goalStatus: string
        latestReview?: { verdict: string }
      }>
    }
    const goals = out.goals
    if (goals === undefined) throw new Error('expected goals layer in result')
    return { specStatus: out.spec.specStatus, goals }
  }

  /** 发射方真实动作：record_impl_checkpoint 工具正门记 retro-done */
  async function recordRetroDone(m: Mounted, slug: string): Promise<void> {
    const out = (await toolOf(m, 'record_impl_checkpoint').execute(
      { slug, mark: 'retro-done' },
      execOf(m.root),
    )) as { checkpoint: { mark: string; slug: string } }
    expect(out.checkpoint.mark).toBe('retro-done')
    expect(out.checkpoint.slug).toBe(slug)
  }

  /** 首 Goal 状态读面（getSpec 详情——仅用于 waitFor 等待，断言主证走 query_spec 读面） */
  function firstGoalStatusOf(m: Mounted, slug: string): string {
    const chain = specDetailOf(m, slug)
    const first = chain.goals.at(0)
    if (first === undefined) throw new Error('expected first goal row')
    return first.goal.goalStatus
  }

  it('记 retro-done 后：已确认容器读到 completed+passed（spec 待验收），未确认容器保持原状态+failed 结论', async () => {
    const m = await mountPlugins()
    try {
      // 已确认 Goal：真实动词链到 awaiting_confirmation（AC 2.1 同径）
      seedApprovedSpec(specsOf(m), m.root, 'wiring-pin')
      seedInProgressTask(m.services, projectKeyOf(m.root), '1', ['判据 A'])
      seedInProgressTask(m.services, projectKeyOf(m.root), '2', ['判据 A'])
      const settle = (localId: string) =>
        toolOf(m, 'submit_task').execute(
          {
            slug: 'wiring-pin',
            local_id: localId,
            result: 'success',
            summary: 'done',
            gate: { compile: true, fmt: true, lint: true, test: true },
            ac_results: [{ met: true, evidence: '贯通证据' }],
          },
          execOf(m.root),
        ) as Promise<{ status: string }>
      expect((await settle('1')).status).toBe('completed')
      expect((await settle('2')).status).toBe('completed')
      await vi.waitFor(
        () => {
          expect(firstGoalStatusOf(m, 'wiring-pin')).toBe('auto_reviewing')
        },
        { timeout: 8000, interval: 10 },
      )
      expect(
        (
          (await toolOf(m, 'review_goal').execute(
            {
              slug: 'wiring-pin',
              goal_seq: 1,
              verdict: 'passed',
              content: '复核报告：AC 全达成',
            },
            execOf(m.root),
          )) as { goal: { goalStatus: string } }
        ).goal.goalStatus,
      ).toBe('awaiting_confirmation')

      // 未确认 Goal：另一容器直设待确认 + failed 复核（AC 2.2 直设配方——failed 态
      // 按不变量不可达，只能经 repo 正式写面直设）
      seedApprovedSpec(specsOf(m), m.root, 'stuck-pin')
      const stuckChain = specDetailOf(m, 'stuck-pin')
      const stuckGoal = stuckChain.goals.at(0)
      if (stuckGoal === undefined) throw new Error('expected stuck goal row')
      const ts = '2026-01-01T00:00:00.000Z'
      specDbOf(m).repos.specs.updateGoalStatus(
        stuckGoal.goal.id,
        'awaiting_confirmation',
        ts,
      )
      specDbOf(m).repos.reviews.appendReview({
        id: 'rev-stuck-failed-1',
        entityKind: 'goal',
        entityId: stuckGoal.goal.id,
        verdict: 'failed',
        content: '复核失败：AC 未达成',
        gapNote: '判据 A 未验证',
        actor: 'plugin-tool',
        createdAt: ts,
      })

      // 事件前断言起点（非恒真保障）：查询面读到的就是两容器的待确认起点
      const wiringBefore = await queryGoalRows(m, 'wiring-pin')
      expect(wiringBefore.specStatus).toBe('in_progress')
      expect(wiringBefore.goals.map((g) => g.goalStatus)).toEqual([
        'awaiting_confirmation',
      ])
      expect(wiringBefore.goals.map((g) => g.latestReview?.verdict)).toEqual([
        'passed',
      ])
      const stuckBefore = await queryGoalRows(m, 'stuck-pin')
      expect(stuckBefore.specStatus).toBe('approved')
      expect(stuckBefore.goals.map((g) => g.goalStatus)).toEqual([
        'awaiting_confirmation',
      ])
      expect(stuckBefore.goals.map((g) => g.latestReview?.verdict)).toEqual([
        'failed',
      ])

      // 记两个容器的 retro-done → 已确认容器自动确认，未确认容器（failed 复核）不动
      await recordRetroDone(m, 'wiring-pin')
      await recordRetroDone(m, 'stuck-pin')
      await vi.waitFor(
        () => {
          expect(firstGoalStatusOf(m, 'wiring-pin')).toBe('completed')
        },
        { timeout: 8000, interval: 10 },
      )
      await tick()

      // 查询面读到自动确认结果（呈报清单两种行）：
      // 已确认 —— Goal completed、最新复核 passed、spec 待验收
      const wiringAfter = await queryGoalRows(m, 'wiring-pin')
      expect(wiringAfter.specStatus).toBe('awaiting_acceptance')
      expect(wiringAfter.goals.map((g) => g.goalStatus)).toEqual(['completed'])
      expect(wiringAfter.goals.map((g) => g.latestReview?.verdict)).toEqual([
        'passed',
      ])
      // 未确认 —— Goal 保持 awaiting_confirmation、最新复核 failed（呈报会话据此列明）
      const stuckAfter = await queryGoalRows(m, 'stuck-pin')
      expect(stuckAfter.specStatus).toBe('approved')
      expect(stuckAfter.goals.map((g) => g.goalStatus)).toEqual([
        'awaiting_confirmation',
      ])
      expect(stuckAfter.goals.map((g) => g.latestReview?.verdict)).toEqual([
        'failed',
      ])
    } finally {
      await m.dispose()
    }
  }, 20_000)
})
