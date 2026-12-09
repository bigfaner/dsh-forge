// 7 员工具定义官方注册面契约测试（spec tool-contract-m4-knowledge「方言契约测试」段——
// M1 判例：官方 ctx.tools.register 用 @deepseek-ai/dsh-tools 的受限 JSON Schema 方言
// 校验 parameters / output.schema，违反即抛错——注册被拒、工具静默缺席，而桩注册面的
// 单测拦不住。写法照 plugins/project/host/tools/bug-tools.schema.test.ts 与
// plugins/task-loop/tests/contract/tools-schema-dialect.test.ts）：官方校验器本体
// （本包 devDependency 精确 pin）直检 7 员工具定义：
//   ① parameters 过 assertObjectJsonSchema；
//   ② output.schema 过 assertSupportedJsonSchema；
//   ③ 方言钉：顶层（根及其 oneOf 分支）additionalProperties:false、嵌套 object
//     additionalProperties:true（AGENTS 1.10「顶层严格、嵌套不剥键」——行对象经变量
//     传入时 tsc 不查多余键，宿主按 false 会拒）。
// 只做定义面校验（deps 为测试桩，schema 是各工具文件内的静态字面量，创建期不消费 deps）。
import { describe, expect, it } from 'vitest'
import {
  assertObjectJsonSchema,
  assertSupportedJsonSchema,
} from '@deepseek-ai/dsh-tools'
import type { KnowledgeToolDeps } from '../../host/tools/index.js'
import { createProjectResolver } from '../../host/tools/session.js'
import type { KnowledgeService } from '../../host/service/types.js'
import { createBrowseTool } from '../../host/tools/browse.js'
import { createReadTool } from '../../host/tools/read.js'
import { createReadAbstractTool } from '../../host/tools/read-abstract.js'
import { createWriteTool } from '../../host/tools/write.js'
import { createSearchTool } from '../../host/tools/search.js'
import { createSupersedeTool } from '../../host/tools/supersede.js'
import { createReinstateTool } from '../../host/tools/reinstate.js'

/** 最小桩 deps（schema 静态字面量，创建期不消费 knowledge 服务缝） */
const stubDeps: KnowledgeToolDeps = {
  knowledge: {} as KnowledgeService,
  resolveProjectId: async (cwd) => createProjectResolver([])(cwd),
}

/** 7 员工厂 + 注册名（host/index.ts createKnowledgeTools 同一清单） */
const factories: readonly {
  name: string
  make: () => { name: string; parameters: unknown; output: { schema: unknown } }
}[] = [
  { name: 'knowledge_browse', make: () => createBrowseTool(stubDeps) },
  { name: 'knowledge_read', make: () => createReadTool(stubDeps) },
  {
    name: 'knowledge_read_abstract',
    make: () => createReadAbstractTool(stubDeps),
  },
  { name: 'knowledge_write', make: () => createWriteTool(stubDeps) },
  { name: 'knowledge_search', make: () => createSearchTool(stubDeps) },
  { name: 'knowledge_supersede', make: () => createSupersedeTool(stubDeps) },
  { name: 'knowledge_reinstate', make: () => createReinstateTool(stubDeps) },
]

/** 方言钉遍历：顶层（根及其 oneOf 分支）additionalProperties 必须 === false；更深层 object 节点必须 === true。 */
function pinDialect(schema: unknown, path: string, topLevel = true): void {
  if (Array.isArray(schema)) {
    schema.forEach((branch, i) => pinDialect(branch, `${path}[${i}]`, topLevel))
    return
  }
  const node = schema as {
    type?: string
    additionalProperties?: unknown
    properties?: Record<string, unknown>
    items?: unknown
    oneOf?: unknown[]
  }
  if (node.oneOf !== undefined) {
    node.oneOf.forEach((branch, i) =>
      pinDialect(branch, `${path}.oneOf[${i}]`, topLevel),
    )
    return
  }
  if (node.type === 'array') {
    if (node.items !== undefined) pinDialect(node.items, `${path}.items`, false)
    return
  }
  if (node.type !== 'object') return
  expect(
    node.additionalProperties,
    `${path} ${topLevel ? '顶层' : '嵌套'}必须 additionalProperties:${topLevel ? 'false' : 'true'}`,
  ).toBe(topLevel ? false : true)
  for (const [key, child] of Object.entries(node.properties ?? {}))
    pinDialect(child, `${path}.properties.${key}`, false)
  if (node.items !== undefined) pinDialect(node.items, `${path}.items`, false)
}

describe('官方注册面契约：knowledge 7 员工具定义可被 ctx.tools.register 接受', () => {
  for (const { name, make } of factories) {
    describe(name, () => {
      const tool = make()

      it('工具名与厂名一致', () => {
        expect(tool.name).toBe(name)
      })

      it('parameters 过官方 assertObjectJsonSchema', () => {
        expect(() =>
          assertObjectJsonSchema(tool.parameters as never),
        ).not.toThrow()
      })

      it('output.schema 过官方 assertSupportedJsonSchema', () => {
        expect(() =>
          assertSupportedJsonSchema(tool.output.schema as never),
        ).not.toThrow()
      })

      it('方言钉：顶层 additionalProperties:false、嵌套 object additionalProperties:true', () => {
        assertSupportedJsonSchema(tool.output.schema as never)
        pinDialect(tool.output.schema, '$')
      })
    })
  }

  it('判例钉：type 数组与非布尔 additionalProperties 确为官方校验器所拒（防判例失效后测试空转）', () => {
    expect(() =>
      assertSupportedJsonSchema({
        type: 'object',
        additionalProperties: false,
        properties: { a: { type: ['string', 'null'] } },
      }),
    ).toThrow(/single type string/)
    expect(() =>
      assertSupportedJsonSchema({
        type: 'object',
        additionalProperties: false,
        properties: {
          a: { type: 'object', additionalProperties: { type: 'string' } },
        },
      }),
    ).toThrow(/additionalProperties must be a boolean/)
  })
})
