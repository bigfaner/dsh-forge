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
import { type DiagEventPayload, type DiagLevel } from '@dsh-forge/lib-api/diag'

export interface DiagLine {
  timestamp: string
  level: DiagLevel
  process: DiagEventPayload['process']
  event: string
  message: string
  projectId?: string
  sessionId?: string
  cwd?: string
  stack?: string
  repeat?: number
}

export interface AppenderCounters {
  writeFailures: number
  queueDropped: number
  maintenanceSkipped: number
  malformedDropped: number
}

export interface AppenderDriver {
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
  dir: string
  minLevel?: DiagLevel
  maxFileBytes?: number
  retentionDays?: number
  maxQueue?: number
  driver?: AppenderDriver
  now?: () => Date
}

const LEVEL_RANK: Record<DiagLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
}

const LEVELS: ReadonlySet<string> = new Set(['debug', 'info', 'warn', 'error'])

const MAX_LINE_BYTES = 8 * 1024 * 1024

export function logFileNameFor(date: Date): string {
  const p = (n: number): string => String(n).padStart(2, '0')
  return `diag-${date.getUTCFullYear()}${p(date.getUTCMonth() + 1)}${p(date.getUTCDate())}.jsonl`
}

function dayNumberFromFileName(name: string): number | undefined {
  const m = /^diag-(\d{4})(\d{2})(\d{2})\.jsonl$/.exec(name)
  if (m === null) return undefined
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
}

export function isDiagEventPayload<V>(value: V): value is V & DiagEventPayload {
  if (typeof value !== 'object' || value === null) return false
  const raw = value as Partial<DiagEventPayload>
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

  setMinLevel(level: DiagLevel): void {
    this.#minLevel = level
  }

  idle(): Promise<void> {
    return this.#drainChain
  }

  warmDir(): void {
    void this.#ensureDir().catch(() => undefined)
  }

  handleEvent<P>(payload: P): void {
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

  async #drain(): Promise<void> {
    while (this.#queue.length > 0) {
      const item = this.#queue.shift()
      if (item === undefined) break
      await this.#appendItem(item)
    }
  }

  #ensureDir(): Promise<void> {
    if (this.#dirReady === undefined) {
      this.#dirReady = this.#driver.ensureDir(this.#dir).catch((cause) => {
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

export interface DiagHandlerRegistrar {
  (handler: (payload: DiagEventPayload) => void): () => void
}

export interface AttachedDiagAppender {
  readonly appender: DiagAppender
  dispose(): void
}

export function attachDiagAppender(
  register: DiagHandlerRegistrar,
  options: AppenderOptions,
): AttachedDiagAppender {
  const appender = new DiagAppender(options)
  appender.warmDir()
  const unsubscribe = register((payload) => appender.handleEvent(payload))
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
