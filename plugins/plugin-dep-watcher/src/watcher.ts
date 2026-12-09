// 插件依赖缺席观察面接线层（plugin-required-dependency-failure 2-watch-core）：
// 订阅 internal/service / internal/status / internal/plugin 三事件驱动去抖窗口
// （每次触发重置静默窗口，窗口静默期满求值一次）；attach 调用即调度一次初始求值
// ——覆盖「观察面晚于被观察插件装载」（服务自始缺席不发 internal/status，唯一
// 报出通道就是挂载时初始求值）。求值 = registry fiber 快照（跳过 uid === null 的
// 已卸载 fiber）+ 全部 inject 键并集逐键 reflect.get 现算就绪集（try/catch 兜 false，
// 不跨窗口缓存），交判定纯函数 judgePluginDepAbsence 出缺席诊断，逐条经 onDiag 发出
// （process 进程位由装配面补齐）。去重状态、卸载删键与恢复诊断由后续卡承接——本卡
// 对同一缺席可能重复发，不在本卡判据内。
import type { Context, Fiber } from '@deepseek-ai/cordis'
// loader 在其类型面给 cordis Fiber 补声明 entry?: Entry（entry 根 fiber 判据的官方
// augmentation 消费面）——type-only 引入，零运行时依赖。
import type {} from '@deepseek-ai/cordis-plugin-loader'
import {
  diagConsoleFallback,
  judgePluginDepAbsence,
  type AbsenceDiagnosis,
  type DiagEventPayload,
  type FiberDepSnapshot,
} from '@dsh-forge/lib-diag'

/** 诊断出口（process 进程位由装配面补齐——接线层不假设宿主进程形态） */
export type DiagSink = (payload: Omit<DiagEventPayload, 'process'>) => void

/** 时钟注入缝（测试假时钟）：缺省 = 全局 setTimeout/clearTimeout */
export interface WatcherClock {
  setTimeout(fn: () => void, ms: number): unknown
  clearTimeout(handle: unknown): void
}

/** 一次求值的输入：fiber 快照列表 + 就绪服务键集 */
export interface PluginDepWatcherSnapshot {
  fibers: readonly FiberDepSnapshot[]
  readyKeys: ReadonlySet<string>
}

export interface PluginDepWatcherOptions {
  /** 诊断出口（测试注入捕获替身；装配面缺省 = emitDiag(ctx, …)） */
  onDiag: DiagSink
  /** 静默窗口 ms（默认 100；触发事件重置窗口，窗口静默期满求值一次） */
  windowMs?: number
  /** 时钟注入缝（测试假时钟） */
  clock?: WatcherClock
  /** 判定纯函数注入缝（测试抛错替身）；缺省 = judgePluginDepAbsence */
  judge?: typeof judgePluginDepAbsence
  /** 快照抽取缝（测试注入固定快照）；缺省 = 从 ctx.registry 抽 */
  snapshot?: () => PluginDepWatcherSnapshot
}

export interface PluginDepWatcherHandle {
  /** 清定时器并退订三事件（watcher 生命周期 = 本插件 fiber 生命周期） */
  dispose(): void
  /** 白盒观测面：fiber 的去重键（本卡无去重档案，恒 undefined——后续卡承接） */
  dedupedKeysOf(fiber: Fiber): readonly string[] | undefined
}

const DEFAULT_WINDOW_MS = 100

const defaultClock: WatcherClock = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  // 不透明定时器令牌回流全局 clearTimeout——注入缝边界上的单点窄化
  clearTimeout: (handle) => clearTimeout(handle as NodeJS.Timeout),
}

/** 顶层插件行布尔量：根直挂（parent.fiber.uid === 0）或 loader entry 根 fiber。 */
function topLevelOf(fiber: Fiber): boolean {
  return (
    fiber.parent.fiber.uid === 0 ||
    (fiber.entry !== undefined && fiber.parent.fiber.entry !== fiber.entry)
  )
}

/** 缺省快照：registry.values() 下各 runtime 的 fibers 抽取（跳过 uid === null）。 */
function snapshotFromRegistry(ctx: Context): PluginDepWatcherSnapshot {
  const fibers: FiberDepSnapshot[] = []
  const pendingKeys = new Set<string>()
  for (const runtime of ctx.registry.values()) {
    for (const fiber of runtime.fibers) {
      if (fiber.uid === null) continue
      const injectKeys = Object.keys(fiber.inject ?? {})
      for (const key of injectKeys) pendingKeys.add(key)
      fibers.push({
        uid: fiber.uid,
        name: fiber.name,
        state: fiber.state,
        injectKeys,
        topLevel: topLevelOf(fiber),
      })
    }
  }
  // 就绪键集 = inject 键并集逐键现算（strict get：提供者未激活同样取不到）
  const readyKeys = new Set<string>()
  for (const key of pendingKeys) {
    let ready = false
    try {
      ready = ctx.reflect.get(key) !== undefined
    } catch {
      ready = false
    }
    if (ready) readyKeys.add(key)
  }
  return { fibers, readyKeys }
}

/** 缺席诊断 message（error/warn 双措辞——AC 直接命中插件标识、uid 与服务键）。 */
function absenceMessageOf(diagnosis: AbsenceDiagnosis): string {
  const keys = diagnosis.missingKeys.join(', ')
  return diagnosis.level === 'error'
    ? `插件依赖未就绪（必要）：插件「${diagnosis.name}」(uid ${diagnosis.uid}) 等待服务 [${keys}] 未就绪，插件停摆`
    : `插件依赖未就绪（可降级）：插件「${diagnosis.name}」(uid ${diagnosis.uid}) 等待服务 [${keys}] 未就绪`
}

export function attachPluginDepWatcher(
  ctx: Context,
  options: PluginDepWatcherOptions,
): PluginDepWatcherHandle {
  const windowMs = options.windowMs ?? DEFAULT_WINDOW_MS
  const clock = options.clock ?? defaultClock
  const judge = options.judge ?? judgePluginDepAbsence
  const takeSnapshot = options.snapshot ?? (() => snapshotFromRegistry(ctx))

  let timer: unknown

  /** 故障自报：catch 内经 onDiag 发 plugin-dep-watcher-error（warn）；onDiag 自身
   * 抛错则吞掉并经 console 兜底按级分流——不递归、不静默。 */
  const reportWatcherError = (phase: string, err: unknown): void => {
    try {
      options.onDiag({
        level: 'warn',
        event: 'plugin-dep-watcher-error',
        message: `[plugin-dep/${phase}] ${err instanceof Error ? err.message : String(err)}`,
      })
    } catch {
      diagConsoleFallback({
        level: 'warn',
        event: 'plugin-dep-watcher-error',
        message: `[plugin-dep/${phase}] 诊断出口自身失败——console 兜底`,
      })
    }
  }

  const evaluate = (): void => {
    let snapshot: PluginDepWatcherSnapshot
    try {
      snapshot = takeSnapshot()
    } catch (err) {
      reportWatcherError('snapshot', err)
      return
    }
    let diagnoses: readonly AbsenceDiagnosis[]
    try {
      diagnoses = judge(snapshot.fibers, snapshot.readyKeys)
    } catch (err) {
      reportWatcherError('judge', err)
      return
    }
    for (const diagnosis of diagnoses) {
      try {
        options.onDiag({
          level: diagnosis.level,
          event: 'plugin-dep-absence',
          message: absenceMessageOf(diagnosis),
          pluginName: diagnosis.name,
          pluginFiberUid: diagnosis.uid,
          serviceKeys: [...diagnosis.missingKeys],
        })
      } catch (err) {
        reportWatcherError('emit', err)
      }
    }
  }

  /** 去抖：每次触发清旧定时器、起新定时器；窗口静默期满求值一次。 */
  const schedule = (): void => {
    try {
      clock.clearTimeout(timer)
      timer = clock.setTimeout(evaluate, windowMs)
    } catch (err) {
      reportWatcherError('schedule', err)
    }
  }

  const offService = ctx.on('internal/service', () => {
    schedule()
  })
  const offStatus = ctx.on('internal/status', () => {
    schedule()
  })
  const offPlugin = ctx.on('internal/plugin', (_fiber: Fiber) => {
    // 卸载事件（fiber.uid === null）的去重删键由后续卡承接——本卡统一触发去抖求值。
    schedule()
  })
  // 挂载即调度一次初始求值（覆盖观察面晚于被观察插件装载的次序）
  schedule()

  return {
    dispose: () => {
      clock.clearTimeout(timer)
      offService()
      offStatus()
      offPlugin()
    },
    dedupedKeysOf: (_fiber: Fiber) => {
      // 去重状态由后续卡建立——本卡无档案，恒 undefined
      void _fiber
      return undefined
    },
  }
}
