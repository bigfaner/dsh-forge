// 单测 —— knowledge_reinstate tool（fix-评审2：裁决 #1 修订；followups #1 重命名
// 2026-11-05：knowledge_revert → knowledge_reinstate；同 supersede.test.ts 口径；
// followups #3：补 execute 错误路径（unbound session / projectId 未绑定））。
// 定义机械（AGENTS §1.10）：入参形状收窄归官方前置校验（ToolArgsError 拒、执行体未触达）；
// 方言表达不了的约束留在执行点——loser_id 空/空白串拒绝保留（作者方言无 minLength）。
import { describe, expect, it, vi } from 'vitest'
import { ToolArgsError, type ToolRunContext } from '@deepseek-ai/dsh-tools'

/** render 返回面（ContentBlock 联合收敛 text 块——同 browse.test 口径） */
type TextBlock = { type: 'text'; text: string }
import type {
  KnowledgeRevertOutcome,
  KnowledgeService,
} from '../../host/service/types.js'
import { createReinstateTool } from '../../host/tools/reinstate.js'
import { createProjectResolver } from '../../host/tools/session.js'

function revertedOutcome(
  over: Record<string, unknown> = {},
): KnowledgeRevertOutcome {
  return {
    outcome: 'reverted',
    loserId: 'kb-l',
    winnerId: 'kb-w',
    restoredStatus: 'confirmed',
    ...over,
  } as KnowledgeRevertOutcome
}

function stubService(outcome: KnowledgeRevertOutcome = revertedOutcome()) {
  const calls: unknown[] = []
  const reinstateEntry = vi.fn(async (q: unknown) => {
    calls.push(q)
    return outcome
  })
  return { service: { reinstateEntry } as unknown as KnowledgeService, calls }
}

const deps = (service: KnowledgeService) => ({
  knowledge: service,
  resolveProjectId: async (cwd: string) =>
    createProjectResolver([{ wsPath: 'C:\\ws\\demo', projectId: 'p-1' }])(cwd),
})

/** exec 夹具：会话 sess-1 @ C:\ws\demo（官方 exec 面结构兼容——测试桩只带会话身份） */
const asExec = (e: unknown): ToolRunContext => e as ToolRunContext
const exec = asExec({
  agent: { session: { id: 'sess-1', header: { cwd: 'C:\\ws\\demo' } } },
})

const validArgs = {
  loser_id: 'kb-l',
  winner_id: 'kb-w',
  reason: '人工复核：非重复对',
  expected_loser_hash: 'b'.repeat(64),
}

describe('描述面：tool 定义与参数 schema 契约锚', () => {
  const tool = createReinstateTool(deps(stubService().service))

  it('tool 名 = knowledge_reinstate；必填 = loser_id', () => {
    expect(tool.name).toBe('knowledge_reinstate')
    const params = tool.parameters as unknown as {
      properties: Record<string, { type?: string }>
      required?: string[]
    }
    expect(params.required).toEqual(['loser_id'])
    expect(Object.keys(params.properties).sort()).toEqual([
      'expected_loser_hash',
      'loser_id',
      'reason',
      'winner_id',
    ])
    expect(params.properties.loser_id?.type).toBe('string')
    expect(params.properties.expected_loser_hash?.type).toBe('string')
  })

  it('描述面披露可逆语义/台账 actor=human/不可凭空回滚', () => {
    expect(tool.description).toContain('actor=human')
    expect(tool.description).toContain('no reinstating out of thin air')
    expect(tool.description).toContain('content_hash')
  })

  it('output.schema 成功支顶层严格', () => {
    const schema = tool.output.schema as { additionalProperties: boolean }
    expect(schema.additionalProperties).toBe(false)
  })
})

describe('defineTool 前置校验：已声明键形状违规 ToolArgsError、执行体未触达', () => {
  it('非对象根 / loser_id 非串 / 可选键类型不符均 ToolArgsError 拒，服务零调用', async () => {
    const { service, calls } = stubService()
    const tool = createReinstateTool(deps(service))
    await expect(tool.execute('x' as never, exec)).rejects.toThrow(
      ToolArgsError,
    )
    await expect(
      tool.execute({ ...validArgs, loser_id: 3 } as never, exec),
    ).rejects.toThrow(ToolArgsError)
    await expect(
      tool.execute({ ...validArgs, winner_id: 3 } as never, exec),
    ).rejects.toThrow(ToolArgsError)
    await expect(
      tool.execute({ ...validArgs, reason: 1 } as never, exec),
    ).rejects.toThrow(ToolArgsError)
    await expect(
      tool.execute({ ...validArgs, expected_loser_hash: true } as never, exec),
    ).rejects.toThrow(ToolArgsError)
    expect(calls).toEqual([])
  })
})

describe('执行点方言外约束：loser_id 空白串拒绝（服务零调用）', () => {
  it('loser_id 空串 / 纯空白均拒', async () => {
    const { service, calls } = stubService()
    const tool = createReinstateTool(deps(service))
    await expect(
      tool.execute({ ...validArgs, loser_id: '' }, exec),
    ).rejects.toThrow(/loser_id must be a non-empty string/)
    await expect(
      tool.execute({ ...validArgs, loser_id: ' ' }, exec),
    ).rejects.toThrow(/loser_id must be a non-empty string/)
    expect(calls).toEqual([])
  })
})

describe('execute：会话上下文解析 → 服务调用 → snake→camel 映射', () => {
  it('projectId/sessionId 注入 + winner_id/expected_loser_hash camel 化透传', async () => {
    const { service, calls } = stubService()
    const tool = createReinstateTool(deps(service))
    const out = await tool.execute(validArgs, exec)
    expect(out).toEqual(revertedOutcome())
    expect(calls).toEqual([
      {
        projectId: 'p-1',
        loserId: 'kb-l',
        winnerId: 'kb-w',
        reason: '人工复核：非重复对',
        expectedLoserHash: 'b'.repeat(64),
      },
    ])
  })
})

describe('execute 错误路径：unbound session / projectId 未绑定（followups #3）', () => {
  it('无 agent 会话上下文（cwd undefined）→ no session workspace，服务零调用', async () => {
    const { service, calls } = stubService()
    const tool = createReinstateTool(deps(service))
    await expect(tool.execute(validArgs, asExec({}))).rejects.toThrow(
      /no session workspace/,
    )
    expect(calls).toHaveLength(0)
  })

  it('有会话但 cwd 不在绑定表（projectId 未绑定）→ not bound，服务零调用', async () => {
    const { service, calls } = stubService()
    const tool = createReinstateTool(deps(service))
    const unboundExec = asExec({
      agent: {
        session: { id: 'sess-2', header: { cwd: 'C:\\ws\\elsewhere' } },
      },
    })
    await expect(tool.execute(validArgs, unboundExec)).rejects.toThrow(
      /C:\\ws\\elsewhere[\s\S]*not bound to a registered project/,
    )
    expect(calls).toHaveLength(0)
  })

  it('header.cwd 缺席回落顶层 cwd 同口径（sessionCwd 兼容位）', async () => {
    const { service, calls } = stubService()
    const tool = createReinstateTool(deps(service))
    const bareSession = asExec({
      agent: { session: { id: 'sess-3', cwd: 'C:\\ws\\demo' } },
    })
    const out = await tool.execute(validArgs, bareSession)
    expect(out).toEqual(revertedOutcome())
    expect(calls).toHaveLength(1)
  })
})

describe('render：回执 → 模型可见文本（三分支，含 aborted/hash-mismatch 对称口径）', () => {
  it('reverted / aborted / rejected 各自呈现 outcome 与拒因', () => {
    const tool = createReinstateTool(deps(stubService().service))
    const r = tool.output
    const reverted = r.render(
      {} as never,
      revertedOutcome() as never,
    ) as TextBlock[]
    expect(reverted[0]?.text).toContain('reverted: kb-l redirect released')
    const aborted = r.render(
      {} as never,
      {
        outcome: 'aborted',
        loserId: 'kb-l',
        reason: 'hash-mismatch',
        detail: '失配',
      } as never,
    ) as TextBlock[]
    expect(aborted[0]?.text).toContain('aborted (hash-mismatch): 失配')
    const rejected = r.render(
      {} as never,
      {
        outcome: 'rejected',
        loserId: 'kb-l',
        reason: 'ledger-missing',
        detail: '无账',
      } as never,
    ) as TextBlock[]
    expect(rejected[0]?.text).toContain('rejected (ledger-missing): 无账')
  })
})
