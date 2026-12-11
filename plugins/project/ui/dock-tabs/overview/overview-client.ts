// 概览数据路单通路（T1-head——overview-dockkit-alignment）：头路（projects/stats）与
// bugs 列路均走 Typert 适配（官方宿主 forgeProjects/forgeDirs/forgeBugs namespace 可达；
// dsh-forge 集成态 apply 期 installForgeRemoteFace 同源装配同样命中——typert-transport
// 两宿主单通路注）。
// 旧 bugs 本地读缝（fix-20：本地 forgeBugs 经 preload transport window.dshForge.invoke
// 供数、Typert fail-soft 回落）随 preload 提供方退役删除——该 transport 在官方宿主上构造
// 期恒抛，bugs 读取恒走 Typert 回落分支，直走 Typert 行为等价。
import {
  createForgeRpcClient,
  type ForgeRpcClient,
  type ForgeTransport,
} from '../rpc-channels.js'
import {
  createForgeRpcClient as createTypertForgeRpcClient,
  type ForgeSpecsRpc,
} from '../../rpc.js'
import { typertTransport } from '../typert-transport.js'

/** 概览 transport（Typert 单通路） */
export function overviewTransport(): ForgeTransport {
  return typertTransport()
}

/** 概览 RPC client（概览 dock tab 族 makeClient 缺省真身——Typert 单通路） */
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
