// schedule/chain.ts · 派发编排两道门（forge-schedule-command 架构设计 §4/§7）：
// 门判定纯函数 + 回执 guidance 单源 + createChainGate 工厂——dispatch_task 在
// driver.start 之前消费（挂起 resume 续接 / 等待处理登记重开两条既有径在门之前
// 放行；既有 ownerSingleActiveRejection 一会话一循环守卫不动，其拒绝不进任何
// 失败计数）。
// 门语义（完成标记单一事实源 = 投影 done——检查点现查已退役，host.md §4）：
//   开门序：open（投影缝缺席关门）→ head = null 恒过 → 链头放行 → 不在链内拒
//       （removed-from-chain，指名当前链头）→ 门②（链头直接后继，上一节点未收口即拒）
//       → 门①（非链头拒，回执指明当前链头 + stop 指引）。
//   门②（收口门）：判据读 state.done——上一节点不在 done 即拒；文案不再提检查点。
// 门只读零写入；仅投影缝缺席（句柄未就绪 / stateOf 抛错）关门——检查点读面缺席
// 从此不影响门。拒绝路径发 §7 编排门拒绝诊断（event 'forge-schedule'，warn，带
// chainId / 容器 / 原因）。全程同步（闭包内零 await）。
import {
  appendForgeScheduleEvent,
  chainHeadOf,
  type ForgeScheduleState,
} from './projection.js'
import type { HandoffSessionFace } from '../progress/index.js'
import { SessionId } from '@deepseek-ai/dsh-session'
import { MessageId } from '@deepseek-ai/dsh-llm'
import {
  emitForgeDiag,
  type AgentLookupFace,
  type ForgeDiagEmitFace,
  type ForgeDiagPayload,
} from '../faces.js'

/** 门判定入参（dispatch_task run 现场可得：会话锚 + 会话 id + 项目键 + 容器 slug） */
export interface ChainGateInput {
  /** 会话锚（官方投影 stateOf(session)——exec.agent.session 鸭子读） */
  readonly session: unknown
  /** 会话 id（诊断载荷 sessionId） */
  readonly sessionId?: string
  readonly projectKey: string
  readonly slug: string
}

/** 门判定（ok: true = 放行；ok: false = 拒——code/message/guidance 自解释） */
export type ChainGateVerdict =
  | { readonly ok: true }
  | {
      readonly ok: false
      readonly code: 'not-head' | 'prev-not-retro-done' | 'removed-from-chain'
      /** 链 id（诊断载荷；open 态判定拒必携带） */
      readonly chainId?: string
      readonly message: string
      readonly guidance: readonly string[]
    }

/** dispatch_task 消费的门面（deps 注入，缺席 = 门关闭——行为零变化；同步判定） */
export type ChainGateFace = (input: ChainGateInput) => ChainGateVerdict

// ─────────────────────────── 回执 guidance 单源（逐字断言锚） ───────────────────────────

/** 门① guidance（rejectionOf 补 "- " 前缀后的逐字文案）——末尾附 stop 重建指引（升版旧链兼容口径） */
export function chainNotHeadGuidance(head: string): string {
  return `该容器不是当前编排链头（链头 ${head}）——编排推进中，请等待链头完成或 /forge-schedule stop 停止编排；若该编排的节点实际已全部收口，请 /forge-schedule stop 后重新建链`
}

/** 门② guidance（rejectionOf 补 "- " 前缀后的逐字文案）——判据读投影 done，不再提检查点 */
export function chainPrevNotRetroDoneGuidance(prev: string): string {
  return `上一节点 ${prev} 尚未收口——收口三段完成后编排会自动推进`
}

/** removed-from-chain guidance（rejectionOf 补 "- " 前缀后的逐字文案）——指名当前链头 */
export function chainRemovedFromChainGuidance(head: string): string {
  return `该节点已移出编排，当前链头是 ${head}，请直接派发链头`
}

// ─────────────────────────── 门判定纯函数（单测锚） ───────────────────────────

/**
 * 门判定本体（纯函数，判定输入全来自投影 state——done 是完成标记单一事实源）：
 * 链 open 为假 = 无进行中编排恒过；head 缺席（done 覆盖 slugs，编排结束/残态推导）
 * 恒过；slug = 链头放行；slug 不在链内拒（removed-from-chain，指名当前链头）；
 * slug = 链头直接后继走门②（上一节点不在 done 即拒）；其余非链头 slug 走门①
 * （回执指明当前链头 + stop 指引）。
 */
export function chainGateVerdictOf(input: {
  readonly state: ForgeScheduleState
  readonly slug: string
}): ChainGateVerdict {
  const { state, slug } = input
  const { head, open } = chainHeadOf(state)
  if (!open || head === null) return { ok: true }
  if (slug === head) return { ok: true }
  const done = new Set(state.done)
  if (!state.slugs.includes(slug)) {
    return {
      ok: false,
      code: 'removed-from-chain',
      ...(state.chainId !== null ? { chainId: state.chainId } : {}),
      message: `派发拒绝：${slug} 已移出编排`,
      guidance: [chainRemovedFromChainGuidance(head)],
    }
  }
  const headIndex = state.slugs.indexOf(head)
  const slugIndex = state.slugs.indexOf(slug)
  if (slugIndex === headIndex + 1) {
    const prev = state.slugs[headIndex]!
    if (!done.has(prev)) {
      return {
        ok: false,
        code: 'prev-not-retro-done',
        ...(state.chainId !== null ? { chainId: state.chainId } : {}),
        message: `派发拒绝：上一节点 ${prev} 尚未收口，下一节点 ${slug} 尚不能启动`,
        guidance: [chainPrevNotRetroDoneGuidance(prev)],
      }
    }
  }
  return {
    ok: false,
    code: 'not-head',
    ...(state.chainId !== null ? { chainId: state.chainId } : {}),
    message: `派发拒绝：${slug} 不是当前编排链头（链头 ${head}）`,
    guidance: [chainNotHeadGuidance(head)],
  }
}

// ─────────────────────────── 门工厂（读缝注入——装配闭包组装） ───────────────────────────

export interface ChainGateDeps {
  /** 投影句柄读缝（现查不缓存——AGENTS 1.6；缺席 = 门关闭） */
  readonly chainOf: () =>
    | { stateOf(session: unknown): ForgeScheduleState }
    | undefined
  /**
   * 开链会话重捕获通报缝（bug 88e9b0d3——宿主重启后链 owner 会话锚丢失的恢复点）：
   * 读出本会话投影有开链（state.open ∧ chainId 非 null）时以该会话通报；装配方接线
   * recaptureChainOwnerSessionIfOpen（判据 = 本会话自己的投影，多会话不串链）。
   * 缺席 = 零通报行为零变化。
   */
  readonly onOpenChainSession?: (session: unknown) => void
  /** 诊断发射缝（拒绝路径 warn 留痕；缺席 = emitForgeDiag console 兜底） */
  readonly diag?: ForgeDiagEmitFace
}

/**
 * 门工厂：注入投影句柄读缝 + 诊断面 → dispatch_task 消费的 chainGate。
 * 每次调用现查投影（无影子状态）；completionMarks 即投影 state.done——检查点读面
 * 从此不进入门（读面缺席不影响判定）。仅投影缝缺席（句柄未就绪 / stateOf 抛错）
 * 关门放行（fail-soft warn 留痕）。拒绝路径发编排门拒绝诊断（§7——event
 * 'forge-schedule'，warn，载荷带 chainId / slug / projectId / sessionId）。
 */
export function createChainGate(deps: ChainGateDeps): ChainGateFace {
  return (input: ChainGateInput): ChainGateVerdict => {
    const handle = deps.chainOf()
    if (handle === undefined) return { ok: true }
    let state: ForgeScheduleState
    try {
      state = handle.stateOf(input.session)
    } catch (cause) {
      emitForgeDiag(deps.diag, {
        level: 'warn',
        event: 'forge-schedule',
        message: `编排门投影读缝异常——门对本派发放行（fail-soft）：${cause instanceof Error ? cause.message : String(cause)}`,
        ...(input.sessionId !== undefined
          ? { sessionId: input.sessionId }
          : {}),
      })
      return { ok: true }
    }
    // 开链会话重捕获通报（bug 88e9b0d3——判据 = 本会话投影 open ∧ chainId 非 null；
    // 通报面异常 fail-soft，不影响门判定）
    if (
      state.open &&
      state.chainId !== null &&
      deps.onOpenChainSession !== undefined
    ) {
      try {
        deps.onOpenChainSession(input.session)
      } catch {
        // fail-soft——重捕获失败不外溢出编排门
      }
    }
    const verdict = chainGateVerdictOf({ state, slug: input.slug })
    if (!verdict.ok) {
      const payload: ForgeDiagPayload = {
        level: 'warn',
        event: 'forge-schedule',
        message: `派发被编排门拒绝（${verdict.code}）：${verdict.message}`,
        ...(input.sessionId !== undefined
          ? { sessionId: input.sessionId }
          : {}),
        ...(verdict.chainId !== undefined ? { chainId: verdict.chainId } : {}),
        slug: input.slug,
        projectId: input.projectKey,
      }
      emitForgeDiag(deps.diag, payload)
    }
    return verdict
  }
}

// ─────────────────────────── 异常停链统一出口（§6 stopChain） ───────────────────────────

/** 循环异常结束原因（driver 三触发点 + 重建径 timeout/halt 重建的 restart-unresumable——§6 接线点③） */
export type LoopAbnormalEndReason =
  | 'timeout'
  | 'halted'
  | 'loop-stopped-by-user'
  | 'restart-unresumable'

/** 循环异常结束通报（driver onLoopAbnormalEnd 消费入参——driver 域零编排知识，只通报） */
export interface LoopAbnormalEndInfo {
  /** 异常结束的容器（headOnly 径应为当前链头） */
  readonly slug: string
  readonly reason: LoopAbnormalEndReason
  /** owner 会话 id（诊断载荷 sessionId） */
  readonly ownerSessionId: string
  /** 项目键（诊断载荷 projectId） */
  readonly projectKey: string
}

export interface StopChainDeps {
  /** 投影句柄读缝（现查不缓存——AGENTS 1.6；缺席 = 零停链） */
  readonly chainOf: () =>
    | { stateOf(session: unknown): ForgeScheduleState }
    | undefined
  /** 会话锚读缝（链创建时捕获的 owner 会话引用——stateOf 强制会话参数；缺席 = 零停链） */
  readonly sessionAnchorOf: () => unknown
  /** 诊断发射缝（链停下 info / 写失败 warn；缺席 = emitForgeDiag console 兜底） */
  readonly diag?: ForgeDiagEmitFace
  /**
   * 链头门（§6 接线点③ 重建径专用——触发条件「该容器是当前链头」）：true 时异常结束
   * 容器不是当前链头（链头 = slugs 中尚不在 done 的第一个，由投影推导）即零停链。
   * 缺省 false——driver 三触发点径行为零变化（运行中的循环恒为链头，无需复检）。
   */
  readonly headOnly?: boolean
}

/** 停链出口（driver onLoopAbnormalEnd 装配闭包组装产物——fire-and-forget，内部 fail-soft 全包） */
export type StopChainFace = (info: LoopAbnormalEndInfo) => void

/**
 * 统一出口 stopChain（架构设计 §6——幂等停链，每次调用现查投影，无本地影子状态；
 * 全程同步——读缝现查与 append 均同步，host.md §5）：
 *   1. 投影读缝现查：链 open 为假（已写 stopped / 无编排）→ no-op（不重复写——
 *      链的结束已由 retro-done 写点钩子写 stopped 承担，「最后节点已收口」分支作废，
 *      链停后链头循环异常结束不再写第二条 stopped，AC 三.19）；
 *   2. 异常结束容器不在编排 slugs 内 → no-op（非编排循环零触碰）；
 *   3. headOnly 径（重建径）：链头由投影 done 推导，异常结束容器不是当前链头
 *      （含 head === null 全收口推导）→ 零停链；
 *   4. 否则写 action=stopped 编排事件（appendForgeScheduleEvent 单点——写失败 warn
 *      留痕不重试）+ 链停下 info 诊断。
 * 全程 fail-soft：抛错不外溢（driver 侧 fire-and-forget，零循环正确性依赖）。
 */
export function createStopChain(deps: StopChainDeps): StopChainFace {
  let warnedSeamMissing = false
  const warnOnce = (message: string): void => {
    if (warnedSeamMissing) return
    warnedSeamMissing = true
    emitForgeDiag(deps.diag, {
      level: 'warn',
      event: 'forge-schedule',
      message,
    })
  }
  return (info: LoopAbnormalEndInfo): void => {
    try {
      const handle = deps.chainOf()
      if (handle === undefined) {
        warnOnce(
          '停链出口：投影句柄未就绪/缝缺席——本异常结束零停链（warn 一次）',
        )
        return
      }
      const session = deps.sessionAnchorOf()
      if (session === undefined) {
        warnOnce(
          '停链出口：链 owner 会话锚缺席（未建链）——本异常结束零停链（warn 一次）',
        )
        return
      }
      let state: ForgeScheduleState
      try {
        state = handle.stateOf(session)
      } catch (cause) {
        emitForgeDiag(deps.diag, {
          level: 'warn',
          event: 'forge-schedule',
          message: `停链出口投影读取异常——本异常结束零停链（fail-soft）：${cause instanceof Error ? cause.message : String(cause)}`,
        })
        return
      }
      if (!state.open) return // 已写 stopped / 无编排——不重复写（幂等由投影状态承载）
      if (!state.slugs.includes(info.slug)) return // 非编排容器——零触碰
      const chainId = state.chainId
      if (chainId === null) return
      if (deps.headOnly === true) {
        // 链头门（重建径 §6③）：链头由投影 done 推导——异常结束容器不是当前链头
        // （含 head === null 全收口推导）即零停链；head 在场 = 链未结束（链的结束
        // 已由钩子写 stopped 承担）。
        const { head } = chainHeadOf(state)
        if (head !== info.slug) return
      }
      appendForgeScheduleEvent(
        session as HandoffSessionFace,
        { action: 'stopped', chainId, slugs: state.slugs, reason: info.reason },
        deps.diag,
      )
      const payload: ForgeDiagPayload = {
        level: 'info',
        event: 'forge-schedule',
        message: `编排链停下（reason=${info.reason}，chainId=${chainId}，节点 ${state.slugs.join(' → ')}）——链头 ${info.slug} 的任务循环异常结束`,
        sessionId: info.ownerSessionId,
        chainId,
        slug: info.slug,
        projectId: info.projectKey,
      }
      emitForgeDiag(deps.diag, payload)
    } catch (cause) {
      // fail-soft 全包：停链抛错不外溢（fire-and-forget 消费面）
      emitForgeDiag(deps.diag, {
        level: 'warn',
        event: 'forge-schedule',
        message: `停链出口异常（fail-soft 不外溢）：${cause instanceof Error ? cause.message : String(cause)}`,
      })
    }
  }
}

// ─────────────────────────── retro-done 写点编排判定（§5 检查点钩子本体） ───────────────────────────

/** 判定入参切片（CheckpointRow 消费子面——判据只需 slug + projectKey） */
export interface RetroDoneRowSlice {
  readonly slug: string
  readonly projectKey: string
}

export interface RetroDoneJudgeDeps {
  /** 投影句柄读缝（现查不缓存——AGENTS 1.6；句柄未就绪/缝缺席 = warn 一次后静默） */
  readonly chainOf: () =>
    | { stateOf(session: unknown): ForgeScheduleState }
    | undefined
  /** 会话锚读缝（建链时捕获的 owner 会话引用——stateOf 强制会话参数；缺席 = warn 一次后静默） */
  readonly sessionAnchorOf: () => unknown
  /** 诊断发射缝（留痕与 fail-soft warn；缺席 = emitForgeDiag console 兜底） */
  readonly diag?: ForgeDiagEmitFace
  /**
   * 节点收口通知缝（bug 2b3a6009）：写事件的同一写点向链 owner 会话发消息——接力指令在
   * 它可执行的时点送达，不再靠主会话回读循环结束通知。缺席 = warn 一次后只写事件。
   */
  readonly notify?: ChainNoticeSink
}

/** 节点收口通知消息的来源标记（source.kind='forge-schedule' 携 chainId——消费端按编排语境分派） */
export interface ForgeScheduleNoticeSource {
  readonly kind: 'forge-schedule'
  readonly chainId: string
  readonly form: 'notice'
  readonly summary: string
}

/** 编排通知消息（官方 UserMessage 消费形态——source kind='forge-schedule' 声明合并见下） */
export interface ForgeScheduleNoticeMessage {
  readonly id: MessageId
  readonly role: 'user'
  readonly content: readonly { readonly type: 'text'; readonly text: string }[]
  readonly source: ForgeScheduleNoticeSource
}

declare module '@deepseek-ai/dsh-llm/message' {
  interface MessageSourceMap {
    'forge-schedule': ForgeScheduleNoticeSource
  }
}

export type ChainNoticeSink = (message: ForgeScheduleNoticeMessage) => void

/** 编排通知消息铸造（建链接力消息与节点收口通知共用——形态单源） */
export function forgeScheduleNoticeMessage(
  chainId: string,
  text: string,
  summary: string,
): ForgeScheduleNoticeMessage {
  return {
    id: MessageId(crypto.randomUUID()),
    role: 'user',
    content: [{ type: 'text', text }],
    source: { kind: 'forge-schedule', chainId, form: 'notice', summary },
  }
}

/** 派发口径句（通知与建链接力消息共用——两处措辞不漂移） */
export const CHAIN_DISPATCH_WORDING = '未拆解先拆解再派发，已拆解直接派发'

/**
 * 通知发送器：经 agents 注册表按链 owner 会话 id 现取 agent，以接收者绑定调用 followup
 * ——排入下一回合并唤醒，不 steer 当前回合（retro-done 写点落在链 owner 回合进行中，接力
 * 不得打断任务循环的收口）。注册表每次现查不缓存（AGENTS 1.6）；缺席各态均 warn 不抛。
 */
export function createChainNoticeSender(deps: {
  readonly agentsOf: () => AgentLookupFace | undefined
  readonly diag?: ForgeDiagEmitFace
}): (session: unknown, message: ForgeScheduleNoticeMessage) => void {
  return (session, message) => {
    const sessionId = (session as { readonly id?: unknown } | undefined)?.id
    if (typeof sessionId !== 'string' || sessionId === '') {
      emitForgeDiag(deps.diag, {
        level: 'warn',
        event: 'forge-schedule',
        message: '编排通知未发送：链 owner 会话锚缺席或无会话 id',
      })
      return
    }
    const registry = deps.agentsOf()
    if (registry === undefined || typeof registry.get !== 'function') {
      emitForgeDiag(deps.diag, {
        level: 'warn',
        event: 'forge-schedule',
        message: `编排通知未发送：agents 注册表不在场（会话 ${sessionId}）`,
        sessionId,
      })
      return
    }
    let agent: unknown
    try {
      agent = registry.get(SessionId(sessionId))
    } catch (cause) {
      emitForgeDiag(deps.diag, {
        level: 'warn',
        event: 'forge-schedule',
        message: `编排通知未发送：agents.get 抛错（会话 ${sessionId}）——${cause instanceof Error ? cause.message : String(cause)}`,
        sessionId,
      })
      return
    }
    const followup = (
      agent as { readonly followup?: unknown } | null | undefined
    )?.followup
    if (typeof followup !== 'function') {
      emitForgeDiag(deps.diag, {
        level: 'warn',
        event: 'forge-schedule',
        message: `编排通知未发送：会话 ${sessionId} 的 agent 无 followup 面（会话已关闭/无活根）`,
        sessionId,
      })
      return
    }
    followup.call(agent, message)
  }
}

/** retro-done 写点判定钩子（service onCheckpointAppended 消费面——同步返回，内部 fail-soft 全包） */
export type RetroDoneJudge = (row: RetroDoneRowSlice) => void

/**
 * 判定本体（host.md §3，同步——从读投影到写完事件零 await，抛错不外溢出 appendCheckpoint）：
 *   1. 读缝现查：chainOf / sessionAnchorOf 任一缺席 → warn 一次后静默；
 *   2. stateOf 现查（同步）；链 open 为假 → 零动作（链已结束）；
 *   3. 判据「本容器在链内且不在 done 里」——不看是否链头（节点先于链头收口合法，
 *      跳过即永久丢事件）；不命中零动作（不在链内 → 不写任何事件）；
 *   4. 写 node-done { chainId, slug }；
 *   5. append 之后不重读投影：收口判定只用第 3 步读到的 state.done 加本行——
 *      done ∪ {row.slug} 覆盖 state.slugs 时补写 stopped { chainId, slugs, reason:
 *      "chain-completed" }，否则不再写事件。
 * 宽松判据：某节点 node-done 曾写失败（done 缺项）时，后续任一节点照常写入；
 * 两次写入同走 appendForgeScheduleEvent 单点（内部 fail-soft warn 不抛）。
 */
export function createRetroDoneJudge(deps: RetroDoneJudgeDeps): RetroDoneJudge {
  let warnedSeamMissing = false
  const warnOnce = (message: string): void => {
    if (warnedSeamMissing) return
    warnedSeamMissing = true
    emitForgeDiag(deps.diag, {
      level: 'warn',
      event: 'forge-schedule',
      message,
    })
  }
  return (row: RetroDoneRowSlice): void => {
    try {
      const handle = deps.chainOf()
      if (handle === undefined) {
        warnOnce(
          'retro-done 编排判定：投影句柄未就绪/缝缺席——本写点零判定（warn 一次）',
        )
        return
      }
      const session = deps.sessionAnchorOf()
      if (session === undefined) {
        warnOnce(
          'retro-done 编排判定：链 owner 会话锚缺席（未建链）——本写点零判定（warn 一次）',
        )
        return
      }
      let state: ForgeScheduleState
      try {
        state = handle.stateOf(session)
      } catch (cause) {
        emitForgeDiag(deps.diag, {
          level: 'warn',
          event: 'forge-schedule',
          message: `retro-done 编排判定投影读取异常——本写点零判定（fail-soft）：${cause instanceof Error ? cause.message : String(cause)}`,
        })
        return
      }
      if (!state.open) return
      if (!state.slugs.includes(row.slug) || state.done.includes(row.slug))
        return
      const chainId = state.chainId
      if (chainId === null) return
      appendForgeScheduleEvent(
        session as HandoffSessionFace,
        { action: 'node-done', chainId, slug: row.slug },
        deps.diag,
      )
      const [next] = state.slugs.filter(
        (slug) => slug !== row.slug && !state.done.includes(slug),
      )
      if (next === undefined) {
        // done ∪ 本行覆盖 slugs——链内最后一个未收口节点收口：补写 stopped（不重读投影）
        appendForgeScheduleEvent(
          session as HandoffSessionFace,
          {
            action: 'stopped',
            chainId,
            slugs: state.slugs,
            reason: 'chain-completed',
          },
          deps.diag,
        )
      }
      // 事件写入之后的同一写点发通知（接力指令在可执行的时点送达）：下一节点 = 首个未收口
      // 节点（乱序收口时即当前链头，与派发门口径一致）；通知失败不影响已写入的事件。
      const notice =
        next === undefined
          ? forgeScheduleNoticeMessage(
              chainId,
              `编排链已全部完成（${chainId}，共 ${String(state.slugs.length)} 个节点：${state.slugs.join(' → ')}）。向用户呈报编排总结，并执行整链收尾。`,
              `编排链已全部完成：${state.slugs.join(' → ')}`,
            )
          : forgeScheduleNoticeMessage(
              chainId,
              `编排链节点 ${row.slug} 已收口。立即对下一节点 ${next} 执行 dispatch_task 启动任务循环（${CHAIN_DISPATCH_WORDING}；该节点的循环已在跑则无需重复派发）。`,
              `编排链节点已收口：${row.slug} → 下一节点 ${next}`,
            )
      if (deps.notify === undefined) {
        warnOnce(
          'retro-done 编排判定：节点收口通知缝缺席——只写事件不发通知（warn 一次）',
        )
        return
      }
      try {
        deps.notify(notice)
      } catch (cause) {
        emitForgeDiag(deps.diag, {
          level: 'warn',
          event: 'forge-schedule',
          message: `节点收口通知发送失败（事件已写入，fail-soft）：${cause instanceof Error ? cause.message : String(cause)}`,
        })
      }
    } catch (cause) {
      // fail-soft 全包：钩子抛错不外溢出 appendCheckpoint
      emitForgeDiag(deps.diag, {
        level: 'warn',
        event: 'forge-schedule',
        message: `retro-done 编排判定异常——检查点写入语义不受影响（fail-soft）：${cause instanceof Error ? cause.message : String(cause)}`,
      })
    }
  }
}
