// 单测 —— /forge-spec 指令定义体（roadmap-prompt-and-review-hint 1.3）：
// 官方 /plan 定义体同型（@deepseek-ai/dsh-plan-mode lib/index.js:188-196）：
//   ① definitionId 经 brandString(...) 铸造；
//   ② input = { hint, attachments: true }——附件显式声明，否则带附件的提交在进入
//      handler 前就被注册表判错，「exit 带附件」分支永远走不到；
//   ③ 指令名 forge-spec 符合官方校验（@deepseek-ai/dsh-commands COMMAND_NAME：
//      /^[a-z][a-z0-9_-]*$/u，首字符须为小写字母）。
// 负断言配正向断言：/forge-spec 自身返回回执文本（kind + text），且不排入用户消息
// （裸调用零 steer）——与「不进模型上下文」互为表里。
// 单测用 registry 替身捕获定义后做结构断言，不经真实宿主。
import { describe, expect, it } from 'vitest'
import { SessionId } from '@deepseek-ai/dsh-session'
import { CommandId, type CommandDefinition } from '@deepseek-ai/dsh-commands'
import {
  PendingSpecIntents,
  type ForgeSpecEventSink,
  type SpecIntentDeps,
} from '../../host/collab/pending.js'
import {
  createForgeSpecDefinition,
  FORGE_SPEC_COMMAND_NAME,
  type ForgeSpecCommandDeps,
  type ForgeSpecCommandResult,
  type ForgeSpecSteerAgentFace,
} from '../../host/commands/forge-spec.js'
import {
  createExecSession,
  execAgentOf,
  turnBoundaryFace,
} from '../support/index.js'

type DefinitionHandler = NonNullable<CommandDefinition['handler']>

/** 官方指令名校验（@deepseek-ai/dsh-commands lib/index.js:78 COMMAND_NAME 同源字面量）。 */
const OFFICIAL_COMMAND_NAME = /^[a-z][a-z0-9_-]*$/u

/** 替身事件 sink（定义体测试只看结构，事件写入走既有 forge-spec.test.ts 测面）。 */
class NullSink implements ForgeSpecEventSink {
  append(): void {}
}

/** 最小 intent deps：单槽挂起 + 恒无开启回合 + 替身 sink。 */
const fakeIntentDeps = (): SpecIntentDeps => ({
  sink: new NullSink(),
  agentsOf: () => turnBoundaryFace(),
  pending: new PendingSpecIntents(),
})

const definitionSession = createExecSession('forge-spec-definition')
const definitionAgentId = SessionId('forge-spec-definition-agent')

/** registry 替身：register 捕获定义，不真注册。 */
const captureWithRegistry = (deps: ForgeSpecCommandDeps) => {
  const captured: CommandDefinition[] = []
  const registry = {
    register(definition: CommandDefinition): () => void {
      captured.push(definition)
      return () => {}
    },
  }
  const definition = createForgeSpecDefinition(deps)
  registry.register(definition)
  return { captured, definition }
}

describe(`${FORGE_SPEC_COMMAND_NAME} 定义体`, () => {
  it('经 registry 替身注册：恰捕获一枚定义', () => {
    const { captured } = captureWithRegistry({ intent: fakeIntentDeps() })
    expect(captured).toHaveLength(1)
  })

  it('指令名 forge-spec 符合官方 COMMAND_NAME 校验（/^[a-z][a-z0-9_-]*$/u）', () => {
    const { definition } = captureWithRegistry({ intent: fakeIntentDeps() })
    expect(definition.name).toBe('forge-spec')
    expect(definition.name).toMatch(OFFICIAL_COMMAND_NAME)
  })

  it('definitionId 在场（经 brandString 铸造的字符串）', () => {
    const { definition } = captureWithRegistry({ intent: fakeIntentDeps() })
    expect(typeof definition.definitionId).toBe('string')
    expect(definition.definitionId?.length).toBeGreaterThan(0)
  })

  it('input.attachments 为 true（官方 /plan input 同型——附件显式声明）', () => {
    const { definition } = captureWithRegistry({ intent: fakeIntentDeps() })
    expect(definition.input?.attachments).toBe(true)
  })

  it('description 为「采访需求，达成共识，形成 Spec」', () => {
    const { definition } = captureWithRegistry({ intent: fakeIntentDeps() })
    expect(definition.description).toBe('采访需求，达成共识，形成 Spec')
  })

  it('input.hint 为主案文案（含「步步追问」「达成共识」「exit 退出」）', () => {
    const { definition } = captureWithRegistry({ intent: fakeIntentDeps() })
    expect(definition.input?.hint).toBe(
      '输入你的想法，或直接回车，我会步步追问，直至达成共识、形成 Spec；输入 exit 退出',
    )
  })

  it('裸 /forge-spec：返回回执文本（kind=success 且 text 非空），不排入用户消息', () => {
    const steered: Array<Parameters<ForgeSpecSteerAgentFace['steer']>[0]> = []
    const deps = fakeIntentDeps()
    const { definition } = captureWithRegistry({ intent: deps })
    // steer 能力按官方 Agent.steer 签名窄面构造（handler 只消费 steer/id/session 切片）
    const steerable = {
      id: definitionAgentId,
      session: definitionSession,
      steer(message: Parameters<ForgeSpecSteerAgentFace['steer']>[0]) {
        steered.push(message)
      },
    }
    const agent = execAgentOf({ agent: steerable })
    const result = definition.handler({
      agent,
      rawInput: '',
      attachments: [],
      commandId: CommandId('forge-spec-definition-call'),
      signal: new AbortController().signal,
    }) as ForgeSpecCommandResult
    expect(result.kind).toBe('success')
    expect(result.text.length).toBeGreaterThan(0)
    expect(steered).toEqual([])
  })

  it('handler 返回结构为 { kind, text }（官方 command result 消费切片）', () => {
    const { definition } = captureWithRegistry({ intent: fakeIntentDeps() })
    const agent = execAgentOf({
      agent: { id: definitionAgentId, session: definitionSession },
    })
    const result = definition.handler({
      agent,
      rawInput: '',
      attachments: [],
      commandId: CommandId('forge-spec-definition-call'),
      signal: new AbortController().signal,
    }) as ForgeSpecCommandResult
    expect(Object.keys(result).sort()).toEqual(['kind', 'text'])
  })
})
