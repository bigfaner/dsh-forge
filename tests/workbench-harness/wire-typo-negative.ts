// 拼错方法名负样例（wire-captures 对账伴生）：方法名不在增广键内的编译面行为实测——
// 调用点宽面回退不编译红（方法名落机械宽面，bug 2a31f569），出参消费点以 unknown
// 形态编译红（TS18046）。负样例钉在消费点：本指令当前恒有错误（拼错回退宽面出参
// unknown）；方法名收敛修复落地后调用点转红、消费点错误消失，本指令失效（tsc 报
// unused directive）应随修复一并移除。
import { createForgeRpcCore } from '../../lib/ui/src/rpc-core.js'
import type { ForgeNamespaceFaceLike } from '../../lib/ui/src/forge-remote-namespaces.js'

// 索引签名以 mapped type 形态声明（满足 ForgeTypedRemoteFace 约束）
export type Face = { readonly forgeSpecs?: ForgeNamespaceFaceLike } & {
  readonly [Ns in string]?: ForgeNamespaceFaceLike | undefined
}

const core = createForgeRpcCore<Face>({
  faceAnchorKey: 'x',
  mountSettledAnchorKey: 'y',
  logPrefix: 't',
})

export const typoCall = core.invokeRemote('forgeSpecs', 'listg', [
  { projectId: 'p' },
])
// @ts-expect-error 拼错方法名回退宽面——出参恒 unknown，消费 .value 应当编译报错（负样例）
export const typoValue = typoCall.then((r) => r.value)
