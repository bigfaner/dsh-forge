// loop · 第三层人工裁决挂钩（plugin-forge src/loop/escalation.ts 全量直迁——1.11 问询收束
// 协议切片整件合流：askOption + EscalationAskFace + AskOutcome 既有缝原样保留，裁决问询
// 材料渲染与回执面随循环驱动器迁移落位；slug 化：source = { slug }，detail 行去 kind 括注）。
// LoopEscalationHook 实装，userQuestions 面接线。处置重试超限 / 同任务处置计数封顶 / fix 链深
// 到顶 / worker 异常终止超限 / 死锁 / halted → userQuestions.ask 直达用户裁决（第三层）——
// 不经主会话（主会话仅感知，裁决一律问询 UI）。裁决收束后回执经 notifyReceipt 送达主会话
// （闭环断环修复 2026-10-13：用户定罪「人已答、主会话无回复」——裁决绕主会话，回执不绕）。
//
// 问询载荷纪律（AC）：reason 原文 + 处置历史全文进问询 detail（叙述面仅摘要——分级呈现
// 第三档 = 裁决问询全文）。问询 fail-soft：ask 面缺席/拒绝 = diag warn 降级，绝不拖垮循环
// 终态收口（「注入失败循环照常结束」同源纪律）。
//
// 上游缝（官方类型消费——AGENTS 1.12）：@deepseek-ai/dsh-user-questions
// UserQuestionService.ask(request)——问询条目/选项/请求体取官方类型投影；ask 面由装配方
// 注入（可降级依赖，缺席 = 静默降级）。
import type { Agent } from '@deepseek-ai/dsh-agent'
import type {
  AskUserQuestionAnswer,
  AskUserQuestionItem,
  AskUserQuestionOption,
  AskUserQuestionRequest,
} from '@deepseek-ai/dsh-user-questions'
import { emitForgeDiag, type ForgeDiagEmitFace } from '../faces.js'
import type { LoopEscalation, LoopEscalationHook } from './driver-face.js'

/** 问询选项（官方 AskUserQuestionOption 投影） */
export type EscalationAskOption = AskUserQuestionOption

/** 问询条目（官方 AskUserQuestionItem 投影） */
export type EscalationAskQuestion = AskUserQuestionItem

/** ask 面消费切片（官方 UserQuestionService.ask 请求契约——装配方注入产物；
 *  应答面 = 官方 AskUserQuestionAnswer 结构化消费） */
export interface EscalationAskFace {
  ask(request: AskUserQuestionRequest): Promise<AskUserQuestionAnswer>
}

/** 单选问询三路收束（userQuestions.ask）：选中 label / 用户取消（关闭面板、ASK_ABORTED、
 * 空应答）/ 问询通道故障（NO_PROVIDER、异常、非活根 assertLiveRoot 拒绝）——故障与取消
 * 分值回传，调用方分别收口。signal 透传官方取消语义。
 * agent 活根定向：无 agent 的 ask 走无主 waterfall，客户端应答器 scopeOf(owner) 取不到
 * 会话即拒接 → NO_PROVIDER「面板从不弹出」。上游契约：携带 agent 时须为注册表精确活根；
 * 非活根异常归故障路明确回执，不静默。
 */
export type AskOutcome =
  | { readonly kind: 'selected'; readonly label: string }
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'failed'; readonly reason: string }

/** 用户取消判别的错误文本（cause → name+message / String 归一——子串匹配无类型缝） */
function askAbortedTextOf(cause: Error | string): string {
  return cause instanceof Error ? `${cause.name} ${cause.message}` : cause
}

const ASK_ABORTED_PATTERN = /ASK_ABORTED|AbortError/i

/** 单选/多选共用问询收束（协议单源——投递 + 取消判别 + 应答 selected 解析，防双实现漂移） */
interface AskAnswered {
  readonly kind: 'answered'
  readonly selected: readonly string[]
}

type AskSettled =
  | AskAnswered
  | Extract<AskOutcome, { kind: 'cancelled' }>
  | Extract<AskOutcome, { kind: 'failed' }>

async function askSettled(
  ask: EscalationAskFace,
  question: {
    readonly id: string
    readonly header: string
    readonly question: string
    readonly detail?: string
    readonly multiSelect?: boolean
    readonly options: readonly EscalationAskOption[]
  },
  signal?: AbortSignal,
  agent?: Agent,
): Promise<AskSettled> {
  let answer: AskUserQuestionAnswer
  try {
    answer = await ask.ask({
      questions: [
        {
          id: question.id,
          header: question.header,
          question: question.question,
          ...(question.detail !== undefined ? { detail: question.detail } : {}),
          ...(question.multiSelect !== undefined
            ? { multiSelect: question.multiSelect }
            : {}),
          options: [...question.options],
        },
      ],
      ...(agent !== undefined ? { agent } : {}),
      ...(signal !== undefined ? { signal } : {}),
    })
  } catch (cause) {
    const causeText = askAbortedTextOf(
      cause instanceof Error ? cause : String(cause),
    )
    if (ASK_ABORTED_PATTERN.test(causeText)) return { kind: 'cancelled' }
    const reason = cause instanceof Error ? cause.message : String(cause)
    return { kind: 'failed', reason: reason === '' ? '问询通道异常' : reason }
  }
  const item = answer.answers.find((entry) => entry?.id === question.id)
  const selected =
    item !== undefined && Array.isArray(item.selected)
      ? item.selected.filter((s) => typeof s === 'string')
      : []
  return { kind: 'answered', selected }
}

/** 单选问询收束（指令面枚举/操作问询与第三层裁决问询共用协议单源） */
export async function askOption(
  ask: EscalationAskFace,
  question: {
    readonly id: string
    readonly header: string
    readonly question: string
    readonly detail?: string
    readonly options: readonly EscalationAskOption[]
  },
  signal?: AbortSignal,
  agent?: Agent,
): Promise<AskOutcome> {
  const settled = await askSettled(ask, question, signal, agent)
  if (settled.kind !== 'answered') return settled
  return settled.selected.length > 0
    ? { kind: 'selected', label: settled.selected[0] as string }
    : { kind: 'cancelled' }
}

/** 多选问询收束（forge-schedule 建链问询）：返回全量选中标签（非首个）——
 *  取消判别与应答解析与 askOption 共用协议单源，multiSelect 透传官方问询项。 */
export type AskMultiOutcome =
  | { readonly kind: 'selected'; readonly labels: readonly string[] }
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'failed'; readonly reason: string }

export async function askMultiOptions(
  ask: EscalationAskFace,
  question: {
    readonly id: string
    readonly header: string
    readonly question: string
    readonly detail?: string
    readonly multiSelect?: boolean
    readonly options: readonly EscalationAskOption[]
  },
  signal?: AbortSignal,
  agent?: Agent,
): Promise<AskMultiOutcome> {
  const settled = await askSettled(ask, question, signal, agent)
  return settled.kind === 'answered' && settled.selected.length > 0
    ? { kind: 'selected', labels: settled.selected }
    : settled.kind === 'answered'
      ? { kind: 'cancelled' }
      : settled
}

// ─────────────────────────── 第三层裁决挂钩实装（问询材料 + 回执） ───────────────────────────

/** 第三层挂钩依赖 */
export interface UserQuestionsEscalationDeps {
  /** userQuestions.ask 结构化最小面（装配方注入产物） */
  readonly ask: EscalationAskFace
  /** 主会话 id → 活根 Agent（可选——在场则随问询携带 agent；缺席/未命中 = 无 agent 问询） */
  readonly resolveAgent?: (ownerSessionId: string) => Agent | undefined
  /** 裁决回执面（可选——用户裁决/取消/投递失败回执送达主会话；缺席/故障 = warn 降级不拖垮终态）。
   *  loop-event-delivery 回执唤醒径：options.wakeup=true——回执改走 send(nextStep, true)
   *  即时唤醒主 agent（含答案文本，闭环断环修复的唤醒面升级；headline 为折叠摘要） */
  readonly notifyReceipt?: (
    sessionId: string,
    text: string,
    options?: { readonly wakeup?: boolean; readonly headline?: string },
  ) => Promise<void>
  /** 诊断发射缝（diag-face-consolidation——问询/回执 fail-soft 告警走 diag 面；缺席 = console 兜底） */
  readonly diag?: ForgeDiagEmitFace
}

/** 问询材料（renderEscalationAsk 产物——纯文本面，单测锚） */
export interface EscalationAskMaterial {
  readonly header: string
  readonly question: string
  readonly detail: string
  readonly options: readonly EscalationAskOption[]
}

/** 裁决选项（封闭两值——信息性：循环已终态，选项记录用户意向；实际动作走 GUI/指令） */
const ESCALATION_OPTIONS: readonly EscalationAskOption[] = [
  {
    label: '保持现状',
    description: '循环已停止，任务保持当前状态，稍后自行处理',
  },
  {
    label: '重新派发',
    description:
      '阻塞或环境解除后，在发起会话执行 /run-dag-tasks（带容器 slug）',
  },
]

/** 裁决问询 id（answers 回读键——回执收束同键） */
const ESCALATION_QUESTION_ID = 'forge-dispatch-adjudication'

/** 重新派发选项回执动作行（封闭选项族的唯一带动作指引项——与 ESCALATION_OPTIONS 对应） */
const REDISPATCH_LABEL = '重新派发'

/** 升级事件的呈现任务键（task 形 = slug/localId + 标题；taskKey 形 = 原键；其余 = 源 slug） */
function escalationTaskLines(escalation: LoopEscalation): readonly string[] {
  if ('task' in escalation)
    return [
      `任务: ${escalation.task.slug}/${escalation.task.localId} ${escalation.task.title}`,
    ]
  if ('taskKey' in escalation) return [`任务: ${escalation.taskKey}`]
  return []
}

/**
 * 裁决回执材料（纯函数——用户裁决/取消/投递失败 → 主会话回执文本；选项信息性、回执同
 * 信息性：不自动重启循环，重新派发带指令指引）。闭环断环修复（2026-10-13 用户定罪「人已
 * 答、主会话无回复」）：裁决不经主会话（decisions #16 保持），但回执必须到达。
 */
export function renderEscalationReceipt(
  escalation: LoopEscalation,
  outcome: AskOutcome,
): { readonly text: string; readonly headline: string } {
  const head = `[forge·裁决] 任务源: ${escalation.source.slug}`
  const taskLines = escalationTaskLines(escalation)
  if (outcome.kind === 'selected') {
    if (outcome.label === REDISPATCH_LABEL) {
      return {
        text: [
          head,
          ...taskLines,
          `裁决: 已收到「${outcome.label}」——循环已终态不自动重启；需要时在会话执行 /run-dag-tasks ${escalation.source.slug}`,
        ].join('\n'),
        headline: '裁决已收到——重新派发',
      }
    }
    return {
      text: [
        head,
        ...taskLines,
        `裁决: 已收到「${outcome.label}」——循环已结束，任务保持当前状态`,
      ].join('\n'),
      headline: `裁决已收到——${outcome.label}`,
    }
  }
  if (outcome.kind === 'cancelled') {
    return {
      text: [
        head,
        ...taskLines,
        '裁决: 问询已关闭（未选择）——循环已结束，任务保持当前状态',
      ].join('\n'),
      headline: '问询已关闭（未选择）',
    }
  }
  return {
    text: [
      head,
      ...taskLines,
      `裁决: 问询投递失败（${outcome.reason}）——任务保持当前状态，可直接在会话处理`,
    ].join('\n'),
    headline: '问询投递失败',
  }
}

/** 处置历史块（问询 detail 段——逐行原文，空历史 = 无历史行） */
function historyBlock(history: readonly string[]): readonly string[] {
  return history.length > 0
    ? ['', '处理历史：', ...history.map((line) => `- ${line}`)]
    : []
}

/** escalate 升级载荷块（问询 detail 段——triage 四节建议全文上浮，缺席节略） */
function adviceBlock(
  advice: NonNullable<
    Extract<LoopEscalation, { kind: 'blocked-ask-user' }>['advice']
  >,
): readonly string[] {
  return [
    '',
    '处置分析建议（triage 升级载荷）：',
    ...(advice.classification !== undefined
      ? [`- 问题归类: ${advice.classification}`]
      : []),
    ...(advice.disposition !== undefined
      ? [`- 建议处置: ${advice.disposition}`]
      : []),
    ...(advice.delegateTarget !== undefined
      ? [`- 建议委派目标: ${advice.delegateTarget}`]
      : []),
    ...(advice.evidencePointers !== undefined &&
    advice.evidencePointers.length > 0
      ? [`- 证据指针: ${advice.evidencePointers.join('；')}`]
      : []),
  ]
}

/** blocked/disposition-over-limit 问询材料（detail = 任务源 + 任务 + 阻塞原因全文 + 历史 + 建议） */
function blockedAskMaterial(
  escalation: Extract<
    LoopEscalation,
    { kind: 'blocked-ask-user' | 'disposition-over-limit' }
  >,
): EscalationAskMaterial {
  const capped = escalation.kind === 'disposition-over-limit'
  return {
    header: '派发循环裁决',
    question: capped
      ? `任务 ${escalation.task.slug}/${escalation.task.localId} 无法自动处理（自动分析 ${String(escalation.attempts)} 次未成功），需要你决定下一步`
      : `任务 ${escalation.task.slug}/${escalation.task.localId} 无法自动处理，需要你决定下一步`,
    detail: [
      `任务源: ${escalation.source.slug}`,
      `任务: ${escalation.task.localId} ${escalation.task.title}`,
      '',
      '阻塞原因（全文）：',
      escalation.reason,
      ...historyBlock(escalation.history),
      ...(!capped && escalation.advice !== undefined
        ? adviceBlock(escalation.advice)
        : []),
    ].join('\n'),
    options: ESCALATION_OPTIONS,
  }
}

/** fix-chain-over-limit 问询材料（修复链深度行随 depth 在场追加） */
function fixChainOverLimitMaterial(
  escalation: Extract<LoopEscalation, { kind: 'fix-chain-over-limit' }>,
): EscalationAskMaterial {
  return {
    header: '派发循环裁决',
    question: `任务 ${escalation.task.slug}/${escalation.task.localId} 的修复链已达上限（${escalation.limit !== undefined ? String(escalation.limit) : '?'} 级），需要你决定下一步`,
    detail: [
      `任务源: ${escalation.source.slug}`,
      `任务: ${escalation.task.localId} ${escalation.task.title}`,
      ...(escalation.depth !== undefined
        ? [
            `修复链深度: ${String(escalation.depth)}（上限 ${escalation.limit !== undefined ? String(escalation.limit) : '?'}）`,
          ]
        : []),
      '',
      '阻塞原因（全文）：',
      escalation.reason,
      ...historyBlock(escalation.history),
    ].join('\n'),
    options: ESCALATION_OPTIONS,
  }
}

/** worker-no-settlement 问询材料（处置口径三行 + worker 输出摘录） */
function noSettlementMaterial(
  escalation: Extract<LoopEscalation, { kind: 'worker-no-settlement' }>,
): EscalationAskMaterial {
  const excerpt = escalation.report.slice(0, 800)
  return {
    header: '派发循环裁决',
    question: `任务 ${escalation.taskKey} 的执行子代理跑完了但没有结算（回合正常结束，未调用 submit_task），需要你处置`,
    detail: [
      `任务源: ${escalation.source.slug}`,
      `任务: ${escalation.taskKey}`,
      `worker 会话: ${escalation.workerSessionId}（最终报告全文见该会话日志）`,
      '',
      '处置口径：',
      '1. 核实 worker 的报告与落盘证据后，直接对任务 submit_task 代为结算（任务仍为 in_progress，可代结算）',
      '2. 证据不成立或报告自相矛盾：按需重派（dispatch_task resume=true）或建修复任务',
      '3. 不要按原简报重跑——同一份简报会复现同一结果',
      '',
      'worker 最终输出（摘录）：',
      excerpt,
    ].join('\n'),
    options: ESCALATION_OPTIONS,
  }
}

/** phase-gate 问询材料（持有原因全文 + 链上滞留卡清单） */
function phaseGateMaterial(
  escalation: Extract<LoopEscalation, { kind: 'phase-gate' }>,
): EscalationAskMaterial {
  return {
    header: '派发循环裁决',
    question: `任务源 ${escalation.source.slug} 的验证任务被实现链阶段门持续持有（机械等待已达上限），需要你决定下一步`,
    detail: [
      `任务源: ${escalation.source.slug}`,
      '',
      '持有原因（全文）：',
      escalation.reason,
      '',
      '链上滞留卡:',
      ...escalation.unsettled.map(
        (card) => `- ${card.slug}/${card.localId} ${card.taskStatus}`,
      ),
    ].join('\n'),
    options: ESCALATION_OPTIONS,
  }
}

/** unclaimed-bugs 问询材料（未承接 bug 清单 + 判定原文） */
function unclaimedBugsMaterial(
  escalation: Extract<LoopEscalation, { kind: 'unclaimed-bugs' }>,
): EscalationAskMaterial {
  return {
    header: '派发循环裁决',
    question: `任务源 ${escalation.source.slug} 仍有 open bug 未建立承接修复链，循环不收口，需要你决定下一步`,
    detail: [
      `任务源: ${escalation.source.slug}`,
      '未承接 bug 清单:',
      ...escalation.bugs.map(
        (bug) => `- ${bug.taskKey} ${bug.summary}（bug_id ${bug.bugId}）`,
      ),
      '',
      '判定原文：',
      escalation.reason,
    ].join('\n'),
    options: ESCALATION_OPTIONS,
  }
}

/**
 * 升级事件 → 问询材料（纯函数——每类升级事件的 question/detail 组装；detail 恒含 reason
 * 原文与处置历史（在场者），裁决问询 = 分级呈现第三档全文档）。
 */
export function renderEscalationAsk(
  escalation: LoopEscalation,
): EscalationAskMaterial {
  switch (escalation.kind) {
    case 'blocked-ask-user':
    case 'disposition-over-limit':
      return blockedAskMaterial(escalation)
    case 'fix-chain-over-limit':
      return fixChainOverLimitMaterial(escalation)
    case 'worker-abort-over-limit':
      return {
        header: '派发循环裁决',
        question: `任务 ${escalation.taskKey} 的执行子代理反复异常退出（${String(escalation.attempts)} 次），需要你决定下一步`,
        detail: [
          `任务源: ${escalation.source.slug}`,
          `任务: ${escalation.taskKey}`,
          `异常退出次数: ${String(escalation.attempts)}（已超出自动重试上限）`,
        ].join('\n'),
        options: ESCALATION_OPTIONS,
      }
    case 'worker-no-settlement':
      return noSettlementMaterial(escalation)
    case 'halted':
      return {
        header: '派发循环裁决',
        question: `任务源 ${escalation.source.slug} 的执行环境连续 ${String(escalation.attempts)} 次启动失败，循环已停止`,
        detail: [
          '任务源: ' + escalation.source.slug,
          '',
          '失败原因（全文）：',
          escalation.reason,
        ].join('\n'),
        options: ESCALATION_OPTIONS,
      }
    case 'settle-landing-rejected':
      return {
        header: '派发循环裁决',
        question: `任务 ${escalation.taskKey} 的提交不在其所属分支上（或核验过程出错），任务已恢复为可重新执行的状态，需要你决定下一步`,
        detail: [
          `任务源: ${escalation.source.slug}`,
          `任务: ${escalation.taskKey}`,
          '',
          '核验结论（全文）：',
          escalation.reason,
        ].join('\n'),
        options: ESCALATION_OPTIONS,
      }
    case 'rate-limit':
      return {
        header: '派发循环裁决',
        question: `任务 ${escalation.taskKey} 因 LLM 供应商流控无法执行（限流窗口内重试必再撞限流），循环已挂起——流控解除后需要你决定下一步`,
        detail: [
          `任务源: ${escalation.source.slug}`,
          `任务: ${escalation.taskKey}`,
          '',
          '流控原因（全文）：',
          escalation.reason,
        ].join('\n'),
        options: ESCALATION_OPTIONS,
      }
    case 'recurrence-escalation':
      return {
        header: '派发循环裁决',
        question: `任务 ${escalation.taskKey} 的缺陷已同缝复发 ${String(escalation.count)} 次，盲试修复派发被软拒绝——建议先升级排查建模（如委派具备形式化建模能力的专家；缺席可降级主会话自查），需要你决定下一步`,
        detail: [
          `任务源: ${escalation.source.slug}`,
          `任务: ${escalation.taskKey}`,
          `复发链: ${escalation.chain.join(' → ')}（同缝计数 ${String(escalation.count)} ≥ 阈值）`,
          '',
          '拒绝原因（全文）：',
          escalation.reason,
        ].join('\n'),
        options: ESCALATION_OPTIONS,
      }
    case 'task-paused':
      return {
        header: '派发循环裁决',
        question: `任务 ${escalation.taskKey} 已被暂停，需要你决定下一步`,
        detail: [
          `任务源: ${escalation.source.slug}`,
          `任务: ${escalation.taskKey}`,
          '',
          '暂停原因（全文）：',
          escalation.reason,
        ].join('\n'),
        options: ESCALATION_OPTIONS,
      }
    case 'phase-gate':
      return phaseGateMaterial(escalation)
    case 'unclaimed-bugs':
      return unclaimedBugsMaterial(escalation)
    case 'deadlock':
      return {
        header: '派发循环裁决',
        question: `任务源 ${escalation.source.slug} 没有可执行的任务且有任务阻塞中，需要你决定下一步`,
        detail: [
          `任务源: ${escalation.source.slug}`,
          '阻塞清单:',
          ...escalation.blockedItems.map(
            (item) => `- ${item.taskKey} ${item.note}`,
          ),
        ].join('\n'),
        options: ESCALATION_OPTIONS,
      }
  }
}

/**
 * 建 userQuestions 第三层挂钩（装配单例——循环驱动器 deps.escalation 注入）：
 * escalate = 问询材料渲染 → ask 面投递（agent 经 resolveAgent 随载）→ 三路收束 → 裁决
 * 回执送达主会话（notifyReceipt——闭环断环修复：人已答必须有回响）。
 * fail-soft：ask 面故障只告警（裁决问询缺席 = 静默终局——循环正确性不依赖问询通道，R4
 * 同源）；回执面故障同径只告警。
 */
export function createUserQuestionsEscalation(
  deps: UserQuestionsEscalationDeps,
): LoopEscalationHook {
  return {
    async escalate(escalation: LoopEscalation): Promise<void> {
      const material = renderEscalationAsk(escalation)
      let agent: Agent | undefined
      try {
        agent = deps.resolveAgent?.(escalation.ownerSessionId)
      } catch {
        agent = undefined // 解析失败 = 无 agent 问询（fail-soft 同径）
      }
      const outcome = await askOption(
        deps.ask,
        {
          id: ESCALATION_QUESTION_ID,
          header: material.header,
          question: material.question,
          detail: material.detail,
          options: material.options,
        },
        undefined,
        agent,
      )
      if (outcome.kind === 'failed') {
        emitForgeDiag(deps.diag, {
          level: 'warn',
          event: 'forge-adjudication',
          message: `forge loop adjudication ask failed (${escalation.kind}): ${outcome.reason}`,
          sessionId: escalation.ownerSessionId,
        })
      }
      if (deps.notifyReceipt === undefined) return
      const receipt = renderEscalationReceipt(escalation, outcome)
      try {
        // 回执唤醒径（loop-event-delivery）：send(nextStep, true) 即时唤醒主 agent——
        // 含答案文本（裁决 label 全文在 receipt.text），人已答必有回响且有唤醒。
        await deps.notifyReceipt(escalation.ownerSessionId, receipt.text, {
          wakeup: true,
          headline: receipt.headline,
        })
      } catch (cause) {
        emitForgeDiag(deps.diag, {
          level: 'warn',
          event: 'forge-adjudication',
          message: `forge loop adjudication receipt failed (${escalation.kind}): ${cause instanceof Error ? cause.message : String(cause)}`,
          sessionId: escalation.ownerSessionId,
        })
      }
    },
  }
}
