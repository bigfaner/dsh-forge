// 12 员工具定义官方注册面契约测试（spec「方言契约测试」段——M1 判例：官方 ctx.tools.register
// 用 @deepseek-ai/dsh-tools 的受限 JSON Schema 方言校验 parameters / output.schema，违反即
// 抛错——注册被拒、工具静默缺席，而桩注册面不校验 schema，单测全绿放行。写法照
// plugins/markdown-kit/tests/host/tools/validate-mermaid.schema.test.ts）：官方校验器本体
// （devDependency 精确 pin，任务 9 声明）直检 12 员工具定义：
//   ① parameters 过 assertObjectJsonSchema；
//   ② output.schema 过 assertSupportedJsonSchema；
//   ③ 方言钉：顶层（根及其 oneOf 分支）additionalProperties:false、嵌套 object
//     additionalProperties:true（AGENTS 1.10「顶层严格、嵌套不剥键」——行对象经变量传入时
//     tsc 不查多余键，宿主按 false 会拒）。
// 只做定义面校验（deps 为测试桩，schema 是各工具文件内的静态字面量，创建期不消费 deps）。
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { JsonSchemaNode } from '@deepseek-ai/dsh-tools'
import {
  assertObjectJsonSchema,
  assertSupportedJsonSchema,
} from '@deepseek-ai/dsh-tools'
import type { TasksVerbDeps } from '../../host/domain/tasks/types.js'
import type { TasksService } from '../../host/domain/tasks/service.js'
import type { CheckpointsService } from '../../host/domain/checkpoints/service.js'
import type { TasksListFace } from '../../host/tools/impl-checkpoint.js'
import { createAddTasksTool } from '../../host/tools/add-tasks.js'
import { createDispatchTaskTool } from '../../host/tools/dispatch-task.js'
import {
  createQueryImplCheckpointsTool,
  createRecordImplCheckpointTool,
} from '../../host/tools/impl-checkpoint.js'
import { createListTasksTool } from '../../host/tools/list-tasks.js'
import type {
  TaskToolDefinitionFace,
  TaskToolExecFace,
} from '../../host/tools/faces.js'
import { createQueryTaskTool } from '../../host/tools/query-task.js'
import { createReviewTaskAcTool } from '../../host/tools/review-task-ac.js'
import { createStopTaskLoopTool } from '../../host/tools/stop-task-loop.js'
import { createSubmitTaskTool } from '../../host/tools/submit-task.js'
import { createTaskStatsTool } from '../../host/tools/task-stats.js'
import { createTransitionTaskTool } from '../../host/tools/transition-task.js'
import type { LoopToolDeps } from '../../host/loop/driver-face.js'
import { createUpdateTaskTool } from '../../host/tools/update-task.js'

const resolveProjectKey = (_exec: TaskToolExecFace): string => 'k'

const addTasksStub = {} as Pick<
  TasksService,
  'batchAddTasks' | 'validateBatchAddTasks'
>
const reviewTaskAcStub = {} as Pick<TasksService, 'reviewTaskAc'>
const checkpointTasksStub = {} as TasksListFace &
  Pick<TasksService, 'taskStats' | 'taskSettlements'>
const checkpointsStub = {} as CheckpointsService

/** 12 员工厂 + 最小桩 deps（schema 静态字面量，创建期不消费域服务）。 */
const factories: readonly {
  name: string
  make: () => TaskToolDefinitionFace
}[] = [
  {
    name: 'add_tasks',
    make: () => createAddTasksTool({ tasks: addTasksStub, resolveProjectKey }),
  },
  {
    name: 'submit_task',
    make: () =>
      createSubmitTaskTool({
        verbDeps: {} as TasksVerbDeps,
        resolveProjectKey,
      }),
  },
  {
    name: 'review_task_ac',
    make: () =>
      createReviewTaskAcTool({ tasks: reviewTaskAcStub, resolveProjectKey }),
  },
  {
    name: 'query_task',
    make: () =>
      createQueryTaskTool({ verbDeps: {} as TasksVerbDeps, resolveProjectKey }),
  },
  {
    name: 'update_task',
    make: () =>
      createUpdateTaskTool({
        verbDeps: {} as TasksVerbDeps,
        resolveProjectKey,
      }),
  },
  {
    name: 'list_tasks',
    make: () =>
      createListTasksTool({ verbDeps: {} as TasksVerbDeps, resolveProjectKey }),
  },
  {
    name: 'task_stats',
    make: () =>
      createTaskStatsTool({ verbDeps: {} as TasksVerbDeps, resolveProjectKey }),
  },
  {
    name: 'transition_task',
    make: () =>
      createTransitionTaskTool({
        verbDeps: {} as TasksVerbDeps,
        resolveProjectKey,
        loop: {} as LoopToolDeps,
      }),
  },
  {
    name: 'dispatch_task',
    make: () =>
      createDispatchTaskTool({
        verbDeps: {} as TasksVerbDeps,
        resolveProjectKey,
        loop: {} as LoopToolDeps,
      }),
  },
  {
    name: 'stop_task_loop',
    make: () => createStopTaskLoopTool({ loop: {} as LoopToolDeps }),
  },
  {
    name: 'record_impl_checkpoint',
    make: () =>
      createRecordImplCheckpointTool({
        checkpoints: checkpointsStub,
        tasks: checkpointTasksStub,
        resolveProjectKey,
      }),
  },
  {
    name: 'query_impl_checkpoints',
    make: () =>
      createQueryImplCheckpointsTool({
        checkpoints: checkpointsStub,
        tasks: checkpointTasksStub,
        resolveProjectKey,
      }),
  },
]

/** 方言钉遍历：顶层（根及其 oneOf 分支）additionalProperties 必须 === false；更深层 object 节点必须 === true。 */
function pinDialect(
  schema: JsonSchemaNode | readonly JsonSchemaNode[],
  path: string,
  topLevel = true,
): void {
  if (isNodeOf(schema)) {
    pinNodeDialect(schema, path, topLevel)
    return
  }
  schema.forEach((branch, i) => pinDialect(branch, `${path}[${i}]`, topLevel))
}

const isNodeOf = (
  schema: JsonSchemaNode | readonly JsonSchemaNode[],
): schema is JsonSchemaNode => !Array.isArray(schema)

function pinNodeDialect(
  node: JsonSchemaNode,
  path: string,
  topLevel: boolean,
): void {
  if (node.oneOf !== undefined) {
    node.oneOf.forEach((branch, i) =>
      pinDialect(branch, `${path}.oneOf[${i}]`, topLevel),
    )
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

describe('官方注册面契约：task-loop 12 员工具定义可被 ctx.tools.register 接受', () => {
  for (const { name, make } of factories) {
    describe(name, () => {
      const tool = make()

      it('工具名与厂名一致', () => {
        expect(tool.name).toBe(name)
      })

      it('parameters 过官方 assertObjectJsonSchema', () => {
        expect(() => assertObjectJsonSchema(tool.parameters)).not.toThrow()
      })

      it('output.schema 过官方 assertSupportedJsonSchema', () => {
        expect(() =>
          assertSupportedJsonSchema(tool.output.schema),
        ).not.toThrow()
      })

      it('方言钉：顶层 additionalProperties:false、嵌套 object additionalProperties:true', () => {
        assertSupportedJsonSchema(tool.output.schema)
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

  it('校验器来源 = 本包 devDependency 精确 pin（非传递依赖的偶然可达）', () => {
    const pkg = JSON.parse(
      readFileSync(
        fileURLToPath(new URL('../../package.json', import.meta.url)),
        'utf8',
      ),
    ) as { devDependencies?: Record<string, string> }
    expect(pkg.devDependencies?.['@deepseek-ai/dsh-tools']).toMatch(
      /^\d+\.\d+\.\d+(-rc\.\d+)?$/,
    )
  })
})
