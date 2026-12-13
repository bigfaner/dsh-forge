// 延迟就绪服务面的调用时点现查（AGENTS 1.6 检测永不缓存）：
// registerCollabTools 装配时 userQuestions / agents 两服务缺席（宿主晚于 spec 插件装配才
// provide），装配不失败、工具照常注册；两服务就绪后同一工具定义在调用时点现取到引用——
//   ① 提问通道：装配期缺席时 exit_spec 以 ERR_SPEC_CONFIRM_UNAVAILABLE 拒绝；服务就绪后
//      同一装配的 exit_spec 能发起确认并写入退出；
//   ② 回合边界：装配期缺席时意图立即写入（applies = now）；服务就绪后同一写入经现查
//      得开启回合，意图挂起（applies = next-step，零事件落日志）。
// 替身 ctx 与延迟就绪面仅在测试进程内组合根替换（AGENTS 测试边界）。
import { describe, expect, it } from 'vitest'
import { SessionId } from '@deepseek-ai/dsh-session'
import type { Events } from '@deepseek-ai/cordis'
import {
  registerCollabTools,
  type CollabStateSource,
} from '../../host/index.js'
import { PendingSpecIntents } from '../../host/collab/pending.js'
import { FORGE_SPEC_EVENT_TYPE, type ForgeSpecState } from '../../host/collab/projection.js'
import { taskCardsFaceOf } from '../../host/assembly/task-cards-face.js'
import type { SpecAskFace, SpecHostContext } from '../../host/faces.js'
import type { TaskCardsQueryInput } from '@dsh-forge/lib-api/plugin-events'
import {
  createExecSession,
  findToolByName,
  toolExecFace,
  turnBoundaryFace,
} from '../support/index.js'

const ACTIVE: ForgeSpecState = { active: true, slug: 'late-service' }
const AGREE_LABEL = '退出 Spec 状态'

type LateServiceFace =
  | SpecAskFace
  | SpecHostContext['agents']


/** 延迟就绪替身 ctx：装配时 userQuestions / agents 双缺席，provideLateServices 后补上。 */
function makeLateAssembly() {
  const namedServices = new Map<string, LateServiceFace>()
  const registered: string[] = []
  const session = createExecSession('late-service')
  const appended = (): ForgeSpecState[] =>
    session
      .snapshotEvents()
      .filter((event) => event.type === FORGE_SPEC_EVENT_TYPE)
      .map((event) => event.data as ForgeSpecState)
  let askCalls = 0
  let agents = turnBoundaryFace()
  const ctx: SpecHostContext = {
    tools: {
      register: (definition) => {
        registered.push(definition.name)
        return () => {}
      },
      get: () => undefined,
    },
    systemPrompt: { section: () => () => {} },
    workspaceRegistry: { list: () => [], get: () => undefined },
    get agents() {
      return agents
    },
    sessionProjections: {
      register: async () => ({ stateOf: () => ACTIVE }),
    },
    get: (name: string) => namedServices.get(name),
  }
  const collab: CollabStateSource = {
    pending: new PendingSpecIntents(),
    stateOf: () => ACTIVE,
    loggedOf: () => ACTIVE,
  }
  const exec = toolExecFace({
    agent: { id: SessionId('late-svc-agent'), session },
  })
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
      agents = turnBoundaryFace(1)
    },
  }
}

describe('装配后才就绪的服务面，调用时点仍能取到（AGENTS 1.6 检测永不缓存）', () => {
  it('提问通道：装配期缺席按不可用拒绝；服务就绪后同一装配成功发起确认并退出', async () => {
    const t = makeLateAssembly()
    const reg = registerCollabTools(t.ctx, undefined, () => {}, t.collab)
    expect(t.registered).toEqual(['enter_spec', 'exit_spec'])
    const exit = findToolByName(reg.tools, 'exit_spec')
    // 装配期服务缺席：现查得 undefined → 确认通道不可用拒绝（fail-loud 拒在调用期）
    await expect(exit.execute({}, t.exec)).rejects.toThrow(
      /ERR_SPEC_CONFIRM_UNAVAILABLE/,
    )
    expect(t.askCalls()).toBe(0)
    expect(t.appended()).toHaveLength(0)
    // 服务晚于装配就绪：同一工具定义、同一 ctx，调用时点现查取到 ask
    t.provideLateServices()
    const out = (await exit.execute({}, t.exec)) as {
      ok: boolean
      exited: boolean
    }
    expect(out).toMatchObject({ ok: true, exited: true })
    expect(t.askCalls()).toBe(1)
    // agents 同样就绪（开启回合）→ 退出挂起入槽、零事件落日志
    expect(t.appended()).toHaveLength(0)
    expect(t.pending.get(t.session)).toEqual({ active: false, slug: null })
    reg.dispose()
  })

  it('回合边界：装配期缺席立即写入；服务就绪后同一写入经现查挂起（零事件落日志）', async () => {
    const t = makeLateAssembly()
    const reg = registerCollabTools(t.ctx, undefined, () => {}, t.collab)
    const enter = findToolByName(reg.tools, 'enter_spec')
    // 装配期 agents 缺席：现查降级为无开启回合 → 意图立即写入
    const before = (await enter.execute({}, t.exec)) as { applies: string }
    expect(before.applies).toBe('now')
    expect(t.appended()).toHaveLength(1)
    // 服务晚于装配就绪：再次写入时点现查得开启回合 → 意图挂起、零事件落日志
    t.provideLateServices()
    const after = (await enter.execute({}, t.exec)) as { applies: string }
    expect(after.applies).toBe('next-step')
    expect(t.appended()).toHaveLength(1) // 未新增事件
    expect(t.pending.get(t.session)).toEqual({ active: true, slug: null })
    reg.dispose()
  })
})

describe('任务卡守卫缝：forge/task-cards-query 现发闭包（AGENTS 1.6 现发不缓存）', () => {
  /** serial 假面（测试侧组合根——记录接线事件名与入参，按脚本回值） */
  type SerialResponder = (input: {
    projectKey: string
    slug: string
  }) => readonly { readonly localId: string }[] | string | undefined

  function makeSerial(respond: SerialResponder): {
    serial: SpecHostContext['serial']
    events: string[]
  } {
    const events: string[] = []
    type SerialReturn<K extends keyof Events> = Promise<
      ReturnType<Events[K]> extends Promise<infer S> ? S : ReturnType<Events[K]>
    >
    const serial = (<K extends keyof Events>(
      event: K,
      ...args: Parameters<Events[K]>
    ): SerialReturn<K> => {
      events.push(String(event))
      const input = args[0] as TaskCardsQueryInput | undefined
      return Promise.resolve(
        respond({
          projectKey: input?.projectKey ?? '',
          slug: input?.slug ?? '',
        }),
      ) as SerialReturn<K>
    }) as SpecHostContext['serial']
    return { serial, events }
  }

  it('ctx.serial 缺席（非 cordis 宿主）→ listTasks 归 undefined（service-absent 同口径，不抛）', async () => {
    const taskCardsOf = taskCardsFaceOf({})
    const cards = await taskCardsOf().listTasks({
      projectKey: 'p-key',
      slug: 's1',
    })
    expect(cards).toBeUndefined()
  })

  it('无应答（serial 回 undefined）→ undefined，入参 { projectKey, slug } 原样透传', async () => {
    const serial = makeSerial(() => undefined)
    const taskCardsOf = taskCardsFaceOf(serial)
    expect(
      await taskCardsOf().listTasks({ projectKey: 'p-key', slug: 's1' }),
    ).toBeUndefined()
    expect(serial.events).toEqual(['forge/task-cards-query'])
  })

  it('劣形应答（非行数组）→ undefined（lib 良构谓词降级）', async () => {
    const serial = makeSerial(() => 'not-an-array')
    const taskCardsOf = taskCardsFaceOf(serial)
    expect(
      await taskCardsOf().listTasks({ projectKey: 'p-key', slug: 's1' }),
    ).toBeUndefined()
  })

  it('良构行数组透传（含 [] 零卡合法答复）；闭包每次调用重建——face 无缓存层', async () => {
    const serial = makeSerial((input) =>
      input.slug === 's1' ? [{ localId: '1.1' }] : [],
    )
    const taskCardsOf = taskCardsFaceOf(serial)
    const face = taskCardsOf()
    expect(face.listTasks).toBeTypeOf('function')
    expect(await face.listTasks({ projectKey: 'p-key', slug: 's1' })).toEqual([
      { localId: '1.1' },
    ])
    expect(
      await face.listTasks({ projectKey: 'p-key', slug: 'empty' }),
    ).toEqual([])
    // 重复调用重取 face：闭包产物形态稳定（每次现发，无服务快照缓存）
    expect(taskCardsOf().listTasks).toBeTypeOf('function')
  })
})
