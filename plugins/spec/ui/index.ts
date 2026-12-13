// @dsh-forge/spec — client face（浏览器半；scripts/plugin-bundle.mjs client 步按官方
// clientBundle 配方产出 dist/client.js，经 exports["./client"] 以 classic <script>
// 装载）。组合 cordis 插件形态（占位产物无 apply → 宿主 materialize 后
// `invalid plugin … received object` 装载失败——expert-squad/task-loop 同型判例）。
//
// forgeSpecs remote 贡献挂载（project/task-loop 正典配方承袭）：generator 产 forgeSpecs
// 贡献（./remote 投影）经 remote.$mount 进调用方 fiber，官方宿主 remote.namespaces 才
// 物化 forgeSpecs 条目——缺此段 = client 半 namespace 永不物化，概览 Spec 列表恒报
// forgeSpecs.list 面缺席。mount settle 三分支各发布一次页内终态锚；缺席/失败 fail-soft。
//
// SpecChip 插槽注册（forge-spec-command-ui 3——照官方 plan 客户端 dsh-client-ui-plan
// 的注册形态）：conversation.input.left 列表槽（官方 dsh-client-ui-conversation 声明，
// kind list——注册项必须带 id）注册 SpecChip，inject 闭包经 ctx.get('remote.commands')
// 执行 /forge-spec exit。注入名单由仅 remote 扩为 slots、remote、remote.commands
// （plan 客户端双注入形态——remote.commands 独立消费，不依赖 remote 对象子键形状）。
// type-only import 并入官方 declare module 扩充（commands 远端 namespace + SlotMap 槽
// 声明），零运行期依赖。
import type { Context } from '@deepseek-ai/cordis'
import type { ClientRemote } from '@deepseek-ai/dsh-api-gateway/client'
import type {} from '@deepseek-ai/dsh-commands/remote'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { SlotRegistry } from '@deepseek-ai/dsh-client-ui-renderer/client'
import type { TypertRemoteNamespaceMap } from '@deepseek-ai/dsh-typert-protocol'
import { SessionId } from '@deepseek-ai/dsh-session/types'
import { SpecChip } from './spec-chip.js'

import { TYPERT_REMOTE } from '../dist/typert.remote-client.js'

/** forgeSpecs 贡献 = 官方 generator 产出的 Host-for-Client Remote 投影本体（./remote 投影）。 */
export const FORGE_SPECS_REMOTE_CONTRIBUTION = TYPERT_REMOTE

/** mount settled 页内终态锚（apply 的 $mount 三分支各发布一次；竞速分类钉）。 */
export const FORGE_SPECS_MOUNT_SETTLED_ANCHOR_KEY =
  '__dshForgeSpecRemoteMountSettled'

declare global {
  var __dshForgeSpecRemoteMountSettled: true | undefined
}

export function markForgeSpecRemoteMountSettled(): void {
  globalThis.__dshForgeSpecRemoteMountSettled = true
}

type SpecClientRemote = Pick<ClientRemote, '$mount'>
type SpecSlotsRegistry = Pick<SlotRegistry, 'inject' | 'register'>
type SpecCommandsRemote = TypertRemoteNamespaceMap['commands']

/** client 插件 ctx 消费面（官方服务按官方类型投影消费——必需服务静态 inject 声明）。 */
export interface SpecClientContext {
  readonly remote?: SpecClientRemote
  readonly slots?: SpecSlotsRegistry
  /** 可选服务类型化懒查入口（'remote.commands' 消费缝——退出指令执行时点现查）。 */
  readonly get?: Pick<Context, 'get'>['get']
}

const specClient = {
  /** cordis 装载契约：消费服务注入边声明（slots——插槽注册面；remote——$mount 挂载面；remote.commands——退出指令执行面）。 */
  inject: ['slots', 'remote', 'remote.commands'] as string[],
  /** 官方组合正门：materialize 后由宿主调用；返回值铁律 = undefined。 */
  apply(ctx: SpecClientContext): void {
    try {
      const remote = ctx.remote
      if (remote !== undefined && typeof remote.$mount === 'function') {
        void Promise.resolve(remote.$mount(FORGE_SPECS_REMOTE_CONTRIBUTION))
          .then(() => {
            markForgeSpecRemoteMountSettled()
            console.info(
              '[dsh-forge/spec] forgeSpecs remote contribution mounted',
            )
          })
          .catch((error) => {
            markForgeSpecRemoteMountSettled()
            console.warn(
              '[dsh-forge/spec] forgeSpecs remote contribution mount failed——调用期诚实降级',
              error,
            )
          })
      } else {
        markForgeSpecRemoteMountSettled()
        console.warn(
          '[dsh-forge/spec] ctx.remote.$mount absent——forgeSpecs 贡献不挂载（诚实降级）',
        )
      }
      // SpecChip 插槽注册段（ui-plan conversation.input.plan 同型——slots.inject 进调用
      // 方 fiber，unmount 撤回随包 fiber 生命周期级联；list 槽注册项带 id）。
      const slots = ctx.slots
      if (
        slots !== undefined &&
        typeof slots.inject === 'function' &&
        typeof slots.register === 'function'
      ) {
        slots.inject('conversation.input.left', () =>
          slots.register(
            {
              name: 'conversation.input.left',
              id: '@dsh-forge/spec',
              inject: (sessionId: string): SpecChipInjected => ({
                onExit: () =>
                  executeForgeSpecExit(
                    () =>
                      ctx.get?.('remote.commands') as
                        | SpecCommandsRemote
                        | undefined,
                    sessionId,
                  ),
              }),
            },
            SpecChip,
          ),
        )
      } else {
        console.warn(
          '[dsh-forge/spec] ctx.slots absent——SpecChip 不注册（诚实降级）',
        )
      }
    } catch (error) {
      markForgeSpecRemoteMountSettled()
      console.warn(
        '[dsh-forge/spec] forgeSpecs remote mount seam failed——调用期诚实降级',
        error,
      )
    }
  },
}

/** /forge-spec exit → M2 退出路径；commands 服务 execute 调用时点现查（AGENTS 在场性纪律）。 */
function executeForgeSpecExit(
  readCommands: () => SpecCommandsRemote | undefined,
  sessionId: string,
): Promise<RemoteResultOf | undefined> {
  const commands = readCommands()
  if (typeof commands?.execute !== 'function') {
    console.warn(
      '[dsh-forge/spec] ctx.remote.commands absent——/forge-spec exit 不执行（诚实降级）',
    )
    return Promise.resolve(undefined)
  }
  return Promise.resolve(
    commands.execute(SessionId(sessionId), '/forge-spec exit', []),
  )
}

type RemoteResultOf = Awaited<ReturnType<SpecCommandsRemote['execute']>>

type SpecChipInjected = {
  readonly onExit: () => Promise<RemoteResultOf | undefined>
}

/**
 * 装载器正门（client-modules 装载契约）：materialize 后的 module.exports 项本身为
 * cordis 插件面——esbuild CJS namespace 会丢 `inject` 声明，default 导出经
 * unwrapExports 还原插件对象本体。
 */
export { specClient }
export default specClient
export const apply = specClient.apply.bind(specClient)
export type { Envelope, Result } from '@dsh-forge/lib-util/result'
