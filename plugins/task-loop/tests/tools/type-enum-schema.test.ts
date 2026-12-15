// add_tasks / update_task 入参 schema pin（task-loop-expert-carried-tasks Goal #1——专家指派
// 字段）：type 参数退役（两 schema 零残留）、expert 必填（add_tasks 任务项）与可改（update_task）、
// tiers 词表封闭（delivery-tiers-unification——词表正本 = @dsh-forge/lib-api/delivery-tiers）。
// 校验优先落注册面 schema 层，执行点保留兜底（专家键存在/启用校验）。
import { describe, expect, it } from 'vitest'
import { createAddTasksTool } from '../../host/tools/add-tasks.js'
import { createUpdateTaskTool } from '../../host/tools/update-task.js'
import type { TasksService } from '../../host/domain/tasks/service.js'
import type { TasksVerbDeps } from '../../host/domain/tasks/types.js'
import { DELIVERY_TIERS } from '@dsh-forge/lib-api/delivery-tiers'

const tool = createAddTasksTool({
  tasks: {} as Pick<TasksService, 'batchAddTasks' | 'validateBatchAddTasks'>,
  resolveProjectKey: () => 'p',
})
type ItemPropertySchema = {
  type?: string
  enum?: readonly string[]
  items?: { enum?: readonly string[] }
  description?: string
}
const itemSchema = (
  tool.parameters.properties as Record<
    string,
    {
      items?: {
        type: string
        properties: Record<string, ItemPropertySchema>
        required?: readonly string[]
      }
    }
  >
)['tasks']!.items!
const updateTool = createUpdateTaskTool({
  verbDeps: {} as TasksVerbDeps,
  resolveProjectKey: () => 'p',
})

describe('专家指派字段 schema pin（task-loop-expert-carried-tasks Goal #1）', () => {
  it('add_tasks 任务项 expert 必填（字段在场；requiredness 属方言外收集制校验面——执行点逐项报全，不入 schema required）', () => {
    expect(Object.keys(itemSchema.properties)).toContain('expert')
    expect(itemSchema.properties['expert']!.type).toBe('string')
  })

  it('type 零残留：add_tasks 任务项与 update_task 顶层均无 type 参数', () => {
    expect(Object.keys(itemSchema.properties)).not.toContain('type')
    expect(
      Object.keys(updateTool.parameters.properties as Record<string, object>),
    ).not.toContain('type')
    expect(Object.keys(itemSchema.properties)).not.toContain('block_source')
  })

  it('update_task expert 参数在场（可改，非必填——必填语义只归 add_tasks 建卡）', () => {
    expect(
      Object.keys(updateTool.parameters.properties as Record<string, object>),
    ).toContain('expert')
    expect(updateTool.parameters.required).toEqual(['slug', 'local_id'])
  })

  it('add_tasks 任务项 tiers 词表封闭 = DELIVERY_TIERS 单源（六值全集；defineTool 编译后为同值数组）', () => {
    expect(itemSchema.properties['tiers']!.items!.enum).toEqual([
      ...DELIVERY_TIERS,
    ])
  })

  it('add_tasks schema 顶层恰 slug + tasks 两键且均必填；tasks 至少一项为方言外约束（minItems 降执行点——spec 已裁决）', () => {
    expect(
      Object.keys(tool.parameters.properties as Record<string, object>),
    ).toEqual(['slug', 'tasks'])
    expect(tool.parameters.required).toEqual(['slug', 'tasks'])
    expect(itemSchema.type).toBe('object')
  })

  it('add_tasks 任务项恰 12 键（type → expert 换位终态清单）', () => {
    expect(Object.keys(itemSchema.properties)).toEqual([
      'local_id',
      'title',
      'expert',
      'tiers',
      'brief',
      'acceptance_criteria',
      'priority',
      'complexity',
      'scope',
      'context',
      'depends_on',
      'fix_of',
    ])
  })

  it('退役键零残留：before / estimated_time / breaking / coverage_threshold / source_task_* 不在任务项；block_source 不在顶层（仅 fix_of 内合法）', () => {
    for (const retired of [
      'before',
      'estimated_time',
      'breaking',
      'coverage_threshold',
      'source_task_slug',
      'source_task_local_id',
    ]) {
      expect(Object.keys(itemSchema.properties)).not.toContain(retired)
    }
    expect(
      Object.keys(tool.parameters.properties as Record<string, object>),
    ).not.toContain('block_source')
  })

  it('add_tasks schema 不为 acceptance_criteria 设置 required 或 minItems（宿主前置校验会短路「一次报全」——收集制守卫）', () => {
    const ac = itemSchema.properties['acceptance_criteria']!
    expect('required' in ac).toBe(false)
    expect('minItems' in ac).toBe(false)
    expect(ac.items !== undefined && 'minItems' in ac.items).toBe(false)
  })

  it('嵌套对象节点不设 additionalProperties:false（AGENTS 1.10——scope / fix_of / tasks.items 开放）', () => {
    const raw = JSON.stringify(tool.parameters)
    expect(raw.includes('"additionalProperties":false')).toBe(false)
  })
})
