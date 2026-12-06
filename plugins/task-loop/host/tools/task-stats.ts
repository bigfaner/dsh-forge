// taskStats tool（plugin-task-loop 1.11——packages/plugin-forge/src/tools/task-stats.ts
// 直迁 + slug 化改造：旧 source_kind/source_slug 成对 → 单参 slug（可选作用域，缺席 = 全库）。
// 定位 = 域动词薄封装：taskStats（list.ts，GUI chips 同源同口径），本文件只做入参收窄 +
// total/byStatus/unmetPending/gatedPending 读数渲染。
// 定义机械（AGENTS §1.10）：经官方 @deepseek-ai/dsh-tools 的 defineTool 定义——入参由
// parameters 作者方言推导，返回值由 output.schema（ValueSchemaSpec 方言）推导；成功支
// 顶层 additionalProperties:false，失败支经 lib-api tool-failure-spec 单源包裹。
// 2.4（task-loop-status-off-system-prompt）：输出增加循环清单字段 loops（挂起与等待处理的
// 循环，各带容器名 slug、相位 phase、指引全文 guidance）——指引经 2.1 共用渲染入口
// renderLoopGuidance 单点产出（场景体单源，本文件零场景体模板符号——injection-contract pin）；
// 登记册与编排链读缝经工厂依赖注入、每次调用现查（AGENTS 1.6 不缓存；不做模块级单例——
// bug 88e9b0d3 owner 会话锚教训）；查询只读——登记册零写点。入参与既有输出字段不变。
import {
  defineTool,
  type InferArgs,
  type InferValue,
} from '@deepseek-ai/dsh-tools'
import {
  callToolFace,
  formatFailure,
  isForgeToolFailure,
} from '@dsh-forge/lib-api/tools/format'
import { withFailureVariantSpec } from '@dsh-forge/lib-api/tools/tool-failure-spec'
import { taskStats, type TaskStats } from '../domain/tasks/list.js'
import type { TasksVerbDeps } from '../domain/tasks/types.js'
import { renderLoopGuidance, type ChainHint } from '../loop/injection.js'
import type { LoopAwaitingRegistry } from '../loop/registry.js'
import type { ForgeDiagEmitFace } from '../faces.js'
import type { TaskToolDefinitionFace, TaskToolExecFace } from './faces.js'

const TOOL = 'task_stats'

/** 输出 schema（作者方言——defineTool 唯一真源；顶层严格，嵌套行对象开放） */
const TASK_STATS_OUTPUT_SPEC = withFailureVariantSpec({
  type: 'object',
  additionalProperties: false,
  properties: {
    total: {
      type: 'integer',
      required: true,
      description:
        'Total task count under the scope (whole pool when no slug given).',
    },
    byStatus: {
      type: 'object',
      additionalProperties: true,
      required: true,
      description:
        'Per-status distribution across the eight task statuses (zero counts included).',
    },
    unmetPending: {
      type: 'integer',
      required: true,
      description:
        'Pending tasks whose prerequisites are not all completed/skipped.',
    },
    gatedPending: {
      type: 'integer',
      required: true,
      description:
        'Pending tasks held by the container implementation-chain phase gate.',
    },
    loops: {
      type: 'array',
      required: true,
      description:
        'Suspended and awaiting-handling loops (read-only snapshot; empty when none). Read-only query — the loop registries are not modified.',
      items: {
        type: 'object',
        additionalProperties: true,
        properties: {
          slug: {
            type: 'string',
            required: true,
            description: 'Container slug.',
          },
          phase: {
            type: 'string',
            enum: ['suspended', 'awaiting'],
            required: true,
            description: 'Loop phase.',
          },
          guidance: {
            type: 'string',
            required: true,
            description:
              'Full status guidance for the phase (shared render entry; fallback text when rendering failed).',
          },
        },
      },
    },
  },
} as const)

type TaskStatsToolValue = InferValue<typeof TASK_STATS_OUTPUT_SPEC>

/** 入参 schema（作者方言——提取常量供 InferArgs 推导执行体入参类型，值与内联字面量逐字相同） */
const TASK_STATS_PARAMETERS = {
  slug: {
    type: 'string',
    description:
      'Optional container scope (feature directory name or proposal slug); omitted = whole project.',
  },
} as const

type TaskStatsArgs = InferArgs<typeof TASK_STATS_PARAMETERS>

/** 循环清单行（挂起 / 等待处理各一行——指引经共用渲染入口单点产出） */
type LoopRow = {
  readonly slug: string
  readonly phase: 'suspended' | 'awaiting'
  readonly guidance: string
}

/** 循环清单现查（每次调用求值，不缓存——登记册读缝与编排链读缝均调用期求值）。
 *  活循环册只取挂起态（running 不列——用户停止的循环零登记自然缺席）；等待处理册全量。
 *  渲染抛错由共用入口兜底（兜底文本 + warn 告警，与通知径同款）。 */
function loopRowsOf(deps: TaskStatsToolDeps): LoopRow[] {
  const registry = deps.registry
  if (registry === undefined) return []
  const chainHintExtrasOf = (
    slug: string,
  ): { readonly chainHint?: ChainHint } | undefined => {
    const chainHint = deps.chainHintOf?.(slug)
    return chainHint !== undefined ? { chainHint } : undefined
  }
  const rowOf = (
    record: { source: { slug: string } },
    phase: 'suspended' | 'awaiting',
  ): LoopRow => ({
    slug: record.source.slug,
    phase,
    guidance: renderLoopGuidance(
      record as Parameters<typeof renderLoopGuidance>[0],
      phase,
      chainHintExtrasOf(record.source.slug),
      deps.diag,
    ),
  })
  const rows: LoopRow[] = []
  for (const record of registry.all()) {
    if (record.suspended !== undefined) rows.push(rowOf(record, 'suspended'))
  }
  for (const record of registry.awaitingAll())
    rows.push(rowOf(record, 'awaiting'))
  return rows
}

/** TaskStats + loops → 模型可见文本（✓ 首行 + total/八态/unmetPending/gatedPending 键值行照旧 + 循环清单块） */
function renderStatsResult(
  _args: unknown,
  value: TaskStatsToolValue,
): readonly { readonly type: 'text'; readonly text: string }[] {
  if (isForgeToolFailure(value)) return [...formatFailure(value)]
  const v = value as TaskStats & { readonly loops?: readonly LoopRow[] }
  const byStatus = Object.entries(v.byStatus)
    .map(([status, count]) => `${status} ${count}`)
    .join(', ')
  const loops = v.loops ?? []
  const lines = [
    `✓ ${v.total} task(s) in scope`,
    `- total: ${v.total}`,
    `- byStatus: ${byStatus}`,
    `- unmetPending: ${v.unmetPending}`,
    `- gatedPending: ${v.gatedPending}`,
    `- loops: ${loops.length === 0 ? '(none)' : String(loops.length)}`,
  ]
  for (const loop of loops) {
    lines.push(`--- loop ${loop.slug} (${loop.phase}) ---`, loop.guidance)
  }
  return [
    {
      type: 'text',
      text: lines.join('\n'),
    },
  ]
}

/** task_stats 工厂 deps（循环清单读缝——登记册/编排链提示/诊断发射缝，缺席 = 恒空零行为变化） */
export interface TaskStatsToolDeps {
  readonly verbDeps: TasksVerbDeps
  readonly resolveProjectKey: (exec: TaskToolExecFace) => string
  /**
   * 循环登记册读缝（双册单例——装配闭包注入，与 driver/工具壳共消费同一实例；每次调用
   * 现查 all()/awaitingAll()，不做模块级单例。缺席 = loops 恒空数组。
   */
  readonly registry?: LoopAwaitingRegistry
  /**
   * 编排链提示读缝（forge-schedule-command §8——与通知径/dispatch_task 径同参：调用期
   * 现查投影传入，awaiting S4 指引经共用渲染入口 extras 消费；缺席 = 零追加）。
   */
  readonly chainHintOf?: (contextSlug: string) => ChainHint | undefined
  /** 诊断发射缝（指引渲染抛错的兜底 warn 告警——缺席 = 静默兜底，循环行为不变） */
  readonly diag?: ForgeDiagEmitFace
}

/** tool 定义工厂（deps 注入 verbDeps——域读动词薄封装；registry/chainHintOf/diag——循环
 *  清单读缝，登记册缺席 = loops 恒空，行为零变化） */
export function createTaskStatsTool(
  deps: TaskStatsToolDeps,
): TaskToolDefinitionFace {
  return defineTool({
    name: TOOL,
    description:
      'Read task-pool statistics: total count, distribution across the eight task statuses, and unmetPending (pending tasks whose prerequisites are not yet completed/skipped). Optionally scope to one container via slug; omitted = whole project. Also lists suspended and awaiting-handling loops with their full status guidance (read-only — no loop state is changed). Same data source as the GUI status chips.',
    parameters: TASK_STATS_PARAMETERS,
    output: {
      schema: TASK_STATS_OUTPUT_SPEC,
      render(_args, value) {
        return [...renderStatsResult(_args, value)]
      },
    },
    async execute(
      args: TaskStatsArgs,
      exec: TaskToolExecFace,
    ): Promise<TaskStatsToolValue> {
      return (await callToolFace(async () => {
        // 空串视为缺省（方言外语义——schema 只保证在场径的 string 类型）
        const slug = args.slug === '' ? undefined : args.slug
        const stats = await taskStats(deps.verbDeps, {
          projectKey: deps.resolveProjectKey(exec),
          ...(slug !== undefined ? { slug } : {}),
        })
        // 循环清单现查（与域读数同一调用时点——登记册零写点，查询只读）
        return { ...stats, loops: loopRowsOf(deps) }
      })) as TaskStatsToolValue
    },
  })
}
