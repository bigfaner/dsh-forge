// loop · 运行时登记表（plugin-forge src/loop/registry.ts 直迁——proposal plugin-task-loop
// 任务 1.11 dispatchTask/stopTaskLoop 工具壳段；容器语义 slug 化：LoopSourceRef = { slug }，
// bySource(source{kind,slug}) → bySlug(slug)，key 面去 kind）。进程内不持久化、重启即空 =
// 启动对账（reconcileInterrupted，随循环驱动器迁移落位）的判据；终态注销分两径——用户停止
// 即登记表删除；三终态（全部完成/等待超时/连续派发失败）转等待处理册保留（见
// LoopAwaitingRegistry——新实例 = guard 计数复位）。LoopInstanceId：启动时
// crypto.randomUUID() 生成（每次启动 = 新实例）。
import type { TaskRef } from '../domain/tasks/types.js'
// 类型单向依赖（type-only——运行期零 import，不成环）：挂起载荷承载升级事件全文
import type { LoopEscalation } from './driver-face.js'
// 类型单向依赖（type-only）：写回登记的池计数与六项阻塞信息词表 = 注入渲染面的消费形状
// （1.4——driver 写回登记，渲染面纯消费同一词表，零翻译层）
import type { BlockedTaskExtras, LoopProgressCounts } from './injection.js'

/** 循环实例 id（UUID——登记表键 + guard 粘性载体 + stop/替换定位） */
export type LoopInstanceId = string

/** 挂起载荷（升级点挂起的投影事实：升级事件全文 + 挂起时刻；处置回流清除） */
export interface SuspendedPayload {
  /** 升级载荷全文（kind/reason/history/taskKey——P3 渲染与裁决文档同源） */
  readonly escalation: LoopEscalation
  /** 挂起时刻（毫秒——叙述用） */
  readonly since: number
}

/** 任务源（slug 化终态——容器 = slug 本身，source_kind 判别词退役） */
export interface LoopSourceRef {
  readonly slug: string
}

/** in-flight 行（v1 恒 ≤1——集合建模留并行缝：字段面为未来多行集合的行形状） */
export interface LoopInFlight {
  /** 任务自然键（agent 面） */
  readonly taskRef: TaskRef
  /** 呈现键 'slug/localId'（叙述/日志口径） */
  readonly taskKey: string
  /** uuid 代理主键（停止时 in-flight 真化 interrupted 的锚） */
  readonly taskId: string
  /** 任务名（叙述任务行） */
  readonly title: string
  /** worker 子会话 id（对账锚；spawn 完成即回填——claim 与 spawn 之间的窗口为 undefined） */
  workerSessionId?: string
}

/** 活循环行（登记表值——字段完整面：任务源/主会话/in-flight/worker 子会话） */
export interface LoopRecord {
  readonly id: LoopInstanceId
  readonly source: LoopSourceRef
  /** 主会话（发起会话——叙述目的地 + claim/links 身份锚 + stop 作用域键） */
  readonly ownerSessionId: string
  readonly projectId: string
  /**
   * 发起循环的检出路径（cwd 钉定归属——start 时点 owner 会话 cwd）；worker 会话 cwd 机械
   * 钉定源 + 结算提交落点核验的容器检出锚。缺席 = 未携带（spawn/结算零核销）。
   */
  readonly worktree?: string
  /**
   * 本项目文档根绝对路径（纯文档跨分支特例的归属判据锚）。缺席 = 特例回落 '.forge/docs/'
   * 前缀判据（fail-soft）。
   */
  readonly docsRoot?: string
  /**
   * 任务循环运行时目录绝对路径（task_loop.runtime_dir 同径——{containerDirOf(projectId)}/{slug}）。
   * 两个写点：循环启动（driver start）与重启重建（default-assembly buildRebuiltRecord）；
   * S4 渲染面只读登记、不查库（用户裁决 2026-11-30：注入尽量用真实值）。缺席 = 旧登记
   * 兼容，「无阻塞项后」行回落到不带路径的措辞。
   */
  readonly runtimeDir?: string
  inFlight?: LoopInFlight
  /**
   * forge/loop-started 已发标记（plugin-interaction-contract M1——每循环实例至多发一次，
   * 内存态记在本实例上：重启即空（新实例重发，spec 侧幂等吸收）；挂起续接 resume 仍在
   * 同一实例内，已发过不再发）
   */
  loopStartedEmitted?: boolean
  /** 在场即挂起态（suspendForVerdict 写入、处置回流清除） */
  suspended?: SuspendedPayload
  /** 接管会话集（挂起循环的其它会话触达资格；registry.remove 随登记整体蒸发） */
  readonly takeoverSessions: Set<string>
  /**
   * 池计数投影（1.4——每次结算后任务池计数写回：已完成/待处理/已阻塞；渲染注入只读
   * 登记记录，不查库。机制侧未写回时渲染面按零值投影，纯投影零影子状态）
   */
  progress?: LoopProgressCounts
  /**
   * 已阻塞任务的六项阻塞信息（1.4——任务以 blocked 结算时写回：原因/提交哈希/续跑说明/
   * 修复链/同缝复发/归类与事故目录；按任务键去重，同任务再阻塞覆写旧信息；缺席项键省略
   * = 渲染面缺席行省略同语义）
   */
  blockedInfo?: readonly LoopBlockedTaskInfo[]
  /**
   * 飞轮指标投影（1.5——循环全部完成时写回：指标 + 阈值与越阈判定 + 已用修复轮次，与
   * 计数同一登记机制；渲染注入只读登记记录。检查点域缺席/读故障 = 不写（缺席行省略同
   * 语义，fail-soft 收口零受阻）
   */
  flywheel?: LoopFlywheelRecord
  /**
   * 重启重建投影（end-of-loop-instruction 1.8——重建径写入，运行径零写）：
   * · lastLoopState = 容器 dispatch.jsonl 最后一条 loop-state 快照——suspend 重建时
   *   scenario 沿用原值（渲染与后续消费面的场景词单源；认领径的沿用上一条记忆仍归
   *   driver 的实例域 WeakMap，重建登记无该记忆 = 回落确认清除词，两径互不替代）；
   * · ts = 该事件时点（多容器重建按事件时间先后排序）；
   * · leftoverSuspended = 容器内循环来源的已挂起任务键集（'slug/localId'）——循环级
   *   「遗留」行数据源，不论最后一条 verb 为哪个，非空即列；循环再启动时按登记
   *   生命周期恢复为待处理。
   */
  rebuild?: LoopRebuildProjection
}

/** loop-state 快照（登记侧词表单份——driver 的 LoopStateSnapshot 同形，registry 不 import driver 防成环；
 *  词表开放 string 同 lib LoopStatePayload——重建读面直取事件原文，场景词映射归渲染面收窄） */
export interface LoopRebuildStateSnapshot {
  /** 重建径只收等待处理族（startup/stop 不重建——类型面即文档） */
  readonly verb: 'suspend' | 'finish-all' | 'timeout' | 'halt'
  readonly scenario: string
  readonly status: string
}

/** 重启重建投影行（LoopRecord.rebuild 的形状——重建径单写点） */
export interface LoopRebuildProjection {
  readonly lastLoopState: LoopRebuildStateSnapshot
  /** loop-state 事件时点（毫秒——多登记排序锚） */
  readonly ts: number
  /** 循环来源的已挂起任务键集（空集 = 键缺席语义，渲染面零「遗留」行） */
  readonly leftoverSuspended?: readonly string[]
}

/**
 * 飞轮指标登记行（1.5——循环全部完成时写回登记：四指标数值口径 = driver
 * flywheelMetricsOf（loop/driver.ts 纯函数单点）；阈值与越阈判定取 settings
 * flywheel.reviewWaveThreshold，与 reviewAutoFixRounds 无关；已用修复轮次按
 * spec「修复轮次与配置」口径——review-wave-N 行数、created_at 不早于 first-pass-complete，
 * 标记缺席 = 0。渲染面（S4 注入「飞轮」「修复轮次」行）纯消费本行；轮次上限不在此存，
 * 由注入面渲染时点现读 settings reviewAutoFixRounds（当前值语义）。
 */
export interface LoopFlywheelRecord {
  /** 一次通过率 = first-pass 时任务数 / merged（缺席 = 当前帧）时任务数 */
  readonly passRate: number
  /** 返工增量比 = first-pass 后 commit 增量 / 全量 commit（无 merged 帧 = 0） */
  readonly reworkRatio: number
  /** 修正波次 = review-wave-N 标记行数（全史行数——指标口径） */
  readonly waveCount: number
  /** fix 密度 = fix 任务数 / 任务总数（当前帧） */
  readonly fixDensity: number
  /** 越阈判定阈值（settings flywheel.reviewWaveThreshold，缺席默认 6） */
  readonly threshold: number
  /** 越阈判定：修正波次 ≥ 阈值 */
  readonly overThreshold: boolean
  /** 已用修复轮次（review-wave-N 行数，created_at 不早于 first-pass-complete；标记缺席 = 0） */
  readonly usedRounds: number
}

/** 已阻塞任务登记行（任务身份 + 专家 + 六项阻塞信息——driver blocked 结算写回，渲染面纯消费） */
export interface LoopBlockedTaskInfo extends BlockedTaskExtras {
  /** 任务自然键 'slug/localId' */
  readonly taskKey: string
  /** 任务名（S2/S3 任务级组标题） */
  readonly title: string
  /** 专家键（缺席 = 旧任务无专家——渲染面省略专家括注） */
  readonly expert?: string
}

/** 登记表面（进程内唯一——装配单例持有；驱动器经 deps 注入共享） */
export interface LoopRegistry {
  register(record: LoopRecord): void
  get(id: LoopInstanceId): LoopRecord | undefined
  /** 终态注销（幂等——不存在零效应） */
  remove(id: LoopInstanceId): void
  /** 同源占用读数（start 门控：同一任务源进程内至多一个活循环） */
  bySlug(slug: string): LoopRecord | undefined
  /** 全量活循环读数（多会话并行——指令层候选过滤/同源占用判定的观察径） */
  all(): readonly LoopRecord[]
  /** stop 作用域读数（ownerSessionId = 敲指令会话——仅停本会话循环） */
  byOwner(ownerSessionId: string): LoopRecord | undefined
  /**
   * 会话触达标记（forge:task-loop 段会话级门——用户裁决 2026-12-08）：会话发起过循环即粘性
   * 记入，循环终态注销后不清除（段文本不随循环起停回摆）。进程内不持久化，重启即空。
   */
  engage(sessionId: string): void
  /**
   * 会话是否触达过循环：粘性标记，或该会话是活循环/等待处理登记的 owner 或接管会话成员
   * （重启重建径写入的登记无粘性标记，经登记读数覆盖）。空 id 恒 false。
   */
  isEngaged(sessionId: string): boolean
}

/** 等待处理的登记册扩展面（接口隔离——活循环门控消费 LoopRegistry 窄面零感知；
 *  等待处理登记单独存放：不参与同容器独占与会话单活门控，按容器/按会话查活循环不返回它。
 *  终态三径（全部完成/等待超时/连续派发失败）经 awaitHandling 转册保留；重开循环
 *  （removeAwaitingHandling）与 stop_task_loop 确认清除（remove）时移除。进程内不持久化，
 *  重启后由循环状态持久化的重建径恢复（重建归装配任务）。 */
export interface LoopAwaitingRegistry extends LoopRegistry {
  /** 活循环终态转等待处理（登记从活循环册移入等待处理册） */
  awaitHandling(record: LoopRecord): void
  /** 等待处理登记按容器读数（渲染/确认清除定位） */
  awaitingBySlug(slug: string): LoopRecord | undefined
  /** 等待处理登记全量读数（逐条渲染/诊断） */
  awaitingAll(): readonly LoopRecord[]
  /** 重开循环：清除该容器的等待处理登记（先清册，再注册新循环） */
  removeAwaitingHandling(slug: string): void
}

/** 建登记表（纯内存 Map 双册——活循环册 + 等待处理册；重启即空，无持久化径） */
export function createLoopRegistry(): LoopAwaitingRegistry {
  const loops = new Map<LoopInstanceId, LoopRecord>()
  const awaiting = new Map<LoopInstanceId, LoopRecord>()
  const engaged = new Set<string>()
  const owns = (sessionId: string): boolean => {
    for (const book of [loops, awaiting]) {
      for (const record of book.values()) {
        if (
          record.ownerSessionId === sessionId ||
          record.takeoverSessions.has(sessionId)
        )
          return true
      }
    }
    return false
  }
  return {
    register(record): void {
      loops.set(record.id, record)
    },
    get(id): LoopRecord | undefined {
      return loops.get(id)
    },
    remove(id): void {
      loops.delete(id)
      awaiting.delete(id) // 确认清除径（stop_task_loop 指向等待处理登记）——幂等双册注销
    },
    bySlug(slug): LoopRecord | undefined {
      for (const record of loops.values()) {
        if (record.source.slug === slug) return record
      }
      return undefined
    },
    all(): readonly LoopRecord[] {
      return [...loops.values()]
    },
    byOwner(ownerSessionId): LoopRecord | undefined {
      for (const record of loops.values()) {
        if (record.ownerSessionId === ownerSessionId) return record
      }
      return undefined
    },
    engage(sessionId): void {
      if (sessionId !== '') engaged.add(sessionId)
    },
    isEngaged(sessionId): boolean {
      return sessionId !== '' && (engaged.has(sessionId) || owns(sessionId))
    },
    awaitHandling(record): void {
      loops.delete(record.id)
      awaiting.set(record.id, record)
    },
    awaitingBySlug(slug): LoopRecord | undefined {
      for (const record of awaiting.values()) {
        if (record.source.slug === slug) return record
      }
      return undefined
    },
    awaitingAll(): readonly LoopRecord[] {
      return [...awaiting.values()]
    },
    removeAwaitingHandling(slug): void {
      for (const [id, record] of awaiting) {
        if (record.source.slug === slug) awaiting.delete(id)
      }
    },
  }
}
