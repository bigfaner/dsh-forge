// 插件依赖缺席判定纯函数（spec plugin-required-dependency-failure §方案）：
// 由 fiber 快照与就绪服务键集算出应发的缺席诊断。无记忆（同入参同出参）、
// 不 emit、零 import——接线层负责快照采集、去抖、去重与诊断发射。

/** 单个 fiber 的依赖快照（接线层从 cordis registry 采集；uid 为 null 的已卸载 fiber 不进列表） */
export interface FiberDepSnapshot {
  /** fiber uid，每 fiber 唯一 */
  uid: number
  /** fiber.name，最近具名祖先的名字；只进诊断标识，不参与唯一性 */
  name: string
  /** cordis fiber 状态；只判 0（停摆）——1 为过渡态（apply 未决），不报 */
  state: number
  /** 该 fiber inject 声明的服务键，原序 */
  injectKeys: readonly string[]
  /** 顶层插件（根直挂或 loader entry 根 fiber）→ error；其余子 fiber → warn */
  topLevel: boolean
}

/** 一条缺席诊断（error = 必要依赖缺席，warn = 可降级依赖缺席） */
export interface AbsenceDiagnosis {
  uid: number
  name: string
  level: 'error' | 'warn'
  /** 全部未就绪键，保持 injectKeys 原序 */
  missingKeys: readonly string[]
}

/**
 * 判定哪些 fiber 因依赖未就绪而停摆。
 * 规则：state !== 0 不报；injectKeys 无未就绪键不报；
 * 有未就绪键时 topLevel 报 error、否则报 warn。
 */
export function judgePluginDepAbsence(
  fibers: readonly FiberDepSnapshot[],
  readyKeys: ReadonlySet<string>,
): readonly AbsenceDiagnosis[] {
  const diagnoses: AbsenceDiagnosis[] = []
  for (const fiber of fibers) {
    if (fiber.state !== 0) continue
    const missingKeys = fiber.injectKeys.filter((key) => !readyKeys.has(key))
    if (missingKeys.length === 0) continue
    diagnoses.push({
      uid: fiber.uid,
      name: fiber.name,
      level: fiber.topLevel ? 'error' : 'warn',
      missingKeys,
    })
  }
  return diagnoses
}
