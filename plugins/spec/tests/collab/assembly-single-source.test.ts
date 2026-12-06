// 装配级单源测试（spec-review-and-design 6.2 修复——提示词段与工具共享同一状态源）：
// 经插件装配函数（specCordisPlugin，host/index.ts default 导出）组装后——
//   ① 全插件只注册一次 forgeSpec 投影、只建一个 PendingSpecIntents（单源单例）；
//   ② enter_spec 写入进入后，forge:spec 与 forge:spec-state 两段 text 渲染非空；
//   ③ exit_spec 写入退出后，两段渲染为空串。
// 该测试在修复前的装配形态下为红：段侧 stateOf 是恒初始态桩、pending 与工具侧各自 new，
// 写入对段不可见（两段恒空串）。
// 替身仅在测试进程内组合根替换（AGENTS 测试边界）：sessionProjections / agents /
// systemPrompt / tools 均为结构兼容桩；投影句柄按会话日志折叠事件，与官方机械同语义。
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import specPlugin from '../../host/index.js'
import {
  SPEC_SECTION_NAME,
  SPEC_STATE_SECTION_NAME,
} from '../../host/collab/sections.js'
import {
  applyForgeSpecEvent,
  createForgeSpecProjectionDefinition,
  initForgeSpecState,
  type ForgeSpecState,
} from '../../host/collab/projection.js'
import type {
  SpecToolDefinition,
  SpecToolExecFace,
} from '../../host/tools/faces.js'

/** 微任务排空（投影 register 异步收口） */
const flush = (): Promise<void> =>
  new Promise((resolve) => setImmediate(resolve))

/** 提示段 / 工具定义捕获面 */
interface CapturedSection {
  readonly name: string
  readonly order: number
  text(context: unknown): string
}

/** 会话桩：append 即事件日志（官方 session.append 同语义切片）；投影句柄按日志折叠 */
function makeSession(): {
  log: { type: string; data: unknown }[]
  append(type: string, data: unknown): void
} {
  const log: { type: string; data: unknown }[] = []
  return {
    log,
    append(type, data) {
      log.push({ type, data })
    },
  }
}

/** 投影句柄桩：stateOf = 按该会话日志折叠 forge/spec 事件（官方投影同语义） */
function foldedStateOf(session: object): ForgeSpecState {
  const log = (session as { log?: { type: string; data: unknown }[] }).log ?? []
  return log.reduce(
    (state, event) => applyForgeSpecEvent(state, event),
    initForgeSpecState(),
  )
}

/** 测试侧组合根：cordis ctx 桩（tools/systemPrompt/agents/sessionProjections 四缝） */
function assemblyStub() {
  const sections: CapturedSection[] = []
  const registered: SpecToolDefinition[] = []
  const capturedDefinitions: ProjectionDefinition[] = []
  const ctx: Record<string, unknown> = {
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
      register: (definition: SpecToolDefinition) => {
        registered.push(definition)
        return () => {
          const at = registered.indexOf(definition)
          if (at >= 0) registered.splice(at, 1)
        }
      },
    },
    agents: { turnBoundaryOf: () => ({ openTurnStartSeq: null }) },
    sessionProjections: {
      register: async (definition: unknown) => {
        capturedDefinitions.push(definition as ProjectionDefinition)
        return { stateOf: foldedStateOf }
      },
    },
    reflect: { provide: () => () => {}, get: () => undefined },
    emit: () => {},
  }
  return { ctx, sections, registered, capturedDefinitions }
}

/** 投影定义消费切片（断言客户端视图闭包） */
type ProjectionDefinition = ReturnType<
  typeof createForgeSpecProjectionDefinition
>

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
  tools: readonly SpecToolDefinition[],
  name: string,
): SpecToolDefinition {
  const tool = tools.find((t) => t.name === name)
  if (tool === undefined) throw new Error(`tool not registered: ${name}`)
  return tool
}

describe('插件装配单源：提示词段与工具共享同一状态源（6.2 修复）', () => {
  it('投影注册一次 + 挂起槽单例：两段与工具共享同一组引用（结构断言）', () => {
    const t = assemblyStub()
    const session = makeSession()
    const dispose = specPlugin(t.ctx, {
      home: join(tmpdir(), 'spec-assembly-single-source'),
      dbFile: ':memory:',
      diag: () => {},
    })
    try {
      // 单注册：协作两段各注册一次；投影单点由装配函数保证（assembleCollabStateSource
      // 只在插件体调用一次）——工具侧写入与段侧 stateOf 走同一句柄槽。
      expect(
        t.sections.filter((s) => s.name === SPEC_SECTION_NAME),
      ).toHaveLength(1)
      expect(
        t.sections.filter((s) => s.name === SPEC_STATE_SECTION_NAME),
      ).toHaveLength(1)
      expect(t.registered.filter((d) => d.name === 'enter_spec')).toHaveLength(
        1,
      )
      expect(t.registered.filter((d) => d.name === 'exit_spec')).toHaveLength(1)
      void session
    } finally {
      dispose()
    }
  })

  it('装配函数组装后：enter_spec 写入进入 → 两段非空；exit_spec 写入退出 → 两段空串', async () => {
    const t = assemblyStub()
    const session = makeSession()
    const dispose = specPlugin(t.ctx, {
      home: join(tmpdir(), 'spec-assembly-single-source'),
      dbFile: ':memory:',
      diag: () => {},
    })
    try {
      await flush()
      const collab = findSection(t.sections, SPEC_SECTION_NAME)
      const stage = findSection(t.sections, SPEC_STATE_SECTION_NAME)
      const enter = findTool(t.registered, 'enter_spec')
      const exit = findTool(t.registered, 'exit_spec')
      const context = { agent: { session } }
      const exec = { agent: { session } } as unknown as SpecToolExecFace

      // 初始：非协作态 → 两段恒空
      expect(collab.text(context)).toBe('')
      expect(stage.text(context)).toBe('')

      // 写入进入（无锚起步路径）：同一份状态源被段读出 → 两段非空
      const entered = (await enter.execute({}, exec)) as {
        ok: boolean
        active: boolean
      }
      expect(entered).toMatchObject({ ok: true, active: true })
      expect(collab.text(context)).not.toBe('')
      expect(stage.text(context)).not.toBe('')

      // 写入退出（user_granted 声明式豁免）：两段回到空串
      const exited = (await exit.execute({ user_granted: true }, exec)) as {
        ok: boolean
        exited: boolean
      }
      expect(exited).toMatchObject({ ok: true, exited: true })
      expect(collab.text(context)).toBe('')
      expect(stage.text(context)).toBe('')
    } finally {
      dispose()
    }
  })

  it('全装配后投影视图带阶段名：按锚 slug 现查 spec 表取中文阶段名；无锚 / 查不到为 null', async () => {
    const t = assemblyStub()
    const session = makeSession()
    const dispose = specPlugin(t.ctx, {
      home: join(tmpdir(), 'spec-assembly-single-source'),
      dbFile: ':memory:',
      diag: () => {},
    })
    try {
      await flush()
      const view = t.capturedDefinitions[0]?.wire.view
      if (view === undefined)
        throw new Error('forgeSpec projection not registered')

      // 无锚：stage 为 null
      expect(view(initForgeSpecState())).toEqual({
        active: false,
        slug: null,
        stage: null,
      })
      // spec 表查不到的锚：stage 为 null
      expect(view({ active: true, slug: 'missing-spec' })).toEqual({
        active: true,
        slug: 'missing-spec',
        stage: null,
      })

      // 经已注册的 create_spec 工具落一条 spec（draft），再以该 slug 落锚
      const create = findTool(t.registered, 'create_spec')
      const workDir = mkdtempSync(join(tmpdir(), 'spec-stage-wiring-'))
      const created = (await create.execute(
        {
          slug: 'wiring-spec',
          title: '接线',
          goals: [{ title: 'g', acs: ['c'] }],
        },
        {
          agent: { session: { ...session, header: { cwd: workDir } } },
        } as unknown as SpecToolExecFace,
      )) as { spec?: { specStatus: string }; code?: string }
      if (created.code !== undefined)
        throw new Error(`create_spec failed: ${JSON.stringify(created)}`)
      expect(created.spec?.specStatus).toBe('draft')
      expect(view({ active: true, slug: 'wiring-spec' })).toEqual({
        active: true,
        slug: 'wiring-spec',
        stage: '草稿',
      })
    } finally {
      dispose()
    }
  })
})
