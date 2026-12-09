// knowledge_write 方言契约测试（tool-contract-m4 §2——M1 判例：注册面对不合方言的
// schema 静默拒收，工具静默缺席，桩注册面的单测拦不住）：
//   ① parameters 过 assertObjectJsonSchema（三问平铺点号键入方言）；
//   ② output.schema 过 assertSupportedJsonSchema（顶层严格 + 嵌套归并建议对象开放）。
import { describe, expect, it } from 'vitest'
import {
  assertObjectJsonSchema,
  assertSupportedJsonSchema,
} from '@deepseek-ai/dsh-tools'
import type { KnowledgeService } from '../../host/service/types.js'
import { createWriteTool } from '../../host/tools/write.js'
import { createProjectResolver } from '../../host/tools/session.js'

const tool = createWriteTool({
  knowledge: {} as KnowledgeService,
  resolveProjectId: async (cwd) => createProjectResolver([])(cwd),
})

describe('knowledge_write schema 方言契约', () => {
  it('parameters 过官方 assertObjectJsonSchema', () => {
    expect(() => assertObjectJsonSchema(tool.parameters)).not.toThrow()
  })

  it('output.schema 过官方 assertSupportedJsonSchema', () => {
    expect(() => assertSupportedJsonSchema(tool.output.schema)).not.toThrow()
  })
})
