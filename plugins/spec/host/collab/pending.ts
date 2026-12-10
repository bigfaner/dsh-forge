// 挂起意图的写入时点（spec-review-and-design「挂起」条 + 复用核销·回合边界）：
// 与官方 plan 模式同构——无开启回合时立即写事件（applies = now）；
// 有开启回合时只记挂起意图（applies = next-step），经 agent/pre-step 在
// next() 返回接受且未中止后写入。回合边界取官方 agents 服务的
// turnBoundaryOf(session).openTurnStartSeq（官方 dsh-plan-mode lib/index.js 同径）。
//
// 接口优先：本模块不直连官方服务，两处外部依赖以最小切片接口注入——
//   - AgentsTurnBoundaryFace：官方 agents 消费切片（仅回合边界查询）；
//   - ForgeSpecEventSink：会话日志写入切片（仅 append）。
// 正式装配由 host/index.ts 后续任务把真实 agents 服务与会话接进来；
// 单测替身仅在测试侧组合根替换这两个切片。
// 挂起意图为单槽 WeakMap，只在内存；后到的意图覆盖先前的。
// 本模块即 enter_spec / exit_spec 的写入时点等价入口（工具文件由 4.1 交付，
// 经本入口落事件）。
import {
  FORGE_SPEC_EVENT_TYPE,
  handoffsOf,
  type ForgeSpecState,
  type SpecStageLookup,
} from './projection.js'
import { hasOpenTurn } from './turn-open.js'

/** 官方 agents 回合边界消费切片（官方 agents 服务：turnBoundaryOf → { openTurnStartSeq }）。 */
export interface AgentsTurnBoundaryFace {
  turnBoundaryOf(session: object): { readonly openTurnStartSeq: number | null }
}

/**
 * 会话日志写入消费切片：官方 session.append 的最小能力面。
 * 会话显式入参（不做装配侧闭包绑定）：pre-step 边界的写入发生在工具 execute 之外，
 * 此刻能拿到会话的只有监听体入参——绑定时点机制承担不了这条路径。
 */
export interface ForgeSpecEventSink {
  append(
    session: object,
    type: typeof FORGE_SPEC_EVENT_TYPE,
    data: ForgeSpecState,
  ): void
}

/** 写入时点：now = 事件立即落日志；next-step = 挂起到下一个被接受的 pre-step。 */
export type SpecApplies = 'now' | 'next-step'

/**
 * 失败码共享常量（唯一字面量点——enter-spec / exit-spec / host/index 三处消费面
 * 均从此 import，不再各自重复定义；spec-review-and-design 工具表行）。
 */
export const ERR_SPEC_STATE_UNAVAILABLE = 'ERR_SPEC_STATE_UNAVAILABLE'

/** 失败码：会话上下文缺席（工具执行点无 agent.session——独立码，非投影未就绪同码）。 */
export const ERR_SPEC_SESSION_ABSENT = 'ERR_SPEC_SESSION_ABSENT'

/**
 * 取消判别单点（roadmap-prompt-and-review-hint §二——协作状态模块唯一导出，
 * exit_spec 与 transition_spec 共用同一份，不得各写一份）：
 * 官方判别面（dsh-plan-mode exit_plan_mode:339 同径）：唯一取消码 = UserQuestionError
 * 的 code === "ASK_CANCELLED"（结构最小面按 code 属性判别，不绑官方类）。中止
 * （ASK_ABORTED——回合中止 / provider teardown）按官方 keep its own failure：不吞、上抛。
 */
export function isAskCancelled(cause: unknown): boolean {
  const code = (cause as { code?: unknown } | undefined)?.code
  if (typeof code === 'string' && /ASK_CANCELLED/i.test(code)) return true
  // 旧径兜底：错误文本命中取消码（历史替身形态——无 code 属性的 Error）
  const text =
    cause instanceof Error ? `${cause.name} ${cause.message}` : String(cause)
  return /ASK_CANCELLED/i.test(text)
}

/**
 * 纯判定：官方约定「是否有开启的回合」以回合边界的 openTurnStartSeq 非空为准
 * （回合终止后的 post-turn 检查点期间状态仍为 open——官方 plan 模式同一折叠口径）。
 */
export function resolveApplies(boundary: {
  readonly openTurnStartSeq: number | null
}): SpecApplies {
  return hasOpenTurn(boundary) ? 'next-step' : 'now'
}

/**
 * 挂起意图的交接基准：记下意图挂起那一刻日志里的交接标记数（undefined = 当时读不到）。
 * 交接事件只增集合——基准与现值不等，即意图挂起之后写过交接事件。
 */
interface PendingIntent {
  readonly state: ForgeSpecState
  readonly handoffBaseline: number | undefined
}

/**
 * 单槽挂起意图：只在内存，键为会话对象，后到的覆盖先前的。
 * 每条意图携带交接基准（spec-stage-handoff §四：交接事件写入前挂起的进入意图，
 * 写入后不再生效——由 flushPendingSpecIntent 比对现值判定）。
 */
export class PendingSpecIntents {
  private readonly intents = new WeakMap<object, PendingIntent>()

  set(
    session: object,
    state: ForgeSpecState,
    handoffBaseline: number | undefined = undefined,
  ): void {
    this.intents.set(session, { state, handoffBaseline })
  }

  get(session: object): ForgeSpecState | undefined {
    return this.intents.get(session)?.state
  }

  handoffBaselineOf(session: object): number | undefined {
    return this.intents.get(session)?.handoffBaseline
  }

  delete(session: object): void {
    this.intents.delete(session)
  }
}

/** 挂起写入的依赖切片（生产装配传真实会话与官方 agents 服务；测试传替身）。 */
export interface SpecIntentDeps {
  /** 接收 forge/spec 事件的会话日志切片。 */
  readonly sink: ForgeSpecEventSink
  /**
   * 官方 agents 回合边界供给缝（AGENTS 1.6 检测永不缓存）：每次消费时点现取服务引用，
   * 缺席 / 现取抛错由消费侧按无开启回合 fail-soft 降级；测试侧组合根注入替身供给缝。
   */
  readonly agentsOf?: () => AgentsTurnBoundaryFace | undefined
  /** 单槽挂起意图存储。 */
  readonly pending: PendingSpecIntents
  /**
   * 会话日志折叠态读缝（flush 落盘前「不重复写」比对用——官方 plan 模式 onBoundary
   * 落盘前比对 loggedActive 同径）。缺席 / 现读抛错（投影未就绪）= 无法比对，按需追加。
   */
  readonly loggedOf?: (session: object) => ForgeSpecState
  /**
   * 阶段查询缝（projection.ts 的 SpecStageLookup 复用——spec-stage-in-collab-event）：
   * 落盘时点现查锚 slug 的阶段，写入事件与「不重复写」比对都用现查值。
   * 缝缺席 / 现查抛错 / 查不到都按 null 处理，不拒写。
   */
  readonly stageOf?: SpecStageLookup
}

/**
 * 回合边界现查（AGENTS 1.6——agents 服务引用每次经供给缝现取，检测结果零缓存）：
 * 供给缝缺席 / 现取抛错 = 无开启回合（fail-soft 降级，意图立即写入）。
 */
function turnBoundaryNow(
  deps: SpecIntentDeps,
  session: object,
): { readonly openTurnStartSeq: number | null } {
  try {
    const face = deps.agentsOf?.()
    if (face !== undefined) return face.turnBoundaryOf(session)
  } catch {
    // 现取抛错视同缺席（fail-soft）
  }
  return { openTurnStartSeq: null }
}

/**
 * 落盘时点现查阶段（spec-stage-in-collab-event——stage 进事件与三项比对，值为
 * 写入时点经 stageOf 现查的快照）：无锚恒 null；缝缺席 / 现查抛错 / 查不到都按
 * null 处理，不拒写。导出单点——工具面的去重比对（enter_spec changed / transition_spec
 * 锚定去重）复用同一实现，不自造第二份现查逻辑。
 */
export function stageOfNow(
  deps: Pick<SpecIntentDeps, 'stageOf'>,
  slug: string | null,
): string | null {
  if (slug === null) return null
  try {
    return deps.stageOf?.(slug) ?? null
  } catch {
    return null
  }
}

/**
 * enter_spec / exit_spec 的写入时点等价入口：按回合状态决定立即写入或挂起。
 * 返回 applies 供工具回执输出；事件载荷为完整变更后状态（官方事件约定）——
 * stage 为写入时点现查快照；挂起意图只存 { active, slug }，stage 留到落盘时点现查。
 */
export function recordSpecIntent(
  deps: SpecIntentDeps,
  session: object,
  state: ForgeSpecState,
): { applies: SpecApplies } {
  const intent: ForgeSpecState = { active: state.active, slug: state.slug }
  if (resolveApplies(turnBoundaryNow(deps, session)) === 'now') {
    deps.sink.append(session, FORGE_SPEC_EVENT_TYPE, {
      ...intent,
      stage: stageOfNow(deps, intent.slug),
    })
    deps.pending.delete(session)
    return { applies: 'now' }
  }
  deps.pending.set(session, intent, handoffCountNow(deps, session))
  return { applies: 'next-step' }
}

/**
 * 当前日志里的交接标记数（意图挂起时的基准）。loggedOf 缺席 / 现读抛错 = undefined
 * （读不到基准，flush 时不做交接失效判定）。
 */
function handoffCountNow(
  deps: SpecIntentDeps,
  session: object,
): number | undefined {
  try {
    const logged = deps.loggedOf?.(session)
    return logged === undefined ? undefined : handoffsOf(logged).length
  } catch {
    return undefined
  }
}

/**
 * 交接失效判定：意图挂起之后写过交接事件（交接标记数离开基准）——挂起的进入意图
 * 不再生效（协作状态已由交接置为未激活）。无基准（挂起时读不到日志）不判。
 */
function supersededByHandoff(
  pending: ForgeSpecState,
  baseline: number | undefined,
  logged: ForgeSpecState,
): boolean {
  return (
    pending.active &&
    baseline !== undefined &&
    handoffsOf(logged).length !== baseline
  )
}

/**
 * exit_spec 的退出写入函数：写入 active=false 事件的唯一调用点（spec-review-and-design 5.5
 * 结构约束——退出事件的状态构造收敛在本协作状态模块，工具面不得自拼载荷）。
 */
export function recordSpecExit(
  deps: SpecIntentDeps,
  session: object,
): { applies: SpecApplies } {
  return recordSpecIntent(deps, session, { active: false, slug: null })
}

/**
 * pre-step 边界写入：挂起意图落为事件并清槽（官方 plan 模式 onBoundary 同径）：
 *   ① 落盘前与日志现状比对——active、slug、stage 三项皆同则不追加事件
 *      （spec-stage-in-collab-event：stage 比对项为落盘时点现查值；loggedOf 缺席 /
 *      现读抛错 = 无法比对，按需追加 fail-soft）；挂起之后写过交接事件的进入意图
 *      同样丢弃（spec-stage-handoff §四——交接失效判定在前，同态判定在后）；
 *   ② append 成功后才清槽——失败写入留待下一个被接受的 pre-step 重试（官方同序）。
 * 无挂起为空操作。
 */
export function flushPendingSpecIntent(
  deps: SpecIntentDeps,
  session: object,
): void {
  const pending = deps.pending.get(session)
  if (pending === undefined) return
  const stage = stageOfNow(deps, pending.slug)
  try {
    const logged = deps.loggedOf?.(session)
    if (
      logged !== undefined &&
      (supersededByHandoff(
        pending,
        deps.pending.handoffBaselineOf(session),
        logged,
      ) ||
        (pending.active === logged.active &&
          pending.slug === logged.slug &&
          stage === (logged.stage ?? null)))
    ) {
      deps.pending.delete(session)
      return
    }
  } catch {
    // 投影未就绪视同无法比对（fail-soft，落盘继续）
  }
  deps.sink.append(session, FORGE_SPEC_EVENT_TYPE, { ...pending, stage })
  deps.pending.delete(session)
}

/**
 * 回合终止丢弃挂起：状态以日志为准（已确认但未写入的退出需重新确认）。
 * 由装配侧在回合终止路径调用。
 */
export function discardPendingSpecIntent(
  deps: SpecIntentDeps,
  session: object,
): void {
  deps.pending.delete(session)
}

/**
 * agent/pre-step 监听体（官方 plan 模式同型）：
 * next() 返回接受且未中止后才写入挂起；被拒绝或中止时挂起保留，
 * 留给下一个被接受的 pre-step。
 */
export function createSpecPreStepListener(
  deps: SpecIntentDeps,
): (
  input: { agent: { session: object }; signal: AbortSignal },
  next: () => Promise<{ kind: string }>,
) => Promise<{ kind: string }> {
  return async ({ agent, signal }, next) => {
    // 回合终止丢弃（官方回合边界判定）：有开启回合的会话才可能有合法挂起——
    // 观察点上会话已无开启回合而槽内仍有残留，即上一回合终止的遗留，丢弃
    // （状态以日志为准；已确认但未写入的退出需重新确认）。
    if (
      deps.pending.get(agent.session) !== undefined &&
      !hasOpenTurn(turnBoundaryNow(deps, agent.session))
    ) {
      discardPendingSpecIntent(deps, agent.session)
    }
    const decision = await next()
    if (decision.kind === 'reject' || signal.aborted) return decision
    flushPendingSpecIntent(deps, agent.session)
    return decision
  }
}
