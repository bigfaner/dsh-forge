// commands · /forge-schedule 指令（建链主径 +
// stop 分支）：指令定义（描述与 input.hint 写明用法，提示含建链与 stop 示例）、
// 给定选中的 spec 顺序后写 forge/schedule created 事件（chainId = UUID，写入经
// schedule/projection.ts 的 appendForgeScheduleEvent 单点）、回执列出编排顺序、
// 经 agent.steer 向会话排一条用户消息（循 /forge-spec handler 的 forgeSpecUserMessage
// 先例——由主会话按接力指示启动链头）。handler 不启动循环（已裁决）。
// stop 分支：经投影读缝（chainOf + 会话锚）现查当前链头与是否未结束——未结束写
// stopped 事件（reason = schedule-stopped-by-command），已写过（open=false）不重复写；
// 只写事件与回执，不触达任务循环的任何停止面；无活跃编排回执说明；投影缝缺席 error
// 回执零事件。空输入走问询建链：候选过滤与分组排列落 schedule/questions.ts
// （已批准 ∧ 无 retro-done；执行顺序跟随排列）。
import { FORGE_SCHEDULE_EVENT_TYPE } from '@dsh-forge/lib-api/dto/forge'
import {
  appendForgeScheduleEvent,
  chainHeadOf,
  type ForgeScheduleProjectionHandle,
  type ForgeScheduleState,
} from '../schedule/projection.js'
import {
  askNodeRemovalSelection,
  askNodeAppendSelection,
  askSpecSelection,
  removableSlugsOf,
  type MultiSelectAskFace,
  type ScheduleQuestionsDeps,
} from '../schedule/questions.js'
import type { CheckpointRow } from '../domain/checkpoints/service.js'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { HandoffSessionFace } from '../progress/index.js'
import {
  CHAIN_DISPATCH_WORDING,
  forgeScheduleNoticeMessage,
  type ForgeScheduleNoticeMessage,
} from '../schedule/chain.js'

import type {
  ForgeCommandDefinition,
  ForgeCommandInvocation,
  ForgeCommandResult,
  ForgeDiagEmitFace,
} from '../faces.js'
import { emitForgeDiag } from '../faces.js'

/** 指令名（无前导斜杠——官方 CommandDefinition.name 口径） */
export const FORGE_SCHEDULE_COMMAND_NAME = 'forge-schedule'

/** 指令描述（发现 UI 的人类可读摘要——写明用法） */
export const FORGE_SCHEDULE_DESCRIPTION =
  '把已批准的 spec 串成自动编排链，逐个做完，节点之间不停下来等人；输入 add 追加节点、remove 移除节点、stop 停止本会话的编排'

/** 输入提示（composer hint——含建链、追加、移除与 stop 的示例） */
export const FORGE_SCHEDULE_INPUT_HINT =
  '直接回车从已批准的 spec 中多选建链编排；输入 stop 停止编排。示例：/forge-schedule（建链）、/forge-schedule add（追加节点）、/forge-schedule remove（移除节点）、/forge-schedule stop（停止编排）'

/** stop 写入的停止原因（载荷 reason 值域成员——schedule/projection.ts FORGE_SCHEDULE_STOP_REASONS 同源） */
export const FORGE_SCHEDULE_STOP_REASON_BY_COMMAND =
  'schedule-stopped-by-command'

/** 空输入最小占位回执（问询缝未接 = 行为零变化降级——缝接线后不再出现） */
export const EMPTY_INPUT_PLACEHOLDER_TEXT =
  'spec 多选问询尚未启用——请带 spec 顺序执行：/forge-schedule <slug…>'

/** stop 回执：无活跃编排（含已写过 stopped 的幂等径——同一文案说明无可停止对象） */
export const STOP_NOTHING_ACTIVE_TEXT =
  '当前没有可停止的编排——没有活跃编排，或编排已经停止'

/** 问询后未选择任何选项的回执（未编排：不建链、不写事件） */
export const NONE_SELECTED_TEXT =
  '未编排——未选择任何 spec，未建链、未写任何事件'

/** remove 回执：无可移除节点（编排内全部节点要么是链头要么已收口——不问询不写事件） */
export const REMOVE_NO_NODES_TEXT =
  '编排内没有可移除的节点——只有链头与已收口节点可保留，其余才可移除'

/** remove 回执：无活跃编排（含已写过 stopped 的幂等径——同一文案说明无可移除对象） */
export const REMOVE_NOTHING_ACTIVE_TEXT =
  '当前没有可移除的编排——没有活跃编排，或编排已经停止'

/** remove 回执：提问通道缺席（移除问询无法投递——报错不静默，零事件） */
export const REMOVE_ASK_CHANNEL_MISSING_TEXT =
  '节点未移除：提问通道缺席，移除多选问询无法投递（未写任何事件）'

/** remove 回执：投影读缝缺席（无法读编排状态——诚实降级，零事件） */
export const REMOVE_SEAM_MISSING_TEXT =
  '节点移除失败：编排状态投影读缝缺席，无法读取当前编排（未写任何事件）'

/** remove 回执：投影状态读取异常（fail-soft 报错——宁可拒不写） */
export const REMOVE_STATE_READ_FAILED_TEXT =
  '节点移除失败：编排状态读取异常，未写任何事件（可重试 /forge-schedule remove）'

/** remove 回执：问询后未选择任何节点（不写事件） */
export const REMOVE_NONE_SELECTED_TEXT = '未移除——未选择任何节点，未写任何事件'

/** remove 回执：问询被取消（不写事件） */
export const REMOVE_CANCELLED_TEXT = '已取消——未移除'

/** remove 复检拒绝回执：问询期间编排已变化（整体拒绝、一个不移除——AC 二.9） */
export const REMOVE_CHAIN_CHANGED_TEXT =
  '节点未移除：编排已变化，请重试 /forge-schedule remove'

/** add 回执：无可追加的 spec（候选 = 已批准 ∧ 未记 retro-done ∧ 不在当前链内——不问询不写事件） */
export const ADD_NO_SPECS_TEXT =
  '当前没有可追加的 spec——没有已批准、未收口且不在当前编排内的 spec（未写任何事件）'

/** add 回执：无活跃编排（含已写过 stopped 的幂等径——同一文案说明无可追加对象） */
export const ADD_NOTHING_ACTIVE_TEXT =
  '当前没有可追加的编排——没有活跃编排，或编排已经停止'

/** add 回执：编排节点已全部收口（残态视同已结束——没有可追加的编排，不问询不写事件） */
export const ADD_CHAIN_ALL_DONE_TEXT =
  '当前没有可追加的编排——编排的节点已全部收口'

/** add 回执：投影读缝缺席（无法读编排状态——诚实降级，零事件） */
export const ADD_SEAM_MISSING_TEXT =
  '节点追加失败：编排状态投影读缝缺席，无法读取当前编排（未写任何事件）'

/** add 回执：投影状态读取异常（fail-soft 报错——宁可拒不写） */
export const ADD_STATE_READ_FAILED_TEXT =
  '节点追加失败：编排状态读取异常，未写任何事件（可重试 /forge-schedule add）'

/** add 回执：提问通道缺席（追加问询无法投递——报错不静默，零事件） */
export const ADD_ASK_CHANNEL_MISSING_TEXT =
  '节点未追加：提问通道缺席，追加多选问询无法投递（未写任何事件）'

/** add 回执：会话检出根不可解析（spec 清单不可查——报错不静默，零事件） */
export const ADD_CWD_UNRESOLVABLE_TEXT =
  '节点未追加：无法解析会话检出根（cwd），spec 清单不可查（未写任何事件）'

/** add 回执：问询后未选择任何节点（不写事件） */
export const ADD_NONE_SELECTED_TEXT = '未追加——未选择任何 spec，未写任何事件'

/** add 回执：问询被取消（不写事件） */
export const ADD_CANCELLED_TEXT = '已取消——未追加'

/** add 复检拒绝回执：问询期间编排已结束或已变化（链被 stop 换新链 节点全部收口——零事件） */
export const ADD_CHAIN_CHANGED_TEXT =
  '节点未追加：编排已结束或已变化，请重试 /forge-schedule add'

/** stop 回执：投影缝缺席（无法读编排状态——诚实降级，零事件） */
export const STOP_SEAM_MISSING_TEXT =
  '编排停止失败：编排状态投影读缝缺席，无法读取当前编排（未写任何事件）'

/** 建链回执：投影注册缝缺席（无法登记/读编排状态——诚实报错，零事件；诊断 warn 随行） */
export const CHAIN_CREATION_SEAM_MISSING_TEXT =
  '编排未创建：编排状态投影注册缝缺席，无法登记编排（未写任何事件）'

/** 建链回执：提问通道缺席（多选问询无法投递——报错不静默，零事件） */
export const ASK_CHANNEL_MISSING_TEXT =
  '编排未创建：提问通道缺席，spec 多选问询无法投递（未写任何事件）'

/** 建链回执：显式 slug 输入 split 后为空（空串/纯分隔符——零事件零副作用，不建空链） */
export const EMPTY_SLUGS_REJECTION_TEXT =
  '编排未创建：未从输入解析出任何 spec slug（输入为空或只含分隔符），未写任何事件'

/** 建链回执：投影状态读取异常（fail-soft 报错——无法核实无未结束编排，宁可拒不写） */
export const CHAIN_CREATION_STATE_READ_FAILED_TEXT =
  '编排未创建：编排状态读取异常，未写任何事件（可重试 /forge-schedule）'

/** 建链拒绝回执：在跑容器已记 retro-done——收编拒绝（AC 一.2 逐字文案） */
export function retroDoneRecordedRejectionText(slug: string): string {
  return `建链被拒：本会话在跑循环的容器（${slug}）已记收口，不可收编`
}

/** 建链拒绝回执：收口状态不可确认（读缝未装配 / cwd 缺席 / 查询抛错三径共用——宁拒不误收编） */
export function retroDoneUnverifiableRejectionText(slug: string): string {
  return `建链被拒：无法确认在跑容器的收口状态（容器 ${slug}）——检查点不可查，未写任何事件`
}

/** 建链拒绝回执：已有未结束的编排（AC 三.23——回执附 stop 指引：升版旧链/残态链的收口出口） */
export function chainOpenRejectionText(chainId: string): string {
  return `建链被拒：已有未结束的编排链（${chainId}）——请先执行 /forge-schedule stop 停止当前编排；若该编排的节点实际已全部收口，请 /forge-schedule stop 后重新建链`
}

/** 选中径移出说明（节点在问询期间已收口——用户须知该节点不入链、循环照常推进；单测锚 droppedDuringSelection 径） */
export function droppedDuringSelectionText(slug: string): string {
  return `${slug} 在选择期间已收口，未纳入编排`
}

/** 链收口补写 stopped 的停止原因（FORGE_SCHEDULE_STOP_REASONS 值域成员——末节点收口/残态闭合共用） */
export const FORGE_SCHEDULE_STOP_REASON_CHAIN_COMPLETED = 'chain-completed'

/** 残态谓词（AC 三.13）：open ∧ done 覆盖 slugs——node-done 全写成功、紧随的 stopped 写失败 */
function chainFullyDoneOf(state: ForgeScheduleState): boolean {
  return (
    state.slugs.length > 0 &&
    state.slugs.every((slug) => state.done.includes(slug))
  )
}

/** 未结束且未全部收口的编排谓词（单测锚）：open ∧ 有 chainId ∧ done 未覆盖 slugs——门与写前复检共用单点；命中即收窄 chainId 为 string（调用点不再重复判空） */
export function chainUnfinishedNotFullyDoneOf(
  state: ForgeScheduleState,
): state is ForgeScheduleState & { readonly chainId: string } {
  return state.open && state.chainId !== null && !chainFullyDoneOf(state)
}

/**
 * 残态闭合补写（host.md §8——建链径唯一自愈写点）：读到 open ∧ 节点已全部收口时，
 * 写新链 created 前先补写一条 chainId 为旧链的 stopped（reason=chain-completed）——
 * 先闭合旧链再开新链是写序约定（先例：后到的 stopped 会按 chainId 不匹配被折叠忽略，
 * 顺序颠倒折叠语义上也不出错，但写序保证会话日志可读）。补写失败不阻断建链
 * （appendForgeScheduleEvent 内部 fail-soft 不抛）。调用点与 stateOf 读取在同一同步段
 * （host.md §9③——复检到两次写入之间不插 await），补写后不重读投影。
 */
function closeResidualChainBeforeCreation(
  deps: ForgeScheduleDeps,
  session: HandoffSessionFace,
): void {
  const handle = deps.chainOf?.()
  if (handle === undefined) return
  let state: ForgeScheduleState
  try {
    state = handle.stateOf(session)
  } catch {
    return
  }
  if (!state.open || state.chainId === null || !chainFullyDoneOf(state)) return
  appendForgeScheduleEvent(
    session,
    {
      action: 'stopped',
      chainId: state.chainId,
      slugs: state.slugs,
      reason: FORGE_SCHEDULE_STOP_REASON_CHAIN_COMPLETED,
    },
    deps.diag,
  )
}

/**
 * handler 依赖（装配方注入；链读缝等由后续任务按设计 §2 补齐）
 */
export interface ForgeScheduleDeps {
  /** 诊断发射缝（事件写入失败 warn 留痕走 diag 面） */
  readonly diag?: ForgeDiagEmitFace
  /** 问询取数缝（spec 清单/锚点现查 + 检查点域服务 + 任务读面（实现中候选可续跑判定，缺席即不可用）——缺席 = 空输入占位降级） */
  readonly specQuestions?: ScheduleQuestionsDeps
  /** 多选问询收束面（EscalationAskFace 同构——缺席 = 空输入占位降级） */
  readonly ask?: MultiSelectAskFace
  /**
   * 建链时捕获 owner 会话引用（读缝备选——retro-done 判定钩子
   * 的 stateOf 会话锚；host/index.ts 装配闭包承接持有。缺席 = 不捕获，钩子径零判定降级）。
   */
  readonly onChainCreated?: (session: HandoffSessionFace) => void
  /**
   * 投影句柄读缝（stop 分支消费——现查不缓存，AGENTS 1.6；句柄未就绪/缝缺席 =
   * stop 回执报错、零事件写入）。
   */
  readonly chainOf?: () => ForgeScheduleProjectionHandle | undefined
  /**
   * 链 owner 会话锚读缝（stop 分支的 stateOf 会话参数备选——调用会话缺席时兜底；
   * 缺席 = 视同无活跃编排）。
   */
  readonly sessionAnchorOf?: () => HandoffSessionFace | undefined
  /**
   * 会话活循环读缝（建链拒绝门——ownerSingleActiveRejection 同源读数；
   * ownerSessionId → 活循环视图（含挂起中），无 = undefined。缺席 = 该门关闭）。
   */
  readonly activeLoopOf?: (
    ownerSessionId: string,
  ) => { readonly slug: string } | undefined
}

/** agent 结构化鸭子读（官方 Agent 子面：session / steer——零上游 import，forge-spec 同纪律） */
interface ForgeScheduleAgentDuck {
  readonly session?: HandoffSessionFace
  readonly steer?: (message: ForgeScheduleNoticeMessage) => void
}

/** 会话检出根（run-dag-tasks 同径鸭子读：header.cwd ?? session.cwd——零上游 import） */
function cwdOfDuck(
  duck: ForgeScheduleAgentDuck | undefined,
): string | undefined {
  const session = duck?.session as
    | { readonly cwd?: string; readonly header?: { readonly cwd?: string } }
    | undefined
  return session?.header?.cwd ?? session?.cwd
}
/**
 * 建链接力消息（forgeScheduleNoticeMessage 同形：id 铸造 + role/content/source）。
 * source.kind='forge-schedule' 携带 chainId——消费端按编排接力语境分派；文本块在后。
 * 只在建链时发这一次；后续每个节点收口各发一条节点通知。droppedNotice 在场（移出编排径）= 文本以该说明行开头，缺省分支输出逐字节不变。
 */
function forgeScheduleUserMessage(
  chainId: string,
  slugs: readonly string[],
  droppedNotice?: string,
): ForgeScheduleNoticeMessage {
  const [head] = slugs
  const body = [
    `立即对链头 ${head} 执行 dispatch_task 启动任务循环（${CHAIN_DISPATCH_WORDING}）。`,
    '每个节点收口后会收到下一条节点通知，按通知逐节点推进。',
  ]
  const text =
    droppedNotice === undefined
      ? body.join('\n')
      : [droppedNotice, ...body].join('\n')
  return forgeScheduleNoticeMessage(
    chainId,
    text,
    `编排链已创建：${slugs.join(' → ')}`,
  )
}

/** 建链回执（列出编排顺序——AC 口径）；droppedNotice 在场 = 首行之后紧跟插入该说明行（移出编排径） */
function chainCreatedReceipt(
  chainId: string,
  slugs: readonly string[],
  droppedNotice?: string,
): string {
  const lines = slugs.map((slug, index) => `${index + 1}. ${slug}`)
  return [
    `编排链已创建（${chainId}）`,
    ...(droppedNotice === undefined ? [] : [droppedNotice]),
    '编排顺序：',
    ...lines,
  ].join('\n')
}

/**
 * 输入 → slug 顺序（空白或中文逗号分隔，保持书写序）。
 * split 后为空（trim 非空的纯分隔符输入如 `，`）= null——写前校验拒绝建空链（bug B2）。
 */
function slugsOf(rawInput: string): readonly [string, ...string[]] | null {
  const slugs = rawInput
    .split(/[\s，,]+/)
    .map((slug) => slug.trim())
    .filter((slug) => slug !== '')
  if (slugs.length === 0) return null
  return tupleOf(slugs)
}

export type ExplicitSlugsPlan =
  | { readonly kind: 'ok'; readonly slugs: readonly [string, ...string[]] }
  | { readonly kind: 'none-selected' }
  | { readonly kind: 'reject-running-not-first'; readonly runningSlug: string }

/** 建链拒绝回执：在跑容器不在首位（显式输入把它写在了后面——回执附改写指引，零事件；单测锚 explicitSlugsPlanOf reject 径） */
export function runningNotFirstRejectionText(slug: string): string {
  return `编排未创建：在跑容器（${slug}）须排在首位——请将其写为第一个节点（未写任何事件）`
}

/**
 * 显式 slug 输入 → 编排计划（单测锚）：去重保序；在跑容器在场时强制提为首位（其余剔除）、
 * 只选了在跑容器 = none-selected、在跑容器被排后 = reject——三个分支决定是否放行建链。
 */
export function explicitSlugsPlanOf(
  slugs: readonly [string, ...string[]],
  runningSlug?: string,
): ExplicitSlugsPlan {
  const deduped = [...new Set(slugs)]
  if (runningSlug === undefined) return { kind: 'ok', slugs: tupleOf(deduped) }
  if (deduped.includes(runningSlug) && deduped[0] !== runningSlug)
    return { kind: 'reject-running-not-first', runningSlug }
  const rest = deduped.filter((slug) => slug !== runningSlug)
  if (rest.length === 0) return { kind: 'none-selected' }
  return { kind: 'ok', slugs: [runningSlug, ...rest] }
}

function tupleOf(slugs: readonly string[]): readonly [string, ...string[]] {
  const [head, ...tail] = slugs
  return [head!, ...tail]
}

/** stop 回执（链已停止——列链 id 与编排清单；文案说明任务循环不受影响） */
function chainStoppedReceipt(
  chainId: string,
  slugs: readonly string[],
): string {
  return [
    `编排链已停止（${chainId}，节点 ${slugs.join(' → ')}）。`,
    '只停止了编排推进——正在运行的任务循环不受影响。',
  ].join('\n')
}

/**
 * stop 分支（只写事件与回执——不触达任务循环的任何停止面）：
 * 1. 投影读缝现查（chainOf——句柄未就绪/缝缺席 = error 回执、零事件）；
 * 2. 会话锚：调用会话（agent.session）优先，缺席兜底 deps.sessionAnchorOf——双缺席
 * 视同无活跃编排回执（stateOf 是本会话语义：无锚即无本会话编排可读）；
 * 3. stateOf 抛错 = error 回执 + warn 留痕（fail-soft 不外溢）；
 * 4. 链 open 为假（已写过 stopped 本会话无编排）→ 无活跃编排回执，不重复写；
 * 5. 未结束 → appendForgeScheduleEvent 单点写 stopped（写入用会话锚 anchor——兜底径与 chain.ts stopChain 同形态；reason =
 * schedule-stopped-by-command）+ 回执确认。
 */
async function runStop(
  deps: ForgeScheduleDeps,
  session: HandoffSessionFace | undefined,
): Promise<ForgeCommandResult> {
  const handle = deps.chainOf?.()
  if (deps.chainOf === undefined || handle === undefined) {
    return { kind: 'error', text: STOP_SEAM_MISSING_TEXT }
  }
  const anchor = session ?? deps.sessionAnchorOf?.()
  if (anchor === undefined || anchor === null) {
    // null 锚与无锚同义（无会话身份可写）——走无活跃编排回执
    return { kind: 'success', text: STOP_NOTHING_ACTIVE_TEXT }
  }
  let state: ForgeScheduleState
  try {
    state = handle.stateOf(anchor)
  } catch (cause) {
    emitForgeDiag(deps.diag, {
      level: 'warn',
      event: 'forge-schedule',
      message: `stop 分支投影读取异常（fail-soft 零事件）：${cause instanceof Error ? cause.message : String(cause)}`,
      ...(session !== undefined ? { sessionId: session.id } : {}),
    })
    return {
      kind: 'error',
      text: '编排停止失败：编排状态读取异常，未写任何事件（可重试 /forge-schedule stop）',
    }
  }
  if (!state.open || state.chainId === null) {
    return { kind: 'success', text: STOP_NOTHING_ACTIVE_TEXT }
  }
  appendForgeScheduleEvent(
    anchor,
    {
      action: 'stopped',
      chainId: state.chainId,
      slugs: state.slugs,
      reason: FORGE_SCHEDULE_STOP_REASON_BY_COMMAND,
    },
    deps.diag,
  )
  return {
    kind: 'success',
    text: chainStoppedReceipt(state.chainId, state.slugs),
  }
}

/** remove 回执（列出移除项与移除后的完整编排顺序——AC 二.12） */
function nodesRemovedReceipt(
  chainId: string,
  removed: readonly string[],
  slugs: readonly string[],
): string {
  const lines = slugs.map((slug, index) => `${index + 1}. ${slug}`)
  return [
    `节点已移出编排（${chainId}）`,
    `移除：${removed.join('、')}`,
    '编排顺序：',
    ...lines,
  ].join('\n')
}

/** add 回执（列出追加项与追加后的完整编排顺序——AC 一.13） */
function nodesAddedReceipt(
  chainId: string,
  added: readonly string[],
  slugs: readonly string[],
): string {
  const lines = slugs.map((slug, index) => `${index + 1}. ${slug}`)
  return [
    `节点已追加编排（${chainId}）`,
    `追加：${added.join('、')}`,
    '编排顺序：',
    ...lines,
  ].join('\n')
}

/**
 * remove 分支（不收 slug，一律多选问询；尾随文本在路由处忽略）：
 * 门序（命中任一不问询、零事件——design host.md §7）：
 * 1. 投影读缝缺席 → error；2. 无会话锚 → 无活跃编排回执；
 * 3. stateOf 抛错 → error + warn；4. 链未 open → 无活跃编排回执；
 * 5. 节点已全部收口（残态）→ 无可移除节点回执；
 * 6. 提问通道缺席 → error；7. 候选（链内待执行节点）为空 → 无可移除节点回执；
 * 8. 多选问询（独立问询 id）→ 写前复检（重读 stateOf：链仍 open ∧ chainId 一致 ∧
 * 所选仍在链内 ∧ 非链头 ∧ 未收口，任一不满足整体拒绝）→ 同步写 updated 事件 + 回执。
 * 复检到写事件之间零 await；不 steer、不触达任务循环停止面（AC 二.13/14）。
 */
async function runRemove(
  deps: ForgeScheduleDeps,
  duck: ForgeScheduleAgentDuck | undefined,
  session: HandoffSessionFace | undefined,
  agent: Agent | undefined,
): Promise<ForgeCommandResult> {
  const handle = deps.chainOf?.()
  if (deps.chainOf === undefined || handle === undefined) {
    return { kind: 'error', text: REMOVE_SEAM_MISSING_TEXT }
  }
  const anchor = session ?? deps.sessionAnchorOf?.()
  if (anchor === undefined || anchor === null) {
    return { kind: 'success', text: REMOVE_NOTHING_ACTIVE_TEXT }
  }
  // stateOf 读取单点（fail-soft——抛错 warn 留痕不外溢，读缝现查不缓存）
  const readState = (): ForgeScheduleState | null => {
    try {
      return handle.stateOf(anchor)
    } catch (cause) {
      emitForgeDiag(deps.diag, {
        level: 'warn',
        event: 'forge-schedule',
        message: `remove 分支投影读取异常（fail-soft 零事件）：${cause instanceof Error ? cause.message : String(cause)}`,
        ...(session !== undefined ? { sessionId: session.id } : {}),
      })
      return null
    }
  }
  const state = readState()
  if (state === null)
    return { kind: 'error', text: REMOVE_STATE_READ_FAILED_TEXT }
  if (!state.open || state.chainId === null) {
    return { kind: 'success', text: REMOVE_NOTHING_ACTIVE_TEXT }
  }
  if (state.slugs.every((slug) => state.done.includes(slug))) {
    return { kind: 'success', text: REMOVE_NO_NODES_TEXT }
  }
  if (deps.ask === undefined) {
    return { kind: 'error', text: REMOVE_ASK_CHANNEL_MISSING_TEXT }
  }
  if (removableSlugsOf(state).length === 0) {
    return { kind: 'success', text: REMOVE_NO_NODES_TEXT }
  }
  const outcome = await askNodeRemovalSelection({
    state,
    ask: deps.ask.ask,
    agent,
  })
  if (outcome.kind === 'cancelled')
    return { kind: 'success', text: REMOVE_CANCELLED_TEXT }
  if (outcome.kind === 'none-selected')
    return { kind: 'success', text: REMOVE_NONE_SELECTED_TEXT }
  if (outcome.kind === 'failed') {
    return { kind: 'error', text: `节点未移除：${outcome.reason}` }
  }
  if (outcome.kind === 'empty')
    return { kind: 'success', text: REMOVE_NO_NODES_TEXT }
  // 写入前复检（问询 await 属链外段——复检到写事件之间零 await，§9）
  const next = readState()
  if (next === null)
    return { kind: 'error', text: REMOVE_STATE_READ_FAILED_TEXT }
  const head = chainHeadOf(next).head
  const selected = outcome.slugs
  const unchanged =
    next.open && next.chainId !== null && next.chainId === state.chainId
  const allStillRemovable =
    unchanged &&
    selected.every(
      (slug) =>
        next.slugs.includes(slug) && slug !== head && !next.done.includes(slug),
    )
  if (!allStillRemovable) {
    return { kind: 'error', text: REMOVE_CHAIN_CHANGED_TEXT }
  }
  const remaining = next.slugs.filter((slug) => !selected.includes(slug))
  // 链头恒留（不可移除）——remaining 必非空；解构收窄满足契约 min(1) 元组（bug B2 同形）
  const [first, ...rest] = remaining
  appendForgeScheduleEvent(
    anchor,
    { action: 'updated', chainId: next.chainId, slugs: [first!, ...rest] },
    deps.diag,
  )
  return {
    kind: 'success',
    text: nodesRemovedReceipt(next.chainId, selected, remaining),
  }
}

/**
 * add 分支（不收 slug，一律多选问询；尾随文本在路由处忽略）：
 * 门序（命中任一不问询、零事件——design host.md §7）：
 * 1. 投影读缝现查（候选过滤需要链内清单）→ 2. 会话锚（缺席 = 无活跃编排回执）→
 * 3. stateOf fail-soft 读取 → 4. 链未 open → 无活跃编排回执 →
 * 5. 节点已全部收口（残态视同已结束）→ 无可追加的编排回执 →
 * 6. 提问通道缺席 error → 7. cwd 解析（建链径鸭子读同形）→
 * 8. 多选问询（askNodeAppendSelection——候选 = 已批准 ∧ 未记 retro-done ∧ 不在链内，
 * 排列同建链，追加顺序跟随排列）。
 * 写前复检（重读 stateOf：链仍 open ∧ 节点未全部收口 ∧ chainId 与问询发起时一致——AC 一.10），
 * 任一不满足拒绝、零事件；通过 → 同步写 updated 事件（追加前 slugs 依序接上选中项）+ 回执。
 * 复检到写事件之间零 await（§9）；不 steer、不触达任务循环停止面（AC 一.14/15——本分支无
 * activeLoopOf 门，循环在跑照常追加）。
 */
async function runAdd(
  deps: ForgeScheduleDeps,
  duck: ForgeScheduleAgentDuck | undefined,
  session: HandoffSessionFace | undefined,
  agent: Agent | undefined,
): Promise<ForgeCommandResult> {
  const handle = deps.chainOf?.()
  if (deps.chainOf === undefined || handle === undefined) {
    return { kind: 'error', text: ADD_SEAM_MISSING_TEXT }
  }
  const anchor = session ?? deps.sessionAnchorOf?.()
  if (anchor === undefined || anchor === null) {
    return { kind: 'success', text: ADD_NOTHING_ACTIVE_TEXT }
  }
  // stateOf 读取单点（fail-soft——抛错 warn 留痕不外溢，读缝现查不缓存）
  const readState = (): ForgeScheduleState | null => {
    try {
      return handle.stateOf(anchor)
    } catch (cause) {
      emitForgeDiag(deps.diag, {
        level: 'warn',
        event: 'forge-schedule',
        message: `add 分支投影读取异常（fail-soft 零事件）：${cause instanceof Error ? cause.message : String(cause)}`,
        ...(session !== undefined ? { sessionId: session.id } : {}),
      })
      return null
    }
  }
  const state = readState()
  if (state === null) return { kind: 'error', text: ADD_STATE_READ_FAILED_TEXT }
  if (!state.open || state.chainId === null) {
    return { kind: 'success', text: ADD_NOTHING_ACTIVE_TEXT }
  }
  if (state.slugs.every((slug) => state.done.includes(slug))) {
    return { kind: 'success', text: ADD_CHAIN_ALL_DONE_TEXT }
  }
  if (deps.ask === undefined) {
    return { kind: 'error', text: ADD_ASK_CHANNEL_MISSING_TEXT }
  }
  const cwd = cwdOfDuck(duck)
  if (cwd === undefined) {
    return { kind: 'error', text: ADD_CWD_UNRESOLVABLE_TEXT }
  }
  if (deps.specQuestions === undefined) {
    return { kind: 'success', text: EMPTY_INPUT_PLACEHOLDER_TEXT }
  }
  const outcome = await askNodeAppendSelection({
    deps: deps.specQuestions,
    cwd,
    state,
    ask: deps.ask.ask,
    agent,
  })
  if (outcome.kind === 'cancelled')
    return { kind: 'success', text: ADD_CANCELLED_TEXT }
  if (outcome.kind === 'none-selected')
    return { kind: 'success', text: ADD_NONE_SELECTED_TEXT }
  if (outcome.kind === 'failed') {
    return { kind: 'error', text: `节点未追加：${outcome.reason}` }
  }
  if (outcome.kind === 'empty')
    return { kind: 'success', text: ADD_NO_SPECS_TEXT }
  // 写入前复检（问询 await 属链外段——复检到写事件之间零 await，§9）：
  // 链仍 open ∧ chainId 与问询发起时一致 ∧ 节点未全部收口，任一不满足拒绝、零事件
  const next = readState()
  if (next === null) return { kind: 'error', text: ADD_STATE_READ_FAILED_TEXT }
  const unchanged =
    next.open && next.chainId !== null && next.chainId === state.chainId
  const notAllDone = !next.slugs.every((slug) => next.done.includes(slug))
  if (!unchanged || !notAllDone) {
    return { kind: 'error', text: ADD_CHAIN_CHANGED_TEXT }
  }
  const merged = [...next.slugs, ...outcome.slugs]
  // 多选收束 selected 保证至少一项（none-selected 已在上游收口），追加后 slugs 必非空——契约 min(1) 在场
  const [first, ...rest] = merged
  appendForgeScheduleEvent(
    anchor,
    { action: 'updated', chainId: next.chainId, slugs: [first!, ...rest] },
    deps.diag,
  )
  return {
    kind: 'success',
    text: nodesAddedReceipt(next.chainId, outcome.slugs, merged),
  }
}

/** 建链门返回值：blocked = 拒绝回执（零副作用径）；allowed = 放行，可收编时携带在跑容器 slug */
export type ChainCreationGateOutcome =
  | { readonly kind: 'blocked'; readonly result: ForgeCommandResult }
  | { readonly kind: 'allowed'; readonly runningSlug?: string }

/**
 * 建链前置拒绝门（收编判定先于链状态判定；任一拒绝径零副作用——不写事件、不 steer、不发起问询）：
 * 投影注册缝缺席 → error 回执 + warn 诊断；会话缺席 → 放行；
 * activeLoopOf 命中（含挂起等人裁决）→ 收编复核：读缝/cwd 缺席、listCheckpoints 抛错
 * （warn 诊断留痕）、已记 retro-done 行 → 拒绝，无行 → 携带在跑容器 slug 落入下方链状态检查（两分支汇流后统一放行；Root cause: 收编径曾提前 return 绕过链状态检查，致「可收编 ∧ 已有 open 未全收口编排」时可建第二条链）；
 * chainUnfinishedNotFullyDoneOf 现查命中 → 拒绝回执附 stop 指引（残态链放行，
 * 由写点 closeResidualChainBeforeCreation 先补写旧链 stopped）；stateOf 抛错 = warn（宁可拒不写）。
 */
async function chainCreationGate(
  deps: ForgeScheduleDeps,
  session: HandoffSessionFace | undefined,
  duck: ForgeScheduleAgentDuck | undefined,
): Promise<ChainCreationGateOutcome> {
  const handle = deps.chainOf?.()
  if (deps.chainOf === undefined || handle === undefined) {
    emitForgeDiag(deps.diag, {
      level: 'warn',
      event: 'forge-schedule',
      message: '建链被拒：投影注册缝缺席，编排不可登记（零事件）',
      ...(session !== undefined ? { sessionId: session.id } : {}),
    })
    return {
      kind: 'blocked',
      result: { kind: 'error', text: CHAIN_CREATION_SEAM_MISSING_TEXT },
    }
  }
  if (session === undefined) return { kind: 'allowed' }
  const active = deps.activeLoopOf?.(session.id)
  let runningSlug: string | undefined
  if (active !== undefined && active !== null) {
    const slug = active.slug
    const questions = deps.specQuestions
    const checkpoints = questions?.checkpoints
    const cwd = cwdOfDuck(duck)
    if (
      questions === undefined ||
      checkpoints === undefined ||
      cwd === undefined
    ) {
      return {
        kind: 'blocked',
        result: {
          kind: 'error',
          text: retroDoneUnverifiableRejectionText(slug),
        },
      }
    }
    let rows: readonly CheckpointRow[]
    try {
      rows = await checkpoints.listCheckpoints({
        projectKey: questions.resolveProjectKey(cwd),
        slug,
        marks: ['retro-done'],
      })
    } catch (cause) {
      emitForgeDiag(deps.diag, {
        level: 'warn',
        event: 'forge-schedule',
        message: `建链被拒：在跑容器（${slug}）检查点查询异常，收口状态不可确认（零事件）：${cause instanceof Error ? cause.message : String(cause)}`,
        sessionId: session.id,
      })
      return {
        kind: 'blocked',
        result: {
          kind: 'error',
          text: retroDoneUnverifiableRejectionText(slug),
        },
      }
    }
    if (rows.length > 0) {
      return {
        kind: 'blocked',
        result: {
          kind: 'error',
          text: retroDoneRecordedRejectionText(slug),
        },
      }
    }
    runningSlug = slug
  }
  let state: ForgeScheduleState
  try {
    state = handle.stateOf(session)
  } catch (cause) {
    emitForgeDiag(deps.diag, {
      level: 'warn',
      event: 'forge-schedule',
      message: `建链被拒：编排状态读取异常（fail-soft 零事件）：${cause instanceof Error ? cause.message : String(cause)}`,
      sessionId: session.id,
    })
    return {
      kind: 'blocked',
      result: { kind: 'error', text: CHAIN_CREATION_STATE_READ_FAILED_TEXT },
    }
  }
  if (chainUnfinishedNotFullyDoneOf(state)) {
    return {
      kind: 'blocked',
      result: { kind: 'error', text: chainOpenRejectionText(state.chainId) },
    }
  }
  return {
    kind: 'allowed',
    ...(runningSlug !== undefined ? { runningSlug } : {}),
  }
}

export type RecheckAdoptionOutcome =
  | { readonly kind: 'reject'; readonly result: ForgeCommandResult }
  | { readonly kind: 'keep' }
  | { readonly kind: 'drop' }

/** 写前复检（问询径收编径专属，单测锚）：判定序即返回序——1 链未结束且未全收口 → reject；2 在跑不再命中 → drop；3 检查点读缝未装配/抛错（warn）→ reject「无法确认收口状态」；4 已记 retro-done → drop，否则 keep。检查点查询是写段前唯一 await，返回后到写入由调用点保证全同步。 */
async function recheckAdoptionBeforeCreate(
  deps: ForgeScheduleDeps,
  session: HandoffSessionFace,
  cwd: string,
): Promise<RecheckAdoptionOutcome> {
  const handle = deps.chainOf?.()
  if (handle !== undefined) {
    try {
      const state = handle.stateOf(session)
      if (chainUnfinishedNotFullyDoneOf(state)) {
        return {
          kind: 'reject',
          result: {
            kind: 'error',
            text: chainOpenRejectionText(state.chainId),
          },
        }
      }
    } catch (cause) {
      // fail-soft：读异常不拦截建链（写点自有同口径兜底）——留诊断可查
      emitForgeDiag(deps.diag, {
        level: 'warn',
        event: 'forge-schedule',
        message: `写前复检：编排状态读取异常，不拦截建链（写点自有同口径兜底，零事件）：${cause instanceof Error ? cause.message : String(cause)}`,
        sessionId: session.id,
      })
    }
  }
  const active = deps.activeLoopOf?.(session.id)
  if (active === undefined || active === null) return { kind: 'drop' }
  const slug = active.slug
  const questions = deps.specQuestions
  const checkpoints = questions?.checkpoints
  if (
    questions === undefined ||
    checkpoints === undefined ||
    typeof checkpoints.listCheckpoints !== 'function'
  ) {
    return {
      kind: 'reject',
      result: { kind: 'error', text: retroDoneUnverifiableRejectionText(slug) },
    }
  }
  let rows: readonly CheckpointRow[]
  try {
    rows = await checkpoints.listCheckpoints({
      projectKey: questions.resolveProjectKey(cwd),
      slug,
      marks: ['retro-done'],
    })
  } catch (cause) {
    emitForgeDiag(deps.diag, {
      level: 'warn',
      event: 'forge-schedule',
      message: `写前复检：在跑容器（${slug}）检查点查询异常，收口状态不可确认（零事件）：${cause instanceof Error ? cause.message : String(cause)}`,
      sessionId: session.id,
    })
    return {
      kind: 'reject',
      result: { kind: 'error', text: retroDoneUnverifiableRejectionText(slug) },
    }
  }
  if (rows.length > 0) return { kind: 'drop' }
  return { kind: 'keep' }
}

/** 空输入问询建链分支：门序 → 问询（runningSlug 传入——候选过滤 + 文案 + 首节点收束）→ 写前复检（收编径专属）→ 残态闭合 + created + steer；末参为门放行携带的在跑容器 slug */
async function runAskCreation(
  deps: ForgeScheduleDeps,
  duck: ForgeScheduleAgentDuck | undefined,
  session: HandoffSessionFace | undefined,
  agent: Agent | undefined,
  runningSlug?: string,
): Promise<ForgeCommandResult> {
  // 提问通道缺席 = error 回执（报错不静默，零副作用——AC 口径）
  if (deps.ask === undefined) {
    return { kind: 'error', text: ASK_CHANNEL_MISSING_TEXT }
  }
  // 取数缝未接 = 行为零变化占位降级（提问通道已在上方报错）
  const questions = deps.specQuestions
  if (questions === undefined) {
    return { kind: 'success', text: EMPTY_INPUT_PLACEHOLDER_TEXT }
  }
  const cwd = cwdOfDuck(duck)
  if (cwd === undefined) {
    return {
      kind: 'error',
      text: '编排未创建：无法解析会话检出根（cwd），spec 清单不可查',
    }
  }
  const outcome = await askSpecSelection(questions, {
    cwd,
    ask: deps.ask.ask,
    agent,
    ...(runningSlug !== undefined ? { runningSlug } : {}),
  })
  if (outcome.kind === 'failed') {
    return { kind: 'error', text: `编排未创建：${outcome.reason}` }
  }
  if (outcome.kind === 'empty') {
    return {
      kind: 'success',
      text: '当前没有可编排的 spec（已批准且未收口的清单为空）',
    }
  }
  if (outcome.kind === 'none-selected') {
    return { kind: 'success', text: NONE_SELECTED_TEXT }
  }
  if (outcome.kind === 'cancelled') {
    return { kind: 'success', text: '已取消——未编排' }
  }
  // agent 鸭子面在问询后校验（问询本身不需要会话写面；session 已在门前置取）
  if (session === undefined || typeof session.append !== 'function') {
    return {
      kind: 'error',
      text: '编排未创建：指令调用缺少会话身份，无法写入编排事件',
    }
  }
  if (typeof duck?.steer !== 'function') {
    return {
      kind: 'error',
      text: '编排未创建：agent.steer 面缺席，接力消息无法排入会话',
    }
  }
  let adopted = false
  let droppedNotice: string | undefined
  if (runningSlug !== undefined) {
    const recheck = await recheckAdoptionBeforeCreate(deps, session, cwd)
    if (recheck.kind === 'reject') return recheck.result
    adopted = recheck.kind === 'keep'
    if (!adopted) droppedNotice = droppedDuringSelectionText(runningSlug)
  }
  const finalSlugs =
    droppedNotice === undefined
      ? tupleOf(outcome.slugs)
      : tupleOf(outcome.slugs.slice(1))
  const chainId = crypto.randomUUID()
  // 残态闭合补写 + created：与紧邻的 stateOf 读取同一同步段（§9③）
  closeResidualChainBeforeCreation(deps, session)
  appendForgeScheduleEvent(
    session,
    { action: 'created', chainId, slugs: finalSlugs },
    deps.diag,
  )
  deps.onChainCreated?.(session)
  if (!adopted) {
    duck.steer(forgeScheduleUserMessage(chainId, finalSlugs, droppedNotice))
  }
  return {
    kind: 'success',
    text: chainCreatedReceipt(chainId, finalSlugs, droppedNotice),
  }
}

/** 显式 slug 顺序建链分支：面校验 → 空链写前拒绝（bug B2）→ 去重/前置/在跑容器写前判定（AC 四）→ 残态闭合 + created + steer；末参同 runAskCreation */
function runSlugCreation(
  deps: ForgeScheduleDeps,
  duck: ForgeScheduleAgentDuck | undefined,
  session: HandoffSessionFace,
  input: string,
  runningSlug?: string,
): ForgeCommandResult {
  if (typeof session.append !== 'function') {
    return {
      kind: 'error',
      text: '编排未创建：指令调用缺少会话身份，无法写入编排事件',
    }
  }
  if (typeof duck?.steer !== 'function') {
    return {
      kind: 'error',
      text: '编排未创建：agent.steer 面缺席，接力消息无法排入会话',
    }
  }
  const slugs = slugsOf(input)
  if (slugs === null) {
    // 写前校验（bug B2——`，` 等 trim 非空、split 后为空的输入曾写出 slugs: [] 空链）：
    // 回执报错、零事件、零副作用
    return { kind: 'error', text: EMPTY_SLUGS_REJECTION_TEXT }
  }
  const plan = explicitSlugsPlanOf(slugs, runningSlug)
  if (plan.kind === 'none-selected') {
    return { kind: 'success', text: NONE_SELECTED_TEXT }
  }
  if (plan.kind === 'reject-running-not-first') {
    return {
      kind: 'error',
      text: runningNotFirstRejectionText(plan.runningSlug),
    }
  }
  const chainId = crypto.randomUUID()
  // 残态闭合补写 + created：与紧邻的 stateOf 读取同一同步段（§9③）
  closeResidualChainBeforeCreation(deps, session)
  // 写 created 事件（appendForgeScheduleEvent 单点——子会话跳过/抛错 warn 留痕 fail-soft）
  appendForgeScheduleEvent(
    session,
    { action: 'created', chainId, slugs: plan.slugs },
    deps.diag,
  )
  // 建链时捕获会话引用（§5 读缝备选——retro-done 判定钩子的会话锚）
  deps.onChainCreated?.(session)
  // 收编径（runningSlug 在场）跳过首条派发——收口后经钩子通知下一节点。
  // Root cause: steer 曾被摘下接收者裸调，类方法内 this 为 undefined 即抛（run-dag-tasks
  // commitDispatchLine 同成因先例）——调用面恒以 agent 为其绑定 this。
  if (runningSlug === undefined) {
    duck.steer(forgeScheduleUserMessage(chainId, plan.slugs))
  }
  return { kind: 'success', text: chainCreatedReceipt(chainId, plan.slugs) }
}

/**
 * handler（ForgeCommandDefinition.handler 形状——UI command plane 直执行，零模型消息）：
 * stop / remove / add 路由 → 建链前置拒绝门 → 空输入问询建链 显式 slug 顺序建链。
 */
export function createForgeScheduleHandler(
  deps: ForgeScheduleDeps,
): (invocation: ForgeCommandInvocation) => Promise<ForgeCommandResult> {
  return async ({
    agent,
    rawInput,
  }: ForgeCommandInvocation): Promise<ForgeCommandResult> => {
    const input = rawInput.trim()
    // agent 结构化鸭子读（session / steer——零上游 import）
    const duck = agent as ForgeScheduleAgentDuck | undefined
    if (input.toLowerCase() === 'stop') {
      return await runStop(deps, duck?.session)
    }
    // remove 路由：`remove` 或 `remove <尾随文本>`（尾随文本一律忽略——AC 二.2）
    const lower = input.toLowerCase()
    if (lower === 'remove' || lower.startsWith('remove ')) {
      return await runRemove(deps, duck, duck?.session, agent)
    }
    // add 路由：`add` 或 `add <尾随文本>`（不收 slug，尾随文本一律忽略——AC 一.2）
    if (lower === 'add' || lower.startsWith('add ')) {
      return await runAdd(deps, duck, duck?.session, agent)
    }
    const session = duck?.session
    // 建链前置拒绝门（任一拒绝径零副作用；放行携带可收编的在跑容器 slug）
    const gate = await chainCreationGate(deps, session, duck)
    if (gate.kind === 'blocked') return gate.result
    const runningSlug = gate.runningSlug
    if (input === '') {
      return await runAskCreation(deps, duck, session, agent, runningSlug)
    }
    if (session === undefined) {
      return {
        kind: 'error',
        text: '编排未创建：指令调用缺少会话身份，无法写入编排事件',
      }
    }
    return runSlugCreation(deps, duck, session, input, runningSlug)
  }
}

/**
 * /forge-schedule 指令定义体（ForgeCommandDefinition 形状——描述与 input.hint 写明用法，
 * 提示含建链与 stop 的示例）。注册在 host/index.ts（ctx.commands.register 生命周期缝）。
 */
export function createForgeScheduleDefinition(
  deps: ForgeScheduleDeps,
): ForgeCommandDefinition {
  return {
    name: FORGE_SCHEDULE_COMMAND_NAME,
    description: FORGE_SCHEDULE_DESCRIPTION,
    input: { hint: FORGE_SCHEDULE_INPUT_HINT },
    handler: createForgeScheduleHandler(deps),
  }
}

/** 事件类型身份锚（编译期引用——写入类型与 lib/api 契约同源） */
export type ForgeScheduleEventTypeAssertion = typeof FORGE_SCHEDULE_EVENT_TYPE
