// 单测 —— knowledge_write tool（描述面/参数 schema 契约锚 + defineTool 前置校验 +
// 执行点契约收窄——交叉评审 Question：tools 层单测缺口补齐）。
// 定义机械（AGENTS §1.10）：经 defineTool 定义后入参形状收窄归官方前置校验（ToolArgsError
// 拒、执行体未触达）；方言表达不了的约束留在执行点——必填文本非空、domain_description
// 与 domain 同现约束。
import { describe, expect, it, vi } from 'vitest'
import { ToolArgsError, type ToolRunContext } from '@deepseek-ai/dsh-tools'
import type {
  KnowledgeService,
  KnowledgeWriteOutcome,
} from '../../host/service/types.js'
import { createWriteTool } from '../../host/tools/write.js'
import { createProjectResolver } from '../../host/tools/session.js'

/** 写入成功回执夹具（最小面） */
function written(over: Record<string, unknown> = {}): KnowledgeWriteOutcome {
  return {
    outcome: 'written',
    id: 'kb-001',
    versionTs: '2026-01-01T00:00:00.000Z',
    filePath: 'C:\\ws\\.knowledge\\kb-001-x.md',
    typeJudged: 'conventions',
    typePending: false,
    mergeSuggestions: [],
    ...over,
  } as KnowledgeWriteOutcome
}

/** 服务桩：记录收到的 query，回预设回执 */
function stubService() {
  const calls: unknown[] = []
  const write = vi.fn(async (q: unknown) => {
    calls.push(q)
    return written()
  })
  return { service: { write } as unknown as KnowledgeService, calls }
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

/** 合法最小载荷（三问全过） */
const validArgs = {
  title: '安全编码规范',
  summary: '输入校验基线',
  keywords: ['security'],
  body: '# 正文',
  'necessity.stable': true,
  'necessity.non_trivial': true,
  'necessity.value': true,
}

describe('描述面：tool 定义与参数 schema 契约锚', () => {
  const tool = createWriteTool(deps(stubService().service))

  it('tool 名 = knowledge_write；必填键含三问平铺三布尔', () => {
    expect(tool.name).toBe('knowledge_write')
    const params = tool.parameters as unknown as { required?: string[] }
    expect(params.required).toEqual([
      'title',
      'summary',
      'keywords',
      'body',
      'necessity.stable',
      'necessity.non_trivial',
      'necessity.value',
    ])
  })

  it('参数键集 = 基本四键 + 可选八键（snake_case agent 面——stage④ 1.5 增 scope）', () => {
    const params = tool.parameters as unknown as {
      properties: Record<string, { type?: string; items?: { type?: string } }>
    }
    expect(Object.keys(params.properties).sort()).toEqual(
      [
        'body',
        'domain',
        'domain_description',
        'keywords',
        'necessity.non_trivial',
        'necessity.reason',
        'necessity.stable',
        'necessity.value',
        'procedure',
        'scope',
        'slug_hint',
        'summary',
        'title',
        'type',
        'version_of',
      ].sort(),
    )
    const p = params.properties
    expect(p.title?.type).toBe('string')
    expect(p.keywords?.type).toBe('array')
    expect(p.keywords?.items?.type).toBe('string')
    expect(p.procedure?.type).toBe('boolean')
    expect(p['necessity.stable']?.type).toBe('boolean')
    expect(p.version_of?.type).toBe('string')
    expect(p.domain_description?.type).toBe('string')
    expect(p.scope?.type).toBe('string')
  })

  it('描述面披露严契约语义（三问闸 / version_of 版本化 / 查重不拒收）', () => {
    expect(tool.description).toContain('necessity gate')
    expect(tool.description).toContain('version_of')
    expect(tool.description).toContain('merge suggestions')
  })

  it('output.schema 成功支顶层严格、嵌套归并建议对象开放', () => {
    const schema = tool.output.schema as {
      additionalProperties: boolean
      properties: {
        mergeSuggestions: { items: { additionalProperties: boolean } }
      }
    }
    expect(schema.additionalProperties).toBe(false)
    expect(schema.properties.mergeSuggestions.items.additionalProperties).toBe(
      true,
    )
  })
})

describe('defineTool 前置校验：已声明键形状违规 ToolArgsError、执行体未触达', () => {
  it('类型违例逐一 ToolArgsError 拒（非对象根 / 三问缺答或非布尔 / keywords 非串数组 / 可选键类型不符）', async () => {
    const { service, calls } = stubService()
    const tool = createWriteTool(deps(service))
    await expect(tool.execute('x' as never, exec)).rejects.toThrow(
      ToolArgsError,
    )
    await expect(
      tool.execute({ ...validArgs, 'necessity.stable': 'yes' } as never, exec),
    ).rejects.toThrow(ToolArgsError)
    await expect(
      tool.execute(
        { ...validArgs, 'necessity.value': undefined } as never,
        exec,
      ),
    ).rejects.toThrow(ToolArgsError)
    await expect(
      tool.execute({ ...validArgs, keywords: 'security' } as never, exec),
    ).rejects.toThrow(ToolArgsError)
    await expect(
      tool.execute({ ...validArgs, keywords: ['a', 1] } as never, exec),
    ).rejects.toThrow(ToolArgsError)
    await expect(
      tool.execute({ ...validArgs, domain: 3 } as never, exec),
    ).rejects.toThrow(ToolArgsError)
    await expect(
      tool.execute({ ...validArgs, version_of: 7 } as never, exec),
    ).rejects.toThrow(ToolArgsError)
    await expect(
      tool.execute({ ...validArgs, procedure: 'yes' } as never, exec),
    ).rejects.toThrow(ToolArgsError)
    await expect(
      tool.execute({ ...validArgs, domain_description: 5 } as never, exec),
    ).rejects.toThrow(ToolArgsError)
    await expect(
      tool.execute({ ...validArgs, scope: 'team' } as never, exec),
    ).rejects.toThrow(ToolArgsError)
    expect(calls).toEqual([])
  })
})

describe('执行点方言外契约：非空必填文本 + 域简介同现约束（write 零调用）', () => {
  it('title 空白 / body 空串均执行点拒', async () => {
    const { service, calls } = stubService()
    const tool = createWriteTool(deps(service))
    await expect(
      tool.execute({ ...validArgs, title: '  ' }, exec),
    ).rejects.toThrow(/title/)
    await expect(
      tool.execute({ ...validArgs, body: '' }, exec),
    ).rejects.toThrow(/body/)
    expect(calls).toEqual([])
  })

  it('domain_description 同现约束：单独携带（无 domain）拒；与 domain 同现通过（服务 query 带 domainDescription）', async () => {
    const { service, calls } = stubService()
    const tool = createWriteTool(deps(service))
    await expect(
      tool.execute(
        { ...validArgs, domain_description: '声明性约束与惯例' },
        exec,
      ),
    ).rejects.toThrow(/domain_description.*with domain|with domain/)
    expect(calls).toEqual([])
    await tool.execute(
      {
        ...validArgs,
        domain: 'lessons/windows',
        domain_description: '声明性约束与惯例',
      },
      exec,
    )
    expect(calls).toHaveLength(1)
    expect((calls[0] as Record<string, unknown>).domainDescription).toBe(
      '声明性约束与惯例',
    )
    expect((calls[0] as Record<string, unknown>).domain).toBe('lessons/windows')
  })
})

describe('execute：会话上下文解析 → 服务调用 → snake→camel 映射', () => {
  it('projectId/sessionId 注入 + 三问平铺聚合 NecessityAnswers + slug_hint/version_of camel 化透传', async () => {
    const { service, calls } = stubService()
    const tool = createWriteTool(deps(service))
    const out = await tool.execute(
      { ...validArgs, slug_hint: 'secure-coding', version_of: 'kb-000' },
      exec,
    )
    expect(out).toEqual(written())
    expect(calls).toEqual([
      {
        projectId: 'p-1',
        sessionId: 'sess-1',
        title: '安全编码规范',
        summary: '输入校验基线',
        keywords: ['security'],
        body: '# 正文',
        slugHint: 'secure-coding',
        versionOf: 'kb-000',
        necessity: { stable: true, nonTrivial: true, value: true },
      },
    ])
  })

  it('necessity.reason 可选随行（聚合进服务 query）；procedure 仅 true 显式携带', async () => {
    const { service, calls } = stubService()
    const tool = createWriteTool(deps(service))
    await tool.execute(
      { ...validArgs, 'necessity.reason': '判据', procedure: true },
      exec,
    )
    expect((calls[0] as Record<string, unknown>).necessity).toEqual({
      stable: true,
      nonTrivial: true,
      value: true,
      reason: '判据',
    })
    expect((calls[0] as Record<string, unknown>).procedure).toBe(true)
    const { service: s2, calls: c2 } = stubService()
    await createWriteTool(deps(s2)).execute(validArgs, exec)
    expect(c2[0]).not.toHaveProperty('procedure')
  })

  it('domain_description snake→camel 透传（domainDescription 进服务 query）', async () => {
    const { service, calls } = stubService()
    const tool = createWriteTool(deps(service))
    await tool.execute(
      {
        ...validArgs,
        domain: 'lessons/windows',
        domain_description: 'Windows 域简介',
      },
      exec,
    )
    expect((calls[0] as Record<string, unknown>).domainDescription).toBe(
      'Windows 域简介',
    )
    expect((calls[0] as Record<string, unknown>).domain).toBe('lessons/windows')
  })

  it('未绑定会话拒绝（无 cwd / cwd 未绑定项目）', async () => {
    const { service } = stubService()
    const tool = createWriteTool(deps(service))
    await expect(tool.execute(validArgs, asExec({}))).rejects.toThrow(
      /no session workspace/,
    )
    await expect(
      tool.execute(
        validArgs,
        asExec({
          agent: { session: { id: 's', header: { cwd: 'C:\\elsewhere' } } },
        }),
      ),
    ).rejects.toThrow(/not bound/)
  })

  it('domainDesc 三态行在场 → domain_desc 键值行；缺席零行（回执渲染面）', () => {
    const tool = createWriteTool(deps(stubService().service))
    const render = tool.output.render as (
      args: unknown,
      value: unknown,
    ) => readonly { type: string; text: string }[]
    expect(
      render(undefined, written({ domainDesc: 'created' }))[0]!.text,
    ).toContain('domain_desc: created')
    expect(
      render(undefined, written({ domainDesc: 'updated' }))[0]!.text,
    ).toContain('domain_desc: updated')
    expect(render(undefined, written())[0]!.text).not.toContain('domain_desc:')
  })

  it('domainUnbound 在场 → written 回执携带 HINT 行（下次可携 domain_description 补齐）；缺席零提醒（回执渲染面）', () => {
    const tool = createWriteTool(deps(stubService().service))
    const render = tool.output.render as
      | ((
          args: unknown,
          value: unknown,
        ) => readonly { type: string; text: string }[])
      | undefined
    expect(render).toBeDefined()
    // HINT 行在场（指明下次可携 domain_description 补齐）
    const withReminder = render!(
      undefined,
      written({ domainUnbound: 'lessons/windows' }),
    )[0]!.text
    expect(withReminder).toContain('HINT: 该域')
    expect(withReminder).toContain('domain_description')
    // 缺席零提醒
    const without = render!(undefined, written())[0]!.text
    expect(without).not.toContain('HINT')
  })

  it('illegal-description 拒收回执 → formatErr 形制 + HINT 修正动作行（回执渲染面）', () => {
    const tool = createWriteTool(deps(stubService().service))
    const render = tool.output.render as (
      args: unknown,
      value: unknown,
    ) => readonly { type: string; text: string }[]
    const rejected = {
      outcome: 'rejected',
      reason: 'illegal-description',
      field: 'domain_description',
      detail: 'domain_description 简介缺失（非空一句）',
    } as KnowledgeWriteOutcome
    const text = render(undefined, rejected)[0]!.text
    expect(text).toContain('rejected (illegal-description')
    expect(text).toContain('HINT:')
    expect(text).toContain('同现')
  })
})
