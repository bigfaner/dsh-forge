// review_task_ac 工具（ac-projection-alignment-and-review §2.3 t9——主会话 AC 复核动词）：
// 仅主会话可用——worker 会话身份（dispatch-core workerSourceTasks 注册表，spawnClaimed
// 登记缝）调用即拒（add_task ERR_WORKER_ADDTASK_DENIED 同族双保险的 execute 面；注册面
// 由 FORGE_DENY_IN_WORKER 承载）。入参 slug/local_id/results/note；每条 results 项
// criterion + met（布尔）+ evidence（非空字符串）三者必填，缺一拒收。
// 判据校验（纯任务域，不读 spec）单源在域动词 reviewTaskAc（domain/tasks/service.ts）：
// criterion 归一化（trim + 全半角折叠，ac-match normalizeCriterion 同源）后等于该任务
// 定义判据之一或该任务任一历史结算项判据，否则拒收并列出可用定义判据。
// t10（ac-projection-alignment-and-review §2.3 续）：sources 覆盖闸——results 各条 sources
// 并集须覆盖该任务最新结算中全部不可对齐项（ac-match 对齐函数判定），否则拒收并列出未
// 覆盖项；回执预演——每条结论对齐到哪条任务定义判据（exact/prefix/none）+ 仍未对齐的定义
// 判据清单写进回执；落库——追加一条结算记录（原记录保留），evidence_json 增 source=review
// 字段（EVIDENCE_SOURCE_KEY 契约常量单源），commit_hash 为空；全部达成 success、任一未达成
// blocked。定位 = 域动词薄封装（tools-thin-wrapper 机检适用）。
// 定义机械（AGENTS §1.10）：经官方 @deepseek-ai/dsh-tools 的 defineTool 定义——入参由
// parameters 作者方言推导（results「至少 1 项」为方言外约束，留在执行点显式拒绝），返回值
// 由 output.schema 推导；成功支顶层 additionalProperties:false，失败支经 lib-api
// tool-failure-spec 单源包裹（typed 域错误 → 失败 DTO）。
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
import { workerSourceTaskOf } from '../dispatch-core/assemble.js'
import type { ReviewTaskAcItem, TasksService } from '../domain/tasks/service.js'
import { requiredString, type ToolArgsRecord } from './args.js'
import type { TaskToolDefinitionFace, TaskToolExecFace } from './faces.js'

const TOOL = 'review_task_ac'

/** 注册名单源常量（tools-registration 期望名单与 worker deny 名单同锚） */
export const REVIEW_TASK_AC_TOOL = TOOL

/** 输出 schema（作者方言——defineTool 唯一真源；顶层严格，嵌套行对象开放） */
const REVIEW_TASK_AC_OUTPUT_SPEC = withFailureVariantSpec({
  type: 'object',
  additionalProperties: false,
  properties: {
    taskId: { type: 'string', required: true },
    accepted: {
      type: 'boolean',
      required: true,
      description: 'Verdicts passed task-domain validation.',
    },
    results: {
      type: 'array',
      items: { type: 'object', additionalProperties: true },
      required: true,
      description:
        'Per-verdict alignment face (matched = definition | settlement; alignedTo + alignment = exact | prefix | none).',
    },
    unaligned: {
      type: 'array',
      items: { type: 'string' },
      required: true,
      description: 'Definition criteria not aligned by any verdict.',
    },
    absorbed: {
      type: 'array',
      items: { type: 'string' },
      required: true,
      description: 'Unalignable latest-settlement items absorbed via sources.',
    },
    settlementSeq: {
      type: 'number',
      required: true,
      description: 'Seq of the appended review settlement row.',
    },
    result: {
      type: 'string',
      required: true,
      description:
        'Appended settlement result: success when all verdicts met, blocked otherwise.',
    },
    derivedFixTaskRef: {
      type: 'object',
      additionalProperties: true,
      description:
        'Present only when any verdict is unmet: the auto-derived fix card (existing fix chain — the source task is blocked and resumes when the fix completes).',
      properties: {
        slug: {
          type: 'string',
          required: true,
          description: 'Container slug of the derived fix card.',
        },
        localId: {
          type: 'string',
          required: true,
          description: 'Local id of the derived fix card (fix-N).',
        },
      },
    },
    note: {
      type: 'string',
      description: 'Review notes echoed back when the call carried one.',
    },
  },
} as const)

type ReviewTaskAcToolValue = InferValue<typeof REVIEW_TASK_AC_OUTPUT_SPEC>

/** 入参 schema（作者方言——提取常量供 InferArgs 推导执行体入参类型，值与内联字面量逐字相同） */
const REVIEW_TASK_AC_PARAMETERS = {
  slug: {
    type: 'string',
    required: true,
    description: 'Container slug of the reviewed task.',
  },
  local_id: {
    type: 'string',
    required: true,
    description: 'Local id of the reviewed task.',
  },
  results: {
    type: 'array',
    required: true,
    description:
      'Review verdicts, one per criterion (at least one item); each item {criterion, met, evidence, sources?} ' +
      'with criterion, met and evidence required. Criterion must be the definition criterion text verbatim, or ' +
      'the settled criterion text verbatim (normalization tolerates full-width/half-width and outer whitespace ' +
      'drift only). sources lists the worker settlement item texts this verdict absorbs — their union must ' +
      "cover every unalignable item of the task's latest settlement.",
    items: {
      type: 'object',
      additionalProperties: true,
      description: 'One reviewed acceptance criterion verdict.',
      properties: {
        criterion: {
          type: 'string',
          description:
            'Reviewed criterion text — a task definition criterion or a historical settlement item.',
        },
        met: {
          type: 'boolean',
          description:
            'Whether you verified this criterion against the original evidence and code.',
        },
        evidence: {
          type: 'string',
          description:
            'The proof you checked (test/command + result, or code anchor).',
        },
        sources: {
          type: 'array',
          items: { type: 'string' },
          description:
            "Absorbed worker settlement item texts (verbatim from the task's latest settlement).",
        },
      },
    },
  },
  note: {
    type: 'string',
    description:
      "Optional free-form review notes (used as the appended settlement's summary/reason when present).",
  },
} as const

type ReviewTaskAcArgs = InferArgs<typeof REVIEW_TASK_AC_PARAMETERS>

/** results 项形状收窄（criterion/met/evidence 三者必填——缺失/劣形即拒；数组至少 1 项为
 *  方言外约束（minItems 在作者方言不存在），留在执行点显式拒绝——spec 已裁决） */
function reviewItemsOf(a: ToolArgsRecord): ReviewTaskAcItem[] {
  const raw = a['results']
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error(
      `${TOOL}: results — expected a non-empty array of {criterion, met, evidence} verdicts, ` +
        `got ${raw === undefined ? 'absent' : Array.isArray(raw) ? 'empty array' : typeof raw}; ` +
        `pass one verdict object per reviewed acceptance criterion`,
    )
  }
  return raw.map((item, i) => {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      throw new Error(
        `${TOOL}: results[${i}] — expected an object with criterion, met and evidence, got ${typeof item}; ` +
          `pass each result as an object`,
      )
    }
    const it = item
    const criterion = requiredString(it, 'criterion', `${TOOL}: results[${i}]`)
    const met = it['met']
    if (typeof met !== 'boolean') {
      throw new Error(
        `${TOOL}: results[${i}].met — expected a boolean (required), got ${met === undefined ? 'absent' : typeof met}; ` +
          `set met true only when you verified the criterion against the evidence`,
      )
    }
    const evidence = it['evidence']
    if (typeof evidence !== 'string' || evidence === '') {
      throw new Error(
        `${TOOL}: results[${i}].evidence — expected a non-empty string (required), ` +
          `got ${evidence === undefined ? 'absent' : evidence === '' ? 'empty string' : typeof evidence}; ` +
          `cite the proof you checked (test/command + result, or code anchor)`,
      )
    }
    const sources = it['sources']
    if (sources !== undefined) {
      if (
        !Array.isArray(sources) ||
        sources.some((s) => typeof s !== 'string' || s === '')
      ) {
        throw new Error(
          `${TOOL}: results[${i}].sources — expected an array of non-empty strings (the absorbed worker ` +
            `settlement item texts), got ${Array.isArray(sources) ? 'array with non-string/empty entries' : typeof sources}; ` +
            `quote each settlement item you absorbed verbatim`,
        )
      }
      return { criterion, met, evidence, sources: sources as string[] }
    }
    return { criterion, met, evidence }
  })
}

/** tool 定义工厂（deps 注入任务域服务 + projectKey 解析缝——薄封装零域逻辑） */
export function createReviewTaskAcTool(deps: {
  readonly tasks: Pick<TasksService, 'reviewTaskAc'>
  readonly resolveProjectKey: (exec: TaskToolExecFace) => string
}): TaskToolDefinitionFace {
  return defineTool({
    name: TOOL,
    description:
      "Review a task's acceptance criteria as the main agent (main session only — worker sessions are rejected). " +
      "Verdicts are checked against the pure task domain: each result item's criterion (normalized) must equal one " +
      "of the task's definition criteria or one of its historical settlement items, otherwise the call is rejected " +
      'with the available definition criteria listed; met (boolean) and evidence (non-empty string — the proof you ' +
      'checked) are both required per item. Each item may carry sources — the worker settlement item texts it ' +
      "absorbs; the union of sources must cover every unalignable item of the task's latest settlement (judged by " +
      'the alignment function) or the call is rejected listing the uncovered items. Accepted verdicts are appended ' +
      'as a new settlement record (original preserved, evidence_json.source=review, empty commit_hash) and the ' +
      'receipt previews the alignment face: which definition criterion each verdict aligned to (exact/prefix/none) ' +
      'and which definition criteria remain unaligned.',
    parameters: REVIEW_TASK_AC_PARAMETERS,
    output: {
      schema: REVIEW_TASK_AC_OUTPUT_SPEC,
      render(_args, value) {
        if (isForgeToolFailure(value)) return [...formatFailure(value)]
        const v = value as {
          taskId: string
          accepted: boolean
          result: string
          settlementSeq: number
          results: {
            matched: string
            met: boolean
            criterion: string
            evidence: string
            alignedTo: string | null
            alignment: string
            sources: string[]
          }[]
          absorbed: string[]
          unaligned: string[]
          derivedFixTaskRef?: { slug: string; localId: string }
          note?: string
        }
        // 首行 = 复核结论本身：本工具是主会话提交 AC 判定（result=success 全部达成 /
        // blocked 任一未达成），不是「评审被受理」——不得写成 review accepted
        const lines = [
          `${v.result === 'blocked' ? '⚑' : '✓'} AC review recorded — ${v.taskId} (appended seq=${String(v.settlementSeq)}, result=${v.result})`,
          ...v.results.map((r) => {
            const aligned =
              r.alignedTo === null
                ? 'unaligned'
                : `${r.alignment} → ${r.alignedTo}`
            const sources =
              r.sources.length > 0 ? ` [sources: ${r.sources.join(' | ')}]` : ''
            return `- [${r.matched}] met=${String(r.met)} ${r.criterion} — ${r.evidence} (${aligned})${sources}`
          }),
          ...(v.absorbed.length > 0
            ? [`- absorbed settlement items: ${v.absorbed.join(' | ')}`]
            : []),
          ...(v.derivedFixTaskRef !== undefined
            ? [
                `- fix card derived: ${v.derivedFixTaskRef.slug}/${v.derivedFixTaskRef.localId} (source task blocked; resumes on fix completion)`,
              ]
            : []),
          ...(v.unaligned.length > 0
            ? [
                `- still unaligned definition criteria: ${v.unaligned.join(' | ')}`,
              ]
            : ['- all definition criteria aligned']),
          ...(v.note !== undefined ? [`- note: ${v.note}`] : []),
        ]
        return [{ type: 'text', text: lines.join('\n') }]
      },
    },
    async execute(
      args: ReviewTaskAcArgs,
      exec: TaskToolExecFace,
    ): Promise<ReviewTaskAcToolValue> {
      // 主会话门（execute 面双保险——add_task ERR_WORKER_ADDTASK_DENIED 同族：任务裁决权
      // 归主会话；worker 会话 id 经 spawnClaimed 登记缝在册即拒，先于 projectKey 解析。
      // 会话身份取既有注入缝——withSessionIdentity 把官方 agent.session.id 填 exec.sessionId）
      const sessionId = exec.sessionId ?? ''
      if (sessionId !== '' && workerSourceTaskOf(sessionId) !== undefined) {
        throw new Error(
          `${TOOL}: main session only — this session is a registered worker session and may not review AC ` +
            `settlements; workers settle outcomes via submit_task and AC adjudication belongs to the main session`,
        )
      }
      return (await callToolFace(async () => {
        // 必填非空（方言外语义——schema 保证在场与 string 类型）；results 的逐项
        // criterion/met/evidence 必填校验留在 reviewItemsOf（schema 未声明 required）
        const slug = requiredString(args, 'slug', TOOL)
        const localId = requiredString(args, 'local_id', TOOL)
        const results = reviewItemsOf(args)
        const note = args.note
        return deps.tasks.reviewTaskAc({
          projectKey: deps.resolveProjectKey(exec),
          taskRef: { slug, localId },
          results,
          ...(note !== undefined && note !== '' ? { note } : {}),
        })
      })) as ReviewTaskAcToolValue
    },
  }) as TaskToolDefinitionFace
}
