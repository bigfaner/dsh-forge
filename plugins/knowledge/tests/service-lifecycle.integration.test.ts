import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import { Context, Service } from '@deepseek-ai/cordis'
import type { Fiber } from '@deepseek-ai/cordis'
import type {
  ToolDefinition,
  ToolRegistrationOptions,
  ToolsService,
} from '@deepseek-ai/dsh-tools'
import type {
  PromptSection,
  SystemPrompt,
} from '@deepseek-ai/dsh-system-prompt'
import type {
  TypertDisposer,
  TypertRemoteContribution,
} from '@deepseek-ai/dsh-typert-protocol'
import knowledgePlugin, { KNOWLEDGE_SERVICE_NAME } from '../host/index.js'
import type { KnowledgeService } from '../host/service/index.js'
import type {
  KnowledgePromptSection,
  KnowledgeWorkspaceRegistryFace,
} from '../host/tools/faces.js'
import type { DiagEventPayload } from '@dsh-forge/lib-api/diag'
import { knowledgeClient, KNOWLEDGE_PANEL_KEY, MAIN_SLOT } from '../ui/faces.js'
import {
  FORGE_KNOWLEDGE_LOCALE_NS,
  type LocaleServiceFace,
} from '../ui/locale.js'
import {
  FORGE_KNOWLEDGE_REMOTE_FACE_ANCHOR_KEY,
  FORGE_KNOWLEDGE_REMOTE_MOUNT_SETTLED_ANCHOR_KEY,
} from '../ui/rpc.js'
import { forgePageScopeOf } from '@dsh-forge/lib-ui/rpc-core'
import type {
  KeyedSectionComponent,
  KeyedSectionRegisterOptions,
  SectionSlotsFace,
} from '@dsh-forge/lib-ui/keyed-section-component'
import { TYPERT_REMOTE } from '../dist/typert.remote-client.js'

const prevEnv = {
  DSH_HOME: process.env.DSH_HOME,
  DSH_FORGE_TASKS_HOME: process.env.DSH_FORGE_TASKS_HOME,
}
delete process.env.DSH_HOME
delete process.env.DSH_FORGE_TASKS_HOME

const tempDirs: string[] = []
function tempDbFile(): string {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-forge-kn-lifecycle-'))
  tempDirs.push(dir)
  return join(dir, 'knowledge.db')
}

const hostFibers: (Fiber & PromiseLike<Fiber>)[] = []

afterAll(async () => {
  for (const fiber of hostFibers) {
    await Promise.resolve(fiber.dispose()).catch(() => undefined)
  }
  for (const [key, value] of Object.entries(prevEnv)) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  for (const dir of tempDirs) {
    try {
      rmSync(dir, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 50,
      })
    } catch (error) {
      void error
    }
  }
})

interface KnowledgeHarness {
  readonly registeredTools: ToolDefinition[]
  readonly sections: KnowledgePromptSection[]
  readonly tools: Pick<ToolsService, 'register'>
  readonly systemPrompt: Pick<SystemPrompt, 'section'>
  readonly workspaceRegistry: KnowledgeWorkspaceRegistryFace
}

function harness(): KnowledgeHarness {
  const registeredTools: ToolDefinition[] = []
  const sections: KnowledgePromptSection[] = []
  return {
    registeredTools,
    sections,
    tools: {
      register: (
        definition: ToolDefinition,
        _options?: ToolRegistrationOptions,
      ) => {
        registeredTools.push(definition)
        return () => {}
      },
    },
    systemPrompt: {
      section: (section: PromptSection) => {
        sections.push(section)
        return () => {}
      },
    },
    workspaceRegistry: { list: () => [], get: () => undefined },
  }
}

const KNOWLEDGE_TOOL_NAMES = [
  'knowledge_browse',
  'knowledge_read',
  'knowledge_read_abstract',
  'knowledge_reinstate',
  'knowledge_search',
  'knowledge_supersede',
  'knowledge_write',
]

class FakeNamespaceService extends Service {
  constructor(ctx: Context) {
    super(ctx, 'remote.forgeKnowledge')
  }
}

class FakeClientRemote extends Service {
  readonly mounted: TypertRemoteContribution[] = []

  constructor(
    ctx: Context,
    private readonly genId = 'default',
    private readonly mountLog: string[] = [],
  ) {
    super(ctx, 'remote')
  }

  async $mount(
    contribution: TypertRemoteContribution,
  ): Promise<TypertDisposer> {
    this.mounted.push(contribution)
    this.mountLog.push(this.genId)
    await new Promise((resolve) => setTimeout(resolve, 0))
    this.ctx.plugin({
      name: 'remote.forgeKnowledge',
      apply: (scope: Context) => {
        const svc = new FakeNamespaceService(scope)
        Object.defineProperty(svc, 'browse', {
          configurable: true,
          enumerable: true,
          get() {
            return async () => ({ ok: true, value: [] })
          },
        })
      },
    })
    return async () => undefined
  }
}

function fakeSlots(): SectionSlotsFace & { readonly registered: string[] } {
  const registered: string[] = []
  return {
    registered,
    inject: (
      _key: string,
      callback: () => (() => void) | undefined,
    ): (() => void) | undefined => {
      callback()
      return () => {}
    },
    register: (
      options: KeyedSectionRegisterOptions,
      _component: KeyedSectionComponent,
    ): (() => void) | undefined => {
      registered.push(`${options.name}:${options.key ?? options.id ?? ''}`)
      return () => {}
    },
  }
}

function fakeLocale(): LocaleServiceFace & { readonly entries: string[] } {
  const entries: string[] = []
  return {
    entries,
    register: (ns: string, localeId: string, _dict: Record<string, string>) => {
      entries.push(`${ns}:${localeId}`)
      return () => {}
    },
    bind: () => (key: string) => key,
  }
}

function resetKnowledgeAnchors(): void {
  const scope = forgePageScopeOf()
  delete scope[FORGE_KNOWLEDGE_REMOTE_FACE_ANCHOR_KEY]
  delete scope[FORGE_KNOWLEDGE_REMOTE_MOUNT_SETTLED_ANCHOR_KEY]
}

function silenceConsole(): void {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  vi.spyOn(console, 'info').mockImplementation(() => undefined)
}

function tick(ms = 20): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

afterEach(() => {
  resetKnowledgeAnchors()
  vi.restoreAllMocks()
})

describe('knowledge 服务生命周期（真实 cordis Context 集成）', () => {
  it('静态 inject 声明 = tools/systemPrompt/workspaceRegistry 三必需服务', () => {
    expect([...knowledgePlugin.inject].sort()).toEqual([
      'systemPrompt',
      'tools',
      'workspaceRegistry',
    ])
  })

  it('真实 Context 上必需服务缺席保持未装载、补齐后自动激活（服务与注册面全量落座）', async () => {
    const rec = harness()
    const ctx = new Context()
    const fiber = ctx.plugin(knowledgePlugin, { dbFile: tempDbFile() })
    hostFibers.push(fiber)
    await tick()
    expect(ctx.get(KNOWLEDGE_SERVICE_NAME, false)).toBeUndefined()
    expect(rec.registeredTools).toEqual([])
    expect(rec.sections).toEqual([])
    ctx.provide('tools', rec.tools)
    ctx.provide('systemPrompt', rec.systemPrompt)
    ctx.provide('workspaceRegistry', rec.workspaceRegistry)
    await fiber
    const service: KnowledgeService | undefined = ctx.get(
      KNOWLEDGE_SERVICE_NAME,
      false,
    )
    expect(typeof service?.search).toBe('function')
    expect(rec.registeredTools.map((tool) => tool.name).sort()).toEqual(
      KNOWLEDGE_TOOL_NAMES,
    )
    expect(rec.sections.length).toBeGreaterThan(0)
  })

  it('dshHomePath 经 ctx.get(..., false) 类型化读取并生效：在场零降级告警、缺席降级告警留痕', async () => {
    const forgeHome = join(tmpdir(), 'dsh-forge-kn-lifecycle-forgework')
    const dshHome: NonNullable<Context['dshHomePath']> = (
      ...segments: string[]
    ) => join(forgeHome, ...segments)
    const presentCtx = new Context()
    presentCtx.provide('dshHomePath', dshHome)
    const presentDiag: DiagEventPayload[] = []
    presentCtx.on('diag/log', (payload) => {
      presentDiag.push(payload)
    })
    await presentCtx.plugin(knowledgePlugin, { dbFile: tempDbFile() })
    expect(
      presentDiag.some(
        (payload) => payload.event === 'knowledge-forge-root-fallback',
      ),
    ).toBe(false)
    const probe = presentCtx.get('dshHomePath', false)
    expect(probe).toBe(dshHome)
    expect(probe?.('forge')).toBe(join(forgeHome, 'forge'))

    const absentRec = harness()
    const absentCtx = new Context()
    absentCtx.provide('tools', absentRec.tools)
    absentCtx.provide('systemPrompt', absentRec.systemPrompt)
    absentCtx.provide('workspaceRegistry', absentRec.workspaceRegistry)
    const absentDiag: DiagEventPayload[] = []
    absentCtx.on('diag/log', (payload) => {
      absentDiag.push(payload)
    })
    await absentCtx.plugin(knowledgePlugin, { dbFile: tempDbFile() })
    expect(absentCtx.get('dshHomePath', false)).toBeUndefined()
    expect(
      absentDiag.some(
        (payload) =>
          payload.event === 'knowledge-forge-root-fallback' &&
          payload.level === 'warn',
      ),
    ).toBe(true)
  })

  it('client 侧可降级服务（remote/slots/locale）类型化读取并在消费点生效：$mount 贡献 + 四面注册 + 词典登记', async () => {
    silenceConsole()
    resetKnowledgeAnchors()
    const ctx = new Context()
    const slots = fakeSlots()
    const locale = fakeLocale()
    ctx.provide('slots', slots)
    ctx.provide('locale', locale)
    const remote = new FakeClientRemote(ctx)
    const fiber = ctx.plugin(knowledgeClient)
    await fiber
    await tick()
    const remoteRead = ctx.get('remote', false)
    expect(typeof remoteRead?.$mount).toBe('function')
    expect(remote.mounted).toEqual([TYPERT_REMOTE])
    expect(ctx.get('slots', false)).toBe(slots)
    expect(ctx.get('locale', false)).toBe(locale)
    expect(slots.registered).toContain(`${MAIN_SLOT}:${KNOWLEDGE_PANEL_KEY}`)
    expect(slots.registered).toHaveLength(4)
    expect(locale.entries).toEqual([
      `${FORGE_KNOWLEDGE_LOCALE_NS}:zh`,
      `${FORGE_KNOWLEDGE_LOCALE_NS}:en`,
    ])
  })

  it('client 侧 remote 缺席：ctx.get(..., false) 取 undefined 诚实降级（零 $mount、slots 零消费）', async () => {
    const warnSpy = vi
      .spyOn(console, 'warn')
      .mockImplementation(() => undefined)
    vi.spyOn(console, 'info').mockImplementation(() => undefined)
    resetKnowledgeAnchors()
    const ctx = new Context()
    knowledgeClient.apply(ctx)
    await tick()
    expect(ctx.get('remote', false)).toBeUndefined()
    expect(ctx.get('slots', false)).toBeUndefined()
    const warnLines = warnSpy.mock.calls.map((call) => String(call[0]))
    expect(
      warnLines.some((line) => line.includes('ctx.remote.$mount absent')),
    ).toBe(true)
  })

  it('三态·缺席走降级路径：可降级服务缺席激活不抛错，消费点走降级路径且诚实诊断留痕', async () => {
    const warnSpy = vi
      .spyOn(console, 'warn')
      .mockImplementation(() => undefined)
    vi.spyOn(console, 'info').mockImplementation(() => undefined)
    resetKnowledgeAnchors()
    const ctx = new Context()
    const slots = fakeSlots()
    const locale = fakeLocale()
    ctx.provide('slots', slots)
    ctx.provide('locale', locale)
    expect(() => knowledgeClient.apply(ctx)).not.toThrow()
    await tick()
    expect(ctx.get('remote', false)).toBeUndefined()
    expect(slots.registered).toEqual([])
    expect(locale.entries).toEqual([])
    const warnLines = warnSpy.mock.calls.map((call) => String(call[0]))
    expect(
      warnLines.some((line) => line.includes('ctx.remote.$mount absent')),
    ).toBe(true)
    expect(
      warnLines.some((line) => line.includes('remote.forgeKnowledge')),
    ).toBe(false)
  })

  it('三态·服务迟到后消费点可取到：缺席激活消费一次后运行期提供服务，消费点立即经 ctx.get(..., false) 取到迟到实例', async () => {
    silenceConsole()
    resetKnowledgeAnchors()
    const ctx = new Context()
    const slots = fakeSlots()
    const locale = fakeLocale()
    ctx.provide('slots', slots)
    ctx.provide('locale', locale)
    knowledgeClient.apply(ctx)
    await tick()
    expect(ctx.get('remote', false)).toBeUndefined()
    expect(slots.registered).toEqual([])
    expect(locale.entries).toEqual([])
    const mountLog: string[] = []
    const lateRemote = new FakeClientRemote(ctx, 'late', mountLog)
    await lateRemote.$mount(TYPERT_REMOTE)
    await tick()
    const lateRead = ctx.get('remote', false)
    expect(typeof lateRead?.$mount).toBe('function')
    expect(lateRemote.mounted).toEqual([TYPERT_REMOTE])
    expect(slots.registered).toHaveLength(4)
    expect(slots.registered).toContain(`${MAIN_SLOT}:${KNOWLEDGE_PANEL_KEY}`)
    expect(locale.entries).toEqual([
      `${FORGE_KNOWLEDGE_LOCALE_NS}:zh`,
      `${FORGE_KNOWLEDGE_LOCALE_NS}:en`,
    ])
  })

  it('三态·服务重载后消费点取到新实例：A 卸载后消费点无陈旧引用，重装配命中 B 且 A 不再被调用', async () => {
    silenceConsole()
    resetKnowledgeAnchors()
    const ctx = new Context()
    const slots = fakeSlots()
    const locale = fakeLocale()
    ctx.provide('slots', slots)
    ctx.provide('locale', locale)
    const mountLog: string[] = []
    let remoteA!: FakeClientRemote
    const fiberA = ctx.plugin({
      name: 'remote-provider-a',
      apply: (scope: Context) => {
        remoteA = new FakeClientRemote(scope, 'A', mountLog)
      },
    })
    hostFibers.push(fiberA)
    await fiberA
    const fiberGenA = ctx.plugin(knowledgeClient)
    hostFibers.push(fiberGenA)
    await fiberGenA
    await tick()
    expect(mountLog).toEqual(['A'])
    expect(remoteA.mounted).toEqual([TYPERT_REMOTE])
    expect(typeof ctx.get('remote', false)?.$mount).toBe('function')
    expect(slots.registered).toHaveLength(4)
    expect(locale.entries).toHaveLength(2)

    await fiberGenA.dispose()
    await fiberA.dispose()
    await tick()
    expect(ctx.get('remote', false)).toBeUndefined()

    let remoteB!: FakeClientRemote
    const fiberB = ctx.plugin({
      name: 'remote-provider-b',
      apply: (scope: Context) => {
        remoteB = new FakeClientRemote(scope, 'B', mountLog)
      },
    })
    hostFibers.push(fiberB)
    await fiberB
    const fiberGenB = ctx.plugin(knowledgeClient)
    hostFibers.push(fiberGenB)
    await fiberGenB
    await tick()
    expect(mountLog).toEqual(['A', 'B'])
    expect(remoteB.mounted).toEqual([TYPERT_REMOTE])
    expect(remoteA.mounted).toEqual([TYPERT_REMOTE])
    expect(typeof ctx.get('remote', false)?.$mount).toBe('function')
    expect(slots.registered).toHaveLength(8)
    expect(locale.entries).toHaveLength(4)
    expect(
      slots.registered.filter(
        (name) => name === `${MAIN_SLOT}:${KNOWLEDGE_PANEL_KEY}`,
      ),
    ).toHaveLength(2)
  })
})
