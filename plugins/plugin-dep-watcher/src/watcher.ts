// 插件依赖缺席观察面接线层：订阅 internal/service / internal/status / internal/plugin
// 三事件驱动去抖窗口（每次触发重置静默窗口，窗口静默期满求值一次）；attach 调用即
// 调度一次初始求值——覆盖「观察面晚于被观察插件装载」（服务自始缺席不发
// internal/status，唯一报出通道就是挂载时初始求值）。求值 = registry fiber 快照
// （跳过 uid === null 的已卸载 fiber）+ 全部 inject 键并集逐键 reflect.get 现算就绪集
// （try/catch 兜 false，不跨窗口缓存），交判定纯函数 judgePluginDepAbsence 出缺席
// 诊断，逐条经 onDiag 发出（process 进程位由装配面补齐）。去重状态进程级去实例化：
// 外域按挂载 context 分域（WeakMap），内域键 = fiber.uid（cordis counter 单调递增，
// 单树内不复用）+ 服务键（条目内层 Map<服务键, 缺失集>）——不随观察面实例销毁清零：
// fiber 被重执行（cordis restart/reload：同 fiber 对象、同 uid、无卸载事件、apply
// 重跑）或同 ctx 重挂载后，同一 (uid, 服务键) 仍命中既有条目，不再整组重发。
// 建档时缓存 fiber→uid（WeakMap，卸载事件到达时 uid 已 null，按缓存删条目）与条目
// fiber 弱引用（dedupedKeysOf 身份校验、陈旧条目回收）；卸载事件（uid === null）删
// 条目、不触发求值；键全部就绪时发 plugin-dep-recovery（info）并删键，条目空则删
// 条目；仍缺席但缺失集变了只更新条目、不发新诊断也不发恢复。挂载即发
// plugin-dep-watcher-attached（info，实例标记）——装配次数在诊断面直接可数。
import type { Context, Fiber } from '@deepseek-ai/cordis'
// loader 在其类型面给 cordis Fiber 补声明 entry?: Entry（entry 根 fiber 判据的官方
// augmentation 消费面）——type-only 引入，零运行时依赖。
import type {} from '@deepseek-ai/cordis-plugin-loader'
import {
  consoleDiagFallback,
  judgePluginDepAbsence,
  type AbsenceDiagnosis,
  type FiberDepSnapshot,
} from '@dsh-forge/lib-diag'
import { type DiagEventPayload } from '@dsh-forge/lib-api/diag'

/** 诊断出口（process 进程位由装配面补齐——接线层不假设宿主进程形态） */
export type DiagSink = (payload: Omit<DiagEventPayload, 'process'>) => void

/** 时钟注入缝（测试假时钟）：缺省 = 全局 setTimeout/clearTimeout */
export interface WatcherClock<H = ReturnType<typeof setTimeout>> {
  setTimeout(fn: () => void, ms: number): H
  clearTimeout(handle: H): void
}

/** 一次求值的输入：fiber 快照列表 + 就绪服务键集（缺省快照另带 uid→fiber 对象
 * 映射，供去重状态按 uid 建档；注入缝可缺省——缺省时去重退化为直发）。 */
export interface PluginDepWatcherSnapshot {
  fibers: readonly FiberDepSnapshot[]
  readyKeys: ReadonlySet<string>
  fiberByUid?: ReadonlyMap<number, Fiber>
}

export interface PluginDepWatcherOptions<H = ReturnType<typeof setTimeout>> {
  /** 诊断出口（测试注入捕获替身；装配面缺省 = emitDiag(ctx, …)） */
  onDiag: DiagSink
  /** 静默窗口 ms（默认 100；触发事件重置窗口，窗口静默期满求值一次） */
  windowMs?: number
  /** 时钟注入缝（测试假时钟） */
  clock?: WatcherClock<H>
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

/** emit 相位共用的诊断依赖：出口 + 故障自报（无约束泛型 err，不引入 unknown）。 */
interface EmitDeps {
  onDiag: DiagSink
  report: <E>(phase: string, err: E) => void
}

/** 进程级去重条目：建档时缓存的插件名（恢复诊断取 name 用——卸载后 fiber 引用不可靠）
 * + 已报过缺席的服务键 → 报出时的缺失集 + fiber 对象弱引用（白盒观测面身份校验与
 * 陈旧条目回收用）。 */
interface DedupEntry {
  name: string
  keys: Map<string, readonly string[]>
  fiberRef: WeakRef<Fiber>
}

/** 进程级去重状态（去实例化）：外域 = 观察面挂载 context 对象（fiber 重执行传同一
 * ctx——去重状态跨实例保留），内域键 = fiber.uid（cordis counter 单调递增，单树内
 * 不复用）+ 服务键（条目内层 Map）。不随观察面实例销毁清零；按挂载 context 分域：
 * uid 只在单树内唯一，跨树同号 uid 不得互相污染。 */
const dedupStores = new WeakMap<Context, Map<number, DedupEntry>>()

/** fiber 对象 → uid 缓存（建档时写入）：卸载事件到达时 fiber.uid 已置 null，按缓存
 * 定位待删条目；fiber 对象为键（弱引用语义），不阻止 fiber 回收。 */
const fiberUidCache = new WeakMap<Fiber, number>()

/** 进程级挂载序号（attached 自报的实例标记——装配次数在诊断面直接可数） */
let attachSeq = 0

const defaultClock: WatcherClock = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  // 不透明定时器令牌回流全局 clearTimeout——注入缝边界上的单点窄化
  clearTimeout: (handle) => clearTimeout(handle),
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

/** 恢复派生（进程级内域）：遍历既有条目（缺席诊断建立/更新条目在后，两段互不
 * 覆盖）；fiberRef 已失效的陈旧条目（fiber 对象已回收，uid 必然已腾空）就地回收，
 * 不参与派生。键就绪 → 发恢复诊断并删键；仍缺席 → 缺失集收窄为现存的未就绪键
 * （不发新诊断）；条目空则删条目。 */
function reconcileRecoveries(
  dedup: Map<number, DedupEntry>,
  snapshot: PluginDepWatcherSnapshot,
  deps: EmitDeps,
): void {
  if (snapshot.fiberByUid === undefined) return
  for (const [uid, entry] of dedup) {
    if (entry.fiberRef.deref() === undefined) {
      dedup.delete(uid)
      continue
    }
    const reportedKeys = [...entry.keys.keys()]
    const recoveredKeys = reportedKeys.filter((k) => snapshot.readyKeys.has(k))
    if (recoveredKeys.length > 0) {
      try {
        deps.onDiag({
          level: 'info',
          event: 'plugin-dep-recovery',
          message: recoveryMessageOf(entry.name, uid, recoveredKeys),
          pluginName: entry.name,
          pluginFiberUid: uid,
          serviceKeys: recoveredKeys,
        })
      } catch (err) {
        deps.report('emit', err)
      }
      for (const k of recoveredKeys) entry.keys.delete(k)
    }
    const stillAbsentKeys = reportedKeys.filter(
      (k) => !snapshot.readyKeys.has(k),
    )
    for (const k of stillAbsentKeys) entry.keys.set(k, stillAbsentKeys)
    if (entry.keys.size === 0) dedup.delete(uid)
  }
}

/** 缺席诊断发射：有 fiber 对象引用时逐条去重建档（缓存 fiber→uid、fiber 弱引用、
 * 新键才发诊断、报过的键也刷新缺失集）；无映射（注入缝快照未带）时无去重档案直发。 */
function emitAbsenceDiagnoses(
  dedup: Map<number, DedupEntry>,
  snapshot: PluginDepWatcherSnapshot,
  diagnoses: readonly AbsenceDiagnosis[],
  deps: EmitDeps,
): void {
  for (const diagnosis of diagnoses) {
    try {
      const fiber = snapshot.fiberByUid?.get(diagnosis.uid)
      if (fiber !== undefined) {
        // 建档时缓存 fiber 对象 → uid（卸载事件到达时 uid 已 null，按缓存删条目）
        fiberUidCache.set(fiber, diagnosis.uid)
        const entry = dedup.get(diagnosis.uid) ?? {
          name: diagnosis.name,
          keys: new Map<string, readonly string[]>(),
          fiberRef: new WeakRef(fiber),
        }
        const newKeys = diagnosis.missingKeys.filter(
          (key) => !entry.keys.has(key),
        )
        if (newKeys.length > 0) {
          deps.onDiag({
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
        for (const key of diagnosis.missingKeys) {
          entry.keys.set(key, [...diagnosis.missingKeys])
        }
        dedup.set(diagnosis.uid, entry)
      } else {
        deps.onDiag({
          level: diagnosis.level,
          event: 'plugin-dep-absence',
          message: absenceMessageOf(diagnosis),
          pluginName: diagnosis.name,
          pluginFiberUid: diagnosis.uid,
          serviceKeys: [...diagnosis.missingKeys],
        })
      }
    } catch (err) {
      deps.report('emit', err)
    }
  }
}

/** 卸载事件（fiber.uid === null）：按建档时缓存的 fiber→uid 映射删进程级去重条目，
 * 不发恢复、不触发求值（卸载的 fiber 不在窗口末快照里）。 */
function handlePluginUnload(
  dedup: Map<number, DedupEntry>,
  fiber: Fiber,
): void {
  const uid = fiberUidCache.get(fiber)
  if (uid === undefined) return
  const entry = dedup.get(uid)
  if (entry !== undefined && entry.fiberRef.deref() === fiber) {
    dedup.delete(uid)
  }
  fiberUidCache.delete(fiber)
}

/** 白盒观测面：查 fiber 的去重键（已报过缺席的服务键；无条目 = undefined）。
 * ctx.plugin 返回 Object.create(fiber) 包装对象——uid 属真 fiber
 * （包装沿原型链读穿）；条目按 uid 查本 ctx 内域，并以建档时缓存的弱引用校验对象
 * 身份（跨树同号 uid 不误报）。卸载后 uid 为 null → undefined（卸载即删条目）。 */
function readDedupedKeys(
  dedup: Map<number, DedupEntry>,
  fiber: Fiber,
): readonly string[] | undefined {
  const uid = fiber.uid
  if (typeof uid !== 'number') return undefined
  const entry = dedup.get(uid)
  if (entry === undefined) return undefined
  const real = entry.fiberRef.deref()
  if (real === undefined) return undefined
  return fiber === real || Object.prototype.isPrototypeOf.call(real, fiber)
    ? [...entry.keys.keys()]
    : undefined
}

export function attachPluginDepWatcher<H = ReturnType<typeof setTimeout>>(
  ctx: Context,
  options: PluginDepWatcherOptions<H>,
): PluginDepWatcherHandle {
  return options.clock !== undefined
    ? attachWithClock(ctx, options.clock, options)
    : attachWithClock(ctx, defaultClock, options)
}

function attachWithClock<H>(
  ctx: Context,
  clock: WatcherClock<H>,
  options: Omit<PluginDepWatcherOptions<H>, 'clock'>,
): PluginDepWatcherHandle {
  const windowMs = options.windowMs ?? DEFAULT_WINDOW_MS
  const judge = options.judge ?? judgePluginDepAbsence
  const takeSnapshot = options.snapshot ?? (() => snapshotFromRegistry(ctx))

  let timer: H | undefined
  /** 本实例的去重内域（同 ctx 的重执行/重挂载共享同一 Map——去实例化的关键） */
  const dedup: Map<number, DedupEntry> =
    dedupStores.get(ctx) ??
    (() => {
      const fresh = new Map<number, DedupEntry>()
      dedupStores.set(ctx, fresh)
      return fresh
    })()
  const deps: EmitDeps = {
    onDiag: options.onDiag,
    report: reportWatcherErrorOf(options.onDiag),
  }

  const evaluate = (): void => {
    let snapshot: PluginDepWatcherSnapshot
    try {
      snapshot = takeSnapshot()
    } catch (err) {
      deps.report('snapshot', err)
      return
    }
    let diagnoses: readonly AbsenceDiagnosis[]
    try {
      diagnoses = judge(snapshot.fibers, snapshot.readyKeys)
    } catch (err) {
      deps.report('judge', err)
      return
    }
    // 求值体余段（去重维护 + emit）整体包 try/catch——快照与 judge 已各自短路，
    // 这段覆盖恢复派生、缺失集更新与诊断发射，任何一处抛错都归入 emit 相位自报
    try {
      reconcileRecoveries(dedup, snapshot, deps)
      emitAbsenceDiagnoses(dedup, snapshot, diagnoses, deps)
    } catch (err) {
      deps.report('emit', err)
    }
  }

  /** 去抖：每次触发清旧定时器、起新定时器；窗口静默期满求值一次。 */
  const schedule = (): void => {
    try {
      if (timer !== undefined) clock.clearTimeout(timer)
      timer = clock.setTimeout(evaluate, windowMs)
    } catch (err) {
      deps.report('schedule', err)
    }
  }

  // 订阅回调体整体包 try/catch（phase = schedule）：回调体与去抖调度同相位——
  // schedule 内部已有同相位守卫，此处兜回调体本身的意外抛错，双保险不重复自报
  const offService = ctx.on('internal/service', () => {
    try {
      schedule()
    } catch (err) {
      deps.report('schedule', err)
    }
  })
  const offStatus = ctx.on('internal/status', () => {
    try {
      schedule()
    } catch (err) {
      deps.report('schedule', err)
    }
  })
  const offPlugin = ctx.on('internal/plugin', (fiber: Fiber) => {
    try {
      if (fiber.uid === null) handlePluginUnload(dedup, fiber)
      else schedule()
    } catch (err) {
      deps.report('schedule', err)
    }
  })
  // 挂载即调度一次初始求值（覆盖观察面晚于被观察插件装载的次序）
  schedule()

  // 可观测面自证先行：每次挂载发一条带实例标记的 attached 诊断（level info，
  // process 由装配面补齐）——装配次数在诊断面直接可数
  try {
    options.onDiag({
      level: 'info',
      event: 'plugin-dep-watcher-attached',
      message: `插件依赖观察面已挂载（实例 #${++attachSeq}）`,
    })
  } catch (err) {
    deps.report('attach', err)
  }

  return {
    dispose: () => {
      if (timer !== undefined) clock.clearTimeout(timer)
      offService()
      offStatus()
      offPlugin()
    },
    dedupedKeysOf: (fiber: Fiber) => readDedupedKeys(dedup, fiber),
  }
}

/** 故障自报工厂：catch 内经 onDiag 发 plugin-dep-watcher-error（warn）；onDiag 自身
 * 抛错则经 lib-diag 的 console 兜底（consoleDiagFallback）按级输出——不静默（§7
 * 可观测性）。兜底不经 onDiag、自身永不抛，不会递归自发。 */
function reportWatcherErrorOf(onDiag: DiagSink): EmitDeps['report'] {
  return <E>(phase: string, err: E): void => {
    const message = `[plugin-dep/${phase}] ${err instanceof Error ? err.message : String(err)}`
    try {
      onDiag({
        level: 'warn',
        event: 'plugin-dep-watcher-error',
        message,
      })
    } catch (fallbackErr) {
      // 行形态兜底（consoleDiagFallback）：行首缀 event 名、正文带 phase 与原始错误
      // message——载荷经行格式携带（`[plugin-dep-watcher-error] [plugin-dep/<phase>] …`）
      consoleDiagFallback(
        `[plugin-dep-watcher-error] ${message}（onDiag 兜底失败：${fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr)}）`,
      )
    }
  }
}
