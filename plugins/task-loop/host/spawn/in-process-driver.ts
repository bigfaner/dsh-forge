// in-process driver 真绑定（任务 3.4；tech-design 边界 1——plugin-forge deps 增
// @deepseek-ai/dsh-subagent-in-process-driver：dispatchTask 依赖的 spawn 通道 /
// childCtx.tools.restrict / 组装继承只在 child 进程内可达，「派发面 = plugin-forge」
// 由可达性决定）。本文件 = 全包唯一 @deepseek-ai import 面（boundaries 白名单单点）。
// 适配：SpawnWorkerRequest → startInProcessRun 请求——prompt 全文 = worker 首条用户消息；
// toolFilter = 子作用域 tools.restrict（driver 在 child 创建窗口施加——可见性与执行同拒）；
// agentOptions 覆盖父继承；descriptor = 一次性子描述符（version 3 / provider
// 'forge-dispatch'——绕过 ctx.subagents 服务直驱共享驱动器）。子代理发布后向父会话日志
// 追加 subagent/catalog 目录事实（官方 establishCatalogChild 同式——ctx.subagents 职责由
// 本缝承担，chat-view 子智能体 chip 由此可见 forge worker）。动态 import：driver 缺席的
// 环境（极简 profile）以 ERR_SPAWN_FAILED 形态失败而非拖垮插件加载（五 tool 面不受影响）。
// 进程树守卫（dispatch-loop-hardening 改进 4）：per-worker Job Object 整树回收——
// 任意终态（completed/interrupted/killed/异常拒绝）与 dispose 双径触发 reclaim（幂等），
// worker 的孙进程（pwsh/node/git）在有限时间内整树退出；真机装配由 index.ts 注入
// defaultWorkerTreeGuard，缺省 no-op（单测面零 pwsh 依赖）。
import { normalizeFsPath } from '@dsh-forge/lib-path'
import { ReasoningEffortId } from '@deepseek-ai/dsh-llm'
import type { ContentBlock } from '@deepseek-ai/dsh-llm'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type {
  ResolvedSubagentStartRequest,
  SubagentDescriptorData,
  SubagentRun,
} from '@deepseek-ai/dsh-subagent'
import { emitForgeDiag } from '../faces.js'
import type { ForgeDiagEmitFace } from '../faces.js'
import type {
  SpawnWorker,
  SpawnWorkerHandle,
  SpawnWorkerRequest,
  WorkerTurnEndReason,
} from '../dispatch-core/index.js'
import { noopWorkerTreeGuard } from './job-tree.js'
import type { WorkerTreeGuard } from './job-tree.js'

/** 上游描述符格式版本（SUBAGENT_DESCRIPTOR_VERSION——0.2.0-rc.2 值 3；驱动器类型面不透出常量，
 *  升级上游 = 此处同步（精确 pin 0.2.0-rc.2，升级即契约面变更） */
const SUBAGENT_DESCRIPTOR_VERSION = 3

/** 子会话描述符 provider 名（事件/日志面可判「forge 派发建立的子会话」） */
const FORGE_DISPATCH_PROVIDER = 'forge-dispatch'

/** 上游 catalog 事件格式版本（SUBAGENT_CATALOG_VERSION——0.2.0-rc.2 值 0；驱动器类型面不透出常量，
 *  升级上游 = 此处同步（精确 pin 0.2.0-rc.2，升级即契约面变更） */
const SUBAGENT_CATALOG_VERSION = 0

/** 子会话目录事实的合法 mode（官方 KnownCatalogMode：one-shot label 可选 / continuable label 必填） */
type SubagentCatalogMode = 'one-shot' | 'continuable'

/**
 * 向父会话持久日志追加子代理目录事实（官方同式——establishCatalogChild 的缝内等价：
 * {version, childId, childCreatedAt, mode, label?}）。官方 ctx.subagents
 * 运行时在子代理发布后承担此追加；forge 派发绕过 ctx.subagents 直驱共享驱动器，故由本缝
 * 承担——追加后父会话 subagentCatalog 投影即含本 worker（chat-view 子智能体 chip 可见）。
 * mode 不在此写死：取自本缝构造并传给驱动器的 descriptor（子代理实际类型的单一事实源），
 * 两处永远同值。官方不变式就地核销：continuable 无 label = 拒绝（该形状会拒还原）。
 * 单写者合规：追加发生在父会话自身工具调用上下文、写自身日志（与官方运行时同位）。
 * 追加失败 = 官方同语义处置：dispose 该 run、错误上抛（调用方收到 catalog 错误，
 * 即使 dispose 也失败——dispose 错误就地吞掉不遮蔽主因）。
 */
export function appendCatalogChild(
  parent: Agent,
  run: SubagentRun,
  descriptor: { readonly mode: SubagentCatalogMode; readonly label?: string },
): void {
  const childCreatedAt = run.localAgent?.session.header.createdAt
  if (childCreatedAt === undefined) {
    throw new Error(
      `[spawn-catalog] 子会话 header.createdAt 不可读——目录事实缺 childCreatedAt（还原拒绝面），拒绝追加`,
    )
  }
  const { mode, label } = descriptor
  if (mode === 'continuable') {
    if (label === undefined) {
      throw new Error(
        `[spawn-catalog] continuable 目录事实缺 label（官方 KnownCatalogMode 不变式），拒绝追加`,
      )
    }
    parent.session.append('subagent/catalog', {
      version: SUBAGENT_CATALOG_VERSION,
      childId: run.id,
      childCreatedAt,
      mode: 'continuable',
      label,
    })
    return
  }
  parent.session.append('subagent/catalog', {
    version: SUBAGENT_CATALOG_VERSION,
    childId: run.id,
    childCreatedAt,
    mode: 'one-shot',
    ...(label !== undefined ? { label } : {}),
  })
}

/** dispatchPrompt 全文 text 块（worker 首条用户消息——官方 ContentBlock text 子面） */
function textPrompt(prompt: string): ContentBlock[] {
  return [{ type: 'text', text: prompt }]
}

/** worker 终态 output → 纯文本投影（text 块拼接；无 text 块 = 空串——结算以任务终态为准） */
function outputTextOf(output: readonly ContentBlock[]): string {
  const parts: string[] = []
  for (const block of output) {
    if (block.type === 'text') parts.push(block.text)
  }
  return parts.join('\n')
}

/**
 * 子会话末条 turn/end reason 投影（bug d5c4a1fa 根治——官方 readResult 同数据面：
 * session.snapshotEvents() 末条 turn/end 携带 TurnEndReason，error 形态的 LlmFailure.code
 * 即稳定机读限流码）。调用时点 = run.result 结算后（终态事件已落盘）。fail-soft：事件面
 * 不可读 / 无 turn-end / reason 缺席 = undefined（键不携带——下游按无码处理，文本启发式
 * 兜底不变）。官方缝核销锚（本工作树 apps/host node_modules 实装 dist 实核，bug d7c0ef24）：
 * 1) @deepseek-ai/dsh-subagent-in-process-driver/lib/index.js :231-235 readResult——
 *    `foldConsumedWork(own).end` 取末条事件、`toStopReason(lastEnd?.data.reason)` 读同位
 *    reason（:232 `child.session.snapshotEvents(boundary)` 与本投影同数据面）；
 * 2) @deepseek-ai/dsh-agent/lib/index.js :105-113 foldConsumedWork 的 `case "turn/end"`——
 *    `const { turn, reason } = event.data`，命中即 `end = event`（事件词汇 'turn/end' 单源）。
 */
function turnEndReasonOf(
  localAgent: Agent | undefined,
): WorkerTurnEndReason | undefined {
  try {
    const events = localAgent?.session.snapshotEvents()
    if (events === undefined) return undefined
    for (let i = events.length - 1; i >= 0; i--) {
      const event = events[i]
      if (event === undefined || event.type !== 'turn/end') continue
      const reason = event.data.reason
      return {
        kind: reason.kind,
        ...(reason.kind === 'error'
          ? { errorCode: reason.error.code, errorMessage: reason.error.message }
          : {}),
      }
    }
    return undefined
  } catch {
    return undefined // 事件面异常 = reason 缺席（行为零变化）
  }
}

/**
 * spawn parent 会话 cwd 读取位（官方 sessionCwd 同型：parent.session.header.cwd）——
 * in-process provider 即从 parent 会话持久态派生 worker 工作目录（官方源码核销：
 * SubagentStartRequest 无 cwd 覆盖位），故钉定 = 校验本读取位。
 */
function parentCwdOf(parent: Agent | undefined): string | undefined {
  return parent?.session.header.cwd
}

/**
 * cwd 钉定核销（1.14 判例修复——worker 会话未钉定 worktree、提交落 main）：请求携带
 * 钉定检出（loopSourced 径）时，parent 会话 cwd 必须等于钉定值——不一致（主检出发起等
 * 异常场景）= spawn 拒绝并自解释（重定向指引：在钉定检出的会话重新发起循环）。
 * 缺席 = 不核销（工具壳行为零变化）。
 */
function assertPinnedWorkspaceCwd(request: SpawnWorkerRequest): void {
  if (request.workspaceCwd === undefined) return
  const parentCwd = parentCwdOf(request.parent)
  if (
    parentCwd === undefined ||
    normalizeFsPath(parentCwd) !== normalizeFsPath(request.workspaceCwd)
  ) {
    throw new Error(
      `[spawn-cwd-pin] worker 会话 cwd 钉定失败：发起循环的检出 = ${request.workspaceCwd}，spawn 时点 parent 会话 cwd = ${parentCwd ?? '（不可读）'}。请在钉定检出的会话（worktree 分支检出）中重新发起循环——拒绝在本检出发起（worker 提交将落错分支）`,
    )
  }
}

/** driver 启动产物（handle 组装所需的中继状态——创建窗口 abort 转发的可变槽与监听器） */
interface DriverRunStart {
  readonly run: SubagentRun
  /** 本缝构造并传给驱动器的子描述符（catalog 目录事实的 mode/label 单源） */
  readonly descriptor: SubagentDescriptorData
  readonly cancelled: { value: boolean }
  readonly forward: () => void
}

/** 驱动器启动段：start 拒绝 = 异常上抛（调用方防线承接）；abort 转发直调 localAgent.cancel */
async function startDriverRun(
  request: SpawnWorkerRequest,
  parent: Agent,
  diag: ForgeDiagEmitFace | undefined,
): Promise<DriverRunStart> {
  const { startInProcessRun } = await import(
    '@deepseek-ai/dsh-subagent-in-process-driver'
  )
  // Root cause: 驱动器把 onAbort 监听器直挂调用方 signal，abort 送达已处置的子代理时
  // child.cancel 抛「projection registration is not active」，而 Node 的 abort 事件分发
  // 中监听器抛错不可捕获（必上报 uncaughtException）→ 宿主 fatal 白屏（ctrl+r 刷新即
  // 「先处置、后 abort」时序）。上游 pinned 不可改，本缝解法：驱动器挂永不 abort 的
  // 中继信号（仅入口已 abort 时 abort 以保留创建期拒绝语义）。
  const relay = new AbortController()
  if (request.signal.aborted) relay.abort(request.signal.reason)
  const cancelled = { value: request.signal.aborted }
  const child: { value: Agent | undefined } = { value: undefined }
  const forward = (): void => {
    cancelled.value = true
    try {
      child.value?.cancel({ kind: 'parent' })
    } catch {
      // 子代理已处置（projection 已注销）——取消无操作，不炸宿主
    }
  }
  if (!request.signal.aborted)
    request.signal.addEventListener('abort', forward, { once: true })
  // 子代理类型单一事实源：descriptor 同时驱动上游请求与 catalog 目录事实（mode 不两处写死）
  const descriptor: SubagentDescriptorData = {
    version: SUBAGENT_DESCRIPTOR_VERSION,
    mode: 'one-shot',
    provider: FORGE_DISPATCH_PROVIDER,
    ...(request.label !== undefined ? { label: request.label } : {}),
  }
  const startRequest: ResolvedSubagentStartRequest = {
    ...(request.label !== undefined ? { label: request.label } : {}),
    prompt: textPrompt(request.prompt),
    parent, // 派发 agent 透传（官方 Agent——lineage/工作目录/深度派生源）
    signal: relay.signal,
    // 官方完整 ToolRestriction 原样透传（expert-squad-forge 1.4——allow=keep-only /
    // deny=remove 语义与未知名 loud 校验归上游 child 创建窗口，本缝零过滤零改写）
    toolFilter: {
      ...(request.toolFilter.allow !== undefined
        ? { allow: [...request.toolFilter.allow] }
        : {}),
      ...(request.toolFilter.deny !== undefined
        ? { deny: [...request.toolFilter.deny] }
        : {}),
    },
    ...(request.agentOptions !== undefined
      ? {
          agentOptions: {
            provider: request.agentOptions.provider,
            model: request.agentOptions.model,
            ...(request.agentOptions.reasoningEffort !== undefined
              ? {
                  reasoningEffort: ReasoningEffortId(
                    request.agentOptions.reasoningEffort,
                  ),
                }
              : {}),
          },
        }
      : {}),
    // persona 透传（S2 分层承载）：上游 applyChildComposition 落子会话 scoped
    // 'deployment:persona-prefix' 段；缺席 = 不携带键（直传 undefined 会被上游视为显式覆盖）
    ...(request.persona !== undefined ? { persona: request.persona } : {}),
    descriptor,
  }
  const run = await startInProcessRun(startRequest, {})
  // 路由装配落日志（bug 14984d4f instrumentation——生产派发链最后一环逐次留痕，inherit =
  // 显式路由缺席回落父会话继承）；diag-face-consolidation：info 分级经 diag 面（缺席 = console 兜底）。
  emitForgeDiag(diag, {
    level: 'info',
    event: 'forge-spawn-routing',
    message: routingDiagMessage(request),
  })
  child.value = run.localAgent // 驱动器发布的子代理（abort 转发的 cancel 直调目标）
  return { run, descriptor, cancelled, forward }
}

/** 路由装配 diag 报文（startDriverRun 成功里程碑——agentOptions 到达/缺席即在此可判） */
function routingDiagMessage(request: SpawnWorkerRequest): string {
  return `label=${request.label ?? '-'} route=${
    request.agentOptions !== undefined
      ? `${request.agentOptions.provider}/${request.agentOptions.model}${
          request.agentOptions.reasoningEffort !== undefined
            ? `/${request.agentOptions.reasoningEffort}`
            : ''
        }`
      : 'inherit'
  } persona=${request.persona !== undefined ? 'yes' : 'no'} toolFilter=allow:${
    request.toolFilter.allow?.length ?? 0
  }/deny:${request.toolFilter.deny?.length ?? 0}`
}

/** handle 组装段（result 投影 + dispose 收尾 + 整树回收双径）。 */
function buildDriverHandle(
  request: SpawnWorkerRequest,
  start: DriverRunStart,
  guard: WorkerTreeGuard,
): SpawnWorkerHandle {
  const { run, cancelled, forward } = start
  const handle: SpawnWorkerHandle = {
    workerSessionId: run.id,
    result: run.result.then((r) => {
      // 回合终止原因透传（bug d5c4a1fa 根治——终态落定后读子会话事件末条 turn/end；
      // 缺席 = 键不携带，行为零变化）
      const turnEndReason = turnEndReasonOf(run.localAgent)
      return {
        stopReason:
          cancelled.value && r.stopReason !== 'completed'
            ? 'aborted'
            : r.stopReason,
        output: outputTextOf(r.output),
        ...(turnEndReason !== undefined ? { turnEndReason } : {}),
      }
    }),
    dispose: () => {
      request.signal.removeEventListener('abort', forward) // 中继监听随句柄收尾（未触发的转发不留挂）
      const disposed = run.dispose()
      void guard.reclaim() // dispose 径整树回收（fire-and-forget——不拖结算收尾）
      return disposed
    },
  }
  void handle.result.then(
    () => void guard.reclaim(), // 终态径（completed/interrupted/killed）整树回收
    () => void guard.reclaim(), // 异常拒绝径（异常终止）同达
  )
  return handle
}

/**
 * spawn 真绑定工厂（装配注入 dispatchTask deps.spawn）。
 * 契约：start 发布后返回句柄（task-spawned 事件先行）；result 阻塞至 worker 终态
 * （拒绝 = 基建故障→dispatchTask 失败防线）；dispose 幂等收尾由调用方在结算后执行。
 */
export function createInProcessDriverSpawn(
  deps: {
    readonly treeGuard?: () => WorkerTreeGuard
    readonly diag?: ForgeDiagEmitFace
  } = {},
): SpawnWorker {
  const treeGuard = deps.treeGuard ?? noopWorkerTreeGuard
  return async (request) => {
    assertPinnedWorkspaceCwd(request) // cwd 钉定核销（1.14——拒绝在守卫前，零资源留下）
    const guard = treeGuard()
    try {
      if (request.parent === undefined) {
        throw new Error(
          'worker spawn requires a dispatch parent agent (ToolRunContext.agent absent)',
        )
      }
      const parent = request.parent
      const start = await startDriverRun(request, parent, deps.diag)
      // 官方同式：发布后落父会话目录（mode 取 descriptor）；追加失败 = dispose 该 run 后错误上抛
      try {
        appendCatalogChild(parent, start.run, start.descriptor)
      } catch (error) {
        try {
          await start.run.dispose()
        } catch {
          // dispose 失败就地吞掉——catalog 错误照旧上抛（官方同语义）
        }
        throw error
      }
      if (start.cancelled.value) start.forward() // 创建窗口内已 abort 的补投（子代理现身后立即取消）
      return buildDriverHandle(request, start, guard)
    } catch (error) {
      await guard.reclaim() // start 失败径：守卫先行复位，spawn 拒绝面照旧上抛
      throw error
    }
  }
}
