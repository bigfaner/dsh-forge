// remote-envelope —— 官方 Typert remote 应答信封解包（跨插件单源——client 半消费点族）：
// 官方 remote 方法应答 = RemoteResult 判别联合 `{ok:true, value:T} | {ok:false}`，client
// 半逐点消费时必须解包（先例族：expert-squad model-catalog / config-jump listBundles
// 判例；project/task-loop rpc.ts 为完整传输层自持投影，不属本件消费面）。
// 浏览器安全（纯判别窄化——零 node 依赖，client bundle esbuild 内联）。

/** ok 信封（官方 RemoteResult 成功支形状）。 */
export interface RemoteEnvelopeOk<T> {
  readonly ok: true
  readonly value: T
}

export interface RemoteEnvelopeErr {
  readonly ok: false
}

/** 官方 RemoteResult 信封判别联合（T = 成功支载荷类型）。 */
export type RemoteEnvelope<T> = RemoteEnvelopeOk<T> | RemoteEnvelopeErr

/**
 * 信封解包：`{ok:true, value}` → value；null/undefined/`ok:false` = undefined。
 * 非信封不透传（调用方传错形状 = undefined——fail-soft 归调用方兜底语义）。
 */
export function remoteValueOf<T>(
  envelope: RemoteEnvelope<T> | null | undefined,
): T | undefined {
  return envelope !== null && envelope !== undefined && envelope.ok === true
    ? envelope.value
    : undefined
}
