// 插件依赖缺席观察面接线层（plugin-required-dependency-failure 2-watch-core）：
// 订阅 internal/service / internal/status / internal/plugin 三事件驱动去抖窗口
// （每次触发重置静默窗口，窗口静默期满求值一次）；attach 调用即调度一次初始求值
// ——覆盖「观察面晚于被观察插件装载」（服务自始缺席不发 internal/status，唯一
// 报出通道就是挂载时初始求值）。求值 = registry fiber 快照（跳过 uid === null 的
// 已卸载 fiber）+ 全部 inject 键并集逐键 reflect.get 现算就绪集（try/catch 兜 false，
// 不跨窗口缓存），交判定纯函数 judgePluginDepAbsence 出缺席诊断，逐条经 onDiag 发出
// （process 进程位由装配面补齐）。去重状态 Map<fiber 对象, Map<服务键, 缺失集>>
// 在接线层维护：缺席诊断只对「从未报过的服务键」发出（4-dedupe）；条目建立时缓存
// fiber 对象引用，卸载事件（fiber.uid === null）按对象身份静默删条目、不触发求值；
// 键全部就绪时发 plugin-dep-recovery（info）并删键，条目空则删条目；仍缺席但缺失集
// 变了只更新条目、不发新诊断也不发恢复。
import type { Context, Fiber } from '@deepseek-ai/cordis'
// loader 在其类型面给 cordis Fiber 补声明 entry?: Entry（entry 根 fiber 判据的官方
// augmentation 消费面）——type-only 引入，零运行时依赖。
import type {} from '@deepseek-ai/cordis-plugin-loader'
import {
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

/** 一次求值的输入：fiber 快照列表 + 就绪服务键集（缺省快照另带 uid→fiber 对象
 * 映射，供去重状态按对象身份建条目；注入缝可缺省——缺省时去重退化为直发）。 */
export interface PluginDepWatcherSnapshot {
  fibers: readonly FiberDepSnapshot[]
  readyKeys: ReadonlySet<string>
  fiberByUid?: ReadonlyMap<number, Fiber>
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
  /** 白盒观测面：fiber 的去重键（已报过缺席的服务键；无条目 = undefined） */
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
  const fiberByUid = new Map<number, Fiber>()
  const pendingKeys = new Set<string>()
  for (const runtime of ctx.registry.values()) {
    for (const fiber of runtime.fibers) {
      if (fiber.uid === null) continue
      const injectKeys = Object.keys(fiber.inject ?? {})
      for (const key of injectKeys) pendingKeys.add(key)
      fiberByUid.set(fiber.uid, fiber)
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
  return { fibers, readyKeys, fiberByUid }
}

/** 恢复诊断 message（info——AC 直接命中插件标识、uid 与恢复的服务键）。 */
function recoveryMessageOf(
  name: string,
  uid: number,
  keys: readonly string[],
): string {
  return `插件依赖恢复：插件「${name}」(uid ${uid}) 服务 [${keys.join('、')}] 已就绪，插件激活`
}

/** 缺席诊断 message（error/warn 双措辞——AC 直接命中插件标识、uid 与服务键）。 */
function absenceMessageOf(diagnosis: AbsenceDiagnosis): string {
  const keys = diagnosis.missingKeys.join('、')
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
  /** 去重条目：fiber 引用（发恢复诊断取 name/uid 用）+ 已报过缺席的服务键 →
   * 报出时的缺失集。外键 = fiber 对象身份（卸载时 uid 已置 null、重装得新 uid）。 */
  const dedup = new Map<
    object,
    { fiber: Fiber; keys: Map<string, readonly string[]> }
  >()

  /** 故障自报：catch 内经 onDiag 发 plugin-dep-watcher-error（warn）；onDiag 自身
   * 抛错则吞掉——不吞会经 reportWatcherError → onDiag → catch 无限递归自发，吞错
   * 是此处唯一自洽选择（watcher-error 已不可达，无二次出口，豁免 §7 可观测性）。 */
  const reportWatcherError = (phase: string, err: unknown): void => {
    try {
      options.onDiag({
        level: 'warn',
        event: 'plugin-dep-watcher-error',
        message: `[plugin-dep/${phase}] ${err instanceof Error ? err.message : String(err)}`,
      })
    } catch {
      // onDiag 自身抛错：吞掉，不递归自发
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
    // 求值体余段（去重维护 + emit）整体包 try/catch——快照与 judge 已各自短路，
    // 这段覆盖恢复派生、缺失集更新与诊断发射，任何一处抛错都归入 emit 相位自报
    try {
      // 恢复派生：先对既有条目处理（缺席诊断建立/更新条目在后，两段互不覆盖）
      if (snapshot.fiberByUid !== undefined) {
        for (const [key, entry] of dedup) {
          const reportedKeys = [...entry.keys.keys()]
          const recoveredKeys = reportedKeys.filter((k) =>
            snapshot.readyKeys.has(k),
          )
          if (recoveredKeys.length > 0) {
            try {
              options.onDiag({
                level: 'info',
                event: 'plugin-dep-recovery',
                message: recoveryMessageOf(
                  entry.fiber.name,
                  entry.fiber.uid ?? 0,
                  recoveredKeys,
                ),
                pluginName: entry.fiber.name,
                pluginFiberUid: entry.fiber.uid ?? 0,
                serviceKeys: recoveredKeys,
              })
            } catch (err) {
              reportWatcherError('emit', err)
            }
            for (const k of recoveredKeys) entry.keys.delete(k)
          }
          // 仍缺席的键：缺失集收窄为现存的未就绪键（不发新诊断）
          const stillAbsentKeys = reportedKeys.filter(
            (k) => !snapshot.readyKeys.has(k),
          )
          for (const k of stillAbsentKeys) entry.keys.set(k, stillAbsentKeys)
          if (entry.keys.size === 0) dedup.delete(key)
        }
      }
      for (const diagnosis of diagnoses) {
        try {
          const fiber = snapshot.fiberByUid?.get(diagnosis.uid)
          if (fiber !== undefined) {
            const entry = dedup.get(fiber) ?? {
              fiber,
              keys: new Map<string, readonly string[]>(),
            }
            const newKeys = diagnosis.missingKeys.filter(
              (key) => !entry.keys.has(key),
            )
            if (newKeys.length > 0) {
              options.onDiag({
                level: diagnosis.level,
                event: 'plugin-dep-absence',
                message: absenceMessageOf({
                  ...diagnosis,
                  missingKeys: newKeys,
                }),
                pluginName: diagnosis.name,
                pluginFiberUid: diagnosis.uid,
                serviceKeys: [...newKeys],
              })
            }
            // 报过的键也刷新缺失集（仍缺席但缺失集变了只更新条目）
            for (const key of diagnosis.missingKeys) {
              entry.keys.set(key, [...diagnosis.missingKeys])
            }
            dedup.set(fiber, entry)
          } else {
            // 无 fiber 对象引用（注入缝快照未带映射）——无去重档案，直发
            options.onDiag({
              level: diagnosis.level,
              event: 'plugin-dep-absence',
              message: absenceMessageOf(diagnosis),
              pluginName: diagnosis.name,
              pluginFiberUid: diagnosis.uid,
              serviceKeys: [...diagnosis.missingKeys],
            })
          }
        } catch (err) {
          reportWatcherError('emit', err)
        }
      }
    } catch (err) {
      reportWatcherError('emit', err)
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

  // 订阅回调体整体包 try/catch（phase = schedule）：回调体与去抖调度同相位——
  // schedule 内部已有同相位守卫，此处兜回调体本身的意外抛错，双保险不重复自报
  const offService = ctx.on('internal/service', () => {
    try {
      schedule()
    } catch (err) {
      reportWatcherError('schedule', err)
    }
  })
  const offStatus = ctx.on('internal/status', () => {
    try {
      schedule()
    } catch (err) {
      reportWatcherError('schedule', err)
    }
  })
  const offPlugin = ctx.on('internal/plugin', (fiber: Fiber) => {
    try {
      // 卸载事件（fiber.uid === null）：按 fiber 对象身份静默删去重条目，不发恢复、
      // 不触发求值（卸载的 fiber 不在窗口末快照里）
      if (fiber.uid === null) {
        dedup.delete(fiber)
        return
      }
      schedule()
    } catch (err) {
      reportWatcherError('schedule', err)
    }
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
    dedupedKeysOf: (fiber: Fiber) => {
      // ctx.plugin 返回 Object.create(fiber) 包装对象（cordis :1708）——沿原型链
      // 回溯解析到去重状态里的真 fiber 对象身份
      let probe: object | null = fiber
      for (;;) {
        const entry = probe !== null ? dedup.get(probe) : undefined
        if (entry !== undefined) return [...entry.keys.keys()]
        probe = Object.getPrototypeOf(probe)
        if (probe === null) return undefined
      }
    },
  }
}
