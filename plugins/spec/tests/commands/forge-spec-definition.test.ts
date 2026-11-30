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
import { PendingSpecIntents, type ForgeSpecEventSink, type SpecIntentDeps } from '../../host/collab/pending.js'
import { createForgeSpecDefinition, FORGE_SPEC_COMMAND_NAME } from '../../host/commands/forge-spec.js'
import type { ForgeSpecCommandDeps, ForgeSpecCommandResult } from '../../host/commands/forge-spec.js'

/** 官方指令名校验（@deepseek-ai/dsh-commands lib/index.js:78 COMMAND_NAME 同源字面量）。 */
const OFFICIAL_COMMAND_NAME = /^[a-z][a-z0-9_-]*$/u

/** 替身事件 sink（定义体测试只看结构，事件写入走既有 forge-spec.test.ts 测面）。 */
class NullSink implements ForgeSpecEventSink {
  append(): void {}
}

/** 最小 intent deps：单槽挂起 + 恒无开启回合 + 替身 sink。 */
const fakeIntentDeps = (): SpecIntentDeps => ({
  sink: new NullSink(),
  agentsOf: () => ({ turnBoundaryOf: () => ({ openTurnStartSeq: null }) }),
  pending: new PendingSpecIntents(),
})

/** registry 替身：register 捕获定义，不真注册。 */
const captureWithRegistry = (deps: ForgeSpecCommandDeps) => {
  const captured: unknown[] = []
  const registry = {
    register(definition: unknown): () => void {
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
    const def = definition as { name: string }
    expect(def.name).toBe('forge-spec')
    expect(def.name).toMatch(OFFICIAL_COMMAND_NAME)
  })

  it('definitionId 在场（经 brandString 铸造的字符串）', () => {
    const { definition } = captureWithRegistry({ intent: fakeIntentDeps() })
    const def = definition as { definitionId?: unknown }
    expect(typeof def.definitionId).toBe('string')
    expect((def.definitionId as string).length).toBeGreaterThan(0)
  })

  it('input.attachments 为 true（官方 /plan input 同型——附件显式声明）', () => {
    const { definition } = captureWithRegistry({ intent: fakeIntentDeps() })
    const def = definition as { input: { hint: unknown; attachments: unknown } }
    expect(def.input.attachments).toBe(true)
  })

  it('input.hint 在场且为字符串（官方 /plan input 同型）', () => {
    const { definition } = captureWithRegistry({ intent: fakeIntentDeps() })
    const def = definition as { input: { hint: unknown; attachments: unknown } }
    expect(typeof def.input.hint).toBe('string')
    expect((def.input.hint as string).length).toBeGreaterThan(0)
  })

  it('裸 /forge-spec：返回回执文本（kind=success 且 text 非空），不排入用户消息', () => {
    const steered: unknown[] = []
    const deps = fakeIntentDeps()
    const { definition } = captureWithRegistry({ intent: deps })
    const { handler } = definition as { handler: (inv: { agent: object; rawInput: string; attachments: readonly unknown[] }) => ForgeSpecCommandResult }
    const agent = {
      session: {},
      steer(message: unknown): void {
        steered.push(message)
      },
    }
    const result = handler({ agent, rawInput: '', attachments: [] })
    expect(result.kind).toBe('success')
    expect(result.text.length).toBeGreaterThan(0)
    expect(steered).toEqual([])
  })

  it('handler 返回结构为 { kind, text }（官方 command result 消费切片）', () => {
    const { definition } = captureWithRegistry({ intent: fakeIntentDeps() })
    const { handler } = definition as { handler: (inv: { agent: object; rawInput: string; attachments: readonly unknown[] }) => ForgeSpecCommandResult }
    const result = handler({ agent: { session: {}, steer() {} }, rawInput: '', attachments: [] })
    expect(Object.keys(result).sort()).toEqual(['kind', 'text'])
  })
})
