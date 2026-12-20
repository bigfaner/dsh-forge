import { z } from 'zod'
import type { SessionEvent } from '@deepseek-ai/dsh-session/types'
import type { TokenUsage } from '@deepseek-ai/dsh-llm'
import { normalizeCommand, type RecognitionRules } from './recognition.js'

/** 折叠单会话的输入：一个会话 id + 该会话按 seq 升序的完整事件序列 */
export interface SessionFoldInput {
  readonly sessionId: string
  readonly events: readonly SessionEvent[]
}

/** 按工具名分组的调用统计：calls 计 tool/call 次数；failures/totalMs/longestMs 只计配对成功调用 */
export interface ToolGroupMetrics {
  readonly toolName: string
  readonly calls: number
  readonly failures: number
  readonly totalMs: number
  readonly longestMs: number
}

/** 重复命令分组：规范化命令文本相同即同组，只对清单内 shell 工具识别 */
export interface CommandGroupMetrics {
  readonly command: string
  readonly toolName: string
  readonly count: number
}

/** 单条工具调用明细（明细榜取数源；睡眠命令不扣除、原样计入） */
export interface ToolCallDetail {
  readonly sessionId: string
  readonly toolName: string
  readonly startedMs: number
  readonly durationMs: number
  readonly failed: boolean
  /** shell 类工具的规范化命令文本；非 shell 调用缺席 */
  readonly command?: string
}

/** 逐会话指标（口径节的机械产物，不含判断；各时长均取事件 time 的差值） */
export interface SessionMetrics {
  readonly sessionId: string
  readonly spanStartMs: number | null
  readonly spanEndMs: number | null
  readonly wallClockMs: number
  readonly steps: number
  readonly llmMs: number
  readonly toolMs: number
  readonly sleepSeconds: number
  /** 自建口径：usage 逐字段判定为非负数时给出合计；两字段都不可判时缺席 */
  readonly tokens?: { readonly input: number; readonly output: number }
  readonly toolGroups: readonly ToolGroupMetrics[]
  readonly commandGroups: readonly CommandGroupMetrics[]
  readonly calls: readonly ToolCallDetail[]
}

/** shell 工具调用入参中命令文本的形态（劣形入参按无命令处理） */
const SHELL_CALL_ARGUMENTS_SCHEMA = z.looseObject({
  command: z.string().optional(),
})

interface PendingCall {
  readonly startedMs: number
  readonly toolName: string
  readonly command?: string
}

interface MutableToolGroup {
  readonly toolName: string
  calls: number
  failures: number
  totalMs: number
  longestMs: number
}

interface MutableCommandGroup {
  readonly command: string
  readonly toolName: string
  count: number
}

interface FoldState {
  readonly sessionId: string
  firstTimeMs: number | null
  lastTimeMs: number | null
  steps: number
  llmMs: number
  toolMs: number
  sleepSeconds: number
  tokenInput: number
  tokenOutput: number
  sawTokenField: boolean
  openStep: { turn: number; step: number; startTimeMs: number } | null
  readonly pendingCalls: Map<string, PendingCall>
  readonly toolGroups: Map<string, MutableToolGroup>
  readonly commandGroups: Map<string, MutableCommandGroup>
  readonly calls: ToolCallDetail[]
}

/** 折叠一个会话的事件序列为逐会话指标（纯函数，时间口径对齐官方 session-stats projection） */
export function foldSession(
  input: SessionFoldInput,
  rules: RecognitionRules,
): SessionMetrics {
  const state: FoldState = {
    sessionId: input.sessionId,
    firstTimeMs: null,
    lastTimeMs: null,
    steps: 0,
    llmMs: 0,
    toolMs: 0,
    sleepSeconds: 0,
    tokenInput: 0,
    tokenOutput: 0,
    sawTokenField: false,
    openStep: null,
    pendingCalls: new Map(),
    toolGroups: new Map(),
    commandGroups: new Map(),
    calls: [],
  }
  for (const event of input.events) {
    applyEvent(state, event, rules)
  }
  return toMetrics(state)
}

function applyEvent(
  state: FoldState,
  event: SessionEvent,
  rules: RecognitionRules,
): void {
  switch (event.type) {
    case 'turn/start':
    case 'turn/end':
      noteEventTime(state, event.time)
      if (event.type === 'turn/end') state.pendingCalls.clear()
      break
    case 'step/start':
      noteEventTime(state, event.time)
      state.openStep = {
        turn: event.data.turn,
        step: event.data.step,
        startTimeMs: event.time,
      }
      break
    case 'step/end':
      noteEventTime(state, event.time)
      state.steps += 1
      state.openStep = null
      break
    case 'assistant/message':
      noteEventTime(state, event.time)
      settleOpenStep(state, event.data.turn, event.data.step, event.time)
      accrueTokens(state, event.data.usage)
      break
    case 'tool/call':
      noteEventTime(state, event.time)
      noteToolCall(state, event.data, event.time, rules)
      break
    case 'tool/result':
      noteEventTime(state, event.time)
      settleToolCall(state, event.data, event.time, rules)
      break
    default:
      break
  }
}

function noteEventTime(state: FoldState, time: number): void {
  if (state.firstTimeMs === null) state.firstTimeMs = time
  state.lastTimeMs = time
}

/** 模型耗时只计组装出消息的步——开步在位且 turn/step 匹配才累计，与官方 projection 同构 */
function settleOpenStep(
  state: FoldState,
  turn: number,
  step: number,
  time: number,
): void {
  const open = state.openStep
  if (open === null || open.turn !== turn || open.step !== step) return
  state.llmMs += Math.max(0, time - open.startTimeMs)
  state.openStep = null
}

/** token 自建口径：usage 逐字段判定为非负数才计入，两字段都不可判则整体缺席 */
function accrueTokens(state: FoldState, usage: TokenUsage | undefined): void {
  if (usage === undefined) return
  const input = validTokenField(usage.inputTokens)
  const output = validTokenField(usage.outputTokens)
  if (input === null && output === null) return
  state.sawTokenField = true
  if (input !== null) state.tokenInput += input
  if (output !== null) state.tokenOutput += output
}

function validTokenField(value: number | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? value
    : null
}

function isShellTool(toolName: string, rules: RecognitionRules): boolean {
  return rules.shellToolNames.includes(toolName)
}

function noteToolCall(
  state: FoldState,
  data: SessionEvent<'tool/call'>['data'],
  time: number,
  rules: RecognitionRules,
): void {
  toolGroupOf(state, data.name).calls += 1
  const commandText = isShellTool(data.name, rules)
    ? commandTextOf(data.arguments)
    : undefined
  const command =
    commandText !== undefined ? normalizeCommand(commandText) : undefined
  state.pendingCalls.set(data.callId, {
    startedMs: time,
    toolName: data.name,
    ...(command !== undefined ? { command } : {}),
  })
}

/** 配对带 own-key 语义：Map 自建映射，原型属性名（constructor 等）不会读成配对 */
function settleToolCall(
  state: FoldState,
  data: SessionEvent<'tool/result'>['data'],
  time: number,
  rules: RecognitionRules,
): void {
  const callId: string = data.message.source.callId
  const pending = state.pendingCalls.get(callId)
  if (pending === undefined) return
  state.pendingCalls.delete(callId)
  const durationMs = Math.max(0, time - pending.startedMs)
  state.toolMs += durationMs
  const group = toolGroupOf(state, pending.toolName)
  const failed = data.message.isError === true
  if (failed) group.failures += 1
  group.totalMs += durationMs
  group.longestMs = Math.max(group.longestMs, durationMs)
  settleCommand(state, pending, rules)
  state.calls.push({
    sessionId: state.sessionId,
    toolName: pending.toolName,
    startedMs: pending.startedMs,
    durationMs,
    failed,
    ...(pending.command !== undefined ? { command: pending.command } : {}),
  })
}

/** 睡眠求和与重复命令分组只对配对成功的 shell 调用结算——睡眠耗时已含在工具耗时内 */
function settleCommand(
  state: FoldState,
  pending: PendingCall,
  rules: RecognitionRules,
): void {
  if (pending.command === undefined) return
  for (const parser of rules.sleepParsers) {
    const seconds = parser.parse(pending.command)
    if (seconds !== undefined) {
      state.sleepSeconds += seconds
      break
    }
  }
  commandGroupOf(state, pending.command, pending.toolName).count += 1
}

function commandTextOf(argumentsJson: string): string | undefined {
  try {
    const parsed = SHELL_CALL_ARGUMENTS_SCHEMA.safeParse(
      JSON.parse(argumentsJson),
    )
    return parsed.success ? parsed.data.command : undefined
  } catch {
    return undefined
  }
}

function toolGroupOf(state: FoldState, toolName: string): MutableToolGroup {
  const existing = state.toolGroups.get(toolName)
  if (existing !== undefined) return existing
  const group: MutableToolGroup = {
    toolName,
    calls: 0,
    failures: 0,
    totalMs: 0,
    longestMs: 0,
  }
  state.toolGroups.set(toolName, group)
  return group
}

function commandGroupOf(
  state: FoldState,
  command: string,
  toolName: string,
): MutableCommandGroup {
  const existing = state.commandGroups.get(command)
  if (existing !== undefined) return existing
  const group: MutableCommandGroup = { command, toolName, count: 0 }
  state.commandGroups.set(command, group)
  return group
}

function toMetrics(state: FoldState): SessionMetrics {
  const spanStartMs = state.firstTimeMs
  const spanEndMs = state.lastTimeMs
  return {
    sessionId: state.sessionId,
    spanStartMs,
    spanEndMs,
    wallClockMs:
      spanStartMs !== null && spanEndMs !== null
        ? Math.max(0, spanEndMs - spanStartMs)
        : 0,
    steps: state.steps,
    llmMs: state.llmMs,
    toolMs: state.toolMs,
    sleepSeconds: state.sleepSeconds,
    ...(state.sawTokenField
      ? { tokens: { input: state.tokenInput, output: state.tokenOutput } }
      : {}),
    toolGroups: [...state.toolGroups.values()],
    commandGroups: [...state.commandGroups.values()],
    calls: state.calls,
  }
}
