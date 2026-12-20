// audit_efficiency tool（audit-efficiency 2.1 定义与校验 + 2.2 执行体接线）：auditScopeOf 单点
// 收口方言外校验；读面编排（会话读取 + 折叠 + 汇总）经依赖注入的 SessionReaderFace 消费（本壳
// 不直连官方服务），服务缺席返回结构化「服务不可得」失败支，不读落盘文件。定义机械（AGENTS
// §1.10）：defineTool + ValueSchemaSpec 方言。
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
import {
  readAuditSessions,
  type AuditRequest,
  type AuditUnavailableRow,
} from '../assembly/audit-read.js'
import type { SessionReaderFace } from '../assembly/audit-session-reader.js'
import type { SessionMetrics } from '../domain/audit/fold.js'
import type { AuditSummary } from '../domain/audit/summarize.js'
import type { TasksVerbDeps } from '../domain/tasks/types.js'
import type { TaskToolDefinitionFace, TaskToolExecFace } from './faces.js'

const TOOL = 'audit_efficiency'

/** 各明细榜单条数缺省值（作者方言无 default——缺省取值在执行体收口） */
export const DEFAULT_TOP_N = 10

const AUDIT_EFFICIENCY_PARAMETERS = {
  slug: {
    type: 'string',
    description:
      'Container slug — audit the sessions linked to all tasks of this container.',
  },
  session_ids: {
    type: 'array',
    items: { type: 'string' },
    description: 'Session id list — audit exactly these sessions.',
  },
  top_n: {
    type: 'number',
    description:
      'Entry count of each detail list (default 10; values below 1 are rejected).',
  },
} as const

export type AuditEfficiencyArgs = InferArgs<typeof AUDIT_EFFICIENCY_PARAMETERS>

/** 审计取数范围：恰给其一的两种形态 + 已收口的 top_n（执行体直接消费，不再二次判） */
export type AuditScope =
  | { readonly kind: 'by-slug'; readonly slug: string; readonly topN: number }
  | {
      readonly kind: 'by-ids'
      readonly sessionIds: readonly string[]
      readonly topN: number
    }

function topNOf(args: AuditEfficiencyArgs): number {
  const topN = args.top_n ?? DEFAULT_TOP_N
  if (!Number.isInteger(topN) || topN < 1) {
    throw new Error(
      `${TOOL}: top_n — expected an integer >= 1, got ${JSON.stringify(args.top_n)}; ` +
        `raise top_n to 1 or more, or omit it for the default of ${DEFAULT_TOP_N}`,
    )
  }
  return topN
}

/** 方言外校验（execute 入口单点收口）——错误文案四要素：参数路径、期望、实际、改法 */
export function auditScopeOf(args: AuditEfficiencyArgs): AuditScope {
  const slug = args.slug
  const sessionIds = args.session_ids
  if ((slug === undefined) === (sessionIds === undefined)) {
    throw new Error(
      `${TOOL}: slug / session_ids — expected exactly one of slug or session_ids given, ` +
        `got ${slug !== undefined ? 'both' : 'neither'}; ` +
        `give the container slug (audit all sessions linked to its tasks), ` +
        `or give a non-empty session_ids list (audit exactly those sessions) — never both, never neither`,
    )
  }
  if (sessionIds !== undefined && sessionIds.length === 0) {
    throw new Error(
      `${TOOL}: session_ids — expected a non-empty array of session ids, got an empty array; ` +
        `list the session ids to audit, or pass the container slug instead`,
    )
  }
  const topN = topNOf(args)
  if (slug !== undefined) {
    return { kind: 'by-slug', slug, topN }
  }
  if (sessionIds !== undefined) {
    return { kind: 'by-ids', sessionIds: [...sessionIds], topN }
  }
  // 恰给其一已在上方收口——此支不可达，显式失败承担类型收窄
  throw new Error(
    `${TOOL}: slug / session_ids — expected exactly one of slug or session_ids given, got neither`,
  )
}

/** 输出 schema（作者方言——成功支顶层严格、嵌套行对象开放；行形状归 domain/audit 折叠产物） */
const AUDIT_EFFICIENCY_OUTPUT_SPEC = withFailureVariantSpec({
  type: 'object',
  additionalProperties: false,
  properties: {
    sessions: {
      type: 'array',
      required: true,
      items: { type: 'object', additionalProperties: true },
      description: 'Per-session metrics, one row per readable session.',
    },
    summary: {
      type: 'object',
      additionalProperties: true,
      required: true,
      description:
        'Cross-session span/active/idle plus top-N idle gaps, longest calls and repeated command groups.',
    },
    unavailable: {
      type: 'array',
      required: true,
      items: { type: 'object', additionalProperties: true },
      description:
        'Sessions that could not be read, with the reason — empty when all read.',
    },
  },
} as const)

type AuditEfficiencyToolValue = InferValue<typeof AUDIT_EFFICIENCY_OUTPUT_SPEC>

/** 服务不可得失败支错误码（sessionQuery 为官方可选服务——缺席是可预期降级态，非装配 bug） */
export const SERVICE_UNAVAILABLE_CODE = 'ERR_SESSION_QUERY_UNAVAILABLE'

const SERVICE_UNAVAILABLE_MESSAGE =
  'session query service unavailable — the official optional sessionQuery service is not present in this host; ' +
  'audit_efficiency cannot read session logs and does not fall back to reading persisted files. ' +
  'Retry in a host that mounts the official session query backend.'

function serviceUnavailableValue(): AuditEfficiencyToolValue {
  return {
    ok: false,
    code: SERVICE_UNAVAILABLE_CODE,
    message: SERVICE_UNAVAILABLE_MESSAGE,
    violations: [],
  } as AuditEfficiencyToolValue
}

/** 折叠产物 → 作者方言行对象的 JSON 安全投影：递归匿名化承担隐式索引签名（结构逐位同形，零运行期转换） */
type Jsonify<T> = T extends readonly (infer U)[]
  ? Jsonify<U>[]
  : T extends object
    ? { readonly [K in keyof T]: Jsonify<T[K]> }
    : T

function auditValueOf(
  outcome: Extract<
    Awaited<ReturnType<typeof readAuditSessions>>,
    { kind: 'ok' }
  >,
): AuditEfficiencyToolValue {
  return {
    sessions: outcome.sessions as Jsonify<SessionMetrics>[],
    summary: outcome.summary as Jsonify<AuditSummary>,
    unavailable: outcome.unavailable as Jsonify<AuditUnavailableRow>[],
  } as AuditEfficiencyToolValue
}

/** 成功值 → 模型可见文本（逐会话/汇总/不可得三段机械产物整包投喂——归因解读归技能侧） */
function renderAuditResult(
  args: AuditEfficiencyArgs,
  value: AuditEfficiencyToolValue,
): readonly { readonly type: 'text'; readonly text: string }[] {
  if (isForgeToolFailure(value)) return [...formatFailure(value)]
  const scopeLine =
    args.slug !== undefined
      ? `container ${args.slug}`
      : args.session_ids !== undefined
        ? `${args.session_ids.length} session(s)`
        : 'no scope given'
  return [
    {
      type: 'text',
      text: `✓ audit_efficiency (${scopeLine})\n${JSON.stringify(value)}`,
    },
  ]
}

/** 执行体依赖（依赖注入——会话读取缝与任务域读面由装配组合根注入，本壳不直连） */
export interface AuditEfficiencyToolDeps {
  readonly verbDeps: TasksVerbDeps
  readonly resolveProjectKey: (exec: TaskToolExecFace) => string
  readonly readerOf: () => SessionReaderFace | undefined
}

export function createAuditEfficiencyTool(
  deps: AuditEfficiencyToolDeps,
): TaskToolDefinitionFace {
  return defineTool({
    name: TOOL,
    description:
      'Audit execution efficiency across sessions: read each session, fold its event log into mechanical metrics (wall-clock span, steps, LLM and tool time, sleep waits, token usage, per-tool groups, longest calls, repeated commands) and summarize across sessions (span vs active vs idle, top idle gaps, longest tool calls, most repeated commands). Give exactly one of slug (audit all sessions linked to the tasks of that container) or session_ids (audit exactly those sessions). top_n caps each detail list (default 10). Purely mechanical — no attribution, no file writes.',
    parameters: AUDIT_EFFICIENCY_PARAMETERS,
    output: {
      schema: AUDIT_EFFICIENCY_OUTPUT_SPEC,
      render(args, value) {
        return [...renderAuditResult(args, value)]
      },
    },
    async execute(
      args: AuditEfficiencyArgs,
      exec: TaskToolExecFace,
    ): Promise<AuditEfficiencyToolValue> {
      return (await callToolFace(async () => {
        const scope = auditScopeOf(args)
        const request: AuditRequest =
          scope.kind === 'by-slug'
            ? { kind: 'by-slug', slug: scope.slug }
            : { kind: 'by-ids', sessionIds: scope.sessionIds }
        const outcome = await readAuditSessions(deps, {
          projectKey: deps.resolveProjectKey(exec),
          request,
          topN: scope.topN,
        })
        return outcome.kind === 'service-unavailable'
          ? serviceUnavailableValue()
          : auditValueOf(outcome)
      })) as AuditEfficiencyToolValue
    },
  }) as TaskToolDefinitionFace
}
