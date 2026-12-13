import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type {
  CommandExecution,
  CommandSubmitAttachment,
} from '@deepseek-ai/dsh-commands/types'
import { SessionId } from '@deepseek-ai/dsh-session'
import { UserQuestionService } from '@deepseek-ai/dsh-user-questions'
import type { AskUserQuestionRequestEvent } from '@deepseek-ai/dsh-user-questions/types'
import type { ToolDefinition, ToolRunContext } from '@deepseek-ai/dsh-tools'
import type {
  RemoteResult,
  TypertRemoteContribution,
} from '@deepseek-ai/dsh-typert-protocol'
import { afterEach, describe, expect, it } from 'vitest'
import specPlugin from '../host/index.js'
import type { SpecHostContext } from '../host/faces.js'
import type {
  ForgeSpecState,
  SessionProjectionsFace,
} from '../host/collab/projection.js'
import { FORGE_PIPELINE_SECTION_NAME } from '../host/prompt/index.js'
import { FORGE_SPECS_REMOTE_CONTRIBUTION, specClient } from '../ui/index.js'
import { SpecChip } from '../ui/spec-chip.js'
import {
  createExecSession,
  execAgentOf,
  findToolByName,
  toolExecFace,
  turnBoundaryFace,
} from './support/index.js'

const FIBER_STATE_PENDING = 0
const FIBER_STATE_ACTIVE = 2

const CONFIRM_QUESTION_ID = 'forge-exit-spec-confirm'
const AGREE_LABEL = '退出 Spec 状态'
const CHIP_SLOT_KEY = 'conversation.input.left'

const ACTIVE_STATE: ForgeSpecState = { active: true, slug: 'it-spec' }

type SpecCordisEntry = (
  ctx: Context,
  config: Parameters<typeof specPlugin>[1],
) => () => void

interface SpecChipSlotEntry {
  readonly name: string
  readonly id: string
  inject(sessionId: string): {
    readonly onExit: () => Promise<
      RemoteResult<CommandExecution | undefined> | undefined
    >
  }
}

function toolsFaceOf(registered: ToolDefinition[]): SpecHostContext['tools'] {
  return {
    register: (definition) => {
      registered.push(definition)
      return () => {}
    },
    get: () => undefined,
  }
}

function systemPromptFaceOf(
  sections: string[],
): SpecHostContext['systemPrompt'] {
  return {
    section: (section) => {
      sections.push(section.name)
      return () => {}
    },
  }
}

function sessionProjectionsFaceOf(): SessionProjectionsFace {
  return {
    register: () => Promise.resolve({ stateOf: () => ACTIVE_STATE }),
  }
}

function agentsFaceOf(current: { agent?: Agent }): SpecHostContext['agents'] {
  return { ...turnBoundaryFace(), get: () => current.agent }
}

interface SpecWorld {
  readonly ctx: Context
  readonly fiber: ReturnType<Context['plugin']>
  readonly registered: ToolDefinition[]
  readonly sections: string[]
  readonly current: { agent?: Agent }
  exitTool(): ToolDefinition
  newExec(): ToolRunContext
  dispose(): Promise<void>
}

let sessionSeq = 0

async function mountSpecWorld(): Promise<SpecWorld> {
  const home = mkdtempSync(join(tmpdir(), 'spec-it-home-'))
  const ctx = new Context()
  const registered: ToolDefinition[] = []
  const sections: string[] = []
  const current: { agent?: Agent } = {}
  ctx.provide('tools', toolsFaceOf(registered))
  ctx.provide('systemPrompt', systemPromptFaceOf(sections))
  ctx.provide('workspaceRegistry', { list: () => [], get: () => undefined })
  ctx.provide('sessionProjections', sessionProjectionsFaceOf())
  ctx.provide('agents', agentsFaceOf(current))
  const fiber = ctx.plugin(specPlugin as SpecCordisEntry, {
    home,
    dbFile: ':memory:',
  })
  await fiber.await()
  expect(fiber.state).toBe(FIBER_STATE_ACTIVE)
  return {
    ctx,
    fiber,
    registered,
    sections,
    current,
    exitTool: () => findToolByName(registered, 'exit_spec'),
    newExec: () => {
      sessionSeq += 1
      const session = createExecSession(`it-session-${String(sessionSeq)}`, {
        cwd: home,
      })
      const agentFace = {
        id: SessionId(`it-agent-${String(sessionSeq)}`),
        session,
      }
      current.agent = execAgentOf({ agent: agentFace })
      return toolExecFace({ agent: agentFace })
    },
    dispose: async () => {
      await fiber.dispose()
      rmSync(home, {
        recursive: true,
        force: true,
        maxRetries: 3,
        retryDelay: 200,
      })
    },
  }
}

interface UserQuestionsMount {
  readonly fiber: ReturnType<Context['plugin']>
  readonly service: UserQuestionService
}

async function mountUserQuestions(
  ctx: Context,
  asked: AskUserQuestionRequestEvent[],
): Promise<UserQuestionsMount> {
  let service: UserQuestionService | undefined
  const fiber = ctx.plugin({
    apply: (fiberCtx: Context) => {
      service = new UserQuestionService(fiberCtx)
      fiberCtx.on('user-questions/request', async (request) => {
        asked.push(request)
        return {
          answers: [{ id: CONFIRM_QUESTION_ID, selected: [AGREE_LABEL] }],
        }
      })
    },
  })
  await fiber.await()
  if (service === undefined)
    throw new Error('expected UserQuestionService mount')
  return { fiber, service }
}

const tempRoots: string[] = []

function resetMountAnchor(): void {
  delete globalThis.__dshForgeSpecRemoteMountSettled
}

afterEach(() => {
  resetMountAnchor()
  for (const root of tempRoots.splice(0)) {
    try {
      rmSync(root, {
        recursive: true,
        force: true,
        maxRetries: 3,
        retryDelay: 200,
      })
    } catch {
      continue
    }
  }
})

describe('specCordisPlugin 静态 inject 五项（真实 cordis Context）', () => {
  it('inject 名单 = tools/systemPrompt/workspaceRegistry/sessionProjections/agents 五项官方必要依赖', () => {
    expect(specPlugin.inject).toEqual([
      'tools',
      'systemPrompt',
      'workspaceRegistry',
      'sessionProjections',
      'agents',
    ])
  })

  it('五项缺席 = PENDING 挂起零激活；逐项补齐仍 PENDING，末项补齐后激活（工具族 + 提示段装配）', async () => {
    const ctx = new Context()
    const home = mkdtempSync(join(tmpdir(), 'spec-it-home-'))
    tempRoots.push(home)
    const registered: ToolDefinition[] = []
    const sections: string[] = []
    const fiber = ctx.plugin(specPlugin as SpecCordisEntry, {
      home,
      dbFile: ':memory:',
    })
    expect(fiber.state).toBe(FIBER_STATE_PENDING)
    expect(registered).toEqual([])
    expect(sections).toEqual([])
    ctx.provide('tools', toolsFaceOf(registered))
    ctx.provide('systemPrompt', systemPromptFaceOf(sections))
    ctx.provide('workspaceRegistry', { list: () => [], get: () => undefined })
    ctx.provide('sessionProjections', sessionProjectionsFaceOf())
    expect(fiber.state).toBe(FIBER_STATE_PENDING)
    ctx.provide('agents', agentsFaceOf({}))
    await fiber.await()
    expect(fiber.state).toBe(FIBER_STATE_ACTIVE)
    findToolByName(registered, 'exit_spec')
    findToolByName(registered, 'enter_spec')
    expect(sections).toContain(FORGE_PIPELINE_SECTION_NAME)
    await fiber.dispose()
  })
})

describe('可降级服务 userQuestions 三态（真实 cordis Context + 官方 UserQuestionService）', () => {
  it('缺席降级：宿主背板无 userQuestions → apply 不失败，exit_spec 确认通道按 ERR_SPEC_CONFIRM_UNAVAILABLE 拒绝', async () => {
    const world = await mountSpecWorld()
    expect(world.ctx.get('userQuestions')).toBeUndefined()
    const exit = world.exitTool()
    await expect(exit.execute({}, world.newExec())).rejects.toThrow(
      /ERR_SPEC_CONFIRM_UNAVAILABLE/,
    )
    await world.dispose()
  })

  it('迟到可达：装配后补注册官方 UserQuestionService → 同一消费点懒查命中官方实例，exit_spec 确认路径走通', async () => {
    const world = await mountSpecWorld()
    const asked: AskUserQuestionRequestEvent[] = []
    const mount = await mountUserQuestions(world.ctx, asked)
    expect(mount.service).toBeInstanceOf(UserQuestionService)
    expect(typeof world.ctx.get('userQuestions')?.ask).toBe('function')
    const out = await world.exitTool().execute({}, world.newExec())
    expect(out).toEqual({ ok: true, active: false, exited: true })
    expect(asked).toHaveLength(1)
    expect(asked[0]?.questions[0]?.id).toBe(CONFIRM_QUESTION_ID)
    await mount.fiber.dispose()
    await world.dispose()
  })

  it('重载换新：卸载旧提供者 fiber 后换新官方实例，消费点取到新实例身份且确认路径照常走通', async () => {
    const world = await mountSpecWorld()
    const askedFirst: AskUserQuestionRequestEvent[] = []
    const askedSecond: AskUserQuestionRequestEvent[] = []
    const first = await mountUserQuestions(world.ctx, askedFirst)
    const firstOut = await world.exitTool().execute({}, world.newExec())
    expect(firstOut).toEqual({ ok: true, active: false, exited: true })
    expect(askedFirst).toHaveLength(1)
    await first.fiber.dispose()
    expect(world.ctx.get('userQuestions')).toBeUndefined()
    const second = await mountUserQuestions(world.ctx, askedSecond)
    expect(second.service === first.service).toBe(false)
    expect(typeof world.ctx.get('userQuestions')?.ask).toBe('function')
    const secondOut = await world.exitTool().execute({}, world.newExec())
    expect(secondOut).toEqual({ ok: true, active: false, exited: true })
    expect(askedSecond).toHaveLength(1)
    expect(askedFirst).toHaveLength(1)
    await second.fiber.dispose()
    await world.dispose()
  })
})

describe('specClient 静态 inject 三项（真实 cordis Context）', () => {
  it('inject 名单 = slots/remote/remote.commands 三项', () => {
    expect(specClient.inject).toEqual(['slots', 'remote', 'remote.commands'])
  })

  it('三项缺席 = PENDING；补齐后激活：$mount 挂 forgeSpecs 贡献 + mount 终态锚 + SpecChip 槽注册 + exit 指令经 remote.commands 现查执行', async () => {
    const ctx = new Context()
    const mounted: TypertRemoteContribution[] = []
    const slotInjectKeys: string[] = []
    const chipEntries: SpecChipSlotEntry[] = []
    const chipComponents: Array<typeof SpecChip> = []
    const commandCalls: Array<{
      readonly agentId: string
      readonly line: string
      readonly attachments: readonly CommandSubmitAttachment[]
    }> = []
    let slotInjectCallback: (() => () => void) | undefined
    const fiber = ctx.plugin(specClient)
    expect(fiber.state).toBe(FIBER_STATE_PENDING)
    expect(globalThis.__dshForgeSpecRemoteMountSettled).toBeUndefined()
    ctx.provide('remote', {
      $mount: async (contribution: TypertRemoteContribution) => {
        mounted.push(contribution)
        return async () => {}
      },
    })
    ctx.provide('slots', {
      inject: (key: string, callback: () => () => void) => {
        slotInjectKeys.push(key)
        slotInjectCallback = callback
        return () => {}
      },
      register: (entry: SpecChipSlotEntry, component: typeof SpecChip) => {
        chipEntries.push(entry)
        chipComponents.push(component)
        return () => {}
      },
    })
    ctx.provide('remote.commands', {
      execute: async (
        agentId: SessionId,
        line: string,
        attachments: readonly CommandSubmitAttachment[],
      ): Promise<RemoteResult<CommandExecution | undefined>> => {
        commandCalls.push({ agentId: String(agentId), line, attachments })
        return { ok: true, value: undefined }
      },
    })
    await fiber.await()
    expect(fiber.state).toBe(FIBER_STATE_ACTIVE)
    expect(mounted).toEqual([FORGE_SPECS_REMOTE_CONTRIBUTION])
    expect(globalThis.__dshForgeSpecRemoteMountSettled).toBe(true)
    expect(slotInjectKeys).toEqual([CHIP_SLOT_KEY])
    if (slotInjectCallback === undefined)
      throw new Error('expected slot inject callback')
    slotInjectCallback()
    expect(chipEntries.map((entry) => entry.id)).toEqual(['@dsh-forge/spec'])
    const chip = chipEntries[0]
    if (chip === undefined) throw new Error('expected SpecChip slot entry')
    expect(chipComponents[0]).toBe(SpecChip)
    const onExit = chip.inject('it-client-session').onExit
    const result = await onExit()
    expect(commandCalls).toEqual([
      {
        agentId: 'it-client-session',
        line: '/forge-spec exit',
        attachments: [],
      },
    ])
    expect(result).toEqual({ ok: true, value: undefined })
    await fiber.dispose()
  })
})
