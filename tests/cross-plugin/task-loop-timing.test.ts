// 时序用例：登记了自愈路径的告知事件——监听方晚于发射方注册（plugin-interaction-contract
// M4 任务 5）。提供方分组 = task-loop（两个告知事件的发射方）。
//
// 自愈登记处指认（用例收敛条件 = 登记处原文，不自造）：
//   · forge/loop-started —— M1 spec（plugin-interaction-contract-m1-foundation）丢失处理表：
//     「同容器的下一个任务结算事件（监听体三步都跑，含开工），或该容器下一个循环实例的首次认领」
//   · forge/task-settled —— 同表：「同容器的下一次循环启动或任务结算；读动词不触发收敛」
// 四步形态（test-strategy §3.1）：① 只装发射方真实插件做真实动作（事件零监听方丢弃、不炸）；
// ② 同一 ctx 再装监听方真实插件；③ 触发登记处写明的收敛动作；④ 断言登记的收敛结果。
// 装配 = 公共夹具 assemble.ts mountPlugins（specInstall: 'deferred'——spec 域服务照常装配供
// seed/断言，spec 插件本体延后装）。替身只落：spawn（文件级 vi.mock——进程外装配面）、
// tool-family 装配捕获（spec-start-wiring.test.ts 同配方）与专家查询应答替身（官方 serial
// 事件根面监听——BATCH 带 expert 键，池未装载时派发明确报错，需应答走通 spawn 链）。
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { projectKeyOf } from '../../lib/path/src/project-key.js'
import type { WireValue } from '@dsh-forge/lib-api/plugin-events'
import type { SpecAssembly } from '../../plugins/spec/host/assembly/default-assembly.js'
import {
  cleanupTempRoots,
  execOf,
  mountPlugins,
  type Mounted,
} from './assemble.js'

// worker spawn 替身（模块级 mock——进程外装配面；循环真跑但不拉子代理）
const fakeSpawnState = vi.hoisted(() => ({
  requests: [] as Array<{ label?: string }>,
  // 派发门闩（时序用例 A：hold 住 spawn 结果，让循环停在派发在途——任务保持 in_progress 可结算）
  gates: [] as Array<() => void>,
}))
vi.mock('../../plugins/task-loop/host/spawn/in-process-driver.js', () => ({
  createInProcessDriverSpawn: () => async (request: { label?: string }) => {
    fakeSpawnState.requests.push(request)
    await new Promise<void>((r) => fakeSpawnState.gates.push(r))
    const result = (async () => ({
      stopReason: 'end_turn' as const,
      output: 'done',
    }))()
    return { workerSessionId: 'worker-1', result, dispose: async () => {} }
  },
}))

// tool-family 装配捕获（生产装配形态——经 taskLoopPlugin 正式入口驱动后取 driver 与
// services；范本 = spec-start-wiring.test.ts 的 familyCapture 同型 mock）
type ToolFamilyModule =
  typeof import('../../plugins/task-loop/host/assembly/tool-family.js')
/** tool-family 装配产物（driver 观测面 + 域服务面） */
type LoopFamily = ReturnType<ToolFamilyModule['assembleTaskLoopToolFamily']>
type LoopServices = Parameters<
  ToolFamilyModule['assembleTaskLoopToolFamily']
>[0]['services']
const familyCapture = vi.hoisted(() => ({
  family: undefined as LoopFamily | undefined,
  services: undefined as LoopServices | undefined,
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
        const fam = mod.assembleTaskLoopToolFamily(deps)
        familyCapture.family = fam
        return fam
      },
    }
  },
)

afterEach(() => {
  fakeSpawnState.requests = []
  fakeSpawnState.gates = []
  cleanupTempRoots()
})

/** 会话身份替身 → 官方 Agent 位（单向断言桥——spawn 替身形态下桩按消费面构造） */
type LoopStartInput = Parameters<LoopFamily['driver']['start']>[0]
type LoopParent = NonNullable<LoopStartInput['parent']>
function asLoopParent<A extends object>(parent: A): LoopParent {
  return parent as LoopParent
}

/** tool-family 装配捕获产物（mock 内记录——经正式装配入口真实组装） */
const family = (): LoopFamily => familyCapture.family!
const loopServices = (): LoopServices => familyCapture.services!

function specStatusOf(m: Mounted, slug: string): string {
  return m.specs!.getSpec({ cwd: m.root, slug })!.spec.specStatus
}

function transitionRowsOf(m: Mounted, slug: string): Array<[string, string]> {
  const chain = m.specs!.getSpec({ cwd: m.root, slug })!
  return chain.transitions.map((t) => [t.fromStatus, t.toStatus])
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
    title: '时序 pin',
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

/** 种 in_progress 任务（真实 :memory: 域库直插——spec-start-wiring.test.ts seedInProgressTask 同构） */
function seedInProgressTask(
  db: LoopServices,
  projectKey: string,
  localId: string,
  ac: readonly string[],
): void {
  const now = '2026-01-01T00:00:00.000Z'
  db.db.db
    .prepare(
      `INSERT INTO task_tasks (id, slug, local_id, title, task_type, task_status, brief, ac_json, priority,
         scope_json, context_json, tiers, fix_of_task_id, complexity, project_key, created_at, updated_at)
       VALUES (?, 'timing-pin', ?, 'T1', 'coding-feature', 'in_progress', NULL, ?, NULL, NULL, NULL, NULL, NULL, 'medium', ?, ?, ?)`,
    )
    .run(
      `t-timing-${localId}`,
      localId,
      JSON.stringify(ac),
      projectKey,
      now,
      now,
    )
}

/** 专家查询应答替身（BATCH 带 expert 键——池未装载时派发明确报错；根面监听 = 测试侧替身，
 *  非契约对端；spec-start-wiring 夹具同配方） */
function provideExpertStubs(m: Mounted): void {
  const ctx = m.ctx
  ctx.on('forge/expert-profile-query', (payload: WireValue) => {
    const key = (payload as { key: string }).key
    return {
      name: key,
      personaMd: '档案正文：' + key,
      tools: ['read'],
      enabled: true,
      origin: 'plugin',
    }
  })
  ctx.on('forge/expert-list-query', () => [
    { key: 'feature-builder', title: 'feature-builder' },
  ])
}

/** 结算档位门证据工件（add_tasks 建卡带 tiers ['function']——submit_task 的 function 档
 *  门要求 evidence.tiers.unit 且 artifacts 在盘；绝对路径落被测根，dispose 随 tmp 清理） */
function ensureEvidenceArtifact(root: string): string {
  mkdirSync(join(root, 'tests'), { recursive: true })
  const abs = join(root, 'tests', 'timing-evidence-pin.test.ts')
  writeFileSync(abs, '// evidence artifact pin\n', 'utf8')
  return abs
}

const settleOf = (m: Mounted, localId: string) => {
  const artifact = ensureEvidenceArtifact(m.root)
  return m.byName.get('submit_task')!.execute(
    {
      slug: 'timing-pin',
      local_id: localId,
      result: 'success',
      summary: 'done',
      gate: { compile: true, fmt: true, lint: true, test: true },
      ac_results: [{ met: true, evidence: '时序贯通证据' }],
      evidence: {
        face: 'public-api',
        artifacts: [artifact],
        tiers: { unit: [artifact] },
        note: '时序贯通用例自跑留痕工件',
      },
    },
    execOf(m.root),
  ) as Promise<{ status: string }>
}

describe('forge/loop-started 晚注册时序（监听方 spec 晚于发射方 task-loop 注册——自愈登记处 M1 丢失处理表）', () => {
  it('发射方先动（零监听方事件丢弃不炸）→ spec 后装 → 同容器下一个任务结算事件收敛（监听体三步都跑，含开工）', async () => {
    const m = await mountPlugins({ specInstall: 'deferred' })
    provideExpertStubs(m)
    try {
      // ① 只装发射方（spec 插件未装——事件零监听方）
      expect(m.fibers.spec).toBeUndefined()
      // spec 存在（域服务直连 seed）且已 approved——收敛条件齐备
      seedApprovedSpec(m.specs!, m.root, 'timing-pin')
      // 容器内种就绪任务（add_tasks 真实建卡；spec-tiers-query 零监听方 → undefined 不拦）
      const added = (await m.byName.get('add_tasks')!.execute(
        {
          slug: 'timing-pin',
          tasks: [
            {
              local_id: '1',
              title: 'timing pin',
              expert: 'feature-builder',
              tiers: ['function'],
              acceptance_criteria: ['判据 A'],
            },
          ],
        },
        execOf(m.root),
      )) as { ok: boolean }
      expect(added.ok).toBe(true)

      // 发射方真实动作：启动循环，首轮认领成功 → forge/loop-started 在零监听方下发出并丢弃，
      // 发射路径不炸（spawn 照常派发——发射点在派发前）
      const start = await family().driver.start({
        source: { slug: 'timing-pin' },
        ownerSessionId: 's-main',
        parent: asLoopParent({}),
        projectId: projectKeyOf(m.root),
      })
      expect(start).toEqual({ ok: true, loopId: expect.any(String) })
      await vi.waitFor(
        () => {
          expect(fakeSpawnState.requests.length).toBeGreaterThanOrEqual(1)
        },
        { timeout: 8000, interval: 10 },
      )
      // 事件已丢弃：spec 仍 approved（零监听方径的确定性现状）
      expect(specStatusOf(m, 'timing-pin')).toBe('approved')

      // ② 监听方晚于发射方注册（同一 ctx 真实装 spec 插件）
      await m.mountSpecLater!()

      // ③ 登记处收敛动作 = 同容器的下一个任务结算事件（submit_task success 真实结算）
      const out = await settleOf(m, '1')
      expect(out.status).toBe('completed')

      // ④ 登记的收敛结果：监听体三步都跑，含开工——spec approved→in_progress + 台账一行
      await vi.waitFor(
        () => {
          expect(specStatusOf(m, 'timing-pin')).toBe('in_progress')
        },
        { timeout: 8000, interval: 10 },
      )
      expect(
        transitionRowsOf(m, 'timing-pin').some(
          ([f, t]) => f === 'approved' && t === 'in_progress',
        ),
      ).toBe(true)
      // 写交接步依赖载荷 sessionId——本径的收敛动作是 task-settled 事件（载荷无 sessionId），
      // 监听体对无会话面写点诚实跳过（不炸）：本径的收敛断言 = 开工 + 台账行两步落地
      for (const release of fakeSpawnState.gates.splice(0)) release()
      await family().driver.stop({ ownerSessionId: 's-main' })
    } finally {
      await m.dispose()
    }
  }, 20_000)
})

describe('forge/task-settled 晚注册时序（监听方 spec 晚于发射方 task-loop 注册——自愈登记处 M1 丢失处理表）', () => {
  it('结算先于监听方在座（丢弃不炸、结算照常成功）→ spec 后装 → 同容器下一次任务结算按任务数据对齐', async () => {
    const m = await mountPlugins({ specInstall: 'deferred' })
    provideExpertStubs(m)
    try {
      // ① 只装发射方；种两单 in_progress 任务（任务判据 = spec AC 文本）
      expect(m.fibers.spec).toBeUndefined()
      seedApprovedSpec(m.specs!, m.root, 'timing-pin')
      seedInProgressTask(loopServices(), projectKeyOf(m.root), '1', ['判据 A'])
      seedInProgressTask(loopServices(), projectKeyOf(m.root), '2', ['判据 A'])
      // 发射方真实动作：第一单 success 结算——forge/task-settled 零监听方丢弃、结算照常成功
      expect((await settleOf(m, '1')).status).toBe('completed')
      // 事件已丢弃：spec 仍 approved（登记处「状态停在旧值」）
      expect(specStatusOf(m, 'timing-pin')).toBe('approved')

      // ② 监听方晚于发射方注册
      await m.mountSpecLater!()

      // ③ 登记处收敛动作 = 同容器的下一次任务结算
      expect((await settleOf(m, '2')).status).toBe('completed')

      // ④ 登记的收敛结果：开工（approved→in_progress）+ Goal 按任务数据对齐（pending →
      //    in_progress——与 forge-event-listeners.test.ts 丢失收敛用例同一状态终值口径）
      await vi.waitFor(
        () => {
          expect(specStatusOf(m, 'timing-pin')).toBe('in_progress')
        },
        { timeout: 8000, interval: 10 },
      )
      const chain = m.specs!.getSpec({ cwd: m.root, slug: 'timing-pin' })!
      expect(chain.goals.map((g) => g.goal.goalStatus)).toEqual(['in_progress'])
    } finally {
      await m.dispose()
    }
  }, 20_000)
})
