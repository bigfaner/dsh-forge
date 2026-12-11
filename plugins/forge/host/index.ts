// @dsh-forge/forge host 入口（forge-aggregate-bundle 1.6 薄化）：
// 聚合 Bundle 主通道下五件经 patch 六插行激活（官方默认路径——依赖落盘后插行激活
// 天然成立），COMPOSED 组合段与 typert 手工缝解引用退役（组合/派发归 patch !!js 行，
// assembly.ts 只余 config 类型；patch 直写化归 1.13）。apply 薄形态保留两职责：
//   ① 安装互斥双向守卫（INV-3——bug ef3e92ea）：守卫段同步完成（挂在场问询应答监听 →
//      bail 问询五成员 → 裁决，全程不跨 await）——任一成员应答 { present: true }
//      （solo 越装已独立激活）即 forge-bundle-conflict error 留痕 + throw loud-fail
//      （1.32 前此分支为 warn 让位——静默共存即 bug 本体）；五件全缺席（正常形态）
//      即 forge-bundle-apply info 留痕确认激活；
//   ② 生命周期诊断 emitDiag（forge-bundle-apply / forge-bundle-conflict——AGENTS §7 禁 console）；
//   ③ 诊断落盘器（bug 2ba0579c）：`diag/log` 的订阅者归本包——自建宿主层退役后无任何
//      宿主消费该事件域，forge 全部诊断曾是死信；apply 期恒挂落盘器写 <home>/logs，
//      卸载时排空。
// 成员侧守卫 = @dsh-forge/lib-util/install-mutex（五件同源——assertInstallMutex 经
// forgePresenceProbeOf 问询 forge，comboMark 组合装载标记判据——两侧行激活序无论先后，
// 后激活一侧必然同步问询到对侧在场并 loud-fail）。
// Workbench 生长点：forge-workbench 期 read/orchestrate 目录、内部 RPC 与自有 host
// 逻辑在此随包构建自动并入——六插行与 file: 依赖零变化。
import {
  consoleDiagFallback,
  DIAG_EVENT,
  emitDiag,
  type DiagEventPayload,
} from '@dsh-forge/lib-diag'
import {
  attachDiagAppender,
  type AttachedDiagAppender,
} from '@dsh-forge/lib-diag/appender'
import {
  answerForgePluginPresenceQueries,
  emitForgeExpertRootDeclared,
  emitForgePluginPresenceQuery,
  onForgeExpertRootsRequest,
  onForgeSpecTransitioned,
  type PluginEventBail,
  type PluginEventEmit,
  type PluginEventOn,
} from '@dsh-forge/lib-api/plugin-events'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { FORGE_PKG_SPECIFIER, type ForgeConfig } from './assembly.js'

export const name = '@dsh-forge/forge' // loader ID 校验 = 包名（产物契约）

/** 本包包名（expert-root-declared 的 pluginName 实参——专家实例 ID 前缀 `@dsh-forge/forge#键`）。 */
export const FORGE_BUNDLE_PACKAGE_NAME = '@dsh-forge/forge' as const

/** 随包 experts/ 目录解析（源 host/index.ts 深包根 1 级、dist bundle dist/host/index.js 深
 * 2 级——双候选取在场目录；均缺席 = undefined 由注册面 warn 留痕）。 */
function bundledExpertsRoot(
  moduleUrl: string = import.meta.url,
): string | undefined {
  for (const rel of ['../../experts/', '../experts/'] as const) {
    const dir = fileURLToPath(new URL(rel, moduleUrl))
    if (existsSync(dir)) return dir
  }
  return undefined
}

/**
 * 随包内置专家档案声明广播（M2 experts 事件化——声明方不再调用 experts.registerRoot）：
 * 解析随包 experts/ 目录后经 forge/expert-root-declared 广播（pluginName = 本包包名，
 * 专家实例 ID 前缀 `@dsh-forge/forge#键`），登记与去重归 expert-squad 侧（其 apply
 * 同步段挂 expert-root-declared 监听——声明方先装/后装两序均收敛）。同时挂
 * forge/expert-roots-request 监听：expert-squad 后装时启动广播请求，本面幂等补发一次
 * （取代旧 internal/service 迟到补偿——双向握手事件正门承担一切装载序漂移）。
 * 全程 fail-soft：目录/emit 面缺席或广播抛错 = warn 留痕零声明，不阻载 forge 激活；
 * 请求监听随 forge fiber 卸载级联摘除（cordis ctx.on 登记面，registerSpecTransitionDiag
 * 同款，不另收 disposer）。
 */
export function declareBuiltinExpertsRoot(ctx: HostCtx): void {
  const dir = bundledExpertsRoot()
  // 诊断面与广播同源（ctx.emit）——通道坏/缺席时 warn 自身会抛，包一层 fail-soft
  //（无第二诊断通道，静默不阻载；声明交付面本身已零生效）。
  const warnDiag = (message: string): void => {
    try {
      emitDiag(ctx, {
        event: 'forge-experts-register',
        level: 'warn',
        process: 'main',
        message,
      })
    } catch {
      // 诊断通道同源失败——静默
    }
  }
  if (dir === undefined) {
    warnDiag(
      '随包 experts/ 目录解析缺席——内置专家档案零声明（fail-soft 不阻载）',
    )
    return
  }
  if (typeof ctx.emit !== 'function') {
    warnDiag('ctx.emit 缺席——随包专家档案声明广播未发出（fail-soft 不阻载）')
    return
  }
  const emit = ctx.emit.bind(ctx) as unknown as PluginEventEmit
  const declare = (phase: string): void => {
    try {
      emitForgeExpertRootDeclared(emit, {
        pluginName: FORGE_BUNDLE_PACKAGE_NAME,
        dir,
      })
      emitDiag(ctx, {
        event: 'forge-experts-register',
        level: 'info',
        process: 'main',
        message: `随包内置专家档案声明广播完成（${phase}）：${dir}（登记与换代归 expert-squad 侧）`,
      })
    } catch (cause) {
      warnDiag(
        `专家档案声明广播失败——随包专家档案零登记（fail-soft 不阻载）：${String(cause)}`,
      )
    }
  }
  declare('启动')
  if (typeof ctx.on !== 'function') {
    warnDiag(
      'ctx.on 缺席——expert-roots-request 补发监听未挂接（expert-squad 后装场景零收敛）',
    )
    return
  }
  onForgeExpertRootsRequest(ctx.on.bind(ctx), () =>
    declare('roots-request 补发'),
  )
}

/** 宿主 ctx 窄面（cordis Context 结构子集——bail 同步问询 + diag emit） */
interface HostCtx {
  /**
   * 同步 bail 发射面（在场问询——emitForgePluginPresenceQuery 消费；缺席 = 问询通道
   * 降级，五成员全视缺席放行 + warn 留痕）。
   */
  bail?(event: string, payload: unknown): unknown
  /** 诊断发射面（diag/log 事件域——emitDiag 消费面） */
  emit(event: string, payload: unknown): unknown
  /** 宿主事件总线订阅面（在场问询应答监听 + spec 流转诊断/expert-roots-request 补发监听挂点；缺席 = 监听通道降级）——lib-api PluginEventOn 类型化形状（bug ddc4c3de） */
  readonly on?: PluginEventOn
  /** 宿主 effect 面（补偿监听 disposer 消费——cordis effect 契约，卸载级联摘除） */
  effect?(dispose: () => unknown): unknown
}

/**
 * 诊断落盘器装配（bug 2ba0579c）：挂为 `diag/log` 订阅者，warn 及以上写
 * `<home>/logs/diag-YYYYMMDD.jsonl`，卸载时经 ctx.effect 排空并注销。
 * 两种不挂的情形都走 console 兜底留痕（此刻诊断域还没有订阅者，emit 出去即死信）：
 * 宿主无订阅面、forge home 未配置。挂接后写失败只在落盘器内存计数（不反压业务）。
 * 挂接本身发一条 warn 诊断——它既是首条落盘行，也是「订阅者已到位」的自证。
 */
export function attachForgeDiagAppender(
  ctx: HostCtx,
  home: string | undefined,
): AttachedDiagAppender | undefined {
  if (typeof ctx.on !== 'function') {
    consoleDiagFallback(
      '[diag-appender] ctx.on 缺席（非 cordis 宿主）——诊断落盘器未挂接',
      'warn',
    )
    return undefined
  }
  if (home === undefined || home === '') {
    consoleDiagFallback(
      '[diag-appender] forge home 未配置——诊断落盘器未挂接（诊断将无持久留痕）',
      'warn',
    )
    return undefined
  }
  const onEvent = ctx.on // typeof 守卫收窄不进闭包，先取常量
  const attached = attachDiagAppender(
    (handler) =>
      onEvent(DIAG_EVENT, (payload) => handler(payload as DiagEventPayload)),
    {
      dir: join(home, 'logs'),
    },
  )
  if (typeof ctx.effect === 'function') {
    // cordis effect 契约：回调返回卸载时执行的 disposer（仓内既有挂接点同形）
    ctx.effect(() => () => attached.dispose())
  }
  emitDiag(ctx, {
    event: 'diag-appender',
    level: 'warn',
    message: `诊断落盘器已挂接：${join(home, 'logs')}（warn 及以上；级别门见 lib-diag appender）`,
    process: 'main',
  })
  return attached
}

/** 五成员问询名单（冲突报文指名——在场问询载荷 plugin 实参单源） */
const MEMBER_NAMES = [
  'project',
  'spec',
  'task-loop',
  'expert-squad',
  'knowledge',
] as const

/**
 * 在场守卫单件现查（AGENTS §1.6——检测永不缓存，每个消费点调用期求值）。
 *
 * 五成员逐个 bail 问询（forge/plugin-presence-query——被问方 apply 守卫段挂的应答
 * 监听按被问名字自证在场）：应答 { present: true } = 该成员已独立激活；无应答/劣形
 * 应答/监听方抛错 = 等同缺席（emitForgePluginPresenceQuery 归一 false）。互斥结论与
 * 改前一致：任一在场即名单收录、异常视同缺席、结果零 memoize——三铁律逐条满足。
 */
function memberPresence(ctx: HostCtx): string[] {
  const bail = ctx.bail
  if (typeof bail !== 'function') {
    emitDiag(ctx, {
      event: 'forge-presence-guard',
      level: 'warn',
      process: 'main',
      message:
        'ctx.bail 缺席（非 cordis 宿主）——在场问询通道降级，五成员全视缺席放行（不阻载 forge 激活）',
    })
    return []
  }
  const ask: PluginEventBail = bail.bind(ctx)
  return MEMBER_NAMES.filter((member) =>
    emitForgePluginPresenceQuery(ask, { plugin: member }),
  )
}

/**
 * spec 流转诊断监听（plugin-interaction-contract M1——architecture §4）：经 lib 类型化
 * 函数 onForgeSpecTransitioned 挂接 forge/spec-transitioned（emit 分发），把 spec 侧
 * SpecRepo.updateStatus 唯一合法写径收口发出的流转事件转写为一条 spec-transition info
 * 诊断（emitDiag 同径——AGENTS §7 禁 console）。载荷 slug/from/to 就地入 message
 * （DiagEventPayload 无自由扩展字段——AC「日志含 slug、from、to」以 message 承载）。
 * 事件只保证发出不保证送到：forge 未装载时该日志缺席、流转不受影响——持久记录以
 * spec 台账为准（丢失语义表裁决：不收敛）。事件总线缺席 = 监听通道降级，warn 留痕
 * 不阻载（诊断不静默）。
 */
export function registerSpecTransitionDiag(ctx: HostCtx): void {
  if (typeof ctx.on !== 'function') {
    emitDiag(ctx, {
      event: 'spec-transition',
      level: 'warn',
      process: 'main',
      message:
        'spec 流转诊断监听未挂接：宿主事件总线缺席（fail-soft 不阻载；流转持久记录以 spec 台账为准）',
    })
    return
  }
  // 绑定接收者形态（与仓内其它挂接点同款——方法脱接收者传入会丢 this 上下文形态一致性）
  const on = ctx.on.bind(ctx)
  onForgeSpecTransitioned(on, (payload) => {
    emitDiag(ctx, {
      event: 'spec-transition',
      level: 'info',
      process: 'main',
      message: `spec ${payload.specSlug} ${payload.from} → ${payload.to}`,
    })
  })
}

/**
 * forge apply（薄形态——聚合 Bundle/solo 双场景通用）：
 * 守卫段同步完成（挂在场问询应答监听 → 逐成员问询 → 裁决，全程不跨 await）→
 * 任一成员应答 present（solo 越装场景）即 forge-bundle-conflict error 留痕 +
 * throw loud-fail（INV-3——不静默共存）；五件全缺席（bundle 通道正常形态）即
 * forge-bundle-apply info 留痕确认激活。config 的 { home } 由诊断落盘器消费
 * （日志目录 = <home>/logs；forge-workbench 期 host 逻辑在此取用同一数据根）。
 */
export function apply(ctx: HostCtx, config: ForgeConfig = {}): void {
  // 守卫段 G①：挂在场问询应答监听（先于对成员的问询——按被问名字自证在场；
  // 监听随 forge fiber 卸载级联摘除，冲突 throw 即不留下应答面）。通道缺席 =
  // 降级 warn 不阻载（成员侧守卫随之把 forge 视缺席放行——越装防护降级诚实留痕）。
  // 落盘器先于守卫挂接（bug 2ba0579c）：守卫段自身的 error 诊断要有持久留痕。
  attachForgeDiagAppender(ctx, config.home)
  if (typeof ctx.on === 'function') {
    answerForgePluginPresenceQueries(ctx.on.bind(ctx), FORGE_PKG_SPECIFIER)
  } else {
    emitDiag(ctx, {
      event: 'forge-presence-guard',
      level: 'warn',
      process: 'main',
      message:
        'ctx.on 缺席（非 cordis 宿主）——在场问询应答监听未挂接（成员侧守卫将视 forge 缺席放行）',
    })
  }
  // 守卫段 G②：逐成员 bail 问询（同步——任一应答即冲突）
  const present = memberPresence(ctx)
  if (present.length > 0) {
    // INV-3 安装互斥（bug ef3e92ea）：solo 成员越装场景——loud-fail 拒载，不静默让位。
    emitDiag(ctx, {
      event: 'forge-bundle-conflict',
      level: 'error',
      process: 'main',
      message: `INV-3 安装互斥冲突：五件已独立激活（solo 越装场景），forge 聚合 bundle 拒绝激活：${present.join(',')}`,
    })
    throw new Error(
      `[INV-3] 安装互斥冲突：solo 成员已独立激活（${present.join(',')}），` +
        `forge 聚合 bundle 不得越装——请卸载 solo 包或改用 solo 通道`,
    )
  }
  // 随包内置专家档案声明广播（M2 experts 事件化——emit 缺席 fail-soft 不阻载）。
  declareBuiltinExpertsRoot(ctx)
  // spec 流转诊断监听（M1——architecture §4）：forge/spec-transitioned → spec-transition info 诊断。
  registerSpecTransitionDiag(ctx)
  emitDiag(ctx, {
    event: 'forge-bundle-apply',
    level: 'info',
    process: 'main',
    message: 'forge host 薄形态激活（五件经 bundle 六插行官方默认路径在场）',
  })
}
