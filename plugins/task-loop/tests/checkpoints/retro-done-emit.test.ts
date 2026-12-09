// retro-done 发射侧缺省接线单元测试（goal-auto-confirm-on-retro-done design §2 / 测试策略
// §1 AC 1.3 / 1.4 / 1.7）：host 缺省接线（不传 config.onRetroDone）下记 retro-done 检查点——
// ① forge/retro-done 恰好一次、载荷 = 检查点行的 projectKey 与 slug（AC 1.3）；
// ② 事件到达时该检查点行已可读（发点在检查点行落库之后——AC 1.4）；
// ③ emit 替身抛错：appendCheckpoint 正常返回、检查点行在库、警告级诊断（event
//    'retro-done-emit'）恰一条（发射侧 emit 段 fail-soft——AC 1.7）。
// 替身形态说明：emit 替身 = 真实 cordis Context 上对 ctx.emit 的包装（目标事件分支抛错、
// 其余透传原型 emit）——host 缺省接线自取 ctx.emit 作发射缝，包装替换即替身注入；事件
// （forge/retro-done）与诊断（diag/log）捕获监听均经真实 cordis ctx.on 挂接。spawn 与
// tool-family 装配替身沿用 spec-start-wiring.test.ts 的既有 hoisted mock 配方。
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import taskLoopPlugin from '../../host/index.js'
import type { TaskLoopAssembly } from '../../host/assembly/default-assembly.js'
import type { CheckpointRow } from '../../host/domain/checkpoints/service.js'
import type { RetroDonePayload } from '@dsh-forge/lib-api/plugin-events'

// worker spawn 替身（模块级 mock——进程外装配面；本测试不启动循环，纯防真 spawn 逸出）
const fakeSpawnState = vi.hoisted(() => ({
  requests: [] as Array<{ label?: string }>,
}))
vi.mock('../../host/spawn/in-process-driver.js', () => ({
  createInProcessDriverSpawn: () => async (request: { label?: string }) => {
    fakeSpawnState.requests.push(request)
    const result = { stopReason: 'end_turn' as const, output: 'done' }
    return { workerSessionId: 'worker-1', result, dispose: async () => {} }
  },
}))

// tool-family 装配捕获（经 taskLoopPlugin 正式入口驱动后取 services——检查点写面与
// 读面断言锚；范本 = spec-start-wiring.test.ts 的 familyCapture 同型 mock）
const familyCapture = vi.hoisted(() => ({
  services: undefined as TaskLoopAssembly | undefined,
}))
vi.mock('../../host/assembly/tool-family.js', async (importOriginal) => {
  const mod =
    await importOriginal<typeof import('../../host/assembly/tool-family.js')>()
  return {
    ...mod,
    assembleTaskLoopToolFamily: (
      deps: Parameters<typeof mod.assembleTaskLoopToolFamily>[0],
    ) => {
      familyCapture.services = deps.services as TaskLoopAssembly
      return mod.assembleTaskLoopToolFamily(deps)
    },
  }
})

const tempRoots: string[] = []
const PROJECT_KEY = 'proj-emitter'
const SLUG = 'alpha'

const SNAP = {
  tasksTotal: 0,
  commitsTotal: 0,
  fixesTotal: 0,
  evidenceDebtsTotal: 0,
}

type CtxFace = {
  reflect: { provide: (name: string, value?: unknown) => unknown }
  plugin: (p: unknown, config?: unknown) => Promise<unknown>
  on: (event: string, listener: (...args: unknown[]) => unknown) => unknown
  emit: (event: string, payload: Record<string, unknown>) => void
  dispose?: () => Promise<void>
}

/** 诊断监听载荷结构面（diag/log 通道——createDiagEmitter 产物形状） */
interface DiagPayloadFace {
  readonly level: string
  readonly event: string
  readonly message: string
}

/** cordis 监听实参运行期收窄守卫（显式类型化——unknown 形参经谓词收窄，零逃逸转型） */
function isRetroDonePayload(v: unknown): v is RetroDonePayload {
  return (
    typeof v === 'object' &&
    v !== null &&
    'projectKey' in v &&
    'containerSlug' in v
  )
}

/** diag/log 载荷运行期收窄守卫（同上口径） */
function isDiagPayload(v: unknown): v is DiagPayloadFace {
  return (
    typeof v === 'object' &&
    v !== null &&
    'level' in v &&
    'event' in v &&
    'message' in v
  )
}

/** host 缺省接线装配（真实 cordis Context 单装 task-loop，不传 config.onRetroDone；
 *  emitThrowsFor 在场时对 ctx.emit 打替身包装——目标事件抛错，其余透传原型 emit）。 */
async function mountTaskLoop(
  options: { readonly emitThrowsFor?: string } = {},
): Promise<{
  ctx: CtxFace
  services: TaskLoopAssembly
  diag: DiagPayloadFace[]
}> {
  const home = mkdtempSync(join(tmpdir(), 'task-loop-emit-home-'))
  tempRoots.push(home)
  const ctx = new Context() as unknown as CtxFace
  ctx.reflect.provide('tools', {
    schemas: () => [],
    register: () => () => {},
  })
  ctx.reflect.provide('systemPrompt', { section: () => [] })
  ctx.reflect.provide('workspaceRegistry', {})
  ctx.reflect.provide('sessionProjections', { register: () => undefined })
  ctx.reflect.provide('agents', {
    get: () => ({
      session: {
        header: { origin: 'main' },
        append: () => {},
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
  // 诊断捕获监听（真实 cordis 通道——fail-soft 警告级断言面）
  const diag: DiagPayloadFace[] = []
  ctx.on('diag/log', (...args: unknown[]) => {
    const payload = args[0]
    if (!isDiagPayload(payload)) return
    diag.push({
      level: payload.level,
      event: payload.event,
      message: payload.message,
    })
  })
  // emit 替身包装（AC 1.7 抛错注入缝——挂在插件装配之前，缺省接线取到的即替身）
  if (options.emitThrowsFor !== undefined) {
    const throwEvent = options.emitThrowsFor
    const protoEmit = ctx.emit.bind(ctx)
    Object.assign(ctx, {
      emit: (event: string, payload: Record<string, unknown>): void => {
        if (event === throwEvent) throw new Error('emit 替身炸点')
        protoEmit(event, payload)
      },
    })
  }
  await ctx.plugin(taskLoopPlugin as never, {
    home,
    dbFile: ':memory:',
  })
  const services = familyCapture.services
  if (services === undefined)
    throw new Error('expected task-loop services captured')
  return { ctx, services, diag }
}

/** retro-done 检查点落行（经缺省接线装配的真实检查点服务——写后钩子同步触发组合闭包） */
async function appendRetroDone(
  services: TaskLoopAssembly,
  slug: string,
): Promise<CheckpointRow> {
  return services.checkpoints.appendCheckpoint({
    projectKey: PROJECT_KEY,
    containerSlug: slug,
    mark: 'retro-done',
    baseCommitHash: 'base-1',
    snapshots: SNAP,
  })
}

function guardRow(rows: readonly CheckpointRow[]): CheckpointRow {
  const row = rows.find((r) => r.mark === 'retro-done')
  if (row === undefined) throw new Error('expected retro-done checkpoint row')
  return row
}

afterEach(() => {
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

describe('host 缺省接线 · retro-done 记点后发射 forge/retro-done', () => {
  it('AC 1.3/1.4：事件恰一次、载荷双键 = 检查点行取值；事件到达时该行已可读', async () => {
    const { ctx, services } = await mountTaskLoop()
    try {
      const received: RetroDonePayload[] = []
      const reads: Array<Promise<void>> = []
      let readableAtEvent = false
      ctx.on('forge/retro-done', (...args: unknown[]) => {
        const payload = args[0]
        if (!isRetroDonePayload(payload)) return
        received.push(payload)
        // AC 1.4：emit 被调时点读同库——该 retro-done 行已可读即证明发点在落库之后
        const read = services.checkpoints
          .listCheckpoints({
            projectKey: payload.projectKey,
            slug: payload.containerSlug,
            marks: ['retro-done'],
          })
          .then((rows) => {
            if (rows.some((r) => r.slug === SLUG)) readableAtEvent = true
          })
        reads.push(read)
      })
      const row = await appendRetroDone(services, SLUG)
      expect(received).toHaveLength(1)
      expect(received[0]).toEqual({
        projectKey: row.projectKey,
        containerSlug: row.slug,
      })
      await Promise.all(reads)
      expect(readableAtEvent).toBe(true)
    } finally {
      await ctxDispose(ctx)
    }
  })

  it('AC 1.7：emit 替身抛错——appendCheckpoint 正常返回、检查点行在库、警告级诊断恰一条', async () => {
    const { ctx, services, diag } = await mountTaskLoop({
      emitThrowsFor: 'forge/retro-done',
    })
    try {
      // 不抛即「appendCheckpoint 正常返回」；返回行即检查点写入语义未受影响
      const row = await appendRetroDone(services, SLUG)
      expect(row.mark).toBe('retro-done')
      expect(row.projectKey).toBe(PROJECT_KEY)
      const rows = await services.checkpoints.listCheckpoints({
        projectKey: PROJECT_KEY,
        slug: SLUG,
      })
      expect(guardRow(rows).slug).toBe(SLUG)
      const warns = diag.filter((p) => p.event === 'retro-done-emit')
      expect(warns).toHaveLength(1)
      expect(warns[0]?.level).toBe('warn')
      expect(warns[0]?.message).toContain('emit 替身炸点')
    } finally {
      await ctxDispose(ctx)
    }
  })
})

async function ctxDispose(ctx: CtxFace): Promise<void> {
  try {
    await ctx.dispose?.()
  } catch {
    // 卸载 fail-soft
  }
}
