// 拼错方法名负样例（wire-captures 对账伴生，常驻拦截面）：增广族内方法名键集已由
// ForgeRemoteMethodNames 钉住——调用点拼错方法名应当编译红（方法名不在增广键内，
// 两个重载形态均拒绝）；本指令恒有错误即拦截在位，指令失效（tsc 报 unused
// directive）= 键集钉住面被拆，随拆一并移除负样例。
import { createForgeRpcCore } from '../../lib/ui/src/rpc-core.js'
import type { ForgeNamespaceFaceLike } from '../../lib/ui/src/forge-remote-namespaces.js'
import type {} from '../../plugins/forge/ui/typert-remote-contracts.js' // forgeSpecs 增广须同入 program——族增广后方法名键集钉住生效（未增广族回退宽面）

// 索引签名以 mapped type 形态声明（满足 ForgeTypedRemoteFace 约束）
export type Face = { readonly forgeSpecs?: ForgeNamespaceFaceLike } & {
  readonly [Ns in string]?: ForgeNamespaceFaceLike | undefined
}

const core = createForgeRpcCore<Face>({
  faceAnchorKey: 'x',
  mountSettledAnchorKey: 'y',
  logPrefix: 't',
})

// @ts-expect-error 增广族（forgeSpecs）方法名拼错：'listg' 不在增广键集内，调用点应当编译红（负样例）
export const typoCall = core.invokeRemote('forgeSpecs', 'listg', [
  { projectId: 'p' },
])
