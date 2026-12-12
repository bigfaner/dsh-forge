// 3.4 单测 —— knowledge_read_abstract tool（AC1：与 readAbstract 同构；slug 键——与
// knowledge_read 同键，全工具身份面统一；场景⑤口径：返回不含正文；会话解析 → 服务调用透传）。
// 定义机械（AGENTS 工具 schema 纪律）：入参形状收窄归官方前置校验（ToolArgsError 拒、执行体未触达）；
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

const asJsonValue = (v: EntryAbstract): RenderValue =>
  JSON.parse(JSON.stringify(v)) as RenderValue

import type {
  EntryAbstract,
  KnowledgeService,
  ReadAbstractQuery,
} from '../../host/service/types.js'
import { createReadAbstractTool } from '../../host/tools/read-abstract.js'
import { createProjectResolver } from '../../host/tools/session.js'
import { execWithSession, execWithoutSession } from '../support/tool-exec.js'

const abstract: EntryAbstract = {
  entryId: 7,
  frontmatterId: 'kb-001',
  title: '安全编码规范',
  summary: '服务端输入校验与输出编码基线',
  keywords: ['security', 'backend'],
  status: 'published',
  domainPath: '后端',
}

function stubService() {
  const calls: ReadAbstractQuery[] = []
  const readAbstract: KnowledgeService['readAbstract'] = vi.fn(async (q) => {
    calls.push(q)
    return abstract
  })
  return {
    service: { readAbstract } as KnowledgeService,
    calls,
  }
}

const deps = (service: KnowledgeService) => ({
  knowledge: service,
  resolveProjectId: async (cwd: string) =>
    createProjectResolver([{ wsPath: 'C:\\ws\\demo', projectId: 'p-1' }])(cwd),
})

/** exec 夹具：会话 sess-1 @ C:\ws\demo（官方 ToolRunContext 替身——support 同型） */
const exec = execWithSession({ id: 'sess-1', cwd: 'C:\\ws\\demo' })

describe('AC1 参数 schema 与 ReadAbstractQuery 同构（仅 id，必填）', () => {
  const tool = createReadAbstractTool(deps(stubService().service))

  it('tool 名 = knowledge_read_abstract；参数键集 = id（string，required）', () => {
    expect(tool.name).toBe('knowledge_read_abstract')
    const params = tool.parameters as {
      properties: Record<string, { type?: string }>
      required?: string[]
    }
    expect(Object.keys(params.properties)).toEqual(['id'])
    expect(params.required).toEqual(['id'])
    expect(params.properties.id?.type).toBe('string')
  })

  it('output.schema 成功支顶层严格', () => {
    const schema = tool.output.schema as { additionalProperties: boolean }
    expect(schema.additionalProperties).toBe(false)
  })
})

describe('defineTool 前置校验：已声明键形状违规 ToolArgsError、执行体未触达', () => {
  it('非对象根 / id 缺失 / id 非串均 ToolArgsError 拒，服务零调用', async () => {
    const { service, calls } = stubService()
    const tool = createReadAbstractTool(deps(service))
    await expect(tool.execute('x', exec)).rejects.toThrow(ToolArgsError)
    await expect(tool.execute({}, exec)).rejects.toThrow(ToolArgsError)
    await expect(tool.execute({ id: 7 }, exec)).rejects.toThrow(ToolArgsError)
    expect(calls).toEqual([])
  })
})

describe('执行点方言外约束：id 空/空白串拒绝（服务零调用）', () => {
  it('id 空串 / 纯空白均拒', async () => {
    const { service, calls } = stubService()
    const tool = createReadAbstractTool(deps(service))
    await expect(tool.execute({ id: '' }, exec)).rejects.toThrow(
      /id must be a non-empty string/,
    )
    await expect(tool.execute({ id: '   ' }, exec)).rejects.toThrow(
      /id must be a non-empty string/,
    )
    expect(calls).toEqual([])
  })
})

describe('execute：会话上下文解析 → 服务调用 → DTO 透传', () => {
  it('解析 projectId/sessionId 注入 query，id 原样透传', async () => {
    const { service, calls } = stubService()
    const out = await createReadAbstractTool(deps(service)).execute(
      { id: 'kb-001' },
      exec,
    )
    expect(calls).toEqual([
      { projectId: 'p-1', sessionId: 'sess-1', id: 'kb-001' },
    ])
    expect(out).toEqual(abstract)
  })

  it('会话无 cwd / cwd 未绑定项目 → 抛可读错误（不静默）', async () => {
    const { service } = stubService()
    const tool = createReadAbstractTool(deps(service))
    await expect(
      tool.execute({ id: 'kb-001' }, execWithoutSession()),
    ).rejects.toThrow(/no session workspace/)
    await expect(
      tool.execute(
        { id: 'kb-001' },
        execWithSession({ id: 's', cwd: 'C:\\elsewhere' }),
      ),
    ).rejects.toThrow(/not bound/)
  })
})

describe('output.render（摘要块 + 元数据，正文永不出现）', () => {
  it('标题带 slug、域/keywords/status 齐备', () => {
    const { service } = stubService()
    const tool = createReadAbstractTool(deps(service))
    const text = firstText(
      tool.output.render({ id: 'kb-001' }, asJsonValue(abstract)),
    ).text
    expect(text).toContain('# 安全编码规范 (kb-001)')
    expect(text).toContain('- domain: 后端')
    expect(text).toContain('- keywords: security, backend')
    expect(text).toContain('- status: published')
  })
})
