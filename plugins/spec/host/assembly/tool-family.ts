// host/assembly · tool-family.ts —— 单装工具族装配（plugin-spec 1.4 → 1.8）：
// 22 动词 tool 定义组装 + AC 投影现查缝绑定 + 1.8 工具组合根接线。定位 = 装配缝合零域
// 逻辑：M3 六动词消费 forgeSpecs 服务（域逻辑单一事实源）；1.8 十六动词消费 tool-service
// 组合根（cwd 派生 + 寻径单源——roadmapSlug + milestoneId / specSlug + goalSeq）；投影缝
// 经 forge/task-settlements-query serial 事件现发取数（M1 事件化——无应答 = undefined →
// no-task-data 降级，每次调用期现发零缓存，AGENTS 1.6）。
import { needsDesignStage } from '@dsh-forge/lib-api/delivery-tiers'
import {
  queryForgeTaskSettlements,
  type PluginEventEmit,
  type TaskSettlementsQueryInput,
} from '@dsh-forge/lib-api/plugin-events'
import type { DiagLevel } from '@dsh-forge/lib-diag'
import type { PendingSpecIntents, SpecIntentDeps } from '../collab/pending.js'
import type { ForgeSpecState } from '../collab/projection.js'
import type { SpecAskFace } from '../faces.js'
import type { SpecAssembly } from './default-assembly.js'
import type { AcSettlementsFace } from '../tools/projection.js'
import { createForgeToolServices } from '../domain/specs/tool-service.js'
import { createSpecTools, type SpecToolDeps } from '../tools/index.js'
import type { SpecToolDefinition } from '../tools/faces.js'

/** transition_spec 协作缝供给（协作状态单源两半 + 提问通道现查缝——装配入参透传） */
export interface TransitionCollabSeams {
  readonly pending: PendingSpecIntents
  readonly loggedOf: (session: object) => ForgeSpecState
  readonly askOf: () => SpecAskFace | undefined
  /**
   * 挂起/立即写入时点单源（bug fe72ceb9——transition_spec / finalize_goal /
   * review_goal 流转成功后的自动锚定共用；缺席 = 三工具均不做自动锚定）。
   */
  readonly intent?: SpecIntentDeps
}

/** 装配入参（域服务装配产物 + 插件 ctx 结构化消费面 + 诊断线 + transition_spec 协作缝） */
export interface ToolFamilyAssemblyInput {
  readonly services: SpecAssembly
  readonly ctx: unknown
  readonly diag: (line: string, level?: DiagLevel) => void
  /** transition_spec 协作缝（缺席 = 未接线——工具面非协作态直通） */
  readonly collabSeams?: TransitionCollabSeams
}

/**
 * AC 投影取数缝绑定（plugin-interaction-contract M1 事件化）：forge/task-settlements-query
 * serial 发射闭包（每次 matchAcSettlements 调用期现发零缓存，AGENTS 1.6——检测永不缓存）。
 * 缝恒返回 face（缺席降级由 queryForgeTaskSettlements 内部承担——无应答 = undefined 聚合 →
 * no-task-data，design §3.4）；ctx.serial 缺席（非 cordis 宿主）= 同口径 undefined 降级。
 */
export function acSettlementsFaceOf(ctx: unknown): () => AcSettlementsFace {
  return () => {
    const emit: PluginEventEmit = (event, payload) => {
      const serial = (ctx as { serial?: unknown }).serial
      if (typeof serial !== 'function') return undefined
      return (serial as (e: string, p: unknown) => unknown).call(
        ctx,
        event,
        payload,
      )
    }
    return {
      matchAcSettlements: (projectKey, criteria, containerSlugs) => {
        const input: TaskSettlementsQueryInput = {
          projectKey,
          criteria,
          ...(containerSlugs !== undefined ? { containerSlugs } : {}),
        }
        return queryForgeTaskSettlements(emit, input)
      },
    }
  }
}

/**
 * 单装工具族装配：22 动词 tool 定义（tools.md 总表逐行——M3 六 + roadmap 5 + milestone 6
 * + acceptSpec/finalizeGoal + 复核 2 + spec_stats）。
 * projectKey 路由 = exec 会话 cwd → lib-path projectKeyOf 派生（tool 面 cwd 缺席 =
 * ERR_PROJECT_KEY_DERIVATION typed 拒绝自解释）。
 */
export function assembleSpecToolFamily(input: ToolFamilyAssemblyInput): {
  readonly tools: readonly SpecToolDefinition[]
} {
  const verbs = createForgeToolServices({
    db: input.services.db.db,
    repos: input.services.db.repos,
    specs: input.services.specs,
    acSettlementsOf: acSettlementsFaceOf(input.ctx),
    // 诊断缝：payload 形态 → 行形态（diagConsoleLine 同构——[event] message 按级分流）
    onDiag: (payload) =>
      input.diag(`[${payload.event}] ${payload.message}`, payload.level),
  })
  const verbDeps: SpecToolDeps = {
    specs: input.services.specs,
    verbs,
    acSettlementsOf: acSettlementsFaceOf(input.ctx),
    onDiag: (payload) =>
      input.diag(`[${payload.event}] ${payload.message}`, payload.level),
    // transition_spec 协作缝：单源两半原样透传 + spec 标题/tier 现查桥（阶段问题题干占位
    // 与推荐项文案——services.specs 单源，抛错 = undefined 回退不阻载）
    ...(input.collabSeams !== undefined
      ? {
          transitionCollab: {
            ...input.collabSeams,
            specInfoOf: (i: { cwd: string; slug: string }) => {
              try {
                const row = input.services.specs.getSpec(i)?.spec
                return row === undefined
                  ? undefined
                  : {
                      title: row.title,
                      tierNeedsDesignStage: needsDesignStage(row.tiers),
                    }
              } catch {
                return undefined
              }
            },
          },
        }
      : {}),
    // Goal 族流转工具（finalize_goal / review_goal）流转成功后的自动锚定缝：
    // intent 单源复用协作缝的同一构建（缺席 = 不锚定降级）；诊断线复用装配 diag。
    ...(input.collabSeams?.intent !== undefined
      ? {
          goalAnchor: {
            intent: input.collabSeams.intent,
            diag: (line: string, level?: DiagLevel) => input.diag(line, level),
          },
        }
      : {}),
  }
  const tools = createSpecTools(verbDeps)
  const list = [
    tools.createSpec,
    tools.updateSpec,
    tools.replaceSpecGoals,
    tools.transitionSpec,
    tools.querySpec,
    tools.listSpecs,
    tools.createRoadmap,
    tools.updateRoadmap,
    tools.transitionRoadmap,
    tools.queryRoadmap,
    tools.listRoadmaps,
    tools.createMilestone,
    tools.updateMilestone,
    tools.moveMilestone,
    tools.transitionMilestone,
    tools.queryMilestone,
    tools.listMilestones,
    tools.acceptSpec,
    tools.finalizeGoal,
    tools.reviewGoal,
    tools.reviewObjective,
    tools.specStats,
  ]
  input.diag(
    `[spec] 单装工具族装配完成：${String(list.length)} 员（M3 六 + roadmap 5 + milestone 6 + accept/finalize + review 2 + stats）`,
    'info',
  )
  return { tools: list }
}
