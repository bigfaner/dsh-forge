// RPC DTO：结果信封（Interface 4 面的消费契约）。
// typed error 经 RPC 边界序列化为 RpcErrorPayload 随信封带内返回（Electron invoke 的拒绝
// 会抹平结构化对象，故错误不走 promise 拒绝而走信封——2.4 RPC 面机制消费本契约）。
// 定位铁律：纯类型，零逻辑零依赖。
import type { RpcErrorPayload } from '../errors.js'

/** RPC 成功信封（内部形态——外部消费面统一走 RpcResult） */
interface RpcOk<T> {
  ok: true
  data: T
}

/** RPC 失败信封（typed error 序列化形状） */
export interface RpcErr {
  ok: false
  error: RpcErrorPayload
}

/** 通道统一返回形状（web/src/rpc client 反序列化面） */
export type RpcResult<T> = RpcOk<T> | RpcErr
