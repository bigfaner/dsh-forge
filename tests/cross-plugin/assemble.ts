// 跨插件贯通用例公共装配夹具（plugin-interaction-contract M4）：把多个真实插件装到同一个
// 真实 cordis Context 上。写法照搬 plugins/task-loop/tests/assembly/spec-start-wiring.test.ts
// 的 mountPlugins 与 plugins/spec/tests/assembly/spec-query-events.integration.test.ts 的
// mountBoth（二者均为测试文件内局部函数，无可导出夹具，本文件为新写非复用）。
// 边界：只注入官方服务假体（tools / systemPrompt / workspaceRegistry / sessionProjections /
// agents / webServer / commands——既有两方的宿主注入缝名单；expert-squad 另补 connection /
// subagents / skills / agentPresets——其 inject 名单），不注入任何跨插件键；事件面与
// 反射面 = cordis 本体真实现；保留各插件 fiber 句柄供卸载。跨插件协作一律走 cordis 官方面
// （reflect.provide / on / emit / serial），由各用例自行驱动与断言。
// 任务 5（时序与降级用例）扩展：specInstall: 'deferred' —— spec 域服务照常装配（seed/断言面），
// spec 插件本体延后经 mountSpecLater() 装（监听方晚于发射方注册的时序用例装配形态）；
// onCtx —— Context 创建后、插件装配前的钩子（测试侧对 ctx 通道面做记录型包装的注入位，
// 只包装不替换语义）。
// 任务 6.1（多方可装载扩展——bug 9fb7496c 握手贯通）：装载面由 spec + task-loop 两方扩到
// 多方——parties.{expertSquad,project,forge} 即装、deferredParties 经 mountPartyLater()
// 延后装（消费方先装/声明方先装两种装载顺序用例的装配形态）；task-loop 亦可延后
// （taskLoopInstall: 'deferred' + mountTaskLoopLater()）。装载序钉死「声明方先装」：
// spec 即装时先 await spec fiber 再启动 task-loop（两序收敛本由请求广播承担，顺序钉死
// 使「声明方先装」用例字面成立）。forge 参与方带 INV-3 安装互斥（其守卫问询五成员），
// 只可在五成员全缺席的 ctx 单独装载（withSpec=false 且 task-loop 延后/不装的形态）。
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

import specPlugin from '../../plugins/spec/host/index.js'
import { taskCardsFaceOf } from '../../plugins/spec/host/assembly/task-cards-face.js'
import {
  assembleSpecServices,
  type SpecAssembly,
} from '../../plugins/spec/host/assembly/default-assembly.js'
import taskLoopPlugin from '../../plugins/task-loop/host/index.js'
import type { ToolArgValue } from '../../plugins/task-loop/host/tools/args.js'
import type { WireValue } from '@dsh-forge/lib-api/plugin-events'

/** tool 执行上下文（官方 ToolRunContext 会话子面——execOf 夹具同形） */
export interface ToolExecFace {
  readonly agent?: {
    readonly session?: {
      readonly id: string
      readonly header: { readonly cwd: string }
    }
  }
}

export type ToolDef = {
  readonly name: string
  execute(args: ToolArgValue, exec: ToolExecFace): Promise<ToolArgValue>
}

/** 可装载参与方（两方之外的新增面——expert-squad / project / forge） */
export type PartyName = 'expertSquad' | 'project' | 'forge'

/** task-loop config 测试注入键子集（dir-keys-handshake 组合根注入面） */
export interface TaskLoopTestConfig {
  tasksHome?: string
  resolveWsPath?: (projectKey: string) => string
  resolveWsPathAsync?: () => Promise<string>
}

/**
 * 新增参与方宿主源路径（相对检出根——动态 import 计算说明符用）。三参与方宿主经运行期
 * 计算说明符动态装载、不进静态 import 图：各插件宿主对 cordis Context 的 declare module
 * 增充（experts / workspaceRegistry 等具名服务）单程序并编时互斥冲突（TS2717/TS2353——
 * 各插件增强文件按自有 tsconfig 各自收录，仓内从未单程序并编）。跨插件协作在运行期走
 * cordis 官方面（事件/reflect），类型面隔离不影响贯通语义；spec 与 task-loop 维持既有
 * 静态 import（两方并编已既有先例）。
 */
const PARTY_HOST_OF: Record<PartyName, string> = {
  expertSquad: 'expert-squad/host/index.js',
  project: 'project/host/index.js',
  forge: 'forge/host/index.js',
}

const tempRoots: string[] = []

/** 测试收尾：清理本轮全部临时目录（Windows 句柄延迟释放 EPERM 不炸测试——best-effort） */
export function cleanupTempRoots(): void {
  for (const root of tempRoots.splice(0)) {
    try {
      rmSync(root, {
        recursive: true,
        force: true,
        maxRetries: 3,
        retryDelay: 200,
      })
    } catch {
      // best-effort
    }
  }
}

/** 隔离临时 git 仓库根（init + 空提交——spec/task-loop 域服务依赖 git 仓库形态） */
export function initGitRoot(prefix = 'cross-plugin-'): string {
  const root = mkdtempSync(join(tmpdir(), prefix))
  tempRoots.push(root)
  const git = (args: string[], cwd: string) =>
    execFileSync('git', args, { cwd, encoding: 'utf8' })
  git(['init', '-b', 'main'], root)
  git(['config', 'user.email', 't@t'], root)
  git(['config', 'user.name', 't'], root)
  git(['commit', '--allow-empty', '-m', 'init'], root)
  return root
}

/** 工具 execute 的会话参数（cwd 指向被测根） */
export function execOf(cwd: string): ToolExecFace {
  return { agent: { session: { id: 's1', header: { cwd } } } }
}

/** 插件 fiber 句柄（ctx.plugin 返回的 thenable——可 await、可 dispose 卸载） */
export type FiberHandle = { dispose(): Promise<void> }

type CtxFace = {
  reflect: { provide(name: string, value?: WireValue): () => void }
  /** cordis plugin 装载面（真实插件与动态 import 的宿主形状同为 WireValue 承接） */
  plugin(p: WireValue, config?: WireValue): Promise<FiberHandle> & FiberHandle
  /** cordis serial 发射面（官方 Context 混入——跨插件查询事件发射缝；宽面同形） */
  serial(name: string, ...args: WireValue[]): Promise<WireValue>
  /** cordis bail 发射面（官方 Context 混入——跨插件事件 bail 缝） */
  bail(name: string, payload: WireValue): WireValue
  /** cordis emit 发射面（官方 Context 混入——告知档同步派发，记录型包装注入缝） */
  emit(name: string, ...args: WireValue[]): void
  /** cordis on 挂接面（官方 Context 混入——监听方按事件域自行收窄载荷） */
  on(name: string, listener: (...args: WireValue[]) => WireValue): () => boolean
  dispose?: () => Promise<void>
}

/** experts 服务测试探针子面（expert-squad 经官方 reflect.provide('experts') 提供） */
export type ExpertsProbeService = {
  list(opts?: { includeDisabled?: boolean }): readonly {
    instanceId: string
    sourcePath?: string
  }[]
}

export type Mounted = {
  /** 被测项目根（隔离临时 git 仓库） */
  root: string
  /** 装载各参与方的同一个真实 cordis Context */
  ctx: CtxFace
  /** 各插件装配 fiber 句柄（供等待/卸载；taskLoop 延后装时初始为占位 promise，随
   *  mountTaskLoopLater() 完成 resolve——占位仅承 await 语义，非真实 fiber 句柄） */
  fibers: {
    spec?: Promise<FiberHandle>
    taskLoop: Promise<FiberHandle>
    expertSquad?: Promise<FiberHandle>
    project?: Promise<FiberHandle>
    forge?: Promise<FiberHandle>
  }
  /** 各参与方注册的全部工具定义（经官方 tools 注入缝捕获） */
  registered: ToolDef[]
  /** 按工具名索引 */
  byName: Map<string, ToolDef>
  /** spec 域服务（直连域装配，seed/断言用；withSpec=false 时为 undefined） */
  specs?: SpecAssembly['specs']
  /** 卸载：ctx.dispose + spec 域服务释放 */
  /** 记录型会话 append（agents 注入缝——写会话事件的断言面） */
  handoffAppends: Array<{ sessionId: string; type: string }>
  /** spec 插件延后装（specInstall: 'deferred' 时在案——监听方晚于发射方注册）；
   *  可重复调用（卸载撤回用例的撤回-重载闭环） */
  mountSpecLater?: () => Promise<FiberHandle>
  /** task-loop 延后装（taskLoopInstall: 'deferred' 时在案） */
  mountTaskLoopLater?: () => Promise<FiberHandle>
  /** 参与方延后装（deferredParties 列出的参与方——消费方先装/声明方先装两序用例） */
  mountPartyLater?: (party: PartyName) => Promise<FiberHandle>
  /** experts 服务取数口（expertSquad 参与方在案——registry 真值断言面） */
  experts?: () => ExpertsProbeService
  dispose: () => Promise<void>
}

/**
 * 真实 cordis Context 公共装配：spec + task-loop 两真实插件装同一 root，另可装载
 * expert-squad / project / forge 参与方（parties 即装、deferredParties 延后装）。
 * withSpec=false 只装 task-loop（覆盖提供方缺席的丢失语义用例）。
 * specInstall='deferred'：spec 域服务照常装配（seed/断言面在案），spec 插件本体延后经
 * mountSpecLater() 装（时序用例——监听方晚于发射方注册）。
 * taskLoopInstall='deferred'：task-loop 延后经 mountTaskLoopLater() 装（消费方先装顺序）。
 * cordis 取自 plugins/spec 自带依赖（仓根 node_modules 无 @deepseek-ai/cordis——
 * mountBoth 先例同径：显式指向插件 node_modules 内的 cordis 入口）。
 */
export async function mountPlugins(
  options: {
    withSpec?: boolean
    specInstall?: 'immediate' | 'deferred'
    taskLoopInstall?: 'immediate' | 'deferred'
    /** task-loop config 追加项（如 resolveWsPathAsync——测试侧组合根注入面） */
    taskLoopConfig?: TaskLoopTestConfig
    /** 参与方即装（与 spec/task-loop 同批装载） */
    parties?: { expertSquad?: boolean; project?: boolean; forge?: boolean }
    /** 参与方延后装（经 mountPartyLater 逐个装——两序用例的装载顺序控制面） */
    deferredParties?: PartyName[]
    onCtx?: (ctx: CtxFace) => void
  } = {},
): Promise<Mounted> {
  const withSpec = options.withSpec !== false
  const deferSpec = options.specInstall === 'deferred'
  const deferLoop = options.taskLoopInstall === 'deferred'
  const wantExpertSquad =
    options.parties?.expertSquad === true ||
    options.deferredParties?.includes('expertSquad') === true
  const root = initGitRoot()
  const specHome = mkdtempSync(join(tmpdir(), 'cross-plugin-spec-home-'))
  const loopHome = mkdtempSync(join(tmpdir(), 'cross-plugin-loop-home-'))
  tempRoots.push(specHome, loopHome)

  const cordisUrl = pathToFileURL(
    resolve('./plugins/spec/node_modules/@deepseek-ai/cordis/lib/index.js'),
  ).href
  const { Context } = (await import(cordisUrl)) as {
    Context: new () => CtxFace
  }
  const ctx = new Context()
  options.onCtx?.(ctx)

  const specConfig = {
    home: join(specHome, 'home'),
    dbFile: join(specHome, 'spec.db'), // 文件形——直连域装配 seed 与被装插件同库
    resolveWsPath: (projectKey: string) => join(specHome, 'ws', projectKey),
    // 删除守卫取数缝（spec-discard-and-delete——生产闭包经真实 serial 查询事件走
    // task-loop 应答；被装 spec 插件本体在 index.ts 装配位另行注入同一闭包形态）
    taskCardsOf: taskCardsFaceOf(ctx),
  }
  const specServices =
    withSpec || deferSpec ? assembleSpecServices(specConfig)! : undefined

  // experts 服务捕获（expertSquad 参与方在案——provide 包装只记录不替换语义，
  // registry 真值断言口与 expert-roots-handshake-cordis.integration.test.ts 同配方）
  let expertsService: ExpertsProbeService | undefined
  if (wantExpertSquad) {
    const originalProvide = ctx.reflect.provide.bind(ctx.reflect)
    ctx.reflect.provide = (name: string, value?: WireValue): (() => void) => {
      if (name === 'experts') expertsService = value as ExpertsProbeService
      return originalProvide(name, value)
    }
  }

  // 宿主注入缝假体（只注入官方服务面——不注入任何跨插件键；残余跨插件 provide 会掩盖
  // 「缺席可加载」回归，贯通用例的接线一律走 cordis 事件/serial 官方面）
  const registered: ToolDef[] = []
  ctx.reflect.provide('tools', {
    // schemas 读缝替身（无参 = 全局单层视图，官方 dsh-tools 语义——tool-family 的
    // globalToolNames 探针消费；tools 为必要依赖硬声明后直取成员，夹具须以替身装配）
    schemas: () => [],
    register: (definition: ToolDef) => {
      registered.push(definition)
      return () => {
        const at = registered.indexOf(definition)
        if (at >= 0) registered.splice(at, 1)
      }
    },
  })
  ctx.reflect.provide('systemPrompt', { section: () => [] })
  ctx.reflect.provide('workspaceRegistry', {})
  ctx.reflect.provide('sessionProjections', {
    register: async () => ({
      stateOf: () => ({ chainId: null, slugs: [], done: [], open: false }),
    }),
  })
  // agents 注册表假体（官方注入缝——会话 append 走记录型替身）
  const handoffAppends: Array<{ sessionId: string; type: string }> = []
  ctx.reflect.provide('agents', {
    get: (sessionId: string) => ({
      session: {
        header: { origin: 'main' },
        append: (type: string) => {
          handoffAppends.push({ sessionId, type })
        },
      },
    }),
  })
  ctx.reflect.provide('commands', {
    layers: {},
    register(this: { layers?: Record<string, never> }) {
      if (this.layers === undefined) throw new TypeError('receiver lost')
      return () => {}
    },
  })
  // expert-squad 注入缝假体（其 inject 名单余量——connection/subagents/skills/agentPresets，
  // 全为官方服务面；storage 缺席 = 既定内存降级路径）
  if (wantExpertSquad) {
    ctx.reflect.provide('connection', { fetch: { register: () => {} } })
    ctx.reflect.provide('subagents', {})
    ctx.reflect.provide('skills', {})
    ctx.reflect.provide('agentPresets', {})
  }

  const installSpec = (): Promise<FiberHandle> & FiberHandle =>
    ctx.plugin(specPlugin, specConfig)
  const fiberSpec = withSpec && !deferSpec ? installSpec() : undefined
  // 装载序钉「声明方先装」：spec 即装时先等 spec fiber 落座再启动 task-loop
  if (fiberSpec !== undefined) await fiberSpec

  const loopConfig = {
    home: loopHome,
    dbFile: ':memory:',
    ...(options.taskLoopConfig ?? undefined),
  }
  const installLoop = (): Promise<FiberHandle> & FiberHandle =>
    ctx.plugin(taskLoopPlugin, loopConfig)
  // 延后装形态：占位 promise 只承 await 语义（mountTaskLoopLater 完成时 resolve），
  // 非真实 fiber 句柄——真实句柄经 mountTaskLoopLater 返回值交付
  let resolveLoopFiber!: (value: Promise<FiberHandle>) => void
  const fiberLoop: Promise<FiberHandle> = deferLoop
    ? new Promise<FiberHandle>((r) => {
        resolveLoopFiber = r
      })
    : installLoop()
  if (!deferLoop) await fiberLoop

  // 参与方配置（各自隔离临时 home——project db 与 forge home 不落真实数据）
  const partyHomes = new Map<PartyName, string>()
  const partyHomeOf = (party: PartyName): string => {
    let home = partyHomes.get(party)
    if (home === undefined) {
      home = mkdtempSync(join(tmpdir(), `cross-plugin-${party}-home-`))
      partyHomes.set(party, home)
      tempRoots.push(home)
    }
    return home
  }
  const partyHostUrlOf = (party: PartyName): string =>
    pathToFileURL(resolve('./plugins/' + PARTY_HOST_OF[party])).href
  const installParty = async (party: PartyName): Promise<FiberHandle> => {
    // 计算说明符动态 import（TS 不静态收录目标模块——增强冲突隔离，见 PARTY_HOST_OF 注）
    const mod = (await import(partyHostUrlOf(party))) as {
      default?: WireValue
      apply?: WireValue
    }
    const host = mod.default ?? mod
    if (party === 'expertSquad')
      return ctx.plugin(host, { name: 'expert-squad' })
    if (party === 'project')
      return ctx.plugin(host, {
        home: partyHomeOf('project'),
        dbFile: join(partyHomeOf('project'), 'project.db'),
      })
    // forge：INV-3 互斥守卫在 apply 同步段——五成员全缺席的 ctx 才可装载（文件头注释）
    return ctx.plugin(
      { apply: mod.apply ?? host },
      {
        home: partyHomeOf('forge'),
      },
    )
  }

  const fibers: Mounted['fibers'] = { taskLoop: fiberLoop }
  if (fiberSpec !== undefined) fibers.spec = fiberSpec
  const immediateParties = (
    ['expertSquad', 'project', 'forge'] as const
  ).filter((p) => options.parties?.[p] === true)
  for (const party of immediateParties) {
    const fiber = installParty(party)
    fibers[party] = fiber
    await fiber
  }
  await new Promise((r) => setTimeout(r, 0))

  return {
    root,
    ctx,
    fibers,
    registered,
    byName: new Map(registered.map((t) => [t.name, t])),
    specs: specServices?.specs,
    /** 记录型会话 append（agents 注入缝——跨插件写会话事件的断言面） */
    handoffAppends,
    /** spec 插件延后装（监听方晚于发射方注册的时序用例装配形态）；可重复调用（重载闭环） */
    mountSpecLater: deferSpec
      ? async () => {
          const fiber = installSpec()
          fibers.spec = fiber
          await fiber
          await new Promise((r) => setTimeout(r, 0))
          return fiber
        }
      : undefined,
    /** task-loop 延后装（消费方先装顺序——占位 promise 随真实落座 resolve） */
    mountTaskLoopLater: deferLoop
      ? async () => {
          const fiber = installLoop()
          fibers.taskLoop = fiber
          resolveLoopFiber(fiber)
          await fiber
          await new Promise((r) => setTimeout(r, 0))
          return fiber
        }
      : undefined,
    /** 参与方延后装（deferredParties 列出的参与方） */
    mountPartyLater:
      options.deferredParties !== undefined &&
      options.deferredParties.length > 0
        ? async (party: PartyName) => {
            const fiber = installParty(party)
            fibers[party] = fiber
            await fiber
            await new Promise((r) => setTimeout(r, 0))
            return fiber
          }
        : undefined,
    /** experts 服务取数口（registry 真值断言面——expertSquad 参与方在案） */
    experts: wantExpertSquad
      ? () => {
          if (expertsService === undefined)
            throw new Error('experts 服务未 provide（expert-squad 未装载）')
          return expertsService
        }
      : undefined,
    dispose: async () => {
      try {
        await ctx.dispose?.()
      } catch {
        // 卸载 fail-soft
      }
      specServices?.dispose()
    },
  }
}
