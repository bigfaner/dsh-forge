// 跨插件贯通用例公共装配夹具（plugin-interaction-contract M4）：把多个真实插件装到同一个
// 真实 cordis Context 上。写法照搬 plugins/task-loop/tests/assembly/spec-start-wiring.test.ts
// 的 mountPlugins 与 plugins/spec/tests/assembly/spec-query-events.integration.test.ts 的
// mountBoth（二者均为测试文件内局部函数，无可导出夹具，本文件为新写非复用）。
// 边界：只注入官方服务假体（tools / systemPrompt / workspaceRegistry / sessionProjections /
// agents / webServer / commands——两插件的宿主注入缝名单），不注入任何跨插件键；事件面与
// 反射面 = cordis 本体真实现；保留各插件 fiber 句柄供卸载。跨插件协作一律走 cordis 官方面
// （reflect.provide / on / emit / serial），由各用例自行驱动与断言。
// 任务 5（时序与降级用例）扩展：specInstall: 'deferred' —— spec 域服务照常装配（seed/断言面），
// spec 插件本体延后经 mountSpecLater() 装（监听方晚于发射方注册的时序用例装配形态）；
// onCtx —— Context 创建后、插件装配前的钩子（测试侧对 ctx 通道面做记录型包装的注入位，
// 只包装不替换语义）。
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

import specPlugin from '../../plugins/spec/host/index.js'
import {
  assembleSpecServices,
  type SpecAssembly,
} from '../../plugins/spec/host/assembly/default-assembly.js'
import taskLoopPlugin from '../../plugins/task-loop/host/index.js'

export type ToolDef = {
  readonly name: string
  execute: (a: unknown, e: unknown) => Promise<unknown>
}

type CtxFace = {
  reflect: { provide: (name: string, value?: unknown) => unknown }
  plugin: (p: unknown, config?: unknown) => Promise<unknown>
  dispose?: () => Promise<void>
}

export type Mounted = {
  /** 被测项目根（隔离临时 git 仓库） */
  root: string
  /** 装载两插件的同一个真实 cordis Context */
  ctx: CtxFace
  /** 各插件装配 fiber 句柄（ctx.plugin 返回的 thenable，供等待/卸载） */
  fibers: { spec?: Promise<unknown>; taskLoop: Promise<unknown> }
  /** 两插件注册的全部工具定义（经官方 tools 注入缝捕获） */
  registered: ToolDef[]
  /** 按工具名索引 */
  byName: Map<string, ToolDef>
  /** spec 域服务（直连域装配，seed/断言用；withSpec=false 时为 undefined） */
  specs?: SpecAssembly['specs']
  /** 卸载：ctx.dispose + spec 域服务释放 */
  /** 记录型会话 append（agents 注入缝——写会话事件的断言面） */
  handoffAppends: Array<{ sessionId: string; type: string }>
  /** spec 插件延后装（specInstall: 'deferred' 时在案——监听方晚于发射方注册） */
  mountSpecLater?: () => Promise<void>
  dispose: () => Promise<void>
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
export function execOf(cwd: string): unknown {
  return { agent: { session: { id: 's1', header: { cwd } } } }
}

/**
 * 真实 cordis Context 公共装配：spec + task-loop 两真实插件装同一 root。
 * withSpec=false 只装 task-loop（覆盖提供方缺席的丢失语义用例）。
 * specInstall='deferred'：spec 域服务照常装配（seed/断言面在案），spec 插件本体延后经
 * mountSpecLater() 装（时序用例——监听方晚于发射方注册）。
 * cordis 取自 plugins/spec 自带依赖（仓根 node_modules 无 @deepseek-ai/cordis——
 * mountBoth 先例同径：显式指向插件 node_modules 内的 cordis 入口）。
 */
export async function mountPlugins(
  options: {
    withSpec?: boolean
    specInstall?: 'immediate' | 'deferred'
    onCtx?: (ctx: CtxFace) => void
  } = {},
): Promise<Mounted> {
  const withSpec = options.withSpec !== false
  const deferSpec = options.specInstall === 'deferred'
  const root = initGitRoot()
  const specHome = mkdtempSync(join(tmpdir(), 'cross-plugin-spec-home-'))
  const loopHome = mkdtempSync(join(tmpdir(), 'cross-plugin-loop-home-'))
  tempRoots.push(specHome, loopHome)
  const specConfig = {
    home: join(specHome, 'home'),
    dbFile: join(specHome, 'spec.db'), // 文件形——直连域装配 seed 与被装插件同库
    resolveWsPath: (projectKey: string) => join(specHome, 'ws', projectKey),
  }
  const specServices =
    withSpec || deferSpec ? assembleSpecServices(specConfig)! : undefined

  const cordisUrl = pathToFileURL(
    resolve('./plugins/spec/node_modules/@deepseek-ai/cordis/lib/index.js'),
  ).href
  const { Context } = (await import(cordisUrl)) as {
    Context: new () => CtxFace
  }
  const ctx = new Context()
  options.onCtx?.(ctx)

  // 宿主注入缝假体（只注入官方服务面——不注入任何跨插件键；残余跨插件 provide 会掩盖
  // 「缺席可加载」回归，贯通用例的接线一律走 cordis 事件/serial 官方面）
  const registered: ToolDef[] = []
  ctx.reflect.provide('tools', {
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
  ctx.reflect.provide('webServer', {})
  ctx.reflect.provide('commands', {
    layers: {},
    register(this: { layers?: unknown }) {
      if (this.layers === undefined) throw new TypeError('receiver lost')
      return () => {}
    },
  })

  const installSpec = (): Promise<unknown> =>
    ctx.plugin(specPlugin as never, specConfig)
  const fiberSpec = withSpec && !deferSpec ? installSpec() : undefined
  const fiberLoop = ctx.plugin(taskLoopPlugin as never, {
    home: loopHome,
    dbFile: ':memory:',
  })
  const fibers: Mounted['fibers'] = { taskLoop: fiberLoop }
  if (fiberSpec !== undefined) fibers.spec = fiberSpec
  await Promise.all([...(fiberSpec ? [fiberSpec] : []), fiberLoop])
  // 让装配期投递的微任务排空（两先例同径：tick 一拍）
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
    /** spec 插件延后装（监听方晚于发射方注册的时序用例装配形态） */
    mountSpecLater: deferSpec
      ? async () => {
          const fiber = installSpec()
          fibers.spec = fiber
          await fiber
          await new Promise((r) => setTimeout(r, 0))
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
