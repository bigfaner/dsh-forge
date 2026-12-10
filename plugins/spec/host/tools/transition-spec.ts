// transition_spec tool（plugin-spec 1.4 → 1.8 入参纪律收口 → roadmap-prompt-and-review-hint
// §二 流转确认——状态流转薄封装：七态 specMachine 单向链（含 discarded）；边表守卫与台账两写单一事实源 =
// forgeSpecs 服务层 transitionSpec。actor 零入参——调用径判定；completed human-only 纪律由
// 工具 description 显式声明 + 服务层守卫。
// 定义机械（AGENTS §1.10）：经官方 @deepseek-ai/dsh-tools 的 defineTool 定义——入参由
// parameters 作者方言推导并前置校验，返回值由 output.schema 推导；成功支顶层
// additionalProperties:false，嵌套开放。next 的形态（extra 按 action 分型、note 在 extra 之外）
// 单源在 collab/stage-questions 的 STAGE_NEXT_SPEC。
//
// 协作态分支（本文件装配接线）：会话处于协作状态（effectiveState 叠加读单源——挂起意图
// 优先，否则投影折叠态，不得自造第二份读法）时，先经提问通道发起流转确认（user_granted
// 声明式豁免可跳过——用户已在消息中明确要求的情形），同意后按目标边发起阶段问题（送审/
// 批准两处，模板与取值映射单源在 collab/stage-questions.ts）。取消 = exec.concludeTurn()
// 结束回合交还用户，不流转（与 exit_spec 及官方 exit_plan_mode 同码）。协作缝（collab）
// 缺席 = 未接线/降级形态，行为与修订前完全一致：直通流转、零提问、输出零 next 键。
import {
  callToolFace,
  formatFailure,
  formatOk,
  isForgeToolFailure,
} from '@dsh-forge/lib-api/tools/format'
import { defineTool, type InferValue } from '@deepseek-ai/dsh-tools'
import {
  optionalBoolean,
  optionalString,
  requireArgsObject,
  requiredEnum,
  requiredString,
} from '@dsh-forge/lib-api/tools/args'
import type { DiagLevel } from '@dsh-forge/lib-diag'
import {
  SPEC_STATUSES,
  type SpecRow,
  type SpecStatus,
} from '../db/row-types.js'
import { SPEC_STATES } from '../domain/status-machines.js'
import type { ForgeSpecsService } from '../domain/specs/service.js'
import { effectiveState, type CollabState } from '../collab/effective-state.js'
import {
  ERR_SPEC_SESSION_ABSENT,
  isAskCancelled,
  recordSpecIntent,
  stageOfNow,
  type PendingSpecIntents,
  type SpecIntentDeps,
} from '../collab/pending.js'
import type { ForgeSpecState } from '../collab/projection.js'
import { SPEC_STAGE_LABELS } from '../collab/projection.js'
import {
  askDesignStageQuestion,
  askReviewStageQuestions,
  isStageUnanswered,
  REVIEW_DIMENSIONS,
  STAGE_NEXT_SPEC,
  type StageNext,
  type StageQuestionOutcome,
  type StageUnanswered,
} from '../collab/stage-questions.js'
import type { SpecAskFace } from '../faces.js'
import { withFailureVariantSpec } from '@dsh-forge/lib-api/tools/tool-failure-spec'
import {
  requireSessionCwd,
  type SpecToolDefinition,
  type SpecToolExecFace,
} from './faces.js'
import { specSnapshotLines } from './create-spec.js'
import { specStage, transitionHeadline } from './status-labels.js'

const TOOL = 'transition_spec'

/** 失败码（ERR_SPEC_CONFIRM_UNAVAILABLE 与 exit_spec 同码单值；DECLINED 为本工具新增） */
const ERR_DECLINED = 'ERR_SPEC_TRANSITION_DECLINED'
const ERR_CONFIRM_UNAVAILABLE = 'ERR_SPEC_CONFIRM_UNAVAILABLE'

/** 流转确认问询 id（answers 回读键） */
const CONFIRM_QUESTION_ID = 'forge-transition-spec-confirm'

/** 同意流转选项 label（selected 命中键） */
const CONFIRM_AGREE_LABEL = '同意流转'

/** 合法边描述（specMachine 边表单源展开——targets/edges → 人读 'from→to' 列 + 边元数据标注） */
const SPEC_TRANSITION_EDGES_DESC = SPEC_STATUSES.flatMap((from) => {
  const def = SPEC_STATES.states[from]
  return def.targets.map((to) => {
    const edges =
      'edges' in def
        ? (def.edges as Partial<
            Record<SpecStatus, { humanOnly?: boolean; noteRequired?: boolean }>
          >)
        : undefined
    const meta = edges?.[to]
    const tag = meta?.humanOnly
      ? ' (human-only — only on explicit user instruction)'
      : meta?.noteRequired
        ? ' (note required)'
        : ''
    return `${from}→${to}${tag}`
  })
}).join(', ')

/** 入参 schema（作者方言——defineTool 唯一真源；入参类型由它推导，前置校验由 defineTool 承担） */
const TRANSITION_SPEC_PARAMETERS = {
  slug: { type: 'string', required: true, description: 'Spec slug.' },
  to: {
    type: 'string',
    required: true,
    description: `Target status: ${SPEC_STATUSES.join(' | ')}. Legal edges: ${SPEC_TRANSITION_EDGES_DESC}.`,
  },
  note: {
    type: 'string',
    description:
      'Transition note; REQUIRED on the human-only awaiting_approval → draft edge (explicit user instruction only), return (awaiting_acceptance → in_progress), discard (any non-terminal status → discarded), and restore (discarded → draft).',
  },
  user_granted: {
    type: 'boolean',
    description:
      'Set true only when the user explicitly asked, in their message, for this exact transition. Omit to let the tool ask the user for confirmation first (collab state only). When true (or when the user agrees in the confirmation dialog) and the transition succeeds, the session is also anchored to this spec (forge/spec intent { active: true, slug }).',
  },
} as const
/**
 * 输出 schema（作者方言——defineTool 唯一真源；顶层严格、嵌套开放）。
 * next 的两族形态单源在 collab/stage-questions（STAGE_NEXT_SPEC：按 action 分型，extra 与 note
 * 并列）；本处只补「无阶段问题 / 取消 / 未作答 = null」一支。
 */
const TRANSITION_SPEC_OUTPUT_SPEC = withFailureVariantSpec({
  type: 'object',
  additionalProperties: false,
  properties: {
    spec: {
      type: 'object',
      additionalProperties: true,
      required: true,
      description:
        'Spec snapshot row after the call (the unchanged row when the transition did not happen — see notice).',
    },
    from_status: {
      // 流转前状态——随返回值传递，标题「从 A 流转到 B」渲染期读（不依赖对象身份）
      type: 'string',
      description:
        'Status before the transition (present only when the spec was transitioned).',
    },
    unreached_target: {
      type: 'string',
      description:
        'The target status that was NOT reached (present together with notice).',
    },
    next: {
      // 扁平三支：评审族 | 设计族 | null（两族形态单源在 STAGE_NEXT_SPEC）
      oneOf: [
        ...STAGE_NEXT_SPEC.oneOf,
        {
          type: 'null',
          description:
            'This transition carries no stage question (rejection, return, and all other non-stage edges), or the stage question was cancelled/left unanswered.',
        },
      ],
      description:
        'Stage decision captured via the question channel; null when this transition carries no stage question or the question was cancelled/left unanswered (see notice). Key absent outside the collab state.',
    },
    notice: {
      type: 'string',
      description:
        'Present only when the spec was NOT transitioned because the transition confirmation or the stage question was cancelled or left unanswered. When the user typed text without choosing, it is their words, verbatim; the decision is still pending — this is not a refusal.',
    },
  },
} as const)

type TransitionSpecValue = InferValue<typeof TRANSITION_SPEC_OUTPUT_SPEC>
/** transition_spec 协作缝依赖切片（装配方注入——装配缺席 = 非协作态直通，行为同修订前） */
export interface TransitionSpecCollabDeps {
  /** 单槽挂起意图（协作状态单源一半——叠加读的 pending 侧） */
  readonly pending: PendingSpecIntents
  /** 会话日志折叠态读缝（协作状态单源另一半——投影句柄 stateOf） */
  readonly loggedOf: (session: object) => ForgeSpecState
  /** userQuestions.ask 现查供给缝（AGENTS 1.6 检测永不缓存——每次 execute 调用时点现取） */
  readonly askOf: () => SpecAskFace | undefined
  /**
   * 挂起/立即写入时点单源（sink + agents 回合边界 + 单槽 pending——与 enter_spec 同径）。
   * 缺席 = 不做流转后的自动锚定（降级形态，行为同修订前）。
   */
  readonly intent?: SpecIntentDeps
  /** spec 标题/tier 现查桥（阶段问题题干占位与推荐项文案；缺席/抛错 = undefined 回退） */
  readonly specInfoOf?: (i: {
    cwd: string
    slug: string
  }) =>
    | { readonly title: string; readonly tierNeedsDesignStage: boolean }
    | undefined
  /** 诊断发射缝（concludeTurn 缺席等降级路径 warn 留痕——AGENTS §7；缺席 = 静默） */
  readonly diag?: (line: string, level?: DiagLevel) => void
}

// 取消判别：协作状态模块单点导出（collab/pending isAskCancelled——与 exit_spec 共用一份）

/** 应答回读：answers 内本问询条目的 selected（单选收束，与 exit_spec 同径） */
function selectedLabelsOf(answer: unknown, id: string): readonly string[] {
  const item = (
    answer as
      | { answers?: readonly { id?: unknown; selected?: unknown }[] }
      | undefined
  )?.answers?.find((entry) => entry?.id === id)
  return Array.isArray(item?.selected)
    ? item.selected.filter((s): s is string => typeof s === 'string')
    : []
}

/** 自由输入回读：answers 内本问询条目的 custom（只打字未点选时的用户原话；无 = undefined） */
function customTextOf(answer: unknown, id: string): string | undefined {
  const item = (
    answer as
      | { answers?: readonly { id?: unknown; custom?: unknown }[] }
      | undefined
  )?.answers?.find((entry) => entry?.id === id)
  return typeof item?.custom === 'string' && item.custom !== ''
    ? item.custom
    : undefined
}

/** 流转确认未决的回执：跳过 = 请用户点选；只打字 = 原话回传（用户未点选，流转未定）。 */
function confirmUnansweredNotice(text: string | undefined): string {
  if (text === undefined) {
    return '用户未在流转确认弹框中作答（已跳过），流转未定，spec 未流转；请用户点选一项后再下令流转。'
  }
  return `用户未在流转确认弹框中点选，只输入了文字：「${text}」，流转未定，spec 未流转。`
}

/** 取消收束（官方 exit_plan_mode concludeTurn 面）：缺席时 warn 留痕不静默（AGENTS §7） */
function concludeTurnIfPossible(
  exec: SpecToolExecFace,
  diag: ((line: string, level?: DiagLevel) => void) | undefined,
): void {
  const conclude = (exec as { concludeTurn?: () => void }).concludeTurn
  if (typeof conclude === 'function') {
    conclude.call(exec)
  } else {
    diag?.(
      '[spec] transition_spec 取消判别命中但 exec.concludeTurn 缺席——回合未收束，确认面板已取消（零流转）',
      'warn',
    )
  }
}

/**
 * 流转成功后的自动锚定（bug fe72ceb9）：user_granted 或弹框确认同意的流转成功后，
 * 经 recordSpecIntent（enter_spec 同径——回合进行中挂起、无回合立即落日志，单写者
 * 铁律：不在工具面自拼事件直写）把会话锚到该 spec。已锚到同一 slug = 不重复写；
 * 写入失败不回滚已成功的流转——经诊断缝 warn 留痕（AGENTS §7）。
 */
function anchorAfterTransition(
  collabDeps: TransitionSpecCollabDeps,
  session: object,
  slug: string,
): void {
  const intent = collabDeps.intent
  if (intent === undefined) return
  try {
    const pendingIntent = collabDeps.pending.get(session)
    const logged = collabDeps.loggedOf(session)
    const current = effectiveState(pendingIntent ?? null, logged)
    // 阶段比对维度（spec-stage-in-collab-event）：挂起意图不带 stage（落盘时点现查，
    // 比对由 flush 的三项判定承担），日志折叠态用其落盘快照与现查值比——锚相同而
    // 阶段已流转 = 仍写锚点意图，投影视图据此重算。
    const currentStage =
      pendingIntent === undefined
        ? (logged.stage ?? null)
        : stageOfNow(intent, current.slug)
    if (
      current.active &&
      current.slug === slug &&
      currentStage === stageOfNow(intent, slug)
    ) {
      return
    }
    recordSpecIntent(intent, session, { active: true, slug })
  } catch (cause) {
    collabDeps.diag?.(
      `[spec] transition_spec 流转后自动锚定失败（流转已生效，锚未写）：${cause instanceof Error ? cause.message : String(cause)}`,
      'warn',
    )
  }
}

/** tool 定义工厂（状态流转薄封装；协作态确认分支 + 阶段问题；流转后尾部触发 Goal 推进） */
export function createTransitionSpecTool(deps: {
  readonly specs: ForgeSpecsService
  /** Goal 推进写动词（tool-service 组合根；spec 进入 in_progress 时放行 pending Goal 开工） */
  readonly advanceGoals?: (i: {
    cwd: string
    slug: string
    sessionId?: string
  }) => Promise<unknown>
  /** 协作缝（装配透传——缺席 = 非协作态直通） */
  readonly collab?: TransitionSpecCollabDeps
}): SpecToolDefinition {
  // 官方 ToolDefinition 的 parameters 字段类型为宽 Record（结构子面）——收窄投影回本插件的
  // SpecToolDefinition 消费面（编译产物运行期已过 assertObjectJsonSchema，见 schema 契约测试）。
  return defineTool({
    name: TOOL,
    description: `Transition a spec along its state machine (legal edges: ${SPEC_TRANSITION_EDGES_DESC}). completed is human-only — call it only on an explicit user decision. The awaiting_approval → draft edge is also human-only — take it only on an explicit user instruction (it still requires a note). return (awaiting_acceptance → in_progress), discard (any non-terminal status → discarded), and restore (discarded → draft) require a note. approved→in_progress is an internal mechanical edge with no tool. The transition is written atomically with its ledger entry; the actor is fixed to the conversation tool channel. While the session is in the forge spec collaboration state the tool first asks the user for confirmation (unless user_granted is declared) and then a stage question for review-approval transitions; the instruction is returned as next. On a successful transition the session is automatically anchored to this spec (a forge/spec intent { active: true, slug } is written via the same turn-boundary intent path as enter_spec) — but only when user_granted is true or the user agreed in the confirmation dialog.`,
    parameters: TRANSITION_SPEC_PARAMETERS,
    output: {
      schema: TRANSITION_SPEC_OUTPUT_SPEC,
      render(args, value) {
        if (isForgeToolFailure(value)) return [...formatFailure(value)]
        // 推导类型的 spec 位是开放行对象（Record<string, JsonValue>）——回执按快照行读
        const v = value as unknown as {
          spec: SpecRow
          next?: StageNext | null
          notice?: string
          from_status?: string
          unreached_target?: string
        }
        const lines = specSnapshotLines(v.spec)
        if (v.notice !== undefined) {
          const target = v.unreached_target ?? v.spec.specStatus
          return [
            ...formatOk(
              `Spec ${v.spec.slug} 未流转：停在「${specStage(v.spec.specStatus)}」，未到「${specStage(target)}」`,
              [v.notice, ...lines],
            ),
          ]
        }
        if (v.next !== undefined && v.next !== null)
          lines.push(...stageDecisionLines(v.next))
        return [
          ...formatOk(
            transitionHeadline(
              'Spec',
              v.spec.slug,
              SPEC_STAGE_LABELS,
              v.from_status,
              v.spec.specStatus,
            ),
            lines,
          ),
        ]
      },
    },
    async execute(
      args: unknown,
      exec: SpecToolExecFace,
    ): Promise<TransitionSpecValue> {
      return (await callToolFace(async () => {
        const a = requireArgsObject(args, TOOL)
        const slug = requiredString(a, 'slug', TOOL)
        const to = requiredEnum<SpecStatus>(a, 'to', SPEC_STATUSES, TOOL)
        const note = optionalString(a, 'note', TOOL)
        const userGranted = optionalBoolean(a, 'user_granted', TOOL)
        // 自动锚定授权（bug fe72ceb9）：user_granted 声明 = 明确授权；问询弹框确认同意
        // 的路径在下方确认分支命中时置真（等同 user_granted）。
        let anchorAuthorized = userGranted === true
        // 会话缺席分支（照 exit_spec：ERR_SPEC_SESSION_ABSENT 单点复用）——协作与否都先拦：
        // 协作态提问需要会话承载，非协作态 cwd 归属路由同样依赖会话上下文。
        const session = exec.agent?.session
        if (session === undefined) {
          throw new Error(
            `${ERR_SPEC_SESSION_ABSENT}: 会话上下文缺席——${TOOL} 仅在会话内可用（exec.agent.session 缺席）`,
          )
        }
        const cwd = requireSessionCwd(exec)
        const collabDeps = deps.collab

        // 协作状态叠加读单源（effectiveState——不得自造第二份读法）。缝缺席或会话缺席 =
        // 未协作态（直通，行为与修订前完全一致）；投影未就绪时 loggedOf fail-loud 拒绝
        // （与 exit_spec 同码 ERR_SPEC_STATE_UNAVAILABLE）。
        let collabState: CollabState | undefined
        if (collabDeps !== undefined && session !== undefined) {
          const pendingState = collabDeps.pending.get(session) ?? null
          collabState = effectiveState(
            pendingState,
            collabDeps.loggedOf(session),
          )
        }

        // 流转前现读当前行（聚合包 .spec 取快照）：阶段问题按「当前状态→目标状态」的边
        // 发起；取消路径回读不变行。查无此 spec = 协作分支跳过，由 transitionSpec 的
        // typed NOT_FOUND 拒绝承担（不在本面重复报错）。
        const before = deps.specs.getSpec({ cwd, slug })?.spec

        let next: StageNext | null = null
        if (
          collabDeps !== undefined &&
          collabState?.active &&
          before !== undefined
        ) {
          // ─ 第一次提问：流转确认（user_granted 声明式豁免——用户已在消息中明确要求）──
          if (userGranted !== true) {
            const ask = requireAskFace(collabDeps)
            let answer: unknown
            try {
              answer = await ask.ask({
                questions: [
                  {
                    id: CONFIRM_QUESTION_ID,
                    header: 'spec 流转确认',
                    question: `确认将 spec「${before.title}」从 ${before.specStatus} 流转到 ${to}？`,
                    options: [
                      {
                        label: CONFIRM_AGREE_LABEL,
                        description: '流转到目标状态。',
                      },
                      { label: '留在当前状态', description: '不流转。' },
                    ],
                  },
                ],
                agent: exec.agent,
              })
            } catch (cause) {
              // 用户取消（关闭面板）= concludeTurn 结束回合交还用户，不流转（官方 exit_plan_mode 同型）
              if (isAskCancelled(cause)) {
                concludeTurnIfPossible(exec, collabDeps.diag)
                return { spec: before, next: null }
              }
              throw new Error(
                `${ERR_CONFIRM_UNAVAILABLE}: 确认通道故障——${cause instanceof Error ? cause.message : String(cause)}`,
              )
            }
            // 未决（跳过 / 只打字——未点选任何选项）≠ 拒绝：零流转、原话回传。
            // 「跳过」收束回合交还用户；「只打字」不收束——原话要经工具返回交给模型
            // （与下方阶段问询未作答同一口径）。
            const selected = selectedLabelsOf(answer, CONFIRM_QUESTION_ID)
            if (selected.length === 0) {
              const text = customTextOf(answer, CONFIRM_QUESTION_ID)
              if (text === undefined)
                concludeTurnIfPossible(exec, collabDeps.diag)
              return {
                spec: before,
                next: null,
                notice: confirmUnansweredNotice(text),
                unreached_target: to,
              }
            }
            if (!selected.includes(CONFIRM_AGREE_LABEL)) {
              throw new Error(
                `${ERR_DECLINED}: 用户未同意 spec 流转（${before.specStatus} → ${to}）。`,
              )
            }
            anchorAuthorized = true // 弹框确认同意 = 等同 user_granted
          }
          // ── 第二次提问：阶段问题（声明与否都出现——授权的只是流转，下一阶段做不做是另一件事）──
          // 取消 = 收束回合、不流转；未作答（应答归属表）= 不流转，原话经 notice 回传
          let outcome: StageQuestionOutcome<StageNext> | null
          try {
            outcome = await askStageQuestion(collabDeps, exec, cwd, before, to)
          } catch (cause) {
            if (isAskCancelled(cause)) {
              concludeTurnIfPossible(exec, collabDeps.diag)
              return {
                spec: before,
                next: null,
                notice: '阶段问询已取消，spec 未流转；用户再次下令后重试。',
                unreached_target: to,
              }
            }
            throw cause
          }
          if (isStageUnanswered(outcome)) {
            // 「跳过」无原话可回传：收束回合交还用户；「只打字」不收束——原话要经工具返回交给模型
            if (outcome.unanswered.text === undefined)
              concludeTurnIfPossible(exec, collabDeps.diag)
            return {
              spec: before,
              next: null,
              notice: unansweredNotice(outcome),
              unreached_target: to,
            }
          }
          next = outcome
        }

        const spec = deps.specs.transitionSpec({
          cwd,
          slug,
          to,
          ...(note !== undefined ? { note } : {}),
          actor: 'plugin-tool',
        })
        // 流转前状态随返回值顶层 from_status 传递——标题「从 A 流转到 B」渲染期读
        const transitioned = {
          spec,
          ...(before !== undefined ? { from_status: before.specStatus } : {}),
        }
        if (deps.advanceGoals !== undefined) {
          const sessionId = exec.agent?.session?.id
          await deps.advanceGoals({
            cwd,
            slug,
            ...(sessionId !== undefined ? { sessionId } : {}),
          })
        }
        if (anchorAuthorized && collabDeps !== undefined) {
          anchorAfterTransition(collabDeps, session, slug)
        }
        // 非协作态输出零 next 键；协作态恒输出 next（无边题 = null）
        return collabState?.active ? { ...transitioned, next } : transitioned
      })) as TransitionSpecValue
    },
  }) as unknown as SpecToolDefinition
}

/**
 * 阶段决定的回执行（bug 6996ce2e）：模型不感知弹框提问过程，全靠工具返回识别用户决定——
 * 首行明示决定来自用户在问询弹框中的选择，随后给 hint 原文与按动作展开的可读要点
 * （方面/范围取中文文案；note 为用户原话），不附 JSON 序列化文本。
 */
function stageDecisionLines(next: StageNext): string[] {
  const lines = ['用户已在问询弹框中做出决定：', `- 指令：${next.hint}`]
  // 嵌套行对象开放（additionalProperties:true）——方面数组按运行期形状读取
  const extra = next.extra
  const review =
    extra !== undefined && 'review' in extra ? extra.review : undefined
  const rawDimensions =
    typeof review === 'object' && review !== null && 'dimensions' in review
      ? review.dimensions
      : undefined
  const dimensions: readonly unknown[] = Array.isArray(rawDimensions)
    ? rawDimensions
    : []
  const labels = REVIEW_DIMENSIONS.filter((entry) =>
    dimensions.includes(entry.value),
  ).map((entry) => entry.label)
  switch (next.action) {
    case 'dispatch-review-focused':
      if (labels.length > 0) lines.push(`- 重点评审方面：${labels.join('、')}`)
      break
    case 'dispatch-review-auto':
      lines.push('- 评审方面按 spec 内容确定')
      break
    case 'no-review':
      lines.push('- 不派评审，等用户审阅')
      break
    case 'design-auto':
      lines.push('- 设计范围：按 spec 内容确定')
      break
    case 'design-doc-only':
      lines.push('- 设计范围：只出设计文档')
      break
    case 'no-design':
      break
  }
  if (next.note !== undefined) lines.push(`- 备注：${next.note}`)
  return lines
}

/** 提问通道现查收束（askOf 缺席/现查抛错 = fail-loud ERR_SPEC_CONFIRM_UNAVAILABLE） */
function requireAskFace(collabDeps: TransitionSpecCollabDeps): SpecAskFace {
  let ask: SpecAskFace | undefined
  try {
    ask = collabDeps.askOf()
  } catch {
    ask = undefined // 现查抛错视同缺席
  }
  if (ask === undefined) {
    throw new Error(
      `${ERR_CONFIRM_UNAVAILABLE}: 确认通道不可用——请用户在消息中明确下令流转后重试（届时可声明 user_granted）。`,
    )
  }
  return ask
}

/** 阶段问询未作答的回执：跳过 = 请用户点选；只打字 = 原话回传（用户未点选，决定未定）。 */
function unansweredNotice(outcome: StageUnanswered): string {
  const { text } = outcome.unanswered
  if (text === undefined) {
    return '用户未在弹框中作答（已跳过），阶段决定未定，spec 未流转；请用户在弹框中单选一项后再下令流转。'
  }
  return `用户未在弹框中点选，只输入了文字：「${text}」，阶段决定未定，spec 未流转。`
}

/** 阶段问题（边表驱动——送审/批准两处带题，其余流转 next 为 null；模板与映射单源在 stage-questions） */
async function askStageQuestion(
  collabDeps: TransitionSpecCollabDeps,
  exec: SpecToolExecFace,
  cwd: string,
  before: SpecRow,
  to: SpecStatus,
): Promise<StageQuestionOutcome<StageNext> | null> {
  if (
    !(before.specStatus === 'draft' && to === 'awaiting_approval') &&
    !(before.specStatus === 'awaiting_approval' && to === 'approved')
  ) {
    return null
  }
  const ask = requireAskFace(collabDeps)
  const stageDeps = {
    ask,
    specTitleOf: (slug: string) =>
      collabDeps.specInfoOf?.({ cwd, slug })?.title,
  }
  const ctx = { slug: before.slug, agent: exec.agent }
  if (before.specStatus === 'draft' && to === 'awaiting_approval') {
    return askReviewStageQuestions(stageDeps, ctx)
  }
  const tierNeedsDesignStage =
    collabDeps.specInfoOf?.({ cwd, slug: before.slug })?.tierNeedsDesignStage ??
    false
  return askDesignStageQuestion(stageDeps, { ...ctx, tierNeedsDesignStage })
}
