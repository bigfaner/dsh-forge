// submitTask tool（plugin-task-loop 1.12——task-tools-redesign 阶段一入参面收口 28→14；
// task-tools-card-query Goal #2——facets 顶层入参退役（交付档位改读任务定义 tiers 列））：顶层入参恰 13 项
// （slug/local_id/result/summary/gate/ac_results/files/evidence/evidence_debt/blocked/
// key_decisions/commit_hash/notes），必填前三；退役参数
// （gate_* 平铺、tests_passed/tests_failed/coverage、runtime_evidence_*、
// evidence_debt_suite/specs/note、files_created/files_modified、reason、
// block_classification_*、facets（交付档位现归 tiers 列）等）全部移出 schema——不做旧参数兼容。
// 服务端能算的不让 agent 报：ac_results 项只带 {met, evidence?}，判据原文由工具层按
// 任务定义同序补齐（条数不等即拒，省略按 0 条计）；files = {created, modified, removed}
// 三组，落库 evidence_json.files = created+modified 有序并集去掉 removed（工具层派生）。
// gate/blocked/evidence/evidence_debt 各归一个对象；evidence 与 evidence_debt 可并存
// （design「交付档位统一」§4——debt 覆盖 e2e 档，evidence.tiers 承载集成/单元测试路径）。
// 证据真实性门（bug faf0ca57① 口径收口）：在场性核验只针对 evidence.artifacts；
// ac_results[].evidence 为叙述文本，不再做路径识别核验。evidence.face 值域收窄为
// ui | public-api（真机取证所属档）；结算门不含任何测试文件名模式（档位门改逐档
// tiers 分组核对，命名判定退役）。
// 定位 = 域动词薄封装：submitTask（submit.ts，双门 + 单事务两写单源），域动词签名与
// 旧形状不变（循环内部仍以旧形状调用）。
// 定义机械（AGENTS §1.10）：经官方 @deepseek-ai/dsh-tools 的 defineTool 定义——入参由
// parameters 作者方言推导，返回值由 output.schema（ValueSchemaSpec 方言）推导；成功支
// 顶层 additionalProperties:false，失败支经 lib-api tool-failure-spec 单源包裹。方言外的
// coverage 0–1 上下界不入 schema（作者方言无 minimum/maximum），留执行点 gateOf 拒。
// 入参根开放（作者方言隐式）：未知键由注册缝丢弃层过滤（spec 裁决），执行体不消费。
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
import { existsSync } from 'node:fs'
import { isAbsolute, resolve } from 'node:path'
import { resolveTaskRef } from '../domain/tasks/query.js'
import {
  submitTask,
  type SubmitTaskInput,
  type SubmitTaskResult,
} from '../domain/tasks/submit.js'
import type { TaskAcResult, TasksVerbDeps } from '../domain/tasks/types.js'
import {
  optionalFraction,
  optionalString,
  optionalStringArray,
  requiredString,
} from './args.js'
import type { TaskToolDefinitionFace, TaskToolExecFace } from './faces.js'
import type { ForgeDiagEmitFace } from '../faces.js'
import { sessionContextOf } from './session.js'
import { tryAdvanceSpecGoalsVia, type SpecStartFace } from './add-tasks.js'

const TOOL = 'submit_task'

/** 入参 schema（作者方言——提取常量供 InferArgs 推导执行体入参类型，值与内联字面量逐字相同） */
const SUBMIT_TASK_PARAMETERS = {
  slug: {
    type: 'string',
    required: true,
    description:
      'Container slug of the task being submitted (feature directory name or proposal slug).',
  },
  local_id: {
    type: 'string',
    required: true,
    description: 'Local id of the task being submitted.',
  },
  result: {
    type: 'string',
    required: true,
    enum: ['success', 'blocked'],
    description: 'Settlement verdict.',
  },
  summary: {
    type: 'string',
    description: 'One-line result sentence (required for result=success).',
  },
  gate: {
    type: 'object',
    additionalProperties: true,
    description:
      'Quality gate results — all four given together (all-or-none).',
    properties: {
      compile: { type: 'boolean', description: 'Type check / build passed.' },
      fmt: { type: 'boolean', description: 'Formatting passed.' },
      lint: { type: 'boolean', description: 'Lint passed.' },
      test: {
        type: 'boolean',
        description:
          'Tests passed (must be true for tasks with acceptance criteria).',
      },
      coverage: {
        type: 'number',
        description: 'Optional fraction of tests covered.',
      },
    },
  },
  ac_results: {
    type: 'array',
    description:
      "Acceptance-criterion verification results — same count and order as the task definition's criteria; each item {met, evidence?} with evidence a one-line proof (test/command + result; long output goes to disk, pass only the path). Do not restate criterion text — filled verbatim from the definition.",
    items: {
      type: 'object',
      additionalProperties: true,
      properties: {
        met: {
          type: 'boolean',
          required: true,
          description: 'Whether this criterion is verified.',
        },
        evidence: {
          type: 'string',
          description: 'One-line proof (test/command + result).',
        },
      },
    },
  },
  files: {
    type: 'object',
    additionalProperties: true,
    description:
      'Actually changed files, grouped; stored files are the ordered union of created+modified minus removed.',
    properties: {
      created: {
        type: 'array',
        items: { type: 'string' },
        description: 'Files created by this task.',
      },
      modified: {
        type: 'array',
        items: { type: 'string' },
        description: 'Files modified by this task.',
      },
      removed: {
        type: 'array',
        items: { type: 'string' },
        description: 'Files deleted by this task.',
      },
    },
  },
  evidence: {
    type: 'object',
    additionalProperties: true,
    description:
      'Runtime evidence, done form — the alternative to evidence_debt; may be combined with evidence_debt ' +
      '(debt covers the ui/public-api tier while tiers carries the test paths). e2e-observable tiers ' +
      '(ui/public-api): real-machine artifacts (screenshots/traces/logs) — the mechanical gate only checks ' +
      'artifacts presence, not content. internal-api → tiers.integration non-empty; function → tiers.unit ' +
      'non-empty; every tiers path must appear in artifacts.',
    properties: {
      face: {
        type: 'string',
        enum: ['ui', 'public-api'],
        description:
          'Primary runtime face the end consumer perceives — real-machine tier of this evidence.',
      },
      artifacts: {
        type: 'array',
        items: { type: 'string' },
        description:
          'Artifact paths (screenshots/logs/trace/test files) — every entry must exist on disk.',
      },
      tiers: {
        type: 'object',
        additionalProperties: true,
        description:
          'Delivery-tier test paths taken from artifacts — omitted groups count as empty.',
        properties: {
          integration: {
            type: 'array',
            items: { type: 'string' },
            description:
              'Integration test paths covering the changed surface (required non-empty when the card declares internal-api).',
          },
          unit: {
            type: 'array',
            items: { type: 'string' },
            description:
              'Unit test paths covering the changed surface (required non-empty when the card declares function).',
          },
        },
      },
      note: {
        type: 'string',
        description: 'Evidence method and environment notes.',
      },
    },
  },
  evidence_debt: {
    type: 'object',
    additionalProperties: true,
    description:
      'Owed real-machine e2e evidence declaration — settles now and auto-creates a dependent test-run debt task. ' +
      'Only accepted for cards whose definition tiers include ui or public-api; other tiers are rejected — ' +
      'attach evidence instead.',
    properties: {
      suite: {
        type: 'string',
        description: "e2e evidence-debt suite name (e.g. 'e2e').",
      },
      specs: {
        type: 'array',
        items: { type: 'string' },
        description:
          'Spec paths the owed e2e assertions cover (forward slashes).',
      },
      note: { type: 'string', description: 'What evidence is owed and why.' },
    },
  },
  blocked: {
    type: 'object',
    additionalProperties: true,
    description: 'Blocker payload (required for result=blocked).',
    properties: {
      reason: {
        type: 'string',
        description: 'Why the task is blocked (non-empty).',
      },
      kind: {
        type: 'string',
        enum: ['new-problem', 'same-family-recurrence'],
        description:
          'Root-cause classification: first occurrence vs recurrence of a known problem.',
      },
      recurrence_of: {
        type: 'string',
        description:
          'Predecessor bug_id from the ledger recurrence chain (same-family-recurrence).',
      },
    },
  },
  key_decisions: {
    type: 'array',
    items: { type: 'string' },
    description: 'Key decisions, split out of the summary.',
  },
  commit_hash: {
    type: 'string',
    description: 'Commit hash containing the change.',
  },
  notes: { type: 'string', description: 'Free-form notes.' },
} as const

/** 执行体入参类型（由 parameters 作者方言经官方 InferArgs 推导——不手写参数接口） */
type SubmitTaskArgs = InferArgs<typeof SUBMIT_TASK_PARAMETERS>

/** T2 归类 kind 合法集（blocked.kind 词表） */
const BLOCK_KINDS = ['new-problem', 'same-family-recurrence'] as const

type BlockKind = (typeof BLOCK_KINDS)[number]

/** 实际值描述（业务校验错误四要素之二：实际值/实际类型原样回显） */
function actualOf(v: unknown): string {
  if (v === undefined) return 'absent'
  if (typeof v === 'string') return JSON.stringify(v)
  if (v === null) return 'null'
  if (Array.isArray(v)) return 'array'
  if (typeof v === 'object') return 'object'
  return String(v)
}

/** 嵌套对象取值（非对象即拒——gate/files/evidence/evidence_debt/blocked 五对象共用） */
function objectAt(
  a: Record<string, unknown>,
  key: string,
  tool: string,
): Record<string, unknown> | undefined {
  const v = a[key]
  if (v === undefined) return undefined
  if (typeof v !== 'object' || v === null || Array.isArray(v)) {
    throw new Error(
      `${tool}: ${key} — expected an object (per schema type=object), got ${actualOf(v)}; ` +
        `pass ${key} as a JSON object with the keys declared in the schema`,
    )
  }
  return v as Record<string, unknown>
}

/** gate = {compile, fmt, lint, test, coverage?}：四布尔同给（all-or-none），coverage 0–1 可选。
 *  布尔形由 schema 前置校验承担（ToolArgsError）；all-or-none 与 coverage 0–1 为方言外约束，
 *  留执行点拒（AC） */
export function gateOf(
  a: Record<string, unknown>,
  tool = TOOL,
): SubmitTaskInput['gate'] {
  const g = objectAt(a, 'gate', tool)
  if (g === undefined) return undefined
  const compile = g.compile
  const fmt = g.fmt
  const lint = g.lint
  const test = g.test
  const coverage = optionalFraction(g, 'coverage', tool)
  const present = [compile, fmt, lint, test].filter((v) => v !== undefined)
  const given = present.length
  const allOrNone =
    `${tool}: gate.compile/gate.fmt/gate.lint/gate.test — expected all four gate booleans given together (all-or-none), ` +
    `got ${given} of 4; give gate.compile, gate.fmt, gate.lint and gate.test together, or omit the gate object entirely`
  if (present.length === 0) {
    if (coverage !== undefined) {
      throw new Error(
        `${tool}: gate.coverage — expected the four gate results given together, ` +
          `got gate.coverage without gate.compile/gate.fmt/gate.lint/gate.test; ` +
          `add all four gate booleans alongside gate.coverage, or drop gate.coverage`,
      )
    }
    throw new Error(allOrNone)
  }
  if (present.length !== 4) {
    throw new Error(allOrNone)
  }
  return {
    compile: compile === true,
    fmt: fmt === true,
    lint: lint === true,
    test: test === true,
    ...(coverage !== undefined ? { coverage } : {}),
  }
}

/**
 * blocked = {reason, kind, recurrence_of?}：result=blocked 必带（reason 非空 + kind 取词表）；
 * recurrence_of 仅随 kind 成组。result=success 带 blocked = 非法组合拒。
 */
export function blockedOf(
  a: Record<string, unknown>,
  result: 'success' | 'blocked',
  tool = TOOL,
):
  | (SubmitTaskInput['blockClassification'] & { readonly reason: string })
  | undefined {
  const b = objectAt(a, 'blocked', tool)
  if (b === undefined) return undefined
  if (result !== 'blocked') {
    throw new Error(
      `${tool}: result — expected result=blocked when blocked is given, got result=${result}; ` +
        `remove the blocked object, or resubmit with result=blocked`,
    )
  }
  const reason = optionalString(b, 'reason', tool)
  if (reason === undefined) {
    throw new Error(
      `${tool}: blocked.reason — expected a non-empty string (required for result=blocked), ` +
        `got ${actualOf(b['reason'])}; state the concrete blocker in blocked.reason`,
    )
  }
  // 词表由 schema enum 前置校验承担（ToolArgsError）——此处只承载「blocked 必带 kind」的
  // 成组语义（result=blocked 时 kind 必填，作者方言表达不了条件必填）
  const kind = b['kind']
  if (kind === undefined) {
    throw new Error(
      `${tool}: blocked.kind — expected one of [${BLOCK_KINDS.join(', ')}], got ${actualOf(b['kind'])}; ` +
        `set blocked.kind to a listed root-cause classification`,
    )
  }
  const recurrenceOf = optionalString(b, 'recurrence_of', tool)
  return {
    reason,
    kind: kind as BlockKind,
    ...(recurrenceOf !== undefined ? { recurrenceOf } : {}),
  }
}

/** files = {created[], modified[], removed[]} 三组解析（组缺席按空数组计） */
export function filesOf(
  a: Record<string, unknown>,
  tool = TOOL,
):
  | {
      readonly created: readonly string[]
      readonly modified: readonly string[]
      readonly removed: readonly string[]
    }
  | undefined {
  const f = objectAt(a, 'files', tool)
  if (f === undefined) return undefined
  const created = optionalStringArray(f, 'created', tool) ?? []
  const modified = optionalStringArray(f, 'modified', tool) ?? []
  const removed = optionalStringArray(f, 'removed', tool) ?? []
  return { created, modified, removed }
}

/** created+modified 有序并集（去重保序）去掉 removed —— evidence_json.files 派生口径 */
export function filesUnionOf(groups: {
  readonly created: readonly string[]
  readonly modified: readonly string[]
  readonly removed: readonly string[]
}): string[] {
  const seen = new Set<string>()
  const union: string[] = []
  for (const p of [...groups.created, ...groups.modified]) {
    if (!seen.has(p)) {
      seen.add(p)
      union.push(p)
    }
  }
  const removedSet = new Set(groups.removed)
  return union.filter((p) => !removedSet.has(p))
}

/**
 * evidence = {face, artifacts[], tiers?, note?}（真机取证完成形——tiers 承载集成/单元测试
 * 路径，缺省组视为空）与 evidence_debt = {suite, specs[], note?}（取证欠账声明形）。
 * 两者可并存（design「交付档位统一」§4——debt 覆盖 e2e 档，tiers 承载集成/单元测试路径）。
 */
export function evidenceOf(
  a: Record<string, unknown>,
  tool = TOOL,
): {
  readonly evidence?: {
    readonly face: 'ui' | 'public-api'
    readonly artifacts: readonly string[]
    readonly tiers?: {
      readonly integration?: readonly string[]
      readonly unit?: readonly string[]
    }
    readonly note?: string
  }
  readonly evidenceDebt?: {
    readonly suite: string
    readonly specs: readonly string[]
    readonly note?: string
  }
} {
  const ev = objectAt(a, 'evidence', tool)
  const debt = objectAt(a, 'evidence_debt', tool)
  let evidence:
    | {
        readonly face: 'ui' | 'public-api'
        readonly artifacts: readonly string[]
        readonly tiers?: {
          readonly integration?: readonly string[]
          readonly unit?: readonly string[]
        }
        readonly note?: string
      }
    | undefined
  if (ev !== undefined) {
    const face = optionalString(ev, 'face', tool)
    const artifactsRaw = optionalStringArray(ev, 'artifacts', tool)
    const artifacts =
      artifactsRaw !== undefined && artifactsRaw.length > 0
        ? artifactsRaw
        : undefined
    if (face === undefined || artifacts === undefined) {
      const missing = [
        ...(face === undefined ? ['evidence.face (non-empty string)'] : []),
        ...(artifacts === undefined
          ? ['evidence.artifacts (non-empty array)']
          : []),
      ]
      throw new Error(
        `${tool}: evidence.face / evidence.artifacts — expected both given together (non-empty), ` +
          `missing ${missing.join(' and ')} (got ${actualOf(ev['face'])}, ${actualOf(ev['artifacts'])}); ` +
          `complete the missing keys, or drop the evidence object`,
      )
    }
    // tiers 分组（缺省组视为空——归一由域动词 buildEvidence 承担；词表封闭由任务定义 tiers 承担）
    const tiersRaw = ev['tiers']
    let tiers:
      | {
          readonly integration?: readonly string[]
          readonly unit?: readonly string[]
        }
      | undefined
    if (tiersRaw !== undefined) {
      if (
        typeof tiersRaw !== 'object' ||
        tiersRaw === null ||
        Array.isArray(tiersRaw)
      ) {
        throw new Error(
          `${tool}: evidence.tiers — expected an object with integration/unit path groups, got ${actualOf(tiersRaw)}; ` +
            `pass tiers as { integration: [...], unit: [...] } with paths taken from evidence.artifacts`,
        )
      }
      const t = tiersRaw as Record<string, unknown>
      const integration = optionalStringArray(
        t,
        'integration',
        `${tool}: evidence.tiers`,
      )
      const unit = optionalStringArray(t, 'unit', `${tool}: evidence.tiers`)
      tiers = {
        ...(integration !== undefined ? { integration } : {}),
        ...(unit !== undefined ? { unit } : {}),
      }
    }
    const note = optionalString(ev, 'note', tool)
    evidence = {
      face: face as 'ui' | 'public-api',
      artifacts,
      ...(tiers !== undefined ? { tiers } : {}),
      ...(note !== undefined ? { note } : {}),
    }
  }
  let evidenceDebt:
    | {
        readonly suite: string
        readonly specs: readonly string[]
        readonly note?: string
      }
    | undefined
  if (debt !== undefined) {
    const suite = optionalString(debt, 'suite', tool)
    const specsRaw = optionalStringArray(debt, 'specs', tool)
    const specs =
      specsRaw !== undefined && specsRaw.length > 0 ? specsRaw : undefined
    if (suite === undefined || specs === undefined) {
      const missing = [
        ...(suite === undefined
          ? ['evidence_debt.suite (non-empty string)']
          : []),
        ...(specs === undefined
          ? ['evidence_debt.specs (non-empty array)']
          : []),
      ]
      throw new Error(
        `${tool}: evidence_debt.suite / evidence_debt.specs — expected both given together (non-empty), ` +
          `missing ${missing.join(' and ')} (got ${actualOf(debt['suite'])}, ${actualOf(debt['specs'])}); ` +
          `complete the missing keys, or drop the evidence_debt object`,
      )
    }
    const note = optionalString(debt, 'note', tool)
    evidenceDebt = { suite, specs, ...(note !== undefined ? { note } : {}) }
  }
  return {
    ...(evidence !== undefined ? { evidence } : {}),
    ...(evidenceDebt !== undefined ? { evidenceDebt } : {}),
  }
}

/**
 * ac_results = [{met, evidence?}] 形状校验 + 同数门：条数须等于任务定义判据条数
 * （省略按 0 条计）；判据原文不回抄——由 execute 按定义同序补齐。
 */
export function acResultsOf(
  a: Record<string, unknown>,
  definition: readonly string[],
  tool = TOOL,
): Omit<TaskAcResult, 'criterion'>[] | undefined {
  const raw = a['ac_results']
  const countFix = `add or remove items so ac_results matches the task definition's acceptance criteria one-for-one`
  if (raw === undefined) {
    // 省略按 0 条计：定义判据非空即同数门拒
    if (definition.length > 0) {
      throw new Error(
        `${tool}: ac_results — expected exactly ${definition.length} item(s), same count and order as the task ` +
          `definition's acceptance criteria, got 0 (omitted counts as 0); ${countFix}`,
      )
    }
    return undefined
  }
  if (!Array.isArray(raw)) {
    throw new Error(
      `${tool}: ac_results — expected an array of {met, evidence?} items, got ${actualOf(raw)}; ` +
        `pass ac_results as an array with one item per acceptance criterion`,
    )
  }
  if (raw.length !== definition.length) {
    throw new Error(
      `${tool}: ac_results — expected exactly ${definition.length} item(s), same count and order as the task ` +
        `definition's acceptance criteria, got ${raw.length}; ${countFix}`,
    )
  }
  return raw.map((item, i) => {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      throw new Error(
        `${tool}: ac_results[${i}] — expected an object with met (and optional evidence), got ${actualOf(item)}; ` +
          `pass each ac_results item as an object`,
      )
    }
    const it = item as Record<string, unknown>
    const met = it['met']
    if (typeof met !== 'boolean') {
      throw new Error(
        `${tool}: ac_results[${i}].met — expected a boolean, got ${actualOf(met)}; ` +
          `set met to true only when the criterion is actually verified`,
      )
    }
    const evidence = it['evidence']
    if (
      evidence !== undefined &&
      (typeof evidence !== 'string' || evidence === '')
    ) {
      throw new Error(
        `${tool}: ac_results[${i}].evidence — expected a non-empty string when given, got ${actualOf(evidence)}; ` +
          `give a one-line proof (test/command + result; long output goes to disk, pass only the path)`,
      )
    }
    return { met, ...(evidence !== undefined ? { evidence } : {}) }
  })
}

/** evidence/artifacts 引用文件缺席清单（相对路径按会话 cwd 解析；缺席 = 绝对路径原样回显） */
function missingEvidenceFiles(
  paths: readonly string[],
  cwd: string | undefined,
): string[] {
  return paths.filter((p) => {
    const abs = isAbsolute(p) ? p : resolve(cwd ?? process.cwd(), p)
    return !existsSync(abs)
  })
}

/** tool 定义工厂（deps 注入 verbDeps——域结算动词薄封装） */
export function createSubmitTaskTool(deps: {
  readonly verbDeps: TasksVerbDeps
  readonly resolveProjectKey: (exec: TaskToolExecFace) => string
  /** spec 插件 forgeSpecs 服务现查缝（bug 41632974——success 结算后写侧触发 Goal 推进；缺席 = 跳过） */
  readonly specStartOf?: () => SpecStartFace | undefined
  readonly diag?: ForgeDiagEmitFace
}): TaskToolDefinitionFace {
  /** 输出 schema（作者方言——defineTool 唯一真源；顶层严格，嵌套行对象开放） */
  const SUBMIT_TASK_OUTPUT_SPEC = withFailureVariantSpec({
    type: 'object',
    additionalProperties: false,
    properties: {
      taskId: { type: 'string', required: true },
      status: {
        type: 'string',
        required: true,
        description: 'Task status after the submit (completed or blocked).',
      },
      restored: {
        type: 'array',
        required: true,
        items: { type: 'object', additionalProperties: true },
        description:
          'slug/localId natural keys auto-restored by the recovery hook (source tasks whose fix completed).',
      },
      recurrenceAdvisories: {
        type: 'array',
        items: { type: 'object', additionalProperties: true },
        description:
          'T2 recurrence advisories (blocked submit cross-check — soft signals, not rejections; present only when triggered).',
      },
    },
  } as const)

  type SubmitTaskValue = InferValue<typeof SUBMIT_TASK_OUTPUT_SPEC>

  // 工具级瘦身：只写 schema 表达不了的信息——工具职责与定位键、条件必填、互斥与同给、
  // 值的来源与取法、主 agent 代结算。schema 已声明的类型/枚举/必填/上下界不复述，
  // 退役参数名不出现（整词、前一字符非 `.`），也不写迁移提示。
  return defineTool({
    name: TOOL,
    description:
      'Submit the outcome of a claimed task (slug + local_id); the main agent may settle on behalf of the claiming worker. ' +
      'result=success requires a one-line summary plus the gate with all four gate results given together (all-or-none); ' +
      'tasks with acceptance criteria also need gate.test=true, and ac_results — one item per criterion, same count and ' +
      'order as the task definition — verifies each criterion one-for-one (any met=false rejects); do not restate ' +
      'criterion text, the tool fills it verbatim from the definition; omitting ac_results counts as 0 items. ' +
      'result=blocked requires the blocked payload with a non-empty blocked.reason and a root-cause ' +
      'classification in blocked.kind; ' +
      'blocked.recurrence_of names the ledger predecessor bug_id for the recurrence case; a blocked card may ' +
      'settle directly via result=success when no fix task is warranted. files groups the actually changed files ' +
      '(forward slashes); when files declares any created/modified entry, commit_hash is required on success ' +
      '(commit the declared files first). On success, evidence may be combined with evidence_debt, and a task whose ' +
      'definition declares non-exempt runtime tiers (the tiers column set at card creation) is checked per tier: ' +
      'e2e tiers (ui/public-api) are satisfied by evidence presence — the mechanical gate only checks that ' +
      'evidence.artifacts entries must exist on disk, not their content — or by evidence_debt, which settles now and ' +
      'auto-creates a dependent test-run debt task (never stay blocked on missing e2e evidence) but is rejected on ' +
      'cards whose tiers include neither ui nor public-api; internal-api → evidence.tiers.integration non-empty; ' +
      'function → evidence.tiers.unit non-empty; every tiers path must appear in artifacts; chore/docs-only or ' +
      'undeclared cards set no gate.',
    parameters: SUBMIT_TASK_PARAMETERS,
    output: {
      schema: SUBMIT_TASK_OUTPUT_SPEC,
      render(_args, value) {
        if (isForgeToolFailure(value)) return [...formatFailure(value)]
        const v = value as unknown as SubmitTaskResult
        const lines = [
          `- taskId: ${v.taskId}`,
          ...v.restored.map(
            (r) => `- restored: ${r.slug}/${r.localId} (source unblocked)`,
          ),
          ...(v.recurrenceAdvisories ?? []).map(
            (adv) => `- advisory[${adv.kind}]: ${adv.message}`,
          ),
        ]
        return [
          {
            type: 'text',
            text: [`✓ Task submitted — ${v.status}`, ...lines].join('\n'),
          },
        ]
      },
    },
    async execute(
      args: SubmitTaskArgs,
      exec: TaskToolExecFace,
    ): Promise<SubmitTaskValue> {
      const a = args
      // 必填非空（方言外语义——schema 保证在场与 string 类型）；result 词表由 schema enum
      // 前置校验承担（ToolArgsError），执行体不再收窄
      const slug = requiredString(a, 'slug', TOOL)
      const localId = requiredString(a, 'local_id', TOOL)
      const result = a.result
      const projectKey = deps.resolveProjectKey(exec)
      const gate = gateOf(a, TOOL)
      const blocked = blockedOf(a, result, TOOL)
      const files = filesOf(a, TOOL)
      const { evidence, evidenceDebt } = evidenceOf(a, TOOL)

      // 判据定义取数（服务端能算的不让 agent 报）：条数同数门 + 判据原文同序补齐
      const row = resolveTaskRef(deps.verbDeps.db, projectKey, {
        slug,
        localId,
      })
      const definition: readonly string[] =
        row.ac_json !== null ? (JSON.parse(row.ac_json) as string[]) : []
      const acShaped = acResultsOf(a, definition, TOOL)
      const acceptanceCriteria: TaskAcResult[] | undefined = acShaped?.map(
        (item, i) => ({
          criterion: definition[i] as string,
          ...item,
        }),
      )

      // 证据真实性门（bug faf0ca57①——仅挂 success 结算，收窄后只核 evidence.artifacts）：
      // 引用文件缺席 = 拒结算信封指认
      if (result === 'success' && evidence !== undefined) {
        const session = sessionContextOf(
          exec as unknown as Parameters<typeof sessionContextOf>[0],
        )
        const missing = missingEvidenceFiles(evidence.artifacts, session.cwd)
        if (missing.length > 0) {
          throw new Error(
            `${TOOL}: evidence.artifacts — expected every referenced artifact to exist on disk, ` +
              `missing ${missing.length} path(s): ${missing.join(', ')}; ` +
              `archive the forensic artifacts at the listed paths before settling result=success`,
          )
        }
      }

      const input: SubmitTaskInput = {
        projectKey,
        taskRef: { slug, localId },
        result,
        ...(blocked !== undefined
          ? {
              reason: blocked.reason,
              blockClassification: {
                kind: blocked.kind,
                ...(blocked.recurrenceOf !== undefined
                  ? { recurrenceOf: blocked.recurrenceOf }
                  : {}),
              },
            }
          : {}),
        ...(optionalString(a, 'summary', TOOL) !== undefined
          ? { summary: optionalString(a, 'summary', TOOL) }
          : {}),
        ...(files !== undefined
          ? {
              files: filesUnionOf(files),
              filesCreated: files.created,
              filesModified: files.modified,
              filesRemoved: files.removed,
            }
          : {}),
        ...(acceptanceCriteria !== undefined ? { acceptanceCriteria } : {}),
        ...(optionalStringArray(a, 'key_decisions', TOOL) !== undefined
          ? { keyDecisions: optionalStringArray(a, 'key_decisions', TOOL) }
          : {}),
        ...(optionalString(a, 'notes', TOOL) !== undefined
          ? { notes: optionalString(a, 'notes', TOOL) }
          : {}),
        ...(gate !== undefined ? { gate } : {}),
        ...(optionalString(a, 'commit_hash', TOOL) !== undefined
          ? { commitHash: optionalString(a, 'commit_hash', TOOL) }
          : {}),
        ...(evidenceDebt !== undefined ? { evidenceDebt } : {}),
        ...(evidence !== undefined ? { runtimeEvidence: evidence } : {}),
      }
      const settled = await submitTask(deps.verbDeps, input)
      // 写侧触发 Goal 推进（bug 41632974：query_spec 零写点）——success 结算改变 AC 投影，
      // 经 forgeSpecs 服务键推进（in_progress ∧ 全 met → auto_reviewing / pending ∧ 活动 ∧
      // spec in_progress → start）。blocked 结算不改投影成功面，不触发。fail-soft 不影响结算结果。
      if (settled.status === 'completed') {
        const session = sessionContextOf(
          exec as unknown as Parameters<typeof sessionContextOf>[0],
        )
        if (session.cwd !== undefined) {
          await tryAdvanceSpecGoalsVia(deps, {
            cwd: session.cwd,
            slug,
            projectId: projectKey,
            ...(session.sessionId !== undefined && session.sessionId !== ''
              ? { sessionId: session.sessionId }
              : {}),
            trigger: 'submit_task',
          })
        }
      }
      return settled as unknown as SubmitTaskValue
    },
  })
}
