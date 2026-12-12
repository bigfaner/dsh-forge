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
    await fiber.dispose().catch(() => undefined)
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

  constructor(ctx: Context) {
    super(ctx, 'remote')
  }

  async $mount(
    contribution: TypertRemoteContribution,
  ): Promise<TypertDisposer> {
    this.mounted.push(contribution)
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
    await new Promise((resolve) => setTimeout(resolve, 20))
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
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    vi.spyOn(console, 'info').mockImplementation(() => undefined)
    resetKnowledgeAnchors()
    const ctx = new Context()
    const slots = fakeSlots()
    const locale = fakeLocale()
    ctx.provide('slots', slots)
    ctx.provide('locale', locale)
    const remote = new FakeClientRemote(ctx)
    const fiber = ctx.plugin(knowledgeClient)
    await fiber
    await new Promise((resolve) => setTimeout(resolve, 20))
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
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(ctx.get('remote', false)).toBeUndefined()
    expect(ctx.get('slots', false)).toBeUndefined()
    const warnLines = warnSpy.mock.calls.map((call) => String(call[0]))
    expect(
      warnLines.some((line) => line.includes('ctx.remote.$mount absent')),
    ).toBe(true)
  })
})
