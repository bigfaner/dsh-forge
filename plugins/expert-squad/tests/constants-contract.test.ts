// 跨插件契约常量快照契约测试（code-design §2.2——task-loop 对检锚）：
// import 硬锚包内转发位 ../shared/constants（值真源 = @dsh-forge/lib-api 定义位）。
// 改值即红，双包同提交协定；排除集快照顺序敏感（白名单求交投影顺序即契约）。

import { describe, expect, it } from 'vitest'
import {
  EXCLUDED_EXPERT_TOOL_NAMES,
  EXPERT_BUILTIN_QUERY_TOOLS,
  EXPERTS_SERVICE_KEY,
} from '../shared/constants.js'

describe('跨插件契约常量快照（task-loop 对检锚——改值即红，双包同提交协定）', () => {
  it('EXPERTS_SERVICE_KEY', () => {
    expect(EXPERTS_SERVICE_KEY).toMatchInlineSnapshot(`"experts"`)
  })

  it('EXPERT_BUILTIN_QUERY_TOOLS（顺序敏感——登记时按定义序追加；改值即红，双包同提交协定）', () => {
    expect(EXPERT_BUILTIN_QUERY_TOOLS).toMatchInlineSnapshot(`
      [
        "query_spec",
        "list_specs",
        "query_roadmap",
        "list_roadmaps",
        "query_milestone",
        "list_milestones",
        "query_task",
        "list_tasks",
        "task_stats",
        "query_impl_checkpoints",
        "get_bug",
        "list_bugs",
        "knowledge_search",
        "knowledge_browse",
        "knowledge_read",
      ]
    `)
  })

  it('内置查询集与排除集零交集，且不含任何写面动词', () => {
    for (const name of EXPERT_BUILTIN_QUERY_TOOLS) {
      expect(
        EXCLUDED_EXPERT_TOOL_NAMES,
        `内置查询工具 ${name} 不得在排除集内`,
      ).not.toContain(name)
    }
    for (const write of [
      'write',
      'edit',
      'pwsh',
      'submit_task',
      'update_task',
      'add_tasks',
      'record_bug',
      'resolve_bug',
      'knowledge_write',
      'review_goal',
      'delegate_expert',
    ]) {
      expect(EXPERT_BUILTIN_QUERY_TOOLS).not.toContain(write)
    }
  })

  it('EXCLUDED_EXPERT_TOOL_NAMES（顺序敏感——白名单求交投影顺序即契约）', () => {
    expect(EXCLUDED_EXPERT_TOOL_NAMES).toMatchInlineSnapshot(`
      [
        "list_tools",
        "list_skills",
        "recruit_expert",
        "update_expert",
        "rename_expert",
        "enable_expert",
        "disable_expert",
      ]
    `)
  })

  it('排除集不含取用/委派保留项', () => {
    expect(EXCLUDED_EXPERT_TOOL_NAMES).not.toContain('list_experts')
    expect(EXCLUDED_EXPERT_TOOL_NAMES).not.toContain('delegate_expert')
  })
})
