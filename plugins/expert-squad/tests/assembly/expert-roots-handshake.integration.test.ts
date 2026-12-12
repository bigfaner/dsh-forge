// 双向握手集成（M2 experts 事件化——spec AC）：
//   ① 声明方（forge 真模块）先装载与 expert-squad 先装载两种顺序下档案都登记成功；
//   ② 同一声明方对同一目录的重复声明只登记一次（幂等）；
//   ③ expert-profile-query / expert-list-query 应答面：键存在回档案、键不存在
//      { miss:'not-found' }、清单回键与标题清单。
// 机械：forge 声明方真模块 + expert-squad 真装配（expertSquadPlugin）在同一 fake 事件
// 总线上对接（emit = serial 同形——同步派发、取首个非空应答；on 挂接）。登记真值断言
// = experts 服务 list 的 instanceId（`@dsh-forge/forge#键`——插件名登记证据）+
// sourcePath（forge 随包 experts/ 目录——目录登记证据），即 registry 含 (插件名, 目录)
// 条目。storage/tools 缺席 = 既定降级路径（内存态）。
import { afterEach, describe, expect, it } from 'vitest'
import type { FetchRouteLike } from '../../host/routes.js'
import expertSquadPlugin from '../../host/index.js'
import { EXPERTS_SERVICE_KEY } from '@dsh-forge/lib-api/expert-squad'
import { declareBuiltinExpertsRoot } from '../../../forge/host/index.js'
import {
  FORGE_EXPERT_LIST_QUERY,
  FORGE_EXPERT_PROFILE_QUERY,
  type ExpertListRow,
  type ExpertProfileMiss,
  type PluginEventEmit,
  type PluginEventOn,
} from '@dsh-forge/lib-api/plugin-events'
import type { ExpertProfile } from '@dsh-forge/lib-api/expert-squad'
import type { ExpertsService } from '../../host/registry.js'

const FORGE_PACKAGE = '@dsh-forge/forge'
/** forge 随包名册代表键（roster 6 键之一——键集基数由 forge 包装配序集成测试钉）。 */
const PROBE_KEY = 'code-master'

/** fake 事件总线：emit = serial 同形（同步派发、取首个非空应答——含 Promise）；on 挂接。 */
function makeBus(): { on: PluginEventOn; emit: PluginEventEmit } {
  const listeners = new Map<string, Array<(payload: unknown) => unknown>>()
  const on: PluginEventOn = (event, listener) => {
    const list = listeners.get(event) ?? []
    list.push(listener)
    listeners.set(event, list)
    return () => {
      const at = list.indexOf(listener)
      if (at >= 0) list.splice(at, 1)
    }
  }
  const emit: PluginEventEmit = async (event, payload) => {
    for (const listener of listeners.get(event) ?? []) {
      const response = await listener(payload)
      if (response !== undefined && response !== null && response !== false)
        return response
    }
    return undefined
  }
  return { on, emit }
}

/** expert-squad 装配（storage/tools 缺席降级路径），回收 experts 服务捕获与装配 effect。 */
async function bootSquad(bus: {
  on: PluginEventOn
  emit: PluginEventEmit
}): Promise<{ experts: ExpertsService; effects: Array<() => unknown> }> {
  let experts: ExpertsService | undefined
  const effects: Array<() => unknown> = []
  const onFace = bus.on as unknown as (
    event: string,
    listener: (...args: unknown[]) => unknown,
  ) => unknown
  await expertSquadPlugin({
    connection: {
      fetch: {
        register: (_route: FetchRouteLike): unknown => undefined,
      },
    },
    reflect: {
      provide: (name: string, value: unknown): unknown => {
        if (name === EXPERTS_SERVICE_KEY) experts = value as ExpertsService
        return () => {}
      },
    },
    on: onFace,
    events: { on: onFace },
    emit: bus.emit as unknown as (event: string, ...args: unknown[]) => unknown,
    effect: (dispose: () => unknown): unknown => {
      effects.push(dispose)
      return undefined
    },
    // ExpertSquadCtx 窄面无 reflect 位——测试侧捕获 experts 服务的探针面
  } as unknown as Parameters<typeof expertSquadPlugin>[0])
  if (experts === undefined) throw new Error('experts 服务未 provide')
  return { experts, effects }
}

async function pollUntil(
  probe: () => boolean,
  what: string,
  dump?: () => string,
): Promise<void> {
  const deadline = Date.now() + 8000
  for (;;) {
    if (probe()) return
    if (Date.now() > deadline)
      throw new Error(
        `等待超时：${what}（registry 换代链未收敛）${dump ? `——${dump()}` : ''}`,
      )
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
}

describe.each([
  ['形态A——声明方先装载（expert-roots-request 补发收敛）', 'declarer-first'],
  ['形态B——expert-squad 先装载（声明直中监听）', 'squad-first'],
])('expert-roots 双向握手集成——%s', (_label, mode) => {
  let squadEffects: Array<() => unknown> = []

  afterEach(async () => {
    // 先 disposer（关 watcher）再收尾（同 assemble.test 顺序纪律）
    for (const effect of squadEffects) {
      const dispose = effect()
      if (typeof dispose === 'function') await dispose()
    }
    squadEffects = []
  })

  it('声明登记成功且 registry 含 (插件名, 目录) 条目；重复声明幂等', async () => {
    const bus = makeBus()
    if (mode === 'declarer-first') {
      // 形态A：声明先发（expert-squad 未装即无人接收——emit 分发语义），forge 的
      // expert-roots-request 补发监听由 expert-squad 启动广播触发而收敛
      declareBuiltinExpertsRoot({ emit: bus.emit, on: bus.on })
    }
    const { experts, effects } = await bootSquad(bus)
    squadEffects = effects
    if (mode === 'squad-first') {
      // 形态B：expert-squad 先装（登记监听已挂），声明方后装载直接命中监听
      declareBuiltinExpertsRoot({ emit: bus.emit, on: bus.on })
    }

    // registry 含 (插件名, 目录) 条目：instanceId = 插件名#键、sourcePath 落随包目录
    const forgeHits = (): number =>
      experts
        .list({ includeDisabled: true })
        .filter((entry) => entry.instanceId.startsWith(`${FORGE_PACKAGE}#`))
        .length
    await pollUntil(
      () =>
        experts
          .list({ includeDisabled: true })
          .some(
            (entry) =>
              entry.instanceId === `${FORGE_PACKAGE}#${PROBE_KEY}` &&
              entry.sourcePath
                .replace(/\\/g, '/')
                .includes('/plugins/forge/experts/'),
          ),
      '声明收敛（registry 换代可见）',
      () =>
        JSON.stringify(
          experts
            .list({ includeDisabled: true })
            .map((e) => [e.instanceId, e.sourcePath]),
        ),
    )
    expect(forgeHits()).toBe(6) // forge 随包名册整目录登记（键集基数归 forge 包测试钉）

    // 重复声明幂等：同 (插件名, 目录) 再声明仍恰一份登记（换代后无翻倍）
    declareBuiltinExpertsRoot({ emit: bus.emit, on: bus.on })
    await pollUntil(() => forgeHits() === 6, '重复声明幂等收敛')
    expect(forgeHits()).toBe(6)

    // 查询应答面：键存在回档案对象；键不存在回 { miss:'not-found' }
    const profile = (await bus.emit(FORGE_EXPERT_PROFILE_QUERY, {
      key: PROBE_KEY,
    })) as ExpertProfile | ExpertProfileMiss | undefined
    expect(profile).toMatchObject({ name: PROBE_KEY })
    const miss = (await bus.emit(FORGE_EXPERT_PROFILE_QUERY, {
      key: 'no-such-key',
    })) as ExpertProfileMiss | undefined
    expect(miss).toEqual({ miss: 'not-found' })

    // 清单应答面：键与标题清单含声明档案
    const rows = (await bus.emit(FORGE_EXPERT_LIST_QUERY, {})) as
      | readonly ExpertListRow[]
      | undefined
    expect(Array.isArray(rows)).toBe(true)
    expect(
      rows?.some(
        (row) =>
          row.key === PROBE_KEY &&
          typeof row.title === 'string' &&
          row.title.length > 0,
      ),
    ).toBe(true)
  })
})
