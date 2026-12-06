// bug 五 tool 定义（plugin-project bug 写径/读径 agent tool 面——fix-bug 两阶段落库的
// 官方宿主挂载缝）：record_bug / resolve_bug / update_bug 三写径 + get_bug / list_bugs 两读径，
// 薄封装消费本插件 forge.bugs 服务缝（BugsServicePort）。camelCase 旧定义（packages/plugin-forge
// src/tools/record-bug.ts 等）为旧宿主形态，本文件为官方 harness 迁移正本：
// - 注册名 snake_case（官方宿主注册名惯例——task-loop tools 同刻度；worker allowlist
//   WORKER_BUG_ESSENTIAL_TOOLS 名词即本面 record_bug/resolve_bug/get_bug/list_bugs——
//   update_bug 仅主会话，不进 worker allowlist）。
// - 身份/归属解析下沉执行点：report/fix session id = 执行会话（键缺席降级缺席）；
//   projectId = 装配注入 resolver（cwd → projects 行派生）；reporter/fixer/证据反查
//   = 服务端 git 解析径（service.ts 承载）。
// - typed 服务错误原样抛出（harness tool error 面自解释——task-loop 工具族同口径；
//   失败 DTO 转写面为旧宿主 callToolFace 形态，本面不复制）——output.schema 只有成功支。
// - source_task_id 注入径归 task-loop 派发上下文（worker 来源任务注册表），本插件
//   跨包不可达——键恒缺席（候选检索 container_slug 直比降级，standalone 同语义）。
// - 定义机械（AGENTS §1.10）：经官方 @deepseek-ai/dsh-tools 的 defineTool 定义——入参由
//   parameters 作者方言推导（InferArgs），返回值由 output.schema（ValueSchemaSpec 方言）
//   推导（InferValue）；成功支顶层 additionalProperties:false，全部嵌套 object 节点显式
//   additionalProperties:true（bug 卡片方言版 schema 本文件内单源——lib/api dto 常量不动）。
// - 入参形状收窄归官方前置校验（ToolArgsError 拒，执行体不触达）；方言表达不了的校验
//   留在执行点：必填串非空（record/resolve/update/get 的必填键）、list_bugs 的
//   offset/limit 非负整数与 status/sort 词表、resolve_bug 无（outcome 词表由 enum 承担）。
import {
  defineTool,
  type InferArgs,
  type InferValue,
} from '@deepseek-ai/dsh-tools'
import type { BugsServicePort } from '@dsh-forge/lib-api/ports'
import { BUG_STATUSES } from '@dsh-forge/lib-api/dto/bugs'
import { ToolArgsError } from '@dsh-forge/lib-api/tools/args'
import type { BugToolExecFace, BugProjectIdResolver } from './session.js'
import {
  optionalSessionId,
  requireProjectId,
  sessionContextOf,
} from './session.js'

const BUG_SORTS = ['active', 'created'] as const

/** 工具面依赖缝：forge.bugs 服务惰性现查（AGENTS 1.6——调用期求值不缓存；装配降级态
 *  可返 undefined——执行点 typed 拒自解释）+ cwd → projectId */
export interface BugToolsDeps {
  readonly bugs: () => BugsServicePort | undefined
  readonly resolveProjectId: BugProjectIdResolver
}

/** 服务缝现查（降级态 = 明确拒——不静默） */
function bugsOf(deps: BugToolsDeps): BugsServicePort {
  const bugs = deps.bugs()
  if (bugs === undefined)
    throw new Error(
      'bug ledger service unavailable (project bugs seam degraded)',
    )
  return bugs
}

/** 空串视为缺省（方言外语义——optionalString 旧语义保真：agent 常见空串噪声归缺席） */
function emptyAsUndefined(v: string | undefined): string | undefined {
  return v === '' ? undefined : v
}

/** 必填串非空守卫（方言表达不了的约束——requiredString 旧语义保真，仅空串校验） */
function nonEmpty(v: string, key: string, tool: string): string {
  if (v === '')
    throw new ToolArgsError(`${tool}: ${key} must be a non-empty string`)
  return v
}

/** 行文本投影助手（键值行——值缺席键省略） */
function kvOf(
  entries: readonly (readonly [string, string | undefined])[],
): readonly string[] {
  return entries
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `- ${k}: ${v}`)
}

// ── bug 卡片方言版 schema（bug-tools.ts 内单源——25 键镜像 BugCard 本体；嵌套 object
//    节点显式 additionalProperties:true（顶层严格、嵌套不剥键），required 随键标注。
//    properties 以零参函数承载——同一 output.schema 内两处引用（card 与 chain.entries）
//    不触守门 lint 的 identifier 循环引用判据，类型仍按 const 字面量推导） ──

function bugCardProperties() {
  return {
    bugId: {
      type: 'string',
      required: true,
      description: 'uuid proxy key (resolveBug 回填引用锚).',
    },
    summary: {
      type: 'string',
      required: true,
      description: 'One-line summary (max 50 chars).',
    },
    bugDesc: {
      type: 'string',
      required: true,
      description: 'Bug: full description of the defect.',
    },
    triggerDesc: {
      type: 'string',
      required: true,
      description: 'Trigger: reproduction steps / input.',
    },
    expected: {
      type: 'string',
      required: true,
      description: 'Expected: correct behavior.',
    },
    actual: {
      type: 'string',
      required: true,
      description: 'Actual: observed behavior.',
    },
    suspected: {
      type: 'string',
      description:
        'Suspected location (file:line) — repair lead for open records.',
    },
    errorType: {
      type: 'string',
      description: 'Free-form error type label (stats dimension).',
    },
    bugStatus: {
      type: 'string',
      required: true,
      description: "'open' | 'fixed' | 'unresolved' | 'closed'.",
    },
    commitHash: {
      type: 'string',
      description: 'fixed evidence (atomic commit hash anchor).',
    },
    worktree: {
      type: 'string',
      description: 'fixed evidence (hash-anchored reverse lookup).',
    },
    branch: {
      type: 'string',
      description: 'fixed evidence (hash-anchored reverse lookup).',
    },
    unresolvedReason: {
      type: 'string',
      description: 'unresolved backfill cause (HARD-GATE stop).',
    },
    fixApproach: {
      type: 'string',
      description:
        'Adopted fix approach summary (fixed backfill — ledger review surface).',
    },
    sourceTaskId: {
      type: 'string',
      description:
        'coding-fix delegating source task (absent on standalone paths).',
    },
    reportSessionId: {
      type: 'string',
      description: 'Registering (executing) session.',
    },
    fixSessionId: {
      type: 'string',
      description: 'Fixing session (written on fixed backfill).',
    },
    reporter: {
      type: 'string',
      required: true,
      description:
        'Server-resolved git identity (user.name, fallback user.email).',
    },
    recurrenceOf: {
      type: 'string',
      description:
        'Recurrence-chain predecessor bug_id (absent on chain roots).',
    },
    closeKind: {
      type: 'string',
      description:
        "closed close kind: 'not-a-bug' | 'duplicate' | 'wont-fix' (absent on non-closed rows).",
    },
    closeReason: {
      type: 'string',
      description:
        'closed close reason (required at close; absent on non-closed rows).',
    },
    duplicateOf: {
      type: 'string',
      description:
        'duplicate-close target bug_id (closed(duplicate) only; absent otherwise).',
    },
    fixer: {
      type: 'string',
      description: 'Server-resolved fixer git identity (fixed backfill).',
    },
    createdAt: {
      type: 'string',
      required: true,
      description: 'Registration time (ISO-8601).',
    },
    updatedAt: {
      type: 'string',
      required: true,
      description:
        'Backfill time (ISO-8601; equals createdAt until backfilled).',
    },
  } as const
}

/** bug 卡片节点（属性位——required: true 随节点标注；不可作数组 items 用——items 位不容 required） */
const BUG_CARD_SCHEMA = {
  type: 'object',
  additionalProperties: true,
  required: true,
  properties: bugCardProperties(),
  description:
    'Full BugCard (single-table row projection; absent keys = NULL columns).',
} as const

/** bug 卡片行值类型（渲染/执行共用——属性位推导） */
type BugCardRow = InferValue<typeof BUG_CARD_SCHEMA>

// ── record_bug ──

const RECORD_BUG_OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    card: BUG_CARD_SCHEMA,
    errorTypeSuggestions: {
      type: 'array',
      required: true,
      items: { type: 'string' },
      description:
        'Distinct errorType labels already in the ledger (most frequent first, capped) — reference vocabulary only: reuse an existing close label; coin a new one only when none fits.',
    },
  },
} as const

type RecordBugToolValue = InferValue<typeof RECORD_BUG_OUTPUT_SCHEMA>

const RECORD_BUG_PARAMETERS = {
  summary: {
    type: 'string',
    required: true,
    description:
      'One-line summary, max 50 chars; longer summaries are rejected.',
  },
  bug_desc: {
    type: 'string',
    required: true,
    description: 'Bug: full description of the defect.',
  },
  trigger_desc: {
    type: 'string',
    required: true,
    description: 'Trigger: reproduction steps / input.',
  },
  expected: {
    type: 'string',
    required: true,
    description: 'Expected: correct behavior.',
  },
  actual: {
    type: 'string',
    required: true,
    description: 'Actual: observed behavior.',
  },
  suspected: {
    type: 'string',
    description:
      'Suspected location (file:line) — optional repair lead for open records.',
  },
  error_type: {
    type: 'string',
    description:
      'Free-form error type label — optional stats dimension. Reuse an existing ledger label first; avoid synonym variants.',
  },
  recurrence_of: {
    type: 'string',
    description:
      'Recurrence-chain predecessor bug_id of the SAME problem (omit on first occurrence; dangling reference is rejected).',
  },
} as const

type RecordBugToolArgs = InferArgs<typeof RECORD_BUG_PARAMETERS>

function renderRecordBug(
  value: RecordBugToolValue,
): { type: 'text'; text: string }[] {
  return [
    {
      type: 'text',
      text: [
        `✓ Bug registered (open) — ${value.card.summary}`,
        ...cardLinesOf(value.card),
        ...(value.errorTypeSuggestions.length > 0
          ? [
              `- errorTypeSuggestions (reuse first): ${value.errorTypeSuggestions.join(', ')}`,
            ]
          : []),
      ].join('\n'),
    },
  ]
}

function createRecordBugTool(deps: BugToolsDeps) {
  return defineTool({
    name: 'record_bug',
    description:
      'Register a bug in the forge bug ledger (lands an open record and returns its bug_id). Submit semantic fields only: a one-line summary (max 50 chars — longer is rejected), the five Bug Summary fields (bug_desc / trigger_desc / expected / actual; suspected location and error_type optional), and an optional recurrence_of predecessor bug_id when this is a recurrence of a known problem (omit on first occurrence; use list_bugs to find candidates). error_type discipline: the response carries errorTypeSuggestions — reuse an existing semantically-close label first; coin a new label only when none fits; avoid synonym variants. Identity and repo state are resolved server-side (reporter from git config, report session from the executing session). Use at diagnosis time per the fix-bug flow; backfill the outcome later via resolve_bug.',
    parameters: RECORD_BUG_PARAMETERS,
    output: {
      schema: RECORD_BUG_OUTPUT_SCHEMA,
      render(_args, value) {
        return renderRecordBug(value)
      },
    },
    async execute(
      args: RecordBugToolArgs,
      exec: BugToolExecFace,
    ): Promise<RecordBugToolValue> {
      const session = sessionContextOf(exec)
      const projectId = await requireProjectId(deps.resolveProjectId, session)
      const suspected = emptyAsUndefined(args.suspected)
      const errorType = emptyAsUndefined(args.error_type)
      const recurrenceOf = emptyAsUndefined(args.recurrence_of)
      const sessionId = optionalSessionId(session)
      const res = await bugsOf(deps).registerBug({
        projectId,
        summary: nonEmpty(args.summary, 'summary', 'record_bug'),
        bugDesc: nonEmpty(args.bug_desc, 'bug_desc', 'record_bug'),
        triggerDesc: nonEmpty(args.trigger_desc, 'trigger_desc', 'record_bug'),
        expected: nonEmpty(args.expected, 'expected', 'record_bug'),
        actual: nonEmpty(args.actual, 'actual', 'record_bug'),
        ...(suspected !== undefined ? { suspected } : {}),
        ...(errorType !== undefined ? { errorType } : {}),
        ...(recurrenceOf !== undefined ? { recurrenceOf } : {}),
        ...(sessionId !== undefined ? { reportSessionId: sessionId } : {}),
      })
      return {
        card: { ...res.card },
        errorTypeSuggestions: [...res.errorTypeSuggestions],
      }
    },
  })
}

// ── resolve_bug ──

const RESOLVE_BUG_OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: { card: BUG_CARD_SCHEMA },
} as const

type ResolveBugToolValue = InferValue<typeof RESOLVE_BUG_OUTPUT_SCHEMA>

function renderResolveBug(
  value: ResolveBugToolValue,
): { type: 'text'; text: string }[] {
  const card = value.card
  return [
    {
      type: 'text',
      text: [
        `✓ Bug backfilled (${card.bugStatus}) — ${card.summary}`,
        ...cardLinesOf(card),
      ].join('\n'),
    },
  ]
}

const RESOLVE_BUG_PARAMETERS = {
  bug_id: {
    type: 'string',
    required: true,
    description: 'Bug id returned by record_bug.',
  },
  outcome: {
    type: 'string',
    enum: ['fixed', 'unresolved', 'closed'] as const,
    required: true,
    description: "'fixed' | 'unresolved' | 'closed'.",
  },
  commit_hash: {
    type: 'string',
    description:
      'fixed: atomic commit hash (git rev-parse HEAD right after the commit).',
  },
  unresolved_reason: {
    type: 'string',
    description:
      'unresolved: why the bug could not be reproduced / fixed (HARD-GATE stop reason).',
  },
  fix_approach: {
    type: 'string',
    description:
      'fixed: adopted fix approach summary (what was fixed, why this approach; recurrence families additionally need the coverage: / anchor: protocol lines).',
  },
  close_kind: {
    type: 'string',
    description:
      "closed: close kind — 'not-a-bug' | 'duplicate' | 'wont-fix' (required with outcome 'closed').",
  },
  close_reason: {
    type: 'string',
    description:
      "closed: why the bug is closed (required with outcome 'closed').",
  },
  duplicate_of: {
    type: 'string',
    description:
      "closed with close_kind 'duplicate': the target bug_id this duplicates (must exist, be non-closed, not self).",
  },
} as const

type ResolveBugToolArgs = InferArgs<typeof RESOLVE_BUG_PARAMETERS>

function createResolveBugTool(deps: BugToolsDeps) {
  return defineTool({
    name: 'resolve_bug',
    description:
      "Backfill the terminal state of a registered bug (open → fixed | unresolved | closed, one-way; terminal states never migrate again). For 'fixed': commit_hash is required — capture it right after the fix+tests atomic commit (git rev-parse HEAD — the concurrency-safe anchor; the server reverse-looks-up worktree/branch from it) and provide fix_approach (what was fixed and why this approach — the ledger review surface). For 'unresolved': unresolved_reason is required (the reason the bug could not be reproduced — HARD-GATE stop). For 'closed' (not a code defect, won't fix, or duplicate): close_kind ∈ {not-a-bug, duplicate, wont-fix} and close_reason are required — no commit_hash needed; close_kind=duplicate additionally requires duplicate_of pointing at an existing, non-closed, non-self bug (no cascade when the target later closes). Fixer identity is resolved server-side. Use after the fix lands per the fix-bug flow, referencing the bug_id returned by record_bug.",
    parameters: RESOLVE_BUG_PARAMETERS,
    output: {
      schema: RESOLVE_BUG_OUTPUT_SCHEMA,
      render(_args, value) {
        return renderResolveBug(value)
      },
    },
    async execute(
      args: ResolveBugToolArgs,
      exec: BugToolExecFace,
    ): Promise<ResolveBugToolValue> {
      const session = sessionContextOf(exec)
      const projectId = await requireProjectId(deps.resolveProjectId, session)
      const sessionId = optionalSessionId(session)
      const commitHash = emptyAsUndefined(args.commit_hash)
      const unresolvedReason = emptyAsUndefined(args.unresolved_reason)
      const fixApproach = emptyAsUndefined(args.fix_approach)
      const closeKind = emptyAsUndefined(args.close_kind)
      const closeReason = emptyAsUndefined(args.close_reason)
      const duplicateOf = emptyAsUndefined(args.duplicate_of)
      const card = await bugsOf(deps).resolveBug({
        projectId,
        bugId: nonEmpty(args.bug_id, 'bug_id', 'resolve_bug'),
        outcome: args.outcome,
        ...(commitHash !== undefined ? { commitHash } : {}),
        ...(unresolvedReason !== undefined ? { unresolvedReason } : {}),
        ...(fixApproach !== undefined ? { fixApproach } : {}),
        ...(closeKind !== undefined
          ? { closeKind: closeKind as 'not-a-bug' | 'duplicate' | 'wont-fix' }
          : {}),
        ...(closeReason !== undefined ? { closeReason } : {}),
        ...(duplicateOf !== undefined ? { duplicateOf } : {}),
        ...(sessionId !== undefined ? { fixSessionId: sessionId } : {}),
      })
      return { card: { ...card } }
    },
  })
}

// ── update_bug ──

const UPDATE_BUG_OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: { card: BUG_CARD_SCHEMA },
} as const

type UpdateBugToolValue = InferValue<typeof UPDATE_BUG_OUTPUT_SCHEMA>

function renderUpdateBug(
  value: UpdateBugToolValue,
): { type: 'text'; text: string }[] {
  const card = value.card
  return [
    {
      type: 'text',
      text: [
        `✓ Bug updated (${card.bugStatus}) — ${card.summary}`,
        ...cardLinesOf(card),
      ].join('\n'),
    },
  ]
}

const UPDATE_BUG_PARAMETERS = {
  bug_id: {
    type: 'string',
    required: true,
    description: 'Bug id returned by record_bug.',
  },
  note: {
    type: 'string',
    required: true,
    description: 'REQUIRED — why this revision (recorded in bug_revisions).',
  },
  summary: {
    type: 'string',
    description: 'Full replacement; max 50 chars. Omit = unchanged.',
  },
  bug_desc: {
    type: 'string',
    description: 'Full replacement. Omit = unchanged.',
  },
  trigger_desc: {
    type: 'string',
    description: 'Full replacement. Omit = unchanged.',
  },
  expected: {
    type: 'string',
    description: 'Full replacement. Omit = unchanged.',
  },
  actual: {
    type: 'string',
    description:
      'Appended as a timestamped section (original text preserved). Omit = unchanged.',
  },
  suspected: {
    type: 'string',
    description:
      'Appended as a timestamped section; empty string clears. Omit = unchanged.',
  },
  error_type: {
    type: 'string',
    description: 'Full replacement; empty string clears. Omit = unchanged.',
  },
  recurrence_of: {
    type: 'string',
    description:
      'Re-point to another bug_id (dangling rejected); empty string unlinks. Omit = unchanged.',
  },
} as const

type UpdateBugToolArgs = InferArgs<typeof UPDATE_BUG_PARAMETERS>

function createUpdateBugTool(deps: BugToolsDeps) {
  return defineTool({
    name: 'update_bug',
    description:
      'Revise a registered bug while it is still open (post-registration cognitive update; main-session only). Settable fields: summary / bug_desc / trigger_desc / expected (full replacement), actual / suspected (APPENDED as a timestamped section — original text preserved; pass empty string to clear suspected), error_type (empty string clears), recurrence_of (another bug_id to re-point the chain, empty string to unlink). note is REQUIRED — why the revision. Terminal rows (fixed/unresolved/closed) are frozen — rejected. bug_status goes through resolve_bug, not here. Each revision is recorded in bug_revisions (fields_changed + note; session resolved server-side).',
    parameters: UPDATE_BUG_PARAMETERS,
    output: {
      schema: UPDATE_BUG_OUTPUT_SCHEMA,
      render(_args, value) {
        return renderUpdateBug(value)
      },
    },
    async execute(
      args: UpdateBugToolArgs,
      exec: BugToolExecFace,
    ): Promise<UpdateBugToolValue> {
      const session = sessionContextOf(exec)
      const projectId = await requireProjectId(deps.resolveProjectId, session)
      const sessionId = optionalSessionId(session)
      // 空串语义分野（方言外语义保真）：替换字段空串 = 缺省（unchanged）；clearable 三键
      // 空串 = 置空/摘链（suspected 清空、error_type 清空、recurrence_of 摘链）
      const summary = emptyAsUndefined(args.summary)
      const bugDesc = emptyAsUndefined(args.bug_desc)
      const triggerDesc = emptyAsUndefined(args.trigger_desc)
      const expected = emptyAsUndefined(args.expected)
      const actual = emptyAsUndefined(args.actual)
      const card = await bugsOf(deps).updateBug(
        {
          projectId,
          bugId: nonEmpty(args.bug_id, 'bug_id', 'update_bug'),
          note: nonEmpty(args.note, 'note', 'update_bug'),
          ...(summary !== undefined ? { summary } : {}),
          ...(bugDesc !== undefined ? { bugDesc } : {}),
          ...(triggerDesc !== undefined ? { triggerDesc } : {}),
          ...(expected !== undefined ? { expected } : {}),
          ...(actual !== undefined ? { actual } : {}),
          ...(args.suspected !== undefined
            ? { suspected: args.suspected }
            : {}),
          ...(args.error_type !== undefined
            ? { errorType: args.error_type }
            : {}),
          ...(args.recurrence_of !== undefined
            ? {
                recurrenceOf:
                  args.recurrence_of === '' ? null : args.recurrence_of,
              }
            : {}),
        },
        ...(sessionId !== undefined ? [{ sessionId }] : []),
      )
      return { card: { ...card } }
    },
  })
}

// ── get_bug ──

/** bug_revisions 修正留痕行方言属性（镜像 BugRevision 本体） */
const BUG_REVISION_PROPERTIES = {
  bugId: {
    type: 'string',
    required: true,
    description: 'Bug id this revision trail belongs to.',
  },
  revisedAt: {
    type: 'string',
    required: true,
    description: 'Revision time (ISO-8601).',
  },
  revisionSeq: {
    type: 'integer',
    required: true,
    description: 'Ascending revision number within the bug.',
  },
  fieldsChangedJson: {
    type: 'string',
    required: true,
    description:
      'Changed-fields JSON (appended fields record before → after; replaced fields record the full diff).',
  },
  note: { type: 'string', required: true, description: 'Why this revision.' },
  sessionId: {
    type: 'string',
    description: 'Executing session (server-resolved; optional).',
  },
} as const

const GET_BUG_OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    card: BUG_CARD_SCHEMA,
    chain: {
      type: 'object',
      additionalProperties: true,
      description:
        'Recurrence-chain context (present only when the bug sits on a chain).',
      properties: {
        entries: {
          type: 'array',
          required: true,
          items: {
            type: 'object',
            additionalProperties: true,
            properties: bugCardProperties(),
            description:
              'Chain entries in chronological order (chain root first).',
          },
          description: 'Chain cards, chain root first.',
        },
        currentIndex: {
          type: 'number',
          required: true,
          description: "This bug's 0-based position on the chain.",
        },
        length: {
          type: 'number',
          required: true,
          description: 'Chain length (recurrence count = length - 1).',
        },
        rootBugId: {
          type: 'string',
          required: true,
          description: 'Chain root bug_id.',
        },
      },
    },
    revisions: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: true,
        properties: BUG_REVISION_PROPERTIES,
        description: 'One bug_revisions trail row.',
      },
      description:
        'Full bug_revisions trail (revision_seq ascending; empty = no revisions).',
    },
    duplicateTargetClosed: {
      type: 'string',
      description:
        'duplicate-of target bug_id that has since closed (present only on closed(duplicate) rows whose target is now closed — the close does not cascade).',
    },
  },
} as const

type GetBugToolValue = InferValue<typeof GET_BUG_OUTPUT_SCHEMA>

/** get_bug 全文字段行（读面补全文——spec §3.3：不止卡片头） */
function bugDetailLinesOf(c: BugCardRow): readonly string[] {
  return kvOf([
    ['bug_desc', c.bugDesc],
    ['trigger_desc', c.triggerDesc],
    ['expected', c.expected],
    ['actual', c.actual],
    ['fix_approach', c.fixApproach],
    ['unresolved_reason', c.unresolvedReason],
    ['close_reason', c.closeReason],
  ])
}

function cardLinesOf(c: BugCardRow): readonly string[] {
  return kvOf([
    ['bugId', c.bugId],
    ['status', c.bugStatus],
    ['errorType', c.errorType],
    ['suspected', c.suspected],
    ['commitHash', c.commitHash],
    ['fixer', c.fixer],
    ['recurrenceOf', c.recurrenceOf],
  ])
}

function renderGetBug(
  value: GetBugToolValue,
): { type: 'text'; text: string }[] {
  const chain =
    value.chain === undefined
      ? []
      : [
          `- chain: length ${value.chain.length}, position ${value.chain.currentIndex}, root ${value.chain.rootBugId}`,
        ]
  const duplicate =
    value.duplicateTargetClosed === undefined
      ? []
      : [
          `- duplicate target closed: ${value.duplicateTargetClosed}（目标已 closed——关闭不级联，复核以本条与目标各自状态为准）`,
        ]
  const revisions =
    value.revisions === undefined || value.revisions.length === 0
      ? ['- revisions: none']
      : value.revisions.map(
          (r) =>
            `- revision_seq: ${r.revisionSeq}, revised_at: ${r.revisedAt}, fields_changed: ${r.fieldsChangedJson}, note: ${r.note}`,
        )
  return [
    {
      type: 'text',
      text: [
        `✓ Bug fetched — ${value.card.summary}`,
        ...cardLinesOf(value.card),
        ...bugDetailLinesOf(value.card),
        ...chain,
        ...duplicate,
        ...revisions,
      ].join('\n'),
    },
  ]
}

const GET_BUG_PARAMETERS = {
  bug_id: {
    type: 'string',
    required: true,
    description:
      'Bug id (from list_bugs rows, record_bug results, or dispatch brief chain candidates).',
  },
} as const

type GetBugToolArgs = InferArgs<typeof GET_BUG_PARAMETERS>

function createGetBugTool(deps: BugToolsDeps) {
  return defineTool({
    name: 'get_bug',
    description:
      'Fetch one bug by bug_id: the full BugCard plus its recurrence-chain context (when the bug sits on a chain — chronological entries, this bug position, chain length, root bug_id). Coding-fix workers use it for deep chain inspection before record_bug (to pick the correct recurrence_of predecessor) and to read prior fix approaches; the main agent uses it for ledger deep-dives. Unknown bug_id is rejected.',
    parameters: GET_BUG_PARAMETERS,
    output: {
      schema: GET_BUG_OUTPUT_SCHEMA,
      render(_args, value) {
        return renderGetBug(value)
      },
    },
    async execute(
      args: GetBugToolArgs,
      exec: BugToolExecFace,
    ): Promise<GetBugToolValue> {
      const session = sessionContextOf(exec)
      const projectId = await requireProjectId(deps.resolveProjectId, session)
      const res = await bugsOf(deps).getBug({
        projectId,
        bugId: nonEmpty(args.bug_id, 'bug_id', 'get_bug'),
      })
      const value: GetBugToolValue = {
        card: { ...res.card },
        ...(res.chain !== undefined
          ? {
              chain: {
                ...res.chain,
                entries: res.chain.entries.map((e) => ({ ...e })),
              },
            }
          : {}),
        ...(res.revisions !== undefined
          ? { revisions: res.revisions.map((r) => ({ ...r })) }
          : {}),
      }
      // duplicate 目标已 closed 读面标注（目标后续 closed 不级联——get_bug 现查目标态；
      // 悬空/异常 fail-soft 不标注——约束在 close 写径已闸）
      if (
        res.card.closeKind === 'duplicate' &&
        res.card.duplicateOf !== undefined
      ) {
        try {
          const target = await bugsOf(deps).getBug({
            projectId,
            bugId: res.card.duplicateOf,
          })
          if (target.card.bugStatus === 'closed')
            return { ...value, duplicateTargetClosed: res.card.duplicateOf }
        } catch {
          // 目标读失败（悬空/跨项目）→ 不标注（fail-soft）
        }
      }
      return value
    },
  })
}

// ── list_bugs ──

const LIST_BUGS_OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    cards: {
      type: 'array',
      required: true,
      items: {
        type: 'object',
        additionalProperties: true,
        properties: bugCardProperties(),
        description: 'Matching bug card.',
      },
      description:
        'Matching bug cards in service order (active-first by default).',
    },
  },
} as const

type ListBugsToolValue = InferValue<typeof LIST_BUGS_OUTPUT_SCHEMA>

function renderListBugs(
  value: ListBugsToolValue,
): { type: 'text'; text: string }[] {
  const cards = value.cards
  const lines =
    cards.length === 0
      ? ['(no matching bugs)']
      : cards.map(
          (c) =>
            `- ${c.bugId} [${c.bugStatus}] ${c.summary}${c.errorType !== undefined ? ` (${c.errorType})` : ''}`,
        )
  return [
    {
      type: 'text',
      text: [`✓ ${cards.length} bug(s) matched`, ...lines].join('\n'),
    },
  ]
}

const LIST_BUGS_PARAMETERS = {
  search: {
    type: 'string',
    description:
      'Free-text keyword (substring hit on any of the seven text fields plus close_reason/duplicate_of); omitted = no filter.',
  },
  status: {
    type: 'array',
    items: { type: 'string' },
    description:
      'Status chips filter (subset of open/fixed/unresolved/closed); empty or omitted = all.',
  },
  sort: {
    type: 'string',
    description: 'active = non-terminal first / created = newest first.',
  },
  offset: { type: 'number', description: 'Pagination offset (default 0).' },
  limit: { type: 'number', description: 'Page size (omitted = full result).' },
} as const

type ListBugsToolArgs = InferArgs<typeof LIST_BUGS_PARAMETERS>

function createListBugsTool(deps: BugToolsDeps) {
  return defineTool({
    name: 'list_bugs',
    description:
      'List bug ledger cards (main agent read face). search does case-insensitive substring matching over the seven text fields (summary / bug_desc / trigger_desc / expected / actual / error_type / suspected location) plus close_reason / duplicate_of and status labels; status filters by open/fixed/unresolved/closed; sort = active (non-terminal first; all terminal states — fixed/unresolved/closed — rank last) | created (newest first); offset/limit paginate server-side after sorting. Use to survey the ledger and to find recurrence-chain candidates before record_bug (pass the found bug_id as recurrence_of).',
    parameters: LIST_BUGS_PARAMETERS,
    output: {
      schema: LIST_BUGS_OUTPUT_SCHEMA,
      render(_args, value) {
        return renderListBugs(value)
      },
    },
    async execute(
      args: ListBugsToolArgs,
      exec: BugToolExecFace,
    ): Promise<ListBugsToolValue> {
      const session = sessionContextOf(exec)
      const projectId = await requireProjectId(deps.resolveProjectId, session)
      // 方言外约束（执行点保留——schema 方言表达不了）：status/sort 词表 + offset/limit 非负整数
      const search = emptyAsUndefined(args.search)
      const status = args.status
      if (
        status !== undefined &&
        status.some((e) => !(BUG_STATUSES as readonly string[]).includes(e))
      ) {
        throw new Error(
          'list_bugs: status must only contain [open, fixed, unresolved, closed]',
        )
      }
      const sort = emptyAsUndefined(args.sort)
      if (
        sort !== undefined &&
        !(BUG_SORTS as readonly string[]).includes(sort)
      ) {
        throw new Error('list_bugs: sort must be one of [active, created]')
      }
      for (const [key, v] of [
        ['offset', args.offset],
        ['limit', args.limit],
      ] as const) {
        if (v !== undefined && (!Number.isInteger(v) || v < 0)) {
          throw new Error(`list_bugs: ${key} must be a non-negative integer`)
        }
      }
      const cards = await bugsOf(deps).listBugs({
        projectId,
        ...(search !== undefined ? { search } : {}),
        ...(status !== undefined
          ? { status: status as (typeof BUG_STATUSES)[number][] }
          : {}),
        ...(sort !== undefined
          ? { sort: sort as (typeof BUG_SORTS)[number] }
          : {}),
        ...(args.offset !== undefined ? { offset: args.offset } : {}),
        ...(args.limit !== undefined ? { limit: args.limit } : {}),
      })
      return { cards: cards.map((c) => ({ ...c })) }
    },
  })
}

/** bug 工具族装配（五员单源——注册缝逐枚消费；update_bug 仅主会话，不入 worker allowlist） */
export function createBugTools(deps: BugToolsDeps) {
  return [
    createRecordBugTool(deps),
    createResolveBugTool(deps),
    createUpdateBugTool(deps),
    createGetBugTool(deps),
    createListBugsTool(deps),
  ]
}
