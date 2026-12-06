// get_outline 单测（契约 get-outline.md GO-1/GO-2/GO-3 + goal 双向判决面）：
// - 纯逻辑单源（parseMarkdownOutline）：嵌套树/行号锚/跳级/空文档/围栏零误判/
//   setext 显式标注/depth 双向截断
// - 壳（createGetOutlineTool）：schema 收窄 typed error 闭环 + cwd 锚 + 注入 fs 缝 +
//   lossless JSON 整值边界（判例 223ba5b3——可选键 undefined 剔除）
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import {
  ToolArgsError,
  assertObjectJsonSchema,
  assertSupportedJsonSchema,
} from '@deepseek-ai/dsh-tools'
import { parseMarkdownOutline } from '../../../host/outline/index.js'
import {
  GET_MD_OUTLINE,
  MD_OUTLINE_EVENT,
  MD_OUTLINE_FAIL_EVENT,
  createGetOutlineTool,
  GetOutlineError,
  isGetOutlineError,
  parseGetOutlineArgs,
  renderOutline,
} from '../../../host/tools/get-outline.js'
import type { ConvertFsSeam } from '../../../host/convert/index.js'
import { createMemoryFs } from '../convert/memory-fs.js'
import type { ToolExecFace } from '../../../host/faces.js'

const FIXTURE = readFileSync(
  fileURLToPath(new URL('fixtures/outline-sample.md', import.meta.url)),
  'utf8',
)
const FIXTURE_HEADING_LINES = [1, 3, 5, 7, 9, 16]
const WS = 'Z:\\ws'
const wsFile = (rel: string): string => resolve(WS, rel)

const execWithCwd = (cwd: string): ToolExecFace => ({
  agent: { session: { header: { cwd } } },
})

/** 依赖缝 spy（fs 三法 + emit）——前置校验拒绝时执行体不触达的零调用对账锚 */
const spySeams = (): { fs: ConvertFsSeam; emit: ReturnType<typeof vi.fn> } => {
  const fs = {
    readFile: vi.fn(),
    writeFile: vi.fn(),
    mkdir: vi.fn(),
  } as unknown as ConvertFsSeam
  return { fs, emit: vi.fn() }
}

/** 收集树内全部行号（按 line 集合断言——契约 GO 锚面） */
function linesOf(
  nodes: ReturnType<typeof parseMarkdownOutline>['nodes'],
): number[] {
  const out: number[] = []
  const walk = (list: typeof nodes): void => {
    for (const n of list) {
      out.push(n.line)
      walk(n.children)
    }
  }
  walk(nodes)
  return out.sort((a, b) => a - b)
}

describe('parseMarkdownOutline（纯逻辑单源）', () => {
  it('GO-1 大纲树 + 行号锚：节点数 6，h1 下 3 个 h2，层级关系与行号逐值精确', () => {
    const r = parseMarkdownOutline(FIXTURE)
    expect(r.nodes).toHaveLength(1)
    const h1 = r.nodes[0]
    expect(h1.title).toBe('Doc Title')
    expect(h1.level).toBe(1)
    expect(h1.line).toBe(1)
    expect(h1.children.map((c) => [c.title, c.level, c.line])).toEqual([
      ['Section Alpha', 2, 3],
      ['Section Beta', 2, 9],
      ['Section Gamma', 2, 16],
    ])
    const alpha = h1.children[0]
    expect(alpha.children.map((c) => [c.title, c.level, c.line])).toEqual([
      ['Detail One', 3, 5],
    ])
    expect(
      alpha.children[0].children.map((c) => [c.title, c.level, c.line]),
    ).toEqual([['Sub Detail', 4, 7]])
    expect(linesOf(r.nodes)).toEqual(FIXTURE_HEADING_LINES)
    expect(r.setextUnsupportedLines).toBeUndefined()
  })

  it('GO-2 代码块内 # 零误判：line 集合精确等于真实标题行（不含 L12 及围栏内行）', () => {
    expect(linesOf(parseMarkdownOutline(FIXTURE).nodes)).toEqual([
      1, 3, 5, 7, 9, 16,
    ])
  })

  it('GO-3 depth 截断双向：depth 2 → [1,3,9,16]（树关系保持）；depth 1 → [1]', () => {
    const d2 = parseMarkdownOutline(FIXTURE, { depth: 2 })
    expect(linesOf(d2.nodes)).toEqual([1, 3, 9, 16])
    expect(d2.nodes[0].children.map((c) => c.title)).toEqual([
      'Section Alpha',
      'Section Beta',
      'Section Gamma',
    ])
    expect(d2.nodes[0].children.every((c) => c.children.length === 0)).toBe(
      true,
    )
    const d1 = parseMarkdownOutline(FIXTURE, { depth: 1 })
    expect(linesOf(d1.nodes)).toEqual([1])
    expect(d1.nodes[0].children).toEqual([])
  })

  it('嵌套跳级：h1 直接跟 h3/h4 不丢节点（宽松挂靠最近更浅层）；回退 h2 挂回 h1', () => {
    const r = parseMarkdownOutline('# A\n### C\n#### D\n## B\n')
    expect(r.nodes).toHaveLength(1)
    expect(r.nodes[0].children.map((c) => [c.title, c.level])).toEqual([
      ['C', 3],
      ['B', 2],
    ])
    expect(r.nodes[0].children[0].children.map((c) => c.title)).toEqual(['D'])
    expect(linesOf(r.nodes)).toEqual([1, 2, 3, 4])
  })

  it('空文档：nodes 为空数组（非 undefined）', () => {
    const r = parseMarkdownOutline('')
    expect(r.nodes).toEqual([])
    expect(r.setextUnsupportedLines).toBeUndefined()
  })

  it('setext 下划线标题：不进树，显式标注下划线行号（非静默跳过）', () => {
    const doc = 'Title Text\n===========\n\nafter\n\nSub Text\n---\n'
    const r = parseMarkdownOutline(doc)
    expect(r.nodes).toEqual([])
    expect(r.setextUnsupportedLines).toEqual([2, 7])
  })

  it('围栏状态机：成对 ``` 开合，列表项单 `-` 不误判为 setext', () => {
    const doc = '# H\n\n```\n## fake\n```\n\n- item\n'
    expect(linesOf(parseMarkdownOutline(doc).nodes)).toEqual([1])
  })
})

describe('get_outline 壳（schema 收窄 + cwd 锚 + fs 缝 + typed error + diag）', () => {
  it('工具名常量字面量单源 + description/parameters 形状', () => {
    expect(GET_MD_OUTLINE).toBe('get_outline')
    const tool = createGetOutlineTool()
    expect(tool.name).toBe(GET_MD_OUTLINE)
    expect(tool.parameters.required).toEqual(['docRel'])
    expect(tool.parameters.properties.depth?.type).toBe('integer')
  })

  it('契约 GO-1/GO-2：fs 缝注入读取 fixture，节点 title/level/line/children 恒在场', async () => {
    const mem = createMemoryFs({ [wsFile('doc.md')]: Buffer.from(FIXTURE) })
    const tool = createGetOutlineTool({ fs: mem.fs })
    const value = (await tool.execute(
      { docRel: 'doc.md' },
      execWithCwd(WS),
    )) as ReturnType<typeof parseMarkdownOutline>
    expect(linesOf(value.nodes)).toEqual([1, 3, 5, 7, 9, 16])
    // lossless JSON 整值边界（判例 223ba5b3）：setext 未触发 → 键彻底剔除（非 undefined 属性残留）
    expect(Object.keys(value)).toEqual(['nodes'])
    expect(JSON.stringify(value)).not.toContain('null')
    // 叶节点 children 恒在场（空数组，非缺键）
    expect(JSON.parse(JSON.stringify(value)).nodes[0].children).toEqual(
      expect.any(Array),
    )
  })

  it('setext 标注随结果透出（键仅在有 setext 时在场——undefined 剔除）', async () => {
    const doc = 'Title\n=====\n'
    const mem = createMemoryFs({ [wsFile('doc.md')]: Buffer.from(doc) })
    const tool = createGetOutlineTool({ fs: mem.fs })
    const value = (await tool.execute(
      { docRel: 'doc.md' },
      execWithCwd(WS),
    )) as ReturnType<typeof parseMarkdownOutline>
    expect(value.setextUnsupportedLines).toEqual([2])
    expect(Object.keys(value).sort()).toEqual([
      'nodes',
      'setextUnsupportedLines',
    ])
    expect(renderOutline(value)[0].text).toContain(
      'setext-style headings are not supported',
    )
  })

  it('形状非法（非对象 / docRel 缺席 / docRel 非字符串 / depth 非整数或非数值）→ 官方前置校验 ToolArgsError（执行体不触达——fs/emit spy 零调用）', async () => {
    const { fs, emit } = spySeams()
    const tool = createGetOutlineTool({ fs, emit })
    for (const args of [
      undefined,
      {},
      { docRel: 42 },
      { docRel: 'a.md', depth: 1.5 },
      { docRel: 'a.md', depth: '2' },
    ]) {
      await expect(
        tool.execute(args as never, execWithCwd(WS)),
      ).rejects.toBeInstanceOf(ToolArgsError)
    }
    expect(fs.readFile).not.toHaveBeenCalled()
    expect(fs.writeFile).not.toHaveBeenCalled()
    expect(fs.mkdir).not.toHaveBeenCalled()
    expect(emit).not.toHaveBeenCalled()
  })

  it('方言外约束在执行点：docRel 空白 / depth 越界（0 或 7）→ ERR_INVALID_ARGS', async () => {
    const tool = createGetOutlineTool()
    for (const args of [
      { docRel: '' },
      { docRel: 'a.md', depth: 0 },
      { docRel: 'a.md', depth: 7 },
    ]) {
      await expect(tool.execute(args, execWithCwd(WS))).rejects.toSatisfy(
        (e: unknown) => isGetOutlineError(e) && e.code === 'ERR_INVALID_ARGS',
      )
    }
    expect(parseGetOutlineArgs({ docRel: 'a.md', depth: 3 })).toEqual({
      docRel: 'a.md',
      depth: 3,
    })
  })

  it('cwd 缺席 → ERR_IO 拒绝（不猜测根、零读取）；路径穿越/绝对路径 → ERR_IO', async () => {
    const mem = createMemoryFs({ [wsFile('a.md')]: Buffer.from('# H\n') })
    const tool = createGetOutlineTool({ fs: mem.fs })
    await expect(tool.execute({ docRel: 'a.md' }, undefined)).rejects.toSatisfy(
      (e: unknown) => isGetOutlineError(e) && e.code === 'ERR_IO',
    )
    expect(mem.writtenPaths).toEqual([])
    await expect(
      tool.execute({ docRel: '../outside.md' }, execWithCwd(WS)),
    ).rejects.toSatisfy(
      (e: unknown) => isGetOutlineError(e) && e.code === 'ERR_IO',
    )
    await expect(
      tool.execute({ docRel: 'C:\\abs.md' }, execWithCwd(WS)),
    ).rejects.toSatisfy(
      (e: unknown) => isGetOutlineError(e) && e.code === 'ERR_IO',
    )
    // 拒绝先于任何读取消耗：内存 fs 未被触（无读取计数面，以内容原样在场对账）
    expect(mem.files.get(wsFile('a.md'))?.toString()).toBe('# H\n')
  })

  it('文件不可读 → ERR_IO + cannot read document 语义（错误码统一口径裁定：读盘失败 = IO 域，三 tool 同码——ERR_INVALID_ARGS 保留给参数形状）', async () => {
    const tool = createGetOutlineTool({ fs: createMemoryFs().fs })
    const err = await tool
      .execute({ docRel: 'missing.md' }, execWithCwd(WS))
      .catch((e: unknown) => e)
    expect(isGetOutlineError(err)).toBe(true)
    expect((err as GetOutlineError).code).toBe('ERR_IO')
    expect((err as GetOutlineError).message).toContain('cannot read document')
  })

  it('emitDiag md-outline 前缀：成功 info / 失败 error 双路径发射', async () => {
    const diag: Array<{ event: string; level: string }> = []
    const emit = (payload: { event: string; level: string }): void => {
      diag.push({ event: payload.event, level: payload.level })
    }
    const okTool = createGetOutlineTool({
      fs: createMemoryFs({ [wsFile('a.md')]: Buffer.from('# H\n') }).fs,
      emit,
    })
    await okTool.execute({ docRel: 'a.md' }, execWithCwd(WS))
    const failTool = createGetOutlineTool({ fs: createMemoryFs().fs, emit })
    // m3 占位断言收口：拒绝面精确到 typed error code（非裸 truthy）
    await expect(
      failTool.execute({ docRel: 'nope.md' }, execWithCwd(WS)),
    ).rejects.toSatisfy(
      (e: unknown) => isGetOutlineError(e) && e.code === 'ERR_IO',
    )
    expect(diag.map((d) => d.event)).toEqual([
      MD_OUTLINE_EVENT,
      MD_OUTLINE_FAIL_EVENT,
    ])
    expect(diag[0].level).toBe('info')
    expect(diag[1].level).toBe('error')
    expect(MD_OUTLINE_EVENT).toBe('md-outline')
  })

  it('depth 截断经壳透传：depth 1 → 仅 h1 节点', async () => {
    const mem = createMemoryFs({ [wsFile('doc.md')]: Buffer.from(FIXTURE) })
    const tool = createGetOutlineTool({ fs: mem.fs })
    const value = (await tool.execute(
      { docRel: 'doc.md', depth: 1 },
      execWithCwd(WS),
    )) as ReturnType<typeof parseMarkdownOutline>
    expect(linesOf(value.nodes)).toEqual([1])
  })
})

describe('官方注册面契约（validate-mermaid.schema.test.ts 同法——官方校验器直检工具定义）', () => {
  it('output.schema 过官方方言校验，parameters 过对象 schema 校验', () => {
    const tool = createGetOutlineTool()
    expect(() => assertSupportedJsonSchema(tool.output.schema)).not.toThrow()
    expect(() => assertObjectJsonSchema(tool.parameters)).not.toThrow()
  })

  it('output 方言形状：成功值单支、顶层严格、nodes 元素行对象开放、children 固定展开一层（内层 json 收底）', () => {
    const tool = createGetOutlineTool()
    const schema = tool.output.schema as {
      type: string
      additionalProperties: boolean
      properties: Record<string, unknown>
      required: string[]
    }
    expect(schema.type).toBe('object')
    expect(schema.additionalProperties).toBe(false)
    expect(Object.keys(schema.properties).sort()).toEqual([
      'nodes',
      'setextUnsupportedLines',
    ])
    expect(schema.required).toEqual(['nodes'])
    const node = (schema.properties.nodes as { items: unknown }).items as {
      additionalProperties: boolean
      properties: Record<string, unknown>
    }
    expect(node.additionalProperties).toBe(true)
    expect(Object.keys(node.properties).sort()).toEqual([
      'children',
      'level',
      'line',
      'title',
    ])
    const innerNode = (node.properties.children as { items: unknown })
      .items as {
      additionalProperties: boolean
      properties: Record<string, { type: string }>
      required?: string[]
    }
    expect(innerNode.additionalProperties).toBe(true)
    // 内层 children 以 type:'json' 收底——官方编译产物为注解-only 节点（无 type 键）
    expect(innerNode.properties.children).not.toHaveProperty('type')
    expect([...(innerNode.required as string[])].sort()).toEqual([
      'children',
      'level',
      'line',
      'title',
    ])
  })

  it('parameters：docRel 必填 + depth integer（1-6 范围不进 schema——方言外约束在执行点）', () => {
    const tool = createGetOutlineTool()
    const params: unknown = tool.parameters
    assertObjectJsonSchema(params)
    const paramsObject = params as {
      properties: Record<string, { type: string }>
      required: string[]
    }
    expect(Object.keys(paramsObject.properties).sort()).toEqual([
      'depth',
      'docRel',
    ])
    expect(paramsObject.properties.depth.type).toBe('integer')
    expect(paramsObject.required).toEqual(['docRel'])
    expect(JSON.stringify(params)).not.toContain('"min"')
  })
})
