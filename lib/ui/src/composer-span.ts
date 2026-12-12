export interface ComposerSpanOccurrence {
  readonly length?: number
}

export interface ComposerSpanState {
  readonly draft: string
  readonly draftRev: number
  readonly occurrences?: readonly ComposerSpanOccurrence[]
}

export interface ComposerTokenSpan {
  readonly start: number
  readonly end: number
  readonly draftRev: number
}

export function tailSpanOf(state: ComposerSpanState): ComposerTokenSpan {
  const chipExtra = (state.occurrences ?? []).reduce<number>((n, occ) => {
    const len = occ?.length
    return (
      n +
      (typeof len === 'number' && Number.isFinite(len)
        ? Math.max(0, len - 1)
        : 0)
    )
  }, 0)
  const at = state.draft.length - chipExtra
  return { start: at, end: at, draftRev: state.draftRev }
}
