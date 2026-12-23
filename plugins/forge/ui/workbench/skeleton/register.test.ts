import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ComponentType } from 'react'
import { Context } from '@deepseek-ai/cordis'
import { SessionId } from '@deepseek-ai/dsh-session/types'
import { WorkspaceId } from '@deepseek-ai/dsh-workspace'
import type { SessionSummary } from '@deepseek-ai/dsh-api-session-controller/client'
import forgeClient from '../../index.js'
import { registerForgeWorkbench } from './register.js'
import {
  installAnchorFiber,
  type WorkbenchSessionsFace,
  type WorkbenchWorkspacesFace,
} from '../ports/project-anchor.js'
import {
  FORGE_WORKBENCH_TITLE,
  type ForgeWorkbenchProps,
  type ForgeWorkbenchRegistration,
} from './slots.js'

interface DiagRow {
  readonly event: string
  readonly level: string
  readonly message: string
}

type RegisterSpy = (
  registration: ForgeWorkbenchRegistration,
  component: ComponentType<ForgeWorkbenchProps>,
) => () => undefined

const component = (): null => null

interface CtxFixture {
  readonly ctx: Context
  readonly effects: Array<() => () => void>
  readonly diag: DiagRow[]
  readonly register: ReturnType<typeof vi.fn<RegisterSpy>>
}

function registerSpyOf(): ReturnType<typeof vi.fn<RegisterSpy>> {
  return vi.fn<RegisterSpy>(() => () => undefined)
}

function makeCtx(register?: RegisterSpy): CtxFixture {
  const effects: Array<() => () => void> = []
  const diag: DiagRow[] = []
  const registerSpy = register ?? vi.fn<RegisterSpy>(() => () => undefined)
  const root = new Context()
  if (register !== undefined) {
    root.provide('desktopWorkbenches')
    root.set('desktopWorkbenches', { register: registerSpy })
  }
  const ctx = root.extend({
    effect: (execute: () => () => void): (() => undefined) => {
      effects.push(execute)
      return () => undefined
    },
    emit: (
      event: string,
      payload: { event: string; level: string; message: string },
    ): void => {
      diag.push({
        event: payload.event,
        level: payload.level,
        message: payload.message,
      })
    },
  })
  return { ctx, effects, diag, register: registerSpy }
}

describe('registerForgeWorkbench（服务在场）', () => {
  it('[AC-1/2/3] 恰好注册一次：名称 Forge、标准分栏（businessSide left + businessWidth 0.62）、compact 顶栏、零 customFrame', () => {
    const register = registerSpyOf()
    const { ctx } = makeCtx(register)
    registerForgeWorkbench(ctx, component)
    expect(register).toHaveBeenCalledTimes(1)
    const registration = register.mock.calls[0]![0]!
    expect(registration.title).toBe(FORGE_WORKBENCH_TITLE)
    expect(registration.title).toBe('Forge')
    expect(registration.layout?.businessSide).toBe('left')
    expect(registration.layout?.businessWidth).toBe(0.62)
    expect(registration.headerLayout).toBe('compact')
    expect(registration).not.toHaveProperty('customFrame')
    expect(register.mock.calls[0]!.length).toBe(2)
    const registered = register.mock.calls[0]![1]!
    expect(typeof registered).toBe('function')
    expect(registered).not.toBe(component)
    expect(registration).not.toHaveProperty('component')
  })

  it('[AC-5] 注册返回的注销函数交 ctx.effect（卸载随插件撤销）', () => {
    const disposer = (): void => undefined
    const register = vi.fn<RegisterSpy>(() => disposer)
    const { ctx, effects } = makeCtx(register)
    registerForgeWorkbench(ctx, component)
    expect(effects).toHaveLength(1)
    expect(effects[0]!()).toBe(disposer)
  })

  it('[AC-12] 注册成功经诊断输出：info、event 以 forge-workbench 为前缀', () => {
    const { ctx, diag } = makeCtx(registerSpyOf())
    registerForgeWorkbench(ctx, component)
    expect(diag).toHaveLength(1)
    expect(diag[0]!.event.startsWith('forge-workbench')).toBe(true)
    expect(diag[0]!.level).toBe('info')
  })

  it('[AC-13] 注册抛错不外泄：error 诊断携带失败原因（如重复注册）', () => {
    const register = vi.fn<RegisterSpy>(() => {
      throw new Error('Duplicate workbench provider: forge')
    })
    const { ctx, diag } = makeCtx(register)
    expect(() => registerForgeWorkbench(ctx, component)).not.toThrow()
    expect(diag).toHaveLength(1)
    expect(diag[0]!.event).toBe('forge-workbench.register-failed')
    expect(diag[0]!.level).toBe('error')
    expect(diag[0]!.message).toContain('Duplicate workbench provider')
  })
})

describe('registerForgeWorkbench（服务缺席——诚实降级）', () => {
  it('[AC-4] desktopWorkbenches 缺席：不发起注册、不抛错、warn 留痕', () => {
    const { ctx, diag, register } = makeCtx()
    expect(() => registerForgeWorkbench(ctx, component)).not.toThrow()
    expect(register).not.toHaveBeenCalled()
    expect(diag).toHaveLength(1)
    expect(diag[0]!.event.startsWith('forge-workbench')).toBe(true)
    expect(diag[0]!.level).toBe('warn')
  })

  it('register 形状非函数（宿主降级形态）：同样不注册不抛错', () => {
    const root = new Context()
    root.provide('desktopWorkbenches')
    root.set('desktopWorkbenches', { register: 42 })
    const broken = root.extend({})
    expect(() => registerForgeWorkbench(broken, component)).not.toThrow()
  })

  it('运行中的真实 cordis 宿主（Desktop 形态，服务在场）：经 ctx.get 取到并注册', async () => {
    const app = new Context()
    const register = vi.fn<RegisterSpy>((registration, cmp) => {
      if (
        !registration ||
        typeof registration.title !== 'string' ||
        typeof cmp !== 'function'
      )
        throw new Error('Invalid workbench registration')
      return () => undefined
    })
    const diag: DiagRow[] = []
    app.on(
      'diag/log',
      (payload: { event: string; level: string; message: string }) => {
        diag.push({
          event: payload.event,
          level: payload.level,
          message: payload.message,
        })
      },
    )
    app.provide('desktopWorkbenches')
    app.set('desktopWorkbenches', { register })
    await app.plugin({
      inject: [],
      apply: (ctx: Context): void => {
        registerForgeWorkbench(ctx, component)
      },
    })
    expect(register).toHaveBeenCalledTimes(1)
    expect(diag.map((row) => row.event)).toEqual(['forge-workbench.registered'])
  })

  it('插件重载重跑 apply（不先卸载旧 effect）：先撤销上次登记再注册，不撞 Duplicate', () => {
    const live = new Set<string>()
    const register = vi.fn<RegisterSpy>((registration) => {
      if (live.has(registration.title))
        throw new Error(`Duplicate workbench provider: ${registration.title}`)
      live.add(registration.title)
      return () => {
        live.delete(registration.title)
      }
    })
    const { ctx } = makeCtx(register)
    registerForgeWorkbench(ctx, component)
    registerForgeWorkbench(ctx, component)
    expect(register).toHaveBeenCalledTimes(2)
    expect([...live]).toEqual(['Forge'])
  })

  it('同批启动（提供方尚未 active 时客户端入口 apply）：服务 active 后自动注册', async () => {
    const app = new Context()
    const register = registerSpyOf()
    const provider = app.plugin({
      inject: [],
      apply: (ctx: Context): void => {
        ctx.reflect.provide('desktopWorkbenches', { register })
      },
    })
    const consumer = app.plugin({
      inject: [],
      apply: (ctx: Context): void => {
        forgeClient.apply(ctx)
      },
    })
    expect(register).not.toHaveBeenCalled()
    await Promise.all([provider, consumer])
    await Promise.resolve()
    expect(register).toHaveBeenCalledTimes(1)
  })

  it('服务永远缺席（dsh web 形态）：客户端入口 apply 不抛错、不注册', async () => {
    const app = new Context()
    const diag: DiagRow[] = []
    app.on(
      'diag/log',
      (payload: { event: string; level: string; message: string }) => {
        diag.push({
          event: payload.event,
          level: payload.level,
          message: payload.message,
        })
      },
    )
    const consumer = app.plugin({
      inject: [],
      apply: (ctx: Context): void => {
        forgeClient.apply(ctx)
      },
    })
    await consumer
    expect(diag.map((row) => row.event)).toEqual([])
  })
})

describe('registerForgeWorkbench（换代重载窗口——bug f6d0cc4d 家族）', () => {
  function liveSetService(): {
    register: ReturnType<typeof vi.fn<RegisterSpy>>
    live: Set<string>
  } {
    const live = new Set<string>()
    const register = vi.fn<RegisterSpy>((registration) => {
      if (live.has(registration.title))
        throw new Error(`Duplicate workbench provider: ${registration.title}`)
      live.add(registration.title)
      return () => {
        live.delete(registration.title)
      }
    })
    return { register, live }
  }

  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('新代 apply 撞旧 generation 登记后不放弃：旧登记撤销即重试接管，最终恰一份登记', async () => {
    const { register, live } = liveSetService()
    const staleRegistration = { title: FORGE_WORKBENCH_TITLE }
    live.add(staleRegistration.title)
    const second = makeCtx(register)
    registerForgeWorkbench(second.ctx, component)
    expect(register).toHaveBeenCalledTimes(1)
    expect(second.diag[0]!.event).toBe('forge-workbench.register-failed')
    expect(second.diag[0]!.level).toBe('error')
    live.delete(staleRegistration.title)
    await vi.advanceTimersByTimeAsync(1500)
    expect(register).toHaveBeenCalledTimes(2)
    expect([...live]).toEqual([FORGE_WORKBENCH_TITLE])
    expect(
      second.diag.some(
        (row) =>
          row.event === 'forge-workbench.registered' && row.level === 'info',
      ),
    ).toBe(true)
    expect(second.effects).toHaveLength(1)
    const effectDisposer = second.effects[0]!()
    effectDisposer()
    expect([...live]).toEqual([])
  })

  it('重试窗口内同实例再次 apply：撤销挂起重试链，不再叠发重试', async () => {
    const { register, live } = liveSetService()
    const fixture = makeCtx(register)
    live.add(FORGE_WORKBENCH_TITLE)
    registerForgeWorkbench(fixture.ctx, component)
    registerForgeWorkbench(fixture.ctx, component)
    live.delete(FORGE_WORKBENCH_TITLE)
    await vi.advanceTimersByTimeAsync(1500)
    const failures = fixture.diag.filter(
      (row) => row.event === 'forge-workbench.register-failed',
    ).length
    expect(failures).toBe(2)
    expect(register).toHaveBeenCalledTimes(3)
    expect([...live]).toEqual([FORGE_WORKBENCH_TITLE])
  })

  it('旧登记迟迟不撤销：重试有界收敛并以 warn 留痕，不无限叠试', async () => {
    const { register, live } = liveSetService()
    const fixture = makeCtx(register)
    live.add(FORGE_WORKBENCH_TITLE)
    registerForgeWorkbench(fixture.ctx, component)
    await vi.advanceTimersByTimeAsync(5000)
    expect([...live]).toEqual([FORGE_WORKBENCH_TITLE])
    expect(
      fixture.diag.some(
        (row) =>
          row.event === 'forge-workbench.register-retry-exhausted' &&
          row.level === 'warn',
      ),
    ).toBe(true)
  })

  it('非 Duplicate 失败（如注册形状不合法）：不进入重试链', async () => {
    const register = vi.fn<RegisterSpy>(() => {
      throw new Error('Invalid workbench registration')
    })
    const fixture = makeCtx(register)
    registerForgeWorkbench(fixture.ctx, component)
    await vi.advanceTimersByTimeAsync(5000)
    expect(register).toHaveBeenCalledTimes(1)
    expect(fixture.diag[0]!.event).toBe('forge-workbench.register-failed')
    expect(fixture.diag[1]).toBeUndefined()
  })
})

describe('读面句柄接线（真机数据通道——bug 6577c509 面一）', () => {
  const fakeProps = (): ForgeWorkbenchProps => ({
    service: { register: (): (() => void) => (): void => undefined },
    entry: { id: 'forge-workbench' },
    active: true,
  })

  function ctxWithSidebar(register: RegisterSpy): ReturnType<typeof makeCtx> {
    const fixture = makeCtx(register)
    fixture.ctx.provide('sidebarRight')
    fixture.ctx.set('sidebarRight', { openResource: (): void => undefined })
    return fixture
  }

  it('注入组件的 handles 携带全部读面（specs/tasks/bugs/projects/dirs/projectFollow/sessionSummary/openDocument）', () => {
    const register = registerSpyOf()
    const { ctx } = ctxWithSidebar(register)
    registerForgeWorkbench(ctx, component)
    const registered = register.mock.calls[0]![1]!
    const element = registered(fakeProps())
    const handles = element.props.handles
    expect(typeof handles === 'object' && handles !== null).toBe(true)
    for (const key of [
      'specs',
      'tasks',
      'bugs',
      'projects',
      'dirs',
      'projectFollow',
      'sessionSummary',
      'openDocument',
    ] as const) {
      expect(key in handles, key).toBe(true)
    }
  })

  it('diag 读面透传装配诊断缝（emit 面）', () => {
    const register = registerSpyOf()
    const { ctx, diag } = makeCtx(register)
    registerForgeWorkbench(ctx, component)
    const registered = register.mock.calls[0]![1]!
    const element = registered(fakeProps())
    element.props.handles?.diag?.({ event: 'probe' })
    expect(diag).toHaveLength(2)
    expect(diag[1]!.event).toBe('probe')
  })

  it('时序（disc-19）：desktopWorkbenches 先注册、sessions/workspaces 后到——projectFollow 回退调用期现查', () => {
    const register = registerSpyOf()
    const { ctx, diag } = makeCtx(register)
    registerForgeWorkbench(ctx, component)
    const registered = register.mock.calls[0]![1]!
    const element = registered(fakeProps())
    const follow = element.props.handles.projectFollow
    if (follow === undefined) throw new Error('projectFollow 缺席')
    const absentCount = (): number =>
      diag.filter(
        (row) => row.event === 'forge-workbench.project-follow-services-absent',
      ).length
    const unsubscribeBefore = follow.subscribe(() => undefined)
    unsubscribeBefore()
    expect(absentCount()).toBe(1)
    installAnchorFiber({
      sessions: lateSessionsFace(),
      workspaces: lateWorkspacesFace(),
    })
    const unsubscribeAfter = follow.subscribe(() => undefined)
    unsubscribeAfter()
    installAnchorFiber(undefined)
    expect(absentCount()).toBe(1)
  })
})

const SESSION_ROW: SessionSummary = {
  id: SessionId('s-1'),
  displayTitle: 's-1',
  running: false,
  blank: false,
  updatedAt: 0,
  retainedBy: { mainView: 1 },
}

function lateSessionsFace(): WorkbenchSessionsFace {
  return {
    list: {
      getSnapshot: () => ({
        ids: [SessionId('s-1')],
        byId: { [SessionId('s-1')]: SESSION_ROW },
        phase: 'pending',
        projectionsBySession: {},
      }),
      subscribe: () => () => undefined,
    },
  }
}

function lateWorkspacesFace(): WorkbenchWorkspacesFace {
  return {
    list: {
      getSnapshot: () => ({
        items: [
          {
            workspaceId: WorkspaceId('ws-1'),
            path: 'D:\\ws\\a',
            title: 'a',
            sessionIds: [SessionId('s-1')],
            createdAt: '',
            updatedAt: '',
          },
        ],
        archivedSessionIds: [],
        pinnedSessionIds: [],
        state: 'idle',
        phase: 'pending',
        error: null,
      }),
      subscribe: () => () => undefined,
    },
  }
}

describe('正式装配不读测试开关（AC 6——结构 pin）', () => {
  const entrySource = readFileSync(
    join(process.cwd(), 'plugins/forge/ui/index.ts'),
    'utf8',
  )
  const skeletonRegisterSource = readFileSync(
    join(process.cwd(), 'plugins/forge/ui/workbench/skeleton/register.ts'),
    'utf8',
  )

  it('ui/index.ts 的 apply 只调一次 registerForgeWorkbench，装配函数零测试开关读取', () => {
    expect(entrySource.split('registerForgeWorkbench(').length - 1).toBe(1)
    expect(entrySource).not.toMatch(/process\.env/)
    expect(entrySource).not.toMatch(/FORGE_[A-Z_]*TEST/i)
    expect(skeletonRegisterSource).not.toMatch(/process\.env/)
    expect(skeletonRegisterSource).not.toMatch(/FORGE_[A-Z_]*TEST/i)
  })

  it('注册逻辑只从装配函数收到的上下文取宿主服务（ctx 形参直读，零模块级查找）', () => {
    expect(skeletonRegisterSource).toContain('ctx.desktopWorkbenches')
    expect(skeletonRegisterSource).not.toContain("import('")
  })
})
describe('registerForgeWorkbench 新会话端口', () => {
  const ownProps = (): ForgeWorkbenchProps => ({
    service: { register: () => (): void => undefined },
    entry: { id: 'forge-workbench' },
    active: true,
  })

  function fixtureWithNewSession(): {
    ctx: Context
    register: ReturnType<typeof registerSpyOf>
    newSession: ReturnType<
      typeof vi.fn<(workspaceId?: string) => Promise<string>>
    >
  } {
    const register = registerSpyOf()
    const newSession = vi.fn<(workspaceId?: string) => Promise<string>>(() =>
      Promise.resolve('s-1'),
    )
    const { ctx } = makeCtx(register)
    ctx.set('desktopWorkbenches', { register, newSession })
    return { ctx, register, newSession }
  }

  it('handles.newSession 走 desktopWorkbenches.newSession；无锚服务时工作区交宿主缺省', async () => {
    const { ctx, register, newSession } = fixtureWithNewSession()
    registerForgeWorkbench(ctx, component)
    const handles = register.mock.calls[0]![1](ownProps()).props.handles
    await handles?.newSession?.newSession()
    expect(newSession).toHaveBeenCalledTimes(1)
    expect(newSession).toHaveBeenCalledWith(undefined)
  })

  it('服务缺席 newSession 方法：不抛、落 warn 诊断', async () => {
    const register = registerSpyOf()
    const { ctx, diag } = makeCtx(register)
    registerForgeWorkbench(ctx, component)
    const handles = register.mock.calls[0]![1](ownProps()).props.handles
    await handles?.newSession?.newSession()
    expect(
      diag.some((row) => row.event === 'forge-workbench.new-session-absent'),
    ).toBe(true)
  })
})
