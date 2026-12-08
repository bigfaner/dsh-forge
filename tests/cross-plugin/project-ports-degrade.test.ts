// 降级用例：forge/project-ports-query 提供方（project）缺席（plugin-interaction-contract
// M4 任务 5）。提供方分组 = project（serial 查询应答方未装载）。
//
// 降级判据从登记处取（M2 spec 丢失处理表）：「查询类（三个 serial）：返回空，消费方按降级
// 矩阵处理并留诊断；下一次查询」。缺席留痕单点在 lib querySerial（评审整改 1.3）：查询
// 无应答/监听方抛错 = lib 侧恰一条中性 warn（事件名 = 查询事件名 forge/project-ports-query），
// 消费方不重复留痕；bugs 面消费侧判定 = 无应答即退 core 兜底（非静默成功）——判据出处
// plugins/task-loop/host/assembly/bugs-face.ts 与 test-strategy §3.3。
// 形态 = 真实装配 + 真实 serial 通道（零监听方）：真实 cordis Context 上只装 task-loop
// 消费方真实插件（project 不装），发射面用真实 ctx.serial——与既有 bugs-face.test.ts 的
// 替身发射面（portsHost fake）判别：本文件证「真实通道零监听方」形态，非替身形态。
// 替身只落：spawn 与 tool-family 装配捕获（文件级 vi.mock，task-loop-timing.test.ts 同配方）。
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  FORGE_PROJECT_PORTS_QUERY,
  queryForgeProjectPorts,
} from '@dsh-forge/lib-api/plugin-events'
import type { DiagEventPayload } from '@dsh-forge/lib-api/diag'
import { projectKeyOf } from '../../lib/path/src/project-key.js'
import type { SpecAssembly } from '../../plugins/spec/host/assembly/default-assembly.js'
import { resolveBugsFace } from '../../plugins/task-loop/host/assembly/bugs-face.js'
import {
  cleanupTempRoots,
  execOf,
  mountPlugins,
  type Mounted,
} from './assemble.js'

// worker spawn 替身 + tool-family 装配捕获（进程外装配面 / 生产装配捕获——timing 文件同配方）
const familyCapture = vi.hoisted(() => ({
  family: undefined as unknown,
  services: undefined as unknown,
}))
vi.mock('../../plugins/task-loop/host/spawn/in-process-driver.js', () => ({
  createInProcessDriverSpawn: () => async () => ({
    workerSessionId: 'worker-1',
    result: Promise.resolve({
      stopReason: 'end_turn' as const,
      output: 'done',
    }),
    dispose: async () => {},
  }),
}))
vi.mock(
  '../../plugins/task-loop/host/assembly/tool-family.js',
  async (importOriginal) => {
    const mod =
      await importOriginal<
        typeof import('../../plugins/task-loop/host/assembly/tool-family.js')
      >()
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
  },
)

afterEach(() => {
  cleanupTempRoots()
})

type PortsMounted = Mounted & {
  services: {
    db: { db: { prepare: (s: string) => { run: (...v: unknown[]) => void } } }
  }
}

type SerialFace = {
  serial: (event: string, payload: unknown) => Promise<unknown>
}

describe('forge/project-ports-query 提供方缺席降级（project 不装——真实 serial 通道零监听方）', () => {
  it('通道级：真实 ctx.serial 发射查询零监听方 → 返回 undefined，不抛错', async () => {
    const m = (await mountPlugins({ withSpec: false })) as PortsMounted & {
      ctx: SerialFace
    }
    try {
      expect(m.fibers.spec).toBeUndefined()
      const snapshot = await queryForgeProjectPorts(
        m.ctx.serial.bind(m.ctx) as never,
      )
      expect(snapshot).toBeUndefined()
    } finally {
      await m.dispose()
    }
  })

  it('消费面（bugs 面行）：查询无应答 → 独立模式兜底退 core + lib querySerial 留痕单点恰一条中性 warn（事件名 = 查询事件名，非静默成功）', async () => {
    const m = (await mountPlugins({ withSpec: false })) as PortsMounted & {
      ctx: SerialFace
    }
    try {
      const core = { findRecurrenceCandidates: () => [], tag: 'core' }
      const diags: DiagEventPayload[] = []
      const resolved = await resolveBugsFace({
        forgeBugs: core,
        queryPorts: m.ctx.serial.bind(m.ctx) as never,
        diag: (p: DiagEventPayload) => diags.push(p),
      } as never)
      expect(resolved).toBe(core)
      // 同一缺席恰一条 warn——留痕单点在 lib querySerial（事件名 = 查询事件名，中性文案）
      expect(diags).toHaveLength(1)
      expect(diags[0]!.level).toBe('warn')
      expect(diags[0]!.event).toBe(FORGE_PROJECT_PORTS_QUERY)
      expect(String(diags[0]!.message)).toContain('serial 查询空应答')
      expect(String(diags[0]!.message)).toContain('forge/project-ports-query')
    } finally {
      await m.dispose()
    }
  })

  it('守卫可红载体：真实通道监听方在场但抛错（serial 语义抛给发射方）→ 消费面捕获降级不抛、同退 core 兜底 + lib 留痕恰一条中性 warn', async () => {
    const m = (await mountPlugins({ withSpec: false })) as PortsMounted & {
      ctx: SerialFace & {
        on: (event: string, listener: (...a: unknown[]) => unknown) => unknown
      }
    }
    try {
      m.ctx.on(FORGE_PROJECT_PORTS_QUERY, () => {
        throw new Error('ports responder down')
      })
      const core = { findRecurrenceCandidates: () => [], tag: 'core' }
      const diags: DiagEventPayload[] = []
      const resolved = await resolveBugsFace({
        forgeBugs: core,
        queryPorts: m.ctx.serial.bind(m.ctx) as never,
        diag: (p: DiagEventPayload) => diags.push(p),
      } as never)
      expect(resolved).toBe(core)
      // 同一缺席恰一条 warn——抛错降级文案由 lib querySerial 留（中性，含 cause message）
      expect(diags).toHaveLength(1)
      expect(diags[0]!.level).toBe('warn')
      expect(diags[0]!.event).toBe(FORGE_PROJECT_PORTS_QUERY)
      expect(String(diags[0]!.message)).toContain('serial 查询降级')
      expect(String(diags[0]!.message)).toContain('ports responder down')
    } finally {
      await m.dispose()
    }
  })

  it('真实消费点端到端：project 缺席下 submit_task success 结算照常完成（结算回收钩子的身份解析经查询事件现取，无应答 = undefined 不抛）', async () => {
    const m = (await mountPlugins({ withSpec: false })) as PortsMounted
    try {
      const services = familyCapture.services as PortsMounted['services']
      const now = new Date().toISOString()
      services.db.db
        .prepare(
          `INSERT INTO task_tasks (id, slug, local_id, title, task_type, task_status, brief, ac_json, priority,
             scope_json, context_json, tiers, fix_of_task_id, complexity, project_key, created_at, updated_at)
           VALUES ('t-ports-1', 'ports-degrade', '1', 'T1', 'coding-feature', 'in_progress', NULL, ?, NULL, NULL, NULL, NULL, NULL, 'medium', ?, ?, ?)`,
        )
        .run(JSON.stringify(['判据 A']), projectKeyOf(m.root), now, now)
      const out = (await m.byName.get('submit_task')!.execute(
        {
          slug: 'ports-degrade',
          local_id: '1',
          result: 'success',
          summary: 'done',
          gate: { compile: true, fmt: true, lint: true, test: true },
          ac_results: [{ met: true, evidence: '降级贯通证据' }],
        },
        execOf(m.root),
      )) as { status: string }
      expect(out.status).toBe('completed')
    } finally {
      await m.dispose()
    }
  }, 20_000)
})

// 域装配类型仅作 seed 面对账（与 spec 插件无涉——本文件 project 不装、spec 也不装）
void (0 as unknown as SpecAssembly | undefined)
