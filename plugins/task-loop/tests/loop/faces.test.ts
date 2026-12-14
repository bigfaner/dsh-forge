// faces · 消息 source 元数据统一（spec task-loop-end-of-loop-instruction §消息元数据）：
// S2–S7 消息统一带 source {kind:'forge-loop', task, state, summary≤120}；结算消息由只带
// kind 改为与唤醒消息同形。本文件锚定 faces.ts / forge-loop-source.ts 的铸造面契约。
import { describe, expect, it } from 'vitest'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { UserMessage } from '@deepseek-ai/dsh-llm'
import {
  adaptAgentNarrationChannel,
  forgeCommandLineMessage,
} from '../../host/faces.js'
import type { AgentLookupFace } from '../../host/faces.js'
import {
  FORGE_LOOP_SOURCE_KIND,
  FORGE_LOOP_SUMMARY_MAX_CHARS,
  forgeLoopSource,
} from '../../host/forge-loop-source.js'
import type { ForgeLoopMessageSource } from '../../host/forge-loop-source.js'

/** 捕获 send 消息的 registry 假体（官方 AgentRegistry.get 切片——send 面替身收窄） */
function captureAgents(): { agents: AgentLookupFace; sent: UserMessage[] } {
  const sent: UserMessage[] = []
  const agents: AgentLookupFace = {
    get: () => {
      const target: Pick<Agent, 'send'> = {
        send: (message: UserMessage) => {
          sent.push(message)
        },
      }
      return target as Agent
    },
  }
  return { agents, sent }
}

function sourceOf(message: UserMessage | undefined): ForgeLoopMessageSource {
  return message?.source as ForgeLoopMessageSource
}

describe('forgeLoopSource', () => {
  it("kind=forge-loop，task/state 缺席落空串/'followup' 兜底", () => {
    const source = forgeLoopSource({ summary: '摘要' })
    expect(source.kind).toBe(FORGE_LOOP_SOURCE_KIND)
    expect(source.task).toBe('')
    expect(source.state).toBe('followup')
    expect(source.summary).toBe('摘要')
  })

  it('task 与 state 取调用方场景值', () => {
    const source = forgeLoopSource({
      task: 'my-container',
      state: 'blocked/ask-user',
      summary: '摘要',
    })
    expect(source.task).toBe('my-container')
    expect(source.state).toBe('blocked/ask-user')
  })

  it(`summary 超 ${FORGE_LOOP_SUMMARY_MAX_CHARS} 字被钳制`, () => {
    const long = '字'.repeat(FORGE_LOOP_SUMMARY_MAX_CHARS + 50)
    const source = forgeLoopSource({ summary: long })
    expect(source.summary.length).toBeLessThanOrEqual(
      FORGE_LOOP_SUMMARY_MAX_CHARS,
    )
    expect(source.summary.endsWith('…')).toBe(true)
  })

  it('runId 每次铸发唯一', () => {
    const a = forgeLoopSource({ summary: 'a' })
    const b = forgeLoopSource({ summary: 'a' })
    expect(a.runId).not.toBe(b.runId)
  })
})

describe('adaptAgentNarrationChannel · 消息 source 元数据', () => {
  it('followup 径带 loop 元数据 → source kind=forge-loop + task/state', async () => {
    const { agents, sent } = captureAgents()
    const channel = adaptAgentNarrationChannel(agents)
    await channel.send('s1', '正文', {
      form: 'followup',
      wakeup: true,
      loop: { task: 'c1', state: 'loop/timeout' },
      headline: '标题',
    })
    const source = sourceOf(sent[0])
    expect(source.kind).toBe(FORGE_LOOP_SOURCE_KIND)
    expect(source.task).toBe('c1')
    expect(source.state).toBe('loop/timeout')
    expect(source.summary).toBe('标题')
  })

  it('settle 径由只带 kind 改为与唤醒消息同形（forge-loop + task/state/summary）', async () => {
    const { agents, sent } = captureAgents()
    const channel = adaptAgentNarrationChannel(agents)
    await channel.send('s1', '结算正文', {
      form: 'settle',
      wakeup: true,
      loop: { task: 'c1', state: 'loop/finish-all' },
    })
    const source = sourceOf(sent[0])
    expect(source.kind).toBe(FORGE_LOOP_SOURCE_KIND)
    expect(source.task).toBe('c1')
    expect(source.state).toBe('loop/finish-all')
    expect((source.summary as string).length).toBeLessThanOrEqual(
      FORGE_LOOP_SUMMARY_MAX_CHARS,
    )
    expect(source.form).toBe('notice')
  })

  it('settle 径无 loop 元数据仍带 forge-loop source（state 兜底）', async () => {
    const { agents, sent } = captureAgents()
    const channel = adaptAgentNarrationChannel(agents)
    await channel.send('s1', '结算正文', { form: 'settle', wakeup: true })
    const source = sourceOf(sent[0])
    expect(source.kind).toBe(FORGE_LOOP_SOURCE_KIND)
    expect(source.task).toBe('')
  })

  it('settle 径长正文回退摘要仍 ≤120 字', async () => {
    const { agents, sent } = captureAgents()
    const channel = adaptAgentNarrationChannel(agents)
    await channel.send('s1', '长'.repeat(300), {
      form: 'settle',
      wakeup: true,
      loop: { task: 'c1', state: 'loop/halt' },
    })
    expect((sourceOf(sent[0]).summary as string).length).toBeLessThanOrEqual(
      FORGE_LOOP_SUMMARY_MAX_CHARS,
    )
  })

  it('notice 径保持 forge-dispatch 生产者归因不变', async () => {
    const { agents, sent } = captureAgents()
    const channel = adaptAgentNarrationChannel(agents)
    await channel.send('s1', '正文')
    expect(sourceOf(sent[0]).kind).toBe('forge-dispatch')
  })

  it('注册表以惰性面传入时每次 send 现查：装配后才到场的注册表照常送达（bug d77b961f）', async () => {
    const { agents, sent } = captureAgents()
    let arrived = false
    const channel = adaptAgentNarrationChannel(() =>
      arrived ? agents : undefined,
    )
    await channel.send('s1', '注册表未到场')
    expect(sent).toHaveLength(0)
    arrived = true
    await channel.send('s1', '注册表已到场')
    expect(sent).toHaveLength(1)
    expect(sourceOf(sent[0]).kind).toBe('forge-dispatch')
  })
})

describe('forgeCommandLineMessage', () => {
  it('source kind=forge-loop，summary 取整段并钳制 ≤120', () => {
    const message = forgeCommandLineMessage('指'.repeat(200), {
      task: 'c1',
      state: 'dispatch',
    })
    const source = sourceOf(message)
    expect(source.kind).toBe(FORGE_LOOP_SOURCE_KIND)
    expect(source.task).toBe('c1')
    expect((source.summary as string).length).toBeLessThanOrEqual(
      FORGE_LOOP_SUMMARY_MAX_CHARS,
    )
  })
})
