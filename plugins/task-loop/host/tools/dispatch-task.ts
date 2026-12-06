// dispatch_task tool——循环入口壳（plugin-forge src/tools/dispatch-task.ts 直迁——proposal
// plugin-task-loop 任务 1.11；容器语义 slug 化：参数 slug 必填 + resume 可选，source_kind
// 全退役）。本壳职责仅三件：
// ① 参数契约：slug 必填（schema 强制，缺失即拒绝——无池级盲选形态，工具只承载循环语义：
//    启动 / 运行中状态摘要 / 挂起 re-entry 续接）；
// ② 守卫与自解释响应：同容器活循环归属拒绝（守卫行——归属 + 正确入口 stop_task_loop）、
//    owner 运行中重调返回状态摘要（非拒绝）、挂起循环响应必带挂起摘要（共用渲染入口
//    renderLoopGuidance 同源——2.2 起 P3 模板退役）+ 接管集写点与认领事件（非 owner 首触
//    挂起循环 → takeoverSessions.add + 追加一条 loop-state——1.9 守卫修订，不改任务与循环
//    状态）；
// ③ 委托循环核心：无登记 → driver.start（会话级单活门控/同源独占由驱动器 start 兑现）；
//    挂起 → driver.resume（幂等续接不重开）。
//
// 「tool = 薄封装」：本文件零 better-sqlite3 / 零 SQL；池快照经域层 taskStats 现读。
// 旧插件 ForgeToolDeps/events/session 缝不迁移——sessionId/exec.agent 从 TaskToolExecFace
// 结构化子面取（faces.ts sessionId 官方 ToolRunContext 子面）。
import { poolOf } from '../dispatch-core/pool.js'
import { renderLoopGuidance, type ChainHint } from '../loop/injection.js'
import { emitLoopStateEvent, loopStateForClaim } from '../loop/driver.js'
import type { LoopToolDeps } from '../loop/driver-face.js'
import type { LoopRecord } from '../loop/registry.js'
import { taskStats } from '../domain/tasks/list.js'
import type { ContainerRef, TasksVerbDeps } from '../domain/tasks/types.js'
import type { TaskToolDefinitionFace, TaskToolExecFace } from './faces.js'
// 定义机械（AGENTS §1.10）：经官方 @deepseek-ai/dsh-tools 的 defineTool 定义——入参由
// parameters 作者方言推导，返回值由 output.schema（ValueSchemaSpec 方言，四态 oneOf 成功支）
// 推导；成功支顶层 additionalProperties:false，失败支经 lib-api tool-failure-spec 单源包裹。
// 入参根开放（作者方言隐式）：未知键由注册缝丢弃层过滤，执行体不消费。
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
import type { ChainGateFace } from '../schedule/chain.js'

const TOOL = 'dispatch_task'

/** 独占拒绝指引（plugin-forge dispatch-core/exclusivity.ts LOOP_EXCLUSIVE_GUIDANCE 直迁——
 *  violations 行：wait/接管/观察三向，被拒调用方零猜测） */
const LOOP_EXCLUSIVE_GUIDANCE: readonly string[] = [
  'this source is owned by an active dispatch loop — do not become a second dispatcher for it (the loop claims, spawns and settles every task of the source itself)',
  'to take over, stop the loop first: stop_task_loop tool or /stop-dag-tasks in the session that started it (a suspended loop may be stopped by any session)',
  'observation stays available: read the source state (queryTask / GUI task tab) instead of dispatching into it',
]

// ─────────────────────────── 参数面（slug 必填——容器限定，无池级盲选） ───────────────────────────

// ─────────────────────────── 结果与渲染（三态自解释——started/running/suspended） ───────────────────────────

/** 工具侧池快照（PoolSnapshot 扩展——readFailed 在场 = taskStats 读数失败，零值为兜底非实况） */
type ToolPoolSnapshot = {
  readonly pending: number
  readonly inProgress: number
  readonly blocked: number
  readonly unmetPending: number
  readonly gatedPending: number
  readonly readFailed?: boolean
}

/** 工具结果四态（started/running/suspended/claimed；守卫与单活拒绝走抛错自解释） */
export type DispatchLoopResult =
  | {
      readonly kind: 'started'
      readonly loopId: string
      readonly slug: string
      readonly pool: ToolPoolSnapshot
    }
  | {
      /** 只认领（等待处理登记——非发起会话且非接管集成员首触）：登记保留、循环不启动 */
      readonly kind: 'claimed'
      readonly loopId: string
      readonly slug: string
      /** 等待处理状态段全文（该场景注入同文口径——接管会话从下一回合起看到注入） */
      readonly section: string
      /** 已归属会话（发起会话/接管集成员）不带 resume 的触碰——循环不被重开（2.3）；
       *  缺席 = 认领径（首触入接管集） */
      readonly entitled?: boolean
      readonly pool: ToolPoolSnapshot
    }
  | {
      readonly kind: 'running'
      readonly slug: string
      readonly ownerSessionId: string
      readonly taskKey?: string
      readonly pool: ToolPoolSnapshot
    }
  | {
      readonly kind: 'suspended'
      readonly loopId: string
      readonly slug: string
      /** 挂起指引全文（共用渲染入口 renderLoopGuidance 同源——2.2 起 P3 模板退役） */
      readonly summary: string
      /** 本次调用是否完成 re-entry（幂等续接；并发竞态 = false，零动作） */
      readonly resumed: boolean
      /** resumed=false 时的拒绝码（驱动器 resume 原码透传——'aborted' = 挂起期循环已被叫停；
       *  'resume-not-requested' = 触碰未携 resume:true——挂起冻结守卫生效） */
      readonly resumeRejectedCode?:
        | 'no-active-loop'
        | 'not-suspended'
        | 'aborted'
        | 'resume-not-requested'
      /** 非 owner 首触 = 已加入接管集 */
      readonly takenOver: boolean
      readonly pool: ToolPoolSnapshot
    }

/** 等待处理状态段全文（认领响应携带——共用渲染入口 renderLoopGuidance 单点（2.1）：登记与
 *  相位直传、不按登记册反查；尖括号净化闸门与抛错兜底同径，与下一回合注入逐字同文。
 *  单登记视图不再喂入——入口直接吃该登记。编排链读缝与通知径 / task_stats 径同参：
 *  extras 现查直传（bug d9ec555a——认领支与已归属触碰支此前漏传，编排行缺席） */
function renderAwaitingSection(
  record: LoopRecord,
  deps: DispatchTaskToolDeps,
): string {
  return renderLoopGuidance(
    record,
    'awaiting',
    chainHintExtrasOf(deps, record.source.slug),
    deps.loop.diag,
  )
}

/** 编排链提示 extras（挂起摘要径——读缝现查投影传入；缺席 = 无未结束编排，零追加） */
function chainHintExtrasOf(
  deps: DispatchTaskToolDeps,
  slug: string,
): { readonly chainHint?: ChainHint } | undefined {
  const chainHint = deps.chainHintOf?.(slug)
  return chainHint !== undefined ? { chainHint } : undefined
}

/**
 * 认领副作用单点（挂起态与等待处理态同一套接手规则——1.9）：容器目录补记（落盘前提，
 * 记忆幂等，缝缺席 = 零直记）+ 追加恰一条 loop-state 事件（状态沿用上一条、接管会话
 * 入载荷；登记保留、循环状态不改；事件缝缺席 = 零发射 fail-soft）。
 */
function claimSideEffectsOf(
  deps: DispatchTaskToolDeps,
  record: LoopRecord,
  claimerSessionId: string,
): void {
  if (
    deps.loop.events?.remember !== undefined &&
    deps.loop.containerDirOf !== undefined
  ) {
    deps.loop.events.remember(
      claimerSessionId,
      deps.loop.containerDirOf(record.projectId),
    )
  }
  emitLoopStateEvent({
    ...(deps.loop.events !== undefined ? { events: deps.loop.events } : {}),
    ...(deps.loop.diag !== undefined ? { diag: deps.loop.diag } : {}),
    slug: record.source.slug,
    sessionId: claimerSessionId,
    ownerSessionId: record.ownerSessionId,
    takeoverSessions: [...record.takeoverSessions],
    state: loopStateForClaim(record),
  })
}

/** 池行（无状态快照——继续/收工/fix 链观察判据；读数失败零值标注防误判容器已清空） */
function poolLine(pool: ToolPoolSnapshot): string {
  const base = `pending ${pool.pending} · in_progress ${pool.inProgress} · blocked ${pool.blocked} · unmet-pending ${pool.unmetPending}`
  return pool.readFailed === true
    ? `${base} · ⚠ pool read FAILED (zero fallback — not actual counts)`
    : base
}

/** 输出 schema（作者方言——defineTool 唯一真源；四态成功支 oneOf，顶层严格，pool 行对象开放） */
const DISPATCH_OUTPUT_SPEC = withFailureVariantSpec({
  oneOf: [
    {
      type: 'object',
      additionalProperties: false,
      properties: {
        kind: { type: 'string', enum: ['started'], required: true },
        loopId: { type: 'string', required: true },
        slug: { type: 'string', required: true },
        pool: {
          type: 'object',
          additionalProperties: true,
          required: true,
          description:
            'Pool snapshot: pending / in_progress / blocked / unmetPending counts; readFailed present = pool read failed (zero fallback — not actual counts).',
        },
      },
    },
    {
      type: 'object',
      additionalProperties: false,
      properties: {
        kind: { type: 'string', enum: ['claimed'], required: true },
        loopId: { type: 'string', required: true },
        slug: { type: 'string', required: true },
        section: {
          type: 'string',
          required: true,
          description: 'Awaiting-handling status section, in full.',
        },
        entitled: {
          type: 'boolean',
          description:
            'Present true when the caller already owned the awaiting registration (owner or takeover-set member) — touch without resume, loop stays closed.',
        },
        pool: {
          type: 'object',
          additionalProperties: true,
          required: true,
          description:
            'Pool snapshot: pending / in_progress / blocked / unmetPending counts; readFailed present = pool read failed (zero fallback — not actual counts).',
        },
      },
    },
    {
      type: 'object',
      additionalProperties: false,
      properties: {
        kind: { type: 'string', enum: ['running'], required: true },
        slug: { type: 'string', required: true },
        ownerSessionId: { type: 'string', required: true },
        taskKey: {
          type: 'string',
          description: 'Current in-flight task key; absent = between rounds.',
        },
        pool: {
          type: 'object',
          additionalProperties: true,
          required: true,
          description:
            'Pool snapshot: pending / in_progress / blocked / unmetPending counts; readFailed present = pool read failed (zero fallback — not actual counts).',
        },
      },
    },
    {
      type: 'object',
      additionalProperties: false,
      properties: {
        kind: { type: 'string', enum: ['suspended'], required: true },
        loopId: { type: 'string', required: true },
        slug: { type: 'string', required: true },
        summary: {
          type: 'string',
          required: true,
          description:
            'Suspension guidance in full (shared render entry; P3 fallback read).',
        },
        resumed: { type: 'boolean', required: true },
        resumeRejectedCode: {
          type: 'string',
          enum: [
            'no-active-loop',
            'not-suspended',
            'aborted',
            'resume-not-requested',
          ],
          description: 'Present when resumed=false.',
        },
        takenOver: { type: 'boolean', required: true },
        pool: {
          type: 'object',
          additionalProperties: true,
          required: true,
          description:
            'Pool snapshot: pending / in_progress / blocked / unmetPending counts; readFailed present = pool read failed (zero fallback — not actual counts).',
        },
      },
    },
  ],
} as const)

type DispatchLoopValue = InferValue<typeof DISPATCH_OUTPUT_SPEC>

/** 入参 schema（作者方言——提取常量供 InferArgs 推导执行体入参类型，值与内联字面量逐字相同） */
const DISPATCH_TASK_PARAMETERS = {
  slug: {
    type: 'string',
    required: true,
    description:
      'Container slug — REQUIRED: the container itself whose ready tasks the loop claims, dispatches and settles.',
  },
  resume: {
    type: 'boolean',
    description:
      'Set true ONLY to explicitly re-enter a SUSPENDED loop after handling its blocked task (suspension freeze guard — a plain touch never resumes; running/new loops ignore this flag).',
  },
} as const

/** 执行体入参类型（由 parameters 作者方言经官方 InferArgs 推导——不手写参数接口）。
 *  形状校验由 defineTool 前置校验承担（ToolArgsError，执行体不触达）；slug 非空为方言外
 *  语义校验，留执行点拒（run 内）。resume 语义见 parameters.resume 描述（挂起冻结守卫）。 */
type DispatchTaskArgs = InferArgs<typeof DISPATCH_TASK_PARAMETERS>

/** 三态渲染（响应自解释：守卫/拒绝走抛错，其余语义在文本内） */
function renderDispatchLoopResult(
  _args: unknown,
  value: DispatchLoopValue,
): { readonly type: 'text'; readonly text: string }[] {
  if (isForgeToolFailure(value)) return [...formatFailure(value)]
  const v = value as unknown as DispatchLoopResult
  if (v.kind === 'started') {
    return [
      {
        type: 'text',
        text: [
          `dispatch loop started for ${v.slug} (loop ${v.loopId.slice(0, 8)})`,
          '- the loop claims ready tasks of this container, spawns in-process workers, settles them and keeps going automatically until no-task — claim/completion/end/suspension notices arrive in this session (no polling needed)',
          `- pool: ${poolLine(v.pool)}`,
          `- stop the loop when needed: stop_task_loop (slug='${v.slug}')`,
        ].join('\n'),
      },
    ]
  }
  if (v.kind === 'claimed') {
    // 2.3：entitled = 已归属会话（发起/接管集成员）不带 resume 的触碰——只回指引，不重开
    const tail =
      v.entitled === true
        ? `- you already own this awaiting-handling loop (owner or takeover-set member) — the loop stays closed; reopen it with dispatch_task(slug='${v.slug}', resume: true) (stop_task_loop clears the registration instead)`
        : `- you have joined the takeover set for this awaiting-handling loop — the registration is kept and no new loop started; your next dispatch_task(slug='${v.slug}', resume=true) call reopens the loop (stop_task_loop clears the registration instead)`
    return [
      {
        type: 'text',
        text: [v.section, tail].join('\n'),
      },
    ]
  }
  if (v.kind === 'running') {
    const lines = [
      `▸ dispatch loop already running for ${v.slug} (owner ${v.ownerSessionId} — this session) — status summary, no new loop started`,
      `- current task: ${v.taskKey ?? 'between rounds (claim/spawn/settle cycle)'}`,
      `- pool: ${poolLine(v.pool)}`,
      '- do not start a second loop for this container; end/suspension notices arrive automatically — stop with stop_task_loop if needed',
    ]
    return [{ type: 'text', text: lines.join('\n') }]
  }
  // suspended——响应必带挂起摘要（P3 兜底）；re-entry 需显式 resume:true（挂起冻结守卫）
  const lines = [
    v.summary,
    v.resumed
      ? `- re-entry accepted — the loop resumes from where it suspended (completed tasks are not re-run); pool: ${poolLine(v.pool)}`
      : v.resumeRejectedCode === 'aborted'
        ? `- resume rejected (code 'aborted') — the loop was terminated while suspended and is gone (this is NOT a concurrent re-entry race); start a fresh loop with dispatch_task if needed; pool: ${poolLine(v.pool)}`
        : v.resumeRejectedCode === 'resume-not-requested'
          ? `- re-entry NOT requested — the loop stays suspended (frozen, awaiting verdict); handle the task first, then re-enter with dispatch_task(slug, resume: true), or stop it with stop_task_loop; pool: ${poolLine(v.pool)}`
          : `- the loop already resumed (concurrent re-entry) — no action taken; pool: ${poolLine(v.pool)}`,
    ...(v.takenOver
      ? [
          '- you have joined the takeover set for this suspended loop — handle the task (addTask/updateTask/user verdict), then re-enter with dispatch_task(resume: true), or stop it with stop_task_loop',
        ]
      : []),
  ]
  return [{ type: 'text', text: lines.join('\n') }]
}

// ─────────────────────────── tool 定义（循环入口壳：守卫 + 委托循环核心） ───────────────────────────

/** dispatch_task 专用 deps */
export type DispatchTaskToolDeps = {
  readonly verbDeps: TasksVerbDeps
  readonly resolveProjectKey: (exec: TaskToolExecFace) => string
  readonly loop: LoopToolDeps
  /**
   * 编排链提示读缝（forge-schedule-command §8——与通知径同参：组装方现查投影传入，
   * 挂起摘要经共用渲染入口的 extras 读数消费；缺席 = 零追加零行为变化。读缝每消费点
   * 调用期求值不缓存（AGENTS 1.6）。
   */
  readonly chainHintOf?: (contextSlug: string) => ChainHint | undefined
  /**
   * 编排门（forge-schedule-command §4——schedule/chain.ts 工厂产物，装配闭包注入）：
   * driver.start 前判定（链头放行 / 不在链内 / 上一节点收口门 / 非链头门；同步判定）。
   * 缺席 = 门
   * 整体关闭（行为零变化）。判定只拦「新容器的新 start」——挂起 resume 与等待处理
   * 登记重开两条既有径在本门之前放行（承重用例 3）；既有 ownerSingleActiveRejection
   * （driver.start owner-active）不动，其拒绝不进任何连续派发失败计数。
   */
  readonly chainGate?: ChainGateFace
}

/** 池快照现读（fail-soft——读面故障零值兜底 + readFailed 标注） */
async function poolSnapshotOf(
  deps: DispatchTaskToolDeps,
  projectKey: string,
  slug: string,
): Promise<ToolPoolSnapshot> {
  try {
    return poolOf(await taskStats(deps.verbDeps, { projectKey, slug }))
  } catch {
    return {
      pending: 0,
      inProgress: 0,
      blocked: 0,
      unmetPending: 0,
      gatedPending: 0,
      readFailed: true,
    }
  }
}

/** 守卫拒绝（typed 错误抛出形——registry 统一转失败面；guidance 并入消息自解释） */
function rejectionOf(message: string, guidance: readonly string[]): never {
  throw new Error([message, ...guidance.map((line) => `- ${line}`)].join('\n'))
}

/** tool 定义工厂（循环入口壳——循环逻辑零保留，主链全在 loop 驱动器） */
export function createDispatchTaskTool(
  deps: DispatchTaskToolDeps,
): TaskToolDefinitionFace {
  /** 循环主链（defineTool 前置校验后的执行体——原返回形状 DispatchLoopResult 单点收口） */
  const run = async (
    args: DispatchTaskArgs,
    exec: TaskToolExecFace,
  ): Promise<DispatchLoopResult> => {
    const slug = args.slug
    if (slug === '') {
      // slug 非空（方言外语义——schema 只保证在场与 string 类型）
      throw new Error(
        `${TOOL}: slug is required (container slug) — dispatch_task has no pool-wide mode; it starts/re-enters the dispatch loop of exactly one container`,
      )
    }
    const sessionId = exec.sessionId
    if (sessionId === undefined || sessionId === '') {
      // 会话身份缺席 = 自解释拒绝（owner 归属/接管集/作用域裁决全依赖 sessionId）
      throw new Error(
        `${TOOL}: no session identity in tool execution context — dispatch_task requires a sessionId (ToolRunContext) to attribute the loop owner`,
      )
    }
    const projectKey = deps.resolveProjectKey(exec)
    const { driver, registry } = deps.loop
    const pool = await poolSnapshotOf(deps, projectKey, slug)
    const source: ContainerRef = { slug }

    // 容器活循环分流（守卫/摘要/re-entry——三态自解释）
    const record = registry.bySlug(slug)
    if (record !== undefined) {
      if (record.suspended !== undefined) {
        // 挂起态：响应必带挂起摘要（共用渲染入口 renderLoopGuidance——2.2 起 P3 模板退役；
        // 编排链读缝与通知径同参——extras 现查直传）；非 owner 首触 = 接管集
        // 唯一工具侧写点 + 认领事件。挂起冻结守卫（bug 8fb77b41；1.9 修订）：触碰不续接
        // 循环——仅携 resume:true 的显式 re-entry 才续接（幂等续接不重开）；认领的副作用
        // 收敛为追加一条 loop-state 事件（状态沿用上一条、接管会话入载荷）+ 容器目录补记，
        // 不改任务与循环状态。
        const isOwner = record.ownerSessionId === sessionId
        if (!isOwner) {
          const firstClaim = !record.takeoverSessions.has(sessionId)
          record.takeoverSessions.add(sessionId)
          if (firstClaim) claimSideEffectsOf(deps, record, sessionId)
        }
        // 摘要（挂起指引全文——renderLoopGuidance 单点；登记直传、不按登记册反查）
        const summary = renderLoopGuidance(
          record,
          'suspended',
          chainHintExtrasOf(deps, slug),
          deps.loop.diag,
        )
        if (args.resume !== true) {
          // 冻结守卫生效：循环保持挂起，仅回摘要 + 续跑指引
          return {
            kind: 'suspended',
            loopId: record.id,
            slug,
            summary,
            resumed: false,
            resumeRejectedCode: 'resume-not-requested',
            takenOver: !isOwner,
            pool,
          }
        }
        const resumed = driver.resume({ loopId: record.id })
        return {
          kind: 'suspended',
          loopId: record.id,
          slug,
          summary,
          resumed: resumed.ok,
          ...(resumed.ok ? {} : { resumeRejectedCode: resumed.code }),
          takenOver: !isOwner,
          pool,
        }
      }
      if (record.ownerSessionId === sessionId) {
        // owner 运行中重调：状态摘要（非拒绝——无第二循环产生）
        return {
          kind: 'running',
          slug,
          ownerSessionId: record.ownerSessionId,
          ...(record.inFlight !== undefined
            ? { taskKey: record.inFlight.taskKey }
            : {}),
          pool,
        }
      }
      // 守卫拒绝（他人循环）：活循环归属 + 正确入口（stop_task_loop/观察）
      rejectionOf(
        `dispatch rejected: task source ${slug} is owned by an active dispatch loop (loop ${record.id}, owner session ${record.ownerSessionId}) — exclusive until the loop settles`,
        LOOP_EXCLUSIVE_GUIDANCE,
      )
    }

    // 等待处理登记分流（登记分两册——活循环门控读数不返回它，此处显式查等待处理册）：
    // 发起会话/接管集成员 = 归属该登记——不带 resume 只回指引不重开（2.3 挂起冻结守卫
    // 同款照搬），resume=true 才落到下方 driver.start 重开（其内部先清该容器等待处理
    // 登记再注册新循环，登记表只剩新循环的登记）；其它会话 = 只认领（登记保留、循环
    // 不启动、入接管集、响应带该场景注入的状态段全文——从下一回合起看到注入），带不带
    // resume 都只认领。
    const awaitingRecord = registry.awaitingBySlug(slug)
    if (awaitingRecord !== undefined) {
      const entitled =
        awaitingRecord.ownerSessionId === sessionId ||
        awaitingRecord.takeoverSessions.has(sessionId)
      if (!entitled) {
        awaitingRecord.takeoverSessions.add(sessionId) // 认领写点（接管集随登记保留/蒸发）
        // 认领副作用单点（1.9——目录补记 + 追加一条 loop-state；登记保留、循环不启动）
        claimSideEffectsOf(deps, awaitingRecord, sessionId)
        return {
          kind: 'claimed',
          loopId: awaitingRecord.id,
          slug,
          section: renderAwaitingSection(awaitingRecord, deps),
          pool,
        }
      }
      if (args.resume !== true) {
        // 已归属会话不带 resume：等待处理冻结守卫（2.3）——只回指引，循环不被重开
        return {
          kind: 'claimed',
          loopId: awaitingRecord.id,
          slug,
          section: renderAwaitingSection(awaitingRecord, deps),
          entitled: true,
          pool,
        }
      }
    }

    // 编排两道门（forge-schedule-command §4——只在真正的新 start 前判定；等待处理
    // 登记重开（awaitingRecord 在场 entitled）属链头自身的重开，不经门）。门拒绝 =
    // typed 拒绝抛出（guidance 由 schedule/chain.ts 单源提供），诊断由门工厂发射。
    if (deps.chainGate !== undefined && awaitingRecord === undefined) {
      const sessionAnchor = (exec.agent as { session?: unknown } | undefined)
        ?.session
      const verdict = deps.chainGate({
        session: sessionAnchor,
        sessionId,
        projectKey,
        slug,
      })
      if (!verdict.ok) rejectionOf(verdict.message, verdict.guidance)
    }

    // 无登记（或等待处理登记重开）→ 启动循环（会话单活/同源独占门控在 driver.start 兑现——双入口同源）；
    // worktree = 发起会话检出（cwd 钉定归属——worker 会话 cwd 钉定源）
    const started = await driver.start({
      source,
      ownerSessionId: sessionId,
      parent: exec.agent,
      projectId: projectKey,
    })
    if (!started.ok) {
      if (started.code === 'owner-active') {
        rejectionOf(started.message, started.guidance)
      }
      // loop-active（守卫读数与 start 之间的竞态窗口）——同守卫拒绝径
      rejectionOf(started.message, LOOP_EXCLUSIVE_GUIDANCE)
    }
    return { kind: 'started', loopId: started.loopId, slug, pool }
  }
  return defineTool({
    name: TOOL,
    description:
      'Start or re-enter the dispatch loop for ONE container — slug is REQUIRED (no pool-wide mode). Claims ready tasks, spawns in-process workers, settles them, keeps going until no-task; notices arrive as messages — no job channel (no run_in_background/job_output/job_kill). A session runs at most one loop at a time. A suspended loop stays frozen; responses always carry the suspension summary; only resume: true re-enters (idempotent re-entry). A finished loop awaiting handling (finished-all/timeout/halt): a first call from a session that is neither the owner nor in the takeover set only CLAIMS it (registration kept, no loop started, the response carries the status section in full); an owner/takeover-set call reopens only with resume: true, otherwise the section only.',
    parameters: DISPATCH_TASK_PARAMETERS,
    output: { schema: DISPATCH_OUTPUT_SPEC, render: renderDispatchLoopResult },
    async execute(
      args: DispatchTaskArgs,
      exec: TaskToolExecFace,
    ): Promise<DispatchLoopValue> {
      return (await run(args, exec)) as unknown as DispatchLoopValue
    },
  })
}
