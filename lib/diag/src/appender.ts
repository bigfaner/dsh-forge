// 诊断落盘器（bug 2ba0579c——`diag/log` 事件域的订阅者归 forge bundle 自带）：
// emit 侧只知 ctx.emit(DIAG_EVENT, payload)，不依赖任何订阅方；原订阅者在自建宿主层
// 退役时（host-and-packages-retirement）被整目录删除且无替代，而官方 dsh 各代际均无
// diag/log 消费者——此后 forge 全部诊断在任何宿主上都是死信。cordis emit 同步分发且
// 返回 void，emit 侧拿不到订阅者数量，故由 forge bundle 装配期恒挂本落盘器、写自有
// 日志目录，不依赖宿主。
// 性能与留存约束（承袭原宿主 appender 定版）：
//   ① 业务路径 fire-and-forget——写失败只计内存计数，永不反压业务；
//   ② 待写队列有上界，超界丢弃并计数；
//   ③ 订阅回调整体不抛（cordis emit 同步把监听器异常落回业务 emit 点）；
//   ④ UTC 日界滚动 diag-YYYYMMDD.jsonl、保留 N 天、单文件超阈值截断；Windows 句柄占用
//      致截断/清理失败 → 跳过本轮、下一轮重试。
// 级别门缺省 warn：落盘器是为「告警可见」而设，info 级成功里程碑量大，按需下调。
import { appendFileSync } from 'node:fs'
import {
  appendFile,
  mkdir,
  readdir,
  stat,
  truncate,
  unlink,
} from 'node:fs/promises'
import { join } from 'node:path'
import { DIAG_EVENT, type DiagEventPayload, type DiagLevel } from './diag.js'

/** JSONL 行（固定字段恒在、可选字段缺席省略） */
export interface DiagLine {
  /** ISO 8601（UTC——跨时区/跨机器对齐） */
  timestamp: string
  level: DiagLevel
  process: DiagEventPayload['process']
  event: string
  message: string
  projectId?: string
  sessionId?: string
  cwd?: string
  stack?: string
  /** 被折叠掉的重复行数（发射侧携带时落盘；未折叠缺席） */
  repeat?: number
}

/** 运行计数（内存态观测面，零磁盘税） */
export interface AppenderCounters {
  /** 磁盘写失败次数 */
  writeFailures: number
  /** 待写队列超上界而丢弃的行数 */
  queueDropped: number
  /** 句柄占用致截断/清理跳过的轮次 */
  maintenanceSkipped: number
  /** 载荷劣形（级别/事件名/消息非法定）被丢弃的行数 */
  malformedDropped: number
}

/** 文件系统驱动缝（测试注入；缺省 node:fs） */
export interface AppenderDriver {
  /** 确保日志目录在场（幂等） */
  ensureDir(dir: string): Promise<void>
  append(file: string, data: string): Promise<void>
  appendSync(file: string, data: string): void
  sizeOf(file: string): Promise<number | undefined>
  list(dir: string): Promise<readonly string[]>
  truncate(file: string): Promise<void>
  remove(file: string): Promise<void>
}

const nodeDriver: AppenderDriver = {
  ensureDir: async (dir) => {
    await mkdir(dir, { recursive: true })
  },
  append: (file, data) => appendFile(file, data, 'utf8'),
  appendSync: (file, data) => appendFileSync(file, data, 'utf8'),
  sizeOf: async (file) => (await stat(file).catch(() => undefined))?.size,
  list: async (dir) => readdir(dir).catch(() => []),
  truncate: (file) => truncate(file, 0),
  remove: (file) => unlink(file),
}

export interface AppenderOptions {
  /** 日志目录（diag-YYYYMMDD.jsonl 落点；缺席时由驱动创建） */
  dir: string
  /** 落盘最低级别（缺省 'warn'——info/debug 默认不落盘） */
  minLevel?: DiagLevel
  /** 单文件截断阈值（字节，缺省 50MB） */
  maxFileBytes?: number
  /** 保留天数（缺省 7：今天 + 前 6 天） */
  retentionDays?: number
  /** 待写队列上界（缺省 1000 行） */
  maxQueue?: number
  /** 文件系统驱动（缺省 node:fs） */
  driver?: AppenderDriver
  /** 时钟（测试可控，缺省系统时钟） */
  now?: () => Date
}

const LEVEL_RANK: Record<DiagLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
}

const LEVELS: ReadonlySet<string> = new Set(['debug', 'info', 'warn', 'error'])

/** 单行字节上限保护（畸形超长行裁 message 保字段全集，不整行丢弃） */
const MAX_LINE_BYTES = 8 * 1024 * 1024

/** UTC 日界文件名（与行 timestamp 同口径） */
export function logFileNameFor(date: Date): string {
  const p = (n: number): string => String(n).padStart(2, '0')
  return `diag-${date.getUTCFullYear()}${p(date.getUTCMonth() + 1)}${p(date.getUTCDate())}.jsonl`
}

/** 文件名 → UTC 日序（留存清理判据；非 diag-*.jsonl 形态返回 undefined 不清理） */
function dayNumberFromFileName(name: string): number | undefined {
  const m = /^diag-(\d{4})(\d{2})(\d{2})\.jsonl$/.exec(name)
  if (m === null) return undefined
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
}

/** 载荷形状守卫：级别、事件名、消息三必填位合法才算诊断行 */
export function isDiagEventPayload(value: unknown): value is DiagEventPayload {
  if (typeof value !== 'object' || value === null) return false
  const raw = value as Record<string, unknown>
  return (
    typeof raw['level'] === 'string' &&
    LEVELS.has(raw['level']) &&
    typeof raw['event'] === 'string' &&
    typeof raw['message'] === 'string'
  )
}

interface QueuedLine {
  line: DiagLine
  serialized: string
}

/**
 * JSONL 落盘器。经 {@link attachDiagAppender} 挂为 `diag/log` 订阅者后，
 * `ctx.emit(DIAG_EVENT, payload)` 即落盘。
 */
export class DiagAppender {
  readonly #dir: string
  #minLevel: DiagLevel
  readonly #maxFileBytes: number
  readonly #retentionDays: number
  readonly #maxQueue: number
  readonly #driver: AppenderDriver
  readonly #now: () => Date
  readonly #queue: QueuedLine[] = []
  readonly #counters: AppenderCounters = {
    writeFailures: 0,
    queueDropped: 0,
    maintenanceSkipped: 0,
    malformedDropped: 0,
  }
  #drainChain: Promise<void> = Promise.resolve()
  #dirReady: Promise<void> | undefined
  #maintenanceDay: number | undefined
  #skipMaintenance = false

  constructor(options: AppenderOptions) {
    this.#dir = options.dir
    this.#minLevel = options.minLevel ?? 'warn'
    this.#maxFileBytes = options.maxFileBytes ?? 50 * 1024 * 1024
    this.#retentionDays = options.retentionDays ?? 7
    this.#maxQueue = options.maxQueue ?? 1000
    this.#driver = options.driver ?? nodeDriver
    this.#now = options.now ?? (() => new Date())
  }

  get counters(): Readonly<AppenderCounters> {
    return this.#counters
  }

  get pendingCount(): number {
    return this.#queue.length
  }

  /** 运行期级别开关（诊断时下调到 info/debug 以回放里程碑） */
  setMinLevel(level: DiagLevel): void {
    this.#minLevel = level
  }

  /** 排空等待面（测试与卸载前消费——业务路径零消费） */
  idle(): Promise<void> {
    return this.#drainChain
  }

  /** 目录预热（装配期调用——首条诊断与同步排空前目录通常已就绪；失败不抛，写路径会重试） */
  warmDir(): void {
    void this.#ensureDir().catch(() => undefined)
  }

  /**
   * 订阅回调（cordis emit 同步分发）：同步完成守卫、序列化与入队，磁盘写
   * fire-and-forget。整体不抛——监听器异常会被 cordis 落回业务 emit 点。
   */
  handleEvent(payload: unknown): void {
    try {
      if (!isDiagEventPayload(payload)) {
        this.#counters.malformedDropped += 1
        return
      }
      if (LEVEL_RANK[payload.level] < LEVEL_RANK[this.#minLevel]) return
      this.#enqueue(this.buildLine(payload))
    } catch {
      this.#counters.queueDropped += 1
    }
  }

  buildLine(payload: DiagEventPayload): DiagLine {
    const line: DiagLine = {
      timestamp: this.#now().toISOString(),
      level: payload.level,
      process: payload.process,
      event: payload.event,
      message: payload.message,
    }
    if (payload.projectId !== undefined) line.projectId = payload.projectId
    if (payload.sessionId !== undefined) line.sessionId = payload.sessionId
    if (payload.cwd !== undefined) line.cwd = payload.cwd
    if (payload.stack !== undefined) line.stack = payload.stack
    if (payload.repeat !== undefined) line.repeat = payload.repeat
    return line
  }

  #enqueue(line: DiagLine): void {
    let serialized = JSON.stringify(line)
    if (serialized.length > MAX_LINE_BYTES) {
      line.message = `${line.message.slice(0, 1024)}…[truncated]`
      serialized = JSON.stringify(line)
    }
    if (this.#queue.length >= this.#maxQueue) {
      this.#counters.queueDropped += 1
      return
    }
    this.#queue.push({ line, serialized })
    this.#drainChain = this.#drainChain.then(() => this.#drain())
  }

  /** 单飞串行 drain：单写者顺序与截断判定的线性一致 */
  async #drain(): Promise<void> {
    while (this.#queue.length > 0) {
      const item = this.#queue.shift()
      if (item === undefined) break
      await this.#appendItem(item)
    }
  }

  #ensureDir(): Promise<void> {
    if (this.#dirReady === undefined) {
      this.#dirReady = this.#driver
        .ensureDir(this.#dir)
        .catch((cause: unknown) => {
          this.#dirReady = undefined // 目录创建失败：下一条重试
          throw cause
        })
    }
    return this.#dirReady
  }

  async #appendItem(item: QueuedLine): Promise<void> {
    try {
      await this.#ensureDir()
      await this.#maintain(item.line)
      await this.#driver.append(
        join(this.#dir, logFileNameFor(new Date(item.line.timestamp))),
        `${item.serialized}\n`,
      )
    } catch {
      this.#counters.writeFailures += 1
    }
  }

  /** 留存维护（每日一轮清理 + 写前截断判定；句柄占用 → 跳过本轮下轮重试） */
  async #maintain(line: DiagLine): Promise<void> {
    const day = dayNumberFromFileName(logFileNameFor(new Date(line.timestamp)))
    if (day === undefined) return
    if (day !== this.#maintenanceDay || this.#skipMaintenance) {
      this.#maintenanceDay = day
      this.#skipMaintenance = false
      await this.#cleanupOldFiles(day)
    }
    await this.#truncateIfNeeded(line)
  }

  async #cleanupOldFiles(todayDay: number): Promise<void> {
    const cutoff = todayDay - (this.#retentionDays - 1) * 86_400_000
    for (const name of await this.#driver.list(this.#dir)) {
      const day = dayNumberFromFileName(name)
      if (day === undefined || day >= cutoff) continue
      try {
        await this.#driver.remove(join(this.#dir, name))
      } catch {
        this.#skipMaintenance = true
        this.#counters.maintenanceSkipped += 1
      }
    }
  }

  async #truncateIfNeeded(line: DiagLine): Promise<void> {
    const file = join(this.#dir, logFileNameFor(new Date(line.timestamp)))
    const size = await this.#driver.sizeOf(file)
    if (size === undefined || size < this.#maxFileBytes) return
    try {
      await this.#driver.truncate(file)
    } catch {
      this.#counters.maintenanceSkipped += 1
    }
  }

  /** 卸载前排空：队列残留同步写（目录创建是异步面——装配期已预热，此处失败计 writeFailures） */
  flushSync(): void {
    while (this.#queue.length > 0) {
      const item = this.#queue.shift()
      if (item === undefined) break
      try {
        this.#driver.appendSync(
          join(this.#dir, logFileNameFor(new Date(item.line.timestamp))),
          `${item.serialized}\n`,
        )
      } catch {
        this.#counters.writeFailures += 1
      }
    }
  }
}

/** 诊断事件订阅面（cordis `ctx.on` 同形——与 lib-api PluginEventOn 同口径，返回注销器） */
export interface DiagSubscribeFace {
  (event: typeof DIAG_EVENT, handler: (payload: unknown) => void): () => unknown
}

export interface AttachedDiagAppender {
  readonly appender: DiagAppender
  /** 注销订阅并把队列残留同步落盘；重复调用无副作用 */
  dispose(): void
}

/**
 * 装配：把落盘器挂为 `diag/log` 订阅者。`on` 传宿主 `ctx.on` 的绑定形态
 * （cordis 方法解绑接收者即丢语义）。forge bundle 在 apply 期调用并把 dispose 并入
 * 插件卸载链。
 */
export function attachDiagAppender(
  on: DiagSubscribeFace,
  options: AppenderOptions,
): AttachedDiagAppender {
  const appender = new DiagAppender(options)
  appender.warmDir()
  const unsubscribe = on(DIAG_EVENT, (payload) => appender.handleEvent(payload))
  let disposed = false
  return {
    appender,
    dispose(): void {
      if (disposed) return
      disposed = true
      appender.flushSync()
      unsubscribe()
    },
  }
}
