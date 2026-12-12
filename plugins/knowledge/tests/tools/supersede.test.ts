// 单测 —— knowledge_supersede tool（fix-评审2：裁决 #1 修订——merge/revert 开为 agent tool；
// followups #1 重命名 2026-11-05：knowledge_merge → knowledge_supersede；
// defineTool 前置校验 + 描述面/参数 schema 契约锚，同 write.test.ts 口径；
// followups #3：补 execute 错误路径（unbound session / projectId 未绑定））。
// 定义机械（AGENTS §1.10）：入参形状收窄归官方前置校验（ToolArgsError 拒、执行体未触达）；
// 方言表达不了的约束留在执行点——winner_id/loser_id 空/空白串拒绝保留（作者方言无 minLength）。
import { describe, expect, it, vi } from 'vitest'
import { ToolArgsError, type ToolDefinition } from '@deepseek-ai/dsh-tools'

/** render 返回面（ContentBlock 联合收敛 text 块——同 browse.test 口径） */
type TextBlock = { type: 'text'; text: string }

function firstText(
  blocks: ReturnType<ToolDefinition['output']['render']>,
): TextBlock {
  const first = blocks[0]
  if (first === undefined || first.type !== 'text')
    throw new Error('expected text render block')
  return first
}

type RenderValue = Parameters<ToolDefinition['output']['render']>[1]

const asJsonValue = (v: KnowledgeMergeOutcome): RenderValue =>
  JSON.parse(JSON.stringify(v)) as RenderValue

import type {
  KnowledgeMergeOutcome,
  KnowledgeMergeQuery,
  KnowledgeService,
} from '../../host/service/types.js'
import { createSupersedeTool } from '../../host/tools/supersede.js'
import { createProjectResolver } from '../../host/tools/session.js'
import {
  execWithBareSession,
  execWithSession,
  execWithoutSession,
} from '../support/tool-exec.js'

function mergedOutcome(
  over: Partial<KnowledgeMergeOutcome> = {},
): KnowledgeMergeOutcome {
  return {
    outcome: 'merged',
    winnerId: 'kb-w',
    loserId: 'kb-l',
    demotedFromConfirmed: false,
    ...over,
  } as KnowledgeMergeOutcome
}

function stubService(outcome: KnowledgeMergeOutcome = mergedOutcome()) {
  const calls: KnowledgeMergeQuery[] = []
  const supersedeEntry: KnowledgeService['supersedeEntry'] = vi.fn(
    async (q) => {
      calls.push(q)
      return outcome
    },
  )
  return { service: { supersedeEntry } as KnowledgeService, calls }
}

const deps = (service: KnowledgeService) => ({
  knowledge: service,
  resolveProjectId: async (cwd: string) =>
    createProjectResolver([{ wsPath: 'C:\\ws\\demo', projectId: 'p-1' }])(cwd),
})

/** exec 夹具：会话 sess-1 @ C:\ws\demo（官方 ToolRunContext 替身——support 同型） */
const exec = execWithSession({ id: 'sess-1', cwd: 'C:\\ws\\demo' })

const validArgs = {
  winner_id: 'kb-w',
  loser_id: 'kb-l',
  reason: '同义异名',
  expected_loser_hash: 'a'.repeat(64),
}

describe('描述面：tool 定义与参数 schema 契约锚', () => {
  const tool = createSupersedeTool(deps(stubService().service))

  it('tool 名 = knowledge_supersede；必填 = winner_id/loser_id', () => {
    expect(tool.name).toBe('knowledge_supersede')
    const params = tool.parameters as {
      properties: Record<string, { type?: string }>
      required?: string[]
    }
    expect(params.required).toEqual(['winner_id', 'loser_id'])
    expect(Object.keys(params.properties).sort()).toEqual([
      'expected_loser_hash',
      'loser_id',
      'reason',
      'winner_id',
    ])
    expect(params.properties.winner_id?.type).toBe('string')
    expect(params.properties.expected_loser_hash?.type).toBe('string')
  })

  it('描述面披露自动执行可回滚/hash 校验/CAS 语义', () => {
    expect(tool.description).toContain('reversible')
    expect(tool.description).toContain('content_hash')
    expect(tool.description).toContain('cas-failed')
  })

  it('output.schema 成功支顶层严格', () => {
    const schema = tool.output.schema as { additionalProperties: boolean }
    expect(schema.additionalProperties).toBe(false)
  })
})

describe('defineTool 前置校验：已声明键形状违规 ToolArgsError、执行体未触达', () => {
  it('非对象根 / winner_id 空白 / loser_id 非串 / 可选键类型不符均 ToolArgsError 拒，服务零调用', async () => {
    const { service, calls } = stubService()
    const tool = createSupersedeTool(deps(service))
    await expect(tool.execute('x', exec)).rejects.toThrow(ToolArgsError)
    await expect(
      tool.execute({ ...validArgs, winner_id: 3 }, exec),
    ).rejects.toThrow(ToolArgsError)
    await expect(
      tool.execute({ ...validArgs, loser_id: 3 }, exec),
    ).rejects.toThrow(ToolArgsError)
    await expect(
      tool.execute({ ...validArgs, reason: 7 }, exec),
    ).rejects.toThrow(ToolArgsError)
    await expect(
      tool.execute({ ...validArgs, expected_loser_hash: 1 }, exec),
    ).rejects.toThrow(ToolArgsError)
    expect(calls).toEqual([])
  })
})

describe('执行点方言外约束：winner_id/loser_id 空白串拒绝（服务零调用）', () => {
  it('winner_id 纯空白 / loser_id 空串均拒', async () => {
    const { service, calls } = stubService()
    const tool = createSupersedeTool(deps(service))
    await expect(
      tool.execute({ ...validArgs, winner_id: ' ' }, exec),
    ).rejects.toThrow(/winner_id must be a non-empty string/)
    await expect(
      tool.execute({ ...validArgs, loser_id: '' }, exec),
    ).rejects.toThrow(/loser_id must be a non-empty string/)
    expect(calls).toEqual([])
  })
})

describe('execute：会话上下文解析 → 服务调用 → snake→camel 映射', () => {
  it('projectId/sessionId 注入 + expected_loser_hash camel 化透传', async () => {
    const { service, calls } = stubService()
    const tool = createSupersedeTool(deps(service))
    const out = await tool.execute(validArgs, exec)
    expect(out).toEqual(mergedOutcome())
    expect(calls).toEqual([
      {
        projectId: 'p-1',
        winnerId: 'kb-w',
        loserId: 'kb-l',
        reason: '同义异名',
        expectedLoserHash: 'a'.repeat(64),
      },
    ])
  })
})

describe('execute 错误路径：unbound session / projectId 未绑定（followups #3）', () => {
  it('无 agent 会话上下文（cwd undefined）→ no session workspace，服务零调用', async () => {
    const { service, calls } = stubService()
    const tool = createSupersedeTool(deps(service))
    await expect(tool.execute(validArgs, execWithoutSession())).rejects.toThrow(
      /no session workspace/,
    )
    expect(calls).toHaveLength(0)
  })

  it('有会话但 cwd 不在绑定表（projectId 未绑定）→ not bound，服务零调用', async () => {
    const { service, calls } = stubService()
    const tool = createSupersedeTool(deps(service))
    const unboundExec = execWithSession({
      id: 'sess-2',
      cwd: 'C:\\ws\\elsewhere',
    })
    await expect(tool.execute(validArgs, unboundExec)).rejects.toThrow(
      /C:\\ws\\elsewhere[\s\S]*not bound to a registered project/,
    )
    expect(calls).toHaveLength(0)
  })

  it('header.cwd 缺席回落顶层 cwd 同口径（sessionCwd 兼容位）', async () => {
    const { service, calls } = stubService()
    const tool = createSupersedeTool(deps(service))
    const bareSession = execWithBareSession({
      id: 'sess-3',
      cwd: 'C:\\ws\\demo',
    })
    const out = await tool.execute(validArgs, bareSession)
    expect(out).toEqual(mergedOutcome())
    expect(calls).toHaveLength(1)
  })
})

describe('render：回执 → 模型可见文本（三分支）', () => {
  it('merged / aborted / cas-failed 各自呈现 outcome 与拒因', () => {
    const tool = createSupersedeTool(deps(stubService().service))
    const r = tool.output
    expect(
      firstText(r.render({}, asJsonValue(mergedOutcome()))).text,
    ).toContain('merged: kb-l -> kb-w')
    expect(
      firstText(
        r.render(
          {},
          asJsonValue({
            outcome: 'aborted',
            loserId: 'kb-l',
            reason: 'hash-mismatch',
            detail: '失配',
          }),
        ),
      ).text,
    ).toContain('aborted (hash-mismatch): 失配')
    expect(
      firstText(
        r.render(
          {},
          asJsonValue({
            outcome: 'cas-failed',
            loserId: 'kb-l',
            reason: 'cross-project',
            detail: '跨项目',
          }),
        ),
      ).text,
    ).toContain('cas-failed (cross-project): 跨项目')
  })
})
