// notify · 场景模板（S4 纯模块——end-of-loop-instruction 骨架重写后规格）。
// 七场景两族骨架：
// · 挂起族（⑩ S2 / ⑩b S2b / ⑭ S3）：类型行、任务行、「指引见本消息下方」、下一步动作
//   「按本消息下方的状态指引处理」——指引全文随消息尾部的状态指引块送达；徽标「已阻塞」「挂起」。
// · 结算族（⑮ S5 / ⑯ S4 / ⑬ S6）：类型行、状态行、每任务一行概要、复盘材料清单、
//   下一步动作「按本消息下方的状态指引处理」；徽标「循环结束」。
// · ⑰ S7 用户停止：状态行「已完成 N · 进行中任务 X 已转为已中断」，下一步动作 = 禁止任何行动。
// 指引块占位（task-loop-status-off-system-prompt 2.5）：挂起族与结算族六个模板末尾追加
// 指引块标题行占位（GUIDANCE_BLOCK_HEADER）——指引全文由 narrator 发送前经 guidanceOf
// 读缝取共用渲染入口产物填充（标题行 + 空行 + 全文，位于时间行之后）；用户停止模板不变。
// 时间行由 narrator 发射面统一追加（localDateTimeLine——模板不含）。
// 统一骨架机械经 skeleton 拼装（key: val 单冒号·值内零冒号·下一步动作封闭族·机制词零出现）；
// 「复盘材料」行值 = 绝对路径（Windows 盘符冒号语义必需，骨架冒号豁免同「详情」行）。
import {
  line,
  nextActionLine,
  NEXT_ACTION_BY_INJECTION,
  NEXT_ACTION_FORBIDDEN,
  sanitizeValue,
  typeLine,
  GUIDANCE_BLOCK_HEADER,
} from './skeleton.js'

// 指引块起始标记行正本在 skeleton（纯文本面，2.6 骨架校验整块豁免的起始标记）——转出复用既有导出面
export { GUIDANCE_BLOCK_HEADER }

// ─────────────────────────── 场景载荷 ───────────────────────────

/** ⑩ 阻塞（S2——挂起族骨架：类型行/任务行/指引行/下一步动作）（followup·异常径）
 *  （incidentPath 为叙述面机械填充键——骨架重写后消息不再渲染详情行，保留键位兼容面） */
export interface BlockedAskUserPayload {
  readonly sourceSlug: string
  readonly taskLabel: string
  readonly reasonSummary: string
  /** legacy——落盘产物路径（消息面已退役，仅叙述面机械填充位保留） */
  readonly incidentPath?: string
}

/** ⑬ 连续失败（S6——结算族骨架）（followup·异常径）
 *  （instruction/errorText 为驱动侧既有传参键——骨架重写后消息不再渲染，保留键位兼容面） */
export interface SpawnFailedHaltedPayload {
  readonly sourceSlug: string
  readonly attempts: number
  /** legacy——骨架重写后消息不再渲染 */
  readonly instruction?: string
  /** legacy——骨架重写后消息不再渲染 */
  readonly taskLabel?: string
  /** legacy——骨架重写后消息不再渲染 */
  readonly errorText?: string
  /** 各任务概要（每任务一行；缺席 = 整段省略） */
  readonly taskSummaries?: readonly string[]
  /** 复盘材料清单（每条一行「路径 — 类别与事实」；缺席 = 整段省略） */
  readonly retroMaterials?: readonly string[]
}

/** ⑭ 无可执行任务且有任务阻塞（S3——挂起族骨架，消息与 S2 同形） */
export interface BlockedPoolPayload {
  readonly sourceSlug: string
  readonly blockedItems: readonly BlockedPoolItem[]
}

export interface BlockedPoolItem {
  readonly taskKey: string
  readonly note: string
}

/** ⑮ 结束（等待超时）（S5——结算族骨架）（followup·结算径）
 *  （instruction 为驱动侧既有传参键——骨架重写后消息不再渲染，保留键位兼容面） */
export interface FinishedTimeoutPayload {
  readonly sourceSlug: string
  readonly reason: string
  readonly completed: number
  readonly blocked: number
  readonly pending: number
  /** legacy——骨架重写后消息不再渲染 */
  readonly instruction?: string
  /** 各任务概要（每任务一行：标题 — 终态 · 耗时；驱动侧起止记录同源产出） */
  readonly taskSummaries?: readonly string[]
  /** 复盘材料清单（同 ⑬） */
  readonly retroMaterials?: readonly string[]
}

/** ⑯ 结束（全部完成）（S4——结算族骨架）（followup·结算径）
 *  （instruction 为驱动侧既有传参键——骨架重写后消息不再渲染，保留键位兼容面） */
export interface FinishedAllPayload {
  readonly sourceSlug: string
  readonly completed: number
  readonly blocked: number
  /** 异常任务数（有事故文件夹 / resume.md / 被处置或末次结果非 success 的任务数；驱动侧装配） */
  readonly abnormalTasks?: number
  /** legacy——骨架重写后消息不再渲染 */
  readonly instruction?: string
  /** 各任务概要（同 ⑮） */
  readonly taskSummaries?: readonly string[]
  /** 复盘材料清单（同 ⑬） */
  readonly retroMaterials?: readonly string[]
}

/** ⑰ 停止（/stop-dag-tasks）（followup·结算径）——用户主动停止，禁止 agent 再行动（下一步动作 = 禁止任何行动） */
export interface StoppedByCommandPayload {
  readonly sourceSlug: string
  readonly completed: number
  readonly inFlightTaskKey: string
  /** 各任务概要（同 ⑮） */
  readonly taskSummaries?: readonly string[]
}

/** ⑩b 暂停在飞任务（S2b——挂起族骨架，消息与 S2 同形、徽标「挂起」） */
export interface TaskPausedPayload {
  readonly sourceSlug: string
  readonly taskLabel: string
  readonly reasonSummary: string
}

// ─────────────────────────── 场景表（id → 序号/通道/标题） ───────────────────────────

export type ScenarioId =
  | 'blocked-ask-user'
  | 'task-paused'
  | 'spawn-failed-halted'
  | 'blocked-pool'
  | 'finished-timeout'
  | 'finished-all'
  | 'stopped-by-command'

/** 叙述通道（历史分流列——裁剪后六场景恒 followup 唤醒径） */
export type NarrationRoute = 'notice' | 'followup'

export const SCENARIOS: Readonly<
  Record<
    ScenarioId,
    {
      readonly no: string
      readonly channel: NarrationRoute
      readonly title: string
    }
  >
> = {
  'blocked-ask-user': {
    no: '⑩',
    channel: 'followup',
    title: '已阻塞（单任务阻塞升级）',
  },
  'task-paused': { no: '⑩b', channel: 'followup', title: '挂起（任务已暂停）' },
  'spawn-failed-halted': {
    no: '⑬',
    channel: 'followup',
    title: '循环结束（连续失败）',
  },
  'blocked-pool': {
    no: '⑭',
    channel: 'followup',
    title: '挂起（无可执行任务且有任务阻塞）',
  },
  'finished-timeout': {
    no: '⑮',
    channel: 'followup',
    title: '循环结束（超时）',
  },
  'finished-all': {
    no: '⑯',
    channel: 'followup',
    title: '循环结束（全部完成）',
  },
  'stopped-by-command': { no: '⑰', channel: 'followup', title: '循环停止' },
}

// ─────────────────────────── 七场景模板函数 ───────────────────────────

/** 任务概要段（结算族「每任务一行」段——行经 skeleton line 拼装，值净化同骨架） */
function taskSummarySection(
  summaries: readonly string[] | undefined,
): readonly string[] {
  return (summaries ?? []).map((item) => line('任务概要', item))
}

/** 复盘材料段（结算族材料清单——值为绝对路径，冒号豁免由骨架机械承担） */
function retroMaterialSection(
  materials: readonly string[] | undefined,
): readonly string[] {
  return (materials ?? []).map((item) => `复盘材料: ${item}`)
}

/** 指引行（挂起族固定——指引全文随本消息尾部的状态指引块送达，按消息行动） */
const GUIDE_LINE = '系统: 循环挂起，指引见本消息下方'

/**
 * 指引块标题行占位（task-loop-status-off-system-prompt 2.5——挂起族与结算族六模板末尾
 * 追加；逐字节固定，skeleton 校验以该行为整块豁免的起始标记（2.6）。指引全文由 narrator
 * 发送前经 guidanceOf 读缝取共用渲染入口产物填充在时间行之后：标题行 + 空行 + 全文。
 * （2.6 起正本定义迁至 skeleton，此处转出复用既有导出面。）
 */

/** ⑩ 阻塞（S2——挂起族：徽标「已阻塞」）（followup·异常径） */
export function blockedAskUser(p: BlockedAskUserPayload): string {
  return [
    typeLine('已阻塞', '任务源', p.sourceSlug),
    line('任务', `${p.taskLabel} — 已阻塞 — ${p.reasonSummary}`),
    GUIDE_LINE,
    nextActionLine(NEXT_ACTION_BY_INJECTION),
    // 指引块占位（2.5）——标题行收尾，全文由 narrator 填充在时间行之后
    GUIDANCE_BLOCK_HEADER,
  ].join('\n')
}

/** ⑩b 暂停在飞任务（S2b——挂起族：徽标「挂起」；无问询/详情行） */
export function taskPaused(p: TaskPausedPayload): string {
  return [
    typeLine('挂起', '任务源', p.sourceSlug),
    line('任务', `${p.taskLabel} — 已挂起 — ${p.reasonSummary}`),
    GUIDE_LINE,
    nextActionLine(NEXT_ACTION_BY_INJECTION),
    GUIDANCE_BLOCK_HEADER,
  ].join('\n')
}

/** ⑬ 连续失败（S6——结算族：徽标「循环结束」；无任务概要/复盘材料时整段省略） */
export function spawnFailedHalted(p: SpawnFailedHaltedPayload): string {
  return [
    typeLine('循环结束', '任务源', `${p.sourceSlug} — 连续失败`),
    line('状态', `启动子代理连续失败 ${p.attempts} 次`),
    ...taskSummarySection(p.taskSummaries),
    ...retroMaterialSection(p.retroMaterials),
    nextActionLine(NEXT_ACTION_BY_INJECTION),
    GUIDANCE_BLOCK_HEADER,
  ].join('\n')
}

/** ⑭ 无可执行任务且有任务阻塞（S3——挂起族：消息与 S2 同形，任务行 = 阻塞清单） */
export function blockedPool(p: BlockedPoolPayload): string {
  return [
    typeLine('挂起', '任务源', p.sourceSlug),
    // 任务行清单接缝 = 「· 」——项恒以全角括注收尾（）· 项间无前置空格
    line(
      '任务',
      p.blockedItems
        .map((item) => `${item.taskKey}（${item.note}）`)
        .join('· '),
    ),
    GUIDE_LINE,
    nextActionLine(NEXT_ACTION_BY_INJECTION),
    GUIDANCE_BLOCK_HEADER,
  ].join('\n')
}

/** ⑮ 结束（等待超时）（S5——结算族：徽标「循环结束」，状态行含「待处理 N」） */
export function finishedTimeout(p: FinishedTimeoutPayload): string {
  return [
    typeLine('循环结束', '任务源', `${p.sourceSlug} — 超时`),
    line(
      '状态',
      `已完成 ${p.completed} · 已阻塞 ${p.blocked} · 待处理 ${p.pending}`,
    ),
    ...taskSummarySection(p.taskSummaries),
    ...retroMaterialSection(p.retroMaterials),
    nextActionLine(NEXT_ACTION_BY_INJECTION),
    GUIDANCE_BLOCK_HEADER,
  ].join('\n')
}

/** ⑯ 结束（全部完成）（S4——结算族：徽标「循环结束」） */
export function finishedAll(p: FinishedAllPayload): string {
  return [
    typeLine('循环结束', '任务源', `${p.sourceSlug} — 全部完成`),
    line(
      '状态',
      `已完成 ${p.completed} · 已阻塞 ${p.blocked} · 异常任务 ${p.abnormalTasks ?? 0}`,
    ),
    ...taskSummarySection(p.taskSummaries),
    ...retroMaterialSection(p.retroMaterials),
    nextActionLine(NEXT_ACTION_BY_INJECTION),
    GUIDANCE_BLOCK_HEADER,
  ].join('\n')
}

/** ⑰ 停止（/stop-dag-tasks）（followup·结算径） */
export function stoppedByCommand(p: StoppedByCommandPayload): string {
  return [
    typeLine('循环停止', '任务源', `${p.sourceSlug} — 已按你的指令停止`),
    line(
      '状态',
      `已完成 ${p.completed} · 进行中任务 ${p.inFlightTaskKey} 已转为已中断`,
    ),
    ...taskSummarySection(p.taskSummaries),
    nextActionLine(NEXT_ACTION_FORBIDDEN),
  ].join('\n')
}

// ─────────────────────────── 场景单行摘要（折叠位专用） ───────────────────────────

/** 折叠摘要单行界（faces 折叠位同值 120——超界省略号截断保底） */
export const HEADLINE_MAX_CHARS = 120

/** 单行摘要拼装（`[forge·X]` 前缀 + ` · ` 分隔事实片段；动态片段经 sanitizeValue 净化冒号） */
function headlineOf(badge: string, parts: readonly string[]): string {
  return `[forge·${badge}] ${parts.map((part) => sanitizeValue(part)).join(' · ')}`
}

/** 每场景专用单行摘要表（同源载荷事实） */
const HEADLINERS: {
  readonly [S in ScenarioId]: (payload: NarrativePayloadMap[S]) => string
} = {
  'blocked-ask-user': (p) =>
    headlineOf('已阻塞', [`${p.taskLabel} — 已阻塞`, '循环挂起']),
  'task-paused': (p) =>
    headlineOf('挂起', [`${p.taskLabel} — 已挂起`, '循环挂起']),
  'spawn-failed-halted': (p) =>
    headlineOf('循环结束', [
      `${p.sourceSlug} — 连续失败`,
      `启动子代理连续失败 ${p.attempts} 次`,
    ]),
  'blocked-pool': (p) =>
    headlineOf('挂起', [
      `${p.sourceSlug} 循环挂起`,
      `阻塞 ${p.blockedItems.length} 项（${p.blockedItems.map((item) => item.taskKey).join('、')}）`,
    ]),
  'finished-timeout': (p) =>
    headlineOf('循环结束', [
      `${p.sourceSlug} — 超时`,
      `已完成 ${p.completed}`,
      `已阻塞 ${p.blocked}`,
      `待处理 ${p.pending}`,
    ]),
  'finished-all': (p) =>
    headlineOf('循环结束', [
      `${p.sourceSlug} — 全部完成`,
      `已完成 ${p.completed}`,
    ]),
  'stopped-by-command': (p) =>
    headlineOf('循环停止', [
      `${p.sourceSlug} — 已按你的指令停止`,
      `已完成 ${p.completed}`,
      `进行中任务 ${p.inFlightTaskKey} 已转为已中断`,
    ]),
}

/** 场景分发单行摘要（与 renderNarrative 同参口径；超界省略号截断保底——折叠位永不越界） */
export function renderHeadline<S extends ScenarioId>(
  scenario: S,
  payload: NarrativePayloadMap[S],
): string {
  const builder: (payload: NarrativePayloadMap[S]) => string =
    HEADLINERS[scenario]
  const raw = builder(payload)
  return raw.length <= HEADLINE_MAX_CHARS
    ? raw
    : `${raw.slice(0, HEADLINE_MAX_CHARS - 1)}…`
}

// ─────────────────────────── 场景分发（循环驱动器单入口） ───────────────────────────

/** 场景 id → 载荷映射（renderNarrative 的类型化分发表） */
export interface NarrativePayloadMap {
  'blocked-ask-user': BlockedAskUserPayload
  'task-paused': TaskPausedPayload
  'spawn-failed-halted': SpawnFailedHaltedPayload
  'blocked-pool': BlockedPoolPayload
  'finished-timeout': FinishedTimeoutPayload
  'finished-all': FinishedAllPayload
  'stopped-by-command': StoppedByCommandPayload
}

const RENDERERS: {
  readonly [S in ScenarioId]: (payload: NarrativePayloadMap[S]) => string
} = {
  'blocked-ask-user': blockedAskUser,
  'task-paused': taskPaused,
  'spawn-failed-halted': spawnFailedHalted,
  'blocked-pool': blockedPool,
  'finished-timeout': finishedTimeout,
  'finished-all': finishedAll,
  'stopped-by-command': stoppedByCommand,
}

/** 场景分发（id 与载荷强关联——载荷形状错 = 编译期拒绝） */
export function renderNarrative<S extends ScenarioId>(
  scenario: S,
  payload: NarrativePayloadMap[S],
): string {
  const renderer: (payload: NarrativePayloadMap[S]) => string =
    RENDERERS[scenario]
  return renderer(payload)
}
