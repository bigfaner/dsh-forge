// 1.4 单测 —— 插件入口自注册（注册 pin，镜像 plugin-forge-spec/plugin.test.ts 模式：
// 结构化最小面替身 ToolRuntime 断言注册面）。覆盖：
// - AC1：插件 apply 内 ctx.tools.register(validate_mermaid) 恰一注册（注册名与列序）
// - AC2：ctx 经 faces.ts 结构化窄类型——包运行期零 @deepseek-ai 依赖（package.json 锚；dsh-tools 为
//   devDependency，运行期经官方单例外置由宿主解析，validate_mermaid 经 defineTool 定义）
// - AC3：工具名 validate_mermaid 字面量单源导出
// - AC4：source/docRel 入参经形状校验路由到 ./validate 裁决（壳零业务逻辑 + typed error 归一）
// - AC5：三员注册套未知键丢弃包装——含未知键的调用不拒绝，执行体收到的键集只含已声明键
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { ToolArgsError } from '@deepseek-ai/dsh-tools'
import mdMermaidPlugin, { MD_MERMAID_PLUGIN_NAME } from '../../host/index.js'
import {
  MERMAID_TOOL_NAME,
  createValidateMermaidTool,
  isValidateMermaidError,
} from '../../host/tools/validate-mermaid.js'
import {
  CONVERT_TOOL_NAME,
  createConvertDocumentTool,
  isConvertDocumentError,
} from '../../host/tools/convert-document.js'
import {
  GET_MD_OUTLINE,
  createGetOutlineTool,
} from '../../host/tools/get-outline.js'
import { withUnknownKeyDrop } from '../../host/tools/register.js'
import type { MermaidToolDefinition } from '../../host/faces.js'

/** 临时 runtime：注册捕获 + disposer 记账（plugin-forge-spec TempRuntime 同型裁剪——本插件只消费 tools 面） */
class TempRuntime {
  readonly registeredTools: MermaidToolDefinition[] = []
  private disposed = 0

  ctx() {
    return {
      tools: {
        register: (d: MermaidToolDefinition) => {
          this.registeredTools.push(d)
          return () => {
            this.disposed += 1
          }
        },
      },
    }
  }

  disposedCount() {
    return this.disposed
  }
}

describe('AC2 faces 结构化窄类型（零 dsh 运行时依赖）', () => {
  it("inject 声明 = ['tools']——唯一消费面为 dsh tool 注册面", () => {
    expect([...mdMermaidPlugin.inject]).toEqual(['tools'])
  })

  it('package.json 运行期依赖零 @deepseek-ai 行（dsh-tools 仅为 devDependency，运行期官方单例外置）', () => {
    const pkg = JSON.parse(
      readFileSync(
        fileURLToPath(new URL('../../package.json', import.meta.url)),
        'utf8',
      ),
    ) as {
      dependencies?: Record<string, string>
      peerDependencies?: Record<string, string>
    }
    const all = Object.keys({
      ...pkg.dependencies,
      ...pkg.peerDependencies,
    })
    expect(all.filter((n) => n.startsWith('@deepseek-ai/'))).toEqual([])
  })
})

describe('AC1/AC3 注册面 pin：恰三 tool（validate_mermaid + convert_document + get_outline 字面量单源）', () => {
  it('apply 内恰三注册且名 = 字面量单源（validate_mermaid + convert_document + get_outline 各一）', () => {
    const rt = new TempRuntime()
    const dispose = mdMermaidPlugin(rt.ctx())
    expect(rt.registeredTools.map((t) => t.name)).toEqual([
      MERMAID_TOOL_NAME,
      CONVERT_TOOL_NAME,
      GET_MD_OUTLINE,
    ])
    expect(MERMAID_TOOL_NAME).toBe('validate_mermaid')
    expect(CONVERT_TOOL_NAME).toBe('convert_document')
    expect(GET_MD_OUTLINE).toBe('get_outline')
    dispose()
    expect(rt.disposedCount()).toBe(3)
  })

  it('validate_mermaid 形状不变：description / object 根 parameters / output schema+render / execute', () => {
    const rt = new TempRuntime()
    const dispose = mdMermaidPlugin(rt.ctx())
    const tool = rt.registeredTools.find((t) => t.name === MERMAID_TOOL_NAME)
    expect(tool?.description.length).toBeGreaterThan(20)
    expect(tool?.parameters.type).toBe('object')
    expect(Object.keys(tool?.parameters.properties ?? {}).sort()).toEqual([
      'docRel',
      'format',
      'source',
    ])
    expect(
      Object.keys(tool?.output.schema ?? {}),
      'validate_mermaid output schema',
    ).toEqual(['oneOf'])
    expect(typeof tool?.output.render).toBe('function')
    expect(typeof tool?.execute).toBe('function')
    dispose()
  })

  it('convert_document 形状齐备：params required docRel + output schema+render', () => {
    const rt = new TempRuntime()
    const dispose = mdMermaidPlugin(rt.ctx())
    const tool = rt.registeredTools.find((t) => t.name === CONVERT_TOOL_NAME)
    expect(tool?.parameters.required).toEqual(['docRel'])
    expect(Object.keys(tool?.parameters.properties ?? {}).sort()).toEqual([
      'docRel',
      'format',
      'images',
      'outRel',
    ])
    expect(
      Object.keys(tool?.output.schema ?? {}),
      'convert_document output schema',
    ).toEqual(['type', 'additionalProperties', 'properties', 'required'])
    dispose()
  })

  it('tool 名形 pin（OpenAI 兼容端点强校验名形）', () => {
    const rt = new TempRuntime()
    const dispose = mdMermaidPlugin(rt.ctx())
    for (const tool of rt.registeredTools)
      expect(tool.name).toMatch(/^[a-zA-Z0-9_-]+$/)
    dispose()
  })

  it('插件名导出与默认导出函数形状（cordis loader 只认 default + inject 元数据）', () => {
    expect(MD_MERMAID_PLUGIN_NAME).toBe('markdown-kit')
    expect(typeof mdMermaidPlugin).toBe('function')
  })
})

describe('AC4 入参形状校验（双模互斥）与 typed error 归一', () => {
  /** session cwd 锚替身（execute 第二参——docRel 模式守卫取数位） */
  const EXEC_WS = { agent: { session: { header: { cwd: 'Z:\\ws' } } } } as const

  it('source + docRel 同给 → typed error ERR_INVALID_ARGS（双模互斥）', async () => {
    const rt = new TempRuntime()
    const dispose = mdMermaidPlugin(rt.ctx())
    const tool = rt.registeredTools[0]
    await expect(
      tool?.execute({ source: 'flowchart TD\n A-->B', docRel: 'a.md' }),
    ).rejects.toSatisfy(
      (e: unknown) =>
        isValidateMermaidError(e) && e.code === 'ERR_INVALID_ARGS',
    )
    dispose()
  })

  it('双模均缺省 → typed error ERR_INVALID_ARGS', async () => {
    const rt = new TempRuntime()
    const dispose = mdMermaidPlugin(rt.ctx())
    const tool = rt.registeredTools[0]
    await expect(tool?.execute({})).rejects.toSatisfy(
      (e: unknown) =>
        isValidateMermaidError(e) && e.code === 'ERR_INVALID_ARGS',
    )
    dispose()
  })

  it('参数形状不合法（非对象 / source 非 string）→ 官方前置校验 ToolArgsError（defineTool 先 validate(args)）', async () => {
    const rt = new TempRuntime()
    const dispose = mdMermaidPlugin(rt.ctx())
    const tool = rt.registeredTools[0]
    await expect(tool?.execute('not-an-object')).rejects.toBeInstanceOf(
      ToolArgsError,
    )
    await expect(tool?.execute({ source: 42 })).rejects.toBeInstanceOf(
      ToolArgsError,
    )
    dispose()
  })

  it('format 出词表 → typed error ERR_INVALID_ARGS（parameters 不声明 enum，词表校验留在 execute 内）', async () => {
    const rt = new TempRuntime()
    const dispose = mdMermaidPlugin(rt.ctx())
    const tool = rt.registeredTools[0]
    await expect(
      tool?.execute({ source: 'flowchart TD\n A-->B', format: 'plantuml' }),
    ).rejects.toSatisfy(
      (e: unknown) =>
        isValidateMermaidError(e) && e.code === 'ERR_INVALID_ARGS',
    )
    dispose()
  })

  it('source 模式路由到 ./validate 裁决：合法源 → {ok, format}（壳零业务逻辑）', async () => {
    const rt = new TempRuntime()
    const dispose = mdMermaidPlugin(rt.ctx())
    const tool = rt.registeredTools[0]
    const verdict = (await tool?.execute({
      source: 'flowchart TD\n  A --> B',
    })) as { ok: boolean; format: string }
    expect(verdict).toMatchObject({ ok: true, format: 'mermaid' })
    dispose()
  })

  it('docRel 模式路由：经注入读取器取文档全文 → ./validate 逐 fence 裁决', async () => {
    const DOC = '# t\n\n```mermaid\nflowchart TD\n  A --> B\n```\n\ntext\n'
    const rt = new TempRuntime()
    let readPath: string | undefined
    const dispose = mdMermaidPlugin(rt.ctx(), {
      readDocFile: (docRel: string) => {
        readPath = docRel
        return DOC
      },
    })
    const tool = rt.registeredTools[0]
    const verdict = (await tool?.execute({ docRel: 'docs/a.md' }, EXEC_WS)) as {
      fences: { line: number; ok: boolean }[]
    }
    expect(readPath).toBe(resolve('Z:\\ws', 'docs/a.md'))
    expect(verdict.fences).toEqual([{ line: 3, format: 'mermaid', ok: true }])
    dispose()
  })

  it('bug: docRel 读取失败（不存在/权限拒绝）→ ERR_IO「cannot read document」附 errno，不断言在性（错误码统一口径：读盘失败 = IO 域，ERR_INVALID_ARGS 保留给参数形状）', async () => {
    const rt = new TempRuntime()
    const dispose = mdMermaidPlugin(rt.ctx())
    const tool = rt.registeredTools[0]
    // 真实 node:fs：文件确实不存在（ENOENT）——文案不得断言「不存在」（权限拒绝同冒 ENOENT，macOS 700 目录现场）
    await expect(
      tool?.execute(
        { docRel: '.forge/docs/probes/__nonexistent-dir__/probe.md' },
        EXEC_WS,
      ),
    ).rejects.toSatisfy(
      (e: unknown) =>
        isValidateMermaidError(e) &&
        e.code === 'ERR_IO' &&
        /cannot read document: \.forge\/docs\/probes\/__nonexistent-dir__\/probe\.md/.test(
          e.message,
        ) &&
        /errno ENOENT/.test(e.message),
    )
    dispose()
  })

  it('bug: 权限拒绝（EACCES，macOS 700 目录现场）→ ERR_IO「cannot read document」而非 ERR_MERMAID_ENGINE', async () => {
    const rt = new TempRuntime()
    const dispose = mdMermaidPlugin(rt.ctx(), {
      readDocFile: () => {
        throw Object.assign(new Error('EACCES: permission denied'), {
          code: 'EACCES',
        }) as NodeJS.ErrnoException
      },
    })
    const tool = rt.registeredTools[0]
    await expect(
      tool?.execute(
        { docRel: '.forge/docs/probes/param-edit-direct-command/probe.md' },
        EXEC_WS,
      ),
    ).rejects.toSatisfy(
      (e: unknown) =>
        isValidateMermaidError(e) &&
        e.code === 'ERR_IO' &&
        /cannot read document: \.forge\/docs\/probes\/param-edit-direct-command\/probe\.md/.test(
          e.message,
        ) &&
        /errno EACCES/.test(e.message),
    )
    dispose()
  })

  it('bug e6787e6e: docRel 路径穿越四面拒绝（../ 段 / 盘符绝对 / UNC / POSIX 绝对）→ ERR_IO，守卫与 convert_document/get_outline 同构单源', async () => {
    const rt = new TempRuntime()
    let readAttempts = 0
    const dispose = mdMermaidPlugin(rt.ctx(), {
      readDocFile: () => {
        readAttempts += 1
        return ''
      },
    })
    const tool = rt.registeredTools[0]
    for (const bad of [
      '../escape.md',
      'C:\\abs.md',
      '\\\\server\\share\\x.md',
      '/etc/passwd',
    ]) {
      await expect(tool?.execute({ docRel: bad }, EXEC_WS)).rejects.toSatisfy(
        (e: unknown) => isValidateMermaidError(e) && e.code === 'ERR_IO',
      )
    }
    // 拒绝先于任何 IO：四面反例零读取消耗
    expect(readAttempts).toBe(0)
    dispose()
  })

  it('bug e6787e6e: session.cwd 缺席 → ERR_IO 拒绝（不猜测根、零读取；convert_document/get_outline 同构）', async () => {
    const rt = new TempRuntime()
    const dispose = mdMermaidPlugin(rt.ctx())
    const tool = rt.registeredTools[0]
    await expect(tool?.execute({ docRel: 'a.md' })).rejects.toSatisfy(
      (e: unknown) =>
        isValidateMermaidError(e) &&
        e.code === 'ERR_IO' &&
        /no session workspace/.test(e.message),
    )
    dispose()
  })

  it('typed error 归一：引擎崩溃（非 typed 错误）→ ERR_MERMAID_ENGINE（不裸抛）', async () => {
    const rt = new TempRuntime()
    const dispose = mdMermaidPlugin(rt.ctx(), {
      readDocFile: () => {
        throw new Error('EIO: disk exploded')
      },
    })
    const tool = rt.registeredTools[0]
    await expect(tool?.execute({ docRel: 'x.md' }, EXEC_WS)).rejects.toSatisfy(
      (e: unknown) =>
        isValidateMermaidError(e) &&
        e.code === 'ERR_MERMAID_ENGINE' &&
        /disk exploded/.test(e.message),
    )
    dispose()
  })
})

describe('AC5 未知键丢弃包装（注册链最外层——三员行为一致）', () => {
  /** session cwd 锚替身（docRel 模式取数位） */
  const EXEC_WS = { agent: { session: { header: { cwd: 'Z:\\ws' } } } } as const

  /** fs 缝替身（get_outline 只读；convert_document 走引擎层，形状/丢弃面之上断言不因未知键被拒） */
  const fakeFs = {
    readFile: (absPath: string) => Buffer.from(`# stub for ${absPath}\n`),
    writeFile: () => {},
    mkdir: () => {},
  }

  /** 素材表：三员的（工厂, 最小合法入参, exec）——键集断言与不拒绝断言共用 */
  const FIXTURES = [
    {
      name: MERMAID_TOOL_NAME,
      factory: () => createValidateMermaidTool(),
      args: { source: 'flowchart TD\n  A --> B', bogus: 'x' },
      exec: undefined,
    },
    {
      name: CONVERT_TOOL_NAME,
      factory: () => createConvertDocumentTool({ fs: fakeFs }),
      args: { docRel: 'a.docx', bogus: 'x' },
      exec: EXEC_WS,
    },
    {
      name: GET_MD_OUTLINE,
      factory: () => createGetOutlineTool({ fs: fakeFs }),
      args: { docRel: 'a.md', bogus: 'x' },
      exec: EXEC_WS,
    },
  ] as const

  it('执行体收到的键集只含 parameters 已声明的键（未知键在丢弃层剔除，factory+withUnknownKeyDrop 与 index.ts 注册同缝）', async () => {
    for (const { name, factory, args, exec } of FIXTURES) {
      const tool = factory()
      let seen: Record<string, unknown> | undefined
      // 内层记录器替换 defineTool 产物 execute（不透传真执行体——只断言丢弃后传入的键集）
      const wrapped = withUnknownKeyDrop({
        ...tool,
        execute: async (a: unknown) => {
          seen = a as Record<string, unknown>
          return {}
        },
      })
      await wrapped.execute({ ...args }, exec as never)
      expect(Object.keys(seen ?? {}), `${name} 执行体键集`).toEqual(
        Object.keys(args).filter((k) => k !== 'bogus'),
      )
    }
  })

  it('含未知键的调用不因未知键被拒：validate_mermaid/get_outline 全程成功，convert_document 走过丢弃与前置校验进引擎层', async () => {
    const rt = new TempRuntime()
    const dispose = mdMermaidPlugin(rt.ctx(), { fs: fakeFs })
    const byName = new Map(rt.registeredTools.map((t) => [t.name, t]))

    const verdict = (await byName
      .get(MERMAID_TOOL_NAME)
      ?.execute({ source: 'flowchart TD\n  A --> B', bogus: 'x' })) as {
      ok: boolean
    }
    expect(verdict.ok).toBe(true)

    const outline = (await byName
      .get(GET_MD_OUTLINE)
      ?.execute({ docRel: 'a.md', bogus: 'x' }, EXEC_WS)) as {
      nodes: unknown[]
    }
    expect(Array.isArray(outline.nodes)).toBe(true)

    // convert_document：fake docx 字节进不了引擎——但拒绝必为引擎/IO 域 typed error，
    // 不得是官方前置校验 ToolArgsError（未知键若被拒即在丢弃层之前爆 ToolArgsError）
    await expect(
      byName
        .get(CONVERT_TOOL_NAME)
        ?.execute({ docRel: 'a.docx', bogus: 'x' }, EXEC_WS),
    ).rejects.toSatisfy((e: unknown) => isConvertDocumentError(e))
    dispose()
  })
})
