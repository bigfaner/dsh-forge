// 概览数据路双宿主收口（T1-head——overview-dockkit-alignment）：
//   头路（projects/stats）= Typert 适配单通路（官方宿主 forgeProjects/forgeDirs
//   namespace 可达；dsh-forge 集成态 apply 期 installForgeRemoteFace 同源装配同样命中——
//   typert-transport 两宿主单通路注）。preload transport（window.dshForge.invoke）官方宿主
//   构造期即抛——头数据路不再依赖 preload 通道。
//   bugs 列路保留 fix-20 本地读缝（dsh-forge host 本地 forgeBugs 供数缝单源；本地缝不可达
//   时 Typert fail-soft 回落——原语义不动）。
import { BUGS_CHANNELS } from '@dsh-forge/lib-api/channels'
import {
  createForgeRpcClient,
  preloadTransport,
  type ForgeRpcClient,
  type ForgeTransport,
} from '../rpc-channels.js'
import {
  createForgeRpcClient as createTypertForgeRpcClient,
  type ForgeSpecsRpc,
} from '../../rpc.js'
import { typertTransport } from '../typert-transport.js'

/** 概览 transport（头路 = Typert 单通路；bugs 列路 = 本地 forgeBugs 缝 + Typert fail-soft 回落） */
export function overviewTransport(): ForgeTransport {
  const typert = typertTransport()
  let preload: ForgeTransport | undefined
  const preloadOf = (): ForgeTransport => (preload ??= preloadTransport())
  return async (channel, payload) => {
    if (channel !== BUGS_CHANNELS.list) return typert(channel, payload)
    try {
      return await preloadOf()(channel, payload)
    } catch {
      // 本地缝不可达（通道缺席/宿主 preload 缺席）——Typert 可选加速回落（fail-soft）
      return typert(channel, payload)
    }
  }
}

/** 概览 RPC client（概览 dock tab 族 makeClient 缺省真身——头路 Typert + bugs 本地读缝） */
export function overviewRpcClientFactory(): ForgeRpcClient {
  return createForgeRpcClient(overviewTransport())
}

/**
 * 概览 spec 列路数据源（G3 spec 子 tab——forgeSpecs Typert namespace 单门，rpc.ts createForgeRpcClient
 * specs 切片）。失败两支分叉归消费面（spec-tab）：spec 插件缺席 = typed 拒绝（RpcClientError）→
 * 错误条；projectId 身份未解析（host 半 ws null）= ok([]) → 静默空态。
 */
export function overviewSpecsRpcFactory(): ForgeSpecsRpc {
  return createTypertForgeRpcClient().specs
}
