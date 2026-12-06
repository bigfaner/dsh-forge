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
          register: (d: Parameters<ToolRegisterFace['register']>[0]) => {
            registeredTools.push(d as ToolDefinition)
            return () => {}
          },
        },
      }
    },
  }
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
        // exec 桩：一次断言转到官方 execute 的第二参类型（零 as any）
        const EXEC = {
          agent: { session: { id: 's-1', header: { cwd: wsDir } } },
        } as unknown as Parameters<ToolDefinition['execute']>[1]

        // 三员逐员最小入参（每员都注入未知键——不抛 = 含未知键的调用不被拒绝）
        const calls: { name: string; args: Record<string, unknown> }[] = [
          { name: 'validate_mermaid', args: { source: 'graph TD\n  A --> B' } },
          { name: 'get_outline', args: { docRel: 'doc.md' } },
          { name: 'convert_document', args: { docRel: 'samples/report.docx' } },
        ]
        const values: Record<string, unknown> = {}
        for (const { name, args } of calls) {
          const value = await toolOf(name).execute(
            { ...args, [ROGUE]: true },
            EXEC,
          ) // 不抛 = 含未知键的调用不被拒绝
          expect(value, name).toBeDefined()
          values[name] = value
          // 返回值过各自 output.schema 的官方校验（@deepseek-ai/dsh-tools）
          const violations = validateJsonSchemaValue(
            toolOf(name).output.schema as never,
            value,
          )
          expect({ tool: name, violations }).toEqual({
            tool: name,
            violations: [],
          })
        }

        // 返回值语义抽查（官方校验之外的值面锚——非弱断言）：
        const mermaid = values.validate_mermaid as {
          ok: boolean
          format: string
        }
        expect(mermaid.ok).toBe(true)
        const outline = values.get_outline as {
          nodes: {
            title: string
            level: number
            children: { title: string }[]
          }[]
        }
        expect(outline.nodes).toHaveLength(1)
        expect(outline.nodes[0]!.title).toBe('Alpha heading')
        expect(outline.nodes[0]!.children.map((c) => c.title)).toEqual([
          'Beta subheading',
        ])
        const convert = values.convert_document as {
          ok: boolean
          outRel: string
          engine: string
          extractedImages: number
        }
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
