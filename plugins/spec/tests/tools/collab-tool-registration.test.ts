// 协作状态两工具注册装配单测（spec-review-and-design 6.2）——
// ① 双态注册：协作状态投影处于激活与未激活两种取值下，注册清单均含 enter_spec 与
//    exit_spec（工具表「常驻注册」——不按协作状态动态放行）；
// ② 投影服务未就绪（sessionProjections 缝缺席 / register 失败 / 句柄尚未就绪）时，
//    调用任一工具以 ERR_SPEC_STATE_UNAVAILABLE 拒绝——注册本身不受影响，fail-loud
//    拒在调用期（工具表 ERR_SPEC_STATE_UNAVAILABLE 行）；
// ③ 句柄就绪后同一装配恢复可用（含 sink 的会话绑定写入路径冒烟）；
// ④ inject 名单显式含 sessionProjections 与 agents（cordis inject 门判据）。
// 替身仅在测试进程内组合根替换（AGENTS 测试边界）。
import { describe, expect, it } from 'vitest'
import specPlugin, { registerCollabTools } from '../../host/index.js'
import type {
  ForgeSpecProjectionHandle,
  ForgeSpecState,
} from '../../host/collab/projection.js'
import type { SpecToolExecFace } from '../../host/tools/faces.js'

const ACTIVE_ANCHORED: ForgeSpecState = { active: true, slug: 'demo-spec' }
const IDLE: ForgeSpecState = { active: false, slug: null }

/** 投影句柄就绪后的微任务排空（registerForgeSpecProjection 的 await 收口） */
const flush = (): Promise<void> =>
  new Promise((resolve) => setImmediate(resolve))

/** ctx 桩：tools 注册记录面 + sessionProjections / agents 替身（userQuestions 缺席） */
function ctxStub(
  opts: {
    state?: ForgeSpecState
    sessionProjections?: boolean
    registerThrows?: boolean
    pendingRegister?: boolean
  } = {},
) {
  const registered: string[] = []
  const appended: { type: string; data: ForgeSpecState }[] = []
  const session: Record<string, unknown> = {
    append: (type: string, data: ForgeSpecState) =>
      appended.push({ type, data }),
  }
  let resolveRegister: ((handle: ForgeSpecProjectionHandle) => void) | undefined
  const ctx: Record<string, unknown> = {
    tools: {
      register: (definition: { name: string }) => {
        registered.push(definition.name)
        return () => {
          const at = registered.indexOf(definition.name)
          if (at >= 0) registered.splice(at, 1)
        }
      },
    },
    agents: { turnBoundaryOf: () => ({ openTurnStartSeq: null }) },
    reflect: { get: () => undefined },
  }
  if (opts.sessionProjections !== false) {
    ctx['sessionProjections'] = {
      register: async (): Promise<ForgeSpecProjectionHandle> => {
        if (opts.registerThrows === true) throw new Error('register boom')
        if (opts.pendingRegister === true) {
          return await new Promise<ForgeSpecProjectionHandle>((resolve) => {
            resolveRegister = resolve
          })
        }
        return { stateOf: () => opts.state ?? IDLE }
      },
    }
  }
  const exec = { agent: { session } } as unknown as SpecToolExecFace
  return {
    ctx,
    registered,
    appended,
    session,
    exec,
    resolveRegister: () => resolveRegister,
  }
}

function findTool(
  tools: readonly { name: string }[],
  name: string,
): {
  name: string
  execute: (args: unknown, exec: SpecToolExecFace) => Promise<unknown>
} {
  const definition = tools.find((tool) => tool.name === name)
  if (definition === undefined) throw new Error(`tool not registered: ${name}`)
  return definition as {
    name: string
    execute: (args: unknown, exec: SpecToolExecFace) => Promise<unknown>
  }
}

describe('双态注册：激活与未激活投影下注册清单恒含两工具（6.2 AC1）', () => {
  it.each([
    ['激活（有锚）', ACTIVE_ANCHORED],
    ['未激活', IDLE],
  ])(
    '投影 %s：注册清单含 enter_spec 与 exit_spec，dispose 全撤回',
    async (_label, state) => {
      const t = ctxStub({ state })
      const reg = registerCollabTools(t.ctx, undefined, () => {})
      await flush()
      expect(t.registered).toContain('enter_spec')
      expect(t.registered).toContain('exit_spec')
      expect(t.registered).toHaveLength(2)
      reg.dispose()
      expect(t.registered).toEqual([])
    },
  )
})

describe('投影服务未就绪：调用即 ERR_SPEC_STATE_UNAVAILABLE 拒绝（6.2 AC2）', () => {
  it('sessionProjections 缝缺席：两工具仍常驻注册，调用任一即以码拒绝', async () => {
    const t = ctxStub({ sessionProjections: false })
    const reg = registerCollabTools(t.ctx, undefined, () => {})
    await flush()
    expect(t.registered).toEqual(['enter_spec', 'exit_spec'])
    const enter = findTool(reg.tools, 'enter_spec')
    const exit = findTool(reg.tools, 'exit_spec')
    await expect(enter.execute({}, t.exec)).rejects.toThrow(
      /ERR_SPEC_STATE_UNAVAILABLE/,
    )
    await expect(exit.execute({ user_granted: true }, t.exec)).rejects.toThrow(
      /ERR_SPEC_STATE_UNAVAILABLE/,
    )
    // 拒绝零写入零挂起：投影未就绪不产生任何会话日志副作用
    expect(t.appended).toEqual([])
  })

  it('register 失败：同样以 ERR_SPEC_STATE_UNAVAILABLE 拒绝（error 级诊断留痕）', async () => {
    const t = ctxStub({ registerThrows: true })
    const lines: string[] = []
    const reg = registerCollabTools(t.ctx, undefined, (line) =>
      lines.push(line),
    )
    await flush()
    const enter = findTool(reg.tools, 'enter_spec')
    await expect(enter.execute({}, t.exec)).rejects.toThrow(
      /ERR_SPEC_STATE_UNAVAILABLE/,
    )
    expect(lines.some((line) => /投影注册失败/.test(line))).toBe(true)
  })

  it('句柄尚未就绪（register 未 resolve）：调用即拒绝；就绪后同一装配恢复可用', async () => {
    const t = ctxStub({ pendingRegister: true })
    const reg = registerCollabTools(t.ctx, undefined, () => {})
    const enter = findTool(reg.tools, 'enter_spec')
    await flush()
    await expect(enter.execute({}, t.exec)).rejects.toThrow(
      /ERR_SPEC_STATE_UNAVAILABLE/,
    )
    // 句柄就绪（模拟官方 register 异步收口）
    const resolve = t.resolveRegister()
    if (resolve === undefined) throw new Error('register promise not captured')
    resolve({ stateOf: () => IDLE })
    await flush()
    const out = (await enter.execute({}, t.exec)) as {
      ok: boolean
      active: boolean
      applies: string
    }
    expect(out).toMatchObject({ ok: true, active: true, applies: 'now' })
    // sink 会话绑定写入冒烟：事件落会话日志，载荷为完整变更后状态
    expect(t.appended).toEqual([
      { type: 'forge/spec', data: { active: true, slug: null } },
    ])
  })
})

describe('inject 名单（cordis inject 门判据）', () => {
  it('名单显式含 sessionProjections 与 agents', () => {
    const inject = (specPlugin as unknown as { inject: readonly string[] })
      .inject
    expect(inject).toContain('sessionProjections')
    expect(inject).toContain('agents')
  })
})
