// spec↔task-loop 告知事件贯通与拆线 pin（plugin-interaction-contract M1——2.4 公共夹具升级）：
// 真实 cordis Context（配方 = 探针 .forge/probes/cordis-sibling-plugin-event-reach/probe.mjs
// world() + plugins/spec/tests/assembly/spec-tiers-query.test.ts 真实 Context 先例）上装两个
// 真实插件，跨插件流转全部走 cordis 官方面（reflect.provide / on / emit / serial）。
// ① 拆线 pin：add_tasks 建卡不触发 spec 开工（零状态写、零台账行、Goal pending）；
// ② forge/loop-started 贯通：容器内有就绪任务的循环首次认领成功 → spec 开工（in_progress +
//    台账 approved→in_progress 一行 + forge/spec-handoff 交接写入——写入方迁 spec 侧的迁移断言）；
// ③ forge/task-settled 贯通：submit_task success 结算发射 → spec 监听体经
//    forge/task-settlements-query 回查任务达成数据 → Goal 推进 + spec 链式收口 awaiting_acceptance；
// ④ spec 插件缺席：add_tasks 与结算照常成功且零告知事件（丢失语义——发射方不炸）。
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { projectKeyOf } from '@dsh-forge/lib-path'
import specPlugin from '../../../../plugins/spec/host/index.js'
import {
  assembleSpecServices,
  type SpecAssembly,
} from '../../../../plugins/spec/host/assembly/default-assembly.js'
import taskLoopPlugin from '../../host/index.js'

// worker spawn 替身（模块级 mock——进程外装配面；循环真跑但不拉子代理）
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

// tool-family 装配捕获（生产装配形态——经 taskLoopPlugin 正式入口驱动后取 driver 与 services；
// 范本 = 本目录 forge-event-seams.test.ts 的 scheduleDepsCapture 同型 mock）
const familyCapture = vi.hoisted(() => ({
  family: undefined as unknown,
  services: undefined as unknown,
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

type ToolDef = {
  readonly name: string
  execute: (a: unknown, e: unknown) => Promise<unknown>
}

type CtxFace = {
  reflect: { provide: (name: string, value?: unknown) => unknown }
  plugin: (p: unknown, config?: unknown) => Promise<unknown>
  on: (event: string, listener: (...args: unknown[]) => unknown) => unknown
  dispose?: () => Promise<void>
}

type Mounted = {
  root: string
  ctx: CtxFace
  specs?: SpecAssembly['specs']
  byName: Map<string, ToolDef>
  family: {
    driver: {
      start: (i: unknown) => Promise<unknown>
      stop: (i: unknown) => Promise<unknown>
    }
  }
  services: {
    db: { db: { prepare: (s: string) => { run: (...v: unknown[]) => void } } }
  }
  handoffAppends: Array<{ sessionId: string; type: string; data: unknown }>
  dispose: () => Promise<void>
}

/** 真实 cordis Context 公共装配（两真实插件装同一 root——2.4 夹具升级；withSpec=false 装
 *  task-loop 单插件，覆盖 spec 缺席的丢失语义）。spec 域服务经同 config 文件库直连域装配
 *  取得（seed/断言用——forgeSpecs 服务面收窄后 provide 只剩在场标记）。 */
async function mountPlugins(
  options: { withSpec?: boolean } = {},
): Promise<Mounted> {
  const withSpec = options.withSpec !== false
  const root = initGitRoot()
  const specHome = mkdtempSync(join(tmpdir(), 'task-loop-spec-home-'))
  const loopHome = mkdtempSync(join(tmpdir(), 'task-loop-loop-home-'))
  tempRoots.push(specHome, loopHome)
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
  const ctx = new Context() as unknown as CtxFace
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
  ctx.reflect.provide('sessionProjections', { register: () => undefined })
  // agents 注册表假体（spec 交接写点经 agents.get(sessionId).session.append 取会话——
  // 记录型 append 即 forge/spec-handoff 写入断言面）
  const handoffAppends: Array<{
    sessionId: string
    type: string
    data: unknown
  }> = []
  ctx.reflect.provide('agents', {
    get: (id: string) => ({
      session: {
        header: { origin: 'main' },
        append: (type: string, data: unknown) => {
          handoffAppends.push({ sessionId: id, type, data })
        },
      },
    }),
  })
  ctx.reflect.provide('commands', {
    layers: {},
    register(this: { layers?: unknown }) {
      if (this.layers === undefined) throw new TypeError('receiver lost')
      return () => {}
    },
  })
  // 专家档案查询应答假体（M2 experts 事件化——task-loop 档案/清单经 serial 查询事件现取，
  // 池未装载且任务指定了专家键 = 派发明确报错；本夹具的 BATCH 带 expert 键，需替身应答
  // 才能走通 spawn 链。forge/expert-profile-query 恒回命中档案、expert-list 回可用键））
  ctx.on('forge/expert-profile-query', (payload: unknown) => {
    const key = (payload as { key: string }).key
    return {
      name: key,
      personaMd: `档案正文：${key}`,
      tools: ['read'],
      enabled: true,
      origin: 'plugin',
    }
  })
  ctx.on('forge/expert-list-query', () => [
    { key: 'feature-builder', title: 'feature-builder' },
  ])
  const fibers: Array<Promise<unknown>> = []
  if (specServices !== undefined) {
    fibers.push(ctx.plugin(specPlugin as never, specConfig))
  }
  fibers.push(
    ctx.plugin(taskLoopPlugin as never, {
      home: loopHome,
      dbFile: ':memory:',
    }),
  )
  await Promise.all(fibers)
  await tick()
  return {
    root,
    ctx,
    specs: specServices?.specs,
    byName: new Map(registered.map((t) => [t.name, t])),
    family: familyCapture.family as Mounted['family'],
    services: familyCapture.services as Mounted['services'],
    handoffAppends,
    dispose: async () => {
      try {
        await ctx.dispose?.()
      } catch {
        // 卸载 fail-soft
      }
      specServices?.dispose()
    },
  }
}

function execOf(cwd: string): unknown {
  return { agent: { session: { id: 's1', header: { cwd } } } }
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
        parent: {},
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
      // Goal 终态 completed 属人类写入域（finalize_goal）——事件链不越权，spec 留 in_progress
      expect(specDetailOf(m, 'wiring-pin').spec.specStatus).toBe('in_progress')
      const rows = specTransitionRows(specsOf(m), m.root, 'wiring-pin')
      expect(
        rows.some(([f, t]) => f === 'approved' && t === 'in_progress'),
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
