export interface RequestGuard {
  claim(key: string): number

  settle(key: string, seq: number): boolean

  current(key: string): number
}

export function createRequestGuard(): RequestGuard {
  const seqs = new Map<string, number>()
  return {
    claim(key: string): number {
      const next = (seqs.get(key) ?? 0) + 1
      seqs.set(key, next)
      return next
    },
    settle(key: string, seq: number): boolean {
      return seqs.get(key) === seq
    },
    current(key: string): number {
      return seqs.get(key) ?? 0
    },
  }
}
