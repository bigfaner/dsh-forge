// 延迟就绪服务面的调用时点现查（AGENTS 1.6 检测永不缓存）：
// registerCollabTools 装配时 userQuestions / agents 两服务缺席（宿主晚于 spec 插件装配才
// provide），装配不失败、工具照常注册；两服务就绪后同一工具定义在调用时点现取到引用——
//   ① 提问通道：装配期缺席时 exit_spec 以 ERR_SPEC_CONFIRM_UNAVAILABLE 拒绝；服务就绪后
//      同一装配的 exit_spec 能发起确认并写入退出；
//   ② 回合边界：装配期缺席时意图立即写入（applies = now）；服务就绪后同一写入经现查
//      得开启回合，意图挂起（applies = next-step，零事件落日志）。
// 替身 ctx 与延迟就绪面仅在测试进程内组合根替换（AGENTS 测试边界）。
import { describe, expect, it } from 'vitest'
import {
  registerCollabTools,
  type CollabStateSource,
} from '../../host/index.js'
import { PendingSpecIntents } from '../../host/collab/pending.js'
import type { ForgeSpecState } from '../../host/collab/projection.js'
import type { SpecToolExecFace } from '../../host/tools/faces.js'
import { taskCardsFaceOf } from '../../host/assembly/task-cards-face.js'
import type { ForgeTasksContainerCardsFace } from '../../host/assembly/task-cards-face.js'

const ACTIVE: ForgeSpecState = { active: true, slug: 'late-service' }
const AGREE_LABEL = '退出 Spec 状态'

/** 延迟就绪替身 ctx：装配时 userQuestions / agents 双缺席，provideLateServices 后补上。 */
function makeLateAssembly() {
  const namedServices = new Map<string, unknown>()
  const registered: string[] = []
  const appended: { type: string; data: ForgeSpecState }[] = []
  let askCalls = 0
  const session: object = {
    append: (type: string, data: ForgeSpecState) =>
      appended.push({ type, data }),
  }
  const ctx: Record<string, unknown> = {
    tools: {
      register: (definition: { name: string }) => {
        registered.push(definition.name)
        return () => {}
      },
    },
    reflect: { get: (name: string) => namedServices.get(name) },
  }
  const collab: CollabStateSource = {
    pending: new PendingSpecIntents(),
    stateOf: () => ACTIVE,
    loggedOf: () => ACTIVE,
  }
  const exec = { agent: { session } } as unknown as SpecToolExecFace
  return {
    ctx,
    namedServices,
    exec,
    session,
    collab,
    registered,
    appended,
    pending: collab.pending,
    askCalls: () => askCalls,
    /** 模拟宿主晚于 spec 插件装配 provide 两服务（提问通道 + 回合边界）。 */
    provideLateServices() {
      namedServices.set('userQuestions', {
        ask: () => {
          askCalls += 1
          return Promise.resolve({
            answers: [
              { id: 'forge-exit-spec-confirm', selected: [AGREE_LABEL] },
            ],
          })
        },
      })
      ctx['agents'] = { turnBoundaryOf: () => ({ openTurnStartSeq: 1 }) }
    },
  }
}

function findTool(
  tools: readonly { name: string }[],
  name: string,
): {
  execute: (args: unknown, exec: SpecToolExecFace) => Promise<unknown>
} {
  const definition = tools.find((tool) => tool.name === name)
  if (definition === undefined) throw new Error(`tool not registered: ${name}`)
  return definition as {
    execute: (args: unknown, exec: SpecToolExecFace) => Promise<unknown>
  }
}

describe('装配后才就绪的服务面，调用时点仍能取到（AGENTS 1.6 检测永不缓存）', () => {
  it('提问通道：装配期缺席按不可用拒绝；服务就绪后同一装配成功发起确认并退出', async () => {
    const t = makeLateAssembly()
    const reg = registerCollabTools(t.ctx, undefined, () => {}, t.collab)
    expect(t.registered).toEqual(['enter_spec', 'exit_spec'])
    const exit = findTool(reg.tools, 'exit_spec')
    // 装配期服务缺席：现查得 undefined → 确认通道不可用拒绝（fail-loud 拒在调用期）
    await expect(exit.execute({}, t.exec)).rejects.toThrow(
      /ERR_SPEC_CONFIRM_UNAVAILABLE/,
    )
    expect(t.askCalls()).toBe(0)
    expect(t.appended).toHaveLength(0)
    // 服务晚于装配就绪：同一工具定义、同一 ctx，调用时点现查取到 ask
    t.provideLateServices()
    const out = (await exit.execute({}, t.exec)) as {
      ok: boolean
      exited: boolean
    }
    expect(out).toMatchObject({ ok: true, exited: true })
    expect(t.askCalls()).toBe(1)
    // agents 同样就绪（开启回合）→ 退出挂起入槽、零事件落日志
    expect(t.appended).toHaveLength(0)
    expect(t.pending.get(t.session)).toEqual({ active: false, slug: null })
    reg.dispose()
  })

  it('回合边界：装配期缺席立即写入；服务就绪后同一写入经现查挂起（零事件落日志）', async () => {
    const t = makeLateAssembly()
    const reg = registerCollabTools(t.ctx, undefined, () => {}, t.collab)
    const enter = findTool(reg.tools, 'enter_spec')
    // 装配期 agents 缺席：现查降级为无开启回合 → 意图立即写入
    const before = (await enter.execute({}, t.exec)) as { applies: string }
    expect(before.applies).toBe('now')
    expect(t.appended).toHaveLength(1)
    // 服务晚于装配就绪：再次写入时点现查得开启回合 → 意图挂起、零事件落日志
    t.provideLateServices()
    const after = (await enter.execute({}, t.exec)) as { applies: string }
    expect(after.applies).toBe('next-step')
    expect(t.appended).toHaveLength(1) // 未新增事件
    expect(t.pending.get(t.session)).toEqual({ active: true, slug: null })
    reg.dispose()
  })
})

describe('任务卡守卫缝的调用时点现查（taskCardsFaceOf——AGENTS 1.6 检测永不缓存）', () => {
  /** forgeTasks 具名服务替身（listTasks 窄面——接口级替身，零真实 task-loop 组装）。 */
  function makeCardsFace(calls: string[]): ForgeTasksContainerCardsFace {
    return {
      listTasks: (query) => {
        calls.push(`${query.projectKey}#${query.slug}`)
        return Promise.resolve([])
      },
    }
  }

  it('装配期 forgeTasks 缺席 → 现查 undefined；服务晚于装配就绪后同一闭包取到 face（调用期现查）', async () => {
    const t = makeLateAssembly()
    const taskCardsOf = taskCardsFaceOf(t.ctx)
    // 装配期服务缺席：现查 undefined（face 缺席 → 删除守卫按 service-absent fail-closed）
    expect(taskCardsOf()).toBeUndefined()
    // 服务晚于装配就绪：同一闭包、同一 ctx，调用时点现查取到窄面且 query 透传
    const calls: string[] = []
    t.namedServices.set('forgeTasks', makeCardsFace(calls))
    const face = taskCardsOf()
    expect(face?.listTasks).toBeTypeOf('function')
    await face?.listTasks({ projectKey: 'p-key', slug: 's1' })
    expect(calls).toEqual(['p-key#s1'])
    // 重复现查直达同一服务引用（窄面 = 服务本体，无包装缓存层）
    expect(taskCardsOf()).toBe(face)
  })

  it('forgeTasks 劣形（listTasks 非函数）→ undefined 诚实降级；取法抛错 → undefined 不外泄', () => {
    const t = makeLateAssembly()
    const taskCardsOf = taskCardsFaceOf(t.ctx)
    t.namedServices.set('forgeTasks', { addTask: () => {} })
    expect(taskCardsOf()).toBeUndefined()
    t.namedServices.set('forgeTasks', null)
    expect(taskCardsOf()).toBeUndefined()
    // reflect.get 抛错（卸载竞态等）→ undefined，异常不外泄
    t.namedServices.clear()
    t.ctx['reflect'] = {
      get: () => {
        throw new Error('ctx 卸载竞态')
      },
    }
    expect(taskCardsOf()).toBeUndefined()
  })
})
