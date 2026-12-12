// knowledge-browse-tool 1.3 单测 —— knowledge_browse tool：domain 必填（域内条目清单，
// 域目录树已由动态域索引段每 turn 注入系统提示词——树查询形态退役）/ confirmed 优先默认
// 序参数透传 / offset+limit 分页 / 零命中诚实空回 / 零召回写入断言。
// 定义机械（AGENTS §1.10）：经 defineTool 定义后入参形状收窄归官方前置校验（ToolArgsError
// 拒、执行体未触达）；方言表达不了的约束留在执行点——offset 负值 / limit 越界拒绝保留。
import { describe, expect, it, vi } from 'vitest'
import { ToolArgsError, type ToolDefinition } from '@deepseek-ai/dsh-tools'
import type {
  BrowseEntryItem,
  KnowledgeService,
} from '../../host/service/types.js'
import { createBrowseTool } from '../../host/tools/browse.js'
import { createProjectResolver } from '../../host/tools/session.js'
import { execWithSession, execWithoutSession } from '../support/tool-exec.js'

/** 条目夹具（BrowseEntryItem 六字段——身份键 slug） */
function entry(over: Partial<BrowseEntryItem> = {}): BrowseEntryItem {
  return {
    frontmatterId: 'kb-001',
    title: '安全编码规范',
    summary: '输入校验基线',
    keywords: ['api', 'security'],
    status: 'confirmed',
    domainPath: 'lessons',
    ...over,
  }
}

/** 服务桩：记录收到的 query，回预设条目批（search/readAbstract 若被触即炸——零召回写入） */
function stubService(items: BrowseEntryItem[] = [entry()]) {
  const calls: {
    projectId: string
    domain: string
    offset?: number
    limit?: number
    order?: string
  }[] = []
  const browseEntries: KnowledgeService['browseEntries'] = vi.fn(async (q) => {
    calls.push(q)
    return items
  })
  const search: KnowledgeService['search'] = () => {
    throw new Error('recall verb must not be invoked by knowledge_browse')
  }
  const readAbstract: KnowledgeService['readAbstract'] = () => {
    throw new Error('recall verb must not be invoked by knowledge_browse')
  }
  const service = {
    browseEntries,
    search,
    readAbstract,
  } as KnowledgeService
  return { service, calls, browseEntries }
}

/** 绑定夹具：cwd C:\ws\demo → p-1（search 同款） */
const deps = (service: KnowledgeService) => ({
  knowledge: service,
  resolveProjectId: async (cwd: string) =>
    createProjectResolver([{ wsPath: 'C:\\ws\\demo', projectId: 'p-1' }])(cwd),
})

/** exec 夹具：会话 sess-1 @ C:\ws\demo（官方 ToolRunContext 替身——support 同型） */
const exec = execWithSession({ id: 'sess-1', cwd: 'C:\\ws\\demo' })

describe('参数 schema（作者方言编译产物）', () => {
  const tool = createBrowseTool(deps(stubService().service))

  it('tool 名 = knowledge_browse；参数键集 = domain/limit/offset/order；domain 必填', () => {
    expect(tool.name).toBe('knowledge_browse')
    const params = tool.parameters as {
      properties: Record<string, { type?: string }>
      required?: string[]
    }
    expect(Object.keys(params.properties).sort()).toEqual([
      'domain',
      'limit',
      'offset',
      'order',
    ])
    expect(params.required).toEqual(['domain'])
    expect(params.properties.domain?.type).toBe('string')
    expect(params.properties.offset?.type).toBe('integer')
    expect(params.properties.limit?.type).toBe('integer')
    expect(params.properties.order?.type).toBe('string')
  })

  it('output.schema 成功支顶层严格、嵌套条目对象开放', () => {
    const schema = tool.output.schema as {
      additionalProperties: boolean
      properties: { entries: { items: { additionalProperties: boolean } } }
    }
    expect(schema.additionalProperties).toBe(false)
    expect(schema.properties.entries.items.additionalProperties).toBe(true)
  })
})

describe('defineTool 前置校验：已声明键形状违规 ToolArgsError、执行体未触达', () => {
  it('非对象根 / domain 缺失 / domain 非串 / order 非法均 ToolArgsError 拒，browseEntries 零调用', async () => {
    const { service, calls } = stubService()
    const tool = createBrowseTool(deps(service))
    await expect(tool.execute('x', exec)).rejects.toThrow(ToolArgsError)
    await expect(tool.execute({}, exec)).rejects.toThrow(ToolArgsError)
    await expect(tool.execute({ domain: 3 }, exec)).rejects.toThrow(
      ToolArgsError,
    )
    await expect(
      tool.execute({ domain: 'lessons', order: 'relevance' }, exec),
    ).rejects.toThrow(ToolArgsError)
    expect(calls).toEqual([])
  })
})

describe('执行点方言外约束：分页越界拒绝（browseEntries 零调用）', () => {
  it('offset 负 / limit 0 / limit 51 均拒', async () => {
    const { service, calls } = stubService()
    const tool = createBrowseTool(deps(service))
    await expect(
      tool.execute({ domain: 'lessons', offset: -1 }, exec),
    ).rejects.toThrow(/offset/)
    await expect(
      tool.execute({ domain: 'lessons', limit: 0 }, exec),
    ).rejects.toThrow(/limit/)
    await expect(
      tool.execute({ domain: 'lessons', limit: 51 }, exec),
    ).rejects.toThrow(/limit/)
    expect(calls).toEqual([])
  })
})

describe('execute：会话解析 → browseEntries 透传（slug 身份键在场）', () => {
  it('domain/分页/排序参数透传 browseEntries（缺省键省略——服务端默认 offset 0 / limit 5 / order status）', async () => {
    const { service, calls } = stubService()
    const tool = createBrowseTool(deps(service))
    const out = (await tool.execute(
      { domain: 'lessons/windows', offset: 5, limit: 10, order: 'created' },
      exec,
    )) as { entries: BrowseEntryItem[] }
    expect(calls).toEqual([
      {
        projectId: 'p-1',
        sessionId: 'sess-1',
        domain: 'lessons/windows',
        offset: 5,
        limit: 10,
        order: 'created',
      },
    ])
    expect(out.entries).toHaveLength(1)
    expect(out.entries[0]).toMatchObject({
      frontmatterId: 'kb-001',
      title: '安全编码规范',
      status: 'confirmed',
    })
    const { service: s2, calls: c2 } = stubService()
    await createBrowseTool(deps(s2)).execute({ domain: 'lessons' }, exec)
    expect(c2).toEqual([
      { projectId: 'p-1', sessionId: 'sess-1', domain: 'lessons' },
    ])
  })

  it('未绑定会话拒绝（无 cwd / cwd 未绑定项目）', async () => {
    const { service } = stubService()
    const tool = createBrowseTool(deps(service))
    await expect(
      tool.execute({ domain: 'lessons' }, execWithoutSession()),
    ).rejects.toThrow(/no session workspace/)
    await expect(
      tool.execute(
        { domain: 'lessons' },
        execWithSession({ id: 's', cwd: 'C:\\elsewhere' }),
      ),
    ).rejects.toThrow(/not bound/)
  })
})

/** 文本块（ContentBlock 文本支——render 产物单文本块形态） */
type TextBlock = { type: 'text'; text: string }

const asRenderValue = <S>(
  v: S,
): Parameters<ToolDefinition['output']['render']>[1] =>
  JSON.parse(JSON.stringify(v)) as Parameters<
    ToolDefinition['output']['render']
  >[1]

describe('output.render：条目清单渲染 + 零命中诚实空回', () => {
  const tool = createBrowseTool(deps(stubService().service))

  it('输出行「(slug) 标题 [状态] — 摘要｜keywords: …」；keywords 空不带段', () => {
    const blocks = tool.output.render(
      { domain: 'lessons' },
      asRenderValue({
        entries: [
          entry(),
          entry({ frontmatterId: 'kb-002', title: '无键条目', keywords: [] }),
        ],
      }),
    ) as TextBlock[]
    const text = blocks[0]?.text ?? ''
    expect(text).toContain(
      '(kb-001) 安全编码规范 [confirmed] — 输入校验基线｜keywords: api, security',
    )
    expect(text).toContain('(kb-002) 无键条目 [confirmed] — 输入校验基线')
    expect(
      text
        .split('\n')
        .filter((l: string) => l.includes('kb-002'))
        .every((l: string) => !l.includes('keywords:')),
    ).toBe(true)
  })

  it('零命中诚实空回：回显过滤条件 + 未命中明示 + 零兜底', () => {
    const empty = tool.output.render(
      { domain: 'lessons', order: 'created' },
      asRenderValue({ entries: [] }),
    ) as TextBlock[]
    const text = empty[0]?.text ?? ''
    expect(text).toContain('No entries matched')
    expect(text).toContain('domain="lessons"')
    expect(text).toContain('order="created"')
    expect(text).toContain('zero hits')
    expect(text).not.toMatch(/try|suggest|such as grep/i)
  })
})
