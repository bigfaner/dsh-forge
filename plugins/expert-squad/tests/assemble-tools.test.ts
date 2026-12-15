// 工具面接线结构断言（registerExpertTools / registerDelegateExpertTool
// 未接入 apply 装配缝）：apply 装配后 tools face 应恰收到 6 枚工具注册
// （5 管理 + delegate_expert，D1 注册面零改动）；工具面全组合继承可见（HR preset 无
// 组合专行——denyTools 守卫微件已撤销）；candidates 径 tools（可降级）缺席 warn 留痕。
// 必要依赖（connection/subagents/skills/agentPresets/systemPrompt）硬声明直取——
// 缺席径/劣形径用例随分支删除而移除（缺席即崩，无降级可断言）。

import { afterEach, describe, expect, it, vi } from 'vitest'
import type {
  SubagentActivationSpec,
  SubagentRuntime,
} from '@deepseek-ai/dsh-subagent'
import expertSquadPlugin from '../host/index.js'
import { EXPERT_TOOLS } from '../host/tools.js'
import { DELEGATE_EXPERT_TOOL_NAME } from '../host/dispatch/dispatch.js'
import type { FetchRouteLike } from '../host/routes.js'
import type { DelegateAssemblyState } from '../host/routes.js'
import type { Dispose, EffectCallback } from './support/index.js'
import { stubCtx } from './support/index.js'

interface AssembleRouteBody {
  tools?: Array<{ name: string; source: string }>
  skills?: Array<{ name: string; source: string }>
  delegate?: DelegateAssemblyState
}

interface AssembleToolsFace {
  register(definition: { name: string }): () => void
  schemas?(scope?: string): Array<{ name: string }>
}

/** 捕获注册调用的 tools face 替身（官方 ToolRuntime.register 结构兼容）。 */
function makeToolsFace() {
  const registered: string[] = []
  const restrictions: Array<{ deny?: readonly string[] }> = []
  return {
    face: {
      register: (definition: { name: string }) => {
        registered.push(definition.name)
        return () => undefined
      },
      // 官方 ToolRuntime.restrict 同型（方案 B 守卫微件缝——scoped apply 内 deny）。
      restrict: (filter: { deny?: readonly string[] }) => {
        restrictions.push(filter)
        return () => undefined
      },
    },
    registered,
    restrictions,
  }
}

/** 宿主 ctx 替身：必要依赖五项恒供（硬声明直取——缺席即崩，替身必须齐备）；
 * 可选服务 tools 经官方 get(name, false) 现查缝供给。 */
function makeCtx(
  tools: AssembleToolsFace | undefined,
  subagents: Pick<SubagentRuntime, 'startActivation'> = SUBAGENTS,
) {
  const effects: EffectCallback[] = []
  return {
    // 替身 ctx（官方 Context 消费切片——运行时仅子集行为，依赖缺席径由插件降级语义承担）。
    ctx: stubCtx({
      connection: {
        fetch: { register: (): void => undefined },
      },
      subagents,
      skills: { list: async () => [] },
      agentPresets: {
        list: async () => [],
        acquireScope: async (): Promise<never> => {
          throw new Error('preset scope not exercised in this test')
        },
        register: async () => async (): Promise<void> => undefined,
      },
      systemPrompt: { section: () => undefined },
      get(name: string) {
        if (name === 'tools') return tools
        return undefined
      },
      effect(dispose: Dispose): void {
        effects.push(dispose)
        return undefined
      },
    }),
    effects,
  }
}

// 替身窄面：官方 SubagentRuntime.startActivation Pick 单源；派发径本测试不触达
// （调用即 fail-loud——返回 never 兼容官方双载签名）。
const SUBAGENTS: Pick<SubagentRuntime, 'startActivation'> = {
  startActivation: (spec: SubagentActivationSpec) => {
    void spec
    throw new Error('startActivation not exercised in this test')
  },
}

// 热刷新接线后每次 boot 会注册真实 watcher（registryFor(process.cwd())）——afterEach
// 统一 disposer 回收，避免遍历成本跨用例外溢。
let pendingEffects: EffectCallback[] = []

afterEach(async () => {
  // cordis effect 契约：effect(cb) 的 cb() 返回值才是 disposer。
  for (const effect of pendingEffects) {
    const dispose = effect()
    if (typeof dispose === 'function') await dispose()
  }
  pendingEffects = []
})

describe('fix-10: 工具面接线（apply 装配缝）', { timeout: 20_000 }, () => {
  it('apply 后 tools face 恰收 6 枚工具注册：5 管理工具 + delegate_expert（D1 注册面零改动）', async () => {
    const { face, registered } = makeToolsFace()
    const { ctx, effects } = makeCtx(face)
    pendingEffects = effects
    await expertSquadPlugin(ctx)
    expect([...registered].sort()).toEqual(
      [...EXPERT_TOOLS, DELEGATE_EXPERT_TOOL_NAME].sort(),
    )
  })

  it('全量注册零排除（D1 全局语义不变；工具面全组合继承可见）', async () => {
    const { face, registered } = makeToolsFace()
    const { ctx, effects } = makeCtx(face)
    pendingEffects = effects
    await expertSquadPlugin(ctx)
    expect([...registered].sort()).toEqual(
      [...EXPERT_TOOLS, DELEGATE_EXPERT_TOOL_NAME].sort(),
    )
  })

  it('tools 面缺席 fail-soft：warn + 跳过 tool 注册，路由族照常装配', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const { ctx, effects } = makeCtx(undefined)
      pendingEffects = effects
      await expect(expertSquadPlugin(ctx)).resolves.toBeUndefined()
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('ctx.tools absent'),
      )
    } finally {
      warn.mockRestore()
    }
  })
})

describe(
  'candidates skills 具名正门（AGENTS 1.5 / 同 bug 5a1e1132 先例）',
  { timeout: 20_000 },
  () => {
    /** 装配并取回 candidates 路由应答（必要依赖五项恒供）；
     * call() = 再次请求 candidates（诊断面捕获窗口由调用方圈定）。 */
    async function bootCandidates(
      tools: AssembleToolsFace | undefined,
    ): Promise<{
      body: AssembleRouteBody
      diagPayloads: Array<{ level: string; event?: string }>
      call(): Promise<AssembleRouteBody>
    }> {
      const routes: FetchRouteLike[] = []
      const effects: Dispose[] = []
      const diagPayloads: Array<{ level: string; event?: string }> = []
      const ctx = stubCtx({
        connection: {
          fetch: {
            register: (route: FetchRouteLike): FetchRouteLike => {
              routes.push(route)
              return route
            },
          },
        },
        subagents: SUBAGENTS,
        skills: SKILLS_FACE,
        agentPresets: {
          list: async () => [],
          acquireScope: async (): Promise<never> => {
            throw new Error('preset scope not exercised in this test')
          },
          register: async () => () => undefined,
        },
        systemPrompt: { section: () => undefined },
        emit: (event: string, payload: { level: string; event?: string }) => {
          if (event === 'diag/log') {
            diagPayloads.push({ level: payload.level, event: payload.event })
          }
          return undefined
        },
        get: (name: string) => (name === 'tools' ? tools : undefined),
        effect: (dispose: Dispose): void => {
          effects.push(dispose)
          return undefined
        },
      })
      try {
        await expertSquadPlugin(ctx)
      } finally {
        for (const dispose of effects) await dispose()
      }
      const route = routes.find(
        (r) => r.path === '/api/expert-squad/candidates',
      )
      if (route === undefined)
        throw new Error('candidates 读口必须在装配期注册')
      const call = async (): Promise<AssembleRouteBody> => {
        const res = await route.fetch(
          new Request('http://host/api/expert-squad/candidates'),
        )
        return (await res.json()) as AssembleRouteBody
      }
      return {
        body: await call(),
        diagPayloads,
        call,
      }
    }

    const TOOLS_FACE: AssembleToolsFace = {
      register: () => () => undefined,
      schemas: () => [{ name: 'read' }, { name: 'edit' }],
    }
    const SKILLS_FACE = {
      list: async () => [{ name: 'review-prd' }, { name: 'brainstorm' }],
    }

    it("inject 声明含 'skills'（官方具名正门边）", () => {
      expect(expertSquadPlugin.inject).toContain('skills')
    })

    it('skills 经 ctx.skills 具名正门读取并透出 candidates.skills（直取成员）', async () => {
      const { body } = await bootCandidates(TOOLS_FACE)
      expect(body.skills).toEqual([
        { name: 'review-prd', source: 'global' },
        { name: 'brainstorm', source: 'global' },
      ])
      expect(body.tools).toEqual([
        { name: 'read', source: 'global' },
        { name: 'edit', source: 'global' },
      ])
    })

    it('candidates tools = list_tools 同款全模式并集条目 {name, source} 且过滤排除集 7 枚（bug c19eb719）', async () => {
      const { body } = await bootCandidates({
        ...TOOLS_FACE,
        schemas: () => [
          { name: 'list_tools' },
          { name: 'list_skills' },
          { name: 'recruit_expert' },
          { name: 'update_expert' },
          { name: 'rename_expert' },
          { name: 'enable_expert' },
          { name: 'disable_expert' },
          { name: 'delegate_expert' },
          { name: 'list_experts' },
          { name: 'read' },
        ],
      })
      // 排除集 7 枚不进候选；list_experts/delegate_expert 保留（专家互查/互派合法用法）
      expect(body.tools).toEqual([
        { name: 'delegate_expert', source: 'global' },
        { name: 'list_experts', source: 'global' },
        { name: 'read', source: 'global' },
      ])
    })

    it('bug 66b588e3：schemas 为依赖 this 的官方面形态（类方法）时经宿主对象调用不炸——候选正常透出', async () => {
      // 官方 dsh-tools face 的 schemas 是类方法（体内 this.view）——抽出裸调丢 this
      // 即抛 "Cannot read properties of undefined (reading 'view')"，路由归一 400。
      class OfficialToolsFace {
        private readonly layers = {
          names: [{ name: 'read' }, { name: 'glob' }],
        }
        register(): () => void {
          return () => undefined
        }
        restrict(): () => void {
          return () => undefined
        }
        schemas(): Array<{ name: string }> {
          if (this.layers === undefined) {
            throw new Error(
              "Cannot read properties of undefined (reading 'view')",
            )
          }
          return this.layers.names
        }
      }
      const { body } = await bootCandidates(new OfficialToolsFace())
      expect(body.tools).toEqual([
        { name: 'read', source: 'global' },
        { name: 'glob', source: 'global' },
      ])
    })

    it('candidates 径 tools（可降级依赖）缺席：诊断面恰一条 warn 且 event 非空', async () => {
      const { diagPayloads, call } = await bootCandidates(undefined)
      // 诊断窗口圈定在本次 candidates 调用——装配期既有 warn 不计入
      diagPayloads.length = 0
      const body = await call()
      expect('tools' in body).toBe(false)
      const warns = diagPayloads.filter((p) => p.level === 'warn')
      expect(warns.length).toBe(1)
      const only = warns.at(0)
      if (only === undefined || only.event === undefined)
        throw new Error('expected exactly one warn with event')
      expect(typeof only.event).toBe('string')
      expect(only.event.length).toBeGreaterThan(0)
    })
  },
)

describe(
  'delegate 装配状态 run-state 读口暴露（观测面-only，不判注册结果）',
  { timeout: 20_000 },
  () => {
    /** 装配并取回 run-state 路由应答的 delegate 字段（必要依赖五项恒供）。 */
    async function bootDelegateState(
      tools: AssembleToolsFace | undefined,
    ): Promise<DelegateAssemblyState | undefined> {
      const routes: FetchRouteLike[] = []
      const effects: Dispose[] = []
      const ctx = stubCtx({
        connection: {
          fetch: {
            register: (route: FetchRouteLike): FetchRouteLike => {
              routes.push(route)
              return route
            },
          },
        },
        subagents: SUBAGENTS,
        skills: { list: async () => [] },
        agentPresets: {
          list: async () => [],
          acquireScope: async (): Promise<never> => {
            throw new Error('preset scope not exercised in this test')
          },
          register: async () => () => undefined,
        },
        systemPrompt: { section: () => undefined },
        get: (name: string) => (name === 'tools' ? tools : undefined),
        effect: (dispose: Dispose): void => {
          effects.push(dispose)
          return undefined
        },
      })
      try {
        await expertSquadPlugin(ctx)
      } finally {
        for (const dispose of effects) await dispose()
      }
      const route = routes.find((r) => r.path === '/api/expert-squad/run-state')
      if (route === undefined) throw new Error('run-state 读口必须在装配期注册')
      const res = await route.fetch(
        new Request('http://host/api/expert-squad/run-state'),
      )
      const body = (await res.json()) as AssembleRouteBody
      return body.delegate
    }

    it('registered：tools + subagents 双面在场 = delegate_state status registered', async () => {
      const { face } = makeToolsFace()
      expect(await bootDelegateState(face)).toEqual({
        status: 'registered',
      })
    })

    it('degraded:tools-absent：tool 面缺席（工具面整体跳过）= 委派不可用原因上读口', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      try {
        expect(await bootDelegateState(undefined)).toEqual({
          status: 'degraded',
          reason: 'tools-absent',
        })
      } finally {
        warn.mockRestore()
      }
    })
  },
)
