// 生产装配路径单测（bug 14984d4f——「单测桩路径 ≠ 生产装配路径」封口）：既有单测注入
// 桩 spawn，桩绿不证真机——本文件走**真装配链**：真实 faces 档案取用缝（resolver）→
// 真实 WorkerDispatchProfile 投影（faces 装配同源）→
// 真实 spawnClaimed 组装（workerAgentOptionsOf + reconcileWorkerReasoning）→ 真实
// createInProcessDriverSpawn 适配层 → 上游 startInProcessRun 请求捕获。仅上游官方包
// 边界（外部依赖装配面，正本 docs/conventions/external-dependency-verification.md）以
// 模块 mock 替身捕获请求——真机端到端取证归 worker-provisioning 旅程（1.13 闭环）。
// 断言面：档案 provider+model 成对在场时，settings.worker 缺席不拦截——agentOptions
// 路由对必须抵达上游请求（真机此前整链回退 inherit 的装配丢失位，此测试即红）。
import { describe, expect, it, vi } from 'vitest'
import { SessionId } from '@deepseek-ai/dsh-session'
import type {
  ResolvedSubagentStartRequest,
  SubagentRun,
} from '@deepseek-ai/dsh-subagent'
import { agentStubOf } from '../support/assembly-ctx.js'
import type { AgentStubSpec } from '../support/assembly-ctx.js'
import type { ForgePluginEvent } from '@dsh-forge/lib-api/dto/forge'
import {
  FORGE_EXPERT_PROFILE_QUERY,
  type PluginEventEmit,
} from '@dsh-forge/lib-api/plugin-events'
import type { TasksService } from '../../host/domain/tasks/service.js'
import type { TaskSnapshot } from '../../host/domain/tasks/types.js'
import {
  createExpertProfileResolver,
  queryExpertProfileOrThrow,
  resolveWorkerProfile as resolveWorkerRouteProfile,
} from '../../host/faces.js'
import type { ExpertProfile } from '@dsh-forge/lib-api/expert-squad'
import { createInProcessDriverSpawn } from '../../host/spawn/in-process-driver.js'
import { spawnClaimed } from '../../host/dispatch-core/index.js'
import type {
  ClaimedDispatch,
  DispatchCoreDeps,
  DispatchCoreExec,
  DispatchChainScope,
  SpawnWorkerHandle,
} from '../../host/dispatch-core/index.js'

// 上游官方包边界替身：捕获 startInProcessRun 请求（断言锚）；run 形状满足本缝消费面
// （id / localAgent.session.header.createdAt 目录事实 / result / dispose）。
const upstreamRequests: ResolvedSubagentStartRequest[] = []
vi.mock('@deepseek-ai/dsh-subagent-in-process-driver', () => ({
  startInProcessRun: async (
    request: ResolvedSubagentStartRequest,
  ): Promise<SubagentRun> => {
    upstreamRequests.push(request)
    return {
      id: SessionId('child-route-1'),
      localAgent: agentStubOf({ id: 'child-route-1', createdAt: 1 }),
      result: Promise.resolve({ stopReason: 'completed', output: [] }),
      dispose: async () => {},
    }
  },
}))

function snapshot(): TaskSnapshot {
  return {
    taskId: 't-route-1',
    slug: 'feat-route',
    localId: '1.1',
    title: '路由钉住任务',
    taskType: 'coding-fix',
    taskStatus: 'pending',
    brief: '生产装配路径探针',
    breaking: false,
    complexity: 'low',
    createdAt: '2026-10-29T00:00:00.000Z',
    updatedAt: '2026-10-29T00:00:00.000Z',
  }
}

/** 专家档案查询替身（forge/expert-profile-query serial 发射面——answer 回档案对象 /
 *  { miss: … }，undefined = 无应答即池未装载；M2 experts 事件化——真实装配链只经查询
 *  事件取档案，experts 服务键零读取） */
type ExpertQueryAnswer =
  | ExpertProfile
  | { readonly miss: 'not-found' | 'disabled' }
  | undefined

function profileQueryEmit(
  answer: (key: string) => ExpertQueryAnswer,
): PluginEventEmit {
  return (event, payload) =>
    event === FORGE_EXPERT_PROFILE_QUERY
      ? answer((payload as { key: string }).key)
      : undefined
}

/** 真实装配链构建（模块④ 装配同构：resolver → resolveWorkerProfile 路由档 → spawnClaimed deps.spawn = 真适配层）。
 *  ids 可换 guard/slug/taskId——spawnFailed 防线的连续失败计数按 guardKey+taskKey 键控，
 *  断言失败路径的用例须各用独立键，避免跨用例触发退避 ×3 的 halted 分支。 */
function buildProductionChain(
  entries: { provider?: string; model?: string } | undefined,
  answer?: (key: string) => ExpertQueryAnswer,
  ids?: { guardKey?: string; slug?: string; taskId?: string },
  parentGet?: NonNullable<AgentStubSpec['get']>,
  globalToolNames?: () => readonly string[],
) {
  const resolver = createExpertProfileResolver({
    emit: profileQueryEmit(
      answer ??
        ((key: string): ExpertQueryAnswer => ({
          name: key,
          title: key,
          description: `档案正文：${key}`,
          personaMd: `档案正文：${key}`,
          tools: ['read'],
          skills: [],
          ...entries,
        })),
    ),
  })
  // 模块④ 装配同构关键位：路由档位解析缝（expertsOf 现查缝——缺席 = generic 兜底档）
  const resolveWorkerProfile = (expertKey?: string) =>
    resolveWorkerRouteProfile(
      { expertsOf: () => resolver, parentAgentOptions: () => undefined },
      expertKey,
    )
  const events: ForgePluginEvent[] = []
  const tasks = Object.assign(Object.create(null) as TasksService, {
    recordSpawn: async () => {},
  })
  const deps: DispatchCoreDeps = {
    tasks,
    events: {
      emit: (e) => events.push(e),
      prepare: async () => {},
      dirOf: () => undefined,
      remember: () => {},
    },
    // 装配同构关键位：resolveWorkerProfile 注入（index.ts 同名依赖——漏注入即真机
    // inherit 丢失位形态，本测试自身曾红证）
    ...(resolveWorkerProfile !== undefined ? { resolveWorkerProfile } : {}),
    ...(globalToolNames !== undefined ? { globalToolNames } : {}),
    spawn: createInProcessDriverSpawn(),
  }
  const exec: DispatchCoreExec = {
    attribution: {},
    parent: agentStubOf({
      id: 'owner-1',
      append: () => {},
      ...(parentGet !== undefined ? { get: parentGet } : {}),
    }),
    signal: new AbortController().signal,
    verb: 'run-dag-tasks',
  }
  const scope: DispatchChainScope = {
    sessionId: 'owner-1',
    projectId: 'p-1',
    guardKey: 'loop-1',
    source: { slug: 'feat-route' },
  }
  const claimed: ClaimedDispatch = {
    kind: 'claimed',
    task: {
      ...snapshot(),
      slug: ids?.slug ?? 'feat-route',
      taskId: ids?.taskId ?? 't-route-1',
    },
    digest: 'digest-route-1',
    dispatchPrompt: '派发简报全文',
    persona: 'PERSONA-MATRIX',
    reclaimed: false,
    expertKey: 'bug-hunter',
  }
  return {
    deps,
    exec,
    scope: { ...scope, guardKey: ids?.guardKey ?? scope.guardKey },
    claimed,
    events,
  }
}

/** spawnClaimed → 句柄 result 收口（阻塞至 worker 终态，结算零悬挂） */
async function runSpawn(
  deps: DispatchCoreDeps,
  exec: DispatchCoreExec,
  scope: DispatchChainScope,
  claimed: ClaimedDispatch,
): Promise<SpawnWorkerHandle> {
  const stage = await spawnClaimed(deps, exec, claimed, { scope })
  if (!stage.ok) throw new Error(`spawn 失败：${JSON.stringify(stage.failure)}`)
  return stage.handle
}

describe('生产装配路径（真实 resolver → 投影 → spawnClaimed → 真适配层 → 上游请求）', () => {
  it('bug 14984d4f：档案 provider+model 成对在场 + settings.worker 缺席 → 路由对抵达上游 startInProcessRun 请求（不回落 inherit）', async () => {
    const { deps, exec, scope, claimed } = buildProductionChain({
      provider: 'deepseek-official',
      model: 'deepseek-flash',
    })
    const handle = await runSpawn(deps, exec, scope, claimed)
    expect(handle.workerSessionId).toBe('child-route-1')
    await handle.dispose()
    expect(upstreamRequests).toHaveLength(1)
    const req = upstreamRequests[0]!
    // 定罪面：装配丢失位（真机此前整链 inherit）在真实链上必须携带显式路由对
    expect(req.agentOptions).toEqual({
      provider: 'deepseek-official',
      model: 'deepseek-flash',
    })
    // persona / dispatchPrompt 全文照常抵达（档案本体既有取证面不回退）
    expect(req.persona).toBe('PERSONA-MATRIX')
    expect(req.prompt).toEqual([{ type: 'text', text: '派发简报全文' }])
  })

  it('审计同源：task-spawned 事件 model = 显式路由（非 inherit——循环审计由此可判）', async () => {
    const { deps, exec, scope, claimed, events } = buildProductionChain({
      provider: 'deepseek-official',
      model: 'deepseek-flash',
    })
    const handle = await runSpawn(deps, exec, scope, claimed)
    await handle.dispose()
    const spawned = events.find((e) => e.type === 'task-spawned') as {
      payload: { model: string; workerSessionId: string }
    }
    expect(spawned.payload.model).toBe('deepseek-flash')
    expect(spawned.payload.workerSessionId).toBe('child-route-1')
  })

  it('档案无路由字段 + settings 缺席 = 形态兼容回退：上游请求零 agentOptions 键（inherit 语义显式可判）', async () => {
    const { deps, exec, scope, claimed } = buildProductionChain(undefined)
    const handle = await runSpawn(deps, exec, scope, claimed)
    await handle.dispose()
    const req = upstreamRequests[upstreamRequests.length - 1]!
    expect('agentOptions' in req).toBe(false)
  })

  it('bug 92d642c2：组装面守卫抛错（essentials 注册缺损）折入 spawnFailed 防线 DTO——不炸 spawnClaimed 调用方', async () => {
    // 父会话工具投影在场但缺管线必备（真机注册缺损形态——plugin-forge 工具注册中断后残留）
    const { deps, exec, scope, claimed } = buildProductionChain(
      {
        provider: 'deepseek-official',
        model: 'deepseek-flash',
      },
      undefined,
      undefined,
      (name: string) =>
        name === 'tools'
          ? { schemas: () => [{ name: 'add_tasks' }, { name: 'read' }] } // submit_task 等动词缺席
          : undefined,
    )
    const upstreamBefore = upstreamRequests.length
    const stage = await spawnClaimed(deps, exec, claimed, { scope })
    expect(stage.ok).toBe(false)
    if (stage.ok) return
    if (!('ok' in stage.failure)) throw new Error('halted 不在此径可达')
    expect(stage.failure.code).toBe('ERR_SPAWN_FAILED')
    expect(stage.failure.message).toContain(
      'pipeline essential tools not registered',
    )
    // deps.spawn 未被触达（组装拒绝先于 spawn——零资源留下）
    expect(upstreamRequests).toHaveLength(upstreamBefore)
  })

  it('bug 92d642c2 真机定谳：探针为子域投影（缺官方金丝雀 read）= 不可信——不断言不裁剪，spawn 照常（Mac/Win 全新构建双双复现的假阳性根因）', async () => {
    // 真机 child 投影实测形态（循环 halt 问询原文）：仅 9 个 expert 域工具，零官方工具
    const { deps, exec, scope, claimed } = buildProductionChain(
      {
        provider: 'deepseek-official',
        model: 'deepseek-flash',
      },
      undefined,
      undefined,
      (name: string) =>
        name === 'tools'
          ? {
              schemas: () => [
                { name: 'delegate_expert' },
                { name: 'recruit_expert' },
                { name: 'update_expert' },
                { name: 'rename_expert' },
                { name: 'enable_expert' },
                { name: 'disable_expert' },
                { name: 'list_experts' },
                { name: 'list_tools' },
                { name: 'list_skills' },
              ],
            }
          : undefined,
    )
    const upstreamBefore = upstreamRequests.length
    const stage = await spawnClaimed(deps, exec, claimed, { scope })
    // 子域探针不可信 → 回落不裁剪不断言——spawn 正常发起（真链回归 e6669a50 前形态）
    expect(stage.ok).toBe(true)
    if (stage.ok) await stage.handle.dispose()
    expect(upstreamRequests.length).toBeGreaterThan(upstreamBefore)
  })

  it('bug 92d642c2 根因层：globalToolNames 全局视图在场 = 求交基准优先——受限会话派发也拿正确收窄（essentials 断言过、allow 含管线必备）', async () => {
    // 发起会话被 restrict 收窄为 9 枚 expert 域工具（真机形态）+ 装配期全局视图
    //（插件 ctx.tools 无作用域面——官方工具 + forge 管线动词全在）
    const restrictedSessionView = (name: string) =>
      name === 'tools'
        ? {
            schemas: () => [
              { name: 'delegate_expert' },
              { name: 'recruit_expert' },
              { name: 'update_expert' },
              { name: 'rename_expert' },
              { name: 'enable_expert' },
              { name: 'disable_expert' },
              { name: 'list_experts' },
              { name: 'list_tools' },
              { name: 'list_skills' },
            ],
          }
        : undefined
    const { deps, exec, scope, claimed } = buildProductionChain(
      {
        provider: 'deepseek-official',
        model: 'deepseek-flash',
      },
      undefined,
      undefined,
      restrictedSessionView,
      () => [
        'read',
        'write',
        'pwsh',
        'todo_write',
        'submit_task',
        'query_task',
        'dispatch_task',
        'list_tasks_placeholder',
      ],
    )
    const upstreamBefore = upstreamRequests.length
    const stage = await spawnClaimed(deps, exec, claimed, { scope })
    // 全局视图优先 → essentials 断言以全局视图判定（全在 → 零抛错）+ allow 以全局视图求交
    // （含 submit_task——worker 结算链保底不再被受限视图剔除）
    expect(stage.ok).toBe(true)
    if (!stage.ok) return
    await stage.handle.dispose()
    expect(upstreamRequests.length).toBeGreaterThan(upstreamBefore)
    const req = upstreamRequests[upstreamRequests.length - 1]!
    expect(req.toolFilter?.allow).toContain('submit_task')
    expect(req.toolFilter?.allow).toContain('read') // 档案 tools ∪ essentials ∩ 全局视图
    expect(req.toolFilter?.allow).not.toContain('delegate_expert') // 子域采样未参与求交
  })

  it('M2 任务 10：任务指定键但专家池未装载（查询无应答）→ 派发明确报错（spawnFailed 折入，文案含「专家池未装载」）', async () => {
    // expert-squad 不在场的真实形态：serial 查询无应答（独立 guard/slug——spawnFailed
    // 防线计数跨用例不串）
    const upstreamBefore = upstreamRequests.length
    const { deps, exec, scope, claimed } = buildProductionChain(
      undefined,
      () => undefined,
      {
        guardKey: 'loop-pool-absent',
        slug: 'feat-pool-absent',
        taskId: 't-pool-1',
      },
    )
    const stage = await spawnClaimed(deps, exec, claimed, { scope })
    expect(stage.ok).toBe(false)
    if (stage.ok) return
    if (!('ok' in stage.failure)) throw new Error('halted 不在此径可达')
    const message = stage.failure.message
    expect(message).toContain('专家池未装载')
    expect(message).toContain('bug-hunter')
    expect(upstreamRequests).toHaveLength(upstreamBefore) // 未触达上游 spawn
  })

  it('M2 任务 10：键不存在与键已禁用两态报错各自可区分（文案含键名与各自判定词）', async () => {
    const notFound = buildProductionChain(
      undefined,
      () => ({ miss: 'not-found' }),
      {
        guardKey: 'loop-not-found',
        slug: 'feat-not-found',
        taskId: 't-nf-1',
      },
    )
    const stageNotFound = await spawnClaimed(
      notFound.deps,
      notFound.exec,
      notFound.claimed,
      { scope: notFound.scope },
    )
    expect(stageNotFound.ok).toBe(false)
    const msgNotFound =
      stageNotFound.ok === false && 'ok' in stageNotFound.failure
        ? stageNotFound.failure.message
        : ''
    expect(msgNotFound).toContain('bug-hunter')
    expect(msgNotFound).toContain('不存在')

    const disabled = buildProductionChain(
      undefined,
      () => ({
        miss: 'disabled',
      }),
      {
        guardKey: 'loop-disabled',
        slug: 'feat-disabled',
        taskId: 't-dis-1',
      },
    )
    const stageDisabled = await spawnClaimed(
      disabled.deps,
      disabled.exec,
      disabled.claimed,
      { scope: disabled.scope },
    )
    expect(stageDisabled.ok).toBe(false)
    const msgDisabled =
      stageDisabled.ok === false && 'ok' in stageDisabled.failure
        ? stageDisabled.failure.message
        : ''
    expect(msgDisabled).toContain('bug-hunter')
    expect(msgDisabled).toContain('已禁用')
    expect(msgDisabled).not.toBe(msgNotFound)
  })

  it('resolver 三态单测（queryExpertProfileOrThrow）：三 kind 与三文案互异可判别', async () => {
    const poolAbsent = queryExpertProfileOrThrow(
      profileQueryEmit(() => undefined),
      'bug-hunter',
    )
    await expect(poolAbsent).rejects.toMatchObject({
      name: 'ExpertUnavailableError',
      kind: 'pool-absent',
    })
    const notFound = queryExpertProfileOrThrow(
      profileQueryEmit(() => ({ miss: 'not-found' })),
      'bug-hunter',
    )
    await expect(notFound).rejects.toMatchObject({
      name: 'ExpertUnavailableError',
      kind: 'not-found',
    })
    const disabled = queryExpertProfileOrThrow(
      profileQueryEmit(() => ({ miss: 'disabled' })),
      'bug-hunter',
    )
    await expect(disabled).rejects.toMatchObject({
      name: 'ExpertUnavailableError',
      kind: 'disabled',
    })
    const messages = await Promise.allSettled([
      poolAbsent,
      notFound,
      disabled,
    ]).then((rs) =>
      rs.map(
        (r) =>
          (r.status === 'rejected' ? (r.reason as Error).message : '') ?? '',
      ),
    )
    expect(new Set(messages).size).toBe(3)
    expect(messages.every((m) => m.includes('bug-hunter'))).toBe(true)
  })
})
