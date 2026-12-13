// 单测 —— /forge-spec 指令 handler 主体（非 exit 分支，roadmap-prompt-and-review-hint 1.1）：
//   1. 无尾随文本：进入协作状态且不带锚（事件 { active: true, slug: null }）；
//   2. 带非 exit 尾随文本：尾随文本与附件作为用户消息排入会话（agent.steer）；
//   3. 时序：先记下进入（无回合时已写入事件，回合中已挂起），再排入消息——
//      「记下进入」与「消息排入」共用一条调用时间线（同一个 calls 数组），才能断言
//      先后；只分别断言两件事发生过，顺序不可红。
// exit 分支（roadmap-prompt-and-review-hint 1.2）：
//   4. 输入恰为 exit：经 recordSpecExit 写入退出事件，不弹确认——夹具真实接入提问通道
//      替身（askOf 供给缝返回计数替身），断言提问调用次数为零（若 handler 未接通道，
//      「零提问」永远成立，测不到退化）；
//   5. exit 带附件：返回 error（与官方 /plan off 带附件同型），零事件、零排入。
// 定义体（roadmap-prompt-and-review-hint 1.3）在 forge-spec-definition.test.ts，不在本测面。
import { describe, expect, it } from 'vitest'
import type { Session } from '@deepseek-ai/dsh-session'
import type { FileBlock } from '@deepseek-ai/dsh-llm'
import type { CommandInvocation } from '@deepseek-ai/dsh-commands'
import {
  PendingSpecIntents,
  type ForgeSpecEventSink,
  type SpecIntentDeps,
} from '../../host/collab/pending.js'
import {
  FORGE_SPEC_EVENT_TYPE,
  type ForgeSpecState,
} from '../../host/collab/projection.js'
import type { SpecAskFace } from '../../host/faces.js'
import {
  createForgeSpecHandler,
  FORGE_SPEC_COMMAND_NAME,
  type ForgeSpecSteerAgentFace,
} from '../../host/commands/forge-spec.js'
import {
  createExecSession,
  turnBoundaryFace,
} from '../support/index.js'

type SteerMessage = Parameters<ForgeSpecSteerAgentFace['steer']>[0]

/** 共用时间线条目：记下进入（事件写入或挂起）与消息排入按发生顺序逐条推入同一数组。 */
type TimelineEntry =
  | { readonly kind: 'intent' }
  | { readonly kind: 'event'; readonly data: ForgeSpecState }
  | { readonly kind: 'steer'; readonly message: SteerMessage }

/** 替身日志：append 时把事件打上时间线。 */
class TimelineSink implements ForgeSpecEventSink {
  constructor(private readonly calls: TimelineEntry[]) {}
  append(
    _session: Session,
    type: typeof FORGE_SPEC_EVENT_TYPE,
    data: ForgeSpecState,
  ): void {
    expect(type).toBe('forge/spec')
    this.calls.push({ kind: 'event', data })
  }
}

/** 替身回合边界：openTurnStartSeq 非 null 即「有开启的回合」（官方 SessionSeq 铸造） */
const fakeAgents = (openTurnStartSeq: number | null) =>
  turnBoundaryFace(openTurnStartSeq)

/** 接口级替身文件块（官方 FileBlock 形——handler 只透传进 steer 内容，零字段消费） */
const fileBlock = (name: string): FileBlock => ({
  type: 'file',
  attachment: {
    attachmentId: `att-${name}`,
    name,
    bytes: 1,
  } as FileBlock['attachment'],
})

/** 替身 agent：官方 Session + steer（steer 时把消息打上时间线）。 */
const fakeAgent = (calls: TimelineEntry[]) => ({
  session: createExecSession('forge-spec-agent'),
  steer(message: SteerMessage): void {
    calls.push({ kind: 'steer', message })
  },
})

/** 计数提问替身：每次 ask 调用计数（真实接进 askOf 供给缝，供「零提问」断言）。 */
const fakeAsk = (callsAsk: { count: number }[]): SpecAskFace => ({
  ask(): ReturnType<SpecAskFace['ask']> {
    callsAsk[0]!.count += 1
    return Promise.resolve({}) as ReturnType<SpecAskFace['ask']>
  },
})

/** 测试组合根：共用时间线 + 替身日志 + 替身回合边界 + 单槽挂起（set 打时间线）+ 提问通道替身。 */
const assemble = (openTurnStartSeq: number | null) => {
  const calls: TimelineEntry[] = []
  const askCalls = [{ count: 0 }]
  const pending = new PendingSpecIntents()
  const originalSet = pending.set.bind(pending)
  pending.set = (session: Session, state: ForgeSpecState): void => {
    calls.push({ kind: 'intent' })
    originalSet(session, state)
  }
  const deps: SpecIntentDeps = {
    sink: new TimelineSink(calls),
    agentsOf: () => fakeAgents(openTurnStartSeq),
    pending,
  }
  const handler = createForgeSpecHandler({
    intent: deps,
    askOf: () => fakeAsk(askCalls),
  })
  return { calls, deps, handler, askCalls }
}

type Handler = ReturnType<typeof createForgeSpecHandler>
type Agent = ReturnType<typeof fakeAgent>

const invoke = (
  handler: Handler,
  agent: Agent,
  rawInput: string,
  attachments: CommandInvocation['attachments'] = [],
) => handler({ agent, rawInput, attachments } as CommandInvocation)

const steerMessages = (calls: TimelineEntry[]) =>
  calls
    .filter(
      (c): c is Extract<TimelineEntry, { kind: 'steer' }> => c.kind === 'steer',
    )
    .map((c) => c.message)

describe(`${FORGE_SPEC_COMMAND_NAME}：无尾随文本`, () => {
  it('裸 /forge-spec：进入协作状态且不带锚（事件 { active: true, slug: null }）', () => {
    const { calls, handler } = assemble(null)
    const result = invoke(handler, fakeAgent(calls), '')
    expect(result.kind).toBe('success')
    expect(calls).toEqual([
      { kind: 'event', data: { active: true, slug: null, stage: null } },
    ])
  })

  it('无开启回合：事件已立即写入（回执为 now 措辞）', () => {
    const { calls, handler } = assemble(null)
    const result = invoke(handler, fakeAgent(calls), '')
    expect(result.text).toContain('立即')
  })

  it('有开启回合：意图挂起（零事件写入），回执为 next-step 措辞', () => {
    const { calls, deps, handler } = assemble(5)
    const agent = fakeAgent(calls)
    const result = invoke(handler, agent, '')
    expect(result.kind).toBe('success')
    expect(result.text).toContain('下一步')
    expect(calls.filter((c) => c.kind === 'event')).toEqual([])
    expect(calls).toEqual([{ kind: 'intent' }])
    expect(deps.pending.get(agent.session)).toEqual({
      active: true,
      slug: null,
    })
  })

  it('纯空白尾随文本视同无尾随：进入不带锚、不排消息', () => {
    const { calls, handler } = assemble(null)
    invoke(handler, fakeAgent(calls), '   ')
    expect(calls).toEqual([
      { kind: 'event', data: { active: true, slug: null, stage: null } },
    ])
  })
})

describe(`${FORGE_SPEC_COMMAND_NAME}：非 exit 尾随文本与附件`, () => {
  it('尾随文本作为用户消息排入会话（source.kind = user）', () => {
    const { calls, handler } = assemble(null)
    const result = invoke(
      handler,
      fakeAgent(calls),
      '帮我评审 roadmap-prompt-and-review-hint',
    )
    expect(result.kind).toBe('success')
    const messages = steerMessages(calls)
    expect(messages).toHaveLength(1)
    expect(messages[0]!.role).toBe('user')
    expect(messages[0]!.source).toEqual({ kind: 'user' })
    expect(messages[0]!.content).toEqual([
      { type: 'text', text: '帮我评审 roadmap-prompt-and-review-hint' },
    ])
  })

  it('附件排入消息内容且位于文本块之前（官方 /plan 同序）', () => {
    const { calls, handler } = assemble(null)
    const attachment = fileBlock('spec.md')
    invoke(handler, fakeAgent(calls), '看这份', [attachment])
    const messages = steerMessages(calls)
    expect(messages).toHaveLength(1)
    expect(messages[0]!.content).toEqual([
      attachment,
      { type: 'text', text: '看这份' },
    ])
  })

  it('无尾随文本但有附件：仍排入消息（附件单独送入）', () => {
    const { calls, handler } = assemble(null)
    const attachment = fileBlock('solo.md')
    invoke(handler, fakeAgent(calls), '', [attachment])
    const messages = steerMessages(calls)
    expect(messages).toHaveLength(1)
    expect(messages[0]!.content).toEqual([attachment])
  })
})

describe(`${FORGE_SPEC_COMMAND_NAME} exit：退出分支`, () => {
  it('输入恰为 exit：经 recordSpecExit 写入退出事件，提问调用次数为零', () => {
    const { calls, handler, askCalls } = assemble(null)
    const result = invoke(handler, fakeAgent(calls), 'exit')
    expect(result.kind).toBe('success')
    expect(calls).toEqual([
      { kind: 'event', data: { active: false, slug: null, stage: null } },
    ])
    expect(askCalls[0]!.count).toBe(0)
  })

  it('exit 前后空白视同 exit：写入退出事件、零提问、零排入', () => {
    const { calls, handler, askCalls } = assemble(null)
    invoke(handler, fakeAgent(calls), '  exit  ')
    expect(calls).toEqual([
      { kind: 'event', data: { active: false, slug: null, stage: null } },
    ])
    expect(askCalls[0]!.count).toBe(0)
  })

  it('有开启回合：退出意图挂起（零事件），回执为 next-step 措辞', () => {
    const { calls, deps, handler, askCalls } = assemble(5)
    const agent = fakeAgent(calls)
    const result = invoke(handler, agent, 'exit')
    expect(result.kind).toBe('success')
    expect(result.text).toContain('下一步')
    expect(calls).toEqual([{ kind: 'intent' }])
    expect(deps.pending.get(agent.session)).toEqual({
      active: false,
      slug: null,
    })
    expect(askCalls[0]!.count).toBe(0)
  })

  it('exit 带附件：返回 error，零事件、零排入、零提问', () => {
    const { calls, handler, askCalls } = assemble(null)
    const result = invoke(handler, fakeAgent(calls), 'exit', [
      fileBlock('exit.md'),
    ])
    expect(result.kind).toBe('error')
    expect(calls).toEqual([])
    expect(askCalls[0]!.count).toBe(0)
  })

  it('非 exit 输入（exit 前缀 / 其他文本）不走退出分支：仍走进入路径', () => {
    const { calls, handler } = assemble(null)
    invoke(handler, fakeAgent(calls), 'exit soon')
    expect(calls).toEqual([
      { kind: 'event', data: { active: true, slug: null, stage: null } },
      { kind: 'steer', message: expect.anything() },
    ])
  })
})

describe('时序：先记下进入，再排入消息（共用时间线）', () => {
  it('无回合：事件写入先于消息排入', () => {
    const { calls, handler } = assemble(null)
    invoke(handler, fakeAgent(calls), '评审这份')
    expect(calls).toEqual([
      { kind: 'event', data: { active: true, slug: null, stage: null } },
      { kind: 'steer', message: expect.anything() },
    ])
  })

  it('回合中：挂起先记下（intent），消息随后排入', () => {
    const { calls, handler } = assemble(3)
    invoke(handler, fakeAgent(calls), '评审这份')
    expect(calls).toEqual([
      { kind: 'intent' },
      { kind: 'steer', message: expect.anything() },
    ])
  })
})

/**
 * 跨包契约样本（forge-spec-command-ui 4）：project 侧 specSessionRequest 的预填字面量
 * （产出方 plugins/project/ui/dock-tabs/overview/spec-tab.tsx，行序一致样本见同目录
 * spec-tab.test.tsx「specSessionRequest」用例）。两插件不互相 import——project 侧以注释
 * 指回本文件，本侧以该字面量样本指过去；任一侧改行序，两侧用例同时变红。
 */
const SPEC_PREFILL_SAMPLE = [
  '/forge-spec',
  '@.forge/specs/spec-a/',
  '名称：标题 spec-a',
  '标识：spec-a',
  '状态：草稿',
  '档位：ui',
  'Goal·AC：2 · 5',
  '已生成文档：',
  '· spec.md',
  '· prototype.html',
  '· design',
  '',
  '我的意图：',
].join('\n')

describe('跨包契约：预填格式剥去首行后作为尾随文本原样排入', () => {
  it('先记下进入，尾随文本（含 @ 行与空行）经 steer 原样排入、@ 行保持字面文本', () => {
    const { calls, handler } = assemble(null)
    const rawInput = SPEC_PREFILL_SAMPLE.split('\n').slice(1).join('\n')
    const result = invoke(handler, fakeAgent(calls), rawInput)
    expect(result.kind).toBe('success')
    expect(calls).toEqual([
      { kind: 'event', data: { active: true, slug: null, stage: null } },
      { kind: 'steer', message: expect.anything() },
    ])
    const messages = steerMessages(calls)
    expect(messages).toHaveLength(1)
    expect(messages[0]!.role).toBe('user')
    expect(messages[0]!.source).toEqual({ kind: 'user' })
    // 单一文本块、全文逐字相等：@ 行不被展开为引用块，空行与清单行序保持原样
    expect(messages[0]!.content).toEqual([{ type: 'text', text: rawInput }])
    expect(
      (messages[0]!.content[0] as { text: string }).text.split('\n'),
    ).toEqual([
      '@.forge/specs/spec-a/',
      '名称：标题 spec-a',
      '标识：spec-a',
      '状态：草稿',
      '档位：ui',
      'Goal·AC：2 · 5',
      '已生成文档：',
      '· spec.md',
      '· prototype.html',
      '· design',
      '',
      '我的意图：',
    ])
  })

  it('回合中同样成立：挂起先记下进入，尾随文本原样排入', () => {
    const { calls, handler } = assemble(3)
    const rawInput = SPEC_PREFILL_SAMPLE.split('\n').slice(1).join('\n')
    invoke(handler, fakeAgent(calls), rawInput)
    expect(calls).toEqual([
      { kind: 'intent' },
      { kind: 'steer', message: expect.anything() },
    ])
    expect(steerMessages(calls)[0]!.content).toEqual([
      { type: 'text', text: rawInput },
    ])
  })
})
