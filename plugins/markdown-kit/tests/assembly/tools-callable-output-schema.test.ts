// 装配三员可调用 + 返回值过各自 output.schema 官方校验（spec tool-contract-m4-markdown-kit）：
// ① 三员（validate_mermaid / convert_document / get_outline）经 host/index.ts 的注册缝
//    （markdown-kit 插件 apply → ctx.tools.register）逐员调用，返回值通过各自 output.schema
//    的官方校验（@deepseek-ai/dsh-tools validateJsonSchemaValue）；
// ② 含未知键的入参调用不被拒绝（不抛）——注册缝统一套 withUnknownKeyDrop（host/tools/register.ts）
//    丢弃包装，丢弃层即注册链最外层。
// 写法照 plugins/knowledge/tests/assembly/tools-callable-output-schema.test.ts（M4 判例同构）；
// 夹具：轻量捕获式假宿主（knowledge 同款窄面——本插件只消费 tools.register + 可选 emit），
// 被测数据用真文件系统临时工作区（convert/get_outline 走缺省 node:fs——装配不注入替身），
// docx 样本经进程内纯函数 buildDocx 构造（convert-document.test.ts 同源 fixtures）。
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import mdMermaidPlugin from '../../host/index.js'
import {
  validateJsonSchemaValue,
  type ToolDefinition,
} from '@deepseek-ai/dsh-tools'
import type {
  MermaidPluginContextFace,
  ToolRegisterFace,
} from '../../host/faces.js'
import { buildDocx } from '../host/convert/fixtures.js'
import { execWithCwd } from '../host/exec-stub.js'

const ROGUE = '__rogue_unknown_key__'

/** 轻量捕获式假宿主（knowledge 装配测试同款窄面——本插件只消费 tools 注册 + 可选 emit） */
function makeRuntime(): {
  registeredTools: ToolDefinition[]
  ctx(): MermaidPluginContextFace
} {
  const registeredTools: ToolDefinition[] = []
  return {
    registeredTools,
    ctx() {
      return {
        tools: {
          register: (d) => {
            registeredTools.push(d)
            return () => {}
          },
        } satisfies ToolRegisterFace,
      }
    },
  }
}

function expectSchemaValid<V>(name: string, tool: ToolDefinition, value: V) {
  expect({
    tool: name,
    violations: validateJsonSchemaValue(tool.output.schema, value),
  }).toEqual({
    tool: name,
    violations: [],
  })
}

describe('装配三员逐员可调用 + 返回值过各自 output.schema 官方校验（host/index.ts 注册缝）', () => {
  it('三员含未知键调用成功（不抛）且返回值过 validateJsonSchemaValue 零违规', async () => {
    const rt = makeRuntime()
    const wsDir = mkdtempSync(join(tmpdir(), 'dsh-forge-mdk-assembly-'))
    try {
      // 真文件系统供数（缺省 node:fs 装配——零替身注入）：markdown 文档 + 最小合法 docx
      mkdirSync(join(wsDir, 'samples'), { recursive: true })
      writeFileSync(
        join(wsDir, 'doc.md'),
        '# Alpha heading\n\nbody\n\n## Beta subheading\n\nmore\n',
        'utf8',
      )
      writeFileSync(join(wsDir, 'samples', 'report.docx'), buildDocx())

      const dispose = mdMermaidPlugin(rt.ctx(), {})
      try {
        // 注册缝形态锚：三员齐注册
        expect(rt.registeredTools.map((t) => t.name).sort()).toEqual([
          'convert_document',
          'get_outline',
          'validate_mermaid',
        ])
        const toolOf = (name: string): ToolDefinition => {
          const t = rt.registeredTools.find((x) => x.name === name)
          expect(t, name).toBeDefined()
          return t!
        }
        // exec 桩：官方 ToolRunContext 替身（真形状子集断言，见 exec-stub）
        const EXEC = execWithCwd(wsDir)

        // validate_mermaid：最小入参 + 未知键（不抛 = 含未知键的调用不被拒绝）
        const mermaid = (await toolOf('validate_mermaid').execute(
          { source: 'graph TD\n  A --> B', [ROGUE]: true },
          EXEC,
        )) as { ok: boolean; format: string }
        expectSchemaValid(
          'validate_mermaid',
          toolOf('validate_mermaid'),
          mermaid,
        )
        expect(mermaid.ok).toBe(true)

        // get_outline：同上，返回值语义抽查（官方校验之外的值面锚——非弱断言）
        const outline = (await toolOf('get_outline').execute(
          { docRel: 'doc.md', [ROGUE]: true },
          EXEC,
        )) as {
          nodes: {
            title: string
            level: number
            children: { title: string }[]
          }[]
        }
        expectSchemaValid('get_outline', toolOf('get_outline'), outline)
        expect(outline.nodes).toHaveLength(1)
        expect(outline.nodes[0]!.title).toBe('Alpha heading')
        expect(outline.nodes[0]!.children.map((c) => c.title)).toEqual([
          'Beta subheading',
        ])

        // convert_document：同上
        const convert = (await toolOf('convert_document').execute(
          { docRel: 'samples/report.docx', [ROGUE]: true },
          EXEC,
        )) as {
          ok: boolean
          outRel: string
          engine: string
          extractedImages: number
        }
        expectSchemaValid(
          'convert_document',
          toolOf('convert_document'),
          convert,
        )
        expect(convert).toMatchObject({
          ok: true,
          outRel: 'samples/report.md',
          engine: 'docx',
          extractedImages: 1,
        })
      } finally {
        dispose()
      }
    } finally {
      rmSync(wsDir, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 50,
      })
    }
  })
})
