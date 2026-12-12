// 单测 —— knowledge_read tool（defineTool 前置校验 + 描述面/参数 schema 契约锚——
// 交叉评审 Question：tools 层单测缺口补齐）。
// 定义机械（AGENTS §1.10）：入参形状收窄归官方前置校验（ToolArgsError 拒、执行体未触达）；
// 方言表达不了的约束留在执行点——id 空/空白串拒绝保留（作者方言无 minLength）。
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

const asJsonValue = (v: KnowledgeReadOutcome): RenderValue =>
  JSON.parse(JSON.stringify(v)) as RenderValue

import type {
  KnowledgeReadOutcome,
  KnowledgeReadQuery,
  KnowledgeService,
} from '../../host/service/types.js'
import { createReadTool } from '../../host/tools/read.js'
import { createProjectResolver } from '../../host/tools/session.js'
import { execWithSession } from '../support/tool-exec.js'

/** 服务桩：记录收到的 query，回预设回执 */
function stubService(
  outcome: KnowledgeReadOutcome = { outcome: 'denied', message: 'denied' },
) {
  const calls: KnowledgeReadQuery[] = []
  const read: KnowledgeService['read'] = vi.fn(async (q) => {
    calls.push(q)
    return outcome
  })
  return { service: { read } as KnowledgeService, calls }
}

const deps = (service: KnowledgeService) => ({
  knowledge: service,
  resolveProjectId: async (cwd: string) =>
    createProjectResolver([{ wsPath: 'C:\\ws\\demo', projectId: 'p-1' }])(cwd),
})

/** exec 夹具：会话 sess-1 @ C:\ws\demo（官方 ToolRunContext 替身——support 同型） */
const exec = execWithSession({ id: 'sess-1', cwd: 'C:\\ws\\demo' })

describe('描述面：tool 定义与参数 schema 契约锚', () => {
  const tool = createReadTool(deps(stubService().service))

  it('tool 名 = knowledge_read；唯一参数 id 必填', () => {
    expect(tool.name).toBe('knowledge_read')
    const params = tool.parameters as {
      properties: Record<string, { type?: string }>
      required?: string[]
    }
    expect(Object.keys(params.properties)).toEqual(['id'])
    expect(params.properties.id?.type).toBe('string')
    expect(params.required).toEqual(['id'])
  })

  it('描述面披露准入语义（confirmed/unconfirmed/superseded 曾审全可读）', () => {
    expect(tool.description).toContain('confirmed')
    expect(tool.description).toContain('unconfirmed')
    expect(tool.description).toContain('all fully readable')
  })

  it('output.schema 成功支顶层严格', () => {
    const schema = tool.output.schema as { additionalProperties: boolean }
    expect(schema.additionalProperties).toBe(false)
  })
})

describe('defineTool 前置校验：已声明键形状违规 ToolArgsError、执行体未触达', () => {
  it('非对象根 / id 缺席 / id 非串均 ToolArgsError 拒，服务零调用', async () => {
    const { service, calls } = stubService()
    const tool = createReadTool(deps(service))
    await expect(tool.execute('x', exec)).rejects.toThrow(ToolArgsError)
    await expect(tool.execute({}, exec)).rejects.toThrow(ToolArgsError)
    await expect(tool.execute({ id: 7 }, exec)).rejects.toThrow(ToolArgsError)
    expect(calls).toEqual([])
  })
})

describe('执行点方言外约束：id 空/空白串拒绝（服务零调用）', () => {
  it('id 空串 / 纯空白均拒', async () => {
    const { service, calls } = stubService()
    const tool = createReadTool(deps(service))
    await expect(tool.execute({ id: '' }, exec)).rejects.toThrow(
      /id must be a non-empty string/,
    )
    await expect(tool.execute({ id: '   ' }, exec)).rejects.toThrow(
      /id must be a non-empty string/,
    )
    expect(calls).toEqual([])
  })
})

describe('execute：会话上下文解析 → 服务调用 → 透传', () => {
  it('projectId/sessionId 注入 query，id 原样透传；read 回执全文承载', async () => {
    const full: KnowledgeReadOutcome = {
      outcome: 'read',
      id: 'kb-001',
      title: '安全编码规范',
      status: 'confirmed',
      versionTs: '2026-01-01T00:00:00.000Z',
      body: '# 全文',
    }
    const { service, calls } = stubService(full)
    const tool = createReadTool(deps(service))
    const out = await tool.execute({ id: 'kb-001' }, exec)
    expect(calls).toEqual([
      { projectId: 'p-1', sessionId: 'sess-1', id: 'kb-001' },
    ])
    expect(out).toEqual(full)
    // render 面：read 全文渲染携带 title/id/status 锚
    expect(
      firstText(tool.output.render({ id: 'kb-001' }, asJsonValue(full))).text,
    ).toContain('# 安全编码规范 (kb-001, confirmed,')
    expect(
      firstText(tool.output.render({ id: 'kb-001' }, asJsonValue(full))).text,
    ).toContain('# 全文')
  })

  it('denied 回执渲染 = 通用拒读文案（不露存在性）', () => {
    const tool = createReadTool(deps(stubService().service))
    const denied: KnowledgeReadOutcome = {
      outcome: 'denied',
      message:
        'knowledge_read denied: entry not found or its source file is not readable',
    }
    expect(
      firstText(tool.output.render({ id: 'kb-001' }, asJsonValue(denied))).text,
    ).toBe(denied.message)
  })
})
