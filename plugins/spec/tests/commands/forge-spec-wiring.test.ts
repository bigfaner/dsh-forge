// 装配级单测 —— /forge-spec 指令注册挂接（roadmap-prompt-and-review-hint 1.4）：
// specCordisPlugin（host/index.ts default 导出）经 cordis 运行期 inject(['commands'], …)
// 挂接——commands 服务缺席（inject 回调 scope 无 commands 键）时：
//   AC1 插件装配不抛错；
//   AC2 工具注册清单仍含 enter_spec 与 exit_spec；
//   AC3 协作状态下（enter_spec 真实写入进入事件）forge:spec / forge:spec-state
//       两段渲染非空。
// 参考 prestep-wiring.test.ts 的替身 ctx 与 late-service.test.ts 的延迟就绪替身；
// 替身仅在测试进程内组合根替换（AGENTS 测试边界）。
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Session } from '@deepseek-ai/dsh-session'
import specPlugin from '../../host/index.js'
import {
  SPEC_SECTION_NAME,
  SPEC_STATE_SECTION_NAME,
} from '../../host/collab/sections.js'
import {
  applyForgeSpecEvent,
  initForgeSpecState,
  type ForgeSpecState,
} from '../../host/collab/projection.js'
import type { SpecAssembleContext, SpecHostContext } from '../../host/faces.js'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import {
  createExecSession,
  createServiceLifecycleContext,
  toolExecFace,
  turnBoundaryFace,
  type SpecHostCtxStub,
} from '../support/index.js'
import type { CommandsRegistryStub } from '../support/index.js'
import { SessionId } from '@deepseek-ai/dsh-session'

const wiringAgentId = SessionId('forge-spec-wiring-agent')

/** 微任务排空（投影 register 异步收口） */
const flush = (): Promise<void> =>
  new Promise((resolve) => setImmediate(resolve))

interface CapturedSection {
  readonly name: string
  readonly order: number
  text(context: SpecAssembleContext): string
}

/** 投影句柄桩：stateOf = 按该会话日志折叠 forge/spec 事件（官方投影同语义） */
function foldedStateOf(session: Session): ForgeSpecState {
  return session
    .snapshotEvents()
    .reduce(
      (state, event) => applyForgeSpecEvent(state, event),
      initForgeSpecState(),
    )
}

/**
 * commands 缺席替身 ctx：cordis 运行期 inject 缝在场（结构兼容桩），但回调 scope 永远
 * 不含 commands 键（commands 服务真缺席——inject 永不激活该依赖）。
 */
function assemblyStub(): {
  ctx: SpecHostContext
  sections: CapturedSection[]
  registered: ToolDefinition[]
  diag: string[]
  injectDeps: string[][]
} {
  const sections: CapturedSection[] = []
  const registered: ToolDefinition[] = []
  const diag: string[] = []
  const injectDeps: string[][] = []
  const ctx: SpecHostContext = {
    systemPrompt: {
      section: (section: CapturedSection) => {
        sections.push(section)
        return () => {
          const at = sections.indexOf(section)
          if (at >= 0) sections.splice(at, 1)
        }
      },
    },
    tools: {
      register: (definition: ToolDefinition) => {
        registered.push(definition)
        return () => {
          const at = registered.indexOf(definition)
          if (at >= 0) registered.splice(at, 1)
        }
      },
      get: () => undefined,
    },
    agents: turnBoundaryFace(),
    workspaceRegistry: { list: () => [], get: () => undefined },
    sessionProjections: {
      register: async () => ({ stateOf: foldedStateOf }),
    },
    reflect: createServiceLifecycleContext().reflect,
    emit: () => {},
    // cordis 运行期 inject 缝替身：回调 scope = 真实子 Context（commands 服务缺席 = 永不 provide）
    inject: (deps, callback) => {
      injectDeps.push(Array.isArray(deps) ? [...deps] : Object.keys(deps))
      const scope = createServiceLifecycleContext()
      callback(scope)
      return scope.plugin(() => {})
    },
  }
  return { ctx, sections, registered, diag, injectDeps }
}

/** commands 缝整体缺席（非 cordis 宿主形态——ctx 无 inject 方法）的替身 ctx */
function ctxWithoutInject(): SpecHostContext {
  const t = assemblyStub()
  const { inject: _inject, ...rest } = t.ctx
  return rest
}

/**
 * commands 在场替身：照官方 CommandRuntime.register 形态——方法体读 this.layers，
 * 脱钩调用（拆下 register 再调）即 TypeError（真宿主上该异常被 inject fiber 静默吞掉）。
 */
function stubCommandsPresent(): {
  ctx: SpecHostContext
  registered: { name: string }[]
  disposed: number
} {
  const registered: { name: string }[] = []
  let disposedCount = 0
  const layers = {
    effect: (_ctx: SpecHostCtxStub, action: () => () => void) => action(),
  }
  const commands: CommandsRegistryStub = {
    register(this: CommandsRegistryStub, definition: { name: string }) {
      if (this !== commands || this.layers !== layers) {
        throw new TypeError(
          "Cannot read properties of undefined (reading 'layers')",
        )
      }
      registered.push(definition)
      return () => {
        disposedCount += 1
      }
    },
    layers,
  }
  const t = assemblyStub()
  const ctx: SpecHostContext = {
    ...t.ctx,
    inject: (_deps, callback) => {
      const scope = createServiceLifecycleContext()
      scope.reflect.provide('commands', commands)
      callback(scope)
      return scope.plugin(() => {})
    },
  }
  return {
    ctx,
    registered,
    get disposed() {
      return disposedCount
    },
  }
}

function findSection(
  sections: readonly CapturedSection[],
  name: string,
): CapturedSection {
  const section = sections.find((s) => s.name === name)
  if (section === undefined)
    throw new Error(`prompt section not registered: ${name}`)
  return section
}

function findTool(
  tools: readonly ToolDefinition[],
  name: string,
): ToolDefinition {
  const tool = tools.find((t) => t.name === name)
  if (tool === undefined) throw new Error(`tool not registered: ${name}`)
  return tool
}

const CONFIG = {
  home: join(tmpdir(), 'spec-forge-spec-wiring'),
  dbFile: ':memory:',
} as const

describe('/forge-spec 注册挂接：commands 服务缺席（inject scope 无 commands）', () => {
  it("AC1：插件装配与卸载均不抛错，inject 缝以 ['commands'] 依赖被挂接", () => {
    const t = assemblyStub()
    let dispose: (() => void) | undefined
    expect(() => {
      dispose = specPlugin(t.ctx, {
        ...CONFIG,
        diag: (line) => t.diag.push(line),
      })
    }).not.toThrow()
    expect(t.injectDeps).toContainEqual(['commands'])
    expect(() => dispose?.()).not.toThrow()
  })

  it('AC2：工具注册清单仍含 enter_spec 与 exit_spec', () => {
    const t = assemblyStub()
    const dispose = specPlugin(t.ctx, { ...CONFIG, diag: () => {} })
    try {
      expect(t.registered.map((d) => d.name)).toContain('enter_spec')
      expect(t.registered.map((d) => d.name)).toContain('exit_spec')
    } finally {
      dispose()
    }
  })

  it('AC3：协作状态下两段渲染非空（enter_spec 真实写入进入事件）', async () => {
    const t = assemblyStub()
    const session = createExecSession('forge-spec-wiring')
    const dispose = specPlugin(t.ctx, { ...CONFIG, diag: () => {} })
    try {
      await flush()
      const collab = findSection(t.sections, SPEC_SECTION_NAME)
      const stage = findSection(t.sections, SPEC_STATE_SECTION_NAME)
      const enter = findTool(t.registered, 'enter_spec')
      const context: SpecAssembleContext = { agent: { session } }
      const exec = toolExecFace({
        agent: { id: wiringAgentId, session },
      })
      // 非协作态：两段恒空
      expect(collab.text(context)).toBe('')
      expect(stage.text(context)).toBe('')
      // 真置协作态：enter_spec 写入进入事件（无开启回合 → applies now 落日志）
      const entered = (await enter.execute({}, exec)) as {
        ok: boolean
        active: boolean
      }
      expect(entered).toMatchObject({ ok: true, active: true })
      expect(collab.text(context)).not.toBe('')
      expect(stage.text(context)).not.toBe('')
    } finally {
      dispose()
    }
  })

  it('commands 缝整体缺席（ctx.inject 非函数）：装配不抛错、两工具照常注册、诊断留 warn', () => {
    const t = ctxWithoutInject()
    const diag: string[] = []
    let dispose: (() => void) | undefined
    expect(() => {
      dispose = specPlugin(t, { ...CONFIG, diag: (line) => diag.push(line) })
    }).not.toThrow()
    expect(diag.some((line) => line.includes('ctx.inject 缝缺席'))).toBe(true)
    expect(() => dispose?.()).not.toThrow()
  })

  it('commands 在场：/forge-spec 以方法形态注册成功（脱钩调用会抛），卸载时注销', () => {
    const t = stubCommandsPresent()
    const diag: string[] = []
    const dispose = specPlugin(t.ctx, {
      ...CONFIG,
      diag: (line) => diag.push(line),
    })
    expect(t.registered.map((d) => d.name)).toEqual(['forge-spec'])
    expect(
      diag.some((line) =>
        line.includes('/forge-spec 指令经官方 ctx.commands.register 注册'),
      ),
    ).toBe(true)
    dispose()
    expect(t.disposed).toBe(1)
  })
})
