export interface FiberDepSnapshot {
  uid: number
  name: string
  state: number
  injectKeys: readonly string[]
  topLevel: boolean
}

export interface AbsenceDiagnosis {
  uid: number
  name: string
  level: 'error' | 'warn'
  missingKeys: readonly string[]
}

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
