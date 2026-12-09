// knowledge_browse 方言契约测试（tool-contract-m4 §2——M1 判例：注册面对不合方言的
// schema 静默拒收，工具静默缺席，桩注册面的单测拦不住）：
//   ① parameters 过 assertObjectJsonSchema；
//   ② output.schema 过 assertSupportedJsonSchema（顶层严格 + 嵌套条目对象开放）。
import { describe, expect, it } from 'vitest'
import {
  assertObjectJsonSchema,
  assertSupportedJsonSchema,
} from '@deepseek-ai/dsh-tools'
import { createBrowseTool } from '../../host/tools/browse.js'
import { createProjectResolver } from '../../host/tools/session.js'
import type { KnowledgeService } from '../../host/service/types.js'

const tool = createBrowseTool({
  knowledge: {} as KnowledgeService,
  resolveProjectId: async (cwd) => createProjectResolver([])(cwd),
})

describe('knowledge_browse schema 方言契约', () => {
  it('parameters 过官方 assertObjectJsonSchema', () => {
    expect(() => assertObjectJsonSchema(tool.parameters)).not.toThrow()
  })

  it('output.schema 过官方 assertSupportedJsonSchema', () => {
    expect(() => assertSupportedJsonSchema(tool.output.schema)).not.toThrow()
  })
})
