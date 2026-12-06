// add_tasks 合并工具（task-tools-card-query Goal #1——add_task 与 batch_add_tasks 退役合并）：
// slug + tasks[]（1 到 n 项），n=1 与 n≥1 走同一实现——dry-run 收集制全量校验（域逻辑单一
// 事实源在 domain/tasks/add.ts collectItemErrors，含 tiers / 链深 / fix_of 形制）+ 整批
// 单事务两遍式落库。本文件只做 agent 面 snake_case 入参解析（context[] KEY=VALUE 解析与
// 重复键拒绝 + fix_of{slug, local_id, block_source?} → 域层 sourceTask/blockSource，缺省
// true）+ 错误信封投影（fixHint → fix_hint、附 local_id）+ 模型可见渲染。
// 定义机械（AGENTS §1.10）：经官方 @deepseek-ai/dsh-tools 的 defineTool 定义——入参由
// parameters 作者方言推导，返回值由 output.schema（ValueSchemaSpec 方言）推导；成功支
// 顶层 additionalProperties:false，嵌套行对象 additionalProperties:true（tasks/items、
// scope、fix_of 逐节点显式开放），失败支经 lib-api tool-failure-spec 单源包裹。方言外的
// minItems 不入 schema（作者方言无此键）——tasks 至少 1 项留在执行点拒（AC）。入参根
// 开放（作者方言隐式）：未知键由注册缝丢弃层过滤（spec 裁决），执行体不消费。
import {
  defineTool,
  type InferArgs,
  type InferValue,
} from '@deepseek-ai/dsh-tools'
import {
  formatFailure,
  isForgeToolFailure,
} from '@dsh-forge/lib-api/tools/format'
import { withFailureVariantSpec } from '@dsh-forge/lib-api/tools/tool-failure-spec'
import {
  BatchInvalidError,
  ContainerSlugInvalidError,
  TiersOutsideSpecError,
  emitDiagOrFallback,
} from '../domain/tasks/errors.js'
import type { BatchAddTaskItem, BatchItemError } from '../domain/tasks/add.js'
import type { TasksService } from '../domain/tasks/service.js'
import { DELIVERY_TIERS } from '@dsh-forge/lib-api/delivery-tiers'
import {
  emitSpecTiersQuery,
  type PluginEventEmit,
} from '@dsh-forge/lib-api/plugin-events'
import type {
  ExpertsServiceFace,
  ForgeDiagEmitFace,
  ToolExecFace,
} from '../faces.js'
import {
  appendSpecHandoffEvent,
  type HandoffSessionFace,
} from '../progress/index.js'
import { sessionContextOf } from './session.js'
import { type TaskToolDefinitionFace, type TaskToolExecFace } from './faces.js'

/** 专家键形制（与专家档案键校验同源——spec「专家键格式」） */
export const EXPERT_KEY_PATTERN = /^[a-z][a-z0-9-]*$/

/** spec 插件 forgeSpecs 服务窄面（机械段一开工缝——跨插件 ctx 服务键消费，零 import
 *  spec 插件实现；先例 EXPERTS_SERVICE_KEY 同型）。face 方法缺席/劣形 = 未接缝。 */
/** 开工流转结果（spec 状态 before/after——交接事件写入判据） */
export interface SpecStartTransition {
  readonly from: string
  readonly to: string
}

export interface SpecStartFace {
  /**
   * 机械段一开工：确实流转 → { from, to }；现值已 in_progress → null（已开工）；
   * 非 spec 容器 / 非法现值 → 抛错（spec 域 typed 拒绝）。旧版 spec 插件无返回值。
   */
  startSpec(i: {
    cwd: string
    slug: string
    sessionId?: string
  }): SpecStartTransition | null
  /** Goal 推进写动词（bug 41632974——读动词零写点后，建卡/结算径为写侧触发点）；旧版 spec 插件缺席 */
  advanceGoals?(i: {
    cwd: string
    slug: string
    sessionId?: string
  }): Promise<unknown>
}

/**
 * 写侧触发 Goal 推进（bug 41632974：query_spec 不再携带写点）——建卡成功 / 任务 success 结算后
 * 经 forgeSpecs 服务键调用，与 tryStartSpecVia 同桥同 fail-soft 语义：服务缺席、方法缺席
 * （旧版 spec 插件）、抛错、非 spec 容器一律不抛、不阻断主流程，diag 留痕。
 */
export async function tryAdvanceSpecGoalsVia(
  deps: {
    readonly specStartOf?: () => SpecStartFace | undefined
    readonly diag?: ForgeDiagEmitFace
  },
  input: {
    cwd: string
    slug: string
    projectId?: string
    sessionId?: string
    trigger: string
  },
): Promise<void> {
  let face: SpecStartFace | undefined
  try {
    face = deps.specStartOf?.()
  } catch {
    face = undefined // 现查通道异常 = 缺席
  }
  const advance = face?.advanceGoals
  if (typeof advance !== 'function') return
  try {
    await advance.call(face, {
      cwd: input.cwd,
      slug: input.slug,
      ...(input.sessionId !== undefined ? { sessionId: input.sessionId } : {}),
    })
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause)
    deps.diag?.({
      level: 'warn',
      event: 'task-spec-goal-advance',
      message: `Goal 推进触发失败（fail-soft 不阻断主流程；触发=${input.trigger}）：slug=${input.slug} ${message}`,
      ...(input.projectId !== undefined ? { projectId: input.projectId } : {}),
      ...(input.sessionId !== undefined ? { sessionId: input.sessionId } : {}),
    })
  }
}

/**
 * 建卡成功后的 spec 机械段一触发（bug ec682458——approved spec 首批挂链任务建卡即开工）：
 * spec 服务在场性每消费点调用期现查（AGENTS 1.6 不缓存）；缺席/抛错/非 spec 容器 slug
 * （ERR_SPEC_NOT_FOUND 同族）一律 fail-soft——不抛、不阻断建卡，diag 按级留痕。
 * 返回值 = 开工结果透传（确实流转才非 null）——交接事件的写入判据。
 */
export function tryStartSpecVia(
  deps: {
    readonly specStartOf?: () => SpecStartFace | undefined
    readonly diag?: ForgeDiagEmitFace
  },
  input: { cwd: string; slug: string; projectId?: string; sessionId?: string },
): SpecStartTransition | null {
  let face: SpecStartFace | undefined
  try {
    face = deps.specStartOf?.()
  } catch {
    face = undefined // 现查通道异常 = 缺席
  }
  if (face === undefined || typeof face.startSpec !== 'function') {
    deps.diag?.({
      level: 'info',
      event: 'task-spec-start',
      message: `spec 服务缺席——spec 机械段一跳过（fail-soft 不阻建卡）：slug=${input.slug}`,
      ...(input.projectId !== undefined ? { projectId: input.projectId } : {}),
      ...(input.sessionId !== undefined ? { sessionId: input.sessionId } : {}),
    })
    return null
  }
  try {
    return face.startSpec({
      cwd: input.cwd,
      slug: input.slug,
      ...(input.sessionId !== undefined ? { sessionId: input.sessionId } : {}),
    })
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause)
    deps.diag?.({
      level: 'warn',
      event: 'task-spec-start',
      message: `spec 机械段一触发失败（fail-soft 不阻建卡）：slug=${input.slug} ${message}`,
      ...(input.projectId !== undefined ? { projectId: input.projectId } : {}),
      ...(input.sessionId !== undefined ? { sessionId: input.sessionId } : {}),
    })
    return null
  }
}

/** expert 值校验（工具层单点——add_tasks/update_task 共用；专家服务缺席只校验键格式，
 *  在场时 get 不存在/禁用抛错即拒，错误文本列出当前可用专家键——AGENTS 1.6 现查不缓存） */
export function expertFieldError(
  value: unknown,
  experts: ExpertsServiceFace | undefined,
): { code: string; message: string; fixHint: string } | undefined {
  if (
    typeof value !== 'string' ||
    value.trim() === '' ||
    !EXPERT_KEY_PATTERN.test(value)
  ) {
    return {
      code: 'ERR_EXPERT_INVALID',
      message: `expert 形制非法（${typeof value}）——须为专家键`,
      fixHint:
        'expert 必填，形制 ^[a-z][a-z0-9-]*$（可用专家键经 list_experts 工具列出）',
    }
  }
  if (experts === undefined) return undefined // 专家服务缺席——只校验键格式
  try {
    experts.get(value)
  } catch {
    const available = experts
      .list?.({ includeDisabled: false })
      .map((e) => e.name)
      .join(', ')
    return {
      code: 'ERR_EXPERT_UNAVAILABLE',
      message: `expert '${value}' 不存在或已禁用${available !== undefined && available !== '' ? `——当前可用专家键：${available}` : ''}`,
      fixHint:
        'expert 须指向存在且启用的专家键——可用专家键经 list_experts 工具列出后自查',
    }
  }
  return undefined
}

/** ADD_TASKS_DESCRIPTION（工具 description 全文——校验规则清单，与自查清单一一对应） */
export const ADD_TASKS_DESCRIPTION = `Add tasks to a container (slug = the container itself) — one call carries the whole batch, a single item is a batch of one.
Every rule below is checked BEFORE any write; ALL violations are returned together
(each item: index + local_id + field + code + fix_hint), and nothing is written until the whole batch passes.
Rules — check each task item against this list:
1. local_id: required, unique within this batch (duplicates reject the whole batch). Items carrying fix_of must follow the fix/disc naming form (see the fix_of parameter note).
2. title: required non-empty. expert: required — the assigned expert key (form ^[a-z][a-z0-9-]*$); when the experts service is present the key must exist and be enabled (violations list the currently available expert keys); when absent only the key form is checked.
3. tiers: required non-empty; declare the delivery tiers of the deliverable (values from the tiers enum — ui, public-api, internal-api, function, chore, docs); multiple tiers take the strictest interpretation. Settlement tier: cards with ui or public-api settle with real-machine evidence or an e2e debt; internal-api settles with an in-process integration test; function/chore/docs-only cards set no runtime-evidence gate.
4. brief: optional but recommended — it becomes the task brief body shown to the worker (spec-less tasks have no other definition source); estimates, breaking-change markers and coverage expectations belong here as plain text.
5. scope: optional; files this task will create/modify/delete, each a path relative to the project root (e.g. "plugins/task-loop/host/index.ts"); keys optional, unknown keys / absolute paths / the same path appearing in more than one list are all errors.
6. context: optional KEY=VALUE entries; keys unique, values text (e.g. SOURCE_FILES=..., SKIP_EVAL_GATE=1).
7. acceptance_criteria: required non-empty — every item needs at least one criterion and no blank entries; when decomposing from a spec AC list, carry each AC's criterion text VERBATIM (word-for-word) — downstream projection matches settlements by this exact text.
8. depends_on: prerequisite local ids, declared wholesale; may reference batch members (resolved in-batch) or existing tasks in the same slug; dangling or cyclic references reject the whole batch. To make an existing task wait on a new one, create the new task with depends_on, then adjust the successor via update_task (two steps; if the second is rejected the new task already exists — the error explains why). Same name, different shape: add_tasks declares depends_on wholesale as a set of prerequisite ids, update_task adjusts it incrementally with add/remove.
9. fix chain: fix_of pairs slug + local_id with an existing task in this same container; block_source defaults true — its conditions are stated in the fix_of parameter note only. Fix-chain depth is capped along the relation column; exceeding it rejects the item.
On success you get one result per item (added / reused with summary counts).`

/** 错误信封单项（agent 面 snake_case：域层 fixHint → fix_hint；附该项 local_id） */
export interface BatchToolItemError {
  readonly index: number
  readonly local_id?: string
  readonly field: string
  readonly code: string
  readonly message: string
  readonly fix_hint: string
}

/** 工具执行结果信封（校验失败 ok=false 逐条 errors 零落库；成功 ok=true 逐条 results + 汇总） */
export interface AddTasksToolResult {
  readonly ok: boolean
  readonly slug: string
  readonly results?: readonly {
    readonly localId: string
    readonly status: 'added' | 'reused'
    readonly taskId: string
    readonly slug: string
  }[]
  readonly summary?: { readonly added: number; readonly reused: number }
  readonly errors?: readonly BatchToolItemError[]
}

/** 单条任务项（agent 面 snake_case——context[] = KEY=VALUE 字符串数组；type 已退役） */
interface AddTaskItemArgs {
  local_id?: unknown
  title?: unknown
  expert?: unknown
  tiers?: unknown
  brief?: unknown
  acceptance_criteria?: unknown
  priority?: unknown
  complexity?: unknown
  scope?: unknown
  context?: unknown
  depends_on?: unknown
  fix_of?: unknown
}

/** 工具层解析单项错误（context KEY=VALUE 形制/重复键——收集制并入信封） */
function contextParseErrors(
  index: number,
  entries: readonly unknown[],
): BatchToolItemError[] {
  const errors: BatchToolItemError[] = []
  const seen = new Map<string, number>()
  entries.forEach((entry, i) => {
    if (typeof entry !== 'string' || !entry.includes('=')) {
      errors.push({
        index,
        field: 'context',
        code: 'ERR_CONTEXT_INVALID',
        message: `context[${i}] 非法 KEY=VALUE 项：'${String(entry)}'`,
        fix_hint:
          'context 每项 = KEY=VALUE 字符串（如 SKIP_EVAL_GATE=1），键非空、值字符串',
      })
      return
    }
    const eq = entry.indexOf('=')
    const key = entry.slice(0, eq)
    if (key.trim() === '') {
      errors.push({
        index,
        field: 'context',
        code: 'ERR_CONTEXT_INVALID',
        message: `context[${i}] 键空白：'${entry}'`,
        fix_hint: 'context 每项 = KEY=VALUE 字符串，键非空',
      })
      return
    }
    const first = seen.get(key)
    if (first !== undefined) {
      errors.push({
        index,
        field: 'context',
        code: 'ERR_CONTEXT_INVALID',
        message: `context 键 '${key}' 重复（首现第 ${first + 1} 项）`,
        fix_hint: 'context 每项 = KEY=VALUE 字符串，键唯一（同键只出现一次）',
      })
      return
    }
    seen.set(key, i)
  })
  return errors
}

/** KEY=VALUE 字符串数组 → Record（工具层共用配方——形制/重复键 fail-loud 透传，
 *  错误消息自带 KEY=VALUE 修正指引；add_tasks 批量径不走此径——逐条收集制并入错误信封） */
export function parseContextEntries(
  value: unknown,
  toolName: string,
): Readonly<Record<string, string>> {
  if (!Array.isArray(value) || value.some((x) => typeof x !== 'string')) {
    throw new Error(
      `${toolName}: context must be an array of KEY=VALUE strings (e.g. ["SKIP_EVAL_GATE=1"])`,
    )
  }
  const out: Record<string, string> = {}
  for (const entry of value as string[]) {
    const eq = entry.indexOf('=')
    if (eq <= 0) {
      throw new Error(
        `${toolName}: context entry '${entry}' is not KEY=VALUE — each entry is KEY=VALUE (non-empty key, string value)`,
      )
    }
    const key = entry.slice(0, eq)
    if (key in out) {
      throw new Error(
        `${toolName}: context key '${key}' is duplicated — keys must be unique`,
      )
    }
    out[key] = entry.slice(eq + 1)
  }
  return out
}

const STRING_ITEM_FIELDS = {
  local_id: 'localId',
  title: 'title',
  expert: 'expert',
  brief: 'brief',
  priority: 'priority',
  complexity: 'complexity',
} as const

const STRING_ARRAY_FIELDS = {
  acceptance_criteria: 'acceptanceCriteria',
  depends_on: 'dependsOn',
  tiers: 'tiers',
} as const

/** snake_case 单项 → 域层 camelCase BatchAddTaskItem（收集制：形制错并入 errors 零抛） */
function parseItem(
  index: number,
  raw: AddTaskItemArgs,
  errors: BatchToolItemError[],
): BatchAddTaskItem | undefined {
  let ok = true
  const out: Record<string, unknown> = {}
  const bad = (field: string, expect: string): void => {
    errors.push({
      index,
      field,
      code: 'ERR_INPUT_CONTRACT',
      message: `${field} 形制非法（${typeof (raw as Record<string, unknown>)[field]}）`,
      fix_hint: expect,
    })
    ok = false
  }
  for (const [src, dst] of Object.entries(STRING_ITEM_FIELDS)) {
    const v = (raw as Record<string, unknown>)[src]
    if (v === undefined) continue
    if (typeof v !== 'string') {
      bad(src, `${src} = 字符串`)
      continue
    }
    out[dst] = v
  }
  for (const [src, dst] of Object.entries(STRING_ARRAY_FIELDS)) {
    const v = (raw as Record<string, unknown>)[src]
    if (v === undefined) continue
    if (!Array.isArray(v) || v.some((x) => typeof x !== 'string')) {
      bad(src, `${src} = 字符串数组`)
      continue
    }
    out[dst] = v
  }
  if (raw.scope !== undefined) {
    if (
      typeof raw.scope !== 'object' ||
      raw.scope === null ||
      Array.isArray(raw.scope)
    ) {
      bad(
        'scope',
        'scope = 结构化对象 {"created":[],"modified":[],"removed":[]}',
      )
    } else {
      out.scope = raw.scope
    }
  }
  if (raw.context !== undefined) {
    if (!Array.isArray(raw.context)) {
      bad(
        'context',
        'context = KEY=VALUE 字符串数组（如 ["SKIP_EVAL_GATE=1"]）',
      )
    } else {
      const errs = contextParseErrors(index, raw.context)
      if (errs.length > 0) {
        errors.push(...errs)
        ok = false
      } else {
        out.context = Object.fromEntries(
          raw.context.map((e) => {
            const eq = (e as string).indexOf('=')
            return [(e as string).slice(0, eq), (e as string).slice(eq + 1)]
          }),
        )
      }
    }
  }
  // fix_of{slug, local_id, block_source?} → 域层 sourceTask + blockSource（缺省 true）
  if (raw.fix_of !== undefined) {
    const f = raw.fix_of
    if (typeof f !== 'object' || f === null || Array.isArray(f)) {
      bad('fix_of', 'fix_of = { slug, local_id, block_source? }（修复链源对）')
    } else {
      const fo = f as Record<string, unknown>
      const pairOk =
        typeof fo.slug === 'string' && typeof fo.local_id === 'string'
      if (!pairOk) {
        errors.push({
          index,
          field: 'fix_of',
          code: 'ERR_INPUT_CONTRACT',
          message: 'fix_of 的 slug 与 local_id 必须成对且均为字符串',
          fix_hint:
            'fix_of = { slug, local_id, block_source? }——slug + local_id 成对指向同容器既有任务',
        })
        ok = false
      }
      if (
        fo.block_source !== undefined &&
        typeof fo.block_source !== 'boolean'
      ) {
        errors.push({
          index,
          field: 'fix_of',
          code: 'ERR_INPUT_CONTRACT',
          message: 'fix_of.block_source 形制非法（须为布尔或缺省）',
          fix_hint:
            'fix_of.block_source 缺省即 true——显式给值时只接受 true/false',
        })
        ok = false
      }
      if (pairOk) {
        out.sourceTask = {
          slug: fo.slug as string,
          localId: fo.local_id as string,
        }
        out.blockSource = fo.block_source === undefined ? true : fo.block_source
      }
    }
  }
  return ok ? (out as unknown as BatchAddTaskItem) : undefined
}

/** tasks 任务项各键（作者方言——类型/枚举声明给模型与前置校验；任务项必填性与 tiers
 *  非空属收集制校验面（一次报全错误信封），不入 schema required——前置校验逐项短路会
 *  破坏「ALL violations are returned together」契约。行对象节点显式 additionalProperties:true） */
const TASKS_ITEM_PROPERTIES = {
  local_id: {
    type: 'string',
    description:
      'Required; unique within this batch. Items carrying fix_of must follow the fix/disc naming form (see the fix_of note).',
  },
  title: { type: 'string', description: 'Required non-empty task title.' },
  expert: {
    type: 'string',
    description:
      'Required; the assigned expert key (form ^[a-z][a-z0-9-]*$). With the experts service present the key must exist and be enabled — violations list the currently available keys; with the service absent only the key form is checked. See list_experts.',
  },
  tiers: {
    type: 'array',
    items: { type: 'string', enum: DELIVERY_TIERS },
    description:
      'Required non-empty; delivery tiers of the deliverable (ui / public-api / internal-api / function / chore / docs); values from the enum; multiple tiers take the strictest interpretation; function/chore/docs-only declarations opt out of runtime evidence.',
  },
  brief: {
    type: 'string',
    description:
      'Task brief body shown to the worker; estimates, breaking-change markers and coverage expectations belong here as plain text.',
  },
  acceptance_criteria: {
    type: 'array',
    items: { type: 'string' },
    description:
      'Required non-empty; acceptance criterion list (verbatim criterion text when decomposing from a spec).',
  },
  priority: {
    type: 'string',
    enum: ['P0', 'P1', 'P2'],
    description: 'Claim order weight.',
  },
  complexity: {
    type: 'string',
    enum: ['low', 'medium', 'high'],
    description: 'Persona detail level for the worker brief.',
  },
  scope: {
    type: 'object',
    additionalProperties: true,
    description:
      'Files this task will create/modify/delete, each a path relative to the project root (forward slashes); keys optional; unknown keys, absolute paths, or the same path in more than one list are errors.',
    properties: {
      created: {
        type: 'array',
        items: { type: 'string' },
        description:
          'Paths the task will create, relative to the project root.',
      },
      modified: {
        type: 'array',
        items: { type: 'string' },
        description:
          'Paths the task will modify, relative to the project root.',
      },
      removed: {
        type: 'array',
        items: { type: 'string' },
        description:
          'Paths the task will delete, relative to the project root.',
      },
    },
  },
  context: {
    type: 'array',
    items: { type: 'string' },
    description:
      'KEY=VALUE entries (keys unique, values text) for loose switches.',
  },
  depends_on: {
    type: 'array',
    items: { type: 'string' },
    description:
      'Prerequisite local ids, declared wholesale here (update_task adjusts them incrementally afterwards); may reference batch members or existing tasks in the same slug.',
  },
  fix_of: {
    type: 'object',
    additionalProperties: true,
    description:
      'Fix-chain relation. slug + local_id pair with an existing task in this same container. block_source defaults true (waiting edge + source auto-block; the source resumes when the fix settles). Its conditions: give block_source true when the source task is already blocked; true rejects in-progress and terminal sources. An item carrying fix_of must name itself fix-<n> when block_source is true, otherwise disc-<n> — the loop identifies fix tasks by this form. Fix-chain depth is capped along the relation column.',
    properties: {
      slug: {
        type: 'string',
        description:
          'Fix-chain source container slug (same container as this batch).',
      },
      local_id: {
        type: 'string',
        description:
          'Fix-chain source local id (existing task in the same container).',
      },
      block_source: {
        type: 'boolean',
        description:
          'Defaults true: waiting edge + source auto-block; give true when the source task is already blocked; true rejects in-progress and terminal sources.',
      },
    },
  },
} as const

const ADD_TASKS_PARAMETERS = {
  slug: {
    type: 'string',
    required: true,
    description:
      'Container slug — the container itself (same slug for every item).',
  },
  tasks: {
    type: 'array',
    required: true,
    description:
      'Task items, at least one (a single item is a batch of one); each item is a single task definition (per-key rules in the item property notes).',
    items: {
      type: 'object',
      additionalProperties: true,
      properties: TASKS_ITEM_PROPERTIES,
    },
  },
} as const

/** 域层 camelCase field → agent 面 snake_case（信封 field 与入参字段名同源；type 已退役） */
const FIELD_SNAKE: Readonly<Record<string, string>> = {
  localId: 'local_id',
  title: 'title',
  expert: 'expert',
  tiers: 'tiers',
  acceptanceCriteria: 'acceptance_criteria',
  brief: 'brief',
  context: 'context',
  scope: 'scope',
  dependsOn: 'depends_on',
  sourceTask: 'fix_of',
  blockSource: 'fix_of.block_source',
  tasks: 'tasks',
}

const snakeField = (field: string): string => FIELD_SNAKE[field] ?? field

/** add_tasks 子集门（delivery-tiers-unification #4——design §4）：每批一次经 emitSpecTiersQuery
 *  现查 spec 的 tiers（不缓存——AGENTS 1.6），spec tiers 非空且任务档位越出其中 → 逐项
 *  ERR_TIERS_OUTSIDE_SPEC 拒写（批内零落库）。不拦四情形：spec 不存在（tiers 空）、无人
 *  应答（undefined）、spec tiers 为空、容器 slug 不是 spec（后者在 spec 侧应答面收敛——
 *  查询只返回 undefined/空）。无监听方/返回空/抛错/劣形应答 → 不拦 + 降级诊断
 *  spec-tiers-query-degraded（cause ∈ absent|error|malformed）。事件名经常量（本文件零字面量）。
 *  修复卡/债务卡的域动词派生路径不经此门（派生载荷继承源卡 tiers——域动词零查询缝）。
 *  异步 serial 面（bug e7a96eb6）：cordis emit 返回 void，取应答走 serial 异步——本门
 *  async 化，执行体 await 其结果。 */
export async function specTiersGateErrors(
  deps: {
    readonly specTiersEmit?: PluginEventEmit
    readonly diag?: ForgeDiagEmitFace
  },
  input: {
    projectKey: string
    slug: string
    items: readonly BatchAddTaskItem[]
    rawIndexOf: readonly number[]
  },
): Promise<BatchToolItemError[]> {
  const degraded = (cause: 'absent' | 'error' | 'malformed'): void => {
    emitDiagOrFallback(deps.diag, {
      level: 'warn',
      event: 'spec-tiers-query-degraded',
      message: `spec tiers 查询降级（${cause}）——子集门不拦，按全词表放行：slug=${input.slug}`,
      projectId: input.projectKey,
      slug: input.slug,
      cause,
    })
  }
  const emit = deps.specTiersEmit
  if (emit === undefined) {
    degraded('absent')
    return []
  }
  // cause 三分（lib emitSpecTiersQuery 返回值上不可分辨）：包一层 async emit 计数——
  // 监听方抛错或 reject（serial Promise 拒绝）→ error；await 后非 undefined 劣形 →
  // malformed；undefined → absent。
  let threw = false
  let sawResponse = false
  const wrapped: PluginEventEmit = async (event, payload) => {
    try {
      const response = await emit(event, payload)
      sawResponse = response !== undefined
      return response
    } catch (cause) {
      threw = true
      throw cause
    }
  }
  const result = await emitSpecTiersQuery(wrapped, {
    projectKey: input.projectKey,
    slug: input.slug,
  })
  if (result === undefined) {
    degraded(threw ? 'error' : sawResponse ? 'malformed' : 'absent')
    return []
  }
  if (result.tiers.length === 0) return [] // spec tiers 为空——不拦
  const errors: BatchToolItemError[] = []
  input.items.forEach((item, itemIndex) => {
    const offending = (item.tiers ?? []).filter(
      (t) => !(result.tiers as readonly string[]).includes(t),
    )
    if (offending.length === 0) return
    const e = new TiersOutsideSpecError({ specTiers: result.tiers, offending })
    errors.push({
      index: input.rawIndexOf[itemIndex] ?? itemIndex,
      field: 'tiers',
      code: e.code,
      message: e.message,
      fix_hint: '改任务档位或先改 spec tiers',
    })
  })
  return errors
}

/** 执行体入参类型（由 parameters 作者方言经官方 InferArgs 推导——不手写参数接口） */
type AddTasksArgs = InferArgs<typeof ADD_TASKS_PARAMETERS>

/** tool 定义工厂（deps 注入任务域服务与 projectKey 解析缝——纯函数体零插件级状态；
 *  expertsOf = 专家服务现查缝，缺席只校验键格式——AGENTS 1.6 每次消费点调用期求值） */
export function createAddTasksTool(deps: {
  readonly tasks: Pick<TasksService, 'batchAddTasks' | 'validateBatchAddTasks'>
  readonly resolveProjectKey: (exec: TaskToolExecFace) => string
  readonly expertsOf?: () => ExpertsServiceFace | undefined
  /** spec 机械段一现查缝（forgeSpecs.startSpec——缺席 = 机械段一跳过，fail-soft） */
  readonly specStartOf?: () => SpecStartFace | undefined
  /** 子集门现查缝（lib plugin-events 类型化 serial 事件的 cordis serial 发射面——事件名经常量，
   *  本文件零字面量；缺席 = 无人应答同径降级不拦，spec-tiers-query-degraded 诊断留痕；
   *  AGENTS 1.6 现查不缓存） */
  readonly specTiersEmit?: PluginEventEmit
  readonly diag?: ForgeDiagEmitFace
}): TaskToolDefinitionFace {
  /** 输出 schema（作者方言——defineTool 唯一真源；顶层严格，results/errors 行对象开放；
   *  ok=false 错误信封仍是成功支值（非 forge 失败 DTO），失败支经 withFailureVariantSpec 包裹） */
  const ADD_TASKS_OUTPUT_SPEC = withFailureVariantSpec({
    type: 'object',
    additionalProperties: false,
    properties: {
      ok: { type: 'boolean', required: true },
      slug: { type: 'string', required: true },
      summary: {
        type: 'object',
        additionalProperties: true,
        properties: { added: { type: 'integer' }, reused: { type: 'integer' } },
      },
      results: {
        type: 'array',
        items: { type: 'object', additionalProperties: true },
      },
      errors: {
        type: 'array',
        items: { type: 'object', additionalProperties: true },
      },
    },
  } as const)

  type AddTasksValue = InferValue<typeof ADD_TASKS_OUTPUT_SPEC>

  return defineTool({
    name: 'add_tasks',
    description: ADD_TASKS_DESCRIPTION,
    parameters: ADD_TASKS_PARAMETERS,
    output: {
      schema: ADD_TASKS_OUTPUT_SPEC,
      render: (_args, value): { type: 'text'; text: string }[] => {
        if (isForgeToolFailure(value)) return [...formatFailure(value)]
        const r = value as AddTasksToolResult
        const lines: string[] = []
        if (r.ok) {
          lines.push(
            `add_tasks ok: ${r.summary?.added ?? 0} added, ${r.summary?.reused ?? 0} reused (slug ${r.slug}).`,
          )
          for (const item of r.results ?? []) {
            lines.push(
              `- [${item.status}] ${item.localId} → ${item.slug}/${item.taskId}`,
            )
          }
          // spec 拆解复核提示（固定文本，无条件化、零阶段指示——spec「add_tasks 回执提示」）
          lines.push('本批由 spec 拆解而来时，派发前委派 task-reviewer 复核。')
          // 执行授权提示（固定文本——覆盖拆解后到任务循环启动前的提示词空窗，spec-stage-handoff §四）
          lines.push('是否执行任务由用户明确指示。')
        } else {
          lines.push(
            `add_tasks rejected — ${r.errors?.length ?? 0} violation(s), nothing was written. Fix every item and resubmit the whole batch:`,
          )
          for (const e of r.errors ?? []) {
            lines.push(
              `- [#${e.index}${e.local_id !== undefined ? ` ${e.local_id}` : ''}] ${e.field} ${e.code}: ${e.message} (fix: ${e.fix_hint})`,
            )
          }
        }
        return [{ type: 'text', text: lines.join('\n') }]
      },
    },
    async execute(
      args: AddTasksArgs,
      exec: TaskToolExecFace,
    ): Promise<AddTasksValue> {
      // 形状校验由 defineTool 前置校验承担（ToolArgsError，执行体不触达）；方言外的
      // minItems（tasks 至少 1 项）与 slug 非空留执行点拒（AC）。
      const slug = args.slug
      if (slug.trim() === '') {
        throw new Error('add_tasks: slug is required (non-empty string)')
      }
      if (args.tasks.length === 0) {
        throw new Error(
          'add_tasks: tasks must be a non-empty array (a single item is a batch of one)',
        )
      }
      const projectKey = deps.resolveProjectKey(exec)
      const errors: BatchToolItemError[] = []
      const items: BatchAddTaskItem[] = []
      // 原始下标并行数组：形制不可解析项不入 items，items 下标 ≠ 原始入参下标——
      // 后续所有以 items 下标报错的信封（expert 工具层校验 / 域层校验）须经 rawIndexOf
      // 重映射回原始下标（形制不可解析项自身已按原始 index 报 ERR_INPUT_CONTRACT）。
      const rawIndexOf: number[] = []
      const localIdByIndex = new Map<number, string>()
      args.tasks.forEach((raw, index) => {
        // 错误归项：local_id 可解析即登记（该项任何错误——含解析层收集错——都带 local_id 回报）
        if (typeof raw.local_id === 'string') {
          localIdByIndex.set(index, raw.local_id)
        }
        const item = parseItem(index, raw, errors)
        if (item !== undefined) {
          items.push(item)
          rawIndexOf.push(index)
        }
      })
      // expert 必填 + 存在/启用校验（仅工具层——AGENTS 1.6 现查；域动词零校验）
      const experts = deps.expertsOf?.()
      items.forEach((item, itemIndex) => {
        const rawIndex = rawIndexOf[itemIndex] ?? itemIndex
        if (item.expert === undefined) {
          errors.push({
            index: rawIndex,
            field: 'expert',
            code: 'ERR_EXPERT_REQUIRED',
            message: 'expert 缺席',
            fix_hint: 'expert 必填——指派专家键（可用键经 list_experts 列出）',
          })
          return
        }
        const err = expertFieldError(item.expert, experts)
        if (err !== undefined) {
          errors.push({
            index: rawIndex,
            field: 'expert',
            code: err.code,
            message: err.message,
            fix_hint: err.fixHint,
          })
        }
      })
      if (items.length === 0)
        return { ok: false, slug, errors } as unknown as AddTasksValue // 全部条目形制不可解析

      const withLocalId = (
        list: readonly BatchToolItemError[],
      ): BatchToolItemError[] =>
        list.map((e) => {
          const localId = localIdByIndex.get(e.index)
          return localId === undefined ? e : { ...e, local_id: localId }
        })

      try {
        // 子集门（design §4）：形参校验之后、域动词 batchAdd 之前，每批一次现查——
        // 拦即批内零落库（不触达域动词）；降级四情形不拦继续走域校验。
        const gateErrors = await specTiersGateErrors(deps, {
          projectKey,
          slug,
          items,
          rawIndexOf,
        })
        if (gateErrors.length > 0) {
          return {
            ok: false,
            slug,
            errors: withLocalId([...errors, ...gateErrors]).sort(
              (x, y) => x.index - y.index,
            ),
          } as unknown as AddTasksValue
        }
        // 解析层错与域层校验错合并一次报全（域 dry-run 校验器单点——零 db 写点保证）
        const domainErrors = await deps.tasks.validateBatchAddTasks({
          projectKey,
          slug,
          tasks: items,
        })
        const all = withLocalId([
          ...errors,
          // 域层错误下标按 items 下标报——经 rawIndexOf 重映射回原始入参下标
          ...domainErrors.map(
            (err) =>
              ({
                ...err,
                index: rawIndexOf[err.index] ?? err.index,
                field: snakeField(err.field),
                fix_hint: err.fixHint,
              }) as BatchToolItemError,
          ),
        ]).sort((x, y) => x.index - y.index) // 条目序收集制——逐条按 index 升序报全
        if (all.length > 0)
          return { ok: false, slug, errors: all } as unknown as AddTasksValue
        const r = await deps.tasks.batchAddTasks({
          projectKey,
          slug,
          tasks: items,
        })
        // spec 机械段一触发（bug ec682458）：建卡成功后经 forgeSpecs.startSpec 幂等开工
        //（approved → in_progress）；slug 非 spec 容器/服务缺席/抛错一律 fail-soft。
        const session = sessionContextOf(exec as unknown as ToolExecFace)
        if (session.cwd !== undefined) {
          const specInput = {
            cwd: session.cwd,
            slug,
            projectId: projectKey,
            ...(session.sessionId !== undefined && session.sessionId !== ''
              ? { sessionId: session.sessionId }
              : {}),
          }
          // 确实发生流转（approved → in_progress）才向当前会话写交接事件；已开工 null / 旧版
          // 无返回值 / 抛错 = 不写（spec-stage-handoff §四）。
          const started = tryStartSpecVia(deps, specInput)
          if (started !== null && started !== undefined) {
            appendSpecHandoffEvent(
              (exec as unknown as ToolExecFace).agent?.session as
                | HandoffSessionFace
                | undefined,
              { slug },
              deps.diag,
            )
          }
          // 写侧触发 Goal 推进（bug 41632974）：建卡后 AC 首次有任务承载——spec 已 in_progress
          // （startSpec 幂等开工在前）时 pending Goal 即开工。
          await tryAdvanceSpecGoalsVia(deps, {
            ...specInput,
            trigger: 'add_tasks',
          })
        }
        return {
          ok: true,
          slug,
          results: r.results,
          summary: r.summary,
        } as unknown as AddTasksValue
      } catch (e) {
        if (
          e instanceof BatchInvalidError ||
          e instanceof ContainerSlugInvalidError
        ) {
          const data = (e as BatchInvalidError).data
          const list =
            'errors' in data ? (data.errors as readonly BatchItemError[]) : []
          return {
            ok: false,
            slug,
            errors: withLocalId([
              ...errors,
              // 域层错误下标按 items 下标报——经 rawIndexOf 重映射回原始入参下标
              ...list.map((err) => ({
                index: rawIndexOf[err.index] ?? err.index,
                field: snakeField(err.field),
                code: err.code,
                message: err.message,
                fix_hint: err.fixHint,
              })),
            ]),
          } as unknown as AddTasksValue
        }
        throw e
      }
    },
  })
}
