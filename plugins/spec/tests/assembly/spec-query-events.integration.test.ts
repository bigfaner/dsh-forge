// forge 查询事件贯通（plugin-interaction-contract M1 批 2——test-strategy §1 AC14 查询侧）：
// 真实 cordis Context 上装 spec + task-loop 两真实插件（配方 = 本目录 spec-tiers-query.test.ts
// 先例 + 探针 world()），发射方做真实动作、断言发射方取到的返回值：
// ① forge/task-settlements-query：spec 投影真实动作（query_spec include=acProjection）发射 →
//    task-loop 监听应答真实结算聚合 → 投影 state=met（返回值经发射面真实往返）；
// ② forge/spec-list-query：task-loop /forge-schedule 问询闭包真实发射 → spec 提供方应答
//    approved 清单（监听方 = spec 侧 onForgeSpecListQuery 提供方）；
// ③ forge/spec-anchor-query：同一问询闭包发射 → spec 提供方应答锚快照。
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { projectKeyOf } from '@dsh-forge/lib-path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import specPlugin from '../../host/index.js'
import {
  assembleSpecServices,
  type SpecAssembly,
} from '../../host/assembly/default-assembly.js'
import taskLoopPlugin from '../../../task-loop/host/index.js'

// worker spawn 替身（模块级 mock——进程外装配面；本文件无循环启动用例，防全插件装配拉真 spawn）
vi.mock('../../../task-loop/host/spawn/in-process-driver.js', () => ({
  createInProcessDriverSpawn: () => async () => ({
    workerSessionId: 'worker-1',
    result: Promise.resolve({
      stopReason: 'end_turn' as const,
      output: 'done',
    }),
    dispose: async () => {},
  }),
}))

// tool-family 装配捕获（取 task-loop services——结算行种库用；同 spec-start-wiring.test.ts mock）
const familyCapture = vi.hoisted(() => ({
  services: undefined as unknown,
}))
vi.mock(
  '../../../task-loop/host/assembly/tool-family.js',
  async (importOriginal) => {
    const mod =
      await importOriginal<
        typeof import('../../../task-loop/host/assembly/tool-family.js')
      >()
    return {
      ...mod,
      assembleTaskLoopToolFamily: (
        deps: Parameters<typeof mod.assembleTaskLoopToolFamily>[0],
      ) => {
        familyCapture.services = deps.services
        return mod.assembleTaskLoopToolFamily(deps)
      },
    }
  },
)

// /forge-schedule 定义工厂捕获（取 specQuestions 问询闭包——spec-list/anchor 两查询的发射缝）
const scheduleDepsCapture = vi.hoisted(() => ({
  deps: undefined as unknown,
}))
vi.mock(
  '../../../task-loop/host/commands/forge-schedule.js',
  async (importOriginal) => {
    const mod =
      await importOriginal<
        typeof import('../../../task-loop/host/commands/forge-schedule.js')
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
  },
)

const tempRoots: string[] = []
afterEach(() => {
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

function initGitRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'spec-query-e2e-'))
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

/** 真实 cordis Context 组合装配：两真实插件装同一 root（探针 world() 配方） */
async function mountBoth(): Promise<{
  root: string
  specs: SpecAssembly['specs']
  byName: Map<string, ToolDef>
  services: {
    db: { db: { prepare: (s: string) => { run: (...v: unknown[]) => void } } }
  }
  questions: {
    querySpecList: (i: unknown) => Promise<unknown>
    querySpecAnchor: (i: unknown) => Promise<unknown>
  }
  dispose: () => Promise<void>
}> {
  const root = initGitRoot()
  const specHome = mkdtempSync(join(tmpdir(), 'spec-query-spec-home-'))
  const loopHome = mkdtempSync(join(tmpdir(), 'spec-query-loop-home-'))
  tempRoots.push(specHome, loopHome)
  const specConfig = {
    home: join(specHome, 'home'),
    dbFile: join(specHome, 'spec.db'), // 文件形——直连域装配 seed 与被装插件同库
    resolveWsPath: (projectKey: string) => join(specHome, 'ws', projectKey),
  }
  const specServices = assembleSpecServices(specConfig)
  if (specServices === undefined)
    throw new Error('expected spec services assembly')
  const cordisUrl = pathToFileURL(
    resolve('./plugins/spec/node_modules/@deepseek-ai/cordis/lib/index.js'),
  )
  const { Context } = (await import(cordisUrl)) as {
    Context: new () => Record<string, any>
  }
  const rootCtx = new Context()
  const registered: ToolDef[] = []
  // 宿主注入缝假体（两插件 inject 名单覆盖；事件面/反射面 = cordis 本体真实现）
  rootCtx.reflect.provide('tools', {
    register: (definition: ToolDef) => {
      registered.push(definition)
      return () => {
        const at = registered.indexOf(definition)
        if (at >= 0) registered.splice(at, 1)
      }
    },
  })
  rootCtx.reflect.provide('systemPrompt', { section: () => [] })
  rootCtx.reflect.provide('workspaceRegistry', {})
  // M2 五缝/专家键退役（plugin-interaction-contract-m2）：forge.projects 与 experts 假体行
  // 删除（残余 provide 会掩盖「缺席可加载」回归——test-strategy §0）；两键消费均改查询
  // 事件 / reflect 防御读取，缺席 = 降级不阻载。
  rootCtx.reflect.provide('sessionProjections', {
    register: async () => ({
      stateOf: () => ({ chainId: null, slugs: [], done: [], open: false }),
    }),
  })
  rootCtx.reflect.provide('agents', {})
  rootCtx.reflect.provide('commands', {
    layers: {},
    register(this: { layers?: unknown }) {
      if (this.layers === undefined) throw new TypeError('receiver lost')
      return () => {}
    },
  })
  const fiberSpec = rootCtx.plugin(specPlugin as never, specConfig)
  const fiberLoop = rootCtx.plugin(taskLoopPlugin as never, {
    home: loopHome,
    dbFile: ':memory:',
  })
  await Promise.all([fiberSpec, fiberLoop])
  await new Promise((r) => setTimeout(r, 0))
  const deps = scheduleDepsCapture.deps as {
    specQuestions?: {
      querySpecList: (i: unknown) => Promise<unknown>
      querySpecAnchor: (i: unknown) => Promise<unknown>
    }
  }
  if (deps.specQuestions === undefined)
    throw new Error('specQuestions 未注入——/forge-schedule 问询装配缺失')
  return {
    root,
    specs: specServices.specs,
    byName: new Map(registered.map((t) => [t.name, t])),
    services: familyCapture.services as {
      db: { db: { prepare: (s: string) => { run: (...v: unknown[]) => void } } }
    },
    questions: deps.specQuestions,
    dispose: async () => {
      await rootCtx.dispose?.()
      specServices.dispose()
    },
  }
}

function execOf(cwd: string): unknown {
  return { agent: { session: { id: 's1', header: { cwd } } } }
}

/** 建 approved spec（draft → awaiting_approval → approved 全合法边），Goal AC = 判据 A */
function seedApprovedSpec(
  specs: SpecAssembly['specs'],
  cwd: string,
  slug: string,
): void {
  specs.createSpec({
    cwd,
    slug,
    title: '贯通 pin',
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

/** 种 in_progress 任务（真实 :memory: 域库直插——任务定义判据 = 判据 A） */
function seedInProgressTask(
  services: {
    db: { db: { prepare: (s: string) => { run: (...v: unknown[]) => void } } }
  },
  projectKey: string,
  localId: string,
): void {
  const now = '2026-01-01T00:00:00.000Z'
  services.db.db
    .prepare(
      `INSERT INTO task_tasks (id, slug, local_id, title, task_type, task_status, brief, ac_json, priority,
         scope_json, context_json, tiers, fix_of_task_id, complexity, project_key, created_at, updated_at)
       VALUES (?, 'wiring-pin', ?, 'T1', 'coding-feature', 'in_progress', NULL, ?, NULL, NULL, NULL, NULL, NULL, 'medium', ?, ?, ?)`,
    )
    .run(
      `t-query-${localId}`,
      localId,
      JSON.stringify(['判据 A']),
      projectKey,
      now,
      now,
    )
}

describe('forge/task-settlements-query 贯通（真实 cordis Context——spec 投影真实发射）', () => {
  it('query_spec include=acProjection 发射 → task-loop 监听应答真实结算聚合 → 判据 A 投影 state=met', async () => {
    const m = await mountBoth()
    try {
      seedApprovedSpec(m.specs, m.root, 'wiring-pin')
      // 容器内种 in_progress 任务并 success 结算（判据 A met——结算行落 task-loop 真库）
      seedInProgressTask(m.services, projectKeyOf(m.root), '1')
      const submitTask = m.byName.get('submit_task')
      if (submitTask === undefined)
        throw new Error('expected submit_task tool registered')
      const out = (await submitTask.execute(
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

      // 发射方真实动作：spec 投影查询（acSettlementsFaceOf 发射闭包现发 serial 查询）
      const querySpec = m.byName.get('query_spec')
      if (querySpec === undefined)
        throw new Error('expected query_spec tool registered')
      const projection = (await querySpec.execute(
        { cwd: m.root, slug: 'wiring-pin', include: ['acProjection'] },
        execOf(m.root),
      )) as {
        goals?: Array<{ acs?: Array<{ criterion: string; state: string }> }>
      }
      // 发射方取到的返回值 = task-loop 监听回查的真实结算聚合换算——判据 A 达成
      const rows = (projection.goals ?? []).flatMap((g) => g.acs ?? [])
      expect(rows).toContainEqual({ criterion: '判据 A', state: 'met' })
    } finally {
      await m.dispose()
    }
  })
})

describe('forge/spec-list-query / forge/spec-anchor-query 贯通（真实 cordis Context——/forge-schedule 问询真实发射）', () => {
  it('spec-list-query：问询闭包发射 → spec 提供方应答 approved 清单（发射方取到真实返回值）', async () => {
    const m = await mountBoth()
    try {
      seedApprovedSpec(m.specs, m.root, 'wiring-pin')
      // 发射方真实动作：/forge-schedule 问询闭包（task-loop host/index.ts 注入的发射缝）
      const rows = (await m.questions.querySpecList({
        cwd: m.root,
        statusFilter: ['approved'],
      })) as ReadonlyArray<{ slug: string; status: string }>
      // 断言发射方取到的返回值 = spec 提供方应答的真实清单（监听方 = spec 侧提供方监听）
      expect(rows).toEqual([{ slug: 'wiring-pin', status: 'approved' }])
    } finally {
      await m.dispose()
    }
  })

  it('spec-anchor-query：问询闭包发射 → spec 提供方应答锚快照（approved + 进入时间）', async () => {
    const m = await mountBoth()
    try {
      seedApprovedSpec(m.specs, m.root, 'wiring-pin')
      const anchor = (await m.questions.querySpecAnchor({
        cwd: m.root,
        slug: 'wiring-pin',
      })) as { specStatus: string; enteredAt: string; milestone: unknown }
      // 断言发射方取到的返回值 = spec 域 getSpecAnchor 真实快照
      expect(anchor.specStatus).toBe('approved')
      expect(anchor.enteredAt).toBeTruthy()
      expect(anchor.milestone).toBeNull()
    } finally {
      await m.dispose()
    }
  })
})
