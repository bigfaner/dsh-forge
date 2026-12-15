// impl-checkpoint 双员工具面（task-tools-redesign 阶段一——record 入参瘦身 + query 合并 list）：
// ① record_impl_checkpoint 只留 slug、mark 顶层入参：四计数快照由服务端按既有快照口径
//    （dispatch-core settle computeWaveSnapshot 单源）现算；wave_seq 缺省域侧自动递增；
//    base_commit_hash = 会话工作目录 git HEAD（取不到不拒——落空字符串哨兵 + info 级诊断，
//    AGENTS §7 不得静默）。② query_impl_checkpoints 合并原 query_impl_checkpoint 与
//    list_impl_checkpoints：slug 可选——给 slug = 单容器时间线 + 四项硬指标；不给 slug =
//    任务域 listTasks 枚举容器后逐容器取流水（域查询按 slug 单容器——工具层组合，不复制
//    域逻辑），单容器读取失败不影响其它容器且失败容器在结果中列出。
// 任务域风格：域 typed 错误原样抛出（里程碑唯一拒重的错误信息自带 mark 与 wave_seq），
// render 纯投影——空字符串 base_commit_hash 文本显示「无 HEAD」。
import {
  type CheckpointMark,
  type CheckpointRow,
  type CheckpointsService,
} from '../domain/checkpoints/service.js'
import type { TaskCard } from '../domain/tasks/types.js'
import type { TasksService } from '../domain/tasks/service.js'
import {
  computeWaveSnapshot,
  gitHeadCommit,
  type HeadCommitResolver,
} from '../dispatch-core/settle.js'
import { requiredEnum, requiredString } from './args.js'
// 定义机械（AGENTS §1.10）：经官方 @deepseek-ai/dsh-tools 的 defineTool 定义——入参由
// parameters 作者方言推导，返回值由 output.schema（ValueSchemaSpec 方言）推导；成功支
// 顶层 additionalProperties:false，嵌套行对象开放；失败支经 lib-api tool-failure-spec
// 单源包裹。入参根开放（作者方言隐式）：未知键由注册缝丢弃层过滤，执行体不消费。
// 方言外的约束降执行点：record 的 mark 词表校验留执行点（review-wave-<n> 带序数形态
// 归一——bug 6171ecd4——schema enum 无法表达派生形态）。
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
import type { TaskToolDefinitionFace, TaskToolExecFace } from './faces.js'
import { sessionContextOf } from './session.js'
import {
  emitForgeDiag,
  type ForgeDiagEmitFace,
  type ProjectionSession,
  type ToolExecFace,
} from '../faces.js'

/** 标记词库（域 CheckpointMark 联合类型同源镜像——DDL CHECK / 服务端预检背书） */
export const CHECKPOINT_MARKS = [
  'first-pass-complete',
  'retro-done',
  'review-wave-N',
  'stabilized',
  'merged',
  'derived-to-child',
] as const

/** 任务域消费面（跨容器枚举 listTasks 单法窄面——query 无 slug 形态用） */
export interface TasksListFace {
  listTasks(q: { readonly projectKey: string }): Promise<readonly TaskCard[]>
}

/** 双员共用 deps（域服务注入 + 快照/清单任务域面 + projectKey/HEAD/诊断缝——任务动词工具同形） */
export interface ImplCheckpointToolDeps {
  readonly checkpoints: CheckpointsService
  readonly tasks: TasksListFace &
    Pick<TasksService, 'taskStats' | 'taskSettlements'>
  readonly resolveProjectKey: (exec: TaskToolExecFace) => string
  /** 会话工作目录 HEAD 解析缝（缺省 = dispatch-core gitHeadCommit——单测注入桩） */
  readonly resolveHeadCommit?: HeadCommitResolver
  /**
   * 会话触点通报缝（bug 88e9b0d3——appendCheckpoint 之前以 exec.agent.session 通报，
   * 装配方接线 recaptureChainOwnerSessionIfOpen：宿主重启后锚丢失时 retro-done 写点
   * 前重捕获链 owner 会话锚）。缺席 = 零通报行为零变化。
   */
  readonly onSessionTouch?: (session: ProjectionSession) => void
  /** 诊断发射缝（无 HEAD 降级留痕——缺席 = 零留痕静默，生产装配恒注入） */
  readonly diag?: ForgeDiagEmitFace
}

// ─────────────────────────── 四项硬指标（纯投影） ───────────────────────────

/** 四项硬指标（相邻/首末标记帧差值派生——缺帧项键缺席） */
export interface CheckpointMetrics {
  readonly firstPassRate?: number
  readonly reworkCommitRatio?: number
  readonly reviewWaveCount: number
  readonly fixDensity?: number
}

/** 四项硬指标计算（纯投影——输入域时序流水，输出比率面；无帧/分母零的项键缺席） */
export function computeCheckpointMetrics(
  rows: readonly CheckpointRow[],
): CheckpointMetrics {
  const firstPass = rows.find((r) => r.mark === 'first-pass-complete')
  const terminal = rows.length > 0 ? rows[rows.length - 1]! : undefined
  const ratio = (num: number, den: number): number | undefined =>
    den > 0 ? num / den : undefined
  const firstPassRate =
    firstPass !== undefined && terminal !== undefined
      ? ratio(firstPass.tasksTotal, terminal.tasksTotal)
      : undefined
  const reworkCommitRatio =
    firstPass !== undefined && terminal !== undefined
      ? ratio(
          terminal.commitsTotal - firstPass.commitsTotal,
          terminal.commitsTotal,
        )
      : undefined
  const fixDensity =
    terminal !== undefined
      ? ratio(terminal.fixesTotal, terminal.tasksTotal)
      : undefined
  return {
    ...(firstPassRate !== undefined ? { firstPassRate } : {}),
    ...(reworkCommitRatio !== undefined ? { reworkCommitRatio } : {}),
    reviewWaveCount: rows.filter((r) => r.mark === 'review-wave-N').length,
    ...(fixDensity !== undefined ? { fixDensity } : {}),
  }
}

/** render 纯文本单行投影 */
function textOf(
  text: string,
): readonly { readonly type: 'text'; readonly text: string }[] {
  return [{ type: 'text', text }]
}

/** base_commit_hash 文本显示（空字符串哨兵 = 「无 HEAD」） */
function commitDisplayOf(hash: string): string {
  return hash === '' ? '无 HEAD' : hash.slice(0, 12)
}

/** 检查点行统一单行投影（两种查询形态同字段：时间、标记（带波序）、提交哈希、四计数；
 *  跨容器形态行首再带容器 slug） */
function checkpointLineOf(c: CheckpointRow, withSlug: boolean): string {
  const seq = c.waveSeq !== undefined ? `#${String(c.waveSeq)}` : ''
  const slug = withSlug ? `${c.slug} ` : ''
  return `- ${slug}${c.createdAt} ${c.mark}${seq} @${commitDisplayOf(c.baseCommitHash)} (tasks=${String(c.tasksTotal)} commits=${String(c.commitsTotal)} fixes=${String(c.fixesTotal)} debts=${String(c.evidenceDebtsTotal)})`
}

// ─────────────────────────── record_impl_checkpoint ───────────────────────────

const RECORD_TOOL = 'record_impl_checkpoint'

const WAVE_MARK: CheckpointMark = 'review-wave-N'
// mark 的「review-wave-<n>」带序数形态：调用方按提示措辞写成 review-wave-1 时归一为
// review-wave-N + waveSeq，不再拒收（bug 6171ecd4）；非正整数序数回落词表拒绝。
const NUMBERED_WAVE_MARK = /^review-wave-(\d+)$/

/**
 * 参数解析（顶层 slug/mark——快照/提交哈希全服务端取）。
 * mark 不带序数 = 词表原样命中且不传 waveSeq（域侧自动递增 max+1）；带序数 = 归一并透传 waveSeq。
 * 形状校验由 defineTool 前置校验承担（ToolArgsError）——此处只承载方言外语义：slug 非空
 * 与 mark 词表（review-wave-<n> 带序数形态不能进 schema enum——bug 6171ecd4）。
 */
export function parseRecordImplCheckpointArgs(args: RecordCheckpointArgs): {
  slug: string
  mark: CheckpointMark
  waveSeq?: number
} {
  const slug = requiredString(args, 'slug', RECORD_TOOL)
  const numbered = NUMBERED_WAVE_MARK.exec(args.mark)
  if (numbered !== null) {
    const waveSeq = Number(numbered[1])
    if (Number.isInteger(waveSeq) && waveSeq >= 1)
      return { slug, mark: WAVE_MARK, waveSeq }
  }
  return {
    slug,
    mark: requiredEnum(args, 'mark', CHECKPOINT_MARKS, RECORD_TOOL),
  }
}

/** 输出 schema（作者方言——defineTool 唯一真源；顶层严格，checkpoint 行对象开放） */
const RECORD_OUTPUT_SPEC = withFailureVariantSpec({
  type: 'object',
  additionalProperties: false,
  properties: {
    checkpoint: {
      type: 'object',
      additionalProperties: true,
      required: true,
      description:
        'The appended checkpoint row (mark, wave sequence, base commit hash, four snapshot counters).',
    },
  },
} as const)

type RecordCheckpointValue = InferValue<typeof RECORD_OUTPUT_SPEC>

/** 入参 schema（作者方言——提取常量供 InferArgs 推导执行体入参类型，值与内联字面量逐字相同） */
const RECORD_CHECKPOINT_PARAMETERS = {
  slug: {
    type: 'string',
    required: true,
    description: 'Container slug the checkpoint attaches to.',
  },
  mark: {
    type: 'string',
    required: true,
    description: `Checkpoint mark to append; one of [${CHECKPOINT_MARKS.join(', ')}]. A review wave may be written with its number (review-wave-<n>) and is stored as review-wave-N with that sequence.`,
  },
} as const

type RecordCheckpointArgs = InferArgs<typeof RECORD_CHECKPOINT_PARAMETERS>

type CheckpointRowView = { [K in keyof CheckpointRow]: CheckpointRow[K] }
type CheckpointMetricsView = {
  [K in keyof CheckpointMetrics]: CheckpointMetrics[K]
}
type FailedContainerView = {
  [K in keyof FailedContainer]: FailedContainer[K]
}

/** record tool 定义工厂（域 appendCheckpoint 薄封装——typed 错误域内抛出） */
export function createRecordImplCheckpointTool(
  deps: ImplCheckpointToolDeps,
): TaskToolDefinitionFace {
  return defineTool({
    name: RECORD_TOOL,
    description:
      'Append an implementation checkpoint mark row for a container (main agent only; append-only ledger). The four snapshot counters, the wave sequence and the base commit hash (session worktree HEAD; unavailable → stored as empty string) are all taken server-side — do not pass them. A review wave may be written with its number (review-wave-<n>), which is then used as the wave sequence; without it the sequence auto-increments. Duplicate milestone marks are rejected with the existing mark and wave sequence named.',
    parameters: RECORD_CHECKPOINT_PARAMETERS,
    output: {
      schema: RECORD_OUTPUT_SPEC,
      render(_args, value) {
        if (isForgeToolFailure(value)) return [...formatFailure(value)]
        const { checkpoint } = value as { checkpoint: CheckpointRowView }
        const mark = `${checkpoint.mark}${checkpoint.waveSeq !== undefined ? `#${String(checkpoint.waveSeq)}` : ''}`
        const bits = [`- ${mark}`]
        bits.push(`  container: ${checkpoint.slug}`)
        bits.push(
          `  base commit: ${commitDisplayOf(checkpoint.baseCommitHash)}`,
        )
        bits.push(
          `  snapshots: tasks=${String(checkpoint.tasksTotal)} commits=${String(checkpoint.commitsTotal)} fixes=${String(checkpoint.fixesTotal)} evidenceDebts=${String(checkpoint.evidenceDebtsTotal)}`,
        )
        // 首行点名容器与标记——多容器复盘里各行可分辨
        return [
          ...textOf(
            [
              `✓ checkpoint recorded — ${checkpoint.slug} ${mark}`,
              ...bits,
            ].join('\n'),
          ),
        ]
      },
    },
    async execute(
      args: RecordCheckpointArgs,
      exec: TaskToolExecFace,
    ): Promise<RecordCheckpointValue> {
      const parsed = parseRecordImplCheckpointArgs(args)
      const projectKey = deps.resolveProjectKey(exec)
      // 四计数快照：既有快照口径服务端现算（settle computeWaveSnapshot 单源——容器任务域全集；
      // 入参面窄化 TasksListFace+快照两法，快照函数只消费这两法——结构面收窄透传）
      const snapshots = await computeWaveSnapshot(
        deps.tasks as TasksService,
        projectKey,
        { slug: parsed.slug },
      )
      // base_commit_hash：会话工作目录 git HEAD；取不到不拒——空字符串哨兵 + info 级诊断留痕
      const cwd = sessionContextOf(exec as ToolExecFace).cwd
      const head =
        cwd !== undefined
          ? await (deps.resolveHeadCommit ?? gitHeadCommit)(cwd)
          : undefined
      if (head === undefined) {
        emitForgeDiag(deps.diag, {
          level: 'info',
          event: 'task-loop-checkpoint',
          message: `record_impl_checkpoint: no base commit resolvable for ${parsed.slug} — base_commit_hash stored as empty (无 HEAD)`,
          projectId: projectKey,
        })
      }
      // 会话触点通报（bug 88e9b0d3——appendCheckpoint 之前：重捕获必须先于 retro-done
      // 判定钩子；通报面异常 fail-soft 不阻检查点写入）
      const touchSession = exec.agent?.session
      if (
        touchSession !== undefined &&
        touchSession !== null &&
        deps.onSessionTouch !== undefined
      ) {
        try {
          deps.onSessionTouch(touchSession)
        } catch {
          // fail-soft——通报异常不影响检查点写入语义
        }
      }
      // wave_seq：mark 带序数（review-wave-<n>）时透传该序数；否则不传——域侧既有规则自动递增
      const checkpoint = await deps.checkpoints.appendCheckpoint({
        projectKey,
        containerSlug: parsed.slug,
        mark: parsed.mark,
        ...(parsed.waveSeq !== undefined ? { waveSeq: parsed.waveSeq } : {}),
        baseCommitHash: head ?? '',
        snapshots,
      })
      return { checkpoint } as {
        checkpoint: CheckpointRowView
      } as RecordCheckpointValue
    },
  }) as TaskToolDefinitionFace
}

// ─────────────────────────── query_impl_checkpoints ───────────────────────────

const QUERY_TOOL = 'query_impl_checkpoints'

/** 参数解析（slug/marks 均可选——不给 slug = 跨容器清单；词表由 schema enum 前置校验承担，
 *  空串视为缺省为方言外语义） */
export function parseQueryImplCheckpointsArgs(args: QueryCheckpointsArgs): {
  slug?: string
  marks?: readonly CheckpointMark[]
} {
  const slug = args.slug === '' ? undefined : args.slug
  return {
    ...(slug !== undefined ? { slug } : {}),
    ...(args.marks !== undefined ? { marks: args.marks } : {}),
  }
}

/** 跨容器单容器读取失败行（失败容器列出——不吞掉、不拖垮其它容器） */
export interface FailedContainer {
  readonly slug: string
  readonly error: string
}

/** query tool 返回（slug 形态 = 时间线 + 四项硬指标；无 slug 形态 = 跨容器清单 + 失败容器面） */
export interface QueryImplCheckpointsResult {
  readonly checkpoints: readonly CheckpointRow[]
  readonly metrics?: CheckpointMetrics
  readonly failedContainers?: readonly FailedContainer[]
}

/** 输出 schema（作者方言——defineTool 唯一真源；顶层严格，行对象开放） */
const QUERY_OUTPUT_SPEC = withFailureVariantSpec({
  type: 'object',
  additionalProperties: false,
  properties: {
    checkpoints: {
      type: 'array',
      required: true,
      items: { type: 'object', additionalProperties: true },
      description:
        'Checkpoint rows in chronological order (each row carries its container slug on the cross-container form).',
    },
    metrics: {
      type: 'object',
      additionalProperties: true,
      description:
        'Four hard metrics computed from the frames — present only on the single-container form.',
    },
    failedContainers: {
      type: 'array',
      items: { type: 'object', additionalProperties: true },
      description:
        'Containers whose rows failed to read (cross-container form only) — listed without affecting the others.',
    },
  },
} as const)

type QueryCheckpointsValue = InferValue<typeof QUERY_OUTPUT_SPEC>

/** 入参 schema（作者方言——提取常量供 InferArgs 推导执行体入参类型，值与内联字面量逐字相同） */
const QUERY_CHECKPOINTS_PARAMETERS = {
  slug: {
    type: 'string',
    description:
      'Container slug whose checkpoint timeline to read; omit for the cross-container checklist.',
  },
  marks: {
    type: 'array',
    items: { type: 'string', enum: [...CHECKPOINT_MARKS] },
    description: 'Mark filter; empty or omitted = all.',
  },
} as const

type QueryCheckpointsArgs = InferArgs<typeof QUERY_CHECKPOINTS_PARAMETERS>

async function crossContainerCheckpoints(
  deps: ImplCheckpointToolDeps,
  projectKey: string,
  marks: readonly CheckpointMark[] | undefined,
): Promise<{
  checkpoints: CheckpointRow[]
  failedContainers?: FailedContainer[]
}> {
  const cards = await deps.tasks.listTasks({ projectKey })
  const slugs = [...new Set(cards.map((t) => t.slug))]
  const grouped = await Promise.all(
    slugs.map(
      async (
        slug,
      ): Promise<{
        rows: readonly CheckpointRow[]
        failed?: FailedContainer
      }> => {
        try {
          return {
            rows: await deps.checkpoints.listCheckpoints({
              projectKey,
              slug,
              ...(marks !== undefined ? { marks } : {}),
            }),
          }
        } catch (cause) {
          return {
            rows: [],
            failed: {
              slug,
              error: cause instanceof Error ? cause.message : String(cause),
            },
          }
        }
      },
    ),
  )
  const checkpoints = grouped
    .flatMap((g) => g.rows)
    .slice()
    .sort((a, b) =>
      a.createdAt < b.createdAt
        ? -1
        : a.createdAt > b.createdAt
          ? 1
          : a.id < b.id
            ? -1
            : 1,
    )
  const failedContainers = grouped.flatMap((g) =>
    g.failed !== undefined ? [g.failed] : [],
  )
  return {
    checkpoints,
    ...(failedContainers.length > 0 ? { failedContainers } : {}),
  }
}

/** query tool 定义工厂（单容器时间线 + 硬指标 / 跨容器清单——双形态合并单工具） */
export function createQueryImplCheckpointsTool(
  deps: ImplCheckpointToolDeps,
): TaskToolDefinitionFace {
  return defineTool({
    name: QUERY_TOOL,
    description:
      "Query implementation checkpoints (main agent only). With slug: that container's chronological timeline plus the four hard metrics computed from the frames. Without slug: the checkpoint rows across all containers, each row annotated with container slug (no metrics); a container that fails to read is listed without affecting the others.",
    parameters: QUERY_CHECKPOINTS_PARAMETERS,
    output: {
      schema: QUERY_OUTPUT_SPEC,
      render(_args, value) {
        if (isForgeToolFailure(value)) return [...formatFailure(value)]
        const { checkpoints, metrics, failedContainers } = value as {
          checkpoints: CheckpointRowView[]
          metrics?: CheckpointMetricsView
          failedContainers?: FailedContainerView[]
        }
        const withSlug = metrics === undefined
        const lines =
          checkpoints.length === 0
            ? ['(no checkpoints)']
            : checkpoints.map((c) => checkpointLineOf(c, withSlug))
        if (metrics !== undefined) {
          const m: string[] = []
          if (metrics.firstPassRate !== undefined)
            m.push(`firstPassRate=${metrics.firstPassRate.toFixed(3)}`)
          if (metrics.reworkCommitRatio !== undefined)
            m.push(`reworkCommitRatio=${metrics.reworkCommitRatio.toFixed(3)}`)
          m.push(`reviewWaveCount=${String(metrics.reviewWaveCount)}`)
          if (metrics.fixDensity !== undefined)
            m.push(`fixDensity=${metrics.fixDensity.toFixed(3)}`)
          lines.push(`metrics: ${m.join(' / ')}`)
        }
        for (const f of failedContainers ?? []) {
          lines.push(`! read failed: ${f.slug} (${f.error})`)
        }
        return [
          ...textOf(
            [
              `✓ ${String(checkpoints.length)} checkpoint(s)${withSlug ? ' across containers' : ''}`,
              ...lines,
            ].join('\n'),
          ),
        ]
      },
    },
    async execute(
      args: QueryCheckpointsArgs,
      exec: TaskToolExecFace,
    ): Promise<QueryCheckpointsValue> {
      const parsed = parseQueryImplCheckpointsArgs(args)
      const projectKey = deps.resolveProjectKey(exec)
      const marks = parsed.marks
      if (parsed.slug !== undefined) {
        // 单容器形态：时序查 + 标记过滤 + 四项硬指标现算
        const checkpoints = await deps.checkpoints.listCheckpoints({
          projectKey,
          slug: parsed.slug,
          ...(marks !== undefined ? { marks } : {}),
        })
        return {
          checkpoints,
          metrics: computeCheckpointMetrics(checkpoints),
        } as {
          checkpoints: CheckpointRowView[]
          metrics: CheckpointMetricsView
        } as QueryCheckpointsValue
      }
      // 跨容器形态：单容器失败不影响其它容器且列出（helper 单点）
      const cross = await crossContainerCheckpoints(deps, projectKey, marks)
      return {
        checkpoints: cross.checkpoints,
        ...(cross.failedContainers !== undefined
          ? { failedContainers: cross.failedContainers }
          : {}),
      } as {
        checkpoints: CheckpointRowView[]
        failedContainers?: FailedContainerView[]
      } as QueryCheckpointsValue
    },
  }) as TaskToolDefinitionFace
}
