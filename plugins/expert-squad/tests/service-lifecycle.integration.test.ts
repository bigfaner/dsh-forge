import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import type { Fiber, FiberState } from '@deepseek-ai/cordis'
import { Storage } from '@deepseek-ai/dsh-storage'
import * as StorageDomain from '@deepseek-ai/dsh-storage-domain'
import * as StorageJson from '@deepseek-ai/dsh-storage-json'
import { dshHomePath } from '@deepseek-ai/dsh-home-paths'
import type { SessionStore } from '@deepseek-ai/dsh-session'
import type { ToolsService } from '@deepseek-ai/dsh-tools'
import { DIAG_EVENT, type DiagEventPayload } from '@dsh-forge/lib-api/diag'
import { EXPERTS_SERVICE_KEY } from '@dsh-forge/lib-api/expert-squad'
import expertSquadPlugin from '../host/index.js'
import type { ExpertsService } from '../host/registry.js'

type RequiredServiceName = 'subagents' | 'skills' | 'agentPresets'

const FIBER_STATE_PENDING: FiberState = 0 as FiberState
const FIBER_STATE_ACTIVE: FiberState = 2 as FiberState

const ABSENT_WARN_EVENTS: ReadonlySet<string> = new Set([
  'expert-squad-storage-absent',
  'expert-squad-sessions-absent',
  'expert-squad-tools-absent',
  'expert-squad-dsh-home-degraded',
])

interface DiagRecord {
  level: DiagEventPayload['level']
  event: string
  message: string
}

const tmpRoots: string[] = []
const liveFibers: Fiber[] = []
let savedDshHome: string | undefined

afterEach(async () => {
  for (const fiber of liveFibers.splice(0)) await fiber.dispose()
  if (savedDshHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = savedDshHome
  savedDshHome = undefined
  for (const root of tmpRoots.splice(0)) {
    try {
      rmSync(root, {
        recursive: true,
        force: true,
        maxRetries: 3,
        retryDelay: 200,
      })
    } catch {}
  }
})

function tmpRoot(label: string): string {
  const dir = mkdtempSync(join(tmpdir(), `expert-squad-lifecycle-${label}-`))
  tmpRoots.push(dir)
  return dir
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function waitFor(
  what: string,
  probe: () => boolean,
  timeoutMs = 3000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (!probe()) {
    if (Date.now() > deadline) throw new Error(`waitFor timeout: ${what}`)
    await waitMs(20)
  }
}

function collectDiags(ctx: Context): DiagRecord[] {
  const records: DiagRecord[] = []
  ctx.on(DIAG_EVENT, (payload: DiagEventPayload) => {
    records.push({
      level: payload.level,
      event: payload.event,
      message: payload.message,
    })
  })
  return records
}

function provideOneRequired(ctx: Context, name: RequiredServiceName): void {
  if (name === 'subagents') ctx.reflect.provide('subagents', {})
  else if (name === 'skills') ctx.reflect.provide('skills', {})
  else ctx.reflect.provide('agentPresets', {})
}

function provideRequiredServices(
  ctx: Context,
  omit?: RequiredServiceName,
): void {
  ctx.reflect.provide('connection', { fetch: { register: (): void => {} } })
  if (omit !== 'subagents') provideOneRequired(ctx, 'subagents')
  if (omit !== 'skills') provideOneRequired(ctx, 'skills')
  if (omit !== 'agentPresets') provideOneRequired(ctx, 'agentPresets')
  ctx.reflect.provide('systemPrompt', { section: (): readonly [] => [] })
}

function mountPlugin(missing?: RequiredServiceName): {
  ctx: Context
  fiber: Fiber
  diags: DiagRecord[]
} {
  const ctx = new Context()
  provideRequiredServices(ctx, missing)
  const diags = collectDiags(ctx)
  const fiber = ctx.plugin(expertSquadPlugin)
  liveFibers.push(fiber)
  return { ctx, fiber, diags }
}

interface DshHomeSpy {
  readonly spy: typeof dshHomePath
  readonly root: string
  calls(): number
}

function makeDshHomeSpy(label: string): DshHomeSpy {
  let calls = 0
  const root = tmpRoot(`dsh-home-${label}`)
  const spy: typeof dshHomePath = (...segments: string[]): string => {
    calls += 1
    return join(root, ...segments)
  }
  return { spy, root, calls: () => calls }
}

function toolsFaceSink(
  names: string[],
): Pick<ToolsService, 'register' | 'schemas'> {
  return {
    register: (definition): (() => void) => {
      names.push(definition.name)
      return () => {}
    },
    schemas: () => [],
  }
}

function expertsServiceOf(ctx: Context): ExpertsService {
  const experts: ExpertsService | undefined =
    ctx.reflect.get(EXPERTS_SERVICE_KEY)
  expect(typeof experts?.registerRoot).toBe('function')
  return experts as ExpertsService
}

function triggerRootsRescan(
  ctx: Context,
  experts: ExpertsService,
  label: string,
): void {
  experts.registerRoot(ctx, tmpRoot(`rescan-${label}`), `lifecycle-${label}`)
}

describe('expert-squad 进程内真 cordis 装配', () => {
  it('expertSquadPlugin.inject 声明必需官方服务（subagents/skills/agentPresets）', () => {
    expect(expertSquadPlugin.inject).toEqual(
      expect.arrayContaining(['subagents', 'skills', 'agentPresets']),
    )
  })

  it.each<RequiredServiceName>(['subagents', 'skills', 'agentPresets'])(
    '必需服务 %s 缺席：fiber 保持 PENDING，补齐后自动激活并 provide experts 服务',
    async (missing) => {
      const { ctx, fiber } = mountPlugin(missing)
      expect(fiber.state).toBe(FIBER_STATE_PENDING)
      await waitMs(50)
      expect(fiber.state).toBe(FIBER_STATE_PENDING)
      provideOneRequired(ctx, missing)
      await fiber
      expect(fiber.state).toBe(FIBER_STATE_ACTIVE)
      const experts: ExpertsService | undefined =
        ctx.reflect.get(EXPERTS_SERVICE_KEY)
      expect(typeof experts?.list).toBe('function')
    },
  )

  it('可降级服务在场：storage/dshHomePath/sessions/tools 经 ctx.get(false) 类型化取用并生效', async () => {
    const home = tmpRoot('dsh-home')
    savedDshHome = process.env.DSH_HOME
    process.env.DSH_HOME = home
    const storageRoot = tmpRoot('storage')

    const dshHomeCalls: string[][] = []
    const dshHomeSpy: typeof dshHomePath = (...segments: string[]): string => {
      dshHomeCalls.push(segments)
      return dshHomePath(...segments)
    }
    const sessionsFace: Pick<SessionStore, 'get'> = {
      get: () => undefined,
    }
    const registeredToolNames: string[] = []
    const toolsFace: Pick<ToolsService, 'register' | 'schemas'> = {
      register: (definition): (() => void) => {
        registeredToolNames.push(definition.name)
        return () => {}
      },
      schemas: () => [],
    }

    const ctx = new Context()
    const diags = collectDiags(ctx)
    await ctx.plugin(Storage)
    await ctx.plugin(StorageJson, { root: storageRoot })
    await ctx.plugin(StorageDomain, { backend: 'json' })
    provideRequiredServices(ctx)
    ctx.reflect.provide('dshHomePath', dshHomeSpy)
    ctx.reflect.provide('sessions', sessionsFace)
    ctx.reflect.provide('tools', toolsFace)

    const fiber = ctx.plugin(expertSquadPlugin)
    liveFibers.push(fiber)
    await fiber
    expect(fiber.state).toBe(FIBER_STATE_ACTIVE)

    const storageSvc = ctx.get?.('storage', false)
    const sessionsSvc = ctx.get?.('sessions', false)
    const toolsSvc = ctx.get?.('tools', false)
    const dshHomeSvc = ctx.get?.('dshHomePath', false)
    expect(typeof storageSvc?.domain?.open).toBe('function')
    expect(typeof sessionsSvc?.get).toBe('function')
    expect(typeof toolsSvc?.register).toBe('function')
    expect(typeof dshHomeSvc).toBe('function')

    expect(registeredToolNames.length).toBeGreaterThan(0)
    expect(dshHomeCalls).toContainEqual(['forge'])
    expect(
      diags.filter(
        (record) =>
          record.level === 'warn' && ABSENT_WARN_EVENTS.has(record.event),
      ),
    ).toEqual([])
  })
})

describe('可降级服务三态时序（缺席降级 / 迟到可达 / 重载换新）', () => {
  it('缺席：四项可降级服务全缺，插件激活走各自降级路径并诚实 warn', async () => {
    savedDshHome = process.env.DSH_HOME
    delete process.env.DSH_HOME
    const { ctx, fiber, diags } = mountPlugin()
    await fiber
    expect(fiber.state).toBe(FIBER_STATE_ACTIVE)

    expect(ctx.get?.('storage', false)).toBeUndefined()
    expect(ctx.get?.('sessions', false)).toBeUndefined()
    expect(ctx.get?.('tools', false)).toBeUndefined()
    expect(ctx.get?.('dshHomePath', false)).toBeUndefined()

    const warnRecords = diags.filter((record) => record.level === 'warn')
    expect(warnRecords.map((record) => record.event)).toEqual(
      expect.arrayContaining([
        'expert-squad-storage-absent',
        'expert-squad-sessions-absent',
        'expert-squad-tools-absent',
        'expert-squad-dsh-home-degraded',
      ]),
    )
    const dshHomeDegraded = warnRecords.find(
      (record) => record.event === 'expert-squad-dsh-home-degraded',
    )
    expect(dshHomeDegraded?.message).toContain('dshHomePath 缺席')

    const experts: ExpertsService | undefined =
      ctx.reflect.get(EXPERTS_SERVICE_KEY)
    expect(typeof experts?.list).toBe('function')
  })

  it('迟到：dshHomePath 激活后中途提供，消费点换代即现查命中迟到实例', async () => {
    savedDshHome = process.env.DSH_HOME
    delete process.env.DSH_HOME
    const { ctx, fiber, diags } = mountPlugin()
    await fiber

    const degradedBefore = diags.filter(
      (record) => record.event === 'expert-squad-dsh-home-degraded',
    ).length
    expect(degradedBefore).toBeGreaterThan(0)
    expect(ctx.get?.('dshHomePath', false)).toBeUndefined()

    const lateSpy = makeDshHomeSpy('late')
    ctx.reflect.provide('dshHomePath', lateSpy.spy)
    expect(ctx.get?.('dshHomePath', false)).toBe(lateSpy.spy)

    triggerRootsRescan(ctx, expertsServiceOf(ctx), 'late')
    await waitFor('dshHomePath 迟到实例被消费点现查命中', () => {
      return lateSpy.calls() > 0
    })

    const degradedAfter = diags.filter(
      (record) => record.event === 'expert-squad-dsh-home-degraded',
    ).length
    expect(degradedAfter).toBe(degradedBefore)
  })

  it('重载：dshHomePath 提供者卸载换新实例，消费点命中 B 且 A 不再被调用', async () => {
    savedDshHome = process.env.DSH_HOME
    process.env.DSH_HOME = tmpRoot('dsh-home-reload-env')
    const ctx = new Context()
    const diags = collectDiags(ctx)
    provideRequiredServices(ctx)

    const spyA = makeDshHomeSpy('reload-a')
    const unloadA = ctx.reflect.provide('dshHomePath', spyA.spy)
    const fiberA = ctx.plugin(expertSquadPlugin)
    liveFibers.push(fiberA)
    await fiberA
    expect(fiberA.state).toBe(FIBER_STATE_ACTIVE)
    expect(spyA.calls()).toBeGreaterThan(0)

    const experts = expertsServiceOf(ctx)
    triggerRootsRescan(ctx, experts, 'reload-a')
    const callsAfterMount = spyA.calls()
    await waitFor('A 实例被换代消费再次命中', () => {
      return spyA.calls() > callsAfterMount
    })
    const callsBeforeSwap = spyA.calls()

    await unloadA()
    expect(ctx.get?.('dshHomePath', false)).toBeUndefined()

    const spyB = makeDshHomeSpy('reload-b')
    ctx.reflect.provide('dshHomePath', spyB.spy)
    expect(ctx.get?.('dshHomePath', false)).toBe(spyB.spy)

    triggerRootsRescan(ctx, experts, 'reload-b')
    await waitFor('B 实例被换代消费命中', () => {
      return spyB.calls() > 0
    })
    expect(spyA.calls()).toBe(callsBeforeSwap)
    expect(
      diags.filter(
        (record) => record.event === 'expert-squad-dsh-home-degraded',
      ),
    ).toEqual([])
  })

  it('重载：tools 提供者换新实例后重装插件命中 B，A 不再被调用', async () => {
    savedDshHome = process.env.DSH_HOME
    process.env.DSH_HOME = tmpRoot('dsh-home-tools-reload-env')
    const ctx = new Context()
    provideRequiredServices(ctx)

    const namesA: string[] = []
    const unloadToolsA = ctx.reflect.provide('tools', toolsFaceSink(namesA))
    const fiberA = ctx.plugin(expertSquadPlugin)
    liveFibers.push(fiberA)
    await fiberA
    expect(fiberA.state).toBe(FIBER_STATE_ACTIVE)
    expect(namesA.length).toBeGreaterThan(0)
    expect(typeof ctx.get?.('tools', false)?.register).toBe('function')

    await fiberA.dispose()
    await unloadToolsA()
    expect(ctx.get?.('tools', false)).toBeUndefined()
    const namesAAfterSwap = namesA.length

    const namesB: string[] = []
    ctx.reflect.provide('tools', toolsFaceSink(namesB))
    const fiberB = ctx.plugin(expertSquadPlugin)
    liveFibers.push(fiberB)
    await fiberB
    expect(fiberB.state).toBe(FIBER_STATE_ACTIVE)
    expect(namesB.length).toBeGreaterThan(0)
    expect(typeof ctx.get?.('tools', false)?.register).toBe('function')
    expect(namesA.length).toBe(namesAAfterSwap)
    expect(namesB).toEqual(namesA)
  })
})
