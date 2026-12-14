// notify · 叙述面组装（S4 纯模块——循环驱动器的单一叙述出口；不依赖循环）。
// loop-message-consolidation §2.1 注入面裁剪后职责收敛：notice 铸造径整体退出——循环级/
// 任务级进行事件零消息（仅 forge/progress 事件投影），本面只剩两径——① 结算径（settle 单点
// 唤醒：状态计数 + 下一步动作 + 各任务概要）；② 异常径（blocked-ask-user ⑩ / followup
// 唤醒：最小充分信息集）。另有事件子文件夹落盘委派（incident-log）与 reason 全文机械防线。
// 指引块（task-loop-status-off-system-prompt 2.5）：发送前经 NarratorDeps.guidanceOf 注入
// 读缝取指引全文（读缝 = 2.1 共用渲染入口 + 循环登记与相位的来源；按发送时点现查，不按
// 登记册反查——spec 明令；渲染抛错的兜底与告警由共用入口内单点承担，本面只拼接）。发送序：
// 摘要正文 → 时间行 → 指引块（标题行 + 空行 + 全文）——时间行不再是末行。guidanceOf 缺席
// （窄装配/旧测试）= 退化为现状行为——消息不带指引块（模板尾部的标题行占位随发送拼装摘除）。
import { failSoftNarrationChannel } from './channel.js'
import type { NarrationChannel } from './channel.js'
import { createIncidentStore } from './incident-log.js'
import type { IncidentInput, IncidentStore } from './incident-log.js'
import type { JsonValue } from '../domain/tasks/json-decode.js'
import { localDateTimeLine, summarizeReason } from './skeleton.js'
import { GUIDANCE_BLOCK_HEADER, renderNarrative } from './templates.js'
import type { NarrativePayloadMap } from './templates.js'
import {
  emitForgeDiag,
  type ForgeDiagEmitFace,
  type ForgeDiagPayload,
} from '../faces.js'
import type { ForgeLoopNarrationMeta } from '../forge-loop-source.js'

/** 异常径场景（blocked 发射径的 id 域——样例 ⑩；⑦⑧⑧b⑨ 自愈阻塞已静默化，不经本面） */
export type BlockedScenarioId = 'blocked-ask-user'

/** 指引相位（挂起 / 等待处理——运行中与已停止零指引，不经本面传参） */
export type NarratorGuidancePhase = 'suspended' | 'awaiting'

/**
 * 指引读缝引用（notify 域内最小结构窄面——零 loop import，类型回引会成环；record 形状由
 * 装配侧收窄，装配测试锚住形状；record 面只声明本面自身消费的 source.slug 兜底读）。
 */
export interface NarratorLoopRecordFace {
  readonly source?: { readonly slug?: string }
}

export interface NarratorGuidanceRef {
  readonly record: NarratorLoopRecordFace
  readonly phase: NarratorGuidancePhase
}

/** 阻塞族发射的模板字段（reasonSummary/incidentPath 由本面机械填充——调用方不可越过） */
export type BlockedFields<S extends BlockedScenarioId> = Omit<
  NarrativePayloadMap[S],
  'reasonSummary' | 'incidentPath'
>

/** 阻塞族发射的事件材料（全文落盘、不进叙述）。settlement 载荷 P 由调用方定义——
 *  本面只透传 incident-log 落盘（JSON 出口边界同径），不消费载荷形状。 */
export interface BlockedEmitMeta<P = JsonValue> {
  /** 项目 id（容器目录解析缝载体——透传 incident-log 反向解析，1.11 装配接线收口） */
  readonly projectId?: string
  /** 事件子文件夹任务键（localId 口径——如「3.1」） */
  readonly taskKey: string
  /** 阻塞原因全文（只进 error.log 与裁决问询） */
  readonly reason: string
  /** 结算载荷（settlement.json 原样落盘；缺席不写该件） */
  readonly settlement?: P
}

/** 叙述面依赖（channel 必配；incidents 缺席 = 落盘降级——详情行省略；guidanceOf 缺席 = 消息不带指引块） */
export interface NarratorDeps {
  readonly channel: NarrationChannel
  readonly incidents?: IncidentStore
  /** 指引读缝（装配侧绑共用渲染入口 renderLoopGuidance——渲染抛错兜底与 warn 告警入口内单点） */
  readonly guidanceOf?: (
    record: NarratorLoopRecordFace,
    phase: NarratorGuidancePhase,
  ) => string
  /** 诊断发射缝（2.7——指引读缝自身抛错时发 loop-injection-fallback 同族 warn 告警；缺席 = 静默兜底） */
  readonly diag?: ForgeDiagEmitFace
}

/** 叙述面（循环驱动器消费的单出口） */
export interface Narrator {
  /** 终局事件（异常径 followup 通道——完整消息 + 唤醒）；fail-soft。
   * loop = 循环叙述上下文（faces 铸发 source.kind='forge-loop' 的结构化字段）；
   * headline = 预构建折叠摘要（缺席 = 折叠位回退整段 120 字截断——bug a058eaee）；
   * guidance = 指引读缝引用（缺席 = 不带指引块——用户停止径与窄装配径） */
  followup(
    sessionId: string,
    text: string,
    loop?: ForgeLoopNarrationMeta,
    headline?: string,
    guidance?: NarratorGuidanceRef,
  ): Promise<void>
  /**
   * 结算投递（3b④ settlement 形态——dispatch-loop-hardening 1.11）：循环终局（settled/
   * halted/timeout/stopped）经 settlement 通道投递——持久 user message（source
   * {kind:'dispatch-loop-settled'}）+ 空闲→followup/运行中→steer/失活→必达告警三径由
   * 装配通道兑现；通道缺席回退 followup（向后兼容）。fail-soft 同纪律。
   * guidance = 指引读缝引用（挂起/等待处理结算径传，用户停止径不传）。
   */
  settle(
    sessionId: string,
    text: string,
    guidance?: NarratorGuidanceRef,
  ): Promise<void>
  /** 异常径发射（⑩ blocked-ask-user——循环无法自行处理的阻塞，唤醒主 agent 分析；裁决仍
   * 走问询 UI）：reason 全文落盘 → 摘要 + 子文件夹路径进叙述；
   * guidance = 指引读缝引用（挂起相位切换径传） */
  blocked<S extends BlockedScenarioId, P = JsonValue>(
    sessionId: string,
    scenario: S,
    fields: BlockedFields<S>,
    meta: BlockedEmitMeta<P>,
    guidance?: NarratorGuidanceRef,
  ): Promise<void>
  /** 事件子文件夹落盘委派（仓缺席/失败 = undefined——叙述面照发） */
  recordIncident<P>(input: IncidentInput<P>): string | undefined
}

/** 建叙述面（装配单例——与循环同生命周期；零上游依赖，通道由装配方适配注入） */
export function createNarrator(deps: NarratorDeps): Narrator {
  const safe = failSoftNarrationChannel(deps.channel, deps.diag)
  const incidents: IncidentStore =
    deps.incidents ??
    createIncidentStore({ resolveContainerDir: () => undefined })
  const headerSuffix = `\n${GUIDANCE_BLOCK_HEADER}`
  /** 相位 → 兜底段标题状态词（与 renderLoopGuidance 兜底输出同款措辞——挂起/等待处理二值） */
  const FALLBACK_STATE_WORD: Readonly<Record<NarratorGuidancePhase, string>> = {
    suspended: '挂起',
    awaiting: '待你裁决',
  }
  /** 指引读缝单点取文（2.7——读缝抛错不丢指引块也不丢通知：兜底段 = 标题行（容器名）+
   *  不可用提示；同拍发 loop-injection-fallback 同族 warn 告警，payload 带容器名与相位） */
  function guidanceTextOf(guidance: NarratorGuidanceRef): string {
    try {
      return deps.guidanceOf!(guidance.record, guidance.phase)
    } catch (error) {
      const errorText = error instanceof Error ? error.message : String(error)
      const slug = guidance.record.source?.slug ?? ''
      const payload: ForgeDiagPayload = {
        level: 'warn',
        event: 'loop-injection-fallback',
        message: `[forge:task-loop] 通知指引读缝抛错，走兜底段（loop-injection-fallback）：容器=${slug} 相位=${guidance.phase} 错误=${errorText}`,
        slug,
        phase: guidance.phase,
      }
      emitForgeDiag(deps.diag, payload)
      return `【任务循环·${FALLBACK_STATE_WORD[guidance.phase]}】${slug}\n状态详情不可用，用 query_task 查询`
    }
  }
  /** 发送拼装单点（2.5）：模板尾部标题行占位摘除 → 时间行 → 指引块（标题行 + 空行 + 全文）。
   *  guidanceOf 缺席 = 现状行为（时间行收尾，不带指引块）。 */
  function assemble(text: string, guidance?: NarratorGuidanceRef): string {
    const summary = text.endsWith(headerSuffix)
      ? text.slice(0, text.length - headerSuffix.length)
      : text
    const body = `${summary}\n${localDateTimeLine()}`
    if (guidance === undefined || deps.guidanceOf === undefined) return body
    return `${body}\n\n${GUIDANCE_BLOCK_HEADER}\n\n${guidanceTextOf(guidance)}`
  }
  return {
    followup(
      sessionId: string,
      text: string,
      loop?: ForgeLoopNarrationMeta,
      headline?: string,
      guidance?: NarratorGuidanceRef,
    ): Promise<void> {
      // 唤醒径 = send(nextStep, true) 即时唤醒主 agent（异常径场景族——调用方为表内场景才走本面）。
      // headline = 预构建折叠摘要（bug a058eaee——组卡条目只渲染 source.summary，缺席回退整段 120 字截断）。
      return safe.send(sessionId, assemble(text, guidance), {
        form: 'followup',
        wakeup: true,
        ...(loop !== undefined ? { loop } : {}),
        ...(headline !== undefined && headline !== '' ? { headline } : {}),
      })
    },
    settle(
      sessionId: string,
      text: string,
      guidance?: NarratorGuidanceRef,
    ): Promise<void> {
      // 结算单点唤醒（loop-event-delivery §结算径）：真终局一次 send(nextStep, true)——
      // 结算消息与 next-step 积压在唤醒后的 claim 整批消费；不再运行中 steer 插队。
      return safe.send(sessionId, assemble(text, guidance), {
        form: 'settle',
        wakeup: true,
      })
    },
    async blocked<S extends BlockedScenarioId, P = JsonValue>(
      sessionId: string,
      scenario: S,
      fields: BlockedFields<S>,
      meta: BlockedEmitMeta<P>,
      guidance?: NarratorGuidanceRef,
    ): Promise<void> {
      const reasonSummary = summarizeReason(meta.reason)
      const incidentPath = incidents.record({
        projectId: meta.projectId,
        sourceSlug: fields.sourceSlug,
        taskKey: meta.taskKey,
        eventType: 'blocked',
        error: meta.reason,
        ...(meta.settlement !== undefined
          ? { settlement: meta.settlement }
          : {}),
      })
      // fields 已被 Omit 剔除两摘要键——此处重组回模板载荷（id↔载荷关联由泛型保持）
      const payload = {
        ...fields,
        reasonSummary,
        ...(incidentPath !== undefined ? { incidentPath } : {}),
      } as NarrativePayloadMap[S]
      const text = renderNarrative(scenario, payload)
      // 异常径恒唤醒（wakeup=true——需人工介入的阻塞径，裁决经问询 UI 回流）
      await safe.send(sessionId, assemble(text, guidance), {
        form: 'followup',
        wakeup: true,
        loop: { task: meta.taskKey, state: scenario },
      })
    },
    recordIncident<P>(input: IncidentInput<P>): string | undefined {
      return incidents.record(input)
    },
  }
}
